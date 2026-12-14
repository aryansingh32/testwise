import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import type { User } from '@prisma/client';
import { competePreferencesSchema, type CompetePreferencesInput } from '@testwise/shared';
import { z } from 'zod';
import { CurrentUser, UserAuthGuard } from '../common/auth.guards';
import { ZodPipe } from '../common/zod.pipe';
import { CompetePolicyService } from './compete-policy.service';
import { CompeteService } from './compete.service';
import { DuelsService } from './duels.service';
import { QuestionSelectionService } from './question-selection.service';

const trackEventSchema = z.object({
  eventType: z.string().trim().min(2).max(80),
  meta: z.record(z.string(), z.unknown()).optional(),
});

@Controller('v1/compete')
@UseGuards(UserAuthGuard)
export class CompeteController {
  constructor(
    private readonly compete: CompeteService,
    private readonly selection: QuestionSelectionService,
    private readonly policy: CompetePolicyService,
    private readonly duels: DuelsService,
  ) {}

  @Get('bootstrap')
  bootstrap(@CurrentUser() u: User) {
    return this.compete.bootstrap(u.id);
  }

  @Get('preferences')
  getPreferences(@CurrentUser() u: User) {
    return this.compete.getPreferences(u.id);
  }

  @Put('preferences')
  savePreferences(@CurrentUser() u: User, @Body(new ZodPipe(competePreferencesSchema)) body: CompetePreferencesInput) {
    return this.compete.savePreferences(u.id, body);
  }

  @Get('taxonomy/availability')
  availability(
    @Query('examId') examId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('chapterId') chapterId?: string,
    @Query('topicId') topicId?: string,
    @Query('subtopicId') subtopicId?: string,
    @Query('difficulty') difficulty?: 'EASY' | 'MEDIUM' | 'HARD',
    @Query('language') language?: 'EN' | 'HI' | 'BILINGUAL',
    @Query('format') format?: string,
  ) {
    return this.selection.getAvailability({
      examId: examId || null,
      subjectId: subjectId || null,
      chapterId: chapterId || null,
      topicId: topicId || null,
      subtopicId: subtopicId || null,
      difficulty: difficulty || null,
      language: language || 'EN',
      format: format || null,
    });
  }

  @Get('stats')
  stats(@CurrentUser() u: User) {
    return this.compete.stats(u.id);
  }

  @Get('history')
  history(
    @CurrentUser() u: User,
    @Query('examId') examId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('topicId') topicId?: string,
    @Query('mode') mode?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const p = Math.max(1, Number(page) || 1);
    const ps = Math.min(50, Math.max(5, Number(pageSize) || 20));
    return this.duels.history(u.id, {
      examId: examId || null,
      subjectId: subjectId || null,
      topicId: topicId || null,
      mode: mode || null,
      take: ps,
      skip: (p - 1) * ps,
    });
  }

  @Get('leaderboard')
  leaderboard(
    @CurrentUser() u: User,
    @Query('category') category?: 'overall' | 'exam' | 'subject' | 'weekly' | 'seasonal' | 'friends' | 'institution',
    @Query('examId') examId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('seasonId') seasonId?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.compete.leaderboard(u.id, {
      category: category || 'overall',
      examId: examId || null,
      subjectId: subjectId || null,
      seasonId: seasonId || null,
      page: Number(page) || 1,
      pageSize: Number(pageSize) || 20,
    });
  }

  @Get('duels/:id/result')
  resultDetail(@CurrentUser() u: User, @Param('id') id: string) {
    return this.compete.duelResultDetail(id, u.id);
  }

  @Post('duels/:id/practice-sync')
  @HttpCode(200)
  async practiceSync(@CurrentUser() u: User, @Param('id') id: string) {
    // Ensure ownership first via duelResultDetail guard
    await this.compete.duelResultDetail(id, u.id);
    const synced = await this.duels.syncDuelTopicMastery(id);
    return { ok: true, newlySynced: synced };
  }

  @Get('challenges/:code')
  challengePreview(@CurrentUser() u: User, @Param('code') code: string) {
    return this.compete.challengePreview(code, u.id);
  }

  @Post('challenges/:id/cancel')
  @HttpCode(200)
  cancelChallenge(@CurrentUser() u: User, @Param('id') id: string) {
    return this.duels.cancelChallenge(u.id, id);
  }

  @Post('cosmetics/:id/acquire')
  @HttpCode(200)
  acquireCosmetic(@CurrentUser() u: User, @Param('id') id: string) {
    return this.compete.acquireCosmetic(u.id, id);
  }

  @Post('cosmetics/:id/equip')
  @HttpCode(200)
  equipCosmetic(@CurrentUser() u: User, @Param('id') id: string) {
    return this.compete.equipCosmetic(u.id, id);
  }

  @Get('legal')
  legalSummary(@CurrentUser() u: User) {
    return this.policy.evaluateUser(u.id);
  }

  @Post('events')
  @HttpCode(200)
  trackEvent(@CurrentUser() u: User, @Body(new ZodPipe(trackEventSchema)) body: z.infer<typeof trackEventSchema>) {
    return this.compete.trackEvent(u.id, body.eventType, body.meta);
  }
}
