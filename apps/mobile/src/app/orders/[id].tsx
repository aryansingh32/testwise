import { Ionicons } from '@expo/vector-icons';
import { formatRupees, type OrderDto } from '@testwise/shared';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Image, Linking, Pressable, ScrollView, Share, View } from 'react-native';
import { DetailState, Header } from '../../components/Header';
import { AppText, Button, Card, Input, Screen } from '../../components/ui';
import { useCoinPrice } from '../../components/Wallet';
import { ApiError, api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { isSafeTopUpReturnTo } from '../../lib/topup-return';
import { useSession } from '../../lib/session';
import { PetAnchor } from '../../pet/anchors';
import { PetHelpButton, usePetPage } from '../../pet/PetProvider';
import { usePetScrollContainer } from '../../pet/scroll';
import { palette, semanticColor } from '../../theme/tokens';

const color = (s: string) => (s === 'PAID' ? palette.green : s === 'REFUNDED' || s === 'REFUND_PENDING' ? palette.blue : (s === 'CREATED' || s === 'PENDING_REVIEW') ? semanticColor.actionText : palette.red);

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 6 }}>
      <AppText size={13} muted>{k}</AppText>
      <AppText size={13} weight={strong ? 'extrabold' : 'semibold'} style={{ flexShrink: 1, textAlign: 'right' }}>{v}</AppText>
    </View>
  );
}

export default function OrderReceipt() {
  const { id, returnTo } = useLocalSearchParams<{ id: string; returnTo?: string }>();
  const { t } = useTranslation();
  const { language } = useSession();
  const coinPrice = useCoinPrice();
  const qc = useQueryClient();
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('order-detail', 0);
  usePetPage({
    route: `/orders/${id ?? ''}`,
    pageKey: 'order_detail',
    scrollKey: 'order-detail',
    mode: 'quiet_help_only',
  });
  const { data: o, error, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['order', id],
    queryFn: () => api<OrderDto>(`/v1/me/orders/${id}`),
    refetchInterval: (query) => query.state.data?.status === 'PENDING_REVIEW' ? 30_000 : false,
  });
  const manualPaid = o?.provider === 'MANUAL_UPI' && o.status === 'PAID';
  useEffect(() => {
    if (!manualPaid) return;
    void qc.invalidateQueries({ queryKey: ['wallet'] });
    void qc.invalidateQueries({ queryKey: ['wallet-txns'] });
    void qc.invalidateQueries({ queryKey: ['orders'] });
  }, [manualPaid, qc]);
  if (isLoading || !o) return <DetailState title={t('orders.title')} fallback="/orders" loading={isLoading} error={error} onRetry={refetch} petAnchorId="order.overview" right={<PetHelpButton />} />;
  const fmtAmt = (paise: number) => (o.provider === 'COINS' ? coinPrice(paise) : formatRupees(paise));
  const gatewayLabel = t(`orders.providers.${o.provider}`, { defaultValue: o.provider });
  const receiptText = [`Testwise receipt ${o.receiptNo}`, o.descriptionEn, `Amount: ${fmtAmt(o.amountPaise)}`, `Status: ${o.status}`, o.paidAt ? `Paid: ${formatDateTime(o.paidAt, 'EN')}` : '', o.providerPaymentId && !o.manualUpi ? `Payment ID: ${o.providerPaymentId}` : ''].filter(Boolean).join('\n');
  return (
    <Screen>
      <Header
        title={o.receiptNo}
        fallback="/orders"
        petAnchorId="order.overview"
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <PetHelpButton />
            {!o.manualUpi && <Pressable
              onPress={() => Share.share({ message: receiptText })}
              accessibilityRole="button"
              accessibilityLabel={t('common.share', { defaultValue: 'Share' })}
              style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name="share-outline" size={22} color={palette.ink} />
            </Pressable>}
          </View>
        }
      />
      <ScrollView ref={bindScrollRef} onScroll={onPetScroll} scrollEventThrottle={32} contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 560, width: '100%', alignSelf: 'center' }}>
        <PetAnchor id="order.status" style={{ gap: 16 }}>
          {!o.manualUpi && <Card style={{ alignItems: 'center', gap: 6, paddingVertical: 24 }}>
            <Ionicons name={o.status === 'PAID' ? 'checkmark-circle' : o.status.startsWith('REFUND') ? 'return-up-back' : 'time'} size={44} color={color(o.status)} />
            <AppText weight="extrabold" size={28}>{fmtAmt(o.amountPaise)}</AppText>
            <AppText weight="bold" size={13} color={color(o.status)}>{t(`orders.status.${o.status}`)}</AppText>
          </Card>}
          {o.manualUpi && <ManualUpiOrder
            key={o.id} order={o} refresh={() => void refetch()} refreshing={isFetching} refreshFailed={Boolean(error)}
            returnTo={isSafeTopUpReturnTo(returnTo) ? returnTo : undefined}
          />}
          <Card>
            {(!o.manualUpi || !o.manualUpi.instructions) && <Row k={t('orders.item')} v={o.descriptionEn} />}
            {o.discountPaise > 0 && <Row k={`${t('checkout.discount')} (${o.couponCode})`} v={`−${fmtAmt(o.discountPaise)}`} />}
            {!o.manualUpi && <Row k={t('checkout.payable')} v={fmtAmt(o.amountPaise)} strong />}
            <Row k={t('orders.receipt')} v={o.receiptNo} />
            {o.paidAt && <Row k={t('orders.paidOnLabel')} v={formatDateTime(o.paidAt, language)} />}
            {o.providerPaymentId && o.provider !== 'MANUAL_UPI' && <Row k={t('orders.paymentId')} v={o.providerPaymentId} />}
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

function ManualUpiOrder({ order, refresh, refreshing, refreshFailed, returnTo }: {
  order: OrderDto;
  refresh: () => void;
  refreshing: boolean;
  refreshFailed: boolean;
  returnTo?: string;
}) {
  const { t } = useTranslation();
  const { language } = useSession();
  const qc = useQueryClient();
  const [utr, setUtr] = useState('');
  const [paymentHint, setPaymentHint] = useState<string>();
  const submit = useMutation({
    mutationFn: (reference: string) => api<OrderDto>(`/v1/me/orders/${order.id}/upi-reference`, { method: 'POST', body: { utr: reference } }),
    onSuccess: (response) => {
      qc.setQueryData(['order', order.id], response);
      void qc.invalidateQueries({ queryKey: ['orders'] });
    },
  });
  const payment = order.manualUpi;
  if (!payment) return null;

  if (order.status === 'PENDING_REVIEW' || payment.utr) {
    const pending = order.status === 'PENDING_REVIEW';
    return (
      <Card style={{ gap: 12 }}>
        {pending && (
          <>
            <AppText variant="section" accessibilityLiveRegion="polite" aria-live="polite">{t('manualUpi.pendingTitle')}</AppText>
            <AppText>{t('manualUpi.pendingBody', { count: payment.reviewHours })}</AppText>
            <AppText size={13} muted>{t('manualUpi.doNotPayAgain')}</AppText>
          </>
        )}
        {order.status === 'FAILED' && (
          <>
            <AppText variant="section">{t('manualUpi.rejectedTitle')}</AppText>
            {payment.reason && <AppText>{payment.reason}</AppText>}
            <AppText size={13} muted>{t('manualUpi.rejectedBody')}</AppText>
          </>
        )}
        {order.status === 'PAID' && <AppText variant="section" color={semanticColor.successText}>{t('manualUpi.credited')}</AppText>}
        <Row k={t('manualUpi.orderTotal')} v={formatRupees(order.amountPaise)} strong />
        <Row k={t('manualUpi.utr')} v={payment.utr ?? '—'} />
        {payment.submittedAt && <Row k={t('manualUpi.submittedAt')} v={formatDateTime(payment.submittedAt, language)} />}
        {refreshFailed && <AppText accessibilityRole="alert" size={13} color={semanticColor.dangerText}>{t('manualUpi.refreshFailed')}</AppText>}
        {pending && <Button title={t('manualUpi.checkStatus')} onPress={refresh} variant="secondary" loading={refreshing} />}
        {order.status === 'PAID' && <Button title={t(returnTo ? 'manualUpi.backToActivity' : 'manualUpi.openWallet')} onPress={() => returnTo ? router.replace(returnTo as never) : router.push('/wallet')} />}
      </Card>
    );
  }

  const instructions = payment.instructions;
  const reference = utr.trim().replace(/[\s-]/g, '');
  const valid = /^\d{12}$/.test(reference);
  const referenceError = submit.error instanceof ApiError && submit.error.transient
    ? t('manualUpi.submitUnconfirmed')
    : submit.error?.message ?? (reference.length > 0 && !valid ? t('manualUpi.utrInvalid') : undefined);
  return (
    <Card style={{ gap: 14 }}>
      {instructions ? (
        <>
          <AppText variant="section">{t('manualUpi.payTitle')}</AppText>
          <AppText size={24} weight="extrabold" numeric>{formatRupees(order.amountPaise)}</AppText>
          <AppText muted>{order.descriptionEn}</AppText>
          <AppText>{t('manualUpi.payBody', { amount: formatRupees(order.amountPaise) })}</AppText>
          <Image
            source={{ uri: instructions.qrImage }}
            style={{ width: 206, height: 206, alignSelf: 'center', borderRadius: 12, backgroundColor: '#FFFFFF' }}
            accessibilityLabel={t('manualUpi.qrLabel', { amount: formatRupees(order.amountPaise) })}
          />
          <Row k={t('manualUpi.payee')} v={instructions.payeeName} />
          <AppText selectable size={13} color={semanticColor.actionText}>{instructions.upiId}</AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Button title={t('manualUpi.openUpi')} variant="secondary" onPress={() => {
              void Linking.openURL(instructions.upiUrl).catch(() => setPaymentHint(t('manualUpi.openFailed')));
            }} />
            <Button title={t('manualUpi.copyUpi')} variant="ghost" onPress={() => {
              void Clipboard.setStringAsync(instructions.upiId)
                .then((copied) => setPaymentHint(t(copied ? 'manualUpi.copied' : 'manualUpi.copyFailed')))
                .catch(() => setPaymentHint(t('manualUpi.copyFailed')));
            }} />
          </View>
          {paymentHint && <AppText accessibilityLiveRegion="polite" aria-live="polite" size={13}>{paymentHint}</AppText>}
        </>
      ) : (
        <>
          <AppText variant="section">{t('manualUpi.expiredTitle')}</AppText>
          <AppText>{t('manualUpi.expiredBody')}</AppText>
          <Button title={t('manualUpi.choosePack')} onPress={() => router.push('/wallet/topup')} variant="secondary" />
        </>
      )}
      <Input
        label={t('manualUpi.utr')}
        hint={t('manualUpi.utrHint')}
        error={referenceError}
        value={utr}
        onChangeText={(value) => { setUtr(value); submit.reset(); }}
        keyboardType="number-pad"
        editable={!submit.isPending}
      />
      <Button title={t('manualUpi.submit')} onPress={() => submit.mutate(reference)} disabled={!valid} loading={submit.isPending} />
    </Card>
  );
}
