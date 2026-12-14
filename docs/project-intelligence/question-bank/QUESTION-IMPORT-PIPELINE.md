# Question Import Pipeline (v5 Streaming Jobs & Legacy Batch Importer)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty — uncommitted v5 Python builder (`build_v5_bank.py`), streaming CLI (`questions-cli.ts`), `ImportJobsController` / `ImportJobsService`, `ImportService` updates, and Admin `Import.tsx`.

---

## 1. Scope & Investigation Methodology

Full trace of both Question Bank ingestion paths:
1. **v5 Streaming Resumable Pipeline:** Python corpus normalizer (`scripts/question-data/*`) -> `data/question-bank-v5/*` -> `questions-cli.ts` / `ImportJobsController` (`v1/admin/import-jobs/*`) -> `ImportJobsService` -> `ImportJob` + `QuestionStaging` + `QuestionAsset` + `Question`.
2. **Legacy Spreadsheet Importer:** `AdminQuestionsController` (`v1/admin/questions/import/*`) -> `ImportService` -> `ImportBatch`.

## 2. Source Files Inspected

- `scripts/question-data/build_v5_bank.py` (1–996)
- `scripts/question-data/canonical_syllabus.py` (1–2014)
- `apps/api/scripts/questions-cli.ts` (1–219)
- `apps/api/src/questions/import-jobs.controller.ts` (1–192)
- `apps/api/src/questions/import-jobs.service.ts` (1–2706)
- `apps/api/src/questions/import.service.ts` (1–954)
- `apps/api/src/questions/questions.controller.ts` (216–267)
- `apps/api/src/common/storage.service.ts` (1–139)
- `apps/admin/src/pages/Import.tsx` (1–2087)
- Unit tests: `import.service.spec.ts` (1–230), `import-jobs.spec.ts` (1–823), `test_build_v5_bank.py` (1–293)

## 3. Actual Implementation Description

| Pipeline Path | Status Tag | Confidence | Notes |
| --- | --- | --- | --- |
| **v5 Python Corpus Builder (`build_v5_bank.py`)** | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` | Produced `80,914` canonical rows from `83,277` CSV rows |
| **v5 Streaming CLI & ImportJobs API** | `IMPLEMENTED_AND_RUNTIME_VERIFIED` | `HIGH` | Executed `ImportJob` `cmxira7490000mz4mjl73rz7k` locally (`80,126` created, `788` held, `9,276` verified asset files) |
| **Content-Addressed Media Dedupe (`QuestionAsset`)** | `IMPLEMENTED_AND_RUNTIME_VERIFIED` | `HIGH` | SHA-256 magic-byte verification into `uploads/questions/<sha256>.<ext>` |
| **Admin Bulk Import Ledger (`Import.tsx`)** | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` | Two-mode UI (`BulkDatasetJobsPanel` + `SpreadsheetImportPanel`) |
| **Legacy XLSX/CSV Importer (`ImportService`)** | `IMPLEMENTED_AND_TEST_VERIFIED` (`LEGACY` for bulk scale) | `HIGH` | Retains 29-column template (`QUESTION_IMPORT_COLUMNS`), zip staging, `ImportBatch` rollback |

## 4. Detailed Functionality

### 4.1 Phase 1 — Python Corpus Cleaning & Packaging (`build_v5_bank.py`)
- Reads `all_questions_clean_v4.csv` (`83,272` rows) + `questions_review_v4.csv` (`5` rows).
- Performs deterministic text repair (`clean_text_field`, lines `102-172`): strips `"Enter your answer..."` UI suffixes (`4,923`), drops placeholder solutions (`1,803`), normalizes LaTeX delimiters (`27`), removes `\ufffe`/`\x02`/`\x07`/`\x08`/`\ufffd` OCR/control artifacts, splits inline images (`[Image: ...]`, Markdown `![]()`, `<img src>`) and math delimiters into ordered `ContentBlock[]` (`parse_rich_field`, lines `229-324`).
- Validates asset magic headers (`load_asset_index`, `173-202`), parses 5 numeric answer formats (`parse_numeric_answer`, `325-382`), deduplicates within/across exams (`merge_canonical_group`, `681-742`), and emits `READY_DRAFT` (`80,126`) vs `HELD` (`788`) records in `questions.jsonl`.

### 4.2 Phase 2 — Streaming Staging, Commit, Pause, Resume, Verify & Rollback (`ImportJobsService`)
Exposed via both CLI (`apps/api/scripts/questions-cli.ts`: `inventory`, `validate`, `classify`, `import`, `resume`, `verify`, `rollback`) and HTTP (`v1/admin/import-jobs/*`, `import-jobs.controller.ts:68-192`):
1. **`inventory` (`475-676`):** Reads `questions.jsonl`, `canonical-taxonomy.json`, `images-manifest.json`, checks sample magic bytes (`verifyAssetOnDisk`), and compares counts against Postgres without mutating anything.
2. **`syncCanonicalTaxonomy` (`680-1097`):** Idempotently upserts 5-level canonical taxonomy and `ExamSyllabusNode` tree.
3. **`validateAndStage` (`1410-1600`):** Streams `questions.jsonl` line-by-line, enforces `normalizeAnswerSpec` (`import.service.ts:106-210`) + `contentBlockSchema`, stages rows into `QuestionStaging` (`@@unique([jobId, refId])`), writes **zero** media files on dry-run/stage.
4. **`commitJob` & `resumeJob` (`1666-2411`):**
   - Processes staged rows in batches (`batchSize` clamped `1..1000`, default `500`), checks `job.status === 'PAUSED'` before each batch to yield cleanly (`pauseJob`), and updates `ImportJob.checkpoint = { lastRefId, batchNo, includeHeld }` after each transaction.
   - Deduplicates images via `ensureAssetCommitted` (`1602-1643`): validates SHA-256 & image magic bytes, writes `uploads/questions/<sha256><ext>` atomically (`writeFile` with `{ flag: 'wx' }` ignoring `EEXIST`), and rewrites block `url` + `assetId` (`rewriteBlocksWithAssets`, `1645-1660`).
   - Non-destructive merge guard (`1971-1988`): if a matching `refId` or `canonicalHash` already exists and `existing.status !== 'DRAFT'`, appends `QuestionSource` records (`skipDuplicates: true`), marks staged row `SKIPPED`, and leaves approved questions untouched.
   - Safety gate (`2004-2007`): Every imported question gets `status: 'DRAFT'`, `contentVerified: false`, `licenceStatus: 'UNVERIFIED'`, `publishEligible: false`.
   - Default excludes `HELD` rows unless `includeHeld: true` (for local `ImportJob` `cmxira7490000mz4mjl73rz7k`, all `788` `HELD` rows stayed in `QuestionStaging` with `status = 'VALIDATED'`).
5. **`rollbackJob` (`2432-2477`):** Refuses rollback with `409 Conflict` if **any** job-created question moved out of `'DRAFT'` or is referenced by any `Test` (`TestQuestion`). Otherwise deletes `DRAFT` job questions in a 120s transaction and resets staging rows to `'ROLLED_BACK'`.
6. **`verify` (`2624-2706`):** Audits DB totals, sampled `answerSpecSchema` validity, asset file presence/SHA-256 on disk, and staging reconciliation.

### 4.3 Legacy Spreadsheet Importer (`ImportService`, `import.service.ts`)
- Endpoints: `GET /v1/admin/questions/import/template?format=xlsx|csv`, `POST /v1/admin/questions/import/validate` (spreadsheet + optional `.zip` of images, validates magic bytes + MIME, caches buffers by SHA-256 in memory `stagedImageCache`), `POST /v1/admin/questions/import/:id/commit`, `POST /v1/admin/questions/import/:id/rollback`.
- Preserves Excel leading-zero numeric text coercion (`cellText` lines `214-228`), optional `answer_spec` / `content_blocks` / `solution_blocks` JSON columns alongside flat CSV columns (`QUESTION_IMPORT_COLUMNS`, `schemas.ts:308-332`).

## 5. Data Flow & Control Flow

```mermaid
sequenceDiagram
  participant Admin as CLI / Import.tsx
  participant Ctrl as ImportJobsController
  participant Svc as ImportJobsService
  participant PG as PostgreSQL
  participant FS as uploads/questions/

  Admin->>Ctrl: POST /v1/admin/import-jobs/stage {sourceDir: "data/question-bank-v5"}
  Ctrl->>Svc: validateAndStage()
  Svc->>PG: Stream JSONL -> upsert QuestionStaging (80,126 READY_DRAFT, 788 HELD)
  Admin->>Ctrl: POST /v1/admin/import-jobs/:id/commit {batchSize: 500}
  Ctrl->>Svc: commitJob()
  loop Batch (<=1000 rows, checks PAUSED)
    Svc->>FS: Verify SHA-256 & magic bytes -> write <sha256>.<ext> (wx)
    Svc->>PG: Transaction: Create Question (DRAFT/UNVERIFIED) + Options + Assets + Sources + Classifications
    Svc->>PG: Save ImportJob.checkpoint {batchNo, lastRefId}
  end
```

## 6. Dependencies & Configuration

- `import-jobs.controller.ts:20-32`: `sourceDir` is restricted by regex (`/^data\/[a-z0-9._-]+(?:\/[a-z0-9._-]+)*$/i`) with path-traversal rejection (`!isAbsolute`, no `..`) so arbitrary OS directories cannot be read via HTTP.
- Local execution `ImportJob` `cmxira7490000mz4mjl73rz7k` (`2026-12-11T09:00:43Z -> 09:11:53Z`) took ~11m 10s for `80,126` questions (`81` batches, `0` failures).

## 7. Edge Cases & Known Limitations

1. **Public Base URL Baking in Asset URLs (`import-jobs.service.ts:334-337, 1639`):** If `PUBLIC_API_URL` is configured at import time, full `http(s)://...` URLs get persisted in `QuestionAsset.url` and `contentBlocks`; `resolveMediaUrl()` in both Admin and Mobile handles rewriting `localhost`/relative `/uploads/...` dynamically at render time.
2. **Legacy Importer Memory Constraints:** `ImportService` loads full spreadsheet rows + zip buffers into memory (`ImportBatch.rows` JSONB + `stagedImageCache`), unsuitable for `>5k` rows (superseded by `ImportJobsService`).
3. **Checkpoint Pause Semantics:** `pauseJob` sets `ImportJob.status = 'PAUSED'` (`import-jobs.service.ts:2419-2422`); an active `commitJob` loop stops *between* batches when it polls `ImportJob` status, while in-flight HTTP `commit` requests may time out at reverse proxies if run synchronously for 80k items (CLI recommended for initial 80k run).

## 8. Verification Status

- `import-jobs.spec.ts` & `import.service.spec.ts` passed (part of `7 suites, 75/75 tests passed`).
- Local Postgres confirms `ImportJob` `cmxira7490000mz4mjl73rz7k` `COMPLETED`: `createdItems: 80,126`, `heldItems: 788`, `failedItems: 0`, `assetStats.verifiedFiles: 9,276`, `0` missing/failed files.

## 9. Related Documents

- [CURRENT-DATASET-STATUS.md](./CURRENT-DATASET-STATUS.md)
- [CLASSIFICATION-AND-DEDUPLICATION.md](./CLASSIFICATION-AND-DEDUPLICATION.md)
- [QUESTION-SCHEMA.md](./QUESTION-SCHEMA.md)
- [LEGACY-COMPATIBILITY.md](./LEGACY-COMPATIBILITY.md)
