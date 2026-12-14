import { Logger } from '@nestjs/common';
import { lifecycle } from './lifecycle';
import type { RedisService } from './redis.service';
import { runtimeMetrics } from './runtime-metrics';

export interface ScheduleHint {
  active?: boolean;
  nextDelayMs?: number | null;
}

export interface AdaptiveSchedulerOptions {
  name: string;
  baseIntervalMs: number;
  maxIdleIntervalMs: number;
  lockName?: string;
  lockTtlMs?: number;
  initialDelayMs?: number;
  wakeKey?: string;
  redis?: Pick<RedisService, 'withLock' | 'subscribe' | 'enabled'> | null;
  run: () => Promise<number | ScheduleHint | void>;
}

const activeSchedulers = new Set<AdaptiveScheduler>();
let redisWakeSubscribed = false;

function ensureRedisWakeSubscription(redis?: Pick<RedisService, 'subscribe' | 'enabled'> | null) {
  if (redisWakeSubscribed || !redis?.enabled || typeof redis.subscribe !== 'function') return;
  redisWakeSubscribed = true;
  void redis
    .subscribe('jobs:wake', (payload) => {
      const job = (payload as { job?: string } | null)?.job;
      if (job) runtimeMetrics.wakeBus.emit('wake', job);
    })
    .catch(() => {
      redisWakeSubscribed = false;
    });
}

/**
 * Single non-overlapping timer with adaptive idle backoff and instant wakeups.
 * Eliminates idle polling storms on Neon PostgreSQL and Upstash Redis while preserving
 * exact prompt execution whenever work is scheduled or enqueued.
 */
export class AdaptiveScheduler {
  private readonly logger: Logger;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private stopped = false;
  private currentIdleMs: number;
  private inflight: Promise<void> | null = null;
  private wakeListener?: (job: string) => void;

  constructor(private readonly opts: AdaptiveSchedulerOptions) {
    this.logger = new Logger(`Job:${opts.name}`);
    this.currentIdleMs = opts.baseIntervalMs;
  }

  static stopAll() {
    for (const s of activeSchedulers) s.stop();
  }

  static async drainAll(timeoutMs = 5_000) {
    const schedulers = [...activeSchedulers];
    const pending = schedulers.map((s) => s.inflight).filter((p): p is Promise<void> => p !== null);
    for (const s of schedulers) s.stop();
    if (!pending.length) return;
    await Promise.race([
      Promise.allSettled(pending),
      new Promise<void>((r) => {
        const timer = setTimeout(r, timeoutMs);
        timer.unref?.();
      }),
    ]);
  }

  start() {
    this.stopped = false;
    activeSchedulers.add(this);
    if (this.opts.wakeKey) {
      ensureRedisWakeSubscription(this.opts.redis);
      if (!this.wakeListener) {
        this.wakeListener = (job: string) => {
          if (job === this.opts.wakeKey) this.wake();
        };
        runtimeMetrics.wakeBus.on('wake', this.wakeListener);
      }
    }
    this.schedule(this.opts.initialDelayMs ?? this.opts.baseIntervalMs);
  }

  stop() {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.wakeListener) {
      runtimeMetrics.wakeBus.off('wake', this.wakeListener);
      this.wakeListener = undefined;
    }
    activeSchedulers.delete(this);
  }

  /** Coalesced near-immediate wakeup when new work arrives or an admin edits schedules. */
  wake(delayMs = 50) {
    if (this.stopped || lifecycle.draining) return;
    this.currentIdleMs = this.opts.baseIntervalMs;
    if (this.running) return;
    this.schedule(delayMs);
  }

  private schedule(delayMs: number) {
    if (this.stopped || lifecycle.draining) return;
    if (this.timer) clearTimeout(this.timer);
    const bounded = Math.max(1, Math.round(delayMs));
    runtimeMetrics.recordJob(this.opts.name, { nextDelayMs: bounded });
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.execute();
    }, bounded);
    this.timer.unref?.();
  }

  private async execute() {
    if (this.stopped || lifecycle.draining || this.running) return;
    this.running = true;
    const t0 = performance.now();
    let nextDelay = this.opts.baseIntervalMs;
    let isIdle = true;

    const task = (async () => {
      try {
        const exec = () => this.opts.run();
        let res: number | ScheduleHint | void = undefined;
        let lockAcquired = true;
        if (this.opts.lockName && this.opts.redis?.withLock) {
          const locked = await this.opts.redis.withLock(this.opts.lockName, this.opts.lockTtlMs ?? 60_000, async () => ({
            value: await exec(),
          }));
          if (locked === undefined) {
            lockAcquired = false;
          } else {
            res = locked.value;
          }
        } else {
          res = await exec();
        }

        if (!lockAcquired) {
          runtimeMetrics.recordJob(this.opts.name, { skipped: true, durationMs: performance.now() - t0 });
          nextDelay = this.opts.baseIntervalMs;
          return;
        }

        if (typeof res === 'number') {
          isIdle = res <= 0;
        } else if (res && typeof res === 'object') {
          isIdle = res.active !== true;
        }

        if (typeof res === 'object' && res !== null && typeof res.nextDelayMs === 'number' && Number.isFinite(res.nextDelayMs)) {
          nextDelay = Math.max(500, Math.min(this.opts.maxIdleIntervalMs, res.nextDelayMs));
          if (!isIdle) this.currentIdleMs = this.opts.baseIntervalMs;
        } else if (isIdle) {
          nextDelay = this.currentIdleMs;
          this.currentIdleMs = Math.min(this.opts.maxIdleIntervalMs, Math.round(this.currentIdleMs * 2));
        } else {
          this.currentIdleMs = this.opts.baseIntervalMs;
          nextDelay = this.opts.baseIntervalMs;
        }

        runtimeMetrics.recordJob(this.opts.name, {
          ran: true,
          idle: isIdle,
          durationMs: performance.now() - t0,
        });
      } catch (e) {
        this.logger.error((e as Error)?.stack ?? String(e));
        runtimeMetrics.recordJob(this.opts.name, {
          ran: true,
          error: true,
          durationMs: performance.now() - t0,
        });
        nextDelay = Math.min(this.opts.maxIdleIntervalMs, Math.max(this.opts.baseIntervalMs, 15_000));
      } finally {
        this.running = false;
        this.inflight = null;
        if (!this.stopped && !lifecycle.draining) {
          this.schedule(nextDelay);
        }
      }
    })();

    this.inflight = task;
    await task;
  }
}
