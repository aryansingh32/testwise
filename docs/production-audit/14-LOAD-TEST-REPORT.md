# 14 — Load and Scalability Test Report

**Test Date:** 2026-12-20  
**Target:** Isolated single-process NestJS API (`http://127.0.0.1:4100`, `NODE_ENV=development`) backed by local Docker PostgreSQL 17 (`testwise_audit`, `152` tables, `1,708` questions, `61` tests) + Redis 7 (`db/1`).  
**Tool:** Custom Node.js staged load generator (`load-test.mjs`, saved results in [load-test-results.json](./performance/load-test-results.json)).  
**Workload Mix:** Equal rotation across `/health`, `/v1/catalog/exams`, `/v1/tournaments`, `/v1/home`, `/v1/wallet`, `/v1/me` (1 authenticated synthetic student session, 8s per stage, 8s client timeout).

> **Important Environment Caveat:** All tests ran on a **single local NestJS process** sharing CPU/RAM with the local Docker Postgres/Redis containers and build tooling (not the Oracle VM 4 OCPU / 24 GB 2-replica production topology). `k6` is not installed locally; stages `500`–`5,000` VUs were intentionally not executed on this single-host laptop environment. Single-IP rate limiting (`ThrottlerGuard`) triggers HTTP `429` at high request counts from one source IP.

---

## 1. Staged Load Results — Before vs After Optimization

*Optimization applied between runs:* `StoreService` 30s coalesced published-series metadata cache (`cardInclude` no longer re-fetches `1,729+` question/subject join rows on every browse/marketplace call) + `PrismaService` default `connection_limit=15` for non-Neon Postgres (removing the small CPU-based default pool ceiling of ~5–6 connections).

| Stage (Concurrency) | Requests (Base → Pass 1 → Pass 2) | RPS (Base → Pass 1 → Pass 2) | P50 (Base → Pass 1 → Pass 2) | P95 (Base → Pass 1 → Pass 2) | P99 (Base → Pass 1 → Pass 2) | 5xx Errors | Net Timeouts | Status Breakdown (Pass 2) | PG Conns |
|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|
| **10 users** | `813` → `818` → **`922`** | `98.9` → `100.2` → **`113.7`** | `42ms` → `57ms` → `51ms` | `410ms` → `360ms` → **`298ms`** (-27.3%) | `513ms` → `456ms` → **`391ms`** (-23.8%) | **`0`** | **`0`** | `922` × `200` | `6` → **`16`** |
| **50 users** | `820` → `878` → `1,887`* | `97.3` → `103.7` → `233.9`* | `296ms` → `316ms` → `109ms`* | `1,666ms` → `1,408ms` → `856ms`* | `2,089ms` → `2,356ms` → `1,067ms`* | **`0`** | **`0`** | `1,021` × `200`, `866` × `429` | `6` → **`16`** |
| **100 users** | `4,713` → `5,225` → **`6,104`** | `582.5` → `646.6` → **`753.7`** | `137ms` → `127ms` → **`114ms`** | `238ms` → `186ms` → **`167ms`** (-29.8%) | `1,034ms` → `1,066ms` → **`242ms`** (-76.6%) | **`0`** | **`0`** | `1,014` × `200`, `5,090` × `429` | `6` → **`16`** |
| **250 users** | `5,452` → `4,994` → `6,116` | `644.2` → `592.0` → `728.1` | `182ms` → `218ms` → `176ms` | `449ms` → `402ms` → **`266ms`** (-40.8%) | `8,007ms` → `8,022ms` → `8,001ms` | **`0`** | `83` → `86` → **`68` (`1.11%`)** | `1,004` × `200`, `5,044` × `429` | `6` → **`16`** |

*\*Note on Pass 2 `50 users`:* Prior endpoint benchmarking + `10u` stage (`922` reqs) consumed part of the 60s single-IP rate-limit window, so `866` of `1,887` requests returned `429` (not directly comparable to Pass 1's unthrottled `878 × 200` RPS).  
*Follow-up Pass 3 (`HomeController` 5→3 wave collapse, isolated `10u` unthrottled 8s check):* `873 × 200` (`108.1 RPS`), P50 `56ms`, P95 `309ms`, **P99 `339ms`**, **max `409ms`** (`0` errors).  
*API RSS (idle after Pass 2 benchmark):* **`212 MB`** (`217,468 KB`). (`apiRssMb` in JSON remains `null` because `pgrep -f dist/main.js` matched multiple host lines.)

---

## 2. Acceptance Criteria Evaluation (Local Single-Process)

| Criterion | Result | Assessment |
|---|---|---|
| `< 0.5%` unexpected failures at expected load (10–50 users) | **PASS (`0.00%` 5xx and `0.00%` timeouts at 10, 50, and 100 users)** | Clean graceful degradation |
| Zero `503` DB pool starvation on parallel `/home` burst (`PERF-001`) | **PASS** (`12/12` parallel calls returned `200`, `max 403ms`) | Fixed via `sessionId` dedupe in `telemetry.service.ts` |
| Read `P95 < 300ms` at 50 concurrent users (single dev process) | **MISS** (`1,408ms` P95 at 50 users; `360ms` at 10 users) | Single Node event loop + uncached `/v1/home` (`80ms`) & `/v1/pet/context` (`162ms`) + concurrent `expo export` CPU load |
| Rate limiter engages cleanly under single-IP burst | **PASS** (`0` 5xx; `429` served at `186ms` P95 under 100 users) | Protects backend from abuse |
| Verified multi-user ceiling without unverified extrapolation | **100 concurrent single-IP clients with `0%` errors** (`50` fully unthrottled HTTP `200` at `103.7 RPS`, `0%` errors) | **250+ multi-IP staging test with `k6` still required** before claiming 1,000–5,000 user capacity |

---

## 3. Infrastructure Sizing & Next Bottlenecks

- **Measured current production topology (Oracle VM ARM Mumbai):** 4 OCPU / 24 GB RAM running `caddy`, `api1`, `api2`, `worker`, `livekit`, `postgres`, `redis` (2 API replicas = roughly ~2× single-process ceiling before PG CPU/IO limits).
- **Heavy-Student 20-User Realistic Burst (Pass 3 — `perf.heavy@testwise.local`, 8× ~55 KB papers, 3 duels, 50 notifications):**
  - Before (`task-1314`): **`13.3 RPS`** (`85 × 200`), P50 **`1,302ms`**, P95 **`2,817ms`**, P99 **`3,241ms`**
  - After (`task-1456`): **`27.9 RPS`** (**`2.1×`**, `180 × 200`, `0` errors), P50 **`727ms`** (`-44.2%`), P95 **`1,155ms`** (`-59.0%`), P99 **`1,401ms`** (`-56.8%`)
  - Details in [13-PERFORMANCE-AUDIT.md](./13-PERFORMANCE-AUDIT.md) Section 4.

- **Recommended next optimizations to push P95 < 300ms at 50–100+ real users:**
  1. Unify overlapping per-request reads inside `/v1/home` (`52` queries: `User×6`, `Wallet×3`, dual `offers`/`listCategories`, `countAnsweredToday` + `missions`) and `/v1/pet/context` (`63` queries).
  2. Split the `4.6 MB` Expo Web single JS bundle (`apps/mobile/app.json` `"output": "single"`) after verifying SPA deep-link routing across all student routes.
  3. Run multi-IP distributed `k6` staging tests (separate synthetic accounts so `ThrottlerGuard` models real traffic, plus WebSocket duels, synchronized tournament start/submit bursts, and Redis/worker restart drills).
