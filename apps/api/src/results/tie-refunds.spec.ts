import { ResultsService } from './results.service';

function setup(entries: Array<{ userId: string; score: number; adjustment?: number; disqualified?: boolean }>, status = 'FINAL') {
  const tx = {
    $queryRaw: jest.fn(),
    resultVersion: { findUniqueOrThrow: jest.fn().mockResolvedValue({ status }) },
    resultEntry: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn() },
    registration: { findMany: jest.fn().mockResolvedValue([{ order: { id: 'order-1' } }]) },
  };
  const prisma = {
    tournament: { findUnique: jest.fn().mockResolvedValue({ id: 't', titleEn: 'Contest' }) },
    resultVersion: { findFirst: jest.fn().mockResolvedValue({ id: 'version', status, entries }) },
    order: { count: jest.fn().mockResolvedValue(1) },
    $transaction: async (fn: (t: unknown) => unknown) => fn(tx),
  };
  const payments = { requestRefund: jest.fn().mockResolvedValue({}) };
  const audit = { log: jest.fn() };
  const results = new ResultsService(prisma as never, {} as never, audit as never, {} as never, {} as never, {} as never, {} as never, payments as never);
  return { tx, payments, refund: () => results.refundTiedEntries('t', { type: 'SYSTEM' }) };
}

it('refunds only eligible final top-score ties after applying the official score adjustment', async () => {
  const { tx, payments, refund } = setup([
    { userId: 'a', score: 12 },
    { userId: 'b', score: 11, adjustment: 1 },
    { userId: 'c', score: 8 },
    { userId: 'd', score: 12, disqualified: true },
  ]);
  await expect(refund()).resolves.toMatchObject({ refunded: 1, pending: 0, complete: true });
  expect(tx.registration.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ userId: { in: ['a', 'b'] } }),
  }));
  expect(payments.requestRefund).toHaveBeenCalledTimes(1);
});

it.each([
  ['FINAL', /no top-score tie/],
  ['PROVISIONAL', /Finalise the results/],
])('blocks a refund when the %s result has no verified tie', async (status, message) => {
  const { tx, payments, refund } = setup([{ userId: 'a', score: 12 }, { userId: 'b', score: 10 }], status);
  await expect(refund()).rejects.toThrow(message);
  expect(tx.registration.findMany).not.toHaveBeenCalled();
  expect(payments.requestRefund).not.toHaveBeenCalled();
});
