import { ConflictException } from '@nestjs/common';
import { AttemptsService } from './attempts.service';

function fixture() {
  const initial = { id: 'a', userId: 'u', status: 'IN_PROGRESS', beganAt: new Date(), deadlineAt: new Date(Date.now() + 60_000), language: 'EN' };
  const current = { ...initial };
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    $executeRaw: jest.fn().mockResolvedValue(1),
    attempt: { findUnique: jest.fn(async () => current), update: jest.fn() },
    attemptEvent: { create: jest.fn() },
  };
  const prisma = { attempt: { findUnique: jest.fn(async () => initial) }, $transaction: jest.fn(async (fn) => fn(tx)) };
  const config = { get: async () => ({ gracePeriodSeconds: 0 }) };
  const svc = new AttemptsService(prisma as never, config as never, null as never, null as never, null as never, null as never);
  jest.spyOn(svc as any, 'paperOf').mockResolvedValue({ questions: [{ id: 'q', type: 'SINGLE', options: [{ label: 'A' }] }] });
  const save = () => svc.saveAnswers('a', 'u', { answers: [{ questionId: 'q', selectedLabels: ['A'], markedForReview: false, timeSpentSec: 2 }] });
  return { current, tx, save };
}

describe('answer save checks after acquiring the submission lock', () => {
  it('rejects a save when submission committed after the initial read', async () => {
    const { current, tx, save } = fixture();
    current.status = 'SUBMITTED';
    await expect(save()).rejects.toBeInstanceOf(ConflictException);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
  it('rejects a deadline that expires while waiting for the lock', async () => {
    const { current, tx, save } = fixture();
    current.deadlineAt = new Date(Date.now() - 1);
    await expect(save()).rejects.toBeInstanceOf(ConflictException);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
  it('rejects answers before Start', async () => {
    const { current, tx, save } = fixture();
    current.beganAt = null as never;
    await expect(save()).rejects.toBeInstanceOf(ConflictException);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
  it('accepts an open, begun attempt inside the transaction', async () => {
    const { tx, save } = fixture();
    await expect(save()).resolves.toMatchObject({ saved: 1 });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
  });
});

it('a concurrent submission is not graded or rewarded a second time', async () => {
  const attempt = { id: 'a', userId: 'u', testId: 't', tournamentId: null, status: 'IN_PROGRESS', startedAt: new Date(Date.now() - 1000), beganAt: new Date(Date.now() - 1000), deadlineAt: new Date(Date.now() + 60_000), answers: [] };
  const tx = {
    $queryRaw: jest.fn(),
    $executeRaw: jest.fn(),
    attempt: {
      findUniqueOrThrow: jest.fn().mockResolvedValueOnce({ ...attempt, status: 'SUBMITTED' }),
      updateMany: jest.fn(),
    },
  };
  const prisma = { attempt: { findUnique: async () => attempt, findUniqueOrThrow: async () => ({ ...attempt, status: 'SUBMITTED' }) }, $transaction: async (fn: (t: unknown) => unknown) => fn(tx) };
  const service = new AttemptsService(prisma as never, { get: async () => ({ multiSelectScoring: 'ALL_OR_NOTHING' }) } as never, {} as never, {} as never, {} as never, {} as never);
  jest.spyOn(service as any, 'paperOf').mockResolvedValue({ questions: [] });
  await expect(service.submit('a', 'u')).resolves.toMatchObject({ status: 'SUBMITTED' });
  expect(tx.attempt.updateMany).not.toHaveBeenCalled();
  expect(tx.$executeRaw).not.toHaveBeenCalled();
});
