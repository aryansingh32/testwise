# Admin Page Audit — `PaidDuels.tsx`

- **File:** [`apps/admin/src/pages/PaidDuels.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/PaidDuels.tsx) (2,063 lines; exports: `PaidDuelsPanel`)
- **Route(s):** *(embedded tab inside `/duels` — no standalone route)*
- **Route Guard (`Layout.tsx`):** `tournament.read` / `tournament.write`
- **In-Page `can()` Checks:** `tournament.write`
- **Status:** Mounted inside `/duels`
- **Score:** **66/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/duels` | `1440×900` | OK | `1` | `1` | `0` | `2` / `14` | `524ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** StakeDuelCategoriesManager (category CRUD, visibility, fee %), Paid duel offer/batch CRUD, bulk operations, room scheduling, room rename, room cancel/refund, escrow/fee totals, pool split calculator.
- **Queries / Mutations:** `3` `useQuery` · `7` `useMutation` · `0` `QueryNotice` · `5` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** `L541`, `L715`, `L797`
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **19** advisory item(s) (`design-system-font-size`: 17, `design-system-color`: 2)

## API Endpoints Called
- `/v1/admin/paid-duels`
- `/v1/admin/paid-duels/${id}`
- `/v1/admin/paid-duels/${offer.id}`
- `/v1/admin/paid-duels/bulk`
- `/v1/admin/paid-duels/categories`
- `/v1/admin/paid-duels/rooms/${id}`
- `/v1/admin/paid-duels/rooms/${room.id}/schedule`
- `/v1/admin/paid-duels/rooms/${roomId}/cancel`

## Issues Identified
- **P1 (`ADM-009`):** No `expectedVersion` on offer/category updates; hardcoded fallback `platformFeePercent ?? 10` (`L892,895,917`) instead of sourcing default from config.
- **P1 (`ADM-010`):** `PaidDuels.tsx:541,797` use `window.confirm()` to close/cancel duels (refunding players); **`L715` uses `window.prompt()`** to rename rooms.
- **P2 (`ADM-018`):** `violet` accents (`L452,848`) and repeated `10% fee` category badges (`StakeDuelCategoriesManager.tsx:92-94,141`).
- **P2 (`ADM-022`):** `0` `QueryNotice` components across 3 queries.
- **P3 (`ADM-023`):** **`19` Impeccable advisories** — highest of any page file (`17` font-size, `2` color).
- **P3 (`ADM-024`):** Monolithic `2,063`-line file.

## Required Fixes
- [ ] Replace `window.confirm` and `window.prompt` with accessible `Modal` dialogs.
- [ ] Add `QueryNotice`, source default fee % from server config, and clean up `19` Impeccable font/color advisories.
- [ ] Split offer creator, room manager, and detail modals into separate files.
