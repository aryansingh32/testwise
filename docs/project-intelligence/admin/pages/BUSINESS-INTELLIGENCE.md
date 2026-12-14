# Page Doc: Business Intelligence (`BusinessIntelligence.tsx`)

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree

---

## 1. Scope & Investigation Methodology

Full line-by-line review of `apps/admin/src/pages/BusinessIntelligence.tsx`, `EnterpriseMonitoringController.business`, `EnterpriseAnalyticsController` (`features`, `funnels`, `ltv`), `EnterpriseOperationsController.experiments`, `PetController`, and `MonitoringService`.

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/admin/src/pages/BusinessIntelligence.tsx` | 762 | 1-762 |
| `apps/api/src/admin/enterprise.controller.ts` | 215 | 16-20, 68-72 |
| `apps/api/src/admin/enterprise-analytics.controller.ts` | 746 | 13-20, 560-613, 711-746 |
| `apps/api/src/admin/enterprise-operations.controller.ts` | 901 | 552-686 |
| `apps/api/src/admin/services/monitoring.service.ts` | 1033 | 317-858 |
| `apps/api/src/pet/pet.controller.ts` | — | `rg` scan on `@RequirePermission` (`224-230`) |

---

## 3. Actual Implementation & Tab Breakdown

**Status**: `PARTIALLY_IMPLEMENTED` · **Confidence**: `HIGH`

- **Route & UI Guard**: `/business`, gated in `Layout.tsx:63,170` by `analytics.read` (`SUPER_ADMIN`, `OPERATIONS`, `FRAUD`, `SECURITY`, `INCIDENT_COMMANDER`, `DATA_OFFICER`).
- **Time Window Control**: `1d | 7d | 30d | 90d` (`86.4M` to `7.776B` ms).
- **Data Sources & Tabs**:
  1. **`revenue`** (`BusinessIntelligence.tsx:233-320`): Calls `GET /v1/admin/enterprise/monitoring/business?windowMs=...` (5m auto-refresh). Renders 4 KPI cards (`Total Revenue`, `Topup Revenue`, `Series Revenue`, `Contest Revenue`), `Revenue by Source` table/bars, inline SVG `DailyRevenueSvgChart`, plus CSV/JSON download buttons (`exportSummary`, `:184-215`).
  2. **`users`** (`:322-431`): Reuses `business-bi` payload to show `DAU`, `WAU`, `MAU`, `New Users`, `Inactive (30d+)`, `D1/D7/D30 Retention`, `Cohort Retention` W0..Wn matrix (`buildRetentionGrid`), `Avg Session Duration`, and `ActiveUsersComparisonSvg` (DAU/MAU stickiness %).
  3. **`features`** (`:433-490`): Calls `GET /v1/admin/enterprise/analytics/features?windowMs=...` (`getFeatureAdoptionWithTrends`). Displays adoption counts, percentages (`users / totalUsers`), and period-over-period trends (`up >= +5%`, `down <= -5%`) for `Practice`, `Duels`, `Tournaments`, `Store`, `Wallet`, `Pet`.
  4. **`funnels`** (`:492-537`): Calls `GET /v1/admin/enterprise/analytics/funnels` (fixed 30d window — ignores `timeWindow` dropdown). Renders 3 multi-step sequential conversion funnels (`Signup to Monetization`, `Tournament Conversion`, `Store to Purchase`).
  5. **`ltv`** (`:539-582`): Calls `GET /v1/admin/enterprise/analytics/ltv` (all-time `PAID` orders — ignores `timeWindow`). Groups paying users across `₹0 - ₹99`, `₹100 - ₹499`, `₹500 - ₹1999`, `₹2000+` brackets.
  6. **`experiments`** (`:584-654`): Fires TWO queries in parallel when active:
     - `GET /v1/admin/pet/analytics` (`ConfigRead`!) reading `experiments`,
     - `GET /v1/admin/enterprise/incidents/experiments` (`AnalyticsRead`, `enterprise-operations.controller.ts:554-686`, `.catch(() => [])`) which queries `pet.published`, `pet.draft`, `pet.settings`, and `PetEvent` to compute two-proportion z-test `lift`, `pValue`, and `significant` flags.

---

## 4. Defects, Permission Mismatches & Edge Cases

1. **Cross-Permission 403 Errors (`ADM-007`, `BROKEN`, Confidence: `HIGH`)**:
   - `Revenue` and `Users` call `/v1/admin/enterprise/monitoring/business`, whose controller requires `MONITORING_READ` (`enterprise.controller.ts:18`), whereas `/business` only checks `analytics.read`. **Result**: `DATA_OFFICER` and `FRAUD` get `403 Forbidden` on the default `Revenue` tab!
   - `Experiments` calls `/v1/admin/pet/analytics`, whose controller requires `CONFIG_READ` (`pet.controller.ts:224`), failing with `403` for `FRAUD`, `SECURITY`, `INCIDENT_COMMANDER`, and `DATA_OFFICER`.
2. **Duplicate Experiment Rows (`PARTIALLY_IMPLEMENTED`, Confidence: `HIGH`)**: Concatenating `/incidents/experiments` and `/pet/analytics` (`:180-189`) puts Pet experiments from both sources into one heterogeneous table where one source populates `lift`/`pValue` and the other populates `paidOrdersCount`/`netContributionPaise`.
3. **Export Button Placement**: `Export CSV` / `Export JSON` buttons (`:248-260`) appear only inside the `revenue` tab header and only export CSV rows for `biz` + `features` (funnels, LTV, and experiments are included in JSON export, omitted from CSV).

---

## 5. Related Documents

- [ADMIN-DASHBOARDS.md](../ADMIN-DASHBOARDS.md)
- [ADMIN-PERMISSIONS.md](../ADMIN-PERMISSIONS.md)
- [USER-INTELLIGENCE.md](./USER-INTELLIGENCE.md)
