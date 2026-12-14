# Automated Test Suite Architecture & Coverage Gap Analysis

- **Title:** Testwise Test Infrastructure, Mocking Boundary & Coverage Gaps
- **Investigation date:** 2026-12-11 / 2026-12-12
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`31` modified tracked files + untracked v5 Question Bank / Admin / Practice files)
- **Scope:** Structural inspection of every automated test file across `apps/api/src/**/*.spec.ts` (`53` files), `apps/mobile/scripts/test-api-client.mjs`, `scripts/readiness/routes.test.mjs`, `scripts/pet/*.{py,mjs}`, `scripts/question-data/test_*.py`, `apps/admin`, and `packages/shared`.
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (API & Mobile API Client & Python) / `NOT_IMPLEMENTED` (Admin & Mobile UI Jest/Vitest suites, Live DB Supertest E2E suite)
- **Confidence:** `HIGH`

---

## 1. Monorepo Package Test Script Matrix

Verified directly across all 5 `package.json` files:

| Workspace Package | Defined Test / Lint Scripts | Automated Tests Present |
|---|---|---|
| Root (`package.json`) | `typecheck`, `test` (`pnpm -r test`), `load-test:api`, `audit:ci` | Delegates to package `test` scripts |
| `packages/shared` | `build`, `dev`, `typecheck` (**No `test` script**) | `0` package-local unit tests (`content-blocks.ts` & `schemas*.ts` are partially tested via `apps/api/src/common/schemas.spec.ts` and `attempts/scoring.spec.ts`) |
| `apps/api` | `typecheck`, `test` (`jest --passWithNoTests`), `load-test` | **53** Jest spec files (**407** passing tests) |
| `apps/admin` | `dev`, `build`, `preview`, `typecheck` (**No `test` or `lint` script**) | **0** Vitest / React Testing Library / Playwright tests (`0%` automated unit/component test coverage in `apps/admin`) |
| `apps/mobile` | `typecheck`, `test:api` (`node --test scripts/test-api-client.mjs`), `lint` (`expo lint`) | **3** Node test suites / **20** passing tests covering `lib/api.ts` token refresh & retry logic; **0** React Native component/screen tests (`npm test` does not exist) |
| `scripts/pet/` | Standalone scripts (`test_build.py` + ad-hoc `*.mjs`) | **2** Python `unittest` cases (`test_build.py`) + ad-hoc Node check scripts (`behavior-check.mjs`, `position-check.mjs`, `intelligence-check.mjs`, `browser-check.mjs`) |
| `scripts/question-data/` | Standalone Python `unittest` files (`test_*.py`) | **5** Python `unittest` cases (`test_build_v5_bank.py`, `test_scraper_solution_flags.py`) |
| `scripts/readiness/` | Standalone Node `routes.test.mjs` + `browser-audit.mjs` | **2** route/alert checks (`1` pass, `1` fail); controlled-fixture Chrome runner |

---

## 2. Backend Jest Suite Classification (`53` Files, `407` Tests)

Running static classification across all `53` `apps/api/src/**/*.spec.ts` files (`task-486` output) reveals **critical methodological nuance**:
- **Zero Supertest HTTP Integration Specs (`0 / 53`):** None of the 53 NestJS spec files instantiate an Express HTTP server with `supertest` (`request(app.getHttpServer())`) or execute against live PostgreSQL/Redis containers.
- **19 Pure Unit / Algorithm / Validator / Crypto Specs (Real In-Memory Logic):**
  - `src/ai/ai.service.spec.ts` (stubs `fetch`)
  - `src/common/{credential-rules,input-budget,pagination,prisma-url,production-env,schemas,storage,tokens,ttl-cache}.spec.ts` (9 files)
  - `src/duels/duel-logic.spec.ts`
  - `src/engagement/dates.spec.ts`
  - `src/payments/single-flight.spec.ts`
  - `src/proctoring/{answer-patterns,attestation,canonical-answers,features,heartbeat}.spec.ts` (5 files)
  - `src/referral/referral-graph.spec.ts`
- **34 Prisma/Dependency-Mocked Service Specs (Simulated DB & Transactions):**
  - `src/admin/enterprise.spec.ts`
  - `src/ai/{ai-enrichment,ai.controller}.spec.ts`
  - `src/app-config/config-concurrency.spec.ts`
  - `src/attempts/{answer-consistency,begin,policy-snapshot,scoring}.spec.ts`
  - `src/auth/{firebase-auth,login-hardening,onboarding}.spec.ts`
  - `src/cms/event-ads.spec.ts`
  - `src/{commerce-concurrency,security-enterprise,support-security}.spec.ts`
  - `src/common/{all-exceptions.filter,auth-guards}.spec.ts`
  - `src/duels/paid-economy.spec.ts`
  - `src/engagement/rewards.spec.ts`
  - `src/payments/{ledger,webhook}.spec.ts`
  - `src/pet/pet.spec.ts`
  - `src/practice/practice.spec.ts`
  - `src/proctoring/{auto-submit,reinstate}.spec.ts`
  - `src/questions/{import-jobs,import.service}.spec.ts`
  - `src/referral/referral.service.spec.ts`
  - `src/results/reward-consistency.spec.ts`
  - `src/store/{purchase-replay,store-marketplace}.spec.ts`
  - `src/tournaments/{registration-consistency,start-safety}.spec.ts`
  - `src/wallet/economy-safety.spec.ts`

> **Implication:** While `407/407` Jest assertions pass, **PostgreSQL trigger enforcement, constraint/locking contention (`FOR UPDATE`, `pg_advisory_xact_lock`), Socket.IO `/duels` & `/proctor` runtime handshakes, and real Multer file multipart uploads are NOT exercised by the Jest suite.**

---

## 3. High-Risk Uncovered Backend & Frontend Subsystems

| Domain / Subsystem | Uncovered Files / Capabilities | Consequence / Gap |
|---|---|---|
| **Socket.IO Gateways (`apps/api/src/`)** | `duels/duels.gateway.ts` (`892` lines), `proctoring/proctoring.gateway.ts` (`101` lines) | **0% Jest coverage.** Paid bot outcome steering, disconnect/reconnect grace timers, forfeit, rematch, and proctor `terminate` socket delivery are untested in Jest. |
| **Core Controllers (42 of 45 HTTP Controllers)** | Only `ai.controller.ts` & select middleware paths have direct `.spec.ts` tests; 40+ controllers (`student.controller.ts`, `wallet.controller.ts`, `questions.controller.ts`, `import-jobs.controller.ts`, `catalog.controller.ts`, `admin*.controller.ts`) have no Supertest route tests. | Guard decorators, `@RequirePermission` typos (`API-009` Cms permission quirk!), and Nest `ZodPipe` HTTP status/param parsing rely solely on static TypeScript compilation. |
| **Background Loops & Workers** | `notifications/{push.worker.ts,campaigns.service.ts,scheduler.service.ts}` | **0% Jest coverage** on FCM 500-token batching, HTTP/2 APNs JWT expiry, quiet-hours enforcement, and `PushJob` lock recovery. |
| **Telemetry & Behavioral BI** | `telemetry/telemetry.service.ts`, `enterprise-analytics.controller.ts`, `enterprise-exports.controller.ts`, `enterprise-operations.controller.ts`, `enterprise-payments.controller.ts` | Only `enterprise.spec.ts` tests select monitoring/security helpers; funnels, cohorts, GDPR erasure, refund workflows, and settlements lack automated regression tests. |
| **Admin SPA (`apps/admin/src/`)** | All **35** React page files (incl. `Questions`, `QuestionEditor`, `Taxonomy`, `Import`, `PetStudio`, `Finance`, `Proctoring`, `SecurityDashboard`) | **0 automated unit/DOM tests.** Component runtime bugs like `q.options.some(...)` crash in `Questions.tsx:1578` (`UX-004`) were caught only by browser harness testing. |
| **Student Screens (`apps/mobile/src/`)** | All **44** route files & **29** components (except `lib/api.ts` tested by `test-api-client.mjs` and manual scripts under `scripts/pet/`) | **0 automated Expo/React Native UI tests.** UI regressions (`UX-001`..`UX-007`), `ReviewItem` missing `solutionImageUrl`, `TournamentCard` `NaN`/`undefined` leaks, and Pet layout collisions (`A11Y-001`) are uncovered by CI tests. |
| **CI/CD Automation** | `.github/workflows/` | **`NOT_IMPLEMENTED`.** Neither `pnpm -r test` nor `pnpm -r typecheck` nor `builds` runs automatically on Git push/PR. |

---

## 4. Related Documents

- [BUILD-AND-TEST-RESULTS.md](./BUILD-AND-TEST-RESULTS.md)
- [RUNTIME-VERIFICATION.md](./RUNTIME-VERIFICATION.md)
- [HISTORICAL-REPORT-RECONCILIATION.md](./HISTORICAL-REPORT-RECONCILIATION.md)
- [CI-CD.md](../infrastructure/CI-CD.md)
