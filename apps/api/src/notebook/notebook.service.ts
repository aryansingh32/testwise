import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma, type NotebookEntryStatus, type NotebookSourceMode } from '@prisma/client';
import {
  CONFIG_REGISTRY,
  type ConfigValue,
  type ContentBlock,
  type MistakeCategory,
  type MistakeSourceMode,
  type MultiSelectPolicy,
  type NotebookChapterDto,
  type NotebookEntryCreateInput,
  type NotebookEntryDto,
  type NotebookEntryPatchInput,
  type NotebookListResponseDto,
  type NotebookOccurrenceDto,
  type NotebookPracticeCreateInput,
  type NotebookReattemptInput,
  type PracticeSessionDto,
  type QuestionPassageDto,
} from '@testwise/shared';
import { AppConfigService } from '../app-config/app-config.service';
import { parsePaging } from '../common/pagination';
import { PrismaService } from '../common/prisma.service';
import {
  buildMasteryScopeKey,
  computeMasteryUpdate,
  extractTargetNumeric,
  gradeQuestionAnswer,
  parseAnswerSpec,
  parseContentBlocks,
  parseSolutionDetails,
  PUBLISHED_QUESTION_WHERE,
  round1,
} from '../practice/intelligence.service';
import { PracticeService } from '../practice/practice.service';
import {
  isAttemptAnswerKeyReleased,
  isMyDuelAnswer,
  mapAttemptToNotebookSource,
  mapDuelToNotebookSource,
  mapPracticeModeToNotebookSource,
  NOTEBOOK_SOURCE_LABELS,
  upsertNotebookMistakeBatch,
  type DiscoveredNotebookOccurrence,
  type QuestionTaxonomyMeta,
} from './notebook-sync.helper';

export const NOTEBOOK_ENTRY_INCLUDE = {
  exam: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
  occurrences: { orderBy: { occurredAt: 'desc' as const }, take: 25 },
  question: {
    include: {
      exam: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
      subject: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
      chapter: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
      topic: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
      options: { orderBy: { sortOrder: 'asc' as const } },
      passage: true,
    },
  },
} satisfies Prisma.NotebookEntryInclude;

export type HydratedNotebookEntry = Prisma.NotebookEntryGetPayload<{
  include: typeof NOTEBOOK_ENTRY_INCLUDE;
}>;

export interface NotebookListQuery {
  chapterKey?: string;
  sourceMode?: MistakeSourceMode;
  examId?: string;
  subjectId?: string;
  chapterId?: string;
  topicId?: string;
  status?: NotebookEntryStatus;
  needsRevision?: boolean;
  bookmarked?: boolean;
  highlighted?: boolean;
  withNotes?: boolean;
  customSection?: string;
  tag?: string;
  search?: string;
  q?: string;
  sort?: 'recent' | 'wrong_count' | 'oldest' | 'difficulty';
  page?: number;
  pageSize?: number;
  limit?: number;
  cursor?: string;
  sync?: boolean;
}

export function buildNotebookEntryWhere(
  userId: string,
  filters: {
    chapterKey?: string | null;
    sourceMode?: MistakeSourceMode | null;
    examId?: string | null;
    subjectId?: string | null;
    chapterId?: string | null;
    topicId?: string | null;
    status?: NotebookEntryStatus | null;
    needsRevision?: boolean;
    bookmarked?: boolean;
    highlighted?: boolean;
    withNotes?: boolean;
    customSection?: string | null;
    tag?: string | null;
    search?: string | null;
    entryIds?: string[];
    blockedQuestionIds?: ReadonlySet<string>;
  },
): Prisma.NotebookEntryWhereInput {
  const clauses: Prisma.NotebookEntryWhereInput[] = [{ userId, dismissedAt: null }];
  if (filters.blockedQuestionIds?.size) clauses.push({ questionId: { notIn: [...filters.blockedQuestionIds] } });

  if (filters.entryIds?.length) {
    clauses.push({ id: { in: filters.entryIds } });
  }

  const ck = filters.chapterKey?.trim();
  if (ck && ck !== 'all') {
    if (ck === 'bookmarks') {
      clauses.push({ bookmarked: true });
    } else if (ck.startsWith('exam:')) {
      clauses.push({ examId: ck.slice(5) });
    } else if (ck.startsWith('source:')) {
      const mode = ck.slice(7) as NotebookSourceMode;
      clauses.push({
        OR: [{ sourceMode: mode }, { occurrences: { some: { sourceMode: mode } } }],
      });
    } else if (ck.startsWith('custom:')) {
      clauses.push({ customSection: ck.slice(7) });
    } else {
      clauses.push({ chapterKey: ck });
    }
  }

  if (filters.sourceMode) {
    const mode = filters.sourceMode as NotebookSourceMode;
    clauses.push({
      OR: [{ sourceMode: mode }, { occurrences: { some: { sourceMode: mode } } }],
    });
  }
  if (filters.examId) clauses.push({ examId: filters.examId });
  if (filters.subjectId) clauses.push({ subjectId: filters.subjectId });
  if (filters.chapterId) clauses.push({ chapterId: filters.chapterId });
  if (filters.topicId) clauses.push({ topicId: filters.topicId });

  if (filters.status) {
    clauses.push({ status: filters.status });
  } else if (filters.needsRevision) {
    clauses.push({ status: { in: ['UNRESOLVED', 'NEEDS_REVIEW'] } });
  }

  if (filters.bookmarked) clauses.push({ bookmarked: true });
  if (filters.highlighted) clauses.push({ highlighted: true });
  if (filters.withNotes) {
    clauses.push({ AND: [{ personalNote: { not: null } }, { personalNote: { not: '' } }] });
  }
  if (filters.customSection) clauses.push({ customSection: filters.customSection });
  if (filters.tag) clauses.push({ tags: { has: filters.tag } });

  const search = filters.search?.trim();
  if (search) {
    clauses.push({
      OR: [
        { personalNote: { contains: search, mode: 'insensitive' } },
        { customSection: { contains: search, mode: 'insensitive' } },
        { tags: { has: search } },
        { question: { textEn: { contains: search, mode: 'insensitive' } } },
        { question: { textHi: { contains: search, mode: 'insensitive' } } },
        { question: { refId: { contains: search, mode: 'insensitive' } } },
      ],
    });
  }

  return clauses.length === 1 ? clauses[0] : { AND: clauses };
}

export function mapNotebookEntryDto(row: HydratedNotebookEntry): NotebookEntryDto {
  const q = row.question;
  const effectiveExam = row.exam ?? q.exam ?? null;
  const spec = parseAnswerSpec(q.answerSpec);
  let correctLabels: string[] | null = q.type === 'NUMERIC' ? null : (q.correctLabels ?? []);
  let correctNumeric: number | null = q.type === 'NUMERIC' ? (q.correctNumeric ?? null) : null;
  if (spec) {
    if (spec.kind === 'SINGLE') correctLabels = [spec.correctLabel];
    else if (spec.kind === 'MULTI') correctLabels = spec.correctLabels;
    else correctNumeric = extractTargetNumeric(spec, q.correctNumeric);
  }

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

  const occurrences: NotebookOccurrenceDto[] = (row.occurrences ?? []).map((o) => ({
    id: o.id,
    sourceMode: o.sourceMode,
    sourceLabelEn: o.sourceLabelEn,
    sourceLabelHi: o.sourceLabelHi ?? null,
    selectedLabels: o.selectedLabels ?? [],
    numericValue: o.numericValue ?? null,
    isCorrect: o.isCorrect,
    mistakeCategory: (o.mistakeCategory ?? null) as MistakeCategory | null,
    occurredAt: new Date(o.occurredAt).toISOString(),
  }));

  const latestWrong = occurrences.find((o) => !o.isCorrect) ?? occurrences[0] ?? null;

  return {
    id: row.id,
    questionId: row.questionId,
    chapterKey: row.chapterKey,
    customSection: row.customSection ?? null,
    sourceMode: row.sourceMode,
    examId: row.examId ?? effectiveExam?.id ?? null,
    examSlug: effectiveExam?.slug ?? null,
    examNameEn: effectiveExam?.nameEn ?? null,
    examNameHi: effectiveExam?.nameHi ?? null,
    subjectId: row.subjectId ?? q.subjectId ?? null,
    subjectNameEn: q.subject?.nameEn ?? null,
    subjectNameHi: q.subject?.nameHi ?? null,
    chapterId: row.chapterId ?? q.chapterId ?? null,
    chapterNameEn: q.chapter?.nameEn ?? null,
    chapterNameHi: q.chapter?.nameHi ?? null,
    topicId: row.topicId ?? q.topicId ?? null,
    topicNameEn: q.topic?.nameEn ?? null,
    topicNameHi: q.topic?.nameHi ?? null,
    difficulty: q.difficulty,
    type: q.type,
    mistakeCategory: (row.mistakeCategory ?? null) as MistakeCategory | null,
    status: row.status,
    bookmarked: row.bookmarked,
    highlighted: row.highlighted,
    personalNote: row.personalNote ?? null,
    tags: row.tags ?? [],
    wrongCount: row.wrongCount,
    reattemptCount: row.reattemptCount,
    reattemptCorrectCount: row.reattemptCorrectCount,
    lastWrongAt: new Date(row.lastWrongAt).toISOString(),
    lastReviewedAt: row.lastReviewedAt ? new Date(row.lastReviewedAt).toISOString() : null,
    masteredAt: row.masteredAt ? new Date(row.masteredAt).toISOString() : null,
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
    correctLabels,
    correctNumeric,
    answerSpec: spec,
    solutionEn: q.solutionEn ?? null,
    solutionHi: q.solutionHi ?? null,
    solutionImageUrl: q.solutionImageUrl ?? null,
    solutionBlocks: parseContentBlocks(q.solutionBlocks),
    solutionDetails: parseSolutionDetails(q.solutionDetails),
    lastSelectedLabels: latestWrong?.selectedLabels ?? [],
    lastNumericValue: latestWrong?.numericValue ?? null,
    canReattempt: true,
    occurrences,
  };
}

@Injectable()
export class NotebookService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    @Optional() private readonly practice?: PracticeService,
  ) {}

  async getConfig(): Promise<ConfigValue<'notebook.config'>> {
    try {
      const cfg = await this.config.get('notebook.config');
      if (cfg) return cfg;
    } catch {
      // fall through to shared registry default
    }
    return CONFIG_REGISTRY['notebook.config'].default as ConfigValue<'notebook.config'>;
  }

  private async assertEnabled(): Promise<ConfigValue<'notebook.config'>> {
    const cfg = await this.getConfig();
    if (!cfg.enabled) {
      throw new ForbiddenException('Mistakes Notebook is currently disabled');
    }
    return cfg;
  }

  private async getMultiSelectPolicy(): Promise<MultiSelectPolicy> {
    try {
      const cfg = await this.config.get('results.policy');
      return cfg?.multiSelectScoring ?? 'ALL_OR_NOTHING';
    } catch {
      return 'ALL_OR_NOTHING';
    }
  }

  /**
   * Finds question IDs belonging to any open or unreleased Attempt for `userId`
   * so manual bookmarks/entries can never leak unreleased tournament/test keys.
   */
  async getBlockedAttemptQuestionIds(userId: string): Promise<Set<string>> {
    const blocked = new Set<string>();
    const [attempts, examSessions] = await Promise.all([
      this.prisma.attempt?.findMany?.({
        where: {
          userId,
          OR: [
            { status: 'IN_PROGRESS' },
            { tournamentId: { not: null } },
            { test: { answerKeyPolicy: 'NEVER' } },
          ],
        },
        orderBy: { startedAt: 'desc' },
        select: {
          status: true,
          tournamentId: true,
          test: {
            select: {
              answerKeyPolicy: true,
              questions: { select: { questionId: true } },
            },
          },
          tournament: { select: { status: true, endsAt: true } },
        },
      }) ?? Promise.resolve([]),
      this.prisma.practiceSession?.findMany?.({
        where: { userId, mode: 'EXAM', status: 'IN_PROGRESS' },
        select: { questionIds: true },
        take: 25,
      }) ?? Promise.resolve([]),
    ]);

    for (const a of attempts) {
      const openOrLocked =
        a.status === 'IN_PROGRESS' ||
        !isAttemptAnswerKeyReleased(a, a.test?.answerKeyPolicy ?? 'ON_SUBMIT');
      if (!openOrLocked) continue;
      for (const tq of a.test?.questions ?? []) {
        blocked.add(tq.questionId);
      }
    }
    for (const s of examSessions) {
      for (const qId of s?.questionIds ?? []) {
        if (qId) blocked.add(qId);
      }
    }
    return blocked;
  }

  /**
   * Idempotently discovers and reconciles mistakes & bookmarks from Practice, released Attempts,
   * Quiz Battles, Stake Duels (including 2v2/3v3/4v4 teammates), and Bookmarks into canonical
   * `NotebookEntry` + `NotebookOccurrence` records.
   */
  async syncUserNotebook(userId: string): Promise<{
    synced: boolean;
    entriesCreated: number;
    occurrencesAdded: number;
  }> {
    await this.assertEnabled();
    if (!this.prisma.notebookEntry || !this.prisma.notebookOccurrence) {
      return { synced: false, entriesCreated: 0, occurrencesAdded: 0 };
    }

    const [practiceWrong, attemptWrong, duelWrong, bookmarks, blockedAttemptQIds] = await Promise.all([
      this.prisma.practiceAnswer?.findMany?.({
        where: {
          userId,
          isCorrect: false,
          session: { OR: [{ mode: { not: 'EXAM' } }, { status: 'COMPLETED' }] },
        },
        orderBy: { answeredAt: 'desc' },
        take: 400,
        select: {
          id: true,
          questionId: true,
          selectedLabels: true,
          numericValue: true,
          mistakeCategory: true,
          answeredAt: true,
          session: { select: { id: true, mode: true, titleEn: true, titleHi: true, examId: true } },
        },
      }) ?? Promise.resolve([]),
      this.prisma.attemptAnswer?.findMany?.({
        where: {
          isCorrect: false,
          attempt: { userId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } },
        },
        orderBy: { updatedAt: 'desc' },
        take: 400,
        select: {
          id: true,
          questionId: true,
          selectedLabels: true,
          numericValue: true,
          updatedAt: true,
          attempt: {
            select: {
              id: true,
              tournamentId: true,
              submittedAt: true,
              test: {
                select: {
                  id: true,
                  titleEn: true,
                  titleHi: true,
                  examId: true,
                  kind: true,
                  answerKeyPolicy: true,
                  series: { select: { seriesId: true }, take: 1 },
                },
              },
              tournament: {
                select: { status: true, endsAt: true, titleEn: true, titleHi: true, examId: true },
              },
            },
          },
        },
      }) ?? Promise.resolve([]),
      this.prisma.duelAnswer?.findMany?.({
        where: {
          isCorrect: false,
          duel: { status: 'FINISHED' },
          OR: [
            { userId },
            {
              userId: null,
              duel: {
                OR: [
                  { playerAId: userId },
                  { playerBId: userId },
                  { participants: { some: { userId } } },
                ],
              },
            },
          ],
        },
        orderBy: { createdAt: 'desc' },
        take: 400,
        select: {
          id: true,
          side: true,
          userId: true,
          playerKey: true,
          questionIndex: true,
          questionId: true,
          selectedLabels: true,
          numericValue: true,
          mistakeCategory: true,
          createdAt: true,
          duel: {
            select: {
              id: true,
              mode: true,
              teamSize: true,
              examId: true,
              playerAId: true,
              playerBId: true,
              questionSnapshots: true,
              paper: true,
              finishedAt: true,
              subject: { select: { nameEn: true, nameHi: true } },
            },
          },
        },
      }) ?? Promise.resolve([]),
      this.prisma.userQuestionBookmark?.findMany?.({
        where: { userId },
        orderBy: { updatedAt: 'desc' },
        take: 300,
        select: { id: true, questionId: true, note: true, createdAt: true, updatedAt: true },
      }) ?? Promise.resolve([]),
      this.getBlockedAttemptQuestionIds(userId),
    ]);

    const discovered: DiscoveredNotebookOccurrence[] = [];
    const legitimatelyEncounteredQIds = new Set<string>();

    for (const pa of practiceWrong) {
      if (!pa.questionId) continue;
      legitimatelyEncounteredQIds.add(pa.questionId);
      const sourceMode = mapPracticeModeToNotebookSource(pa.session?.mode);
      const fallback = NOTEBOOK_SOURCE_LABELS[sourceMode];
      discovered.push({
        questionId: pa.questionId,
        sourceType: 'PRACTICE_ANSWER',
        sourceRefId: pa.id,
        sourceMode,
        sourceLabelEn: pa.session?.titleEn || fallback.en,
        sourceLabelHi: pa.session?.titleHi ?? fallback.hi,
        examId: pa.session?.examId ?? null,
        selectedLabels: pa.selectedLabels ?? [],
        numericValue: pa.numericValue ?? null,
        isCorrect: false,
        mistakeCategory: pa.mistakeCategory ?? null,
        occurredAt: pa.answeredAt ? new Date(pa.answeredAt) : new Date(),
      });
    }

    for (const aa of attemptWrong) {
      if (!aa.questionId || !aa.attempt?.test) continue;
      if (!isAttemptAnswerKeyReleased(aa.attempt, aa.attempt.test.answerKeyPolicy)) continue;
      legitimatelyEncounteredQIds.add(aa.questionId);
      const sourceMode = mapAttemptToNotebookSource({
        tournamentId: aa.attempt.tournamentId,
        testKind: aa.attempt.test.kind,
        hasSeries: (aa.attempt.test.series?.length ?? 0) > 0,
      });
      const fallback = NOTEBOOK_SOURCE_LABELS[sourceMode];
      discovered.push({
        questionId: aa.questionId,
        sourceType: 'ATTEMPT_ANSWER',
        sourceRefId: aa.id,
        sourceMode,
        sourceLabelEn: aa.attempt.tournament?.titleEn ?? aa.attempt.test.titleEn ?? fallback.en,
        sourceLabelHi: aa.attempt.tournament?.titleHi ?? aa.attempt.test.titleHi ?? fallback.hi,
        examId: aa.attempt.tournament?.examId ?? aa.attempt.test.examId ?? null,
        selectedLabels: aa.selectedLabels ?? [],
        numericValue: aa.numericValue ?? null,
        isCorrect: false,
        mistakeCategory: null,
        occurredAt: aa.attempt.submittedAt ? new Date(aa.attempt.submittedAt) : new Date(aa.updatedAt),
      });
    }

    for (const da of duelWrong) {
      if (!da.duel || !isMyDuelAnswer(da, userId)) continue;
      const snaps = (Array.isArray(da.duel.questionSnapshots) && da.duel.questionSnapshots.length > 0
        ? da.duel.questionSnapshots
        : Array.isArray(da.duel.paper)
          ? da.duel.paper
          : []) as Array<{ id?: string }>;
      const qId = da.questionId ?? snaps[da.questionIndex]?.id ?? null;
      if (!qId) continue;
      legitimatelyEncounteredQIds.add(qId);
      const sourceMode = mapDuelToNotebookSource(da.duel.mode);
      const base = NOTEBOOK_SOURCE_LABELS[sourceMode];
      const subEn = da.duel.subject?.nameEn;
      const subHi = da.duel.subject?.nameHi;
      discovered.push({
        questionId: qId,
        sourceType: 'DUEL_ANSWER',
        sourceRefId: da.id,
        sourceMode,
        sourceLabelEn: subEn ? `${base.en} · ${subEn}` : base.en,
        sourceLabelHi: subHi ? `${base.hi} · ${subHi}` : base.hi,
        examId: da.duel.examId ?? null,
        selectedLabels: da.selectedLabels ?? [],
        numericValue: da.numericValue ?? null,
        isCorrect: false,
        mistakeCategory: da.mistakeCategory ?? null,
        occurredAt: da.createdAt ? new Date(da.createdAt) : (da.duel.finishedAt ? new Date(da.duel.finishedAt) : new Date()),
      });
    }

    for (const bm of bookmarks) {
      if (!bm.questionId) continue;
      // Never sync a bookmark into Notebook if the question belongs to an open/unreleased test
      if (blockedAttemptQIds.has(bm.questionId) && !legitimatelyEncounteredQIds.has(bm.questionId)) {
        continue;
      }
      discovered.push({
        questionId: bm.questionId,
        sourceType: 'BOOKMARK',
        sourceRefId: bm.id,
        sourceMode: 'MANUAL',
        sourceLabelEn: NOTEBOOK_SOURCE_LABELS.MANUAL.en,
        sourceLabelHi: NOTEBOOK_SOURCE_LABELS.MANUAL.hi,
        examId: null,
        selectedLabels: [],
        numericValue: null,
        isCorrect: true,
        mistakeCategory: null,
        occurredAt: bm.createdAt ? new Date(bm.createdAt) : new Date(),
        bookmarkFlag: true,
        bookmarkNote: bm.note ?? null,
        bookmarkUpdatedAt: bm.updatedAt ? new Date(bm.updatedAt) : undefined,
      });
    }

    if (!discovered.length) {
      return { synced: true, entriesCreated: 0, occurrencesAdded: 0 };
    }

    // Validate question existence (and for bookmark-only entries, require PUBLISHED_QUESTION_WHERE)
    const candidateQIds = [...new Set(discovered.map((d) => d.questionId))];
    const qRows = await this.prisma.question.findMany({
      where: { id: { in: candidateQIds } },
      select: {
        id: true,
        examId: true,
        subjectId: true,
        chapterId: true,
        topicId: true,
        subtopicId: true,
        status: true,
        publishEligible: true,
      },
    });
    const qMetaMap = new Map<string, QuestionTaxonomyMeta>();
    for (const q of qRows) {
      const isPublished = q.status === 'APPROVED' && q.publishEligible === true;
      if (legitimatelyEncounteredQIds.has(q.id) || isPublished) {
        qMetaMap.set(q.id, q);
      }
    }

    const res = await upsertNotebookMistakeBatch(this.prisma, userId, discovered, qMetaMap);
    return { synced: true, ...res };
  }

  /**
   * Builds global stats, structured chapters TOC, and filter facets for `userId`.
   */
  private async buildSummaryMetadata(userId: string, blockedQuestionIds: ReadonlySet<string>) {
    const [allRows, stateRow] = await Promise.all([
      this.prisma.notebookEntry.findMany({
        where: buildNotebookEntryWhere(userId, { blockedQuestionIds }),
        select: {
          id: true,
          questionId: true,
          chapterKey: true,
          customSection: true,
          sourceMode: true,
          examId: true,
          subjectId: true,
          topicId: true,
          status: true,
          bookmarked: true,
          personalNote: true,
          tags: true,
          wrongCount: true,
          reattemptCount: true,
          reattemptCorrectCount: true,
          exam: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
          question: {
            select: {
              exam: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
              subject: { select: { id: true, nameEn: true, nameHi: true } },
              topic: { select: { id: true, subjectId: true, nameEn: true, nameHi: true } },
            },
          },
          occurrences: { select: { sourceMode: true } },
        },
      }),
      this.prisma.notebookUserState?.findUnique?.({ where: { userId } }) ?? Promise.resolve(null),
    ]);

    let unresolvedCount = 0;
    let needsReviewCount = 0;
    let masteredCount = 0;
    let bookmarkedCount = 0;
    let withNotesCount = 0;
    let totalOccurrences = 0;
    let totalReattempts = 0;
    let totalReattemptCorrect = 0;

    const examMap = new Map<
      string,
      {
        id: string;
        slug: string;
        nameEn: string;
        nameHi: string | null;
        count: number;
        unresolvedCount: number;
        masteredCount: number;
        subjects: Map<string, { id: string; nameEn: string; nameHi: string | null; count: number }>;
      }
    >();
    const subjectMap = new Map<string, { id: string; nameEn: string; nameHi: string | null; count: number }>();
    const topicMap = new Map<string, { id: string; subjectId: string; nameEn: string; nameHi: string | null; count: number }>();
    const tagSet = new Set<string>();
    const customSectionMap = new Map<string, { count: number; unresolvedCount: number; masteredCount: number }>();
    const sourceMap = new Map<
      MistakeSourceMode,
      {
        count: number;
        unresolvedCount: number;
        masteredCount: number;
        subjects: Map<string, { id: string; nameEn: string; nameHi: string | null; count: number }>;
      }
    >();
    const allSubjectsMap = new Map<string, { id: string; nameEn: string; nameHi: string | null; count: number }>();

    for (const row of allRows) {
      if (row.status === 'UNRESOLVED') unresolvedCount += 1;
      else if (row.status === 'NEEDS_REVIEW') needsReviewCount += 1;
      else if (row.status === 'MASTERED') masteredCount += 1;

      if (row.bookmarked) bookmarkedCount += 1;
      if (row.personalNote?.trim()) withNotesCount += 1;

      const occCount = row.occurrences?.length ? row.occurrences.length : Math.max(1, row.wrongCount);
      totalOccurrences += occCount;
      totalReattempts += row.reattemptCount ?? 0;
      totalReattemptCorrect += row.reattemptCorrectCount ?? 0;

      for (const t of row.tags ?? []) {
        if (t?.trim()) tagSet.add(t.trim());
      }

      if (row.customSection?.trim()) {
        const sec = row.customSection.trim();
        const cur = customSectionMap.get(sec) ?? { count: 0, unresolvedCount: 0, masteredCount: 0 };
        cur.count += 1;
        if (row.status !== 'MASTERED') cur.unresolvedCount += 1;
        else cur.masteredCount += 1;
        customSectionMap.set(sec, cur);
      }

      const sub = row.question?.subject;
      if (sub) {
        const curS = subjectMap.get(sub.id) ?? { id: sub.id, nameEn: sub.nameEn, nameHi: sub.nameHi ?? null, count: 0 };
        curS.count += 1;
        subjectMap.set(sub.id, curS);

        const curAll = allSubjectsMap.get(sub.id) ?? { id: sub.id, nameEn: sub.nameEn, nameHi: sub.nameHi ?? null, count: 0 };
        curAll.count += 1;
        allSubjectsMap.set(sub.id, curAll);
      }

      const tp = row.question?.topic;
      if (tp) {
        const curT = topicMap.get(tp.id) ?? {
          id: tp.id,
          subjectId: tp.subjectId,
          nameEn: tp.nameEn,
          nameHi: tp.nameHi ?? null,
          count: 0,
        };
        curT.count += 1;
        topicMap.set(tp.id, curT);
      }

      const exam = row.exam ?? row.question?.exam ?? null;
      if (exam) {
        const curE = examMap.get(exam.id) ?? {
          id: exam.id,
          slug: exam.slug,
          nameEn: exam.nameEn,
          nameHi: exam.nameHi ?? null,
          count: 0,
          unresolvedCount: 0,
          masteredCount: 0,
          subjects: new Map(),
        };
        curE.count += 1;
        if (row.status !== 'MASTERED') curE.unresolvedCount += 1;
        else curE.masteredCount += 1;
        if (sub) {
          const es = curE.subjects.get(sub.id) ?? { id: sub.id, nameEn: sub.nameEn, nameHi: sub.nameHi ?? null, count: 0 };
          es.count += 1;
          curE.subjects.set(sub.id, es);
        }
        examMap.set(exam.id, curE);
      }

      const modesForRow = new Set<MistakeSourceMode>([
        row.sourceMode as MistakeSourceMode,
        ...((row.occurrences ?? []).map((o) => o.sourceMode as MistakeSourceMode)),
      ]);
      for (const mode of modesForRow) {
        const curM = sourceMap.get(mode) ?? { count: 0, unresolvedCount: 0, masteredCount: 0, subjects: new Map() };
        curM.count += 1;
        if (row.status !== 'MASTERED') curM.unresolvedCount += 1;
        else curM.masteredCount += 1;
        if (sub) {
          const ms = curM.subjects.get(sub.id) ?? { id: sub.id, nameEn: sub.nameEn, nameHi: sub.nameHi ?? null, count: 0 };
          ms.count += 1;
          curM.subjects.set(sub.id, ms);
        }
        sourceMap.set(mode, curM);
      }
    }

    const chapters: NotebookChapterDto[] = [
      {
        chapterKey: 'all',
        kind: 'ALL',
        titleEn: 'All Mistakes',
        titleHi: 'सभी त्रुटियाँ',
        subtitleEn: 'Every tracked mistake & bookmark',
        entryCount: allRows.length,
        unresolvedCount: unresolvedCount + needsReviewCount,
        masteredCount,
        examId: null,
        sourceMode: null,
        subjects: [...allSubjectsMap.values()].sort((a, b) => b.count - a.count),
      },
    ];

    if (bookmarkedCount > 0) {
      chapters.push({
        chapterKey: 'bookmarks',
        kind: 'BOOKMARKS',
        titleEn: 'Bookmarked',
        titleHi: 'बुकमार्क किए गए',
        subtitleEn: 'Priority flagged questions',
        entryCount: bookmarkedCount,
        unresolvedCount: allRows.filter((r) => r.bookmarked && r.status !== 'MASTERED').length,
        masteredCount: allRows.filter((r) => r.bookmarked && r.status === 'MASTERED').length,
        examId: null,
        sourceMode: null,
        subjects: [],
      });
    }

    for (const exam of [...examMap.values()].sort((a, b) => b.count - a.count)) {
      chapters.push({
        chapterKey: `exam:${exam.id}`,
        kind: 'EXAM',
        titleEn: exam.nameEn,
        titleHi: exam.nameHi,
        subtitleEn: `${exam.count} question${exam.count === 1 ? '' : 's'}`,
        entryCount: exam.count,
        unresolvedCount: exam.unresolvedCount,
        masteredCount: exam.masteredCount,
        examId: exam.id,
        sourceMode: null,
        subjects: [...exam.subjects.values()].sort((a, b) => b.count - a.count),
      });
    }

    for (const [mode, agg] of [...sourceMap.entries()].sort((a, b) => b[1].count - a[1].count)) {
      const label = NOTEBOOK_SOURCE_LABELS[mode];
      chapters.push({
        chapterKey: `source:${mode}`,
        kind: 'SOURCE',
        titleEn: label.en,
        titleHi: label.hi,
        subtitleEn: `${agg.count} from ${label.en}`,
        entryCount: agg.count,
        unresolvedCount: agg.unresolvedCount,
        masteredCount: agg.masteredCount,
        examId: null,
        sourceMode: mode,
        subjects: [...agg.subjects.values()].sort((a, b) => b.count - a.count),
      });
    }

    for (const [sec, agg] of [...customSectionMap.entries()].sort((a, b) => b[1].count - a[1].count)) {
      chapters.push({
        chapterKey: `custom:${sec}`,
        kind: 'CUSTOM',
        titleEn: sec,
        titleHi: null,
        subtitleEn: 'Custom section',
        entryCount: agg.count,
        unresolvedCount: agg.unresolvedCount,
        masteredCount: agg.masteredCount,
        examId: null,
        sourceMode: null,
        subjects: [],
      });
    }

    return {
      stats: {
        totalEntries: allRows.length,
        unresolvedCount,
        needsReviewCount,
        masteredCount,
        bookmarkedCount,
        withNotesCount,
        totalOccurrences,
        reattemptAccuracy:
          totalReattempts > 0 ? round1((totalReattemptCorrect / totalReattempts) * 100) : null,
      },
      resumeState: {
        lastChapterKey: stateRow?.lastChapterKey ?? null,
        lastEntryId: stateRow?.lastEntryId ?? null,
        lastFilters:
          stateRow?.lastFilters && typeof stateRow.lastFilters === 'object' && !Array.isArray(stateRow.lastFilters)
            ? (stateRow.lastFilters as Record<string, unknown>)
            : null,
      },
      chapters,
      facets: {
        exams: [...examMap.values()]
          .map(({ id, slug, nameEn, nameHi, count }) => ({ id, slug, nameEn, nameHi, count }))
          .sort((a, b) => b.count - a.count),
        subjects: [...subjectMap.values()].sort((a, b) => b.count - a.count),
        topics: [...topicMap.values()].sort((a, b) => b.count - a.count),
        tags: [...tagSet].sort(),
        customSections: [...customSectionMap.keys()].sort(),
        sources: [...sourceMap.entries()]
          .map(([mode, agg]) => ({ mode, count: agg.count }))
          .sort((a, b) => b.count - a.count),
      },
    };
  }

  async getSummary(userId: string) {
    await this.assertEnabled();
    await this.syncUserNotebook(userId);
    return this.buildSummaryMetadata(userId, await this.getBlockedAttemptQuestionIds(userId));
  }

  async listNotebook(userId: string, query: NotebookListQuery = {}): Promise<NotebookListResponseDto> {
    await this.assertEnabled();
    if (query.sync !== false) {
      await this.syncUserNotebook(userId);
    }

    const paging = parsePaging(query.page, query.pageSize ?? query.limit, {
      defaultSize: 20,
      maxSize: 100,
    });

    const blockedQuestionIds = await this.getBlockedAttemptQuestionIds(userId);
    const where = buildNotebookEntryWhere(userId, {
      chapterKey: query.chapterKey,
      sourceMode: query.sourceMode,
      examId: query.examId,
      subjectId: query.subjectId,
      chapterId: query.chapterId,
      topicId: query.topicId,
      status: query.status,
      needsRevision: query.needsRevision,
      bookmarked: query.bookmarked,
      highlighted: query.highlighted,
      withNotes: query.withNotes,
      customSection: query.customSection,
      tag: query.tag,
      search: query.search ?? query.q,
      blockedQuestionIds,
    });

    const orderBy: Prisma.NotebookEntryOrderByWithRelationInput[] =
      query.sort === 'wrong_count'
        ? [{ wrongCount: 'desc' }, { lastWrongAt: 'desc' }]
        : query.sort === 'oldest'
          ? [{ lastWrongAt: 'asc' }]
          : query.sort === 'difficulty'
            ? [{ question: { difficulty: 'desc' } }, { lastWrongAt: 'desc' }]
            : [{ lastWrongAt: 'desc' }, { updatedAt: 'desc' }];

    const [summary, total, rows] = await Promise.all([
      this.buildSummaryMetadata(userId, blockedQuestionIds),
      this.prisma.notebookEntry.count({ where }),
      this.prisma.notebookEntry.findMany({
        where,
        include: NOTEBOOK_ENTRY_INCLUDE,
        orderBy,
        ...(query.cursor
          ? { cursor: { id: query.cursor }, skip: 1, take: paging.take }
          : { skip: paging.skip, take: paging.take }),
      }),
    ]);

    return {
      ...summary,
      entries: rows.map(mapNotebookEntryDto),
      total,
      page: paging.page,
      pageSize: paging.pageSize,
    };
  }

  async createManualEntry(userId: string, dto: NotebookEntryCreateInput): Promise<NotebookEntryDto> {
    const cfg = await this.assertEnabled();
    if (!cfg.allowManualSave) {
      throw new ForbiddenException('Manual saving to Notebook is disabled by admin');
    }
    if (dto.personalNote && !cfg.allowPersonalNotes) {
      throw new ForbiddenException('Personal notes are disabled by admin');
    }
    if (dto.customSection && !cfg.allowCustomSections) {
      throw new ForbiddenException('Custom sections are disabled by admin');
    }

    const question = await this.prisma.question.findUnique({
      where: { id: dto.questionId },
      select: {
        id: true,
        examId: true,
        subjectId: true,
        chapterId: true,
        topicId: true,
        subtopicId: true,
        status: true,
        publishEligible: true,
      },
    });
    if (!question) throw new NotFoundException('Question not found');

    const [blockedAttemptQIds, seenPractice, seenDuel, seenReleasedAttempt] = await Promise.all([
      this.getBlockedAttemptQuestionIds(userId),
      this.prisma.practiceAnswer?.findFirst?.({
        where: { userId, questionId: question.id },
        select: { id: true },
      }) ?? Promise.resolve(null),
      this.prisma.duelAnswer?.findFirst?.({
        where: {
          questionId: question.id,
          duel: { status: 'FINISHED' },
          OR: [{ userId }, { duel: { OR: [{ playerAId: userId }, { playerBId: userId }] } }],
        },
        select: { id: true },
      }) ?? Promise.resolve(null),
      this.prisma.attemptAnswer?.findFirst?.({
        where: {
          questionId: question.id,
          attempt: { userId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } },
        },
        select: {
          id: true,
          attempt: {
            select: {
              tournamentId: true,
              test: { select: { answerKeyPolicy: true } },
              tournament: { select: { status: true, endsAt: true } },
            },
          },
        },
      }) ?? Promise.resolve(null),
    ]);

    const hasReleasedAttempt = Boolean(
      seenReleasedAttempt?.attempt?.test &&
        isAttemptAnswerKeyReleased(
          seenReleasedAttempt.attempt,
          seenReleasedAttempt.attempt.test.answerKeyPolicy,
        ),
    );
    const hasLegitimateExposure = Boolean(seenPractice || seenDuel || hasReleasedAttempt);
    const isPublicQuestion = question.status === 'APPROVED' && question.publishEligible === true;

    if (blockedAttemptQIds.has(question.id) || (!isPublicQuestion && !hasLegitimateExposure)) {
      throw new ForbiddenException('Question is not yet available for Notebook');
    }

    const effectiveExamId = dto.examId ?? question.examId ?? null;
    const chapterKey = effectiveExamId ? `exam:${effectiveExamId}` : `source:${dto.sourceMode}`;
    const cleanNote = dto.personalNote !== undefined ? (dto.personalNote?.trim() || null) : undefined;
    const cleanSection = dto.customSection !== undefined ? (dto.customSection?.trim() || null) : undefined;
    const cleanTags = dto.tags ? [...new Set(dto.tags.map((t) => t.trim()).filter(Boolean))] : undefined;

    const entry = await this.prisma.notebookEntry.upsert({
      where: { userId_questionId: { userId, questionId: question.id } },
      create: {
        userId,
        questionId: question.id,
        chapterKey,
        customSection: cleanSection ?? null,
        sourceMode: dto.sourceMode as NotebookSourceMode,
        examId: effectiveExamId,
        subjectId: question.subjectId,
        chapterId: question.chapterId,
        topicId: question.topicId,
        subtopicId: question.subtopicId,
        status: 'UNRESOLVED',
        bookmarked: dto.bookmarked ?? true,
        highlighted: dto.highlighted ?? false,
        personalNote: cleanNote ?? null,
        tags: cleanTags ?? [],
        wrongCount: 0,
        lastWrongAt: new Date(),
      },
      update: {
        dismissedAt: null,
        ...(cleanNote !== undefined && { personalNote: cleanNote }),
        ...(cleanSection !== undefined && { customSection: cleanSection }),
        ...(cleanTags !== undefined && { tags: cleanTags }),
        ...(dto.bookmarked !== undefined && { bookmarked: dto.bookmarked }),
        ...(dto.highlighted !== undefined && { highlighted: dto.highlighted }),
      },
    });

    await this.prisma.notebookOccurrence.upsert({
      where: {
        entryId_sourceType_sourceRefId: {
          entryId: entry.id,
          sourceType: 'MANUAL',
          sourceRefId: `manual:${question.id}`,
        },
      },
      create: {
        entryId: entry.id,
        sourceType: 'MANUAL',
        sourceRefId: `manual:${question.id}`,
        sourceMode: dto.sourceMode as NotebookSourceMode,
        sourceLabelEn: NOTEBOOK_SOURCE_LABELS[dto.sourceMode].en,
        sourceLabelHi: NOTEBOOK_SOURCE_LABELS[dto.sourceMode].hi,
        examId: effectiveExamId,
        selectedLabels: [],
        numericValue: null,
        isCorrect: true,
        occurredAt: new Date(),
      },
      update: {},
    });

    return this.getEntry(userId, entry.id);
  }

  async getEntry(userId: string, entryId: string): Promise<NotebookEntryDto> {
    await this.assertEnabled();
    const row = await this.prisma.notebookEntry.findUnique({
      where: { id: entryId },
      include: NOTEBOOK_ENTRY_INCLUDE,
    });
    if (!row || row.userId !== userId || row.dismissedAt || (await this.getBlockedAttemptQuestionIds(userId)).has(row.questionId)) {
      throw new NotFoundException('Notebook entry not found');
    }
    return mapNotebookEntryDto(row);
  }

  async patchEntry(userId: string, entryId: string, dto: NotebookEntryPatchInput): Promise<NotebookEntryDto> {
    const cfg = await this.assertEnabled();
    if (dto.personalNote !== undefined && dto.personalNote && !cfg.allowPersonalNotes) {
      throw new ForbiddenException('Personal notes are disabled by admin');
    }
    if (dto.customSection !== undefined && dto.customSection && !cfg.allowCustomSections) {
      throw new ForbiddenException('Custom sections are disabled by admin');
    }

    const existing = await this.prisma.notebookEntry.findUnique({
      where: { id: entryId },
      select: { id: true, userId: true, status: true, masteredAt: true },
    });
    if (!existing || existing.userId !== userId) {
      throw new NotFoundException('Notebook entry not found');
    }

    const now = new Date();
    const nextStatus = dto.status;
    let masteredAtUpdate: Date | null | undefined;
    if (nextStatus === 'MASTERED') masteredAtUpdate = existing.masteredAt ?? now;
    else if (nextStatus === 'UNRESOLVED' || nextStatus === 'NEEDS_REVIEW') masteredAtUpdate = null;

    await this.prisma.notebookEntry.update({
      where: { id: entryId },
      data: {
        ...(dto.personalNote !== undefined && { personalNote: dto.personalNote?.trim() || null }),
        ...(dto.bookmarked !== undefined && { bookmarked: dto.bookmarked }),
        ...(dto.highlighted !== undefined && { highlighted: dto.highlighted }),
        ...(dto.tags !== undefined && {
          tags: [...new Set(dto.tags.map((t) => t.trim()).filter(Boolean))],
        }),
        ...(dto.customSection !== undefined && { customSection: dto.customSection?.trim() || null }),
        ...(dto.mistakeCategory !== undefined && { mistakeCategory: dto.mistakeCategory ?? null }),
        ...(nextStatus !== undefined && { status: nextStatus, lastReviewedAt: now }),
        ...(masteredAtUpdate !== undefined && { masteredAt: masteredAtUpdate }),
      },
    });

    return this.getEntry(userId, entryId);
  }

  async reattemptEntry(userId: string, entryId: string, dto: NotebookReattemptInput) {
    await this.assertEnabled();
    const entry = await this.prisma.notebookEntry.findUnique({
      where: { id: entryId },
      include: NOTEBOOK_ENTRY_INCLUDE,
    });
    if (!entry || entry.userId !== userId || entry.dismissedAt || (await this.getBlockedAttemptQuestionIds(userId)).has(entry.questionId)) {
      throw new NotFoundException('Notebook entry not found');
    }

    const policy = await this.getMultiSelectPolicy();
    const q = entry.question;
    const graded = gradeQuestionAnswer(
      q,
      { selectedLabels: dto.selectedLabels, numericValue: dto.numericValue },
      policy,
    );
    if (!graded.attempted) {
      throw new BadRequestException('Select an option or enter a numeric value to reattempt');
    }

    const isCorrect = Boolean(graded.isCorrect);
    const now = new Date();
    const nextStatus: NotebookEntryStatus = isCorrect
      ? dto.markMasteredOnCorrect
        ? 'MASTERED'
        : entry.status === 'UNRESOLVED'
          ? 'NEEDS_REVIEW'
          : entry.status
      : 'NEEDS_REVIEW';
    const nextMasteredAt =
      nextStatus === 'MASTERED' ? (entry.masteredAt ?? now) : null;

    await this.prisma.notebookEntry.update({
      where: { id: entry.id },
      data: {
        reattemptCount: { increment: 1 },
        ...(isCorrect && { reattemptCorrectCount: { increment: 1 } }),
        ...(!isCorrect && { wrongCount: { increment: 1 }, lastWrongAt: now }),
        lastReviewedAt: now,
        status: nextStatus,
        masteredAt: nextMasteredAt,
      },
    });

    await this.prisma.notebookOccurrence
      .create({
        data: {
          entryId: entry.id,
          sourceType: 'NOTEBOOK_REATTEMPT',
          sourceRefId: `reattempt:${entry.id}:${entry.reattemptCount + 1}:${now.getTime()}`,
          sourceMode: entry.sourceMode,
          sourceLabelEn: 'Notebook Reattempt',
          sourceLabelHi: 'नोटबुक पुनः प्रयास',
          examId: entry.examId ?? q.examId ?? null,
          selectedLabels: dto.selectedLabels ?? [],
          numericValue: dto.numericValue ?? null,
          isCorrect,
          mistakeCategory: null,
          occurredAt: now,
        },
      })
      .catch(() => undefined);

    if (this.prisma.userTopicMastery && q.subjectId) {
      const effectiveExamId = entry.examId ?? q.examId ?? null;
      const scopeKey = buildMasteryScopeKey(
        effectiveExamId,
        q.subjectId,
        q.chapterId,
        q.topicId,
        q.subtopicId,
      );
      const prev = await this.prisma.userTopicMastery.findUnique({
        where: { userId_scopeKey: { userId, scopeKey } },
      });
      const nextMastery = computeMasteryUpdate(prev, {
        isCorrect,
        hintsUsed: 0,
        timeSpentSec: q.expectedTimeSec ?? 30,
        expectedTimeSec: q.expectedTimeSec,
        now,
      });
      await this.prisma.userTopicMastery
        .upsert({
          where: { userId_scopeKey: { userId, scopeKey } },
          create: {
            userId,
            scopeKey,
            examId: effectiveExamId,
            subjectId: q.subjectId,
            chapterId: q.chapterId,
            topicId: q.topicId,
            subtopicId: q.subtopicId,
            ...nextMastery,
          },
          update: nextMastery,
        })
        .catch(() => undefined);
    }

    const updatedEntry = await this.getEntry(userId, entry.id);
    return {
      isCorrect,
      correctLabels: graded.correctLabels,
      correctOption: graded.correctLabels?.[0] ?? null,
      correctNumeric: graded.correctNumeric,
      answerSpec: graded.answerSpec,
      solutionEn: q.solutionEn ?? null,
      explanationEn: q.solutionEn ?? null,
      solutionHi: q.solutionHi ?? null,
      explanationHi: q.solutionHi ?? null,
      solutionImageUrl: q.solutionImageUrl ?? null,
      solutionBlocks: parseContentBlocks(q.solutionBlocks) as ContentBlock[] | null,
      solutionDetails: parseSolutionDetails(q.solutionDetails),
      entry: updatedEntry,
    };
  }

  async deleteEntry(userId: string, entryId: string) {
    await this.assertEnabled();
    const existing = await this.prisma.notebookEntry.findUnique({
      where: { id: entryId },
      select: { id: true, userId: true },
    });
    if (!existing || existing.userId !== userId) {
      throw new NotFoundException('Notebook entry not found');
    }
    await this.prisma.notebookEntry.update({ where: { id: entryId }, data: { dismissedAt: new Date() } });
    return { ok: true, id: entryId };
  }

  async updateState(
    userId: string,
    dto: { lastChapterKey?: string | null; lastEntryId?: string | null; lastFilters?: Record<string, unknown> | null },
  ) {
    await this.assertEnabled();
    const lastFiltersVal =
      dto.lastFilters === undefined
        ? undefined
        : dto.lastFilters === null
          ? Prisma.DbNull
          : (dto.lastFilters as Prisma.InputJsonValue);

    const saved = await this.prisma.notebookUserState.upsert({
      where: { userId },
      create: {
        userId,
        lastChapterKey: dto.lastChapterKey ?? null,
        lastEntryId: dto.lastEntryId ?? null,
        ...(lastFiltersVal !== undefined && { lastFilters: lastFiltersVal }),
      },
      update: {
        ...(dto.lastChapterKey !== undefined && { lastChapterKey: dto.lastChapterKey }),
        ...(dto.lastEntryId !== undefined && { lastEntryId: dto.lastEntryId }),
        ...(lastFiltersVal !== undefined && { lastFilters: lastFiltersVal }),
      },
    });

    return {
      lastChapterKey: saved.lastChapterKey,
      lastEntryId: saved.lastEntryId,
      lastFilters:
        saved.lastFilters && typeof saved.lastFilters === 'object' && !Array.isArray(saved.lastFilters)
          ? (saved.lastFilters as Record<string, unknown>)
          : null,
    };
  }

  async createRevisionPractice(userId: string, dto: NotebookPracticeCreateInput): Promise<PracticeSessionDto> {
    await this.assertEnabled();
    if (!this.practice) {
      throw new ForbiddenException('Practice engine is not linked');
    }
    await this.syncUserNotebook(userId);

    const baseWhere = buildNotebookEntryWhere(userId, {
      entryIds: dto.entryIds,
      chapterKey: dto.chapterKey,
      examId: dto.examId,
      subjectId: dto.subjectId,
      topicId: dto.topicId,
      sourceMode: dto.sourceMode,
      status: dto.status,
      needsRevision: dto.needsRevision,
      bookmarked: dto.bookmarked,
      search: dto.q,
      blockedQuestionIds: await this.getBlockedAttemptQuestionIds(userId),
    });

    const matched = await this.prisma.notebookEntry.findMany({
      where: {
        AND: [baseWhere, { question: PUBLISHED_QUESTION_WHERE }],
      },
      orderBy: [{ lastWrongAt: 'desc' }],
      take: dto.count * 2,
      select: { questionId: true },
    });

    const questionIds = [...new Set(matched.map((m) => m.questionId))].slice(0, dto.count);
    if (!questionIds.length) {
      throw new NotFoundException('No eligible notebook questions found matching your selection');
    }

    return this.practice.createSession(userId, {
      mode: 'MISTAKE',
      examId: dto.examId ?? undefined,
      subjectId: dto.subjectId ?? undefined,
      topicId: dto.topicId ?? undefined,
      count: questionIds.length,
      language: dto.language,
      includeSolved: true,
      onlyBookmarked: false,
      bilingualOnly: false,
      hasShortcut: false,
      titleEn: 'Notebook Revision Drill',
      titleHi: 'नोटबुक पुनरावृत्ति अभ्यास',
      questionIds,
    });
  }
}
