# Duel User Journeys (Ranked, Friend Challenge & Paid Coin Duels)

- **Title:** Step-by-Step User Journeys Across All 1v1 Duel Modes
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document traces the complete client-to-server journeys for all three 1v1 duel experiences (`RANKED`, `FRIEND`, and `PAID` Coin Duels), including entry gating, matchmaking waits, bot substitution, live 5-question gameplay, forfeits, rematches, and post-match settlement.

### Source Files Inspected

- `apps/mobile/src/app/(tabs)/arena.tsx` (1–228/228)
- `apps/mobile/src/components/{DuelHub.tsx (1–163), CoinDuels.tsx (1–184)}`
- `apps/mobile/src/app/duels/{index.tsx (1–6), play.tsx (1–426), challenge/[id].tsx (1–7)}`
- `apps/mobile/src/lib/duelSocket.ts` (1–30)
- `apps/mobile/src/i18n/en.ts` (lines 650–676)
- `apps/api/src/duels/{duels.controller.ts (1–163), duels.gateway.ts (1–892), duels.service.ts (1–405), paid-duels.service.ts (1–467), duel-logic.ts (1–105)}`

---

## 2. Journey A: Paid Coin Duel (`CoinDuels` -> `PaidDuelsService` -> `DuelsGateway`)

```mermaid
flowchart TD
    Tab["Compete -> Coin Duels (CoinDuels.tsx)"] --> Fetch["GET /v1/duels/paid\nCheck age/DOB eligibility & EARNED_ONLY rule"]
    Fetch --> Join["Tap Offer -> POST /v1/duels/paid/offers/:id/join"]
    Join -->|"takeSeat()"| Wait{"2nd human already in WAITING?"}
    Wait -->|"Yes"| Active["Room ACTIVE -> Both routed to /duels/play"]
    Wait -->|"No"| Seated["Seated as playerA (WAITING, coins in DUEL_ESCROW)"]
    Seated -->|"Tap Cancel before match"| Leave["POST /v1/duels/paid/rooms/:id/leave -> Coins Refunded"]
    Seated -->|"Stay online >= 15s\n& paidEnabled & winStreak < max"| BotJoin["BotPersona joins silently (CMP-001)\ntargetOutcome computed (CMP-002)"]
    Active --> Match["5-Question Live Match on /duels WS"]
    BotJoin --> Match
    Match -->|"All 5 Qs answered"| Settle["PaidDuelsService.settle():\nPrize credited or bot captures entry"]
    Match -->|"User taps Back -> Leave"| Forfeit["duel:forfeit -> Counts as LOSS (CMP-009)"]
    Match -->|"Socket drops for 15 min"| Abandon["Duel ABANDONED -> sweep() REFUNDS stakes (CMP-009)"]
```

- **Key User Trap (`CMP-009`):** Clicking Back during gameplay triggers `duels.leaveBody` confirmation (*"Leaving now counts as a loss"*, `en.ts:674`) and emits `duel:forfeit`, immediately forfeiting the escrowed stake via `finish()`.
- **Bot Opacity & Rigging (`CMP-001`, `CMP-002`):** If no second student enters within `paidWaitSecondsBeforeBot` (`15s`) and `duels.bots.paidEnabled` is toggled on, the student is paired with a `BotPersona` displaying a spoofed CUID (`pseudoId()`) and subjected to `targetOutcome` answer flipping (`60%` human-favor throw or `95%` forced bot correctness). If the student has won `>= paidMaxConsecutiveWins` bot matches within 6 hours, bots stop joining and the student waits until another human joins or `waitingUntil` refunds them.

---

## 3. Journey B: Free Ranked 1v1 Duel (`DuelHub` -> `/duels/play`)

1. Student taps **Quiz battle** CTA on Home or opens `Compete -> Quiz battle` (`DuelHub.tsx`), seeing current rating, tier, streak, and match history (`GET /v1/duels/me`, `GET /v1/duels/history`).
2. Tapping Play opens `/duels/play`, connects via `duelSocket.ts` to `worker` `/duels`, and emits `queue:join`.
3. `matchmake()` pairs against another queued human within 10s—or spawns a `BotPersona` at `10s` (`duels.bots.waitSecondsBeforeBot`) if `duels.bots.enabled` is true (`duels.gateway.ts:444-477`).
4. Across 5 questions (`ask()`), players race to answer quickly; `answerPoints()` scores accuracy + latency.
5. On completion (`DuelsService.finish()`):
   - Elo (`duelRating`), tier, streak, XP, Pet `quiz_battle` progress, and `v1/duels/leaderboard` update **for both human and bot matches** (`CMP-004`).
   - Free coin bonus (`ws.duelWinCoins` -> `EARN_DUEL`) is paid **only if the opponent was human** (`duels.service.ts:174-186`).
   - Either player can request a `Rematch` (`rematch:request`), which bots also auto-accept (`duels.gateway.ts:822`).

---

## 4. Journey C: Friend Challenge (`POST /v1/duels/challenge` & Deep Link)

1. Host taps **Challenge a friend** in `DuelHub.tsx`, calling `POST /v1/duels/challenge` -> receives short `inviteCode()` (`duels.service.ts`, `duel-logic.ts`) + shareable deep link (`/duels/challenge/[id]`).
2. Host waits on `challenge:wait` (`en.ts:666` `"Waiting for your friend…"`).
3. Guest enters the code in `DuelHub` or opens the deep link (`/duels/challenge/[id].tsx` redirects to `/duels/play?host=[id]`), emitting `challenge:join`.
4. Match runs 5 questions without Elo/coin manipulation or bot intervention.

---

## 5. Related Documents

- [1v1 Duels System](../competitions/DUELS.md)
- [Quiz Battle User Journeys](./QUIZ-BATTLE-JOURNEYS.md)
- [Bots & Fairness Analysis](../competitions/BOTS-AND-FAIRNESS.md)
- [Disconnect & Recovery](../competitions/DISCONNECT-AND-RECOVERY.md)
