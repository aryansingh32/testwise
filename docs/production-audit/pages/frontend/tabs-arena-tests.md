# Frontend Route Audit — Arena & My Tests Tabs (2 of 50)

**Files Covered:** `(tabs)/arena.tsx`, `(tabs)/tests.tsx`

| Route File | Lines | Live Checks | Error/Loading | i18n | Findings |
|---|---|---|---|---|---|
| `apps/mobile/src/app/(tabs)/arena.tsx` | 1094 | `/arena@390` (`ready=true`, `fcp=6884ms`, `sub44=1`); `?tab=quiz_battle` (`ready=false`, `fcp=9004ms`); `?tab=stake_duel` (`ready=false`, `fcp=9508ms`); `?tab=test_wars` (`ready=true`, `fcp=2332ms`, `sub44=2`); `?tab=leaderboard` (`ready=true`, `fcp=808ms`); `1920px` (`sub44=6`) | `ErrorState` + `Loading` | `useTranslation` | `FE-003` (`arena.tsx:587,670` `react-hooks/refs`), `FE-007` (FCP up to **9.5s**!), `FE-016` (default Quiz Battle dead-end empty warning despite 1,706 Qs!), `FE-017` (`—` coins + blank spinner sheet), `A11Y-006` |
| `apps/mobile/src/app/(tabs)/tests.tsx` | 428 | `/tests@390`: `ready=true`, `h1=1`, `sub44=4`, `fcp=4828ms` | `ErrorState` + `Loading` | `useTranslation` | `FE-003` (`tests.tsx:161` `react-hooks/set-state-in-effect`), `FE-007` (FCP `4.8s`), `A11Y-006` (`sub44Targets: 4`), `FE-019` (auto notification bubble over empty state) |

## Key Notes
- **`arena.tsx`:** Visual design of the obsidian header + alabaster sheet (`student-arena-1440.png`) is strong, **but** cold-load speed is critical (`6.8s–9.5s` FCP, blank sheet spinner on `student-arena-390.png`) and the default Quiz Battle filter shows `"No approved verified questions match this exact filter yet."` with disabled `"Find a battle"` button (`FE-016`). Fix both `react-hooks/refs` lint errors (lines `587`, `670`). Related child component `StakeDuelView.tsx:59` has a `react-hooks/set-state-in-effect` lint error (`FE-003`).
- **`tests.tsx`:** Clean empty state (`student-tests-390.png`), zero overflow. Fix line `161` (`setTab` inside `useEffect` — derive from route param or event handler), improve FCP, and raise 4 sub-44px segmented controls to `>= 44–48px`.
