# Admin Page Audit — `TestEditor.tsx`

- **File:** [`apps/admin/src/pages/TestEditor.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TestEditor.tsx) (376 lines; exports: `TestEditorPage`)
- **Route(s):** `/tests/new`, `/tests/:id`
- **Route Guard (`Layout.tsx`):** `content.write` (`/new`), `content.read` (`/:id`)
- **In-Page `can()` Checks:** `content.review`, `content.write`
- **Status:** Pass (92 sub-44px targets)
- **Score:** **72/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/tests/new` | `1440×900` | OK | `1` | `0` | `0` | `1` / `1` | `552ms` | `0` / `0` |
| `/tests/cmxvhvza209gjmzu8jkjl2oaz` | `1440×900` | OK | `1` | `0` | `0` | `1` / `92` | `408ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** Test metadata form, question picker & auto-assemble, reorder/remove questions, duplicate, status transition (Publish/Archive), remove test.
- **Queries / Mutations:** `2` `useQuery` · `5` `useMutation` · `0` `QueryNotice` · `6` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** `L279`
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **0** advisory item(s)

## API Endpoints Called
- `/v1/admin/questions`
- `/v1/admin/tests`
- `/v1/admin/tests/${id}`
- `/v1/admin/tests/${id}/duplicate`
- `/v1/admin/tests/${id}/status`
- `/v1/admin/tests/assemble`

## Issues Identified
- **P1 (`ADM-009`):** No `expectedVersion` optimistic concurrency on test edits.
- **P1 (`ADM-010`):** `TestEditor.tsx:279` uses native `window.confirm()` for destructive deletion.
- **P2 (`ADM-020`):** Live audit flagged **`92` sub-44px targets** on `/tests/:id`.
- **P2 (`ADM-022`):** `0` `QueryNotice` components.

## Required Fixes
- [ ] Replace `window.confirm` with `<ConfirmDialog>`, add `QueryNotice` on load error, and increase question row action button heights to `min-h-11`.
