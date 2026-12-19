import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Account } from './ledger.service';
import { PaymentsService } from './payments.service';

const actor = { type: 'ADMIN', id: 'reviewer' } as const;
const pendingOrder = {
  id: 'local-order', receiptNo: 'TW-DEMO', userId: 'student', kind: 'COIN_TOPUP', provider: 'MANUAL_UPI',
  amountPaise: 10_000, status: 'PENDING_REVIEW', manualUtr: '123456789123',
  manualUpiSnapshot: { upiId: 'test@mockbank', payeeName: 'Testwise Demo', reviewHours: 4 },
  refunds: [], createdAt: new Date('2026-12-19T08:00:00Z'), expiresAt: new Date('2026-12-19T08:30:00Z'),
};

function setup(order = pendingOrder) {
  const database = {
    $queryRaw: jest.fn(),
    order: {
      findUnique: jest.fn().mockResolvedValue(order),
      update: jest.fn(async ({ data }) => ({ ...order, ...data })),
    },
  };
  const prisma = {
    order: database.order,
    $transaction: async (operation: (tx: typeof database) => unknown) => operation(database),
  };
  const audit = { log: jest.fn() };
  const ledger = { post: jest.fn() };
  const service = new PaymentsService(
    prisma as never, null as never, audit as never, ledger as never, null as never, null as never, null as never, null as never,
  );
  const fulfill = jest.spyOn(service, 'fulfill').mockResolvedValue(undefined);
  return { service, database, ledger, fulfill };
}

describe('manual UPI order review', () => {
  it('uses the receipt as the merchant reference in the QR payment link', async () => {
    const { service } = setup({ ...pendingOrder, status: 'CREATED', expiresAt: new Date(Date.now() + 60_000) });
    const order = await service.myOrder('student', pendingOrder.id);
    const instructions = order.manualUpi?.instructions;
    expect(instructions?.qrImage).toMatch(/^data:image\/png;base64,/);
    const paymentUrl = new URL(instructions!.upiUrl);
    expect(paymentUrl.searchParams.get('tr')).toBe(pendingOrder.receiptNo);
    expect(paymentUrl.searchParams.get('am')).toBe('100.00');
  });

  it('returns an existing submission when the learner retries the same reference', async () => {
    const { service, database, fulfill } = setup();
    const result = await service.submitManualUtr('student', pendingOrder.id, pendingOrder.manualUtr);
    expect(result).toMatchObject({ status: 'PENDING_REVIEW', manualUpi: { utr: pendingOrder.manualUtr } });
    expect(database.order.update).not.toHaveBeenCalled();
    expect(fulfill).not.toHaveBeenCalled();
    await expect(service.submitManualUtr('other-student', pendingOrder.id, pendingOrder.manualUtr)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects a mismatched receipt amount with no fulfilment or ledger change', async () => {
    const { service, database, ledger, fulfill } = setup();
    await expect(service.reviewManualUpi(pendingOrder.id, { approved: true, amountPaise: 9_900 }, actor)).rejects.toBeInstanceOf(BadRequestException);
    expect(database.order.update).not.toHaveBeenCalled();
    expect(ledger.post).not.toHaveBeenCalled();
    expect(fulfill).not.toHaveBeenCalled();
  });

  it('books a verified credit and fulfils in the same transaction', async () => {
    const { service, database, ledger, fulfill } = setup();
    await expect(service.reviewManualUpi(pendingOrder.id, { approved: true, amountPaise: 10_000 }, actor)).resolves.toMatchObject({ status: 'PAID' });
    expect(ledger.post).toHaveBeenCalledWith(
      [{ account: Account.MANUAL_UPI_BANK, debit: 10_000 }, { account: Account.COIN_LIABILITY_PURCHASED, credit: 10_000 }],
      expect.objectContaining({ orderId: pendingOrder.id }),
      database,
    );
    expect(fulfill).toHaveBeenCalledWith(pendingOrder.id, database);
  });

  it('refuses a second decision once payment has been reviewed', async () => {
    const { service, ledger, fulfill } = setup({ ...pendingOrder, status: 'PAID' });
    await expect(service.reviewManualUpi(pendingOrder.id, { approved: true, amountPaise: 10_000 }, actor)).rejects.toBeInstanceOf(ConflictException);
    expect(ledger.post).not.toHaveBeenCalled();
    expect(fulfill).not.toHaveBeenCalled();
  });
});
