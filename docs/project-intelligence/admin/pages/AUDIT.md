# Page Doc: Audit Log & Diagnostics (`Audit.tsx`)

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree

---

## 1. Scope & Investigation Methodology

Full line-by-line review of `apps/admin/src/pages/Audit.tsx`, `apps/admin/src/lib/diagnostics.ts`, `apps/admin/src/lib/diagnostics-react.ts`, and `AdminController.auditLog` in `apps/api/src/admin/admin.controller.ts`.

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/admin/src/pages/Audit.tsx` | 197 | 1-197 |
| `apps/admin/src/lib/diagnostics.ts` | 150 | 1-150 |
| `apps/admin/src/lib/diagnostics-react.ts` | 13 | 1-13 |
| `apps/api/src/admin/admin.controller.ts` | 511 | 441-511 |
| `apps/api/prisma/schema.prisma` | 3217 | *(AuditEvent writes checked via enterprise & ops searches)* |

---

## 3. Actual Implementation & Controls

**Status**: `IMPLEMENTED_SOURCE_VERIFIED` · **Confidence**: `HIGH`

- **Route & Guard**: `/audit`, gated by `audit.read` (held by `SUPER_ADMIN`, `OPERATIONS`, `FINANCE`, `FRAUD`, `SECURITY`, `DATA_OFFICER`).
- **Server Audit Explorer (`Audit.tsx:41-158,178-194`)**:
  - Queries `GET /v1/admin/audit?entityType=&q=&page=&pageSize=30`.
  - Backend (`admin.controller.ts:471-510`) joins `Actor` names/emails from `adminUser` where `actorType === 'ADMIN'` and searches case-insensitively across `action`, `entityType`, and `entityId`. Note API also supports `?entityId=`, `?actorId=`, `?action=` query params, though the UI only exposes `entityType` and free-text `q`.
  - Renders `createdAt`, actor name or `SYSTEM`/`USER` badge + `ip`, `action` (monospace), `entityType` + `entityId`, and a `Details` button whenever `before`, `after`, or `meta` is non-null, opening a diff modal.
- **Browser Session Telemetry Panel (`Audit.tsx:64-95,160-176`)**:
  - Reads live `sessionStorage['tw_admin_diag_v1']` via `useDiagnosticsSnapshot()`.
  - Displays the latest 15 browser API calls, conflicts (`config_conflict`), validation/UI errors (`ui_error`), statuses, latencies, and an action button copying a sanitized JSON diagnostics bundle (including `p50Ms`/`p95Ms`, `errorCount`, active route, theme, and last 80 entries) to clipboard (`diagnostics.ts:116-129`).

---

## 4. Known Limitations & Gaps (`PARTIALLY_IMPLEMENTED`)

- **Incomplete `ENTITIES` Filter Dropdown (`Audit.tsx:22-56`)**: The hardcoded 33-value dropdown lists `SystemError`, `ClientDiagnostic`, `AppConfig`, `AdminUser`, `User`, `Question`, `ImportBatch`, `Test`, `TestSeries`, `Coupon`, `Tournament`, `ResultVersion`, `ProctorSession`, `Attempt`, `BannedDevice`, `Order`, `Refund`, `Redemption`, `DuelRoom`, `DuelOffer`, `BotPersona`, `Banner`, `HomeSection`, `SupportTicket`, `Faq`, `NotificationCampaign`, `NotificationTemplate`, `CoinPack`, `RewardItem`, `Exam`, `Subject`, `Topic`.
  - It **omits** numerous audited enterprise and commerce entities written by backend controllers, including `CustomDashboard`, `DashboardWidget`, `Incident`, `Runbook`, `MaintenanceWindow`, `AlertRule`, `PostMortem`, `BlockedIP`, `BlockedDevice`, `WAFRule`, `RateLimitRule`, `FraudAlert`, `ScheduledExport`, `DataRetentionPolicy`, `GDPRRequest`, `DataExport`, `Settlement`, `Chargeback`, `RefundWorkflow`, `StoreSection`, `StoreCollection`, and `StoreDiscountEvent`. Operators must select `"All entities"` and type them into the search bar to find those records. (`PARTIALLY_IMPLEMENTED`, Confidence: `HIGH`).

---

## 5. Related Documents

- [ADMIN-OVERVIEW.md](../ADMIN-OVERVIEW.md)
- [ADMIN-PERMISSIONS.md](../ADMIN-PERMISSIONS.md)
