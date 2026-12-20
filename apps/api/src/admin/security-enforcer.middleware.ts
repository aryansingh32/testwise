import { Injectable, Logger, NestMiddleware, type OnModuleInit } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import { ensureVisitorCookie, normalizeIp } from '../telemetry/telemetry.service';

interface CachedRules {
  exp: number;
  blockedIps: { cidr: string; reason: string }[];
  blockedDevices: Map<string, string>;
  wafRules: { id: string; name: string; condition: string; action: string; testMode: boolean; regex: RegExp | null }[];
  rateLimits: { id: string; path: string; method: string; limit: number; windowMs: number; keyGenerator: string }[];
  activeMaintenance: { id: string; name: string; description: string; scheduledEnd: Date } | null;
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    const v = Number(p);
    if (!Number.isInteger(v) || v < 0 || v > 255) return null;
    n = (n << 8) | v;
  }
  return n >>> 0;
}

function ipMatchesCidr(ip: string, cidr: string): boolean {
  if (ip === cidr) return true;
  const slash = cidr.indexOf('/');
  if (slash <= 0) return false;
  const net = ipv4ToInt(cidr.slice(0, slash));
  const addr = ipv4ToInt(ip);
  const prefix = Number(cidr.slice(slash + 1));
  if (net === null || addr === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (net & mask) === (addr & mask);
}

@Injectable()
export class SecurityEnforcerMiddleware implements NestMiddleware, OnModuleInit {
  private static readonly RULE_CACHE_TTL_MS = 30_000;
  private readonly logger = new Logger('SecurityEnforcer');
  private cache: CachedRules | null = null;
  private inflight: Promise<CachedRules> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async onModuleInit() {
    if (typeof this.redis?.subscribe === 'function') {
      await this.redis.subscribe('security:rules_changed', () => {
        this.cache = null;
      });
    }
  }

  invalidateCache() {
    this.cache = null;
    if (this.redis?.enabled && typeof this.redis.publish === 'function') {
      void this.redis.publish('security:rules_changed', { at: Date.now() }).catch(() => undefined);
    }
  }

  private async getRules(): Promise<CachedRules> {
    if (this.cache && this.cache.exp > Date.now()) return this.cache;
    if (this.inflight) return this.inflight;
    this.inflight = this.loadRules().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async loadRules(): Promise<CachedRules> {
    const now = new Date();
    const [blockedIps, blockedDevices, wafRules, rateLimits, maintenance] = await Promise.all([
      this.prisma.blockedIP.findMany({
        where: { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        select: { cidr: true, reason: true },
        take: 500,
      }).catch(() => []),
      this.prisma.blockedDevice.findMany({
        where: { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        select: { fingerprint: true, reason: true },
        take: 500,
      }).catch(() => []),
      this.prisma.wAFRule.findMany({
        where: { enabled: true },
        orderBy: { priority: 'asc' },
        select: { id: true, name: true, condition: true, action: true, testMode: true },
        take: 200,
      }).catch(() => []),
      this.prisma.rateLimitRule.findMany({
        where: { enabled: true },
        select: { id: true, path: true, method: true, limit: true, windowMs: true, keyGenerator: true },
        take: 200,
      }).catch(() => []),
      this.prisma.maintenanceWindow.findFirst({
        where: { status: { in: ['active', 'in_progress'] }, actualEnd: null },
        orderBy: { scheduledStart: 'desc' },
        select: { id: true, name: true, description: true, scheduledEnd: true },
      }).catch(() => null),
    ]);

    const isUnsafeRegex = (pattern: string) =>
      pattern.length > 200 ||
      /\([^()]*[+*][^()]*\)\s*(?:[+*]|\{\d+,\d*\})/.test(pattern) ||
      /\\[1-9]/.test(pattern) ||
      /(?:[+*]|\{\d+,\d*\})\s*(?:[+*]|\{\d+,\d*\})/.test(pattern);
    const compiledWaf = wafRules.map((r) => {
      let regex: RegExp | null = null;
      try {
        // Reject oversized or nested-quantifier patterns to prevent event-loop ReDoS.
        if (!isUnsafeRegex(r.condition)) regex = new RegExp(r.condition, 'i');
      } catch {
        regex = null;
      }
      return { ...r, regex };
    });

    this.cache = {
      exp: Date.now() + SecurityEnforcerMiddleware.RULE_CACHE_TTL_MS,
      blockedIps,
      blockedDevices: new Map(blockedDevices.map((d) => [d.fingerprint, d.reason])),
      wafRules: compiledWaf,
      rateLimits,
      activeMaintenance: maintenance,
    };
    return this.cache;
  }

  async use(req: Request, res: Response, next: NextFunction) {
    const path = ((req.originalUrl ?? req.url ?? req.path ?? '/').split('?')[0]) || '/';
    const isPing = (req.method === 'GET' || req.method === 'HEAD') && (path === '/ping' || path === '/ping/');
    // Health and ping endpoints stay open for load balancers, monitoring probes, and keepalive pings.
    if (path === '/health' || isPing) return next();

    ensureVisitorCookie(req, res);

    const ip = normalizeIp(req);
    const rules = await this.getRules();

    // 1. Blocked IP enforcement (always exempt admin security endpoints only from 127.0.0.1 emergency unlock)
    const ipBlock = rules.blockedIps.find((b) => ipMatchesCidr(ip, b.cidr));
    if (ipBlock && !(ip === '127.0.0.1' && path.startsWith('/v1/admin/enterprise/security'))) {
      return res.status(403).json({ statusCode: 403, code: 'IP_BLOCKED', message: `Access blocked: ${ipBlock.reason}` });
    }

    // 2. Blocked Device fingerprint enforcement
    const deviceFp = typeof req.headers['x-device-id'] === 'string'
      ? req.headers['x-device-id']
      : typeof req.headers['x-device-fingerprint'] === 'string'
        ? req.headers['x-device-fingerprint']
        : null;
    if (deviceFp && rules.blockedDevices.has(deviceFp)) {
      return res.status(403).json({ statusCode: 403, code: 'DEVICE_BLOCKED', message: `Device blocked: ${rules.blockedDevices.get(deviceFp)}` });
    }

    // 3. Maintenance window enforcement on public/student routes (admins, config & payment webhooks bypass)
    if (
      rules.activeMaintenance &&
      !path.startsWith('/v1/admin') &&
      !path.startsWith('/v1/app/config') &&
      !path.startsWith('/v1/payments/webhooks') &&
      !path.startsWith('/uploads')
    ) {
      return res.status(503).json({
        statusCode: 503,
        code: 'MAINTENANCE_ACTIVE',
        message: rules.activeMaintenance.description || 'Platform maintenance is in progress',
        maintenanceWindow: rules.activeMaintenance,
      });
    }

    // 4. WAF rules inspection on URL / query / user-agent / body (inspects both raw and URL-decoded; skips HMAC-signed payment webhooks)
    if (
      rules.wafRules.length > 0 &&
      !path.startsWith('/v1/admin/enterprise/security/waf-rules') &&
      !path.startsWith('/v1/payments/webhooks')
    ) {
      const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
      const rawUrl = req.originalUrl ?? req.url ?? path;
      let decodedUrl = rawUrl.replace(/\+/g, ' ');
      try {
        decodedUrl = decodeURIComponent(decodedUrl);
      } catch {
        // Keep partially decoded form for malformed percent-encoding.
      }
      const rawBody = req.body && typeof req.body === 'object' ? JSON.stringify(req.body).slice(0, 1200) : '';
      const inspect = `${rawUrl}\n${decodedUrl}\n${ua}\n${rawBody}`.slice(0, 2500);
      for (const rule of rules.wafRules) {
        const matched = rule.regex ? rule.regex.test(inspect) : inspect.toLowerCase().includes(rule.condition.toLowerCase());
        if (matched) {
          this.logger.warn(`WAF match [${rule.name}] mode=${rule.testMode ? 'test' : rule.action} ip=${ip} path=${path}`);
          if (rule.action === 'block' && !rule.testMode) {
            return res.status(403).json({ statusCode: 403, code: 'WAF_BLOCKED', message: `Blocked by security policy (${rule.name})` });
          }
        }
      }
    }

    // 5. Dynamic Rate Limit rules (excluding health & admin security UI)
    for (const rl of rules.rateLimits) {
      if (rl.method !== 'ALL' && rl.method !== req.method) continue;
      if (!path.startsWith(rl.path)) continue;
      const subjectKey = rl.keyGenerator === 'device' && deviceFp ? deviceFp : ip || 'anon';
      const windowSec = Math.max(1, Math.round(rl.windowMs / 1000));
      const count = await this.redis.incr(`dynrl:${rl.id}:${subjectKey}`, windowSec);
      if (count > rl.limit) {
        res.setHeader('Retry-After', String(windowSec));
        return res.status(429).json({ statusCode: 429, code: 'RATE_LIMITED', message: 'Rate limit exceeded. Slow down and retry shortly.' });
      }
    }

    return next();
  }
}
