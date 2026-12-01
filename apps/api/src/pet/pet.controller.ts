import { Body, Controller, Get, Post, Put, UseGuards } from '@nestjs/common';
import type { User } from '@prisma/client';
import { PET_EVENT_NAMES, Permission, petConfigSchema, petPreferencesSchema, type PetConfig } from '@testwise/shared';
import { z } from 'zod';
import { AdminAuthGuard, CurrentUser, RequirePermission, UserAuthGuard } from '../common/auth.guards';
import { ZodPipe } from '../common/zod.pipe';
import { PetService } from './pet.service';

const historySchema = z.object({
  tutorialId: z.string().regex(/^[a-z0-9_.-]{1,80}$/),
  status: z.enum(['started', 'acknowledged', 'completed', 'skipped', 'dismissed', 'expired']),
});

const eventSchema = z.object({
  event: z.enum(PET_EVENT_NAMES),
  tutorialId: z.string().regex(/^[a-z0-9_.-]{1,80}$/).optional(),
  route: z.string().regex(/^\/[a-zA-Z0-9/_-]*$/).max(180),
  experiment: z.string().regex(/^[a-z0-9_-]{1,40}$/),
  dedupeKey: z.string().regex(/^[a-zA-Z0-9_.:-]{1,120}$/).optional(),
  dedupeWindowSeconds: z.number().int().min(10).max(86400).optional(),
  meta: z.record(z.string().max(40), z.union([z.string().max(120), z.number(), z.boolean(), z.null()])).optional(),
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
  context(@CurrentUser() user: User) {
    return this.pet.getContext(user.id);
  }

  @Put('preferences')
  preferences(@CurrentUser() user: User, @Body(new ZodPipe(petPreferencesSchema)) body: z.infer<typeof petPreferencesSchema>) {
    return this.pet.savePreferences(user.id, body);
  }

  @Put('history')
  history(@CurrentUser() user: User, @Body(new ZodPipe(historySchema)) body: z.infer<typeof historySchema>) {
    return this.pet.saveHistory(user.id, body.tutorialId, body.status);
  }

  @Post('events')
  event(@CurrentUser() user: User, @Body(new ZodPipe(eventSchema)) body: z.infer<typeof eventSchema>) {
    return this.pet.recordEvent(user.id, body);
  }
}

@Controller('v1/admin/pet')
@UseGuards(AdminAuthGuard)
export class AdminPetController {
  constructor(private readonly pet: PetService) {}

  @Get('analytics')
  @RequirePermission(Permission.CONFIG_READ)
  analytics() {
    return this.pet.getAnalytics();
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
          route: z.string().regex(/^\/[a-zA-Z0-9/_-]*$/).max(180).default('/home'),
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
