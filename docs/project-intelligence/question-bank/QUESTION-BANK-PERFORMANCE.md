# Question Bank Performance & Scale Architecture (~85k+ Rows)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty — uncommitted GIN FTS index, cursor pagination, streaming batch ingestion, and bounded query refactors across `migration.sql`, `questions.service.ts`, `import-jobs.service.ts`, `practice.service.ts`, `tests.service.ts`, and `duels.service.ts`.

---

## 1. Scope & Investigation Methodology

Analyzes database indexing, pagination patterns, memory footprints, query bounds, media deduplication, and remaining scale bottlenecks at `83,420+` questions (`300,836+` option rows, `81,152` classifications, `82,469` sources, `10,622` assets).

## 2. Source Files Inspected

- `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/migration.sql` (466–539)
- `apps/api/src/questions/questions.service.ts` (302–938)
- `apps/api/src/questions/import-jobs.service.ts` (1410–2403)
- `apps/api/src/practice/practice.service.ts` (170–516, 700–1445)
- `apps/api/src/tests/tests.service.ts` (155–239)
- `apps/api/src/duels/duels.service.ts` (57–92)
- `apps/api/src/catalog/catalog.controller.ts` (71–426)

## 3. Actual Implementation Description

**Status:** `IMPLEMENTED_AND_RUNTIME_VERIFIED` (Indexes + streaming import + admin FTS/keyset live locally; remaining bottlenecks noted in Test/Duel/Practice sampling) | **Confidence:** `HIGH`

## 4. Detailed Scale Engineering

### 4.1 PostgreSQL Indexes (`migration.sql:466-539`)
- **English Full-Text Search GIN Index (`493`):** `CREATE INDEX IF NOT EXISTS "Question_textEn_fts_idx" ON "Question" USING GIN (to_tsvector('english', "textEn"))` — replaces sequential `%ILIKE%` stem scans.
- **Multi-Level Taxonomy & Gate Composite Indexes:**
  - `Question(examId, subjectId, chapterId, topicId)` & `Question(subjectId, chapterId, topicId, difficulty)` & `Question(publishEligible, status)`
  - `QuestionClassification(examId, subjectId, chapterId, topicId)`, `(questionId, isPrimary)`, `(status)`
  - `QuestionSource(examSlug, examYear)`, `(datasetName)`
  - `QuestionAsset(questionId, kind)`, `(sha256)`
  - `UserTopicMastery(userId, scopeKey)`, `(userId, subjectId, masteryScore)`, `(userId, nextReviewDueAt)`
  - `ImportJob(status, createdAt)` & `QuestionStaging(jobId, status)`, `(jobId, disposition)`

### 4.2 Streaming Ingestion & Transaction Batching (`ImportJobsService`)
- `validateAndStage` (`1410-1600`): Node `readline` stream over `data/question-bank-v5/questions.jsonl` (`O(1)` memory for `80,914` records), staging in chunks with `createMany` / `skipDuplicates`.
- `commitJob` (`1666-2403`): Bounded batches (`batchSize <= 1000`, default `500`), fast bulk `createMany` path (`useBulkFastPath`, lines `2031+`) avoiding 80k individual round-trips, SHA-256 in-memory asset cache (`writtenShaCache`) preventing repeated filesystem stats/reads, `timeout: 120_000` per batch transaction. Measured runtime locally: `80,126` rows + `9,276` unique assets committed in ~11m 10s (`81` batches).

### 4.3 Query & Pagination Optimizations (`QuestionsService`, `PracticeService`)
- **Admin Explorer (`QuestionsService.list`, `302-535`):**
  - Search queries resolve matching IDs via indexed `to_tsvector('english', "textEn") @@ websearch_to_tsquery('english', q)` (plus exact `"refId"` / `"id"` match) capped at `5,000` IDs (`resolveSearchIds`), falling back to Prisma `contains` if `>=5,000` or empty (`questions.service.ts:305-317`).
  - Supports **keyset cursor pagination** (`cursor` + `take`) alongside offset `page`/`pageSize`.
  - Summary counters (`summary`, `536-608`) & duplicate detection (`duplicates`, `609-723`) use PostgreSQL `GROUP BY` aggregations (`HAVING COUNT(*) > 1`) instead of loading 83k rows into Node memory.
- **Practice Sampling (`fetchBoundedCandidates`, `practice.service.ts:1422-1440`):** Avoids Postgres `ORDER BY RANDOM()` full scans via `count()` + bounded `skip <= 4000` + `take <= 200` + Fisher-Yates shuffle.

## 5. Edge Cases & Remaining Scale Bottlenecks

1. **`PracticeService.browse` Full `Question.groupBy` Scan (`practice.service.ts:170-516`):** Computes live counts by grouping across published questions in memory; fast while `publishEligible = 3,292`, but once 80k+ questions become `publishEligible`, repeated `browse()`/`examIntelligence()` calls should be backed by Redis/short-TTL caching (`catalog.controller.ts:86` also runs uncached `groupBy` on `status: 'APPROVED'`).
2. **`fetchBoundedCandidates` 4,000-Row Sampling Window (`practice.service.ts:1429-1435`):** Capping `maxSkip` at `4000` over deterministic `orderBy: [{ createdAt: 'desc' }, { id: 'asc' }]` means broad queries (e.g., all 14k JEE Main `publishEligible` questions) will never sample items past offset `4,000`.
3. **High-Cardinality `take: 2000` / `take: 3000` Pools (`TestsService.assemble:206`, `DuelsService.pickQuestions:63`):** Both fetch up to 2,000–3,000 IDs/rows into Node and shuffle in JS; acceptable at small scale, though `TestsService.assemble` selects nested relation names across 2,000 rows per assemble call.
4. **Slow Jest File-System Suites (`import-jobs.spec.ts` / `import.service.spec.ts`):** Notice test execution took `130.9 s` locally in `--runInBand` due to AdmZip / temp asset / large buffer validation specs.
5. **Unindexed `Question.textHi` Search:** `Question_textEn_fts_idx` indexes only English `textEn`; searching Hindi `textHi` falls back to `contains` / `ILIKE` sequential scans (`QuestionsService.resolveSearchIds` only searches `textEn` & `refId`!).

## 6. Verification Status

- All GIN, composite, and staging indexes verified present in `migration.sql:466-539` and deployed on local Postgres (`83,420` rows queried cleanly).
- Import throughput & asset deduplication verified via completed local `ImportJob` `cmxira7490000mz4mjl73rz7k`.

## 7. Related Documents

- [QUESTION-SCHEMA.md](./QUESTION-SCHEMA.md)
- [QUESTION-IMPORT-PIPELINE.md](./QUESTION-IMPORT-PIPELINE.md)
- [QUESTION-SELECTION.md](./QUESTION-SELECTION.md)
- [QUESTION-BANK-OVERVIEW.md](./QUESTION-BANK-OVERVIEW.md)
