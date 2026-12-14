# Question Bank Scalability (~83k+ Questions) — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + `docs/project-intelligence/` artifacts)

---

## 1. Scope & Investigation Methodology

This document evaluates database scalability, pagination strategies, ingestion pipelines, search behavior, sampling algorithms, and transaction contention across Question Bank v5 (`83,420+` questions, `300,836+` options, `81,152` classifications, `82,469` sources, `10,622` assets per [QUESTION-BANK-PERFORMANCE.md](../question-bank/QUESTION-BANK-PERFORMANCE.md)). All findings below are cross-checked directly against current source code rather than older summaries.

---

## 2. Source Files Inspected

| Source File | Total Lines | Inspected Range | Purpose |
|---|---:|---|---|
| `apps/api/src/questions/questions.service.ts` | 1732 | 295–625 | `resolveSearchIds` FTS, keyset `cursor` vs offset `list()`, `summary()`, `duplicates()` |
| `apps/api/src/questions/import-jobs.service.ts` | 2706 | 1455–1540, 1665–1800, 2025–2100 | Streaming JSONL staging, `writtenShaCache`, `batchSize<=1000`, `useBulkFastPath` |
| `apps/api/src/practice/practice.service.ts` | 2203 | 170–265, 700–820, 1405–1455, 1830–1875, 2045–2115 | `browse()`, `exploreQuestions()`, `fetchBoundedCandidates()`, `EXAM` loop, empirical updates |
| `apps/api/src/practice/intelligence.service.ts` | 1192 | 1–1000 | `PUBLISHED_QUESTION_WHERE`, `examIntelligence()`, `relatedQuestions()`, `computeEmpiricalQuestionStats()` |
| `apps/api/src/catalog/catalog.controller.ts` | 858 | 1–160, 315–390 | Public `examSyllabus` (`GROUPING SETS`), admin taxonomy multi-`UNION ALL` |
| `apps/api/src/tests/tests.service.ts` | 239 | 175–239 | `assemble()` pool query (`take: 2000`) |
| `apps/api/src/duels/duels.service.ts` | 405 | 1–160 | `pickQuestions()` (`take: 3000` + JS random sort) |
| `docs/project-intelligence/question-bank/QUESTION-BANK-PERFORMANCE.md` | 69 | 1–69 (full) | Prior QB performance baseline & observed v5 import timing |

---

## 3. Scale Engineering Implemented (`IMPLEMENTED_SOURCE_VERIFIED`, `HIGH`)

1. **Streaming Ingestion (`ImportJobsService.validateAndStage`, `1455-1526`):** Reads `questions.jsonl` line-by-line via Node `readline` (`O(1)` memory for 80k+ records), validating against taxonomy Maps loaded once in memory and batch-inserting into `QuestionStaging` via `createMany({ skipDuplicates: true })`.
2. **Fast Bulk Commit & SHA-256 Deduplication (`ImportJobsService.commitJob`, `1666-2100`):**
   - Keyset checkpointing (`orderBy: { refId: 'asc' }`, `refId > lastRefId`, `batchSize` default `500`, max `1000`).
   - `useBulkFastPath` pre-generates UUIDs and rewrites `contentBlocks`/`solutionBlocks` asset references in memory before `createMany` batch inserts (`timeout: 120_000` per batch transaction).
   - `writtenShaCache` deduplicates repeated image/SVG assets by SHA-256 before copying to disk.
   - *(Note: `QUESTION-BANK-PERFORMANCE.md:42` documents an observed local run committing `80,126` rows + `9,276` unique assets in ~11m 10s over `81` batches.)*
3. **Admin Keyset Explorer & DB Aggregations (`QuestionsService`, `505-625`):** Supports cursor pagination (`cursor: { id: f.cursor }`, skipping expensive `COUNT(*)`), computes dashboard KPIs via `groupBy`/`count` (`summary()`), and finds duplicate canonical hashes via PostgreSQL `GROUP BY ... HAVING COUNT(*) > 1`.
4. **PostgreSQL GIN Index & Multi-Level Composite Indexes (`migration.sql:466-539`):** Indexes English question text (`Question_textEn_fts_idx`) and composite `(examId, subjectId, chapterId, topicId)` / `(publishEligible, status)` paths.

---

## 4. Confirmed Scalability & Correctness Bottlenecks (`PERF-004`)

### 4.1 Search Query Discrepancies & Hindi Fallback
- **Admin FTS `LIMIT 5000` (`questions.service.ts:302-317,424-442`):** `resolveSearchIds()` executes `to_tsvector('english', "textEn") @@ websearch_to_tsquery('english', q)` capped at `LIMIT 5000`. If >=5,000 rows match a common term (`rows.length >= 5000` returns `null`), `list()` falls back to `OR: [{ refId: { contains } }, { textEn: { contains } }, { textHi: { contains } }, { tags: { has } }]` — degrading a broad term into an **unindexed 4-column `ILIKE` sequential scan**! Moreover, even when `ftsIds` succeeds (<5000 rows), `list()` still wraps it in an `OR` alongside `refId: { contains }` and `tags: { has }` (`427-431`), and `resolveSearchIds` ignores Hindi `textHi` completely. *(Note: current source uses `websearch_to_tsquery` + `LIMIT 5000`, superseding the `plainto_tsquery` + `2000` note in `QUESTION-BANK-PERFORMANCE.md:46`.)*
- **Student Explorer FTS Filter Drop + `LIMIT 500` Truncation (`practice.service.ts:723-808`):** `exploreQuestions()` pushes `examId`, `subtopicId`, `difficulty`, `examYear`, `bilingualOnly`, `solutionAvailable`, and `hasShortcut` onto outer `clauses`, **but its raw FTS subquery (`777-790`) filters only `subjectId`, `chapterId`, and `topicId` and exits with `LIMIT 500`**. For a broad query (e.g., `"energy"` matching >500 Physics questions), the subquery returns the first 500 rows across *all* exams/difficulties/years *before* the outer `examId` or `difficulty` filters apply — causing incomplete results or false empty pages!

### 4.2 Sampling Bias & Large Pool Materializations
- **`fetchBoundedCandidates` 4,000-Row Horizon (`practice.service.ts:1422-1440`):** Queries `count()`, caps `maxSkip = Math.min(total - take, 4000)`, and pages over deterministic `orderBy: [{ createdAt: 'desc' }, { id: 'asc' }]`. Once >4,000 eligible questions exist in a subject/exam (likely at 83k+ full publish), **questions beyond index 4,000 are unreachable** by adaptive/random practice sessions.
- **`TestsService.assemble` (`tests.service.ts:215-236`):** Loads `take: 2000` questions with joined `subject`, `chapter`, and `topic` names solely to run JS `seededShuffle(...).slice(0, input.count)`.
- **`DuelsService.pickQuestions` (`duels.service.ts:57-68`):** Fetches `take: 3000` un-ordered question IDs and runs `.sort(() => Math.random() - 0.5)`, restricting duel variety to the top 3,000 physical rows and introducing JS sort bias.

### 4.3 Sequential Transaction Loop & Non-Atomic Stats (`practice.service.ts:1845-1854, 2055-2101`)
- **Sequential `EXAM` Completion (`2055-2101`):** Completing a practice `EXAM` session opens one Prisma transaction and iterates `for (const ans of validAnswers)` executing up to 3 sequential queries per question (`userTopicMastery.findUnique`, `userTopicMastery.upsert`, `question.update`). A 90-question session issues ~270 sequential database round-trips inside a single transaction lock!
- **Lost-Update Stats Race (`1845-1854`, `2095-2099`):** `computeEmpiricalQuestionStats()` computes `attemptCount + 1` and new `empiricalAccuracy` / `avgTimeSec` from stale in-memory `question` fields loaded before the update, overwriting concurrent student updates to the same `Question`.

### 4.4 Uncached Taxonomy & Examiner Intelligence Fan-Out
- **`IntelligenceService.examIntelligence` (`intelligence.service.ts:538-924`):** Uncached per `(examId, userId)`; fires **12 concurrent Prisma queries** including two separate `groupBy` aggregations on `Question` and `QuestionClassification` plus `questionSource.findMany({ take: 5000 })` joining back to `Question` just to count historical PYQ years in Node memory.
- **`PracticeService.browse` (`practice.service.ts:170-265`):** Fires 7 parallel queries including an uncached `question.groupBy({ by: ['subjectId', 'chapterId', 'topicId'] })` + `questionSource.findMany({ distinct: ['examYear'] })` + full chapter/topic metadata trees per user visit.
- **`CatalogController.examSyllabus` & `taxonomyTree` (`catalog.controller.ts:85-133, 341-368`):** Uncached raw SQL `GROUP BY GROUPING SETS ((), ("subjectId"), ("chapterId"), ("topicId"), ("subtopicId"))` over `Question` + `QuestionClassification` + `Topic` joins on public/admin tree hits.

---

## 5. Verification Status

- Verified against live 83,420+ local schema & `api-jest-real.log` (`practice/practice.spec.ts`, `questions/import.service.spec.ts` `83.269s`, `questions/import-jobs.spec.ts` `95.078s`), plus `py-qdata-test.log` (`5/5` passed in `1.998s`).

---

## 6. Related Documents

- [PERFORMANCE-OVERVIEW.md](./PERFORMANCE-OVERVIEW.md)
- [DATABASE-PERFORMANCE.md](./DATABASE-PERFORMANCE.md)
- [MEASURED-BENCHMARKS.md](./MEASURED-BENCHMARKS.md)
- [../question-bank/QUESTION-BANK-PERFORMANCE.md](../question-bank/QUESTION-BANK-PERFORMANCE.md)
