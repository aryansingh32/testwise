# Admin Page Audit — `ApiMonitoring.tsx`

- **File:** [`apps/admin/src/pages/ApiMonitoring.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/ApiMonitoring.tsx) (1,076 lines; exports: `ApiMonitoring`)
- **Route(s):** `/monitoring`
- **Route Guard (`Layout.tsx`):** `monitoring.read`
- **In-Page `can()` Checks:** `monitoring.write`
- **Status:** Pass (missing `<h1>` while loading)
- **Score:** **72/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/monitoring` | `1440×900` | OK | `0` | `0` | `0` | `1` / `1` | `408ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** 7 tabs (Live, Latency, Errors, Throughput, Dependencies, SLOs, Dashboards), auto-refresh toggle, custom widget modal, dashboard CRUD.
- **Queries / Mutations:** `7` `useQuery` · `0` `useMutation` · `9` `QueryNotice` · `4` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **5** advisory item(s) (`design-system-color`: 4, `design-system-font-size`: 1)

## API Endpoints Called
- `/v1/admin/enterprise/monitoring/dashboards`
- `/v1/admin/enterprise/monitoring/dependencies`
- `/v1/admin/enterprise/monitoring/error-rate`
- `/v1/admin/enterprise/monitoring/latency`
- `/v1/admin/enterprise/monitoring/live`
- `/v1/admin/enterprise/monitoring/slos`
- `/v1/admin/enterprise/monitoring/throughput`
- `/v1/admin/enterprise/monitoring/widgets`
- `/v1/admin/enterprise/monitoring/widgets/${encodeURIComponent`

## Issues Identified
- **P2 (`ADM-011`):** `ApiMonitoring.tsx:344-352` renders `<QueryNotice>` before `<PageHeader>`. Live Chrome caught `h1Count: 0` and screenshot `admin-monitoring-1440.png` showed only `"Loading live API metrics…"`.
- **P3 (`ADM-023`):** `5` Impeccable advisories (`4` color, `1` font-size).

## Required Fixes
- [ ] Hoist `<PageHeader>` above the query conditional so `<h1>` and controls render immediately during loading/error states.
- [ ] Replace raw color hex literals with `@theme` tokens.
