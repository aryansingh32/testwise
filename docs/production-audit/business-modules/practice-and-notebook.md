# Business Modules Audit — Practice Engine & Mistakes Notebook

**Audit Date:** 2026-12-20  
**Scope (Read-Only):**
- Practice Engine: [practice.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.controller.ts), [practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts), [intelligence.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/intelligence.service.ts)
- Mistakes Notebook & PDF Export: [notebook.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook.controller.ts), [notebook.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook.service.ts), [notebook-sync.helper.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook-sync.helper.ts), [notebook-pdf.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook-pdf.service.ts)
- Adjacent Surfaces: [catalog.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/catalog/catalog.controller.ts), [exam-hub.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/catalog/exam-hub.service.ts), [attempts.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/attempts/attempts.service.ts#L1002), [student.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/student.controller.ts#L206-L207)

---

## Findings Summary

| Module | P0 | P1 | P2 | P3 | IDs |
|---|---|---|---|---|---|
| Practice Engine | 1 | 4 | 4 | 0 | `PRAC-001`..`PRAC-009` |
| Mistakes Notebook | 1 | 3 | 4 | 0 | `NB-001`..`NB-008` |
| **Total** | **2** | **7** | **8** | **0** | **17 findings** |

---

## Part A — Practice Engine (`PRAC-001`..`PRAC-009`)

### `PRAC-001` (P0) — Mid-EXAM answer key & solution leak across 4 endpoints
- **Locations:**
  - [practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L812-L845) (`exploreQuestions`)
  - [intelligence.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/intelligence.service.ts#L1078-L1104) (`relatedQuestions`)
  - [practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L975-L1035) (`library`)
  - [notebook.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook.service.ts#L324-L400) (`getBlockedAttemptQuestionIds`, `syncUserNotebook`)
  - [exam-hub.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/catalog/exam-hub.service.ts#L188-L270), [exam-hub.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/catalog/exam-hub.service.ts#L1516) (`getExamPyqs`)
- **Root Cause:** Although `submitAnswer()` ([practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L1969)) and `getSession()` hide answer keys during an `IN_PROGRESS` `EXAM`-mode `PracticeSession`, `submitAnswer()` still persists the graded `PracticeAnswer` (`skipped: false`, `isCorrect` populated). None of the secondary read endpoints exclude `session: { mode: 'EXAM', status: 'IN_PROGRESS' }`.
- **Reproduction:**
  1. Start a timed `EXAM`-mode session via `POST /v1/practice/sessions`.
  2. Submit an answer for question `Q` via `POST /v1/practice/sessions/:id/answer` (response masks key).
  3. Call `GET /v1/practice/questions`, `GET /v1/practice/questions/:otherId/related`, `GET /v1/practice/library?tab=incorrect`, or `GET /v1/notebook` (or `POST /v1/notebook/entries` for `Q` even before answering, or `GET /v1/exams/:slug/pyqs` for PYQs).
  4. Response sets `hideKeys: false` and exposes `isCorrect`, `correctLabels`, `correctNumeric`, `answerSpec`, `solutionEn`/`Hi`, and `solutionDetails`.
- **Remediation:** Create a shared helper `getActiveExamQuestionIds(userId)` covering both `Attempt(IN_PROGRESS | unreleased)` and `PracticeSession(mode: 'EXAM', status: 'IN_PROGRESS')`; filter `practiceAnswer` queries to `{ session: { OR: [{ mode: { not: 'EXAM' } }, { status: 'COMPLETED' }] } }` and mask keys/solutions for any blocked question ID across Practice, Notebook, and Exam Hub PYQs.

### `PRAC-002` (P1) — Server-side timer is never enforced in `EXAM` or `SPEED` mode
- **Location:** [practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L1541), [practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L1717), [practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L2068)
- **Evidence:** `PracticeSession` records `timeLimitSec` (not `deadlineAt`). Neither `submitAnswer()` nor `completeSession()` rejects submissions after `startedAt + timeLimitSec`.
- **Impact:** Clients can ignore the countdown timer and submit answers indefinitely in timed `EXAM` and `SPEED` sessions.
- **Remediation:** Persist `deadlineAt` (or compute `startedAt + timeLimitSec + gracePeriod`), reject late `submitAnswer()` calls with `409 Conflict`, and auto-complete expired sessions on access.

### `PRAC-003` (P1) — Concurrency races in `submitAnswer()`, `completeSession()`, and daily XP cap
- **Location:** [practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L1717-L1960), [practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L2068-L2276)
- **Evidence:**
  1. `submitAnswer()` loads `session` and computes `alreadyGraded` **outside** `$transaction`. Two parallel submissions for the same `(sessionId, questionId)` both pass `!alreadyGraded`, double-updating `UserTopicMastery` and `Question` empirical stats (`attemptCount`, `avgTimeSec`), and overwriting session totals from stale `session.answers`.
  2. `completeSession()` reads `session.status` outside `$transaction` without an atomic `updateMany({ where: { id, status: 'IN_PROGRESS' } })` claim. Concurrent completions double-apply deferred `EXAM`-mode `UserTopicMastery` and `Question` empirical stats.
  3. Daily XP cap check (`DAILY_PRACTICE_XP_CAP = 300`, line 2263) reads `xpEvent.aggregate` without locking the `User` row; concurrent completions of *different* sessions can exceed the 300 XP/day cap.
- **Remediation:** Lock `PracticeSession` (`FOR UPDATE`) in `submitAnswer()` and `completeSession()` (checking `status` and `alreadyGraded` inside the tx); lock `User` (`FOR UPDATE`) before aggregating daily XP; recompute session aggregates from persisted `PracticeAnswer` rows in SQL.

### `PRAC-004` (P1) — `exploreQuestions()` FTS `LIMIT 500` causes silent truncation and wrong totals
- **Location:** [practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L776-L795)
- **Evidence:** The raw FTS query filters only `status`, `publishEligible`, `subjectId`, `chapterId`, and `topicId`, with **no `examId`, `difficulty`, `examYear`, `statusFilter`, or `ORDER BY`**, then caps at `LIMIT 500` before Prisma filters by the remaining criteria.
- **Impact:** On an 80k bank, searching a common term (e.g., `"velocity"`) within an exam or difficulty returns an arbitrary subset (potentially 0 results) and an inaccurate `total`.
- **Remediation:** Execute all active filters (incl. `examId`/classifications, `difficulty`, `examYear`, `statusFilter`) and ordering/pagination directly in SQL with `COUNT(*)`, or remove the arbitrary 500-row pre-cap.

### `PRAC-005` (P1) — `completeSession()` `EXAM` mode runs serial N+1 updates inside a 20s transaction
- **Location:** [practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L2179-L2210)
- **Evidence:** Loops sequentially over up to 100 answers doing `userTopicMastery.findUnique` + `upsert` + `question.update` (up to 300 serial round-trips inside Prisma's 20s transaction timeout).
- **Impact:** Large `EXAM` sessions are prone to `P2028` transaction timeouts under load or Neon latency.
- **Remediation:** Pre-fetch `UserTopicMastery` rows once (`findMany` with `IN`), compute updates in memory, and batch writes (or move empirical `Question` stat updates to an async post-commit job).

### `PRAC-006` (P2) — Dismissed Notebook entries leak back into `MISTAKE` drills
- **Location:** [practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L1252-L1350)
- **Evidence:** `selectQuestionsForMode('MISTAKE')` queries `notebookEntry.findMany({ where: { userId, status: { in: ['UNRESOLVED', 'NEEDS_REVIEW'] } } })` **without `dismissedAt: null`** (unlike `completeSession()` at line 2229). It also pulls previously wrong `practiceAnswer` rows even after the user has mastered the corresponding `NotebookEntry`, and runs `findMany(..., take: count)` without `orderBy` prior to shuffling.
- **Remediation:** Add `dismissedAt: null`, exclude `MASTERED` notebook entries from `wrongIds`, and add deterministic/weighted ordering before sampling.

### `PRAC-007` (P2) — Skip reveals answer keys immediately & `selectedLabels` not validated against options
- **Location:** [practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L1755-L1792), [practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L1828)
- **Evidence:** Submitting `skipped: true` marks `alreadyGraded = true` in non-`EXAM` modes, immediately unlocking `correctLabels`/`correctNumeric`/`solutionEn` in `getSession()` and subsequent `submitAnswer()` calls (affecting `SPEED`/`PYQ`/`ADAPTIVE` modes). Additionally, `submitAnswer()` persists client-supplied `selectedLabels` without verifying each label exists in `question.options` (unlike `AttemptsService.saveAnswers()`).
- **Remediation:** Return keys on skip only in `LEARN` mode (or hide until session completion in `SPEED`/`PYQ`/`ADAPTIVE`); filter `selectedLabels` against `question.options` and force `[]` for `NUMERIC`.

### `PRAC-008` (P2) — `PracticeSession` lacks a frozen paper snapshot
- **Location:** [schema.prisma](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/schema.prisma), [practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L1553), [practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L2101)
- **Evidence:** Unlike `Attempt` and `Duel`, `PracticeSession` stores only `questionIds: String[]`. If an admin edits or retires a question mid-session, `getSession()` silently drops it, `submitAnswer()` throws `404 Question not found`, and `completeSession()` still counts the missing ID in `skippedCount` and `maxScore` (defaulting `marks = 1`).
- **Remediation:** Store a minimal frozen snapshot (or pin `questionVersion` / exclude missing questions consistently from `totalQuestions`/`maxScore`).

### `PRAC-009` (P2) — Sampling ceiling, cross-exam mastery bleed, `library` cap & intelligence accuracy issues
- **Locations:**
  - `fetchBoundedCandidates()` ([practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L1524-L1525)): `maxSkip = Math.min(total - take, 4000)` leaves ~95% of an 80k bank permanently unsampled.
  - `browse()` ([practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L308-L320), [practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L436-L437), [practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L471)): sorts `masteryFiltered` by `examId` but aggregates **all** exams' mastery rows into the selected exam's subjects/chapters/topics/`weakTopics`. Orphan topics hardcode `accuracy: 0, masteryScore: 0`.
  - `library()` ([practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L998)): caps `total` at `5000`; `distinct: ['questionId']` on `isCorrect: false` still surfaces questions later answered correctly.
  - `exploreQuestions()`: `solutionAvailable` checks `{ solutionEn: { not: null } }` (ignores `solutionBlocks`/`solutionImageUrl` and matches empty strings).
  - `getHint()` ([practice.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/practice.service.ts#L1630)): accepts `level: 3` directly without unlocking levels 1–2 (minor).
  - `IntelligenceService.examIntelligence()`: caps `pyqSourceRows` at `5000`, mixes `accuracy` (%) with negative-marked `score/maxScore` (%), aggregates all `userMasteries` (incl. `examId: null`), and uses `Math.max` rather than sum in `recordDistribution`.
- **Remediation:** Replace `maxSkip` with full-range random offset or precomputed bucket IDs; filter `masteryFiltered` strictly to `examId === selectedExamId || examId == null`; compute orphan topic aggregates accurately; use SQL `GROUP BY`/window functions for `library` latest-answer status; use full solution presence predicate; fix `examIntelligence` normalization and `recordDistribution` aggregation.

---

## Part B — Mistakes Notebook (`NB-001`..`NB-008`)

### `NB-001` (P0) — SSRF & local file read risk in Headless Chromium PDF generation
- **Location:** [notebook-pdf.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook-pdf.service.ts#L182), [notebook-pdf.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook-pdf.service.ts#L270), [notebook-pdf.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook-pdf.service.ts#L605-L651), [notebook-pdf.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook-pdf.service.ts#L1473-L1483)
- **Evidence:**
  1. Spawns Chromium with `--no-sandbox` and `--allow-file-access-from-files` on `file://${htmlPath}` with **zero CDP `Fetch.enable` request interception / egress blocking**.
  2. Defines a weak regex-blocklist `sanitizeSafeHtml()` (line 182) instead of reusing the strict allowlist `sanitizeSafeHtml()` already present in [content-blocks.ts](file:///home/unknown/Desktop/projects/testwise/packages/shared/src/content-blocks.ts#L323). It fails to strip `<img src="file:///etc/passwd">`, `<img src="http://169.254.169.254/...">`, `<svg><image href=...>`, CSS `@import`/`url()`, `<style>`, or HTML-entity-encoded vectors.
  3. `resolveImageAsset()` `isDisallowedHost()` omits IPv6-mapped IPv4 (`[::ffff:169.254.169.254]`, `[::ffff:127.0.0.1]`), allows `fetch()` to follow unchecked HTTP redirects (302 → metadata IP), **falls back to returning the raw `url` on fetch failure** (line 639) so Chromium fetches it unfiltered, and validates `data:image/svg+xml` via a weak regex that misses `<foreignObject>`/`<use>`.
- **Impact:** Any malicious/compromised question HTML block, SVG, or `notebook.config.logoUrl` can trigger SSRF (cloud metadata `169.254.169.254`, internal Redis/Postgres/LiveKit HTTP services) or read local VM files into the returned PDF.
- **Remediation:** Reuse `@testwise/shared`'s allowlist `sanitizeSafeHtml()`; inline KaTeX fonts as `data:` URIs or allow only the KaTeX font dir via CDP `Fetch.enable` while calling `Fetch.failRequest` on all other `http://`, `https://`, and `file://` URLs; remove `--allow-file-access-from-files`; resolve DNS and reject private/link-local/IPv6-mapped IP ranges with `redirect: 'manual'`; never return raw external URLs on fetch failure; disallow SVG data URIs or rasterize safely.

### `NB-002` (P1) — Unbounded Headless Chromium spawning allows OOM / CPU DoS
- **Location:** [notebook-pdf.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook-pdf.service.ts#L1473), [notebook.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook.controller.ts#L166)
- **Evidence:** `POST /v1/notebook/export/pdf` uses `@Throttle({ limit: 10, ttl: 60_000 })` per user and spawns a fresh Chromium process per request with **no global concurrency semaphore or queue**. (Note: `hardTimeout` of 30s and `SIGKILL` cleanup in `finally` are properly implemented.)
- **Impact:** A handful of concurrent exports (10 from a single user, or dozens across users) exhausts CPU/RAM on the 24 GB Oracle VM and starves API containers.
- **Remediation:** Add a process-level (or Redis-backed) concurrency semaphore (e.g., max `2` concurrent Chromium renders per container with short queue timeout, falling back to PDFKit or `503 Retry-After`) and consider a warm pooled browser context.

### `NB-003` (P1) — Active `EXAM` `PracticeSession` answer key leak via Notebook sync & manual save
- **Location:** [notebook.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook.service.ts#L324-L400), [notebook.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook.service.ts#L968-L1035)
- **Evidence:** `getBlockedAttemptQuestionIds()` inspects only `Attempt` (`IN_PROGRESS` or unreleased tournament/`NEVER`). `syncUserNotebook()` queries `practiceAnswer.findMany({ where: { userId, isCorrect: false } })` with no `session` filter.
- **Impact:** A student taking a timed `EXAM` `PracticeSession` can immediately read the answer key and explanation for any wrong (or manually saved) question via `GET /v1/notebook` or `POST /v1/notebook/entries`.
- **Remediation:** Extend `getBlockedAttemptQuestionIds()` to include `questionIds` from `PracticeSession` where `mode: 'EXAM'` and `status: 'IN_PROGRESS'`, and exclude those sessions in `syncUserNotebook()` (matching `PRAC-001`).

### `NB-004` (P1) — `appendMissingOccurrences()` corrupts `wrongCount` on races & hides resurfaced mistakes on dismissed entries
- **Location:** [notebook-sync.helper.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook-sync.helper.ts#L310-L380)
- **Evidence:**
  1. When a student gets a question wrong again after calling `deleteEntry()` (which sets `dismissedAt`), `appendMissingOccurrences()` neither skips the entry nor clears `dismissedAt` — it silently increments `wrongCount` on a permanently hidden row that never reappears.
  2. Line 345 increments `wrongCount: Math.max(existing.wrongCount + newWrong.length, totalWrongOccs)` even when `createMany(..., skipDuplicates: true)` returned fewer inserted rows due to a concurrent sync (double-counting `wrongCount`).
  3. `upsertNotebookMistakeBatch()` catches *all* errors on `notebookEntry.create` (not just `P2002`) and executes serial per-question DB writes (N+1).
- **Remediation:** Explicitly define policy for new wrong attempts on dismissed entries (recommended: clear `dismissedAt: null` and reset status to `UNRESOLVED` if `maxNewWrongAt > dismissedAt`); derive `wrongCount` from actual count of wrong `NotebookOccurrence` rows (or only increment by inserted rows); catch only `P2002` and batch operations.

### `NB-005` (P2) — Heavy sync-on-read, unbounded summary load & `take: 400` backfill cap
- **Location:** [notebook.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook.service.ts#L380), [notebook.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook.service.ts#L397), [notebook.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook.service.ts#L446), [notebook.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook.service.ts#L904-L920)
- **Evidence:** Both `GET /v1/notebook` (unless `sync=false`) and `GET /v1/notebook/summary` run full `syncUserNotebook()` + `getBlockedAttemptQuestionIds()` (loads full `test.questions` arrays) + `buildSummaryMetadata()` (loads **all** `NotebookEntry` rows and `occurrences` with no limit) on every request. Historical backfill is capped at the newest `400` wrong answers per source (`300` bookmarks).
- **Impact:** Slow p95 latency and high DB load for active learners with hundreds/thousands of mistakes; older mistakes beyond row 400 are never synced if not captured incrementally.
- **Remediation:** Trigger incremental sync on write events (submit/finish/bookmark) with a rate-limited/timestamped cursor (`lastSyncedAt`) rather than on every `GET`; aggregate summary facets with SQL `GROUP BY` instead of loading every row and occurrence into Node.

### `NB-006` (P2) — `patchEntry()` mutates before checking dismissed/blocked; `reattemptEntry()` lacks transaction
- **Location:** [notebook.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook.service.ts#L996-L1020), [notebook.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook.service.ts#L1117-L1158), [notebook.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook.service.ts#L1159-L1275)
- **Evidence:**
  - `patchEntry()` updates DB rows without checking `dismissedAt` or `blockedQuestionIds` first, then calls `getEntry()` which throws `404` *after* the mutation committed.
  - `reattemptEntry()` executes `notebookEntry.update`, `notebookOccurrence.create`, and `userTopicMastery.upsert` outside `$transaction` (partial state on error) and hardcodes `timeSpentSec: q.expectedTimeSec ?? 30` into SM-2 mastery (skewing speed/ease stats).
  - `createManualEntry()` checks only `playerAId`/`playerBId` (omitting `participants`) when verifying `seenDuel` exposure for team duels.
- **Remediation:** Guard `dismissedAt` and `blockedQuestionIds` before mutating in `patchEntry()`; wrap `reattemptEntry()` writes in `$transaction` and accept bounded client `timeSpentSec` (or exclude reattempt timing from speed averages); reuse `isMyDuelAnswer` / `participants` check in `createManualEntry()`.

### `NB-007` (P2) — Legacy `AttemptsService.mistakes()` ignores dismissed Notebook entries
- **Location:** [student.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/student.controller.ts#L206-L207), [attempts.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/attempts/attempts.service.ts#L1002-L1112), [pet.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/pet/pet.service.ts#L1311)
- **Evidence:** `AttemptsService.mistakes()` is still live on `StudentController` and called by `PetService`; it fetches wrong `attemptAnswer` (`take: 100`) and `duelAnswer` (`take: 50`) directly without excluding dismissed `NotebookEntry` rows (`dismissedAt IS NOT NULL`).
- **Impact:** Users who dismiss mistakes in the Notebook still see them returned by the legacy endpoint and Pet hints.
- **Remediation:** Filter out `questionId` values with `dismissedAt IS NOT NULL` in `AttemptsService.mistakes()`, or delegate to `NotebookService`.

### `NB-008` (P2) — Notebook search uses unindexed `ILIKE` across 6 joined columns
- **Location:** [notebook.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notebook/notebook.service.ts#L170-L185)
- **Evidence:** `buildNotebookEntryWhere()` runs `contains` (`ILIKE '%term%'`) across `personalNote`, `customSection`, `tags`, `question.textEn`, `question.textHi`, and `question.refId` instead of leveraging `Question_textEn_fts_idx`.
- **Impact:** Slow sequential scans when users search across large notebooks against an 80k question bank.
- **Remediation:** Use the GIN FTS index for English `question.textEn` matching (combined with `userId` filter on `NotebookEntry`) or add a trigram index (`pg_trgm`) if substring matching on notes/Hindi is required.
