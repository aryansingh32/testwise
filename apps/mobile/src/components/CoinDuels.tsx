import { Ionicons } from '@expo/vector-icons';
import type { PaidDuelOfferDto } from '@testwise/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { PetAnchor } from '../pet/anchors';
import { emitPetIntent } from '../pet/intent';
import { usePetScrollContainer } from '../pet/scroll';
import { Alert } from '../lib/alert';
import { api, ApiError } from '../lib/api';
import { duelSocket } from '../lib/duelSocket';
import { useLocalized } from '../lib/format';
import { useSession } from '../lib/session';
import { trackTelemetryFunnel } from '../lib/telemetry';
import { palette, radius } from '../theme/tokens';
import { CoinIcon, fmtCoins, useWallet } from './Wallet';
import { AppText, Button, ErrorState, StateView, Loading, arena } from './ui';

function OfferCard({
  o,
  balance,
  onJoin,
  busy,
  isFirst = false,
}: {
  o: PaidDuelOfferDto;
  balance: number | null;
  onJoin: (o: PaidDuelOfferDto) => void;
  busy: boolean;
  isFirst?: boolean;
}) {
  const { t } = useTranslation();
  const L = useLocalized();
  const canAfford = balance !== null && balance >= o.entryCoins;
  const full = o.openRooms + o.waitingRooms === 0;
  const resume = !!o.myRoom;
  const content = (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <View style={{ flex: 1 }}>
          <AppText weight="extrabold" size={16} theme={arena} numberOfLines={2}>{L(o.titleEn, o.titleHi)}</AppText>
          <AppText size={12} theme={arena} muted>{t('coinDuels.questions', { q: o.questionCount, s: o.secondsPerQuestion })}{o.examName ? ` · ${L(o.examName.en, o.examName.hi)}` : ''}</AppText>
        </View>
        <View style={styles.sword}><Ionicons name="flash" size={18} color="#1F2937" /></View>
      </View>
      <View style={styles.stakes}>
        <View style={styles.stake}>
          <AppText size={11} color="rgba(255,255,255,0.6)">{t('coinDuels.entry')}</AppText>
          <View style={styles.coinRow}><CoinIcon size={16} /><AppText weight="extrabold" size={20} color="#FFFFFF">{fmtCoins(o.entryCoins)}</AppText></View>
        </View>
        <Ionicons name="swap-horizontal" size={18} color="rgba(255,255,255,0.35)" />
        <View style={styles.stake}>
          <AppText size={11} color="rgba(255,255,255,0.6)">{t('coinDuels.prize')}</AppText>
          <View style={styles.coinRow}><CoinIcon size={16} /><AppText weight="extrabold" size={20} color={palette.green}>{fmtCoins(o.prizeCoins)}</AppText></View>
        </View>
      </View>
      <View style={styles.meta}>
        <AppText size={11} color="rgba(255,255,255,0.6)">{t('coinDuels.openRooms', { n: o.openRooms })} · {t('coinDuels.waitingRooms', { n: o.waitingRooms })}</AppText>
      </View>
      {!o.eligible ? (
        <AppText size={12} color="#FCA5A5">{L(o.ineligibleReasonEn, o.ineligibleReasonHi) ?? t('coinDuels.notEligible')}</AppText>
      ) : resume ? (
        <PetAnchor id="coin.joinOffer" route="/arena" subTab="coin" label={t('coinDuels.inRoom')} funnel="coin_duel">
          <Button title={t('coinDuels.inRoom')} variant="light" onPress={() => onJoin(o)} />
        </PetAnchor>
      ) : (
        <>
          <PetAnchor id="coin.joinOffer" route="/arena" subTab="coin" label={t('coinDuels.join', { coins: o.entryCoins })} funnel="coin_duel">
            <Button title={full ? t('coinDuels.full') : busy ? t('coinDuels.joining') : t('coinDuels.join', { coins: o.entryCoins })} disabled={full || !canAfford || busy} onPress={() => onJoin(o)} />
          </PetAnchor>
          {balance !== null && !canAfford && (
            <PetAnchor id="coin.shortfallTopup" route="/arena" subTab="coin" label={t('coinDuels.needCoins', { coins: o.entryCoins })} funnel="topup">
              <Pressable
                accessibilityRole="button"
                style={{ minHeight: 44, justifyContent: 'center' }}
                onPress={() => {
                  trackTelemetryFunnel('coin_duel', 'shortfall_topup', '/arena', { offerId: o.id });
                  emitPetIntent({
                    type: 'coin_shortfall',
                    kind: 'duel',
                    slugOrId: o.id,
                    titleEn: o.titleEn,
                    titleHi: o.titleHi,
                    verifiedPriceCoins: o.entryCoins,
                    availableCoins: balance,
                    returnTo: '/arena?tab=coin',
                    timestamp: Date.now(),
                  });
                }}
              >
                <AppText size={12} color="#FCD34D" weight="semibold">
                  {t('coinDuels.needCoins', { coins: o.entryCoins })}
                </AppText>
              </Pressable>
            </PetAnchor>
          )}
        </>
      )}
    </View>
  );
  return isFirst ? (
    <PetAnchor id="coin.offerCard" route="/arena" subTab="coin" label={L(o.titleEn, o.titleHi) ?? o.titleEn} funnel="coin_duel">
      {content}
    </PetAnchor>
  ) : (
    content
  );
}

/** Admin-created coin duels. The app only names the duel it wants; amounts, eligibility and results all come from the server. */
export function CoinDuels({ header }: { header?: ReactNode } = {}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const wallet = useWallet();
  const [busyId, setBusyId] = useState<string | null>(null);
  const offers = useQuery({
    queryKey: ['paid-duels'],
    queryFn: () => api<PaidDuelOfferDto[]>('/v1/duels/paid'),
    staleTime: 10_000,
    refetchInterval: () => (duelSocket().connected ? 45_000 : 20_000),
  });

  useEffect(() => {
    let sock: ReturnType<typeof duelSocket> | null = null;
    try {
      sock = duelSocket();
    } catch {
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const syncOffers = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        void qc.invalidateQueries({ queryKey: ['paid-duels'] });
      }, 350);
    };
    sock.on('paid:lobby_update', syncOffers);
    sock.on('paid:room_state', syncOffers);
    sock.on('paid:matched', syncOffers);
    sock.on('paid:cancelled', syncOffers);
    return () => {
      if (timer) clearTimeout(timer);
      sock?.off('paid:lobby_update', syncOffers);
      sock?.off('paid:room_state', syncOffers);
      sock?.off('paid:matched', syncOffers);
      sock?.off('paid:cancelled', syncOffers);
    };
  }, [qc]);
  const { config, user } = useSession();
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('arena-coin', 0);
  const earnedOnly = !user?.dateOfBirth || user.isMinor || (config?.['duels.paid']?.entrySource ?? 'EARNED_ONLY') === 'EARNED_ONLY';
  // Only a hint for the button: the server decides which coins may pay and re-checks everything on join.
  const balance = (earnedOnly ? wallet.data?.wallet.earned : wallet.data?.wallet.available) ?? null;

  async function join(o: PaidDuelOfferDto) {
    if (o.myRoom) {
      trackTelemetryFunnel('coin_duel', 'resume_offer', '/arena', { offerId: o.id, entryCoins: o.entryCoins });
      router.push({ pathname: '/duels/play', params: { paid: '1', room: o.myRoom.id, entry: String(o.entryCoins), prize: String(o.prizeCoins) } });
      return;
    }
    trackTelemetryFunnel('coin_duel', 'join_offer', '/arena', { offerId: o.id, entryCoins: o.entryCoins });
    setBusyId(o.id);
    try {
      const r = await api<{ roomId: string; status: string }>(`/v1/duels/paid/offers/${o.id}/join`, { method: 'POST' });
      void qc.invalidateQueries({ queryKey: ['wallet'] });
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
      router.push({ pathname: '/duels/play', params: { paid: '1', room: r.roomId, entry: String(o.entryCoins), prize: String(o.prizeCoins) } });
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <ScrollView ref={bindScrollRef} onScroll={onPetScroll} scrollEventThrottle={32} contentContainerStyle={{ paddingBottom: 40, maxWidth: 1100, width: '100%', alignSelf: 'center' }} refreshControl={<RefreshControl refreshing={offers.isRefetching} onRefresh={() => { void offers.refetch(); void wallet.refetch(); }} tintColor="#FFFFFF" />}>
      {header}
      <View style={{ padding: 20, paddingTop: 12, gap: 14 }}>
      <PetAnchor id="coin.balance" route="/arena" subTab="coin">
      <View style={styles.balance}>
        <CoinIcon size={20} />
        <AppText weight="bold" size={14} color="#FFFFFF" style={{ flex: 1 }}>
          {balance === null ? t(wallet.isLoading ? 'common.loading' : 'coinDuels.balanceUnavailable') : t(earnedOnly ? 'coinDuels.earnedBalance' : 'coinDuels.balance', { coins: fmtCoins(balance) })}
        </AppText>
        <PetAnchor id="coin.walletLink" route="/arena" subTab="coin" label={t(wallet.error ? 'common.retry' : 'wallet.title')} funnel="topup">
          <Pressable accessibilityRole="button" onPress={() => wallet.error ? void wallet.refetch() : router.push('/wallet')} style={({ pressed }) => [styles.walletLink, pressed && { opacity: 0.75 }]}>
            <AppText weight="bold" size={12} color={palette.amber}>{t(wallet.error ? 'common.retry' : 'wallet.title')}</AppText>
            <Ionicons name={wallet.error ? 'refresh' : 'chevron-forward'} size={14} color={palette.amber} />
          </Pressable>
        </PetAnchor>
      </View>
      </PetAnchor>
      {earnedOnly && <AppText size={12} theme={arena} muted>{t('coinDuels.earnedOnly')}</AppText>}
      <AppText size={12} theme={arena} muted>{t('coinDuels.rules')}</AppText>
      <PetAnchor id="coin.offers" route="/arena" subTab="coin" style={{ gap: 14 }}>
      {offers.isLoading ? <Loading theme={arena} /> : offers.error && !offers.data ? <ErrorState error={offers.error} onRetry={offers.refetch} theme={arena} /> : !offers.data?.length ? (
        <StateView theme={arena} icon="flash-outline" title={t('coinDuels.none')} />
      ) : offers.data.map((o, idx) => <OfferCard key={o.id} o={o} balance={balance} onJoin={join} busy={busyId === o.id} isFirst={idx === 0} />)}
      </PetAnchor>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  balance: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: '#16244D', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  walletLink: { flexDirection: 'row', alignItems: 'center', gap: 3, minHeight: 48, paddingLeft: 8 },
  card: { padding: 16, gap: 12, borderRadius: radius.lg, backgroundColor: '#0F1B3D', borderWidth: 1, borderColor: 'rgba(245,158,11,0.25)' },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sword: { width: 36, height: 36, borderRadius: 18, backgroundColor: palette.amber, alignItems: 'center', justifyContent: 'center' },
  stakes: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingVertical: 10, borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.04)' },
  stake: { alignItems: 'center', gap: 2 },
  coinRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  meta: { flexDirection: 'row', justifyContent: 'space-between' },
});
