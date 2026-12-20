import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  answerSpecSchema,
  evaluateAnswerSpec,
  type AnswerSpec,
  type ContentBlock,
  type Difficulty,
  type MasteryLevel,
  type MistakeCategory,
  type MultiSelectPolicy,
  type PracticeSessionQuestionDto,
  type QuestionPassageDto,
  type QuestionRelationType,
  type QuestionType,
  type SolutionDetails,
  type UserTopicMasteryDto,
} from '@testwise/shared';
import { AppConfigService } from '../app-config/app-config.service';
import { PrismaService } from '../common/prisma.service';

/** Mandatory student-visibility invariant: never leak unapproved or unlicensed questions. */
export const PUBLISHED_QUESTION_WHERE: Prisma.QuestionWhereInput = {
  status: 'APPROVED',
  publishEligible: true,
};

function isAttemptKeyReleasedLocal(
  attempt: { tournament?: { status: string; endsAt: Date | string } | null },
  policy: string | null | undefined,
): boolean {
  const effectivePolicy = policy ?? 'ON_SUBMIT';
  if (effectivePolicy === 'NEVER') return false;
  if (!attempt.tournament || effectivePolicy === 'ON_SUBMIT') return true;
  if (effectivePolicy === 'AFTER_WINDOW') {
    const endsAt =
      attempt.tournament.endsAt instanceof Date
        ? attempt.tournament.endsAt
        : new Date(attempt.tournament.endsAt);
    return Number.isFinite(endsAt.getTime()) && endsAt.getTime() <= Date.now();
  }
  return ['FINAL', 'REWARDS_APPROVED', 'CLOSED'].includes(attempt.tournament.status);
}

/**
 * Collects question IDs currently inside `userId`'s `IN_PROGRESS` `EXAM`-mode practice sessions,
 * `IN_PROGRESS` test/tournament attempts, or submitted attempts whose answer keys are not yet released.
 */
export async function getActiveExamAndAttemptQuestionIds(
  prisma: PrismaService,
  userId: string,
): Promise<Set<string>> {
  const locked = new Set<string>();
  const canRaw = typeof prisma.$queryRaw === 'function';
  const [attempts, rawPaperQIds, examSessions] = await Promise.all([
    Promise.resolve(
      prisma.attempt?.findMany?.({
        where: {
          userId,
          OR: [
            { status: 'IN_PROGRESS' },
            { tournamentId: { not: null } },
            { test: { answerKeyPolicy: 'NEVER' } },
          ],
        },
        orderBy: { startedAt: 'desc' },
        take: 50,
        select: {
          id: true,
          status: true,
          ...(canRaw ? {} : { paper: true }),
          tournamentId: true,
          test: {
            select: {
              answerKeyPolicy: true,
              questions: { select: { questionId: true } },
            },
          },
          tournament: { select: { status: true, endsAt: true } },
        },
      }),
    ).catch(() => []),
    canRaw
      ? prisma
          .$queryRaw<Array<{ attemptId: string; questionId: string | null }>>`
            SELECT a.id AS "attemptId", elem->>'id' AS "questionId"
            FROM (
              SELECT at.id, at.paper
              FROM "Attempt" at
              JOIN "Test" t ON t.id = at."testId"
              WHERE at."userId" = ${userId}
                AND (at.status = 'IN_PROGRESS' OR at."tournamentId" IS NOT NULL OR t."answerKeyPolicy" = 'NEVER')
              ORDER BY at."startedAt" DESC
              LIMIT 50
            ) a
            CROSS JOIN LATERAL jsonb_array_elements(COALESCE(a.paper->'questions', '[]'::jsonb)) elem
          `
          .catch(() => [])
      : Promise.resolve([]),
    Promise.resolve(
      prisma.practiceSession?.findMany?.({
        where: { userId, mode: 'EXAM', status: 'IN_PROGRESS' },
        select: { questionIds: true },
        take: 25,
      }),
    ).catch(() => []),
  ]);

  const rawByAttempt = new Map<string, string[]>();
  for (const row of rawPaperQIds) {
    if (!row.questionId) continue;
    const list = rawByAttempt.get(row.attemptId) ?? [];
    list.push(row.questionId);
    rawByAttempt.set(row.attemptId, list);
  }

  for (const a of attempts ?? []) {
    const openOrLocked =
      a.status === 'IN_PROGRESS' ||
      !isAttemptKeyReleasedLocal(a, a.test?.answerKeyPolicy ?? 'ON_SUBMIT');
    if (!openOrLocked) continue;
    for (const tq of a.test?.questions ?? []) {
      if (tq?.questionId) locked.add(tq.questionId);
    }
    if (canRaw && a.id) {
      for (const qId of rawByAttempt.get(a.id) ?? []) locked.add(qId);
    } else {
      const paperQuestions = ((a as { paper?: unknown }).paper as { questions?: Array<{ id?: string }> } | null)?.questions;
      if (Array.isArray(paperQuestions)) {
        for (const pq of paperQuestions) {
          if (pq?.id) locked.add(pq.id);
        }
      }
    }
  }

  for (const s of examSessions ?? []) {
    for (const qId of s?.questionIds ?? []) {
      if (qId) locked.add(qId);
    }
  }

  return locked;
}

export function examScopeWhere(examId?: string | null): Prisma.QuestionWhereInput {
  if (!examId) return {};
  return {
    OR: [
      { examId },
      { classifications: { some: { examId, status: 'VERIFIED' } } },
    ],
  };
}

export const PRACTICE_QUESTION_INCLUDE = {
  options: { orderBy: { sortOrder: 'asc' as const } },
  subject: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
  chapter: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
  topic: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
  subtopic: { select: { id: true, slug: true, nameEn: true, nameHi: true } },
  passage: true,
  sources: {
    select: { examYear: true, paperName: true, shiftLabel: true, examSlug: true },
    orderBy: { examYear: 'desc' as const },
    take: 2,
  },
} satisfies Prisma.QuestionInclude;

export type PracticeQuestionRecord = Prisma.QuestionGetPayload<{
  include: typeof PRACTICE_QUESTION_INCLUDE;
}>;

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function buildMasteryScopeKey(
  examId: string | null | undefined,
  subjectId: string,
  chapterId: string | null | undefined,
  topicId: string | null | undefined,
  subtopicId: string | null | undefined,
): string {
  return [
    examId || 'none',
    subjectId,
    chapterId || 'none',
    topicId || 'none',
    subtopicId || 'none',
  ].join(':');
}

export function parseAnswerSpec(raw: unknown): AnswerSpec | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = answerSpecSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function parseSolutionDetails(raw: unknown): SolutionDetails | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return raw as SolutionDetails;
}

export function parseContentBlocks(raw: unknown): ContentBlock[] | null {
  return Array.isArray(raw) ? (raw as ContentBlock[]) : null;
}

export function extractTargetNumeric(
  spec: AnswerSpec | null,
  correctNumeric: number | null | undefined,
): number | null {
  if (spec) {
    if (spec.kind === 'NUMERIC_EXACT' || spec.kind === 'NUMERIC_TOLERANCE') return spec.value;
    if (spec.kind === 'NUMERIC_RANGE') return (spec.min + spec.max) / 2;
    if (spec.kind === 'NUMERIC_MULTI' && spec.values.length > 0) return spec.values[0];
    if (spec.kind === 'NUMERIC_DISJOINT' && spec.ranges.length > 0) {
      return (spec.ranges[0].min + spec.ranges[0].max) / 2;
    }
  }
  return correctNumeric ?? null;
}

export function gradeQuestionAnswer(
  question: {
    type: QuestionType;
    correctLabels: string[];
    correctNumeric: number | null;
    numericTolerance: number | null;
    answerSpec?: unknown;
  },
  given: { selectedLabels?: string[]; numericValue?: number | null },
  multiSelectPolicy: MultiSelectPolicy = 'ALL_OR_NOTHING',
): {
  attempted: boolean;
  isCorrect: boolean | null;
  creditRatio: number;
  correctLabels: string[] | null;
  correctNumeric: number | null;
  answerSpec: AnswerSpec | null;
} {
  const parsedSpec = parseAnswerSpec(question.answerSpec);
  if (parsedSpec) {
    const res = evaluateAnswerSpec(parsedSpec, given, multiSelectPolicy);
    let derivedLabels: string[] | null = null;
    let derivedNumeric: number | null = null;
    if (parsedSpec.kind === 'SINGLE') derivedLabels = [parsedSpec.correctLabel];
    else if (parsedSpec.kind === 'MULTI') derivedLabels = parsedSpec.correctLabels;
    else derivedNumeric = extractTargetNumeric(parsedSpec, question.correctNumeric);

    return {
      attempted: res.attempted,
      isCorrect: res.isCorrect,
      creditRatio: res.creditRatio,
      correctLabels: derivedLabels,
      correctNumeric: derivedNumeric,
      answerSpec: parsedSpec,
    };
  }

  let fallbackSpec: AnswerSpec | null = null;
  if (question.type === 'NUMERIC' && question.correctNumeric != null) {
    fallbackSpec = {
      kind: 'NUMERIC_TOLERANCE',
      value: question.correctNumeric,
      tolerance: Math.max(0, question.numericTolerance ?? 0),
    };
  } else if (question.type === 'MCQ_SINGLE' && question.correctLabels.length > 0) {
    fallbackSpec = {
      kind: 'SINGLE',
      correctLabel: question.correctLabels[0],
    };
  } else if (question.type === 'MCQ_MULTI' && question.correctLabels.length > 0) {
    fallbackSpec = {
      kind: 'MULTI',
      correctLabels: question.correctLabels,
    };
  }

  if (!fallbackSpec) {
    return {
      attempted: false,
      isCorrect: null,
      creditRatio: 0,
      correctLabels: question.type === 'NUMERIC' ? null : question.correctLabels,
      correctNumeric: question.correctNumeric,
      answerSpec: null,
    };
  }

  const res = evaluateAnswerSpec(fallbackSpec, given, multiSelectPolicy);
  return {
    attempted: res.attempted,
    isCorrect: res.isCorrect,
    creditRatio: res.creditRatio,
    correctLabels: question.type === 'NUMERIC' ? null : question.correctLabels,
    correctNumeric: question.type === 'NUMERIC' ? question.correctNumeric : null,
    answerSpec: null,
  };
}

/**
 * Mistake Intelligence heuristic when `isCorrect === false` and the student did not explicitly pick a category.
 */
export function classifyMistake(params: {
  clientCategory?: MistakeCategory | null;
  questionType: QuestionType;
  expectedTimeSec?: number | null;
  correctNumeric?: number | null;
  answerSpec?: AnswerSpec | null;
  givenNumeric?: number | null;
  timeSpentSec: number;
}): MistakeCategory {
  if (params.clientCategory) return params.clientCategory;

  const expected = Math.max(10, params.expectedTimeSec ?? 60);
  if (params.timeSpentSec > expected * 1.5) {
    return 'TIME_PRESSURE';
  }
  if (params.timeSpentSec > 0 && params.timeSpentSec < 10) {
    return 'MISREADING';
  }

  if (params.questionType === 'NUMERIC' && params.givenNumeric != null && Number.isFinite(params.givenNumeric)) {
    const target = extractTargetNumeric(params.answerSpec ?? null, params.correctNumeric);
    if (target != null && Number.isFinite(target)) {
      const diff = Math.abs(params.givenNumeric - target);
      // Sign error
      if (target !== 0 && Math.abs(params.givenNumeric + target) <= 1e-6) {
        return 'CALCULATION';
      }
      // Power-of-10 / unit factor error
      if (target !== 0) {
        const ratio = Math.abs(params.givenNumeric / target);
        if ([0.01, 0.1, 10, 100, 1000].some((f) => Math.abs(ratio - f) <= f * 0.05)) {
          return 'CALCULATION';
        }
      }
      // Close tolerance / rounding error
      if (diff <= Math.max(2, Math.abs(target) * 0.25)) {
        return 'CALCULATION';
      }
    }
  }

  return 'CONCEPTUAL';
}

export interface MasteryStateInput {
  attemptedCount: number;
  correctCount: number;
  avgTimeSec: number | null;
  streak: number;
  easeFactor: number;
  intervalDays: number;
}

export interface MasteryUpdateResult {
  attemptedCount: number;
  correctCount: number;
  accuracy: number;
  masteryScore: number;
  masteryLevel: MasteryLevel;
  avgTimeSec: number | null;
  streak: number;
  easeFactor: number;
  intervalDays: number;
  lastPracticedAt: Date;
  nextReviewDueAt: Date;
}

/**
 * Computes updated Personal Knowledge Map (`NOT_STARTED..MASTERED`) and SM-2 spaced-repetition schedule.
 */
export function computeMasteryUpdate(
  prev: MasteryStateInput | null | undefined,
  outcome: {
    isCorrect: boolean;
    hintsUsed: number;
    timeSpentSec: number;
    expectedTimeSec?: number | null;
    now?: Date;
  },
): MasteryUpdateResult {
  const now = outcome.now ?? new Date();
  const prevAttempted = prev?.attemptedCount ?? 0;
  const prevCorrect = prev?.correctCount ?? 0;
  const prevStreak = prev?.streak ?? 0;
  const prevEase = prev?.easeFactor ?? 2.5;
  const prevInterval = prev?.intervalDays ?? 1;

  const attemptedCount = prevAttempted + 1;
  const correctCount = prevCorrect + (outcome.isCorrect ? 1 : 0);
  const accuracy = round1((correctCount / attemptedCount) * 100);

  const avgTimeSec =
    outcome.timeSpentSec > 0
      ? round1(
          prev?.avgTimeSec != null && prevAttempted > 0
            ? (prev.avgTimeSec * prevAttempted + outcome.timeSpentSec) / attemptedCount
            : outcome.timeSpentSec,
        )
      : (prev?.avgTimeSec ?? null);

  let streak: number;
  let easeFactor: number;
  let intervalDays: number;

  if (outcome.isCorrect) {
    const expected = outcome.expectedTimeSec ?? 60;
    const quality =
      outcome.hintsUsed === 0 && (outcome.timeSpentSec === 0 || outcome.timeSpentSec <= expected)
        ? 5
        : outcome.hintsUsed <= 1
          ? 4
          : 3;

    streak = prevStreak + 1;
    easeFactor = round2(
      Math.max(1.3, prevEase + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02))),
    );
    if (streak === 1) intervalDays = 1;
    else if (streak === 2) intervalDays = 6;
    else intervalDays = Math.min(180, Math.max(1, Math.round(prevInterval * easeFactor)));
  } else {
    const quality = outcome.hintsUsed > 0 ? 1 : 2;
    streak = 0;
    easeFactor = round2(Math.max(1.3, prevEase - (quality === 1 ? 0.25 : 0.2)));
    intervalDays = 1;
  }

  const volumeFactor = Math.min(1, attemptedCount / 5);
  const baseScore = accuracy * (0.55 + 0.45 * volumeFactor) + Math.min(10, streak * 2) - (outcome.isCorrect ? 0 : 8);
  const masteryScore = round1(Math.max(0, Math.min(100, baseScore)));

  let masteryLevel: MasteryLevel = 'LEARNING';
  if (attemptedCount === 0) {
    masteryLevel = 'NOT_STARTED';
  } else if (!outcome.isCorrect && (accuracy < 55 || (attemptedCount >= 3 && accuracy < 65))) {
    masteryLevel = 'NEEDS_REVISION';
  } else if (attemptedCount >= 5 && accuracy >= 85 && streak >= 3 && masteryScore >= 85) {
    masteryLevel = 'MASTERED';
  } else if (attemptedCount >= 3 && accuracy >= 70 && masteryScore >= 68) {
    masteryLevel = 'PROFICIENT';
  } else if (attemptedCount >= 2 && accuracy < 50) {
    masteryLevel = 'NEEDS_REVISION';
  }

  const nextReviewDueAt = new Date(now.getTime() + intervalDays * 86_400_000);

  return {
    attemptedCount,
    correctCount,
    accuracy,
    masteryScore,
    masteryLevel,
    avgTimeSec,
    streak,
    easeFactor,
    intervalDays,
    lastPracticedAt: now,
    nextReviewDueAt,
  };
}

/**
 * Updates question empirical statistics and calibrates `empiricalDifficulty` once `attemptCount >= 20`.
 */
export function computeEmpiricalQuestionStats(
  prev: {
    attemptCount: number;
    avgTimeSec: number | null;
    empiricalAccuracy: number | null;
    empiricalDifficulty: Difficulty | null;
    difficultyConfidence: number | null;
    difficultySampleSize: number;
  },
  outcome: { isCorrect: boolean; timeSpentSec: number },
) {
  const prevCount = Math.max(0, prev.attemptCount ?? 0);
  const attemptCount = prevCount + 1;
  const prevCorrectCount =
    prevCount > 0 && prev.empiricalAccuracy != null ? (prev.empiricalAccuracy / 100) * prevCount : 0;
  const empiricalAccuracy = round2(((prevCorrectCount + (outcome.isCorrect ? 1 : 0)) / attemptCount) * 100);

  let avgTimeSec = prev.avgTimeSec;
  if (outcome.timeSpentSec > 0) {
    avgTimeSec =
      prevCount > 0 && prev.avgTimeSec != null
        ? round2((prev.avgTimeSec * prevCount + outcome.timeSpentSec) / attemptCount)
        : round2(outcome.timeSpentSec);
  }

  let empiricalDifficulty = prev.empiricalDifficulty;
  let difficultyConfidence = prev.difficultyConfidence;
  let difficultySampleSize = prev.difficultySampleSize ?? 0;

  if (attemptCount >= 20) {
    empiricalDifficulty = empiricalAccuracy >= 75 ? 'EASY' : empiricalAccuracy >= 45 ? 'MEDIUM' : 'HARD';
    difficultySampleSize = attemptCount;
    difficultyConfidence = round2(Math.min(0.99, attemptCount / 100));
  }

  return {
    attemptCount,
    avgTimeSec,
    empiricalAccuracy,
    empiricalDifficulty,
    difficultyConfidence,
    difficultySampleSize,
  };
}

export function mapQuestionToPracticeDto(
  q: PracticeQuestionRecord | (Omit<PracticeQuestionRecord, 'sources'> & { sources?: PracticeQuestionRecord['sources'] }),
  opts: {
    hideKeys: boolean;
    bookmarked?: boolean;
    answer?: {
      selectedLabels: string[];
      numericValue: number | null;
      isCorrect: boolean | null;
      skipped: boolean;
      hintsUsed: number;
      mistakeCategory: MistakeCategory | null;
    } | null;
  },
): PracticeSessionQuestionDto {
  const topSource = q.sources?.[0];
  const passage: QuestionPassageDto | null = q.passage
    ? {
        id: q.passage.id,
        refId: q.passage.refId,
        titleEn: q.passage.titleEn,
        titleHi: q.passage.titleHi,
        bodyEn: q.passage.bodyEn,
        bodyHi: q.passage.bodyHi,
        contentBlocks: parseContentBlocks(q.passage.contentBlocks),
        contentBlocksHi: parseContentBlocks(q.passage.contentBlocksHi),
        subjectId: q.passage.subjectId,
      }
    : null;

  const base: PracticeSessionQuestionDto = {
    id: q.id,
    sectionId: q.subjectId,
    type: q.type,
    textEn: q.textEn,
    textHi: q.textHi,
    imageUrl: q.imageUrl,
    contentBlocks: parseContentBlocks(q.contentBlocks),
    passageId: q.passageId,
    passage,
    expectedTimeSec: q.expectedTimeSec,
    options: (q.options ?? []).map((o) => ({
      label: o.label,
      textEn: o.textEn,
      textHi: o.textHi,
      imageUrl: o.imageUrl,
      contentBlocks: parseContentBlocks(o.contentBlocks),
    })),
    marks: q.marks,
    negativeMarks: q.negativeMarks,
    difficulty: q.difficulty,
    subjectNameEn: q.subject?.nameEn ?? null,
    chapterNameEn: q.chapter?.nameEn ?? null,
    topicNameEn: q.topic?.nameEn ?? null,
    subtopicNameEn: q.subtopic?.nameEn ?? null,
    examYear: topSource?.examYear ?? null,
    paperName: topSource?.paperName ?? null,
    bookmarked: opts.bookmarked ?? false,
    ...(opts.answer
      ? {
          selectedLabels: opts.answer.selectedLabels,
          numericValue: opts.answer.numericValue,
          isCorrect: opts.hideKeys ? null : opts.answer.isCorrect,
          skipped: opts.answer.skipped,
          hintsUsed: opts.answer.hintsUsed,
          mistakeCategory: opts.hideKeys ? null : opts.answer.mistakeCategory,
        }
      : {}),
  };

  if (opts.hideKeys) {
    return base;
  }

  return {
    ...base,
    correctLabels: q.type === 'NUMERIC' ? null : q.correctLabels,
    correctNumeric: q.correctNumeric,
    solutionEn: q.solutionEn,
    solutionHi: q.solutionHi,
    solutionImageUrl: q.solutionImageUrl,
    solutionBlocks: parseContentBlocks(q.solutionBlocks),
    solutionDetails: parseSolutionDetails(q.solutionDetails),
    misconceptionTags: q.misconceptionTags ?? [],
    answerSpec: parseAnswerSpec(q.answerSpec),
  };
}

export function serializeMasteryDto(row: {
  examId: string | null;
  subjectId: string;
  chapterId: string | null;
  topicId: string | null;
  subtopicId: string | null;
  masteryLevel: MasteryLevel;
  attemptedCount: number;
  correctCount: number;
  accuracy: number;
  masteryScore: number;
  avgTimeSec: number | null;
  streak: number;
  easeFactor: number;
  intervalDays: number;
  lastPracticedAt: Date | null;
  nextReviewDueAt: Date | null;
}): UserTopicMasteryDto {
  return {
    examId: row.examId,
    subjectId: row.subjectId,
    chapterId: row.chapterId,
    topicId: row.topicId,
    subtopicId: row.subtopicId,
    masteryLevel: row.masteryLevel,
    attemptedCount: row.attemptedCount,
    correctCount: row.correctCount,
    accuracy: row.accuracy,
    masteryScore: row.masteryScore,
    avgTimeSec: row.avgTimeSec,
    streak: row.streak,
    easeFactor: row.easeFactor,
    intervalDays: row.intervalDays,
    lastPracticedAt: row.lastPracticedAt ? new Date(row.lastPracticedAt).toISOString() : null,
    nextReviewDueAt: row.nextReviewDueAt ? new Date(row.nextReviewDueAt).toISOString() : null,
  };
}

@Injectable()
export class IntelligenceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
  ) {}

  /**
   * Examiner Intelligence & Exam Readiness Engine:
   * Aggregates historical topic/chapter weightage from `QuestionClassification`, `ExamSyllabusNode`,
   * and `QuestionSource`, combined with the student's `UserTopicMastery` and timing metrics.
   */
  async examIntelligence(examId: string, userId: string) {
    const exam = await this.prisma.exam.findUnique({
      where: { id: examId },
      select: { id: true, slug: true, nameEn: true, nameHi: true, category: true },
    });
    if (!exam) throw new NotFoundException('Exam not found');

    const examWhere: Prisma.QuestionWhereInput = {
      ...PUBLISHED_QUESTION_WHERE,
      ...examScopeWhere(examId),
    };

    const [
      totalQuestions,
      questionGroups,
      classificationGroups,
      syllabusNodes,
      pyqSourceRows,
      userMasteries,
      recentPracticeAnswers,
      recentExamSessions,
      recentMockAttempts,
    ] = await Promise.all([
      this.prisma.question.count({ where: examWhere }),
      this.prisma.question.groupBy({
        by: ['subjectId', 'chapterId', 'topicId'],
        where: examWhere,
        _count: { _all: true },
      }),
      this.prisma.questionClassification?.groupBy?.({
        by: ['subjectId', 'chapterId', 'topicId'],
        where: { examId, status: 'VERIFIED', question: PUBLISHED_QUESTION_WHERE },
        _count: { _all: true },
      }) ?? Promise.resolve([]),
      this.prisma.examSyllabusNode?.findMany?.({
        where: { examId, active: true },
        orderBy: [{ sortOrder: 'asc' }],
        select: {
          id: true,
          nodeType: true,
          subjectId: true,
          chapterId: true,
          topicId: true,
          titleEn: true,
          titleHi: true,
          weightagePercent: true,
        },
      }) ?? Promise.resolve([]),
      this.prisma.questionSource?.findMany?.({
        where: { examSlug: exam.slug, question: PUBLISHED_QUESTION_WHERE },
        select: {
          examYear: true,
          question: { select: { subjectId: true, chapterId: true, topicId: true } },
        },
        take: 5000,
      }) ?? Promise.resolve([]),
      this.prisma.userTopicMastery?.findMany?.({
        where: { userId, OR: [{ examId }, { examId: null }] },
      }) ?? Promise.resolve([]),
      this.prisma.practiceAnswer?.findMany?.({
        where: { userId, skipped: false, timeSpentSec: { gt: 0 }, question: examWhere },
        orderBy: { answeredAt: 'desc' },
        take: 200,
        select: {
          isCorrect: true,
          timeSpentSec: true,
          question: { select: { expectedTimeSec: true, difficulty: true } },
        },
      }) ?? Promise.resolve([]),
      this.prisma.practiceSession?.findMany?.({
        where: { userId, examId, mode: 'EXAM', status: 'COMPLETED' },
        orderBy: { completedAt: 'desc' },
        take: 5,
        select: { correctCount: true, answeredCount: true, score: true, maxScore: true },
      }) ?? Promise.resolve([]),
      this.prisma.attempt?.findMany?.({
        where: { userId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] }, test: { examId } },
        orderBy: { submittedAt: 'desc' },
        take: 5,
        select: { score: true, maxScore: true, accuracy: true },
      }) ?? Promise.resolve([]),
    ]);

    // Merge question distribution from Question + QuestionClassification (max per key avoids double count)
    const topicQuestionCount = new Map<string, number>();
    const chapterQuestionCount = new Map<string, number>();
    const subjectIds = new Set<string>();
    const chapterIds = new Set<string>();
    const topicIds = new Set<string>();

    const recordDistribution = (
      rows: { subjectId: string; chapterId: string | null; topicId: string | null; _count: { _all: number } }[],
    ) => {
      for (const r of rows) {
        subjectIds.add(r.subjectId);
        if (r.chapterId) {
          chapterIds.add(r.chapterId);
          const cKey = `${r.subjectId}:${r.chapterId}`;
          chapterQuestionCount.set(cKey, Math.max(chapterQuestionCount.get(cKey) ?? 0, r._count._all));
        }
        if (r.topicId) {
          topicIds.add(r.topicId);
          const tKey = `${r.subjectId}:${r.chapterId ?? 'none'}:${r.topicId}`;
          topicQuestionCount.set(tKey, Math.max(topicQuestionCount.get(tKey) ?? 0, r._count._all));
        }
      }
    };

    recordDistribution(questionGroups);
    if (questionGroups.length === 0) {
      recordDistribution(classificationGroups);
    }

    for (const node of syllabusNodes) {
      if (node.subjectId) subjectIds.add(node.subjectId);
      if (node.chapterId) chapterIds.add(node.chapterId);
      if (node.topicId) topicIds.add(node.topicId);
    }

    // Aggregate PYQ frequency & years appeared per chapter and topic
    const chapterPyq = new Map<string, { count: number; years: Set<number> }>();
    const topicPyq = new Map<string, { count: number; years: Set<number> }>();
    for (const row of pyqSourceRows) {
      const qMeta = row.question;
      if (!qMeta) continue;
      if (qMeta.chapterId) {
        const cur = chapterPyq.get(qMeta.chapterId) ?? { count: 0, years: new Set<number>() };
        cur.count += 1;
        if (row.examYear != null) cur.years.add(row.examYear);
        chapterPyq.set(qMeta.chapterId, cur);
      }
      if (qMeta.topicId) {
        const cur = topicPyq.get(qMeta.topicId) ?? { count: 0, years: new Set<number>() };
        cur.count += 1;
        if (row.examYear != null) cur.years.add(row.examYear);
        topicPyq.set(qMeta.topicId, cur);
      }
    }

    const [subjectsMeta, chaptersMeta, topicsMeta] = await Promise.all([
      subjectIds.size > 0
        ? this.prisma.subject.findMany({ where: { id: { in: [...subjectIds] } }, select: { id: true, nameEn: true, nameHi: true } })
        : Promise.resolve([]),
      chapterIds.size > 0
        ? this.prisma.chapter.findMany({ where: { id: { in: [...chapterIds] } }, select: { id: true, subjectId: true, nameEn: true, nameHi: true } })
        : Promise.resolve([]),
      topicIds.size > 0
        ? this.prisma.topic.findMany({ where: { id: { in: [...topicIds] } }, select: { id: true, subjectId: true, chapterId: true, nameEn: true, nameHi: true } })
        : Promise.resolve([]),
    ]);

    const subjectMap = new Map(subjectsMeta.map((s) => [s.id, s]));
    const chapterMap = new Map(chaptersMeta.map((c) => [c.id, c]));
    const topicMap = new Map(topicsMeta.map((t) => [t.id, t]));

    const syllabusWeightByChapter = new Map<string, number>();
    const syllabusWeightByTopic = new Map<string, number>();
    for (const n of syllabusNodes) {
      if (n.weightagePercent == null) continue;
      if (n.nodeType === 'CHAPTER' && n.chapterId) syllabusWeightByChapter.set(n.chapterId, n.weightagePercent);
      if (n.nodeType === 'TOPIC' && n.topicId) syllabusWeightByTopic.set(n.topicId, n.weightagePercent);
    }

    // Aggregate user mastery preferring exam-specific rows over examId=null fallback
    const masteryByTopic = new Map<string, (typeof userMasteries)[number]>();
    const masteryByChapter = new Map<string, { attempted: number; correct: number; scores: number[]; levels: MasteryLevel[] }>();
    for (const m of userMasteries) {
      if (m.topicId) {
        const existing = masteryByTopic.get(m.topicId);
        if (!existing || (m.examId === examId && existing.examId !== examId)) {
          masteryByTopic.set(m.topicId, m);
        }
      }
      if (m.chapterId) {
        const cur = masteryByChapter.get(m.chapterId) ?? { attempted: 0, correct: 0, scores: [], levels: [] };
        cur.attempted += m.attemptedCount;
        cur.correct += m.correctCount;
        cur.scores.push(m.masteryScore);
        cur.levels.push(m.masteryLevel);
        masteryByChapter.set(m.chapterId, cur);
      }
    }

    const totalBankDenominator = Math.max(
      1,
      totalQuestions || [...topicQuestionCount.values()].reduce((s, v) => s + v, 0) || 1,
    );

    const chapterCountsById = new Map<string, { subjectId: string; count: number }>();
    for (const g of questionGroups) {
      if (!g.chapterId) continue;
      const prev = chapterCountsById.get(g.chapterId);
      chapterCountsById.set(g.chapterId, {
        subjectId: g.subjectId,
        count: (prev?.count ?? 0) + g._count._all,
      });
    }
    if (chapterCountsById.size === 0) {
      for (const c of chaptersMeta) {
        chapterCountsById.set(c.id, { subjectId: c.subjectId, count: 0 });
      }
    }

    const frequentlyTestedChapters = [...chapterCountsById.entries()]
      .map(([chapterId, info]) => {
        const ch = chapterMap.get(chapterId);
        const pyq = chapterPyq.get(chapterId);
        const empiricalWeight = round1((info.count / totalBankDenominator) * 100);
        const weightagePercent = syllabusWeightByChapter.get(chapterId) ?? empiricalWeight;
        const mAgg = masteryByChapter.get(chapterId);
        const attemptedCount = mAgg?.attempted ?? 0;
        const accuracy = mAgg && mAgg.attempted > 0 ? round1((mAgg.correct / mAgg.attempted) * 100) : 0;
        const masteryScore =
          mAgg && mAgg.scores.length > 0
            ? round1(mAgg.scores.reduce((a, b) => a + b, 0) / mAgg.scores.length)
            : 0;
        const masteryLevel: MasteryLevel =
          attemptedCount === 0
            ? 'NOT_STARTED'
            : masteryScore >= 85
              ? 'MASTERED'
              : masteryScore >= 68
                ? 'PROFICIENT'
                : accuracy < 55
                  ? 'NEEDS_REVISION'
                  : 'LEARNING';

        return {
          chapterId,
          subjectId: info.subjectId,
          subjectNameEn: subjectMap.get(info.subjectId)?.nameEn ?? '',
          nameEn: ch?.nameEn ?? 'Chapter',
          nameHi: ch?.nameHi ?? null,
          weightagePercent,
          questionCount: info.count,
          pyqCount: pyq?.count ?? 0,
          yearsAppeared: pyq ? [...pyq.years].sort((a, b) => b - a) : [],
          attemptedCount,
          accuracy,
          masteryScore,
          masteryLevel,
          priorityGapScore: round1(weightagePercent * ((100 - masteryScore) / 100)),
        };
      })
      .sort((a, b) => b.pyqCount - a.pyqCount || b.weightagePercent - a.weightagePercent || b.questionCount - a.questionCount)
      .slice(0, 20);

    const topicCountsById = new Map<string, { subjectId: string; chapterId: string | null; count: number }>();
    for (const g of questionGroups) {
      if (!g.topicId) continue;
      const prev = topicCountsById.get(g.topicId);
      topicCountsById.set(g.topicId, {
        subjectId: g.subjectId,
        chapterId: g.chapterId ?? prev?.chapterId ?? null,
        count: (prev?.count ?? 0) + g._count._all,
      });
    }
    if (topicCountsById.size === 0) {
      for (const t of topicsMeta) {
        topicCountsById.set(t.id, { subjectId: t.subjectId, chapterId: t.chapterId, count: 0 });
      }
    }

    const topicWeightage = [...topicCountsById.entries()]
      .map(([topicId, info]) => {
        const tp = topicMap.get(topicId);
        const pyq = topicPyq.get(topicId);
        const empiricalWeight = round1((info.count / totalBankDenominator) * 100);
        const weightagePercent = syllabusWeightByTopic.get(topicId) ?? empiricalWeight;
        const m = masteryByTopic.get(topicId);
        const masteryScore = m?.masteryScore ?? 0;
        const masteryLevel: MasteryLevel = m?.masteryLevel ?? 'NOT_STARTED';
        return {
          topicId,
          chapterId: info.chapterId,
          subjectId: info.subjectId,
          subjectNameEn: subjectMap.get(info.subjectId)?.nameEn ?? '',
          nameEn: tp?.nameEn ?? 'Topic',
          nameHi: tp?.nameHi ?? null,
          weightagePercent,
          questionCount: info.count,
          pyqCount: pyq?.count ?? 0,
          attemptedCount: m?.attemptedCount ?? 0,
          accuracy: m?.accuracy ?? 0,
          masteryScore,
          masteryLevel,
          nextReviewDueAt: m?.nextReviewDueAt ? new Date(m.nextReviewDueAt).toISOString() : null,
          priorityGapScore: round1(weightagePercent * ((100 - masteryScore) / 100)),
        };
      })
      .sort((a, b) => b.weightagePercent - a.weightagePercent || b.pyqCount - a.pyqCount || b.questionCount - a.questionCount);

    // Readiness score components
    const totalTopicsCount = Math.max(1, topicWeightage.length);
    const coveredTopicsCount = topicWeightage.filter((t) => t.attemptedCount > 0).length;
    const syllabusCoveragePercent =
      topicWeightage.length > 0 ? round1((coveredTopicsCount / totalTopicsCount) * 100) : 0;

    let weightedMasterySum = 0;
    let weightSum = 0;
    let totalAttempted = 0;
    let totalCorrect = 0;
    for (const t of topicWeightage) {
      const w = Math.max(0.5, t.weightagePercent || 1);
      weightedMasterySum += t.masteryScore * w;
      weightSum += w;
    }
    for (const m of userMasteries) {
      totalAttempted += m.attemptedCount;
      totalCorrect += m.correctCount;
    }
    const avgMasteryScore = weightSum > 0 ? round1(weightedMasterySum / weightSum) : 0;
    const accuracyPercent = totalAttempted > 0 ? round1((totalCorrect / totalAttempted) * 100) : 0;

    // Speed vs expected time
    let speedRatio: number | null = null;
    let avgExpectedTimeSec: number | null = null;
    let avgUserTimeSec: number | null = null;
    let speedScore = 50;
    if (recentPracticeAnswers.length > 0) {
      const sumUser = recentPracticeAnswers.reduce((s, a) => s + a.timeSpentSec, 0);
      const sumExp = recentPracticeAnswers.reduce((s, a) => s + (a.question.expectedTimeSec ?? 60), 0);
      avgUserTimeSec = round1(sumUser / recentPracticeAnswers.length);
      avgExpectedTimeSec = round1(sumExp / recentPracticeAnswers.length);
      speedRatio = round2(avgUserTimeSec / Math.max(1, avgExpectedTimeSec));
      // <= 1.0x expected => 90-100; 1.5x => 65; >= 2.0x => 35
      speedScore = Math.max(25, Math.min(100, round1(115 - speedRatio * 35)));
    }

    // Factor mock/exam simulation calibration if available
    const examCalibrationScores: number[] = [];
    for (const es of recentExamSessions) {
      if (es.maxScore > 0) examCalibrationScores.push(Math.max(0, Math.min(100, (es.score / es.maxScore) * 100)));
    }
    for (const att of recentMockAttempts) {
      if (att.accuracy != null) examCalibrationScores.push(att.accuracy);
      else if (att.maxScore && att.maxScore > 0) examCalibrationScores.push(((att.score ?? 0) / att.maxScore) * 100);
    }
    const mockCalibAvg =
      examCalibrationScores.length > 0
        ? examCalibrationScores.reduce((a, b) => a + b, 0) / examCalibrationScores.length
        : null;

    const rawReadiness =
      totalAttempted === 0 && examCalibrationScores.length === 0
        ? 0
        : syllabusCoveragePercent * 0.25 +
          avgMasteryScore * 0.4 +
          (mockCalibAvg != null ? (accuracyPercent * 0.5 + mockCalibAvg * 0.5) : accuracyPercent) * 0.2 +
          speedScore * 0.15;
    const score = round1(Math.max(0, Math.min(100, rawReadiness)));
    const sampleCount = totalAttempted + recentPracticeAnswers.length + examCalibrationScores.length * 10;
    const confidence = round2(Math.min(0.95, sampleCount / 100));
    const confidenceLabel = sampleCount >= 80 ? 'HIGH' : sampleCount >= 20 ? 'MEDIUM' : 'LOW';
    const band =
      score >= 80
        ? 'EXAM_READY'
        : score >= 55
          ? 'COMPETITIVE'
          : score >= 25
            ? 'BUILDING'
            : 'NOT_READY';

    const highYieldFocus = [...topicWeightage]
      .sort((a, b) => b.priorityGapScore - a.priorityGapScore || b.weightagePercent - a.weightagePercent)
      .slice(0, 5);

    return {
      exam,
      totalQuestions,
      readiness: {
        score,
        confidence,
        confidenceLabel,
        band,
        syllabusCoveragePercent,
        avgMasteryScore,
        accuracyPercent,
        speedRatio,
        avgExpectedTimeSec,
        avgUserTimeSec,
      },
      frequentlyTestedChapters,
      topicWeightage: topicWeightage.slice(0, 40),
      highYieldFocus,
    };
  }

  /**
   * Smart Question Discovery:
   * Combines explicit `QuestionRelation` graph edges, canonical cross-exam equivalents,
   * and same-topic progressive/prerequisite candidates.
   */
  async relatedQuestions(questionId: string, userId: string, limit = 8) {
    const safeLimit = Math.max(1, Math.min(20, Math.trunc(limit || 8)));
    const anchor = await this.prisma.question.findFirst({
      where: { id: questionId, ...PUBLISHED_QUESTION_WHERE },
      select: {
        id: true,
        subjectId: true,
        chapterId: true,
        topicId: true,
        subtopicId: true,
        difficulty: true,
        canonicalHash: true,
        canonicalQuestionId: true,
      },
    });
    if (!anchor) throw new NotFoundException('Question not found');

    const [outgoing, incoming] = await Promise.all([
      this.prisma.questionRelation?.findMany?.({
        where: { questionId, relatedQuestion: PUBLISHED_QUESTION_WHERE },
        orderBy: { score: 'desc' },
        take: safeLimit * 2,
        include: { relatedQuestion: { include: PRACTICE_QUESTION_INCLUDE } },
      }) ?? Promise.resolve([]),
      this.prisma.questionRelation?.findMany?.({
        where: { relatedQuestionId: questionId, question: PUBLISHED_QUESTION_WHERE },
        orderBy: { score: 'desc' },
        take: safeLimit,
        include: { question: { include: PRACTICE_QUESTION_INCLUDE } },
      }) ?? Promise.resolve([]),
    ]);

    type DiscoveredCandidate = {
      relationType: QuestionRelationType;
      score: number;
      reason: string | null;
      question: PracticeQuestionRecord;
    };

    const byId = new Map<string, DiscoveredCandidate>();

    for (const rel of outgoing) {
      if (rel.relatedQuestion && rel.relatedQuestion.id !== questionId) {
        byId.set(rel.relatedQuestion.id, {
          relationType: rel.relationType,
          score: rel.score,
          reason: rel.reason,
          question: rel.relatedQuestion,
        });
      }
    }

    for (const rel of incoming) {
      if (rel.question && rel.question.id !== questionId && !byId.has(rel.question.id)) {
        const invertedType: QuestionRelationType =
          rel.relationType === 'PREREQUISITE'
            ? 'PROGRESSIVE'
            : rel.relationType === 'PROGRESSIVE'
              ? 'PREREQUISITE'
              : rel.relationType;
        byId.set(rel.question.id, {
          relationType: invertedType,
          score: rel.score * 0.9,
          reason: rel.reason,
          question: rel.question,
        });
      }
    }

    // Cross-exam canonical equivalents
    if (byId.size < safeLimit && (anchor.canonicalQuestionId || anchor.canonicalHash)) {
      const canonicalClauses: Prisma.QuestionWhereInput[] = [];
      if (anchor.canonicalQuestionId) {
        canonicalClauses.push({ id: anchor.canonicalQuestionId });
        canonicalClauses.push({ canonicalQuestionId: anchor.canonicalQuestionId });
      }
      if (anchor.canonicalHash) {
        canonicalClauses.push({ canonicalHash: anchor.canonicalHash });
      }
      canonicalClauses.push({ canonicalQuestionId: anchor.id });

      const equivs = await this.prisma.question.findMany({
        where: {
          ...PUBLISHED_QUESTION_WHERE,
          id: { notIn: [questionId, ...byId.keys()] },
          OR: canonicalClauses,
        },
        include: PRACTICE_QUESTION_INCLUDE,
        take: safeLimit,
      });

      for (const q of equivs) {
        if (!byId.has(q.id)) {
          byId.set(q.id, {
            relationType: 'SAME_CONCEPT_DIFFERENT_PATTERN',
            score: 0.92,
            reason: 'Canonical / cross-exam equivalent question',
            question: q,
          });
        }
      }
    }

    // Same-topic / progressive / prerequisite discovery fallback
    if (byId.size < safeLimit && (anchor.subtopicId || anchor.topicId || anchor.chapterId || anchor.subjectId)) {
      const scopeClauses: Prisma.QuestionWhereInput[] = [];
      if (anchor.subtopicId) scopeClauses.push({ subtopicId: anchor.subtopicId });
      if (anchor.topicId) scopeClauses.push({ topicId: anchor.topicId });
      if (anchor.chapterId) scopeClauses.push({ chapterId: anchor.chapterId });
      if (scopeClauses.length === 0) scopeClauses.push({ subjectId: anchor.subjectId });

      const topicMatches = await this.prisma.question.findMany({
        where: {
          ...PUBLISHED_QUESTION_WHERE,
          id: { notIn: [questionId, ...byId.keys()] },
          OR: scopeClauses,
        },
        include: PRACTICE_QUESTION_INCLUDE,
        orderBy: [{ attemptCount: 'desc' }, { createdAt: 'desc' }],
        take: safeLimit * 2,
      });

      const diffRank: Record<Difficulty, number> = { EASY: 1, MEDIUM: 2, HARD: 3 };
      const anchorRank = diffRank[anchor.difficulty];

      for (const q of topicMatches) {
        if (byId.size >= safeLimit) break;
        if (byId.has(q.id)) continue;
        const qRank = diffRank[q.difficulty];
        const relationType: QuestionRelationType =
          qRank > anchorRank
            ? 'PROGRESSIVE'
            : qRank < anchorRank
              ? 'PREREQUISITE'
              : q.topicId === anchor.topicId
                ? 'SIMILAR'
                : 'SAME_CONCEPT_DIFFERENT_PATTERN';
        byId.set(q.id, {
          relationType,
          score: q.topicId === anchor.topicId ? 0.8 : 0.65,
          reason:
            relationType === 'PROGRESSIVE'
              ? 'Next difficulty step on this topic'
              : relationType === 'PREREQUISITE'
                ? 'Foundational step for this topic'
                : 'Same concept practice',
          question: q,
        });
      }
    }

    const candidates = [...byId.values()].sort((a, b) => b.score - a.score).slice(0, safeLimit);
    const candidateIds = candidates.map((c) => c.question.id);

    const [bookmarks, userAnswers, lockedQuestionIds] = candidateIds.length
      ? await Promise.all([
          this.prisma.userQuestionBookmark?.findMany?.({
            where: { userId, questionId: { in: candidateIds } },
            select: { questionId: true },
          }) ?? Promise.resolve([]),
          this.prisma.practiceAnswer?.findMany?.({
            where: { userId, questionId: { in: candidateIds }, skipped: false },
            select: { questionId: true, selectedLabels: true, numericValue: true, isCorrect: true, skipped: true, hintsUsed: true, mistakeCategory: true },
            orderBy: { answeredAt: 'desc' },
          }) ?? Promise.resolve([]),
          getActiveExamAndAttemptQuestionIds(this.prisma, userId),
        ])
      : [[], [], new Set<string>()];

    const bookmarkSet = new Set(bookmarks.map((b) => b.questionId));
    const answerByQ = new Map<string, (typeof userAnswers)[number]>();
    for (const a of userAnswers) {
      if (!answerByQ.has(a.questionId)) answerByQ.set(a.questionId, a);
    }

    const items = candidates.map((c) => {
      const ans = answerByQ.get(c.question.id) ?? null;
      const isLocked = lockedQuestionIds.has(c.question.id);
      return {
        relationType: c.relationType,
        score: round2(c.score),
        reason: c.reason,
        question: mapQuestionToPracticeDto(c.question, {
          hideKeys: !ans || isLocked,
          bookmarked: bookmarkSet.has(c.question.id),
          answer: ans,
        }),
      };
    });

    const grouped: Record<QuestionRelationType, typeof items> = {
      SIMILAR: items.filter((i) => i.relationType === 'SIMILAR'),
      PREREQUISITE: items.filter((i) => i.relationType === 'PREREQUISITE'),
      SAME_CONCEPT_DIFFERENT_PATTERN: items.filter((i) => i.relationType === 'SAME_CONCEPT_DIFFERENT_PATTERN'),
      PROGRESSIVE: items.filter((i) => i.relationType === 'PROGRESSIVE'),
    };

    return { questionId, items, grouped };
  }

  /**
   * Recommends the immediate next question after answering in adaptive/learn/practice modes.
   */
  async recommendNextQuestion(params: {
    question: { id: string; subjectId: string; chapterId: string | null; topicId: string | null; difficulty: Difficulty };
    userId: string;
    isCorrect: boolean;
    excludeIds: string[];
  }): Promise<{ relationType: QuestionRelationType; reason: string; question: PracticeSessionQuestionDto } | null> {
    const preferredTypes: QuestionRelationType[] = params.isCorrect
      ? ['PROGRESSIVE', 'SIMILAR', 'SAME_CONCEPT_DIFFERENT_PATTERN']
      : ['PREREQUISITE', 'SIMILAR', 'SAME_CONCEPT_DIFFERENT_PATTERN'];

    const rel = await (this.prisma.questionRelation?.findFirst?.({
      where: {
        questionId: params.question.id,
        relationType: { in: preferredTypes },
        relatedQuestionId: { notIn: params.excludeIds },
        relatedQuestion: PUBLISHED_QUESTION_WHERE,
      },
      orderBy: { score: 'desc' },
      include: { relatedQuestion: { include: PRACTICE_QUESTION_INCLUDE } },
    }) ?? Promise.resolve(null));

    if (rel?.relatedQuestion) {
      return {
        relationType: rel.relationType,
        reason: rel.reason ?? (params.isCorrect ? 'Step up difficulty' : 'Reinforce prerequisite'),
        question: mapQuestionToPracticeDto(rel.relatedQuestion, { hideKeys: true }),
      };
    }

    const targetDiff: Difficulty = params.isCorrect
      ? params.question.difficulty === 'EASY'
        ? 'MEDIUM'
        : 'HARD'
      : params.question.difficulty === 'HARD'
        ? 'MEDIUM'
        : 'EASY';

    const fallback = await this.prisma.question.findFirst({
      where: {
        ...PUBLISHED_QUESTION_WHERE,
        id: { notIn: params.excludeIds },
        difficulty: targetDiff,
        ...(params.question.topicId
          ? { topicId: params.question.topicId }
          : params.question.chapterId
            ? { chapterId: params.question.chapterId }
            : { subjectId: params.question.subjectId }),
      },
      include: PRACTICE_QUESTION_INCLUDE,
    });

    if (!fallback) return null;
    return {
      relationType: params.isCorrect ? 'PROGRESSIVE' : 'PREREQUISITE',
      reason: params.isCorrect
        ? `Recommended ${targetDiff.toLowerCase()} follow-up`
        : `Recommended ${targetDiff.toLowerCase()} foundation question`,
      question: mapQuestionToPracticeDto(fallback, { hideKeys: true }),
    };
  }
}
