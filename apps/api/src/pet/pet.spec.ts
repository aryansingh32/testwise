import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  CONFIG_REGISTRY,
  PET_DEFAULT_CONFIG,
  petCohort,
  petConfigSchema,
  petProtectedRoute,
  petRouteMatches,
} from '@testwise/shared';
import { studentPageGuideSchema } from '../ai/ai.controller';
import { AppConfigService } from '../app-config/app-config.service';
import { ZodPipe } from '../common/zod.pipe';
import { MissionsService } from '../engagement/engagement.services';
import { AdminPetController, analyticsBatchSchema, PetController } from './pet.controller';
import { PetService } from './pet.service';

describe('pet ecosystem security, isolation, authoritative context, and attribution', () => {
  it('accepts defaults and rejects executable markup, duplicate knowledge and broken links', () => {
    expect(petConfigSchema.safeParse(PET_DEFAULT_CONFIG).success).toBe(true);
    const bad = structuredClone(PET_DEFAULT_CONFIG);
    bad.tutorials[0].en = '<script>alert(1)</script>';
    expect(petConfigSchema.safeParse(bad).success).toBe(false);

    bad.tutorials[0].en = 'Hello';
    bad.tutorials[0].next = 'missing';
    expect(petConfigSchema.safeParse(bad).success).toBe(false);

    const dupKnowledge = structuredClone(PET_DEFAULT_CONFIG);
    dupKnowledge.knowledge.push({ ...dupKnowledge.knowledge[0] });
    expect(petConfigSchema.safeParse(dupKnowledge).success).toBe(false);
  });

  it('blocks exam and financial actions without blocking results', () => {
    for (const route of ['/exam/check', '/exam/abc', '/duels/play', '/wallet/topup', '/wallet/reward/abc', '/orders/abc']) {
      expect(petProtectedRoute(route)).toBe(true);
    }
    for (const route of ['/result/abc', '/wallet', '/orders', '/tournament/abc/results']) {
      expect(petProtectedRoute(route)).toBe(false);
    }
  });

  it('matches complete semantic routes and assigns a stable rollout cohort', () => {
    expect(petRouteMatches('/result/:id', '/result/abc')).toBe(true);
    expect(petRouteMatches('/result/:id', '/result/abc/extra')).toBe(false);
    expect(petCohort('u1', 'v1')).toBe(petCohort('u1', 'v1'));
    expect(petCohort('u1', 'v1')).toBeLessThan(100);
  });

  it('redacts operational intelligence fields from pet.published in public AppConfigService.getPublic()', async () => {
    const mockConfig = {
      ...PET_DEFAULT_CONFIG,
      campaigns: [
        {
          id: 'secret-camp',
          name: 'Secret',
          type: 'topup_conversion' as const,
          enabled: true,
          status: 'ACTIVE' as const,
          priority: 50,
          targetSegments: [],
          routes: ['/home'],
          titleEn: 'Title',
          titleHi: 'शीर्षक',
          bodyEn: 'Body',
          bodyHi: 'विवरण',
          ctaLabelEn: 'Go',
          ctaLabelHi: 'जाएँ',
          actionId: 'SHOW_TOPUP_OPTIONS' as const,
          actionRoute: '/wallet/topup',
          linkedPackId: '',
          linkedSeriesSlug: '',
          linkedTournamentSlug: '',
          linkedBannerId: '',
          couponCode: '',
          minBalanceCoins: null,
          maxBalanceCoins: null,
          startsAt: null,
          endsAt: null,
          cooldownSeconds: 3600,
          maxImpressionsPerDay: 1,
          maxImpressionsPerSession: 1,
          hideAfterDismissals: 2,
          variantAWeight: 100,
        },
      ],
    };
    const prisma = {
      appConfig: {
        findUnique: jest.fn(async ({ where }: { where: { key: string } }) =>
          where.key === 'pet.published' ? { key: 'pet.published', value: mockConfig } : null,
        ),
      },
    };
    const redis = { getJson: jest.fn().mockResolvedValue(null), setJson: jest.fn().mockResolvedValue(undefined) };
    const svc = new AppConfigService(prisma as never, {} as never, redis as never);
    const pub = (await svc.getPublic()) as Record<string, Record<string, unknown>>;
    const petPub = pub['pet.published'];
    expect(petPub).toBeDefined();
    expect(petPub.enabled).toBe(true);
    for (const secretField of [
      'campaigns',
      'revenueCampaigns',
      'experiments',
      'behaviorRules',
      'psychologyProfiling',
      'collectiveLearning',
      'revenueOptimization',
      'messageTemplates',
      'arbitration',
    ]) {
      expect(petPub).not.toHaveProperty(secretField);
    }
    expect(CONFIG_REGISTRY['pet.published'].public).toBe(true);
  });

  it('accepts all real PET_PAGE_REGISTRY page keys and route paths in studentPageGuideSchema', () => {
    for (const input of ['home', 'practice', 'arena', 'wallet', 'tests', 'analysis', 'mistakes', 'profile', 'series_detail', 'contest_detail', '/tests', '/analysis', '/mistakes', '/profile', '/series/ssc-cgl']) {
      const parsed = studentPageGuideSchema.safeParse({ page: input, language: 'EN' });
      expect(parsed.success).toBe(true);
    }
    expect(studentPageGuideSchema.parse({ page: '/tests', language: 'EN' }).page).toBe('tests');
    expect(studentPageGuideSchema.safeParse({ page: 'nonexistent_page_key', language: 'EN' }).success).toBe(false);
  });

  it('scopes preferences, consent erasure, versioned history and telemetry consent to the authenticated user', async () => {
    const prisma = {
      petPreference: {
        upsert: jest.fn().mockResolvedValue({
          hidden: false,
          paused: false,
          reducedMotion: false,
          muted: false,
          promotionsDisabled: false,
          personalizationConsent: false,
          telemetryConsent: true,
        }),
        findUnique: jest
          .fn()
          .mockResolvedValueOnce({ telemetryConsent: true })
          .mockResolvedValueOnce({ telemetryConsent: true })
          .mockResolvedValueOnce({ telemetryConsent: false }),
      },
      userPsychologyProfile: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      petTutorialHistory: {
        createMany: jest.fn().mockResolvedValue({}),
        upsert: jest.fn().mockResolvedValue({}),
      },
      petEvent: {
        findFirst: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'evt1' }),
        create: jest.fn().mockResolvedValue({ id: 'evt1' }),
      },
    };
    const svc = new PetService(prisma as never, {} as never, {} as never, {} as never, { readOnlyForUser: jest.fn().mockResolvedValue([]) } as never);
    const controller = new PetController(svc);

    await controller.preferences({ id: 'owner' } as never, { hidden: true, personalizationConsent: false });
    expect(prisma.petPreference.upsert.mock.calls[0][0].where).toEqual({ userId: 'owner' });
    expect(prisma.userPsychologyProfile.deleteMany).toHaveBeenCalledWith({ where: { userId: 'owner' } });

    await controller.history({ id: 'owner' } as never, { tutorialId: 'home.1', status: 'started' });
    expect(prisma.petTutorialHistory.createMany).toHaveBeenCalledWith({
      data: [{ userId: 'owner', tutorialId: 'home.1', status: 'started', version: 1 }],
      skipDuplicates: true,
    });
    await controller.history({ id: 'owner' } as never, { tutorialId: 'home.1', status: 'completed', version: 3 });
    expect(prisma.petTutorialHistory.upsert).toHaveBeenCalledWith({
      where: { userId_tutorialId: { userId: 'owner', tutorialId: 'home.1' } },
      create: { userId: 'owner', tutorialId: 'home.1', status: 'completed', version: 3 },
      update: { status: 'completed', version: 3 },
    });

    const first = await controller.event({ id: 'owner' } as never, {
      event: 'notification_opened',
      route: '/home',
      experiment: 'companion-v1',
      dedupeKey: 'notif:1',
      sessionId: 's1',
      campaignId: 'c1',
      variantId: 'A',
      deliveryId: 'd1',
    });
    const second = await controller.event({ id: 'owner' } as never, {
      event: 'notification_opened',
      route: '/home',
      experiment: 'companion-v1',
      dedupeKey: 'notif:1',
    });
    const optedOutEvt = await controller.event({ id: 'owner' } as never, {
      event: 'interaction',
      route: '/home',
      experiment: 'companion-v1',
    });
    expect(first).toEqual({ ok: true, deduplicated: false });
    expect(second).toEqual({ ok: true, deduplicated: true });
    expect(optedOutEvt).toEqual({ ok: true, deduplicated: false, skipped: 'telemetry_opt_out' });
    expect(prisma.petEvent.create).toHaveBeenCalledTimes(1);
    expect(prisma.petEvent.create.mock.calls[0][0].data).toMatchObject({
      sessionId: 's1',
      campaignId: 'c1',
      variantId: 'A',
      deliveryId: 'd1',
    });
  });

  it('enforces strict read-only coin isolation on MissionsService.readOnlyForUser and PetService.getContext', async () => {
    const prisma = {
      attempt: {
        count: jest.fn().mockResolvedValue(1),
        aggregate: jest.fn().mockResolvedValue({ _sum: { correctCount: 12 } }),
      },
      registration: { count: jest.fn().mockResolvedValue(1) },
    };
    const config = {
      get: jest.fn(async (key: string) =>
        key === 'features.flags'
          ? { dailyMissions: true }
          : {
              missions: [
                { id: 'login', type: 'DAILY_LOGIN', target: 1, xp: 5, titleEn: 'Login', titleHi: 'लॉगिन', active: true },
                { id: 'one-test', type: 'COMPLETE_TESTS', target: 1, xp: 20, titleEn: 'Test', titleHi: 'टेस्ट', active: true },
              ],
            },
      ),
    };
    const xp = { award: jest.fn() };
    const notifications = { event: jest.fn() };
    const game = { missionCompleted: jest.fn() };

    const missionsSvc = new MissionsService(prisma as never, config as never, xp as never, notifications as never, game as never);
    const list = await missionsSvc.readOnlyForUser('u1');
    expect(list).toHaveLength(2);
    expect(list.every((m) => m.done)).toBe(true);
    expect(xp.award).not.toHaveBeenCalled();
    expect(game.missionCompleted).not.toHaveBeenCalled();
    expect(notifications.event).not.toHaveBeenCalled();
  });

  it('builds strictly grounded context with no fabricated results and uses readOnlyForUser only', async () => {
    const missionsMock = {
      readOnlyForUser: jest.fn().mockResolvedValue([]),
      forUser: jest.fn().mockRejectedValue(new Error('forUser must NEVER be called from getContext')),
    };
    const prisma = {
      user: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'u1',
          displayName: 'Asha Sharma',
          language: 'HI',
          audience: 'EXAM',
          classLevel: null,
          dateOfBirth: null,
          guardianConsent: false,
          onboardedAt: new Date(),
          referredById: null,
          email: 'asha@example.com',
          firebaseUid: 'fb1',
          authProvider: 'GOOGLE',
          xp: 120,
          streakDays: 3,
          dailyGoalQuestions: 25,
          duelRating: 1280,
          duelWins: 2,
          duelLosses: 1,
          duelDraws: 0,
          duelStreak: 1,
          referralCode: 'TWASHA99',
          lastActiveOn: null,
        }),
        count: jest.fn().mockResolvedValue(2),
      },
      userExam: { findMany: jest.fn().mockResolvedValue([{ exam: { id: 'e1', nameEn: 'SSC CGL', nameHi: 'एसएससी सीजीएल' } }]) },
      attemptAnswer: { count: jest.fn().mockResolvedValue(0) },
      attempt: { findFirst: jest.fn().mockResolvedValue(null), groupBy: jest.fn().mockResolvedValue([]) },
      enrollment: { findFirst: jest.fn().mockResolvedValue(null) },
      tournament: { count: jest.fn().mockResolvedValue(1), findMany: jest.fn().mockResolvedValue([]) },
      registration: { findMany: jest.fn().mockResolvedValue([]) },
      banner: { findMany: jest.fn().mockResolvedValue([]) },
      wallet: { findUnique: jest.fn().mockResolvedValue({ purchased: 20, earned: 30, held: 5, frozen: false, frozenReason: null }) },
      coinPack: { findFirst: jest.fn().mockResolvedValue({ id: 'p1', titleEn: 'Starter', titleHi: null, coins: 500, bonusCoins: 50, pricePaise: 5000 }) },
      duelOffer: { findFirst: jest.fn().mockResolvedValue(null) },
      referralCommission: { aggregate: jest.fn().mockResolvedValue({ _sum: { coinsAwarded: 15 } }) },
      supportTicket: { findMany: jest.fn().mockResolvedValue([]) },
      faq: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const config = {
      get: jest.fn(async (key: string) => {
        if (key === 'gamification.coins') return { xpPerLevel: 100 };
        if (key === 'wallet.settings') return { enabled: true, automaticCoinGrantsEnabled: true, topUpEnabled: true, redemptionsEnabled: true, upiPayoutsEnabled: false, coinValuePaise: 10 };
        if (key === 'referral.settings') return { enabled: true, tierAPercent: 3, tierBPercent: 2, tierCPercent: 1, signupBonusCoins: 50, referrerSignupBonusCoins: 25 };
        if (key === 'duels.settings') return { tiers: [{ name: 'Bronze', nameHi: 'कांस्य', minRating: 0, color: '#B45309' }, { name: 'Silver', nameHi: 'रजत', minRating: 1250, color: '#94A3B8' }] };
        if (key === 'duels.paid') return { enabled: true };
        if (key === 'features.flags') return { duels: true, tournaments: true };
        if (key === 'support.contact') return { ticketsEnabled: true, email: 'help@testwise.local', hoursEn: '9-6', hoursHi: '9-6' };
        return {};
      }),
    };
    const attempts = {
      // Notice: subject accuracy is 88% (>= 80%), so weakSubject MUST be null!
      analytics: jest.fn().mockResolvedValue({
        testsTaken: 0,
        averageAccuracy: 88,
        questionsAnswered: 25,
        subjects: [{ id: 's1', nameEn: 'Reasoning', nameHi: null, accuracy: 88, correct: 22, attempted: 25 }],
        trend: [],
      }),
      mistakes: jest.fn().mockResolvedValue([]),
    };
    const notifications = {
      unreadCount: jest.fn().mockResolvedValue(1),
      inbox: jest.fn().mockResolvedValue([{ id: 'n1', read: false, category: 'TOURNAMENTS', titleEn: 'Contest tomorrow', titleHi: null, bodyEn: 'Private details omitted', bodyHi: null, link: '/arena', createdAt: '2026-11-30T00:00:00.000Z' }]),
    };

    const svc = new PetService(prisma as never, config as never, attempts as never, notifications as never, missionsMock as never);
    const ctx = await svc.getContext('u1');
    expect(missionsMock.readOnlyForUser).toHaveBeenCalledWith('u1');
    expect(missionsMock.forUser).not.toHaveBeenCalled();
    expect(ctx.user.firstName).toBe('Asha');
    expect(ctx.user.level).toBe(2);
    expect(ctx.user.dobSet).toBe(false);
    expect(ctx.user.onboarded).toBe(true);
    expect(ctx.user.emailVerified).toBe(true);
    expect(ctx.user.referredByClaimed).toBe(false);
    expect(ctx.learning.testsCompleted).toBe(0);
    expect(ctx.learning.weakSubject).toBeNull();
    expect(ctx.learning.weakSubjects).toEqual([]);
    expect(ctx.learning.lastScorePercent).toBeNull();
    expect(ctx.notifications.unreadCount).toBe(1);
    expect(Object.keys(ctx.notifications.recentUnread[0])).not.toContain('bodyEn');
    expect(ctx.wallet.availableCoins).toBe(50);
    expect(ctx.wallet.heldCoins).toBe(5);
    expect(ctx.referral.enabled).toBe(true);
    expect(ctx.referral.code).toBe('TWASHA99');
    expect(ctx.referral.shareUrl).toBe('/join?ref=TWASHA99');
    expect(ctx.referral.canClaimInviteCode).toBe(true);
    expect(ctx.duels.tierName).toBe('Silver');
    expect(ctx.duels.losses).toBe(1);
    expect(ctx.rewardedAds?.available).toBe(false);
    expect(ctx.promotionAuth?.authorized).toBe(false);
    expect(ctx.companionEnabled).toBe(true);
    expect(ctx.configDigest).toHaveLength(16);
    expect(ctx.runtimeSettings?.enabled).toBe(true);
  });

  it('enriches multi-domain context slices accurately (minor SCHOOL, discount events, bookmarks, expiring enrollments, tournaments, duels, wallet bonus omission)', async () => {
    const now = new Date();
    const soon = new Date(now.getTime() + 2 * 86_400_000);
    const prisma = {
      user: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'u-school',
          displayName: 'Kabir Verma',
          language: 'EN',
          audience: 'SCHOOL',
          classLevel: 10,
          dateOfBirth: null, // SCHOOL without DOB must be treated as minor!
          guardianConsent: false,
          onboardedAt: new Date(),
          referredById: 'ref-parent',
          email: 'kabir@example.com',
          firebaseUid: null,
          authProvider: 'PASSWORD',
          xp: 450,
          streakDays: 5,
          dailyGoalQuestions: 25,
          duelRating: 1300,
          duelWins: 3,
          duelLosses: 2,
          duelDraws: 1,
          duelStreak: 2,
          referralCode: 'TWKABIR',
          lastActiveOn: now,
        }),
        findMany: jest
          .fn()
          .mockResolvedValueOnce([{ id: 'f1', onboardedAt: null }, { id: 'f2', onboardedAt: now }]) // Tier A (1 pending, 1 onboarded)
          .mockResolvedValueOnce([{ id: 'f3' }]) // Tier B
          .mockResolvedValueOnce([{ id: 'f4' }]), // Tier C
      },
      userExam: { findMany: jest.fn().mockResolvedValue([{ exam: { id: 'ex1', nameEn: 'CBSE 10', nameHi: null } }]) },
      attemptAnswer: {
        count: jest.fn().mockResolvedValue(15),
        findMany: jest.fn().mockResolvedValue([
          { questionId: 'q1', isCorrect: false },
          { questionId: 'q2', isCorrect: false },
          { questionId: 'q3', isCorrect: true },
        ]),
      },
      question: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'q1', topic: { id: 'top1', nameEn: 'Quadratic Equations', nameHi: null }, subject: { nameEn: 'Maths' } },
          { id: 'q2', topic: { id: 'top1', nameEn: 'Quadratic Equations', nameHi: null }, subject: { nameEn: 'Maths' } },
          { id: 'q3', topic: { id: 'top2', nameEn: 'Optics', nameHi: null }, subject: { nameEn: 'Physics' } },
        ]),
      },
      attempt: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'att-open',
          deadlineAt: soon,
          paper: { questions: [{ id: 'q1' }, { id: 'q2' }] },
          _count: { answers: 1 },
          test: { titleEn: 'Mock 1', titleHi: null },
          tournament: null,
        }),
        count: jest.fn().mockResolvedValue(2),
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'att-done',
            score: 72,
            maxScore: 100,
            correctCount: 18,
            wrongCount: 7,
            skippedCount: 0,
            submittedAt: now,
            test: { titleEn: 'Mock 0', titleHi: null },
            tournament: null,
          },
        ]),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      enrollment: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([
          { seriesId: 's-owned', expiresAt: soon, series: { slug: 'owned-slug', titleEn: 'Owned Series', status: 'PUBLISHED' } },
        ]),
      },
      testSeries: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 's-rec',
            slug: 'cbse-master',
            titleEn: 'CBSE Master',
            titleHi: null,
            examId: 'ex1',
            pricePaise: 10000,
            mrpPaise: 15000,
            exam: { nameEn: 'CBSE 10', nameHi: null },
            tests: [{ freePreview: true }, { freePreview: false }],
          },
        ]),
      },
      storeDiscountEvent: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'ev1',
            slug: 'monsoon-sale',
            titleEn: 'Monsoon Sale',
            titleHi: null,
            badgeEn: '30% OFF',
            badgeHi: null,
            scopeType: 'ALL',
            examId: null,
            discountType: 'PERCENT',
            percentOff: 30,
            amountOffPaise: null,
            stackWithCoupon: false,
            priority: 10,
            endsAt: soon,
            items: [],
          },
        ]),
      },
      coupon: {
        findMany: jest.fn().mockResolvedValue([
          { code: 'SAVE50', percentOff: null, amountOffPaise: 500, maxUses: 100, usedCount: 10, endsAt: soon },
        ]),
      },
      seriesBookmark: {
        findMany: jest.fn().mockResolvedValue([
          { series: { id: 's-rec', slug: 'cbse-master', titleEn: 'CBSE Master', pricePaise: 10000, examId: 'ex1', status: 'PUBLISHED' } },
        ]),
      },
      seriesView: {
        findMany: jest.fn().mockResolvedValue([
          { series: { id: 's-rec', slug: 'cbse-master', titleEn: 'CBSE Master', pricePaise: 10000, examId: 'ex1', status: 'PUBLISHED' } },
        ]),
      },
      tournament: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([
          {
            slug: 'pro-olympiad',
            examId: 'ex1',
            titleEn: 'Pro Olympiad',
            titleHi: null,
            status: 'REG_OPEN',
            format: 'RANKED',
            entryMode: 'PAID',
            entryFeePaise: 500,
            prizePoolPaise: 50000,
            prizeTiers: [],
            maxParticipants: 100,
            registrationClosesAt: soon,
            startsAt: soon,
            endsAt: soon,
            questionCount: 20,
            durationMinutes: 30,
            proctorMode: 'AI',
            eligibility: { requiresVerifiedEmail: false },
            rulesEn: 'Fair play',
            rulesHi: null,
            _count: { registrations: 25 }, // CONFIRMED + active PENDING_PAYMENT
          },
        ]),
      },
      registration: { findMany: jest.fn().mockResolvedValue([]) },
      banner: { findMany: jest.fn().mockResolvedValue([]) },
      wallet: { findUnique: jest.fn().mockResolvedValue({ purchased: 0, earned: 100, held: 20, frozen: false, frozenReason: null }) },
      walletTxn: {
        findUnique: jest.fn().mockResolvedValue(null),
        aggregate: jest.fn().mockResolvedValue({ _sum: { earnedDelta: 30 } }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      coinPack: {
        findFirst: jest.fn().mockResolvedValue({ id: 'p1', titleEn: 'Starter', titleHi: null, coins: 100, bonusCoins: 50, pricePaise: 1000 }),
        findMany: jest.fn().mockResolvedValue([{ id: 'p1', titleEn: 'Starter', titleHi: null, coins: 100, bonusCoins: 50, pricePaise: 1000, badgeEn: null, badgeHi: null }]),
      },
      order: { findMany: jest.fn().mockResolvedValue([]) },
      duelOffer: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'do1',
            titleEn: 'Quick Coin Duel',
            titleHi: null,
            entryCoins: 20,
            prizeCoins: 36,
            questionCount: 5,
            eligibility: {},
            rooms: [
              { id: 'rm1', status: 'OPEN', playerAId: null, playerBId: null, duelId: null },
              { id: 'rm2', status: 'WAITING', playerAId: 'other', playerBId: null, duelId: null },
            ],
          },
        ]),
      },
      duel: { count: jest.fn().mockResolvedValue(2) },
      redemption: { count: jest.fn().mockResolvedValue(1) },
      rewardItem: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'rw-upi', kind: 'UPI_CASH', titleEn: 'Rs 50 UPI', titleHi: null, coinCost: 500, stock: null, allowPurchasedCoins: false },
          { id: 'rw-vouch', kind: 'VOUCHER', titleEn: 'Book Voucher', titleHi: null, coinCost: 200, stock: null, allowPurchasedCoins: true },
        ]),
      },
      voucherCode: {
        groupBy: jest
          .fn()
          .mockResolvedValueOnce([{ rewardId: 'rw-vouch', _count: { _all: 5 } }])
          .mockResolvedValueOnce([{ rewardId: 'rw-vouch', _count: { _all: 3 } }]),
      },
      referralCommission: { aggregate: jest.fn().mockResolvedValue({ _sum: { coinsAwarded: 40 } }) },
      supportTicket: { findMany: jest.fn().mockResolvedValue([]) },
      faq: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const config = {
      get: jest.fn(async (key: string) => {
        if (key === 'gamification.coins') {
          return {
            enabled: true,
            xpPerLevel: 100,
            dailyRewards: [10, 15, 20, 25, 30, 40, 50],
            streakMilestones: [{ days: 3, coins: 25 }, { days: 7, coins: 100 }],
            missionCoins: 10,
            dailyEarnCap: 100,
          };
        }
        if (key === 'wallet.settings') {
          return {
            enabled: true,
            automaticCoinGrantsEnabled: false, // Must omit pack bonusCoins!
            minorTopUpAllowed: false,
            topUpEnabled: true,
            redemptionsEnabled: true,
            upiPayoutsEnabled: false,
            coinValuePaise: 10,
            minRedemptionCoins: 50,
            maxRedemptionsPerDay: 3,
            maxTopUpPaisePerDay: 100_000,
          };
        }
        if (key === 'policy.age') return { adultAge: 18, minorPaidEntryAllowed: false, minorRequiresGuardianConsent: true };
        if (key === 'policy.money') return { paidEntryEnabled: true, cashRewardsEnabled: false };
        if (key === 'duels.settings') return { tiers: [{ name: 'Bronze', nameHi: 'कांस्य', minRating: 0, color: '#B45309' }] };
        if (key === 'duels.paid') return { enabled: true, minorsAllowed: false, maxEntriesPerDay: 10, maxEntryCoinsPerDay: 200 };
        if (key === 'features.flags') return { store: true, tournaments: true, duels: true };
        if (key === 'referral.settings') return { enabled: true, tierAPercent: 3, tierBPercent: 2, tierCPercent: 1 };
        if (key === 'support.contact') return { ticketsEnabled: true, email: 'help@testwise.local', hoursEn: '9-6', hoursHi: '9-6' };
        return {};
      }),
    };

    const svc = new PetService(
      prisma as never,
      config as never,
      {
        analytics: jest.fn().mockResolvedValue({
          testsTaken: 3,
          averageAccuracy: 74,
          questionsAnswered: 50,
          subjects: [{ id: 'sub1', nameEn: 'Maths', nameHi: null, accuracy: 65, correct: 13, attempted: 20 }],
          trend: [{ attemptId: 'att-done', percent: 72, submittedAt: now.toISOString() }],
        }),
        mistakes: jest.fn().mockResolvedValue([{}]),
      } as never,
      { unreadCount: jest.fn().mockResolvedValue(0), inbox: jest.fn().mockResolvedValue([]) } as never,
      { readOnlyForUser: jest.fn().mockResolvedValue([{ id: 'm1', titleEn: 'Login', titleHi: null, target: 1, progress: 1, xp: 5, done: true }]) } as never,
    );

    const ctx = await svc.getContext('u-school');
    expect(ctx.user.isMinor).toBe(true); // SCHOOL with null DOB!
    expect(ctx.user.minorTopUpAllowed).toBe(false);
    expect(ctx.user.referredByClaimed).toBe(true);
    expect(ctx.learning.openAttemptsCount).toBe(2);
    expect(ctx.learning.unfinishedAttempt?.deadlineAt).toBe(soon.toISOString());
    expect(ctx.learning.weakTopics?.[0]?.nameEn).toBe('Quadratic Equations');
    expect(ctx.learning.recentAttempts).toHaveLength(1);
    expect(ctx.competitions.featuredContests[0].seatsLeft).toBe(75);
    expect(ctx.competitions.featuredContests[0].eligible).toBe(false);
    expect(ctx.competitions.featuredContests[0].proctorMode).toBe('AI');
    expect(ctx.duels.openRoomsTotal).toBe(1);
    expect(ctx.duels.waitingRoomsTotal).toBe(1);
    expect(ctx.duels.pendingFriendInvites).toBe(2);
    expect(ctx.duels.eligibleForPaid).toBe(false);
    expect(ctx.wallet.heldCoins).toBe(20);
    expect(ctx.wallet.pendingRedemptionsCount).toBe(1);
    expect(ctx.wallet.cheapestPack?.bonusCoins).toBe(0); // Omitted when automaticCoinGrantsEnabled=false
    expect(ctx.commerce?.packs[0].bonusCoins).toBe(0);
    expect(ctx.commerce?.recommendedSeries[0].basePricePaise).toBe(10000);
    expect(ctx.commerce?.recommendedSeries[0].pricePaise).toBe(7000); // 30% Monsoon Sale!
    expect(ctx.commerce?.recommendedSeries[0].activeDiscountEventSlug).toBe('monsoon-sale');
    expect(ctx.commerce?.activeDiscountEvents?.[0].seriesCount).toBe(1);
    expect(ctx.commerce?.activeCoupons?.[0].stackWithCoupon).toBe(false);
    expect(ctx.commerce?.bookmarkedSeries?.[0].pricePaise).toBe(7000);
    expect(ctx.commerce?.recentlyViewedSeries?.[0].pricePaise).toBe(7000);
    expect(ctx.commerce?.expiringEnrollments?.[0].slug).toBe('owned-slug');
    expect(ctx.commerce?.nextReward?.id).toBe('rw-vouch'); // UPI_CASH gated off!
    expect(ctx.commerce?.nextReward?.allowPurchasedCoins).toBe(true);
    expect(ctx.dailyRewards?.earnedTodayCoins).toBe(30);
    expect(ctx.dailyRewards?.dailyEarnCap).toBe(100);
    expect(ctx.dailyRewards?.milestones).toEqual([
      { days: 3, coins: 25, reached: true },
      { days: 7, coins: 100, reached: false },
    ]);
    expect(ctx.referral.totalFriends).toBe(4); // 2 Tier A + 1 Tier B + 1 Tier C
    expect(ctx.referral.pendingFriends).toBe(1);
    expect(ctx.referral.qualifiedFriends).toBe(3);
    expect(ctx.referral.canClaimInviteCode).toBe(false);
  });

  it('authorizes active campaigns with route matching, priority sort before slice, PetState dismissals, and PetDelivery caps', async () => {
    const campCfg = {
      ...PET_DEFAULT_CONFIG,
      promotionsEnabled: true,
      maxPromotionsPerDay: 2,
      maxPromotionsPerSession: 1,
      campaigns: [
        {
          id: 'camp-low',
          name: 'Low priority',
          type: 'topup_conversion' as const,
          enabled: true,
          status: 'ACTIVE' as const,
          priority: 10,
          targetSegments: ['active_free_learner' as const],
          routes: ['/arena'], // Wrong route for /home!
          titleEn: 'Low',
          titleHi: 'कम',
          bodyEn: 'Low priority campaign',
          bodyHi: 'कम प्राथमिकता',
          ctaLabelEn: 'Go',
          ctaLabelHi: 'जाएँ',
          actionId: 'SHOW_TOPUP_OPTIONS' as const,
          actionRoute: '/wallet/topup',
          linkedPackId: 'p1',
          linkedSeriesSlug: '',
          linkedTournamentSlug: '',
          linkedBannerId: '',
          couponCode: '',
          minBalanceCoins: null,
          maxBalanceCoins: null,
          startsAt: null,
          endsAt: null,
          cooldownSeconds: 3600,
          maxImpressionsPerDay: 1,
          maxImpressionsPerSession: 1,
          hideAfterDismissals: 2,
          variantAWeight: 100,
        },
        {
          id: 'camp-topup',
          name: 'Topup boost',
          type: 'topup_conversion' as const,
          enabled: true,
          status: 'ACTIVE' as const,
          priority: 25,
          targetSegments: ['active_free_learner' as const],
          routes: ['/home'],
          titleEn: 'Starter Coins',
          titleHi: 'कॉइन पैक',
          bodyEn: 'Check starter coin pack terms in Wallet.',
          bodyHi: 'वॉलेट में शुरुआती कॉइन पैक देखें।',
          ctaLabelEn: 'See packs',
          ctaLabelHi: 'पैक देखें',
          actionId: 'SHOW_TOPUP_OPTIONS' as const,
          actionRoute: '/wallet/topup',
          linkedPackId: 'p1',
          linkedSeriesSlug: '',
          linkedTournamentSlug: '',
          linkedBannerId: '',
          couponCode: '',
          minBalanceCoins: null,
          maxBalanceCoins: null,
          startsAt: null,
          endsAt: null,
          cooldownSeconds: 3600,
          maxImpressionsPerDay: 1,
          maxImpressionsPerSession: 1,
          hideAfterDismissals: 2,
          variantAWeight: 100,
        },
      ],
    };

    const makePrisma = (opts: { dob: Date | null; optedOut?: boolean; paused?: boolean; dismissals?: Record<string, number> }) => ({
      user: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'u2',
          displayName: 'Vikram Singh',
          language: 'EN',
          audience: 'EXAM',
          classLevel: null,
          dateOfBirth: opts.dob,
          createdAt: new Date(Date.now() - 10 * 86400_000),
          xp: 350,
          streakDays: 3,
          dailyGoalQuestions: 25,
          duelRating: 1200,
          duelWins: 1,
          duelStreak: 0,
          referralCode: 'TWVIK1',
          lastActiveOn: new Date(),
        }),
        count: jest.fn().mockResolvedValue(0),
      },
      userExam: { findMany: jest.fn().mockResolvedValue([]) },
      petPreference: { findUnique: jest.fn().mockResolvedValue({ hidden: Boolean(opts.optedOut), paused: Boolean(opts.paused) }) },
      petState: {
        findUnique: jest.fn().mockResolvedValue({
          userId: 'u2',
          sessionsCount: 3,
          lastRoute: '/home',
          dismissalCounts: opts.dismissals ?? {},
          updatedAt: new Date(),
        }),
        upsert: jest.fn().mockResolvedValue({}),
      },
      attemptAnswer: { count: jest.fn().mockResolvedValue(10) },
      attempt: { findFirst: jest.fn().mockResolvedValue(null), groupBy: jest.fn().mockResolvedValue([]) },
      enrollment: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
      tournament: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
      registration: { findMany: jest.fn().mockResolvedValue([]) },
      testSeries: { findMany: jest.fn().mockResolvedValue([]) },
      banner: { findMany: jest.fn().mockResolvedValue([]) },
      wallet: { findUnique: jest.fn().mockResolvedValue({ purchased: 0, earned: 25 }) },
      coinPack: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
      order: { findMany: jest.fn().mockResolvedValue([]) },
      walletTxn: { findUnique: jest.fn().mockResolvedValue(null) },
      duelOffer: { findFirst: jest.fn().mockResolvedValue(null) },
      referralCommission: { aggregate: jest.fn().mockResolvedValue({ _sum: { coinsAwarded: 0 } }) },
      supportTicket: { findMany: jest.fn().mockResolvedValue([]) },
      faq: { findMany: jest.fn().mockResolvedValue([]) },
      petEvent: { findMany: jest.fn().mockResolvedValue([]) },
    });

    const config = {
      get: jest.fn(async (key: string) => {
        if (key === 'pet.published') return campCfg;
        if (key === 'policy.age') return { adultAge: 18, minorPaidEntryAllowed: false };
        if (key === 'gamification.coins') return { enabled: true, xpPerLevel: 100, dailyRewards: [10, 15, 20, 25, 30, 40, 50] };
        if (key === 'wallet.settings') return { enabled: true, automaticCoinGrantsEnabled: true, topUpEnabled: true, redemptionsEnabled: true, upiPayoutsEnabled: false, coinValuePaise: 10 };
        if (key === 'referral.settings') return { enabled: true, tierAPercent: 3, tierBPercent: 2, tierCPercent: 1, signupBonusCoins: 50, referrerSignupBonusCoins: 25, minWithdrawalForCommissionPaise: 25000 };
        if (key === 'duels.settings') return { tiers: [{ name: 'Bronze', nameHi: 'कांस्य', minRating: 0, color: '#B45309' }] };
        if (key === 'duels.paid') return { enabled: true };
        if (key === 'features.flags') return { duels: true, tournaments: true };
        if (key === 'support.contact') return { ticketsEnabled: true, email: 'help@testwise.local', hoursEn: '9-6', hoursHi: '9-6' };
        return {};
      }),
    };
    const attempts = { analytics: jest.fn().mockResolvedValue({ testsTaken: 4, averageAccuracy: 78, questionsAnswered: 80, subjects: [], trend: [] }), mistakes: jest.fn().mockResolvedValue([]) };
    const notifications = { unreadCount: jest.fn().mockResolvedValue(0), inbox: jest.fn().mockResolvedValue([]) };
    const missions = { readOnlyForUser: jest.fn().mockResolvedValue([]) };

    // Adult free active learner on /home gets camp-topup (camp-low filtered out by route /arena)
    const adultCtx = await new PetService(makePrisma({ dob: new Date('1999-01-01') }) as never, config as never, attempts as never, notifications as never, missions as never).getContext('u2', '/home', 'sess-1');
    expect(adultCtx.promotionAuth?.authorized).toBe(true);
    expect(adultCtx.promotionAuth?.campaigns.map((c) => c.id)).toEqual(['camp-topup']);

    // Persistent dismissal in PetState suppresses campaign even after midnight!
    const dismissedCtx = await new PetService(makePrisma({ dob: new Date('1999-01-01'), dismissals: { 'camp-topup': 2 } }) as never, config as never, attempts as never, notifications as never, missions as never).getContext('u2', '/home', 'sess-1');
    expect(dismissedCtx.promotionAuth?.campaigns).toEqual([]);

    // Paused user short-circuits companionEnabled=false, empty ads & campaigns
    const pausedCtx = await new PetService(makePrisma({ dob: new Date('1999-01-01'), paused: true }) as never, config as never, attempts as never, notifications as never, missions as never).getContext('u2', '/home');
    expect(pausedCtx.companionEnabled).toBe(false);
    expect(pausedCtx.promotions.ads).toEqual([]);
    expect(pausedCtx.promotionAuth?.authorized).toBe(false);

    // Minor account cannot receive SHOW_TOPUP_OPTIONS campaign
    const minorCtx = await new PetService(makePrisma({ dob: new Date(Date.now() - 15 * 365 * 86400_000) }) as never, config as never, attempts as never, notifications as never, missions as never).getContext('u2', '/home');
    expect(minorCtx.user.isMinor).toBe(true);
    expect(minorCtx.promotionAuth?.campaigns).toEqual([]);

    // Opted-out user is denied promotional authorization
    const optedCtx = await new PetService(makePrisma({ dob: new Date('1999-01-01'), optedOut: true }) as never, config as never, attempts as never, notifications as never, missions as never).getContext('u2', '/home');
    expect(optedCtx.promotionAuth?.authorized).toBe(false);
    expect(optedCtx.promotionAuth?.reason).toBe('user_opt_out');
  });

  it('enforces server-side PetDelivery caps and updates persistent PetState dismissalCounts', async () => {
    const now = new Date();
    const prisma = {
      petPreference: { findUnique: jest.fn().mockResolvedValue({ hidden: false, paused: false, promotionsDisabled: false }) },
      petState: {
        findUnique: jest
          .fn()
          .mockResolvedValueOnce({ userId: 'u1', dismissalCounts: {}, lastProactiveAt: null, suppressedUntil: null })
          .mockResolvedValueOnce({ userId: 'u1', dismissalCounts: {}, lastProactiveAt: null, suppressedUntil: null })
          .mockResolvedValueOnce({ userId: 'u1', dismissalCounts: { c1: 1 }, lastProactiveAt: null, suppressedUntil: null }),
        upsert: jest.fn().mockResolvedValue({}),
      },
      petDelivery: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([]) // first shown allowed
          .mockResolvedValueOnce([{ id: 'd1', sourceKind: 'campaign', sourceId: 'c1', sessionId: 'sess-1', shownAt: now }]) // session cap reached!
          .mockResolvedValueOnce([]),
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'd1', sourceKind: 'campaign', sourceId: 'c1' }),
        create: jest.fn().mockResolvedValue({ id: 'd1' }),
        update: jest.fn().mockResolvedValue({ id: 'd1' }),
      },
    };
    const config = {
      get: jest.fn().mockResolvedValue({
        ...PET_DEFAULT_CONFIG,
        enabled: true,
        promotionsEnabled: true,
        maxPromotionsPerDay: 2,
        maxPromotionsPerSession: 1,
        quietAfterDismissals: 2,
      }),
    };

    const svc = new PetService(prisma as never, config as never, {} as never, {} as never, {} as never);
    const controller = new PetController(svc);

    const ok = await controller.delivery({ id: 'u1' } as never, {
      action: 'shown',
      sourceKind: 'campaign',
      sourceId: 'c1',
      route: '/home',
      sessionId: 'sess-1',
    });
    expect(ok).toEqual({ ok: true, allowed: true, deliveryId: 'd1' });

    const capped = await controller.delivery({ id: 'u1' } as never, {
      action: 'shown',
      sourceKind: 'campaign',
      sourceId: 'c1',
      route: '/home',
      sessionId: 'sess-1',
    });
    expect(capped).toEqual({ ok: false, allowed: false, reason: 'session_promo_cap', deliveryId: null });
    expect(prisma.petDelivery.create).toHaveBeenCalledTimes(1);

    const dismissed = await controller.delivery({ id: 'u1' } as never, {
      action: 'dismiss',
      sourceKind: 'campaign',
      sourceId: 'c1',
      route: '/home',
      sessionId: 'sess-1',
      deliveryId: 'd1',
    });
    expect(dismissed).toMatchObject({ ok: true, allowed: true, dismissalCounts: { c1: 2 } });
    expect(prisma.petState.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          dismissalCounts: { c1: 2 },
        }),
      }),
    );
  });

  it('locks down student intelligence endpoints with 403 and hardens POST /v1/pet/analytics/batch against reward/psychology spoofing', async () => {
    const prisma = {
      petPreference: { findUnique: jest.fn().mockResolvedValue({ telemetryConsent: true }) },
      petEvent: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      collectiveLearningModel: { findFirst: jest.fn(), update: jest.fn(), create: jest.fn() },
      userPsychologyProfile: { findUnique: jest.fn(), upsert: jest.fn() },
    };
    const svc = new PetService(prisma as never, {} as never, {} as never, {} as never, {} as never);
    const controller = new PetController(svc);

    expect(() => controller.collectiveModel()).toThrow(ForbiddenException);
    expect(() => controller.psychology({ id: 'u1' } as never)).toThrow(ForbiddenException);
    expect(() => controller.updatePsychology({ id: 'u1' } as never, { competitiveness: 0.99 })).toThrow(ForbiddenException);

    // ZodPipe rejects conversion / revenue event types
    const pipe = new ZodPipe(analyticsBatchSchema);
    expect(() =>
      pipe.transform({
        events: [{ eventType: 'conversion', route: '/wallet/topup', actionId: 'SHOW_TOPUP_OPTIONS' }],
      }),
    ).toThrow(BadRequestException);

    // Even if client passes spoofed reward, revenuePaise, or userPsychology directly to service,
    // CollectiveLearningModel and UserPsychologyProfile are NEVER touched!
    const batchRes = await svc.recordAnalyticsBatch('u1', {
      sessionId: 'sess-1',
      events: [
        {
          eventType: 'click',
          route: '/home',
          actionId: 'SHOW_TOPUP_OPTIONS',
          campaignId: 'c1',
          variantId: 'A',
          deliveryId: 'd1',
          reward: 999,
          revenuePaise: 500_000,
          userPsychology: { segments: ['whale'] },
        },
        {
          eventType: 'conversion', // ignored even if called directly bypassing pipe
          route: '/wallet/topup',
          reward: 999,
        },
      ],
    });
    expect(batchRes).toEqual({ ok: true, inserted: 1, banditUpdated: 0 });
    expect(prisma.collectiveLearningModel.update).not.toHaveBeenCalled();
    expect(prisma.userPsychologyProfile.upsert).not.toHaveBeenCalled();
    const insertedMeta = prisma.petEvent.createMany.mock.calls[0][0].data[0].meta;
    expect(insertedMeta).not.toHaveProperty('reward');
    expect(insertedMeta).not.toHaveProperty('revenuePaise');
    expect(insertedMeta).not.toHaveProperty('userPsychology');
  });

  it('reconciles PetAttribution idempotently, separates cash INR vs coin spend, and fixes refunded math', async () => {
    const tShown = new Date(Date.now() - 4 * 3600_000);
    const tClicked = new Date(Date.now() - 3 * 3600_000);
    const tOrder = new Date(Date.now() - 2 * 3600_000);

    const deliveries = [
      { id: 'del-1', userId: 'u1', sourceKind: 'campaign', sourceId: 'c1', variantId: 'A', shownAt: tShown, clickedAt: tClicked, dismissedAt: null },
    ];
    const orders = [
      // Cash topup PAID (10,000 paise)
      { id: 'ord-cash', userId: 'u1', kind: 'COIN_TOPUP', status: 'PAID', provider: 'RAZORPAY', amountPaise: 10000, paidAt: tOrder, createdAt: tOrder, refunds: [] },
      // Cash series PAID then REFUNDED (2,000 paise -> grossPaise MUST ALSO include 2,000!)
      { id: 'ord-ref', userId: 'u1', kind: 'SERIES_PURCHASE', status: 'REFUNDED', provider: 'RAZORPAY', amountPaise: 2000, paidAt: tOrder, createdAt: tOrder, refunds: [{ amountPaise: 2000 }] },
      // Coin spend order (must NOT double-count as cash INR; tracked in coinAmount!)
      { id: 'ord-coins', userId: 'u1', kind: 'SERIES_PURCHASE', status: 'PAID', provider: 'COINS', amountPaise: 5000, paidAt: tOrder, createdAt: tOrder, refunds: [] },
    ];
    const storedAttributions: {
      id: string;
      userId: string;
      deliveryId: string;
      sourceKind: string;
      sourceId: string;
      variantId: string | null;
      conversionKind: string;
      refId: string;
      grossPaise: number;
      cashPaise: number;
      coinAmount: number;
      refundedPaise: number;
      gatewayFeePaise: number;
      attributionType: string;
      attributedAt: Date;
    }[] = [];

    const prisma = {
      petDelivery: { findMany: jest.fn().mockResolvedValue(deliveries) },
      petAttribution: {
        findMany: jest.fn(async () => storedAttributions),
        createMany: jest.fn(async ({ data }: { data: typeof storedAttributions }) => {
          for (const row of data) {
            if (!storedAttributions.some((x) => x.conversionKind === row.conversionKind && x.refId === row.refId)) {
              storedAttributions.push({ ...row, id: `attr-${storedAttributions.length + 1}` });
            }
          }
          return { count: data.length };
        }),
        update: jest.fn(),
      },
      order: { findMany: jest.fn().mockResolvedValue(orders) },
      registration: { findMany: jest.fn().mockResolvedValue([]) },
      duelRoom: { findMany: jest.fn().mockResolvedValue([]) },
      duel: { findMany: jest.fn().mockResolvedValue([]) },
      attempt: { findMany: jest.fn().mockResolvedValue([]) },
      referralCommission: {
        findMany: jest.fn().mockResolvedValue([]),
        aggregate: jest.fn().mockResolvedValue({ _sum: { coinsAwarded: 0 } }),
      },
      petEvent: {
        groupBy: jest.fn().mockResolvedValue([{ event: 'silence_chosen', experiment: 'companion-v1', _count: { _all: 2 } }]),
        findMany: jest.fn().mockResolvedValue([
          { id: 'e1', userId: 'u1', event: 'silence_chosen', route: '/home', experiment: 'companion-v1', meta: { reason: 'protected_route' }, createdAt: tShown },
          { id: 'e2', userId: 'u1', event: 'silence_chosen', route: '/home', experiment: 'companion-v1', meta: { reason: 'protected_route' }, createdAt: tShown },
        ]),
      },
      petTutorialHistory: { groupBy: jest.fn().mockResolvedValue([]) },
      petPreference: { count: jest.fn().mockResolvedValue(1) },
    };
    const config = {
      get: jest.fn(async (key: string) => {
        if (key === 'payments.policy') return { gatewayFeePercent: 2 };
        if (key === 'wallet.settings') return { coinValuePaise: 10 };
        return {};
      }),
    };

    const svc = new PetService(prisma as never, config as never, {} as never, {} as never, {} as never);
    // Run analytics twice -> second run must be idempotent!
    const analytics = await svc.getAnalytics();
    await svc.syncRecentAttributions();
    expect(storedAttributions).toHaveLength(3);

    expect(analytics.silenceReasons).toEqual([{ reason: 'protected_route', count: 2 }]);
    const c1 = analytics.campaigns.find((c) => c.campaignId === 'c1')!;
    // Gross INR = 10000 + 2000 = 12000 (coin order 5000 paise NOT counted in INR!), refunded = 2000, fees = 240
    expect(c1.grossRevenuePaise).toBe(12000);
    expect(c1.cashRevenuePaise).toBe(12000);
    expect(c1.coinSpendAmount).toBe(500);
    expect(c1.refundedPaise).toBe(2000);
    expect(c1.gatewayFeesPaise).toBe(240);
    expect(c1.netContributionPaise).toBe(9760);
    expect(c1.clickThroughConversions).toBe(3);
  });

  it('supports admin kill-switch, audited collective retrain, and strictly read-only PII-safe simulation', async () => {
    const now = new Date();
    const storedModel = {
      id: 'clm-1',
      version: 1,
      status: 'active',
      sampleCount: 2,
      explorationRate: 0.1,
      arms: {
        'SHOW_TOPUP_OPTIONS:default': {
          pulls: 1,
          rewards: 0.3,
          avgReward: 0.3,
          ucb: 1.5,
          impressions: 1,
          clicks: 1,
          conversions: 0,
          dismissals: 0,
          revenuePaise: 0,
          context: '/home',
          action: 'SHOW_TOPUP_OPTIONS',
        },
      },
      segmentStats: {
        active_free_learner: {
          samples: 2,
          impressions: 1,
          clicks: 1,
          conversions: 0,
          dismissals: 0,
          revenuePaise: 0,
          ctr: 1,
          cvr: 0,
          actions: { SHOW_TOPUP_OPTIONS: { impressions: 1, clicks: 1, conversions: 0, dismissals: 0, revenuePaise: 0, cvr: 0 } },
        },
      },
      trainedAt: now,
    };
    const collectiveLearningModel = {
      findFirst: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(null),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      create: jest.fn().mockResolvedValue(storedModel),
    };
    const petStateUpsert = jest.fn();
    const expAssignmentUpsert = jest.fn();
    const prisma = {
      collectiveLearningModel,
      petEvent: {
        findMany: jest.fn().mockResolvedValue([
          { userId: 'u1', event: 'campaign_impression', route: '/home', experiment: 'companion-v1', meta: { actionId: 'SHOW_TOPUP_OPTIONS', segment: 'active_free_learner' }, createdAt: now },
          { userId: 'u1', event: 'campaign_clicked', route: '/home', experiment: 'companion-v1', meta: { actionId: 'SHOW_TOPUP_OPTIONS', segment: 'active_free_learner' }, createdAt: now },
        ]),
      },
      userPsychologyProfile: { findMany: jest.fn().mockResolvedValue([]) },
      order: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn(async (fn: (tx: { collectiveLearningModel: typeof collectiveLearningModel }) => Promise<unknown>) =>
        fn({ collectiveLearningModel }),
      ),
      // For simulate(userId):
      user: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'u-sim',
          displayName: 'Secret Name',
          email: 'secret@example.com',
          language: 'EN',
          audience: 'EXAM',
          classLevel: null,
          dateOfBirth: new Date('1998-01-01'),
          xp: 300,
          streakDays: 2,
          dailyGoalQuestions: 25,
          duelRating: 1200,
          duelWins: 0,
          duelStreak: 0,
          referralCode: 'TWSIM',
          lastActiveOn: now,
        }),
        count: jest.fn().mockResolvedValue(0),
      },
      userExam: { findMany: jest.fn().mockResolvedValue([]) },
      petPreference: { findUnique: jest.fn().mockResolvedValue({ hidden: false, paused: false }) },
      petState: { findUnique: jest.fn().mockResolvedValue({ sessionsCount: 1, dismissalCounts: {} }), upsert: petStateUpsert },
      petExperimentAssignment: { findMany: jest.fn().mockResolvedValue([]), upsert: expAssignmentUpsert },
      attemptAnswer: { count: jest.fn().mockResolvedValue(0) },
      attempt: { findFirst: jest.fn().mockResolvedValue(null), groupBy: jest.fn().mockResolvedValue([]) },
      enrollment: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
      tournament: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
      registration: { findMany: jest.fn().mockResolvedValue([]) },
      testSeries: { findMany: jest.fn().mockResolvedValue([]) },
      banner: { findMany: jest.fn().mockResolvedValue([]) },
      wallet: { findUnique: jest.fn().mockResolvedValue({ purchased: 0, earned: 50 }) },
      coinPack: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
      duelOffer: { findFirst: jest.fn().mockResolvedValue(null) },
      referralCommission: { aggregate: jest.fn().mockResolvedValue({ _sum: { coinsAwarded: 0 } }) },
      supportTicket: { findMany: jest.fn().mockResolvedValue([]) },
      faq: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const config = {
      get: jest.fn(async (key: string) => {
        if (key === 'pet.published' || key === 'pet.draft') {
          return {
            ...PET_DEFAULT_CONFIG,
            experiments: [
              {
                id: 'exp-1',
                name: 'Exp 1',
                hypothesis: 'Test',
                status: 'RUNNING',
                trafficAllocation: 1,
                variants: [
                  { id: 'control', name: 'Control', weight: 0.5, config: {} },
                  { id: 'treat', name: 'Treatment', weight: 0.5, config: {} },
                ],
                targetSegments: [],
                targetRoutes: [],
                primaryMetric: 'conversion_rate',
                secondaryMetrics: [],
                minimumDetectableEffect: 0.05,
                confidenceLevel: 0.95,
                statisticalTest: 'bayesian',
                startedAt: null,
                endedAt: null,
                createdAt: now.toISOString(),
                updatedAt: now.toISOString(),
              },
            ],
          };
        }
        if (key === 'gamification.coins') return { xpPerLevel: 100 };
        if (key === 'wallet.settings') return { enabled: true, coinValuePaise: 10 };
        if (key === 'duels.settings') return { tiers: [{ name: 'Bronze', nameHi: 'कांस्य', minRating: 0, color: '#B45309' }] };
        if (key === 'support.contact') return { ticketsEnabled: true, email: 'help@testwise.local', hoursEn: '9-6', hoursHi: '9-6' };
        return {};
      }),
      set: jest.fn().mockResolvedValue({}),
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const missions = { readOnlyForUser: jest.fn().mockResolvedValue([]), forUser: jest.fn() };

    const svc = new PetService(
      prisma as never,
      config as never,
      { analytics: jest.fn().mockResolvedValue({ testsTaken: 3, averageAccuracy: 75, questionsAnswered: 30, subjects: [], trend: [] }), mistakes: jest.fn().mockResolvedValue([]) } as never,
      { unreadCount: jest.fn().mockResolvedValue(0), inbox: jest.fn().mockResolvedValue([]) } as never,
      missions as never,
    );
    const adminController = new AdminPetController(svc, audit as never);

    const ks = await adminController.killSwitch(
      { target: 'companion', enabled: false, reason: 'Emergency maintenance' },
      { type: 'ADMIN', id: 'adm-1' },
    );
    expect(ks).toMatchObject({ ok: true, target: 'companion', enabled: false, after: { enabled: false } });
    expect(config.set).toHaveBeenCalledWith(
      'pet.published',
      expect.objectContaining({ enabled: false }),
      { type: 'ADMIN', id: 'adm-1' },
    );
    expect(audit.log).toHaveBeenCalledWith(
      { type: 'ADMIN', id: 'adm-1' },
      expect.objectContaining({ action: 'pet.kill_switch', entityType: 'AppConfig', entityId: 'pet.published' }),
    );

    const retrained = await adminController.retrainCollectiveModel({ type: 'ADMIN', id: 'adm-1' });
    expect(retrained.modelVersion).toBe(1);
    expect(audit.log).toHaveBeenCalledWith(
      { type: 'ADMIN', id: 'adm-1' },
      expect.objectContaining({ action: 'pet.collective_model.retrain' }),
    );

    const sim = await adminController.simulate({
      userId: 'u-sim',
      scenario: 'active_free',
      route: '/home',
      useDraft: true,
    });
    expect(petStateUpsert).not.toHaveBeenCalled();
    expect(expAssignmentUpsert).not.toHaveBeenCalled();
    expect(missions.forUser).not.toHaveBeenCalled();
    const traceStr = sim.decisionTrace.join(' ');
    expect(traceStr).not.toContain('Secret Name');
    expect(traceStr).not.toContain('secret@example.com');
    expect(traceStr).not.toContain('u-sim');
  });

  it('persists sticky PetExperimentAssignment, evaluates behaviorRules, and short-circuits when companion is disabled', async () => {
    const now = new Date();
    const expAssignmentUpsert = jest.fn().mockResolvedValue({});
    const makeCfg = (enabled: boolean) => ({
      ...PET_DEFAULT_CONFIG,
      enabled,
      promotionsEnabled: true,
      experiments: [
        {
          id: 'exp-sticky',
          name: 'Sticky Exp',
          hypothesis: 'Test',
          status: 'RUNNING',
          trafficAllocation: 1,
          variants: [
            { id: 'vA', name: 'A', weight: 0.5, config: {} },
            { id: 'vB', name: 'B', weight: 0.5, config: {} },
          ],
          targetSegments: [],
          targetRoutes: ['/home'],
          primaryMetric: 'conversion_rate',
          secondaryMetrics: [],
          minimumDetectableEffect: 0.05,
          confidenceLevel: 0.95,
          statisticalTest: 'bayesian',
          startedAt: null,
          endedAt: null,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        },
      ],
      behaviorRules: [
        {
          id: 'rule-home',
          name: 'Home rule',
          description: 'Matches /home',
          enabled: true,
          priority: 20,
          condition: { context: { route: '/home' } },
          action: { type: 'show_message' },
          cooldownHours: 24,
          triggers: 0,
          conversions: 0,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        },
      ],
    });
    const prisma = {
      user: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'u-exp',
          displayName: 'Neha Rao',
          language: 'EN',
          audience: 'EXAM',
          classLevel: null,
          dateOfBirth: new Date('1999-05-05'),
          xp: 300,
          streakDays: 2,
          dailyGoalQuestions: 25,
          duelRating: 1200,
          duelWins: 0,
          duelStreak: 0,
          referralCode: 'TWNEHA',
          lastActiveOn: now,
        }),
        count: jest.fn().mockResolvedValue(0),
      },
      userExam: { findMany: jest.fn().mockResolvedValue([]) },
      petPreference: { findUnique: jest.fn().mockResolvedValue({ hidden: false, paused: false }) },
      petState: { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn().mockResolvedValue({}) },
      petExperimentAssignment: { findMany: jest.fn().mockResolvedValue([]), upsert: expAssignmentUpsert },
      attemptAnswer: { count: jest.fn().mockResolvedValue(5) },
      attempt: { findFirst: jest.fn().mockResolvedValue(null), groupBy: jest.fn().mockResolvedValue([]) },
      enrollment: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
      tournament: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
      registration: { findMany: jest.fn().mockResolvedValue([]) },
      testSeries: { findMany: jest.fn().mockResolvedValue([]) },
      banner: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'b1',
            placement: 'HERO_CAROUSEL',
            tagEn: null,
            tagHi: null,
            titleEn: 'Promo',
            titleHi: null,
            subtitleEn: null,
            subtitleHi: null,
            ctaEn: null,
            ctaHi: null,
            linkType: 'NONE',
            linkTarget: null,
            active: true,
          },
        ]),
      },
      wallet: { findUnique: jest.fn().mockResolvedValue({ purchased: 0, earned: 20 }) },
      coinPack: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
      order: { findMany: jest.fn().mockResolvedValue([]) },
      walletTxn: { findUnique: jest.fn().mockResolvedValue(null) },
      duelOffer: { findFirst: jest.fn().mockResolvedValue(null) },
      referralCommission: { aggregate: jest.fn().mockResolvedValue({ _sum: { coinsAwarded: 0 } }) },
      supportTicket: { findMany: jest.fn().mockResolvedValue([]) },
      faq: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const configOn = {
      get: jest.fn(async (key: string) => {
        if (key === 'pet.published') return makeCfg(true);
        if (key === 'gamification.coins') return { xpPerLevel: 100 };
        if (key === 'wallet.settings') return { enabled: true, coinValuePaise: 10 };
        if (key === 'duels.settings') return { tiers: [{ name: 'Bronze', nameHi: 'कांस्य', minRating: 0, color: '#B45309' }] };
        if (key === 'support.contact') return { ticketsEnabled: true, email: 'help@testwise.local', hoursEn: '9-6', hoursHi: '9-6' };
        return {};
      }),
    };
    const svcOn = new PetService(
      prisma as never,
      configOn as never,
      { analytics: jest.fn().mockResolvedValue({ testsTaken: 2, averageAccuracy: 80, questionsAnswered: 20, subjects: [], trend: [] }), mistakes: jest.fn().mockResolvedValue([]) } as never,
      { unreadCount: jest.fn().mockResolvedValue(0), inbox: jest.fn().mockResolvedValue([]) } as never,
      { readOnlyForUser: jest.fn().mockResolvedValue([]) } as never,
    );
    const ctxOn = await svcOn.getContext('u-exp', '/home', 'sess-exp');
    expect(ctxOn.promotionAuth?.matchedRuleIds).toEqual(['rule-home']);
    expect(['vA', 'vB']).toContain(ctxOn.promotionAuth?.assignedVariants?.['exp-sticky']);
    expect(expAssignmentUpsert).toHaveBeenCalledTimes(1);

    const configOff = {
      get: jest.fn(async (key: string) => (key === 'pet.published' ? makeCfg(false) : configOn.get(key))),
    };
    const svcOff = new PetService(prisma as never, configOff as never, {} as never, {} as never, {} as never);
    const ctxOff = await svcOff.getContext('u-exp', '/home');
    expect(ctxOff.companionEnabled).toBe(false);
    expect(ctxOff.promotions.ads).toEqual([]);
    expect(ctxOff.promotionAuth?.authorized).toBe(false);
    expect(ctxOff.promotionAuth?.reason).toBe('companion_disabled');
  });

  it('attributes VIEW_24H conversions across Registration, DuelRoom, Attempt, and ReferralCommission and updates refunded orders', async () => {
    const tShown = new Date(Date.now() - 2 * 3600_000);
    const tConv = new Date(Date.now() - 3600_000);
    const updateMock = jest.fn().mockResolvedValue({});
    const createManyMock = jest.fn().mockResolvedValue({ count: 4 });
    const prisma = {
      petDelivery: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'del-view', userId: 'u-attr', sourceKind: 'campaign', sourceId: 'camp-view', variantId: 'B', shownAt: tShown, clickedAt: null },
        ]),
      },
      petAttribution: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'attr-ord-1', conversionKind: 'ORDER', refId: 'ord-1', refundedPaise: 0 },
        ]),
        createMany: createManyMock,
        update: updateMock,
      },
      order: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'ord-1', userId: 'u-attr', status: 'REFUNDED', provider: 'RAZORPAY', amountPaise: 4000, paidAt: tConv, createdAt: tConv, refunds: [{ amountPaise: 4000 }] },
        ]),
      },
      registration: { findMany: jest.fn().mockResolvedValue([{ id: 'reg-1', userId: 'u-attr', createdAt: tConv }]) },
      duelRoom: { findMany: jest.fn().mockResolvedValue([{ id: 'rm-1', cycle: 1, entryCoins: 25, playerAId: 'u-attr', playerBId: null, matchedAt: tConv, updatedAt: tConv }]) },
      duel: { findMany: jest.fn().mockResolvedValue([]) },
      attempt: { findMany: jest.fn().mockResolvedValue([{ id: 'att-1', userId: 'u-attr', submittedAt: tConv, startedAt: tConv }]) },
      referralCommission: { findMany: jest.fn().mockResolvedValue([{ id: 'rc-1', userId: 'u-attr', coinsAwarded: 10, createdAt: tConv }]) },
    };
    const config = {
      get: jest.fn(async (key: string) => (key === 'payments.policy' ? { gatewayFeePercent: 2 } : { coinValuePaise: 10 })),
    };

    const svc = new PetService(prisma as never, config as never, {} as never, {} as never, {} as never);
    const res = await svc.syncRecentAttributions();
    expect(res.synced).toBe(5);
    expect(updateMock).toHaveBeenCalledWith({ where: { id: 'attr-ord-1' }, data: { refundedPaise: 4000 } });
    const createdRows = createManyMock.mock.calls[0][0].data as { conversionKind: string; attributionType: string; coinAmount: number }[];
    expect(createdRows.map((r) => r.conversionKind).sort()).toEqual(['ATTEMPT', 'DUEL_ENTRY', 'REFERRAL_COMMISSION', 'REGISTRATION']);
    expect(createdRows.every((r) => r.attributionType === 'VIEW_24H')).toBe(true);
    expect(createdRows.find((r) => r.conversionKind === 'DUEL_ENTRY')?.coinAmount).toBe(25);
  });

  it('hydrates empirical UserPsychologyProfile and PetState topicInterests/abandonedFlows from server telemetry and domain tables', async () => {
    const now = new Date();
    const profileUpsert = jest.fn(async ({ create }: { create: Record<string, unknown> }) => ({ ...create, updatedAt: now }));
    const petStateUpsert = jest.fn().mockResolvedValue({});
    const makePrisma = (consent: boolean) => ({
      petPreference: { findUnique: jest.fn().mockResolvedValue({ personalizationConsent: consent }) },
      user: {
        findUnique: jest.fn().mockResolvedValue({
          xp: 650,
          streakDays: 6,
          duelRating: 1340,
          duelWins: 5,
          duelLosses: 2,
          duelDraws: 1,
          duelStreak: 2,
          totalActiveMs: BigInt(900_000),
          createdAt: new Date(now.getTime() - 20 * 86_400_000),
          lastActiveOn: now,
        }),
        count: jest.fn().mockResolvedValue(2),
      },
      userExam: { findMany: jest.fn().mockResolvedValue([{ exam: { id: 'ex1', slug: 'ssc-cgl', nameEn: 'SSC CGL' } }]) },
      userRouteStat: {
        findMany: jest.fn().mockResolvedValue([
          { route: '/store', visitCount: 4, totalActiveMs: BigInt(180_000), maxScrollDepth: 90, clickCount: 8, lastVisitedAt: now },
          { route: '/series/ssc-pro', visitCount: 3, totalActiveMs: BigInt(140_000), maxScrollDepth: 85, clickCount: 6, lastVisitedAt: now },
          { route: '/wallet/topup', visitCount: 2, totalActiveMs: BigInt(45_000), maxScrollDepth: 60, clickCount: 3, lastVisitedAt: now },
          { route: '/arena', visitCount: 5, totalActiveMs: BigInt(210_000), maxScrollDepth: 95, clickCount: 11, lastVisitedAt: now },
          { route: '/analysis', visitCount: 2, totalActiveMs: BigInt(70_000), maxScrollDepth: 80, clickCount: 3, lastVisitedAt: now },
          { route: '/mistakes', visitCount: 2, totalActiveMs: BigInt(65_000), maxScrollDepth: 85, clickCount: 4, lastVisitedAt: now },
          { route: '/wallet/referral', visitCount: 1, totalActiveMs: BigInt(30_000), maxScrollDepth: 75, clickCount: 2, lastVisitedAt: now },
        ]),
      },
      userElementStat: {
        findMany: jest.fn().mockResolvedValue([
          { route: '/store', elementId: 'store.quickFilters', clickCount: 4, lastClickedAt: now },
          { route: '/series/ssc-pro', elementId: 'series.bookmark', clickCount: 2, lastClickedAt: now },
          { route: '/series/ssc-pro', elementId: 'series.coupon', clickCount: 2, lastClickedAt: now },
          { route: '/arena', elementId: 'duel.find', clickCount: 3, lastClickedAt: now },
          { route: '/arena', elementId: 'coin.offers', clickCount: 2, lastClickedAt: now },
          { route: '/wallet/topup', elementId: 'wallet.topup.packs', clickCount: 3, lastClickedAt: now },
          { route: '/wallet/referral', elementId: 'referral.share', clickCount: 2, lastClickedAt: now },
        ]),
      },
      userTelemetryEvent: {
        findMany: jest.fn().mockResolvedValue([
          { eventType: 'search', route: '/store', durationMs: null, meta: { searchQuery: 'quant' }, createdAt: now },
          { eventType: 'filter', route: '/store', durationMs: null, meta: { tab: 'series' }, createdAt: now },
          { eventType: 'funnel_step', route: '/wallet/topup', durationMs: null, meta: { funnelName: 'topup', funnelStep: 'checkout_cancel' }, createdAt: now },
          { eventType: 'page_dwell', route: '/arena', durationMs: 42_000, meta: { activeMs: 42_000 }, createdAt: now },
        ]),
      },
      attempt: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'att-1', status: 'SUBMITTED', score: 80, maxScore: 100, accuracy: 80, startedAt: now, submittedAt: now, test: { exam: { slug: 'ssc-cgl' } } },
          { id: 'att-2', status: 'IN_PROGRESS', deadlineAt: new Date(Date.now() + 3600_000), startedAt: now, test: { exam: { slug: 'ssc-cgl' } } },
        ]),
      },
      attemptAnswer: {
        findMany: jest.fn().mockResolvedValue([
          { questionId: 'q1', isCorrect: false, timeSpentSec: 45, changeCount: 2 },
          { questionId: 'q2', isCorrect: true, timeSpentSec: 30, changeCount: 0 },
        ]),
      },
      question: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'q1', subject: { slug: 'maths', nameEn: 'Maths' }, topic: { slug: 'algebra', nameEn: 'Algebra' }, exam: { slug: 'ssc-cgl' } },
          { id: 'q2', subject: { slug: 'reasoning', nameEn: 'Reasoning' }, topic: { slug: 'puzzles', nameEn: 'Puzzles' }, exam: { slug: 'ssc-cgl' } },
        ]),
      },
      order: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'o1', kind: 'SERIES_PURCHASE', status: 'REFUNDED', provider: 'RAZORPAY', amountPaise: 4900, createdAt: now },
          { id: 'o2', kind: 'COIN_TOPUP', status: 'FAILED', provider: 'RAZORPAY', amountPaise: 1000, createdAt: now },
        ]),
      },
      duel: { findMany: jest.fn().mockResolvedValue([{ id: 'd1', mode: 'RANKED', status: 'FINISHED', winner: 'A', playerAId: 'u-emp', createdAt: now }]) },
      duelRoom: { findMany: jest.fn().mockResolvedValue([{ id: 'rm1', status: 'WAITING', entryCoins: 20, updatedAt: now }]) },
      registration: { findMany: jest.fn().mockResolvedValue([{ id: 'reg1', status: 'CONFIRMED', createdAt: now, tournament: { slug: 'ssc-open', entryMode: 'FREE' } }]) },
      referralCommission: { findMany: jest.fn().mockResolvedValue([{ id: 'rc1', coinsAwarded: 25, createdAt: now }]) },
      seriesView: { findMany: jest.fn().mockResolvedValue([{ seriesId: 's1', viewedAt: now, series: { slug: 'ssc-pro', exam: { slug: 'ssc-cgl' } } }]) },
      petDelivery: { findMany: jest.fn().mockResolvedValue([{ id: 'pd1', sourceId: 'camp1', actionId: 'SHOW_TEST_SERIES', route: '/store', shownAt: now, clickedAt: now, dismissedAt: null }]) },
      petEvent: { findMany: jest.fn().mockResolvedValue([{ event: 'campaign_clicked', route: '/store', createdAt: now }]) },
      petState: { findUnique: jest.fn().mockResolvedValue({ topicInterests: {}, abandonedFlows: {} }), upsert: petStateUpsert },
      userPsychologyProfile: { upsert: profileUpsert },
    });

    const svc = new PetService(makePrisma(true) as never, {} as never, {} as never, {} as never, {} as never);
    const prof = await svc.hydrateUserPsychology('u-emp');
    expect(prof).not.toBeNull();
    expect(prof!.competitiveness).toBeGreaterThan(0.5);
    expect(prof!.conscientiousness).toBeGreaterThan(0.4);
    expect(prof!.lossAversion).toBeGreaterThan(0.5);
    expect(prof!.sampleCount).toBeGreaterThan(10);
    expect(prof!.confidence).toBeGreaterThan(0.5);
    expect((prof!.features as { preferredRoutes: string[] }).preferredRoutes).toContain('/arena');
    expect((prof!.features as { avgDwellSec: number }).avgDwellSec).toBeGreaterThan(0);
    expect((prof!.features as { funnelPropensities: Record<string, number> }).funnelPropensities.topup).toBeGreaterThan(0.3);
    expect(typeof (prof!.features as { preferredIstHour: number }).preferredIstHour).toBe('number');
    expect(profileUpsert).toHaveBeenCalledTimes(1);
    expect(petStateUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u-emp' },
        update: expect.objectContaining({
          topicInterests: expect.objectContaining({ 'ssc-cgl': expect.any(Number), maths: expect.any(Number), algebra: expect.any(Number) }),
          abandonedFlows: expect.objectContaining({
            topup: expect.objectContaining({ count: expect.any(Number) }),
            practice: expect.objectContaining({ count: expect.any(Number) }),
            coin_duel: expect.objectContaining({ count: expect.any(Number) }),
          }),
        }),
      }),
    );

    // Respects personalizationConsent: false (never upserts!)
    const optedOutProfileUpsert = jest.fn();
    const optedOutSvc = new PetService(
      { ...makePrisma(false), userPsychologyProfile: { upsert: optedOutProfileUpsert } } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    expect(await optedOutSvc.hydrateUserPsychology('u-optout')).toBeNull();
    expect(optedOutProfileUpsert).not.toHaveBeenCalled();
  });

  it('trains collective model via /train & /retrain with PetDelivery outcomes, optimalTiming, canonical segments, element drivers, and psychology summary', async () => {
    const tShown = new Date(Date.now() - 86_400_000);
    tShown.setUTCHours(13, 30, 0, 0); // 19:00 IST (within 30d window on any date)
    const tClick = new Date(tShown.getTime() + 60_000); // 19:01 IST
    const tBounce = new Date(tClick.getTime() + 2_000); // rapid <3s bounce!
    const tOrder = new Date(tShown.getTime() + 30 * 60_000); // 19:30 IST
    let createdPayload: Record<string, unknown> | null = null;

    const deliveryUpdate = jest.fn().mockResolvedValue({});
    const collectiveLearningModel = {
      findFirst: jest.fn(async ({ where }: { where?: { status?: string } } = {}) => {
        if (where?.status === 'active' && createdPayload) return createdPayload;
        return { version: 1, trainedAt: tOrder };
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        createdPayload = { id: 'clm-2', ...data };
        return createdPayload;
      }),
    };

    const prisma = {
      collectiveLearningModel,
      $transaction: jest.fn(async (fn: (tx: { collectiveLearningModel: typeof collectiveLearningModel }) => Promise<unknown>) =>
        fn({ collectiveLearningModel }),
      ),
      petPreference: { findMany: jest.fn().mockResolvedValue([]) },
      user: {
        findUnique: jest.fn().mockResolvedValue({
          xp: 200,
          streakDays: 3,
          duelRating: 1220,
          duelWins: 1,
          duelLosses: 0,
          duelDraws: 0,
          duelStreak: 1,
          totalActiveMs: BigInt(240_000),
          createdAt: tShown,
          lastActiveOn: tOrder,
        }),
        count: jest.fn().mockResolvedValue(1),
      },
      userExam: { findMany: jest.fn().mockResolvedValue([]) },
      userPsychologyProfile: {
        upsert: jest.fn().mockResolvedValue({ userId: 'u1', segment: 'topup_explorer', persona: 'achiever', updatedAt: tOrder }),
        findMany: jest.fn().mockResolvedValue([
          {
            userId: 'u1',
            openness: 0.6,
            conscientiousness: 0.7,
            extraversion: 0.5,
            agreeableness: 0.6,
            neuroticism: 0.3,
            competitiveness: 0.8,
            lossAversion: 0.4,
            instantGratification: 0.7,
            segment: 'topup_explorer',
            persona: 'competitor',
            confidence: 0.85,
            sampleCount: 18,
          },
        ]),
      },
      petState: { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn().mockResolvedValue({}) },
      userTelemetryEvent: {
        findMany: jest.fn().mockResolvedValue([
          { userId: 'u1', eventType: 'click', route: '/wallet/topup', elementId: 'wallet.topup.packs', elementTag: 'button', elementText: 'Add Coins', durationMs: null, meta: null, createdAt: tClick },
          { userId: 'u1', eventType: 'page_dwell', route: '/store', elementId: null, durationMs: 1800, meta: { activeMs: 1800 }, createdAt: tBounce },
        ]),
      },
      visitorSession: { findMany: jest.fn().mockResolvedValue([{ userId: 'u1' }]) },
      userRouteStat: {
        findMany: jest.fn().mockResolvedValue([
          { userId: 'u1', route: '/wallet/topup', visitCount: 3, totalActiveMs: BigInt(90_000), clickCount: 4, lastVisitedAt: tClick },
        ]),
      },
      userElementStat: {
        findMany: jest.fn().mockResolvedValue([
          { userId: 'u1', route: '/wallet/topup', elementId: 'wallet.topup.packs', elementTag: 'button', label: 'Add Coins', clickCount: 5, lastClickedAt: tClick },
        ]),
      },
      petDelivery: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'del-topup', userId: 'u1', sourceKind: 'campaign', sourceId: 'camp-topup', variantId: 'A', actionId: 'SHOW_TOPUP_OPTIONS', route: '/wallet/topup', shownAt: tShown, clickedAt: tClick, dismissedAt: null, outcomeKind: null },
          { id: 'del-bounce', userId: 'u1', sourceKind: 'campaign', sourceId: 'camp-series', variantId: 'A', actionId: 'SHOW_TEST_SERIES', route: '/store', shownAt: tClick, clickedAt: null, dismissedAt: null, outcomeKind: null },
        ]),
        update: deliveryUpdate,
      },
      petAttribution: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'attr-1', userId: 'u1', deliveryId: 'del-topup', sourceKind: 'campaign', sourceId: 'camp-topup', variantId: 'A', conversionKind: 'ORDER', refId: 'ord-1', grossPaise: 10000, cashPaise: 10000, coinAmount: 0, refundedPaise: 0, gatewayFeePaise: 200, attributionType: 'CLICK_72H', attributedAt: tOrder },
        ]),
        createMany: jest.fn(),
        update: jest.fn(),
      },
      order: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'ord-1', userId: 'u1', kind: 'COIN_TOPUP', status: 'PAID', provider: 'RAZORPAY', amountPaise: 10000, paidAt: tOrder, createdAt: tOrder, refunds: [] },
        ]),
      },
      duelRoom: { findMany: jest.fn().mockResolvedValue([]) },
      duel: { findMany: jest.fn().mockResolvedValue([]) },
      registration: { findMany: jest.fn().mockResolvedValue([]) },
      attempt: { findMany: jest.fn().mockResolvedValue([]) },
      attemptAnswer: { findMany: jest.fn().mockResolvedValue([]) },
      referralCommission: { findMany: jest.fn().mockResolvedValue([]) },
      seriesView: { findMany: jest.fn().mockResolvedValue([]) },
      petEvent: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const config = {
      get: jest.fn(async (key: string) => {
        if (key === 'payments.policy') return { gatewayFeePercent: 2 };
        if (key === 'wallet.settings') return { coinValuePaise: 10 };
        if (key === 'pet.published') return { ...PET_DEFAULT_CONFIG, collectiveLearning: { ...PET_DEFAULT_CONFIG.collectiveLearning, enabled: true, explorationRate: 0.12 } };
        return {};
      }),
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const svc = new PetService(prisma as never, config as never, {} as never, {} as never, {} as never);
    const adminCtrl = new AdminPetController(svc, audit as never);

    const trained = await adminCtrl.trainCollectiveModel({ type: 'ADMIN', id: 'adm-train' });
    expect(trained.modelVersion).toBe(2);
    expect(trained.arms['SHOW_TOPUP_OPTIONS:A']).toBeDefined();
    expect(trained.arms['topup:A']).toBeDefined();
    expect(trained.arms['topup:A'].revenuePaise).toBe(9800); // 10000 - 200 gateway fee!
    expect(trained.arms['series_purchase:A'].rewards).toBeLessThan(0); // rapid <3s bounce penalty!
    expect(deliveryUpdate).toHaveBeenCalledWith({
      where: { id: 'del-topup' },
      data: { outcomeKind: 'ORDER', outcomeRefId: 'ord-1' },
    });
    expect(Object.keys(trained.optimalTiming)).toContain('topup');
    expect((trained.optimalTiming as Record<string, { hours: number[]; frequencyPerDay: number }>).topup.hours).toContain(19);
    expect(trained.segmentResponseRates.topup_explorer.topup).toBe(1);
    expect(trained.trainingSummary).toMatchObject({
      usersProfiled: 1,
      telemetryEventsProcessed: 2,
      dwellRoutesAnalyzed: 1,
      elementSignalsAnalyzed: 1,
      deliveriesProcessed: 2,
      attributionsProcessed: 1,
      previousVersion: 1,
    });
    expect((trained.trainingSummary?.elementConversionDrivers as { elementId: string; funnel: string }[])[0]).toMatchObject({
      elementId: 'wallet.topup.packs',
      funnel: 'topup',
    });

    // GET /v1/admin/pet/collective-model preserves optimalTiming & trainingSummary cleanly
    const fetched = await adminCtrl.collectiveModel();
    expect(fetched.segmentStats).not.toHaveProperty('__trainingMeta');
    expect(fetched.optimalTiming).toEqual(trained.optimalTiming);
    expect(fetched.trainingSummary?.usersProfiled).toBe(1);

    // GET /v1/admin/pet/psychology-summary includes traitMeans, segmentCounts, hydratedUsers, lastTrainedAt
    const summary = await adminCtrl.psychologySummary();
    expect(summary.segmentCounts).toEqual({ topup_explorer: 1 });
    expect(summary.traitMeans.competitiveness).toBe(0.8);
    expect(summary.hydratedUsers).toBe(1);
    expect(summary.lastTrainedAt).toBe(trained.trainedAt);
    expect(audit.log).toHaveBeenCalledWith(
      { type: 'ADMIN', id: 'adm-train' },
      expect.objectContaining({ action: 'pet.collective_model.train' }),
    );

    const retrained = await adminCtrl.retrainCollectiveModel({ type: 'ADMIN', id: 'adm-retrain' });
    expect(retrained.trainingSummary?.reason).toBe('manual_retrain');
    expect(audit.log).toHaveBeenCalledWith(
      { type: 'ADMIN', id: 'adm-retrain' },
      expect.objectContaining({ action: 'pet.collective_model.retrain' }),
    );
  });

  it('delivers closed-loop server intelligenceHints across all 7 funnels with minor/suppression safety and zero wallet mutations', async () => {
    const now = new Date();
    const soon = new Date(now.getTime() + 90 * 60_000);
    const staleDate = new Date(now.getTime() - 12 * 3600_000);
    const missionsMock = {
      readOnlyForUser: jest.fn().mockResolvedValue([]),
      forUser: jest.fn().mockRejectedValue(new Error('forUser must NEVER be called from getContext')),
    };
    const walletUpdate = jest.fn();
    const walletTxnCreate = jest.fn();

    const makeContextPrisma = (isMinorAccount: boolean, hiddenOptOut = false) => ({
      user: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'u-7f',
          displayName: 'Riya Kapoor',
          language: 'EN',
          audience: isMinorAccount ? 'SCHOOL' : 'EXAM',
          classLevel: isMinorAccount ? 10 : null,
          dateOfBirth: isMinorAccount ? null : new Date('1998-04-12'),
          guardianConsent: false,
          onboardedAt: now,
          referredById: null,
          email: 'riya@example.com',
          firebaseUid: 'fb-riya',
          authProvider: 'GOOGLE',
          createdAt: new Date(now.getTime() - 15 * 86_400_000),
          xp: 520,
          streakDays: 4,
          dailyGoalQuestions: 25,
          duelRating: 1320,
          duelWins: 4,
          duelLosses: 1,
          duelDraws: 0,
          duelStreak: 2,
          referralCode: 'TWRIYA',
          lastActiveOn: now,
          totalActiveMs: BigInt(600_000),
        }),
        findUnique: jest.fn().mockResolvedValue({
          xp: 520,
          streakDays: 4,
          duelRating: 1320,
          duelWins: 4,
          duelLosses: 1,
          duelDraws: 0,
          duelStreak: 2,
          totalActiveMs: BigInt(600_000),
          createdAt: new Date(now.getTime() - 15 * 86_400_000),
          lastActiveOn: now,
        }),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(1),
      },
      userExam: { findMany: jest.fn().mockResolvedValue([{ exam: { id: 'ex1', slug: 'ssc-cgl', nameEn: 'SSC CGL', nameHi: null } }]) },
      petPreference: {
        findUnique: jest.fn().mockResolvedValue({
          hidden: hiddenOptOut,
          paused: false,
          promotionsDisabled: false,
          personalizationConsent: true,
          telemetryConsent: true,
        }),
      },
      petState: {
        findUnique: jest.fn().mockResolvedValue({
          userId: 'u-7f',
          sessionsCount: 3,
          lastRoute: '/store',
          dismissalCounts: {},
          topicInterests: {},
          abandonedFlows: { topup: { count: 1, lastRoute: '/wallet/topup' } },
          updatedAt: now,
        }),
        upsert: jest.fn().mockResolvedValue({}),
      },
      userPsychologyProfile: {
        findUnique: jest.fn().mockResolvedValue({
          userId: 'u-7f',
          openness: 0.65,
          conscientiousness: 0.72,
          extraversion: 0.58,
          agreeableness: 0.62,
          neuroticism: 0.22,
          competitiveness: 0.81,
          lossAversion: 0.55,
          instantGratification: 0.68,
          segment: 'active_free_learner',
          persona: 'competitor',
          confidence: 0.8,
          sampleCount: 15,
          features: { preferredIstHour: 19, funnelPropensities: { topup: 0.7, series_purchase: 0.8 } },
          updatedAt: staleDate, // >6h triggers safe stale hydration!
        }),
        upsert: jest.fn().mockResolvedValue({
          userId: 'u-7f',
          openness: 0.7,
          conscientiousness: 0.75,
          extraversion: 0.6,
          agreeableness: 0.65,
          neuroticism: 0.25,
          competitiveness: 0.82,
          lossAversion: 0.5,
          instantGratification: 0.7,
          segment: 'active_free_learner',
          persona: 'competitor',
          confidence: 0.85,
          sampleCount: 20,
          features: { preferredIstHour: 19, funnelPropensities: { topup: 0.75, series_purchase: 0.82 } },
          updatedAt: now,
        }),
      },
      collectiveLearningModel: {
        findFirst: jest.fn().mockResolvedValue({
          version: 3,
          status: 'active',
          sampleCount: 120,
          explorationRate: 0.1,
          arms: { 'series_purchase:A': { pulls: 20, rewards: 16, avgReward: 0.8, ucb: 1.4, impressions: 20, clicks: 12, conversions: 6, dismissals: 0, revenuePaise: 50000, context: 'series_purchase', action: 'series_purchase' } },
          segmentStats: {
            active_free_learner: { samples: 20, impressions: 20, clicks: 12, conversions: 6, dismissals: 0, revenuePaise: 50000, ctr: 0.6, cvr: 0.3, actions: { series_purchase: { impressions: 20, clicks: 12, conversions: 6, dismissals: 0, revenuePaise: 50000, cvr: 0.3 } } },
            __trainingMeta: { optimalTiming: { series_purchase: { hours: [19], daysOfWeek: [0, 6], frequencyPerDay: 2 } }, trainingSummary: { usersProfiled: 10, telemetryEventsProcessed: 50, dwellRoutesAnalyzed: 12, elementSignalsAnalyzed: 8, deliveriesProcessed: 20, attributionsProcessed: 6, previousVersion: 2, topFunnels: [], elementConversionDrivers: [] } },
          },
          trainedAt: now,
        }),
      },
      userRouteStat: {
        findMany: jest.fn().mockResolvedValue([
          { route: '/store', visitCount: 4, totalActiveMs: BigInt(120_000), maxScrollDepth: 90, clickCount: 5, lastVisitedAt: now },
        ]),
      },
      userElementStat: { findMany: jest.fn().mockResolvedValue([]) },
      userTelemetryEvent: { findMany: jest.fn().mockResolvedValue([]) },
      attemptAnswer: { count: jest.fn().mockResolvedValue(12), findMany: jest.fn().mockResolvedValue([]) },
      attempt: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]), groupBy: jest.fn().mockResolvedValue([]) },
      enrollment: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
      testSeries: {
        findMany: jest.fn().mockResolvedValue([
          { id: 's1', slug: 'ssc-master', titleEn: 'SSC Master', titleHi: null, examId: 'ex1', pricePaise: 9900, mrpPaise: 14900, exam: { nameEn: 'SSC CGL', nameHi: null }, tests: [{ freePreview: true }, { freePreview: false }] },
        ]),
      },
      storeDiscountEvent: { findMany: jest.fn().mockResolvedValue([]) },
      coupon: { findMany: jest.fn().mockResolvedValue([{ code: 'SAVE10', percentOff: 10, amountOffPaise: null, maxUses: 100, usedCount: 5, endsAt: soon }]) },
      seriesBookmark: { findMany: jest.fn().mockResolvedValue([]) },
      seriesView: { findMany: jest.fn().mockResolvedValue([]) },
      tournament: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([
          { slug: 'ssc-sprint', examId: 'ex1', titleEn: 'SSC Sprint', titleHi: null, status: 'REG_OPEN', format: 'RANKED', entryMode: 'PAID', entryFeePaise: 300, prizePoolPaise: 10000, prizeTiers: [], maxParticipants: 100, registrationClosesAt: soon, startsAt: soon, endsAt: soon, questionCount: 20, durationMinutes: 20, proctorMode: 'OFF', eligibility: {}, rulesEn: 'Fair', rulesHi: null, _count: { registrations: 10 } },
        ]),
      },
      registration: { findMany: jest.fn().mockResolvedValue([]) },
      banner: { findMany: jest.fn().mockResolvedValue([]) },
      wallet: { findUnique: jest.fn().mockResolvedValue({ purchased: 10, earned: 10, held: 0, frozen: false, frozenReason: null }), update: walletUpdate },
      walletTxn: { findUnique: jest.fn().mockResolvedValue(null), aggregate: jest.fn().mockResolvedValue({ _sum: { earnedDelta: 10 } }), findMany: jest.fn().mockResolvedValue([]), create: walletTxnCreate },
      coinPack: {
        findFirst: jest.fn().mockResolvedValue({ id: 'p1', titleEn: 'Starter Pack', titleHi: null, coins: 100, bonusCoins: 20, pricePaise: 1000 }),
        findMany: jest.fn().mockResolvedValue([{ id: 'p1', titleEn: 'Starter Pack', titleHi: null, coins: 100, bonusCoins: 20, pricePaise: 1000, badgeEn: null, badgeHi: null }]),
      },
      order: { findMany: jest.fn().mockResolvedValue([]) },
      duelOffer: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'do1', titleEn: 'Coin Arena', titleHi: null, entryCoins: 50, prizeCoins: 90, questionCount: 5, eligibility: {}, rooms: [{ id: 'rm1', status: 'OPEN', playerAId: null, playerBId: null, duelId: null }] },
        ]),
      },
      duel: { count: jest.fn().mockResolvedValue(1), findMany: jest.fn().mockResolvedValue([]) },
      duelRoom: { findMany: jest.fn().mockResolvedValue([]) },
      redemption: { count: jest.fn().mockResolvedValue(0) },
      rewardItem: { findMany: jest.fn().mockResolvedValue([]) },
      referralCommission: { aggregate: jest.fn().mockResolvedValue({ _sum: { coinsAwarded: 25 } }), findMany: jest.fn().mockResolvedValue([]) },
      supportTicket: { findMany: jest.fn().mockResolvedValue([]) },
      faq: { findMany: jest.fn().mockResolvedValue([]) },
      petDelivery: { findMany: jest.fn().mockResolvedValue([]) },
      petEvent: { findMany: jest.fn().mockResolvedValue([]) },
      petExperimentAssignment: { findMany: jest.fn().mockResolvedValue([]), upsert: jest.fn() },
    });

    const petCfg = {
      ...PET_DEFAULT_CONFIG,
      promotionsEnabled: true,
      psychologyProfiling: { ...PET_DEFAULT_CONFIG.psychologyProfiling, enabled: true },
      collectiveLearning: { ...PET_DEFAULT_CONFIG.collectiveLearning, enabled: true },
      revenueOptimization: { ...PET_DEFAULT_CONFIG.revenueOptimization, enabled: true },
      messageTemplates: [
        {
          id: 'tpl-series',
          name: 'SSC Series Deal',
          category: 'series' as const,
          variants: [{ id: 'v1', textEn: 'Unlock SSC Master today.', textHi: 'आज SSC मास्टर अनलॉक करें।', animation: 'Pointing_Left' as const, actionLabelEn: 'Inspect', actionLabelHi: 'देखें', actionRoute: '/series/ssc-master', weight: 100, impressions: 0, clicks: 0, conversions: 0, revenue: 0 }],
          variables: [],
          conditions: [],
          priority: 40,
          cooldownHours: 24,
          targetSegments: [],
          targetRoutes: ['/store'],
          enabled: true,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        },
      ],
      revenueCampaigns: [
        {
          id: 'rev-series-1',
          name: 'Rev Series Boost',
          type: 'series_purchase' as const,
          status: 'ACTIVE' as const,
          priority: 45,
          targetSegments: ['active_free_learner' as const],
          targetRoutes: ['/store'],
          triggers: [{ event: 'page_visit', conditions: [] }],
          messageTemplates: ['tpl-series'],
          revenueTarget: { action: 'series_purchase' as const, minExpectedRevenue: 50, conversionTarget: 0.2 },
          startsAt: null,
          endsAt: null,
          cooldownSeconds: 3600,
          maxImpressionsPerDay: 2,
          maxImpressionsPerSession: 1,
          hideAfterDismissals: 2,
          variantWeights: { v1: 100 },
          impressions: 0,
          clicks: 0,
          conversions: 0,
          revenue: 0,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        },
      ],
    };

    const config = {
      get: jest.fn(async (key: string) => {
        if (key === 'pet.published') return petCfg;
        if (key === 'gamification.coins') return { enabled: true, xpPerLevel: 100 };
        if (key === 'wallet.settings') return { enabled: true, automaticCoinGrantsEnabled: true, topUpEnabled: true, redemptionsEnabled: true, minorTopUpAllowed: false, coinValuePaise: 10 };
        if (key === 'policy.age') return { adultAge: 18, minorPaidEntryAllowed: false };
        if (key === 'policy.money') return { paidEntryEnabled: true, cashRewardsEnabled: false };
        if (key === 'duels.settings') return { tiers: [{ name: 'Bronze', nameHi: 'कांस्य', minRating: 0, color: '#B45309' }] };
        if (key === 'duels.paid') return { enabled: true, minorsAllowed: false };
        if (key === 'features.flags') return { store: true, tournaments: true, duels: true };
        if (key === 'referral.settings') return { enabled: true, signupBonusCoins: 50, referrerSignupBonusCoins: 25, tierAPercent: 3, tierBPercent: 2, tierCPercent: 1 };
        if (key === 'support.contact') return { ticketsEnabled: true, email: 'help@testwise.local', hoursEn: '9-6', hoursHi: '9-6' };
        return {};
      }),
    };
    const attempts = {
      analytics: jest.fn().mockResolvedValue({ testsTaken: 3, averageAccuracy: 62, questionsAnswered: 60, subjects: [{ id: 's1', nameEn: 'Maths', nameHi: null, accuracy: 62, correct: 12, attempted: 20 }], trend: [{ attemptId: 'a1', percent: 62, submittedAt: now.toISOString() }] }),
      mistakes: jest.fn().mockResolvedValue([{ id: 'm1' }]),
    };
    const notifications = { unreadCount: jest.fn().mockResolvedValue(0), inbox: jest.fn().mockResolvedValue([]) };

    // Adult user gets all 7 funnels, merged revenueCampaigns, intelligenceHints, and zero raw trait leaks
    const adultPrisma = makeContextPrisma(false, false);
    const adultCtx = await new PetService(adultPrisma as never, config as never, attempts as never, notifications as never, missionsMock as never).getContext('u-7f', '/store', 'sess-1');

    expect(adultCtx.runtimeSettings?.psychologyEnabled).toBe(true);
    expect(adultCtx.runtimeSettings?.collectiveEnabled).toBe(true);
    expect(adultCtx.runtimeSettings?.revenueEnabled).toBe(true);
    expect(adultCtx.promotionAuth?.campaigns.some((c) => c.id === 'rev-series-1')).toBe(true);
    expect(adultPrisma.userPsychologyProfile.upsert).toHaveBeenCalledTimes(1); // stale >6h hydrated!
    expect(adultCtx.intelligenceHints?.recommendations.map((r) => r.funnel).sort()).toEqual([
      'coin_duel',
      'contest',
      'practice',
      'quiz_battle',
      'referral',
      'series_purchase',
      'topup',
    ]);
    expect(adultCtx.intelligenceHints?.activeSignals).toMatchObject({
      totalActiveMinutes: expect.any(Number),
      avgPageDwellSec: 30,
      topRoutes: ['/store'],
      preferredSurface: 'store',
    });

    // Security & read-only guarantees
    const serialized = JSON.stringify(adultCtx);
    for (const secret of ['lossAversion', 'competitiveness', 'neuroticism', 'banditArms', 'revenueOptimization']) {
      expect(serialized).not.toContain(secret);
    }
    expect(missionsMock.forUser).not.toHaveBeenCalled();
    expect(walletUpdate).not.toHaveBeenCalled();
    expect(walletTxnCreate).not.toHaveBeenCalled();

    // Minor account never receives topup, coin_duel, or paid contest recommendations
    const minorCtx = await new PetService(makeContextPrisma(true, false) as never, config as never, attempts as never, notifications as never, missionsMock as never).getContext('u-7f', '/store', 'sess-2');
    const minorFunnels = minorCtx.intelligenceHints?.recommendations.map((r) => r.funnel) ?? [];
    expect(minorFunnels).not.toContain('topup');
    expect(minorFunnels).not.toContain('coin_duel');
    expect(minorFunnels).not.toContain('contest');
    expect(minorFunnels).toContain('quiz_battle');
    expect(minorFunnels).toContain('practice');

    // Hidden/opted-out user receives zero operational arrays
    const hiddenCtx = await new PetService(makeContextPrisma(false, true) as never, config as never, attempts as never, notifications as never, missionsMock as never).getContext('u-7f', '/store', 'sess-3');
    expect(hiddenCtx.promotionAuth?.campaigns).toEqual([]);
    expect(hiddenCtx.intelligenceHints?.recommendations).toEqual([]);
    expect(hiddenCtx.intelligenceHints?.activeSignals?.topRoutes).toEqual([]);
  });

  it('integrates UserTopicMastery weak topics, overdue spaced repetition, PracticeSession history, and /practice deep links in getContext', async () => {
    const now = new Date();
    const overdueDate = new Date(now.getTime() - 5 * 86_400_000);
    const prisma = {
      user: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'u-prac',
          displayName: 'Riya Patel',
          language: 'EN',
          audience: 'EXAM',
          classLevel: null,
          dateOfBirth: new Date('1999-05-10'),
          guardianConsent: false,
          onboardedAt: now,
          referredById: null,
          email: 'riya@example.com',
          firebaseUid: 'fb-prac',
          authProvider: 'GOOGLE',
          xp: 350,
          streakDays: 6,
          dailyGoalQuestions: 20,
          duelRating: 1250,
          duelWins: 1,
          duelLosses: 0,
          duelDraws: 0,
          duelStreak: 1,
          referralCode: 'TWRIYA',
          lastActiveOn: now,
          totalActiveMs: BigInt(120_000),
        }),
        count: jest.fn().mockResolvedValue(0),
      },
      userExam: { findMany: jest.fn().mockResolvedValue([{ exam: { id: 'e1', nameEn: 'SSC CGL', nameHi: null } }]) },
      attemptAnswer: { count: jest.fn().mockResolvedValue(3), findMany: jest.fn().mockResolvedValue([]) },
      practiceAnswer: {
        count: jest.fn().mockResolvedValue(9),
        findMany: jest.fn().mockResolvedValue([{ questionId: 'pq-wrong-1' }]),
      },
      attempt: { findFirst: jest.fn().mockResolvedValue(null), count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]), groupBy: jest.fn().mockResolvedValue([]) },
      practiceSession: {
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([
          { id: 'ps-2', titleEn: 'Trig Drill', titleHi: null, score: 8, maxScore: 10, correctCount: 8, answeredCount: 10, totalQuestions: 10, completedAt: now },
          { id: 'ps-1', titleEn: 'Algebra Drill', titleHi: null, score: 5, maxScore: 10, correctCount: 5, answeredCount: 10, totalQuestions: 10, completedAt: new Date(now.getTime() - 86_400_000) },
        ]),
      },
      userTopicMastery: {
        findMany: jest.fn().mockResolvedValue([
          {
            examId: 'e1',
            subjectId: 'sub-math',
            chapterId: 'ch-alg',
            topicId: 'top-quad',
            masteryLevel: 'NEEDS_REVISION',
            masteryScore: 44,
            attemptedCount: 12,
            correctCount: 5,
            accuracy: 41.7,
            nextReviewDueAt: overdueDate,
            subject: { id: 'sub-math', nameEn: 'Mathematics', nameHi: 'गणित' },
            chapter: { id: 'ch-alg', nameEn: 'Algebra', nameHi: 'बीजगणित' },
            topic: { id: 'top-quad', nameEn: 'Quadratics', nameHi: 'द्विघात' },
          },
        ]),
      },
      enrollment: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
      tournament: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
      registration: { findMany: jest.fn().mockResolvedValue([]) },
      banner: { findMany: jest.fn().mockResolvedValue([]) },
      wallet: { findUnique: jest.fn().mockResolvedValue({ purchased: 50, earned: 20, held: 0, frozen: false, frozenReason: null }) },
      coinPack: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
      order: { findMany: jest.fn().mockResolvedValue([]) },
      duelOffer: { findMany: jest.fn().mockResolvedValue([]) },
      duel: { count: jest.fn().mockResolvedValue(0) },
      redemption: { count: jest.fn().mockResolvedValue(0) },
      referralCommission: { aggregate: jest.fn().mockResolvedValue({ _sum: { coinsAwarded: 0 } }) },
      supportTicket: { findMany: jest.fn().mockResolvedValue([]) },
      faq: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const config = {
      get: jest.fn(async (key: string) => {
        if (key === 'gamification.coins') return { enabled: true, xpPerLevel: 100 };
        if (key === 'wallet.settings') return { enabled: true, automaticCoinGrantsEnabled: true, topUpEnabled: true, redemptionsEnabled: true, coinValuePaise: 10 };
        if (key === 'features.flags') return { store: true, tournaments: true, duels: true };
        if (key === 'duels.settings') return { tiers: [{ name: 'Bronze', nameHi: 'कांस्य', minRating: 0, color: '#B45309' }] };
        if (key === 'support.contact') return { ticketsEnabled: true, email: 'help@testwise.local', hoursEn: '9-6', hoursHi: '9-6' };
        return {};
      }),
    };
    const attempts = {
      analytics: jest.fn().mockResolvedValue({ testsTaken: 0, averageAccuracy: 0, questionsAnswered: 0, subjects: [], trend: [] }),
      mistakes: jest.fn().mockResolvedValue([]),
    };
    const svc = new PetService(
      prisma as never,
      config as never,
      attempts as never,
      { unreadCount: jest.fn().mockResolvedValue(0), inbox: jest.fn().mockResolvedValue([]) } as never,
      { readOnlyForUser: jest.fn().mockResolvedValue([]) } as never,
    );

    const ctx = await svc.getContext('u-prac', '/home', 'sess-p1');
    expect(ctx.user.answeredToday).toBe(12); // 3 attempt + 9 practice
    expect(ctx.learning.weakTopics?.[0]).toMatchObject({ id: 'top-quad', nameEn: 'Quadratics', accuracy: 41.7 });
    expect(ctx.learning.weakSubject?.id).toBe('sub-math');
    expect(ctx.learning.recentAttempts).toHaveLength(2);
    expect(ctx.learning.lastScorePercent).toBe(80);
    expect(ctx.learning.isLatestPersonalBest).toBe(true);
    expect(ctx.learning.mistakesCount).toBe(1);

    const practiceRec = ctx.intelligenceHints?.recommendations.find((r) => r.funnel === 'practice');
    expect(practiceRec).toBeDefined();
    expect(practiceRec?.reasonCode).toBe('spaced_repetition_overdue');
    expect(practiceRec?.route).toBe('/practice?mode=REVISION&topicId=top-quad');
    expect(practiceRec?.titleEn).toContain('5d overdue');
  });
});
