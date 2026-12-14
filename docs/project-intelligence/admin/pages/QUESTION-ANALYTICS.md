# Admin Page: Question Analytics (`QuestionAnalyticsPage`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present)
- **Route(s):** `/questions/analytics` ([`apps/admin/src/main.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/main.tsx))
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

## Scope & Investigation Methodology

Line-by-line inspection of all 710 lines of [`QuestionAnalytics.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionAnalytics.tsx), [`questionBankApi.analytics`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/lib/question-bank.ts#L813-L855), and [`AdminQuestionsController.analytics`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.controller.ts#L303-L319).

## Source Files Inspected

| File | Total Lines | Inspected Ranges | Symbols Covered |
| --- | --- | --- | --- |
| [`apps/admin/src/pages/QuestionAnalytics.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionAnalytics.tsx) | 710 | 1-400, 401-710 | `QuestionAnalyticsPage`, `SortableLedgerTable`, `buildQuestionPerformanceColumns` |
| [`apps/admin/src/lib/question-bank.ts`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/lib/question-bank.ts) | 1,023 | 551-1023 | `QuestionAnalyticsDto`, `questionBankApi.analytics` |
| [`apps/api/src/questions/questions.controller.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.controller.ts) | 528 | 300-325 | `AdminQuestionsController.analytics` |

## Actual Implementation & Detailed Functionality

### Permissions & API Mapping
- **Access:** Read-only page gated by `content.read` (`Permission.CONTENT_READ`) on `GET /v1/admin/questions/analytics` ([`questions.controller.ts:303-319`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.controller.ts#L303-L319)).
- **Header Actions:** `Refresh` button (`analyticsQuery.refetch()`) and `Question Bank` link (`/questions`).

### Controls & Filtering
([`QuestionAnalytics.tsx:354-388,529-579`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionAnalytics.tsx#L529-L579))
1. **Exam (`examId`):** Dropdown populated from `useTaxonomyTree()`. Notice helper caption at [`QuestionAnalytics.tsx:574-578`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionAnalytics.tsx#L574-L578): `examId` filters the question leaderboards (`topAttempted`, `hardest`, `lowestAccuracy`), whereas `bySubject` and `byChapter` aggregates reflect all exams (subject filtering on `bySubject`/`byChapter` happens client-side at [`QuestionAnalytics.tsx:379-387`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionAnalytics.tsx#L379-L387)).
2. **Subject (`subjectId`):** Dropdown populated from `useTaxonomyTree()`.
3. **Min attempts per question (`minAttempts`):** `DraftNumberInput` integer `>= 1` (default `1`).
4. **Question leaderboard limit (`limit`):** `DraftNumberInput` integer clamped `5..100` (default `20`).
5. **Difficulty Ranking Mode Tab (`difficultyMode`):** Switches between `'hardest'` (`data.hardest`) and `'lowest'` (`data.lowestAccuracy`) inside the fourth ledger section ([`QuestionAnalytics.tsx:684-692`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionAnalytics.tsx#L684-L692)).

### Telemetry Strip & 4 Sortable Ledger Tables
- **Telemetry Summary Strip** ([`QuestionAnalytics.tsx:582-611`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionAnalytics.tsx#L582-L611)): `Subjects with Attempts`, `Chapters with Attempts`, `Total Subject Attempts` (sum of `subjectRows.totalAttempts`), and `Hardest Questions (>=N attempts)`.
- **SortableLedgerTable** ([`QuestionAnalytics.tsx:58-210`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionAnalytics.tsx#L58-L210)): Client-side accessible table sorting (`aria-sort`, `tw-sr-status` live announcement) across 4 sections:
  1. **Subject Performance** (`bySubject`): Subject, Questions w/ Attempts, Total Attempts, Avg Accuracy, Avg Solving Time (default sort: `avgAccuracy` ascending).
  2. **Chapter Performance** (`byChapter`): Chapter, Subject (resolved via `subjectNameById`), Questions, Total Attempts, Avg Accuracy, Avg Solving Time.
  3. **Most Attempted Questions** (`topAttempted`): `refId` linking to `/questions/:id` + `<MathText />` snippet, Subject/Chapter/Topic, **Assigned vs Empirical Difficulty** (shows `Drift` amber badge when `empiricalDifficulty !== difficulty`, or `Calibrating` when null, plus `difficultySampleSize`), Attempts, Avg Accuracy (red `<45%`, green `>=75%`), **Expected vs Avg Time** (computes delta `avgTimeSec - expectedTimeSec` with `slower`/`faster` highlights).
  4. **Lowest Accuracy & Hardest Questions** (`hardest` / `lowestAccuracy`): Shares `buildQuestionPerformanceColumns()`.

## Verification Status
- `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`).
- **Note on Backend Calculation:** Exact aggregation query details live inside `QuestionsService.analytics` (inspected separately with `QuestionsService`).

## Related Documents
- [`pages/QUESTIONS.md`](./QUESTIONS.md)
- [`pages/QUESTION-EDITOR.md`](./QUESTION-EDITOR.md)
- [`CONTENT-MANAGEMENT.md`](../CONTENT-MANAGEMENT.md)
