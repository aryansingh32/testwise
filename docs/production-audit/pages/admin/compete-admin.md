# Admin Page Audit — `CompeteAdmin.tsx`

- **File:** [`apps/admin/src/pages/CompeteAdmin.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/CompeteAdmin.tsx) (1,741 lines; exports: `CompeteAdminPage`)
- **Route(s):** `/compete`
- **Route Guard (`Layout.tsx`):** `analytics.read`
- **In-Page `can()` Checks:** `compete.write`, `config.read`, `config.write`, `content.read`, `finance.read`, `legal.approve`, `legal.read`, `legal.write`, `tournament.write`
- **Status:** **CRASH** (1440px & 320px)
- **Score:** **25/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/compete` | `1440×900` | CRASH | `0` | `0` | `0` | `0` / `0` | `940ms` | `2` / `0` |
| `/compete` | `320×740` | CRASH | `0` | `0` | `0` | `0` / `0` | `208ms` | `2` / `0` |

## Interactive Controls & State Handling
- **Controls:** Compete Hub config editor (`compete.hub`, `compete.formats`, `compete.eligibility`, `compete.twi`, `rewards.compete`, `duels.settings`) with draft/publish/history/rollback (`expectedVersion`), Seasons, Daily Challenges, Cosmetics, Sponsors, Legal approvals, Crowns compute, Reconciliation & stuck paid duel room cancel.
- **Queries / Mutations:** `4` `useQuery` · `14` `useMutation` · `0` `QueryNotice` · `4` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `14` reference(s)
- **Native `window.confirm`/`prompt` Lines:** `L1660`, `L1719`
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **3** advisory item(s) (`design-system-font-size`: 3)

## API Endpoints Called
- `/v1/admin/compete/config/${historyKey}/history`
- `/v1/admin/compete/config/${key}/rollback`
- `/v1/admin/compete/config/draft`
- `/v1/admin/compete/config/publish`
- `/v1/admin/compete/cosmetics`
- `/v1/admin/compete/crowns/compute`
- `/v1/admin/compete/daily-challenges`
- `/v1/admin/compete/legal`
- `/v1/admin/compete/legal/${id}/approve`
- `/v1/admin/compete/legal/${id}/emergency`
- `/v1/admin/compete/legal/${id}/submit`
- `/v1/admin/compete/legal/preview`
- `/v1/admin/compete/overview`
- `/v1/admin/compete/reconciliation`
- `/v1/admin/compete/seasons`
- `/v1/admin/compete/seasons/${editingSeasonId}`
- `/v1/admin/compete/seasons/${seasonId}/finalize`
- `/v1/admin/compete/sponsors`
- `/v1/admin/paid-duels/rooms/${roomId}/cancel`

## Issues Identified
- **P0 (`ADM-001`):** Crashes on load at both `1440px` and `320px` with `TypeError: Cannot read properties of undefined (reading 'default')` at `ProgressionBadges.tsx:48` (runtime `28:67`) called from `CompeteAdmin.tsx:226` due to stale Vite `optimizeDeps.include: ['@testwise/shared']`.
- **P1 (`ADM-004`):** Crash hides entire admin sidebar because `<ErrorBoundary>` wraps `<Routes>` instead of `<Layout>` outlet.
- **P1 (`ADM-010`):** `CompeteAdmin.tsx:1660,1719` use native `window.confirm()` to cancel stuck rooms and refund entries.
- **P2 (`ADM-022`):** `0` `QueryNotice` components and only `4` `<ErrorBox>` nodes across `14` mutations.
- **P3 (`ADM-023`):** `3` Impeccable advisories.
- **P3 (`ADM-024`):** Monolithic `1,741`-line file.

## Required Fixes
- [ ] Fix Vite `@testwise/shared` optimization cache + guard `CONFIG_REGISTRY['gamification.progression']` (`ADM-001`).
- [ ] Move `<ErrorBoundary>` inside `Layout.tsx` (`ADM-004`).
- [ ] Replace room-cancel `window.confirm` with `<ConfirmDialog>` and attach `ErrorBox` / `QueryNotice` per tab.
- [ ] Split config tabs, seasons/crowns, legal, and reconciliation into feature modules.
