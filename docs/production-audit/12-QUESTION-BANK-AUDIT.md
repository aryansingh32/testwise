# 12 — Question Bank Content Quality & Import Pipeline Audit

**Audit Date:** 2026-12-20  
**Scope (Read-Only):**
- [questions.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.controller.ts), [questions.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.service.ts)
- [import.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import.service.ts), [import-jobs.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import-jobs.controller.ts), [import-jobs.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import-jobs.service.ts)
- [tests.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tests/tests.service.ts), [attempts.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/attempts/attempts.service.ts), [scoring.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/attempts/scoring.ts)
- [catalog.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/catalog/catalog.controller.ts)
- [reconciliation-report.json](file:///home/unknown/Desktop/projects/testwise/data/question-bank-v5/reconciliation-report.json) & full streaming scan of `data/question-bank-v5/questions.jsonl` (`80,914` rows)
- Read-only SQL checks on `testwise_audit` (`1,708` questions, `5,892` options, `61` tests)
- Question-data unit tests: `python3 -m unittest discover -s scripts/question-data -p "test_*.py"` → **PASS (`5` tests in `0.503s`)**.

---

## 1. Dataset & Database Snapshot

### A. Live `testwise_audit` Question Bank
| Metric | Value |
|---|---|
| `Question` rows | `1,708` (`1,313 MCQ_SINGLE`, `235 NUMERIC`, `160 MCQ_MULTI`) |
| `QuestionOption` rows | `5,892` (`5,888` missing `textHi` = **99.93%**) |
| Status × Eligibility | `APPROVED` + `publishEligible=false` + `UNVERIFIED`: **`1,706`**; `IN_REVIEW`: `1`; `DRAFT`: `1` |
| `publishEligible = true` | **`0`** (**0.0%**) |
| `contentVerified = true` | **`0`** (**0.0%**) |
| `answerSpec IS NULL` | **`1,708`** (**100%**) |
| `canonicalHash IS NULL` | **`1,708`** (**100%**) |
| `chapterId IS NULL` | **`1,708`** (**100%**) |
| `topicId IS NULL` | `1,669` (`97.7%`) |
| Missing `solutionEn` | `471` (`27.6%`) — **`467/467` (100%) JEE Adv**, `4/5` null-source seed rows, `0/1,200` MedMCQA, `0/36` `Testwise seed` |
| Missing `textHi` / `solutionHi` | `1,668` (`97.7%`) / `1,671` (`97.8%`) |
| `QuestionAsset` / `Classification` / `Source` / `Version` / `Passage` / `Relation` | All **`0`** rows |
| `Chapter` / `Subtopic` / `ExamSyllabusNode` | All **`0`** rows |
| `Test` (`PUBLISHED`) / `TestQuestion` | `61` published tests, `1,729` `TestQuestion` links (**`0` non-`APPROVED`, `1,729` non-`publishEligible` = 100%**) |
| Structural anomalies | `0` missing options, `0` `MCQ_SINGLE` label mismatch, `0` `NUMERIC` missing value, `0` dup prompts, `0` invalid marks, `0` http/broken image URLs (`0` images seeded), **`5` `MCQ_MULTI` with `< 2` correct labels**, **`1` duplicate option text** (`MEDMCQA-anatomy-0113`: `"palatoglossus"` ×2), **`1` unbalanced `$` LaTeX** (`JEEADV-20232-MAT-11`) |

### B. `data/question-bank-v5/` (`reconciliation-report.json` + Full `questions.jsonl` Scan)
- **Exact Reconciliation Verified:** `83,277` total source records (`83,272` primary + `5` review) = `83,277` accounted → **`80,914`** canonical questions (`2,363` merged duplicates: `2,193` within-exam, `169` cross-exam, `1` conflicting).
- **Dispositions:** **`80,126` `READY_DRAFT`**, **`788` `HELD`**.
- **AnswerSpec Kinds:** `MCQ_SINGLE: 75,147`, `NUMERIC_EXACT: 4,453`, `MCQ_MULTI: 841`, `NUMERIC_RANGE: 464`, `NUMERIC_MULTI: 7`, `NUMERIC_DISJOINT: 2`.
- **Taxonomy:** `14` exams, `51` subjects, `477` chapters, `82` examSubjects, `1,239` examSyllabusNodes.
- **Hold Reasons (top):** `source_short_prompt_warning` (`509`), `source_short_prompt` (`83`), `duplicate_option_text` (`62`), figure-without-asset/missing (`38+33+11 = 82`), `solution_key_discrepancy_candidate` (`23`), `field_length_limit:solution` (`18`), `incomplete_four_option_source` (`11`), `source_suspicious_solution_discrepancy` (`6`), `asset_failed:*` (`4`), `source_official_key_disputed` (`2`), `duplicate_answer_conflict` (`2`).
- **Full `questions.jsonl` Quality Scan (`READY_DRAFT = 80,126`):**
  - `licenceStatus = 'UNVERIFIED'`: **`80,126`** (**100%**)
  - Missing `textHi` / `solutionHi`: **`80,126`** (**100%**)
  - Missing `solutionEn`: **`45,191`** (**56.4%** of `READY_DRAFT`; `45,552` incl. `361` `HELD`)
  - Missing `topicSlug`: **`53,496`** (**66.8%**)
  - Unbalanced `$` LaTeX: **`85`** (sample: `PYQBOX-05939946-ef81-4d64-bb6e-2ead1adc768c`)
  - `MCQ_MULTI` with `< 2` correct labels: **`69`**
  - Duplicate option text: **`25`** (sample: `PYQBOX-0fe62fc1-6fd2-4197-aaa7-ea355c10ec2e`)
  - Empty prompt text: **`23`** (all 23 have image assets — valid diagram-only prompts, require `altText`)
  - Failed assets / invalid marks / null `chapterSlug` in `READY_DRAFT`: **`0`** (cleanly held!)

### Positive Controls Verified
- `AttemptsService.buildPaperDto()` strips answer keys, `answerSpec`, and solutions and withholds question stems until `begin()`.
- `evaluateAnswerSpec()` in [content-blocks.ts](file:///home/unknown/Desktop/projects/testwise/packages/shared/src/content-blocks.ts#L221-L273) checks `Number.isFinite` and applies `NUMERIC_EPS`.
- `python3 -m unittest discover -s scripts/question-data -p "test_*.py"` passes `5/5` tests.

---

## 2. Findings Summary

| Severity | Count | IDs |
|---|---|---|
| P0 | 1 | `QB-001` |
| P1 | 5 | `QB-002`, `QB-003`, `QB-004`, `QB-005`, `QB-006` |
| P2 | 6 | `QB-007`, `QB-008`, `QB-009`, `QB-010`, `QB-011`, `QB-012` |
| P3 | 1 | `QB-013` |

---

## 3. Detailed Findings

### `QB-001` (P0) — `publishEligible` split-brain: 0% eligible in Practice/Hub vs 100% bypassed in Tests
- **Location:** [tests.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tests/tests.service.ts#L110-L125), [intelligence.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/intelligence.service.ts#L22-L25), seeded DB & `questions.jsonl`.
- **Evidence:**
  - In `testwise_audit`, **0 / 1,708** questions have `publishEligible = true` (`1,706` are `APPROVED` with `contentVerified=false`, `licenceStatus='UNVERIFIED'`).
  - In `data/question-bank-v5/questions.jsonl`, **80,126 / 80,126** `READY_DRAFT` questions are also `UNVERIFIED`.
  - Practice Hub, Exam Hub PYQs, and Notebook manual save enforce `PUBLISHED_QUESTION_WHERE = { status: 'APPROVED', publishEligible: true }`, returning **zero questions** on a freshly seeded database.
  - Meanwhile, `TestsService.setStatus('PUBLISHED')` checks only `q.question.status !== 'APPROVED'` — ignoring `publishEligible`, `contentVerified`, and `licenceStatus`. Thus **all 61 `PUBLISHED` tests serve 1,729 non-`publishEligible` questions**.
- **Impact:** Either unverified/unlicensed questions ship to students through Tests (legal/copyright and quality risk), or Practice/Exam Hub appears completely empty in production/QA until manual bulk licence flips occur.
- **Remediation:** Unify publishing policy: require `publishEligible === true` in `TestsService.setStatus('PUBLISHED')` (with an explicit, audited admin flag or seed-time `OWNED`+`contentVerified=true` only for verified Testwise-original content), and run a formal legal/content review pipeline before flipping third-party datasets (`MedMCQA`, `JEEBench`, `v5` PYQs) to `CLEARED`.

### `QB-002` (P1) — Missing atomic claim / lock in `ImportService.commit()` and `ImportJobsService.commitJob()`
- **Location:** [import.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import.service.ts#L772-L776), [import-jobs.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import-jobs.service.ts#L1672-L1747)
- **Evidence:** Both functions read `status` with `findUnique`, verify it in JS, do asset I/O and transactions, and update `status` separately. There is no `updateMany({ where: { id, status: ... } })` atomic claim or advisory/Redis lock.
- **Impact:** Concurrent `POST /import/:id/commit` or `POST /import-jobs/:id/commit`/`resume` requests race, double-creating questions without `refId`, double-writing assets, and corrupting `ImportJob.checkpoint` and processed/created/updated counters.
- **Remediation:** Atomically claim the batch/job using `updateMany` with a status predicate (checking `count === 1`) or acquire a PostgreSQL/Redis distributed lock per job ID before committing.

### `QB-003` (P1) — Incomplete/destructive rollback and missing `QuestionVersion` snapshots in imports
- **Location:** [import.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import.service.ts#L948-L1007), [import-jobs.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import-jobs.service.ts#L2208), [import-jobs.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import-jobs.service.ts#L2439-L2465)
- **Evidence:**
  1. `ImportService.rollback()` fails to restore `contentVerified`, `licenceStatus`, `publishEligible`, `canonicalHash`, `canonicalQuestionId`, `solutionDetails`, `expectedTimeSec`, `misconceptionTags`, `sourceDifficulty`, `estimatedDifficulty`, `passageId`, and `QuestionSource` rows. Rolling back an update to a previously `APPROVED` question leaves it `APPROVED` with `publishEligible = false`. It also skips checking `q.version`, so post-import edits to a `DRAFT` question are silently wiped.
  2. `ImportJobsService.commitJob()` overwrites existing `DRAFT` questions (`version: existing.version + 1`) **without creating a `QuestionVersion` row**.
  3. `ImportJobsService.rollbackJob()` checks `nonDraft` and `inTests` **outside** `$transaction` (TOCTOU race) and executes `deleteMany({ where: { importJobId: jobId, status: 'DRAFT' } })`, which **permanently deletes** pre-existing `DRAFT` questions that the job merely updated!
- **Remediation:** Record `QuestionVersion` on every overwrite in `commitJob()`; track created vs updated IDs on `QuestionStaging`; move rollback safety checks inside `$transaction` with row locking; restore all schema fields (and recompute `publishEligible`) during `ImportService.rollback()`.

### `QB-004` (P1) — Content quality & bilingual coverage defects in seeded DB and v5 bank
- **Location:** `testwise_audit` (`Question`, `QuestionOption`) and `data/question-bank-v5/questions.jsonl`.
- **Evidence:**
  - Seeded DB defects: 467/467 JEE Adv missing `solutionEn`; 4/5 null-source seed rows missing `solutionEn`; 97.7% missing `textHi`, 97.8% missing `solutionHi`, 99.93% options missing `textHi`; 5 `MCQ_MULTI` rows with single correct label (`JEEADV-20161-CHE-28`, `JEEADV-20161-MAT-43`, `JEEADV-20182-MAT-37`, `JEEADV-20222-MAT-11`, `JEEADV-20222-MAT-14`); 1 duplicate option (`MEDMCQA-anatomy-0113`: `"palatoglossus"`); 1 broken LaTeX delimiter (`JEEADV-20232-MAT-11`, missing closing `$`).
  - v5 JSONL `READY_DRAFT` defects: `45,191` missing `solutionEn` (56.4%), `80,126` missing `textHi`/`solutionHi` (100%), `53,496` missing `topicSlug` (66.8%), `85` unbalanced `$`, `69` `MCQ_MULTI` with `< 2` correct labels, `25` duplicate option texts, `23` image-only empty stems (missing `textEn` alt text fallback).
- **Impact:** Poor learning value (missing explanations on >half of bank), broken math rendering on 85+ questions, non-functional Hindi toggle, and invalid/ambiguous multi-select or duplicate-option questions.
- **Remediation:** Add automated validation checks in `build_v5_bank.py` and `ImportJobsService.validateAndNormalizeRecord()` to quarantine unbalanced `$` delimiters, duplicate option text, and single-label `MCQ_MULTI` (reclassify as `MCQ_SINGLE` or verify). Prioritize solution enrichment for JEE Adv / high-yield chapters, require `altText` on image-only stems, and gate bilingual badges on actual Hindi content.

### `QB-005` (P1) — Segregation-of-duties bypass for `contentVerified` / `licenceStatus`
- **Location:** [questions.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.controller.ts), [questions.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.service.ts#L970-L1038), [questions.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.service.ts#L1634-L1710)
- **Evidence:** `PUT /v1/admin/questions/:id` and `POST /v1/admin/questions/bulk-licence` require only `Permission.CONTENT_WRITE` (not `CONTENT_REVIEW`). While `review('APPROVE')` enforces `createdById !== admin.id` and `content.review`, authors can call `update()` or `bulkLicence()` to set `contentVerified: true` and `licenceStatus: 'CLEARED'|'OWNED'` themselves (and `create()` accepts both fields directly).
- **Remediation:** Gate `licenceStatus: 'CLEARED'|'OWNED'` and `contentVerified: true` behind `Permission.CONTENT_REVIEW` (or a dedicated legal/licence permission) and enforce `createdById !== actor.id` for non-`SUPER_ADMIN` actors.

### `QB-006` (P1) — Unbounded `AdmZip` decompression & base64 image blobs stored in Postgres JSONB
- **Location:** [import.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import.service.ts#L14), [import.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import.service.ts#L239), [import.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import.service.ts#L464-L522)
- **Evidence:** `validate()` opens uploaded `.zip` files (up to 50 MB compressed) with `AdmZip` and calls `entry.getData()` on every entry with zero uncompressed-size/entry-count cap (zip-bomb OOM vector). It also stores `dataBase64` inside `ImportBatch.rows` JSONB in Postgres alongside a process-local `stagedImageCache` Map. Additionally, `exceljs` carries HIGH advisory `GHSA-2756-j7rr-9464` (`unzipper`).
- **Remediation:** Enforce max entry count and cumulative uncompressed byte limit before calling `getData()`; stage validated images directly into temporary object storage (e.g., `staging/<batchId>/<sha256>`) instead of JSONB/process memory; track upstream `exceljs`/`unzipper` remediation.

### `QB-007` (P2) — `mergeDuplicates()` leaves stale references across 10 child tables and can retire active test questions
- **Location:** [questions.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.service.ts#L753-L850)
- **Evidence:** `mergeDuplicates()` only re-parents `QuestionSource` and `QuestionClassification`; it ignores `TestQuestion`, `AttemptAnswer`, `PracticeAnswer`, `NotebookEntry`, `UserQuestionBookmark`, `QuestionExposure`, `QuestionTranslation`, `QuestionAsset`, `QuestionErrorReport`, and `QuestionRelation`. It can retire questions attached to `PUBLISHED` tests and does not detect `canonicalQuestionId` cycles. `resolveDuplicates('MARK_DISTINCT')` nulls `canonicalHash`, which `questionData()` immediately recomputes on next edit.
- **Remediation:** Guard against retiring questions in live tests/tournaments, prevent circular `canonicalQuestionId` pointers, add a `distinctFromHash` or boolean flag instead of clearing `canonicalHash`, and re-link or intentionally archive child records.

### `QB-008` (P2) — `resolveSearchIds()` falls back to full-table `ILIKE` on zero FTS matches
- **Location:** [questions.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.service.ts#L306-L329), [questions.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.service.ts#L441)
- **Evidence:** `if (!Array.isArray(rows) || rows.length === 0 || rows.length >= 5000) return null;` treats **0 FTS hits** identically to an error, falling back to `textEn ILIKE '%q%'` / `textHi ILIKE '%q%'` sequential scans across 80k+ rows.
- **Remediation:** Return `[]` (not `null`) on 0 FTS hits and short-circuit unless the user explicitly toggles substring/exact mode; only return `null` on query errors or cap overflow.

### `QB-009` (P2) — `TestsService` TOCTOU edit race, unvalidated `writeSections`, and biased `assemble()`
- **Location:** [tests.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tests/tests.service.ts#L59-L83), [tests.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tests/tests.service.ts#L98-L106), [tests.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tests/tests.service.ts#L154-L237)
- **Evidence:** `update()` calls `assertEditable()` before `$transaction` (allowing an attempt to start between check and `testSection.deleteMany`). `writeSections()` allows adding `DRAFT`/`REJECTED`/`RETIRED` questions or empty sections. `assemble()` loads `take: 2000` with no ordering or random sampling before `seededShuffle()`, so questions outside the first 2,000 returned are never picked on an 80k bank.
- **Remediation:** Move `assertEditable` inside `$transaction` with `SELECT id FROM "Test" WHERE id = ... FOR UPDATE`; use offset/keyset random sampling (`TABLESAMPLE` or count+offset) in `assemble()`.

### `QB-010` (P2) — Unvalidated URLs, broken `bulkClassify`, passage deletion, filtered analytics & serial `bulkReview`
- **Location:** [questions.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.service.ts#L891-L966), [questions.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.service.ts#L1042-L1160), [questions.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.service.ts#L1282-L1289), [questions.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.service.ts#L1454-L1615)
- **Evidence:**
  - `syncExtendedRelations()` persists client-supplied `assets[].url`, `assets[].storageKey`, `sources[].sourceUrl`, and `sources[].licenceUrl` without validating `https:` scheme or storage origin, and does not enforce single `isPrimary: true` per question in `classifications`.
  - `bulkClassify()` skips `assertRefs()` when `classificationIds` is provided without `subjectId` and updates `question` rows in a serial loop inside a 20s transaction.
  - `deletePassage()` deletes reading-comprehension passages without checking if approved questions still reference them (`onDelete: SetNull` silently orphans stems).
  - `analytics()` `bySubject` / `byChapter` raw SQL ignores `examId` and `subjectId` query filters.
  - `bulkReview()` executes up to 500 sequential `review()` + audit calls.
- **Remediation:** Validate URLs (`https:` allowlist, reject `javascript:`/`data:`); validate classification hierarchy per-row and batch updates; block `deletePassage()` when referenced by non-draft questions; apply `examId`/`subjectId` filters in `analytics()` raw SQL; batch `bulkReview()`.

### `QB-011` (P2) — `Question.contentVersion` is never incremented
- **Location:** [questions.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.service.ts#L1670), [import.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import.service.ts), [import-jobs.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import-jobs.service.ts#L2208)
- **Evidence:** `version` increments on updates, but `contentVersion` stays permanently at `@default(1)`.
- **Remediation:** Either increment `contentVersion` whenever student-facing stem/options/answer/solution fields change (while leaving metadata edits to bump `version` only), or remove the dead field.

### `QB-012` (P2) — Unprotected taxonomy deletes, single-instance cache, and swallowed DB errors
- **Location:** [catalog.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/catalog/catalog.controller.ts#L59), [catalog.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/catalog/catalog.controller.ts#L278), [catalog.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/catalog/catalog.controller.ts#L552), [catalog.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/catalog/catalog.controller.ts#L699-L899)
- **Evidence:** Unlike `deleteExam()`, `deleteChapter()` and `deleteSubtopic()` do not check linked records — because child FKs use `onDelete: SetNull`, deleting a chapter/subtopic silently wipes taxonomy links across questions/masteries/duels. `catalogCache` is an in-memory `TtlCache(60_000)` with no Redis invalidation across `api1`/`api2`. Raw SQL count queries swallow errors and return `[]` (`0` questions).
- **Remediation:** Add linked-record guards on `deleteChapter`/`deleteTopic`/`deleteSubtopic`; publish cache invalidation via Redis pub/sub or use Redis-backed TTL cache; log and surface raw SQL errors instead of returning `0`.

### `QB-013` (P3) — Minor hardening & efficiency items
- **Locations:** [import-jobs.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import-jobs.service.ts#L360), [import-jobs.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import-jobs.service.ts#L1690), [import-jobs.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import-jobs.service.ts#L2326), [scoring.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/attempts/scoring.ts#L106), [attempts.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/attempts/attempts.service.ts#L617-L710)
- **Evidence:**
  - `resolveSafeAssetPath()` rejects `..` substrings but does not verify `realpathSync` remains within `repoRoot`/`sourceDir` (symlink safety).
  - `commitJob()` runs `syncCanonicalTaxonomy` on every commit/resume, and its non-bulk fallback path leaves `QuestionStaging.normalizedPayload` populated (bulk path nulls it at line 2326).
  - `scoring.ts` legacy `NUMERIC` branch checks `Number.isNaN(a.numericValue)` rather than `!Number.isFinite(a.numericValue)`.
  - `AttemptsService.syncPostSubmitInsights()` performs serial N+1 mastery queries and swallows failures via `.catch(() => undefined)` with no log line.
