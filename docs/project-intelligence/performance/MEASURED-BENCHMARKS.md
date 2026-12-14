# Measured Benchmarks, Test Timings & Load-Test Harness Audit — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + `docs/project-intelligence/` artifacts)

---

## 1. Scope & Strict Verification Principle

This document strictly distinguishes **verified current measurements recorded in this repository's evidence logs** from **historical pre-Question-Bank-v5 load-test notes**, **invalid/broken load-test scripts**, and **unmeasured production workloads**. Zero benchmark figures are invented or extrapolated.

---

## 2. Source Files Inspected

| Source File | Total Lines | Inspected Range | Purpose |
|---|---:|---|---|
| `docs/project-intelligence/evidence/test-logs/api-jest-real.log` | 94 | 1–94 (full) | Current real-DB NestJS Jest run (53 suites, 407 tests, timings) |
| `docs/project-intelligence/evidence/test-logs/api-jest.log` | 2 | 1–2 (full) | Empty-pattern `--runInBand` Jest log (`No tests found`) |
| `docs/project-intelligence/evidence/test-logs/builds.log` | 243 | 1–100, 200–243 | Monorepo build exit codes & exact Admin Vite asset sizes |
| `docs/project-intelligence/evidence/test-logs/mobile-test-api.log` | 132 | 1–132 (full) | Mobile API client token refresh / retry tests (`node --test`) |
| `docs/project-intelligence/evidence/test-logs/readiness-routes.log` | 106 | 1–100 (full) | Readiness deep-link gate & web alert adapter test (`1 pass, 1 fail`) |
| `docs/project-intelligence/evidence/test-logs/prisma-validate.log` | 13 | 1–13 (full) | Prisma schema validation output |
| `docs/project-intelligence/evidence/test-logs/py-pet-test.log` | 5 | 1–5 (full) | Python pet build test (`2 tests, 19.759s`) |
| `docs/project-intelligence/evidence/test-logs/py-qdata-test.log` | 10 | 1–10 (full) | Python QB v5 pipeline unit tests (`5 tests, 1.998s`) |
| `docs/project-intelligence/evidence/test-logs/python-unit-tests.log` | 17 | 1–17 (full) | Combined Python test discovery run (`6 tests, 1 error`) |
| `apps/api/scripts/load-test.mjs` | 52 | 1–52 (full) | `GET /health` 1,000-concurrency probe script |
| `apps/api/scripts/load-test-auth.mjs` | 147 | 1–147 (full) | Stale/broken authenticated load harness (`PERF-008`) |
| `apps/api/scripts/load-test-comprehensive.mjs` | 135 | 1–135 (full) | Stale/broken unauthenticated multi-endpoint harness (`PERF-008`) |
| `docs/SCALING-AND-EXAM-INTEGRITY.md` | 170 | 1–170 (full) | Oct 2026 historical baseline & `/health` probe citation |
| `docs/project-intelligence/question-bank/QUESTION-BANK-PERFORMANCE.md` | 69 | 1–69 (full) | Local QB v5 80k-row import measurement citation |

---

## 3. Directly Measured Results in Current Repository Logs

### 3.1 Backend & Mobile Test Suite Execution (`docs/project-intelligence/evidence/test-logs/`)
| Log File | Command / Scope | Exact Measured Output | Notable Outliers & Failures |
|---|---|---|---|
| `api-jest-real.log` | `jest --passWithNoTests` (real local Postgres) | **53 suites passed, 407 tests passed**, total **`348.014 s`** | 3 slow integration specs: `proctoring/reinstate.spec.ts` (**239.403 s**), `pet/pet.spec.ts` (**238.387 s**), `cms/event-ads.spec.ts` (**238.317 s**); AdmZip/QB specs: `import-jobs.spec.ts` (**95.078 s**), `import.service.spec.ts` (**83.269 s**); `login-hardening.spec.ts` (**11.193 s**), `answer-consistency.spec.ts` (**8.209 s**). |
| `mobile-test-api.log` | `node --test scripts/test-api-client.mjs` | **3 suites, 20 tests, 20 pass, 0 fail**, **`7,281.22 ms`** | Verifies 503 `Retry-After` GET retry (`1,079.69 ms`), idempotent POST retry (`1,316.63 ms`), shared 401 refresh lock (`106.77 ms`), hang timeout (`2,599.30 ms`). |
| `readiness-routes.log` | `scripts/readiness/routes.test.mjs` | **2 tests: 1 pass, 1 fail** | **Fail:** `every student deep link is covered by the root session gate` — `'join'` missing from actual array (`13.95 ms`). **Pass:** `screen alerts use the web-compatible confirmation adapter` (`19.30 ms`). |
| `builds.log` | `shared` (`tsc`), `api` (`nest build`), `admin` (`tsc -b && vite build`) | All 3 exited **`0`** (`SHARED_BUILD_EXIT=0`, `API_BUILD_EXIT=0`, `ADMIN_BUILD_EXIT=0`) | Admin Vite: `2,114 modules`, **`48.36 s`**, warnings on `>500 kB` chunks (`index-BbEGGH6f.js` **767.83 kB**, `LiveProctorVideo-BVdrxfFv.js` **613.82 kB**; `MathText-Bu5ZofRx.js` **268.92 kB**). |
| `py-pet-test.log` | `scripts/pet/test_build.py` (run from `scripts/pet`) | **2 tests OK** in **`19.759 s`** | Runs standalone when `PYTHONPATH` includes `scripts/pet`. |
| `py-qdata-test.log` | `scripts/question-data/` tests | **5 tests OK** in **`1.998 s`** | Bilingual completeness, reclassification, deduplication, numeric variants, card layouts. |
| `python-unit-tests.log` | Root `unittest` discovery | **6 tests, 1 error (`FAILED (errors=1)`)** in **`1.688 s`** | `scripts/pet/test_build.py` fails with `ModuleNotFoundError: No module named 'build'` unless run with working dir / module path inside `scripts/pet`. |
| `prisma-validate.log` | `prisma validate` | **Valid** (Prisma `6.10.1`) | Schema compiles cleanly against `DATABASE_URL` from `.env`. |

### 3.2 Question Bank v5 Local Ingestion Benchmark (`QUESTION-BANK-PERFORMANCE.md:42,62`)
- **Dataset:** `data/question-bank-v5/questions.jsonl` (`80,914` raw JSONL records yielding `83,420+` DB questions).
- **Recorded Local Run (`ImportJob cmxira7490000mz4mjl73rz7k`):** Committed **`80,126` rows + `9,276` unique assets** in **~11m 10s** across `81` batches (`<=1000` rows/batch, `useBulkFastPath` + `writtenShaCache`).

---

## 4. Historical Pre-v5 Load-Test Notes (`docs/SCALING-AND-EXAM-INTEGRITY.md:21-38`)

> [!WARNING]
> **Validity Caveat:** The numbers below come verbatim from `docs/SCALING-AND-EXAM-INTEGRITY.md` (dated **2026-10-12**) executed on a local **4-core / 8 GB developer box** *prior* to Question Bank v5 (~83k rows), `SecurityEnforcerMiddleware`, and enterprise `requestMonitor` (`RequestLog` + `VisitorSession`) writes. **They are NOT certified on the current commit (`53842ab...`) or against Oracle production.**

- **One-Shot `GET /health` Probe (`load-test.mjs` style, `CONCURRENCY=1000`):** `1,000/1,000` succeeded at **`387.8 req/s`**; latency **`p50 = 1,346 ms`**, **`p95 = 2,060 ms`**, **`p99 = 2,164 ms`**. (Explicitly described in `SCALING-AND-EXAM-INTEGRITY.md:21` as a DB/Redis ping smoke test, not exam capacity proof.)
- **Oct 2026 3-Replica Local Simulation (10,000 seeded users, 3 API replicas x 20 DB conn + 1 duel worker):**
  - **4-minute spread (1,000 exam sessions + 9,000 browsers = 48,013 req):** `0` errors; exam start `p50 142 ms / p95 865 ms`, autosave `p50 60 ms / p95 502 ms`, Home `p50 119 ms / p95 825 ms`, event-loop p99 `<= ~170 ms`.
  - **2-second start herd (1,000 starts simultaneously):** `0` errors; start `p50 ~8 s`, submit `p50 ~5 s` (~25 ms CPU/start, ~28 ms CPU/submit).
  - **60-second compressed burst (10,000 users):** **`14%` errors** (timeouts, 502s, Postgres pool exhaustion).
  - **Duel Sockets (1,000 sockets, 500 live duels):** `0` connect errors, `4,998/4,998` answers acked (`p50 6 ms, p99 97 ms`), RSS `~320 MB`.

---

## 5. Audit of Repository Load-Test Scripts (`PERF-008`)

| Script | Endpoints Targeted | Current Verification Finding | Validity |
|---|---|---|---|
| `apps/api/scripts/load-test.mjs` (`1-52`) | `GET /health` (`CONCURRENCY=1000`) | Exercises only `SELECT 1` + `redis.ping()` (`@SkipThrottle()`), skipping `UserAuthGuard`, `SecurityEnforcerMiddleware`, `ThrottlerGuard`, `requestMonitor` telemetry writes, and QB queries. | **Smoke Check Only** (`IMPLEMENTED_SOURCE_VERIFIED`) |
| `apps/api/scripts/load-test-auth.mjs` (`23-33`) | `POST /v1/auth/register`, `GET /health`, `/v1/tournaments`, `/v1/tests`, `/v1/store/series`, `/v1/questions`, `/v1/duels/matchmaking/queue`, `/v1/pet/state`, `/v1/notifications`, `/v1/users/me` | **6 of 9 endpoints DO NOT EXIST** in NestJS (`tests`, `store/series`, student `questions`, `duels/matchmaking/queue`, `pet/state`, `users/me`) and return **404 Not Found**, triggering false failure counts & error-monitoring overhead instead of real handler load! | **`BROKEN`** (stale routes) |
| `apps/api/scripts/load-test-comprehensive.mjs` (`12-21`) | Same unauthenticated 8-route list (`/v1/tests`, `/v1/store/series`, `/v1/questions`, `/v1/duels/matchmaking/queue`, `/v1/pet/state`, `/v1/notifications`) | Sends unauthenticated requests to nonexistent or auth-gated routes, yielding invalid 404/401 benchmark profiles and tripping `requestMonitor` `sec:abuse:{ip}` alerts (`401/403` counter). | **`BROKEN`** (stale routes) |

---

## 6. Unmeasured Production Workloads Requiring Staging Runs

The following paths have **zero current benchmark measurements** on the post-QB-v5 / post-telemetry codebase and cannot be claimed as capacity-verified:
1. End-to-end throughput under `requestMonitor` (`PERF-001` 3 DB writes/reads per request) + `SecurityEnforcerMiddleware` dynamic regex rules.
2. Live 83k+ question bank load for `/v1/practice/browse`, `/v1/practice/explore`, `/v1/practice/intelligence/:examId`, and `/v1/catalog/exams/:slug/syllabus` (`GROUPING SETS` + `QuestionClassification`).
3. Concurrent `/v1/store/browse` and `/v1/home` (`Attempt.paper` JSONB projection overhead, `PERF-003`) at 500–1,000 concurrent students.
4. LiveKit SFU (`livekit:7880`, `7881/tcp`, `7882/udp`) bandwidth & CPU saturation with >=100 simultaneous `LIVE` camera/mic/screen streams on the shared 4-OCPU Oracle ARM host.

---

## 7. Related Documents

- [PERFORMANCE-OVERVIEW.md](./PERFORMANCE-OVERVIEW.md)
- [BACKEND-PERFORMANCE.md](./BACKEND-PERFORMANCE.md)
- [DATABASE-PERFORMANCE.md](./DATABASE-PERFORMANCE.md)
- [QUESTION-BANK-SCALABILITY.md](./QUESTION-BANK-SCALABILITY.md)
- [REALTIME-SCALABILITY.md](./REALTIME-SCALABILITY.md)
