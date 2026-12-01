import { PET_DEFAULT_CONFIG, petConfigSchema, petProtectedRoute, petRouteMatches, petCohort } from '@testwise/shared';
import { PetController } from './pet.controller';
import { PetService } from './pet.service';

describe('pet isolation, context, deduplication and validation', () => {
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

  it('scopes preferences, history and deduplicated telemetry to the authenticated user', async () => {
    const prisma = {
      petPreference: { upsert: jest.fn().mockResolvedValue({}) },
      petTutorialHistory: { createMany: jest.fn().mockResolvedValue({}) },
      petEvent: {
        findFirst: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'evt1' }),
        create: jest.fn().mockResolvedValue({ id: 'evt1' }),
      },
    };
    const svc = new PetService(prisma as never, {} as never, {} as never, {} as never);
    const controller = new PetController(svc);

    await controller.preferences({ id: 'owner' } as never, { hidden: true, paused: false, reducedMotion: false, muted: true, promotionsDisabled: false });
    expect(prisma.petPreference.upsert.mock.calls[0][0].where).toEqual({ userId: 'owner' });

    await controller.history({ id: 'owner' } as never, { tutorialId: 'home.1', status: 'started' });
    expect(prisma.petTutorialHistory.createMany).toHaveBeenCalledWith({
      data: [{ userId: 'owner', tutorialId: 'home.1', status: 'started' }],
      skipDuplicates: true,
    });

    const first = await controller.event({ id: 'owner' } as never, {
      event: 'notification_opened',
      route: '/home',
      experiment: 'companion-v1',
      dedupeKey: 'notif:1',
    });
    const second = await controller.event({ id: 'owner' } as never, {
      event: 'notification_opened',
      route: '/home',
      experiment: 'companion-v1',
      dedupeKey: 'notif:1',
    });
    expect(first).toEqual({ ok: true, deduplicated: false });
    expect(second).toEqual({ ok: true, deduplicated: true });
    expect(prisma.petEvent.create).toHaveBeenCalledTimes(1);
  });

  it('builds strictly grounded context with no fabricated results for new learners', async () => {
    const prisma = {
      user: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'u1',
          displayName: 'Asha Sharma',
          language: 'HI',
          audience: 'EXAM',
          classLevel: null,
          xp: 120,
          streakDays: 3,
          dailyGoalQuestions: 25,
          duelRating: 1280,
          duelWins: 2,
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
      wallet: { findUnique: jest.fn().mockResolvedValue({ purchased: 20, earned: 30 }) },
      coinPack: { findFirst: jest.fn().mockResolvedValue({ id: 'p1', titleEn: 'Starter', titleHi: null, coins: 500, bonusCoins: 0, pricePaise: 5000 }) },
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
      analytics: jest.fn().mockResolvedValue({ testsTaken: 0, averageAccuracy: 0, questionsAnswered: 0, subjects: [], trend: [] }),
      mistakes: jest.fn().mockResolvedValue([]),
    };
    const notifications = {
      unreadCount: jest.fn().mockResolvedValue(1),
      inbox: jest.fn().mockResolvedValue([{ id: 'n1', read: false, category: 'TOURNAMENTS', titleEn: 'Contest tomorrow', titleHi: null, bodyEn: 'Private details omitted', bodyHi: null, link: '/arena', createdAt: '2026-11-30T00:00:00.000Z' }]),
    };

    const svc = new PetService(prisma as never, config as never, attempts as never, notifications as never);
    const ctx = await svc.getContext('u1');
    expect(ctx.user.firstName).toBe('Asha');
    expect(ctx.user.level).toBe(2);
    expect(ctx.learning.testsCompleted).toBe(0);
    expect(ctx.learning.weakSubject).toBeNull();
    expect(ctx.learning.lastScorePercent).toBeNull();
    expect(ctx.notifications.unreadCount).toBe(1);
    expect(Object.keys(ctx.notifications.recentUnread[0])).not.toContain('bodyEn');
    expect(ctx.wallet.availableCoins).toBe(50);
    expect(ctx.referral.enabled).toBe(true);
    expect(ctx.referral.code).toBe('TWASHA99');
    expect(ctx.duels.tierName).toBe('Silver');
    expect(ctx.rewardedAds?.available).toBe(false);
    expect(ctx.promotionAuth?.authorized).toBe(false);
  });

  it('authorizes active campaigns only when user eligibility, opt-out, minor rules, and daily caps pass', async () => {
    const campCfg = {
      ...PET_DEFAULT_CONFIG,
      promotionsEnabled: true,
      maxPromotionsPerDay: 2,
      campaigns: [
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

    const makePrisma = (dob: Date | null, optedOut: boolean) => ({
      user: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'u2',
          displayName: 'Vikram Singh',
          language: 'EN',
          audience: 'EXAM',
          classLevel: null,
          dateOfBirth: dob,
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
      petPreference: { findUnique: jest.fn().mockResolvedValue({ promotionsDisabled: optedOut }) },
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

    // Adult free active learner gets authorized + campaign matched
    const adultCtx = await new PetService(makePrisma(new Date('1999-01-01'), false) as never, config as never, attempts as never, notifications as never).getContext('u2');
    expect(adultCtx.promotionAuth?.authorized).toBe(true);
    expect(adultCtx.promotionAuth?.campaigns.map((c) => c.id)).toEqual(['camp-topup']);

    // Minor account cannot receive SHOW_TOPUP_OPTIONS campaign when minorPaidEntryAllowed=false
    const minorCtx = await new PetService(makePrisma(new Date(Date.now() - 15 * 365 * 86400_000), false) as never, config as never, attempts as never, notifications as never).getContext('u2');
    expect(minorCtx.user.isMinor).toBe(true);
    expect(minorCtx.promotionAuth?.campaigns).toEqual([]);

    // Opted-out user is denied promotional authorization
    const optedCtx = await new PetService(makePrisma(new Date('1999-01-01'), true) as never, config as never, attempts as never, notifications as never).getContext('u2');
    expect(optedCtx.promotionAuth?.authorized).toBe(false);
    expect(optedCtx.promotionAuth?.reason).toBe('user_opt_out');
  });

  it('computes net contribution revenue after refunds and gateway fees cleanly', async () => {
    const t0 = new Date(Date.now() - 3600_000);
    const tOrder = new Date(t0.getTime() + 600_000);
    const prisma = {
      petEvent: {
        groupBy: jest.fn().mockResolvedValue([{ event: 'campaign_impression', experiment: 'companion-v1', _count: { _all: 1 } }]),
        findMany: jest.fn().mockResolvedValue([
          { userId: 'u1', event: 'campaign_impression', experiment: 'companion-v1', meta: { campaignId: 'c1' }, createdAt: t0 },
          { userId: 'u1', event: 'campaign_clicked', experiment: 'companion-v1', meta: { campaignId: 'c1' }, createdAt: t0 },
        ]),
      },
      petTutorialHistory: { groupBy: jest.fn().mockResolvedValue([]) },
      petPreference: { count: jest.fn().mockResolvedValue(1) },
      order: {
        findMany: jest.fn().mockResolvedValue([
          { userId: 'u1', status: 'PAID', amountPaise: 10000, createdAt: tOrder },
          { userId: 'u1', status: 'REFUNDED', amountPaise: 2000, createdAt: tOrder },
        ]),
      },
      referralCommission: { aggregate: jest.fn().mockResolvedValue({ _sum: { coinsAwarded: 0 } }) },
    };
    const config = {
      get: jest.fn(async (key: string) => {
        if (key === 'payments.policy') return { gatewayFeePercent: 2 };
        if (key === 'wallet.settings') return { coinValuePaise: 10 };
        return {};
      }),
    };
    const svc = new PetService(prisma as never, config as never, {} as never, {} as never);
    const analytics = await svc.getAnalytics();
    expect(analytics.campaigns[0].grossRevenuePaise).toBe(10000);
    expect(analytics.campaigns[0].refundedPaise).toBe(2000);
    expect(analytics.campaigns[0].gatewayFeesPaise).toBe(200);
    expect(analytics.campaigns[0].netContributionPaise).toBe(7800);
  });
});
