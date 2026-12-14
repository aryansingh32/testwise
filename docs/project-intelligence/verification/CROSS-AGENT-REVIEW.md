# Cross-Agent Verification & Consistency Review Report

- **Title:** Independent Verification, Link Audit, Source Spot-Checks & Cross-Domain Reconciliation
- **Investigation Date:** 2026-12-12
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty (`31` modified tracked files `+18,849/-1,165` lines + untracked Question Bank v5 / Practice / Admin / Audit files; zero modifications outside `docs/project-intelligence/` during verification)
- **Reviewers:** Independent Reviewer 1 (`d31081e0` — Links, Tracking Parity & Code Spot-Checks) & Independent Reviewer 2 (`25158f51` — Coverage Completeness, Uncovered Code & Cross-Domain Contradictions)
- **Status:** `IMPLEMENTED_AND_RUNTIME_VERIFIED` (All identified cross-doc discrepancies fixed & re-verified)
- **Confidence:** `HIGH`

---

## 1. Independent Verification Scope & Methodology

Two read-only independent verification subagents audited the complete `docs/project-intelligence/` knowledge base against live repository files (`apps/api`, `apps/admin`, `apps/mobile`, `packages/shared`, `deploy/oracle`), local PostgreSQL (`127.0.0.1:5433`), and generated JSON tracking inventories (`tracking/*.json`).

---

## 2. Discrepancies Caught & Resolved During Review

| # | Category | Discrepancy Found by Reviewers | Ground-Truth Source Proof | Resolution Applied |
|---:|---|---|---|---|
| **1** | **Broken Relative Links (`2`)** | `REALTIME-SCALABILITY.md:84` and `COMPETITION-INTEGRITY.md:148` linked `../realtime/PROCTORING-AND-LIVEKIT.md` (non-existent dir) | Proctoring & LiveKit docs live in `competitions/PROCTORING-AND-ANTI-CHEAT.md` and `backend/modules/MODULES-DUELS-TOURNAMENTS-PROCTORING.md` | Updated links to `../competitions/PROCTORING-AND-ANTI-CHEAT.md` & `../backend/modules/MODULES-DUELS-TOURNAMENTS-PROCTORING.md` |
| **2** | **Pending Verification Links (`3`)** | `CONFIRMED-FINDINGS.md:93` and `SOURCE-EVIDENCE-LEDGER.md:50-51` referenced `CROSS-AGENT-REVIEW.md` and `COMPLETENESS-REPORT.md` before creation | Final consolidation deliverables | Created both documents & re-verified `0` broken links across all markdown files |
| **3** | **`PracticeController` Handler Count (`12` vs `14`)** | `FRONTEND-ARCHITECTURE.md:94`, `COMPLETE-ROUTE-INVENTORY.md:85`, `API-INTEGRATION.md:89`, `FRONTEND-OVERVIEW.md:36`, `ROUTE_INVENTORY.json`, and `FINDINGS.json` said `12` endpoints | `apps/api/src/practice/practice.controller.ts:77-203` defines **14** HTTP handlers | Updated all 4 Markdown docs + rebuilt `ROUTE_INVENTORY.json` & `FINDINGS.json` -> `14` |
| **4** | **Admin Sidebar Link Count (`29` vs `33`)** | `00-START-HERE.md`, `02-CURRENT-PROJECT-STATUS.md`, `ADMIN-CONTROL-INVENTORY.md`, `COMPLETE-ADMIN-ROUTES.md`, `ADMIN-OVERVIEW.md`, `ADMIN-CONTEXT-FOR-AI.md` stated `29` sidebar links | `apps/admin/src/components/Layout.tsx:55-129` (`NAV`) declares **33** links across `9` groups (`1+4+4+2+8+3+6+3+2`) | Updated all 6 Markdown docs + rebuilt `ADMIN_CONTROL_INVENTORY.json` |
| **5** | **PG Table Count (`130` vs `129`) & `Question` Status Sum** | `RUNTIME-VERIFICATION.md:18` & `DEPLOYMENT-VERIFICATION.md:18` cited `130` tables and omitted `1 IN_REVIEW` question row (`3,292 + 80,127 = 83,419`) | Direct PG `information_schema.tables` query returned **`129`** tables (`128` Prisma models + `_prisma_migrations`); local `Question` = `3,292 APPROVED + 1 IN_REVIEW + 80,127 DRAFT = 83,420` | Aligned both docs cleanly to `129` PG tables and added `1 IN_REVIEW` |
| **6** | **Stale Security Rebuttal & Docker Asset Note** | `SECURITY-ARCHITECTURE.md:134` carried a stale rebuttal against older `COMPLETE-API-REFERENCE.md` text; `DEPLOYMENT-VERIFICATION.md:16` omitted `PetStudio` Dockerfile asset exclusion | `PetStudio.tsx:64-71` imports `apps/mobile/assets/pet/*` omitted by `deploy/oracle/Dockerfile` | Cleaned `SECURITY-ARCHITECTURE.md:134` & documented `PetStudio` Dockerfile exclusion in `DEPLOYMENT-VERIFICATION.md:16` |
| **7** | **`useWebSocket.ts` Path/Protocol & Low-Level Helper Coverage** | `API-CALLER-MATRIX.md:33` cited `apps/admin/src/lib/useWebSocket.ts` (`Socket.IO`); `mobile/src/lib/animated.ts` & `pet/rng.ts` lacked `.md` citations | Exact file is `apps/admin/src/hooks/useWebSocket.ts` (native `WebSocket`/`EventSource`); `animated.ts` (19L) & `rng.ts` (33L) active in mobile | Fixed path/protocol in `API-CALLER-MATRIX.md:33`; added helper notes in `COMPONENT-INVENTORY.md` & `FRONTEND-OVERVIEW.md` |
| **8** | **Tracking JSON Normalization & `COVERAGE_SUMMARY.json` Drift** | `COVERAGE_SUMMARY.json` preceded final doc writes (`256` vs final `.md` count), omitted `admin_lib_hook_modules: 7`, and `VERIFICATION_RESULTS.json` had backticks in `command` strings | Exact filesystem counts & parser cleanup | Fixed `build_tracking_inventories.py` & regenerated all tracking JSONs after writing final docs |

---

## 3. High-Impact Code Spot-Checks (`12 / 12` Confirmed 1:1)

Independent Reviewer 1 directly inspected and confirmed 12 critical architectural claims against live source code:
1. **Throttling (`app.module.ts:91,190-198,214`):** Global `ThrottlerGuard` (`300 req / 60_000 ms`), `ResilientThrottlerStorage` Redis wrapper, `@SkipThrottle()` on `GET /health`.
2. **Passwords & Lockouts (`auth.service.ts:16,29-32,82,123-134`, `admin.controller.ts:31,78,91-105`):** `bcrypt` cost `12`, timing-equalizer dummy hashes, `10` fails/15m student (`429`), `5` fails/15m admin (`429`).
3. **RBAC (`permissions.ts:3-41`):** **36** `Permission` keys across **9** `AdminRole`s (`ANALYTICS_WRITE` unused).
4. **AppConfig (`config.ts:10-687`):** **25** `CONFIG_REGISTRY` keys (`19` public, `6` private).
5. **Notifications (`notifications.ts:46-113`):** **50** events across **8** `NotificationCategory` buckets.
6. **Publication Gate Bypass (`tests.service.ts:20,110-122`, `duels.service.ts:57-91`):** `TestsService.setStatus` ignores `publishEligible`; `DuelsService.pickQuestions` falls back to non-`publishEligible` rows.
7. **Practice Missing UI (`practice.controller.ts:77-199`, `pet.service.ts:2731-2831`):** **14** backend Practice routes vs **0** `/practice` screens in `apps/mobile/src/app/`.
8. **Paid Bot Steering (`duels.gateway.ts:445,496-523,605-635`):** `knowsAnswers: true` hardcoded for `PAID` bot rooms, `targetOutcome` (`HUMAN_WIN`/`BOT_WIN`/`NATURAL`) inspects `qq.correct`, plus false comment at `:445`.
9. **Proctoring `LIVE` Behavior (`useProctoring.ts:85,155-161,227,296`, `exam/[attemptId].tsx:634`):** `LIVE` skips AI/wall snapshots/speech/CameraView unconditionally and lifts `FLAG_SECURE` during screen share.
10. **Admin Routing & Queue Bugs (`Layout.tsx:159,168`, `Questions.tsx:1132`, `QuestionQueues.tsx:86-89`):** `/users` regex shadows `/users/intelligence` for `INCIDENT_COMMANDER`; `?tab=errors` defaults to `'verification'`.
11. **Payments Lock & Paytm Stub (`payments.service.ts:156-199`, `providers.ts:94-180,303-320`):** `createOrder` holds `pg_advisory_xact_lock` across two 10s Razorpay `fetch` timeouts; `PaytmProvider` throws unimplemented.
12. **Pet `403`, Redaction & Timer (`pet.controller.ts:130-148`, `app-config.service.ts:14-33`, `pet.service.ts:441-460`):** Student ML/psychology routes throw `403`, `SERVER_ONLY['pet.published']` strips `9` keys, and hourly retrain runs across all replicas without Redis lock.

---

## 4. Related Documents

- [COMPLETENESS-REPORT.md](./COMPLETENESS-REPORT.md)
- [CONFIRMED-FINDINGS.md](./CONFIRMED-FINDINGS.md)
- [RUNTIME-VERIFICATION.md](./RUNTIME-VERIFICATION.md)
- [UNVERIFIED-AREAS.md](./UNVERIFIED-AREAS.md)
