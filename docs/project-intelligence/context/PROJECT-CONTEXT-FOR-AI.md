# Testwise — Master AI Coding Context (Level 1 Orientation)

- **Snapshot:** Branch `main` @ `53842ab7435bac8efbe2941d131f30c79590c14a` · **Dirty working tree** (`31` modified tracked files `+18,849/-1,165` + untracked Question Bank v5 / Practice Engine / Admin / docs files; `apps/mobile` untouched vs `HEAD`).
- **Last Verified:** `2026-12-12` (`pnpm -r typecheck` `0`, `expo lint` `0`, `prisma validate` `0`, `shared/api/admin` prod builds `0`, `53` Jest specs `407/407` mocked/unit tests `0`, Mobile API client `20/20`, Python Pet `2/2` & QB v5 `5/5`).

> **How to Use Layered Context (Save Tokens!):**
> Read **this file** first for system orientation -> load ONLY your target domain summary (`FRONTEND-`, `BACKEND-`, `BUSINESS-`, `QUESTION-BANK-`, `ADMIN-`, `PET-CONTEXT-FOR-AI.md`) -> jump straight to source files via [FEATURE-TO-FILE-MAP.md](./FEATURE-TO-FILE-MAP.md) -> check [CHANGE-IMPACT-GUIDE.md](./CHANGE-IMPACT-GUIDE.md) before editing.

---

## 1. What Testwise Actually Is Right Now

Testwise is a bilingual (**EN / HI**) Indian competitive exam & school assessment platform built as a **4-package pnpm monorepo**:
- **`packages/shared` (`@testwise/shared`)**: 19 source files compiled to `dist/` (`zod ^4.6.6` schemas, 36 RBAC permissions × 9 roles, 25 `CONFIG_REGISTRY` keys, 50 notification templates, rich `ContentBlock` / `AnswerSpec` / canonical hash utilities, Pet registries). Always run `pnpm build:shared` after editing!
- **`apps/api` (`@testwise/api`)**: NestJS 11 + Express + Prisma `6.10.1` + PostgreSQL 17 (**128 models**, **67 enums**, **30 migrations**) + Redis 7 + Socket.IO (`/duels`, `/proctor`) + LiveKit WebRTC SFU. Exposes **45 HTTP controllers (`461` route handlers)** across `13` NestJS modules.
- **`apps/admin` (`@testwise/admin`)**: Vite 7 + React 19 + Router 7 + TanStack Query 5 + Tailwind v4 SPA (**35 page files**, **47 routes**, `326` UI-consumed admin endpoints) covering Question Bank v5 authoring, AI enrichment, staged imports, tournaments, duels, proctoring, finance, wallet, Pet Studio, monitoring, BI, WAF/security, and GDPR exports.
- **`apps/mobile` (`@testwise/mobile`)**: Expo SDK 57 / React Native / Expo Router (**44 route/layout files**, **29 component files**, **21 Pet files**) targeting Android, iOS, and Web (`apps/mobile/dist`) with a native `DeviceIntegrity` module (`DeviceIntegrityModule.kt` / `.swift`).

---

## 2. Critical Architectural Truths & Top Blockers (Do Not Assume Otherwise!)

1. **Question Bank v5 + Practice Engine Split (`ARCH-001`, `QB-001`, `FE-001`, `LRN-001`):**
   - Local PostgreSQL contains **83,420** `Question` rows (`80,126` newly committed v5 `DRAFT` + `3,294` baseline rows, of which `3,292` are `APPROVED`/`publishEligible`).
   - Backend `PracticeModule` (`/v1/practice/*`: 14 endpoints, 9 modes, SM-2 mastery) and `StudentAiController` (`/v1/student/ai/*`: 3 endpoints) are **`BACKEND_ONLY`** (`0` mobile callers, `0` DB `PracticeSession` rows).
   - `PetService.getContext()` emits `/practice?mode=...` & `/practice?sessionId=...` links that navigate to missing routes (`+not-found.tsx`, `PET-001`).
   - Meanwhile, the mobile **Store** bottom tab is mislabeled **"Practice"** with H1 **"Practice tests"** (`UX-001`).
   - Mobile `exam/[attemptId].tsx`, `ReviewItem.tsx`, and `duels/play.tsx` still use regex `formatMath()` and ignore v5 `contentBlocks`, `solutionBlocks`, `solutionDetails`, `passage`, option images, and `solutionImageUrl` (`QB-004`, `FE-002`).
2. **Mock/Tournament `publishEligible` Bypass & Calibration Gap (`QB-003`, `QB-007`, `LRN-005`):**
   - `TestsService.setStatus('PUBLISHED')` & `TestEditor` check only `status === 'APPROVED'` (ignoring `publishEligible`); `DuelsService.pickQuestions` falls back to non-`publishEligible` rows.
   - `AttemptsService.submit` never updates `Question.attemptCount`/`empiricalAccuracy`/`avgTimeSec` (`0` calibrated DB questions despite `7,815` completed `Attempt`s) or `UserTopicMastery`/`streakDays`.
3. **Coin-Only Product Checkout & Monetization Gaps (`FIN-001..011`, `SEC-010`):**
   - **Only `COIN_TOPUP`** calls Razorpay/Mock for INR (`PaymentsService.createOrder`); Paid Series and Paid Tournaments strictly spend Wallet coins (`createCoinOrder`), forcing 2-step checkout (`FIN-001`).
   - Paid duel bots (`duels.bots`) inspect `qq.correct` upfront and steer `HUMAN_WIN` / `BOT_WIN` / `AUTO_TARGET` outcomes without player disclosure (`SEC-001`, `CMP-001`, `CMP-002`).
   - `PaytmProvider` is a throwing stub (`FIN-006`), zero GST/TDS tax handling exists, referral commissions fire **only** on `UPI_CASH` payouts >=₹10 (`FIN-005`), BI revenue metrics (`MonitoringService.getBusinessMetrics`) double-count top-ups + coin spend (`FIN-002`), and `createOrder` holds a PG advisory lock across external Razorpay HTTP calls (`SEC-010`/`PERF-002`).
4. **Pet Intelligence Reality (`PET-001..012`):**
   - Pet speech/Quick Ask uses local deterministic FAQ/regex rules (**no LLM**).
   - Student endpoints `GET /v1/pet/collective-model` & `GET/PUT /v1/pet/psychology` throw `403` (`PET-002`); `AppConfigService.getPublic()` strips 9 intelligence keys, leaving client `revenueOptimizer` & `ABExperiment.variants[].config` inert (`PET-004`).
   - Floating Pet sprite overlaps `/home` subtitle and `/wallet` CTA buttons (`UX-002` / `A11Y-001`).
5. **Single-Worker Realtime Lock-In & Enterprise Manual-Only Ops (`API-001..005`, `CMP-010`, `PERF-001`):**
   - `DuelsGateway` state lives in RAM on 1 `worker` process (`DUELS_ENGINE_ENABLED=true`). HTTP admin actions (`PaidDuelsService.cancelRoom`, `SecurityEnforcerMiddleware.invalidateCache`) lack Redis pub/sub sync to `worker` / peer API replicas.
   - `AlertRule`, `ScheduledExport`, `DataRetentionPolicy`, `verifyCoinIntegrity`, and `runFraudScan` have **0 automated cron jobs**; GDPR deletion leaves secondary PII across `Order`/`RequestLog`/`ProctorSnapshot` (`SEC-007`).
   - `requestMonitor` + `telemetry.recordHttpActivity` execute up to 3 DB ops per HTTP request (`PERF-001`).
6. **Production Guardrails (`AGENTS.md` / Infrastructure):**
   - Never run `prisma db push` in production (5 append-only PG triggers + 5 CHECKs live only in SQL migrations `DB-005`). Never run `deploy`, restarts, or prod DB ops on Oracle VM (`161.118.171.193`) without user approval. Note `deploy/oracle/Dockerfile` omits `apps/mobile/assets/pet/` required by `PetStudio.tsx`, and `vm.sh sync` omits `data/question-bank-v5/` & `uploads/`.

---

## 3. Navigation Map (Next Document to Read)

- Frontend Student UI & UX: [FRONTEND-CONTEXT-FOR-AI.md](./FRONTEND-CONTEXT-FOR-AI.md)
- Backend HTTP/WS/Workers: [BACKEND-CONTEXT-FOR-AI.md](./BACKEND-CONTEXT-FOR-AI.md)
- Economy, Wallet, Razorpay & Tax: [BUSINESS-CONTEXT-FOR-AI.md](./BUSINESS-CONTEXT-FOR-AI.md)
- Question Bank v5 & Practice Engine: [QUESTION-BANK-CONTEXT-FOR-AI.md](./QUESTION-BANK-CONTEXT-FOR-AI.md)
- Admin SPA, Permissions & Ops: [ADMIN-CONTEXT-FOR-AI.md](./ADMIN-CONTEXT-FOR-AI.md)
- Pet Companion (Twi), Studio & Coarena AI: [PET-CONTEXT-FOR-AI.md](./PET-CONTEXT-FOR-AI.md)
- Full Knowledge Base Directory: [DOCUMENTATION-INDEX.md](./DOCUMENTATION-INDEX.md)
