# Admin Page: Data Export & GDPR/CCPA Privacy (`DataExport`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present; investigation strictly read-only on application code)

---

## 1. Scope & Investigation Methodology

Line-by-line inspection of all 1,380 lines of [`DataExport.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/DataExport.tsx) (`/exports` & `/gdpr`), [`EnterpriseExportsController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/enterprise-exports.controller.ts), and cross-repo cron/worker verification (`steps/653` & `task-660`).

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Line Ranges | Symbols Covered |
| :--- | :---: | :--- | :--- |
| `apps/admin/src/pages/DataExport.tsx` | 1,380 | `1-1380` (full, 3 chunks) | `DataExport` (5 tabs + 4 modals) |
| `apps/api/src/admin/enterprise-exports.controller.ts` | 465 | `1-465` (full) | `EnterpriseExportsController`, `rowsToCsv` |
| `apps/api/prisma/seed.ts` | 499 | `479-490` | Initial 3 `DataRetentionPolicy` seeds (`RequestLog`, `UserTelemetryEvent`, `ExportJob`) |

---

## 3. Routes & Permissions

- **Routes:** `/exports` (activates `jobs` tab) and `/gdpr` (auto-activates `gdpr` tab via `useEffect`, `DataExport.tsx:171-174`).
- **RBAC:** Read (`exports.read`: `SUPER_ADMIN`, `FRAUD`, `SECURITY`, `INCIDENT_COMMANDER`, `DATA_OFFICER`); Write (`exports.write`: `SUPER_ADMIN`, `DATA_OFFICER`). Note: `Process Now`, `New Export`, `New Privacy Request`, `Run All Due Now`, `Run Retention Now`, and delete controls disable/hide cleanly when `!can('exports.write')`.

---

## 4. Five Workspace Tabs & Verified Backend Behavior

| Tab | UI Controls & APIs | Real Behavior, Caps & Gaps | Status / Confidence |
| :--- | :--- | :--- | :--- |
| **`jobs`** (`:548-705`) | 15s poll (`GET .../exports/jobs?pageSize=20`), filter by `type` & `status`, `Process Now` (`POST .../jobs/:id/process`), `Download` (`GET .../jobs/:id/download`), `Delete` (`DELETE .../jobs/:id`). | Generates files (max **5,000 rows/job**) in `PRIVATE_DIR/exports` with SHA-256 checksums and 7-day expiry (`expiresAt`). **Findings (`ADM-025`):** (1) Selecting `'financial'` (labeled *"Financial Ledger"*) actually exports `prisma.order` rows (`enterprise-exports.controller.ts:122`), **NOT** `LedgerEntry`; (2) `'full_backup'` (*"Platform Snapshot"*) writes only a 1-row count summary `{ exportedAt, usersCount, ordersCount, attemptsCount }` (`:145-152`); (3) `rowsToCsv` (`:47-55`) does not escape CSV formula characters (`=,+,-,@`). | `PARTIALLY_IMPLEMENTED` (`HIGH`) |
| **`gdpr`** (`:707-820`) | Status filter, `New Privacy Request` (`POST .../gdpr`), `Process` (`POST .../gdpr/:id/process`), `Download Data`. | **Partial Execution (`PARTIALLY_IMPLEMENTED`, `HIGH`):** `access \| export \| portability` creates & downloads a JSON `user_data` export. `erasure \| deletion` enforces the 5 financial/duel conflict locks (`pendingRefunds`, `pendingRewards`, `pendingRedemptions`, `wallet.held > 0`, `activeDuelRooms`), anonymizes `User`, closes `DATA_DELETION` tickets, revokes tokens, and publishes Redis `revoked:user:{id}` + `user:invalidated`. However, `rectification \| restriction \| objection` mark `GDPRRequest.status = 'completed'` **without mutating user records or enforcing processing flags** (`:295-305`). | `PARTIALLY_IMPLEMENTED` (`HIGH`) |
| **`scheduled`** (`:822-915`, `:1170-1272`) | Create (`name`, `type`, `format`, `schedule`, `cronExpression`, `destination`: `local \| s3 \| gcs`, `enabled`), toggle `enabled`, delete, `Run All Due Now` (`POST .../scheduled/run`). | **Manual Trigger & Destination Ignored (`ADM-026`, `PARTIALLY_IMPLEMENTED`, `HIGH`):** No background cron runs `ScheduledExport` (`steps/653`, `task-660`). Clicking `Run All Due Now` runs **every** `enabled: true` schedule regardless of `nextRun` (`:369`), and `processJob` ignores `destination` (`s3`/`gcs`) and always writes to local `PRIVATE_DIR/exports`. | `PARTIALLY_IMPLEMENTED` (`HIGH`) |
| **`retention`** (`:917-987`, `:1274-1377`) | Upsert/edit `DataRetentionPolicy` (`entityType`, `retentionDays`, `archiveAfterDays`, `deleteAfterDays`, `enabled`), toggle `enabled`, `Run Retention Now` (`POST .../retention/run`). | **Manual Trigger & Ignored Sub-Fields (`ADM-027`, `PARTIALLY_IMPLEMENTED`, `HIGH`):** No automated worker executes retention (`task-660`). Running manually deletes old rows **only** for `RequestLog`, `UserTelemetryEvent` (using `retentionDays`), and expired `ExportJob` (`expiresAt < now`, `:450-459`). Both `archiveAfterDays` and `deleteAfterDays` UI inputs are stored in DB and never read during `runRetention`! | `PARTIALLY_IMPLEMENTED` (`HIGH`) |
| **`create`** (`:989-1090`) | Choose dataset, format (`json \| csv`), optional `userId`, `fromDate`/`toDate`, custom `filters` JSON, `Process immediately` toggle. | Chains `POST /jobs` -> optional `POST /jobs/:id/process` seamlessly. | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |

---

## 5. Related Documents

- [USER-MANAGEMENT.md](../USER-MANAGEMENT.md)
- [SUPPORT.md](./SUPPORT.md)
- [ADMIN-TO-RUNTIME-MATRIX.md](../ADMIN-TO-RUNTIME-MATRIX.md)
