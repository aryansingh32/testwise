# Master Admin-to-Runtime Control Trace Matrix

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present; investigation strictly read-only on application code)

---

## 1. Scope & Investigation Methodology

This matrix traces every administrative setting, feature flag, security policy, operational control, storefront configuration, content workflow, and competition rule end-to-end along the execution chain:

`Admin UI Control -> Client Transport / Validation -> Admin API Controller & Guard -> Persistence / Cache -> Runtime Consumer (API Service / Worker / Mobile) -> Actual Student-Visible Effect`

Every control where saved state is **ignored, partially overridden, manual-only without expected automation, broken, or stubbed** is explicitly flagged using the canonical status tags.

---

## 2. Source Files Cross-Referenced

- `packages/shared/src/config.ts` (`1-691`, all 25 `AppConfig` keys)
- `packages/shared/src/permissions.ts` (`1-81`, 9 roles × 36 permissions)
- `apps/api/src/app-config/app-config.service.ts` (`1-311`), `apps/admin/src/pages/Settings.tsx` (`1-754`), `apps/admin/src/pages/Cms.tsx` (`1-405`), `apps/api/src/cms/cms.controller.ts` (`1-304`)
- `apps/api/src/admin/{admin.controller.ts,admin-ops.controller.ts,enterprise.controller.ts,enterprise-analytics.controller.ts,enterprise-security.controller.ts,enterprise-operations.controller.ts,enterprise-exports.controller.ts,enterprise-payments.controller.ts,security-enforcer.middleware.ts,request-monitor.ts}`
- `apps/api/src/admin/services/monitoring.service.ts` (`1-1033`)
- Domain consumers: `payments.service.ts`, `providers.ts`, `wallet.service.ts`, `referral.service.ts`, `store.service.ts`, `tests.service.ts`, `questions.service.ts`, `ai.service.ts`, `ai-enrichment.service.ts`, `duels.gateway.ts`, `duels.service.ts`, `proctoring.controller.ts`, `notifications.service.ts`, `campaigns.service.ts`, `scheduler.service.ts`, `push.worker.ts`, `telemetry.service.ts`
- Mobile consumers: `apps/mobile/src/app/{_layout.tsx,(tabs)/_layout.tsx,...}` (`rg` verified across `apps/mobile/src/`)

---

## 3. Part I — `AppConfig` Registry (All 25 Keys) Traceability

| Config Key | Admin Editor(s) | Validation & Persistence | Public Exposure (`/v1/app/config`) | Active Runtime Consumers | Ignored / Partial Sub-Fields & Student Effect | Status | Conf. |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| `pet.published` | `PetStudioPage` (`/pet-studio`) | Zod `petConfigSchema` + `AppConfig` advisory lock + Redis `'config:changed'` | Yes (`SERVER_ONLY` strips rules/experiments) | `PetService`, mobile `PetProvider` | *(Deep internals owned by Pet agent)* | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `pet.draft` | `PetStudioPage` (`/pet-studio`) | Zod `petConfigSchema` + `AppConfig` | No | `AdminPetController.simulate`, `EnterpriseOperationsController.experiments` | Staging config only | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `auth.methods` | `SettingsPage` (`/settings#auth.methods`) | Zod + `AppConfig` | Yes | `AuthService:55`, mobile `AuthForm.tsx:18`, `phone.tsx:60` | Disables email/Google/phone OTP login & UI tabs in real time | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `payments.gateway` | `SettingsPage` (`SecretInput` masks key/webhook secrets as `'••••••••'`) | Zod + `PaymentsService` `registerValidator` (`:68-76`) + `preserveMaskedSecrets` | No | `PaymentsService:68-108, 265`, `RazorpayProvider`, `MockProvider` | **`upiEnabled`, `cardsEnabled`, `netbankingEnabled`** have **zero** runtime consumers (`ADM-009`). `PaytmProvider` throws unimplemented (`providers.ts:303-320`). | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| `policy.money` | `SettingsPage` | Zod + `AppConfig` | Yes | `TournamentsService`, `RegistrationsService`, `WalletService:442, 490`, mobile `arena.tsx` | Controls paid entries, cash rewards & entry-funded prizes (`UPI_CASH` rewards hidden when off) | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `policy.age` | `SettingsPage` | Zod + `AppConfig` | Yes | `AuthService`, `RegistrationsService`, `ResultsService`, `WalletService`, `ProctoringService`, mobile `onboarding.tsx` | **`minorHideRealName`** has **zero** runtime consumers (`results.policy.hideMinorNames` is used instead, `ADM-009`). | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| `app.status` | `SettingsPage` | Zod + `AppConfig` | Yes | Mobile root `_layout.tsx:111-134` | Shows maintenance / upgrade gate in mobile app, **but API HTTP endpoints are NOT blocked** by `app.status.maintenanceMode` (use `MaintenanceWindow` in `/maintenance` for API 503). | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `features.flags` | `SettingsPage` | Zod + `AppConfig` | Yes | `HomeController:190-194`, `DuelsService`, `PaidDuelsService`, `MissionsService`, mobile `(tabs)/_layout.tsx`, `home.tsx`, `arena.tsx` | **`hindiContent`** has **zero** runtime consumers (`ADM-009`). Other flags hide tabs, Home sections & Arena features. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| `duels.bots` | `SettingsPage` & `PaidBotControls` (`/duels`) | Zod + `GET/PATCH /v1/admin/duels/bot-config` (merges partial updates) | No | `DuelsGateway:282, 424, 498, 597-635`, `PaidDuelsService` | **`knowsAnswers`** is overridden/hardcoded `true` for **`PAID` duels** (`duels.gateway.ts:607`); free duels honor it. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| `exam.integrity` | `SettingsPage` | Zod + `AppConfig` | Yes | `AttemptsService:231,392,417,501,573`, `TournamentsService:152`, mobile `exam/[attemptId].tsx` | All 8 fields (grace period, autosave, background limit, screenshot lock, camera/mic thresholds) enforced | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `results.policy` | `SettingsPage` | Zod + `AppConfig` | Yes | `AttemptsService`, `PracticeService`, `ResultsService`, `RegistrationsService`, `TournamentsService`, `DuelsService` | Enforces multi-select scoring, live leaderboard, appeal window, minor redaction | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `payments.policy` | `SettingsPage` | Zod + `AppConfig` | No | `PaymentsService:170,462,568`, `WalletService:647`, `RegistrationsService` | Enforces order expiry, fee % ledger booking, dual-approval threshold (`refund` & `UPI_CASH`), paid cancel & waitlist | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `gamification.xp` | `SettingsPage` | Zod + `AppConfig` | Yes | `AuthService`, `AttemptsService`, `PracticeService`, `RegistrationsService`, `ResultsService`, `HomeController` | All XP award values live | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `gamification.missions` | `SettingsPage` | Zod + `AppConfig` | Yes | `MissionsService` (`engagement.services.ts:49`), mobile Home | Daily mission goals & rewards live | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `legal.links` | `SettingsPage` | Zod + `AppConfig` | Yes | Mobile `AuthForm.tsx:162-166` | Displays Terms & Privacy links when valid HTTPS URLs | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `support.contact` | `SettingsPage` | Zod + `AppConfig` | Yes | `StudentController:342` (`ticketsEnabled`), mobile `AuthForm.tsx:134`, `support/index.tsx:37` | Enables/disables student ticket submission & support links | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `duels.settings` | `SettingsPage` | Zod + `AppConfig` | Yes (`xpFromBotDuels` stripped) | `DuelsService`, `DuelsGateway`, mobile `DuelHub.tsx:115` | Controls duel eligibility, timers & XP | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `notifications.schedule` | `SettingsPage` | Zod + `AppConfig` | No | `NotificationScheduler:68-77`, `PushWorker:67` | All 10 timing, quiet hour (IST), and daily promo-cap fields enforced | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `wallet.settings` | `SettingsPage` | Zod + `AppConfig` | Yes | `WalletService`, `PaymentsService`, `ResultsService`, `DuelsService`, `ReferralService`, `GameCoinsService`, mobile Wallet/Store | **`topUpCoinsPerRupee`** & **`withdrawalCoinValuePaise`** have **zero** consumers (`coinValuePaise` used exclusively, `ADM-009`). Note: `automaticCoinGrantsEnabled` also gates CoinPack bonuses & Referral bonuses/commissions (`ADM-019`). | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| `referral.settings` | `SettingsPage` | Zod + `AppConfig` | Yes | `AuthService`, `ReferralService`, `WalletService`, `PetService`, mobile Wallet/Profile | Enforces signup bonuses & 3-tier withdrawal commissions (provided `automaticCoinGrantsEnabled=true`) | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `crm.copy` | `SettingsPage` | Zod + `AppConfig` | Yes | Mobile `wallet/index.tsx:57`, `wallet/referral.tsx:137-139` | **`crm.copy.home` (`bannerTitle`, `bannerSubtitle`)** & **`crm.copy.store` (`heroTitle`, `heroSubtitle`)** have **zero** runtime consumers (`ADM-009`). Only `wallet.redeemNotice` & `referral.*` render. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| `duels.paid` | `SettingsPage` & `PaidBotControls` (`/duels`) | Zod + `PUT /v1/admin/config/duels.paid` | Yes | `PaidDuelsService`, `DuelsGateway`, mobile `arena.tsx`, `CoinDuels.tsx` | All limits, adult checks & escrow source rules enforced | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `gamification.coins` | `SettingsPage` | Zod + `AppConfig` | Yes | `GameCoinsService`, `XpService`, mobile `home.tsx`, `CoinTools.tsx`, `RewardsCard.tsx` | Daily login streak coins & mini-game rewards live | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `proctoring.policy` | `SettingsPage` | Zod + `AppConfig` | Yes (`SERVER_ONLY` anti-cheat fields stripped) | `AttemptsService`, `ProctoringService`, `AnswerAnalysisService`, `AttestationService`, mobile `useProctoring`, `check.tsx` | Full device attestation, signal thresholds & auto-termination enforced | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `ai.settings` | `SettingsPage` | Zod + `AppConfig` | No | `AiService:41-47, 104-120`, `StudentAiController`, `AdminAiController` | **`provider` (`'coarena' \| 'openai' \| 'anthropic'`)** is **ignored** (`AiService` always calls Coarena OpenAI-compatible URL; `anthropicBaseUrl` is dead, `ADM-014`). `AiEnrichmentService.translateQuestionToHindi` also logs `process.env.COARENA_MODEL` instead of `ai.settings.model`. | `PARTIALLY_IMPLEMENTED` | `HIGH` |

---

## 4. Part II — Operational Controls, Workflows & Modules Flagged as Dead / Partial / Broken / Manual-Only

| Finding ID | Control / Feature | Admin Page & Location | Backend Handler & Persistence | Runtime Gap / Actual Student Effect | Status | Conf. |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| **`ADM-001`** | User Intelligence Navigation | `Layout.tsx:159, 168` (`UserIntelligence.tsx`) | `EnterpriseAnalyticsController` (`ANALYTICS_READ`) | Regex `/^\/users(\/\|$)/` (`users.read`) matches `/users/intelligence` before index 17 (`analytics.read`), blocking `INCIDENT_COMMANDER` on UI despite backend allowing it. | `BROKEN` | `HIGH` |
| **`ADM-002`** | Open Error Reports KPI Link | `Questions.tsx:1132` -> `QuestionQueues.tsx:86-89` | N/A (client URL `?tab=errors`) | `parseQueueTab` recognizes only `'duplicates' \| 'reports'`, silently redirecting `?tab=errors` to `'verification'`. | `BROKEN` | `HIGH` |
| **`ADM-003`** | Generic `useWebSocket` / SSE Hook | `apps/admin/src/hooks/useWebSocket.ts:1-180` | None | Zero callers anywhere in `apps/admin/src/` (Proctoring uses `socket.io-client`). | `PRESENT_BUT_UNREACHABLE` | `HIGH` |
| **`ADM-004`** | `PaidDuels.tsx` Route vs Component | `apps/admin/src/pages/PaidDuels.tsx:1-158` | `AdminPaidDuelsController` | Not declared in `main.tsx`; mounted as child tab inside `/duels` (`Duels.tsx:8, 90`). Fully functional there. | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| **`ADM-005`** | Custom Monitoring Dashboards & Widgets | `ApiMonitoring.tsx:308-344, 865-1086` | `EnterpriseMonitoringController` + `DashboardWidget` | Saves `type`, `query`, `position` to Postgres, but renders only raw literal `w.query` text with **no query execution engine**. `DELETE /dashboards/:id` and `PATCH /widgets/:id` lack UI controls. | `STUB_OR_PLACEHOLDER` | `HIGH` |
| **`ADM-006`** | API Monitoring `Top Error Messages` | `ApiMonitoring.tsx:524-645` | `request-monitor.ts:31`; `monitoring.service.ts:107, 246-249` | `RequestLog.responseBody` is persisted as `null`, yet `getErrorRate` parses `log.responseBody.message`; table always empty. | `BROKEN` | `HIGH` |
| **`ADM-007`** | Business Intelligence Cross-Perm | `BusinessIntelligence.tsx:143, 169` | `EnterpriseMonitoringController` (`MONITORING_READ`), `AdminPetController` (`CONFIG_READ`) | Page requires `analytics.read`, causing `403 Forbidden` for `DATA_OFFICER` / `FRAUD` on Revenue/Users & Experiments, and `SECURITY` / `INCIDENT_COMMANDER` on Experiments. | `BROKEN` | `HIGH` |
| **`ADM-008`** | Dashboard Payload Over-Exposure | `Dashboard.tsx:57-131` | `AdminController.dashboard` (`DASHBOARD_VIEW`) | Returns revenue, pending refunds, tickets & proctor flags to all 9 roles regardless of domain permissions. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-010`** | `TournamentEditor` `requiresVerifiedEmail` | `TournamentEditor.tsx:34, 52, 69, 87` & `AudiencePicker.tsx` | `AdminTournamentsController` | Tracked in state & DTO payload, **no UI toggle/checkbox exists** to enable or edit it. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-011`** | `Permission.ANALYTICS_WRITE` | `packages/shared/src/permissions.ts:30` | Zero `@RequirePermission(ANALYTICS_WRITE)` decorators | Defined and assigned to `SUPER_ADMIN` (`ALL`), never checked by UI or API. | `CONFIGURED_BUT_NOT_CONSUMED` | `HIGH` |
| **`ADM-012`** | `QuestionEditor` Hindi Blocks & Edit Assets | `QuestionEditor.tsx:911-996, 2830` | `QuestionsService.syncExtendedRelations` | (a) `hiContentBlocks`/`hiSolutionBlocks` silently dropped if plain `textHi` is blank; (b) `assets[]` SHA-256 records sent only on initial create (`isNew`); (c) client Zod skips `adminQuestionExtrasSchema`. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-013`** | Test Paper Publication Gate Bypass | `TestEditor.tsx:307`; `TestsService.setStatus:115` | `Test` / `TestQuestion` (`status: PUBLISHED`) | `QuestionPicker` and `TestsService.setStatus('PUBLISHED')` check only `question.status === 'APPROVED'`, ignoring `publishEligible` (`contentVerified && licenceStatus in {CLEARED, OWNED}`). | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-015`** | Store `RECENTLY_VIEWED` & `subtitleHi` | `Store.tsx:482-497` | `StoreService.marketplace:884-886` | `RECENTLY_VIEWED` forces `layoutVariant: 'CAROUSEL'` and caps `maxItems <= 10`, overriding admin section settings; `StoreSection.subtitleHi` has no UI editor. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-017`** | Dual Disjoint Refund Models | `PaymentOperations.tsx:944-1032` vs `Finance.tsx:152-216` | `EnterprisePaymentsController` (`RefundWorkflow`) vs `AdminFinanceController` (`Refund`) | `RefundWorkflow` has no runtime producer, lacks dual-approver segregation, and sets `status='completed'` with fake `wf_ref_*` when `linkedOrder.status !== 'PAID'`. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-018`** | Payment Ops Telemetry & Producers | `PaymentOperations.tsx:664-942` | `EnterprisePaymentsController:31-179` | `providers/health` hardcodes `45ms` latency & ₹10L/₹1L limits (`MOCK`/`PAYTM` -> `bank_transfer`); `Settlement` & `Chargeback` have **no Razorpay webhook/sync producers** anywhere in `apps/api/src/`. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-020`** | Security Threat Map Coordinates | `SecurityDashboard.tsx:476-478` + `ThreatMap.tsx` | `EnterpriseSecurityController.live:476-489` | Hardcodes all IP bursts to Mumbai (`19.076, 72.8777`) and fraud alerts to Delhi (`28.6139, 77.209`); no GeoIP resolution. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-021`** | Dynamic Rate Limit Scope Key | `SecurityDashboard.tsx:1141-1149` | `SecurityEnforcerMiddleware:190` | `'user'` & `'composite'` scopes fall back to IP matching (`device` or `ip` only). | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-022`** | WAF `target`, `severity` & `action` | `SecurityDashboard.tsx:1184-1255` | `EnterpriseSecurityController:197` + `SecurityEnforcerMiddleware:174-182` | `target` & `severity` saved only inside `description` text; middleware matches against merged URI+UA+Body; `challenge` & `rate_limit` only log (`block` only actually blocks); 3s per-replica cache. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-023`** | Scheduled Maintenance Windows | `IncidentResponse.tsx:779-913` | `EnterpriseOperationsController` + `SecurityEnforcerMiddleware:143-157` | Active windows block public APIs (`503`), **but zero cron activates `'scheduled'` windows at `scheduledStart`**; `affectedServices` & `notificationSent` are informational only. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-024`** | Alert Rules & Runbook Automation | `IncidentResponse.tsx:702-1000` | `EnterpriseOperationsController:173-474` | Zero cron evaluates `AlertRule` (`Evaluate Now` manual trigger only, ignores `windowMinutes`, never sends `notificationChannels`); `Runbook.autoExecute` & `triggerConditions` have no automation engine. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-025`** | Data Export Formats & Labels | `DataExport.tsx:122-130, 548-705` | `EnterpriseExportsController:47-55, 116-153` | `'financial'` (*"Financial Ledger"*) exports `Order` rows instead of `LedgerEntry`; `'full_backup'` (*"Platform Snapshot"*) exports 1 summary count row; CSV lacks formula escaping. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-026`** | Scheduled Export Cron & Destinations | `DataExport.tsx:822-915, 1237-1246` | `EnterpriseExportsController:366-390` | Zero background cron runs `ScheduledExport`; manual `Run All Due Now` runs all enabled jobs ignoring `nextRun`, and always writes locally (ignores `s3`/`gcs` destination). | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-027`** | Data Retention Cron & Sub-Fields | `DataExport.tsx:917-987, 1322-1353` | `EnterpriseExportsController:398-464` | Zero background cron enforces retention; manual run covers only `RequestLog`, `UserTelemetryEvent`, and `ExportJob`, ignoring `archiveAfterDays` and `deleteAfterDays`. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-028`** | Users / UserIntelligence Pet Metrics | `Users.tsx:163-166`; `UserIntelligence.tsx:1704, 2009` | `AdminController.getUser:403-414` + `PetAttribution` schema | UI checks `attributedRevenuePaise` / `revenuePaise` / `coinSpend` instead of `attributedGrossPaise`, `grossPaise`, and `coinAmount`. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-029`** | Session Replay Auto-Play | `UserIntelligence.tsx:224, 1592-1595` | `EnterpriseAnalyticsController.getSessionReplay` | `Step / Play` button toggles `replayPlaying`, **no `useEffect` timer advances cursor** automatically. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-030`** | User Overview Search Filters | `UserIntelligence.tsx:1853` | `EnterpriseAnalyticsController.userOverview:389-400` | UI calls `formatSearchFilters(qRow.filters)`, while API returns `meta` without `filters`. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-031`** | Audit Log Entity Filter Dropdown | `Audit.tsx:22-56` | `AdminController.auditLog:471-510` | Omits 22 audited enterprise & store entity models from filter `<Select>`. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-032`** | Backend-Only Admin Endpoints & Dead Service Methods | Multiple controllers (`ADMIN-API-MATRIX.md §6`) | 14 admin HTTP routes + `MonitoringService` | **14** backend admin routes have zero Admin UI callers (`auth/me`, `taxonomy/topics`, `ai/models`, `ai/proctoring-summary`, `proctor/analysis/tournaments/:tournamentId`, `proctor/live/status`, `proctor/retention/run`, `wallet/packs/:id` DELETE, `wallet/transactions`, `notifications/jobs`, `monitoring/dashboards/:id` DELETE, `monitoring/widgets` GET, `monitoring/widgets/:id` PATCH, `incidents/runbooks/:id` PATCH), plus 2 dead service methods (`getLatencyByEndpoint`, `checkMetricThresholds` in `MonitoringService`). | `BACKEND_ONLY` / `PRESENT_BUT_UNREACHABLE` | `HIGH` |

---

## 5. Related Documents

- [ADMIN-CONTROL-INVENTORY.md](./ADMIN-CONTROL-INVENTORY.md)
- [ADMIN-API-MATRIX.md](./ADMIN-API-MATRIX.md)
- [FEATURE-FLAGS-AND-CONFIGURATION.md](./FEATURE-FLAGS-AND-CONFIGURATION.md)
- Domain docs: [CONTENT-MANAGEMENT.md](./CONTENT-MANAGEMENT.md), [FINANCIAL-MANAGEMENT.md](./FINANCIAL-MANAGEMENT.md), [COMPETITION-MANAGEMENT.md](./COMPETITION-MANAGEMENT.md), [USER-MANAGEMENT.md](./USER-MANAGEMENT.md)
