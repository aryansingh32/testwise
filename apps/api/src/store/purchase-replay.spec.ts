import { StoreService } from './store.service';

describe('series purchase replay', () => {
  it('does not extend expired or revoked access using an already paid order', async () => {
    const prisma: any = {
      testSeries: { findUnique: jest.fn().mockResolvedValue({ id: 'series', status: 'PUBLISHED', pricePaise: 100 }) },
      enrollment: { findFirst: jest.fn().mockResolvedValue(null) },
      order: { findUnique: jest.fn().mockResolvedValue({ userId: 'u', kind: 'SERIES_PURCHASE', refId: 'series', status: 'PAID' }) },
      $executeRaw: jest.fn(),
      $transaction: jest.fn(async cb => cb(prisma)),
    };
    const payments = { singleFlight: jest.fn(async (_key, run) => run()), createCoinOrder: jest.fn(), fulfill: jest.fn() };
    const service = new StoreService(prisma, payments as never, {} as never, {} as never, {} as never, {} as never);
    await expect(service.purchase('u', 'slug', { idempotencyKey: 'old' })).rejects.toThrow('already processed');
    expect(payments.fulfill).not.toHaveBeenCalled();
    expect(payments.createCoinOrder).not.toHaveBeenCalled();
    expect(payments.singleFlight.mock.calls[0][0]).toBe(JSON.stringify(['u', 'SERIES_PURCHASE', 'series', 'old']));
  });
});
