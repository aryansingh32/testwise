import { Controller, Get, Res } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';

@Controller()
export class PingController {
  /** Lightweight keepalive endpoint; returns immediately without touching PostgreSQL or Redis. */
  @SkipThrottle()
  @Get('ping')
  ping(@Res() res: Response) {
    res.status(200).send('OK');
  }
}
