import { Prisma } from '@prisma/client';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { CONFIG_REGISTRY } from '@testwise/shared';
import { createHmac } from 'crypto';
import { AppConfigService } from '../app-config/app-config.service';
import { PaymentsService } from './payments.service';
import { RazorpayProvider } from './providers';

const SECRET = 'test-mock-secret';
const RZP_KEY_SECRET = 'rzp-test-secret-123';
const RZP_WEBHOOK_SECRET = 'rzp-webhook-secret-456';

function build() {
  process.env.MOCK_WEBHOOK_SECRET = SECRET;
  process.env.RAZORPAY_KEY_ID = 'rzp_test_123';
  process.env.RAZORPAY_KEY_SECRET = RZP_KEY_SECRET;
  process.env.RAZORPAY_WEBHOOK_SECRET = RZP_WEBHOOK_SECRET;

  const prisma: any = {
    paymentEvent: { create: jest.fn().mockResolvedValue({ id: 'evt' }), update: jest.fn() },
    order: {
      findUnique: jest.fn().mockResolvedValue(null),
      findUniqueOrThrow: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    testSeries: {
      findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'series_1', validityDays: 30 }),
    },
    enrollment: {
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn().mockResolvedValue({ id: 'enr_1' }),
    },
    $transaction: jest.fn(async (cb: any) => cb(prisma)),
  };

  const config = {
    get: jest.fn().mockImplementation((key: string) => {
      if (key === 'payments.gateway') return Promise.resolve({ razorpayKeyId: 'rzp_test_123', razorpayKeySecret: RZP_KEY_SECRET, razorpayWebhookSecret: RZP_WEBHOOK_SECRET });
      if (key === 'payments.policy') return Promise.resolve({ gatewayFeePercent: 2 });
      return Promise.resolve({});
    }),
    registerValidator: jest.fn(),
  };

  const notifications = { event: jest.fn().mockResolvedValue(true) };
  const ledger = { post: jest.fn().mockResolvedValue(true) };
  const svc = new PaymentsService(
    prisma as never,
    config as never,
    {} as never,
    ledger as never,
    notifications as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return { svc, prisma, notifications, ledger, config };
}

const sign = (body: Buffer) => createHmac('sha256', SECRET).update(body).digest('hex');
const rzpSign = (body: Buffer) => createHmac('sha256', RZP_WEBHOOK_SECRET).update(body).digest('hex');

describe('payment webhooks', () => {
  it('rejects an unsigned webhook without persisting it (cannot shadow a genuine event id)', async () => {
    const { svc, prisma } = build();
    const body = Buffer.from(JSON.stringify({ id: 'evt_1', event: 'payment.captured', orderId: 'o', paymentId: 'p', amountPaise: 100 }));
    await expect(svc.handleWebhook('mock', body, {})).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.handleWebhook('mock', body, { 'x-mock-signature': 'deadbeef' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.paymentEvent.create).not.toHaveBeenCalled();
  });

  it('answers 400 (not a database error) when a signed webhook has no event id', async () => {
    const { svc, prisma } = build();
    const body = Buffer.from(JSON.stringify({ type: 'payment.succeeded', orderId: 'x' }));
    await expect(svc.handleWebhook('mock', body, { 'x-mock-signature': sign(body) })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.paymentEvent.create).not.toHaveBeenCalled();
  });

  it('accepts and records a correctly signed event', async () => {
    const { svc, prisma } = build();
    const body = Buffer.from(JSON.stringify({ id: 'evt_2', event: 'something.else' }));
    await expect(svc.handleWebhook('mock', body, { 'x-mock-signature': sign(body) })).resolves.toMatchObject({ ok: true });
    expect(prisma.paymentEvent.create).toHaveBeenCalledTimes(1);
  });
});

describe('RazorpayProvider & Verification', () => {
  let provider: RazorpayProvider;

  beforeEach(() => {
    process.env.RAZORPAY_KEY_ID = 'rzp_test_123';
    process.env.RAZORPAY_KEY_SECRET = RZP_KEY_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = RZP_WEBHOOK_SECRET;
    provider = new RazorpayProvider();
  });

  it('verifies webhook signature correctly', () => {
    const body = Buffer.from(JSON.stringify({ event: 'order.paid' }));
    const sig = rzpSign(body);
    expect(provider.verifySignature(body, { 'x-razorpay-signature': sig })).toBe(true);
    expect(provider.verifySignature(body, { 'x-razorpay-signature': 'wrong' })).toBe(false);
  });

  it('verifies client payment signature accurately', () => {
    const orderId = 'order_test_123';
    const paymentId = 'pay_test_456';
    const validSig = createHmac('sha256', RZP_KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');

    expect(provider.verifyPaymentSignature(orderId, paymentId, validSig)).toBe(true);
    expect(provider.verifyPaymentSignature(orderId, paymentId, 'invalid_sig')).toBe(false);
  });

  it('parses standard order.paid webhook', () => {
    const payload = {
      event: 'order.paid',
      created_at: 1700000000,
      payload: {
        order: { entity: { id: 'order_abc', amount: 50000, receipt: 'TW-REC-1' } },
        payment: { entity: { id: 'pay_xyz', order_id: 'order_abc', amount: 50000 } },
      },
    };
    const outcome = provider.parseWebhook(payload);
    expect(outcome.type).toBe('PAYMENT_CAPTURED');
    expect(outcome.providerOrderId).toBe('order_abc');
    expect(outcome.providerPaymentId).toBe('pay_xyz');
    expect(outcome.amountPaise).toBe(50000);
    expect(outcome.notesReceipt).toBe('TW-REC-1');
  });

  it('parses payment.captured webhook', () => {
    const payload = {
      event: 'payment.captured',
      created_at: 1700000000,
      payload: {
        payment: { entity: { id: 'pay_123', order_id: 'order_999', amount: 20000 } },
      },
    };
    const outcome = provider.parseWebhook(payload);
    expect(outcome.type).toBe('PAYMENT_CAPTURED');
    expect(outcome.providerOrderId).toBe('order_999');
    expect(outcome.providerPaymentId).toBe('pay_123');
    expect(outcome.amountPaise).toBe(20000);
  });

  it('parses payment_link.paid webhook', () => {
    const payload = {
      event: 'payment_link.paid',
      created_at: 1700000000,
      payload: {
        payment_link: { entity: { id: 'plink_789', reference_id: 'TW-REC-PL' } },
        payment: { entity: { id: 'pay_pl', amount: 15000 } },
      },
    };
    const outcome = provider.parseWebhook(payload);
    expect(outcome.type).toBe('PAYMENT_CAPTURED');
    expect(outcome.providerOrderId).toBe('plink_789');
    expect(outcome.providerPaymentId).toBe('pay_pl');
    expect(outcome.amountPaise).toBe(15000);
    expect(outcome.notesReceipt).toBe('TW-REC-PL');
  });

  it('parses payment.failed webhook', () => {
    const payload = {
      event: 'payment.failed',
      created_at: 1700000000,
      payload: {
        payment: { entity: { id: 'pay_fail', order_id: 'order_fail', amount: 1000, error_description: 'Card declined' } },
      },
    };
    const outcome = provider.parseWebhook(payload);
    expect(outcome.type).toBe('PAYMENT_FAILED');
    expect(outcome.providerOrderId).toBe('order_fail');
    expect(outcome.failureReason).toBe('Card declined');
  });

  it('verifyRazorpayPayment validates and captures payment for student', async () => {
    const { svc, prisma } = build();
    const orderId = '00000000-0000-0000-0000-000000000001';
    const razorpayOrderId = 'order_test_999';
    const razorpayPaymentId = 'pay_test_888';
    const razorpaySignature = createHmac('sha256', RZP_KEY_SECRET).update(`${razorpayOrderId}|${razorpayPaymentId}`).digest('hex');

    const mockOrder = {
      id: orderId,
      userId: 'student_1',
      status: 'CREATED',
      provider: 'RAZORPAY',
      providerOrderId: razorpayOrderId,
      amountPaise: 9900,
      discountPaise: 0,
      couponCode: null,
      receiptNo: 'TW-TEST',
      kind: 'SERIES_PURCHASE',
      refId: 'series_1',
      descriptionEn: 'Test Series',
      createdAt: new Date(),
      paidAt: null,
      refunds: [],
    };

    prisma.order.findUnique
      .mockResolvedValueOnce(mockOrder) // initial lookup in verifyRazorpayPayment
      .mockResolvedValueOnce(mockOrder); // lookup in applyOutcome
    prisma.order.findUniqueOrThrow
      .mockResolvedValueOnce(mockOrder) // lookup in fulfill
      .mockResolvedValueOnce({ // updated return in verifyRazorpayPayment
        ...mockOrder,
        status: 'PAID',
        paidAt: new Date(),
        providerPaymentId: razorpayPaymentId,
      });

    const capture = jest.spyOn(RazorpayProvider.prototype, 'fetchPayment').mockResolvedValue({ id: razorpayPaymentId, order_id: razorpayOrderId, status: 'captured', amount: 9900, currency: 'INR' });
    const result = await svc.verifyRazorpayPayment('student_1', {
      orderId,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
    });

    capture.mockRestore();
    expect(result.status).toBe('PAID');
    expect(result.providerPaymentId).toBe(razorpayPaymentId);
  });
});


describe('checkout capture security', () => {
  afterEach(() => jest.restoreAllMocks());
  const input = { orderId: 'local', razorpayOrderId: 'order_attacker', razorpayPaymentId: 'pay_attacker', razorpaySignature: createHmac('sha256', RZP_KEY_SECRET).update('order_attacker|pay_attacker').digest('hex') };
  it('rejects replaying a valid signature from another order', async () => {
    const { svc, prisma } = build();
    prisma.order.findUnique.mockResolvedValue({ id: 'local', userId: 'u', provider: 'RAZORPAY', providerOrderId: 'order_target', status: 'CREATED' });
    await expect(svc.verifyRazorpayPayment('u', input)).rejects.toThrow('does not belong');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it.each([
    { status: 'authorized', amount: 9900, currency: 'INR', order_id: 'order_attacker' },
    { status: 'captured', amount: 1, currency: 'INR', order_id: 'order_attacker' },
    { status: 'captured', amount: 9900, currency: 'USD', order_id: 'order_attacker' },
    { status: 'captured', amount: 9900, currency: 'INR', order_id: 'other' },
  ])('rejects an unconfirmed or mismatched provider capture: %j', async (payment) => {
    const { svc, prisma } = build();
    prisma.order.findUnique.mockResolvedValue({ id: 'local', userId: 'u', provider: 'RAZORPAY', providerOrderId: 'order_attacker', status: 'CREATED', amountPaise: 9900 });
    jest.spyOn(RazorpayProvider.prototype, 'fetchPayment').mockResolvedValue({ id: 'pay_attacker', ...payment });
    await expect(svc.verifyRazorpayPayment('u', input)).rejects.toThrow('not been captured');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});


describe('webhook recovery', () => {
  it('retries a persisted unsuccessful event and clears its error', async () => {
    const { svc, prisma } = build();
    const payload = { id: 'retry', event: 'something.else' };
    const body = Buffer.from(JSON.stringify(payload));
    prisma.paymentEvent.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('duplicate', { code: 'P2002', clientVersion: '6' }));
    prisma.paymentEvent.findUniqueOrThrow = jest.fn().mockResolvedValue({ id: 'existing', eventId: 'retry', payload, processedAt: null, error: 'temporary database error' });
    await expect(svc.handleWebhook('mock', body, { 'x-mock-signature': sign(body) })).resolves.toEqual({ ok: true });
    expect(prisma.paymentEvent.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ error: null, processedAt: expect.any(Date) }) }));
  });
  it('returns a retryable error when applying a signed event fails', async () => {
    const { svc } = build();
    const body = Buffer.from(JSON.stringify({ id: 'missing', event: 'payment.captured', orderId: 'missing', paymentId: 'p', amountPaise: 100 }));
    await expect(svc.handleWebhook('mock', body, { 'x-mock-signature': sign(body) })).rejects.toThrow('retry delivery');
  });
});

describe('checkout key resolution, payment link fallback, and config secret validation', () => {
  const originalFetch = global.fetch;
  const originalBaseUrl = process.env.PUBLIC_BASE_URL;

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalBaseUrl === undefined) delete process.env.PUBLIC_BASE_URL;
    else process.env.PUBLIC_BASE_URL = originalBaseUrl;
    jest.restoreAllMocks();
  });

  it('PaymentsService.checkout() resolves .env RAZORPAY_KEY_ID when AppConfig razorpayKeyId is empty string', async () => {
    const { svc, prisma, config } = build();
    process.env.RAZORPAY_KEY_ID = 'rzp_env_fallback';
    config.get.mockImplementation((key: string) => {
      if (key === 'payments.gateway') {
        return Promise.resolve({ provider: 'RAZORPAY', razorpayKeyId: '', razorpayKeySecret: '', razorpayWebhookSecret: '' });
      }
      return Promise.resolve({});
    });
    const orderRow = {
      id: 'ord_1',
      receiptNo: 'TW-1',
      kind: 'COIN_TOPUP',
      descriptionEn: '100 coins',
      amountPaise: 1000,
      discountPaise: 0,
      couponCode: null,
      status: 'CREATED',
      provider: 'RAZORPAY',
      providerOrderId: 'order_123',
      providerPaymentId: null,
      checkoutUrl: 'https://rzp.io/i/test',
      paidAt: null,
      createdAt: new Date(),
      refunds: [],
    };
    prisma.order.findUniqueOrThrow.mockResolvedValue(orderRow);

    const out = await svc.checkout(orderRow as never);
    expect(out.keyId).toBe('rzp_env_fallback');
  });

  it('RazorpayProvider.createOrder omits callback_url on localhost and retries without callback_url if Razorpay rejects it', async () => {
    process.env.RAZORPAY_KEY_ID = 'rzp_test_123';
    process.env.RAZORPAY_KEY_SECRET = RZP_KEY_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = RZP_WEBHOOK_SECRET;
    const rp = new RazorpayProvider();

    process.env.PUBLIC_BASE_URL = 'http://localhost:4000';
    const localCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
    global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      localCalls.push({ url: String(url), body });
      if (String(url).endsWith('/orders')) {
        return { ok: true, json: async () => ({ id: 'order_local_1' }) } as Response;
      }
      return { ok: true, json: async () => ({ id: 'plink_local_1', short_url: 'https://rzp.io/i/local' }) } as Response;
    }) as typeof fetch;

    const localOut = await rp.createOrder({
      receiptNo: 'TW-LOCAL-1',
      amountPaise: 1000,
      description: 'Coins',
      customer: { name: 'Student', email: 's@example.com' },
    });
    expect(localOut.checkoutUrl).toBe('https://rzp.io/i/local');
    expect(localCalls[1].body.callback_url).toBeUndefined();
    expect(localCalls[1].body.callback_method).toBeUndefined();

    process.env.PUBLIC_BASE_URL = 'https://testwise.duckdns.org';
    const retryCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
    let plinkAttempt = 0;
    global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      retryCalls.push({ url: String(url), body });
      if (String(url).endsWith('/orders')) {
        return { ok: true, json: async () => ({ id: 'order_retry_1' }) } as Response;
      }
      plinkAttempt += 1;
      if (plinkAttempt === 1) {
        return { ok: false, statusText: 'Bad Request', json: async () => ({ error: { description: 'callback_url is invalid' } }) } as Response;
      }
      return { ok: true, json: async () => ({ id: 'plink_retry_1', short_url: 'https://rzp.io/i/retry' }) } as Response;
    }) as typeof fetch;

    const retryOut = await rp.createOrder({
      receiptNo: 'TW-RETRY-1',
      amountPaise: 1000,
      description: 'Coins',
      customer: { name: 'Student', email: 's@example.com' },
    });
    expect(retryOut.checkoutUrl).toBe('https://rzp.io/i/retry');
    expect(retryCalls[1].body.callback_url).toBe('https://testwise.duckdns.org/payment-return');
    expect(retryCalls[2].body.callback_url).toBeUndefined();
  });

  it('RazorpayProvider.fetchStatus resolves link.amount for paid plink_* when amount_paid is missing and myOrder fulfills it', async () => {
    const rp = new RazorpayProvider({ keyId: 'rzp_1', keySecret: 'sec_1', webhookSecret: 'wh_1' });
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ id: 'plink_123', status: 'paid', amount: 25000, payments: [{ payment_id: 'pay_pl_1', status: 'captured' }] }),
    }) as Response) as typeof fetch;

    const status = await rp.fetchStatus('plink_123');
    expect(status).toEqual({ paid: true, paymentId: 'pay_pl_1', amountPaise: 25000 });

    const { svc, prisma } = build();
    const createdOrder = {
      id: 'ord_plink',
      userId: 'student_1',
      receiptNo: 'TW-PL-1',
      kind: 'SERIES_PURCHASE',
      refId: 'series_1',
      descriptionEn: 'Series',
      amountPaise: 25000,
      discountPaise: 0,
      couponCode: null,
      status: 'CREATED',
      provider: 'RAZORPAY',
      providerOrderId: 'plink_123',
      providerPaymentId: null,
      checkoutUrl: 'https://rzp.io/i/plink',
      paidAt: null,
      createdAt: new Date(),
      refunds: [],
    };
    prisma.order.findUnique
      .mockResolvedValueOnce(createdOrder)
      .mockResolvedValueOnce(createdOrder);
    prisma.order.findUniqueOrThrow
      .mockResolvedValueOnce(createdOrder)
      .mockResolvedValueOnce({ ...createdOrder, status: 'PAID', providerPaymentId: 'pay_pl_1', paidAt: new Date() });

    const polled = await svc.myOrder('student_1', 'ord_plink');
    expect(polled.status).toBe('PAID');
    expect(polled.providerPaymentId).toBe('pay_pl_1');
  });

  it('AppConfigService validates unmasked secrets in update and preview before running custom validators', async () => {
    const storedGateway = {
      ...CONFIG_REGISTRY['payments.gateway'].default,
      provider: 'RAZORPAY' as const,
      razorpayKeyId: 'rzp_live_123',
      razorpayKeySecret: 'real_secret',
      razorpayWebhookSecret: 'real_webhook',
    };
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      appConfig: {
        findUnique: jest.fn().mockResolvedValue({ key: 'payments.gateway', version: 1, value: storedGateway }),
        upsert: jest.fn().mockResolvedValue({ key: 'payments.gateway', version: 2, value: storedGateway }),
      },
      configChange: { create: jest.fn() },
    };
    const prisma = {
      appConfig: { findUnique: jest.fn().mockResolvedValue({ key: 'payments.gateway', version: 1, value: storedGateway }) },
      $transaction: jest.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)),
    };
    const appConfig = new AppConfigService(prisma as never, { log: jest.fn() } as never, { del: jest.fn(), publish: jest.fn() } as never);
    const seenSecrets: string[] = [];
    appConfig.registerValidator('payments.gateway', (v) => {
      const cfg = v as { razorpayKeySecret?: string; razorpayWebhookSecret?: string };
      seenSecrets.push(cfg.razorpayKeySecret ?? '');
      return cfg.razorpayKeySecret && cfg.razorpayKeySecret !== '••••••••' && cfg.razorpayWebhookSecret ? null : 'Missing real secrets';
    });

    const maskedInput = {
      ...storedGateway,
      upiEnabled: false,
      razorpayKeySecret: '••••••••',
      razorpayWebhookSecret: '••••••••',
    };
    const previewRes = await appConfig.preview('payments.gateway', maskedInput);
    expect((previewRes.value as Record<string, unknown>).razorpayKeySecret).toBe('••••••••');
    expect(seenSecrets[0]).toBe('real_secret');

    await appConfig.update('payments.gateway', maskedInput, { type: 'ADMIN', id: 'adm_1' }, 1);
    expect(seenSecrets[1]).toBe('real_secret');
    expect(tx.appConfig.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          value: expect.objectContaining({ razorpayKeySecret: 'real_secret', upiEnabled: false }),
        }),
      }),
    );

    tx.appConfig.findUnique.mockResolvedValueOnce(null);
    await expect(appConfig.update('payments.gateway', maskedInput, { type: 'ADMIN', id: 'adm_1' })).rejects.toThrow('Missing real secrets');
  });
});
