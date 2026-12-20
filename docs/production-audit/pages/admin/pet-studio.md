# Admin Page Audit — `PetStudio.tsx`

- **File:** [`apps/admin/src/pages/PetStudio.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/PetStudio.tsx) (3,405 lines; exports: `PetStudioPage`)
- **Route(s):** `/pet-studio`
- **Route Guard (`Layout.tsx`):** `config.read`
- **In-Page `can()` Checks:** `config.read`, `config.write`
- **Status:** Pass with clipped select
- **Score:** **74/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/pet-studio` | `1440×900` | OK | `1` | `0` | `0` | `1` / `1` | `724ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** Live production kill-switches (Companion Live / Promotions Live), Save draft & Publish Live (`expectedVersion`), 10 tabs (Overview, Behavior & Safety, Campaigns, Templates, A/B & Rules, Psychology & ML, Tutorials, Greetings & Rules, Attribution & Logs, Versioning & Safety), Calibrated Animation Preview player, Collective ML Trainer.
- **Queries / Mutations:** `4` `useQuery` · `2` `useMutation` · `0` `QueryNotice` · `6` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `3` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **0** advisory item(s)

## API Endpoints Called
- `/v1/admin/config`
- `/v1/admin/config/pet.draft`
- `/v1/admin/config/pet.published`
- `/v1/admin/config/pet.published/history`
- `/v1/admin/config/pet.published/restore`
- `/v1/admin/pet/analytics`
- `/v1/admin/pet/collective-model`
- `/v1/admin/pet/kill-switch`
- `/v1/admin/pet/simulate`

## Issues Identified
- **P2 (`ADM-015`):** `PetStudio.tsx:620-622` applies `max-w-[200px]` on `Render size preview` `<Select>`, clipping `Studio Reference (192px)` to `Studio Reference (192p` (`admin-pet_studio-1440.png`).
- **P2 (`ADM-022`):** `0` `QueryNotice` components across 4 queries.
- **P3 (`ADM-024`):** Second-largest page file (`3,405` lines).
- **P3 (`ADM-025`):** Section title `Collective Bot Model & Psychology Trainer` (`L1587`) is ambiguous next to Duel Bots.

## Required Fixes
- [ ] Widen `Render size preview` `<Select>` to `min-w-[230px]` / `max-w-xs`.
- [ ] Rename trainer card to `Collective Companion Policy & Psychology Trainer`.
- [ ] Add `QueryNotice` fallbacks and split animation preview + ML trainer into sub-components.
