# Tournaments & Test Wars

- **Title:** Deep-Dive: Tournaments & "Test Wars" Engine
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Status:** `IMPLEMENTED_SOURCE_VERIFIED` (for `MASS` / Test War mode; `KNOCKOUT`, `LEAGUE`, `DUEL` formats `PARTIALLY_IMPLEMENTED` / `CONFIGURED_BUT_NOT_CONSUMED`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document covers the complete **Tournaments** subsystem—branded in mobile and admin UI as **"Test Wars"** (`en.ts:26,209`, `Tournaments.tsx:20`, `TournamentEditor.tsx:222`). It traces lifecycle automation, registration and seat allocation, entry-fee handling, proctored attempt gating, transparent rule-change logging, and result publication.

### Source Files Inspected

- `apps/api/src/tournaments/tournaments.controller.ts` (1–76/76)
- `apps/api/src/tournaments/tournaments.service.ts` (1–459/459)
- `apps/api/src/tournaments/registrations.service.ts` (1–259/259)
- `apps/api/src/tournaments/registration-consistency.spec.ts` (1–42/42)
- `apps/api/src/tournaments/start-safety.spec.ts` (1–29/29)
- `apps/api/src/cms/cms.controller.ts` (1–304/304)
- `apps/api/src/student.controller.ts` (1–425/425)
- `apps/api/src/common/eligibility.ts` (1–47/47)
- `apps/api/src/attempts/{attempts.service.ts (1–807/807), scoring.ts (1–206/206)}`
- `apps/api/src/results/results.service.ts` (1–396/396)
- `apps/api/src/payments/{payments.service.ts (1–721/721), ledger.service.ts (1–78/78)}`
- `packages/shared/src/{enums.ts (1–304), format.ts (1–28), notifications.ts (line 63), schemas.ts (1–571)}`
- `apps/mobile/src/{app/(tabs)/arena.tsx (1–228), app/tournament/[slug]/index.tsx (1–354), app/tournament/[slug]/results.tsx (1–164), components/TournamentActions.tsx (1–142), components/TournamentCard.tsx (1–134), i18n/en.ts (160–224)}`
- `apps/admin/src/pages/{Tournaments.tsx (1–64), TournamentEditor.tsx (1–442), Results.tsx (1–293)}`
- `apps/api/prisma/schema.prisma` (partial: 955–1100, 1210–1365, 1590–1780)

---

## 2. Actual Implementation Description & "Test Wars" Mapping

- **"Test Wars" Identity (`en.ts:26,209`, `TournamentEditor.tsx:222`):** In student onboarding (`"Join Test Wars with thousands of students"`), tournament format labels (`formats.MASS = 'Test War'`), push notifications (`notifications.ts:63`), and Admin (`"Mass Test War"`), **"Test Wars"** is the product name for **scheduled mass-participation tournaments** backed by `TournamentsService`.
- **Format Mismatch (`CMP-006` — `PARTIALLY_IMPLEMENTED` / `CONFIGURED_BUT_NOT_CONSUMED`, `HIGH`):**
  `TournamentFormat` (`schema.prisma:971-976`) and `TournamentEditor.tsx:222` allow creating tournaments with 4 formats:
  1. `MASS` ("Test War") — `IMPLEMENTED_SOURCE_VERIFIED`
  2. `KNOCKOUT` ("Knockout") — `PARTIALLY_IMPLEMENTED` / `CONFIGURED_BUT_NOT_CONSUMED`
  3. `LEAGUE` ("League") — `PARTIALLY_IMPLEMENTED` / `CONFIGURED_BUT_NOT_CONSUMED`
  4. `DUEL` ("Duel series") — `PARTIALLY_IMPLEMENTED` / `CONFIGURED_BUT_NOT_CONSUMED`
  Backend lifecycle (`tournaments.service.ts`), attempt generation (`attempts.service.ts`), and ranking (`scoring.ts:185-206`, `results.service.ts`) make **zero branching** on `format`: all four run an identical single-attempt, single-window, flat leaderboard contest. There are no elimination brackets, round-robin fixtures, or multi-round pairings.

---

## 3. Detailed Functionality

### Public, Student & Admin Endpoints

- **`TournamentsController` (`v1/tournaments`, `tournaments.controller.ts`):** Public listing (`listPublic` with filters) and slug detail (`detailPublic`).
- **`HomeController` (`v1/home`, `cms.controller.ts`):** 8s `TtlCache` home feed sorts live/upcoming tournaments matching the signed-in student's target `exams` first.
- **`StudentController` (`v1`, `student.controller.ts`):** Registration check/register/cancel (`RegistrationsService`), exam attempt start (`AttemptsService`), and personal results (`ResultsService.forStudent`).
- **`AdminTournamentsController` (`v1/admin/tournaments`, `tournaments.controller.ts`):** List, detail, policy violations check (`policyViolations`), create, duplicate, update (logging `MATERIAL_FIELDS` changes), explicit status `transition`, and delete (`remove`).

### Automated 5-Second Lifecycle (`TournamentsService.autoAdvance`, `tournaments.service.ts:108-159`)

- Every **5 seconds**, `TournamentsService` acquires Redis distributed lock `job:tournament-lifecycle` (`RedisService.withLock`) so only one replica executes state transitions:
  1. `SCHEDULED -> REG_OPEN` when `regOpensAt <= now`.
  2. `REG_OPEN -> REG_CLOSED` when `regClosesAt <= now`.
  3. `REG_CLOSED -> LIVE` (or auto-`CANCELLED`!) when `startsAt <= now`: if confirmed registrations `< minParticipants`, automatically calls `cancel()` (and refunds via `RegistrationsService.cancelAll`); otherwise checks prize-pool funding safety (`move()`) and transitions to `LIVE`.
  4. `LIVE -> IN_REVIEW` when `now >= endsAt + exam.integrity.gracePeriodSeconds`, calling `endLive()` (force-submits open attempts and closes window).

### Prize-Pool Funding Safety Check (`tournaments.service.ts:172-177`, `start-safety.spec.ts`)

- When `fundingSource === 'ENTRY_FEES'`, transitioning into `LIVE` locks the `Tournament` row `FOR UPDATE`, sums `PRIZE_POOL_LIABILITY` ledger entries (`creditPaise - debitPaise`), and **blocks** entry to `LIVE` if `funded < prizePoolFromTiers(prizeTiers)` (`packages/shared/src/format.ts:11-13`).

### Seat Management, Eligibility & Waitlisting (`RegistrationsService`, `registrations.service.ts:1-259`)

- Evaluates `eligibility()` (`common/eligibility.ts:1-47`: minXp, minStreak, minLevel, allowedExamIds, allowedAudiences, adultOnly, requiresVerifiedEmail, class/age filters).
- Enforces `maxParticipants` atomically; overflows enter waitlist and automatically promote (`promoteWaitlist`) upon cancellation while registration remains open.
- **Transparency Audit Trail (`tournaments.service.ts` `MATERIAL_FIELDS`):** Editing material parameters (dates, prizes, entry fee, scoring, eligibility) after publication appends structured change entries exposed in student UI (`en.ts:204-207`: `"Nothing hidden"` / `"Rule-change history"`).

---

## 4. Data & Control Flow

```mermaid
flowchart LR
    Admin["Admin creates/publishes\nTournamentEditor.tsx"] -->|"DRAFT -> SCHEDULED"| Ticker["5s Scheduler\njob:tournament-lifecycle"]
    Ticker -->|"regOpensAt"| RegOpen["REG_OPEN\nRegistrationsService.register()"]
    RegOpen -->|"regClosesAt"| RegClosed["REG_CLOSED"]
    RegClosed -->|"startsAt & count < minParticipants"| Cancel["CANCELLED + Refund All"]
    RegClosed -->|"startsAt & pool funded"| Live["LIVE\nPreflight (/exam/check) -> Attempt"]
    Live -->|"endsAt + gracePeriodSeconds"| Review["IN_REVIEW\nProctor Review + AnswerAnalysis"]
    Review -->|"ResultsService.generate() -> finalize()"| Final["FINAL\nPublished Ranks + Certificates"]
    Final -->|"ResultsService.rewards()"| Rewards["REWARDS_APPROVED -> CLOSED"]
```

---

## 5. Edge Cases & Known Limitations

- **Paid Registration Hard-Coded to Coins (`CMP-007`):** Although `TournamentEditor.tsx:271` inputs `entryFeeRupees` (`entryFeePaise`), `registrations.service.ts:99-101, 121-123` includes `PENDING_PAYMENT` order handling, and `TournamentActions.tsx:3,53-65,131` wires `CheckoutSheet` (`Checkout.tsx`) for Razorpay/Mock orders, `registrations.service.ts:161-165` unconditionally calls `this.payments.createCoinOrder(...)` (`status: 'PAID'`, `provider: 'COINS'` or `'NONE'`). Razorpay gateway checkout on `TournamentActions.tsx` is therefore unreachable for tournament joins, and student UI renders `coinPrice(d.entryFeePaise)` (`TournamentActions.tsx:98`).
- **`reopen()` State Machine Bypass (`CMP-011`):** `ResultsService.reopen()` (`results.service.ts:162-180`) sets `Tournament.status` back from `FINAL` to `IN_REVIEW` directly inside a Prisma transaction, even though `TOURNAMENT_TRANSITIONS.FINAL` (`enums.ts:59-70`) only permits `['REWARDS_APPROVED', 'CLOSED']`.
- **Unproctored Fallback Monitoring (`CMP-008`):** Even if `proctoring.mode === 'OFF'`, non-proctored tournament attempts log `APP_BACKGROUND` via `POST /v1/attempts/:id/events` (`attempts.service.ts:500-510`) if `exam.integrity.autoSubmitAfterBackgroundCount > 0`.

---

## 6. Related Documents

- [Competition State Machines](./COMPETITION-STATE-MACHINES.md)
- [Lobbies & Rooms](./LOBBIES-AND-ROOMS.md)
- [Scoring & Ranking](./SCORING-AND-RANKING.md)
- [Proctoring & Anti-Cheat](./PROCTORING-AND-ANTI-CHEAT.md)
- [Competition Settlement](./COMPETITION-SETTLEMENT.md)
- [Competition User Journeys](../user-flows/COMPETITION-JOURNEYS.md)
