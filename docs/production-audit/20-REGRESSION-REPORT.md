# 20 — Regression & Post-Fix Verification Report

**Verification Date:** 2026-12-20  
**Environment:** Isolated local stack (`API :4100`, `Admin Vite :5180`, `Student Web dist-audit :8180`, Docker PG17 `testwise_audit`, Redis 7 `db/1`). Production VM untouched.

---

## 1. Automated Verification Executed After Edits

| Check | Result | Output Summary |
|---|---|---|
| `pnpm build:shared` | **PASS** | `tsc -p tsconfig.json` clean |
| `pnpm --filter @testwise/api build` | **PASS** | `nest build` clean (`0` errors) |
| `pnpm --filter @testwise/admin build` | **PASS** | `tsc -b && vite build` clean (`45.16s`) |
| `pnpm -r typecheck` | **PASS** | `shared`, `admin`, `api`, `mobile` (`0` errors) |
| `pnpm --filter @testwise/api test` | **PASS** | `67/67` suites, `507/507` tests (`65` suites in batch + `ping.spec.ts` `2/2` solo + `performance-optimizations.spec.ts` `15/15`; re-verified `store-marketplace.spec.ts` + `prisma-url.spec.ts` `10/10` after optimization edits) |
| `pnpm --filter @testwise/mobile test:api` | **PASS** | `20/20` tests across 3 suites |
| `cd apps/mobile && npx eslint src --quiet` | **PASS** | `0` errors (down from `14`) |
| `node --test scripts/readiness/routes.test.mjs` | **PASS** | `2/2` |
| `python3 -m unittest discover -s scripts/question-data -p "test_*.py"` | **PASS** | `5/5` (`6.683s`) |
| `pnpm audit --prod --audit-level=high` | **PASS** | `No known vulnerabilities found` (down from `1 HIGH`) |
| `rg -in "\bbots?\b|बॉट" apps/mobile/src/` | **PASS** | `0` matches |
| Live backend E2E/security/concurrency ([verify-live-backend.mjs](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/test-results/live-backend-verification.json)) | **PASS** | `13/13` checks (`0` failures) |
| Backup & restore drill (`testwise_audit` → `testwise_restore_check`) | **PASS** | `1.2s` dump, `89.7s` restore, exact counts across `152` tables |

---

## 2. Live Browser Regression Matrix (Real Google Chrome 143, Zero Mocks)

| App | Before Remediation | After Remediation |
|---|---|---|
| **Admin Console** (`54` checks, `1440px` light/dark + `320px`) | `4` crashes (`/compete`, `/users`, `/settings`, `/compete@320`), `7` routes with unlabeled inputs, `1` network error (`404 /favicon.ico`) | **`54/54 OK`** — `0` crashes, `0` console errors, `0` network errors, `0` overflow, `0` broken images, `0` unlabeled inputs |
| **Student Web** (`57` checks, `390px` ×37 + `320/768/1024/1440/1920`) | `4` `NOT_READY`, `1` `503 /v1/me`, `1` unlabeled input (`/mistakes`) | **`57/57 OK`** — `0` crashes, `0` notReady, `0` console errors, `0` network errors, `0` overflow, `0` broken images, `0` unlabeled inputs, `0` bot mentions |

---

## 3. Regressions Caught & Fixed During Verification

1. **Removed `@testwise/shared` from Vite `optimizeDeps.include`** → broke `/` because `@testwise/shared` ships CJS (`dist/index.js`). **Fixed:** restored `include: ['@testwise/shared'], force: true` + cleared `.vite` cache; verified `54/54 OK`.
2. **Checked `httpSessionCache` before `hasTelemetryConsent()` in `telemetry.service.ts`** → `performance-optimizations.spec.ts` caught consent-invalidation lag. **Fixed:** moved cached `hasTelemetryConsent()` check ahead of `sessionId` dedupe; verified `15/15 PASS`.
3. **Used wrong Prisma field/column names (`participants` on `DuelRoom`, `groupId` on `LedgerEntry`, `coinsSpent`/`shippingName` on `Redemption`)** → caught by `nest build` and SQL checks. **Fixed:** corrected to `seats`, `txnId`, `coins`/`shippingAddress`/`upiVpa`; all builds/tests pass.
4. **Stray `</Field>` in `Store.tsx` & missing `semanticColor` import in `profile.tsx`** → caught by `tsc`; fixed and verified green.
