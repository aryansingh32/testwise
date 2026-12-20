import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  dataRetentionPolicySchema,
  exportJobCreateSchema,
  gdprRequestCreateSchema,
  Permission,
  scheduledExportSchema,
} from '@testwise/shared';
import { createHash, randomBytes } from 'crypto';
import { mkdir, readFile, unlink, writeFile } from 'fs/promises';
import { join } from 'path';
import type { Response } from 'express';
import { z } from 'zod';
import { AdminActor, AdminAuthGuard, RequirePermission } from '../common/auth.guards';
import { AuditService, type AuditActor } from '../common/audit.service';
import { parsePaging } from '../common/pagination';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import { PRIVATE_DIR, PrivateStorageService } from '../common/storage.service';
import { TokensService } from '../common/tokens.service';
import { ZodPipe } from '../common/zod.pipe';

const EXPORT_DIR = join(PRIVATE_DIR, 'exports');

const listFilters = z.object({
  page: z.string().optional(),
  pageSize: z.string().optional(),
  status: z.string().max(60).optional(),
  type: z.string().max(60).optional(),
}).strict();

function rowsToCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const headers = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const esc = (v: unknown) => {
    const raw = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return [headers.map(esc).join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\n');
}

@Controller('v1/admin/enterprise/exports')
@UseGuards(AdminAuthGuard)
export class EnterpriseExportsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly tokens: TokensService,
    private readonly redis: RedisService,
    @Optional() private readonly privateStorage?: PrivateStorageService,
  ) {}

  @Get('jobs')
  @RequirePermission(Permission.EXPORTS_READ)
  async listJobs(@Query(new ZodPipe(listFilters)) q: z.infer<typeof listFilters>) {
    const { skip, take } = parsePaging(q.page, q.pageSize);
    const where = {
      ...(q.status && q.status !== 'undefined' ? { status: q.status } : {}),
      ...(q.type && q.type !== 'undefined' ? { type: q.type } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.exportJob.findMany({ where, skip, take, orderBy: { requestedAt: 'desc' } }),
      this.prisma.exportJob.count({ where }),
    ]);
    return { items, total };
  }

  @Post('jobs')
  @RequirePermission(Permission.EXPORTS_WRITE)
  async createJob(
    @Body(new ZodPipe(exportJobCreateSchema)) body: z.infer<typeof exportJobCreateSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const job = await this.prisma.exportJob.create({
      data: {
        type: body.type,
        format: body.format,
        filters: body.filters as Prisma.InputJsonValue,
        status: 'pending',
        requestedBy: actor.id ?? 'admin',
        expiresAt: new Date(Date.now() + 7 * 86_400_000),
      },
    });
    await this.audit.log(actor, { action: 'export.job_create', entityType: 'ExportJob', entityId: job.id, after: job });
    return job;
  }

  @Post('jobs/:id/process')
  @RequirePermission(Permission.EXPORTS_WRITE)
  async processJob(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    const job = await this.prisma.exportJob.findUnique({ where: { id } });
    if (!job) throw new NotFoundException('Export job not found');
    await this.prisma.exportJob.update({ where: { id }, data: { status: 'running', startedAt: new Date() } });

    try {
      const filters = (job.filters as { userId?: string; fromDate?: string; toDate?: string } | null) ?? {};
      const dateRange = {
        ...(filters.fromDate ? { gte: new Date(filters.fromDate) } : {}),
        ...(filters.toDate ? { lte: new Date(filters.toDate) } : {}),
      };
      let records: Record<string, unknown>[] = [];
      if (job.type === 'users' || job.type === 'user_data') {
        records = (await this.prisma.user.findMany({
          where: { ...(filters.userId ? { id: filters.userId } : {}) },
          select: { id: true, email: true, displayName: true, status: true, audience: true, xp: true, streakDays: true, createdAt: true },
          take: 5000,
        })) as unknown as Record<string, unknown>[];
      } else if (job.type === 'orders' || job.type === 'financial') {
        records = (await this.prisma.order.findMany({
          where: { ...(filters.userId ? { userId: filters.userId } : {}), ...(Object.keys(dateRange).length ? { createdAt: dateRange } : {}) },
          take: 5000,
        })) as unknown as Record<string, unknown>[];
      } else if (job.type === 'audit_logs' || job.type === 'audit_log') {
        records = (await this.prisma.auditEvent.findMany({
          where: Object.keys(dateRange).length ? { createdAt: dateRange } : {},
          orderBy: { createdAt: 'desc' },
          take: 5000,
        })) as unknown as Record<string, unknown>[];
      } else if (job.type === 'telemetry' || job.type === 'analytics') {
        records = (await this.prisma.userTelemetryEvent.findMany({
          where: { ...(filters.userId ? { userId: filters.userId } : {}), ...(Object.keys(dateRange).length ? { createdAt: dateRange } : {}) },
          orderBy: { createdAt: 'desc' },
          take: 5000,
        })) as unknown as Record<string, unknown>[];
      } else if (job.type === 'attempts') {
        records = (await this.prisma.attempt.findMany({
          where: { ...(filters.userId ? { userId: filters.userId } : {}) },
          select: { id: true, userId: true, testId: true, status: true, score: true, maxScore: true, accuracy: true, startedAt: true, submittedAt: true },
          take: 5000,
        })) as unknown as Record<string, unknown>[];
      } else {
        const [usersCount, ordersCount, attemptsCount] = await Promise.all([
          this.prisma.user.count(),
          this.prisma.order.count(),
          this.prisma.attempt.count(),
        ]);
        records = [{ exportedAt: new Date().toISOString(), usersCount, ordersCount, attemptsCount }];
      }

      const content =
        job.format === 'csv'
          ? rowsToCsv(records)
          : JSON.stringify(records, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2);
      const ext = job.format === 'csv' ? 'csv' : 'json';
      const storageKey = `exports/${job.id}.${ext}`;
      const mime = ext === 'csv' ? 'text/csv' : 'application/json';
      if (this.privateStorage) {
        await this.privateStorage.saveRaw(storageKey, mime, Buffer.from(content, 'utf8'));
      } else {
        await mkdir(EXPORT_DIR, { recursive: true });
        await writeFile(join(EXPORT_DIR, `${job.id}.${ext}`), content, 'utf8');
      }
      const checksum = createHash('sha256').update(content).digest('hex');

      const completed = await this.prisma.exportJob.update({
        where: { id },
        data: {
          status: 'completed',
          completedAt: new Date(),
          fileUrl: `/v1/admin/enterprise/exports/jobs/${job.id}/download`,
          fileSize: Buffer.byteLength(content, 'utf8'),
          recordCount: records.length,
          checksum,
          error: null,
        },
      });
      await this.audit.log(actor, { action: 'export.job_process', entityType: 'ExportJob', entityId: id, after: { recordCount: records.length, checksum } });
      return completed;
    } catch (e) {
      return this.prisma.exportJob.update({
        where: { id },
        data: { status: 'failed', error: (e as Error).message.slice(0, 500) },
      });
    }
  }

  @Get('jobs/:id/download')
  @RequirePermission(Permission.EXPORTS_READ)
  async downloadJob(@Param('id') id: string, @Res() res: Response) {
    const job = await this.prisma.exportJob.findUnique({ where: { id } });
    if (!job) throw new NotFoundException('Export job not found');
    if (job.status !== 'completed') throw new BadRequestException('Export job is not completed yet');
    const ext = job.format === 'csv' ? 'csv' : 'json';
    const storageKey = `exports/${job.id}.${ext}`;
    const contentBuf = this.privateStorage
      ? await this.privateStorage.read(storageKey).catch(() => null)
      : await readFile(join(EXPORT_DIR, `${job.id}.${ext}`)).catch(() => null);
    if (!contentBuf) {
      throw new NotFoundException('Export file no longer exists in storage');
    }
    res.setHeader('content-type', ext === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="export-${job.type}-${job.id}.${ext}"`);
    res.send(contentBuf);
  }

  @Delete('jobs/:id')
  @RequirePermission(Permission.EXPORTS_WRITE)
  async deleteJob(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    const job = await this.prisma.exportJob.findUnique({ where: { id } });
    if (!job) throw new NotFoundException('Export job not found');
    await this.prisma.exportJob.delete({ where: { id } });
    if (this.privateStorage) {
      await this.privateStorage.remove(`exports/${id}.json`).catch(() => undefined);
      await this.privateStorage.remove(`exports/${id}.csv`).catch(() => undefined);
    } else {
      await unlink(join(EXPORT_DIR, `${id}.json`)).catch(() => undefined);
      await unlink(join(EXPORT_DIR, `${id}.csv`)).catch(() => undefined);
    }
    await this.audit.log(actor, { action: 'export.job_delete', entityType: 'ExportJob', entityId: id });
    return { ok: true };
  }

  @Get('gdpr')
  @RequirePermission(Permission.EXPORTS_READ)
  async listGdpr(@Query(new ZodPipe(listFilters)) q: z.infer<typeof listFilters>) {
    const { skip, take } = parsePaging(q.page, q.pageSize);
    const where = { ...(q.status && q.status !== 'undefined' ? { status: q.status } : {}) };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.gDPRRequest.findMany({
        where,
        skip,
        take,
        orderBy: { requestedAt: 'desc' },
        select: { id: true, userId: true, type: true, status: true, requestedAt: true, processedAt: true, processedBy: true, reason: true, exportJobId: true, verified: true },
      }),
      this.prisma.gDPRRequest.count({ where }),
    ]);
    return { items, total };
  }

  @Post('gdpr')
  @RequirePermission(Permission.EXPORTS_WRITE)
  async createGdpr(
    @Body(new ZodPipe(gdprRequestCreateSchema)) body: z.infer<typeof gdprRequestCreateSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: body.userId }, select: { id: true } });
    if (!user) throw new NotFoundException('User not found');
    const req = await this.prisma.gDPRRequest.create({
      data: {
        userId: body.userId,
        type: body.type,
        reason: body.reason ?? null,
        verificationToken: randomBytes(16).toString('hex'),
        verified: true,
      },
    });
    await this.audit.log(actor, { action: 'gdpr.create', entityType: 'GDPRRequest', entityId: req.id, after: req });
    return req;
  }

  @Post('gdpr/:id/process')
  @RequirePermission(Permission.EXPORTS_WRITE)
  async processGdpr(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    const req = await this.prisma.gDPRRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('GDPR request not found');
    if (req.status === 'completed') return req;

    let exportJobId: string | null = req.exportJobId;
    if (req.type === 'access' || req.type === 'export' || req.type === 'portability') {
      const job = await this.prisma.exportJob.create({
        data: {
          type: 'user_data',
          format: 'json',
          filters: { userId: req.userId },
          status: 'pending',
          requestedBy: actor.id ?? 'admin',
          expiresAt: new Date(Date.now() + 7 * 86_400_000),
        },
      });
      await this.processJob(job.id, actor);
      exportJobId = job.id;
    } else if (req.type === 'erasure' || req.type === 'deletion') {
      const [pendingRefunds, pendingRewards, pendingRedemptions, walletRow, activeDuelRooms] = await Promise.all([
        this.prisma.refund.count({ where: { order: { userId: req.userId }, status: { in: ['REQUESTED', 'APPROVED'] } } }),
        this.prisma.resultEntry.count({ where: { userId: req.userId, rewardStatus: { in: ['ELIGIBLE', 'APPROVED'] } } }),
        this.prisma.redemption?.count ? this.prisma.redemption.count({ where: { userId: req.userId, status: { in: ['PENDING', 'APPROVED'] } } }) : Promise.resolve(0),
        this.prisma.wallet?.findUnique ? this.prisma.wallet.findUnique({ where: { userId: req.userId }, select: { held: true } }) : Promise.resolve(null),
        this.prisma.duelRoom?.count ? this.prisma.duelRoom.count({ where: { OR: [{ playerAId: req.userId }, { playerBId: req.userId }], status: { in: ['WAITING', 'MATCHED', 'ACTIVE'] } } }) : Promise.resolve(0),
      ]);
      if (pendingRefunds || pendingRewards || pendingRedemptions || (walletRow?.held ?? 0) > 0 || activeDuelRooms) {
        throw new ConflictException('Resolve pending refunds, rewards, redemptions, held coins, and active duel seats before erasing user data');
      }
      await this.prisma.user.update({
        where: { id: req.userId },
        data: { email: null, passwordHash: null, phone: null, firebaseUid: null, displayName: 'Deleted user', avatarUrl: null, dateOfBirth: null, status: 'SUSPENDED', deletedAt: new Date() },
      });
      await this.prisma.supportTicket?.updateMany?.({ where: { userId: req.userId, category: 'DATA_DELETION', status: { not: 'CLOSED' } }, data: { status: 'CLOSED' } });
      await this.tokens.revokeAll('USER', req.userId);
      await this.redis.setJson(`revoked:user:${req.userId}`, { at: Date.now() }, 30);
      await this.redis.publish('user:invalidated', { userId: req.userId });
    }

    const updated = await this.prisma.gDPRRequest.update({
      where: { id },
      data: {
        status: 'completed',
        processedAt: new Date(),
        processedBy: actor.id ?? 'admin',
        exportJobId,
      },
    });
    await this.audit.log(actor, { action: 'gdpr.process', entityType: 'GDPRRequest', entityId: id, after: updated });
    return updated;
  }

  @Get('scheduled')
  @RequirePermission(Permission.EXPORTS_READ)
  listScheduled() {
    return this.prisma.scheduledExport.findMany({
      take: 100,
      select: { id: true, name: true, type: true, format: true, filters: true, schedule: true, enabled: true, destination: true, nextRun: true, lastRun: true, createdAt: true },
    });
  }

  @Post('scheduled')
  @RequirePermission(Permission.EXPORTS_WRITE)
  async createScheduled(
    @Body(new ZodPipe(scheduledExportSchema)) body: z.infer<typeof scheduledExportSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const nextRun = new Date(Date.now() + (body.schedule === 'weekly' ? 7 : body.schedule === 'monthly' ? 30 : 1) * 86_400_000);
    const created = await this.prisma.scheduledExport.create({
      data: {
        name: body.name,
        type: body.type,
        format: body.format,
        filters: body.filters as Prisma.InputJsonValue,
        schedule: body.schedule,
        cronExpression: body.cronExpression ?? null,
        destination: body.destination || 'local',
        destinationConfig: (body.destinationConfig ?? {}) as Prisma.InputJsonValue,
        enabled: body.enabled,
        nextRun,
        createdBy: actor.id ?? 'admin',
      },
    });
    await this.audit.log(actor, { action: 'export.scheduled_create', entityType: 'ScheduledExport', entityId: created.id, after: created });
    return created;
  }

  @Patch('scheduled/:id')
  @RequirePermission(Permission.EXPORTS_WRITE)
  async toggleScheduled(
    @Param('id') id: string,
    @Body(new ZodPipe(scheduledExportSchema.partial())) body: Partial<z.infer<typeof scheduledExportSchema>>,
    @AdminActor() actor: AuditActor,
  ) {
    const updated = await this.prisma.scheduledExport.update({
      where: { id },
      data: { ...(body.enabled !== undefined ? { enabled: body.enabled } : {}) },
    });
    await this.audit.log(actor, { action: 'export.scheduled_update', entityType: 'ScheduledExport', entityId: id, after: updated });
    return updated;
  }

  @Delete('scheduled/:id')
  @RequirePermission(Permission.EXPORTS_WRITE)
  async deleteScheduled(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    await this.prisma.scheduledExport.delete({ where: { id } });
    await this.audit.log(actor, { action: 'export.scheduled_delete', entityType: 'ScheduledExport', entityId: id });
    return { ok: true };
  }

  @Post('scheduled/run')
  @RequirePermission(Permission.EXPORTS_WRITE)
  async runScheduled(@AdminActor() actor: AuditActor) {
    const due = await this.prisma.scheduledExport.findMany({ where: { enabled: true }, take: 50 });
    const jobIds: string[] = [];
    for (const s of due) {
      const job = await this.prisma.exportJob.create({
        data: {
          type: s.type,
          format: s.format,
          filters: s.filters as Prisma.InputJsonValue,
          status: 'pending',
          requestedBy: `scheduled:${s.id}`,
          expiresAt: new Date(Date.now() + 7 * 86_400_000),
        },
      });
      await this.processJob(job.id, actor);
      await this.prisma.scheduledExport.update({
        where: { id: s.id },
        data: { lastRun: new Date(), nextRun: new Date(Date.now() + 86_400_000) },
      });
      jobIds.push(job.id);
    }
    return { executed: jobIds.length, jobIds };
  }

  @Get('retention')
  @RequirePermission(Permission.EXPORTS_READ)
  listRetention() {
    return this.prisma.dataRetentionPolicy.findMany({ take: 100 });
  }

  @Post('retention')
  @RequirePermission(Permission.EXPORTS_WRITE)
  async upsertRetention(
    @Body(new ZodPipe(dataRetentionPolicySchema)) body: z.infer<typeof dataRetentionPolicySchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const entityType = (body.entityType || body.dataType || body.name || 'RequestLog').trim();
    const policy = await this.prisma.dataRetentionPolicy.upsert({
      where: { entityType },
      create: {
        entityType,
        retentionDays: body.retentionDays,
        archiveAfterDays: body.archiveAfterDays ?? null,
        deleteAfterDays: body.deleteAfterDays ?? null,
        enabled: body.enabled,
      },
      update: {
        retentionDays: body.retentionDays,
        archiveAfterDays: body.archiveAfterDays ?? null,
        deleteAfterDays: body.deleteAfterDays ?? null,
        enabled: body.enabled,
      },
    });
    await this.audit.log(actor, { action: 'export.retention_upsert', entityType: 'DataRetentionPolicy', entityId: policy.id, after: policy });
    return policy;
  }

  @Patch('retention/:id')
  @RequirePermission(Permission.EXPORTS_WRITE)
  async updateRetention(
    @Param('id') id: string,
    @Body(new ZodPipe(dataRetentionPolicySchema.partial())) body: Partial<z.infer<typeof dataRetentionPolicySchema>>,
    @AdminActor() actor: AuditActor,
  ) {
    const updated = await this.prisma.dataRetentionPolicy.update({
      where: { id },
      data: {
        ...(body.retentionDays !== undefined ? { retentionDays: body.retentionDays } : {}),
        ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
      },
    });
    await this.audit.log(actor, { action: 'export.retention_update', entityType: 'DataRetentionPolicy', entityId: id, after: updated });
    return updated;
  }

  @Post('retention/run')
  @RequirePermission(Permission.EXPORTS_WRITE)
  async runRetention(@AdminActor() actor: AuditActor) {
    const policies = await this.prisma.dataRetentionPolicy.findMany({ where: { enabled: true } });
    let deletedRecords = 0;
    for (const p of policies) {
      const cutoff = new Date(Date.now() - p.retentionDays * 86_400_000);
      if (p.entityType === 'RequestLog') {
        const res = await this.prisma.requestLog.deleteMany({ where: { createdAt: { lt: cutoff } } });
        deletedRecords += res.count;
      } else if (p.entityType === 'UserTelemetryEvent') {
        const res = await this.prisma.userTelemetryEvent.deleteMany({ where: { createdAt: { lt: cutoff } } });
        deletedRecords += res.count;
      } else if (p.entityType === 'ExportJob') {
        const res = await this.prisma.exportJob.deleteMany({ where: { expiresAt: { lt: new Date() } } });
        deletedRecords += res.count;
      }
      await this.prisma.dataRetentionPolicy.update({ where: { id: p.id }, data: { lastRun: new Date(), nextRun: new Date(Date.now() + 86_400_000) } });
    }
    await this.audit.log(actor, { action: 'export.retention_run', entityType: 'DataRetentionPolicy', meta: { deletedRecords } });
    return { executedPolicies: policies.length, deletedRecords };
  }
}
