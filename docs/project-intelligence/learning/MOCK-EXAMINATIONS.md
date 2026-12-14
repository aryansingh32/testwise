# Mock Examinations & Tournament Tests Architecture

- **Title:** Paper Freezing, Deterministic Shuffling, Remapping, Scoring Policies & Official Result Publishing
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Verification Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (`src/attempts/scoring.spec.ts`, `policy-snapshot.spec.ts`, `answer-consistency.spec.ts`, `src/results/reward-consistency.spec.ts` passing in Jest; Admin `TestsService` & Mobile UI `IMPLEMENTED_SOURCE_VERIFIED`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document covers exam authoring (`TestsService`), immutable per-attempt paper assembly (`freezePaper`), deterministic option/question shuffling & metadata remapping (`scoring.ts`), grading (`scoreQuestion` / `scorePaper`), answer-key release policies, tournament ranking (`ResultsService`), and public result verification.

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/api/src/tests/tests.service.ts` | 239 | 1–239 |
| `apps/api/src/attempts/attempts.service.ts` | 807 | 63–220, 583–729 |
| `apps/api/src/attempts/scoring.ts` | 206 | 1–206 |
| `apps/api/src/results/results.service.ts` | 396 | 1–396 |
| `apps/api/src/admin/admin-ops.controller.ts` | 500 | 40–115, 340–415 |
| `apps/api/src/public.controller.ts` | 85 | 56–84 |
| `apps/api/prisma/schema.prisma` | 3217 | 1193–1270, 1709–1765 |

---

## 2. Actual Implementation Description

1. **Test Assembly & Immutability (`TestsService`, `tests.service.ts:60-238`):**
   - `Test` supports 5 `TestKind` values (`MOCK`, `SECTIONAL`, `PRACTICE`, `PREVIOUS_YEAR`, `TOURNAMENT`), ordered `TestSection`s, and per-item mark overrides (`TestQuestion.marks`, `TestQuestion.negativeMarks`).
   - Publishing (`setStatus('PUBLISHED')`) requires >= 1 question and verifies **every** question has `Question.status === 'APPROVED'` (`lines 110-122`).
   - Once any student attempt exists (`_count.attempts > 0`), `assertEditable()` throws `409 ConflictException` ("Duplicate it to make changes") so live/graded tests cannot mutate (`lines 60-65`).
   - Admin auto-builder `assemble()` (`lines 155-238`) filters `APPROVED` questions (supporting canonical multi-exam `QuestionClassification`, `examYear`, `hasSolution`, `bilingualOnly`, `publishEligible`) from a bounded `2000`-row pool via `seededShuffle`.

2. **Per-Attempt Paper Snapshot & Remapping (`freezePaper`, `attempts.service.ts:68-176`, `scoring.ts:70-88`):**
   - `loadTestTree()` caches the 5-level `Test -> sections -> questions -> options/passage` tree for `10s` (`TtlCache(10_000, 100)`) to handle thundering-herd tournament launches.
   - `freezePaper(testId, seed)` snapshots sections, marks, answer keys, `multiSelectScoring` policy (`policy-snapshot.spec.ts`), passages, and rich `contentBlocks`/`solutionDetails` into `Attempt.paper` JSON:
     - When `shuffleQuestions: true`, runs FNV-1a + xorshift `seededShuffle(s.questions, "${seed}:${s.id}")` within each section (`scoring.ts:158-173`).
     - When `shuffleOptions: true`, shuffles options with `${seed}:${q.id}`, assigns sequential display letters `A..J`, updates `correctLabels`, and **remaps both `answerSpec` (`remapAnswerSpec`) and `solutionDetails.whyOthersIncorrect` (`remapSolutionDetails`)** so explanations and grading match the shuffled labels (`attempts.service.ts:117-132`).

3. **Scoring Rules (`scoring.ts:90-155`):**
   - **`answerSpec` present:** Delegates to `evaluateAnswerSpec()` (`content-blocks.ts:221-276`); supports `SINGLE`, `MULTI` (`ALL_OR_NOTHING` vs `PARTIAL` proportional credit `(chosen/correct) * marks`), and `NUMERIC_*` (`EXACT | TOLERANCE | RANGE | MULTI | DISJOINT`). Wrong picks trigger `-negativeMarks` (`scoreQuestion` lines `91-103`).
   - **Legacy fallback (`!answerSpec`):** Exact tolerance check (`|given - correct| <= (numericTolerance ?? 0) + 1e-9`) for `NUMERIC`, exact single label for `MCQ_SINGLE`, and partial credit `(marks * chosen.length) / correct.size` if `multi === 'PARTIAL'` with zero wrong choices (`lines 105-123`).
   - Scores are rounded to 2 decimal places (`round2`). Unattempted questions receive `isCorrect: null, marksAwarded: 0`.
   - *Consistency verified (`src/attempts/answer-consistency.spec.ts`, `scoring.spec.ts`):* `result()` always calls `scorePaper()` with the attempt's snapshotted `paper.scoringPolicy` (ignoring subsequent global config flips!).

4. **Answer Key Release Policies (`attempts.service.ts:592-603`):**
   - `ON_SUBMIT`: Immediate (default for series tests; tournaments only if configured).
   - `AFTER_WINDOW`: Hidden until `tournament.endsAt <= now`.
   - `AFTER_FINAL`: Hidden until `tournament.status` is `FINAL | REWARDS_APPROVED | CLOSED`.
   - `NEVER`: Solutions permanently withheld.

5. **Tournament Ranking, Results Versioning & Rewards (`results.service.ts:50-304`, `scoring.ts:175-206`):**
   - `rankEntries()` sorts non-disqualified participants by: `score ↓`, `accuracy ↓`, `timeTakenSec ↑`, `submittedAt ↑`, sharing ranks on exact 4-field ties and computing `percentile = round2(((n - rank) / (n - 1)) * 100)`. Disqualified entries get `rank: null, percentile: null`.
   - `ResultsService.generate()` carries forward proctor `DISQUALIFY`/`REINSTATE` actions (`lines 59-66`), creates versioned `ResultVersion` (`PROVISIONAL`, superseding prior provisional versions, generating unique `verifyCode`), and maps `Tournament.prizeTiers` into `ResultEntry` rows.
   - `finalize()` transitions `PROVISIONAL` -> `FINAL`, sets `publishedAt`, awards `gamification.xp.top10TournamentBonus` to ranks `<= 10`, and notifies `RESULTS_FINAL`. `reopen()` is blocked (`409`) if any entry has `rewardStatus` `'APPROVED'` or `'PAID'`.
   - `rewards()` supports atomic state claims (`ELIGIBLE -> APPROVED -> PAID` bank/manual OR `PAY_COINS` wallet grant via `WalletService.earn('EARN_PRIZE')`, or `WITHHOLD`).
   - Public verification: `GET /v1/results/verify/:code` and HTML `GET /verify/:code` (`public.controller.ts:56-84`, `results.service.ts:372-383`).

---

## 3. Control Flow: Freezing, Scoring & Result Publication

```mermaid
flowchart LR
    Test["Test (PUBLISHED)"] -->|"startPractice / startTournament"| Freeze["freezePaper(): seededShuffle + remapAnswerSpec + snapshot scoringPolicy"]
    Freeze --> Attempt["Attempt.paper JSON"]
    Attempt -->|"submit() / autoSubmitDue()"| Score["scorePaper(paper, answers, paper.scoringPolicy)"]
    Score --> SeriesRes["Mock Test Result -> keyRelease(answerKeyPolicy)"]
    Score --> Tourn["Tournament IN_REVIEW -> ResultsService.generate()"]
    Tourn --> Prov["ResultVersion (PROVISIONAL) + Appeal Window"]
    Prov -->|"re-generate w/ DISQUALIFY / REINSTATE / ADJUST"| Prov
    Prov -->|"finalize()"| Final["ResultVersion (FINAL) + top10 XP + /verify/:code"]
```

---

## 4. Known Limitations

1. **Practice Center Session Grading Not Shared With `AttemptsService` (`LRN-005`):** Mock tests store papers inside `Attempt.paper` JSON and grade via `scoring.ts`, whereas v5 `PracticeService` queries live `Question` rows and grades via `intelligence.service.ts`. Both call shared `evaluateAnswerSpec`, keeping grading semantics aligned when `answerSpec` is present, though `Test` papers snapshot an immutable copy at test start so subsequent `Question` edits never affect active/completed attempts.
2. **Rich Review Blocks Ignored on Mobile (`ReviewItem.tsx`):** `toQuestionReview()` (`attempts.service.ts:629-651`) exposes `contentBlocks`, `solutionBlocks`, `solutionDetails`, `misconceptionTags`, and `passage`, none of which are rendered yet by `apps/mobile/src/components/ReviewItem.tsx`.

---

## 5. Related Documents

- [ATTEMPT-LIFECYCLE.md](./ATTEMPT-LIFECYCLE.md)
- [EXAM-JOURNEYS.md](../user-flows/EXAM-JOURNEYS.md)
- [TEST-SERIES.md](./TEST-SERIES.md)
- [MODULES-PRACTICE-ATTEMPTS-TESTS-RESULTS.md](../backend/modules/MODULES-PRACTICE-ATTEMPTS-TESTS-RESULTS.md)
