import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { UserTelemetryEventInput } from '@testwise/shared';
import { randomUUID } from 'crypto';
import type { Request, Response } from 'express';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import { TtlCache } from '../common/ttl-cache';

export const VISITOR_COOKIE = 'tw_vid';
const VISITOR_COOKIE_MAX_AGE_MS = 365 * 86_400_000;
const MAX_ACTIVE_DELTA_MS = 300_000;
const TIMING_EVENT_TYPES = new Set(['page_dwell', 'route_change', 'session_heartbeat', 'session_end']);

export function normalizeTelemetryRoute(raw: string): string {
  const trimmed = (raw || '/').trim();
  const base = trimmed.split('?')[0]?.split('#')[0] || '/';
  const withSlash = base.startsWith('/') ? base : `/${base}`;
  const clean = withSlash.length > 1 && withSlash.endsWith('/') ? withSlash.slice(0, -1) : withSlash;
  return clean.slice(0, 300) || '/';
}

export function clampActiveMs(value: number | undefined | null): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(MAX_ACTIVE_DELTA_MS, Math.max(0, Math.round(value)));
}

export function isGenuineDeviceFingerprint(fp: string | null | undefined): fp is string {
  if (!fp) return false;
  const trimmed = fp.trim();
  if (trimmed.length < 16) return false;
  const lower = trimmed.toLowerCase();
  if (lower === 'native:ios' || lower === 'native:android') return false;
  if (/^native:/i.test(trimmed)) return false;
  if (/^web:(unknown|generic)/i.test(trimmed)) return false;
  return true;
}

export function resolveEventActiveDeltas(
  events: UserTelemetryEventInput[],
  initialDurationWatermark = 0,
  initialHeartbeatTs: string | null = null,
): { deltas: number[]; totalActiveMs: number; maxDurationMs: number; lastHeartbeatTs: string | null } {
  let durationWatermark = Math.max(0, Math.round(initialDurationWatermark || 0));
  let maxDurationMs = durationWatermark;
  let lastHeartbeatTs = initialHeartbeatTs;
  const seenHeartbeatTs = new Set<string>(initialHeartbeatTs ? [initialHeartbeatTs] : []);
  const deltas: number[] = [];
  let totalActiveMs = 0;

  for (const ev of events) {
    if (!TIMING_EVENT_TYPES.has(ev.eventType)) {
      deltas.push(0);
      continue;
    }

    const dur = typeof ev.durationMs === 'number' && Number.isFinite(ev.durationMs) ? Math.max(0, Math.round(ev.durationMs)) : null;
    if (dur !== null) {
      maxDurationMs = Math.max(maxDurationMs, dur);
    }

    if (ev.eventType === 'session_heartbeat' && ev.timestamp) {
      if (seenHeartbeatTs.has(ev.timestamp)) {
        // Deduplicate exact retried heartbeat timestamps without double-counting active time.
        if (dur !== null) durationWatermark = Math.max(durationWatermark, dur);
        deltas.push(0);
        continue;
      }
      seenHeartbeatTs.add(ev.timestamp);
      lastHeartbeatTs = ev.timestamp;
    }

    let delta = 0;
    if (typeof ev.activeMs === 'number' && Number.isFinite(ev.activeMs)) {
      delta = clampActiveMs(ev.activeMs);
      if (dur !== null) {
        durationWatermark = Math.max(durationWatermark, dur);
      }
    } else if (dur !== null) {
      if (ev.eventType === 'session_heartbeat' || ev.eventType === 'session_end') {
        delta = clampActiveMs(Math.max(0, dur - durationWatermark));
        durationWatermark = Math.max(durationWatermark, dur);
      } else {
        delta = clampActiveMs(dur);
      }
    }

    deltas.push(delta);
    totalActiveMs += delta;
  }

  return { deltas, totalActiveMs, maxDurationMs, lastHeartbeatTs };
}

export function normalizeIp(req: Pick<Request, 'ip' | 'socket'>): string {
  const raw = req.ip || req.socket?.remoteAddress || '';
  return raw.startsWith('::ffff:') ? raw.slice(7) : raw.slice(0, 64);
}

export function extractVisitorId(req: Request): string | null {
  const headerVid = req.headers['x-visitor-id'];
  if (typeof headerVid === 'string' && /^[a-zA-Z0-9_-]{8,120}$/.test(headerVid)) {
    return headerVid;
  }
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === VISITOR_COOKIE) {
      let val = '';
      try {
        val = decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        continue;
      }
      if (/^[a-zA-Z0-9_-]{8,120}$/.test(val)) return val;
    }
  }
  return null;
}

export function ensureVisitorCookie(req: Request, res: Response): string {
  let vid = extractVisitorId(req);
  if (!vid) {
    vid = `v_${randomUUID()}`;
    res.cookie?.(VISITOR_COOKIE, vid, {
      httpOnly: false,
      sameSite: 'lax',
      path: '/',
      maxAge: VISITOR_COOKIE_MAX_AGE_MS,
      secure: process.env.NODE_ENV === 'production',
    });
  }
  return vid;
}

@Injectable()
export class TelemetryService {
  private readonly logger = new Logger(TelemetryService.name);
  private readonly consentCache = new TtlCache(300_000, 3_000);
  private readonly httpSessionCache = new TtlCache(30_000, 3_000);
  private readonly inflightHttpSessions = new Map<string, Promise<unknown>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  invalidateConsent(userId: string) {
    this.consentCache.delete(userId);
  }

  private async hasTelemetryConsent(userId: string | null): Promise<boolean> {
    if (!userId || !this.prisma.petPreference?.findUnique) return true;
    return this.consentCache.get(userId, async () => {
      const pref = await this.prisma.petPreference.findUnique({
        where: { userId },
        select: { telemetryConsent: true },
      });
      return pref?.telemetryConsent !== false;
    });
  }

  async ingestBatch(params: {
    userId: string | null;
    visitorId: string;
    ip: string;
    userAgent: string | null;
    headerDeviceId?: string | null;
    events: UserTelemetryEventInput[];
  }): Promise<{ accepted: number; visitorId: string; sessionId: string; skipped?: 'telemetry_opt_out' }> {
    const sessionId =
      params.events.find((e) => e.sessionId)?.sessionId ||
      `sess_${params.visitorId}_${new Date().toISOString().slice(0, 10)}`;

    if (!(await this.hasTelemetryConsent(params.userId))) {
      return { accepted: 0, visitorId: params.visitorId, sessionId, skipped: 'telemetry_opt_out' };
    }

    const now = new Date();
    const cleanUa = params.userAgent ? params.userAgent.slice(0, 240) : null;
    const deviceFingerprint =
      params.events.find((e) => isGenuineDeviceFingerprint(e.deviceFingerprint))?.deviceFingerprint?.trim().slice(0, 160) ??
      params.events.find((e) => e.deviceFingerprint)?.deviceFingerprint?.trim().slice(0, 160) ??
      params.headerDeviceId?.trim().slice(0, 160) ??
      null;

    const pageViews = params.events.filter((e) => e.eventType === 'page_view' || e.eventType === 'route_change').length;
    const clicks = params.events.filter((e) => e.eventType === 'click').length;
    const lastRoute = params.events[params.events.length - 1]?.route.slice(0, 300) ?? '/';
    const firstRoute = params.events[0]?.route.slice(0, 300) ?? '/';
    const referrer = params.events.find((e) => e.referrer)?.referrer?.slice(0, 500) ?? null;
    const consentEvent = params.events.find((e) => e.eventType === 'cookie_consent');
    const hasSessionEnd = params.events.some((e) => e.eventType === 'session_end');

    const existingSession = await this.prisma.visitorSession.findUnique({ where: { sessionId } });
    const existingMeta = (existingSession?.meta as { ips?: string[]; lastHeartbeatTs?: string } | null) ?? null;
    const existingIps = Array.isArray(existingMeta?.ips) ? existingMeta.ips : [];
    const mergedIps = existingIps.includes(params.ip) ? existingIps : [...existingIps, params.ip].slice(-20);

    const { deltas, totalActiveMs, maxDurationMs, lastHeartbeatTs } = resolveEventActiveDeltas(
      params.events,
      existingSession?.durationMs ?? 0,
      typeof existingMeta?.lastHeartbeatTs === 'string' ? existingMeta.lastHeartbeatTs : null,
    );

    const nextMeta = {
      ips: mergedIps,
      ...(lastHeartbeatTs ? { lastHeartbeatTs } : {}),
    } as Prisma.InputJsonValue;

    await this.prisma.visitorSession.upsert({
      where: { sessionId },
      create: {
        visitorId: params.visitorId,
        sessionId,
        userId: params.userId,
        ip: params.ip,
        userAgent: cleanUa,
        deviceFingerprint,
        firstRoute,
        lastRoute,
        referrer,
        pageViews,
        clickCount: clicks,
        durationMs: maxDurationMs,
        activeDurationMs: totalActiveMs,
        source: 'app',
        ...(hasSessionEnd ? { endedAt: now } : {}),
        ...(consentEvent?.meta ? { cookieConsent: consentEvent.meta as Prisma.InputJsonValue } : {}),
        meta: nextMeta,
      },
      update: {
        ...(params.userId && !existingSession?.userId ? { userId: params.userId } : {}),
        ip: params.ip,
        ...(cleanUa && { userAgent: cleanUa }),
        ...(deviceFingerprint && { deviceFingerprint }),
        lastRoute,
        source: 'app',
        pageViews: { increment: pageViews },
        clickCount: { increment: clicks },
        ...(totalActiveMs > 0 ? { activeDurationMs: { increment: totalActiveMs } } : {}),
        ...(maxDurationMs > (existingSession?.durationMs ?? 0) ? { durationMs: maxDurationMs } : {}),
        ...(hasSessionEnd ? { endedAt: now } : {}),
        ...(consentEvent?.meta ? { cookieConsent: consentEvent.meta as Prisma.InputJsonValue } : {}),
        lastSeenAt: now,
        meta: nextMeta,
      },
    });

    if (params.userId && params.visitorId) {
      // Backfill earlier pre-login events in the same visitor session once they authenticate.
      await this.prisma.userTelemetryEvent.updateMany({
        where: { visitorId: params.visitorId, userId: null, createdAt: { gte: new Date(Date.now() - 24 * 3_600_000) } },
        data: { userId: params.userId },
      }).catch(() => undefined);
    }

    await this.prisma.userTelemetryEvent.createMany({
      data: params.events.map((ev, idx) => {
        const eventMeta: Record<string, unknown> = {
          ...(ev.meta ?? {}),
          ...(typeof ev.activeMs === 'number' ? { activeMs: deltas[idx] } : {}),
          ...(ev.tab ? { tab: ev.tab.slice(0, 60) } : {}),
          ...(ev.searchQuery ? { searchQuery: ev.searchQuery.slice(0, 200) } : {}),
          ...(ev.funnelName ? { funnelName: ev.funnelName.slice(0, 80) } : {}),
          ...(ev.funnelStep ? { funnelStep: ev.funnelStep.slice(0, 80) } : {}),
        };
        return {
          userId: params.userId,
          visitorId: ev.visitorId ?? params.visitorId,
          sessionId: ev.sessionId ?? sessionId,
          eventType: ev.eventType,
          route: ev.route.slice(0, 300),
          elementId: ev.elementId?.trim().slice(0, 160) || null,
          elementTag: ev.elementTag?.trim().slice(0, 64) || null,
          elementText: ev.elementText?.trim().slice(0, 240) || null,
          x: ev.x ?? null,
          y: ev.y ?? null,
          viewportW: ev.viewportW ?? null,
          viewportH: ev.viewportH ?? null,
          scrollDepth: ev.scrollDepth ?? null,
          durationMs: ev.durationMs ?? (deltas[idx] > 0 ? deltas[idx] : null),
          statusCode: ev.statusCode ?? null,
          ip: params.ip,
          userAgent: cleanUa,
          deviceFingerprint: ev.deviceFingerprint?.trim().slice(0, 160) ?? deviceFingerprint,
          referrer: ev.referrer?.slice(0, 500) ?? referrer,
          meta: Object.keys(eventMeta).length > 0 ? (eventMeta as Prisma.InputJsonValue) : Prisma.DbNull,
          ...(ev.timestamp ? { createdAt: new Date(ev.timestamp) } : {}),
        };
      }),
    });

    if (params.userId) {
      await this.aggregateUserTelemetry(params.userId, params.events, deltas, totalActiveMs, now);
      if (isGenuineDeviceFingerprint(deviceFingerprint)) {
        void this.checkDeviceSharing(params.userId, deviceFingerprint, params.ip).catch((e) => this.logger.warn(e));
      }
    }

    return { accepted: params.events.length, visitorId: params.visitorId, sessionId };
  }

  private async aggregateUserTelemetry(
    userId: string,
    events: UserTelemetryEventInput[],
    deltas: number[],
    totalActiveMs: number,
    now: Date,
  ): Promise<void> {
    if (totalActiveMs > 0 && this.prisma.user?.update) {
      await this.prisma.user
        .update({
          where: { id: userId },
          data: {
            totalActiveMs: { increment: BigInt(totalActiveMs) },
          },
        })
        .catch((e) => this.logger.warn(`Failed updating user activity stats for ${userId}: ${String(e)}`));
    }

    const routeMap = new Map<string, { visitCount: number; activeMs: number; maxScrollDepth: number; clickCount: number }>();
    const elementMap = new Map<string, { route: string; elementId: string; elementTag: string | null; label: string | null; count: number }>();
    const topicCounts = new Map<string, number>();
    const abandonedFlows = new Map<string, { count: number; lastRoute: string }>();

    events.forEach((ev, idx) => {
      const route = normalizeTelemetryRoute(ev.route);
      const visitDelta = ev.eventType === 'page_view' || ev.eventType === 'route_change' ? 1 : 0;
      const activeDelta = deltas[idx] ?? 0;
      const scrollDepth =
        typeof ev.scrollDepth === 'number' && Number.isFinite(ev.scrollDepth)
          ? Math.min(100, Math.max(0, ev.scrollDepth))
          : 0;
      const clickDelta = ev.eventType === 'click' ? 1 : 0;

      if (visitDelta > 0 || activeDelta > 0 || scrollDepth > 0 || clickDelta > 0) {
        const cur = routeMap.get(route) ?? { visitCount: 0, activeMs: 0, maxScrollDepth: 0, clickCount: 0 };
        cur.visitCount += visitDelta;
        cur.activeMs += activeDelta;
        cur.maxScrollDepth = Math.max(cur.maxScrollDepth, scrollDepth);
        cur.clickCount += clickDelta;
        routeMap.set(route, cur);
      }

      if (ev.eventType === 'click') {
        const elementId = (ev.elementId ?? '').trim().slice(0, 160);
        if (elementId) {
          const key = `${route}\0${elementId}`;
          const elementTag = ev.elementTag?.trim().slice(0, 64) || null;
          const label = ev.elementText?.replace(/\s+/g, ' ').trim().slice(0, 160) || null;
          const cur = elementMap.get(key) ?? { route, elementId, elementTag, label, count: 0 };
          cur.count += 1;
          if (elementTag) cur.elementTag = elementTag;
          if (label) cur.label = label;
          elementMap.set(key, cur);
        }
      }

      const rawTopic = typeof ev.meta?.topic === 'string' ? ev.meta.topic.trim().slice(0, 80) : '';
      if (rawTopic) {
        topicCounts.set(rawTopic, (topicCounts.get(rawTopic) ?? 0) + 1);
      }

      if (ev.eventType === 'funnel_step') {
        const step = (ev.funnelStep ?? (typeof ev.meta?.funnelStep === 'string' ? ev.meta.funnelStep : '')).trim().toLowerCase();
        if (step === 'abandoned' || step === 'checkout_cancel' || step.includes('abandon') || step.includes('cancel')) {
          const flowName = (
            ev.funnelName ??
            (typeof ev.meta?.funnelName === 'string' ? ev.meta.funnelName : '') ??
            route
          )
            .toString()
            .trim()
            .slice(0, 80);
          if (flowName) {
            const existing = abandonedFlows.get(flowName) ?? { count: 0, lastRoute: route };
            existing.count += 1;
            existing.lastRoute = route;
            abandonedFlows.set(flowName, existing);
          }
        }
      }
    });

    if (routeMap.size > 0 && (typeof this.prisma.$executeRaw === 'function' || this.prisma.userRouteStat?.upsert)) {
      for (const [route, agg] of routeMap) {
        if (typeof this.prisma.$executeRaw === 'function') {
          await this.prisma.$executeRaw`
            INSERT INTO "UserRouteStat" ("id", "userId", "route", "visitCount", "totalActiveMs", "maxScrollDepth", "clickCount", "lastVisitedAt", "updatedAt")
            VALUES (${randomUUID()}, ${userId}, ${route}, ${agg.visitCount}, ${BigInt(agg.activeMs)}, ${agg.maxScrollDepth}, ${agg.clickCount}, ${now}, ${now})
            ON CONFLICT ("userId", "route") DO UPDATE SET
              "visitCount" = "UserRouteStat"."visitCount" + EXCLUDED."visitCount",
              "totalActiveMs" = "UserRouteStat"."totalActiveMs" + EXCLUDED."totalActiveMs",
              "maxScrollDepth" = GREATEST("UserRouteStat"."maxScrollDepth", EXCLUDED."maxScrollDepth"),
              "clickCount" = "UserRouteStat"."clickCount" + EXCLUDED."clickCount",
              "lastVisitedAt" = GREATEST("UserRouteStat"."lastVisitedAt", EXCLUDED."lastVisitedAt"),
              "updatedAt" = EXCLUDED."updatedAt"
          `;
        } else if (this.prisma.userRouteStat?.upsert) {
          const existing = await this.prisma.userRouteStat.findUnique?.({
            where: { userId_route: { userId, route } },
            select: { maxScrollDepth: true },
          });
          const nextMaxScroll = Math.max(existing?.maxScrollDepth ?? 0, agg.maxScrollDepth);
          await this.prisma.userRouteStat.upsert({
            where: { userId_route: { userId, route } },
            create: {
              userId,
              route,
              visitCount: agg.visitCount,
              totalActiveMs: BigInt(agg.activeMs),
              maxScrollDepth: nextMaxScroll,
              clickCount: agg.clickCount,
              lastVisitedAt: now,
            },
            update: {
              ...(agg.visitCount > 0 ? { visitCount: { increment: agg.visitCount } } : {}),
              ...(agg.activeMs > 0 ? { totalActiveMs: { increment: BigInt(agg.activeMs) } } : {}),
              ...(agg.clickCount > 0 ? { clickCount: { increment: agg.clickCount } } : {}),
              maxScrollDepth: nextMaxScroll,
              lastVisitedAt: now,
            },
          });
        }
      }
    }

    if (elementMap.size > 0 && this.prisma.userElementStat?.upsert) {
      for (const item of elementMap.values()) {
        await this.prisma.userElementStat.upsert({
          where: { userId_route_elementId: { userId, route: item.route, elementId: item.elementId } },
          create: {
            userId,
            route: item.route,
            elementId: item.elementId,
            elementTag: item.elementTag,
            label: item.label,
            clickCount: item.count,
            lastClickedAt: now,
          },
          update: {
            clickCount: { increment: item.count },
            ...(item.elementTag ? { elementTag: item.elementTag } : {}),
            ...(item.label ? { label: item.label } : {}),
            lastClickedAt: now,
          },
        });
      }
    }

    if (
      (topicCounts.size > 0 || abandonedFlows.size > 0) &&
      typeof this.prisma.petState?.findUnique === 'function' &&
      typeof this.prisma.petState?.upsert === 'function'
    ) {
      void this.updatePetStateSignals(userId, topicCounts, abandonedFlows, now).catch((e) =>
        this.logger.warn(`Failed updating PetState telemetry signals for ${userId}: ${String(e)}`),
      );
    }
  }

  private async updatePetStateSignals(
    userId: string,
    topicCounts: Map<string, number>,
    abandonedFlows: Map<string, { count: number; lastRoute: string }>,
    now: Date,
  ): Promise<void> {
    const existing = await this.prisma.petState.findUnique({
      where: { userId },
      select: { topicInterests: true, abandonedFlows: true },
    });

    const nextTopics: Record<string, number> =
      existing?.topicInterests && typeof existing.topicInterests === 'object' && !Array.isArray(existing.topicInterests)
        ? { ...(existing.topicInterests as Record<string, number>) }
        : {};
    for (const [topic, inc] of topicCounts) {
      const prev = typeof nextTopics[topic] === 'number' && Number.isFinite(nextTopics[topic]) ? nextTopics[topic] : 0;
      nextTopics[topic] = prev + inc;
    }

    const cappedTopics = Object.fromEntries(
      Object.entries(nextTopics)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 30),
    );

    const nextFlows: Record<string, { count: number; lastRoute: string; lastAt: string }> =
      existing?.abandonedFlows && typeof existing.abandonedFlows === 'object' && !Array.isArray(existing.abandonedFlows)
        ? { ...(existing.abandonedFlows as Record<string, { count: number; lastRoute: string; lastAt: string }>) }
        : {};
    for (const [flow, info] of abandonedFlows) {
      const prevCount = typeof nextFlows[flow]?.count === 'number' ? nextFlows[flow].count : 0;
      nextFlows[flow] = { count: prevCount + info.count, lastRoute: info.lastRoute, lastAt: now.toISOString() };
    }

    await this.prisma.petState.upsert({
      where: { userId },
      create: {
        userId,
        topicInterests: cappedTopics as Prisma.InputJsonValue,
        abandonedFlows: nextFlows as Prisma.InputJsonValue,
      },
      update: {
        ...(topicCounts.size > 0 ? { topicInterests: cappedTopics as Prisma.InputJsonValue } : {}),
        ...(abandonedFlows.size > 0 ? { abandonedFlows: nextFlows as Prisma.InputJsonValue } : {}),
      },
    });
  }

  async recordHttpActivity(params: {
    userId: string | null;
    visitorId: string | null;
    ip: string;
    route: string;
    method: string;
    statusCode: number;
    durationMs: number;
    userAgent: string | null;
    deviceFingerprint?: string | null;
  }) {
    if (!params.ip || params.route === '/health' || params.route === '/ping') return;
    const vid = params.visitorId ?? `api_${params.userId ?? params.ip.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const sessionId = `http_${vid}_${new Date().toISOString().slice(0, 10)}`;

    if (params.userId || params.visitorId) {
      const consent = await this.hasTelemetryConsent(params.userId);
      // Dedupe & coalesce by sessionId (not per-route) so parallel page requests never contend on one VisitorSession row lock.
      const dedupeKey = sessionId;
      const recentHit = params.statusCode < 400 && (this.httpSessionCache.hasLive(dedupeKey) || this.inflightHttpSessions.has(dedupeKey));
      if (consent && !recentHit) {
        this.httpSessionCache.set(dedupeKey, true);
        const p = this.prisma.visitorSession.upsert({
          where: { sessionId },
          create: {
            visitorId: vid,
            sessionId,
            userId: params.userId,
            ip: params.ip,
            userAgent: params.userAgent?.slice(0, 240) ?? null,
            deviceFingerprint: params.deviceFingerprint?.slice(0, 160) ?? null,
            firstRoute: params.route.slice(0, 300),
            lastRoute: params.route.slice(0, 300),
            pageViews: 0,
            clickCount: 0,
            source: 'http',
            meta: { ips: [params.ip] } as Prisma.InputJsonValue,
          },
          update: {
            ...(params.userId ? { userId: params.userId } : {}),
            ip: params.ip,
            source: 'http',
            lastRoute: params.route.slice(0, 300),
            lastSeenAt: new Date(),
          },
        }).catch(() => undefined).finally(() => {
          this.inflightHttpSessions.delete(dedupeKey);
        });
        this.inflightHttpSessions.set(dedupeKey, p);
        await p;
      }
    }

    if (params.statusCode === 401 || params.statusCode === 403 || params.statusCode === 429) {
      const hits = await this.redis.incr(`sec:abuse:${params.ip}`, 300);
      if (hits === 25 && params.userId) {
        await this.ensureFraudAlert({
          userId: params.userId,
          type: 'http_auth_abuse_burst',
          severity: 'high',
          description: `High rate of rejected requests (${params.statusCode}) from IP ${params.ip}`,
          evidence: { ip: params.ip, route: params.route, method: params.method, statusCode: params.statusCode, hits },
        });
      }
    }
  }

  private async checkDeviceSharing(userId: string, fingerprint: string, ip: string) {
    if (!isGenuineDeviceFingerprint(fingerprint)) return;

    const distinctUsers = await this.prisma.visitorSession.findMany({
      where: { deviceFingerprint: fingerprint, userId: { not: null }, lastSeenAt: { gte: new Date(Date.now() - 7 * 86_400_000) } },
      distinct: ['userId'],
      select: { userId: true },
      take: 10,
    });
    const uniqueAccountIds = [...new Set(distinctUsers.map((u) => u.userId).filter((id): id is string => Boolean(id)))];
    if (uniqueAccountIds.length >= 3) {
      await this.ensureFraudAlert({
        userId,
        type: 'multi_account_device',
        severity: uniqueAccountIds.length >= 5 ? 'critical' : 'high',
        description: `Device fingerprint linked to ${uniqueAccountIds.length} user accounts within 7 days`,
        evidence: { fingerprint, ip, accountIds: uniqueAccountIds },
      });
    }
  }

  async ensureFraudAlert(input: {
    userId: string;
    type: string;
    severity: 'low' | 'medium' | 'high' | 'critical';
    description: string;
    evidence: Record<string, unknown>;
  }) {
    const recent = await this.prisma.fraudAlert.findFirst({
      where: {
        userId: input.userId,
        type: input.type,
        status: { in: ['open', 'investigating'] },
        createdAt: { gte: new Date(Date.now() - 6 * 3_600_000) },
      },
    });
    if (recent) return recent;
    return this.prisma.fraudAlert.create({
      data: {
        userId: input.userId,
        type: input.type,
        severity: input.severity,
        description: input.description.slice(0, 1000),
        evidence: input.evidence as Prisma.InputJsonValue,
        status: 'open',
      },
    });
  }

  /** Scans live ledger/wallet/velocity signals to detect anomalies across users. */
  async runFraudScan() {
    const alertsCreated: string[] = [];
    const since1h = new Date(Date.now() - 3_600_000);
    const since24h = new Date(Date.now() - 86_400_000);

    // 1. Multiple withdrawal redemptions within 24h
    const redemptions = await this.prisma.redemption.groupBy({
      by: ['userId'],
      where: { createdAt: { gte: since24h } },
      _count: true,
      _sum: { coins: true },
      having: { userId: { _count: { gte: 4 } } },
    });
    for (const r of redemptions) {
      const a = await this.ensureFraudAlert({
        userId: r.userId,
        type: 'redemption_velocity',
        severity: 'high',
        description: `${r._count} redemptions (${r._sum.coins ?? 0} coins) in 24h`,
        evidence: { count: r._count, coins: r._sum.coins ?? 0 },
      });
      alertsCreated.push(a.id);
    }

    // 2. Repeated failed payment bursts
    const failedOrders = await this.prisma.order.groupBy({
      by: ['userId'],
      where: { status: 'FAILED', createdAt: { gte: since1h } },
      _count: true,
      having: { userId: { _count: { gte: 5 } } },
    });
    for (const f of failedOrders) {
      const a = await this.ensureFraudAlert({
        userId: f.userId,
        type: 'payment_failure_burst',
        severity: 'medium',
        description: `${f._count} failed checkout attempts in 1 hour`,
        evidence: { failedCount: f._count },
      });
      alertsCreated.push(a.id);
    }

    // 3. Multi-IP rapid session hops
    const ipSessions = await this.prisma.visitorSession.findMany({
      where: { userId: { not: null }, lastSeenAt: { gte: since24h } },
      select: { userId: true, ip: true },
      take: 2000,
    });
    const ipsByUser = new Map<string, Set<string>>();
    for (const s of ipSessions) {
      if (!s.userId) continue;
      if (!ipsByUser.has(s.userId)) ipsByUser.set(s.userId, new Set());
      ipsByUser.get(s.userId)!.add(s.ip);
    }
    for (const [uid, ips] of ipsByUser) {
      if (ips.size >= 6) {
        const a = await this.ensureFraudAlert({
          userId: uid,
          type: 'multi_ip_hopping',
          severity: 'medium',
          description: `Account seen from ${ips.size} distinct IP addresses in 24h`,
          evidence: { ips: [...ips] },
        });
        alertsCreated.push(a.id);
      }
    }

    return { scannedAt: new Date().toISOString(), alertsEvaluated: alertsCreated.length, alertsCreated: alertsCreated.length };
  }
}
