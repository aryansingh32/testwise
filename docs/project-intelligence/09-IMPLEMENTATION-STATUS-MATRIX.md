# 09 — Canonical Implementation Status Matrix

- **Title:** Cross-Platform Implementation Classification & Status Taxonomy Matrix
- **Investigation date:** 2026-12-11 / 2026-12-12
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`31` modified tracked files + untracked Question Bank v5 / Admin / Practice files)
- **Scope:** Authoritative status classification across every Testwise module, endpoint group, UI surface, configuration option, and background worker using the canonical 14-tag classification system.
- **Confidence:** `HIGH`

---

## 1. Classification Definitions

- `IMPLEMENTED_AND_RUNTIME_VERIFIED`: Built in source and observed executing in local DB/build/headless browser checks.
- `IMPLEMENTED_AND_TEST_VERIFIED`: Built in source and exercised by passing automated tests (note: API Jest specs mock DB/Redis).
- `IMPLEMENTED_SOURCE_VERIFIED`: Built in source and statically typechecked without live runtime execution or dedicated tests.
- `IMPLEMENTED_BUT_DISABLED`: Intentionally hard-disabled (`403` route, feature kill switch, or hardcoded `available: false`).
- `PARTIALLY_IMPLEMENTED`: Functional core exists, but critical layers, multi-replica consistency, crons, or gates are missing.
- `FRONTEND_ONLY`: UI controls exist without backend fulfillment or processing.
- `BACKEND_ONLY`: Backend routes/services implemented & tested with zero frontend callers.
- `CONFIGURED_BUT_NOT_CONSUMED`: Declared in schema/AppConfig/env/enums, saved to DB, never read at runtime.
- `PRESENT_BUT_UNREACHABLE`: Code/hooks/components compiled in repo with zero callers or router entries.
- `STUB_OR_PLACEHOLDER`: Explicit placeholder throwing `"not available yet"` or displaying mock literal text.
- `LEGACY`: Old format/renderer retained for backwards compatibility while newer v5 contracts coexist.
- `BROKEN`: Active runtime defect producing crashes, 404 routes, false zeroes, or failing checks.
- `NOT_IMPLEMENTED`: Absent from source code despite historical plans or naming.
- `UNKNOWN`: Cannot be safely verified under read-only local constraints (Oracle VM, physical Android/iOS hardware, live third-party APIs).

---

## 2. Master Subsystem Status Matrix

| Subsystem / Capability | Shared Contracts | Backend API & Worker | Database Persistence | Admin Console (`apps/admin`) | Student Client (`apps/mobile`) | Canonical Status | Confidence |
|---|---|---|---|---|---|---|---|
| **Monorepo Builds & Typecheck** | `tsc` exit 0 | `nest build` exit 0 | `prisma validate` exit 0 | `vite build` exit 0 | `tsc --noEmit` & `expo lint` exit 0 | `IMPLEMENTED_AND_RUNTIME_VERIFIED` | `HIGH` |
| **Email/Password Auth & Session Refresh** | `auth` schemas | `bcrypt-12`, Redis lockouts | `User`, `RefreshToken` | `Login`, `Admins` | `(auth)/login,register`, `test-api-client` 20/20 | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| **Firebase Auth (Google / Phone OTP)** | `auth.methods` | `FirebaseVerifier` (mock-tested) | `firebaseUid` column | Toggle in `Settings` | Native-only forms (`web` hides buttons) | `IMPLEMENTED_BUT_DISABLED` (default off) | `HIGH` |
| **Student Password Reset / Admin MFA** | — | — | — | — | Redirects to Support ticket | `NOT_IMPLEMENTED` | `HIGH` |
| **Question Bank Core Schema & Local Corpus** | `enums`, `schemas`, `content-blocks` | `QuestionsService`, `ImportJobsService` | `83,420` rows (`80,126` v5 `DRAFT` + `3,294` legacy) | `Questions`, `QuestionEditor`, `Taxonomy`, `Import`, `Queues`, `Enrichment`, `Analytics` | Displays legacy plain text/single image only | `IMPLEMENTED_AND_RUNTIME_VERIFIED` (DB/API/Admin) / `LEGACY` (Mobile) | `HIGH` |
| **Question Error Reports (`POST/GET/Resolve`)** | `questionErrorReport*` | `PracticeController` (student) + `QuestionsController` (admin) | `QuestionErrorReport` (`0` rows) | `QuestionQueues` (`?tab=errors` link broken) | No student report button | `PARTIALLY_IMPLEMENTED` (`BACKEND_ONLY` student submit, `BROKEN` KPI link) | `HIGH` |
| **AI Batch Enrichment & Hindi Translation** | `ai*` schemas | `AiEnrichmentService`, `AdminAiController` | `QuestionTranslation`, `AiEnrichmentJob` (`0` rows) | `QuestionEnrichment` (full UI) | N/A | `IMPLEMENTED_AND_TEST_VERIFIED` (mocked) / `CONFIGURED_BUT_NOT_CONSUMED` (without API key) | `HIGH` |
| **Practice Center (`/v1/practice/*` — 14 APIs)** | `PracticeMode`, `Practice*Dto` | `PracticeModule` + `IntelligenceService` | `PracticeSession` (`0` rows), `UserTopicMastery`, `UserQuestionBookmark` | N/A | **No `/practice` route exists** (`+not-found.tsx` on Pet links!) | `BACKEND_ONLY` (API) / `BROKEN` (Pet links) | `HIGH` |
| **Student AI Explain / Hint / Page Guide** | `aiExplain*` schemas | `StudentAiController` (`3` routes) | Reads `Question`/`Attempt` | Config toggle in `Settings` | Zero callers in `apps/mobile/src` | `BACKEND_ONLY` | `HIGH` |
| **Learning Roadmaps & Achievement Badges** | None (`ExamSyllabusNode` tree only) | None | None | Syllabus tree editor only | None | `NOT_IMPLEMENTED` | `HIGH` |
| **Mock Exams & Sectioned Test Delivery** | `PaperQuestion`, `AnswerSpec` | `TestsService`, `AttemptsService`, `scoring.ts` | `Test`, `Attempt` (`7,815`), `AttemptAnswer` | `Tests`, `TestEditor` (skips `publishEligible`) | `tests.tsx`, `exam/[attemptId].tsx`, `ReviewItem.tsx` | `IMPLEMENTED_AND_TEST_VERIFIED` (partial `publishEligible` bypass & `FE-004` `startLang`) | `HIGH` |
| **Tournaments ("Test Wars")** | `TournamentStatus`, `TOURNAMENT_TRANSITIONS` | `TournamentsService`, `RegistrationsService`, `ResultsService` | `Tournament`, `Registration`, `ResultVersion` | `Tournaments`, `TournamentEditor`, `Results` | `(tabs)/arena`, `tournament/[slug]/*` | `IMPLEMENTED_AND_TEST_VERIFIED` (`KNOCKOUT`/`LEAGUE`/`DUEL` run flat mass ranking) | `HIGH` |
| **Free & Friend 1v1 Duels ("Quiz Battle")** | `duel` schemas & `levelForXp` | `DuelsGateway`, `DuelsService` (worker-pinned) | `Duel` (`1,023`), `DuelBotPersona`, `DuelInvite` | `Duels.tsx` | `DuelHub`, `duels/play.tsx` (omits `resolveMediaUrl`) | `IMPLEMENTED_SOURCE_VERIFIED` (`BROKEN` relative duel images; undisclosed bots) | `HIGH` |
| **Paid Coin 1v1 Duels** | `duels.paid`, `duels.bots` | `PaidDuelsService` + `DuelsGateway` | `PaidDuelOffer`, `DuelRoom`, `DuelEntry` | `PaidDuels.tsx` (embedded in `Duels.tsx`) | `CoinDuels.tsx`, `duels/play.tsx` | `IMPLEMENTED_AND_TEST_VERIFIED` (`BROKEN` multi-replica cancel; `SEC-001` bot outcome steering) | `HIGH` |
| **Exam Proctoring & Device Attestation** | `FLAG_TYPES` (`34`), `proctoring.ts` | `ProctoringService`, `AttestationService`, `LiveKitService`, `/proctor` WS | `ProctorSession`, `ProctorFlag`, `ProctorSnapshot`, `AttestedKey`, `BannedDevice` | `Proctoring.tsx`, `LiveProctorVideo.tsx` | `exam/check.tsx`, `useProctoring*`, `DeviceIntegrity` | `IMPLEMENTED_AND_TEST_VERIFIED` (`SEC-002` `LIVE` bypasses AI/snapshots; native untested) | `HIGH` |
| **Coin Top-Ups (`Razorpay` & `Mock`)** | `wallet.ts`, `orders` schemas | `PaymentsService`, `RazorpayProvider`, `PublicController` webhook | `Order`, `PaymentEvent`, `LedgerEntry` | `Finance.tsx`, `PaymentOperations.tsx` | `wallet/topup.tsx`, `Checkout.tsx` | `IMPLEMENTED_AND_TEST_VERIFIED` (Razorpay live cloud unverified; `createOrder` holds lock across HTTP) | `HIGH` |
| **Direct Gateway Checkout for Store / Contests** | Deprecated DTO fields | Legacy capture branches unused | — | UI hints in `TournamentEditor` | Dead fallback branch in `TournamentActions` | `CONFIGURED_BUT_NOT_CONSUMED` / `PRESENT_BUT_UNREACHABLE` | `HIGH` |
| **Paytm Payment Gateway Adapter** | `'PAYTM'` enum in `payments.gateway` | `PaytmProvider` throws unimplemented errors | — | Selectable in `Settings.tsx` | Error if enabled | `STUB_OR_PLACEHOLDER` | `HIGH` |
| **Wallet Redemptions (Vouchers / Merch / Manual UPI)** | `wallet.ts` | `WalletService`, `AdminWalletController` | `Wallet`, `WalletTxn`, `RewardItem`, `VoucherCode`, `Redemption` | `Wallet.tsx` | `wallet/{rewards,redemptions,reward/[id]}` | `IMPLEMENTED_AND_TEST_VERIFIED` (manual UPI UTR; `topUpCoinsPerRupee` dead) | `HIGH` |
| **GST / TDS Tax Computation & Invoices** | None | None | None | None | None | `NOT_IMPLEMENTED` | `HIGH` |
| **3-Tier Referrals** | `referral.settings` | `ReferralService`, `ReferralController` | `ReferralCommission`, `User.referredById` | `Wallet.tsx` referral tab | `wallet/referral.tsx`, `join.tsx` | `IMPLEMENTED_AND_TEST_VERIFIED` (`routes.test.mjs` fails due to `join` omission; commission UPI-only) | `HIGH` |
| **Pet Companion UI, Animations & Page Guides** | `pet.ts`, `pet-registry.ts` | `PetService`, `PetController` | `PetPreference`, `PetTutorialHistory`, `PetDelivery`, `PetAttribution` | `PetStudio.tsx` | `PetProvider`, `PetAnimation`, `PetBubble`, `74` WebPs | `IMPLEMENTED_AND_TEST_VERIFIED` (Home/Wallet layout collisions `A11Y-001`; `/practice` links broken) | `HIGH` |
| **Pet Psychology & Collective Model Student Routes** | `pet.ts` | `PetController` lines `130, 140, 145` | `UserPsychologyProfile`, `CollectiveLearningModel` | `PetStudioPanels.tsx` | Disabled cleanly; local psych disconnected | `IMPLEMENTED_BUT_DISABLED` (student `403`) / `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **Pet Rewarded Video Ads** | `PET_ACTION_IDS` | `pet.service.ts:2551, 3058-3065` | None | Action option in Studio | Dropped silently | `IMPLEMENTED_BUT_DISABLED` | `HIGH` |
| **Enterprise Security (WAF / IP / Device / Audit)** | `enterprise.ts` | `SecurityEnforcerMiddleware`, `EnterpriseSecurityController` | `BlockedIp`, `BlockedDevice`, `WafRule`, `RateLimitRule`, `FraudAlert` | `SecurityDashboard.tsx` | Global enforcement | `PARTIALLY_IMPLEMENTED` (3s local cache desync, 2500B WAF truncation, unscheduled fraud/coin scan) | `HIGH` |
| **Enterprise Ops (Monitoring / Alerts / Retention / GDPR)** | `enterprise.ts` | `MonitoringService`, `Enterprise*Controller` | `RequestLog`, `Runbook`, `AlertRule`, `ScheduledExport`, `DataRetentionPolicy` | `ApiMonitoring`, `IncidentResponse`, `DataExport`, `BusinessIntelligence` | `privacy.tsx` (`/export`, `/delete-request`) | `PARTIALLY_IMPLEMENTED` (Dashboard widgets are stubs; `topErrors` empty; 0 crons; GDPR leaves secondary PII) | `HIGH` |
| **Admin Generic WebSocket Hook (`useWebSocket.ts`)** | — | No `/ws` gateway in API | — | `src/hooks/useWebSocket.ts` (180 lines) | N/A | `PRESENT_BUT_UNREACHABLE` | `HIGH` |
| **Push Notifications (`FCM` / `APNs`)** | `notifications.ts` (`50` events) | `NotificationsService`, `PushWorker`, `Scheduler` | `Notification`, `PushDevice`, `PushJob`, `NotificationCampaign` | `Notifications.tsx` | `push.ts`, `notifications.tsx`, `notification-settings.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` (Zero Expo Push API) | `HIGH` |
| **Oracle Production Deploy & Physical Native Devices** | `eas.json` | `deploy/oracle/*` | `30` local PG migrations | Dockerfile builds `/srv/admin` (omits Pet WebPs) | Prebuilt Oct APK/AAB | `UNKNOWN` (Prod VM & Native hardware unaccessed) | `HIGH` |

---

## 3. Related Documents

- [00-START-HERE.md](./00-START-HERE.md)
- [02-CURRENT-PROJECT-STATUS.md](./02-CURRENT-PROJECT-STATUS.md)
- [03-COMPLETE-FEATURE-INVENTORY.md](./03-COMPLETE-FEATURE-INVENTORY.md)
- [backend/API-CALLER-MATRIX.md](./backend/API-CALLER-MATRIX.md)
- [admin/ADMIN-TO-RUNTIME-MATRIX.md](./admin/ADMIN-TO-RUNTIME-MATRIX.md)
- [question-bank/QUESTION-BANK-INTEGRATION-MATRIX.md](./question-bank/QUESTION-BANK-INTEGRATION-MATRIX.md)
