# Bidirectional API-to-Frontend Caller Matrix

- **Title:** Bidirectional API Endpoint & Client Caller Traceability Matrix (`461` HTTP + `2` WebSocket)
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (existing uncommitted working-tree changes present)
- **Scope:** Complete bidirectional mapping between all `45` NestJS HTTP controllers (`461` endpoints), `2` Socket.IO gateways (`/duels`, `/proctor`), LiveKit SFU WebRTC tracks, `apps/mobile/src/` student call sites, and `apps/admin/src/` admin SPA call sites.
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Investigation Methodology & Source Files Inspected

Every endpoint declaration from `apps/api/src/**/*.ts` (as cataloged in [COMPLETE-API-REFERENCE.md](./COMPLETE-API-REFERENCE.md)) was cross-referenced against every `api(...)`, `fetch(...)`, `fetchWithTimeout(...)`, `downloadWithAuth(...)`, `upload(...)`, `questionBankApi.*`, `navigator.sendBeacon(...)`, `socket.io-client`, and LiveKit SDK call site across `apps/mobile/src/` and `apps/admin/src/` (and re-verified via [frontend/API-INTEGRATION.md](../frontend/API-INTEGRATION.md) and [admin/ADMIN-API-MATRIX.md](../admin/ADMIN-API-MATRIX.md)).

### Coverage Summary Across All 461 HTTP Endpoints

| Consumer Category | Route Count | % of 461 | Implementation Status & Notes |
| :--- | ---: | ---: | :--- |
| **Student Mobile (`apps/mobile`) UI-Consumed** | **93** | 20.2% | Covers Auth, Home CMS, Catalog, Store/Orders, Exams/Attempts, Tournaments, Duels (Free + Paid), Wallet/Rewards, Referrals, Notifications, Support/GDPR, Telemetry, Active Pet routes |
| **Admin SPA (`apps/admin`) UI-Consumed** | **326** | 70.7% | Covers Auth, Dashboard, Admins, Users, Taxonomy, Questions (v5 + Legacy), Import Jobs, Admin AI, Tests, Store/CMS, Tournaments, Duels/Paid Duels, Proctoring, Results, Finance, Enterprise Payments, Wallet, Support, Notifications, Config, Pet Studio, Enterprise Monitoring/Analytics/Security/Ops/Exports |
| **Admin API-Wrapper Defined (`0` UI Page Callers)** | **1** | 0.2% | `GET /v1/admin/questions/passages/:passageId` (`questionBankApi.getPassage` at `admin/lib/question-bank.ts:927`) — `BACKEND_ONLY` at UI page level |
| **Student `BACKEND_ONLY` (Zero Mobile Callers)** | **20** | 4.3% | **14** `PracticeController` (`/v1/practice/*`) + **3** `StudentAiController` (`/v1/student/ai/*`) + `GET /v1/me/missions` + `GET /v1/store/series` + `GET /v1/store/series/:slug/reviews` |
| **Admin `BACKEND_ONLY` (Zero Admin SPA Callers)** | **14** | 3.0% | Utility, diagnostic, and widget sub-endpoints listed in Section 4.3 |
| **Intentionally Disabled (`403 Forbidden`)** | **3** | 0.7% | `GET /v1/pet/collective-model`, `GET /v1/pet/psychology`, `PUT /v1/pet/psychology` (`pet.controller.ts:130,140,145`) — `IMPLEMENTED_BUT_DISABLED` |
| **Non-SPA Infrastructure / External / HTML** | **4** | 0.9% | `GET /health` (Caddy probe), `POST /v1/payments/webhooks/:provider` (Razorpay/Mock webhook), `GET /v1/proctor/evidence` (HMAC-signed `<img>`/`<audio>` URL), `GET /v1/results/verify/:code` (JSON verifier) |
| **TOTAL** | **461** | **100.0%** | **0 broken client-to-API path strings (`API-009` permissions quirk & `FE-001` missing `/practice` mobile route documented separately)** |

> **Client -> Backend Mismatches Found:**
> 1. **Dead Deep Link (`FE-001` / `LRN-001`):** `apps/api/src/pet/pet.service.ts:2731-2829` emits `/practice?mode=...` and `/practice?sessionId=...` actions in `GET /v1/pet/context`, which `apps/mobile/src/pet/PetProvider.tsx:3753` routes into Expo Router `+not-found.tsx` because `apps/mobile/src/app/practice*` does not exist and none of the 14 `/v1/practice/*` endpoints are called.
> 2. **Dead Admin WebSocket Hook (`API-008`):** `apps/admin/src/hooks/useWebSocket.ts` wraps native browser `WebSocket` / `EventSource` targeting `/ws`, which has **no matching backend gateway** (`apps/api` mounts only Socket.IO `/duels` and `/proctor`), and zero pages import `useWebSocket.ts`.

---

## 2. Student App Page & Library -> Backend Controller Matrix (`apps/mobile/src/`)

| Student Surface (`apps/mobile/src/`) | HTTP / Realtime Call(s) | Controller (`apps/api/src/`) | Service(s) / Models |
| :--- | :--- | :--- | :--- |
| **`lib/session.tsx`, `lib/api.ts`** | `GET /v1/app/config`, `POST /v1/auth/{login,register,firebase,refresh,logout}`, `GET /v1/me`, `PATCH /v1/me/{onboarding,preferences}` | `PublicConfigController`, `AuthController`, `MeController` | `AppConfigService`, `AuthService`, `ReferralService` (`User`, `RefreshToken`) |
| **`app/(tabs)/home.tsx`** | `GET /v1/home`, `GET /v1/tournaments`, `GET /v1/duels/me`, `GET /v1/duels/paid` (plus Pet/Rewards child widgets) | `HomeController`, `TournamentsController`, `DuelsController` | `CmsService`, `TournamentsService`, `DuelsService`, `PaidDuelsService` |
| **`app/(tabs)/store.tsx`** | `GET /v1/store/marketplace`, `GET /v1/store/browse`, `GET /v1/catalog/exams`, `POST /v1/store/series/:slug/bookmark` | `StudentController`, `CatalogController` | `StoreService`, `CatalogService` (`TestSeries`, `StoreCollection`, `DiscountEvent`) |
| **`app/series/[slug].tsx`** | `GET /v1/store/series/:slug`, `POST /v1/store/series/:slug/view`, `POST .../bookmark`, `GET .../quote`, `POST .../purchase`, `POST .../reviews` | `StudentController` | `StoreService`, `PaymentsService` (`SeriesEnrollment`, `Order`, `Coupon`) |
| **`app/(tabs)/tests.tsx` & `TestCard.tsx`** | `GET /v1/me/tournaments`, `GET /v1/me/series`, `GET /v1/me/attempts`, `POST /v1/tests/:id/attempts` | `StudentController` | `AttemptsService`, `StoreService`, `TournamentsService` |
| **`app/(tabs)/arena.tsx`, `DuelHub.tsx`, `CoinDuels.tsx`** | `GET /v1/catalog/exams`, `GET /v1/tournaments`, `GET /v1/duels/{me,history,leaderboard,challenge,paid}`, `POST /v1/duels/paid/offers/:id/join` | `CatalogController`, `TournamentsController`, `DuelsController` | `DuelsService`, `PaidDuelsService`, `TournamentsService` |
| **`app/duels/play.tsx` & `lib/duelSocket.ts`** | WS `/duels` (`challenge:{wait,join}`, `queue:{join,leave}`, `duel:{state,answer,forfeit}`, `rematch:{request,decline}`), `POST /v1/duels/paid/rooms/:id/leave` | `DuelsGateway`, `DuelsController` | `DuelsService`, `PaidDuelsService`, `RedisIoAdapter` |
| **`app/tournament/[slug]/*` & `TournamentActions.tsx`** | `GET /v1/tournaments/:slug`, `GET .../me`, `POST .../{register,cancel,attempt}`, `GET .../results` | `TournamentsController`, `StudentController` | `TournamentsService`, `AttemptsService`, `ResultsService`, `PaymentsService` |
| **`app/exam/check.tsx` & `lib/proctor/*`** | `GET /v1/proctor/netcheck`, `POST /v1/proctor/attest/challenge`, `POST /v1/proctor/preflight`, `POST /v1/tests/:id/attempts`, `POST /v1/tournaments/:slug/attempt` | `ProctorController`, `StudentController` | `ProctoringService`, `AttestationService`, `LiveKitService`, `AttemptsService` |
| **`app/exam/[attemptId].tsx` & `useProctoring*.ts`** | `GET /v1/attempts/:id`, `POST .../{begin,events,submit}`, `PUT .../answers`, `POST /v1/proctor/attempts/:id/{flags,snapshot,reattest}`, `GET .../live-token`, WS `/proctor` (`hb`), LiveKit SFU | `StudentController`, `ProctorController`, `ProctoringGateway` | `AttemptsService`, `ScoringService`, `ProctoringService`, `LiveKitService`, `PrivateStorageService` |
| **`app/result/[attemptId].tsx`, `analysis.tsx`, `mistakes.tsx`** | `GET /v1/attempts/:id/result`, `GET /v1/me/analytics`, `GET /v1/me/mistakes` | `StudentController` | `ResultsService`, `AttemptsService` (`Attempt`, `AttemptAnswer`) |
| **`components/Checkout.tsx` & `app/orders/*`** | `GET /v1/me/orders`, `GET /v1/me/orders/:id`, `POST /v1/payments/mock/:orderId/pay`, `POST /v1/payments/razorpay/verify`, Razorpay WebView `GET /payment-return` | `StudentController`, `PublicController` | `PaymentsService`, `RazorpayProvider` / `MockProvider` |
| **`components/Wallet.tsx`, `RewardsCard.tsx`, `app/wallet/*`** | `GET /v1/wallet`, `/wallet/{transactions,packs,rewards,redemptions}`, `POST /v1/wallet/{topup,redeem,redemptions/:id/cancel}`, `GET /v1/me/coin-rewards`, `POST .../daily/claim` | `WalletController`, `StudentController` | `WalletService`, `PaymentsService`, `EngagementService` |
| **`app/wallet/referral.tsx` & `app/join.tsx`** | `GET /v1/referral/stats`, `POST /v1/referral/claim`, `GET /join?ref=` (web share target) | `ReferralController`, `PublicController` | `ReferralService` |
| **`app/notifications.tsx`, `notification-settings.tsx`, `lib/push.ts`** | `GET|POST /v1/me/notifications*`, `GET|PUT /v1/me/notification-settings`, `POST /v1/me/devices*`, `POST /v1/me/notifications/opened` | `StudentController`, `MeNotificationsController` | `NotificationsService` |
| **`app/support/*`, `app/privacy.tsx`, `app/settings.tsx`** | `GET /v1/support/faqs`, `GET|POST /v1/me/tickets*`, `GET /v1/me/export`, `POST /v1/me/delete-request`, `PATCH /v1/me/preferences` | `SupportController`, `MeController` | `SupportService` (`Ticket`, `Faq`, `DeletionRequest`) |
| **`app/(tabs)/profile.tsx` & `app/onboarding.tsx`** | `GET /v1/me/analytics`, `GET /v1/catalog/exams`, `PATCH /v1/me/onboarding` | `StudentController`, `CatalogController`, `MeController` | `AuthService`, `CatalogService`, `ResultsService` |
| **`pet/PetProvider.tsx` & `collectiveLearning.ts`** | `GET /v1/pet/{me,context}`, `PUT /v1/pet/{preferences,history}`, `POST /v1/pet/{events,delivery,analytics/batch}` | `PetController` | `PetService` (`PetPreference`, `PetEvent`, `CollectiveLearningModel`) |
| **`lib/telemetry.ts`** | `POST /v1/telemetry/events` (`fetch` + `navigator.sendBeacon`) | `TelemetryController` | `TelemetryService` (`ClientTelemetrySession`, `ClientTelemetryEvent`) |

---

## 3. Admin SPA Pages & Wrappers -> Backend Controller Matrix (`apps/admin/src/`)

| Admin Route / Page (`apps/admin/src/`) | API Prefix / Controllers Called | Call Sites & Notes |
| :--- | :--- | :--- |
| **`Login.tsx` & `lib/api.ts`** | `/v1/admin/auth/{login,refresh,logout}`, `POST /v1/admin/client-telemetry` | All protected routes auto-refresh JWT on `401` |
| **`Dashboard.tsx`** | `GET /v1/admin/dashboard` (`AdminController`) | Executive KPIs, active counts & security status alert |
| **`Admins.tsx`** | `/v1/admin/admins*` (`AdminController`) | Role CRUD & activation |
| **`Users.tsx` & `UserIntelligence.tsx`** | `/v1/admin/users*` (`AdminController`), `/v1/admin/enterprise/analytics/*` (`EnterpriseAnalyticsController`), `/v1/admin/proctor/flags` | Full student inspection, session replay, cohorts, heatmaps, funnels |
| **`Taxonomy.tsx` & `lib/question-bank.ts`** | `/v1/admin/taxonomy/*` (`AdminTaxonomyController`), `GET /v1/catalog/exams/:slug/syllabus` | Full exam/subject/chapter/topic/subtopic & `ExamSyllabusNode` tree CRUD |
| **`Questions.tsx`, `QuestionEditor.tsx`, `QuestionQueues.tsx`, `QuestionEnrichment.tsx`, `QuestionAnalytics.tsx`** | `/v1/admin/questions/*` (`AdminQuestionsController`), `/v1/admin/ai/*` (`AdminAiController`) | 22-filter search, passages, duplicates, error reports, translations, batch AI |
| **`Import.tsx`** | `/v1/admin/import-jobs/*` (`ImportJobsController`), `/v1/admin/questions/import/*` (`AdminQuestionsController`), `GET /v1/admin/questions/summary` | Supports both v5 staged `ImportJob` flow and legacy CSV/JSON batch import |
| **`Tests.tsx`, `TestEditor.tsx`, `AiQuestionGeneratorModal.tsx`** | `/v1/admin/tests/*` (`AdminTestsController`), `/v1/admin/ai/generate-questions`, `/v1/admin/questions` | Auto-assemble tests, AI generation, publish checks |
| **`Store.tsx` & `Cms.tsx`** | `/v1/admin/store/*` (`AdminStoreController`), `/v1/admin/cms/*` (`AdminCmsController`), `/v1/admin/tests`, `/v1/admin/tournaments`, `/v1/admin/config` | Series merchandising, coupons, discount events, CMS banners/sections |
| **`Tournaments.tsx` & `TournamentEditor.tsx`** | `/v1/admin/tournaments/*` (`AdminTournamentsController`), `/v1/admin/tests` | Lifecycle FSM transitions, prize pools, proctor policies |
| **`Duels.tsx` & `PaidDuels.tsx` & `PaidBotControls.tsx`** | `/v1/admin/duels/*` (`AdminDuelsController`), `/v1/admin/paid-duels/*` (`AdminPaidDuelsController`), `/v1/admin/config` | Note: `PaidDuels` is embedded inside `Duels.tsx` (no standalone `<Route>` -> `ADM-004`) |
| **`Proctoring.tsx` & `LiveProctorVideo.tsx`** | `/v1/admin/proctor/*` (`AdminProctorController`), `GET /v1/proctor/evidence` (signed URLs) | LiveKit monitoring, screenshots, flag triage, reinstate/disqualify, device bans |
| **`Results.tsx`** | `/v1/admin/results/*` (`AdminResultsController`), `GET /verify/:code` (`PublicController`) | Generate rankings, adjust scores, finalize & trigger prize payouts |
| **`Finance.tsx` & `PaymentOperations.tsx`** | `/v1/admin/finance/*` (`AdminFinanceController`), `/v1/admin/enterprise/payments/*` (`EnterprisePaymentsController`) | Orders, refunds, double-entry ledger, webhooks, settlements, chargebacks, PCI |
| **`Wallet.tsx`** | `/v1/admin/wallet/*` (`AdminWalletController`), `GET /v1/referral/admin/stats`, `GET /v1/admin/users` | Packs, rewards, voucher codes, redemptions CSV, manual adjust/freeze |
| **`Support.tsx` & `Notifications.tsx`** | `/v1/admin/support/*` (`AdminSupportController`), `/v1/admin/notifications/*` (`AdminNotificationsController`) | Tickets, GDPR delete, FAQs, push campaigns/templates/deliveries |
| **`Settings.tsx`** | `/v1/admin/config/*` (`AdminConfigController`) | Versioned AppConfig editor, dry-run preview & restore across 19 keys |
| **`PetStudio.tsx` & `PetStudioPanels.tsx`** | `/v1/admin/pet/*` (`AdminPetController`), `/v1/admin/config/*` | Pet Studio tuning, simulation, collective model retrain & kill switch |
| **`ApiMonitoring.tsx` & `BusinessIntelligence.tsx`** | `/v1/admin/enterprise/monitoring/*`, `/v1/admin/enterprise/analytics/*`, `/v1/admin/enterprise/incidents/experiments`, `/v1/admin/pet/analytics` | Live APM telemetry, SLOs, custom dashboards, BI & A/B experiments |
| **`IncidentResponse.tsx` & `DataExport.tsx` & `SecurityDashboard.tsx` & `Audit.tsx`** | `/v1/admin/enterprise/incidents/*`, `/v1/admin/enterprise/exports/*`, `/v1/admin/enterprise/security/*`, `/v1/admin/audit` | Runbooks, maintenance windows, alerts, GDPR/scheduled exports, WAF/IP/fraud/coin verify |

---

## 4. Complete Catalog of Unconsumed & Disabled Endpoints (`38` Endpoints + `4` Infra)

Every HTTP endpoint on the backend with **zero interactive UI page callers** is accounted for below:

### 4.1 Student Endpoints With Zero Frontend Callers (`BACKEND_ONLY` — `20`)

| # | Method | Route | Source Location | Reason / Verification Status |
| :--- | :--- | :--- | :--- | :--- |
| 1–14 | All 14 | `/v1/practice/{browse, for-you, questions, library, bookmarks/:questionId (POST/DELETE), questions/:questionId/report, questions/:id/related, exams/:examId/intelligence, sessions, sessions/:id, sessions/:id/hint, sessions/:id/answer, sessions/:id/complete}` | `apps/api/src/practice/practice.controller.ts:77-199` | Complete adaptive Question Bank practice engine (`BACKEND_ONLY`); mobile Practice screen never built (`FE-001`, `LRN-001`) |
| 15–17 | All 3 | `POST /v1/student/ai/{explain/:questionId, hint/:questionId, page-guide}` | `apps/api/src/ai/ai.controller.ts:391,418,442` | Student AI tutor & guide routes (`BACKEND_ONLY`); tested in Jest (`security-enterprise.spec.ts`), unconsumed by mobile |
| 18 | `GET` | `/v1/me/missions` | `apps/api/src/student.controller.ts:279` | Returns `EngagementService.missions(userId)` (`BACKEND_ONLY`); home tab uses `/v1/home` + `RewardsCard` instead |
| 19 | `GET` | `/v1/store/series` | `apps/api/src/student.controller.ts:91` | Legacy list endpoint (`BACKEND_ONLY`); superseded in mobile by `/v1/store/marketplace` and `/v1/store/browse` |
| 20 | `GET` | `/v1/store/series/:slug/reviews` | `apps/api/src/student.controller.ts:113` | `BACKEND_ONLY`; `series/[slug].tsx` reads embedded reviews from `GET /v1/store/series/:slug` and only POSTs reviews |

### 4.2 Intentionally Disabled Endpoints (`IMPLEMENTED_BUT_DISABLED` — `3`)

| # | Method | Route | Source Location | Reason / Behavior |
| :--- | :--- | :--- | :--- | :--- |
| 21–23 | `GET`, `GET`, `PUT` | `/v1/pet/collective-model`, `/v1/pet/psychology`, `/v1/pet/psychology` | `apps/api/src/pet/pet.controller.ts:130,140,145` | Always throw `403 ForbiddenException` (`collectiveLearning.ts:205` & `psychologyProfiler.ts:744` keep psychological profiling strictly local to student device) |

### 4.3 Admin Endpoints Without Active UI Page Callers (`14` Zero-Caller + `1` Wrapper-Only)

| # | Method | Route | Source Location | Notes |
| :--- | :--- | :--- | :--- | :--- |
| 24 | `GET` | `/v1/admin/auth/me` | `admin.controller.ts:126` | Session bootstrap uses login/refresh response directly |
| 25 | `GET` | `/v1/admin/taxonomy/topics` | `catalog.controller.ts:593` | UI uses `/v1/admin/taxonomy/tree` instead |
| 26 | `DELETE` | `/v1/admin/enterprise/monitoring/dashboards/:id` | `enterprise.controller.ts:126` | `ApiMonitoring.tsx` supports creating dashboards & deleting widgets, not deleting dashboards |
| 27 | `GET` | `/v1/admin/enterprise/monitoring/widgets` | `enterprise.controller.ts:143` | UI reads nested widgets inside `GET .../dashboards` |
| 28 | `PATCH` | `/v1/admin/enterprise/monitoring/widgets/:id` | `enterprise.controller.ts:175` | Widget editing in place not exposed in `ApiMonitoring.tsx` |
| 29 | `PATCH` | `/v1/admin/enterprise/incidents/runbooks/:id` | `enterprise-operations.controller.ts:192` | `IncidentResponse.tsx` only creates & deletes runbooks |
| 30 | `GET` | `/v1/admin/ai/models` | `ai.controller.ts:125` | Model selection hardcoded/configured via `AppConfig` `ai.settings` |
| 31 | `POST` | `/v1/admin/ai/proctoring-summary` | `ai.controller.ts:193` | `Proctoring.tsx` does not surface the AI narrative button |
| 32 | `GET` | `/v1/admin/notifications/jobs` | `notifications.controller.ts:183` | `Notifications.tsx` reads `/deliveries` and `/status` instead of raw `PushJob` outbox rows |
| 33 | `POST` | `/v1/admin/proctor/analysis/tournaments/:tournamentId` | `proctoring.controller.ts:198` | `Proctoring.tsx` calls per-session `/analyse`, not tournament-wide collusion batch |
| 34 | `GET` | `/v1/admin/proctor/live/status` | `proctoring.controller.ts:268` | LiveKit status comes embedded inside `/overview` |
| 35 | `POST` | `/v1/admin/proctor/retention/run` | `proctoring.controller.ts:274` | Manual proctoring file purge endpoint unused by UI |
| 36 | `DELETE` | `/v1/admin/wallet/packs/:id` | `wallet.controller.ts:153` | `Wallet.tsx` toggles `active: false` via PUT rather than deleting packs |
| 37 | `GET` | `/v1/admin/wallet/transactions` | `wallet.controller.ts:296` | `Wallet.tsx` inspects transactions per-user via `/users/:userId` |
| 38 | `GET` | `/v1/admin/questions/passages/:passageId` | `questions.controller.ts:333` | Defined on `questionBankApi.getPassage` (`admin/lib/question-bank.ts:927`) but unused by any React page |

---

## 5. Related Documents

- [COMPLETE-API-REFERENCE.md](./COMPLETE-API-REFERENCE.md)
- [FRONTEND/API-INTEGRATION.md](../frontend/API-INTEGRATION.md)
- [ADMIN/ADMIN-API-MATRIX.md](../admin/ADMIN-API-MATRIX.md)
- [WEBSOCKET-EVENTS.md](./WEBSOCKET-EVENTS.md)
- [WEBHOOKS.md](./WEBHOOKS.md)
