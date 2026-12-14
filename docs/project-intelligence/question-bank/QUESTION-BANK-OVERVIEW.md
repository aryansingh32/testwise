# Question Bank & Content Architecture Overview

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty — uncommitted modifications across `packages/shared/src/*`, `apps/api/prisma/*`, `apps/api/src/*`, `apps/admin/src/*`, and `package.json`, plus untracked files including `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/`, `apps/api/src/practice/`, `apps/api/src/questions/import-jobs.*`, `apps/api/src/ai/ai-enrichment.*`, `apps/api/scripts/questions-cli.ts`, `apps/admin/src/components/QuestionContentRenderer.tsx`, `apps/admin/src/lib/question-bank.ts`, `apps/admin/src/pages/{QuestionQueues,QuestionEnrichment,QuestionAnalytics}.tsx`, `packages/shared/src/content-blocks.ts`, `scripts/question-data/{canonical_syllabus,build_v5_bank,enrich_ai_batch,test_build_v5_bank}.py`, `data/question-bank-v5/`, `docs/question-bank/`, and `docs/project-intelligence/`.

---

## 1. Scope & Investigation Methodology

This document presents the independent principal-engineering assessment of the Testwise Question Bank architecture and its uncommitted v5 overhaul. Every claim is grounded strictly in direct line-by-line inspection of TypeScript, Prisma, SQL, TSX, React Native, and Python source files, read-only audits of `data/question-bank-v5/*`, `data/question-bank-v4*`, and `all_questions_clean_v4.csv`, read-only SQL/Prisma queries against local PostgreSQL (`localhost:5433`), and local unit/typecheck executions. Historical docs under `docs/question-bank/` were read only after source inspection strictly to document drift and inconsistencies; production Oracle VM (`161.118.171.193`) was not accessed.

## 2. Source Files Inspected

| Layer | File Path | Total Lines | Inspected Range |
| --- | --- | ---: | --- |
| Shared | `packages/shared/src/enums.ts` | 304 | 1–304 |
| Shared | `packages/shared/src/content-blocks.ts` | 782 | 1–782 |
| Shared | `packages/shared/src/schemas.ts` | 571 | 1–571 |
| Shared | `packages/shared/src/schemas-m3.ts` | 395 | 1–395 |
| Shared | `packages/shared/src/types-m3.ts` | 805 | 1–805 |
| Shared | `packages/shared/src/types.ts` | 173 | 1–173 |
| Prisma | `apps/api/prisma/schema.prisma` | 3217 | 1–3217 |
| Prisma | `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/migration.sql` | 852 | 1–852 |
| Backend | `apps/api/src/questions/questions.controller.ts` | 528 | 1–528 |
| Backend | `apps/api/src/questions/questions.service.ts` | 1732 | 1–1732 |
| Backend | `apps/api/src/questions/import.service.ts` | 954 | 1–954 |
| Backend | `apps/api/src/questions/import-jobs.controller.ts` | 192 | 1–192 |
| Backend | `apps/api/src/questions/import-jobs.service.ts` | 2706 | 1–2706 |
| Backend | `apps/api/src/catalog/catalog.controller.ts` | 858 | 1–858 |
| Backend | `apps/api/src/ai/ai.controller.ts` | 447 | 1–447 |
| Backend | `apps/api/src/ai/ai.service.ts` | 588 | 1–588 |
| Backend | `apps/api/src/ai/ai-enrichment.service.ts` | 1642 | 1–1642 |
| Backend | `apps/api/src/practice/practice.controller.ts` | 204 | 1–204 |
| Backend | `apps/api/src/practice/practice.service.ts` | 2203 | 1–2203 |
| Backend | `apps/api/src/practice/intelligence.service.ts` | 1192 | 1–1192 |
| Backend | `apps/api/src/attempts/scoring.ts` | 206 | 1–206 |
| Backend | `apps/api/src/attempts/attempts.service.ts` | 807 | 1–807 |
| Backend | `apps/api/src/tests/tests.service.ts` | 239 | 1–239 |
| Backend | `apps/api/src/duels/duels.service.ts` | 405 | 1–405 |
| Backend | `apps/api/src/duels/duels.gateway.ts` | 892 | 1–892 |
| Backend | `apps/api/src/tournaments/tournaments.service.ts` | 459 | 1–459 |
| Backend | `apps/api/src/pet/pet.service.ts` | 4705 | 1–550, 2730–2835 |
| CLI/Scripts | `apps/api/scripts/questions-cli.ts` | 219 | 1–219 |
| Python | `scripts/question-data/canonical_syllabus.py` | 2014 | 1–2014 |
| Python | `scripts/question-data/build_v5_bank.py` | 996 | 1–996 |
| Python | `scripts/question-data/enrich_ai_batch.py` | 629 | 1–629 |
| Admin | `apps/admin/src/components/MathText.tsx` | 470 | 1–470 |
| Admin | `apps/admin/src/components/QuestionContentRenderer.tsx` | 1158 | 1–1158 |
| Admin | `apps/admin/src/lib/question-bank.ts` | 1023 | 1–1023 |
| Admin | `apps/admin/src/pages/Questions.tsx` | 2293 | 1–2293 |
| Admin | `apps/admin/src/pages/QuestionEditor.tsx` | 5456 | 1–5456 |
| Admin | `apps/admin/src/pages/Taxonomy.tsx` | 2857 | 1–2857 |
| Admin | `apps/admin/src/pages/Import.tsx` | 2087 | 1–2087 |
| Admin | `apps/admin/src/pages/QuestionQueues.tsx` | 1857 | 1–1857 |
| Admin | `apps/admin/src/pages/QuestionEnrichment.tsx` | 2280 | 1–2280 |
| Admin | `apps/admin/src/pages/QuestionAnalytics.tsx` | 710 | 1–710 |
| Admin | `apps/admin/src/pages/TestEditor.tsx` | 376 | 1–376 |
| Mobile | `apps/mobile/src/lib/math.ts` | 42 | 1–42 |
| Mobile | `apps/mobile/src/components/ReviewItem.tsx` | 81 | 1–81 |
| Mobile | `apps/mobile/src/app/exam/[attemptId].tsx` | 849 | 1–849 |
| Mobile | `apps/mobile/src/app/duels/play.tsx` | 426 | 1–426 |
| Mobile | `apps/mobile/src/app/mistakes.tsx` | 37 | 1–37 |
| Mobile | `apps/mobile/src/app/analysis.tsx` | 112 | 1–112 |
| Mobile | `apps/mobile/src/app/(tabs)/home.tsx` | 952 | 1–952 |
| Mobile | `apps/mobile/src/app/(tabs)/tests.tsx` | 185 | 1–185 |

## 3. Actual Implementation Description

The Testwise Question Bank spans four distinct reality tiers as of `2026-12-11`:

| Subsystem | Implementation Status | Confidence | Primary Evidence |
| --- | --- | --- | --- |
| **Database Schema & Migrations** | `IMPLEMENTED_AND_RUNTIME_VERIFIED` (local Postgres) | `HIGH` | `apps/api/prisma/schema.prisma:179-965`, `migrations/20261209010000_question_bank_overhaul/migration.sql:1-852` |
| **Shared Contracts (`@testwise/shared`)** | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` | `packages/shared/src/{enums.ts,content-blocks.ts,schemas.ts,types-m3.ts}` |
| **v5 Python Corpus Normalizer** | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` | `scripts/question-data/{canonical_syllabus,build_v5_bank,test_build_v5_bank}.py` (`80,914` canonical rows built) |
| **v5 Streaming CLI & Import Jobs API** | `IMPLEMENTED_AND_RUNTIME_VERIFIED` (local DB + Jest) | `HIGH` | `apps/api/src/questions/{import-jobs.service.ts,import-jobs.controller.ts}`, `scripts/questions-cli.ts` (`80,126` committed locally) |
| **Admin Question Bank Manager (`apps/admin`)** | `IMPLEMENTED_SOURCE_VERIFIED` (typecheck passes) | `HIGH` | `apps/admin/src/pages/{Questions,QuestionEditor,Taxonomy,Import,QuestionQueues,QuestionEnrichment,QuestionAnalytics}.tsx` |
| **Web KaTeX & Rich Renderer (`MathText` / `QuestionContentRenderer`)** | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` | `apps/admin/src/components/{MathText,QuestionContentRenderer}.tsx` |
| **AI Enrichment & Key Challenge Backend** | `IMPLEMENTED_AND_TEST_VERIFIED` (mocked tests pass; `CONFIGURED_BUT_NOT_CONSUMED` w/o API key in local DB) | `HIGH` | `apps/api/src/ai/{ai.controller,ai.service,ai-enrichment.service}.ts`, `scripts/question-data/enrich_ai_batch.py` (`0` DB translations/details) |
| **Student Practice Center & 7 Intelligence Engines (`v1/practice/*`)** | `BACKEND_ONLY` (`IMPLEMENTED_AND_TEST_VERIFIED` in API, `NOT_IMPLEMENTED` in `apps/mobile`) | `HIGH` | `apps/api/src/practice/{practice.controller,practice.service,intelligence.service}.ts` vs absent `apps/mobile/src/app/practice/` |
| **Student Mobile Renderer (`apps/mobile`)** | `PARTIALLY_IMPLEMENTED` / `LEGACY` | `HIGH` | `apps/mobile/src/lib/math.ts` (Unicode regex), `exam/[attemptId].tsx:659-701`, `duels/play.tsx:280-296`, `ReviewItem.tsx:44-68` |
| **Publish Eligibility Gate in Tests & Duels** | `PARTIALLY_IMPLEMENTED` | `HIGH` | Enforced in `practice.service.ts`/`intelligence.service.ts`; bypassed/fallback in `duels.service.ts:84-90`, `tests.service.ts:110-122`, `TestEditor.tsx:307-313` |
| **Roadmap Domain** | `NOT_IMPLEMENTED` (closest equivalent: `ExamSyllabusNode` + `UserTopicMastery`) | `HIGH` | Zero literal `roadmap` matches in `apps/`, `packages/`, `scripts/` |
| **Production Oracle VM Deploy** | `UNKNOWN` (not touched per read-only rules) | `HIGH` | Untouched (`161.118.171.193`) |

## 4. Detailed Functionality

1. **Multi-Source Corpus Reconciliation (`83,277 -> 80,914 -> 83,420`)**:
   - Python pipeline (`build_v5_bank.py`, `canonical_syllabus.py`) merges `all_questions_clean_v4.csv` (`83,272` rows) + `questions_review_v4.csv` (`5` rows) into `data/question-bank-v5/questions.jsonl` (`80,914` canonical questions: `80,126` `READY_DRAFT` + `788` `HELD`).
   - `ImportJobsService` committed `ImportJob` `cmxira7490000mz4mjl73rz7k` locally, importing all `80,126` `READY_DRAFT` rows alongside `3,294` legacy baseline rows to produce `83,420` `Question` rows in local PostgreSQL (`3,292` `APPROVED`, `1` `IN_REVIEW`, `80,127` `DRAFT`), preserving `199` tests and `27` test series.
2. **5-Level Hybrid Taxonomy & Classifications**:
   - Normalized `Exam -> Subject -> Chapter -> Topic -> Subtopic` tables (`schema.prisma:179-312`), paired with `ExamSubject` (`224-246`), recursive `ExamSyllabusNode` (`314-349`), and multi-exam `QuestionClassification` (`614-655`).
3. **Rich Content, Passages & Typed Answers**:
   - Supports `QuestionPassage`, ordered `ContentBlock[]` (`text|math|image|table|code|passage`), option `imageUrl` & `contentBlocks`, SHA-256 deduplicated `QuestionAsset` files, `SolutionDetails` (`stepByStep`, `shortcutMethod`, `conceptAndFormula`, `whyOthersIncorrect`, `commonMistakes`, `hints`), and typed `AnswerSpec` (`SINGLE`, `MULTI`, `NUMERIC_EXACT`, `NUMERIC_TOLERANCE`, `NUMERIC_RANGE`, `NUMERIC_MULTI`, `NUMERIC_DISJOINT`).
4. **Publication Safety Isolation**:
   - Newly bulk-imported questions enter strictly as `status = DRAFT`, `contentVerified = false`, `licenceStatus = UNVERIFIED`, `publishEligible = false` (`questions.service.ts:228-235`, `import-jobs.service.ts:2010-2025`).

## 5. Data Flow & Architecture Diagram

```mermaid
flowchart LR
  CSV["all_questions_clean_v4.csv (83,272)\n+ questions_review_v4.csv (5)"] --> PY["scripts/question-data/\nbuild_v5_bank.py + canonical_syllabus.py"]
  PY --> JSONL["data/question-bank-v5/\nquestions.jsonl (80,914)\n+ canonical-taxonomy.json"]
  JSONL --> CLI["questions-cli.ts / ImportJobsService"]
  CLI --> STG["QuestionStaging (80,126 IMPORTED, 788 VALIDATED)"]
  CLI --> PG[("Local PostgreSQL\nQuestion: 83,420 (3,292 APPROVED, 80,127 DRAFT)\nQuestionAsset: 10,622 | QuestionSource: 82,469")]
  PG --> ADM["apps/admin (Wave 6 UI)\nMathText + QuestionContentRenderer"]
  PG --> API["apps/api Practice, Attempts,\nTests, Duels, AI Enrichment"]
  API -. "Live Practice/Study UI\nNOT IMPLEMENTED (Wave 8 deferred)" .-> MOB["apps/mobile (Legacy Renderer)\nformatMath() Unicode + textEn/imageUrl only"]
  API --> EXM["Mobile Exam / Duels / Review\n(/v1/attempts, duels.gateway.ts)"]
```

## 6. Control Flow (Question Lifecycle & Gates)

```mermaid
stateDiagram-v2
  [*] --> DRAFT: Create / Seed / Bulk v5 Import
  DRAFT --> IN_REVIEW: Submit for Review
  DRAFT --> APPROVED: Direct Reviewer Approve (requires contentVerified & CLEARED/OWNED for publishEligible)
  IN_REVIEW --> APPROVED: Reviewer Approve (non-author or SUPER_ADMIN)
  IN_REVIEW --> REJECTED: Reviewer Reject (note >= 3 chars)
  APPROVED --> IN_REVIEW: Stem / Option / Solution / Answer Key Edit
  APPROVED --> RETIRED: Retire
  REJECTED --> DRAFT: Reopen
  RETIRED --> DRAFT: Reopen
```

## 7. Dependencies & Configuration

- **Core Packages:** `@testwise/shared` (`zod@^4.6.6`), `@prisma/client@6.10.1`, `exceljs@^4.4.0`, `adm-zip@^0.6.1`, `katex@^0.19.0`, `react@^19.1.1`.
- **Environment & Storage:** `apps/api` reads `DATABASE_URL`, `UPLOADS_DIR` / default `uploads/questions/<sha256>.<ext>` (`storage.service.ts`), `PUBLIC_API_URL`, and `AppConfig` keys (`ai.settings`, `exam.scoring`, `features.flags`).

## 8. User-Facing Behavior & Drift vs Historical Docs

- **Admin Users (`apps/admin`)**: Have live Question Bank, 5-level Taxonomy, Bulk Import Jobs, Review/Duplicate/Error Queues, AI Enrichment/Translations/Licences Studio, and Analytics views (`Route` wiring in `apps/admin/src/main.tsx` and `Layout.tsx`). However, `Questions.tsx:1132` links to `/questions/queues?tab=errors` while `QuestionQueues.tsx:86-88` only recognizes `'duplicates' | 'reports'`, dropping admins on the Verification tab instead of Student Error Reports (**QB-002**).
- **Student Users (`apps/mobile`)**: Still run on the pre-v5 legacy UX — `formatMath()` in `apps/mobile/src/lib/math.ts` converts `$...$` with regex into Unicode, ignores `contentBlocks`, `solutionBlocks`, `solutionDetails`, option images, and passages, and has zero `/practice/*` or roadmap screens despite backend `PracticeController` (`v1/practice/*`) and `PetService` emitting `/practice?mode=...` routes (**QB-001**, **QB-004**, **QB-005**).
- **Drift vs `docs/question-bank/PROGRESS.json` & `MIGRATION-PLAN.md`**:
  - `MIGRATION-PLAN.md` references speculative models (`QuestionAssetLink`, `QuestionCalibration`, `ImportCheckpoint`, `AiEnrichmentJob`) and columns (`stemBlocksEn`, `editorialState`, `duelEligible`) that were never implemented under those names.
  - `PROGRESS.json:24` still cites `isImageBased` and `QuestionAssetLink`, neither of which exists in `schema.prisma`.
  - `PROGRESS.json` (`F-09`, `F-15`, `F-16`) asserts `publishEligible: true` is enforced across Duels, Tests, and student queries, whereas `DuelsService.pickQuestions` (`duels.service.ts:84-90`) falls back to `publishEligible: false` and `TestsService` (`tests.service.ts:110-122`, `155-239`) / `TestEditor.tsx` (`307-313`) allow non-`publishEligible` approved questions (**QB-003**).
  - `PROGRESS.json:487-490` marks `packages/shared/src/pet-registry.ts` as `PENDING`, although that 762-line file already exists in workspace.

## 9. Edge Cases & Failure Handling

- **Deduplication hash divergence:** `build_v5_bank.py:383-406` hashes case-sensitive NFC text and stores that verbatim into `ImportJobsService` (`import-jobs.service.ts:1347`), whereas `packages/shared/src/content-blocks.ts:746-782` lowercases, NFKC-normalizes, and strips HTML tags (`computeCanonicalHash`) — causing inconsistent duplicate detection between imported JSONL questions and admin-created/edited questions (**QB-008**).
- **Missing asset rows on admin edits:** `QuestionEditor.tsx:954-956` (`newAssetsPayload`) returns `undefined` when `!opts.isNew`, so uploading block/solution images while editing an existing question updates JSON blocks without creating `QuestionAsset` audit rows (**QB-009**).

## 10. Verification Status

| Check | Command | Outcome | Notes |
| --- | --- | --- | --- |
| Python v5 & scraper tests | `python3 -m unittest scripts/question-data/test_build_v5_bank.py scripts/question-data/test_scraper_solution_flags.py -v` | `PASS` (5/5 in 0.494s) | Re-verified in this session |
| API Jest question bank specs | `pnpm --filter @testwise/api test -- --runInBand src/questions/import.service.spec.ts src/questions/import-jobs.spec.ts src/ai/ai.service.spec.ts src/ai/ai.controller.spec.ts src/ai/ai-enrichment.spec.ts src/practice/practice.spec.ts src/attempts/scoring.spec.ts` | `PASS` (7 suites, 75/75 tests) | Re-verified in this session (mocked Prisma) |
| TypeScript typecheck | `pnpm --filter @testwise/{shared,api,admin} typecheck` | `PASS` (exit 0 on all 3) | Re-verified in this session |
| Local DB & v5 JSONL counts | Read-only Node/Prisma + Python audits | `VERIFIED` | `83,420` DB questions; `80,914` JSONL rows |

## 11. Known Limitations

- `apps/mobile` Wave 8 changes have not been started (`BACKEND_ONLY` for Practice Center & intelligence APIs; legacy renderer active in Exam/Duels/Review).
- AI enrichment has `0` generated rows in local PostgreSQL (`QuestionTranslation: 0`, `Question.solutionDetails: 0`).
- Local Postgres contains `0` `QuestionPassage`, `0` `QuestionRelation`, `0` `QuestionErrorReport`, and `0` `PracticeSession` rows in live runtime state (exercised only via mocked unit tests).

## 12. Related Documents

- [CURRENT-DATASET-STATUS.md](./CURRENT-DATASET-STATUS.md)
- [QUESTION-SCHEMA.md](./QUESTION-SCHEMA.md)
- [TAXONOMY-ARCHITECTURE.md](./TAXONOMY-ARCHITECTURE.md)
- [QUESTION-BANK-INTEGRATION-MATRIX.md](./QUESTION-BANK-INTEGRATION-MATRIX.md)
