# Legacy Compatibility & Backwards-Compatibility Strategy

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty — additive schema & fallback adapters live alongside `3,294` baseline DB rows, `199` tests, `7,815` frozen attempts, legacy CSV importer, and legacy mobile client.

---

## 1. Scope & Investigation Methodology

Documents how pre-v5 Question Bank schemas, `3,294` seeded questions, `199` published/draft tests, `7,815` frozen `Attempt.paper` JSON blobs, legacy CSV/XLSX imports, and legacy mobile apps continue operating without breaking changes.

## 2. Source Files Inspected

- `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/migration.sql` (1–852)
- `apps/api/prisma/{seed,seed-real,seed-original}.ts`, `prisma/content/*.ts`
- `apps/api/src/questions/import.service.ts` (106–954) & `import.service.spec.ts` (1–230)
- `apps/api/src/attempts/attempts.service.ts` (88–176, 605–651) & `attempts/scoring.ts` (90–165)
- `apps/api/src/practice/intelligence.service.ts` (28–36, 80–186, 400–487)
- `packages/shared/src/content-blocks.ts` (570–737 `parseLegacyRichText`)
- `apps/mobile/src/lib/math.ts` (1–42) & `apps/mobile/src/app/exam/[attemptId].tsx` (659–703)
- Local Postgres baseline vs v5 row breakdown (`localhost:5433`)

## 3. Actual Implementation Description

**Status:** `IMPLEMENTED_AND_RUNTIME_VERIFIED` (Zero-downtime non-destructive coexistence locally) | **Confidence:** `HIGH`

Every Wave 1–6 change uses **additive expand-only schema evolution** + **dual-read runtime fallbacks** so:
- All `3,294` baseline questions (`TW-*`, `MEDMCQA-*`, `JEEADV-*`, `QA-*`, `SEED-*`, `null` refId), `199` tests, `27` test series, `7,815` attempts, and `1,023` duels remain untouched and queryable.
- All `10` non-v5 exams (`class-8..12`, `banking`, `railway`, `neet-pg`, `upsc`, `olympiad`) and `20` extra clinical/school subjects survive `ImportJobsService.syncCanonicalTaxonomy` intact.

## 4. Detailed Compatibility Mechanisms

### 4.1 Additive Database Migration (`20261209010000_question_bank_overhaul/migration.sql`)
- Uses `CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, and `DO $$ BEGIN ... EXCEPTION WHEN duplicate_object THEN NULL; END $$;` for safe idempotent re-execution.
- Preserves all legacy columns (`textEn`, `textHi`, `solutionEn`, `solutionHi`, `imageUrl`, `solutionImageUrl`, `correctLabels`, `correctNumeric`, `numericTolerance`, `tags`, `source`, `licence`).
- Keeps `Topic.chapterId` nullable so pre-v5 `Topics` (`87` baseline rows, many still unlinked to `Chapter`s) continue functioning cleanly (`practice.service.ts:411-434` explicitly maps orphan `Topic`s).

### 4.2 Grading & Content Fallbacks
- **Grading Fallback:** When `Question.answerSpec` is `NULL` (true for all **`3,294` baseline questions** in Postgres), `scoring.ts:105-123` and `intelligence.service.ts:147-185` seamlessly synthesize grading from legacy `type`, `correctLabels`, `correctNumeric`, and `numericTolerance`.
- **Frozen `Attempt.paper` Snapshot Safety:** Existing `Attempt` records store full frozen `PaperKeyQuestion` snapshots inside `Attempt.paper` JSONB (`attempts.service.ts:88-176`); `toPaperQuestion` and `toQuestionReview` (`605-651`) provide safe `?? null` / `?? []` defaults for new v5 properties (`contentBlocks`, `solutionBlocks`, `solutionDetails`, `answerSpec`, `passage`, `misconceptionTags`) missing on legacy snapshots.
- **Content Block Synthesis (`parseLegacyRichText` & `QuestionContentRenderer`):**
  - When `contentBlocks` / `solutionBlocks` are `NULL` (`3,294` baseline rows + `45k` no-solution v5 rows), `QuestionContentRenderer` and `PracticeService` (`intelligence.service.ts:400-487`) fall back to raw `textEn`/`imageUrl` or `parseLegacyRichText(text, [{ url: imageUrl }])`.
- **Legacy CSV/XLSX Importer (`ImportService`):** Still operational at `/v1/admin/questions/import/*` supporting both flat 29-column templates and optional v5 JSON columns (`answer_spec`, `content_blocks`, `solution_blocks`), preserving leading-zero numeric text (`import.service.spec.ts` tested).
- **Mobile Client Backwards Compatibility:** Because `Question`, `AttemptPaperDto`, `DuelQuestionDto`, and `QuestionReview` still populate flat `textEn`, `textHi`, `imageUrl`, `solutionEn`, `solutionHi`, `correctLabels`, and `correctNumeric`, the deferred Wave 7/8 `apps/mobile` app keeps running without schema errors (at the cost of omitting rich blocks, tables, option images, and passages).

## 5. Data Flow (Dual-Read Adapter Pattern)

```mermaid
flowchart LR
  ROW["DB Question Row"] --> CHECK{"Has v5 fields\n(answerSpec / contentBlocks)?"}
  CHECK -- "Yes (80,126 v5 rows)" --> V5["Use answerSpec + contentBlocks\n+ QuestionAsset + QuestionClassification"]
  CHECK -- "No (3,294 legacy rows)" --> LEG["Fallback: correctLabels/Numeric\n+ parseLegacyRichText(textEn, imageUrl)\n+ inline Question.{examId,subjectId,topicId}"]
```

## 6. Edge Cases & Known Limitations

1. **Missing Legacy Backfill (`QB-006`):** Contrary to `MIGRATION-PLAN.md` Wave 1, no backfill script ran against the `3,294` legacy questions in local Postgres — they still have `0` `QuestionClassification`, `0` `QuestionSource`, `NULL` `answerSpec`, `NULL` `contentBlocks`, `NULL` `canonicalHash`, and `20` unmapped subjects (`unmappedSubjects = 20`). As a result:
   - `TestsService.assemble` with `examYear` won't match `JEEADV-*` legacy questions (missing `QuestionSource`).
   - `CatalogController` / `PracticeService.browse` won't list `ExamSubject`-driven subjects for `neet-pg`, `banking`, `railway`, or `class-8..12`.
2. **Legacy Importer `ImportBatch` Row Bloat:** `ImportBatch` stores entire parsed rows as one `Json` column (`schema.prisma:781`), unsuitable for large v5 datasets.
3. **Production Rolling-Update Safety:** All v5 DDL is strictly additive, meaning existing v4 API containers could read a migrated production PostgreSQL DB without column crashes (`MIGRATION-PLAN.md` §3 rollback claim holds in code).

## 7. Verification Status

- Non-destructive migration verified locally (`3,294` baseline preserved inside `83,420` total; `199` tests + `7,815` attempts + `1,023` duels intact).
- Legacy `scoring.ts` fallback + `import.service.spec.ts` passed inside Jest (`7 suites, 75/75 tests passed`).

## 8. Related Documents

- [QUESTION-SCHEMA.md](./QUESTION-SCHEMA.md)
- [QUESTION-IMPORT-PIPELINE.md](./QUESTION-IMPORT-PIPELINE.md)
- [CURRENT-DATASET-STATUS.md](./CURRENT-DATASET-STATUS.md)
- [QUESTION-BANK-INTEGRATION-MATRIX.md](./QUESTION-BANK-INTEGRATION-MATRIX.md)
