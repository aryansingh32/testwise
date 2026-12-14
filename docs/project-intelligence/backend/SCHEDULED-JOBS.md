# Scheduled Jobs & Timers Inventory

- **Title:** Testwise Scheduled Jobs, `setInterval` Loops & Startup Timers
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document is the complete catalog of every recurring `setInterval` loop, startup `setTimeout` trigger, and per-match/shutdown timer across `apps/api/src/`, verified via global AST/grep sweep (`rg -n "setInterval|setTimeout" apps/api/src/`) and direct file inspection. Note: Testwise uses **zero OS crons or `@nestjs/schedule` `@Cron()` decorators** inside application code; all recurring jobs are native `setInterval` handles registered in `OnModuleInit` / `afterInit` hooks.

### Source Files Inspected

- `apps/api/src/notifications/push.worker.ts` (1–160)
- `apps/api/src/notifications/scheduler.service.ts` (1–207)
- `apps/api/src/attempts/attempts.service.ts` (1–807)
- `apps/api/src/tournaments/tournaments.service.ts` (1–459)
- `apps/api/src/payments/payments.service.ts` (1–721)
- `apps/api/src/proctoring/proctoring.service.ts` (1–799)
- `apps/api/src/proctoring/answer-analysis.service.ts` (1–144)
- `apps/api/src/duels/paid-duels.service.ts` (1–467)
- `apps/api/src/duels/duels.gateway.ts` (1–892)
- `apps/api/src/pet/pet.service.ts` (438–486)
- `apps/api/src/main.ts` (72–97)
- `deploy/oracle/docker-compose.yml` (1–142)

---

## 2. Complete Inventory of Recurring `setInterval` Jobs (12 Jobs + 1 Shutdown Sweeper)

| # | Service & Field | File : Line | Cadence | Startup Trigger | Redis Lock Key | Lock TTL | Replica Execution Scope | Test Guard | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `PushWorker.timer` | `notifications/push.worker.ts:28` | `2,000 ms` (2s) | Next tick | `job:push` | `30,000 ms` | All replicas (1 leader wins lock) | `NODE_ENV !== 'test'` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 2 | `TournamentsService.timer` | `tournaments/tournaments.service.ts:111-112` | `5,000 ms` (5s) | Immediate (`run()` in `onModuleInit`) | `job:tournament-lifecycle` | `120,000 ms` | All replicas (1 leader wins lock) | `NODE_ENV !== 'test'` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 3 | `PaidDuelsService.timer` | `duels/paid-duels.service.ts:54` | `5,000 ms` (5s) | Next tick | `job:paid-duels-sweep` | `20,000 ms` | **`worker` only** (`DUELS_ENGINE_ENABLED !== 'false'`) | `NODE_ENV !== 'test'` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 4 | `AttemptsService.timer` | `attempts/attempts.service.ts:54` | `15,000 ms` (15s) | Next tick | `job:auto-submit` | `60,000 ms` | All replicas (1 leader wins lock) | `NODE_ENV !== 'test'` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 5 | `ProctoringService.timers[0]` | `proctoring/proctoring.service.ts:87` | `15,000 ms` (15s) | Next tick | `job:proctor-offline` | `30,000 ms` | All replicas (1 leader wins lock) | `NODE_ENV !== 'test'` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 6 | `NotificationScheduler.timer` | `notifications/scheduler.service.ts:45` | `30,000 ms` (30s) | `setTimeout(run, 5_000)` (`line 46`) | `job:notification-scheduler` | `120,000 ms` | All replicas (1 leader wins lock) | `NODE_ENV !== 'test'` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 7 | `PaymentsService.timer` | `payments/payments.service.ts:78` | `60,000 ms` (1m) | Next tick | `job:expire-orders` | `60,000 ms` | All replicas (1 leader wins lock) | `NODE_ENV !== 'test'` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 8 | `AnswerAnalysisService.timer` | `proctoring/answer-analysis.service.ts:38` | `60,000 ms` (1m) | Next tick | `job:answer-analysis` | `120,000 ms` | **`worker` only** (`ANSWER_ANALYSIS_ENABLED !== 'false'`) | `NODE_ENV !== 'test'` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 9 | `ProctoringService.timers[1]` | `proctoring/proctoring.service.ts:88` | `3,600,000 ms` (1h) | Next tick | `job:proctor-retention` | `600,000 ms` | All replicas (1 leader wins lock) | `NODE_ENV !== 'test'` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 10 | `DuelsGateway.ticker` | `duels/duels.gateway.ts:144` | `1,000 ms` (1s) | Next tick | **None** | — | **`worker` only** (`DUELS_ENGINE_ENABLED !== 'false'`) | `NODE_ENV !== 'test'` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 11 | `DuelsGateway.sweeper` | `duels/duels.gateway.ts:143` | `300,000 ms` (5m) | Next tick | **None** | — | **`worker` only** (`DUELS_ENGINE_ENABLED !== 'false'`) | `NODE_ENV !== 'test'` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 12 | `PetService.retrainTimer` | `pet/pet.service.ts:451` | `3,600,000 ms` (1h) | `setTimeout(..., 30_000)` (`line 456`) | **None (`API-003`)** | — | **All 3 replicas simultaneously** | `NODE_ENV !== 'test' && !JEST_WORKER_ID` | `PARTIALLY_IMPLEMENTED` |

*(Wait: non-job operational interval: `main.ts:86` spawns a 200ms `setInterval(() => server.closeIdleConnections?.(), 200)` strictly during SIGTERM/SIGINT graceful shutdown drain.)*

---

## 3. Ephemeral Per-Entity `setTimeout` Timers

Inside `DuelsGateway` (`apps/api/src/duels/duels.gateway.ts`), live duel rounds are driven by transient `setTimeout` handles tracked in `liveMatch.timers` (`cleared on forfeit/completion`):
- `duels.gateway.ts:549` — **3,500 ms** pre-question countdown after `duel:matched` before `ask(duelId, 0)`.
- `duels.gateway.ts:637` — Dynamic bot answer delay (`minAnswerSeconds..maxAnswerSeconds`) per question.
- `duels.gateway.ts:639` — `secondsPerQuestion * 1000 + 400` ms round timeout calling `resolve(duelId, i)`.
- `duels.gateway.ts:709` — **2,500 ms** answer reveal pause before calling `ask(i+1)` or `finish()`.
- `duels.gateway.ts:764, 822` — `rematchWindowSeconds * 1000 + 1,000` ms GC timer clearing `this.rematch` map entries.

---

## 4. Lifecycle Cleanup (`OnModuleDestroy`)

All interval services implement `onModuleDestroy()` to `clearInterval` / `clearTimeout` during `app.close()`:
- `PushWorker`, `NotificationScheduler`, `AttemptsService`, `TournamentsService`, `PaymentsService`, `ProctoringService`, `AnswerAnalysisService`, `PaidDuelsService`, `DuelsGateway`, `PetService` (`retrainTimer` & `retrainStartupTimer`).

---

## 5. Locking & Overlap Analysis

1. **Overrun Risk Assessment:** Lock TTLs (`20s`–`600s`) comfortably exceed normal batch sizes (`20` push rows, `500` attempts, `200` answer-analysis rows), though `NotificationScheduler` lacks a lease extension heartbeat if an unusually large batch (`> 120s`) ever executes under Postgres contention.
2. **Double Execution (`API-003`):** Only `PetService.retrainTimer` lacks a Redis distributed lock across `api1`, `api2`, and `worker`. All 3 replicas fire at ~30s post-boot and every 60m thereafter, running full `user`/`petEvent` queries before two lose on `CollectiveLearningModel.version` unique constraint (`P2002`).
3. **Zero-Execution Admin Jobs (`API-005`):**
   - `ScheduledExport` (`enterprise-exports.controller.ts:366`): No `setInterval` polls `nextRunAt`.
   - `DataRetentionPolicy` (`enterprise-exports.controller.ts:443`): No `setInterval` sweeps configured models.
   - `AlertRule` (`enterprise-operations.controller.ts:344`): No `setInterval` evaluates latency/error/RPS thresholds automatically.

---

## 6. Related Documents

- [BACKGROUND-WORKERS.md](./BACKGROUND-WORKERS.md)
- [TRANSACTIONS-AND-CONCURRENCY.md](./TRANSACTIONS-AND-CONCURRENCY.md)
- [BACKEND-ARCHITECTURE.md](../architecture/BACKEND-ARCHITECTURE.md)
