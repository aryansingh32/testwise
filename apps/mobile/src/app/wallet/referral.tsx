import { storage } from '../../lib/storage';
import { Ionicons } from '@expo/vector-icons';
import { formatRupees } from '@testwise/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, RefreshControl, ScrollView, Share, StyleSheet, TextInput, View } from 'react-native';
import { Alert } from '../../lib/alert';
import { CoinIcon } from '../../components/CoinIcon';
import { Header } from '../../components/Header';
import { PetHelpButton } from '../../pet/PetProvider';
import { PetAnchor } from '../../pet/anchors';
import { AppText, Button, Card, ErrorState, Loading, Screen, StateView, useFont } from '../../components/ui';
import { fmtCoins } from '../../components/Wallet';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { useSession } from '../../lib/session';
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
  const [claimInput, setClaimInput] = useState('');
  useEffect(() => { void storage.get('pending-referral').then((code) => { if (code) setClaimInput(code); }); }, []);
  const [copied, setCopied] = useState(false);

  const { data, isLoading, error, refetch, isRefetching } = useQuery({
    queryKey: ['referral-stats'],
    queryFn: () => api<ReferralStats>('/v1/referral/stats'),
  });

  const claim = useMutation({
    mutationFn: (code: string) => api<{ ok: boolean; referrerName: string; bonusCoins: number }>('/v1/referral/claim', { method: 'POST', body: { code } }),
    onSuccess: (res) => {
      Alert.alert(
        t('common.success') ?? 'Success',
        res.bonusCoins > 0 ? `Linked to ${res.referrerName}. You received ${res.bonusCoins} bonus coins.` : `Linked to ${res.referrerName}.`,
      );
      setClaimInput('');
      void storage.remove('pending-referral');
      void qc.invalidateQueries({ queryKey: ['referral-stats'] });
      void qc.invalidateQueries({ queryKey: ['wallet'] });
    },
    onError: (err: { message?: string }) => {
      Alert.alert(t('common.error') ?? 'Error', err.message || 'Could not claim referral code');
    },
  });

  const copyCode = async (code: string) => {
    await Clipboard.setStringAsync(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const shareCode = async (code: string, shareUrl: string) => {
    try {
      await Share.share({
        message: `Join me on Testwise to practice mock tests, compete in live tournaments and win cash rewards! Use my invite code: ${code}\n${shareUrl}`,
      });
    } catch {
      // User cancelled
    }
  };

  if (isLoading) return <Screen><Header title="Refer & Earn" fallback="/wallet" /><Loading /></Screen>;
  if (error || !data) return <Screen><Header title="Refer & Earn" fallback="/wallet" /><ErrorState error={error} onRetry={refetch} /></Screen>;
  if (!data.enabled) return <Screen><Header title={t('wallet.referralHub')} fallback="/wallet" /><StateView icon="people-outline" title={t('wallet.referralOff')} /></Screen>;

  const crmReferral = config?.['crm.copy']?.referral;
  const heroTitle = crmReferral?.heroTitle ?? 'Invite Friends & Earn Rewards!';
  const heroSubtitle = crmReferral?.heroSubtitle ?? 'See active referral terms, bonus caps, and your referral history.';

  return (
    <Screen>
      <Header title="Refer & Earn" fallback="/wallet" />
      <ScrollView
        contentContainerStyle={{ padding: 20, paddingTop: 4, gap: 16, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={palette.amber} />}
      >
        <PetHelpButton />
        {/* Top Hero Banner */}
        <PetAnchor id="referral.overview">
        <Card style={styles.heroCard}>
          <View style={styles.heroGlow} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={styles.heroBadge}>
              <Ionicons name="sparkles" size={16} color="#FFFFFF" />
              <AppText weight="extrabold" size={11} color="#FFFFFF">MULTI-LEVEL BOOST</AppText>
            </View>
          </View>
          <AppText weight="extrabold" size={22} color="#FFFFFF" style={{ marginTop: 10 }}>{heroTitle}</AppText>
          <AppText size={13} color="rgba(255,255,255,0.75)" style={{ marginTop: 4, lineHeight: 19 }}>{heroSubtitle}</AppText>

          {/* Referral Code Box */}
          <View style={styles.codeBox}>
            <View style={{ flex: 1 }}>
              <AppText size={11} color="rgba(255,255,255,0.6)" weight="bold">YOUR REFERRAL CODE</AppText>
              <AppText weight="extrabold" size={26} color="#FDE68A" style={{ letterSpacing: 2, marginTop: 2 }}>
                {data.referralCode}
              </AppText>
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable
                onPress={() => copyCode(data.referralCode)}
                style={[styles.codeBtn, copied && { backgroundColor: palette.green }]}
                accessibilityRole="button"
                accessibilityLabel="Copy code"
              >
                <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={18} color="#FFFFFF" />
              </Pressable>
              <Pressable
                onPress={() => shareCode(data.referralCode, data.shareUrl)}
                style={[styles.codeBtn, { backgroundColor: palette.amber }]}
                accessibilityRole="button"
                accessibilityLabel="Share code"
              >
                <Ionicons name="share-social" size={18} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>
        </Card>
        </PetAnchor>

        {/* Total Commission Earnings Summary */}
        <Card style={{ gap: 12 }}>
          <AppText variant="section">Total Referral Earnings</AppText>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <CoinIcon size={34} />
            <View>
              <AppText weight="extrabold" size={28} color={palette.ink}>
                {fmtCoins(data.summary.totalCoinsEarned)}
              </AppText>
              <AppText size={12} color={palette.green} weight="bold">
                ≈ {formatRupees(data.summary.totalPaiseEarned)} withdrawal commission earned
              </AppText>
            </View>
          </View>
          <View style={styles.summaryBar}>
            <View style={styles.summaryItem}>
              <AppText size={11} muted>Total Network</AppText>
              <AppText weight="extrabold" size={16}>{data.summary.totalFriends} friends</AppText>
            </View>
            <View style={[styles.summaryItem, { borderLeftWidth: 1, borderLeftColor: '#F3F4F6', paddingLeft: 16 }]}>
              <AppText size={11} muted>3-Tier Rate</AppText>
              <AppText weight="extrabold" size={16} color={palette.amber}>
                {data.rates.tierAPercent}% + {data.rates.tierBPercent}% + {data.rates.tierCPercent}%
              </AppText>
            </View>
          </View>
        </Card>

        {/* 3-Tier Multi-Level Breakdown */}
        <AppText variant="section">3-Tier Commission Breakdown</AppText>
        <View style={{ gap: 12 }}>
          {/* Tier A */}
          <Card style={styles.tierCard}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={[styles.tierBadge, { backgroundColor: '#FEF3C7', borderColor: '#F59E0B' }]}>
                <AppText weight="extrabold" size={14} color="#92400E">Tier A</AppText>
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <AppText weight="extrabold" size={15}>Direct Friends</AppText>
                  <View style={styles.pctPill}><AppText weight="extrabold" size={12} color="#92400E">{data.tiers.a.percent}% Commission</AppText></View>
                </View>
                <AppText size={12} muted style={{ marginTop: 2 }}>Friends who joined directly with your code</AppText>
              </View>
            </View>
            <View style={styles.tierStatsRow}>
              <View><AppText size={11} muted>Network</AppText><AppText weight="bold" size={14}>{data.tiers.a.count} friends</AppText></View>
              <View style={{ alignItems: 'flex-end' }}>
                <AppText size={11} muted>Coins Earned</AppText>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <CoinIcon size={14} />
                  <AppText weight="extrabold" size={14} color={palette.green}>+{fmtCoins(data.tiers.a.coinsEarned)}</AppText>
                </View>
              </View>
            </View>
          </Card>

          {/* Tier B */}
          <Card style={styles.tierCard}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={[styles.tierBadge, { backgroundColor: '#EFF6FF', borderColor: '#3B82F6' }]}>
                <AppText weight="extrabold" size={14} color="#1E40AF">Tier B</AppText>
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <AppText weight="extrabold" size={15}>Friends of Friends</AppText>
                  <View style={[styles.pctPill, { backgroundColor: '#DBEAFE', borderColor: '#93C5FD' }]}><AppText weight="extrabold" size={12} color="#1E40AF">{data.tiers.b.percent}% Commission</AppText></View>
                </View>
                <AppText size={12} muted style={{ marginTop: 2 }}>Invited by your direct friends</AppText>
              </View>
            </View>
            <View style={styles.tierStatsRow}>
              <View><AppText size={11} muted>Network</AppText><AppText weight="bold" size={14}>{data.tiers.b.count} friends</AppText></View>
              <View style={{ alignItems: 'flex-end' }}>
                <AppText size={11} muted>Coins Earned</AppText>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <CoinIcon size={14} />
                  <AppText weight="extrabold" size={14} color={palette.green}>+{fmtCoins(data.tiers.b.coinsEarned)}</AppText>
                </View>
              </View>
            </View>
          </Card>

          {/* Tier C */}
          <Card style={styles.tierCard}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={[styles.tierBadge, { backgroundColor: '#FDF2F8', borderColor: '#EC4899' }]}>
                <AppText weight="extrabold" size={14} color="#9D174D">Tier C</AppText>
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <AppText weight="extrabold" size={15}>3rd-Tier Network</AppText>
                  <View style={[styles.pctPill, { backgroundColor: '#FCE7F3', borderColor: '#F472B6' }]}><AppText weight="extrabold" size={12} color="#9D174D">{data.tiers.c.percent}% Commission</AppText></View>
                </View>
                <AppText size={12} muted style={{ marginTop: 2 }}>Extended community referrals</AppText>
              </View>
            </View>
            <View style={styles.tierStatsRow}>
              <View><AppText size={11} muted>Network</AppText><AppText weight="bold" size={14}>{data.tiers.c.count} friends</AppText></View>
              <View style={{ alignItems: 'flex-end' }}>
                <AppText size={11} muted>Coins Earned</AppText>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <CoinIcon size={14} />
                  <AppText weight="extrabold" size={14} color={palette.green}>+{fmtCoins(data.tiers.c.coinsEarned)}</AppText>
                </View>
              </View>
            </View>
          </Card>
        </View>

        {/* Claim / Apply Friend's Code */}
        <Card style={{ gap: 12 }}>
          <AppText variant="section">Were you referred by a friend?</AppText>
          {data.referredBy ? (
            <View style={styles.referredBox}>
              <Ionicons name="checkmark-circle" size={20} color={palette.green} />
              <AppText size={13} weight="bold" color="#166534">
                Referred by {data.referredBy.name}
              </AppText>
            </View>
          ) : (
            <>
              <AppText size={13} muted>Enter their referral code to link your account.</AppText>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TextInput
                  value={claimInput}
                  onChangeText={setClaimInput}
                  placeholder="e.g. TW7K89M"
                  placeholderTextColor="#9CA3AF"
                  autoCapitalize="characters"
                  style={[styles.claimInput, { fontFamily: font('bold') }]}
                />
                <Button
                  title="Apply"
                  onPress={() => claim.mutate(claimInput)}
                  disabled={!claimInput.trim() || claim.isPending}
                  loading={claim.isPending}
                  size="md"
                />
              </View>
            </>
          )}
        </Card>

        {/* How it Works Explainer */}
        <Card style={{ gap: 12, backgroundColor: '#F8FAFC' }}>
          <AppText weight="extrabold" size={16}>How Multi-Level Referral Works</AppText>
          <View style={styles.stepRow}>
            <View style={styles.stepNum}><AppText weight="extrabold" size={13} color="#FFFFFF">1</AppText></View>
            <View style={{ flex: 1 }}>
              <AppText weight="bold" size={14}>Share Your Unique Code</AppText>
              <AppText size={12} muted>Invite friends to join Testwise with your code.</AppText>
            </View>
          </View>
          <View style={styles.stepRow}>
            <View style={styles.stepNum}><AppText weight="extrabold" size={13} color="#FFFFFF">2</AppText></View>
            <View style={{ flex: 1 }}>
              <AppText weight="bold" size={14}>Grow Your 3-Level Network</AppText>
              <AppText size={12} muted>Your friends invite others (Tier B) and they invite others (Tier C).</AppText>
            </View>
          </View>
          <View style={styles.stepRow}>
            <View style={styles.stepNum}><AppText weight="extrabold" size={13} color="#FFFFFF">3</AppText></View>
            <View style={{ flex: 1 }}>
              <AppText weight="bold" size={14}>Earn Real Withdrawal Commissions</AppText>
              <AppText size={12} muted>See the current rates above for eligible withdrawals across your referral network.</AppText>
            </View>
          </View>
        </Card>

        {/* Recent Commissions Ledger */}
        <Card style={{ gap: 10 }}>
          <AppText weight="extrabold" size={16}>Recent Commission Ledger</AppText>
          {!data.recentCommissions.length ? (
            <StateView icon="gift-outline" title="No referral commissions yet" body="Share your invite code to start earning passive commissions!" />
          ) : (
            data.recentCommissions.map((c) => (
              <View key={c.id} style={styles.commRow}>
                <View style={[styles.commTier, { backgroundColor: c.tier === 'A' ? '#FEF3C7' : c.tier === 'B' ? '#EFF6FF' : '#FDF2F8' }]}>
                  <AppText weight="extrabold" size={11} color="#92400E">Tier {c.tier}</AppText>
                </View>
                <View style={{ flex: 1 }}>
                  <AppText weight="bold" size={13}>{c.percent}% withdrawal commission</AppText>
                  <AppText size={11} muted>{formatDateTime(c.createdAt, i18n.language.toLowerCase().startsWith('hi') ? 'HI' : 'EN')}</AppText>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <CoinIcon size={14} />
                  <AppText weight="extrabold" size={14} color={palette.green}>+{fmtCoins(c.coinsAwarded)}</AppText>
                </View>
              </View>
            ))
          )}
        </Card>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heroCard: { backgroundColor: '#0B1530', padding: 20, overflow: 'hidden', borderRadius: radius.lg },
  heroGlow: { position: 'absolute', right: -40, top: -40, width: 200, height: 200, borderRadius: 100, backgroundColor: 'rgba(245,158,11,0.22)' },
  heroBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(245,158,11,0.3)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  codeBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: radius.md, padding: 14, marginTop: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
  codeBtn: { width: 44, height: 44, borderRadius: radius.sm, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
  summaryBar: { flexDirection: 'row', backgroundColor: '#F8FAFC', borderRadius: radius.md, padding: 12, marginTop: 6 },
  summaryItem: { flex: 1 },
  tierCard: { borderColor: '#F1F2F4', borderWidth: 1, gap: 12 },
  tierBadge: { width: 52, height: 32, borderRadius: radius.sm, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  pctPill: { backgroundColor: '#FEF3C7', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 1, borderColor: '#FCD34D' },
  tierStatsRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: '#F3F4F6', paddingTop: 10 },
  referredBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F0FDF4', padding: 12, borderRadius: radius.md, borderWidth: 1, borderColor: '#BBF7D0' },
  claimInput: { flex: 1, backgroundColor: '#F3F4F6', borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 10, fontSize: 15, color: palette.ink },
  stepRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  stepNum: { width: 26, height: 26, borderRadius: 13, backgroundColor: palette.amber, alignItems: 'center', justifyContent: 'center' },
  commRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  commTier: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
});
