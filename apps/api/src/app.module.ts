import { EnterpriseAnalyticsController } from './admin/enterprise-analytics.controller';
import { EnterpriseExportsController } from './admin/enterprise-exports.controller';
import { EnterpriseOperationsController } from './admin/enterprise-operations.controller';
import { EnterprisePaymentsController } from './admin/enterprise-payments.controller';
import { EnterpriseSecurityController } from './admin/enterprise-security.controller';
import { EnterpriseMonitoringController } from './admin/enterprise.controller';
import { SecurityEnforcerMiddleware } from './admin/security-enforcer.middleware';
import { PetController, AdminPetController } from './pet/pet.controller';
import { PetService } from './pet/pet.service';
import { Controller, Get, Global, type MiddlewareConsumer, Module, type NestModule, type OnModuleDestroy, Res } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { monitorEventLoopDelay } from 'perf_hooks';
import type { Response } from 'express';
import { lifecycle } from './common/lifecycle';
import { ResilientThrottlerStorage } from './common/resilient-throttler-storage';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { SkipThrottle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import Redis from 'ioredis';
import { AdminAuthController, AdminController } from './admin/admin.controller';
import { AdminFinanceController, AdminResultsController, AdminStoreController, AdminSupportController, AdminTestsController } from './admin/admin-ops.controller';
import { MonitoringService } from './admin/services';
import { AttemptsService } from './attempts/attempts.service';
import { MissionsService, XpService } from './engagement/engagement.services';
import { NotificationsService } from './notifications/notifications.service';
import { PushWorker } from './notifications/push.worker';
import { CampaignsService } from './notifications/campaigns.service';
import { NotificationScheduler } from './notifications/scheduler.service';
import { AdminNotificationsController, MeNotificationsController } from './notifications/notifications.controller';
import { CompeteAdminController } from './duels/compete-admin.controller';
import { CompeteAdminService } from './duels/compete-admin.service';
import { CompeteController } from './duels/compete.controller';
import { CompetePolicyService } from './duels/compete-policy.service';
import { CompeteService } from './duels/compete.service';
import { DuelsService } from './duels/duels.service';
import { DuelsGateway } from './duels/duels.gateway';
import { AdminDuelsController, AdminPaidDuelsController, DuelsController } from './duels/duels.controller';
import { PaidDuelsService } from './duels/paid-duels.service';
import { StakeDuelCategoriesService } from './duels/stake-duel-categories.service';
import { QuestionSelectionService } from './duels/question-selection.service';
import { LedgerService } from './payments/ledger.service';
import { PaymentsService } from './payments/payments.service';
import { PublicController } from './public.controller';
import { ResultsService } from './results/results.service';
import { StoreService } from './store/store.service';
import { StudentController, SupportController } from './student.controller';
import { TestsService } from './tests/tests.service';
import { RegistrationsService } from './tournaments/registrations.service';
import { AdminConfigController, PublicConfigController } from './app-config/app-config.controller';
import { AppConfigService } from './app-config/app-config.service';
import { AuthController, MeController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { AdminTaxonomyController, CatalogController, OptionalJwtAuthGuard } from './catalog/catalog.controller';
import { ExamHubService } from './catalog/exam-hub.service';
import { AdminCmsController, HomeController } from './cms/cms.controller';
import { AdminAuthGuard, UserAuthGuard } from './common/auth.guards';
import { AuditService } from './common/audit.service';
import { PrismaService } from './common/prisma.service';
import { buildRedisOptions, RedisService } from './common/redis.service';
import { runtimeMetrics } from './common/runtime-metrics';
import { PrivateStorageService, StorageService } from './common/storage.service';
import { TokensService } from './common/tokens.service';
import { TelemetryController } from './telemetry/telemetry.controller';
import { TelemetryService } from './telemetry/telemetry.service';
import { ImportJobsController } from './questions/import-jobs.controller';
import { ImportJobsService } from './questions/import-jobs.service';
import { ImportService } from './questions/import.service';
import { AdminQuestionsController } from './questions/questions.controller';
import { QuestionsService } from './questions/questions.service';
import { PracticeModule } from './practice/practice.module';
import { NotebookModule } from './notebook/notebook.module';
import { AdminTournamentsController, TournamentsController } from './tournaments/tournaments.controller';
import { TournamentsService } from './tournaments/tournaments.service';
import { AdminWalletController, WalletController } from './wallet/wallet.controller';
import { ReferralController } from './referral/referral.controller';
import { ReferralService } from './referral/referral.service';
import { FirebaseVerifier } from './auth/firebase-verifier';
import { WalletService } from './wallet/wallet.service';
import { GameCoinsService } from './engagement/game-coins.service';
import { AnswerAnalysisService } from './proctoring/answer-analysis.service';
import { AttestationService } from './proctoring/attestation.service';
import { LiveKitService } from './proctoring/livekit.service';
import { AdminProctorController, ProctorController } from './proctoring/proctoring.controller';
import { ProctoringGateway } from './proctoring/proctoring.gateway';
import { ProctorBus, ProctoringService } from './proctoring/proctoring.service';
import { AiModule } from './ai/ai.module';
import { PingController } from './ping.controller';

// Event-loop delay since the last /health read: the earliest sign a replica is CPU-saturated (and what a load balancer or autoscaler should watch).
const loopDelay = monitorEventLoopDelay({ resolution: 20 });
loopDelay.enable();

@Controller()
class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly storage: StorageService,
  ) {}

  /** 503 when the database is unreachable (so a load balancer stops routing here); Redis trouble is reported as `degraded`. */
  @SkipThrottle()
  @Get('health')
  async health(@Res({ passthrough: true }) res: Response) {
    const eventLoopLagMs = { p50: Math.round(loopDelay.percentile(50) / 1e6), p99: Math.round(loopDelay.percentile(99) / 1e6), max: Math.round(loopDelay.max / 1e6) };
    loopDelay.reset();
    const [db, redis] = await Promise.all([
      // A load balancer needs a prompt verdict: an unreachable database must read as DOWN promptly, not after Prisma's own timeouts.
      Promise.race([this.prisma.$queryRaw`SELECT 1`.then(() => true, () => false), new Promise<boolean>((r) => setTimeout(() => r(false), 2500))]),
      this.redis.ping().then((r) => r, () => 'DOWN'),
    ]);
    // Draining (SIGTERM received): tell the load balancer to stop sending traffic while in-flight requests finish.
    if (!db || lifecycle.draining) res.status(503);
    const snap = runtimeMetrics.snapshot();
    return {
      ok: db && !lifecycle.draining,
      status: lifecycle.draining ? 'draining' : !db ? 'down' : redis === 'DOWN' ? 'degraded' : 'ok',
      db,
      redis,
      storage: this.storage.isExternalEnabled() ? 's3' : 'local',
      duelsEngineEnabled: process.env.DUELS_ENGINE_ENABLED !== 'false',
      uptimeSec: snap.uptimeSec,
      memory: { rssMb: snap.memory.rssMb, heapUsedMb: snap.memory.heapUsedMb },
      eventLoopLagMs,
      time: new Date().toISOString(),
    };
  }
}

@Global()
@Module({
  imports: [JwtModule.register({})],
  providers: [PrismaService, RedisService, AuditService, TokensService, StorageService, PrivateStorageService, AppConfigService, UserAuthGuard, AdminAuthGuard, XpService, NotificationsService, MissionsService, LedgerService, WalletService, GameCoinsService, TelemetryService, SecurityEnforcerMiddleware],
  exports: [PrismaService, RedisService, AuditService, TokensService, StorageService, PrivateStorageService, AppConfigService, UserAuthGuard, AdminAuthGuard, JwtModule, XpService, NotificationsService, MissionsService, LedgerService, WalletService, GameCoinsService, TelemetryService, SecurityEnforcerMiddleware],
})
class CoreModule {}

/** Push delivery, campaigns and automatic reminders. */
@Module({
  providers: [PushWorker, CampaignsService, NotificationScheduler],
  controllers: [MeNotificationsController, AdminNotificationsController],
})
class NotificationsModule {}

/** 1v1 duels & Compete hub: matchmaking, live engine (Socket.IO /duels), ratings, policies, seasons, and bots. */
@Module({
  providers: [DuelsService, DuelsGateway, PaidDuelsService, StakeDuelCategoriesService, QuestionSelectionService, CompetePolicyService, CompeteService, CompeteAdminService],
  exports: [PaidDuelsService, StakeDuelCategoriesService, DuelsService],
  controllers: [DuelsController, AdminDuelsController, AdminPaidDuelsController, CompeteController, CompeteAdminController],
})
class DuelsModule {}

/** Tests, attempts, payments, registrations, results and the store: the competition engine. */
@Module({
  providers: [AttemptsService, PaymentsService, ResultsService, RegistrationsService, StoreService, TestsService],
  exports: [AttemptsService, PaymentsService, ResultsService, RegistrationsService, StoreService, TestsService],
  controllers: [StudentController, SupportController, PublicController, AdminTestsController, AdminStoreController, AdminFinanceController, AdminResultsController, AdminSupportController],
})
class CompetitionModule {}

/** Proctoring: device pre-check, flags with evidence, rules, live monitoring (/proctor socket, LiveKit). */
@Module({
  imports: [CompetitionModule],
  providers: [ProctoringService, ProctoringGateway, ProctorBus, LiveKitService, AttestationService, AnswerAnalysisService],
  controllers: [ProctorController, AdminProctorController],
})
class ProctoringModule {}

/** Coin wallet: top-ups, earned coins, rewards catalog, redemptions, and referrals. */
@Module({ imports: [CompetitionModule], controllers: [WalletController, AdminWalletController, ReferralController], providers: [ReferralService], exports: [ReferralService] })
class WalletModule {}

@Module({ controllers: [AuthController, MeController], providers: [AuthService, FirebaseVerifier] })
class IdentityModule {}

@Module({
  imports: [CompetitionModule],
  controllers: [
    EnterpriseOperationsController,
    EnterpriseMonitoringController,
    EnterpriseSecurityController,
    EnterpriseAnalyticsController,
    EnterpriseExportsController,
    EnterprisePaymentsController,
    AdminAuthController,
    AdminController,
    AdminConfigController,
    PublicConfigController,
  ],
  providers: [
    MonitoringService,
  ],
  exports: [
    MonitoringService,
  ],
})
class AdminModule {}

@Module({ imports: [CompetitionModule], controllers: [TournamentsController, AdminTournamentsController], providers: [TournamentsService], exports: [TournamentsService] })
class TournamentsModule {}

@Module({
  imports: [CompetitionModule, TournamentsModule, DuelsModule, PracticeModule],
  controllers: [CatalogController, AdminTaxonomyController, AdminQuestionsController, ImportJobsController],
  providers: [ExamHubService, OptionalJwtAuthGuard, QuestionsService, ImportService, ImportJobsService],
  exports: [ExamHubService, QuestionsService, ImportService, ImportJobsService],
})
class ContentModule {}

@Module({ imports: [TournamentsModule, CompetitionModule, DuelsModule], controllers: [HomeController, AdminCmsController] })
class CmsModule {}

const throttlerRedis = process.env.REDIS_URL
  ? new Redis(process.env.REDIS_URL, buildRedisOptions(process.env.REDIS_URL, {
      keyPrefix: 'throttle:',
      ...(!process.env.REDIS_URL.trim().toLowerCase().startsWith('rediss://') && { commandTimeout: 1000 }),
    }))
  : null;
if (throttlerRedis) {
  throttlerRedis.on('error', () => undefined); // ResilientThrottlerStorage handles errors and logs rate-limited alerts
}

@Module({
  imports: [
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 300 }],
      // Shared counters across instances when Redis is configured.
      ...(throttlerRedis && {
        storage: new ResilientThrottlerStorage(new ThrottlerStorageRedisService(throttlerRedis)),
      }),
    }),
    CoreModule,
    CompetitionModule,
    NotificationsModule,
    DuelsModule,
    WalletModule,
    ProctoringModule,
    IdentityModule,
    AdminModule,
    ContentModule,
    PracticeModule,
    NotebookModule,
    TournamentsModule,
    CmsModule,
    AiModule,
  ],
  controllers: [HealthController, PingController, PetController, AdminPetController, TelemetryController],
  providers: [PetService, { provide: APP_GUARD, useClass: ThrottlerGuard }, { provide: APP_FILTER, useClass: AllExceptionsFilter }],
})
export class AppModule implements NestModule, OnModuleDestroy {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(SecurityEnforcerMiddleware).forRoutes('*');
  }

  async onModuleDestroy() {
    if (throttlerRedis) {
      await throttlerRedis.quit().catch(() => throttlerRedis.disconnect(false));
    }
  }
}
