# Admin Page: Question Review Queues (`QuestionQueuesPage`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present)
- **Route(s):** `/questions/queues` (optional query `?tab=verification|duplicates|reports`, [`apps/admin/src/main.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/main.tsx))
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (with deep-link defect **`ADM-002`**, `BROKEN` on `?tab=errors`)
- **Confidence:** `HIGH`

## Scope & Investigation Methodology

Line-by-line inspection of all 1,857 lines of [`QuestionQueues.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionQueues.tsx), [`AdminQuestionsController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.controller.ts), [`QuestionsService`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.service.ts), and link target in [`Questions.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx#L1131-L1144).

## Source Files Inspected

| File | Total Lines | Inspected Ranges | Symbols Covered |
| --- | --- | --- | --- |
| [`apps/admin/src/pages/QuestionQueues.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionQueues.tsx) | 1,857 | 1-500, 501-1000, 1001-1500, 1501-1857 | `QuestionQueuesPage`, `VerificationQueueTab`, `DuplicatesTab`, `ReportsTab`, `NativeQueueDialog`, `parseQueueTab` |
| [`apps/admin/src/pages/Questions.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx) | 2,293 | 1125-1150 | Open Error Reports deep-link (`ADM-002`) |
| [`apps/api/src/questions/questions.controller.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.controller.ts) | 528 | 275-495 | `summary`, `duplicates`, `mergeDuplicates`, `resolveDuplicates`, `listErrorReports`, `resolveErrorReport`, `review` |
| [`apps/api/src/questions/questions.service.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.service.ts) | 1,732 | 535-835, 1315-1382, 1663-1701 | `summary`, `duplicates`, `mergeDuplicates`, `resolveDuplicates`, `listErrorReports`, `resolveErrorReport`, `review` |

## Actual Implementation & Detailed Functionality

### Page Shell, Backlog Summary & Tab Routing
- **Permissions:** Requires `content.read` to view; mutating buttons inside tabs check `can('content.write')` or `can('content.review')`.
- **Live Queue Backlog Summary Strip** ([`QuestionQueues.tsx:1780-1824`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionQueues.tsx#L1780-L1824)): Powered by `useQuestionSummary()` (`GET /v1/admin/questions/summary`):
  - `In Review` (`byStatus.IN_REVIEW`)
  - `Drafts` (`byStatus.DRAFT`)
  - `Unverified Content` (`Math.max(0, total - contentVerified)`)
  - `Open Error Reports` (`openErrorReports` — includes `OPEN` + `TRIAGED` server-side at [`questions.service.ts:564`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.service.ts#L564))
  - `Publish-Eligible` (`publishEligible / total`)
- **Tab Bar (`?tab=`)** ([`QuestionQueues.tsx:62,86-89,1841-1854`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionQueues.tsx#L86-L89)): Supports `verification` (default), `duplicates`, and `reports`.

### Tab 1: Verification Queue (`VerificationQueueTab`)
([`QuestionQueues.tsx:189-795`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionQueues.tsx#L189-L795))
- **Master-Detail Split Layout:** Left ledger (`pageSize = 20`) + right inline verification inspector that auto-selects the first row when loaded.
- **Filters:** `q` (SearchBar), `status` (defaults to `IN_REVIEW`; options `IN_REVIEW | DRAFT | "" | REJECTED | APPROVED`), `examId`, `subjectId`, `hasImages`, `unverifiedOnly` toggle (defaults to `true`, sending `contentVerified=false`), plus `Refresh queue`.
- **Inline Inspector Features:**
  - Header badges (`status`, `contentVerified`, `licenceStatus`, `publishEligible`, `type`, `difficulty`) + `Open Editor` link (`/questions/:id`).
  - **One-click actions:**
    - `Verify Content` / `Mark Unverified` (`POST /v1/admin/questions/bulk-licence` with `ids: [detail.id]`, gated by `content.write`).
    - `Send to Review` (`SUBMIT` when `DRAFT` or `REJECTED`, `content.write`).
    - `Approve` (`APPROVE` when `DRAFT` or `IN_REVIEW`, `content.review`) — backend `QuestionsService.review` enforces both `hasPermission(admin.role, 'content.review')` and four-eyes segregation of duties (`q.createdById !== admin.id`, super admins exempt) ([`questions.service.ts:1675-1679`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.service.ts#L1675-L1679)).
    - `Reject` (`REJECT` when `IN_REVIEW`, requires note >= 3 chars, `content.review`).
  - `EN | HI | EN + HI` tab preview (`<QuestionFullPreview showSolution />`), `AnswerSpec & Grading Metadata` (`formatAnswerSpecSummary`), `Classifications`, and `Media Assets` (`sha256`, dimensions, byte size, verification `status`).

### Tab 2: Duplicates & Canonical Mapping (`DuplicatesTab`)
([`QuestionQueues.tsx:797-1309`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionQueues.tsx#L797-L1309))
- **Mode Switcher:** `all`, `hash` (Canonical Hash Clusters), `multisource` (Multi-Source Canonicals) + cluster `pageSize` (`10 | 20 | 50`) calling `GET /v1/admin/questions/duplicates`.
- **Canonical Hash Clusters:** Renders grouped `Question` cards sharing non-null `canonicalHash` (excluding `RETIRED` and already-merged rows). Admins can:
  - Lazy-load full options & solution per cluster card (`Load full options & solution` -> `questionBankApi.getById`).
  - Select radio `Canonical target`.
  - `Merge (N) into Canonical` (`POST /v1/admin/questions/duplicates/merge`): moves unique `QuestionSource` and non-duplicate `QuestionClassification` rows onto `canonicalId`, sets `canonicalQuestionId` on duplicates, and optionally sets `status = RETIRED` & `publishEligible = false` (`retireDuplicates`, default `true`) ([`questions.service.ts:724-793`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.service.ts#L724-L793)).
  - `Mark Distinct` (`POST /v1/admin/questions/duplicates/resolve` `{ action: 'MARK_DISTINCT', questionIds }`): clears `canonicalHash` and `canonicalQuestionId` ([`questions.service.ts:818-824`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.service.ts#L818-L824)).
- **Multi-Source Canonical Questions:** Displays canonical rows linked to >1 `QuestionSource` with an inline provenance table (`Exam`, `Year / Shift`, `Paper`, `Source ID`, `Dataset`).

### Tab 3: Student Error Reports (`ReportsTab`)
([`QuestionQueues.tsx:1311-1739`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionQueues.tsx#L1311-L1739))
- **Filters:** Search `q`, `status` (defaults to `OPEN`; options `OPEN | TRIAGED | FIXED | DISMISSED | ""`), `reasonCode` with `<datalist>` suggestions (`WRONG_ANSWER`, `TYPO`, `UNCLEAR_QUESTION`, `MISSING_DIAGRAM`, `TRANSLATION_ERROR`, `OUT_OF_SYLLABUS`). Calls `GET /v1/admin/questions/error-reports`.
- **Master-Detail Split:** Left report table (`pageSize = 20`) + right detail panel showing student attribution, `Student Comment`, existing `Resolution note`, quick buttons when `OPEN` (`Mark Triaged`, `Mark Fixed…`, `Dismiss…`), `Edit Question` link, `Resolve / Update` modal (`POST /v1/admin/questions/error-reports/:reportId/resolve`, requires `content.write`), and embedded `<QuestionFullPreview lang="both" showSolution />`.
- **Backend Resolution Semantics** ([`questions.service.ts:1356-1381`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.service.ts#L1356-L1381)): Setting `status` to `FIXED` or `DISMISSED` stamps `resolvedById` and `resolvedAt`, logging `question_error_report.resolve` in `AuditLog`.

## Confirmed Findings & Defects
- **`ADM-002` (`BROKEN`, `Confidence: HIGH`):** Deep-link mismatch from Question Bank KPI strip. [`Questions.tsx:1132`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx#L1132) links the `Open Error Reports` KPI tile to `/questions/queues?tab=errors`, whereas `parseQueueTab` in [`QuestionQueues.tsx:86-89`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionQueues.tsx#L86-L89) only recognizes `'duplicates'` and `'reports'`, causing `?tab=errors` to silently fall back to `'verification'`.

## Verification Status
- `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`) across all three tabs (`verification`, `duplicates`, `reports`); deep-link bug `ADM-002` directly verified.

## Related Documents
- [`pages/QUESTIONS.md`](./QUESTIONS.md)
- [`pages/QUESTION-ENRICHMENT.md`](./QUESTION-ENRICHMENT.md)
- [`CONTENT-MANAGEMENT.md`](../CONTENT-MANAGEMENT.md)
