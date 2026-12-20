import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AdaptiveScheduler } from '../../common/adaptive-scheduler';
import { PrismaService } from '../../common/prisma.service';
import { RedisService } from '../../common/redis.service';

export interface RequestLog {
  id?: string;
  requestId: string;
  method: string;
  path: string;
  queryParams: Record<string, unknown> | null;
  bodyParams: unknown | null;
  responseStatus: number;
  responseBody: unknown | null;
  responseTimeMs: number;
  userId: string | null;
  adminId: string | null;
  ip: string;
  userAgent: string | null;
  deviceFingerprint?: string;
  geoLocation?: { country: string; region?: string; city?: string };
  piiRedacted: boolean;
  createdAt: Date;
}

export interface LatencyPercentiles {
  p50: number;
  p95: number;
  p99: number;
  p999: number;
  max: number;
  count: number;
}

export interface ErrorRateData {
  totalRequests: number;
  errorCount: number;
  errorRate: number;
  errorsByStatus: Record<number, number>;
  errorsByEndpoint: Record<string, number>;
  topErrors: Array<{ message: string; count: number }>;
}

export interface DependencyHealth {
  name: string;
  type: 'database' | 'cache' | 'external_api' | 'queue' | 'storage';
  status: 'healthy' | 'degraded' | 'down';
  latencyMs: number;
  lastCheck: Date;
  errorRate: number;
  details?: Record<string, unknown>;
}

export interface BusinessMetrics {
  conversions: {
    signups: number;
    activations: number;
    purchases: number;
    tournamentRegistrations: number;
  };
  revenue: {
    totalPaise: number;
    bySource: Record<string, number>;
    last24h: number;
    last7d: number;
    last30d: number;
  };
  retention: {
    day1: number;
    day7: number;
    day30: number;
  };
  engagement: {
    dailyActiveUsers: number;
    weeklyActiveUsers: number;
    monthlyActiveUsers: number;
    avgSessionDurationMs: number;
  };
}

export interface DashboardWidget {
  id: string;
  dashboardId: string;
  type: string;
  title: string;
  query: string;
  visualization: Record<string, unknown> | null;
  position: { x: number; y: number; w: number; h: number };
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class MonitoringService implements OnModuleInit, OnModuleDestroy {
  private static readonly LOG_BATCH_SIZE = 50;
  private static readonly LOG_BUFFER_MAX = 500;
  private static readonly LOG_FLUSH_MS = 5_000;
  private static readonly LOG_RETENTION_DAYS = 14;
  private readonly logger = new Logger(MonitoringService.name);
  private readonly logBuffer: Prisma.RequestLogCreateManyInput[] = [];
  private flushTimer: NodeJS.Timeout | null = null;
  private flushing = false;
  private retentionScheduler?: AdaptiveScheduler;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.retentionScheduler = new AdaptiveScheduler({
      name: 'request-log-retention',
      baseIntervalMs: 6 * 3_600_000,
      maxIdleIntervalMs: 12 * 3_600_000,
      initialDelayMs: 600_000,
      lockName: 'job:request-log-retention',
      lockTtlMs: 300_000,
      redis: this.redis,
      run: () => this.pruneOldRequestLogs(),
    });
    this.retentionScheduler.start();
  }

  async onModuleDestroy() {
    this.retentionScheduler?.stop();
    while (this.logBuffer.length > 0 && !this.flushing) {
      if ((await this.flushRequestLogs()) === 0) break;
    }
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
  }

  async queueRequestLog(log: Omit<RequestLog, 'id' | 'createdAt' | 'piiRedacted'>): Promise<void> {
    if (this.logBuffer.length >= MonitoringService.LOG_BUFFER_MAX) {
      this.logBuffer.shift();
    }
    this.logBuffer.push({
      requestId: log.requestId,
      method: log.method.slice(0, 16),
      path: log.path.slice(0, 300),
      responseStatus: log.responseStatus,
      responseTimeMs: Math.min(2147483647, Math.max(0, Math.round(log.responseTimeMs))),
      userId: log.userId,
      createdBy: log.adminId,
      ip: log.ip.slice(0, 64),
      userAgent: null,
      piiRedacted: true,
    });
    if (this.logBuffer.length >= MonitoringService.LOG_BATCH_SIZE) {
      await this.flushRequestLogs();
      return;
    }
    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        void this.flushRequestLogs();
      }, MonitoringService.LOG_FLUSH_MS);
      this.flushTimer.unref?.();
    }
  }

  async flushRequestLogs(): Promise<number> {
    if (this.flushing || !this.logBuffer.length) return 0;
    this.flushing = true;
    const batch = this.logBuffer.splice(0, MonitoringService.LOG_BATCH_SIZE);
    let failed = false;
    try {
      if (typeof this.prisma.requestLog?.createMany === 'function') {
        await this.prisma.requestLog.createMany({ data: batch, skipDuplicates: true });
      } else {
        for (const item of batch) await this.prisma.requestLog.create({ data: item });
      }
      return batch.length;
    } catch (e) {
      failed = true;
      // Requeue newest entries up to LOG_BUFFER_MAX so transient DB blips do not silently drop logs.
      const room = Math.max(0, MonitoringService.LOG_BUFFER_MAX - this.logBuffer.length);
      if (room > 0) this.logBuffer.unshift(...batch.slice(-room));
      this.logger.warn(`Failed flushing ${batch.length} request logs (${room} requeued): ${(e as Error).message}`);
      return 0;
    } finally {
      this.flushing = false;
      if (!failed && this.logBuffer.length >= MonitoringService.LOG_BATCH_SIZE) {
        void this.flushRequestLogs();
      } else if (this.logBuffer.length > 0 && !this.flushTimer) {
        this.flushTimer = setTimeout(() => {
          this.flushTimer = null;
          void this.flushRequestLogs();
        }, MonitoringService.LOG_FLUSH_MS);
        this.flushTimer.unref?.();
      }
    }
  }

  async pruneOldRequestLogs(days = MonitoringService.LOG_RETENTION_DAYS): Promise<number> {
    if (typeof this.prisma.requestLog?.deleteMany !== 'function') return 0;
    const cutoff = new Date(Date.now() - days * 86_400_000);
    const res = await this.prisma.requestLog.deleteMany({ where: { createdAt: { lt: cutoff } } });
    return res.count;
  }

  async logRequest(log: Omit<RequestLog, 'id' | 'createdAt' | 'piiRedacted'>): Promise<RequestLog> {
    const created = await this.prisma.requestLog.create({ data: {
      requestId: log.requestId, method: log.method.slice(0, 16), path: log.path.slice(0, 300),
      responseStatus: log.responseStatus, responseTimeMs: Math.min(2147483647, Math.max(0, Math.round(log.responseTimeMs))),
      userId: log.userId, createdBy: log.adminId, ip: log.ip.slice(0, 64),
      userAgent: null, piiRedacted: true,
    } });
    return { ...created, queryParams: null, bodyParams: null, responseBody: null, adminId: created.createdBy };
  }

  async getLatencyPercentiles(
    since: Date,
    until: Date,
    filters?: { path?: string; method?: string; userId?: string },
  ): Promise<LatencyPercentiles> {
    if (typeof this.prisma.$queryRaw === 'function') {
      const pathPattern = filters?.path ? `%${filters.path}%` : null;
      const rows = await this.prisma.$queryRaw<
        Array<{ p50: number | null; p95: number | null; p99: number | null; p999: number | null; max: number | null; count: bigint | number }>
      >`
        SELECT
          percentile_cont(0.5) WITHIN GROUP (ORDER BY "responseTimeMs") AS p50,
          percentile_cont(0.95) WITHIN GROUP (ORDER BY "responseTimeMs") AS p95,
          percentile_cont(0.99) WITHIN GROUP (ORDER BY "responseTimeMs") AS p99,
          percentile_cont(0.999) WITHIN GROUP (ORDER BY "responseTimeMs") AS p999,
          MAX("responseTimeMs") AS max,
          COUNT(*) AS count
        FROM "RequestLog"
        WHERE "createdAt" >= ${since} AND "createdAt" <= ${until}
          AND (${pathPattern}::text IS NULL OR "path" ILIKE ${pathPattern})
          AND (${filters?.method ?? null}::text IS NULL OR "method" = ${filters?.method ?? null})
          AND (${filters?.userId ?? null}::text IS NULL OR "userId" = ${filters?.userId ?? null})
      `;
      const row = rows[0];
      const count = Number(row?.count ?? 0);
      if (count === 0) return { p50: 0, p95: 0, p99: 0, p999: 0, max: 0, count: 0 };
      return {
        p50: Math.round(Number(row.p50 ?? 0)),
        p95: Math.round(Number(row.p95 ?? 0)),
        p99: Math.round(Number(row.p99 ?? 0)),
        p999: Math.round(Number(row.p999 ?? 0)),
        max: Math.round(Number(row.max ?? 0)),
        count,
      };
    }

    const where: Prisma.RequestLogWhereInput = {
      createdAt: { gte: since, lte: until },
      ...(filters?.path && { path: { contains: filters.path } }),
      ...(filters?.method && { method: filters.method }),
      ...(filters?.userId && { userId: filters.userId }),
    };

    const logs = await this.prisma.requestLog.findMany({
      where,
      select: { responseTimeMs: true },
      orderBy: { createdAt: 'desc' },
      take: 10000,
    });

    if (!logs.length) {
      return { p50: 0, p95: 0, p99: 0, p999: 0, max: 0, count: 0 };
    }

    const times = logs.map((l) => l.responseTimeMs).sort((a, b) => a - b);
    const count = times.length;

    return {
      p50: times[Math.floor(count * 0.5)],
      p95: times[Math.floor(count * 0.95)],
      p99: times[Math.floor(count * 0.99)],
      p999: times[Math.floor(count * 0.999)],
      max: times[count - 1],
      count,
    };
  }

  async getLatencyByEndpoint(
    since: Date,
    until: Date,
    limit = 20,
  ): Promise<Array<{ path: string; method: string; percentiles: LatencyPercentiles }>> {
    if (typeof this.prisma.$queryRaw === 'function') {
      const rows = await this.prisma.$queryRaw<
        Array<{ path: string; method: string; p50: number | null; p95: number | null; p99: number | null; p999: number | null; max: number | null; count: bigint | number }>
      >`
        SELECT
          "path",
          "method",
          percentile_cont(0.5) WITHIN GROUP (ORDER BY "responseTimeMs") AS p50,
          percentile_cont(0.95) WITHIN GROUP (ORDER BY "responseTimeMs") AS p95,
          percentile_cont(0.99) WITHIN GROUP (ORDER BY "responseTimeMs") AS p99,
          percentile_cont(0.999) WITHIN GROUP (ORDER BY "responseTimeMs") AS p999,
          MAX("responseTimeMs") AS max,
          COUNT(*) AS count
        FROM "RequestLog"
        WHERE "createdAt" >= ${since} AND "createdAt" <= ${until}
        GROUP BY "path", "method"
        ORDER BY AVG("responseTimeMs") DESC
        LIMIT ${limit}
      `;
      return rows.map((row) => ({
        path: row.path,
        method: row.method,
        percentiles: {
          p50: Math.round(Number(row.p50 ?? 0)),
          p95: Math.round(Number(row.p95 ?? 0)),
          p99: Math.round(Number(row.p99 ?? 0)),
          p999: Math.round(Number(row.p999 ?? 0)),
          max: Math.round(Number(row.max ?? 0)),
          count: Number(row.count ?? 0),
        },
      }));
    }
    return [];
  }

  async getErrorRate(
    since: Date,
    until: Date,
    filters?: { path?: string; method?: string },
  ): Promise<ErrorRateData> {
    const where: Prisma.RequestLogWhereInput = {
      createdAt: { gte: since, lte: until },
      responseStatus: { gte: 400 },
      ...(filters?.path && { path: { contains: filters.path } }),
      ...(filters?.method && { method: filters.method }),
    };

    const [totalRequests, errorLogs] = await Promise.all([
      this.prisma.requestLog.count({ where: { ...where, responseStatus: undefined } }),
      this.prisma.requestLog.findMany({ where, select: { responseStatus: true, path: true, method: true, responseBody: true }, take: 10000, orderBy: { createdAt: 'desc' } }),
    ]);

    const errorCount = errorLogs.length;
    const errorsByStatus: Record<number, number> = {};
    const errorsByEndpoint: Record<string, number> = {};
    const errorMessages: Record<string, number> = {};

    for (const log of errorLogs) {
      errorsByStatus[log.responseStatus] = (errorsByStatus[log.responseStatus] ?? 0) + 1;
      const endpointKey = `${log.method} ${log.path}`;
      errorsByEndpoint[endpointKey] = (errorsByEndpoint[endpointKey] ?? 0) + 1;

      if (log.responseBody && typeof log.responseBody === 'object' && 'message' in log.responseBody) {
        const msg = String((log.responseBody as Record<string, unknown>).message ?? 'Unknown error');
        errorMessages[msg] = (errorMessages[msg] ?? 0) + 1;
      }
    }

    return {
      totalRequests,
      errorCount,
      errorRate: totalRequests > 0 ? errorCount / totalRequests : 0,
      errorsByStatus,
      errorsByEndpoint,
      topErrors: Object.entries(errorMessages)
        .map(([message, count]) => ({ message, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10),
    };
  }

  async checkDependencies(): Promise<DependencyHealth[]> {
    const results: DependencyHealth[] = [];

    const dbStart = Date.now();
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      results.push({
        name: 'PostgreSQL',
        type: 'database',
        status: 'healthy',
        latencyMs: Date.now() - dbStart,
        lastCheck: new Date(),
        errorRate: 0,
      });
    } catch (error) {
      results.push({
        name: 'PostgreSQL',
        type: 'database',
        status: 'down',
        latencyMs: Date.now() - dbStart,
        lastCheck: new Date(),
        errorRate: 1,
        details: { error: 'Dependency check failed' },
      });
    }

    const redisStart = Date.now();
    try {
      const ping = await this.redis.ping();
      results.push({
        name: 'Redis',
        type: 'cache',
        status: ping === 'PONG' ? 'healthy' : 'degraded',
        latencyMs: Date.now() - redisStart,
        lastCheck: new Date(),
        errorRate: ping === 'PONG' ? 0 : 0.5,
      });
    } catch (error) {
      results.push({
        name: 'Redis',
        type: 'cache',
        status: 'down',
        latencyMs: Date.now() - redisStart,
        lastCheck: new Date(),
        errorRate: 1,
        details: { error: 'Dependency check failed' },
      });
    }

    return results;
  }

  private async getFeatureUsageCounts(since: Date, until: Date) {
    const [attemptsUsers, duelTxnRows, duelRows, tournamentsUsers, storeUsers, walletUsers, petUsers] = await Promise.all([
      this.prisma.attempt.groupBy({ by: ['userId'], where: { startedAt: { gte: since, lte: until } } }).then((r) => r.length),
      this.prisma.walletTxn.groupBy({ by: ['userId'], where: { type: 'DUEL_ENTRY', createdAt: { gte: since, lte: until } } }),
      this.prisma.duel?.findMany
        ? this.prisma.duel
            .findMany({
              where: { createdAt: { gte: since, lte: until } },
              select: { playerAId: true, playerBId: true },
              take: 50000,
            })
            .catch(() => [])
        : Promise.resolve([]),
      this.prisma.registration.groupBy({ by: ['userId'], where: { createdAt: { gte: since, lte: until } } }).then((r) => r.length),
      this.prisma.order
        .groupBy({ by: ['userId'], where: { kind: 'SERIES_PURCHASE', status: 'PAID', paidAt: { gte: since, lte: until } } })
        .then((r) => r.length),
      this.prisma.walletTxn.groupBy({ by: ['userId'], where: { createdAt: { gte: since, lte: until } } }).then((r) => r.length),
      this.prisma.petEvent.groupBy({ by: ['userId'], where: { createdAt: { gte: since, lte: until } } }).then((r) => r.length),
    ]);

    const duelUserIds = new Set<string>(duelTxnRows.map((d) => d.userId));
    for (const d of duelRows) {
      if (d.playerAId) duelUserIds.add(d.playerAId);
      if (d.playerBId) duelUserIds.add(d.playerBId);
    }

    return {
      Practice: attemptsUsers,
      Duels: duelUserIds.size,
      Tournaments: tournamentsUsers,
      Store: storeUsers,
      Wallet: walletUsers,
      Pet: petUsers,
    };
  }

  async getFeatureAdoptionWithTrends(since: Date, until: Date): Promise<
    Array<{
      feature: string;
      users: number;
      percentage: number;
      previousUsers: number;
      previousPercentage: number;
      trend: 'up' | 'down' | 'stable';
    }>
  > {
    const windowMs = Math.max(1000, until.getTime() - since.getTime());
    const prevSince = new Date(since.getTime() - windowMs);

    const [currCounts, prevCounts, currTotalRaw, prevTotalRaw] = await Promise.all([
      this.getFeatureUsageCounts(since, until),
      this.getFeatureUsageCounts(prevSince, since),
      this.prisma.user.count({ where: { createdAt: { lte: until } } }),
      this.prisma.user.count({ where: { createdAt: { lte: since } } }),
    ]);

    const currDenom = Math.max(1, currTotalRaw);
    const prevDenom = Math.max(1, prevTotalRaw);

    return (Object.keys(currCounts) as Array<keyof typeof currCounts>).map((feature) => {
      const users = currCounts[feature];
      const previousUsers = prevCounts[feature];
      const percentage = Math.round((users / currDenom) * 1000) / 10;
      const previousPercentage = Math.round((previousUsers / prevDenom) * 1000) / 10;

      let trend: 'up' | 'down' | 'stable' = 'stable';
      if (previousUsers === 0) {
        trend = users > 0 ? 'up' : 'stable';
      } else {
        const relChange = (users - previousUsers) / previousUsers;
        if (relChange >= 0.05) trend = 'up';
        else if (relChange <= -0.05) trend = 'down';
      }

      return { feature, users, percentage, previousUsers, previousPercentage, trend };
    });
  }

  private async resolveFunnelStepTimestamps(stepRaw: string, since: Date, until: Date): Promise<Map<string, number[]>> {
    const out = new Map<string, number[]>();
    const addTs = (userId: string | null | undefined, at: Date | null | undefined) => {
      if (!userId || !at) return;
      const ms = at.getTime();
      if (!Number.isFinite(ms)) return;
      const arr = out.get(userId);
      if (arr) arr.push(ms);
      else out.set(userId, [ms]);
    };

    const raw = stepRaw.trim();
    const lower = raw.toLowerCase();

    if (lower === 'register' || lower === 'signup') {
      const rows = await this.prisma.user.findMany({
        where: { createdAt: { gte: since, lte: until } },
        select: { id: true, createdAt: true },
        take: 50000,
      });
      for (const r of rows) addTs(r.id, r.createdAt);
    } else if (lower === 'onboard' || lower === 'onboarding' || lower === 'onboarded') {
      const rows = await this.prisma.user.findMany({
        where: { onboardedAt: { gte: since, lte: until } },
        select: { id: true, onboardedAt: true },
        take: 50000,
      });
      for (const r of rows) addTs(r.id, r.onboardedAt);
    } else if (lower === 'store') {
      const [events, views] = await Promise.all([
        this.prisma.userTelemetryEvent.findMany({
          where: {
            userId: { not: null },
            createdAt: { gte: since, lte: until },
            OR: [{ route: '/store' }, { route: { startsWith: '/store/' } }, { route: { startsWith: '/store?' } }],
          },
          select: { userId: true, createdAt: true },
          take: 50000,
        }),
        this.prisma.seriesView?.findMany
          ? this.prisma.seriesView.findMany({ where: { viewedAt: { gte: since, lte: until } }, select: { userId: true, viewedAt: true }, take: 50000 })
          : Promise.resolve([]),
      ]);
      for (const e of events) addTs(e.userId, e.createdAt);
      for (const v of views) addTs(v.userId, v.viewedAt);
    } else if (lower === 'series_view' || lower === 'series') {
      const [views, events] = await Promise.all([
        this.prisma.seriesView?.findMany
          ? this.prisma.seriesView.findMany({ where: { viewedAt: { gte: since, lte: until } }, select: { userId: true, viewedAt: true }, take: 50000 })
          : Promise.resolve([]),
        this.prisma.userTelemetryEvent.findMany({
          where: { userId: { not: null }, createdAt: { gte: since, lte: until }, route: { startsWith: '/series/' } },
          select: { userId: true, createdAt: true },
          take: 50000,
        }),
      ]);
      for (const v of views) addTs(v.userId, v.viewedAt);
      for (const e of events) addTs(e.userId, e.createdAt);
    } else if (lower === 'practice' || lower === 'attempt') {
      const rows = await this.prisma.attempt.findMany({
        where: { startedAt: { gte: since, lte: until } },
        select: { userId: true, startedAt: true },
        take: 50000,
      });
      for (const r of rows) addTs(r.userId, r.startedAt);
    } else if (lower === 'topup' || lower === 'coin_topup') {
      const rows = await this.prisma.order.findMany({
        where: { kind: 'COIN_TOPUP', status: 'PAID', paidAt: { gte: since, lte: until } },
        select: { userId: true, paidAt: true, createdAt: true },
        take: 50000,
      });
      for (const r of rows) addTs(r.userId, r.paidAt ?? r.createdAt);
    } else if (lower === 'purchase' || lower === 'paid') {
      const rows = await this.prisma.order.findMany({
        where: { status: 'PAID', paidAt: { gte: since, lte: until } },
        select: { userId: true, paidAt: true, createdAt: true },
        take: 50000,
      });
      for (const r of rows) addTs(r.userId, r.paidAt ?? r.createdAt);
    } else if (lower === 'duel') {
      const [duels, duelTxns] = await Promise.all([
        this.prisma.duel?.findMany
          ? this.prisma.duel.findMany({
              where: { createdAt: { gte: since, lte: until } },
              select: { playerAId: true, playerBId: true, startedAt: true, createdAt: true },
              take: 50000,
            })
          : Promise.resolve([]),
        this.prisma.walletTxn.findMany({
          where: { type: 'DUEL_ENTRY', createdAt: { gte: since, lte: until } },
          select: { userId: true, createdAt: true },
          take: 50000,
        }),
      ]);
      for (const d of duels) {
        const at = d.startedAt ?? d.createdAt;
        addTs(d.playerAId, at);
        addTs(d.playerBId, at);
      }
      for (const t of duelTxns) addTs(t.userId, t.createdAt);
    } else if (lower === 'coin_duel' || lower === 'paid_duel') {
      const [duelTxns, rooms] = await Promise.all([
        this.prisma.walletTxn.findMany({
          where: { type: 'DUEL_ENTRY', createdAt: { gte: since, lte: until } },
          select: { userId: true, createdAt: true },
          take: 50000,
        }),
        this.prisma.duelRoom?.findMany
          ? this.prisma.duelRoom.findMany({
              where: { createdAt: { gte: since, lte: until }, OR: [{ playerAId: { not: null } }, { playerBId: { not: null } }] },
              select: { playerAId: true, playerBId: true, matchedAt: true, createdAt: true },
              take: 50000,
            })
          : Promise.resolve([]),
      ]);
      for (const t of duelTxns) addTs(t.userId, t.createdAt);
      for (const r of rooms) {
        const at = r.matchedAt ?? r.createdAt;
        addTs(r.playerAId, at);
        addTs(r.playerBId, at);
      }
    } else if (lower === 'contest' || lower === 'tournament') {
      const rows = await this.prisma.registration.findMany({
        where: { status: 'CONFIRMED', createdAt: { gte: since, lte: until } },
        select: { userId: true, createdAt: true },
        take: 50000,
      });
      for (const r of rows) addTs(r.userId, r.createdAt);
    } else if (lower === 'referral') {
      const [referredUsers, commissions] = await Promise.all([
        this.prisma.user.findMany({
          where: { referredById: { not: null }, createdAt: { gte: since, lte: until } },
          select: { referredById: true, createdAt: true },
          take: 50000,
        }),
        this.prisma.referralCommission?.findMany
          ? this.prisma.referralCommission.findMany({
              where: { createdAt: { gte: since, lte: until } },
              select: { userId: true, createdAt: true },
              take: 50000,
            })
          : Promise.resolve([]),
      ]);
      for (const u of referredUsers) addTs(u.referredById, u.createdAt);
      for (const c of commissions) addTs(c.userId, c.createdAt);
    } else if (lower.startsWith('route:')) {
      const rawRoute = raw.slice('route:'.length).trim();
      const base = rawRoute.split('?')[0]?.split('#')[0] || '/';
      const norm = base.startsWith('/') ? base : `/${base}`;
      const rows = await this.prisma.userTelemetryEvent.findMany({
        where: {
          userId: { not: null },
          createdAt: { gte: since, lte: until },
          OR: [{ route: norm }, { route: { startsWith: `${norm}?` } }, { route: { startsWith: `${norm}/` } }],
        },
        select: { userId: true, createdAt: true },
        take: 50000,
      });
      for (const r of rows) addTs(r.userId, r.createdAt);
    } else if (lower.startsWith('element:')) {
      const elementId = raw.slice('element:'.length).trim();
      if (elementId) {
        const rows = await this.prisma.userTelemetryEvent.findMany({
          where: { userId: { not: null }, eventType: 'click', elementId, createdAt: { gte: since, lte: until } },
          select: { userId: true, createdAt: true },
          take: 50000,
        });
        for (const r of rows) addTs(r.userId, r.createdAt);
      }
    } else if (lower.startsWith('event:')) {
      const spec = raw.slice('event:'.length).trim();
      const [eventType, subFilter] = spec.includes(':') ? spec.split(':', 2) : [spec, null];
      if (eventType) {
        const rows = await this.prisma.userTelemetryEvent.findMany({
          where: { userId: { not: null }, eventType, createdAt: { gte: since, lte: until } },
          select: { userId: true, createdAt: true, meta: true },
          take: 50000,
        });
        for (const r of rows) {
          if (subFilter) {
            const meta = (r.meta as Record<string, unknown> | null) ?? null;
            if (meta?.funnelStep !== subFilter && meta?.funnelName !== subFilter && meta?.step !== subFilter) {
              continue;
            }
          }
          addTs(r.userId, r.createdAt);
        }
      }
    } else if (raw) {
      const rows = await this.prisma.userTelemetryEvent.findMany({
        where: { userId: { not: null }, eventType: { in: [raw, 'funnel_step'] }, createdAt: { gte: since, lte: until } },
        select: { userId: true, eventType: true, createdAt: true, meta: true },
        take: 50000,
      });
      for (const r of rows) {
        const meta = (r.meta as Record<string, unknown> | null) ?? null;
        if (r.eventType === raw || meta?.funnelStep === raw || meta?.funnelName === raw) {
          addTs(r.userId, r.createdAt);
        }
      }
    }

    for (const arr of out.values()) {
      if (arr.length > 1) arr.sort((a, b) => a - b);
    }
    return out;
  }

  async computeSequentialFunnel(
    stepsInput: Array<{ key: string; label?: string }>,
    since: Date,
    until = new Date(),
  ): Promise<{
    steps: Array<{ label: string; count: number; conversionRate: number; dropOff: number }>;
    overallConversion: number;
    medianTimeToConvert: number | null;
  }> {
    const cache = new Map<string, Promise<Map<string, number[]>>>();
    const stepMaps = await Promise.all(
      stepsInput.map((s) => {
        const cacheKey = s.key.trim().toLowerCase();
        if (!cache.has(cacheKey)) {
          cache.set(cacheKey, this.resolveFunnelStepTimestamps(s.key, since, until));
        }
        return cache.get(cacheKey)!;
      }),
    );

    const findFirstAtOrAfter = (sorted: number[] | undefined, minTs: number): number | null => {
      if (!sorted?.length) return null;
      let lo = 0;
      let hi = sorted.length - 1;
      let ans: number | null = null;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (sorted[mid] >= minTs) {
          ans = sorted[mid];
          hi = mid - 1;
        } else {
          lo = mid + 1;
        }
      }
      return ans;
    };

    const counts = new Array<number>(stepsInput.length).fill(0);
    const conversionMinutes: number[] = [];

    const firstMap = stepMaps[0];
    if (firstMap && stepsInput.length > 0) {
      for (const [uid, firstTimes] of firstMap) {
        const t0 = firstTimes[0];
        if (t0 === undefined) continue;
        counts[0] += 1;
        let cursor = t0;
        let reachedEnd = stepsInput.length === 1;
        for (let i = 1; i < stepsInput.length; i += 1) {
          const nextTs = findFirstAtOrAfter(stepMaps[i].get(uid), cursor);
          if (nextTs === null) {
            reachedEnd = false;
            break;
          }
          counts[i] += 1;
          cursor = nextTs;
          if (i === stepsInput.length - 1) reachedEnd = true;
        }
        if (reachedEnd) {
          conversionMinutes.push(Math.max(0, (cursor - t0) / 60_000));
        }
      }
    }

    const firstCount = counts[0] ?? 0;
    const steps = stepsInput.map((s, i) => {
      const count = counts[i] ?? 0;
      const prev = i === 0 ? count : (counts[i - 1] ?? 0);
      return {
        label: s.label ?? s.key,
        count,
        conversionRate: firstCount > 0 ? Math.round((count / firstCount) * 1000) / 10 : 0,
        dropOff: i === 0 || prev === 0 ? 0 : Math.max(0, Math.round(((prev - count) / prev) * 1000) / 10),
      };
    });

    let medianTimeToConvert: number | null = null;
    if (conversionMinutes.length >= 2) {
      conversionMinutes.sort((a, b) => a - b);
      const mid = Math.floor(conversionMinutes.length / 2);
      const rawMedian =
        conversionMinutes.length % 2 === 1
          ? conversionMinutes[mid]
          : (conversionMinutes[mid - 1] + conversionMinutes[mid]) / 2;
      medianTimeToConvert = Math.round(rawMedian * 10) / 10;
    }

    return {
      steps,
      overallConversion: firstCount > 0 ? Math.round(((counts[counts.length - 1] ?? 0) / firstCount) * 1000) / 10 : 0,
      medianTimeToConvert,
    };
  }

  async getBusinessMetrics(since: Date, until: Date) {
    const [
      signups,
      activations,
      purchases,
      tournamentRegs,
      revenue,
      revenue24h,
      revenue7d,
      revenue30d,
      ordersByKind,
      duelsCount,
      withdrawalsCount,
      retentionDay1,
      retentionDay7,
      retentionDay30,
      dau,
      wau,
      mau,
      avgSession,
      totalUsers,
      featureCounts,
    ] = await Promise.all([
      this.prisma.user.count({ where: { createdAt: { gte: since, lte: until } } }),
      this.prisma.user.count({ where: { onboardedAt: { gte: since, lte: until } } }),
      this.prisma.order.count({ where: { status: 'PAID', paidAt: { gte: since, lte: until } } }),
      this.prisma.registration.count({ where: { status: 'CONFIRMED', createdAt: { gte: since, lte: until } } }),
      this.prisma.ledgerEntry.aggregate({
        where: { account: 'PLATFORM_REVENUE', createdAt: { gte: since, lte: until } },
        _sum: { creditPaise: true, debitPaise: true },
      }),
      this.prisma.ledgerEntry.aggregate({
        where: { account: 'PLATFORM_REVENUE', createdAt: { gte: new Date(Date.now() - 86_400_000) } },
        _sum: { creditPaise: true, debitPaise: true },
      }),
      this.prisma.ledgerEntry.aggregate({
        where: { account: 'PLATFORM_REVENUE', createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) } },
        _sum: { creditPaise: true, debitPaise: true },
      }),
      this.prisma.ledgerEntry.aggregate({
        where: { account: 'PLATFORM_REVENUE', createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
        _sum: { creditPaise: true, debitPaise: true },
      }),
      this.prisma.order.groupBy({
        by: ['kind'],
        where: { status: 'PAID', paidAt: { gte: since, lte: until } },
        _sum: { amountPaise: true },
        _count: true,
      }),
      this.prisma.duelRoom.count({ where: { status: 'FINISHED', createdAt: { gte: since, lte: until } } }).catch(() => 0),
      this.prisma.redemption.count({ where: { createdAt: { gte: since, lte: until } } }).catch(() => 0),
      this.calculateRetention(1),
      this.calculateRetention(7),
      this.calculateRetention(30),
      this.prisma.user.count({ where: { lastActiveOn: { gte: new Date(Date.now() - 86_400_000) } } }),
      this.prisma.user.count({ where: { lastActiveOn: { gte: new Date(Date.now() - 7 * 86_400_000) } } }),
      this.prisma.user.count({ where: { lastActiveOn: { gte: new Date(Date.now() - 30 * 86_400_000) } } }),
      this.calculateAvgSessionDuration(),
      this.prisma.user.count(),
      this.getFeatureUsageCounts(since, until),
    ]);

    const netRevenue = (revenue._sum.creditPaise ?? 0) - (revenue._sum.debitPaise ?? 0);
    const kindMap = new Map(ordersByKind.map((k) => [k.kind, { paise: k._sum.amountPaise ?? 0, count: k._count }]));
    const topupRev = kindMap.get('COIN_TOPUP')?.paise ?? 0;
    const seriesRev = kindMap.get('SERIES_PURCHASE')?.paise ?? 0;
    const contestRev = kindMap.get('TOURNAMENT_ENTRY')?.paise ?? 0;
    const totalOrderPaise = topupRev + seriesRev + contestRev;

    const ledgerGroup = this.prisma.ledgerEntry?.groupBy
      ? await this.prisma.ledgerEntry.groupBy({
          by: ['account'],
          _sum: { creditPaise: true, debitPaise: true },
        }).catch(() => [])
      : [];
    const ledgerNet = new Map(ledgerGroup.map((l) => [l.account, (l._sum.creditPaise ?? 0) - (l._sum.debitPaise ?? 0)]));
    const outstandingCoinLiabilityPaise = Math.max(
      0,
      (ledgerNet.get('COIN_LIABILITY_PURCHASED') ?? 0) + (ledgerNet.get('COIN_LIABILITY_EARNED') ?? 0),
    );
    const promotionalExpensePaise = Math.max(0, -(ledgerNet.get('PLATFORM_PROMO_EXPENSE') ?? 0));
    const sponsorshipRevenuePaise = Math.max(0, ledgerNet.get('SPONSOR_FUNDS') ?? 0);
    const gatewayFeesPaise = Math.max(0, -(ledgerNet.get('GATEWAY_FEES') ?? 0));

    const dailyRows = typeof this.prisma.$queryRaw === 'function'
      ? await this.prisma.$queryRaw<Array<{ day: Date; paise: bigint | number }>>`
          SELECT date_trunc('day', "paidAt") AS day, COALESCE(SUM("amountPaise"), 0) AS paise
          FROM "Order"
          WHERE "status" = 'PAID' AND "paidAt" >= ${since} AND "paidAt" <= ${until}
          GROUP BY 1
          ORDER BY 1 ASC
          LIMIT 90
        `
      : [];

    const cohorts = await this.buildRetentionGrid(7, 6);
    const denom = Math.max(1, totalUsers);

    const revenueBySourceList = [
      { source: 'COIN_TOPUP_CASH', paise: topupRev, percentage: totalOrderPaise > 0 ? Math.round((topupRev / totalOrderPaise) * 1000) / 10 : 0 },
      { source: 'SERIES_PURCHASE', paise: seriesRev, percentage: totalOrderPaise > 0 ? Math.round((seriesRev / totalOrderPaise) * 1000) / 10 : 0 },
      { source: 'TOURNAMENT_ENTRY', paise: contestRev, percentage: totalOrderPaise > 0 ? Math.round((contestRev / totalOrderPaise) * 1000) / 10 : 0 },
    ];

    return {
      conversions: { signups, activations, purchases, tournamentRegistrations: tournamentRegs },
      revenue: {
        totalPaise: netRevenue,
        bySource: { COIN_TOPUP: topupRev, SERIES_PURCHASE: seriesRev, TOURNAMENT_ENTRY: contestRev, PLATFORM_REVENUE: netRevenue },
        last24h: (revenue24h._sum.creditPaise ?? 0) - (revenue24h._sum.debitPaise ?? 0),
        last7d: (revenue7d._sum.creditPaise ?? 0) - (revenue7d._sum.debitPaise ?? 0),
        last30d: (revenue30d._sum.creditPaise ?? 0) - (revenue30d._sum.debitPaise ?? 0),
      },
      retention: { day1: retentionDay1, day7: retentionDay7, day30: retentionDay30 },
      engagement: { dailyActiveUsers: dau, weeklyActiveUsers: wau, monthlyActiveUsers: mau, avgSessionDurationMs: avgSession },
      timestamp: Date.now(),
      dau,
      wau,
      mau,
      // Authoritative Ledger accounting: never double-count coin top-up cash + coin spend
      recognizedRevenuePaise: netRevenue,
      cashCollectedPaise: totalOrderPaise,
      outstandingCoinLiabilityPaise,
      promotionalExpensePaise,
      sponsorshipRevenuePaise,
      gatewayFeesPaise,
      contributionMarginPaise: netRevenue + sponsorshipRevenuePaise - promotionalExpensePaise - gatewayFeesPaise,
      revenuePaise: netRevenue,
      totalRevenuePaise: netRevenue,
      topupRevenuePaise: topupRev,
      contestRevenuePaise: contestRev,
      duelRevenuePaise: Math.max(0, netRevenue - seriesRev - contestRev),
      seriesRevenuePaise: seriesRev,
      withdrawalRevenuePaise: 0,
      revenueByDay: dailyRows.map((r) => ({ date: new Date(r.day).toISOString().slice(0, 10), paise: Number(r.paise ?? 0) })),
      revenueBySource: revenueBySourceList,
      topups: kindMap.get('COIN_TOPUP')?.count ?? 0,
      contestsJoined: tournamentRegs,
      duelsPlayed: duelsCount,
      withdrawals: withdrawalsCount,
      newUsers: signups,
      churnedUsers: Math.max(0, totalUsers - mau),
      retentionD1: Math.round(retentionDay1 * 10) / 10,
      retentionD7: Math.round(retentionDay7 * 10) / 10,
      retentionD30: Math.round(retentionDay30 * 10) / 10,
      avgSessionMs: Math.round(avgSession),
      byCohort: cohorts,
      featureAdoption: {
        Practice: Math.round((featureCounts.Practice / denom) * 1000) / 10,
        Duels: Math.round((featureCounts.Duels / denom) * 1000) / 10,
        Tournaments: Math.round((featureCounts.Tournaments / denom) * 1000) / 10,
        Store: Math.round((featureCounts.Store / denom) * 1000) / 10,
        Wallet: Math.round((featureCounts.Wallet / denom) * 1000) / 10,
        Pet: Math.round((featureCounts.Pet / denom) * 1000) / 10,
      },
    };
  }

  async buildRetentionGrid(cohortDays = 7, periods = 8): Promise<Array<{ cohort: string; size: number; retention: number[] }>> {
    const out: Array<{ cohort: string; size: number; retention: number[] }> = [];
    const now = Date.now();
    for (let i = Math.min(periods, 12) - 1; i >= 0; i--) {
      const start = new Date(now - (i + 1) * cohortDays * 86_400_000);
      const end = new Date(now - i * cohortDays * 86_400_000);
      const cohortUsers = await this.prisma.user.findMany({
        where: { createdAt: { gte: start, lt: end } },
        select: { id: true, lastActiveOn: true },
        take: 1000,
      });
      const size = cohortUsers.length;
      const retention: number[] = [];
      for (let p = 0; p <= i; p++) {
        if (size === 0) {
          retention.push(0);
          continue;
        }
        const checkStart = new Date(start.getTime() + p * cohortDays * 86_400_000);
        const retained = cohortUsers.filter((u) => u.lastActiveOn && u.lastActiveOn >= checkStart).length;
        retention.push(Math.round((retained / size) * 100));
      }
      out.push({ cohort: start.toISOString().slice(0, 10), size, retention });
    }
    return out;
  }

  private async calculateRetention(days: number): Promise<number> {
    const cohortStart = new Date(Date.now() - days * 86_400_000);
    const cohortEnd = new Date(cohortStart.getTime() + 86_400_000);

    const cohortUsers = await this.prisma.user.findMany({
      where: { createdAt: { gte: cohortStart, lt: cohortEnd } },
      select: { id: true },
      take: 5000,
    });

    if (!cohortUsers.length) return 0;

    const retained = await this.prisma.user.count({
      where: {
        id: { in: cohortUsers.map((u) => u.id) },
        lastActiveOn: { gte: new Date(Date.now() - days * 86_400_000) },
      },
    });

    return (retained / cohortUsers.length) * 100;
  }

  private async calculateAvgSessionDuration(): Promise<number> {
    const since7d = new Date(Date.now() - 7 * 86_400_000);
    const activeAgg = await this.prisma.visitorSession.aggregate({
      where: { source: 'app', lastSeenAt: { gte: since7d }, activeDurationMs: { gt: 0 } },
      _avg: { activeDurationMs: true },
    });
    if ((activeAgg._avg?.activeDurationMs ?? 0) > 0) return activeAgg._avg.activeDurationMs ?? 0;

    const visitorAgg = await this.prisma.visitorSession.aggregate({
      where: { source: 'app', lastSeenAt: { gte: since7d }, durationMs: { gt: 0 } },
      _avg: { durationMs: true },
    });
    if ((visitorAgg._avg?.durationMs ?? 0) > 0) return visitorAgg._avg.durationMs ?? 0;

    const sessions = await this.prisma.petEvent.groupBy({
      by: ['sessionId'],
      where: { createdAt: { gte: since7d }, sessionId: { not: null } },
      _min: { createdAt: true },
      _max: { createdAt: true },
      having: { sessionId: { _count: { gt: 1 } } },
      orderBy: { _max: { createdAt: 'desc' } },
      take: 1000,
    });

    if (!sessions.length) return 0;
    const totalMs = sessions.reduce((sum, s) => sum + (s._max.createdAt!.getTime() - s._min.createdAt!.getTime()), 0);
    return totalMs / sessions.length;
  }

  async getSLOs() {
    const now = new Date();
    const [err24h, lat24h, err7d] = await Promise.all([
      this.getErrorRate(new Date(now.getTime() - 86_400_000), now),
      this.getLatencyPercentiles(new Date(now.getTime() - 86_400_000), now),
      this.getErrorRate(new Date(now.getTime() - 7 * 86_400_000), now),
    ]);

    const avail24 = err24h.totalRequests > 0 ? (1 - err24h.errorRate) * 100 : 100;
    const avail7d = err7d.totalRequests > 0 ? (1 - err7d.errorRate) * 100 : 100;
    const p99Target = 200;
    const p99Current = lat24h.p99;

    const buildSlo = (id: string, name: string, description: string, target: number, current: number, window: '24h' | '7d', lowerIsBetter = false) => {
      const ok = lowerIsBetter ? current <= target : current >= target;
      const near = lowerIsBetter ? current <= target * 1.2 : current >= target - 0.5;
      const status = ok ? 'meeting' : near ? 'at_risk' : 'breached';
      const remaining = lowerIsBetter
        ? Math.max(0, Math.round(((target - current) / target) * 100))
        : Math.max(0, Math.min(100, Math.round(((current - (target - 1)) / 1) * 100)));
      const burnRate = lowerIsBetter
        ? Math.round((current / target) * 100) / 100
        : Math.max(0, Math.round(((100 - current) / Math.max(0.01, 100 - target)) * 100) / 100);
      return { id, name, description, target, window, current: Math.round(current * 100) / 100, status, errorBudgetRemaining: remaining, burnRate };
    };

    return [
      buildSlo('slo-avail-24h', 'API Availability (24h)', 'Percentage of non-4xx/5xx API responses over last 24h', 99.5, avail24, '24h'),
      buildSlo('slo-avail-7d', 'API Availability (7d)', 'Weekly API success ratio target', 99.5, avail7d, '7d'),
      buildSlo('slo-p99-latency', 'p99 Response Latency', '99th percentile API latency under 200ms', p99Target, p99Current, '24h', true),
    ];
  }

  async createWidget(widget: Omit<DashboardWidget, 'id' | 'createdAt' | 'updatedAt'>): Promise<DashboardWidget> {
    const created = await this.prisma.dashboardWidget.create({
      data: {
        dashboardId: widget.dashboardId,
        type: widget.type,
        title: widget.title,
        query: widget.query,
        visualization: (widget.visualization ?? {}) as Prisma.InputJsonValue,
        position: widget.position as Prisma.InputJsonValue,
      },
    });
    return {
      ...created,
      visualization: created.visualization as Record<string, unknown> | null,
      position: created.position as { x: number; y: number; w: number; h: number },
    };
  }

  async listWidgets(): Promise<DashboardWidget[]> {
    const widgets = await this.prisma.dashboardWidget.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
    return widgets.map((w) => ({
      ...w,
      visualization: w.visualization as Record<string, unknown> | null,
      position: w.position as { x: number; y: number; w: number; h: number },
    }));
  }

  async updateWidget(id: string, updates: Partial<DashboardWidget>): Promise<DashboardWidget> {
    const widget = await this.prisma.dashboardWidget.update({
      where: { id },
      data: {
        ...(updates.title !== undefined && { title: updates.title }),
        ...(updates.type !== undefined && { type: updates.type }),
        ...(updates.query !== undefined && { query: updates.query }),
        ...(updates.visualization !== undefined && { visualization: (updates.visualization ?? {}) as Prisma.InputJsonValue }),
        ...(updates.position !== undefined && { position: updates.position as Prisma.InputJsonValue }),
      },
    });
    return {
      ...widget,
      visualization: widget.visualization as Record<string, unknown> | null,
      position: widget.position as { x: number; y: number; w: number; h: number },
    };
  }

  async deleteWidget(id: string): Promise<void> {
    await this.prisma.dashboardWidget.delete({ where: { id } });
  }

  async getRealtimeMetrics(): Promise<{
    requestsPerSecond: number;
    errorRate: number;
    p95Latency: number;
    activeUsers: number;
    activeConnections: number;
  }> {
    const since = new Date(Date.now() - 60_000);
    const activeSince = new Date(Date.now() - 5 * 60_000);

    const [recentRequests, recentErrors, latency, activeUsers, activeSessions] = await Promise.all([
      this.prisma.requestLog.count({ where: { createdAt: { gte: since } } }),
      this.prisma.requestLog.count({ where: { createdAt: { gte: since }, responseStatus: { gte: 400 } } }),
      this.getLatencyPercentiles(since, new Date()),
      this.prisma.requestLog.groupBy({ by: ['userId'], where: { createdAt: { gte: activeSince }, userId: { not: null } } }).then((r) => r.length),
      this.prisma.visitorSession.count({ where: { source: 'app', lastSeenAt: { gte: activeSince }, endedAt: null } }),
    ]);

    return {
      requestsPerSecond: recentRequests / 60,
      errorRate: recentRequests > 0 ? recentErrors / recentRequests : 0,
      p95Latency: latency.p95,
      activeUsers: Math.max(activeUsers, activeSessions),
      activeConnections: activeSessions,
    };
  }

  async checkMetricThresholds(
    metric: string,
    value: number,
    thresholds: { warning: number; critical: number },
  ): Promise<{ status: 'ok' | 'warning' | 'critical'; message: string }> {
    if (value >= thresholds.critical) {
      return { status: 'critical', message: `${metric} = ${value} exceeds critical threshold ${thresholds.critical}` };
    }
    if (value >= thresholds.warning) {
      return { status: 'warning', message: `${metric} = ${value} exceeds warning threshold ${thresholds.warning}` };
    }
    return { status: 'ok', message: `${metric} = ${value} is within normal range` };
  }
}