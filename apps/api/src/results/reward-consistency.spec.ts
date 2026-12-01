import { ResultsService } from './results.service';

function setup(claimed: number) {
  const entry = { id: 'e', userId: 'u', rewardStatus: 'APPROVED', disqualified: false, rewardPaise: 1000, rank: 1 };
  const tx = { $queryRaw: jest.fn(), resultVersion: { findUniqueOrThrow: jest.fn().mockResolvedValue({ status: 'FINAL' }) }, resultEntry: { updateMany: jest.fn().mockResolvedValue({ count: claimed }) } };
  const prisma = {
    tournament: { findUnique: async () => ({ id: 't', status: 'FINAL', fundingSource: 'ENTRY_FEES', titleEn: 'Quiz', slug: 'quiz' }) },
    resultVersion: { findFirst: async () => ({ id: 'v', status: 'FINAL', entries: [entry] }) },
    $transaction: async (fn: (t: unknown) => unknown) => fn(tx),
  };
  const ledger = { post: jest.fn() };
  const notifications = { event: jest.fn() };
  const wallet = { settings: async () => ({ coinValuePaise: 10, enabled: true, tournamentPrizesAsCoins: true }), earn: jest.fn() };
  const service = new ResultsService(prisma as never, {} as never, { log: jest.fn() } as never, notifications as never, {} as never, ledger as never, wallet as never);
  return { service, tx, ledger, notifications, wallet };
}

it.each(['MARK_PAID', 'PAY_COINS', 'WITHHOLD'] as const)('does not post money or notify when a concurrent %s action already changed the reward', async (action) => {
  const { service, ledger, notifications, wallet, tx } = setup(0);
  await expect(service.rewards('t', { userIds: ['u'], action, payoutRef: 'bank-ref', reason: 'Reviewed' }, { type: 'ADMIN', id: 'admin' })).resolves.toEqual({ changed: 0 });
  expect(tx.resultEntry.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'e', rewardStatus: 'APPROVED', disqualified: false, version: { status: 'FINAL' } } }));
  expect(ledger.post).not.toHaveBeenCalled();
  expect(wallet.earn).not.toHaveBeenCalled();
  expect(notifications.event).not.toHaveBeenCalled();
});

it('posts and notifies exactly once after claiming a payout transition', async () => {
  const { service, ledger, notifications } = setup(1);
  await expect(service.rewards('t', { userIds: ['u'], action: 'MARK_PAID', payoutRef: 'bank-ref' }, { type: 'ADMIN', id: 'admin' })).resolves.toEqual({ changed: 1 });
  expect(ledger.post).toHaveBeenCalledTimes(1);
  expect(notifications.event).toHaveBeenCalledTimes(1);
});

it('blocks payout when results were reopened before the transaction acquired its lock', async () => {
  const { service, tx, ledger, wallet } = setup(1);
  tx.resultVersion.findUniqueOrThrow.mockResolvedValue({ status: 'PROVISIONAL' });
  await expect(service.rewards('t', { userIds: ['u'], action: 'MARK_PAID', payoutRef: 'bank-ref' }, { type: 'ADMIN', id: 'admin' })).rejects.toThrow('Results are no longer final');
  expect(tx.resultEntry.updateMany).not.toHaveBeenCalled();
  expect(ledger.post).not.toHaveBeenCalled();
  expect(wallet.earn).not.toHaveBeenCalled();
});
