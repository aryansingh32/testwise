import { BadRequestException } from '@nestjs/common';
import { AuthService } from './auth.service';

describe('registration with a referral', () => {
  it('rejects an unknown invite before creating the account', async () => {
    const user = { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn() };
    const service = new AuthService(
      { user } as never,
      null as never,
      { get: async () => ({ emailPassword: true }) } as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
    );

    await expect(service.register({
      email: 'student@example.invalid',
      password: 'local-test-only',
      displayName: 'Test Student',
      referralCode: 'twmissing',
    })).rejects.toBeInstanceOf(BadRequestException);

    expect(user.findUnique).toHaveBeenLastCalledWith({ where: { referralCode: 'TWMISSING' } });
    expect(user.create).not.toHaveBeenCalled();
  });
});
