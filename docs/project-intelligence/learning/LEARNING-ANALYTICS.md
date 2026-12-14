# Learning Analytics & Exam Readiness Engine

- **Title:** Student Performance Analytics (`/v1/me/analytics`) vs Examiner Intelligence Readiness Engine (`/v1/practice/exams/:examId/intelligence`)
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Verification Status:** `PARTIALLY_IMPLEMENTED` (Mock Attempt Analytics `IMPLEMENTED_SOURCE_VERIFIED`; Examiner Readiness Intelligence `BACKEND_ONLY` & `IMPLEMENTED_AND_TEST_VERIFIED` via `practice.spec.ts`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document analyzes how Testwise computes and presents learning analytics across its active student dashboard (`/analysis` -> `AttemptsService.analytics`) and its unwired v5 Examiner Intelligence engine (`IntelligenceService.examIntelligence` + `PracticeService.forYou` / `browse`).

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/mobile/src/app/analysis.tsx` | 112 | 1–112 |
| `apps/api/src/attempts/attempts.service.ts` | 807 | 750–780 |
| `apps/api/src/practice/intelligence.service.ts` | 1192 | 533–924 |
| `apps/api/src/practice/practice.service.ts` | 2203 | 170–695 |
| `apps/api/src/cms/cms.controller.ts` | 304 | 196–221 |

---

## 2. Active Analytics Pipeline (`/v1/me/analytics` -> `analysis.tsx`)

Implemented in `AttemptsService.analytics()` (`attempts.service.ts:751-780`) and rendered by `apps/mobile/src/app/analysis.tsx`:
- **Source Data:** Queries ONLY finished `Attempt` rows (`SUBMITTED`, `AUTO_SUBMITTED`) and their `AttemptAnswer` rows (`isCorrect != null`), joining `Question.subject`.
- **Computed Metrics:**
  - `testsTaken`: count of finished mock/tournament attempts
  - `questionsAnswered`: count of graded (`isCorrect != null`) answers across those attempts
  - `averageAccuracy`: `round1((totalCorrect / totalAttempted) * 100)` (or `0`)
  - `subjects[]`: per-subject `{ id, nameEn, nameHi, correct, attempted, accuracy }`, sorted ascending by `accuracy` (weakest subject first, `line 773`)
  - `trend[]`: last 10 finished attempts sorted chronologically by `submittedAt`, returning `{ attemptId, percent, submittedAt }` (`lines 774-778`).
- **Home Daily Goal (`HomeController.home`, `cms.controller.ts:196-205`):**
  - `answeredToday`: counts `AttemptAnswer` rows from today's submitted/auto-submitted `Attempt`s where `selectedLabels` is non-empty OR `numericValue` is non-null.
  - `testsCompleted`: total submitted/auto-submitted `Attempt`s.

---

## 3. v5 Examiner Intelligence & Exam Readiness Engine (`BACKEND_ONLY`)

Implemented in `IntelligenceService.examIntelligence(examId, userId)` (`GET /v1/practice/exams/:examId/intelligence`, `intelligence.service.ts:538-924`):

1. **Blueprint & PYQ Aggregation:**
   - Queries published question distribution (`Question.groupBy`, falling back to `QuestionClassification` where `status === 'VERIFIED'`), active `ExamSyllabusNode.weightagePercent`, and PYQ frequencies (`QuestionSource.examSlug === exam.slug`).
   - Chapter & topic weights prefer `ExamSyllabusNode.weightagePercent` and fall back to empirical question share `(count / totalBankDenominator) * 100` (`lines 745-746, 805-806`).
2. **Priority Gap Scoring (`lines 779, 825, 901-903`):**
   - `priorityGapScore = round1(weightagePercent * ((100 - masteryScore) / 100))`
   - Outputs `frequentlyTestedChapters` (top 20), `topicWeightage` (top 40), and `highYieldFocus` (top 5 highest `priorityGapScore`).
3. **Readiness Score & Band (`lines 831-923`):**
   - `syllabusCoveragePercent = (coveredTopicsCount / max(1, totalTopicsCount)) * 100`
   - `avgMasteryScore`: weightage-weighted average of `topicWeightage` `masteryScore` (weight `max(0.5, weightagePercent || 1)`)
   - `speedScore = clamp(round1(115 - speedRatio * 35), 25, 100)` where `speedRatio = avgUserTimeSec / max(1, avgExpectedTimeSec)` (default `50` when no timed answers exist)
   - `mockCalibAvg`: average percentage across last 5 completed `EXAM` `PracticeSession`s AND last 5 submitted mock `Attempt`s matching `test.examId` (`lines 868-879`).
   - **Composite Formula (`lines 881-888`):**
     `readiness.score = clamp(round1(syllabusCoveragePercent * 0.25 + avgMasteryScore * 0.40 + effectiveAccuracy * 0.20 + speedScore * 0.15), 0, 100)`
     where `effectiveAccuracy = mockCalibAvg != null ? (accuracyPercent * 0.5 + mockCalibAvg * 0.5) : accuracyPercent`.
   - **Readiness Bands:** `EXAM_READY (>=80)`, `COMPETITIVE (55..79.9)`, `BUILDING (25..54.9)`, `NOT_READY (<25)`.
   - **Confidence Label:** `sampleCount = totalAttempted + recentPracticeAnswers.length + examCalibrationScores.length * 10`; `HIGH (>=80)`, `MEDIUM (20..79)`, `LOW (<20)`.

---

## 4. Known Limitations & Discrepancies (`LRN-005`, `LRN-007`)

1. **`LRN-005` Siloed Analytics:** `GET /v1/me/analytics` (`AttemptsService`) ignores `PracticeSession` / `PracticeAnswer` / `UserTopicMastery`, and `HomeController.home()` counts `answeredToday` ONLY from `AttemptAnswer` (whereas `PracticeService.forYou()` sums `practiceAnswer + attemptAnswer`, `practice.service.ts:582`).
2. **`LRN-007` Mastery Double-Count in `examIntelligence()`:** `userMasteries` fetches both `examId` and `examId: null` rows (`intelligence.service.ts:594-596`), and lines `845-848` sum `totalAttempted` / `totalCorrect` across **all** fetched rows without deduplicating `(topicId, examId vs null)` as `masteryByTopic` did. Also `chapterCountsById` (`line 728`) ignores chapter-less topics while `topicCountsById` requires `topicId != null`.
3. **N+1 Topic Hydration vs Unread `paper` in `AttemptsService.analytics()`:** `analytics()` selects `attempt.paper` on line `752` without reading it (wasting bandwidth/memory) and only counts `AttemptAnswer` rows joined to `Question.subject`, ignoring any `AttemptAnswer` whose question has no `subject` or is ungraded (`isCorrect == null`).

---

## 5. Related Documents

- [LEARNING-JOURNEYS.md](../user-flows/LEARNING-JOURNEYS.md)
- [MASTERY-AND-PROGRESS.md](./MASTERY-AND-PROGRESS.md)
- [PRACTICE-ENGINE.md](./PRACTICE-ENGINE.md)
