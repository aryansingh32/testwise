# Admin Page Audit — `Users.tsx`

- **File:** [`apps/admin/src/pages/Users.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Users.tsx) (557 lines; exports: `UsersPage`)
- **Route(s):** `/users`
- **Route Guard (`Layout.tsx`):** `users.read`
- **In-Page `can()` Checks:** `analytics.read`, `finance.read`, `support.read`, `users.write`
- **Status:** **CRASH** (1440px)
- **Score:** **30/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/users` | `1440×900` | CRASH | `0` | `0` | `0` | `0` / `0` | `504ms` | `2` / `0` |

## Interactive Controls & State Handling
- **Controls:** Student search table (paginated), detail drawer/modal with CareerLevelBadge & CompetitiveTierBadge, analytics/finance/support cross-links, suspend/reinstate with recorded reason.
- **Queries / Mutations:** `4` `useQuery` · `1` `useMutation` · `3` `QueryNotice` · `2` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **5** advisory item(s) (`design-system-font-size`: 5)

## API Endpoints Called
- `/v1/admin/enterprise/analytics/user/${encodeURIComponent`
- `/v1/admin/users`
- `/v1/admin/users/${id}`
- `/v1/admin/users/${id}/status`

## Issues Identified
- **P0 (`ADM-001`):** Crashes on load at `1440px` with `TypeError: Cannot read properties of undefined (reading 'default')` at `ProgressionBadges.tsx:48` (runtime `28:67`) called from `Users.tsx:63,143` due to stale Vite `optimizeDeps.include: ['@testwise/shared']`.
- **P1 (`ADM-004`):** Crash removes sidebar/header due to `<ErrorBoundary>` placement.
- **P3 (`ADM-023`):** `5` Impeccable advisories.

## Required Fixes
- [ ] Fix Vite `@testwise/shared` optimization cache + guard `useProgressionConfig()` (`ADM-001`).
- [ ] Move `<ErrorBoundary>` inside `Layout.tsx` (`ADM-004`) and re-run live audit on `/users` to inspect table/drawer rendering.
