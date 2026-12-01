import { AttemptsService } from './attempts.service';
import type { FrozenPaper } from './scoring';

const paper: FrozenPaper = {
  scoringPolicy: 'PARTIAL',
  sections: [{ id: 's', titleEn: 'Skills', titleHi: null }],
  questions: [{ id: 'q', sectionId: 's', type: 'MCQ_MULTI', textEn: 'Choose', textHi: null, imageUrl: null, options: [{ label: 'A', textEn: 'A', textHi: null }, { label: 'B', textEn: 'B', textHi: null }], marks: 4, negativeMarks: 1, correctLabels: ['A', 'B'], correctNumeric: null, numericTolerance: null, solutionEn: 'Both', solutionHi: null }],
};

it('keeps review marks tied to the saved scoring policy after a global policy change', async () => {
  const row = { id: 'a', userId: 'u', status: 'SUBMITTED', testId: 't', tournamentId: null, tournament: null, test: { titleEn: 'Skills', titleHi: null, answerKeyPolicy: 'ON_SUBMIT' }, answers: [{ questionId: 'q', selectedLabels: ['A'], numericValue: null }] };
  const prisma = { attempt: { findUnique: async () => row }, xpEvent: { aggregate: async () => ({ _sum: { amount: 0 } }) } };
  const get = jest.fn(async () => ({ multiSelectScoring: 'ALL_OR_NOTHING' }));
  const service = new AttemptsService(prisma as never, { get } as never, {} as never, {} as never, {} as never, {} as never);
  jest.spyOn(service as any, 'paperOf').mockResolvedValue(paper);
  const result = await service.result('a', 'u');
  expect(result.review?.[0].marksAwarded).toBe(2);
  expect(result.score).toBe(2);
  expect(get).not.toHaveBeenCalled();
});

it('retains the documented fallback for legacy papers without a policy snapshot', async () => {
  const row = { id: 'a', userId: 'u', status: 'SUBMITTED', test: { answerKeyPolicy: 'ON_SUBMIT' }, tournament: null, answers: [{ questionId: 'q', selectedLabels: ['A'], numericValue: null }] };
  const prisma = { attempt: { findUnique: async () => row }, xpEvent: { aggregate: async () => ({ _sum: { amount: 0 } }) } };
  const get = jest.fn(async () => ({ multiSelectScoring: 'ALL_OR_NOTHING' }));
  const service = new AttemptsService(prisma as never, { get } as never, {} as never, {} as never, {} as never, {} as never);
  jest.spyOn(service as any, 'paperOf').mockResolvedValue({ ...paper, scoringPolicy: undefined });
  expect((await service.result('a', 'u')).review?.[0].marksAwarded).toBe(-1);
  expect(get).toHaveBeenCalledWith('results.policy');
});

it('freezes the configured policy together with new question content', async () => {
  const service = new AttemptsService({} as never, { get: async () => ({ multiSelectScoring: 'PARTIAL' }) } as never, {} as never, {} as never, {} as never, {} as never);
  jest.spyOn(service as any, 'loadTestTree').mockResolvedValue({
    shuffleQuestions: false, shuffleOptions: false,
    sections: [{ id: 's', titleEn: 'Skills', titleHi: null, questions: [{ question: paper.questions[0] }] }],
  });
  const frozen = await (service as any).freezePaper('test', 'seed');
  expect(frozen.scoringPolicy).toBe('PARTIAL');
  expect(JSON.parse(JSON.stringify(frozen)).scoringPolicy).toBe('PARTIAL');
});
