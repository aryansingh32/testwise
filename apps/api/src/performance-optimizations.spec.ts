import { EventEmitter } from 'events';
import { TtlCache } from './common/ttl-cache';
import { MonitoringService } from './admin/services/monitoring.service';
import { requestMonitor } from './admin/request-monitor';
import { SecurityEnforcerMiddleware } from './admin/security-enforcer.middleware';
import { TelemetryService } from './telemetry/telemetry.service';
import { PaidDuelsService } from './duels/paid-duels.service';
import { DuelsService } from './duels/duels.service';
import { DuelsGateway } from './duels/duels.gateway';
import { PushWorker } from './notifications/push.worker';
import { NotificationScheduler } from './notifications/scheduler.service';
import { TournamentsService } from './tournaments/tournaments.service';
import { StructuredLogger } from './common/structured-logger';
import { runtimeMetrics } from './common/runtime-metrics';

describe('production resource optimizations', () => {
  it('TtlCache evicts oldest 25% on overflow instead of wiping the entire cache', async () => {
    const cache = new TtlCache(60_000, 4);
    cache.set('k1', 1);
    cache.set('k2', 2);
    cache.set('k3', 3);
    cache.set('k4', 4);
    // Overflow triggers eviction of 1 oldest entry ('k1'), preserving k2/k3/k4
    cache.set('k5', 5);
    const loader = jest.fn().mockResolvedValue(99);
    expect(await cache.get('k2', loader)).toBe(2);
    expect(await cache.get('k5', loader)).toBe(5);
    expect(loader).not.toHaveBeenCalled();
    expect(await cache.get('k1', loader)).toBe(99);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('MonitoringService batches RequestLog writes and caps buffer under DB saturation', async () => {
    const createMany = jest.fn().mockResolvedValue({ count: 3 });
    const deleteMany = jest.fn().mockResolvedValue({ count: 7 });
    const svc = new MonitoringService({ requestLog: { createMany, deleteMany } } as any, {} as any);

    for (let i = 0; i < 3; i++) {
      await svc.queueRequestLog({
        requestId: `req-${i}`,
        method: 'GET',
        path: '/v1/home',
        responseStatus: 200,
        responseTimeMs: 4.2,
        userId: 'u1',
        adminId: null,
        ip: '127.0.0.1',
        userAgent: null,
        queryParams: null,
        bodyParams: null,
        responseBody: null,
      });
    }
    expect(createMany).not.toHaveBeenCalled();
    const flushed = await svc.flushRequestLogs();
    expect(flushed).toBe(3);
    expect(createMany).toHaveBeenCalledWith(expect.objectContaining({ skipDuplicates: true }));
    expect(await svc.pruneOldRequestLogs(14)).toBe(7);
    await svc.onModuleDestroy();
  });

  it('requestMonitor skips /health and /ping without queuing DB writes', () => {
    const queueRequestLog = jest.fn();
    const recordHttpActivity = jest.fn();
    const mw = requestMonitor({ queueRequestLog } as any, { recordHttpActivity } as any);

    for (const url of ['/ping', '/health']) {
      const res = Object.assign(new EventEmitter(), { statusCode: 200 });
      const next = jest.fn();
      mw({ method: 'GET', url, headers: {}, socket: {} } as any, res as any, next);
      expect(next).toHaveBeenCalled();
      res.emit('finish');
    }
    expect(queueRequestLog).not.toHaveBeenCalled();
    expect(recordHttpActivity).not.toHaveBeenCalled();
  });

  it('SecurityEnforcerMiddleware caches rules for 30s and publishes invalidation over Redis', async () => {
    const prisma: any = {
      blockedIP: { findMany: jest.fn().mockResolvedValue([]) },
      blockedDevice: { findMany: jest.fn().mockResolvedValue([]) },
      wAFRule: { findMany: jest.fn().mockResolvedValue([]) },
      rateLimitRule: { findMany: jest.fn().mockResolvedValue([]) },
      maintenanceWindow: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const handlers: Array<(p: unknown) => void> = [];
    const redis: any = {
      enabled: true,
      subscribe: jest.fn(async (_ch: string, cb: (p: unknown) => void) => { handlers.push(cb); }),
      publish: jest.fn().mockResolvedValue(undefined),
    };
    const mw = new SecurityEnforcerMiddleware(prisma, redis);
    await mw.onModuleInit();

    const mkRes = () => ({ cookie: jest.fn(), setHeader: jest.fn(), status: jest.fn().mockReturnThis(), json: jest.fn() });
    await mw.use({ method: 'GET', originalUrl: '/v1/home', headers: {}, socket: {} } as any, mkRes() as any, jest.fn());
    await mw.use({ method: 'GET', originalUrl: '/v1/catalog/exams', headers: {}, socket: {} } as any, mkRes() as any, jest.fn());
    expect(prisma.blockedIP.findMany).toHaveBeenCalledTimes(1);

    mw.invalidateCache();
    expect(redis.publish).toHaveBeenCalledWith('security:rules_changed', expect.any(Object));
    expect(handlers).toHaveLength(1);
    handlers[0]({});
    await mw.use({ method: 'GET', originalUrl: '/v1/home', headers: {}, socket: {} } as any, mkRes() as any, jest.fn());
    expect(prisma.blockedIP.findMany).toHaveBeenCalledTimes(2);
  });

  it('TelemetryService caches consent and deduplicates burst HTTP visitorSession upserts', async () => {
    const prisma: any = {
      petPreference: { findUnique: jest.fn().mockResolvedValue({ telemetryConsent: true }) },
      visitorSession: { upsert: jest.fn().mockResolvedValue({}) },
    };
    const svc = new TelemetryService(prisma, { incr: jest.fn() } as any);

    await svc.recordHttpActivity({ userId: 'u1', visitorId: 'v_12345678', ip: '127.0.0.1', route: '/v1/home', method: 'GET', statusCode: 200, durationMs: 5, userAgent: null });
    await svc.recordHttpActivity({ userId: 'u1', visitorId: 'v_12345678', ip: '127.0.0.1', route: '/v1/home', method: 'GET', statusCode: 200, durationMs: 4, userAgent: null });

    expect(prisma.petPreference.findUnique).toHaveBeenCalledTimes(1);
    expect(prisma.visitorSession.upsert).toHaveBeenCalledTimes(1);

    svc.invalidateConsent('u1');
    await svc.recordHttpActivity({ userId: 'u1', visitorId: 'v_12345678', ip: '127.0.0.1', route: '/v1/store', method: 'GET', statusCode: 200, durationMs: 4, userAgent: null });
    expect(prisma.petPreference.findUnique).toHaveBeenCalledTimes(2);
    // Deduplicated by sessionId across routes (PERF-001) so parallel requests do not contend on one VisitorSession row.
    expect(prisma.visitorSession.upsert).toHaveBeenCalledTimes(1);
    await svc.recordHttpActivity({ userId: 'u1', visitorId: 'v_99999999', ip: '127.0.0.1', route: '/v1/store', method: 'GET', statusCode: 200, durationMs: 4, userAgent: null });
    expect(prisma.visitorSession.upsert).toHaveBeenCalledTimes(2);
  });

  it('PaidDuelsService.sweep uses a single indexed in-play query without scanning historical duels', async () => {
    const duelFindMany = jest.fn();
    const roomFindMany = jest.fn().mockResolvedValueOnce([]);
    const prisma: any = {
      duelRoom: { findMany: roomFindMany },
      duel: { findMany: duelFindMany },
    };
    const svc = new PaidDuelsService(prisma, {} as any, {} as any, {} as any, {} as any, {} as any);
    const res = await svc.sweep();
    expect(res).toMatchObject({ reopened: 0, noShow: 0, active: false });
    expect(duelFindMany).not.toHaveBeenCalled();
    expect(roomFindMany).toHaveBeenCalledTimes(1);
  });

  it('DuelsService.history batches opponent displayName lookups into a single query with minor masking', async () => {
    const userFindMany = jest.fn().mockResolvedValue([
      { id: 'opp1', displayName: 'Aarav Sharma', avatarUrl: 'a.png', dateOfBirth: new Date('2012-01-01'), audience: 'SCHOOL' },
      { id: 'opp2', displayName: 'Rohan Verma', avatarUrl: null, dateOfBirth: new Date('1999-05-05'), audience: 'EXAM' },
    ]);
    const prisma: any = {
      duel: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'd1', playerAId: 'me', playerBId: 'opp1', scoreA: 10, scoreB: 8, winner: 'A', status: 'FINISHED', ratingABefore: 1200, ratingAAfter: 1216, finishedAt: new Date(), examId: null, subjectId: null, chapterId: null, topicId: null, format: 'QUICK_BATTLE', mode: 'RANKED', isGhost: false, ranked: true, botPersona: null, exam: null, subject: null, topic: null },
          { id: 'd2', playerAId: 'opp2', playerBId: 'me', scoreA: 5, scoreB: 12, winner: 'B', status: 'FINISHED', ratingBBefore: 1216, ratingBAfter: 1230, finishedAt: new Date(), examId: null, subjectId: null, chapterId: null, topicId: null, format: 'QUICK_BATTLE', mode: 'RANKED', isGhost: false, ranked: true, botPersona: null, exam: null, subject: null, topic: null },
        ]),
      },
      user: { findMany: userFindMany, findUniqueOrThrow: jest.fn() },
    };
    const config: any = {
      get: jest.fn(async (k: string) => (k === 'results.policy' ? { hideMinorNames: true } : { adultAge: 18 })),
    };
    const svc = new DuelsService(prisma, config, {} as any, {} as any, {} as any, {} as any, {} as any);
    const rows = await svc.history('me');
    expect(userFindMany).toHaveBeenCalledTimes(1);
    expect(prisma.user.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(rows[0].opponentName).toBe('Aarav S.');
    expect(rows[1].opponentName).toBe('Rohan Verma');
  });

  it('PaidDuelsService.offers prefetches user and exams once instead of per offer', async () => {
    const userFindUnique = jest.fn().mockResolvedValue({ id: 'u1', audience: 'EXAM', classLevel: 12, dateOfBirth: null });
    const userExamFindMany = jest.fn().mockResolvedValue([{ examId: 'ex1' }]);
    const prisma: any = {
      duelOffer: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'o1', titleEn: 'O1', titleHi: null, entryCoins: 10, prizeCoins: 18, questionCount: 5, secondsPerQuestion: 20, examId: null, subjectId: null, chapterId: null, topicId: null, subtopicId: null, difficulty: null, language: null, format: 'QUICK_BATTLE', eligibility: { examIds: ['ex1'] }, rooms: [] },
          { id: 'o2', titleEn: 'O2', titleHi: null, entryCoins: 20, prizeCoins: 36, questionCount: 5, secondsPerQuestion: 20, examId: null, subjectId: null, chapterId: null, topicId: null, subtopicId: null, difficulty: null, language: null, format: 'QUICK_BATTLE', eligibility: { examIds: ['ex2'] }, rooms: [] },
        ]),
      },
      user: { findUniqueOrThrow: userFindUnique },
      userExam: { findMany: userExamFindMany },
    };
    const config: any = { get: jest.fn().mockResolvedValue({ enabled: true }) };
    const svc = new PaidDuelsService(prisma, config, {} as any, {} as any, {} as any, {} as any);
    const offers = await svc.offers('u1');
    expect(offers).toHaveLength(2);
    expect(offers[0].eligible).toBe(true);
    expect(offers[1].eligible).toBe(false);
    expect(userFindUnique).toHaveBeenCalledTimes(1);
    expect(userExamFindMany).toHaveBeenCalledTimes(1);
  });

  it('DuelsGateway.matchmake performs one lightweight paid-room query and skips config fetches when idle', async () => {
    const roomFindMany = jest.fn().mockResolvedValue([]);
    const configGet = jest.fn();
    const prisma: any = { duelRoom: { findMany: roomFindMany } };
    const gw = new DuelsGateway({} as any, {} as any, prisma, { get: configGet } as any, {} as any, { matchedRooms: jest.fn() } as any);
    const hint = await (gw as any).matchmake();
    expect(hint).toEqual({ active: false });
    expect(roomFindMany).toHaveBeenCalledTimes(1);
    expect(configGet).not.toHaveBeenCalled();
  });

  it('PushWorker.tick schedules exact nextDelayMs for future outbox items in one query', async () => {
    const future = new Date(Date.now() + 45_000);
    const findMany = jest.fn().mockResolvedValue([{ id: 'p1', createdAt: new Date(), nextAttemptAt: future }]);
    const findFirst = jest.fn();
    const worker = new PushWorker({ pushOutbox: { findMany, findFirst } } as any, {} as any, {} as any);
    const hint = await worker.tick();
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findFirst).not.toHaveBeenCalled();
    expect(hint.active).toBe(false);
    expect(hint.nextDelayMs).toBeGreaterThanOrEqual(40_000);
    expect(hint.nextDelayMs).toBeLessThanOrEqual(46_000);
  });

  it('NotificationScheduler.tick skips tournament and campaign scans when idle counts are zero', async () => {
    const campaignFindMany = jest.fn();
    const tournamentFindMany = jest.fn();
    const prisma: any = {
      notificationCampaign: { count: jest.fn().mockResolvedValue(0), findMany: campaignFindMany },
      tournament: { count: jest.fn().mockResolvedValue(0), findMany: tournamentFindMany },
    };
    const config: any = {
      get: jest.fn().mockResolvedValue({
        quietHoursStartIst: 22,
        quietHoursEndIst: 7,
        tournamentStartReminders: [15],
        tournamentEndingReminderMinutes: 5,
        registrationClosingReminderMinutes: 30,
        seatsFillingPercent: 80,
        newTournamentAlerts: true,
        streakReminderHourIst: -1,
        accessExpiringDays: 0,
      }),
    };
    const sched = new NotificationScheduler(prisma, config, { quietHours: { start: 22, end: 7 } } as any, {} as any, {} as any);
    const hint = await sched.tick();
    expect(hint).toEqual({ active: false });
    expect(campaignFindMany).not.toHaveBeenCalled();
    expect(tournamentFindMany).not.toHaveBeenCalled();
  });

  it('StructuredLogger emits single-line JSON records and runtimeMetrics exposes snapshots', () => {
    const stdoutSpy = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const logger = new StructuredLogger();
      logger.log('ready', 'Bootstrap');
      logger.error(new Error('boom'), undefined, 'Worker');
      const logRec = JSON.parse(String(stdoutSpy.mock.calls[0][0]).trim());
      const errRec = JSON.parse(String(stderrSpy.mock.calls[0][0]).trim());
      expect(logRec).toMatchObject({ level: 'log', context: 'Bootstrap', msg: 'ready' });
      expect(errRec).toMatchObject({ level: 'error', context: 'Worker', msg: 'boom' });
      expect(typeof errRec.trace).toBe('string');
    } finally {
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
    }

    runtimeMetrics.onHttpStart();
    expect(runtimeMetrics.snapshot().http.inFlight).toBeGreaterThanOrEqual(1);
    runtimeMetrics.onHttpFinish(200);
    runtimeMetrics.recordJob('sample-opt-job', { ran: true, idle: false, error: true, durationMs: 12, nextDelayMs: 5_000 });
    const snap = runtimeMetrics.snapshot();
    expect(snap.memory.rssMb).toBeGreaterThan(0);
    expect(snap.http.total).toBeGreaterThanOrEqual(1);
    expect(snap.jobs.find((j) => j.name === 'sample-opt-job')).toMatchObject({ runs: 1, errors: 1, lastIdle: false, nextDelayMs: 5_000 });
  });

  it('DuelsGateway.matchmake keeps 2s prompt polling if a due WAITING paid room stays unfilled', async () => {
    const prisma: any = {
      duelRoom: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'r1', status: 'WAITING', updatedAt: new Date(Date.now() - 30_000), waitingUntil: new Date(Date.now() + 60_000), playerBId: null, botPersonaId: null },
        ]),
      },
    };
    const config: any = {
      get: jest.fn(async (k: string) =>
        k === 'duels.bots'
          ? { paidEnabled: true, paidWaitSecondsBeforeBot: 10, paidFrequencyPercent: 1 }
          : { enabled: true },
      ),
    };
    const gw = new DuelsGateway({} as any, {} as any, prisma, config, {} as any, { matchedRooms: jest.fn() } as any);
    jest.spyOn(gw as any, 'fillPaidRoomsWithBots').mockResolvedValue(0);
    const hint = await (gw as any).matchmake();
    expect(hint).toEqual({ active: true, nextDelayMs: 2_000 });
  });

  it('TournamentsService.autoAdvance retries within 15s when a transition fails instead of sleeping 30m', async () => {
    const past = new Date(Date.now() - 5_000);
    const prisma: any = {
      tournament: {
        findMany: jest.fn().mockResolvedValue([
          { id: 't1', slug: 't1', status: 'SCHEDULED', registrationOpensAt: past, registrationClosesAt: new Date(Date.now() + 60_000), startsAt: new Date(Date.now() + 120_000), endsAt: new Date(Date.now() + 180_000) },
        ]),
      },
      $transaction: jest.fn().mockRejectedValue(new Error('transient')),
    };
    const svc = new TournamentsService(prisma, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    const errSpy = jest.spyOn((svc as any).logger, 'error').mockImplementation(() => undefined);
    try {
      const hint = await svc.autoAdvance();
      expect(hint).toEqual({ active: true, nextDelayMs: 15_000 });
    } finally {
      errSpy.mockRestore();
    }
  });

  it('MonitoringService.onModuleDestroy drains multi-batch request logs without leaving timers', async () => {
    let inserted = 0;
    const createMany = jest.fn(async ({ data }: { data: unknown[] }) => {
      inserted += data.length;
      return { count: data.length };
    });
    const svc = new MonitoringService({ requestLog: { createMany } } as any, {} as any);
    for (let i = 0; i < 45; i++) {
      await svc.queueRequestLog({ requestId: `b1-${i}`, method: 'GET', path: '/a', responseStatus: 200, responseTimeMs: 1, userId: null, adminId: null, ip: '127.0.0.1', userAgent: null, queryParams: null, bodyParams: null, responseBody: null });
    }
    // Force >50 logs buffered at shutdown by pushing directly like a concurrent DB stall burst
    for (let i = 0; i < 75; i++) {
      (svc as any).logBuffer.push({ requestId: `b2-${i}`, method: 'GET', path: '/b', responseStatus: 200, responseTimeMs: 1, userId: null, createdBy: null, ip: '127.0.0.1', userAgent: null, piiRedacted: true });
    }
    await svc.onModuleDestroy();
    expect(inserted).toBe(120);
    expect(createMany).toHaveBeenCalledTimes(3);
    expect((svc as any).flushTimer).toBeNull();
  });
});
