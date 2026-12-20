import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { MissionDto } from '@testwise/shared';
import { AppConfigService } from '../app-config/app-config.service';
import { PrismaService } from '../common/prisma.service';
import { isMyDuelAnswer } from '../notebook/notebook-sync.helper';
import { GameCoinsService } from './game-coins.service';
import { NotificationsService } from '../notifications/notifications.service';

type Tx = Prisma.TransactionClient | PrismaService;

export interface DailyGoalSourcesConfig {
  tests?: boolean;
  practice?: boolean;
  duels?: boolean;
}

/** Start of the current day in India Standard Time, as a UTC Date. */
export function istDayStart(now = new Date()): Date {
  const ist = new Date(now.getTime() + 330 * 60_000);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - 330 * 60_000);
}

export const istDateKey = (now = new Date()) => new Date(istDayStart(now).getTime() + 330 * 60_000).toISOString().slice(0, 10);

/**
 * Idempotently advances User.lastActiveOn (IST calendar date) and increments streakDays
 * only when the student has not yet completed a streak-worthy action today.
 */
export async function touchStudyStreak(
  db: Tx,
  userId: string,
  now = new Date(),
): Promise<{ lastActiveOn: Date; streakDays: number; updated: boolean } | null> {
  if (!db.user) return null;
  const readUser = async () => {
    if (typeof db.user.findUnique === 'function') {
      return db.user.findUnique({ where: { id: userId }, select: { lastActiveOn: true, streakDays: true } });
    }
    if (typeof db.user.findUniqueOrThrow === 'function') {
      return db.user.findUniqueOrThrow({ where: { id: userId }, select: { lastActiveOn: true, streakDays: true } });
    }
    return null;
  };

  const user = await readUser().catch(() => null);
  if (!user) return null;

  const today = new Date(`${istDateKey(now)}T00:00:00.000Z`);
  const yesterday = new Date(today.getTime() - 86_400_000);
  const last = user.lastActiveOn ? new Date(user.lastActiveOn) : null;
  if (last && last.getTime() === today.getTime()) {
    return { lastActiveOn: today, streakDays: user.streakDays, updated: false };
  }

  const nextStreak = last && last.getTime() === yesterday.getTime() ? user.streakDays + 1 : 1;

  if (typeof db.user.updateMany === 'function') {
    const claimed = await db.user.updateMany({
      where: {
        id: userId,
        lastActiveOn: last ? user.lastActiveOn : null,
      },
      data: { lastActiveOn: today, streakDays: nextStreak },
    });
    if (claimed.count > 0) {
      return { lastActiveOn: today, streakDays: nextStreak, updated: true };
    }
    const fresh = await readUser().catch(() => null);
    return fresh
      ? { lastActiveOn: fresh.lastActiveOn ?? today, streakDays: fresh.streakDays, updated: false }
      : { lastActiveOn: today, streakDays: nextStreak, updated: false };
  }

  if (typeof db.user.update === 'function') {
    await db.user.update({
      where: { id: userId },
      data: { lastActiveOn: today, streakDays: nextStreak },
    });
    return { lastActiveOn: today, streakDays: nextStreak, updated: true };
  }

  return null;
}

/** Counts valid (or only correct) DuelAnswer rows owned by `userId` in finished duels since `since`. */
async function countUserDuelAnswersToday(
  prisma: Tx,
  userId: string,
  since: Date,
  opts?: { onlyCorrect?: boolean },
): Promise<number> {
  if (typeof prisma.duelAnswer?.findMany !== 'function') return 0;
  const onlyCorrect = Boolean(opts?.onlyCorrect);
  const rows = await prisma.duelAnswer
    .findMany({
      where: {
        duel: { status: 'FINISHED' },
        createdAt: { gte: since },
        ...(onlyCorrect
          ? { isCorrect: true }
          : { OR: [{ selectedLabels: { isEmpty: false } }, { numericValue: { not: null } }] }),
        AND: [
          {
            OR: [
              { userId },
              { playerKey: userId },
              {
                userId: null,
                duel: {
                  OR: [{ playerAId: userId }, { playerBId: userId }],
                },
              },
            ],
          },
        ],
      },
      select: {
        side: true,
        userId: true,
        playerKey: true,
        selectedLabels: true,
        numericValue: true,
        isCorrect: true,
        duel: { select: { teamSize: true, playerAId: true, playerBId: true } },
      },
    })
    .catch(() => []);

  let count = 0;
  for (const row of rows) {
    const owned = row.duel
      ? isMyDuelAnswer(row, userId)
      : row.userId === userId || row.playerKey === userId;
    if (!owned) continue;
    if (onlyCorrect) {
      if (row.isCorrect === true) count += 1;
      continue;
    }
    const hasPayloadFields = row.selectedLabels !== undefined || row.numericValue !== undefined;
    const isValid =
      !hasPayloadFields ||
      (Array.isArray(row.selectedLabels) && row.selectedLabels.length > 0) ||
      row.numericValue != null;
    if (isValid) count += 1;
  }
  return count;
}

/**
 * Unified count of valid questions answered today (IST) across Tests, Practice, and Duels,
 * honoring Admin's `gamification.progression.dailyGoalSources` toggles.
 */
export async function countAnsweredToday(
  prisma: Tx,
  userId: string,
  sourcesCfg?: DailyGoalSourcesConfig | null,
  now = new Date(),
): Promise<number> {
  const since = istDayStart(now);
  const includeTests = sourcesCfg?.tests !== false;
  const includePractice = sourcesCfg?.practice !== false;
  const includeDuels = sourcesCfg?.duels !== false;

  const [testCount, practiceCount, duelCount] = await Promise.all([
    includeTests && typeof prisma.attemptAnswer?.count === 'function'
      ? prisma.attemptAnswer
          .count({
            where: {
              attempt: {
                userId,
                status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] },
                submittedAt: { gte: since },
              },
              OR: [{ selectedLabels: { isEmpty: false } }, { numericValue: { not: null } }],
            },
          })
          .catch(() => 0)
      : Promise.resolve(0),
    includePractice && typeof prisma.practiceAnswer?.count === 'function'
      ? prisma.practiceAnswer
          .count({
            where: { userId, skipped: false, answeredAt: { gte: since } },
          })
          .catch(() => 0)
      : Promise.resolve(0),
    includeDuels ? countUserDuelAnswersToday(prisma, userId, since, { onlyCorrect: false }) : Promise.resolve(0),
  ]);

  return (testCount ?? 0) + (practiceCount ?? 0) + (duelCount ?? 0);
}

@Injectable()
export class XpService {
  constructor(private readonly prisma: PrismaService) {}

  /** Award XP once per (user, reason, refId). Returns the amount actually awarded (0 if already given). */
  async award(userId: string, amount: number, reason: string, refId: string, tx?: Tx): Promise<number> {
    if (amount <= 0) return 0;
    if (!tx) return this.prisma.$transaction((db) => this.award(userId, amount, reason, refId, db));
    // ON CONFLICT DO NOTHING: a unique violation would abort the surrounding Postgres transaction (a re-submitted
    // attempt would fail every later statement), so duplicates are skipped by the database instead of caught.
    const created = await tx.xpEvent.createMany({ data: [{ userId, amount, reason, refId }], skipDuplicates: true });
    if (!created.count) return 0;
    await tx.user.update({ where: { id: userId }, data: { xp: { increment: amount } } });
    return amount;
  }
}

@Injectable()
export class MissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly xp: XpService,
    private readonly notifications: NotificationsService,
    private readonly game: GameCoinsService,
  ) {}

  /** Pure read-only daily mission progress; never awards XP, mints Coins, writes ledger entries, or sends notifications. */
  async readOnlyForUser(userId: string): Promise<MissionDto[]> {
    const [{ missions }, flags] = await Promise.all([this.config.get('gamification.missions'), this.config.get('features.flags')]);
    if (!flags.dailyMissions) return [];
    const active = missions.filter((m) => m.active);
    if (!active.length) return [];

    const now = new Date();
    const since = istDayStart(now);
    const day = istDateKey(now);
    const todayIst = new Date(`${day}T00:00:00.000Z`);

    const [
      tests,
      attemptCorrect,
      joined,
      practiceSessions,
      practiceCorrect,
      duelsCompleted,
      duelCorrect,
      userRow,
      loginXpRow,
    ] = await Promise.all([
      this.prisma.attempt.count({
        where: { userId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] }, submittedAt: { gte: since } },
      }),
      this.prisma.attempt.aggregate({
        where: { userId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] }, submittedAt: { gte: since } },
        _sum: { correctCount: true },
      }),
      this.prisma.registration.count({
        where: { userId, status: 'CONFIRMED', createdAt: { gte: since } },
      }),
      typeof this.prisma.practiceSession?.findMany === 'function'
        ? this.prisma.practiceSession
            .findMany({
              where: { userId, status: 'COMPLETED', completedAt: { gte: since } },
              select: { correctCount: true, wrongCount: true },
            })
            .catch(() => [])
        : Promise.resolve([]),
      typeof this.prisma.practiceAnswer?.count === 'function'
        ? this.prisma.practiceAnswer
            .count({ where: { userId, isCorrect: true, answeredAt: { gte: since } } })
            .catch(() => 0)
        : Promise.resolve(0),
      typeof this.prisma.duel?.count === 'function'
        ? this.prisma.duel
            .count({
              where: {
                status: 'FINISHED',
                finishedAt: { gte: since },
                OR: [
                  { playerAId: userId },
                  { playerBId: userId },
                  ...(this.prisma.duelParticipant ? [{ participants: { some: { userId } } }] : []),
                ],
              },
            })
            .catch(() => 0)
        : Promise.resolve(0),
      countUserDuelAnswersToday(this.prisma, userId, since, { onlyCorrect: true }),
      typeof this.prisma.user?.findUnique === 'function'
        ? this.prisma.user.findUnique({ where: { id: userId }, select: { lastActiveOn: true } }).catch(() => null)
        : Promise.resolve(null),
      typeof this.prisma.xpEvent?.findFirst === 'function'
        ? this.prisma.xpEvent.findFirst({ where: { userId, reason: 'login', refId: day }, select: { id: true } }).catch(() => null)
        : Promise.resolve(null),
    ]);

    const completedPracticeTests = practiceSessions.filter((s) => (s.correctCount ?? 0) + (s.wrongCount ?? 0) >= 3).length;
    const completedPracticeAll = practiceSessions.filter((s) => (s.correctCount ?? 0) + (s.wrongCount ?? 0) >= 1).length;
    const totalCorrect = (attemptCorrect._sum.correctCount ?? 0) + (practiceCorrect ?? 0) + (duelCorrect ?? 0);
    const hasLoginChecks =
      typeof this.prisma.user?.findUnique === 'function' ||
      typeof this.prisma.xpEvent?.findFirst === 'function';
    const dailyLoginDone =
      !hasLoginChecks ||
      Boolean(loginXpRow) ||
      Boolean(userRow?.lastActiveOn && new Date(userRow.lastActiveOn).getTime() === todayIst.getTime());

    return active.map((m) => {
      let progress: number;
      switch (m.type) {
        case 'COMPLETE_TESTS':
          progress = tests + completedPracticeTests;
          break;
        case 'COMPLETE_PRACTICE':
          progress = completedPracticeAll;
          break;
        case 'COMPLETE_DUELS':
          progress = duelsCompleted;
          break;
        case 'CORRECT_ANSWERS':
          progress = totalCorrect;
          break;
        case 'JOIN_TOURNAMENT':
          progress = joined;
          break;
        case 'DAILY_LOGIN':
          progress = dailyLoginDone ? 1 : 0;
          break;
        default:
          progress = 1;
          break;
      }
      const done = progress >= m.target;
      return {
        id: m.id,
        titleEn: m.titleEn,
        titleHi: m.titleHi,
        target: m.target,
        progress: Math.min(progress, m.target),
        xp: m.xp,
        done,
      };
    });
  }

  /** Today's mission progress; completes and rewards missions as a side effect (idempotent). */
  async forUser(userId: string): Promise<MissionDto[]> {
    const out = await this.readOnlyForUser(userId);
    if (!out.length) return [];
    const day = istDateKey();

    for (const m of out) {
      if (!m.done) continue;
      const awarded = await this.xp.award(userId, m.xp, `mission:${m.id}`, day);
      // Coin grants have their own idempotency key. Retry independently of XP so a
      // transient wallet failure does not permanently lose a completed reward.
      await this.game.missionCompleted(userId, m.id, day).catch(() => undefined);
      if (awarded > 0) {
        await this.notifications.event('MISSION_COMPLETED', userId, { mission: { en: m.titleEn, hi: m.titleHi }, xp: m.xp }, { link: '/home' }).catch(() => undefined);
      }
    }
    return out;
  }
}

/** Public display name honouring the privacy policy for minors. */
export function publicName(name: string, minor: boolean, hideMinorNames: boolean): string {
  const cleaned = (name ?? '').trim();
  if (!cleaned) return 'Student';
  if (!minor || !hideMinorNames) return cleaned;
  const [first, ...rest] = cleaned.split(/\s+/);
  const lastInitial = rest[rest.length - 1]?.[0]?.toUpperCase();
  if (lastInitial) return `${first} ${lastInitial}.`;
  return first.length > 2 ? `${first.slice(0, 2)}.` : `${first[0].toUpperCase()}.`;
}
