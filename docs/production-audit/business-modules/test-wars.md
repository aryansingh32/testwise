# Business Module — Test Wars / Tournaments & Results

**Source Files Audited:**
- [tournaments.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tournaments/tournaments.controller.ts) (158 lines)
- [tournaments.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tournaments/tournaments.service.ts) (852 lines)
- [registrations.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tournaments/registrations.service.ts) (389 lines)
- [results.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/results/results.service.ts) (686 lines)
- [scoring.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/attempts/scoring.ts) (206 lines)

**Related Master Findings:** `BIZ-012`, `BIZ-027`, `BIZ-028`, `BIZ-036`

---

## 1. Tournament Lifecycle State Machine (`TournamentStatus`)

```mermaid
stateDiagram-v2
    [*] --> DRAFT: "create() / duplicate()"
    DRAFT --> SCHEDULED: "transition() [policyViolations == 0]"
    SCHEDULED --> DRAFT: "transition() [0 registrations]"
    SCHEDULED --> REG_OPEN: "autoAdvance() at registrationOpensAt"
    REG_OPEN --> REG_CLOSED: "autoAdvance() at registrationClosesAt"
    REG_CLOSED --> LIVE: "autoAdvance() / transition() [testId, minParticipants, rooms, pool funded]"
    REG_CLOSED --> CANCELLED: "autoAdvance() [confirmed < minParticipants]"
    LIVE --> IN_REVIEW: "endLive() at endsAt + gracePeriodSeconds"
    IN_REVIEW --> FINAL: "results.finalize() [PROVISIONAL version required]"
    FINAL --> IN_REVIEW: "results.reopen() [no PAID/APPROVED rewards, no tie refund started]"
    FINAL --> REWARDS_APPROVED: "transition() [no ELIGIBLE un-DQ'd rewards left]"
    REWARDS_APPROVED --> CLOSED: "transition()"
    SCHEDULED --> CANCELLED: "cancel() [reason required]"
    REG_OPEN --> CANCELLED: "cancel() [refund all paid]"
    LIVE --> CANCELLED: "cancel() [closeTournament + refund all]"
```

### Allowed vs Prohibited Guards
- **Money Policy Gate:** `DRAFT -> SCHEDULED`, `REG_OPEN` registration, and post-publish edits verify `policy.money` (`paidEntryEnabled`, `cashRewardsEnabled`, `entryFundedPrizesEnabled`).
- **Entry-Funded Pool Check:** `move(..., 'LIVE')` locks `Tournament FOR UPDATE` and verifies `PRIZE_POOL_LIABILITY >= prizePoolFromTiers(prizeTiers)` and zero `CANCELLED` rooms with un-cancelled registrations.
- **Post-Publish Rule Lock:** `update()` blocks modifying `MATERIAL_FIELDS` once `registrations > 0`; slug is permanently immutable after publish.
- **Unpublish Lock:** `SCHEDULED -> DRAFT` blocked if any `Registration` exists.
- **Room Capacity Rules:** `syncTournamentRooms()` enforces `maxParticipants === teamPlayers * 2 * roomCount` for side-based team/duel events (`DUEL` / `isTeamEvent` / `teamSize > 1`).

---

## 2. Registration, Room/Slot Booking & Concurrency

- **Row Locking (Strong):** `register()`, `cancel()`, `promoteWaitlist()`, `move(..., 'LIVE')`, and `cancelRoomSystem()` all acquire `SELECT id FROM "Tournament" WHERE id = $id FOR UPDATE`.
- **Idempotency:** Paid registrations wrap `singleFlight` (per-replica) around `pg_advisory_xact_lock(hashtextextended(idempotencyKey, 0))` and reject reused keys across different users/kinds.
- **Slot Claiming:** `claimSlotForReg()` performs a conditional `updateMany({ where: { id: slot.id, status: 'AVAILABLE' } })` inside the transaction; once `openLeft === 0`, the room moves `OPEN -> READY`.
- **Free Waitlist (`BIZ-027`):** `promoteWaitlist()` runs only on student `cancel()` of a `CONFIRMED` seat in non-slotted `FREE` tournaments. Increasing `maxParticipants` via `update()` does **not** promote waiting students.
- **Auto-Advance Loop & Lock Risk (`BIZ-027`):**
  - If a `REG_CLOSED` tournament reaches `startsAt` with `!t.testId`, `autoAdvance()` logs a warning and returns `{ active: true, nextDelayMs: 5_000 }` forever — polling every 5 seconds until an admin attaches a test or cancels.
  - `endLive()` runs `attempts.closeTournament(id)` sequentially (`for ... await submit()`). For large tournaments, total execution time can exceed the `120_000 ms` Redis lock TTL, letting a second replica run `closeTournament` concurrently (safe via `FOR UPDATE`, but adds DB contention).
- **Room Cancellation Recovery (Solid):** `cancelRoomSystem()` flips room/slots to `CANCELLED` first, then `cancelRoomRegistrations()` refunds paid orders; `prepareRoomsForStart()` detects `CANCELLED` rooms with lingering non-cancelled registrations and retries refunds before allowing `LIVE`.

---

## 3. Scoring, Tie Resolution & `refundOnTie` Contradiction (`BIZ-012`)

- **Published Tie-Break Order ([scoring.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/attempts/scoring.ts#L182-L199)):**
  1. `score` (desc)
  2. `accuracy` (desc)
  3. `timeTakenSec` (asc)
  4. `submittedAt` (asc)
  Exact ties across all four criteria share the same rank. Percentile = `round(((n - rank) / (n - 1)) * 10000) / 100`.
- **Defect — `topTie()` Disagrees with `rankEntries()` (`BIZ-012`):**
  - [results.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/results/results.service.ts#L39-L44) defines `topTie()` using **only `score + adjustment`**.
  - When `refundOnTie && entryMode === 'PAID'`, two players with identical raw score (e.g., Player A: 90 pts, 95% accuracy, 10 min → Rank #1; Player B: 90 pts, 60% accuracy, 55 min → Rank #2) are both flagged as a top tie, their rewards are set to `WITHHELD`, and both orders are 100% refunded on `finalize()`.

---

## 4. Result Versioning, Rewards, RP & Reopen (`BIZ-028`, `BIZ-036`)

- **Result Version Flow:** `IN_REVIEW` → `generate()` (supersedes old `PROVISIONAL`, carries forward prior overrides & latest `DISQUALIFY`/`REINSTATE` proctor decisions on first version) → `finalize()` (`FOR UPDATE` on `ResultVersion`, marks `FINAL`, runs tie refunds if enabled) → `rewards()` (`APPROVE` / `MARK_PAID` / `PAY_COINS` / `WITHHOLD`).
- **Atomic Reward Transitions:** Every `rewards()` mutation checks `version.status === 'FINAL'` under row lock and performs conditional `updateMany({ where: { id, rewardStatus: e.rewardStatus, disqualified: false } })` before posting ledger entries.
- **Reopen Side-Effect Leak (`BIZ-028`):** `finalize()` awards `top10TournamentBonus` XP and `tournament_rp` boosts (`duelRating` + `seasonStanding.rating`, guarded by `reminderLog` key `tournament_rp:${tournamentId}:${userId}`). Calling `reopen()` reverts `ResultVersion` to `PROVISIONAL` and `Tournament` to `IN_REVIEW`, **but never reverts XP or RP** — a participant later disqualified keeps their RP and XP permanently.
- **`PAY_COINS` Sub-Coin Remainder (`BIZ-028`):** `coinsFor = floor(paise / coinValuePaise)` ([results.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/results/results.service.ts#L409)) leaves fractional coin remainders (`paise % coinValuePaise`) permanently inside `PRIZES_PAYABLE`.
- **Score Adjustment Drift (`BIZ-036`):** `attempts.service.ts:result()` displays the raw `attempt.score` even when an admin applied a `ResultEntry.adjustment` in `ResultsService`.
- **Minor Privacy:** `ResultsService.names()` correctly masks minors via `publicName(u.displayName, isMinor(u, age.adultAge), policy.hideMinorNames)`.
