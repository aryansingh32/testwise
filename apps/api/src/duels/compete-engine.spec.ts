import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { Duel } from '@prisma/client';
import { Account } from '../payments/ledger.service';
import { CompeteAdminService } from './compete-admin.service';
import { CompetePolicyService } from './compete-policy.service';
import { CompeteService } from './compete.service';
import { DuelsService } from './duels.service';
import { QuestionSelectionService } from './question-selection.service';

describe('Compete Architecture & Acceptance Guardrails', () => {
  describe('QuestionSelectionService (QBv5 strict eligibility & zero silent fallback)', () => {
    it('always enforces APPROVED + publishEligible + contentVerified + cleared/owned licence & explicit taxonomy filters', () => {
      const prisma: any = {};
      const config: any = { get: jest.fn() };
      const svc = new QuestionSelectionService(prisma, config);

      const where = svc.buildWhere({
        examId: 'ex-1',
        subjectId: 'sub-1',
        chapterId: 'chap-1',
        topicId: 'top-1',
        difficulty: 'HARD',
        language: 'HI',
        format: 'PYQ_BATTLE',
      });

      expect(where.AND).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            status: 'APPROVED',
            publishEligible: true,
            contentVerified: true,
            licenceStatus: { in: ['CLEARED', 'OWNED'] },
          }),
          expect.objectContaining({ subjectId: 'sub-1' }),
          expect.objectContaining({ chapterId: 'chap-1' }),
          expect.objectContaining({ topicId: 'top-1' }),
          expect.objectContaining({ difficulty: 'HARD' }),
          expect.objectContaining({
            OR: [{ textHi: { not: null } }, { translations: { some: { language: 'HI' } } }],
          }),
          expect.objectContaining({ sources: { some: {} } }),
        ]),
      );
    });

    it('rejects cleanly with ConflictException and broader suggestion when verified pool is below count (never silently swaps filters)', async () => {
      const prisma: any = {
        question: {
          findMany: jest.fn().mockResolvedValue([{ id: 'q1', difficulty: 'HARD', subjectId: 'sub-1', type: 'MCQ_SINGLE' }]),
          count: jest.fn().mockImplementation(async (args: any) => {
            const str = JSON.stringify(args?.where ?? {});
            if (str.includes('top-empty')) return 1;
            if (str.includes('chap-1')) return 12;
            return 25;
          }),
          groupBy: jest.fn().mockResolvedValue([]),
        },
        exam: { findMany: jest.fn().mockResolvedValue([{ id: 'ex-1', slug: 'ssc', nameEn: 'SSC', nameHi: null }]) },
        subject: { findMany: jest.fn().mockResolvedValue([{ id: 'sub-1', slug: 'math', nameEn: 'Math', nameHi: null }]) },
        chapter: { findMany: jest.fn().mockResolvedValue([{ id: 'chap-1', slug: 'arith', nameEn: 'Arithmetic', nameHi: null }]) },
        topic: { findMany: jest.fn().mockResolvedValue([{ id: 'top-empty', slug: 'obscure', nameEn: 'Obscure Topic', nameHi: null }]) },
        subtopic: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const config: any = {
        get: jest.fn().mockImplementation(async (k: string) => {
          if (k === 'compete.formats') return { minApprovedQuestionsRequired: 5 };
          if (k === 'features.flags') return { hindiContent: true };
          return null;
        }),
      };

      const svc = new QuestionSelectionService(prisma, config);
      await expect(
        svc.selectQuestions({
          examId: 'ex-1',
          subjectId: 'sub-1',
          chapterId: 'chap-1',
          topicId: 'top-empty',
          count: 5,
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('CompetePolicyService (jurisdiction, minor & emergency disable enforcement)', () => {
    it('enforces state-level legal restriction blocking Stake Duels while keeping Quiz Battles open', async () => {
      const prisma: any = {
        legalPolicyVersion: {
          findMany: jest.fn().mockResolvedValue([
            {
              policyKey: 'PAID_ENTRY_COMPLIANCE',
              jurisdiction: 'IN-AP',
              version: 1,
              status: 'APPROVED',
              titleEn: 'AP Compliance',
              summaryEn: 'Paid stake duels paused',
              emergencyDisabled: false,
              emergencyReason: null,
              rules: {
                quizBattleAllowed: true,
                stakeDuelAllowed: false,
                tournamentsAllowed: true,
                blockedReasonEn: 'Stake Duels paused in IN-AP',
              },
            },
          ]),
        },
      };
      const config: any = {
        get: jest.fn().mockImplementation(async (k: string) => {
          if (k === 'features.flags') return { duels: true, tournaments: true };
          if (k === 'compete.hub') return { enabled: true, modeVisibility: { quiz_battle: true, stake_duel: true, test_wars: true } };
          if (k === 'compete.eligibility') return { defaultCountry: 'IN', blockedCountries: [], blockedRegions: [], stakeDuelAllowedCountries: ['IN'], minAgeQuizBattle: 13, minAgeStakeDuel: 18, ageGateEnforcement: 'STRICT', requireEmailVerifiedForStake: false, requireOnboardingForCompete: false };
          if (k === 'policy.age') return { adultAge: 18, minorRequiresGuardianConsent: false };
          if (k === 'duels.paid') return { enabled: true, minorsAllowed: false };
          return null;
        }),
      };

      const policy = new CompetePolicyService(prisma, config);
      const user = {
        id: 'u-ap',
        dateOfBirth: new Date('2000-01-01'),
        audience: 'EXAM' as const,
        guardianConsent: true,
        countryCode: 'IN',
        stateCode: 'AP',
        email: 'a@b.com',
        onboardedAt: new Date(),
        status: 'ACTIVE' as const,
      };
      const evalRes = await policy.evaluateUser(user);
      expect(evalRes.quizBattleAllowed).toBe(true);
      expect(evalRes.stakeDuelAllowed).toBe(false);
      expect(evalRes.stakeDuelReasonEn).toContain('IN-AP');

      // Direct assertion throws ForbiddenException on Stake Duel
      prisma.user = { findUniqueOrThrow: jest.fn().mockResolvedValue(user) };
      await expect(policy.assertStakeDuelAllowed('u-ap')).rejects.toThrow(ForbiddenException);
    });

    it('honors emergencyDisabled=true immediately even without removing approved policy', async () => {
      const prisma: any = {
        legalPolicyVersion: {
          findMany: jest.fn().mockResolvedValue([
            {
              policyKey: 'ALL_COMPETE',
              jurisdiction: 'IN',
              version: 2,
              status: 'EMERGENCY_DISABLED',
              titleEn: 'All India Policy',
              summaryEn: 'Emergency pause',
              emergencyDisabled: true,
              emergencyReason: 'Compliance review in progress',
              rules: {},
            },
          ]),
        },
      };
      const config: any = {
        get: jest.fn().mockImplementation(async (k: string) => {
          if (k === 'features.flags') return { duels: true, tournaments: true };
          if (k === 'compete.hub') return { enabled: true, modeVisibility: { quiz_battle: true, stake_duel: true, test_wars: true } };
          if (k === 'duels.paid') return { enabled: true };
          return null;
        }),
      };

      const policy = new CompetePolicyService(prisma, config);
      const evalRes = await policy.evaluateUser({
        id: 'u-1',
        dateOfBirth: new Date('2000-01-01'),
        audience: 'EXAM',
        guardianConsent: true,
        countryCode: 'IN',
        stateCode: null,
        email: 'a@b.com',
        onboardedAt: new Date(),
        status: 'ACTIVE',
      });
      expect(evalRes.quizBattleAllowed).toBe(false);
      expect(evalRes.stakeDuelAllowed).toBe(false);
      expect(evalRes.quizBattleReasonEn).toBe('Compliance review in progress');
    });
  });

  describe('DuelsService settlement idempotency & Subject Rating / Mastery sync', () => {
    it('prevents duplicate duel completion settlement when called twice concurrently', async () => {
      let claimed = false;
      const prisma: any = {
        user: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'u1', duelRating: 1000, highestDuelRating: 1000, duelWins: 0, duelLosses: 0, duelDraws: 0, duelStreak: 0 },
            { id: 'u2', duelRating: 1000, highestDuelRating: 1000, duelWins: 0, duelLosses: 0, duelDraws: 0, duelStreak: 0 },
          ]),
          findUnique: jest.fn().mockResolvedValue({ displayName: 'Student', duelRating: 1000 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue({
            displayName: 'Student',
            avatarUrl: null,
            dateOfBirth: new Date('2000-01-01'),
            audience: 'EXAM',
            duelRating: 1000,
            duelWins: 1,
            duelLosses: 0,
            duelDraws: 0,
            equippedFrameId: null,
            equippedTitleId: null,
          }),
          update: jest.fn().mockResolvedValue({}),
        },
        duel: {
          updateMany: jest.fn().mockImplementation(async () => {
            if (!claimed) {
              claimed = true;
              return { count: 1 };
            }
            return { count: 0 };
          }),
          findUnique: jest.fn().mockResolvedValue({ id: 'd1', status: 'FINISHED', topicMasterySyncedAt: null, playerAId: 'u1', playerBId: 'u2', answers: [] }),
        },
        subjectRating: {
          findMany: jest.fn().mockResolvedValue([]),
          upsert: jest.fn().mockResolvedValue({ id: 'sr1', rating: 1016, highestRating: 1016 }),
          update: jest.fn().mockResolvedValue({ id: 'sr1', rating: 1016, highestRating: 1016 }),
        },
        ratingHistory: { createMany: jest.fn().mockResolvedValue({ count: 2 }) },
        friendRivalry: { upsert: jest.fn().mockResolvedValue({ id: 'fr1', subjectBreakdown: {} }), update: jest.fn().mockResolvedValue({}) },
        dailyChallenge: { findFirst: jest.fn().mockResolvedValue(null) },
        competeSeason: { findFirst: jest.fn().mockResolvedValue(null) },
        userTopicMastery: { findUnique: jest.fn() },
        question: { findMany: jest.fn().mockResolvedValue([]) },
        $transaction: jest.fn().mockImplementation(async (ops: any) => (Array.isArray(ops) ? Promise.all(ops) : ops(prisma))),
      };
      const config: any = {
        get: jest.fn().mockImplementation(async (k: string) => {
          if (k === 'duels.settings') {
            return { startingRating: 1000, ratingK: 32, xpWin: 30, xpLoss: 10, xpDraw: 15, tiers: [{ name: 'Bronze', nameHi: 'ब्रॉन्ज़', minRating: 0, color: '#B45309' }] };
          }
          if (k === 'policy.age') return { adultAge: 18, minorRequiresGuardianConsent: false };
          if (k === 'results.policy') return { hideMinorNames: true };
          if (k === 'policy.leaderboard') return { hideMinorNames: true };
          if (k === 'compete.formats') return { provisionalMatchThreshold: 5, ghost: { affectsRating: false, xpMultiplier: 1 } };
          return null;
        }),
      };
      const xp: any = { award: jest.fn().mockResolvedValue({}) };
      const notifications: any = { event: jest.fn().mockResolvedValue({}) };
      const audit: any = { log: jest.fn() };
      const wallet: any = { settings: jest.fn().mockResolvedValue({ enabled: false }) };
      const paid: any = { settle: jest.fn() };

      const svc = new DuelsService(prisma, config, xp, notifications, audit, wallet, paid);
      const duel = {
        id: 'd1',
        status: 'ACTIVE',
        mode: 'RANKED',
        ranked: true,
        isGhost: false,
        playerAId: 'u1',
        playerBId: 'u2',
        subjectId: 'sub-1',
        examId: 'ex-1',
        ratingABefore: 1000,
        ratingBBefore: 1000,
      } as unknown as Duel;

      const first = await svc.finish(duel, 50, 20);
      expect(first).not.toBeNull();
      expect(first!.afterA).toBeGreaterThan(1000);
      expect(xp.award).toHaveBeenCalledTimes(2);
      expect(prisma.ratingHistory.createMany).toHaveBeenCalledTimes(2);

      const second = await svc.finish(duel, 50, 20);
      expect(second).toBeNull();
      expect(xp.award).toHaveBeenCalledTimes(2);
      expect(prisma.ratingHistory.createMany).toHaveBeenCalledTimes(2);
    });
  });

  describe('CompeteAdminService BI financial non-double-counting', () => {
    it('separates Cash Collected from Recognized Platform Revenue and Outstanding Coin Liability', async () => {
      const prisma: any = {
        userTelemetryEvent: { count: jest.fn().mockResolvedValue(10), findMany: jest.fn().mockResolvedValue([]) },
        duel: { count: jest.fn().mockResolvedValue(5) },
        dailyChallengeProgress: { count: jest.fn().mockResolvedValue(2) },
        order: {
          aggregate: jest.fn().mockImplementation(async (args: any) => {
            if (args?.where?.status === 'PAID' && !args?.where?.kind) return { _sum: { amountPaise: 500_000 } }; // Rs 5,000 top-up cash collected
            if (args?.where?.kind === 'SERIES_PURCHASE') return { _sum: { amountPaise: 120_000 } };
            return { _sum: { amountPaise: 10_000 } }; // refunds
          }),
        },
        ledgerEntry: {
          groupBy: jest.fn().mockResolvedValue([
            { account: Account.PLATFORM_REVENUE, _sum: { creditPaise: 45_000, debitPaise: 5_000 } }, // Net Rs 400 fee revenue
            { account: Account.PLATFORM_PROMO_EXPENSE, _sum: { debitPaise: 12_000, creditPaise: 0 } },
            { account: Account.SPONSOR_FUNDS, _sum: { creditPaise: 100_000, debitPaise: 0 } },
            { account: Account.GATEWAY_FEES, _sum: { debitPaise: 10_000, creditPaise: 0 } },
          ]),
        },
        tournament: { count: jest.fn().mockResolvedValue(1) },
        matchmakingQueueEntry: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const ledger: any = {
        balances: jest.fn().mockResolvedValue([
          { account: Account.COIN_LIABILITY_PURCHASED, netCreditPaise: 460_000 },
          { account: Account.COIN_LIABILITY_EARNED, netCreditPaise: 85_000 },
        ]),
      };
      const adminSvc = new CompeteAdminService(prisma, {} as any, {} as any, {} as any, ledger);

      const bi = await adminSvc.getBiAnalytics(30);
      expect(bi.commercialLedger.cashCollectedPaise).toBe(500_000);
      expect(bi.commercialLedger.recognizedPlatformRevenuePaise).toBe(40_000); // NOT cashCollected + coinSpends!
      expect(bi.commercialLedger.outstandingCoinLiabilityPaise).toBe(545_000);
      expect(bi.commercialLedger.sponsorshipRevenuePaise).toBe(100_000);
      expect(bi.commercialLedger.promotionalExpensePaise).toBe(12_000);
      expect(bi.commercialLedger.paymentFeesPaise).toBe(10_000);
      expect(bi.commercialLedger.refundsPaise).toBe(10_000);
      expect(bi.commercialLedger.contributionMarginPaise).toBe(40_000 + 100_000 - 12_000 - 10_000);
    });
  });

  describe('CompeteService post-battle course recommendation (slug route + Coin-only pricing)', () => {
    function makeDuelPrisma(seriesResult: any) {
      return {
        duel: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'duel-rec-1',
            playerAId: 'u1',
            playerBId: 'u2',
            mode: 'FREE',
            format: 'QUICK',
            status: 'FINISHED',
            ranked: true,
            isGhost: false,
            examId: 'ex-ssc',
            subjectId: 'sub-math',
            chapterId: null,
            topicId: 'top-pct',
            scoreA: 2,
            scoreB: 4,
            winner: 'B',
            ratingABefore: 1000,
            ratingAAfter: 992,
            ratingBBefore: 1000,
            ratingBAfter: 1008,
            finishedAt: new Date(),
            answers: [{ side: 'A', questionIndex: 0, selectedLabels: ['B'], numericValue: null, isCorrect: false, points: 0, timeMs: 3200 }],
            exam: { id: 'ex-ssc', nameEn: 'SSC CGL', nameHi: null },
            subject: { id: 'sub-math', nameEn: 'Mathematics', nameHi: null },
            chapter: null,
            topic: { id: 'top-pct', nameEn: 'Percentage', nameHi: null },
            botPersona: null,
            botRating: null,
            questionSnapshots: [
              {
                id: 'q-1',
                type: 'MCQ_SINGLE',
                textEn: 'Sample Q',
                textHi: null,
                imageUrl: null,
                options: [{ label: 'A', textEn: '10', textHi: null }, { label: 'B', textEn: '20', textHi: null }],
                correct: 'A',
                subjectId: 'sub-math',
                subjectNameEn: 'Mathematics',
                topicId: 'top-pct',
                topicNameEn: 'Percentage',
              },
            ],
            paper: [],
          }),
        },
        question: { findMany: jest.fn().mockResolvedValue([]) },
        practiceAnswer: { findMany: jest.fn().mockResolvedValue([]) },
        ratingHistory: { findMany: jest.fn().mockResolvedValue([]) },
        xpEvent: { findFirst: jest.fn().mockResolvedValue({ amount: 25 }) },
        userExam: { findFirst: jest.fn().mockResolvedValue(null) },
        testSeries: { findFirst: jest.fn().mockResolvedValue(seriesResult) },
      };
    }

    it('uses /series/<slug> route and converts price strictly to Coins using wallet coinValuePaise', async () => {
      const prisma: any = makeDuelPrisma({
        id: 'series_cuid_123',
        slug: 'ssc-cgl-quant-pack',
        titleEn: 'SSC CGL Quant Booster',
        titleHi: null,
        pricePaise: 19900,
      });
      const config: any = { get: jest.fn().mockResolvedValue({ commercialRecommendationsEnabled: true, maxRecommendationsPerResult: 1 }) };
      const duels: any = {
        settings: jest.fn().mockResolvedValue({
          startingRating: 1000,
          rematchWindowSeconds: 60,
          tiers: [{ name: 'Bronze', minRating: 0, color: '#B45309' }],
        }),
        displayName: jest.fn().mockResolvedValue({ name: 'Rival', rating: 1010, avatarUrl: null, frameColor: null, titleEn: null, titleHi: null, isProvisional: false }),
        syncDuelTopicMastery: jest.fn().mockResolvedValue(undefined),
      };
      const wallet: any = { settings: jest.fn().mockResolvedValue({ coinValuePaise: 10 }) };
      const svc = new CompeteService(prisma, config, duels, {} as any, {} as any, wallet, {} as any);

      const res = await svc.duelResultDetail('duel-rec-1', 'u1');
      expect(res.recommendation).toEqual(
        expect.objectContaining({
          slug: 'ssc-cgl-quant-pack',
          route: '/series/ssc-cgl-quant-pack',
          priceCoins: 1990,
          seriesId: 'series_cuid_123',
        }),
      );
      const findCall = prisma.testSeries.findFirst.mock.calls[0][0];
      expect(findCall.where.status).toBe('PUBLISHED');
      expect(findCall.where.enrollments).toEqual(expect.objectContaining({ none: expect.objectContaining({ userId: 'u1', revokedAt: null }) }));
    });

    it('returns null recommendation when no published unowned course matches', async () => {
      const prisma: any = makeDuelPrisma(null);
      const config: any = { get: jest.fn().mockResolvedValue({ commercialRecommendationsEnabled: true, maxRecommendationsPerResult: 1 }) };
      const duels: any = {
        settings: jest.fn().mockResolvedValue({
          startingRating: 1000,
          rematchWindowSeconds: 60,
          tiers: [{ name: 'Bronze', minRating: 0, color: '#B45309' }],
        }),
        displayName: jest.fn().mockResolvedValue({ name: 'Rival', rating: 1010, avatarUrl: null, frameColor: null, titleEn: null, titleHi: null, isProvisional: false }),
        syncDuelTopicMastery: jest.fn().mockResolvedValue(undefined),
      };
      const wallet: any = { settings: jest.fn().mockResolvedValue({ coinValuePaise: 10 }) };
      const svc = new CompeteService(prisma, config, duels, {} as any, {} as any, wallet, {} as any);

      const res = await svc.duelResultDetail('duel-rec-1', 'u1');
      expect(res.recommendation).toBeNull();
    });
  });
});
