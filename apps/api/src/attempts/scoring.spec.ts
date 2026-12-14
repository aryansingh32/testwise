import type { AnswerSpec, ContentBlock, QuestionPassageDto, SolutionDetails } from '@testwise/shared';
import { AttemptsService } from './attempts.service';
import {
  rankEntries,
  remapAnswerSpec,
  remapSolutionDetails,
  scorePaper,
  scoreQuestion,
  seededShuffle,
  type PaperKeyQuestion,
} from './scoring';

const q = (over: Partial<PaperKeyQuestion>): PaperKeyQuestion => ({
  id: 'q',
  sectionId: 's1',
  type: 'MCQ_SINGLE',
  textEn: '',
  textHi: null,
  imageUrl: null,
  options: [
    { label: 'A', textEn: 'a', textHi: null },
    { label: 'B', textEn: 'b', textHi: null },
    { label: 'C', textEn: 'c', textHi: null },
    { label: 'D', textEn: 'd', textHi: null },
  ],
  marks: 2,
  negativeMarks: 0.5,
  correctLabels: ['B'],
  correctNumeric: null,
  numericTolerance: null,
  solutionEn: null,
  solutionHi: null,
  ...over,
});

describe('scoreQuestion (legacy fallback)', () => {
  it('awards marks for the right single answer and deducts for a wrong one', () => {
    expect(scoreQuestion(q({}), { questionId: 'q', selectedLabels: ['B'], numericValue: null }, 'ALL_OR_NOTHING').marksAwarded).toBe(2);
    expect(scoreQuestion(q({}), { questionId: 'q', selectedLabels: ['A'], numericValue: null }, 'ALL_OR_NOTHING').marksAwarded).toBe(-0.5);
  });

  it('gives zero for unattempted questions', () => {
    const s = scoreQuestion(q({}), undefined, 'ALL_OR_NOTHING');
    expect(s).toMatchObject({ attempted: false, isCorrect: null, marksAwarded: 0 });
  });

  it('scores multi-select all-or-nothing and partial', () => {
    const multi = q({ type: 'MCQ_MULTI', correctLabels: ['A', 'C'], marks: 4, negativeMarks: 1 });
    expect(scoreQuestion(multi, { questionId: 'q', selectedLabels: ['A', 'C'], numericValue: null }, 'ALL_OR_NOTHING').marksAwarded).toBe(4);
    expect(scoreQuestion(multi, { questionId: 'q', selectedLabels: ['A'], numericValue: null }, 'ALL_OR_NOTHING').marksAwarded).toBe(-1);
    expect(scoreQuestion(multi, { questionId: 'q', selectedLabels: ['A'], numericValue: null }, 'PARTIAL').marksAwarded).toBe(2);
    expect(scoreQuestion(multi, { questionId: 'q', selectedLabels: ['A', 'B'], numericValue: null }, 'PARTIAL').marksAwarded).toBe(-1);
  });

  it('accepts numeric answers within tolerance', () => {
    const num = q({ type: 'NUMERIC', options: [], correctLabels: [], correctNumeric: 2.5, numericTolerance: 0.01 });
    expect(scoreQuestion(num, { questionId: 'q', selectedLabels: [], numericValue: 2.505 }, 'ALL_OR_NOTHING').isCorrect).toBe(true);
    expect(scoreQuestion(num, { questionId: 'q', selectedLabels: [], numericValue: 2.6 }, 'ALL_OR_NOTHING').isCorrect).toBe(false);
  });
});

describe('scoreQuestion (answerSpec)', () => {
  it('evaluates SINGLE answerSpec', () => {
    const spec: AnswerSpec = { kind: 'SINGLE', correctLabel: 'C' };
    const item = q({ correctLabels: ['B'], answerSpec: spec, marks: 4, negativeMarks: 1 });
    expect(scoreQuestion(item, { questionId: 'q', selectedLabels: ['C'], numericValue: null }, 'ALL_OR_NOTHING')).toEqual({
      questionId: 'q',
      attempted: true,
      isCorrect: true,
      marksAwarded: 4,
    });
    expect(scoreQuestion(item, { questionId: 'q', selectedLabels: ['B'], numericValue: null }, 'ALL_OR_NOTHING')).toEqual({
      questionId: 'q',
      attempted: true,
      isCorrect: false,
      marksAwarded: -1,
    });
    expect(scoreQuestion(item, { questionId: 'q', selectedLabels: ['C', 'D'], numericValue: null }, 'ALL_OR_NOTHING')).toEqual({
      questionId: 'q',
      attempted: true,
      isCorrect: false,
      marksAwarded: -1,
    });
    expect(scoreQuestion(item, { questionId: 'q', selectedLabels: [], numericValue: null }, 'ALL_OR_NOTHING')).toEqual({
      questionId: 'q',
      attempted: false,
      isCorrect: null,
      marksAwarded: 0,
    });
  });

  it('evaluates MULTI answerSpec under ALL_OR_NOTHING and PARTIAL policies', () => {
    const spec: AnswerSpec = { kind: 'MULTI', correctLabels: ['A', 'C', 'D'] };
    const item = q({ type: 'MCQ_MULTI', correctLabels: [], answerSpec: spec, marks: 6, negativeMarks: 2 });
    expect(scoreQuestion(item, { questionId: 'q', selectedLabels: ['D', 'A', 'C'], numericValue: null }, 'ALL_OR_NOTHING')).toEqual({
      questionId: 'q',
      attempted: true,
      isCorrect: true,
      marksAwarded: 6,
    });
    expect(scoreQuestion(item, { questionId: 'q', selectedLabels: ['A', 'C'], numericValue: null }, 'ALL_OR_NOTHING')).toEqual({
      questionId: 'q',
      attempted: true,
      isCorrect: false,
      marksAwarded: -2,
    });
    expect(scoreQuestion(item, { questionId: 'q', selectedLabels: ['A', 'C'], numericValue: null }, 'PARTIAL')).toEqual({
      questionId: 'q',
      attempted: true,
      isCorrect: false,
      marksAwarded: 4,
    });
    expect(scoreQuestion(item, { questionId: 'q', selectedLabels: ['A', 'B'], numericValue: null }, 'PARTIAL')).toEqual({
      questionId: 'q',
      attempted: true,
      isCorrect: false,
      marksAwarded: -2,
    });
  });

  it('evaluates NUMERIC_EXACT and NUMERIC_TOLERANCE', () => {
    const exact = q({
      type: 'NUMERIC',
      options: [],
      correctLabels: [],
      answerSpec: { kind: 'NUMERIC_EXACT', value: 42 },
      marks: 4,
      negativeMarks: 0,
    });
    expect(scoreQuestion(exact, { questionId: 'q', selectedLabels: [], numericValue: 42 }, 'ALL_OR_NOTHING')).toMatchObject({
      isCorrect: true,
      marksAwarded: 4,
    });
    expect(scoreQuestion(exact, { questionId: 'q', selectedLabels: [], numericValue: 42.1 }, 'ALL_OR_NOTHING')).toMatchObject({
      isCorrect: false,
      marksAwarded: 0,
    });

    const tol = q({
      type: 'NUMERIC',
      options: [],
      correctLabels: [],
      answerSpec: { kind: 'NUMERIC_TOLERANCE', value: 9.8, tolerance: 0.05 },
      marks: 4,
      negativeMarks: 1,
    });
    expect(scoreQuestion(tol, { questionId: 'q', selectedLabels: [], numericValue: 9.85 }, 'ALL_OR_NOTHING')).toMatchObject({
      isCorrect: true,
      marksAwarded: 4,
    });
    expect(scoreQuestion(tol, { questionId: 'q', selectedLabels: [], numericValue: 9.74 }, 'ALL_OR_NOTHING')).toMatchObject({
      isCorrect: false,
      marksAwarded: -1,
    });
    expect(scoreQuestion(tol, { questionId: 'q', selectedLabels: [], numericValue: null }, 'ALL_OR_NOTHING')).toMatchObject({
      attempted: false,
      isCorrect: null,
      marksAwarded: 0,
    });
  });

  it('evaluates NUMERIC_RANGE (inclusive and exclusive bounds)', () => {
    const inclusiveRange = q({
      type: 'NUMERIC',
      options: [],
      correctLabels: [],
      answerSpec: { kind: 'NUMERIC_RANGE', min: 1.5, max: 2.5, inclusive: true },
      marks: 4,
      negativeMarks: 1,
    });
    expect(scoreQuestion(inclusiveRange, { questionId: 'q', selectedLabels: [], numericValue: 1.5 }, 'ALL_OR_NOTHING').isCorrect).toBe(true);
    expect(scoreQuestion(inclusiveRange, { questionId: 'q', selectedLabels: [], numericValue: 2.5 }, 'ALL_OR_NOTHING').isCorrect).toBe(true);
    expect(scoreQuestion(inclusiveRange, { questionId: 'q', selectedLabels: [], numericValue: 2.0 }, 'ALL_OR_NOTHING').isCorrect).toBe(true);
    expect(scoreQuestion(inclusiveRange, { questionId: 'q', selectedLabels: [], numericValue: 2.6 }, 'ALL_OR_NOTHING')).toMatchObject({
      isCorrect: false,
      marksAwarded: -1,
    });

    const openRange = q({
      type: 'NUMERIC',
      options: [],
      correctLabels: [],
      answerSpec: { kind: 'NUMERIC_RANGE', min: 10, max: 20, inclusive: false },
    });
    expect(scoreQuestion(openRange, { questionId: 'q', selectedLabels: [], numericValue: 10 }, 'ALL_OR_NOTHING').isCorrect).toBe(false);
    expect(scoreQuestion(openRange, { questionId: 'q', selectedLabels: [], numericValue: 15 }, 'ALL_OR_NOTHING').isCorrect).toBe(true);
    expect(scoreQuestion(openRange, { questionId: 'q', selectedLabels: [], numericValue: 20 }, 'ALL_OR_NOTHING').isCorrect).toBe(false);
  });

  it('evaluates NUMERIC_MULTI with and without tolerance', () => {
    const roots = q({
      type: 'NUMERIC',
      options: [],
      correctLabels: [],
      answerSpec: { kind: 'NUMERIC_MULTI', values: [-3, 5] },
      marks: 4,
      negativeMarks: 1,
    });
    expect(scoreQuestion(roots, { questionId: 'q', selectedLabels: [], numericValue: -3 }, 'ALL_OR_NOTHING').marksAwarded).toBe(4);
    expect(scoreQuestion(roots, { questionId: 'q', selectedLabels: [], numericValue: 5 }, 'ALL_OR_NOTHING').marksAwarded).toBe(4);
    expect(scoreQuestion(roots, { questionId: 'q', selectedLabels: [], numericValue: 3 }, 'ALL_OR_NOTHING').marksAwarded).toBe(-1);

    const rootsWithTol = q({
      type: 'NUMERIC',
      options: [],
      correctLabels: [],
      answerSpec: { kind: 'NUMERIC_MULTI', values: [1.414, -1.414], tolerance: 0.01 },
    });
    expect(scoreQuestion(rootsWithTol, { questionId: 'q', selectedLabels: [], numericValue: 1.42 }, 'ALL_OR_NOTHING').isCorrect).toBe(true);
    expect(scoreQuestion(rootsWithTol, { questionId: 'q', selectedLabels: [], numericValue: -1.41 }, 'ALL_OR_NOTHING').isCorrect).toBe(true);
    expect(scoreQuestion(rootsWithTol, { questionId: 'q', selectedLabels: [], numericValue: 1.45 }, 'ALL_OR_NOTHING').isCorrect).toBe(false);
  });

  it('evaluates NUMERIC_DISJOINT across multiple disjoint intervals', () => {
    const disjoint = q({
      type: 'NUMERIC',
      options: [],
      correctLabels: [],
      answerSpec: {
        kind: 'NUMERIC_DISJOINT',
        ranges: [
          { min: -5, max: -2, inclusive: true },
          { min: 2, max: 5, inclusive: false },
        ],
      },
      marks: 4,
      negativeMarks: 1,
    });
    expect(scoreQuestion(disjoint, { questionId: 'q', selectedLabels: [], numericValue: -5 }, 'ALL_OR_NOTHING').isCorrect).toBe(true);
    expect(scoreQuestion(disjoint, { questionId: 'q', selectedLabels: [], numericValue: -2 }, 'ALL_OR_NOTHING').isCorrect).toBe(true);
    expect(scoreQuestion(disjoint, { questionId: 'q', selectedLabels: [], numericValue: 0 }, 'ALL_OR_NOTHING')).toMatchObject({
      isCorrect: false,
      marksAwarded: -1,
    });
    expect(scoreQuestion(disjoint, { questionId: 'q', selectedLabels: [], numericValue: 2 }, 'ALL_OR_NOTHING').isCorrect).toBe(false);
    expect(scoreQuestion(disjoint, { questionId: 'q', selectedLabels: [], numericValue: 3.5 }, 'ALL_OR_NOTHING').isCorrect).toBe(true);
    expect(scoreQuestion(disjoint, { questionId: 'q', selectedLabels: [], numericValue: 5 }, 'ALL_OR_NOTHING').isCorrect).toBe(false);
  });
});

describe('remapAnswerSpec & remapSolutionDetails', () => {
  it('remaps SINGLE, MULTI, and whyOthersIncorrect keys using shuffled label map', () => {
    const map = new Map([
      ['A', 'C'],
      ['B', 'A'],
      ['C', 'D'],
      ['D', 'B'],
    ]);
    expect(remapAnswerSpec({ kind: 'SINGLE', correctLabel: 'B' }, map)).toEqual({ kind: 'SINGLE', correctLabel: 'A' });
    expect(remapAnswerSpec({ kind: 'MULTI', correctLabels: ['A', 'C'] }, map)).toEqual({ kind: 'MULTI', correctLabels: ['C', 'D'] });
    expect(remapAnswerSpec({ kind: 'NUMERIC_RANGE', min: 1, max: 2 }, map)).toEqual({ kind: 'NUMERIC_RANGE', min: 1, max: 2 });

    const details: SolutionDetails = {
      stepByStep: [{ stepNumber: 1, content: 'Step 1' }],
      commonMistakes: [],
      hints: [],
      whyOthersIncorrect: { A: 'Too small', D: 'Wrong sign' },
    };
    expect(remapSolutionDetails(details, map).whyOthersIncorrect).toEqual({ C: 'Too small', B: 'Wrong sign' });
  });
});

describe('AttemptsService rich snapshot, shuffle remapping, stripping, and review', () => {
  const blocks: ContentBlock[] = [{ type: 'text', text: 'Find root', format: 'plain' }];
  const solBlocks: ContentBlock[] = [{ type: 'math', latex: 'x = 2', display: true }];
  const passage: QuestionPassageDto = {
    id: 'p1',
    refId: 'P-1',
    titleEn: 'Passage',
    titleHi: null,
    bodyEn: 'Read carefully.',
    bodyHi: null,
    contentBlocks: [{ type: 'text', text: 'Read carefully.', format: 'plain' }],
    contentBlocksHi: null,
    subjectId: 's1',
  };
  const solDetails: SolutionDetails = {
    stepByStep: [{ stepNumber: 1, content: 'Solve equation' }],
    whyOthersIncorrect: { A: 'Incorrect sign', B: 'Off by 1' },
    commonMistakes: ['Sign flip'],
    hints: [{ level: 1, text: 'Factorize' }],
  };

  it('remaps shuffled answerSpec, strips keys/solutions before submit, and exposes rich fields on review & mistakes', async () => {
    const prisma = {
      attempt: {
        findUnique: jest.fn(),
      },
      xpEvent: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 10 } }),
      },
      attemptAnswer: {
        findMany: jest.fn(),
      },
    };
    const svc = new AttemptsService(
      prisma as never,
      { get: async () => ({ multiSelectScoring: 'PARTIAL' }) } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    jest.spyOn(svc as any, 'loadTestTree').mockResolvedValue({
      shuffleQuestions: false,
      shuffleOptions: true,
      sections: [
        {
          id: 'sec1',
          titleEn: 'Algebra',
          titleHi: null,
          questions: [
            {
              marks: 4,
              negativeMarks: 1,
              question: {
                id: 'q1',
                type: 'MCQ_SINGLE',
                textEn: 'Which value?',
                textHi: null,
                imageUrl: null,
                contentBlocks: blocks,
                passageId: 'p1',
                passage,
                expectedTimeSec: 45,
                options: [
                  { label: 'A', textEn: '1', textHi: null, imageUrl: 'https://cdn/a.png', contentBlocks: null },
                  { label: 'B', textEn: '2', textHi: null, imageUrl: null, contentBlocks: [{ type: 'math', latex: '2' }] },
                  { label: 'C', textEn: '3', textHi: null, imageUrl: null, contentBlocks: null },
                  { label: 'D', textEn: '4', textHi: null, imageUrl: null, contentBlocks: null },
                ],
                correctLabels: ['B'],
                correctNumeric: null,
                numericTolerance: null,
                answerSpec: { kind: 'SINGLE', correctLabel: 'B' },
                solutionEn: 'Answer is 2',
                solutionHi: null,
                solutionImageUrl: 'https://cdn/sol.png',
                solutionBlocks: solBlocks,
                solutionDetails: solDetails,
                misconceptionTags: ['sign-error'],
              },
            },
          ],
        },
      ],
    });

    const frozen = await (svc as any).freezePaper('test1', 'seed-shuffle-check');
    const fq = frozen.questions[0] as PaperKeyQuestion;
    const newCorrectLabel = fq.options.find((o) => o.textEn === '2')!.label;
    expect(fq.correctLabels).toEqual([newCorrectLabel]);
    expect(fq.answerSpec).toEqual({ kind: 'SINGLE', correctLabel: newCorrectLabel });
    const newLabelForA = fq.options.find((o) => o.textEn === '1')!.label;
    expect(fq.solutionDetails?.whyOthersIncorrect?.[newLabelForA as 'A']).toBe('Incorrect sign');
    expect(fq.options.find((o) => o.textEn === '1')?.imageUrl).toBe('https://cdn/a.png');
    expect(fq.options.find((o) => o.textEn === '2')?.contentBlocks).toEqual([{ type: 'math', latex: '2' }]);

    // Before submit: buildPaperDto must strip all answer keys and solutions while keeping rich question/option/passage content
    const attemptRow = {
      id: 'att1',
      userId: 'u1',
      testId: 'test1',
      tournamentId: null,
      status: 'IN_PROGRESS',
      language: 'EN',
      startedAt: new Date(),
      beganAt: new Date(),
      deadlineAt: new Date(Date.now() + 60_000),
      paper: frozen,
    };
    const testMeta = {
      titleEn: 'Mock',
      titleHi: null,
      instructionsEn: null,
      instructionsHi: null,
      allowLanguageSwitch: true,
    };
    const paperDto = (svc as any).buildPaperDto(attemptRow, testMeta, [], null);
    const exposed = paperDto.questions[0];
    expect(exposed.contentBlocks).toEqual(blocks);
    expect(exposed.passage?.id).toBe('p1');
    expect(exposed.expectedTimeSec).toBe(45);
    expect(exposed.options.find((o: { textEn: string }) => o.textEn === '1').imageUrl).toBe('https://cdn/a.png');
    expect(exposed).not.toHaveProperty('answerSpec');
    expect(exposed).not.toHaveProperty('correctLabels');
    expect(exposed).not.toHaveProperty('correctNumeric');
    expect(exposed).not.toHaveProperty('solutionEn');
    expect(exposed).not.toHaveProperty('solutionImageUrl');
    expect(exposed).not.toHaveProperty('solutionBlocks');
    expect(exposed).not.toHaveProperty('solutionDetails');
    expect(exposed).not.toHaveProperty('misconceptionTags');

    // Scoring the frozen shuffled paper awards marks for the remapped label
    const scored = scorePaper(frozen, [{ questionId: 'q1', selectedLabels: [newCorrectLabel], numericValue: null }], 'PARTIAL');
    expect(scored.score).toBe(4);

    // After submit: result() and mistakes() return rich review fields
    const wrongLabel = fq.options.find((o) => o.textEn === '1')!.label;
    prisma.attempt.findUnique.mockResolvedValue({
      ...attemptRow,
      status: 'SUBMITTED',
      submittedAt: new Date(),
      score: -1,
      maxScore: 4,
      correctCount: 0,
      wrongCount: 1,
      skippedCount: 0,
      accuracy: 0,
      timeTakenSec: 30,
      tournament: null,
      test: { ...testMeta, answerKeyPolicy: 'ON_SUBMIT' },
      answers: [{ questionId: 'q1', selectedLabels: [wrongLabel], numericValue: null }],
    });
    jest.spyOn(svc as any, 'paperOf').mockResolvedValue(frozen);
    const res = await svc.result('att1', 'u1');
    expect(res.review?.[0]).toMatchObject({
      isCorrect: false,
      marksAwarded: -1,
      solutionImageUrl: 'https://cdn/sol.png',
      solutionBlocks: solBlocks,
      solutionDetails: fq.solutionDetails,
      answerSpec: { kind: 'SINGLE', correctLabel: newCorrectLabel },
      misconceptionTags: ['sign-error'],
      contentBlocks: blocks,
    });

    prisma.attemptAnswer.findMany.mockResolvedValue([
      {
        questionId: 'q1',
        selectedLabels: [wrongLabel],
        numericValue: null,
        marksAwarded: -1,
        attempt: {
          id: 'att1',
          paper: frozen,
          test: { answerKeyPolicy: 'ON_SUBMIT' },
          tournament: null,
        },
      },
    ]);
    const mistakes = await svc.mistakes('u1');
    expect(mistakes[0]).toMatchObject({
      attemptId: 'att1',
      solutionImageUrl: 'https://cdn/sol.png',
      solutionBlocks: solBlocks,
      answerSpec: { kind: 'SINGLE', correctLabel: newCorrectLabel },
    });
  });
});

describe('scorePaper', () => {
  it('totals score, accuracy and sections', () => {
    const paper = {
      sections: [{ id: 's1', titleEn: 'One', titleHi: null }, { id: 's2', titleEn: 'Two', titleHi: null }],
      questions: [q({ id: 'a' }), q({ id: 'b' }), q({ id: 'c', sectionId: 's2' })],
    };
    const r = scorePaper(paper, [
      { questionId: 'a', selectedLabels: ['B'], numericValue: null },
      { questionId: 'b', selectedLabels: ['A'], numericValue: null },
    ], 'ALL_OR_NOTHING');
    expect(r).toMatchObject({ score: 1.5, maxScore: 6, correct: 1, wrong: 1, skipped: 1, accuracy: 50 });
    expect(r.sections.map((s) => s.score)).toEqual([1.5, 0]);
  });
});

describe('seededShuffle', () => {
  it('is deterministic per seed and keeps every item', () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(seededShuffle(items, 'x')).toEqual(seededShuffle(items, 'x'));
    expect([...seededShuffle(items, 'y')].sort()).toEqual(items);
  });
});

describe('rankEntries', () => {
  const t = (s: number) => new Date(1_700_000_000_000 + s * 1000);
  it('applies tie-breaks: score, accuracy, time, submission', () => {
    const ranked = rankEntries([
      { userId: 'a', score: 10, accuracy: 80, timeTakenSec: 300, submittedAt: t(5), disqualified: false },
      { userId: 'b', score: 10, accuracy: 90, timeTakenSec: 400, submittedAt: t(1), disqualified: false },
      { userId: 'c', score: 10, accuracy: 80, timeTakenSec: 200, submittedAt: t(9), disqualified: false },
      { userId: 'd', score: 12, accuracy: 50, timeTakenSec: 900, submittedAt: t(2), disqualified: false },
      { userId: 'e', score: 99, accuracy: 100, timeTakenSec: 10, submittedAt: t(0), disqualified: true },
    ]);
    expect(ranked.map((r) => [r.userId, r.rank])).toEqual([['d', 1], ['b', 2], ['c', 3], ['a', 4], ['e', null]]);
    expect(ranked[0].percentile).toBe(100);
    expect(ranked[3].percentile).toBe(0);
  });

  it('gives exact ties the same rank', () => {
    const same = { score: 5, accuracy: 50, timeTakenSec: 100, submittedAt: t(1), disqualified: false };
    const ranked = rankEntries([{ userId: 'a', ...same }, { userId: 'b', ...same }, { userId: 'c', ...same, score: 1 }]);
    expect(ranked.map((r) => r.rank)).toEqual([1, 1, 3]);
  });
});
