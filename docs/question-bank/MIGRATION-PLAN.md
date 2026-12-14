# Testwise Question Bank Migration & Safe Rollout Plan

> **Primary Rule:** Preserve 100% of existing local and production data (`3,294` local DB questions, `199` tests, `27` test series, `7,815` attempts, `1,023` duels, plus all live Oracle VM data) using non-destructive, additive expand-and-contract migrations.  
> **Production Guardrail:** Per [AGENTS.md](file:///home/unknown/Desktop/projects/testwise/AGENTS.md) and [DEPLOY-ORACLE.md](file:///home/unknown/Desktop/projects/testwise/docs/DEPLOY-ORACLE.md), **NO production DB writes, migrations, `deploy`, or container restarts on the Oracle VM (`161.118.171.193`, `/opt/testwise`) may be executed without explicit user approval.**

---

## 1. Existing Data Preservation & Reconciliation Strategy

### 1.1 Local Baseline Inventory (Must Be Preserved Intact)
- **Exams (`15`):** `banking`, `jee-main`, `neet`, `upsc`, `railway`, `class-10`, `class-12`, `olympiad`, `jee-advanced`, `neet-pg`, `class-8`, `class-9`, `class-11`, `ssc-chsl`, `ssc-cgl`.
- **Subjects (`28`):** 8 core subjects (`chemistry`, `biology`, `quantitative-aptitude`, `reasoning`, `general-awareness`, `physics`, `mathematics`, `english`) + 20 NEET-PG subjects.
- **Topics (`87`):** Existing `Subject -> Topic` rows linked to tests and attempts.
- **Questions (`3,294`):**
  - `TW-*`: 1,379
  - `MEDMCQA-*`: 1,200 (from `apps/api/prisma/content/data/medmcqa.json`)
  - `JEEADV-*`: 467 (from `apps/api/prisma/content/data/jee-advanced.json`)
  - `QA-*`: 191
  - `SEED-*`: 41
  - `null` `refId`: 16
  - Statuses: `3,292` `APPROVED`, `1` `DRAFT`, `1` `IN_REVIEW`.
- **Tests (`199`), Series (`27`), Attempts (`7,815`), Duels (`1,023`):** All references (`TestQuestion.questionId`, `Attempt.paper`, `AttemptAnswer.questionId`) must remain 100% valid with zero broken foreign keys or silent `refId` overwrites.

### 1.2 Dataset Deduplication & Collision Avoidance
- `all_questions_clean.csv` (v1, `2,256` rows) is a strict `100%` subset of `all_questions_clean_v4.csv` (`83,272` rows) — never import v1 separately.
- `PYQBOX-*` `refId` namespace (`83,272` rows) is disjoint from existing `TW-*`, `MEDMCQA-*`, `JEEADV-*`, `QA-*`, `SEED-*` prefixes.
- Secondary cross-corpus dedupe check: after importing `PYQBOX-*` as `DRAFT`, run `normalizedStemHash` / `contentFingerprint` matching against the `467` `JEEADV-*` questions to link duplicates cleanly without deleting or mutating any question referenced by the `199` existing `Test`s.

---

## 2. Phased Rollout Waves (Expand → Backfill → Dual-Read → Cutover)

### Wave 0 — Documentation & Baseline Reconciliation *(Current)*
- Persist `ARCHITECTURE.md`, `MIGRATION-PLAN.md`, `FINDINGS-TO-FIX.md`, and `PROGRESS.json` in `docs/question-bank/`.
- Establish baseline assertions for `3,294` questions, `199` tests, `27` series, and existing unit/integration suites.

### Wave 1 — Additive Prisma Schema & Shared Contracts (`F-01`, `F-02`, `F-03`, `F-12`, `F-13`, `F-14`, `F-17`)
- **Non-destructive DDL only:**
  - Add new tables: `ExamSubject`, `Chapter`, `Subtopic`, `ExamSyllabusNode`, `QuestionClassification`, `QuestionAsset`, `QuestionAssetLink`, `QuestionSource`, `QuestionTranslation`, `QuestionCalibration`, `ImportJob`, `ImportCheckpoint`, `AiEnrichmentJob`, `AiEnrichmentTask`, `PracticeSession`, `PracticeItem`, `PracticeBookmark`, `UserQuestionMastery`.
  - Add nullable / defaulted columns on `Topic` (`chapterId`, `sortOrder`), `Question` (`chapterId`, `subtopicId`, `stemBlocksEn`, `stemBlocksHi`, `solutionBlocksEn`, `solutionBlocksHi`, `hasRichBlocks`, `renderComplexity`, `answerSpec`, `editorialState`, `licenceStatus`, `solutionState`, `qualityFlags`, `contentFingerprint`, `normalizedStemHash`, `duelEligible`, `estimatedTimeSec`), and `QuestionOption` (`imageUrl`, `blocksEn`, `blocksHi`).
  - Add PostgreSQL `pg_trgm` / GIN & composite indexes (`CONCURRENTLY` in production playbook or safe indexed migration).
- **Backfill existing `3,294` questions cleanly via idempotent script:**
  - Create `ExamSubject` links for every `(examId, subjectId)` pair currently observed in `Question` and `Test`.
  - Backfill `QuestionClassification` primary rows (`isPrimary = true`, `source = 'MANUAL'`) for all `3,294` existing questions.
  - Backfill `editorialState = 'APPROVED'` for the `3,292` approved questions (preserving `DRAFT`/`IN_REVIEW` for the remaining 2), `solutionState` (`VERIFIED` if `solutionEn` non-null else `MISSING`), `contentFingerprint`, `duelEligible = (type = 'MCQ_SINGLE')`, and `answerSpec` from existing `correctLabels`/`correctNumeric`/`numericTolerance`.
  - Backfill `QuestionSource` from existing `source` / `licence` / `refId` fields.
- **Verification Gate:** Assert `SELECT count(*) FROM "Question" = 3294`, `Test = 199`, `TestSeries = 27`, existing `api` unit tests pass, and `prisma migrate status` clean.

### Wave 2 — Shared `QuestionContentRenderer` (`F-04`, `F-05`)
- Add shared block normalizer + LaTeX AST tokenizer + sanitizer in `packages/shared`.
- Upgrade `apps/admin/src/components/MathText.tsx` and introduce `QuestionContentRenderer` in `apps/admin` and `apps/mobile`.
- Replace raw `formatMath(...)` calls in `apps/mobile/src/app/exam/[attemptId].tsx`, `apps/mobile/src/components/ReviewItem.tsx`, and `apps/mobile/src/app/duels/play.tsx`, adding `solutionImageUrl` + option-image + table + complex `\begin{...}` support while keeping Tier-1 fast native text for simple inline equations.
- **Verification Gate:** Visual & unit tests on `5,456` `$$` patterns, `bmatrix`/`array`/`aligned`/`cases`, HTML table sanitization, and Devanagari Hindi + math mixed rendering.

### Wave 3 — Resumable Bulk Ingestion CLI & Asset Dedupe (`F-06`, `F-07`, `F-19`)
- Implement `qb` CLI (`inventory`, `validate`, `classify`, `import`, `resume`, `verify`) and content-addressed `QuestionAsset` pipeline (`sha256` dedupe).
- Run `--dry-run` on `data/question-bank-v4-verified-20261117/` (79,809 packaged + 3,460 held + 3 asset-blocked) + `all_questions_clean_v4.csv`.
- Import into **local DB only** in `DRAFT` / `NEEDS_*` state (`NEVER` auto-approving):
  - All `79,809` packaged rows imported with `status = DRAFT`, `editorialState` mapped, `4,777` image questions linked to deduplicated `QuestionAsset`s.
  - All `3,460` held rows + `3` asset-blocked rows optionally staged into `DRAFT` with `editorialState = NEEDS_LAYOUT_FIX` / `NEEDS_KEY_VERIFICATION` / `REJECTED` (except exact duplicates which link as `QuestionSource` entries on canonical rows!), ensuring **zero silent data loss** across all `83,272` source records.
- **Verification Gate:** `qb verify` confirms 100% row/hash/asset reconciliation and `3,294` legacy questions remain untouched and functional in `199` tests & `27` series.

### Wave 4 — Async AI Enrichment Pipeline (`F-08`, `F-09`, `F-12`, `F-20`)
- Implement worker job queue (`AiEnrichmentJob` / `AiEnrichmentTask`) using `AiService` (Coarena gateway) with strict JSON schema validation, formula-preservation invariant checks, and independent answer-key verification/challenge.
- Validate on a 50-question local sample covering missing solutions, key discrepancies, fine-topic classification, and Hindi translation before scaling.
- Keep `QuestionTranslation.status = AI_DRAFT` separated from live `textHi` until structural + editorial gates pass.

### Wave 5 — Student Practice Center & Pet Intelligence Integration (`F-10`, `F-11`, `F-15`, `F-16`, `F-20`)
- Add Practice backend APIs (`PracticeModule`), 10-mode mobile UI (`/practice/*`), `UserQuestionMastery` tracking, and Pet Intelligence weak-topic deep links.
- Upgrade `TestsService.assemble` and `DuelsService.pickQuestions` with syllabus-node and `duelEligible` filters without breaking existing test/duel flows.

### Wave 6 — Admin Question Bank Manager & End-to-End Regression Suite (`F-17`, `F-18`)
- Ship Admin Question Bank Manager (Syllabus Tree, Hold & Discrepancy Triage Queue, Rich Block Preview Editor, AI Batch Enrichment Console).
- Run full monorepo `typecheck`, `build`, Jest unit/integration tests, CLI `verify`, and mobile/admin smoke verification.

### Wave 7 — Production Rollout Plan (Oracle VM — **REQUIRES EXPLICIT USER APPROVAL**)

> [!CAUTION]
> **STOP GATE:** Before running ANY command below against the Oracle VM (`161.118.171.193`, `/opt/testwise`), obtain explicit user confirmation as mandated by [AGENTS.md](file:///home/unknown/Desktop/projects/testwise/AGENTS.md).

**Production Checklist:**
1. **Pre-flight backup:** Run `/opt/testwise/src/deploy/oracle/backup.sh` on Oracle VM and confirm backup dump integrity in `/opt/testwise/backups/`.
2. **Capture production baseline counts:** Record exact pre-migration counts of `Exam`, `Subject`, `Topic`, `Question`, `Test`, `TestSeries`, `Attempt`, `Duel`, `User`, `Order`, `WalletTxn` on `testwise-postgres`.
3. **Check disk & volume headroom:** Ensure `/opt/testwise` and Docker `uploads` volume (or configured S3/R2 bucket) have sufficient free space for ~10,175+ verified question images and Postgres WAL/index growth (`83k` rows + JSONB blocks + trigram indexes).
4. **Sync & Build (`deploy/oracle/vm.sh`):** Sync allow-listed workspace code, build API + Admin containers, run `prisma migrate deploy` (via `migrate` one-shot service), and verify `/health` on `api1`, `api2`, and `worker`.
5. **Run idempotent backfill:** Execute `backfill-question-bank.ts --dry-run`, inspect output, then `--apply` (with user approval) to populate `ExamSubject`, `QuestionClassification`, and `QuestionSource` for existing production rows.
6. **Staged CLI Import (with user approval):** Run `qb inventory` -> `qb validate` -> `qb classify --apply` -> `qb import` (chunked `DRAFT` import, throttled so live exams/tournaments stay under <5% DB CPU) -> `qb verify`.
7. **Post-deploy smoke verification:** Verify `https://testwise.duckdns.org/health`, existing series/tests/tournaments/duels, Admin login + Question Bank Manager, and asset serving.

---

## 3. Rollback & Recovery Procedures

1. **Schema Rollback:** Because all Wave 1 changes are additive (new tables + nullable/defaulted columns), rolling back application containers to the previous image leaves the production DB 100% compatible with old Prisma queries.
2. **Bulk Import Rollback:** Every CLI `ImportJob` tags imported `Question` rows with `importJobId` / `importBatchId`. A job-level rollback script deletes only un-edited `DRAFT` rows created by that job and restores `QuestionVersion` snapshots for any updated rows, blocked automatically if an admin reviewed or a test referenced a row.
3. **Full DB Restore (Worst-Case):** Restore pre-deployment dump from `/opt/testwise/backups/FILE.sql.gz` per [DEPLOY-ORACLE.md](file:///home/unknown/Desktop/projects/testwise/docs/DEPLOY-ORACLE.md) (only with explicit user approval).
4. **Feature-Flag Kill Switches:** Practice Center, AI hints/explanations, and Hindi AI display can each be disabled independently via `AppConfig` (`features.flags`, `ai.settings`) without redeploying containers.
