# Database Performance, Pooling & Index Coverage — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + `docs/project-intelligence/` artifacts)

---

## 1. Scope & Investigation Methodology

This document assesses PostgreSQL 17 performance configuration, Prisma pooling and transaction settings, index/constraint coverage across 128 models (`389` PostgreSQL indexes), hot-table growth risks (`RequestLog`, `VisitorSession`, `UserTelemetryEvent`), large JSONB storage (`Attempt.paper`), and query-plan anti-patterns observed in backend services.

---

## 2. Source Files Inspected

| Source File | Total Lines | Inspected Range | Purpose |
|---|---:|---|---|
| `deploy/oracle/docker-compose.yml` | 142 | 13, 36–104 | Postgres 17 tuning flags, per-container `connection_limit` & `pool_timeout` |
| `apps/api/src/common/prisma.service.ts` | 35 | 1–35 (full) | `withTimeoutDefaults` (`connect_timeout=3`, `pool_timeout=8`), `maxWait=15s`, `timeout=20s` |
| `docs/project-intelligence/database/INDEXES-AND-CONSTRAINTS.md` | 548 | 1–100 (cross-ref) | Verified 389 PG indexes (`388` btree + `1` GIN), 5 CHECKs, 5 triggers |
| `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/migration.sql` | 852 | 466–539 (via QB doc + grep) | GIN FTS `Question_textEn_fts_idx` & QB v5 composite indexes |
| `apps/api/prisma/migrations/20261207120000_enterprise_telemetry_pet_hardening/migration.sql` | — | 127–128 | `RequestLog_userId_createdAt_idx`, `RequestLog_ip_createdAt_idx` |
| `apps/api/prisma/migrations/20261012100000_perf_indexes/migration.sql` | — | 7–8 | `Attempt_userId_testId_idx` |
| `apps/api/src/attempts/attempts.service.ts` | 807 | 380–448, 517–525 | `Attempt` `FOR UPDATE` row lock, batch `VALUES` `AttemptAnswer` UPSERT, `omit: { paper: true }` |
| `apps/api/src/cms/cms.controller.ts` | 304 | 86–122 | Un-omitted `Attempt.paper` JSONB load in `continueLearning` (`PERF-003`) |
| `apps/api/src/questions/questions.service.ts` | 1732 | 302–317, 505–625 | Keyset `cursor` vs `skip` + `count()`, `summary()` counts, FTS `LIMIT 5000` |
| `apps/api/src/admin/services/monitoring.service.ts` | 1033 | 112–235, 993–1018 | `percentile_cont` queries & `RequestLog` filters (`ILIKE '%path%'`) |
| `apps/api/src/admin/enterprise-exports.controller.ts` | 465 | 443–464 | Unscheduled 3-table retention policy (`PERF-001` / `SEC-007`) |

---

## 3. PostgreSQL & Prisma Pool Architecture

### 3.1 Engine & Pool Parameters (`docker-compose.yml:13,46-52`, `prisma.service.ts:9-26`)
| Layer | Setting | Value | Engineering Assessment |
|---|---|---|---|
| **PostgreSQL 17** | `max_connections` | `200` | Supports 3 Node services (`75` Prisma connections) + overhead without PgBouncer |
| **PostgreSQL 17** | `shared_buffers` | `2GB` | ~8.3% of 24 GB host RAM (conservative to leave memory for OS page cache, API, LiveKit, Redis) |
| **PostgreSQL 17** | `effective_cache_size` | `12GB` | Hints planner to favor index scans over sequential scans |
| **PostgreSQL 17** | `work_mem` | `16MB` | Adequate for moderate sorts/hashes; multiple concurrent `GROUPING SETS` / `percentile_cont` queries scale proportionally |
| **PostgreSQL 17** | `random_page_cost` / `jit` | `1.1` / `off` | Optimized for fast OCI block/NVMe reads; `jit=off` prevents LLVM compilation spikes on short OLTP queries |
| **PostgreSQL 17** | `log_min_duration_statement` | `500` ms | Slow query observability threshold |
| **Prisma Client** | `connection_limit` / `pool_timeout` | `25` / `10`s (`8s` code default) | `3 x 25 = 75` connections max. Fails fast with `P2024` -> `503 + Retry-After` (`all-exceptions.filter.ts`) under saturation |
| **Prisma Tx** | `maxWait` / `timeout` | `15,000` ms / `20,000` ms | High lock wait tolerance accommodates tournament start/submit bursts, though long locks (e.g. `PERF-002` Razorpay HTTP inside tx) amplify queueing |

---

## 4. Index Coverage, Hot Writes & Anti-Patterns

### 4.1 High-Performance Patterns Implemented (`IMPLEMENTED_SOURCE_VERIFIED`, `HIGH`)
- **Single-Statement Batch Autosave (`attempts.service.ts:427-441`):** Replaced N sequential upserts with a single `INSERT INTO "AttemptAnswer" ... FROM (VALUES ...) ON CONFLICT ("attemptId", "questionId") DO UPDATE` statement under `SELECT id FROM "Attempt" WHERE id = $1 FOR UPDATE`, preserving `timeSpentSec = GREATEST(...)` and atomic `changeCount` increments.
- **English Full-Text Search GIN Index (`migration.sql:493`):** `Question_textEn_fts_idx` accelerates English keyword queries in `QuestionsService.resolveSearchIds` and `PracticeService.exploreQuestions` compared to `%ILIKE%` full scans.
- **Telemetry & Attempt Indexes:** `Attempt(userId, testId)`, `AttemptEvent(attemptId, at)` + deduplication unique indexes, `RequestLog(userId, createdAt)` and `(ip, createdAt)`.

### 4.2 Confirmed Database Bottlenecks
1. **Unbounded Log & Telemetry Table Growth (`PERF-001`):**
   - `requestMonitor` (`request-monitor.ts:20-47`) appends to `RequestLog` and upserts `VisitorSession` on almost every API response; `TelemetryController` appends batches to `UserTelemetryEvent`.
   - `EnterpriseExportsController.runRetention()` (`443-464`) has **no background cron/interval scheduler** — rows in `RequestLog` and `UserTelemetryEvent` grow without bound until an admin manually triggers retention, inflating `B-tree` indexes and slowing `percentile_cont` / `count(*)` queries in `MonitoringService`.
2. **`RequestLog` Substring `ILIKE '%path%'` & Un-indexed Range Scans (`monitoring.service.ts:118-134,197-201`):**
   - `getLatencyPercentiles`, `getLatencyByEndpoint`, and `getErrorRate` filter `"path" ILIKE '%pattern%'` without a trigram (`pg_trgm`) index and aggregate `percentile_cont(0.5/0.95/0.99/0.999)` across live `RequestLog` windows without pre-aggregated time-bucket tables (`PERF-006`).
3. **`Attempt.paper` JSONB Toasting & Over-Fetch (`cms.controller.ts:89-105`, `answer-analysis.service.ts:112`):**
   - Each `Attempt` row stores a frozen `paper` JSONB snapshot (full question stems, options, solutions for 30–180 questions). `AttemptsService.ownedOpen` (`389`) omits `paper`, whereas `HomeController.continueLearning` (`89-105`) loads up to 3 `paper` blobs every 30s solely for `.questions.length`, and `AnswerAnalysisService.peersOf` (`112`) loads all finished tournament `Attempt`s + `paper` blobs into worker RAM.
4. **Long-Held Transactions & `pg_advisory_xact_lock` Over External I/O (`PERF-002`):**
   - `PaymentsService.createOrder` (`162,179`) holds an open Postgres transaction and connection across 10s+ Razorpay HTTP calls.
   - `PracticeService.completeSession` (`2055-2101`) runs sequential `findUnique` + `upsert` + `question.update` per answered question inside a single transaction (~270 serial DB statements for a 90-question EXAM practice session).
5. **Unindexed Hindi Search Fallback (`PERF-004`):**
   - Only `textEn` has a PostgreSQL GIN FTS index (`Question_textEn_fts_idx`); searches falling back to `textHi: { contains: q, mode: 'insensitive' }` (`questions.service.ts:438`, `practice.service.ts:803`) trigger sequential/bitmap heap scans across 83k+ rows, and FTS queries themselves ignore `textHi` completely when `usedFts = true`.
6. **Concurrent Overwrite Race on `Question` Stats (`practice.service.ts:1845-1853, 2095-2099`):**
   - Updating `attemptCount`, `avgTimeSec`, and `empiricalAccuracy` via JS read-modify-write (`tx.question.update`) rather than atomic SQL increments loses updates under concurrent student submissions on the same question.

---

## 5. Verification Status & Known Limitations

- **Verified:** All 30 migrations and Prisma schema validated (`prisma-validate.log`); batch autosave, transaction rollback, and concurrency locks verified in `attempts/*.spec.ts` and `commerce-concurrency.spec.ts` (`api-jest-real.log`).
- **Missing Infrastructure for Scale Beyond Single Node:** No `PgBouncer` transaction pooler is deployed yet (`docker-compose.yml` relies directly on Postgres `max_connections=200`); `RequestLog` lacks time-partitioning or scheduled cleanup.

---

## 6. Related Documents

- [PERFORMANCE-OVERVIEW.md](./PERFORMANCE-OVERVIEW.md)
- [BACKEND-PERFORMANCE.md](./BACKEND-PERFORMANCE.md)
- [QUESTION-BANK-SCALABILITY.md](./QUESTION-BANK-SCALABILITY.md)
- [../database/INDEXES-AND-CONSTRAINTS.md](../database/INDEXES-AND-CONSTRAINTS.md)
