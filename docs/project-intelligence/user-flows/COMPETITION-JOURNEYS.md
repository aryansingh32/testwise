# Competition User Journeys (Tournaments / Test Wars & Compete Hub)

- **Title:** End-to-End Student & Admin Journeys for Tournaments ("Test Wars")
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document maps every user-facing flow through **Compete** (`arena.tsx`), Tournament discovery (`Home` / `TournamentCard`), Registration, Preflight verification (`/exam/check`), Live Exam play (`/exam/[attemptId]`), Results/Certificate verification (`/tournament/[slug]/results`, `/verify/:code`), and Admin lifecycle/settlement workflows.

### Source Files Inspected

- `apps/mobile/src/app/(tabs)/{arena.tsx (1–228), home.tsx (1–952)}`
- `apps/mobile/src/app/tournament/[slug]/{index.tsx (1–354), results.tsx (1–164)}`
- `apps/mobile/src/app/exam/{check.tsx (1–344), [attemptId].tsx (1–849)}`
- `apps/mobile/src/components/{TournamentActions.tsx (1–142), TournamentCard.tsx (1–134), Checkout.tsx (1–460)}`
- `apps/mobile/src/lib/proctor/` (all 11 files)
- `apps/mobile/src/i18n/en.ts` (160–224)
- `apps/admin/src/pages/{Tournaments.tsx (1–64), TournamentEditor.tsx (1–442), Proctoring.tsx (1–653), Results.tsx (1–293)}`
- `apps/api/src/{tournaments/*, results/results.service.ts, proctoring/*, public.controller.ts, cms/cms.controller.ts}`

---

## 2. Student Journey 1: Tournament Discovery & Registration

1. **Discovery (`home.tsx`, `arena.tsx`, `TournamentCard.tsx`):**
   - `GET /v1/home` (`HomeController`, 8s `TtlCache`) highlights live/upcoming contests prioritized by the student's selected target `exams`.
   - Navigating to the **Compete** tab (`arena.tsx`) displays tabs for **Contests** (`TournamentCard`), **Quiz battle** (`DuelHub`), and **Rankings** (`en.ts:212-216`), with exam & free/paid filters.
2. **Inspecting Rules & Transparency (`tournament/[slug]/index.tsx`):**
   - Student inspects schedule, prize tiers (`prizePoolFromTiers`), funding source (`PLATFORM`, `SPONSOR`, `ENTRY_FEES`), eligibility constraints, refund rules, and **`Rule-change history`** (`MATERIAL_FIELDS` transparency log, `en.ts:204-207`).
3. **Seat Registration (`TournamentActions.tsx:1-142` -> `RegistrationsService.register`):**
   - **Free Tournament:** Directly grants `CONFIRMED` seat (or `WAITLISTED` if `maxParticipants` filled).
   - **Paid Tournament (`CMP-007`):** Mobile displays coin price (`coinPrice(d.entryFeePaise)` at `TournamentActions.tsx:98`) and invokes registration, which executes `payments.createCoinOrder()` (`registrations.service.ts:161-165`), immediately deducting wallet coins and confirming the seat (`CheckoutSheet` Razorpay UI in `TournamentActions.tsx:131` is dead/unreachable for tournament joins).
   - **Self-Cancellation:** Before `regClosesAt`, student can cancel to receive an automatic coin refund and trigger `promoteWaitlist()`.

---

## 3. Student Journey 2: Preflight, Proctored Live Test & Submission

```mermaid
sequenceDiagram
    actor S as Student
    participant Tour as /tournament/[slug]
    participant Chk as /exam/check (exam/check.tsx)
    participant API as HTTP API + Attestation
    participant LK as LiveKit + /proctor WS
    participant Ex as /exam/[attemptId]

    S->>Tour: Tap "Start Test" (when status == LIVE)
    alt ProctorMode != OFF
        Tour->>Chk: Navigate to preflight lobby
        Chk->>API: GET /v1/proctor/netcheck & POST /v1/proctor/attest/challenge
        Chk->>Chk: Native Play Integrity / App Attest + DeviceIntegrityModule checks
        Chk->>API: POST /v1/proctor/preflight -> ProctorSession created
        opt mode == LIVE (liveStream == true)
            Chk->>API: POST /v1/proctor/live-token
            Chk->>LK: connectLive() (publish-only stream starts at L225)
        end
        Chk->>Ex: Navigate to exam attempt
    else ProctorMode == OFF
        Tour->>Ex: Start attempt directly (APP_BACKGROUND fallback only)
    end

    loop During Attempt
        Ex->>LK: WS /proctor hb every 10s -> receives { reattestDue }
        Ex->>API: Flags/snapshots (strictMode triggers instant terminate() at >=0.7)
    end
    S->>Ex: Submit (or auto-submitted at endsAt + gracePeriodSeconds)
```

- **Strict Enforcement Risk (`CMP-005`):** Because `strictMode: true` ships by default (`config.ts:606-607`), triggering any single strict `DEVICE` integrity flag (e.g., overlay window, external display, debugger, root/jailbreak, screen capture) with confidence `>= 0.7` immediately terminates the student's attempt without 3 warnings.

---

## 4. Student Journey 3: Post-Exam Review, Final Results & Rewards

1. **Under Review (`IN_REVIEW`):** Immediately after `endsAt + gracePeriodSeconds`, `TournamentsService.endLive()` closes open attempts. `AnswerAnalysisService` (`60s` job on `worker`) scans submitted attempts for `ANSWER_COLLUSION`, `ANSWER_SPEED`, and `ANSWER_TIMING`. Admins review flags in `Proctoring.tsx` / `Results.tsx` (`disqualify`, `ban-device`, `reinstateAttempt`, or adjust scores) and run `ResultsService.generate()` -> `finalize()`.
2. **Published Ranks & Certificates (`tournament/[slug]/results.tsx`, `public.controller.ts`):**
   - Students view rank, 4-tier tie-breaker details, percentile, and prize status.
   - Public QR/code verification routes (`GET /v1/results/verify/:code` and HTML `/verify/:code`) validate published certificates independently.
3. **Reward Payouts (`ResultsService.rewards`):**
   - Admin approves (`APPROVE`) and pays prizes either directly to student earned wallet (`PAY_COINS` -> `EARN_PRIZE`) or records external bank/UPI settlement (`MARK_PAID`).

---

## 5. Related Documents

- [Tournaments & Test Wars](../competitions/TOURNAMENTS-AND-TEST-WARS.md)
- [Proctoring & Anti-Cheat](../competitions/PROCTORING-AND-ANTI-CHEAT.md)
- [Competition Settlement](../competitions/COMPETITION-SETTLEMENT.md)
- [Duel User Journeys](./DUEL-JOURNEYS.md)
