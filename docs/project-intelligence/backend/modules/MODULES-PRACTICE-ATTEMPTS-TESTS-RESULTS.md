# Backend Modules Dossier: Practice, Attempts, Tests & Results

- **Title:** Implementation Dossier: `PracticeModule`, `AttemptsService`, `TestsService` & `ResultsService`
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present — includes new `apps/api/src/practice/` module and dirty changes across `attempts/`, `tests/`)
- **Overall Verification Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (`src/practice/practice.spec.ts`, `src/attempts/*.spec.ts`, `src/results/reward-consistency.spec.ts` passing in Jest; `TestsService` `IMPLEMENTED_SOURCE_VERIFIED`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This backend module dossier provides the engineering API/service/concurrency reference for the four core assessment and learning modules in `apps/api/src/`:
1. **Practice & Intelligence** (`apps/api/src/practice/` + `PracticeController` `/v1/practice/*`)
2. **Test Authoring** (`apps/api/src/tests/tests.service.ts` + `AdminTestsController` `/v1/admin/tests/*`)
3. **Attempts & Scoring** (`apps/api/src/attempts/` + `StudentController` `/v1/tests/*`, `/v1/attempts/*`, `/v1/me/*`)
4. **Results & Rankings** (`apps/api/src/results/results.service.ts` + `StudentController`, `AdminResultsController`, `PublicController`)

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Verification Scope |
|---|---:|---:|---|
| `apps/api/src/practice/practice.module.ts` | 12 | 1–12 | Module wiring |
| `apps/api/src/practice/practice.controller.ts` | 204 | 1–204 | All 14 endpoints & Zod pipes |
| `apps/api/src/practice/practice.service.ts` | 2203 | 1–2203 | Complete service |
| `apps/api/src/practice/intelligence.service.ts` | 1192 | 1–1192 | Complete service |
| `apps/api/src/tests/tests.service.ts` | 239 | 1–239 | Complete service |
| `apps/api/src/attempts/attempts.service.ts` | 807 | 1–807 | Complete service |
| `apps/api/src/attempts/scoring.ts` | 206 | 1–206 | Complete scoring & ranking library |
| `apps/api/src/results/results.service.ts` | 396 | 1–396 | Complete service |
| `apps/api/src/student.controller.ts` | 425 | 143–240 | Attempt/result routes |
| `apps/api/src/admin/admin-ops.controller.ts` | 500 | 40–96, 344–396 | Admin test & result routes |
| `apps/api/src/public.controller.ts` | 85 | 56–84 | Public verification endpoints |

*(Jest execution observed via `task-172`: `practice.spec.ts`, `attempts/scoring.spec.ts`, `attempts/answer-consistency.spec.ts`, `attempts/begin.spec.ts`, `attempts/policy-snapshot.spec.ts`, `results/reward-consistency.spec.ts` all PASS inside the 13/13 suites, 92/92 tests run.)*

---

## 2. `PracticeModule` (`apps/api/src/practice/`) — `BACKEND_ONLY` (`LRN-001`)

### Endpoints (`PracticeController`, `@UseGuards(UserAuthGuard)`)
- `GET /v1/practice/browse?examId=` -> `PracticeService.browse`
- `GET /v1/practice/for-you?examId=` -> `PracticeService.forYou`
- `GET /v1/practice/questions` -> `PracticeService.exploreQuestions` (GIN `to_tsvector` + faceted filters)
- `GET /v1/practice/library?tab=bookmarked|incorrect|skipped|difficult|notes|history` -> `PracticeService.library`
- `POST / DELETE /v1/practice/bookmarks/:questionId` -> `addBookmark` / `removeBookmark`
- `POST /v1/practice/questions/:questionId/report` (`@Throttle(10/60s)`) -> `reportQuestionError`
- `GET /v1/practice/questions/:id/related` -> `IntelligenceService.relatedQuestions`
- `GET /v1/practice/exams/:examId/intelligence` -> `IntelligenceService.examIntelligence`
- `POST /v1/practice/sessions` (`@Throttle(30/60s)`) -> `PracticeService.createSession`
- `GET /v1/practice/sessions/:id` -> `PracticeService.getSession`
- `POST /v1/practice/sessions/:id/hint` -> `PracticeService.getHint` (forbidden `403` in `EXAM` mode)
- `POST /v1/practice/sessions/:id/answer` -> `PracticeService.submitAnswer`
- `POST /v1/practice/sessions/:id/complete` -> `PracticeService.completeSession`

### Key Design Mechanics
- **Visibility Gate:** `PUBLISHED_QUESTION_WHERE = { status: 'APPROVED', publishEligible: true }`.
- **80k-Scale Bounded Random Sampling:** `fetchBoundedCandidates()` (`practice.service.ts:1422-1440`) counts matches, picks a random `skip` capped at `4000`, loads <=200 rows, and shuffles with Fisher-Yates.
- **Practice XP Cap:** `DAILY_PRACTICE_XP_CAP = 300` across `practice_session` and `practice_correct` per IST day (`practice.service.ts:70, 2117-2144`).
- **Concurrency Note:** `PracticeService.submitAnswer` and `completeSession` compute score/mastery inside `$transaction` without explicit `SELECT ... FOR UPDATE` on `PracticeSession`; `EXAM`-mode `isCorrect`/`mistakeCategory` columns write on `submitAnswer` (while redacted from DTOs).

---

## 3. `TestsService` (`apps/api/src/tests/tests.service.ts`) — `IMPLEMENTED_SOURCE_VERIFIED`

### Admin Endpoints (`AdminTestsController`, `AdminAuthGuard`)
- `GET /v1/admin/tests`, `POST /v1/admin/tests/assemble` (`CONTENT_WRITE`), `GET /v1/admin/tests/:id`, `POST /v1/admin/tests`, `PUT /v1/admin/tests/:id`, `POST /v1/admin/tests/:id/status` (`CONTENT_REVIEW`), `POST /v1/admin/tests/:id/duplicate`, `DELETE /v1/admin/tests/:id`.

### Invariants
- `assertEditable()` (`lines 60-65`): Blocks updates and deletes (`409`) as soon as `_count.attempts > 0`; `duplicate()` clones sections & options into a fresh editable draft.
- `setStatus('PUBLISHED')` (`lines 110-122`): Blocks publishing empty tests or any test containing unapproved questions (`status !== 'APPROVED'`). Note: `TestsService.setStatus()` checks `q.status === 'APPROVED'` (does **not** check `q.publishEligible`, unlike `PracticeModule`).
- `assemble()` (`lines 155-238`): Samples from up to `2000` `APPROVED` questions using `seededShuffle`.

---

## 4. `AttemptsService` & `scoring.ts` — `IMPLEMENTED_AND_TEST_VERIFIED`

### Student Routes (`StudentController`, `UserAuthGuard`)
- `POST /v1/tests/:id/attempts`, `POST /v1/tournaments/:slug/attempt` (`startPractice` / `startTournament`)
- `GET /v1/attempts/:id` (`paperDto`), `POST /v1/attempts/:id/begin` (`begin`)
- `PUT /v1/attempts/:id/answers` (`saveAnswers`), `POST /v1/attempts/:id/events` (`@Throttle(60/60s)`, `logEvent`)
- `POST /v1/attempts/:id/submit` (saves payload + `submit` + returns `result`), `GET /v1/attempts/:id/result`
- `GET /v1/me/attempts`, `GET /v1/me/analytics`, `GET /v1/me/mistakes`

### Concurrency, Caching & Scoring Architecture
- **Caching (`attempts.service.ts:68, 380`):** `testTrees` (`TtlCache(10s, 100)`) shares 5-level test reads during bursts; `papers` (`TtlCache(10m, 1500)`) caches parsed immutable `FrozenPaper` JSON for autosave.
- **Row Locks:**
  - `startPractice()` locks `User FOR UPDATE` (`line 332`).
  - `saveAnswers()` locks `Attempt FOR UPDATE` (`line 419`) + atomic batch `INSERT ... ON CONFLICT DO UPDATE`.
  - `submit()` locks `Attempt FOR UPDATE` (`line 525`) + conditional `updateMany({ where: { id, status: 'IN_PROGRESS' } })` + batch `UPDATE ... FROM (VALUES ...)`.
- **Snapshot & Remapping (`attempts.service.ts:88-176`, `scoring.ts:70-88`):** Snapshots `multiSelectScoring`, deterministic `seededShuffle`, and remaps `answerSpec` & `solutionDetails.whyOthersIncorrect` letters so shuffled keys and reviews align.
- **Auto-Submit Job (`attempts.service.ts:52-55, 572-588`):** `setInterval(..., 15_000)` guarded by Redis `withLock('job:auto-submit', 60_000)` (disabled in `NODE_ENV=test`).

---

## 5. `ResultsService` — `IMPLEMENTED_AND_TEST_VERIFIED`

### Admin & Public Routes
- `AdminResultsController` (`/v1/admin/results/*`): `GET :tournamentId`, `GET :tournamentId/attempts/:attemptId/proctor-events`, `POST .../warn`, `POST .../generate`, `POST .../action`, `POST .../finalize`, `POST .../reopen`, `POST .../rewards`.
- Student `GET /v1/tournaments/:slug/results` -> `ResultsService.forStudent()`.
- Public `GET /v1/results/verify/:code` & `GET /verify/:code` -> `ResultsService.verify()`.

### Ranking, Versioning & Ledger Safety
- `rankEntries()` (`scoring.ts:185-206`): Ties broken by `score ↓, accuracy ↓, timeTakenSec ↑, submittedAt ↑`.
- `reopen()` and `rewards()` both acquire `SELECT id FROM "ResultVersion" WHERE id = $1 FOR UPDATE` (`results.service.ts:168, 200`) to guarantee reward payouts and result reopening never race.
- `rewards()` uses optimistic atomic claim (`where: { id, rewardStatus: e.rewardStatus, disqualified: false, version: { status: 'FINAL' } }`) before calling `LedgerService.post()` or `WalletService.earn('EARN_PRIZE')`.
- `finalize()` awards `top10TournamentBonus` via idempotent `XpService.award()`.

---

## 6. Cross-Module Coupling & Bugs

```mermaid
flowchart LR
    AdminTests["TestsService"] --> Attempt["AttemptsService"]
    Attempt --> Scoring["scoring.ts + @testwise/shared"]
    Attempt --> XP["XpService"]
    Attempt --> Notifs["NotificationsService"]
    Attempt --> Result["ResultsService"]
    Result --> Ledger["LedgerService / WalletService"]
    Practice["PracticeService + IntelligenceService"] --> XP
    Practice -.->|"MISTAKE mode reads AttemptAnswer"| Attempt
    Attempt -.->|"GAP LRN-005: never updates UserTopicMastery or streakDays"| Practice
```

- **Related Findings:** `LRN-001` (`PracticeModule` `BACKEND_ONLY`), `LRN-005` (`AttemptsService` & `HomeController` / `MissionsService` disconnected from `PracticeSession`/`PracticeAnswer`/`UserTopicMastery`), `LRN-007` (FTS `LIMIT 500` pre-examId truncation, `EXAM`-mode premature DB fields, `examIntelligence` row double-count), `LRN-008` (`GET /v1/home` mission side effect).

---

## 7. Related Documents

- [LEARNING-SYSTEM-OVERVIEW.md](../../learning/LEARNING-SYSTEM-OVERVIEW.md)
- [PRACTICE-ENGINE.md](../../learning/PRACTICE-ENGINE.md)
- [ATTEMPT-LIFECYCLE.md](../../learning/ATTEMPT-LIFECYCLE.md)
- [MOCK-EXAMINATIONS.md](../../learning/MOCK-EXAMINATIONS.md)
- [MODULES-CORE-IDENTITY-CMS-NOTIFS.md](./MODULES-CORE-IDENTITY-CMS-NOTIFS.md)
