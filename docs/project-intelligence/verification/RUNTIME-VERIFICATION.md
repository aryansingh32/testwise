# Runtime & Live Environment Verification Report

- **Title:** Testwise Local Runtime, Build & Live Browser Verification Ledger
- **Investigation date:** 2026-12-11 / 2026-12-12
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`31` modified tracked files + untracked v5 Question Bank / Admin / Practice files; `apps/mobile/src/` clean vs `HEAD`)
- **Scope:** Local Docker services (PostgreSQL 17 & Redis 7), Prisma schema & migration validation, production builds (`@testwise/shared`, `@testwise/api`, `@testwise/admin`), headless Chromium (`Chrome 143.0.7499.169`) CDP live rendering of exported Student Web & Admin bundles under controlled fixtures, and explicit native / production verification boundaries.
- **Status:** `IMPLEMENTED_AND_RUNTIME_VERIFIED` (Local DB, Builds & Fixture Web) / `UNKNOWN` (Oracle VM Prod & Physical Native Devices)
- **Confidence:** `HIGH`

---

## 1. Environment & Verification Boundary Matrix

| Environment | Accessed? | Observed State & Verified Facts | Constraints / Limitations |
| :--- | :---: | :--- | :--- |
| **Local PostgreSQL (`127.0.0.1:5433/testwise`)** | **Yes (Read-Only)** | PostgreSQL 17 Alpine running locally; **30** applied migrations in `_prisma_migrations`; **129** PG tables (`128` Prisma models + `_prisma_migrations` — `143` FKs, `389` PG indexes, `5` triggers, `5` CHECKs); `Question`: **83,420** (`3,292` `APPROVED`/`publishEligible`, `1` `IN_REVIEW`, `80,127` `DRAFT`), `User`: **11,175**, `Attempt`: **7,815**, `Duel`: **1,023**, `Test`: **199**, `TestSeries`: **27**, `51` zero-row tables (`PracticeSession`: **0**). | Strictly read-only SQL/Prisma inspection; zero writes performed. |
| **Local Redis (`127.0.0.1:6379`)** | **Running** | Up in Docker Compose (`testwise-redis`) during audit runs; live API `ts-node` / production processes were stopped prior to final static & bundle verification. | Jest unit tests run without `REDIS_URL` and exercise in-memory fallback (`[Redis] REDIS_URL not set: using in-process fallback`). |
| **Production Workspace Builds (`shared`, `api`, `admin`)** | **Yes** | Executed cleanly after working-tree audit: `@testwise/shared` `tsc` (`0`), `@testwise/api` `nest build` (`0`), `@testwise/admin` `tsc -b && vite build` (`0`, `2,114` modules transformed in `48.36s`). | Admin build produces large lazy chunks (`LiveProctorVideo`: `613.82 kB`, `index`: `767.83 kB`). Native iOS/Android builds (`eas`, `gradle`) were not executed. |
| **Headless Chromium CDP Live UI (`apps/mobile/dist` & `apps/admin/dist`)** | **Yes (`[CONTROLLED FIXTURE]`)** | Chrome `143.0.7499.169` rendered **34** route/viewport/theme combinations (`320px`, `390px`, `768px`, `1280px`, `1440px`) on localhost HTTP servers with external `https://*`/`wss://*` blocked and API responses supplied by controlled fixtures. | **`[CONTROLLED FIXTURE]` only** — verifies DOM, layout, contrast, responsive overflow, and client JS errors; does **not** prove end-to-end live DB writes or real Razorpay/Firebase/LiveKit calls. |
| **Static & CDP `impeccable detect`** | **Yes (`apps/admin`)** | Static `apps/admin/src`: **77** findings (`50` `design-system-font-size`, `27` `design-system-color`). CDP live: `15` `undersized-ui-text` (`admin-dashboard-1440`), `10` (`admin-pet-studio-1440`). | Per `audit.native.md`, `impeccable detect` static scan was not applied to React Native source (`apps/mobile/src`). |
| **Physical Android / iOS Native Devices & Emulators** | **No** | `adb devices` reported **0** attached devices. | **Browser rendering does NOT certify native mobile behavior** (Play Integrity, Apple App Attest, `FLAG_SECURE`, native LiveKit tracks, push tokens, camera preview). |
| **Production Oracle VM (`161.118.171.193`)** | **No (Restricted)** | Untouched per read-only restrictions (`AGENTS.md` / Section 3). | Deployed schema version, `data/question-bank-v5/` presence, runtime `AppConfig`, and container versions on production remain **`UNKNOWN`**. |

---

## 2. Verified Runtime & Telemetry Highlights

### 2.1 Database & Migration Schema Runtime (`localhost:5433/testwise`)
- **Prisma CLI Validation (`prisma-validate.log`):** `pnpm --filter @testwise/api exec prisma validate` exited `0` (`The schema at prisma/schema.prisma is valid`).
- **Migration Coherence:** All `30` migration directories in `apps/api/prisma/migrations/` match the deployed local PostgreSQL tables, including `20261209010000_question_bank_overhaul`.
- **v5 Overhaul Actual Local Adoption Metrics:**
  - Raw source corpus: `83,277` (`83,272` `all_questions_clean_v4.csv` + `5` `questions_review_v4.csv`) -> deduplicated v5 JSONL: `80,914` (`80,126` `READY_DRAFT`, `788` `HELD`).
  - Local PostgreSQL `Question`: **83,420** rows = `80,126` newly committed v5 (`DRAFT`, `publishEligible: false`) + `3,294` legacy baseline (`3,292` `APPROVED`, `1` `IN_REVIEW`, `1` `DRAFT`).
  - Local PostgreSQL v5 enrichment/runtime tables: `Question.attemptCount > 0` is **0** rows (confirming `AttemptsService.submit` does not calibrate empirical stats), `PracticeSession`: **0** rows, `QuestionTranslation` AI rows: **0**.

### 2.2 Live Browser UI/UX & Accessibility Telemetry (`browser-ui-audit.json`)
Source: `docs/project-intelligence/evidence/runtime-traces/browser-ui-audit.json`, [SCREENSHOT-INDEX.md](../frontend/SCREENSHOT-INDEX.md), [UI-UX-AUDIT.md](../frontend/UI-UX-AUDIT.md), [ACCESSIBILITY-AUDIT.md](../frontend/ACCESSIBILITY-AUDIT.md).

- **Viewport Overflow (`0 / 34`):** Zero horizontal scroll overflow across `320px`, `390px`, `768px`, `1280px`, and `1440px` (`mobile-home-320`, `admin-dashboard-390`, etc.).
- **Runtime Uncaught Exceptions (`0 / 34`):** Zero uncaught Chrome `Runtime.exceptionThrown` errors once complete fixture shapes were supplied.
- **Unlabeled Visible Buttons (`0 / 34`):** All scanned visible interactive buttons carried accessible text, `aria-label`, or `title`.
- **Confirmed Runtime UI & Defect Observations:**
  1. **Store Navigation Mismatch (`UX-001`):** `mobile-home-390.png` & `mobile-store-390.png` visibly confirm the Store tab is labeled `"Practice"` (shopping-bag icon) and renders heading `"Practice tests"`.
  2. **Pet Mascot Collision (`UX-002` / `A11Y-001`):** `mobile-home-{320,390,1440}.png` shows the floating Pet mascot covering `"What would you like to do today?"`, and `mobile-wallet-390.png` shows it overlapping `"Tier C: 1%"` and the `"Referral Hub"` button.
  3. **Strict Defensive Rendering Bug (`UX-004`):** Under minimal partial fixture JSON missing `options`, `admin-questions-1440` crashed into React `ErrorBoundary` at `Questions.tsx:1578` (`q.options.some(...)`).
  4. **Missing Nullable Fallbacks (`UX-003`):** Missing optional tournament fields in `mobile-arena-390.png` rendered `tournament.formats.undefined` and `NaN Coins`.
  5. **Sub-24px Admin Editor Controls (`A11Y-002`):** `admin-question-new-1440` recorded **14** touch/click controls under `44px` and **9** under the WCAG 2.5.8 `24×24px` minimum.
  6. **Broken Relative Media Under Stopped API (`mobile-exam-img-390`):** Compiled `mobile/dist` rewrote `/uploads/...` via `EXPO_PUBLIC_API_URL` (`http://localhost:4000`), leaving 1 blank `naturalWidth === 0` image when `:4000` was off.

### 2.3 Bundle State Warning (`apps/mobile/dist` vs `apps/admin/dist`)
- `apps/admin/dist` was freshly compiled on `2026-12-11` (`builds.log`) reflecting all uncommitted Question Bank Manager pages.
- `apps/mobile/dist` (`2026-12-08`) matches `HEAD` (`53842ab7`), which also equals the unmodified working tree (`git status` confirms `0` modifications under `apps/mobile/`).

---

## 3. Related Documents

- [BUILD-AND-TEST-RESULTS.md](./BUILD-AND-TEST-RESULTS.md)
- [TEST-COVERAGE.md](./TEST-COVERAGE.md)
- [SCREENSHOT-INDEX.md](../frontend/SCREENSHOT-INDEX.md)
- [UI-UX-AUDIT.md](../frontend/UI-UX-AUDIT.md)
- [ACCESSIBILITY-AUDIT.md](../frontend/ACCESSIBILITY-AUDIT.md)
- [DEPLOYMENT-VERIFICATION.md](../infrastructure/DEPLOYMENT-VERIFICATION.md)
