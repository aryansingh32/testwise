# Event Architecture

- **Title:** Testwise Event, Messaging, Audit & Pub/Sub Architecture
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document maps all event-driven mechanisms in the Testwise backend (`apps/api/src/`): Redis pub/sub cross-replica events, PostgreSQL-backed outbox delivery for notifications, user behavioral telemetry streams, Pet companion adaptive event & batch pipelines, exam/proctor event streams, and tamper-evident audit logging. Testwise does **not** use an external message broker (no Kafka, RabbitMQ, SQS, or BullMQ); all asynchronous durability relies on PostgreSQL tables (`PushOutbox`, `ReminderLog`, `UserTelemetryEvent`, `PetEvent`, `AuditEvent`, `PaymentEvent`) polled by `setInterval` workers or triggered inline, paired with Redis pub/sub for ephemeral cross-replica invalidation and Socket.IO fan-out.

### Source Files Inspected

| File | Line Count | Inspected Range | Purpose |
| :--- | :--- | :--- | :--- |
| `apps/api/src/common/redis.service.ts` | 212 | 1–212 | Dual `ioredis` pub/sub (`publish`, `onMessage`) and distributed locks |
| `apps/api/src/common/audit.service.ts` | 47 | 1–47 | Sanitized persistent `AuditEvent` logger |
| `apps/api/src/notifications/notifications.service.ts` | 244 | 1–244 | Transactional inbox writes + `PushOutbox` enqueueing & quiet-hour/daily caps |
| `apps/api/src/notifications/push.worker.ts` | 160 | 1–160 | Polling `PushOutbox` processor with retry/backoff |
| `apps/api/src/notifications/campaigns.service.ts` | 160 | 1–160 | Batch campaign fan-out into `Notification` & `PushOutbox` |
| `apps/api/src/notifications/scheduler.service.ts` | 207 | 1–207 | Time-driven reminder triggers + `ReminderLog` idempotency |
| `packages/shared/src/notifications.ts` | 125 | 1–125 | Canonical 39-event catalog (`NOTIFICATION_EVENTS`) & bilingual template renderer |
| `apps/api/src/app-config/app-config.service.ts` | 311 | 1–311 | `config:changed` pub/sub invalidation emitter & subscriber |
| `apps/api/src/common/auth.guards.ts` | 134 | 1–134 | `user:invalidated` pub/sub cache eviction subscriber |
| `apps/api/src/telemetry/telemetry.service.ts` | 681 | 1–681 | Batched client telemetry ingestion, session binding, Pet interest signals |
| `apps/api/src/proctoring/proctoring.service.ts` | 799 | 1–799 | `ProctorBus` event dispatcher (`proctor:warning`, `flag:new`, etc.) |
| `apps/api/src/duels/paid-duels.service.ts` | 467 | 1–467 | Local `EventEmitter`-style `roomCancelledListeners` vs worker gap |

---

## 2. Event Categories & Transport Matrix

| Category | Storage / Transport | Durability | Cross-Replica Scope | Primary Code Paths |
| :--- | :--- | :--- | :--- | :--- |
| **1. Configuration & Auth Invalidation** | Redis Pub/Sub (`config:changed`, `user:invalidated`) | Ephemeral fire-and-forget | All replicas (`api1`, `api2`, `worker`) | `app-config.service.ts:95,187,241`; `auth.guards.ts:49`; `admin.controller.ts:430`; `admin-ops.controller.ts:463`; `enterprise-exports.controller.ts:291`; `enterprise-security.controller.ts:314` |
| **2. Notification Outbox (`PushOutbox` + `Notification`)** | Postgres transactional outbox + 2s polling worker (`PushWorker`) | Durable ACKs + 5 retries | Single-leader via `job:push` Redis lock | `notifications.service.ts:62-158`; `push.worker.ts:28-160`; `campaigns.service.ts:74-160` |
| **3. Scheduled Event Triggers** | Postgres `ReminderLog` dedupe + 30s poller (`NotificationScheduler`) | Durable PK dedupe | Single-leader via `job:notification-scheduler` | `scheduler.service.ts:42-207` |
| **4. Proctoring Live Bus (`ProctorBus`)** | Socket.IO `/proctor` backed by `RedisIoAdapter` | Ephemeral real-time over Redis IO streams | HTTP `api1`/`api2` -> Redis -> `worker` -> Clients | `proctoring.service.ts:43-59`; `proctoring.gateway.ts:31-35`; `redis-io.adapter.ts:1-26` |
| **5. Duel Lifecycle & Room Events** | In-process memory + Socket.IO `/duels` | Ephemeral + DB `Duel`/`DuelRoom` rows | **Worker-only** (except HTTP `paid-duels` mutations — see `API-001`) | `duels.gateway.ts:141-892`; `paid-duels.service.ts:45-356` |
| **6. Behavioral User Telemetry** | `POST /v1/telemetry/events` -> Postgres tables + async side effects | Durable DB rows (fails soft if client offline) | Any HTTP replica | `telemetry.controller.ts:1-49`; `telemetry.service.ts:166-468` |
| **7. Pet Companion Engagement Events** | `POST /v1/pet/events`, `/v1/pet/delivery`, `/v1/pet/analytics/batch` | Durable `PetEvent` / `PetDelivery` / aggregate tables | Any HTTP replica | `pet.controller.ts:154-224` |
| **8. Payment Provider Webhooks** | `POST /v1/payments/webhooks/:provider` -> `PaymentEvent` (`provider_eventId` unique) | Durable idempotent event log | Any HTTP replica (`PaymentsService.singleFlight` local) | `public.controller.ts:25-32`; `payments.service.ts:307-402` |
| **9. Domain Audit Trail** | Postgres `AuditEvent` | Durable transactional or best-effort fire-and-forget | Any replica | `audit.service.ts:14-47`; `all-exceptions.filter.ts:116-123` |

---

## 3. Transactional Outbox Flow: Domain Notifications

```mermaid
sequenceDiagram
    participant Svc as Domain Service (Payments, Tournaments, Attempts, Proctor)
    participant NS as NotificationsService
    participant DB as PostgreSQL (Notification, PushOutbox)
    participant PW as PushWorker (2s tick + job:push lock)
    participant Ext as FCM / APNs / Expo

    Svc->>NS: event(key, userId, vars, opts)
    NS->>NS: Check NotificationTemplate (DB override or NOTIFICATION_EVENTS default)
    NS->>NS: Check NotificationPreference & CATEGORY_INFO[cat].mutable
    alt Promotional category (PROMOTIONS)
        NS->>DB: Check quiet hours (22:00-07:00 IST) & maxPromotionsPerDay cap
    end
    NS->>DB: Create Notification inbox rows (chunked 500)
    NS->>DB: Enqueue PushOutbox row (status=PENDING, scheduledAt)
    loop Every 2,000 ms (single leader)
        PW->>DB: Claim up to 20 PENDING PushOutbox rows due now
        PW->>DB: Fetch active DeviceTokens for target users
        PW->>Ext: Dispatch batches (500 tokens per FCM multicast / per-token APNs/Expo)
        Ext-->>PW: Delivery receipts + dead token list
        PW->>DB: Write PushDelivery logs, deactivate invalid tokens, update SENT/FAILED or exponential retry backoff
    end
```

### Notification Catalog (`packages/shared/src/notifications.ts:46-113`)
`NOTIFICATION_EVENTS` defines **39 strongly typed event keys** across 8 `NotificationCategory` buckets (`TOURNAMENTS`, `DUELS`, `RESULTS`, `PAYMENTS` [immutable], `LEARNING`, `ACCOUNT` [immutable], `SUPPORT`, `PROMOTIONS`). Every event supports bilingual `EN`/`HI` interpolation via `{{varName}}` (`renderTemplate`, `notifications.ts:118-125`).

### Quiet Hours & Frequency Capping (`notifications.service.ts:138-153, 189-219`)
For category `PROMOTIONS` (`CampaignsService` or promotional reminders like `NEW_TOURNAMENT`, `REGISTRATION_CLOSING_SOON`, `SEATS_FILLING_FAST`):
- Respects `notifications.schedule.quietHoursStartIst` (default 22:00 IST) through `quietHoursEndIst` (default 07:00 IST) (`config.ts:350-363`). Instead of dropping the push notification during quiet hours, `NotificationsService.nextSendTime()` schedules `PushOutbox.scheduledAt` to the next 07:00 IST boundary (`notifications.service.ts:206-219`).
- Enforces `maxPromotionsPerDay` (default 2/day) by counting promotional `Notification` rows per user since IST midnight (`notifications.service.ts:144-152, 221-225`).

---

## 4. Redis Pub/Sub & Cross-Replica Invalidation Channels

`RedisService` (`apps/api/src/common/redis.service.ts:45-64`) opens **two separate `ioredis` connections** when `REDIS_URL` is configured: `this.client` for commands/locks and `this.sub` dedicated to pub/sub subscriptions (`onMessage` registers channel handlers).

| Channel | Publishers | Subscribers | Purpose & Payload |
| :--- | :--- | :--- | :--- |
| **`config:changed`** | `AppConfigService.update()` (`187`), `AppConfigService.restore()` (`241`) | `AppConfigService.onModuleInit()` (`95`) | Publishes `JSON.stringify({ key, value })` (note: raw value sent on pub/sub is later `hydrateSecrets()`-processed or masked on admin read); subscribers clear `this.cache.delete(key)` |
| **`user:invalidated`** | `AdminController.setUserStatus()` (`430`), `AdminOpsController.deleteUser()` (`463`), `EnterpriseExportsController.processGdpr()` (`291`), `EnterpriseSecurityController` (`314`) | `UserAuthGuard` constructor (`auth.guards.ts:49-53`) | Publishes `userId` string (paired with `revoked:user:${userId}` 30s Redis key) so all API replicas immediately evict the user from `UserAuthGuard.userCache` |
| **Socket.IO Redis Streams** | `@socket.io/redis-adapter` inside `RedisIoAdapter` (`redis-io.adapter.ts:13-22`) | Socket.IO namespaces `/duels`, `/proctor` on `worker` | Broadcasts `io.to(room).emit(...)` across `api1`/`api2` -> `worker` |

### Missing Pub/Sub Channels (Documented Defect)
1. **`SecurityEnforcerMiddleware` (`API-002`):** `EnterpriseSecurityController` calls `this.enforcer.invalidateCache()` locally, which clears only the local replica's 3s cache without publishing to Redis.
2. **`PaidDuelsService` (`API-001`):** `cancelRoom()` invokes in-memory `roomCancelledListeners` callbacks (`paid-duels.service.ts:46-48, 356`). Because admin cancellation executes on `api1`/`api2` while `DuelsGateway` lives on `worker`, `worker` never receives the cancellation event.

---

## 5. Telemetry, Pet Events & Exam Attempt Events

1. **Client Behavioral Telemetry (`telemetry.controller.ts:17-48`, `telemetry.service.ts:166-468`):**
   - `apps/mobile/src/lib/telemetry.ts` queues UI events (`session_start`, `session_heartbeat`, `session_end`, `page_view`, `route_change`, `page_dwell`, `click`, `scroll`, `search`, `filter`, `funnel_step`, `api_error`) up to `MAX_QUEUE_SIZE=200`, flushing batches of 50 every 5s or 15 events (`flushTelemetry`).
   - Backend enforces per-IP/session throttling, deduplicates overlapping cumulative heartbeat `durationMs` (`resolveEventActiveDeltas`), respects `PetPreference.telemetryConsent === false`, links anonymous `visitorId` back to newly authenticated `userId` (`updateMany`), updates `UserRouteStat`/`UserElementStat` and `PetState` (`topicInterests`, `abandonedFlows`), and asynchronously flags shared >=16-char device fingerprints (`multi_account_device` in `FraudAlert`).
2. **Exam Lifecycle Events (`student.controller.ts:183`, `attempts.service.ts:518-563`):**
   - `POST /v1/attempts/:id/events` records `APP_BACKGROUND`, `APP_FOREGROUND`, `FOCUS_LOST`, `FULLSCREEN_EXIT`, `NETWORK_LOST`, `ANSWER_SYNC`. Increments `backgroundCount` / `focusLossCount` in `Attempt` and triggers automatic submission if `backgroundCount >= exam.integrity.autoSubmitAfterBackgroundCount` (`> 0`).
3. **Domain Audit Events (`common/audit.service.ts:14-47`):**
   - `AuditService.log(actor, entry, tx?)` accepts an optional Prisma transaction client so critical state mutations (orders, refunds, ledger, config changes, admin actions) commit their `AuditEvent` atomically.
   - Automatic sanitization strips any key matching `/password|secret|token|authorization|cookie|hash|privatekey|apikey/i` recursively before writing `before`/`after`/`meta`.

---

## 6. Edge Cases & Failure Handling

- **Redis Down on Startup or Runtime (`redis.service.ts:45-100`):** `RedisService` marks `disabled = true` or `connect: false` and wraps every command in try/catch, allowing HTTP endpoints and local fallback throttling (`ResilientThrottlerStorage`) to remain operational. **Exception:** `withLock` returns `undefined` (skipping background ticks) when Redis is unavailable rather than allowing duplicate multi-replica cron runs (`redis.service.ts:103`).
- **Push Delivery Failures (`push.worker.ts:108-140`):** Individual invalid device tokens returned by FCM (`messaging/registration-token-not-registered`, `messaging/invalid-registration-token`) or APNs (`410 Unregistered`, `400 BadDeviceToken`) or Expo (`DeviceNotRegistered`) immediately mark `DeviceToken.active = false`. Transient errors retry up to 5 attempts with backoff `2^attempts * 15s`.
- **Error Audit Backpressure (`all-exceptions.filter.ts:18, 116-123`):** Global exception audit logging caps concurrent DB writes at `pendingRecords = 10` to prevent error storms from exhausting Prisma's 25-connection pool.

---

## 7. Verification Status

| Mechanism | Verification Status | Confidence | Evidence |
| :--- | :--- | :--- | :--- |
| Notification Outbox + PushWorker Retries | `IMPLEMENTED_SOURCE_VERIFIED` | HIGH | `notifications.service.ts:62-158`; `push.worker.ts:28-160` |
| Notification Scheduler & `ReminderLog` Dedupe | `IMPLEMENTED_SOURCE_VERIFIED` | HIGH | `scheduler.service.ts:42-207` |
| Redis Pub/Sub (`config:changed`, `user:invalidated`) | `IMPLEMENTED_SOURCE_VERIFIED` | HIGH | `redis.service.ts:45-64`; `app-config.service.ts:95,187`; `auth.guards.ts:49-53` |
| Payment Webhook Signature & Idempotent `PaymentEvent` | `IMPLEMENTED_AND_TEST_VERIFIED` | HIGH | `payments.service.ts:307-402`; `webhook.spec.ts:63-85` |
| Behavioral Telemetry & Device Fraud Detection | `IMPLEMENTED_AND_TEST_VERIFIED` | HIGH | `telemetry.service.ts:166-468`; `enterprise.spec.ts:50-234`; `security-enterprise.spec.ts:179-234` |
| Paid Duel Cross-Replica Cancellation Listener | `BROKEN` | HIGH | `paid-duels.service.ts:46-48,356` (local-only callback, no Redis pub/sub) |

---

## 8. Related Documents

- [BACKEND-ARCHITECTURE.md](./BACKEND-ARCHITECTURE.md)
- [REALTIME-ARCHITECTURE.md](./REALTIME-ARCHITECTURE.md)
- [BACKGROUND-WORKERS.md](../backend/BACKGROUND-WORKERS.md)
- [SCHEDULED-JOBS.md](../backend/SCHEDULED-JOBS.md)
- [WEBSOCKET-EVENTS.md](../backend/WEBSOCKET-EVENTS.md)
- [CACHING.md](../backend/CACHING.md)
