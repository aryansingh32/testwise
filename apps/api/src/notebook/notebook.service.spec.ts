import { ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  CONFIG_REGISTRY,
  notebookEntryCreateSchema,
  notebookEntryPatchSchema,
  notebookPdfExportSchema,
  notebookReattemptSchema,
} from '@testwise/shared';
import { AttemptsService } from '../attempts/attempts.service';
import { UserAuthGuard } from '../common/auth.guards';
import { ZodPipe } from '../common/zod.pipe';
import { PracticeService } from '../practice/practice.service';
import { NotebookPdfService } from './notebook-pdf.service';
import {
  classifyDuelMistake,
  isAttemptAnswerKeyReleased,
  isMyDuelAnswer,
} from './notebook-sync.helper';
import { NotebookController } from './notebook.controller';
import { NotebookService } from './notebook.service';

function makeQuestion(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    refId: `REF-${id}`,
    examId: 'exam-1',
    subjectId: 'sub-1',
    chapterId: 'chap-1',
    topicId: 'top-1',
    subtopicId: null,
    status: 'APPROVED',
    publishEligible: true,
    difficulty: 'MEDIUM',
    type: 'MCQ_SINGLE',
    textEn: `Solve $x^2 - 4 = 0$ for ${id}`,
    textHi: `${id} के लिए $x^2 - 4 = 0$ हल करें`,
    imageUrl: null,
    contentBlocks: [{ type: 'math', latex: '\\frac{a}{b} + \\sqrt{16} = 6', display: false }],
    passage: null,
    options: [
      { label: 'A', textEn: '1', textHi: '1', imageUrl: null, contentBlocks: null, sortOrder: 0 },
      { label: 'B', textEn: '2', textHi: '2', imageUrl: null, contentBlocks: null, sortOrder: 1 },
      { label: 'C', textEn: '3', textHi: '3', imageUrl: null, contentBlocks: null, sortOrder: 2 },
      { label: 'D', textEn: '4', textHi: '4', imageUrl: null, contentBlocks: null, sortOrder: 3 },
    ],
    correctLabels: ['B'],
    correctNumeric: null,
    numericTolerance: null,
    answerSpec: { kind: 'SINGLE', correctLabel: 'B' },
    solutionEn: 'Factorizing gives $(x-2)(x+2)=0$, so $x=2$.',
    solutionHi: 'गुणनखंड करने पर $(x-2)(x+2)=0$, अतः $x=2$।',
    solutionImageUrl: null,
    solutionBlocks: null,
    solutionDetails: {
      conceptAndFormula: { summary: 'Difference of squares', keyFormulas: ['a^2 - b^2 = (a-b)(a+b)'] },
      stepByStep: [{ stepNumber: 1, title: 'Factor', content: 'Write $x^2 - 4 = (x-2)(x+2)$' }],
      shortcutMethod: { title: 'Direct Square Root', content: '$x = \\pm\\sqrt{4} = \\pm 2$', timeSavedSec: 12 },
    },
    expectedTimeSec: 40,
    exam: { id: 'exam-1', slug: 'ssc-cgl', nameEn: 'SSC CGL', nameHi: 'एसएससी सीजीएल' },
    subject: { id: 'sub-1', slug: 'maths', nameEn: 'Mathematics', nameHi: 'गणित' },
    chapter: { id: 'chap-1', slug: 'algebra', nameEn: 'Algebra', nameHi: 'बीजगणित' },
    topic: { id: 'top-1', slug: 'quadratics', nameEn: 'Quadratics', nameHi: 'द्विघात' },
    ...overrides,
  };
}

function makeInMemoryNotebookPrisma(questionsList: Array<ReturnType<typeof makeQuestion>>) {
  const qMap = new Map(questionsList.map((q) => [q.id, q]));
  const entries: Array<Record<string, unknown>> = [];
  const occurrences: Array<Record<string, unknown>> = [];
  const masteries = new Map<string, Record<string, unknown>>();
  const userStates = new Map<string, Record<string, unknown>>();
  let seq = 1;

  const hydrateEntry = (e: Record<string, unknown>) => {
    const q = qMap.get(e.questionId as string)!;
    return {
      ...e,
      exam: q.exam,
      question: q,
      occurrences: occurrences
        .filter((o) => o.entryId === e.id)
        .sort((a, b) => (b.occurredAt as Date).getTime() - (a.occurredAt as Date).getTime()),
    };
  };

  const matchClause = (e: Record<string, unknown>, clause: Record<string, unknown>): boolean => {
    if (!clause || typeof clause !== 'object') return true;
    if (Array.isArray(clause.AND)) return (clause.AND as Array<Record<string, unknown>>).every((c) => matchClause(e, c));
    if (Array.isArray(clause.OR)) return (clause.OR as Array<Record<string, unknown>>).some((c) => matchClause(e, c));
    if (clause.dismissedAt === null && e.dismissedAt != null) return false;
    if (clause.userId !== undefined && e.userId !== clause.userId) return false;
    if (clause.examId !== undefined && e.examId !== clause.examId) return false;
    if (clause.subjectId !== undefined && e.subjectId !== clause.subjectId) return false;
    if (clause.chapterId !== undefined && e.chapterId !== clause.chapterId) return false;
    if (clause.topicId !== undefined && e.topicId !== clause.topicId) return false;
    if (clause.chapterKey !== undefined && e.chapterKey !== clause.chapterKey) return false;
    if (clause.bookmarked !== undefined && e.bookmarked !== clause.bookmarked) return false;
    if (clause.highlighted !== undefined && e.highlighted !== clause.highlighted) return false;
    if (clause.customSection !== undefined && e.customSection !== clause.customSection) return false;
    if (clause.status !== undefined) {
      if (typeof clause.status === 'string' && e.status !== clause.status) return false;
      if (typeof clause.status === 'object' && clause.status !== null && 'in' in clause.status) {
        if (!((clause.status as { in: string[] }).in.includes(e.status as string))) return false;
      }
    }
    if (clause.id && typeof clause.id === 'object' && 'in' in (clause.id as object)) {
      if (!((clause.id as { in: string[] }).in.includes(e.id as string))) return false;
    }
    if (clause.sourceMode !== undefined && e.sourceMode !== clause.sourceMode) return false;
    if (clause.occurrences && typeof clause.occurrences === 'object' && 'some' in (clause.occurrences as object)) {
      const some = (clause.occurrences as { some: Record<string, unknown> }).some;
      const occs = occurrences.filter((o) => o.entryId === e.id);
      if (!occs.some((o) => (some.sourceMode ? o.sourceMode === some.sourceMode : true))) return false;
    }
    if (clause.tags && typeof clause.tags === 'object' && 'has' in (clause.tags as object)) {
      if (!((e.tags as string[]) ?? []).includes((clause.tags as { has: string }).has)) return false;
    }
    return true;
  };

  const prisma: Record<string, unknown> = {
    question: {
      findMany: jest.fn(async ({ where }: { where?: { id?: { in?: string[] } } } = {}) => {
        if (where?.id?.in) return where.id.in.map((id) => qMap.get(id)).filter(Boolean);
        return [...qMap.values()];
      }),
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => qMap.get(where.id) ?? null),
    },
    notebookEntry: {
      findMany: jest.fn(async ({ where, take, skip }: { where?: Record<string, unknown>; take?: number; skip?: number } = {}) => {
        const filtered = entries.filter((e) => !where || matchClause(e, where)).map(hydrateEntry);
        const start = skip ?? 0;
        return typeof take === 'number' ? filtered.slice(start, start + take) : filtered.slice(start);
      }),
      count: jest.fn(async ({ where }: { where?: Record<string, unknown> } = {}) => {
        return entries.filter((e) => !where || matchClause(e, where)).length;
      }),
      findUnique: jest.fn(async ({ where }: { where: { id?: string; userId_questionId?: { userId: string; questionId: string } } }) => {
        const found = where.id
          ? entries.find((e) => e.id === where.id)
          : where.userId_questionId
            ? entries.find(
                (e) =>
                  e.userId === where.userId_questionId!.userId &&
                  e.questionId === where.userId_questionId!.questionId,
              )
            : null;
        return found ? hydrateEntry(found) : null;
      }),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const dup = entries.find((e) => e.userId === data.userId && e.questionId === data.questionId);
        if (dup) throw new Error('Unique constraint failed');
        const now = new Date();
        const row: Record<string, unknown> = {
          id: `ne-${seq++}`,
          tags: [],
          bookmarked: false,
          highlighted: false,
          personalNote: null,
          customSection: null,
          reattemptCount: 0,
          reattemptCorrectCount: 0,
          lastReviewedAt: null,
          masteredAt: null,
          createdAt: now,
          updatedAt: now,
          ...data,
        };
        entries.push(row);
        return hydrateEntry(row);
      }),
      upsert: jest.fn(async ({ where, create, update }: { where: { userId_questionId: { userId: string; questionId: string } }; create: Record<string, unknown>; update: Record<string, unknown> }) => {
        const existing = entries.find(
          (e) =>
            e.userId === where.userId_questionId.userId &&
            e.questionId === where.userId_questionId.questionId,
        );
        if (existing) {
          Object.assign(existing, update, { updatedAt: new Date() });
          return hydrateEntry(existing);
        }
        return (prisma.notebookEntry as { create: Function }).create({ data: create });
      }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = entries.find((e) => e.id === where.id);
        if (!row) throw new Error('Not found');
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === 'object' && 'increment' in v) {
            row[k] = Number(row[k] ?? 0) + Number((v as { increment: number }).increment);
          } else {
            row[k] = v;
          }
        }
        row.updatedAt = new Date();
        return hydrateEntry(row);
      }),
      delete: jest.fn(async ({ where }: { where: { id: string } }) => {
        const idx = entries.findIndex((e) => e.id === where.id);
        if (idx < 0) throw new Error('Not found');
        const [removed] = entries.splice(idx, 1);
        for (let i = occurrences.length - 1; i >= 0; i -= 1) {
          if (occurrences[i].entryId === where.id) occurrences.splice(i, 1);
        }
        return removed;
      }),
    },
    notebookOccurrence: {
      createMany: jest.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => {
        let count = 0;
        for (const item of data) {
          const exists = occurrences.some(
            (o) =>
              o.entryId === item.entryId &&
              o.sourceType === item.sourceType &&
              o.sourceRefId === item.sourceRefId,
          );
          if (!exists) {
            occurrences.push({ id: `no-${seq++}`, ...item });
            count += 1;
          }
        }
        return { count };
      }),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `no-${seq++}`, ...data };
        occurrences.push(row);
        return row;
      }),
      upsert: jest.fn(async ({ where, create }: { where: { entryId_sourceType_sourceRefId: { entryId: string; sourceType: string; sourceRefId: string } }; create: Record<string, unknown> }) => {
        const key = where.entryId_sourceType_sourceRefId;
        const found = occurrences.find(
          (o) => o.entryId === key.entryId && o.sourceType === key.sourceType && o.sourceRefId === key.sourceRefId,
        );
        if (found) return found;
        const row = { id: `no-${seq++}`, ...create };
        occurrences.push(row);
        return row;
      }),
    },
    notebookUserState: {
      findUnique: jest.fn(async ({ where }: { where: { userId: string } }) => userStates.get(where.userId) ?? null),
      upsert: jest.fn(async ({ where, create, update }: { where: { userId: string }; create: Record<string, unknown>; update: Record<string, unknown> }) => {
        const existing = userStates.get(where.userId);
        const next = existing ? { ...existing, ...update } : { ...create };
        userStates.set(where.userId, next);
        return next;
      }),
    },
    userTopicMastery: {
      findUnique: jest.fn(async ({ where }: { where: { userId_scopeKey: { userId: string; scopeKey: string } } }) => {
        return masteries.get(`${where.userId_scopeKey.userId}:${where.userId_scopeKey.scopeKey}`) ?? null;
      }),
      upsert: jest.fn(async ({ where, create, update }: { where: { userId_scopeKey: { userId: string; scopeKey: string } }; create: Record<string, unknown>; update: Record<string, unknown> }) => {
        const k = `${where.userId_scopeKey.userId}:${where.userId_scopeKey.scopeKey}`;
        const next = masteries.has(k) ? { ...masteries.get(k)!, ...update } : { ...create };
        masteries.set(k, next);
        return next;
      }),
    },
    user: {
      findUnique: jest.fn(async () => ({ displayName: 'Aarav Sharma' })),
    },
    practiceAnswer: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    attempt: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    attemptAnswer: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    duelAnswer: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    userQuestionBookmark: {
      findMany: jest.fn().mockResolvedValue([]),
    },
  };

  return { prisma, entries, occurrences, masteries };
}

function makeConfigMock(notebookOverrides: Record<string, unknown> = {}) {
  const defaultNotebook = {
    ...CONFIG_REGISTRY['notebook.config'].default,
    ...notebookOverrides,
  };
  return {
    get: jest.fn(async (key: string) => {
      if (key === 'notebook.config') return defaultNotebook;
      if (key === 'results.policy') return { multiSelectScoring: 'ALL_OR_NOTHING' };
      return {};
    }),
  };
}

describe('Mistakes Notebook, Teammates Sync, Answer-Key Policy & Branded PDF Studio', () => {
  describe('Canonical deduplication, 2v2/4v4 teammate attribution & unreleased attempt policy', () => {
    it('deduplicates Quiz Battle + Practice wrong answers into 1 canonical NotebookEntry with 2 NotebookOccurrences and excludes unreleased attempts', async () => {
      const qShared = makeQuestion('q-shared');
      const qUnreleased = makeQuestion('q-locked');
      const qTeammateOnly = makeQuestion('q-cap');
      const { prisma, entries, occurrences } = makeInMemoryNotebookPrisma([
        qShared,
        qUnreleased,
        qTeammateOnly,
      ]);

      (prisma.practiceAnswer as { findMany: jest.Mock }).findMany.mockResolvedValue([
        {
          id: 'pa-1',
          questionId: 'q-shared',
          selectedLabels: ['A'],
          numericValue: null,
          mistakeCategory: 'CONCEPTUAL',
          answeredAt: new Date('2026-12-10T10:00:00Z'),
          session: { id: 'ps-1', mode: 'PRACTICE', titleEn: 'Algebra Drill', titleHi: null, examId: 'exam-1' },
        },
      ]);

      // Released mock attempt + Unreleased tournament attempt (AFTER_RESULTS while LIVE)
      (prisma.attemptAnswer as { findMany: jest.Mock }).findMany.mockResolvedValue([
        {
          id: 'aa-locked',
          questionId: 'q-locked',
          selectedLabels: ['C'],
          numericValue: null,
          updatedAt: new Date('2026-12-12T10:00:00Z'),
          attempt: {
            id: 'att-locked',
            tournamentId: 'tour-live',
            submittedAt: new Date('2026-12-12T10:00:00Z'),
            test: {
              id: 'test-locked',
              titleEn: 'Live Sunday War',
              titleHi: null,
              examId: 'exam-1',
              kind: 'TOURNAMENT',
              answerKeyPolicy: 'AFTER_RESULTS',
              series: [],
            },
            tournament: {
              status: 'LIVE',
              endsAt: new Date(Date.now() + 3600_000),
              titleEn: 'Live Sunday War',
              titleHi: null,
              examId: 'exam-1',
            },
          },
        },
      ]);

      // 2v2 team duel: user-1 is teammate on Side A; captain-a also got q-cap wrong on Side A
      (prisma.duelAnswer as { findMany: jest.Mock }).findMany.mockResolvedValue([
        {
          id: 'da-mine',
          side: 'A',
          userId: 'user-1',
          playerKey: 'user-1',
          questionIndex: 0,
          questionId: 'q-shared',
          selectedLabels: ['D'],
          numericValue: null,
          mistakeCategory: 'TIME_PRESSURE',
          createdAt: new Date('2026-12-11T10:00:00Z'),
          duel: {
            id: 'duel-2v2',
            mode: 'RANKED',
            teamSize: 2,
            examId: 'exam-1',
            playerAId: 'captain-a',
            playerBId: 'captain-b',
            questionSnapshots: [{ id: 'q-shared' }, { id: 'q-cap' }],
            paper: null,
            finishedAt: new Date('2026-12-11T10:00:00Z'),
            subject: { nameEn: 'Mathematics', nameHi: 'गणित' },
          },
        },
        {
          id: 'da-captain',
          side: 'A',
          userId: 'captain-a',
          playerKey: 'captain-a',
          questionIndex: 1,
          questionId: 'q-cap',
          selectedLabels: ['A'],
          numericValue: null,
          mistakeCategory: 'GUESS',
          createdAt: new Date('2026-12-11T10:01:00Z'),
          duel: {
            id: 'duel-2v2',
            mode: 'RANKED',
            teamSize: 2,
            examId: 'exam-1',
            playerAId: 'captain-a',
            playerBId: 'captain-b',
            questionSnapshots: [{ id: 'q-shared' }, { id: 'q-cap' }],
            paper: null,
            finishedAt: new Date('2026-12-11T10:00:00Z'),
            subject: { nameEn: 'Mathematics', nameHi: 'गणित' },
          },
        },
      ]);

      const svc = new NotebookService(prisma as never, makeConfigMock() as never);
      const firstSync = await svc.syncUserNotebook('user-1');

      expect(firstSync).toEqual({ synced: true, entriesCreated: 1, occurrencesAdded: 2 });
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        userId: 'user-1',
        questionId: 'q-shared',
        wrongCount: 2,
      });
      expect(occurrences).toHaveLength(2);
      expect(occurrences.map((o) => o.sourceMode).sort()).toEqual(['PRACTICE', 'QUIZ_BATTLE']);

      // Unreleased attempt & captain's answer must never appear
      expect(entries.find((e) => e.questionId === 'q-locked')).toBeUndefined();
      expect(entries.find((e) => e.questionId === 'q-cap')).toBeUndefined();

      // Second sync is idempotent (zero duplicate entries/occurrences)
      const secondSync = await svc.syncUserNotebook('user-1');
      expect(secondSync).toEqual({ synced: true, entriesCreated: 0, occurrencesAdded: 0 });
      expect(entries).toHaveLength(1);
      expect(occurrences).toHaveLength(2);
    });

    it('accurately checks isMyDuelAnswer across 1v1 legacy and 2v2/4v4 team duels and classifies duel mistakes', () => {
      expect(
        isMyDuelAnswer(
          { side: 'B', userId: null, duel: { teamSize: 1, playerAId: 'a1', playerBId: 'b1' } },
          'b1',
        ),
      ).toBe(true);
      expect(
        isMyDuelAnswer(
          { side: 'A', userId: 'teammate-4', duel: { teamSize: 4, playerAId: 'cap-a', playerBId: 'cap-b' } },
          'teammate-4',
        ),
      ).toBe(true);
      expect(
        isMyDuelAnswer(
          { side: 'A', userId: 'cap-a', duel: { teamSize: 4, playerAId: 'cap-a', playerBId: 'cap-b' } },
          'teammate-4',
        ),
      ).toBe(false);

      expect(isAttemptAnswerKeyReleased({ tournamentId: null }, 'ON_SUBMIT')).toBe(true);
      expect(isAttemptAnswerKeyReleased({ tournamentId: null }, 'NEVER')).toBe(false);
      expect(
        isAttemptAnswerKeyReleased(
          { tournamentId: 't1', tournament: { status: 'LIVE', endsAt: new Date(Date.now() + 60_000) } },
          'AFTER_WINDOW',
        ),
      ).toBe(false);
      expect(
        isAttemptAnswerKeyReleased(
          { tournamentId: 't1', tournament: { status: 'LIVE', endsAt: new Date(Date.now() - 60_000) } },
          'AFTER_WINDOW',
        ),
      ).toBe(true);

      expect(classifyDuelMistake({ timeMs: 16_000, secondsPerQuestion: 20 })).toBe('TIME_PRESSURE');
      expect(classifyDuelMistake({ timeMs: 1_500, secondsPerQuestion: 20 })).toBe('GUESS');
      expect(
        classifyDuelMistake({
          timeMs: 8_000,
          secondsPerQuestion: 20,
          questionType: 'NUMERIC',
          correctNumeric: 25,
          givenNumeric: -25,
        }),
      ).toBe('CALCULATION');
      expect(classifyDuelMistake({ timeMs: 8_000, secondsPerQuestion: 20 })).toBe('CONCEPTUAL');
    });
  });

  describe('Personal annotations, ownership isolation, reattempts & revision practice', () => {
    it('supports personal note/tag/status edits without mutating Question, enforces ownership, and handles inline reattemptEntry', async () => {
      const q1 = makeQuestion('q1');
      const { prisma, masteries } = makeInMemoryNotebookPrisma([q1]);
      (prisma.practiceAnswer as { findMany: jest.Mock }).findMany.mockResolvedValue([
        {
          id: 'pa-1',
          questionId: 'q1',
          selectedLabels: ['A'],
          numericValue: null,
          mistakeCategory: 'CONCEPTUAL',
          answeredAt: new Date(),
          session: { id: 'ps-1', mode: 'PRACTICE', titleEn: 'Algebra', titleHi: null, examId: 'exam-1' },
        },
      ]);

      const practiceMock = {
        createSession: jest.fn(async (_uid: string, dto: Record<string, unknown>) => ({
          id: 'ps-rev-1',
          mode: dto.mode,
          questionIds: dto.questionIds,
        })),
      };
      const svc = new NotebookService(prisma as never, makeConfigMock() as never, practiceMock as never);
      const list = await svc.listNotebook('user-1');
      expect(list.entries).toHaveLength(1);
      const entryId = list.entries[0].id;

      // Another student cannot read, edit, reattempt, or delete user-1's entry
      await expect(svc.getEntry('attacker', entryId)).rejects.toThrow(NotFoundException);
      await expect(svc.patchEntry('attacker', entryId, { personalNote: 'hack' })).rejects.toThrow(NotFoundException);
      await expect(svc.deleteEntry('attacker', entryId)).rejects.toThrow(NotFoundException);

      // Patch personal annotations without mutating Question
      const patched = await svc.patchEntry('user-1', entryId, {
        personalNote: 'Remember both +2 and -2 roots!',
        tags: ['algebra', 'roots'],
        bookmarked: true,
        highlighted: true,
        customSection: 'High Yield Algebra',
      });
      expect(patched.personalNote).toBe('Remember both +2 and -2 roots!');
      expect(patched.tags).toEqual(['algebra', 'roots']);
      expect(patched.customSection).toBe('High Yield Algebra');
      expect(q1.textEn).toContain('Solve $x^2 - 4 = 0$');

      // Wrong reattempt increments wrongCount and sets NEEDS_REVIEW
      const wrongTry = await svc.reattemptEntry('user-1', entryId, {
        selectedLabels: ['C'],
        markMasteredOnCorrect: true,
      });
      expect(wrongTry.isCorrect).toBe(false);
      expect(wrongTry.entry.status).toBe('NEEDS_REVIEW');
      expect(wrongTry.entry.reattemptCount).toBe(1);
      expect(wrongTry.entry.wrongCount).toBe(2);

      // Correct reattempt marks MASTERED and updates UserTopicMastery
      const rightTry = await svc.reattemptEntry('user-1', entryId, {
        selectedLabels: ['B'],
        markMasteredOnCorrect: true,
      });
      expect(rightTry.isCorrect).toBe(true);
      expect(rightTry.entry.status).toBe('MASTERED');
      expect(rightTry.entry.reattemptCount).toBe(2);
      expect(rightTry.entry.reattemptCorrectCount).toBe(1);
      expect(masteries.size).toBe(1);

      // Launch revision practice session scoped to selected notebook entries
      const revSession = await svc.createRevisionPractice('user-1', {
        entryIds: [entryId],
        count: 5,
      });
      expect(practiceMock.createSession).toHaveBeenCalledWith(
        'user-1',
        expect.objectContaining({ mode: 'MISTAKE', questionIds: [q1.id] }),
      );
      expect(revSession.id).toBe('ps-rev-1');

      // Persist resume state
      const state = await svc.updateState('user-1', {
        lastChapterKey: 'exam:exam-1',
        lastEntryId: entryId,
      });
      expect(state.lastChapterKey).toBe('exam:exam-1');
    });
  });

  describe('AttemptsService.mistakes(), AttemptsService.submit() mastery/sync & PracticeService MISTAKE mode', () => {
    it('attributes 2v2 teammate mistakes in AttemptsService.mistakes() and blocks unreleased tournament mistakes in PracticeService MISTAKE mode', async () => {
      const qSafe = makeQuestion('q-safe');
      const qLocked = makeQuestion('q-locked');
      const qTeammate = makeQuestion('q-teammate');

      const attemptsPrisma = {
        attemptAnswer: {
          findMany: jest.fn().mockResolvedValue([]),
        },
        duelAnswer: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'da-tm',
              side: 'A',
              userId: 'teammate-2',
              playerKey: 'teammate-2',
              questionIndex: 0,
              questionId: 'q-teammate',
              selectedLabels: ['A'],
              numericValue: null,
              duel: {
                id: 'duel-team',
                teamSize: 2,
                playerAId: 'cap-a',
                playerBId: 'cap-b',
                questionSnapshots: [
                  {
                    id: 'q-teammate',
                    type: 'MCQ_SINGLE',
                    textEn: qTeammate.textEn,
                    textHi: qTeammate.textHi,
                    imageUrl: null,
                    options: qTeammate.options,
                    correct: 'B',
                  },
                ],
                paper: null,
              },
            },
            {
              id: 'da-cap',
              side: 'A',
              userId: 'cap-a',
              playerKey: 'cap-a',
              questionIndex: 0,
              questionId: 'q-safe',
              selectedLabels: ['A'],
              numericValue: null,
              duel: {
                id: 'duel-team',
                teamSize: 2,
                playerAId: 'cap-a',
                playerBId: 'cap-b',
                questionSnapshots: [
                  {
                    id: 'q-safe',
                    type: 'MCQ_SINGLE',
                    textEn: qSafe.textEn,
                    textHi: null,
                    imageUrl: null,
                    options: qSafe.options,
                    correct: 'B',
                  },
                ],
                paper: null,
              },
            },
          ]),
        },
      };

      const attemptsSvc = new AttemptsService(
        attemptsPrisma as never,
        makeConfigMock() as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      const tmMistakes = await attemptsSvc.mistakes('teammate-2');
      expect(tmMistakes).toHaveLength(1);
      expect(tmMistakes[0].id).toBe('q-teammate');

      // PracticeService MISTAKE mode must exclude unreleased AttemptAnswer (AFTER_RESULTS while LIVE)
      const practicePrisma = {
        notebookEntry: { findMany: jest.fn().mockResolvedValue([]) },
        practiceAnswer: { findMany: jest.fn().mockResolvedValue([{ questionId: 'q-safe' }]) },
        attemptAnswer: {
          findMany: jest.fn().mockResolvedValue([
            {
              questionId: 'q-locked',
              attempt: {
                tournamentId: 't-live',
                test: { answerKeyPolicy: 'AFTER_RESULTS' },
                tournament: { status: 'LIVE', endsAt: new Date(Date.now() + 60_000) },
              },
            },
          ]),
        },
        duelAnswer: { findMany: jest.fn().mockResolvedValue([]) },
        question: {
          findMany: jest.fn(async ({ where }: { where: { AND: Array<{ id?: { in: string[] } }> } }) => {
            const idIn = where.AND.find((c) => c.id?.in)?.id?.in ?? [];
            expect(idIn).toEqual(['q-safe']);
            expect(idIn).not.toContain('q-locked');
            return [qSafe];
          }),
        },
        userQuestionBookmark: { findMany: jest.fn().mockResolvedValue([]) },
        practiceSession: {
          create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: 'ps-m1',
            status: 'IN_PROGRESS',
            answeredCount: 0,
            correctCount: 0,
            wrongCount: 0,
            skippedCount: 0,
            score: 0,
            startedAt: new Date(),
            completedAt: null,
            ...data,
          })),
        },
      };
      const practiceSvc = new PracticeService(
        practicePrisma as never,
        makeConfigMock() as never,
        {} as never,
        {} as never,
        {} as never,
      );
      const session = await practiceSvc.createSession('u1', {
        mode: 'MISTAKE',
        count: 10,
        includeSolved: false,
        onlyBookmarked: false,
        bilingualOnly: false,
        hasShortcut: false,
      });
      expect(session.questions?.map((q) => q.id)).toEqual(['q-safe']);
    });

    it('updates UserTopicMastery and syncs released wrong AttemptAnswers during AttemptsService.submit()', async () => {
      const q1 = makeQuestion('q-sub-1');
      const { prisma, entries, masteries } = makeInMemoryNotebookPrisma([q1]);
      const attemptRow = {
        id: 'att-1',
        userId: 'u1',
        testId: 'test-1',
        tournamentId: null,
        status: 'IN_PROGRESS',
        startedAt: new Date(Date.now() - 120_000),
        beganAt: new Date(Date.now() - 120_000),
        deadlineAt: new Date(Date.now() + 120_000),
        submittedAt: null,
        answers: [
          {
            id: 'aa-1',
            questionId: 'q-sub-1',
            selectedLabels: ['A'],
            numericValue: null,
            timeSpentSec: 35,
          },
        ],
      };

      const tx = {
        $queryRaw: jest.fn(),
        $executeRaw: jest.fn(),
        attempt: {
          findUniqueOrThrow: jest
            .fn()
            .mockResolvedValueOnce(attemptRow)
            .mockResolvedValueOnce({ ...attemptRow, status: 'SUBMITTED', submittedAt: new Date(), score: -1, maxScore: 4 }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        proctorSession: { updateMany: jest.fn() },
      };

      const fullPrisma = {
        ...prisma,
        attempt: {
          findUnique: jest.fn().mockResolvedValue(attemptRow),
          findUniqueOrThrow: jest.fn(),
        },
        test: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'test-1',
            titleEn: 'SSC Tier 1 Mock',
            titleHi: null,
            examId: 'exam-1',
            kind: 'MOCK',
            answerKeyPolicy: 'ON_SUBMIT',
            series: [],
          }),
        },
        $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
      };

      const attemptsSvc = new AttemptsService(
        fullPrisma as never,
        makeConfigMock() as never,
        { award: jest.fn().mockResolvedValue(10) } as never,
        { event: jest.fn().mockResolvedValue(undefined) } as never,
        { pub: jest.fn(), publish: jest.fn() } as never,
        {} as never,
      );
      jest.spyOn(attemptsSvc as any, 'paperOf').mockResolvedValue({
        scoringPolicy: 'ALL_OR_NOTHING',
        sections: [{ id: 's1', titleEn: 'Maths', titleHi: null }],
        questions: [
          {
            id: 'q-sub-1',
            sectionId: 's1',
            type: 'MCQ_SINGLE',
            textEn: q1.textEn,
            textHi: q1.textHi,
            imageUrl: null,
            options: q1.options,
            marks: 4,
            negativeMarks: 1,
            correctLabels: ['B'],
            correctNumeric: null,
            numericTolerance: null,
            answerSpec: { kind: 'SINGLE', correctLabel: 'B' },
            solutionEn: q1.solutionEn,
            solutionHi: q1.solutionHi,
          },
        ],
      });

      const res = await attemptsSvc.submit('att-1', 'u1', false);
      expect(res.status).toBe('SUBMITTED');
      expect(masteries.size).toBe(1);
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({ userId: 'u1', questionId: 'q-sub-1', wrongCount: 1 });
    });
  });

  describe('NotebookPdfService Branded Studio (previewExport, Chromium PDF & PDFKit fallback)', () => {
    it('renders bilingual fallback once and starts each chapter on a fresh page in both PDF engines', async () => {
      const stem = 'A unique English-only question';
      const option = 'One English-only option';
      const explanation = 'An English-only explanation';
      const first = makeQuestion('q-one', {
        textEn: stem, textHi: null, contentBlocks: [{ type: 'text', text: stem }],
        options: [{ label: 'A', textEn: option, textHi: option, imageUrl: null, sortOrder: 0,
          contentBlocks: [{ type: 'text', text: option }] }],
        solutionEn: explanation, solutionHi: null,
        solutionBlocks: [{ type: 'text', text: explanation }],
      });
      const second = makeQuestion('q-two', {
        textEn: 'A translated question', textHi: 'अनूदित प्रश्न',
        chapterId: 'chap-2',
        chapter: { id: 'chap-2', slug: 'geometry', nameEn: 'Geometry', nameHi: 'ज्यामिति' },
      });
      const { prisma } = makeInMemoryNotebookPrisma([first, second]);
      const config = makeConfigMock();
      const notebook = new NotebookService(prisma as never, config as never);
      const pdf = new NotebookPdfService(notebook, config as never, prisma as never);
      for (const question of [first, second]) {
        await notebook.createManualEntry('user-1', { questionId: question.id, sourceMode: 'MANUAL' });
      }
      const input = notebookPdfExportSchema.parse({ includeCoverPage: false, includeToc: false, language: 'BILINGUAL' });
      const ctx = await (pdf as any).buildExportContext('user-1', input, true);
      const html: string = (pdf as any).buildHtmlDocument(ctx, new Map());
      for (const text of [stem, option, explanation, second.textHi]) {
        expect(html.split(text).length - 1).toBe(1);
      }
      expect(ctx.chapters.map((chapter: { titleEn: string }) => chapter.titleEn)).toEqual(
        expect.arrayContaining(['Mathematics · Algebra', 'Mathematics · Geometry']),
      );
      const pageCount = (buffer: Buffer) => buffer.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length;
      expect(pageCount(await pdf.renderWithPdfKit(ctx))).toBe(2);
      expect(pageCount((await pdf.generatePdf('user-1', input)).buffer)).toBe(2);
    }, 40_000);

    it('builds export preview honoring Admin branding/watermarks/limits and generates valid %PDF- buffers via both primary and PDFKit fallback paths', async () => {
      const q1 = makeQuestion('q-pdf-1');
      const q2 = makeQuestion('q-pdf-2', {
        textEn: 'Compute $\\int_0^1 x^2\\,dx$',
        textHi: 'मान ज्ञात कीजिए $\\int_0^1 x^2\\,dx$',
      });
      const { prisma } = makeInMemoryNotebookPrisma([q1, q2]);
      (prisma.practiceAnswer as { findMany: jest.Mock }).findMany.mockResolvedValue([
        {
          id: 'pa-1',
          questionId: 'q-pdf-1',
          selectedLabels: ['A'],
          numericValue: null,
          mistakeCategory: 'CONCEPTUAL',
          answeredAt: new Date(),
          session: { id: 'ps-1', mode: 'PRACTICE', titleEn: 'Algebra', titleHi: null, examId: 'exam-1' },
        },
        {
          id: 'pa-2',
          questionId: 'q-pdf-2',
          selectedLabels: ['D'],
          numericValue: null,
          mistakeCategory: 'CALCULATION',
          answeredAt: new Date(),
          session: { id: 'ps-2', mode: 'PYQ', titleEn: 'SSC PYQ', titleHi: null, examId: 'exam-1' },
        },
      ]);

      const cfgMock = makeConfigMock({
        brandName: 'Testwise Academy',
        websiteUrl: 'https://testwise.in',
        primaryColor: '#1E293B',
        accentColor: '#D97706',
        watermarkText: 'TESTWISE · testwise.in',
        watermarkOpacity: 0.1,
        watermarkPlacement: 'DIAGONAL_CENTER',
        maxExportQuestions: 1,
      });

      const nbSvc = new NotebookService(prisma as never, cfgMock as never);
      const pdfSvc = new NotebookPdfService(nbSvc, cfgMock as never, prisma as never);
      const dto = notebookPdfExportSchema.parse({
        scope: 'ALL',
        language: 'BILINGUAL',
        includeCoverPage: true,
        includeToc: true,
        includeExplanations: true,
        includePersonalNotes: true,
      });

      // Preview respects Admin maxExportQuestions=1 cap
      const preview = await pdfSvc.previewExport('user-1', dto);
      expect(preview.totalMatchingEntries).toBe(2);
      expect(preview.exportCount).toBe(1);
      expect(preview.cappedByAdminLimit).toBe(1);
      expect(preview.branding).toMatchObject({
        brandName: 'Testwise Academy',
        websiteUrl: 'https://testwise.in',
        watermarkText: 'TESTWISE · testwise.in',
        watermarkPlacement: 'DIAGONAL_CENTER',
      });

      // Primary generatePdf (uses Chromium if available on host, otherwise PDFKit fallback)
      const exported = await pdfSvc.generatePdf('user-1', dto);
      expect(exported.questionCount).toBe(1);
      expect(exported.buffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(exported.buffer.length).toBeGreaterThan(1000);

      // Explicitly verify pure-JS PDFKit fallback renders valid %PDF- even without Chromium
      const ctx = await (pdfSvc as any).buildExportContext('user-1', dto, true);
      const pdfKitBuffer = await pdfSvc.renderWithPdfKit(ctx);
      expect(pdfKitBuffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(pdfKitBuffer.length).toBeGreaterThan(1000);

      // Disabled pdfExportEnabled throws ForbiddenException
      const disabledCfg = makeConfigMock({ pdfExportEnabled: false });
      const disabledPdfSvc = new NotebookPdfService(
        new NotebookService(prisma as never, disabledCfg as never),
        disabledCfg as never,
        prisma as never,
      );
      await expect(disabledPdfSvc.generatePdf('user-1', dto)).rejects.toThrow(ForbiddenException);
    });
  });

  describe('NotebookController Auth Guard, Zod Validation & HTTP Export Headers', () => {
    it('enforces UserAuthGuard, validates payloads via ZodPipe, and streams PDF download headers', async () => {
      const guards = Reflect.getMetadata('__guards__', NotebookController);
      expect(guards).toContain(UserAuthGuard);

      expect(() => new ZodPipe(notebookEntryCreateSchema).transform({ questionId: '' })).toThrow();
      expect(() => new ZodPipe(notebookEntryPatchSchema).transform({ status: 'UNKNOWN' })).toThrow();
      expect(() => new ZodPipe(notebookReattemptSchema).transform({ selectedLabels: ['A', 'B', 'C', 'D', 'E', 'F', 'G'] })).toThrow();

      const nbMock = {
        listNotebook: jest.fn().mockResolvedValue({ total: 0, entries: [] }),
        getSummary: jest.fn().mockResolvedValue({ stats: {} }),
        syncUserNotebook: jest.fn().mockResolvedValue({ synced: true }),
        createManualEntry: jest.fn().mockResolvedValue({ id: 'ne-1' }),
        getEntry: jest.fn().mockResolvedValue({ id: 'ne-1' }),
        patchEntry: jest.fn().mockResolvedValue({ id: 'ne-1' }),
        reattemptEntry: jest.fn().mockResolvedValue({ isCorrect: true }),
        deleteEntry: jest.fn().mockResolvedValue({ ok: true }),
        updateState: jest.fn().mockResolvedValue({ lastChapterKey: 'all' }),
        createRevisionPractice: jest.fn().mockResolvedValue({ id: 'ps-1' }),
      };
      const pdfMock = {
        previewExport: jest.fn().mockResolvedValue({ exportCount: 2 }),
        generatePdf: jest.fn().mockResolvedValue({
          buffer: Buffer.from('%PDF-1.4 test'),
          filename: 'testwise-mistakes-notebook.pdf',
          questionCount: 2,
        }),
      };

      const ctrl = new NotebookController(nbMock as never, pdfMock as never);
      const user = { id: 'u1' } as never;
      const res = {
        setHeader: jest.fn(),
        send: jest.fn(),
      };

      await ctrl.exportPdf(user, notebookPdfExportSchema.parse({}), res as never);
      expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'application/pdf');
      expect(res.setHeader).toHaveBeenCalledWith(
        'Content-Disposition',
        'attachment; filename="testwise-mistakes-notebook.pdf"',
      );
      expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
      expect(res.send).toHaveBeenCalledWith(expect.any(Buffer));
    });
  });
});
