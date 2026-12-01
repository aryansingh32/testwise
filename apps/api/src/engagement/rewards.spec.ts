import { GameCoinsService } from './game-coins.service';
import { MissionsService } from './engagement.services';

describe('game reward daily cap', () => {
  function setup(initial = 0) {
    let earned = initial;
    const ledger = new Set<string>();
    let tail = Promise.resolve();
    let locked = false;
    const tx = {
      $queryRaw: jest.fn(async () => { locked = true; return [{ id: 'student' }]; }),
      walletTxn: {
        findUnique: jest.fn(async ({ where }: { where: { idempotencyKey: string } }) => {
          expect(locked).toBe(true);
          return ledger.has(where.idempotencyKey) ? { id: 'existing' } : null;
        }),
        aggregate: jest.fn(async () => {
          expect(locked).toBe(true);
          return { _sum: { earnedDelta: earned } };
        }),
      },
    };
    const prisma = { $transaction: jest.fn((callback: (client: typeof tx) => Promise<unknown>) => {
      const result = tail.then(async () => { locked = false; return callback(tx); });
      tail = result.then(() => undefined, () => undefined);
      return result;
    }) };
    const wallet = { grantAutomatic: jest.fn(async (_tx, _user, amount: number, _type, opts: { idempotencyKey: string }) => {
      earned += amount;
      ledger.add(opts.idempotencyKey);
      return { id: opts.idempotencyKey };
    }) };
    const notifications = { event: jest.fn().mockResolvedValue(undefined) };
    const service = new GameCoinsService(prisma as never, {} as never, wallet as never, notifications as never);
    const grant = (key: string) => (service as unknown as { grant(user: string, coins: number, key: string, memo: { en: string; hi: string }, cap: number): Promise<number> }).grant('student', 10, key, { en: 'Reward', hi: 'पुरस्कार' }, 150);
    return { grant, tx, wallet };
  }

  it('reads the cap under a lock and limits concurrent distinct rewards to the remaining balance', async () => {
    const { grant, tx } = setup(145);
    expect(await Promise.all([grant('first'), grant('second')])).toEqual([5, 0]);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it('does not pay a repeated reward key twice', async () => {
    const { grant, wallet } = setup();
    expect(await Promise.all([grant('same'), grant('same')])).toEqual([10, 0]);
    expect(wallet.grantAutomatic).toHaveBeenCalledTimes(1);
  });
});

describe('completed mission recovery', () => {
  it('retries coins even when XP was previously awarded and tolerates notification failure', async () => {
    const mission = { id: 'daily', type: 'LOGIN', target: 1, xp: 10, active: true, titleEn: 'Visit', titleHi: 'आएँ' };
    const prisma = { attempt: { count: jest.fn().mockResolvedValue(0), aggregate: jest.fn().mockResolvedValue({ _sum: { correctCount: 0 } }) }, registration: { count: jest.fn().mockResolvedValue(0) } };
    const config = { get: jest.fn(async (key: string) => key === 'features.flags' ? { dailyMissions: true } : { missions: [mission] }) };
    const xp = { award: jest.fn().mockResolvedValueOnce(10).mockResolvedValue(0) };
    const notifications = { event: jest.fn().mockRejectedValue(new Error('push unavailable')) };
    const game = { missionCompleted: jest.fn().mockRejectedValueOnce(new Error('wallet unavailable')).mockResolvedValue(3) };
    const service = new MissionsService(prisma as never, config as never, xp as never, notifications as never, game as never);
    expect((await service.forUser('student'))[0].done).toBe(true);
    expect((await service.forUser('student'))[0].done).toBe(true);
    expect(game.missionCompleted).toHaveBeenCalledTimes(2);
    expect(notifications.event).toHaveBeenCalledTimes(1);
  });
});

describe('XP ledger atomicity', () => {
  it('records an XP event and balance update in the same transaction', async () => {
    const tx = { xpEvent: { createMany: jest.fn().mockResolvedValue({ count: 1 }) }, user: { update: jest.fn().mockResolvedValue({}) } };
    const prisma = { $transaction: jest.fn(async (fn) => fn(tx)) };
    const { XpService } = await import('./engagement.services');
    const service = new XpService(prisma as never);
    expect(await service.award('student', 10, 'test', 'attempt')).toBe(10);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: 'student' }, data: { xp: { increment: 10 } } });
  });
});
