# 08 — Current Working-Tree Changes (vs HEAD `53842ab7`)

- **Title:** Testwise Uncommitted Working-Tree Changes & Integration Audit
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`31 modified tracked files`: `+18,849 / -1,165` lines + untracked Question Bank v5, Practice Engine, Data/Scripts, and Intelligence docs)
- **Overall Verification Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (Backend API unit tests: 53 suites / 407 tests pass; `pnpm -r typecheck`: all 4 packages pass) with **critical mobile integration gaps** (`ARCH-001`, `ARCH-002`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document catalogs every modified and untracked file currently sitting uncommitted on top of commit `53842ab7435bac8efbe2941d131f30c79590c14a`, summarizes what each change introduces, reports regression verification results, and surfaces incomplete cross-app integrations.

**Methodology:** Inspected `git status --short`, `git diff --stat`, `git ls-files --others --exclude-standard`, line counts (`wc -l`), targeted `git diff` across all 31 modified files, full inspection of `packages/shared/`, `apps/api/src/app.module.ts`, `apps/api/src/ai/ai.module.ts`, `apps/api/src/practice/*`, `apps/api/src/questions/import-jobs.controller.ts`, `apps/admin/src/main.tsx`, `apps/admin/src/components/MathText.tsx`, `apps/admin/src/lib/question-bank.ts`, plus execution of `pnpm -r typecheck` and `pnpm --filter @testwise/api test`.

---

## 2. Executive Summary of Working-Tree Changes

The uncommitted working tree implements a comprehensive **Question Bank v5 Overhaul & Student Practice Engine**:
1. **Shared Contracts (`packages/shared`)**: Introduces structured rich `ContentBlock[]` (text, math, image, table, code, passage), `SolutionDetails` (steps, shortcuts, concepts, why-others-incorrect, common mistakes, 3-level hints), 7-kind `AnswerSpec` evaluator (`evaluateAnswerSpec`), `sanitizeSafeHtml`, `parseMathSegments`, `parseLegacyRichText`, pure-TS `computeCanonicalHash`, 5-level syllabus enums, translation/licence/import-job/practice/mastery/mistake/relation/error-report enums, and Practice/Syllabus DTOs.
2. **Database & Ingestion (`apps/api/prisma` + `apps/api/src/questions` + `scripts/question-data` + `data/question-bank-v5`)**: Adds Prisma migration `20261209010000_question_bank_overhaul`, models (`ExamSubject`, `Chapter`, `Subtopic`, `ExamSyllabusNode`, `QuestionPassage`, `QuestionClassification`, `QuestionSource`, `QuestionAsset`, `QuestionTranslation`, `QuestionRelation`, `QuestionErrorReport`, `ImportJob`, `ImportJobRow`, `UserTopicMastery`, `PracticeSession`, `PracticeAnswer`, `UserQuestionBookmark`), CLI (`questions-cli.ts`), staged JSONL import job controller/service (`ImportJobsController`/`ImportJobsService`), and Python v5 dataset builders.
3. **Backend Engines (`apps/api/src`)**: Adds `PracticeModule` (`/v1/practice/*` — 9 modes, spaced repetition SM-2-style mastery, browse/for-you/explorer/library, bookmarks, error reporting, related questions), `AiEnrichmentService` (batch classification, solution synthesis, bilingual translation queue), multi-exam syllabus & question-count endpoints (`CatalogController`), `AnswerSpec` scoring & option-shuffle remapping (`AttemptsService`, `scoring.ts`), `publishEligible` preference (`DuelsService`, `TestsService`), and `PetService` integration with `PracticeSession`/`UserTopicMastery`.
4. **Admin Console (`apps/admin`)**: Adds 3 new pages (`QuestionQueues`, `QuestionEnrichment`, `QuestionAnalytics`), rich content renderer (`QuestionContentRenderer`), upgraded `MathText` (KaTeX + safe HTML sanitizer), typed API client (`question-bank.ts`), and major rewrites of `Import.tsx`, `QuestionEditor.tsx`, `Questions.tsx`, and `Taxonomy.tsx`.
5. **Untouched Layer (`apps/mobile`)**: **0 files modified or untracked in `apps/mobile/`**. Student mobile/web clients do not yet render v5 rich content blocks/passages/solutions or expose the `/practice` engine.

---

## 3. Complete Inventory of All 31 Modified Tracked Files

| # | File | Diff (`+` / `-`) | Layer | Summary of Changes vs `53842ab7` |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `package.json` | `+6 / -0` | Root | Added 6 `questions:*` CLI scripts (`inventory`, `validate`, `classify`, `import`, `resume`, `verify`) invoking `apps/api/scripts/questions-cli.ts`. |
| 2 | `packages/shared/src/index.ts` | `+1 / -0` | Shared | Exports `./content-blocks`. |
| 3 | `packages/shared/src/enums.ts` | `+124 / -0` | Shared | Added 13 enums: `SyllabusNodeType`, `ClassificationMethod`, `ClassificationStatus`, `AssetKind`, `AssetStatus`, `TranslationStatus`, `LicenceStatus`, `ImportJobStatus`, `PracticeMode`, `PracticeSessionStatus`, `MasteryLevel`, `MistakeCategory`, `QuestionRelationType`, `ErrorReportStatus`. |
| 4 | `packages/shared/src/schemas.ts` | `+164 / -5` | Shared | Added `chapterSchema`, `subtopicSchema`, `examSubjectSchema`, `examSyllabusNodeSchema`, `questionPassageSchema`, `questionRelationSchema`, `questionErrorReportCreateSchema`, `questionErrorReportResolveSchema`, `practiceSessionCreateSchema`, `practiceAnswerSubmitSchema`; extended `topicSchema`, `questionOptionSchema` (image/blocks), `questionSchema` (`chapterId`, `subtopicId`, `passageId`, `contentBlocks`, `solutionBlocks`, `solutionDetails`, `answerSpec`, `expectedTimeSec`, `misconceptionTags`, `canonicalQuestionId`, `sourceDifficulty`, `estimatedDifficulty`, `licenceStatus`, `contentVerified`, `publishEligible`), and `validateQuestionAnswer` (`NUMERIC` spec support). |
| 5 | `packages/shared/src/schemas-m3.ts` | `+10 / -0` | Shared | Extended `assembleSchema` (`chapterId`, `subtopicId`, `examYear`, `bilingualOnly`, `hasSolution`); added `questionBookmarkSchema`. |
| 6 | `packages/shared/src/types-m3.ts` | `+257 / -1` | Shared | Extended `PaperOption`, `PaperQuestion`, `QuestionReview`; added `QuestionPassageDto`, `UserTopicMasteryDto`, `SyllabusNodeDto`, `QuestionRelationDto`, `QuestionErrorReportDto`, `Practice*Dto` (8 interfaces). |
| 7 | `apps/api/prisma/schema.prisma` | `+710 / -22` | API DB | Added 13 enums, 17 models, and expanded `User`, `Exam`, `Subject`, `Topic`, `Question`, `QuestionOption` for Question Bank v5 & Practice Engine. |
| 8 | `apps/api/src/app.module.ts` | `+8 / -2` | API | Imported `PracticeModule`; registered `ImportJobsController` and `ImportJobsService` in `ContentModule` (now exporting `QuestionsService`, `ImportService`, `ImportJobsService`). |
| 9 | `apps/api/src/ai/ai.module.ts` | `+3 / -2` | API | Registered and exported `AiEnrichmentService`. |
| 10 | `apps/api/src/ai/ai.controller.ts` | `+161 / -0` | API | Added 6 admin AI enrichment endpoints (`classify-batch`, `solutions-batch`, `translate-batch`, `translations`, `translations/:id/review`, `link-relations/:id`) using `@Optional() AiEnrichmentService`. |
| 11 | `apps/api/src/attempts/scoring.ts` | `+62 / -6` | API | Integrated `@testwise/shared` `evaluateAnswerSpec`, added `remapAnswerSpec()` and `remapSolutionDetails()` for option shuffling, fixed `-0` negative marks edge case (`q.negativeMarks ? -q.negativeMarks : 0`). |
| 12 | `apps/api/src/attempts/scoring.spec.ts` | `+424 / -4` | API Test | Expanded scoring unit tests for `AnswerSpec` variants and shuffle remapping. |
| 13 | `apps/api/src/attempts/attempts.service.ts` | `+120 / -30` | API | Included `passage`, rich option/question/solution blocks, `answerSpec`, `solutionDetails`, and added `toPaperQuestion` (strips keys/solutions) & `toQuestionReview`. |
| 14 | `apps/api/src/catalog/catalog.controller.ts` | `+739 / -19` | API | Added public `GET /v1/catalog/exams/:slug/syllabus` (5-level tree with `GROUPING SETS` counts) and admin CRUD for `tree`, `chapters`, `topics` (update), `subtopics`, `exam-subjects`, `syllabus-nodes`. |
| 15 | `apps/api/src/duels/duels.service.ts` | `+44 / -11` | API | Updated `pickQuestions` to prefer `publishEligible: true` and multi-exam `classifications`, falling back to legacy `APPROVED` questions; populated `contentBlocks` and `PaperOption` fields. |
| 16 | `apps/api/src/pet/pet.service.ts` | `+352 / -40` | API | Integrated `PracticeSession`, `PracticeAnswer`, `UserTopicMastery`, and `UserQuestionBookmark` into `getContext()` and practice recommendations (emitting `/practice?...` routes). |
| 17 | `apps/api/src/pet/pet.spec.ts` | `+118 / -0` | API Test | Added Pet context integration test for `UserTopicMastery`, `PracticeSession`, and `/practice` recommendation deep links. |
| 18 | `apps/api/src/questions/questions.controller.ts` | `+353 / -29` | API | Added summary, duplicates (`merge`/`resolve`), analytics, passages CRUD, error-reports list/resolve, `bulk-licence`, `bulk-classify`, `review`, extended list filters, and `relations` endpoints. |
| 19 | `apps/api/src/questions/questions.service.ts` | `+1,488 / -59` | API | Rebuilt service for rich content blocks, passages, classifications, canonical hashes, deduplication, error reports, analytics, and `publishEligible` computation. |
| 20 | `apps/api/src/questions/import.service.ts` | `+453 / -72` | API | Added ZIP image staging, SHA-256 magic validation, passage/chapter/subtopic resolution, and rich content/answerSpec normalization. |
| 21 | `apps/api/src/questions/import.service.spec.ts` | `+170 / -21` | API Test | Updated/expanded import tests. |
| 22 | `apps/api/src/tests/tests.service.ts` | `+78 / -22` | API | Enhanced `assemble()` with `chapterId`, `subtopicId`, `examYear`, `hasSolution`, `bilingualOnly`, `publishEligible`, and multi-exam `classifications` matching. |
| 23 | `apps/admin/src/components/Layout.tsx` | `+13 / -2` | Admin | Renamed nav group to `Content & Question Bank`, added links for Review queues, AI & Hindi enrichment, Question analytics, and fixed active-nav highlighting. |
| 24 | `apps/admin/src/components/MathText.tsx` | `+466 / -44` | Admin | Replaced regex-only `MathText` with `@testwise/shared` `parseMathSegments`, KaTeX (`trust: false`), `SafeHtmlFragment` (native `setHTML` + DOM-free fallback), and newline preservation. |
| 25 | `apps/admin/src/index.css` | `+52 / -1` | Admin | Added native `dialog:modal` top-layer styles, `.tw-table-region`/`.tw-ledger-table` sticky headers, `.tw-sr-status`, `.tw-deferred-card`. |
| 26 | `apps/admin/src/lib/hooks.ts` | `+19 / -0` | Admin | Added `useTaxonomyTree()` and `useQuestionSummary()` React Query hooks. |
| 27 | `apps/admin/src/main.tsx` | `+6 / -0` | Admin | Lazy-loaded and routed `/questions/queues`, `/questions/enrichment`, and `/questions/analytics`. |
| 28 | `apps/admin/src/pages/Import.tsx` | `+1,932 / -150` | Admin | Added `bulk` JSONL `ImportJob` workflow tab (inventory, classify, taxonomy sync, stage, commit/resume/pause/rollback, row inspector) alongside legacy spreadsheet import. |
| 29 | `apps/admin/src/pages/QuestionEditor.tsx` | `+5,193 / -649` | Admin | Major upgrade supporting `ContentBlock` editors, `SolutionDetails` tabs, 7-kind `AnswerSpec` editor, passages, multi-exam classifications, sources, translations, relations, and live `QuestionFullPreview`. |
| 30 | `apps/admin/src/pages/Questions.tsx` | `+2,163 / -239` | Admin | Upgraded bank explorer with summary stats, 10+ filters (status, licence, classification, translation, solution, bilingual, images), bulk actions, inline preview drawer, and accessible ledger table. |
| 31 | `apps/admin/src/pages/Taxonomy.tsx` | `+2,487 / -408` | Admin | Upgraded to 5-level Canonical Hierarchy tab (`ExamSubject`, `Subject`, `Chapter`, `Topic`, `Subtopic`) + per-exam `ExamSyllabusNode` tree editor. |

---

## 4. Complete Inventory of Untracked Files & Directories

| Path | Lines | Purpose |
| :--- | :--- | :--- |
| `packages/shared/src/content-blocks.ts` | 782 | Rich content block schemas, `SolutionDetails`, `AnswerSpec` + `evaluateAnswerSpec`, `sanitizeSafeHtml`, `parseMathSegments`, `parseLegacyRichText`, `computeCanonicalHash`. |
| `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/migration.sql` | 852 | DDL migration creating Question Bank v5 & Practice tables, enums, indexes, and foreign keys. |
| `apps/api/scripts/questions-cli.ts` | 219 | NestJS standalone application context CLI for `inventory`, `validate`, `classify`, `import`, `resume`, `verify`. |
| `apps/api/src/ai/ai-enrichment.service.ts` | 1,642 | Coarena-powered batch classification, solution generation, Hindi translation, and similarity relation linking. |
| `apps/api/src/ai/ai-enrichment.spec.ts` | 647 | Unit tests for `AiEnrichmentService`. |
| `apps/api/src/practice/practice.module.ts` | 12 | Nest module exposing `PracticeController`, `PracticeService`, `IntelligenceService`. |
| `apps/api/src/practice/practice.controller.ts` | 204 | 14 endpoints under `/v1/practice/*` (browse, for-you, questions, library, bookmarks, error reports, related, intelligence, sessions lifecycle). |
| `apps/api/src/practice/practice.service.ts` | 2,203 | 9 practice modes, SM-2 mastery updates, adaptive selection, bookmarks, error reports. |
| `apps/api/src/practice/intelligence.service.ts` | 1,192 | Mastery scoring, exam intelligence, relation graphs, answer normalization helpers. |
| `apps/api/src/practice/practice.spec.ts` | 902 | Unit tests for Practice Engine & Intelligence. |
| `apps/api/src/questions/import-jobs.controller.ts` | 192 | Admin `/v1/admin/import-jobs/*` controller. |
| `apps/api/src/questions/import-jobs.service.ts` | 2,706 | Resumable staged v5 JSONL importer, taxonomy syncer, asset verifier, rollback & verification engine. |
| `apps/api/src/questions/import-jobs.spec.ts` | 823 | Unit tests for `ImportJobsService` & RBAC decorators. |
| `apps/admin/src/components/QuestionContentRenderer.tsx` | 1,158 | Renders `ContentBlock[]`, tables, code, passages, `SolutionDetails`, image zoom lightbox, and `QuestionFullPreview`. |
| `apps/admin/src/lib/question-bank.ts` | 1,023 | Admin API client wrappers and DTO interfaces for taxonomy tree, summary, passages, queues, duplicates, analytics. |
| `apps/admin/src/pages/QuestionQueues.tsx` | 1,857 | Admin queues for pending reviews, classifications, licence clearance, missing solutions/Hindi, duplicates, and error reports. |
| `apps/admin/src/pages/QuestionEnrichment.tsx` | 2,280 | Admin UI for batch AI classification, AI solution synthesis, Hindi translation drafts, and translation review. |
| `apps/admin/src/pages/QuestionAnalytics.tsx` | 710 | Question difficulty/accuracy/time analytics dashboard. |
| `data/question-bank-v5/canonical-taxonomy.json` | 24,145 | Normalized v5 exam/subject/chapter/topic/subtopic taxonomy dataset. |
| `data/question-bank-v5/exam-subject-chapter-index.json` | 12,995 | Exam-subject-chapter cross-reference index. |
| `data/question-bank-v5/images-manifest.json` | 101,296 | Image manifest with checksums/dimensions/paths. |
| `data/question-bank-v5/questions.jsonl` | 80,914 | Normalized v5 question bank corpus. |
| `data/question-bank-v5/reconciliation-report.json` | 92 | Summary report from v5 build reconciliation. |
| `scripts/question-data/build_v5_bank.py` | 996 | Python pipeline converting raw/v4 datasets into `data/question-bank-v5/`. |
| `scripts/question-data/canonical_syllabus.py` | 2,014 | Canonical syllabus rules and alias mappings. |
| `scripts/question-data/enrich_ai_batch.py` | 629 | Python batch AI enrichment helper. |
| `scripts/question-data/test_build_v5_bank.py` | 293 | Python tests for v5 bank builder. |
| `docs/question-bank/*` (4 files) | 1,615 | Design/architecture/migration/progress notes for the question bank overhaul. |
| `docs/project-intelligence/**` | — | Active codebase intelligence documentation & tracking workspace. |

---

## 5. Regression, Integration & Compatibility Verification

### 5.1 Automated Verification Executed on Current Working Tree
- **`pnpm -r typecheck` (`tsc --noEmit`)**: **PASSED** (exit code 0 across `@testwise/shared`, `@testwise/api`, `@testwise/admin`, `@testwise/mobile`). Note that `packages/shared/dist/*` was already built (`2026-12-11 13:34:40`) after the latest `packages/shared/src/*` edits (`2026-12-09 00:55`).
- **`pnpm --filter @testwise/api test`**: **PASSED** (`53` test suites passed, `407` tests passed, including `scoring.spec.ts`, `import.service.spec.ts`, `import-jobs.spec.ts`, `practice.spec.ts`, `ai-enrichment.spec.ts`, `pet.spec.ts`).

### 5.2 Discovered Working-Tree Integration Issues & Regressions
1. **`ARCH-001` — Mobile Client Unmodified (`BACKEND_ONLY` for Practice Engine & Rich Content)**:
   - `apps/mobile/` has **0 modified/untracked files**. All 14 `/v1/practice/*` endpoints (`apps/api/src/practice/practice.controller.ts`), `GET /v1/catalog/exams/:slug/syllabus`, `contentBlocks`, `solutionBlocks`, `solutionDetails`, `answerSpec`, and `QuestionPassageDto` are unconsumed by the student app.
   - Because `AttemptsService` and `DuelsService` kept legacy `textEn`/`textHi`/`imageUrl`/`options` populated alongside the new block fields (`apps/api/src/attempts/attempts.service.ts:358-404`, `apps/api/src/duels/duels.service.ts:109-118`), **existing mobile exam & duel flows do not crash**, but questions authored purely with rich `contentBlocks`, `table` blocks, `passage` objects, or `solutionDetails` will be invisible or degraded on mobile (`apps/mobile/src/components/ReviewItem.tsx`, `apps/mobile/src/app/exam/[attemptId].tsx`).
2. **`ARCH-002` — Broken `/practice` Deep Links Emitted by `PetService` (`BROKEN`)**:
   - `apps/api/src/pet/pet.service.ts:2736-2828` now generates recommendation routes like `/practice?sessionId=...`, `/practice?mode=REVISION&topicId=...`, `/practice?mode=ADAPTIVE`, and `/practice?mode=MISTAKE`.
   - `apps/mobile/src/app/` has no `practice` screen, `apps/mobile/src/lib/routes.ts:2` (`STUDENT_ROUTES`) has no `practice` entry, and `packages/shared/src/pet-registry.ts` has no `/practice` registration — tapping those recommendations in the mobile/web app triggers `+not-found.tsx`.
3. **`ARCH-003` — Review Endpoints Guarded by `CONTENT_WRITE` Instead of `CONTENT_REVIEW`**:
   - `apps/api/src/questions/questions.controller.ts:400,485` guards `POST /v1/admin/questions/review` and `POST /v1/admin/questions/:id/review` with `Permission.CONTENT_WRITE`, whereas `apps/api/src/ai/ai.controller.ts:174` uses `Permission.CONTENT_REVIEW` (`packages/shared/src/permissions.ts:7`).
4. **`ARCH-004` — Local Type/Allowlist Duplications in New Admin Files**:
   - `apps/admin/src/pages/Import.tsx:46-55` (`JobStatus`), `apps/admin/src/pages/Taxonomy.tsx:35` (`SyllabusNodeType`), `apps/admin/src/components/QuestionContentRenderer.tsx:33` (`callout` block), and `apps/admin/src/components/MathText.tsx:6-27` (`SAFE_HTML_ELEMENTS` vs `SAFE_HTML_TAGS`) introduce subtle divergences from `@testwise/shared`.

### Related Documents
- [07-MODULE-DEPENDENCY-MAP.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/07-MODULE-DEPENDENCY-MAP.md)
- [architecture/SHARED-PACKAGES.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/SHARED-PACKAGES.md)
- [architecture/APPLICATION-ARCHITECTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/APPLICATION-ARCHITECTURE.md)
