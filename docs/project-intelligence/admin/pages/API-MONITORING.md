# Page Doc: API Monitoring (`ApiMonitoring.tsx`)

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree

---

## 1. Scope & Investigation Methodology

Full line-by-line review of `apps/admin/src/pages/ApiMonitoring.tsx`, `apps/api/src/admin/enterprise.controller.ts`, `apps/api/src/admin/request-monitor.ts`, and `apps/api/src/admin/services/monitoring.service.ts`.

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/admin/src/pages/ApiMonitoring.tsx` | 1076 | 1-1076 |
| `apps/api/src/admin/enterprise.controller.ts` | 215 | 1-215 |
| `apps/api/src/admin/request-monitor.ts` | 50 | 1-50 |
| `apps/api/src/admin/services/monitoring.service.ts` | 1033 | 1-315, 911-1033 |

---

## 3. Actual Implementation & Tab Breakdown

**Status**: `PARTIALLY_IMPLEMENTED` · **Confidence**: `HIGH`

- **Route & Guard**: `/monitoring`, gated by `monitoring.read` (`SUPER_ADMIN`, `OPERATIONS`, `SECURITY`, `INCIDENT_COMMANDER`). Create/delete actions gated by `can('monitoring.write')` (`SUPER_ADMIN` and `INCIDENT_COMMANDER`).
- **Background Queries (`ApiMonitoring.tsx:164-219`)**: Notice all 7 queries (`live`, `latency`, `error-rate`, `throughput`, `dependencies`, `slos`, `dashboards`) execute unconditionally regardless of `activeTab`, polling at 10s (`live`), 30s (`latency`, `error-rate`, `throughput`, `dependencies`), and 60s (`slos`) when `Auto-refresh` is ON.
- **Tabs**:
  1. **Live (`:349-465`)**: Calls `GET /v1/admin/enterprise/monitoring/live` + `/dependencies`. Renders 5 `MetricWidget` KPIs (`RPS (1m)`, `P99 Latency`, `Error Rate`, `Active Users`, `Top Endpoint`), `Top Endpoints (Last 1m)`, and `Dependency Health`.
  2. **Latency (`:467-522`)**: Calls `GET /v1/admin/enterprise/monitoring/latency?windowMs=...&path=...`. Displays P50/P95/P99/P99.9/Max + SVG bar chart (`LatencyPercentileChart`).
  3. **Errors (`:524-645`)**: Calls `GET /v1/admin/enterprise/monitoring/error-rate`. Shows error count/rate (`status >= 400`), breakdown by status code, breakdown by `METHOD path`, and `Top Error Messages` (see `ADM-006`).
  4. **Throughput (`:647-715`)**: Calls `GET /v1/admin/enterprise/monitoring/throughput`. Displays `RPM`, `RPS`, `Unique Paths`, and top 30 endpoint request volumes.
  5. **Dependencies (`:717-776`)**: Calls `GET /v1/admin/enterprise/monitoring/dependencies` (PostgreSQL `SELECT 1` + Redis `PING`).
  6. **SLOs (`:778-863`)**: Calls `GET /v1/admin/enterprise/monitoring/slos` (24h availability `99.5%`, 7d availability `99.5%`, 24h p99 latency `<= 200ms`).
  7. **Dashboards (`:260-347,865-1086`)**: CRUD for `CustomDashboard` (`GET/POST /dashboards`, `DELETE /dashboards/:id` — though UI exposes no dashboard delete button, only widget delete!) and `DashboardWidget` (`POST /widgets`, `DELETE /widgets/:id`; `PATCH /widgets/:id` exists in backend `:175-199` with no UI editor).

---

## 4. Defects & Stubbed Capabilities

1. **Custom Widgets Do Not Execute Queries (`ADM-005`, `STUB_OR_PLACEHOLDER`, Confidence: `HIGH`)**: `CreateDashboardForm` and `AddWidgetForm` persist `type` (`metric|chart|table|map|timeline|slo`), `query` (e.g. `monitoring:p99_latency`), `config: {}`, and `{ x: 0, y: 0, w, h }`, but `selectedDashboard` modal (`:308-344`) only prints widget `title`, `type` badge, and literal `query` text. No query evaluation or grid layout rendering exists.
2. **Dead Top Error Messages Table (`ADM-006`, `BROKEN`, Confidence: `HIGH`)**: `requestMonitor` (`request-monitor.ts:31`) passes `responseBody: null` and `MonitoringService.logRequest` (`monitoring.service.ts:102-109`) never stores response bodies in `RequestLog`, yet `getErrorRate` (`:246-249`) looks for `log.responseBody.message`. Consequently, `Top Error` always shows `"None"` and `Top Error Messages` shows `"No error payloads logged."`.
3. **Unused Dashboard Delete & Widget Patch APIs (`ApiMonitoring.tsx` vs `enterprise.controller.ts:126-141,175-199`)**: Backend provides `DELETE /dashboards/:id` and `PATCH /widgets/:id`, neither wired in `ApiMonitoring.tsx`.
4. **Silent Fallback in Widget Creation**: `enterprise.controller.ts:154-157` falls back `dashboardId` to `'default'` if empty, while `Dashboard` creation checks `isDefault` exclusivity.

---

## 5. Related Documents

- [ADMIN-DASHBOARDS.md](../ADMIN-DASHBOARDS.md)
- [INCIDENT-RESPONSE.md](./INCIDENT-RESPONSE.md)
