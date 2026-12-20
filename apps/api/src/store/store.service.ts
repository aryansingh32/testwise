import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type Difficulty, type SeriesStatus, type TestKind } from '@prisma/client';
import {
  paiseToCoins,
  type BannerDto,
  type CheckoutDto,
  type SeriesCardDto,
  type SeriesDetailDto,
  type SeriesDiscountEventSummaryDto,
  type SeriesInput,
  type SeriesReviewDto,
  type SeriesReviewInput,
  type StoreActiveCouponDto,
  type StoreCatalogPageDto,
  type StoreCategoryTileDto,
  type StoreCollectionInput,
  type StoreCollectionViewAllParams,
  type StoreDiscountEventInput,
  type StoreMarketplaceDto,
  type StoreSectionFeedDto,
  type StoreSectionUpdateInput,
  type StoreSubjectRefDto,
} from '@testwise/shared';
import { AttemptsService } from '../attempts/attempts.service';
import { AuditService, type AuditActor } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PaymentsService } from '../payments/payments.service';
import { WalletService } from '../wallet/wallet.service';

const cardInclude = {
  exam: { select: { id: true, slug: true, nameEn: true, nameHi: true, icon: true, color: true } },
  tests: {
    where: { test: { status: 'PUBLISHED' as const } },
    orderBy: { sortOrder: 'asc' as const },
    select: {
      testId: true,
      freePreview: true,
      test: {
        select: {
          titleEn: true,
          titleHi: true,
          kind: true,
          allowLanguageSwitch: true,
          questions: {
            select: {
              question: {
                select: {
                  difficulty: true,
                  subject: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
                },
              },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.TestSeriesInclude;

type RichSeriesRow = Prisma.TestSeriesGetPayload<{ include: typeof cardInclude }> & {
  _count?: { enrollments: number };
};

const discountEventInclude = {
  items: { select: { seriesId: true } },
} satisfies Prisma.StoreDiscountEventInclude;

type ActiveDiscountEventRow = Prisma.StoreDiscountEventGetPayload<{ include: typeof discountEventInclude }>;
type LoadedDiscountEvent = ActiveDiscountEventRow & { itemSeriesIds: Set<string> };

const adminDiscountEventInclude = {
  exam: { select: { id: true, nameEn: true, slug: true } },
  items: { include: { series: { select: { id: true, titleEn: true, slug: true, pricePaise: true, status: true } } } },
} satisfies Prisma.StoreDiscountEventInclude;

interface EnrichedContext {
  coinValuePaise: number;
  walletEnabled: boolean;
  walletBalanceCoins: number;
  preferredExamIds: Set<string>;
  weakSubjectIds: Set<string>;
  practisedSubjectIds: Set<string>;
  coupons: StoreActiveCouponDto[];
  bestSeriesCoupon: StoreActiveCouponDto | null;
  discountEvents: LoadedDiscountEvent[];
  totalBySeries: Map<string, number>;
  recentBySeries: Map<string, number>;
  ratingBySeries: Map<string, { avg: number; count: number }>;
  bookmarkedIds: Set<string>;
  recentViewSeriesIds: string[];
  enrolledSeriesIds: Set<string>;
}

const DEFAULT_STORE_SECTIONS: StoreSectionUpdateInput['sections'] = [
  { key: 'STORE_PROMOS', titleEn: 'Featured Campaigns', titleHi: 'विशेष अभियान', subtitleEn: null, subtitleHi: null, layoutVariant: 'CAROUSEL', maxItems: 6, enabled: true, sortOrder: 0 },
  { key: 'SHOP_BY_EXAM', titleEn: 'Shop by Exam', titleHi: 'परीक्षा के अनुसार चुनें', subtitleEn: 'Focused series tailored to your target exams', subtitleHi: 'आपकी लक्षित परीक्षा के अनुसार टेस्ट सीरीज़', layoutVariant: 'EXAM_GRID', maxItems: 12, enabled: true, sortOrder: 1 },
  { key: 'RECOMMENDED', titleEn: 'Recommended for You', titleHi: 'आपके लिए सुझाव', subtitleEn: 'Matched to your target exams and practice', subtitleHi: 'आपकी परीक्षा और अभ्यास के अनुसार', layoutVariant: 'CAROUSEL', maxItems: 8, enabled: true, sortOrder: 2 },
  { key: 'RECENTLY_VIEWED', titleEn: 'Recently Viewed & Saved', titleHi: 'हाल ही में देखे और सहेजे गए', subtitleEn: 'Quickly resume up to 10 recent or bookmarked series', subtitleHi: 'हाल की 10 देखी या सहेजी गई सीरीज़ तुरंत खोलें', layoutVariant: 'CAROUSEL', maxItems: 10, enabled: true, sortOrder: 3 },
  { key: 'BEST_OFFERS', titleEn: 'Best Offers & Deals', titleHi: 'सर्वश्रेष्ठ ऑफ़र और छूट', subtitleEn: 'Genuine coin savings and active offers', subtitleHi: 'सीधी छूट और सक्रिय कूपन ऑफ़र', layoutVariant: 'DEAL_GRID', maxItems: 6, enabled: true, sortOrder: 4 },
  { key: 'WITHIN_BALANCE', titleEn: 'Within Your Coin Balance', titleHi: 'आपके कॉइन बैलेंस में', subtitleEn: 'Unlock immediately with coins you already have', subtitleHi: 'मौजूदा कॉइन से तुरंत अनलॉक करें', layoutVariant: 'CAROUSEL', maxItems: 8, enabled: true, sortOrder: 5 },
  { key: 'TRENDING', titleEn: 'Trending Test Series', titleHi: 'ट्रेंडिंग टेस्ट सीरीज़', subtitleEn: 'Popular with learners in recent weeks', subtitleHi: 'हाल के हफ़्तों में छात्रों की पसंद', layoutVariant: 'CAROUSEL', maxItems: 8, enabled: true, sortOrder: 6 },
  { key: 'FREE_PRACTICE', titleEn: 'Free Practice & Samples', titleHi: 'निःशुल्क अभ्यास और सैंपल टेस्ट', subtitleEn: 'Start practicing at zero cost or try sample tests', subtitleHi: 'बिना किसी शुल्क अभ्यास शुरू करें', layoutVariant: 'HORIZONTAL_LIST', maxItems: 8, enabled: true, sortOrder: 7 },
  { key: 'NEW_RELEASES', titleEn: 'Newly Released', titleHi: 'नई टेस्ट सीरीज़', subtitleEn: 'Recently published mock and practice collections', subtitleHi: 'हाल ही में प्रकाशित नई टेस्ट सीरीज़', layoutVariant: 'CAROUSEL', maxItems: 8, enabled: true, sortOrder: 8 },
  { key: 'CUSTOM_COLLECTIONS', titleEn: 'Curated Collections', titleHi: 'विशेष संग्रह', subtitleEn: null, subtitleHi: null, layoutVariant: 'CAROUSEL', maxItems: 8, enabled: true, sortOrder: 9 },
  { key: 'SUBJECT_PATHWAYS', titleEn: 'Exam & Subject Pathways', titleHi: 'विषय और तैयारी मार्ग', subtitleEn: 'Structured tracks built from real test banks', subtitleHi: 'विषयवार और पिछले वर्षों के प्रश्न संग्रह', layoutVariant: 'CAROUSEL', maxItems: 8, enabled: true, sortOrder: 10 },
  { key: 'BROWSE_ALL', titleEn: 'Browse All Series', titleHi: 'सभी टेस्ट सीरीज़ देखें', subtitleEn: 'Complete catalog with search & filters', subtitleHi: 'खोज और फ़िल्टर के साथ पूरा कैटलॉग', layoutVariant: 'CATALOG', maxItems: 12, enabled: true, sortOrder: 11 },
];

const NEW_WINDOW_MS = 21 * 86_400_000;
const TRENDING_WINDOW_MS = 14 * 86_400_000;
const PUBLISHED_SERIES_CACHE_TTL_MS = 30_000;

@Injectable()
export class StoreService {
  private publishedSeriesCache: { rows: RichSeriesRow[]; exp: number } | null = null;
  private publishedSeriesInflight: Promise<RichSeriesRow[]> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly attempts: AttemptsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly wallet: WalletService,
  ) {}

  invalidatePublishedSeriesCache() {
    this.publishedSeriesCache = null;
  }

  /**
   * Loads published test series with heavy question/subject metadata cached for 30s (coalesced across bursts),
   * while attaching each student's active enrollments via a lightweight indexed lookup.
   */
  private async loadPublishedSeriesForUser(userId: string) {
    if (typeof this.prisma.enrollment?.findMany !== 'function') {
      return this.prisma.testSeries.findMany({
        where: { status: 'PUBLISHED' },
        include: { ...cardInclude, enrollments: this.activeEnrollment(userId) },
        orderBy: [{ featured: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'desc' }],
      });
    }
    const now = Date.now();
    const loadBase = async () => {
      if (this.publishedSeriesCache && this.publishedSeriesCache.exp > Date.now()) {
        return this.publishedSeriesCache.rows;
      }
      if (!this.publishedSeriesInflight) {
        this.publishedSeriesInflight = this.prisma.testSeries
          .findMany({
            where: { status: 'PUBLISHED' },
            include: cardInclude,
            orderBy: [{ featured: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'desc' }],
          })
          .then((rows) => {
            this.publishedSeriesCache = { rows: rows as RichSeriesRow[], exp: Date.now() + PUBLISHED_SERIES_CACHE_TTL_MS };
            return rows as RichSeriesRow[];
          })
          .finally(() => {
            this.publishedSeriesInflight = null;
          });
      }
      return this.publishedSeriesInflight;
    };
    const [baseRows, activeEnrollments] = await Promise.all([
      loadBase(),
      this.prisma.enrollment.findMany({
        where: { userId, revokedAt: null, expiresAt: { gt: new Date(now) } },
        select: { seriesId: true },
      }),
    ]);
    const enrolledIds = new Set(activeEnrollments.map((e) => e.seriesId));
    return baseRows.map((r) => ({
      ...r,
      enrollments: enrolledIds.has(r.id) ? ([{ seriesId: r.id }] as const) : [],
    }));
  }

  private activeEnrollment(userId: string) {
    return { where: { userId, revokedAt: null, expiresAt: { gt: new Date() } } } as const;
  }

  private async safeWalletSettings() {
    try {
      const s = await this.wallet?.settings?.();
      if (s) return s;
    } catch {
      /* fallback when wallet mock is empty in isolated unit tests */
    }
    return { enabled: true, coinValuePaise: 10 };
  }

  private async ensureDefaultSections() {
    if (!this.prisma.storeSection?.findMany) return [];
    const existing = await this.prisma.storeSection.findMany({ orderBy: { sortOrder: 'asc' } });
    if (existing.length > 0) {
      const existingKeys = new Set(existing.map((e) => e.key));
      const missing = DEFAULT_STORE_SECTIONS.filter((d) => !existingKeys.has(d.key));
      if (missing.length) {
        await Promise.all(missing.map((m) => this.prisma.storeSection.upsert({ where: { key: m.key }, create: m, update: {} })));
        return this.prisma.storeSection.findMany({ orderBy: { sortOrder: 'asc' } });
      }
      return existing;
    }
    await Promise.all(DEFAULT_STORE_SECTIONS.map((m) => this.prisma.storeSection.upsert({ where: { key: m.key }, create: m, update: {} })));
    return this.prisma.storeSection.findMany({ orderBy: { sortOrder: 'asc' } });
  }

  private extractMeta(s: RichSeriesRow) {
    const subjectsMap = new Map<string, StoreSubjectRefDto>();
    const testKindsSet = new Set<TestKind>();
    const diffCounts: Record<Difficulty, number> = { EASY: 0, MEDIUM: 0, HARD: 0 };
    const searchTokens: string[] = [s.titleEn, s.titleHi ?? '', s.subtitleEn ?? '', s.subtitleHi ?? '', s.descriptionEn ?? '', s.badgeEn ?? '', s.exam?.nameEn ?? '', s.exam?.nameHi ?? ''];
    let bilingual = false;
    let freePreviewCount = 0;

    for (const st of s.tests) {
      if (st.freePreview) freePreviewCount += 1;
      if (st.test) {
        testKindsSet.add(st.test.kind);
        if (st.test.allowLanguageSwitch) bilingual = true;
        searchTokens.push(st.test.titleEn, st.test.titleHi ?? '');
        for (const tq of st.test.questions ?? []) {
          const d = tq.question?.difficulty;
          if (d) diffCounts[d] = (diffCounts[d] ?? 0) + 1;
          const subj = tq.question?.subject;
          if (subj && !subjectsMap.has(subj.id)) {
            subjectsMap.set(subj.id, subj);
            searchTokens.push(subj.nameEn, subj.nameHi ?? '');
          }
        }
      }
    }

    let dominantDifficulty: Difficulty | null = null;
    let bestCount = 0;
    for (const d of ['MEDIUM', 'EASY', 'HARD'] as const) {
      if (diffCounts[d] > bestCount) {
        bestCount = diffCounts[d];
        dominantDifficulty = d;
      }
    }

    return {
      subjects: [...subjectsMap.values()],
      testKinds: [...testKindsSet],
      difficulty: dominantDifficulty,
      bilingual,
      freePreviewCount,
      hasFreePreview: freePreviewCount > 0,
      searchableText: searchTokens.filter(Boolean).join(' ').toLowerCase(),
    };
  }

  private async loadActiveDiscountEvents(now = new Date()): Promise<LoadedDiscountEvent[]> {
    const delegate = (this.prisma as unknown as {
      storeDiscountEvent?: {
        findMany?: (args: unknown) => Promise<ActiveDiscountEventRow[]>;
      };
    }).storeDiscountEvent;
    if (!delegate?.findMany) return [];
    try {
      const rows = await delegate.findMany({
        where: { active: true, startsAt: { lte: now }, endsAt: { gt: now } },
        include: discountEventInclude,
        orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
      });
      const nowMs = now.getTime();
      const toMs = (value: Date | string) => (value instanceof Date ? value.getTime() : Date.parse(String(value)));
      return rows
        .filter((ev) => ev.active && toMs(ev.startsAt) <= nowMs && toMs(ev.endsAt) > nowMs)
        .map((ev) => ({
          ...ev,
          itemSeriesIds: new Set((ev.items ?? []).map((item) => item.seriesId)),
        }));
    } catch {
      return [];
    }
  }

  private toDiscountEventDto(ev: ActiveDiscountEventRow): SeriesDiscountEventSummaryDto {
    return {
      id: ev.id,
      slug: ev.slug,
      titleEn: ev.titleEn,
      titleHi: ev.titleHi ?? null,
      subtitleEn: ev.subtitleEn ?? null,
      subtitleHi: ev.subtitleHi ?? null,
      badgeEn: ev.badgeEn ?? null,
      badgeHi: ev.badgeHi ?? null,
      accentColor: ev.accentColor,
      bannerImageUrl: ev.bannerImageUrl ?? null,
      scopeType: ev.scopeType as SeriesDiscountEventSummaryDto['scopeType'],
      examId: ev.examId ?? null,
      discountType: ev.discountType as SeriesDiscountEventSummaryDto['discountType'],
      percentOff: ev.percentOff ?? null,
      amountOffPaise: ev.amountOffPaise ?? null,
      stackWithCoupon: !!ev.stackWithCoupon,
      priority: ev.priority,
      startsAt: ev.startsAt instanceof Date ? ev.startsAt.toISOString() : String(ev.startsAt),
      endsAt: ev.endsAt instanceof Date ? ev.endsAt.toISOString() : String(ev.endsAt),
    };
  }

  private resolveEventCandidatePrice(
    s: { id: string; examId?: string | null; pricePaise: number },
    ev: LoadedDiscountEvent,
  ): number | null {
    // Free series never participate in discount events.
    if (s.pricePaise <= 0) return null;

    const matchesScope =
      ev.scopeType === 'ALL' ||
      (ev.scopeType === 'EXAM' && !!ev.examId && s.examId === ev.examId) ||
      (ev.scopeType === 'SELECTED' && ev.itemSeriesIds.has(s.id));
    if (!matchesScope) return null;

    let rawPrice: number;
    if (ev.discountType === 'PERCENT') {
      if (ev.percentOff == null || ev.percentOff <= 0) return null;
      rawPrice = Math.round((s.pricePaise * (100 - ev.percentOff)) / 100);
    } else if (ev.discountType === 'FLAT_PAISE') {
      if (ev.amountOffPaise == null || ev.amountOffPaise <= 0) return null;
      rawPrice = s.pricePaise - ev.amountOffPaise;
    } else {
      return null;
    }

    // Clamp to >= 0 paise: PaymentsService.createCoinOrder natively supports 0-paise orders
    // (coins = 0, provider = 'NONE', status = 'PAID') and fulfills access without debiting coins.
    const effective = Math.max(0, Math.min(s.pricePaise, rawPrice));
    return effective < s.pricePaise ? effective : null;
  }

  private resolveSeriesDiscount(
    s: { id: string; examId?: string | null; pricePaise: number },
    activeEvents: LoadedDiscountEvent[],
  ): { effectivePricePaise: number; winningEvent: LoadedDiscountEvent | null; eventDiscountPaise: number } {
    if (s.pricePaise <= 0) {
      return { effectivePricePaise: 0, winningEvent: null, eventDiscountPaise: 0 };
    }

    let best: { event: LoadedDiscountEvent; effectivePricePaise: number } | null = null;
    for (const ev of activeEvents) {
      const candidatePrice = this.resolveEventCandidatePrice(s, ev);
      if (candidatePrice === null) continue;
      if (
        !best ||
        ev.priority > best.event.priority ||
        (ev.priority === best.event.priority && candidatePrice < best.effectivePricePaise)
      ) {
        best = { event: ev, effectivePricePaise: candidatePrice };
      }
    }

    if (!best) {
      return { effectivePricePaise: s.pricePaise, winningEvent: null, eventDiscountPaise: 0 };
    }

    return {
      effectivePricePaise: best.effectivePricePaise,
      winningEvent: best.event,
      eventDiscountPaise: s.pricePaise - best.effectivePricePaise,
    };
  }

  private async loadCatalogContext(userId: string): Promise<EnrichedContext> {
    const now = new Date();
    const recentSince = new Date(now.getTime() - TRENDING_WINDOW_MS);
    const settings = await this.safeWalletSettings();

    const [
      walletRow,
      userExams,
      recentAttempts,
      totalEnrollGroups,
      recentEnrollGroups,
      reviewGroups,
      bookmarks,
      views,
      couponsRaw,
      activeEnrollments,
      discountEvents,
    ] = await Promise.all([
      this.prisma.wallet?.findUnique?.({ where: { userId } }).catch(() => null) ?? null,
      this.prisma.userExam?.findMany?.({ where: { userId }, select: { examId: true } }).catch(() => []) ?? [],
      this.prisma.attemptAnswer?.findMany?.({
        where: { attempt: { userId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } } },
        select: { questionId: true, isCorrect: true },
        orderBy: { updatedAt: 'desc' },
        take: 120,
      }).catch(() => []) ?? [],
      this.prisma.enrollment?.groupBy?.({
        by: ['seriesId'],
        where: { revokedAt: null },
        _count: { _all: true },
      }).catch(() => []) ?? [],
      this.prisma.enrollment?.groupBy?.({
        by: ['seriesId'],
        where: { revokedAt: null, createdAt: { gte: recentSince } },
        _count: { _all: true },
      }).catch(() => []) ?? [],
      this.prisma.seriesReview?.groupBy?.({
        by: ['seriesId'],
        _avg: { rating: true },
        _count: { rating: true },
      }).catch(() => []) ?? [],
      this.prisma.seriesBookmark?.findMany?.({
        where: { userId },
        select: { seriesId: true },
      }).catch(() => []) ?? [],
      this.prisma.seriesView?.findMany?.({
        where: { userId },
        orderBy: { viewedAt: 'desc' },
        take: 10,
        select: { seriesId: true },
      }).catch(() => []) ?? [],
      this.prisma.coupon?.findMany?.({
        where: {
          active: true,
          appliesTo: { in: ['ALL', 'SERIES'] },
          AND: [
            { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
            { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
          ],
        },
        orderBy: { createdAt: 'desc' },
      }).catch(() => []) ?? [],
      this.prisma.enrollment?.findMany?.({
        where: { userId, revokedAt: null, expiresAt: { gt: now } },
        select: { seriesId: true },
      }).catch(() => []) ?? [],
      this.loadActiveDiscountEvents(now),
    ]);

    const questionIds = [...new Set(recentAttempts.map((a) => a.questionId))];
    const qSubjects = questionIds.length && this.prisma.question?.findMany
      ? await this.prisma.question.findMany({ where: { id: { in: questionIds } }, select: { id: true, subjectId: true } }).catch(() => [])
      : [];
    const subjByQ = new Map(qSubjects.map((q) => [q.id, q.subjectId]));
    const subjStats = new Map<string, { total: number; wrong: number }>();
    for (const a of recentAttempts) {
      const sid = subjByQ.get(a.questionId);
      if (!sid) continue;
      const cur = subjStats.get(sid) ?? { total: 0, wrong: 0 };
      cur.total += 1;
      if (a.isCorrect === false) cur.wrong += 1;
      subjStats.set(sid, cur);
    }
    const practisedSubjectIds = new Set(subjStats.keys());
    const weakSubjectIds = new Set(
      [...subjStats.entries()]
        .filter(([, st]) => st.total >= 2 && st.wrong / st.total >= 0.4)
        .map(([sid]) => sid),
    );

    const validCoupons: StoreActiveCouponDto[] = couponsRaw
      .filter((c) => c.maxUses == null || c.usedCount < c.maxUses)
      .map((c) => ({
        code: c.code,
        descriptionEn: c.descriptionEn,
        percentOff: c.percentOff,
        amountOffPaise: c.amountOffPaise,
        endsAt: c.endsAt?.toISOString() ?? null,
      }));

    return {
      coinValuePaise: settings.coinValuePaise ?? 10,
      walletEnabled: !!settings.enabled,
      walletBalanceCoins: walletRow ? walletRow.purchased + walletRow.earned : 0,
      preferredExamIds: new Set(userExams.map((e) => e.examId)),
      weakSubjectIds,
      practisedSubjectIds,
      coupons: validCoupons,
      bestSeriesCoupon: validCoupons[0] ?? null,
      discountEvents,
      totalBySeries: new Map(totalEnrollGroups.map((g) => [g.seriesId, g._count._all])),
      recentBySeries: new Map(recentEnrollGroups.map((g) => [g.seriesId, g._count._all])),
      ratingBySeries: new Map(
        reviewGroups.map((g) => [g.seriesId, { avg: Math.round(((g._avg.rating ?? 0) + Number.EPSILON) * 10) / 10, count: g._count.rating }]),
      ),
      bookmarkedIds: new Set(bookmarks.map((b) => b.seriesId)),
      recentViewSeriesIds: views.map((v) => v.seriesId),
      enrolledSeriesIds: new Set(activeEnrollments.map((e) => e.seriesId)),
    };
  }

  private toRichCard(
    s: RichSeriesRow,
    enrolled: boolean,
    ctx?: EnrichedContext,
    meta?: ReturnType<StoreService['extractMeta']>,
    matchReason?: { en: string; hi: string } | null,
  ): SeriesCardDto {
    const m = meta ?? this.extractMeta(s);
    const totalEnrollments = ctx?.totalBySeries.get(s.id) ?? s._count?.enrollments ?? 0;
    const recentEnrollments = ctx?.recentBySeries.get(s.id) ?? 0;
    const ratingInfo = ctx?.ratingBySeries.get(s.id);
    const reviewCount = ratingInfo?.count ?? 0;
    const rating = reviewCount > 0 && ratingInfo ? ratingInfo.avg : null;
    const { effectivePricePaise, winningEvent } = this.resolveSeriesDiscount(s, ctx?.discountEvents ?? []);
    const basePricePaise = winningEvent ? s.pricePaise : undefined;
    const activeDiscountEvent = winningEvent ? this.toDiscountEventDto(winningEvent) : null;
    const compareAtPaise =
      s.mrpPaise && s.mrpPaise > effectivePricePaise
        ? s.mrpPaise
        : basePricePaise && basePricePaise > effectivePricePaise
          ? basePricePaise
          : 0;
    const savingsPaise = compareAtPaise > effectivePricePaise ? compareAtPaise - effectivePricePaise : 0;
    const discountPercent =
      savingsPaise > 0 && compareAtPaise > 0 ? Math.round((savingsPaise / compareAtPaise) * 100) : 0;
    const publishedDate = s.publishedAt ?? s.createdAt;
    const isNew = Date.now() - publishedDate.getTime() <= NEW_WINDOW_MS;
    const couponAllowed = !winningEvent || winningEvent.stackWithCoupon;
    const activeCoupon =
      !enrolled && s.pricePaise > 0 && effectivePricePaise > 0 && couponAllowed
        ? ctx?.bestSeriesCoupon ?? null
        : null;

    return {
      id: s.id,
      slug: s.slug,
      titleEn: s.titleEn,
      titleHi: s.titleHi,
      subtitleEn: s.subtitleEn ?? null,
      subtitleHi: s.subtitleHi ?? null,
      examName: s.exam ? { en: s.exam.nameEn, hi: s.exam.nameHi } : null,
      exam: s.exam ? { id: s.exam.id, slug: s.exam.slug, nameEn: s.exam.nameEn, nameHi: s.exam.nameHi, icon: s.exam.icon, color: s.exam.color } : null,
      subjects: m.subjects,
      testKinds: m.testKinds,
      difficulty: m.difficulty,
      bilingual: m.bilingual,
      hasFreePreview: m.hasFreePreview,
      freePreviewCount: m.freePreviewCount,
      validityDays: s.validityDays,
      publishedAt: (s.publishedAt ?? s.createdAt)?.toISOString() ?? null,
      isNew,
      totalEnrollments,
      recentEnrollments,
      rating,
      reviewCount,
      bookmarked: ctx ? ctx.bookmarkedIds.has(s.id) : false,
      discountPercent,
      savingsPaise,
      ...(basePricePaise !== undefined ? { basePricePaise } : {}),
      activeDiscountEvent,
      activeCoupon,
      matchReasonEn: matchReason?.en ?? null,
      matchReasonHi: matchReason?.hi ?? null,
      pricePaise: effectivePricePaise,
      mrpPaise: s.mrpPaise,
      color: s.color,
      imageUrl: s.imageUrl,
      badgeEn: s.badgeEn,
      badgeHi: s.badgeHi,
      testCount: s.tests.length,
      enrolled,
      featured: s.featured,
    };
  }

  private toCard(s: RichSeriesRow, enrolled: boolean): SeriesCardDto {
    return this.toRichCard(s, enrolled);
  }

  async list(userId: string, examId?: string, q?: string): Promise<SeriesCardDto[]> {
    const res = await this.browse(userId, { examId, q, limit: 100 });
    return res.items;
  }

  async browse(
    userId: string,
    opts: {
      examId?: string;
      subjectId?: string;
      pricing?: string;
      testKind?: string;
      difficulty?: string;
      minTests?: number;
      maxCoins?: number;
      collectionSlug?: string;
      bookmarkedOnly?: boolean;
      q?: string;
      sort?: string;
      page?: number;
      limit?: number;
    } = {},
  ): Promise<StoreCatalogPageDto> {
    const [ctx, rows, exams, collectionRow] = await Promise.all([
      this.loadCatalogContext(userId),
      this.loadPublishedSeriesForUser(userId),
      this.prisma.exam?.findMany?.({ where: { active: true }, orderBy: { sortOrder: 'asc' } }).catch(() => []) ?? [],
      opts.collectionSlug && this.prisma.storeCollection?.findUnique
        ? this.prisma.storeCollection.findUnique({
            where: { slug: opts.collectionSlug },
            include: { items: { orderBy: { sortOrder: 'asc' } } },
          }).catch(() => null)
        : null,
    ]);

    const enriched = rows.map((row) => {
      const enrolled = row.enrollments.length > 0;
      const meta = this.extractMeta(row);
      const card = this.toRichCard(row, enrolled, ctx, meta);
      return { row, meta, card };
    });

    // Build facets across the entire published catalog before narrowing filters
    const examCounts = new Map<string, number>();
    const subjectCounts = new Map<string, { ref: StoreSubjectRefDto; count: number }>();
    const testKindCounts = new Map<TestKind, number>();
    const diffCounts = new Map<Difficulty, number>();
    let freeCount = 0;
    let paidCount = 0;
    let discountedCount = 0;
    let withinBalanceCount = 0;
    let sampleAvailableCount = 0;

    for (const item of enriched) {
      if (item.row.examId) examCounts.set(item.row.examId, (examCounts.get(item.row.examId) ?? 0) + 1);
      for (const s of item.meta.subjects) {
        const prev = subjectCounts.get(s.id);
        subjectCounts.set(s.id, { ref: s, count: (prev?.count ?? 0) + 1 });
      }
      for (const tk of item.meta.testKinds) {
        testKindCounts.set(tk, (testKindCounts.get(tk) ?? 0) + 1);
      }
      if (item.meta.difficulty) {
        diffCounts.set(item.meta.difficulty, (diffCounts.get(item.meta.difficulty) ?? 0) + 1);
      }
      if (item.row.pricePaise === 0) freeCount += 1;
      else paidCount += 1;
      if ((item.card.discountPercent ?? 0) > 0 || (item.row.pricePaise > 0 && !!item.card.activeCoupon)) discountedCount += 1;
      if (!item.card.enrolled && item.row.pricePaise > 0 && paiseToCoins(item.card.pricePaise, ctx.coinValuePaise) <= ctx.walletBalanceCoins) {
        withinBalanceCount += 1;
      }
      if (item.row.pricePaise === 0 || item.meta.hasFreePreview) sampleAvailableCount += 1;
    }

    const facetExams: StoreCategoryTileDto[] = exams
      .filter((e) => (examCounts.get(e.id) ?? 0) > 0)
      .map((e) => ({
        id: e.id,
        slug: e.slug,
        nameEn: e.nameEn,
        nameHi: e.nameHi,
        category: e.category,
        icon: e.icon,
        color: e.color,
        seriesCount: examCounts.get(e.id) ?? 0,
        preferred: ctx.preferredExamIds.has(e.id),
      }))
      .sort((a, b) => Number(b.preferred) - Number(a.preferred) || b.seriesCount - a.seriesCount);

    let items = enriched;

    if (collectionRow && collectionRow.active) {
      items = this.filterForCollection(items, collectionRow);
    }
    if (opts.examId) {
      const target = opts.examId.trim();
      items = items.filter((i) => i.row.examId === target || i.row.exam?.slug === target);
    }
    if (opts.subjectId) {
      const target = opts.subjectId.trim();
      items = items.filter((i) => i.meta.subjects.some((s) => s.id === target || s.slug === target));
    }
    if (opts.pricing === 'free') {
      items = items.filter((i) => i.row.pricePaise === 0);
    } else if (opts.pricing === 'paid') {
      items = items.filter((i) => i.row.pricePaise > 0);
    } else if (opts.pricing === 'enrolled') {
      items = items.filter((i) => i.card.enrolled);
    } else if (opts.pricing === 'within_balance') {
      items = items.filter(
        (i) => !i.card.enrolled && i.row.pricePaise > 0 && paiseToCoins(i.card.pricePaise, ctx.coinValuePaise) <= ctx.walletBalanceCoins,
      );
    } else if (opts.pricing === 'discounted') {
      items = items.filter((i) => (i.card.discountPercent ?? 0) > 0 || (i.row.pricePaise > 0 && !!i.card.activeCoupon));
    } else if (opts.pricing === 'sample_available') {
      items = items.filter((i) => i.row.pricePaise === 0 || i.meta.hasFreePreview);
    }
    if (opts.testKind) {
      items = items.filter((i) => i.meta.testKinds.includes(opts.testKind as TestKind));
    }
    if (opts.difficulty) {
      items = items.filter((i) => i.meta.difficulty === opts.difficulty);
    }
    if (opts.minTests && opts.minTests > 0) {
      items = items.filter((i) => i.card.testCount >= opts.minTests!);
    }
    if (opts.maxCoins != null && opts.maxCoins >= 0) {
      items = items.filter((i) => paiseToCoins(i.card.pricePaise, ctx.coinValuePaise) <= opts.maxCoins!);
    }
    if (opts.bookmarkedOnly) {
      items = items.filter((i) => i.card.bookmarked);
    }

    const term = opts.q?.trim().toLowerCase() ?? '';
    const relevanceScore = (i: (typeof enriched)[number]) => {
      let score = 0;
      if (term) {
        if (i.row.titleEn.toLowerCase().includes(term)) score += 60;
        if (i.row.titleHi?.toLowerCase().includes(term)) score += 50;
        if (i.row.exam?.nameEn.toLowerCase().includes(term)) score += 35;
        if (i.meta.subjects.some((s) => s.nameEn.toLowerCase().includes(term))) score += 25;
        if (i.meta.searchableText.includes(term)) score += 10;
      }
      if (i.row.examId && ctx.preferredExamIds.has(i.row.examId)) score += 20;
      if (i.meta.subjects.some((s) => ctx.weakSubjectIds.has(s.id))) score += 15;
      if (i.row.featured) score += 8;
      score += Math.min(10, i.card.recentEnrollments ?? 0);
      return score;
    };

    if (term) {
      items = items.filter((i) => i.meta.searchableText.includes(term));
    }

    const sort = opts.sort || (term ? 'relevance' : 'featured');
    items = [...items].sort((a, b) => {
      if (sort === 'relevance') return relevanceScore(b) - relevanceScore(a);
      if (sort === 'newest') return (b.row.publishedAt ?? b.row.createdAt).getTime() - (a.row.publishedAt ?? a.row.createdAt).getTime();
      if (sort === 'popular') {
        const diff = ((b.card.recentEnrollments ?? 0) * 3 + (b.card.totalEnrollments ?? 0)) - ((a.card.recentEnrollments ?? 0) * 3 + (a.card.totalEnrollments ?? 0));
        return diff || Number(b.row.featured) - Number(a.row.featured);
      }
      if (sort === 'price_asc') return a.card.pricePaise - b.card.pricePaise;
      if (sort === 'price_desc') return b.card.pricePaise - a.card.pricePaise;
      if (sort === 'tests_desc') return b.card.testCount - a.card.testCount;
      if (sort === 'discount_desc') return (b.card.discountPercent ?? 0) - (a.card.discountPercent ?? 0) || (b.card.savingsPaise ?? 0) - (a.card.savingsPaise ?? 0);
      // featured default: preferred exams first, then featured, sortOrder
      return Number(b.row.featured) - Number(a.row.featured) || a.row.sortOrder - b.row.sortOrder;
    });

    const page = Math.max(1, Number(opts.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(opts.limit) || 18));
    const start = (page - 1) * limit;
    const paged = items.slice(start, start + limit).map((i) => i.card);

    return {
      items: paged,
      total: items.length,
      page,
      limit,
      hasMore: start + paged.length < items.length,
      facets: {
        exams: facetExams,
        subjects: [...subjectCounts.values()].map((s) => ({ ...s.ref, seriesCount: s.count })).sort((a, b) => b.seriesCount - a.seriesCount),
        testKinds: [...testKindCounts.entries()].map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count),
        difficulties: [...diffCounts.entries()].map(([difficulty, count]) => ({ difficulty, count })),
        freeCount,
        paidCount,
        discountedCount,
        withinBalanceCount,
        sampleAvailableCount,
      },
    };
  }

  private filterForCollection<T extends { row: RichSeriesRow; meta: ReturnType<StoreService['extractMeta']>; card: SeriesCardDto }>(
    pool: T[],
    col: {
      ruleType: string;
      examId?: string | null;
      subjectId?: string | null;
      testKind?: string | null;
      items?: { seriesId: string; sortOrder: number }[];
    },
  ): T[] {
    if (col.ruleType === 'CURATED') {
      const orderMap = new Map((col.items ?? []).map((it, idx) => [it.seriesId, it.sortOrder ?? idx]));
      return pool
        .filter((p) => orderMap.has(p.row.id))
        .sort((a, b) => (orderMap.get(a.row.id) ?? 0) - (orderMap.get(b.row.id) ?? 0));
    }
    if (col.ruleType === 'EXAM' && col.examId) return pool.filter((p) => p.row.examId === col.examId);
    if (col.ruleType === 'SUBJECT' && col.subjectId) return pool.filter((p) => p.meta.subjects.some((s) => s.id === col.subjectId));
    if (col.ruleType === 'TEST_KIND' && col.testKind) return pool.filter((p) => p.meta.testKinds.includes(col.testKind as TestKind));
    if (col.ruleType === 'FREE') return pool.filter((p) => p.row.pricePaise === 0 || p.meta.hasFreePreview);
    if (col.ruleType === 'OFFERS') return pool.filter((p) => (p.card.discountPercent ?? 0) > 0 || (p.row.pricePaise > 0 && !!p.card.activeCoupon));
    return pool;
  }

  /** Aggregated Store Marketplace feed orchestrated from live catalog, student profile, and Admin sections/collections. */
  async marketplace(userId: string): Promise<StoreMarketplaceDto> {
    const now = new Date();
    const [ctx, rows, exams, sectionsCfg, bannersRaw, collectionsRaw] = await Promise.all([
      this.loadCatalogContext(userId),
      this.loadPublishedSeriesForUser(userId),
      this.prisma.exam?.findMany?.({ where: { active: true }, orderBy: { sortOrder: 'asc' } }).catch(() => []) ?? [],
      this.ensureDefaultSections(),
      this.prisma.banner?.findMany?.({
        where: {
          active: true,
          placement: 'STORE_CAROUSEL',
          AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
        },
        orderBy: { sortOrder: 'asc' },
      }).catch(() => []) ?? [],
      this.prisma.storeCollection?.findMany?.({
        where: {
          active: true,
          AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
        },
        include: { items: { orderBy: { sortOrder: 'asc' } } },
        orderBy: { sortOrder: 'asc' },
      }).catch(() => []) ?? [],
    ]);

    const pool = rows.map((row) => {
      const enrolled = row.enrollments.length > 0;
      const meta = this.extractMeta(row);
      const card = this.toRichCard(row, enrolled, ctx, meta);
      return { row, meta, card };
    });

    const examCounts = new Map<string, number>();
    const subjectCounts = new Map<string, { ref: StoreSubjectRefDto; count: number }>();
    for (const item of pool) {
      if (item.row.examId) examCounts.set(item.row.examId, (examCounts.get(item.row.examId) ?? 0) + 1);
      for (const s of item.meta.subjects) {
        const prev = subjectCounts.get(s.id);
        subjectCounts.set(s.id, { ref: s, count: (prev?.count ?? 0) + 1 });
      }
    }

    const categories: StoreCategoryTileDto[] = exams
      .filter((e) => (examCounts.get(e.id) ?? 0) > 0)
      .map((e) => ({
        id: e.id,
        slug: e.slug,
        nameEn: e.nameEn,
        nameHi: e.nameHi,
        category: e.category,
        icon: e.icon,
        color: e.color,
        seriesCount: examCounts.get(e.id) ?? 0,
        preferred: ctx.preferredExamIds.has(e.id),
      }))
      .sort((a, b) => Number(b.preferred) - Number(a.preferred) || b.seriesCount - a.seriesCount);

    const subjects = [...subjectCounts.values()]
      .map((s) => ({ ...s.ref, seriesCount: s.count }))
      .sort((a, b) => b.seriesCount - a.seriesCount);

    const banners: BannerDto[] = bannersRaw.map((b) => ({
      id: b.id,
      tagEn: b.tagEn,
      tagHi: b.tagHi,
      titleEn: b.titleEn,
      titleHi: b.titleHi,
      subtitleEn: b.subtitleEn,
      subtitleHi: b.subtitleHi,
      ctaEn: b.ctaEn,
      ctaHi: b.ctaHi,
      color: b.color,
      imageUrl: b.imageUrl,
      videoUrl: b.videoUrl,
      placement: b.placement,
      interactiveOverlay: (b.interactiveOverlay as BannerDto['interactiveOverlay']) ?? undefined,
      linkType: b.linkType,
      linkTarget: b.linkTarget,
      sortOrder: b.sortOrder,
      active: b.active,
      startsAt: b.startsAt?.toISOString() ?? null,
      endsAt: b.endsAt?.toISOString() ?? null,
    }));

    const byId = new Map(pool.map((p) => [p.row.id, p]));
    const recentMergedIds: string[] = [];
    const seenRecent = new Set<string>();
    for (const id of ctx.recentViewSeriesIds) {
      if (!seenRecent.has(id) && byId.has(id)) {
        seenRecent.add(id);
        recentMergedIds.push(id);
      }
      if (recentMergedIds.length >= 10) break;
    }
    for (const id of ctx.bookmarkedIds) {
      if (!seenRecent.has(id) && byId.has(id)) {
        seenRecent.add(id);
        recentMergedIds.push(id);
      }
      if (recentMergedIds.length >= 10) break;
    }
    const recentlyViewed = recentMergedIds
      .map((id) => byId.get(id)?.card)
      .filter((c): c is SeriesCardDto => !!c);

    // Track showcased IDs to avoid identical adjacent shelves when catalog permits
    const usedIds = new Set<string>();
    const sections: StoreSectionFeedDto[] = [];

    for (const cfg of sectionsCfg.filter((s) => s.enabled)) {
      const cap = Math.max(1, cfg.maxItems || 8);

      if (cfg.key === 'STORE_PROMOS' || cfg.key === 'SHOP_BY_EXAM' || cfg.key === 'BROWSE_ALL') {
        if (cfg.key === 'STORE_PROMOS' && banners.length === 0) continue;
        if (cfg.key === 'SHOP_BY_EXAM' && categories.length === 0) continue;
        if (cfg.key === 'BROWSE_ALL' && pool.length === 0) continue;
        sections.push({
          key: cfg.key,
          titleEn: cfg.titleEn,
          titleHi: cfg.titleHi,
          subtitleEn: cfg.subtitleEn,
          subtitleHi: cfg.subtitleHi,
          layoutVariant: cfg.layoutVariant,
          maxItems: cap,
          items: [],
        });
        continue;
      }

      if (cfg.key === 'RECENTLY_VIEWED') {
        if (recentlyViewed.length === 0) continue;
        const cappedRecent = recentlyViewed.slice(0, Math.min(10, cap));
        sections.push({
          key: cfg.key,
          titleEn: cfg.titleEn,
          titleHi: cfg.titleHi,
          subtitleEn: cfg.subtitleEn,
          subtitleHi: cfg.subtitleHi,
          // Always render Recently Viewed as a compact horizontal carousel capped at 10 cards.
          layoutVariant: 'CAROUSEL',
          maxItems: Math.min(10, cap),
          items: cappedRecent,
          ...(ctx.bookmarkedIds.size > 0 ? { viewAllParams: { bookmarkedOnly: true } } : {}),
        });
        continue;
      }

      if (cfg.key === 'RECOMMENDED') {
        const unowned = pool.filter((p) => !p.card.enrolled);
        const candidates = unowned.length >= 2 ? unowned : pool;
        const scored = candidates
          .map((p) => {
            let score = 0;
            let reason: { en: string; hi: string } | null = null;
            if (p.row.examId && ctx.preferredExamIds.has(p.row.examId) && p.row.exam) {
              score += 45;
              reason = { en: `Based on your ${p.row.exam.nameEn} goal`, hi: `आपके ${p.row.exam.nameHi ?? p.row.exam.nameEn} लक्ष्य के अनुसार` };
            } else if (p.meta.subjects.some((s) => ctx.weakSubjectIds.has(s.id))) {
              const sMatch = p.meta.subjects.find((s) => ctx.weakSubjectIds.has(s.id))!;
              score += 35;
              reason = { en: `Practice to strengthen ${sMatch.nameEn}`, hi: `${sMatch.nameHi ?? sMatch.nameEn} मज़बूत करने के लिए` };
            } else if (p.meta.subjects.some((s) => ctx.practisedSubjectIds.has(s.id))) {
              const sMatch = p.meta.subjects.find((s) => ctx.practisedSubjectIds.has(s.id))!;
              score += 22;
              reason = { en: `Matches your ${sMatch.nameEn} practice`, hi: `आपके ${sMatch.nameHi ?? sMatch.nameEn} अभ्यास से मेल` };
            } else if (p.meta.hasFreePreview) {
              score += 12;
              reason = { en: 'Includes free sample test', hi: 'निःशुल्क सैंपल टेस्ट शामिल' };
            }
            if (p.row.featured) score += 8;
            if ((p.card.discountPercent ?? 0) > 0) score += 5;
            score += Math.min(8, p.card.testCount);
            return { item: p, score, reason };
          })
          .sort((a, b) => b.score - a.score)
          .slice(0, cap)
          .map((x) => {
            usedIds.add(x.item.row.id);
            return x.reason
              ? { ...x.item.card, matchReasonEn: x.reason.en, matchReasonHi: x.reason.hi }
              : x.item.card;
          });
        if (scored.length === 0) continue;
        sections.push({
          key: cfg.key,
          titleEn: cfg.titleEn,
          titleHi: cfg.titleHi,
          subtitleEn: cfg.subtitleEn,
          subtitleHi: cfg.subtitleHi,
          layoutVariant: cfg.layoutVariant,
          maxItems: cap,
          items: scored,
          viewAllParams: { sort: 'relevance' },
        });
        continue;
      }

      if (cfg.key === 'BEST_OFFERS') {
        const deals = pool
          .filter((p) => !p.card.enrolled && ((p.card.discountPercent ?? 0) > 0 || (p.row.pricePaise > 0 && !!p.card.activeCoupon)))
          .sort((a, b) => {
            const aDirect = (a.card.discountPercent ?? 0) > 0 ? 1 : 0;
            const bDirect = (b.card.discountPercent ?? 0) > 0 ? 1 : 0;
            return (
              bDirect - aDirect ||
              Number(b.row.featured) - Number(a.row.featured) ||
              b.card.testCount - a.card.testCount ||
              (b.card.discountPercent ?? 0) - (a.card.discountPercent ?? 0) ||
              (b.card.savingsPaise ?? 0) - (a.card.savingsPaise ?? 0)
            );
          })
          .slice(0, cap)
          .map((p) => p.card);
        if (deals.length === 0) continue;
        sections.push({
          key: cfg.key,
          titleEn: cfg.titleEn,
          titleHi: cfg.titleHi,
          subtitleEn: cfg.subtitleEn,
          subtitleHi: cfg.subtitleHi,
          layoutVariant: cfg.layoutVariant,
          maxItems: cap,
          items: deals,
          viewAllParams: { pricing: 'discounted', sort: 'discount_desc' },
        });
        continue;
      }

      if (cfg.key === 'WITHIN_BALANCE') {
        if (!ctx.walletEnabled || ctx.walletBalanceCoins <= 0) continue;
        const affordable = pool
          .filter((p) => !p.card.enrolled && p.row.pricePaise > 0 && paiseToCoins(p.card.pricePaise, ctx.coinValuePaise) <= ctx.walletBalanceCoins)
          .sort((a, b) => a.card.pricePaise - b.card.pricePaise)
          .slice(0, cap)
          .map((p) => p.card);
        if (affordable.length === 0) continue;
        sections.push({
          key: cfg.key,
          titleEn: cfg.titleEn,
          titleHi: cfg.titleHi,
          subtitleEn: cfg.subtitleEn,
          subtitleHi: cfg.subtitleHi,
          layoutVariant: cfg.layoutVariant,
          maxItems: cap,
          items: affordable,
          viewAllParams: { pricing: 'within_balance', sort: 'price_asc' },
        });
        continue;
      }

      if (cfg.key === 'TRENDING') {
        const ranked = pool
          .filter((p) => (p.card.recentEnrollments ?? 0) > 0 || (p.card.totalEnrollments ?? 0) > 0)
          .sort((a, b) => {
            const aPref = a.row.examId && ctx.preferredExamIds.has(a.row.examId) ? 2 : 0;
            const bPref = b.row.examId && ctx.preferredExamIds.has(b.row.examId) ? 2 : 0;
            const aScore = (a.card.recentEnrollments ?? 0) * 3 + (a.card.totalEnrollments ?? 0) + aPref;
            const bScore = (b.card.recentEnrollments ?? 0) * 3 + (b.card.totalEnrollments ?? 0) + bPref;
            return bScore - aScore;
          });
        const nonDup = ranked.filter((p) => !usedIds.has(p.row.id));
        const chosen = (nonDup.length >= 2 ? nonDup : ranked).slice(0, cap).map((p) => p.card);
        if (chosen.length === 0) continue;
        sections.push({
          key: cfg.key,
          titleEn: cfg.titleEn,
          titleHi: cfg.titleHi,
          subtitleEn: cfg.subtitleEn,
          subtitleHi: cfg.subtitleHi,
          layoutVariant: cfg.layoutVariant,
          maxItems: cap,
          items: chosen,
          viewAllParams: { sort: 'popular' },
        });
        continue;
      }

      if (cfg.key === 'FREE_PRACTICE') {
        const freeItems = pool
          .filter((p) => p.row.pricePaise === 0 || (!p.card.enrolled && p.meta.hasFreePreview))
          .sort((a, b) => Number(a.row.pricePaise === 0 ? 0 : 1) - Number(b.row.pricePaise === 0 ? 0 : 1) || b.card.testCount - a.card.testCount)
          .slice(0, cap)
          .map((p) => p.card);
        if (freeItems.length === 0) continue;
        sections.push({
          key: cfg.key,
          titleEn: cfg.titleEn,
          titleHi: cfg.titleHi,
          subtitleEn: cfg.subtitleEn,
          subtitleHi: cfg.subtitleHi,
          layoutVariant: cfg.layoutVariant,
          maxItems: cap,
          items: freeItems,
          viewAllParams: { pricing: 'sample_available' },
        });
        continue;
      }

      if (cfg.key === 'NEW_RELEASES') {
        const newest = [...pool]
          .sort((a, b) => (b.row.publishedAt ?? b.row.createdAt).getTime() - (a.row.publishedAt ?? a.row.createdAt).getTime())
          .slice(0, cap)
          .map((p) => p.card);
        if (newest.length === 0) continue;
        sections.push({
          key: cfg.key,
          titleEn: cfg.titleEn,
          titleHi: cfg.titleHi,
          subtitleEn: cfg.subtitleEn,
          subtitleHi: cfg.subtitleHi,
          layoutVariant: cfg.layoutVariant,
          maxItems: cap,
          items: newest,
          viewAllParams: { sort: 'newest' },
        });
        continue;
      }

      if (cfg.key === 'CUSTOM_COLLECTIONS') {
        for (const col of collectionsRaw) {
          const matched = this.filterForCollection(pool, col).slice(0, col.maxItems || cap).map((p) => p.card);
          if (matched.length === 0) continue;
          const viewAllParams: StoreCollectionViewAllParams = {
            collectionSlug: col.slug,
            ...(col.examId && { examId: col.examId }),
            ...(col.subjectId && { subjectId: col.subjectId }),
            ...(col.testKind && { testKind: col.testKind as TestKind }),
          };
          sections.push({
            key: `COLLECTION:${col.slug}`,
            collectionSlug: col.slug,
            titleEn: col.titleEn,
            titleHi: col.titleHi,
            subtitleEn: col.subtitleEn,
            subtitleHi: col.subtitleHi,
            badgeEn: col.badgeEn,
            badgeHi: col.badgeHi,
            accentColor: col.accentColor,
            layoutVariant: col.layoutVariant,
            maxItems: col.maxItems,
            items: matched,
            viewAllParams,
          });
        }
        continue;
      }

      if (cfg.key === 'SUBJECT_PATHWAYS') {
        // Auto-surface up to 2 genuine test-kind/subject pathways supported by catalog data (avoiding duplicates with Custom Collections)
        const existingSlugs = new Set(collectionsRaw.map((c) => c.slug));
        const pyqItems = pool.filter((p) => p.meta.testKinds.includes('PREVIOUS_YEAR')).slice(0, cap).map((p) => p.card);
        if (pyqItems.length >= 2 && !existingSlugs.has('previous-year-papers')) {
          sections.push({
            key: 'PATHWAY:PREVIOUS_YEAR',
            titleEn: 'Previous Year Paper Sets',
            titleHi: 'पिछले वर्षों के प्रश्न-पत्र',
            subtitleEn: 'Real exam patterns & timed practice',
            subtitleHi: 'पिछले वर्षों के प्रश्न-पत्रों का अभ्यास',
            layoutVariant: cfg.layoutVariant,
            maxItems: cap,
            items: pyqItems,
            viewAllParams: { testKind: 'PREVIOUS_YEAR' },
          });
        }
        const topSubj = subjects.find((s) => s.seriesCount >= 2);
        if (topSubj) {
          const subjItems = pool.filter((p) => p.meta.subjects.some((ms) => ms.id === topSubj.id)).slice(0, cap).map((p) => p.card);
          if (subjItems.length >= 2) {
            sections.push({
              key: `PATHWAY:${topSubj.slug}`,
              titleEn: `${topSubj.nameEn} Practice`,
              titleHi: topSubj.nameHi ? `${topSubj.nameHi} अभ्यास` : null,
              subtitleEn: `Targeted series covering ${topSubj.nameEn}`,
              subtitleHi: `${topSubj.nameEn} पर केंद्रित टेस्ट सीरीज़`,
              layoutVariant: cfg.layoutVariant,
              maxItems: cap,
              items: subjItems,
              viewAllParams: { subjectId: topSubj.id },
            });
          }
        }
      }
    }

    const popularQueries = [
      ...categories.slice(0, 4).map((c) => c.nameEn),
      ...subjects.slice(0, 3).map((s) => s.nameEn),
    ].slice(0, 6);

    const activeDiscountEvents = ctx.discountEvents
      .map((ev) => {
        const seriesCount = pool.filter(
          (p) => p.row.pricePaise > 0 && this.resolveEventCandidatePrice(p.row, ev) !== null,
        ).length;
        return { ...this.toDiscountEventDto(ev), seriesCount };
      })
      .filter((ev) => ev.seriesCount > 0);

    return {
      walletBalanceCoins: ctx.walletBalanceCoins,
      walletEnabled: ctx.walletEnabled,
      coinValuePaise: ctx.coinValuePaise,
      banners,
      categories,
      subjects,
      recentlyViewed,
      sections,
      popularQueries,
      activeCoupons: ctx.coupons,
      totalSeriesCount: pool.length,
      freeSeriesCount: pool.filter((p) => p.row.pricePaise === 0).length,
      bookmarkedCount: ctx.bookmarkedIds.size,
      activeDiscountEvents,
    };
  }

  async mine(userId: string) {
    const [ctx, rows] = await Promise.all([
      this.loadCatalogContext(userId),
      this.prisma.testSeries.findMany({
        where: { enrollments: { some: this.activeEnrollment(userId).where } },
        include: { ...cardInclude, enrollments: this.activeEnrollment(userId) },
      }),
    ]);
    return rows.map((s) => this.toRichCard(s, true, ctx));
  }

  async detail(userId: string, slug: string): Promise<SeriesDetailDto> {
    const s = await this.prisma.testSeries.findUnique({
      where: { slug },
      include: {
        ...cardInclude,
        enrollments: this.activeEnrollment(userId),
        tests: {
          orderBy: { sortOrder: 'asc' },
          where: { test: { status: 'PUBLISHED' } },
          select: {
            testId: true,
            freePreview: true,
            test: {
              select: {
                titleEn: true,
                titleHi: true,
                kind: true,
                allowLanguageSwitch: true,
                questions: {
                  select: {
                    question: {
                      select: {
                        difficulty: true,
                        subject: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!s || s.status !== 'PUBLISHED') throw new NotFoundException('Test series not found');

    const [ctx, enrolledCount, reviewsRaw] = await Promise.all([
      this.loadCatalogContext(userId),
      this.prisma.enrollment.count({ where: { seriesId: s.id, revokedAt: null } }),
      this.prisma.seriesReview?.findMany?.({
        where: { seriesId: s.id },
        orderBy: { createdAt: 'desc' },
        take: 30,
        include: { user: { select: { id: true, displayName: true } } },
      }).catch(() => []) ?? [],
    ]);

    const enrolled = s.enrollments.length > 0 || s.pricePaise === 0;
    const reviews: SeriesReviewDto[] = reviewsRaw.map((r) => ({
      id: r.id,
      userId: r.userId,
      userName: r.user?.displayName || 'Student',
      rating: r.rating,
      title: r.title,
      comment: r.comment,
      verifiedPurchase: r.verifiedPurchase,
      createdAt: r.createdAt.toISOString(),
    }));
    const myReview = reviews.find((r) => r.userId === userId) ?? null;

    const card = this.toRichCard(s, s.enrollments.length > 0, ctx);
    const couponAllowed = !card.activeDiscountEvent || card.activeDiscountEvent.stackWithCoupon;

    return {
      ...card,
      descriptionEn: s.descriptionEn,
      descriptionHi: s.descriptionHi,
      validityDays: s.validityDays,
      features: (s.features as { en: string; hi?: string | null }[]) ?? [],
      enrolledUntil: s.enrollments[0]?.expiresAt.toISOString() ?? null,
      enrolledCount,
      tests: await this.attempts.testCards(userId, s.tests.map((t) => ({ testId: t.testId, freePreview: t.freePreview })), enrolled),
      reviews,
      myReview,
      availableCoupons: s.pricePaise > 0 && card.pricePaise > 0 && couponAllowed ? ctx.coupons : [],
    };
  }

  async recordView(userId: string, slug: string) {
    const s = await this.prisma.testSeries.findUnique({ where: { slug }, select: { id: true, status: true } });
    if (!s || s.status !== 'PUBLISHED') throw new NotFoundException('Test series not found');
    await this.prisma.seriesView.upsert({
      where: { userId_seriesId: { userId, seriesId: s.id } },
      create: { userId, seriesId: s.id, viewedAt: new Date() },
      update: { viewedAt: new Date() },
    });
    return { ok: true };
  }

  async toggleBookmark(userId: string, slug: string) {
    const s = await this.prisma.testSeries.findUnique({ where: { slug }, select: { id: true, status: true } });
    if (!s || s.status !== 'PUBLISHED') throw new NotFoundException('Test series not found');
    const existing = await this.prisma.seriesBookmark.findUnique({ where: { userId_seriesId: { userId, seriesId: s.id } } });
    if (existing) {
      await this.prisma.seriesBookmark.delete({ where: { userId_seriesId: { userId, seriesId: s.id } } });
      return { bookmarked: false };
    }
    await this.prisma.seriesBookmark.create({ data: { userId, seriesId: s.id } });
    return { bookmarked: true };
  }

  async listReviews(slug: string) {
    const s = await this.prisma.testSeries.findUnique({ where: { slug }, select: { id: true, status: true } });
    if (!s || s.status !== 'PUBLISHED') throw new NotFoundException('Test series not found');
    const rows = await this.prisma.seriesReview.findMany({
      where: { seriesId: s.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { user: { select: { id: true, displayName: true } } },
    });
    return rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      userName: r.user?.displayName || 'Student',
      rating: r.rating,
      title: r.title,
      comment: r.comment,
      verifiedPurchase: r.verifiedPurchase,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async submitReview(userId: string, slug: string, input: SeriesReviewInput) {
    const s = await this.prisma.testSeries.findUnique({
      where: { slug },
      include: { tests: { select: { testId: true } } },
    });
    if (!s || s.status !== 'PUBLISHED') throw new NotFoundException('Test series not found');

    const enrollment = await this.prisma.enrollment.findFirst({ where: { userId, seriesId: s.id, revokedAt: null } });
    let attempted = false;
    if (!enrollment && s.pricePaise === 0 && s.tests.length > 0) {
      const cnt = await this.prisma.attempt.count({
        where: { userId, testId: { in: s.tests.map((t) => t.testId) } },
      });
      attempted = cnt > 0;
    }
    if (!enrollment && !attempted) {
      throw new ForbiddenException('Enroll in or practise a test in this series before reviewing it');
    }

    const review = await this.prisma.seriesReview.upsert({
      where: { seriesId_userId: { seriesId: s.id, userId } },
      create: {
        seriesId: s.id,
        userId,
        rating: input.rating,
        title: input.title || null,
        comment: input.comment || null,
        verifiedPurchase: enrollment?.source === 'PURCHASE',
      },
      update: {
        rating: input.rating,
        title: input.title || null,
        comment: input.comment || null,
        verifiedPurchase: enrollment?.source === 'PURCHASE',
      },
      include: { user: { select: { id: true, displayName: true } } },
    });

    const agg = await this.prisma.seriesReview.aggregate({
      where: { seriesId: s.id },
      _avg: { rating: true },
      _count: { rating: true },
    });

    return {
      review: {
        id: review.id,
        userId: review.userId,
        userName: review.user?.displayName || 'Student',
        rating: review.rating,
        title: review.title,
        comment: review.comment,
        verifiedPurchase: review.verifiedPurchase,
        createdAt: review.createdAt.toISOString(),
      },
      rating: agg._avg.rating ? Math.round((agg._avg.rating + Number.EPSILON) * 10) / 10 : null,
      reviewCount: agg._count.rating,
    };
  }

  async purchase(userId: string, slug: string, input: { couponCode?: string | null; idempotencyKey: string }): Promise<{ enrolled: boolean; checkout: CheckoutDto | null }> {
    const s = await this.prisma.testSeries.findUnique({ where: { slug } });
    if (!s || s.status !== 'PUBLISHED') throw new NotFoundException('Test series not found');

    if (s.pricePaise === 0) {
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
        const active = await tx.enrollment.findFirst({ where: { userId, seriesId: s.id, revokedAt: null, expiresAt: { gt: new Date() } } });
        if (active) return;
        await tx.enrollment.upsert({
          where: { userId_seriesId: { userId, seriesId: s.id } },
          create: { userId, seriesId: s.id, source: 'FREE', expiresAt: new Date(Date.now() + s.validityDays * 86_400_000) },
          update: { source: 'FREE', revokedAt: null, expiresAt: new Date(Date.now() + s.validityDays * 86_400_000) },
        });
      });
      return { enrolled: true, checkout: null };
    }
    const activeEvents = await this.loadActiveDiscountEvents();
    const { effectivePricePaise, winningEvent } = this.resolveSeriesDiscount(s, activeEvents);
    const couponCode = input.couponCode?.trim().toUpperCase() || null;
    if (winningEvent && !winningEvent.stackWithCoupon && couponCode) {
      throw new BadRequestException('Promo codes cannot be combined with this limited-time discount event');
    }

    // Coin-only: serialize on User + idempotencyKey inside the TX so concurrent requests cannot double-spend.
    await this.payments.singleFlight(JSON.stringify([userId, 'SERIES_PURCHASE', s.id, input.idempotencyKey]), () =>
      this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.idempotencyKey}, 0))`;
        await tx.$executeRaw`SELECT 1 FROM "User" WHERE id = ${userId} FOR UPDATE`;
        const active = await tx.enrollment.findFirst({ where: { userId, seriesId: s.id, revokedAt: null, expiresAt: { gt: new Date() } } });
        if (active) return null;
        const prior = await tx.order.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
        if (prior) {
          if (prior.userId !== userId || prior.kind !== 'SERIES_PURCHASE' || prior.refId !== s.id) throw new ConflictException('Idempotency key reused for a different purchase');
          throw new ConflictException('This purchase was already processed. Use a new checkout to renew access.');
        }
        const o = await this.payments.createCoinOrder(
          {
            userId,
            kind: 'SERIES_PURCHASE',
            refId: s.id,
            descriptionEn: `Test series: ${s.titleEn}`,
            amountPaise: effectivePricePaise,
            couponCode,
            idempotencyKey: input.idempotencyKey,
          },
          tx,
        );
        if (o.status === 'PAID') await this.payments.fulfill(o.id, tx);
        return o;
      }),
    );
    return { enrolled: true, checkout: null };
  }

  async quote(slug: string, couponCode = '') {
    const s = await this.prisma.testSeries.findUnique({ where: { slug } });
    if (!s || (s.status !== undefined && s.status !== 'PUBLISHED')) throw new NotFoundException('Test series not found');

    const activeEvents = await this.loadActiveDiscountEvents();
    const { effectivePricePaise, winningEvent, eventDiscountPaise } = this.resolveSeriesDiscount(s, activeEvents);
    const normalizedCoupon = couponCode?.trim().toUpperCase() || '';

    if (winningEvent && !winningEvent.stackWithCoupon && normalizedCoupon) {
      throw new BadRequestException('Promo codes cannot be combined with this limited-time discount event');
    }

    const couponQuote = normalizedCoupon
      ? await this.payments.quoteCoupon(normalizedCoupon, 'SERIES_PURCHASE', effectivePricePaise)
      : { discountPaise: 0 };
    const discountPaise = Math.min(effectivePricePaise, Math.max(0, couponQuote.discountPaise));
    const finalPaise = Math.max(0, effectivePricePaise - discountPaise);
    const { coinValuePaise } = await this.safeWalletSettings();
    const payableCoins = paiseToCoins(finalPaise, coinValuePaise);

    return {
      pricePaise: effectivePricePaise,
      originalPaise: effectivePricePaise,
      basePricePaise: s.pricePaise,
      eventDiscountPaise,
      discountPaise,
      finalPaise,
      payablePaise: finalPaise,
      payableCoins,
      discountCoins: paiseToCoins(effectivePricePaise, coinValuePaise) - payableCoins,
      activeDiscountEvent: winningEvent ? this.toDiscountEventDto(winningEvent) : null,
    };
  }

  // ------------------------------------------------------------- Admin

  adminList() {
    return this.prisma.testSeries.findMany({
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
      include: { exam: { select: { nameEn: true } }, _count: { select: { tests: true, enrollments: true, reviews: true } } },
    });
  }

  async adminGet(id: string) {
    const s = await this.prisma.testSeries.findUnique({
      where: { id },
      include: {
        tests: { orderBy: { sortOrder: 'asc' }, include: { test: { select: { id: true, titleEn: true, status: true, kind: true, durationMinutes: true } } } },
        _count: { select: { enrollments: true, reviews: true } },
      },
    });
    if (!s) throw new NotFoundException('Series not found');
    return s;
  }

  private data(input: SeriesInput) {
    const { tests: _t, ...rest } = input;
    return { ...rest, examId: rest.examId || null, features: rest.features as unknown as Prisma.InputJsonValue };
  }

  private async writeTests(tx: Prisma.TransactionClient, seriesId: string, input: SeriesInput) {
    const ids = input.tests.map((t) => t.testId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('A test is listed twice');
    if ((await tx.test.count({ where: { id: { in: ids } } })) !== ids.length) throw new BadRequestException('Unknown test in list');
    await tx.seriesTest.deleteMany({ where: { seriesId } });
    if (ids.length) await tx.seriesTest.createMany({ data: input.tests.map((t, i) => ({ seriesId, testId: t.testId, freePreview: t.freePreview, sortOrder: i })) });
  }

  private conflict(e: unknown): never {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Slug already in use');
    throw e;
  }

  async create(input: SeriesInput, actor: AuditActor) {
    const out = await this.prisma.$transaction(async (tx) => {
      const s = await tx.testSeries.create({ data: this.data(input) }).catch((e) => this.conflict(e));
      await this.writeTests(tx, s.id, input);
      await this.audit.log(actor, { action: 'series.create', entityType: 'TestSeries', entityId: s.id, after: input }, tx);
      return s;
    });
    this.invalidatePublishedSeriesCache();
    return out;
  }

  async update(id: string, input: SeriesInput, actor: AuditActor) {
    const before = await this.adminGet(id);
    if (before.status === 'PUBLISHED' && before.slug !== input.slug) throw new ConflictException('Slug cannot change after publishing');
    const out = await this.prisma.$transaction(async (tx) => {
      const s = await tx.testSeries.update({ where: { id }, data: this.data(input) }).catch((e) => this.conflict(e));
      await this.writeTests(tx, id, input);
      await this.audit.log(actor, { action: 'series.update', entityType: 'TestSeries', entityId: id, before, after: input }, tx);
      return s;
    });
    this.invalidatePublishedSeriesCache();
    return out;
  }

  async setStatus(id: string, status: SeriesStatus, actor: AuditActor) {
    const s = await this.adminGet(id);
    if (status === 'PUBLISHED' && !s.tests.some((t) => t.test.status === 'PUBLISHED')) throw new BadRequestException('Add at least one published test first');
    const updated = await this.prisma.testSeries.update({
      where: { id },
      data: {
        status,
        ...(status === 'PUBLISHED' && !s.publishedAt ? { publishedAt: new Date() } : {}),
      },
    });
    this.invalidatePublishedSeriesCache();
    await this.audit.log(actor, { action: `series.${status.toLowerCase()}`, entityType: 'TestSeries', entityId: id, before: { status: s.status }, after: { status } });
    return updated;
  }

  async grant(id: string, email: string, days: number, actor: AuditActor) {
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!user) throw new NotFoundException('No student with that email');
    const e = await this.prisma.enrollment.upsert({
      where: { userId_seriesId: { userId: user.id, seriesId: id } },
      create: { userId: user.id, seriesId: id, source: 'ADMIN_GRANT', expiresAt: new Date(Date.now() + days * 86_400_000) },
      update: { source: 'ADMIN_GRANT', revokedAt: null, expiresAt: new Date(Date.now() + days * 86_400_000) },
    });
    await this.audit.log(actor, { action: 'series.grant', entityType: 'TestSeries', entityId: id, meta: { userId: user.id, days } });
    const s = await this.prisma.testSeries.findUniqueOrThrow({ where: { id } });
    await this.notifications.event('ACCESS_GRANTED', user.id, { series: { en: s.titleEn, hi: s.titleHi }, days }, { link: `/series/${s.slug}` });
    return e;
  }

  async adminListSections() {
    return this.ensureDefaultSections();
  }

  async adminUpdateSections(body: StoreSectionUpdateInput, actor: AuditActor) {
    const before = await this.ensureDefaultSections();
    await this.prisma.$transaction(
      body.sections.map((s) =>
        this.prisma.storeSection.upsert({
          where: { key: s.key },
          create: s,
          update: s,
        }),
      ),
    );
    const after = await this.prisma.storeSection.findMany({ orderBy: { sortOrder: 'asc' } });
    await this.audit.log(actor, { action: 'store_sections.update', entityType: 'StoreSection', before, after });
    return after;
  }

  adminListCollections() {
    return this.prisma.storeCollection.findMany({
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
      include: { items: { orderBy: { sortOrder: 'asc' }, include: { series: { select: { id: true, titleEn: true, slug: true } } } } },
    });
  }

  private collectionData(input: StoreCollectionInput) {
    const { seriesIds: _ids, startsAt, endsAt, ...rest } = input;
    return {
      ...rest,
      examId: rest.examId || null,
      subjectId: rest.subjectId || null,
      testKind: rest.testKind || null,
      startsAt: startsAt ? new Date(startsAt) : null,
      endsAt: endsAt ? new Date(endsAt) : null,
    };
  }

  async adminCreateCollection(input: StoreCollectionInput, actor: AuditActor) {
    return this.prisma.$transaction(async (tx) => {
      const col = await tx.storeCollection.create({ data: this.collectionData(input) }).catch((e) => this.conflict(e));
      if (input.seriesIds.length) {
        await tx.storeCollectionItem.createMany({
          data: input.seriesIds.map((seriesId, idx) => ({ collectionId: col.id, seriesId, sortOrder: idx })),
        });
      }
      await this.audit.log(actor, { action: 'store_collection.create', entityType: 'StoreCollection', entityId: col.id, after: input }, tx);
      return tx.storeCollection.findUnique({ where: { id: col.id }, include: { items: true } });
    });
  }

  async adminUpdateCollection(id: string, input: StoreCollectionInput, actor: AuditActor) {
    const before = await this.prisma.storeCollection.findUnique({ where: { id }, include: { items: true } });
    if (!before) throw new NotFoundException('Collection not found');
    return this.prisma.$transaction(async (tx) => {
      await tx.storeCollection.update({ where: { id }, data: this.collectionData(input) }).catch((e) => this.conflict(e));
      await tx.storeCollectionItem.deleteMany({ where: { collectionId: id } });
      if (input.seriesIds.length) {
        await tx.storeCollectionItem.createMany({
          data: input.seriesIds.map((seriesId, idx) => ({ collectionId: id, seriesId, sortOrder: idx })),
        });
      }
      await this.audit.log(actor, { action: 'store_collection.update', entityType: 'StoreCollection', entityId: id, before, after: input }, tx);
      return tx.storeCollection.findUnique({ where: { id }, include: { items: true } });
    });
  }

  async adminDeleteCollection(id: string, actor: AuditActor) {
    const before = await this.prisma.storeCollection.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Collection not found');
    await this.prisma.storeCollection.delete({ where: { id } });
    await this.audit.log(actor, { action: 'store_collection.delete', entityType: 'StoreCollection', entityId: id, before });
    return { ok: true };
  }

  adminListDiscountEvents() {
    return this.prisma.storeDiscountEvent.findMany({
      orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
      include: adminDiscountEventInclude,
    });
  }

  private mapDiscountEventError(e: unknown): never {
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === 'P2002') throw new ConflictException('Slug already in use');
      if (e.code === 'P2025') throw new NotFoundException('Discount event not found');
      if (e.code === 'P2003') throw new BadRequestException('Invalid exam or series reference');
    }
    throw e;
  }

  private async prepareDiscountEventWrite(tx: Prisma.TransactionClient, input: StoreDiscountEventInput) {
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(input.endsAt);
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) {
      throw new BadRequestException('End time must be after start time');
    }

    if (input.discountType === 'PERCENT') {
      if (input.percentOff == null || input.percentOff < 1 || input.percentOff > 90) {
        throw new BadRequestException('Specify percentage discount between 1 and 90');
      }
    } else if (input.amountOffPaise == null || input.amountOffPaise < 100) {
      throw new BadRequestException('Specify rupee discount of at least ₹1');
    }

    let examId: string | null = null;
    let seriesIds: string[] = [];

    if (input.scopeType === 'EXAM') {
      if (!input.examId) throw new BadRequestException('Select an exam for exam-scoped event');
      const exam = await tx.exam.findUnique({ where: { id: input.examId }, select: { id: true } });
      if (!exam) throw new BadRequestException('Selected exam not found');
      examId = exam.id;
    } else if (input.scopeType === 'SELECTED') {
      seriesIds = [...new Set(input.seriesIds.map((id) => id.trim()).filter(Boolean))];
      if (seriesIds.length === 0) {
        throw new BadRequestException('Select at least one test series');
      }
      const existingCount = await tx.testSeries.count({ where: { id: { in: seriesIds } } });
      if (existingCount !== seriesIds.length) {
        throw new BadRequestException('One or more selected test series do not exist');
      }
    }

    const { seriesIds: _s, startsAt: _st, endsAt: _en, ...rest } = input;
    return {
      data: {
        ...rest,
        titleHi: rest.titleHi || null,
        subtitleEn: rest.subtitleEn || null,
        subtitleHi: rest.subtitleHi || null,
        badgeEn: rest.badgeEn || null,
        badgeHi: rest.badgeHi || null,
        bannerImageUrl: rest.bannerImageUrl || null,
        examId,
        percentOff: input.discountType === 'PERCENT' ? input.percentOff! : null,
        amountOffPaise: input.discountType === 'FLAT_PAISE' ? input.amountOffPaise! : null,
        startsAt,
        endsAt,
      },
      seriesIds,
    };
  }

  async adminCreateDiscountEvent(input: StoreDiscountEventInput, actor?: AuditActor) {
    return this.prisma.$transaction(async (tx) => {
      const { data, seriesIds } = await this.prepareDiscountEventWrite(tx, input);
      const ev = await tx.storeDiscountEvent.create({ data }).catch((e) => this.mapDiscountEventError(e));
      if (seriesIds.length) {
        await tx.storeDiscountEventItem.createMany({
          data: seriesIds.map((seriesId) => ({ eventId: ev.id, seriesId })),
        });
      }
      if (actor) {
        await this.audit.log(actor, { action: 'store_discount_event.create', entityType: 'StoreDiscountEvent', entityId: ev.id, after: input }, tx);
      }
      return tx.storeDiscountEvent.findUniqueOrThrow({ where: { id: ev.id }, include: adminDiscountEventInclude });
    });
  }

  async adminUpdateDiscountEvent(id: string, input: StoreDiscountEventInput, actor?: AuditActor) {
    const before = await this.prisma.storeDiscountEvent.findUnique({ where: { id }, include: { items: true } });
    if (!before) throw new NotFoundException('Discount event not found');
    return this.prisma.$transaction(async (tx) => {
      const { data, seriesIds } = await this.prepareDiscountEventWrite(tx, input);
      await tx.storeDiscountEvent.update({ where: { id }, data }).catch((e) => this.mapDiscountEventError(e));
      await tx.storeDiscountEventItem.deleteMany({ where: { eventId: id } });
      if (seriesIds.length) {
        await tx.storeDiscountEventItem.createMany({
          data: seriesIds.map((seriesId) => ({ eventId: id, seriesId })),
        });
      }
      if (actor) {
        await this.audit.log(actor, { action: 'store_discount_event.update', entityType: 'StoreDiscountEvent', entityId: id, before, after: input }, tx);
      }
      return tx.storeDiscountEvent.findUniqueOrThrow({ where: { id }, include: adminDiscountEventInclude });
    });
  }

  async adminDeleteDiscountEvent(id: string, actor?: AuditActor) {
    const before = await this.prisma.storeDiscountEvent.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Discount event not found');
    await this.prisma.storeDiscountEvent.delete({ where: { id } }).catch((e) => this.mapDiscountEventError(e));
    if (actor) {
      await this.audit.log(actor, { action: 'store_discount_event.delete', entityType: 'StoreDiscountEvent', entityId: id, before });
    }
    return { ok: true };
  }
}
