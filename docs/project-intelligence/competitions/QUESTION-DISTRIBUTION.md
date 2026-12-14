# Question Distribution & Paper Delivery

- **Title:** Question Selection, Shuffling & Distribution Across Duels and Tournaments
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present in `apps/api/prisma/schema.prisma`, `apps/api/src/duels/duels.service.ts`, `apps/api/src/attempts/attempts.service.ts`, and `packages/shared/src/{enums,schemas,schemas-m3,types-m3}.ts`)
- **Overall Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document analyzes how questions are selected, sequenced, localized, shielded from premature exposure, and delivered across both competitive engines: real-time 1v1 Duels (`DuelsService` / `DuelsGateway`) and asynchronous cohort Tournaments (`AttemptsService` / `CanonicalAnswers`).

### Source Files Inspected

- `apps/api/src/duels/duels.service.ts` (1–405/405)
- `apps/api/src/duels/duels.gateway.ts` (1–892/892; `start()`, `ask()`)
- `apps/api/src/attempts/attempts.service.ts` (1–807/807)
- `apps/api/src/proctoring/canonical-answers.ts` (1–12/12)
- `apps/api/src/proctoring/canonical-answers.spec.ts` (1–12/12)
- `apps/api/src/proctoring/answer-analysis.service.ts` (1–144/144)
- `apps/mobile/src/app/duels/play.tsx` (1–426/426)
- `apps/mobile/src/app/exam/[attemptId].tsx` (1–849/849)
- `packages/shared/src/format.ts` (1–28/28)

---

## 2. Actual Implementation Description

| Competition Type | Selection Method | Delivery Cadence | Anti-Leak / Randomization | Status |
| :--- | :--- | :--- | :--- | :--- |
| **1v1 Duels (`RANKED`, `FRIEND`, `PAID`)** | `DuelsService.pickQuestions` dynamically picks 5 questions | One question at a time via WS `ask()` (`duels.gateway.ts:597-637`) | Server pushes only current question `i`; however bot reads `qq.correct` before human answers (`CMP-002`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Tournaments ("Test Wars")** | Bound `Test` (`Tournament.testId` + `TestQuestion` paper) | Loaded into client exam player (`/exam/[attemptId]`) upon attempt start | Supports option shuffling; `canonicalLabels` maps shuffled choices back to SHA-256 `[textEn, textHi]` for collusion analysis | `IMPLEMENTED_SOURCE_VERIFIED` |

---

## 3. Detailed Functionality

### 1v1 Duel Distribution (`DuelsService.pickQuestions`, `DuelsGateway.ask`)

1. **Match Initialization:** Before round 1 starts (`duels.gateway.ts:start()`), `DuelsService.pickQuestions()` loads a 5-question pool matching the duel scope (`duels.service.ts`, `en.ts:221`).
2. **Round-by-Round Push (`ask()`, `duels.gateway.ts:597-637`):**
   - Clients do **not** receive all 5 questions upfront; `ask()` dispatches question `i` with its per-question timer (`seconds`) over `/duels`.
   - When the opponent is a bot, `ask()` passes `qq.correct` directly into `botAnswer(..., knowsAnswers: true)` (`duels.gateway.ts:607`) immediately at round launch so bot response latency and outcome adjustment (`targetOutcome`) can be computed asynchronously in server memory.
3. **Localization:** Both duels and tournament tests deliver bilingual English/Hindi question and option strings (`textEn`, `textHi`), resolved on client using user language preference (`pickLang` in `packages/shared/src/format.ts:21-23`).

### Tournament Paper Distribution & Shuffled-Answer Canonicalization

1. **Attempt Creation (`AttemptsService`, `attempts.service.ts:1-807`):**
   - After preflight gating (when `ProctorMode !== 'OFF'`), `AttemptsService` issues a timed `Attempt` tied to the tournament's paper within `[startsAt, endsAt]`.
   - Students receive the paper's questions inside `apps/mobile/src/app/exam/[attemptId].tsx`, saving responses incrementally prior to submission or auto-submission.
2. **Canonical Label Hashing for Collusion Detection (`canonical-answers.ts:1-12`, `canonical-answers.spec.ts:1-12`):**
   - Because tournament papers can shuffle option order per attempt/student, raw option letters (`A`, `B`, `C`, `D`) across two students cannot be compared directly for cheating.
   - `canonicalLabels()` normalizes each option by computing a SHA-256 hash over trimmed `[textEn, textHi]`, allowing `AnswerAnalysisService` (`answer-analysis.service.ts:1-144`) and `findCollusion()` (`answer-patterns.ts`) to compare semantic selections accurately across shuffled papers.

---

## 4. Edge Cases, Security & Known Limitations

- **Uncommitted Working-Tree Changes:** `apps/api/src/duels/duels.service.ts`, `apps/api/src/attempts/attempts.service.ts`, and `apps/api/prisma/schema.prisma` carry uncommitted local edits related to the repository's question-bank/practice overhaul; production snapshots prior to this commit differ where those edits apply.
- **No Anti-Collusion Timing Guard in Duels (`CMP-009`):** Two human duelists who somehow stream/screenshot questions face zero `canonicalLabels` or `AnswerAnalysisService` sweeps; collusion detection runs exclusively on submitted `Attempt` records (tournaments/practice), never on `Duel` records.
- **Tournament Grace Period (`tournaments.service.ts:108-159`):** `TournamentsService.autoAdvance()` waits until `endsAt + exam.integrity.gracePeriodSeconds` before calling `endLive()` to finalize open exam attempts, preventing network submission lag right at `endsAt` from unfairly dropping answers.

---

## 5. Related Documents

- [1v1 Duels System](./DUELS.md)
- [Tournaments & Test Wars](./TOURNAMENTS-AND-TEST-WARS.md)
- [Scoring & Ranking](./SCORING-AND-RANKING.md)
- [Proctoring & Anti-Cheat](./PROCTORING-AND-ANTI-CHEAT.md)
