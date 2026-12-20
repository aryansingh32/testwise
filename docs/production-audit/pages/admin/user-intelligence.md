# Admin Page Audit — `UserIntelligence.tsx`

- **File:** [`apps/admin/src/pages/UserIntelligence.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/UserIntelligence.tsx) (2,088 lines; exports: `UserIntelligence`)
- **Route(s):** `/users/intelligence`
- **Route Guard (`Layout.tsx`):** `analytics.read`
- **In-Page `can()` Checks:** *(none — relies on `Layout.tsx` + backend)*
- **Status:** Pass with telemetry pollution
- **Score:** **66/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/users/intelligence` | `1440×900` | OK | `1` | `1` | `0` | `1` / `1` | `436ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** 8 tabs (Overview, Pages & Timing, User Search, User Journey, Session Replay, Funnel Builder, Cohort Retention, Heatmaps), 6 KPI cards, Live Route Activity bars, Top Clicked Elements leaderboard, Refresh.
- **Queries / Mutations:** `7` `useQuery` · `0` `useMutation` · `10` `QueryNotice` · `9` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **0** advisory item(s)

## API Endpoints Called
- `/v1/admin/enterprise/analytics/funnel`
- `/v1/admin/enterprise/analytics/retention`
- `/v1/admin/enterprise/analytics/search`
- `/v1/admin/enterprise/analytics/sessions${replayFilterUser.trim`
- `/v1/admin/enterprise/analytics/sessions/${encodeURIComponent`
- `/v1/admin/enterprise/analytics/user/${encodeURIComponent`

## Issues Identified
- **P1 (`ADM-006`):** Live screenshot `admin-users_intelligence-1440.png` displays **`TOP ROUTE: [unmatched]` (53 hits / 5m)** caused by `apps/api/src/admin/request-monitor.ts:32`, and `Live Route Activity` is polluted with `/v1/admin/*` operator API calls instead of student app usage.
- **P2 (`ADM-012`):** Live audit detected `headingSkips: 1`.
- **P3 (`ADM-024`):** Monolithic `2,088`-line file.

## Required Fixes
- [ ] Filter `/v1/admin/*`, `OPTIONS`, healthchecks, and unmatched paths out of student route telemetry (or add explicit source toggle).
- [ ] Fix heading skip and split 8 tabs into focused modules.
