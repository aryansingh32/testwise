# Admin Page Audit — `Duels.tsx`

- **File:** [`apps/admin/src/pages/Duels.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Duels.tsx) (231 lines; exports: `DuelsPage`)
- **Route(s):** `/duels` *(embeds `PaidDuelsPanel` + `PaidBotControls`)*
- **Route Guard (`Layout.tsx`):** `tournament.read`
- **In-Page `can()` Checks:** `config.read`, `config.write`
- **Status:** Pass with visual/a11y defects
- **Score:** **70/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/duels` | `1440×900` | OK | `1` | `1` | `0` | `2` / `14` | `524ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** Header links to Settings (`#duels.paid`, `#duels.settings`, `#duels.bots`), Coin duels / Free duels & bots tabs, PaidBotControls card, 11 KPI cards (10s poll), Recent duels table, Bot personas CRUD + coin top-up (single & all).
- **Queries / Mutations:** `3` `useQuery` · `4` `useMutation` · `2` `QueryNotice` · `4` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** `L179`
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `3` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **2** advisory item(s) (`design-system-color`: 2)

## API Endpoints Called
- `/v1/admin/duels`
- `/v1/admin/duels/bots`
- `/v1/admin/duels/bots/${id}`
- `/v1/admin/duels/bots/${id}/topup`
- `/v1/admin/duels/bots/${initial.id}`
- `/v1/admin/duels/bots/topup-all`
- `/v1/admin/duels/stats`

## Issues Identified
- **P1 (`ADM-005`):** 3 `<Field><DraftNumberInput>` occurrences lose `<label htmlFor>` association (`ui.tsx:50-56`).
- **P1 (`ADM-009`):** No `expectedVersion` on bot persona updates.
- **P1 (`ADM-010`):** `Duels.tsx:179` uses native `window.confirm()` to remove bot personas.
- **P2 (`ADM-012`):** Live audit detected `headingSkips: 1`.
- **P2 (`ADM-018`):** Off-brand `violet` purple styling across `PaidBotControls.tsx:174,261,281,309` and `Duels.tsx:121` + repeated amber `10% fee` chips (`StakeDuelCategoriesManager.tsx:92-94`).
- **P2 (`ADM-020`):** `2` tiny targets and `14` sub-44px targets.

## Required Fixes
- [ ] Support `DraftNumberInput` in `ui.tsx` `Field` and replace `window.confirm` with `<ConfirmDialog>`.
- [ ] Align purple controls/badges with Testwise amber/slate tokens and clean up category `10% fee` badge styling.
- [ ] Fix heading skip and enforce `min-h-11` on icon/quick-action controls.
