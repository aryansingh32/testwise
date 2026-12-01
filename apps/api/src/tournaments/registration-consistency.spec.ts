import { ConflictException } from '@nestjs/common';
import { RegistrationsService } from './registrations.service';

function setup() {
  const tournament = { id: 't', slug: 'quiz', status: 'REG_OPEN', entryMode: 'FREE', eligibility: {}, registrationOpensAt: new Date(Date.now() - 1000), registrationClosesAt: new Date(Date.now() + 60_000) };
  const current = { ...tournament };
  const tx = {
    $queryRaw: jest.fn(),
    tournament: { findUniqueOrThrow: async () => current },
    registration: { findUnique: jest.fn().mockResolvedValue({ status: 'CONFIRMED' }), count: jest.fn(), upsert: jest.fn() },
  };
  const prisma = {
    tournament: { findUnique: async () => tournament },
    user: { findUniqueOrThrow: async () => ({ id: 'u' }) },
    registration: { findUnique: async () => null },
    $transaction: async (fn: (tx: unknown) => unknown) => fn(tx),
  };
  const payments = { singleFlight: async (_key: string, fn: () => unknown) => fn() };
  const service = new RegistrationsService(prisma as never, { get: async () => ({}) } as never, payments as never, {} as never, {} as never, { log: jest.fn() } as never);
  jest.spyOn(service, 'eligibility').mockResolvedValue(null);
  return { current, tx, register: () => service.register('u', 'quiz', { idempotencyKey: 'retry-key' }) };
}

describe('registration checks under the capacity lock', () => {
  it('returns a registration created by a concurrent request instead of charging again', async () => {
    const { register, tx } = setup();
    await expect(register()).resolves.toEqual({ status: 'CONFIRMED', checkout: null });
    expect(tx.registration.upsert).not.toHaveBeenCalled();
    expect(tx.registration.count).not.toHaveBeenCalled();
  });
  it('rejects registration when the tournament closed after the initial read', async () => {
    const { register, current, tx } = setup();
    current.status = 'REG_CLOSED';
    await expect(register()).rejects.toBeInstanceOf(ConflictException);
    expect(tx.registration.upsert).not.toHaveBeenCalled();
  });
  it('enforces the closing timestamp even if the lifecycle worker has not advanced status', async () => {
    const { register, current } = setup();
    current.registrationClosesAt = new Date(Date.now() - 1);
    await expect(register()).rejects.toBeInstanceOf(ConflictException);
  });
});
