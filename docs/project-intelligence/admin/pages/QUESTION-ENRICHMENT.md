# Admin Page: AI & Hindi Enrichment (`QuestionEnrichmentPage`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present)
- **Route(s):** `/questions/enrichment` (optional `?tab=ai|translations|licences`, [`apps/admin/src/main.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/main.tsx))
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

## Scope & Investigation Methodology

Line-by-line inspection of all 2,280 lines of [`QuestionEnrichment.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionEnrichment.tsx), [`AdminAiController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/ai/ai.controller.ts), [`AiService`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/ai/ai.service.ts#L1-L300), and all 1,642 lines of [`AiEnrichmentService`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/ai/ai-enrichment.service.ts).

## Source Files Inspected

| File | Total Lines | Inspected Ranges | Symbols Covered |
| --- | --- | --- | --- |
| [`apps/admin/src/pages/QuestionEnrichment.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionEnrichment.tsx) | 2,280 | 1-580, 581-1160, 1161-1740, 1741-2280 | `QuestionEnrichmentPage`, `AiEnrichmentTab`, `TranslationsManagerTab`, `LicenceGatekeeperTab`, `buildQuestionUpdateForTranslation` |
| [`apps/api/src/ai/ai.controller.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/ai/ai.controller.ts) | 447 | 1-400 | `AdminAiController` endpoints & Zod schemas |
| [`apps/api/src/ai/ai.service.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/ai/ai.service.ts) | 588 | 1-300 | `AiService.chatCompletion`, `getSettings` |
| [`apps/api/src/ai/ai-enrichment.service.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/ai/ai-enrichment.service.ts) | 1,642 | 1-500, 501-1000, 1001-1642 | `classifyQuestion`, `generateRichSolution`, `compareIndependentAnswer`, `translateQuestionToHindi`, `verifyMathSegmentsPreserved`, `getTranslationQueue`, `reviewTranslation`, `linkSimilarQuestions` |

## Actual Implementation & Detailed Functionality

### Page Shell, Metrics & RBAC
- **Backlog Metrics Strip** ([`QuestionEnrichment.tsx:2206-2250`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionEnrichment.tsx#L2206-L2250)): Calls `useQuestionSummary()` (`GET /v1/admin/questions/summary`) to show `Pending Classifications`, `Missing Solutions`, `Missing Hindi`, `Unverified / Pending Licence`, and `Publish-Eligible`.
- **RBAC:** Page views require `content.read`. Running AI batches, saving edited translations, linking relations, and bulk licensing require `content.write`. Approving or rejecting Hindi translations (`POST /v1/admin/ai/translations/:id/review`) requires `content.review` ([`ai.controller.ts:285-293`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/ai/ai.controller.ts#L285-L293)).

### Tab 1: AI Classification & Solutions (`AiEnrichmentTab`)
([`QuestionEnrichment.tsx:128-832`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionEnrichment.tsx#L128-L832))
1. **Batch Scope & Safety Bar:** `Exam`, `Subject`, `Batch limit (1-100)` (frontend notes Solutions max 50), `Explicit Question IDs` (comma/space separated, overrides filters), and `Dry Run` toggle (default `true`). When automatic selection is used, `resolveBatchIds` calls `GET /v1/admin/questions` first ([`QuestionEnrichment.tsx:161-184`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionEnrichment.tsx#L161-L184)).
2. **AI Syllabus Classification (`POST /v1/admin/ai/classify-batch`):**
   - `onlyPendingClassify` toggle (default `true`).
   - Backend [`AiEnrichmentService.classifyQuestion`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/ai/ai-enrichment.service.ts#L293-L506) **never overwrites** an existing `method === 'HUMAN' && status === 'VERIFIED'` classification (returns `status: 'PRESERVED_HUMAN'`).
   - Forces AI output against real DB Subject/Chapter/Topic/Subtopic IDs, assigns `VERIFIED` if `confidence >= 0.85` (else `PENDING`), and updates primary `Question` taxonomy columns only if `status === 'VERIFIED'` and no non-AI `VERIFIED` classification exists.
3. **AI Rich Solutions & Answer-Key Challenge Guard (`POST /v1/admin/ai/solutions-batch`):**
   - `overwriteExistingSolutions` toggle (default `false`).
   - Backend [`AiEnrichmentService.generateRichSolution`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/ai/ai-enrichment.service.ts#L513-L677) withholds `correctLabels`, `correctNumeric`, `answerSpec`, and `solutionEn` from the LLM prompt so the model solves independently.
   - `compareIndependentAnswer` checks agreement against `answerSpec` (via `evaluateAnswerSpec`) or `correctLabels`/`correctNumeric`. **On disagreement** (`disputed = true`, `KEY_DISPUTED`): never overwrites the supplied key; appends `'ai-key-disputed'` to `Question.tags`, prepends `[AI Key Dispute]` banner to `reviewNote`, and forces `contentVerified = false` ([`ai-enrichment.service.ts:602-617`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/ai/ai-enrichment.service.ts#L602-L617)). UI renders prominent rose discrepancy alert cards ([`QuestionEnrichment.tsx:533-593`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionEnrichment.tsx#L533-L593)).
   - On agreement: persists `solutionDetails`, `estimatedDifficulty`, `expectedTimeSec` (clamped 10-900s), `misconceptionTags`, and derives `solutionEn` from steps if blank.
4. **Curriculum Relation Linker (`POST /v1/admin/ai/link-relations/:id`):**
   - Accepts Question ID or `refId` (auto-resolves `refId` via `questionBankApi.list` search when input looks like a `refId`), `maxLinks` (1-10, default 5), and independent `relationDryRun` toggle (default `true`).
   - Evaluates up to 25 same-topic/chapter/subject canonical candidates and upserts `SIMILAR | PROGRESSIVE | PREREQUISITE | SAME_CONCEPT_DIFFERENT_PATTERN` edges ([`ai-enrichment.service.ts:1332-1486`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/ai/ai-enrichment.service.ts#L1332-L1486)).

### Tab 2: Hindi Translation Manager (`TranslationsManagerTab`)
([`QuestionEnrichment.tsx:915-1731`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionEnrichment.tsx#L915-L1731))
- **Priority Hierarchy Display & Backend Sorting (`getTranslationPriorityRank`):** Orders translation candidates into Tier 2 (`SSC_CGL_CHSL_QUESTION` / `SSC_QUESTION`), Tier 3 (`SSC_SOLUTION`), Tier 4 (`JEE_NEET_IAT`), Tier 5 (`REMAINING_EXAMS`) ([`ai-enrichment.service.ts:125-159`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/ai/ai-enrichment.service.ts#L125-L159)).
- **Queue Filters:** `status` (`""`, `AI_DRAFT`, `IN_REVIEW`, `REVIEWED`, `APPROVED`, `REJECTED`, `MISSING`), `priorityExam` (exam slug), client-side `subjectFilterId` (when set during batch run, pre-selects `missingHindi=true` IDs), `batchLimit` (1-100), `batchDryRun` toggle (default `true`).
- **Batch Translator (`POST /v1/admin/ai/translate-batch`) & Math Parity Guard:**
  - `verifyMathSegmentsPreserved` checks that `$...$` / LaTeX math segments in stem, every option, and solution match EN count & values identically; mismatches fail with `MATH_MISMATCH` (`ok: false`) ([`ai-enrichment.service.ts:990-1026`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/ai/ai-enrichment.service.ts#L990-L1026)).
  - Writes `QuestionTranslation` with `status: 'AI_DRAFT'` and `sourceHash`, leaving `Question.textHi`, `Question.status`, and `Question.contentVerified` untouched.
- **Side-by-Side Workspace & Independent Review:**
  - Shows read-only English source vs editable Hindi stem (with live `<MathText />` preview), options, solution, and reviewer note.
  - **Without edits (`!isDirty`):** `Approve Hindi` / `Reject Hindi` calls `POST /v1/admin/ai/translations/:id/review` (`content.review`). On `APPROVE`, backend checks `sourceHash` staleness (`textEn` changed -> 400 error), copies Hindi fields onto `Question` & `QuestionOption`, and **strictly preserves** `Question.status` and `Question.contentVerified` ([`ai-enrichment.service.ts:1254-1302`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/ai/ai-enrichment.service.ts#L1254-L1302)).
  - **With edits (`isDirty`):** Shows explicit amber warning ([`QuestionEnrichment.tsx:1500-1507`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionEnrichment.tsx#L1500-L1507)) that saving edits invokes `PUT /v1/admin/questions/:id` (moving an `APPROVED` question to `IN_REVIEW` + incrementing `version`), then optionally approves the `QuestionTranslation`.

### Tab 3: Source & Licence Gatekeeper (`LicenceGatekeeperTab`)
([`QuestionEnrichment.tsx:1733-2167`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionEnrichment.tsx#L1733-L2167))
- Displays the 3-Part Publication Gate (`Status = APPROVED` + `Content Verified = true` + `Licence in {CLEARED, OWNED}`).
- Defaults `publishEligibleFilter` to `'false'` (`Blocked`) so editors triage gated questions first.
- Bulk updates selected rows via `POST /v1/admin/questions/bulk-licence` (`licenceStatus`, `licence` string, audit `note`, and `contentVerified`: `keep | true | false`), server-side recomputing `publishEligible` atomically.

## Edge Cases, Limitations & Runtime Findings
- **AI Config Provider / Model Consistency (`CONFIGURED_BUT_NOT_CONSUMED` & Partial Override):**
  - `AiService.chatCompletion` consumes `ai.settings.{enabled, model, temperature, maxTokens}` from `AppConfig`, **ignoring `ai.settings.provider`** (`ai.service.ts:41-47,104-120` always calls `COARENA_BASE_URL` / `COARENA_API_KEY`).
  - `AiEnrichmentService.translateQuestionToHindi` logs `provider: 'coarena'` and `model: process.env.COARENA_MODEL || 'gemini-3-8-flash'` ([`ai-enrichment.service.ts:1044-1064`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/ai/ai-enrichment.service.ts#L1044-L1064)) instead of the live `AppConfig` `ai.settings.model` that `AiService.chatCompletion` actually used.
- **Scale Cap on Translation Queue (`take: 1000`):** `AiEnrichmentService.getTranslationQueue` loads `take: 1000` rows into Node memory before sorting by priority tier (`1113, 1172`), so total queues > 1,000 items are truncated before pagination.
- **Client-side Subject Filter on Translation Queue:** `subjectFilterId` filters `rawItems` on the current 20-row page ([`QuestionEnrichment.tsx:960-967`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionEnrichment.tsx#L960-L967)), which can yield fewer than 20 (or 0) rows per page even when later pages have matches.

## Verification Status
- `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`).

## Related Documents
- [`pages/QUESTIONS.md`](./QUESTIONS.md)
- [`pages/QUESTION-QUEUES.md`](./QUESTION-QUEUES.md)
- [`pages/SETTINGS.md`](./SETTINGS.md)
- [`FEATURE-FLAGS-AND-CONFIGURATION.md`](../FEATURE-FLAGS-AND-CONFIGURATION.md)
- [`CONTENT-MANAGEMENT.md`](../CONTENT-MANAGEMENT.md)
