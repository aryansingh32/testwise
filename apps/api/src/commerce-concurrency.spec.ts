import { ConflictException, ForbiddenException } from '@nestjs/common';
import { EnterpriseExportsController } from './admin/enterprise-exports.controller';
import { PaymentsService } from './payments/payments.service';
import { StoreService } from './store/store.service';
import { WalletService } from './wallet/wallet.service';

describe('commerce races, refund coin holds, coupon limits, and GDPR erasure safety', () => {
  afterEach(() => jest.restoreAllMocks());

  it('prevents top-up coin double-spend during pending refund and releases hold on rejection', async () => {
    const ledger = { post: jest.fn() };
    const notifications = { event: jest.fn() };
    const config = { get: jest.fn(async () => ({ enabled: true, coinValuePaise: 10, refundDualApprovalAbovePaise: 50000 })) };
    const walletTxns: any[] = [];
    const walletRow = { userId: 'u1', purchased: 100, earned: 0, held: 0 };

    const tx: any = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      order: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'ord_topup', userId: 'u1', kind: 'COIN_TOPUP', refId: 'pack_1', receiptNo: 'TW-1',
          amountPaise: 1000, status: 'PAID', provider: 'RAZORPAY', refunds: [],
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      refund: {
        create: jest.fn().mockResolvedValue({ id: 'ref_1', orderId: 'ord_topup', amountPaise: 1000, status: 'REQUESTED', requestedBy: 'admin_1' }),
        findUnique: jest.fn(),
        update: jest.fn().mockResolvedValue({ id: 'ref_1', status: 'REJECTED' }),
      },
      wallet: {
        upsert: jest.fn().mockImplementation(async () => ({ ...walletRow })),
        update: jest.fn().mockImplementation(async ({ data }: any) => {
          walletRow.purchased += data.purchased?.increment ?? 0;
          walletRow.earned += data.earned?.increment ?? 0;
          walletRow.held += data.held?.increment ?? 0;
          if (walletRow.purchased < 0 || walletRow.earned < 0 || walletRow.held < 0) {
            throw new Error('wallet_non_negative');
          }
          return { ...walletRow };
        }),
      },
      walletTxn: {
        findUnique: jest.fn().mockImplementation(async ({ where }: any) => {
          if (where.idempotencyKey === 'topup:ord_topup') {
            return { purchasedDelta: 100, earnedDelta: 0, heldDelta: 0 };
          }
          return walletTxns.find((t) => t.idempotencyKey === where.idempotencyKey) ?? null;
        }),
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          const row = { id: `wt_${walletTxns.length + 1}`, ...data };
          walletTxns.push(row);
          return row;
        }),
      },
    };
    const prisma: any = { $transaction: jest.fn(async (cb: any) => cb(tx)) };
    const wallet = new WalletService(prisma, config as any, { log: jest.fn() } as any, ledger as any, notifications as any);
    const payments = new PaymentsService(prisma, config as any, { log: jest.fn() } as any, ledger as any, notifications as any, { award: jest.fn() } as any, { withLock: jest.fn() } as any, wallet);

    // Requesting refund moves top-up coins into `held` immediately
    await payments.requestRefund('ord_topup', 1000, 'Customer request', { type: 'ADMIN', id: 'admin_1' }, false);
    expect(walletRow.purchased).toBe(0);
    expect(walletRow.held).toBe(100);

    // Rejecting the refund releases those held coins back to `purchased`
    tx.refund.findUnique.mockResolvedValue({
      id: 'ref_1',
      orderId: 'ord_topup',
      status: 'REQUESTED',
      order: { id: 'ord_topup', userId: 'u1', kind: 'COIN_TOPUP', receiptNo: 'TW-1', amountPaise: 1000, status: 'REFUND_PENDING', refunds: [{ id: 'ref_1', status: 'REQUESTED' }] },
    });
    await payments.rejectRefund('ref_1', 'Rejected after check', { type: 'ADMIN', id: 'admin_2' });
    expect(walletRow.purchased).toBe(100);
    expect(walletRow.held).toBe(0);
  });

  it('rejects coupon exhaustion races via conditional updateMany in createCoinOrder', async () => {
    const prisma: any = {
      coupon: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'cpn1', code: 'SAVE50', active: true, startsAt: null, endsAt: null,
          maxUses: 1, usedCount: 0, appliesTo: 'SERIES', percentOff: 50, amountOffPaise: null,
        }),
      },
    };
    const tx: any = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      order: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn() },
      coupon: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const wallet = { settings: jest.fn().mockResolvedValue({ coinValuePaise: 10 }) } as any;
    const payments = new PaymentsService(prisma, { get: jest.fn(), registerValidator: jest.fn() } as any, { log: jest.fn() } as any, { post: jest.fn() } as any, { event: jest.fn() } as any, {} as any, {} as any, wallet);

    await expect(
      payments.createCoinOrder({
        userId: 'u1',
        kind: 'SERIES_PURCHASE',
        refId: 's1',
        descriptionEn: 'Series',
        amountPaise: 1000,
        couponCode: 'SAVE50',
        idempotencyKey: 'k_cpn',
      }, tx),
    ).rejects.toThrow(ConflictException);
    expect(tx.order.create).not.toHaveBeenCalled();
  });

  it('blocks requester from self-approving refunds under lock', async () => {
    const tx: any = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      refund: {
        findUnique: jest.fn().mockResolvedValue({ id: 'ref_self', status: 'REQUESTED', requestedBy: 'admin_1', amountPaise: 500 }),
      },
    };
    const prisma: any = { $transaction: jest.fn(async (cb: any) => cb(tx)) };
    const payments = new PaymentsService(prisma, { get: jest.fn() } as any, { log: jest.fn() } as any, {} as any, {} as any, {} as any, {} as any, {} as any);

    await expect(payments.approveRefund('ref_self', { type: 'ADMIN', id: 'admin_1' })).rejects.toThrow(ForbiddenException);
  });

  it('prevents double-purchase inside StoreService when user already has active enrollment inside TX', async () => {
    const tx: any = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      $queryRaw: jest.fn().mockResolvedValue([]),
      enrollment: { findFirst: jest.fn().mockResolvedValue({ id: 'enr_active' }) },
      order: { findUnique: jest.fn() },
    };
    const prisma: any = {
      testSeries: { findUnique: jest.fn().mockResolvedValue({ id: 's1', slug: 'jee-1', status: 'PUBLISHED', pricePaise: 50000, validityDays: 90, titleEn: 'JEE' }) },
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    };
    const payments: any = {
      singleFlight: jest.fn(async (_k: string, fn: any) => fn()),
      createCoinOrder: jest.fn(),
    };
    const store = new StoreService(prisma, payments, {} as any, {} as any, {} as any, {} as any);
    const out = await store.purchase('u1', 'jee-1', { idempotencyKey: 'ikey_dup' });
    expect(out.enrolled).toBe(true);
    expect(payments.createCoinOrder).not.toHaveBeenCalled();
  });

  it('blocks GDPR erasure when user has pending refunds and anonymizes user + revokes tokens when clear', async () => {
    const prisma: any = {
      gDPRRequest: {
        findUnique: jest.fn().mockResolvedValue({ id: 'gdpr_1', userId: 'u_del', type: 'erasure', status: 'pending', exportJobId: null }),
        update: jest.fn().mockResolvedValue({ id: 'gdpr_1', status: 'completed' }),
      },
      refund: { count: jest.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(0) },
      resultEntry: { count: jest.fn().mockResolvedValue(0) },
      user: { update: jest.fn().mockResolvedValue({}) },
    };
    const tokens = { revokeAll: jest.fn().mockResolvedValue(undefined) };
    const redis = { setJson: jest.fn().mockResolvedValue(undefined), publish: jest.fn().mockResolvedValue(undefined) };
    const exportsCtrl = new EnterpriseExportsController(prisma, { log: jest.fn() } as any, tokens as any, redis as any);

    await expect(exportsCtrl.processGdpr('gdpr_1', { type: 'ADMIN', id: 'dpo' })).rejects.toThrow(ConflictException);
    expect(tokens.revokeAll).not.toHaveBeenCalled();

    const completed = await exportsCtrl.processGdpr('gdpr_1', { type: 'ADMIN', id: 'dpo' });
    expect(completed.status).toBe('completed');
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'u_del' },
      data: expect.objectContaining({ email: null, status: 'SUSPENDED' }),
    }));
    expect(tokens.revokeAll).toHaveBeenCalledWith('USER', 'u_del');
    expect(redis.setJson).toHaveBeenCalledWith('revoked:user:u_del', expect.anything(), 30);
  });
});
