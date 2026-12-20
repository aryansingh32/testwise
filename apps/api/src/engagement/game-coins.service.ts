import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { computeLevelProgress, type CoinRewardsDto } from '@testwise/shared';
import { AppConfigService } from '../app-config/app-config.service';
import { PrismaService } from '../common/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { WalletService } from '../wallet/wallet.service';
import { istDateKey, istDayStart } from './engagement.services';

/**
 * Coin rewards for learning and playing (daily check-in, streak milestones, level-ups, missions). Every amount is
 * decided here from server data; the app can only ask to claim. Each grant has a unique ledger key, so repeating a
 * request, retrying after a crash or two phones claiming at once pays exactly once, and a daily cap bounds farming.
 */
@Injectable()
export class GameCoinsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly wallet: WalletService,
    private readonly notifications: NotificationsService,
  ) {}

  private async earnedToday(userId: string, db: Prisma.TransactionClient = this.prisma) {
    const rows = await db.walletTxn.aggregate({ where: { userId, type: 'GAME_REWARD', createdAt: { gte: istDayStart() } }, _sum: { earnedDelta: true } });
    return rows._sum.earnedDelta ?? 0;
  }

  /** Grant up to `coins`, limited by the daily cap. Returns the coins actually granted (0 if capped or already given). */
  private async grant(userId: string, coins: number, key: string, memo: { en: string; hi: string }, cap: number): Promise<number> {
    if (coins <= 0) return 0;
    let amount = 0;
    let txn;
    try {
      txn = await this.prisma.$transaction(async (tx) => {
        // Serialize rewards per student before reading the daily total. Different
        // idempotency keys must share the same cap, including concurrent devices.
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
        const seen = await tx.walletTxn.findUnique({ where: { idempotencyKey: key }, select: { id: true } });
        if (seen) return null;
        const room = Math.max(0, cap - (await this.earnedToday(userId, tx)));
        amount = Math.min(coins, room);
        if (amount <= 0) return null;
        return this.wallet.grantAutomatic(tx, userId, amount, 'GAME_REWARD', { memo: memo.en, refType: 'GameReward', refId: key, idempotencyKey: key });
      });
    } catch (e) {
      // Two devices claiming at once: the loser hits the unique ledger key and the whole grant rolls back.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return 0;
      throw e;
    }
    if (!txn || ('replayed' in txn && txn.replayed)) return 0;
    await this.notifications.event('COINS_CREDITED', userId, { coins: amount, reason: memo }, { link: '/wallet' }).catch(() => undefined);
    return amount;
  }

  private async enabled() {
    const [c, ws] = await Promise.all([this.config.get('gamification.coins'), this.wallet.settings()]);
    return { c, on: c.enabled && ws.enabled && ws.automaticCoinGrantsEnabled };
  }

  /** Level-ups and streak milestones the student has reached, checking claimed keys once before granting unclaimed tiers. */
  async sync(userId: string) {
    const { c, on } = await this.enabled();
    if (!on || c.dailyEarnCap <= 0) return;
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { xp: true, streakDays: true, lastActiveOn: true } });
    const { level } = computeLevelProgress(u.xp, c.xpPerLevel);
    let remainingCap = Math.max(0, c.dailyEarnCap - (await this.earnedToday(userId)));

    if (level >= 2 && c.levelUpCoinsBase > 0 && c.levelUpCoinsMax > 0 && remainingCap > 0) {
      const prefix = `game:level:${userId}:`;
      const existing =
        typeof this.prisma.walletTxn?.findMany === 'function'
          ? await this.prisma.walletTxn.findMany({
              where: { userId, idempotencyKey: { startsWith: prefix } },
              select: { idempotencyKey: true },
            })
          : [];
      const claimedKeys = new Set(existing.map((r) => r.idempotencyKey).filter((k): k is string => Boolean(k)));

      for (let lvl = 2; lvl <= level && remainingCap > 0; lvl++) {
        const key = `${prefix}${lvl}`;
        if (claimedKeys.has(key)) continue;
        const reward = Math.min(c.levelUpCoinsBase * lvl, c.levelUpCoinsMax);
        if (reward <= 0) continue;
        const granted = await this.grant(userId, reward, key, { en: `Level ${lvl} reached!`, hi: `लेवल ${lvl} पर पहुँचे!` }, c.dailyEarnCap);
        if (granted > 0) {
          remainingCap = Math.max(0, remainingCap - granted);
        } else {
          remainingCap = Math.max(0, c.dailyEarnCap - (await this.earnedToday(userId)));
        }
      }
    }

    if (u.streakDays > 0 && u.lastActiveOn && remainingCap > 0) {
      const lastMidnight = new Date(`${new Date(u.lastActiveOn).toISOString().slice(0, 10)}T00:00:00.000Z`);
      const runStart = new Date(lastMidnight.getTime() - (u.streakDays - 1) * 86_400_000).toISOString().slice(0, 10);
      const streakPrefix = `game:streak:${userId}:${runStart}:`;
      const existingStreak =
        typeof this.prisma.walletTxn?.findMany === 'function'
          ? await this.prisma.walletTxn.findMany({
              where: { userId, idempotencyKey: { startsWith: streakPrefix } },
              select: { idempotencyKey: true },
            })
          : [];
      const claimedStreakKeys = new Set(existingStreak.map((r) => r.idempotencyKey).filter((k): k is string => Boolean(k)));

      for (const m of [...c.streakMilestones].filter((x) => u.streakDays >= x.days).sort((a, b) => a.days - b.days)) {
        if (remainingCap <= 0) break;
        const key = `${streakPrefix}${m.days}`;
        if (claimedStreakKeys.has(key)) continue;
        const granted = await this.grant(userId, m.coins, key, { en: `${m.days}-day streak!`, hi: `${m.days} दिन की स्ट्रीक!` }, c.dailyEarnCap);
        remainingCap = Math.max(0, remainingCap - granted);
      }
    }
  }

  async missionCompleted(userId: string, missionId: string, day: string) {
    const { c, on } = await this.enabled();
    if (!on) return 0;
    return this.grant(userId, c.missionCoins, `game:mission:${userId}:${missionId}:${day}`, { en: 'Mission complete!', hi: 'मिशन पूरा!' }, c.dailyEarnCap);
  }

  async rewards(userId: string): Promise<CoinRewardsDto> {
    const { c, on } = await this.enabled();
    await this.sync(userId);
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { xp: true, streakDays: true } });
    const day = istDateKey();
    const claimed = !!(await this.prisma.walletTxn.findUnique({ where: { idempotencyKey: `game:daily:${userId}:${day}` }, select: { id: true } }));
    const streak = Math.max(1, u.streakDays);
    const cycleDay = ((streak - 1) % 7) + 1;
    const lv = computeLevelProgress(u.xp, c.xpPerLevel);
    return {
      enabled: on,
      daily: { cycleDay, rewards: c.dailyRewards, claimable: on && !claimed && c.dailyEarnCap > 0 && c.dailyRewards[cycleDay - 1] > 0, claimedToday: claimed, streak: u.streakDays, todayCoins: c.dailyRewards[cycleDay - 1] },
      level: { level: lv.level, xp: u.xp, xpIntoLevel: lv.xpIntoLevel, xpForNext: lv.xpForNext, progressPct: lv.progressPct },
      milestones: c.streakMilestones.map((m) => ({ days: m.days, coins: m.coins, reached: u.streakDays >= m.days })),
      earnedTodayCoins: await this.earnedToday(userId),
      dailyEarnCap: c.dailyEarnCap,
    };
  }

  /** Claim today's check-in. The amount is read from the config and the student's streak on the server. */
  async claimDaily(userId: string): Promise<CoinRewardsDto & { granted: number }> {
    const { c, on } = await this.enabled();
    if (!on) throw new ForbiddenException('Coin rewards are not available yet');
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { streakDays: true, status: true } });
    if (u.status !== 'ACTIVE') throw new ForbiddenException('Your account cannot claim rewards');
    const day = istDateKey();
    const cycleDay = ((Math.max(1, u.streakDays) - 1) % 7) + 1;
    const granted = await this.grant(userId, c.dailyRewards[cycleDay - 1], `game:daily:${userId}:${day}`, { en: `Day ${cycleDay} check-in`, hi: `दिन ${cycleDay} चेक-इन` }, c.dailyEarnCap);
    const done = await this.prisma.walletTxn.findUnique({ where: { idempotencyKey: `game:daily:${userId}:${day}` }, select: { id: true } });
    if (!granted && !done) throw new ConflictException('You have reached today’s coin limit. Come back tomorrow.');
    return { ...(await this.rewards(userId)), granted };
  }
}
