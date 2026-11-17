import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { User } from '@prisma/client';
import { Permission } from '@testwise/shared';
import { z } from 'zod';
import { AdminAuthGuard, CurrentUser, RequirePermission, UserAuthGuard } from '../common/auth.guards';
import { ZodPipe } from '../common/zod.pipe';
import { ReferralService } from './referral.service';

const claimSchema = z.object({
  code: z.string().trim().min(3).max(20),
});

@Controller('v1/referral')
export class ReferralController {
  constructor(private readonly referral: ReferralService) {}

  @Get('stats')
  @UseGuards(UserAuthGuard)
  stats(@CurrentUser() u: User) {
    return this.referral.getStats(u.id);
  }

  @Post('claim')
  @UseGuards(UserAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  claim(@CurrentUser() u: User, @Body(new ZodPipe(claimSchema)) body: z.infer<typeof claimSchema>) {
    return this.referral.claim(u.id, body.code);
  }

  @Get('admin/stats')
  @UseGuards(AdminAuthGuard)
  @RequirePermission(Permission.WALLET_READ)
  adminStats() {
    return this.referral.adminStats();
  }
}
