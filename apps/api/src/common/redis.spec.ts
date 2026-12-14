import { buildRedisOptions, RedisService } from './redis.service';

describe('buildRedisOptions & RedisService TLS support', () => {
  const prevRedisUrl = process.env.REDIS_URL;

  afterEach(() => {
    if (prevRedisUrl === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = prevRedisUrl;
  });

  it('uses extended TLS handshake/command timeouts and keepAlive for rediss:// URLs', () => {
    const tlsOpts = buildRedisOptions('rediss://default:token@example.upstash.io:6379');
    expect(tlsOpts.connectTimeout).toBe(5000);
    expect(tlsOpts.commandTimeout).toBe(3000);
    expect(tlsOpts.keepAlive).toBe(10_000);
    expect(tlsOpts.lazyConnect).toBe(true);
    expect(tlsOpts.enableReadyCheck).toBe(false);

    const plainOpts = buildRedisOptions('redis://localhost:6379');
    expect(plainOpts.connectTimeout).toBe(2000);
    expect(plainOpts.commandTimeout).toBe(2000);
    expect(plainOpts.keepAlive).toBe(10_000);
  });

  it('configures lazy TLS pub/sub clients and error-handled Socket.IO duplicates for rediss://', async () => {
    process.env.REDIS_URL = 'rediss://default:token@example.upstash.io:6379';
    const service = new RedisService();
    const pair = service.duplicatePair();
    try {
      expect(service.enabled).toBe(true);
      expect(service.client?.options.tls).toBeDefined();
      expect(service.client?.options.commandTimeout).toBe(3000);
      expect(pair).not.toBeNull();
      const [pub, sub] = pair!;
      expect(pub.options.tls).toBeDefined();
      expect(sub.options.tls).toBeDefined();
      expect(sub.options.commandTimeout).toBeUndefined();
      expect(sub.options.maxRetriesPerRequest).toBeNull();
      expect(pub.listenerCount('error')).toBeGreaterThanOrEqual(1);
      expect(sub.listenerCount('error')).toBeGreaterThanOrEqual(1);
      pub.disconnect(false);
      sub.disconnect(false);
    } finally {
      service.client?.disconnect(false);
      await service.onModuleDestroy().catch(() => undefined);
    }
  });
});
