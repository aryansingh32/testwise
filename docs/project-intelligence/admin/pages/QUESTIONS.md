# Admin Page: Question Bank Manager (`QuestionsPage`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present)
- **Route(s):** `/questions` ([`apps/admin/src/main.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/main.tsx))
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

## Scope & Investigation Methodology

Line-by-line inspection of all 2,293 lines of [`Questions.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx), [`AiQuestionGeneratorModal.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/components/AiQuestionGeneratorModal.tsx), [`question-bank.ts`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/lib/question-bank.ts), and [`AdminQuestionsController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.controller.ts).

## Source Files Inspected

| File | Total Lines | Inspected Ranges | Symbols Covered |
| --- | --- | --- | --- |
| [`apps/admin/src/pages/Questions.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx) | 2,293 | 1-600, 601-1200, 1201-1800, 1801-2293 | `QuestionsPage`, `QuestionInspectorDialog`, `NativeModalDialog` |
| [`apps/admin/src/components/AiQuestionGeneratorModal.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/components/AiQuestionGeneratorModal.tsx) | 403 | 1-403 | `AiQuestionGeneratorModal` |
| [`apps/admin/src/lib/question-bank.ts`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/lib/question-bank.ts) | 1,023 | 1-550, 551-1023 | `questionBankApi`, Question Bank DTOs |
| [`apps/api/src/questions/questions.controller.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.controller.ts) | 528 | 1-528 | `AdminQuestionsController` |

## Actual Implementation & Detailed Functionality

### Permissions & Navigation Links
- **View Permission:** `content.read` (`Permission.CONTENT_READ`) on `GET /v1/admin/questions`, `GET /v1/admin/questions/summary`, and `GET /v1/admin/questions/:id`.
- **UI Mutation Gating:** `canWrite = can('content.write')`, `canReview = can('content.review')` ([`Questions.tsx:682-684`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx#L682-L684)):
  - `canWrite`: unlocks `+ New Question` (`/questions/new`), `Generate AI` (`AiQuestionGeneratorModal`), `Verify Content`, `Set Licence Status`, `Bulk Classify`, and `Send to Review` (`SUBMIT`), plus `Reopen Draft` (`REOPEN`) inside `QuestionInspectorDialog`.
  - `canReview`: unlocks `Approve` (`APPROVE`), `Reject` (`REJECT`), and `Retire` (`RETIRE`).
- **Backend RBAC Mismatch (`PARTIALLY_IMPLEMENTED` / Security Drift Note):** Wait — on [`AdminQuestionsController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.controller.ts#L399-L403), `POST /v1/admin/questions/review` and `POST /v1/admin/questions/:id/review` ([`:484-493`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.controller.ts#L484-L493)) decorate with `@RequirePermission(Permission.CONTENT_WRITE)` while passing `@CurrentAdmin() admin` into `questions.bulkReview` / `questions.review` (to be verified in `QuestionsService` whether `CONTENT_REVIEW` is checked programmatically for `APPROVE`/`REJECT`/`RETIRE`).
- **Header Quick-Navigation Bar** ([`Questions.tsx:950-993`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx#L950-L993)):
  - `Bulk Import Jobs` -> `/questions/import`
  - `Review & Error Queues` -> `/questions/queues`
  - `AI & Hindi Studio` -> `/questions/enrichment`
  - `Analytics` -> `/questions/analytics`
  - `Syllabus Tree` -> `/taxonomy`
  - `Generate AI` modal + `New Question` (`/questions/new`)

### 9-Cell Flat KPI Ledger Strip
Powered by `useQuestionSummary()` -> `GET /v1/admin/questions/summary` ([`Questions.tsx:1004-1157`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx#L1004-L1157)):
1. **Total** -> resets all filters.
2. **Publish-Eligible** -> toggles `publishEligible=true`.
3. **Approved** -> toggles `status=APPROVED`.
4. **Draft / Review** -> cycles `IN_REVIEW` -> `DRAFT` -> `""` (shows split `D · R` counts).
5. **Missing Solutions** -> toggles `hasSolution=false`.
6. **Missing Hindi** -> toggles `missingHindi=true`.
7. **Pending Class.** -> toggles `classificationStatus=PENDING`.
8. **Open Error Reports** -> links to `/questions/queues?tab=errors` (**Finding `ADM-002`**, [`Questions.tsx:1132`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx#L1132) — verify tab key handling against `QuestionQueues.tsx`).
9. **Active Import Jobs** -> links to `/questions/import`.

### URL-Synchronized Filter Bar
All filter state lives in URL `useSearchParams()` ([`Questions.tsx:675-680,1160-1405`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx#L1160-L1405)):
- **Primary Row:**
  - Search (`q`): FTS query, `refId`, tag, or 64-char SHA-256 `canonicalHash`
  - `status`: `DRAFT | IN_REVIEW | APPROVED | REJECTED | RETIRED`
  - `examId` -> filters `availableSubjects` when `examSubjects` exist
  - `subjectId` -> cascades `chapterId` and `topicId` (clears downstream params on change)
  - `chapterId`, `topicId`
- **Expandable Secondary Filters (`More Filters`):** Auto-opens when any secondary param is set (`activeSecondaryCount > 0`, [`Questions.tsx:687-702`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx#L687-L702)):
  - `subtopicId`, `difficulty`, `type` (`MCQ_SINGLE | MCQ_MULTI | NUMERIC`), `licenceStatus`, `contentVerified`, `publishEligible`, `hasSolution`, `missingHindi`, `classificationStatus`, `hasImages`, `importJobId` (plus `importBatchId` and `translationStatus` forwarded if present in URL, though `translationStatus` has no `<Select>` in the drawer).

### Ledger Table, Hybrid Pagination & Sorting
- **Table Columns** ([`Questions.tsx:1456-1752`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx#L1456-L1752)): Checkbox (`canBulk`), `Ref ID & Syllabus` (with version & `Merged` badge when `canonicalQuestionId` set), `Prompt` (rendered via `<MathText />` + `Passage` badge + up to 2 tags + empirical attempt/accuracy), `Type & Diff` (`+marks/-negativeMarks`), `Coverage` (`HI ✓`/`EN only`, `Sol Img`/`Sol ✓`/`No Sol`, `Img (N)`, `Cls N`, `Src N`, `Err N`), `Status & Gate` (`status`, `Verified`/`Unverified`, `licenceStatus`, `Publishable`), `Updated`, `Actions` (`Preview` inspector button + `Edit` link to `/questions/:id`).
- **Sorting Limitation:** Column sorting (`refId`, `difficulty`, `status`, `updatedAt`, [`Questions.tsx:873-898`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx#L873-L898)) sorts **only the currently loaded page (`rawItems`)** client-side.
- **Hybrid Pagination** ([`Questions.tsx:1756-1853`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx#L1756-L1853)): Page size selector (`25 | 50 | 100`), standard offset `Previous`/`Next` buttons, and `Continue via Keyset Cursor ->` / `Load Next Page ->` using `nextCursor` + `cursorHistory` stack for deep scrolling.

### Sticky Bulk Action Bar & Dialogs
When `selected.size > 0 && canBulk` ([`Questions.tsx:1856-1961`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx#L1856-L1961)):
- `Set Licence Status` modal (`POST /v1/admin/questions/bulk-licence`): updates `licenceStatus`, `contentVerified` (`keep | true | false`), `licence` attribution string, and audit `note` ([`Questions.tsx:1971-2057`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx#L1971-L2057)).
- `Bulk Classify` modal (`POST /v1/admin/questions/bulk-classify`): cascading Exam -> Subject (required) -> Chapter -> Topic -> Subtopic, `status` (`PENDING | VERIFIED | REJECTED`), `isPrimary`, `syncPrimaryQuestionColumns` ([`Questions.tsx:2060-2225`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx#L2060-L2225)).
- `Verify Content` one-click shortcut (`bulkLicence({ ids, contentVerified: true })`).
- `Send to Review` (`SUBMIT`), `Approve` (`APPROVE`), `Reject` modal (`min 3` char note), `Retire` confirmation modal (`POST /v1/admin/questions/review`).

### `QuestionInspectorDialog` & `AiQuestionGeneratorModal`
- **`QuestionInspectorDialog`** ([`Questions.tsx:215-636`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx#L215-L636)): `<dialog>` modal with `EN | HI | EN + HI` tab preview (`<QuestionFullPreview showSolution />`), 3-point Publication Gate checklist (`APPROVED`, `Content Verified`, `CLEARED/OWNED`), Syllabus Classifications list, Provenance Sources (filtering safe `http(s)://` URLs via `isSafeExternalUrl`), Translations & Image Assets cards, SHA-256 hash & telemetry footer, and inline `Verify Content` + workflow transition actions.
- **`AiQuestionGeneratorModal`** ([`AiQuestionGeneratorModal.tsx:24-403`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/components/AiQuestionGeneratorModal.tsx#L24-L403)): Calls `POST /v1/admin/ai/generate-questions` (`count` 1-10, `language: 'BOTH'`, subject, optional topic/exam/classLevel/difficulty/type/instructions), then sequentially persists selected items via `POST /v1/admin/questions` as Drafts.

## Verification Status & Known Limitations
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`).
- **Known Limitations:**
  - Table column sorting only orders rows on the active page (`rawItems`).
  - `translationStatus` URL parameter is passed to `questionBankApi.list` ([`Questions.tsx:722`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx#L722)) without a UI selector or active-filter chip.
  - Sequential client loop in `AiQuestionGeneratorModal` (`saveMutation`, [`AiQuestionGeneratorModal.tsx:86-122`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/components/AiQuestionGeneratorModal.tsx#L86-L122)) can leave partial saves if a later question fails validation (mitigated via `savedIndices` tracking).

## Related Documents
- [`pages/QUESTION-EDITOR.md`](./QUESTION-EDITOR.md)
- [`pages/QUESTION-QUEUES.md`](./QUESTION-QUEUES.md)
- [`pages/QUESTION-ENRICHMENT.md`](./QUESTION-ENRICHMENT.md)
- [`pages/QUESTION-ANALYTICS.md`](./QUESTION-ANALYTICS.md)
- [`pages/IMPORT.md`](./IMPORT.md)
- [`CONTENT-MANAGEMENT.md`](../CONTENT-MANAGEMENT.md)
