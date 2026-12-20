# Frontend Route Audit — Duels & Stake Duels Routes (6 of 50)

**Files Covered:** `duels/index.tsx`, `duels/bookings.tsx`, `duels/challenge/[id].tsx`, `duels/play.tsx`, `duels/result/[id].tsx`, `duels/stake/[id].tsx`

| Route File | Lines | Live Check (`390px`) | Error/Loading | i18n | Findings |
|---|---|---|---|---|---|
| `apps/mobile/src/app/duels/index.tsx` | 7 | Not live-visited (redirect) | N/A | N/A | Redirects to Arena duels tab |
| `apps/mobile/src/app/duels/bookings.tsx` | 286 | `/duels/bookings` (`ready=true`, `h1=0`, `fcp=392ms`) | `ErrorState` + `Loading` | `useTranslation` | `A11Y-004` (`h1Count: 0` — custom obsidian header lacks `accessibilityRole="header"` / `aria-level={1}`) |
| `apps/mobile/src/app/duels/challenge/[id].tsx` | 8 | Not live-visited (redirect) | N/A | N/A | Redirects with invite code |
| `apps/mobile/src/app/duels/play.tsx` | 1272 | Not live-visited (requires live match) | Custom socket state | `useTranslation` | **Child bot leaks:** `BattleLobbyStage.tsx:621` (`botTag`), `StakeTeamNotice.tsx:36` (`shortTeamBot`), `StakeRoomModal.tsx:314,600` (`FE-001`) |
| `apps/mobile/src/app/duels/result/[id].tsx` | 51 | Not live-visited (requires finished duel) | Delegate view | `useTranslation` | Audit with live duel completion run; check `BattleResultView.tsx:1115` (`minHeight: 36`) |
| `apps/mobile/src/app/duels/stake/[id].tsx` | 1440 | `/duels/stake/missing` (`ready=true`, `h1=1`, `fcp=2432ms`) | `DetailState` | Partial (many inline EN strings) | `FE-001` (`SeatSelector.tsx:60` `hardware-chip-outline` + `allowBots` check line 885), `FE-003` (`193`, `409` lint errors + `BookingReviewPanel.tsx:60,69`), `FE-010` (permanent 404 shows `"Try again"`), `FE-011` (extensive inline EN), `A11Y-006` (`BookingReviewPanel` `42px`), `A11Y-008` (`detailPullY` spring ignores `reducedMotion`), `UX-011` |

## Key Notes
- **`duels/stake/[id].tsx`:** Largest single student route file (1,440 lines) alongside `BookingReviewPanel.tsx` (702 lines) and `SeatSelector.tsx` (284 lines). Fix permanent 404 handling in `DetailState`/`ErrorState` (`student-duels_stake_missing-390.png`), localize all booking/format/rule strings, fix `react-hooks/set-state-in-effect` and `react-hooks/refs` errors, and remove bot indicators across `SeatSelector`, `StakeRoomModal`, `StakeTeamNotice`, and `BattleLobbyStage` (`FE-001`).
- Also remove dead `cancelStakeBooking` wrapper (`apps/mobile/src/lib/stakeApi.ts:72-74`, `FE-014` / `API-008`).
