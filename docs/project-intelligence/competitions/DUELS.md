# 1v1 Duels System (Free Ranked, Friend Challenge & Paid Coin Duels)

- **Title:** Deep-Dive: 1v1 Duels Engine (`RANKED`, `FRIEND`, `PAID`)
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present, including `apps/api/src/duels/duels.service.ts` and `apps/api/prisma/schema.prisma`)
- **Overall Status:** `IMPLEMENTED_SOURCE_VERIFIED` (Paid Coin Duels default `enabled: false` until toggled in runtime AppConfig)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document covers the complete real-time 1v1 Duels implementation across HTTP REST (`DuelsController`, `AdminDuelsController`, `AdminPaidDuelsController`), Socket.IO (`/duels` namespace via `DuelsGateway`), pure domain math (`duel-logic.ts`), persistence/Elo/history (`DuelsService`), paid escrow/settlement (`PaidDuelsService`), mobile UI (`DuelHub`, `CoinDuels`, `duels/play.tsx`), and admin UI (`Duels.tsx`, `PaidDuels.tsx`).

### Source Files Inspected

- `apps/api/src/duels/duels.controller.ts` (1–163/163)
- `apps/api/src/duels/duels.service.ts` (1–405/405)
- `apps/api/src/duels/duels.gateway.ts` (1–892/892)
- `apps/api/src/duels/paid-duels.service.ts` (1–467/467)
- `apps/api/src/duels/duel-logic.ts` (1–105/105)
- `apps/api/src/duels/duel-logic.spec.ts` (1–112/112)
- `apps/api/src/duels/paid-economy.spec.ts` (1–103/103)
- `apps/api/src/wallet/wallet.service.ts` (1–861/861)
- `apps/api/src/wallet/economy-safety.spec.ts` (1–232/232)
- `packages/shared/src/{paid-duels.ts (1–90), config.ts (1–691), types-m3.ts (1–805)}`
- `apps/mobile/src/{components/DuelHub.tsx (1–163), components/CoinDuels.tsx (1–184), app/duels/play.tsx (1–426), app/duels/index.tsx (1–6), app/duels/challenge/[id].tsx (1–7), lib/duelSocket.ts (1–30)}`
- `apps/admin/src/{pages/Duels.tsx (1–231), pages/PaidDuels.tsx (1–158), components/PaidBotControls.tsx (1–655)}`
- `deploy/oracle/{Caddyfile (1–63), docker-compose.yml (1–142)}`

---

## 2. Actual Implementation Description & Modes

Three 1v1 duel modes exist on the same `Duel` model and `/duels` Socket.IO gateway:

1. **Free Ranked Duels (`RANKED`) — `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`):**
   - Entered via `queue:join` on `/duels` (`duels.gateway.ts`).
   - Matches two humans waiting in the in-memory `queue` or spawns a `BotPersona` after `duels.bots.waitSecondsBeforeBot` (default `10` seconds) (`duels.gateway.ts:444-477`).
   - Mutates player Elo (`duelRating`), win/loss/draw counters, `duelStreak`, XP, and Pet funnel (`quiz_battle`) triggers. Awards `ws.duelWinCoins` (`EARN_DUEL`) **only** on human-vs-human non-draw victories (`duels.service.ts:174-186`).
2. **Friend Challenge Duels (`FRIEND`) — `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`):**
   - Created via `POST /v1/duels/challenge` (`DuelsController`, `duels.service.ts:createChallenge`), generating a short invite code via `inviteCode()` (`duel-logic.ts`), joined via `joinChallenge` or `challenge:wait` / `challenge:join` socket events (`duels.gateway.ts`), with deep link `/duels/challenge/[id]` redirecting to `/duels/play?host=[id]` (`apps/mobile/src/app/duels/challenge/[id].tsx:1-7`).
   - Does not award coins (`duels.service.ts:174-186`) and separates friendly matches from ranked Elo matchmaking.
3. **Paid Coin Duels (`PAID`, "Coin Duels") — `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`, `duels.paid.enabled` default `false`):**
   - Backed by `PaidDuelOffer` and `DuelRoom` records (`paid-duels.service.ts:1-467`).
   - Players pay `entryCoins` upfront via `POST /v1/duels/paid/offers/:id/join` (`WalletService` escrow) to claim an open `DuelRoom` seat. When two humans occupy `playerAId` and `playerBId` (or a `BotPersona` fills `WAITING` after `paidWaitSecondsBeforeBot`), `DuelsGateway.matchmake()` launches the live match (`startPaidRooms` / `fillPaidRoomsWithBots`, `duels.gateway.ts:280-415`).
   - Enforces age/DOB restriction (`EARNED_ONLY` wallet bucket for minors or missing DOB; `paid-economy.spec.ts`).

---

## 3. Detailed Functionality, Endpoints & Socket Protocol

### Student REST Endpoints (`DuelsController`, `v1/duels`)

- `GET /v1/duels/me` -> `DuelsService.profile`: returns user's duel rating, tier, stats, streak, and active/recent summary.
- `GET /v1/duels/history` -> `DuelsService.history`: paginated past duels; note `L233` maps bot opponent names as `d.botPersona?.name ?? 'Player'` with **no `isBot` flag** (`CMP-001`).
- `GET /v1/duels/leaderboard` -> `DuelsService.leaderboard`: global top players ranked by `duelRating` (which includes free bot duel gains — `CMP-004`).
- `GET /v1/duels/paid` -> `PaidDuelsService.offers`: lists active `PaidDuelOffer` tiers, eligibility status/reason (`audienceReason`), and waiting/matched rooms (`matchedRoomFor` / `matchedRooms`).
- `POST /v1/duels/paid/offers/:id/join` -> `PaidDuelsService.join`: runs `takeSeat` optimistic seat claim + `WalletService` debit into `DUEL_ESCROW`.
- `POST /v1/duels/paid/rooms/:id/leave` -> `PaidDuelsService.leave`: leaves `WAITING` room before match start, sets room back to `OPEN`, refunds entry coins (`duel:refund:${roomId}:${room.cycle}:${userId}`).
- `POST /v1/duels/challenge` -> `DuelsService.createChallenge`: creates an invite-code room for friend duels.

### Admin REST Endpoints (`AdminDuelsController`, `AdminPaidDuelsController`)

- `v1/admin/duels`: `stats`, `recent` (explicitly exposes bot markers to admins unlike student `history`), `bots` CRUD + `topup` + `topup-all`, `bot-config` GET/PATCH (`duels.controller.ts`).
- `v1/admin/paid-duels`: list `adminOffers` (`feesCoins` accounting across `FINISHED` rooms, `paid-duels.service.ts:454`), create offer, update offer, `rooms/:id/cancel` (emergency refund).

### WebSocket Protocol (`/duels`, `DuelsGateway`)

- **Auth & Engine Gate (`duels.gateway.ts:122-162`):** `afterInit()` enforces JWT verification and rejects all sockets if `DUELS_ENGINE_ENABLED !== 'true'`.
- **Inbound Client Events:** `queue:join`, `queue:leave`, `challenge:wait`, `challenge:join`, `duel:answer`, `duel:forfeit`, `duel:state` (state sync), `rematch:request`, `rematch:decline`.
- **Match Progression:**
  1. `start()` (`duels.gateway.ts:496-523`) initializes a 5-question match in `this.live`, calculates `targetOutcome` if paid vs bot, and transitions into question round 1 (`ask()`).
  2. `ask()` (`L597-637`) emits question payload to clients and schedules bot response (and round deadline timeout).
  3. `record()` / `resolve()` scores answers (`answerPoints()` in `duel-logic.ts`), updates round scores, emits round result, and schedules next `ask()` or `finish()`.
  4. `finish()` (`DuelsService.finish` + `PaidDuelsService.settle`) writes terminal `Duel` record, computes Elo (`eloUpdate` with `ratingK: 32`, `expectedScore`, `tierFor`), grants XP/coins, settles escrow, and initiates optional rematch window (`L764, L822`).

---

## 4. Data & Control Flow (Live Duel Match Loop)

```mermaid
sequenceDiagram
    participant A as Player A (Mobile)
    participant API as HTTP API (api1/api2)
    participant GW as DuelsGateway (worker :4010)
    participant DB as Postgres & Wallet/Ledger

    Note over A,DB: Paid Coin Duel path adds upfront REST escrow; Free Ranked skips REST
    opt Paid Coin Duel
        A->>API: POST /v1/duels/paid/offers/:id/join
        API->>DB: takeSeat() -> Room WAITING + Wallet debit DUEL_ENTRY -> DUEL_ESCROW
    end

    A->>GW: WS connect /duels + queue:join (or wait for Paid room start)
    loop Every 1s (matchmake)
        GW->>GW: Check human pairs -> else free/paid Bot wait threshold
    end
    GW-->>A: duel:matched ({ id: pseudoId|userId, name, rating, color, tier })
    GW->>DB: Create Duel + markActive (if Paid)

    loop Question i = 1..5 (ask -> record -> resolve)
        GW-->>A: Question i + timer (seconds)
        opt Opponent is Bot
            GW->>GW: botAnswer(correct: qq.correct, targetOutcome pacing/flip)
        end
        A->>GW: duel:answer (choice, timeMs)
        GW->>GW: resolve() -> answerPoints() -> broadcast round outcome
    end

    GW->>DB: DuelsService.finish() + PaidDuelsService.settle()
    GW-->>A: Final duel result + Elo delta / coin payout + rematch prompt
```

---

## 5. Dependencies, Configuration & User-Facing Behavior

- **Config keys (`packages/shared/src/config.ts`):** `duels.bots.*` (`enabled`, `waitSecondsBeforeBot: 10`, `paidEnabled: false`, `paidWaitSecondsBeforeBot: 15`, `paidMaxConsecutiveWins`, `paidFrequencyPercent: 1.0`, `paidWinLossMode`, `paidTargetWinRate: 0.40`, `xpFromBotDuels: true`), `duels.paid.enabled` (`false`), rating K-factor (`32`), duel XP (`15/8/3`), win coins (`ws.duelWinCoins`).
- **Infrastructure dependencies (`docker-compose.yml:86-104`, `Caddyfile:13-16`):** Requires exactly **one** Socket.IO stateful `worker` running `DUELS_ENGINE_ENABLED=true`.
- **Client UX (`DuelHub.tsx`, `CoinDuels.tsx`, `duels/play.tsx`):** Mobile presents free duels under the **"Quiz battle"** tab (`arena.tsx`, `DuelHub.tsx`) and paid duels under `CoinDuels.tsx` (`arena.tsx`). During gameplay (`duels/play.tsx`), tapping back/leave triggers `duel:forfeit` after confirmation (`en.ts:673-675`, `"Leaving now counts as a loss"`).

---

## 6. Edge Cases, Failure Handling & Known Limitations

- **Forfeit vs. Abandonment Discrepancy (`CMP-009`):** `duel:forfeit` (`duels.gateway.ts:712-723`) raises the opponent's score above the forfeiter and calls `finish()`, so a paid player who exits intentionally loses their stake to the opponent (or bot/platform). Conversely, an unhandled disconnect / 15-minute idle sweep marks `Duel.status = 'ABANDONED'` (`duels.gateway.ts:131`), causing `PaidDuelsService.sweep()` (`paid-duels.service.ts:384-388`) to **refund** both players (`cancelRoom`).
- **Paid Seat Reclaim Cycle (`paid-duels.service.ts:179, 190-200`):** `leave()` resets `status: 'OPEN', playerAId: null, waitingUntil: null` without incrementing `cycle`; when the next entrant runs `takeSeat()`, `cycle` increments, keeping `duel:entry:${roomId}:${cycle}:${userId}` idempotency keys collision-free even if the same user rejoins.
- **No Duel Proctoring (`CMP-009`):** Unlike tournaments, duels perform zero device attestation, screenshot blocking, camera/mic monitoring, or rate checks beyond answer window timing and valid choice labels.
- **Single-Node Memory Coupling (`CMP-010`):** A `worker` restart clears `this.queue`, `this.live`, `this.rematch`, and timers in memory; active matches cannot fail over to `api1`/`api2` and instead await cleanup via `PaidDuelsService.sweep()` (paid rooms) or stale abandonment.

---

## 7. Related Documents

- [Quiz Battle Terminology & Funnel](./QUIZ-BATTLE.md)
- [Matchmaking](./MATCHMAKING.md)
- [Lobbies & Rooms](./LOBBIES-AND-ROOMS.md)
- [Bots & Fairness Analysis](./BOTS-AND-FAIRNESS.md)
- [Disconnect & Recovery](./DISCONNECT-AND-RECOVERY.md)
- [Competition Settlement](./COMPETITION-SETTLEMENT.md)
- [Duel User Journeys](../user-flows/DUEL-JOURNEYS.md)
