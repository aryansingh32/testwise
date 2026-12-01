import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ReferralService } from './referral.service';

describe('ReferralService', () => {
  let service: ReferralService;
  let prisma: any;
  let config: any;
  let wallet: any;
  let notifications: any;

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: jest.fn(),
        findUniqueOrThrow: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
        count: jest.fn(),
      },
      referralCommission: {
        findMany: jest.fn(),
        groupBy: jest.fn(),
        aggregate: jest.fn(),
        count: jest.fn(),
      },
      $transaction: jest.fn(async (cb: any) => cb({
        $queryRaw: jest.fn().mockResolvedValue([{ unsafe: false }]),
        user: prisma.user,
        referralCommission: prisma.referralCommission,
      })),
    };

    config = {
      get: jest.fn().mockResolvedValue({
        enabled: true,
        tierAPercent: 3,
        tierBPercent: 2,
        tierCPercent: 1,
        signupBonusCoins: 50,
        referrerSignupBonusCoins: 25,
        minWithdrawalForCommissionPaise: 1000,
      }),
    };

    wallet = {
      settings: jest.fn().mockResolvedValue({
        enabled: true,
        automaticCoinGrantsEnabled: true,
        coinValuePaise: 10,
        withdrawalMinCoins: 100,
      }),
      grantAutomatic: jest.fn().mockResolvedValue({ id: 'tx-1' }),
    };

    notifications = {
      event: jest.fn().mockResolvedValue(true),
    };

    service = new ReferralService(prisma, config, wallet, notifications);
  });

  describe('generateUniqueCode & ensureUserCode', () => {
    it('generates a unique TW code', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      const code = await service.generateUniqueCode();
      expect(code).toMatch(/^TW[A-Z0-9]{6}$/);
    });

    it('returns existing referralCode if user already has one', async () => {
      prisma.user.findUniqueOrThrow.mockResolvedValue({ id: 'u1', referralCode: 'TWEXISTS' });
      const code = await service.ensureUserCode('u1');
      expect(code).toBe('TWEXISTS');
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('generates and updates user code if missing', async () => {
      prisma.user.findUniqueOrThrow.mockResolvedValue({ id: 'u1', referralCode: null });
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.update.mockResolvedValue({ id: 'u1', referralCode: 'TWNEW123' });

      const code = await service.ensureUserCode('u1');
      expect(code).toMatch(/^TW/);
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'u1' },
          data: expect.objectContaining({ referralCode: expect.stringMatching(/^TW/) }),
        }),
      );
    });
  });

  describe('claim', () => {
    it('throws BadRequestException on blank code', async () => {
      await expect(service.claim('u1', '   ')).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException on self-referral', async () => {
      prisma.user.findUniqueOrThrow.mockResolvedValue({ id: 'u1', referralCode: 'TWSELF', referredById: null });
      await expect(service.claim('u1', 'TWSELF')).rejects.toThrow(BadRequestException);
    });

    it('throws ConflictException if student already has a referrer', async () => {
      prisma.user.findUniqueOrThrow.mockResolvedValue({ id: 'u1', referralCode: 'TW1', referredById: 'u_existing' });
      await expect(service.claim('u1', 'TWOTHER')).rejects.toThrow(ConflictException);
    });

    it('throws NotFoundException if referral code does not exist', async () => {
      prisma.user.findUniqueOrThrow.mockResolvedValue({ id: 'u1', referralCode: 'TW1', referredById: null });
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(service.claim('u1', 'TWNOTFOUND')).rejects.toThrow(NotFoundException);
    });

    it('successfully links referrer and credits bonuses', async () => {
      prisma.user.findUniqueOrThrow.mockResolvedValue({ id: 'u1', referralCode: 'TWSTUDENT', referredById: null });
      prisma.user.findUnique.mockResolvedValue({ id: 'u2', referralCode: 'TWPARENT', displayName: 'Alice' });

      const res = await service.claim('u1', 'TWPARENT');
      expect(res.ok).toBe(true);
      expect(res.referrerName).toBe('Alice');
      expect(res.bonusCoins).toBe(50);
      expect(wallet.grantAutomatic).toHaveBeenCalledTimes(2);
      expect(notifications.event).toHaveBeenCalled();
    });
    it('reports zero bonus and sends no credit notification when grants are paused', async () => {
      prisma.user.findUniqueOrThrow.mockResolvedValue({ id: 'u1', referredById: null });
      prisma.user.findUnique.mockResolvedValue({ id: 'u2', displayName: 'Alice' });
      wallet.grantAutomatic.mockResolvedValue(null);
      await expect(service.claim('u1', 'TWPARENT')).resolves.toMatchObject({ ok: true, bonusCoins: 0 });
      expect(notifications.event).not.toHaveBeenCalled();
    });
  });

  describe('getStats', () => {
    it('aggregates counts and tier commissions correctly', async () => {
      prisma.user.findUniqueOrThrow
        .mockResolvedValueOnce({ id: 'u1', referralCode: 'TW123' })
        .mockResolvedValueOnce({
          id: 'u1',
          displayName: 'Test User',
          referralCode: 'TW123',
          referredBy: null,
        });

      // Tier A
      prisma.user.findMany
        .mockResolvedValueOnce([{ id: 'child-1', displayName: 'Friend A', createdAt: new Date() }])
        // Tier B
        .mockResolvedValueOnce([{ id: 'grandchild-1', createdAt: new Date() }])
        // Tier C
        .mockResolvedValueOnce([]);

      prisma.referralCommission.findMany.mockResolvedValue([
        {
          id: 'comm-1',
          sourceUserId: 'child-1',
          tier: 'A',
          coinsAwarded: 30,
          amountPaise: 300,
          percent: 3,
          createdAt: new Date(),
        },
      ]);

      prisma.referralCommission.groupBy.mockResolvedValue([
        { tier: 'A', _count: 1, _sum: { coinsAwarded: 30, amountPaise: 300 } },
      ]);

      const stats = await service.getStats('u1');
      expect(stats.referralCode).toBe('TW123');
      expect(stats.tiers.a.count).toBe(1);
      expect(stats.tiers.b.count).toBe(1);
      expect(stats.tiers.c.count).toBe(0);
      expect(stats.summary.totalFriends).toBe(2);
      expect(stats.summary.totalCoinsEarned).toBe(30);
      expect(stats.summary.totalPaiseEarned).toBe(300);
    });
  });

  describe('adminStats', () => {
    it('computes admin overview metrics', async () => {
      prisma.user.count.mockResolvedValue(10);
      prisma.referralCommission.count.mockResolvedValue(25);
      prisma.referralCommission.aggregate.mockResolvedValue({
        _sum: { amountPaise: 50000, coinsAwarded: 5000 },
      });
      prisma.referralCommission.groupBy.mockResolvedValue([
        { userId: 'u_top', _count: 5, _sum: { coinsAwarded: 1000, amountPaise: 10000 } },
      ]);
      prisma.user.findMany.mockResolvedValue([
        { id: 'u_top', displayName: 'Top Referrer', email: 'top@test.com' },
      ]);

      const res = await service.adminStats();
      expect(res.totalReferralUsers).toBe(10);
      expect(res.totalCommissionsPaid).toBe(25);
      expect(res.totalCoinsPaid).toBe(5000);
      expect(res.totalPaisePaid).toBe(50000);
      expect(res.topReferrers).toHaveLength(1);
      expect(res.topReferrers[0].name).toBe('Top Referrer');
    });
  });
});
