# Scoring, Tie-Breaking, Elo Ratings & Leaderboards

- **Title:** Scoring Formulas, Tie-Breakers, Elo Math & Leaderboards
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present across `apps/api/src/attempts/scoring.ts`, `apps/api/src/attempts/attempts.service.ts`, and `apps/api/src/duels/duels.service.ts`)
- **Overall Status:** `IMPLEMENTED_SOURCE_VERIFIED` (unit-tested for pure scoring/Elo/tie-breaker logic)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document covers every score calculation, tie-breaking cascade, Elo rating adjustment, tier classification, XP grant, and leaderboard query across 1v1 Duels, Tournaments, and Home CMS rankings.

### Source Files Inspected

- `apps/api/src/duels/duel-logic.ts` (1–105/105)
- `apps/api/src/duels/duel-logic.spec.ts` (1–112/112)
- `apps/api/src/duels/duels.service.ts` (1–405/405)
- `apps/api/src/duels/duels.gateway.ts` (1–892/892)
- `apps/api/src/attempts/scoring.ts` (1–206/206)
- `apps/api/src/results/results.service.ts` (1–396/396)
- `apps/api/src/cms/cms.controller.ts` (1–304/304)
- `apps/mobile/src/app/tournament/[slug]/results.tsx` (1–164/164)
- `apps/admin/src/pages/Results.tsx` (1–293/293)

---

## 2. Actual Implementation Description

| Mechanism | Owner Symbol | Verification Status | Confidence |
| :--- | :--- | :--- | :--- |
| **Duel Round Scoring** | `answerPoints()` (`duel-logic.ts:1-105`) + `DuelsGateway.record()` / `resolve()` | `IMPLEMENTED_AND_TEST_VERIFIED` (`duel-logic.spec.ts`) | `HIGH` |
| **Duel Elo & Tier Update** | `expectedScore()`, `eloUpdate()` (`ratingK: 32`), `tierFor()` (`duel-logic.ts`) | `IMPLEMENTED_AND_TEST_VERIFIED` (`duel-logic.spec.ts`) | `HIGH` |
| **Tournament Ranking & Ties** | `rankEntries()` (`attempts/scoring.ts:185-206`) | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| **Result Publication & Certificate Verification** | `ResultsService.generate/act/finalize/verify` (`results.service.ts:1-396`) | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| **Home / Global Leaderboards** | `DuelsService.leaderboard`, `ResultsService.globalLeaderboard`, `HomeController` (`cms.controller.ts`) | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |

---

## 3. Detailed Scoring, Elo & Ranking Rules

### 1v1 Duel Scoring & Elo (`duel-logic.ts`, `duels.service.ts:146-198`)

1. **Per-Question Scoring (`answerPoints()`):** Computes points per round incorporating correctness and response speed (`timeMs`) inside `DuelsGateway.record()`/`resolve()`. Winner after 5 questions is the player with the higher cumulative match score (equal totals yield `'DRAW'`).
2. **Elo Rating (`eloUpdate()`, `expectedScore()`, `tierFor()`):**
   - `DuelsService.finish()` (`duels.service.ts:146-198`) applies Elo updates using `ratingK: 32` for `RANKED` duels (excluding `FRIEND` and adjusting `PAID` per mode rules) and recalculates tier labels via `tierFor()`.
   - **XP & Streaks:** Grants XP (`xpWin: 15`, `xpDraw: 8`, `xpLoss: 3`) controlled by `xpFromBotDuels` (defaults to `true`) and increments `duelWins` / `duelLosses` / `duelDraws` / `duelStreak`.
   - **Fairness Defect (`CMP-004`):** Free `RANKED` matches against a **`BotPersona` mutate real human Elo, win counters, streak, XP, and `GET /v1/duels/leaderboard` standings** identically to human-vs-human matches, enabling players matched against bots after 10s waits to climb the public competitive duel leaderboard.

### Tournament Scoring & Exact 4-Level Tie-Breaker (`attempts/scoring.ts:185-206`)

When `ResultsService.generate()` (`results.service.ts`) produces a `ResultVersion` snapshot for a tournament:
1. **Disqualification Filter:** Any attempt flagged as `disqualified` is excluded from rank allocation and assigned `{ rank: null, percentile: null }`.
2. **4-Tier Deterministic Sort (`rankEntries()`, `scoring.ts:185-206`):**
   - **Primary:** `score` **DESC** (`rawScore` + admin manual `adjustment`)
   - **Tie-breaker 1:** `accuracy` **DESC**
   - **Tie-breaker 2:** `timeTakenSec` **ASC** (faster completion wins)
   - **Tie-breaker 3:** `submittedAt` **ASC** (earlier timestamp wins)
3. **Tie Handling:** Rows where all four keys match receive the **exact same rank** (`rank = prev.rank`); subsequent non-tied entries take their 1-based position index.
4. **Percentile Calculation (`scoring.ts:185-206`):**
   - If total ranked participants `n > 1`: `Math.round(((n - rank) / (n - 1)) * 10000) / 100` (2-decimal percentage).
   - If `n <= 1`: `100`.

### Leaderboards Across the App

1. **Duel Leaderboard (`GET /v1/duels/leaderboard`, `DuelsService.leaderboard`):** Ranks users by `duelRating` (contaminated by free bot duel wins — `CMP-004`).
2. **Tournament Leaderboard (`ResultsService.forStudent` / `forAdmin`):** Exposes frozen `ResultVersion` entries once published (`FINAL` / `REWARDS_APPROVED` / `CLOSED`), rendered on `tournament/[slug]/results.tsx` (`1–164`) and verified publicly via `GET /v1/results/verify/:code` / `GET /verify/:code` (`public.controller.ts:1-85`).
3. **Global & Home XP Leaderboards:** `ResultsService.globalLeaderboard` (`results.service.ts`) and `HomeController` (`GET /v1/home`, 8s `TtlCache` in `cms.controller.ts:1-304`) return XP-ranked student standings.

---

## 4. Edge Cases & Failure Handling

- **Admin Score Adjustments & Re-opening (`ResultsService.act`, `reopen`):** Before `finalize()`, admins can adjust scores (`adjustment`), disqualify, or reinstate attempts (`proctoring.service.ts:reinstateAttempt`, `reinstate.spec.ts`), then regenerate `ResultVersion` to recompute `rankEntries()`. After `finalize()`, `reopen()` (`results.service.ts:162-180`) forces `FINAL -> IN_REVIEW` directly in SQL (`CMP-011`) to allow recalculation.
- **Disqualified Row Exclusion:** Even if a disqualified user had the highest raw score, `rankEntries` guarantees `rank: null` so they cannot occupy prize tiers during `ResultsService.rewards()` (`rewards()`).
- **Forfeit Score Override (`CMP-009`):** Calling `duel:forfeit` (`duels.gateway.ts:712-723`) forcibly overwrites `l.scores[other(side)] = Math.max(..., l.scores[side] + 1)` before `finish()`, ensuring the forfeiting side always registers a strict mathematical loss.

---

## 5. Related Documents

- [Tournaments & Test Wars](./TOURNAMENTS-AND-TEST-WARS.md)
- [1v1 Duels System](./DUELS.md)
- [Bots & Fairness Analysis](./BOTS-AND-FAIRNESS.md)
- [Competition Settlement](./COMPETITION-SETTLEMENT.md)
