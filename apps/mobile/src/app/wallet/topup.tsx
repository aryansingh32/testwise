import { Ionicons } from '@expo/vector-icons';
import { formatRupees, type CheckoutDto, type CoinPackDto, type OrderDto } from '@testwise/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/alert';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CheckoutSheet } from '../../components/Checkout';
import { Header } from '../../components/Header';
import { PetAnchor } from '../../pet/anchors';
import { PetHelpButton, usePetAvailable, usePetPage } from '../../pet/PetProvider';
import { isSafeTopUpReturnTo } from '../../lib/topup-return';
import { usePetScrollContainer } from '../../pet/scroll';
import { AppText, Button, ErrorState, Loading, Pill, Screen, StateView } from '../../components/ui';
import { CoinIcon, fmtCoins, useCoinName, useWallet } from '../../components/Wallet';
import { api, ApiError } from '../../lib/api';
import { newKey, useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { trackTelemetryFunnel } from '../../lib/telemetry';
import { emitPetIntent } from '../../pet/intent';
import { palette, radius } from '../../theme/tokens';

export default function TopUp() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ returnTo?: string }>();
  // Only known internal purchase destinations are accepted; never redirect to an arbitrary URL.
  const returnTo = isSafeTopUpReturnTo(params.returnTo) ? params.returnTo : null;
  const L = useLocalized();
  const { user, config } = useSession();
  const petAvailable = usePetAvailable();
  const qc = useQueryClient();
  const coinName = useCoinName();
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('wallet-topup', 0);
  usePetPage({ route: '/wallet/topup', pageKey: 'wallet_topup', scrollKey: 'wallet-topup', mode: 'quiet_help_only' });
  const w = useWallet();
  const packs = useQuery({ queryKey: ['coin-packs'], queryFn: () => api<CoinPackDto[]>('/v1/wallet/packs') });
  const [selected, setSelected] = useState<string | null>(null);
  const [checkout, setCheckout] = useState<CheckoutDto | null>(null);
  const [busy, setBusy] = useState(false);
  // One idempotency key per selected pack, so double taps never create two orders.
  const [key, setKey] = useState(newKey());

  const walletSettings: { topUpEnabled?: boolean; minorTopUpAllowed?: boolean } | undefined =
    w.data?.settings ?? config?.['wallet.settings'];
  const minorTopUpAllowed =
    (walletSettings?.minorTopUpAllowed ?? config?.['wallet.settings']?.minorTopUpAllowed) === true;
  const topUpPaused = w.data?.settings?.topUpEnabled === false || walletSettings?.topUpEnabled === false;
  const dobRequiredNotice = !!walletSettings && !user?.dateOfBirth && !minorTopUpAllowed;
  const minorBlocked = !!walletSettings && !!user?.dateOfBirth && user.isMinor && !minorTopUpAllowed;
  const purchaseBlocked = !!w.data?.wallet.frozen || topUpPaused || dobRequiredNotice || minorBlocked;
  const pack = packs.data?.find((p) => p.id === selected) ?? null;

  async function buy() {
    if (!pack || busy || checkout || purchaseBlocked) return;
    trackTelemetryFunnel('topup', 'pay_tap', '/wallet/topup', {
      packId: pack.id,
      coins: pack.coins,
      bonusCoins: pack.bonusCoins,
      pricePaise: pack.pricePaise,
    });
    setBusy(true);
    try {
      const c = await api<CheckoutDto>('/v1/wallet/topup', { method: 'POST', body: { packId: pack.id, idempotencyKey: key } });
      if (c.completed && c.order.kind === 'COIN_TOPUP' && c.order.status === 'PAID') done(c.order);
      else if (c.provider === 'MANUAL_UPI') {
        void qc.invalidateQueries({ queryKey: ['orders'] });
        router.push({ pathname: '/orders/[id]', params: { id: c.order.id, ...(returnTo && { returnTo }) } });
      } else {
        trackTelemetryFunnel('topup', 'checkout_open', '/wallet/topup', {
          packId: pack.id,
          orderId: c.order.id,
          pricePaise: pack.pricePaise,
        });
        setCheckout(c);
      }
    } catch (e) {
      if (!(e instanceof ApiError) || !e.transient) {
        setKey(newKey());
      }
      Alert.alert(t('common.error'), e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function done(order: OrderDto) {
    if (order.kind !== 'COIN_TOPUP' || order.status !== 'PAID') return;
    setCheckout(null);
    trackTelemetryFunnel('topup', 'purchased', '/wallet/topup', {
      orderId: order.id,
      packId: pack?.id,
      coinsAdded: pack ? pack.coins + pack.bonusCoins : 0,
    });
    void qc.invalidateQueries({ queryKey: ['wallet'] });
    void qc.invalidateQueries({ queryKey: ['wallet-txns'] });
    emitPetIntent({
      type: 'payment_succeeded',
      orderId: order.id,
      coinsAdded: pack ? pack.coins + pack.bonusCoins : 0,
      timestamp: Date.now(),
    });
    Alert.alert(t('wallet.paymentConfirmed'), t('wallet.paymentConfirmedBody'));
    if (returnTo) router.replace(returnTo as never);
    else if (router.canGoBack()) router.back();
    else router.replace('/wallet');
  }

  return (
    <Screen>
      <Header
        title={t('wallet.topUpTitle', { coin: coinName })}
        fallback="/wallet"
        petAnchorId="wallet.topup.title"
        right={petAvailable ? <PetAnchor id="wallet.topup.overview"><PetHelpButton /></PetAnchor> : undefined}
      />
      {packs.isLoading ? <Loading /> : packs.error ? <ErrorState error={packs.error} onRetry={packs.refetch} /> : !packs.data?.length ? (
        <StateView icon="cart-outline" title={t('wallet.noPacks')} />
      ) : (
        <>
          <ScrollView ref={bindScrollRef} onScroll={onPetScroll} scrollEventThrottle={32} style={{ flex: 1 }} contentContainerStyle={{ padding: 20, paddingTop: 4, gap: 12, maxWidth: 880, width: '100%', alignSelf: 'center' }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <PetAnchor id="wallet.topup.balance">
                {w.data && <AppText size={13} muted>{t('wallet.currentBalance', { coins: fmtCoins(w.data.wallet.available), coin: coinName })}</AppText>}
              </PetAnchor>
              <Button title={t('orders.title')} variant="ghost" icon="receipt-outline" onPress={() => router.push('/orders')} />
            </View>
            {topUpPaused ? (
              <View style={styles.notice} accessibilityLiveRegion="polite">
                <View style={styles.noticeRow}>
                  <Ionicons name="pause-circle-outline" size={20} color={palette.amberDark} />
                  <AppText size={13} color="#92400E" style={{ flex: 1 }}>{t('wallet.topUpPaused')}</AppText>
                </View>
              </View>
            ) : w.data?.wallet.frozen ? (
              <View style={[styles.notice, styles.noticeDanger]} accessibilityLiveRegion="polite">
                <View style={styles.noticeRow}>
                  <Ionicons name="lock-closed" size={20} color="#B91C1C" />
                  <AppText size={13} color="#B91C1C" style={{ flex: 1 }}>{t('wallet.frozen')}</AppText>
                </View>
              </View>
            ) : dobRequiredNotice ? (
              <PetAnchor id="wallet.topup.dobCta">
                <View style={styles.notice} accessibilityLiveRegion="polite">
                  <View style={styles.noticeRow}>
                    <Ionicons name="calendar-outline" size={20} color="#92400E" />
                    <AppText size={13} color="#92400E" style={{ flex: 1 }}>{t('wallet.dobRequiredNotice')}</AppText>
                  </View>
                  <Button title={t('wallet.addDob')} size="md" onPress={() => router.push('/settings')} />
                </View>
              </PetAnchor>
            ) : minorBlocked ? (
              <View style={styles.notice} accessibilityLiveRegion="polite">
                <View style={styles.noticeRow}>
                  <Ionicons name="information-circle-outline" size={20} color="#92400E" />
                  <AppText size={13} color="#92400E" style={{ flex: 1 }}>{t('wallet.minorTopUpDisabled')}</AppText>
                </View>
              </View>
            ) : null}
            <PetAnchor id="wallet.topup.packs" style={{ gap: 12 }}>
              {packs.data.map((p) => {
                const on = p.id === selected;
                const packDisabled = busy || !!checkout || topUpPaused;
                return (
                  <PetAnchor key={p.id} id={`wallet.topup.pack.${p.id}`}>
                    <Pressable
                      disabled={packDisabled}
                      onPress={() => {
                        if (p.id !== selected) {
                          setSelected(p.id);
                          setKey(newKey());
                        }
                        trackTelemetryFunnel('topup', 'pack_select', '/wallet/topup', {
                          packId: p.id,
                          coins: p.coins,
                          bonusCoins: p.bonusCoins,
                          pricePaise: p.pricePaise,
                        });
                      }}
                      style={[styles.pack, on && styles.packOn, topUpPaused && { opacity: 0.55 }]}
                      accessibilityRole="radio"
                      accessibilityLabel={t('wallet.packOption', {
                        title: L(p.titleEn, p.titleHi),
                        coins: fmtCoins(p.coins + p.bonusCoins),
                        coin: coinName,
                        price: formatRupees(p.pricePaise),
                      })}
                      accessibilityState={{ checked: on, disabled: packDisabled }}
                      aria-checked={on}
                    >
                      <CoinIcon size={40} />
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <AppText weight="extrabold" size={18}>{fmtCoins(p.coins)}</AppText>
                          {p.bonusCoins > 0 && <AppText weight="bold" size={13} color={palette.green}>+{fmtCoins(p.bonusCoins)} {t('wallet.bonus')}</AppText>}
                        </View>
                        <AppText size={12} muted>{L(p.titleEn, p.titleHi)}</AppText>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 4 }}>
                        {p.badgeEn && <Pill label={L(p.badgeEn, p.badgeHi) ?? ''} />}
                        <AppText weight="extrabold" size={17}>{formatRupees(p.pricePaise)}</AppText>
                      </View>
                    </Pressable>
                  </PetAnchor>
                );
              })}
            </PetAnchor>
            <PetAnchor id="wallet.topup.note"><AppText size={12} muted style={{ marginTop: 8 }}>{t('wallet.topUpNote')}</AppText></PetAnchor>
          </ScrollView>
          <View style={[styles.footer, { paddingBottom: 20 + insets.bottom }]}>
            <View style={{ maxWidth: 880, width: '100%', alignSelf: 'center' }}>
              <PetAnchor id="wallet.topup.pay">
                <Button title={pack ? t('wallet.pay', { amount: formatRupees(pack.pricePaise) }) : t('wallet.choosePack')} onPress={buy} disabled={!pack || purchaseBlocked} loading={busy} />
              </PetAnchor>
            </View>
          </View>
        </>
      )}
      <CheckoutSheet
        checkout={checkout}
        onClose={() => {
          setCheckout(null);
          setKey(newKey());
          trackTelemetryFunnel('topup', 'checkout_cancel', '/wallet/topup', { packId: pack?.id });
        }}
        onPaid={done}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  notice: { padding: 14, borderRadius: radius.md, borderWidth: 1, borderColor: '#FDE68A', backgroundColor: '#FFFBEB', gap: 10 },
  noticeDanger: { borderColor: '#FECACA', backgroundColor: '#FEF2F2' },
  noticeRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pack: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.lg, borderWidth: 2, borderColor: '#EEF0F3', backgroundColor: '#FFFFFF' },
  packOn: { borderColor: palette.amber, backgroundColor: '#FFFBEB' },
  footer: { padding: 20, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#EEF0F3' },
});
