# Practice User Journeys (Backend-Implemented vs Mobile Reachability)

- **Title:** Question Bank Practice Center, 9 Modes, Smart Discovery, Library & Error Reporting Journeys
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Verification Status:** `BACKEND_ONLY` (All 14 `/v1/practice/*` endpoints `IMPLEMENTED_AND_TEST_VERIFIED` via `src/practice/practice.spec.ts` passing in Jest; Mobile `/practice` UI is `NOT_IMPLEMENTED`, while Pet deep links to `/practice` are `BROKEN` -> `+not-found.tsx`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document distinguishes carefully between:
1. **What mobile actually executes when a student taps "Practice"** (`(tabs)/home.tsx` -> `/store` Test Series), and
2. **The full 9-mode Practice Center implemented in `apps/api/src/practice/`** (`PracticeController`, `PracticeService`, `IntelligenceService`), including all API flows, session mechanics, and `BROKEN` Pet deep links (`LRN-001`, `LRN-002`).

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/api/src/practice/practice.module.ts` | 12 | 1–12 |
| `apps/api/src/practice/practice.controller.ts` | 204 | 1–204 |
| `apps/api/src/practice/practice.service.ts` | 2203 | 1–2203 |
| `apps/api/src/practice/intelligence.service.ts` | 1192 | 1–1192 |
| `apps/api/src/pet/pet.service.ts` | 4705 | 2720–2840 |
| `apps/mobile/src/lib/routes.ts` | 2 | 1–2 |
| `apps/mobile/src/app/(tabs)/home.tsx` | 952 | 418–545 |
| `apps/mobile/src/app/+not-found.tsx` | 12 | 1–12 |
| `packages/shared/src/schemas.ts` | 571 | 527–571 |

*(Also verified via repo-wide `grep` across `apps/mobile/src/` that zero files reference `/v1/practice` or implement a `/practice` Expo route.)*

---

## 2. Actual Implementation Description

### 2.1 Current Student Reality on Mobile (`LRN-001`, `LRN-002`)
- **`STUDENT_ROUTES` (`apps/mobile/src/lib/routes.ts:2`) contains zero `practice` routes.**
- Tapping **Practice tests** on Home (`home.tsx:426`) or **Practice** inside `LearningProgress` (`home.tsx:534`) navigates to `/store` (`(tabs)/store.tsx`), which sells and launches structured `TestSeries` papers via `AttemptsService` (`POST /v1/tests/:id/attempts`).
- **Broken Pet Recommendation Links (`LRN-002`):** `PetService.getContext()` (`pet.service.ts:2731-2830`) generates dynamic companion cards pointing to:
  - `/practice?sessionId=<id>` (resume `IN_PROGRESS` `PracticeSession`)
  - `/practice?mode=REVISION&topicId=...` (spaced-repetition due review)
  - `/practice?mode=ADAPTIVE&topicId=...` (weak mastery gap drill)
  - `/practice?mode=MISTAKE` (wrong-answer recovery drill)
  - When a student taps these companion CTAs in `apps/mobile`, Expo Router renders `+not-found.tsx` (`common.pageNotFound`).

### 2.2 Backend Practice Center API Journeys (`IMPLEMENTED_AND_TEST_VERIFIED` via API)
The backend `PracticeController` (`@Controller('v1/practice')`, `UserAuthGuard`, `practice.controller.ts:69-204`) provides complete journeys for an interactive Question Center across **9 `PracticeMode` variants**:

| Mode | Selection Strategy (`practice.service.ts:1198-1440`) | Timer (`1113-1121`) | Hints (`1125, 1527`) | Answer Feedback (`1649-1880`) | Mastery Commit |
|---|---|---|---|---|---|
| `LEARN` | Bounded random candidate fetch (prefers unsolved, falls back to solved) | None (`null`) unless `timeLimitSec` passed | Enabled (levels 1–3) | Immediate key, `solutionDetails`, `whySelectedIncorrect`, `nextRecommendedQuestion` | Per-answer (`submitAnswer`) |
| `PRACTICE` | Same bounded candidate fetch | None unless specified | Enabled | Immediate + `nextRecommendedQuestion` | Per-answer |
| `EXAM` | Bounded candidate fetch | Auto-set: `max(60, sum(expectedTimeSec ?? 60))` | Disabled (`403 ForbiddenException`) | **Deferred**: keys, `isCorrect`, `solutionEn`, `mistakeCategory` redacted until `COMPLETED` | Deferred to `completeSession()` |
| `SPEED` | Bounded candidate fetch | Auto-set: `max(60, round(sum(expectedTimeSec ?? 45) * 0.85))` | Enabled | Immediate + pace badge (`FAST`/`ON_PACE`/`SLOW`) | Per-answer |
| `PYQ` | Requires `sources.some` (`examYear` or `examYear != null`) | None unless specified | Enabled | Immediate | Per-answer |
| `ADAPTIVE` | Mastery-tiered quotas (`>=75` HARD 65%/MED 35%; `40..74` MED 55%/HARD 25%/EASY 20%; `<40` EASY 65%/MED 35%) | None unless specified | Enabled | Immediate + `nextRecommendedQuestion` | Per-answer |
| `MISTAKE` | Union of wrong `PracticeAnswer` + wrong submitted `AttemptAnswer` IDs | None unless specified | Enabled | Immediate + `nextRecommendedQuestion` | Per-answer |
| `REVISION` | Due SM-2 `UserTopicMastery` (`nextReviewDueAt <= now`) + `UserQuestionBookmark`, fallback lowest `masteryScore` | None unless specified | Enabled | Immediate + `nextRecommendedQuestion` | Per-answer |
| `CUSTOM` | User-specified exam/subject/chapter/topic/subtopic/difficulty/year/bilingual/shortcut/bookmarked filters | Optional `timeLimitSec` (`30..14400`) | Enabled | Immediate | Per-answer |

---

## 3. End-to-End Intended API Journeys

### Journey 1: Browse & Personalized "For You" Feed
1. Client calls `GET /v1/practice/browse?examId=...` (`PracticeService.browse`, `practice.service.ts:170-511`):
   - Defaults `selectedExamId` to the student's first active `UserExam` (or `'ALL'`).
   - Returns active `exams`, `subjects -> chapters -> topics` ordered by `ExamSubject.sortOrder` with question counts & aggregated `UserTopicMastery`, up to 6 `weakTopics`, `dueRevisions` count, `bookmarkCount`, 5 `recentSessions`, and distinct `pyqYears`.
2. Client calls `GET /v1/practice/for-you?examId=...` (`PracticeService.forYou`, `practice.service.ts:517-695`):
   - Computes combined daily goal progress (`practiceAnswer` non-skipped today + submitted `AttemptAnswer` today).
   - Surfaces `resumeSession` (`IN_PROGRESS`), `dueRevisions.topics` (top 5 overdue SM-2 topics), `weakTopicDrill` (recommends `'MISTAKE'` if `recentMistakesCount >= 5`, else `'ADAPTIVE'`), and up to 10 `recommendedQuestions` with keys hidden (`hideKeys: true`).

### Journey 2: Question Explorer, Bookmarks, Related Graph & Error Reports
1. **Explorer (`GET /v1/practice/questions`, `exploreQuestions`, `practice.service.ts:700-866`):** Supports Postgres `websearch_to_tsquery` full-text search / `ILIKE` on `refId`, faceted taxonomy (`examId..subtopicId`), `difficulty`, `examYear`, `paperName`, `statusFilter` (`ALL | UNATTEMPTED | ATTEMPTED | CORRECT | INCORRECT | BOOKMARKED`), `solutionAvailable`, `bilingualOnly`, and `hasShortcut`. Keys remain hidden (`hideKeys: !ans`) until the student has a non-skipped `PracticeAnswer` for that question.
2. **Bookmark & Notes (`POST / DELETE /v1/practice/bookmarks/:questionId`):** Upserts `UserQuestionBookmark` with optional personal study `note`.
3. **Personal Library (`GET /v1/practice/library?tab=...`):** 6 tabs — `bookmarked`, `incorrect`, `skipped`, `difficult` (wrong OR `HARD` nominal/empirical difficulty), `notes` (non-empty bookmark note), and `history` (paginated `PracticeSession` rows).
4. **Related Questions (`GET /v1/practice/questions/:id/related`):** Returns `QuestionRelation` edges (`SIMILAR`, `PREREQUISITE` inverted to `PROGRESSIVE` on incoming links, `SAME_CONCEPT_DIFFERENT_PATTERN`, `PROGRESSIVE`), canonical hash/canonicalQuestionId equivalents, and topic-difficulty fallbacks (`intelligence.service.ts:931-1127`).
5. **Question Error Reporting (`POST /v1/practice/questions/:questionId/report`):** Throttled `10/60s`; validates published visibility, inserts `OPEN` `QuestionErrorReport`, and logs audit `question.error_report` (`practice.service.ts:1054-1098`).

### Journey 3: Interactive Practice Session Lifecycle
1. **Create (`POST /v1/practice/sessions`, throttled `30/60s`):** Selects `1..100` (default `15`) published questions (`status: 'APPROVED', publishEligible: true`), snapshots ordered `questionIds` and `maxScore`, creates `PracticeSession` (`IN_PROGRESS`), and returns DTO with `hideKeys: true`. Throws `404 NotFoundException` if zero eligible questions match filters.
2. **Resume / Read (`GET /v1/practice/sessions/:id`):** Returns ordered questions, hiding keys/solutions on all questions if `mode === 'EXAM' && status !== 'COMPLETED'`, or on unanswered questions in other modes.
3. **Progressive Hint (`POST /v1/practice/sessions/:id/hint`):** Forbidden (`403`) in `EXAM` mode. Serves hint levels `1..3` from `solutionDetails.hints` or synthesized taxonomy/formula/step-1 fallbacks, tracking `Math.max(prevHints, requestedLevel)` on `PracticeAnswer` (`practice.service.ts:1520-1601`).
4. **Submit Answer (`POST /v1/practice/sessions/:id/answer`):**
   - Idempotent once graded in non-`EXAM` modes (`lines 1654-1680`), while allowing answer overwrites in `EXAM` mode prior to `completeSession()`.
   - Grades via `gradeQuestionAnswer()` (`AnswerSpec` / multi-select policy / numeric tolerance), runs `classifyMistake()` (`TIME_PRESSURE | MISREADING | CALCULATION | CONCEPTUAL | GUESS`), updates `PracticeSession` totals/score, and (except `EXAM` mode) updates `UserTopicMastery` + `Question` empirical difficulty stats.
   - Returns immediate solution, `whySelectedIncorrect`, `shortcutMethod`, `solvingTimeComparison` (`FAST | ON_PACE | SLOW`), `mastery`, and `nextRecommendedQuestion` (in `LEARN | PRACTICE | ADAPTIVE | MISTAKE | REVISION`).
5. **Complete (`POST /v1/practice/sessions/:id/complete`):**
   - Idempotent if already `COMPLETED` (`lines 1969-1988`).
   - Re-tallies score across all `questionIds`, commits deferred `EXAM`-mode `UserTopicMastery` and `Question` empirical updates inside the transaction, awards capped XP (`DAILY_PRACTICE_XP_CAP = 300`, `practice_session` + `practice_correct` up to `100` per session via `XpService.award()`), and updates IST `User.streakDays` & `lastActiveOn` (`lines 2055-2163`).

---

## 4. Control Flow Diagram

```mermaid
sequenceDiagram
    participant Client as Client (Not Implemented in Mobile / API Verified)
    participant Ctrl as PracticeController (/v1/practice)
    participant Svc as PracticeService
    participant Intel as IntelligenceService
    participant DB as PostgreSQL

    Note over Client,Ctrl: Gap LRN-001: apps/mobile has NO /practice route (Pet deep links hit +not-found.tsx)
    Client->>Ctrl: POST /v1/practice/sessions (mode, filters, count)
    Ctrl->>Svc: createSession(userId, input)
    Svc->>DB: Select bounded APPROVED + publishEligible questions
    Svc->>DB: Create PracticeSession (IN_PROGRESS, timeLimitSec for EXAM/SPEED)
    Svc-->>Client: PracticeSessionDto (hideKeys: true)

    loop For each question
        opt Hint requested (mode != EXAM)
            Client->>Ctrl: POST /v1/practice/sessions/:id/hint
            Ctrl->>Svc: getHint() -> upsert PracticeAnswer.hintsUsed
        end
        Client->>Ctrl: POST /v1/practice/sessions/:id/answer
        Svc->>Intel: gradeQuestionAnswer() + classifyMistake()
        alt mode == EXAM
            Svc->>DB: Save PracticeAnswer + session tally (defer mastery, redact response)
        else Immediate modes
            Svc->>Intel: computeMasteryUpdate() + computeEmpiricalQuestionStats()
            Svc->>DB: Tx upsert PracticeAnswer, UserTopicMastery, Question stats
            Svc->>Intel: recommendNextQuestion()
            Svc-->>Client: Rich feedback + mastery + whySelectedIncorrect + nextRecommendedQuestion
        end
    end

    Client->>Ctrl: POST /v1/practice/sessions/:id/complete
    Svc->>DB: Tx finalize EXAM mastery/stats + COMPLETED + XP (<=300/day) + IST streak
    Svc-->>Client: Completed session + xpEarned + mistakeBreakdown
```

---

## 5. Edge Cases & Known Limitations

1. **`LRN-001` (`BACKEND_ONLY` Entire Module):** No mobile screen consumes `/v1/practice/*`; `PracticeSession`, `PracticeAnswer`, `UserTopicMastery`, and `UserQuestionBookmark` remain unreachable from `apps/mobile`.
2. **`LRN-002` (`BROKEN` Companion Routing):** `PetService` sends students to `/practice?...`, triggering Expo Router's 404 screen.
3. **`LRN-007` (FTS `LIMIT 500` Before `examId` Filter):** `exploreQuestions()` (`practice.service.ts:777-790`) executes raw SQL FTS with `subjectId/chapterId/topicId` only and `LIMIT 500`, without `examId` or `subtopicId`. If >500 matches exist in other exams, relevant results for the requested `examId` can be truncated before Prisma intersects `AND: [examScopeWhere]`.
4. **`LRN-007` (`EXAM`-Mode Premature Column Writes & Timer Non-Enforcement):** `PracticeService.submitAnswer()` (`line 1732`) persists `isCorrect` & `mistakeCategory` immediately to `PracticeAnswer` during `EXAM` mode (though API responses hide them), and neither `submitAnswer()` nor `completeSession()` enforces expiry against `startedAt + timeLimitSec` on the backend (`timeLimitSec` is advisory metadata for clients!).
5. **Readiness Aggregation Double-Count (`LRN-007`):** `IntelligenceService.examIntelligence()` (`intelligence.service.ts:594-596, 845-848`) queries both `examId` and `examId: null` mastery rows and sums `attemptedCount` across all returned rows for `accuracyPercent` / `totalAttempted` (unlike `masteryByTopic`, which deduplicates by preferring `m.examId === examId`).

---

## 6. Related Documents

- [PRACTICE-ENGINE.md](../learning/PRACTICE-ENGINE.md)
- [MASTERY-AND-PROGRESS.md](../learning/MASTERY-AND-PROGRESS.md)
- [REVISION-AND-MISTAKES.md](../learning/REVISION-AND-MISTAKES.md)
- [LEARNING-JOURNEYS.md](./LEARNING-JOURNEYS.md)
- [MODULES-PRACTICE-ATTEMPTS-TESTS-RESULTS.md](../backend/modules/MODULES-PRACTICE-ATTEMPTS-TESTS-RESULTS.md)
