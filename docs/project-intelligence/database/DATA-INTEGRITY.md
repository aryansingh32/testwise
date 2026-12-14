# Data Integrity & Schema-vs-Runtime Audit — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + project-intelligence docs)

---

## 1. Scope & Investigation Methodology

This document audits enforcement mechanisms and integrity gaps across three layers:
1. **Prisma Schema (`apps/api/prisma/schema.prisma`)**
2. **PostgreSQL DDL & Migrations (`apps/api/prisma/migrations/*/migration.sql` + local Postgres `pg_constraint` / `pg_trigger` / `pg_index` / `information_schema`)**
3. **Runtime Application Code (`apps/api/src/` services, controllers, guards, and middleware)**

Every finding is assigned a unique `DB-*` identifier, exact file/line citation, status tag, and confidence level.

---

## 2. Source Files Inspected

| File | Inspected Range | Purpose |
|---|---|---|
| `apps/api/prisma/schema.prisma` | 1–3,217 (full) | Referential actions, unique/index defs, nullability, defaults |
| `apps/api/prisma/migrations/*/migration.sql` (30 files) | Full | Triggers, CHECKs, FTS index, raw-SQL alterations |
| `apps/api/src/admin/admin-ops.controller.ts` | 415–475 | Account anonymization (`deleteUser`), ticket replies |
| `apps/api/src/admin/enterprise-exports.controller.ts` | 1–465 (full) | GDPR erasure, DataRetentionPolicy, ScheduledExport |
| `apps/api/src/admin/enterprise-operations.controller.ts` | 320–475 | `AlertRule.notificationChannels` inline JSON vs `NotificationChannel` |
| `apps/api/src/admin/enterprise.controller.ts` | 120–145 | Manual cascade delete of `DashboardWidget` |
| `apps/api/src/admin/services/monitoring.service.ts` | 1–135 | `RequestLog` PII redaction behavior |
| `apps/api/src/payments/payments.service.ts` | 1–721 (full) | Advisory locks, idempotency, gateway adapters, refunds |
| `apps/api/src/payments/ledger.service.ts` | 1–78 (full) | Double-entry invariant + 32-bit int ceiling |
| `apps/api/src/wallet/wallet.service.ts` | 1–861 (full) | `wallet_non_negative`, `SKIP LOCKED`, `VoucherCode` |
| `apps/api/src/attempts/attempts.service.ts` | 250–650 | Practice attempt lock, frozen `paper` JSON, answer upserts |
| `apps/api/src/practice/practice.service.ts` | 755–830, 1600–1850 | FTS query, `scopeKey` null-avoidance, empirical stats |
| `apps/api/src/questions/questions.service.ts` | 1550–1732 | Status guards, versioning, dual classification sync |
| `apps/api/src/common/tokens.service.ts` | 1–147 (full) | Refresh token rotation (`replacedBy` unused) |
| `apps/api/src/catalog/catalog.controller.ts` | 1–70, 280–310, 420–670 | Taxonomy FK handling (`uniqueGuard`) |
| Local Postgres `pg_catalog` & `information_schema` | Full catalog | Live FK, CHECK, Trigger, Index, Nullability parity |

---

## 3. Master Integrity Findings (`DB-001` – `DB-012`)

### DB-001: Three Dead / Unreachable Schema Models (`PRESENT_BUT_UNREACHABLE`, Confidence: HIGH)
Three models defined in `schema.prisma` and materialized in PostgreSQL have **zero** Prisma client usages in `apps/api/src/`, `apps/api/scripts/`, or `apps/api/prisma/seed*.ts`, and contain **0 rows** in local Postgres:
1. **`NotificationChannel`** (`schema.prisma:2794-2800`; `20261206190000_enterprise_admin:125-133`): Alert routing instead stores channels inline as JSON inside `AlertRule.notificationChannels` (`schema.prisma:2786`, `enterprise-operations.controller.ts:324-336`).
2. **`PaymentProvider`** (`schema.prisma:2936-2946`; `20261206190000_enterprise_admin:284-296`): Payment gateway configuration uses `AppConfig` (`payments.gateway`) and in-memory TypeScript adapters implementing `interface PaymentProvider` (`apps/api/src/payments/providers.ts:23`), never querying the `PaymentProvider` table.
3. **`DataSubjectRequest`** (`schema.prisma:3069-3083`; `20261206190000_enterprise_admin:426-440`): Exact 11-column structural duplicate of `GDPRRequest` (`schema.prisma:2890-2904`). Runtime GDPR/DPDP workflows (`enterprise-exports.controller.ts:219-305`, `student.controller.ts:404-419`) exclusively read/write `GDPRRequest`.

*(Note: `TicketMessage` has 0 direct `prisma.ticketMessage.*` calls, so naive static analysis flags it, but it IS actively used via nested writes `supportTicket.create/update({ messages: { create: ... } })` in `student.controller.ts:355,370,401` and `admin-ops.controller.ts:434` and holds 10 rows in local Postgres.)*

---

### DB-002: `DataRetentionPolicy` & `ScheduledExport` Lack Automated Workers (`PARTIALLY_IMPLEMENTED`, Confidence: HIGH)
- **Evidence:** `enterprise-exports.controller.ts:366-390` (`runScheduled`) and `:443-464` (`runRetention`); `seed.ts:479-489`.
- **Actual behavior:**
  - Neither `DataRetentionPolicy` nor `ScheduledExport` has any `setInterval` / worker loop in `apps/api/src/` — they only execute when an admin manually invokes `POST /v1/admin/enterprise/exports/retention/run` or `POST /v1/admin/enterprise/exports/scheduled/run`.
  - `runRetention()` ignores `archiveAfterDays` (`schema.prisma:2928`) and `deleteAfterDays` (`schema.prisma:2929`), and hardcodes deletion logic only for `entityType` values `'RequestLog'`, `'UserTelemetryEvent'`, and `'ExportJob'` (`expiresAt < now()`). Policies for any other `entityType` silently update `lastRun`/`nextRun` without deleting anything.
  - `runScheduled()` fetches all `{ enabled: true }` rows without filtering `nextRun <= now()`, ignores `cronExpression`, and ignores `destination` / `destinationConfig` (always writing locally to `PRIVATE_DIR/exports`).
- **Contrast:** `ProctoringService.applyRetention()` (`apps/api/src/proctoring/proctoring.service.ts:88,781-798`) *is* automated on a 1-hour `setInterval` guarded by Redis lock `job:proctor-retention`.

---

### DB-003: Account Deletion / GDPR Erasure Retains Secondary PII (`PARTIALLY_IMPLEMENTED`, Confidence: HIGH)
- **Evidence:** `apps/api/src/admin/admin-ops.controller.ts:441-468` (`deleteUser`); `apps/api/src/admin/enterprise-exports.controller.ts:274-293` (`processGdpr`).
- **Actual behavior:**
  - Deletion is blocked (`ConflictException`) while pending `Refund`, eligible/approved `ResultEntry` rewards, open `Redemption`s, `Wallet.held > 0`, or active `DuelRoom` seats exist.
  - Once cleared, erasure performs soft-anonymization on `User` by nulling only 7 fields (`email`, `passwordHash`, `phone`, `firebaseUid`, `avatarUrl`, `dateOfBirth`), setting `displayName = 'Deleted user'`, `status = 'SUSPENDED'`, and `deletedAt = now()`, plus revoking `RefreshToken`s and closing `DATA_DELETION` `SupportTicket`s.
  - **Remaining unredacted PII / identifiers:** `User.referralCode`, `PushDevice.token` (stays `active: true`, excluded at send-time by `user.deletedAt: null` in `push.worker.ts:56`), `Redemption.shippingAddress` / `upiVpa`, `SupportTicket.subject` / `TicketMessage.body`, `VisitorSession.ip` / `userAgent` / `deviceFingerprint` (and `enterprise-exports.controller.ts` does not even set `VisitorSession.endedAt`, unlike `admin-ops.controller.ts:462`), `UserTelemetryEvent.ip` / `userAgent` / `deviceFingerprint`, `RequestLog.ip`, `AttemptEvent.deviceModel`, and `ProctorSession.device` / `integrity`.

---

### DB-004: Migration `20261206190000_enterprise_admin` Applied Out-of-Band (`IMPLEMENTED_SOURCE_VERIFIED`, Confidence: HIGH)
- **Evidence:** Local Postgres `_prisma_migrations` row for `20261206190000_enterprise_admin` has `applied_steps_count = 0` (`finished_at = 2026-12-06 17:19:09.964151+00`).
- **Implication:** The 24 enterprise tables and 4 enums were created via `db push` or manual SQL and then marked applied using `prisma migrate resolve --applied`. All 29 other migrations show `applied_steps_count = 1`.

---

### DB-005: Schema-vs-Postgres Structural Drifts (`IMPLEMENTED_AND_RUNTIME_VERIFIED`, Confidence: HIGH)
Catalog comparison between `apps/api/prisma/schema.prisma` and live PostgreSQL (`postgresql://testwise:testwise@localhost:5433/testwise`) revealed 6 structural drifts:
1. **Triggers & CHECK Constraints Omitted from Prisma DDL:** 5 `forbid_mutation()` triggers and 5 `CHECK` constraints exist only in migration SQL (`20261010200434`, `20261011060000`, `20261011150000`, `20261011190000`, `20261117150000`). Re-running `prisma db push` on a clean DB without migrations would omit them.
2. **Asymmetric Trigger on `TournamentRuleChange`:** `20261010200434_audit_append_only/migration.sql:16-18` defines `rule_change_append_only` as `BEFORE UPDATE ON "TournamentRuleChange"` (**no `OR DELETE`**), unlike the other 4 append-only tables (`BEFORE UPDATE OR DELETE`). Because `TournamentRuleChange.tournamentId` has `ON DELETE CASCADE`, deleting a `Tournament` cascades and deletes its rule-change log (though `TournamentsService.remove` only allows deleting `DRAFT` tournaments).
3. **GIN Full-Text Index Invisible to Prisma:** `Question_textEn_fts_idx` (`USING gin (to_tsvector('english', "textEn"))`, `20261209010000:493`) exists in Postgres (261 total non-PK indexes vs 260 in `schema.prisma`) and is queried via `$queryRaw` (`practice.service.ts:777-790`), not represented in `schema.prisma`.
4. **Enum Order Drift (`BannerLinkType`):** `schema.prisma:1097-1103` places `SERIES` before `URL` (`[NONE, TOURNAMENT, EXAM, SERIES, URL]`), while Postgres holds `[NONE, TOURNAMENT, EXAM, URL, SERIES]` because `20261011060000:594` ran `ALTER TYPE "BannerLinkType" ADD VALUE IF NOT EXISTS 'SERIES'`.
5. **14 Nullable Array Columns in Postgres vs Non-Nullable `String[]` in `schema.prisma`:** `Question.correctLabels`, `Question.tags`, `QuestionStaging.reasons`, `PracticeSession.questionIds`, `PracticeAnswer.selectedLabels`, `AttemptAnswer.selectedLabels`, `PushOutbox.userIds`, `DuelAnswer.selectedLabels`, `RewardItem.variants` (even though `schema.prisma:2208` declares `@default([])`), `Incident.affectedServices`, `Runbook.triggerConditions`, `PostMortem.contributingFactors`, `MaintenanceWindow.affectedServices`, and `PaymentProvider.capabilities` all have `is_nullable = 'YES'` in `information_schema.columns`.
6. **Raw-SQL FK `ON UPDATE` & Extra Default Drift:**
   - `PetPreference`, `PetTutorialHistory`, and `PetEvent` FKs to `User(id)` (`20261130120000_pet_companion:2,8,13`) have `confupdtype = 'a'` (`NO ACTION`) instead of `confupdtype = 'c'` (`CASCADE`) used by all 140 Prisma-generated FKs.
   - `PetState.updatedAt` has SQL `DEFAULT CURRENT_TIMESTAMP` (`20261208160000:28`) while `schema.prisma:2610` specifies only `@updatedAt`.

---

### DB-006: Missing Foreign Keys & Polymorphic Orphan Risks (`PARTIALLY_IMPLEMENTED`, Confidence: HIGH)
Out of 128 models, **over 40 relational ID columns** have no database-level `FOREIGN KEY` constraint:
- **Competition & Proctoring:** `Duel.playerAId`, `Duel.playerBId`, `Duel.examId`, `Duel.rematchOfId`; `DuelRoom.playerAId`, `DuelRoom.playerBId`, `DuelRoom.duelId`, `DuelRoom.winnerId`; `DuelOffer.examId`; `ResultEntry.userId`, `ResultEntry.attemptId`; `AttemptAnswer.questionId`; `ProctorSession.tournamentId`, `ProctorSession.testId`; `ProctorFlag.attemptId`, `ProctorFlag.userId`, `ProctorFlag.tournamentId`; `ProctorAction.userId`, `ProctorAction.adminId`, `ProctorAction.flagId`; `BannedDevice.userId`, `BannedDevice.adminId`, `BannedDevice.sessionId`.
- **Financial & Store:** `Order.refId` (polymorphic across `Registration`, `TestSeries`, `CoinPack`); `LedgerEntry.orderId`, `LedgerEntry.tournamentId`; `Chargeback.orderId`; `RefundWorkflow.orderId`, `RefundWorkflow.userId`; `StoreCollection.examId`, `StoreCollection.subjectId`; `ReferralCommission.sourceUserId`, `ReferralCommission.redemptionId`.
- **Engagement, Notifications & Pet:** `Notification.userId`, `Notification.tournamentId`; `PushOutbox.userId`, `PushOutbox.tournamentId`; `PushDelivery.userId`; `SupportTicket.tournamentId`, `SupportTicket.orderId`; `PetEvent.tutorialId`, `PetEvent.sessionId`, `PetEvent.campaignId`, `PetEvent.deliveryId`; `PetDelivery.sessionId`; `PetAttribution.deliveryId`, `PetAttribution.refId`.
- **Enterprise & Audit:** `Incident.runbookId`, `Incident.assignee`, `Incident.commander`; `DashboardWidget.dashboardId` (relies on application-level `tx.dashboardWidget.deleteMany` in `enterprise.controller.ts:132`); `FraudAlert.userId`; `GDPRRequest.userId`, `GDPRRequest.exportJobId`; `RequestLog.userId`; plus **every** `createdById`/`reviewedById`/`changedById`/`resolvedById`/`updatedById` column (`AdminUser.id` only has a DB FK from `RefreshToken.adminId`).

---

### DB-007: Postgres `NULL` Uniqueness Pitfall & Concurrency Protections (`IMPLEMENTED_SOURCE_VERIFIED`, Confidence: HIGH)
- **Practice `Attempt` NULL Bypass:** `Attempt` defines `@@unique([userId, tournamentId, attemptNo])` (`schema.prisma:1308`). Because PostgreSQL treats `NULL != NULL` in standard unique indexes, practice attempts (`tournamentId IS NULL`) are **not** protected by this unique index against concurrent duplicate starts. `AttemptsService.startPractice` mitigates this in app code by locking the parent row: `SELECT id FROM "User" WHERE id = $userId FOR UPDATE` (`attempts.service.ts:332`).
- **`AttemptEvent` Dual Mode:** `@@unique([attemptId, clientSessionId, eventId])` and `@@unique([attemptId, clientSessionId, sequence])` (`schema.prisma:1355-1356`) allow unlimited server-side events (`clientSessionId IS NULL`) while enforcing idempotency when client SDKs send `clientSessionId` + `eventId`/`sequence` (`attempts.service.ts:478-496`).
- **`UserTopicMastery.scopeKey` Mitigation:** Explicitly avoids Postgres NULL-uniqueness bugs by encoding `examId:subjectId:chapterId:topicId:subtopicId` into a non-null `scopeKey` (`schema.prisma:846-847,873`, `practice.service.ts:1714-1720`).
- **Concurrency Primitives Used:**
  - Row locks (`FOR UPDATE`): `User`, `Tournament`, `Attempt`, `Order`, `Refund`, `ResultVersion`, `RewardItem`.
  - Skip-locked allocation: `VoucherCode` (`FOR UPDATE SKIP LOCKED` in `wallet.service.ts:540-542`).
  - Advisory transaction locks (`pg_advisory_xact_lock`): `AppConfigService.update` (`app-config.service.ts:255`), `PaymentsService` / `StoreService` / `RegistrationsService` (`idempotencyKey`), and `lockReferralGraph` (`referral-graph.ts:5`).

---

### DB-008: String-Typed Enums & Integer Range Differences in Enterprise & Ledger (`IMPLEMENTED_SOURCE_VERIFIED`, Confidence: HIGH)
- **String-typed status/type columns:** All Enterprise tables except `Incident` (which uses 4 Prisma enums) model `status`, `type`, `severity`, `format`, and `schedule` as plain `String` instead of Prisma `enum`s, shifting validation to Zod schemas.
- **`LedgerEntry` 32-bit `Int` vs `BigInt`:** `LedgerEntry.debitPaise` and `creditPaise` are `Int` (`INT4`, max ₹2.14 crore = `2,147,483,647` paise, explicitly guarded in `ledger.service.ts:44`), whereas `Settlement`, `Chargeback`, and `RefundWorkflow` use `BigInt` (`INT8`) for paise columns. `LedgerEntry.account` is `String` constrained in code by `Account` (`ledger.service.ts:7-24`).

---

### DB-009: `Question` Deletion Protection vs `PracticeSession` Array Dangling IDs (`PARTIALLY_IMPLEMENTED`, Confidence: HIGH)
- `TestQuestion.questionId` uses `ON DELETE RESTRICT` (`schema.prisma:1266`), blocking deletion of questions used in a `Test`.
- `Attempt.paper` freezes full question/option/answer JSON at attempt start (`attempts.service.ts:266-272`), protecting active/historical `Attempt`s even if questions are later edited (`QuestionVersion` snapshots prior state).
- However, `PracticeAnswer.questionId` is `ON DELETE CASCADE` (`schema.prisma:934`), while `PracticeSession.questionIds` is an unconstrained `String[]` array (`schema.prisma:892`). Deleting a question that appeared in a practice session cascades away `PracticeAnswer` rows and leaves dangling IDs inside `PracticeSession.questionIds`. At runtime, `QuestionsService.remove` (`questions.service.ts:1719`) mitigates this by blocking deletion unless `status IN ('DRAFT', 'REJECTED')`.

---

### DB-010: Unused `RefreshToken.replacedBy` & Unbounded Token Accumulation (`CONFIGURED_BUT_NOT_CONSUMED`, Confidence: HIGH)
- `RefreshToken.replacedBy` (`schema.prisma:136`) has **0 references** in `apps/api/src/` (`tokens.service.ts:106-117` sets `revokedAt = now()` on rotation and issues a fresh row without populating `replacedBy`).
- Expired and revoked `RefreshToken` rows are never pruned (1,622 rows in local Postgres).

---

### DB-011: Dual Question Classification Storage (`IMPLEMENTED_SOURCE_VERIFIED`, Confidence: HIGH)
- `Question` stores primary inline taxonomy columns (`examId`, `subjectId`, `chapterId`, `topicId`, `subtopicId`) **and** 1:N `QuestionClassification` rows (`isPrimary`, `status`, `method`, `syllabusNodeId`).
- Runtime assembly/search queries (`tests.service.ts:170-177`) check both (`OR: [taxonomyFilter, { classifications: { some: ... } }]`). Direct SQL edits to `Question` without syncing `QuestionClassification` (or vice versa) would cause classification drift.

---

### DB-012: Telemetry vs RequestLog PII Storage Asymmetry (`IMPLEMENTED_SOURCE_VERIFIED`, Confidence: HIGH)
- `MonitoringService.logRequest` (`monitoring.service.ts:103-108`) forces `userAgent: null`, `piiRedacted: true`, and leaves `queryParams`, `bodyParams`, and `responseBody` empty.
- By contrast, `TelemetryService.ingestBatch` (`telemetry.service.ts:200-281`) persists raw `ip`, `userAgent`, and `deviceFingerprint` on `VisitorSession` and `UserTelemetryEvent`, and `runRetention()` only deletes `UserTelemetryEvent` (never `VisitorSession`) on manual trigger.

---

## 4. Cascade & Restrict Matrix Summary

| Parent Model | `ON DELETE RESTRICT` Children (Blocks Hard SQL Delete) | `ON DELETE CASCADE` Children | `ON DELETE SET NULL` Children |
|---|---|---|---|
| `User` | `Attempt`, `Enrollment`, `Order`, `ProctorSession`, `Redemption`, `Registration`, `SupportTicket`, `Wallet`, `WalletTxn` (9 tables) | `AttestedKey`, `NotificationRead`, `NotificationSetting`, `PetAttribution`, `PetDelivery`, `PetEvent`, `PetExperimentAssignment`, `PetPreference`, `PetState`, `PetTutorialHistory`, `PracticeAnswer`, `PracticeSession`, `PushDevice`, `QuestionErrorReport`, `ReferralCommission`, `RefreshToken`, `SeriesBookmark`, `SeriesReview`, `SeriesView`, `UserElementStat`, `UserExam`, `UserPsychologyProfile`, `UserQuestionBookmark`, `UserRouteStat`, `UserTelemetryEvent`, `UserTopicMastery`, `XpEvent` (27 tables) | `User.referredBy`, `VisitorSession` (2 tables) |
| `Question` | `TestQuestion` (1 table) | `PracticeAnswer`, `QuestionAsset`, `QuestionClassification`, `QuestionOption`, `QuestionRelation` (both sides), `QuestionSource`, `QuestionTranslation`, `QuestionVersion`, `QuestionErrorReport`, `UserQuestionBookmark` (11 FKs / 10 tables) | `Question.canonicalQuestion`, `QuestionStaging` (2 tables) |
| `Subject` | `Question` (1 table) | `Chapter`, `ExamSubject`, `QuestionClassification`, `Topic`, `UserTopicMastery` (5 tables) | `ExamSyllabusNode`, `PracticeSession`, `QuestionPassage`, `Tournament` (4 tables) |
| `Test` | `Attempt`, `SeriesTest` (2 tables) | `TestQuestion`, `TestSection` (2 tables) | `Tournament` (1 table) |
| `Tournament` | `Registration`, `ResultVersion` (2 tables) | `TournamentRuleChange` (1 table) | `Attempt` (1 table) |
| `TestSeries` | `Enrollment` (1 table) | `SeriesBookmark`, `SeriesReview`, `SeriesTest`, `SeriesView`, `StoreCollectionItem`, `StoreDiscountEventItem` (6 tables) | — |
| `Order` | `Refund` (1 table) | — | `Enrollment`, `PaymentEvent`, `Registration` (3 tables) |

---

## 5. Related Documents

- [COMPLETE-DATA-DICTIONARY.md](./COMPLETE-DATA-DICTIONARY.md)
- [INDEXES-AND-CONSTRAINTS.md](./INDEXES-AND-CONSTRAINTS.md)
- [RELATIONSHIPS.md](./RELATIONSHIPS.md)
- [DATA-LIFECYCLE.md](./DATA-LIFECYCLE.md)
