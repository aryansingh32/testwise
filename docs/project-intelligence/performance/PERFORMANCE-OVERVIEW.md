# Performance & Scalability Overview — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + `docs/project-intelligence/` artifacts)

---

## 1. Scope & Investigation Methodology

This overview synthesizes Testwise's production deployment topology (`deploy/oracle/`), database pool & index posture (`apps/api/prisma/`), HTTP/WebSocket hot paths, multi-layer caching (`TtlCache`, Redis), Question Bank v5 (~83.4k+ rows) scaling behavior, frontend bundle/rendering budgets, and the consolidated Bottleneck Registry (`PERF-001`–`PERF-008`). Every bottleneck cites exact observed source files and line ranges; measured vs historical vs unmeasured benchmarks are strictly separated in [MEASURED-BENCHMARKS.md](./MEASURED-BENCHMARKS.md).

---

## 2. Source Files Inspected

| Source File | Total Lines | Inspected Range | Purpose |
|---|---:|---|---|
| `deploy/oracle/docker-compose.yml` | 142 | 1–142 (full) | Oracle ARM 6-service topology, Postgres & Redis tuning, connection limits |
| `deploy/oracle/Caddyfile` | 63 | 1–63 (full) | Edge routing (`least_conn` API, pinned `/socket.io/*`, `/livekit/*`) |
| `deploy/oracle/livekit.yaml` | 12 | 1–12 (full) | Single-node LiveKit SFU ports & host binding |
| `apps/api/src/main.ts` | 101 | 1–101 (full) | Keep-alive (`65s`/`66s`), graceful shutdown drain, Redis Socket.IO adapter |
| `apps/api/src/app.module.ts` | 220 | 1–220 (full) | Global `ThrottlerModule` (`300/60s`), `/health` event-loop lag monitor |
| `apps/api/src/common/prisma.service.ts` | 35 | 1–35 (full) | Connection & transaction timeout defaults |
| `apps/api/src/common/redis.service.ts` | 212 | 1–212 (full) | 2s Redis command timeout & 5s circuit breaker |
| `apps/api/src/common/ttl-cache.ts` | 36 | 1–36 (full) | Single-flight `TtlCache` primitive & `.clear()` cap eviction |
| `apps/api/src/admin/request-monitor.ts` | 50 | 1–50 (full) | Per-request logging middleware (`pending >= 100` bound) |
| `docs/project-intelligence/backend/CACHING.md` | 94 | 1–94 (full) | Multi-layer cache inventory cross-reference |
| `docs/SCALING-AND-EXAM-INTEGRITY.md` | 170 | 1–170 (full) | Oct 2026 local sizing baseline & current operational target |

---

## 3. Production Runtime Topology & Sizing Limits

```mermaid
flowchart TD
    Clients["Students & Admins (Mobile RN / Web / Admin SPA)"] -->|"HTTPS / WSS"| Caddy["Caddy (network_mode: host, zstd/gzip, /srv/admin)"]
    Caddy -->|"/v1/*, /health, /uploads/* (least_conn, 5s healthcheck)"| API1["api1 :4001 (pool=25, DUELS=false, ANALYSIS=false)"]
    Caddy -->|"/v1/*, /health, /uploads/* (least_conn, 5s healthcheck)"| API2["api2 :4002 (pool=25, DUELS=false, ANALYSIS=false)"]
    Caddy -->|"/socket.io/* (pinned)"| Worker["worker :4010 (pool=25, DUELS=true, ANALYSIS=true)"]
    Caddy -->|"/livekit/* (+ 7881/tcp, 7882/udp)"| LK["LiveKit SFU v1.9 (:7880)"]

    API1 & API2 & Worker --> PG["PostgreSQL 17 (max_connections=200, shared_buffers=2GB, effective_cache=12GB, work_mem=16MB, jit=off)"]
    API1 & API2 & Worker --> Redis["Redis 7 (appendonly, 512mb maxmemory, volatile-lru)"]
    API1 & API2 & Worker --> Vols["Shared Docker Volumes: uploads + private_uploads"]
```

- **Host Profile (`AGENTS.md` / `docker-compose.yml:46-66`):** Single Oracle Cloud ARM VM (`4 OCPU / 24 GB RAM`) running Postgres (`max_connections=200`, `shared_buffers=2GB`, `effective_cache_size=12GB`, `work_mem=16MB`, `jit=off`, `log_min_duration_statement=500ms`), Redis (`512mb`, `volatile-lru`), LiveKit v1.9, Caddy, 2 stateless HTTP API containers (`api1`, `api2`), and 1 stateful `worker` container.
- **Database Pool Allocation:** `3 containers x connection_limit=25 = 75` active Prisma connections (leaving headroom under `max_connections=200` for migrations/maintenance/admin psql). Notice `prisma.service.ts` defaults (`pool_timeout=8`, `connect_timeout=3`) are explicitly overridden by `DATABASE_URL` in `docker-compose.yml:13` (`pool_timeout=10`, `connect_timeout=3`).

---

## 4. Master Bottleneck Registry (`PERF-001`–`PERF-008`)

| ID | Severity | Component / Path | Summary of Bottleneck | Status |
|---|---|---|---|---|
| `PERF-001` | **Critical** | `request-monitor.ts:20-47`, `telemetry.service.ts:503-546`, `monitoring.service.ts:102-108` | Every non-`/health` HTTP response triggers `monitoring.logRequest` (1 `INSERT RequestLog`) + `telemetry.recordHttpActivity` (`SELECT PetPreference` + `UPSERT VisitorSession`), multiplying DB write QPS 3x per request with no batching (`pending >= 100` cap). | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PERF-002` | **High** | `payments.service.ts:156-199` | `PaymentsService.createOrder()` holds a Prisma transaction + `pg_advisory_xact_lock` across up to 2 external Razorpay HTTP requests (`10_000ms` timeout each), starving the 25-slot connection pool under gateway latency. | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PERF-003` | **High** | `cms.controller.ts:86-106`, `store.service.ts:37-65,523-562,742-776`, `home.tsx:707-711` | `/v1/home` loads full `Attempt.paper` JSON blobs for `continueLearning` + ~9 queries every 30s (`home.tsx`); `/v1/store/browse` & `marketplace` load ALL `PUBLISHED` `TestSeries` with deep nested `tests -> questions -> subject` joins in Node memory on every request. | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PERF-004` | **High** | `practice.service.ts:170-265,771-820,1422-1440,2055-2101`, `intelligence.service.ts:538-924`, `catalog.controller.ts:85-133,341-368`, `questions.service.ts:302-317`, `duels.service.ts:57-68`, `tests.service.ts:215-236` | QB ~83k+ scaling hot spots: English-only FTS misses `textHi`; `exploreQuestions` raw subquery drops exam/difficulty/subtopic filters & caps `LIMIT 500`; `fetchBoundedCandidates` `maxSkip = 4000` sample bias; `EXAM` completion loops `270+` sequential SQL statements inside 1 tx; uncached `GROUPING SETS` & `examIntelligence` 12-query fan-out; `take: 2000/3000` JS shuffles. | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PERF-005` | **High** | `duels.gateway.ts:68-80,144,230-260`, `answer-analysis.service.ts:30-38,107-118`, `push.worker.ts:43-147` | Single-node `worker` lock-in: in-memory duel state prevents horizontal WebSocket scaling; 1s `matchmake()` polls `paid.matchedRooms()`; `peersOf` loads entire finished tournament `Attempt` + `paper` JSON into RAM (`max 3` map); `PushWorker` sends provider HTTP batches sequentially. | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PERF-006` | **Medium** | `monitoring.service.ts:112-330,698-858,911-942`, `ApiMonitoring.tsx:164-207`, `SecurityDashboard.tsx:172-176`, `ttl-cache.ts:18,29` | Uncached heavy analytics/monitoring queries (`getBusinessMetrics` ~20 parallel aggregations, `take: 50000` duels scan, full-table `RequestLog` counts); Admin UIs poll `/live` every 10s–30s; `TtlCache` runs O(1) full `.clear()` on capacity overflow triggering cold-cache thundering herds. | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PERF-007` | **Medium** | `apps/admin` bundle (`builds.log:232-236`), `apps/mobile/src/app/(tabs)/store.tsx:737-778` | Admin Vite bundle ships oversized chunks (`index-BbEGGH6f.js` `767.83 kB`, `LiveProctorVideo-BVdrxfFv.js` `613.82 kB`, `MathText-Bu5ZofRx.js` `268.92 kB`); mobile store catalog renders paginated cards inside non-virtualized `<ScrollView>` via `.map()`. | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PERF-008` | **Medium** | `apps/api/scripts/{load-test-auth.mjs,load-test-comprehensive.mjs}`, `api-jest-real.log` | Existing auth & comprehensive load-test scripts target 5–6 non-existent routes (`/v1/tests`, `/v1/questions`, `/v1/duels/matchmaking/queue`, `/v1/pet/state`, `/v1/notifications`, `/v1/users/me`), producing invalid 404 benchmarks; real-DB Jest takes `348.014s` (`238s+` specs + `178s` AdmZip import specs). | `BROKEN` (load scripts) / `IMPLEMENTED_AND_RUNTIME_VERIFIED` (Jest) (`HIGH`) |

---

## 5. Related Documents

- [FRONTEND-PERFORMANCE.md](./FRONTEND-PERFORMANCE.md)
- [BACKEND-PERFORMANCE.md](./BACKEND-PERFORMANCE.md)
- [DATABASE-PERFORMANCE.md](./DATABASE-PERFORMANCE.md)
- [QUESTION-BANK-SCALABILITY.md](./QUESTION-BANK-SCALABILITY.md)
- [REALTIME-SCALABILITY.md](./REALTIME-SCALABILITY.md)
- [MEASURED-BENCHMARKS.md](./MEASURED-BENCHMARKS.md)
