# Admin Page Audit — `Admins.tsx`

- **File:** [`apps/admin/src/pages/Admins.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Admins.tsx) (112 lines; exports: `AdminsPage`)
- **Route(s):** `/admins`
- **Route Guard (`Layout.tsx`):** `admins.manage`
- **In-Page `can()` Checks:** *(none — relies on `Layout.tsx` + backend)*
- **Status:** Pass
- **Score:** **80/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/admins` | `1440×900` | OK | `1` | `0` | `0` | `1` / `1` | `388ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** Add admin modal (name, email, temp password 10-72 bytes, role select), Admin table with inline Role `<Select>` and Enable/Disable buttons (self disabled), Role permission matrix reference grid.
- **Queries / Mutations:** `1` `useQuery` · `2` `useMutation` · `2` `QueryNotice` · `3` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** `L39`
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **0** advisory item(s)

## API Endpoints Called
- `/v1/admin/admins`
- `/v1/admin/admins/${id}`

## Issues Identified
- **P1 (`ADM-009`):** Zero in-page `can('admins.manage')` button guards (relies solely on `Layout.tsx` + backend).
- **P1 (`ADM-010`):** `Admins.tsx:39` calls native `window.confirm()` inside `<Select onChange>` for role escalation/demotion.

## Required Fixes
- [ ] Replace inline role-change `window.confirm` with `<ConfirmDialog>` summarizing permissions gained/lost.
- [ ] Add defensive `can('admins.manage')` gating around Create/PATCH actions.
