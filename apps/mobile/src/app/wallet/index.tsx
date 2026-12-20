import { Ionicons } from '@expo/vector-icons';
import type { WalletTxnDto } from '@testwise/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useMemo, useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { EarnWays, NextGoal } from '../../components/CoinTools';
import { Header } from '../../components/Header';
import { PetHelpButton, usePetPage } from '../../pet/PetProvider';
import { PetAnchor } from '../../pet/anchors';
import { usePetScrollContainer } from '../../pet/scroll';
import { RewardsCard } from '../../components/RewardsCard';
import { AppText, Button, Card, ErrorState, Loading, Screen, StateView } from '../../components/ui';
import { BalanceCard, TxnRow, useWallet } from '../../components/Wallet';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { palette, radius } from '../../theme/tokens';

export default function WalletHome() {
  const { t } = useTranslation();
  const { config } = useSession();
  const [filter, setFilter] = useState<'all' | 'in' | 'out'>('all');
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('wallet', 0);
  usePetPage({ route: '/wallet', pageKey: 'wallet', scrollKey: 'wallet' });
  const w = useWallet();
  const txns = useInfiniteQuery({
    queryKey: ['wallet-txns'],
    initialPageParam: '',
    queryFn: ({ pageParam }) => api<WalletTxnDto[]>(`/v1/wallet/transactions${pageParam ? `?before=${encodeURIComponent(pageParam)}` : ''}`),
    getNextPageParam: (last) => (last.length === 50 ? last[last.length - 1].createdAt : undefined),
    // Start in parallel with /v1/wallet instead of creating a serial two-loader waterfall.
  });
  const refresh = () => {
    void w.refetch();
    void txns.refetch();
  };
  const all = useMemo(() => txns.data?.pages.flat() ?? [], [txns.data]);
  const rows = useMemo(() => all.filter((x) => {
    const amt = x.purchasedDelta + x.earnedDelta;
    return filter === 'all' || (filter === 'in' ? amt > 0 : amt < 0);
  }), [all, filter]);

  if (w.isLoading) return <Screen><Header title={t('wallet.title')} fallback="/profile" petAnchorId="wallet.overview" right={<PetHelpButton />} /><Loading /></Screen>;
  if (w.error || !w.data) {
    return (
      <Screen>
        <Header title={t('wallet.title')} fallback="/profile" petAnchorId="wallet.overview" right={<PetHelpButton />} />
        {(w.error as { status?: number } | null)?.status === 403 ? <StateView icon="wallet-outline" title={t('wallet.off')} /> : <ErrorState error={w.error} onRetry={w.refetch} />}
      </Screen>
    );
  }
  const { wallet, settings } = w.data;
  const referral = config?.['referral.settings'];
  const showReferral = settings.automaticCoinGrantsEnabled && referral?.enabled;

  const crmWalletNotice = config?.['crm.copy']?.wallet?.redeemNotice;

  return (
    <Screen>
      <Header title={t('wallet.title')} fallback="/profile" petAnchorId="wallet.overview" right={<PetHelpButton />} />
      <ScrollView
        ref={bindScrollRef}
        onScroll={onPetScroll}
        scrollEventThrottle={32}
        contentContainerStyle={{ padding: 20, paddingTop: 4, paddingBottom: 40, gap: 16, maxWidth: 880, width: '100%', alignSelf: 'center' }}
        refreshControl={<RefreshControl refreshing={w.isRefetching} onRefresh={refresh} tintColor={palette.amber} />}
      >
        {wallet.frozen && (
          <View style={styles.frozen}>
            <Ionicons name="lock-closed-outline" size={18} color={palette.red} />
            <AppText size={13} color={palette.red} style={{ flex: 1 }}>{t('wallet.frozen')}{wallet.frozenReason ? ` ${wallet.frozenReason}` : ''}</AppText>
          </View>
        )}
        <PetAnchor id="wallet.balance"><BalanceCard wallet={wallet} /></PetAnchor>

        {crmWalletNotice && (
          <Card style={{ backgroundColor: '#F0FDF4', borderColor: '#BBF7D0', borderWidth: 1 }}>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <Ionicons name="information-circle-outline" size={20} color={palette.green} />
              <AppText size={13} color="#166534" style={{ flex: 1 }}>{crmWalletNotice}</AppText>
            </View>
          </Card>
        )}

        <PetAnchor id="wallet.guideLink">
          <Pressable onPress={() => router.push('/wallet/guide')} style={styles.guide} accessibilityRole="button">
            <Ionicons name="help-circle-outline" size={22} color={palette.blue} />
            <AppText weight="bold" size={14} style={{ flex: 1 }}>{t('coinGuide.title', { coin: w.data.settings.coinNameEn })}</AppText>
            <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
          </Pressable>
        </PetAnchor>

        <PetAnchor id="wallet.actions" style={styles.actions}>
          {settings.topUpEnabled && <Action icon="add-circle-outline" label={t('wallet.topUp')} onPress={() => router.push('/wallet/topup')} disabled={wallet.frozen} />}
          {settings.redemptionsEnabled && <Action icon="gift-outline" label={t('wallet.rewards')} onPress={() => router.push('/wallet/rewards')} disabled={wallet.frozen} />}
          <Action icon="bag-check-outline" label={t('wallet.myRewards')} onPress={() => router.push('/wallet/redemptions')} />
          {showReferral && <Action icon="people-outline" label={t('wallet.referralHub')} onPress={() => router.push('/wallet/referral' as never)} />}
        </PetAnchor>

        {/* 3-Tier Multi-Layer Referral Program Boost Banner */}
        {showReferral && <PetAnchor id="wallet.referral"><Card style={styles.referralCard}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={styles.referralIcon}>
              <Ionicons name="people-outline" size={24} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <AppText weight="extrabold" size={16} color="#1E293B">{t('wallet.referralTitle')}</AppText>
              <AppText size={12} muted style={{ marginTop: 2 }}>{t('wallet.referralSubtitle')}</AppText>
            </View>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
            <View style={styles.tierPill}><AppText weight="extrabold" size={11} color="#92400E">{t('wallet.tierPercent', { tier: 'A', percent: referral.tierAPercent })}</AppText></View>
            <View style={styles.tierPill}><AppText weight="extrabold" size={11} color="#92400E">{t('wallet.tierPercent', { tier: 'B', percent: referral.tierBPercent })}</AppText></View>
            <View style={styles.tierPill}><AppText weight="extrabold" size={11} color="#92400E">{t('wallet.tierPercent', { tier: 'C', percent: referral.tierCPercent })}</AppText></View>
          </View>
          <Button title={t('wallet.referralHub')} onPress={() => router.push('/wallet/referral' as never)} size="md" style={{ marginTop: 12, backgroundColor: palette.amber }} />
        </Card></PetAnchor>}

        <PetAnchor id="wallet.goal"><NextGoal wallet={wallet} /></PetAnchor>
        <PetAnchor id="wallet.rewards"><RewardsCard /></PetAnchor>
        <PetAnchor id="wallet.earnWays"><EarnWays /></PetAnchor>

        <PetAnchor id="wallet.transactions">
          <View style={styles.historyHeader}>
            <AppText variant="section" style={{ marginBottom: 8 }}>{t('wallet.history')}</AppText>
            <View style={styles.filters}>
              {(['all', 'in', 'out'] as const).map((f) => (
                <Pressable key={f} onPress={() => setFilter(f)} style={[styles.filter, filter === f && styles.filterOn]} accessibilityRole="button" accessibilityState={{ selected: filter === f }} aria-pressed={filter === f}>
                  <AppText weight="bold" size={12} color={filter === f ? '#92400E' : '#6B7280'}>{t(`coinTools.filter${f === 'all' ? 'All' : f === 'in' ? 'In' : 'Out'}`)}</AppText>
                </Pressable>
              ))}
            </View>
          </View>
          {rows.map((item) => (
            <View key={item.id} style={styles.historyItem}>
              <TxnRow txn={item} />
            </View>
          ))}
          <View style={styles.historyFooter}>
            {txns.isLoading ? <Loading /> : (
              <>
                {txns.isLoadingError ? <ErrorState error={txns.error} onRetry={txns.refetch} /> : !rows.length && (
                  <StateView icon="swap-vertical-outline" title={txns.hasNextPage ? t('wallet.noMatchesLoaded') : all.length ? t('coinTools.emptyFiltered') : t('wallet.noHistory')} />
                )}
                {txns.isFetchNextPageError && (
                  <ErrorState error={txns.error} onRetry={() => void txns.fetchNextPage()} />
                )}
                {txns.hasNextPage && !txns.isFetchNextPageError && (
                  <PetAnchor id="wallet.loadMore">
                    <Button title={t('wallet.more')} variant="ghost" onPress={() => void txns.fetchNextPage()} loading={txns.isFetchingNextPage} />
                  </PetAnchor>
                )}
              </>
            )}
          </View>
        </PetAnchor>
      </ScrollView>
    </Screen>
  );
}

function Action({ icon, label, onPress, disabled }: { icon: ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[styles.action, disabled && { opacity: 0.4 }]} accessibilityRole="button" accessibilityLabel={label}>
      <View style={styles.actionIcon}><Ionicons name={icon} size={22} color="#92400E" /></View>
      <AppText weight="bold" size={11.5} style={{ textAlign: 'center', lineHeight: 14 }} numberOfLines={2}>{label}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  historyHeader: { padding: 16, paddingBottom: 8, borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md, borderWidth: 1, borderBottomWidth: 0, borderColor: '#E5E7EB', backgroundColor: '#FFFFFF' },
  historyItem: { paddingHorizontal: 16, borderLeftWidth: 1, borderRightWidth: 1, borderColor: '#E5E7EB', backgroundColor: '#FFFFFF' },
  historyFooter: { padding: 16, paddingTop: 8, borderBottomLeftRadius: radius.md, borderBottomRightRadius: radius.md, borderWidth: 1, borderTopWidth: 0, borderColor: '#E5E7EB', backgroundColor: '#FFFFFF' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  action: { flex: 1, minWidth: 72, alignItems: 'center', gap: 6, paddingVertical: 12, paddingHorizontal: 4, borderRadius: radius.md, backgroundColor: '#FFFBEB' },
  actionIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FEF3C7', alignItems: 'center', justifyContent: 'center' },
  guide: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: radius.md, backgroundColor: '#EFF6FF' },
  filters: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  filter: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: '#F3F4F6' },
  filterOn: { backgroundColor: '#FDE68A' },
  frozen: { flexDirection: 'row', gap: 8, alignItems: 'center', padding: 12, borderRadius: 12, backgroundColor: '#FEF2F2' },
  referralCard: { backgroundColor: '#FFFBEB', borderColor: '#FDE68A', borderWidth: 1.5 },
  referralIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: palette.amber, alignItems: 'center', justifyContent: 'center' },
  tierPill: { flex: 1, backgroundColor: '#FEF3C7', paddingVertical: 6, borderRadius: radius.sm, alignItems: 'center', borderWidth: 1, borderColor: '#FCD34D' },
});
