import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { CONFIG_REGISTRY } from '@testwise/shared';
import { AdminAiController, StudentAiController } from './ai/ai.controller';
import { AiService } from './ai/ai.service';
import { EnterpriseSecurityController } from './admin/enterprise-security.controller';
import { SecurityEnforcerMiddleware } from './admin/security-enforcer.middleware';
import { AppConfigService } from './app-config/app-config.service';
import { StorageService } from './common/storage.service';
import { MockProvider } from './payments/providers';
import { PaymentsService } from './payments/payments.service';
import { decodeCbor } from './proctoring/cbor';
import { TelemetryService } from './telemetry/telemetry.service';
import { WalletService } from './wallet/wallet.service';

describe('enterprise security, AI isolation, wallet safety, and telemetry hardening', () => {
  const prevEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = prevEnv;
    jest.restoreAllMocks();
  });

  it('enforces IP CIDR blocks, device bans, maintenance windows, WAF rules, and dynamic rate limits', async () => {
    const prisma: any = {
      blockedIP: { findMany: jest.fn().mockResolvedValue([{ cidr: '10.9.0.0/24', reason: 'Abuse CIDR' }]) },
      blockedDevice: { findMany: jest.fn().mockResolvedValue([{ fingerprint: 'fp-banned-1', reason: 'Emulated client' }]) },
      wAFRule: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'w1', name: 'Block SQLi', condition: 'union\\s+select', action: 'block', testMode: false },
          { id: 'w2', name: 'Test Log Only', condition: '<script>', action: 'block', testMode: true },
        ]),
      },
      rateLimitRule: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'r1', path: '/v1/student', method: 'GET', limit: 2, windowMs: 60_000, keyGenerator: 'ip' },
        ]),
      },
      maintenanceWindow: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    let counter = 0;
    const redis: any = { incr: jest.fn().mockImplementation(async () => ++counter) };
    const mw = new SecurityEnforcerMiddleware(prisma, redis);

    const mkRes = () => {
      const res: any = {
        statusCode: 200,
        headers: {} as Record<string, string>,
        body: null as unknown,
        cookie: jest.fn(),
        setHeader: jest.fn((k: string, v: string) => { res.headers[k] = v; }),
        status: jest.fn((code: number) => { res.statusCode = code; return res; }),
        json: jest.fn((b: unknown) => { res.body = b; return res; }),
      };
      return res;
    };

    // 1. CIDR block
    const resIp = mkRes();
    const next1 = jest.fn();
    await mw.use({ path: '/v1/home', url: '/v1/home', ip: '10.9.0.42', method: 'GET', headers: {} } as any, resIp, next1);
    expect(resIp.statusCode).toBe(403);
    expect(resIp.body).toMatchObject({ code: 'IP_BLOCKED' });
    expect(next1).not.toHaveBeenCalled();

    // 2. Device fingerprint block
    const resDev = mkRes();
    await mw.use({ path: '/v1/home', url: '/v1/home', ip: '127.0.0.1', method: 'GET', headers: { 'x-device-id': 'fp-banned-1' } } as any, resDev, jest.fn());
    expect(resDev.statusCode).toBe(403);
    expect(resDev.body).toMatchObject({ code: 'DEVICE_BLOCKED' });

    // 3. WAF active block vs testMode pass
    const resWaf = mkRes();
    await mw.use({ path: '/v1/catalog', url: '/v1/catalog', originalUrl: '/v1/catalog?q=1+union+select+1', ip: '127.0.0.1', method: 'GET', headers: {} } as any, resWaf, jest.fn());
    expect(resWaf.statusCode).toBe(403);
    expect(resWaf.body).toMatchObject({ code: 'WAF_BLOCKED' });

    const resTestWaf = mkRes();
    const nextTestWaf = jest.fn();
    await mw.use({ path: '/v1/catalog', url: '/v1/catalog', originalUrl: '/v1/catalog?q=<script>', ip: '127.0.0.1', method: 'GET', headers: {} } as any, resTestWaf, nextTestWaf);
    expect(nextTestWaf).toHaveBeenCalled();

    // 4. Rate limit 429 on 3rd request
    const resRl1 = mkRes();
    const nextRl1 = jest.fn();
    await mw.use({ path: '/v1/student/home', url: '/v1/student/home', ip: '127.0.0.1', method: 'GET', headers: {} } as any, resRl1, nextRl1);
    await mw.use({ path: '/v1/student/home', url: '/v1/student/home', ip: '127.0.0.1', method: 'GET', headers: {} } as any, mkRes(), jest.fn());
    const resRl3 = mkRes();
    await mw.use({ path: '/v1/student/home', url: '/v1/student/home', ip: '127.0.0.1', method: 'GET', headers: {} } as any, resRl3, jest.fn());
    expect(resRl3.statusCode).toBe(429);
    expect(resRl3.headers['Retry-After']).toBe('60');

    // 5. Maintenance window blocks student API with 503 but allows /v1/admin
    prisma.maintenanceWindow.findFirst.mockResolvedValue({ id: 'mw1', name: 'DB Upgrade', description: 'Back in 5m', scheduledEnd: new Date() });
    mw.invalidateCache();
    const resMaint = mkRes();
    await mw.use({ path: '/v1/home', url: '/v1/home', ip: '127.0.0.1', method: 'GET', headers: {} } as any, resMaint, jest.fn());
    expect(resMaint.statusCode).toBe(503);
    expect(resMaint.body).toMatchObject({ code: 'MAINTENANCE_ACTIVE' });

    const nextAdmin = jest.fn();
    await mw.use({ path: '/v1/admin/users', url: '/v1/admin/users', ip: '127.0.0.1', method: 'GET', headers: {} } as any, mkRes(), nextAdmin);
    expect(nextAdmin).toHaveBeenCalled();

    const nextWebhook = jest.fn();
    await mw.use({ path: '/v1/payments/webhooks/razorpay', url: '/v1/payments/webhooks/razorpay', ip: '127.0.0.1', method: 'POST', headers: {} } as any, mkRes(), nextWebhook);
    expect(nextWebhook).toHaveBeenCalled();
  });

  it('prevents AI explanation BOLA leakage during open attempts and respects ai.settings flags', async () => {
    const prisma: any = {
      question: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'q1', status: 'APPROVED', textEn: '2+2?', correctLabels: ['A'], options: [{ label: 'A', textEn: '4', textHi: '4' }],
        }),
      },
      attempt: {
        findMany: jest.fn().mockResolvedValueOnce([{ tournamentId: null, paper: { questions: [{ id: 'q1' }] } }]),
      },
      testQuestion: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const aiService = new AiService({ get: jest.fn().mockResolvedValue({ ...CONFIG_REGISTRY['ai.settings'].default, enabled: false }) } as any);
    const studentAi = new StudentAiController(aiService, prisma);

    await expect(studentAi.explain({ id: 'u1' } as never, 'q1', { language: 'EN' })).rejects.toThrow(ForbiddenException);
    await expect(aiService.explainQuestion({ questionText: 'Q', correctLabels: ['A'] })).rejects.toThrow(ForbiddenException);

    // Block proctored live tournament hint too
    prisma.attempt.findMany.mockResolvedValueOnce([{ tournamentId: 't1', paper: { questions: [{ id: 'q1' }] } }]);
    await expect(studentAi.hint({ id: 'u1' } as never, 'q1', { language: 'EN' })).rejects.toThrow(ForbiddenException);
    // Validate AdminAiController does not break
    expect(new AdminAiController(aiService, prisma, { log: jest.fn() } as any)).toBeDefined();
  });

  it('disables MockProvider in production and masks + preserves Razorpay secrets in AppConfigService', async () => {
    process.env.NODE_ENV = 'production';
    expect(new MockProvider('s').isConfigured()).toBe(false);
    const payments = new PaymentsService({} as any, { get: jest.fn() } as any, {} as any, {} as any, {} as any, {} as any, { withLock: jest.fn() } as any, {} as any);
    await expect(payments.mockPay('ord_1', 'u1', 'success')).rejects.toThrow(ForbiddenException);

    const secretVal = { ...CONFIG_REGISTRY['payments.gateway'].default, provider: 'RAZORPAY', razorpayKeyId: 'rzp_live_1', razorpayKeySecret: 'sec_live_123', razorpayWebhookSecret: 'wh_live_456' };
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      appConfig: {
        findUnique: jest.fn().mockResolvedValue({ key: 'payments.gateway', version: 1, value: secretVal }),
        upsert: jest.fn().mockImplementation(async ({ update }: any) => ({ key: 'payments.gateway', version: 2, value: update.value })),
      },
      configChange: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma: any = {
      appConfig: { findMany: jest.fn().mockResolvedValue([{ key: 'payments.gateway', version: 1, value: secretVal, updatedAt: new Date() }]) },
      configChange: { findMany: jest.fn().mockResolvedValue([{ id: 'c1', key: 'payments.gateway', version: 1, oldValue: secretVal, newValue: secretVal }]) },
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    };
    const audit = { log: jest.fn() };
    const cfgSvc = new AppConfigService(prisma, audit as any, { del: jest.fn(), publish: jest.fn() } as any);

    const listed = await cfgSvc.listForAdmin();
    const gwEntry = listed.find((x) => x.key === 'payments.gateway')!;
    expect((gwEntry.value as any).razorpayKeySecret).toBe('••••••••');
    expect((gwEntry.value as any).razorpayWebhookSecret).toBe('••••••••');

    const hist = await cfgSvc.history('payments.gateway');
    expect((hist[0].newValue as any).razorpayKeySecret).toBe('••••••••');

    // Sending masked sentinel keeps real DB secret intact!
    await cfgSvc.update('payments.gateway', { ...secretVal, razorpayKeySecret: '••••••••', upiEnabled: false }, { type: 'ADMIN', id: 'a1' }, 1);
    expect(tx.appConfig.upsert.mock.calls[0][0].update.value.razorpayKeySecret).toBe('sec_live_123');
    expect(JSON.stringify(audit.log.mock.calls[0][1])).not.toContain('sec_live_123');
  });

  it('rejects malformed CBOR lengths and spoofed image binaries', async () => {
    // CBOR array claiming 1,000,000 items with only 2 trailing bytes
    const badCbor = Buffer.from([0x9a, 0x00, 0x0f, 0x42, 0x40, 0x01, 0x02]);
    expect(() => decodeCbor(badCbor)).toThrow(/exceeds remaining bytes/);

    const storage = new StorageService();
    await expect(storage.saveImage('evil.png', Buffer.from('<svg onload=alert(1)>abcdefghijklmnop'))).rejects.toThrow(BadRequestException);
  });

  it('links visitor cookies to users, detects shared-device fraud, and verifies coin ledger integrity', async () => {
    const prisma: any = {
      visitorSession: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
        findMany: jest.fn().mockResolvedValue([{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u3' }]),
      },
      userTelemetryEvent: {
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      fraudAlert: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'fa_1' }),
      },
      wallet: {
        findMany: jest.fn().mockResolvedValue([
          { userId: 'u1', purchased: 100, earned: 50, held: 0, updatedAt: new Date() },
          { userId: 'u_bad', purchased: 9999, earned: 0, held: 0, updatedAt: new Date() },
        ]),
      },
      walletTxn: {
        groupBy: jest.fn().mockResolvedValue([
          { userId: 'u1', _sum: { purchasedDelta: 100, earnedDelta: 50, heldDelta: 0 } },
          { userId: 'u_bad', _sum: { purchasedDelta: 10, earnedDelta: 0, heldDelta: 0 } },
        ]),
      },
      blockedIP: {},
      blockedDevice: {},
      rateLimitRule: {},
      wAFRule: {},
      redemption: { groupBy: jest.fn().mockResolvedValue([]) },
      order: { groupBy: jest.fn().mockResolvedValue([]) },
    };
    const telemetry = new TelemetryService(prisma, { incr: jest.fn().mockResolvedValue(1) } as any);
    const out = await telemetry.ingestBatch({
      userId: 'u1',
      visitorId: 'v_12345678',
      ip: '100.116.229.117',
      userAgent: 'Mozilla/5.0',
      events: [{ eventType: 'click', route: '/home', x: 120, y: 240, deviceFingerprint: 'tw_fp_shared_device_0001' }],
    });
    expect(out.accepted).toBe(1);
    // Allow microtask checkDeviceSharing promise to flush
    await new Promise((r) => setTimeout(r, 15));
    expect(prisma.fraudAlert.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ userId: 'u1', type: 'multi_account_device' }),
    }));

    const secCtrl = new EnterpriseSecurityController(prisma, { log: jest.fn() } as any, {} as any, { invalidateCache: jest.fn() } as any, telemetry);
    const coinReport = await secCtrl.verifyCoins({ type: 'ADMIN', id: 'a1' });
    expect(coinReport.totalChecked).toBe(2);
    expect(coinReport.discrepancies).toHaveLength(1);
    expect(coinReport.discrepancies[0].userId).toBe('u_bad');
    expect(coinReport.discrepancies[0].discrepancy).toBe(9989);
  });

  it('computes WalletService redeem availableCoins without double-subtracting held coins', async () => {
    const config = {
      get: jest.fn(async (key: string) => {
        if (key === 'policy.age') return { adultAge: 18 };
        if (key === 'policy.money') return { cashRewardsEnabled: true };
        return { enabled: true, redemptionsEnabled: true, minRedemptionCoins: 100, upiPayoutsEnabled: true, maxRedemptionsPerDay: 5, autoApproveBelowCoins: 0, coinValuePaise: 10 };
      }),
    };
    const redeemedRow = {
      id: 'red1', reward: { id: 'rew1', kind: 'VOUCHER', titleEn: 'Voucher', titleHi: null, imageUrl: null },
      coins: 100, fromPurchased: 80, fromEarned: 20, status: 'PENDING', variant: null, shippingAddress: null, upiVpa: null,
      voucherCode: null, voucherPin: null, payoutRef: null, carrier: null, trackingNo: null, rejectReason: null,
      createdAt: new Date(), fulfilledAt: null,
    };
    const prisma: any = {
      redemption: { findUnique: jest.fn().mockResolvedValue(null), findUniqueOrThrow: jest.fn().mockResolvedValue(redeemedRow), count: jest.fn().mockResolvedValue(0) },
      rewardItem: { findUnique: jest.fn().mockResolvedValue({ id: 'rew1', kind: 'VOUCHER', active: true, coinCost: 100, valuePaise: 1000, costPaise: 1000, variants: [], requiresAddress: false, allowPurchasedCoins: true, stock: null, perUserLimit: null, autoApprove: false, updatedAt: new Date() }) },
      user: { findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'u1', dateOfBirth: new Date('2000-01-01'), audience: 'EXAM' }) },
      wallet: { upsert: jest.fn().mockResolvedValue({ userId: 'u1', purchased: 80, earned: 20, held: 50, frozen: false }) },
      voucherCode: { count: jest.fn().mockResolvedValue(0) },
      $transaction: jest.fn(async () => redeemedRow),
    };
    const ws = new WalletService(prisma, config as any, { log: jest.fn() } as any, { post: jest.fn() } as any, { event: jest.fn() } as any);
    // purchased(80) + earned(20) == 100 >= minRedemptionCoins(100), even with held(50)!
    const res = await ws.redeem('u1', { rewardId: 'rew1', idempotencyKey: 'k1' });
    expect(res.status).toBe('PENDING');

    // Blocks UPI payout for minor accounts
    prisma.rewardItem.findUnique.mockResolvedValue({ id: 'upi1', kind: 'UPI_CASH', active: true, coinCost: 100, valuePaise: 1000, costPaise: 1000, variants: [], requiresAddress: false, allowPurchasedCoins: false, stock: null, perUserLimit: null, autoApprove: false, updatedAt: new Date() });
    prisma.user.findUniqueOrThrow.mockResolvedValue({ id: 'u_minor', dateOfBirth: new Date(Date.now() - 15 * 365 * 86_400_000), audience: 'SCHOOL' });
    await expect(ws.redeem('u_minor', { rewardId: 'upi1', upiVpa: 'kid@upi', idempotencyKey: 'k2' })).rejects.toThrow(ForbiddenException);

    // Blocks using purchased coins on UPI cash payout even inside TX
    const adultUser = { id: 'u_adult', dateOfBirth: new Date('1999-01-01'), audience: 'EXAM' };
    prisma.user.findUniqueOrThrow.mockResolvedValue(adultUser);
    const txUpi = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      redemption: { findUnique: jest.fn().mockResolvedValue(null), count: jest.fn().mockResolvedValue(0) },
      rewardItem: { findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'upi1', kind: 'UPI_CASH', active: true, coinCost: 100, valuePaise: 1000, costPaise: 1000, variants: [], requiresAddress: false, allowPurchasedCoins: false, stock: null, perUserLimit: null, autoApprove: false, updatedAt: prisma.rewardItem.findUnique().then?.(() => new Date()) || new Date() }) },
      wallet: { findUniqueOrThrow: jest.fn().mockResolvedValue({ userId: 'u_adult', purchased: 500, earned: 10, held: 0, frozen: false }) },
    };
    const rFixed = { id: 'upi1', kind: 'UPI_CASH', active: true, coinCost: 100, valuePaise: 1000, costPaise: 1000, variants: [], requiresAddress: false, allowPurchasedCoins: false, stock: null, perUserLimit: null, autoApprove: false, updatedAt: new Date() };
    prisma.rewardItem.findUnique.mockResolvedValue(rFixed);
    txUpi.rewardItem.findUniqueOrThrow.mockResolvedValue(rFixed);
    prisma.$transaction.mockImplementationOnce(async (cb: any) => cb(txUpi));
    await expect(ws.redeem('u_adult', { rewardId: 'upi1', upiVpa: 'test@upi', idempotencyKey: 'k3' })).rejects.toThrow(/Not enough earned coins/);
  });
});
