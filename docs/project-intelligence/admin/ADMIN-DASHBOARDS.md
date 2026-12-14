# Admin Dashboards, Observability & Business Intelligence

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree

---

## 1. Scope & Investigation Methodology

End-to-end verification of the administrative dashboards and observability stack:
1. Operations home dashboard (`Dashboard.tsx` ↔ `GET /v1/admin/dashboard`),
2. Real-time API monitoring, SLOs, dependency checks, and custom dashboards (`ApiMonitoring.tsx` ↔ `MonitoringService`, `requestMonitor`, `EnterpriseMonitoringController`),
3. Business Intelligence (`BusinessIntelligence.tsx` ↔ `MonitoringService`, `EnterpriseAnalyticsController`, `EnterpriseOperationsController.experiments`, `PetController.analytics`),
4. Shared `MetricWidget` Canvas sparkline & grid component.

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/admin/src/pages/Dashboard.tsx` | 191 | 1-191 |
| `apps/admin/src/pages/ApiMonitoring.tsx` | 1076 | 1-1076 |
| `apps/admin/src/pages/BusinessIntelligence.tsx` | 762 | 1-762 |
| `apps/admin/src/components/MetricWidget.tsx` | 379 | 1-379 |
| `apps/api/src/admin/admin.controller.ts` | 511 | 146-203 (`dashboard()`) |
| `apps/api/src/admin/request-monitor.ts` | 50 | 1-50 |
| `apps/api/src/admin/enterprise.controller.ts` | 215 | 1-215 |
| `apps/api/src/admin/enterprise-analytics.controller.ts` | 746 | 1-746 |
| `apps/api/src/admin/enterprise-operations.controller.ts` | 901 | 552-686 (`incidents/experiments`) |
| `apps/api/src/admin/services/monitoring.service.ts` | 1033 | 1-1033 |

---

## 3. Architecture & Data Flow

```mermaid
flowchart TB
  HTTP["Every HTTP Request"] --> RM["requestMonitor middleware (request-monitor.ts:9-49)"]
  RM -->|"bounded queue pending < 100"| LogReq["MonitoringService.logRequest -> RequestLog"]
  RM -->|"extractVisitorId + UA + route"| Tel["TelemetryService.recordHttpActivity"]
  PG[("Postgres: User, Order, LedgerEntry, Question, Tournament, ProctorFlag, Redemption, RequestLog, PetEvent, VisitorSession")] --> DashAPI["GET /v1/admin/dashboard"]
  PG --> MonAPI["EnterpriseMonitoringController (/v1/admin/enterprise/monitoring/*)"]
  Redis[("Redis PING")] --> DepCheck["checkDependencies()"]
  PG -->|"SELECT 1"| DepCheck
  MonAPI --> ApiMonUI["ApiMonitoring.tsx (7 tabs)"]
  PG --> AnalyticsAPI["EnterpriseAnalyticsController (/v1/admin/enterprise/analytics/*)"]
  AnalyticsAPI --> BIUI["BusinessIntelligence.tsx (6 tabs)"]
  MonAPI --> BIUI
  ExpAPI["GET /incidents/experiments & /pet/analytics"] --> BIUI
```

---

## 4. Operations Dashboard (`Dashboard.tsx`)

**Status**: `IMPLEMENTED_SOURCE_VERIFIED` · **Confidence**: `HIGH`

- Polls `GET /v1/admin/dashboard` every 30s (`refetchInterval: 30_000`, `Dashboard.tsx:45-49`) with manual `Refresh` button.
- Computes attention queue client-side from returned counts filtered by `n > 0 && can(x.perm)` (`Dashboard.tsx:57-66`):
  - `IN_REVIEW` questions → `/questions?status=IN_REVIEW` (`content.read`)
  - `openProctorFlags` → `/proctoring` (`proctor.view`)
  - `pendingRefunds` → `/finance` (`finance.read`)
  - `openTickets` → `/support` (`support.read`)
  - `pendingRedemptions` → `/wallet` (`wallet.read`)
- Quick actions bar (`Dashboard.tsx:68-74`) filtered by `content.write`, `tournament.write`, `notify.send`.
- Six KPI cards (`Dashboard.tsx:124-131`): live attempts, total/new students, approved/total questions, live tests/series, open tournaments + confirmed registrations, and net `PLATFORM_REVENUE` (`creditPaise - debitPaise`) + 24h paid orders.
- Secondary widgets: top 10 exams by `APPROVED` questions (`Dashboard.tsx:134-149`), 5 upcoming tournaments (`SCHEDULED | REG_OPEN | REG_CLOSED | LIVE`), and 5-status question review breakdown (`DRAFT`, `IN_REVIEW`, `APPROVED`, `REJECTED`, `RETIRED`).

**Gaps**:
- `AdminController.dashboard()` (`admin.controller.ts:148-202`) checks only `DASHBOARD_VIEW`, returning financial, support, and proctoring metrics to all 9 roles (`ADM-008`). Notice `confirmedRegistrations` and `activeBanners` (`:198-199`) are returned by API (`confirmedRegistrations` shown in Open tournaments subtext `:129`, while `activeBanners` is unused in UI).

---

## 5. API Monitoring & Observability (`ApiMonitoring.tsx`)

**Status**: `PARTIALLY_IMPLEMENTED` · **Confidence**: `HIGH`

### 5.1 Request Ingestion (`request-monitor.ts:9-49`)
- Captures every completed Express response (`res.once('finish', ...)`), using a process-local backpressure cap of `pending >= 100` (dropping telemetry silently except for a 60s-throttled `Logger.warn`).
- Normalizes `path` to Express matched route template (`req.route?.path` or `'[unmatched]'`, `:24`) to prevent URL-parameter cardinality explosion.
- Hardcodes `userAgent: null, queryParams: null, bodyParams: null, responseBody: null` (`:30-31`) and `MonitoringService.logRequest` sets `piiRedacted: true` (`monitoring.service.ts:107`).

### 5.2 Tab Breakdown (`ApiMonitoring.tsx:131-1076`)
1. **Live (`10s` auto-refresh)**: Calls `/monitoring/live` + `/monitoring/dependencies`. Shows 1m RPS, P99 latency, error rate, active user count (`requestLog.groupBy(['userId'])`), top endpoint, top-20 endpoints table (`path`, `count`, `avgLatency`), and PostgreSQL/Redis health.
2. **Latency (`30s` auto-refresh)**: Calls `/monitoring/latency?windowMs=...&path=...`. Uses PostgreSQL `percentile_cont(0.5, 0.95, 0.99, 0.999)` (`monitoring.service.ts:117-146`) with JS fallback (`take: 10000`). Renders SVG bar chart + p50/p95/p99/p99.9/Max cards.
3. **Errors (`30s` auto-refresh)**: Calls `/monitoring/error-rate`. Shows total requests, error count (`status >= 400`), error rate, errors by status code, and errors by `METHOD path` (capped at `take: 10000`, `monitoring.service.ts:233`). **Defect `ADM-006`**: `topErrors` is always `[]` because `logRequest` stores `responseBody: null` while `getErrorRate` inspects `log.responseBody.message` (`:246-249`).
4. **Throughput (`30s` auto-refresh)**: Calls `/monitoring/throughput`. Computes `rpm`, `rps`, and grouped counts by path (`ApiMonitoring.tsx:647-715`).
5. **Dependencies (`30s` auto-refresh)**: Calls `/monitoring/dependencies`. Executes `SELECT 1` against Postgres and `redis.ping() === 'PONG'` (`monitoring.service.ts:265-315`).
6. **SLOs (`60s` auto-refresh)**: Calls `/monitoring/slos`. Computes 3 hardcoded SLOs (`monitoring.service.ts:911-942`):
   - `slo-avail-24h`: target `99.5%` non-4xx/5xx over 24h,
   - `slo-avail-7d`: target `99.5%` over 7d,
   - `slo-p99-latency`: target `<= 200ms` p99 over 24h.
7. **Dashboards (`STUB_OR_PLACEHOLDER` — `ADM-005`)**:
   - Lists `CustomDashboard` rows with nested `DashboardWidget` records (`enterprise.controller.ts:79-95`).
   - Users with `monitoring.write` can create/delete dashboards and add/delete widgets (`type`, `title`, `query`, `position`).
   - Opening a dashboard (`ApiMonitoring.tsx:308-344`) renders static metadata cards showing `w.title`, `w.type` badge, and literal `w.query` text. **No query engine exists** (`STUB_OR_PLACEHOLDER`).

### 5.3 Dead Server Code in `MonitoringService`
- `getLatencyByEndpoint()` (`monitoring.service.ts:179-217`) — `PRESENT_BUT_UNREACHABLE` (no controller/service callers).
- `checkMetricThresholds()` (`monitoring.service.ts:1020-1032`) — `PRESENT_BUT_UNREACHABLE` (alert evaluation in `EnterpriseOperationsController` uses its own metric helper; verify in Wave 4).
- `getRealtimeMetrics()` (`monitoring.service.ts:993-1018`) — `EnterpriseMonitoringController.live()` writes its own query directly rather than calling `getRealtimeMetrics()`.

---

## 6. Business Intelligence (`BusinessIntelligence.tsx`)

**Status**: `PARTIALLY_IMPLEMENTED` · **Confidence**: `HIGH`

6 tabs (`revenue`, `users`, `features`, `funnels`, `ltv`, `experiments`) with `1d/7d/30d/90d` time selector and client-side CSV/JSON download (`BusinessIntelligence.tsx:184-215`):

1. **Revenue & Users**: Both consume `GET /v1/admin/enterprise/monitoring/business?windowMs=...` (`enterprise.controller.ts:68-72` → `MonitoringService.getBusinessMetrics`, `monitoring.service.ts:698-831`).
   - Aggregates `PLATFORM_REVENUE` ledger net credits, `Order` totals by kind (`COIN_TOPUP`, `SERIES_PURCHASE`, `TOURNAMENT_ENTRY`), daily SQL `date_trunc('day', "paidAt")` up to 90 rows, DAU/WAU/MAU from `User.lastActiveOn`, D1/D7/D30 cohort retention, weekly retention grid (`buildRetentionGrid`), and average session duration (`VisitorSession.activeDurationMs` → `durationMs` → `PetEvent` fallback).
   - **Data nuance**: `totalRevenuePaise` prefers `totalOrderPaise || netRevenue` (`monitoring.service.ts:803`), whereas `withdrawalRevenuePaise` is hardcoded `0` (`:808`), and `duelRevenuePaise` is approximated as `Math.max(0, netRevenue - seriesRev - contestRev)` (`:806`).
2. **Features**: Calls `GET /v1/admin/enterprise/analytics/features?windowMs=...` (`getFeatureAdoptionWithTrends`, `monitoring.service.ts:354-394`), comparing 6 modules (`Practice`, `Duels`, `Tournaments`, `Store`, `Wallet`, `Pet`) against the prior equal-length window (`±5%` trend threshold).
3. **Funnels**: Calls `GET /v1/admin/enterprise/analytics/funnels` (`enterprise-analytics.controller.ts:569-605`), computing 3 sequential 30-day funnels (`Signup to Monetization`, `Tournament Conversion`, `Store to Purchase`) via binary-search causal timestamp ordering (`computeSequentialFunnel`, `monitoring.service.ts:604-696`).
4. **LTV Analysis**: Calls `GET /v1/admin/enterprise/analytics/ltv` (`enterprise-analytics.controller.ts:718-745`), bucketing `PAID` `Order` sums per user into 4 spend bands (`₹0-99`, `₹100-499`, `₹500-1999`, `₹2000+`).
5. **Experiments**: Merges `GET /v1/admin/enterprise/incidents/experiments` (`Analytics` + two-proportion z-test over `PetConfig` + `PetEvent`, `enterprise-operations.controller.ts:554-686`) **and** `GET /v1/admin/pet/analytics`'s `.experiments` (`BusinessIntelligence.tsx:167-189`). Because both read Pet experiments, rows can duplicate under different table columns (`lift/pValue` vs `paidOrdersCount/netContributionPaise`).
6. **Permission Bug (`ADM-007`)**: Page allows `analytics.read`, but `monitoring/business` demands `monitoring.read` and `pet/analytics` demands `config.read`.

---

## 7. Related Documents

- [DASHBOARD.md](./pages/DASHBOARD.md)
- [API-MONITORING.md](./pages/API-MONITORING.md)
- [BUSINESS-INTELLIGENCE.md](./pages/BUSINESS-INTELLIGENCE.md)
- [ADMIN-PERMISSIONS.md](./ADMIN-PERMISSIONS.md)
