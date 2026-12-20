# Admin Page Audit — `DataExport.tsx`

- **File:** [`apps/admin/src/pages/DataExport.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/DataExport.tsx) (1,380 lines; exports: `DataExport`)
- **Route(s):** `/exports`, `/gdpr` *(2 routes)*
- **Route Guard (`Layout.tsx`):** `exports.read`
- **In-Page `can()` Checks:** `exports.write`
- **Status:** Pass (both routes)
- **Score:** **86/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/exports` | `1440×900` | OK | `1` | `0` | `0` | `1` / `1` | `432ms` | `0` / `0` |
| `/gdpr` | `1440×900` | OK | `1` | `0` | `0` | `1` / `1` | `564ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** Export Jobs CRUD/process/download (up to 5,000 rows), Scheduled Exports CRUD/run, Retention Policies CRUD/run, GDPR/CCPA Requests queue + process.
- **Queries / Mutations:** `4` `useQuery` · `12` `useMutation` · `6` `QueryNotice` · `2` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **0** advisory item(s)

## API Endpoints Called
- `/v1/admin/enterprise/exports/gdpr`
- `/v1/admin/enterprise/exports/gdpr/${id}/process`
- `/v1/admin/enterprise/exports/jobs`
- `/v1/admin/enterprise/exports/jobs/${created.id}/process`
- `/v1/admin/enterprise/exports/jobs/${id}`
- `/v1/admin/enterprise/exports/jobs/${id}/process`
- `/v1/admin/enterprise/exports/jobs/${jobId}/download`
- `/v1/admin/enterprise/exports/retention`
- `/v1/admin/enterprise/exports/retention/${id}`
- `/v1/admin/enterprise/exports/retention/run`
- `/v1/admin/enterprise/exports/scheduled`
- `/v1/admin/enterprise/exports/scheduled/${id}`
- `/v1/admin/enterprise/exports/scheduled/run`

## Issues Identified
- **P2 (`ADM-013`):** Bright white OS scrollbar on dark sidebar.
- **Low operational note:** Verify retention/GDPR processing triggers explicit confirmation modals and audit logs for permanent deletion jobs.

## Required Fixes
- [ ] Add themed scrollbar styling on dark sidebar; add live E2E test covering export job creation/download and GDPR processing.
