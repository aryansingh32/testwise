import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AdminUser, Prisma } from '@prisma/client';
import {
  adminCreateSchema,
  adminLoginSchema,
  Permission,
  refreshSchema,
  ROLE_PERMISSIONS,
  userStatusSchema,
  type LoginInput,
} from '@testwise/shared';
import * as bcrypt from 'bcrypt';
import { parsePaging } from '../common/pagination';
import { RedisService } from '../common/redis.service';
import { z } from 'zod';
import { AdminActor, AdminAuthGuard, CurrentAdmin, RequirePermission } from '../common/auth.guards';
import { AuditService, type AuditActor } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';
import { TokensService } from '../common/tokens.service';
import { ZodPipe } from '../common/zod.pipe';
import { NotificationsService } from '../notifications/notifications.service';

const adminUpdateSchema = z
  .object({
    active: z.boolean().optional(),
    role: z.string().min(1).max(40).optional(),
  })
  .strict();

const clientTelemetrySchema = z
  .object({
    kind: z.enum(['ui_error', 'api_error', 'config_conflict', 'validation']),
    route: z.string().min(1).max(160),
    action: z.string().max(120).optional(),
    status: z.number().int().min(0).max(599).optional(),
    requestId: z.string().max(80).optional(),
    message: z.string().min(1).max(400),
    details: z.array(z.string().max(200)).max(12).optional(),
  })
  .strict();

const publicAdmin = (a: AdminUser) => ({
  id: a.id,
  email: a.email,
  name: a.name,
  role: a.role,
  active: a.active,
  lastLoginAt: a.lastLoginAt,
  createdAt: a.createdAt,
  permissions: ROLE_PERMISSIONS[a.role],
});

const paging = (page?: string, pageSize?: string) => parsePaging(page, pageSize);

/**
 * Temporary admin auth (email + password). MFA will be enforced when
 * Firebase Identity Platform is connected.
 */
const DUMMY_ADMIN_HASH = bcrypt.hash('timing-equaliser', 12);

@Controller('v1/admin/auth')
export class AdminAuthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokensService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
  ) {}

  @Post('login')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async login(@Body(new ZodPipe(adminLoginSchema)) body: LoginInput) {
    const failKey = `admin-login-fail:${body.email}`;
    if ((await this.redis.counter(failKey)) >= 5) {
      throw new HttpException('Too many failed sign-in attempts. Try again in 15 minutes.', HttpStatus.TOO_MANY_REQUESTS);
    }
    const admin = await this.prisma.adminUser.findUnique({ where: { email: body.email } });
    // One bcrypt compare either way, so an unknown address takes as long as a wrong password.
    const passwordOk = await bcrypt.compare(body.password, admin?.passwordHash ?? (await DUMMY_ADMIN_HASH));
    if (!admin || !admin.active || !passwordOk) {
      await this.redis.incr(failKey, 15 * 60);
      await this.audit.log({ type: 'SYSTEM' }, { action: 'admin.login_failed', entityType: 'AdminUser', meta: { email: body.email } });
      throw new UnauthorizedException('Incorrect email or password');
    }
    await this.redis.resetCounter(failKey);
    const updated = await this.prisma.adminUser.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } });
    await this.audit.log({ type: 'ADMIN', id: admin.id }, { action: 'admin.login', entityType: 'AdminUser', entityId: admin.id });
    return { ...(await this.tokens.issue('ADMIN', admin.id, admin.role)), admin: publicAdmin(updated) };
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(@Body(new ZodPipe(refreshSchema)) body: { refreshToken: string }) {
    const { subjectId } = await this.tokens.rotate('ADMIN', body.refreshToken);
    const admin = await this.prisma.adminUser.findUnique({ where: { id: subjectId } });
    if (!admin?.active) throw new UnauthorizedException('Admin account disabled');
    return { ...(await this.tokens.issue('ADMIN', admin.id, admin.role)), admin: publicAdmin(admin) };
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Body(new ZodPipe(refreshSchema)) body: { refreshToken: string }) {
    await this.tokens.revoke(body.refreshToken);
  }

  @Get('me')
  @UseGuards(AdminAuthGuard)
  me(@CurrentAdmin() admin: AdminUser) {
    return publicAdmin(admin);
  }
}

@Controller('v1/admin')
@UseGuards(AdminAuthGuard)
export class AdminController {
  private readonly logger = new Logger(AdminController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokensService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly redis: RedisService,
  ) {}

  // ----- Dashboard

  @Get('dashboard')
  @RequirePermission(Permission.DASHBOARD_VIEW)
  async dashboard() {
    const since = new Date(Date.now() - 7 * 86_400_000);
    const [users, newUsers, onboarded, questionsByStatus, tournamentsByStatus, registrations, banners] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { createdAt: { gte: since } } }),
      this.prisma.user.count({ where: { onboardedAt: { not: null } } }),
      this.prisma.question.groupBy({ by: ['status'], _count: true }),
      this.prisma.tournament.groupBy({ by: ['status'], _count: true }),
      this.prisma.registration.count({ where: { status: 'CONFIRMED' } }),
      this.prisma.banner.count({ where: { active: true } }),
    ]);
    const upcoming = await this.prisma.tournament.findMany({
      where: { status: { in: ['SCHEDULED', 'REG_OPEN', 'REG_CLOSED', 'LIVE'] } },
      orderBy: { startsAt: 'asc' },
      take: 5,
      select: { id: true, titleEn: true, status: true, startsAt: true, maxParticipants: true, _count: { select: { registrations: true } } },
    });
    const [revenue, pendingRefunds, openTickets, liveAttempts, ordersToday] = await Promise.all([
      this.prisma.ledgerEntry.aggregate({ where: { account: 'PLATFORM_REVENUE' }, _sum: { creditPaise: true, debitPaise: true } }),
      this.prisma.refund.count({ where: { status: { in: ['REQUESTED', 'APPROVED'] } } }),
      this.prisma.supportTicket.count({ where: { status: 'OPEN' } }),
      this.prisma.attempt.count({ where: { status: 'IN_PROGRESS' } }),
      this.prisma.order.count({ where: { status: 'PAID', paidAt: { gte: new Date(Date.now() - 86_400_000) } } }),
    ]);
    const [openFlags, pendingRedemptions, publishedTests, publishedSeries, publishEligibleQuestions, approvedByExam, exams] = await Promise.all([
      this.prisma.proctorFlag.count({ where: { status: 'OPEN' } }),
      this.prisma.redemption.count({ where: { status: 'PENDING' } }),
      this.prisma.test.count({ where: { status: 'PUBLISHED' } }),
      this.prisma.testSeries.count({ where: { status: 'PUBLISHED' } }),
      this.prisma.question.count({ where: { status: 'APPROVED', publishEligible: true } }),
      this.prisma.question.groupBy({ by: ['examId'], where: { status: 'APPROVED' }, _count: true }),
      this.prisma.exam.findMany({ select: { id: true, nameEn: true, category: true } }),
    ]);
    const examName = new Map(exams.map((e) => [e.id, e]));
    return {
      needsAttention: { openProctorFlags: openFlags, pendingRedemptions },
      content: {
        publishedTests,
        publishedSeries,
        publishEligibleQuestions,
        approvedByExam: approvedByExam
          .map((g) => ({ examId: g.examId, name: g.examId ? examName.get(g.examId)?.nameEn ?? 'Unknown' : 'No exam', category: g.examId ? examName.get(g.examId)?.category ?? null : null, count: g._count }))
          .sort((a, b) => b.count - a.count),
      },
      finance: { netRevenuePaise: (revenue._sum.creditPaise ?? 0) - (revenue._sum.debitPaise ?? 0), pendingRefunds, ordersLast24h: ordersToday },
      support: { openTickets },
      liveAttempts,
      users: { total: users, newLast7Days: newUsers, onboarded },
      questions: Object.fromEntries(questionsByStatus.map((q) => [q.status, q._count])),
      tournaments: Object.fromEntries(tournamentsByStatus.map((t) => [t.status, t._count])),
      confirmedRegistrations: registrations,
      activeBanners: banners,
      upcoming,
    };
  }

  // ----- Admin users

  @Get('admins')
  @RequirePermission(Permission.ADMINS_MANAGE)
  async listAdmins() {
    const admins = await this.prisma.adminUser.findMany({ orderBy: { createdAt: 'asc' } });
    return admins.map(publicAdmin);
  }

  @Post('admins')
  @RequirePermission(Permission.ADMINS_MANAGE)
  async createAdmin(@Body(new ZodPipe(adminCreateSchema)) body: z.infer<typeof adminCreateSchema>, @AdminActor() actor: AuditActor) {
    if (await this.prisma.adminUser.findUnique({ where: { email: body.email } })) {
      throw new ConflictException('An admin with this email already exists');
    }
    const admin = await this.prisma.adminUser.create({
      data: { email: body.email, name: body.name, role: body.role, passwordHash: await bcrypt.hash(body.password, 12) },
    });
    await this.audit.log(actor, { action: 'admin.create', entityType: 'AdminUser', entityId: admin.id, after: publicAdmin(admin) });
    return publicAdmin(admin);
  }

  @Patch('admins/:id')
  @RequirePermission(Permission.ADMINS_MANAGE)
  async updateAdmin(
    @Param('id') id: string,
    @Body(new ZodPipe(adminUpdateSchema)) body: { active?: boolean; role?: string },
    @CurrentAdmin() me: AdminUser,
    @AdminActor() actor: AuditActor,
  ) {
    if (id === me.id) throw new ForbiddenException('You cannot change your own role or status');
    const before = await this.prisma.adminUser.findUnique({ where: { id } });
    if (!before) throw new NotFoundException();
    const data: Prisma.AdminUserUpdateInput = {};
    if (typeof body.active === 'boolean') data.active = body.active;
    if (body.role) {
      if (!Object.hasOwn(ROLE_PERMISSIONS, body.role)) throw new BadRequestException('Unknown role');
      data.role = body.role as AdminUser['role'];
    }
    const after = await this.prisma.adminUser.update({ where: { id }, data });
    if (data.active === false) await this.tokens.revokeAll('ADMIN', id);
    await this.audit.log(actor, { action: 'admin.update', entityType: 'AdminUser', entityId: id, before: publicAdmin(before), after: publicAdmin(after) });
    return publicAdmin(after);
  }

  // ----- Students

  @Get('users')
  @RequirePermission(Permission.USERS_READ)
  async listUsers(@Query('q') q?: string, @Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    const pg = paging(page, pageSize);
    const where: Prisma.UserWhereInput = q
      ? { OR: [{ email: { contains: q, mode: 'insensitive' } }, { displayName: { contains: q, mode: 'insensitive' } }, { id: q }] }
      : {};
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: pg.skip,
        take: pg.take,
        select: {
          id: true, email: true, displayName: true, audience: true, classLevel: true, language: true,
          status: true, authProvider: true, onboardedAt: true, createdAt: true, streakDays: true,
        },
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total, page: pg.page, pageSize: pg.pageSize };
  }

  @Get('users/:id')
  @RequirePermission(Permission.USERS_READ)
  async getUser(@Param('id') id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: { exams: { include: { exam: true } }, registrations: { include: { tournament: { select: { titleEn: true, slug: true } } } } },
    });
    if (!user) throw new NotFoundException();
    const { passwordHash: _ph, ...safe } = user;
    const [
      audit,
      attempts,
      orders,
      enrollments,
      tickets,
      wallet,
      walletTxns,
      redemptions,
      allVisitorSessions,
      recentRequestIps,
      totalClicks,
      totalPageViews,
      recentEvents,
      fraudAlerts,
      psychologyProfile,
      routeStats,
      elementStats,
      petPreference,
      petState,
      petDeliveries,
      petAttributions,
    ] = await Promise.all([
      this.prisma.auditEvent.findMany({ where: { entityType: 'User', entityId: id }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.attempt.findMany({
        where: { userId: id }, orderBy: { startedAt: 'desc' }, take: 30,
        select: { id: true, status: true, score: true, maxScore: true, accuracy: true, startedAt: true, submittedAt: true, test: { select: { titleEn: true } }, tournament: { select: { titleEn: true } }, _count: { select: { events: true } } },
      }),
      this.prisma.order.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 30, select: { id: true, receiptNo: true, descriptionEn: true, amountPaise: true, status: true, createdAt: true } }),
      this.prisma.enrollment.findMany({ where: { userId: id }, include: { series: { select: { titleEn: true } } } }),
      this.prisma.supportTicket.findMany({ where: { userId: id }, orderBy: { updatedAt: 'desc' }, take: 20, select: { id: true, subject: true, category: true, status: true } }),
      this.prisma.wallet.findUnique({ where: { userId: id } }),
      this.prisma.walletTxn.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.redemption.findMany({
        where: { userId: id },
        orderBy: { createdAt: 'desc' },
        take: 30,
        include: { reward: { select: { titleEn: true } } },
      }),
      this.prisma.visitorSession.findMany({ where: { userId: id }, orderBy: { lastSeenAt: 'desc' }, take: 50 }),
      this.prisma.requestLog.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 50, select: { ip: true } }),
      this.prisma.userTelemetryEvent.count({ where: { userId: id, eventType: 'click' } }),
      this.prisma.userTelemetryEvent.count({ where: { userId: id, eventType: { in: ['page_view', 'route_change'] } } }),
      this.prisma.userTelemetryEvent.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 40 }),
      this.prisma.fraudAlert.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 20 }),
      this.prisma.userPsychologyProfile.findUnique({ where: { userId: id } }),
      this.prisma.userRouteStat?.findMany
        ? this.prisma.userRouteStat.findMany({ where: { userId: id }, orderBy: { totalActiveMs: 'desc' }, take: 50 })
        : Promise.resolve([]),
      this.prisma.userElementStat?.findMany
        ? this.prisma.userElementStat.findMany({ where: { userId: id }, orderBy: { clickCount: 'desc' }, take: 30 })
        : Promise.resolve([]),
      this.prisma.petPreference?.findUnique ? this.prisma.petPreference.findUnique({ where: { userId: id } }) : Promise.resolve(null),
      this.prisma.petState?.findUnique ? this.prisma.petState.findUnique({ where: { userId: id } }) : Promise.resolve(null),
      this.prisma.petDelivery?.findMany
        ? this.prisma.petDelivery.findMany({ where: { userId: id }, orderBy: { shownAt: 'desc' }, take: 20 })
        : Promise.resolve([]),
      this.prisma.petAttribution?.findMany
        ? this.prisma.petAttribution.findMany({ where: { userId: id }, orderBy: { attributedAt: 'desc' }, take: 20 })
        : Promise.resolve([]),
    ]);

    const ipSet = new Set<string>();
    for (const s of allVisitorSessions) {
      if (s.ip) ipSet.add(s.ip);
      const extraIps = (s.meta as { ips?: unknown } | null)?.ips;
      if (Array.isArray(extraIps)) {
        for (const ip of extraIps) {
          if (typeof ip === 'string' && ip) ipSet.add(ip);
        }
      }
    }
    for (const row of recentRequestIps) {
      if (row.ip) ipSet.add(row.ip);
    }

    const totalActiveMs = Number(user.totalActiveMs ?? 0);
    const visitorSessions = allVisitorSessions.filter((s) => s.source !== 'http').slice(0, 30);

    return {
      ...safe,
      totalActiveMs,
      audit,
      attempts,
      orders,
      enrollments,
      tickets,
      wallet,
      walletTxns,
      redemptions,
      visitorSessions,
      ipsSeen: [...ipSet],
      telemetrySummary: {
        totalClicks,
        totalPageViews,
        totalActiveMs,
        recentEvents,
      },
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
      fraudAlerts,
      psychologyProfile,
      petSummary: {
        preference: petPreference ?? null,
        state: petState ?? null,
        deliveriesCount: petDeliveries.length,
        clicksCount: petDeliveries.filter((d) => Boolean(d.clickedAt)).length,
        dismissalsCount: petDeliveries.filter((d) => Boolean(d.dismissedAt)).length,
        attributionsCount: petAttributions.length,
        attributedGrossPaise: petAttributions.reduce((sum, a) => sum + (a.grossPaise ?? 0), 0),
        attributedCoins: petAttributions.reduce((sum, a) => sum + (a.coinAmount ?? 0), 0),
        recentDeliveries: petDeliveries,
        recentAttributions: petAttributions,
      },
    };
  }

  @Patch('users/:id/status')
  @RequirePermission(Permission.USERS_WRITE)
  async setUserStatus(
    @Param('id') id: string,
    @Body(new ZodPipe(userStatusSchema)) body: z.infer<typeof userStatusSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const before = await this.prisma.user.findUnique({ where: { id }, select: { status: true } });
    if (!before) throw new NotFoundException();
    const after = await this.prisma.user.update({ where: { id }, data: { status: body.status }, select: { id: true, status: true } });
    if (body.status === 'SUSPENDED') {
      await this.tokens.revokeAll('USER', id);
      await this.redis.setJson(`revoked:user:${id}`, { at: Date.now() }, 30);
      await this.redis.publish('user:invalidated', { userId: id });
    } else {
      await this.redis.del(`revoked:user:${id}`);
      await this.redis.publish('user:invalidated', { userId: id });
    }
    await this.notifications.event(body.status === 'SUSPENDED' ? 'ACCOUNT_SUSPENDED' : 'ACCOUNT_REINSTATED', id, { reason: body.reason });
    await this.audit.log(actor, { action: `user.${body.status.toLowerCase()}`, entityType: 'User', entityId: id, before, after, meta: { reason: body.reason } });
    return after;
  }

  // ----- Audit log & Admin diagnostics

  @Post('client-telemetry')
  @HttpCode(202)
  @RequirePermission(Permission.DASHBOARD_VIEW)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async recordClientTelemetry(
    @Body(new ZodPipe(clientTelemetrySchema)) body: z.infer<typeof clientTelemetrySchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const cleanRoute = body.route.split('?')[0].slice(0, 160);
    this.logger.warn(
      `Admin client ${body.kind} route=${cleanRoute} action=${body.action ?? '-'} status=${body.status ?? '-'} reqId=${body.requestId ?? '-'}: ${body.message}`,
    );
    if (body.kind === 'ui_error' || body.kind === 'config_conflict' || (body.status ?? 0) >= 500) {
      await this.audit.log(actor, {
        action: `admin.${body.kind}`,
        entityType: 'ClientDiagnostic',
        entityId: body.requestId ?? cleanRoute,
        meta: {
          route: cleanRoute,
          action: body.action ?? null,
          status: body.status ?? null,
          message: body.message,
          details: body.details ?? [],
        },
      });
    }
    return { accepted: true };
  }

  @Get('audit')
  @RequirePermission(Permission.AUDIT_READ)
  async auditLog(
    @Query('entityType') entityType?: string,
    @Query('entityId') entityId?: string,
    @Query('actorId') actorId?: string,
    @Query('action') action?: string,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const pg = paging(page, pageSize);
    const trimmedQ = q?.trim();
    const where: Prisma.AuditEventWhereInput = {
      ...(entityType && { entityType }),
      ...(entityId && { entityId }),
      ...(actorId && { actorId }),
      ...(action && { action }),
      ...(trimmedQ && {
        OR: [
          { action: { contains: trimmedQ, mode: 'insensitive' } },
          { entityType: { contains: trimmedQ, mode: 'insensitive' } },
          { entityId: { contains: trimmedQ, mode: 'insensitive' } },
        ],
      }),
    };
    const [items, total] = await Promise.all([
      this.prisma.auditEvent.findMany({ where, orderBy: { createdAt: 'desc' }, skip: pg.skip, take: pg.take }),
      this.prisma.auditEvent.count({ where }),
    ]);
    const adminIds = [...new Set(items.filter((i) => i.actorType === 'ADMIN' && i.actorId).map((i) => i.actorId!))];
    const admins = await this.prisma.adminUser.findMany({ where: { id: { in: adminIds } }, select: { id: true, name: true, email: true } });
    const byId = new Map(admins.map((a) => [a.id, a]));
    return {
      items: items.map((i) => ({ ...i, actor: i.actorId ? byId.get(i.actorId) ?? null : null })),
      total,
      page: pg.page,
      pageSize: pg.pageSize,
    };
  }
}
