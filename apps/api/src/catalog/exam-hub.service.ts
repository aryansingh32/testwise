import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma, type MasteryLevel } from '@prisma/client';
import {
  examHubAnnouncementSchema,
  examHubConfigSchema,
  examHubDateSchema,
  playersToTeamSize,
  type BannerDto,
  type DuelCategorySummaryDto,
  type DuelTeamSize,
  type ExamDto,
  type ExamHubChapterProgressDto,
  type ExamHubConfig,
  type ExamHubDto,
  type ExamHubPyqFacetPaper,
  type ExamHubPyqFacetYear,
  type ExamHubPyqItemDto,
  type ExamHubPyqsPageDto,
  type ExamHubSubjectProgressDto,
  type ExamHubTopicProgressDto,
  type QuestionPassageDto,
  type SeriesCardDto,
  type StakeFormatSummaryDto,
  type TournamentCardDto,
} from '@testwise/shared';
import { z } from 'zod';
import { AppConfigService } from '../app-config/app-config.service';
import { EXAM_PUBLIC_SELECT, mapPublicTestSeriesRow, toBannerDto } from '../cms/cms.service';
import { parsePaging } from '../common/pagination';
import { PrismaService } from '../common/prisma.service';
import { StakeDuelCategoriesService } from '../duels/stake-duel-categories.service';
import { isAttemptAnswerKeyReleased, isMyDuelAnswer } from '../notebook/notebook-sync.helper';
import {
  parseContentBlocks,
  parseSolutionDetails,
  PUBLISHED_QUESTION_WHERE,
  round1,
} from '../practice/intelligence.service';
import { StoreService } from '../store/store.service';
import { toCard, TournamentsService } from '../tournaments/tournaments.service';

export const examHubPyqsQuerySchema = z.object({
  year: z.coerce.number().int().min(1980).max(2035).optional(),
  subjectId: z.string().trim().min(1).optional(),
  chapterId: z.string().trim().min(1).optional(),
  topicId: z.string().trim().min(1).optional(),
  paperName: z.string().trim().max(140).optional(),
  shiftLabel: z.string().trim().max(80).optional(),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).optional(),
  attemptStatus: z.enum(['ALL', 'UNATTEMPTED', 'ATTEMPTED', 'INCORRECT']).default('ALL'),
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
export type ExamHubPyqsQueryInput = z.infer<typeof examHubPyqsQuerySchema>;

export const examFollowBodySchema = z
  .object({
    following: z.boolean().optional(),
  })
  .default({});

type ExamCountRow = {
  subjectId: string | null;
  chapterId: string | null;
  topicId: string | null;
  subtopicId: string | null;
  gs: number;
  gc: number;
  gt: number;
  gst: number;
  cnt: number;
};

type UserAttemptSummary = {
  isCorrect: boolean;
};

/** Parses raw Exam.hubConfig safely with schema defaults even when null or partial. */
export function parseExamHubConfig(raw: unknown): ExamHubConfig {
  const defaults = examHubConfigSchema.parse({});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults;
  }
  const direct = examHubConfigSchema.safeParse(raw);
  if (direct.success) {
    return direct.data;
  }
  const rec = raw as Record<string, unknown>;
  const safeMerge: Record<string, unknown> = { ...defaults };
  for (const [k, v] of Object.entries(rec)) {
    if (v === undefined) continue;
    if (k === 'dates' && Array.isArray(v)) {
      safeMerge.dates = v.filter((item) => examHubDateSchema.safeParse(item).success);
    } else if (k === 'announcements' && Array.isArray(v)) {
      safeMerge.announcements = v.filter((item) => examHubAnnouncementSchema.safeParse(item).success);
    } else {
      const candidate = examHubConfigSchema.safeParse({ ...defaults, [k]: v });
      if (candidate.success) {
        safeMerge[k] = (candidate.data as Record<string, unknown>)[k];
      }
    }
  }
  const finalParsed = examHubConfigSchema.safeParse(safeMerge);
  return finalParsed.success ? finalParsed.data : defaults;
}

function orderByFeaturedIds<T extends { id: string }>(items: T[], featuredIds: string[]): T[] {
  if (!featuredIds.length || !items.length) return items;
  const byId = new Map(items.map((item) => [item.id, item]));
  const picked = new Set<string>();
  const head: T[] = [];
  for (const id of featuredIds) {
    const match = byId.get(id);
    if (match && !picked.has(id)) {
      head.push(match);
      picked.add(id);
    }
  }
  return [...head, ...items.filter((item) => !picked.has(item.id))];
}

function deriveMasteryLevel(
  attemptedCount: number,
  correctCount: number,
  explicit?: { masteryLevel: MasteryLevel; attemptedCount: number } | null,
): MasteryLevel {
  if (attemptedCount <= 0) return 'NOT_STARTED';
  if (explicit && explicit.attemptedCount > 0) return explicit.masteryLevel;
  const accuracy = (correctCount / attemptedCount) * 100;
  if (attemptedCount >= 5 && accuracy >= 85) return 'MASTERED';
  if (attemptedCount >= 3 && accuracy >= 68) return 'PROFICIENT';
  if (accuracy < 55) return 'NEEDS_REVISION';
  return 'LEARNING';
}

function buildExamScopeWhere(examId: string): Prisma.QuestionWhereInput {
  return {
    OR: [
      { examId },
      { classifications: { some: { examId, status: { not: 'REJECTED' } } } },
    ],
  };
}

@Injectable()
export class ExamHubService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly config?: AppConfigService,
    @Optional() private readonly store?: StoreService,
    @Optional() private readonly tournaments?: TournamentsService,
    @Optional() private readonly stakeCategories?: StakeDuelCategoriesService,
  ) {}

  async listPublicExams(): Promise<Array<ExamDto & { hubConfig: ExamHubConfig }>> {
    const rows = await this.prisma.exam.findMany({
      where: { active: true },
      orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
      select: {
        ...EXAM_PUBLIC_SELECT,
        hubConfig: true,
      },
    });
    return rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      nameEn: row.nameEn,
      nameHi: row.nameHi,
      category: row.category,
      icon: row.icon,
      color: row.color,
      taglineEn: row.taglineEn ?? null,
      taglineHi: row.taglineHi ?? null,
      descriptionEn: row.descriptionEn ?? null,
      descriptionHi: row.descriptionHi ?? null,
      imageUrl: row.imageUrl ?? null,
      heroColor: row.heroColor ?? null,
      featured: Boolean(row.featured),
      hubConfig: parseExamHubConfig(row.hubConfig),
    }));
  }

  /**
   * Collects distinct published questions attempted by `userId` (respecting answer-key release
   * policies for tests/tournaments) and any question IDs locked inside unreleased attempts.
   */
  private async loadUserAttemptedMap(
    userId: string,
    examScopeFilter: Prisma.QuestionWhereInput | null,
  ): Promise<{
    attemptedByQ: Map<string, UserAttemptSummary>;
    unreleasedAttemptQIds: Set<string>;
  }> {
    const attemptedByQ = new Map<string, UserAttemptSummary>();
    const unreleasedAttemptQIds = new Set<string>();

    const [practiceRows, attemptRows, duelRows, inProgressAttempts, inProgressExamSessions] = await Promise.all([
      this.prisma.practiceAnswer
        ?.findMany?.({
          where: {
            userId,
            skipped: false,
            session: { OR: [{ mode: { not: 'EXAM' } }, { status: 'COMPLETED' }] },
            question: examScopeFilter
              ? { AND: [PUBLISHED_QUESTION_WHERE, examScopeFilter] }
              : PUBLISHED_QUESTION_WHERE,
          },
          select: { questionId: true, isCorrect: true },
          orderBy: { answeredAt: 'desc' },
          take: 3000,
        })
        .catch(() => []) ?? Promise.resolve([]),
      this.prisma.attemptAnswer
        ?.findMany?.({
          where: {
            attempt: { userId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } },
            OR: [{ selectedLabels: { isEmpty: false } }, { numericValue: { not: null } }],
          },
          select: {
            questionId: true,
            isCorrect: true,
            attempt: {
              select: {
                tournamentId: true,
                test: { select: { answerKeyPolicy: true } },
                tournament: { select: { status: true, endsAt: true } },
              },
            },
          },
          take: 3000,
        })
        .catch(() => []) ?? Promise.resolve([]),
      this.prisma.duelAnswer
        ?.findMany?.({
          where: {
            duel: { status: 'FINISHED' },
            questionId: { not: null },
            OR: [
              { userId },
              { playerKey: userId },
              { duel: { teamSize: 1, OR: [{ playerAId: userId }, { playerBId: userId }] } },
            ],
          },
          select: {
            questionId: true,
            side: true,
            userId: true,
            playerKey: true,
            isCorrect: true,
            duel: { select: { teamSize: true, playerAId: true, playerBId: true } },
          },
          take: 3000,
        })
        .catch(() => []) ?? Promise.resolve([]),
      typeof this.prisma.$queryRaw === 'function'
        ? this.prisma
            .$queryRaw<Array<{ questionId: string | null }>>`
              SELECT DISTINCT elem->>'id' AS "questionId"
              FROM (
                SELECT paper
                FROM "Attempt"
                WHERE "userId" = ${userId} AND status = 'IN_PROGRESS'
                ORDER BY "startedAt" DESC
                LIMIT 10
              ) a
              CROSS JOIN LATERAL jsonb_array_elements(COALESCE(a.paper->'questions', '[]'::jsonb)) elem
            `
            .then((rows) => rows.map((r) => r.questionId).filter(Boolean) as string[])
            .catch(() => [])
        : this.prisma.attempt
            ?.findMany?.({
              where: { userId, status: 'IN_PROGRESS' },
              select: { paper: true },
              take: 10,
            })
            .then((atts) =>
              atts.flatMap((att) =>
                ((att.paper as { questions?: Array<{ id?: string }> } | null)?.questions ?? [])
                  .map((q) => q?.id)
                  .filter(Boolean) as string[],
              ),
            )
            .catch(() => []) ?? Promise.resolve([]),
      this.prisma.practiceSession
        ?.findMany?.({
          where: { userId, mode: 'EXAM', status: 'IN_PROGRESS' },
          select: { questionIds: true },
          take: 25,
        })
        .catch(() => []) ?? Promise.resolve([]),
    ]);

    for (const qId of inProgressAttempts) {
      if (qId) unreleasedAttemptQIds.add(qId);
    }
    for (const s of inProgressExamSessions) {
      for (const qId of s?.questionIds ?? []) {
        if (qId) unreleasedAttemptQIds.add(qId);
      }
    }

    const candidateIds = new Set<string>();
    const releasedAttempts: Array<{ questionId: string; isCorrect: boolean }> = [];
    for (const aa of attemptRows) {
      const released = isAttemptAnswerKeyReleased(aa.attempt, aa.attempt.test?.answerKeyPolicy);
      if (!released) {
        unreleasedAttemptQIds.add(aa.questionId);
        continue;
      }
      if (aa.isCorrect !== null) {
        releasedAttempts.push({ questionId: aa.questionId, isCorrect: aa.isCorrect });
        candidateIds.add(aa.questionId);
      }
    }

    const myDuelAnswers: Array<{ questionId: string; isCorrect: boolean }> = [];
    for (const da of duelRows) {
      if (!da.questionId || !isMyDuelAnswer(da, userId)) continue;
      myDuelAnswers.push({ questionId: da.questionId, isCorrect: da.isCorrect });
      candidateIds.add(da.questionId);
    }

    let allowedIds: Set<string> | null = null;
    if (candidateIds.size > 0 && examScopeFilter && this.prisma.question?.findMany) {
      const matched = await this.prisma.question
        .findMany({
          where: {
            AND: [PUBLISHED_QUESTION_WHERE, examScopeFilter, { id: { in: [...candidateIds] } }],
          },
          select: { id: true },
        })
        .catch(() => []);
      allowedIds = new Set(matched.map((m) => m.id));
    }

    // Practice answers are recorded newest-first; keep the latest outcome per question.
    for (const pa of practiceRows) {
      if (pa.isCorrect === null || attemptedByQ.has(pa.questionId)) continue;
      attemptedByQ.set(pa.questionId, { isCorrect: pa.isCorrect });
    }
    for (const aa of releasedAttempts) {
      if (allowedIds && !allowedIds.has(aa.questionId)) continue;
      if (!attemptedByQ.has(aa.questionId)) {
        attemptedByQ.set(aa.questionId, { isCorrect: aa.isCorrect });
      }
    }
    for (const da of myDuelAnswers) {
      if (allowedIds && !allowedIds.has(da.questionId)) continue;
      if (!attemptedByQ.has(da.questionId)) {
        attemptedByQ.set(da.questionId, { isCorrect: da.isCorrect });
      }
    }

    return { attemptedByQ, unreleasedAttemptQIds };
  }

  private async loadNodeQuestionCounts(examId: string) {
    const subjectCounts = new Map<string, number>();
    const chapterCounts = new Map<string, number>();
    const topicCounts = new Map<string, number>();
    const subtopicCounts = new Map<string, number>();
    let totalQuestions = 0;

    if (typeof this.prisma.$queryRaw === 'function') {
      const rawRows = await this.prisma
        .$queryRaw<ExamCountRow[]>`
          WITH matched AS (
            SELECT DISTINCT
              q.id AS "questionId",
              COALESCE(qc."subjectId", q."subjectId") AS "subjectId",
              COALESCE(qc."chapterId", q."chapterId", tp."chapterId") AS "chapterId",
              COALESCE(qc."topicId", q."topicId") AS "topicId",
              COALESCE(qc."subtopicId", q."subtopicId") AS "subtopicId"
            FROM "Question" q
            LEFT JOIN "QuestionClassification" qc
              ON qc."questionId" = q.id
             AND qc."examId" = ${examId}
             AND qc."status" != 'REJECTED'
            LEFT JOIN "Topic" tp
              ON tp.id = COALESCE(qc."topicId", q."topicId")
            WHERE q."status" = 'APPROVED'
              AND q."publishEligible" = true
              AND (q."examId" = ${examId} OR qc.id IS NOT NULL)
          )
          SELECT
            "subjectId",
            "chapterId",
            "topicId",
            "subtopicId",
            GROUPING("subjectId")::int AS gs,
            GROUPING("chapterId")::int AS gc,
            GROUPING("topicId")::int AS gt,
            GROUPING("subtopicId")::int AS gst,
            COUNT(DISTINCT "questionId")::int AS cnt
          FROM matched
          GROUP BY GROUPING SETS ((), ("subjectId"), ("chapterId"), ("topicId"), ("subtopicId"))
        `
        .catch(() => [] as ExamCountRow[]);

      if (Array.isArray(rawRows) && rawRows.length > 0) {
        for (const r of rawRows) {
          if (r.gs === 1 && r.gc === 1 && r.gt === 1 && r.gst === 1) totalQuestions = r.cnt;
          else if (r.gs === 0 && r.subjectId) subjectCounts.set(r.subjectId, r.cnt);
          else if (r.gc === 0 && r.chapterId) chapterCounts.set(r.chapterId, r.cnt);
          else if (r.gt === 0 && r.topicId) topicCounts.set(r.topicId, r.cnt);
          else if (r.gst === 0 && r.subtopicId) subtopicCounts.set(r.subtopicId, r.cnt);
        }
        return { totalQuestions, subjectCounts, chapterCounts, topicCounts, subtopicCounts };
      }
    }

    // Fallback (also supports Prisma mocks in unit tests without raw SQL)
    const groups = await (this.prisma.question
      ?.groupBy?.({
        by: ['subjectId', 'chapterId', 'topicId', 'subtopicId'],
        where: { AND: [PUBLISHED_QUESTION_WHERE, buildExamScopeWhere(examId)] },
        _count: { _all: true },
      })
      .catch(() => []) ?? Promise.resolve([]));

    for (const g of groups) {
      const cnt = g._count._all;
      totalQuestions += cnt;
      subjectCounts.set(g.subjectId, (subjectCounts.get(g.subjectId) ?? 0) + cnt);
      if (g.chapterId) chapterCounts.set(g.chapterId, (chapterCounts.get(g.chapterId) ?? 0) + cnt);
      if (g.topicId) topicCounts.set(g.topicId, (topicCounts.get(g.topicId) ?? 0) + cnt);
      if (g.subtopicId) subtopicCounts.set(g.subtopicId, (subtopicCounts.get(g.subtopicId) ?? 0) + cnt);
    }

    return { totalQuestions, subjectCounts, chapterCounts, topicCounts, subtopicCounts };
  }

  private async loadExamSeries(
    examId: string,
    featuredSeriesIds: string[],
    userId?: string,
  ): Promise<SeriesCardDto[]> {
    if (userId && this.store?.browse) {
      try {
        const res = await this.store.browse(userId, { examId, limit: 40 });
        return orderByFeaturedIds(res.items, featuredSeriesIds);
      } catch {
        /* fall back to direct Prisma read */
      }
    }
    if (!this.prisma.testSeries?.findMany) return [];

    const now = new Date();
    const [rows, reviews, enrollments, bookmarks] = await Promise.all([
      this.prisma.testSeries
        .findMany({
          where: { status: 'PUBLISHED', examId },
          orderBy: [{ featured: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'desc' }],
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
      userId && this.prisma.enrollment?.findMany
        ? this.prisma.enrollment
            .findMany({
              where: { userId, revokedAt: null, expiresAt: { gt: now }, series: { examId } },
              select: { seriesId: true },
            })
            .catch(() => [])
        : Promise.resolve([]),
      userId && this.prisma.seriesBookmark?.findMany
        ? this.prisma.seriesBookmark
            .findMany({ where: { userId }, select: { seriesId: true } })
            .catch(() => [])
        : Promise.resolve([]),
    ]);

    const ratingMap = new Map(
      reviews.map((r) => [
        r.seriesId,
        { avg: Math.round(((r._avg.rating ?? 0) + Number.EPSILON) * 10) / 10, count: r._count.rating },
      ]),
    );
    const enrolledSet = new Set(enrollments.map((e) => e.seriesId));
    const bookmarkedSet = new Set(bookmarks.map((b) => b.seriesId));

    const cards = rows.map((row) =>
      mapPublicTestSeriesRow(row, {
        enrolled: enrolledSet.has(row.id),
        bookmarked: bookmarkedSet.has(row.id),
        rating: ratingMap.get(row.id) ?? null,
      }),
    );
    return orderByFeaturedIds(cards, featuredSeriesIds);
  }

  private async loadExamTournaments(examId: string, userId?: string): Promise<TournamentCardDto[]> {
    const activeStatuses = new Set(['LIVE', 'REG_OPEN', 'REG_CLOSED', 'SCHEDULED']);
    if (this.tournaments?.listPublic) {
      try {
        const list = await this.tournaments.listPublic({ examId, userId: userId ?? null, take: 25 });
        const activeFirst = [
          ...list.filter((t) => activeStatuses.has(t.status)),
          ...list.filter((t) => !activeStatuses.has(t.status)),
        ];
        return activeFirst.slice(0, 12);
      } catch {
        /* fall back to direct Prisma read */
      }
    }
    if (!this.prisma.tournament?.findMany) return [];

    const rows = await this.prisma.tournament
      .findMany({
        where: { examId, status: { in: ['LIVE', 'REG_OPEN', 'REG_CLOSED', 'SCHEDULED'] } },
        include: {
          exam: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
          subject: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
          chapter: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
          topic: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
          sponsor: { select: { id: true, slug: true, name: true, logoUrl: true } },
          _count: { select: { registrations: { where: { status: 'CONFIRMED' } } } },
        },
        orderBy: [{ featured: 'desc' }, { startsAt: 'asc' }],
        take: 12,
      })
      .catch(() => []);

    if (!userId || !rows.length) return rows.map(toCard);

    const tIds = rows.map((r) => r.id);
    const [regs, attempts] = await Promise.all([
      this.prisma.registration
        ?.findMany?.({
          where: { userId, tournamentId: { in: tIds }, status: 'CONFIRMED' },
          select: { tournamentId: true, roomId: true, slotNumber: true, side: true },
        })
        .catch(() => []) ?? Promise.resolve([]),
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
      if (a.tournamentId && !attByT.has(a.tournamentId)) attByT.set(a.tournamentId, { id: a.id, status: a.status });
    }
    return rows.map((r) => {
      const reg = regByT.get(r.id);
      const att = attByT.get(r.id);
      return {
        ...toCard(r),
        isRegistered: Boolean(reg),
        myAttemptStatus: att?.status ?? null,
        myAttemptId: att?.id ?? null,
        myRoomId: reg?.roomId ?? null,
        mySlotNumber: reg?.slotNumber ?? null,
        mySide: (reg?.side as 'A' | 'B' | null) ?? null,
      };
    });
  }

  private async loadExamStakeCategories(
    examId: string,
    featuredCategoryIds: string[],
    userId?: string,
  ): Promise<DuelCategorySummaryDto[]> {
    if (userId && this.stakeCategories?.listCategories) {
      try {
        const res = await this.stakeCategories.listCategories(userId, { examId });
        return orderByFeaturedIds(res.categories, featuredCategoryIds);
      } catch {
        /* fall back to direct Prisma read */
      }
    }
    if (!this.prisma.duelCategory?.findMany) return [];

    const nowMs = Date.now();
    const categories = await this.prisma.duelCategory
      .findMany({
        where: { visible: true, examId },
        orderBy: [{ featured: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'desc' }],
        include: {
          exam: { select: { id: true, nameEn: true, nameHi: true } },
          subject: { select: { id: true, nameEn: true, nameHi: true } },
          offers: {
            where: { status: { in: ['LIVE', 'PAUSED'] } },
            include: {
              rooms: {
                include: {
                  seats: { select: { userId: true, side: true } },
                },
              },
            },
          },
        },
      })
      .catch(() => []);

    const mapped: DuelCategorySummaryDto[] = categories.map((cat) => {
      const byFormat = new Map<
        DuelTeamSize,
        {
          offerId: string;
          entryMin: number;
          entryMax: number;
          teamPrizeMin: number;
          teamPrizeMax: number;
          perPlayerMin: number;
          perPlayerMax: number;
          open: number;
          full: number;
          upcoming: number;
          live: number;
          total: number;
          seatsAvail: number;
          nextStartsAt: number | null;
        }
      >();

      let openRoomCount = 0;
      let fullRoomCount = 0;
      let upcomingRoomCount = 0;
      let liveRoomCount = 0;
      let completedRoomCount = 0;
      let totalRoomCount = 0;
      let totalSeatsAvailable = 0;
      let occupiedSeatsCount = 0;
      let totalSeatsCount = 0;
      let minEntry = Number.MAX_SAFE_INTEGER;
      let maxEntry = 0;
      let earliestStart = Number.MAX_SAFE_INTEGER;

      for (const offer of cat.offers) {
        const teamSize = Math.max(1, Math.min(4, offer.teamSize || 1));
        const formatKey = playersToTeamSize(teamSize);
        const perPlayerPrize = Math.floor(offer.prizeCoins / teamSize);
        const fmt = byFormat.get(formatKey) ?? {
          offerId: offer.id,
          entryMin: offer.entryCoins,
          entryMax: offer.entryCoins,
          teamPrizeMin: offer.prizeCoins,
          teamPrizeMax: offer.prizeCoins,
          perPlayerMin: perPlayerPrize,
          perPlayerMax: perPlayerPrize,
          open: 0,
          full: 0,
          upcoming: 0,
          live: 0,
          total: 0,
          seatsAvail: 0,
          nextStartsAt: null,
        };
        fmt.entryMin = Math.min(fmt.entryMin, offer.entryCoins);
        fmt.entryMax = Math.max(fmt.entryMax, offer.entryCoins);
        fmt.teamPrizeMin = Math.min(fmt.teamPrizeMin, offer.prizeCoins);
        fmt.teamPrizeMax = Math.max(fmt.teamPrizeMax, offer.prizeCoins);
        fmt.perPlayerMin = Math.min(fmt.perPlayerMin, perPlayerPrize);
        fmt.perPlayerMax = Math.max(fmt.perPlayerMax, perPlayerPrize);
        minEntry = Math.min(minEntry, offer.entryCoins);
        maxEntry = Math.max(maxEntry, offer.entryCoins);

        for (const room of offer.rooms) {
          totalRoomCount += 1;
          fmt.total += 1;
          const cap = teamSize * 2;
          const filled = room.seats.length;
          totalSeatsCount += cap;
          occupiedSeatsCount += filled;
          const remaining = Math.max(0, cap - filled);

          const startMs = room.startsAt ? room.startsAt.getTime() : null;
          const regOpensMs = offer.regOpensAt ? offer.regOpensAt.getTime() : null;
          const isUpcoming = regOpensMs !== null && regOpensMs > nowMs;

          if (room.status === 'FINISHED') {
            completedRoomCount += 1;
          } else if (room.status === 'ACTIVE') {
            liveRoomCount += 1;
            fmt.live += 1;
          } else if (room.status === 'MATCHED' || (room.status !== 'CANCELLED' && remaining === 0)) {
            fullRoomCount += 1;
            fmt.full += 1;
          } else if (room.status === 'OPEN' || room.status === 'WAITING') {
            if (isUpcoming) {
              upcomingRoomCount += 1;
              fmt.upcoming += 1;
            } else {
              openRoomCount += 1;
              fmt.open += 1;
              totalSeatsAvailable += remaining;
              fmt.seatsAvail += remaining;
            }
            if (startMs !== null && startMs > nowMs) {
              earliestStart = Math.min(earliestStart, startMs);
              fmt.nextStartsAt = fmt.nextStartsAt === null ? startMs : Math.min(fmt.nextStartsAt, startMs);
            }
          }
        }
        byFormat.set(formatKey, fmt);
      }

      const formats: StakeFormatSummaryDto[] = [...byFormat.entries()].map(([formatKey, f]) => ({
        teamSize: formatKey === '2vs2' ? 2 : formatKey === '3vs3' ? 3 : formatKey === '4vs4' ? 4 : 1,
        formatKey,
        offerId: f.offerId,
        entryCoinsMin: f.entryMin,
        entryCoinsMax: f.entryMax,
        teamPrizeMin: f.teamPrizeMin,
        teamPrizeMax: f.teamPrizeMax,
        perPlayerPrizeMin: f.perPlayerMin,
        perPlayerPrizeMax: f.perPlayerMax,
        openRoomCount: f.open,
        fullRoomCount: f.full,
        upcomingRoomCount: f.upcoming,
        liveRoomCount: f.live,
        totalRoomCount: f.total,
        seatsAvailable: f.seatsAvail,
        nextStartsAt: f.nextStartsAt ? new Date(f.nextStartsAt).toISOString() : null,
      }));

      const topFormat = [...formats].sort((a, b) => b.teamPrizeMax - a.teamPrizeMax)[0] ?? null;

      return {
        id: cat.id,
        slug: cat.slug,
        isVirtualOffer: false,
        titleEn: cat.titleEn,
        titleHi: cat.titleHi,
        descriptionEn: cat.descriptionEn,
        descriptionHi: cat.descriptionHi,
        icon: cat.icon,
        imageUrl: cat.imageUrl,
        accentColor: cat.accentColor,
        sortOrder: cat.sortOrder,
        visible: cat.visible,
        featured: cat.featured,
        examId: cat.examId,
        examName: cat.exam ? { en: cat.exam.nameEn, hi: cat.exam.nameHi ?? cat.exam.nameEn } : null,
        subjectId: cat.subjectId,
        subjectName: cat.subject ? { en: cat.subject.nameEn, hi: cat.subject.nameHi ?? null } : null,
        chapterId: cat.chapterId,
        topicId: cat.topicId,
        questionCount: cat.questionCount,
        secondsPerQuestion: cat.secondsPerQuestion,
        matchDurationSec: cat.matchDurationSec,
        platformFeePercent: cat.platformFeePercent,
        formats,
        headlinePrize: topFormat
          ? {
              format: topFormat.formatKey,
              teamSize: topFormat.teamSize,
              minTeamCoins: topFormat.teamPrizeMin,
              maxTeamCoins: topFormat.teamPrizeMax,
              perPlayerMinCoins: topFormat.perPlayerPrizeMin,
              perPlayerMaxCoins: topFormat.perPlayerPrizeMax,
              isTeamFormat: topFormat.teamSize > 1,
            }
          : null,
        entryCoinsMin: minEntry === Number.MAX_SAFE_INTEGER ? 0 : minEntry,
        entryCoinsMax: maxEntry,
        openRoomCount,
        fullRoomCount,
        upcomingRoomCount,
        liveRoomCount,
        completedRoomCount,
        totalRoomCount,
        totalSeatsAvailable,
        occupiedSeatsCount,
        totalSeatsCount,
        nextStartsAt: earliestStart === Number.MAX_SAFE_INTEGER ? null : new Date(earliestStart).toISOString(),
        availabilityStatus:
          openRoomCount > 0
            ? 'AVAILABLE'
            : upcomingRoomCount > 0
              ? 'UPCOMING'
              : fullRoomCount > 0
                ? 'FULL'
                : 'COMPLETED',
        eligible: true,
        ineligibleReasonEn: null,
        ineligibleReasonHi: null,
        myBookingCount: 0,
      };
    });

    return orderByFeaturedIds(mapped, featuredCategoryIds);
  }

  async getExamHub(slug: string, userId?: string): Promise<ExamHubDto> {
    const exam = await this.prisma.exam.findUnique({ where: { slug } });
    if (!exam || !exam.active) {
      throw new NotFoundException('Exam not found');
    }
    const hubConfig = parseExamHubConfig(exam.hubConfig);
    if (hubConfig.published === false) throw new NotFoundException('Exam hub is unpublished');
    const modules = new Set(hubConfig.enabledModules);
    const now = new Date();
    const examScope = buildExamScopeWhere(exam.id);

    const [
      userExamRow,
      examSubjects,
      rawNodes,
      nodeCounts,
      pyqSources,
      bannersRaw,
      series,
      tournaments,
      stakeCategories,
      flagsCfg,
      competeHubCfg,
      competeFormatsCfg,
      eligibleDuelQuestionsCount,
    ] = await Promise.all([
      userId
        ? this.prisma.userExam
            .findUnique({ where: { userId_examId: { userId, examId: exam.id } } })
            .catch(() => null)
        : Promise.resolve(null),
      this.prisma.examSubject.findMany({
        where: { examId: exam.id, active: true },
        orderBy: [{ sortOrder: 'asc' }, { subject: { nameEn: 'asc' } }],
        include: { subject: true },
      }),
      this.prisma.examSyllabusNode
        ?.findMany?.({
          where: { examId: exam.id, active: true },
          select: { subjectId: true },
        })
        .catch(() => []) ?? Promise.resolve([]),
      this.loadNodeQuestionCounts(exam.id),
      !modules.has('PYQ') ? [] : this.prisma.questionSource
        ?.findMany?.({
          where: { examSlug: exam.slug, question: PUBLISHED_QUESTION_WHERE },
          select: { questionId: true, examYear: true, paperName: true, shiftLabel: true },
          take: 10000,
        })
        .catch(() => []) ?? Promise.resolve([]),
      this.prisma.banner
        ?.findMany?.({
          where: {
            active: true,
            placement: 'EXAM_HUB',
            OR: [{ examId: exam.id }, { examId: null }],
            AND: [
              { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
              { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
            ],
          },
          orderBy: { sortOrder: 'asc' },
        })
        .catch(() => []) ?? Promise.resolve([]),
      modules.has('SERIES') ? this.loadExamSeries(exam.id, hubConfig.featuredSeriesIds, userId) : [],
      modules.has('COMPETE') ? this.loadExamTournaments(exam.id, userId) : [],
      modules.has('COMPETE') ? this.loadExamStakeCategories(exam.id, hubConfig.featuredCategoryIds, userId) : [],
      this.config?.get?.('features.flags').catch(() => null) ?? Promise.resolve(null),
      this.config?.get?.('compete.hub').catch(() => null) ?? Promise.resolve(null),
      this.config?.get?.('compete.formats').catch(() => null) ?? Promise.resolve(null),
      this.prisma.question
        ?.count?.({
          where: {
            status: 'APPROVED',
            publishEligible: true,
            contentVerified: true,
            licenceStatus: { in: ['CLEARED', 'OWNED'] },
            type: { in: ['MCQ_SINGLE', 'NUMERIC'] },
            ...examScope,
          },
        })
        .catch(() => 0) ?? Promise.resolve(0),
    ]);

    const { totalQuestions, subjectCounts, chapterCounts, topicCounts, subtopicCounts } = nodeCounts;

    // Resolve subjects ordered by ExamSubject, falling back to syllabus/question subjects if unmapped.
    const fallbackSubjectIds = new Set<string>();
    if (!examSubjects.length) {
      for (const n of rawNodes) if (n.subjectId) fallbackSubjectIds.add(n.subjectId);
      for (const sid of subjectCounts.keys()) fallbackSubjectIds.add(sid);
    }
    const fallbackSubjects = fallbackSubjectIds.size
      ? await this.prisma.subject.findMany({
          where: { id: { in: [...fallbackSubjectIds] } },
          orderBy: { nameEn: 'asc' },
        })
      : [];

    const subjectEntries = examSubjects.length
      ? examSubjects.map((es) => ({
          subjectId: es.subjectId,
          slug: es.subject.slug,
          nameEn: es.displayNameEn || es.subject.nameEn,
          nameHi: es.displayNameHi || es.subject.nameHi,
        }))
      : fallbackSubjects.map((s) => ({
          subjectId: s.id,
          slug: s.slug,
          nameEn: s.nameEn,
          nameHi: s.nameHi,
        }));

    const subjectIds = subjectEntries.map((s) => s.subjectId);
    const [chapters, ungroupedTopics, userMasteries, userNotebooks, userAttemptedRes, lastSession] =
      await Promise.all([
        subjectIds.length
          ? this.prisma.chapter.findMany({
              where: { subjectId: { in: subjectIds } },
              orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
              include: {
                topics: {
                  orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
                  include: { subtopics: { orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }] } },
                },
              },
            })
          : Promise.resolve([]),
        subjectIds.length
          ? this.prisma.topic.findMany({
              where: { subjectId: { in: subjectIds }, chapterId: null },
              orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }],
              include: { subtopics: { orderBy: [{ sortOrder: 'asc' }, { nameEn: 'asc' }] } },
            })
          : Promise.resolve([]),
        userId && subjectIds.length
          ? (this.prisma.userTopicMastery
              ?.findMany?.({
                where: { userId, subjectId: { in: subjectIds }, OR: [{ examId: exam.id }, { examId: null }] },
              })
              .catch(() => []) ?? Promise.resolve([]))
          : Promise.resolve([]),
        userId
          ? (this.prisma.notebookEntry
              ?.findMany?.({
                where: {
                  userId,
                  dismissedAt: null,
                  status: { in: ['UNRESOLVED', 'NEEDS_REVIEW'] },
                  OR: [
                    { examId: exam.id },
                    ...(subjectIds.length ? [{ examId: null, subjectId: { in: subjectIds } }] : []),
                  ],
                },
                select: { id: true, examId: true, subjectId: true, chapterId: true, topicId: true, lastWrongAt: true },
              })
              .catch(() => []) ?? Promise.resolve([]))
          : Promise.resolve([]),
        userId ? this.loadUserAttemptedMap(userId, examScope) : Promise.resolve(null),
        userId
          ? (this.prisma.practiceSession
              ?.findFirst?.({
                where: { userId, examId: exam.id },
                orderBy: { startedAt: 'desc' },
                select: { subjectId: true, chapterId: true },
              })
              .catch(() => null) ?? Promise.resolve(null))
          : Promise.resolve(null),
      ]);

    const attemptedByQ = userAttemptedRes?.attemptedByQ ?? new Map<string, UserAttemptSummary>();

    // Index question-level attempted counts per subject/chapter/topic when user is present (fallback when UserTopicMastery has no row).
    const qAttemptByTopic = new Map<string, { attempted: number; correct: number }>();
    const qAttemptByChapter = new Map<string, { attempted: number; correct: number }>();
    const qAttemptBySubject = new Map<string, { attempted: number; correct: number }>();
    if (userId && attemptedByQ.size > 0 && this.prisma.question?.findMany) {
      const qMetaRows = await this.prisma.question
        .findMany({
          where: { id: { in: [...attemptedByQ.keys()] } },
          select: { id: true, subjectId: true, chapterId: true, topicId: true },
        })
        .catch(() => []);
      for (const qm of qMetaRows) {
        const outcome = attemptedByQ.get(qm.id);
        if (!outcome) continue;
        const inc = outcome.isCorrect ? 1 : 0;
        const sAcc = qAttemptBySubject.get(qm.subjectId) ?? { attempted: 0, correct: 0 };
        sAcc.attempted += 1;
        sAcc.correct += inc;
        qAttemptBySubject.set(qm.subjectId, sAcc);
        if (qm.chapterId) {
          const cAcc = qAttemptByChapter.get(qm.chapterId) ?? { attempted: 0, correct: 0 };
          cAcc.attempted += 1;
          cAcc.correct += inc;
          qAttemptByChapter.set(qm.chapterId, cAcc);
        }
        if (qm.topicId) {
          const tAcc = qAttemptByTopic.get(qm.topicId) ?? { attempted: 0, correct: 0 };
          tAcc.attempted += 1;
          tAcc.correct += inc;
          qAttemptByTopic.set(qm.topicId, tAcc);
        }
      }
    }

    // Index UserTopicMastery preferring exam-specific rows over examId=null
    const sortedMasteries = [...userMasteries].sort((a, b) => {
      const aMatch = a.examId === exam.id ? 0 : 1;
      const bMatch = b.examId === exam.id ? 0 : 1;
      return aMatch - bMatch;
    });
    const topicMasteryById = new Map<string, { attempted: number; correct: number; masteryLevel: MasteryLevel }>();
    const chapterMasteryById = new Map<string, { attempted: number; correct: number }>();
    const subjectMasteryById = new Map<string, { attempted: number; correct: number }>();
    let pendingRevisionCount = 0;

    for (const m of sortedMasteries) {
      if (m.nextReviewDueAt && new Date(m.nextReviewDueAt).getTime() <= now.getTime()) {
        pendingRevisionCount += 1;
      }
      if (m.topicId && !topicMasteryById.has(m.topicId)) {
        topicMasteryById.set(m.topicId, {
          attempted: m.attemptedCount,
          correct: m.correctCount,
          masteryLevel: m.masteryLevel,
        });
      }
      if (m.chapterId) {
        const cAgg = chapterMasteryById.get(m.chapterId) ?? { attempted: 0, correct: 0 };
        cAgg.attempted += m.attemptedCount;
        cAgg.correct += m.correctCount;
        chapterMasteryById.set(m.chapterId, cAgg);
      }
      const sAgg = subjectMasteryById.get(m.subjectId) ?? { attempted: 0, correct: 0 };
      sAgg.attempted += m.attemptedCount;
      sAgg.correct += m.correctCount;
      subjectMasteryById.set(m.subjectId, sAgg);
    }

    // Index unresolved notebook mistakes per subject/chapter/topic
    const mistakeByTopic = new Map<string, number>();
    const mistakeByChapter = new Map<string, number>();
    const mistakeBySubject = new Map<string, number>();
    for (const nb of userNotebooks) {
      if (nb.subjectId) mistakeBySubject.set(nb.subjectId, (mistakeBySubject.get(nb.subjectId) ?? 0) + 1);
      if (nb.chapterId) mistakeByChapter.set(nb.chapterId, (mistakeByChapter.get(nb.chapterId) ?? 0) + 1);
      if (nb.topicId) mistakeByTopic.set(nb.topicId, (mistakeByTopic.get(nb.topicId) ?? 0) + 1);
    }

    const chaptersBySubject = new Map<string, typeof chapters>();
    for (const ch of chapters) {
      const list = chaptersBySubject.get(ch.subjectId) ?? [];
      list.push(ch);
      chaptersBySubject.set(ch.subjectId, list);
    }
    const ungroupedBySubject = new Map<string, typeof ungroupedTopics>();
    for (const tp of ungroupedTopics) {
      const list = ungroupedBySubject.get(tp.subjectId) ?? [];
      list.push(tp);
      ungroupedBySubject.set(tp.subjectId, list);
    }

    const mapTopic = (tp: (typeof chapters)[number]['topics'][number]): ExamHubTopicProgressDto => {
      const mRow = topicMasteryById.get(tp.id);
      const qAtt = qAttemptByTopic.get(tp.id);
      const attemptedCount = mRow ? Math.max(mRow.attempted, qAtt?.attempted ?? 0) : (qAtt?.attempted ?? 0);
      const correctCount = mRow ? Math.max(mRow.correct, qAtt?.correct ?? 0) : (qAtt?.correct ?? 0);
      const accuracy = attemptedCount > 0 ? round1((correctCount / attemptedCount) * 100) : null;
      return {
        id: tp.id,
        slug: tp.slug,
        nameEn: tp.nameEn,
        nameHi: tp.nameHi,
        questionCount: topicCounts.get(tp.id) ?? 0,
        attemptedCount,
        correctCount,
        accuracy,
        masteryLevel: deriveMasteryLevel(
          attemptedCount,
          correctCount,
          mRow ? { masteryLevel: mRow.masteryLevel, attemptedCount: mRow.attempted } : null,
        ),
        mistakeCount: mistakeByTopic.get(tp.id) ?? 0,
        subtopics: tp.subtopics.map((st) => ({
          id: st.id,
          slug: st.slug,
          nameEn: st.nameEn,
          nameHi: st.nameHi,
          questionCount: subtopicCounts.get(st.id) ?? 0,
        })),
      };
    };

    const allChapterSnapshots: Array<{
      chapterId: string;
      nameEn: string;
      nameHi: string | null;
      subjectId: string;
      subjectNameEn: string;
      accuracy: number | null;
      attemptedCount: number;
      mistakeCount: number;
      isSynthetic: boolean;
    }> = [];

    const syllabus: ExamHubSubjectProgressDto[] = subjectEntries.map((s) => {
      const realChapters: ExamHubChapterProgressDto[] = (chaptersBySubject.get(s.subjectId) ?? []).map((ch) => {
        const topics = ch.topics.map(mapTopic);
        const mChap = chapterMasteryById.get(ch.id);
        const qChap = qAttemptByChapter.get(ch.id);
        const topicAttemptSum = topics.reduce((sum, t) => sum + t.attemptedCount, 0);
        const topicCorrectSum = topics.reduce((sum, t) => sum + t.correctCount, 0);
        const attemptedCount = Math.max(mChap?.attempted ?? 0, qChap?.attempted ?? 0, topicAttemptSum);
        const correctCount = Math.max(mChap?.correct ?? 0, qChap?.correct ?? 0, topicCorrectSum);
        const accuracy = attemptedCount > 0 ? round1((correctCount / attemptedCount) * 100) : null;
        const mistakeCount =
          mistakeByChapter.get(ch.id) ?? topics.reduce((sum, t) => sum + t.mistakeCount, 0);
        const chapterDto: ExamHubChapterProgressDto = {
          id: ch.id,
          slug: ch.slug,
          nameEn: ch.nameEn,
          nameHi: ch.nameHi,
          description: ch.description,
          questionCount:
            chapterCounts.get(ch.id) ?? topics.reduce((sum, t) => sum + t.questionCount, 0),
          attemptedCount,
          correctCount,
          accuracy,
          masteryLevel: deriveMasteryLevel(attemptedCount, correctCount),
          mistakeCount,
          topics,
        };
        allChapterSnapshots.push({
          chapterId: ch.id,
          nameEn: ch.nameEn,
          nameHi: ch.nameHi,
          subjectId: s.subjectId,
          subjectNameEn: s.nameEn,
          accuracy,
          attemptedCount,
          mistakeCount,
          isSynthetic: false,
        });
        return chapterDto;
      });

      const orphanTopics = (ungroupedBySubject.get(s.subjectId) ?? [])
        .map(mapTopic)
        .filter((t) => t.questionCount > 0 || t.attemptedCount > 0);
      if (orphanTopics.length > 0) {
        const attemptedCount = orphanTopics.reduce((sum, t) => sum + t.attemptedCount, 0);
        const correctCount = orphanTopics.reduce((sum, t) => sum + t.correctCount, 0);
        realChapters.push({
          id: `general:${s.subjectId}`,
          slug: 'general',
          nameEn: 'General Topics',
          nameHi: 'सामान्य विषय',
          description: null,
          questionCount: orphanTopics.reduce((sum, t) => sum + t.questionCount, 0),
          attemptedCount,
          correctCount,
          accuracy: attemptedCount > 0 ? round1((correctCount / attemptedCount) * 100) : null,
          masteryLevel: deriveMasteryLevel(attemptedCount, correctCount),
          mistakeCount: orphanTopics.reduce((sum, t) => sum + t.mistakeCount, 0),
          topics: orphanTopics,
        });
      }

      const mSubj = subjectMasteryById.get(s.subjectId);
      const qSubj = qAttemptBySubject.get(s.subjectId);
      const chapAttemptSum = realChapters.reduce((sum, c) => sum + c.attemptedCount, 0);
      const chapCorrectSum = realChapters.reduce((sum, c) => sum + c.correctCount, 0);
      const attemptedCount = Math.max(mSubj?.attempted ?? 0, qSubj?.attempted ?? 0, chapAttemptSum);
      const correctCount = Math.max(mSubj?.correct ?? 0, qSubj?.correct ?? 0, chapCorrectSum);
      const accuracy = attemptedCount > 0 ? round1((correctCount / attemptedCount) * 100) : null;
      const completedChapters = realChapters.filter(
        (c) => c.masteryLevel === 'PROFICIENT' || c.masteryLevel === 'MASTERED',
      ).length;

      return {
        id: s.subjectId,
        slug: s.slug,
        nameEn: s.nameEn,
        nameHi: s.nameHi,
        questionCount: subjectCounts.get(s.subjectId) ?? 0,
        attemptedCount,
        correctCount,
        accuracy,
        mistakeCount: mistakeBySubject.get(s.subjectId) ?? 0,
        completedChapters,
        totalChapters: realChapters.length,
        chapters: realChapters,
      };
    });

    // Aggregate PYQ facets strictly from QuestionSource rows
    const uniquePyqIds = new Set<string>();
    const yearQuestions = new Map<number, Set<string>>();
    const paperQuestions = new Map<string, Set<string>>();
    const shiftSet = new Set<string>();
    for (const src of pyqSources) {
      uniquePyqIds.add(src.questionId);
      if (src.examYear != null) {
        const set = yearQuestions.get(src.examYear) ?? new Set<string>();
        set.add(src.questionId);
        yearQuestions.set(src.examYear, set);
      }
      if (src.paperName?.trim()) {
        const cleanPaper = src.paperName.trim();
        const set = paperQuestions.get(cleanPaper) ?? new Set<string>();
        set.add(src.questionId);
        paperQuestions.set(cleanPaper, set);
      }
      if (src.shiftLabel?.trim()) {
        shiftSet.add(src.shiftLabel.trim());
      }
    }

    const years: ExamHubPyqFacetYear[] = [...yearQuestions.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([year, qSet]) => ({
        year,
        questionCount: qSet.size,
        attemptedCount: userId ? [...qSet].filter((qid) => attemptedByQ.has(qid)).length : 0,
      }));

    const papers: ExamHubPyqFacetPaper[] = [...paperQuestions.entries()]
      .map(([paperName, qSet]) => ({ paperName, questionCount: qSet.size }))
      .sort((a, b) => b.questionCount - a.questionCount || a.paperName.localeCompare(b.paperName));

    const shifts = [...shiftSet].sort((a, b) => a.localeCompare(b));

    // Aggregate honest top-level stats
    const totalAttemptedQuestions =
      attemptedByQ.size > 0
        ? attemptedByQ.size
        : syllabus.reduce((sum, s) => sum + s.attemptedCount, 0);
    const totalCorrectQuestions =
      attemptedByQ.size > 0
        ? [...attemptedByQ.values()].filter((v) => v.isCorrect).length
        : syllabus.reduce((sum, s) => sum + s.correctCount, 0);
    const overallAccuracy =
      totalAttemptedQuestions > 0 ? round1((totalCorrectQuestions / totalAttemptedQuestions) * 100) : null;
    const unresolvedMistakes = userNotebooks.length;

    // Build honest insights (empty/hasData=false when unauthenticated or zero data)
    const weakChapters = userId
      ? allChapterSnapshots
          .filter((c) => !c.isSynthetic && ((c.attemptedCount > 0 && c.accuracy !== null && c.accuracy < 65) || c.mistakeCount > 0))
          .sort((a, b) => (a.accuracy ?? 100) - (b.accuracy ?? 100) || b.mistakeCount - a.mistakeCount)
          .slice(0, 5)
          .map(({ chapterId, nameEn, nameHi, subjectNameEn, accuracy, attemptedCount, mistakeCount }) => ({
            chapterId,
            nameEn,
            nameHi,
            subjectNameEn,
            accuracy,
            attemptedCount,
            mistakeCount,
          }))
      : [];
    const weakSet = new Set(weakChapters.map((w) => w.chapterId));
    const strongChapters = userId
      ? allChapterSnapshots
          .filter(
            (c) =>
              !c.isSynthetic &&
              !weakSet.has(c.chapterId) &&
              c.attemptedCount >= 2 &&
              c.accuracy !== null &&
              c.accuracy >= 75,
          )
          .sort((a, b) => (b.accuracy ?? 0) - (a.accuracy ?? 0) || b.attemptedCount - a.attemptedCount)
          .slice(0, 5)
          .map(({ chapterId, nameEn, nameHi, subjectNameEn, accuracy, attemptedCount }) => ({
            chapterId,
            nameEn,
            nameHi,
            subjectNameEn,
            accuracy,
            attemptedCount,
          }))
      : [];

    const hasInsightsData = Boolean(
      userId &&
        (totalAttemptedQuestions > 0 ||
          unresolvedMistakes > 0 ||
          weakChapters.length > 0 ||
          strongChapters.length > 0),
    );

    let resumePractice: ExamHubDto['insights']['resumePractice'] = null;
    if (userId && hasInsightsData) {
      if (weakChapters.length > 0) {
        const wSnap = allChapterSnapshots.find((c) => c.chapterId === weakChapters[0].chapterId);
        resumePractice = {
          subjectId: wSnap?.subjectId ?? null,
          chapterId: weakChapters[0].chapterId,
          labelEn: `Strengthen ${weakChapters[0].nameEn}`,
          labelHi: weakChapters[0].nameHi ? `${weakChapters[0].nameHi} का अभ्यास करें` : null,
        };
      } else if (lastSession?.subjectId) {
        const subj = syllabus.find((s) => s.id === lastSession.subjectId);
        if (subj) {
          resumePractice = {
            subjectId: subj.id,
            chapterId: lastSession.chapterId ?? null,
            labelEn: `Continue ${subj.nameEn}`,
            labelHi: subj.nameHi ? `${subj.nameHi} जारी रखें` : null,
          };
        }
      }
    }

    const minBattleQuestions = Math.max(3, competeFormatsCfg?.minApprovedQuestionsRequired ?? 5);
    const quizBattleEnabled = Boolean(
      (flagsCfg?.duels ?? true) &&
        (competeHubCfg?.enabled ?? true) &&
        (competeHubCfg?.modeVisibility?.quiz_battle ?? true) &&
        eligibleDuelQuestionsCount >= minBattleQuestions,
    );

    const banners: BannerDto[] = bannersRaw.map(toBannerDto);
    const exactPyqCount = pyqSources.length === 10000
      ? await this.prisma.question.count({ where: { AND: [PUBLISHED_QUESTION_WHERE, { sources: { some: { examSlug: exam.slug } } }] } })
      : uniquePyqIds.size;

    return {
      exam: {
        id: exam.id,
        slug: exam.slug,
        nameEn: exam.nameEn,
        nameHi: exam.nameHi,
        category: exam.category,
        icon: exam.icon,
        color: exam.color,
        taglineEn: exam.taglineEn ?? null,
        taglineHi: exam.taglineHi ?? null,
        descriptionEn: exam.descriptionEn ?? null,
        descriptionHi: exam.descriptionHi ?? null,
        imageUrl: exam.imageUrl ?? null,
        heroColor: exam.heroColor ?? null,
        featured: Boolean(exam.featured),
        hubConfig,
      },
      userFollowing: Boolean(userExamRow),
      stats: {
        totalQuestions,
        pyqCount: exactPyqCount,
        seriesCount: series.length,
        freeSeriesCount: series.filter((s) => s.pricePaise === 0).length,
        attemptedQuestions: totalAttemptedQuestions,
        accuracy: overallAccuracy,
        unresolvedMistakes,
      },
      syllabus,
      series,
      pyqFacets: { years, papers, shifts },
      competitions: {
        tournaments,
        stakeCategories,
        quizBattleEnabled,
        quizBattleMinQuestions: minBattleQuestions,
      },
      insights: {
        hasData: hasInsightsData,
        weakChapters,
        strongChapters,
        recentMistakesCount: userId ? unresolvedMistakes : 0,
        pendingRevisionCount: userId ? pendingRevisionCount : 0,
        resumePractice,
      },
      banners,
      serverNow: now.toISOString(),
    };
  }

  async getExamPyqs(
    slug: string,
    query: ExamHubPyqsQueryInput,
    userId?: string,
    forPractice = false,
  ): Promise<ExamHubPyqsPageDto> {
    const exam = await this.prisma.exam.findUnique({ where: { slug } });
    if (!exam || !exam.active) {
      throw new NotFoundException('Exam not found');
    }

    const hubConfig = parseExamHubConfig(exam.hubConfig);
    if (hubConfig.published === false || !hubConfig.enabledModules.includes('PYQ')) {
      throw new NotFoundException('Past questions are unavailable for this exam');
    }
    const paging = parsePaging(query.page, query.pageSize, { defaultSize: 20, maxSize: 50 });

    const sourceMatch: Prisma.QuestionSourceWhereInput = {
      examSlug: exam.slug,
      ...(query.year !== undefined && { examYear: query.year }),
      ...(query.paperName?.trim() && { paperName: { contains: query.paperName.trim(), mode: 'insensitive' } }),
      ...(query.shiftLabel?.trim() && { shiftLabel: { contains: query.shiftLabel.trim(), mode: 'insensitive' } }),
    };

    const userAttemptData = userId
      ? await this.loadUserAttemptedMap(userId, buildExamScopeWhere(exam.id))
      : null;
    const attemptedByQ = userAttemptData?.attemptedByQ ?? new Map<string, UserAttemptSummary>();
    const unreleasedAttemptQIds = userAttemptData?.unreleasedAttemptQIds ?? new Set<string>();

    const andClauses: Prisma.QuestionWhereInput[] = [
      PUBLISHED_QUESTION_WHERE,
      { sources: { some: sourceMatch } },
    ];
    if (forPractice && unreleasedAttemptQIds.size) andClauses.push({ id: { notIn: [...unreleasedAttemptQIds] } });
    if (query.subjectId) andClauses.push({ subjectId: query.subjectId });
    if (query.chapterId) andClauses.push({ chapterId: query.chapterId });
    if (query.topicId) andClauses.push({ topicId: query.topicId });
    if (query.difficulty) andClauses.push({ difficulty: query.difficulty });
    if (query.q?.trim()) {
      const term = query.q.trim();
      andClauses.push({
        OR: [
          { textEn: { contains: term, mode: 'insensitive' } },
          { textHi: { contains: term, mode: 'insensitive' } },
          { refId: { contains: term, mode: 'insensitive' } },
        ],
      });
    }

    const status = query.attemptStatus ?? 'ALL';
    if (status === 'ATTEMPTED') {
      if (!userId || attemptedByQ.size === 0) {
        andClauses.push({ id: { in: [] } });
      } else {
        andClauses.push({ id: { in: [...attemptedByQ.keys()] } });
      }
    } else if (status === 'INCORRECT') {
      const wrongIds = [...attemptedByQ.entries()].filter(([, v]) => !v.isCorrect).map(([id]) => id);
      if (!userId || wrongIds.length === 0) {
        andClauses.push({ id: { in: [] } });
      } else {
        andClauses.push({ id: { in: wrongIds } });
      }
    } else if (status === 'UNATTEMPTED' && userId && attemptedByQ.size > 0) {
      andClauses.push({ id: { notIn: [...attemptedByQ.keys()] } });
    }

    const where: Prisma.QuestionWhereInput = { AND: andClauses };

    const [rows, total, facetSourceRows] = await Promise.all([
      this.prisma.question.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: paging.skip,
        take: paging.take,
        include: {
          options: { orderBy: { sortOrder: 'asc' } },
          subject: { select: { id: true, nameEn: true, nameHi: true } },
          chapter: { select: { id: true, nameEn: true } },
          topic: { select: { id: true, nameEn: true } },
          passage: true,
          sources: {
            where: sourceMatch,
            orderBy: [{ examYear: 'desc' }, { createdAt: 'asc' }],
            take: 1,
          },
        },
      }),
      this.prisma.question.count({ where }),
      forPractice ? [] : this.prisma.questionSource
        ?.findMany?.({
          where: { examSlug: exam.slug, question: PUBLISHED_QUESTION_WHERE },
          select: {
            examYear: true,
            paperName: true,
            shiftLabel: true,
            question: { select: { subject: { select: { id: true, nameEn: true, nameHi: true } } } },
          },
          take: 5000,
        })
        .catch(() => []) ?? Promise.resolve([]),
    ]);

    const qIds = rows.map((r) => r.id);
    const notebookRows =
      !forPractice && userId && qIds.length && this.prisma.notebookEntry?.findMany
        ? await this.prisma.notebookEntry
            .findMany({ where: { userId, questionId: { in: qIds }, dismissedAt: null }, select: { questionId: true } })
            .catch(() => [])
        : [];
    const notebookSet = new Set(notebookRows.map((n) => n.questionId));

    const items: ExamHubPyqItemDto[] = rows.map((q) => {
      const topSource = q.sources?.[0];
      const attempt = userId ? attemptedByQ.get(q.id) : undefined;
      const attemptStatus: ExamHubPyqItemDto['attemptStatus'] = !attempt
        ? 'UNATTEMPTED'
        : attempt.isCorrect
          ? 'CORRECT'
          : 'INCORRECT';
      // Never expose solution details for a question currently inside an unreleased attempt for this user.
      const hideSolution = unreleasedAttemptQIds.has(q.id);
      const passage: QuestionPassageDto | null = q.passage
        ? {
            id: q.passage.id,
            refId: q.passage.refId ?? null,
            titleEn: q.passage.titleEn ?? null,
            titleHi: q.passage.titleHi ?? null,
            bodyEn: q.passage.bodyEn,
            bodyHi: q.passage.bodyHi ?? null,
            contentBlocks: parseContentBlocks(q.passage.contentBlocks),
            contentBlocksHi: parseContentBlocks(q.passage.contentBlocksHi),
            subjectId: q.passage.subjectId ?? null,
          }
        : null;

      return {
        id: q.id,
        type: q.type,
        difficulty: q.difficulty,
        textEn: q.textEn,
        textHi: q.textHi ?? null,
        imageUrl: q.imageUrl ?? null,
        contentBlocks: parseContentBlocks(q.contentBlocks),
        passage,
        options: (q.options ?? []).map((o) => ({
          label: o.label,
          textEn: o.textEn,
          textHi: o.textHi ?? null,
          imageUrl: o.imageUrl ?? null,
          contentBlocks: parseContentBlocks(o.contentBlocks),
        })),
        marks: q.marks,
        negativeMarks: q.negativeMarks,
        examYear: topSource?.examYear ?? null,
        paperName: topSource?.paperName ?? null,
        shiftLabel: topSource?.shiftLabel ?? null,
        subjectNameEn: q.subject?.nameEn ?? '',
        subjectNameHi: q.subject?.nameHi ?? null,
        chapterNameEn: q.chapter?.nameEn ?? null,
        topicNameEn: q.topic?.nameEn ?? null,
        attemptStatus,
        solutionEn: hideSolution ? null : (q.solutionEn ?? null),
        solutionHi: hideSolution ? null : (q.solutionHi ?? null),
        solutionImageUrl: hideSolution ? null : (q.solutionImageUrl ?? null),
        solutionBlocks: hideSolution ? null : parseContentBlocks(q.solutionBlocks),
        solutionDetails: hideSolution ? null : parseSolutionDetails(q.solutionDetails),
        inNotebook: userId ? notebookSet.has(q.id) : false,
      };
    });

    const yearSet = new Set<number>();
    const paperSet = new Set<string>();
    const shiftSet = new Set<string>();
    const subjectMap = new Map<string, { id: string; nameEn: string; nameHi: string | null }>();
    for (const r of facetSourceRows) {
      if (r.examYear != null) yearSet.add(r.examYear);
      if (r.paperName?.trim()) paperSet.add(r.paperName.trim());
      if (r.shiftLabel?.trim()) shiftSet.add(r.shiftLabel.trim());
      const subj = r.question?.subject;
      if (subj && !subjectMap.has(subj.id)) subjectMap.set(subj.id, subj);
    }

    return {
      items,
      total,
      page: paging.page,
      pageSize: paging.pageSize,
      facets: {
        years: [...yearSet].sort((a, b) => b - a),
        papers: [...paperSet].sort((a, b) => a.localeCompare(b)),
        shifts: [...shiftSet].sort((a, b) => a.localeCompare(b)),
        subjects: [...subjectMap.values()].sort((a, b) => a.nameEn.localeCompare(b.nameEn)),
      },
    };
  }

  async toggleFollowExam(
    slug: string,
    userId: string,
    following?: boolean,
  ): Promise<{ followed: boolean; userExamIds: string[] }> {
    const exam = await this.prisma.exam.findUnique({ where: { slug }, select: { id: true, active: true } });
    if (!exam || !exam.active) {
      throw new NotFoundException('Exam not found');
    }

    const existing = await this.prisma.userExam.findUnique({
      where: { userId_examId: { userId, examId: exam.id } },
    });
    const nextFollowed = following !== undefined ? following : !existing;

    if (nextFollowed && !existing) {
      await this.prisma.userExam.upsert({
        where: { userId_examId: { userId, examId: exam.id } },
        create: { userId, examId: exam.id },
        update: {},
      });
    } else if (!nextFollowed && existing) {
      await this.prisma.userExam.deleteMany({ where: { userId, examId: exam.id } });
    }

    const rows = await this.prisma.userExam.findMany({
      where: { userId },
      select: { examId: true },
    });
    return {
      followed: nextFollowed,
      userExamIds: rows.map((r) => r.examId),
    };
  }
}
