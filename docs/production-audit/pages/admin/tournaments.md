# Admin Page Audit — `Tournaments.tsx`

- **File:** [`apps/admin/src/pages/Tournaments.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Tournaments.tsx) (551 lines; exports: `TournamentsPage`)
- **Route(s):** `/tournaments`
- **Route Guard (`Layout.tsx`):** `tournament.read`
- **In-Page `can()` Checks:** `tournament.write`
- **Status:** Pass with column clipping
- **Score:** **74/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/tournaments` | `1440×900` | OK | `1` | `0` | `0` | `5` / `16` | `704ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** Search bar, status & format selects, team-size filter pills (All, 1vs1..4vs4), list/grid view toggle, bulk selection & status transitions (Schedule, Open/Close Reg, Go Live, Cancel modal with reason), New tournament CTA.
- **Queries / Mutations:** `1` `useQuery` · `1` `useMutation` · `2` `QueryNotice` · `3` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **0** advisory item(s)

## API Endpoints Called
- `/v1/admin/tournaments`
- `/v1/admin/tournaments/bulk-status`

## Issues Identified
- **P2 (`ADM-014`):** Live screenshot `admin-tournaments-1440.png` clips rightmost `Results` link (`Result`) with horizontal scrollbar active at 1440px due to `Table` `min-w-max` (`ui.tsx:319`).
- **P2 (`ADM-020`):** Live audit recorded `5` tiny targets and `16` sub-44px targets (view toggle, team-size pills, checkboxes, Results link).

## Required Fixes
- [ ] Compact table columns / remove `min-w-max` or pin `Results` column sticky-right so it never clips at 1440px.
- [ ] Raise team-size pills, list/grid buttons, and row links to `min-h-11` (`44px`).
