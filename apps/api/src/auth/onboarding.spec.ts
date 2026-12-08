import { AuthService } from './auth.service';
import { onboardingSchema, type OnboardingInput } from '@testwise/shared';

const input: OnboardingInput = { audience: 'SCHOOL', classLevel: 10, board: 'CBSE', dateOfBirth: '2000-01-01', language: 'HI', examIds: [], targetYear: 2028, dailyGoalQuestions: 50 };
function setup(onboarded = false, automaticCoinGrantsEnabled = false, ageVerificationEnabled = false) {
  const existing = { id: 'student', email: null, displayName: 'Student', language: 'EN', audience: 'SCHOOL', classLevel: 10, board: 'CBSE', dateOfBirth: new Date('2000-01-01'), guardianConsent: false, onboardedAt: onboarded ? new Date('2026-01-01') : null, exams: [], streakDays: 20, lastActiveOn: new Date('2026-11-17'), xp: 120, createdAt: new Date('2026-01-01'), dailyGoalQuestions: 25, targetYear: null };
  const tx = { $queryRaw: jest.fn().mockResolvedValue([{}]), user: { findUniqueOrThrow: jest.fn().mockResolvedValue(existing), update: jest.fn(async ({ data }) => ({ ...existing, ...data })) }, userExam: { deleteMany: jest.fn().mockResolvedValue({}), createMany: jest.fn().mockResolvedValue({}) } };
  const prisma = { $transaction: jest.fn(async (fn) => fn(tx)) };
  const wallet = { grantAutomatic: jest.fn().mockResolvedValue({}) };
  const config = { get: jest.fn(async (key: string) => key === 'wallet.settings'
    ? { enabled: true, automaticCoinGrantsEnabled, newcomerBonusCoins: 50 }
    : { adultAge: 18, minorRequiresGuardianConsent: true, ageVerificationEnabled }) };
  return { tx, wallet, service: new AuthService(prisma as never, null as never, config as never, null as never, null as never, null as never, null as never, wallet as never) };
}
describe('onboarding completion', () => {
  it('persists study goals and exposes them in the returned profile', async () => {
    const { service, tx } = setup();
    const me = await service.onboard('student', input);
    expect(me.dailyGoalQuestions).toBe(50);
    expect(me.targetYear).toBe(2028);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.user.update.mock.calls[0][0].data.lastActiveOn).toBeInstanceOf(Date);
  });
  it('keeps established streaks and does not grant welcome coins again on a retry', async () => {
    const { service, tx, wallet } = setup(true);
    expect((await service.onboard('student', input)).streakDays).toBe(20);
    expect(tx.userExam.deleteMany).not.toHaveBeenCalled();
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(wallet.grantAutomatic).not.toHaveBeenCalled();
  });
  it('ignores a saved welcome amount when automatic grants are off', async () => {
    const { service, wallet } = setup();
    await service.onboard('student', input);
    expect(wallet.grantAutomatic).not.toHaveBeenCalled();
  });
  it('grants the configured welcome amount after an admin opts in', async () => {
    const { service, tx, wallet } = setup(false, true);
    await service.onboard('student', input);
    expect(wallet.grantAutomatic).toHaveBeenCalledWith(tx, 'student', 50, 'GAME_REWARD', expect.objectContaining({ idempotencyKey: 'newcomer-welcome:student' }));
  });
  it('rejects impossible calendar dates before writing anything', async () => {
    const { service, tx } = setup();
    await expect(service.onboard('student', { ...input, dateOfBirth: '2000-02-30' })).rejects.toThrow('valid date');
    expect(tx.user.update).not.toHaveBeenCalled();
  });
  it('requires a date of birth when verification is enabled', async () => {
    const { service, tx } = setup(false, false, true);
    await expect(service.onboard('student', { ...input, dateOfBirth: undefined })).rejects.toThrow('required for age verification');
    expect(tx.user.update).not.toHaveBeenCalled();
  });
  it('allows omission when age verification is disabled', async () => {
    const { service, tx } = setup();
    await service.onboard('student', { ...input, dateOfBirth: undefined });
    expect(tx.user.update).toHaveBeenCalled();
  });
  it('validates daily goals at the API boundary', () => {
    expect(onboardingSchema.safeParse({ ...input, dailyGoalQuestions: 0 }).success).toBe(false);
    expect(onboardingSchema.safeParse({ ...input, dailyGoalQuestions: 101 }).success).toBe(false);
  });
});
