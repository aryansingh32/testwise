import { Ionicons } from '@expo/vector-icons';
import { REWARD_KIND_INFO, type RewardKind } from '@testwise/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Image, Pressable, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Header } from '../../components/Header';
import { AppText, Chip, ErrorState, Loading, Screen, StateView } from '../../components/ui';
import { CoinIcon, fmtCoins, useRewards, useWallet } from '../../components/Wallet';
import { resolveMediaUrl } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { PetAnchor } from '../../pet/anchors';
import { PetHelpButton, usePetPage } from '../../pet/PetProvider';
import { usePetScrollContainer } from '../../pet/scroll';
import { palette, radius } from '../../theme/tokens';

export default function Rewards() {
  const { t } = useTranslation();
  const L = useLocalized();
  const { language } = useSession();
  const { width } = useWindowDimensions();
  const cols = width >= 768 ? 3 : width >= 480 ? 2 : 1;
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('wallet-rewards', 0);
  usePetPage({ route: '/wallet/rewards', pageKey: 'wallet_rewards', scrollKey: 'wallet-rewards' });
  const q = useRewards();
  const w = useWallet();
  const [kind, setKind] = useState<RewardKind | null>(null);
  const kinds = [...new Set((q.data ?? []).map((r) => r.kind))];
  const rows = (q.data ?? []).filter((r) => !kind || r.kind === kind);

  return (
    <Screen>
      <Header title={t('wallet.rewards')} fallback="/wallet" petAnchorId="rewards.overview" right={<PetHelpButton />} />
      <View style={styles.container}>
        <PetAnchor id="rewards.balance">
          {w.data && (
            <View style={styles.balance}>
              <CoinIcon />
              <AppText weight="bold" size={14}>{fmtCoins(w.data.wallet.available)}</AppText>
              <AppText size={12} muted>· {t('wallet.earnedShort', { coins: fmtCoins(w.data.wallet.earned) })}</AppText>
            </View>
          )}
        </PetAnchor>
        {kinds.length > 1 && (
          <PetAnchor id="rewards.filters">
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 20, paddingBottom: 8 }} style={{ flexGrow: 0 }}>
              <Chip label={t('wallet.all')} active={!kind} onPress={() => setKind(null)} />
              {kinds.map((k) => <Chip key={k} label={language === 'HI' ? REWARD_KIND_INFO[k].labelHi : REWARD_KIND_INFO[k].labelEn} active={kind === k} onPress={() => setKind(k)} />)}
            </ScrollView>
          </PetAnchor>
        )}
      </View>
      {q.isLoading ? <Loading /> : q.error ? (
        <PetAnchor id="rewards.retry">
          <ErrorState error={q.error} onRetry={q.refetch} />
        </PetAnchor>
      ) : (
        <PetAnchor id="rewards.list" style={{ flex: 1 }}>
          <FlatList
            ref={bindScrollRef}
            onScroll={onPetScroll}
            scrollEventThrottle={32}
            key={`rewards-cols-${cols}`}
            data={rows}
            keyExtractor={(r) => r.id}
            numColumns={cols}
            columnWrapperStyle={cols > 1 ? { gap: 12 } : undefined}
            contentContainerStyle={{ padding: 20, paddingTop: 8, gap: 12, flexGrow: 1, maxWidth: 880, width: '100%', alignSelf: 'center' }}
            refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={q.refetch} tintColor={palette.amber} />}
            ListEmptyComponent={<PetAnchor id="rewards.empty"><StateView icon="gift-outline" title={t('wallet.noRewards')} /></PetAnchor>}
            renderItem={({ item: r }) => {
              const affordable = w.data ? (r.allowPurchasedCoins ? w.data.wallet.available : w.data.wallet.earned) >= r.coinCost : true;
              const cellMax = cols === 3 ? '33.33%' : cols === 2 ? '50%' : '100%';
              return (
                <PetAnchor key={r.id} id={`rewards.card.${r.id}`} style={{ flex: 1, minWidth: 0, maxWidth: cellMax }}>
                  <Pressable style={[styles.card, !r.inStock && { opacity: 0.5 }]} onPress={() => router.push({ pathname: '/wallet/reward/[id]', params: { id: r.id } })} accessibilityRole="button">
                    <View style={styles.image}>
                      {r.imageUrl ? <Image source={{ uri: resolveMediaUrl(r.imageUrl) ?? r.imageUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : <Ionicons name={REWARD_KIND_INFO[r.kind].icon as never} size={40} color={palette.amberDark} />}
                      {!r.inStock && <View style={styles.soldOut}><AppText weight="bold" size={11} color="#FFFFFF">{t('wallet.soldOut')}</AppText></View>}
                    </View>
                    <View style={{ padding: 12, gap: 4 }}>
                      <AppText weight="bold" size={14} numberOfLines={2}>{L(r.titleEn, r.titleHi)}</AppText>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <CoinIcon size={14} />
                        <AppText numeric weight="extrabold" size={14} color={affordable ? palette.ink : '#B91C1C'}>{fmtCoins(r.coinCost)}</AppText>
                      </View>
                      {!r.allowPurchasedCoins && <AppText size={11} color="#6D28D9">{t('wallet.earnedOnly')}</AppText>}
                      {r.stockLeft !== null && r.inStock && r.stockLeft <= 10 && <AppText size={11} color="#B91C1C">{t('wallet.left', { count: r.stockLeft })}</AppText>}
                    </View>
                  </Pressable>
                </PetAnchor>
              );
            }}
          />
        </PetAnchor>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { maxWidth: 880, width: '100%', alignSelf: 'center' },
  balance: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 20, paddingBottom: 10 },
  card: { flex: 1, width: '100%', minHeight: 44, borderRadius: radius.md, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#EEF0F3', overflow: 'hidden' },
  image: { height: 118, backgroundColor: '#FFFBEB', alignItems: 'center', justifyContent: 'center' },
  soldOut: { position: 'absolute', top: 8, left: 8, backgroundColor: '#B91C1C', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
});
