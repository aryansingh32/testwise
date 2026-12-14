# Matchmaking Systems (Ranked, Friend, Paid Coin & Bot Backfill)

- **Title:** Matchmaking Mechanics Across 1v1 Duels & Tournaments
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document analyzes how opponents are paired in Testwise: real-time ranked queue pairing, friend code pairing, paid `DuelRoom` matching, automated free/paid bot backfill, and tournament grouping (or lack thereof for non-`MASS` formats).

### Source Files Inspected

- `apps/api/src/duels/duels.gateway.ts` (1–892/892; specifically `queue`, `matchmake`, `startPaidRooms`, `fillPaidRoomsWithBots`, `challenge:wait`/`join`, `rematch`)
- `apps/api/src/duels/paid-duels.service.ts` (1–467/467)
- `apps/api/src/duels/duels.service.ts` (1–405/405)
- `apps/api/src/duels/duel-logic.ts` (1–105/105)
- `apps/api/src/tournaments/tournaments.service.ts` (1–459/459)
- `packages/shared/src/config.ts` (1–691/691)
- `apps/admin/src/components/PaidBotControls.tsx` (1–655/655)

---

## 2. Actual Implementation Description

| Competition Mode | Matchmaking Mechanism | Scope / Constraint | Status |
| :--- | :--- | :--- | :--- |
| **Free `RANKED` Duels** | 1-second tick over in-memory `queue` + bot fallback | `DuelsGateway.matchmake()` (`worker` only; no Redis queue) | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Free `FRIEND` Duels** | Out-of-band 6-char invite code (`inviteCode()`) | Paired when guest calls `challenge:join` while host waits | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Paid `PAID` Coin Duels** | DB-backed `DuelRoom` (`OPEN -> WAITING -> ACTIVE`) + 1s `startPaidRooms()` & `fillPaidRoomsWithBots()` | Requires `duels.paid.enabled`; bot fill requires `duels.bots.paidEnabled` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Rematch Pairing** | In-memory `this.rematch` map with timeout (`L764, L822`) | Works for H2H (`rematch:request` / `accept` / `decline`) and auto-accepts for bots | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Tournaments (`MASS`)** | No opponent pairing; single cohort exam window | `DUEL`/`KNOCKOUT`/`LEAGUE` formats lack bracket matchmaking (`CMP-006`) | `PARTIALLY_IMPLEMENTED` |

---

## 3. Detailed Matchmaking Control Flow (`DuelsGateway.matchmake()`)

Every **1,000 ms**, `DuelsGateway.matchmake()` runs sequentially inside the single `worker` instance:

```mermaid
flowchart TD
    Tick["1s matchmake() Ticker\n(duels.gateway.ts)"] --> PaidH2H["1. startPaidRooms()\nMatch DuelRooms where playerA & playerB seated"]
    PaidH2H --> PaidBot["2. fillPaidRoomsWithBots()\nIf duels.bots.paidEnabled && duels.paid.enabled"]
    PaidBot --> FreeHuman["3. Free queue human pairing\nCheck waiting players in in-memory queue"]
    FreeHuman --> FreeBot["4. Free queue bot backfill\nWait >= duels.bots.waitSecondsBeforeBot (default 10s)"]

    PaidBot -->|"Check L280-415"| PaidCond{"updatedAt <= now - 15s\n& online.has(playerAId)\n& winStreak < max\n& rand <= paidFrequencyPercent\n& no other waiting human on offerId\n& BotPersona coinBalance >= entryCoins?"}
    PaidCond -->|"Yes"| SpawnPaidBot["Deduct Bot coinBalance\nLedger: PROMO_EXPENSE -> DUEL_ESCROW\nCreate Duel(botSeed) + start()"]
    PaidCond -->|"No"| FreeHuman
```

### Detailed Rules Per Path

1. **Free Human-vs-Human & Bot Fallback (`duels.gateway.ts:444-477`):**
   - Users emit `queue:join` (rejected if already in `this.userDuel` or if `DUELS_ENGINE_ENABLED !== 'true'`).
   - Every 1s, `matchmake()` pairs available queued humans; if a user remains unmatched after `duels.bots.waitSecondsBeforeBot` (default **`10s`**, enabled when `duels.bots.enabled === true`), `DuelsService.randomPersona()` picks an active `BotPersona`, assigns a 25-char `pseudoId()` (`c...`, `duel-logic.ts:99-105`), emits `duel:matched` with identical `DuelPlayerDto` fields (`{ id, name, rating, color, tier }`), and begins the 5-question round loop.
2. **Paid Coin Duel Human-vs-Human (`startPaidRooms` + `PaidDuelsService.join`):**
   - `POST /v1/duels/paid/offers/:id/join` runs `takeSeat()` retry loop (`paid-duels.service.ts`):
     - If an existing `WAITING` room (whose `waitingUntil` has NOT expired) already holds `playerAId !== userId`, the caller takes `playerBId` (putting two humans in the room).
     - Otherwise, claims an `OPEN` room (or reclaims an expired `WAITING` room, incrementing `cycle` at `L179`) as `playerAId` with `waitingUntil` deadline.
   - Next 1s `matchmake()` tick detects the room in `startPaidRooms()`, marks it `ACTIVE`, and emits `duel:matched` to both connected sockets.
3. **Paid Coin Duel Bot Backfill (`fillPaidRoomsWithBots`, `duels.gateway.ts:280-415`):**
   - Gated on `duels.bots.paidEnabled && duels.paid.enabled` (both default **`false`** in `config.ts`).
   - Scans `WAITING` rooms whose `updatedAt <= now - paidWaitSecondsBeforeBot * 1000` (default **`15s`**).
   - **Pre-conditions enforced per room:**
     1. Human `playerAId` is currently connected (`this.online.has(r.playerAId)`).
     2. **Win-streak throttle (`L313-316`):** Reads Redis key `duel:paid-bot-streak:${userId}` (TTL `21600s` = 6 hours). If `paidMaxConsecutiveWins > 0 && userWinStreak >= paidMaxConsecutiveWins`, **skips** spawning a bot so consecutive winners must wait for a human!
     3. **Spawn probability roll:** Checks `Math.random() <= paidFrequencyPercent` (default `1.0`).
     4. **Human preference guard:** Verifies no other human is already waiting on the same `offerId`.
     5. **Bot bankroll guard:** Finds `BotPersona` with `active: true, paidDormant: false, coinBalance >= r.entryCoins`. Deducts `r.entryCoins` (`paidDormant = newBalance <= 0`), posts ledger `DEBIT PLATFORM_PROMO_EXPENSE` / `CREDIT DUEL_ESCROW`, creates `Duel` with `botSeed = randomUUID()`, and launches `start()`.

---

## 4. Dependencies, Edge Cases & Limitations

- **No Multi-Node Queue Sharing (`CMP-010`):** Queue and live duel occupancy maps live purely in `worker` RAM (`duels.gateway.ts:68-76`). `RedisIoAdapter` (`common/redis-io.adapter.ts:1-26`) is initialized globally, yet `Caddyfile:14-16` pins all `/socket.io/*` to `worker:4010` precisely because queue state is non-distributed.
- **No Elo Skill-Window Separation in Free Queue vs. Exam Filters:** Free queue checks waiting players in-memory and falls back rapidly (`10s`) to a bot persona rather than widening Elo bands over multi-minute waits.
- **Socket Disconnect During Paid Wait:** If `playerA` closes the app before `paidWaitSecondsBeforeBot` elapses, `this.online.has(r.playerAId)` returns `false`, preventing bot backfill; `PaidDuelsService.sweep()` (`5s` interval) subsequently expires the room (`waitingUntil <= now`) and refunds `playerA` (`paid-duels.service.ts`).

---

## 5. Related Documents

- [1v1 Duels System](./DUELS.md)
- [Lobbies & Rooms](./LOBBIES-AND-ROOMS.md)
- [Bots & Fairness Analysis](./BOTS-AND-FAIRNESS.md)
- [Disconnect & Recovery](./DISCONNECT-AND-RECOVERY.md)
