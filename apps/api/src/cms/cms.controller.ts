import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  type OnModuleInit,
  Optional,
  Param,
  Post,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma, type Banner, type BannerPlacement, type User } from '@prisma/client';
import {
  bannerSchema,
  computeLevelProgress,
  CONFIG_REGISTRY,
  HomeSectionKey,
  homeSectionUpdateSchema,
  Permission,
  resolveCompetitiveTier,
  type BannerInput,
  type ContinueItemDto,
  type DuelCategorySummaryDto,
  type HomeDto,
  type SeriesCardDto,
  type TournamentCardDto,
} from '@testwise/shared';
import type { z } from 'zod';
import { AppConfigService } from '../app-config/app-config.service';
import { AdminActor, AdminAuthGuard, CurrentUser, RequirePermission, UserAuthGuard } from '../common/auth.guards';
import { AuditService, type AuditActor } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import { StorageService } from '../common/storage.service';
import { ZodPipe } from '../common/zod.pipe';
import { PaidDuelsService } from '../duels/paid-duels.service';
import { StakeDuelCategoriesService } from '../duels/stake-duel-categories.service';
import { countAnsweredToday, MissionsService } from '../engagement/engagement.services';
import { NotificationsService } from '../notifications/notifications.service';
import { ResultsService } from '../results/results.service';
import { StoreService } from '../store/store.service';
import { TournamentsService } from '../tournaments/tournaments.service';
import {
  buildBannerWriteData,
  buildHomeSectionWriteData,
  createHomeSharedCache,
  DEFAULT_HOME_SECTIONS,
  EXAM_PUBLIC_SELECT,
  invalidateHomeCache,
  mapPublicTestSeriesRow,
  singleHomeSectionPatchSchema,
  singleHomeSectionSchema,
  toBannerDto,
  toHomeSectionDto,
  type HomeSectionItemInput,
} from './cms.service';

const HOME_CONFIG_INVALIDATE_KEYS = new Set([
  'crm.copy',
  'notebook.config',
  'features.flags',
  'gamification.xp',
  'gamification.progression',
  'gamification.coins',
  'duels.settings',
]);

const VALID_HOME_SECTION_KEYS = new Set<string>(Object.values(HomeSectionKey));

@Controller('v1/home')
@UseGuards(UserAuthGuard)
export class HomeController implements OnModuleInit {
  /** Content every student sees the same way (invalidated live via Redis pub/sub): removes ~10 queries from each Home load. */
  private readonly shared = createHomeSharedCache(30_000, 200);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tournaments: TournamentsService,
    private readonly config: AppConfigService,
    private readonly missions: MissionsService,
    private readonly notifications: NotificationsService,
    private readonly results: ResultsService,
    @Optional() private readonly paidDuels?: PaidDuelsService,
    @Optional() private readonly stakeCategories?: StakeDuelCategoriesService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly store?: StoreService,
  ) {}

  async onModuleInit() {
    if (typeof this.redis?.subscribe === 'function') {
      await this.redis.subscribe('home:invalidated', () => {
        this.shared.clear();
      });
      await this.redis.subscribe('config:changed', (payload) => {
        const key = (payload as { key?: string } | null)?.key;
        if (!key || HOME_CONFIG_INVALIDATE_KEYS.has(key)) {
          this.shared.clear();
        }
      });
    }
  }

  /** In-progress tests first, then enrolled series with completion progress. */
  private async continueLearning(userId: string): Promise<ContinueItemDto[]> {
    const now = new Date();
    const canRaw = typeof this.prisma.$queryRaw === 'function';
    const [open, enrollments] = await Promise.all([
      this.prisma.attempt.findMany({
        where: { userId, status: 'IN_PROGRESS', deadlineAt: { gt: now } },
        omit: canRaw ? { paper: true } : undefined,
        include: {
          test: { select: { titleEn: true, titleHi: true } },
          tournament: { select: { titleEn: true, titleHi: true, bannerColor: true } },
          _count: { select: { answers: true } },
        },
        orderBy: { startedAt: 'desc' },
        take: 3,
      }),
      this.prisma.enrollment.findMany({
        where: { userId, revokedAt: null, expiresAt: { gt: now }, series: { status: 'PUBLISHED' } },
        include: { series: { include: { tests: { where: { test: { status: 'PUBLISHED' } }, select: { testId: true } } } } },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
    ]);
    // Read only question count via SQL jsonb_array_length instead of transferring full frozen papers.
    const allTestIds = [...new Set(enrollments.flatMap((e) => e.series.tests.map((t) => t.testId)))];
    const [paperLengths, doneIdsArr] = await Promise.all([
      canRaw && open.length
        ? this.prisma
            .$queryRaw<Array<{ id: string; qCount: number }>>`
              SELECT id, jsonb_array_length(COALESCE(paper->'questions', '[]'::jsonb))::int AS "qCount"
              FROM "Attempt"
              WHERE id = ANY(${open.map((a) => a.id)}::text[])
            `
            .catch(() => [])
        : Promise.resolve([]),
      allTestIds.length
        ? this.prisma.attempt.groupBy({ by: ['testId'], where: { userId, testId: { in: allTestIds }, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } } })
        : Promise.resolve([]),
    ]);
    const lengthById = new Map(paperLengths.map((p) => [p.id, Number(p.qCount) || 0]));
    const items: ContinueItemDto[] = open.map((a) => ({
      kind: 'ATTEMPT',
      id: a.id,
      titleEn: a.tournament?.titleEn ?? a.test.titleEn,
      titleHi: a.tournament?.titleHi ?? a.test.titleHi,
      color: a.tournament?.bannerColor ?? '#3B82F6',
      progress: a._count.answers,
      total: canRaw ? (lengthById.get(a.id) ?? 0) : ((a as { paper?: { questions?: unknown[] } }).paper?.questions?.length ?? 0),
      attemptId: a.id,
      seriesSlug: null,
    }));
    const doneIds = new Set(doneIdsArr.map((d) => d.testId));
    for (const e of enrollments) {
      const testIds = e.series.tests.map((t) => t.testId);
      items.push({
        kind: 'SERIES',
        id: e.series.id,
        titleEn: e.series.titleEn,
        titleHi: e.series.titleHi,
        color: e.series.color,
        progress: testIds.filter((id) => doneIds.has(id)).length,
        total: testIds.length,
        attemptId: null,
        seriesSlug: e.series.slug,
      });
    }
    return items;
  }

  private async eventAds(banners: Banner[], tournamentsEnabled: boolean) {
    const events = banners.filter((banner) => banner.placement === 'EVENT_AD');
    const slugs = [...new Set(events.flatMap((banner) => (banner.linkType === 'TOURNAMENT' && banner.linkTarget ? [banner.linkTarget] : [])))].sort();
    const tournaments =
      tournamentsEnabled && slugs.length
        ? await this.shared.get(`event-ad-tournaments:${JSON.stringify(slugs)}`, () =>
            this.prisma.tournament.findMany({
              where: { slug: { in: slugs }, status: { in: ['SCHEDULED', 'REG_OPEN', 'REG_CLOSED', 'LIVE'] } },
              select: { slug: true, endsAt: true },
            }),
          )
        : [];
    const endBySlug = new Map(tournaments.map((tournament) => [tournament.slug, tournament.endsAt.getTime()]));
    const now = Date.now();
    return events.flatMap((banner) => {
      if (!banner.startsAt || !banner.endsAt || banner.startsAt.getTime() > now) return [];
      const end = banner.linkType === 'TOURNAMENT' ? endBySlug.get(banner.linkTarget ?? '') : banner.endsAt.getTime();
      if (end === undefined) return [];
      const activeForMs = Math.min(end, banner.endsAt.getTime()) - now;
      return activeForMs > 0 ? [{ ...toBannerDto(banner), activeForMs, placement: 'EVENT_AD' as const }] : [];
    });
  }

  private async loadPublicFeaturedSeries(): Promise<SeriesCardDto[]> {
    if (!this.prisma.testSeries?.findMany) return [];
    const [rows, reviews] = await Promise.all([
      this.prisma.testSeries
        .findMany({
          where: { status: 'PUBLISHED' },
          orderBy: [{ featured: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'desc' }],
          take: 24,
          include: {
            exam: { select: EXAM_PUBLIC_SELECT },
            tests: {
              where: { test: { status: 'PUBLISHED' } },
              select: { freePreview: true },
            },
            _count: { select: { enrollments: true } },
          },
        })
        .catch(() => []),
      this.prisma.seriesReview
        ?.groupBy?.({
          by: ['seriesId'],
          _avg: { rating: true },
          _count: { rating: true },
        })
        .catch(() => []) ?? Promise.resolve([]),
    ]);

    const ratingMap = new Map(
      reviews.map((r) => [
        r.seriesId,
        { avg: Math.round(((r._avg.rating ?? 0) + Number.EPSILON) * 10) / 10, count: r._count.rating },
      ]),
    );
    return rows.map((row) =>
      mapPublicTestSeriesRow(row, {
        enrolled: false,
        bookmarked: false,
        rating: ratingMap.get(row.id) ?? null,
      }),
    );
  }

  private async overlayTournamentsForUser(base: TournamentCardDto[], userId: string): Promise<TournamentCardDto[]> {
    if (!base.length || !this.prisma.registration?.findMany) return base;
    const tIds = base.map((t) => t.id);
    const [regs, attempts] = await Promise.all([
      this.prisma.registration
        .findMany({
          where: { userId, tournamentId: { in: tIds }, status: 'CONFIRMED' },
          select: { tournamentId: true, roomId: true, slotNumber: true, side: true },
        })
        .catch(() => []),
      this.prisma.attempt
        ?.findMany?.({
          where: { userId, tournamentId: { in: tIds } },
          orderBy: { startedAt: 'desc' },
          select: { id: true, tournamentId: true, status: true },
        })
        .catch(() => []) ?? Promise.resolve([]),
    ]);
    const regByT = new Map(regs.map((r) => [r.tournamentId, r]));
    const attByT = new Map<string, { id: string; status: string }>();
    for (const a of attempts) {
      if (a.tournamentId && !attByT.has(a.tournamentId)) {
        attByT.set(a.tournamentId, { id: a.id, status: a.status });
      }
    }
    return base.map((t) => {
      const reg = regByT.get(t.id);
      const att = attByT.get(t.id);
      return {
        ...t,
        isRegistered: Boolean(reg),
        myAttemptStatus: att?.status ?? null,
        myAttemptId: att?.id ?? null,
        myRoomId: reg?.roomId ?? null,
        mySlotNumber: reg?.slotNumber ?? null,
        mySide: (reg?.side as 'A' | 'B' | null) ?? null,
      };
    });
  }

  private async overlaySeriesForUser(
    publicSeries: SeriesCardDto[],
    userId: string,
    preferredExamIds: Set<string>,
  ): Promise<SeriesCardDto[]> {
    if (!publicSeries.length) return [];
    const ids = publicSeries.map((s) => s.id);
    const now = new Date();
    const [enrollments, bookmarks] = await Promise.all([
      this.prisma.enrollment
        ?.findMany?.({
          where: { userId, seriesId: { in: ids }, revokedAt: null, expiresAt: { gt: now } },
          select: { seriesId: true },
        })
        .catch(() => []) ?? Promise.resolve([]),
      this.prisma.seriesBookmark
        ?.findMany?.({
          where: { userId, seriesId: { in: ids } },
          select: { seriesId: true },
        })
        .catch(() => []) ?? Promise.resolve([]),
    ]);
    const enrolledSet = new Set(enrollments.map((e) => e.seriesId));
    const bookmarkedSet = new Set(bookmarks.map((b) => b.seriesId));
    const enriched = publicSeries.map((s) => ({
      ...s,
      enrolled: enrolledSet.has(s.id),
      bookmarked: bookmarkedSet.has(s.id),
    }));
    const sorted = preferredExamIds.size
      ? [
          ...enriched.filter((s) => s.exam && preferredExamIds.has(s.exam.id)),
          ...enriched.filter((s) => !s.exam || !preferredExamIds.has(s.exam.id)),
        ]
      : enriched;
    return sorted.slice(0, 8);
  }

  private async loadMistakesSummary(userId: string, notebookEnabled: boolean) {
    if (!notebookEnabled || !this.prisma.notebookEntry?.count) {
      return { totalEntries: 0, unresolvedCount: 0, lastChapterKey: null };
    }
    const canRaw = typeof this.prisma.$queryRaw === 'function';
    const [counts, state] = await Promise.all([
      canRaw
        ? this.prisma
            .$queryRaw<Array<{ total: number; unresolved: number }>>`
              SELECT COUNT(*)::int AS total,
                     COUNT(*) FILTER (WHERE status IN ('UNRESOLVED', 'NEEDS_REVIEW'))::int AS unresolved
              FROM "NotebookEntry"
              WHERE "userId" = ${userId} AND "dismissedAt" IS NULL
            `
            .then((rows) => rows[0] ?? { total: 0, unresolved: 0 })
            .catch(() => ({ total: 0, unresolved: 0 }))
        : Promise.all([
            this.prisma.notebookEntry.count({ where: { userId, dismissedAt: null } }).catch(() => 0),
            this.prisma.notebookEntry
              .count({ where: { userId, dismissedAt: null, status: { in: ['UNRESOLVED', 'NEEDS_REVIEW'] } } })
              .catch(() => 0),
          ]).then(([total, unresolved]) => ({ total, unresolved })),
      this.prisma.notebookUserState
        ?.findUnique?.({ where: { userId }, select: { lastChapterKey: true } })
        .catch(() => null) ?? Promise.resolve(null),
    ]);
    return {
      totalEntries: Number(counts.total) || 0,
      unresolvedCount: Number(counts.unresolved) || 0,
      lastChapterKey: state?.lastChapterKey ?? null,
    };
  }

  /** Everything the Home screen renders, in the order and with the sections admin configured. */
  @Get()
  async home(@CurrentUser() user: User): Promise<HomeDto> {
    const now = new Date();
    const [banners, sections, exams, userExams, flags, notebookCfg, rawProg, rawCoins, rawDuels, rawFormats] = await Promise.all([
      this.shared.get('banners', () =>
        this.prisma.banner.findMany({
          where: {
            active: true,
            AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
          },
          orderBy: { sortOrder: 'asc' },
        }),
      ),
      this.shared.get('sections', () => this.prisma.homeSection.findMany({ where: { enabled: true }, orderBy: { sortOrder: 'asc' } })),
      // Every exam is open to every student; onboarding answers never hide content.
      this.shared.get('exams:ALL', async () =>
        (await this.prisma.exam.findMany({
          where: { active: true },
          orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
          select: { ...EXAM_PUBLIC_SELECT, hubConfig: true },
        })).flatMap(({ hubConfig, ...exam }) =>
          hubConfig && typeof hubConfig === 'object' && 'published' in hubConfig && hubConfig.published === false ? [] : [exam],
        ),
      ),
      this.prisma.userExam.findMany({ where: { userId: user.id }, select: { examId: true } }),
      this.config.get('features.flags'),
      this.config.get('notebook.config').catch(() => null),
      Promise.resolve(this.config.get?.('gamification.progression')).catch(() => null),
      Promise.resolve(this.config.get?.('gamification.coins')).catch(() => null),
      Promise.resolve(this.config.get?.('duels.settings')).catch(() => null),
      Promise.resolve(this.config.get?.('compete.formats')).catch(() => null),
    ]);

    const notebookEnabled = notebookCfg?.enabled !== false;
    const progDefault = CONFIG_REGISTRY['gamification.progression'].default;
    const progCfg = {
      ...progDefault,
      ...(rawProg ?? {}),
      dailyGoalSources: {
        ...progDefault.dailyGoalSources,
        ...(rawProg?.dailyGoalSources ?? {}),
      },
      levelTitles: rawProg?.levelTitles?.length ? rawProg.levelTitles : progDefault.levelTitles,
    };
    const coinsCfg = { ...CONFIG_REGISTRY['gamification.coins'].default, ...(rawCoins ?? {}) };
    const duelsDefault = CONFIG_REGISTRY['duels.settings'].default;
    const duelsCfg = {
      ...duelsDefault,
      ...(rawDuels ?? {}),
      tiers: rawDuels?.tiers?.length ? rawDuels.tiers : duelsDefault.tiers,
    };
    const formatsCfg = { ...CONFIG_REGISTRY['compete.formats'].default, ...(rawFormats ?? {}) };

    const [
      live,
      upcoming,
      leaderboard,
      continueLearning,
      missions,
      unreadNotifications,
      rawStakeDuels,
      bookingsRes,
      categoriesRes,
      publicFeaturedSeries,
      mistakesSummary,
      answeredToday,
      testsCompleted,
      eventAds,
      activeSeason,
    ] = await Promise.all([
      flags.tournaments ? this.shared.get('t:live', () => this.tournaments.listPublic({ group: 'live', take: 10 })) : [],
      flags.tournaments ? this.shared.get('t:upcoming', () => this.tournaments.listPublic({ group: 'upcoming', take: 20 })) : [],
      flags.leaderboards
        ? this.config.get('gamification.xp').then(async (xp) => {
            // Same top-N for everyone; only `isMe` differs, so cache it with no user and mark the caller afterwards.
            const board = await this.shared.get(`lb:${xp.homeLeaderboardSize}`, () => this.results.globalLeaderboard('', xp.homeLeaderboardSize));
            return board.map((r) => ({ ...r, isMe: r.userId === user.id }));
          })
        : [],
      this.continueLearning(user.id),
      this.missions.forUser(user.id),
      this.notifications.unreadCount(user.id, user.createdAt),
      flags.duels && this.paidDuels ? this.paidDuels.offers(user.id).catch(() => []) : Promise.resolve([]),
      flags.duels && this.stakeCategories ? this.stakeCategories.myBookings(user.id).catch(() => null) : Promise.resolve(null),
      flags.duels && this.stakeCategories?.listCategories ? this.stakeCategories.listCategories(user.id).catch(() => null) : Promise.resolve(null),
      flags.store ? this.shared.get('featured-series:ALL', () => this.loadPublicFeaturedSeries()) : Promise.resolve([] as SeriesCardDto[]),
      this.loadMistakesSummary(user.id, notebookEnabled),
      countAnsweredToday(this.prisma, user.id, progCfg.dailyGoalSources, now),
      this.prisma.attempt.count({ where: { userId: user.id, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } } }),
      this.eventAds(banners, flags.tournaments),
      typeof this.prisma.competeSeason?.findFirst === 'function'
        ? this.shared.get('active-season', () =>
            this.prisma.competeSeason
              .findFirst({ where: { active: true, endsAt: { gt: now } }, orderBy: { startsAt: 'desc' }, select: { nameEn: true } })
              .catch(() => null),
          )
        : Promise.resolve(null),
    ]);

    const stakeDuels = [...rawStakeDuels]
      .filter((o) => o.openRooms > 0 || o.waitingRooms > 0 || o.myRoom !== null)
      .sort((a, b) => {
        if (Boolean(a.myRoom) !== Boolean(b.myRoom)) return a.myRoom ? -1 : 1;
        const at = a.nextStartsAt ? Date.parse(a.nextStartsAt) : Number.MAX_SAFE_INTEGER;
        const bt = b.nextStartsAt ? Date.parse(b.nextStartsAt) : Number.MAX_SAFE_INTEGER;
        return at - bt;
      })
      .slice(0, 6);

    const userExamIds = userExams.map((e) => e.examId);
    const mine = new Set(userExamIds);

    const rawCategories: DuelCategorySummaryDto[] = categoriesRes?.categories ?? [];
    const stakeCategories = mine.size
      ? [
          ...rawCategories.filter((c) => !c.examId || mine.has(c.examId)),
          ...rawCategories.filter((c) => c.examId && !mine.has(c.examId)),
        ].slice(0, 8)
      : rawCategories.slice(0, 8);

    const hidden = new Set<HomeSectionKey>([
      ...(!flags.tournaments ? (['LIVE_TOURNAMENTS'] as const) : []),
      ...(!flags.duels ? (['STAKE_DUELS'] as const) : []),
      ...(!flags.store ? (['TEST_SERIES_SPOTLIGHT'] as const) : []),
      ...(!flags.dailyMissions ? (['DAILY_MISSIONS'] as const) : []),
      ...(!flags.leaderboards ? (['LEADERBOARD'] as const) : []),
      ...(!notebookEnabled ? (['MISTAKES_REMINDER'] as const) : []),
    ]);

    // Overlay user registration/enrollment state in parallel with reading fresh XP after missions complete.
    const [overlaidTournaments, featuredSeries, freshUser] = await Promise.all([
      this.overlayTournamentsForUser([...live, ...upcoming], user.id),
      this.overlaySeriesForUser(publicFeaturedSeries, user.id, mine),
      this.prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { xp: true, duelRating: true, duelWins: true, duelLosses: true, duelDraws: true },
      }),
    ]);

    const tournaments = mine.size
      ? [
          ...overlaidTournaments.filter((t) => !t.exam || mine.has(t.exam.id)),
          ...overlaidTournaments.filter((t) => t.exam && !mine.has(t.exam.id)),
        ]
      : overlaidTournaments;

    const finalXp = freshUser.xp ?? user.xp ?? 0;
    const duelRating = freshUser.duelRating ?? user.duelRating ?? duelsCfg.startingRating;
    const duelWins = freshUser.duelWins ?? user.duelWins ?? 0;
    const duelLosses = freshUser.duelLosses ?? user.duelLosses ?? 0;
    const duelDraws = freshUser.duelDraws ?? user.duelDraws ?? 0;
    const matchesPlayed = duelWins + duelLosses + duelDraws;
    const overallRank =
      matchesPlayed > 0 && typeof this.prisma.user?.count === 'function'
        ? await this.prisma.user
            .count({
              where: {
                deletedAt: null,
                status: 'ACTIVE',
                AND: [
                  { OR: [{ duelWins: { gt: 0 } }, { duelLosses: { gt: 0 } }, { duelDraws: { gt: 0 } }] },
                  { OR: [{ duelRating: { gt: duelRating } }, { duelRating, duelWins: { gt: duelWins } }] },
                ],
              },
            })
            .then((c) => c + 1)
            .catch(() => null)
        : null;

    const resolvedTier = resolveCompetitiveTier(duelRating, duelsCfg.tiers, {
      divisionsEnabled: progCfg.divisionsEnabled,
      divisionsPerTier: progCfg.divisionsPerTier,
      rank: overallRank,
      grandmasterTopN: progCfg.grandmasterTopN,
      heroicMinRating: progCfg.heroicMinRating,
    });

    return {
      learning: { answeredToday, testsCompleted, dailyGoalQuestions: user.dailyGoalQuestions ?? 25 },
      progression: {
        level: computeLevelProgress(finalXp, coinsCfg.xpPerLevel, progCfg.levelTitles),
        rankSummary: {
          rating: duelRating,
          displayLabel: resolvedTier.displayLabel,
          displayLabelHi: resolvedTier.displayLabelHi,
          majorName: resolvedTier.majorName,
          division: resolvedTier.division,
          tierColor: resolvedTier.color,
          progressPct: resolvedTier.progressPct,
          pointsToNext: resolvedTier.pointsToNext,
          nextLabel: resolvedTier.nextLabel,
          overallRank,
          isProvisional: matchesPlayed < (formatsCfg.provisionalMatchThreshold ?? 5),
          seasonTitleEn: activeSeason?.nameEn ?? null,
          matchesPlayed,
        },
      },
      banners: banners.filter((banner) => banner.placement === 'HOME_CAROUSEL' && (banner.linkType !== 'EXAM' || exams.some((exam) => exam.slug === banner.linkTarget))).map(toBannerDto),
      heroCarousel: banners.filter((banner) => banner.placement === 'HERO_CAROUSEL' && (banner.linkType !== 'EXAM' || exams.some((exam) => exam.slug === banner.linkTarget))).map(toBannerDto),
      eventAds,
      sections: sections.filter((s) => !hidden.has(s.key as HomeSectionKey)).map(toHomeSectionDto),
      stakeDuels,
      stakeCategories,
      myStakeBookings: bookingsRes?.active ?? [],
      featuredSeries,
      mistakesSummary,
      serverNow: bookingsRes?.serverNow ?? new Date().toISOString(),
      tournaments: tournaments.slice(0, 10),
      exams,
      userExamIds,
      leaderboard,
      continueLearning,
      missions,
      unreadNotifications,
      xp: finalXp,
    };
  }
}

@Controller('v1/admin/cms')
@UseGuards(AdminAuthGuard)
export class AdminCmsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  private async assertExamExists(examId?: string | null) {
    if (!examId) return;
    if (!this.prisma.exam?.findUnique) return;
    const exam = await this.prisma.exam.findUnique({ where: { id: examId }, select: { id: true } });
    if (!exam) throw new BadRequestException('Selected exam does not exist');
  }

  /** Promo image for a carousel slide (shown full-bleed in the app and on the web). */
  @Post('banners/image')
  @RequirePermission(Permission.CMS_WRITE)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async bannerImage(@UploadedFile() file?: { originalname: string; buffer: Buffer }) {
    if (!file) throw new BadRequestException('Attach an image as "file"');
    return { url: await this.storage.saveImage(file.originalname, file.buffer, 'banners') };
  }

  /** Promo video for a carousel slide (shown in HeroCarousel on web/mobile). */
  @Post('banners/video')
  @RequirePermission(Permission.CMS_WRITE)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 50 * 1024 * 1024 } }))
  async bannerVideo(@UploadedFile() file?: { originalname: string; buffer: Buffer }) {
    if (!file) throw new BadRequestException('Attach a video as "file"');
    return { url: await this.storage.saveVideo(file.originalname, file.buffer, 'banners/videos') };
  }

  @Get('banners')
  @RequirePermission(Permission.TOURNAMENT_READ)
  banners(@Query('placement') placement?: string, @Query('examId') examId?: string) {
    const validPlacements = new Set(['HOME_CAROUSEL', 'EVENT_AD', 'HERO_CAROUSEL', 'STORE_CAROUSEL', 'EXAM_HUB']);
    return this.prisma.banner.findMany({
      where: {
        ...(placement && validPlacements.has(placement) ? { placement: placement as BannerPlacement } : {}),
        ...(examId ? { examId } : {}),
      },
      orderBy: { sortOrder: 'asc' },
      include: { exam: { select: { id: true, slug: true, nameEn: true } } },
    });
  }

  @Post('banners')
  @RequirePermission(Permission.CMS_WRITE)
  async createBanner(@Body(new ZodPipe(bannerSchema)) body: BannerInput, @AdminActor() actor: AuditActor) {
    await this.assertExamExists(body.examId);
    const b = await this.prisma.banner.create({ data: buildBannerWriteData(body) });
    invalidateHomeCache(this.redis);
    await this.audit.log(actor, { action: 'banner.create', entityType: 'Banner', entityId: b.id, after: b });
    return b;
  }

  @Put('banners/:id')
  @RequirePermission(Permission.CMS_WRITE)
  async updateBanner(@Param('id') id: string, @Body(new ZodPipe(bannerSchema)) body: BannerInput, @AdminActor() actor: AuditActor) {
    const before = await this.prisma.banner.findUnique({ where: { id } });
    if (!before) throw new NotFoundException();
    await this.assertExamExists(body.examId);
    const b = await this.prisma.banner.update({ where: { id }, data: buildBannerWriteData(body, before) });
    invalidateHomeCache(this.redis);
    await this.audit.log(actor, { action: 'banner.update', entityType: 'Banner', entityId: id, before, after: b });
    return b;
  }

  @Delete('banners/:id')
  @RequirePermission(Permission.CMS_WRITE)
  async deleteBanner(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    const before = await this.prisma.banner.findUnique({ where: { id } });
    if (!before) throw new NotFoundException();
    await this.prisma.banner.delete({ where: { id } });
    invalidateHomeCache(this.redis);
    await this.audit.log(actor, { action: 'banner.delete', entityType: 'Banner', entityId: id, before });
    return { ok: true };
  }

  @Get('sections')
  @RequirePermission(Permission.TOURNAMENT_READ)
  async sections() {
    const existing = await this.prisma.homeSection.findMany({ orderBy: { sortOrder: 'asc' } });
    if (existing.length > 0 || typeof this.prisma.homeSection.upsert !== 'function') {
      return existing;
    }
    await Promise.all(
      DEFAULT_HOME_SECTIONS.map((s) =>
        this.prisma.homeSection.upsert({
          where: { key: s.key },
          create: buildHomeSectionWriteData(s),
          update: {},
        }),
      ),
    );
    return this.prisma.homeSection.findMany({ orderBy: { sortOrder: 'asc' } });
  }

  @Post('sections')
  @RequirePermission(Permission.CMS_WRITE)
  async createSection(@Body(new ZodPipe(singleHomeSectionSchema)) body: HomeSectionItemInput, @AdminActor() actor: AuditActor) {
    const data = buildHomeSectionWriteData(body);
    const saved = await this.prisma.homeSection.upsert({
      where: { key: body.key },
      create: data,
      update: data,
    });
    invalidateHomeCache(this.redis);
    await this.audit.log(actor, { action: 'home_section.upsert', entityType: 'HomeSection', entityId: saved.key, after: saved });
    return saved;
  }

  @Put('sections')
  @RequirePermission(Permission.CMS_WRITE)
  async updateSections(@Body(new ZodPipe(homeSectionUpdateSchema)) body: z.infer<typeof homeSectionUpdateSchema>, @AdminActor() actor: AuditActor) {
    const before = await this.prisma.homeSection.findMany({ orderBy: { sortOrder: 'asc' } });
    await this.prisma.$transaction(
      body.sections.map((s) => {
        const data = buildHomeSectionWriteData(s);
        return this.prisma.homeSection.upsert({ where: { key: s.key }, create: data, update: data });
      }),
    );
    invalidateHomeCache(this.redis);
    const after = await this.prisma.homeSection.findMany({ orderBy: { sortOrder: 'asc' } });
    await this.audit.log(actor, { action: 'home_sections.update', entityType: 'HomeSection', before, after });
    return after;
  }

  @Put('sections/:key')
  @RequirePermission(Permission.CMS_WRITE)
  async updateSection(
    @Param('key') key: string,
    @Body(new ZodPipe(singleHomeSectionPatchSchema)) body: z.infer<typeof singleHomeSectionPatchSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    if (!VALID_HOME_SECTION_KEYS.has(key)) throw new BadRequestException(`Unknown HomeSection key: ${key}`);
    const before = await this.prisma.homeSection.findUnique({ where: { key } });
    if (!before) throw new NotFoundException('HomeSection not found');
    const merged: HomeSectionItemInput = singleHomeSectionSchema.parse({
      key,
      titleEn: body.titleEn ?? before.titleEn,
      titleHi: body.titleHi !== undefined ? body.titleHi : before.titleHi,
      subtitleEn: body.subtitleEn !== undefined ? body.subtitleEn : before.subtitleEn,
      subtitleHi: body.subtitleHi !== undefined ? body.subtitleHi : before.subtitleHi,
      ctaLabelEn: body.ctaLabelEn !== undefined ? body.ctaLabelEn : before.ctaLabelEn,
      ctaLabelHi: body.ctaLabelHi !== undefined ? body.ctaLabelHi : before.ctaLabelHi,
      layoutVariant: body.layoutVariant ?? (before.layoutVariant as HomeSectionItemInput['layoutVariant']) ?? 'AUTO',
      maxItems: body.maxItems !== undefined ? body.maxItems : before.maxItems,
      config:
        body.config !== undefined
          ? body.config
          : before.config && typeof before.config === 'object' && !Array.isArray(before.config)
            ? (before.config as Record<string, unknown>)
            : null,
      enabled: body.enabled ?? before.enabled,
      sortOrder: body.sortOrder ?? before.sortOrder,
    });
    const after = await this.prisma.homeSection.update({
      where: { key },
      data: buildHomeSectionWriteData(merged),
    });
    invalidateHomeCache(this.redis);
    await this.audit.log(actor, { action: 'home_section.update', entityType: 'HomeSection', entityId: key, before, after });
    return after;
  }

  @Delete('sections/:key')
  @RequirePermission(Permission.CMS_WRITE)
  async deleteSection(@Param('key') key: string, @AdminActor() actor: AuditActor) {
    const before = await this.prisma.homeSection.findUnique({ where: { key } });
    if (!before) throw new NotFoundException('HomeSection not found');
    await this.prisma.homeSection.delete({ where: { key } });
    invalidateHomeCache(this.redis);
    await this.audit.log(actor, { action: 'home_section.delete', entityType: 'HomeSection', entityId: key, before });
    return { ok: true };
  }
}
