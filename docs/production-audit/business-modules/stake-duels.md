# Business Module — Stake Duels (Paid 1v1–4v4 Coin Rooms)

**Source Files Audited:**
- [paid-duels.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/paid-duels.service.ts) (2,577 lines)
- [stake-duel-categories.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/stake-duel-categories.service.ts) (1,394 lines)
- [paid-team-rules.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/paid-team-rules.ts) (32 lines)
- [compete-policy.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/compete-policy.service.ts) (313 lines)
- [duels.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/duels.controller.ts) (346 lines)
- [duels.gateway.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/duels.gateway.ts) (paid room hooks)
- [wallet.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/wallet.service.ts) (escrow/refund/payout)

**Related Master Findings:** `BIZ-001`, `BIZ-002`, `BIZ-004`, `BIZ-006`, `BIZ-007`, `BIZ-008`, `BIZ-009`, `BIZ-010`, `BIZ-018`, `BIZ-019`, `BIZ-020`

---

## 1. Room State Machine (`DuelRoomStatus`)

```mermaid
stateDiagram-v2
    [*] --> OPEN: "createOffer / createBulkOffers / autoReplenish"
    OPEN --> WAITING: "First join() [cycle + 1, DUEL_ENTRY escrowed]"
    OPEN --> CANCELLED: "sweep(): scheduled room past startsAt / admin cancelRoom"
    WAITING --> MATCHED: "All seats filled / fillPaidRoomsWithBots (1v1) / prepareScheduledTeams (team kickoff)"
    WAITING --> OPEN: "sweep(): unscheduled past waitingUntil [refund all, keep cycle]; leave() [dead via REST]"
    WAITING --> CANCELLED: "sweep(): scheduled underfilled at startsAt / admin cancelRoom / offer CLOSED"
    MATCHED --> ACTIVE: "startRoom() once startsAt <= now & all humans online"
    MATCHED --> WAITING: "leave() >30s before startsAt [dead via REST]"
    MATCHED --> CANCELLED: "sweep(): past readyBy / start() failure / admin cancelRoom"
    ACTIVE --> FINISHED: "settle(duelId, A|B|DRAW) [draw refunds 100%]"
    ACTIVE --> CANCELLED: "sweep(): linked Duel ABANDONED/CANCELLED / admin cancelRoom"
```

### Allowed vs Prohibited Transitions
- **Escrow Coupling:** `holdDuelEntry()` executes inside the same transaction as creating `DuelRoomSeat` with key `duel:entry:${roomId}:${cycle}:${userId}`.
- **Reopening Cycle Hygiene:** When an `OPEN` or lapsed-unscheduled `WAITING` room accepts a new player, `activeCycle = room.cycle + 1` ensures new `DUEL_ENTRY` keys never collide with prior refunded cycles.
- **No Rematch:** `duels.gateway.ts` disables rematches for `mode === 'PAID'`.
- **Contradiction (`BIZ-018`):** `POST /v1/duels/paid/rooms/:id/leave` unconditionally throws `ForbiddenException` ([duels.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/duels.controller.ts#L169)), and `stake-duel-categories.service.ts` sets `canCancel = false`, **yet** `paid-duels.service.ts:leave()` (lines 1332–1470) remains live code and the 5-minute reminder push literally promises *"Check your lobby for the current prize and withdrawal options."* ([paid-duels.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/paid-duels.service.ts#L1849)).

---

## 2. CRITICAL P0: Rigged Paid-Duel Bots & Zero-Bot-Mention Violations

### 2.1 Outcome Steering Against Real Staked Coins (`BIZ-001`)
In 1v1 instant `PAID` rooms, after `paidWaitSecondsBeforeBot`, `fillPaidRoomsWithBots()` matches a human against a `BotPersona` (posting `PLATFORM_PROMO_EXPENSE → DUEL_ESCROW` for the bot's virtual stake). At match start ([duels.gateway.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/duels.gateway.ts#L1231-L1257)):
- `paidWinLossMode` supports `'AUTO_TARGET'`, `'FORCE_HUMAN_WIN'`, `'FORCE_BOT_WIN'`, and `'SKILL_ONLY'`.
- When `targetOutcome === 'BOT_WIN'` ([duels.gateway.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/duels.gateway.ts#L1436-L1440)), the bot is overridden to **95% accuracy** and **25% faster speed** (`Math.max(2000, round(timeMs * 0.75))`).
- When `targetOutcome === 'HUMAN_WIN'`, the bot intentionally flips 60% of correct answers to wrong options and answers 25% slower.
- Because `entrySource` can be `EARNED_FIRST` or `ANY` for adults, students can lose **real-money purchased coins** in matches actively steered to `BOT_WIN`, while `settle()` books `entryPaise` into `PLATFORM_REVENUE` ([paid-duels.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/paid-duels.service.ts#L1609-L1623)).

### 2.2 Student Frontend `"Bot"` / `"बॉट"` Leaks (`BIZ-002`)
Direct grep across `apps/mobile/` and `packages/shared/` proves the student frontend **fails** the zero-mentions-of-`"bot"` check:

| File & Line | Exposed String / Symbol |
|---|---|
| [en.ts](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/i18n/en.ts#L757) | `optionalBotNotice: 'An available bot may fill an open seat after both teams meet the player minimum.'` |
| [en.ts](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/i18n/en.ts#L766) | `shortTeamBot: 'Your team has open seats. An available bot may fill a seat at kickoff.'` |
| [en.ts](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/i18n/en.ts#L843) | `botTag: 'Bot'` |
| [hi.ts](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/i18n/hi.ts#L759), `#L768`, `#L845` | Hindi equivalents containing `'बॉट'` |
| [BattleLobbyStage.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/components/compete/BattleLobbyStage.tsx#L621) | Renders `(${t('coinDuels.botTag')})` next to player names |
| [StakeRoomModal.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/components/compete/StakeRoomModal.tsx#L314-L317), `#L601` | Renders `botTag` badge and `optionalBotNotice` |
| [StakeTeamNotice.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/components/compete/StakeTeamNotice.tsx#L36) | Renders `shortTeamBot` |
| [SeatSelector.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/components/compete/SeatSelector.tsx#L60) | Switches icon to `'hardware-chip-outline'` when `occupied.isBot` |
| [paid-duels.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/paid-duels.service.ts#L289-L310) | Returns `displayName: ... ?? 'Bot'`, `isBot: true` |
| [stake-duel-categories.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/stake-duel-categories.service.ts#L520) | Returns `fillWithBots`, `allowBots`, and `isBot` |
| [config.ts](file:///home/unknown/Desktop/projects/testwise/packages/shared/src/config.ts#L124-L141) | Compiled directly into `apps/mobile/dist-readiness/_expo/static/js/web/entry-*.js`, exposing `duels.bots` (`FORCE_BOT_WIN`, `paidTargetWinRate`, `paidMaxConsecutiveWins`) |

---

## 3. Crash / Restart Recovery for Paid Duels (`BIZ-004`)

- **During `WAITING` / `MATCHED`:** Safe — DB-backed; `paid-duels.service.ts:sweep()` runs every 5 s (adaptive up to 30 min) with Redis lock `job:paid-duels-sweep`. Reconnecting clients receive `paid:matched` via `matchedRoomFor()`.
- **During `ACTIVE`:** `LiveDuel` is lost on duel-engine restart.
  - `DuelsGateway` sweeper only marks `ACTIVE` duels `>15 min` old as `ABANDONED`, on a **30-minute** timer.
  - Only **after** the duel flips to `ABANDONED` does `paid-duels.service.ts:sweep()` call `cancelRoom()` to refund escrowed coins (`duel:refund:${roomId}:${cycle}:${userId}`).
  - **Result:** Coin recovery is eventually consistent (good — money is not permanently lost), **but** players are locked out of `maxActiveRoomsPerUser` and deprived of their coins for **15–45 minutes** after any engine restart or crash.
- **After `Duel.status = 'FINISHED'` before `settle()`:** `paid-duels.service.ts:sweep()` detects `duel.status === 'FINISHED' && duel.winner` and invokes `settle()` safely (idempotent via conditional `status: { in: ['MATCHED', 'ACTIVE'] }` and ledger keys).

---

## 4. Concurrency, Booking, Policy & Accounting Gaps

- **Booking Serialisation (Solid):** `join()` holds `pg_advisory_xact_lock('stake-duel-join:' || userId)`, `takeSeat()` locks `DuelRoom FOR UPDATE`, supports `idempotencyKey` replay (`DuelBookingAttempt`), and checks `expectedEntryCoins` / `expectedPrizeCoins` / `expectedStartsAt`.
- **Offer Creation & Fee Race (`BIZ-010`):**
  - `createOffer()` and `createBulkOffers()` never validate `questionSelection.getAvailability()`. Students can escrow coins for empty topics that fail at kickoff.
  - `updateCategory(applyFeeToOpenOffers=true)` modifies `duelOffer.prizeCoins` and `OPEN` `duelRoom.prizeCoins` without `FOR UPDATE`, and `takeSeat()` only re-verifies `liveOffer.entryCoins` (not `prizeCoins`) when clients omit `expectedPrizeCoins`.
- **IDOR (`BIZ-006`):** `duel:state` (`roomId`) → `roomStateFor()` lacks participant check; `paid:subscribe_room` allows any authenticated socket to eavesdrop on any `paid_room:<roomId>`.
- **Age Gate Bypass (`BIZ-007`):** In [compete-policy.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/compete-policy.service.ts#L201-L210), `if (minorFlag && !paidCfg?.minorsAllowed)` silently skips `STRICT` `minAgeStakeDuel` enforcement whenever `minAgeStakeDuel > adultAge` or `paidCfg.minorsAllowed === true`.
- **Team Prize Display & Single-Player Forfeit (`BIZ-008`):**
  - `settle()` clamps payout via `teamPrize(advertised, entry, humans, winners)`, matching `buildRoomSummary.projectedWinCoins`. **However**, `compete.service.ts:1203` (`duelResultDetail`) computes `floor(room.prizeCoins / winningTeamSize)`, showing an inflated un-clamped prize whenever scheduled team rooms contain bot seats/vacancies.
  - In 2v2–4v4 paid duels, one teammate emitting `duel:forfeit` forfeits the **entire team's** escrowed coins (`duels.gateway.ts:1617`).
- **Bot Bankroll Accounting (`BIZ-020`):** `prepareScheduledTeams()` checks `coinBalance >= entryCoins` for team replacement bots, yet never debits `botPersona.coinBalance` or posts escrow. In 1v1 bot wins, `botPersona.coinBalance` gains `prizeCoins` while the ledger credits `entryPaise` to `PLATFORM_REVENUE`.
- **Minor Name Leak (`BIZ-009`):** `buildRoomSeats()` and `stake-duel-categories.service.ts` expose raw `user.displayName` without `publicName()` masking.
- **Ephemeral Reminder Dedupe (`BIZ-019`):** 5-minute scheduled reminders use Redis key `duel:reminded:...` instead of Postgres `ReminderLog`, so a Redis flush/restart causes duplicate notifications every 5 s sweep.
- **Tie Resolution:** Same-score ties (`winner === 'DRAW'`) trigger 100% `refundDuelEntry()` for every human player (and refund 1v1 bot stake back to `PLATFORM_PROMO_EXPENSE`), with zero platform fee.
