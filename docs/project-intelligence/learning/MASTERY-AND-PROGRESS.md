# Mastery Modeling & Spaced Repetition Progress

- **Title:** Personal Knowledge Map (`UserTopicMastery`), SM-2 Spaced Repetition Scheduling & Empirical Difficulty Calibration
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Verification Status:** `BACKEND_ONLY` (Backend `computeMasteryUpdate`, `computeEmpiricalQuestionStats`, `PracticeService.browse`, and `PracticeService.submitAnswer`/`completeSession` mastery updates `IMPLEMENTED_AND_TEST_VERIFIED` via `practice.spec.ts` passing in Jest; Mobile has zero UI consuming `UserTopicMastery` — `LRN-001`, and Mock `AttemptsService` does not feed mastery — `LRN-005`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document documents exact mathematical formulas, level classification thresholds, Postgres unique scope indexing, SM-2 spaced repetition state transitions, and empirical question difficulty calibration across `apps/api/src/practice/` and `schema.prisma`.

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/api/src/practice/intelligence.service.ts` | 1192 | 64–78, 235–398, 488–524 |
| `apps/api/src/practice/practice.service.ts` | 2203 | 81–88, 297–495, 1812–1855, 2057–2101 |
| `apps/api/src/attempts/attempts.service.ts` | 807 | 517–570 |
| `apps/api/prisma/schema.prisma` | 3217 | 439–445, 843–877 |

---

## 2. Personal Knowledge Map Schema (`UserTopicMastery`)

Defined in `schema.prisma:843-877`:
- **Composite Unique Guard (`buildMasteryScopeKey`, `intelligence.service.ts:64-78`):** Because PostgreSQL treats `NULL` values as distinct in `UNIQUE` indexes, `scopeKey` flattens the 5-level taxonomy scope into a non-null string:
  `${examId || 'none'}:${subjectId}:${chapterId || 'none'}:${topicId || 'none'}:${subtopicId || 'none'}`
  enforced via `@@unique([userId, scopeKey])`.
- **Tracked State Fields:** `masteryLevel` (`NOT_STARTED | LEARNING | NEEDS_REVISION | PROFICIENT | MASTERED`), `masteryScore` (`0..100` Float), `attemptedCount`, `correctCount`, `accuracy`, `avgTimeSec`, `streak`, `easeFactor` (default `2.5`), `intervalDays` (default `1`), `lastPracticedAt`, `nextReviewDueAt`.
- **Indexes:** `[userId, subjectId, masteryScore]`, `[userId, nextReviewDueAt]`, `[userId, masteryLevel]`.

---

## 3. Exact Mastery & SM-2 Calculation (`computeMasteryUpdate`)

Implemented in `intelligence.service.ts:261-350`:

### 3.1 Rolling Counters & Averages
- `attemptedCount = prevAttempted + 1`
- `correctCount = prevCorrect + (isCorrect ? 1 : 0)`
- `accuracy = round1((correctCount / attemptedCount) * 100)`
- `avgTimeSec` updates only when `timeSpentSec > 0`: weighted mean `(prevAvg * prevAttempted + timeSpentSec) / attemptedCount` (rounded to 1 decimal place).

### 3.2 SM-2 Quality & Interval Scheduling
1. **If `isCorrect === true` (`lines 295-310`):**
   - `expected = expectedTimeSec ?? 60`
   - Quality `q`:
     - `5` if `hintsUsed === 0 && (timeSpentSec === 0 || timeSpentSec <= expected)`
     - `4` if `hintsUsed <= 1`
     - `3` otherwise
   - `streak = prevStreak + 1`
   - `easeFactor = round2(max(1.3, prevEase + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))))`
   - Interval:
     - `streak === 1` -> `1 day`
     - `streak === 2` -> `6 days`
     - `streak >= 3` -> `min(180, max(1, round(prevInterval * easeFactor)))` days
2. **If `isCorrect === false` (`lines 311-316`):**
   - Quality `q`: `1` if `hintsUsed > 0`, else `2`
   - `streak = 0`
   - `easeFactor = round2(max(1.3, prevEase - (q === 1 ? 0.25 : 0.2)))`
   - `intervalDays = 1` day
3. `nextReviewDueAt = now + intervalDays * 86_400_000`.

### 3.3 Mastery Score (`0..100`) & Level Classification (`lines 318-334`)
- `volumeFactor = min(1, attemptedCount / 5)`
- `baseScore = accuracy * (0.55 + 0.45 * volumeFactor) + min(10, streak * 2) - (isCorrect ? 0 : 8)`
- `masteryScore = round1(clamp(baseScore, 0, 100))`
- **Classification Precedence:**
  1. `attemptedCount === 0` -> `'NOT_STARTED'`
  2. `!isCorrect && (accuracy < 55 || (attemptedCount >= 3 && accuracy < 65))` -> `'NEEDS_REVISION'`
  3. `attemptedCount >= 5 && accuracy >= 85 && streak >= 3 && masteryScore >= 85` -> `'MASTERED'`
  4. `attemptedCount >= 3 && accuracy >= 70 && masteryScore >= 68` -> `'PROFICIENT'`
  5. `attemptedCount >= 2 && accuracy < 50` -> `'NEEDS_REVISION'`
  6. Otherwise -> `'LEARNING'`

---

## 4. Hierarchy Aggregation vs Commit Timing

- **Immediate vs Deferred Commit:** Non-`EXAM` practice modes commit `UserTopicMastery` and `Question` empirical stats inside `PracticeService.submitAnswer()` (`lines 1817-1854`). `EXAM` mode defers all mastery & question stat updates until `completeSession()` (`lines 2057-2101`), so editing answers mid-test never corrupts SM-2 intervals.
- **Browse Hierarchy Rollups (`practice.service.ts:297-495`):** `browse()` aggregates `UserTopicMastery` up into Subject, Chapter, and Topic summaries, applying `masteryLevelFromStats()` (`lines 81-87`: note that unlike `computeMasteryUpdate()`, this aggregator omits the `streak >= 3` check on `MASTERED` and uses `accuracy < 55 || masteryScore < 45` for `NEEDS_REVISION`).
- **Empirical Question Difficulty Calibration (`computeEmpiricalQuestionStats`, `intelligence.service.ts:355-398`):**
  - Increments `Question.attemptCount`, updates `empiricalAccuracy` and `avgTimeSec`.
  - Once `attemptCount >= 20`, sets `empiricalDifficulty = accuracy >= 75 ? 'EASY' : accuracy >= 45 ? 'MEDIUM' : 'HARD'`, `difficultySampleSize = attemptCount`, and `difficultyConfidence = round2(min(0.99, attemptCount / 100))`.

---

## 5. Control Flow Diagram

```mermaid
flowchart TD
    Ans["Graded Practice Answer (non-skipped)"] --> ModeCheck{"Session Mode?"}
    ModeCheck -->|"LEARN / PRACTICE / SPEED / PYQ / ADAPTIVE / MISTAKE / REVISION / CUSTOM"| Immediate["Tx in submitAnswer()"]
    ModeCheck -->|"EXAM"| Deferred["Deferred until completeSession() Tx"]
    Immediate --> Mastery["computeMasteryUpdate(prev, isCorrect, hintsUsed, timeSpentSec)"]
    Deferred --> Mastery
    Mastery --> Upsert["Upsert UserTopicMastery (userId, scopeKey)"]
    Mastery --> QStats["computeEmpiricalQuestionStats(question) -> Update Question (calibrates >= 20)"]
    Upsert --> Feed["Consumed by: browse(), forYou(), REVISION mode, ADAPTIVE quotas, examIntelligence(), PetService"]
```

---

## 6. Known Limitations

1. **`LRN-001` (`BACKEND_ONLY`):** Students have no mobile UI to view `UserTopicMastery`, mastery heatmaps, or trigger `REVISION` / `ADAPTIVE` drills.
2. **`LRN-005` (Mock Tests & Duels Excluded):** Neither `AttemptsService.submit()` nor `DuelsService.finish()` updates `UserTopicMastery` or `Question.attemptCount` / `empiricalDifficulty`.
3. **Subject/Chapter Aggregator Discrepancy (`practice.service.ts:388-396, 425-428`):** In `browse()`, orphan topics without `chapterId` show `accuracy: 0, masteryScore: 0` on the synthetic `'General Topics'` wrapper even when child topics have non-zero mastery (`lines 426-427`), and chapter/subject rollups average raw `masteryScore` unweighted across sub-rows (`scoreSum / count`).

---

## 7. Related Documents

- [PRACTICE-ENGINE.md](./PRACTICE-ENGINE.md)
- [REVISION-AND-MISTAKES.md](./REVISION-AND-MISTAKES.md)
- [LEARNING-ANALYTICS.md](./LEARNING-ANALYTICS.md)
- [ROADMAP-ENGINE.md](./ROADMAP-ENGINE.md)
