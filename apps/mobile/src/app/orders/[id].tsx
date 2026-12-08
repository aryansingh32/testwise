import { Ionicons } from '@expo/vector-icons';
import { formatRupees, type OrderDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Share, View } from 'react-native';
import { DetailState, Header } from '../../components/Header';
import { AppText, Button, Card, Screen } from '../../components/ui';
import { useCoinPrice } from '../../components/Wallet';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { useSession } from '../../lib/session';
import { PetAnchor } from '../../pet/anchors';
import { PetHelpButton, usePetPage } from '../../pet/PetProvider';
import { usePetScrollContainer } from '../../pet/scroll';
import { palette } from '../../theme/tokens';

const color = (s: string) => (s === 'PAID' ? palette.green : s === 'REFUNDED' || s === 'REFUND_PENDING' ? palette.blue : s === 'CREATED' ? palette.amber : palette.red);

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 6 }}>
      <AppText size={13} muted>{k}</AppText>
      <AppText size={13} weight={strong ? 'extrabold' : 'semibold'} style={{ flexShrink: 1, textAlign: 'right' }}>{v}</AppText>
    </View>
  );
}

export default function OrderReceipt() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const { language } = useSession();
  const coinPrice = useCoinPrice();
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('order-detail', 0);
  usePetPage({
    route: `/orders/${id ?? ''}`,
    pageKey: 'order_detail',
    scrollKey: 'order-detail',
    mode: 'quiet_help_only',
  });
  const { data: o, error, isLoading, refetch } = useQuery({ queryKey: ['order', id], queryFn: () => api<OrderDto>(`/v1/me/orders/${id}`) });
  if (isLoading || error || !o) return <DetailState title={t('orders.title')} fallback="/orders" loading={isLoading} error={error} onRetry={refetch} petAnchorId="order.overview" right={<PetHelpButton />} />;
  const fmtAmt = (paise: number) => (o.provider === 'COINS' ? coinPrice(paise) : formatRupees(paise));
  const gatewayLabel = t(`orders.providers.${o.provider}`, { defaultValue: o.provider });
  const receiptText = [`Testwise receipt ${o.receiptNo}`, o.descriptionEn, `Amount: ${fmtAmt(o.amountPaise)}`, `Status: ${o.status}`, o.paidAt ? `Paid: ${formatDateTime(o.paidAt, 'EN')}` : '', o.providerPaymentId ? `Payment ID: ${o.providerPaymentId}` : ''].filter(Boolean).join('\n');
  return (
    <Screen>
      <Header
        title={o.receiptNo}
        fallback="/orders"
        petAnchorId="order.overview"
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <PetHelpButton />
            <Pressable
              onPress={() => Share.share({ message: receiptText })}
              accessibilityRole="button"
              accessibilityLabel={t('common.share', { defaultValue: 'Share' })}
              style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name="share-outline" size={22} color={palette.ink} />
            </Pressable>
          </View>
        }
      />
      <ScrollView ref={bindScrollRef} onScroll={onPetScroll} scrollEventThrottle={32} contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 560, width: '100%', alignSelf: 'center' }}>
        <PetAnchor id="order.status" style={{ gap: 16 }}>
          <Card style={{ alignItems: 'center', gap: 6, paddingVertical: 24 }}>
            <Ionicons name={o.status === 'PAID' ? 'checkmark-circle' : o.status.startsWith('REFUND') ? 'return-up-back' : 'time'} size={44} color={color(o.status)} />
            <AppText weight="extrabold" size={28}>{fmtAmt(o.amountPaise)}</AppText>
            <AppText weight="bold" size={13} color={color(o.status)}>{t(`orders.status.${o.status}`)}</AppText>
          </Card>
          <Card>
            <Row k={t('orders.item')} v={o.descriptionEn} />
            {o.discountPaise > 0 && <Row k={`${t('checkout.discount')} (${o.couponCode})`} v={`−${fmtAmt(o.discountPaise)}`} />}
            <Row k={t('checkout.payable')} v={fmtAmt(o.amountPaise)} strong />
            <Row k={t('orders.receipt')} v={o.receiptNo} />
            {o.paidAt && <Row k={t('orders.paidOnLabel')} v={formatDateTime(o.paidAt, language)} />}
            {o.providerPaymentId && <Row k={t('orders.paymentId')} v={o.providerPaymentId} />}
            <Row k={t('orders.gateway')} v={gatewayLabel} />
          </Card>
          {o.refunds.length > 0 && (
            <Card style={{ gap: 6 }}>
              <AppText weight="bold" size={15}>{t('orders.refunds')}</AppText>
              {o.refunds.map((r) => <Row key={r.id} k={`${r.reason} · ${formatDateTime(r.createdAt, language)}`} v={`${fmtAmt(r.amountPaise)} · ${r.status}`} />)}
            </Card>
          )}
        </PetAnchor>
        <PetAnchor id="order.actions">
          <Button title={t('orders.help')} variant="secondary" icon="help-circle-outline" onPress={() => router.push({ pathname: '/support/new', params: { category: 'PAYMENT', orderId: o.id, subject: `Payment ${o.receiptNo}` } })} />
        </PetAnchor>
      </ScrollView>
    </Screen>
  );
}
