# 02 — Current Project Status Summary

- **Title:** Honest Architectural & Operational Reality of Testwise (December 2026)
- **Investigation date:** 2026-12-11 / 2026-12-12
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`31` modified tracked files `+18,849/-1,165` lines + untracked Question Bank v5, Practice, Enrichment, and Audit files; `apps/mobile/` is unmodified vs `HEAD`)
- **Status:** `PARTIALLY_IMPLEMENTED` (Core commerce/exams/tournaments/duels/admin operational; v5 Practice Engine `BACKEND_ONLY`; Payment refunds/tax/Paytm/Pet monetization execution partial; Production VM `UNKNOWN`)
- **Confidence:** `HIGH`

---

## 1. Executive Reality Assessment

Testwise has grown in three distinct waves that currently **coexist unevenly** inside the repository:

1. **Production Baseline Core (`main @ 53842ab7` — Shipped Across API, Admin & Mobile Web/Native):**
   - Full JWT + Firebase authentication with rotating refresh tokens, 9-role / 36-permission RBAC, Home CMS feeds, Test Series marketplace/checkout, Razorpay INR Coin Top-Ups, Dual-Bucket Wallet ledger + UPI/Voucher/Merch redemptions, 3-Tier Referrals, Timed Mock Exams & Tournaments ("Test Wars"), Free & Paid Real-Time 1v1 Socket.IO Duels ("Quiz Battle"), Multi-Tier Exam Proctoring (Play Integrity / Apple App Attest / native `DeviceIntegrity` / LiveKit SFU / statistical collusion sweep), and an Enterprise Operations control plane (Monitoring, BI, WAF/Security, Incidents, Exports/GDPR).
2. **Uncommitted Working-Tree Overhaul (Question Bank v5 + Practice Backend + Admin Question Bank Manager):**
   - Adds **17** Prisma models and **80,126** locally committed normalized `DRAFT` questions (`83,420` total DB questions alongside `3,294` baseline rows), rich `ContentBlock[]` / `SolutionDetails` / 7-kind `AnswerSpec` schemas, an Admin Question Bank Manager (`Questions`, `QuestionEditor`, `Taxonomy`, `Import`, `QuestionQueues`, `QuestionEnrichment`, `QuestionAnalytics` with KaTeX rendering), AI Coarena enrichment jobs, and a complete 14-endpoint `PracticeModule` (`/v1/practice/*` — 9 modes, SM-2 mastery, 7 intelligence engines).
   - **Critical Integration Split:** Because **zero** files in `apps/mobile/` were updated, the entire `PracticeModule` and `StudentAiController` sit `BACKEND_ONLY` (unwired to any mobile screen), Student Exam/Review/Duel UIs still use legacy Unicode regex rendering without rich `ContentBlock` / passage / `solutionImageUrl` support, the mobile Store tab is mislabeled **"Practice"**, and Pet server recommendations emit `/practice?...` links that crash into `+not-found.tsx`!
3. **Enterprise Governance, Pet Intelligence & Statutory Gaps:**
   - **Monetization Friction & Compliance:** Direct INR payments work *only* for Coin Top-Ups (Series and Tournaments are coin-only), `PaytmProvider` is an unimplemented throwing stub, GST/TDS statutory accounting does not exist, and Paid Duel bots actively read `qq.correct` to steer `HUMAN_WIN`/`BOT_WIN`/`AUTO_TARGET` outcomes without player disclosure.
   - **Pet Intelligence Boundary:** While the Pet UI (`Twi`), animations, anchor tours, quick FAQ support, delivery caps, and PostgreSQL attribution reconciliation (`PetAttribution`) work reliably, client `revenueOptimizer` & `ABExperiment.variants[].config` receive redacted `[]` / unused configs from `pet.published`, psychology endpoints `/v1/pet/{collective-model,psychology}` throw `403 Forbidden`, and client Quick Ask does not use an LLM.
   - **Manual-Only Enterprise Automation:** Background crons exist for tournament transitions, overdue exam auto-submit, proctor auto-close/analysis, push delivery, notification schedules, expired checkout cleanup, and paid duel matchmaking; however, **zero crons exist** for `AlertRule` alerts, `ScheduledExport`, `DataRetentionPolicy`, `Runbook.autoExecute`, `verifyCoinIntegrity`, `runFraudScan`, or `UserPsychologyProfile` refresh.

---

## 2. Quantified Health Snapshot (Verified Counts)

| Metric | Verified Measurement | Reality Note |
|---|---:|---|
| Monorepo Packages | **4** | `@testwise/shared`, `@testwise/api`, `@testwise/admin`, `@testwise/mobile` |
| Database Schema | **128 models / 67 enums** | `129` PG tables locally (`83,420` `Question`, `3,292` `publishEligible`, `0` `PracticeSession`, `51` 0-row tables) |
| Backend HTTP Surface | **45 controllers / 461 handlers** | `419` UI-consumed (`93` mobile + `326` admin), `34` `BACKEND_ONLY`, `3` `403`-disabled, `1` wrapper-only, `4` infra/webhook |
| Realtime Surface | **2 Socket.IO namespaces + LiveKit** | `/duels` (pinned to single `worker` container) & `/proctor`; admin `useWebSocket.ts` `/ws` is dead code |
| Student UI (`apps/mobile`) | **44 app files / 29 components** | Responsive across `320px–1440px` web (`0` horizontal overflow in `34` Chrome checks); `/practice` route missing |
| Admin SPA (`apps/admin`) | **35 page files / 47 `<Route>`s** | `33` sidebar links across `9` groups; `PaidDuels.tsx` embedded inside `Duels.tsx` |
| Automated Tests (Local) | **53 Jest specs (407 pass) + 20 Mobile API + 7 Python + 1/2 Route Gate** | Zero Supertest live-DB tests, zero Admin Jest/Vitest tests; `routes.test.mjs` & `intelligence-check.mjs` each fail on stale fixtures/route assumptions |
| Verified Finding IDs | **156** | Spanning `ARCH`(6), `DB`(12), `API`(10), `QB`(13), `FE`(6), `ADM`(32), `LRN`(9), `CMP`(13), `FIN`(11), `PET`(12), `SEC`(10), `PERF`(8), `UX`(8), `A11Y`(6) |
| Production Deployment State | **`UNKNOWN`** | Oracle VM (`161.118.171.193`) untouched per strict read-only audit rules; `vm.sh sync` excludes `data/question-bank-v5/` & `uploads/`, `Dockerfile` omits `apps/mobile/assets/pet/` |

---

## 3. Related Documents

- [00-START-HERE.md](./00-START-HERE.md)
- [03-COMPLETE-FEATURE-INVENTORY.md](./03-COMPLETE-FEATURE-INVENTORY.md)
- [09-IMPLEMENTATION-STATUS-MATRIX.md](./09-IMPLEMENTATION-STATUS-MATRIX.md)
- [CONFIRMED-FINDINGS.md](./verification/CONFIRMED-FINDINGS.md)
- [UNVERIFIED-AREAS.md](./verification/UNVERIFIED-AREAS.md)
