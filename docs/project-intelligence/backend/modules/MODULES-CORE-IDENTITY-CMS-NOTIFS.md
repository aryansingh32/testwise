# Core Infrastructure, Identity, Config, Catalog, CMS, Notifications & Telemetry Modules

- **Title:** Deep-Dive: Core, Identity/Auth, AppConfig, Catalog, CMS, Notifications, Telemetry & Edge Security Modules
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This module dossier documents the exact implementation, schemas, business rules, data flows, and edge cases of every foundational/core module in `apps/api/src/`:
1. Bootstrap, `AppModule` & Core Infrastructure (`main.ts`, `app.module.ts`, `common/*`, `public.controller.ts`, `student.controller.ts`)
2. Edge Security Enforcer & Request Telemetry Middleware (`admin/security-enforcer.middleware.ts`, `admin/request-monitor.ts`)
3. Identity & Authentication (`auth/*`)
4. Runtime Configuration (`app-config/*`)
5. Catalog & Taxonomy (`catalog/catalog.controller.ts`)
6. Home CMS & Merchandising (`cms/cms.controller.ts`)
7. Notifications & Push Infrastructure (`notifications/*`)
8. Behavioral Telemetry & Fraud Signals (`telemetry/*`)

Every file in these directories was read completely line-by-line (100% line coverage).

### Source Files Inspected

- `apps/api/src/main.ts` (1–101), `app.module.ts` (1–220), `public.controller.ts` (1–85), `student.controller.ts` (1–425)
- `apps/api/src/admin/security-enforcer.middleware.ts` (1–201), `admin/request-monitor.ts` (1–50)
- `apps/api/src/auth/`: `auth.controller.ts` (1–76), `auth.service.ts` (1–372), `firebase-verifier.ts` (1–67), `user-mapper.ts` (1–40), `firebase-auth.spec.ts` (1–63), `login-hardening.spec.ts` (1–41), `onboarding.spec.ts` (1–60)
- `apps/api/src/common/` (all 28 files, 1–end): `all-exceptions.filter.ts` + `.spec.ts`, `audit.service.ts`, `auth.guards.ts` + `.spec.ts`, `credential-rules.spec.ts`, `eligibility.ts`, `input-budget.ts` + `.spec.ts`, `lifecycle.ts`, `pagination.ts` + `.spec.ts`, `prisma.service.ts` + `prisma-url.spec.ts`, `production-env.ts` + `.spec.ts`, `redis-io.adapter.ts`, `redis.service.ts`, `request-id.ts`, `resilient-throttler-storage.ts`, `schemas.spec.ts`, `storage.service.ts` + `storage.spec.ts`, `tokens.service.ts` + `tokens.spec.ts`, `ttl-cache.ts` + `.spec.ts`, `zod.pipe.ts`
- `apps/api/src/app-config/`: `app-config.controller.ts` (1–52), `app-config.service.ts` (1–311), `config-concurrency.spec.ts` (1–68)
- `apps/api/src/catalog/catalog.controller.ts` (1–858)
- `apps/api/src/cms/`: `cms.controller.ts` (1–304), `event-ads.spec.ts` (1–71)
- `apps/api/src/notifications/`: `campaigns.service.ts` (1–160), `notifications.controller.ts` (1–192), `notifications.service.ts` (1–244), `push.providers.ts` (1–158), `push.worker.ts` (1–160), `scheduler.service.ts` (1–207), `vars.ts` (1–5)
- `apps/api/src/telemetry/`: `telemetry.controller.ts` (1–49), `telemetry.service.ts` (1–681)

---

## 2. Core Infrastructure (`apps/api/src/common/`, `main.ts`, `app.module.ts`)

- **`PrismaService` (`common/prisma.service.ts:1-35`, `prisma-url.spec.ts:1-19`):** Extends `PrismaClient`, ensures connection-pool URL parameters (`connection_limit`, `pool_timeout`, `connect_timeout`) and manages `$connect()`/`$disconnect()`.
- **`RedisService` (`common/redis.service.ts:1-212`):** Dual `ioredis` clients (command client + subscriber client). Exposes `ping()`, `getJson/setJson/del`, `incr`, `withLock(name, ttlMs, fn)` (fail-closed if offline; Lua compare-delete unlock), `publish`, and `subscribe(channel, cb)`.
- **`StorageService` & `PrivateStorageService` (`common/storage.service.ts:1-139`, `storage.spec.ts`):**
  - `StorageService` validates magic bytes (`.png`, `.jpg/.jpeg`, `.webp`, `.gif` <=5 MB; `.mp4`, `.mov` `ftyp`, `.webm` `0x1a45dfa3` <=50 MB), rejects path traversal, writes UUID filenames under `UPLOAD_DIR` (`uploads/<folder>`), served statically via Express `/uploads` (`7d`, `index: false`).
  - `PrivateStorageService` saves proctoring evidence (`image/jpeg|png|webp` and `audio/*`, default `EVIDENCE_MAX_MB=8` MB) under `PRIVATE_DIR` (`private-uploads/<folder>`), minting/verifying 15m HMAC-SHA256 signed URLs (`secret = "evidence:" + JWT_ADMIN_SECRET`) for `GET /v1/proctor/evidence`.
- **`Eligibility` Helper (`common/eligibility.ts:1-47`):** Server-side evaluation of user eligibility criteria (`minXp`, `minStreak`, `minLevel`, `allowedExamIds`, `allowedAudiences`, `adultOnly`, `requiresVerifiedEmail`, etc.) used by tournaments and paid duel offers.
- **`Pagination` (`common/pagination.ts:1-17`, `pagination.spec.ts`):** Normalizes `page`, `pageSize` (clamped safe integer caps).
- **`PublicController` (`public.controller.ts:1-85`):** Exposes payment webhook intake (`POST /v1/payments/webhooks/:provider` using `req.rawBody`), HTML `/payment-return` WebView trampoline page, HTML `/join?ref=` deep-link landing page, JSON `GET /v1/results/verify/:code`, and HTML `GET /verify/:code` certificate verifier.
- **`StudentController` & `SupportController` (`student.controller.ts:37-425`, `support-security.spec.ts`):** Houses 43 student commerce/exam/tournament/support/DPDP routes under `/v1` (`SupportController`'s `GET /v1/support/faqs` is public; all other 42 routes enforce `UserAuthGuard`). Support creation enforces order/tournament ownership (`support-security.spec.ts:5-11`).

---

## 3. Edge Security & Request Monitoring (`admin/security-enforcer.middleware.ts`, `request-monitor.ts`)

- **`SecurityEnforcerMiddleware` (`security-enforcer.middleware.ts:41-201`):**
  - Runs on `*`, skips `/health`. Assigns `tw_vid` cookie (365d `httpOnly`, `sameSite: 'lax'`) and echoes `x-visitor-id` (`ensureVisitorCookie`, lines 18-33).
  - Maintains 3s single-flight local rule cache (`lines 60-90`) over `BlockedIP`, `BlockedDevice`, `WAFRule`, `RateLimitRule`, and active `MaintenanceWindow`.
  - Evaluates CIDR IPv4 matching (exempting `127.0.0.1` on `/v1/admin/enterprise/security`), device headers `x-device-id`/`x-device-fingerprint`, maintenance window (`503 MAINTENANCE_ACTIVE`, exempting `/v1/admin`, `/v1/app/config`, `/v1/payments/webhooks`, `/uploads`), WAF conditions (regex <=240 chars or case-insensitive substring fallback across URL + UA + body slice <=1200 chars, skipping `testMode: true`), and Redis dynamic rate-limit buckets (`dynrl:{id}:{key}`).
  - Known gap **`API-002`**: `invalidateCache()` only clears the calling replica's local memory without Redis pub/sub fan-out.
- **`requestMonitor` (`request-monitor.ts:9-50`):** Caps pending log writes at 100; on response `finish`, writes `RequestLog` (`queryParams/bodyParams/responseBody/userAgent = null`, `path = req.route?.path ?? '[unmatched]'`) and calls `TelemetryService.recordHttpActivity(...)`. (`API-006` / `API-007` apply on unmatched/first-request edge cases.)

---

## 4. Identity & Authentication (`apps/api/src/auth/`)

- **`AuthController` (`auth.controller.ts:19-55`):** `POST register` (5/60s), `POST login` (10/60s, 200), `POST refresh` (200), `POST logout` (204), `POST firebase` (10/60s, 200).
- **`MeController` (`auth.controller.ts:57-76`, `UserAuthGuard`):** `GET /v1/me`, `PATCH /v1/me/onboarding`, `PATCH /v1/me/preferences`.
- **`AuthService` (`auth.service.ts:1-372`):**
  - `bcrypt` (cost 12) password hashing; `DUMMY_HASH` timing equalization and Redis `login-fail:{email}` 10-attempt / 15-minute lockout (`login-hardening.spec.ts`).
  - Firebase ID token authentication via `FirebaseVerifier` (`firebase-verifier.ts`); auto-links existing accounts only if `emailVerified === true` (`firebase-auth.spec.ts`).
  - `touchStreak` (`lines 198-222`): in-memory `streakDone` map (max 200k entries) + IST calendar-day `applyStreak` (`lastActiveOn` transition + idempotent `perDailyLogin` XP).
  - `onboard` (`lines 241-330`): transactionally updates target exams, audience, language, `dateOfBirth` (computing IST `isMinor` via `user-mapper.ts:1-40` and enforcing guardian consent per `policy.age`), optional newcomer coins, and optional referral code claim (under advisory referral-graph lock).
  - `updatePreferences` (`lines 332-372`): forbids modifying `dateOfBirth` once already persisted (`onboarding.spec.ts`).

---

## 5. Runtime Configuration (`apps/api/src/app-config/`)

- **Controllers (`app-config.controller.ts:7-52`):** Public `GET /v1/app/config` (unauthenticated, redacted via `SERVER_ONLY`); Admin `/v1/admin/config` CRUD (`list`, `history`, `preview`, `restore`, `update`).
- **Service (`app-config.service.ts:1-311`, `config-concurrency.spec.ts`):**
  - Registry of **25 `CONFIG_KEYS`** (`packages/shared/src/config.ts:10-682`; 19 public, 6 private).
  - 2-tier cache: 2s local `Map` (`LOCAL_TTL_MS = 2_000`) + 30s Redis `config:{key}` (`CACHE_SECONDS = 30`), returning `structuredClone` copies, invalidated immediately via Redis `'config:changed'` pub/sub.
  - Serializes writes with `pg_advisory_xact_lock`, validates optimistic `expectedVersion`, preserves/masks `'••••••••'` secret fields (`payments.gateway`: `razorpayKeySecret`, `razorpayWebhookSecret`), creates immutable `ConfigChange` history rows, and audits changed field paths.

---

## 6. Catalog & Taxonomy (`apps/api/src/catalog/catalog.controller.ts`)

- **Public Catalog (`/v1/catalog`, lines 60–290):** `GET /v1/catalog/exams` (active exams with question/test metadata) and `GET /v1/catalog/exams/:slug/syllabus` (assembles multi-level exam syllabus combining `ExamSubject`, `ExamSyllabusNode`, and fallback topic trees).
- **Admin Taxonomy (`/v1/admin/taxonomy`, `AdminAuthGuard`, 27 routes, lines 292–858):** Full CRUD (`CONTENT_READ` / `CONTENT_WRITE`) for `Exam`, `Subject`, `Chapter`, `Topic`, `Subtopic`, `ExamSubject` mappings, and `ExamSyllabusNode` hierarchy, plus unified `GET /v1/admin/taxonomy` and `GET /v1/admin/taxonomy/tree`.

---

## 7. Home CMS & Merchandising (`apps/api/src/cms/cms.controller.ts`)

- **Student Home Feed (`HomeController` `GET /v1/home`, lines 70–222):**
  - Uses `TtlCache(8_000, 200)` (`this.shared`) for non-user-specific blocks (published banners filtered by schedule/exam/audience/placement, active store discount event ads [`event-ads.spec.ts`], home sections layout, live/upcoming tournaments, top XP leaderboard).
  - Merges live per-user state: daily missions progress (`MissionsService`), coin rewards summary (`GameCoinsService`), unread notification count, user XP/streak, and in-progress/enrolled test series resume cards.
- **Admin CMS (`AdminCmsController` `/v1/admin/cms`, 8 routes, lines 224–304):** Banner image upload (`<=5 MB`), video upload (`<=50 MB`), banner CRUD, and home section ordering/visibility. Note permission quirk **`API-009`**: `GET banners` and `GET sections` guard with `Permission.TOURNAMENT_READ` rather than `CMS_WRITE`/`CONTENT_READ`.

---

## 8. Notifications & Push Infrastructure (`apps/api/src/notifications/`)

- **`NotificationsService` (`notifications.service.ts:1-244`):** Resolves 39 default bilingual templates (`NOTIFICATION_EVENTS`) overlaid with DB `NotificationTemplate` customizations, checks `NotificationPreference` (`CATEGORY_INFO[cat].mutable`), defers promotional sends in IST quiet hours (22:00–07:00) via `nextSendTime()`, enforces `maxPromotionsPerDay`, writes chunked `Notification` inbox rows, and enqueues `PushOutbox` jobs.
- **`CampaignsService` (`campaigns.service.ts:1-160`):** Resolves audience filters (`ALL`, `EXAM`, `TOURNAMENT`, `USERS`, `SERIES`, `EMAILS`), supports exact dry-run recipient/device preview counts (`preview()`), creates `NotificationCampaign`s (`DRAFT`/`SCHEDULED`), and supports cancellation.
- **`PushWorker` (`push.worker.ts:1-160`) & `PushProviders` (`push.providers.ts:1-158`):** 2s loop (`job:push` Redis lock) draining up to 20 due `PushOutbox` batches across `FCM` (500-token multicast) and `APNS` (HTTP/2), deactivating invalid tokens and retrying up to 5 times (`2^attempts * 15s`).
- **`NotificationScheduler` (`scheduler.service.ts:1-207`):** 30s loop (+ 5s boot delay, `job:notification-scheduler` lock) driving scheduled campaigns, tournament reminders (`TOURNAMENT_STARTING_SOON`, `TOURNAMENT_ENDING_SOON`, `REGISTRATION_CLOSING_SOON`, `SEATS_FILLING_FAST`, `NEW_TOURNAMENT`), IST `STREAK_REMINDER`, and `ACCESS_EXPIRING`, deduplicated by `ReminderLog` PK (`once()`).
- **`MeNotificationsController` & `AdminNotificationsController` (`notifications.controller.ts:26-192`):** Student device token registration/unregistration, category preference toggles, opened-tracking; Admin push status, templates, campaigns, test push, delivery logs, and outbox job inspector.

---

## 9. Behavioral Telemetry & Device Fraud Detection (`apps/api/src/telemetry/`)

- **`TelemetryController` (`telemetry.controller.ts:9-49`):** `POST /v1/telemetry/events` (`@HttpCode(202)`, `@Throttle(120/60s)`). Does NOT mandate `UserAuthGuard` — parses optional `Authorization: Bearer` token softly via `TokensService.verifyAccess('USER', ...)` so unauthenticated browse/login funnels are captured and later stitched by `visitorId` (`tw_vid` cookie / `x-visitor-id` header).
- **`TelemetryService` (`telemetry.service.ts:1-681`, `enterprise.spec.ts:50-234`, `security-enterprise.spec.ts:179-234`):**
  - Enforces Redis ingestion rate caps, checks `PetPreference.telemetryConsent === false` opt-out (`skipped: 'telemetry_opt_out'`), deduplicates monotonic `durationMs` heartbeats (`resolveEventActiveDeltas`, single-delta cap 300s), links past anonymous `visitorId` events to `userId` (`updateMany`), upserts `VisitorSession` (`source: 'app' | 'http'`), increments `User.totalActiveMs`, `UserRouteStat`, `UserElementStat`, updates `PetState` (`topicInterests`, `abandonedFlows`), and triggers async `checkDeviceSharing()` (`multi_account_device` `FraudAlert` when genuine >=16-char fingerprints span >=3 users).

---

## 10. Related Documents

- [BACKEND-ARCHITECTURE.md](../../architecture/BACKEND-ARCHITECTURE.md)
- [EVENT-ARCHITECTURE.md](../../architecture/EVENT-ARCHITECTURE.md)
- [COMPLETE-API-REFERENCE.md](../COMPLETE-API-REFERENCE.md)
- [AUTHENTICATION-AND-AUTHORIZATION.md](../AUTHENTICATION-AND-AUTHORIZATION.md)
- [EXTERNAL-INTEGRATIONS.md](../EXTERNAL-INTEGRATIONS.md)
