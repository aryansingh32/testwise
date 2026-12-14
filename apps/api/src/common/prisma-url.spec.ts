import { withTimeoutDefaults } from './prisma.service';

describe('withTimeoutDefaults', () => {
  it('adds bounded connect/pool timeouts when absent', () => {
    const u = new URL(withTimeoutDefaults('postgresql://u:p@localhost:5433/db')!);
    expect(u.searchParams.get('connect_timeout')).toBe('3');
    expect(u.searchParams.get('pool_timeout')).toBe('8');
  });
  it('never overrides values the operator set explicitly', () => {
    const u = new URL(withTimeoutDefaults('postgresql://u:p@h/db?connection_limit=20&pool_timeout=30&connect_timeout=10')!);
    expect(u.searchParams.get('pool_timeout')).toBe('30');
    expect(u.searchParams.get('connect_timeout')).toBe('10');
    expect(u.searchParams.get('connection_limit')).toBe('20');
  });
  it('uses a 10s connect_timeout for Neon hosts and preserves TLS parameters', () => {
    const u = new URL(withTimeoutDefaults('postgresql://u:p@ep-example-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require')!);
    expect(u.searchParams.get('connect_timeout')).toBe('10');
    expect(u.searchParams.get('pool_timeout')).toBe('8');
    expect(u.searchParams.get('sslmode')).toBe('require');
    expect(u.searchParams.get('channel_binding')).toBe('require');
  });
  it('passes through undefined and malformed URLs untouched', () => {
    expect(withTimeoutDefaults(undefined)).toBeUndefined();
    expect(withTimeoutDefaults('not a url')).toBe('not a url');
  });
});
