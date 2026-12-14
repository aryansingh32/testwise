import { EventEmitter } from 'events';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { PingController } from './ping.controller';
import { SecurityEnforcerMiddleware } from './admin/security-enforcer.middleware';
import { requestMonitor } from './admin/request-monitor';
import { TelemetryService } from './telemetry/telemetry.service';

describe('GET /ping lightweight keepalive endpoint', () => {
  it('returns 200 OK via HTTP without hitting throttler storage, database, or Redis', async () => {
    const storage = { increment: jest.fn() };
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 1 }], storage })],
      controllers: [PingController],
      providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
    }).compile();

    const app = moduleRef.createNestApplication();
    await app.init();
    const server = await app.listen(0, '127.0.0.1');
    const addr = server.address() as { port: number };

    try {
      const res1 = await fetch(`http://127.0.0.1:${addr.port}/ping`);
      const text1 = await res1.text();
      const res2 = await fetch(`http://127.0.0.1:${addr.port}/ping`);
      const text2 = await res2.text();

      expect(res1.status).toBe(200);
      expect(text1).toBe('OK');
      expect(res2.status).toBe(200);
      expect(text2).toBe('OK');
      expect(storage.increment).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  }, 15_000);

  it('bypasses SecurityEnforcerMiddleware, requestMonitor, and TelemetryService without DB or Redis calls', async () => {
    const prisma: any = {
      blockedIP: { findMany: jest.fn() },
      blockedDevice: { findMany: jest.fn() },
      wAFRule: { findMany: jest.fn() },
      rateLimitRule: { findMany: jest.fn() },
      maintenanceWindow: { findFirst: jest.fn() },
      visitorSession: { upsert: jest.fn() },
      petPreference: { findUnique: jest.fn() },
    };
    const redis: any = { incr: jest.fn() };

    const enforcer = new SecurityEnforcerMiddleware(prisma, redis);
    const resEnforcer: any = { cookie: jest.fn(), status: jest.fn(), json: jest.fn() };
    const nextEnforcer = jest.fn();
    await enforcer.use({ method: 'GET', originalUrl: '/ping?source=render', url: '/ping?source=render', headers: {} } as any, resEnforcer, nextEnforcer);
    expect(nextEnforcer).toHaveBeenCalledTimes(1);
    expect(resEnforcer.cookie).not.toHaveBeenCalled();
    expect(prisma.blockedIP.findMany).not.toHaveBeenCalled();
    expect(redis.incr).not.toHaveBeenCalled();

    const logRequest = jest.fn();
    const recordHttpActivity = jest.fn();
    const resMon = Object.assign(new EventEmitter(), { statusCode: 200 });
    const nextMon = jest.fn();
    requestMonitor({ logRequest } as any, { recordHttpActivity } as any)(
      { method: 'GET', url: '/ping', headers: {}, socket: {} } as any,
      resMon as any,
      nextMon,
    );
    expect(nextMon).toHaveBeenCalledTimes(1);
    resMon.emit('finish');
    expect(logRequest).not.toHaveBeenCalled();
    expect(recordHttpActivity).not.toHaveBeenCalled();

    const telemetry = new TelemetryService(prisma, redis);
    await telemetry.recordHttpActivity({
      userId: 'u1',
      visitorId: 'v1',
      ip: '127.0.0.1',
      route: '/ping',
      method: 'GET',
      statusCode: 401,
      durationMs: 1,
      userAgent: 'curl',
    });
    expect(prisma.petPreference.findUnique).not.toHaveBeenCalled();
    expect(prisma.visitorSession.upsert).not.toHaveBeenCalled();
    expect(redis.incr).not.toHaveBeenCalled();
  });
});
