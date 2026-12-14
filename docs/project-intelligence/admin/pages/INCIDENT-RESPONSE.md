# Admin Page: Incident Response, Runbooks, Maintenance & Alert Rules (`IncidentResponse`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present; investigation strictly read-only on application code)

---

## 1. Scope & Investigation Methodology

Line-by-line inspection of all 1,443 lines of [`IncidentResponse.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/IncidentResponse.tsx), [`IncidentTimeline.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/components/IncidentTimeline.tsx), [`IncidentForm.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/components/IncidentForm.tsx), [`EnterpriseOperationsController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/enterprise-operations.controller.ts), and [`SecurityEnforcerMiddleware`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/security-enforcer.middleware.ts#L143-L157).

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Line Ranges | Symbols Covered |
| :--- | :---: | :--- | :--- |
| `apps/admin/src/pages/IncidentResponse.tsx` | 1,443 | `1-1443` (full, 3 chunks) | `IncidentResponse`, `RunbookFormModal`, `MaintenanceFormModal`, `AlertRuleFormModal`, `PostMortemFormModal` |
| `apps/admin/src/components/IncidentTimeline.tsx` | 342 | `1-342` (full) | `IncidentTimeline`, `RunbookStepsPanel` |
| `apps/admin/src/components/IncidentForm.tsx` | 26 | `1-26` (full) | `IncidentForm`, `IncidentStatus` |
| `apps/api/src/admin/enterprise-operations.controller.ts` | 901 | `1-901` (full, 2 chunks) | `EnterpriseOperationsController` |
| `apps/api/src/admin/security-enforcer.middleware.ts` | 201 | `1-201` (full) | Active maintenance HTTP `503 MAINTENANCE_ACTIVE` gate (`:143-157`) |

---

## 3. Multi-Route Mapping & Permissions

- **Routes (`main.tsx`, `IncidentResponse.tsx:130-138`):** Four sidebar URLs mount `<IncidentResponse />` and auto-activate their matching tab via `useEffect`:
  - `/incidents` -> `incidents` tab
  - `/runbooks` -> `runbooks` tab
  - `/maintenance` -> `maintenance` tab
  - `/alerts` -> `alerts` tab
  - *(5th tab `postmortems` is reachable only by clicking the tab bar inside the page.)*
- **RBAC:** Read (`incidents.read`: `SUPER_ADMIN`, `OPERATIONS`, `SECURITY`, `INCIDENT_COMMANDER`); Write (`incidents.write`: `SUPER_ADMIN`, `INCIDENT_COMMANDER`).

---

## 4. Five Tabs & Runtime Findings

| Tab | Features & API Endpoints | Runtime Reality & Discrepancies Found | Status / Confidence |
| :--- | :--- | :--- | :--- |
| **`incidents`** (`:533-700`) | KPI strip, status/severity/type filters (`pageSize=20`), `Create Incident` (`POST .../incidents`), detail modal w/ status change (`PATCH .../incidents/:id`), comments (`POST .../incidents/:id/comments`), execute runbook step (`POST .../incidents/:id/runbook/:runbookId/step`), `Create Post-Mortem`. | **KPI Scope Bug (`PARTIALLY_IMPLEMENTED`):** The 4 header metrics (`Open`, `Investigating`, `Mitigating`, `Resolved 24h`, `:548-571`) aggregate only `incidents.items` on the active paginated/filtered page (`20` rows), not global DB counts. Also `IncidentTimeline` exposes `onRunbookStep` buttons (`IncidentTimeline.tsx:275-280`), which `IncidentResponse.tsx:491-497` omits passing. | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`runbooks`** (`:702-777`, `:1077-1152`) | Create/list/delete runbooks (`name`, `description`, `triggerConditions`, `steps`, `autoExecute`), plus `Run on Latest Incident`. | **Unconsumed Controls (`PARTIALLY_IMPLEMENTED`):** `autoExecute` toggle (`:1082, 1115`) is discarded by `createRunbook` (`enterprise-operations.controller.ts:179-187`), `triggerConditions` has no automated rule engine, and `executeRunbookOnIncident` (`:228-254`) logs step index `0` / next step with `completed: true` manually. | `PARTIALLY_IMPLEMENTED` (`HIGH`) |
| **`maintenance`** (`:779-913`, `:1154-1229`) | Create (`scheduled` or `active`), view active banner (60s poll), `Start Now`, `Cancel`, `Complete` (`PATCH .../incidents/maintenance/:id`). | **Enforced When Active, No Cron for `scheduled` (`ADM-023`, `PARTIALLY_IMPLEMENTED`, `HIGH`):** Active windows (`status in ['active','in_progress'] && actualEnd === null`) cause `SecurityEnforcerMiddleware` (`:143-157`) to return `503 MAINTENANCE_ACTIVE` globally across student/public routes (`affectedServices` is metadata-only and does not scope routes; `notificationSent` is never triggered). However, **no background scheduler automatically flips `scheduled` windows to `active` at `scheduledStart`**. *(Note: separately from `MaintenanceWindow`, `AppConfig` `app.status.maintenanceMode` is checked on mobile `_layout.tsx:111-134`.)* | `PARTIALLY_IMPLEMENTED` (`HIGH`) |
| **`alerts`** (`:915-1000`, `:1231-1336`) | Create/toggle/delete `AlertRule` (`error_rate`, `p99_latency_ms`, `rps`, `fraud_alerts_open`, condition, threshold, window, cooldown, severity, channels), plus `Evaluate Now` (`POST .../alert-rules/evaluate`). | **Manual-Only Evaluation & Unsent Channels (`ADM-024`, `PARTIALLY_IMPLEMENTED`, `HIGH`):** Repo-wide search confirmed **zero cron/worker loops** call `evaluateAlertRules()`. Rules only trigger `Incident` creation when an admin clicks `Evaluate Now` (`:923`). Furthermore, `evaluateAlertRules` ignores `rule.windowMinutes` (always reads `getRealtimeMetrics()` + 60s `p99`) and never dispatches `notificationChannels`. | `PARTIALLY_IMPLEMENTED` (`HIGH`) |
| **`postmortems`** (`:1002-1073`, `:1338-1443`) | List, create 1:1 per incident (`summary`, `rootCause`, `impact`, `actionItems`, `lessonsLearned`, `status`), and `Publish` (`PATCH .../postmortems/:id`). | Full CRUD + publish audit flow (`409 Conflict` if post-mortem already exists for `incidentId`). | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |

---

## 5. Related Documents

- [USER-MANAGEMENT.md](../USER-MANAGEMENT.md)
- [SECURITY-DASHBOARD.md](./SECURITY-DASHBOARD.md)
- [API-MONITORING.md](./API-MONITORING.md)
- [ADMIN-TO-RUNTIME-MATRIX.md](../ADMIN-TO-RUNTIME-MATRIX.md)
