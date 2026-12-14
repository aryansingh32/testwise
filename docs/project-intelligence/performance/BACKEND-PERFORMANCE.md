# Backend Performance, Hot Paths & Background Jobs — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + `docs/project-intelligence/` artifacts)

---

## 1. Scope & Investigation Methodology

This document traces high-frequency HTTP request hot paths, middleware write amplification, in-process caching (`TtlCache`, `AppConfigService`, `UserAuthGuard`), payment/commerce lock hold times, home/store payload fan-out, admin monitoring queries, and background `setInterval` workers across `apps/api/src/`.

---

## 2. Source Files Inspected

| Source File | Total Lines | Inspected Range | Purpose |
|---|---:|---|---|
| `apps/api/src/admin/request-monitor.ts` | 50 | 1–50 (full) | Per-request logging middleware -> DB amplification (`PERF-001`) |
| `apps/api/src/telemetry/telemetry.service.ts` | 681 | 1–681 (full) | `recordHttpActivity` (`PetPreference` read + `VisitorSession` upsert) |
| `apps/api/src/admin/services/monitoring.service.ts` | 1033 | 1–330, 695–1033 | `logRequest`, latency percentiles, `getBusinessMetrics`, `getSLOs`, `getRealtimeMetrics` |
| `apps/api/src/payments/payments.service.ts` | 721 | 1–721 (full) | `singleFlight`, `createOrder` HTTP call inside DB advisory lock (`PERF-002`) |
| `apps/api/src/cms/cms.controller.ts` | 304 | 1–304 (full) | `HomeController.home`, `continueLearning` (`Attempt.paper` leak), `shared` cache (`PERF-003`) |
| `apps/api/src/store/store.service.ts` | 1721 | 1–100, 520–580, 740–780 | `cardInclude`, `browse()`, `marketplace()` full catalog loads (`PERF-003`) |
| `apps/api/src/attempts/attempts.service.ts` | 807 | 1–807 (full) | `testTrees` & `papers` `TtlCache`, raw SQL autosave UPSERT, `autoSubmitDue` |
| `apps/api/src/common/ttl-cache.ts` | 36 | 1–36 (full) | Single-flight cache & whole-map `.clear()` overflow eviction (`PERF-006`) |
| `apps/api/src/common/auth.guards.ts` | 134 | 1–134 (full) | `UserAuthGuard` 5s local cache vs `AdminAuthGuard` per-request DB lookup |
| `apps/api/src/notifications/push.worker.ts` | 160 | 1–160 (full) | Outbox polling (2s), `PAGE = 500`, sequential provider HTTP dispatch (`PERF-005`) |

---

## 3. Request Lifecycle Hot-Path Analysis

```mermaid
flowchart LR
    Req["HTTP Request (e.g. GET /v1/home)"] --> Auth["Guard (USER: 5s local Map + Redis revoked; ADMIN: live Postgres read)"]
    Auth --> Sec["SecurityEnforcerMiddleware (3s snapshot + optional Redis dynrl incr)"]
    Sec --> Biz["Controller / Service Handler (Home / Store / Practice / Payments)"]
    Biz --> ResFinish["res.once('finish') -> requestMonitor (pending < 100)"]
    ResFinish -->|"1 INSERT"| RL["MonitoringService.logRequest -> RequestLog"]
    ResFinish -->|"1 SELECT + 1 UPSERT"| VS["TelemetryService.recordHttpActivity -> PetPreference + VisitorSession"]
```

### 3.1 Per-Request Write Amplification (`PERF-001`, Critical)
- **Where:** `apps/api/src/admin/request-monitor.ts:20-47`, `monitoring.service.ts:102-109`, `telemetry.service.ts:503-546`.
- **What executes on every finished HTTP response (including 200/304/404):**
  1. `monitoring.logRequest(...)` inserts a new row into `"RequestLog"` (`prisma.requestLog.create`).
  2. `telemetry.recordHttpActivity(...)` (for every non-`/health` request where `userId || visitorId` exists, and note `SecurityEnforcerMiddleware` sets `tw_vid` visitor cookie on **every unauthenticated visitor**!) reads `prisma.petPreference.findUnique({ where: { userId } })` (`hasTelemetryConsent` at `telemetry.service.ts:143-150`) and then upserts `prisma.visitorSession.upsert` (`INSERT ... ON CONFLICT DO UPDATE`).
  3. On `401/403/429`, increments `Redis` `sec:abuse:{ip}` and queries/writes `FraudAlert` at `hits === 25`.
- **Protection & Failure Behavior:** Bounded only by `if (pending >= 100) { warn(); return; }` per API replica (`request-monitor.ts:21`). At 500 req/s across `api1`/`api2`, middleware generates up to **1,500 Postgres queries/sec** (`INSERT` + `SELECT` + `UPSERT`) purely for operational telemetry until `pending >= 100` begins silently dropping records.

### 3.2 Payment Gateway Lock Hold (`PERF-002`, High)
- **Where:** `apps/api/src/payments/payments.service.ts:148-199`.
- **Mechanism:** `singleFlight` (`148-154`) deduplicates concurrent same-key calls per replica, while Postgres `pg_advisory_xact_lock(hashtextextended(idempotencyKey, 0))` (`162`) serializes cross-replica retries. However, `await p.createOrder(...)` (`179`) performs outbound Razorpay HTTPS requests (`createOrder` + optional fallback `createPaymentLink`, up to `10_000ms` timeout each) **inside the open database transaction**.
- **Scaling Impact:** During payment-gateway degradation or checkout surges, every unique user checkout occupies 1 of the container's 25 Postgres connections for seconds while waiting on external network I/O.

### 3.3 Heavy Student Read Endpoints: `/v1/home` & `/v1/store/*` (`PERF-003`, High)
- **`GET /v1/home` (`cms.controller.ts:70-220` + `home.tsx:707-711`):**
  - Polled automatically every **30 seconds** by open mobile/web Home screens.
  - Shared public pieces (`banners`, `sections`, `exams`, `leaderboard`, `tournaments`, `event-ad-tournaments`) use `HomeController.shared` (`TtlCache(8_000, 200)`), eliminating ~10 shared queries when warm.
  - **Per-user uncached fan-out:** Queries `userExam`, `continueLearning` (`attempt.findMany`, `enrollment.findMany`, `attempt.groupBy`), missions, unread notification count, user XP/streak.
  - **`Attempt.paper` JSONB Over-Fetch (`cms.controller.ts:89-106`):** `continueLearning` fetches up to 3 `IN_PROGRESS` attempts **without `omit: { paper: true }`** solely to compute `(a.paper as { questions: unknown[] }).questions.length` (`104`) — pulling megabytes of frozen question stems/options/solutions over the wire from Postgres into Node every 30s for every user with open attempts! (Contrast `AttemptsService.ownedOpen` at `attempts.service.ts:389` which correctly uses `omit: { paper: true }`.)
- **`GET /v1/store/browse` & `GET /v1/store/marketplace` (`store.service.ts:37-65,523-562,742-776`):**
  - Both endpoints query **`prisma.testSeries.findMany({ where: { status: 'PUBLISHED' }, include: { ...cardInclude, enrollments: this.activeEnrollment(userId) } })`** with **zero DB `take`/`skip` limit and zero caching**.
  - `cardInclude` (`37-65`) nested-includes `exam`, ALL published `tests`, and for EVERY test, **ALL `TestQuestion` rows -> `Question.difficulty` + `Subject`** — purely to compute catalog facet counts and subject badges in JS before slicing 12 items for page 1! As test series and mock test counts grow, every single Store load pulls the entire published catalog graph from Postgres.

### 3.4 Heavy Admin Monitoring & Analytics Queries (`PERF-006`, Medium)
- **`MonitoringService.getBusinessMetrics` (`monitoring.service.ts:698-858`):** Fires **20 concurrent queries** (`User.count` x 6 windows, `LedgerEntry.aggregate` x 4 windows, `Order.groupBy`, `calculateRetention(1/7/30)`, `buildRetentionGrid(7, 6)` running 6 sequential `user.findMany({ take: 1000 })`, `getFeatureUsageCounts` scanning up to **`duel.findMany({ take: 50000 })`** at line `326`) with **no caching**.
- **`MonitoringService.getRealtimeMetrics` (`993-1018`) & `getSLOs` (`911-942`):** Triggered every 10s / 60s by `ApiMonitoring.tsx`, running `RequestLog` counts, `percentile_cont(0.5/0.95/0.99/0.999)` over `RequestLog`, and `groupBy(['userId'])`. Also note `getSLOs` (`938-939`) calculates error rate using `responseStatus >= 400` (`getErrorRate:226`), misclassifying client `4xx` responses (401/403/404/429) as API availability failures.

---

## 4. Caching Behavior & Thundering-Herd Risks

Verified against `apps/api/src/common/ttl-cache.ts`, `auth.guards.ts`, `app-config.service.ts`, and `docs/project-intelligence/backend/CACHING.md`:
- **Good Single-Flight Mitigation:** `TtlCache.get()` caches the pending `Promise`, ensuring simultaneous misses coalesce to 1 DB query (e.g., `AttemptsService.testTrees` at tournament start), and immediately deletes rejected promises (`ttl-cache.ts:19-22`).
- **Whole-Map Eviction Cliff (`PERF-006`):** `if (this.entries.size >= this.maxEntries) this.entries.clear();` (`ttl-cache.ts:18,29`, and identically in `UserAuthGuard.userCache` at `50,000` entries and `AuthService.streakDone` at `200,000` entries). Unlike LRU eviction, hitting `maxEntries` (e.g., `AttemptsService.papers` hitting `1,500` concurrent attempts during a tournament!) wipes **100% of cached entries at once**, causing a sharp re-fetch spike across Postgres for all `1,500` active sessions!

---

## 5. Background `setInterval` Workers

Across `apps/api/src/` (`worker` vs `api1`/`api2`), periodic work runs inside NestJS `OnModuleInit` timers rather than a durable job queue (e.g., BullMQ):
- **`AttemptsService` (`attempts.service.ts:54`):** Every `15s` (Redis lock `job:auto-submit`, 60s TTL) auto-submits expired attempts across all nodes.
- **`ProctoringService` (`proctoring.service.ts:87-88`):** Every `15s` (`job:proctor-offline`, 30s TTL) scans up to 500 stale sessions; every `3600s` (`job:proctor-retention`, 600s TTL) deletes up to 5,000 old snapshots/evidence files.
- **`PaymentsService` (`payments.service.ts:78`):** Every `60s` (`job:expire-orders`) expires stale orders.
- **`PushWorker` (`push.worker.ts:28,43-158`):** Every `2s` (`job:push`, 30s TTL) claims up to 20 outbox jobs sequentially (`for (const job of due)`), pages `PushDevice` in chunks of `PAGE = 500`, and sends provider HTTP batches (`FCM`/`APNs`) sequentially (`for (const [key, group] of groups)`), causing head-of-line blocking if one broadcast tournament campaign has 100k devices while transactional OTP/support pushes wait in `PushOutbox`.
- **`AnswerAnalysisService` (`answer-analysis.service.ts:38`):** Runs every `60s` (`ANSWER_ANALYSIS_ENABLED=true` on `worker` only) scanning up to 200 newly submitted attempts (`PERF-005`).
- **`DuelsGateway` (`duels.gateway.ts:143-144`):** `matchmake()` every `1s` + stale duel cleanup every `5m` (`worker` only, `DUELS_ENGINE_ENABLED=true`).

---

## 6. Verification Status & Known Limitations

- **Verified by Source & Test Suites:** `AttemptsService` autosave batch SQL UPSERT & `testTrees`/`papers` caching verified via `attempts/*.spec.ts` and `ttl-cache.spec.ts` (`api-jest-real.log`); `PaymentsService.singleFlight` verified in `payments/single-flight.spec.ts`.
- **Unverified Live Load:** Exact latency curves under 1,000 concurrent users with Question Bank v5 + active telemetry middleware have not been measured (`PERF-008`).

---

## 7. Related Documents

- [PERFORMANCE-OVERVIEW.md](./PERFORMANCE-OVERVIEW.md)
- [DATABASE-PERFORMANCE.md](./DATABASE-PERFORMANCE.md)
- [QUESTION-BANK-SCALABILITY.md](./QUESTION-BANK-SCALABILITY.md)
- [REALTIME-SCALABILITY.md](./REALTIME-SCALABILITY.md)
- [MEASURED-BENCHMARKS.md](./MEASURED-BENCHMARKS.md)
