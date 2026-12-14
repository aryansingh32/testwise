# Database Indexes, Triggers & Constraints — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + project-intelligence docs: modified `apps/api/prisma/schema.prisma`, `apps/api/src/*`, `apps/admin/src/*`, `packages/shared/src/*`, `package.json`; untracked `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/`, `apps/api/scripts/questions-cli.ts`, `apps/api/src/practice/`, `data/question-bank-v5/`, `docs/question-bank/`, `docs/project-intelligence/`, `scripts/question-data/`)

---

## 1. Scope & Investigation Methodology

This document catalogs every primary key, unique constraint, B-tree/GIN index, PostgreSQL `CHECK` constraint, and PL/pgSQL trigger across all **128 Prisma models** and **30 SQL migrations**, cross-verified against live PostgreSQL catalog tables (`pg_index`, `pg_constraint`, `pg_trigger`, `pg_proc`) on `postgresql://testwise:testwise@localhost:5433/testwise`.

---

## 2. Source Files Inspected

| Source | Inspected Range | Purpose |
|---|---|---|
| `apps/api/prisma/schema.prisma` | 1–3,217 (full) | `@id`, `@@id`, `@unique`, `@@unique`, `@@index` definitions |
| `apps/api/prisma/migrations/20261010200434_audit_append_only/migration.sql` | 1–18 (full) | `forbid_mutation()` + 3 append-only audit triggers |
| `apps/api/prisma/migrations/20261011060000_m3_m5/migration.sql` | 588–590 (1–594 full) | `ledger_entry_append_only` trigger |
| `apps/api/prisma/migrations/20261011150000_m7_wallet_proctoring/migration.sql` | 332–338 (1–338 full) | `wallet_non_negative`, `redemption_split`, `wallet_txn_append_only` |
| `apps/api/prisma/migrations/20261011190000_paid_duels/migration.sql` | 1–62 (full) | `duel_offer_prize_within_pool`, `duel_room_prize_within_pool` |
| `apps/api/prisma/migrations/20261117150000_learning_goals/migration.sql` | 1–2 (full) | `User_dailyGoalQuestions_check` |
| `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/migration.sql` | 493 (1–852 full) | `Question_textEn_fts_idx` GIN full-text index |
| `apps/api/src/attempts/attempts.service.ts` | 250–650 | Practice attempt `FOR UPDATE` lock & `AttemptEvent` idempotency |
| `apps/api/src/practice/practice.service.ts` | 755–830, 1600–1850 | `Question_textEn_fts_idx` `$queryRaw`, `UserTopicMastery.scopeKey` |
| `apps/api/src/wallet/wallet.service.ts` | 1–861 (full) | `VoucherCode` `SKIP LOCKED`, `wallet_non_negative` |
| `apps/api/src/common/prisma.service.ts` | 1–35 (full) | Pool & transaction timeout configuration |
| Local PostgreSQL `pg_catalog` | Full catalog | Live `pg_index`, `pg_trigger`, `pg_constraint`, `pg_proc` |

---

## 3. Summary Architecture & Key Metrics

| Category | Verified Count | Breakdown & Notes |
|---|---:|---|
| **Total PostgreSQL Indexes** | **389** | `388` `btree` + `1` `gin` |
| **Primary Keys (`_pkey`)** | **128** | `109` single `(id)`, `9` single non-`id`, `10` composite `@@id` |
| **Non-PK Unique Indexes (`_key`)** | **73** | `41` field `@unique` + `32` model `@@unique` |
| **Non-PK Secondary Indexes (`_idx`)** | **188** | `187` `@@index` in `schema.prisma` + `1` raw-SQL GIN FTS index |
| **Foreign Key Constraints** | **143** | `77` `CASCADE`, `48` `SET NULL`, `18` `RESTRICT` on delete ([RELATIONSHIPS.md](./RELATIONSHIPS.md)) |
| **`CHECK` Constraints** | **5** | Migration-SQL only (not represented in `schema.prisma`) |
| **Triggers / Functions** | **5 triggers / 1 fn** | `forbid_mutation()` across 5 append-only tables (migration-SQL only) |
| **Tables Without Non-PK Indexes** | **24** | Lookup-by-PK or small tables (exceptions noted in Section 7) |

---

## 4. Database Triggers (`forbid_mutation()`)

All immutability triggers call `public.forbid_mutation()` (`apps/api/prisma/migrations/20261010200434_audit_append_only/migration.sql:2-6`), which executes:

```sql
CREATE OR REPLACE FUNCTION public.forbid_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$function$;
```

| Trigger Name | Table | Timing & Events | Migration Source | Edge Case / Failure Mode |
|---|---|---|---|---|
| `audit_event_append_only` | `AuditEvent` | `BEFORE DELETE OR UPDATE` | `20261010200434:8-10` | Blocks all `UPDATE`/`DELETE` via PG exception `AuditEvent is append-only`. |
| `config_change_append_only` | `ConfigChange` | `BEFORE DELETE OR UPDATE` | `20261010200434:12-14` | Blocks all `UPDATE`/`DELETE`; immutable history of `AppConfig`. |
| `rule_change_append_only` | `TournamentRuleChange` | **`BEFORE UPDATE` ONLY** | `20261010200434:16-18` | **DB-005:** Does NOT block `DELETE`. Deleting a `DRAFT` `Tournament` cascades (`ON DELETE CASCADE`) and removes rule-change rows. |
| `ledger_entry_append_only` | `LedgerEntry` | `BEFORE DELETE OR UPDATE` | `20261011060000:588-590` | Enforces immutable double-entry ledger; reversals insert offsetting rows (`LedgerService`). |
| `wallet_txn_append_only` | `WalletTxn` | `BEFORE DELETE OR UPDATE` | `20261011150000:336-338` | Enforces immutable coin ledger; corrections post `SPEND_REFUND`/`ADMIN_CREDIT`/`ADMIN_DEBIT`. |

> [!WARNING]
> **Prisma `db push` Hazard (`DB-005`):** Neither `forbid_mutation()` nor the 5 triggers exist in `apps/api/prisma/schema.prisma`. Bootstrapping an empty database without executing SQL migrations under `apps/api/prisma/migrations/` silently omits all append-only enforcement.

---

## 5. `CHECK` Constraints

All 5 PostgreSQL `CHECK` constraints were introduced in SQL migrations and are invisible to `schema.prisma`:

| Constraint Name | Table | Exact PostgreSQL Expression | Migration Source | Runtime Handling & Behavior |
|---|---|---|---|---|
| `User_dailyGoalQuestions_check` | `User` | `(("dailyGoalQuestions" >= 5) AND ("dailyGoalQuestions" <= 100))` | `20261117150000:2` | Enforced in DB (`DEFAULT 25`); invalid API inputs must also be clamped/validated before Prisma `update`. |
| `wallet_non_negative` | `Wallet` | `((purchased >= 0) AND (earned >= 0) AND (held >= 0))` | `20261011150000:332` | `WalletService.move()` (`wallet.service.ts:56-95`) decrements conditionally (`where: { purchased: { gte: ... } }`) or catches PG constraint errors under transaction rollback to prevent negative balances under race conditions. |
| `redemption_split` | `Redemption` | `((coins = ("fromPurchased" + "fromEarned")) AND ("fromPurchased" >= 0) AND ("fromEarned" >= 0))` | `20261011150000:333` | Enforced when `WalletService.redeem()` splits `purchased` vs `earned` coin debits (`wallet.service.ts:468-597`). |
| `duel_offer_prize_within_pool` | `DuelOffer` | `(("entryCoins" > 0) AND ("prizeCoins" >= 0) AND ("prizeCoins" <= ("entryCoins" * 2)))` | `20261011190000:28` | Guarantees paid-duel rake is non-negative (`prizeCoins <= 2 * entryCoins`). |
| `duel_room_prize_within_pool` | `DuelRoom` | `("prizeCoins" <= ("entryCoins" * 2))` | `20261011190000:49` | Guarantees per-room escrowed prize cannot exceed the 2-player entry pool. |

---

## 6. Special Indexes, Partial-Null Uniqueness & Concurrency Patterns

```mermaid
flowchart TD
  Q["Question Search / Practice"] -->|"$queryRaw websearch_to_tsquery"| GIN["Question_textEn_fts_idx (GIN)"]
  Att["Attempt Start (Practice)"] -->|"tournamentId IS NULL bypasses @@unique"| LockU["SELECT ... FROM User FOR UPDATE"]
  Ev["AttemptEvent Ingest"] -->|"clientSessionId IS NULL (server)"| Bypass["Unique keys skipped cleanly"]
  Ev -->|"clientSessionId IS NOT NULL (SDK)"| Dedup["Unique (attemptId, clientSessionId, eventId/sequence)"]
  Mas["UserTopicMastery Upsert"] -->|"Avoids 5-col NULL uniqueness trap"| Scope["@@unique([userId, scopeKey])"]
  Vouch["VoucherCode Claim"] -->|"High concurrency redemption"| Skip["SELECT ... FOR UPDATE SKIP LOCKED"]
```

1. **Full-Text Search GIN Index (`Question_textEn_fts_idx`):**
   - Created in `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/migration.sql:493`:
     `CREATE INDEX IF NOT EXISTS "Question_textEn_fts_idx" ON "Question" USING GIN (to_tsvector('english', "textEn"));`
   - Absent from `schema.prisma`; queried via `this.prisma.$queryRaw` using `to_tsvector('english', q."textEn") @@ websearch_to_tsquery('english', ...)` in `apps/api/src/practice/practice.service.ts:786` and `questions.service.ts:309`.
   - **Limitation:** Hindi text (`"textHi"`) has no GIN FTS index and falls back to `ILIKE` / Prisma `contains`.
2. **Descending Leaderboard Index (`User_xp_createdAt_idx`):**
   - Defined in `schema.prisma:107` and `20261012100000_perf_indexes:2` as `("xp" DESC, "createdAt" ASC)` to accelerate XP leaderboard pagination without reverse-index backward scans on `xp`.
3. **PostgreSQL `NULL != NULL` Uniqueness Pitfalls (`DB-007`):**
   - **`Attempt_userId_tournamentId_attemptNo_key` (`schema.prisma:1308`):** Because PostgreSQL treats distinct `NULL`s as non-equal in standard B-tree unique indexes, multiple concurrent practice attempts (`tournamentId IS NULL`) with the same `attemptNo` are **not** rejected at the index level. `AttemptsService.startPractice` compensates by executing `SELECT id FROM "User" WHERE id = $userId FOR UPDATE` (`attempts.service.ts:332`) before computing `attemptNo`.
   - **`AttemptEvent` Idempotency Keys (`schema.prisma:1355-1356`):** Intentionally exploits `NULL != NULL` so server-emitted events (`clientSessionId IS NULL`) never collide on `eventId`/`sequence`, while client SDK batches (`clientSessionId IS NOT NULL`) are strictly deduplicated (`attempts.service.ts:478-496`).
   - **`UserTopicMastery_userId_scopeKey_key` (`schema.prisma:873`):** Explicitly avoids a 5-column nullable unique `(userId, examId, subjectId, chapterId, topicId, subtopicId)` by hashing/concatenating non-null `scopeKey` (`practice.service.ts:1714-1720`).
4. **Concurrency Locking Patterns:**
   - `VoucherCode` stock allocation uses `FOR UPDATE SKIP LOCKED` (`wallet.service.ts:540-542`) indexed by `VoucherCode_rewardId_redemptionId_idx`.
   - `AppConfig`, `Order`, `Enrollment`, and referral trees use `pg_advisory_xact_lock` (`app-config.service.ts:255`, `payments.service.ts`, `store.service.ts`).

---

## 7. Primary Key & Indexing Coverage Observations

- **Non-`id` Single-Column Primary Keys (9):** `AppConfig(key)`, `HomeSection(key)`, `NotificationTemplate(key)`, `PetPreference(userId)`, `PetState(userId)`, `ReminderLog(key)`, `StoreSection(key)`, `UserPsychologyProfile(userId)`, `Wallet(userId)`.
- **Composite Primary Keys (10):** `NotificationRead(notificationId, userId)`, `NotificationSetting(userId, category)`, `PetExperimentAssignment(experimentId, userId)`, `PetTutorialHistory(userId, tutorialId)`, `SeriesBookmark(userId, seriesId)`, `SeriesTest(seriesId, testId)`, `SeriesView(userId, seriesId)`, `StoreCollectionItem(collectionId, seriesId)`, `StoreDiscountEventItem(eventId, seriesId)`, `UserExam(userId, examId)`.
- **Tables With 0 Non-PK Indexes (24):** `AppConfig`, `Banner`, `BotPersona`, `CoinPack`, `Faq`, `HomeSection`, `ImportBatch`, `NotificationChannel`, `NotificationRead`, `NotificationSetting`, `NotificationTemplate`, `PetPreference`, `PetState`, `PetTutorialHistory`, `ReminderLog`, `RewardItem`, `StoreCollectionItem`, `StoreSection`, `Test`, `TestSection`, `TicketMessage`, `TournamentRuleChange`, `UserExam`, `Wallet`.
  - **Hotspot Edge Cases:** `TicketMessage` (`ticketId`), `TournamentRuleChange` (`tournamentId`), `TestSection` (`testId`), and `NotificationRead` (`userId` leading column) lack foreign-key indexes; high-volume reads/deletes on `SupportTicket` or `NotificationRead` filter via sequential scan unless bounded by parent row counts.

---

## 8. Complete Primary Key Registry (128 Tables)

| # | Table | PK Index Name | Columns |
|---:|---|---|---|
| 1 | `AdminUser` | `AdminUser_pkey` | `(id)` |
| 2 | `AlertRule` | `AlertRule_pkey` | `(id)` |
| 3 | `AppConfig` | `AppConfig_pkey` | `(key)` |
| 4 | `Attempt` | `Attempt_pkey` | `(id)` |
| 5 | `AttemptAnswer` | `AttemptAnswer_pkey` | `(id)` |
| 6 | `AttemptEvent` | `AttemptEvent_pkey` | `(id)` |
| 7 | `AttestedKey` | `AttestedKey_pkey` | `(id)` |
| 8 | `AuditEvent` | `AuditEvent_pkey` | `(id)` |
| 9 | `BannedDevice` | `BannedDevice_pkey` | `(id)` |
| 10 | `Banner` | `Banner_pkey` | `(id)` |
| 11 | `BlockedDevice` | `BlockedDevice_pkey` | `(id)` |
| 12 | `BlockedIP` | `BlockedIP_pkey` | `(id)` |
| 13 | `BotPersona` | `BotPersona_pkey` | `(id)` |
| 14 | `Chapter` | `Chapter_pkey` | `(id)` |
| 15 | `Chargeback` | `Chargeback_pkey` | `(id)` |
| 16 | `CoinPack` | `CoinPack_pkey` | `(id)` |
| 17 | `CollectiveLearningModel` | `CollectiveLearningModel_pkey` | `(id)` |
| 18 | `ConfigChange` | `ConfigChange_pkey` | `(id)` |
| 19 | `Coupon` | `Coupon_pkey` | `(id)` |
| 20 | `CustomDashboard` | `CustomDashboard_pkey` | `(id)` |
| 21 | `DashboardWidget` | `DashboardWidget_pkey` | `(id)` |
| 22 | `DataRetentionPolicy` | `DataRetentionPolicy_pkey` | `(id)` |
| 23 | `DataSubjectRequest` | `DataSubjectRequest_pkey` | `(id)` |
| 24 | `Duel` | `Duel_pkey` | `(id)` |
| 25 | `DuelAnswer` | `DuelAnswer_pkey` | `(id)` |
| 26 | `DuelOffer` | `DuelOffer_pkey` | `(id)` |
| 27 | `DuelRoom` | `DuelRoom_pkey` | `(id)` |
| 28 | `Enrollment` | `Enrollment_pkey` | `(id)` |
| 29 | `Exam` | `Exam_pkey` | `(id)` |
| 30 | `ExamSubject` | `ExamSubject_pkey` | `(id)` |
| 31 | `ExamSyllabusNode` | `ExamSyllabusNode_pkey` | `(id)` |
| 32 | `ExportJob` | `ExportJob_pkey` | `(id)` |
| 33 | `Faq` | `Faq_pkey` | `(id)` |
| 34 | `FraudAlert` | `FraudAlert_pkey` | `(id)` |
| 35 | `GDPRRequest` | `GDPRRequest_pkey` | `(id)` |
| 36 | `HomeSection` | `HomeSection_pkey` | `(key)` |
| 37 | `ImportBatch` | `ImportBatch_pkey` | `(id)` |
| 38 | `ImportJob` | `ImportJob_pkey` | `(id)` |
| 39 | `Incident` | `Incident_pkey` | `(id)` |
| 40 | `LedgerEntry` | `LedgerEntry_pkey` | `(id)` |
| 41 | `MaintenanceWindow` | `MaintenanceWindow_pkey` | `(id)` |
| 42 | `Notification` | `Notification_pkey` | `(id)` |
| 43 | `NotificationCampaign` | `NotificationCampaign_pkey` | `(id)` |
| 44 | `NotificationChannel` | `NotificationChannel_pkey` | `(id)` |
| 45 | `NotificationRead` | `NotificationRead_pkey` | `("notificationId", "userId")` |
| 46 | `NotificationSetting` | `NotificationSetting_pkey` | `("userId", category)` |
| 47 | `NotificationTemplate` | `NotificationTemplate_pkey` | `(key)` |
| 48 | `Order` | `Order_pkey` | `(id)` |
| 49 | `PCIComplianceCheck` | `PCIComplianceCheck_pkey` | `(id)` |
| 50 | `PaymentEvent` | `PaymentEvent_pkey` | `(id)` |
| 51 | `PaymentProvider` | `PaymentProvider_pkey` | `(id)` |
| 52 | `PetAttribution` | `PetAttribution_pkey` | `(id)` |
| 53 | `PetDelivery` | `PetDelivery_pkey` | `(id)` |
| 54 | `PetEvent` | `PetEvent_pkey` | `(id)` |
| 55 | `PetExperimentAssignment` | `PetExperimentAssignment_pkey` | `("experimentId", "userId")` |
| 56 | `PetPreference` | `PetPreference_pkey` | `("userId")` |
| 57 | `PetState` | `PetState_pkey` | `("userId")` |
| 58 | `PetTutorialHistory` | `PetTutorialHistory_pkey` | `("userId", "tutorialId")` |
| 59 | `PostMortem` | `PostMortem_pkey` | `(id)` |
| 60 | `PracticeAnswer` | `PracticeAnswer_pkey` | `(id)` |
| 61 | `PracticeSession` | `PracticeSession_pkey` | `(id)` |
| 62 | `ProctorAction` | `ProctorAction_pkey` | `(id)` |
| 63 | `ProctorFlag` | `ProctorFlag_pkey` | `(id)` |
| 64 | `ProctorSession` | `ProctorSession_pkey` | `(id)` |
| 65 | `ProctorSnapshot` | `ProctorSnapshot_pkey` | `(id)` |
| 66 | `PushDelivery` | `PushDelivery_pkey` | `(id)` |
| 67 | `PushDevice` | `PushDevice_pkey` | `(id)` |
| 68 | `PushOutbox` | `PushOutbox_pkey` | `(id)` |
| 69 | `Question` | `Question_pkey` | `(id)` |
| 70 | `QuestionAsset` | `QuestionAsset_pkey` | `(id)` |
| 71 | `QuestionClassification` | `QuestionClassification_pkey` | `(id)` |
| 72 | `QuestionErrorReport` | `QuestionErrorReport_pkey` | `(id)` |
| 73 | `QuestionOption` | `QuestionOption_pkey` | `(id)` |
| 74 | `QuestionPassage` | `QuestionPassage_pkey` | `(id)` |
| 75 | `QuestionRelation` | `QuestionRelation_pkey` | `(id)` |
| 76 | `QuestionSource` | `QuestionSource_pkey` | `(id)` |
| 77 | `QuestionStaging` | `QuestionStaging_pkey` | `(id)` |
| 78 | `QuestionTranslation` | `QuestionTranslation_pkey` | `(id)` |
| 79 | `QuestionVersion` | `QuestionVersion_pkey` | `(id)` |
| 80 | `RateLimitRule` | `RateLimitRule_pkey` | `(id)` |
| 81 | `Redemption` | `Redemption_pkey` | `(id)` |
| 82 | `ReferralCommission` | `ReferralCommission_pkey` | `(id)` |
| 83 | `RefreshToken` | `RefreshToken_pkey` | `(id)` |
| 84 | `Refund` | `Refund_pkey` | `(id)` |
| 85 | `RefundWorkflow` | `RefundWorkflow_pkey` | `(id)` |
| 86 | `Registration` | `Registration_pkey` | `(id)` |
| 87 | `ReminderLog` | `ReminderLog_pkey` | `(key)` |
| 88 | `RequestLog` | `RequestLog_pkey` | `(id)` |
| 89 | `ResultEntry` | `ResultEntry_pkey` | `(id)` |
| 90 | `ResultVersion` | `ResultVersion_pkey` | `(id)` |
| 91 | `RewardItem` | `RewardItem_pkey` | `(id)` |
| 92 | `Runbook` | `Runbook_pkey` | `(id)` |
| 93 | `ScheduledExport` | `ScheduledExport_pkey` | `(id)` |
| 94 | `SeriesBookmark` | `SeriesBookmark_pkey` | `("userId", "seriesId")` |
| 95 | `SeriesReview` | `SeriesReview_pkey` | `(id)` |
| 96 | `SeriesTest` | `SeriesTest_pkey` | `("seriesId", "testId")` |
| 97 | `SeriesView` | `SeriesView_pkey` | `("userId", "seriesId")` |
| 98 | `Settlement` | `Settlement_pkey` | `(id)` |
| 99 | `StoreCollection` | `StoreCollection_pkey` | `(id)` |
| 100 | `StoreCollectionItem` | `StoreCollectionItem_pkey` | `("collectionId", "seriesId")` |
| 101 | `StoreDiscountEvent` | `StoreDiscountEvent_pkey` | `(id)` |
| 102 | `StoreDiscountEventItem` | `StoreDiscountEventItem_pkey` | `("eventId", "seriesId")` |
| 103 | `StoreSection` | `StoreSection_pkey` | `(key)` |
| 104 | `Subject` | `Subject_pkey` | `(id)` |
| 105 | `Subtopic` | `Subtopic_pkey` | `(id)` |
| 106 | `SupportTicket` | `SupportTicket_pkey` | `(id)` |
| 107 | `Test` | `Test_pkey` | `(id)` |
| 108 | `TestQuestion` | `TestQuestion_pkey` | `(id)` |
| 109 | `TestSection` | `TestSection_pkey` | `(id)` |
| 110 | `TestSeries` | `TestSeries_pkey` | `(id)` |
| 111 | `TicketMessage` | `TicketMessage_pkey` | `(id)` |
| 112 | `Topic` | `Topic_pkey` | `(id)` |
| 113 | `Tournament` | `Tournament_pkey` | `(id)` |
| 114 | `TournamentRuleChange` | `TournamentRuleChange_pkey` | `(id)` |
| 115 | `User` | `User_pkey` | `(id)` |
| 116 | `UserElementStat` | `UserElementStat_pkey` | `(id)` |
| 117 | `UserExam` | `UserExam_pkey` | `("userId", "examId")` |
| 118 | `UserPsychologyProfile` | `UserPsychologyProfile_pkey` | `("userId")` |
| 119 | `UserQuestionBookmark` | `UserQuestionBookmark_pkey` | `(id)` |
| 120 | `UserRouteStat` | `UserRouteStat_pkey` | `(id)` |
| 121 | `UserTelemetryEvent` | `UserTelemetryEvent_pkey` | `(id)` |
| 122 | `UserTopicMastery` | `UserTopicMastery_pkey` | `(id)` |
| 123 | `VisitorSession` | `VisitorSession_pkey` | `(id)` |
| 124 | `VoucherCode` | `VoucherCode_pkey` | `(id)` |
| 125 | `WAFRule` | `WAFRule_pkey` | `(id)` |
| 126 | `Wallet` | `Wallet_pkey` | `("userId")` |
| 127 | `WalletTxn` | `WalletTxn_pkey` | `(id)` |
| 128 | `XpEvent` | `XpEvent_pkey` | `(id)` |

---

## 9. Complete Non-PK Index & Unique Constraint Registry (261 Indexes)

*(Includes 73 unique `_key` indexes and 188 non-unique `_idx` indexes; 260 declared in `schema.prisma` plus #137 `Question_textEn_fts_idx` created in migration `20261209010000:493`.)*

| # | Table | Index Name | Kind | Method | Definition |
|---:|---|---|---|---|---|
| 1 | `AdminUser` | `AdminUser_email_key` | UNIQUE | `btree` | `(email)` |
| 2 | `AlertRule` | `AlertRule_enabled_metric_idx` | INDEX | `btree` | `(enabled, metric)` |
| 3 | `Attempt` | `Attempt_status_deadlineAt_idx` | INDEX | `btree` | `(status, "deadlineAt")` |
| 4 | `Attempt` | `Attempt_tournamentId_status_idx` | INDEX | `btree` | `("tournamentId", status)` |
| 5 | `Attempt` | `Attempt_userId_status_idx` | INDEX | `btree` | `("userId", status)` |
| 6 | `Attempt` | `Attempt_userId_testId_idx` | INDEX | `btree` | `("userId", "testId")` |
| 7 | `Attempt` | `Attempt_userId_tournamentId_attemptNo_key` | UNIQUE | `btree` | `("userId", "tournamentId", "attemptNo")` |
| 8 | `AttemptAnswer` | `AttemptAnswer_attemptId_questionId_key` | UNIQUE | `btree` | `("attemptId", "questionId")` |
| 9 | `AttemptEvent` | `AttemptEvent_attemptId_at_idx` | INDEX | `btree` | `("attemptId", at)` |
| 10 | `AttemptEvent` | `AttemptEvent_attemptId_clientSessionId_eventId_key` | UNIQUE | `btree` | `("attemptId", "clientSessionId", "eventId")` |
| 11 | `AttemptEvent` | `AttemptEvent_attemptId_clientSessionId_sequence_key` | UNIQUE | `btree` | `("attemptId", "clientSessionId", sequence)` |
| 12 | `AttemptEvent` | `AttemptEvent_attemptId_idx` | INDEX | `btree` | `("attemptId")` |
| 13 | `AttestedKey` | `AttestedKey_keyId_key` | UNIQUE | `btree` | `("keyId")` |
| 14 | `AttestedKey` | `AttestedKey_userId_idx` | INDEX | `btree` | `("userId")` |
| 15 | `AuditEvent` | `AuditEvent_createdAt_idx` | INDEX | `btree` | `("createdAt")` |
| 16 | `AuditEvent` | `AuditEvent_entityType_entityId_idx` | INDEX | `btree` | `("entityType", "entityId")` |
| 17 | `BannedDevice` | `BannedDevice_deviceHash_key` | UNIQUE | `btree` | `("deviceHash")` |
| 18 | `BannedDevice` | `BannedDevice_userId_idx` | INDEX | `btree` | `("userId")` |
| 19 | `BlockedDevice` | `BlockedDevice_expiresAt_idx` | INDEX | `btree` | `("expiresAt")` |
| 20 | `BlockedDevice` | `BlockedDevice_fingerprint_key` | UNIQUE | `btree` | `(fingerprint)` |
| 21 | `BlockedDevice` | `BlockedDevice_userId_idx` | INDEX | `btree` | `("userId")` |
| 22 | `BlockedIP` | `BlockedIP_cidr_key` | UNIQUE | `btree` | `(cidr)` |
| 23 | `BlockedIP` | `BlockedIP_expiresAt_idx` | INDEX | `btree` | `("expiresAt")` |
| 24 | `Chapter` | `Chapter_subjectId_slug_key` | UNIQUE | `btree` | `("subjectId", slug)` |
| 25 | `Chapter` | `Chapter_subjectId_sortOrder_idx` | INDEX | `btree` | `("subjectId", "sortOrder")` |
| 26 | `Chargeback` | `Chargeback_orderId_idx` | INDEX | `btree` | `("orderId")` |
| 27 | `Chargeback` | `Chargeback_providerChargebackId_key` | UNIQUE | `btree` | `("providerChargebackId")` |
| 28 | `Chargeback` | `Chargeback_status_provider_idx` | INDEX | `btree` | `(status, provider)` |
| 29 | `CollectiveLearningModel` | `CollectiveLearningModel_status_version_idx` | INDEX | `btree` | `(status, version)` |
| 30 | `CollectiveLearningModel` | `CollectiveLearningModel_version_key` | UNIQUE | `btree` | `(version)` |
| 31 | `ConfigChange` | `ConfigChange_key_createdAt_idx` | INDEX | `btree` | `(key, "createdAt")` |
| 32 | `Coupon` | `Coupon_code_key` | UNIQUE | `btree` | `(code)` |
| 33 | `CustomDashboard` | `CustomDashboard_createdBy_idx` | INDEX | `btree` | `("createdBy")` |
| 34 | `DashboardWidget` | `DashboardWidget_dashboardId_idx` | INDEX | `btree` | `("dashboardId")` |
| 35 | `DataRetentionPolicy` | `DataRetentionPolicy_entityType_key` | UNIQUE | `btree` | `("entityType")` |
| 36 | `DataSubjectRequest` | `DataSubjectRequest_userId_status_idx` | INDEX | `btree` | `("userId", status)` |
| 37 | `DataSubjectRequest` | `DataSubjectRequest_verificationToken_idx` | INDEX | `btree` | `("verificationToken")` |
| 38 | `DataSubjectRequest` | `DataSubjectRequest_verificationToken_key` | UNIQUE | `btree` | `("verificationToken")` |
| 39 | `Duel` | `Duel_inviteCode_key` | UNIQUE | `btree` | `("inviteCode")` |
| 40 | `Duel` | `Duel_playerAId_createdAt_idx` | INDEX | `btree` | `("playerAId", "createdAt")` |
| 41 | `Duel` | `Duel_playerBId_createdAt_idx` | INDEX | `btree` | `("playerBId", "createdAt")` |
| 42 | `Duel` | `Duel_status_idx` | INDEX | `btree` | `(status)` |
| 43 | `DuelAnswer` | `DuelAnswer_duelId_side_questionIndex_key` | UNIQUE | `btree` | `("duelId", side, "questionIndex")` |
| 44 | `DuelOffer` | `DuelOffer_status_idx` | INDEX | `btree` | `(status)` |
| 45 | `DuelRoom` | `DuelRoom_botPersonaId_idx` | INDEX | `btree` | `("botPersonaId")` |
| 46 | `DuelRoom` | `DuelRoom_duelId_key` | UNIQUE | `btree` | `("duelId")` |
| 47 | `DuelRoom` | `DuelRoom_offerId_seq_key` | UNIQUE | `btree` | `("offerId", seq)` |
| 48 | `DuelRoom` | `DuelRoom_offerId_status_idx` | INDEX | `btree` | `("offerId", status)` |
| 49 | `DuelRoom` | `DuelRoom_playerAId_idx` | INDEX | `btree` | `("playerAId")` |
| 50 | `DuelRoom` | `DuelRoom_playerBId_idx` | INDEX | `btree` | `("playerBId")` |
| 51 | `DuelRoom` | `DuelRoom_status_waitingUntil_idx` | INDEX | `btree` | `(status, "waitingUntil")` |
| 52 | `Enrollment` | `Enrollment_orderId_key` | UNIQUE | `btree` | `("orderId")` |
| 53 | `Enrollment` | `Enrollment_userId_seriesId_key` | UNIQUE | `btree` | `("userId", "seriesId")` |
| 54 | `Exam` | `Exam_slug_key` | UNIQUE | `btree` | `(slug)` |
| 55 | `ExamSubject` | `ExamSubject_examId_sortOrder_idx` | INDEX | `btree` | `("examId", "sortOrder")` |
| 56 | `ExamSubject` | `ExamSubject_examId_subjectId_key` | UNIQUE | `btree` | `("examId", "subjectId")` |
| 57 | `ExamSubject` | `ExamSubject_subjectId_idx` | INDEX | `btree` | `("subjectId")` |
| 58 | `ExamSyllabusNode` | `ExamSyllabusNode_examId_nodeType_active_idx` | INDEX | `btree` | `("examId", "nodeType", active)` |
| 59 | `ExamSyllabusNode` | `ExamSyllabusNode_examId_parentId_sortOrder_idx` | INDEX | `btree` | `("examId", "parentId", "sortOrder")` |
| 60 | `ExamSyllabusNode` | `ExamSyllabusNode_subjectId_chapterId_topicId_subtopicId_idx` | INDEX | `btree` | `("subjectId", "chapterId", "topicId", "subtopicId")` |
| 61 | `ExportJob` | `ExportJob_requestedBy_idx` | INDEX | `btree` | `("requestedBy")` |
| 62 | `ExportJob` | `ExportJob_status_requestedAt_idx` | INDEX | `btree` | `(status, "requestedAt")` |
| 63 | `FraudAlert` | `FraudAlert_createdAt_idx` | INDEX | `btree` | `("createdAt")` |
| 64 | `FraudAlert` | `FraudAlert_userId_status_idx` | INDEX | `btree` | `("userId", status)` |
| 65 | `GDPRRequest` | `GDPRRequest_userId_status_idx` | INDEX | `btree` | `("userId", status)` |
| 66 | `GDPRRequest` | `GDPRRequest_verificationToken_idx` | INDEX | `btree` | `("verificationToken")` |
| 67 | `GDPRRequest` | `GDPRRequest_verificationToken_key` | UNIQUE | `btree` | `("verificationToken")` |
| 68 | `ImportJob` | `ImportJob_status_createdAt_idx` | INDEX | `btree` | `(status, "createdAt")` |
| 69 | `Incident` | `Incident_assignee_idx` | INDEX | `btree` | `(assignee)` |
| 70 | `Incident` | `Incident_createdAt_idx` | INDEX | `btree` | `("createdAt")` |
| 71 | `Incident` | `Incident_status_severity_idx` | INDEX | `btree` | `(status, severity)` |
| 72 | `LedgerEntry` | `LedgerEntry_account_idx` | INDEX | `btree` | `(account)` |
| 73 | `LedgerEntry` | `LedgerEntry_createdAt_idx` | INDEX | `btree` | `("createdAt")` |
| 74 | `LedgerEntry` | `LedgerEntry_orderId_idx` | INDEX | `btree` | `("orderId")` |
| 75 | `LedgerEntry` | `LedgerEntry_txnId_idx` | INDEX | `btree` | `("txnId")` |
| 76 | `MaintenanceWindow` | `MaintenanceWindow_status_scheduledStart_idx` | INDEX | `btree` | `(status, "scheduledStart")` |
| 77 | `Notification` | `Notification_batchId_idx` | INDEX | `btree` | `("batchId")` |
| 78 | `Notification` | `Notification_campaignId_idx` | INDEX | `btree` | `("campaignId")` |
| 79 | `Notification` | `Notification_userId_createdAt_idx` | INDEX | `btree` | `("userId", "createdAt")` |
| 80 | `NotificationCampaign` | `NotificationCampaign_status_sendAt_idx` | INDEX | `btree` | `(status, "sendAt")` |
| 81 | `Order` | `Order_createdAt_idx` | INDEX | `btree` | `("createdAt")` |
| 82 | `Order` | `Order_idempotencyKey_key` | UNIQUE | `btree` | `("idempotencyKey")` |
| 83 | `Order` | `Order_providerOrderId_key` | UNIQUE | `btree` | `("providerOrderId")` |
| 84 | `Order` | `Order_receiptNo_key` | UNIQUE | `btree` | `("receiptNo")` |
| 85 | `Order` | `Order_status_idx` | INDEX | `btree` | `(status)` |
| 86 | `Order` | `Order_userId_createdAt_idx` | INDEX | `btree` | `("userId", "createdAt")` |
| 87 | `PCIComplianceCheck` | `PCIComplianceCheck_requirement_key` | UNIQUE | `btree` | `(requirement)` |
| 88 | `PCIComplianceCheck` | `PCIComplianceCheck_status_idx` | INDEX | `btree` | `(status)` |
| 89 | `PaymentEvent` | `PaymentEvent_provider_eventId_key` | UNIQUE | `btree` | `(provider, "eventId")` |
| 90 | `PaymentProvider` | `PaymentProvider_name_key` | UNIQUE | `btree` | `(name)` |
| 91 | `PetAttribution` | `PetAttribution_conversionKind_refId_key` | UNIQUE | `btree` | `("conversionKind", "refId")` |
| 92 | `PetAttribution` | `PetAttribution_sourceId_attributedAt_idx` | INDEX | `btree` | `("sourceId", "attributedAt")` |
| 93 | `PetAttribution` | `PetAttribution_userId_attributedAt_idx` | INDEX | `btree` | `("userId", "attributedAt")` |
| 94 | `PetDelivery` | `PetDelivery_userId_sessionId_idx` | INDEX | `btree` | `("userId", "sessionId")` |
| 95 | `PetDelivery` | `PetDelivery_userId_shownAt_idx` | INDEX | `btree` | `("userId", "shownAt")` |
| 96 | `PetDelivery` | `PetDelivery_userId_sourceId_shownAt_idx` | INDEX | `btree` | `("userId", "sourceId", "shownAt")` |
| 97 | `PetEvent` | `PetEvent_campaignId_createdAt_idx` | INDEX | `btree` | `("campaignId", "createdAt")` |
| 98 | `PetEvent` | `PetEvent_createdAt_event_idx` | INDEX | `btree` | `("createdAt", event)` |
| 99 | `PetEvent` | `PetEvent_deliveryId_idx` | INDEX | `btree` | `("deliveryId")` |
| 100 | `PetEvent` | `PetEvent_sessionId_idx` | INDEX | `btree` | `("sessionId")` |
| 101 | `PetEvent` | `PetEvent_userId_createdAt_idx` | INDEX | `btree` | `("userId", "createdAt")` |
| 102 | `PetEvent` | `PetEvent_userId_event_dedupeKey_createdAt_idx` | INDEX | `btree` | `("userId", event, "dedupeKey", "createdAt")` |
| 103 | `PetExperimentAssignment` | `PetExperimentAssignment_userId_idx` | INDEX | `btree` | `("userId")` |
| 104 | `PostMortem` | `PostMortem_createdAt_idx` | INDEX | `btree` | `("createdAt")` |
| 105 | `PostMortem` | `PostMortem_incidentId_key` | UNIQUE | `btree` | `("incidentId")` |
| 106 | `PracticeAnswer` | `PracticeAnswer_sessionId_questionId_key` | UNIQUE | `btree` | `("sessionId", "questionId")` |
| 107 | `PracticeAnswer` | `PracticeAnswer_userId_isCorrect_idx` | INDEX | `btree` | `("userId", "isCorrect")` |
| 108 | `PracticeAnswer` | `PracticeAnswer_userId_questionId_idx` | INDEX | `btree` | `("userId", "questionId")` |
| 109 | `PracticeSession` | `PracticeSession_userId_mode_startedAt_idx` | INDEX | `btree` | `("userId", mode, "startedAt")` |
| 110 | `PracticeSession` | `PracticeSession_userId_status_startedAt_idx` | INDEX | `btree` | `("userId", status, "startedAt")` |
| 111 | `ProctorAction` | `ProctorAction_sessionId_createdAt_idx` | INDEX | `btree` | `("sessionId", "createdAt")` |
| 112 | `ProctorFlag` | `ProctorFlag_sessionId_createdAt_idx` | INDEX | `btree` | `("sessionId", "createdAt")` |
| 113 | `ProctorFlag` | `ProctorFlag_status_severity_createdAt_idx` | INDEX | `btree` | `(status, severity, "createdAt")` |
| 114 | `ProctorFlag` | `ProctorFlag_tournamentId_status_idx` | INDEX | `btree` | `("tournamentId", status)` |
| 115 | `ProctorSession` | `ProctorSession_attemptId_key` | UNIQUE | `btree` | `("attemptId")` |
| 116 | `ProctorSession` | `ProctorSession_status_lastSeenAt_idx` | INDEX | `btree` | `(status, "lastSeenAt")` |
| 117 | `ProctorSession` | `ProctorSession_tournamentId_status_idx` | INDEX | `btree` | `("tournamentId", status)` |
| 118 | `ProctorSession` | `ProctorSession_userId_idx` | INDEX | `btree` | `("userId")` |
| 119 | `ProctorSnapshot` | `ProctorSnapshot_sessionId_takenAt_idx` | INDEX | `btree` | `("sessionId", "takenAt")` |
| 120 | `ProctorSnapshot` | `ProctorSnapshot_takenAt_idx` | INDEX | `btree` | `("takenAt")` |
| 121 | `PushDelivery` | `PushDelivery_createdAt_idx` | INDEX | `btree` | `("createdAt")` |
| 122 | `PushDelivery` | `PushDelivery_outboxId_idx` | INDEX | `btree` | `("outboxId")` |
| 123 | `PushDevice` | `PushDevice_token_key` | UNIQUE | `btree` | `(token)` |
| 124 | `PushDevice` | `PushDevice_userId_active_idx` | INDEX | `btree` | `("userId", active)` |
| 125 | `PushOutbox` | `PushOutbox_status_nextAttemptAt_idx` | INDEX | `btree` | `(status, "nextAttemptAt")` |
| 126 | `Question` | `Question_canonicalHash_idx` | INDEX | `btree` | `("canonicalHash")` |
| 127 | `Question` | `Question_canonicalQuestionId_idx` | INDEX | `btree` | `("canonicalQuestionId")` |
| 128 | `Question` | `Question_examId_subjectId_chapterId_topicId_idx` | INDEX | `btree` | `("examId", "subjectId", "chapterId", "topicId")` |
| 129 | `Question` | `Question_examId_subjectId_difficulty_idx` | INDEX | `btree` | `("examId", "subjectId", difficulty)` |
| 130 | `Question` | `Question_importJobId_idx` | INDEX | `btree` | `("importJobId")` |
| 131 | `Question` | `Question_passageId_idx` | INDEX | `btree` | `("passageId")` |
| 132 | `Question` | `Question_publishEligible_status_idx` | INDEX | `btree` | `("publishEligible", status)` |
| 133 | `Question` | `Question_refId_key` | UNIQUE | `btree` | `("refId")` |
| 134 | `Question` | `Question_status_idx` | INDEX | `btree` | `(status)` |
| 135 | `Question` | `Question_subjectId_chapterId_topicId_difficulty_idx` | INDEX | `btree` | `("subjectId", "chapterId", "topicId", difficulty)` |
| 136 | `Question` | `Question_subjectId_chapterId_topicId_idx` | INDEX | `btree` | `("subjectId", "chapterId", "topicId")` |
| 137 | `Question` | `Question_textEn_fts_idx` | INDEX | `gin` | `(to_tsvector('english'::regconfig, "textEn"))` |
| 138 | `QuestionAsset` | `QuestionAsset_optionId_idx` | INDEX | `btree` | `("optionId")` |
| 139 | `QuestionAsset` | `QuestionAsset_passageId_idx` | INDEX | `btree` | `("passageId")` |
| 140 | `QuestionAsset` | `QuestionAsset_questionId_kind_idx` | INDEX | `btree` | `("questionId", kind)` |
| 141 | `QuestionAsset` | `QuestionAsset_sha256_idx` | INDEX | `btree` | `(sha256)` |
| 142 | `QuestionClassification` | `QuestionClassification_examId_subjectId_chapterId_topicId_idx` | INDEX | `btree` | `("examId", "subjectId", "chapterId", "topicId")` |
| 143 | `QuestionClassification` | `QuestionClassification_questionId_isPrimary_idx` | INDEX | `btree` | `("questionId", "isPrimary")` |
| 144 | `QuestionClassification` | `QuestionClassification_status_idx` | INDEX | `btree` | `(status)` |
| 145 | `QuestionErrorReport` | `QuestionErrorReport_questionId_status_idx` | INDEX | `btree` | `("questionId", status)` |
| 146 | `QuestionErrorReport` | `QuestionErrorReport_status_createdAt_idx` | INDEX | `btree` | `(status, "createdAt")` |
| 147 | `QuestionErrorReport` | `QuestionErrorReport_userId_createdAt_idx` | INDEX | `btree` | `("userId", "createdAt")` |
| 148 | `QuestionOption` | `QuestionOption_questionId_label_key` | UNIQUE | `btree` | `("questionId", label)` |
| 149 | `QuestionPassage` | `QuestionPassage_refId_key` | UNIQUE | `btree` | `("refId")` |
| 150 | `QuestionPassage` | `QuestionPassage_subjectId_idx` | INDEX | `btree` | `("subjectId")` |
| 151 | `QuestionRelation` | `QuestionRelation_questionId_relatedQuestionId_relationType_key` | UNIQUE | `btree` | `("questionId", "relatedQuestionId", "relationType")` |
| 152 | `QuestionRelation` | `QuestionRelation_questionId_relationType_idx` | INDEX | `btree` | `("questionId", "relationType")` |
| 153 | `QuestionRelation` | `QuestionRelation_relatedQuestionId_idx` | INDEX | `btree` | `("relatedQuestionId")` |
| 154 | `QuestionSource` | `QuestionSource_datasetName_idx` | INDEX | `btree` | `("datasetName")` |
| 155 | `QuestionSource` | `QuestionSource_examSlug_examYear_idx` | INDEX | `btree` | `("examSlug", "examYear")` |
| 156 | `QuestionSource` | `QuestionSource_questionId_sourceQuestionId_key` | UNIQUE | `btree` | `("questionId", "sourceQuestionId")` |
| 157 | `QuestionStaging` | `QuestionStaging_jobId_disposition_idx` | INDEX | `btree` | `("jobId", disposition)` |
| 158 | `QuestionStaging` | `QuestionStaging_jobId_refId_key` | UNIQUE | `btree` | `("jobId", "refId")` |
| 159 | `QuestionStaging` | `QuestionStaging_jobId_status_idx` | INDEX | `btree` | `("jobId", status)` |
| 160 | `QuestionTranslation` | `QuestionTranslation_language_status_idx` | INDEX | `btree` | `(language, status)` |
| 161 | `QuestionTranslation` | `QuestionTranslation_questionId_language_key` | UNIQUE | `btree` | `("questionId", language)` |
| 162 | `QuestionVersion` | `QuestionVersion_questionId_version_key` | UNIQUE | `btree` | `("questionId", version)` |
| 163 | `RateLimitRule` | `RateLimitRule_enabled_path_idx` | INDEX | `btree` | `(enabled, path)` |
| 164 | `Redemption` | `Redemption_idempotencyKey_key` | UNIQUE | `btree` | `("idempotencyKey")` |
| 165 | `Redemption` | `Redemption_status_createdAt_idx` | INDEX | `btree` | `(status, "createdAt")` |
| 166 | `Redemption` | `Redemption_userId_createdAt_idx` | INDEX | `btree` | `("userId", "createdAt")` |
| 167 | `ReferralCommission` | `ReferralCommission_redemptionId_idx` | INDEX | `btree` | `("redemptionId")` |
| 168 | `ReferralCommission` | `ReferralCommission_sourceUserId_idx` | INDEX | `btree` | `("sourceUserId")` |
| 169 | `ReferralCommission` | `ReferralCommission_userId_createdAt_idx` | INDEX | `btree` | `("userId", "createdAt")` |
| 170 | `RefreshToken` | `RefreshToken_adminId_idx` | INDEX | `btree` | `("adminId")` |
| 171 | `RefreshToken` | `RefreshToken_tokenHash_key` | UNIQUE | `btree` | `("tokenHash")` |
| 172 | `RefreshToken` | `RefreshToken_userId_idx` | INDEX | `btree` | `("userId")` |
| 173 | `Refund` | `Refund_orderId_idx` | INDEX | `btree` | `("orderId")` |
| 174 | `Refund` | `Refund_status_createdAt_idx` | INDEX | `btree` | `(status, "createdAt")` |
| 175 | `RefundWorkflow` | `RefundWorkflow_status_requestedAt_idx` | INDEX | `btree` | `(status, "requestedAt")` |
| 176 | `RefundWorkflow` | `RefundWorkflow_userId_idx` | INDEX | `btree` | `("userId")` |
| 177 | `Registration` | `Registration_orderId_key` | UNIQUE | `btree` | `("orderId")` |
| 178 | `Registration` | `Registration_tournamentId_status_idx` | INDEX | `btree` | `("tournamentId", status)` |
| 179 | `Registration` | `Registration_tournamentId_userId_key` | UNIQUE | `btree` | `("tournamentId", "userId")` |
| 180 | `Registration` | `Registration_userId_idx` | INDEX | `btree` | `("userId")` |
| 181 | `RequestLog` | `RequestLog_createdAt_idx` | INDEX | `btree` | `("createdAt")` |
| 182 | `RequestLog` | `RequestLog_ip_createdAt_idx` | INDEX | `btree` | `(ip, "createdAt")` |
| 183 | `RequestLog` | `RequestLog_path_method_idx` | INDEX | `btree` | `(path, method)` |
| 184 | `RequestLog` | `RequestLog_requestId_key` | UNIQUE | `btree` | `("requestId")` |
| 185 | `RequestLog` | `RequestLog_responseStatus_idx` | INDEX | `btree` | `("responseStatus")` |
| 186 | `RequestLog` | `RequestLog_userId_createdAt_idx` | INDEX | `btree` | `("userId", "createdAt")` |
| 187 | `RequestLog` | `RequestLog_userId_idx` | INDEX | `btree` | `("userId")` |
| 188 | `ResultEntry` | `ResultEntry_versionId_rank_idx` | INDEX | `btree` | `("versionId", rank)` |
| 189 | `ResultEntry` | `ResultEntry_versionId_userId_key` | UNIQUE | `btree` | `("versionId", "userId")` |
| 190 | `ResultVersion` | `ResultVersion_tournamentId_version_key` | UNIQUE | `btree` | `("tournamentId", version)` |
| 191 | `ResultVersion` | `ResultVersion_verifyCode_key` | UNIQUE | `btree` | `("verifyCode")` |
| 192 | `Runbook` | `Runbook_name_idx` | INDEX | `btree` | `(name)` |
| 193 | `ScheduledExport` | `ScheduledExport_enabled_nextRun_idx` | INDEX | `btree` | `(enabled, "nextRun")` |
| 194 | `SeriesBookmark` | `SeriesBookmark_userId_createdAt_idx` | INDEX | `btree` | `("userId", "createdAt")` |
| 195 | `SeriesReview` | `SeriesReview_seriesId_createdAt_idx` | INDEX | `btree` | `("seriesId", "createdAt")` |
| 196 | `SeriesReview` | `SeriesReview_seriesId_userId_key` | UNIQUE | `btree` | `("seriesId", "userId")` |
| 197 | `SeriesTest` | `SeriesTest_testId_idx` | INDEX | `btree` | `("testId")` |
| 198 | `SeriesView` | `SeriesView_userId_viewedAt_idx` | INDEX | `btree` | `("userId", "viewedAt")` |
| 199 | `Settlement` | `Settlement_periodStart_periodEnd_idx` | INDEX | `btree` | `("periodStart", "periodEnd")` |
| 200 | `Settlement` | `Settlement_provider_status_idx` | INDEX | `btree` | `(provider, status)` |
| 201 | `StoreCollection` | `StoreCollection_active_sortOrder_idx` | INDEX | `btree` | `(active, "sortOrder")` |
| 202 | `StoreCollection` | `StoreCollection_slug_key` | UNIQUE | `btree` | `(slug)` |
| 203 | `StoreDiscountEvent` | `StoreDiscountEvent_active_startsAt_endsAt_idx` | INDEX | `btree` | `(active, "startsAt", "endsAt")` |
| 204 | `StoreDiscountEvent` | `StoreDiscountEvent_priority_idx` | INDEX | `btree` | `(priority)` |
| 205 | `StoreDiscountEvent` | `StoreDiscountEvent_slug_key` | UNIQUE | `btree` | `(slug)` |
| 206 | `StoreDiscountEventItem` | `StoreDiscountEventItem_seriesId_idx` | INDEX | `btree` | `("seriesId")` |
| 207 | `Subject` | `Subject_slug_key` | UNIQUE | `btree` | `(slug)` |
| 208 | `Subtopic` | `Subtopic_topicId_slug_key` | UNIQUE | `btree` | `("topicId", slug)` |
| 209 | `Subtopic` | `Subtopic_topicId_sortOrder_idx` | INDEX | `btree` | `("topicId", "sortOrder")` |
| 210 | `SupportTicket` | `SupportTicket_status_updatedAt_idx` | INDEX | `btree` | `(status, "updatedAt")` |
| 211 | `SupportTicket` | `SupportTicket_userId_createdAt_idx` | INDEX | `btree` | `("userId", "createdAt")` |
| 212 | `TestQuestion` | `TestQuestion_testId_questionId_key` | UNIQUE | `btree` | `("testId", "questionId")` |
| 213 | `TestSeries` | `TestSeries_slug_key` | UNIQUE | `btree` | `(slug)` |
| 214 | `Topic` | `Topic_chapterId_sortOrder_idx` | INDEX | `btree` | `("chapterId", "sortOrder")` |
| 215 | `Topic` | `Topic_subjectId_slug_key` | UNIQUE | `btree` | `("subjectId", slug)` |
| 216 | `Tournament` | `Tournament_slug_key` | UNIQUE | `btree` | `(slug)` |
| 217 | `Tournament` | `Tournament_status_startsAt_idx` | INDEX | `btree` | `(status, "startsAt")` |
| 218 | `User` | `User_createdAt_idx` | INDEX | `btree` | `("createdAt")` |
| 219 | `User` | `User_email_key` | UNIQUE | `btree` | `(email)` |
| 220 | `User` | `User_firebaseUid_key` | UNIQUE | `btree` | `("firebaseUid")` |
| 221 | `User` | `User_phone_key` | UNIQUE | `btree` | `(phone)` |
| 222 | `User` | `User_referralCode_idx` | INDEX | `btree` | `("referralCode")` |
| 223 | `User` | `User_referralCode_key` | UNIQUE | `btree` | `("referralCode")` |
| 224 | `User` | `User_referredById_idx` | INDEX | `btree` | `("referredById")` |
| 225 | `User` | `User_xp_createdAt_idx` | INDEX | `btree` | `(xp DESC, "createdAt")` |
| 226 | `UserElementStat` | `UserElementStat_elementId_clickCount_idx` | INDEX | `btree` | `("elementId", "clickCount")` |
| 227 | `UserElementStat` | `UserElementStat_route_clickCount_idx` | INDEX | `btree` | `(route, "clickCount")` |
| 228 | `UserElementStat` | `UserElementStat_userId_clickCount_idx` | INDEX | `btree` | `("userId", "clickCount")` |
| 229 | `UserElementStat` | `UserElementStat_userId_route_elementId_key` | UNIQUE | `btree` | `("userId", route, "elementId")` |
| 230 | `UserPsychologyProfile` | `UserPsychologyProfile_persona_idx` | INDEX | `btree` | `(persona)` |
| 231 | `UserPsychologyProfile` | `UserPsychologyProfile_segment_idx` | INDEX | `btree` | `(segment)` |
| 232 | `UserQuestionBookmark` | `UserQuestionBookmark_userId_createdAt_idx` | INDEX | `btree` | `("userId", "createdAt")` |
| 233 | `UserQuestionBookmark` | `UserQuestionBookmark_userId_questionId_key` | UNIQUE | `btree` | `("userId", "questionId")` |
| 234 | `UserRouteStat` | `UserRouteStat_route_totalActiveMs_idx` | INDEX | `btree` | `(route, "totalActiveMs")` |
| 235 | `UserRouteStat` | `UserRouteStat_userId_route_key` | UNIQUE | `btree` | `("userId", route)` |
| 236 | `UserRouteStat` | `UserRouteStat_userId_totalActiveMs_idx` | INDEX | `btree` | `("userId", "totalActiveMs")` |
| 237 | `UserTelemetryEvent` | `UserTelemetryEvent_createdAt_idx` | INDEX | `btree` | `("createdAt")` |
| 238 | `UserTelemetryEvent` | `UserTelemetryEvent_ip_createdAt_idx` | INDEX | `btree` | `(ip, "createdAt")` |
| 239 | `UserTelemetryEvent` | `UserTelemetryEvent_route_eventType_createdAt_idx` | INDEX | `btree` | `(route, "eventType", "createdAt")` |
| 240 | `UserTelemetryEvent` | `UserTelemetryEvent_sessionId_createdAt_idx` | INDEX | `btree` | `("sessionId", "createdAt")` |
| 241 | `UserTelemetryEvent` | `UserTelemetryEvent_userId_createdAt_idx` | INDEX | `btree` | `("userId", "createdAt")` |
| 242 | `UserTelemetryEvent` | `UserTelemetryEvent_visitorId_createdAt_idx` | INDEX | `btree` | `("visitorId", "createdAt")` |
| 243 | `UserTopicMastery` | `UserTopicMastery_userId_masteryLevel_idx` | INDEX | `btree` | `("userId", "masteryLevel")` |
| 244 | `UserTopicMastery` | `UserTopicMastery_userId_nextReviewDueAt_idx` | INDEX | `btree` | `("userId", "nextReviewDueAt")` |
| 245 | `UserTopicMastery` | `UserTopicMastery_userId_scopeKey_key` | UNIQUE | `btree` | `("userId", "scopeKey")` |
| 246 | `UserTopicMastery` | `UserTopicMastery_userId_subjectId_masteryScore_idx` | INDEX | `btree` | `("userId", "subjectId", "masteryScore")` |
| 247 | `VisitorSession` | `VisitorSession_deviceFingerprint_idx` | INDEX | `btree` | `("deviceFingerprint")` |
| 248 | `VisitorSession` | `VisitorSession_ip_lastSeenAt_idx` | INDEX | `btree` | `(ip, "lastSeenAt")` |
| 249 | `VisitorSession` | `VisitorSession_sessionId_key` | UNIQUE | `btree` | `("sessionId")` |
| 250 | `VisitorSession` | `VisitorSession_source_lastSeenAt_idx` | INDEX | `btree` | `(source, "lastSeenAt")` |
| 251 | `VisitorSession` | `VisitorSession_userId_lastSeenAt_idx` | INDEX | `btree` | `("userId", "lastSeenAt")` |
| 252 | `VisitorSession` | `VisitorSession_visitorId_startedAt_idx` | INDEX | `btree` | `("visitorId", "startedAt")` |
| 253 | `VoucherCode` | `VoucherCode_redemptionId_key` | UNIQUE | `btree` | `("redemptionId")` |
| 254 | `VoucherCode` | `VoucherCode_rewardId_code_key` | UNIQUE | `btree` | `("rewardId", code)` |
| 255 | `VoucherCode` | `VoucherCode_rewardId_redemptionId_idx` | INDEX | `btree` | `("rewardId", "redemptionId")` |
| 256 | `WAFRule` | `WAFRule_enabled_priority_idx` | INDEX | `btree` | `(enabled, priority)` |
| 257 | `WalletTxn` | `WalletTxn_idempotencyKey_key` | UNIQUE | `btree` | `("idempotencyKey")` |
| 258 | `WalletTxn` | `WalletTxn_refType_refId_idx` | INDEX | `btree` | `("refType", "refId")` |
| 259 | `WalletTxn` | `WalletTxn_userId_createdAt_idx` | INDEX | `btree` | `("userId", "createdAt")` |
| 260 | `XpEvent` | `XpEvent_userId_createdAt_idx` | INDEX | `btree` | `("userId", "createdAt")` |
| 261 | `XpEvent` | `XpEvent_userId_reason_refId_key` | UNIQUE | `btree` | `("userId", reason, "refId")` |

---

## 10. Verification Status & Known Limitations

- **Index, Trigger, and CHECK Inventory:** `IMPLEMENTED_AND_RUNTIME_VERIFIED` (**Confidence: HIGH**) — Verified 1:1 against `apps/api/prisma/schema.prisma`, all 30 migrations, and live PostgreSQL `pg_catalog`.
- **Prisma `db push` Drift Risk (`DB-005`):** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**) — 5 triggers, 5 `CHECK`s, and `Question_textEn_fts_idx` exist solely in migration SQL and not in `schema.prisma`.
- **Runtime Query Plan Metrics:** Sequential vs index scan runtime counters (`pg_stat_user_indexes`) were not sampled against production workloads (production DB untouched per policy).

---

## 11. Related Documents

- [DATABASE-OVERVIEW.md](./DATABASE-OVERVIEW.md)
- [RELATIONSHIPS.md](./RELATIONSHIPS.md)
- [DATA-INTEGRITY.md](./DATA-INTEGRITY.md)
- [COMPLETE-DATA-DICTIONARY.md](./COMPLETE-DATA-DICTIONARY.md)
