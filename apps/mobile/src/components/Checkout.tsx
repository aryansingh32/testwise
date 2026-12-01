import { MotionCue, useReducedMotion } from './Motion';
import { Ionicons } from '@expo/vector-icons';
import { formatRupees, type CheckoutDto, type OrderDto } from '@testwise/shared';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Linking, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { api, ApiError } from '../lib/api';
import { emitPetIntent } from '../pet/intent';
import { palette, radius } from '../theme/tokens';
import { AppText, Button } from './ui';

let razorpayScriptLoad: Promise<boolean> | null = null;

function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if ((window as any).Razorpay) return Promise.resolve(true);
  if (razorpayScriptLoad) return razorpayScriptLoad;
  razorpayScriptLoad = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    let settled = false;
    const finish = (loaded: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      script.onload = null;
      script.onerror = null;
      const available = loaded && !!(window as any).Razorpay;
      if (!available) {
        script.remove();
        razorpayScriptLoad = null;
      }
      resolve(available);
    };
    const timer = setTimeout(() => finish(false), 12_000);
    script.onload = () => finish(true);
    script.onerror = () => finish(false);
    document.body.appendChild(script);
  });
  return razorpayScriptLoad;
}

/**
 * Production-ready Payment Sheet.
 * - MOCK gateway: Test mode clearly labelled with simulated outcomes.
 * - RAZORPAY:
 *   - Web: Opens standard Razorpay Checkout modal directly on page, verifies signature immediately.
 *   - Mobile: WebView with UPI app-switch support (Google Pay, PhonePe, Paytm, BHIM).
 *   - Auto status polling and instant verification endpoint.
 */
export function CheckoutSheet({ checkout, onClose, onPaid }: { checkout: CheckoutDto | null; onClose: () => void; onPaid: (o: OrderDto) => void }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const reduced = useReducedMotion();
  const [messageState, setMessageState] = useState<{ orderId: string; value: { kind: 'success' | 'pending' | 'error'; text: string } } | null>(null);
  const paidRef = useRef(false);
  const activeOrderId = useRef<string | undefined>(checkout?.order.id);
  const orderId = checkout?.order.id;
  const message = messageState && messageState.orderId === orderId ? messageState.value : null;
  const hosted = !!checkout && checkout.provider !== 'MOCK';
  const inApp = hosted && Platform.OS !== 'web' && !!checkout?.checkoutUrl;

  useEffect(() => {
    activeOrderId.current = orderId;
    paidRef.current = false;
  }, [orderId]);

  function setMessage(value: { kind: 'success' | 'pending' | 'error'; text: string } | null, targetOrderId = orderId) {
    if (!targetOrderId) return;
    setMessageState((current) => value ? { orderId: targetOrderId, value } : current?.orderId === targetOrderId ? null : current);
  }

  function markPaid(order: OrderDto) {
    if (order.status !== 'PAID' || order.id !== activeOrderId.current || paidRef.current) return;
    paidRef.current = true;
    setMessage({ kind: 'success', text: t('checkout.success') }, order.id);
    onPaid(order);
  }

  const poll = async () => {
    if (paidRef.current || !orderId) return;
    try {
      const r = await api<OrderDto>(`/v1/me/orders/${orderId}`);
      if (r.status === 'PAID') {
        markPaid(r);
      } else if (r.status === 'FAILED' || r.status === 'CANCELLED') {
        setMessage({ kind: 'error', text: t('checkout.failed') }, orderId);
        emitPetIntent({
          type: 'payment_failed',
          orderId,
          message: t('checkout.failed'),
          timestamp: Date.now(),
        });
      }
    } catch {
      /* transient network error: next tick retries */
    }
  };

  useEffect(() => {
    if (!hosted || !orderId) return;
    paidRef.current = false;
    const timer = setInterval(poll, 3000);
    const sub = AppState.addEventListener('change', (st) => st === 'active' && void poll());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hosted, orderId]);

  if (!checkout) return null;
  const o = checkout.order;

  async function mock(outcome: 'success' | 'failure') {
    setBusy(true);
    setMessage(null);
    try {
      const r = await api<OrderDto>(`/v1/payments/mock/${o.id}/pay`, { method: 'POST', body: { outcome } });
      if (r.status === 'PAID') markPaid(r);
      else setMessage({ kind: 'error', text: t('checkout.failed') }, o.id);
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof ApiError ? e.message : t('common.error') }, o.id);
    } finally {
      setBusy(false);
    }
  }

  async function payWithRazorpayWeb() {
    if (!checkout) return;
    setBusy(true);
    setMessage(null);
    const loaded = await loadRazorpayScript();
    if (!loaded || !(window as any).Razorpay) {
      if (checkout?.checkoutUrl) {
        try {
          await Linking.openURL(checkout.checkoutUrl);
        } catch {
          setMessage({ kind: 'error', text: t('checkout.failed') }, o.id);
        } finally {
          setBusy(false);
        }
        return;
      }
      setMessage({ kind: 'error', text: t('checkout.failed') }, o.id);
      setBusy(false);
      return;
    }

    const options = {
      key: checkout.keyId,
      amount: checkout.amountPaise,
      currency: checkout.currency ?? 'INR',
      name: 'Testwise',
      description: checkout.order.descriptionEn,
      order_id: checkout.providerOrderId?.startsWith('order_') ? checkout.providerOrderId : undefined,
      theme: { color: '#F59E0B' },
      handler: async (response: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => {
        try {
          setBusy(true);
          const verified = await api<OrderDto>('/v1/payments/razorpay/verify', {
            method: 'POST',
            body: {
              orderId: checkout.order.id,
              razorpayOrderId: response.razorpay_order_id ?? checkout.providerOrderId,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            },
          });
          markPaid(verified);
        } catch (e) {
          setMessage({ kind: 'error', text: (e as Error).message }, o.id);
        } finally {
          setBusy(false);
        }
      },
      modal: {
        ondismiss: () => {
          setBusy(false);
        },
      },
    };

    try {
      const rzp = new (window as any).Razorpay(options);
      rzp.open();
    } catch {
      if (checkout?.checkoutUrl) {
        void Linking.openURL(checkout.checkoutUrl).catch(() => setMessage({ kind: 'error', text: t('checkout.failed') }, o.id));
      } else setMessage({ kind: 'error', text: t('checkout.failed') }, o.id);
      setBusy(false);
    }
  }

  async function openHostedCheckout() {
    if (!checkout?.checkoutUrl || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await Linking.openURL(checkout.checkoutUrl);
    } catch {
      setMessage({ kind: 'error', text: t('checkout.failed') }, o.id);
    } finally {
      setBusy(false);
    }
  }

  async function checkStatus() {
    setBusy(true);
    try {
      const r = await api<OrderDto>(`/v1/me/orders/${o.id}`);
      if (r.status === 'PAID') {
        markPaid(r);
      } else if (r.status === 'FAILED' || r.status === 'CANCELLED') setMessage({ kind: 'error', text: t('checkout.failed') }, o.id);
      else setMessage({ kind: 'pending', text: t('checkout.pending') }, o.id);
    } catch {
      setMessage({ kind: 'error', text: t('common.offline') }, o.id);
    } finally {
      setBusy(false);
    }
  }

  // Mobile In-App WebView Checkout
  if (inApp) {
    return (
      <Modal visible animationType={reduced ? 'none' : 'slide'} onRequestClose={onClose}>
        <View style={{ flex: 1, backgroundColor: '#FFFFFF', paddingTop: insets.top }}>
          <View style={[styles.head, { paddingHorizontal: 16, paddingVertical: 12 }]}>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="shield-checkmark" size={16} color={palette.green} />
                <AppText variant="section">{t('checkout.title')}</AppText>
              </View>
              <AppText size={12} muted numberOfLines={1}>{o.descriptionEn} · {formatRupees(o.amountPaise)}</AppText>
            </View>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel={t('common.cancel')}>
              <Ionicons name="close" size={24} color="#6B7280" />
            </Pressable>
          </View>

          {message && (
            <MotionCue trigger={message.kind} entrance accessibilityLiveRegion="polite" style={[styles.msg, { backgroundColor: message.kind === 'success' ? '#ECFDF5' : message.kind === 'pending' ? '#FFFBEB' : '#FEF2F2', marginHorizontal: 16, marginBottom: 8 }]}>
              <Ionicons name={message.kind === 'success' ? 'checkmark-circle' : message.kind === 'pending' ? 'time-outline' : 'alert-circle'} size={18} color={message.kind === 'success' ? palette.green : message.kind === 'pending' ? palette.amberDark : palette.red} />
              <AppText size={13} color={message.kind === 'success' ? '#065F46' : message.kind === 'pending' ? palette.amberDark : palette.red} style={{ flex: 1 }}>{message.text}</AppText>
            </MotionCue>
          )}

          <WebView
            source={{ uri: checkout.checkoutUrl! }}
            style={{ flex: 1 }}
            startInLoadingState
            javaScriptEnabled
            domStorageEnabled
            setSupportMultipleWindows={false}
            // Intercept Indian UPI intents (GPay, PhonePe, Paytm, BHIM, Cred) and launch external apps
            onShouldStartLoadWithRequest={(req) => {
              if (/^https?:|^about:/i.test(req.url)) return true;
              void Linking.openURL(req.url).catch(() => undefined);
              return false;
            }}
            onNavigationStateChange={(nav) => nav.url.includes('/payment-return') && void poll()}
          />

          <View style={{ padding: 12, paddingBottom: 12 + insets.bottom, gap: 8, borderTopWidth: 1, borderTopColor: '#F3F4F6' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              <Ionicons name="lock-closed" size={13} color="#9CA3AF" />
              <AppText size={12} color="#9CA3AF">256-Bit SSL Encryption · Secured by Razorpay</AppText>
            </View>
            <Button title={t('checkout.checkStatus')} variant="secondary" onPress={checkStatus} loading={busy} />
          </View>
        </View>
      </Modal>
    );
  }

  // Web or Bottom Sheet Checkout Modal
  return (
    <Modal visible transparent animationType={reduced ? 'none' : 'slide'} onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: 20 + insets.bottom }]}>
        <View style={styles.handle} />
        <View style={styles.head}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={styles.badgeIcon}>
              <Ionicons name="shield-checkmark" size={18} color={palette.amberDark} />
            </View>
            <AppText variant="section">{t('checkout.title')}</AppText>
          </View>
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel={t('common.cancel')}>
            <Ionicons name="close" size={22} color="#6B7280" />
          </Pressable>
        </View>

        <AppText size={14} muted>{o.descriptionEn}</AppText>

        <View style={styles.box}>
          {o.discountPaise > 0 && (
            <>
              <Row k={t('checkout.total')} v={formatRupees(o.amountPaise + o.discountPaise)} />
              <Row k={`${t('checkout.discount')}${o.couponCode ? ` (${o.couponCode})` : ''}`} v={`−${formatRupees(o.discountPaise)}`} color={palette.green} />
            </>
          )}
          <Row k={t('checkout.payable')} v={formatRupees(o.amountPaise)} strong />
          <AppText size={11} color="#9CA3AF" style={{ marginTop: 6 }}>{t('checkout.receipt', { no: o.receiptNo })}</AppText>
        </View>

        {/* Accepted Payment Methods Badge */}
        <View style={styles.methodsRow}>
          <Ionicons name="card-outline" size={15} color="#6B7280" />
          <AppText size={12} color="#6B7280" weight="semibold">
            UPI (GPay, PhonePe, Paytm) • Cards • NetBanking
          </AppText>
        </View>

        {message && (
          <MotionCue trigger={message.kind} entrance accessibilityLiveRegion="polite" style={[styles.msg, { backgroundColor: message.kind === 'success' ? '#ECFDF5' : message.kind === 'pending' ? '#FFFBEB' : '#FEF2F2' }]}>
            <Ionicons name={message.kind === 'success' ? 'checkmark-circle' : message.kind === 'pending' ? 'time-outline' : 'alert-circle'} size={18} color={message.kind === 'success' ? palette.green : message.kind === 'pending' ? palette.amberDark : palette.red} />
            <AppText size={13} color={message.kind === 'success' ? '#065F46' : message.kind === 'pending' ? palette.amberDark : palette.red} style={{ flex: 1 }}>{message.text}</AppText>
          </MotionCue>
        )}

        {checkout.provider === 'MOCK' ? (
          <>
            <View style={styles.testMode}>
              <Ionicons name="flask-outline" size={16} color={palette.amberDark} />
              <AppText size={12} color={palette.amberDark} style={{ flex: 1 }}>
                <AppText weight="bold" size={12} color={palette.amberDark}>{t('checkout.testMode')}: </AppText>
                {t('checkout.testModeBody')}
              </AppText>
            </View>
            <Button title={t('checkout.payTest', { amount: formatRupees(o.amountPaise) })} icon="phone-portrait-outline" onPress={() => mock('success')} loading={busy} />
            <Button title={t('checkout.failTest')} variant="ghost" onPress={() => mock('failure')} disabled={busy} style={{ marginTop: 4 }} />
          </>
        ) : (
          <>
            {Platform.OS === 'web' ? (
              <Button
                title={`Pay ${formatRupees(o.amountPaise)} with Razorpay`}
                icon="lock-closed"
                onPress={payWithRazorpayWeb}
                loading={busy}
              />
            ) : (
              <Button
                title={t('checkout.secure')}
                icon="lock-closed"
                onPress={openHostedCheckout}
                disabled={!checkout.checkoutUrl}
                loading={busy}
              />
            )}
            <Button title={t('checkout.checkStatus')} variant="secondary" onPress={checkStatus} loading={busy} style={{ marginTop: 8 }} />
          </>
        )}

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 4 }}>
          <Ionicons name="lock-closed" size={12} color="#9CA3AF" />
          <AppText size={11} color="#9CA3AF">100% Secure 256-Bit SSL Checkout Powered by Razorpay</AppText>
        </View>
      </View>
    </Modal>
  );
}

function Row({ k, v, strong, color }: { k: string; v: string; strong?: boolean; color?: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 }}>
      <AppText size={14} muted={!strong} weight={strong ? 'bold' : 'regular'}>{k}</AppText>
      <AppText size={strong ? 18 : 14} weight={strong ? 'extrabold' : 'semibold'} color={color}>{v}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: 20, gap: 12, maxWidth: 560, width: '100%', alignSelf: 'center' },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#E5E7EB', alignSelf: 'center' },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badgeIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: '#FEF3C7', alignItems: 'center', justifyContent: 'center' },
  box: { backgroundColor: '#F8FAFC', borderRadius: radius.md, padding: 14, borderWidth: 1, borderColor: '#E2E8F0' },
  methodsRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: '#F1F5F9' },
  msg: { flexDirection: 'row', gap: 8, alignItems: 'center', padding: 12, borderRadius: 12 },
  testMode: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', padding: 12, borderRadius: 12, backgroundColor: '#FFFBEB' },
});
