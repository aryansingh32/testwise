import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { userTelemetryBatchSchema, type UserTelemetryEventInput } from '@testwise/shared';
import type { Request, Response } from 'express';
import { TokensService } from '../common/tokens.service';
import { ZodPipe } from '../common/zod.pipe';
import { ensureVisitorCookie, normalizeIp, TelemetryService } from './telemetry.service';

@Controller('v1/telemetry')
export class TelemetryController {
  constructor(
    private readonly telemetry: TelemetryService,
    private readonly tokens: TokensService,
  ) {}

  @Post('events')
  @HttpCode(202)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  async ingest(
    @Body(new ZodPipe(userTelemetryBatchSchema)) body: { events: UserTelemetryEventInput[] },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    let userId: string | null = null;
    const auth = req.headers.authorization;
    if (auth?.startsWith('Bearer ')) {
      try {
        const payload = await this.tokens.verifyAccess('USER', auth.slice(7));
        userId = payload.sub;
      } catch {
        // Anonymous or expired token: still record visitor telemetry under visitorId cookie.
      }
    }
    const visitorId = body.events.find((e) => e.visitorId)?.visitorId || ensureVisitorCookie(req, res);
    res.setHeader('x-visitor-id', visitorId);

    const headerDeviceId =
      typeof req.headers['x-device-id'] === 'string' ? req.headers['x-device-id'].trim().slice(0, 160) || null : null;

    return this.telemetry.ingestBatch({
      userId,
      visitorId,
      ip: normalizeIp(req),
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
      headerDeviceId,
      events: body.events,
    });
  }
}
