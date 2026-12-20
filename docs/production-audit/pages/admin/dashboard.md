# Admin Page Audit — `Dashboard.tsx`

- **File:** [`apps/admin/src/pages/Dashboard.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Dashboard.tsx) (191 lines; exports: `DashboardPage`)
- **Route(s):** `/`
- **Route Guard (`Layout.tsx`):** `dashboard.view`
- **In-Page `can()` Checks:** `content.read`, `finance.read`, `tournament.read`, `users.read`
- **Status:** Pass with data/UX defects
- **Score:** **72/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/` | `1440×900` | OK | `1` | `0` | `0` | `1` / `2` | `1016ms` | `0` / `0` |
| `/` | `1440×900` | OK | `1` | `0` | `0` | `1` / `2` | `612ms` | `0` / `0` |
| `/` | `320×740` | OK | `1` | `0` | `0` | `1` / `2` | `344ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** Attention queue links, 5 quick-action links, 6 KPI stat cards (auto-refresh 30s), Refresh button, Exam breakdown bars, Upcoming tournaments list, Question review status counters.
- **Queries / Mutations:** `1` `useQuery` · `0` `useMutation` · `0` `QueryNotice` · `2` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **2** advisory item(s) (`design-system-font-size`: 2)

## API Endpoints Called
- `/v1/admin/dashboard`

## Issues Identified
- **P1 (`ADM-003`):** `Dashboard.tsx:125` labels `q.APPROVED` (`1,706`) as **"Questions ready to use"**, contradicting `Questions.tsx` `Publish-Eligible: 0`.
- **P2 (`ADM-016`):** `Dashboard.tsx:48` splits `"Super Admin"` → `"Good afternoon, Super"`. `lg:grid-cols-4` (`L122`) creates unbalanced 4+2 grid for 6 KPIs. Revenue card (`L128`) uses wrong `Gift` icon.
- **P2 (`ADM-013`):** Bright white OS scrollbar on dark sidebar in both light and dark modes.
- **P2 (`ADM-022`):** Uses custom text fallback instead of `QueryNotice` retry button inside Attention/Exam/Upcoming cards.
- **P3 (`ADM-023`):** 2 Impeccable advisories.

## Required Fixes
- [ ] Bind "Questions ready to use" to backend `publishEligible` count and display `Approved (unverified)` separately.
- [ ] Change KPI grid to `lg:grid-cols-3` or `xl:grid-cols-6`, swap Revenue icon to `IndianRupee`/`Banknote`, and fix first-token greeting for generic names.
- [ ] Add inline retry action via `QueryNotice` when `/v1/admin/dashboard` fails.
