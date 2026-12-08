import { Account, LedgerService } from './ledger.service';

describe('ledger amount integrity', () => {
  it.each([-1, NaN, Infinity, 0.5, 2147483648])('rejects invalid amount %s before writing', async amount => {
    const prisma = { ledgerEntry: { createMany: jest.fn() } };
    const service = new LedgerService(prisma as never);
    await expect(service.post([{ account: Account.GATEWAY_RECEIVABLE, debit: amount }, { account: Account.PLATFORM_REVENUE, credit: amount }], { memo: 'test' })).rejects.toThrow('Invalid ledger line');
    expect(prisma.ledgerEntry.createMany).not.toHaveBeenCalled();
  });
  it('posts balanced integer amounts', async () => {
    const prisma = { ledgerEntry: { createMany: jest.fn().mockResolvedValue({ count: 2 }) } };
    await new LedgerService(prisma as never).post([{ account: Account.GATEWAY_RECEIVABLE, debit: 100 }, { account: Account.PLATFORM_REVENUE, credit: 100 }], { memo: 'test' });
    expect(prisma.ledgerEntry.createMany).toHaveBeenCalledTimes(1);
  });
});
