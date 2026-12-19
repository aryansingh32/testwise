import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Optional, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { User } from '@prisma/client';
import {
  adminPaidDuelRoomUpdateSchema,
  botPersonaSchema,
  duelCategoryCreateSchema,
  duelCategoryUpdateSchema,
  friendChallengeCreateSchema,
  paidDuelBulkCreateSchema,
  paidDuelJoinSeatSchema,
  paidDuelOfferSchema,
  paidDuelOfferUpdateSchema,
  Permission,
  type AdminPaidDuelRoomUpdateInput,
  type DuelCategoryCreateInput,
  type DuelCategoryUpdateInput,
  type FriendChallengeCreateInput,
  type PaidDuelJoinSeatInput,
} from '@testwise/shared';
import { z } from 'zod';
import { AdminActor, AdminAuthGuard, CurrentUser, RequirePermission, UserAuthGuard } from '../common/auth.guards';
import type { AuditActor } from '../common/audit.service';
import { ZodPipe } from '../common/zod.pipe';
import { DuelsService } from './duels.service';
import { PaidDuelsService } from './paid-duels.service';
import { StakeDuelCategoriesService } from './stake-duel-categories.service';

const challengeSchema = z.union([
  z.object({ examId: z.string().optional().nullable() }),
  friendChallengeCreateSchema,
]);

@Controller('v1/duels')
@UseGuards(UserAuthGuard)
export class DuelsController {
  constructor(
    private readonly duels: DuelsService,
    private readonly paid: PaidDuelsService,
    @Optional() private readonly stakeCategories?: StakeDuelCategoriesService,
  ) {}

  @Get('me')
  me(@CurrentUser() u: User) {
    return this.duels.profile(u.id);
  }

  @Get('history')
  history(
    @CurrentUser() u: User,
    @Query('examId') examId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('topicId') topicId?: string,
    @Query('mode') mode?: string,
  ) {
    return this.duels.history(u.id, {
      examId: examId || null,
      subjectId: subjectId || null,
      topicId: topicId || null,
      mode: mode || null,
    });
  }

  @Get('leaderboard')
  leaderboard(@CurrentUser() u: User, @Query('limit') limit?: string) {
    const parsedLimit = limit ? Math.min(200, Math.max(10, Number(limit) || 100)) : 100;
    return this.duels.leaderboard(u.id, parsedLimit);
  }

  /** Coin duels an admin has opened. Amounts and eligibility come from the server; the app only picks one. */
  @Get('paid')
  paidOffers(
    @CurrentUser() u: User,
    @Query('teamSize') teamSize?: string,
    @Query('examId') examId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('chapterId') chapterId?: string,
    @Query('topicId') topicId?: string,
    @Query('difficulty') difficulty?: string,
    @Query('status') status?: string,
    @Query('mine') mine?: string,
  ) {
    return this.paid.offers(u.id, {
      teamSize: teamSize || undefined,
      examId: examId || undefined,
      subjectId: subjectId || undefined,
      chapterId: chapterId || undefined,
      topicId: topicId || undefined,
      difficulty: difficulty || undefined,
      status: status || undefined,
      mine: mine === 'true',
    });
  }

  @Get('paid/categories')
  paidCategories(
    @CurrentUser() u: User,
    @Query('q') q?: string,
    @Query('format') format?: string,
    @Query('availability') availability?: string,
    @Query('status') status?: string,
    @Query('examId') examId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('minEntry') minEntry?: string,
    @Query('maxEntry') maxEntry?: string,
    @Query('date') date?: string,
    @Query('minSeats') minSeats?: string,
    @Query('sort') sort?: 'soonest' | 'newest' | 'fee_asc' | 'fee_desc',
  ) {
    return this.stakeCategories!.listCategories(u.id, {
      q: q || undefined,
      format: format || undefined,
      availability: availability || undefined,
      status: status || undefined,
      examId: examId || undefined,
      subjectId: subjectId || undefined,
      minEntry: minEntry !== undefined && minEntry !== '' ? Number(minEntry) : undefined,
      maxEntry: maxEntry !== undefined && maxEntry !== '' ? Number(maxEntry) : undefined,
      date: date || undefined,
      minSeats: minSeats !== undefined && minSeats !== '' ? Number(minSeats) : undefined,
      sort: sort || undefined,
    });
  }

  @Get('paid/categories/:id')
  paidCategoryDetail(@CurrentUser() u: User, @Param('id') id: string) {
    return this.stakeCategories!.getCategoryDetail(u.id, id);
  }

  @Get('paid/bookings')
  myPaidBookings(@CurrentUser() u: User) {
    return this.stakeCategories!.myBookings(u.id);
  }

  @Get('paid/bookings/reconcile/:key')
  reconcilePaidBooking(@CurrentUser() u: User, @Param('key') key: string) {
    return this.stakeCategories!.reconcileBooking(u.id, key);
  }

  @Get('paid/rooms/:id')
  paidRoomDetail(@CurrentUser() u: User, @Param('id') id: string) {
    return this.paid.roomDetail(u.id, id);
  }

  @Post('paid/offers/:id/join')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  joinPaid(
    @CurrentUser() u: User,
    @Param('id') id: string,
    @Body(new ZodPipe(paidDuelJoinSeatSchema.default({}))) body: PaidDuelJoinSeatInput,
  ) {
    return this.paid.join(u.id, id, body);
  }

  @Post('paid/rooms/:id/join')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  joinPaidRoom(
    @CurrentUser() u: User,
    @Param('id') id: string,
    @Body(new ZodPipe(paidDuelJoinSeatSchema.default({}))) body: PaidDuelJoinSeatInput,
  ) {
    return this.paid.joinRoom(u.id, id, body);
  }

  @Post('paid/rooms/:id/leave')
  @HttpCode(200)
  leavePaid() {
    throw new ForbiddenException(
      'Manual cancellation is not available once a room is booked. Confirmed seats refund 100% automatically only if cancelled by an admin or minimum room conditions are not met.',
    );
  }

  @Post('challenge')
  challenge(
    @CurrentUser() u: User,
    @Body(new ZodPipe(challengeSchema)) body: { examId?: string | null } & Partial<FriendChallengeCreateInput>,
  ) {
    return this.duels.createChallenge(u.id, body);
  }
}

const topUpSchema = z.object({ coins: z.number().int().min(1).max(100_000) });

@Controller('v1/admin/duels')
@UseGuards(AdminAuthGuard)
export class AdminDuelsController {
  constructor(private readonly duels: DuelsService) {}

  @Get('stats')
  @RequirePermission(Permission.TOURNAMENT_READ)
  stats() {
    return this.duels.stats();
  }

  @Get()
  @RequirePermission(Permission.TOURNAMENT_READ)
  recent() {
    return this.duels.recent();
  }

  @Get('bots')
  @RequirePermission(Permission.TOURNAMENT_READ)
  personas() {
    return this.duels.personas();
  }

  @Post('bots')
  @RequirePermission(Permission.CONFIG_WRITE)
  create(@Body(new ZodPipe(botPersonaSchema)) body: z.infer<typeof botPersonaSchema>, @AdminActor() actor: AuditActor) {
    return this.duels.savePersona(null, body, actor);
  }

  @Put('bots/:id')
  @RequirePermission(Permission.CONFIG_WRITE)
  update(@Param('id') id: string, @Body(new ZodPipe(botPersonaSchema)) body: z.infer<typeof botPersonaSchema>, @AdminActor() actor: AuditActor) {
    return this.duels.savePersona(id, body, actor);
  }

  @Post('bots/:id/topup')
  @RequirePermission(Permission.CONFIG_WRITE)
  topUp(@Param('id') id: string, @Body(new ZodPipe(topUpSchema)) body: { coins: number }, @AdminActor() actor: AuditActor) {
    return this.duels.topUpBot(id, body.coins, actor);
  }

  @Post('bots/topup-all')
  @RequirePermission(Permission.CONFIG_WRITE)
  topUpAll(@Body(new ZodPipe(topUpSchema)) body: { coins: number }, @AdminActor() actor: AuditActor) {
    return this.duels.topUpAllBots(body.coins, actor);
  }

  @Delete('bots/:id')
  @RequirePermission(Permission.CONFIG_WRITE)
  remove(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    return this.duels.deletePersona(id, actor);
  }

  @Get('bot-config')
  @RequirePermission(Permission.CONFIG_READ)
  botConfig() {
    return this.duels.botConfig();
  }

  @Patch('bot-config')
  @RequirePermission(Permission.CONFIG_WRITE)
  updateBotConfig(@Body() body: Record<string, unknown>, @AdminActor() actor: AuditActor) {
    const expectedVersion = typeof body.expectedVersion === 'number' ? body.expectedVersion : undefined;
    const { expectedVersion: _ev, ...patch } = body;
    return this.duels.updateBotConfig(patch, actor, expectedVersion);
  }
}


/** Admin: create and run batches of coin duels. */
@Controller('v1/admin/paid-duels')
@UseGuards(AdminAuthGuard)
export class AdminPaidDuelsController {
  constructor(
    private readonly paid: PaidDuelsService,
    @Optional() private readonly stakeCategories?: StakeDuelCategoriesService,
  ) {}

  @Get('categories')
  @RequirePermission(Permission.TOURNAMENT_READ)
  listCategories() {
    return this.stakeCategories!.adminCategories();
  }

  @Post('categories')
  @RequirePermission(Permission.TOURNAMENT_WRITE)
  createCategory(
    @Body(new ZodPipe(duelCategoryCreateSchema)) body: DuelCategoryCreateInput,
    @AdminActor() actor: AuditActor,
  ) {
    return this.stakeCategories!.createCategory(body, actor);
  }

  @Patch('categories/:id')
  @RequirePermission(Permission.TOURNAMENT_WRITE)
  updateCategory(
    @Param('id') id: string,
    @Body(new ZodPipe(duelCategoryUpdateSchema)) body: DuelCategoryUpdateInput,
    @AdminActor() actor: AuditActor,
  ) {
    return this.stakeCategories!.updateCategory(id, body, actor);
  }

  @Delete('categories/:id')
  @RequirePermission(Permission.TOURNAMENT_WRITE)
  deleteCategory(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    return this.stakeCategories!.deleteCategory(id, actor);
  }

  @Patch('rooms/:id')
  @RequirePermission(Permission.TOURNAMENT_WRITE)
  updateRoom(
    @Param('id') id: string,
    @Body(new ZodPipe(adminPaidDuelRoomUpdateSchema)) body: AdminPaidDuelRoomUpdateInput,
    @AdminActor() actor: AuditActor,
  ) {
    return this.stakeCategories!.updateAdminRoom(id, body, actor);
  }

  @Get()
  @RequirePermission(Permission.TOURNAMENT_READ)
  list() {
    return this.paid.adminOffers();
  }

  @Post()
  @RequirePermission(Permission.TOURNAMENT_WRITE)
  create(@Body(new ZodPipe(paidDuelOfferSchema)) body: z.infer<typeof paidDuelOfferSchema>, @AdminActor() actor: AuditActor) {
    return this.paid.createOffer(body, actor);
  }

  @Post('bulk')
  @RequirePermission(Permission.TOURNAMENT_WRITE)
  createBulk(@Body(new ZodPipe(paidDuelBulkCreateSchema)) body: z.infer<typeof paidDuelBulkCreateSchema>, @AdminActor() actor: AuditActor) {
    return this.paid.createBulkOffers(body, actor);
  }

  @Patch(':id')
  @RequirePermission(Permission.TOURNAMENT_WRITE)
  update(@Param('id') id: string, @Body(new ZodPipe(paidDuelOfferUpdateSchema)) body: z.infer<typeof paidDuelOfferUpdateSchema>, @AdminActor() actor: AuditActor) {
    return this.paid.updateOffer(id, body, actor);
  }

  @Patch('rooms/:id/schedule')
  @RequirePermission(Permission.TOURNAMENT_WRITE)
  reschedule(
    @Param('id') id: string,
    @Body(new ZodPipe(z.object({ startsAt: z.iso.datetime({ offset: true }) }))) body: { startsAt: string },
    @AdminActor() actor: AuditActor,
  ) {
    return this.paid.rescheduleRoom(id, body.startsAt, actor);
  }

  @Post('rooms/:id/cancel')
  @HttpCode(200)
  @RequirePermission(Permission.TOURNAMENT_WRITE)
  cancel(@Param('id') id: string, @Body() body: { reason?: string } | undefined, @AdminActor() actor: AuditActor) {
    const reason = typeof body?.reason === 'string' && body.reason.trim().length >= 3 ? body.reason.trim() : 'cancelled by an admin';
    return this.paid.cancelRoom(id, reason, actor);
  }
}
