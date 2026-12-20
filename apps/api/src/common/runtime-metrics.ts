import { EventEmitter } from 'events';
import type { RedisService } from './redis.service';

export interface JobMetric {
  name: string;
  runs: number;
  skipped: number;
  errors: number;
  lastRunAt: string | null;
  lastDurationMs: number;
  lastIdle: boolean;
  nextDelayMs: number | null;
}

class RuntimeMetricsRegistry {
  readonly startedAt = Date.now();
  readonly wakeBus = new EventEmitter().setMaxListeners(50);
  readonly userBus = new EventEmitter().setMaxListeners(50);
  private readonly jobs = new Map<string, JobMetric>();
  private httpTotal = 0;
  private http2xx = 0;
  private http4xx = 0;
  private http5xx = 0;
  private httpInFlight = 0;

  onHttpStart() {
    this.httpInFlight++;
  }

  onHttpFinish(status: number) {
    this.httpInFlight = Math.max(0, this.httpInFlight - 1);
    this.httpTotal++;
    if (status >= 500) this.http5xx++;
    else if (status >= 400) this.http4xx++;
    else if (status >= 200 && status < 300) this.http2xx++;
  }

  recordJob(name: string, update: { ran?: boolean; skipped?: boolean; error?: boolean; durationMs?: number; idle?: boolean; nextDelayMs?: number | null }) {
    const prev = this.jobs.get(name) ?? {
      name,
      runs: 0,
      skipped: 0,
      errors: 0,
      lastRunAt: null,
      lastDurationMs: 0,
      lastIdle: true,
      nextDelayMs: null,
    };
    if (update.ran) {
      prev.runs++;
      prev.lastRunAt = new Date().toISOString();
    }
    if (update.skipped) prev.skipped++;
    if (update.error) prev.errors++;
    if (update.durationMs !== undefined) prev.lastDurationMs = Math.round(update.durationMs);
    if (update.idle !== undefined) prev.lastIdle = update.idle;
    if (update.nextDelayMs !== undefined) prev.nextDelayMs = update.nextDelayMs;
    this.jobs.set(name, prev);
  }

  snapshot() {
    const mem = process.memoryUsage();
    return {
      uptimeSec: Math.round((Date.now() - this.startedAt) / 1000),
      memory: {
        rssMb: Math.round(mem.rss / 1048576),
        heapUsedMb: Math.round(mem.heapUsed / 1048576),
        heapTotalMb: Math.round(mem.heapTotal / 1048576),
      },
      http: {
        total: this.httpTotal,
        inFlight: this.httpInFlight,
        status2xx: this.http2xx,
        status4xx: this.http4xx,
        status5xx: this.http5xx,
      },
      jobs: [...this.jobs.values()].sort((a, b) => a.name.localeCompare(b.name)),
    };
  }
}

export const runtimeMetrics = new RuntimeMetricsRegistry();

export type UserCacheDomain =
  | 'wallet'
  | 'notifications'
  | 'home'
  | 'compete'
  | 'paid-duels'
  | 'store'
  | 'progress'
  | 'pet'
  | 'tickets';

/**
 * Wake an adaptive background job immediately when new work is created.
 * Emits locally with zero Redis overhead, and notifies peer replicas when Redis is active.
 */
export function wakeBackgroundJob(job: string, redis?: Pick<RedisService, 'enabled' | 'publish'> | null) {
  runtimeMetrics.wakeBus.emit('wake', job);
  if (redis?.enabled && typeof redis.publish === 'function') {
    void redis.publish('jobs:wake', { job }).catch(() => undefined);
  }
}

/**
 * Publish a strictly user-scoped cache invalidation signal so connected sockets for that user
 * incrementally refetch only the affected domain instead of polling full endpoints.
 * Call ONLY post-commit (never inside an uncommitted DB transaction).
 */
export function publishUserInvalidate(
  userId: string | null | undefined,
  domains: UserCacheDomain[],
  redis?: Pick<RedisService, 'enabled' | 'publish'> | null,
) {
  if (!userId || !domains.length) return;
  const payload = { userId, domains, at: Date.now() };
  if (redis?.enabled && typeof redis.publish === 'function') {
    void redis.publish('user:invalidate', payload).catch(() => undefined);
  } else {
    runtimeMetrics.userBus.emit('invalidate', payload);
  }
}
