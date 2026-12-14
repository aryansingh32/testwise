import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Permission } from '@testwise/shared';
import { isAbsolute, normalize } from 'path';
import { z } from 'zod';
import type { AuditActor } from '../common/audit.service';
import { AdminActor, AdminAuthGuard, RequirePermission } from '../common/auth.guards';
import { parsePaging } from '../common/pagination';
import { ZodPipe } from '../common/zod.pipe';
import { ImportJobsService } from './import-jobs.service';

const sourceDirField = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .default('data/question-bank-v5')
  .refine(
    (s) => {
      const norm = normalize(s).replace(/\\/g, '/');
      return !isAbsolute(s) && !norm.startsWith('..') && !norm.includes('/..') && /^data\/[a-z0-9._-]+(?:\/[a-z0-9._-]+)*$/i.test(norm);
    },
    { message: 'sourceDir must be a relative path under data/' },
  );

export const sourceDirBodySchema = z.object({
  sourceDir: sourceDirField,
});

export const syncTaxonomyBodySchema = z.object({
  sourceDir: sourceDirField,
  dryRun: z.boolean().optional(),
  includeJsonlTopics: z.boolean().optional(),
});

export const stageJobBodySchema = z.object({
  sourceDir: sourceDirField,
  dryRun: z.boolean().optional(),
  includeHeld: z.boolean().optional(),
  limit: z.number().int().min(1).max(100_000).optional(),
  batchSize: z.number().int().min(50).max(1000).optional(),
});

export const commitJobBodySchema = z.object({
  batchSize: z.number().int().min(1).max(1000).optional(),
  includeHeld: z.boolean().optional(),
  limit: z.number().int().min(1).max(100_000).optional(),
});

export const verifyBodySchema = z.object({
  sourceDir: sourceDirField,
  jobId: z.string().trim().min(1).max(80).optional(),
});

export const classifyBodySchema = z.object({
  sourceDir: sourceDirField,
  apply: z.boolean().optional(),
});

@Controller('v1/admin/import-jobs')
@UseGuards(AdminAuthGuard)
export class ImportJobsController {
  constructor(private readonly importJobs: ImportJobsService) {}

  @Get()
  @RequirePermission(Permission.CONTENT_READ)
  listJobs() {
    return this.importJobs.listJobs();
  }

  @Post('inventory')
  @RequirePermission(Permission.CONTENT_READ)
  inventory(@Body(new ZodPipe(sourceDirBodySchema)) body: z.infer<typeof sourceDirBodySchema>) {
    return this.importJobs.inventory(body.sourceDir);
  }

  @Post('classify')
  @RequirePermission(Permission.CONTENT_READ)
  classify(@Body(new ZodPipe(classifyBodySchema)) body: z.infer<typeof classifyBodySchema>) {
    if (body.apply) {
      throw new BadRequestException('Use sync-taxonomy endpoint with CONTENT_WRITE permission to apply taxonomy changes');
    }
    return this.importJobs.classifyReport(body.sourceDir, { apply: false });
  }

  @Post('verify')
  @RequirePermission(Permission.CONTENT_READ)
  verify(@Body(new ZodPipe(verifyBodySchema)) body: z.infer<typeof verifyBodySchema>) {
    return this.importJobs.verify(body.sourceDir, body.jobId);
  }

  @Post('sync-taxonomy')
  @RequirePermission(Permission.CONTENT_WRITE)
  syncTaxonomy(
    @Body(new ZodPipe(syncTaxonomyBodySchema)) body: z.infer<typeof syncTaxonomyBodySchema>,
    @AdminActor() actor: AuditActor,
  ) {
    return this.importJobs.syncCanonicalTaxonomy(body.sourceDir, actor, {
      dryRun: body.dryRun,
      includeJsonlTopics: body.includeJsonlTopics,
    });
  }

  @Post('stage')
  @RequirePermission(Permission.CONTENT_WRITE)
  stage(
    @Body(new ZodPipe(stageJobBodySchema)) body: z.infer<typeof stageJobBodySchema>,
    @AdminActor() actor: AuditActor,
  ) {
    return this.importJobs.validateAndStage(body.sourceDir, {
      dryRun: body.dryRun,
      includeHeld: body.includeHeld,
      limit: body.limit,
      batchSize: body.batchSize,
      actorId: actor.id ?? undefined,
    });
  }

  @Get(':id')
  @RequirePermission(Permission.CONTENT_READ)
  getJob(@Param('id') id: string) {
    return this.importJobs.getJob(id);
  }

  @Get(':id/rows')
  @RequirePermission(Permission.CONTENT_READ)
  listJobRows(
    @Param('id') id: string,
    @Query('status') status?: string,
    @Query('disposition') disposition?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const paging = parsePaging(page, pageSize, { defaultSize: 20, maxSize: 100 });
    return this.importJobs.listJobRows(id, {
      status,
      disposition,
      page: paging.page,
      pageSize: paging.pageSize,
    });
  }

  @Post(':id/commit')
  @RequirePermission(Permission.CONTENT_WRITE)
  commitJob(
    @Param('id') id: string,
    @Body(new ZodPipe(commitJobBodySchema)) body: z.infer<typeof commitJobBodySchema>,
    @AdminActor() actor: AuditActor,
  ) {
    return this.importJobs.commitJob(id, {
      batchSize: body.batchSize,
      includeHeld: body.includeHeld,
      limit: body.limit,
      actorId: actor.id ?? undefined,
    });
  }

  @Post(':id/resume')
  @RequirePermission(Permission.CONTENT_WRITE)
  resumeJob(
    @Param('id') id: string,
    @Body(new ZodPipe(commitJobBodySchema)) body: z.infer<typeof commitJobBodySchema>,
    @AdminActor() actor: AuditActor,
  ) {
    return this.importJobs.resumeJob(id, {
      batchSize: body.batchSize,
      includeHeld: body.includeHeld,
      limit: body.limit,
      actorId: actor.id ?? undefined,
    });
  }

  @Post(':id/pause')
  @RequirePermission(Permission.CONTENT_WRITE)
  pauseJob(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    return this.importJobs.pauseJob(id, actor.id ?? undefined);
  }

  @Post(':id/rollback')
  @RequirePermission(Permission.CONTENT_WRITE)
  rollbackJob(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    return this.importJobs.rollbackJob(id, actor.id ?? undefined);
  }
}
