# Attempt Lifecycle State Machine & Persistence Internals

- **Title:** Technical Specification of `Attempt` & `PracticeSession` State Machines, Concurrency Locks, Timing & Auto-Submit
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Verification Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (`src/attempts/*.spec.ts` and `src/practice/practice.spec.ts` passing in Jest; Mobile persistence verified in `exam/[attemptId].tsx`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document details every state transition, database row lock, idempotency guarantee, timing deadline calculation, event deduplication key, and sweep mechanism for both mock/tournament `Attempt` records and v5 `PracticeSession` records.

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/api/src/attempts/attempts.service.ts` | 807 | 1–807 |
| `apps/api/src/student.controller.ts` | 425 | 143–240 |
| `apps/api/src/practice/practice.service.ts` | 2203 | 1100–2203 |
| `apps/mobile/src/app/exam/[attemptId].tsx` | 849 | 1–849 |
| `apps/api/prisma/schema.prisma` | 3217 | 879–939, 1271–1359 |

---

## 2. Exam / Mock `Attempt` State Machine (`AttemptStatus`)

Defined in `schema.prisma:1271-1313` (`IN_PROGRESS`, `SUBMITTED`, `AUTO_SUBMITTED`), augmented by two sub-states of `IN_PROGRESS`: **`beganAt === null`** (Instructions gate) vs **`beganAt !== null`** (Live timer running).

```mermaid
stateDiagram-v2
    [*] --> InstructionsGate: "create() [beganAt=null, questions withheld]"
    InstructionsGate --> ActiveClock: "POST /v1/attempts/:id/begin [beganAt=now, deadlineAt=now+duration]"
    InstructionsGate --> AutoSubmitted: "Expired before begin + grace / closeTournament()"
    ActiveClock --> ActiveClock: "PUT /v1/attempts/:id/answers [Attempt FOR UPDATE]"
    ActiveClock --> Submitted: "POST /v1/attempts/:id/submit [manual submit]"
    ActiveClock --> AutoSubmitted: "deadline + grace exceeded (autoSubmitDue / ownedOpen) OR APP_BACKGROUND threshold OR Proctor auto-terminate"
    Submitted --> [*]
    AutoSubmitted --> [*]
```

### Detailed Transition Rules & Locks
1. **Creation (`startPractice` / `startTournament`, `attempts.service.ts:323-375`):**
   - Practice uses `SELECT id FROM "User" WHERE id = $1 FOR UPDATE` inside a transaction (`line 332`) to serialize concurrent starts, first auto-submitting any expired open attempt (`deadlineAt <= now`), returning any non-expired open `IN_PROGRESS` attempt, or validating `used < test.maxAttempts`.
   - Tournament checks `t.status === 'LIVE'`, `reg.status === 'CONFIRMED'`, `now < t.endsAt`, and sets `Attempt.attemptNo = 1` enforced by DB `@@unique([userId, tournamentId, attemptNo])` (`schema.prisma:1308`).
   - Initial `deadlineAt` is computed provisionally; `buildPaperDto()` returns `questions: []` while `beganAt == null` (`line 214`).
2. **Start Clock (`begin`, `attempts.service.ts:226-243`):**
   - Checks `Date.now() <= a.deadlineAt + gracePeriodSeconds * 1000` (otherwise auto-submits as expired, `lines 232-235`).
   - Uses atomic conditional update `where: { id: a.id, beganAt: null }` (`line 240`), setting `beganAt = now`, `startedAt = now`, `deadlineAt = tournament ? min(now + dur, t.endsAt) : now + dur`. Re-calling `begin()` is completely idempotent (`begin.spec.ts`).
3. **Autosave (`saveAnswers`, `attempts.service.ts:400-449`):**
   - Reads paper from `TtlCache(10m, 1500)` (`papers` map, `line 380`), filters submitted labels against valid shuffled `paper.questions` options (last entry per `questionId` wins in batch).
   - Acquires `SELECT id FROM "Attempt" WHERE id = $1 FOR UPDATE` (`line 419`), asserts `status === 'IN_PROGRESS'`, `beganAt != null`, and `now <= deadlineAt + gracePeriodSeconds * 1000`.
   - Executes single multi-row raw SQL `INSERT INTO "AttemptAnswer" ... ON CONFLICT ("attemptId", "questionId") DO UPDATE` taking `GREATEST("timeSpentSec", EXCLUDED."timeSpentSec")` and incrementing `changeCount` only when `selectedLabels` or `numericValue` is distinct (`lines 429-441`).
4. **Integrity Events (`logEvent`, `attempts.service.ts:451-512`):**
   - Assigns heuristic `riskPoints` (`APP_BACKGROUND: 3`, `OFFLINE: 1`, `SCREEN_CAPTURE_STATE(true): 5`, `SCREENSHOT_TAKEN: 8`, `CAMERA_SIGNAL` / `MIC_SIGNAL` scaled by confidence `0..8`).
   - Deduplicates retries cleanly using Prisma `P2002` catch over unique indexes `(attemptId, clientSessionId, eventId)` and `(attemptId, clientSessionId, sequence)` (`schema.prisma:1355-1356`).
   - On `APP_BACKGROUND`, if `exam.integrity.autoSubmitAfterBackgroundCount > 0` and event count `>= limit`, immediately triggers `submit(a.id, userId, true)` (`lines 500-510`).
5. **Submit & Grading (`submit`, `attempts.service.ts:517-570`):**
   - `StudentController.submit()` (`student.controller.ts:175-184`) best-effort saves trailing `body.answers` first (catching errors if deadline just crossed) before invoking `submit()`.
   - Acquires `Attempt FOR UPDATE` (`line 525`), re-reads `Attempt` & `answers`, skips cleanly if another worker concurrently transitioned `status` away from `'IN_PROGRESS'` (`updateMany` `res.count === 0`, `lines 533-547`).
   - Computes `timeTakenSec = max(0, round((min(now, deadlineAt) - (beganAt ?? startedAt)) / 1000))`.
   - Bulk-updates `AttemptAnswer` `isCorrect` & `marksAwarded` in one raw `UPDATE ... FROM (VALUES ...)` (`lines 554-556`).
   - Closes active `ProctorSession` (`status: 'ENDED'`), awards idempotent XP (`perTestCompleted`, `perCorrectAnswer * correct`), and dispatches notification (`TEST_RESULT_READY` or `ATTEMPT_AUTO_SUBMITTED`).
6. **Background Sweeper (`autoSubmitDue`, `attempts.service.ts:52-55, 572-588`):**
   - Runs every `15,000 ms` (disabled when `NODE_ENV === 'test'`) behind Redis distributed lock `job:auto-submit` (`TTL 60_000 ms`).
   - Fetches up to `500` attempts with `status: 'IN_PROGRESS'` and `deadlineAt < now - gracePeriodSeconds * 1000` and submits each with `auto = true`.

---

## 3. Practice Session Lifecycle (`PracticeSessionStatus`)

Defined in `schema.prisma:433-437, 879-939` (`IN_PROGRESS`, `COMPLETED`, `ABANDONED`):

1. **`IN_PROGRESS` (`createSession`):** Created with fixed `questionIds: String[]`, `totalQuestions`, `maxScore`, advisory `timeLimitSec` (`EXAM`/`SPEED` auto-calculated, `CUSTOM` optional), and JSON `config` (`hintsAllowed`, `immediateFeedback`).
2. **Answering (`submitAnswer`, `practice.service.ts:1607-1952`):**
   - Upserts `PracticeAnswer` keyed by `@@unique([sessionId, questionId])`.
   - Non-`EXAM` modes lock individual answers after first grade (`alreadyGraded && !isExamMode`, returning idempotent stored evaluation). `EXAM` mode permits changing answers until `completeSession()`.
   - Re-tallies `answeredCount`, `correctCount`, `wrongCount`, `skippedCount`, `score` across all answers on every write.
3. **`COMPLETED` (`completeSession`, `practice.service.ts:1958-2184`):**
   - Idempotent if `status === 'COMPLETED'`.
   - Commits deferred `EXAM`-mode `UserTopicMastery` & empirical stats inside `$transaction`, sets `status = 'COMPLETED'`, `completedAt = now`, awards capped XP (`DAILY_PRACTICE_XP_CAP = 300`), and updates `User.streakDays` / `lastActiveOn` (IST).
4. **`ABANDONED`:** Enum value exists in `PracticeSessionStatus` (`schema.prisma:436`), **but no endpoint, service method, or cron job ever sets `status: 'ABANDONED'`** (`STUB_OR_PLACEHOLDER` enum value). Similarly, `PracticeSession` has no background auto-submit sweeper.

---

## 4. Known Limitations

1. **Unused `ABANDONED` Status & Unbounded Stale Practice Sessions:** `PracticeSessionStatus.ABANDONED` is never written anywhere in `apps/api/src/`.
2. **No Server-Side Timer Enforcement on `PracticeSession` (`EXAM` / `SPEED`):** `timeLimitSec` on `PracticeSession` is returned to clients as metadata; `submitAnswer()` and `completeSession()` never reject late submissions past `startedAt + timeLimitSec`.
3. **`AttemptEvent` Uniqueness Depends on Optional Client Fields:** If an older or custom client omits `clientSessionId`, `eventId`, and `sequence`, PostgreSQL unique indexes with `NULL` values will not deduplicate retries.

---

## 5. Related Documents

- [EXAM-JOURNEYS.md](../user-flows/EXAM-JOURNEYS.md)
- [FAILURE-AND-RECOVERY-JOURNEYS.md](../user-flows/FAILURE-AND-RECOVERY-JOURNEYS.md)
- [MOCK-EXAMINATIONS.md](./MOCK-EXAMINATIONS.md)
- [PRACTICE-ENGINE.md](./PRACTICE-ENGINE.md)
