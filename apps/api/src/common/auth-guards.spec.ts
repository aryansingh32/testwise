import { UserAuthGuard, AdminAuthGuard } from './auth.guards';
import { Reflector } from '@nestjs/core';

function context() {
  return { switchToHttp: () => ({ getRequest: () => ({ headers: { authorization: 'Bearer test' } }) }), getHandler: () => function handler() {}, getClass: () => class Controller {} } as any;
}

describe('authentication guard account state', () => {
  const tokens = { verifyAccess: jest.fn().mockResolvedValue({ sub: 'user-1' }) };
  it('rejects a soft-deleted account even when status remains ACTIVE', async () => {
    const prisma = { user: { findUnique: jest.fn().mockResolvedValue({ id: 'user-1', status: 'ACTIVE', deletedAt: new Date() }) } };
    await expect(new UserAuthGuard(tokens as any, prisma as any).canActivate(context())).rejects.toThrow('Account suspended');
  });
  it('rejects disabled administrators', async () => {
    const prisma = { adminUser: { findUnique: jest.fn().mockResolvedValue({ active: false }) } };
    await expect(new AdminAuthGuard(tokens as any, prisma as any, new Reflector()).canActivate(context())).rejects.toThrow('Admin account disabled');
  });
});
