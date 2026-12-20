# Admin Page Audit — `Import.tsx`

- **File:** [`apps/admin/src/pages/Import.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Import.tsx) (2,087 lines; exports: `ImportPage`)
- **Route(s):** `/questions/import`
- **Route Guard (`Layout.tsx`):** `content.write`
- **In-Page `can()` Checks:** `content.write`
- **Status:** Pass
- **Score:** **80/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/questions/import` | `1440×900` | OK | `1` | `0` | `0` | `1` / `1` | `832ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** Template download, CSV/XLSX/JSON upload + validate/commit/rollback flow, bulk import jobs dashboard (inventory, stage, taxonomy sync, classify, verify), job inspector.
- **Queries / Mutations:** `4` `useQuery` · `11` `useMutation` · `4` `QueryNotice` · `11` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `1` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **0** advisory item(s)

## API Endpoints Called
- `/v1/admin/import-jobs`
- `/v1/admin/import-jobs/${encodeURIComponent`
- `/v1/admin/import-jobs/classify`
- `/v1/admin/import-jobs/inventory`
- `/v1/admin/import-jobs/stage`
- `/v1/admin/import-jobs/sync-taxonomy`
- `/v1/admin/import-jobs/verify`
- `/v1/admin/questions/import`
- `/v1/admin/questions/import/${id}/commit`
- `/v1/admin/questions/import/${id}/rollback`
- `/v1/admin/questions/import/template`
- `/v1/admin/questions/import/validate`
- `/v1/admin/questions/summary`

## Issues Identified
- **P1 (`ADM-005`):** 1 `<Field><DraftNumberInput>` broken `<label htmlFor>` association in source (`ui.tsx:50-56`).
- **P3 (`ADM-024`):** Monolithic `2,087`-line file.

## Required Fixes
- [ ] Support `DraftNumberInput` in `ui.tsx` `Field` (`SINGLE_FIELD_CONTROLS`).
- [ ] Split legacy sheet import and v5 pipeline import jobs into separate modules.
