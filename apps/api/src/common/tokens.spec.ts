import { TokensService } from './tokens.service';

describe('access-token identity validation', () => {
  const previous = process.env.JWT_USER_SECRET;
  beforeAll(() => { process.env.JWT_USER_SECRET = 'test-secret-with-at-least-thirty-two-characters'; });
  afterAll(() => { if (previous === undefined) delete process.env.JWT_USER_SECRET; else process.env.JWT_USER_SECRET = previous; });
  it.each([undefined, null, 123, {}, ''])('rejects invalid subject %j', async sub => {
    const jwt = { verifyAsync: jest.fn().mockResolvedValue({ sub, typ: 'user' }) };
    await expect(new TokensService(jwt as any, {} as any).verifyAccess('USER', 'signed-token')).rejects.toThrow('Invalid or expired token');
  });
  it('rejects an admin identity in a user token', async () => {
    const jwt = { verifyAsync: jest.fn().mockResolvedValue({ sub: 'admin', typ: 'admin' }) };
    await expect(new TokensService(jwt as any, {} as any).verifyAccess('USER', 'signed-token')).rejects.toThrow('Invalid or expired token');
  });
  it('accepts a valid signed identity and restricts verification to HS256', async () => {
    const jwt = { verifyAsync: jest.fn().mockResolvedValue({ sub: 'student', typ: 'user' }) };
    await expect(new TokensService(jwt as any, {} as any).verifyAccess('USER', 'signed-token')).resolves.toEqual({ sub: 'student', typ: 'user' });
    expect(jwt.verifyAsync).toHaveBeenCalledWith('signed-token', expect.objectContaining({ algorithms: ['HS256'] }));
  });
});
