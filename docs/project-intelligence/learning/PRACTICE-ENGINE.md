# Practice Engine & 7 Intelligence Subsystems

- **Title:** Deep-Dive: 9-Mode Practice Session Engine, Question Explorer, Library & 7 Intelligence Engines
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present — core v5 addition)
- **Overall Verification Status:** `BACKEND_ONLY` (Backend `IMPLEMENTED_AND_TEST_VERIFIED` via `src/practice/practice.spec.ts` passing in Jest; Mobile frontend `NOT_IMPLEMENTED`, `LRN-001`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document dissects `apps/api/src/practice/` line-by-line: `PracticeController` (14 HTTP endpoints), `PracticeService` (2,203 lines), `IntelligenceService` (1,192 lines), shared grading (`evaluateAnswerSpec`), and Prisma persistence models (`PracticeSession`, `PracticeAnswer`, `UserTopicMastery`, `UserQuestionBookmark`, `QuestionRelation`, `QuestionErrorReport`).

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/api/src/practice/practice.module.ts` | 12 | 1–12 |
| `apps/api/src/practice/practice.controller.ts` | 204 | 1–204 |
| `apps/api/src/practice/practice.service.ts` | 2203 | 1–2203 |
| `apps/api/src/practice/intelligence.service.ts` | 1192 | 1–1192 |
| `packages/shared/src/schemas.ts` | 571 | 527–571 |
| `packages/shared/src/content-blocks.ts` | 782 | 215–276 |
| `apps/api/prisma/schema.prisma` | 3217 | 421–467, 729–765, 843–954 |

*(Jest test verification observed in `task-172`: `PASS src/practice/practice.spec.ts` as part of 13/13 suites, 92/92 tests.)*

---

## 2. Actual Implementation Description

`PracticeModule` (`practice.module.ts:1-12`) provides an 80,000+-question-scale Question Center protected by `UserAuthGuard`, supporting:
1. Hierarchical Exam -> Subject -> Chapter -> Topic browsing with `UserTopicMastery` overlays (`GET /v1/practice/browse`)
2. Personalized daily practice hub (`GET /v1/practice/for-you`)
3. Full-text GIN + faceted Question Explorer (`GET /v1/practice/questions`)
4. 6-tab Personal Question Library (`GET /v1/practice/library`)
5. Question bookmarking & notes (`POST/DELETE /v1/practice/bookmarks/:questionId`)
6. Crowd-sourced question error reporting (`POST /v1/practice/questions/:questionId/report`, throttled `10/60s`)
7. Smart Related Questions (`GET /v1/practice/questions/:id/related`) & Examiner Readiness (`GET /v1/practice/exams/:examId/intelligence`)
8. 9-mode stateful Practice Sessions (`POST /v1/practice/sessions`, `GET /:id`, `POST /:id/hint`, `POST /:id/answer`, `POST /:id/complete`)

Mandatory visibility invariant (`intelligence.service.ts:23-26`): every query applies `PUBLISHED_QUESTION_WHERE = { status: 'APPROVED', publishEligible: true }`. Multi-exam questions match via direct `examId` OR `QuestionClassification` with `status: 'VERIFIED'` (`examScopeWhere`, lines `28-36`).

---

## 3. All 9 Practice Modes (`PracticeMode`)

Defined in `schema.prisma:421-431` and `practiceSessionCreateSchema` (`schemas.ts:529-560`):

1. **`LEARN`:** Untimed (unless custom `timeLimitSec`), bounded random candidate selection preferring unsolved questions, hints enabled (levels `1..3`), immediate rich feedback & mastery updates on `submitAnswer`, next-question recommendation enabled.
2. **`PRACTICE`:** Uses the same bounded candidate fetch, feedback, hints, and next-question recommendation flow as `LEARN` (`practice.service.ts:1394-1416, 1904`).
3. **`EXAM`:** Strict simulation (`practice.service.ts:1115-1116, 1125-1126, 1527, 1859-1880, 2057-2101`):
   - Default `timeLimitSec = max(60, sum(q.expectedTimeSec ?? 60))`
   - Hints return `403 ForbiddenException` (`line 1527`)
   - `getSession()` and `submitAnswer()` redact `correctLabels`, `correctNumeric`, `answerSpec`, `solutionEn/Hi`, `isCorrect`, `mistakeCategory`, and `mastery` until `status === 'COMPLETED'`
   - Allows overwriting previous answers inside the session (`!alreadyGraded || isExamMode`)
   - Mastery & empirical question updates commit transactionally inside `completeSession()` (`lines 2057-2101`).
4. **`SPEED`:** Tighter countdown `timeLimitSec = max(60, round(sum(q.expectedTimeSec ?? 45) * 0.85))` (`lines 1117-1120`), immediate feedback with `pace` calculation (`FAST | ON_PACE | SLOW`).
5. **`PYQ`:** Forces `sources.some` (`examYear` filter or `examYear != null`, `lines 1222-1228`).
6. **`ADAPTIVE`:** Computes `avgMastery` across matching `UserTopicMastery` rows (default `30` if none, `lines 1315-1333`), then picks questions by difficulty quotas (`lines 1335-1391`):
   - `avgMastery >= 75`: `65% HARD`, `35% MEDIUM`
   - `40 <= avgMastery < 75`: `55% MEDIUM`, `25% HARD`, `20% EASY`
   - `avgMastery < 40`: `65% EASY`, `35% MEDIUM`
   - Backfills remaining quota via `fetchBoundedCandidates()` if a tier lacks enough questions.
7. **`MISTAKE`:** Unions wrong `PracticeAnswer` IDs + wrong submitted `AttemptAnswer` IDs (`take: count * 3` each), intersects with filters, and shuffles with Fisher-Yates (`lines 1231-1257`).
8. **`REVISION`:** Pulls up to 10 due SM-2 mastery scopes (`nextReviewDueAt <= now`) and `UserQuestionBookmark` IDs, falling back to lowest-`masteryScore` practiced topics if nothing is due (`lines 1260-1312`).
9. **`CUSTOM`:** Applies user-supplied filters (`examId..passageId`, `difficulty`, `examYear`, `includeSolved`, `onlyBookmarked`, `bilingualOnly`, `hasShortcut`, `timeLimitSec` `30..14400`).

---

## 4. The 7 Intelligence Engines (`IntelligenceService` + `PracticeService`)

### Engine 1: AnswerSpec, Multi-Select Policy & Numeric Tolerance Grading
- `gradeQuestionAnswer()` (`intelligence.service.ts:110-186`) delegates to shared `evaluateAnswerSpec()` (`content-blocks.ts:221-276`).
- Supports `SINGLE`, `MULTI` (`ALL_OR_NOTHING` vs `PARTIAL` from `results.policy.multiSelectScoring`), and 5 numeric kinds (`NUMERIC_EXACT`, `NUMERIC_TOLERANCE`, `NUMERIC_RANGE`, `NUMERIC_MULTI`, `NUMERIC_DISJOINT`) using `NUMERIC_EPS` floating-point protection. Falls back to legacy `correctLabels`/`correctNumeric`/`numericTolerance` if `answerSpec` is null (`lines 147-185`).

### Engine 2: Personal Knowledge Map & SM-2 Spaced Repetition
- `buildMasteryScopeKey()` (`intelligence.service.ts:64-78`) builds deterministic non-null unique keys `${examId||'none'}:${subjectId}:${chapterId||'none'}:${topicId||'none'}:${subtopicId||'none'}` (preventing PostgreSQL NULL uniqueness bugs).
- `computeMasteryUpdate()` (`intelligence.service.ts:261-350`) implements SM-2 spaced repetition + composite mastery scoring (`NOT_STARTED | LEARNING | NEEDS_REVISION | PROFICIENT | MASTERED`, details in [MASTERY-AND-PROGRESS.md](./MASTERY-AND-PROGRESS.md)).

### Engine 3: Mistake Intelligence
- `classifyMistake()` (`intelligence.service.ts:191-233`) accepts explicit student category or classifies automatically: `TIME_PRESSURE` (`timeSpentSec > max(10, expected) * 1.5`) -> `MISREADING` (`0 < timeSpentSec < 10`) -> `CALCULATION` (numeric sign flip, `[0.01, 0.1, 10, 100, 1000]` scale factor within `5%`, or within `max(2, |target| * 0.25)`) -> `CONCEPTUAL` fallback.
- `submitAnswer()` also extracts distractor-specific feedback `whySelectedIncorrect` from `solutionDetails.whyOthersIncorrect[selectedLabels[0]]` (`practice.service.ts:1892-1896`).

### Engine 4: Examiner Intelligence & Exam Readiness
- `IntelligenceService.examIntelligence()` (`intelligence.service.ts:538-924`) combines `Question` counts, `VERIFIED` `QuestionClassification` counts, `ExamSyllabusNode.weightagePercent`, `QuestionSource` PYQ year frequency, `UserTopicMastery`, practice pacing, completed `EXAM` practice sessions, and submitted `Attempt` mocks into:
  - Weighted Readiness `score` (`0..100`) & band (`NOT_READY < 25 <= BUILDING < 55 <= COMPETITIVE < 80 <= EXAM_READY`)
  - Confidence score `min(0.95, sampleCount / 100)` (`LOW | MEDIUM | HIGH`)
  - Ranked `frequentlyTestedChapters`, `topicWeightage`, and top 5 `highYieldFocus` sorted by `priorityGapScore = round1(weightagePercent * ((100 - masteryScore) / 100))`.

### Engine 5: Smart Question Discovery & Next-Question Recommender
- `relatedQuestions()` (`intelligence.service.ts:931-1127`) layers 3 sources up to `limit` (`1..20`, default `8`): explicit outgoing/incoming `QuestionRelation` edges (inverting `PREREQUISITE` <-> `PROGRESSIVE` at `0.9x` score), cross-exam `canonicalQuestionId`/`canonicalHash` equivalents (`SAME_CONCEPT_DIFFERENT_PATTERN`, `0.92`), and same-subtopic/topic/chapter difficulty-ranked fallbacks (`0.8` / `0.65`).
- `recommendNextQuestion()` (`intelligence.service.ts:1132-1191`) runs after answers in `LEARN | PRACTICE | ADAPTIVE | MISTAKE | REVISION`, preferring `PROGRESSIVE -> SIMILAR -> SAME_CONCEPT` on correct answers and `PREREQUISITE -> SIMILAR -> SAME_CONCEPT` on wrong answers.

### Engine 6: Empirical Difficulty Calibration
- `computeEmpiricalQuestionStats()` (`intelligence.service.ts:355-398`) maintains running `attemptCount`, `avgTimeSec`, and `empiricalAccuracy`. Once `attemptCount >= 20`, sets `empiricalDifficulty` (`>=75% EASY`, `>=45% MEDIUM`, else `HARD`), `difficultySampleSize`, and `difficultyConfidence = round2(min(0.99, attemptCount / 100))`.

### Engine 7: Scale-Safe Bounded Candidate Selection
- `fetchBoundedCandidates()` (`practice.service.ts:1422-1440`) avoids loading huge tables via `count({ where })`, computing `take = min(200, max(count * 3, count))`, picking random `skip` in `0..min(total - take, 4000)`, fetching at most `200` rows, and Fisher-Yates shuffling.

---

## 5. Control Flow: Session Completion & XP Cap

```mermaid
flowchart TD
    Complete["POST /v1/practice/sessions/:id/complete"] --> CheckDone{"status == COMPLETED?"}
    CheckDone -->|"Yes"| Idemp["Return existing session + summed XP (idempotent)"]
    CheckDone -->|"No"| Score["Re-tally score/maxScore across session.questionIds"]
    Score --> ExamCheck{"mode == EXAM?"}
    ExamCheck -->|"Yes"| CommitMastery["Commit deferred UserTopicMastery & Question stats per valid answer"]
    ExamCheck -->|"No"| UpdateSess["Update PracticeSession COMPLETED"]
    CommitMastery --> UpdateSess
    UpdateSess --> GradedCheck{"gradedCount > 0?"}
    GradedCheck -->|"No"| Out["Return xpEarned=0"]
    GradedCheck -->|"Yes"| CapCheck["Query today's XP (practice_session + practice_correct) vs DAILY_PRACTICE_XP_CAP = 300"]
    CapCheck --> AwardComp["Award completionXp (min(10,cfg) if >=3 graded else min(5,cfg))"]
    AwardComp --> AwardCorr["Award correctXp = min(remainingCap, 100, correctCount * perCorrectAnswer)"]
    AwardCorr --> Streak["Update User.lastActiveOn (IST) & streakDays"]
    Streak --> Out
```

---

## 6. Known Limitations & Bugs

1. **`LRN-001` (`BACKEND_ONLY`):** Zero UI screens in `apps/mobile` call any `/v1/practice/*` endpoint.
2. **`LRN-007` FTS `LIMIT 500` Leak Before `examId` (`practice.service.ts:777-790`):** Raw SQL FTS filters by `subjectId/chapterId/topicId` only (`LIMIT 500`), omitting `examId` and `subtopicId`. High-frequency search terms across exams can drop valid hits before Prisma intersects `examScopeWhere`.
3. **`LRN-007` Premature Column Write & Missing Server Timer Check in `EXAM` Practice:** `submitAnswer()` (`line 1732`) persists `isCorrect` & `mistakeCategory` immediately (only redacting the response), and neither `submitAnswer()` nor `completeSession()` enforces `startedAt + timeLimitSec` rejection.
4. **`LRN-007` Readiness Double-Count (`intelligence.service.ts:594-596, 845-848`):** `examIntelligence()` fetches both `examId` and `examId: null` mastery rows and sums `totalAttempted` / `totalCorrect` across every row rather than the deduplicated `masteryByTopic` map.
5. **Hint Fallback Doesn't Re-Run Grading/Complete:** `getHint()` creates a `PracticeAnswer` with `isCorrect: null, skipped: false, hintsUsed` (`lines 1576-1590`); all answer-count filters carefully exclude rows where `selectedLabels` & `numericValue` are empty and `isCorrect === null`.

---

## 7. Related Documents

- [PRACTICE-JOURNEYS.md](../user-flows/PRACTICE-JOURNEYS.md)
- [MASTERY-AND-PROGRESS.md](./MASTERY-AND-PROGRESS.md)
- [REVISION-AND-MISTAKES.md](./REVISION-AND-MISTAKES.md)
- [MODULES-PRACTICE-ATTEMPTS-TESTS-RESULTS.md](../backend/modules/MODULES-PRACTICE-ATTEMPTS-TESTS-RESULTS.md)
