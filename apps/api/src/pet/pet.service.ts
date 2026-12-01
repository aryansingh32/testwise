import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  levelForXp,
  paiseToCoins,
  petCohort,
  PET_DEFAULT_CONFIG,
  PET_DEFAULT_PREFERENCES,
  petRouteMatches,
  type PetCampaignSummary,
  type PetConfig,
  type PetContextDto,
  type PetPreferences,
  type PetSegmentId,
  type PrizeTier,
} from '@testwise/shared';
import { AppConfigService } from '../app-config/app-config.service';
import { AttemptsService } from '../attempts/attempts.service';
import { PrismaService } from '../common/prisma.service';
import { istDateKey, istDayStart } from '../engagement/engagement.services';
import { NotificationsService } from '../notifications/notifications.service';

function ageFromDob(dob: Date | string | null | undefined, now = new Date()): number | null {
  if (!dob) return null;
  const d = dob instanceof Date ? dob : new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  let a = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) a--;
  return a;
}

function clipSummary(value: string | null | undefined, max = 180): string | null {
  if (!value) return null;
  const clean = value.replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function deriveServerSegments(input: {
  accountAgeDays: number;
  testsCompleted: number;
  paidOrdersCount: number;
  hasUnfinished: boolean;
  examCount: number;
  totalFriends: number;
  openTicketsCount: number;
  daysSinceLastActivity: number | null;
  streakDays: number;
  level: number;
  upcomingRegisteredCount: number;
  optedOut: boolean;
  recommendedSeriesCount: number;
}): PetSegmentId[] {
  const segs: PetSegmentId[] = [];
  if (input.optedOut) segs.push('promotions_opted_out');
  if (input.accountAgeDays <= 3) segs.push('newly_registered');
  if (input.testsCompleted < 2) segs.push('beginner_needs_guidance');
  if (input.daysSinceLastActivity !== null && input.daysSinceLastActivity >= 4) segs.push('inactive');
  else if (input.streakDays >= 2 || (input.daysSinceLastActivity !== null && input.daysSinceLastActivity >= 1)) segs.push('returning');
  if (input.testsCompleted >= 5 || input.level >= 4) segs.push('experienced');
  if (input.testsCompleted >= 2 && input.paidOrdersCount === 0) segs.push('active_free_learner');
  if (input.hasUnfinished) segs.push('unfinished_activity');
  if (input.examCount > 0) segs.push('exam_specific');
  if (input.recommendedSeriesCount > 0 && input.testsCompleted >= 1) segs.push('premium_interested');
  if (input.paidOrdersCount === 1) segs.push('first_time_customer');
  else if (input.paidOrdersCount >= 2) segs.push('existing_customer');
  if (input.totalFriends > 0) segs.push('referral_participant');
  if (input.openTicketsCount > 0) segs.push('pending_support');
  if (input.upcomingRegisteredCount > 0) segs.push('event_interested');
  return segs;
}

@Injectable()
export class PetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly attempts: AttemptsService,
    private readonly notifications: NotificationsService,
  ) {}

  async getMe(userId: string) {
    const [preferences, rows] = await Promise.all([
      this.prisma.petPreference.findUnique({
        where: { userId },
        select: { hidden: true, paused: true, reducedMotion: true, muted: true, promotionsDisabled: true },
      }),
      this.prisma.petTutorialHistory.findMany({
        where: { userId },
        select: { tutorialId: true, status: true },
      }),
    ]);
    return {
      preferences: preferences ?? PET_DEFAULT_PREFERENCES,
      history: Object.fromEntries(rows.map((r) => [r.tutorialId, r.status])),
    };
  }

  savePreferences(userId: string, body: PetPreferences) {
    return this.prisma.petPreference.upsert({
      where: { userId },
      create: { userId, ...body },
      update: body,
      select: { hidden: true, paused: true, reducedMotion: true, muted: true, promotionsDisabled: true },
    });
  }

  async saveHistory(userId: string, tutorialId: string, status: string) {
    if (status === 'started') {
      await this.prisma.petTutorialHistory.createMany({
        data: [{ userId, tutorialId, status }],
        skipDuplicates: true,
      });
    } else {
      await this.prisma.petTutorialHistory.upsert({
        where: { userId_tutorialId: { userId, tutorialId } },
        create: { userId, tutorialId, status },
        update: { status },
      });
    }
    return { ok: true };
  }

  async recordEvent(
    userId: string,
    input: {
      event: string;
      tutorialId?: string;
      route: string;
      experiment: string;
      dedupeKey?: string;
      dedupeWindowSeconds?: number;
      meta?: Record<string, string | number | boolean | null>;
    },
  ) {
    if (input.dedupeKey) {
      const windowSec = Math.max(10, Math.min(86400, input.dedupeWindowSeconds ?? 1800));
      const since = new Date(Date.now() - windowSec * 1000);
      const existing = await this.prisma.petEvent.findFirst({
        where: { userId, event: input.event, dedupeKey: input.dedupeKey, createdAt: { gte: since } },
        select: { id: true },
      });
      if (existing) return { ok: true, deduplicated: true };
    }
    await this.prisma.petEvent.create({
      data: {
        userId,
        event: input.event,
        tutorialId: input.tutorialId,
        route: input.route,
        experiment: input.experiment,
        dedupeKey: input.dedupeKey ?? null,
        meta: input.meta ? (input.meta as Prisma.InputJsonValue) : Prisma.DbNull,
      },
    });
    return { ok: true, deduplicated: false };
  }

  /**
   * Builds a strictly grounded, authorized student context snapshot without sending
   * raw database rows or unredacted private financial/notification details.
   */
  async getContext(userId: string): Promise<PetContextDto> {
    const now = new Date();
    const soonWindow = new Date(now.getTime() + 48 * 3600_000);

    const [
      user,
      userExams,
      coinsCfg,
      walletCfg,
      referralCfg,
      duelsCfg,
      paidDuelsCfg,
      flagsCfg,
      supportCfg,
      ageCfg,
      publishedPetCfg,
      petPrefRow,
      answeredToday,
      openAttempt,
      latestEnrollment,
      allEnrollments,
      analytics,
      mistakes,
      unreadCount,
      inbox,
      liveCount,
      upcomingCount,
      upcomingRegs,
      featuredTournaments,
      publishedSeriesRows,
      activeBanners,
      walletRow,
      cheapestPack,
      allPacksRows,
      recentOrders,
      dailyClaimRow,
      cheapestDuelOffer,
      referralFriendsCount,
      referralCommissionAgg,
      tickets,
      faqs,
      petPromoEventsToday,
    ] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
          id: true,
          displayName: true,
          language: true,
          audience: true,
          classLevel: true,
          dateOfBirth: true,
          createdAt: true,
          xp: true,
          streakDays: true,
          dailyGoalQuestions: true,
          duelRating: true,
          duelWins: true,
          duelStreak: true,
          referralCode: true,
          lastActiveOn: true,
        },
      }),
      this.prisma.userExam.findMany({
        where: { userId },
        include: { exam: { select: { id: true, nameEn: true, nameHi: true } } },
      }),
      this.config.get('gamification.coins'),
      this.config.get('wallet.settings'),
      this.config.get('referral.settings'),
      this.config.get('duels.settings'),
      this.config.get('duels.paid'),
      this.config.get('features.flags'),
      this.config.get('support.contact'),
      this.config.get('policy.age'),
      this.config.get('pet.published'),
      this.prisma.petPreference?.findUnique?.({
        where: { userId },
        select: { promotionsDisabled: true },
      }) ?? Promise.resolve(null),
      this.prisma.attemptAnswer.count({
        where: {
          attempt: { userId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] }, submittedAt: { gte: istDayStart() } },
          OR: [{ selectedLabels: { isEmpty: false } }, { numericValue: { not: null } }],
        },
      }),
      this.prisma.attempt.findFirst({
        where: { userId, status: 'IN_PROGRESS', deadlineAt: { gt: now } },
        orderBy: { startedAt: 'desc' },
        include: {
          test: { select: { titleEn: true, titleHi: true } },
          tournament: { select: { titleEn: true, titleHi: true } },
          _count: { select: { answers: true } },
        },
      }),
      this.prisma.enrollment.findFirst({
        where: { userId, revokedAt: null, expiresAt: { gt: now }, series: { status: 'PUBLISHED' } },
        orderBy: { createdAt: 'desc' },
        include: {
          series: {
            include: { tests: { where: { test: { status: 'PUBLISHED' } }, select: { testId: true } } },
          },
        },
      }),
      this.prisma.enrollment.findMany?.({
        where: { userId, revokedAt: null, expiresAt: { gt: now } },
        select: { seriesId: true },
      }) ?? Promise.resolve([]),
      this.attempts.analytics(userId),
      this.attempts.mistakes(userId),
      this.notifications.unreadCount(userId),
      this.notifications.inbox(userId),
      this.prisma.tournament.count({ where: { status: 'LIVE' } }),
      this.prisma.tournament.count({ where: { status: { in: ['REG_OPEN', 'SCHEDULED'] } } }),
      this.prisma.registration.findMany({
        where: {
          userId,
          status: 'CONFIRMED',
          tournament: { status: { in: ['REG_OPEN', 'REG_CLOSED', 'SCHEDULED', 'LIVE'] }, endsAt: { gt: now }, startsAt: { lte: soonWindow } },
        },
        include: { tournament: { select: { slug: true, titleEn: true, titleHi: true, startsAt: true } } },
        orderBy: { tournament: { startsAt: 'asc' } },
        take: 3,
      }),
      this.prisma.tournament.findMany?.({
        where: { status: { in: ['LIVE', 'REG_OPEN', 'SCHEDULED'] }, endsAt: { gt: now } },
        orderBy: [{ featured: 'desc' }, { startsAt: 'asc' }],
        take: 6,
        select: {
          slug: true,
          examId: true,
          titleEn: true,
          titleHi: true,
          status: true,
          format: true,
          entryMode: true,
          entryFeePaise: true,
          prizePoolPaise: true,
          prizeTiers: true,
          maxParticipants: true,
          startsAt: true,
          questionCount: true,
          durationMinutes: true,
          rulesEn: true,
          rulesHi: true,
          _count: { select: { registrations: { where: { status: 'CONFIRMED' } } } },
        },
      }) ?? Promise.resolve([]),
      this.prisma.testSeries?.findMany?.({
        where: { status: 'PUBLISHED' },
        orderBy: [{ featured: 'desc' }, { sortOrder: 'asc' }],
        take: 12,
        select: {
          id: true,
          slug: true,
          titleEn: true,
          titleHi: true,
          examId: true,
          pricePaise: true,
          mrpPaise: true,
          exam: { select: { nameEn: true, nameHi: true } },
          tests: { where: { test: { status: 'PUBLISHED' } }, select: { freePreview: true } },
        },
      }) ?? Promise.resolve([]),
      this.prisma.banner?.findMany?.({
        where: {
          active: true,
          AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
        },
        orderBy: [{ placement: 'desc' }, { sortOrder: 'asc' }],
        take: 6,
        select: {
          id: true,
          placement: true,
          tagEn: true,
          tagHi: true,
          titleEn: true,
          titleHi: true,
          subtitleEn: true,
          subtitleHi: true,
          ctaEn: true,
          ctaHi: true,
          linkType: true,
          linkTarget: true,
        },
      }) ?? Promise.resolve([]),
      this.prisma.wallet?.findUnique?.({
        where: { userId },
        select: { purchased: true, earned: true },
      }) ?? Promise.resolve(null),
      this.prisma.coinPack?.findFirst?.({
        where: { active: true },
        orderBy: [{ pricePaise: 'asc' }, { sortOrder: 'asc' }],
        select: { id: true, titleEn: true, titleHi: true, coins: true, bonusCoins: true, pricePaise: true },
      }) ?? Promise.resolve(null),
      this.prisma.coinPack?.findMany?.({
        where: { active: true },
        orderBy: [{ pricePaise: 'asc' }, { sortOrder: 'asc' }],
        select: { id: true, titleEn: true, titleHi: true, coins: true, bonusCoins: true, pricePaise: true, badgeEn: true, badgeHi: true },
      }) ?? Promise.resolve([]),
      this.prisma.order?.findMany?.({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 15,
        select: { id: true, kind: true, status: true, amountPaise: true, descriptionEn: true, createdAt: true, updatedAt: true },
      }) ?? Promise.resolve([]),
      this.prisma.walletTxn?.findUnique?.({
        where: { idempotencyKey: `game:daily:${userId}:${istDateKey()}` },
        select: { id: true },
      }) ?? Promise.resolve(null),
      this.prisma.duelOffer?.findFirst?.({
        where: { status: 'LIVE' },
        orderBy: { entryCoins: 'asc' },
        select: { id: true, titleEn: true, titleHi: true, entryCoins: true, prizeCoins: true, questionCount: true },
      }) ?? Promise.resolve(null),
      this.prisma.user?.count?.({ where: { referredById: userId } }) ?? Promise.resolve(0),
      this.prisma.referralCommission?.aggregate?.({
        where: { userId },
        _sum: { coinsAwarded: true },
      }) ?? Promise.resolve({ _sum: { coinsAwarded: 0 } }),
      this.prisma.supportTicket.findMany({
        where: { userId },
        orderBy: { updatedAt: 'desc' },
        select: { id: true, subject: true, category: true, status: true, updatedAt: true },
        take: 5,
      }),
      this.prisma.faq.findMany({
        where: { active: true },
        orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }],
        select: { id: true, category: true, questionEn: true, questionHi: true, answerEn: true, answerHi: true },
        take: 6,
      }),
      this.prisma.petEvent?.findMany?.({
        where: {
          userId,
          createdAt: { gte: istDayStart() },
          event: { in: ['campaign_impression', 'campaign_dismissed', 'ad_suggested', 'referral_suggested', 'topup_suggested', 'contest_suggested'] },
        },
        select: { event: true, meta: true },
      }) ?? Promise.resolve([]),
    ]);

    const levelInfo = levelForXp(user.xp, coinsCfg?.xpPerLevel ?? 100);
    const goal = user.dailyGoalQuestions ?? 25;
    const coinValuePaise = Math.max(1, walletCfg?.coinValuePaise ?? 10);

    let enrolledSeries: PetContextDto['learning']['enrolledSeries'] = null;
    if (latestEnrollment) {
      const testIds = latestEnrollment.series.tests.map((t) => t.testId);
      const done = testIds.length
        ? await this.prisma.attempt.groupBy({
            by: ['testId'],
            where: { userId, testId: { in: testIds }, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } },
          })
        : [];
      enrolledSeries = {
        slug: latestEnrollment.series.slug,
        titleEn: latestEnrollment.series.titleEn,
        titleHi: latestEnrollment.series.titleHi,
        completedTests: done.length,
        totalTests: testIds.length,
      };
    }

    const trendPercents = analytics.trend.map((t) => t.percent);
    const lastScorePercent = trendPercents.length ? trendPercents[trendPercents.length - 1] : null;
    const bestScorePercent = trendPercents.length ? Math.max(...trendPercents) : null;
    const priorBest = trendPercents.length > 1 ? Math.max(...trendPercents.slice(0, -1)) : null;
    const isLatestPersonalBest =
      lastScorePercent !== null &&
      ((trendPercents.length === 1 && lastScorePercent > 0) || (priorBest !== null && lastScorePercent > priorBest));

    const weak = analytics.subjects.find((s) => s.attempted >= 1 && s.accuracy < 80) ?? analytics.subjects[0] ?? null;

    const firstName = user.displayName.trim().split(/\s+/)[0] || user.displayName;
    const openTicketsCount = tickets.filter((t) => t.status !== 'CLOSED').length;
    const daysSinceLastActivity = user.lastActiveOn
      ? Math.max(0, Math.floor((now.getTime() - new Date(user.lastActiveOn).getTime()) / 86_400_000))
      : null;

    const registeredSlugs = new Set(upcomingRegs.map((r) => r.tournament.slug));
    const userExamIds = new Set(userExams.map((e) => e.exam.id));
    const sortedContests = [...(featuredTournaments ?? [])].sort((a, b) => {
      const aMatch = a.examId && userExamIds.has(a.examId) ? 0 : 1;
      const bMatch = b.examId && userExamIds.has(b.examId) ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return a.startsAt.getTime() - b.startsAt.getTime();
    });

    const tiers = [...(duelsCfg?.tiers ?? [])].sort((a, b) => a.minRating - b.minRating);
    const rating = user.duelRating ?? 1200;
    const matchedTier = tiers.filter((t) => rating >= t.minRating).pop() ?? tiers[0] ?? { name: 'Bronze', nameHi: 'कांस्य' };

    const purchasedCoins = walletRow?.purchased ?? 0;
    const earnedCoins = walletRow?.earned ?? 0;
    const availableCoins = purchasedCoins + earnedCoins;

    const createdAtDate = (user as { createdAt?: Date | string }).createdAt;
    const accountAgeDays = createdAtDate
      ? Math.max(0, Math.floor((now.getTime() - new Date(createdAtDate).getTime()) / 86_400_000))
      : 0;
    const adultAge = (ageCfg as { adultAge?: number } | null)?.adultAge ?? 18;
    const minorPaidEntryAllowed = Boolean((ageCfg as { minorPaidEntryAllowed?: boolean } | null)?.minorPaidEntryAllowed);
    const dob = (user as { dateOfBirth?: Date | string | null }).dateOfBirth;
    const exactAge = ageFromDob(dob, now);
    const isMinor = exactAge !== null ? exactAge < adultAge : false;
    const minorTopUpAllowed = !isMinor || minorPaidEntryAllowed;

    const petCfg =
      publishedPetCfg && typeof publishedPetCfg === 'object' && 'campaigns' in publishedPetCfg
        ? (publishedPetCfg as typeof PET_DEFAULT_CONFIG)
        : PET_DEFAULT_CONFIG;

    const ordersList = (recentOrders ?? []) as {
      id: string;
      kind: string;
      status: 'CREATED' | 'PAID' | 'FAILED' | 'CANCELLED' | 'REFUNDED';
      amountPaise: number;
      descriptionEn: string;
      createdAt: Date;
      updatedAt: Date;
    }[];
    const paidOrders = ordersList.filter((o) => o.status === 'PAID');
    const paidOrdersCount = paidOrders.length;
    const topupOrdersCount = paidOrders.filter((o) => o.kind === 'COIN_TOPUP').length;
    const pendingOrFailed = ordersList.find(
      (o) =>
        (o.status === 'FAILED' || o.status === 'CREATED') &&
        now.getTime() - new Date(o.createdAt).getTime() <= 24 * 3600_000,
    );

    const ownedSeriesIds = (allEnrollments ?? []).map((e) => e.seriesId);
    const ownedSet = new Set(ownedSeriesIds);
    const seriesList = (publishedSeriesRows ?? []) as unknown as {
      id: string;
      slug: string;
      titleEn: string;
      titleHi: string | null;
      examId: string | null;
      pricePaise: number;
      mrpPaise: number | null;
      exam: { nameEn: string; nameHi: string | null } | null;
      tests: { freePreview: boolean }[];
    }[];
    const recommendedSeries = seriesList
      .filter((s) => !ownedSet.has(s.id))
      .sort((a, b) => {
        const am = a.examId && userExamIds.has(a.examId) ? 0 : 1;
        const bm = b.examId && userExamIds.has(b.examId) ? 0 : 1;
        return am - bm;
      })
      .slice(0, 3)
      .map((s) => ({
        id: s.id,
        slug: s.slug,
        titleEn: s.titleEn,
        titleHi: s.titleHi,
        pricePaise: s.pricePaise,
        mrpPaise: s.mrpPaise,
        priceCoins: paiseToCoins(s.pricePaise, coinValuePaise),
        mrpCoins: s.mrpPaise ? paiseToCoins(s.mrpPaise, coinValuePaise) : null,
        freeTestCount: s.tests.filter((t) => t.freePreview).length,
        totalTests: s.tests.length,
        examNameEn: s.exam?.nameEn ?? null,
        examNameHi: s.exam?.nameHi ?? null,
      }));

    const packsList = (
      (allPacksRows?.length ? allPacksRows : cheapestPack ? [{ ...cheapestPack, badgeEn: null, badgeHi: null }] : []) as {
        id: string;
        titleEn: string;
        titleHi: string | null;
        coins: number;
        bonusCoins: number;
        pricePaise: number;
        badgeEn: string | null;
        badgeHi: string | null;
      }[]
    ).map((p) => ({
      ...p,
      coinsPerRupee: Math.round(((p.coins + p.bonusCoins) / Math.max(1, p.pricePaise / 100)) * 10) / 10,
    }));

    const dailyArr = (coinsCfg as { dailyRewards?: number[]; enabled?: boolean; dailyEarnCap?: number } | null)?.dailyRewards ?? [10, 15, 20, 25, 30, 40, 50];
    const streakCount = Math.max(1, user.streakDays ?? 0);
    const cycleDay = ((streakCount - 1) % dailyArr.length) + 1;
    const dailyEnabled = Boolean(
      (coinsCfg as { enabled?: boolean } | null)?.enabled && walletCfg?.enabled && walletCfg?.automaticCoinGrantsEnabled,
    );
    const nextDailyCoins = dailyArr[cycleDay - 1] ?? 10;
    const dailyClaimable = Boolean(dailyEnabled && !dailyClaimRow && nextDailyCoins > 0);

    const referralEnabled = Boolean(referralCfg?.enabled && walletCfg?.enabled && walletCfg?.automaticCoinGrantsEnabled);
    const minWithdrawalPaise = referralCfg?.minWithdrawalForCommissionPaise ?? 25000;
    const refTermsEn = referralEnabled
      ? `Invite friends with code ${user.referralCode ?? 'your code'}: signup coin bonuses require automatic coin grants & valid claim, and 3-tier withdrawal commissions (A: ${referralCfg?.tierAPercent ?? 0}%, B: ${referralCfg?.tierBPercent ?? 0}%, C: ${referralCfg?.tierCPercent ?? 0}%) apply under active terms above Rs ${(minWithdrawalPaise / 100).toFixed(0)}.`
      : '';
    const refTermsHi = referralEnabled
      ? `कोड ${user.referralCode ?? ''} के तहत सक्रिय शर्तें: साइन-अप बोनस पात्र दावे पर और 3-स्तरीय निकासी कमीशन (A: ${referralCfg?.tierAPercent ?? 0}%, B: ${referralCfg?.tierBPercent ?? 0}%, C: ${referralCfg?.tierCPercent ?? 0}%) Rs ${(minWithdrawalPaise / 100).toFixed(0)}+ निकासी पर लागू।`
      : '';

    const segments = deriveServerSegments({
      accountAgeDays,
      testsCompleted: analytics.testsTaken,
      paidOrdersCount,
      hasUnfinished: Boolean(openAttempt),
      examCount: userExams.length,
      totalFriends: referralFriendsCount ?? 0,
      openTicketsCount,
      daysSinceLastActivity,
      streakDays: user.streakDays ?? 0,
      level: levelInfo.level,
      upcomingRegisteredCount: upcomingRegs.length,
      optedOut: Boolean(petPrefRow?.promotionsDisabled),
      recommendedSeriesCount: recommendedSeries.length,
    });

    const promoEvents = (petPromoEventsToday ?? []) as { event: string; meta: Record<string, unknown> | null }[];
    const usedToday = promoEvents.filter((e) => e.event !== 'campaign_dismissed').length;
    const dismissalsByCamp: Record<string, number> = {};
    const impressionsByCamp: Record<string, number> = {};
    for (const ev of promoEvents) {
      const cid = typeof ev.meta?.campaignId === 'string' ? ev.meta.campaignId : '';
      if (!cid) continue;
      if (ev.event === 'campaign_dismissed') dismissalsByCamp[cid] = (dismissalsByCamp[cid] ?? 0) + 1;
      if (ev.event === 'campaign_impression') impressionsByCamp[cid] = (impressionsByCamp[cid] ?? 0) + 1;
    }

    const sessionCap = petCfg.maxPromotionsPerSession ?? 1;
    const dailyCap = petCfg.maxPromotionsPerDay ?? 2;
    const minIntervalSeconds = petCfg.minSecondsBetweenUnsolicited ?? 90;
    const cohortBucket = petCohort(userId, `${petCfg.experiment}:ab`);
    const cohort: 'control' | 'treatment' = petCfg.experiment.includes('-ab') && cohortBucket < 15 ? 'control' : 'treatment';

    let authReason = 'authorized';
    let authorized = true;
    if (petPrefRow?.promotionsDisabled) {
      authorized = false;
      authReason = 'user_opt_out';
    } else if (!petCfg.promotionsEnabled) {
      authorized = false;
      authReason = 'promotion_kill_switch';
    } else if (analytics.testsTaken === 0) {
      authorized = false;
      authReason = 'beginner_journey';
    } else if (openTicketsCount > 0) {
      authorized = false;
      authReason = 'support_pending';
    } else if (usedToday >= dailyCap) {
      authorized = false;
      authReason = 'daily_promo_cap';
    } else if (cohort === 'control') {
      authorized = false;
      authReason = 'experiment_holdout_control';
    }

    const activeCampaigns: PetCampaignSummary[] = authorized
      ? (petCfg.campaigns ?? [])
          .filter((c) => {
            if (!c.enabled || c.status !== 'ACTIVE') return false;
            if (c.startsAt && new Date(c.startsAt).getTime() > now.getTime()) return false;
            if (c.endsAt && new Date(c.endsAt).getTime() <= now.getTime()) return false;
            if (c.minBalanceCoins !== null && availableCoins < c.minBalanceCoins) return false;
            if (c.maxBalanceCoins !== null && availableCoins > c.maxBalanceCoins) return false;
            if (c.targetSegments.length > 0 && !c.targetSegments.some((s) => segments.includes(s))) return false;
            if ((dismissalsByCamp[c.id] ?? 0) >= (c.hideAfterDismissals ?? 2)) return false;
            if ((impressionsByCamp[c.id] ?? 0) >= (c.maxImpressionsPerDay ?? 1)) return false;
            if (c.actionId === 'SHOW_TOPUP_OPTIONS' && !minorTopUpAllowed) return false;
            return true;
          })
          .slice(0, 6)
          .map((c) => ({
            id: c.id,
            name: c.name,
            type: c.type,
            priority: c.priority,
            titleEn: c.titleEn,
            titleHi: c.titleHi,
            bodyEn: c.bodyEn,
            bodyHi: c.bodyHi,
            ctaLabelEn: c.ctaLabelEn,
            ctaLabelHi: c.ctaLabelHi,
            actionId: c.actionId,
            actionRoute: c.actionRoute,
            linkedPackId: c.linkedPackId,
            linkedSeriesSlug: c.linkedSeriesSlug,
            linkedTournamentSlug: c.linkedTournamentSlug,
            couponCode: c.couponCode,
            cooldownSeconds: c.cooldownSeconds,
            maxImpressionsPerDay: c.maxImpressionsPerDay,
            maxImpressionsPerSession: c.maxImpressionsPerSession,
            hideAfterDismissals: c.hideAfterDismissals,
          }))
      : [];

    return {
      generatedAt: now.toISOString(),
      user: {
        id: user.id,
        firstName,
        displayName: user.displayName,
        language: user.language,
        audience: user.audience,
        classLevel: user.classLevel,
        examNames: userExams.map((ue) => ({ en: ue.exam.nameEn, hi: ue.exam.nameHi })),
        xp: user.xp,
        level: levelInfo.level,
        xpForNextLevel: levelInfo.xpForNext,
        xpIntoLevel: levelInfo.xpIntoLevel,
        streakDays: user.streakDays,
        dailyGoalQuestions: goal,
        answeredToday,
        goalCompletedToday: answeredToday >= goal,
        accountAgeDays,
        isMinor,
        minorTopUpAllowed,
        minorPaidEntryAllowed,
      },
      learning: {
        testsCompleted: analytics.testsTaken,
        averageAccuracy: analytics.averageAccuracy,
        lastScorePercent,
        bestScorePercent,
        isLatestPersonalBest,
        daysSinceLastActivity,
        unfinishedAttempt: openAttempt
          ? {
              attemptId: openAttempt.id,
              titleEn: openAttempt.tournament?.titleEn ?? openAttempt.test.titleEn,
              titleHi: openAttempt.tournament?.titleHi ?? openAttempt.test.titleHi,
              answered: openAttempt._count.answers,
              total: Array.isArray((openAttempt.paper as { questions?: unknown[] })?.questions)
                ? (openAttempt.paper as { questions: unknown[] }).questions.length
                : 0,
            }
          : null,
        enrolledSeries,
        weakSubject: weak
          ? {
              id: weak.id,
              nameEn: weak.nameEn,
              nameHi: weak.nameHi,
              accuracy: weak.accuracy,
              correct: weak.correct,
              attempted: weak.attempted,
            }
          : null,
        mistakesCount: mistakes.length,
      },
      competitions: {
        liveCount,
        upcomingCount,
        upcomingRegistered: upcomingRegs.map((r) => ({
          slug: r.tournament.slug,
          titleEn: r.tournament.titleEn,
          titleHi: r.tournament.titleHi,
          startsAt: r.tournament.startsAt.toISOString(),
          minutesUntilStart: Math.max(0, Math.round((r.tournament.startsAt.getTime() - now.getTime()) / 60_000)),
        })),
        featuredContests: sortedContests.map((t) => {
          const prizeTiers = (t.prizeTiers as unknown as PrizeTier[]) ?? [];
          const top = [...prizeTiers].sort((a, b) => a.fromRank - b.fromRank)[0];
          return {
            slug: t.slug,
            titleEn: t.titleEn,
            titleHi: t.titleHi,
            status: t.status,
            format: t.format,
            entryMode: t.entryMode as 'FREE' | 'PAID',
            entryCoins: t.entryMode === 'FREE' ? 0 : paiseToCoins(t.entryFeePaise, coinValuePaise),
            prizePoolCoins: paiseToCoins(t.prizePoolPaise, coinValuePaise),
            topRewardEn: top?.rewardEn ?? null,
            topRewardHi: top?.rewardHi ?? null,
            startsAt: t.startsAt.toISOString(),
            minutesUntilStart: Math.max(0, Math.round((t.startsAt.getTime() - now.getTime()) / 60_000)),
            questionCount: t.questionCount,
            durationMinutes: t.durationMinutes,
            seatsLeft: Math.max(0, t.maxParticipants - t._count.registrations),
            rulesSummaryEn: clipSummary(t.rulesEn),
            rulesSummaryHi: clipSummary(t.rulesHi),
            registered: registeredSlugs.has(t.slug),
          };
        }),
      },
      duels: {
        enabled: flagsCfg?.duels !== false,
        paidEnabled: Boolean(paidDuelsCfg?.enabled && walletCfg?.enabled && flagsCfg?.duels !== false),
        rating,
        tierName: matchedTier.name,
        tierNameHi: matchedTier.nameHi || matchedTier.name,
        wins: user.duelWins ?? 0,
        streak: user.duelStreak ?? 0,
        cheapestPaidOffer: cheapestDuelOffer ?? null,
      },
      promotions: {
        ads: (activeBanners ?? []).map((b) => ({
          id: b.id,
          placement: b.placement as 'HOME_CAROUSEL' | 'EVENT_AD',
          tagEn: b.tagEn,
          tagHi: b.tagHi,
          titleEn: b.titleEn,
          titleHi: b.titleHi,
          subtitleEn: b.subtitleEn,
          subtitleHi: b.subtitleHi,
          ctaEn: b.ctaEn,
          ctaHi: b.ctaHi,
          linkType: b.linkType,
          linkTarget: b.linkTarget,
        })),
      },
      notifications: {
        unreadCount,
        recentUnread: inbox
          .filter((n) => !n.read)
          .slice(0, 3)
          .map((n) => ({
            id: n.id,
            category: n.category ?? 'ACCOUNT',
            titleEn: n.titleEn,
            titleHi: n.titleHi,
            link: n.link,
            createdAt: n.createdAt,
          })),
      },
      support: {
        ticketsEnabled: supportCfg.ticketsEnabled,
        contactEmail: supportCfg.email,
        hoursEn: supportCfg.hoursEn,
        hoursHi: supportCfg.hoursHi,
        openTicketsCount,
        latestTicket: tickets[0]
          ? {
              id: tickets[0].id,
              subject: tickets[0].subject,
              category: tickets[0].category,
              status: tickets[0].status,
              updatedAt: tickets[0].updatedAt.toISOString(),
            }
          : null,
        faqs,
      },
      wallet: {
        enabled: Boolean(walletCfg?.enabled),
        coinBalanceSummaryVisible: Boolean(walletCfg?.enabled),
        availableCoins,
        earnedCoins,
        purchasedCoins,
        topUpEnabled: Boolean(walletCfg?.enabled && walletCfg?.topUpEnabled),
        redemptionsEnabled: Boolean(walletCfg?.enabled && walletCfg?.redemptionsEnabled),
        upiPayoutsEnabled: Boolean(walletCfg?.enabled && walletCfg?.upiPayoutsEnabled),
        coinValuePaise,
        cheapestPack: cheapestPack ?? null,
      },
      referral: {
        enabled: referralEnabled,
        code: user.referralCode ?? null,
        totalFriends: referralFriendsCount ?? 0,
        totalCoinsEarned: referralCommissionAgg?._sum?.coinsAwarded ?? 0,
        signupBonusCoins: referralCfg?.signupBonusCoins ?? 0,
        referrerSignupBonusCoins: referralCfg?.referrerSignupBonusCoins ?? 0,
        tierAPercent: referralCfg?.tierAPercent ?? 0,
        tierBPercent: referralCfg?.tierBPercent ?? 0,
        tierCPercent: referralCfg?.tierCPercent ?? 0,
        pendingFriends: 0,
        qualifiedFriends: referralFriendsCount ?? 0,
        minWithdrawalForCommissionPaise: minWithdrawalPaise,
        automaticCoinGrantsEnabled: Boolean(walletCfg?.automaticCoinGrantsEnabled),
        shareUrl: user.referralCode ? `/join?code=${encodeURIComponent(user.referralCode)}` : '',
        termsSummaryEn: refTermsEn,
        termsSummaryHi: refTermsHi,
      },
      commerce: {
        paidOrdersCount,
        topupOrdersCount,
        lastOrder: ordersList[0]
          ? {
              id: ordersList[0].id,
              kind: ordersList[0].kind,
              status: ordersList[0].status,
              amountPaise: ordersList[0].amountPaise,
              descriptionEn: ordersList[0].descriptionEn,
              createdAt: new Date(ordersList[0].createdAt).toISOString(),
              updatedAt: new Date(ordersList[0].updatedAt).toISOString(),
            }
          : null,
        pendingOrFailedOrder: pendingOrFailed
          ? {
              id: pendingOrFailed.id,
              kind: pendingOrFailed.kind,
              status: pendingOrFailed.status as 'CREATED' | 'FAILED',
              amountPaise: pendingOrFailed.amountPaise,
              descriptionEn: pendingOrFailed.descriptionEn,
              createdAt: new Date(pendingOrFailed.createdAt).toISOString(),
            }
          : null,
        ownedSeriesIds,
        recommendedSeries,
        packs: packsList,
      },
      dailyRewards: {
        enabled: dailyEnabled,
        streakCount: user.streakDays ?? 0,
        dailyClaimable,
        nextDailyCoins,
        claimableMissionsCount: 0,
      },
      rewardedAds: {
        available: false,
        provider: null,
        dailyRemaining: 0,
        dailyCap: 0,
        cooldownRemainingSeconds: 0,
        rewardCoins: 0,
      },
      promotionAuth: {
        authorized,
        reason: authReason,
        sessionCap,
        dailyCap,
        usedToday,
        minIntervalSeconds,
        cohort,
        experiment: petCfg.experiment,
        campaigns: activeCampaigns,
      },
    };
  }

  async getAnalytics() {
    const since = new Date(Date.now() - 30 * 86400000);
    const [events, tutorials, rawEvents, optOutCount, totalPrefsCount, payCfg, walletCfg, draftCfg, pubCfg] = await Promise.all([
      this.prisma.petEvent.groupBy({
        by: ['event', 'experiment'],
        where: { createdAt: { gte: since } },
        _count: { _all: true },
      }),
      this.prisma.petTutorialHistory.groupBy({
        by: ['tutorialId', 'status'],
        _count: { _all: true },
      }),
      this.prisma.petEvent.findMany?.({
        where: { createdAt: { gte: since } },
        select: { id: true, userId: true, event: true, route: true, tutorialId: true, experiment: true, meta: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
        take: 15_000,
      }) ?? Promise.resolve([]),
      this.prisma.petPreference?.count?.({ where: { promotionsDisabled: true } }) ?? Promise.resolve(0),
      this.prisma.petPreference?.count?.() ?? Promise.resolve(0),
      Promise.resolve(this.config.get('payments.policy')).catch(() => null),
      Promise.resolve(this.config.get('wallet.settings')).catch(() => null),
      Promise.resolve(this.config.get('pet.draft')).catch(() => null),
      Promise.resolve(this.config.get('pet.published')).catch(() => null),
    ]);

    const gatewayFeePct = (payCfg as { gatewayFeePercent?: number } | null)?.gatewayFeePercent ?? 2;
    const coinValuePaise = Math.max(1, (walletCfg as { coinValuePaise?: number } | null)?.coinValuePaise ?? 10);

    const exposedUsers = new Set<string>();
    const expMap = new Map<string, { users: Set<string>; interactions: number; clicks: number; dismissals: number }>();
    const campMap = new Map<string, { impressions: number; clicks: number; dismissals: number; exposedUsers: Map<string, Date> }>();
    const silenceReasonCounts = new Map<string, number>();
    const dayBuckets = new Map<string, { date: string; interactions: number; clicks: number; dismissals: number; shortfalls: number; events: number }>();
    const userFirstPromoAt = new Map<string, { at: Date; experiment: string; campaignId?: string }>();
    let shortfallsDetected = 0;
    let assetFailures = 0;
    const sevenDaysAgoMs = Date.now() - 7 * 86_400_000;

    type RawPetEventRow = {
      id?: string;
      userId: string;
      event: string;
      route?: string;
      tutorialId?: string | null;
      experiment: string;
      meta: Record<string, unknown> | null;
      createdAt: Date;
    };
    const typedRawEvents = rawEvents as RawPetEventRow[];
    for (const row of typedRawEvents) {
      exposedUsers.add(row.userId);
      if (row.event === 'coin_shortfall_detected') shortfallsDetected++;
      if (row.event === 'asset_failure') assetFailures++;
      if (row.event === 'decision_silenced') {
        const reason = typeof row.meta?.reason === 'string' && row.meta.reason ? row.meta.reason : 'unspecified';
        silenceReasonCounts.set(reason, (silenceReasonCounts.get(reason) ?? 0) + 1);
      }

      const createdAtMs = new Date(row.createdAt).getTime();
      if (createdAtMs >= sevenDaysAgoMs) {
        const day = new Date(createdAtMs).toISOString().slice(0, 10);
        const bucket = dayBuckets.get(day) ?? { date: day, interactions: 0, clicks: 0, dismissals: 0, shortfalls: 0, events: 0 };
        bucket.events++;
        if (row.event === 'interaction' || row.event === 'greeting') bucket.interactions++;
        if (['topup_clicked', 'ad_clicked', 'campaign_clicked', 'referral_clicked', 'referral_shared', 'contest_clicked'].includes(row.event)) {
          bucket.clicks++;
        }
        if (['tutorial_dismissed', 'campaign_dismissed'].includes(row.event)) bucket.dismissals++;
        if (row.event === 'coin_shortfall_detected') bucket.shortfalls++;
        dayBuckets.set(day, bucket);
      }

      let exp = expMap.get(row.experiment);
      if (!exp) {
        exp = { users: new Set(), interactions: 0, clicks: 0, dismissals: 0 };
        expMap.set(row.experiment, exp);
      }
      exp.users.add(row.userId);
      if (row.event === 'interaction' || row.event === 'greeting') exp.interactions++;
      if (['topup_clicked', 'ad_clicked', 'campaign_clicked', 'referral_clicked', 'referral_shared', 'contest_clicked'].includes(row.event)) {
        exp.clicks++;
      }
      if (['tutorial_dismissed', 'campaign_dismissed'].includes(row.event)) exp.dismissals++;

      const cid = typeof row.meta?.campaignId === 'string' ? row.meta.campaignId : '';
      if (cid) {
        let camp = campMap.get(cid);
        if (!camp) {
          camp = { impressions: 0, clicks: 0, dismissals: 0, exposedUsers: new Map() };
          campMap.set(cid, camp);
        }
        if (row.event === 'campaign_impression') {
          camp.impressions++;
          if (!camp.exposedUsers.has(row.userId)) camp.exposedUsers.set(row.userId, row.createdAt);
        } else if (row.event === 'campaign_clicked') {
          camp.clicks++;
          if (!camp.exposedUsers.has(row.userId)) camp.exposedUsers.set(row.userId, row.createdAt);
        } else if (row.event === 'campaign_dismissed') {
          camp.dismissals++;
        }
      }

      if (
        ['topup_clicked', 'campaign_clicked', 'campaign_impression', 'ad_clicked', 'coin_shortfall_detected'].includes(row.event) &&
        !userFirstPromoAt.has(row.userId)
      ) {
        userFirstPromoAt.set(row.userId, { at: row.createdAt, experiment: row.experiment, ...(cid ? { campaignId: cid } : {}) });
      }
    }

    const attributedOrders =
      userFirstPromoAt.size > 0 && this.prisma.order?.findMany
        ? await this.prisma.order.findMany({
            where: {
              userId: { in: [...userFirstPromoAt.keys()] },
              status: { in: ['PAID', 'REFUNDED', 'REFUND_PENDING'] },
              createdAt: { gte: since },
            },
            select: { userId: true, status: true, amountPaise: true, createdAt: true },
          })
        : [];

    const expFinancials = new Map<string, { paidOrders: number; grossPaise: number; refundedPaise: number }>();
    const campFinancials = new Map<string, { paidOrders: number; grossPaise: number; refundedPaise: number }>();
    for (const o of attributedOrders) {
      const ref = userFirstPromoAt.get(o.userId);
      if (!ref) continue;
      const diffMs = new Date(o.createdAt).getTime() - new Date(ref.at).getTime();
      if (diffMs < 0 || diffMs > 72 * 3600_000) continue;

      const ef = expFinancials.get(ref.experiment) ?? { paidOrders: 0, grossPaise: 0, refundedPaise: 0 };
      if (o.status === 'PAID') {
        ef.paidOrders++;
        ef.grossPaise += o.amountPaise;
      } else {
        ef.refundedPaise += o.amountPaise;
      }
      expFinancials.set(ref.experiment, ef);

      if (ref.campaignId) {
        const cf = campFinancials.get(ref.campaignId) ?? { paidOrders: 0, grossPaise: 0, refundedPaise: 0 };
        if (o.status === 'PAID') {
          cf.paidOrders++;
          cf.grossPaise += o.amountPaise;
        } else {
          cf.refundedPaise += o.amountPaise;
        }
        campFinancials.set(ref.campaignId, cf);
      }
    }

    const referralCostAgg =
      exposedUsers.size > 0 && this.prisma.referralCommission?.aggregate
        ? await this.prisma.referralCommission.aggregate({
            where: { userId: { in: [...exposedUsers] }, createdAt: { gte: since } },
            _sum: { coinsAwarded: true },
          })
        : { _sum: { coinsAwarded: 0 } };
    const totalCoinCostPaise = (referralCostAgg._sum.coinsAwarded ?? 0) * coinValuePaise;

    let tutStarted = 0;
    let tutDone = 0;
    for (const row of tutorials) {
      if (row.status === 'started') tutStarted += row._count._all;
      if (row.status === 'acknowledged' || row.status === 'completed') tutDone += row._count._all;
    }

    const parsedDraft = draftCfg && typeof draftCfg === 'object' ? (draftCfg as PetConfig) : PET_DEFAULT_CONFIG;
    const parsedPub = pubCfg && typeof pubCfg === 'object' ? (pubCfg as PetConfig) : PET_DEFAULT_CONFIG;
    const recentEvents = typedRawEvents
      .slice(-40)
      .reverse()
      .map((e, idx) => ({
        id: e.id ?? `evt-${idx}`,
        event: e.event,
        route: e.route ?? '/',
        tutorialId: e.tutorialId ?? null,
        experiment: e.experiment,
        meta: e.meta ?? null,
        createdAt: e.createdAt,
      }));

    return {
      since,
      attributionWindowHours: 72,
      events,
      tutorials,
      configStatus: {
        draftEnabled: parsedDraft.enabled ?? true,
        publishedEnabled: parsedPub.enabled ?? true,
        draftPromotionsEnabled: parsedDraft.promotionsEnabled ?? true,
        publishedPromotionsEnabled: parsedPub.promotionsEnabled ?? true,
        campaignsCount: parsedDraft.campaigns?.length ?? 0,
        activeCampaignsCount: (parsedDraft.campaigns ?? []).filter((c) => c.enabled && c.status === 'ACTIVE').length,
        tutorialsCount: parsedDraft.tutorials?.length ?? 0,
      },
      silenceReasons: [...silenceReasonCounts.entries()]
        .map(([reason, count]) => ({ reason, count }))
        .sort((a, b) => b.count - a.count),
      dailyTrend: [...dayBuckets.values()].sort((a, b) => a.date.localeCompare(b.date)),
      recentEvents,
      summary: {
        activeUsersExposed: exposedUsers.size,
        optOutUsers: optOutCount,
        optOutRatePct: totalPrefsCount > 0 ? Math.round((optOutCount / totalPrefsCount) * 1000) / 10 : 0,
        tutorialCompletionRatePct: tutStarted > 0 ? Math.min(100, Math.round((tutDone / tutStarted) * 1000) / 10) : 0,
        shortfallsDetected,
        assetFailures,
        referralCoinCostPaise: totalCoinCostPaise,
      },
      experiments: [...expMap.entries()].map(([experiment, stats]) => {
        const fin = expFinancials.get(experiment) ?? { paidOrders: 0, grossPaise: 0, refundedPaise: 0 };
        const gatewayFeesPaise = Math.round((fin.grossPaise * gatewayFeePct) / 100);
        return {
          experiment,
          usersExposed: stats.users.size,
          interactions: stats.interactions,
          clicks: stats.clicks,
          dismissals: stats.dismissals,
          paidOrdersCount: fin.paidOrders,
          grossRevenuePaise: fin.grossPaise,
          refundedPaise: fin.refundedPaise,
          gatewayFeesPaise,
          netContributionPaise: fin.grossPaise - fin.refundedPaise - gatewayFeesPaise,
        };
      }),
      campaigns: [...campMap.entries()].map(([campaignId, stats]) => {
        const fin = campFinancials.get(campaignId) ?? { paidOrders: 0, grossPaise: 0, refundedPaise: 0 };
        const gatewayFeesPaise = Math.round((fin.grossPaise * gatewayFeePct) / 100);
        return {
          campaignId,
          impressions: stats.impressions,
          clicks: stats.clicks,
          dismissals: stats.dismissals,
          ctrPct: stats.impressions > 0 ? Math.round((stats.clicks / stats.impressions) * 1000) / 10 : 0,
          paidOrdersCount: fin.paidOrders,
          grossRevenuePaise: fin.grossPaise,
          refundedPaise: fin.refundedPaise,
          gatewayFeesPaise,
          netContributionPaise: fin.grossPaise - fin.refundedPaise - gatewayFeesPaise,
        };
      }),
    };
  }

  async simulate(input: {
    userId?: string;
    scenario: 'newcomer' | 'active_free' | 'shortfall_buyer' | 'minor' | 'pending_support' | 'opted_out';
    route: string;
    useDraft: boolean;
    draftConfig?: PetConfig;
  }) {
    const rawCfg = input.draftConfig ?? (await this.config.get(input.useDraft ? 'pet.draft' : 'pet.published'));
    const petCfg =
      rawCfg && typeof rawCfg === 'object' && 'tutorials' in rawCfg
        ? (rawCfg as PetConfig)
        : PET_DEFAULT_CONFIG;

    const scenarioDefaults: Record<
      string,
      {
        accountAgeDays: number;
        testsCompleted: number;
        paidOrdersCount: number;
        availableCoins: number;
        isMinor: boolean;
        openTicketsCount: number;
        optedOut: boolean;
        hasUnfinished: boolean;
        examCount: number;
        totalFriends: number;
      }
    > = {
      newcomer: { accountAgeDays: 0, testsCompleted: 0, paidOrdersCount: 0, availableCoins: 20, isMinor: false, openTicketsCount: 0, optedOut: false, hasUnfinished: false, examCount: 1, totalFriends: 0 },
      active_free: { accountAgeDays: 10, testsCompleted: 4, paidOrdersCount: 0, availableCoins: 50, isMinor: false, openTicketsCount: 0, optedOut: false, hasUnfinished: false, examCount: 1, totalFriends: 0 },
      shortfall_buyer: { accountAgeDays: 14, testsCompleted: 6, paidOrdersCount: 1, availableCoins: 30, isMinor: false, openTicketsCount: 0, optedOut: false, hasUnfinished: false, examCount: 1, totalFriends: 1 },
      minor: { accountAgeDays: 5, testsCompleted: 3, paidOrdersCount: 0, availableCoins: 40, isMinor: true, openTicketsCount: 0, optedOut: false, hasUnfinished: false, examCount: 1, totalFriends: 0 },
      pending_support: { accountAgeDays: 8, testsCompleted: 2, paidOrdersCount: 1, availableCoins: 100, isMinor: false, openTicketsCount: 1, optedOut: false, hasUnfinished: false, examCount: 1, totalFriends: 0 },
      opted_out: { accountAgeDays: 20, testsCompleted: 7, paidOrdersCount: 1, availableCoins: 120, isMinor: false, openTicketsCount: 0, optedOut: true, hasUnfinished: false, examCount: 1, totalFriends: 2 },
    };

    const evalState = { ...(scenarioDefaults[input.scenario] ?? scenarioDefaults.active_free) };
    const decisionTrace: string[] = [
      `source=${input.draftConfig ? 'unsaved_studio_draft' : input.useDraft ? 'saved_pet.draft' : 'pet.published'}`,
      `route=${input.route}`,
      `petEnabled=${petCfg.enabled} promotionsEnabled=${petCfg.promotionsEnabled}`,
    ];
    let segments = deriveServerSegments({
      accountAgeDays: evalState.accountAgeDays,
      testsCompleted: evalState.testsCompleted,
      paidOrdersCount: evalState.paidOrdersCount,
      hasUnfinished: evalState.hasUnfinished,
      examCount: evalState.examCount,
      totalFriends: evalState.totalFriends,
      openTicketsCount: evalState.openTicketsCount,
      daysSinceLastActivity: 0,
      streakDays: evalState.testsCompleted > 0 ? 2 : 0,
      level: Math.max(1, evalState.testsCompleted),
      upcomingRegisteredCount: 0,
      optedOut: evalState.optedOut,
      recommendedSeriesCount: evalState.paidOrdersCount === 0 ? 1 : 0,
    });

    if (input.userId) {
      const ctx = await this.getContext(input.userId);
      evalState.accountAgeDays = ctx.user.accountAgeDays ?? evalState.accountAgeDays;
      evalState.testsCompleted = ctx.learning.testsCompleted;
      evalState.paidOrdersCount = ctx.commerce?.paidOrdersCount ?? 0;
      evalState.availableCoins = ctx.wallet.availableCoins;
      evalState.isMinor = Boolean(ctx.user.isMinor);
      evalState.openTicketsCount = ctx.support.openTicketsCount;
      evalState.optedOut = ctx.promotionAuth?.reason === 'user_opt_out';
      evalState.hasUnfinished = Boolean(ctx.learning.unfinishedAttempt);
      evalState.examCount = ctx.user.examNames.length;
      evalState.totalFriends = ctx.referral.totalFriends;

      segments = deriveServerSegments({
        accountAgeDays: evalState.accountAgeDays,
        testsCompleted: evalState.testsCompleted,
        paidOrdersCount: evalState.paidOrdersCount,
        hasUnfinished: evalState.hasUnfinished,
        examCount: evalState.examCount,
        totalFriends: evalState.totalFriends,
        openTicketsCount: evalState.openTicketsCount,
        daysSinceLastActivity: ctx.learning.daysSinceLastActivity,
        streakDays: ctx.user.streakDays,
        level: ctx.user.level,
        upcomingRegisteredCount: ctx.competitions.upcomingRegistered.length,
        optedOut: evalState.optedOut,
        recommendedSeriesCount: ctx.commerce?.recommendedSeries?.length ?? 0,
      });
      decisionTrace.push(`loadedRealUser=${input.userId} balance=${evalState.availableCoins} minor=${evalState.isMinor} optedOut=${evalState.optedOut} openTickets=${evalState.openTicketsCount}`);
    } else {
      decisionTrace.push(`scenario=${input.scenario} balance=${evalState.availableCoins} minor=${evalState.isMinor} optedOut=${evalState.optedOut} openTickets=${evalState.openTicketsCount}`);
    }

    const matched: { id: string; name: string; priority: number }[] = [];
    const suppressed: { id: string; name: string; reason: string }[] = [];
    const now = Date.now();
    for (const c of petCfg.campaigns ?? []) {
      if (!petCfg.enabled) {
        suppressed.push({ id: c.id, name: c.name, reason: 'pet_disabled' });
      } else if (!c.enabled || c.status !== 'ACTIVE') {
        suppressed.push({ id: c.id, name: c.name, reason: `status_${c.status.toLowerCase()}` });
      } else if (!petCfg.promotionsEnabled) {
        suppressed.push({ id: c.id, name: c.name, reason: 'promotion_kill_switch' });
      } else if (evalState.optedOut) {
        suppressed.push({ id: c.id, name: c.name, reason: 'user_opt_out' });
      } else if (evalState.openTicketsCount > 0) {
        suppressed.push({ id: c.id, name: c.name, reason: 'support_pending' });
      } else if (evalState.testsCompleted === 0) {
        suppressed.push({ id: c.id, name: c.name, reason: 'beginner_journey' });
      } else if (evalState.isMinor && c.actionId === 'SHOW_TOPUP_OPTIONS') {
        suppressed.push({ id: c.id, name: c.name, reason: 'minor_restricted' });
      } else if (c.minBalanceCoins !== null && evalState.availableCoins < c.minBalanceCoins) {
        suppressed.push({ id: c.id, name: c.name, reason: 'below_min_balance' });
      } else if (c.maxBalanceCoins !== null && evalState.availableCoins > c.maxBalanceCoins) {
        suppressed.push({ id: c.id, name: c.name, reason: 'above_max_balance' });
      } else if (c.startsAt && new Date(c.startsAt).getTime() > now) {
        suppressed.push({ id: c.id, name: c.name, reason: 'not_started' });
      } else if (c.endsAt && new Date(c.endsAt).getTime() <= now) {
        suppressed.push({ id: c.id, name: c.name, reason: 'expired' });
      } else if (c.targetSegments.length > 0 && !c.targetSegments.some((seg) => segments.includes(seg))) {
        suppressed.push({ id: c.id, name: c.name, reason: 'segment_mismatch' });
      } else if (c.routes.length > 0 && !c.routes.some((r) => r === '*' || petRouteMatches(r, input.route))) {
        suppressed.push({ id: c.id, name: c.name, reason: 'route_mismatch' });
      } else {
        matched.push({ id: c.id, name: c.name, priority: c.priority });
      }
    }

    const matchingTutorials = petCfg.enabled
      ? petCfg.tutorials
          .filter((t) => t.enabled && petRouteMatches(t.route, input.route))
          .map((t) => ({ id: t.id, trigger: t.trigger, completion: t.completion, anchor: t.anchor }))
      : [];

    const finalDecision: 'ACT' | 'SILENCE' = petCfg.enabled && matched.length > 0 ? 'ACT' : 'SILENCE';
    decisionTrace.push(`segments=[${segments.join(', ')}]`);
    decisionTrace.push(`matched=${matched.length} suppressed=${suppressed.length} tutorials=${matchingTutorials.length} -> ${finalDecision}`);

    return {
      route: input.route,
      scenario: input.scenario,
      promotionsEnabled: petCfg.promotionsEnabled,
      segments,
      matchedCampaigns: matched.sort((a, b) => b.priority - a.priority),
      suppressedCampaigns: suppressed,
      matchingTutorials,
      finalDecision,
      decisionTrace,
    };
  }
}
