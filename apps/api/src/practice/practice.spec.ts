import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  practiceAnswerSubmitSchema,
  practiceSessionCreateSchema,
  questionBookmarkSchema,
  questionErrorReportCreateSchema,
} from '@testwise/shared';
import { ZodPipe } from '../common/zod.pipe';
import {
  buildMasteryScopeKey,
  classifyMistake,
  computeEmpiricalQuestionStats,
  computeMasteryUpdate,
  gradeQuestionAnswer,
  IntelligenceService,
  PUBLISHED_QUESTION_WHERE,
} from './intelligence.service';
import { PracticeController, practiceHintSchema } from './practice.controller';
import { PracticeService } from './practice.service';

function makeQuestionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'q1',
    refId: 'REF-1',
    type: 'MCQ_SINGLE' as const,
    difficulty: 'MEDIUM' as const,
    status: 'APPROVED' as const,
    publishEligible: true,
    examId: 'exam-1',
    subjectId: 'sub-1',
    chapterId: 'ch-1',
    topicId: 'top-1',
    subtopicId: 'subtop-1',
    passageId: null,
    textEn: 'What is 2 + 2?',
    textHi: '2 + 2 क्या है?',
    solutionEn: '2 + 2 = 4.',
    solutionHi: '2 + 2 = 4।',
    imageUrl: null,
    solutionImageUrl: null,
    contentBlocks: null,
    solutionBlocks: null,
    solutionDetails: {
      stepByStep: [{ stepNumber: 1, title: 'Add', content: 'Add 2 and 2 to get 4.' }],
      shortcutMethod: { title: 'Mental Math', content: 'Double 2', timeSavedSec: 15 },
      conceptAndFormula: { summary: 'Basic addition', keyFormulas: ['a + a = 2a'], chapterTopicNote: 'Arithmetic' },
      whyOthersIncorrect: { A: 'Too low', C: 'Added extra 1', D: 'Multiplied instead' },
      commonMistakes: ['Confusing + with *'],
      hints: [
        { level: 1 as const, text: 'Hint 1: Count up from 2.' },
        { level: 2 as const, text: 'Hint 2: Double 2.' },
        { level: 3 as const, text: 'Hint 3: The result is even and < 5.' },
      ],
    },
    answerSpec: { kind: 'SINGLE', correctLabel: 'B' },
    canonicalHash: 'hash-1',
    canonicalQuestionId: null,
    expectedTimeSec: 40,
    avgTimeSec: 38,
    empiricalAccuracy: 72,
    attemptCount: 10,
    empiricalDifficulty: null,
    difficultyConfidence: null,
    difficultySampleSize: 0,
    misconceptionTags: ['arithmetic-slip'],
    correctLabels: ['B'],
    correctNumeric: null,
    numericTolerance: null,
    marks: 4,
    negativeMarks: 1,
    options: [
      { id: 'o1', label: 'A', textEn: '3', textHi: '3', imageUrl: null, contentBlocks: null, sortOrder: 0 },
      { id: 'o2', label: 'B', textEn: '4', textHi: '4', imageUrl: null, contentBlocks: null, sortOrder: 1 },
      { id: 'o3', label: 'C', textEn: '5', textHi: '5', imageUrl: null, contentBlocks: null, sortOrder: 2 },
      { id: 'o4', label: 'D', textEn: '6', textHi: '6', imageUrl: null, contentBlocks: null, sortOrder: 3 },
    ],
    subject: { id: 'sub-1', slug: 'maths', nameEn: 'Mathematics', nameHi: 'गणित' },
    chapter: { id: 'ch-1', slug: 'number-system', nameEn: 'Number System', nameHi: 'संख्या पद्धति' },
    topic: { id: 'top-1', slug: 'addition', nameEn: 'Addition', nameHi: 'जोड़' },
    subtopic: { id: 'subtop-1', slug: 'basics', nameEn: 'Basics', nameHi: 'मूल बातें' },
    passage: null,
    sources: [{ examYear: 2024, paperName: 'SSC CGL Tier 1', shiftLabel: 'Shift 1', examSlug: 'ssc-cgl' }],
    ...overrides,
  };
}

function makeConfigMock(overrides: Record<string, unknown> = {}) {
  return {
    get: jest.fn(async (key: string) => {
      if (key === 'results.policy') return { multiSelectScoring: 'ALL_OR_NOTHING', ...overrides };
      if (key === 'gamification.xp') return { perTestCompleted: 10, perCorrectAnswer: 2, ...overrides };
      return {};
    }),
  };
}

describe('Wave 2C: Practice Question Center & 7 Intelligence Engines', () => {
  describe('Pure Intelligence Helpers (AnswerSpec grading, Mistake Intelligence, SM-2 Mastery, Calibration)', () => {
    it('grades AnswerSpec variants and legacy fallback accurately', () => {
      expect(
        gradeQuestionAnswer(
          { type: 'MCQ_SINGLE', correctLabels: ['B'], correctNumeric: null, numericTolerance: null, answerSpec: { kind: 'SINGLE', correctLabel: 'B' } },
          { selectedLabels: ['B'] },
        ).isCorrect,
      ).toBe(true);

      expect(
        gradeQuestionAnswer(
          { type: 'MCQ_MULTI', correctLabels: ['A', 'C'], correctNumeric: null, numericTolerance: null, answerSpec: { kind: 'MULTI', correctLabels: ['A', 'C'] } },
          { selectedLabels: ['A'] },
          'PARTIAL',
        ),
      ).toMatchObject({ attempted: true, isCorrect: false, creditRatio: 0.5 });

      expect(
        gradeQuestionAnswer(
          { type: 'NUMERIC', correctLabels: [], correctNumeric: null, numericTolerance: null, answerSpec: { kind: 'NUMERIC_RANGE', min: 1.5, max: 2.5, inclusive: true } },
          { numericValue: 2.0 },
        ).isCorrect,
      ).toBe(true);

      expect(
        gradeQuestionAnswer(
          { type: 'NUMERIC', correctLabels: [], correctNumeric: null, numericTolerance: null, answerSpec: { kind: 'NUMERIC_DISJOINT', ranges: [{ min: 1, max: 2 }, { min: 5, max: 6 }] } },
          { numericValue: 5.5 },
        ).isCorrect,
      ).toBe(true);

      // Legacy fallback without answerSpec
      expect(
        gradeQuestionAnswer(
          { type: 'NUMERIC', correctLabels: [], correctNumeric: 3.14, numericTolerance: 0.02, answerSpec: null },
          { numericValue: 3.15 },
        ).isCorrect,
      ).toBe(true);
    });

    it('auto-classifies mistakes into TIME_PRESSURE, MISREADING, CALCULATION, and CONCEPTUAL', () => {
      expect(
        classifyMistake({ clientCategory: 'GUESS', questionType: 'MCQ_SINGLE', expectedTimeSec: 40, timeSpentSec: 120 }),
      ).toBe('GUESS');

      expect(
        classifyMistake({ questionType: 'MCQ_SINGLE', expectedTimeSec: 40, timeSpentSec: 65 }),
      ).toBe('TIME_PRESSURE');

      expect(
        classifyMistake({ questionType: 'MCQ_SINGLE', expectedTimeSec: 40, timeSpentSec: 4 }),
      ).toBe('MISREADING');

      // Numeric sign error
      expect(
        classifyMistake({ questionType: 'NUMERIC', expectedTimeSec: 60, correctNumeric: 25, givenNumeric: -25, timeSpentSec: 30 }),
      ).toBe('CALCULATION');

      // Numeric factor of 10 error
      expect(
        classifyMistake({ questionType: 'NUMERIC', expectedTimeSec: 60, correctNumeric: 2.5, givenNumeric: 25, timeSpentSec: 30 }),
      ).toBe('CALCULATION');

      // Numeric close tolerance error
      expect(
        classifyMistake({ questionType: 'NUMERIC', expectedTimeSec: 60, correctNumeric: 100, givenNumeric: 102, timeSpentSec: 30 }),
      ).toBe('CALCULATION');

      // Conceptual default
      expect(
        classifyMistake({ questionType: 'MCQ_SINGLE', expectedTimeSec: 40, timeSpentSec: 25 }),
      ).toBe('CONCEPTUAL');
    });

    it('progresses Personal Knowledge Map NOT_STARTED -> LEARNING -> PROFICIENT -> MASTERED and resets SM-2 on failure', () => {
      let state = computeMasteryUpdate(null, { isCorrect: true, hintsUsed: 0, timeSpentSec: 25, expectedTimeSec: 40 });
      expect(state.masteryLevel).toBe('LEARNING');
      expect(state.streak).toBe(1);
      expect(state.intervalDays).toBe(1);
      expect(state.attemptedCount).toBe(1);

      state = computeMasteryUpdate(state, { isCorrect: true, hintsUsed: 0, timeSpentSec: 25, expectedTimeSec: 40 });
      expect(state.streak).toBe(2);
      expect(state.intervalDays).toBe(6);

      state = computeMasteryUpdate(state, { isCorrect: true, hintsUsed: 0, timeSpentSec: 25, expectedTimeSec: 40 });
      expect(state.masteryLevel).toBe('PROFICIENT');
      expect(state.intervalDays).toBeGreaterThan(6);

      state = computeMasteryUpdate(state, { isCorrect: true, hintsUsed: 0, timeSpentSec: 25, expectedTimeSec: 40 });
      state = computeMasteryUpdate(state, { isCorrect: true, hintsUsed: 0, timeSpentSec: 25, expectedTimeSec: 40 });
      expect(state.attemptedCount).toBe(5);
      expect(state.accuracy).toBe(100);
      expect(state.masteryLevel).toBe('MASTERED');

      // Wrong answer drops streak & lowers ease factor
      const afterWrong = computeMasteryUpdate(
        { attemptedCount: 2, correctCount: 1, avgTimeSec: 30, streak: 1, easeFactor: 2.5, intervalDays: 6 },
        { isCorrect: false, hintsUsed: 0, timeSpentSec: 50, expectedTimeSec: 40 },
      );
      expect(afterWrong.streak).toBe(0);
      expect(afterWrong.intervalDays).toBe(1);
      expect(afterWrong.easeFactor).toBeLessThan(2.5);
      expect(afterWrong.masteryLevel).toBe('NEEDS_REVISION');
    });

    it('calibrates Question empiricalDifficulty once attemptCount >= 20', () => {
      const below20 = computeEmpiricalQuestionStats(
        { attemptCount: 18, avgTimeSec: 40, empiricalAccuracy: 80, empiricalDifficulty: null, difficultyConfidence: null, difficultySampleSize: 0 },
        { isCorrect: true, timeSpentSec: 30 },
      );
      expect(below20.attemptCount).toBe(19);
      expect(below20.empiricalDifficulty).toBeNull();

      const at20 = computeEmpiricalQuestionStats(below20, { isCorrect: true, timeSpentSec: 30 });
      expect(at20.attemptCount).toBe(20);
      expect(at20.empiricalDifficulty).toBe('EASY');
      expect(at20.difficultySampleSize).toBe(20);
      expect(at20.difficultyConfidence).toBe(0.2);

      const hardAt20 = computeEmpiricalQuestionStats(
        { attemptCount: 19, avgTimeSec: 50, empiricalAccuracy: 30, empiricalDifficulty: null, difficultyConfidence: null, difficultySampleSize: 0 },
        { isCorrect: false, timeSpentSec: 80 },
      );
      expect(hardAt20.empiricalDifficulty).toBe('HARD');
    });
  });

  describe('Student Question Center Service (Browse, For You, Explorer, Library, Bookmarks, Reports)', () => {
    it('browse() orders subjects by ExamSubject, maps chapters/topics/mastery/weakTopics/pyqYears, and enforces APPROVED+publishEligible', async () => {
      const now = new Date();
      const prisma = {
        exam: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'exam-1', slug: 'ssc-cgl', nameEn: 'SSC CGL', nameHi: 'एसएससी', category: 'COMPETITIVE', icon: 'book', color: '#F59E0B' },
          ]),
        },
        userExam: { findMany: jest.fn().mockResolvedValue([{ examId: 'exam-1' }]) },
        question: {
          groupBy: jest.fn().mockResolvedValue([
            { subjectId: 'sub-2', chapterId: 'ch-2', topicId: 'top-2', _count: { _all: 15 } },
            { subjectId: 'sub-1', chapterId: 'ch-1', topicId: 'top-1', _count: { _all: 25 } },
          ]),
        },
        examSubject: {
          findMany: jest.fn().mockResolvedValue([
            { examId: 'exam-1', subjectId: 'sub-2', displayNameEn: 'Quant', displayNameHi: 'गणित', sortOrder: 1, subject: { id: 'sub-2', slug: 'quant', nameEn: 'Quantitative Aptitude', nameHi: null } },
            { examId: 'exam-1', subjectId: 'sub-1', displayNameEn: 'Reasoning', displayNameHi: null, sortOrder: 2, subject: { id: 'sub-1', slug: 'reasoning', nameEn: 'Reasoning', nameHi: null } },
          ]),
        },
        userTopicMastery: {
          findMany: jest.fn().mockResolvedValue([
            {
              examId: 'exam-1',
              subjectId: 'sub-2',
              chapterId: 'ch-2',
              topicId: 'top-2',
              masteryLevel: 'NEEDS_REVISION',
              masteryScore: 42,
              attemptedCount: 10,
              correctCount: 4,
              accuracy: 40,
              nextReviewDueAt: new Date(now.getTime() - 86_400_000),
            },
          ]),
          count: jest.fn().mockResolvedValue(2),
        },
        userQuestionBookmark: { count: jest.fn().mockResolvedValue(4) },
        practiceSession: { findMany: jest.fn().mockResolvedValue([]) },
        questionSource: { findMany: jest.fn().mockResolvedValue([{ examYear: 2024 }, { examYear: 2023 }]) },
        subject: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'sub-1', slug: 'reasoning', nameEn: 'Reasoning', nameHi: null },
            { id: 'sub-2', slug: 'quant', nameEn: 'Quantitative Aptitude', nameHi: null },
          ]),
        },
        chapter: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'ch-1', subjectId: 'sub-1', slug: 'puzzles', nameEn: 'Puzzles', nameHi: null, sortOrder: 1 },
            { id: 'ch-2', subjectId: 'sub-2', slug: 'algebra', nameEn: 'Algebra', nameHi: null, sortOrder: 1 },
          ]),
        },
        topic: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'top-1', subjectId: 'sub-1', chapterId: 'ch-1', slug: 'seating', nameEn: 'Seating', nameHi: null, sortOrder: 1 },
            { id: 'top-2', subjectId: 'sub-2', chapterId: 'ch-2', slug: 'quadratics', nameEn: 'Quadratics', nameHi: null, sortOrder: 1 },
          ]),
        },
      };

      const svc = new PracticeService(prisma as never, makeConfigMock() as never, {} as never, {} as never, {} as never);
      const res = await svc.browse('u1');

      expect(prisma.question.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining(PUBLISHED_QUESTION_WHERE),
        }),
      );
      expect(res.selectedExamId).toBe('exam-1');
      expect(res.subjects.map((s) => s.id)).toEqual(['sub-2', 'sub-1']);
      expect(res.subjects[0].displayNameEn).toBe('Quant');
      expect(res.subjects[0].chapters[0].topics[0].masteryLevel).toBe('NEEDS_REVISION');
      expect(res.weakTopics[0]).toMatchObject({ topicId: 'top-2', titleEn: 'Quadratics', accuracy: 40 });
      expect(res.dueRevisions).toBe(2);
      expect(res.bookmarkCount).toBe(4);
      expect(res.pyqYears).toEqual([2024, 2023]);
    });

    it('forYou() aggregates dailyGoal across PracticeAnswer + AttemptAnswer, surfaces dueRevisions & resumeSession, and strips keys', async () => {
      const now = new Date();
      const prisma = {
        user: { findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'u1', dailyGoalQuestions: 25, streakDays: 4, language: 'EN' }) },
        userExam: { findMany: jest.fn().mockResolvedValue([{ examId: 'exam-1' }]) },
        practiceAnswer: {
          count: jest.fn().mockResolvedValueOnce(12).mockResolvedValueOnce(3),
        },
        attemptAnswer: { count: jest.fn().mockResolvedValue(5) },
        practiceSession: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'ps-open',
            mode: 'ADAPTIVE',
            status: 'IN_PROGRESS',
            titleEn: 'Adaptive Algebra',
            titleHi: null,
            examId: 'exam-1',
            subjectId: 'sub-1',
            chapterId: 'ch-1',
            topicId: 'top-1',
            subtopicId: null,
            difficulty: null,
            timeLimitSec: null,
            totalQuestions: 10,
            answeredCount: 4,
            correctCount: 3,
            wrongCount: 1,
            skippedCount: 0,
            score: 3,
            maxScore: 10,
            startedAt: now,
            completedAt: null,
          }),
        },
        userTopicMastery: {
          findMany: jest
            .fn()
            .mockResolvedValueOnce([
              {
                examId: 'exam-1',
                subjectId: 'sub-1',
                chapterId: 'ch-1',
                topicId: 'top-1',
                masteryScore: 45,
                nextReviewDueAt: new Date(now.getTime() - 4 * 86_400_000),
                subject: { id: 'sub-1', nameEn: 'Maths', nameHi: null },
                chapter: { id: 'ch-1', nameEn: 'Algebra', nameHi: null },
                topic: { id: 'top-1', nameEn: 'Quadratics', nameHi: null },
              },
            ])
            .mockResolvedValueOnce([
              {
                examId: 'exam-1',
                subjectId: 'sub-1',
                chapterId: 'ch-1',
                topicId: 'top-1',
                masteryScore: 45,
                accuracy: 40,
                masteryLevel: 'NEEDS_REVISION',
                subject: { id: 'sub-1', nameEn: 'Maths', nameHi: null },
                chapter: { id: 'ch-1', nameEn: 'Algebra', nameHi: null },
                topic: { id: 'top-1', nameEn: 'Quadratics', nameHi: null },
              },
            ]),
          count: jest.fn().mockResolvedValue(1),
        },
        question: { findMany: jest.fn().mockResolvedValue([makeQuestionRow()]) },
        userQuestionBookmark: { findMany: jest.fn().mockResolvedValue([]) },
      };

      const svc = new PracticeService(prisma as never, makeConfigMock() as never, {} as never, {} as never, {} as never);
      const res = await svc.forYou('u1');

      expect(res.dailyGoal.answeredToday).toBe(17);
      expect(res.dailyGoal.remainingToday).toBe(8);
      expect(res.resumeSession?.id).toBe('ps-open');
      expect(res.dueRevisions.count).toBe(1);
      expect(res.dueRevisions.topics[0].daysOverdue).toBeGreaterThanOrEqual(4);
      expect(res.weakTopicDrill?.topicId).toBe('top-1');
      expect(res.recommendedQuestions[0].correctLabels).toBeUndefined();
      expect(res.recommendedQuestions[0].solutionDetails).toBeUndefined();
    });

    it('exploreQuestions() uses Postgres FTS when $queryRaw exists, filters strictly by APPROVED+publishEligible, and strips unattempted keys', async () => {
      const q1 = makeQuestionRow({ id: 'q1' });
      const q2 = makeQuestionRow({ id: 'q2', textEn: 'Solved question' });
      const prisma = {
        $queryRaw: jest.fn().mockResolvedValue([{ id: 'q1' }, { id: 'q2' }]),
        question: {
          findMany: jest.fn().mockResolvedValue([q1, q2]),
          count: jest.fn().mockResolvedValue(2),
        },
        userQuestionBookmark: { findMany: jest.fn().mockResolvedValue([{ questionId: 'q1' }]) },
        practiceAnswer: {
          findMany: jest.fn().mockResolvedValue([
            { questionId: 'q2', selectedLabels: ['B'], numericValue: null, isCorrect: true, skipped: false, hintsUsed: 0, mistakeCategory: null },
          ]),
        },
      };

      const svc = new PracticeService(prisma as never, makeConfigMock() as never, {} as never, {} as never, {} as never);
      const page = await svc.exploreQuestions('u1', {
        examId: 'exam-1',
        subjectId: 'sub-1',
        difficulty: 'MEDIUM',
        examYear: 2024,
        bilingualOnly: true,
        hasShortcut: true,
        q: 'addition',
        page: 1,
        pageSize: 10,
      });

      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      const findArgs = prisma.question.findMany.mock.calls[0][0];
      expect(findArgs.where.AND).toEqual(expect.arrayContaining([PUBLISHED_QUESTION_WHERE]));
      expect(page.total).toBe(2);
      // Unattempted q1 strips keys; answered q2 reveals keys & solution
      expect(page.items[0].bookmarked).toBe(true);
      expect(page.items[0].correctLabels).toBeUndefined();
      expect(page.items[0].hasShortcut).toBe(true);
      expect(page.items[1].correctLabels).toEqual(['B']);
      expect(page.items[1].solutionDetails).toBeTruthy();
    });

    it('enforces APPROVED + publishEligible on bookmarks & error reports and logs audit events', async () => {
      const prisma = {
        question: {
          findFirst: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'q1' }).mockResolvedValueOnce({ id: 'q1' }),
        },
        userQuestionBookmark: {
          upsert: jest.fn().mockResolvedValue({ questionId: 'q1', note: 'Revise formula' }),
          deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        questionErrorReport: {
          create: jest.fn().mockResolvedValue({
            id: 'rep-1',
            questionId: 'q1',
            userId: 'u1',
            reasonCode: 'WRONG_KEY',
            description: 'Option B is correct, not A',
            status: 'OPEN',
            resolutionNote: null,
            resolvedById: null,
            resolvedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          }),
        },
      };
      const audit = { log: jest.fn().mockResolvedValue(undefined) };
      const svc = new PracticeService(prisma as never, makeConfigMock() as never, {} as never, audit as never, {} as never);

      await expect(svc.addBookmark('u1', 'draft-q', 'note')).rejects.toThrow(NotFoundException);
      const bm = await svc.addBookmark('u1', 'q1', '  Revise formula  ');
      expect(bm).toEqual({ ok: true, questionId: 'q1', bookmarked: true, note: 'Revise formula' });

      const unbm = await svc.removeBookmark('u1', 'q1');
      expect(unbm).toEqual({ ok: true, questionId: 'q1', bookmarked: false });

      const rep = await svc.reportQuestionError('u1', 'q1', { reasonCode: 'WRONG_KEY', description: 'Option B is correct, not A' });
      expect(rep.status).toBe('OPEN');
      expect(audit.log).toHaveBeenCalledWith(
        { type: 'USER', id: 'u1' },
        expect.objectContaining({ action: 'question.error_report', entityType: 'QuestionErrorReport', entityId: 'rep-1' }),
      );
    });
  });

  describe('All 9 Practice Modes, Hints, Answer Grading, Mastery Updates & XP Completion', () => {
    it('creates sessions across all 9 modes and strips answer keys in EXAM mode while IN_PROGRESS', async () => {
      const qEasy = makeQuestionRow({ id: 'q-easy', difficulty: 'EASY', expectedTimeSec: 30, marks: 2 });
      const qMed = makeQuestionRow({ id: 'q-med', difficulty: 'MEDIUM', expectedTimeSec: 50, marks: 4 });
      const qHard = makeQuestionRow({ id: 'q-hard', difficulty: 'HARD', expectedTimeSec: 70, marks: 4 });

      const createdSessions: Record<string, unknown>[] = [];
      const prisma = {
        question: {
          count: jest.fn().mockResolvedValue(3),
          findMany: jest.fn().mockImplementation(async ({ where }: { where: Record<string, unknown> }) => {
            const json = JSON.stringify(where);
            if (json.includes('"EASY"')) return [qEasy];
            if (json.includes('"HARD"')) return [qHard];
            if (json.includes('"MEDIUM"')) return [qMed];
            return [qEasy, qMed, qHard];
          }),
        },
        practiceAnswer: {
          findMany: jest.fn().mockResolvedValue([{ questionId: 'q-med' }]),
        },
        attemptAnswer: {
          findMany: jest.fn().mockResolvedValue([{ questionId: 'q-hard' }]),
        },
        userTopicMastery: {
          findMany: jest.fn().mockResolvedValue([{ subjectId: 'sub-1', chapterId: 'ch-1', topicId: 'top-1', masteryScore: 80 }]),
        },
        userQuestionBookmark: {
          findMany: jest.fn().mockResolvedValue([{ questionId: 'q-easy' }]),
        },
        practiceSession: {
          create: jest.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
            const row = {
              id: `ps-${createdSessions.length + 1}`,
              status: 'IN_PROGRESS',
              answeredCount: 0,
              correctCount: 0,
              wrongCount: 0,
              skippedCount: 0,
              score: 0,
              startedAt: new Date(),
              completedAt: null,
              ...data,
            };
            createdSessions.push(row);
            return row;
          }),
        },
      };

      const svc = new PracticeService(prisma as never, makeConfigMock() as never, {} as never, {} as never, {} as never);
      const modes = ['LEARN', 'PRACTICE', 'EXAM', 'SPEED', 'PYQ', 'ADAPTIVE', 'MISTAKE', 'REVISION', 'CUSTOM'] as const;

      for (const mode of modes) {
        const session = await svc.createSession('u1', {
          mode,
          count: 3,
          includeSolved: false,
          onlyBookmarked: false,
          bilingualOnly: false,
          hasShortcut: false,
          ...(mode === 'PYQ' ? { examYear: 2024 } : {}),
        });
        expect(session.mode).toBe(mode);
        expect(session.questions?.length).toBeGreaterThan(0);
        // Never leak answer keys at session creation
        for (const q of session.questions ?? []) {
          expect(q.correctLabels).toBeUndefined();
          expect(q.solutionDetails).toBeUndefined();
        }
        if (mode === 'EXAM' || mode === 'SPEED') {
          expect(session.timeLimitSec).toBeGreaterThanOrEqual(60);
        }
      }
    });

    it('blocks hints in EXAM mode, strips unanswered/in-progress EXAM keys, and commits deferred mastery & capped XP on completeSession', async () => {
      const q1 = makeQuestionRow({ id: 'q1', expectedTimeSec: 40, marks: 4, negativeMarks: 1 });
      const q2 = makeQuestionRow({ id: 'q2', expectedTimeSec: 40, marks: 4, negativeMarks: 1 });

      const sessionState = {
        id: 'ps-exam',
        userId: 'u1',
        mode: 'EXAM' as const,
        status: 'IN_PROGRESS' as 'IN_PROGRESS' | 'COMPLETED',
        titleEn: 'Exam Simulation',
        titleHi: null,
        examId: 'exam-1',
        subjectId: 'sub-1',
        chapterId: 'ch-1',
        topicId: 'top-1',
        subtopicId: 'subtop-1',
        difficulty: null,
        questionIds: ['q1', 'q2'],
        timeLimitSec: 120,
        config: { hintsAllowed: false, immediateFeedback: false },
        totalQuestions: 2,
        answeredCount: 0,
        correctCount: 0,
        wrongCount: 0,
        skippedCount: 0,
        score: 0,
        maxScore: 8,
        startedAt: new Date(),
        completedAt: null as Date | null,
        answers: [] as Record<string, unknown>[],
      };

      const xpAward = jest.fn().mockResolvedValue(10);
      const prisma: Record<string, unknown> = {
        practiceSession: {
          findUnique: jest.fn(async () => ({ ...sessionState, answers: [...sessionState.answers] })),
          update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
            Object.assign(sessionState, data);
            return sessionState;
          }),
        },
        question: {
          findFirst: jest.fn(async ({ where }: { where: { id: string } }) => (where.id === 'q1' ? q1 : q2)),
          findMany: jest.fn(async () => [q1, q2]),
          update: jest.fn().mockResolvedValue({}),
        },
        practiceAnswer: {
          upsert: jest.fn(async ({ create, update }: { create: Record<string, unknown>; update: Record<string, unknown> }) => {
            const idx = sessionState.answers.findIndex((a) => a.questionId === create.questionId);
            const saved = { id: `pa-${create.questionId}`, ...create, ...(idx >= 0 ? update : {}) };
            if (idx >= 0) sessionState.answers[idx] = saved;
            else sessionState.answers.push(saved);
            return saved;
          }),
          count: jest.fn().mockResolvedValue(2),
        },
        userQuestionBookmark: { findMany: jest.fn().mockResolvedValue([]) },
        userTopicMastery: {
          findUnique: jest.fn().mockResolvedValue(null),
          upsert: jest.fn().mockResolvedValue({}),
        },
        xpEvent: { aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 0 } }) },
        user: {
          findUniqueOrThrow: jest.fn().mockResolvedValue({ lastActiveOn: null, streakDays: 0, dailyGoalQuestions: 25 }),
          update: jest.fn().mockResolvedValue({ streakDays: 1 }),
        },
        $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
      };

      const svc = new PracticeService(prisma as never, makeConfigMock() as never, { award: xpAward } as never, {} as never, {} as never);

      // Hint forbidden in EXAM mode
      await expect(svc.getHint('ps-exam', 'u1', { questionId: 'q1' })).rejects.toThrow(ForbiddenException);

      // Answer in EXAM mode stays redacted until complete
      const ansRes = await svc.submitAnswer('ps-exam', 'u1', {
        questionId: 'q1',
        selectedLabels: ['B'],
        skipped: false,
        hintsUsed: 0,
        timeSpentSec: 25,
      });
      expect(ansRes.isCorrect).toBeNull();
      expect(ansRes.correctLabels).toBeNull();
      expect(ansRes.solutionDetails).toBeNull();

      // getSession while IN_PROGRESS strips keys for all EXAM items
      const inProg = await svc.getSession('ps-exam', 'u1');
      expect(inProg.questions?.[0].correctLabels).toBeUndefined();
      expect(inProg.questions?.[1].correctLabels).toBeUndefined();
      expect(inProg.answers?.[0].isCorrect).toBeNull();

      // Complete session commits deferred mastery, empirical stats, XP & streak
      const done = await svc.completeSession('ps-exam', 'u1');
      expect(done.session.status).toBe('COMPLETED');
      expect(done.session.score).toBe(4);
      expect(done.session.questions?.[0].correctLabels).toEqual(['B']);
      expect(xpAward).toHaveBeenCalled();
      expect((prisma.userTopicMastery as { upsert: jest.Mock }).upsert).toHaveBeenCalledTimes(1);

      // Idempotent second completeSession does not re-award XP or fail
      const doneAgain = await svc.completeSession('ps-exam', 'u1');
      expect(doneAgain.session.status).toBe('COMPLETED');
    });

    it('delivers progressive hints, rich immediate feedback, Mistake Intelligence, SM-2 mastery, and nextRecommendedQuestion in LEARN mode', async () => {
      const q1 = makeQuestionRow({ id: 'q1', expectedTimeSec: 40 });
      const qNext = makeQuestionRow({ id: 'q-next', difficulty: 'HARD', textEn: 'Harder follow-up' });

      const sessionRow = {
        id: 'ps-learn',
        userId: 'u1',
        mode: 'LEARN' as const,
        status: 'IN_PROGRESS' as const,
        examId: 'exam-1',
        questionIds: ['q1'],
        answers: [] as Record<string, unknown>[],
      };

      const prisma: Record<string, unknown> = {
        practiceSession: {
          findUnique: jest.fn(async () => sessionRow),
          update: jest.fn().mockResolvedValue(sessionRow),
        },
        question: {
          findFirst: jest.fn().mockResolvedValue(q1),
          findMany: jest.fn().mockResolvedValue([q1]),
          update: jest.fn().mockResolvedValue(q1),
        },
        practiceAnswer: {
          findUnique: jest.fn().mockResolvedValue(null),
          upsert: jest.fn(async ({ create }: { create: Record<string, unknown> }) => ({ id: 'pa1', ...create, answeredAt: new Date() })),
        },
        userTopicMastery: {
          findUnique: jest.fn().mockResolvedValue(null),
          upsert: jest.fn().mockImplementation(async ({ create }: { create: Record<string, unknown> }) => create),
        },
        userQuestionBookmark: { upsert: jest.fn().mockResolvedValue({}), deleteMany: jest.fn() },
        $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
      };

      const intelligence = {
        recommendNextQuestion: jest.fn().mockResolvedValue({
          relationType: 'PREREQUISITE',
          reason: 'Reinforce prerequisite',
          question: { id: qNext.id, textEn: qNext.textEn, options: [] },
        }),
      };

      const svc = new PracticeService(prisma as never, makeConfigMock() as never, {} as never, {} as never, intelligence as never);

      const hint1 = await svc.getHint('ps-learn', 'u1', { questionId: 'q1', level: 1 });
      expect(hint1.hintText).toContain('Hint 1');
      expect(hint1.hintsUsed).toBe(1);

      // Submit wrong answer quickly (< 10s -> MISREADING)
      const res = await svc.submitAnswer('ps-learn', 'u1', {
        questionId: 'q1',
        selectedLabels: ['A'],
        skipped: false,
        hintsUsed: 1,
        timeSpentSec: 5,
        bookmark: true,
      });

      expect(res.isCorrect).toBe(false);
      expect(res.mistakeCategory).toBe('MISREADING');
      expect(res.whySelectedIncorrect).toBe('Too low');
      expect(res.shortcutMethod).toMatchObject({ title: 'Mental Math' });
      expect(res.solvingTimeComparison?.pace).toBe('FAST');
      expect(res.mastery?.masteryLevel).toBe('NEEDS_REVISION');
      expect(res.nextRecommendedQuestion?.question.id).toBe('q-next');

      // Verify idempotency on repeat submission in LEARN mode
      sessionRow.answers = [{ questionId: 'q1', selectedLabels: ['A'], numericValue: null, isCorrect: false, skipped: false, hintsUsed: 1, mistakeCategory: 'MISREADING' }];
      const repeat = await svc.submitAnswer('ps-learn', 'u1', {
        questionId: 'q1',
        selectedLabels: ['B'],
        skipped: false,
        hintsUsed: 0,
        timeSpentSec: 12,
      });
      expect(repeat.isCorrect).toBe(false);
      expect((prisma.userTopicMastery as { upsert: jest.Mock }).upsert).toHaveBeenCalledTimes(1);
    });
  });

  describe('Examiner Intelligence & Smart Question Discovery (IntelligenceService)', () => {
    it('computes Examiner Intelligence & Exam Readiness with chapter weightage, PYQ years, speed ratio, and confidence', async () => {
      const now = new Date();
      const prisma = {
        exam: { findUnique: jest.fn().mockResolvedValue({ id: 'exam-1', slug: 'ssc-cgl', nameEn: 'SSC CGL', nameHi: null, category: 'COMPETITIVE' }) },
        question: {
          count: jest.fn().mockResolvedValue(100),
          groupBy: jest.fn().mockResolvedValue([
            { subjectId: 'sub-1', chapterId: 'ch-1', topicId: 'top-1', _count: { _all: 60 } },
            { subjectId: 'sub-1', chapterId: 'ch-2', topicId: 'top-2', _count: { _all: 40 } },
          ]),
        },
        questionClassification: { groupBy: jest.fn().mockResolvedValue([]) },
        examSyllabusNode: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'n1', nodeType: 'CHAPTER', subjectId: 'sub-1', chapterId: 'ch-1', topicId: null, titleEn: 'Algebra', titleHi: null, weightagePercent: 55 },
          ]),
        },
        questionSource: {
          findMany: jest.fn().mockResolvedValue([
            { examYear: 2024, question: { subjectId: 'sub-1', chapterId: 'ch-1', topicId: 'top-1' } },
            { examYear: 2023, question: { subjectId: 'sub-1', chapterId: 'ch-1', topicId: 'top-1' } },
            { examYear: 2022, question: { subjectId: 'sub-1', chapterId: 'ch-2', topicId: 'top-2' } },
          ]),
        },
        userTopicMastery: {
          findMany: jest.fn().mockResolvedValue([
            {
              examId: 'exam-1',
              subjectId: 'sub-1',
              chapterId: 'ch-1',
              topicId: 'top-1',
              attemptedCount: 30,
              correctCount: 24,
              accuracy: 80,
              masteryScore: 78,
              masteryLevel: 'PROFICIENT',
              nextReviewDueAt: now,
            },
          ]),
        },
        practiceAnswer: {
          findMany: jest.fn().mockResolvedValue([
            { isCorrect: true, timeSpentSec: 36, question: { expectedTimeSec: 40, difficulty: 'MEDIUM' } },
          ]),
        },
        practiceSession: { findMany: jest.fn().mockResolvedValue([]) },
        attempt: { findMany: jest.fn().mockResolvedValue([]) },
        subject: { findMany: jest.fn().mockResolvedValue([{ id: 'sub-1', nameEn: 'Maths', nameHi: null }]) },
        chapter: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'ch-1', subjectId: 'sub-1', nameEn: 'Algebra', nameHi: null },
            { id: 'ch-2', subjectId: 'sub-1', nameEn: 'Geometry', nameHi: null },
          ]),
        },
        topic: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'top-1', subjectId: 'sub-1', chapterId: 'ch-1', nameEn: 'Quadratics', nameHi: null },
            { id: 'top-2', subjectId: 'sub-1', chapterId: 'ch-2', nameEn: 'Triangles', nameHi: null },
          ]),
        },
      };

      const intel = new IntelligenceService(prisma as never, makeConfigMock() as never);
      const out = await intel.examIntelligence('exam-1', 'u1');

      expect(out.totalQuestions).toBe(100);
      expect(out.frequentlyTestedChapters[0]).toMatchObject({
        chapterId: 'ch-1',
        weightagePercent: 55,
        pyqCount: 2,
        yearsAppeared: [2024, 2023],
      });
      expect(out.readiness.syllabusCoveragePercent).toBe(50);
      expect(out.readiness.speedRatio).toBe(0.9);
      expect(out.readiness.score).toBeGreaterThan(30);
      expect(out.readiness.confidenceLabel).toBe('MEDIUM');
      expect(out.highYieldFocus[0].topicId).toBe('top-2'); // 40% weightage, 0 mastery -> top priority gap!
    });

    it('discovers related questions across QuestionRelation, canonical equivalents, and same-topic progressive steps with key stripping', async () => {
      const qAnchor = makeQuestionRow({ id: 'q-anchor', difficulty: 'MEDIUM', canonicalHash: 'canon-abc' });
      const qRel = makeQuestionRow({ id: 'q-rel', difficulty: 'EASY' });
      const qCanon = makeQuestionRow({ id: 'q-canon', examId: 'exam-2', canonicalHash: 'canon-abc' });
      const qProg = makeQuestionRow({ id: 'q-prog', difficulty: 'HARD' });

      const prisma = {
        question: {
          findFirst: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(qAnchor),
          findMany: jest
            .fn()
            .mockResolvedValueOnce([qCanon])
            .mockResolvedValueOnce([qProg]),
        },
        questionRelation: {
          findMany: jest
            .fn()
            .mockResolvedValueOnce([{ relationType: 'PREREQUISITE', score: 0.95, reason: 'Foundation', relatedQuestion: qRel }])
            .mockResolvedValueOnce([]),
        },
        userQuestionBookmark: { findMany: jest.fn().mockResolvedValue([]) },
        practiceAnswer: { findMany: jest.fn().mockResolvedValue([]) },
      };

      const intel = new IntelligenceService(prisma as never, makeConfigMock() as never);
      await expect(intel.relatedQuestions('missing', 'u1')).rejects.toThrow(NotFoundException);

      const res = await intel.relatedQuestions('q-anchor', 'u1', 5);
      expect(res.items.map((i) => i.relationType)).toEqual([
        'PREREQUISITE',
        'SAME_CONCEPT_DIFFERENT_PATTERN',
        'PROGRESSIVE',
      ]);
      for (const item of res.items) {
        expect(item.question.correctLabels).toBeUndefined();
      }
    });
  });

  describe('Controller & ZodPipe Validation', () => {
    it('validates DTOs via ZodPipe and delegates endpoints cleanly', async () => {
      expect(() => new ZodPipe(practiceSessionCreateSchema).transform({ mode: 'INVALID_MODE' })).toThrow(BadRequestException);
      expect(() => new ZodPipe(practiceAnswerSubmitSchema).transform({ questionId: '' })).toThrow(BadRequestException);
      expect(() => new ZodPipe(practiceHintSchema).transform({ questionId: 'q1', level: 5 })).toThrow(BadRequestException);
      expect(() => new ZodPipe(questionErrorReportCreateSchema).transform({ reasonCode: 'X', description: 'hi' })).toThrow(BadRequestException);
      expect(new ZodPipe(questionBookmarkSchema.default({})).transform(undefined)).toEqual({});

      const practiceMock = {
        browse: jest.fn().mockResolvedValue({ ok: true }),
        forYou: jest.fn().mockResolvedValue({ ok: true }),
        exploreQuestions: jest.fn().mockResolvedValue({ ok: true }),
        library: jest.fn().mockResolvedValue({ ok: true }),
        addBookmark: jest.fn().mockResolvedValue({ ok: true }),
        removeBookmark: jest.fn().mockResolvedValue({ ok: true }),
        reportQuestionError: jest.fn().mockResolvedValue({ ok: true }),
        createSession: jest.fn().mockResolvedValue({ id: 'ps1' }),
        getSession: jest.fn().mockResolvedValue({ id: 'ps1' }),
        getHint: jest.fn().mockResolvedValue({ level: 1 }),
        submitAnswer: jest.fn().mockResolvedValue({ isCorrect: true }),
        completeSession: jest.fn().mockResolvedValue({ xpEarned: 10 }),
      };
      const intelMock = {
        relatedQuestions: jest.fn().mockResolvedValue({ items: [] }),
        examIntelligence: jest.fn().mockResolvedValue({ readiness: { score: 70 } }),
      };

      const ctrl = new PracticeController(practiceMock as never, intelMock as never);
      const user = { id: 'u1' } as never;

      await ctrl.browse(user, 'exam-1');
      await ctrl.forYou(user, 'exam-1');
      await ctrl.createSession(user, practiceSessionCreateSchema.parse({ mode: 'LEARN', count: 5 }));
      await ctrl.submitAnswer(user, 'ps1', practiceAnswerSubmitSchema.parse({ questionId: 'q1', selectedLabels: ['B'] }));
      await ctrl.completeSession(user, 'ps1');
      await ctrl.examIntelligence(user, 'exam-1');
      await ctrl.relatedQuestions(user, 'q1', '6');

      expect(practiceMock.browse).toHaveBeenCalledWith('u1', 'exam-1');
      expect(practiceMock.createSession).toHaveBeenCalled();
      expect(intelMock.examIntelligence).toHaveBeenCalledWith('exam-1', 'u1');
      expect(intelMock.relatedQuestions).toHaveBeenCalledWith('q1', 'u1', 6);
      expect(buildMasteryScopeKey('e1', 's1', null, 't1', null)).toBe('e1:s1:none:t1:none');
    });
  });
});
