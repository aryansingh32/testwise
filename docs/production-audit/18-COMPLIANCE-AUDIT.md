# 18 — Privacy, Consent, Data Governance & Configurable Policy Audit

**Audit Date:** 2026-12-20 · **Commit:** `3e8ba661`  
**Scope Note:** Per project directives, this audit evaluates **technical enforcement** of Testwise's admin-configurable legal policies, age/DOB gates, guardian consent controls, data exports, account deletion, telemetry opt-out, and retention automation — without speculating on jurisdiction-specific legal opinions.

---

## 1. Confirmed Findings

### `COMP-001` — **P1 (High)** — `/v1/me/export` Returns Raw Internal User Columns & Omits Core User Data Tables
- **File:** `apps/api/src/student.controller.ts:392-406`
- **Root Cause:** Returns `user` minus only `passwordHash` (exposing `firebaseUid`, internal flags, referral linkage metadata, etc.) and exports only `exams`, `registrations`, `attempts`, `orders`, `tickets`, `xp`.
- **Missing Records:** `wallet`, `walletTxns`, `redemptions` (shipping/UPI details), `enrollments`, `practiceSessions`/`practiceAnswers`, `userTopicMastery`, `notebookEntries`, `duelParticipants`/`duels`, `notifications`, `notificationSettings`, `pushDevices` (metadata), `petPreference`, `petEvents`, `referralCommissions`.
- **Remediation:** Explicitly allowlist safe profile fields in `/v1/me/export` and include all student-owned personal records (excluding secrets/tokens/internal moderation notes). Add regression test.
- **Status:** Open.

### `COMP-002` — **P1 (High)** — Account Erasure Leaves PII Across Related Tables & Storage
- **File:** `apps/api/src/admin/enterprise-exports.controller.ts:299-307`
- **Root Cause:** `processGdpr` (`erasure`/`deletion`) clears `User.{email,passwordHash,phone,firebaseUid,avatarUrl,dateOfBirth}`, sets `displayName = 'Deleted user'`, `status = 'SUSPENDED'`, `deletedAt = now`, revokes tokens, and closes deletion tickets — **but leaves intact**:
  - `PushDevice` active push tokens (still targetable for notifications unless `deletedAt` filtered everywhere!)
  - `Redemption` shipping addresses / phone numbers / UPI handles
  - `SupportTicket` / `TicketMessage` free-text PII
  - `UserTelemetryEvent` (`ip`, `userAgent`, `deviceFingerprint`) & `VisitorSession`
  - `ProctorSnapshot` biometric/camera images in private storage
  - `Order` snapshot metadata (retain minimal accounting fields, strip non-essential personal fields)
- **Remediation:** Expand erasure workflow inside a transaction to deactivate `PushDevice` rows, scrub non-financial PII from `Redemption` (completed/cancelled) and telemetry/session rows (anonymize `ip`/`deviceFingerprint`), queue deletion of `ProctorSnapshot` files past retention, and keep immutable accounting ledger references intact. Also unify `AdminSupportController.deleteUser` and `processGdpr` into one shared erasure service.
- **Status:** Open.

### `COMP-003` — **P1 (High)** — Minor `guardianConsent` Is Self-Attestable With Zero Verification Evidence
- **File:** `apps/api/src/auth/auth.service.ts:226-230, 348-356`
- **Root Cause:** `onboard()` and `updatePreferences()` accept `{ guardianConsent: true }` directly from the student's own session with no guardian contact, OTP/email confirmation, or immutable consent timestamp/version audit record.
- **Impact:** Any under-18 user can flip `guardianConsent` to `true` via a single `PATCH /v1/me/preferences` call and bypass `minorRequiresGuardianConsent` gates on tournaments, duels, and Pet checks.
- **Remediation:** Record consent metadata (`guardianConsentAt`, `policyVersion`, audit log event) and expose configurable consent mode in `policy.age` (keeping self-attestation clearly flagged or requiring verified guardian email/code when configured). Ensure `PATCH /v1/me/preferences` logs every change to `AuditEvent`.
- **Status:** Open.

### `COMP-004` — **P2 (Medium)** — `DataRetentionPolicy` Has No Automated Scheduler & Only Handles 3 Entity Types
- **File:** `apps/api/src/admin/enterprise-exports.controller.ts:457-478`
- **Root Cause:** Retention runs **only** when an admin manually invokes `POST /v1/admin/enterprise/exports/retention/run` (unlike `MonitoringService` `request-log-retention` and `ProctoringService` `proctor-retention`). Further, `runRetention()` only deletes `RequestLog`, `UserTelemetryEvent`, and `ExportJob`; policies created for any other `entityType` silently delete 0 rows while still updating `lastRun`!
- **Remediation:** Validate supported `entityType` values in Zod schema (or implement cleanup for `VisitorSession`, `PetEvent`, `PushDelivery`, `AttemptEvent`, etc.), return per-policy status (`executed` vs `unsupported`), and schedule via `AdaptiveScheduler` with Redis lock.
- **Status:** Open.

### `COMP-005` — **P2 (Medium)** — Duplicate `GDPRRequest` & `DataSubjectRequest` Models
- **File:** `apps/api/prisma/schema.prisma:3262-3276, 3441-3455`
- **Root Cause:** Both models share nearly identical columns and redundant single-column indexes on `@unique verificationToken`, yet runtime controllers only read/write `GDPRRequest`.
- **Remediation:** Document `DataSubjectRequest` as deprecated (do not drop until production backup confirmed) and ensure all admin/student privacy workflows use `GDPRRequest` consistently.
- **Status:** Open.

### `COMP-006` — **P2 (Medium)** — Default `legal.links` Empty (`""`) Require Pre-Launch Configuration Check
- **File:** `packages/shared/src/config.ts:255-268`
- **Root Cause:** `termsUrl` and `privacyUrl` default to `""` (configurable via Admin → Settings). Good that they are admin-configurable per country/policy, but production readiness check should confirm non-empty HTTPS URLs are configured and that empty values never render dead clickable links in mobile/web UI.
- **Remediation:** Verify empty `legal.links` hide or disable links gracefully with clear copy in `AuthForm.tsx`, `privacy.tsx`, and `settings.tsx`, and add a pre-launch readiness checklist entry.
- **Status:** Open.

### `COMP-007` — **P3 (Low)** — `DOB` Cannot Be Set Without `policy.age` Minor Checks Passing on Adult-to-Minor Changes
- **File:** `apps/api/src/auth/auth.service.ts:330-358`
- **Observation (Positive + Minor Gap):** `updatePreferences()` properly prevents overwriting an already-set `dateOfBirth` (`ForbiddenException`) and enforces `assertMinorGuardianConsent` when setting `dateOfBirth` for the first time. However, `wallet.service.ts:404` checks `if (!user.dateOfBirth && !s.minorTopUpAllowed)` — confirm `compete-policy.service.ts` also blocks missing DOB on age-restricted stake duels when `ageGateEnforcement === 'STRICT'`.
- **Status:** Open (cross-check in Business Logic audit).

---

## 2. Admin-Configurable Policy Readiness
- `legal.links`: Admin-editable HTTPS URLs (`CONFIG_REGISTRY['legal.links']`, public).
- `policy.age`: Admin-editable `adultAge`, `minorPaidEntryAllowed`, `minorRequiresGuardianConsent`, `minorHideRealName`, `ageVerificationEnabled`.
- `LegalPolicyVersion`: Versioned jurisdiction/country/state-level policy records with maker-checker workflow (`draft -> pending_approval -> approved`).
- `compete.eligibility`: Country/region blocklists and stake-duel eligibility defaults.
