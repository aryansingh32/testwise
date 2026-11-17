import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { createHmac } from 'crypto';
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

    const result = await svc.verifyRazorpayPayment('student_1', {
      orderId,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
    });

    expect(result.status).toBe('PAID');
    expect(result.providerPaymentId).toBe(razorpayPaymentId);
  });
});
