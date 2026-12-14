# Background Workers

- **Title:** Testwise Background Workers & Polling Processors
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Testwise does not use an external job queue such as BullMQ or Celery. Instead, background processing executes via **NestJS `@Injectable()` services implementing `OnModuleInit` / `OnModuleDestroy`** with native `setInterval` loops guarded by **Redis distributed locks (`RedisService.withLock`)** and environment switches (`NODE_ENV`, `DUELS_ENGINE_ENABLED`, `ANSWER_ANALYSIS_ENABLED`, `JEST_WORKER_ID`). This document details each background worker's queue schema, concurrency locking, batching, retries, and failure behavior.

### Source Files Inspected

| File | Line Count | Inspected Range | Purpose |
| :--- | :--- | :--- | :--- |
| `apps/api/src/common/redis.service.ts` | 212 | 1–212 | Distributed `SET ... NX PX` + Lua atomic unlock (`withLock`) |
| `apps/api/src/notifications/push.worker.ts` | 160 | 1–160 | Outbox push notification delivery worker (`job:push`) |
| `apps/api/src/notifications/push.providers.ts` | 158 | 1–158 | FCM, APNs HTTP/2, and Expo Push transport clients |
| `apps/api/src/notifications/scheduler.service.ts` | 207 | 1–207 | Campaign/tournament/streak reminder worker (`job:notification-scheduler`) |
| `apps/api/src/attempts/attempts.service.ts` | 807 | 1–807 | Overdue exam auto-submission worker (`job:auto-submit`) |
| `apps/api/src/tournaments/tournaments.service.ts` | 459 | 1–459 | Tournament lifecycle & min-participant cancellation (`job:tournament-lifecycle`) |
| `apps/api/src/payments/payments.service.ts` | 721 | 1–721 | Order/registration checkout expiry worker (`job:expire-orders`) |
| `apps/api/src/proctoring/proctoring.service.ts` | 799 | 1–799 | Offline detection (`job:proctor-offline`) & evidence purge (`job:proctor-retention`) |
| `apps/api/src/proctoring/answer-analysis.service.ts` | 144 | 1–144 | Post-exam answer timing & collusion analyzer (`job:answer-analysis`) |
| `apps/api/src/duels/paid-duels.service.ts` | 467 | 1–467 | Paid duel room expiry, no-show refunds, missed settlements (`job:paid-duels-sweep`) |
| `apps/api/src/duels/duels.gateway.ts` | 892 | 1–892 | 1s matchmaking tick & 5m stale duel sweeper (`worker` container) |
| `apps/api/src/pet/pet.service.ts` | 4,320+ | 1–60, 100–200, 420–560, 3940–4320 | Hourly collective-learning model retrain loop |

---

## 2. Distributed Lock Infrastructure (`RedisService.withLock`)

All 9 Redis-locked workers acquire exclusive execution rights via `RedisService.withLock(name, ttlMs, fn)` (`apps/api/src/common/redis.service.ts:89-121`):
1. If Redis is not connected (`disabled` or `!ready`), `withLock` **fails closed** (`returns undefined` without invoking `fn`), preventing `api1`, `api2`, and `worker` from double-executing background mutations during Redis outages.
2. Acquires lock atomically: `SET lock:${name} <randomUUID> PX <ttlMs> NX`.
3. Executes `fn()` if `'OK'`.
4. Releases in `finally` via an **atomic Lua script** (`if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`) so a slow worker whose lock expired never deletes another replica's newer lock.

---

## 3. Worker Architecture & Data Pipelines

### 3.1 Push Notification Delivery Worker (`PushWorker`)
- **Source:** `apps/api/src/notifications/push.worker.ts:16-160`
- **Interval / Lock:** Every **2,000 ms**, lock `job:push`, TTL **30,000 ms**. Guard: `NODE_ENV !== 'test'`.
- **Queue Mechanics (`tick`, lines 37-85):**
  - Queries `PushOutbox` (`status: 'PENDING'`, `scheduledAt <= now`, `orderBy: scheduledAt asc`, `take: 20`).
  - Atomically claims each job with conditional `updateMany({ where: { id, status: 'PENDING' }, data: { status: 'PROCESSING', attempts: { increment: 1 } } })`.
  - Loads active `DeviceToken` rows for `job.userIds`. If zero devices exist, immediately marks `SENT` (`sentCount: 0`).
  - Splits devices by `provider` (`FCM`, `APNS`, `EXPO`), chunking up to **500 devices per call** for FCM/Expo and per-token HTTP/2 calls for APNs (`push.providers.ts`).
  - Filters out dead tokens returned by providers and marks `DeviceToken.active = false` (`push.worker.ts:132-135`).
  - Writes granular `PushDelivery` audit records.
- **Retry & Dead-Letter Policy (`lines 125-145`):**
  - If partial sends succeed (`sent > 0`), marks `SENT` (recording failure reason for failed recipients).
  - If `sent === 0 && failed > 0`: retries up to `MAX_ATTEMPTS = 5` by setting `status: 'PENDING'` with exponential backoff `nextAt = now + 2^attempts * 15_000` ms (30s, 60s, 120s, 240s); on attempt 5+, marks terminal `FAILED`.

### 3.2 Notification & Reminder Scheduler (`NotificationScheduler`)
- **Source:** `apps/api/src/notifications/scheduler.service.ts:27-207`
- **Interval / Lock:** **30,000 ms** (+ initial 5s `setTimeout`), lock `job:notification-scheduler`, TTL **120,000 ms**.
- **Responsibilities:**
  - Dispatches due `NotificationCampaign`s (`status: 'SCHEDULED'`, `scheduledAt <= now`) via `CampaignsService.dispatchCampaign`.
  - Evaluates `notifications.schedule` config reminders for tournaments: `TOURNAMENT_STARTING_SOON` (offsets e.g. 1440m, 60m, 10m), `TOURNAMENT_ENDING_SOON`, `REGISTRATION_CLOSING_SOON`, `SEATS_FILLING_FAST` (% capacity), and `NEW_TOURNAMENT` alerts for new exam matches.
  - Fires daily IST `STREAK_REMINDER` at `streakReminderHourIst` (default 19:00 IST) to active users with streaks >= 1 who haven't checked in today.
  - Fires `ACCESS_EXPIRING` alerts `accessExpiringDays` (default 7d) before `Enrollment.expiresAt`.
- **Exactly-Once Deduplication:** Uses `ReminderLog` primary-key insert (`once(key)`, `lines 189-197`) catching `P2002` so each user/tournament/day reminder sends at most once.

### 3.3 Exam Auto-Submit Worker (`AttemptsService`)
- **Source:** `apps/api/src/attempts/attempts.service.ts:45-100, 610-690`
- **Interval / Lock:** **15,000 ms**, lock `job:auto-submit`, TTL **60,000 ms**.
- **Logic (`autoSubmitDue`):** Queries up to 500 `Attempt` rows in `IN_PROGRESS` where server `deadlineAt` + `exam.integrity.gracePeriodSeconds` (or tournament `endsAt` + grace) has passed. Scores saved `AttemptAnswer`s atomically, sets `AUTO_SUBMITTED`, updates XP/missions/streak, completes linked `ProctorSession`, and notifies student (`ATTEMPT_AUTO_SUBMITTED`).

### 3.4 Tournament Lifecycle Worker (`TournamentsService`)
- **Source:** `apps/api/src/tournaments/tournaments.service.ts:105-240`
- **Interval / Lock:** **5,000 ms** (+ immediate startup call), lock `job:tournament-lifecycle`, TTL **120,000 ms**.
- **State Transitions:**
  - `SCHEDULED` -> `REG_OPEN` when `regOpensAt <= now`.
  - `REG_OPEN` -> `REG_CLOSED` when `regClosesAt <= now`.
  - `REG_CLOSED` (or `REG_OPEN`) -> `CANCELLED` if `minParticipants` is unmet when `startsAt <= now` (automatically invokes `PaymentsService.refund` for paid registrations and notifies registrants `TOURNAMENT_CANCELLED`); otherwise -> `LIVE`.
  - `LIVE` -> `IN_REVIEW` when `endsAt <= now`.

### 3.5 Order & Registration Expiry Worker (`PaymentsService`)
- **Source:** `apps/api/src/payments/payments.service.ts:75-85, 650-715`
- **Interval / Lock:** **60,000 ms**, lock `job:expire-orders`, TTL **60,000 ms**.
- **Logic (`expireOrders`):** Finds `Order` rows with `status: 'CREATED'` and `expiresAt <= now`; marks `EXPIRED`, cancels linked `PENDING_PAYMENT` tournament `Registration` rows (freeing seat capacity and promoting waitlisted users via `RegistrationsService`), and notifies `CHECKOUT_EXPIRED`.

### 3.6 Proctoring Monitors & Answer Analysis
- **`ProctoringService.flagOffline` (`proctoring.service.ts:87`):** Every **15,000 ms**, lock `job:proctor-offline` (30s TTL). Marks active sessions whose `lastHeartbeatAt` exceeded `offlineFlagSeconds` as disconnected and uses `redis.incr('proctor:offline:${sessionId}')` to emit `CONNECTION_LOST` flags without duplicate spam during one outage.
- **`ProctoringService.applyRetention` (`proctoring.service.ts:88`):** Every **3,600,000 ms (1h)**, lock `job:proctor-retention` (600s TTL). Deletes expired private evidence snapshots/attachments past `evidenceRetentionDays` (30d) or `confirmedEvidenceRetentionDays` (180d) from disk (`StorageService.removePrivate`).
- **`AnswerAnalysisService.sweep` (`answer-analysis.service.ts:38`):** Every **60,000 ms**, lock `job:answer-analysis` (120s TTL). **Replica-gated:** Disabled when `ANSWER_ANALYSIS_ENABLED === 'false'` (`api1` & `api2`; runs ONLY on `worker`). Analyses up to 200 finished proctored attempts in the past 6h for impossible answer speed (`< minSecondsPerAnswer`), patterned answers, and shared wrong-answer collusion (`collusionMinSharedWrong` & `collusionMinRatio`).

### 3.7 Duel Engines (`PaidDuelsService`, `DuelsGateway`, `PetService`)
- **`PaidDuelsService.sweep` (`paid-duels.service.ts:54, 380-467`):** Every **5,000 ms**, lock `job:paid-duels-sweep` (20s TTL), skipped when `DUELS_ENGINE_ENABLED === 'false'` (`worker` only). Releases timed-out `WAITING` rooms, refunds no-show `MATCHED` rooms, and settles any finished `Duel` whose paid room missed inline settlement.
- **`DuelsGateway` (`duels.gateway.ts:143-144`):** `ticker` (**1,000 ms**) matchmakes free ranked/bot queues and starts/bot-fills paid rooms; `sweeper` (**5 min**) abandons `ACTIVE` duels stalled >15 min. Runs exclusively on `worker` (`DUELS_ENGINE_ENABLED="true"`).
- **`PetService.retrainTimer` (`pet.service.ts:451-486`):** Every **1h** (+ 30s startup `setTimeout`), re-runs `maybeRunScheduledRetrain()` using collective-learning telemetry (`minNewEvents`, `minIntervalHours`, up to 500 users / 25,000 `PetEvent` rows). **Defect `API-003`:** Not protected by `RedisService.withLock`, so all 3 replicas execute concurrently.

---

## 4. Missing / Manual-Only Enterprise Tasks (`API-005`)

Inspection of all `apps/api/src/admin/` enterprise controllers confirms **three background concepts exist only as manual HTTP endpoints** and have **zero scheduled background workers**:
1. **AlertRule Evaluation (`enterprise-operations.controller.ts:344`):** Evaluated only on `POST /v1/admin/enterprise/incidents/alert-rules/evaluate`.
2. **ScheduledExport Execution (`enterprise-exports.controller.ts:366`):** `ScheduledExport.cronExpression` / `nextRunAt` are never polled; executes only when an admin calls `POST /v1/admin/enterprise/exports/scheduled/run`.
3. **Generic DataRetentionPolicy Execution (`enterprise-exports.controller.ts:443`):** Runs only via manual `POST /v1/admin/enterprise/exports/retention/run` (unlike proctoring retention, which runs hourly).

---

## 5. Related Documents

- [SCHEDULED-JOBS.md](./SCHEDULED-JOBS.md)
- [EVENT-ARCHITECTURE.md](../architecture/EVENT-ARCHITECTURE.md)
- [REALTIME-ARCHITECTURE.md](../architecture/REALTIME-ARCHITECTURE.md)
- [TRANSACTIONS-AND-CONCURRENCY.md](./TRANSACTIONS-AND-CONCURRENCY.md)
