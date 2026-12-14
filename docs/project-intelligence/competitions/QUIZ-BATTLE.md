# Quiz Battle (`quiz_battle`) Terminology & Implementation Audit

- **Title:** Quiz Battle: Terminology vs. Actual Codebase Implementation
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Status:** `IMPLEMENTED_SOURCE_VERIFIED` (brand alias for Free 1v1 Duels; no separate Quiz Battle module exists)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Product navigation, onboarding copy, wallet rules, and Pet training missions refer frequently to **"Quiz battle"** (`quiz_battle`). This document establishes the exact source-level reality behind that terminology by tracing every occurrence across mobile localization, UI components, Pet training integration, shared contracts, and backend modules.

### Source Files Inspected

- `apps/mobile/src/i18n/en.ts` (lines 1–50, 140–230, 650–720, 810–850 / 935)
- `apps/mobile/src/components/DuelHub.tsx` (1–163/163)
- `apps/mobile/src/components/CoinDuels.tsx` (1–184/184)
- `apps/mobile/src/app/(tabs)/arena.tsx` (1–228/228)
- `apps/mobile/src/app/(tabs)/home.tsx` (1–952/952)
- `apps/mobile/src/app/duels/index.tsx` (1–6/6)
- `apps/mobile/src/app/duels/play.tsx` (1–426/426)
- `packages/shared/src/pet.ts` (references at lines 95, 254, 1990 verified via search/context)
- `apps/api/src/pet/pet-training.ts` (references at lines 251–340, 2164, 2508–2524 verified via search/context)
- `apps/api/src/duels/{duels.gateway.ts, duels.service.ts}` (1–892, 1–405)

---

## 2. Actual Implementation Description

**Finding:** There is **no** separate `quiz-battle` module, database table, WebSocket namespace, or REST controller anywhere in `apps/api`. **"Quiz battle" is exclusively user-facing and Pet-funnel terminology for the 1v1 Duels engine (`DuelsGateway` / `DuelsService`)**:

| Surface | Verified Symbol / Key | Exact Meaning in Code | Status |
| :--- | :--- | :--- | :--- |
| Home Quick Action | `en.ts:150-151` `home.actions.battle` | `"Quiz battle"` — `"Answer faster than another student"` -> routes to Compete / Duels (`home.tsx`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| Home Compete CTA | `en.ts:158` `home.competeCta` | `"Quiz battles →"` | `IMPLEMENTED_SOURCE_VERIFIED` |
| Arena Tab Label | `en.ts:213,215` `arena.duels` | `"Quiz battle"` tab inside `(tabs)/arena.tsx` rendering `DuelHub` | `IMPLEMENTED_SOURCE_VERIFIED` |
| Friend Share Copy | `en.ts:665` `duels.shareText` | `"Quiz battle with me on Testwise! Open the app → Compete → Quiz battle → Have a code? and enter {{code}}"` | `IMPLEMENTED_SOURCE_VERIFIED` |
| Wallet / Coin Guide | `en.ts:695,697,702,823` | Refers to both `coinGuide` duels and `earnDuel: 'Win a quiz battle: +{{coins}}'` (`EARN_DUEL` = `ws.duelWinCoins`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| Pet Funnel Tag | `DuelHub.tsx:76-87` `funnel="quiz_battle"` | Free Ranked & Friend 1v1 Duels launched from `DuelHub` (`/arena?tab=duels`) vs. `coin_duel` for Paid Coin Duels (`CoinDuels`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| Pet Training Missions | `packages/shared/src/pet.ts:95,254,1990`, `pet-training.ts:251-340,2164,2508-2524` | Pet training quests/objectives keyed to `quiz_battle` are satisfied by completing/winning 1v1 Duels (`DuelsService.finish`) | `IMPLEMENTED_SOURCE_VERIFIED` |

---

## 3. Detailed Functionality & Distinction from `coin_duel`

Within the UI (`apps/mobile/src/app/(tabs)/arena.tsx`), 1v1 Duels split cleanly across two components that both launch the exact same `/duels/play` WebSocket screen:

1. **Quiz Battle (`DuelHub.tsx:76-87`, `funnel="quiz_battle"`):**
   - Surfaces **Ranked 1v1** (`mode=RANKED` via `queue:join`), **Challenge a Friend** (`POST /v1/duels/challenge` + `challenge:wait`), **Join by Code** (`challenge:join`), personal Elo/tier profile (`GET /v1/duels/me`), match history (`GET /v1/duels/history`), and global Elo rankings (`GET /v1/duels/leaderboard`).
   - Free to enter. Winning against another human grants `ws.duelWinCoins` (`EARN_DUEL`), while winning or losing against a bot still grants Elo + XP + Pet `quiz_battle` funnel credit (`CMP-004`).
2. **Coin Duels (`CoinDuels.tsx`, `funnel="coin_duel"`):**
   - Surfaces paid coin entry offers (`GET /v1/duels/paid`), entry escrow lock (`POST /v1/duels/paid/offers/:id/join`), and lobby waiting before transitioning to `/duels/play` with the matched `PAID` room.
3. **Legacy / Stale Copy Artifact:**
   - `apps/mobile/src/i18n/en.ts:220-222` still contains unused/stale placeholder strings: `duelsTitle: 'Quick 1v1 duels'`, `duelsBody: 'Five questions. One rival. Real-time. Duels arrive in an upcoming update.'`, and `leaguesBody: 'Seasonal leagues and ratings arrive with duels.'`, left over from before the `/duels` engine shipped (`IMPLEMENTED_SOURCE_VERIFIED` that duels ARE shipped; copy itself is `LEGACY`).

---

## 4. Data & Control Flow

```mermaid
flowchart TD
    Home["Home Tab\n'Quiz battle' CTA (en.ts:150)"] --> ArenaDuels["Arena Tab -> Quiz battle tab\n(/arena?tab=duels -> DuelHub)"]
    Link["/duels or /duels/challenge/:id"] --> Redirect["duels/index.tsx -> /arena?tab=duels\nduels/challenge/[id].tsx -> /duels/play?host=:id"]
    ArenaDuels -->|"Quick Match (funnel=quiz_battle)"| Play["/duels/play (duels/play.tsx)\nWS /duels -> DuelsGateway"]
    ArenaDuels -->|"Challenge / Join Code"| Play
    Play -->|"DuelsService.finish()"| Outcomes["Elo Rating + Duel Leaderboard\nXP + Pet quiz_battle funnel\nEARN_DUEL Coins (human-vs-human only)"]
```

---

## 5. Edge Cases & Verification Status

- **Route Redirects (`apps/mobile/src/app/duels/index.tsx:1-6`):** Deep links or navigation directly to `/duels` immediately redirect to `/arena?tab=duels`, ensuring all entry points share the `DuelHub` "Quiz battle" experience.
- **Misleading Copy Risk (`en.ts:823`):** `wallet.earnDuel` reads `"Win a quiz battle: +{{coins}}"`, without disclosing that `EARN_DUEL` (`duels.service.ts:174-186`) is **only** paid when `B` is a human (`else if (B && winner !== 'DRAW')`) — defeating an undisclosed bot (`CMP-001`) in a ranked "Quiz battle" awards `0` coins while still updating Elo and XP.
- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH` confidence) for terminology mapping and `DuelHub` -> `DuelsGateway` execution.

---

## 6. Related Documents

- [1v1 Duels System](./DUELS.md)
- [Quiz Battle User Journeys](../user-flows/QUIZ-BATTLE-JOURNEYS.md)
- [Duel User Journeys](../user-flows/DUEL-JOURNEYS.md)
- [Bots & Fairness Analysis](./BOTS-AND-FAIRNESS.md)
