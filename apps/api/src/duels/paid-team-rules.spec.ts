import { CONFIG_REGISTRY, paidDuelTeamRulesSchema } from '@testwise/shared';
import { PaidDuelsService } from './paid-duels.service';
import { minimumTeamHumans, roomTeams, teamPrize } from './paid-team-rules';

const people = (a: number, b: number) => [...Array.from({ length: a }, (_, i) => ({
  side: 'A', slotNumber: i + 1, cycle: 2, userId: `a${i}`, botPersonaId: null,
})), ...Array.from({ length: b }, (_, i) => ({
  side: 'B', slotNumber: i + 5, cycle: 2, userId: `b${i}`, botPersonaId: null,
}))];

function fixture(a: number, b: number, rules: Record<string, unknown> = {}, paidBots = false, upcoming = false) {
  const room = {
    id: 'room', cycle: 2, teamSize: 4, startsAt: new Date(Date.now() + (upcoming ? 60_000 : -1_000)),
    seats: people(a, b), status: 'WAITING', offer: { titleEn: 'Test', status: 'LIVE', teamRules: rules },
    entryCoins: 100, prizeCoins: 640,
  };
  const tx = {
    $queryRaw: jest.fn(),
    duelRoom: { findUnique: jest.fn().mockResolvedValue(room), update: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    duel: { create: jest.fn().mockResolvedValue({ id: 'duel' }) },
    duelRoomSeat: { createMany: jest.fn() },
    botPersona: { findMany: jest.fn().mockResolvedValue([{ id: 'persona' }]) },
  };
  const wallet = { settings: jest.fn().mockResolvedValue({ coinValuePaise: 1 }), refundDuelEntry: jest.fn(), payTeamDuelPrizes: jest.fn() };
  const notifications = { event: jest.fn().mockResolvedValue(undefined) };
  const prisma = { duelRoom: { findUnique: tx.duelRoom.findUnique }, duelRoomSeat: {}, $transaction: jest.fn(async (fn) => fn(tx)) };
  const config = { get: jest.fn(async (k: keyof typeof CONFIG_REGISTRY) => k === 'duels.bots'
    ? { ...CONFIG_REGISTRY[k].default, paidEnabled: paidBots } : CONFIG_REGISTRY[k].default) };
  const service = new PaidDuelsService(prisma as never, config as never, wallet as never, {} as never, notifications as never, {} as never);
  return { service, tx, wallet };
}

describe('scheduled Stake Duel team rules', () => {
  it.each([2, 3, 4])('allows one vacancy independently on each %i-player team', (size) => {
    expect(minimumTeamHumans(size, true, {})).toBe(size - 1);
    expect(minimumTeamHumans(size, true, { allowedVacancies: 0 })).toBe(size);
    expect(minimumTeamHumans(size, false, {})).toBe(size);
  });

  it('generates stable and distinct room identities and honors admin overrides', () => {
    const rules = { teamAName: 'Rockets', teamBColor: '#123456' };
    const teams = roomTeams('room-1', rules);
    expect(teams).toEqual(roomTeams('room-1', rules));
    expect(teams.A.name).toBe('Rockets');
    expect(teams.B.name).not.toBe(teams.A.name);
    expect(teams.B.color).toBe('#123456');
    expect(paidDuelTeamRulesSchema.parse({}).fillWithBots).toBe(false);
  });

  it.each([[3, 4, 'matched'], [3, 3, 'matched'], [2, 4, 'underfilled']])(
    'evaluates a %i vs %i roster as %s at kickoff', async (a, b, result) => {
      const { service, tx } = fixture(a as number, b as number);
      await expect(service['prepareScheduledTeams']('room', 2, 90)).resolves.toBe(result);
      expect(tx.duel.create).toHaveBeenCalledTimes(result === 'matched' ? 1 : 0);
      expect(tx.duelRoomSeat.createMany).not.toHaveBeenCalled();
    },
  );

  it('fills a vacant slot only when the batch and global bot policy are enabled', async () => {
    const { service, tx } = fixture(3, 4, { fillWithBots: true }, true);
    await expect(service['prepareScheduledTeams']('room', 2, 90)).resolves.toBe('matched');
    expect(tx.duelRoomSeat.createMany).toHaveBeenCalledWith({
      data: [{ roomId: 'room', cycle: 2, side: 'A', userId: null, slotNumber: 4, botPersonaId: 'persona' }],
    });
    const disabled = fixture(3, 4, { fillWithBots: true });
    await disabled.service['prepareScheduledTeams']('room', 2, 90);
    expect(disabled.tx.duelRoomSeat.createMany).not.toHaveBeenCalled();
  });

  it('refunds the departing player and everyone else when a viable team drops below minimum', async () => {
    const { service, tx, wallet } = fixture(3, 4, {}, false, true);
    await expect(service.leave('a0', 'room')).resolves.toEqual({ ok: true });
    expect(tx.duelRoom.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'CANCELLED' }) }));
    expect(wallet.refundDuelEntry).toHaveBeenCalledTimes(7);
  });

  it('redistributes a short-handed win without paying beyond funded escrow or splitting fractional coins', async () => {
    const { service, tx, wallet } = fixture(3, 4);
    await expect(service.settle('duel', 'A')).resolves.toMatchObject({ prize: 639, perWinnerCoins: 213, feeCoins: 61 });
    expect(wallet.payTeamDuelPrizes).toHaveBeenCalledWith(tx, ['a0', 'a1', 'a2'], 'room', 2, 639, 100, expect.any(Array));
    expect(teamPrize(800, 100, 7, 3)).toBe(699);
  });
});
