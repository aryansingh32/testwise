import { assertNoReferralCycle, lockReferralGraph } from './referral-graph';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomInt } from 'crypto';
import { AppConfigService } from '../app-config/app-config.service';
import { PrismaService } from '../common/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { WalletService } from '../wallet/wallet.service';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

@Injectable()
export class ReferralService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly wallet: WalletService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Generates a non-ambiguous unique referral code like TW7K89M */
  async generateUniqueCode(): Promise<string> {
    for (let attempts = 0; attempts < 10; attempts++) {
      let code = 'TW';
      for (let i = 0; i < 6; i++) {
        code += CODE_CHARS[randomInt(CODE_CHARS.length)];
      }
      const existing = await this.prisma.user.findUnique({ where: { referralCode: code } });
      if (!existing) return code;
    }
    // Fallback timestamp-based code
    return `TW${Date.now().toString(36).toUpperCase()}`;
  }

  /** Ensures a user has a referral code; creates one on the fly if needed */
  async ensureUserCode(userId: string): Promise<string> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, referralCode: true } });
    if (user.referralCode) return user.referralCode;
    const code = await this.generateUniqueCode();
    await this.prisma.user.update({ where: { id: userId }, data: { referralCode: code } });
    return code;
  }

  /** Gets complete 3-tier referral stats for a student */
  async getStats(userId: string) {
    const code = await this.ensureUserCode(userId);
    const settings = await this.config.get('referral.settings');
    const { coinValuePaise, enabled, automaticCoinGrantsEnabled } = await this.wallet.settings();

    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true,
        displayName: true,
        referralCode: true,
        referredBy: { select: { id: true, displayName: true } },
      },
    });

    // Tier A: direct referrals
    const tierA = await this.prisma.user.findMany({
      where: { referredById: userId },
      select: { id: true, displayName: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
    const tierAIds = tierA.map((u) => u.id);

    // Tier B: friends of friends
    const tierB = tierAIds.length
      ? await this.prisma.user.findMany({
          where: { referredById: { in: tierAIds } },
          select: { id: true, createdAt: true },
        })
      : [];
    const tierBIds = tierB.map((u) => u.id);

    // Tier C: tier 3 friends
    const tierC = tierBIds.length
      ? await this.prisma.user.findMany({
          where: { referredById: { in: tierBIds } },
          select: { id: true, createdAt: true },
        })
      : [];

    // Aggregate commissions for this user
    const commissions = await this.prisma.referralCommission.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });

    const aggregates = await this.prisma.referralCommission.groupBy({
      by: ['tier'],
      where: { userId },
      _sum: { amountPaise: true, coinsAwarded: true },
      _count: true,
    });

    const sumByTier = new Map(aggregates.map((a) => [a.tier, { paise: a._sum.amountPaise ?? 0, coins: a._sum.coinsAwarded ?? 0, count: a._count }]));

    const coinsA = sumByTier.get('A')?.coins ?? 0;
    const coinsB = sumByTier.get('B')?.coins ?? 0;
    const coinsC = sumByTier.get('C')?.coins ?? 0;
    const totalCoins = coinsA + coinsB + coinsC;

    const paiseA = sumByTier.get('A')?.paise ?? 0;
    const paiseB = sumByTier.get('B')?.paise ?? 0;
    const paiseC = sumByTier.get('C')?.paise ?? 0;
    const totalPaise = paiseA + paiseB + paiseC;

    return {
      referralCode: code,
      shareUrl: `https://testwise.duckdns.org/join?ref=${code}`,
      enabled: settings.enabled && enabled && automaticCoinGrantsEnabled,
      rates: {
        tierAPercent: settings.tierAPercent,
        tierBPercent: settings.tierBPercent,
        tierCPercent: settings.tierCPercent,
        signupBonusCoins: settings.signupBonusCoins,
        referrerSignupBonusCoins: settings.referrerSignupBonusCoins,
      },
      summary: {
        totalFriends: tierA.length + tierB.length + tierC.length,
        totalCoinsEarned: totalCoins,
        totalPaiseEarned: totalPaise,
        coinValuePaise,
      },
      tiers: {
        a: {
          count: tierA.length,
          percent: settings.tierAPercent,
          coinsEarned: coinsA,
          paiseEarned: paiseA,
        },
        b: {
          count: tierB.length,
          percent: settings.tierBPercent,
          coinsEarned: coinsB,
          paiseEarned: paiseB,
        },
        c: {
          count: tierC.length,
          percent: settings.tierCPercent,
          coinsEarned: coinsC,
          paiseEarned: paiseC,
        },
      },
      referredBy: user.referredBy ? { name: user.referredBy.displayName } : null,
      recentCommissions: commissions.map((c) => ({
        id: c.id,
        tier: c.tier,
        percent: c.percent,
        amountPaise: c.amountPaise,
        coinsAwarded: c.coinsAwarded,
        createdAt: c.createdAt.toISOString(),
      })),
      recentFriends: tierA.slice(0, 10).map((f) => ({
        id: f.id,
        name: f.displayName,
        joinedAt: f.createdAt.toISOString(),
      })),
    };
  }

  /** Apply / claim someone's referral code */
  async claim(userId: string, rawCode: string) {
    const code = rawCode.trim().toUpperCase();
    if (!code) throw new BadRequestException('Referral code is required');

    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, referralCode: true, referredById: true },
    });

    if (user.referredById) {
      throw new ConflictException('You have already joined with a referral code');
    }

    if (user.referralCode && user.referralCode.toUpperCase() === code) {
      throw new BadRequestException('You cannot use your own referral code');
    }

    const referrer = await this.prisma.user.findUnique({
      where: { referralCode: code },
      select: { id: true, displayName: true },
    });

    if (!referrer) {
      throw new NotFoundException('Invalid referral code');
    }

    if (referrer.id === userId) {
      throw new BadRequestException('You cannot use your own referral code');
    }

    const settings = await this.config.get('referral.settings');

    const bonusCoins = await this.prisma.$transaction(async (tx) => {
      await lockReferralGraph(tx);
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
      const current = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { referredById: true } });
      if (current.referredById) throw new ConflictException('You have already joined with a referral code');
      await assertNoReferralCycle(tx, userId, referrer.id);
      await tx.user.update({
        where: { id: userId },
        data: { referredById: referrer.id },
      });

      // Bonus coins for new user
      let creditedCoins = 0;
      if (settings.enabled && settings.signupBonusCoins > 0) {
        const credit = await this.wallet.grantAutomatic(tx, userId, settings.signupBonusCoins, 'GAME_REWARD', {
          memo: `Referral signup bonus (joined via ${code})`,
          refType: 'User',
          refId: referrer.id,
          idempotencyKey: `ref-signup-user:${userId}`,
        });
        if (credit && !credit.replayed) creditedCoins = settings.signupBonusCoins;
      }

      // Bonus coins for referrer
      if (settings.enabled && settings.referrerSignupBonusCoins > 0) {
        const credit = await this.wallet.grantAutomatic(tx, referrer.id, settings.referrerSignupBonusCoins, 'GAME_REWARD', {
          memo: `Referral bonus for inviting friend`,
          refType: 'User',
          refId: userId,
          idempotencyKey: `ref-signup-referrer:${referrer.id}:${userId}`,
        });

        if (credit && !credit.replayed) await this.notifications.event(
          'COINS_CREDITED',
          referrer.id,
          {
            coins: settings.referrerSignupBonusCoins,
            reason: {
              en: `A friend joined with your referral code!`,
              hi: `एक मित्र आपके रेफ़रल कोड से जुड़ा!`,
            },
          },
          { link: '/wallet/referral', tx },
        );
      }
      return creditedCoins;
    });

    return {
      ok: true,
      referrerName: referrer.displayName,
      bonusCoins,
    };
  }

  /** Admin stats overview */
  async adminStats() {
    const [totalReferrals, totalCommissions, commissionSum, topReferrers] = await Promise.all([
      this.prisma.user.count({ where: { referredById: { not: null } } }),
      this.prisma.referralCommission.count(),
      this.prisma.referralCommission.aggregate({
        _sum: { amountPaise: true, coinsAwarded: true },
      }),
      this.prisma.referralCommission.groupBy({
        by: ['userId'],
        _sum: { coinsAwarded: true, amountPaise: true },
        _count: true,
        orderBy: { _sum: { coinsAwarded: 'desc' } },
        take: 10,
      }),
    ]);

    const userIds = topReferrers.map((r) => r.userId);
    const users = await this.prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, displayName: true, email: true },
    });
    const userMap = new Map(users.map((u) => [u.id, u]));

    return {
      totalReferralUsers: totalReferrals,
      totalCommissionsPaid: totalCommissions,
      totalCoinsPaid: commissionSum._sum.coinsAwarded ?? 0,
      totalPaisePaid: commissionSum._sum.amountPaise ?? 0,
      topReferrers: topReferrers.map((r) => ({
        userId: r.userId,
        name: userMap.get(r.userId)?.displayName ?? 'Unknown',
        email: userMap.get(r.userId)?.email ?? null,
        totalCoins: r._sum.coinsAwarded ?? 0,
        totalPaise: r._sum.amountPaise ?? 0,
        commissionsCount: r._count,
      })),
    };
  }
}

