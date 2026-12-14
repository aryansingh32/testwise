# Admin Page: Test Editor (`TestEditorPage`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present)
- **Route(s):** `/tests/new`, `/tests/:id` ([`apps/admin/src/main.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/main.tsx))
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

## Scope & Investigation Methodology

Line-by-line inspection of [`TestEditorPage`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TestEditor.tsx#L64-L299) and its nested [`QuestionPicker`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TestEditor.tsx#L301-L376) modal, [`AdminTestsController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/admin-ops.controller.ts#L44-L96), [`TestsService`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tests/tests.service.ts#L34-L239), [`AdminQuestionsController.list`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.controller.ts#L405-L456), and [`ProctorOptionsEditor`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/components/ProctorOptions.tsx).

## Source Files Inspected

| File | Total Lines | Inspected Ranges | Symbols Covered |
| --- | --- | --- | --- |
| [`apps/admin/src/pages/TestEditor.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TestEditor.tsx) | 376 | 1-376 | `TestEditorPage`, `QuestionPicker`, `Form`, `SectionState`, `POLICY_HELP` |
| [`apps/api/src/admin/admin-ops.controller.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/admin-ops.controller.ts) | 500 | 1-160 | `AdminTestsController` |
| [`apps/api/src/tests/tests.service.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tests/tests.service.ts) | 239 | 1-239 | `TestsService` (`get`, `create`, `update`, `setStatus`, `duplicate`, `remove`, `assemble`) |
| [`apps/api/src/questions/questions.controller.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.controller.ts) | 528 | 1-528 | `AdminQuestionsController.list` |

## Actual Implementation & Detailed Functionality

### Access Control & Freeze Protection
- **Write Gate (`content.write`):** Computed as `writable = can('content.write')` ([`TestEditor.tsx:72`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TestEditor.tsx#L72)). Wraps the entire form in `<fieldset disabled={locked || !writable}>` ([`TestEditor.tsx:188`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TestEditor.tsx#L188)) and hides `Duplicate`, `Save`, and `Delete` actions when `!writable`.
- **Review Gate (`content.review`):** `Publish`, `Archive`, and `Back to draft` buttons only render when `can('content.review')` ([`TestEditor.tsx:276-278`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TestEditor.tsx#L276-L278)), backed by `@RequirePermission(Permission.CONTENT_REVIEW)` on `POST /v1/admin/tests/:id/status` ([`admin-ops.controller.ts:79-83`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/admin-ops.controller.ts#L79-L83)).
- **Attempt Lock (`locked`):** `locked = !!t && t._count.attempts > 0` ([`TestEditor.tsx:101,185`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TestEditor.tsx#L101)). Disables editing and deletion when any student attempt exists; echoed server-side by `TestsService.assertEditable` throwing `409 Conflict` ([`tests.service.ts:60-65`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tests/tests.service.ts#L60-L65)).

### Form Controls & Paper Details Card
([`TestEditor.tsx:189-225`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TestEditor.tsx#L189-L225))
- **Title (EN / HI):** `titleEn` (required to enable Save), `titleHi` (`hindi` class input).
- **Kind:** `MOCK`, `SECTIONAL`, `PRACTICE`, `PREVIOUS_YEAR`, `TOURNAMENT` (default `MOCK`).
- **Exam:** Optional taxonomy exam dropdown (`Any` -> `null`).
- **Duration (minutes):** Numeric input (`min=1`, default `30`).
- **Proctoring (`proctorMode` & `ProctorOptionsEditor`):** Dropdown from `PROCTOR_MODE_INFO` (`OFF`, `LIGHT`, `STRICT`, `LIVE`), resetting `proctorOptions` to `{}` when changed ([`TestEditor.tsx:206`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TestEditor.tsx#L206)), followed by `ProctorOptionsEditor` ([`TestEditor.tsx:210`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TestEditor.tsx#L210)). Notice label clarifies `(practice attempts)` because Tournament papers can override proctoring in `TournamentEditor`.
- **Attempts allowed (practice):** `maxAttempts` (`min=1`, default `3`).
- **Answer key policy (`answerKeyPolicy`):** `ON_SUBMIT`, `AFTER_WINDOW`, `AFTER_FINAL`, `NEVER` with dynamic hint `POLICY_HELP` ([`TestEditor.tsx:57-62,212-216`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TestEditor.tsx#L57-L62)).
- **Toggles:** `shuffleQuestions`, `shuffleOptions`, `allowLanguageSwitch` (default `true`).
- **Instructions (EN / HI):** Optional textareas.

### Sections & Question Ordering Card(s)
([`TestEditor.tsx:227-268`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TestEditor.tsx#L227-L268))
- Multi-section builder with EN/HI section titles (`Add section`, `Remove section` when `sections.length > 1`).
- Per question row:
  - Question snippet rendered via `<MathText />`, `refId`, `type`, `difficulty`, plus amber warning tag if `q.status !== 'APPROVED'` ([`TestEditor.tsx:249`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TestEditor.tsx#L249)).
  - **Marks override** (`step=0.5`, empty -> `null`, inherits `q.marks`) and **Negative marks override** (`step=0.25`, `min=0`, empty -> `null`, inherits `q.negativeMarks`).
  - Reorder up/down (`moveQ`) and Remove (`X`) controls; global `totals` (`count`, `marks`) computed live in header subtitle ([`TestEditor.tsx:103-110,176`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TestEditor.tsx#L103-L110)).

### `QuestionPicker` Modal & Auto-Assemble
([`TestEditor.tsx:301-376`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TestEditor.tsx#L301-L376))
- **Search & Filters:** `q`, `examId`, `subjectId`, `topicId` (cascading from `useTaxonomy()`), `difficulty` (`EASY`, `MEDIUM`, `HARD`), hard-filtered to `status=APPROVED`, paginated 50 per page via `GET /v1/admin/questions`. Excludes `allIds` already in any section (`excludeIds`).
- **Auto-pick (`POST /v1/admin/tests/assemble`):** Admin specifies `count` (`1-200`, default `10`) and clicks `Pick`; backend `TestsService.assemble` ([`tests.service.ts:155-238`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tests/tests.service.ts#L155-L238)) queries up to 2,000 matching `APPROVED` questions (matching either primary taxonomy or non-`REJECTED` multi-exam `classifications`), runs `seededShuffle`, returns `{ available, picked }`, and adds `picked` into the modal's selection map (`picked`).

### Sidebar Actions (`Publishing` & `Used in`)
([`TestEditor.tsx:271-293`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TestEditor.tsx#L271-L293))
- **Publishing:** `Publish` -> `POST /v1/admin/tests/:id/status` (`PUBLISHED`), `Archive` (`ARCHIVED`), `Back to draft` (`DRAFT`), `Delete` (`DELETE /v1/admin/tests/:id` with `window.confirm`).
- **Duplicate:** Header button triggers `POST /v1/admin/tests/:id/duplicate` creating `${t.titleEn} (copy)` in `DRAFT` status and navigating to the clone.
- **Used in:** Lists linked `TestSeries` (`/store/series/:id`) and `Tournament` (`/tournaments/:id`) records.

## Data Flow & Control Flow

```mermaid
sequenceDiagram
  actor Admin
  participant UI as TestEditorPage
  participant API as AdminTestsController / TestsService
  participant DB as PostgreSQL (Test/TestSection/TestQuestion)

  Admin->>UI: Edit metadata & sections
  UI->>API: POST / PUT /v1/admin/tests(/:id)
  API->>API: assertEditable (_count.attempts === 0)
  API->>DB: Delete & recreate sections/questions in $transaction + AuditLog
  Admin->>UI: Open QuestionPicker -> Auto-pick N
  UI->>API: POST /v1/admin/tests/assemble
  API->>DB: Query APPROVED questions excluding excludeIds
  Admin->>UI: Click Publish (content.review)
  UI->>API: POST /v1/admin/tests/:id/status { status: "PUBLISHED" }
  API->>DB: Verify >=1 question & all status === APPROVED -> set status & publishedAt
```

## Edge Cases, Failure Handling & Findings
- **Unchecked Publication-Gate Gap (`PARTIALLY_IMPLEMENTED`, `Confidence: HIGH`):** While the Question Bank Manager defines publication-eligibility strictly as `status === 'APPROVED' && contentVerified && (licenceStatus === 'CLEARED' || licenceStatus === 'OWNED')` ([`Questions.tsx:947`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx#L947), [`question-bank.ts:857-859`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/lib/question-bank.ts#L857-L859)), `QuestionPicker` ([`TestEditor.tsx:307`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TestEditor.tsx#L307)) only passes `status: 'APPROVED'` (omitting `publishEligible=true`), and `TestsService.setStatus('PUBLISHED')` ([`tests.service.ts:115`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tests/tests.service.ts#L115)) only checks `q.question.status !== 'APPROVED'` without checking `publishEligible`, `contentVerified`, or `licenceStatus`. Similarly, `TestsService.assemble` ([`tests.service.ts:212`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tests/tests.service.ts#L212)) only filters `publishEligible` when provided, and `TestEditorPage` does not pass `publishEligible: true`.
- **Conflict Protections:** Archiving a test attached to an active tournament (`SCHEDULED | REG_OPEN | REG_CLOSED | LIVE`) throws `409 Conflict` ([`tests.service.ts:123-125`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tests/tests.service.ts#L123-L125)); deleting a test referenced by any series or tournament throws `409 Conflict` ([`tests.service.ts:148`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tests/tests.service.ts#L148)).

## Verification Status
- `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`).

## Related Documents
- [`pages/TESTS.md`](./TESTS.md)
- [`pages/QUESTIONS.md`](./QUESTIONS.md)
- [`CONTENT-MANAGEMENT.md`](../CONTENT-MANAGEMENT.md)
