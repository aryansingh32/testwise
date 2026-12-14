# Testwise Admin API Matrix

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty (existing uncommitted working-tree changes prior to documentation output; documentation written strictly under `docs/project-intelligence/admin/`)

---

## 1. Scope & Investigation Methodology

This document provides the complete backend-to-frontend HTTP API inventory for the Testwise Admin Panel (`apps/api/src/` <-> `apps/admin/src/`). Every `@Controller`, `@UseGuards`, `@RequirePermission`, and route method decorator (`@Get`, `@Post`, `@Put`, `@Patch`, `@Delete`) across the NestJS API was extracted and verified against source code, then cross-referenced line-by-line against `apps/admin/src/` HTTP call sites (`api(...)`, `fetchWithTimeout(...)`, `downloadWithAuth(...)`, `questionBankApi`, `lib/hooks.ts`, and `lib/api.ts`).

**Summary Totals (Source-Verified):**
- **Total Admin Controllers:** **27** (`26` controllers mounted under `v1/admin*` plus `1` admin endpoint mounted on `ReferralController` at `GET /v1/referral/admin/stats`)
- **Total Admin HTTP Endpoints:** **340**
  - **UI-Consumed Endpoints:** **326** (called by `apps/admin/src/` pages, components, or API wrappers)
  - **Backend-Only (Unconsumed by Admin SPA):** **14** (`BACKEND_ONLY` — no caller anywhere in `apps/admin/src/`)
  - **Unauthenticated Public Auth Endpoints:** **3** (`POST /v1/admin/auth/login`, `POST /v1/admin/auth/refresh`, `POST /v1/admin/auth/logout`)
  - **Admin-Authenticated Only (No `@RequirePermission` Decorator):** **2** (`GET /v1/admin/auth/me`, `POST /v1/admin/client-telemetry`)

> [!NOTE]
> Deep runtime internals of `PetStudio.tsx`, `PetStudioPanels.tsx`, and `AdminPetController` business logic are owned by Agent 10. All 7 `/v1/admin/pet/*` endpoint contracts, guards, permissions, and frontend call sites are cataloged below for completeness of the 27-controller / 340-endpoint matrix.

---

## 2. Source Files Inspected

| File | Total / Scope | Inspected Basis |
|---|---|---|
| `apps/api/src/admin/admin.controller.ts` | Auth (`:80`), Core Admin (`:133`) | Lines 1-511 + Decorator Audit |
| `apps/api/src/admin/admin-ops.controller.ts` | Tests (`:44`), Store (`:98`), Finance (`:251`), Results (`:344`), Support (`:398`) | Lines 1-500 + Decorator Audit |
| `apps/api/src/admin/enterprise.controller.ts` | Monitoring (`:16`) | Lines 1-215 + Decorator Audit |
| `apps/api/src/admin/enterprise-analytics.controller.ts` | Enterprise Analytics (`:13`) | Lines 1-746 + Decorator Audit |
| `apps/api/src/admin/enterprise-security.controller.ts` | Security & WAF (`:21`) | Lines 1-503 + Decorator Audit |
| `apps/api/src/admin/enterprise-operations.controller.ts` | Incidents, Runbooks, Maintenance, Alerts, Postmortems, Experiments (`:154`) | Lines 1-901 + Decorator Audit |
| `apps/api/src/admin/enterprise-payments.controller.ts` | Enterprise Payments (`:22`) | Lines 1-274 + Decorator Audit |
| `apps/api/src/admin/enterprise-exports.controller.ts` | Data Exports, GDPR, Scheduled, Retention (`:57`) | Lines 1-465 + Decorator Audit |
| `apps/api/src/catalog/catalog.controller.ts` | Admin Taxonomy (`:292`) | Lines 1-858 + Decorator Audit |
| `apps/api/src/questions/questions.controller.ts` | Admin Questions (`:205`) | Lines 1-528 + Decorator Audit |
| `apps/api/src/questions/import-jobs.controller.ts` | Bulk Import Jobs (`:68`) | Lines 1-192 + Decorator Audit |
| `apps/api/src/ai/ai.controller.ts` | Admin AI (`:108`) | Lines 1-400 + Decorator Audit |
| `apps/api/src/tournaments/tournaments.controller.ts` | Admin Tournaments (`:30`) | Lines 1-76 + Decorator Audit |
| `apps/api/src/duels/duels.controller.ts` | Admin Duels (`:64`), Paid Duels (`:134`) | Lines 1-163 + Decorator Audit |
| `apps/api/src/proctoring/proctoring.controller.ts` | Admin Proctor (`:128`) | Lines 1-50, 125-280 + Decorator Audit |
| `apps/api/src/wallet/wallet.controller.ts` | Admin Wallet (`:111`) | Lines 1-307 + Decorator Audit |
| `apps/api/src/referral/referral.controller.ts` | Admin Referral Stats (`:14`, `:31`) | Lines 1-37 + Decorator Audit |
| `apps/api/src/notifications/notifications.controller.ts` | Admin Notifications (`:60`) | Lines 1-192 + Decorator Audit |
| `apps/api/src/cms/cms.controller.ts` | Admin CMS (`:224`) | Lines 1-304 + Decorator Audit |
| `apps/api/src/app-config/app-config.controller.ts` | App Config (`:18`) | Lines 1-52 + Decorator Audit |
| `apps/api/src/pet/pet.controller.ts` | Admin Pet (`:151`) | Lines 145-255 + Decorator Audit |
| `apps/admin/src/**` | Admin SPA HTTP callers (`lib/api.ts`, `lib/hooks.ts`, `lib/question-bank.ts`, `components/*`, `pages/*`) | Exhaustive read + `/v1/` call-site verification |

---

## 3. Architecture, Guards, Data Flow & Failure Handling

```mermaid
flowchart LR
  SPA["apps/admin/src (api.ts / question-bank.ts)"] -->|Bearer JWT + CSRF-less JSON/Multipart| Guard["AdminAuthGuard (JWT + admin.active + Reflector @RequirePermission)"]
  Guard -->|401 / 403| Err["Global Error Handler / SPA 401 Refresh Retry"]
  Guard -->|Pass| Ctrl["27 Admin Controllers (340 Routes)"]
  Ctrl --> Service["Domain Services / Prisma / Redis / BullMQ"]
  Service --> Audit["AuditService (adminAuditLog) / RequestMonitor"]
```

- **Global Authentication & RBAC Guard (`apps/api/src/common/auth.guards.ts:97-134`):** Every admin controller except `AdminAuthController` (`login`, `refresh`, `logout`) enforces `@UseGuards(AdminAuthGuard)`. `AdminAuthGuard` validates the JWT signature, rejects non-admin tokens (`typ !== 'admin'`), checks `admin.active` in Postgres, resolves `AdminRole -> Permission[]` via `packages/shared/src/permissions.ts`, and checks `@RequirePermission(...)` metadata from method or class level via Nest `Reflector`.
- **Token Refresh & Telemetry (`apps/admin/src/lib/api.ts:15-26, 162, 250`):** On HTTP `401`, `api()` transparently posts the refresh token to `POST /v1/admin/auth/refresh`, updates `localStorage`, and retries once. All non-telemetry client failures/latencies are asynchronously batched to `POST /v1/admin/client-telemetry`.
- **RBAC Enforcement Verification:** 335 of 340 routes carry explicit `@RequirePermission(...)` protection (method-level or class-level). Note that `EnterpriseMonitoringController` (`@RequirePermission(Permission.MONITORING_READ)`) and `EnterpriseAnalyticsController` (`@RequirePermission(Permission.ANALYTICS_READ)`) declare class-level guards; write operations on monitoring override the class guard with `@RequirePermission(Permission.MONITORING_WRITE)`.

---

## 4. Controller Summary Table (27 Controllers, 340 Endpoints)

| # | Controller Class | File & Line | Base Route | Endpoints | Primary Guard / Permissions | Frontend Consumers |
|---|---|---|---|---:|---|---|
| 1 | `AdminAuthController` | `apps/api/src/admin/admin.controller.ts:80` | `/v1/admin/auth` | 4 | Public / `AdminAuthGuard` (`me`) | `lib/api.ts` (3 used, 1 `BACKEND_ONLY`) |
| 2 | `AdminController` | `apps/api/src/admin/admin.controller.ts:133` | `/v1/admin` | 9 | `DASHBOARD_VIEW`, `ADMINS_MANAGE`, `USERS_READ`, `USERS_WRITE`, `AUDIT_READ`, + telemetry | `Dashboard.tsx`, `Admins.tsx`, `Users.tsx`, `Wallet.tsx`, `Audit.tsx`, `lib/api.ts` |
| 3 | `AdminTaxonomyController` | `apps/api/src/catalog/catalog.controller.ts:292` | `/v1/admin/taxonomy` | 27 | `CONTENT_READ`, `CONTENT_WRITE` | `Taxonomy.tsx`, `lib/hooks.ts`, `lib/question-bank.ts` (1 `BACKEND_ONLY`) |
| 4 | `AdminQuestionsController` | `apps/api/src/questions/questions.controller.ts:205` | `/v1/admin/questions` | 31 | `CONTENT_READ`, `CONTENT_WRITE` (+ programmatic `CONTENT_REVIEW`) | `lib/question-bank.ts`, `AiQuestionGeneratorModal.tsx`, `Import.tsx` |
| 5 | `ImportJobsController` | `apps/api/src/questions/import-jobs.controller.ts:68` | `/v1/admin/import-jobs` | 12 | `CONTENT_READ`, `CONTENT_WRITE` | `lib/question-bank.ts`, `Import.tsx` |
| 6 | `AdminAiController` | `apps/api/src/ai/ai.controller.ts:108` | `/v1/admin/ai` | 10 | `CONTENT_READ`, `CONTENT_WRITE`, `CONTENT_REVIEW`, `PROCTOR_VIEW` | `AiQuestionGeneratorModal.tsx`, `QuestionEditor.tsx`, `lib/question-bank.ts` (2 `BACKEND_ONLY`) |
| 7 | `AdminTestsController` | `apps/api/src/admin/admin-ops.controller.ts:44` | `/v1/admin/tests` | 8 | `CONTENT_READ`, `CONTENT_WRITE`, `CONTENT_REVIEW` | `Tests.tsx`, `TestEditor.tsx`, `Store.tsx`, `TournamentEditor.tsx` |
| 8 | `AdminStoreController` | `apps/api/src/admin/admin-ops.controller.ts:98` | `/v1/admin/store` | 20 | `CONTENT_READ`, `FINANCE_READ`, `STORE_WRITE` | `Store.tsx`, `Cms.tsx` |
| 9 | `AdminTournamentsController` | `apps/api/src/tournaments/tournaments.controller.ts:30` | `/v1/admin/tournaments` | 7 | `TOURNAMENT_READ`, `TOURNAMENT_WRITE` | `Tournaments.tsx`, `TournamentEditor.tsx`, `Cms.tsx`, `Notifications.tsx` |
| 10 | `AdminDuelsController` | `apps/api/src/duels/duels.controller.ts:64` | `/v1/admin/duels` | 10 | `TOURNAMENT_READ`, `CONFIG_READ`, `CONFIG_WRITE` | `Duels.tsx`, `PaidBotControls.tsx` |
| 11 | `AdminPaidDuelsController` | `apps/api/src/duels/duels.controller.ts:134` | `/v1/admin/paid-duels` | 4 | `TOURNAMENT_READ`, `TOURNAMENT_WRITE` | `PaidDuels.tsx` |
| 12 | `AdminProctorController` | `apps/api/src/proctoring/proctoring.controller.ts:128` | `/v1/admin/proctor` | 21 | `PROCTOR_VIEW`, `PROCTOR_ACT` | `Proctoring.tsx`, `LiveProctorVideo.tsx` (3 `BACKEND_ONLY`) |
| 13 | `AdminResultsController` | `apps/api/src/admin/admin-ops.controller.ts:344` | `/v1/admin/results` | 8 | `TOURNAMENT_READ`, `RESULTS_WRITE`, `FINANCE_WRITE` | `Results.tsx` |
| 14 | `AdminFinanceController` | `apps/api/src/admin/admin-ops.controller.ts:251` | `/v1/admin/finance` | 9 | `FINANCE_READ`, `FINANCE_WRITE` | `Finance.tsx` |
| 15 | `EnterprisePaymentsController` | `apps/api/src/admin/enterprise-payments.controller.ts:22` | `/v1/admin/enterprise/payments` | 11 | `PAYMENTS_READ`, `PAYMENTS_WRITE` | `PaymentOperations.tsx` |
| 16 | `AdminWalletController` | `apps/api/src/wallet/wallet.controller.ts:111` | `/v1/admin/wallet` | 19 | `WALLET_READ`, `WALLET_WRITE` | `Wallet.tsx` (2 `BACKEND_ONLY`) |
| 17 | `ReferralController` (Admin route) | `apps/api/src/referral/referral.controller.ts:14` | `/v1/referral` | 1 | `WALLET_READ` | `Wallet.tsx` |
| 18 | `AdminSupportController` | `apps/api/src/admin/admin-ops.controller.ts:398` | `/v1/admin/support` | 8 | `SUPPORT_READ`, `SUPPORT_WRITE`, `USERS_WRITE` | `Support.tsx` |
| 19 | `AdminNotificationsController` | `apps/api/src/notifications/notifications.controller.ts:60` | `/v1/admin/notifications` | 11 | `SUPPORT_READ`, `NOTIFY` | `Notifications.tsx` (1 `BACKEND_ONLY`) |
| 20 | `AdminCmsController` | `apps/api/src/cms/cms.controller.ts:224` | `/v1/admin/cms` | 8 | `TOURNAMENT_READ`, `CMS_WRITE` | `Cms.tsx`, `Store.tsx` |
| 21 | `AdminConfigController` | `apps/api/src/app-config/app-config.controller.ts:18` | `/v1/admin/config` | 5 | `CONFIG_READ`, `CONFIG_WRITE` | `Settings.tsx`, `PetStudio.tsx`, `PaidBotControls.tsx`, `Store.tsx` |
| 22 | `AdminPetController` | `apps/api/src/pet/pet.controller.ts:151` | `/v1/admin/pet` | 7 | `CONFIG_READ`, `CONFIG_WRITE` | `PetStudio.tsx`, `PetStudioPanels.tsx`, `BusinessIntelligence.tsx`, `lib/api.ts` |
| 23 | `EnterpriseMonitoringController` | `apps/api/src/admin/enterprise.controller.ts:16` | `/v1/admin/enterprise/monitoring` | 14 | `MONITORING_READ` (class), `MONITORING_WRITE` | `ApiMonitoring.tsx`, `BusinessIntelligence.tsx` (3 `BACKEND_ONLY`) |
| 24 | `EnterpriseAnalyticsController` | `apps/api/src/admin/enterprise-analytics.controller.ts:13` | `/v1/admin/enterprise/analytics` | 15 | `ANALYTICS_READ` (class) | `UserIntelligence.tsx`, `Users.tsx`, `BusinessIntelligence.tsx`, `lib/api.ts` |
| 25 | `EnterpriseSecurityController` | `apps/api/src/admin/enterprise-security.controller.ts:21` | `/v1/admin/enterprise/security` | 22 | `SECURITY_READ`, `SECURITY_WRITE` | `SecurityDashboard.tsx` |
| 26 | `EnterpriseOperationsController` | `apps/api/src/admin/enterprise-operations.controller.ts:154` | `/v1/admin/enterprise` | 22 | `INCIDENTS_READ`, `INCIDENTS_WRITE`, `ANALYTICS_READ` | `IncidentResponse.tsx`, `IncidentForm.tsx`, `BusinessIntelligence.tsx` (1 `BACKEND_ONLY`) |
| 27 | `EnterpriseExportsController` | `apps/api/src/admin/enterprise-exports.controller.ts:57` | `/v1/admin/enterprise/exports` | 17 | `EXPORTS_READ`, `EXPORTS_WRITE` | `DataExport.tsx` |
| **Total** | **27 Controllers** | — | — | **340** | **35 of 36 `Permission` enum values actively enforced (`ANALYTICS_WRITE` unused)** | **326 UI-consumed / 14 `BACKEND_ONLY`** |

---

## 5. Complete Endpoint-by-Endpoint Matrix (All 340 Endpoints)

### 5.1 `AdminAuthController` & `AdminController` (`apps/api/src/admin/admin.controller.ts`, 13 Endpoints)

| Method | Full Route Path | Line | Guard / `@RequirePermission` | Admin UI Consumer(s) | Status & Confidence |
|---|---|---:|---|---|---|
| `POST` | `/v1/admin/auth/login` | 89 | Public (`@Throttle` 5/min + Redis 5-fail/15m lock) | `lib/api.ts:291` (`Login.tsx`) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/auth/refresh` | 111 | Public (refresh token rotation) | `lib/api.ts:162` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/auth/logout` | 120 | Public (token revocation) | `lib/api.ts:307` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/auth/me` | 126 | `AdminAuthGuard` only (`(none)`) | None | `BACKEND_ONLY` (`HIGH`) |
| `GET` | `/v1/admin/dashboard` | 148 | `DASHBOARD_VIEW` | `Dashboard.tsx:47` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-008`: returns financial/ticket/flag counts to all roles) |
| `GET` | `/v1/admin/admins` | 206 | `ADMINS_MANAGE` | `Admins.tsx:16` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/admins` | 213 | `ADMINS_MANAGE` | `Admins.tsx:83` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PATCH` | `/v1/admin/admins/:id` | 226 | `ADMINS_MANAGE` | `Admins.tsx:18` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/users` | 251 | `USERS_READ` | `Users.tsx:62`, `Wallet.tsx:409` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/users/:id` | 274 | `USERS_READ` | `Users.tsx:127` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-028`: Pet revenue/coin key mismatch) |
| `PATCH` | `/v1/admin/users/:id/status` | 418 | `USERS_WRITE` | `Users.tsx:143` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/client-telemetry` | 443 | `AdminAuthGuard` only (`@Throttle` 60/min) | `lib/api.ts:23` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/audit` | 471 | `AUDIT_READ` | `Audit.tsx:71` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`, UI filter dropdown omits 22 of 27 entity types) |

---

### 5.2 `AdminTaxonomyController` (`apps/api/src/catalog/catalog.controller.ts:292`, 27 Endpoints)

| Method | Full Route Path | Line | `@RequirePermission` | Admin UI Consumer(s) | Status & Confidence |
|---|---|---:|---|---|---|
| `GET` | `/v1/admin/taxonomy` | 300 | `CONTENT_READ` | `lib/hooks.ts:38` (`useTaxonomy`) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/taxonomy/tree` | 311 | `CONTENT_READ` | `lib/question-bank.ts:949`, `Taxonomy.tsx:310` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/taxonomy/exams` | 428 | `CONTENT_WRITE` | `Taxonomy.tsx:2408` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PUT` | `/v1/admin/taxonomy/exams/:id` | 436 | `CONTENT_WRITE` | `Taxonomy.tsx:2408` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`, no `DELETE exams/:id` exists) |
| `POST` | `/v1/admin/taxonomy/subjects` | 446 | `CONTENT_WRITE` | `Taxonomy.tsx:2010` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PUT` | `/v1/admin/taxonomy/subjects/:id` | 454 | `CONTENT_WRITE` | `Taxonomy.tsx:2010` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `DELETE` | `/v1/admin/taxonomy/subjects/:id` | 462 | `CONTENT_WRITE` | `Taxonomy.tsx:890` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/taxonomy/chapters` | 471 | `CONTENT_READ` | `lib/question-bank.ts:951` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/taxonomy/chapters` | 481 | `CONTENT_WRITE` | `Taxonomy.tsx:2101` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PUT` | `/v1/admin/taxonomy/chapters/:id` | 493 | `CONTENT_WRITE` | `Taxonomy.tsx:2101` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `DELETE` | `/v1/admin/taxonomy/chapters/:id` | 523 | `CONTENT_WRITE` | `Taxonomy.tsx:1006` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/taxonomy/topics` | 532 | `CONTENT_WRITE` | `Taxonomy.tsx:2203` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PUT` | `/v1/admin/taxonomy/topics/:id` | 548 | `CONTENT_WRITE` | `Taxonomy.tsx:2203` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `DELETE` | `/v1/admin/taxonomy/topics/:id` | 585 | `CONTENT_WRITE` | `Taxonomy.tsx:1048,1119` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/taxonomy/topics` | 593 | `CONTENT_READ` | None | `BACKEND_ONLY` (`HIGH`) |
| `GET` | `/v1/admin/taxonomy/subtopics` | 603 | `CONTENT_READ` | `lib/question-bank.ts:953` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/taxonomy/subtopics` | 612 | `CONTENT_WRITE` | `Taxonomy.tsx:2309` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PUT` | `/v1/admin/taxonomy/subtopics/:id` | 624 | `CONTENT_WRITE` | `Taxonomy.tsx:2309` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `DELETE` | `/v1/admin/taxonomy/subtopics/:id` | 653 | `CONTENT_WRITE` | `Taxonomy.tsx:1070,1141` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/taxonomy/exam-subjects` | 662 | `CONTENT_READ` | `lib/question-bank.ts:955`, `Taxonomy.tsx:455` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/taxonomy/exam-subjects` | 675 | `CONTENT_WRITE` | `Taxonomy.tsx:2530` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PUT` | `/v1/admin/taxonomy/exam-subjects/:id` | 698 | `CONTENT_WRITE` | `Taxonomy.tsx:2530` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `DELETE` | `/v1/admin/taxonomy/exam-subjects/:id` | 722 | `CONTENT_WRITE` | `Taxonomy.tsx:1436` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/taxonomy/syllabus-nodes` | 731 | `CONTENT_READ` | `lib/question-bank.ts:957`, `Taxonomy.tsx:463` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/taxonomy/syllabus-nodes` | 781 | `CONTENT_WRITE` | `Taxonomy.tsx:2667` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PUT` | `/v1/admin/taxonomy/syllabus-nodes/:id` | 807 | `CONTENT_WRITE` | `Taxonomy.tsx:2667` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `DELETE` | `/v1/admin/taxonomy/syllabus-nodes/:id` | 851 | `CONTENT_WRITE` | `Taxonomy.tsx:1664` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |

---

### 5.3 `AdminQuestionsController` (`apps/api/src/questions/questions.controller.ts:205`, 31 Endpoints)

All `lib/question-bank.ts` wrappers are consumed across `Questions.tsx`, `QuestionEditor.tsx`, `QuestionQueues.tsx`, `QuestionEnrichment.tsx`, `QuestionAnalytics.tsx`, `Import.tsx`, and `TestEditor.tsx`.

| Method | Full Route Path | Line | `@RequirePermission` | Admin UI Consumer(s) | Status & Confidence |
|---|---|---:|---|---|---|
| `GET` | `/v1/admin/questions/import/template` | 216 | `CONTENT_WRITE` | `Import.tsx:1873,1876` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/questions/import` | 229 | `CONTENT_READ` | `Import.tsx:1811` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/questions/import/:id` | 235 | `CONTENT_READ` | `Import.tsx` (legacy batch inspection) | `IMPLEMENTED_SOURCE_VERIFIED` (`MEDIUM`) |
| `POST` | `/v1/admin/questions/import/validate` | 241 | `CONTENT_WRITE` | `Import.tsx:1819` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/questions/import/:id/commit` | 254 | `CONTENT_WRITE` | `Import.tsx:1844` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/questions/import/:id/rollback` | 260 | `CONTENT_WRITE` | `Import.tsx:1854` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/questions/images` | 268 | `CONTENT_WRITE` | `lib/question-bank.ts:897` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/questions/summary` | 278 | `CONTENT_READ` | `lib/question-bank.ts:873`, `Import.tsx:570` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/questions/duplicates` | 284 | `CONTENT_READ` | `lib/question-bank.ts:910` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/questions/duplicates/merge` | 291 | `CONTENT_WRITE` | `lib/question-bank.ts:913` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/questions/duplicates/resolve` | 297 | `CONTENT_WRITE` | `lib/question-bank.ts:922` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/questions/analytics` | 303 | `CONTENT_READ` | `lib/question-bank.ts:924` (`QuestionAnalytics.tsx`) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/questions/passages` | 321 | `CONTENT_READ` | `lib/question-bank.ts:926` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/questions/passages/:passageId` | 333 | `CONTENT_READ` | `lib/question-bank.ts:927` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/questions/passages` | 339 | `CONTENT_WRITE` | `lib/question-bank.ts:929` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PUT` | `/v1/admin/questions/passages/:passageId` | 345 | `CONTENT_WRITE` | `lib/question-bank.ts:931` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `DELETE` | `/v1/admin/questions/passages/:passageId` | 355 | `CONTENT_WRITE` | `lib/question-bank.ts:933` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/questions/error-reports` | 361 | `CONTENT_READ` | `lib/question-bank.ts:941` (`QuestionQueues.tsx`) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`, `ADM-002` broken link `?tab=errors`) |
| `POST` | `/v1/admin/questions/error-reports/:reportId/resolve` | 375 | `CONTENT_WRITE` | `lib/question-bank.ts:943` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/questions/bulk-licence` | 387 | `CONTENT_WRITE` | `lib/question-bank.ts:891` (`Questions.tsx`) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/questions/bulk-classify` | 393 | `CONTENT_WRITE` | `lib/question-bank.ts:893` (`Questions.tsx`) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/questions/review` | 399 | `CONTENT_WRITE` + service check `CONTENT_REVIEW` | `lib/question-bank.ts:889` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/questions` | 405 | `CONTENT_READ` | `lib/question-bank.ts:875`, `TestEditor.tsx:308` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/questions/:id` | 460 | `CONTENT_READ` | `lib/question-bank.ts:876` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/questions/:id/versions/:version` | 466 | `CONTENT_READ` | `lib/question-bank.ts:879`, `QuestionEditor.tsx:2259` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/questions` | 472 | `CONTENT_WRITE` | `lib/question-bank.ts:882`, `AiQuestionGeneratorModal.tsx:93` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PUT` | `/v1/admin/questions/:id` | 478 | `CONTENT_WRITE` | `lib/question-bank.ts:884` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-012`: ignores `assets[]` updates, only `POST` writes assets) |
| `POST` | `/v1/admin/questions/:id/review` | 484 | `CONTENT_WRITE` + service check `CONTENT_REVIEW` & 4-eyes | `lib/question-bank.ts:887` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/questions/:id/relations` | 495 | `CONTENT_WRITE` | `lib/question-bank.ts:902` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `DELETE` | `/v1/admin/questions/:id/relations/:relationId` | 517 | `CONTENT_WRITE` | `lib/question-bank.ts:904` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `DELETE` | `/v1/admin/questions/:id` | 523 | `CONTENT_WRITE` | `lib/question-bank.ts:885` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |

---

### 5.4 `ImportJobsController` (`apps/api/src/questions/import-jobs.controller.ts:68`, 12 Endpoints)

| Method | Full Route Path | Line | `@RequirePermission` | Admin UI Consumer(s) | Status & Confidence |
|---|---|---:|---|---|---|
| `GET` | `/v1/admin/import-jobs` | 73 | `CONTENT_READ` | `lib/question-bank.ts:960`, `Import.tsx:508` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/import-jobs/inventory` | 79 | `CONTENT_READ` | `lib/question-bank.ts:967`, `Import.tsx:566` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/import-jobs/classify` | 85 | `CONTENT_READ` | `lib/question-bank.ts:969`, `Import.tsx:585` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/import-jobs/verify` | 94 | `CONTENT_READ` | `lib/question-bank.ts:971`, `Import.tsx:690` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/import-jobs/sync-taxonomy` | 100 | `CONTENT_WRITE` | `lib/question-bank.ts:976`, `Import.tsx:596` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/import-jobs/stage` | 112 | `CONTENT_WRITE` | `lib/question-bank.ts:987`, `Import.tsx:613` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/import-jobs/:id` | 127 | `CONTENT_READ` | `lib/question-bank.ts:961`, `Import.tsx:529` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `GET` | `/v1/admin/import-jobs/:id/rows` | 133 | `CONTENT_READ` | `lib/question-bank.ts:965`, `Import.tsx:546` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/import-jobs/:id/commit` | 151 | `CONTENT_WRITE` | `lib/question-bank.ts:992`, `Import.tsx:638` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/import-jobs/:id/resume` | 166 | `CONTENT_WRITE` | `lib/question-bank.ts:994`, `Import.tsx:638` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/import-jobs/:id/pause` | 181 | `CONTENT_WRITE` | `lib/question-bank.ts:996`, `Import.tsx:676` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/import-jobs/:id/rollback` | 187 | `CONTENT_WRITE` | `lib/question-bank.ts:999`, `Import.tsx:709` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |

---

### 5.5 `AdminAiController` (`apps/api/src/ai/ai.controller.ts:108`, 10 Endpoints)

| Method | Full Route Path | Line | `@RequirePermission` | Admin UI Consumer(s) | Status & Confidence |
|---|---|---:|---|---|---|
| `GET` | `/v1/admin/ai/models` | 125 | `CONTENT_READ` | None (`Settings.tsx` hardcodes options) | `BACKEND_ONLY` (`HIGH`) |
| `POST` | `/v1/admin/ai/generate-questions` | 131 | `CONTENT_WRITE` | `AiQuestionGeneratorModal.tsx:61` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/ai/enhance-question` | 180 | `CONTENT_WRITE` | `QuestionEditor.tsx:2746` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/ai/proctoring-summary` | 193 | `PROCTOR_VIEW` | None (`Proctoring.tsx` calls `/sessions/:id/analyse`) | `BACKEND_ONLY` (`HIGH`) |
| `POST` | `/v1/admin/ai/classify-batch` | 205 | `CONTENT_WRITE` | `lib/question-bank.ts:1005` (`QuestionEnrichment.tsx`) | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-014`: ignores request `provider` / uses env `COARENA_MODEL`) |
| `POST` | `/v1/admin/ai/solutions-batch` | 225 | `CONTENT_WRITE` | `lib/question-bank.ts:1007` (`QuestionEnrichment.tsx`) | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-014`) |
| `POST` | `/v1/admin/ai/translate-batch` | 246 | `CONTENT_WRITE` | `lib/question-bank.ts:1009` (`QuestionEnrichment.tsx`) | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-014`: writes `provider` from env despite `AppConfig`) |
| `GET` | `/v1/admin/ai/translations` | 272 | `CONTENT_READ` | `lib/question-bank.ts:1015` (`QuestionEnrichment.tsx`) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/ai/translations/:id/review` | 285 | `CONTENT_REVIEW` | `lib/question-bank.ts:1018` (`QuestionEnrichment.tsx`) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `POST` | `/v1/admin/ai/link-relations/:id` | 295 | `CONTENT_WRITE` | `lib/question-bank.ts:1022` (`QuestionEnrichment.tsx`) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |

---

### 5.6 `AdminTestsController` & `AdminStoreController` (`apps/api/src/admin/admin-ops.controller.ts`, 28 Endpoints)

| Controller | Method | Full Route Path | Line | `@RequirePermission` | Admin UI Consumer(s) | Status & Confidence |
|---|---|---|---:|---|---|---|
| `AdminTestsController` | `GET` | `/v1/admin/tests` | 49 | `CONTENT_READ` | `Tests.tsx:25`, `Store.tsx:1854`, `TournamentEditor.tsx:105` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminTestsController` | `POST` | `/v1/admin/tests/assemble` | 55 | `CONTENT_WRITE` | `TestEditor.tsx:310` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-013`: does not filter `publishEligible`) |
| `AdminTestsController` | `GET` | `/v1/admin/tests/:id` | 61 | `CONTENT_READ` | `TestEditor.tsx:81` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminTestsController` | `POST` | `/v1/admin/tests` | 67 | `CONTENT_WRITE` | `TestEditor.tsx:130` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminTestsController` | `PUT` | `/v1/admin/tests/:id` | 73 | `CONTENT_WRITE` | `TestEditor.tsx:130` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminTestsController` | `POST` | `/v1/admin/tests/:id/status` | 79 | `CONTENT_REVIEW` | `TestEditor.tsx:138` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-013`: bypasses question `publishEligible` gate) |
| `AdminTestsController` | `POST` | `/v1/admin/tests/:id/duplicate` | 85 | `CONTENT_WRITE` | `TestEditor.tsx:144` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminTestsController` | `DELETE` | `/v1/admin/tests/:id` | 91 | `CONTENT_WRITE` | `TestEditor.tsx:145` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminStoreController` | `POST` | `/v1/admin/store/series/image` | 108 | `STORE_WRITE` | `Store.tsx:1067,1843` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminStoreController` | `GET` | `/v1/admin/store/series` | 116 | `CONTENT_READ` | `Store.tsx:268`, `Cms.tsx:246` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminStoreController` | `GET` | `/v1/admin/store/series/:id` | 122 | `CONTENT_READ` | `Store.tsx:1853` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminStoreController` | `POST` | `/v1/admin/store/series` | 128 | `STORE_WRITE` | `Store.tsx:1878` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminStoreController` | `PUT` | `/v1/admin/store/series/:id` | 134 | `STORE_WRITE` | `Store.tsx:1878` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminStoreController` | `POST` | `/v1/admin/store/series/:id/status` | 140 | `STORE_WRITE` | `Store.tsx:1886` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminStoreController` | `POST` | `/v1/admin/store/series/:id/grant` | 146 | `STORE_WRITE` | `Store.tsx:1889` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminStoreController` | `GET` | `/v1/admin/store/coupons` | 152 | `FINANCE_READ` | `Store.tsx:269` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminStoreController` | `POST` | `/v1/admin/store/coupons` | 162 | `STORE_WRITE` | `Store.tsx:1791` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminStoreController` | `PUT` | `/v1/admin/store/coupons/:id` | 173 | `STORE_WRITE` | `Store.tsx:1791` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminStoreController` | `GET` | `/v1/admin/store/sections` | 183 | `CONTENT_READ` | `Store.tsx:276` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminStoreController` | `PUT` | `/v1/admin/store/sections` | 189 | `STORE_WRITE` | `Store.tsx:302` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-015`: `StoreService` forces `RECENTLY_VIEWED` layout to `CAROUSEL`) |
| `AdminStoreController` | `GET` | `/v1/admin/store/collections` | 195 | `CONTENT_READ` | `Store.tsx:270` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminStoreController` | `POST` | `/v1/admin/store/collections` | 201 | `STORE_WRITE` | `Store.tsx:1694` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminStoreController` | `PUT` | `/v1/admin/store/collections/:id` | 207 | `STORE_WRITE` | `Store.tsx:1693` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminStoreController` | `DELETE` | `/v1/admin/store/collections/:id` | 213 | `STORE_WRITE` | `Store.tsx:322` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminStoreController` | `GET` | `/v1/admin/store/discount-events` | 219 | `CONTENT_READ` | `Store.tsx:273` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminStoreController` | `POST` | `/v1/admin/store/discount-events` | 225 | `STORE_WRITE` | `Store.tsx:1083` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminStoreController` | `PUT` | `/v1/admin/store/discount-events/:id` | 234 | `STORE_WRITE` | `Store.tsx:328,1082` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminStoreController` | `DELETE` | `/v1/admin/store/discount-events/:id` | 244 | `STORE_WRITE` | `Store.tsx:336` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |

---

### 5.7 Competitions: `AdminTournamentsController`, `AdminDuelsController`, `AdminPaidDuelsController`, `AdminProctorController`, `AdminResultsController` (50 Endpoints)

| Controller | Method | Full Route Path | Line | `@RequirePermission` | Admin UI Consumer(s) | Status & Confidence |
|---|---|---|---:|---|---|---|
| `AdminTournamentsController` | `GET` | `/v1/admin/tournaments` | 35 | `TOURNAMENT_READ` | `Tournaments.tsx:14`, `Cms.tsx:245`, `Notifications.tsx:47` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminTournamentsController` | `GET` | `/v1/admin/tournaments/:id` | 41 | `TOURNAMENT_READ` | `TournamentEditor.tsx:116` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminTournamentsController` | `POST` | `/v1/admin/tournaments` | 47 | `TOURNAMENT_WRITE` | `TournamentEditor.tsx:130` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-010`: UI omits `requiresVerifiedEmail` field) |
| `AdminTournamentsController` | `PUT` | `/v1/admin/tournaments/:id` | 53 | `TOURNAMENT_WRITE` | `TournamentEditor.tsx:131` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-010`) |
| `AdminTournamentsController` | `POST` | `/v1/admin/tournaments/:id/duplicate` | 59 | `TOURNAMENT_WRITE` | `TournamentEditor.tsx:155` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminTournamentsController` | `POST` | `/v1/admin/tournaments/:id/transition` | 65 | `TOURNAMENT_WRITE` | `TournamentEditor.tsx:145` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminTournamentsController` | `DELETE` | `/v1/admin/tournaments/:id` | 71 | `TOURNAMENT_WRITE` | `TournamentEditor.tsx:160` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminDuelsController` | `GET` | `/v1/admin/duels/stats` | 69 | `TOURNAMENT_READ` | `Duels.tsx:46` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminDuelsController` | `GET` | `/v1/admin/duels` | 75 | `TOURNAMENT_READ` | `Duels.tsx:49` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminDuelsController` | `GET` | `/v1/admin/duels/bots` | 81 | `TOURNAMENT_READ` | `Duels.tsx:50` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminDuelsController` | `POST` | `/v1/admin/duels/bots` | 87 | `CONFIG_WRITE` | `Duels.tsx:212` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminDuelsController` | `PUT` | `/v1/admin/duels/bots/:id` | 93 | `CONFIG_WRITE` | `Duels.tsx:212` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminDuelsController` | `POST` | `/v1/admin/duels/bots/:id/topup` | 99 | `CONFIG_WRITE` | `Duels.tsx:53` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminDuelsController` | `POST` | `/v1/admin/duels/bots/topup-all` | 105 | `CONFIG_WRITE` | `Duels.tsx:57` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminDuelsController` | `DELETE` | `/v1/admin/duels/bots/:id` | 111 | `CONFIG_WRITE` | `Duels.tsx:51` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminDuelsController` | `GET` | `/v1/admin/duels/bot-config` | 117 | `CONFIG_READ` | `PaidBotControls.tsx:49` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminDuelsController` | `PATCH` | `/v1/admin/duels/bot-config` | 123 | `CONFIG_WRITE` | `PaidBotControls.tsx:89` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-009`: `knowsAnswers` overridden on PAID rooms) |
| `AdminPaidDuelsController` | `GET` | `/v1/admin/paid-duels` | 139 | `TOURNAMENT_READ` | `PaidDuels.tsx:19` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`, hidden page not routed in `main.tsx`) |
| `AdminPaidDuelsController` | `POST` | `/v1/admin/paid-duels` | 145 | `TOURNAMENT_WRITE` | `PaidDuels.tsx:122` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`, hidden page) |
| `AdminPaidDuelsController` | `PATCH` | `/v1/admin/paid-duels/:id` | 151 | `TOURNAMENT_WRITE` | `PaidDuels.tsx:21` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`, hidden page) |
| `AdminPaidDuelsController` | `POST` | `/v1/admin/paid-duels/rooms/:id/cancel` | 157 | `TOURNAMENT_WRITE` | `PaidDuels.tsx:25` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`, hidden page) |
| `AdminProctorController` | `GET` | `/v1/admin/proctor/overview` | 137 | `PROCTOR_VIEW` | `Proctoring.tsx:78` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminProctorController` | `GET` | `/v1/admin/proctor/sessions` | 143 | `PROCTOR_VIEW` | `Proctoring.tsx:181` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminProctorController` | `GET` | `/v1/admin/proctor/sessions/:id` | 149 | `PROCTOR_VIEW` | `Proctoring.tsx:377` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminProctorController` | `GET` | `/v1/admin/proctor/flags` | 155 | `PROCTOR_VIEW` | `Proctoring.tsx:360` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminProctorController` | `POST` | `/v1/admin/proctor/flags/:id/review` | 161 | `PROCTOR_ACT` | `Proctoring.tsx:301` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminProctorController` | `POST` | `/v1/admin/proctor/sessions/:id/warn` | 168 | `PROCTOR_ACT` | `Proctoring.tsx:583-584` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminProctorController` | `POST` | `/v1/admin/proctor/sessions/:id/terminate` | 175 | `PROCTOR_ACT` | `Proctoring.tsx:583-586` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminProctorController` | `POST` | `/v1/admin/proctor/sessions/:id/block` | 182 | `PROCTOR_ACT` | `Proctoring.tsx:583-586` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminProctorController` | `POST` | `/v1/admin/proctor/sessions/:id/analyse` | 190 | `PROCTOR_ACT` | `Proctoring.tsx:381` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminProctorController` | `POST` | `/v1/admin/proctor/analysis/tournaments/:tournamentId` | 198 | `PROCTOR_ACT` | None | `BACKEND_ONLY` (`HIGH`) |
| `AdminProctorController` | `POST` | `/v1/admin/proctor/attempts/:attemptId/reinstate` | 205 | `PROCTOR_ACT` | `Proctoring.tsx:582` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminProctorController` | `POST` | `/v1/admin/proctor/sessions/:id/disqualify` | 212 | `PROCTOR_ACT` | `Proctoring.tsx:583-586` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminProctorController` | `POST` | `/v1/admin/proctor/sessions/:id/ban-device` | 219 | `PROCTOR_ACT` | `Proctoring.tsx:583-586` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminProctorController` | `GET` | `/v1/admin/proctor/banned-devices` | 226 | `PROCTOR_VIEW` | `Proctoring.tsx:629` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminProctorController` | `POST` | `/v1/admin/proctor/banned-devices/:id/lift` | 232 | `PROCTOR_ACT` | `Proctoring.tsx:631` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminProctorController` | `POST` | `/v1/admin/proctor/sessions/:id/flags` | 239 | `PROCTOR_ACT` | `Proctoring.tsx:585` (`kind === 'note'`) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminProctorController` | `POST` | `/v1/admin/proctor/sessions/:id/evidence` | 246 | `PROCTOR_ACT` | `LiveProctorVideo.tsx:84` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminProctorController` | `POST` | `/v1/admin/proctor/sessions/:id/live` | 254 | `PROCTOR_VIEW` | `LiveProctorVideo.tsx:25` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminProctorController` | `POST` | `/v1/admin/proctor/sessions/:id/live/stop` | 261 | `PROCTOR_VIEW` | `LiveProctorVideo.tsx:28,63` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminProctorController` | `GET` | `/v1/admin/proctor/live/status` | 268 | `PROCTOR_VIEW` | None | `BACKEND_ONLY` (`HIGH`) |
| `AdminProctorController` | `POST` | `/v1/admin/proctor/retention/run` | 274 | `PROCTOR_ACT` | None | `BACKEND_ONLY` (`HIGH`) |
| `AdminResultsController` | `GET` | `/v1/admin/results/:tournamentId` | 349 | `TOURNAMENT_READ` | `Results.tsx:44` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminResultsController` | `GET` | `/v1/admin/results/:tournamentId/attempts/:attemptId/proctor-events` | 355 | `TOURNAMENT_READ` | `Results.tsx:51` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminResultsController` | `POST` | `/v1/admin/results/:tournamentId/attempts/:attemptId/warn` | 361 | `RESULTS_WRITE` | `Results.tsx:99` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminResultsController` | `POST` | `/v1/admin/results/:tournamentId/generate` | 367 | `RESULTS_WRITE` | `Results.tsx:57` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminResultsController` | `POST` | `/v1/admin/results/:tournamentId/action` | 373 | `RESULTS_WRITE` | `Results.tsx:69` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminResultsController` | `POST` | `/v1/admin/results/:tournamentId/finalize` | 379 | `RESULTS_WRITE` | `Results.tsx:58` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminResultsController` | `POST` | `/v1/admin/results/:tournamentId/reopen` | 385 | `RESULTS_WRITE` | `Results.tsx:60` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminResultsController` | `POST` | `/v1/admin/results/:tournamentId/rewards` | 391 | `FINANCE_WRITE` | `Results.tsx:86` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |

---

### 5.8 Financial, Wallet & Referral: `AdminFinanceController`, `EnterprisePaymentsController`, `AdminWalletController`, `ReferralController` (40 Endpoints)

| Controller | Method | Full Route Path | Line | `@RequirePermission` | Admin UI Consumer(s) | Status & Confidence |
|---|---|---|---:|---|---|---|
| `AdminFinanceController` | `GET` | `/v1/admin/finance/summary` | 260 | `FINANCE_READ` | `Finance.tsx:66` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminFinanceController` | `GET` | `/v1/admin/finance/orders` | 271 | `FINANCE_READ` | `Finance.tsx:105` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminFinanceController` | `GET` | `/v1/admin/finance/orders/:id` | 286 | `FINANCE_READ` | `Finance.tsx:287` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminFinanceController` | `POST` | `/v1/admin/finance/orders/:id/refund` | 295 | `FINANCE_WRITE` | `Finance.tsx:291` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`, `ADM-017`: separate from `RefundWorkflow`) |
| `AdminFinanceController` | `GET` | `/v1/admin/finance/refunds` | 301 | `FINANCE_READ` | `Finance.tsx:156` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`, `ADM-017`) |
| `AdminFinanceController` | `POST` | `/v1/admin/finance/refunds/:id/approve` | 312 | `FINANCE_WRITE` | `Finance.tsx:158` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminFinanceController` | `POST` | `/v1/admin/finance/refunds/:id/reject` | 318 | `FINANCE_WRITE` | `Finance.tsx:158` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminFinanceController` | `GET` | `/v1/admin/finance/ledger` | 324 | `FINANCE_READ` | `Finance.tsx:221` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminFinanceController` | `GET` | `/v1/admin/finance/webhooks` | 337 | `FINANCE_READ` | `Finance.tsx:261` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterprisePaymentsController` | `GET` | `/v1/admin/enterprise/payments/providers/health` | 31 | `PAYMENTS_READ` | `PaymentOperations.tsx:243` | `STUB_OR_PLACEHOLDER` (`HIGH`, `ADM-018`: hardcoded 45ms latency & fixed limits) |
| `EnterprisePaymentsController` | `GET` | `/v1/admin/enterprise/payments/analytics` | 62 | `PAYMENTS_READ` | `PaymentOperations.tsx:249` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterprisePaymentsController` | `GET` | `/v1/admin/enterprise/payments/settlements` | 97 | `PAYMENTS_READ` | `PaymentOperations.tsx:254` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-018`: zero producer creates `Settlement` rows) |
| `EnterprisePaymentsController` | `POST` | `/v1/admin/enterprise/payments/settlements/:id/reconcile` | 112 | `PAYMENTS_WRITE` | `PaymentOperations.tsx:278` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-018`) |
| `EnterprisePaymentsController` | `GET` | `/v1/admin/enterprise/payments/chargebacks` | 144 | `PAYMENTS_READ` | `PaymentOperations.tsx:260` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-018`: zero producer creates `Chargeback` rows) |
| `EnterprisePaymentsController` | `PATCH` | `/v1/admin/enterprise/payments/chargebacks/:id` | 159 | `PAYMENTS_WRITE` | `PaymentOperations.tsx:303` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-018`) |
| `EnterprisePaymentsController` | `GET` | `/v1/admin/enterprise/payments/refunds` | 181 | `PAYMENTS_READ` | `PaymentOperations.tsx:266` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-017`: disjoint `RefundWorkflow` table) |
| `EnterprisePaymentsController` | `POST` | `/v1/admin/enterprise/payments/refunds/:id/process` | 193 | `PAYMENTS_WRITE` | `PaymentOperations.tsx:334` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-017`) |
| `EnterprisePaymentsController` | `PATCH` | `/v1/admin/enterprise/payments/refunds/:id` | 220 | `PAYMENTS_WRITE` | `PaymentOperations.tsx:336` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-017`) |
| `EnterprisePaymentsController` | `GET` | `/v1/admin/enterprise/payments/pci-compliance` | 246 | `PAYMENTS_READ` | `PaymentOperations.tsx:272` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`, reads static `pciComplianceCheck` table) |
| `EnterprisePaymentsController` | `PATCH` | `/v1/admin/enterprise/payments/pci-compliance/:id` | 252 | `PAYMENTS_WRITE` | `PaymentOperations.tsx:357` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminWalletController` | `GET` | `/v1/admin/wallet/overview` | 121 | `WALLET_READ` | `Wallet.tsx:26` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminWalletController` | `GET` | `/v1/admin/wallet/packs` | 129 | `WALLET_READ` | `Wallet.tsx:348` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminWalletController` | `POST` | `/v1/admin/wallet/packs` | 135 | `WALLET_WRITE` | `Wallet.tsx:354` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminWalletController` | `PUT` | `/v1/admin/wallet/packs/:id` | 143 | `WALLET_WRITE` | `Wallet.tsx:354` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminWalletController` | `DELETE` | `/v1/admin/wallet/packs/:id` | 153 | `WALLET_WRITE` | None | `BACKEND_ONLY` (`HIGH`) |
| `AdminWalletController` | `GET` | `/v1/admin/wallet/rewards` | 164 | `WALLET_READ` | `Wallet.tsx:192` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminWalletController` | `POST` | `/v1/admin/wallet/rewards` | 180 | `WALLET_WRITE` | `Wallet.tsx:238` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminWalletController` | `PUT` | `/v1/admin/wallet/rewards/:id` | 188 | `WALLET_WRITE` | `Wallet.tsx:238` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminWalletController` | `POST` | `/v1/admin/wallet/rewards/image` | 199 | `WALLET_WRITE` | `Wallet.tsx:248` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminWalletController` | `GET` | `/v1/admin/wallet/rewards/:id/codes` | 207 | `WALLET_WRITE` | `Wallet.tsx:304` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminWalletController` | `POST` | `/v1/admin/wallet/rewards/:id/codes` | 218 | `WALLET_WRITE` | `Wallet.tsx:325` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminWalletController` | `DELETE` | `/v1/admin/wallet/rewards/:id/codes/unused` | 232 | `WALLET_WRITE` | `Wallet.tsx:326` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminWalletController` | `GET` | `/v1/admin/wallet/redemptions` | 242 | `WALLET_READ` | `Wallet.tsx:83` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminWalletController` | `POST` | `/v1/admin/wallet/redemptions/:id/action` | 248 | `WALLET_WRITE` | `Wallet.tsx:140` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminWalletController` | `GET` | `/v1/admin/wallet/redemptions/shipping.csv` | 256 | `WALLET_WRITE` | `Wallet.tsx:88` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminWalletController` | `GET` | `/v1/admin/wallet/users/:userId` | 275 | `WALLET_READ` | `Wallet.tsx:429` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminWalletController` | `POST` | `/v1/admin/wallet/users/:userId/adjust` | 281 | `WALLET_WRITE` | `Wallet.tsx:432` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminWalletController` | `POST` | `/v1/admin/wallet/users/:userId/freeze` | 288 | `WALLET_WRITE` | `Wallet.tsx:441` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminWalletController` | `GET` | `/v1/admin/wallet/transactions` | 296 | `WALLET_READ` | None | `BACKEND_ONLY` (`HIGH`) |
| `ReferralController` | `GET` | `/v1/referral/admin/stats` | 31 | `WALLET_READ` | `Wallet.tsx:515` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |

---

### 5.9 Support, Notifications, CMS, AppConfig & Pet: `AdminSupportController`, `AdminNotificationsController`, `AdminCmsController`, `AdminConfigController`, `AdminPetController` (39 Endpoints)

| Controller | Method | Full Route Path | Line | `@RequirePermission` | Admin UI Consumer(s) | Status & Confidence |
|---|---|---|---:|---|---|---|
| `AdminSupportController` | `GET` | `/v1/admin/support/tickets` | 409 | `SUPPORT_READ` | `Support.tsx:35` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminSupportController` | `GET` | `/v1/admin/support/tickets/:id` | 421 | `SUPPORT_READ` | `Support.tsx:77` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminSupportController` | `POST` | `/v1/admin/support/tickets/:id/reply` | 429 | `SUPPORT_WRITE` | `Support.tsx:80` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminSupportController` | `POST` | `/v1/admin/support/users/:userId/delete` | 441 | `USERS_WRITE` | `Support.tsx:84` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminSupportController` | `GET` | `/v1/admin/support/faqs` | 471 | `SUPPORT_READ` | `Support.tsx:161` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminSupportController` | `POST` | `/v1/admin/support/faqs` | 477 | `SUPPORT_WRITE` | `Support.tsx:201` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminSupportController` | `PUT` | `/v1/admin/support/faqs/:id` | 485 | `SUPPORT_WRITE` | `Support.tsx:201` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminSupportController` | `DELETE` | `/v1/admin/support/faqs/:id` | 493 | `SUPPORT_WRITE` | `Support.tsx:162` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminNotificationsController` | `GET` | `/v1/admin/notifications/status` | 71 | `SUPPORT_READ` | `Notifications.tsx:319` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminNotificationsController` | `GET` | `/v1/admin/notifications/templates` | 89 | `SUPPORT_READ` | `Notifications.tsx:231` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminNotificationsController` | `PUT` | `/v1/admin/notifications/templates/:key` | 105 | `NOTIFY` | `Notifications.tsx:233` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminNotificationsController` | `DELETE` | `/v1/admin/notifications/templates/:key` | 116 | `NOTIFY` | `Notifications.tsx:236` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminNotificationsController` | `GET` | `/v1/admin/notifications/campaigns` | 126 | `SUPPORT_READ` | `Notifications.tsx:200` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminNotificationsController` | `POST` | `/v1/admin/notifications/campaigns/preview` | 132 | `NOTIFY` | `Notifications.tsx:67` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminNotificationsController` | `POST` | `/v1/admin/notifications/campaigns` | 139 | `NOTIFY` | `Notifications.tsx:69` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminNotificationsController` | `POST` | `/v1/admin/notifications/campaigns/:id/cancel` | 145 | `NOTIFY` | `Notifications.tsx:201` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminNotificationsController` | `POST` | `/v1/admin/notifications/test` | 152 | `NOTIFY` | `Notifications.tsx:320` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminNotificationsController` | `GET` | `/v1/admin/notifications/deliveries` | 164 | `SUPPORT_READ` | `Notifications.tsx:288` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminNotificationsController` | `GET` | `/v1/admin/notifications/jobs` | 183 | `SUPPORT_READ` | None | `BACKEND_ONLY` (`HIGH`) |
| `AdminCmsController` | `POST` | `/v1/admin/cms/banners/image` | 234 | `CMS_WRITE` | `Cms.tsx:221` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminCmsController` | `POST` | `/v1/admin/cms/banners/video` | 243 | `CMS_WRITE` | `Cms.tsx:236` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminCmsController` | `GET` | `/v1/admin/cms/banners` | 251 | `TOURNAMENT_READ` | `Cms.tsx:43`, `Store.tsx:277` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminCmsController` | `POST` | `/v1/admin/cms/banners` | 257 | `CMS_WRITE` | `Cms.tsx:258` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminCmsController` | `PUT` | `/v1/admin/cms/banners/:id` | 265 | `CMS_WRITE` | `Cms.tsx:258` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminCmsController` | `DELETE` | `/v1/admin/cms/banners/:id` | 275 | `CMS_WRITE` | `Cms.tsx:64`, `Store.tsx:341` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminCmsController` | `GET` | `/v1/admin/cms/sections` | 285 | `TOURNAMENT_READ` | `Cms.tsx:44` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminCmsController` | `PUT` | `/v1/admin/cms/sections` | 291 | `CMS_WRITE` | `Cms.tsx:54` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminConfigController` | `GET` | `/v1/admin/config` | 23 | `CONFIG_READ` | `Settings.tsx:341,444`, `PetStudio.tsx:818`, `PaidBotControls.tsx:55`, `Store.tsx:288` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminConfigController` | `GET` | `/v1/admin/config/:key/history` | 29 | `CONFIG_READ` | `Settings.tsx:663`, `PetStudio.tsx:819` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminConfigController` | `POST` | `/v1/admin/config/:key/preview` | 35 | `CONFIG_WRITE` | `Settings.tsx:462` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminConfigController` | `POST` | `/v1/admin/config/:key/restore` | 41 | `CONFIG_WRITE` | `Settings.tsx:652`, `PetStudio.tsx:1024` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminConfigController` | `PUT` | `/v1/admin/config/:key` | 47 | `CONFIG_WRITE` | `Settings.tsx:430`, `PetStudio.tsx:983,989`, `PaidBotControls.tsx:111` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`, selected keys `CONFIGURED_BUT_NOT_CONSUMED` — see `ADMIN-TO-RUNTIME-MATRIX.md`) |
| `AdminPetController` | `GET` | `/v1/admin/pet/analytics` | 159 | `CONFIG_READ` | `PetStudio.tsx:822`, `BusinessIntelligence.tsx:169` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminPetController` | `GET` | `/v1/admin/pet/collective-model` | 165 | `CONFIG_READ` | `PetStudio.tsx:827`, `PetStudioPanels.tsx:3126` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminPetController` | `POST` | `/v1/admin/pet/collective-model/retrain` | 171 | `CONFIG_WRITE` | `lib/api.ts:644` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminPetController` | `POST` | `/v1/admin/pet/collective-model/train` | 177 | `CONFIG_WRITE` | `lib/api.ts:639` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminPetController` | `POST` | `/v1/admin/pet/kill-switch` | 204 | `CONFIG_WRITE` | `PetStudio.tsx:924` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminPetController` | `GET` | `/v1/admin/pet/psychology-summary` | 223 | `CONFIG_READ` | `PetStudioPanels.tsx:3132` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminPetController` | `POST` | `/v1/admin/pet/simulate` | 229 | `CONFIG_READ` | `PetStudio.tsx:685` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |

---

### 5.10 Enterprise Monitoring & Analytics: `EnterpriseMonitoringController` & `EnterpriseAnalyticsController` (29 Endpoints)

| Controller | Method | Full Route Path | Line | `@RequirePermission` | Admin UI Consumer(s) | Status & Confidence |
|---|---|---|---:|---|---|---|
| `EnterpriseMonitoringController` | `GET` | `/v1/admin/enterprise/monitoring/latency` | 26 | `MONITORING_READ` (class) | `ApiMonitoring.tsx:174` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseMonitoringController` | `GET` | `/v1/admin/enterprise/monitoring/error-rate` | 32 | `MONITORING_READ` (class) | `ApiMonitoring.tsx:183` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-006`: `RequestLog.responseBody` saved as `null`, `topErrors` empty) |
| `EnterpriseMonitoringController` | `GET` | `/v1/admin/enterprise/monitoring/dependencies` | 38 | `MONITORING_READ` (class) | `ApiMonitoring.tsx:199` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseMonitoringController` | `GET` | `/v1/admin/enterprise/monitoring/throughput` | 41 | `MONITORING_READ` (class) | `ApiMonitoring.tsx:192` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseMonitoringController` | `GET` | `/v1/admin/enterprise/monitoring/live` | 54 | `MONITORING_READ` (class) | `ApiMonitoring.tsx:166` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseMonitoringController` | `GET` | `/v1/admin/enterprise/monitoring/business` | 68 | `MONITORING_READ` (class) | `BusinessIntelligence.tsx:143` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-007`: fails for `ANALYTICS_READ` without `MONITORING_READ`) |
| `EnterpriseMonitoringController` | `GET` | `/v1/admin/enterprise/monitoring/slos` | 74 | `MONITORING_READ` (class) | `ApiMonitoring.tsx:205` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseMonitoringController` | `GET` | `/v1/admin/enterprise/monitoring/dashboards` | 79 | `MONITORING_READ` (class) | `ApiMonitoring.tsx:211` | `STUB_OR_PLACEHOLDER` (`HIGH`, `ADM-005`: custom widget query engine absent) |
| `EnterpriseMonitoringController` | `POST` | `/v1/admin/enterprise/monitoring/dashboards` | 97 | `MONITORING_WRITE` | `ApiMonitoring.tsx:965` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseMonitoringController` | `DELETE` | `/v1/admin/enterprise/monitoring/dashboards/:id` | 126 | `MONITORING_WRITE` | None | `BACKEND_ONLY` (`HIGH`) |
| `EnterpriseMonitoringController` | `GET` | `/v1/admin/enterprise/monitoring/widgets` | 143 | `MONITORING_READ` (class) | None | `BACKEND_ONLY` (`HIGH`) |
| `EnterpriseMonitoringController` | `POST` | `/v1/admin/enterprise/monitoring/widgets` | 148 | `MONITORING_WRITE` | `ApiMonitoring.tsx:1021` | `STUB_OR_PLACEHOLDER` (`HIGH`, `ADM-005`) |
| `EnterpriseMonitoringController` | `PATCH` | `/v1/admin/enterprise/monitoring/widgets/:id` | 175 | `MONITORING_WRITE` | None | `BACKEND_ONLY` (`HIGH`) |
| `EnterpriseMonitoringController` | `DELETE` | `/v1/admin/enterprise/monitoring/widgets/:id` | 201 | `MONITORING_WRITE` | `ApiMonitoring.tsx:229` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseAnalyticsController` | `GET` | `/v1/admin/enterprise/analytics/live` | 49 | `ANALYTICS_READ` (class) | `lib/api.ts:579` (`UserIntelligence.tsx`) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseAnalyticsController` | `GET` | `/v1/admin/enterprise/analytics/overview` | 84 | `ANALYTICS_READ` (class) | `lib/api.ts:574` (`UserIntelligence.tsx`) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseAnalyticsController` | `GET` | `/v1/admin/enterprise/analytics/pages` | 161 | `ANALYTICS_READ` (class) | `lib/api.ts:598` (`UserIntelligence.tsx`) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseAnalyticsController` | `GET` | `/v1/admin/enterprise/analytics/elements` | 229 | `ANALYTICS_READ` (class) | `lib/api.ts:609` (`UserIntelligence.tsx`) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseAnalyticsController` | `GET` | `/v1/admin/enterprise/analytics/search` | 237 | `ANALYTICS_READ` (class) | `UserIntelligence.tsx:336` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseAnalyticsController` | `GET` | `/v1/admin/enterprise/analytics/user/:userId/overview` | 286 | `ANALYTICS_READ` (class) | `UserIntelligence.tsx:1694`, `Users.tsx:132` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-028`: Pet revenue/coin key mismatch) |
| `EnterpriseAnalyticsController` | `GET` | `/v1/admin/enterprise/analytics/user/:userId/journey` | 414 | `ANALYTICS_READ` (class) | `UserIntelligence.tsx:297`, `Users.tsx:138` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseAnalyticsController` | `GET` | `/v1/admin/enterprise/analytics/sessions` | 502 | `ANALYTICS_READ` (class) | `lib/api.ts:581`, `UserIntelligence.tsx:251` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseAnalyticsController` | `GET` | `/v1/admin/enterprise/analytics/sessions/:sessionId` | 521 | `ANALYTICS_READ` (class) | `UserIntelligence.tsx:349` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseAnalyticsController` | `POST` | `/v1/admin/enterprise/analytics/funnel` | 560 | `ANALYTICS_READ` (class) | `UserIntelligence.tsx:415` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseAnalyticsController` | `GET` | `/v1/admin/enterprise/analytics/funnels` | 569 | `ANALYTICS_READ` (class) | `BusinessIntelligence.tsx:159` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseAnalyticsController` | `GET` | `/v1/admin/enterprise/analytics/retention` | 607 | `ANALYTICS_READ` (class) | `UserIntelligence.tsx:312` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseAnalyticsController` | `GET` | `/v1/admin/enterprise/analytics/heatmap/:route` | 615 | `ANALYTICS_READ` (class) | `lib/api.ts:624` (`UserIntelligence.tsx`) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseAnalyticsController` | `GET` | `/v1/admin/enterprise/analytics/features` | 711 | `ANALYTICS_READ` (class) | `BusinessIntelligence.tsx:152` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseAnalyticsController` | `GET` | `/v1/admin/enterprise/analytics/ltv` | 718 | `ANALYTICS_READ` (class) | `BusinessIntelligence.tsx:164` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |

---

### 5.11 Security, Operations & Exports: `EnterpriseSecurityController`, `EnterpriseOperationsController`, `EnterpriseExportsController` (61 Endpoints)

| Controller | Method | Full Route Path | Line | `@RequirePermission` | Admin UI Consumer(s) | Status & Confidence |
|---|---|---|---:|---|---|---|
| `EnterpriseSecurityController` | `GET` | `/v1/admin/enterprise/security/blocked-ips` | 32 | `SECURITY_READ` | `SecurityDashboard.tsx:144` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseSecurityController` | `POST` | `/v1/admin/enterprise/security/blocked-ips` | 38 | `SECURITY_WRITE` | `SecurityDashboard.tsx:970` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseSecurityController` | `DELETE` | `/v1/admin/enterprise/security/blocked-ips/:id` | 66 | `SECURITY_WRITE` | `SecurityDashboard.tsx:205` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseSecurityController` | `GET` | `/v1/admin/enterprise/security/blocked-devices` | 77 | `SECURITY_READ` | `SecurityDashboard.tsx:149` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseSecurityController` | `POST` | `/v1/admin/enterprise/security/blocked-devices` | 83 | `SECURITY_WRITE` | `SecurityDashboard.tsx:1029` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseSecurityController` | `DELETE` | `/v1/admin/enterprise/security/blocked-devices/:id` | 110 | `SECURITY_WRITE` | `SecurityDashboard.tsx:219` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseSecurityController` | `GET` | `/v1/admin/enterprise/security/rate-limits` | 121 | `SECURITY_READ` | `SecurityDashboard.tsx:154` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseSecurityController` | `POST` | `/v1/admin/enterprise/security/rate-limits` | 127 | `SECURITY_WRITE` | `SecurityDashboard.tsx:1112` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-021`: `user`/`composite` scope falls back to IP) |
| `EnterpriseSecurityController` | `PATCH` | `/v1/admin/enterprise/security/rate-limits/:id` | 144 | `SECURITY_WRITE` | `SecurityDashboard.tsx:233,1107` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-021`) |
| `EnterpriseSecurityController` | `DELETE` | `/v1/admin/enterprise/security/rate-limits/:id` | 170 | `SECURITY_WRITE` | `SecurityDashboard.tsx:251` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseSecurityController` | `GET` | `/v1/admin/enterprise/security/waf-rules` | 181 | `SECURITY_READ` | `SecurityDashboard.tsx:159` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseSecurityController` | `POST` | `/v1/admin/enterprise/security/waf-rules` | 187 | `SECURITY_WRITE` | `SecurityDashboard.tsx:1215` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-022`: `target`/`challenge`/`rate_limit` partial) |
| `EnterpriseSecurityController` | `PATCH` | `/v1/admin/enterprise/security/waf-rules/:id` | 210 | `SECURITY_WRITE` | `SecurityDashboard.tsx:265,1210` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-022`) |
| `EnterpriseSecurityController` | `DELETE` | `/v1/admin/enterprise/security/waf-rules/:id` | 236 | `SECURITY_WRITE` | `SecurityDashboard.tsx:283` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseSecurityController` | `POST` | `/v1/admin/enterprise/security/waf-rules/test` | 247 | `SECURITY_READ` | `SecurityDashboard.tsx:1311` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseSecurityController` | `GET` | `/v1/admin/enterprise/security/fraud-alerts` | 264 | `SECURITY_READ` | `SecurityDashboard.tsx:164` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseSecurityController` | `POST` | `/v1/admin/enterprise/security/fraud-alerts/scan` | 270 | `SECURITY_WRITE` | `SecurityDashboard.tsx:298` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseSecurityController` | `PATCH` | `/v1/admin/enterprise/security/fraud-alerts/:id` | 278 | `SECURITY_WRITE` | `SecurityDashboard.tsx:1510` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseSecurityController` | `GET` | `/v1/admin/enterprise/security/coin-integrity` | 320 | `SECURITY_READ` | `SecurityDashboard.tsx:1389` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseSecurityController` | `POST` | `/v1/admin/enterprise/security/coin-integrity/verify` | 326 | `SECURITY_WRITE` | `SecurityDashboard.tsx:1401` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseSecurityController` | `GET` | `/v1/admin/enterprise/security/owasp-status` | 390 | `SECURITY_READ` | `SecurityDashboard.tsx:169` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseSecurityController` | `GET` | `/v1/admin/enterprise/security/live` | 446 | `SECURITY_READ` | `SecurityDashboard.tsx:174` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseOperationsController` | `GET` | `/v1/admin/enterprise/incidents/runbooks` | 167 | `INCIDENTS_READ` | `IncidentResponse.tsx:173` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseOperationsController` | `POST` | `/v1/admin/enterprise/incidents/runbooks` | 173 | `INCIDENTS_WRITE` | `IncidentResponse.tsx:1105` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseOperationsController` | `PATCH` | `/v1/admin/enterprise/incidents/runbooks/:id` | 192 | `INCIDENTS_WRITE` | None | `BACKEND_ONLY` (`HIGH`) |
| `EnterpriseOperationsController` | `DELETE` | `/v1/admin/enterprise/incidents/runbooks/:id` | 215 | `INCIDENTS_WRITE` | `IncidentResponse.tsx:261` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseOperationsController` | `GET` | `/v1/admin/enterprise/incidents/maintenance` | 227 | `INCIDENTS_READ` | `IncidentResponse.tsx:178` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseOperationsController` | `GET` | `/v1/admin/enterprise/incidents/maintenance/active` | 233 | `INCIDENTS_READ` | `IncidentResponse.tsx:188` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-023`: advisory only, does not block API traffic) |
| `EnterpriseOperationsController` | `POST` | `/v1/admin/enterprise/incidents/maintenance` | 242 | `INCIDENTS_WRITE` | `IncidentResponse.tsx:1169` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-023`) |
| `EnterpriseOperationsController` | `PATCH` | `/v1/admin/enterprise/incidents/maintenance/:id` | 273 | `INCIDENTS_WRITE` | `IncidentResponse.tsx:274` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-023`) |
| `EnterpriseOperationsController` | `GET` | `/v1/admin/enterprise/incidents/alert-rules` | 311 | `INCIDENTS_READ` | `IncidentResponse.tsx:183` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseOperationsController` | `POST` | `/v1/admin/enterprise/incidents/alert-rules` | 317 | `INCIDENTS_WRITE` | `IncidentResponse.tsx:1250` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-024`: manual evaluation only, zero cron) |
| `EnterpriseOperationsController` | `POST` | `/v1/admin/enterprise/incidents/alert-rules/evaluate` | 344 | `INCIDENTS_WRITE` | `IncidentResponse.tsx:322` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-024`) |
| `EnterpriseOperationsController` | `PATCH` | `/v1/admin/enterprise/incidents/alert-rules/:id` | 433 | `INCIDENTS_WRITE` | `IncidentResponse.tsx:290` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-024`) |
| `EnterpriseOperationsController` | `DELETE` | `/v1/admin/enterprise/incidents/alert-rules/:id` | 466 | `INCIDENTS_WRITE` | `IncidentResponse.tsx:307` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseOperationsController` | `GET` | `/v1/admin/enterprise/incidents/postmortems` | 478 | `INCIDENTS_READ` | `IncidentResponse.tsx:194` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseOperationsController` | `POST` | `/v1/admin/enterprise/incidents/postmortems` | 488 | `INCIDENTS_WRITE` | `IncidentResponse.tsx:1364` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseOperationsController` | `PATCH` | `/v1/admin/enterprise/incidents/postmortems/:id` | 520 | `INCIDENTS_WRITE` | `IncidentResponse.tsx:340` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseOperationsController` | `GET` | `/v1/admin/enterprise/incidents/experiments` | 554 | `ANALYTICS_READ` | `BusinessIntelligence.tsx:175` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseOperationsController` | `GET` | `/v1/admin/enterprise/incidents` | 690 | `INCIDENTS_READ` | `IncidentResponse.tsx:163` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseOperationsController` | `POST` | `/v1/admin/enterprise/incidents` | 707 | `INCIDENTS_WRITE` | `IncidentForm.tsx:9` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseOperationsController` | `PATCH` | `/v1/admin/enterprise/incidents/:id` | 730 | `INCIDENTS_WRITE` | `IncidentForm.tsx:24` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseOperationsController` | `POST` | `/v1/admin/enterprise/incidents/:id/comments` | 767 | `INCIDENTS_WRITE` | `IncidentResponse.tsx:200` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseOperationsController` | `POST` | `/v1/admin/enterprise/incidents/:id/runbook/:runbookId/step` | 797 | `INCIDENTS_WRITE` | `IncidentResponse.tsx:234` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseExportsController` | `GET` | `/v1/admin/enterprise/exports/jobs` | 67 | `EXPORTS_READ` | `DataExport.tsx:249` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseExportsController` | `POST` | `/v1/admin/enterprise/exports/jobs` | 82 | `EXPORTS_WRITE` | `DataExport.tsx:298` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseExportsController` | `POST` | `/v1/admin/enterprise/exports/jobs/:id/process` | 102 | `EXPORTS_WRITE` | `DataExport.tsx:303,321` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-025`: `financial` queries `Order` instead of `LedgerEntry`, `full_backup` emits 1 summary row) |
| `EnterpriseExportsController` | `GET` | `/v1/admin/enterprise/exports/jobs/:id/download` | 186 | `EXPORTS_READ` | `DataExport.tsx:287` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseExportsController` | `DELETE` | `/v1/admin/enterprise/exports/jobs/:id` | 202 | `EXPORTS_WRITE` | `DataExport.tsx:335` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseExportsController` | `GET` | `/v1/admin/enterprise/exports/gdpr` | 214 | `EXPORTS_READ` | `DataExport.tsx:261` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseExportsController` | `POST` | `/v1/admin/enterprise/exports/gdpr` | 232 | `EXPORTS_WRITE` | `DataExport.tsx:347` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseExportsController` | `POST` | `/v1/admin/enterprise/exports/gdpr/:id/process` | 253 | `EXPORTS_WRITE` | `DataExport.tsx:359` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseExportsController` | `GET` | `/v1/admin/enterprise/exports/scheduled` | 308 | `EXPORTS_READ` | `DataExport.tsx:268` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseExportsController` | `POST` | `/v1/admin/enterprise/exports/scheduled` | 317 | `EXPORTS_WRITE` | `DataExport.tsx:379` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-027`: zero cron scheduler) |
| `EnterpriseExportsController` | `PATCH` | `/v1/admin/enterprise/exports/scheduled/:id` | 343 | `EXPORTS_WRITE` | `DataExport.tsx:400` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-027`) |
| `EnterpriseExportsController` | `DELETE` | `/v1/admin/enterprise/exports/scheduled/:id` | 358 | `EXPORTS_WRITE` | `DataExport.tsx:413` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseExportsController` | `POST` | `/v1/admin/enterprise/exports/scheduled/run` | 366 | `EXPORTS_WRITE` | `DataExport.tsx:423` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseExportsController` | `GET` | `/v1/admin/enterprise/exports/retention` | 392 | `EXPORTS_READ` | `DataExport.tsx:274` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseExportsController` | `POST` | `/v1/admin/enterprise/exports/retention` | 398 | `EXPORTS_WRITE` | `DataExport.tsx:440` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-027`: zero cron scheduler) |
| `EnterpriseExportsController` | `PATCH` | `/v1/admin/enterprise/exports/retention/:id` | 425 | `EXPORTS_WRITE` | `DataExport.tsx:453` | `PARTIALLY_IMPLEMENTED` (`HIGH`, `ADM-027`) |
| `EnterpriseExportsController` | `POST` | `/v1/admin/enterprise/exports/retention/run` | 443 | `EXPORTS_WRITE` | `DataExport.tsx:467` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |

---

## 6. Consolidated `BACKEND_ONLY` (Unconsumed Admin Endpoints — 14 Total)

1. `GET /v1/admin/auth/me` (`admin.controller.ts:126`) — Session hydrated from `/login` & `/refresh` local storage instead (`BACKEND_ONLY`).
2. `GET /v1/admin/taxonomy/topics` (`catalog.controller.ts:593`) — `Taxonomy.tsx` loads `/tree`; `question-bank.ts` only wraps `chapters` & `subtopics` (`BACKEND_ONLY`).
3. `GET /v1/admin/ai/models` (`ai.controller.ts:125`) — `Settings.tsx:64` renders static hardcoded dropdown options (`BACKEND_ONLY`).
4. `POST /v1/admin/ai/proctoring-summary` (`ai.controller.ts:193`) — `Proctoring.tsx` calls `/v1/admin/proctor/sessions/:id/analyse` instead (`BACKEND_ONLY`).
5. `POST /v1/admin/proctor/analysis/tournaments/:tournamentId` (`proctoring.controller.ts:198`) — Batch tournament AI analysis not surfaced in UI (`BACKEND_ONLY`).
6. `GET /v1/admin/proctor/live/status` (`proctoring.controller.ts:268`) — LiveKit proctor server status check not called (`BACKEND_ONLY`).
7. `POST /v1/admin/proctor/retention/run` (`proctoring.controller.ts:274`) — Manual retention purge not exposed in UI (`BACKEND_ONLY`).
8. `DELETE /v1/admin/wallet/packs/:id` (`wallet.controller.ts:153`) — `Wallet.tsx` creates/edits/deactivates packs instead of deleting (`BACKEND_ONLY`).
9. `GET /v1/admin/wallet/transactions` (`wallet.controller.ts:296`) — Global wallet transaction stream unused; UI shows per-user ledger (`BACKEND_ONLY`).
10. `GET /v1/admin/notifications/jobs` (`notifications.controller.ts:183`) — BullMQ push queue job feed unused in `Notifications.tsx` (`BACKEND_ONLY`).
11. `DELETE /v1/admin/enterprise/monitoring/dashboards/:id` (`enterprise.controller.ts:126`) — No dashboard delete button in `ApiMonitoring.tsx` (`BACKEND_ONLY`).
12. `GET /v1/admin/enterprise/monitoring/widgets` (`enterprise.controller.ts:143`) — `GET /dashboards` embeds widgets directly (`BACKEND_ONLY`).
13. `PATCH /v1/admin/enterprise/monitoring/widgets/:id` (`enterprise.controller.ts:175`) — `ApiMonitoring.tsx` supports add & delete only (`BACKEND_ONLY`).
14. `PATCH /v1/admin/enterprise/incidents/runbooks/:id` (`enterprise-operations.controller.ts:192`) — `IncidentResponse.tsx` only creates & deletes runbooks (`BACKEND_ONLY`).

---

## 7. Known Limitations, Edge Cases & Related Documents

- **Hidden Frontend Consumer (`AdminPaidDuelsController`):** All 4 endpoints under `/v1/admin/paid-duels` are wired inside `apps/admin/src/pages/PaidDuels.tsx`, which has **no route** in `apps/admin/src/main.tsx` (`PRESENT_BUT_UNREACHABLE`).
- **Disjoint & Unpopulated Operational Tables:** `/v1/admin/enterprise/payments/{refunds,settlements,chargebacks}` (`EnterprisePaymentsController`) query empty or disjoint models (`RefundWorkflow`, `Settlement`, `Chargeback`) separate from `AdminFinanceController` (`Refund`, `Order`, `LedgerEntry`) (`ADM-017`, `ADM-018`).
- **Missing Automated Schedulers:** Alert rules, maintenance windows, scheduled exports, and retention policies rely solely on manual `POST .../evaluate` or `POST .../run` triggers (`ADM-023`, `ADM-024`, `ADM-027`).
- **Related Documents:**
  - `ADMIN-OVERVIEW.md`
  - `COMPLETE-ADMIN-ROUTES.md`
  - `ADMIN-PERMISSIONS.md`
  - `ADMIN-CONTROL-INVENTORY.md`
  - `ADMIN-TO-RUNTIME-MATRIX.md`
  - Domain architectures: `CONTENT-MANAGEMENT.md`, `FINANCIAL-MANAGEMENT.md`, `COMPETITION-MANAGEMENT.md`, `USER-MANAGEMENT.md`, `FEATURE-FLAGS-AND-CONFIGURATION.md`
