import { createHmac, timingSafeEqual } from 'crypto';

export type ProviderName = 'MOCK' | 'RAZORPAY' | 'PAYTM';

export interface CreateOrderResult {
  providerOrderId: string;
  /** Hosted payment page, when the provider uses one (Razorpay Payment Links). */
  checkoutUrl: string | null;
  keyId: string | null;
}

/** Normalised webhook outcome every provider maps into. */
export interface WebhookOutcome {
  eventId: string;
  type: 'PAYMENT_CAPTURED' | 'PAYMENT_FAILED' | 'REFUND_PROCESSED' | 'IGNORED';
  providerOrderId: string | null;
  providerPaymentId: string | null;
  amountPaise: number | null;
  failureReason?: string;
  notesReceipt?: string | null;
}

export interface PaymentProvider {
  name: ProviderName;
  isConfigured(): boolean;
  createOrder(input: { receiptNo: string; amountPaise: number; description: string; customer: { name: string; email: string | null } }): Promise<CreateOrderResult>;
  verifySignature(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): boolean;
  parseWebhook(body: unknown, eventIdHeader?: string): WebhookOutcome;
  refund(input: { providerPaymentId: string; amountPaise: number; receiptNo: string }): Promise<{ providerRefundId: string }>;
  /** Ask the gateway whether an order was paid. Backstop for a missed webhook. */
  fetchStatus?(providerOrderId: string): Promise<{ paid: boolean; paymentId: string | null; amountPaise: number | null }>;
  verifyPaymentSignature?(razorpayOrderId: string, razorpayPaymentId: string, signature: string): boolean;
}

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

const hmacHex = (secret: string, body: Buffer | string) => createHmac('sha256', secret).update(body).digest('hex');

/**
 * Development gateway. Behaves like a real one: orders, HMAC-signed webhooks
 * (sent by the API to itself), refunds. Never moves money.
 */
export class MockProvider implements PaymentProvider {
  name = 'MOCK' as const;
  constructor(private readonly secret: string) {}
  isConfigured() {
    return process.env.NODE_ENV !== 'production';
  }
  async createOrder(input: { receiptNo: string }) {
    return { providerOrderId: `mock_order_${input.receiptNo}`, checkoutUrl: null, keyId: null };
  }
  sign(body: string) {
    return hmacHex(this.secret, body);
  }
  verifySignature(rawBody: Buffer, headers: Record<string, string | string[] | undefined>) {
    const sig = headers['x-mock-signature'];
    return typeof sig === 'string' && safeEqual(sig, hmacHex(this.secret, rawBody));
  }
  parseWebhook(body: unknown): WebhookOutcome {
    const b = body as { id: string; event: string; orderId: string; paymentId: string; amountPaise: number; reason?: string };
    const type = b.event === 'payment.captured' ? 'PAYMENT_CAPTURED' : b.event === 'payment.failed' ? 'PAYMENT_FAILED' : b.event === 'refund.processed' ? 'REFUND_PROCESSED' : 'IGNORED';
    return { eventId: b.id, type, providerOrderId: b.orderId, providerPaymentId: b.paymentId, amountPaise: b.amountPaise, failureReason: b.reason };
  }
  async refund(input: { receiptNo: string }) {
    return { providerRefundId: `mock_refund_${input.receiptNo}_${Date.now()}` };
  }
}

/**
 * Razorpay via Payment Links (hosted checkout, works without a native SDK).
 * Config: razorpayKeyId, razorpayKeySecret, razorpayWebhookSecret (from payments.gateway config).
 * Webhook events to enable in the Razorpay dashboard: payment_link.paid, payment.failed, refund.processed.
 */
export class RazorpayProvider implements PaymentProvider {
  name = 'RAZORPAY' as const;
  readonly keyId: string;
  private readonly keySecret: string;
  private readonly webhookSecret: string;

  constructor(config?: { keyId: string; keySecret: string; webhookSecret: string }) {
    this.keyId = config?.keyId?.trim() || process.env.RAZORPAY_KEY_ID?.trim() || '';
    this.keySecret = config?.keySecret?.trim() || process.env.RAZORPAY_KEY_SECRET?.trim() || '';
    this.webhookSecret = config?.webhookSecret?.trim() || process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || '';
  }

  isConfigured() {
    return !!(this.keyId && this.keySecret && this.webhookSecret);
  }

  private async call<T>(path: string, body?: unknown): Promise<T> {
    const res = await fetch(`https://api.razorpay.com/v1${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', authorization: `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64')}` },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10_000),
    });
    const json = (await res.json()) as T & { error?: { description?: string; code?: string } };
    if (!res.ok) throw new Error(`Razorpay: ${json.error?.description ?? json.error?.code ?? res.statusText}`);
    return json;
  }

  private isPublicHttpsCallback(baseUrl: string): boolean {
    try {
      const url = new URL(baseUrl);
      return url.protocol === 'https:' && !['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname.toLowerCase());
    } catch {
      return false;
    }
  }

  private async createPaymentLink(
    input: { receiptNo: string; amountPaise: number; description: string; customer: { name: string; email: string | null } },
    orderId?: string,
  ) {
    const baseUrl = (process.env.PUBLIC_BASE_URL ?? 'https://testwise.duckdns.org').trim().replace(/\/+$/, '');
    const payload = {
      amount: input.amountPaise,
      currency: 'INR',
      reference_id: input.receiptNo,
      description: input.description.slice(0, 2048),
      customer: { name: input.customer.name, ...(input.customer.email && { email: input.customer.email }) },
      notify: { sms: false, email: false },
      expire_by: Math.floor(Date.now() / 1000) + 30 * 60,
      notes: { receipt: input.receiptNo, ...(orderId ? { order_id: orderId } : {}) },
    };

    if (this.isPublicHttpsCallback(baseUrl)) {
      try {
        return await this.call<{ id: string; short_url: string }>('/payment_links', {
          ...payload,
          callback_url: `${baseUrl}/payment-return`,
          callback_method: 'get',
        });
      } catch (err) {
        if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) throw err;
        // Retry without callback_url/callback_method if Razorpay rejects the callback URL
      }
    }

    return this.call<{ id: string; short_url: string }>('/payment_links', payload);
  }

  async createOrder(input: { receiptNo: string; amountPaise: number; description: string; customer: { name: string; email: string | null } }) {
    // 1. Create standard Razorpay Order
    let providerOrderId: string;
    let checkoutUrl: string | null = null;

    try {
      const rzpOrder = await this.call<{ id: string }>('/orders', {
        amount: input.amountPaise,
        currency: 'INR',
        receipt: input.receiptNo.slice(0, 40),
        notes: {
          receipt: input.receiptNo,
          description: input.description.slice(0, 100),
          customerName: input.customer.name,
          customerEmail: input.customer.email ?? '',
        },
      });
      providerOrderId = rzpOrder.id;
    } catch {
      // Fallback: If /orders failed, create via /payment_links
      const link = await this.createPaymentLink(input);
      return { providerOrderId: link.id, checkoutUrl: link.short_url, keyId: this.keyId };
    }

    // 2. Also try generating a hosted payment link for webview / fallback
    try {
      const link = await this.createPaymentLink(input, providerOrderId);
      checkoutUrl = link.short_url;
    } catch {
      // Payment link is optional when standard order ID is returned
    }

    return { providerOrderId, checkoutUrl, keyId: this.keyId };
  }

  async fetchPayment(paymentId: string) {
    return this.call<{ id: string; order_id: string; status: string; amount: number; currency: string }>(`/payments/${encodeURIComponent(paymentId)}`);
  }

  async fetchStatus(providerOrderId: string) {
    if (providerOrderId.startsWith('order_')) {
      const order = await this.call<{ id: string; status: string; amount?: number; amount_paid: number }>(`/orders/${encodeURIComponent(providerOrderId)}`);
      if (order.status !== 'paid') return { paid: false, paymentId: null, amountPaise: null };
      try {
        const payments = await this.call<{ count: number; items: { id: string; amount: number; status: string }[] }>(`/orders/${encodeURIComponent(providerOrderId)}/payments`);
        const captured = payments.items?.find((p) => p.status === 'captured') ?? payments.items?.[0];
        return { paid: true, paymentId: captured?.id ?? null, amountPaise: captured?.amount ?? order.amount_paid ?? order.amount ?? null };
      } catch {
        return { paid: true, paymentId: null, amountPaise: order.amount_paid ?? order.amount ?? null };
      }
    }

    const link = await this.call<{ status: string; amount?: number; amount_paid?: number; payments?: { payment_id: string; amount?: number; status: string }[] | null }>(`/payment_links/${encodeURIComponent(providerOrderId)}`);
    if (link.status !== 'paid') return { paid: false, paymentId: null, amountPaise: null };
    const pay = link.payments?.find((p) => p.status === 'captured') ?? link.payments?.[0];
    const linkPaid = typeof link.amount_paid === 'number' && link.amount_paid > 0 ? link.amount_paid : undefined;
    return { paid: true, paymentId: pay?.payment_id ?? null, amountPaise: pay?.amount ?? linkPaid ?? link.amount ?? null };
  }

  verifySignature(rawBody: Buffer, headers: Record<string, string | string[] | undefined>) {
    const sig = headers['x-razorpay-signature'];
    return typeof sig === 'string' && !!this.webhookSecret && safeEqual(sig, hmacHex(this.webhookSecret, rawBody));
  }

  verifyPaymentSignature(razorpayOrderId: string, razorpayPaymentId: string, signature: string): boolean {
    if (!this.keySecret || !signature || !razorpayOrderId || !razorpayPaymentId) return false;
    const expected = hmacHex(this.keySecret, `${razorpayOrderId}|${razorpayPaymentId}`);
    return safeEqual(expected, signature);
  }

  parseWebhook(body: unknown, eventIdHeader?: string): WebhookOutcome {
    const b = body as {
      event: string;
      created_at: number;
      payload: {
        order?: { entity: { id: string; amount?: number; receipt?: string; status?: string } };
        payment_link?: { entity: { id: string; reference_id?: string } };
        payment?: { entity: { id: string; order_id?: string; amount: number; error_description?: string; notes?: { receipt?: string } } };
        refund?: { entity: { id: string; payment_id: string; amount: number } };
      };
    };
    const payment = b.payload.payment?.entity;
    const order = b.payload.order?.entity;
    const plink = b.payload.payment_link?.entity;
    const eventId = eventIdHeader ?? `${b.event}:${payment?.id ?? order?.id ?? b.payload.refund?.entity.id}:${b.created_at}`;

    // Standard order paid
    if (b.event === 'order.paid') {
      return {
        eventId,
        type: 'PAYMENT_CAPTURED',
        providerOrderId: order?.id ?? payment?.order_id ?? null,
        providerPaymentId: payment?.id ?? null,
        amountPaise: payment?.amount ?? order?.amount ?? null,
        notesReceipt: order?.receipt ?? payment?.notes?.receipt ?? null,
      };
    }

    // Payment captured
    if (b.event === 'payment.captured') {
      return {
        eventId,
        type: 'PAYMENT_CAPTURED',
        providerOrderId: payment?.order_id ?? order?.id ?? null,
        providerPaymentId: payment?.id ?? null,
        amountPaise: payment?.amount ?? null,
        notesReceipt: payment?.notes?.receipt ?? order?.receipt ?? null,
      };
    }

    // Payment link paid
    if (b.event === 'payment_link.paid') {
      return {
        eventId,
        type: 'PAYMENT_CAPTURED',
        providerOrderId: plink?.id ?? null,
        providerPaymentId: payment?.id ?? null,
        amountPaise: payment?.amount ?? null,
        notesReceipt: plink?.reference_id ?? payment?.notes?.receipt ?? null,
      };
    }

    // Payment failed
    if (b.event === 'payment.failed') {
      return {
        eventId,
        type: 'PAYMENT_FAILED',
        providerOrderId: payment?.order_id ?? null,
        providerPaymentId: payment?.id ?? null,
        amountPaise: payment?.amount ?? null,
        failureReason: payment?.error_description ?? 'Payment failed',
        notesReceipt: payment?.notes?.receipt ?? null,
      };
    }

    // Refund processed
    if (b.event === 'refund.processed') {
      return {
        eventId,
        type: 'REFUND_PROCESSED',
        providerOrderId: null,
        providerPaymentId: b.payload.refund?.entity.payment_id ?? null,
        amountPaise: b.payload.refund?.entity.amount ?? null,
      };
    }

    return { eventId, type: 'IGNORED', providerOrderId: null, providerPaymentId: null, amountPaise: null };
  }

  async refund(input: { providerPaymentId: string; amountPaise: number; receiptNo: string }) {
    const r = await this.call<{ id: string }>(`/payments/${input.providerPaymentId}/refund`, { amount: input.amountPaise, notes: { receipt: input.receiptNo } });
    return { providerRefundId: r.id };
  }
}

/** Paytm adapter is not implemented yet; selecting it in admin is blocked until it is. */
export class PaytmProvider implements PaymentProvider {
  name = 'PAYTM' as const;
  isConfigured() {
    return false;
  }
  createOrder(): Promise<CreateOrderResult> {
    throw new Error('Paytm integration is not available yet');
  }
  verifySignature() {
    return false;
  }
  parseWebhook(): WebhookOutcome {
    throw new Error('Paytm integration is not available yet');
  }
  refund(): Promise<{ providerRefundId: string }> {
    throw new Error('Paytm integration is not available yet');
  }
}
