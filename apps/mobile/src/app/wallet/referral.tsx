import { Ionicons } from '@expo/vector-icons';
import { formatRupees } from '@testwise/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, RefreshControl, ScrollView, Share, StyleSheet, TextInput, View } from 'react-native';
import { CoinIcon } from '../../components/CoinIcon';
import { Header } from '../../components/Header';
import { AppText, Button, Card, ErrorState, Loading, Screen, StateView, useFont } from '../../components/ui';
import { fmtCoins } from '../../components/Wallet';
import { Alert } from '../../lib/alert';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { useSession } from '../../lib/session';
import { storage } from '../../lib/storage';
import { trackTelemetryFunnel } from '../../lib/telemetry';
import { PetAnchor } from '../../pet/anchors';
import { PetHelpButton, usePetPage } from '../../pet/PetProvider';
import { usePetScrollContainer } from '../../pet/scroll';
import { palette, radius } from '../../theme/tokens';

interface ReferralStats {
  referralCode: string;
  shareUrl: string;
  enabled: boolean;
  rates: {
    tierAPercent: number;
    tierBPercent: number;
    tierCPercent: number;
    signupBonusCoins: number;
    referrerSignupBonusCoins: number;
  };
  summary: {
    totalFriends: number;
    totalCoinsEarned: number;
    totalPaiseEarned: number;
    coinValuePaise: number;
  };
  tiers: {
    a: { count: number; percent: number; coinsEarned: number; paiseEarned: number };
    b: { count: number; percent: number; coinsEarned: number; paiseEarned: number };
    c: { count: number; percent: number; coinsEarned: number; paiseEarned: number };
  };
  referredBy: { name: string } | null;
  recentCommissions: {
    id: string;
    tier: string;
    percent: number;
    amountPaise: number;
    coinsAwarded: number;
    createdAt: string;
  }[];
  recentFriends: {
    id: string;
    name: string;
    joinedAt: string;
  }[];
}

export default function ReferralHub() {
  const font = useFont();
  const { t, i18n } = useTranslation();
  const { config } = useSession();
  const qc = useQueryClient();
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('wallet-referral', 0);
  usePetPage({ route: '/wallet/referral', pageKey: 'wallet_referral', scrollKey: 'wallet-referral' });
  const [claimInput, setClaimInput] = useState('');
  useEffect(() => {
    void storage.get('pending-referral').then((code) => {
      if (code) setClaimInput(code);
    });
  }, []);
  const [shareFeedback, setShareFeedback] = useState<'codeCopied' | 'linkCopied' | 'copyManually' | null>(null);

  const { data, isLoading, error, refetch, isRefetching } = useQuery({
    queryKey: ['referral-stats'],
    queryFn: () => api<ReferralStats>('/v1/referral/stats'),
  });

  const claim = useMutation({
    mutationFn: (code: string) => {
      trackTelemetryFunnel('referral', 'claim', '/wallet/referral');
      return api<{ ok: boolean; referrerName: string; bonusCoins: number }>('/v1/referral/claim', {
        method: 'POST',
        body: { code },
      });
    },
    onSuccess: (res) => {
      Alert.alert(
        t('common.success'),
        res.bonusCoins > 0
          ? t('referral.claimSuccessBonus', { name: res.referrerName, coins: res.bonusCoins })
          : t('referral.claimSuccess', { name: res.referrerName }),
      );
      setClaimInput('');
      void storage.remove('pending-referral');
      void qc.invalidateQueries({ queryKey: ['referral-stats'] });
      void qc.invalidateQueries({ queryKey: ['wallet'] });
    },
    onError: (err: { message?: string }) => {
      Alert.alert(t('common.error'), err.message || t('referral.claimError'));
    },
  });

  async function copyInvite(value: string, kind: 'code' | 'link') {
    const copied = await Clipboard.setStringAsync(value).catch(() => false);
    setShareFeedback(copied ? (kind === 'code' ? 'codeCopied' : 'linkCopied') : 'copyManually');
    if (copied) trackTelemetryFunnel('referral', 'copy', '/wallet/referral', { kind });
  }

  async function shareInvite(code: string, url: string) {
    setShareFeedback(null);
    if (Platform.OS === 'web' && typeof navigator.share !== 'function') {
      await copyInvite(url, 'link');
      return;
    }
    try {
      const result = await Share.share({ message: t('referral.shareMessage', { code, url }) });
      if (result?.action !== Share.dismissedAction) trackTelemetryFunnel('referral', 'share', '/wallet/referral');
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) await copyInvite(url, 'link');
    }
  }

  if (isLoading) return <Screen><Header title={t('referral.title')} fallback="/wallet" petAnchorId="referral.title" right={<PetHelpButton />} /><Loading /></Screen>;
  if (error || !data) return <Screen><Header title={t('referral.title')} fallback="/wallet" petAnchorId="referral.title" right={<PetHelpButton />} /><ErrorState error={error} onRetry={refetch} /></Screen>;
  if (!data.enabled) {
    return (
      <Screen>
        <Header title={t('referral.title')} fallback="/wallet" petAnchorId="referral.title" right={<PetHelpButton />} />
        <PetAnchor id="referral.disabled" style={{ flex: 1 }}>
          <StateView icon="people-outline" title={t('wallet.referralOff')} />
        </PetAnchor>
      </Screen>
    );
  }

  const inviteUrl = Platform.OS === 'web'
    ? new URL(`/join?ref=${encodeURIComponent(data.referralCode)}`, window.location.origin).href
    : data.shareUrl;
  const browserCanShare = Platform.OS !== 'web' || typeof navigator.share === 'function';
  const crmReferral = config?.['crm.copy']?.referral;
  const heroTitle = crmReferral?.heroTitle ?? t('referral.heroTitle');
  const heroSubtitle = crmReferral?.heroSubtitle ?? t('referral.heroSubtitle');

  const tierCards = [
    {
      id: 'referral.tierA',
      tier: 'A',
      title: t('referral.tierATitle'),
      desc: t('referral.tierADesc'),
      data: data.tiers.a,
      badgeBg: '#FEF3C7',
      badgeBorder: '#F59E0B',
      badgeText: '#92400E',
      pillBg: '#FEF3C7',
      pillBorder: '#FCD34D',
    },
    {
      id: 'referral.tierB',
      tier: 'B',
      title: t('referral.tierBTitle'),
      desc: t('referral.tierBDesc'),
      data: data.tiers.b,
      badgeBg: '#EFF6FF',
      badgeBorder: '#3B82F6',
      badgeText: '#1E40AF',
      pillBg: '#DBEAFE',
      pillBorder: '#93C5FD',
    },
    {
      id: 'referral.tierC',
      tier: 'C',
      title: t('referral.tierCTitle'),
      desc: t('referral.tierCDesc'),
      data: data.tiers.c,
      badgeBg: '#FDF2F8',
      badgeBorder: '#EC4899',
      badgeText: '#9D174D',
      pillBg: '#FCE7F3',
      pillBorder: '#F472B6',
    },
  ];

  return (
    <Screen>
      <Header title={t('referral.title')} fallback="/wallet" petAnchorId="referral.title" right={<PetHelpButton />} />
      <ScrollView
        ref={bindScrollRef}
        onScroll={onPetScroll}
        scrollEventThrottle={32}
        contentContainerStyle={{ padding: 20, paddingTop: 4, gap: 16, paddingBottom: 40, maxWidth: 880, width: '100%', alignSelf: 'center' }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={palette.amber} />}
      >
        {/* Top Hero Banner */}
        <PetAnchor id="referral.overview">
          <Card style={styles.heroCard}>
            <View style={styles.heroGlow} />
            <AppText weight="extrabold" size={22} color="#FFFFFF" style={{ marginTop: 10 }}>{heroTitle}</AppText>
            <AppText size={13} color="rgba(255,255,255,0.82)" style={{ marginTop: 4, lineHeight: 19 }}>{heroSubtitle}</AppText>

            {/* Referral Code Box */}
            <View style={styles.codeBox}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <AppText size={11} color="rgba(255,255,255,0.75)" weight="bold">{t('referral.yourCode')}</AppText>
                <AppText weight="extrabold" size={24} color="#FDE68A" style={{ letterSpacing: 2, marginTop: 2 }} numberOfLines={1}>
                  {data.referralCode}
                </AppText>
              </View>
            </View>
            <View style={styles.inviteActions}>
              <PetAnchor id="referral.share">
                <Button title={t(browserCanShare ? 'referral.shareInvite' : 'referral.copyInviteLink')} onPress={() => void shareInvite(data.referralCode, inviteUrl)} />
              </PetAnchor>
              <PetAnchor id="referral.copy">
                <Pressable accessibilityRole="button" onPress={() => void copyInvite(data.referralCode, 'code')} style={styles.copyAction}>
                  <AppText weight="bold" color="#FDE68A">{t('referral.copyCode')}</AppText>
                </Pressable>
              </PetAnchor>
            </View>
            {shareFeedback && <AppText accessibilityLiveRegion="polite" aria-live="polite" color="#FDE68A">{t(`referral.${shareFeedback}`)}</AppText>}
            {shareFeedback === 'copyManually' && <AppText selectable color="#FFFFFF">{inviteUrl}</AppText>}
          </Card>
        </PetAnchor>

        {/* Claim / Apply Friend's Code */}
        <PetAnchor id="referral.claim">
          <Card style={{ gap: 12 }}>
            <AppText variant="section">{t('referral.referredQuestion')}</AppText>
            {data.referredBy ? (
              <View style={styles.referredBox}>
                <Ionicons name="checkmark-circle" size={20} color="#047857" />
                <AppText size={13} weight="bold" color="#166534">
                  {t('referral.referredBy', { name: data.referredBy.name })}
                </AppText>
              </View>
            ) : (
              <PetAnchor id="referral.claimForm" style={{ gap: 12 }}>
                <AppText size={13} muted>{t('referral.claimPrompt')}</AppText>
                <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                  <TextInput
                    value={claimInput}
                    onChangeText={setClaimInput}
                    placeholder={t('referral.claimPlaceholder')}
                    accessibilityLabel={t('referral.claimPrompt')}
                    placeholderTextColor="#6B7280"
                    autoCapitalize="characters"
                    maxLength={20}
                    style={[styles.claimInput, { fontFamily: font('bold') }]}
                  />
                  <Button
                    title={t('referral.apply')}
                    onPress={() => claim.mutate(claimInput)}
                    disabled={claimInput.trim().length < 3 || claim.isPending}
                    loading={claim.isPending}
                    size="md"
                  />
                </View>
              </PetAnchor>
            )}
          </Card>
        </PetAnchor>

        {/* Total Commission Earnings Summary */}
        <PetAnchor id="referral.earnings">
          <Card style={{ gap: 12 }}>
            <AppText variant="section">{t('referral.totalEarnings')}</AppText>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <CoinIcon size={34} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <AppText numeric weight="extrabold" size={28} color={palette.ink}>
                  {fmtCoins(data.summary.totalCoinsEarned)}
                </AppText>
                <AppText size={12} color="#047857" weight="bold">
                  {t('referral.withdrawalCommissionEarned', { amount: formatRupees(data.summary.totalPaiseEarned) })}
                </AppText>
              </View>
            </View>
            <View style={styles.summaryBar}>
              <View style={styles.summaryItem}>
                <AppText size={11} muted>{t('referral.totalNetwork')}</AppText>
                <AppText weight="extrabold" size={16}>{t('referral.friendsCount', { count: data.summary.totalFriends })}</AppText>
              </View>
              <View style={[styles.summaryItem, styles.summaryItemDivided]}>
                <AppText size={11} muted>{t('referral.threeTierRate')}</AppText>
                <AppText numeric weight="extrabold" size={16} color="#92400E">
                  {data.rates.tierAPercent}% + {data.rates.tierBPercent}% + {data.rates.tierCPercent}%
                </AppText>
              </View>
            </View>
          </Card>
        </PetAnchor>

        {/* 3-Tier Multi-Level Breakdown */}
        <PetAnchor id="referral.tiers">
          <AppText variant="section" style={{ marginBottom: 12 }}>{t('referral.tierBreakdown')}</AppText>
          <View style={{ gap: 12 }}>
            {tierCards.map((tier) => (
              <PetAnchor key={tier.id} id={tier.id}>
                <Card style={styles.tierCard}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View style={[styles.tierBadge, { backgroundColor: tier.badgeBg, borderColor: tier.badgeBorder }]}>
                      <AppText weight="extrabold" size={13} color={tier.badgeText}>
                        {t('referral.tierLabel', { tier: tier.tier })}
                      </AppText>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                        <AppText weight="extrabold" size={15}>{tier.title}</AppText>
                        <View style={[styles.pctPill, { backgroundColor: tier.pillBg, borderColor: tier.pillBorder }]}>
                          <AppText weight="extrabold" size={12} color={tier.badgeText}>
                            {t('referral.commissionPct', { percent: tier.data.percent })}
                          </AppText>
                        </View>
                      </View>
                      <AppText size={12} muted style={{ marginTop: 2 }}>{tier.desc}</AppText>
                    </View>
                  </View>
                  <View style={styles.tierStatsRow}>
                    <View>
                      <AppText size={11} muted>{t('referral.network')}</AppText>
                      <AppText weight="bold" size={14}>{t('referral.friendsCount', { count: tier.data.count })}</AppText>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <AppText size={11} muted>{t('referral.coinsEarned')}</AppText>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <CoinIcon size={14} />
                        <AppText numeric weight="extrabold" size={14} color="#047857">+{fmtCoins(tier.data.coinsEarned)}</AppText>
                      </View>
                    </View>
                  </View>
                </Card>
              </PetAnchor>
            ))}
          </View>
        </PetAnchor>

        {/* How it Works Explainer */}
        <PetAnchor id="referral.howItWorks">
          <Card style={{ gap: 12, backgroundColor: '#F8FAFC' }}>
            <AppText weight="extrabold" size={16}>{t('referral.howItWorks')}</AppText>
            {[
              { n: '1', title: t('referral.step1Title'), desc: t('referral.step1Desc') },
              { n: '2', title: t('referral.step2Title'), desc: t('referral.step2Desc') },
              { n: '3', title: t('referral.step3Title'), desc: t('referral.step3Desc') },
            ].map((stepItem) => (
              <View key={stepItem.n} style={styles.stepRow}>
                <View style={styles.stepNum}>
                  <AppText weight="extrabold" size={13} color={palette.ink}>{stepItem.n}</AppText>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <AppText weight="bold" size={14}>{stepItem.title}</AppText>
                  <AppText size={12} muted>{stepItem.desc}</AppText>
                </View>
              </View>
            ))}
          </Card>
        </PetAnchor>

        {/* Recent Commissions Ledger */}
        <PetAnchor id="referral.commissions">
          <Card style={{ gap: 10 }}>
            <AppText weight="extrabold" size={16}>{t('referral.ledgerTitle')}</AppText>
            {!data.recentCommissions.length ? (
              <StateView icon="gift-outline" title={t('referral.ledgerEmpty')} body={t('referral.ledgerEmptyBody')} />
            ) : (
              data.recentCommissions.map((c) => (
                <View key={c.id} style={styles.commRow}>
                  <View style={[styles.commTier, { backgroundColor: c.tier === 'A' ? '#FEF3C7' : c.tier === 'B' ? '#EFF6FF' : '#FDF2F8' }]}>
                    <AppText weight="extrabold" size={11} color="#92400E">{t('referral.tierLabel', { tier: c.tier })}</AppText>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <AppText weight="bold" size={13}>{t('referral.withdrawalCommissionRow', { percent: c.percent })}</AppText>
                    <AppText size={11} muted>{formatDateTime(c.createdAt, i18n.language.toLowerCase().startsWith('hi') ? 'HI' : 'EN')}</AppText>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <CoinIcon size={14} />
                    <AppText numeric weight="extrabold" size={14} color="#047857">+{fmtCoins(c.coinsAwarded)}</AppText>
                  </View>
                </View>
              ))
            )}
          </Card>
        </PetAnchor>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heroCard: { backgroundColor: '#0B1530', padding: 20, overflow: 'hidden', borderRadius: radius.lg },
  heroGlow: { position: 'absolute', right: -40, top: -40, width: 200, height: 200, borderRadius: 100, backgroundColor: 'rgba(245,158,11,0.22)' },
  codeBox: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: radius.md, padding: 14, marginTop: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
  inviteActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginVertical: 12 },
  copyAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 },
  summaryBar: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, backgroundColor: '#F8FAFC', borderRadius: radius.md, padding: 12, marginTop: 6 },
  summaryItem: { flex: 1, minWidth: 120 },
  summaryItemDivided: { borderLeftWidth: 1, borderLeftColor: '#E2E8F0', paddingLeft: 12 },
  tierCard: { borderColor: '#E2E8F0', borderWidth: 1, gap: 12 },
  tierBadge: { minWidth: 58, paddingHorizontal: 8, height: 32, borderRadius: radius.sm, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  pctPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 1 },
  tierStatsRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: '#F3F4F6', paddingTop: 10 },
  referredBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F0FDF4', padding: 12, borderRadius: radius.md, borderWidth: 1, borderColor: '#BBF7D0' },
  claimInput: { flex: 1, minWidth: 0, minHeight: 48, backgroundColor: '#F3F4F6', borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16, color: palette.ink },
  stepRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  stepNum: { width: 28, height: 28, borderRadius: 14, backgroundColor: palette.amber, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  commRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  commTier: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
});
