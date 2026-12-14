# Competition State Machines

- **Title:** Formal State Machines for Tournaments, Duels, Paid Rooms, Registrations, Results & Proctoring
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document consolidates every verified lifecycle state machine governing Testwise competitions: `TournamentStatus`, `RewardStatus`, Paid `DuelRoom` seats, live `Duel` execution, `TournamentRegistration` seats/waitlists, and `ProctorSession` monitoring. Deviations between declared transition maps (`TOURNAMENT_TRANSITIONS`) and actual DB mutations (`ResultsService.reopen`, `forfeit`) are highlighted explicitly.

### Source Files Inspected

- `packages/shared/src/enums.ts` (1–304/304; `TOURNAMENT_TRANSITIONS` lines 59–70)
- `apps/api/src/tournaments/{tournaments.service.ts (1–459), registrations.service.ts (1–259)}`
- `apps/api/src/results/results.service.ts` (1–396/396; specifically `L162-239`)
- `apps/api/src/duels/{duels.gateway.ts (1–892), paid-duels.service.ts (1–467), duels.service.ts (1–405)}`
- `apps/api/src/proctoring/proctoring.service.ts` (1–799/799)
- `apps/admin/src/pages/TournamentEditor.tsx` (1–442/442; line 367)

---

## 2. Tournament Lifecycle State Machine (`TournamentStatus`)

Source of truth: `TOURNAMENT_TRANSITIONS` (`packages/shared/src/enums.ts:59-70`), consumed by `TournamentsService.move()` (`tournaments.service.ts:172+`) and `TournamentEditor.tsx:367`. Automated progression runs every 5s via `TournamentsService.autoAdvance()` (`tournaments.service.ts:108-159`) under Redis lock `job:tournament-lifecycle`.

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> SCHEDULED: Admin publish / transition()
    DRAFT --> CANCELLED: Admin cancel()

    SCHEDULED --> REG_OPEN: Auto (regOpensAt <= now) or Admin
    SCHEDULED --> DRAFT: Admin revert
    SCHEDULED --> CANCELLED: Admin cancel()

    REG_OPEN --> REG_CLOSED: Auto (regClosesAt <= now) or Admin
    REG_OPEN --> CANCELLED: Admin cancel()

    REG_CLOSED --> LIVE: Auto (startsAt <= now & minParticipants met & pool funded)
    REG_CLOSED --> REG_OPEN: Admin reopen registration
    REG_CLOSED --> CANCELLED: Auto (startsAt & count < minParticipants) or Admin

    LIVE --> IN_REVIEW: Auto (now >= endsAt + gracePeriodSeconds -> endLive) or Admin

    IN_REVIEW --> FINAL: ResultsService.finalize()
    FINAL --> IN_REVIEW: UNLISTED BYPASS - ResultsService.reopen() (CMP-011)
    FINAL --> REWARDS_APPROVED: ResultsService.rewards() / transition
    FINAL --> CLOSED: Admin transition (no rewards)

    REWARDS_APPROVED --> CLOSED: Admin transition / payouts complete

    CLOSED --> [*]
    CANCELLED --> [*]
```

- **Important Guard (`start-safety.spec.ts`, `tournaments.service.ts:172-177`):** `REG_CLOSED -> LIVE` checks `minParticipants` and, when `fundingSource === 'ENTRY_FEES'`, locks `Tournament` `FOR UPDATE` and requires `SUM(PRIZE_POOL_LIABILITY credit - debit) >= prizePoolFromTiers(prizeTiers)`.
- **Verified Anomaly (`CMP-011`):** `ResultsService.reopen()` (`results.service.ts:162-180`) updates `FINAL -> IN_REVIEW` directly inside a Prisma transaction despite `TOURNAMENT_TRANSITIONS.FINAL` only listing `['REWARDS_APPROVED', 'CLOSED']`.

---

## 3. Result & Reward Settlement State Machine (`RewardStatus`)

Source: `ResultsService` (`results.service.ts:182-239`) using `FOR UPDATE` lock on `ResultVersion` + atomic `updateMany` on `ResultEntry`.

```mermaid
stateDiagram-v2
    [*] --> NONE: Generated outside prize tiers or disqualified
    [*] --> ELIGIBLE: Generated within prizeTiers & !disqualified

    ELIGIBLE --> APPROVED: Action APPROVE (liability -> PRIZES_PAYABLE)
    ELIGIBLE --> WITHHELD: Action WITHHOLD

    APPROVED --> PAID: Action MARK_PAID (bank/UPI) or PAY_COINS (wallet earned)
    APPROVED --> WITHHELD: Action WITHHOLD

    PAID --> [*]
    WITHHELD --> [*]
    NONE --> [*]
```

---

## 4. Paid Coin Duel Room & Live Duel State Machines

### Paid `DuelRoom` Lifecycle (`PaidDuelsService` + `DuelsGateway`)

```mermaid
stateDiagram-v2
    [*] --> OPEN: Offer room initialized
    OPEN --> WAITING: Player A takeSeat() (wallet debit -> DUEL_ESCROW)
    WAITING --> OPEN: Player A leave() before match (cycle unchanged, refund)
    WAITING --> WAITING: Expired waitingUntil reclaimed by new Player A (cycle + 1, stale A refunded)
    WAITING --> ACTIVE: Player B takeSeat() or fillPaidRoomsWithBots() -> start()
    ACTIVE --> FINISHED: DuelsGateway.finish() -> PaidDuelsService.settle()
    ACTIVE --> CANCELLED: 15m ABANDONED sweep() or Admin cancelRoom() (refund both)
    WAITING --> CANCELLED: Admin cancelRoom() or sweep() expiry cleanup
    FINISHED --> [*]
    CANCELLED --> [*]
```

### Real-Time `Duel` Match Execution (`DuelsGateway`, `duels.gateway.ts`)

```mermaid
stateDiagram-v2
    [*] --> MATCHING: queue:join / challenge:wait / Paid room
    MATCHING --> STARTED: start() (H2H or Bot; compute targetOutcome if PAID vs Bot)
    STARTED --> ASKING_ROUND: ask(i = 1..5) (emit Q[i], schedule botAnswer & round timer)
    ASKING_ROUND --> RESOLVING_ROUND: Both answered OR round timer expired -> resolve()
    RESOLVING_ROUND --> ASKING_ROUND: i < 5 -> next question
    RESOLVING_ROUND --> FINISHED: i == 5 -> DuelsService.finish()
    ASKING_ROUND --> FINISHED: duel:forfeit (inflates opponent score -> loss, CMP-009)
    ASKING_ROUND --> ABANDONED: Stale 15m inactivity cleanup (L131 -> Paid refund sweep)
    FINISHED --> REMATCH_WAIT: rematch:request (optional, timeout guarded at L764)
    REMATCH_WAIT --> STARTED: Opponent or Bot accepts rematch (L822)
    REMATCH_WAIT --> [*]: Declined or timeout
```

---

## 5. Tournament Registration & Proctoring Session States

### Tournament Seat & Waitlist (`RegistrationsService`, `registrations.service.ts:1-259`)

```mermaid
stateDiagram-v2
    [*] --> PENDING_PAYMENT: Razorpay order CREATED (legacy/unreachable path, CMP-007)
    [*] --> CONFIRMED: Free OR Coins Paid (createCoinOrder) & seats available
    [*] --> WAITLISTED: Free/Paid & maxParticipants reached
    PENDING_PAYMENT --> CONFIRMED: Webhook PAID (dead path for tournaments)
    WAITLISTED --> CONFIRMED: promoteWaitlist() when CONFIRMED user cancels
    CONFIRMED --> CANCELLED: User cancel() or Tournament cancelAll() (coin refund)
    WAITLISTED --> CANCELLED: User cancel() or Tournament cancelAll() (coin refund)
    CONFIRMED --> [*]
    CANCELLED --> [*]
```

### Proctoring Monitoring & Enforcement (`ProctoringService`, `proctoring.service.ts:1-799`)

```mermaid
stateDiagram-v2
    [*] --> PREFLIGHT: POST /v1/proctor/preflight (device, attestation, media checks)
    PREFLIGHT --> MONITORING: Attempt begins (/proctor WS hb every 10s)
    MONITORING --> OFFLINE: 15s job:proctor-offline detects missing heartbeat
    OFFLINE --> MONITORING: Heartbeat resumes
    MONITORING --> TERMINATED: Admin terminate() OR strictMode DEVICE flag (confidence >= 0.7) OR autoSubmitRules threshold
    MONITORING --> DISQUALIFIED: Admin block() / disqualify() / instantDisqualify
    TERMINATED --> REINSTATED: Admin reinstateAttempt() (reinstate.spec.ts)
    DISQUALIFIED --> REINSTATED: Admin reinstateAttempt()
    MONITORING --> COMPLETED: Attempt submitted normally
    COMPLETED --> FLAGGED_POST_HOC: 60s AnswerAnalysisService (ANSWER_COLLUSION / SPEED / TIMING)
```

---

## 6. Verification & Known Limitations

- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`), backed by unit tests `start-safety.spec.ts`, `registration-consistency.spec.ts`, `reward-consistency.spec.ts`, `auto-submit.spec.ts`, `heartbeat.spec.ts`, `reinstate.spec.ts`, and `paid-economy.spec.ts`.
- **Known Limitations:** State diagram labels reflect verified paths from inspected services; the exact SQL enum identifiers for `ProctorSessionStatus` inside the uninspected slices of `schema.prisma` were not expanded beyond verified behavioral state transitions in `ProctoringService`.

---

## 7. Related Documents

- [Tournaments & Test Wars](./TOURNAMENTS-AND-TEST-WARS.md)
- [1v1 Duels System](./DUELS.md)
- [Disconnect & Recovery](./DISCONNECT-AND-RECOVERY.md)
- [Competition Settlement](./COMPETITION-SETTLEMENT.md)
