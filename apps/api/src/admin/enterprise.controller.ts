import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { customDashboardSchema, dashboardWidgetSchema, Permission } from '@testwise/shared';
import { z } from 'zod';
import { AdminActor, AdminAuthGuard, RequirePermission } from '../common/auth.guards';
import { AuditService, type AuditActor } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';
import { runtimeMetrics } from '../common/runtime-metrics';
import { ZodPipe } from '../common/zod.pipe';
import { MonitoringService } from './services';

export const monitoringQuery = z.object({
  windowMs: z.coerce.number().int().min(1000).max(31 * 86400000).default(3600000),
  path: z.string().max(300).optional(),
}).strict();
type MonitoringQuery = z.infer<typeof monitoringQuery>;

@Controller('v1/admin/enterprise/monitoring')
@UseGuards(AdminAuthGuard)
@RequirePermission(Permission.MONITORING_READ)
export class EnterpriseMonitoringController {
  constructor(
    private readonly monitoring: MonitoringService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get('latency')
  latency(@Query(new ZodPipe(monitoringQuery)) query: MonitoringQuery) {
    const until = new Date();
    return this.monitoring.getLatencyPercentiles(new Date(+until - query.windowMs), until, query);
  }

  @Get('error-rate')
  errors(@Query(new ZodPipe(monitoringQuery)) query: MonitoringQuery) {
    const until = new Date();
    return this.monitoring.getErrorRate(new Date(+until - query.windowMs), until, query);
  }

  @Get('dependencies')
  dependencies() { return this.monitoring.checkDependencies(); }

  @Get('runtime')
  runtime() { return runtimeMetrics.snapshot(); }

  @Get('throughput')
  async throughput(@Query(new ZodPipe(monitoringQuery)) query: MonitoringQuery) {
    const until = new Date();
    const rows = await this.prisma.requestLog.groupBy({
      by: ['path'],
      where: { createdAt: { gte: new Date(+until - query.windowMs), lte: until }, ...(query.path ? { path: { contains: query.path } } : {}) },
      _count: true,
    });
    const count = rows.reduce((sum, row) => sum + row._count, 0);
    return { rpm: count * 60000 / query.windowMs, rps: count * 1000 / query.windowMs,
      byPath: Object.fromEntries(rows.map(row => [row.path, row._count])) };
  }

  @Get('live')
  async live() {
    const until = new Date();
    const since = new Date(+until - 60000);
    const [errors, latency, endpoints, users] = await Promise.all([
      this.monitoring.getErrorRate(since, until),
      this.monitoring.getLatencyPercentiles(since, until),
      this.prisma.requestLog.groupBy({ by: ['path'], where: { createdAt: { gte: since, lte: until } }, _count: true, _avg: { responseTimeMs: true }, orderBy: { _count: { path: 'desc' } }, take: 20 }),
      this.prisma.requestLog.groupBy({ by: ['userId'], where: { createdAt: { gte: since, lte: until }, userId: { not: null } } }),
    ]);
    return { rps: errors.totalRequests / 60, latencyP99: latency.p99, errorRate: errors.errorRate, activeUsers: users.length,
      topEndpoints: endpoints.map(row => ({ path: row.path, count: row._count, avgLatency: row._avg.responseTimeMs ?? 0 })) };
  }

  @Get('business')
  business(@Query(new ZodPipe(monitoringQuery)) query: MonitoringQuery) {
    const until = new Date();
    return this.monitoring.getBusinessMetrics(new Date(+until - query.windowMs), until);
  }

  @Get('slos')
  slos() {
    return this.monitoring.getSLOs();
  }

  @Get('dashboards')
  async listDashboards() {
    const [dashboards, widgets] = await Promise.all([
      this.prisma.customDashboard.findMany({ take: 100, orderBy: { createdAt: 'desc' } }),
      this.prisma.dashboardWidget.findMany({ take: 500, orderBy: { createdAt: 'asc' } }),
    ]);
    const widgetsByDashboard = new Map<string, typeof widgets>();
    for (const w of widgets) {
      const bucket = widgetsByDashboard.get(w.dashboardId);
      if (bucket) bucket.push(w);
      else widgetsByDashboard.set(w.dashboardId, [w]);
    }
    return dashboards.map((d) => ({
      ...d,
      widgets: widgetsByDashboard.get(d.id) ?? [],
    }));
  }

  @Post('dashboards')
  @RequirePermission(Permission.MONITORING_WRITE)
  async createDashboard(
    @Body(new ZodPipe(customDashboardSchema)) body: z.infer<typeof customDashboardSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const created = await this.prisma.$transaction(async (tx) => {
      if (body.isDefault) {
        await tx.customDashboard.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
      }
      const record = await tx.customDashboard.create({
        data: {
          name: body.name,
          description: body.description ?? '',
          widgets: [],
          createdBy: actor.id ?? 'admin',
          isDefault: body.isDefault,
        },
      });
      await this.audit.log(
        actor,
        { action: 'monitoring.dashboard_create', entityType: 'CustomDashboard', entityId: record.id, after: record },
        tx,
      );
      return record;
    });
    return { ...created, widgets: [] };
  }

  @Delete('dashboards/:id')
  @RequirePermission(Permission.MONITORING_WRITE)
  async deleteDashboard(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    const before = await this.prisma.customDashboard.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Dashboard not found');
    await this.prisma.$transaction(async (tx) => {
      await tx.dashboardWidget.deleteMany({ where: { dashboardId: id } });
      await tx.customDashboard.delete({ where: { id } });
      await this.audit.log(
        actor,
        { action: 'monitoring.dashboard_delete', entityType: 'CustomDashboard', entityId: id, before },
        tx,
      );
    });
    return { ok: true };
  }

  @Get('widgets')
  listWidgets() {
    return this.monitoring.listWidgets();
  }

  @Post('widgets')
  @RequirePermission(Permission.MONITORING_WRITE)
  async createWidget(
    @Body(new ZodPipe(dashboardWidgetSchema)) body: z.infer<typeof dashboardWidgetSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const dashboardId =
      body.dashboardId ||
      (await this.prisma.customDashboard.findFirst({ where: { isDefault: true }, select: { id: true } }))?.id ||
      'default';
    const created = await this.monitoring.createWidget({
      dashboardId,
      type: body.type,
      title: body.title,
      query: body.query,
      visualization: body.config ?? {},
      position: body.position,
    });
    await this.audit.log(actor, {
      action: 'monitoring.widget_create',
      entityType: 'DashboardWidget',
      entityId: created.id,
      after: created,
    });
    return created;
  }

  @Patch('widgets/:id')
  @RequirePermission(Permission.MONITORING_WRITE)
  async updateWidget(
    @Param('id') id: string,
    @Body(new ZodPipe(dashboardWidgetSchema.partial())) body: Partial<z.infer<typeof dashboardWidgetSchema>>,
    @AdminActor() actor: AuditActor,
  ) {
    const before = await this.prisma.dashboardWidget.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Dashboard widget not found');
    const updated = await this.monitoring.updateWidget(id, {
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.type !== undefined ? { type: body.type } : {}),
      ...(body.query !== undefined ? { query: body.query } : {}),
      ...(body.config !== undefined ? { visualization: body.config } : {}),
      ...(body.position !== undefined ? { position: body.position } : {}),
    });
    await this.audit.log(actor, {
      action: 'monitoring.widget_update',
      entityType: 'DashboardWidget',
      entityId: id,
      before,
      after: updated,
    });
    return updated;
  }

  @Delete('widgets/:id')
  @RequirePermission(Permission.MONITORING_WRITE)
  async deleteWidget(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    const before = await this.prisma.dashboardWidget.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Dashboard widget not found');
    await this.monitoring.deleteWidget(id);
    await this.audit.log(actor, {
      action: 'monitoring.widget_delete',
      entityType: 'DashboardWidget',
      entityId: id,
      before,
    });
    return { ok: true };
  }
}
