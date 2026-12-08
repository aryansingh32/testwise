import { Body, Controller, ForbiddenException, Get, Optional, Post, Put, Query, UseGuards } from '@nestjs/common';
import type { User } from '@prisma/client';
import { PET_EVENT_NAMES, Permission, petConfigSchema, petPreferencesPatchSchema, type PetConfig, type PetPreferencesPatch } from '@testwise/shared';
import { z } from 'zod';
import { AuditService, type AuditActor } from '../common/audit.service';
import { AdminActor, AdminAuthGuard, CurrentUser, RequirePermission, UserAuthGuard } from '../common/auth.guards';
import { ZodPipe } from '../common/zod.pipe';
import { PetService, type AnalyticsBatchInput, type DeliveryRecordInput, type PsychologyPatchInput } from './pet.service';

export const historySchema = z.object({
  tutorialId: z.string().regex(/^[a-z0-9_.-]{1,80}$/),
  status: z.enum(['started', 'acknowledged', 'completed', 'skipped', 'dismissed', 'expired']),
  version: z.number().int().min(1).max(1000).optional(),
});

export const eventSchema = z.object({
  event: z.enum(PET_EVENT_NAMES),
  tutorialId: z.string().regex(/^[a-z0-9_.-]{1,80}$/).optional(),
  route: z.string().regex(/^\/[a-zA-Z0-9/_:-]*$/).max(180),
  experiment: z.string().regex(/^[a-z0-9_-]{1,40}$/),
  dedupeKey: z.string().regex(/^[a-zA-Z0-9_.:-]{1,120}$/).optional(),
  dedupeWindowSeconds: z.number().int().min(10).max(86400).optional(),
  sessionId: z.string().trim().min(1).max(120).optional(),
  campaignId: z.string().trim().min(1).max(80).optional(),
  variantId: z.string().trim().min(1).max(80).optional(),
  deliveryId: z.string().trim().min(1).max(80).optional(),
  meta: z.record(z.string().max(40), z.union([z.string().max(120), z.number(), z.boolean(), z.null()])).optional(),
});

export const deliverySchema = z.object({
  action: z.enum(['shown', 'click', 'dismiss', 'ignore']),
  sourceKind: z.string().trim().min(1).max(40),
  sourceId: z.string().trim().min(1).max(80),
  variantId: z.string().trim().max(80).nullish(),
  actionId: z.string().trim().max(80).nullish(),
  route: z.string().regex(/^\/[a-zA-Z0-9/_:-]*$/).max(180),
  sessionId: z.string().trim().min(1).max(120),
  deliveryId: z.string().trim().min(1).max(80).nullish(),
});

const SAFE_ANALYTICS_EVENTS = [
  'impression',
  'click',
  'dismiss',
  'campaign_impression',
  'campaign_clicked',
  'campaign_dismissed',
] as const;

const SAFE_BATCH_EVENT_TYPES = ['impression', 'click', 'dismiss'] as const;

const analyticsBatchEventSchema = z.object({
  event: z.enum(SAFE_ANALYTICS_EVENTS).optional(),
  eventType: z.enum(SAFE_BATCH_EVENT_TYPES).optional(),
  type: z.enum(SAFE_BATCH_EVENT_TYPES).optional(),
  route: z.string().regex(/^\/[a-zA-Z0-9/_:-]*$/).max(180).optional(),
  category: z.string().trim().max(60).optional(),
  actionId: z.string().trim().max(80).optional(),
  templateId: z.string().trim().max(80).optional(),
  campaignId: z.string().trim().max(80).optional(),
  variant: z.string().trim().max(60).optional(),
  variantId: z.string().trim().max(80).optional(),
  deliveryId: z.string().trim().max(80).optional(),
  sessionId: z.string().trim().max(120).optional(),
  experiment: z.string().regex(/^[a-z0-9_.-]{1,60}$/i).optional(),
  tutorialId: z.string().regex(/^[a-z0-9_.-]{1,80}$/).optional(),
  timestamp: z.union([z.number().int().min(0), z.string().max(64)]).optional(),
  context: z.object({
    route: z.string().regex(/^\/[a-zA-Z0-9/_:-]*$/).max(180).optional(),
    petState: z.string().max(60).optional(),
    triggerId: z.string().max(80).optional(),
    variantId: z.string().max(80).optional(),
    experimentId: z.string().max(60).optional(),
  }).optional(),
  meta: z.record(z.string().max(40), z.union([z.string().max(120), z.number(), z.boolean(), z.null()])).optional(),
}).refine((v) => Boolean(v.event || v.eventType || v.type), {
  message: 'Either event, eventType, or type is required',
});

export const analyticsBatchSchema = z.object({
  sessionId: z.string().trim().max(120).optional(),
  events: z.array(analyticsBatchEventSchema).min(1).max(100),
});

export const killSwitchSchema = z.object({
  target: z.enum(['companion', 'promotions']),
  enabled: z.boolean(),
  reason: z.string().trim().min(3).max(300),
});

@Controller('v1/pet')
@UseGuards(UserAuthGuard)
export class PetController {
  constructor(private readonly pet: PetService) {}

  @Get('me')
  me(@CurrentUser() user: User) {
    return this.pet.getMe(user.id);
  }

  @Get('context')
  context(
    @CurrentUser() user: User,
    @Query('route') route?: string,
    @Query('sessionId') sessionId?: string,
  ) {
    return this.pet.getContext(user.id, route, sessionId);
  }

  @Put('preferences')
  preferences(@CurrentUser() user: User, @Body(new ZodPipe(petPreferencesPatchSchema)) body: PetPreferencesPatch) {
    return this.pet.savePreferences(user.id, body);
  }

  @Put('history')
  history(@CurrentUser() user: User, @Body(new ZodPipe(historySchema)) body: z.infer<typeof historySchema>) {
    return this.pet.saveHistory(user.id, body.tutorialId, body.status, body.version ?? 1);
  }

  @Post('events')
  event(@CurrentUser() user: User, @Body(new ZodPipe(eventSchema)) body: z.infer<typeof eventSchema>) {
    return this.pet.recordEvent(user.id, body);
  }

  @Post('delivery')
  delivery(@CurrentUser() user: User, @Body(new ZodPipe(deliverySchema)) body: DeliveryRecordInput) {
    return this.pet.recordDelivery(user.id, body);
  }

  @Get('collective-model')
  collectiveModel() {
    throw new ForbiddenException('Operational intelligence controls are restricted to administrators');
  }

  @Post('analytics/batch')
  analyticsBatch(@CurrentUser() user: User, @Body(new ZodPipe(analyticsBatchSchema)) body: AnalyticsBatchInput) {
    return this.pet.recordAnalyticsBatch(user.id, body);
  }

  @Get('psychology')
  psychology(@CurrentUser() _user: User) {
    throw new ForbiddenException('Operational intelligence controls are restricted to administrators');
  }

  @Put('psychology')
  updatePsychology(@CurrentUser() _user: User, @Body() _body?: PsychologyPatchInput) {
    throw new ForbiddenException('Operational intelligence controls are restricted to administrators');
  }
}

@Controller('v1/admin/pet')
@UseGuards(AdminAuthGuard)
export class AdminPetController {
  constructor(
    private readonly pet: PetService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  @Get('analytics')
  @RequirePermission(Permission.CONFIG_READ)
  analytics() {
    return this.pet.getAnalytics();
  }

  @Get('collective-model')
  @RequirePermission(Permission.CONFIG_READ)
  collectiveModel() {
    return this.pet.getCollectiveModel();
  }

  @Post('collective-model/retrain')
  @RequirePermission(Permission.CONFIG_WRITE)
  async retrainCollectiveModel(@AdminActor() actor?: AuditActor) {
    return this.executeCollectiveTrain(actor, 'manual_retrain', 'pet.collective_model.retrain');
  }

  @Post('collective-model/train')
  @RequirePermission(Permission.CONFIG_WRITE)
  async trainCollectiveModel(@AdminActor() actor?: AuditActor) {
    return this.executeCollectiveTrain(actor, 'manual_train', 'pet.collective_model.train');
  }

  private async executeCollectiveTrain(
    actor: AuditActor | undefined,
    reason: string,
    auditAction: 'pet.collective_model.retrain' | 'pet.collective_model.train',
  ) {
    const safeActor: AuditActor = actor ?? { type: 'ADMIN', id: null };
    const result = await this.pet.retrainCollectiveModel(reason, safeActor.id ?? undefined);
    await this.audit?.log?.(safeActor, {
      action: auditAction,
      entityType: 'CollectiveLearningModel',
      entityId: String(result.modelVersion),
      meta: {
        modelVersion: result.modelVersion,
        sampleCount: result.sampleCount,
        reason,
        usersProfiled: result.trainingSummary?.usersProfiled ?? 0,
      },
    });
    return result;
  }

  @Post('kill-switch')
  @RequirePermission(Permission.CONFIG_WRITE)
  async killSwitch(
    @Body(new ZodPipe(killSwitchSchema)) body: z.infer<typeof killSwitchSchema>,
    @AdminActor() actor?: AuditActor,
  ) {
    const safeActor: AuditActor = actor ?? { type: 'ADMIN', id: null };
    const result = await this.pet.setKillSwitch(body, safeActor);
    await this.audit?.log?.(safeActor, {
      action: 'pet.kill_switch',
      entityType: 'AppConfig',
      entityId: 'pet.published',
      before: result.before,
      after: result.after,
      meta: { target: body.target, enabled: body.enabled, reason: body.reason },
    });
    return result;
  }

  @Get('psychology-summary')
  @RequirePermission(Permission.CONFIG_READ)
  psychologySummary() {
    return this.pet.getPsychologySummary();
  }

  @Post('simulate')
  @RequirePermission(Permission.CONFIG_READ)
  simulate(
    @Body(
      new ZodPipe(
        z.object({
          userId: z.string().min(1).max(60).optional(),
          scenario: z
            .enum(['newcomer', 'active_free', 'shortfall_buyer', 'minor', 'pending_support', 'opted_out'])
            .default('active_free'),
          route: z.string().regex(/^\/[a-zA-Z0-9/_:-]*$/).max(180).default('/home'),
          useDraft: z.boolean().default(true),
          draftConfig: petConfigSchema.optional(),
        }),
      ),
    )
    body: {
      userId?: string;
      scenario: 'newcomer' | 'active_free' | 'shortfall_buyer' | 'minor' | 'pending_support' | 'opted_out';
      route: string;
      useDraft: boolean;
      draftConfig?: PetConfig;
    },
  ) {
    return this.pet.simulate(body);
  }
}
