# Admin Page: Question Bank Ingestion (`ImportPage`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present)
- **Route(s):** `/questions/import` ([`apps/admin/src/main.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/main.tsx))
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

## Scope & Investigation Methodology

Line-by-line inspection of all 2,087 lines of [`Import.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Import.tsx), [`ImportJobsController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import-jobs.controller.ts), [`AdminQuestionsController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.controller.ts#L216-L265) (`import/*`), [`ImportJobsService`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import-jobs.service.ts#L1-L250), and [`ImportService`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import.service.ts#L1-L150).

## Source Files Inspected

| File | Total Lines | Inspected Ranges | Symbols Covered |
| --- | --- | --- | --- |
| [`apps/admin/src/pages/Import.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Import.tsx) | 2,087 | 1-550, 551-1100, 1101-1650, 1651-2087 | `ImportPage`, `BulkDatasetJobsPanel`, `SpreadsheetImportPanel`, `NativeConfirmDialog`, breakdown panels |
| [`apps/api/src/questions/import-jobs.controller.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import-jobs.controller.ts) | 192 | 1-192 | `ImportJobsController` (`listJobs`, `inventory`, `classify`, `verify`, `syncTaxonomy`, `stage`, `getJob`, `listJobRows`, `commitJob`, `resumeJob`, `pauseJob`, `rollbackJob`) |
| [`apps/api/src/questions/questions.controller.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/questions.controller.ts) | 528 | 216-265 | `template`, `importList`, `importGet`, `importValidate`, `importCommit`, `importRollback` |
| [`apps/api/src/questions/import-jobs.service.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import-jobs.service.ts) | 2,706 | 1-250 | Raw v5 manifest/classification/staging DTO shapes |
| [`apps/api/src/questions/import.service.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/questions/import.service.ts) | 954 | 1-150 | Legacy spreadsheet upload limits (`MAX_ROWS = 5000`, `MAX_IMAGE_BYTES = 5MB`, magic byte checks) |

## Actual Implementation & Detailed Functionality

### Dual Ingestion Modes
`ImportPage` switches between two distinct pipelines via tabs ([`Import.tsx:434-457`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Import.tsx#L434-L457)):
1. **Tab 1 (`bulk`): 80k Bulk Dataset Jobs** (`BulkDatasetJobsPanel`) — operates on pre-bundled JSONL/image directories on the API server under `data/`.
2. **Tab 2 (`spreadsheet`): Single-File Spreadsheet (CSV / XLSX)** (`SpreadsheetImportPanel`) — uploads `.xlsx`/`.csv` sheets (up to 5,000 rows) + optional `.zip` diagram archive (up to 50 MB total multipart payload).

### Mode 1: Bulk Dataset Jobs (`BulkDatasetJobsPanel`)
([`Import.tsx:459-1324`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Import.tsx#L459-L1324))
- **RBAC:** `Inventory Dataset`, `Classification Report`, `Verify Integrity`, job listing, and staging row inspection require `content.read`. `Sync Canonical Taxonomy`, `Validate Dry-Run`, `Stage Dataset Job`, `Commit / Start`, `Resume`, `Pause`, and `Rollback` require `content.write`.
- **Configuration Strip:**
  - `sourceDir`: Validated client & server (`sourceDirField` Zod refinement) against `^data\/[a-z0-9._-]+(?:\/[a-z0-9._-]+)*$` with no `..` traversal (default `data/question-bank-v5`).
  - `batchSize`: `50-1000` rows (default `500`).
  - `limit`: Optional `1-100,000` integer for chunked staged commits.
  - `includeHeld` toggle: Controls whether quality-held (`HELD`) items enter as `DRAFT`.
  - `syncDryRun` toggle: Controls dry-run vs DB mutation for taxonomy sync (`includeJsonlTopics: true`).
- **6 Pipeline Preflight & Stage Actions:**
  1. `Inventory Dataset` -> `POST /v1/admin/import-jobs/inventory` + `GET /v1/admin/questions/summary`: renders file SHA-256 verification, image manifest SHA-256 & magic-byte checks, source reconciliation, hold reasons breakdown, and DB gap comparison.
  2. `Classification Report` -> `POST /v1/admin/import-jobs/classify` (`apply: false`): renders `pendingByExam`, `pendingBySubject`, `primaryPending`, and `unclassifiedReview`.
  3. `Verify Integrity` -> `POST /v1/admin/import-jobs/verify`: checks disk assets (`missingAssetsOnDisk`) and `answerSpec` samples (`invalidAnswerSpecs`).
  4. `Sync Canonical Taxonomy` -> `POST /v1/admin/import-jobs/sync-taxonomy` (`dryRun`, `includeJsonlTopics: true`).
  5. `Validate Dry-Run` -> `POST /v1/admin/import-jobs/stage` (`dryRun: true`).
  6. `Stage Dataset Job` -> `POST /v1/admin/import-jobs/stage` (`dryRun: false`): creates persistent `ImportJob` + staging rows and selects the new job.
- **Import Jobs Ledger & Live Polling:**
  - Fetches `GET /v1/admin/import-jobs` and `GET /v1/admin/import-jobs/:id`, polling every **2,500 ms** while `isPollingBoost` is true or any job status is in `ACTIVE_JOB_STATUSES` (`STAGING | VALIDATING | CLASSIFYING | IMPORTING`) ([`Import.tsx:504-538`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Import.tsx#L504-L538)).
  - Handles the **30-second client HTTP timeout** (`ApiError` status `0`, [`Import.tsx:665-669`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Import.tsx#L665-L669)): surfaces a non-fatal notice explaining the API continues committing in batches and live polling / `Pause` / chunked `Limit` recover safely.
  - Row actions: `Questions` link (`/questions?importJobId=...`), `Commit / Start` (`POST .../commit`), `Resume` (`POST .../resume`), `Pause` (`POST .../pause`), `Verify` (`POST .../verify`), and `Rollback` (`POST .../rollback` via `NativeConfirmDialog`).
- **Staging Row Inspector:**
  - Displays `stagingBreakdown.byDisposition` (`READY_DRAFT`, `HELD`) & `byStatus` (`STAGED`, `VALIDATED`, `IMPORTED`, `FAILED`, `SKIPPED`, `ROLLED_BACK`) clickable filter chips, paginated rows (`GET /v1/admin/import-jobs/:id/rows?pageSize=20`) with `refId`, `holdReasons`, `errorMessage`, and direct link to `/questions/:questionId`.

### Mode 2: Single-File Spreadsheet (`SpreadsheetImportPanel`)
([`Import.tsx:1799-2087`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Import.tsx#L1799-L2087))
- **Template Downloads:** `GET /v1/admin/questions/import/template?format=xlsx|csv` (`content.write`, [`Import.tsx:1873-1878`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Import.tsx#L1873-L1878)) — **note:** authenticated via `download()`, so a `CONTENT_READ`-only admin receives 403.
- **Two-Step Upload Flow:**
  1. `Check file` (`POST /v1/admin/questions/import/validate`): multipart `file` (`.xlsx`/`.csv`) + optional `images` (`.zip`, 50 MB limit), returning row counts, `newTopics`, error rows, and valid preview rows.
  2. `Import valid rows` (`POST /v1/admin/questions/import/:id/commit`): creates/updates questions in `DRAFT` and links to `/questions?importBatchId=...`.
- **Upload History & Undo:** `GET /v1/admin/questions/import` lists past `IMPORTED` batches with `View` and `Undo` (`POST /v1/admin/questions/import/:id/rollback`, gated by `NativeConfirmDialog`; server blocks with `409 Conflict` if any imported question was reviewed/approved or attached to a test).

## Edge Cases & Failure Handling
- **HTTP 30s Timeout During Large Commits:** `api.ts` aborts requests after 30s (`ApiError(0)`), which `commitMut` explicitly catches and converts into guidance to rely on 2.5s polling, `Pause`, or smaller `Limit` chunks ([`Import.tsx:665-669`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Import.tsx#L665-L669)).
- **Security Validation on `sourceDir`:** Both UI regex and backend `sourceDirField` Zod validator reject absolute paths and `..` directory traversal.

## Verification Status
- `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`).

## Related Documents
- [`pages/QUESTIONS.md`](./QUESTIONS.md)
- [`pages/TAXONOMY.md`](./TAXONOMY.md)
- [`CONTENT-MANAGEMENT.md`](../CONTENT-MANAGEMENT.md)
