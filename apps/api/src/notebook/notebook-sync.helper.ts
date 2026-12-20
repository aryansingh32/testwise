import type { MistakeCategory, NotebookSourceMode, QuestionType } from '@prisma/client';
import type { MistakeSourceMode } from '@testwise/shared';
import type { PrismaService } from '../common/prisma.service';
import { classifyMistake } from '../practice/intelligence.service';

export interface AttemptReleaseCheckInput {
  tournamentId?: string | null;
  tournament?: { status: string; endsAt: Date | string } | null;
}

/**
 * Authoritative answer-key release policy check matching AttemptsService.keyRelease.
 * NEVER exposes keys/mistakes for tests or tournaments whose answer key is not yet released.
 */
export function isAttemptAnswerKeyReleased(
  attempt: AttemptReleaseCheckInput,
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

export interface DuelAnswerOwnershipInput {
  side: string;
  userId?: string | null;
  playerKey?: string | null;
  duel: {
    teamSize?: number | null;
    playerAId: string;
    playerBId?: string | null;
  };
}

/**
 * Attributes a DuelAnswer row to `userId` accurately across 1v1 and 2v2/3v3/4v4 team matches.
 * Falls back to captain `side` ONLY for legacy 1v1 rows where `userId` is null.
 */
export function isMyDuelAnswer(da: DuelAnswerOwnershipInput, userId: string): boolean {
  if (da.userId != null) return da.userId === userId;
  if (da.playerKey && da.playerKey === userId) return true;
  const teamSize = da.duel.teamSize ?? 1;
  if (teamSize <= 1) {
    const mySide = da.duel.playerAId === userId ? 'A' : da.duel.playerBId === userId ? 'B' : null;
    return Boolean(mySide && da.side === mySide);
  }
  return false;
}

/**
 * Classifies a wrong DuelAnswer into MistakeCategory (`TIME_PRESSURE`, `GUESS`, `CALCULATION`, or `CONCEPTUAL`).
 */
export function classifyDuelMistake(params: {
  timeMs: number;
  secondsPerQuestion: number;
  questionType?: QuestionType | null;
  correctNumeric?: number | null;
  givenNumeric?: number | null;
}): MistakeCategory {
  const limitMs = Math.max(1000, params.secondsPerQuestion * 1000);
  if (params.timeMs >= limitMs * 0.75) {
    return 'TIME_PRESSURE';
  }
  if (params.timeMs >= 0 && params.timeMs < 3000) {
    return 'GUESS';
  }
  if (params.questionType === 'NUMERIC' && params.givenNumeric != null && params.correctNumeric != null) {
    const numericKind = classifyMistake({
      questionType: 'NUMERIC',
      expectedTimeSec: Math.max(60, params.secondsPerQuestion * 2),
      correctNumeric: params.correctNumeric,
      givenNumeric: params.givenNumeric,
      timeSpentSec: Math.max(11, Math.round(params.timeMs / 1000)),
    });
    if (numericKind === 'CALCULATION') return 'CALCULATION';
  }
  return 'CONCEPTUAL';
}

export function mapPracticeModeToNotebookSource(mode: string | null | undefined): NotebookSourceMode {
  if (mode === 'PYQ') return 'PYQ';
  if (mode === 'EXAM') return 'MOCK';
  return 'PRACTICE';
}

export function mapAttemptToNotebookSource(params: {
  tournamentId?: string | null;
  testKind?: string | null;
  hasSeries?: boolean;
}): NotebookSourceMode {
  if (params.tournamentId) return 'TEST_WAR';
  if (params.testKind === 'PREVIOUS_YEAR') return 'PYQ';
  if (params.hasSeries || params.testKind === 'SECTIONAL' || params.testKind === 'PRACTICE') {
    return 'TEST_SERIES';
  }
  return 'MOCK';
}

export function mapDuelToNotebookSource(mode: string | null | undefined): NotebookSourceMode {
  return mode === 'PAID' ? 'STAKE_DUEL' : 'QUIZ_BATTLE';
}

export const NOTEBOOK_SOURCE_LABELS: Record<MistakeSourceMode, { en: string; hi: string }> = {
  PRACTICE: { en: 'Practice Hub', hi: 'प्रैक्टिस हब' },
  QUIZ_BATTLE: { en: 'Quiz Battle', hi: 'क्विज़ बैटल' },
  STAKE_DUEL: { en: 'Stake Duel', hi: 'स्टेक ड्यूल' },
  TEST_WAR: { en: 'Test Wars', hi: 'टेस्ट वॉर्स' },
  TEST_SERIES: { en: 'Test Series', hi: 'टेस्ट सीरीज़' },
  MOCK: { en: 'Mock Tests', hi: 'मॉक टेस्ट' },
  PYQ: { en: 'Previous Year (PYQ)', hi: 'पिछले वर्षों के प्रश्न' },
  MANUAL: { en: 'Saved Manually', hi: 'मैन्युअल सहेजे गए' },
};

export interface DiscoveredNotebookOccurrence {
  questionId: string;
  sourceType: string;
  sourceRefId: string;
  sourceMode: NotebookSourceMode;
  sourceLabelEn: string;
  sourceLabelHi: string | null;
  examId: string | null;
  selectedLabels: string[];
  numericValue: number | null;
  isCorrect: boolean;
  mistakeCategory: MistakeCategory | null;
  occurredAt: Date;
  bookmarkFlag?: boolean;
  bookmarkNote?: string | null;
  bookmarkUpdatedAt?: Date;
}

export interface QuestionTaxonomyMeta {
  id: string;
  examId: string | null;
  subjectId: string;
  chapterId: string | null;
  topicId: string | null;
  subtopicId: string | null;
}

/**
 * Idempotently creates/updates canonical `NotebookEntry` (`userId, questionId`) and deduplicated
 * `NotebookOccurrence` (`entryId, sourceType, sourceRefId`) rows from a batch of discovered occurrences.
 */
export async function upsertNotebookMistakeBatch(
  prisma: PrismaService,
  userId: string,
  items: DiscoveredNotebookOccurrence[],
  preloadedQuestions?: Map<string, QuestionTaxonomyMeta>,
): Promise<{ entriesCreated: number; occurrencesAdded: number }> {
  if (!items.length || !prisma.notebookEntry || !prisma.notebookOccurrence || !prisma.question) {
    return { entriesCreated: 0, occurrencesAdded: 0 };
  }

  const byQuestion = new Map<string, DiscoveredNotebookOccurrence[]>();
  for (const item of items) {
    if (!item.questionId) continue;
    const list = byQuestion.get(item.questionId) ?? [];
    list.push(item);
    byQuestion.set(item.questionId, list);
  }
  const qIds = [...byQuestion.keys()];
  if (!qIds.length) return { entriesCreated: 0, occurrencesAdded: 0 };

  let qMetaMap = preloadedQuestions;
  if (!qMetaMap) {
    const qRows = await prisma.question.findMany({
      where: { id: { in: qIds } },
      select: {
        id: true,
        examId: true,
        subjectId: true,
        chapterId: true,
        topicId: true,
        subtopicId: true,
      },
    });
    qMetaMap = new Map(qRows.map((q) => [q.id, q]));
  }

  const validQIds = qIds.filter((id) => qMetaMap!.has(id));
  if (!validQIds.length) return { entriesCreated: 0, occurrencesAdded: 0 };

  const existingEntries = await prisma.notebookEntry.findMany({
    where: { userId, questionId: { in: validQIds } },
    include: {
      occurrences: {
        select: { id: true, sourceType: true, sourceRefId: true, isCorrect: true, occurredAt: true },
      },
    },
  });
  const entryByQ = new Map(existingEntries.map((e) => [e.questionId, e]));

  let entriesCreated = 0;
  let occurrencesAdded = 0;

  for (const questionId of validQIds) {
    const qMeta = qMetaMap.get(questionId)!;
    const occList = byQuestion.get(questionId)!;
    // Deduplicate incoming occurrences by sourceType:sourceRefId
    const dedupMap = new Map<string, DiscoveredNotebookOccurrence>();
    for (const o of occList) {
      dedupMap.set(`${o.sourceType}:${o.sourceRefId}`, o);
    }
    const deduped = [...dedupMap.values()].sort(
      (a, b) => b.occurredAt.getTime() - a.occurredAt.getTime(),
    );

    const existing = entryByQ.get(questionId);
    if (!existing) {
      const wrongOccs = deduped.filter((o) => !o.isCorrect);
      const primary = wrongOccs[0] ?? deduped[0];
      const examId = primary.examId ?? qMeta.examId ?? null;
      const chapterKey = examId ? `exam:${examId}` : `source:${primary.sourceMode}`;
      const latestWrongAt =
        wrongOccs.length > 0
          ? new Date(Math.max(...wrongOccs.map((o) => o.occurredAt.getTime())))
          : primary.occurredAt;
      const bmItem = deduped.find((o) => o.bookmarkFlag);

      try {
        const created = await prisma.notebookEntry.create({
          data: {
            userId,
            questionId,
            chapterKey,
            sourceMode: primary.sourceMode,
            examId,
            subjectId: qMeta.subjectId,
            chapterId: qMeta.chapterId,
            topicId: qMeta.topicId,
            subtopicId: qMeta.subtopicId,
            mistakeCategory: wrongOccs[0]?.mistakeCategory ?? null,
            status: 'UNRESOLVED',
            bookmarked: Boolean(bmItem),
            personalNote: bmItem?.bookmarkNote?.trim() || null,
            wrongCount: wrongOccs.length,
            lastWrongAt: latestWrongAt,
          },
        });
        entriesCreated += 1;

        const occCreateData = deduped.map((o) => ({
          entryId: created.id,
          sourceType: o.sourceType,
          sourceRefId: o.sourceRefId,
          sourceMode: o.sourceMode,
          sourceLabelEn: o.sourceLabelEn,
          sourceLabelHi: o.sourceLabelHi,
          examId: o.examId ?? qMeta.examId ?? null,
          selectedLabels: o.selectedLabels,
          numericValue: o.numericValue,
          isCorrect: o.isCorrect,
          mistakeCategory: o.mistakeCategory,
          occurredAt: o.occurredAt,
        }));
        if (typeof prisma.notebookOccurrence.createMany === 'function') {
          const res = await prisma.notebookOccurrence.createMany({
            data: occCreateData,
            skipDuplicates: true,
          });
          occurrencesAdded += res?.count ?? occCreateData.length;
        } else {
          for (const row of occCreateData) {
            await prisma.notebookOccurrence.create({ data: row }).catch(() => undefined);
            occurrencesAdded += 1;
          }
        }
      } catch {
        // Concurrent create (P2002): re-fetch and fall back to occurrence backfill
        const raced = await prisma.notebookEntry.findUnique({
          where: { userId_questionId: { userId, questionId } },
          include: {
            occurrences: {
              select: { id: true, sourceType: true, sourceRefId: true, isCorrect: true, occurredAt: true },
            },
          },
        });
        if (raced) {
          occurrencesAdded += await appendMissingOccurrences(prisma, raced, qMeta, deduped);
        }
      }
      continue;
    }

    occurrencesAdded += await appendMissingOccurrences(prisma, existing, qMeta, deduped);
  }

  return { entriesCreated, occurrencesAdded };
}

async function appendMissingOccurrences(
  prisma: PrismaService,
  existing: {
    id: string;
    status: string;
    wrongCount: number;
    lastWrongAt: Date;
    masteredAt: Date | null;
    bookmarked: boolean;
    personalNote: string | null;
    mistakeCategory: MistakeCategory | null;
    updatedAt: Date;
    occurrences: Array<{ sourceType: string; sourceRefId: string; isCorrect: boolean; occurredAt: Date }>;
  },
  qMeta: QuestionTaxonomyMeta,
  deduped: DiscoveredNotebookOccurrence[],
): Promise<number> {
  const seenKeys = new Set(existing.occurrences.map((o) => `${o.sourceType}:${o.sourceRefId}`));
  const missing = deduped.filter((o) => !seenKeys.has(`${o.sourceType}:${o.sourceRefId}`));
  if (!missing.length) return 0;

  const occCreateData = missing.map((o) => ({
    entryId: existing.id,
    sourceType: o.sourceType,
    sourceRefId: o.sourceRefId,
    sourceMode: o.sourceMode,
    sourceLabelEn: o.sourceLabelEn,
    sourceLabelHi: o.sourceLabelHi,
    examId: o.examId ?? qMeta.examId ?? null,
    selectedLabels: o.selectedLabels,
    numericValue: o.numericValue,
    isCorrect: o.isCorrect,
    mistakeCategory: o.mistakeCategory,
    occurredAt: o.occurredAt,
  }));

  let addedCount = 0;
  if (typeof prisma.notebookOccurrence.createMany === 'function') {
    const res = await prisma.notebookOccurrence.createMany({
      data: occCreateData,
      skipDuplicates: true,
    });
    addedCount = res?.count ?? occCreateData.length;
  } else {
    for (const row of occCreateData) {
      await prisma.notebookOccurrence.create({ data: row }).catch(() => undefined);
      addedCount += 1;
    }
  }

  const newWrong = missing.filter((o) => !o.isCorrect);
  const bmItem = missing.find((o) => o.bookmarkFlag);

  if (newWrong.length > 0 || (bmItem && !existing.bookmarked)) {
    const totalWrongOccs =
      existing.occurrences.filter((o) => !o.isCorrect).length + newWrong.length;
    const maxNewWrongAt =
      newWrong.length > 0
        ? new Date(Math.max(...newWrong.map((o) => o.occurredAt.getTime())))
        : existing.lastWrongAt;
    const nextLastWrongAt =
      maxNewWrongAt.getTime() > existing.lastWrongAt.getTime()
        ? maxNewWrongAt
        : existing.lastWrongAt;

    const shouldRegressMastered =
      newWrong.length > 0 &&
      existing.status === 'MASTERED' &&
      (!existing.masteredAt || maxNewWrongAt.getTime() > existing.masteredAt.getTime());

    await prisma.notebookEntry.update({
      where: { id: existing.id },
      data: {
        ...(newWrong.length > 0 && {
          wrongCount: Math.max(existing.wrongCount + newWrong.length, totalWrongOccs),
          lastWrongAt: nextLastWrongAt,
          mistakeCategory: newWrong[0].mistakeCategory ?? existing.mistakeCategory,
        }),
        ...(shouldRegressMastered && {
          status: 'UNRESOLVED',
          masteredAt: null,
        }),
        ...(bmItem && !existing.bookmarked && { bookmarked: true }),
        ...(bmItem?.bookmarkNote && !existing.personalNote && {
          personalNote: bmItem.bookmarkNote.trim() || null,
        }),
      },
    });
  }

  return addedCount;
}
