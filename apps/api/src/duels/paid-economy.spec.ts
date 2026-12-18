import { CONFIG_REGISTRY, levelForXp, paidDuelOfferSchema } from '@testwise/shared';
import { audienceReason } from '../common/eligibility';
import { PaidDuelsService } from './paid-duels.service';

describe('paid duel entry funding', () => {
  it.each([
    ['adult', new Date('2000-01-01'), 'ANY', 'ANY'],
    ['minor', new Date('2020-01-01'), 'ANY', 'EARNED_ONLY'],
    ['unknown age', null, 'ANY', 'EARNED_ONLY'],
    ['adult with a saved restriction', new Date('2000-01-01'), 'EARNED_ONLY', 'EARNED_ONLY'],
  ])('sets the funding source for %s', async (_label, dateOfBirth, entrySource, expected) => {
    const user = { id: 'student', status: 'ACTIVE', audience: 'EXAM', guardianConsent: true, dateOfBirth };
    const room = { id: 'room', status: 'OPEN', entryCoins: 20, cycle: 0 };
    const tx = { duelRoom: { findFirst: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(room), updateMany: jest.fn().mockResolvedValue({ count: 1 }) } };
    const prisma = {
      user: { findUniqueOrThrow: jest.fn().mockResolvedValue(user) },
      duelOffer: { findUnique: jest.fn().mockResolvedValue({ id: 'offer', status: 'LIVE', entryCoins: 20, eligibility: {} }) },
      duelRoom: { count: jest.fn().mockResolvedValue(0) },
      $transaction: jest.fn(async (fn) => fn(tx)),
    };
    const config = { get: jest.fn(async (key: keyof typeof CONFIG_REGISTRY) => key === 'duels.paid'
      ? { ...CONFIG_REGISTRY['duels.paid'].default, enabled: true, entrySource }
      : CONFIG_REGISTRY[key].default) };
    const wallet = {
      settings: jest.fn().mockResolvedValue({ enabled: true }),
      duelEntriesToday: jest.fn().mockResolvedValue({ count: 0, coins: 0 }),
      holdDuelEntry: jest.fn().mockResolvedValue({ balance: 0 }),
    };
    const service = new PaidDuelsService(prisma as never, config as never, wallet as never, {} as never, {} as never, {} as never);
    await expect(service.join('student', 'offer')).resolves.toMatchObject({ roomId: 'room', status: 'WAITING' });
    expect(wallet.holdDuelEntry).toHaveBeenCalledWith(tx, 'student', 'room', 1, 20, expected);
  });

  it('refunds the previous entry before taking a fresh entry in an expired room', async () => {
    const target = { id: 'room', playerAId: 'previous', status: 'WAITING', entryCoins: 20, cycle: 3 };
    const rooms = { findFirst: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(target), updateMany: jest.fn().mockResolvedValue({ count: 1 }) };
    const wallet = { refundDuelEntry: jest.fn().mockResolvedValue({}), holdDuelEntry: jest.fn().mockResolvedValue({ balance: 20 }) };
    const service = new PaidDuelsService({} as never, {} as never, wallet as never, {} as never, {} as never, {} as never);
    const tx = { duelRoom: rooms };
    await service['takeSeat'](tx as never, { id: 'offer' } as never, 'next', 'ANY', 10, 90);
    expect(rooms.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ cycle: 3 }) }));
    expect(wallet.refundDuelEntry).toHaveBeenCalledWith(tx, 'previous', 'room', 3, 'No opponent joined in time');
    expect(wallet.holdDuelEntry).toHaveBeenCalledWith(tx, 'next', 'room', 4, 20, 'ANY');
    expect(wallet.refundDuelEntry.mock.invocationCallOrder[0]).toBeLessThan(wallet.holdDuelEntry.mock.invocationCallOrder[0]);
  });
});

describe('scheduled Stake Duel rooms', () => {
  it('refunds each member of both sides once when a team match ties', async () => {
    const seats = [
      { cycle: 2, side: 'A', slotNumber: 1, userId: 'a1' },
      { cycle: 2, side: 'A', slotNumber: 2, userId: 'a2' },
      { cycle: 2, side: 'B', slotNumber: 3, userId: 'b1' },
      { cycle: 2, side: 'B', slotNumber: 4, userId: 'b2' },
      { cycle: 1, side: 'A', slotNumber: 1, userId: 'previous' },
    ];
    const room = { id: 'room', cycle: 2, teamSize: 2, entryCoins: 20, prizeCoins: 80, seats };
    const tx = { duelRoom: { updateMany: jest.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 }) } };
    const prisma = {
      duelRoom: { findUnique: jest.fn().mockResolvedValue(room) },
      $transaction: jest.fn(async (fn) => fn(tx)),
    };
    const wallet = { settings: jest.fn().mockResolvedValue({ coinValuePaise: 10 }), refundDuelEntry: jest.fn() };
    const notifications = { event: jest.fn().mockResolvedValue(undefined) };
    const service = new PaidDuelsService(prisma as never, {} as never, wallet as never, {} as never, notifications as never, {} as never);
    await expect(service.settle('duel', 'DRAW')).resolves.toMatchObject({ winnerSide: 'DRAW', prize: 0 });
    await expect(service.settle('duel', 'DRAW')).resolves.toBeNull();
    expect(wallet.refundDuelEntry.mock.calls.map((call) => call.slice(1, 4))).toEqual([
      ['a1', 'room', 2], ['a2', 'room', 2], ['b1', 'room', 2], ['b2', 'room', 2],
    ]);
  });

  it('leaves the linked duel untouched when its scheduled room cannot be claimed', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 0 });
    const update = jest.fn();
    const tx = { $queryRaw: jest.fn(), duelRoom: { updateMany }, duel: { update } };
    const prisma = { $transaction: jest.fn(async (fn) => fn(tx)) };
    const service = new PaidDuelsService(prisma as never, {} as never, {} as never, {} as never, {} as never, {} as never);
    await expect(service.startRoom('room', 'duel', { status: 'ACTIVE' })).resolves.toBeNull();
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'room', duelId: 'duel', status: 'MATCHED' }),
    }));
    expect(update).not.toHaveBeenCalled();
  });
});

describe('level curve', () => {
  it('starts at level 1 and slows down', () => {
    expect(levelForXp(0, 100).level).toBe(1);
    expect(levelForXp(99, 100).level).toBe(1);
    expect(levelForXp(100, 100).level).toBe(2);
    expect(levelForXp(299, 100).level).toBe(2);
    expect(levelForXp(300, 100).level).toBe(3);
    expect(levelForXp(600, 100).level).toBe(4);
  });
  it('reports progress inside the level', () => {
    const l = levelForXp(150, 100); // level 2: 100..300
    expect(l).toMatchObject({ level: 2, xpIntoLevel: 50, xpForNext: 200, progressPct: 25 });
  });
});

describe('offer validation', () => {
  const base = { titleEn: 'Quick duel', entryCoins: 50, prizeCoins: 100, questionCount: 5, secondsPerQuestion: 20, rooms: 20 };
  it('accepts prize 75 or 100 for entry 50', () => {
    expect(paidDuelOfferSchema.safeParse({ ...base, prizeCoins: 75 }).success).toBe(true);
    expect(paidDuelOfferSchema.safeParse(base).success).toBe(true);
  });
  it('rejects a prize bigger than both entries (the platform cannot pay out more than it holds)', () => {
    expect(paidDuelOfferSchema.safeParse({ ...base, prizeCoins: 101 }).success).toBe(false);
  });
  it('rejects zero entry and absurd room counts', () => {
    expect(paidDuelOfferSchema.safeParse({ ...base, entryCoins: 0 }).success).toBe(false);
    expect(paidDuelOfferSchema.safeParse({ ...base, rooms: 5000 }).success).toBe(false);
  });
});

describe('who can join (audience)', () => {
  const student = { audience: 'SCHOOL' as const, classLevel: 9, dateOfBirth: new Date('2010-01-01') };
  const aspirant = { audience: 'EXAM' as const, classLevel: null, dateOfBirth: new Date('2000-01-01') };
  it('empty eligibility means everyone', () => {
    expect(audienceReason({}, student, [])).toBeNull();
    expect(audienceReason({ audience: [], classLevels: [], examIds: [] }, aspirant, [])).toBeNull();
  });
  it('restricts by audience', () => {
    expect(audienceReason({ audience: ['EXAM'] }, student, [])).not.toBeNull();
    expect(audienceReason({ audience: ['EXAM'] }, aspirant, [])).toBeNull();
    expect(audienceReason({ audience: ['SCHOOL'] }, aspirant, [])).not.toBeNull();
  });
  it('restricts by class', () => {
    expect(audienceReason({ classLevels: [8, 9] }, student, [])).toBeNull();
    expect(audienceReason({ classLevels: [10] }, student, [])).not.toBeNull();
  });
  it('restricts by chosen exam', () => {
    expect(audienceReason({ examIds: ['ssc'] }, aspirant, ['ssc', 'jee'])).toBeNull();
    expect(audienceReason({ examIds: ['ssc'] }, aspirant, ['jee'])).not.toBeNull();
  });
  it('restricts by age and needs a date of birth for it', () => {
    expect(audienceReason({ minAge: 18 }, student, [])).not.toBeNull();
    expect(audienceReason({ minAge: 18 }, aspirant, [])).toBeNull();
    expect(audienceReason({ minAge: 18 }, { ...aspirant, dateOfBirth: null }, [])).not.toBeNull();
  });
});
