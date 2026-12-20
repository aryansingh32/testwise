import { CONFIG_REGISTRY } from '@testwise/shared';
import { HomeController } from '../cms/cms.controller';
import { NotificationScheduler } from '../notifications/scheduler.service';
import { PracticeService } from '../practice/practice.service';
import { ResultsService } from '../results/results.service';
import { TelemetryService } from '../telemetry/telemetry.service';
import {
  countAnsweredToday,
  istDateKey,
  MissionsService,
  touchStudyStreak,
} from './engagement.services';
import { GameCoinsService } from './game-coins.service';

describe('Unified Progression, Streaks, Daily Goal, Missions & Results RP', () => {
  describe('TelemetryService.aggregateUserTelemetry streak safety', () => {
    it('updates totalActiveMs only and never advances lastActiveOn on passive telemetry pings', async () => {
      const prisma: any = {
        petPreference: { findUnique: jest.fn().mockResolvedValue(null) },
        visitorSession: { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn().mockResolvedValue({}) },
        userTelemetryEvent: { updateMany: jest.fn().mockResolvedValue({ count: 0 }), createMany: jest.fn().mockResolvedValue({ count: 1 }) },
        user: { update: jest.fn().mockResolvedValue({}) },
        userRouteStat: { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn().mockResolvedValue({}) },
        userElementStat: { upsert: jest.fn().mockResolvedValue({}) },
        fraudAlert: { findFirst: jest.fn(), create: jest.fn() },
      };
      const svc = new TelemetryService(prisma, { incr: jest.fn().mockResolvedValue(1) } as any);

      await svc.ingestBatch({
        userId: 'u1',
        visitorId: 'v_abcdef12345',
        ip: '127.0.0.1',
        userAgent: 'TestAgent',
        events: [{ eventType: 'page_dwell', route: '/home', activeMs: 8_000 }],
      });

      expect(prisma.user.update).toHaveBeenCalledTimes(1);
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { totalActiveMs: { increment: BigInt(8_000) } },
      });
      expect(prisma.user.update.mock.calls[0][0].data.lastActiveOn).toBeUndefined();
    });
  });

  describe('touchStudyStreak', () => {
    it('increments from yesterday once and guards concurrent updates atomically via updateMany', async () => {
      const now = new Date('2026-12-19T12:00:00.000Z');
      const today = new Date(`${istDateKey(now)}T00:00:00.000Z`);
      const yesterday = new Date(today.getTime() - 86_400_000);

      let state = { lastActiveOn: yesterday as Date | null, streakDays: 4 };
      const db: any = {
        user: {
          findUnique: jest.fn(async () => ({ ...state })),
          updateMany: jest.fn(async ({ where, data }: any) => {
            const curMs = state.lastActiveOn ? state.lastActiveOn.getTime() : null;
            const wantMs = where.lastActiveOn ? new Date(where.lastActiveOn).getTime() : null;
            if (curMs !== wantMs) return { count: 0 };
            state = { lastActiveOn: data.lastActiveOn, streakDays: data.streakDays };
            return { count: 1 };
          }),
        },
      };

      const [r1, r2] = await Promise.all([
        touchStudyStreak(db, 'u1', now),
        touchStudyStreak(db, 'u1', now),
      ]);
      expect(r1?.streakDays).toBe(5);
      expect(r2?.streakDays).toBe(5);
      expect(state.streakDays).toBe(5);
      expect(state.lastActiveOn?.getTime()).toBe(today.getTime());

      // Repeat call on same IST day is a no-op
      const r3 = await touchStudyStreak(db, 'u1', now);
      expect(r3).toEqual({ lastActiveOn: today, streakDays: 5, updated: false });
      expect(db.user.updateMany).toHaveBeenCalledTimes(2);
    });
  });

  describe('countAnsweredToday', () => {
    it('sums AttemptAnswer + PracticeAnswer + DuelAnswer (including legacy 1v1 and team userId) and honors source toggles', async () => {
      const prisma: any = {
        attemptAnswer: { count: jest.fn().mockResolvedValue(4) },
        practiceAnswer: { count: jest.fn().mockResolvedValue(6) },
        duelAnswer: {
          findMany: jest.fn().mockResolvedValue([
            // Direct userId match on 2v2 team duel
            {
              userId: 'u1',
              playerKey: 'u1',
              side: 'A',
              selectedLabels: ['A'],
              numericValue: null,
              duel: { teamSize: 2, playerAId: 'cap-a', playerBId: 'cap-b' },
            },
            // Teammate on same side (excluded)
            {
              userId: 'u2',
              playerKey: 'u2',
              side: 'A',
              selectedLabels: ['B'],
              numericValue: null,
              duel: { teamSize: 2, playerAId: 'u1', playerBId: 'cap-b' },
            },
            // Legacy 1v1 row with userId=null where u1 is playerB
            {
              userId: null,
              playerKey: '',
              side: 'B',
              selectedLabels: [],
              numericValue: 42,
              duel: { teamSize: 1, playerAId: 'cap-a', playerBId: 'u1' },
            },
            // Empty skipped duel answer (excluded)
            {
              userId: 'u1',
              playerKey: 'u1',
              side: 'A',
              selectedLabels: [],
              numericValue: null,
              duel: { teamSize: 1, playerAId: 'u1', playerBId: 'cap-b' },
            },
          ]),
        },
      };

      expect(await countAnsweredToday(prisma, 'u1')).toBe(12); // 4 + 6 + 2
      expect(await countAnsweredToday(prisma, 'u1', { tests: true, practice: false, duels: false })).toBe(4);
      expect(await countAnsweredToday(prisma, 'u1', { tests: false, practice: true, duels: true })).toBe(8);
    });
  });

  describe('MissionsService across tests, practice, duels, joins, and daily login', () => {
    it('aggregates Practice + Duel answers and sessions, uses registration createdAt, and verifies real DAILY_LOGIN', async () => {
      const missions = [
        { id: 'm-login', type: 'DAILY_LOGIN', target: 1, xp: 5, active: true, titleEn: 'Login', titleHi: 'लॉगिन' },
        { id: 'm-tests', type: 'COMPLETE_TESTS', target: 2, xp: 20, active: true, titleEn: 'Tests', titleHi: 'टेस्ट' },
        { id: 'm-prac', type: 'COMPLETE_PRACTICE', target: 1, xp: 10, active: true, titleEn: 'Practice', titleHi: 'अभ्यास' },
        { id: 'm-duels', type: 'COMPLETE_DUELS', target: 1, xp: 15, active: true, titleEn: 'Duel', titleHi: 'ड्यूल' },
        { id: 'm-correct', type: 'CORRECT_ANSWERS', target: 10, xp: 30, active: true, titleEn: 'Correct', titleHi: 'सही' },
        { id: 'm-join', type: 'JOIN_TOURNAMENT', target: 1, xp: 20, active: true, titleEn: 'Join', titleHi: 'जुड़ें' },
      ];
      const todayIst = new Date(`${istDateKey()}T00:00:00.000Z`);
      const prisma: any = {
        attempt: {
          count: jest.fn().mockResolvedValue(1),
          aggregate: jest.fn().mockResolvedValue({ _sum: { correctCount: 4 } }),
        },
        registration: { count: jest.fn().mockResolvedValue(1) },
        practiceSession: {
          findMany: jest.fn().mockResolvedValue([
            { correctCount: 3, wrongCount: 1 }, // >=3 graded Qs -> counts for COMPLETE_TESTS & COMPLETE_PRACTICE
            { correctCount: 1, wrongCount: 0 }, // 1 graded Q -> counts for COMPLETE_PRACTICE only
          ]),
        },
        practiceAnswer: { count: jest.fn().mockResolvedValue(4) },
        duel: { count: jest.fn().mockResolvedValue(1) },
        duelParticipant: {},
        duelAnswer: {
          findMany: jest.fn().mockResolvedValue([
            { userId: 'u1', playerKey: 'u1', side: 'A', isCorrect: true, duel: { teamSize: 1, playerAId: 'u1', playerBId: 'u2' } },
            { userId: 'u1', playerKey: 'u1', side: 'A', isCorrect: true, duel: { teamSize: 1, playerAId: 'u1', playerBId: 'u2' } },
          ]),
        },
        user: { findUnique: jest.fn().mockResolvedValue({ lastActiveOn: todayIst }) },
        xpEvent: { findFirst: jest.fn().mockResolvedValue(null) },
      };
      const config = {
        get: jest.fn(async (key: string) =>
          key === 'features.flags' ? { dailyMissions: true } : { missions },
        ),
      };
      const svc = new MissionsService(prisma, config as any, {} as any, {} as any, {} as any);
      const out = await svc.readOnlyForUser('u1');

      expect(out.find((m) => m.id === 'm-login')).toMatchObject({ progress: 1, done: true });
      expect(out.find((m) => m.id === 'm-tests')).toMatchObject({ progress: 2, done: true }); // 1 attempt + 1 practice (>=3 Qs)
      expect(out.find((m) => m.id === 'm-prac')).toMatchObject({ progress: 1, done: true });
      expect(out.find((m) => m.id === 'm-duels')).toMatchObject({ progress: 1, done: true });
      expect(out.find((m) => m.id === 'm-correct')).toMatchObject({ progress: 10, done: true }); // 4 + 4 + 2
      expect(out.find((m) => m.id === 'm-join')).toMatchObject({ progress: 1, done: true });

      expect(prisma.registration.count).toHaveBeenCalledWith({
        where: expect.objectContaining({
          userId: 'u1',
          status: 'CONFIRMED',
          createdAt: expect.objectContaining({ gte: expect.any(Date) }),
        }),
      });

      // Inactive user without login XP or today lastActiveOn gets 0 on DAILY_LOGIN
      prisma.user.findUnique.mockResolvedValue({ lastActiveOn: new Date(todayIst.getTime() - 86_400_000) });
      const outInactive = await svc.readOnlyForUser('u1');
      expect(outInactive.find((m) => m.id === 'm-login')).toMatchObject({ progress: 0, done: false });
    });
  });

  describe('GameCoinsService.sync multi-level jumps', () => {
    it('pays all unclaimed reached levels (2..level) up to dailyEarnCap while skipping already-paid levels', async () => {
      const grantedKeys: string[] = [];
      let earnedToday = 0;
      const tx: any = {
        $queryRaw: jest.fn().mockResolvedValue([{ id: 'u1' }]),
        walletTxn: {
          findUnique: jest.fn(async ({ where }: any) =>
            grantedKeys.includes(where.idempotencyKey) ? { id: 'seen' } : null,
          ),
          aggregate: jest.fn(async () => ({ _sum: { earnedDelta: earnedToday } })),
        },
      };
      const prisma: any = {
        user: {
          findUniqueOrThrow: jest.fn().mockResolvedValue({
            xp: 1100, // levelForXp(1100, 100): lvl 4 = 600, lvl 5 = 1000, lvl 6 = 1500 => level 5!
            streakDays: 0,
            lastActiveOn: null,
          }),
        },
        walletTxn: {
          findMany: jest.fn().mockResolvedValue([{ idempotencyKey: 'game:level:u1:2' }]),
          aggregate: jest.fn(async () => ({ _sum: { earnedDelta: earnedToday } })),
        },
        $transaction: jest.fn(async (fn: (client: any) => Promise<unknown>) => fn(tx)),
      };
      const config = {
        get: jest.fn(async () => ({
          enabled: true,
          xpPerLevel: 100,
          levelUpCoinsBase: 10,
          levelUpCoinsMax: 50,
          streakMilestones: [],
          dailyEarnCap: 200,
        })),
      };
      const wallet = {
        settings: jest.fn().mockResolvedValue({ enabled: true, automaticCoinGrantsEnabled: true }),
        grantAutomatic: jest.fn(async (_tx: any, _uid: string, amount: number, _type: string, opts: { idempotencyKey: string }) => {
          earnedToday += amount;
          grantedKeys.push(opts.idempotencyKey);
          return { id: opts.idempotencyKey };
        }),
      };
      const svc = new GameCoinsService(prisma, config as any, wallet as any, { event: jest.fn().mockResolvedValue(undefined) } as any);
      await svc.sync('u1');

      // Level 2 was already claimed; levels 3 (30), 4 (40), and 5 (50) must all be granted
      expect(grantedKeys).toEqual(['game:level:u1:3', 'game:level:u1:4', 'game:level:u1:5']);
      expect(earnedToday).toBe(120);
    });
  });

  describe('NotificationScheduler.streaks IST midnight cutoff', () => {
    it('compares lastActiveOn against IST today midnight even during 00:00–05:30 IST (previous UTC day)', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-19T20:00:00.000Z') }); // 2026-12-20 01:30 IST!
      try {
        const prisma: any = {
          reminderLog: { create: jest.fn().mockResolvedValue({}) },
          user: { findMany: jest.fn().mockResolvedValue([]) },
        };
        const sched = new NotificationScheduler(
          prisma,
          {} as any,
          { eventToUsers: jest.fn() } as any,
          {} as any,
          {} as any,
        );
        await (sched as any).streaks(1);
        const queryArg = prisma.user.findMany.mock.calls[0][0];
        expect(queryArg.where.lastActiveOn.lt.toISOString()).toBe('2026-12-20T00:00:00.000Z');
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('PracticeService completed session xpEarned + answeredToday', () => {
    it('returns xpEarned and unified answeredToday from getSession() and idempotent completeSession()', async () => {
      const completedRow = {
        id: 'ps-done',
        userId: 'u1',
        mode: 'PRACTICE',
        status: 'COMPLETED' as const,
        titleEn: 'Algebra Drill',
        titleHi: null,
        examId: 'ex-1',
        subjectId: 'sub-1',
        chapterId: null,
        topicId: null,
        subtopicId: null,
        difficulty: null,
        questionIds: [],
        timeLimitSec: null,
        totalQuestions: 5,
        answeredCount: 5,
        correctCount: 4,
        wrongCount: 1,
        skippedCount: 0,
        score: 15,
        maxScore: 20,
        startedAt: new Date(),
        completedAt: new Date(),
        answers: [],
      };
      const prisma: any = {
        practiceSession: { findUnique: jest.fn().mockResolvedValue(completedRow) },
        xpEvent: { aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 18 } }) },
        attemptAnswer: { count: jest.fn().mockResolvedValue(3) },
        practiceAnswer: { count: jest.fn().mockResolvedValue(5) },
        duelAnswer: { findMany: jest.fn().mockResolvedValue([]) },
        user: { findUniqueOrThrow: jest.fn().mockResolvedValue({ dailyGoalQuestions: 25, streakDays: 3 }) },
      };
      const config = {
        get: jest.fn(async (key: string) =>
          key === 'gamification.progression' ? CONFIG_REGISTRY['gamification.progression'].default : {},
        ),
      };
      const svc = new PracticeService(prisma, config as any, {} as any, {} as any, {} as any);

      const sess = await svc.getSession('ps-done', 'u1');
      expect(sess.xpEarned).toBe(18);
      expect(sess.answeredToday).toBe(8);

      const completed = await svc.completeSession('ps-done', 'u1');
      expect(completed.xpEarned).toBe(18);
      expect(completed.answeredToday).toBe(8);
    });
  });

  describe('HomeController progression & ResultsService Tournament RP', () => {
    it('enriches HomeDto with progression.level, progression.rankSummary, and unified answeredToday', async () => {
      const empty = async () => [];
      const prisma: any = {
        banner: { findMany: empty },
        homeSection: { findMany: empty },
        exam: { findMany: empty },
        userExam: { findMany: empty },
        attempt: { findMany: empty, count: jest.fn().mockResolvedValue(2) },
        enrollment: { findMany: empty },
        attemptAnswer: { count: jest.fn().mockResolvedValue(5) },
        practiceAnswer: { count: jest.fn().mockResolvedValue(4) },
        duelAnswer: { findMany: jest.fn().mockResolvedValue([]) },
        competeSeason: { findFirst: jest.fn().mockResolvedValue({ nameEn: 'Season 1' }) },
        user: {
          findUniqueOrThrow: jest.fn().mockResolvedValue({
            xp: 350,
            duelRating: 1480,
            duelWins: 5,
            duelLosses: 2,
            duelDraws: 0,
          }),
          count: jest.fn().mockResolvedValue(3),
        },
      };
      const config = {
        get: jest.fn(async (key: string) => {
          if (key === 'features.flags') return { tournaments: false, duels: false, store: false, leaderboards: false, dailyMissions: true };
          if (key === 'gamification.coins') return { ...CONFIG_REGISTRY['gamification.coins'].default, xpPerLevel: 100 };
          if (key === 'gamification.progression') return CONFIG_REGISTRY['gamification.progression'].default;
          if (key === 'duels.settings') return CONFIG_REGISTRY['duels.settings'].default;
          if (key === 'compete.formats') return CONFIG_REGISTRY['compete.formats'].default;
          return {};
        }),
      };
      const home = new HomeController(
        prisma,
        null as any,
        config as any,
        { forUser: empty } as any,
        { unreadCount: jest.fn().mockResolvedValue(0) } as any,
        null as any,
      );
      const res = await home.home({ id: 'u1', dailyGoalQuestions: 20 } as any);
      expect(res.learning?.answeredToday).toBe(9);
      expect(res.progression?.level.level).toBe(3);
      expect(res.progression?.level.titleEn).toBe('Learner');
      expect(res.progression?.rankSummary).toMatchObject({
        rating: 1480,
        majorName: 'Gold',
        overallRank: 4,
        isProvisional: false,
        seasonTitleEn: 'Season 1',
        matchesPlayed: 7,
      });
    });

    it('awards Tournament RP idempotently in ResultsService.finalize and avoids duplicates on reopen', async () => {
      const audits: Array<{ action: string }> = [];
      const rpClaims = new Set<string>();
      const historyCreates: any[] = [];
      let userRating = 1200;
      let seasonRating = 1200;

      const entries = [
        { id: 're1', userId: 'u1', rank: 1, disqualified: false, rewardStatus: 'NONE' },
        { id: 're2', userId: 'u2', rank: 15, disqualified: false, rewardStatus: 'NONE' },
        { id: 're3', userId: 'u3', rank: null, disqualified: true, rewardStatus: 'NONE' },
      ];
      let tournamentStatus = 'IN_REVIEW';
      let versionStatus = 'PROVISIONAL';

      const tx: any = {
        $queryRaw: jest.fn(),
        tournament: {
          updateMany: jest.fn(async () => {
            tournamentStatus = 'FINAL';
            return { count: 1 };
          }),
        },
        resultVersion: {
          updateMany: jest.fn(async () => {
            versionStatus = 'FINAL';
            return { count: 1 };
          }),
        },
        auditEvent: {
          findFirst: jest.fn(async ({ where }: any) =>
            audits.find((a) => a.action === where.action) ?? null,
          ),
        },
        competeSeason: { findFirst: jest.fn().mockResolvedValue({ id: 'season-1' }) },
        user: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'u1', duelRating: 1200, highestDuelRating: 1200 },
            { id: 'u2', duelRating: 1200, highestDuelRating: 1200 },
          ]),
          update: jest.fn(async ({ where, data }: any) => {
            if (where.id === 'u1') userRating = data.duelRating;
          }),
        },
        seasonStanding: {
          upsert: jest.fn(async ({ create }: any) => ({ id: `ss-${create.userId}`, rating: seasonRating, peakRating: seasonRating })),
          update: jest.fn(async ({ where, data }: any) => {
            if (where.id === 'ss-u1') seasonRating = data.rating;
          }),
        },
        reminderLog: {
          createMany: jest.fn(async ({ data }: any) => {
            const key = data[0].key;
            if (rpClaims.has(key)) return { count: 0 };
            rpClaims.add(key);
            return { count: 1 };
          }),
        },
        ratingHistory: {
          createMany: jest.fn(async ({ data }: any) => {
            historyCreates.push(...data);
            return { count: data.length };
          }),
        },
      };
      const prisma: any = {
        tournament: {
          findUnique: jest.fn(async () => ({
            id: 't1',
            slug: 'war-1',
            titleEn: 'War 1',
            titleHi: null,
            status: tournamentStatus,
            refundOnTie: false,
            entryMode: 'FREE',
            subjectId: 'sub-1',
            seasonId: 'season-1',
          })),
        },
        resultVersion: {
          findFirst: jest.fn(async () => ({ id: 'v1', version: 1, status: versionStatus, entries })),
        },
        $transaction: jest.fn(async (fn: (client: any) => Promise<unknown>) => fn(tx)),
      };
      const config = {
        get: jest.fn(async (key: string) => {
          if (key === 'gamification.xp') return { top10TournamentBonus: 100 };
          if (key === 'gamification.progression') {
            return { ...CONFIG_REGISTRY['gamification.progression'].default, tournamentRpEnabled: true, tournamentRpParticipation: 8, tournamentRpTop10Bonus: 35 };
          }
          if (key === 'duels.settings') return CONFIG_REGISTRY['duels.settings'].default;
          return {};
        }),
      };
      const audit = {
        log: jest.fn(async (_actor: any, entry: any) => {
          audits.push({ action: entry.action });
        }),
      };
      const svc = new ResultsService(
        prisma,
        config as any,
        audit as any,
        { eventToTournament: jest.fn().mockResolvedValue(undefined) } as any,
        { award: jest.fn().mockResolvedValue(100) } as any,
        {} as any,
        {} as any,
      );

      await svc.finalize('t1', { type: 'ADMIN', id: 'admin-1' });
      expect(userRating).toBe(1243); // 1200 + 8 + 35
      expect(seasonRating).toBe(1243);
      expect(historyCreates).toHaveLength(2); // u1 (+43) and u2 (+8), NOT disqualified u3
      expect(historyCreates[0]).toMatchObject({ userId: 'u1', delta: 43, reason: 'TOURNAMENT_FINAL' });
      expect(historyCreates[1]).toMatchObject({ userId: 'u2', delta: 8, reason: 'TOURNAMENT_FINAL' });

      // Simulate reopen + second finalize: must NOT duplicate RP awards
      tournamentStatus = 'IN_REVIEW';
      versionStatus = 'PROVISIONAL';
      await svc.finalize('t1', { type: 'ADMIN', id: 'admin-1' });
      expect(userRating).toBe(1243);
      expect(historyCreates).toHaveLength(2);
    });
  });
});
