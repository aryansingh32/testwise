# 03 — Complete Verified Feature Inventory

- **Title:** Exhaustive Feature-by-Feature Implementation Inventory Across Testwise
- **Investigation date:** 2026-12-11 / 2026-12-12
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`31` modified tracked files + untracked v5 Question Bank / Admin / Practice files)
- **Scope:** Every major platform capability across Identity, Learning, Question Bank, Competition, Economy/Monetization, Pet Intelligence, Admin Operations, Proctoring, Enterprise Ops, and Deployment.
- **Confidence:** `HIGH`

---

## 1. Identity, Onboarding & Access Control

| Feature ID | Feature Name | Status | Surface (API / Admin / Mobile) | Evidence & Key Reality Notes |
|---|---|---|---|---|
| `FEAT-AUTH-01` | Email & Password Auth | `IMPLEMENTED_AND_TEST_VERIFIED` | `/v1/auth/{login,register,refresh,logout}`, Admin `/v1/admin/auth/*` | `bcrypt` cost 12 (`auth.service.ts:82,129`), 10-fail (student) / 5-fail (admin) Redis lockouts, rotating SHA-256 refresh tokens with 10s grace |
| `FEAT-AUTH-02` | Firebase Social / Phone Login | `IMPLEMENTED_AND_TEST_VERIFIED` | `/v1/auth/firebase`, `(auth)/{login,register,phone}.tsx` | Disabled by default (`auth.methods.google=false`, `phoneOtp=false`); mobile web hides native auth buttons; `verifyIdToken` lacks `checkRevoked: true` |
| `FEAT-AUTH-03` | Student Onboarding & Minor Gate | `IMPLEMENTED_AND_TEST_VERIFIED` | `/v1/me/{onboarding,preferences}`, `onboarding.tsx`, `settings.tsx` | IST DOB immutability once set, guardian consent enforcement, optional target exam/goal & welcome coins |
| `FEAT-AUTH-04` | Self-Service Password Reset | `NOT_IMPLEMENTED` | `(auth)/login.tsx`, `support/new.tsx` | Login directs forgotten passwords to Support ticket creation (`support@testwise.app`) |
| `FEAT-AUTH-05` | Admin MFA & RBAC Guard | `PARTIALLY_IMPLEMENTED` | `permissions.ts`, `AdminAuthGuard`, `Admins.tsx` | **9** roles × **36** permissions enforced DB-fresh (`0` MFA/2FA support; `ANALYTICS_WRITE` unused) |

## 2. Question Bank, Taxonomy & Content Authoring

| Feature ID | Feature Name | Status | Surface | Evidence & Key Reality Notes |
|---|---|---|---|---|
| `FEAT-QB-01` | 5-Level Canonical Taxonomy & Syllabus | `IMPLEMENTED_AND_RUNTIME_VERIFIED` (API+Admin) / `BACKEND_ONLY` (Mobile syllabus) | `Exam`, `Subject`, `Chapter`, `Topic`, `Subtopic`, `ExamSubject`, `ExamSyllabusNode`, `Taxonomy.tsx`, `/v1/catalog/exams/:slug/syllabus` | `83,420` DB questions locally across 5-level tree (`3,294` legacy lacks `QuestionClassification` backfill -> `QB-006`) |
| `FEAT-QB-02` | Rich `ContentBlock`, Passages & 7-Kind `AnswerSpec` | `IMPLEMENTED_AND_TEST_VERIFIED` (Shared+API+Admin) / `LEGACY` (Mobile) | `content-blocks.ts`, `scoring.ts`, `QuestionContentRenderer.tsx`, `QuestionEditor.tsx` | Admin renders KaTeX/tables/passages/steps/hints; Mobile exam/review uses `formatMath()` regex only and omits blocks/passages/`solutionImageUrl` (`QB-004`) |
| `FEAT-QB-03` | v5 Bulk Import Pipeline & SHA-256 Assets | `IMPLEMENTED_AND_RUNTIME_VERIFIED` | `ImportJobsService`, `questions-cli.ts`, `Import.tsx` | Streaming JSONL commit (`80,126` v5 rows committed locally alongside `3,294` baseline, `10,622` `QuestionAsset`s) |
| `FEAT-QB-04` | AI Enrichment & Hindi Translation Workflow | `IMPLEMENTED_AND_TEST_VERIFIED` (Mocked) | `AiEnrichmentService`, `AdminAiController`, `QuestionEnrichment.tsx` | Classify, solution+key challenge, Hindi translation review queue; `0` live AI rows locally without Coarena key; key-dispute bug preserves `publishEligible: true` (`QB-013`) |
| `FEAT-QB-05` | Editorial & Licence Publication Gate | `PARTIALLY_IMPLEMENTED` | `QuestionsService`, `QuestionQueues.tsx`, `TestsService`, `DuelsService` | `PracticeService` enforces `publishEligible`; `TestsService.setStatus` & `TestEditor` ignore it; `DuelsService` falls back past it (`QB-003`) |

## 3. Learning, Practice & Assessment

| Feature ID | Feature Name | Status | Surface | Evidence & Key Reality Notes |
|---|---|---|---|---|
| `FEAT-LRN-01` | Timed Mock Tests & Sectioned Papers | `IMPLEMENTED_AND_TEST_VERIFIED` | `TestsController`, `AttemptsService`, `exam/check.tsx`, `exam/[attemptId].tsx`, `result/[attemptId].tsx` | Frozen `Attempt.paper` JSONB, `FOR UPDATE` autosave/submit locking, grace period cron auto-submit, answer-key policies (`NEVER`/`ON_SUBMIT`/`AFTER_WINDOW`/`FINAL`), `exam` init `startLang` bug (`FE-004`) |
| `FEAT-LRN-02` | Interactive Practice Center (9 Modes & SM-2 Mastery) | `BACKEND_ONLY` | `PracticeModule` (`/v1/practice/*`: 14 endpoints), `PracticeSession`, `UserTopicMastery` | Complete backend & unit tests (`14` endpoints, `0` DB rows locally); **0 mobile screens exist** (`FE-001`, `LRN-001`) |
| `FEAT-LRN-03` | Mistakes Notebook & Personal Analytics | `IMPLEMENTED_SOURCE_VERIFIED` (Mock Tests) / `BACKEND_ONLY` (Practice) | `/v1/me/{analytics,mistakes}`, `analysis.tsx`, `mistakes.tsx`, `ReviewItem.tsx` | Only reads `AttemptAnswer`s; ignores `PracticeAnswer` and `UserTopicMastery` (`LRN-005`) |
| `FEAT-LRN-04` | Learning Roadmaps | `NOT_IMPLEMENTED` | — | Zero models, APIs, or UI components (`LRN-003`) |
| `FEAT-LRN-05` | Student Generative AI Tutor (`explain`, `hint`, `page-guide`) | `BACKEND_ONLY` | `StudentAiController` (`/v1/student/ai/*`), Coarena `AiService` | Tested in Jest (`security-enterprise.spec.ts`), unused in mobile, blocks standalone `PracticeSession` (`QB-012`) |
| `FEAT-LRN-06` | XP, Levels, Daily Missions, Streaks & Check-In Coins | `IMPLEMENTED_AND_TEST_VERIFIED` | `XpService`, `MissionsService`, `GameCoinsService`, `RewardsCard.tsx` | Dual silo issue: `AttemptsService.submit` updates XP/missions on Home read, never updates `Question` stats or `UserTopicMastery`; standalone Badges/Achievements `NOT_IMPLEMENTED` (`LRN-006`) |

## 4. Competitions, Duels & Proctoring

| Feature ID | Feature Name | Status | Surface | Evidence & Key Reality Notes |
|---|---|---|---|---|
| `FEAT-CMP-01` | Scheduled & Mass Tournaments ("Test Wars") | `IMPLEMENTED_AND_TEST_VERIFIED` | `TournamentsService`, `RegistrationsService`, `ResultsService`, `(tabs)/arena.tsx`, `tournament/[slug]/*` | Coin-only registration, capacity lock, waitlists, auto lifecycle ticker (`5s`), `ResultVersion` ranking & HMAC verification (`/verify/:code`); `KNOCKOUT`/`LEAGUE`/`DUEL` run flat mass scoring (`CMP-006`) |
| `FEAT-CMP-02` | Real-Time 1v1 Free Ranked & Friend Duels ("Quiz Battle") | `IMPLEMENTED_SOURCE_VERIFIED` | `DuelsGateway` (`/duels`), `DuelsService`, `duels/play.tsx` | Pinned to single `worker` instance (`DUELS_ENGINE_ENABLED=true`); undisclosed `BotPersona` opponents affect Elo/XP leaderboard (`CMP-001`, `CMP-004`) |
| `FEAT-CMP-03` | Paid 1v1 Coin Duels | `IMPLEMENTED_AND_TEST_VERIFIED` (Default Off) | `PaidDuelsService`, `DuelsGateway`, `CoinDuels.tsx`, `PaidDuels.tsx` | Wallet escrow, commission rake, single-replica cancel bug (`API-001`), paid bot outcome rigging reading `qq.correct` (`SEC-001`, `CMP-002`) |
| `FEAT-CMP-04` | Multi-Mode Proctoring & Anti-Cheat (`OFF`/`BASIC`/`AI`/`LIVE`) | `IMPLEMENTED_SOURCE_VERIFIED` | `ProctoringService`, `AttestationService`, `LiveKitService`, `AnswerAnalysisService`, `exam/check.tsx`, `Proctoring.tsx` | Play Integrity, Apple App Attest CBOR, native `DeviceIntegrity`, LiveKit WebRTC, HMAC private media, collusion sweep (`LIVE` disables client AI & screen security -> `SEC-002`) |

## 5. Monetization, Wallet, Payments & Referrals

| Feature ID | Feature Name | Status | Surface | Evidence & Key Reality Notes |
|---|---|---|---|---|
| `FEAT-FIN-01` | Coin Packs & INR Checkout (`Razorpay` + `Mock`) | `IMPLEMENTED_AND_TEST_VERIFIED` | `PaymentsService`, `RazorpayProvider`, `wallet/topup.tsx`, `Checkout.tsx` | Single INR revenue entry point (`COIN_TOPUP`); Razorpay Orders + Payment Links + HMAC webhooks + client signature verify (`PaytmProvider` is stub -> `FIN-006`) |
| `FEAT-FIN-02` | Test Series Marketplace & Coupons/Flash Events | `IMPLEMENTED_AND_TEST_VERIFIED` | `StoreService`, `(tabs)/store.tsx`, `series/[slug].tsx`, `Store.tsx` | Coin-only purchase (`createCoinOrder`), percentage/flat/coin discount events & coupon caps; Store tab mislabeled `"Practice"` (`UX-001`) |
| `FEAT-FIN-03` | Dual-Bucket Coin Wallet & 12-Account Ledger | `IMPLEMENTED_AND_TEST_VERIFIED` | `WalletService`, `LedgerService`, `wallet/index.tsx`, `Finance.tsx` | Immutable append-only PG triggers on `WalletTxn` & `LedgerEntry`; separates `purchased` (no withdrawal) vs `earned` vs `held` |
| `FEAT-FIN-04` | Rewards Catalog (Vouchers, Merch, Manual UPI Cashouts) | `IMPLEMENTED_AND_TEST_VERIFIED` | `WalletService`, `wallet/rewards.tsx`, `redemptions.tsx`, `Wallet.tsx` | Atomic `SKIP LOCKED` voucher reservation; manual UPI payment entry (`FIN-010`); dual approval >₹500 for `Refund` (but manual `adjust` & `RefundWorkflow` bypass -> `FIN-004`/`009`) |
| `FEAT-FIN-05` | 3-Tier Referral Program (`3%` / `2%` / `1%`) | `IMPLEMENTED_AND_TEST_VERIFIED` | `ReferralService`, `wallet/referral.tsx`, `join.tsx` | Cycle-checked referral graph; pays commissions **only** on settled `UPI_CASH` payouts >=₹10 (`FIN-005`) |
| `FEAT-FIN-06` | GST / TDS Tax Statutory Calculation | `NOT_IMPLEMENTED` | — | Zero GST/TDS logic in codebase (`FIN-006`) |

## 6. Pet Companion (Twi) & Enterprise Operations

| Feature ID | Feature Name | Status | Surface | Evidence & Key Reality Notes |
|---|---|---|---|---|
| `FEAT-PET-01` | Animated Companion (`Twi`) & Page Tours | `IMPLEMENTED_AND_TEST_VERIFIED` | `PetProvider`, `PetAnimation`, `PetBubble`, `anchors.tsx` | 74 WebP frames × 3 scales, 13-state engine, 61 tutorials, deterministic Quick Ask FAQ (layout collision on Home/Wallet -> `UX-002`) |
| `FEAT-PET-02` | Contextual Grounding, Commercial Caps & Attribution | `IMPLEMENTED_AND_TEST_VERIFIED` | `PetService`, `PetDelivery`, `PetAttribution`, `PetStudio.tsx` | Reconciles real `Order`/`Duel`/`Registration` attribution; breaks on `/practice` deep links (`PET-001`) & zeroes `expFinancials` (`PET-010`) |
| `FEAT-PET-03` | On-Device ML / Psychology / Experiments UI | `PARTIALLY_IMPLEMENTED` / `IMPLEMENTED_BUT_DISABLED` | `revenueOptimizer`, `psychologyProfiler`, `PetStudioPanels.tsx`, `PetController` | Student `/collective-model` & `/psychology` return `403` (`PET-002`); 9 keys stripped by `getPublic()`, leaving `experiments[].variants[].config` & rules partially inert (`PET-004`, `PET-005`) |
| `FEAT-ENT-01` | Enterprise APM, WAF, Incidents, Exports & Security | `PARTIALLY_IMPLEMENTED` | `SecurityEnforcerMiddleware`, `MonitoringService`, `Enterprise*Controller`, `apps/admin` | Live WAF/IP/Device blocking & dashboards work; Alert rules, Scheduled Exports, Retention policies, Coin verification & Fraud scans require manual clicks (`0` cron jobs -> `API-005`, `ADM-023..027`), BI double-counts coin revenue (`FIN-002`) |
| `FEAT-NOTIF-01` | Push Notifications (`FCM`, `APNs`) & Scheduled Reminders | `IMPLEMENTED_SOURCE_VERIFIED` | `NotificationsService`, `PushWorker`, `Notifications.tsx` | 50 bilingual templates, FCM 500-token batches, HTTP/2 APNs JWT, quiet hours IST; zero Expo push cloud dependency |
| `FEAT-OPS-01` | Automated CI/CD Pipeline | `NOT_IMPLEMENTED` | — | Zero `.github/workflows/*` or automated deploy pipelines exist; deployment uses manual `deploy/oracle/vm.sh` |

---

## 7. Related Documents

- [02-CURRENT-PROJECT-STATUS.md](./02-CURRENT-PROJECT-STATUS.md)
- [09-IMPLEMENTATION-STATUS-MATRIX.md](./09-IMPLEMENTATION-STATUS-MATRIX.md)
- [CONFIRMED-FINDINGS.md](./verification/CONFIRMED-FINDINGS.md)
- [context/FEATURE-TO-FILE-MAP.md](./context/FEATURE-TO-FILE-MAP.md)
