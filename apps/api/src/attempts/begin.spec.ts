import { ConflictException, NotFoundException } from '@nestjs/common';
import { AttemptsService } from './attempts.service';

const minutes = (n: number) => n * 60_000;
function make(attempt: Record<string, unknown> | null) {
  const updates: unknown[] = [];
  const prisma = {
    attempt: {
      findUnique: async () => attempt,
      updateMany: async (a: unknown) => void updates.push(a),
    },
  };
  const config = { get: async () => ({ gracePeriodSeconds: 20 }) };
  const svc = new AttemptsService(prisma as never, config as never, null as never, null as never, null as never, null as never);
  // The paper itself is covered elsewhere: begin() only has to start the clock and hand back the paper.
  const paperDto = jest.spyOn(svc, 'paperDto').mockResolvedValue({ begun: true } as never);
  const submit = jest.spyOn(svc, 'submit').mockResolvedValue({} as never);
  return { svc, updates, paperDto, submit };
}
const row = (over: Record<string, unknown> = {}) => ({
  id: 'a1', userId: 'u1', status: 'IN_PROGRESS', beganAt: null, deadlineAt: new Date(Date.now() + minutes(30)),
  test: { durationMinutes: 30 }, tournament: null, ...over,
});

describe('begin (timer starts on Start, not on attempt creation)', () => {
  it('restarts the clock for the full duration from now', async () => {
    const { svc, updates } = make(row());
    await svc.begin('a1', 'u1');
    const data = (updates[0] as { data: { deadlineAt: Date; beganAt: Date } }).data;
    expect(data.deadlineAt.getTime() - data.beganAt.getTime()).toBe(minutes(30));
  });
  it('is idempotent: a second call never moves the deadline', async () => {
    const { svc, updates } = make(row({ beganAt: new Date() }));
    await svc.begin('a1', 'u1');
    expect(updates).toHaveLength(0);
  });
  it('caps a tournament attempt at the end of the window', async () => {
    const { svc, updates } = make(row({ tournament: { durationMinutes: 60, endsAt: new Date(Date.now() + minutes(10)) } }));
    await svc.begin('a1', 'u1');
    const data = (updates[0] as { data: { deadlineAt: Date; beganAt: Date } }).data;
    expect(Math.round((data.deadlineAt.getTime() - data.beganAt.getTime()) / 60_000)).toBe(10);
  });
  it('refuses another student, a submitted attempt, and an attempt that expired unstarted', async () => {
    await expect(make(row()).svc.begin('a1', 'someone-else')).rejects.toBeInstanceOf(NotFoundException);
    await expect(make(row({ status: 'SUBMITTED' })).svc.begin('a1', 'u1')).rejects.toBeInstanceOf(ConflictException);
    const expired = make(row({ deadlineAt: new Date(Date.now() - minutes(5)) }));
    await expect(expired.svc.begin('a1', 'u1')).rejects.toBeInstanceOf(ConflictException);
    expect(expired.submit).toHaveBeenCalled();
  });
});
