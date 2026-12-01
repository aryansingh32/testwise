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
import { AppText, Button, ErrorState, Loading, Pill, Screen, StateView } from '../../components/ui';
import { CoinIcon, fmtCoins, useCoinName, useWallet } from '../../components/Wallet';
import { api, ApiError } from '../../lib/api';
import { newKey, useLocalized } from '../../lib/format';
import { emitPetIntent } from '../../pet/intent';
import { palette, radius } from '../../theme/tokens';

export default function TopUp() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ returnTo?: string }>();
  // Only known internal purchase destinations are accepted; never redirect to an arbitrary URL.
  const returnTo = typeof params.returnTo === 'string' && /^\/(series|tournament)\/[a-zA-Z0-9_%.-]+$/.test(params.returnTo) ? params.returnTo : null;
  const L = useLocalized();
  const qc = useQueryClient();
  const coinName = useCoinName();
  const w = useWallet();
  const packs = useQuery({ queryKey: ['coin-packs'], queryFn: () => api<CoinPackDto[]>('/v1/wallet/packs') });
  const [selected, setSelected] = useState<string | null>(null);
  const [checkout, setCheckout] = useState<CheckoutDto | null>(null);
  const [busy, setBusy] = useState(false);
  // One idempotency key per selected pack, so double taps never create two orders.
  const [key, setKey] = useState(newKey());

  const pack = packs.data?.find((p) => p.id === selected) ?? null;

  async function buy() {
    if (!pack || busy || checkout) return;
    setBusy(true);
    try {
      const c = await api<CheckoutDto>('/v1/wallet/topup', { method: 'POST', body: { packId: pack.id, idempotencyKey: key } });
      if (c.completed && c.order.kind === 'COIN_TOPUP' && c.order.status === 'PAID') done(c.order);
      else setCheckout(c);
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function done(order: OrderDto) {
    if (order.kind !== 'COIN_TOPUP' || order.status !== 'PAID') return;
    setCheckout(null);
    void qc.invalidateQueries({ queryKey: ['wallet'] });
    void qc.invalidateQueries({ queryKey: ['wallet-txns'] });
    emitPetIntent({
      type: 'payment_succeeded',
      orderId: order.id,
      coinsAdded: pack ? pack.coins + pack.bonusCoins : 0,
      timestamp: Date.now(),
    });
    Alert.alert(t('wallet.paymentConfirmed'), t('wallet.paymentConfirmedBody'));
    if (returnTo) router.replace(returnTo as '/series/[slug]');
    else if (router.canGoBack()) router.back();
    else router.replace('/wallet');
  }

  return (
    <Screen>
      <Header title={t('wallet.topUpTitle', { coin: coinName })} fallback="/wallet" />
      {packs.isLoading ? <Loading /> : packs.error ? <ErrorState error={packs.error} onRetry={packs.refetch} /> : !packs.data?.length ? (
        <StateView icon="cart-outline" title={t('wallet.noPacks')} />
      ) : (
        <>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, paddingTop: 4, gap: 12 }}>
            {w.data && <AppText size={13} muted>{t('wallet.currentBalance', { coins: fmtCoins(w.data.wallet.available), coin: coinName })}</AppText>}
            {packs.data.map((p) => {
              const on = p.id === selected;
              return (
                <Pressable key={p.id} disabled={busy || !!checkout} onPress={() => { if (p.id !== selected) { setSelected(p.id); setKey(newKey()); } }} style={[styles.pack, on && styles.packOn]} accessibilityRole="radio" accessibilityState={{ selected: on, disabled: busy || !!checkout }}>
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
              );
            })}
            <AppText size={12} muted style={{ marginTop: 8 }}>{t('wallet.topUpNote')}</AppText>
          </ScrollView>
          <View style={[styles.footer, { paddingBottom: 20 + insets.bottom }]}>
            <Button title={pack ? t('wallet.pay', { amount: formatRupees(pack.pricePaise) }) : t('wallet.choosePack')} onPress={buy} disabled={!pack || w.data?.wallet.frozen} loading={busy} />
          </View>
        </>
      )}
      <CheckoutSheet checkout={checkout} onClose={() => setCheckout(null)} onPaid={done} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  pack: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.lg, borderWidth: 2, borderColor: '#EEF0F3', backgroundColor: '#FFFFFF' },
  packOn: { borderColor: palette.amber, backgroundColor: '#FFFBEB' },
  footer: { padding: 20, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#EEF0F3' },
});
