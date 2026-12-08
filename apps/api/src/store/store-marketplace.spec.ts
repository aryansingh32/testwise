import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { StoreService } from './store.service';

function makeSeries(overrides: Record<string, unknown> = {}) {
  return {
    id: 's1',
    slug: 'ssc-cgl-mock',
    titleEn: 'SSC CGL Full Mock Pack',
    titleHi: null,
    subtitleEn: 'Complete Tier 1 & 2 mocks',
    subtitleHi: null,
    descriptionEn: null,
    descriptionHi: null,
    examId: 'ex_ssc',
    pricePaise: 19900,
    mrpPaise: 49900,
    validityDays: 365,
    color: '#F59E0B',
    imageUrl: null,
    badgeEn: 'Popular',
    badgeHi: null,
    features: [],
    status: 'PUBLISHED',
    featured: true,
    sortOrder: 0,
    publishedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    exam: { id: 'ex_ssc', slug: 'ssc-cgl', nameEn: 'SSC CGL', nameHi: null, icon: 'briefcase', color: '#F59E0B' },
    tests: [
      {
        testId: 't1',
        freePreview: true,
        test: {
          titleEn: 'Quant Mock 1',
          titleHi: null,
          kind: 'MOCK',
          allowLanguageSwitch: true,
          questions: [{ question: { difficulty: 'MEDIUM', subject: { id: 'sub_quant', slug: 'quant', nameEn: 'Quantitative Aptitude', nameHi: null } } }],
        },
      },
    ],
    enrollments: [],
    ...overrides,
  };
}

describe('StoreService Marketplace & Merchandising', () => {
  it('orchestrates personalized marketplace sections without fabricating ratings or empty shelves', async () => {
    const prisma: any = {
      wallet: { findUnique: jest.fn().mockResolvedValue({ purchased: 2500, earned: 500 }) },
      userExam: { findMany: jest.fn().mockResolvedValue([{ examId: 'ex_ssc' }]) },
      attemptAnswer: { findMany: jest.fn().mockResolvedValue([]) },
      question: { findMany: jest.fn().mockResolvedValue([]) },
      enrollment: {
        groupBy: jest.fn().mockResolvedValue([{ seriesId: 's1', _count: { _all: 12 } }]),
        findMany: jest.fn().mockResolvedValue([]),
      },
      seriesReview: { groupBy: jest.fn().mockResolvedValue([]) },
      seriesBookmark: { findMany: jest.fn().mockResolvedValue([{ seriesId: 's2' }]) },
      seriesView: { findMany: jest.fn().mockResolvedValue([{ seriesId: 's2' }]) },
      coupon: { findMany: jest.fn().mockResolvedValue([{ code: 'SAVE50', descriptionEn: '50% off', percentOff: 50, amountOffPaise: null, maxUses: 100, usedCount: 5, endsAt: null }]) },
      banner: { findMany: jest.fn().mockResolvedValue([]) },
      storeSection: {
        findMany: jest.fn().mockResolvedValue([
          { key: 'STORE_PROMOS', titleEn: 'Promos', titleHi: null, subtitleEn: null, subtitleHi: null, layoutVariant: 'CAROUSEL', maxItems: 5, enabled: true, sortOrder: 0 },
          { key: 'SHOP_BY_EXAM', titleEn: 'Shop by Exam', titleHi: null, subtitleEn: null, subtitleHi: null, layoutVariant: 'EXAM_GRID', maxItems: 12, enabled: true, sortOrder: 1 },
          { key: 'RECENTLY_VIEWED', titleEn: 'Recently Viewed', titleHi: null, subtitleEn: null, subtitleHi: null, layoutVariant: 'HORIZONTAL_LIST', maxItems: 6, enabled: true, sortOrder: 2 },
          { key: 'RECOMMENDED', titleEn: 'Recommended', titleHi: null, subtitleEn: null, subtitleHi: null, layoutVariant: 'CAROUSEL', maxItems: 6, enabled: true, sortOrder: 3 },
          { key: 'WITHIN_BALANCE', titleEn: 'Within Your Balance', titleHi: null, subtitleEn: null, subtitleHi: null, layoutVariant: 'CAROUSEL', maxItems: 6, enabled: true, sortOrder: 4 },
          { key: 'FREE_PRACTICE', titleEn: 'Free Practice', titleHi: null, subtitleEn: null, subtitleHi: null, layoutVariant: 'HORIZONTAL_LIST', maxItems: 6, enabled: true, sortOrder: 5 },
        ]),
        upsert: jest.fn(),
      },
      storeCollection: { findMany: jest.fn().mockResolvedValue([]) },
      exam: { findMany: jest.fn().mockResolvedValue([{ id: 'ex_ssc', slug: 'ssc-cgl', nameEn: 'SSC CGL', nameHi: null, category: 'COMPETITIVE', icon: 'briefcase', color: '#F59E0B' }]) },
      testSeries: {
        findMany: jest.fn().mockResolvedValue([
          makeSeries(),
          makeSeries({
            id: 's2', slug: 'ssc-cgl-free', titleEn: 'SSC CGL Free Basics', pricePaise: 0, mrpPaise: null, featured: false,
            tests: [{ testId: 't2', freePreview: true, test: { titleEn: 'Free Test', titleHi: null, kind: 'PRACTICE', allowLanguageSwitch: false, questions: [] } }],
          }),
        ]),
      },
    };

    const wallet: any = { settings: jest.fn().mockResolvedValue({ enabled: true, coinValuePaise: 10 }) };
    const service = new StoreService(prisma, {} as any, {} as any, { log: jest.fn() } as any, {} as any, wallet);
    const out = await service.marketplace('u1');

    expect(out.walletBalanceCoins).toBe(3000);
    // STORE_PROMOS has 0 active banners so it MUST be omitted cleanly
    expect(out.sections.some((s) => s.key === 'STORE_PROMOS')).toBe(false);
    expect(out.categories[0].preferred).toBe(true);
    expect(out.recentlyViewed.map((x) => x.id)).toEqual(['s2']);
    const rec = out.sections.find((s) => s.key === 'RECOMMENDED');
    expect(rec?.items[0].matchReasonEn).toContain('SSC CGL');
    // Unreviewed product has null rating instead of fake 4.8 stars
    expect(rec?.items[0].rating).toBeNull();
    expect(rec?.items[0].reviewCount).toBe(0);
    // s1 costs 1,990 coins <= 3,000 balance
    const wb = out.sections.find((s) => s.key === 'WITHIN_BALANCE');
    expect(wb?.items.map((i) => i.id)).toEqual(['s1']);
  });

  it('rejects reviews from un-enrolled users and lets enrolled students review', async () => {
    const prisma: any = {
      testSeries: { findUnique: jest.fn().mockResolvedValue({ id: 's1', status: 'PUBLISHED', pricePaise: 19900, tests: [] }) },
      enrollment: { findFirst: jest.fn().mockResolvedValue(null) },
      seriesReview: {
        upsert: jest.fn().mockResolvedValue({ id: 'r1', userId: 'u1', rating: 5, title: 'Great', comment: 'Helpful mocks', verifiedPurchase: true, createdAt: new Date(), user: { id: 'u1', displayName: 'Aarav' } }),
        aggregate: jest.fn().mockResolvedValue({ _avg: { rating: 5 }, _count: { rating: 1 } }),
      },
    };
    const service = new StoreService(prisma, {} as any, {} as any, {} as any, {} as any, {} as any);
    await expect(service.submitReview('u1', 'slug', { rating: 5 })).rejects.toThrow(ForbiddenException);

    prisma.enrollment.findFirst.mockResolvedValue({ id: 'enr1', source: 'PURCHASE' });
    const saved = await service.submitReview('u1', 'slug', { rating: 5, title: 'Great', comment: 'Helpful mocks' });
    expect(saved.rating).toBe(5);
    expect(saved.reviewCount).toBe(1);
    expect(saved.review.verifiedPurchase).toBe(true);
  });

  function makeEvent(overrides: Record<string, unknown> = {}) {
    const now = Date.now();
    return {
      id: 'ev_1',
      slug: 'mega-sale',
      titleEn: 'Mega Flash Sale',
      titleHi: null,
      subtitleEn: 'Limited time deal',
      subtitleHi: null,
      badgeEn: 'FLASH',
      badgeHi: null,
      accentColor: '#F59E0B',
      bannerImageUrl: null,
      scopeType: 'ALL',
      examId: null,
      discountType: 'PERCENT',
      percentOff: 20,
      amountOffPaise: null,
      stackWithCoupon: false,
      priority: 0,
      active: true,
      startsAt: new Date(now - 3_600_000),
      endsAt: new Date(now + 3_600_000),
      createdAt: new Date(now - 7_200_000),
      updatedAt: new Date(now - 7_200_000),
      items: [],
      ...overrides,
    };
  }

  function makeCatalogPrisma(events: unknown[], seriesRows: unknown[], opts: { walletCoins?: number; coupons?: unknown[] } = {}): any {
    return {
      wallet: { findUnique: jest.fn().mockResolvedValue({ purchased: opts.walletCoins ?? 1500, earned: 0 }) },
      userExam: { findMany: jest.fn().mockResolvedValue([{ examId: 'ex_ssc' }]) },
      attemptAnswer: { findMany: jest.fn().mockResolvedValue([]) },
      question: { findMany: jest.fn().mockResolvedValue([]) },
      enrollment: {
        groupBy: jest.fn().mockResolvedValue([]),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      seriesReview: {
        groupBy: jest.fn().mockResolvedValue([]),
        findMany: jest.fn().mockResolvedValue([]),
      },
      seriesBookmark: { findMany: jest.fn().mockResolvedValue([]) },
      seriesView: { findMany: jest.fn().mockResolvedValue([]) },
      coupon: {
        findMany: jest.fn().mockResolvedValue(
          opts.coupons ?? [
            { code: 'SAVE10', descriptionEn: '10% off', percentOff: 10, amountOffPaise: null, maxUses: 100, usedCount: 0, endsAt: null },
          ],
        ),
      },
      banner: { findMany: jest.fn().mockResolvedValue([]) },
      storeSection: {
        findMany: jest.fn().mockResolvedValue([
          { key: 'BEST_OFFERS', titleEn: 'Best Offers', titleHi: null, subtitleEn: null, subtitleHi: null, layoutVariant: 'DEAL_GRID', maxItems: 6, enabled: true, sortOrder: 0 },
          { key: 'WITHIN_BALANCE', titleEn: 'Within Balance', titleHi: null, subtitleEn: null, subtitleHi: null, layoutVariant: 'CAROUSEL', maxItems: 6, enabled: true, sortOrder: 1 },
        ]),
        upsert: jest.fn(),
      },
      storeCollection: { findMany: jest.fn().mockResolvedValue([]) },
      storeDiscountEvent: { findMany: jest.fn().mockResolvedValue(events) },
      exam: { findMany: jest.fn().mockResolvedValue([{ id: 'ex_ssc', slug: 'ssc-cgl', nameEn: 'SSC CGL', nameHi: null, category: 'COMPETITIVE', icon: 'briefcase', color: '#F59E0B' }]) },
      testSeries: {
        findMany: jest.fn().mockResolvedValue(seriesRows),
        findUnique: jest.fn().mockResolvedValue(seriesRows[0] ?? null),
      },
    };
  }

  it('applies PERCENT and FLAT_PAISE discount events across ALL, EXAM, and SELECTED scopes with priority & tie-breaking', async () => {
    const events = [
      // Low priority ALL: 20% off
      makeEvent({ id: 'ev_all', slug: 'all-20', scopeType: 'ALL', discountType: 'PERCENT', percentOff: 20, priority: 1 }),
      // Higher priority EXAM (ex_ssc): flat ₹100 (10000p) off
      makeEvent({ id: 'ev_exam', slug: 'ssc-flat', scopeType: 'EXAM', examId: 'ex_ssc', discountType: 'FLAT_PAISE', percentOff: null, amountOffPaise: 10000, priority: 5 }),
      // Tied priority (5) SELECTED on s3: 50% off -> cheaper than flat ₹100 on ₹250 series (12500 < 15000)
      makeEvent({
        id: 'ev_sel_tie',
        slug: 'sel-tie',
        scopeType: 'SELECTED',
        discountType: 'PERCENT',
        percentOff: 50,
        priority: 5,
        items: [{ seriesId: 's3' }],
      }),
      // Highest priority SELECTED on s1: 40% off (beats ev_exam priority 5)
      makeEvent({
        id: 'ev_sel_top',
        slug: 'sel-top',
        scopeType: 'SELECTED',
        discountType: 'PERCENT',
        percentOff: 40,
        priority: 10,
        items: [{ seriesId: 's1' }],
      }),
      // Flat ₹300 off on small paid series s4 (₹100 -> clamped to ₹0)
      makeEvent({
        id: 'ev_clamp',
        slug: 'sel-clamp',
        scopeType: 'SELECTED',
        discountType: 'FLAT_PAISE',
        percentOff: null,
        amountOffPaise: 30000,
        priority: 20,
        items: [{ seriesId: 's4' }],
      }),
      // Valid event matching zero paid published series (only matches free s_free) -> excluded from activeDiscountEvents
      makeEvent({
        id: 'ev_empty',
        slug: 'free-only',
        scopeType: 'SELECTED',
        discountType: 'PERCENT',
        percentOff: 25,
        priority: 15,
        items: [{ seriesId: 's_free' }],
      }),
    ];

    const seriesRows = [
      makeSeries({ id: 's1', slug: 's1', examId: 'ex_ssc', pricePaise: 20000, mrpPaise: null }), // 40% off => 12000 (1200 coins)
      makeSeries({ id: 's2', slug: 's2', examId: 'ex_bank', pricePaise: 20000, mrpPaise: null }), // ALL 20% off => 16000 (1600 coins)
      makeSeries({ id: 's3', slug: 's3', examId: 'ex_ssc', pricePaise: 25000, mrpPaise: 30000 }), // tie prio 5: 50% (12500) < flat 10000 (15000) => 12500
      makeSeries({ id: 's4', slug: 's4', examId: 'ex_bank', pricePaise: 10000, mrpPaise: null }), // clamped to 0
      makeSeries({ id: 's_free', slug: 's-free', examId: 'ex_ssc', pricePaise: 0, mrpPaise: null }), // free unaffected
    ];

    const prisma = makeCatalogPrisma(events, seriesRows, { walletCoins: 1500 });
    const wallet: any = { settings: jest.fn().mockResolvedValue({ enabled: true, coinValuePaise: 10 }) };
    const service = new StoreService(prisma, {} as any, {} as any, { log: jest.fn() } as any, {} as any, wallet);

    const mp = await service.marketplace('u1');
    const byId = new Map(mp.sections.find((s) => s.key === 'BEST_OFFERS')!.items.map((c) => [c.id, c]));

    // s1: priority 10 SELECTED 40% off
    expect(byId.get('s1')?.pricePaise).toBe(12000);
    expect(byId.get('s1')?.basePricePaise).toBe(20000);
    expect(byId.get('s1')?.activeDiscountEvent?.id).toBe('ev_sel_top');
    expect(byId.get('s1')?.savingsPaise).toBe(8000);
    expect(byId.get('s1')?.discountPercent).toBe(40);

    // s2: ALL 20% off
    expect(byId.get('s2')?.pricePaise).toBe(16000);
    expect(byId.get('s2')?.basePricePaise).toBe(20000);
    expect(byId.get('s2')?.activeDiscountEvent?.id).toBe('ev_all');

    // s3: priority tie (5), lower effectivePricePaise wins (12500 < 15000), savings/discount against mrpPaise (30000)
    expect(byId.get('s3')?.pricePaise).toBe(12500);
    expect(byId.get('s3')?.basePricePaise).toBe(25000);
    expect(byId.get('s3')?.activeDiscountEvent?.id).toBe('ev_sel_tie');
    expect(byId.get('s3')?.savingsPaise).toBe(17500);
    expect(byId.get('s3')?.discountPercent).toBe(58);

    // s4: FLAT_PAISE clamped safely to 0
    expect(byId.get('s4')?.pricePaise).toBe(0);
    expect(byId.get('s4')?.basePricePaise).toBe(10000);
    expect(byId.get('s4')?.discountPercent).toBe(100);

    // WITHIN_BALANCE (1500 coins = 15000p): s1 (12000p), s3 (12500p), s4 (0p) fit; s2 (16000p) does not; s_free excluded (base price 0)
    const wbIds = mp.sections.find((s) => s.key === 'WITHIN_BALANCE')!.items.map((c) => c.id);
    expect(wbIds).toEqual(['s4', 's1', 's3']);

    // activeDiscountEvents excludes ev_empty (0 paid series matched)
    const eventMap = new Map((mp.activeDiscountEvents ?? []).map((e) => [e.id, e.seriesCount]));
    expect(eventMap.has('ev_empty')).toBe(false);
    expect(eventMap.get('ev_all')).toBe(4);
    expect(eventMap.get('ev_exam')).toBe(2);
    expect(eventMap.get('ev_sel_top')).toBe(1);

    // browse(): discounted, within_balance, price_asc, price_desc, discount_desc
    const discounted = await service.browse('u1', { pricing: 'discounted', sort: 'price_asc' });
    expect(discounted.items.map((i) => i.id)).toEqual(['s4', 's1', 's3', 's2']);
    expect(discounted.facets.discountedCount).toBe(4);
    expect(discounted.facets.withinBalanceCount).toBe(3);

    const byDiscountDesc = await service.browse('u1', { sort: 'discount_desc' });
    expect(byDiscountDesc.items.map((i) => i.id)).toEqual(['s4', 's3', 's1', 's2', 's_free']);
    expect(byDiscountDesc.items.find((i) => i.id === 's_free')?.pricePaise).toBe(0);
    expect(byDiscountDesc.items.find((i) => i.id === 's_free')?.activeDiscountEvent).toBeNull();
  });

  it('ignores expired, scheduled, and paused events and leaves free series unaffected', async () => {
    const now = Date.now();
    const staleEvents = [
      makeEvent({ id: 'ev_expired', endsAt: new Date(now - 1000), percentOff: 50 }),
      makeEvent({ id: 'ev_scheduled', startsAt: new Date(now + 60_000), endsAt: new Date(now + 120_000), percentOff: 50 }),
      makeEvent({ id: 'ev_paused', active: false, percentOff: 50 }),
    ];
    const paidSeries = makeSeries({ id: 's_paid', slug: 'paid', pricePaise: 15000, mrpPaise: null });
    const freeSeries = makeSeries({ id: 's_free', slug: 'free', pricePaise: 0, mrpPaise: null });
    const prisma = makeCatalogPrisma(staleEvents, [paidSeries, freeSeries]);
    const service = new StoreService(prisma, {} as any, {} as any, { log: jest.fn() } as any, {} as any, { settings: jest.fn().mockResolvedValue({ enabled: true, coinValuePaise: 10 }) } as any);

    const page = await service.browse('u1', { sort: 'price_desc' });
    const paidCard = page.items.find((i) => i.id === 's_paid')!;
    const freeCard = page.items.find((i) => i.id === 's_free')!;

    expect(paidCard.pricePaise).toBe(15000);
    expect(paidCard.basePricePaise).toBeUndefined();
    expect(paidCard.activeDiscountEvent).toBeNull();
    expect(paidCard.discountPercent).toBe(0);

    expect(freeCard.pricePaise).toBe(0);
    expect(freeCard.basePricePaise).toBeUndefined();
    expect(freeCard.activeDiscountEvent).toBeNull();

    // Also verifies DB query filter enforces active + window bounds
    expect(prisma.storeDiscountEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { active: true, startsAt: { lte: expect.any(Date) }, endsAt: { gt: expect.any(Date) } },
      }),
    );
  });

  it('enforces server-side event pricing in detail(), quote(), and purchase() and handles coupon stacking rules', async () => {
    const noStackEvent = makeEvent({
      id: 'ev_nostack',
      discountType: 'PERCENT',
      percentOff: 25,
      stackWithCoupon: false,
    });
    const series = makeSeries({ id: 's1', slug: 'ssc-cgl-mock', pricePaise: 20000, mrpPaise: 40000 });
    const prisma: any = makeCatalogPrisma([noStackEvent], [series]);
    prisma.testSeries.findUnique.mockResolvedValue(series);
    prisma.order = { findUnique: jest.fn().mockResolvedValue(null) };
    prisma.enrollment.findFirst = jest.fn().mockResolvedValue(null);
    prisma.$executeRaw = jest.fn();
    prisma.$transaction = jest.fn(async (cb: any) => cb(prisma));

    const payments: any = {
      quoteCoupon: jest.fn(async (_code: string, _kind: string, amountPaise: number) => ({
        discountPaise: Math.round(amountPaise * 0.1),
        coupon: { code: 'SAVE10' },
      })),
      singleFlight: jest.fn(async (_k: string, fn: any) => fn()),
      createCoinOrder: jest.fn(async (input: any) => ({ id: 'ord_1', status: 'PAID', amountPaise: input.amountPaise })),
      fulfill: jest.fn().mockResolvedValue(undefined),
    };
    const attempts: any = { testCards: jest.fn().mockResolvedValue([]) };
    const wallet: any = { settings: jest.fn().mockResolvedValue({ enabled: true, coinValuePaise: 10 }) };
    const service = new StoreService(prisma, payments, attempts, { log: jest.fn() } as any, {} as any, wallet);

    // 1. detail() suppresses coupon promotion when stackWithCoupon === false
    const detailNoStack = await service.detail('u1', 'ssc-cgl-mock');
    expect(detailNoStack.pricePaise).toBe(15000);
    expect(detailNoStack.basePricePaise).toBe(20000);
    expect(detailNoStack.activeDiscountEvent?.id).toBe('ev_nostack');
    expect(detailNoStack.activeCoupon).toBeNull();
    expect(detailNoStack.availableCoupons).toEqual([]);

    // 2. quote() without coupon returns event breakdown; with coupon throws BadRequestException
    const qNoCoupon = await service.quote('ssc-cgl-mock', '');
    expect(qNoCoupon).toMatchObject({
      originalPaise: 15000,
      basePricePaise: 20000,
      eventDiscountPaise: 5000,
      discountPaise: 0,
      finalPaise: 15000,
      payableCoins: 1500,
    });
    expect(qNoCoupon.activeDiscountEvent?.id).toBe('ev_nostack');

    await expect(service.quote('ssc-cgl-mock', 'SAVE10')).rejects.toThrow(BadRequestException);

    // 3. purchase() rejects coupon when stackWithCoupon === false without touching orders
    await expect(service.purchase('u1', 'ssc-cgl-mock', { couponCode: 'SAVE10', idempotencyKey: 'k_reject' })).rejects.toThrow(BadRequestException);
    expect(payments.createCoinOrder).not.toHaveBeenCalled();

    // 4. purchase() without coupon uses server-computed effectivePricePaise (15000, not 20000)
    await service.purchase('u1', 'ssc-cgl-mock', { idempotencyKey: 'k_ok' });
    expect(payments.createCoinOrder).toHaveBeenCalledWith(
      expect.objectContaining({ amountPaise: 15000, couponCode: null, refId: 's1' }),
      prisma,
    );
    expect(payments.fulfill).toHaveBeenCalledWith('ord_1', prisma);

    // 5. When stackWithCoupon === true, detail() surfaces coupons and quote()/purchase() apply coupon ON TOP of effectivePricePaise
    const stackEvent = makeEvent({
      id: 'ev_stack',
      discountType: 'PERCENT',
      percentOff: 25,
      stackWithCoupon: true,
    });
    prisma.storeDiscountEvent.findMany.mockResolvedValue([stackEvent]);

    const detailStack = await service.detail('u1', 'ssc-cgl-mock');
    expect(detailStack.activeCoupon?.code).toBe('SAVE10');
    expect(detailStack.availableCoupons).toHaveLength(1);

    const qStacked = await service.quote('ssc-cgl-mock', 'SAVE10');
    expect(payments.quoteCoupon).toHaveBeenCalledWith('SAVE10', 'SERIES_PURCHASE', 15000);
    expect(qStacked).toMatchObject({
      originalPaise: 15000,
      basePricePaise: 20000,
      eventDiscountPaise: 5000,
      discountPaise: 1500,
      finalPaise: 13500,
      payableCoins: 1350,
    });

    await service.purchase('u1', 'ssc-cgl-mock', { couponCode: 'SAVE10', idempotencyKey: 'k_stack' });
    expect(payments.createCoinOrder).toHaveBeenLastCalledWith(
      expect.objectContaining({ amountPaise: 15000, couponCode: 'SAVE10' }),
      prisma,
    );
  });

  it('validates admin discount event CRUD scopes, relations, and Prisma errors', async () => {
    const tx: any = {
      exam: { findUnique: jest.fn().mockResolvedValue(null) },
      testSeries: { count: jest.fn().mockResolvedValue(1) },
      storeDiscountEvent: {
        create: jest.fn(),
        update: jest.fn(),
        findUniqueOrThrow: jest.fn(),
      },
      storeDiscountEventItem: {
        createMany: jest.fn(),
        deleteMany: jest.fn(),
      },
    };
    const prisma: any = {
      storeDiscountEvent: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
        delete: jest.fn(),
      },
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    };
    const service = new StoreService(prisma, {} as any, {} as any, { log: jest.fn() } as any, {} as any, {} as any);

    const baseInput = {
      slug: 'diwali-deal',
      titleEn: 'Diwali Deal',
      accentColor: '#F59E0B',
      scopeType: 'EXAM' as const,
      examId: 'missing_exam',
      discountType: 'PERCENT' as const,
      percentOff: 25,
      stackWithCoupon: false,
      priority: 5,
      active: true,
      startsAt: '2026-12-01T00:00:00Z',
      endsAt: '2026-12-10T00:00:00Z',
      seriesIds: [],
    };

    // Missing examId target rejects with BadRequestException
    await expect(service.adminCreateDiscountEvent(baseInput)).rejects.toThrow(BadRequestException);

    // SELECTED scope with unknown seriesId rejects with BadRequestException
    await expect(
      service.adminCreateDiscountEvent({
        ...baseInput,
        scopeType: 'SELECTED',
        examId: null,
        seriesIds: ['s1', 's_missing'],
      }),
    ).rejects.toThrow(BadRequestException);

    // Duplicate slug maps P2002 to ConflictException
    tx.storeDiscountEvent.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: '6' }),
    );
    await expect(
      service.adminCreateDiscountEvent({
        ...baseInput,
        scopeType: 'ALL',
        examId: null,
      }),
    ).rejects.toThrow(ConflictException);

    // Update/delete missing id throws NotFoundException
    await expect(service.adminUpdateDiscountEvent('missing', { ...baseInput, scopeType: 'ALL', examId: null })).rejects.toThrow(NotFoundException);
    await expect(service.adminDeleteDiscountEvent('missing')).rejects.toThrow(NotFoundException);

    // Happy-path create + update + delete with SELECTED scope transactional item sync
    tx.testSeries.count.mockResolvedValueOnce(2).mockResolvedValueOnce(1);
    tx.storeDiscountEvent.create.mockResolvedValueOnce({ id: 'ev_new' });
    tx.storeDiscountEvent.findUniqueOrThrow
      .mockResolvedValueOnce({ id: 'ev_new', items: [{ seriesId: 's1' }, { seriesId: 's2' }] })
      .mockResolvedValueOnce({ id: 'ev_new', items: [{ seriesId: 's2' }] });

    const created = await service.adminCreateDiscountEvent({
      ...baseInput,
      scopeType: 'SELECTED',
      examId: null,
      seriesIds: ['s1', 's2', 's1'],
    });
    expect(created.id).toBe('ev_new');
    expect(tx.storeDiscountEventItem.createMany).toHaveBeenCalledWith({
      data: [{ eventId: 'ev_new', seriesId: 's1' }, { eventId: 'ev_new', seriesId: 's2' }],
    });

    prisma.storeDiscountEvent.findUnique.mockResolvedValueOnce({ id: 'ev_new', items: [{ seriesId: 's1' }, { seriesId: 's2' }] });
    tx.storeDiscountEvent.update.mockResolvedValueOnce({ id: 'ev_new' });
    const updated = await service.adminUpdateDiscountEvent('ev_new', {
      ...baseInput,
      scopeType: 'SELECTED',
      examId: null,
      seriesIds: ['s2'],
    });
    expect(updated.items).toEqual([{ seriesId: 's2' }]);
    expect(tx.storeDiscountEventItem.deleteMany).toHaveBeenCalledWith({ where: { eventId: 'ev_new' } });

    prisma.storeDiscountEvent.findUnique.mockResolvedValueOnce({ id: 'ev_new' });
    prisma.storeDiscountEvent.delete.mockResolvedValueOnce({ id: 'ev_new' });
    expect(await service.adminDeleteDiscountEvent('ev_new')).toEqual({ ok: true });
  });
});
