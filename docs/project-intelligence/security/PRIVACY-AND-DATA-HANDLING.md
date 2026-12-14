# Privacy, Telemetry, Exports & Data Handling — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + `docs/project-intelligence/` artifacts)

---

## 1. Scope & Investigation Methodology

This document analyzes PII flows, consent tracking, data-subject export & erasure workflows (GDPR Articles 15/17/20), admin bulk exports, telemetry capture & IP/UA storage, minor protections, and scheduled/manual retention enforcement across student UI (`privacy.tsx`), telemetry (`TelemetryService`, `requestMonitor`), monitoring (`MonitoringService`), proctoring retention (`ProctoringService`), and admin export/erasure controllers (`EnterpriseExportsController`, `AdminOpsController`).

---

## 2. Source Files Inspected

| Source File | Total Lines | Inspected Range | Purpose |
|---|---:|---|---|
| `apps/mobile/src/app/privacy.tsx` | 87 | 1–87 (full) | Student self-service JSON data export (`/v1/me/export`) & deletion request (`/v1/me/delete-request`) |
| `apps/api/src/student.controller.ts` | 425 | 1–425 (full) | Student `/v1/me/export`, `/v1/me/delete-request` ticket creation |
| `apps/api/src/admin/admin-ops.controller.ts` | 500 | 440–468 (full inspected) | `POST /v1/admin/users/:userId/delete` anonymization & financial blocks |
| `apps/api/src/admin/enterprise-exports.controller.ts` | 465 | 1–465 (full) | `ExportJob`, `GDPRRequest`, `ScheduledExport`, `DataRetentionPolicy`, CSV builder |
| `apps/admin/src/pages/DataExport.tsx` | 1380 | 80–180 (full inspected) | Admin Data Export & GDPR UI console |
| `apps/api/src/telemetry/telemetry.controller.ts` | 49 | 1–49 (full) | `POST /v1/telemetry/events`, `tw_vid` visitor cookie, `x-device-id` header |
| `apps/api/src/telemetry/telemetry.service.ts` | 681 | 1–681 (full) | `VisitorSession`, `UserTelemetryEvent`, `recordHttpActivity`, fraud scan |
| `apps/api/src/admin/request-monitor.ts` | 50 | 1–50 (full) | Per-request logging middleware (strips query/body/UA in `RequestLog`, preserves `ip` + `userId`) |
| `apps/api/src/admin/services/monitoring.service.ts` | 1033 | 1–170 (full inspected) | `RequestLog` DB persistence (`piiRedacted: true`, stores `ip` up to 64 chars) |
| `apps/api/src/common/all-exceptions.filter.ts` | 129 | 1–129 (full) | Strips bodies/queries/credentials from 5xx `AuditEvent` telemetry |
| `apps/api/src/proctoring/proctoring.service.ts` | 799 | 140–223, 780–799 | Minor adult-age check, consent versioning, `applyRetention()` media purge |
| `apps/api/src/wallet/wallet.controller.ts` | 307 | 255–271 | `shippingCsv` (formula-injection safe reference implementation) |
| `apps/mobile/src/lib/telemetry.ts` | 780 | 1–780 (full) | Mobile/web telemetry batching & visitor ID propagation |

---

## 3. Actual Implementation Description

| Privacy / Data Area | Implementation Summary | Status | Confidence |
|---|---|---|---|
| **Self-Service Export (`/v1/me/export`)** | Students can download their own account data JSON via `privacy.tsx` (Blob download on web, native OS Share sheet on mobile). | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| **GDPR Erasure Workflow** | Students file a `DATA_DELETION` support ticket (`/v1/me/delete-request`). Admins process erasure via either `AdminOpsController.deleteUser` (`admin-ops.controller.ts:441-468`) or `EnterpriseExportsController` (`enterprise-exports.controller.ts:275-293`), verifying zero pending refunds/rewards/redemptions/held coins/active duel rooms, then nullifying core PII columns on `User` and revoking sessions. **Gaps remain across secondary tables (`SEC-007`).** | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **HTTP Telemetry PII Stripping** | `requestMonitor` (`request-monitor.ts:27-32`) + `MonitoringService.logRequest` (`102-109`) omit query strings, request bodies, response bodies, and user agents (`userAgent: null, piiRedacted: true`), **but retain client `ip` and `userId`** in `RequestLog`; `telemetry.recordHttpActivity` (`request-monitor.ts:34-45`) additionally stores `userAgent`, `deviceFingerprint`, and `ip` in `VisitorSession` / `UserTelemetryEvent`. | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| **Proctoring Media Retention** | Hourly Redis-locked interval (`job:proctor-retention`, `proctoring.service.ts:88,781-798`) purges `ProctorSnapshot` files (`evidenceRetentionDays`) and `ProctorFlag` evidence (`evidenceRetentionDays` / `confirmedEvidenceRetentionDays`) from `PRIVATE_DIR` while keeping audit flag rows intact. | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| **Enterprise Data Retention (`DataRetentionPolicy`)** | Manual admin endpoint `POST /v1/admin/enterprise/exports/retention/run` (`enterprise-exports.controller.ts:443-464`) runs retention on only 3 tables (`RequestLog`, `UserTelemetryEvent`, `ExportJob`), ignores `archiveAfterDays` / `deleteAfterDays`, lacks any `setInterval`/cron scheduler, and deletes `ExportJob` DB rows without removing `.csv`/`.json` files on disk (`SEC-007`). | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **Admin Bulk CSV Exports** | `EnterpriseExportsController.rowsToCsv` (`47-55`) exports `user_data`, `orders`, `attempts`, `audit_log`, `analytics`, `financial`, `full_backup` to `PRIVATE_DIR/exports` **without neutralizing Excel/Sheets formula prefixes (`=`, `+`, `-`, `@`)**, unlike `AdminWalletController.shippingCsv` (`wallet.controller.ts:260-264`). | **Gap `SEC-006`** | `HIGH` |

---

## 4. Detailed Functionality, Data Flow & Control Flow

```mermaid
flowchart TD
    Stu["Student: /privacy UI"] -->|"GET /v1/me/export"| Export["JSON Export (Web Blob / Mobile Share)"]
    Stu -->|"POST /v1/me/delete-request"| Ticket["SupportTicket (category=DATA_DELETION)"]
    Ticket --> AdmDel["Admin: deleteUser() or GDPRRequest(erasure)"]
    AdmDel -->|"Block if held coins / refunds / active duels / rewards"| Guard["Financial Hold Check"]
    Guard -->|"Clear User.* PII & set deletedAt + revoke tokens + Redis pub/sub"| UserClean["User Anonymized"]
    UserClean --> Residual["RESIDUAL PII REMAINS (SEC-007): VisitorSession/RequestLog IPs, Orders, ProctorSnapshot/Session, AuditEvent"]
```

### 4.1 What GDPR Erasure Currently Erases vs Retains (`SEC-007`)
In both `AdminOpsController.deleteUser` (`admin-ops.controller.ts:456-464`) and `EnterpriseExportsController` (`enterprise-exports.controller.ts:285-293`):
- **Cleared on `User`:** `email: null`, `passwordHash: null`, `phone: null`, `firebaseUid: null`, `displayName: 'Deleted user'`, `avatarUrl: null`, `dateOfBirth: null`, `status: 'SUSPENDED'`, `deletedAt: new Date()`. Tokens revoked + `user:invalidated` published; `DATA_DELETION` support tickets closed (`admin-ops.controller.ts:462` also stamps `VisitorSession.endedAt`, whereas `enterprise-exports.controller.ts` skips even that).
- **Retained Unredacted (Audit / Operational / Privacy Risk):**
  - `Redemption.shippingAddress` (full name, phone, street address, pincode) and UPI payout identifiers (`upiId`).
  - `VisitorSession` (`ip`, `userAgent`, `deviceFingerprint`, `geoCountry/City`) & `UserTelemetryEvent` tied to `userId`.
  - `RequestLog` (`ip`, `userId`) & `AuditEvent` (`meta` payloads).
  - `ProctorSession` (`device`, `deviceId`, `integrity`, `snapshotKey`), `ProctorSnapshot`, and `ProctorFlag` evidence media (purged only when `ProctoringService.applyRetention()` timer expires after `evidenceRetentionDays` / `confirmedEvidenceRetentionDays`).
  - `Order` & `SupportTicketMessage` free-text messages.
  *(Financial ledgers `LedgerEntry`/`WalletTxn` are intentionally retained for statutory audit per `admin-ops.controller.ts:465`, but shipping/device/IP/proctoring PII tied to `userId` is not scrubbed on erasure.)*

### 4.2 Enterprise Retention & Scheduled Export Deficiencies (`SEC-007`)
Inspection of `apps/api/src/admin/enterprise-exports.controller.ts:443-464` reveals four design gaps compared to `DataRetentionPolicy` schema & `DataExport.tsx` UI (`DataExport.tsx:89-113`):
1. **No Automated Scheduler:** Neither `ScheduledExport` nor `DataRetentionPolicy` has an `OnModuleInit` / `setInterval` / cron runner anywhere in `apps/api/src/`. Both only execute when an admin manually invokes HTTP endpoints.
2. **Hardcoded 3-Table Switch:** `runRetention()` only handles `entityType === 'RequestLog' | 'UserTelemetryEvent' | 'ExportJob'`. Configuring policies for `AuditEvent`, `ProctorSnapshot`, `VisitorSession`, `Order`, or `User` silently updates `lastRun`/`nextRun` while deleting **0 records**.
3. **Ignored Schema Fields:** `archiveAfterDays` and `deleteAfterDays` exposed in `DataRetentionPolicy` (`DataExport.tsx:108-109`) are never read by `runRetention()`, which only uses `retentionDays`.
4. **Orphaned Export Files on Disk:** `entityType === 'ExportJob'` calls `prisma.exportJob.deleteMany({ where: { expiresAt: { lt: new Date() } } })` (`457`) without reading `fileUrl`/`filePath` and unlinking files from `EXPORT_DIR` (`PRIVATE_DIR/exports`), accumulating unpurged PII exports on the shared Docker volume.

### 4.3 Age / Minor Controls & Telemetry
- **Minor Protection:** Age policy (`policy.age.adultAge`) restricts camera/mic proctoring (`proctoring.service.ts:157-159`), UPI withdrawals (`wallet.service.ts`), paid duels (`paid-duels.service.ts`), and public leaderboard full-name display (`duels.service.ts:53`, `results.policy.hideMinorNames` masks minor names via `publicName()`).
- **Privacy Notice Integrity (`ProctorPreflight`):** Mobile consent (`exam/check.tsx:150-203`) records explicit `consentVersion`, `consent.camera/microphone/screen`, `textVersion`, and `purposes[]` on `ProctorSession`. Student microphone analysis (`useProctoring.ts:294`) explicitly avoids storing raw full transcripts (`never a full transcript`), sending only matched spoken-answer flags/short evidence clips.

---

## 5. Edge Cases & Known Gaps

- **CSV Formula Injection (`SEC-006`):** `EnterpriseExportsController.rowsToCsv` (`enterprise-exports.controller.ts:47-55`) quotes strings (`"${raw.replace(/"/g, '""')}"`) without escaping leading `=`, `+`, `-`, `@`, `\t`, `\r`, whereas `AdminWalletController.shippingCsv` (`wallet.controller.ts:262`) prefixes a single quote `'` before formula characters. Admin exports of `user_data` (`displayName`), `audit_log`, or `orders` are vulnerable if opened in Excel/LibreOffice.
- **`RequestLog` & `VisitorSession` Unbounded Retention Unless Manually Triggered:** Until an admin sets up and manually triggers `retention/run` (or runs external DB cleanup), `RequestLog` and `UserTelemetryEvent` accumulate indefinitely — degrading DB performance (`PERF-001`) and retaining IP PII indefinitely.

---

## 6. Verification Status

- `privacy.tsx` and `/v1/me/export` & `/v1/me/delete-request` verified in source (`IMPLEMENTED_SOURCE_VERIFIED`, `HIGH`).
- `AdminOpsController.deleteUser` and `EnterpriseExportsController` verified in source (`PARTIALLY_IMPLEMENTED`, `HIGH`).
- `ProctoringService.applyRetention` scheduler verified (`proctoring.service.ts:88`, `781-798`) (`IMPLEMENTED_SOURCE_VERIFIED`, `HIGH`).

---

## 7. Related Documents

- [SECURITY-ARCHITECTURE.md](./SECURITY-ARCHITECTURE.md)
- [ACCESS-CONTROL-MATRIX.md](./ACCESS-CONTROL-MATRIX.md)
- [CONFIRMED-SECURITY-FINDINGS.md](./CONFIRMED-SECURITY-FINDINGS.md)
