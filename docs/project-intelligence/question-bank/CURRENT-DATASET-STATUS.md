# Current Question Bank Dataset & Database Status

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted v5 scripts, `data/question-bank-v5/` outputs, migration, backend/admin code, and local DB state after `ImportJob` `cmxira7490000mz4mjl73rz7k`).

---

## 1. Scope & Investigation Methodology

This report measures and reconciles exact Question Bank counts **strictly separated by source** to prevent double-counting or conflating raw scrapers, historical v4 zips, v5 build outputs, seed files, and local PostgreSQL records:
1. Raw scraped CSV files (`all_questions_clean_v4.csv`, `questions_review_v4.csv`) via direct Python CSV parsing.
2. Seed JSON/TypeScript datasets (`apps/api/prisma/content/*`).
3. Packaged v4/pilot artifacts (`data/question-bank-v4*`, `data/hindi-solution-pilot-20261117/*`).
4. Authoritative v5 build artifacts (`data/question-bank-v5/questions.jsonl` parsed line-by-line + `reconciliation-report.json` + JSON manifests).
5. Local PostgreSQL (`localhost:5433`, database from `apps/api/.env`) via direct read-only Prisma/`$queryRawUnsafe` queries + local filesystem file count (`apps/api/uploads/questions/`).
6. Production Oracle VM (`161.118.171.193`): **explicitly NOT queried** (strict read-only constraint; status `UNKNOWN`).

## 2. Source Files Inspected

| Source | Artifact / Path | Type | Inspected Scope |
| --- | --- | --- | --- |
| Raw Primary CSV | `all_questions_clean_v4.csv` | CSV (20 columns) | Full row & header count |
| Raw Review CSV | `questions_review_v4.csv` | CSV (20 columns) | Full row & header count |
| Seed JSONs | `apps/api/prisma/content/data/{jee-advanced,medmcqa}.json` | JSON | Record counts (`467`, `1200`) |
| Seed TS modules | `apps/api/prisma/{seed,seed-real,seed-original}.ts`, `prisma/content/*.ts` | TypeScript | 100% read |
| v4 Report (Early) | `data/question-bank-v4/report.json` | JSON | 100% read |
| v4 Verified Report | `data/question-bank-v4-verified-20261117/report.json` | JSON | 100% read |
| v4 Rechecked Report | `data/question-bank-v4-rechecked-20261117/report.json` | JSON | 100% read |
| Hindi Pilot Checks | `data/hindi-solution-pilot-20261117/pilot-quality-checks.json` | JSON | 100% read |
| v5 Reconciliation | `data/question-bank-v5/reconciliation-report.json` | JSON | 100% read |
| v5 Candidate JSONL | `data/question-bank-v5/questions.jsonl` | JSONL (`451.92 MB` dir total) | Line-by-line Python full scan (`80,914` lines) |
| v5 Manifests | `data/question-bank-v5/{canonical-taxonomy,exam-subject-chapter-index,images-manifest}.json` | JSON | Key/entry summary check |
| Local PostgreSQL | `localhost:5433` (`Question`, taxonomy, import, test, practice tables) | PostgreSQL | Read-only Prisma & SQL counts |
| Disk Media | `apps/api/uploads/questions/` | Filesystem | Entry count check (`9,235` ls lines) |

## 3. Actual Implementation Description

**Status:** `IMPLEMENTED_AND_RUNTIME_VERIFIED` (local DB + v5 dataset artifacts) | **Confidence:** `HIGH`  
**Prod Status:** `UNKNOWN` (Oracle VM untouched) | **Confidence:** `HIGH`

### 3.1 Cross-Source Summary Ledger

| Source Layer | Status / Nature | Record Total | Ready / Approved | Draft / Pending | Held / Excluded |
| --- | --- | ---: | ---: | ---: | ---: |
| **1. Seed Files** (`seed.ts`, `jee-advanced.json`, `medmcqa.json`, `core`, `quant`, `school`, `figures`) | Baseline seed fixtures | ~3,294 baseline DB rows (`1,200` MedMCQA + `467` JEE Adv JSON + TS seeds) | `3,292` `APPROVED` in DB (`3,292` `publishEligible`) | `1` `DRAFT` + `1` `IN_REVIEW` (pre-v5 baseline) | — |
| **2. Raw Source CSVs** (`all_questions_clean_v4.csv` + `questions_review_v4.csv`) | Unmerged raw scrape | `83,277` (`83,272` + `5`) | N/A | N/A | N/A |
| **3. v4 Early Archive** (`data/question-bank-v4/`) | Legacy JEE/NEET subset | `23,138` | `22,460` packaged (`19,555` text + `2,905` img) | `0` Hindi | `677` held + `1` asset |
| **4. v4 Verified Package** (`data/question-bank-v4-verified-20261117/`) | Legacy CSV bulk batches | `83,272` | `79,809` packaged (`75,032` text + `4,777` img) | `0` Hindi | `3,460` held + `3` asset |
| **5. v4 Rechecked Package** (`data/question-bank-v4-rechecked-20261117/`) | Updated CSV bulk batches | `83,272` | `79,823` packaged | `0` Hindi | `3,446` held + `3` asset |
| **6. Hindi Solution Pilot** (`data/hindi-solution-pilot-20261117/`) | Offline Gemini pilot (not imported) | `18` sampled | `16` draft candidates (`expert_review_completed: false`) | `full_corpus_started: false` | `2` source holds |
| **7. v5 Canonical JSONL** (`data/question-bank-v5/questions.jsonl`) | Canonical deduplicated output | `80,914` (`2,363` merged from `83,277`) | `80,126` `READY_DRAFT` | `80,126` intended as `DRAFT` | `788` `HELD` |
| **8. Local PostgreSQL** (`localhost:5433`) | Seed Baseline + Committed v5 ImportJob `cmxira7490000mz4mjl73rz7k` | `83,420` | `3,292` `APPROVED` (`3,292` `publishEligible`) | `80,127` `DRAFT` + `1` `IN_REVIEW` | `788` in `QuestionStaging` (`status='VALIDATED'`) |

---

## 4. Detailed Functionality & Exact Measured Breakdown

### 4.1 Raw Source Corpus (`all_questions_clean_v4.csv` & `questions_review_v4.csv`)
- **`all_questions_clean_v4.csv`**: `83,272` rows (`sha256: d8089106fd42e805e987dbcaa8ece1e5f8dfba2057f99800965b40503de4bdeb`).
- **`questions_review_v4.csv`**: `5` rows (`sha256: 6b5be6f0ba39d6ba5a957a8a846f9880872853377ed9f42cf2718d4060bdcd3a`).
- **Columns (`20`):** `id`, `year`, `type`, `paper`, `correct_answer`, `topic`, `subtopic`, `chapter_url`, `question_text`, `option_A`, `option_B`, `option_C`, `option_D`, `option_E`, `solution_text`, `has_solution`, `question_images`, `solution_images`, `quality_flags`, `share_url`.

### 4.2 v5 Canonical JSONL Live Audit (`data/question-bank-v5/questions.jsonl`)

Measured directly by streaming all `80,914` lines in `data/question-bank-v5/questions.jsonl` (with `reconciliation-report.json` matching 100%):

- **Deduplication (`83,277 -> 80,914`):** `2,363` source records merged (`2,193` within-exam duplicate groups, `169` cross-exam duplicate groups, `1` conflicting duplicate group split by differing answer signature).
- **Dispositions:** `READY_DRAFT`: `80,126`; `HELD`: `788`.
- **Hold Reasons (`788` held records, some with multiple tags):** `source_short_prompt_warning` (`509`), `source_short_prompt` (`83`), `duplicate_option_text` (`62`), `figure_reference_without_asset` (`38`), `source_figure_referenced_but_missing_image` (`33`), `solution_key_discrepancy_candidate` (`23`), `field_length_limit:solution` (`18`), `source_figure_mentioned_no_image` (`11`), `incomplete_four_option_source` (`11`), `source_suspicious_solution_discrepancy` (`6`), `asset_failed:Image extension/content mismatch` (`2`), `source_official_key_disputed` (`2`), `duplicate_answer_conflict` (`2`), `asset_failed:broken PNG file (bad header checksum in b'IDAT')` (`1`), `asset_failed:Unsupported image URL` (`1`).
- **Question Types & `answerSpec.kind`:**
  - `MCQ_SINGLE`: `75,147`
  - `NUMERIC`: `4,926` -> `NUMERIC_EXACT` (`4,453`), `NUMERIC_RANGE` (`464`), `NUMERIC_MULTI` (`7`), `NUMERIC_DISJOINT` (`2`)
  - `MCQ_MULTI`: `841`
- **Rich Content & Localization Coverage in `questions.jsonl`:**
  - `textHi`: `0` | `solutionHi`: `0` | `hiContentBlocks`: `0` | `hiSolutionBlocks`: `0`
  - `solutionEn` / `solutionBlocks`: `35,362` (`43.70%` of `80,914`)
  - `contentBlocks`: `80,914` (`100%`)
  - `solutionDetails`: `0` | `passageId`/`passageRef`: `0`
  - Legacy `imageUrl`: `4,864` | Records with `assets[]`: `5,270` (`10,742` asset entries: `6,247` `QUESTION`, `4,206` `OPTION`, `289` `SOLUTION`; `10,736` `VERIFIED`, `6` `FAILED`).
- **Canonical Hash Uniqueness:** `80,913` unique `canonicalHash` values (`1` duplicate `canonicalHash` pair deliberately retained due to `duplicate_answer_conflict`).

| Exam Slug | v5 JSONL Total | v5 `READY_DRAFT` | v5 `HELD` | v5 `solutionEn` | Local DB Total | DB `APPROVED` / `publishEligible` | DB `DRAFT` | DB `textHi` | DB `solutionEn` | DB `solutionHi` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `jee-main` | 14,436 | 14,376 | 60 | 14,427 | 14,449 | 73 | 14,376 | 9 | 14,375 | 8 |
| `ssc-cgl` | 11,951 | 11,750 | 201 | 5,294 | 11,998 | 248 | 11,750 | 171 | 5,276 | 19 |
| `ssc-cpo` | 9,649 | 9,596 | 53 | 1,658 | 9,596 | 0 | 9,596 | 0 | 1,642 | 0 |
| `ssc-steno` | 9,561 | 9,381 | 180 | 1,735 | 9,381 | 0 | 9,381 | 0 | 1,724 | 0 |
| `ssc-chsl` | 9,190 | 9,134 | 56 | 1,415 | 9,254 | 120 | 9,134 | 120 | 1,521 | 0 |
| `neet` | 6,284 | 6,175 | 109 | 6,284 | 6,175 | 0 | 6,175 | 0 | 6,175 | 0 |
| `ssc-mts` | 4,781 | 4,771 | 10 | 882 | 4,771 | 0 | 4,771 | 0 | 875 | 0 |
| `ssc-gd` | 3,951 | 3,949 | 2 | 701 | 3,949 | 0 | 3,949 | 0 | 701 | 0 |
| `gate-cse` | 3,995 | 3,946 | 49 | 0 | 3,946 | 0 | 3,946 | 0 | 0 | 0 |
| `jee-advanced` | 2,417 | 2,372 | 45 | 623 | 2,839 | 467 | 2,372 | 0 | 605 | 0 |
| `gate-ec` | 2,161 | 2,143 | 18 | 0 | 2,143 | 0 | 2,143 | 0 | 0 | 0 |
| `next-paper-1` | 1,863 | 1,863 | 0 | 1,863 | 1,863 | 0 | 1,863 | 0 | 1,863 | 0 |
| `neet-pg` | — | — | — | — | 1,200 | 1,200 | 0 | 0 | 1,200 | 0 |
| `iat` | 480 | 476 | 4 | 480 | 476 | 0 | 476 | 0 | 476 | 0 |
| `class-10` | — | — | — | — | 225 | 224 | 0 | 193 | 192 | 10 |
| `banking` | — | — | — | — | 194 | 193 | 1 | 148 | 148 | 0 |
| `gate-da` | 195 | 194 | 1 | 0 | 194 | 0 | 194 | 0 | 0 | 0 |
| `class-9` | — | — | — | — | 190 | 190 | 0 | 172 | 172 | 0 |
| `class-11` | — | — | — | — | 155 | 155 | 0 | 125 | 125 | 0 |
| `railway` | — | — | — | — | 143 | 143 | 0 | 122 | 122 | 0 |
| `class-12` | — | — | — | — | 141 | 141 | 0 | 109 | 109 | 0 |
| `class-8` | — | — | — | — | 138 | 138 | 0 | 120 | 120 | 0 |
| `olympiad` | — | — | — | — | 0 | 0 | 0 | 0 | 0 | 0 |
| `upsc` | — | — | — | — | 0 | 0 | 0 | 0 | 0 | 0 |
| **TOTAL** | **80,914** | **80,126** | **788** | **35,362** | **83,420** | **3,292** | **80,127** | **1,289** | **37,421** | **37** |

*(Note: `class-10` has `225` total = `224` `APPROVED` + `1` `IN_REVIEW`, matching total `IN_REVIEW` = `1` across the DB.)*

### 4.3 Local PostgreSQL Detailed Counts (`localhost:5433`)

- **Core `Question` Totals (`83,420`):**
  - `status`: `APPROVED` `3,292` | `IN_REVIEW` `1` | `DRAFT` `80,127` | `REJECTED` `0` | `RETIRED` `0`.
  - Gates: `publishEligible = true`: `3,292` (`3.95%`); `contentVerified = true`: `3,292`; `licenceStatus`: `UNVERIFIED` `80,128`, `CLEARED` `1,913`, `OWNED` `1,379`.
  - Types: `MCQ_SINGLE` `77,268` | `NUMERIC` `5,160` | `MCQ_MULTI` `992`.
  - Rich / Relational Fields on `Question`: `contentBlocks`: `80,126` | `solutionBlocks`: `34,935` | `solutionDetails`: `0` | `answerSpec`: `80,126` | `passageId`: `0` | `canonicalHash`: `80,126` | `canonicalQuestionId`: `0` | `chapterId`: `80,126` | `topicId`: `28,048` | `subtopicId`: `24,742` | `expectedTimeSec`: `80,126` | `attemptCount > 0`: `0` | legacy `imageUrl`: `4,926`.
  - `QuestionOption` rich fields: `imageUrl` non-null: `4,150`; `contentBlocks` non-null: `300,836`.
  - Duel-suitable baseline (`publishEligible: true`, `passageId: null`, `type: 'MCQ_SINGLE'`): `2,883`.
- **Bilingual Coverage in DB:**
  - `Question.textHi` non-empty: `1,289` (`1.55%` of `83,420`, exclusively from baseline `TW-*` / `QA-*` / `SEED-*` rows; `0` on v5 `PYQBOX-*` rows).
  - `Question.solutionEn` non-empty: `37,421` (`44.86%`).
  - `Question.solutionHi` non-empty: `37` (`0.04%`: `19` in `ssc-cgl`, `10` in `class-10`, `8` in `jee-main`).
  - `QuestionTranslation` table rows: `0`.
- **Provenance, Classifications, Media & Staging:**
  - `QuestionSource`: `82,469` (`82,465` from `all_questions_clean_v4.csv`, `4` from `questions_review_v4.csv`; note legacy `3,294` baseline questions have `0` `QuestionSource` rows and retain provenance only in `Question.source` text).
  - `QuestionClassification`: `81,152` (`73,108` `VERIFIED`, `8,044` `PENDING`; methods: `67,651` `SOURCE_METADATA`, `13,501` `RULE`; `8,013` `PENDING` map to `chapter.slug = 'unclassified-review'`).
  - `QuestionAsset`: `10,622` (`100%` `status = 'VERIFIED'`; `6,188` `QUESTION`, `4,163` `OPTION`, `271` `SOLUTION`); `ImportJob` summary reports `9,276` unique verified SHA-256 files, and `apps/api/uploads/questions/` contains `9,232+` files (`9,235` directory entries via `ls -la | wc -l`).
  - `ImportJob` history: `1` `COMPLETED` (`cmxira7490000mz4mjl73rz7k`: `totalItems=80,914`, `processedItems=80,126`, `createdItems=80,126`, `heldItems=788`, `failedItems=0`, finished `2026-12-11T09:11:53.673Z`) and `4` earlier `ROLLED_BACK` test runs (`100`, `150`, `500`, `500` items). `ImportBatch` (legacy): `1`.
  - `QuestionStaging`: `80,126` `IMPORTED` + `788` `VALIDATED` (the `788` `HELD` rows).
- **Taxonomy, Tests & Practice Tables:**
  - `Exam`: `24` (`22` with questions; `olympiad` & `upsc` have `0`).
  - `Subject`: `71` (`20` unmapped in `ExamSubject`); `ExamSubject`: `82`; `Chapter`: `477`; `Topic`: `2,673`; `Subtopic`: `828`; `ExamSyllabusNode`: `1,239`.
  - `Tests`: `199` (`192` `PUBLISHED`), `TestSeries`: `27`, `TestQuestion`: `4,155`, `Attempts`: `7,815`, `Duels`: `1,023`.
  - Empty Wave 1/4/5 runtime tables: `QuestionPassage`: `0`, `QuestionRelation`: `0`, `QuestionErrorReport`: `0`, `QuestionVersion`: `0`, `PracticeSession`: `0`, `UserTopicMastery`: `0`, `UserQuestionBookmark`: `0`.

## 5. Data Flow & Control Flow

- `build_v5_bank.py` reads raw CSVs -> applies cleaning rules -> deduplicates -> stages `READY_DRAFT` (`80,126`) and `HELD` (`788`) in `questions.jsonl`.
- `ImportJobsService` stages all `80,914` rows in `QuestionStaging`, commits `READY_DRAFT` into `Question` (`DRAFT`, `UNVERIFIED`, `publishEligible=false`), copies unique image files into `apps/api/uploads/questions/<sha256>.<ext>`, and skips `HELD` unless `--include-held` is passed (it was `false` in `cmxira7490000mz4mjl73rz7k`).
- Only baseline seeded/admin-reviewed questions (`3,292`) have `publishEligible = true` and `Question.answerSpec = NULL` (since `answerSpec` was populated exclusively for the `80,126` v5 rows).

## 6. Dependencies, Configuration & Verification Status

- Depends on `data/question-bank-v5/` (`canonical-taxonomy.json`, `questions.jsonl`, `images-manifest.json`, `exam-subject-chapter-index.json`), `data/question-bank-v4-verified-20261117/images/`, and local PostgreSQL (`apps/api/.env`).
- Verified directly via read-only Node/Prisma queries and Python file scans on `2026-12-11`.

## 7. Known Limitations

1. **Zero `publishEligible` v5 Questions:** All `80,126` imported v5 `PYQBOX-*` questions are `DRAFT` / `UNVERIFIED` / `publishEligible = false`. Zero live student tests or practice sessions can serve v5 questions until licence clearance, content verification, and review approval run.
2. **Legacy `3,294` Baseline Missing `QuestionClassification` & `QuestionSource` & `answerSpec`:** Look closely at the measured numbers: `QuestionClassification` has `81,152` rows across the `80,126` v5 imports (`~1,026` secondary classifications), `QuestionSource` has `82,469` rows (`80,126` + `2,343` merged sources), and `answerSpec` is non-null on `80,126` rows (`Question.total` `83,420 - 80,126 = 3,294`!). Contrary to `MIGRATION-PLAN.md` Section 1 Wave 1 ("Backfill existing 3,294 questions"), NO backfill was executed for the `3,294` baseline questions (`classification`, `source`, `answerSpec`, `contentBlocks`) (**QB-006**)!
3. **Hindi & Pedagogical Void on v5 Corpus:** `0` Hindi translations and `0` `solutionDetails` exist in `questions.jsonl` and in Postgres for all `80,126` v5 questions; `45,552` v5 questions (`80,914 - 35,362`) also have no English solution.
4. **Empirical Question Stats Unpopulated:** `Question.attemptCount > 0` is `0` across all `83,420` rows despite `7,815` historical `Attempt` rows (`AttemptAnswer` analytics were not backfilled into `Question` calibration fields).
5. **Dual Non-Zero `Question.textHi` vs Empty `QuestionTranslation`:** `1,289` baseline questions have legacy `Question.textHi` (and `37` have `Question.solutionHi`), yet `QuestionTranslation` count is `0`.

## 8. Related Documents

- [QUESTION-BANK-OVERVIEW.md](./QUESTION-BANK-OVERVIEW.md)
- [QUESTION-IMPORT-PIPELINE.md](./QUESTION-IMPORT-PIPELINE.md)
- [CLASSIFICATION-AND-DEDUPLICATION.md](./CLASSIFICATION-AND-DEDUPLICATION.md)
- [EXPLANATIONS-AND-TRANSLATIONS.md](./EXPLANATIONS-AND-TRANSLATIONS.md)
