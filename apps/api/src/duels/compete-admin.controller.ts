import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import {
  Permission,
  competeSeasonSchema,
  cosmeticItemSchema,
  dailyChallengeSchema,
  legalPolicyVersionSchema,
  sponsorSchema,
  type CompeteSeasonInput,
  type CosmeticItemInput,
  type DailyChallengeInput,
  type LegalPolicyVersionInput,
  type SponsorInput,
} from '@testwise/shared';
import { z } from 'zod';
import { AdminActor, AdminAuthGuard, RequirePermission } from '../common/auth.guards';
import type { AuditActor } from '../common/audit.service';
import { ZodPipe } from '../common/zod.pipe';
import { CompeteAdminService } from './compete-admin.service';

const draftSchema = z.object({
  targetKey: z.string().min(2).max(80),
  payload: z.unknown(),
  note: z.string().max(500).optional(),
});

const publishSchema = z.object({
  targetKey: z.string().min(2).max(80),
  payload: z.unknown(),
  expectedVersion: z.number().int().min(0).optional(),
});

const rollbackSchema = z.object({
  version: z.number().int().min(1),
  expectedVersion: z.number().int().min(0),
});

const emergencySchema = z.object({
  disabled: z.boolean(),
  reason: z.string().max(500).optional(),
});

@Controller('v1/admin/compete')
@UseGuards(AdminAuthGuard)
export class CompeteAdminController {
  constructor(private readonly adminCompete: CompeteAdminService) {}

  @Get('overview')
  @RequirePermission(Permission.ANALYTICS_READ)
  overview(@Query('days') days?: string) {
    return this.adminCompete.getOverview(Number(days) || 30);
  }

  @Get('bi')
  @RequirePermission(Permission.ANALYTICS_READ)
  bi(@Query('days') days?: string) {
    return this.adminCompete.getBiAnalytics(Number(days) || 30);
  }

  // ---- Config Draft -> Publish -> History -> Rollback ----

  @Post('config/draft')
  @RequirePermission(Permission.COMPETE_WRITE)
  saveDraft(@Body(new ZodPipe(draftSchema)) body: z.infer<typeof draftSchema>, @AdminActor() actor: AuditActor) {
    return this.adminCompete.saveDraft(body.targetKey, body.payload, body.note, actor);
  }

  @Post('config/publish')
  @RequirePermission(Permission.CONFIG_WRITE)
  publishDraft(@Body(new ZodPipe(publishSchema)) body: z.infer<typeof publishSchema>, @AdminActor() actor: AuditActor) {
    return this.adminCompete.publishDraft(body.targetKey, body.payload, body.expectedVersion, actor);
  }

  @Delete('config/draft')
  @RequirePermission(Permission.COMPETE_WRITE)
  discardDraft(@AdminActor() actor: AuditActor) {
    return this.adminCompete.discardDraft(actor);
  }

  @Get('config/:key/history')
  @RequirePermission(Permission.CONFIG_READ)
  configHistory(@Param('key') key: string) {
    return this.adminCompete.configHistory(key);
  }

  @Post('config/:key/rollback')
  @RequirePermission(Permission.CONFIG_WRITE)
  rollbackConfig(
    @Param('key') key: string,
    @Body(new ZodPipe(rollbackSchema)) body: z.infer<typeof rollbackSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    return this.adminCompete.rollbackConfig(key, body.version, body.expectedVersion, actor);
  }

  // ---- Legal Jurisdiction Policies (draft -> submit -> approve / emergency disable) ----

  @Post('legal')
  @RequirePermission(Permission.LEGAL_WRITE)
  createLegal(@Body(new ZodPipe(legalPolicyVersionSchema)) body: LegalPolicyVersionInput, @AdminActor() actor: AuditActor) {
    return this.adminCompete.createLegalPolicy(body, actor);
  }

  @Post('legal/:id/submit')
  @RequirePermission(Permission.LEGAL_WRITE)
  submitLegal(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    return this.adminCompete.submitLegalPolicy(id, actor);
  }

  @Post('legal/:id/approve')
  @RequirePermission(Permission.LEGAL_APPROVE)
  approveLegal(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    return this.adminCompete.approveLegalPolicy(id, actor);
  }

  @Post('legal/:id/emergency')
  @RequirePermission(Permission.LEGAL_APPROVE)
  emergencyLegal(
    @Param('id') id: string,
    @Body(new ZodPipe(emergencySchema)) body: z.infer<typeof emergencySchema>,
    @AdminActor() actor: AuditActor,
  ) {
    return this.adminCompete.emergencyDisableLegalPolicy(id, body.disabled, body.reason, actor);
  }

  @Get('legal/preview')
  @RequirePermission(Permission.LEGAL_READ)
  previewLegal(@Query('jurisdiction') jurisdiction = 'IN', @Query('minor') minor = 'false') {
    return this.adminCompete.evaluateJurisdictionPreview(jurisdiction, minor === 'true');
  }

  // ---- Daily Challenges, Seasons, Sponsors, Cosmetics, Weekly Crowns ----

  @Post('daily-challenges')
  @RequirePermission(Permission.COMPETE_WRITE)
  upsertDailyChallenge(@Body(new ZodPipe(dailyChallengeSchema)) body: DailyChallengeInput, @AdminActor() actor: AuditActor) {
    return this.adminCompete.upsertDailyChallenge(body, actor);
  }

  @Post('seasons')
  @RequirePermission(Permission.COMPETE_WRITE)
  createSeason(@Body(new ZodPipe(competeSeasonSchema)) body: CompeteSeasonInput, @AdminActor() actor: AuditActor) {
    return this.adminCompete.saveSeason(body, undefined, actor);
  }

  @Put('seasons/:id')
  @RequirePermission(Permission.COMPETE_WRITE)
  updateSeason(
    @Param('id') id: string,
    @Body(new ZodPipe(competeSeasonSchema)) body: CompeteSeasonInput,
    @AdminActor() actor: AuditActor,
  ) {
    return this.adminCompete.saveSeason(body, id, actor);
  }

  @Post('seasons/:id/finalize')
  @RequirePermission(Permission.COMPETE_WRITE)
  finalizeSeason(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    return this.adminCompete.finalizeSeason(id, actor);
  }

  @Post('sponsors')
  @RequirePermission(Permission.COMPETE_WRITE)
  createSponsor(@Body(new ZodPipe(sponsorSchema)) body: SponsorInput, @AdminActor() actor: AuditActor) {
    return this.adminCompete.saveSponsor(body, undefined, actor);
  }

  @Put('sponsors/:id')
  @RequirePermission(Permission.COMPETE_WRITE)
  updateSponsor(@Param('id') id: string, @Body(new ZodPipe(sponsorSchema)) body: SponsorInput, @AdminActor() actor: AuditActor) {
    return this.adminCompete.saveSponsor(body, id, actor);
  }

  @Post('cosmetics')
  @RequirePermission(Permission.COMPETE_WRITE)
  createCosmetic(@Body(new ZodPipe(cosmeticItemSchema)) body: CosmeticItemInput, @AdminActor() actor: AuditActor) {
    return this.adminCompete.saveCosmetic(body, undefined, actor);
  }

  @Put('cosmetics/:id')
  @RequirePermission(Permission.COMPETE_WRITE)
  updateCosmetic(@Param('id') id: string, @Body(new ZodPipe(cosmeticItemSchema)) body: CosmeticItemInput, @AdminActor() actor: AuditActor) {
    return this.adminCompete.saveCosmetic(body, id, actor);
  }

  @Post('crowns/compute')
  @RequirePermission(Permission.COMPETE_WRITE)
  computeCrowns(@AdminActor() actor: AuditActor, @Body('weekKey') weekKey?: string) {
    return this.adminCompete.computeWeeklyCrowns(actor, weekKey);
  }

  @Get('reconciliation')
  @RequirePermission(Permission.FINANCE_READ)
  reconciliation() {
    return this.adminCompete.reconciliation();
  }
}
