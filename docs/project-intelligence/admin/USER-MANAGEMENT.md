# Domain Investigation: User Management, Support, Notifications, Security & Operations

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present; investigation strictly read-only on application code)

---

## 1. Scope & Investigation Methodology

End-to-end investigation of student identity/CRM, support/GDPR anonymization, push/inbox notifications, security firewall/fraud enforcement, incident/runbook/maintenance/alert response, data export/retention, admin RBAC governance, and immutable auditing across **10 workspace areas (15 routes)**:
- Students (`Users`, `UserIntelligence`)
- Support & Notifications (`Support` + `TicketPage`, `Notifications`)
- Security & Ops (`SecurityDashboard`, `IncidentResponse` across `/incidents`, `/runbooks`, `/maintenance`, `/alerts`, `ApiMonitoring`, `DataExport` across `/exports`, `/gdpr`)
- Governance (`Admins`, `Audit`)

Every UI action, filter, modal, and background setting was traced through NestJS controllers (`AdminController`, `AdminSupportController`, `AdminNotificationsController`, `EnterpriseSecurityController`, `EnterpriseOperationsController`, `EnterpriseExportsController`), `SecurityEnforcerMiddleware`, `TelemetryService`, `CampaignsService`, `NotificationScheduler`, and `PushWorker`.

---

## 2. Source Files Inspected

| Domain | Files Inspected (100% Full Line-by-Line unless noted) |
| :--- | :--- |
| **Users & Intelligence** | `apps/admin/src/pages/Users.tsx` (`1-469`), `apps/admin/src/pages/UserIntelligence.tsx` (`1-2088`), `apps/admin/src/lib/api.ts` (`1-650`), `apps/api/src/admin/admin.controller.ts` (`1-511`), `apps/api/src/admin/enterprise-analytics.controller.ts` (`1-746`), `apps/api/src/admin/services/monitoring.service.ts` (`1-1033`) |
| **Support & Notifications** | `apps/admin/src/pages/Support.tsx` (`1-219`), `apps/admin/src/pages/Notifications.tsx` (`1-355`), `apps/api/src/admin/admin-ops.controller.ts` (`398-500`), `apps/api/src/notifications/{notifications.controller.ts,campaigns.service.ts,notifications.service.ts,scheduler.service.ts,push.worker.ts}` |
| **Security & Fraud** | `apps/admin/src/pages/SecurityDashboard.tsx` (`1-1595`), `apps/admin/src/components/ThreatMap.tsx` (`1-359`), `apps/api/src/admin/enterprise-security.controller.ts` (`1-503`), `apps/api/src/admin/security-enforcer.middleware.ts` (`1-201`), `apps/api/src/telemetry/telemetry.service.ts` (`500-681`), `apps/api/src/app.module.ts` (`1-220`) |
| **Incidents & Exports** | `apps/admin/src/pages/IncidentResponse.tsx` (`1-1443`), `apps/admin/src/components/{IncidentTimeline.tsx,IncidentForm.tsx}`, `apps/api/src/admin/enterprise-operations.controller.ts` (`1-901`), `apps/admin/src/pages/DataExport.tsx` (`1-1380`), `apps/api/src/admin/enterprise-exports.controller.ts` (`1-465`) |
| **Governance** | `apps/admin/src/pages/{Admins.tsx,Audit.tsx,ApiMonitoring.tsx}`, `apps/admin/src/lib/{diagnostics.ts,diagnostics-react.ts}`, `packages/shared/src/permissions.ts` (`1-81`) |

---

## 3. Domain Route & RBAC Summary

| Route(s) | Page | Read Guard | Write / Action Permissions | Page Doc |
| :--- | :--- | :--- | :--- | :--- |
| `/users` | `UsersPage` | `users.read` | `users.write` (Suspend/Reinstate); optional `analytics.read`, `finance.read`, `support.read` | [USERS.md](./pages/USERS.md) |
| `/users/intelligence` | `UserIntelligence` | `analytics.read` *(blocked by `/users` regex bug `ADM-001`!)* | Read-only + Journey CSV/JSON export | [USER-INTELLIGENCE.md](./pages/USER-INTELLIGENCE.md) |
| `/support`, `/support/tickets/:id` | `SupportPage`, `TicketPage` | `support.read` | `support.write` (Reply/FAQs); `users.write` (Account deletion) | [SUPPORT.md](./pages/SUPPORT.md) |
| `/notifications`, `/announcements` *(legacy alias)* | `NotificationsPage` | `support.read` | `notify.send`; optional `content.read`, `tournament.read` | [NOTIFICATIONS.md](./pages/NOTIFICATIONS.md) |
| `/security` | `SecurityDashboard` | `security.read` | `security.write` | [SECURITY-DASHBOARD.md](./pages/SECURITY-DASHBOARD.md) |
| `/incidents`, `/runbooks`, `/maintenance`, `/alerts` | `IncidentResponse` | `incidents.read` | `incidents.write` | [INCIDENT-RESPONSE.md](./pages/INCIDENT-RESPONSE.md) |
| `/monitoring` | `ApiMonitoring` | `monitoring.read` | `monitoring.write` | [API-MONITORING.md](./pages/API-MONITORING.md) |
| `/exports`, `/gdpr` | `DataExport` | `exports.read` | `exports.write` | [DATA-EXPORT.md](./pages/DATA-EXPORT.md) |
| `/admins` | `AdminsPage` | `admins.manage` | `admins.manage` | [ADMINS.md](./pages/ADMINS.md) |
| `/audit` | `AuditPage` | `audit.read` | Read-only + Client diagnostics bundle copy | [AUDIT.md](./pages/AUDIT.md) |

---

## 4. Runtime Enforcement vs Manual/Partial Operations Architecture

```mermaid
flowchart TB
    subgraph RealRuntime["Live Enforcement & Workers"]
      SE["SecurityEnforcerMiddleware (.forRoutes('*'))"] -->|Enforces| IP["BlockedIP CIDR (403)"]
      SE -->|Enforces| DEV["BlockedDevice FP (403)"]
      SE -->|Enforces when active/in_progress| MAINT["MaintenanceWindow (503)"]
      SE -->|Enforces regex action=block & !testMode| WAF["WAFRule (403)"]
      SE -->|Enforces Redis dynrl IP/Device| RL["RateLimitRule (429)"]
      NS["NotificationScheduler (30s Redis lock) + PushWorker (2s lock)"] --> FCM["FCM / APNs + Inbox + Quiet Hours"]
      AUTH["AdminController.setUserStatus / Support deleteUser / GDPR erasure"] --> REV["Redis revoked:user:{id} + pub/sub user:invalidated + token revoke"]
    end
    subgraph ManualOnly["Admin-Triggered Only (Zero Cron/Auto Engine)"]
      ALERT["AlertRule.evaluate ('Evaluate Now')"]
      SCHED["ScheduledExport.run ('Run All Due Now')"]
      RET["DataRetentionPolicy.run ('Run Retention Now')"]
      MW_SCH["Scheduled MaintenanceWindow (no auto-start cron)"]
      RB_AUTO["Runbook autoExecute / triggerConditions"]
    end
```

---

## 5. Consolidated Cross-Subsystem Findings (`User & Ops Domain`)

| ID | Area | Finding & Evidence | Status Tag | Confidence |
| :--- | :--- | :--- | :--- | :---: |
| **`ADM-001`** | `/users/intelligence` Route Guard | `Layout.tsx:159, 168` matches `/users(\/\|$)` (`users.read`) before `/users/intelligence(\/\|$)` (`analytics.read`), locking out `INCIDENT_COMMANDER`. | `BROKEN` | `HIGH` |
| **`ADM-005`** | `/monitoring` Custom Widgets | `ApiMonitoring.tsx:308-344` renders widget query strings as static text with no execution engine. | `STUB_OR_PLACEHOLDER` | `HIGH` |
| **`ADM-006`** | `/monitoring` Top Errors | `RequestLog.responseBody` is saved as `null` (`monitoring.service.ts:107`), making `topErrors` perpetually `[]`. | `BROKEN` | `HIGH` |
| **`ADM-020`** | `/security` Geo Threat Map | `enterprise-security.controller.ts:476-489` hardcodes lat/lon to Mumbai & Delhi rather than GeoIP lookup. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-021`** | `/security` Rate Limit Scopes | UI accepts `user` & `composite` `keyGenerator`, yet `security-enforcer.middleware.ts:190` falls both back to `ip` (`device` and `ip` only). | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-022`** | `/security` WAF `target` & `action` | `target` and `severity` only save inside text `description` (`enterprise-security.controller.ts:197`); middleware scans concatenated request string ignoring `target`, and `challenge`/`rate_limit` only log without blocking/challenging (`security-enforcer.middleware.ts:178-182`). | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-023`** | `/maintenance` No Auto-Start Cron | `MaintenanceWindow` blocks traffic (`503`) only when manually `active`/`in_progress`; no cron activates `'scheduled'` windows at `scheduledStart`, and `affectedServices` is metadata-only. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-024`** | `/alerts` & `/runbooks` Automation | Zero cron calls `evaluateAlertRules` (`task-660`); `windowMinutes` and `notificationChannels` on `AlertRule` are ignored; `Runbook.autoExecute` is stripped at controller (`enterprise-operations.controller.ts:179-187`). | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-025`** | `/exports` Type & Safety Gaps | `'financial'` exports `Order` rows (`enterprise-exports.controller.ts:122`), not `LedgerEntry`; `'full_backup'` writes a 1-row count summary (`:145-152`); `rowsToCsv` (`:47-55`) omits formula-injection escaping. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-026`** | `/exports` Scheduled Exports | Zero cron runs `ScheduledExport` (`task-660`); `Run All Due Now` runs all enabled rules regardless of `nextRun`, and ignores `destination` (`s3`/`gcs` -> always local disk). | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-027`** | `/exports` Retention Policies | Zero cron runs `DataRetentionPolicy` (`task-660`); manual execution covers only 3 hardcoded entities (`RequestLog`, `UserTelemetryEvent`, `ExportJob`) and ignores `archiveAfterDays` & `deleteAfterDays`. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-028`** | Users / UserIntelligence Pet Metrics | `Users.tsx:163-166` & `UserIntelligence.tsx:1704, 2009` check `attributedRevenuePaise` / `revenuePaise` / `coinSpend` instead of Prisma/controller `attributedGrossPaise`, `grossPaise`, and `coinAmount`. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-029`** | `/users/intelligence` Session Play | `SessionReplayPlayer` (`UserIntelligence.tsx:1592-1595`) toggles `playing` state with no `useEffect` playback timer. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-030`** | `/users/intelligence` Search Filters | `UserOverviewModal` (`UserIntelligence.tsx:1853`) reads `qRow.filters`, while API returns `meta` (`enterprise-analytics.controller.ts:397`). | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-031`** | `/audit` Incomplete Entity Filter | `Audit.tsx:22-56` dropdown omits 22 audited enterprise & store entity types (`Incident`, `WAFRule`, `GDPRRequest`, `StoreDiscountEvent`, etc.). | `PARTIALLY_IMPLEMENTED` | `HIGH` |

---

## 6. Related Documents

- [ADMIN-OVERVIEW.md](./ADMIN-OVERVIEW.md)
- [ADMIN-PERMISSIONS.md](./ADMIN-PERMISSIONS.md)
- [ADMIN-TO-RUNTIME-MATRIX.md](./ADMIN-TO-RUNTIME-MATRIX.md)
- Page docs: [USERS.md](./pages/USERS.md), [USER-INTELLIGENCE.md](./pages/USER-INTELLIGENCE.md), [SUPPORT.md](./pages/SUPPORT.md), [NOTIFICATIONS.md](./pages/NOTIFICATIONS.md), [SECURITY-DASHBOARD.md](./pages/SECURITY-DASHBOARD.md), [INCIDENT-RESPONSE.md](./pages/INCIDENT-RESPONSE.md), [API-MONITORING.md](./pages/API-MONITORING.md), [DATA-EXPORT.md](./pages/DATA-EXPORT.md), [ADMINS.md](./pages/ADMINS.md), [AUDIT.md](./pages/AUDIT.md)
