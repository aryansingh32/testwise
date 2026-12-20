# Admin Page Audit — `IncidentResponse.tsx`

- **File:** [`apps/admin/src/pages/IncidentResponse.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/IncidentResponse.tsx) (1,443 lines; exports: `IncidentResponse`)
- **Route(s):** `/incidents`, `/runbooks`, `/maintenance`, `/alerts` *(4 routes)*
- **Route Guard (`Layout.tsx`):** `incidents.read`
- **In-Page `can()` Checks:** `incidents.write`
- **Status:** Pass (all 4 routes)
- **Score:** **76/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/incidents` | `1440×900` | OK | `1` | `1` | `0` | `1` / `1` | `352ms` | `0` / `0` |
| `/runbooks` | `1440×900` | OK | `1` | `0` | `0` | `1` / `1` | `456ms` | `0` / `0` |
| `/maintenance` | `1440×900` | OK | `1` | `0` | `0` | `1` / `1` | `904ms` | `0` / `0` |
| `/alerts` | `1440×900` | OK | `1` | `0` | `0` | `1` / `1` | `772ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** 4 route-mapped operational views (Incidents + IncidentTimeline + postmortems, Runbooks CRUD, Maintenance Windows CRUD, Alert Rules CRUD + evaluate).
- **Queries / Mutations:** `6` `useQuery` · `0` `useMutation` · `6` `QueryNotice` · `11` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** `L257`, `L303`
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **0** advisory item(s)

## API Endpoints Called
- `/v1/admin/enterprise/incidents`
- `/v1/admin/enterprise/incidents/${encodeURIComponent`
- `/v1/admin/enterprise/incidents/alert-rules`
- `/v1/admin/enterprise/incidents/alert-rules/${encodeURIComponent`
- `/v1/admin/enterprise/incidents/alert-rules/evaluate`
- `/v1/admin/enterprise/incidents/maintenance`
- `/v1/admin/enterprise/incidents/maintenance/${encodeURIComponent`
- `/v1/admin/enterprise/incidents/maintenance/active`
- `/v1/admin/enterprise/incidents/postmortems`
- `/v1/admin/enterprise/incidents/postmortems/${encodeURIComponent`
- `/v1/admin/enterprise/incidents/runbooks`
- `/v1/admin/enterprise/incidents/runbooks/${encodeURIComponent`

## Issues Identified
- **P1 (`ADM-010`):** `IncidentResponse.tsx:257,303` use native `window.confirm()` to delete runbooks and alert rules.
- **P2 (`ADM-012`):** Live audit detected `headingSkips: 1` on `/incidents`.

## Required Fixes
- [ ] Replace native `window.confirm` with `<ConfirmDialog>` and ensure `<h2>` precedes `<h3>` cards (`L729,845`).
