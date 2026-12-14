# Question Analytics, Calibration & Telemetry

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty — uncommitted difficulty calibration columns (`schema.prisma:515-524`), `computeEmpiricalQuestionStats`, `QuestionsService.analytics`, and `apps/admin/src/pages/QuestionAnalytics.tsx`.

---

## 1. Scope & Investigation Methodology

Audits empirical question difficulty calibration, timing metrics (`expectedTimeSec` vs `avgTimeSec`), mistake categorization, student topic mastery analytics, and Admin Analytics reporting across backend services, frontend charts/tables, and live local PostgreSQL rows.

## 2. Source Files Inspected

- `apps/api/prisma/schema.prisma` (515–524, 843–939)
- `apps/api/src/practice/intelligence.service.ts` (191–234, 355–399, 538–929)
- `apps/api/src/practice/practice.service.ts` (1845–1855, 2055–2115)
- `apps/api/src/attempts/attempts.service.ts` (517–570, 751–806)
- `apps/api/src/questions/questions.service.ts` (834–938)
- `apps/admin/src/pages/QuestionAnalytics.tsx` (1–710)
- `apps/mobile/src/app/analysis.tsx` (1–112)
- Local Postgres `Question` telemetry & `Attempt` / `PracticeSession` counts

## 3. Actual Implementation Description

| Telemetry Pipeline | Status Tag | Confidence | Observed Reality |
| --- | --- | --- | --- |
| **Calibration Columns (`Question`)** | `IMPLEMENTED_AND_RUNTIME_VERIFIED` | `HIGH` | `sourceDifficulty`, `estimatedDifficulty`, `empiricalDifficulty`, `difficultyConfidence`, `difficultySampleSize`, `expectedTimeSec`, `avgTimeSec`, `empiricalAccuracy`, `attemptCount` |
| **Practice Empirical Stats Updater** | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` | `computeEmpiricalQuestionStats()` updates `Question` on `PracticeService` submit / `EXAM` complete (`0` DB runs so far) |
| **Mock / Tournament Attempts Calibration Writeback** | `NOT_IMPLEMENTED` (**Divergence vs `PROGRESS.json` `F-12`**) | `HIGH` | `AttemptsService.submit` (`517-570`) NEVER updates `Question` telemetry (`attemptCount > 0 = 0` despite `7,815` DB attempts!) (**QB-007**) |
| **Admin Question Analytics API & UI** | `IMPLEMENTED_SOURCE_VERIFIED` (empty dataset locally) | `HIGH` | `GET /v1/admin/questions/analytics` & `QuestionAnalytics.tsx` query `attemptCount > 0` (`0` rows locally) |
| **Mistake Intelligence Heuristic** | `IMPLEMENTED_AND_TEST_VERIFIED` (`BACKEND_ONLY`) | `HIGH` | `classifyMistake` (`CONCEPTUAL`, `CALCULATION`, `MISREADING`, `GUESS`, `TIME_PRESSURE`) runs in Practice API only |
| **Mobile Analytics (`/analysis`)** | `IMPLEMENTED_SOURCE_VERIFIED` (legacy) | `HIGH` | Reads `/v1/me/analytics` (`AttemptAnswer` subject accuracy & test score trend only) |

## 4. Detailed Functionality

### 4.1 Three-Tier Difficulty & Timing Model (`schema.prisma:515-524`)
- `sourceDifficulty`: Raw label parsed from source metadata (`canonical_syllabus.py:1892-1899` — defaulted/null on `~59k` source rows).
- `estimatedDifficulty`: Optional AI estimate from `AiEnrichmentService.generateRichSolution`.
- `empiricalDifficulty` + `difficultyConfidence` + `difficultySampleSize`: Computed dynamically by `computeEmpiricalQuestionStats` (`intelligence.service.ts:355-398`):
  - Increments `attemptCount` on every graded non-skipped Practice answer.
  - Updates running `empiricalAccuracy` (`0–100`, rounded to 2 decimals) and weighted `avgTimeSec` (when `timeSpentSec > 0`).
  - Once `attemptCount >= 20`, activates empirical calibration (`empiricalAccuracy >= 75` -> `'EASY'`, `>= 45` -> `'MEDIUM'`, else `'HARD'`) with `difficultyConfidence = min(0.99, attemptCount / 100)`.
- `expectedTimeSec`: Expected solving time populated on all `80,126` v5 imported questions (`canonical_syllabus.py:1900-1908` based on exam & type).

### 4.2 Mistake Intelligence Classifier (`intelligence.service.ts:191-233`)
When `PracticeService` grades `isCorrect === false` without an explicit client category:
1. `timeSpentSec > max(10, expectedTimeSec ?? 60) * 1.5` -> `TIME_PRESSURE`
2. `0 < timeSpentSec < 10` -> `MISREADING`
3. For `NUMERIC` answers matching sign-flip (`given === -target`), `0.01x/0.1x/10x/100x/1000x` decimal/unit shift (±5%), or within `max(2, |target| * 0.25)` rounding delta -> `CALCULATION`
4. Fallback -> `CONCEPTUAL`. (`GUESS` must be supplied explicitly or mapped via client selection.)

### 4.3 Admin Analytics Endpoint (`QuestionsService.analytics`, `questions.service.ts:835-938`)
Returns 5 datasets filtered by optional `examId` (via `Question` + `QuestionClassification`), `subjectId`, `minAttempts`, and `limit` (capped `1..100`):
- `topAttempted`: `attemptCount > 0` ordered by `attemptCount DESC`
- `hardest`: `attemptCount >= minAttempts`, sorted `empiricalAccuracy ASC, avgTimeSec DESC`
- `lowestAccuracy`: `attemptCount >= minAttempts`, sorted `empiricalAccuracy ASC, attemptCount DESC`
- `bySubject` & `byChapter`: raw SQL aggregations over `WHERE q."attemptCount" > 0` (`LIMIT 50`).
Rendered cleanly in `apps/admin/src/pages/QuestionAnalytics.tsx` (summary strip, sortable ledger tables, and chapter bars).

## 5. Data Flow & Control Flow

```mermaid
flowchart LR
  ATT["AttemptsService.submit()\n(7,815 Attempt rows in DB)"] -. "GAP QB-007:\nDoes NOT update Question stats" .-> QST["Question Empirical Columns\n(attemptCount, avgTimeSec, empiricalAccuracy)"]
  PRC["PracticeService.submitAnswer() / completeSession()\n(0 PracticeSession rows in DB)"] --> CALC["computeEmpiricalQuestionStats()"] --> QST
  QST --> ADM["GET /v1/admin/questions/analytics\n-> QuestionAnalytics.tsx (0 rows today)"]
  ATT --> LEG["AttemptsService.analytics()\n-> Mobile /analysis"]
```

## 6. Edge Cases & Known Limitations

1. **Zero Populated Telemetry in Local DB (`QB-007`):** Despite `7,815` completed test `Attempt`s in Postgres, `attemptCount > 0` is **`0`** across all `83,420` `Question` rows because `AttemptsService.submit` (`attempts.service.ts:517-570`) never writes `attemptCount`/`empiricalAccuracy`/`avgTimeSec` back to `Question` (contradicting `PROGRESS.json` `F-12`).
2. **Admin `bySubject` / `byChapter` SQL Scope Bug:** Notice in `questions.service.ts:881-935`, `topAttempted`, `hardest`, and `lowestAccuracy` apply `scopeWhere` (`opts.examId`, `opts.subjectId`), whereas the two raw SQL queries (`bySubject` at `892-905` and `byChapter` at `919-933`) ignore `opts.examId` and `opts.subjectId` filters completely!
3. **Zero Student Practice & Mastery Usage:** Because `apps/mobile` Wave 8 practice screens do not exist yet, `PracticeSession` (`0`) and `UserTopicMastery` (`0`) contain zero live rows.

## 7. Verification Status

- `computeEmpiricalQuestionStats`, `classifyMistake`, and `examIntelligence` tested in `practice.spec.ts` (passed).
- `QuestionAnalytics.tsx` passes TypeScript typecheck (`ADMIN_TYPECHECK_OK`).
- Verified `attemptCount > 0 = 0` directly against local Postgres (`localhost:5433`).

## 8. Related Documents

- [ROADMAP-MAPPINGS.md](./ROADMAP-MAPPINGS.md)
- [ANSWER-AND-GRADING-ENGINE.md](./ANSWER-AND-GRADING-ENGINE.md)
- [QUESTION-BANK-INTEGRATION-MATRIX.md](./QUESTION-BANK-INTEGRATION-MATRIX.md)
