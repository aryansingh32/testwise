# Admin Page Audit — `TournamentEditor.tsx`

- **File:** [`apps/admin/src/pages/TournamentEditor.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TournamentEditor.tsx) (1,027 lines; exports: `TournamentEditorPage`)
- **Route(s):** `/tournaments/new`, `/tournaments/:id`
- **Route Guard (`Layout.tsx`):** `tournament.write` (`/new`), `tournament.read` (`/:id`)
- **In-Page `can()` Checks:** `content.read`, `tournament.write`
- **Status:** Pass with unlabeled inputs
- **Score:** **70/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/tournaments/new` | `1440×900` | OK | `1` | `0` | `2` | `1` / `6` | `464ms` | `0` / `0` |
| `/tournaments/cmxvhv1ry0026mzbiv36oj2e1` | `1440×900` | OK | `1` | `0` | `2` | `1` / `17` | `624ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** Preset save/load, bilingual metadata, format/test paper picker, team-size radios, room count, schedule dates, pricing/prizes, room management/cancellation, duplicate, transition, delete draft.
- **Queries / Mutations:** `3` `useQuery` · `5` `useMutation` · `2` `QueryNotice` · `9` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** `L796`
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `5` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **8** advisory item(s) (`design-system-font-size`: 8)

## API Endpoints Called
- `/v1/admin/tests`
- `/v1/admin/tournaments`
- `/v1/admin/tournaments/${id}`
- `/v1/admin/tournaments/${id}/duplicate`
- `/v1/admin/tournaments/${id}/rooms`
- `/v1/admin/tournaments/${id}/rooms/${roomId}/cancel`
- `/v1/admin/tournaments/${id}/transition`

## Issues Identified
- **P1 (`ADM-005`):** Live audit flagged **2 unlabeled inputs** on both `/tournaments/new` and `/tournaments/:id` (`INPUT:e.g. 2 or 4`, `INPUT:number`) — root cause `Field` omitting `DraftNumberInput` (`ui.tsx:50-56`); `5` total `<Field><DraftNumberInput>` occurrences in file.
- **P1 (`ADM-009`):** No `expectedVersion` optimistic concurrency on tournament updates.
- **P1 (`ADM-010`):** `TournamentEditor.tsx:796` uses native `window.confirm()` to delete draft tournaments.
- **P2 (`ADM-020`):** `6` sub-44px targets on `/new`, `17` on `/:id`.
- **P3 (`ADM-023`):** `8` Impeccable advisories.

## Required Fixes
- [ ] Support `DraftNumberInput` in `ui.tsx` `Field` (resolves all 5 unlabeled number inputs immediately).
- [ ] Replace `window.confirm` with accessible `<ConfirmDialog>`.
- [ ] Add `expectedVersion` check on saves and bump radio/room action buttons to `min-h-11`.
