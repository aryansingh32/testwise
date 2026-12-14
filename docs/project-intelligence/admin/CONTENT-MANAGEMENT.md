# Domain Investigation: Content Management, Publishing & Storefront

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present; investigation strictly read-only on application code)

---

## 1. Scope & Investigation Methodology

This document synthesizes the end-to-end Content Management, Ingestion, Taxonomy, AI/Hindi Enrichment, Quality Control, Test Paper Assembly, and Test Series Storefront architecture in Testwise across **11 admin routes (10 page modules)** and their corresponding backend controllers, services, and student-facing endpoints.

Every pipeline was traced from UI components -> API client -> Zod schemas / RBAC guards -> Prisma persistence -> live runtime consumers (`StoreService`, `CatalogController`, `TestsService`, `QuestionsService`, `AiEnrichmentService`).

---

## 2. Source Files Inspected

| Layer | File | Lines Read | Role |
| :--- | :--- | :--- | :--- |
| Frontend | `apps/admin/src/pages/Questions.tsx` | `1-2293` (full) | Question Bank Manager & `QuestionInspectorDialog` |
| Frontend | `apps/admin/src/pages/QuestionEditor.tsx` | `1-5456` (full) | Authoring studio, rich blocks, `NumericSpec`, 6-tab solutionDetails, review/versioning |
| Frontend | `apps/admin/src/pages/QuestionQueues.tsx` | `1-1857` (full) | Verification queue, canonical duplicates, student error reports |
| Frontend | `apps/admin/src/pages/QuestionEnrichment.tsx` | `1-2280` (full) | AI classify/solutions/relations, Hindi translation review, Licence Gatekeeper |
| Frontend | `apps/admin/src/pages/QuestionAnalytics.tsx` | `1-710` (full) | Psychometric accuracy/time/difficulty drift analytics |
| Frontend | `apps/admin/src/pages/Import.tsx` | `1-2087` (full) | v5 Bulk dataset import jobs & legacy CSV/XLSX spreadsheet upload |
| Frontend | `apps/admin/src/pages/Taxonomy.tsx` | `1-2857` (full) | Canonical 4-tier hierarchy & Exam Syllabus Node builder |
| Frontend | `apps/admin/src/pages/Tests.tsx` | `1-74` (full) | Test papers ledger |
| Frontend | `apps/admin/src/pages/TestEditor.tsx` | `1-376` (full) | Test paper assembly, `QuestionPicker`, auto-assemble |
| Frontend | `apps/admin/src/pages/Store.tsx` | `1-2036` (full) | `StorePage` (5 tabs) & `SeriesEditorPage` |
| Shared UI | `apps/admin/src/components/QuestionContentRenderer.tsx` | `1-1158` (full) | Rich `ContentBlock[]` & preview rendering |
| Shared UI | `apps/admin/src/components/AiQuestionGeneratorModal.tsx` | `1-403` (full) | Batch AI question generator modal |
| API Client | `apps/admin/src/lib/question-bank.ts` | `1-1023` (full) | `questionBankApi` & DTO definitions |
| Backend | `apps/api/src/questions/questions.controller.ts` | `1-528` (full) | `AdminQuestionsController` |
| Backend | `apps/api/src/questions/questions.service.ts` | `1-1732` (full) | `QuestionsService` |
| Backend | `apps/api/src/questions/import-jobs.controller.ts` | `1-192` (full) | `ImportJobsController` |
| Backend | `apps/api/src/questions/import-jobs.service.ts` | `1-250` | v5 manifest/classification/staging DTOs |
| Backend | `apps/api/src/questions/import.service.ts` | `1-150` | Spreadsheet limits & `normalizeAnswerSpec` |
| Backend | `apps/api/src/tests/tests.service.ts` | `1-239` (full) | `TestsService` |
| Backend | `apps/api/src/catalog/catalog.controller.ts` | `1-858` (full) | `CatalogController` & `AdminTaxonomyController` |
| Backend | `apps/api/src/store/store.service.ts` | `1-1721` (full) | `StoreService` |
| Backend | `apps/api/src/admin/admin-ops.controller.ts` | `1-280` | `AdminTestsController` & `AdminStoreController` |
| Backend | `apps/api/src/ai/ai.controller.ts` | `1-400` | `AdminAiController` |
| Backend | `apps/api/src/ai/ai.service.ts` | `1-300` | `AiService` |
| Backend | `apps/api/src/ai/ai-enrichment.service.ts` | `1-1642` (full) | `AiEnrichmentService` |

---

## 3. Content Domain Route & RBAC Matrix

| Route | Page Component | Read Permission | Write / Action Permissions | Page Doc |
| :--- | :--- | :--- | :--- | :--- |
| `/taxonomy` | `TaxonomyPage` | `content.read` | `content.write` | [TAXONOMY.md](./pages/TAXONOMY.md) |
| `/questions` | `QuestionsPage` | `content.read` | `content.write`, `content.review` | [QUESTIONS.md](./pages/QUESTIONS.md) |
| `/questions/new`, `/questions/:id` | `QuestionEditorPage` | `content.read` | `content.write`, `content.review` (note: retired locks edit form until `REOPEN`) | [QUESTION-EDITOR.md](./pages/QUESTION-EDITOR.md) |
| `/questions/queues` | `QuestionQueuesPage` | `content.read` | `content.write`, `content.review` | [QUESTION-QUEUES.md](./pages/QUESTION-QUEUES.md) |
| `/questions/enrichment` | `QuestionEnrichmentPage` | `content.read` | `content.write`, `content.review` (for Hindi review) | [QUESTION-ENRICHMENT.md](./pages/QUESTION-ENRICHMENT.md) |
| `/questions/analytics` | `QuestionAnalyticsPage` | `content.read` | Read-only | [QUESTION-ANALYTICS.md](./pages/QUESTION-ANALYTICS.md) |
| `/questions/import` | `ImportPage` | `content.read` | `content.write` (including template download) | [IMPORT.md](./pages/IMPORT.md) |
| `/tests` | `TestsPage` | `content.read` | `content.write` (`+ New test`) | [TESTS.md](./pages/TESTS.md) |
| `/tests/new`, `/tests/:id` | `TestEditorPage` | `content.read` | `content.write`, `content.review` (publish/archive) | [TEST-EDITOR.md](./pages/TEST-EDITOR.md) |
| `/store`, `/store/series/new`, `/store/series/:id` | `StorePage`, `SeriesEditorPage` | `content.read` + `finance.read` (Coupons tab) + optional `config.read` | `store.write`, `cms.write` (Store Banners) | [STORE.md](./pages/STORE.md) |

---

## 4. End-to-End Content Lifecycle & Publication Architecture

```mermaid
flowchart TD
    Tax["1. Taxonomy (/taxonomy): Subject -> Chapter -> Topic -> Subtopic + Exam / ExamSubject / ExamSyllabusNode"] --> Ingest
    Ingest["2. Author / Ingest: QuestionEditor (/questions/new), AI Generator Modal, Spreadsheet Import, v5 Bulk Import (/questions/import)"] --> QDraft["Question (status: DRAFT, publishEligible: false)"]
    QDraft --> Enrich["3. Enrich (/questions/enrichment): AI Classify, Independent Solution + Key-Dispute Check, Hindi Translation + Math Parity Check"]
    Enrich --> Queues["4. Triage & Verify (/questions/queues): Canonical Deduplication, Verification Queue, Student Error Reports"]
    Queues -->|"content.write + content.review + Licence CLEARED/OWNED + contentVerified=true"| PubElig["Question (APPROVED & publishEligible: true)"]
    PubElig -->|"Manual QuestionPicker or Auto-Assemble"| Test["5. Test Paper (/tests/:id): Test (DRAFT -> PUBLISHED)"]
    Test -->|"Attach >=1 PUBLISHED Test"| Series["6. Storefront (/store & /store/series/:id): TestSeries, Collections, DiscountEvents, Sections, Coupons"]
```

---

## 5. Deep-Dive Subsystems

### 5.1 Taxonomy & Public Syllabus Mapping (`/taxonomy`)
- **Dual Model:** Canonical knowledge hierarchy (`Subject -> Chapter -> Topic -> Subtopic`, plus `ungroupedTopics`) feeds authoring, imports, and analytics; Exam Syllabus Builder (`Exam -> ExamSubject -> recursive ExamSyllabusNode`) maps canonical entities onto exam-specific names, official syllabus codes, and `weightagePercent`.
- **Multi-Exam Classifications:** A single `Question` belongs to a primary taxonomy column set (`subjectId`, `chapterId`, `topicId`, `subtopicId`, `examId`) **and** 0..N `QuestionClassification` records (`PENDING | VERIFIED | REJECTED`), allowing cross-exam reuse (`UNION` counts in `/v1/admin/taxonomy/tree`).
- **Runtime Effect:** Student apps consume active exams and `APPROVED + publishEligible` node question counts directly via `CatalogController` (`GET /v1/catalog/exams`, `GET /v1/catalog/exams/:slug/syllabus`).

### 5.2 Question Ingestion & Deduplication (`/questions/import`, `/questions/queues?tab=duplicates`)
- **Bulk v5 Pipeline (`ImportJobsController`):** Safely runs server-directory preflight (`inventory`, `classify`, `verify`, `sync-taxonomy`, `stage`) with `^data\/` path-traversal guards, then streams staged commits (`commit` / `resume` / `pause` / `rollback`) polled every 2.5s.
- **Spreadsheet Import (`AdminQuestionsController`):** Accepts `.xlsx`/`.csv` (`MAX_ROWS = 5000`) + optional `.zip` diagrams (up to 50 MB total, 5 MB per image + magic-byte checks), staging validation before commit and supporting rollback if untouched by review/tests.
- **Deduplication (`DuplicatesTab`):** Clusters non-retired questions by SHA-256 `canonicalHash`. Merging moves unique `QuestionSource` and `QuestionClassification` links to the chosen canonical question and defaults `retireDuplicates: true`.

### 5.3 AI Augmentation & Editorial Safety Guards (`/questions/enrichment`, `AiQuestionGeneratorModal`)
- **Preserves Human Work:** `AiEnrichmentService.classifyQuestion` never overwrites an existing `method === 'HUMAN' && status === 'VERIFIED'` classification.
- **Adversarial Answer-Key Challenge:** `generateRichSolution` intentionally strips `correctLabels`, `correctNumeric`, `answerSpec`, and `solutionEn` from the LLM prompt. Any disagreement automatically appends `'ai-key-disputed'`, adds a `[AI Key Dispute]` `reviewNote`, and forces `contentVerified = false` (`ai-enrichment.service.ts:602-617`).
- **Math Parity & Translation Isolation:** `translateQuestionToHindi` executes `verifyMathSegmentsPreserved` against LaTeX segments and writes only to `QuestionTranslation` (`AI_DRAFT` with `sourceHash`), never mutating live `Question` rows until human `content.review` approval.

### 5.4 Editorial Governance & Segregation of Duties
- **Four-Eyes Rule:** In `QuestionsService.review` (`questions.service.ts:1675-1679`), both controller-declared `content.write` and programmatic `hasPermission(admin.role, 'content.review')` checks apply for `APPROVE`/`REJECT`/`RETIRE`, and non-`SUPER_ADMIN` admins cannot approve questions they authored (`q.createdById === admin.id`).
- **Version Re-Review Reset:** Editing an `APPROVED` question resets `status = 'IN_REVIEW'`, clears `publishEligible = false`, and records a new `QuestionVersion` snapshot (`questions.service.ts:1640-1643`).

### 5.5 Test Paper Assembly & Marketplace Storefront (`/tests`, `/store`)
- **Paper Freeze Protection:** Adding even 1 student `Attempt` locks `TestEditorPage` and rejects updates/deletions with `409 Conflict` (`TestsService.assertEditable`, `tests.service.ts:60-65`).
- **Marketplace Orchestration (`StoreService`):** All 5 `StorePage` tabs (`Series`, `Collections`, `Discount Events`, `Merchandising` 12-section order + `STORE_CAROUSEL` banners, and `Coupons`) feed live mobile/student endpoints (`marketplace`, `browse`, `quote`, `purchase`) with priority-ordered discount stacking rules and zero-paise checkout support for 100%-discounted paid series.

---

## 6. Cross-Cutting Findings, Mismatches & Broken/Partial Flows

| ID | Area | Finding & Code Evidence | Status Tag | Confidence |
| :--- | :--- | :--- | :--- | :---: |
| **`ADM-002`** | Questions -> Queues Deep-Link | `Questions.tsx:1132` links **Open Error Reports** KPI card to `/questions/queues?tab=errors`, while `parseQueueTab` in `QuestionQueues.tsx:86-89` only accepts `'duplicates' \| 'reports'` and silently falls back to `'verification'`. | `BROKEN` | `HIGH` |
| **`ADM-012a`** | `QuestionEditor` Hindi Rich Blocks | `toPayload` (`QuestionEditor.tsx:911-933, 1013, 1017`) only includes `translations[HI]` when `f.textHi.trim()` is non-empty; authoring `hiContentBlocks` or `hiSolutionBlocks` with blank `textHi` silently drops the blocks on save. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-012b`** | `QuestionEditor` Media Provenance | `uploadQuestionImageWithMeta` computes SHA-256 + dimensions on every upload, but `toPayload` (`QuestionEditor.tsx:954-996`) only includes `assets[]` on `isNew === true`, omitting `QuestionAsset` registration on subsequent edits. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-013`** | Test Assembly Bypasses 3-Part Publication Gate | `Questions.tsx:947` and `LicenceGatekeeperTab` enforce `publishEligible` (`APPROVED && contentVerified && licenceStatus in {CLEARED, OWNED}`), yet `TestEditor.tsx:307` (`QuestionPicker`) filters only `status=APPROVED` and `TestsService.setStatus('PUBLISHED')` (`tests.service.ts:115`) checks only `q.question.status !== 'APPROVED'` — allowing unverified or uncleared `APPROVED` questions into published live tests! | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-014`** | AI `provider` & Logged `model` Mismatch | `AiService.chatCompletion` (`ai.service.ts:41-47, 104-120`) reads `ai.settings.{enabled, model, temperature, maxTokens}` from `AppConfig`, ignores `ai.settings.provider` (always calls Coarena URL; `anthropicBaseUrl` is dead), and `AiEnrichmentService.translateQuestionToHindi` (`ai-enrichment.service.ts:1044-1064`) logs `process.env.COARENA_MODEL` instead of the `AppConfig` model. | `CONFIGURED_BUT_NOT_CONSUMED` | `HIGH` |
| **`ADM-015`** | Store `RECENTLY_VIEWED` Override & `subtitleHi` | `StoreService.marketplace` (`store.service.ts:884-886`) overrides admin `layoutVariant` on `RECENTLY_VIEWED` to `'CAROUSEL'` (`maxItems <= 10`). Separately, `Store.tsx:482-497` lacks an input for section `subtitleHi`. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-016`** | Unindexed UI Filters / Scale Caps | (1) `Questions.tsx:873-898` sorts only current page `rawItems`; `translationStatus` URL param has no UI control. (2) `QuestionEnrichment.tsx:960-967` filters `subjectFilterId` client-side on 20-row pages while `AiEnrichmentService.getTranslationQueue` truncates at `take: 1000`. (3) `TestsService.list` (`tests.service.ts:49`) caps at `take: 300` without pagination. | `PARTIALLY_IMPLEMENTED` | `HIGH` |

---

## 7. Related Documents

- [ADMIN-TO-RUNTIME-MATRIX.md](./ADMIN-TO-RUNTIME-MATRIX.md)
- [ADMIN-API-MATRIX.md](./ADMIN-API-MATRIX.md)
- [ADMIN-PERMISSIONS.md](./ADMIN-PERMISSIONS.md)
- Individual Content Page Docs: [TAXONOMY.md](./pages/TAXONOMY.md), [QUESTIONS.md](./pages/QUESTIONS.md), [QUESTION-EDITOR.md](./pages/QUESTION-EDITOR.md), [QUESTION-QUEUES.md](./pages/QUESTION-QUEUES.md), [QUESTION-ENRICHMENT.md](./pages/QUESTION-ENRICHMENT.md), [QUESTION-ANALYTICS.md](./pages/QUESTION-ANALYTICS.md), [IMPORT.md](./pages/IMPORT.md), [TESTS.md](./pages/TESTS.md), [TEST-EDITOR.md](./pages/TEST-EDITOR.md), [STORE.md](./pages/STORE.md)
