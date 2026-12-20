# 01 — Testwise Complete Project Inventory & Baseline

**Commit:** `3e8ba661` (`ux/project-wide-impeccable`) · **Audit Date:** 2026-12-20

---

## 1. Monorepo Architecture & Stack
- **Package Manager / Runtime:** `pnpm@12.6.0`, `Node v20.20.2`, `TypeScript 5.9.3` (`apps/mobile` uses `~6.0.3`).
- **Workspace Packages (`pnpm-workspace.yaml`):**
  1. `packages/shared` (`@testwise/shared`): Shared enums, 40 RBAC permissions, Zod schemas, 34 `CONFIG_REGISTRY` keys, content blocks, progression & Pet defaults.
  2. `apps/api` (`@testwise/api`): NestJS 11 + Express + Prisma 6.10.1 (PostgreSQL 17) + Redis (`ioredis`) + Socket.IO (`@socket.io/redis-adapter`) + LiveKit SDK + `katex` + `pdfkit` + `exceljs` + `firebase-admin`.
  3. `apps/admin` (`@testwise/admin`): React 19.1.1 + Vite 7.3.8 + React Router 7.18.5 + TanStack Query 5.90.2 + Tailwind CSS v4 + `katex` + `livekit-client` + `socket.io-client`.
  4. `apps/mobile` (`@testwise/mobile`): Expo SDK 57 + React Native 0.86.3 + React 19.2.3 + React Native Web 0.21.4 + Expo Router 57 + TanStack Query 5.104.1 + `i18next` (`en`/`hi`) + custom Kotlin/Swift `device-integrity` native module.

---

## 2. Database, Migrations, Seeds & Question Bank Inventory
- **Prisma Schema (`apps/api/prisma/schema.prisma`):** **73 enums**, **151 models**, **39 SQL migrations** (`apps/api/prisma/migrations/`).
- **DB Triggers & Constraints (migration-level):**
  - Append-only `forbid_mutation()` triggers on `AuditEvent`, `ConfigChange`, `TournamentRuleChange`, `LedgerEntry`, `WalletTxn`.
  - DB `CHECK` constraints: `wallet_non_negative`, `redemption_split`, `User_dailyGoalQuestions_check`, `duel_offer_prize_within_pool`, `duel_room_prize_within_pool`.
  - GIN FTS index `Question_textEn_fts_idx` on `Question.textEn`.
- **Schema Integrity Leads Found in Discovery:**
  - 83 unindexed scalar FK columns; 146 unlinked scalar `*Id` columns lacking DB FKs; 32 FKs using default `Restrict`/`NoAction`; 5 nullable composite `@@unique` keys (`Attempt`, `DuelRoomSeat`, `XpEvent`, `AttemptEvent` x2); 3 redundant single-column indexes.
  - `TestsService.setStatus('PUBLISHED')` checks `status !== 'APPROVED'` rather than `publishEligible` (unlike `PracticeService` & `QuestionSelectionService`).
  - `PracticeSession` stores `questionIds[]` without freezing a paper snapshot (unlike `Attempt` and `Duel`).
  - `Question.contentVersion` exists in schema (`@default(1)`) but is never updated; `ImportJobsService.commitJob()` increments `version` on `DRAFT` updates without writing `QuestionVersion`.
- **Seed Scripts (`apps/api/prisma/seed*.ts`):** `seed.ts`, `seed-compete.ts`, `seed-stake-categories.ts` (creates active QA users with `600` earned coins and hardcoded password), `seed-original.ts` (writes PNGs to local disk bypassing `StorageService`), `seed-real.ts`. None guard against `NODE_ENV === 'production'`.
- **Question Bank Datasets:** Root CSVs + `data/question-bank-v5/` (`452M`, `80,914` canonical questions: `80,126 READY_DRAFT`, `788 HELD`; `14` exams, `51` subjects, `477` chapters, `1,239` `ExamSyllabusNode`s) + historical v4 snapshots + `apps/api/prisma/content/data/{jee-advanced,medmcqa}.json`.

---

## 3. Backend API, WebSockets, Background Jobs & Integrations
- **NestJS Modules:** `AppModule` + 14 active modules (`CoreModule`, `CompetitionModule`, `NotificationsModule`, `DuelsModule`, `WalletModule`, `ProctoringModule`, `IdentityModule`, `AdminModule`, `ContentModule`, `PracticeModule`, `NotebookModule`, `TournamentsModule`, `CmsModule`, `AiModule`), plus **1 orphaned module** (`CatalogModule`) and **1 unregistered `@Injectable()` service** (`CmsService`).
- **HTTP Controllers:** **49 controllers** covering public/health/webhooks, auth/profile, store/tests/attempts/results/tournaments, catalog/exam-hub, CMS/home, duels/paid-duels/compete, proctoring, wallet/referral, notifications, pet, practice, notebook, AI, questions/import-jobs, and admin core/ops/enterprise.
- **WebSocket Gateways:**
  - `DuelsGateway` (`/duels`): Free matchmaking, friend challenges, paid duel rooms, ghost battles (`DUELS_ENGINE_ENABLED` single-instance engine; `cors: { origin: true }`; auth checks `status === 'ACTIVE'` only, ignoring `deletedAt`/`revoked:user:*`).
  - `ProctoringGateway` (`/proctor`): Student heartbeat `hb`, admin `watch` rooms (`cors: { origin: true }`).
- **Background Workers:** 11 `AdaptiveScheduler` jobs (`duels-matchmake`, `paid-duels-sweep`, `tournament-lifecycle`, `auto-submit`, `proctor-offline`, `proctor-retention`, `push-worker`, `notification-scheduler`, `expire-orders`, `answer-analysis`, `request-log-retention`) + `DuelsGateway` 30m sweeper + `PetService` 6h retrain timer + `MonitoringService` 5s batch flush.
- **External Integrations:** Firebase Auth & FCM, APNs (HTTP/2 ES256), Razorpay (`PaytmProvider` is an unimplemented stub; no Stripe), LiveKit, CoArena AI, Google Play Integrity, Apple App Attest, S3/Tigris/Neon Storage, Headless Chromium/PDFKit. No email/SMTP/SMS provider in API.
- **RBAC & Config:** 9 `AdminRole`s, 40 `Permission`s (`ANALYTICS_WRITE` unused in API), 34 `CONFIG_REGISTRY` keys (26 public, 8 private).
- **Discovery Anomalies:**
  - `EnterpriseOperationsController` queries non-existent `AppConfig` key `'pet.settings'` (`incidents/experiments`).
  - `AdminProctorController` gates `POST .../live` and `.../live/stop` with `Permission.PROCTOR_VIEW` instead of `PROCTOR_ACT`.
  - `AdminController.client-telemetry` has no `@RequirePermission`.
  - Always-403 legacy/disabled stubs: `/v1/pet/{collective-model,psychology}`, `/v1/duels/paid/rooms/:id/leave`.
  - Stale API paths in `apps/api/scripts/load-test-auth.mjs` & `load-test-comprehensive.mjs`.

---

## 4. Admin Console (`@testwise/admin`) Inventory
- **Routes & Pages:** **48 `<Route>` entries** in `apps/admin/src/main.tsx` (including `/login` redirect & `*` 404) mapped to **36 page files** (`PaidDuels.tsx` embedded in `Duels.tsx`) + **23 reusable components** + **6 `lib/` modules**.
- **Navigation & RBAC (`Layout.tsx`):** 9 nav groups, 35 sidebar items, 30 `PAGE_PERMISSIONS` regex rules.
- **Discovery Leads:**
  - 1 orphaned hook (`src/hooks/useWebSocket.ts`), 4 unreferenced `MetricWidget.tsx` sub-components, 8 unused `lucide-react` imports in `Layout.tsx`.
  - Duplicate route `/notifications` & `/announcements` rendering identical `NotificationsPage` without tab selection.
  - Permission mismatch between sidebar (`tournament.read` on `/cms`, `support.read` on `/notifications`, `content.read` on `/questions/analytics`) and action permissions (`cms.write`, `notify.send`).
  - Missing loading/error states on several secondary/drawer queries (`Wallet.tsx`, `CompeteAdmin.tsx`, `Proctoring.tsx`, `PaidDuels.tsx`, `PetStudio.tsx`, `BusinessIntelligence.tsx`).
  - Local-only presets (`tw_stake_duel_presets`, `tw_tournament_presets`) and hardcoded AI model list in `Settings.tsx`.

---

## 5. Student App (`@testwise/mobile`) Inventory
- **Routes:** **50 `.tsx` files** in `src/app/` covering root shell/not-found/index, `(auth)` group (4 guest screens), `onboarding`, `join` (ungated referral deep-link), `(tabs)` (5 primary tabs: `home`, `arena`, `tests`, `store`, `profile`), and **33 nested/dynamic routes** in `STUDENT_ROUTES`.
- **Components & i18n:** 22 `<Modal>` usages, `PetProvider`/`PetBubble` companion, dual-world theme (`arena` navy `#050a1a` vs `light` daylight `#ffffff`), **1,648 leaf keys** in exact parity between `en.ts` and `hi.ts` (`1` unmapped key `duel.winPrize` using `defaultValue`).
- **CRITICAL Discovery Findings:**
  - **Bot terminology leak in student-facing UI (violates non-negotiable rule):** `en.ts:766` / `hi.ts:768` (`coinDuels.shortTeamBot` rendered in `StakeTeamNotice.tsx:36`), `en.ts:843` / `hi.ts:845` (`coinDuels.botTag` `'Bot'` / `'बॉट'` rendered in `BattleLobbyStage.tsx:621`), `SeatSelector.tsx:60` (`hardware-chip-outline` bot chip icon), `en.ts:757` / `hi.ts:759` (`coinDuels.optionalBotNotice`).
  - Hardcoded demo names in `intro.tsx:35-37` (`"Charmie K"`, `"Rohan D"`, `"Iram S"`) and unlocalized English strings in `duels/stake/[id].tsx`, `BookingReviewPanel.tsx`, `SeatSelector.tsx`, and `Checkout.tsx`.
  - 7 orphaned files (`CoinDuels.tsx`, `DuelHub.tsx`, `HeroCarousel.tsx`, `WalletStrip.tsx`, `StakeDuelSpaceButton.tsx`, `StakeRoomModal.tsx`, `PetPreview.tsx`).

---

## 6. Infrastructure & Baseline Measurements (`HEAD 3e8ba661`)
- **Deployment Targets:** Oracle VM (`deploy/oracle/`, Caddy + 2 API + Worker + Postgres + Redis + LiveKit; `Dockerfile`/`vm.sh` omit `apps/mobile/assets/pet/` required by `PetStudio.tsx`), Render (`render.yaml`), Cloudflare Workers (`apps/mobile/wrangler.jsonc`), Railway (`apps/api/railway.json`), EAS (`apps/mobile/eas.json`). Zero `.github/workflows/` CI files exist.
- **Baseline Check Results (2026-12-20):**
  - `pnpm -r typecheck`: **PASS** (`@testwise/shared`, `@testwise/admin`, `@testwise/api`, `@testwise/mobile`).
  - `pnpm build:shared`: **PASS**.
  - `pnpm --filter @testwise/admin build`: **PASS** (3 chunks >500 kB raw warning: `index` `816.55 kB`, `LiveProctorVideo` `613.82 kB`, `MathText` `268.92 kB` + `index` `320.41 kB`).
  - `pnpm --filter @testwise/api test`: **FAIL** — 66/67 suites passed (504/505 tests); `src/wallet/economy-safety.spec.ts` failed 1 test (`assertCanTopUp()` mock mismatch with `PENDING_REVIEW` status filter).
  - `pnpm --filter @testwise/mobile test:api`: **FAIL** — `esbuild` error parsing Flow `typeof` in `react-native/index.js` imported via `apps/mobile/src/lib/api.ts`.
  - `node --test scripts/readiness/routes.test.mjs`: **PASS** (2/2 tests).
  - `pnpm audit --prod --audit-level=high`: **1 HIGH** vulnerability (`apps__api>exceljs>unzipper`, `GHSA-2756-j7rr-9464`).
  - **Local Service Check:** Existing dev processes on `100.116.229.117:{4000,5173,8081}` return `503` on `/health` (`db: false`) because `.env` targets remote Neon (`ep-royal-night-bivc6kof-pooler.c-5.ap-southeast-1.aws.neon.tech`), while local Docker Postgres (`127.0.0.1:5433`) has 143 tables (missing post-Dec-12 migrations). Therefore, all runtime audit execution will use a fresh disposable local `testwise_audit` database on `127.0.0.1:5433` and isolated local ports.
