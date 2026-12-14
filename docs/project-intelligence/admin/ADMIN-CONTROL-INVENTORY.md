# Master Admin Panel Control Inventory

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present; investigation strictly read-only on application code)

---

## 1. Quantitative Summary & Scope

| Metric | Verified Count | Evidence |
| :--- | :---: | :--- |
| Page files (`apps/admin/src/pages/*.tsx`) | **35** | 34 routed/detail modules + 1 embedded component module (`PaidDuels.tsx`) |
| Shared admin components (`apps/admin/src/components/*.tsx`) | **15** | Layout, ErrorBoundary, ui primitives, MetricWidget, MathText, QuestionContentRenderer, AiQuestionGeneratorModal, PaidBotControls, ProctorOptions, LiveProctorVideo, AudiencePicker, ThreatMap, IncidentForm, IncidentTimeline, PetStudioPanels |
| Library / Hook modules (`apps/admin/src/lib/*`, `hooks/*`) | **7** | `api.ts`, `appearance.ts`, `diagnostics.ts`, `diagnostics-react.ts`, `hooks.ts`, `question-bank.ts`, `useWebSocket.ts` (unused) |
| Declared `<Route>` entries (`apps/admin/src/main.tsx:101-148`) | **47** | `index` (`/`) + 44 named routes + `/login` redirect + `*` 404 fallback |
| Sidebar navigation entries (`apps/admin/src/components/Layout.tsx:55-129`) | **33** | Organized across 9 navigation groups |
| `AdminRole` definitions (`packages/shared/src/permissions.ts`) | **9** | `SUPER_ADMIN`, `OPERATIONS`, `CONTENT`, `FINANCE`, `FRAUD`, `SUPPORT`, `SECURITY`, `INCIDENT_COMMANDER`, `DATA_OFFICER` |
| `Permission` keys (`packages/shared/src/permissions.ts:3-42`) | **36** | 35 active + 1 unused (`ANALYTICS_WRITE`) |
| `AppConfig` keys (`packages/shared/src/config.ts`) | **25** | 23 editable in `Settings.tsx` + 2 Pet keys managed in `PetStudio.tsx` (`pet.published`, `pet.draft`) |

---

## 2. Complete Inventory of Admin Controls by Domain

### 2.1 Core Shell, Auth, Dashboards & Governance

| Page / Component | Route | Control Surface / UI Controls | Guard (`can(...)`) | Status (`Conf.`) | Doc Link |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `LoginPage` (`Login.tsx`) | Gate pre-auth / `/login` | Email, password (`bcrypt`), `Appearance` theme selector (`system\|light\|dark`) | Unauthenticated | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) | [LOGIN.md](./pages/LOGIN.md) |
| `Layout` (`Layout.tsx`) | Global shell | Collapsible sidebar (33 links), mobile drawer focus trap, appearance toggle, `Sign out`, `PageAccess` route blocker | Session active | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-001`) | [ADMIN-OVERVIEW.md](./ADMIN-OVERVIEW.md) |
| `DashboardPage` (`Dashboard.tsx`) | `/` | Refresh, 5 attention links, 5 quick-action links, 6 KPIs, Top 10 Exams chart, 5 upcoming tournaments, 5-status review cards | `dashboard.view` + item perms | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-008`) | [DASHBOARD.md](./pages/DASHBOARD.md) |
| `AdminsPage` (`Admins.tsx`) | `/admins` | Admin table, role dropdown (`confirm()`), `Enable`/`Disable` toggle (blocks self-edit), `New admin` modal (10–72B pw), Role Matrix reference | `admins.manage` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) | [ADMINS.md](./pages/ADMINS.md) |
| `AuditPage` (`Audit.tsx`) | `/audit` | Entity dropdown (33 of ~55 entities), search `q`, Pager (30/pg), `Details` JSON modal, browser session telemetry panel + JSON bundle copy | `audit.read` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-031`) | [AUDIT.md](./pages/AUDIT.md) |

### 2.2 Content, Ingestion, Taxonomy & Storefront

| Page / Component | Route | Control Surface / UI Controls | Guard (`can(...)`) | Status (`Conf.`) | Doc Link |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `TaxonomyPage` (`Taxonomy.tsx`) | `/taxonomy` | Dual tabs (`canonical`, `syllabus`), Hindi coverage strip + `Missing Hindi only`, 7 CRUD dialogs (`Subject`, `Chapter`, `Topic`, `Subtopic`, `Exam`, `ExamSubject`, recursive `SyllabusNode`), live public exam counts check | `content.read` / `content.write` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) | [TAXONOMY.md](./pages/TAXONOMY.md) |
| `QuestionsPage` (`Questions.tsx`) + `AiQuestionGeneratorModal` | `/questions` | 9-cell KPI strip (`ADM-002` errors link), 16+ URL filters, keyset+offset pagination, sticky bulk bar (`Set Licence Status`, `Bulk Classify`, `Verify Content`, `SUBMIT`/`APPROVE`/`REJECT`/`RETIRE`), `QuestionInspectorDialog`, AI batch generator modal | `content.read` / `content.write` / `content.review` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`, `ADM-002`) | [QUESTIONS.md](./pages/QUESTIONS.md) |
| `QuestionEditorPage` (`QuestionEditor.tsx`) + `QuestionContentRenderer` | `/questions/new`, `/questions/:id` | 5 `LedgerSection` blocks (taxonomy + multi-exam `classifications[]` + `PassageCreateDialog`, AI Enhance diff modal, EN/HI `ContentBlocksBuilder` + `TableBlockEditor`, 4 `NUMERIC` modes or 2–6 options w/ compact blocks, 6-tab `solutionDetails`, provenance/assets/telemetry), Review workflow (`SUBMIT`/`APPROVE`/`REJECT`/`RETIRE`/`REOPEN`), Delete modal, `RelatedQuestionsPanel`, `VersionInspectorDialog`, sticky `QuestionFullPreview` | `content.read` / `content.write` / `content.review` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-012`) | [QUESTION-EDITOR.md](./pages/QUESTION-EDITOR.md) |
| `QuestionQueuesPage` (`QuestionQueues.tsx`) | `/questions/queues` | 5-metric backlog strip, 3 tabs (`Verification Queue` inline inspector + 4-eyes approve/reject, `Duplicates & Canonical Mapping` merge/mark distinct, `Student Error Reports` triage/resolve) | `content.read` / `content.write` / `content.review` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`, `ADM-002`) | [QUESTION-QUEUES.md](./pages/QUESTION-QUEUES.md) |
| `QuestionEnrichmentPage` (`QuestionEnrichment.tsx`) | `/questions/enrichment` | 3 tabs: `AI Enrichment` (batch classify, independent key-disputing solutions, curriculum linker w/ Dry Run), `Hindi Translations` (tier priority queue, math parity check, review), `Licence Gatekeeper` (3-part gate bulk clearance) | `content.read` / `content.write` / `content.review` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-014`, `ADM-016`) | [QUESTION-ENRICHMENT.md](./pages/QUESTION-ENRICHMENT.md) |
| `QuestionAnalyticsPage` (`QuestionAnalytics.tsx`) | `/questions/analytics` | Exam, Subject, minAttempts, limit (`5..100`), `Hardest` vs `Lowest Accuracy` mode, 4 sortable psychometric tables | `content.read` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) | [QUESTION-ANALYTICS.md](./pages/QUESTION-ANALYTICS.md) |
| `ImportPage` (`Import.tsx`) | `/questions/import` | Tab 1: v5 Bulk Dataset Jobs (`sourceDir`, `batchSize`, `limit`, `includeHeld`, `syncDryRun`, 6 preflight/stage ops, 2.5s job polling, commit/resume/pause/rollback, staging rows); Tab 2: CSV/XLSX (`5,000` rows) + ZIP (`50 MB`) validate/commit/undo + templates | `content.read` / `content.write` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) | [IMPORT.md](./pages/IMPORT.md) |
| `TestsPage` (`Tests.tsx`) | `/tests` | Search `q`, `status`, `kind` filters, `+ New test` CTA | `content.read` / `content.write` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) | [TESTS.md](./pages/TESTS.md) |
| `TestEditorPage` (`TestEditor.tsx`) | `/tests/new`, `/tests/:id` | Metadata (`ProctorOptionsEditor`, maxAttempts, answerKeyPolicy, toggles, instructions), Multi-section builder w/ marks overrides, `QuestionPicker` + Auto-pick (`assemble`), Duplicate, Publish/Archive/Draft, attempt freeze lock | `content.read` / `content.write` / `content.review` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-013`) | [TEST-EDITOR.md](./pages/TEST-EDITOR.md) |
| `StorePage` & `SeriesEditorPage` (`Store.tsx`) | `/store`, `/store/series/new`, `/store/series/:id` | 5 tabs (`Series`, `Collections`, `Discount Events` w/ 30s clock & image upload, `Merchandising` 12-section order + `STORE_CAROUSEL` banners, `Coupons`); `SeriesEditorPage` tests attach, publish/archive, and `Grant Access` | `content.read` + `store.write` + `cms.write` + `finance.read` + `config.read` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-015`) | [STORE.md](./pages/STORE.md) |

### 2.3 Competition Management

| Page / Component | Route | Control Surface / UI Controls | Guard (`can(...)`) | Status (`Conf.`) | Doc Link |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `TournamentsPage` (`Tournaments.tsx`) | `/tournaments` | Search `q`, status filter (omits `REWARDS_APPROVED`), `+ New tournament`, list table | `tournament.read` / `tournament.write` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) | [TOURNAMENTS.md](./pages/TOURNAMENTS.md) |
| `TournamentEditorPage` (`TournamentEditor.tsx`) | `/tournaments/new`, `/tournaments/:id` | Basics, Schedule, Entry/Prize tiers, `AudiencePicker` (missing `requiresVerifiedEmail` UI toggle `ADM-010`), Transparency rules, `ProctorOptionsEditor`, Transitions + Rule-change disclosure modal, Duplicate/Delete | `tournament.read` / `tournament.write` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-010`) | [TOURNAMENT-EDITOR.md](./pages/TOURNAMENT-EDITOR.md) |
| `DuelsPage` (`Duels.tsx`), `PaidDuelsPanel` (`PaidDuels.tsx`), `PaidBotControls` | `/duels` | `PaidBotControls` (`duels.bots` + `duels.paid`), `coin` tab (`PaidDuelsPanel`: create batch, live/pause/close, `+10 rooms`, room cancel & refund), `free` tab (10s stats, recent duels, Bot Persona CRUD + `+500` / `+1000 All`) | `tournament.read` / `tournament.write` + `config.read` / `config.write` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-009`) | [DUELS.md](./pages/DUELS.md), [PAID-DUELS.md](./pages/PAID-DUELS.md) |
| `ProctoringPage` (`Proctoring.tsx`), `LiveProctorVideo` | `/proctoring` | `/proctor` Socket.IO live patch, Scope selector, 3 tabs (`Live Wall` / fullscreen cards, `Flags` Confirm/Dismiss, `Banned Devices` Lift), `SessionDrawer` (LiveKit WebRTC camera+screen, canvas evidence capture, 8 human actions) | `proctor.view` / `proctor.act` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) | [PROCTORING.md](./pages/PROCTORING.md) |
| `ResultsPage` (`Results.tsx`) | `/tournaments/:id/results` | 15s poll, Active Attempts warn/signals, Provisional Generate/Finalize/Reopen, Adjust/DQ/Reinstate modal, Version History, Bulk Reward Bar (`APPROVE`, `MARK_PAID`, `PAY_COINS`, `WITHHOLD`) | `tournament.read` / `results.write` / `finance.write` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) | [RESULTS.md](./pages/RESULTS.md) |

### 2.4 Financial Management & Analytics

| Page / Component | Route | Control Surface / UI Controls | Guard (`can(...)`) | Status (`Conf.`) | Doc Link |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `FinancePage`, `OrderDetailPage` (`Finance.tsx`) | `/finance`, `/finance/orders/:id` | 5 tabs (`Overview` + Reconciliation + Gateways, `Orders` w/ filters & Pager, `Refunds` w/ four-eyes Approve/Second Approval/Reject, `Ledger` 12 accounts + stream, `Webhooks`); Order refund request modal | `finance.read` / `finance.write` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) | [FINANCE.md](./pages/FINANCE.md) |
| `WalletPage` (`Wallet.tsx`) | `/wallet` | 30s overview w/ liability drift warning, 5 tabs (`Redemptions` 20s poll + shipping CSV + UPI/Merch/Voucher action modal, `Rewards` CRUD + image upload + `VoucherCodes` bulk importer, `Coin Packs` CRUD, `Student Wallets` search/adjust/freeze, `3-Tier Referrals` stats) | `wallet.read` / `wallet.write` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`, `ADM-019`) | [WALLET.md](./pages/WALLET.md) |
| `PaymentOperations` (`PaymentOperations.tsx`) | `/payments` | 7 tabs (`Overview`, `Providers` 60s health, `Settlements` reconcile, `Chargebacks` evidence/resolve, `Refunds` secondary `RefundWorkflow` flow, `PCI Compliance` 5 checks update, `Analytics` 30d SVG chart) | `payments.read` / `payments.write` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-017`, `ADM-018`) | [PAYMENT-OPERATIONS.md](./pages/PAYMENT-OPERATIONS.md) |
| `BusinessIntelligence` (`BusinessIntelligence.tsx`) | `/business` | Window selector (`1d..90d`), 6 tabs (`Revenue` + CSV/JSON export, `Users` retention grid, `Features`, `Funnels`, `LTV`, `Experiments`) | `analytics.read` *(needs `monitoring.read` + `config.read`)* | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-007`) | [BUSINESS-INTELLIGENCE.md](./pages/BUSINESS-INTELLIGENCE.md) |

### 2.5 Users, Support, Notifications, Security, Operations & App Config

| Page / Component | Route | Control Surface / UI Controls | Guard (`can(...)`) | Status (`Conf.`) | Doc Link |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `UsersPage` (`Users.tsx`) | `/users` | Search (`?q=`), Pager, `UserDetail` modal (identity, dwell/Pet metrics `ADM-028`, device/network telemetry, attempts/orders/access/tickets/audit, Suspend/Reinstate) | `users.read` / `users.write` + optional `analytics/finance/support.read` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-028`) | [USERS.md](./pages/USERS.md) |
| `UserIntelligence` (`UserIntelligence.tsx`) | `/users/intelligence` | 8 tabs (`Overview` 30s, `Pages & Timing`, `User Search`, `User Journey` w/ CSV/JSON export, `Session Replay` missing play timer `ADM-029`, `Funnel Builder`, `Cohort Retention`, `Heatmaps` SVG) + `UserOverviewModal` | `analytics.read` *(masked by `/users` bug `ADM-001`)* | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-001`, `ADM-028..030`) | [USER-INTELLIGENCE.md](./pages/USER-INTELLIGENCE.md) |
| `SupportPage`, `TicketPage` (`Support.tsx`) | `/support`, `/support/tickets/:id` | `Tickets` filters (`OPEN\|ANSWERED\|CLOSED`, category), `FAQs` bilingual CRUD, `TicketPage` reply/close, cross-links, `DATA_DELETION` anonymization card | `support.read` / `support.write` / `users.write` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) | [SUPPORT.md](./pages/SUPPORT.md) |
| `NotificationsPage` (`Notifications.tsx`) | `/notifications`, `/announcements` *(alias)* | 5 tabs: `Compose` (CSV/audience/segment/schedule/preview/send + phone preview), `Campaigns` (5s poll, cancel), `Templates` (inline enable, bilingual edit, reset), `Deliveries` (5s poll), `Push Setup` (10s poll + test push) | `support.read` / `notify.send` + optional `content/tournament.read` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) | [NOTIFICATIONS.md](./pages/NOTIFICATIONS.md) |
| `SecurityDashboard` + `ThreatMap` | `/security` | 7 tabs (`Overview` + 30s live SVG map, `IP Blocks`, `Device Bans`, `Rate Limits`, `WAF Rules` + `Test WAF Sandbox`, `Fraud Alerts` + `Scan` + `Verify Coin Integrity`, `OWASP Top 10`), 7 modals | `security.read` / `security.write` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-020..022`) | [SECURITY-DASHBOARD.md](./pages/SECURITY-DASHBOARD.md) |
| `IncidentResponse` + `IncidentForm`/`Timeline` | `/incidents`, `/runbooks`, `/maintenance`, `/alerts` | 5 tabs (`Incidents` + timeline/runbook/status, `Runbooks` CRUD + run, `Maintenance` CRUD + active banner, `Alert Rules` CRUD + `Evaluate Now`, `Post-Mortems` CRUD + publish) | `incidents.read` / `incidents.write` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-023`, `ADM-024`) | [INCIDENT-RESPONSE.md](./pages/INCIDENT-RESPONSE.md) |
| `ApiMonitoring` (`ApiMonitoring.tsx`) + `MetricWidget` | `/monitoring` | 7 tabs (`Live` 10s, `Latency`, `Errors`, `Throughput`, `Dependencies`, `SLOs` 60s, `Dashboards` stub `ADM-005`) | `monitoring.read` / `monitoring.write` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-005`, `ADM-006`) | [API-MONITORING.md](./pages/API-MONITORING.md) |
| `DataExport` (`DataExport.tsx`) | `/exports`, `/gdpr` | 5 tabs (`Export Jobs` 15s poll, `GDPR / CCPA`, `Scheduled Exports` + `Run All Due Now`, `Retention Policies` + `Run Retention Now`, `New Export`) | `exports.read` / `exports.write` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-025..027`) | [DATA-EXPORT.md](./pages/DATA-EXPORT.md) |
| `CmsPage` (`Cms.tsx`) | `/cms` | `BannerList`/`BannerForm` across `HOME_CAROUSEL`, `HERO_CAROUSEL`, `STORE_CAROUSEL`, `EVENT_AD` (5 MiB img / 50 MiB video), `HomeSection` order + bilingual title/enable | `tournament.read` / `cms.write` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) | [CMS.md](./pages/CMS.md) |
| `SettingsPage` (`Settings.tsx`) | `/settings` | Dynamic renderer for all 25 `AppConfig` keys (`#hash` anchor expand, `ArrayEditor`, `SecretInput`, `NumberCsvInput`, `PROCTOR_FLAG_TYPES` grid, `Validate & preview`, optimistic `Save`, `History & Restore`) | `config.read` / `config.write` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-009`, `ADM-014`) | [SETTINGS.md](./pages/SETTINGS.md) |
| `PetStudioPage` (`PetStudio.tsx`) + `PetStudioPanels` | `/pet-studio` | Pet companion config draft/publish/restore/kill-switch/simulator/analytics/retrain *(deep internals owned by Agent 10)* | `config.read` / `config.write` | `IMPLEMENTED_SOURCE_VERIFIED` (`MEDIUM` — shell/routes verified) | [FEATURE-FLAGS-AND-CONFIGURATION.md](./FEATURE-FLAGS-AND-CONFIGURATION.md) |

---

## 3. Related Documents

- [ADMIN-TO-RUNTIME-MATRIX.md](./ADMIN-TO-RUNTIME-MATRIX.md)
- [ADMIN-API-MATRIX.md](./ADMIN-API-MATRIX.md)
- [COMPLETE-ADMIN-ROUTES.md](./COMPLETE-ADMIN-ROUTES.md)
- [ADMIN-PERMISSIONS.md](./ADMIN-PERMISSIONS.md)
