# Build, Typecheck, Lint & Automated Test Execution Ledger

- **Title:** Verifiable Build, Static Check, and Automated Test Results
- **Investigation date:** 2026-12-11 / 2026-12-12
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`31` modified tracked files + untracked v5 Question Bank / Admin / Practice files; zero modifications made during investigation)
- **Scope:** Every build, typecheck, schema validation, lint, JavaScript/TypeScript test suite, Python unit test suite, and script check executed directly against the current repository working tree.
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (Builds, Typechecks, Prisma, API Jest, Mobile Lint & API Client, Python suites) / `BROKEN` (1 of 2 assertions in `scripts/readiness/routes.test.mjs`)
- **Confidence:** `HIGH`

---

## 1. Execution Summary Matrix

All commands below were executed against the unmodified current working tree (`53842ab7` + dirty tree) and persisted in `docs/project-intelligence/evidence/test-logs/`:

| Check Category | Exact Command | Env / Constraints | Exit Code | Result Summary | Raw Log File |
|---|---|---|---:|---|---|
| **Monorepo Typecheck** | `pnpm -r typecheck` | Local Node; covers `shared`, `api`, `mobile`, `admin` | **`0`** | All 4 workspace packages typechecked with `0` errors | [typecheck.log](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/evidence/test-logs/typecheck.log) |
| **Mobile ESLint** | `pnpm --filter @testwise/mobile lint` (`expo lint`) | Local Node; loads `.env` `EXPO_PUBLIC_API_URL` | **`0`** | Passed with `0` errors or warnings (`30s`) | [mobile-lint.log](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/evidence/test-logs/mobile-lint.log) |
| **Prisma Schema Validation** | `pnpm --filter @testwise/api exec prisma validate` | Local `.env`; validates `schema.prisma` | **`0`** | Schema valid (`6.10.1`; upgrade prompt only) | [prisma-validate.log](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/evidence/test-logs/prisma-validate.log) |
| **Shared Production Build** | `pnpm --filter @testwise/shared build` (`tsc -p tsconfig.json`) | Local Node | **`0`** | Clean emit | [builds.log](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/evidence/test-logs/builds.log) |
| **API Production Build** | `pnpm --filter @testwise/api build` (`nest build`) | Local Node | **`0`** | Clean NestJS dist compile | [builds.log](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/evidence/test-logs/builds.log) |
| **Admin SPA Production Build** | `pnpm --filter @testwise/admin build` (`tsc -b && vite build`) | Vite `7.3.8`; `2,114` modules | **`0`** | Built in `48.36s` (2 chunks `>500 kB`: `LiveProctorVideo` `613.82 kB`, `index` `767.83 kB`) | [builds.log](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/evidence/test-logs/builds.log) |
| **API Jest Suite** | `pnpm --filter @testwise/api test` (`jest --passWithNoTests`) | `REDIS_URL` unset (in-process fallback); Prisma mocked on 34 specs | **`0`** | **53/53 suites**, **407/407 tests passed**, `0` skipped (`348.014s`) | [api-jest-real.log](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/evidence/test-logs/api-jest-real.log) |
| **Mobile API Client Suite** | `pnpm --filter @testwise/mobile test:api` (`node --test scripts/test-api-client.mjs`) | Ephemeral localhost HTTP stub | **`0`** | **3/3 suites**, **20/20 tests passed**, `0` skipped (`7.28s`) | [mobile-test-api.log](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/evidence/test-logs/mobile-test-api.log) |
| **Readiness Route Gate Check** | `node --test scripts/readiness/routes.test.mjs` | Static source AST/file check | **`1`** | **1 pass**, **1 fail** (`join` missing from `STUDENT_ROUTES` in `apps/mobile/src/lib/routes.ts`) | [readiness-routes.log](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/evidence/test-logs/readiness-routes.log) |
| **Pet Asset Build Tests** | `PYTHONPATH=scripts/pet python3 -m unittest scripts/pet/test_build.py` | Local Python 3 | **`0`** | **2/2 tests passed** (`19.759s`) | [py-pet-test.log](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/evidence/test-logs/py-pet-test.log) |
| **Question Data v5 Tests** | `PYTHONPATH=scripts/question-data python3 -m unittest discover -s scripts/question-data -p "test_*.py" -v` | Local Python 3 | **`0`** | **5/5 tests passed** (`1.998s`) | [py-qdata-test.log](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/evidence/test-logs/py-qdata-test.log) |

---

## 2. Detailed Notes on Test Outcomes & Limitations

### 2.1 Failing Test: `scripts/readiness/routes.test.mjs` (Exit Code `1`)
- **Test 1 (`not ok`):** `every student deep link is covered by the root session gate` failed with `AssertionError` (`ERR_ASSERTION`, line `8` / `12`).
  - *Expected:* Expected protected list included `'join'` (`apps/mobile/src/app/join.tsx`).
  - *Actual:* `STUDENT_ROUTES` in `apps/mobile/src/lib/routes.ts` omits `'join'` because `join.tsx` is a public invite landing screen accessible before auth, whereas `routes.test.mjs` naively enumerates all files in `apps/mobile/src/app/` outside its hardcoded exclusions.
- **Test 2 (`ok`):** `screen alerts use the web-compatible confirmation adapter` passed (`19.30ms`).
- **Scope Rule Compliance:** Not patched during documentation/investigation phase per strict read-only rules; recorded cleanly as verified failure.

### 2.2 API Jest Test Characteristics (`api-jest-real.log`)
- **Slowest Individual Suites (CPU/timer heavy or bcrypt/timeout/import parsing):**
  - `src/proctoring/reinstate.spec.ts` (`239.403 s`)
  - `src/pet/pet.spec.ts` (`238.387 s`)
  - `src/cms/event-ads.spec.ts` (`238.317 s`)
  - `src/questions/import-jobs.spec.ts` (`95.078 s`)
  - `src/questions/import.service.spec.ts` (`83.269 s`)
  - `src/auth/login-hardening.spec.ts` (`11.193 s`)
  - `src/attempts/answer-consistency.spec.ts` (`8.209 s`)
- **Expected Warning Logs During Negative Test Paths (Not Failures):**
  - `[Redis] REDIS_URL not set: using in-process fallback (single instance only)`
  - `[SecurityEnforcer] WAF match [Block SQLi] ...` & `[Test Log Only]` (`security-enterprise.spec.ts`)
  - `[AiEnrichmentService] AI enrichment skipped/failed: AI features are not configured` (`ai-enrichment.spec.ts`)
  - `[Attestation] attestation unavailable: APP_ATTEST_NOT_CONFIGURED` (`attestation.spec.ts`)
  - `[PaymentsService] Webhook evt failed / Rejected mock webhook with invalid signature` (`webhook.spec.ts`)
  - `[AiService] AI completion request failed / status 500` (`ai.service.spec.ts`)
  - `[Exceptions] POST /v1/wallet/topup -> 500 [request-safe] sensitive internal error` (`all-exceptions.filter.spec.ts`)

### 2.3 Checks Not Executed in This Phase
- **Native Android / iOS Builds (`expo run:android`, `eas build`, `gradle`):** Not executed (and `0` physical/emulator `adb devices` attached).
- **Live Third-Party / Production E2E Calls:** Razorpay live gateway, Firebase Auth real token issuance, Coarena live LLM calls, and Oracle VM Docker builds/deploys were intentionally not executed.
- **Database Migration Replay / Seed Execution:** Not run against live DB to preserve exact DB baseline and strict read-only guarantees.

---

## 3. Related Documents

- [TEST-COVERAGE.md](./TEST-COVERAGE.md)
- [RUNTIME-VERIFICATION.md](./RUNTIME-VERIFICATION.md)
- [HISTORICAL-REPORT-RECONCILIATION.md](./HISTORICAL-REPORT-RECONCILIATION.md)
- [FRONTEND-PERFORMANCE.md](../performance/FRONTEND-PERFORMANCE.md)
