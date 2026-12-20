# 02 — Architecture & Code Quality Review

**Audit Date:** 2026-12-20  
**Scope:** Monorepo boundaries (`packages/shared`, `apps/api`, `apps/admin`, `apps/mobile`), NestJS module graph, shared primitives (`apps/api/src/common/`), WebSocket adapters, duplication, and maintainability.  
**Mode:** Read-only code review (zero application source changes).  
**Baseline:** `HEAD 3e8ba661` · 4 workspace packages · 152 Prisma models (`apps/api/prisma/schema.prisma`) · 40 migrations · 49 `@Controller()` classes · 2 WebSocket gateways (`/duels`, `/proctor`) · 11 `AdaptiveScheduler` jobs · 34 `CONFIG_REGISTRY` keys · 213,958 total LOC across `packages/shared/src` and `apps/*/src`.

---

## Executive Summary

Testwise has solid foundational engineering choices in several areas: shared Zod validation schemas imported 254 times across API/Admin/Mobile (`@testwise/shared`), a clean single-flight `TtlCache` (`apps/api/src/common/ttl-cache.ts`), a non-overlapping `AdaptiveScheduler` designed for serverless Postgres/Redis autosuspend (`apps/api/src/common/adaptive-scheduler.ts`), bounded input depth checks before Zod parsing (`apps/api/src/common/input-budget.ts`), and graceful SIGTERM drain ordering in `apps/api/src/main.ts:107-137`.

However, rapid feature expansion has introduced structural debt: **one active EventEmitter listener leak causing `MaxListenersExceededWarning` at API startup**, **severe god-files (up to 5,458 LOC)**, **a `@Global()` `CoreModule` with 18 exports**, **dead/unregistered module artifacts (`CatalogModule`, `CmsService`)**, **duplicated IST timezone logic across 10 files**, and **unsafe Redis/WebSocket fallback boundaries**.

### Finding Counts

| Severity | Count | IDs |
|---|---|---|
| **P0** (Critical) | 0 | — |
| **P1** (High) | 5 | `ARCH-001` – `ARCH-005` |
| **P2** (Medium) | 7 | `ARCH-006` – `ARCH-012` |
| **P3** (Low) | 2 | `ARCH-013` – `ARCH-014` |
| **Total** | **14** | |

---

## Detailed Findings

### `ARCH-001` [P1] — `UserAuthGuard` Registers 11+ `user:invalidated` Listeners on `RedisService.local` (Live `MaxListenersExceededWarning`)

- **Evidence:**
  - `apps/api/src/common/redis.service.ts:41` — `private readonly local = new EventEmitter();` (Node default limit: **10** listeners per event; no `setMaxListeners()` call).
  - `apps/api/src/common/redis.service.ts:215-225` — `subscribe(channel, handler)` calls `this.local.on(channel, handler)` unconditionally with **no unsubscribe API**, no deduplication, and no `OnModuleDestroy` cleanup.
  - `apps/api/src/common/auth.guards.ts:37-54` — `UserAuthGuard.onModuleInit()` calls `this.redis.subscribe('user:invalidated', ...)` on every instantiated guard instance.
  - **12 modules** apply `@UseGuards(UserAuthGuard)` across controllers: `AppModule` (`pet/pet.controller.ts:92`), `AiModule` (`ai/ai.controller.ts:326`), `IdentityModule` (`auth/auth.controller.ts:58`), `ContentModule` (`catalog/catalog.controller.ts:188,219`), `CmsModule` (`cms/cms.controller.ts:78`), `DuelsModule` (`duels/duels.controller.ts:35`, `duels/compete.controller.ts:18`), `NotebookModule` (`notebook/notebook.controller.ts:75`), `NotificationsModule` (`notifications/notifications.controller.ts:27`), `PracticeModule` (`practice/practice.controller.ts:70`), `ProctoringModule` (`proctoring/proctoring.controller.ts:38-104`), `WalletModule` (`wallet/wallet.controller.ts:31`, `referral/referral.controller.ts:19,25`), and `CompetitionModule` (`student.controller.ts:41,338-408`).
- **Observed Impact:** Live API startup emits `MaxListenersExceededWarning` for **11 `user:invalidated` listeners** on `[EventEmitter]`. Each NestJS module context that resolves `@UseGuards(UserAuthGuard)` owns a separate `userCache` `Map` (up to 3,000 entries × ~11 instances = **33,000 cached `User` objects** per API worker instead of one shared 3,000-entry cache), inflating heap usage and duplicating listener dispatch on every suspension event.
- **Remediation:**
  1. Extract a single singleton `UserSessionCache` (or `UserAuthService`) provided/exported once from `CoreModule` that owns **one** `userCache` and registers **one** `user:invalidated` subscription (or register `UserAuthGuard` via `APP_GUARD` / singleton factory).
  2. Have `RedisService.subscribe()` return an `() => void` unsubscribe handle and support `setMaxListeners` explicitly where fan-out > 10 is genuinely intended (compare `runtimeMetrics.wakeBus` at `apps/api/src/common/runtime-metrics.ts:17`).
  3. Route admin suspension/deletion paths through `invalidateUser()` instead of duplicating `setJson('revoked:user:...')` + `publish('user:invalidated')` in 4 controllers (`admin.controller.ts:430-434`, `admin-ops.controller.ts:485-486`, `enterprise-security.controller.ts:314-315`, `enterprise-exports.controller.ts:306-307`).

---

### `ARCH-002` [P1] — Severe Monolithic Files Across API, Admin, Mobile, and Shared

- **Evidence (top files by `wc -l`):**
  | LOC | File |
  |---:|---|
  | 5,458 | `apps/admin/src/pages/QuestionEditor.tsx` |
  | 4,734 | `apps/api/src/pet/pet.service.ts` |
  | 4,633 | `apps/mobile/src/pet/intelligence.ts` |
  | 4,569 | `apps/mobile/src/pet/PetProvider.tsx` |
  | 3,897 | `apps/admin/src/components/PetStudioPanels.tsx` |
  | 3,405 | `apps/admin/src/pages/PetStudio.tsx` |
  | 2,835 | `apps/admin/src/pages/Taxonomy.tsx` |
  | 2,739 | `apps/api/src/pet/pet-training.ts` |
  | 2,713 | `apps/api/src/questions/import-jobs.service.ts` |
  | 2,618 | `packages/shared/src/pet.ts` |
  | 2,577 | `apps/api/src/duels/paid-duels.service.ts` |
  | 2,325 | `apps/api/src/practice/practice.service.ts` |
  | 1,996 | `apps/api/src/duels/duels.gateway.ts` |
  | 1,870 | `apps/api/src/notebook/notebook-pdf.service.ts` |
  | 1,847 | `apps/api/src/questions/questions.service.ts` |
  | 1,721 | `apps/api/src/store/store.service.ts` |
  | 1,642 | `apps/api/src/ai/ai-enrichment.service.ts` |
  | 1,615 | `apps/api/src/duels/compete.service.ts` |
  | 1,585 | `apps/api/src/catalog/exam-hub.service.ts` |
  | 1,394 | `apps/api/src/duels/stake-duel-categories.service.ts` |
  | 1,387 | `packages/shared/src/types-m3.ts` |
  | 1,379 | `apps/api/src/notebook/notebook.service.ts` |
  | 1,326 | `apps/api/src/duels/duels.service.ts` |
  | 1,155 | `apps/api/src/admin/services/monitoring.service.ts` |
  | 1,118 | `packages/shared/src/config.ts` |
  | 1,108 | `apps/api/src/catalog/catalog.controller.ts` |
  | 1,051 | `apps/admin/src/lib/question-bank.ts` |
- **Impact:** 27 files exceed 1,000 LOC and 11 exceed 2,500 LOC. `pet.service.ts` (4,734 LOC) mixes config management, context resolution, psychology, delivery attribution, simulation, and bandit orchestration. `duels.gateway.ts` (1,996 LOC) combines Socket.IO lifecycle, matchmaking, bot AI, live timer state machine, ghost playback, rematching, and settlement. This drives merge conflicts, bloated Jest mocking surfaces, slow typecheck/editor responsiveness, and hidden cross-cutting bugs (e.g., `ARCH-001`, `API-003`, `OBS-008`).
- **Remediation:** Decompose incrementally along existing domain seams: split `PetModule` services (`PetConfigService`, `PetContextService`, `PetAttributionService`, `PetSimulatorService`); split `DuelsGateway` into `MatchmakingCoordinator`, `DuelRoomEngine`, `RematchService`, and thin WS transport handlers; split `QuestionEditor.tsx` into section tabs/hooks; split `monitoring.service.ts` into `RequestLogStore`, `SloService`, `BusinessMetricsService`, and `FunnelService`.

---

### `ARCH-003` [P1] — `@Global()` `CoreModule` Over-Exposure & Unencapsulated Root `AppModule`

- **Evidence:**
  - `apps/api/src/app.module.ts:132-136` — `CoreModule` is marked `@Global()` and exports **18 providers**, including domain services (`XpService`, `NotificationsService`, `MissionsService`, `LedgerService`, `WalletService`, `GameCoinsService`, `TelemetryService`, `SecurityEnforcerMiddleware`) alongside infrastructure (`PrismaService`, `RedisService`, `StorageService`, `PrivateStorageService`, `JwtModule`).
  - `apps/api/src/app.module.ts:242-243` — Feature controllers `PetController`, `AdminPetController`, `TelemetryController`, plus `PetService` are registered directly on the root `AppModule` instead of `PetModule` and `TelemetryModule`.
  - `apps/api/src/app.module.ts:210-217` — `throttlerRedis` is constructed at **module import time** (top-level side effect before `bootstrap()` / `validateProductionEnvironment()` runs) and only closed in `AppModule.onModuleDestroy()`.
- **Impact:** Any module can silently inject wallet/ledger/XP/notifications without declaring dependencies, obscuring the dependency graph and preventing clean module-level testing or future service extraction. Importing `AppModule` in tests with `REDIS_URL` set opens a module-level Redis client regardless of test mocks.
- **Remediation:** Narrow `CoreModule` to pure cross-cutting infrastructure (`Prisma`, `Redis`, `Audit`, `Tokens`, `Storage`, `AppConfig`, `Auth`). Move `Pet*` into `PetModule`, `Telemetry*` into `TelemetryModule`, and domain services into `EngagementModule`/`WalletModule`/`NotificationsModule` imported explicitly where needed. Move `throttlerRedis` creation into `ThrottlerModule.forRootAsync()` factory.

---

### `ARCH-004` [P1] — `RedisService` In-Process Fallback Has Unbounded Cache, Unguarded `JSON.parse`, and Unguarded Lock Release

- **Evidence:**
  - `apps/api/src/common/redis.service.ts:44,159,170,192` — `localCache = new Map<string, { value: string; until: number }>()` has **no `maxEntries` cap and no expired-entry eviction** (contrast `TtlCache` at `apps/api/src/common/ttl-cache.ts:11-26`). During a Redis outage or local/dev run, every `incr('sec:abuse:' + ip)` or `dynrl:` key leaks memory indefinitely.
  - `apps/api/src/common/redis.service.ts:152` — `getJson<T>` runs `JSON.parse(raw)` with no `try/catch`; a corrupted or truncated Redis entry throws out of callers (including `UserAuthGuard` revocation checks!).
  - `apps/api/src/common/redis.service.ts:132-133` — `withLock` `finally` calls `this.client.eval(RELEASE_LOCK, ...)` directly instead of routing through `safe(...)`, hitting `commandTimeout` (2–3s) even when the circuit breaker `openUntil` is already open.
  - `apps/api/src/common/redis.service.ts:68-72` — When `REDIS_URL` is unset in non-production, `client` is `null`; `withLock` falls back to `localLocks`, which is safe only for single-process dev.
- **Impact:** Under a sustained Redis blip combined with diverse IPs/paths (`SecurityEnforcerMiddleware` line 206 `dynrl:*` + `TelemetryService` line 556 `sec:abuse:*`), Node heap grows without bound while lock release stalls background jobs by 2–3s each.
- **Remediation:** Cap `localCache` (e.g., LRU/expired sweep at 5,000 entries matching `TtlCache`), wrap `JSON.parse` in `try/catch` (returning `null` and logging/deleting corrupt key), and guard `RELEASE_LOCK` with `Date.now() >= this.openUntil`.

---

### `ARCH-005` [P1] — Synchronous Per-Request Dual-Write Coupling & N+1 DB Upserts in Telemetry Ingestion

- **Evidence:**
  - `apps/api/src/admin/request-monitor.ts:43-58` — On **every** HTTP response (`res.once('finish')`, excluding `/ping` and `/health`), fires both `monitoring.queueRequestLog(...)` and `telemetry.recordHttpActivity(...)`.
  - `apps/api/src/telemetry/telemetry.service.ts:518-552` — `recordHttpActivity` writes to `visitorSession` (`upsert`) on cache miss (`httpSessionCache` 30s TTL) and calls `redis.incr('sec:abuse:' + ip)` on every 401/403/429.
  - `apps/api/src/telemetry/telemetry.service.ts:255-261` — `ingestBatch` runs `userTelemetryEvent.updateMany(...)` scanning the last 24h for every authenticated telemetry batch.
  - `apps/api/src/telemetry/telemetry.service.ts:386-447` — `aggregateUserTelemetry` iterates sequentially with `await` inside `for (const [route, agg] of routeMap)` (`$executeRaw` upsert) and `for (const item of elementMap.values())` (`userElementStat.upsert`), causing up to **O(batchSize) sequential DB round-trips** per `POST /v1/telemetry/events` (up to 100 events/batch).
- **Impact:** Telemetry ingestion creates heavy DB write amplification on the primary PostgreSQL database shared with live exams, tournaments, and wallet transactions. Under traffic spikes, telemetry connection pressure competes directly with transactional traffic.
- **Remediation:** Batch `UserRouteStat` and `UserElementStat` upserts using single multi-row `INSERT ... ON CONFLICT DO UPDATE` statements; move `ingestBatch` persistence and `updateMany` login-backfill to a buffered queue/background worker (similar to `MonitoringService`, but with retry/backpressure); deduplicate `visitorSession` HTTP heartbeats strictly by session window rather than per `(sessionId, route)`.

---

### `ARCH-006` [P2] — Orphaned `CatalogModule` Never Imported in `AppModule`

- **Evidence:**
  - `apps/api/src/catalog/catalog.module.ts:1-10` defines `@Module({ controllers: [CatalogController, AdminTaxonomyController], providers: [ExamHubService, OptionalJwtAuthGuard], exports: [ExamHubService] }) export class CatalogModule {}`.
  - `apps/api/src/app.module.ts:183-188` never imports `CatalogModule`; instead `ContentModule` directly re-registers `CatalogController`, `AdminTaxonomyController`, `ExamHubService`, and `OptionalJwtAuthGuard` alongside `AdminQuestionsController`, `ImportJobsController`, `QuestionsService`, `ImportService`, and `ImportJobsService`.
- **Impact:** Misleading architecture — developers editing `CatalogModule` imports/providers see zero runtime effect, and drift between the two module definitions risks runtime DI bugs if someone later imports `CatalogModule`.
- **Remediation:** Delete `catalog.module.ts` or import `CatalogModule` inside `ContentModule` (removing duplicate declarations in `app.module.ts:185-186`).

---

### `ARCH-007` [P2] — Unregistered `CmsService` Class (`@Injectable()`)

- **Evidence:**
  - `apps/api/src/cms/cms.service.ts:273-279` declares `@Injectable() export class CmsService { constructor(@Optional() private readonly redis?: RedisService) {} invalidateCache() { ... } }`.
  - `apps/api/src/app.module.ts:191` defines `CmsModule` with `controllers: [HomeController, AdminCmsController]` and **no `providers` array**. `CmsService` is never referenced by any controller, module, or test across the repo.
  - `apps/api/src/cms/cms.controller.ts:50-63` imports module-level helper functions (`createHomeSharedCache`, `invalidateHomeCache`, `toBannerDto`, etc.) directly from `./cms.service`.
- **Impact:** Dead injectable class creates confusion and breaks NestJS DI conventions (the `activeHomeCaches` module-level `Set<TtlCache>` at `cms.service.ts:80` also shares global mutable state outside DI).
- **Remediation:** Either register `CmsService` properly in `CmsModule` (and move `activeHomeCaches` / `invalidateCache()` into the injectable instance) or remove the unused `@Injectable() class CmsService` and rename `cms.service.ts` to `cms.helpers.ts`.

---

### `ARCH-008` [P2] — Duplicate `istDateKey` & Scattered `+ 330 * 60_000` IST Date Logic (10 Files)

- **Evidence:**
  - Canonical export: `apps/api/src/engagement/engagement.services.ts:19-25` (`istDayStart` and `istDateKey`).
  - **Duplicate function:** `apps/api/src/duels/compete.service.ts:33-35` redefines `function istDateKey(now = new Date()): string` privately.
  - Ad-hoc `+ 330 * 60_000` offset arithmetic repeated in **8 additional files**:
    - `apps/api/src/pet/pet-training.ts:217`
    - `apps/api/src/payments/payments.service.ts:60`
    - `apps/api/src/pet/pet.service.ts:236,391`
    - `apps/api/src/notifications/scheduler.service.ts:206`
    - `apps/api/src/notifications/notifications.service.ts:159,162,165`
    - `apps/api/src/auth/auth.service.ts:298`
    - `apps/api/src/auth/user-mapper.ts:6`
    - `apps/api/src/duels/compete-admin.service.ts:33`
    - (plus `nextWeeklyResetIso` / `lastWeeklyResetAt` in `compete.service.ts:38-49`).
- **Impact:** Risk of off-by-one UTC/IST boundary bugs (note `engagement/dates.spec.ts` only tests the canonical helper, not the copies).
- **Remediation:** Extract `istDateKey`, `istDayStart`, `istHour`, `nextWeeklyResetIso`, and `lastWeeklyResetAt` into `packages/shared/src/dates.ts` (or `apps/api/src/common/dates.ts`) and reuse everywhere with a single unit test suite.

---

### `ARCH-009` [P2] — `RedisIoAdapter` Tracks Only One `pub/sub` Pair Across `createIOServer` Calls

- **Evidence:** `apps/api/src/common/redis-io.adapter.ts:13-41` stores `private pair: [Redis, Redis] | null = null;` on the adapter instance. If Nest calls `createIOServer()` more than once (e.g., separate ports/server instances), the earlier `[pub, sub]` pair is overwritten without quitting, leaking two open Redis connections per overwritten server.
- **Remediation:** Change `pair` to `private pairs: Array<[Redis, Redis]> = [];`, push each created pair, and drain all pairs in `close()`.

---

### `ARCH-010` [P2] — `packages/shared` Size Bloat & Flat Barrel Export

- **Evidence:** `packages/shared/src/index.ts:1-18` re-exports all 18 files (**11,117 LOC**, including `pet.ts` 2,618 LOC, `types-m3.ts` 1,387 LOC, `config.ts` 1,118 LOC, `pet-registry.ts` 861 LOC, `content-blocks.ts` 782 LOC) from a single root entrypoint (`@testwise/shared`).
- **Impact:** Mobile and Admin bundles import from the single barrel (254 import sites). Also note `zod` schemas and heavy default config objects (`PET_DEFAULT_CONFIG`, `DEFAULT_BLOCKED_APPS`) sit on the same entry path as pure TypeScript types and small formatters (`format.ts` 28 LOC), reducing tree-shaking clarity and slowing TS compilation.
- **Remediation:** Split `packages/shared` into domain subpath exports (`@testwise/shared/schemas`, `@testwise/shared/config`, `@testwise/shared/pet`, `@testwise/shared/enterprise`, `@testwise/shared/format`) and move `CONFIG_REGISTRY` defaults for server-only keys out of student-app bundles.

---

### `ARCH-011` [P2] — Misaligned File Naming & Module Organization (`prisma-url.spec.ts`, `schemas.spec.ts`, `admin` Domain Mix)

- **Evidence:**
  - `apps/api/src/common/prisma-url.spec.ts:1` tests `withTimeoutDefaults` which lives inside `apps/api/src/common/prisma.service.ts:9-21` (there is no `prisma-url.ts`).
  - `apps/api/src/common/schemas.spec.ts` lives in `apps/api/src/common/` even though schemas live in `packages/shared/src/schemas*.ts` (no `apps/api/src/common/schemas.ts`).
  - `apps/api/src/app.module.ts:163-180` places `AdminConfigController` and `PublicConfigController` inside `AdminModule`, and `apps/api/src/admin/enterprise-operations.controller.ts` owns 6 unrelated concerns (runbooks, maintenance windows, alert rules, post-mortems, A/B experiments, incidents) in one 901-LOC controller.
  - `apps/api/src/student.controller.ts` (439 LOC) combines store browsing, practice attempts, tournament registration, payments, notifications, missions, support tickets, GDPR export, and account deletion in a single file with two `@Controller('v1')` classes.
- **Remediation:** Align spec filenames/locations with source files; split `student.controller.ts` and `enterprise-operations.controller.ts` by bounded context as changes touch them.

---

### `ARCH-012` [P2] — Permissive CORS Fallback in Production HTTP & Both WebSocket Gateways

- **Evidence:**
  - `apps/api/src/main.ts:57-60` — In production, if `CORS_ORIGINS` is empty/unset, `corsOrigin` falls back to `true` (reflects any requesting `Origin` with `credentials: true`).
  - `apps/api/src/duels/duels.gateway.ts:126` — `@WebSocketGateway({ namespace: '/duels', cors: { origin: true } })`.
  - `apps/api/src/proctoring/proctoring.gateway.ts:25` — `@WebSocketGateway({ namespace: '/proctor', cors: { origin: true } })`.
- **Impact:** Cross-origin policy configured in `CORS_ORIGINS` is completely ignored on both Socket.IO gateways and bypassed on HTTP if the env var is omitted (cross-reference `08-SECURITY-AUDIT.md` for security severity).
- **Remediation:** Fail closed in `validateProductionEnvironment` when `CORS_ORIGINS` is empty, and pass a shared `resolveCorsOrigin()` helper to `app.enableCors()` and both `@WebSocketGateway` configurations (or enforce origin validation in `RedisIoAdapter.createIOServer()`).

---

### `ARCH-013` [P3] — Unused Import `UserAuthGuard` in `admin-ops.controller.ts`

- **Evidence:** `apps/api/src/admin/admin-ops.controller.ts:23` imports `UserAuthGuard` from `../common/auth.guards` alongside admin guards; it is never used in the file (admin-only controllers).
- **Remediation:** Remove the unused import.

---

### `ARCH-014` [P3] — Sticky `redisWakeSubscribed` Module Flag in `AdaptiveScheduler`

- **Evidence:** `apps/api/src/common/adaptive-scheduler.ts:24-37` sets `redisWakeSubscribed = true` at module scope before `redis.subscribe('jobs:wake', ...)` resolves. It works once connected (because `RedisService` re-subscribes on `ready`), but if a test swaps Redis instances or destroys/recreates the Nest app in-process, the stale flag prevents the new `RedisService` from subscribing to `jobs:wake`.
- **Remediation:** Track subscribed `RedisService` instances using a `WeakSet<object>` instead of a global boolean.

---

## Architecture Strengths Worth Preserving

- **`AdaptiveScheduler`** (`apps/api/src/common/adaptive-scheduler.ts`): Non-overlapping timers, exponential idle backoff, distributed Redis locks, and instant wake bus keep serverless Postgres/Redis costs low while staying responsive.
- **Graceful Shutdown Sequencing** (`apps/api/src/main.ts:107-137`): Sets `lifecycle.draining = true` (returning 503 on `/health` and `Connection: close`), drains in-flight HTTP requests before closing Prisma/Redis, and logs a final `runtimeMetrics.snapshot()`.
- **`TtlCache`** (`apps/api/src/common/ttl-cache.ts`): Single-flight promise coalescing, failure eviction, and bounded `maxEntries` with expired-first cleanup.
- **`withTimeoutDefaults`** (`apps/api/src/common/prisma.service.ts:9-21`): Prevents 10–15s hanging requests when Postgres is unreachable while respecting explicit operator overrides and Neon cold-start timing.
- **`SecurityEnforcerMiddleware`** (`apps/api/src/admin/security-enforcer.middleware.ts`): Single-flight 30s rule caching with Redis pub/sub invalidation (`security:rules_changed`) and explicit `/health` + `/ping` bypass.
