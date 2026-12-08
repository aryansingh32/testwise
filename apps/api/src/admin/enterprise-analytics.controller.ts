import { Body, Controller, Get, NotFoundException, Param, Post, Query, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { funnelQuerySchema, Permission } from '@testwise/shared';
import { z } from 'zod';
import { AdminAuthGuard, RequirePermission } from '../common/auth.guards';
import { PrismaService } from '../common/prisma.service';
import { ZodPipe } from '../common/zod.pipe';
import { normalizeTelemetryRoute } from '../telemetry/telemetry.service';
import { MonitoringService } from './services';

const queryWindow = z.object({ windowMs: z.coerce.number().int().min(1000).max(90 * 86_400_000).default(30 * 86_400_000) });

@Controller('v1/admin/enterprise/analytics')
@UseGuards(AdminAuthGuard)
@RequirePermission(Permission.ANALYTICS_READ)
export class EnterpriseAnalyticsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly monitoring: MonitoringService,
  ) {}

  private async getTopElements(since: Date, route?: string, take = 50) {
    if (!this.prisma.userElementStat?.groupBy) return [];
    const grouped = await this.prisma.userElementStat.groupBy({
      by: ['route', 'elementId'],
      where: {
        lastClickedAt: { gte: since },
        ...(route ? { OR: [{ route }, { route: { startsWith: `${route}?` } }] } : {}),
      },
      _count: { userId: true },
      _sum: { clickCount: true },
      _max: { elementTag: true, label: true, lastClickedAt: true },
      orderBy: { _sum: { clickCount: 'desc' } },
      take,
    });
    return grouped
      .map((e) => ({
        route: e.route,
        elementId: e.elementId,
        elementTag: e._max.elementTag ?? null,
        label: e._max.label ?? null,
        uniqueUsers: e._count.userId,
        clickCount: e._sum.clickCount ?? 0,
        lastClickedAt: e._max.lastClickedAt ?? null,
      }))
      .sort((a, b) => b.clickCount - a.clickCount);
  }

  @Get('live')
  async live() {
    const since5m = new Date(Date.now() - 5 * 60_000);
    const since1m = new Date(Date.now() - 60_000);
    const [activeSessions, recentTelemetryCount, recentRequestsCount, topTelemetryRoutes, topReqRoutes] = await Promise.all([
      this.prisma.visitorSession.count({ where: { source: 'app', lastSeenAt: { gte: since5m } } }),
      this.prisma.userTelemetryEvent.count({ where: { createdAt: { gte: since1m } } }),
      this.prisma.requestLog.count({ where: { createdAt: { gte: since1m } } }),
      this.prisma.userTelemetryEvent.groupBy({
        by: ['route'],
        where: { createdAt: { gte: since5m } },
        _count: true,
        orderBy: { _count: { route: 'desc' } },
        take: 10,
      }),
      this.prisma.requestLog.groupBy({
        by: ['path'],
        where: { createdAt: { gte: since5m } },
        _count: true,
        orderBy: { _count: { path: 'desc' } },
        take: 10,
      }),
    ]);

    const mergedRoutes = topTelemetryRoutes.length
      ? topTelemetryRoutes.map((r) => ({ route: r.route, count: r._count }))
      : topReqRoutes.map((r) => ({ route: r.path, count: r._count }));

    return {
      activeUsers: activeSessions,
      eventsPerSecond: Math.round(((recentTelemetryCount + recentRequestsCount) / 60) * 100) / 100,
      topRoutes: mergedRoutes,
    };
  }

  @Get('overview')
  async overview(@Query('days') daysRaw?: string, @Query('includeHttp') includeHttp?: string) {
    const days = Math.min(365, Math.max(1, Number(daysRaw ?? 30) || 30));
    const since = new Date(Date.now() - days * 86_400_000);
    const since5m = new Date(Date.now() - 5 * 60_000);
    const since1m = new Date(Date.now() - 60_000);
    const showHttp = includeHttp === 'true' || includeHttp === '1';
    const sessionFilter = !showHttp ? { source: 'app' as const } : {};

    const [
      activeSessions,
      recentSessions,
      recentTelemetryCount,
      recentRequestsCount,
      topTelemetryRoutes,
      topReqRoutes,
      routeAgg,
      sessionAgg,
      topClickedElements,
    ] = await Promise.all([
      this.prisma.visitorSession.count({ where: { ...sessionFilter, lastSeenAt: { gte: since5m } } }),
      this.prisma.visitorSession.findMany({ where: sessionFilter, orderBy: { lastSeenAt: 'desc' }, take: 50 }),
      this.prisma.userTelemetryEvent.count({ where: { createdAt: { gte: since1m } } }),
      this.prisma.requestLog.count({ where: { createdAt: { gte: since1m } } }),
      this.prisma.userTelemetryEvent.groupBy({
        by: ['route'],
        where: { createdAt: { gte: since5m } },
        _count: true,
        orderBy: { _count: { route: 'desc' } },
        take: 10,
      }),
      this.prisma.requestLog.groupBy({
        by: ['path'],
        where: { createdAt: { gte: since5m } },
        _count: true,
        orderBy: { _count: { path: 'desc' } },
        take: 10,
      }),
      this.prisma.userRouteStat?.aggregate
        ? this.prisma.userRouteStat.aggregate({
            where: { lastVisitedAt: { gte: since } },
            _sum: { totalActiveMs: true, visitCount: true },
          })
        : Promise.resolve({ _sum: { totalActiveMs: BigInt(0), visitCount: 0 } }),
      this.prisma.visitorSession.aggregate({
        where: { ...sessionFilter, lastSeenAt: { gte: since }, activeDurationMs: { gt: 0 } },
        _sum: { activeDurationMs: true },
        _avg: { activeDurationMs: true },
      }),
      this.getTopElements(since, undefined, 20),
    ]);

    const mergedRoutes = topTelemetryRoutes.length
      ? topTelemetryRoutes.map((r) => ({ route: r.route, count: r._count }))
      : topReqRoutes.map((r) => ({ route: r.path, count: r._count }));

    const routeActiveMs = Number(routeAgg._sum?.totalActiveMs ?? 0);
    const routeVisits = routeAgg._sum?.visitCount ?? 0;
    const sessionActiveMs = sessionAgg._sum?.activeDurationMs ?? 0;
    const totalActiveMs = Math.max(routeActiveMs, sessionActiveMs);
    const avgDwellMs =
      routeVisits > 0 && routeActiveMs > 0
        ? Math.round(routeActiveMs / routeVisits)
        : Math.round(sessionAgg._avg?.activeDurationMs ?? 0);

    return {
      activeUsers: activeSessions,
      activeSessions,
      eventsPerSecond: Math.round(((recentTelemetryCount + recentRequestsCount) / 60) * 100) / 100,
      topRoutes: mergedRoutes,
      recentSessions,
      totalActiveMs,
      avgDwellMs,
      topClickedElements,
    };
  }

  @Get('pages')
  async pages(@Query('days') daysRaw?: string) {
    const days = Math.min(365, Math.max(1, Number(daysRaw ?? 30) || 30));
    const since = new Date(Date.now() - days * 86_400_000);
    if (!this.prisma.userRouteStat?.groupBy) return [];

    const routeRows = await this.prisma.userRouteStat.groupBy({
      by: ['route'],
      where: { lastVisitedAt: { gte: since } },
      _count: { userId: true },
      _sum: { visitCount: true, totalActiveMs: true, clickCount: true },
      _max: { maxScrollDepth: true },
      orderBy: { _sum: { totalActiveMs: 'desc' } },
      take: 100,
    });

    const routes = routeRows.map((r) => r.route);
    const elementRows =
      routes.length && this.prisma.userElementStat?.groupBy
        ? await this.prisma.userElementStat.groupBy({
            by: ['route', 'elementId'],
            where: { lastClickedAt: { gte: since }, route: { in: routes } },
            _count: { userId: true },
            _sum: { clickCount: true },
            _max: { elementTag: true, label: true, lastClickedAt: true },
            orderBy: { _sum: { clickCount: 'desc' } },
            take: 500,
          })
        : [];

    const elementsByRoute = new Map<
      string,
      Array<{ elementId: string; elementTag: string | null; label: string | null; uniqueUsers: number; clickCount: number }>
    >();
    for (const el of elementRows) {
      const list = elementsByRoute.get(el.route) ?? [];
      if (list.length < 5) {
        list.push({
          elementId: el.elementId,
          elementTag: el._max.elementTag ?? null,
          label: el._max.label ?? null,
          uniqueUsers: el._count.userId,
          clickCount: el._sum.clickCount ?? 0,
        });
        elementsByRoute.set(el.route, list);
      }
    }

    return routeRows
      .map((r) => {
        const totalActiveMs = Number(r._sum.totalActiveMs ?? 0);
        const visits = r._sum.visitCount ?? 0;
        const visitors = r._count.userId;
        const avgDwellMs = visits > 0 ? Math.round(totalActiveMs / visits) : visitors > 0 ? Math.round(totalActiveMs / visitors) : 0;
        return {
          route: r.route,
          visitors,
          visits,
          totalActiveMs,
          avgDwellMs,
          maxScrollDepth: Math.round((r._max.maxScrollDepth ?? 0) * 10) / 10,
          clickCount: r._sum.clickCount ?? 0,
          topElements: elementsByRoute.get(r.route) ?? [],
        };
      })
      .sort((a, b) => b.totalActiveMs - a.totalActiveMs);
  }

  @Get('elements')
  async elements(@Query('days') daysRaw?: string, @Query('route') routeRaw?: string) {
    const days = Math.min(365, Math.max(1, Number(daysRaw ?? 30) || 30));
    const since = new Date(Date.now() - days * 86_400_000);
    const route = routeRaw?.trim() ? normalizeTelemetryRoute(routeRaw) : undefined;
    return this.getTopElements(since, route, 200);
  }

  @Get('search')
  async search(@Query('q') q?: string) {
    const term = (q ?? '').trim();
    if (!term) {
      const users = await this.prisma.user.findMany({
        orderBy: { createdAt: 'desc' },
        take: 25,
        select: {
          id: true, displayName: true, email: true, language: true, audience: true, classLevel: true,
          xp: true, streakDays: true, createdAt: true, lastActiveOn: true,
          wallet: { select: { purchased: true, earned: true } },
        },
      });
      return users.map((u) => ({ ...u, level: Math.max(1, Math.floor(Math.sqrt(u.xp / 50)) + 1) }));
    }

    const sessionMatches = await this.prisma.visitorSession.findMany({
      where: {
        OR: [
          { ip: { contains: term } },
          { visitorId: { contains: term } },
          { deviceFingerprint: { contains: term } },
        ],
        userId: { not: null },
      },
      select: { userId: true },
      take: 25,
    });
    const sessionUserIds = sessionMatches.map((s) => s.userId!).filter(Boolean);

    const users = await this.prisma.user.findMany({
      where: {
        OR: [
          { id: term },
          { email: { contains: term, mode: 'insensitive' } },
          { displayName: { contains: term, mode: 'insensitive' } },
          ...(sessionUserIds.length ? [{ id: { in: sessionUserIds } }] : []),
        ],
      },
      take: 25,
      select: {
        id: true, displayName: true, email: true, language: true, audience: true, classLevel: true,
        xp: true, streakDays: true, createdAt: true, lastActiveOn: true,
        wallet: { select: { purchased: true, earned: true } },
      },
    });
    return users.map((u) => ({ ...u, level: Math.max(1, Math.floor(Math.sqrt(u.xp / 50)) + 1) }));
  }

  @Get('user/:userId/overview')
  async userOverview(@Param('userId') userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        wallet: true,
        psychologyProfile: true,
      },
    });
    if (!user) throw new NotFoundException('User not found');

    const [
      allSessions,
      totalClicks,
      totalPageViews,
      ordersAgg,
      walletTxns,
      redemptions,
      fraudAlerts,
      routeStats,
      elementStats,
      searchEvents,
      petDeliveries,
      petAttributions,
    ] = await Promise.all([
      this.prisma.visitorSession.findMany({ where: { userId }, orderBy: { lastSeenAt: 'desc' }, take: 50 }),
      this.prisma.userTelemetryEvent.count({ where: { userId, eventType: 'click' } }),
      this.prisma.userTelemetryEvent.count({ where: { userId, eventType: { in: ['page_view', 'route_change'] } } }),
      this.prisma.order.aggregate({ where: { userId, status: 'PAID' }, _sum: { amountPaise: true }, _count: true }),
      this.prisma.walletTxn.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.redemption.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 30 }),
      this.prisma.fraudAlert.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 20 }),
      this.prisma.userRouteStat?.findMany
        ? this.prisma.userRouteStat.findMany({ where: { userId }, orderBy: { totalActiveMs: 'desc' }, take: 100 })
        : Promise.resolve([]),
      this.prisma.userElementStat?.findMany
        ? this.prisma.userElementStat.findMany({ where: { userId }, orderBy: { clickCount: 'desc' }, take: 50 })
        : Promise.resolve([]),
      this.prisma.userTelemetryEvent.findMany({
        where: { userId, eventType: { in: ['search', 'filter'] } },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      this.prisma.petDelivery?.findMany
        ? this.prisma.petDelivery.findMany({ where: { userId }, orderBy: { shownAt: 'desc' }, take: 20 })
        : Promise.resolve([]),
      this.prisma.petAttribution?.findMany
        ? this.prisma.petAttribution.findMany({ where: { userId }, orderBy: { attributedAt: 'desc' }, take: 20 })
        : Promise.resolve([]),
    ]);

    const ipSet = new Set<string>();
    const visitorIds = new Set<string>();
    const fingerprints = new Set<string>();
    for (const s of allSessions) {
      if (s.ip) ipSet.add(s.ip);
      if (s.visitorId) visitorIds.add(s.visitorId);
      if (s.deviceFingerprint) fingerprints.add(s.deviceFingerprint);
      const extraIps = (s.meta as { ips?: string[] } | null)?.ips;
      if (Array.isArray(extraIps)) extraIps.forEach((x) => ipSet.add(x));
    }

    const sessions = allSessions.filter((s) => s.source !== 'http').slice(0, 30);
    const totalActiveMs = Number(user.totalActiveMs ?? 0);

    return {
      user: {
        id: user.id,
        displayName: user.displayName,
        email: user.email,
        status: user.status,
        xp: user.xp,
        streakDays: user.streakDays,
        createdAt: user.createdAt,
        lastActiveOn: user.lastActiveOn,
        totalActiveMs,
        wallet: user.wallet,
      },
      ipsSeen: [...ipSet],
      visitorIds: [...visitorIds],
      deviceFingerprints: [...fingerprints],
      sessions,
      telemetryStats: { totalClicks, totalPageViews, totalActiveMs },
      pageDwellStats: routeStats.map((r) => {
        const ms = Number(r.totalActiveMs ?? 0);
        return {
          route: r.route,
          visitCount: r.visitCount,
          totalActiveMs: ms,
          avgDwellMs: r.visitCount > 0 ? Math.round(ms / r.visitCount) : ms,
          maxScrollDepth: r.maxScrollDepth,
          clickCount: r.clickCount,
          lastVisitedAt: r.lastVisitedAt,
        };
      }),
      topClickedElements: elementStats.map((e) => ({
        route: e.route,
        elementId: e.elementId,
        elementTag: e.elementTag,
        label: e.label,
        clickCount: e.clickCount,
        lastClickedAt: e.lastClickedAt,
      })),
      recentSearches: searchEvents.map((s) => {
        const meta = (s.meta as Record<string, unknown> | null) ?? null;
        return {
          id: s.id,
          eventType: s.eventType,
          route: s.route,
          query: typeof meta?.searchQuery === 'string' ? meta.searchQuery : typeof meta?.query === 'string' ? meta.query : s.elementText ?? null,
          tab: typeof meta?.tab === 'string' ? meta.tab : null,
          meta: s.meta,
          createdAt: s.createdAt,
        };
      }),
      petDeliveries,
      petAttributions,
      financialStats: {
        paidOrdersCount: ordersAgg._count,
        totalSpentPaise: ordersAgg._sum.amountPaise ?? 0,
        recentWalletTxns: walletTxns,
        redemptions,
      },
      fraudAlerts,
      psychologyProfile: user.psychologyProfile,
    };
  }

  @Get('user/:userId/journey')
  async userJourney(@Param('userId') userId: string, @Query('limit') limitRaw?: string) {
    const limit = Math.min(200, Math.max(10, Number(limitRaw ?? 100) || 100));
    const [telemetry, reqs, orders, txns, attempts] = await Promise.all([
      this.prisma.userTelemetryEvent.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: limit }),
      this.prisma.requestLog.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: Math.min(50, limit) }),
      this.prisma.order.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 30 }),
      this.prisma.walletTxn.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 30 }),
      this.prisma.attempt.findMany({ where: { userId }, orderBy: { startedAt: 'desc' }, take: 20, select: { id: true, testId: true, status: true, score: true, startedAt: true } }),
    ]);

    const events = [
      ...telemetry.map((e) => ({
        id: e.id,
        userId,
        sessionId: e.sessionId ?? e.visitorId ?? 'web',
        eventType: (e.eventType === 'route_change' ? 'navigation' : e.eventType === 'api_error' ? 'error' : e.eventType) as 'page_view' | 'click' | 'api_call' | 'form_submit' | 'navigation' | 'error' | 'custom',
        route: e.route,
        element: e.elementId || e.elementText || e.elementTag || undefined,
        timestamp: e.createdAt.getTime(),
        ip: e.ip ?? 'unknown',
        userAgent: e.userAgent ?? 'Web',
        deviceFingerprint: e.deviceFingerprint ?? e.visitorId ?? 'cookie',
        metadata: { x: e.x, y: e.y, scrollDepth: e.scrollDepth, visitorId: e.visitorId, ...(e.meta as object | null) },
        riskScore: e.statusCode && e.statusCode >= 400 ? 40 : 5,
      })),
      ...reqs.map((r) => ({
        id: `req-${r.id}`,
        userId,
        sessionId: 'http',
        eventType: (r.responseStatus >= 400 ? 'error' : 'api_call') as 'api_call' | 'error',
        route: `${r.method} ${r.path}`,
        timestamp: r.createdAt.getTime(),
        ip: r.ip || 'unknown',
        userAgent: 'API Client',
        deviceFingerprint: 'http-bearer',
        metadata: { status: r.responseStatus, latencyMs: r.responseTimeMs },
        riskScore: r.responseStatus === 403 || r.responseStatus === 429 ? 65 : r.responseStatus >= 400 ? 25 : 5,
      })),
      ...orders.map((o) => ({
        id: `ord-${o.id}`,
        userId,
        sessionId: 'commerce',
        eventType: 'custom' as const,
        route: `/orders/${o.id}`,
        element: `${o.kind}: ${o.status} (${o.amountPaise}p)`,
        timestamp: o.createdAt.getTime(),
        ip: 'ledger',
        userAgent: o.provider,
        deviceFingerprint: o.receiptNo,
        metadata: { kind: o.kind, status: o.status, amountPaise: o.amountPaise },
        riskScore: o.status === 'FAILED' ? 30 : 0,
      })),
      ...txns.map((t) => ({
        id: `wtxn-${t.id}`,
        userId,
        sessionId: 'wallet',
        eventType: 'custom' as const,
        route: `/wallet/${t.type}`,
        element: t.memo,
        timestamp: t.createdAt.getTime(),
        ip: 'ledger',
        userAgent: t.type,
        deviceFingerprint: `${t.purchasedDelta}/${t.earnedDelta}/${t.heldDelta}`,
        metadata: { type: t.type, purchasedDelta: t.purchasedDelta, earnedDelta: t.earnedDelta, heldDelta: t.heldDelta },
        riskScore: 0,
      })),
      ...attempts.map((a) => ({
        id: `att-${a.id}`,
        userId,
        sessionId: 'exam',
        eventType: 'custom' as const,
        route: `/exam/${a.id}`,
        element: `${a.status} (${a.score ?? 0})`,
        timestamp: a.startedAt.getTime(),
        ip: 'exam-engine',
        userAgent: 'TestAttempt',
        deviceFingerprint: a.testId,
        metadata: { status: a.status, score: a.score },
        riskScore: 0,
      })),
    ]
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, limit);

    return events;
  }

  @Get('sessions')
  async listSessions(
    @Query('userId') userId?: string,
    @Query('ip') ip?: string,
    @Query('includeHttp') includeHttp?: string,
  ) {
    const showHttp = includeHttp === 'true' || includeHttp === '1';
    const sessions = await this.prisma.visitorSession.findMany({
      where: {
        ...(!showHttp ? { source: 'app' } : {}),
        ...(userId ? { userId } : {}),
        ...(ip ? { ip: { contains: ip } } : {}),
      },
      orderBy: { lastSeenAt: 'desc' },
      take: 50,
    });
    return sessions;
  }

  @Get('sessions/:sessionId')
  async getSessionReplay(@Param('sessionId') sessionId: string) {
    const session = await this.prisma.visitorSession.findUnique({ where: { sessionId } });
    if (!session) throw new NotFoundException('Session not found');
    const rawEvents = await this.prisma.userTelemetryEvent.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'asc' },
      take: 300,
    });
    const events = rawEvents.map((e) => ({
      id: e.id,
      userId: e.userId ?? 'anonymous',
      sessionId,
      eventType: (e.eventType === 'route_change' ? 'navigation' : e.eventType) as 'page_view' | 'click' | 'navigation' | 'custom',
      route: e.route,
      element: e.elementId || e.elementText || e.elementTag || undefined,
      timestamp: e.createdAt.getTime(),
      ip: e.ip ?? session.ip,
      userAgent: e.userAgent ?? session.userAgent ?? 'Web',
      deviceFingerprint: e.deviceFingerprint ?? session.visitorId,
      metadata: { x: e.x, y: e.y, scrollDepth: e.scrollDepth, viewportW: e.viewportW, viewportH: e.viewportH },
      riskScore: 0,
    }));
    const pagesVisited = new Set(rawEvents.map((e) => e.route)).size;
    return {
      sessionId,
      userId: session.userId ?? 'anonymous',
      startTime: session.startedAt.getTime(),
      endTime: session.lastSeenAt.getTime(),
      events,
      activeDurationMs: session.activeDurationMs,
      duration:
        session.activeDurationMs > 0
          ? session.activeDurationMs
          : Math.max(session.durationMs, session.lastSeenAt.getTime() - session.startedAt.getTime()),
      pagesVisited,
    };
  }

  @Post('funnel')
  async computeFunnel(@Body(new ZodPipe(funnelQuerySchema)) body: z.infer<typeof funnelQuerySchema>) {
    const since = new Date(Date.now() - body.days * 86_400_000);
    return this.monitoring.computeSequentialFunnel(
      body.steps.map((s) => ({ key: s, label: s })),
      since,
    );
  }

  @Get('funnels')
  async funnels() {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [monetization, tournament, store] = await Promise.all([
      this.monitoring.computeSequentialFunnel(
        [
          { key: 'signup', label: 'Sign Up' },
          { key: 'onboarding', label: 'Onboarded' },
          { key: 'practice', label: 'Attempted Test' },
          { key: 'purchase', label: 'Paid Order' },
        ],
        since,
      ),
      this.monitoring.computeSequentialFunnel(
        [
          { key: 'signup', label: 'Active Students' },
          { key: 'onboarding', label: 'Onboarded' },
          { key: 'contest', label: 'Contest Joined' },
        ],
        since,
      ),
      this.monitoring.computeSequentialFunnel(
        [
          { key: 'store', label: 'Store Visit' },
          { key: 'series_view', label: 'Series Viewed' },
          { key: 'purchase', label: 'Paid Order' },
        ],
        since,
      ),
    ]);

    return [
      { name: 'Signup to Monetization (30d)', ...monetization },
      { name: 'Tournament Conversion (30d)', ...tournament },
      { name: 'Store to Purchase (30d)', ...store },
    ];
  }

  @Get('retention')
  retention(@Query('cohortSize') cohortSize?: string, @Query('periods') periods?: string) {
    return this.monitoring.buildRetentionGrid(
      Math.max(1, Math.min(30, Number(cohortSize ?? 7) || 7)),
      Math.max(1, Math.min(24, Number(periods ?? 8) || 8)),
    );
  }

  @Get('heatmap/:route')
  async heatmap(
    @Param('route') routeParam: string,
    @Query('route') routeQuery?: string,
    @Query('breakpoint') breakpointRaw?: string,
  ) {
    const targetRoute = normalizeTelemetryRoute(routeQuery || routeParam || '/home');
    const breakpoint: 'desktop' | 'mobile' | 'all' =
      breakpointRaw === 'desktop' ? 'desktop' : breakpointRaw === 'mobile' ? 'mobile' : 'all';
    const since = new Date(Date.now() - 30 * 86_400_000);

    const routeFilter: Prisma.UserTelemetryEventWhereInput = {
      OR: [{ route: targetRoute }, { route: { startsWith: `${targetRoute}?` } }],
    };
    const viewportFilter: Prisma.UserTelemetryEventWhereInput =
      breakpoint === 'desktop'
        ? { viewportW: { gte: 768 } }
        : breakpoint === 'mobile'
          ? { viewportW: { gt: 0, lt: 768 } }
          : {};

    const [clickEvents, scrollEvents, statElements] = await Promise.all([
      this.prisma.userTelemetryEvent.findMany({
        where: { ...routeFilter, ...viewportFilter, eventType: 'click', createdAt: { gte: since } },
        select: { x: true, y: true, elementId: true, elementTag: true, elementText: true },
        orderBy: { createdAt: 'desc' },
        take: 5000,
      }),
      this.prisma.userTelemetryEvent.findMany({
        where: { ...routeFilter, ...viewportFilter, scrollDepth: { not: null }, createdAt: { gte: since } },
        select: { scrollDepth: true, visitorId: true, userId: true },
        take: 2000,
      }),
      breakpoint === 'all' ? this.getTopElements(since, targetRoute, 50) : Promise.resolve([]),
    ]);

    const buckets = new Map<string, { x: number; y: number; count: number }>();
    const elementMap = new Map<string, { elementId: string; elementTag: string | null; label: string | null; clicks: number }>();

    for (const c of clickEvents) {
      if (c.x !== null && c.y !== null) {
        const gx = Math.round(c.x / 25) * 25;
        const gy = Math.round(c.y / 25) * 25;
        const key = `${gx}:${gy}`;
        const existing = buckets.get(key) ?? { x: gx, y: gy, count: 0 };
        existing.count += 1;
        buckets.set(key, existing);
      }

      const eid = c.elementId?.trim();
      if (eid) {
        const cur = elementMap.get(eid) ?? {
          elementId: eid,
          elementTag: c.elementTag ?? null,
          label: c.elementText ?? null,
          clicks: 0,
        };
        cur.clicks += 1;
        if (!cur.elementTag && c.elementTag) cur.elementTag = c.elementTag;
        if (!cur.label && c.elementText) cur.label = c.elementText;
        elementMap.set(eid, cur);
      }
    }

    for (const st of statElements) {
      const cur = elementMap.get(st.elementId);
      if (cur) {
        cur.clicks = Math.max(cur.clicks, st.clickCount);
        if (!cur.elementTag && st.elementTag) cur.elementTag = st.elementTag;
        if (!cur.label && st.label) cur.label = st.label;
      } else {
        elementMap.set(st.elementId, {
          elementId: st.elementId,
          elementTag: st.elementTag,
          label: st.label,
          clicks: st.clickCount,
        });
      }
    }

    const depthBuckets = [25, 50, 75, 100].map((depth) => {
      const unique = new Set(
        scrollEvents.filter((s) => (s.scrollDepth ?? 0) >= depth).map((s) => s.userId || s.visitorId || 'anon'),
      );
      return { depth, users: unique.size };
    });

    return {
      route: targetRoute,
      breakpoint,
      clicks: [...buckets.values()].sort((a, b) => b.count - a.count).slice(0, 100),
      scrollDepth: depthBuckets,
      elements: [...elementMap.values()].sort((a, b) => b.clicks - a.clicks).slice(0, 50),
    };
  }

  @Get('features')
  async features(@Query(new ZodPipe(queryWindow)) query: z.infer<typeof queryWindow>) {
    const until = new Date();
    const since = new Date(until.getTime() - query.windowMs);
    return this.monitoring.getFeatureAdoptionWithTrends(since, until);
  }

  @Get('ltv')
  async ltv() {
    const byUser = await this.prisma.order.groupBy({
      by: ['userId'],
      where: { status: 'PAID' },
      _sum: { amountPaise: true },
    });
    const buckets = [
      { range: '₹0 - ₹99', min: 0, max: 9900, users: 0, totalRevenue: 0 },
      { range: '₹100 - ₹499', min: 9901, max: 49900, users: 0, totalRevenue: 0 },
      { range: '₹500 - ₹1999', min: 49901, max: 199900, users: 0, totalRevenue: 0 },
      { range: '₹2000+', min: 199901, max: Number.MAX_SAFE_INTEGER, users: 0, totalRevenue: 0 },
    ];
    for (const u of byUser) {
      const amt = u._sum.amountPaise ?? 0;
      const bucket = buckets.find((b) => amt >= b.min && amt <= b.max);
      if (bucket) {
        bucket.users += 1;
        bucket.totalRevenue += amt;
      }
    }
    return buckets.map((b) => ({
      range: b.range,
      users: b.users,
      avgLTV: b.users > 0 ? Math.round(b.totalRevenue / b.users) : 0,
      totalRevenue: b.totalRevenue,
    }));
  }
}
