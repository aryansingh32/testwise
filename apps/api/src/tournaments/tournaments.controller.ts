import { Body, Controller, Delete, Get, Optional, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { TournamentStatus } from '@prisma/client';
import { Permission, ruleChangeSchema, tournamentSchema, tournamentTransitionSchema, type TournamentInput } from '@testwise/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { AdminActor, AdminAuthGuard, RequirePermission } from '../common/auth.guards';
import type { AuditActor } from '../common/audit.service';
import { TokensService } from '../common/tokens.service';
import { ZodPipe } from '../common/zod.pipe';
import { TournamentsService } from './tournaments.service';

const updateSchema = z.object({
  tournament: tournamentSchema,
  change: ruleChangeSchema.partial().default({}),
});

const bulkStatusSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(100),
  to: z.enum(['DRAFT', 'SCHEDULED', 'REG_OPEN', 'REG_CLOSED', 'LIVE', 'IN_REVIEW', 'FINAL', 'REWARDS_APPROVED', 'CLOSED', 'CANCELLED']),
  reason: z.string().trim().max(300).optional(),
});

const roomCancelSchema = z.object({
  reason: z.string().trim().min(3).max(300),
});

@Controller('v1/tournaments')
export class TournamentsController {
  constructor(
    private readonly tournaments: TournamentsService,
    @Optional() private readonly tokens?: TokensService,
  ) {}

  @Get()
  async list(
    @Req() req: Request,
    @Query('group') group?: string,
    @Query('examId') examId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('chapterId') chapterId?: string,
    @Query('topicId') topicId?: string,
    @Query('eventCategory') eventCategory?: string,
    @Query('fundingSource') fundingSource?: string,
    @Query('entryMode') entryMode?: string,
    @Query('teamSize') teamSize?: string,
    @Query('format') format?: string,
  ) {
    let userId: string | null = null;
    const auth = req?.headers?.authorization;
    if (auth?.startsWith('Bearer ') && this.tokens) {
      try {
        const p = await this.tokens.verifyAccess('USER', auth.slice(7));
        userId = p.sub;
      } catch {
        userId = null;
      }
    }
    return this.tournaments.listPublic({
      group,
      examId,
      subjectId,
      chapterId,
      topicId,
      eventCategory,
      fundingSource,
      entryMode,
      teamSize,
      format,
      userId,
    });
  }

  @Get(':slug/rooms')
  async rooms(@Req() req: Request, @Param('slug') slug: string) {
    let userId: string | null = null;
    const auth = req?.headers?.authorization;
    if (auth?.startsWith('Bearer ') && this.tokens) {
      try {
        const p = await this.tokens.verifyAccess('USER', auth.slice(7));
        userId = p.sub;
      } catch {
        userId = null;
      }
    }
    return this.tournaments.roomsPublic(slug, userId);
  }

  @Get(':slug')
  detail(@Param('slug') slug: string) {
    return this.tournaments.detailPublic(slug);
  }
}

@Controller('v1/admin/tournaments')
@UseGuards(AdminAuthGuard)
export class AdminTournamentsController {
  constructor(private readonly tournaments: TournamentsService) {}

  @Get()
  @RequirePermission(Permission.TOURNAMENT_READ)
  list(@Query('status') status?: TournamentStatus, @Query('q') q?: string) {
    return this.tournaments.listAdmin({ status, q });
  }

  @Get(':id/rooms')
  @RequirePermission(Permission.TOURNAMENT_READ)
  rooms(@Param('id') id: string) {
    return this.tournaments.roomsAdmin(id);
  }

  @Get(':id')
  @RequirePermission(Permission.TOURNAMENT_READ)
  get(@Param('id') id: string) {
    return this.tournaments.getAdmin(id);
  }

  @Post('bulk-status')
  @RequirePermission(Permission.TOURNAMENT_WRITE)
  bulkStatus(@Body(new ZodPipe(bulkStatusSchema)) body: z.infer<typeof bulkStatusSchema>, @AdminActor() actor: AuditActor) {
    return this.tournaments.bulkTransition(body.ids, body.to, body.reason, actor);
  }

  @Post(':id/rooms/:roomId/cancel')
  @RequirePermission(Permission.TOURNAMENT_WRITE)
  cancelRoom(@Param('id') id: string, @Param('roomId') roomId: string, @Body(new ZodPipe(roomCancelSchema)) body: z.infer<typeof roomCancelSchema>, @AdminActor() actor: AuditActor) {
    return this.tournaments.cancelRoomAdmin(id, roomId, body.reason, actor);
  }

  @Post()
  @RequirePermission(Permission.TOURNAMENT_WRITE)
  create(@Body(new ZodPipe(tournamentSchema)) body: TournamentInput, @AdminActor() actor: AuditActor) {
    return this.tournaments.create(body, actor);
  }

  @Put(':id')
  @RequirePermission(Permission.TOURNAMENT_WRITE)
  update(@Param('id') id: string, @Body(new ZodPipe(updateSchema)) body: z.infer<typeof updateSchema>, @AdminActor() actor: AuditActor) {
    return this.tournaments.update(id, body.tournament, body.change, actor);
  }

  @Post(':id/duplicate')
  @RequirePermission(Permission.TOURNAMENT_WRITE)
  duplicate(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    return this.tournaments.duplicate(id, actor);
  }

  @Post(':id/transition')
  @RequirePermission(Permission.TOURNAMENT_WRITE)
  transition(@Param('id') id: string, @Body(new ZodPipe(tournamentTransitionSchema)) body: z.infer<typeof tournamentTransitionSchema>, @AdminActor() actor: AuditActor) {
    return this.tournaments.transition(id, body.to, body.reason, actor);
  }

  @Delete(':id')
  @RequirePermission(Permission.TOURNAMENT_WRITE)
  remove(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    return this.tournaments.remove(id, actor);
  }
}
