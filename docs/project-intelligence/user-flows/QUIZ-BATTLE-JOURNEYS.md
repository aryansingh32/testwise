# Quiz Battle User Journeys (`quiz_battle` Entry Points, Pet Funnel & History)

- **Title:** Student Journeys Through "Quiz Battle" Surfaces & Pet Training Integration
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Because student-facing navigation labels 1v1 Duels as **"Quiz battle"** and connects them to Pet training (`quiz_battle` funnel), this document isolates every "Quiz battle" touchpoint from Home/Profile/Pet/Coin Guide/Deep-links into the underlying Duels engine, highlighting UX discrepancies uncovered in source code.

### Source Files Inspected

- `apps/mobile/src/i18n/en.ts` (lines 145–159, 211–224, 662–676, 695–703, 823)
- `apps/mobile/src/components/DuelHub.tsx` (1–163/163)
- `apps/mobile/src/app/(tabs)/{home.tsx (1–952), arena.tsx (1–228)}`
- `apps/mobile/src/app/duels/{index.tsx (1–6), play.tsx (1–426), challenge/[id].tsx (1–7)}`
- `apps/api/src/duels/duels.service.ts` (1–405/405)
- `packages/shared/src/pet.ts` (lines 95, 254, 1990)
- `apps/api/src/pet/pet-training.ts` (lines 251–340, 2164, 2508–2524)

---

## 2. Entry Surfaces & Navigation Graph

```mermaid
flowchart LR
    H["Home Tab (home.tsx)\n'Quiz battle' card & 'Quiz battles →' CTA"] --> Arena["Compete Tab -> 'Quiz battle'\n(/arena?tab=duels -> DuelHub)"]
    Pet["Pet Training Quest (pet.ts / pet-training.ts)\nObjective: quiz_battle"] --> Arena
    Deep["Direct Route /duels\n(duels/index.tsx)"] --> Arena
    Share["Friend Invite Link /duels/challenge/[id]"] --> Play["/duels/play?host=[id]"]
    Arena -->|"funnel=quiz_battle (DuelHub.tsx:76-87)"| Play
    Play -->|"DuelsService.finish()"| Post["Elo + XP + Pet Quest Credit\nHistory (no bot badge, CMP-001)"]
```

---

## 3. Step-by-Step "Quiz Battle" Experience & User-Visible Quirks

1. **Entry & Tab Routing (`home.tsx`, `arena.tsx`, `duels/index.tsx`):**
   - Tapping **"Quiz battle"** (`en.ts:150`) or **"Quiz battles →"** (`en.ts:158`) navigates to `(tabs)/arena.tsx` with the `duels` tab selected (`DuelHub.tsx`).
   - Navigating directly to `/duels` triggers an immediate `<Redirect href="/arena?tab=duels" />` (`apps/mobile/src/app/duels/index.tsx:1-6`).
2. **Stale Translation Copy Risk (`en.ts:220-222`):**
   - Even though `DuelHub` and `DuelsGateway` are fully live, `arena.duelsBody` and `arena.leaguesBody` still contain legacy placeholder strings claiming duels *"arrive in an upcoming update"* (`LEGACY`).
3. **Earning Coins Expectation Gap (`en.ts:697, 823` vs `duels.service.ts:174-186`):**
   - `wallet.earnDuel` tells students *"Win a quiz battle: +{{coins}}"* and `coinGuide.earnBody` encourages winning quiz battles to earn free coins.
   - In execution (`duels.service.ts:174-186`), if queue matching times out at `10s` (`waitSecondsBeforeBot`) and pairs the student against an undisclosed `BotPersona` (`CMP-001`), winning the match grants **Elo + XP + Pet `quiz_battle` quest completion**, but **`0` free coins** (`EARN_DUEL` requires `B` to be a real `User`).
4. **History Opacity (`DuelHub.tsx`, `duels.service.ts:233`):**
   - When the student returns to `DuelHub` to inspect recent quiz battles (`GET /v1/duels/history`), bot matches appear with human-style display names (`d.botPersona?.name ?? 'Player'`) and indistinguishable ratings, leaving no trace that the match was against AI.
5. **Pet Training Completion (`pet-training.ts:251-340, 2164, 2508-2524`, `DuelHub.tsx:76-87`):**
   - Free ranked & friend matches launched via `DuelHub` (`funnel="quiz_battle"`) feed directly into Pet training progression/rewards, separate from `coin_duel` paid rooms (`CoinDuels.tsx`).

---

## 4. Related Documents

- [Quiz Battle Terminology & Audit](../competitions/QUIZ-BATTLE.md)
- [Duel User Journeys](./DUEL-JOURNEYS.md)
- [Bots & Fairness Analysis](../competitions/BOTS-AND-FAIRNESS.md)
- [1v1 Duels System](../competitions/DUELS.md)
