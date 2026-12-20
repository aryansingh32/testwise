import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { EventEmitter } from 'events';
import Redis, { type RedisOptions } from 'ioredis';
import { randomUUID } from 'crypto';

/**
 * Shared ioredis options: fail fast when Redis is down so callers fall back instead of hanging,
 * while allowing enough handshake budget for TLS (`rediss://`, e.g. Upstash) and keeping idle sockets alive.
 */
export function buildRedisOptions(url: string, overrides: RedisOptions = {}): RedisOptions {
  const isTls = url.trim().toLowerCase().startsWith('rediss://');
  return {
    maxRetriesPerRequest: 1,
    commandTimeout: isTls ? 3000 : 2000,
    connectTimeout: isTls ? 5000 : 2000,
    keepAlive: 10_000,
    enableReadyCheck: false,
    lazyConnect: true,
    retryStrategy: (times: number) => Math.min(times * 200, 2000),
    ...overrides,
  };
}

// A single Redis operation prevents a process crash between INCR and EXPIRE from permanently locking an account.
const INCREMENT_COUNTER = `local n = redis.call("incr", KEYS[1]); if n == 1 or redis.call("ttl", KEYS[1]) < 0 then redis.call("expire", KEYS[1], ARGV[1]); end; return n`;
const RELEASE_LOCK = `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`;

/**
 * Redis access for the whole API: distributed job locks (so background jobs run on one
 * instance at a time), short-lived caches, pub/sub between instances and counters.
 *
 * REDIS_URL is required in production. Without it (local dev, unit tests) the service
 * falls back to in-process equivalents, which is correct for a single instance only.
 */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger('Redis');
  readonly instanceId = randomUUID();
  readonly client: Redis | null;
  private readonly sub: Redis | null;
  private readonly local = new EventEmitter();
  private readonly channels = new Set<string>();
  private readonly localLocks = new Map<string, number>();
  private readonly localCache = new Map<string, { value: string; until: number }>();
  /** Circuit breaker: while Date.now() < openUntil, Redis is considered down and callers use their in-process fallback. */
  private openUntil = 0;
  private lastDownLog = 0;

  /** Run a Redis operation; on timeout/failure open the breaker and return the fallback. */
  private async safe<T>(op: (c: Redis) => Promise<T>, fallback: () => T | Promise<T>): Promise<T> {
    if (!this.client || Date.now() < this.openUntil) return fallback();
    try {
      return await op(this.client);
    } catch (e) {
      this.openUntil = Date.now() + 5_000;
      if (Date.now() - this.lastDownLog > 30_000) {
        this.lastDownLog = Date.now();
        this.logger.error(`Redis unavailable, degrading to in-process fallbacks for 5s: ${(e as Error).message}`);
      }
      return fallback();
    }
  }

  get degraded() {
    return Date.now() < this.openUntil;
  }

  constructor() {
    const url = process.env.REDIS_URL;
    if (!url) {
      if (process.env.NODE_ENV === 'production') throw new Error('REDIS_URL is required in production');
      this.logger.warn('REDIS_URL not set: using in-process fallback (single instance only)');
      this.client = null;
      this.sub = null;
      return;
    }
    // Fail fast when Redis is slow or gone: a command rejects quickly instead of queueing for many seconds, and the
    // circuit breaker below then skips Redis entirely for a few seconds so requests are not each made to wait.
    // Disable initial INFO ready-check & defer socket connect until first use so synchronous Nest route wiring doesn't trip commandTimeout at boot.
    this.client = new Redis(url, buildRedisOptions(url));
    this.sub = new Redis(url, buildRedisOptions(url, { commandTimeout: undefined, maxRetriesPerRequest: null }));
    this.client.on('error', (e) => this.logger.error(`client: ${e.message}`));
    this.sub.on('error', (e) => this.logger.error(`subscriber: ${e.message}`));
    this.sub.on('ready', () => {
      if (this.channels.size && this.sub) {
        void this.sub.subscribe(...this.channels).catch((e) => this.logger.warn(`resubscribe failed: ${(e as Error).message}`));
      }
    });
    this.sub.on('message', (channel: string, message: string) => {
      try {
        this.local.emit(channel, JSON.parse(message));
      } catch {
        // Ignore malformed messages from other publishers.
      }
    });
  }

  get enabled() {
    return this.client !== null;
  }

  async ping() {
    if (!this.client) return 'disabled';
    return this.safe((c) => c.ping(), () => 'DOWN');
  }

  /** Separate connections for adapters that need their own pub/sub pair (Socket.IO). */
  duplicatePair(): [Redis, Redis] | null {
    if (!this.client) return null;
    const pub = this.client.duplicate();
    const sub = this.client.duplicate({ commandTimeout: undefined, maxRetriesPerRequest: null });
    pub.on('error', (e) => this.logger.error(`socket.io pub: ${e.message}`));
    sub.on('error', (e) => this.logger.error(`socket.io sub: ${e.message}`));
    return [pub, sub];
  }

  // ------------------------------------------------------------- Locks

  /**
   * Run `fn` only if this instance wins the lock. Returns undefined when another
   * instance holds it. The lock expires after `ttlMs` even if the process dies.
   */
  async withLock<T>(name: string, ttlMs: number, fn: () => Promise<T>): Promise<T | undefined> {
    const key = `lock:${name}`;
    const token = randomUUID();
    if (this.client) {
      // Without Redis nobody can prove they hold the lock: skip the job (it runs on the next tick) rather than risk two instances running it.
      const ok = await this.safe((c) => c.set(key, token, 'PX', ttlMs, 'NX'), () => null);
      if (ok !== 'OK') return undefined;
      try {
        return await fn();
      } finally {
        await this.client.eval(RELEASE_LOCK, 1, key, token).catch(() => undefined);
      }
    }
    const held = this.localLocks.get(key);
    if (held && held > Date.now()) return undefined;
    this.localLocks.set(key, Date.now() + ttlMs);
    try {
      return await fn();
    } finally {
      this.localLocks.delete(key);
    }
  }

  // ------------------------------------------------------------- Cache

  async getJson<T>(key: string): Promise<T | null> {
    let raw: string | null = null;
    if (this.client) raw = await this.safe((c) => c.get(`cache:${key}`), () => null);
    else {
      const hit = this.localCache.get(key);
      raw = hit && hit.until > Date.now() ? hit.value : null;
    }
    return raw ? (JSON.parse(raw) as T) : null;
  }

  async setJson(key: string, value: unknown, ttlSeconds: number) {
    const raw = JSON.stringify(value);
    if (this.client) await this.safe((c) => c.set(`cache:${key}`, raw, 'EX', ttlSeconds), () => null);
    else this.localCache.set(key, { value: raw, until: Date.now() + ttlSeconds * 1000 });
  }

  async del(key: string) {
    if (this.client) await this.safe((c) => c.del(`cache:${key}`), () => 0);
    this.localCache.delete(key);
  }

  /** Atomically read and delete a JSON cache entry (prevents replay/TOCTOU on one-time nonces). */
  async getDelJson<T>(key: string): Promise<T | null> {
    let raw: string | null = null;
    if (this.client) {
      raw = await this.safe(
        async (c) => {
          const v = await c.call('GETDEL', `cache:${key}`);
          return typeof v === 'string' ? v : null;
        },
        () => null,
      );
    } else {
      const hit = this.localCache.get(key);
      this.localCache.delete(key);
      raw = hit && hit.until > Date.now() ? hit.value : null;
    }
    return raw ? (JSON.parse(raw) as T) : null;
  }

  private localIncr(key: string, windowSeconds: number) {
    const hit = this.localCache.get(`ctr:${key}`);
    const live = hit && hit.until > Date.now();
    const n = live ? Number(hit.value) + 1 : 1;
    this.localCache.set(`ctr:${key}`, { value: String(n), until: live ? hit.until : Date.now() + windowSeconds * 1000 });
    return n;
  }

  private localCounter(key: string) {
    const hit = this.localCache.get(`ctr:${key}`);
    return hit && hit.until > Date.now() ? Number(hit.value) : 0;
  }

  /** Fixed-window counter; returns the count after incrementing. Falls back to a per-process counter if Redis is down. */
  async incr(key: string, windowSeconds: number) {
    if (!this.client) return this.localIncr(key, windowSeconds);
    return this.safe(
      async (c) => {
        const k = `ctr:${key}`;
        return Number(await c.eval(INCREMENT_COUNTER, 1, k, windowSeconds));
      },
      () => this.localIncr(key, windowSeconds),
    );
  }

  /** Current value of an `incr` counter without incrementing it. */
  async counter(key: string) {
    if (!this.client) return this.localCounter(key);
    return this.safe(async (c) => Number((await c.get(`ctr:${key}`)) ?? 0), () => this.localCounter(key));
  }

  async resetCounter(key: string) {
    this.localCache.delete(`ctr:${key}`);
    if (this.client) await this.safe((c) => c.del(`ctr:${key}`), () => 0);
  }

  // ------------------------------------------------------------- Pub/sub

  async publish(channel: string, payload: unknown) {
    const deliverLocally = () => {
      setImmediate(() => this.local.emit(channel, payload));
      return 0;
    };
    // With Redis up, our own subscriber hands the message back to local listeners (so do NOT also emit here: double delivery).
    // If Redis is down, cross-instance fan-out is lost but this instance's listeners still get the event.
    if (this.client) await this.safe((c) => c.publish(channel, JSON.stringify(payload)), deliverLocally);
    else deliverLocally();
  }

  async subscribe(channel: string, handler: (payload: unknown) => void) {
    this.local.on(channel, handler);
    this.channels.add(channel);
    if (this.sub) {
      try {
        await this.sub.subscribe(channel);
      } catch (e) {
        this.logger.warn(`subscribe(${channel}) failed, will retry on reconnect: ${(e as Error).message}`);
      }
    }
  }

  async onModuleDestroy() {
    await Promise.all([this.client?.quit().catch(() => undefined), this.sub?.quit().catch(() => undefined)]);
  }
}
