import { EventEmitter } from 'events';
import { monitoringQuery, EnterpriseMonitoringController } from './enterprise.controller';
import { EnterpriseAnalyticsController } from './enterprise-analytics.controller';
import { AdminController } from './admin.controller';
import { MonitoringService } from './services';
import { requestMonitor } from './request-monitor';
import {
  isGenuineDeviceFingerprint,
  resolveEventActiveDeltas,
  TelemetryService,
} from '../telemetry/telemetry.service';

describe('enterprise monitoring security and correctness', () => {
  it('rejects unbounded windows and unknown query fields', () => {
    for (const windowMs of ['NaN', '-1', '0', '999999999999']) expect(monitoringQuery.safeParse({ windowMs }).success).toBe(false);
    expect(monitoringQuery.safeParse({ password: 'secret' }).success).toBe(false);
    expect(monitoringQuery.parse({}).windowMs).toBe(3600000);
  });
  it('uses identical endpoint filters for error numerator and denominator', async () => {
    const prisma = { requestLog: { count: jest.fn().mockResolvedValue(2), findMany: jest.fn().mockResolvedValue([{ responseStatus: 500, path: '/orders', method: 'GET' }]) } };
    const service = new MonitoringService(prisma as any, {} as any);
    expect((await service.getErrorRate(new Date(0), new Date(), { path: '/orders' })).errorRate).toBe(0.5);
    expect(prisma.requestLog.count.mock.calls[0][0].where.path).toEqual({ contains: '/orders' });
  });
  it('does not mask a failed telemetry database as zero errors', async () => {
    const prisma = { requestLog: { count: jest.fn().mockRejectedValue(new Error('offline')), findMany: jest.fn().mockResolvedValue([]) } };
    await expect(new MonitoringService(prisma as any, {} as any).getErrorRate(new Date(), new Date())).rejects.toThrow('offline');
  });
  it('never persists request payloads or query secrets', async () => {
    const create = jest.fn().mockImplementation(async ({ data }) => ({ ...data, id: 'row', createdAt: new Date() }));
    await new MonitoringService({ requestLog: { create } } as any, {} as any).logRequest({ requestId: 'id', method: 'POST', path: '/login', responseStatus: 401, responseTimeMs: 1.2, userId: null, adminId: 'admin', ip: '127.0.0.1', userAgent: 'secret', queryParams: { token: 'secret' }, bodyParams: { password: 'secret' }, responseBody: { token: 'secret' } });
    const data = create.mock.calls[0][0].data;
    expect(JSON.stringify(data)).not.toContain('secret');
    expect(data.createdBy).toBe('admin');
    expect(data.responseTimeMs).toBe(1);
  });
  it('records route templates after response completion', async () => {
    const logRequest = jest.fn().mockResolvedValue({});
    const response = Object.assign(new EventEmitter(), { statusCode: 200 });
    const req = { method: 'GET', route: { path: '/users/:id' }, url: '/users/private?token=secret', socket: {}, user: { id: 'u' } };
    const next = jest.fn();
    requestMonitor({ logRequest } as any)(req as any, response as any, next);
    expect(next).toHaveBeenCalled();
    response.emit('finish');
    expect(logRequest.mock.calls[0][0].path).toBe('/users/:id');
    expect(JSON.stringify(logRequest.mock.calls[0])).not.toContain('secret');
  });
});

describe('telemetry timing, element stats, opt-out, and device fingerprint filtering', () => {
  it('clamps activeMs to [0, 300_000] and avoids double-counting overlapping durationMs heartbeats', () => {
    const res = resolveEventActiveDeltas(
      [
        { eventType: 'session_heartbeat', route: '/home', durationMs: 30_000, timestamp: '2026-12-08T10:00:30.000Z' },
        // Duplicate/retried heartbeat timestamp with same duration should add 0
        { eventType: 'session_heartbeat', route: '/home', durationMs: 30_000, timestamp: '2026-12-08T10:00:30.000Z' },
        // Next heartbeat at 45s cumulative duration should only add the 15s increment
        { eventType: 'session_heartbeat', route: '/home', durationMs: 45_000, timestamp: '2026-12-08T10:00:45.000Z' },
        // Huge sleep jump in durationMs should clamp single delta to 300_000
        { eventType: 'session_end', route: '/home', durationMs: 1_200_000 },
      ],
      0,
    );
    expect(res.deltas).toEqual([30_000, 0, 15_000, 300_000]);
    expect(res.totalActiveMs).toBe(345_000);
    expect(res.maxDurationMs).toBe(1_200_000);

    const direct = resolveEventActiveDeltas([
      { eventType: 'page_dwell', route: '/store', activeMs: 450_000 as any },
      { eventType: 'route_change', route: '/tests', activeMs: -10 as any },
      { eventType: 'click', route: '/tests', activeMs: 9000 },
    ]);
    expect(direct.deltas).toEqual([300_000, 0, 0]);
    expect(direct.totalActiveMs).toBe(300_000);
  });

  it('skips telemetry ingestion when PetPreference.telemetryConsent is explicitly false', async () => {
    const prisma: any = {
      petPreference: { findUnique: jest.fn().mockResolvedValue({ telemetryConsent: false }) },
      visitorSession: { findUnique: jest.fn(), upsert: jest.fn() },
      userTelemetryEvent: { createMany: jest.fn() },
    };
    const svc = new TelemetryService(prisma, { incr: jest.fn() } as any);
    const out = await svc.ingestBatch({
      userId: 'u-optout',
      visitorId: 'v_optout123',
      ip: '127.0.0.1',
      userAgent: 'TestAgent',
      events: [{ eventType: 'page_dwell', route: '/home', activeMs: 10_000 }],
    });
    expect(out.accepted).toBe(0);
    expect(out.skipped).toBe('telemetry_opt_out');
    expect(prisma.visitorSession.upsert).not.toHaveBeenCalled();
    expect(prisma.userTelemetryEvent.createMany).not.toHaveBeenCalled();
  });

  it('records source=app, increments activeDurationMs & User.totalActiveMs, upserts route/element stats, and sets endedAt on session_end', async () => {
    const prisma: any = {
      petPreference: { findUnique: jest.fn().mockResolvedValue(null) },
      visitorSession: { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn().mockResolvedValue({}) },
      userTelemetryEvent: { updateMany: jest.fn().mockResolvedValue({ count: 0 }), createMany: jest.fn().mockResolvedValue({ count: 3 }) },
      user: { update: jest.fn().mockResolvedValue({}) },
      userRouteStat: { findUnique: jest.fn().mockResolvedValue({ maxScrollDepth: 75 }), upsert: jest.fn().mockResolvedValue({}) },
      userElementStat: { upsert: jest.fn().mockResolvedValue({}) },
      petState: {
        findUnique: jest.fn().mockResolvedValue({ topicInterests: { algebra: 1 }, abandonedFlows: {} }),
        upsert: jest.fn().mockResolvedValue({}),
      },
      fraudAlert: { findFirst: jest.fn(), create: jest.fn() },
    };
    const svc = new TelemetryService(prisma, { incr: jest.fn().mockResolvedValue(1) } as any);
    const out = await svc.ingestBatch({
      userId: 'u1',
      visitorId: 'v_abcdef12345',
      ip: '10.0.0.5',
      userAgent: 'MobileApp',
      events: [
        { eventType: 'page_view', route: '/store?tab=courses', scrollDepth: 50, meta: { topic: 'algebra' } },
        { eventType: 'click', route: '/store?tab=courses', elementId: '  buy-series-btn  ', elementTag: 'button', elementText: 'Buy Now' },
        { eventType: 'page_dwell', route: '/store?tab=courses', activeMs: 12_500, scrollDepth: 90 },
        { eventType: 'funnel_step', route: '/store', funnelName: 'series_checkout', funnelStep: 'checkout_cancel' },
        { eventType: 'session_end', route: '/store', activeMs: 2_500 },
      ],
    });
    expect(out.accepted).toBe(5);
    expect(prisma.visitorSession.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ source: 'app', activeDurationMs: 15_000, endedAt: expect.any(Date) }),
        update: expect.objectContaining({ source: 'app', activeDurationMs: { increment: 15_000 }, endedAt: expect.any(Date) }),
      }),
    );
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'u1' },
        data: { totalActiveMs: { increment: BigInt(15_000) } },
      }),
    );
    expect(prisma.user.update.mock.calls[0][0].data.lastActiveOn).toBeUndefined();
    expect(prisma.userRouteStat.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_route: { userId: 'u1', route: '/store' } },
        update: expect.objectContaining({
          visitCount: { increment: 1 },
          totalActiveMs: { increment: BigInt(15_000) },
          clickCount: { increment: 1 },
          maxScrollDepth: 90,
        }),
      }),
    );
    expect(prisma.userElementStat.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_route_elementId: { userId: 'u1', route: '/store', elementId: 'buy-series-btn' } },
        create: expect.objectContaining({ elementTag: 'button', label: 'Buy Now', clickCount: 1 }),
      }),
    );

    await new Promise((r) => setTimeout(r, 10));
    expect(prisma.petState.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u1' },
        update: expect.objectContaining({
          topicInterests: { algebra: 2 },
          abandonedFlows: expect.objectContaining({ series_checkout: expect.objectContaining({ count: 1, lastRoute: '/store' }) }),
        }),
      }),
    );
  });

  it('marks recordHttpActivity synthetic sessions with source=http', async () => {
    const prisma: any = {
      petPreference: { findUnique: jest.fn().mockResolvedValue(null) },
      visitorSession: { upsert: jest.fn().mockResolvedValue({}) },
    };
    const svc = new TelemetryService(prisma, { incr: jest.fn().mockResolvedValue(1) } as any);
    await svc.recordHttpActivity({
      userId: 'u1',
      visitorId: 'v_12345678',
      ip: '1.2.3.4',
      route: '/v1/tests',
      method: 'GET',
      statusCode: 200,
      durationMs: 12,
      userAgent: 'okhttp',
    });
    expect(prisma.visitorSession.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ source: 'http' }),
        update: expect.objectContaining({ source: 'http' }),
      }),
    );
  });

  it('ignores placeholder fingerprints in checkDeviceSharing and only alerts for genuine >=16-char shared fingerprints', async () => {
    expect(isGenuineDeviceFingerprint('native:ios')).toBe(false);
    expect(isGenuineDeviceFingerprint('native:android')).toBe(false);
    expect(isGenuineDeviceFingerprint('native:custom_long_device_id')).toBe(false);
    expect(isGenuineDeviceFingerprint('web:unknown:en:1')).toBe(false);
    expect(isGenuineDeviceFingerprint('web:generic_device_fp')).toBe(false);
    expect(isGenuineDeviceFingerprint('short_fp_123')).toBe(false);
    expect(isGenuineDeviceFingerprint('install_uuid_9f8e7d6c5b4a')).toBe(true);

    const findMany = jest.fn().mockResolvedValue([{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u3' }]);
    const createAlert = jest.fn().mockResolvedValue({ id: 'fa_real' });
    const prisma: any = {
      visitorSession: { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn().mockResolvedValue({}), findMany },
      userTelemetryEvent: { updateMany: jest.fn().mockResolvedValue({}), createMany: jest.fn().mockResolvedValue({}) },
      fraudAlert: { findFirst: jest.fn().mockResolvedValue(null), create: createAlert },
    };
    const svc = new TelemetryService(prisma, { incr: jest.fn().mockResolvedValue(1) } as any);

    await svc.ingestBatch({
      userId: 'u1',
      visitorId: 'v_12345678',
      ip: '1.1.1.1',
      userAgent: 'Test',
      events: [{ eventType: 'page_view', route: '/home', deviceFingerprint: 'native:ios' }],
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(findMany).not.toHaveBeenCalled();
    expect(createAlert).not.toHaveBeenCalled();

    await svc.ingestBatch({
      userId: 'u1',
      visitorId: 'v_12345678',
      ip: '1.1.1.1',
      userAgent: 'Test',
      events: [{ eventType: 'page_view', route: '/home', deviceFingerprint: 'install_uuid_9f8e7d6c5b4a' }],
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(findMany).toHaveBeenCalled();
    expect(createAlert).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ type: 'multi_account_device', userId: 'u1' }) }),
    );
  });
});

describe('enterprise analytics funnels, feature trends, pages/elements, and session filtering', () => {
  it('computes genuine sequential funnel steps (t_i <= t_{i+1}) and true medianTimeToConvert (null when < 2 convert)', async () => {
    const t0 = new Date('2026-12-01T10:00:00Z');
    const mins = (m: number) => new Date(t0.getTime() + m * 60_000);

    const prismaBase = {
      user: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([
            { id: 'u1', createdAt: mins(0) },
            { id: 'u2', createdAt: mins(10) },
            { id: 'u3', createdAt: mins(50) }, // registers AFTER purchasing -> should NOT convert
          ])
          .mockResolvedValueOnce([
            { id: 'u1', onboardedAt: mins(5) },
            { id: 'u2', onboardedAt: mins(15) },
            { id: 'u3', onboardedAt: mins(60) },
          ]),
      },
      attempt: {
        findMany: jest.fn().mockResolvedValue([
          { userId: 'u1', startedAt: mins(10) },
          { userId: 'u2', startedAt: mins(25) },
          { userId: 'u3', startedAt: mins(65) },
        ]),
      },
      order: {
        findMany: jest.fn().mockResolvedValue([
          { userId: 'u1', paidAt: mins(20), createdAt: mins(20) }, // 20 min total
          { userId: 'u2', paidAt: mins(50), createdAt: mins(50) }, // 40 min total
          { userId: 'u3', paidAt: mins(5), createdAt: mins(5) }, // out of order before signup/attempt!
        ]),
      },
    };

    const svc = new MonitoringService(prismaBase as any, {} as any);
    const funnel = await svc.computeSequentialFunnel(
      [
        { key: 'signup' },
        { key: 'onboarding' },
        { key: 'practice' },
        { key: 'purchase' },
      ],
      new Date('2026-11-20T00:00:00Z'),
    );

    expect(funnel.steps.map((s) => s.count)).toEqual([3, 3, 3, 2]);
    expect(funnel.overallConversion).toBe(66.7);
    expect(funnel.medianTimeToConvert).toBe(30); // median of [20, 40] = 30

    // Fewer than 2 converters -> null (never hardcoded 14!)
    const singlePrisma = {
      user: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([{ id: 'u1', createdAt: mins(0) }])
          .mockResolvedValueOnce([{ id: 'u1', onboardedAt: mins(5) }]),
      },
      order: {
        findMany: jest.fn().mockResolvedValue([{ userId: 'u1', paidAt: mins(14), createdAt: mins(14) }]),
      },
    };
    const singleSvc = new MonitoringService(singlePrisma as any, {} as any);
    const singleFunnel = await singleSvc.computeSequentialFunnel(
      [{ key: 'signup' }, { key: 'onboarding' }, { key: 'purchase' }],
      new Date('2026-11-20T00:00:00Z'),
    );
    expect(singleFunnel.steps.map((s) => s.count)).toEqual([1, 1, 1]);
    expect(singleFunnel.medianTimeToConvert).toBeNull();
  });

  it('supports route:/, event:/, element:/, store, series_view, duel, coin_duel, contest, referral, topup funnel steps', async () => {
    const base = new Date('2026-12-01T10:00:00Z');
    const at = (m: number) => new Date(base.getTime() + m * 60_000);
    const prisma: any = {
      userTelemetryEvent: {
        findMany: jest.fn().mockImplementation(async ({ where }) => {
          if (where?.eventType === 'click' && where?.elementId === 'buy-btn') {
            return [{ userId: 'u1', createdAt: at(5) }, { userId: 'u2', createdAt: at(5) }];
          }
          if (where?.eventType === 'funnel_step') {
            return [{ userId: 'u1', createdAt: at(11), meta: { funnelStep: 'checkout_start' } }];
          }
          if (where?.route?.startsWith === '/series/') {
            return [];
          }
          return [{ userId: 'u1', createdAt: at(1) }, { userId: 'u2', createdAt: at(1) }];
        }),
      },
      seriesView: { findMany: jest.fn().mockResolvedValue([{ userId: 'u1', viewedAt: at(3) }]) },
      order: { findMany: jest.fn().mockResolvedValue([{ userId: 'u1', paidAt: at(21), createdAt: at(21) }]) },
    };
    const svc = new MonitoringService(prisma, {} as any);
    const res = await svc.computeSequentialFunnel(
      [{ key: 'route:/store' }, { key: 'series_view' }, { key: 'element:buy-btn' }, { key: 'event:funnel_step:checkout_start' }, { key: 'topup' }],
      new Date('2026-11-25T00:00:00Z'),
    );
    expect(res.steps.map((s) => s.count)).toEqual([2, 1, 1, 1, 1]);
    expect(res.medianTimeToConvert).toBeNull();
  });

  it('computes previous-period comparisons for feature adoption trends', async () => {
    const prisma: any = {
      attempt: {
        groupBy: jest
          .fn()
          .mockResolvedValueOnce([{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u3' }]) // curr: 3
          .mockResolvedValueOnce([{ userId: 'u1' }]), // prev: 1 -> up
      },
      walletTxn: {
        groupBy: jest
          .fn()
          .mockResolvedValueOnce([{ userId: 'u1' }]) // curr duels
          .mockResolvedValueOnce([{ userId: 'u1' }, { userId: 'u2' }]) // curr wallet: 2
          .mockResolvedValueOnce([{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u3' }, { userId: 'u4' }]) // prev duels
          .mockResolvedValueOnce([{ userId: 'u1' }, { userId: 'u2' }]), // prev wallet: 2 -> stable
      },
      duel: { findMany: jest.fn().mockResolvedValue([]) },
      registration: {
        groupBy: jest
          .fn()
          .mockResolvedValueOnce([{ userId: 'u1' }]) // curr: 1
          .mockResolvedValueOnce([{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u3' }]), // prev: 3 -> down
      },
      order: { groupBy: jest.fn().mockResolvedValue([]) },
      petEvent: { groupBy: jest.fn().mockResolvedValue([]) },
      user: { count: jest.fn().mockResolvedValue(10) },
    };
    const svc = new MonitoringService(prisma, {} as any);
    const out = await svc.getFeatureAdoptionWithTrends(new Date('2026-12-01T00:00:00Z'), new Date('2026-12-08T00:00:00Z'));
    const byName = new Map(out.map((f) => [f.feature, f]));
    expect(byName.get('Practice')).toMatchObject({ users: 3, previousUsers: 1, trend: 'up' });
    expect(byName.get('Tournaments')).toMatchObject({ users: 1, previousUsers: 3, trend: 'down' });
    expect(byName.get('Wallet')).toMatchObject({ users: 2, previousUsers: 2, trend: 'stable' });
  });

  it('filters sessions by source=app in overview & sessions, aggregates pages/elements, and enriches heatmap & user views', async () => {
    const now = new Date();
    const prisma: any = {
      visitorSession: {
        count: jest.fn().mockResolvedValue(4),
        findMany: jest.fn().mockResolvedValue([
          { id: 's1', sessionId: 'ts_1', source: 'app', visitorId: 'v1', userId: 'u1', ip: '1.1.1.1', activeDurationMs: 25_000, durationMs: 30_000, lastSeenAt: now, startedAt: now },
        ]),
        aggregate: jest.fn().mockResolvedValue({ _sum: { activeDurationMs: 25_000 }, _avg: { activeDurationMs: 25_000 } }),
      },
      userTelemetryEvent: {
        count: jest.fn().mockResolvedValue(12),
        groupBy: jest.fn().mockResolvedValue([{ route: '/home', _count: 10 }]),
        findMany: jest.fn().mockResolvedValue([
          { x: 102, y: 204, elementId: 'cta-start', elementTag: 'button', elementText: 'Start', scrollDepth: 80, visitorId: 'v1', userId: 'u1' },
        ]),
      },
      requestLog: { count: jest.fn().mockResolvedValue(3), groupBy: jest.fn().mockResolvedValue([]), findMany: jest.fn().mockResolvedValue([]) },
      userRouteStat: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { totalActiveMs: BigInt(40_000), visitCount: 4 } }),
        groupBy: jest.fn().mockResolvedValue([
          { route: '/home', _count: { userId: 2 }, _sum: { visitCount: 4, totalActiveMs: BigInt(40_000), clickCount: 5 }, _max: { maxScrollDepth: 92.5 } },
        ]),
        findMany: jest.fn().mockResolvedValue([
          { route: '/home', visitCount: 4, totalActiveMs: BigInt(40_000), maxScrollDepth: 92.5, clickCount: 5, lastVisitedAt: now },
        ]),
      },
      userElementStat: {
        groupBy: jest.fn().mockResolvedValue([
          { route: '/home', elementId: 'cta-start', _count: { userId: 2 }, _sum: { clickCount: 7 }, _max: { elementTag: 'button', label: 'Start', lastClickedAt: now } },
        ]),
        findMany: jest.fn().mockResolvedValue([
          { route: '/home', elementId: 'cta-start', elementTag: 'button', label: 'Start', clickCount: 7, lastClickedAt: now },
        ]),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'u1',
          displayName: 'Student',
          email: 's@test.in',
          status: 'ACTIVE',
          xp: 100,
          streakDays: 3,
          totalActiveMs: BigInt(40_000),
          createdAt: now,
          lastActiveOn: now,
          wallet: { purchased: 10, earned: 20, held: 0 },
          psychologyProfile: { persona: 'achiever', segment: 'high_intent' },
          exams: [],
          registrations: [],
        }),
      },
      order: { aggregate: jest.fn().mockResolvedValue({ _sum: { amountPaise: 0 }, _count: 0 }), findMany: jest.fn().mockResolvedValue([]) },
      walletTxn: { findMany: jest.fn().mockResolvedValue([]) },
      redemption: { findMany: jest.fn().mockResolvedValue([]) },
      fraudAlert: { findMany: jest.fn().mockResolvedValue([]) },
      petDelivery: { findMany: jest.fn().mockResolvedValue([{ id: 'd1', sourceId: 'welcome' }]) },
      petAttribution: { findMany: jest.fn().mockResolvedValue([{ id: 'a1', grossPaise: 19900, coinAmount: 0 }]) },
      auditEvent: { findMany: jest.fn().mockResolvedValue([]) },
      attempt: { findMany: jest.fn().mockResolvedValue([]) },
      enrollment: { findMany: jest.fn().mockResolvedValue([]) },
      supportTicket: { findMany: jest.fn().mockResolvedValue([]) },
      wallet: { findUnique: jest.fn().mockResolvedValue({ purchased: 10, earned: 20, held: 0 }) },
      userPsychologyProfile: { findUnique: jest.fn().mockResolvedValue({ persona: 'achiever' }) },
      petPreference: { findUnique: jest.fn().mockResolvedValue({ telemetryConsent: true }) },
      petState: { findUnique: jest.fn().mockResolvedValue({ sessionsCount: 3 }) },
    };

    const monitoring = new MonitoringService(prisma, {} as any);
    const ctrl = new EnterpriseAnalyticsController(prisma, monitoring);

    const ov = await ctrl.overview('30');
    expect(prisma.visitorSession.count).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ source: 'app' }) }));
    expect(ov.totalActiveMs).toBe(40_000);
    expect(ov.avgDwellMs).toBe(10_000);
    expect(ov.topClickedElements[0]).toMatchObject({ elementId: 'cta-start', clickCount: 7 });

    await ctrl.listSessions(undefined, undefined, 'true');
    expect(prisma.visitorSession.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: {} }));

    const pages = await ctrl.pages('30');
    expect(pages[0]).toMatchObject({ route: '/home', visitors: 2, visits: 4, totalActiveMs: 40_000, avgDwellMs: 10_000, maxScrollDepth: 92.5 });
    expect(pages[0].topElements).toHaveLength(1);

    const elements = await ctrl.elements('30', '/home?foo=1');
    expect(elements[0]).toMatchObject({ route: '/home', elementId: 'cta-start', uniqueUsers: 2, clickCount: 7 });

    const heatmap = await ctrl.heatmap('view', '/home?tab=1', 'mobile');
    expect(heatmap.route).toBe('/home');
    expect(heatmap.breakpoint).toBe('mobile');
    expect(heatmap.elements[0]).toMatchObject({ elementId: 'cta-start', clicks: 1 });
    expect(prisma.userTelemetryEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [{ route: '/home' }, { route: { startsWith: '/home?' } }],
          viewportW: { gt: 0, lt: 768 },
        }),
      }),
    );

    const userOv = await ctrl.userOverview('u1');
    expect(userOv.telemetryStats.totalActiveMs).toBe(40_000);
    expect(userOv.pageDwellStats[0].totalActiveMs).toBe(40_000);
    expect(userOv.topClickedElements[0].elementId).toBe('cta-start');
    expect(userOv.petDeliveries).toHaveLength(1);
    expect(userOv.petAttributions).toHaveLength(1);
    expect(() => JSON.stringify(userOv)).not.toThrow();

    const adminCtrl = new AdminController(prisma, {} as any, {} as any, {} as any, {} as any);
    const adminUser = await adminCtrl.getUser('u1');
    expect(adminUser.totalActiveMs).toBe(40_000);
    expect(adminUser.pageDwellStats[0].totalActiveMs).toBe(40_000);
    expect(adminUser.petSummary.deliveriesCount).toBe(1);
    expect(() => JSON.stringify(adminUser)).not.toThrow();
  });
});
