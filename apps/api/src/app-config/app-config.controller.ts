import { Body, Controller, Get, Header, Param, Post, Put, UseGuards } from '@nestjs/common';
import { Permission } from '@testwise/shared';
import { AdminActor, AdminAuthGuard, RequirePermission } from '../common/auth.guards';
import type { AuditActor } from '../common/audit.service';
import { AppConfigService } from './app-config.service';

@Controller('v1/app')
export class PublicConfigController {
  constructor(private readonly config: AppConfigService) {}

  /** Settings the student app needs before login (login methods, maintenance, flags). */
  @Get('config')
  @Header('Cache-Control', 'public, max-age=15, stale-while-revalidate=60')
  getPublic() {
    return this.config.getPublic();
  }
}

@Controller('v1/admin/config')
@UseGuards(AdminAuthGuard)
export class AdminConfigController {
  constructor(private readonly config: AppConfigService) {}

  @Get()
  @RequirePermission(Permission.CONFIG_READ)
  list() {
    return this.config.listForAdmin();
  }

  @Get(':key/history')
  @RequirePermission(Permission.CONFIG_READ)
  history(@Param('key') key: string) {
    return this.config.history(key);
  }

  @Post(':key/preview')
  @RequirePermission(Permission.CONFIG_WRITE)
  preview(@Param('key') key: string, @Body() body: { value: unknown }) {
    return this.config.preview(key, body?.value);
  }

  @Post(':key/restore')
  @RequirePermission(Permission.CONFIG_WRITE)
  restore(@Param('key') key: string, @Body() body: { version: number; expectedVersion: number }, @AdminActor() actor: AuditActor) {
    return this.config.restore(key, body?.version, body?.expectedVersion, actor);
  }

  @Put(':key')
  @RequirePermission(Permission.CONFIG_WRITE)
  update(@Param('key') key: string, @Body() body: { value: unknown; expectedVersion?: number }, @AdminActor() actor: AuditActor) {
    return this.config.update(key, body?.value, actor, body?.expectedVersion);
  }
}
