import { CONFIG_REGISTRY } from '@testwise/shared';
import type { Duel } from '@prisma/client';
import { CompeteAdminService } from './compete-admin.service';
import { CompeteService, lastWeeklyResetAt, nextWeeklyResetIso } from './compete.service';
import { applyDemotionProtection } from './duel-logic';
import { DuelsService } from './duels.service';

describe('Duels Progression, Demotion Shield, Daily Challenge, Leaderboards & Season Finalize', () => {
  describe('applyDemotionProtection', () => {
    const tiers = [
      { name: 'Bronze', nameHi: 'ब्रॉन्ज़', minRating: 0, color: '#B45309' },
      { name: 'Silver', nameHi: 'सिल्वर', minRating: 1250, color: '#94A3B8' },
      { name: 'Gold', nameHi: 'गोल्ड', minRating: 1400, color: '#F59E0B' },
    ];

    it('clamps rating at tier floor on first floor-crossing loss and allows demotion on subsequent loss', () => {
      const firstDrop = applyDemotionProtection({
        ratingBefore: 1406,
        rawRatingAfter: 1390,
        tiers,
        demotionProtectionMatches: 1,
        recentHistory: [{ ratingBefore: 1390, ratingAfter: 1406, delta: 16, reason: 'DUEL' }],
      });
      expect(firstDrop).toEqual({ ratingAfter: 1400, demotionProtected: true });

      const secondDrop = applyDemotionProtection({
        ratingBefore: 1400,
        rawRatingAfter: 1384,
        tiers,
        demotionProtectionMatches: 1,
        recentHistory: [
          { ratingBefore: 1406, ratingAfter: 1400, delta: -6, reason: 'DUEL_DEMOTION_SHIELD' },
          { ratingBefore: 1390, ratingAfter: 1406, delta: 16, reason: 'DUEL' },
        ],
      });
      expect(secondDrop).toEqual({ ratingAfter: 1384, demotionProtected: false });
    });
  });

  describe('DuelsService.finish DailyChallenge (targetCount=1, CORRECT_ANSWERS, minAccuracy, difficulty, 2v2)', () => {
    it('awards xp.award(..., "daily_challenge", ...) when targetCount=1 and supports all human 2v2 participants', async () => {
      const progressStore = new Map<string, { id: string; progress: number; completed: boolean; xpAwarded: number }>();
      const xp = { award: jest.fn(async (_u: string, amount: number) => (amount <= 0 ? 0 : amount)) };
      const prisma: any = {
        user: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'u1', duelRating: 1200, highestDuelRating: 1200, duelWins: 0, duelLosses: 0, duelDraws: 0, duelStreak: 0 },
            { id: 'u2', duelRating: 1200, highestDuelRating: 1200, duelWins: 0, duelLosses: 0, duelDraws: 0, duelStreak: 0 },
          ]),
          findUnique: jest.fn().mockResolvedValue({ lastActiveOn: null, streakDays: 0 }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          update: jest.fn().mockResolvedValue({}),
        },
        duelParticipant: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'dp1', side: 'A', slotNumber: 1, userId: 'u1', botPersonaId: null, score: 40, correctCount: 4, totalTimeMs: 12000 },
            { id: 'dp2', side: 'A', slotNumber: 2, userId: 'u2', botPersonaId: null, score: 30, correctCount: 3, totalTimeMs: 14000 },
            { id: 'dp3', side: 'B', slotNumber: 3, userId: null, botPersonaId: 'bot-1', score: 20, correctCount: 2, totalTimeMs: 15000 },
          ]),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        duel: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findUnique: jest.fn().mockResolvedValue(null) },
        competeSeason: { findFirst: jest.fn().mockResolvedValue(null) },
        dailyChallenge: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'dc-1',
            examId: null,
            subjectId: null,
            chapterId: null,
            topicId: null,
            difficulty: 'MEDIUM',
            targetCount: 1,
            metric: 'WIN_BATTLES',
            minAccuracy: 70,
            xpReward: 40,
            active: true,
          }),
        },
        dailyChallengeProgress: {
          findUnique: jest.fn(async ({ where }: any) => progressStore.get(where.challengeId_userId.userId) ?? null),
          upsert: jest.fn(async ({ where, create }: any) => {
            const uid = where.challengeId_userId.userId;
            const existing = progressStore.get(uid);
            const row = existing ?? { id: `dcp-${uid}`, progress: create.progress, completed: create.completed, xpAwarded: 0 };
            progressStore.set(uid, row);
            return row;
          }),
          updateMany: jest.fn(async ({ where, data }: any) => {
            for (const row of progressStore.values()) {
              if (row.id === where.id && !row.completed) {
                row.completed = true;
                row.xpAwarded = data.xpAwarded;
                return { count: 1 };
              }
            }
            return { count: 0 };
          }),
        },
        $transaction: jest.fn(async (fn: (tx: any) => Promise<unknown>) => fn(prisma)),
      };
      const config: any = {
        get: jest.fn(async (k: string) => {
          if (k === 'duels.settings') return { ...CONFIG_REGISTRY['duels.settings'].default, xpFromBotDuels: false };
          if (k === 'compete.formats') return CONFIG_REGISTRY['compete.formats'].default;
          if (k === 'gamification.progression') return CONFIG_REGISTRY['gamification.progression'].default;
          return {};
        }),
      };

      const svc = new DuelsService(
        prisma,
        config,
        xp as any,
        { event: jest.fn().mockResolvedValue(undefined) } as any,
        { log: jest.fn() } as any,
        { settings: jest.fn().mockResolvedValue({ enabled: false }) } as any,
        { settle: jest.fn() } as any,
      );

      const duel = {
        id: 'd-2v2',
        status: 'ACTIVE',
        mode: 'RANKED',
        teamSize: 2,
        ranked: true,
        isGhost: false,
        difficulty: 'MEDIUM',
        questionCount: 5,
        playerAId: 'u1',
        playerBId: null,
        botPersonaId: 'bot-1',
      } as unknown as Duel;

      const res = await svc.finish(duel, 70, 20, [
        { userId: 'u1', side: 'A', slotNumber: 1, score: 40, correctCount: 4, totalTimeMs: 12000 },
        { userId: 'u2', side: 'A', slotNumber: 2, score: 30, correctCount: 3, totalTimeMs: 14000 },
      ]);

      // Team match against bot with xpFromBotDuels=false => 0 duel XP, BUT Daily Challenge still awards 40 XP!
      expect(res?.xpByUser).toEqual({ u1: 0, u2: 0 });
      expect(xp.award).toHaveBeenCalledWith('u1', 0, 'duel', 'd-2v2');
      expect(xp.award).toHaveBeenCalledWith('u2', 0, 'duel', 'd-2v2');
      // u1 had 4/5 = 80% >= 70%, u2 had 3/5 = 60% < 70%
      expect(xp.award).toHaveBeenCalledWith('u1', 40, 'daily_challenge', 'dc-1');
      expect(xp.award).not.toHaveBeenCalledWith('u2', 40, 'daily_challenge', 'dc-1');
      expect(progressStore.get('u1')).toMatchObject({ completed: true, xpAwarded: 40 });
    });

    it('increments DailyChallenge CORRECT_ANSWERS by participant correctCount in 1v1 duel', async () => {
      const progressStore = new Map<string, { id: string; progress: number; completed: boolean; xpAwarded: number }>();
      const xp = { award: jest.fn(async (_u: string, amount: number) => (amount <= 0 ? 0 : amount)) };
      const prisma: any = {
        user: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'u1', duelRating: 1200, highestDuelRating: 1200, duelWins: 0, duelLosses: 0, duelDraws: 0, duelStreak: 0 },
          ]),
          findUniqueOrThrow: jest.fn().mockResolvedValue({
            displayName: 'Student',
            avatarUrl: null,
            dateOfBirth: null,
            audience: 'EXAM',
            duelRating: 1200,
            duelWins: 1,
            duelLosses: 0,
            duelDraws: 0,
          }),
          findUnique: jest.fn().mockResolvedValue({ lastActiveOn: null, streakDays: 0 }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          update: jest.fn().mockResolvedValue({}),
        },
        botPersona: { findUnique: jest.fn().mockResolvedValue({ name: 'Bot' }) },
        duel: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findUnique: jest.fn().mockResolvedValue(null) },
        duelAnswer: {
          findMany: jest.fn().mockResolvedValue([
            { side: 'A', userId: 'u1', playerKey: 'u1', isCorrect: true },
            { side: 'A', userId: 'u1', playerKey: 'u1', isCorrect: true },
            { side: 'A', userId: 'u1', playerKey: 'u1', isCorrect: true },
            { side: 'A', userId: 'u1', playerKey: 'u1', isCorrect: false },
          ]),
        },
        competeSeason: { findFirst: jest.fn().mockResolvedValue(null) },
        dailyChallenge: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'dc-correct',
            examId: null,
            subjectId: null,
            chapterId: null,
            topicId: null,
            difficulty: null,
            targetCount: 3,
            metric: 'CORRECT_ANSWERS',
            minAccuracy: null,
            xpReward: 25,
            active: true,
          }),
        },
        dailyChallengeProgress: {
          findUnique: jest.fn().mockResolvedValue(null),
          upsert: jest.fn(async ({ create }: any) => {
            const row = { id: 'dcp-1', progress: create.progress, completed: create.completed, xpAwarded: 0 };
            progressStore.set('u1', row);
            return row;
          }),
          updateMany: jest.fn(async ({ where, data }: any) => {
            const row = progressStore.get('u1');
            if (row && row.id === where.id && !row.completed) {
              row.completed = true;
              row.xpAwarded = data.xpAwarded;
              return { count: 1 };
            }
            return { count: 0 };
          }),
        },
        $transaction: jest.fn(async (fn: (tx: any) => Promise<unknown>) => fn(prisma)),
      };
      const config: any = {
        get: jest.fn(async (k: string) => {
          if (k === 'duels.settings') return CONFIG_REGISTRY['duels.settings'].default;
          if (k === 'compete.formats') return CONFIG_REGISTRY['compete.formats'].default;
          if (k === 'gamification.progression') return CONFIG_REGISTRY['gamification.progression'].default;
          if (k === 'results.policy') return { hideMinorNames: true };
          if (k === 'policy.age') return { adultAge: 18 };
          return {};
        }),
      };

      const svc = new DuelsService(
        prisma,
        config,
        xp as any,
        { event: jest.fn().mockResolvedValue(undefined) } as any,
        { log: jest.fn() } as any,
        { settings: jest.fn().mockResolvedValue({ enabled: false }) } as any,
        { settle: jest.fn() } as any,
      );

      await svc.finish(
        { id: 'd-correct', status: 'ACTIVE', mode: 'RANKED', ranked: true, isGhost: false, questionCount: 4, playerAId: 'u1', playerBId: null } as unknown as Duel,
        30,
        20,
      );

      expect(progressStore.get('u1')).toMatchObject({ progress: 3, completed: true, xpAwarded: 25 });
      expect(xp.award).toHaveBeenCalledWith('u1', 25, 'daily_challenge', 'dc-correct');
    });

    it('clamps rating at tier floor on first demotion in DuelsService.finish and writes DUEL_DEMOTION_SHIELD', async () => {
      const historyCreates: any[] = [];
      let currentRating = 1405;
      const historyRows = [
        { ratingBefore: 1390, ratingAfter: 1405, delta: 15, reason: 'DUEL' },
      ];
      const prisma: any = {
        user: {
          findMany: jest.fn(async () => [
            { id: 'u1', duelRating: currentRating, highestDuelRating: 1405, duelWins: 3, duelLosses: 0, duelDraws: 0, duelStreak: 2 },
            { id: 'u2', duelRating: 1400, highestDuelRating: 1400, duelWins: 3, duelLosses: 3, duelDraws: 0, duelStreak: 0 },
          ]),
          findUniqueOrThrow: jest.fn().mockResolvedValue({
            displayName: 'Student',
            avatarUrl: null,
            dateOfBirth: null,
            audience: 'EXAM',
            duelRating: 1400,
            duelWins: 3,
            duelLosses: 1,
            duelDraws: 0,
          }),
          findUnique: jest.fn().mockResolvedValue({ lastActiveOn: null, streakDays: 0 }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          update: jest.fn(async ({ where, data }: any) => {
            if (where.id === 'u1') currentRating = data.duelRating;
          }),
        },
        duel: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findUnique: jest.fn().mockResolvedValue(null) },
        competeSeason: { findFirst: jest.fn().mockResolvedValue(null) },
        ratingHistory: {
          findMany: jest.fn(async () => [...historyRows]),
          createMany: jest.fn(async ({ data }: any) => {
            historyCreates.push(...data);
            const u1Row = data.find((r: any) => r.userId === 'u1');
            if (u1Row) historyRows.unshift(u1Row);
            return { count: data.length };
          }),
        },
        $transaction: jest.fn(async (fn: (tx: any) => Promise<unknown>) => fn(prisma)),
      };
      const config: any = {
        get: jest.fn(async (k: string) => {
          if (k === 'duels.settings') return CONFIG_REGISTRY['duels.settings'].default;
          if (k === 'compete.formats') return CONFIG_REGISTRY['compete.formats'].default;
          if (k === 'gamification.progression') return { ...CONFIG_REGISTRY['gamification.progression'].default, demotionProtectionMatches: 1 };
          if (k === 'results.policy') return { hideMinorNames: true };
          if (k === 'policy.age') return { adultAge: 18 };
          return {};
        }),
      };
      const svc = new DuelsService(
        prisma,
        config,
        { award: jest.fn().mockResolvedValue(3) } as any,
        { event: jest.fn().mockResolvedValue(undefined) } as any,
        { log: jest.fn() } as any,
        { settings: jest.fn().mockResolvedValue({ enabled: false }) } as any,
        { settle: jest.fn() } as any,
      );

      // Loss 1: 1405 -> raw 1389 => shielded to 1400
      const res1 = await svc.finish(
        { id: 'd-prot-1', status: 'ACTIVE', mode: 'RANKED', ranked: true, isGhost: false, playerAId: 'u1', playerBId: 'u2' } as unknown as Duel,
        10,
        40,
      );
      expect(res1?.afterA).toBe(1400);
      expect(res1?.demotionProtectedA).toBe(true);
      expect(historyCreates.find((h) => h.userId === 'u1')?.reason).toBe('DUEL_DEMOTION_SHIELD');

      // Loss 2: 1400 -> raw 1384 => shield already consumed, demotes below 1400
      const res2 = await svc.finish(
        { id: 'd-prot-2', status: 'ACTIVE', mode: 'RANKED', ranked: true, isGhost: false, playerAId: 'u1', playerBId: 'u2' } as unknown as Duel,
        10,
        40,
      );
      expect(res2?.afterA).toBeLessThan(1400);
      expect(res2?.demotionProtectedA).toBe(false);
    });

    it('uses opponent SeasonStanding.rating on draws and respects stakeDuelRpEnabled=false for PAID duels', async () => {
      const seasonUpdates: Array<{ id: string; rating: number }> = [];
      const prisma: any = {
        user: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'u1', duelRating: 1600, highestDuelRating: 1600, duelWins: 10, duelLosses: 2, duelDraws: 0, duelStreak: 3 },
            { id: 'u2', duelRating: 1200, highestDuelRating: 1200, duelWins: 1, duelLosses: 5, duelDraws: 0, duelStreak: 0 },
          ]),
          findUniqueOrThrow: jest.fn().mockResolvedValue({ displayName: 'Student', avatarUrl: null, dateOfBirth: null, audience: 'EXAM', duelRating: 1200, duelWins: 0, duelLosses: 0, duelDraws: 0 }),
          findUnique: jest.fn().mockResolvedValue({ lastActiveOn: null, streakDays: 0 }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          update: jest.fn().mockResolvedValue({}),
        },
        duel: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findUnique: jest.fn().mockResolvedValue(null) },
        competeSeason: { findFirst: jest.fn().mockResolvedValue({ id: 'season-1', active: true }) },
        seasonStanding: {
          upsert: jest.fn(async ({ where }: any) =>
            where.seasonId_userId.userId === 'u1'
              ? { id: 'ss-1', rating: 1200, peakRating: 1200 }
              : { id: 'ss-2', rating: 1500, peakRating: 1500 },
          ),
          update: jest.fn(async ({ where, data }: any) => {
            seasonUpdates.push({ id: where.id, rating: data.rating });
          }),
        },
        $transaction: jest.fn(async (fn: (tx: any) => Promise<unknown>) => fn(prisma)),
      };
      const config: any = {
        get: jest.fn(async (k: string) => {
          if (k === 'duels.settings') return CONFIG_REGISTRY['duels.settings'].default;
          if (k === 'compete.formats') return CONFIG_REGISTRY['compete.formats'].default;
          if (k === 'gamification.progression') return CONFIG_REGISTRY['gamification.progression'].default;
          if (k === 'results.policy') return { hideMinorNames: true };
          if (k === 'policy.age') return { adultAge: 18 };
          return {};
        }),
      };

      const svc = new DuelsService(
        prisma,
        config,
        { award: jest.fn().mockResolvedValue(8) } as any,
        { event: jest.fn().mockResolvedValue(undefined) } as any,
        { log: jest.fn() } as any,
        { settings: jest.fn().mockResolvedValue({ enabled: false }) } as any,
        { settle: jest.fn().mockResolvedValue(null) } as any,
      );

      // Draw on a RANKED match: ss-1 (1200) vs ss-2 (1500) -> ss-1 MUST gain seasonal Elo against 1500, ss-2 MUST lose!
      await svc.finish(
        { id: 'd-draw', status: 'ACTIVE', mode: 'RANKED', ranked: true, isGhost: false, playerAId: 'u1', playerBId: 'u2', ratingABefore: 1600, ratingBBefore: 1200 } as unknown as Duel,
        30,
        30,
      );
      expect(seasonUpdates.find((u) => u.id === 'ss-1')!.rating).toBeGreaterThan(1200);
      expect(seasonUpdates.find((u) => u.id === 'ss-2')!.rating).toBeLessThan(1500);

      // PAID duel with default stakeDuelRpEnabled=false: rating must NOT move
      const paidRes = await svc.finish(
        { id: 'd-paid', status: 'ACTIVE', mode: 'PAID', ranked: true, isGhost: false, playerAId: 'u1', playerBId: 'u2', ratingABefore: 1600, ratingBBefore: 1200 } as unknown as Duel,
        50,
        10,
      );
      expect(paidRes?.afterA).toBe(1600);
      expect(paidRes?.afterB).toBe(1200);
    });
  });

  describe('DuelsService.profile & CompeteService.duelResultDetail', () => {
    it('applies duelWins tie-breaker in profile() and enriches sub-divisions in duelResultDetail()', async () => {
      const prisma: any = {
        user: {
          findUniqueOrThrow: jest.fn().mockResolvedValue({
            id: 'u1',
            duelRating: 1450,
            highestDuelRating: 1460,
            duelWins: 8,
            duelLosses: 3,
            duelDraws: 1,
            duelStreak: 2,
          }),
          count: jest.fn().mockResolvedValue(4),
        },
        subjectRating: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const config: any = {
        get: jest.fn(async (k: string) => {
          if (k === 'duels.settings') return CONFIG_REGISTRY['duels.settings'].default;
          if (k === 'compete.formats') return CONFIG_REGISTRY['compete.formats'].default;
          if (k === 'gamification.progression') return CONFIG_REGISTRY['gamification.progression'].default;
          if (k === 'results.policy') return { hideMinorNames: true };
          if (k === 'policy.age') return { adultAge: 18 };
          return {};
        }),
      };
      const duels = new DuelsService(prisma, config, {} as any, {} as any, {} as any, {} as any, {} as any);
      const prof = await duels.profile('u1');
      expect(prof.rank).toBe(5);
      expect(prof.tier.displayLabel).toBe('Gold III');
      expect(prof.tier.division).toBe('III');
      expect(prisma.user.count).toHaveBeenCalledWith({
        where: expect.objectContaining({
          AND: expect.arrayContaining([
            { OR: [{ duelRating: { gt: 1450 } }, { duelRating: 1450, duelWins: { gt: 8 } }] },
          ]),
        }),
      });

      const competePrisma: any = {
        duel: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'd-res',
            status: 'FINISHED',
            format: 'QUICK_BATTLE',
            mode: 'RANKED',
            ranked: true,
            isGhost: false,
            playerAId: 'u1',
            playerBId: null,
            botRating: 1380,
            scoreA: 20,
            scoreB: 40,
            winner: 'B',
            ratingABefore: 1405,
            ratingAAfter: 1400,
            ratingBBefore: null,
            ratingBAfter: null,
            answers: [],
            questionSnapshots: [],
            paper: [],
            exam: null,
            subject: null,
            chapter: null,
            topic: null,
            botPersona: { name: 'Bot', color: '#2563EB' },
            finishedAt: new Date(),
          }),
        },
        ratingHistory: {
          findMany: jest.fn().mockResolvedValue([
            { scope: 'OVERALL', reason: 'DUEL_DEMOTION_SHIELD', ratingBefore: 1405, ratingAfter: 1400 },
          ]),
        },
        xpEvent: { findFirst: jest.fn().mockResolvedValue({ amount: 3 }) },
      };
      const compete = new CompeteService(
        competePrisma,
        {
          get: jest.fn(async (k: string) =>
            k === 'gamification.progression'
              ? CONFIG_REGISTRY['gamification.progression'].default
              : { commercialRecommendationsEnabled: false },
          ),
        } as any,
        {
          settings: jest.fn().mockResolvedValue(CONFIG_REGISTRY['duels.settings'].default),
          syncDuelTopicMastery: jest.fn().mockResolvedValue(false),
        } as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
      );
      const detail = await compete.duelResultDetail('d-res', 'u1');
      expect(detail.tierBefore).toBe('Gold III');
      expect(detail.tierAfter).toBe('Gold III');
      expect(detail.demotionProtected).toBe(true);
      expect(detail.divisionProgressPct).toBe(0);
    });
  });

  describe('CompeteService.leaderboard (subject, seasonal, weekly fixed reset, tie-breakers)', () => {
    it('excludes 0-played seasonal rows and uses wins tie-breaker across subject & seasonal', async () => {
      const userRow = {
        id: 'u1',
        displayName: 'Asha',
        avatarUrl: null,
        xp: 350,
        duelRating: 1500,
        duelWins: 5,
        duelLosses: 1,
        duelDraws: 0,
        institutionName: null,
        dateOfBirth: new Date('2000-01-01'),
        audience: 'EXAM',
        referredById: null,
        equippedFrameId: null,
        equippedTitleId: null,
      };
      const prisma: any = {
        user: { findUniqueOrThrow: jest.fn().mockResolvedValue(userRow), findMany: jest.fn().mockResolvedValue([]) },
        cosmeticItem: { findMany: jest.fn().mockResolvedValue([]) },
        subjectRating: {
          count: jest.fn().mockResolvedValue(2),
          findMany: jest.fn().mockResolvedValue([
            { userId: 'u2', rating: 1500, wins: 7, losses: 1, matchesPlayed: 8, user: { ...userRow, id: 'u2', displayName: 'Ravi', xp: 600 } },
            { userId: 'u1', rating: 1500, wins: 5, losses: 1, matchesPlayed: 6, user: userRow },
          ]),
          findUnique: jest.fn().mockResolvedValue({ userId: 'u1', rating: 1500, wins: 5, losses: 1, matchesPlayed: 6 }),
        },
        competeSeason: { findFirst: jest.fn().mockResolvedValue({ id: 's1', endsAt: new Date('2026-12-31T00:00:00Z') }) },
        seasonStanding: {
          count: jest.fn().mockResolvedValue(2),
          findMany: jest.fn().mockResolvedValue([
            { userId: 'u2', rating: 1500, wins: 7, losses: 1, draws: 0, user: { ...userRow, id: 'u2', displayName: 'Ravi', xp: 600 } },
            { userId: 'u1', rating: 1500, wins: 5, losses: 1, draws: 0, user: userRow },
          ]),
          findUnique: jest.fn().mockResolvedValue({ userId: 'u1', rating: 1500, wins: 5, losses: 1, draws: 0 }),
        },
      };
      const config: any = {
        get: jest.fn(async (k: string) => {
          if (k === 'compete.formats') return CONFIG_REGISTRY['compete.formats'].default;
          if (k === 'gamification.progression') return CONFIG_REGISTRY['gamification.progression'].default;
          if (k === 'gamification.coins') return CONFIG_REGISTRY['gamification.coins'].default;
          if (k === 'results.policy') return { hideMinorNames: true };
          if (k === 'policy.age') return { adultAge: 18 };
          return {};
        }),
      };
      const duels: any = { settings: jest.fn().mockResolvedValue(CONFIG_REGISTRY['duels.settings'].default) };
      const svc = new CompeteService(prisma, config, duels, {} as any, {} as any, {} as any, {} as any);

      const subjLb = await svc.leaderboard('u1', { category: 'subject', subjectId: 'sub-1' });
      expect(subjLb.items[0].displayTier).toBe('Gold II');
      expect(subjLb.items[0].level).toBe(4); // 600 xp at 100/base => level 4
      expect(prisma.subjectRating.count).toHaveBeenLastCalledWith({
        where: expect.objectContaining({
          OR: [{ rating: { gt: 1500 } }, { rating: 1500, wins: { gt: 5 } }],
        }),
      });

      const seasonLb = await svc.leaderboard('u1', { category: 'seasonal' });
      expect(seasonLb.me?.rank).toBe(3); // 2 ahead + 1
      expect(prisma.seasonStanding.count).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          where: expect.objectContaining({
            OR: [{ wins: { gt: 0 } }, { losses: { gt: 0 } }, { draws: { gt: 0 } }],
            user: { deletedAt: null, status: 'ACTIVE' },
          }),
        }),
      );
    });

    it('computes fixed weekly IST reset window matching nextWeeklyResetIso and aggregates chronologically', async () => {
      const wednesdayIst = new Date('2026-12-16T10:00:00.000Z'); // Wed 15:30 IST
      const lastReset = lastWeeklyResetAt(wednesdayIst, 1); // Mon 2026-12-14 00:00 IST = 2026-12-13T18:30:00.000Z
      const nextReset = new Date(nextWeeklyResetIso(wednesdayIst, 1));
      expect(lastReset.toISOString()).toBe('2026-12-13T18:30:00.000Z');
      expect(nextReset.getTime() - lastReset.getTime()).toBe(7 * 86_400_000);

      const userRow = {
        id: 'u1',
        displayName: 'Asha',
        avatarUrl: null,
        xp: 120,
        duelRating: 1260,
        duelWins: 2,
        duelLosses: 0,
        duelDraws: 0,
        dateOfBirth: new Date('2000-01-01'),
        audience: 'EXAM',
      };
      const prisma: any = {
        user: {
          findUniqueOrThrow: jest.fn().mockResolvedValue(userRow),
          findMany: jest.fn().mockResolvedValue([userRow]),
        },
        cosmeticItem: { findMany: jest.fn().mockResolvedValue([]) },
        duel: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'd1', playerAId: 'u1', playerBId: null, winner: 'A', ratingABefore: 1200, ratingAAfter: 1230, ratingBBefore: null, ratingBAfter: null },
            { id: 'd2', playerAId: 'u1', playerBId: null, winner: 'A', ratingABefore: 1230, ratingAAfter: 1260, ratingBBefore: null, ratingBAfter: null },
          ]),
        },
      };
      const config: any = {
        get: jest.fn(async (k: string) => {
          if (k === 'compete.formats') return CONFIG_REGISTRY['compete.formats'].default;
          if (k === 'gamification.progression') return CONFIG_REGISTRY['gamification.progression'].default;
          if (k === 'gamification.coins') return CONFIG_REGISTRY['gamification.coins'].default;
          if (k === 'results.policy') return { hideMinorNames: true };
          if (k === 'policy.age') return { adultAge: 18 };
          return {};
        }),
      };
      const svc = new CompeteService(
        prisma,
        config,
        { settings: jest.fn().mockResolvedValue(CONFIG_REGISTRY['duels.settings'].default) } as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
      );
      const lb = await svc.leaderboard('u1', { category: 'weekly' });
      expect(lb.items[0]).toMatchObject({ userId: 'u1', rating: 1260, wins: 2, displayTier: 'Silver III', level: 2 });
      expect(prisma.duel.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: [{ finishedAt: 'asc' }, { id: 'asc' }],
          take: 2000,
        }),
      );
    });
  });

  describe('CompeteAdminService.finalizeSeason', () => {
    it('assigns dense finalRank, closes active=false, and grants configured rank coin rewards atomically', async () => {
      const updates: Array<{ id: string; data: any }> = [];
      const walletGrants: any[] = [];
      const prisma: any = {
        competeSeason: {
          findUnique: jest.fn().mockResolvedValue({
            id: 's1',
            nameEn: 'Season 1',
            active: true,
            rewardsConfig: { rankRewards: [{ fromRank: 1, toRank: 1, coins: 100 }] },
          }),
          findUniqueOrThrow: jest.fn().mockResolvedValue({
            id: 's1',
            nameEn: 'Season 1',
            active: true,
            rewardsConfig: { rankRewards: [{ fromRank: 1, toRank: 1, coins: 100 }] },
          }),
          update: jest.fn().mockResolvedValue({ id: 's1', active: false }),
        },
        seasonStanding: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'ss1', userId: 'u1', rating: 1600, wins: 10, rewardsClaimed: false },
            { id: 'ss2', userId: 'u2', rating: 1600, wins: 10, rewardsClaimed: false },
            { id: 'ss3', userId: 'u3', rating: 1450, wins: 5, rewardsClaimed: false },
          ]),
          update: jest.fn(async ({ where, data }: any) => {
            updates.push({ id: where.id, data });
          }),
        },
        $queryRaw: jest.fn(),
        $transaction: jest.fn(async (fn: (tx: any) => Promise<unknown>) => fn(prisma)),
      };
      const wallet: any = {
        settings: jest.fn().mockResolvedValue({ enabled: true, automaticCoinGrantsEnabled: true }),
        grantAutomatic: jest.fn(async (_tx: any, uid: string, coins: number) => {
          walletGrants.push({ uid, coins });
        }),
      };
      const svc = new CompeteAdminService(prisma, {} as any, { log: jest.fn() } as any, {} as any, undefined, wallet);
      const res = await svc.finalizeSeason('s1', { type: 'ADMIN', id: 'admin-1' });

      expect(res).toEqual({ ok: true, seasonId: 's1', rankedCount: 3, rewardedCount: 2 });
      expect(updates).toEqual([
        { id: 'ss1', data: { finalRank: 1, rewardsClaimed: true } },
        { id: 'ss2', data: { finalRank: 1, rewardsClaimed: true } },
        { id: 'ss3', data: { finalRank: 2 } },
      ]);
      expect(walletGrants).toEqual([
        { uid: 'u1', coins: 100 },
        { uid: 'u2', coins: 100 },
      ]);
    });
  });
});
