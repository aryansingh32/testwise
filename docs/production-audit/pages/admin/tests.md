# Admin Page Audit — `Tests.tsx`

- **File:** [`apps/admin/src/pages/Tests.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Tests.tsx) (74 lines; exports: `TestsPage`)
- **Route(s):** `/tests`
- **Route Guard (`Layout.tsx`):** `content.read`
- **In-Page `can()` Checks:** `content.write`
- **Status:** Pass (62 tiny targets)
- **Score:** **76/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/tests` | `1440×900` | OK | `1` | `0` | `0` | `62` / `62` | `656ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** Search bar, status & kind dropdowns, New test CTA, sortable test table linking to `/tests/:id`.
- **Queries / Mutations:** `1` `useQuery` · `0` `useMutation` · `2` `QueryNotice` · `0` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **0** advisory item(s)

## API Endpoints Called
- `/v1/admin/tests`

## Issues Identified
- **P2 (`ADM-020`):** Live audit flagged **`62` tiny & `62` sub-44px targets** (compact inline `<Link>` titles inside table rows).

## Required Fixes
- [ ] Give row title links `inline-flex min-h-11 items-center` hit area (keeping row padding balanced).
