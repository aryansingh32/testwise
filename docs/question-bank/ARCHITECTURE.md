# Testwise Question Bank Architecture & Target Design

> **Status:** Wave 0 Baseline & Architecture Specification  
> **Scope:** Full-corpus ingestion (`83,272` source rows), 5-level syllabus normalization, canonical rich-content + passage + image model, enriched `solutionDetails`, cross-platform math/media rendering, asynchronous AI enrichment, 9-mode Student Question Center + 7 Intelligent Engines (Backend API + Admin Panel built & verified for ~80k questions first; **Student Frontend `apps/mobile` changes explicitly deferred**), and Admin Question Bank Manager — with zero regression on existing exam, tournament, duel, wallet, payment, and proctoring flows.

### 4.5 Enriched Question Structure (`solutionDetails`, `misconceptionTags`, `expectedTimeSec`, `QuestionRelation`)

To power adaptive learning, `LEARN` mode, Mistake Intelligence, and Examiner Intelligence without breaking legacy `solutionEn`/`solutionHi` string consumers:

1. **Structured `solutionDetails` (`solutionDetailsEn Json?`, `solutionDetailsHi Json?`):**
   - Typed schema (`SolutionDetails` in `@testwise/shared`):
     - `stepByStep`: ordered array of `{ stepNumber: number; title?: string; content: string; blocks?: ContentBlock[] }`
     - `shortcutMethod`: optional `{ title?: string; content: string; blocks?: ContentBlock[]; timeSavedSec?: number }` for speed/exam tricks
     - `conceptAndFormula`: `{ summary: string; keyFormulas: string[]; chapterTopicNote?: string }`
     - `whyOthersIncorrect`: map/array keyed by option label (`A..F`) explaining the specific trap or calculation error behind each distractor
     - `commonMistakes`: `string[]` listing frequent student pitfalls
     - `hints`: ordered progressive hints (`Array<{ level: 1 | 2 | 3; text: string; blocks?: ContentBlock[] }>`) unlocked step-by-step in `LEARN` / `PRACTICE` modes
   - Deterministic fallback: `Question.solutionEn` / `Question.solutionHi` remains populated (either directly or synthesized from `solutionDetails.stepByStep`) for legacy exam reviews.
2. **Pedagogical & Timing Metadata on `Question`:**
   - `misconceptionTags String[]`: canonical tags linking distractor errors and conceptual gaps (e.g., `sign-error`, `unit-conversion-trap`, `boundary-condition-missed`, `formula-inversion`) used by Mistake Intelligence and Admin curation.
   - `expectedTimeSec Int?`: curated/AI-estimated target solve time in seconds (baseline before `QuestionCalibration.medianTimeSec` has >= 30 empirical attempts), driving `SPEED` mode budgets, Examiner Intelligence pacing analysis, and Exam Readiness speed scoring.
3. **`QuestionRelation` (Knowledge & Similarity Graph):**
   - Directed typed edges between canonical questions (`id`, `sourceQuestionId`, `targetQuestionId`, `relationType`: `SIMILAR | PREREQUISITE | FOLLOW_UP | VARIATION | SAME_CONCEPT | EASIER_VERSION | HARDER_VERSION | DUPLICATE_OF`, `weight Float?`, `source`: `MANUAL | AI | EMBEDDING`, `note String?`).
   - Powers "Practice Similar", prerequisite fallbacks in `ADAPTIVE`/`LEARN` modes, Smart Question Discovery, and near-duplicate resolution.

---

## 1. Verified Baseline & Dataset Reconciliation

### 1.1 Local PostgreSQL Database Baseline (Directly Queried)

| Entity | Local Count | Breakdown / Notes |
| ### 4.5 Enriched Question Structure (`solutionDetails`, `misconceptionTags`, `expectedTimeSec`, `QuestionRelation`)

To power adaptive learning, `LEARN` mode, Mistake Intelligence, and Examiner Intelligence without breaking legacy `solutionEn`/`solutionHi` string consumers:

1. **Structured `solutionDetails` (`solutionDetailsEn Json?`, `solutionDetailsHi Json?`):**
   - Typed schema (`SolutionDetails` in `@testwise/shared`):
     - `stepByStep`: ordered array of `{ stepNumber: number; title?: string; content: string; blocks?: ContentBlock[] }`
     - `shortcutMethod`: optional `{ title?: string; content: string; blocks?: ContentBlock[]; timeSavedSec?: number }` for speed/exam tricks
     - `conceptAndFormula`: `{ summary: string; keyFormulas: string[]; chapterTopicNote?: string }`
     - `whyOthersIncorrect`: map/array keyed by option label (`A..F`) explaining the specific trap or calculation error behind each distractor
     - `commonMistakes`: `string[]` listing frequent student pitfalls
     - `hints`: ordered progressive hints (`Array<{ level: 1 | 2 | 3; text: string; blocks?: ContentBlock[] }>`) unlocked step-by-step in `LEARN` / `PRACTICE` modes
   - Deterministic fallback: `Question.solutionEn` / `Question.solutionHi` remains populated (either directly or synthesized from `solutionDetails.stepByStep`) for legacy exam reviews.
2. **Pedagogical & Timing Metadata on `Question`:**
   - `misconceptionTags String[]`: canonical tags linking distractor errors and conceptual gaps (e.g., `sign-error`, `unit-conversion-trap`, `boundary-condition-missed`, `formula-inversion`) used by Mistake Intelligence and Admin curation.
   - `expectedTimeSec Int?`: curated/AI-estimated target solve time in seconds (baseline before `QuestionCalibration.medianTimeSec` has >= 30 empirical attempts), driving `SPEED` mode budgets, Examiner Intelligence pacing analysis, and Exam Readiness speed scoring.
3. **`QuestionRelation` (Knowledge & Similarity Graph):**
   - Directed typed edges between canonical questions (`id`, `sourceQuestionId`, `targetQuestionId`, `relationType`: `SIMILAR | PREREQUISITE | FOLLOW_UP | VARIATION | SAME_CONCEPT | EASIER_VERSION | HARDER_VERSION | DUPLICATE_OF`, `weight Float?`, `source`: `MANUAL | AI | EMBEDDING`, `note String?`).
   - Powers "Practice Similar", prerequisite fallbacks in `ADAPTIVE`/`LEARN` modes, Smart Question Discovery, and near-duplicate resolution.

--- | ### 4.5 Enriched Question Structure (`solutionDetails`, `misconceptionTags`, `expectedTimeSec`, `QuestionRelation`)

To power adaptive learning, `LEARN` mode, Mistake Intelligence, and Examiner Intelligence without breaking legacy `solutionEn`/`solutionHi` string consumers:

1. **Structured `solutionDetails` (`solutionDetailsEn Json?`, `solutionDetailsHi Json?`):**
   - Typed schema (`SolutionDetails` in `@testwise/shared`):
     - `stepByStep`: ordered array of `{ stepNumber: number; title?: string; content: string; blocks?: ContentBlock[] }`
     - `shortcutMethod`: optional `{ title?: string; content: string; blocks?: ContentBlock[]; timeSavedSec?: number }` for speed/exam tricks
     - `conceptAndFormula`: `{ summary: string; keyFormulas: string[]; chapterTopicNote?: string }`
     - `whyOthersIncorrect`: map/array keyed by option label (`A..F`) explaining the specific trap or calculation error behind each distractor
     - `commonMistakes`: `string[]` listing frequent student pitfalls
     - `hints`: ordered progressive hints (`Array<{ level: 1 | 2 | 3; text: string; blocks?: ContentBlock[] }>`) unlocked step-by-step in `LEARN` / `PRACTICE` modes
   - Deterministic fallback: `Question.solutionEn` / `Question.solutionHi` remains populated (either directly or synthesized from `solutionDetails.stepByStep`) for legacy exam reviews.
2. **Pedagogical & Timing Metadata on `Question`:**
   - `misconceptionTags String[]`: canonical tags linking distractor errors and conceptual gaps (e.g., `sign-error`, `unit-conversion-trap`, `boundary-condition-missed`, `formula-inversion`) used by Mistake Intelligence and Admin curation.
   - `expectedTimeSec Int?`: curated/AI-estimated target solve time in seconds (baseline before `QuestionCalibration.medianTimeSec` has >= 30 empirical attempts), driving `SPEED` mode budgets, Examiner Intelligence pacing analysis, and Exam Readiness speed scoring.
3. **`QuestionRelation` (Knowledge & Similarity Graph):**
   - Directed typed edges between canonical questions (`id`, `sourceQuestionId`, `targetQuestionId`, `relationType`: `SIMILAR | PREREQUISITE | FOLLOW_UP | VARIATION | SAME_CONCEPT | EASIER_VERSION | HARDER_VERSION | DUPLICATE_OF`, `weight Float?`, `source`: `MANUAL | AI | EMBEDDING`, `note String?`).
   - Powers "Practice Similar", prerequisite fallbacks in `ADAPTIVE`/`LEARN` modes, Smart Question Discovery, and near-duplicate resolution.

---: | ### 4.5 Enriched Question Structure (`solutionDetails`, `misconceptionTags`, `expectedTimeSec`, `QuestionRelation`)

To power adaptive learning, `LEARN` mode, Mistake Intelligence, and Examiner Intelligence without breaking legacy `solutionEn`/`solutionHi` string consumers:

1. **Structured `solutionDetails` (`solutionDetailsEn Json?`, `solutionDetailsHi Json?`):**
   - Typed schema (`SolutionDetails` in `@testwise/shared`):
     - `stepByStep`: ordered array of `{ stepNumber: number; title?: string; content: string; blocks?: ContentBlock[] }`
     - `shortcutMethod`: optional `{ title?: string; content: string; blocks?: ContentBlock[]; timeSavedSec?: number }` for speed/exam tricks
     - `conceptAndFormula`: `{ summary: string; keyFormulas: string[]; chapterTopicNote?: string }`
     - `whyOthersIncorrect`: map/array keyed by option label (`A..F`) explaining the specific trap or calculation error behind each distractor
     - `commonMistakes`: `string[]` listing frequent student pitfalls
     - `hints`: ordered progressive hints (`Array<{ level: 1 | 2 | 3; text: string; blocks?: ContentBlock[] }>`) unlocked step-by-step in `LEARN` / `PRACTICE` modes
   - Deterministic fallback: `Question.solutionEn` / `Question.solutionHi` remains populated (either directly or synthesized from `solutionDetails.stepByStep`) for legacy exam reviews.
2. **Pedagogical & Timing Metadata on `Question`:**
   - `misconceptionTags String[]`: canonical tags linking distractor errors and conceptual gaps (e.g., `sign-error`, `unit-conversion-trap`, `boundary-condition-missed`, `formula-inversion`) used by Mistake Intelligence and Admin curation.
   - `expectedTimeSec Int?`: curated/AI-estimated target solve time in seconds (baseline before `QuestionCalibration.medianTimeSec` has >= 30 empirical attempts), driving `SPEED` mode budgets, Examiner Intelligence pacing analysis, and Exam Readiness speed scoring.
3. **`QuestionRelation` (Knowledge & Similarity Graph):**
   - Directed typed edges between canonical questions (`id`, `sourceQuestionId`, `targetQuestionId`, `relationType`: `SIMILAR | PREREQUISITE | FOLLOW_UP | VARIATION | SAME_CONCEPT | EASIER_VERSION | HARDER_VERSION | DUPLICATE_OF`, `weight Float?`, `source`: `MANUAL | AI | EMBEDDING`, `note String?`).
   - Powers "Practice Similar", prerequisite fallbacks in `ADAPTIVE`/`LEARN` modes, Smart Question Discovery, and near-duplicate resolution.

--- |
| `Exam` | **15** | `banking` (194), `jee-main` (73), `neet` (0), `upsc` (0), `railway` (143), `class-10` (225), `class-12` (141), `olympiad` (0), `jee-advanced` (467), `neet-pg` (1,200), `class-8` (138), `class-9` (190), `class-11` (155), `ssc-chsl` (120), `ssc-cgl` (248) |
| `Subject` | **28** | 8 core subjects (`mathematics` 793, `quantitative-aptitude` 638, `physics` 319, `chemistry` 225, `biology` 56, `reasoning` 35, `general-awareness` 14, `english` 14) + 20 NEET-PG clinical subjects (60 each = 1,200) |
| `Topic` | **87** | Flat `Subject -> Topic` links; all 20 NEET-PG subjects currently have `0` topics |
| `Question` | **3,294** | Status: `APPROVED` 3,292, `DRAFT` 1, `IN_REVIEW` 1. Type: `MCQ_SINGLE` 2,883, `NUMERIC` 243, `MCQ_MULTI` 168. Difficulty: `EASY` 593, `MEDIUM` 2,199, `HARD` 502 |
| — Bilingual / Media / RefId | — | Missing `textHi`: **2,005** · Missing `solutionEn`: **808** · Has `imageUrl`: **105** · Null `examId`: **0** · `refId` prefixes: `TW-*` (1,379), `MEDMCQA-*` (1,200), `JEEADV-*` (467), `QA-*` (191), `SEED-*` (41), `null` (16) |
| `Test` | **199** | Published and draft tests across series and PYQ papers |
| `TestSeries` | **27** | Active/draft series |
| `Attempt` | **7,815** | Freeze paper JSON in `Attempt.paper` (must remain 100% readable & re-scorable) |
| `Duel` | **1,023** | Uses `DuelsService.pickQuestions()` (`APPROVED` + `MCQ_SINGLE`) |
| `ImportBatch` | **1** | Legacy HTTP upload audit record |

### 1.2 External & Prepared Corpus Inventory

| Artifact / Source | Rows / Scope | Reconciliation Status |
| ### 4.5 Enriched Question Structure (`solutionDetails`, `misconceptionTags`, `expectedTimeSec`, `QuestionRelation`)

To power adaptive learning, `LEARN` mode, Mistake Intelligence, and Examiner Intelligence without breaking legacy `solutionEn`/`solutionHi` string consumers:

1. **Structured `solutionDetails` (`solutionDetailsEn Json?`, `solutionDetailsHi Json?`):**
   - Typed schema (`SolutionDetails` in `@testwise/shared`):
     - `stepByStep`: ordered array of `{ stepNumber: number; title?: string; content: string; blocks?: ContentBlock[] }`
     - `shortcutMethod`: optional `{ title?: string; content: string; blocks?: ContentBlock[]; timeSavedSec?: number }` for speed/exam tricks
     - `conceptAndFormula`: `{ summary: string; keyFormulas: string[]; chapterTopicNote?: string }`
     - `whyOthersIncorrect`: map/array keyed by option label (`A..F`) explaining the specific trap or calculation error behind each distractor
     - `commonMistakes`: `string[]` listing frequent student pitfalls
     - `hints`: ordered progressive hints (`Array<{ level: 1 | 2 | 3; text: string; blocks?: ContentBlock[] }>`) unlocked step-by-step in `LEARN` / `PRACTICE` modes
   - Deterministic fallback: `Question.solutionEn` / `Question.solutionHi` remains populated (either directly or synthesized from `solutionDetails.stepByStep`) for legacy exam reviews.
2. **Pedagogical & Timing Metadata on `Question`:**
   - `misconceptionTags String[]`: canonical tags linking distractor errors and conceptual gaps (e.g., `sign-error`, `unit-conversion-trap`, `boundary-condition-missed`, `formula-inversion`) used by Mistake Intelligence and Admin curation.
   - `expectedTimeSec Int?`: curated/AI-estimated target solve time in seconds (baseline before `QuestionCalibration.medianTimeSec` has >= 30 empirical attempts), driving `SPEED` mode budgets, Examiner Intelligence pacing analysis, and Exam Readiness speed scoring.
3. **`QuestionRelation` (Knowledge & Similarity Graph):**
   - Directed typed edges between canonical questions (`id`, `sourceQuestionId`, `targetQuestionId`, `relationType`: `SIMILAR | PREREQUISITE | FOLLOW_UP | VARIATION | SAME_CONCEPT | EASIER_VERSION | HARDER_VERSION | DUPLICATE_OF`, `weight Float?`, `source`: `MANUAL | AI | EMBEDDING`, `note String?`).
   - Powers "Practice Similar", prerequisite fallbacks in `ADAPTIVE`/`LEARN` modes, Smart Question Discovery, and near-duplicate resolution.

--- | ### 4.5 Enriched Question Structure (`solutionDetails`, `misconceptionTags`, `expectedTimeSec`, `QuestionRelation`)

To power adaptive learning, `LEARN` mode, Mistake Intelligence, and Examiner Intelligence without breaking legacy `solutionEn`/`solutionHi` string consumers:

1. **Structured `solutionDetails` (`solutionDetailsEn Json?`, `solutionDetailsHi Json?`):**
   - Typed schema (`SolutionDetails` in `@testwise/shared`):
     - `stepByStep`: ordered array of `{ stepNumber: number; title?: string; content: string; blocks?: ContentBlock[] }`
     - `shortcutMethod`: optional `{ title?: string; content: string; blocks?: ContentBlock[]; timeSavedSec?: number }` for speed/exam tricks
     - `conceptAndFormula`: `{ summary: string; keyFormulas: string[]; chapterTopicNote?: string }`
     - `whyOthersIncorrect`: map/array keyed by option label (`A..F`) explaining the specific trap or calculation error behind each distractor
     - `commonMistakes`: `string[]` listing frequent student pitfalls
     - `hints`: ordered progressive hints (`Array<{ level: 1 | 2 | 3; text: string; blocks?: ContentBlock[] }>`) unlocked step-by-step in `LEARN` / `PRACTICE` modes
   - Deterministic fallback: `Question.solutionEn` / `Question.solutionHi` remains populated (either directly or synthesized from `solutionDetails.stepByStep`) for legacy exam reviews.
2. **Pedagogical & Timing Metadata on `Question`:**
   - `misconceptionTags String[]`: canonical tags linking distractor errors and conceptual gaps (e.g., `sign-error`, `unit-conversion-trap`, `boundary-condition-missed`, `formula-inversion`) used by Mistake Intelligence and Admin curation.
   - `expectedTimeSec Int?`: curated/AI-estimated target solve time in seconds (baseline before `QuestionCalibration.medianTimeSec` has >= 30 empirical attempts), driving `SPEED` mode budgets, Examiner Intelligence pacing analysis, and Exam Readiness speed scoring.
3. **`QuestionRelation` (Knowledge & Similarity Graph):**
   - Directed typed edges between canonical questions (`id`, `sourceQuestionId`, `targetQuestionId`, `relationType`: `SIMILAR | PREREQUISITE | FOLLOW_UP | VARIATION | SAME_CONCEPT | EASIER_VERSION | HARDER_VERSION | DUPLICATE_OF`, `weight Float?`, `source`: `MANUAL | AI | EMBEDDING`, `note String?`).
   - Powers "Practice Similar", prerequisite fallbacks in `ADAPTIVE`/`LEARN` modes, Smart Question Discovery, and near-duplicate resolution.

---: | ### 4.5 Enriched Question Structure (`solutionDetails`, `misconceptionTags`, `expectedTimeSec`, `QuestionRelation`)

To power adaptive learning, `LEARN` mode, Mistake Intelligence, and Examiner Intelligence without breaking legacy `solutionEn`/`solutionHi` string consumers:

1. **Structured `solutionDetails` (`solutionDetailsEn Json?`, `solutionDetailsHi Json?`):**
   - Typed schema (`SolutionDetails` in `@testwise/shared`):
     - `stepByStep`: ordered array of `{ stepNumber: number; title?: string; content: string; blocks?: ContentBlock[] }`
     - `shortcutMethod`: optional `{ title?: string; content: string; blocks?: ContentBlock[]; timeSavedSec?: number }` for speed/exam tricks
     - `conceptAndFormula`: `{ summary: string; keyFormulas: string[]; chapterTopicNote?: string }`
     - `whyOthersIncorrect`: map/array keyed by option label (`A..F`) explaining the specific trap or calculation error behind each distractor
     - `commonMistakes`: `string[]` listing frequent student pitfalls
     - `hints`: ordered progressive hints (`Array<{ level: 1 | 2 | 3; text: string; blocks?: ContentBlock[] }>`) unlocked step-by-step in `LEARN` / `PRACTICE` modes
   - Deterministic fallback: `Question.solutionEn` / `Question.solutionHi` remains populated (either directly or synthesized from `solutionDetails.stepByStep`) for legacy exam reviews.
2. **Pedagogical & Timing Metadata on `Question`:**
   - `misconceptionTags String[]`: canonical tags linking distractor errors and conceptual gaps (e.g., `sign-error`, `unit-conversion-trap`, `boundary-condition-missed`, `formula-inversion`) used by Mistake Intelligence and Admin curation.
   - `expectedTimeSec Int?`: curated/AI-estimated target solve time in seconds (baseline before `QuestionCalibration.medianTimeSec` has >= 30 empirical attempts), driving `SPEED` mode budgets, Examiner Intelligence pacing analysis, and Exam Readiness speed scoring.
3. **`QuestionRelation` (Knowledge & Similarity Graph):**
   - Directed typed edges between canonical questions (`id`, `sourceQuestionId`, `targetQuestionId`, `relationType`: `SIMILAR | PREREQUISITE | FOLLOW_UP | VARIATION | SAME_CONCEPT | EASIER_VERSION | HARDER_VERSION | DUPLICATE_OF`, `weight Float?`, `source`: `MANUAL | AI | EMBEDDING`, `note String?`).
   - Powers "Practice Similar", prerequisite fallbacks in `ADAPTIVE`/`LEARN` modes, Smart Question Discovery, and near-duplicate resolution.

--- |
| `all_questions_clean.csv` (v1) | 2,256 | **100% subset** (`2,256 / 2,256` IDs overlap `all_questions_clean_v4.csv`, `0` v1-only rows) |
| `all_questions_clean_v4.csv` (v4) | 83,272 | Authoritative raw corpus (`sha256: d8089106fd42e805e987dbcaa8ece1e5f8dfba2057f99800965b40503de4bdeb`), 14 exams, 54 source-derived subjects, 487 chapters, 784 papers, years 1994–2026 |
| `questions.csv` / `questions_review.csv` / `questions_review_v4.csv` | 2,188 / 57 / 5 | Early/intermediate scrape & review snapshots |
| `apps/api/prisma/content/data/jee-advanced.json` & `medmcqa.json` | 467 / 1,200 | Already seeded in local DB via `apps/api/prisma/seed-real.ts` (`JEEADV-*`, `MEDMCQA-*`) |
| `data/question-bank-v4/` | 23,138 | Earlier JEE Main/Adv/NEET subset build (22,460 packaged, 677 held, 1 asset pending) |
| `data/question-bank-v4-recheck-20261117/` & `data/question-bank-v4-rechecked-20261117/` | 83,272 | Intermediate 83,272-row preparation builds |
| `data/question-bank-v4-verified-20261117/` | 83,272 | Latest verified build (`independent-verification.json`: `PASS`, 5,106 checks): **79,809** packaged Draft rows (`75,032` text-only + `4,777` with verified image ZIPs across 94 CSVs, 94 `.xlsx`, 13 ZIPs), **3,460** held for editorial/layout review, **3** asset-blocked (`10,175 / 10,181` images valid). **0 imported to DB yet (`PYQBOX-*` = 0)** |
| `data/solution-site-audit-20261117/` | 47,910 | Audited all 47,910 missing-solution rows: **0** recoverable on live source site (`46,106` key-only + `1,804` placeholder; `1,795` false-positive `has_solution=TRUE` flags) |
| `data/hindi-solution-pilot-20261117/` | 18 | Pilot generation with `gemini-3-8-flash` (`16` draft candidates, `2` source holds; `expert_review_completed: false`, `full_corpus_started: false`) |

### 1.3 Verified LaTeX, Markup, and Asset Complexity in `all_questions_clean_v4.csv`

- **Question types:** `MCQ_SINGLE` 76,898 · `NUMERIC` 5,460 (`4,609` scalar, `841` closed interval, `10` disjoint/unsupported) · `MCQ_MULTI` 914.
- **Content gaps & holds:** `0` Hindi translations (`83,272` pending), `47,910` missing solutions, `56,419` missing fine topics, `15,140` generic/mixed taxonomy review flags (`gate-ec-mixed` 2,307, `gate-da-mixed` 130), `59,654` difficulty defaulted to `MEDIUM`, `83,272` `licence_unverified` & `practice_scoring` (+1/0), `1,321` exact duplicate occurrences (`1,320` groups), `1,490` secondary whitespace-normalized duplicate candidate groups (`169` cross-exam).
- **Layout holds:** `1,086` `option_images_need_layout`, `543` `question_multiple_images_need_layout`, `25` `solution_multiple_images_need_layout` (`1,654` rows blocked by single-image/text-only option fields).
- **Math & HTML patterns:** `5,456` rows use display math (`$$...$$`), `4,304` `\begin{...}` environments (`bmatrix`: 1,437, `array`: 1,412, `vmatrix`: 651, `pmatrix`: 301, `matrix`: 178, `aligned`: 171, `cases`: 150, `gathered`: 4), `183,321` `\frac`, `7,611` `\dfrac`, `9,443` `\overset`, `93` unbalanced `$` notes, and `21` rows with inline HTML tags (`2` `<img>`).

### 4.5 Enriched Question Structure (`solutionDetails`, `misconceptionTags`, `expectedTimeSec`, `QuestionRelation`)

To power adaptive learning, `LEARN` mode, Mistake Intelligence, and Examiner Intelligence without breaking legacy `solutionEn`/`solutionHi` string consumers:

1. **Structured `solutionDetails` (`solutionDetailsEn Json?`, `solutionDetailsHi Json?`):**
   - Typed schema (`SolutionDetails` in `@testwise/shared`):
     - `stepByStep`: ordered array of `{ stepNumber: number; title?: string; content: string; blocks?: ContentBlock[] }`
     - `shortcutMethod`: optional `{ title?: string; content: string; blocks?: ContentBlock[]; timeSavedSec?: number }` for speed/exam tricks
     - `conceptAndFormula`: `{ summary: string; keyFormulas: string[]; chapterTopicNote?: string }`
     - `whyOthersIncorrect`: map/array keyed by option label (`A..F`) explaining the specific trap or calculation error behind each distractor
     - `commonMistakes`: `string[]` listing frequent student pitfalls
     - `hints`: ordered progressive hints (`Array<{ level: 1 | 2 | 3; text: string; blocks?: ContentBlock[] }>`) unlocked step-by-step in `LEARN` / `PRACTICE` modes
   - Deterministic fallback: `Question.solutionEn` / `Question.solutionHi` remains populated (either directly or synthesized from `solutionDetails.stepByStep`) for legacy exam reviews.
2. **Pedagogical & Timing Metadata on `Question`:**
   - `misconceptionTags String[]`: canonical tags linking distractor errors and conceptual gaps (e.g., `sign-error`, `unit-conversion-trap`, `boundary-condition-missed`, `formula-inversion`) used by Mistake Intelligence and Admin curation.
   - `expectedTimeSec Int?`: curated/AI-estimated target solve time in seconds (baseline before `QuestionCalibration.medianTimeSec` has >= 30 empirical attempts), driving `SPEED` mode budgets, Examiner Intelligence pacing analysis, and Exam Readiness speed scoring.
3. **`QuestionRelation` (Knowledge & Similarity Graph):**
   - Directed typed edges between canonical questions (`id`, `sourceQuestionId`, `targetQuestionId`, `relationType`: `SIMILAR | PREREQUISITE | FOLLOW_UP | VARIATION | SAME_CONCEPT | EASIER_VERSION | HARDER_VERSION | DUPLICATE_OF`, `weight Float?`, `source`: `MANUAL | AI | EMBEDDING`, `note String?`).
   - Powers "Practice Similar", prerequisite fallbacks in `ADAPTIVE`/`LEARN` modes, Smart Question Discovery, and near-duplicate resolution.

---

## 2. End-to-End Architecture

```mermaid
flowchart TB
  subgraph Sources["Ingestion & Authoring"]
    CSV["83,272 Corpus + Verified Batches"]
    CLI["Bulk Ingestion CLI\n(inventory/validate/classify/import/resume/verify)"]
    ADMIN["Admin Question Bank Manager\n(Editor + Triage + AI Monitor)"]
  end

  subgraph Core["PostgreSQL + Object Storage"]
    TAX["5-Level Syllabus Hierarchy\nExam -> Subject -> Chapter -> Topic -> Subtopic\nExamSubject + ExamSyllabusNode + QuestionClassification"]
    QB["Canonical Question Bank\nQuestion + QuestionPassage + ContentBlock[] + AnswerSpec\nsolutionDetails + misconceptionTags + expectedTimeSec + QuestionRelation\nQuestionAsset + QuestionSource + QuestionTranslation + QuestionCalibration"]
    ASSETS["Content-Addressed Asset Store (sha256)\nLocal / S3-R2 Adapter"]
  end

  subgraph Async["Background Worker & AI Pipeline"]
    ENR["Async Enrichment Queue (AiEnrichmentJob)\nClassify -> Solve & Key-Challenge -> Enrich solutionDetails/Tags -> Hindi Translate -> Calibrate"]
    CAL["Calibration Aggregator\n(AttemptAnswer + PracticeAnswer + DuelAnswer)"]
  end

  subgraph Runtime["Student Question Center API & Exam Runtime (apps/mobile Deferred)"]
    RENDER["Shared QuestionContentRenderer\n(Web KaTeX built now; Mobile Hybrid WebView deferred post-80k API+Admin)"]
    PRACTICE["Student Question Center API (Explore, For You, 9 Modes, Library, Error Reports)\n+ Intelligent Engines (Knowledge Map NOT_STARTED..MASTERED, SRS, Mistake, Examiner, Discovery, Readiness)"]
    PET["Pet Intelligence\nWeak-Node Telemetry + Deep Links (API ready; Mobile UI deferred)"]
    EXAM["Existing Exams / Tournaments / Duels\n(Frozen Attempt.paper + scoring.ts preserved)"]
  end

  CSV --> CLI --> QB
  CLI --> ASSETS
  ADMIN --> QB
  TAX --> QB
  QB --> ENR --> QB
  CAL --> QB
  QB --> PRACTICE --> RENDER
  QB --> EXAM --> RENDER
  PRACTICE --> PET
  CAL --> PET
```

### 4.5 Enriched Question Structure (`solutionDetails`, `misconceptionTags`, `expectedTimeSec`, `QuestionRelation`)

To power adaptive learning, `LEARN` mode, Mistake Intelligence, and Examiner Intelligence without breaking legacy `solutionEn`/`solutionHi` string consumers:

1. **Structured `solutionDetails` (`solutionDetailsEn Json?`, `solutionDetailsHi Json?`):**
   - Typed schema (`SolutionDetails` in `@testwise/shared`):
     - `stepByStep`: ordered array of `{ stepNumber: number; title?: string; content: string; blocks?: ContentBlock[] }`
     - `shortcutMethod`: optional `{ title?: string; content: string; blocks?: ContentBlock[]; timeSavedSec?: number }` for speed/exam tricks
     - `conceptAndFormula`: `{ summary: string; keyFormulas: string[]; chapterTopicNote?: string }`
     - `whyOthersIncorrect`: map/array keyed by option label (`A..F`) explaining the specific trap or calculation error behind each distractor
     - `commonMistakes`: `string[]` listing frequent student pitfalls
     - `hints`: ordered progressive hints (`Array<{ level: 1 | 2 | 3; text: string; blocks?: ContentBlock[] }>`) unlocked step-by-step in `LEARN` / `PRACTICE` modes
   - Deterministic fallback: `Question.solutionEn` / `Question.solutionHi` remains populated (either directly or synthesized from `solutionDetails.stepByStep`) for legacy exam reviews.
2. **Pedagogical & Timing Metadata on `Question`:**
   - `misconceptionTags String[]`: canonical tags linking distractor errors and conceptual gaps (e.g., `sign-error`, `unit-conversion-trap`, `boundary-condition-missed`, `formula-inversion`) used by Mistake Intelligence and Admin curation.
   - `expectedTimeSec Int?`: curated/AI-estimated target solve time in seconds (baseline before `QuestionCalibration.medianTimeSec` has >= 30 empirical attempts), driving `SPEED` mode budgets, Examiner Intelligence pacing analysis, and Exam Readiness speed scoring.
3. **`QuestionRelation` (Knowledge & Similarity Graph):**
   - Directed typed edges between canonical questions (`id`, `sourceQuestionId`, `targetQuestionId`, `relationType`: `SIMILAR | PREREQUISITE | FOLLOW_UP | VARIATION | SAME_CONCEPT | EASIER_VERSION | HARDER_VERSION | DUPLICATE_OF`, `weight Float?`, `source`: `MANUAL | AI | EMBEDDING`, `note String?`).
   - Powers "Practice Similar", prerequisite fallbacks in `ADAPTIVE`/`LEARN` modes, Smart Question Discovery, and near-duplicate resolution.

---

## 3. Syllabus Hierarchy Design

### 3.1 Problem with Current Schema
`apps/api/prisma/schema.prisma` models only `Exam`, `Subject`, and `Topic` (`Subject -> Topic`), with `Question.examId` (nullable), `Question.subjectId`, and `Question.topicId` (nullable). This breaks down at scale:
1. A canonical subject (e.g., `physics`, `mathematics`, `general-awareness`) is shared across multiple exams (`jee-main`, `jee-advanced`, `neet`, `iat`, `class-11`, `class-12`), yet each exam has its own syllabus scope, weightage, and chapter naming.
2. Source data has 4–5 structural levels (`Exam -> Subject -> Chapter -> Fine Topic -> Subtopic`), forcing 487 chapters into `Topic` and leaving 56,419 fine topics stranded in `catalog.json` / truncated `tags`.
3. Source-derived mixed buckets (`gate-ec-mixed`: 2,307 rows, `gate-da-mixed`: 130 rows, `web-technology-only-for-isro-cse`: 26 rows) polluted canonical `Subject` definitions.

### 3.2 Target 5-Level Hierarchy Model
Maintain backward-compatible `Exam`, `Subject`, and `Topic` tables while introducing the complete **5-level hierarchy (`Exam -> Subject -> Chapter -> Topic -> Subtopic`)**:

1. **`ExamSubject` (many-to-many join between `Exam` and canonical `Subject`):**
   - Fields: `id`, `examId`, `subjectId`, `displayNameEn`, `displayNameHi`, `sortOrder`, `weightagePercent`, `active`.
   - Unique key: `(examId, subjectId)`.
   - Eliminates duplicate subject records per exam while allowing exam-specific labels and display order.
2. **`Chapter` (under canonical `Subject`):**
   - Fields: `id`, `subjectId`, `slug`, `nameEn`, `nameHi`, `classLevelMin`, `classLevelMax`, `sortOrder`, `active`.
   - Unique key: `(subjectId, slug)`.
3. **`Topic` (refined under `Chapter` + backward-compatible `subjectId`):**
   - Existing `Topic.subjectId` stays intact (non-null) so all 87 existing topics and legacy filters keep working.
   - Add nullable `chapterId` (`Chapter?`) + `sortOrder` + `isLegacyChapterAlias` flag so imported chapter-level topics can link cleanly or be promoted to `Chapter` with `Topic` children.
4. **`Subtopic` (under `Topic`):**
   - Fields: `id`, `topicId`, `slug`, `nameEn`, `nameHi`, `sortOrder`.
   - Unique key: `(topicId, slug)`.
5. **`ExamSyllabusNode` (materialized tree per exam):**
   - Unifies exam-specific syllabus browsing (`Exam -> ExamSubject -> Chapter -> Topic -> Subtopic`) into a self-referencing/path-indexed node table (`id`, `examId`, `parentId`, `depth`, `nodeType`: `SUBJECT|CHAPTER|TOPIC|SUBTOPIC`, `subjectId`, `chapterId`, `topicId`, `subtopicId`, `pathSlugs`, `weightage`, `pyqCount`, `approvedCount`, `sortOrder`).
   - Enables O(1) subtree counts, fast practice filter drawers, and Pet weak-node targeting.
6. **`QuestionClassification` (multi-exam / multi-node taxonomy links):**
   - Fields: `id`, `questionId`, `examId`, `subjectId`, `chapterId`, `topicId`, `subtopicId`, `syllabusNodeId`, `isPrimary` (`Boolean`), `source` (`MANUAL|IMPORT|AI_CLASSIFIED`), `confidence` (`Float?`), `verifiedById`.
   - Preserves `Question.examId`, `Question.subjectId`, and `Question.topicId` as synchronized primary columns (plus `Question.chapterId`, `Question.subtopicId`) so legacy queries (`TestsService`, `DuelsService`, `AttemptsService.analytics`) continue working unchanged.

### 4.5 Enriched Question Structure (`solutionDetails`, `misconceptionTags`, `expectedTimeSec`, `QuestionRelation`)

To power adaptive learning, `LEARN` mode, Mistake Intelligence, and Examiner Intelligence without breaking legacy `solutionEn`/`solutionHi` string consumers:

1. **Structured `solutionDetails` (`solutionDetailsEn Json?`, `solutionDetailsHi Json?`):**
   - Typed schema (`SolutionDetails` in `@testwise/shared`):
     - `stepByStep`: ordered array of `{ stepNumber: number; title?: string; content: string; blocks?: ContentBlock[] }`
     - `shortcutMethod`: optional `{ title?: string; content: string; blocks?: ContentBlock[]; timeSavedSec?: number }` for speed/exam tricks
     - `conceptAndFormula`: `{ summary: string; keyFormulas: string[]; chapterTopicNote?: string }`
     - `whyOthersIncorrect`: map/array keyed by option label (`A..F`) explaining the specific trap or calculation error behind each distractor
     - `commonMistakes`: `string[]` listing frequent student pitfalls
     - `hints`: ordered progressive hints (`Array<{ level: 1 | 2 | 3; text: string; blocks?: ContentBlock[] }>`) unlocked step-by-step in `LEARN` / `PRACTICE` modes
   - Deterministic fallback: `Question.solutionEn` / `Question.solutionHi` remains populated (either directly or synthesized from `solutionDetails.stepByStep`) for legacy exam reviews.
2. **Pedagogical & Timing Metadata on `Question`:**
   - `misconceptionTags String[]`: canonical tags linking distractor errors and conceptual gaps (e.g., `sign-error`, `unit-conversion-trap`, `boundary-condition-missed`, `formula-inversion`) used by Mistake Intelligence and Admin curation.
   - `expectedTimeSec Int?`: curated/AI-estimated target solve time in seconds (baseline before `QuestionCalibration.medianTimeSec` has >= 30 empirical attempts), driving `SPEED` mode budgets, Examiner Intelligence pacing analysis, and Exam Readiness speed scoring.
3. **`QuestionRelation` (Knowledge & Similarity Graph):**
   - Directed typed edges between canonical questions (`id`, `sourceQuestionId`, `targetQuestionId`, `relationType`: `SIMILAR | PREREQUISITE | FOLLOW_UP | VARIATION | SAME_CONCEPT | EASIER_VERSION | HARDER_VERSION | DUPLICATE_OF`, `weight Float?`, `source`: `MANUAL | AI | EMBEDDING`, `note String?`).
   - Powers "Practice Similar", prerequisite fallbacks in `ADAPTIVE`/`LEARN` modes, Smart Question Discovery, and near-duplicate resolution.

---

## 4. Canonical Question Model & Publication Gates

### 4.1 Rich Content Blocks (`ContentBlock[]`)
To resolve the 1,654 layout-held questions (1,086 option images, 543 multi-image stems, 25 multi-image solutions) and 21 HTML markup rows without breaking `Attempt.paper`:

```ts
type ContentBlock =
  | { type: 'text'; format: 'plain_latex' | 'markdown_latex'; text: string }
  | { type: 'math'; display: boolean; tex: string }
  | { type: 'image'; assetId: string; url: string; alt?: string; width?: number; height?: number; caption?: string; placement?: 'inline' | 'block' }
  | { type: 'table'; headers: string[]; rows: string[][]; caption?: string }
  | { type: 'code'; language?: string; code: string }
  | { type: 'callout'; tone: 'note' | 'passage' | 'assertion'; title?: string; blocks: ContentBlock[] };
```

- **Storage & Passage / Image-Based Question Support:**
  - `Question`: retain `textEn`, `textHi`, `solutionEn`, `solutionHi`, `imageUrl`, `solutionImageUrl` as canonical fallback/search strings AND add `stemBlocksEn Json?`, `stemBlocksHi Json?`, `solutionBlocksEn Json?`, `solutionBlocksHi Json?`, `hasRichBlocks Boolean @default(false)`, `renderComplexity String @default("SIMPLE")`, `isImageBased Boolean @default(false)`, `passageId String?`, and `passageOrder Int?`.
  - `QuestionPassage`: first-class comprehension / shared-stimulus passage entity (`id`, `slug`, `titleEn`, `titleHi`, `bodyEn`, `bodyHi`, `bodyBlocksEn Json?`, `bodyBlocksHi Json?`, `imageUrl`, `examId`, `subjectId`, `chapterId`, `topicId`, `subtopicId`, `sourceId`, `status`) so multi-question comprehension sets (RC, DI, Caselets, Linked-Comprehension JEE/GATE items) share one canonical passage stimulus (`Question.passageId -> QuestionPassage.id`, ordered by `passageOrder`).
  - `QuestionOption`: retain `label`, `textEn`, `textHi`, `sortOrder` AND add `imageUrl String?`, `blocksEn Json?`, `blocksHi Json?`.
  - Image-based questions (visual stems, diagram/graph/circuit questions, option-image sets, and multi-image solutions) bind every media asset via `QuestionAssetLink` (`STEM`, `PASSAGE`, `OPTION_A..F`, `SOLUTION`) and `ContentBlock` `{ type: 'image' }`.
  - When a question has only simple text + optional single image, `blocks` can be derived or stored symmetrically; when it has passages, multiple images, option images, or tables, `blocks` is authoritative and `textEn`/`imageUrl` hold deterministic summaries/first-image fallbacks for legacy clients.

### 4.2 Lossless `AnswerSpec` & Scoring Fidelity
Keep `correctLabels`, `correctNumeric`, `numericTolerance`, `marks`, `negativeMarks` on `Question`, and add structured `answerSpec Json?` (`AnswerSpec` discriminated union in `@testwise/shared`):
- `MCQ_SINGLE`: `{ kind: 'MCQ_SINGLE', correctLabels: [Label] }`
- `MCQ_MULTI`: `{ kind: 'MCQ_MULTI', correctLabels: Label[] }`
- `NUMERIC_SCALAR`: `{ kind: 'NUMERIC_SCALAR', value: number, tolerance: number }`
- `NUMERIC_INTERVAL`: `{ kind: 'NUMERIC_INTERVAL', min: number, max: number, minInclusive: boolean, maxInclusive: boolean, midpoint: number, tolerance: number }` (losslessly preserves the 841 closed intervals from v4!)
- `NUMERIC_SET`: `{ kind: 'NUMERIC_SET', items: Array<{ value: number; tolerance: number } | { min: number; max: number }> }` (unblocks the 10 disjoint/alternative numeric questions!).

Also add `QuestionMarkingProfile` / `scoringSource` (`OFFICIAL_PAPER | PRACTICE_DEFAULT | CUSTOM`) on `Question` and `QuestionSource` so `+1/0` practice defaults are never conflated with official `+4/-1` or `+3/-1` paper marking.

### 4.3 `QuestionAsset`, `QuestionSource`, `QuestionTranslation`, and `QuestionCalibration`

1. **`QuestionAsset`:**
   - Content-addressed asset registry: `id`, `sha256` (`@unique`), `mimeType`, `ext`, `byteSize`, `width`, `height`, `storageKey`, `publicUrl`, `originUrl`, `status` (`VERIFIED|FAILED|BLOCKED`), `error`.
   - Join table `QuestionAssetLink` (`questionId`, `assetId`, `role`: `STEM|OPTION_A..F|SOLUTION`, `sortOrder`) enables safe deduplication across all 10,175 verified images and clean S3/R2 migration.
2. **`QuestionSource`:**
   - Preserves multi-paper provenance without duplicating canonical questions: `id`, `questionId`, `externalRefId` (e.g. `PYQBOX-...`), `sourceSystem`, `examSlug`, `paperName`, `year`, `shift`, `sourceUrl`, `officialKeyRaw`, `fingerprint`, `rawArchive Json?`.
   - Allows one canonical `Question` to track every exam/paper occurrence (including the 1,320 duplicate groups and 169 cross-exam candidates).
3. **`QuestionTranslation`:**
   - Tracks per-language translation lifecycle independently of `Question.status`: `id`, `questionId`, `language` (`HI`, extensible), `stemText`, `stemBlocks`, `optionsJson`, `solutionText`, `solutionBlocks`, `status` (`MISSING|AI_DRAFT|IN_REVIEW|REVIEWED|REJECTED`), `provider`, `model`, `formulaCheckPassed`, `reviewerId`, `reviewedAt`, `reviewNote`.
   - Prevents machine-translated Hindi drafts from silently leaking to students before formula preservation & reviewer gates pass.
4. **`QuestionCalibration` (and telemetry rollups):**
   - Fields: `questionId` (`@id`), `aiDifficulty`, `aiEstimatedTimeSec`, `empiricalDifficulty`, `attemptCount`, `correctCount`, `skipCount`, `avgTimeSec`, `medianTimeSec`, `p25TimeSec`, `p75TimeSec`, `discriminationIndex`, `distractorStats Json`, `duelEligible Boolean`, `calibratedAt`.
   - Updated asynchronously from `AttemptAnswer`, `DuelAnswer`, and `PracticeAnswer`.

### 4.4 Editorial, Quality, and Licence Publication Gates

Extend `Question` with explicit governance fields:
- `editorialState`: `IMPORTED_DRAFT | NEEDS_LAYOUT_FIX | NEEDS_TAXONOMY | NEEDS_KEY_VERIFICATION | READY_FOR_REVIEW | APPROVED | REJECTED | RETIRED` (mapped to `QuestionStatus` so `APPROVED` remains the single runtime gate for `TestsService`, `DuelsService`, and `PracticeService`).
- `licenceStatus`: `VERIFIED_OWN | VERIFIED_OPEN | VERIFIED_LICENSED | UNVERIFIED_PYQ | RESTRICTED | UNKNOWN`.
- `qualityFlags`: `String[]` (normalized hold/note codes from `report.json`).
- `contentFingerprint` (`String @index`) & `normalizedStemHash` (`String @index`).
- `solutionState`: `MISSING | PLACEHOLDER_CLEARED | AI_DRAFT | VERIFIED`.

**Publication Gate Rules (`QuestionsService.review` & Practice/Test/Duel Queries):**
- A question CANNOT transition to `APPROVED` if:
  1. `qualityFlags` contains any blocking structural flag (`empty_prompt`, `invalid_text_character`, `field_length_limit`, `incomplete_four_option_source`, `figure_reference_without_asset`, `unsupported_image_url`, `numeric_answer_requires_review`, `solution_key_discrepancy_candidate`, `source_official_key_disputed`, `option_images_need_layout` without verified `blocks`).
  2. `licenceStatus` is `RESTRICTED` or `UNKNOWN` when `requireLicenceClearance` policy is enabled for commercial/paid/tournament placement.
  3. Answer validation (`validateQuestionAnswer` / `AnswerSpec`) fails.
  4. Segregation of duties check fails (`createdById === admin.id` for non-`SUPER_ADMIN`).
- Duels additionally require `type = 'MCQ_SINGLE'`, `duelEligible = true` (no multi-paragraph/multi-table stems exceeding duel time budget), and verified media assets.

### 4.5 Enriched Question Structure (`solutionDetails`, `misconceptionTags`, `expectedTimeSec`, `QuestionRelation`)

To power adaptive learning, `LEARN` mode, Mistake Intelligence, and Examiner Intelligence without breaking legacy `solutionEn`/`solutionHi` string consumers:

1. **Structured `solutionDetails` (`solutionDetailsEn Json?`, `solutionDetailsHi Json?`):**
   - Typed schema (`SolutionDetails` in `@testwise/shared`):
     - `stepByStep`: ordered array of `{ stepNumber: number; title?: string; content: string; blocks?: ContentBlock[] }`
     - `shortcutMethod`: optional `{ title?: string; content: string; blocks?: ContentBlock[]; timeSavedSec?: number }` for speed/exam tricks
     - `conceptAndFormula`: `{ summary: string; keyFormulas: string[]; chapterTopicNote?: string }`
     - `whyOthersIncorrect`: map/array keyed by option label (`A..F`) explaining the specific trap or calculation error behind each distractor
     - `commonMistakes`: `string[]` listing frequent student pitfalls
     - `hints`: ordered progressive hints (`Array<{ level: 1 | 2 | 3; text: string; blocks?: ContentBlock[] }>`) unlocked step-by-step in `LEARN` / `PRACTICE` modes
   - Deterministic fallback: `Question.solutionEn` / `Question.solutionHi` remains populated (either directly or synthesized from `solutionDetails.stepByStep`) for legacy exam reviews.
2. **Pedagogical & Timing Metadata on `Question`:**
   - `misconceptionTags String[]`: canonical tags linking distractor errors and conceptual gaps (e.g., `sign-error`, `unit-conversion-trap`, `boundary-condition-missed`, `formula-inversion`) used by Mistake Intelligence and Admin curation.
   - `expectedTimeSec Int?`: curated/AI-estimated target solve time in seconds (baseline before `QuestionCalibration.medianTimeSec` has >= 30 empirical attempts), driving `SPEED` mode budgets, Examiner Intelligence pacing analysis, and Exam Readiness speed scoring.
3. **`QuestionRelation` (Knowledge & Similarity Graph):**
   - Directed typed edges between canonical questions (`id`, `sourceQuestionId`, `targetQuestionId`, `relationType`: `SIMILAR | PREREQUISITE | FOLLOW_UP | VARIATION | SAME_CONCEPT | EASIER_VERSION | HARDER_VERSION | DUPLICATE_OF`, `weight Float?`, `source`: `MANUAL | AI | EMBEDDING`, `note String?`).
   - Powers "Practice Similar", prerequisite fallbacks in `ADAPTIVE`/`LEARN` modes, Smart Question Discovery, and near-duplicate resolution.

---

## 5. Shared `QuestionContentRenderer` (Web + Mobile)

### 5.1 Design Goal
Eliminate rendering divergence between `apps/admin/src/components/MathText.tsx` and `apps/mobile/src/lib/math.ts`, render all `ContentBlock[]` (multi-image stems, option images, solution images, tables, code blocks), and handle all 4,304 `\begin{...}` environments and 5,456 `$$...$$` display math questions cleanly on mobile without sacrificing 60fps list scrolling.

### 5.2 Architecture (`packages/shared` parser + platform renderers)
1. **Shared AST / Normalizer in `packages/shared/src/content-blocks.ts`:**
   - Normalizes legacy (`textEn`, `imageUrl`, `options[]`) OR canonical (`stemBlocks`, `solutionBlocks`, `option.blocks`) into a single `NormalizedContent` representation.
   - Implements a deterministic LaTeX tokenizer (`tokenizeMathText`) supporting `$...$`, `$$...$$`, `\\$`, currency disambiguation (`$10 and $20`), and unbalanced-delimiter recovery.
   - Detects `needsRichMathRenderer(text)`: returns `true` when text contains `$$...$$`, `\begin{...}`, `\overset`, `\underset`, nested `\frac`, matrices, `\binom`, or HTML tables/markup.
2. **Web (`apps/admin` + Expo Web):**
   - Renders `ContentBlock[]` with KaTeX (`katex.renderToString(..., { throwOnError: false, strict: false, trust: false })`).
   - Any HTML fragments in legacy data (the 21 rows in v4) are sanitized through a strict allowlist sanitizer (stripping `<script>`, `<iframe>`, `on*` event attributes, `javascript:` URLs; allowing safe `<table>`, `<tr>`, `<td>`, `<th>`, `<p>`, `<br>`, `<sup>`, `<sub>`, `<b>`, `<i>`, `<ul>`, `<ol>`, `<li>`, `<code>`, `<pre>`).
   - Images resolve via canonical URL / CDN base and render with accessible alt text and zoom modal support.
3. **Mobile Native (`apps/mobile` — Deferred Post-~80k API + Admin Verification):**
   > **Deferral Gate:** All `apps/mobile` Student Frontend work (including the mobile `QuestionContentRenderer` integration, Student Question Center screens, and mobile Pet UI deep-links) is **explicitly deferred** until the Backend API (`apps/api`) and Admin Panel (`apps/admin`) are completely built, ingested, and verified for ~80k questions. The shared parser/normalizer (`packages/shared`) and Web renderer (`apps/admin`) are built first so all ~80k questions can be inspected and verified in Admin before mobile work begins.
   - **Target Two-Tier Hybrid Pipeline (when mobile phase begins):**
     - **Tier 1 (Fast Native Path):** Plain text + simple inline Unicode math (`formatMath` upgraded for safe subscripts/superscripts/symbols) renders synchronously in React Native `<AppText>` for feed cards, duel countdown headers, and simple options — zero WebView lag.
     - **Tier 2 (Full KaTeX Block / Complex Math Path):** Whenever `needsRichMathRenderer` triggers (`$$...$$`, `\begin{bmatrix/array/aligned/cases}`, nested fractions, `\overset`, tables, or HTML), renders via a pooled/autosized KaTeX WebView (`react-native-webview`, already in `apps/mobile/package.json` v13.16.1) using bundled local KaTeX CSS/JS (offline-safe, zero CDN dependency) with sanitized HTML and measured dynamic height, or native table grid for `type: 'table'` blocks.
   - **Media & Passage parity:** `ReviewItem.tsx`, `exam/[attemptId].tsx`, `duels/play.tsx`, and new Question Center views will render `QuestionContentRenderer` for `QuestionPassage`, stem, options (including `option.imageUrl` / `option.blocks`), and `solutionDetails` + `solutionImageUrl`.

### 4.5 Enriched Question Structure (`solutionDetails`, `misconceptionTags`, `expectedTimeSec`, `QuestionRelation`)

To power adaptive learning, `LEARN` mode, Mistake Intelligence, and Examiner Intelligence without breaking legacy `solutionEn`/`solutionHi` string consumers:

1. **Structured `solutionDetails` (`solutionDetailsEn Json?`, `solutionDetailsHi Json?`):**
   - Typed schema (`SolutionDetails` in `@testwise/shared`):
     - `stepByStep`: ordered array of `{ stepNumber: number; title?: string; content: string; blocks?: ContentBlock[] }`
     - `shortcutMethod`: optional `{ title?: string; content: string; blocks?: ContentBlock[]; timeSavedSec?: number }` for speed/exam tricks
     - `conceptAndFormula`: `{ summary: string; keyFormulas: string[]; chapterTopicNote?: string }`
     - `whyOthersIncorrect`: map/array keyed by option label (`A..F`) explaining the specific trap or calculation error behind each distractor
     - `commonMistakes`: `string[]` listing frequent student pitfalls
     - `hints`: ordered progressive hints (`Array<{ level: 1 | 2 | 3; text: string; blocks?: ContentBlock[] }>`) unlocked step-by-step in `LEARN` / `PRACTICE` modes
   - Deterministic fallback: `Question.solutionEn` / `Question.solutionHi` remains populated (either directly or synthesized from `solutionDetails.stepByStep`) for legacy exam reviews.
2. **Pedagogical & Timing Metadata on `Question`:**
   - `misconceptionTags String[]`: canonical tags linking distractor errors and conceptual gaps (e.g., `sign-error`, `unit-conversion-trap`, `boundary-condition-missed`, `formula-inversion`) used by Mistake Intelligence and Admin curation.
   - `expectedTimeSec Int?`: curated/AI-estimated target solve time in seconds (baseline before `QuestionCalibration.medianTimeSec` has >= 30 empirical attempts), driving `SPEED` mode budgets, Examiner Intelligence pacing analysis, and Exam Readiness speed scoring.
3. **`QuestionRelation` (Knowledge & Similarity Graph):**
   - Directed typed edges between canonical questions (`id`, `sourceQuestionId`, `targetQuestionId`, `relationType`: `SIMILAR | PREREQUISITE | FOLLOW_UP | VARIATION | SAME_CONCEPT | EASIER_VERSION | HARDER_VERSION | DUPLICATE_OF`, `weight Float?`, `source`: `MANUAL | AI | EMBEDDING`, `note String?`).
   - Powers "Practice Similar", prerequisite fallbacks in `ADAPTIVE`/`LEARN` modes, Smart Question Discovery, and near-duplicate resolution.

---

## 6. Resumable Bulk Ingestion CLI

To ingest 83,272 questions safely (versus the existing 5,000-row HTTP endpoint in `ImportService`), implement a CLI toolchain (`apps/api/src/cli/question-bank.ts` / `scripts/question-bank/`) with SQLite/Postgres checkpoint persistence (`ImportJob`, `ImportCheckpoint`):

| Command | Responsibility | Key Guarantees |
| ### 4.5 Enriched Question Structure (`solutionDetails`, `misconceptionTags`, `expectedTimeSec`, `QuestionRelation`)

To power adaptive learning, `LEARN` mode, Mistake Intelligence, and Examiner Intelligence without breaking legacy `solutionEn`/`solutionHi` string consumers:

1. **Structured `solutionDetails` (`solutionDetailsEn Json?`, `solutionDetailsHi Json?`):**
   - Typed schema (`SolutionDetails` in `@testwise/shared`):
     - `stepByStep`: ordered array of `{ stepNumber: number; title?: string; content: string; blocks?: ContentBlock[] }`
     - `shortcutMethod`: optional `{ title?: string; content: string; blocks?: ContentBlock[]; timeSavedSec?: number }` for speed/exam tricks
     - `conceptAndFormula`: `{ summary: string; keyFormulas: string[]; chapterTopicNote?: string }`
     - `whyOthersIncorrect`: map/array keyed by option label (`A..F`) explaining the specific trap or calculation error behind each distractor
     - `commonMistakes`: `string[]` listing frequent student pitfalls
     - `hints`: ordered progressive hints (`Array<{ level: 1 | 2 | 3; text: string; blocks?: ContentBlock[] }>`) unlocked step-by-step in `LEARN` / `PRACTICE` modes
   - Deterministic fallback: `Question.solutionEn` / `Question.solutionHi` remains populated (either directly or synthesized from `solutionDetails.stepByStep`) for legacy exam reviews.
2. **Pedagogical & Timing Metadata on `Question`:**
   - `misconceptionTags String[]`: canonical tags linking distractor errors and conceptual gaps (e.g., `sign-error`, `unit-conversion-trap`, `boundary-condition-missed`, `formula-inversion`) used by Mistake Intelligence and Admin curation.
   - `expectedTimeSec Int?`: curated/AI-estimated target solve time in seconds (baseline before `QuestionCalibration.medianTimeSec` has >= 30 empirical attempts), driving `SPEED` mode budgets, Examiner Intelligence pacing analysis, and Exam Readiness speed scoring.
3. **`QuestionRelation` (Knowledge & Similarity Graph):**
   - Directed typed edges between canonical questions (`id`, `sourceQuestionId`, `targetQuestionId`, `relationType`: `SIMILAR | PREREQUISITE | FOLLOW_UP | VARIATION | SAME_CONCEPT | EASIER_VERSION | HARDER_VERSION | DUPLICATE_OF`, `weight Float?`, `source`: `MANUAL | AI | EMBEDDING`, `note String?`).
   - Powers "Practice Similar", prerequisite fallbacks in `ADAPTIVE`/`LEARN` modes, Smart Question Discovery, and near-duplicate resolution.

--- | ### 4.5 Enriched Question Structure (`solutionDetails`, `misconceptionTags`, `expectedTimeSec`, `QuestionRelation`)

To power adaptive learning, `LEARN` mode, Mistake Intelligence, and Examiner Intelligence without breaking legacy `solutionEn`/`solutionHi` string consumers:

1. **Structured `solutionDetails` (`solutionDetailsEn Json?`, `solutionDetailsHi Json?`):**
   - Typed schema (`SolutionDetails` in `@testwise/shared`):
     - `stepByStep`: ordered array of `{ stepNumber: number; title?: string; content: string; blocks?: ContentBlock[] }`
     - `shortcutMethod`: optional `{ title?: string; content: string; blocks?: ContentBlock[]; timeSavedSec?: number }` for speed/exam tricks
     - `conceptAndFormula`: `{ summary: string; keyFormulas: string[]; chapterTopicNote?: string }`
     - `whyOthersIncorrect`: map/array keyed by option label (`A..F`) explaining the specific trap or calculation error behind each distractor
     - `commonMistakes`: `string[]` listing frequent student pitfalls
     - `hints`: ordered progressive hints (`Array<{ level: 1 | 2 | 3; text: string; blocks?: ContentBlock[] }>`) unlocked step-by-step in `LEARN` / `PRACTICE` modes
   - Deterministic fallback: `Question.solutionEn` / `Question.solutionHi` remains populated (either directly or synthesized from `solutionDetails.stepByStep`) for legacy exam reviews.
2. **Pedagogical & Timing Metadata on `Question`:**
   - `misconceptionTags String[]`: canonical tags linking distractor errors and conceptual gaps (e.g., `sign-error`, `unit-conversion-trap`, `boundary-condition-missed`, `formula-inversion`) used by Mistake Intelligence and Admin curation.
   - `expectedTimeSec Int?`: curated/AI-estimated target solve time in seconds (baseline before `QuestionCalibration.medianTimeSec` has >= 30 empirical attempts), driving `SPEED` mode budgets, Examiner Intelligence pacing analysis, and Exam Readiness speed scoring.
3. **`QuestionRelation` (Knowledge & Similarity Graph):**
   - Directed typed edges between canonical questions (`id`, `sourceQuestionId`, `targetQuestionId`, `relationType`: `SIMILAR | PREREQUISITE | FOLLOW_UP | VARIATION | SAME_CONCEPT | EASIER_VERSION | HARDER_VERSION | DUPLICATE_OF`, `weight Float?`, `source`: `MANUAL | AI | EMBEDDING`, `note String?`).
   - Powers "Practice Similar", prerequisite fallbacks in `ADAPTIVE`/`LEARN` modes, Smart Question Discovery, and near-duplicate resolution.

--- | ### 4.5 Enriched Question Structure (`solutionDetails`, `misconceptionTags`, `expectedTimeSec`, `QuestionRelation`)

To power adaptive learning, `LEARN` mode, Mistake Intelligence, and Examiner Intelligence without breaking legacy `solutionEn`/`solutionHi` string consumers:

1. **Structured `solutionDetails` (`solutionDetailsEn Json?`, `solutionDetailsHi Json?`):**
   - Typed schema (`SolutionDetails` in `@testwise/shared`):
     - `stepByStep`: ordered array of `{ stepNumber: number; title?: string; content: string; blocks?: ContentBlock[] }`
     - `shortcutMethod`: optional `{ title?: string; content: string; blocks?: ContentBlock[]; timeSavedSec?: number }` for speed/exam tricks
     - `conceptAndFormula`: `{ summary: string; keyFormulas: string[]; chapterTopicNote?: string }`
     - `whyOthersIncorrect`: map/array keyed by option label (`A..F`) explaining the specific trap or calculation error behind each distractor
     - `commonMistakes`: `string[]` listing frequent student pitfalls
     - `hints`: ordered progressive hints (`Array<{ level: 1 | 2 | 3; text: string; blocks?: ContentBlock[] }>`) unlocked step-by-step in `LEARN` / `PRACTICE` modes
   - Deterministic fallback: `Question.solutionEn` / `Question.solutionHi` remains populated (either directly or synthesized from `solutionDetails.stepByStep`) for legacy exam reviews.
2. **Pedagogical & Timing Metadata on `Question`:**
   - `misconceptionTags String[]`: canonical tags linking distractor errors and conceptual gaps (e.g., `sign-error`, `unit-conversion-trap`, `boundary-condition-missed`, `formula-inversion`) used by Mistake Intelligence and Admin curation.
   - `expectedTimeSec Int?`: curated/AI-estimated target solve time in seconds (baseline before `QuestionCalibration.medianTimeSec` has >= 30 empirical attempts), driving `SPEED` mode budgets, Examiner Intelligence pacing analysis, and Exam Readiness speed scoring.
3. **`QuestionRelation` (Knowledge & Similarity Graph):**
   - Directed typed edges between canonical questions (`id`, `sourceQuestionId`, `targetQuestionId`, `relationType`: `SIMILAR | PREREQUISITE | FOLLOW_UP | VARIATION | SAME_CONCEPT | EASIER_VERSION | HARDER_VERSION | DUPLICATE_OF`, `weight Float?`, `source`: `MANUAL | AI | EMBEDDING`, `note String?`).
   - Powers "Practice Similar", prerequisite fallbacks in `ADAPTIVE`/`LEARN` modes, Smart Question Discovery, and near-duplicate resolution.

--- |
| `qb inventory` | Scans raw CSVs (`all_questions_clean_v4.csv`), verified packages (`data/question-bank-v4-verified-20261117/`), and current DB (`Question`, `QuestionSource`, `Exam`, `Subject`, `Topic`). | Emits deterministic reconciliation report (matched `refId`, new `PYQBOX-*`, duplicate clusters, missing taxonomy, missing assets). Zero DB writes. |
| `qb validate` | Runs Zod schemas (`questionSchema`, `answerSpecSchema`), text/XML character checks (U+FFFE/U+FFFF), math delimiter balance checks, and asset magic-byte/hash checks across 100% of batches. | Fails loudly on silent spreadsheet coercion; generates machine-readable validation ledger. |
| `qb classify` | Reconciles raw source branches/subjects/chapters/fineTopics/subtopics into canonical `ExamSubject`, `Chapter`, `Topic`, `Subtopic`, and `ExamSyllabusNode` mappings (`--dry-run` default, `--apply` to persist). | Preserves all 15 existing exams, 28 existing subjects, and 87 existing topics; routes `botany-`/`zoology-` and `gate-*-mixed` cleanly. |
| `qb import` | Streams validated batches + verified image assets in configurable chunks (e.g., 250–500 rows/tx), uploads assets once by `sha256`, creates/updates `Question`, `QuestionOption`, `QuestionAsset`, `QuestionSource`, and `QuestionClassification` as `DRAFT`. | Never touches `APPROVED` questions unless `--allow-update-draft` / explicit override; records per-chunk checkpoint cursor & SHA-256 payload digest. |
| `qb resume <jobId>` | Resumes an interrupted or partially failed `ImportJob` from the last committed chunk offset without re-uploading existing `sha256` assets or duplicating `refId` rows. | Idempotent across retries; tracks `processedRows`, `createdRows`, `updatedRows`, `skippedRows`, `failedRows`. |
| `qb verify <jobId>` | Compares DB rows against source archive hashes, checks every `QuestionAsset` readability, validates `AnswerSpec` vs `scoring.ts`, and asserts zero regressions on existing `Test`, `TestSeries`, `Attempt`, and `Duel` counts. | Outputs signed verification JSON before any approval or deployment step. |

### 4.5 Enriched Question Structure (`solutionDetails`, `misconceptionTags`, `expectedTimeSec`, `QuestionRelation`)

To power adaptive learning, `LEARN` mode, Mistake Intelligence, and Examiner Intelligence without breaking legacy `solutionEn`/`solutionHi` string consumers:

1. **Structured `solutionDetails` (`solutionDetailsEn Json?`, `solutionDetailsHi Json?`):**
   - Typed schema (`SolutionDetails` in `@testwise/shared`):
     - `stepByStep`: ordered array of `{ stepNumber: number; title?: string; content: string; blocks?: ContentBlock[] }`
     - `shortcutMethod`: optional `{ title?: string; content: string; blocks?: ContentBlock[]; timeSavedSec?: number }` for speed/exam tricks
     - `conceptAndFormula`: `{ summary: string; keyFormulas: string[]; chapterTopicNote?: string }`
     - `whyOthersIncorrect`: map/array keyed by option label (`A..F`) explaining the specific trap or calculation error behind each distractor
     - `commonMistakes`: `string[]` listing frequent student pitfalls
     - `hints`: ordered progressive hints (`Array<{ level: 1 | 2 | 3; text: string; blocks?: ContentBlock[] }>`) unlocked step-by-step in `LEARN` / `PRACTICE` modes
   - Deterministic fallback: `Question.solutionEn` / `Question.solutionHi` remains populated (either directly or synthesized from `solutionDetails.stepByStep`) for legacy exam reviews.
2. **Pedagogical & Timing Metadata on `Question`:**
   - `misconceptionTags String[]`: canonical tags linking distractor errors and conceptual gaps (e.g., `sign-error`, `unit-conversion-trap`, `boundary-condition-missed`, `formula-inversion`) used by Mistake Intelligence and Admin curation.
   - `expectedTimeSec Int?`: curated/AI-estimated target solve time in seconds (baseline before `QuestionCalibration.medianTimeSec` has >= 30 empirical attempts), driving `SPEED` mode budgets, Examiner Intelligence pacing analysis, and Exam Readiness speed scoring.
3. **`QuestionRelation` (Knowledge & Similarity Graph):**
   - Directed typed edges between canonical questions (`id`, `sourceQuestionId`, `targetQuestionId`, `relationType`: `SIMILAR | PREREQUISITE | FOLLOW_UP | VARIATION | SAME_CONCEPT | EASIER_VERSION | HARDER_VERSION | DUPLICATE_OF`, `weight Float?`, `source`: `MANUAL | AI | EMBEDDING`, `note String?`).
   - Powers "Practice Similar", prerequisite fallbacks in `ADAPTIVE`/`LEARN` modes, Smart Question Discovery, and near-duplicate resolution.

---

## 7. Asynchronous AI Enrichment Pipeline

Designed around the existing `AiService` (`apps/api/src/ai/ai.service.ts`) and Coarena OpenAI-compatible gateway (`COARENA_BASE_URL`, `ai.settings` in `CONFIG_REGISTRY`), upgraded from single synchronous admin button clicks to an asynchronous, resumable, auditable worker queue (`AiEnrichmentJob` + `AiEnrichmentTask`):

### 7.1 Pipeline Stages
1. **Stage A — Taxonomy & Fine-Topic Classification (`CLASSIFY`):**
   - Targets the 56,419 missing fine topics and 15,140 generic/mixed (`gate-ec-mixed` 2,307, `gate-da-mixed` 130, `next-paper-1`) questions.
   - Prompt constrains model output strictly to existing `Chapter` / `Topic` / `Subtopic` IDs in `ExamSyllabusNode` (plus optional new subtopic proposal queue with confidence score).
2. **Stage B — Solution Authoring + `solutionDetails` + Answer-Key Challenge (`SOLVE_AND_CHALLENGE`):**
   - Targets the 47,910 missing-solution rows (+ 808 local DB missing-solution rows) and the 23/6/2 key-discrepancy candidates, and enriches structured `solutionDetails` (`stepByStep`, `shortcutMethod`, `conceptAndFormula`, `whyOthersIncorrect`, `commonMistakes`, `hints`) plus `misconceptionTags` and `expectedTimeSec`.
   - **Independent Solver Gate:** Model solves the problem step-by-step *without trusting the source key blindly*, compares its derived final answer against `correctLabels` / `AnswerSpec`, and outputs `{ derivedAnswer, matchesSourceKey, confidence, discrepancyReason, solutionEn, solutionBlocks, solutionDetails, misconceptionTags, expectedTimeSec }`.
   - If `matchesSourceKey === false` or `confidence < threshold`, flags `solution_key_discrepancy_candidate` and routes to Admin Review Queue instead of auto-publishing.
   - Numeric/formula sanity verification hooks (mirroring deterministic checks pioneered in `data/hindi-solution-pilot-20261117/pilot-quality-checks.json`).
3. **Stage C — Prioritized Hindi Translation (`TRANSLATE_HI`):**
   - Targets the 83,272 English-only v4 rows and 2,005 English-only local DB rows.
   - **Priority Queue Ordering:**
     1. Questions already in active `Test`s / `TestSeries` / `Tournament`s / `Duel`s.
     2. High-demand exams (`ssc-cgl`, `ssc-chsl`, `ssc-gd`, `ssc-mts`, `ssc-cpo`, `ssc-steno`, `jee-main`, `neet`).
     3. Remaining `APPROVED` and `READY_FOR_REVIEW` pool (`gate-*`, `jee-advanced`, `iat`, `next-paper-1`).
   - **Strict Formula Guard:** Preserves all `$...$` and `$$...$$` LaTeX segments byte-for-byte, preserves option labels (`A..F`), writes to `QuestionTranslation(status = AI_DRAFT)`, and blocks promotion to `Question.textHi` until structural validator + review policy passes.
4. **Stage D — Difficulty & Time Estimation (`CALIBRATE_AI`):**
   - Estimates initial `aiDifficulty` (`EASY | MEDIUM | HARD`) and `aiEstimatedTimeSec` for the 59,654 defaulted rows until empirical telemetry (`attemptCount >= 30`) overrides it.

### 7.2 Operational Controls
- Configurable rate limits, token/cost caps per job, dead-letter retry with exponential backoff, and full provenance stored (`provider`, `model`, `promptVersion`, `tokenUsage`, `latencyMs`).

### 4.5 Enriched Question Structure (`solutionDetails`, `misconceptionTags`, `expectedTimeSec`, `QuestionRelation`)

To power adaptive learning, `LEARN` mode, Mistake Intelligence, and Examiner Intelligence without breaking legacy `solutionEn`/`solutionHi` string consumers:

1. **Structured `solutionDetails` (`solutionDetailsEn Json?`, `solutionDetailsHi Json?`):**
   - Typed schema (`SolutionDetails` in `@testwise/shared`):
     - `stepByStep`: ordered array of `{ stepNumber: number; title?: string; content: string; blocks?: ContentBlock[] }`
     - `shortcutMethod`: optional `{ title?: string; content: string; blocks?: ContentBlock[]; timeSavedSec?: number }` for speed/exam tricks
     - `conceptAndFormula`: `{ summary: string; keyFormulas: string[]; chapterTopicNote?: string }`
     - `whyOthersIncorrect`: map/array keyed by option label (`A..F`) explaining the specific trap or calculation error behind each distractor
     - `commonMistakes`: `string[]` listing frequent student pitfalls
     - `hints`: ordered progressive hints (`Array<{ level: 1 | 2 | 3; text: string; blocks?: ContentBlock[] }>`) unlocked step-by-step in `LEARN` / `PRACTICE` modes
   - Deterministic fallback: `Question.solutionEn` / `Question.solutionHi` remains populated (either directly or synthesized from `solutionDetails.stepByStep`) for legacy exam reviews.
2. **Pedagogical & Timing Metadata on `Question`:**
   - `misconceptionTags String[]`: canonical tags linking distractor errors and conceptual gaps (e.g., `sign-error`, `unit-conversion-trap`, `boundary-condition-missed`, `formula-inversion`) used by Mistake Intelligence and Admin curation.
   - `expectedTimeSec Int?`: curated/AI-estimated target solve time in seconds (baseline before `QuestionCalibration.medianTimeSec` has >= 30 empirical attempts), driving `SPEED` mode budgets, Examiner Intelligence pacing analysis, and Exam Readiness speed scoring.
3. **`QuestionRelation` (Knowledge & Similarity Graph):**
   - Directed typed edges between canonical questions (`id`, `sourceQuestionId`, `targetQuestionId`, `relationType`: `SIMILAR | PREREQUISITE | FOLLOW_UP | VARIATION | SAME_CONCEPT | EASIER_VERSION | HARDER_VERSION | DUPLICATE_OF`, `weight Float?`, `source`: `MANUAL | AI | EMBEDDING`, `note String?`).
   - Powers "Practice Similar", prerequisite fallbacks in `ADAPTIVE`/`LEARN` modes, Smart Question Discovery, and near-duplicate resolution.

---

## 8. Student Question Center, Intelligent Engines & Admin Manager

> **Explicit Scope & Sequencing Gate:** **Student Frontend (`apps/mobile`) changes are deferred until Backend API (`apps/api`) + Admin Panel (`apps/admin`) are completely built, ingested, and verified for ~80k questions.** All Student Question Center capabilities and Intelligent Engines below are designed and implemented at the **Backend API + Prisma + Shared Contracts** layer first, with full unit/integration/E2E verification before `apps/mobile` UI development starts.

### 8.1 Student Question Center (Explore, For You, 9 Practice Modes, Library, Error Reports)
Dedicated Question Center & Practice backend (`PracticeSession`, `PracticeItem`, `PracticeAnswer`, `UserQuestionLibraryItem`, `QuestionErrorReport`, `UserSyllabusMastery`, `UserQuestionSrs`) decoupled from paid `TestSeries` paywalls while respecting `licenceStatus` and `APPROVED` gates:

1. **Explore (`/practice/explore`):** Interactive 5-level syllabus tree (`Exam -> Subject -> Chapter -> Topic -> Subtopic` via `ExamSyllabusNode`), `QuestionPassage` comprehension sets, image-based drills, and faceted search (`year`, `difficulty`, `type`, `hasShortcut`, `bilingual`).
2. **For You (`/practice/for-you`):** Personalized feed blending Smart Question Discovery, Personal Knowledge Map gaps, Spaced Repetition due items, and Exam Readiness priorities.
3. **9 Practice Modes:**
   - `LEARN`: Untimed guided mode unlocking progressive `solutionDetails.hints`, `conceptAndFormula`, `stepByStep`, `shortcutMethod`, and `whyOthersIncorrect` immediately per question.
   - `PRACTICE`: Standard topic/chapter/subtopic drill with immediate or end-of-session solution feedback and `expectedTimeSec` pacing indicator.
   - `EXAM`: Authentic exam-blueprint simulator matching real section ratios, question types (`MCQ_SINGLE`, `MCQ_MULTI`, `NUMERIC`), and official `ExamMarkingRule` schemes without touching legacy `Attempt.paper`.
   - `SPEED`: Rapid timed sprint (`expectedTimeSec`-aware countdowns) measuring speed-vs-accuracy tradeoffs.
   - `PYQ`: Previous-Year Question paper/year/shift explorer (1994–2026) via `QuestionSource` with authentic official marking indicators.
   - `ADAPTIVE`: Dynamic difficulty ladder stepping `EASY <-> MEDIUM <-> HARD` and traversing `QuestionRelation` (`EASIER_VERSION`, `HARDER_VERSION`, `PREREQUISITE`) in real time.
   - `MISTAKE`: Targeted Mistake Intelligence re-drill over missed questions and active `misconceptionTags` until mastered across spaced retries.
   - `REVISION`: Spaced Repetition (`UserQuestionSrs`) review queue surfacing due bookmarks, previously struggled nodes, and decaying mastery items.
   - `CUSTOM`: Flexible custom builder combining multiple chapters/topics/subtopics, difficulty mix, passage inclusion, question count, and timer rules.
4. **My Question Library:** Student-saved bookmarks, custom study lists/decks, personal notes, and tags (`UserQuestionLibraryItem`).
5. **Error Reports:** Structured student reporting (`QuestionErrorReport`: `WRONG_KEY`, `BAD_SOLUTION`, `LATEX_OR_IMAGE_BROKEN`, `TRANSLATION_ERROR`, `TAXONOMY_MISMATCH`, `DUPLICATE`) routed straight into the Admin Hold & Discrepancy Triage Queue.

### 8.2 Intelligent Engines (7 Core Engines)
1. **Mistake Intelligence:** Classifies student errors by `misconceptionTags`, careless/speed-miss (`timeSpentSec << expectedTimeSec`), or conceptual gap, powering `MISTAKE` mode and post-session diagnostics.
2. **Personal Knowledge Map (`NOT_STARTED..MASTERED`):** Tracks per-student mastery at every level of the 5-level hierarchy (`ExamSyllabusNode`) using explicit state progression: `NOT_STARTED` -> `EXPLORING` -> `LEARNING` -> `PRACTICING` -> `PROFICIENT` -> `MASTERED`.
3. **Spaced Repetition:** Maintains per-question/per-concept review intervals (`UserQuestionSrs`: `easeFactor`, `intervalDays`, `repetitions`, `dueAt`, `lastQuality`) feeding `REVISION` mode and `For You`.
4. **Examiner Intelligence:** Aggregates `QuestionSource` (1994–2026 papers) and `ExamSyllabusNode` analytics into topic weightage, year-over-year frequency trends, high-yield chapter scores, and expected difficulty distributions.
5. **Smart Question Discovery:** Hybrid recommendation engine ranking candidate questions by Knowledge Map gap, `QuestionRelation` graph neighbors, `misconceptionTags`, `expectedTimeSec` budget, and `QuestionCalibration` discrimination index.
6. **Exam Readiness:** Computes per-`Exam` readiness score (`0–100`) combining syllabus coverage (`NOT_STARTED..MASTERED` distribution), difficulty-weighted accuracy, speed ratio vs `expectedTimeSec`, and recent `EXAM` / mock calibration.
7. **Pet Intelligence:** Extends `apps/api/src/pet/pet.service.ts`, `apps/api/src/pet/pet-training.ts`, and `packages/shared/src/pet-registry.ts`:
   - **Deep-Linked Weak-Skill CTAs:** `srv:practice` candidate routes directly to Question Center modes (`MISTAKE`, `ADAPTIVE`, `REVISION`, `LEARN`) with `syllabusNodeId` / `topicId` context instead of static `/mistakes` or `/store` redirects.
   - **Unified Mastery Signal:** `PracticeAnswer`, Knowledge Map (`NOT_STARTED..MASTERED`), and Exam Readiness update `PetState.topicInterests` and `PetContextDto.learning`.
   - **Context-Aware Hints & Explanations:** Pet quick actions connect to `StudentAiController` (`hint` / `explain` backed by `solutionDetails`) gated safely outside live tournaments/proctored attempts.
   - **Route Registry:** Register Question Center routes in `PET_PAGE_REGISTRY` (`packages/shared/src/pet-registry.ts`); mobile Pet UI wiring remains deferred with `apps/mobile`.

### 8.3 Admin Question Bank Manager
Evolves `apps/admin/src/pages/{Questions,QuestionEditor,Import,Taxonomy}.tsx` into a high-scale operations console for 85,000+ questions (built & verified alongside Backend API before `apps/mobile` work):
1. **5-Level Syllabus & Coverage Explorer:** Interactive `Exam -> Subject -> Chapter -> Topic -> Subtopic` tree (`ExamSyllabusNode`) showing approved/draft/missing-Hindi/missing-`solutionDetails`/unverified-licence counts per node.
2. **High-Scale Question Grid:** Keyset-paginated search with facet chips (`status`, `editorialState`, `licenceStatus`, `solutionState`, `translationStatus`, `hasQualityFlags`, `isImageBased`, `hasPassage`, `sourceYear`, `difficulty`, `duelEligible`).
3. **Hold, Discrepancy & Error Report Triage Queue:** Dedicated side-by-side resolver for the 3,460 held rows (`option_images_need_layout`, `question_multiple_images_need_layout`, `solution_key_discrepancy_candidate`, `source_official_key_disputed`, `numeric_answer_requires_review`), 1,490 near-duplicate clusters, and student `QuestionErrorReport` submissions.
4. **Rich Block, Passage & Enriched Structure Editor:** Live `QuestionContentRenderer` preview (EN + HI tabs), `QuestionPassage` manager, multi-image & option-image uploader, `AnswerSpec` editor (scalar/interval/set), `solutionDetails` editor (`stepByStep`, `shortcutMethod`, `conceptAndFormula`, `whyOthersIncorrect`, `commonMistakes`, `hints`), `misconceptionTags`, `expectedTimeSec`, and `QuestionRelation` graph linker.
5. **AI Enrichment Control Center:** Launch/pause/monitor `AiEnrichmentJob` batches (Classify, Solve+Challenge+Enrich, Translate HI, AI Difficulty/Time), inspect flagged answer-key challenges, and bulk-approve verified translations.

### 4.5 Enriched Question Structure (`solutionDetails`, `misconceptionTags`, `expectedTimeSec`, `QuestionRelation`)

To power adaptive learning, `LEARN` mode, Mistake Intelligence, and Examiner Intelligence without breaking legacy `solutionEn`/`solutionHi` string consumers:

1. **Structured `solutionDetails` (`solutionDetailsEn Json?`, `solutionDetailsHi Json?`):**
   - Typed schema (`SolutionDetails` in `@testwise/shared`):
     - `stepByStep`: ordered array of `{ stepNumber: number; title?: string; content: string; blocks?: ContentBlock[] }`
     - `shortcutMethod`: optional `{ title?: string; content: string; blocks?: ContentBlock[]; timeSavedSec?: number }` for speed/exam tricks
     - `conceptAndFormula`: `{ summary: string; keyFormulas: string[]; chapterTopicNote?: string }`
     - `whyOthersIncorrect`: map/array keyed by option label (`A..F`) explaining the specific trap or calculation error behind each distractor
     - `commonMistakes`: `string[]` listing frequent student pitfalls
     - `hints`: ordered progressive hints (`Array<{ level: 1 | 2 | 3; text: string; blocks?: ContentBlock[] }>`) unlocked step-by-step in `LEARN` / `PRACTICE` modes
   - Deterministic fallback: `Question.solutionEn` / `Question.solutionHi` remains populated (either directly or synthesized from `solutionDetails.stepByStep`) for legacy exam reviews.
2. **Pedagogical & Timing Metadata on `Question`:**
   - `misconceptionTags String[]`: canonical tags linking distractor errors and conceptual gaps (e.g., `sign-error`, `unit-conversion-trap`, `boundary-condition-missed`, `formula-inversion`) used by Mistake Intelligence and Admin curation.
   - `expectedTimeSec Int?`: curated/AI-estimated target solve time in seconds (baseline before `QuestionCalibration.medianTimeSec` has >= 30 empirical attempts), driving `SPEED` mode budgets, Examiner Intelligence pacing analysis, and Exam Readiness speed scoring.
3. **`QuestionRelation` (Knowledge & Similarity Graph):**
   - Directed typed edges between canonical questions (`id`, `sourceQuestionId`, `targetQuestionId`, `relationType`: `SIMILAR | PREREQUISITE | FOLLOW_UP | VARIATION | SAME_CONCEPT | EASIER_VERSION | HARDER_VERSION | DUPLICATE_OF`, `weight Float?`, `source`: `MANUAL | AI | EMBEDDING`, `note String?`).
   - Powers "Practice Similar", prerequisite fallbacks in `ADAPTIVE`/`LEARN` modes, Smart Question Discovery, and near-duplicate resolution.

---

## 9. Non-Regression Invariants (Zero Breakage Guarantee)

1. **`Attempt.paper` Snapshot Integrity:** Existing `Attempt` rows (`7,815` local) store frozen `FrozenPaper` JSON. `AttemptsService.result()`, `scorePaper()`, and `ReviewItem` must continue reading legacy `PaperKeyQuestion` (`textEn`, `imageUrl`, `options[]`, `correctLabels`, `correctNumeric`) cleanly when `stemBlocks` is absent.
2. **Scoring Engine (`apps/api/src/attempts/scoring.ts`):** Existing `MCQ_SINGLE`, `MCQ_MULTI` (`ALL_OR_NOTHING` / `PARTIAL`), and `NUMERIC` (`1e-9` epsilon) rules remain deterministic and unchanged for all existing tests and closed intervals.
3. **Tournaments, Duels, Wallet, Payments, Proctoring:**
   - `DuelsService.pickQuestions` continues returning only `status = 'APPROVED'` and `type = 'MCQ_SINGLE'` questions.
   - `TestsService.setStatus('PUBLISHED')` continues rejecting any test containing unapproved questions.
   - `Wallet` / `WalletTxn` / `LedgerEntry` / `Order` / `ProctorSession` / `AuditEvent` append-only triggers and financial invariants remain untouched.
