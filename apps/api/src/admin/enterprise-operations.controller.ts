import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { IncidentSeverity, IncidentSource, IncidentStatus, IncidentType, Prisma } from '@prisma/client';
import {
  alertRuleSchema,
  maintenanceWindowSchema,
  Permission,
  postMortemSchema,
  runbookSchema,
  type ABExperiment,
} from '@testwise/shared';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { AppConfigService } from '../app-config/app-config.service';
import { AdminActor, AdminAuthGuard, RequirePermission } from '../common/auth.guards';
import { AuditService, type AuditActor } from '../common/audit.service';
import { parsePaging } from '../common/pagination';
import { PrismaService } from '../common/prisma.service';
import { ZodPipe } from '../common/zod.pipe';
import { SecurityEnforcerMiddleware } from './security-enforcer.middleware';
import { MonitoringService } from './services';

const incidentInput = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(2000),
  severity: z.nativeEnum(IncidentSeverity),
  type: z.nativeEnum(IncidentType),
  affectedServices: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
}).strict();

const incidentUpdate = z.object({ status: z.nativeEnum(IncidentStatus) }).strict();

const incidentCommentSchema = z.object({
  comment: z.string().trim().min(1).max(2000),
}).strict();

const runbookStepExecSchema = z.object({
  stepIndex: z.number().int().min(0).max(100).optional(),
  step: z.number().int().min(0).max(100).optional(),
  order: z.number().int().min(1).max(100).optional(),
  stepId: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(1000).optional(),
  completed: z.boolean().optional(),
  status: z.enum(['completed', 'failed']).default('completed'),
}).strict();

const incidentFilters = z.object({
  page: z.string().optional(),
  pageSize: z.string().optional(),
  status: z.union([z.nativeEnum(IncidentStatus), z.literal('')]).optional(),
  severity: z.union([z.nativeEnum(IncidentSeverity), z.literal('')]).optional(),
  type: z.union([z.nativeEnum(IncidentType), z.literal('')]).optional(),
  search: z.string().max(200).optional(),
}).strict();

const postMortemPatchSchema = postMortemSchema
  .omit({ incidentId: true })
  .extend({
    impact: z.union([z.string().trim().min(1).max(5000), z.record(z.string(), z.unknown())]).optional(),
    lessonsLearned: z.union([z.array(z.string().trim().max(500)), z.string().trim().max(5000)]).optional(),
    reviewedBy: z.string().trim().max(120).optional().nullable(),
    contributingFactors: z.array(z.string().trim().max(500)).optional(),
  })
  .partial();

const SEVERITY_MAP: Record<string, IncidentSeverity> = {
  SEV1: IncidentSeverity.SEV1,
  SEV2: IncidentSeverity.SEV2,
  SEV3: IncidentSeverity.SEV3,
  SEV4: IncidentSeverity.SEV4,
  critical: IncidentSeverity.SEV1,
  high: IncidentSeverity.SEV2,
  medium: IncidentSeverity.SEV3,
  low: IncidentSeverity.SEV4,
};

const ACTIVE_MAINTENANCE_STATUSES = new Set(['active', 'in_progress']);
const ENDED_MAINTENANCE_STATUSES = new Set(['completed', 'cancelled']);

function compareMetric(value: number, condition: string, threshold: number): boolean {
  switch (condition) {
    case 'gt': return value > threshold;
    case 'gte': return value >= threshold;
    case 'lt': return value < threshold;
    case 'lte': return value <= threshold;
    case 'eq': return value === threshold;
    case 'ne': return value !== threshold;
    default: return false;
  }
}

function toImpactJson(raw: unknown, affectedUsers = 0): Prisma.InputJsonValue {
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object') return parsed as Prisma.InputJsonValue;
    } catch {
      // Plain text summary rather than JSON payload.
    }
    return { summary: raw, usersAffected: affectedUsers, durationMinutes: 0, revenueImpactPaise: 0, dataLoss: false };
  }
  if (raw && typeof raw === 'object') return raw as Prisma.InputJsonValue;
  return { summary: '', usersAffected: affectedUsers, durationMinutes: 0, revenueImpactPaise: 0, dataLoss: false };
}

function toLessonsText(raw: string[] | string | undefined): string {
  if (Array.isArray(raw)) return raw.join('\n');
  return typeof raw === 'string' ? raw : '';
}

function normalizeActionItems(items: Array<Record<string, unknown>>): Prisma.InputJsonValue {
  return items.map((item, idx) => ({
    id: typeof item.id === 'string' && item.id ? item.id : `action-${idx + 1}`,
    description: typeof item.description === 'string' ? item.description : String(item.title ?? ''),
    owner: typeof item.owner === 'string' ? item.owner : 'admin',
    dueDate: typeof item.dueDate === 'string' ? item.dueDate : new Date(Date.now() + 7 * 86_400_000).toISOString(),
    status: typeof item.status === 'string' ? item.status : 'open',
    priority: typeof item.priority === 'string' ? item.priority : 'P2',
  })) as Prisma.InputJsonValue;
}

function twoProportionPValue(c1: number, n1: number, c2: number, n2: number): number {
  if (n1 <= 0 || n2 <= 0) return 1;
  const p1 = c1 / n1;
  const p2 = c2 / n2;
  const pPool = (c1 + c2) / (n1 + n2);
  const se = Math.sqrt(Math.max(1e-12, pPool * (1 - pPool) * (1 / n1 + 1 / n2)));
  const zScore = Math.abs(p2 - p1) / se;
  const x = zScore / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erfc =
    t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-x * x);
  return Math.min(1, Math.max(0, Number(erfc.toFixed(4))));
}

function mapExperimentStatus(status?: string): 'running' | 'completed' | 'paused' {
  if (status === 'RUNNING') return 'running';
  if (status === 'COMPLETED' || status === 'ARCHIVED') return 'completed';
  return 'paused';
}

@Controller('v1/admin/enterprise')
@UseGuards(AdminAuthGuard)
export class EnterpriseOperationsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly monitoring: MonitoringService,
    private readonly enforcer: SecurityEnforcerMiddleware,
    private readonly appConfig: AppConfigService,
  ) {}

  // ----- Runbooks

  @Get('incidents/runbooks')
  @RequirePermission(Permission.INCIDENTS_READ)
  runbooks() {
    return this.prisma.runbook.findMany({ take: 100, orderBy: { name: 'asc' } });
  }

  @Post('incidents/runbooks')
  @RequirePermission(Permission.INCIDENTS_WRITE)
  async createRunbook(
    @Body(new ZodPipe(runbookSchema)) body: z.infer<typeof runbookSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const record = await this.prisma.runbook.create({
      data: {
        name: body.name,
        description: body.description,
        triggerConditions: body.triggerConditions ?? body.triggers ?? [],
        steps: body.steps as Prisma.InputJsonValue,
        createdBy: actor.id ?? 'admin',
      },
    });
    await this.audit.log(actor, { action: 'runbook.create', entityType: 'Runbook', entityId: record.id, after: record });
    return record;
  }

  @Patch('incidents/runbooks/:id')
  @RequirePermission(Permission.INCIDENTS_WRITE)
  async updateRunbook(
    @Param('id') id: string,
    @Body(new ZodPipe(runbookSchema.partial())) body: Partial<z.infer<typeof runbookSchema>>,
    @AdminActor() actor: AuditActor,
  ) {
    const before = await this.prisma.runbook.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Runbook not found');
    const triggers = body.triggerConditions ?? body.triggers;
    const after = await this.prisma.runbook.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(triggers !== undefined ? { triggerConditions: triggers } : {}),
        ...(body.steps !== undefined ? { steps: body.steps as Prisma.InputJsonValue } : {}),
      },
    });
    await this.audit.log(actor, { action: 'runbook.update', entityType: 'Runbook', entityId: id, before, after });
    return after;
  }

  @Delete('incidents/runbooks/:id')
  @RequirePermission(Permission.INCIDENTS_WRITE)
  async deleteRunbook(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    const before = await this.prisma.runbook.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Runbook not found');
    await this.prisma.runbook.delete({ where: { id } });
    await this.audit.log(actor, { action: 'runbook.delete', entityType: 'Runbook', entityId: id, before });
    return { ok: true };
  }

  // ----- Maintenance Windows

  @Get('incidents/maintenance')
  @RequirePermission(Permission.INCIDENTS_READ)
  maintenance() {
    return this.prisma.maintenanceWindow.findMany({ take: 100, orderBy: { scheduledStart: 'desc' } });
  }

  @Get('incidents/maintenance/active')
  @RequirePermission(Permission.INCIDENTS_READ)
  activeMaintenance() {
    return this.prisma.maintenanceWindow.findFirst({
      where: { status: { in: ['active', 'in_progress'] }, actualEnd: null },
      orderBy: { scheduledStart: 'desc' },
    });
  }

  @Post('incidents/maintenance')
  @RequirePermission(Permission.INCIDENTS_WRITE)
  async createMaintenance(
    @Body(new ZodPipe(maintenanceWindowSchema)) body: z.infer<typeof maintenanceWindowSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const name = (body.name || body.title || '').trim();
    if (!name) throw new BadRequestException('Maintenance window name is required');
    const scheduledStart = new Date(body.scheduledStart || body.startsAt || Date.now());
    const scheduledEnd = new Date(body.scheduledEnd || body.endsAt || scheduledStart.getTime() + 3_600_000);
    if (scheduledEnd <= scheduledStart) {
      throw new BadRequestException('scheduledEnd must be after scheduledStart');
    }
    const status = body.status ?? 'scheduled';
    const record = await this.prisma.maintenanceWindow.create({
      data: {
        name,
        description: body.description,
        scheduledStart,
        scheduledEnd,
        actualStart: ACTIVE_MAINTENANCE_STATUSES.has(status) ? new Date() : null,
        status,
        affectedServices: body.affectedServices ?? body.services ?? [],
        createdBy: actor.id ?? 'admin',
      },
    });
    this.enforcer.invalidateCache();
    await this.audit.log(actor, { action: 'maintenance.create', entityType: 'MaintenanceWindow', entityId: record.id, after: record });
    return record;
  }

  @Patch('incidents/maintenance/:id')
  @RequirePermission(Permission.INCIDENTS_WRITE)
  async updateMaintenance(
    @Param('id') id: string,
    @Body(new ZodPipe(maintenanceWindowSchema.partial())) body: Partial<z.infer<typeof maintenanceWindowSchema>>,
    @AdminActor() actor: AuditActor,
  ) {
    const before = await this.prisma.maintenanceWindow.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Maintenance window not found');

    const nextStatus = body.status ?? before.status;
    const isActivating = ACTIVE_MAINTENANCE_STATUSES.has(nextStatus);
    const isEnding = ENDED_MAINTENANCE_STATUSES.has(nextStatus);
    const name = body.name || body.title;
    const startRaw = body.scheduledStart || body.startsAt;
    const endRaw = body.scheduledEnd || body.endsAt;
    const services = body.affectedServices ?? body.services;

    const after = await this.prisma.maintenanceWindow.update({
      where: { id },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(startRaw !== undefined ? { scheduledStart: new Date(startRaw) } : {}),
        ...(endRaw !== undefined ? { scheduledEnd: new Date(endRaw) } : {}),
        ...(services !== undefined ? { affectedServices: services } : {}),
        status: nextStatus,
        ...(isActivating ? { actualStart: before.actualStart ?? new Date(), actualEnd: null } : {}),
        ...(isEnding ? { actualEnd: before.actualEnd ?? new Date() } : {}),
      },
    });
    this.enforcer.invalidateCache();
    await this.audit.log(actor, { action: 'maintenance.update', entityType: 'MaintenanceWindow', entityId: id, before, after });
    return after;
  }

  // ----- Alert Rules

  @Get('incidents/alert-rules')
  @RequirePermission(Permission.INCIDENTS_READ)
  alerts() {
    return this.prisma.alertRule.findMany({ take: 100, orderBy: { createdAt: 'desc' } });
  }

  @Post('incidents/alert-rules')
  @RequirePermission(Permission.INCIDENTS_WRITE)
  async createAlertRule(
    @Body(new ZodPipe(alertRuleSchema)) body: z.infer<typeof alertRuleSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const windowMinutes = body.windowMinutes ?? (body.windowSeconds ? Math.max(1, Math.round(body.windowSeconds / 60)) : 5);
    const notificationChannels =
      body.notificationChannels ?? (body.channels ?? []).map((type) => ({ type, config: {}, enabled: true }));
    const record = await this.prisma.alertRule.create({
      data: {
        name: body.name,
        description: body.description,
        metric: body.metric,
        condition: body.condition,
        threshold: body.threshold,
        windowMinutes,
        severity: SEVERITY_MAP[body.severity] ?? IncidentSeverity.SEV3,
        enabled: body.enabled,
        notificationChannels: notificationChannels as Prisma.InputJsonValue,
        cooldownMinutes: body.cooldownMinutes,
      },
    });
    await this.audit.log(actor, { action: 'alert_rule.create', entityType: 'AlertRule', entityId: record.id, after: record });
    return record;
  }

  @Post('incidents/alert-rules/evaluate')
  @RequirePermission(Permission.INCIDENTS_WRITE)
  async evaluateAlertRules(@AdminActor() actor: AuditActor) {
    const rules = await this.prisma.alertRule.findMany({ where: { enabled: true }, take: 200 });
    const rt = await this.monitoring.getRealtimeMetrics();
    const needsP99 = rules.some((r) => r.metric.toLowerCase().includes('p99'));
    const needsFraud = rules.some((r) => r.metric === 'fraud_alerts_open' || r.metric === 'fraudAlertsOpen');
    const [lat, openFraudAlerts] = await Promise.all([
      needsP99 ? this.monitoring.getLatencyPercentiles(new Date(Date.now() - 60_000), new Date()) : Promise.resolve(null),
      needsFraud && this.prisma.fraudAlert?.count ? this.prisma.fraudAlert.count({ where: { status: 'open' } }) : Promise.resolve(0),
    ]);

    const metricValues: Record<string, number> = {
      errorRate: rt.errorRate,
      error_rate: rt.errorRate,
      p95Latency: rt.p95Latency,
      p95_latency: rt.p95Latency,
      latencyP95: rt.p95Latency,
      latency_p95: rt.p95Latency,
      p99Latency: lat?.p99 ?? rt.p95Latency,
      p99_latency: lat?.p99 ?? rt.p95Latency,
      p99_latency_ms: lat?.p99 ?? rt.p95Latency,
      latencyP99: lat?.p99 ?? rt.p95Latency,
      latency_p99: lat?.p99 ?? rt.p95Latency,
      rps: rt.requestsPerSecond,
      requestsPerSecond: rt.requestsPerSecond,
      requests_per_second: rt.requestsPerSecond,
      activeUsers: rt.activeUsers,
      active_users: rt.activeUsers,
      activeConnections: rt.activeConnections,
      active_connections: rt.activeConnections,
      fraud_alerts_open: openFraudAlerts,
      fraudAlertsOpen: openFraudAlerts,
    };

    const now = new Date();
    const createdIncidents = [];
    for (const rule of rules) {
      const value = metricValues[rule.metric];
      if (value === undefined) continue;
      if (!compareMetric(value, rule.condition, rule.threshold)) continue;
      const cooldownMs = (rule.cooldownMinutes ?? 60) * 60_000;
      if (rule.lastTriggered && now.getTime() - rule.lastTriggered.getTime() < cooldownMs) continue;

      const incident = await this.prisma.$transaction(async (tx) => {
        const inc = await tx.incident.create({
          data: {
            title: `[Alert] ${rule.name}`.slice(0, 200),
            description: `${rule.description || rule.name} — ${rule.metric} = ${Number(value.toFixed(4))} (${rule.condition} ${rule.threshold})`.slice(0, 2000),
            severity: rule.severity,
            type: rule.metric.toLowerCase().includes('latency') || rule.metric.toLowerCase().includes('rps')
              ? IncidentType.performance
              : IncidentType.degradation,
            source: IncidentSource.alert,
            affectedServices: ['api'],
            timeline: [{
              id: randomUUID(),
              type: 'created',
              description: `Triggered by alert rule "${rule.name}" (${rule.metric} = ${Number(value.toFixed(4))})`,
              actor: actor.id ?? 'system',
              actorType: 'system',
              createdAt: now.toISOString(),
            }],
          },
        });
        await tx.alertRule.update({ where: { id: rule.id }, data: { lastTriggered: now } });
        await this.audit.log(
          actor,
          {
            action: 'alert_rule.triggered',
            entityType: 'Incident',
            entityId: inc.id,
            meta: { ruleId: rule.id, metric: rule.metric, value, threshold: rule.threshold },
          },
          tx,
        );
        return inc;
      });
      createdIncidents.push(incident);
    }

    return {
      evaluated: rules.length,
      triggered: createdIncidents.length,
      incidents: createdIncidents,
      metrics: rt,
    };
  }

  @Patch('incidents/alert-rules/:id')
  @RequirePermission(Permission.INCIDENTS_WRITE)
  async updateAlertRule(
    @Param('id') id: string,
    @Body(new ZodPipe(alertRuleSchema.partial())) body: Partial<z.infer<typeof alertRuleSchema>>,
    @AdminActor() actor: AuditActor,
  ) {
    const before = await this.prisma.alertRule.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Alert rule not found');
    const windowMinutes =
      body.windowMinutes ?? (body.windowSeconds !== undefined ? Math.max(1, Math.round(body.windowSeconds / 60)) : undefined);
    const notificationChannels =
      body.notificationChannels ??
      (body.channels !== undefined ? body.channels.map((type) => ({ type, config: {}, enabled: true })) : undefined);
    const after = await this.prisma.alertRule.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.metric !== undefined ? { metric: body.metric } : {}),
        ...(body.condition !== undefined ? { condition: body.condition } : {}),
        ...(body.threshold !== undefined ? { threshold: body.threshold } : {}),
        ...(windowMinutes !== undefined ? { windowMinutes } : {}),
        ...(body.severity !== undefined ? { severity: SEVERITY_MAP[body.severity] ?? before.severity } : {}),
        ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
        ...(notificationChannels !== undefined ? { notificationChannels: notificationChannels as Prisma.InputJsonValue } : {}),
        ...(body.cooldownMinutes !== undefined ? { cooldownMinutes: body.cooldownMinutes } : {}),
      },
    });
    await this.audit.log(actor, { action: 'alert_rule.update', entityType: 'AlertRule', entityId: id, before, after });
    return after;
  }

  @Delete('incidents/alert-rules/:id')
  @RequirePermission(Permission.INCIDENTS_WRITE)
  async deleteAlertRule(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    const before = await this.prisma.alertRule.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Alert rule not found');
    await this.prisma.alertRule.delete({ where: { id } });
    await this.audit.log(actor, { action: 'alert_rule.delete', entityType: 'AlertRule', entityId: id, before });
    return { ok: true };
  }

  // ----- Post-Mortems

  @Get('incidents/postmortems')
  @RequirePermission(Permission.INCIDENTS_READ)
  postMortems() {
    return this.prisma.postMortem.findMany({
      take: 100,
      orderBy: { createdAt: 'desc' },
      include: { incident: { select: { id: true, title: true, severity: true, status: true, type: true } } },
    });
  }

  @Post('incidents/postmortems')
  @RequirePermission(Permission.INCIDENTS_WRITE)
  async createPostMortem(
    @Body(new ZodPipe(postMortemSchema)) body: z.infer<typeof postMortemSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const [incident, existing] = await Promise.all([
      this.prisma.incident.findUnique({ where: { id: body.incidentId } }),
      this.prisma.postMortem.findUnique({ where: { incidentId: body.incidentId } }),
    ]);
    if (!incident) throw new NotFoundException('Incident not found');
    if (existing) throw new ConflictException('A post-mortem already exists for this incident');

    const timeline = body.timeline.length ? body.timeline : (Array.isArray(incident.timeline) ? incident.timeline : []);
    const created = await this.prisma.postMortem.create({
      data: {
        incidentId: body.incidentId,
        summary: body.summary.slice(0, 2000),
        timeline: timeline as Prisma.InputJsonValue,
        rootCause: body.rootCause,
        contributingFactors: [],
        impact: toImpactJson(body.impact, incident.affectedUsers),
        actionItems: normalizeActionItems(body.actionItems),
        lessonsLearned: toLessonsText(body.lessonsLearned),
        createdBy: actor.id ?? 'admin',
        ...(body.status === 'published' ? { publishedAt: new Date(), reviewedBy: actor.id ?? 'admin' } : {}),
      },
    });
    await this.audit.log(actor, { action: 'postmortem.create', entityType: 'PostMortem', entityId: created.id, after: created });
    return created;
  }

  @Patch('incidents/postmortems/:id')
  @RequirePermission(Permission.INCIDENTS_WRITE)
  async updatePostMortem(
    @Param('id') id: string,
    @Body(new ZodPipe(postMortemPatchSchema)) body: z.infer<typeof postMortemPatchSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const before = await this.prisma.postMortem.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Post-mortem not found');

    const after = await this.prisma.postMortem.update({
      where: { id },
      data: {
        ...(body.summary !== undefined ? { summary: body.summary.slice(0, 2000) } : {}),
        ...(body.rootCause !== undefined ? { rootCause: body.rootCause } : {}),
        ...(body.timeline !== undefined ? { timeline: body.timeline as Prisma.InputJsonValue } : {}),
        ...(body.contributingFactors !== undefined ? { contributingFactors: body.contributingFactors } : {}),
        ...(body.impact !== undefined ? { impact: toImpactJson(body.impact) } : {}),
        ...(body.actionItems !== undefined ? { actionItems: normalizeActionItems(body.actionItems) } : {}),
        ...(body.lessonsLearned !== undefined ? { lessonsLearned: toLessonsText(body.lessonsLearned) } : {}),
        ...(body.reviewedBy !== undefined ? { reviewedBy: body.reviewedBy } : {}),
        ...(body.status === 'published'
          ? { publishedAt: before.publishedAt ?? new Date(), reviewedBy: body.reviewedBy ?? before.reviewedBy ?? actor.id ?? 'admin' }
          : body.status === 'draft'
            ? { publishedAt: null }
            : {}),
      },
    });
    await this.audit.log(actor, { action: 'postmortem.update', entityType: 'PostMortem', entityId: id, before, after });
    return after;
  }

  // ----- Experiments

  @Get('incidents/experiments')
  @RequirePermission(Permission.ANALYTICS_READ)
  async experiments() {
    const since = new Date(Date.now() - 30 * 86_400_000);
    type RawExpRow = { experiment: string; variant: string; users: bigint | number; conversions: bigint | number };

    const [pubCfg, draftCfg, settingsRow, eventRows] = await Promise.all([
      this.appConfig.get('pet.published').catch(() => null),
      this.appConfig.get('pet.draft').catch(() => null),
      this.prisma.appConfig.findUnique({ where: { key: 'pet.published' } }).catch(() => null),
      typeof this.prisma.$queryRaw === 'function'
        ? this.prisma.$queryRaw<RawExpRow[]>`
            SELECT
              "experiment",
              COALESCE(NULLIF("meta"->>'variant', ''), NULLIF("dedupeKey", ''), 'control') AS "variant",
              COUNT(DISTINCT "userId") AS "users",
              COUNT(DISTINCT CASE
                WHEN "event" IN ('topup_clicked', 'ad_clicked', 'campaign_clicked', 'referral_clicked', 'referral_shared', 'contest_clicked', 'tutorial_completed', 'interaction')
                THEN "userId"
              END) AS "conversions"
            FROM "PetEvent"
            WHERE "createdAt" >= ${since}
            GROUP BY 1, 2
          `.catch(() => [] as RawExpRow[])
        : this.prisma.petEvent
            .groupBy({ by: ['experiment', 'dedupeKey'], where: { createdAt: { gte: since } }, _count: true })
            .then((rows) =>
              rows.map((r) => ({
                experiment: r.experiment,
                variant: r.dedupeKey || 'control',
                users: r._count,
                conversions: 0,
              })),
            )
            .catch(() => [] as RawExpRow[]),
    ]);

    const configuredById = new Map<string, ABExperiment>();
    const settingsExps = (settingsRow?.value as { experiments?: ABExperiment[] } | null)?.experiments;
    for (const list of [draftCfg?.experiments, pubCfg?.experiments, settingsExps]) {
      if (!Array.isArray(list)) continue;
      for (const exp of list) {
        if (exp && typeof exp.id === 'string') configuredById.set(exp.id, exp);
      }
    }

    const eventsByExp = new Map<string, Map<string, { users: number; conversions: number }>>();
    for (const row of eventRows) {
      const expKey = row.experiment || 'default';
      const varKey = row.variant || 'control';
      let vMap = eventsByExp.get(expKey);
      if (!vMap) {
        vMap = new Map();
        eventsByExp.set(expKey, vMap);
      }
      const prev = vMap.get(varKey) ?? { users: 0, conversions: 0 };
      vMap.set(varKey, {
        users: prev.users + Number(row.users ?? 0),
        conversions: prev.conversions + Number(row.conversions ?? 0),
      });
    }

    const results: Array<{
      id: string;
      name: string;
      status: 'running' | 'completed' | 'paused';
      variant: string;
      metric: string;
      lift: number;
      pValue: number;
      significant: boolean;
    }> = [];

    const allExpIds = new Set([...configuredById.keys(), ...eventsByExp.keys()]);
    for (const expId of allExpIds) {
      const cfg = configuredById.get(expId);
      const observed = eventsByExp.get(expId);
      const status = cfg ? mapExperimentStatus(cfg.status) : 'running';
      const name = cfg?.name ?? expId;
      const metric = cfg?.primaryMetric ?? 'conversion_rate';

      const variantIds = new Set<string>([
        ...(cfg?.variants?.map((v) => v.id) ?? []),
        ...(observed ? [...observed.keys()] : []),
      ]);
      if (variantIds.size === 0) variantIds.add('control');

      const baselineId =
        [...variantIds].find((v) => v.toLowerCase() === 'control') ??
        cfg?.variants?.[0]?.id ??
        [...variantIds][0];
      const baseObs = observed?.get(baselineId);
      const baseRes = cfg?.results?.find((r) => r.variantId === baselineId);
      const baseUsers = baseObs?.users ?? baseRes?.users ?? 0;
      const baseConv = baseObs?.conversions ?? baseRes?.conversions ?? 0;
      const baseRate = baseUsers > 0 ? baseConv / baseUsers : 0;

      for (const variantId of variantIds) {
        const obs = observed?.get(variantId);
        const preRes = cfg?.results?.find((r) => r.variantId === variantId);
        const users = obs?.users ?? preRes?.users ?? 0;
        const conversions = obs?.conversions ?? preRes?.conversions ?? 0;
        const rate = users > 0 ? conversions / users : 0;
        const variantLabel = cfg?.variants?.find((v) => v.id === variantId)?.name ?? variantId;

        if (variantId === baselineId) {
          results.push({ id: expId, name, status, variant: variantLabel, metric, lift: 0, pValue: 1, significant: false });
          continue;
        }

        const lift =
          obs === undefined && preRes?.lift !== undefined
            ? preRes.lift
            : baseRate > 0
              ? Number((((rate - baseRate) / baseRate) * 100).toFixed(1))
              : rate > 0
                ? 100
                : 0;
        const pValue =
          obs === undefined && preRes?.pValue !== undefined
            ? preRes.pValue
            : twoProportionPValue(baseConv, baseUsers, conversions, users);
        const significant =
          obs === undefined && preRes?.isSignificant !== undefined
            ? preRes.isSignificant
            : pValue < 0.05 && baseUsers >= 20 && users >= 20;

        results.push({ id: expId, name, status, variant: variantLabel, metric, lift, pValue, significant });
      }
    }

    return results;
  }

  // ----- Incidents

  @Get('incidents')
  @RequirePermission(Permission.INCIDENTS_READ)
  async incidents(@Query(new ZodPipe(incidentFilters)) q: z.infer<typeof incidentFilters>) {
    const { skip, take } = parsePaging(q.page, q.pageSize);
    const where = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.severity ? { severity: q.severity } : {}),
      ...(q.type ? { type: q.type } : {}),
      ...(q.search ? { title: { contains: q.search, mode: 'insensitive' as const } } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.incident.findMany({ where, skip, take, orderBy: { createdAt: 'desc' }, include: { postMortem: true } }),
      this.prisma.incident.count({ where }),
    ]);
    return { items, total };
  }

  @Post('incidents')
  @RequirePermission(Permission.INCIDENTS_WRITE)
  createIncident(@Body(new ZodPipe(incidentInput)) body: z.infer<typeof incidentInput>, @AdminActor() actor: AuditActor) {
    return this.prisma.$transaction(async (tx) => {
      const record = await tx.incident.create({
        data: {
          ...body,
          source: 'manual',
          timeline: [{
            id: randomUUID(),
            type: 'created',
            description: body.title,
            actor: actor.id ?? 'admin',
            actorType: 'admin',
            createdAt: new Date().toISOString(),
          }],
        },
      });
      await this.audit.log(actor, { action: 'incident.create', entityType: 'Incident', entityId: record.id, after: record }, tx);
      return record;
    });
  }

  @Patch('incidents/:id')
  @RequirePermission(Permission.INCIDENTS_WRITE)
  updateIncident(
    @Param('id') id: string,
    @Body(new ZodPipe(incidentUpdate)) body: z.infer<typeof incidentUpdate>,
    @AdminActor() actor: AuditActor,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.incident.findUnique({ where: { id } });
      if (!before) throw new NotFoundException('Incident not found');
      const now = new Date();
      const record = await tx.incident.update({
        where: { id, updatedAt: before.updatedAt },
        data: {
          status: body.status,
          acknowledgedAt: body.status === 'investigating' && !before.acknowledgedAt ? now : before.acknowledgedAt,
          resolvedAt: body.status === 'resolved' ? now : before.resolvedAt,
          closedAt: body.status === 'closed' ? now : null,
          timeline: [
            ...(Array.isArray(before.timeline) ? before.timeline : []),
            {
              id: randomUUID(),
              incidentId: id,
              type: 'status_change',
              description: `${before.status} → ${body.status}`,
              actor: actor.id ?? 'admin',
              actorType: 'admin',
              createdAt: now.toISOString(),
            },
          ] as Prisma.InputJsonValue,
        },
      });
      await this.audit.log(actor, { action: 'incident.status', entityType: 'Incident', entityId: id, before, after: record }, tx);
      return record;
    });
  }

  @Post('incidents/:id/comments')
  @RequirePermission(Permission.INCIDENTS_WRITE)
  addIncidentComment(
    @Param('id') id: string,
    @Body(new ZodPipe(incidentCommentSchema)) body: z.infer<typeof incidentCommentSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.incident.findUnique({ where: { id } });
      if (!before) throw new NotFoundException('Incident not found');
      const event = {
        id: randomUUID(),
        incidentId: id,
        type: 'comment',
        description: body.comment,
        actor: actor.id ?? 'admin',
        actorType: 'admin',
        createdAt: new Date().toISOString(),
      };
      const record = await tx.incident.update({
        where: { id },
        data: {
          timeline: [...(Array.isArray(before.timeline) ? before.timeline : []), event] as Prisma.InputJsonValue,
        },
      });
      await this.audit.log(actor, { action: 'incident.comment', entityType: 'Incident', entityId: id, after: event }, tx);
      return record;
    });
  }

  @Post('incidents/:id/runbook/:runbookId/step')
  @RequirePermission(Permission.INCIDENTS_WRITE)
  executeRunbookStep(
    @Param('id') id: string,
    @Param('runbookId') runbookId: string,
    @Body(new ZodPipe(runbookStepExecSchema)) body: z.infer<typeof runbookStepExecSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const [incident, runbook] = await Promise.all([
        tx.incident.findUnique({ where: { id } }),
        tx.runbook.findUnique({ where: { id: runbookId } }),
      ]);
      if (!incident) throw new NotFoundException('Incident not found');
      if (!runbook) throw new NotFoundException('Runbook not found');

      const steps = Array.isArray(runbook.steps) ? (runbook.steps as Array<{ order?: number; title?: string }>) : [];
      const prev = (
        incident.runbookProgress && typeof incident.runbookProgress === 'object' ? incident.runbookProgress : null
      ) as {
        runbookId?: string;
        currentStep?: number;
        completedSteps?: string[];
        failedSteps?: string[];
        startedAt?: string;
      } | null;

      const idx =
        body.stepIndex !== undefined
          ? body.stepIndex
          : body.step !== undefined
            ? body.step
            : body.order !== undefined
              ? body.order - 1
              : body.stepId !== undefined && Number.isInteger(Number(body.stepId))
                ? Number(body.stepId)
                : prev?.runbookId === runbookId
                  ? (prev.currentStep ?? 0)
                  : 0;

      if (idx < 0 || (steps.length > 0 && idx >= steps.length)) {
        throw new BadRequestException('Invalid runbook step index');
      }

      const stepStatus = body.completed === false ? 'failed' : body.status;
      const stepKey = body.stepId || String(idx);
      const prevCompleted = prev?.runbookId === runbookId && Array.isArray(prev.completedSteps) ? prev.completedSteps : [];
      const prevFailed = prev?.runbookId === runbookId && Array.isArray(prev.failedSteps) ? prev.failedSteps : [];

      const completedSteps =
        stepStatus === 'completed'
          ? [...new Set([...prevCompleted, stepKey])]
          : prevCompleted.filter((k) => k !== stepKey);
      const failedSteps =
        stepStatus === 'failed'
          ? [...new Set([...prevFailed, stepKey])]
          : prevFailed.filter((k) => k !== stepKey);

      const nowIso = new Date().toISOString();
      const progressStatus =
        stepStatus === 'failed'
          ? 'failed'
          : steps.length > 0 && completedSteps.length >= steps.length
            ? 'completed'
            : 'running';

      const runbookProgress = {
        runbookId,
        currentStep: Math.min(steps.length || idx + 1, Math.max(prev?.runbookId === runbookId ? (prev.currentStep ?? 0) : 0, idx + 1)),
        completedSteps,
        failedSteps,
        startedAt: prev?.runbookId === runbookId && prev.startedAt ? prev.startedAt : nowIso,
        lastUpdatedAt: nowIso,
        status: progressStatus,
      };

      const stepTitle = steps[idx]?.title ?? `Step ${idx + 1}`;
      const timelineEvent = {
        id: randomUUID(),
        incidentId: id,
        type: 'runbook_step',
        description: `Runbook "${runbook.name}" — ${stepTitle} (${stepStatus})${body.notes ? `: ${body.notes}` : ''}`,
        actor: actor.id ?? 'admin',
        actorType: 'admin',
        metadata: { runbookId, stepIndex: idx, status: stepStatus },
        createdAt: nowIso,
      };

      const updated = await tx.incident.update({
        where: { id },
        data: {
          runbookId,
          runbookProgress: runbookProgress as Prisma.InputJsonValue,
          timeline: [...(Array.isArray(incident.timeline) ? incident.timeline : []), timelineEvent] as Prisma.InputJsonValue,
        },
      });
      await this.audit.log(
        actor,
        { action: 'incident.runbook_step', entityType: 'Incident', entityId: id, meta: { runbookId, stepIndex: idx, status: stepStatus } },
        tx,
      );
      return updated;
    });
  }
}
