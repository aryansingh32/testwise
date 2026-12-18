import { TournamentsService } from './tournaments.service';

function setup(funded: number, confirmed = 50) {
  const tx = {
    $queryRaw: jest.fn(),
    tournament: { findUniqueOrThrow: async () => ({ id: 't', status: 'REG_CLOSED', testId: 'test', endsAt: new Date(Date.now() + 60_000), minParticipants: 50, fundingSource: 'ENTRY_FEES', prizeTiers: [{ fromRank: 1, toRank: 1, amountPaise: 40000 }] }), updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    registration: { count: async () => confirmed },
    ledgerEntry: { aggregate: async () => ({ _sum: { creditPaise: funded + 100, debitPaise: 100 } }) },
  };
  const prisma = { $transaction: async (fn: (t: unknown) => unknown) => fn(tx) };
  const service = new TournamentsService(prisma as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
  return { tx, start: () => (service as any).move('t', 'REG_CLOSED', 'LIVE', { type: 'SYSTEM' }) };
}

it('does not start a room whose net collected prize funding is below the advertised prizes', async () => {
  const { start, tx } = setup(39999);
  await expect(start()).rejects.toThrow('underfunded');
  expect(tx.tournament.updateMany).not.toHaveBeenCalled();
});
it('checks minimum participants for manual and automatic starts alike', async () => {
  const { start, tx } = setup(40000, 49);
  await expect(start()).rejects.toThrow('Minimum of 50');
  expect(tx.tournament.updateMany).not.toHaveBeenCalled();
});
it('permits the transition check when actual net funding exactly covers the advertised pool', async () => {
  const { start, tx } = setup(40000);
  await start();
  expect(tx.tournament.updateMany).toHaveBeenCalledTimes(1);
});

it('leaves every scheduled room untouched before its start time', async () => {
  const prisma = {
    tournamentRoom: {
      findMany: async () => [{ id: 'room', status: 'OPEN', startsAt: new Date(Date.now() + 60_000), slots: [] }],
    },
    $transaction: jest.fn(),
  };
  const service = new TournamentsService(prisma as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
  await expect((service as any).prepareRoomsForStart('t')).rejects.toThrow('scheduled start time');
  expect(prisma.$transaction).not.toHaveBeenCalled();
});
