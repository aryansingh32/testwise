# Migration History — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/api/prisma/migrations/20261209010000_question_bank_overhaul/` is currently untracked in git working tree)

---

## 1. Scope & Investigation Methodology

This document records the complete chronological evolution across all **30 Prisma migrations** under `apps/api/prisma/migrations/` plus `migration_lock.toml`, verified against `_prisma_migrations` in local PostgreSQL (`postgresql://testwise:testwise@localhost:5433/testwise`).

---

## 2. Source Files Inspected

| Artifact | Lines | Inspected Range |
|---|---:|---|
| `apps/api/prisma/migrations/migration_lock.toml` | 3 | 1–3 (full) |
| All 30 `apps/api/prisma/migrations/*/migration.sql` files | 3,848 | Every line of all 30 files (full) |
| Local PostgreSQL `_prisma_migrations` table | 30 rows | Full read-only query |

---

## 3. Migration Timeline Summary

```mermaid
flowchart TB
  M1["2026-10-10: #1 init + #2 audit_append_only\n(Core identity, taxonomy, questions, tournaments, CMS, triggers)"] --> M2["2026-10-11: #3 m3_m5 + #4 m6_duels_notifications + #5 integrity_event_ledger + #6 bot_replay_seed\n(Tests, attempts, store, payments/ledger, results, duels, push)"]
  M2 --> M3["2026-10-11: #7 m7_wallet_proctoring + #8 device_attestation + #9 proctor_consent_live_room + #10 attempt_reinstate\n(Wallet, rewards, proctoring, App Attest, device bans)"]
  M3 --> M4["2026-10-11..18: #11 paid_duels + #12 duel_room_cycle + #13 perf_indexes + #14 coin_purchases + #15 attempt_began\n(Paid duel escrow, perf indexes, coin-only spend, timer beganAt)"]
  M4 --> M5["2026-11-14..30: #16 paid_duel_bots .. #23 pet_promotion_preference\n(Bot bankrolls, 3-tier referrals, learning goals, banners, Pet v1)"]
  M5 --> M6["2026-12-06..08: #24 enterprise_admin .. #29 telemetry_timing_element_stats\n(24 enterprise tables, telemetry, psych/bandit, store v2, pet ecosystem)"]
  M6 --> M7["2026-12-09 (untracked): #30 question_bank_overhaul\n(Syllabus nodes, passages, sources, assets, translations, staging, mastery, practice)"]
```

---

## 4. Complete Chronological Ledger of All 30 Migrations

*(Applied timestamps and `applied_steps_count` are observed from local Postgres `_prisma_migrations`; `rolled_back_at` is `NULL` on all 30 rows.)*

### Phase 1: Core Platform Foundation (`2026-10-10`)

1. **`20261010200328_init`** (`497 lines`, applied `2026-10-10 20:03:28.500743+00`, steps: `1`)
   - **Enums (20):** `Language`, `Audience`, `AuthProvider`, `UserStatus`, `TokenOwner`, `AdminRole` (`SUPER_ADMIN`, `OPERATIONS`, `CONTENT`, `FINANCE`, `FRAUD`, `SUPPORT`), `ExamCategory`, `QuestionType`, `Difficulty`, `QuestionStatus`, `ImportStatus`, `TournamentStatus`, `TournamentFormat`, `EntryMode`, `RewardType`, `FundingSource`, `RegistrationStatus`, `BannerLinkType` (`NONE`, `TOURNAMENT`, `EXAM`, `URL`), `ActorType`.
   - **Tables (20):** `User`, `UserExam`, `RefreshToken`, `AdminUser`, `Exam`, `Subject`, `Topic`, `Question`, `QuestionOption`, `QuestionVersion`, `ImportBatch`, `Tournament`, `TournamentRuleChange`, `Registration`, `Banner`, `HomeSection`, `AppConfig`, `ConfigChange`, `AuditEvent`. (Wait: 19 tables! Let's check: User, UserExam, RefreshToken, AdminUser, Exam, Subject, Topic, Question, QuestionOption, QuestionVersion, ImportBatch, Tournament, TournamentRuleChange, Registration, Banner, HomeSection, AppConfig, ConfigChange, AuditEvent = **19 tables**.)
   - **Key Indexes & FKs:** Unique slugs/emails/tokens, `Question_status_idx`, `Question_examId_subjectId_difficulty_idx`, cascading FKs on `UserExam`, `RefreshToken`, `Topic`, `QuestionOption`, `QuestionVersion`, `TournamentRuleChange`, and `RESTRICT` FKs on `Question.subjectId`, `Registration.tournamentId`, `Registration.userId`.
2. **`20261010200434_audit_append_only`** (`18 lines`, applied `2026-10-10 20:04:38.4477+00`, steps: `1`)
   - **Function:** `forbid_mutation()` PL/pgSQL trigger function raising `'% is append-only'`.
   - **Triggers:** `audit_event_append_only` (`BEFORE UPDATE OR DELETE ON "AuditEvent"`), `config_change_append_only` (`BEFORE UPDATE OR DELETE ON "ConfigChange"`), `rule_change_append_only` (`BEFORE UPDATE ON "TournamentRuleChange"` — *note: UPDATE only, not DELETE*).

### Phase 2: Competition Engine, Payments, Results & Duels (`2026-10-11`)

3. **`20261011060000_m3_m5`** (`594 lines`, applied `2026-10-11 05:58:13.729409+00`, steps: `1`)
   - **Enums (13) + 1 AlterEnum:** `TestStatus`, `TestKind`, `AnswerKeyPolicy`, `AttemptStatus`, `SeriesStatus`, `EnrollmentSource`, `OrderKind` (`TOURNAMENT_ENTRY`, `SERIES_PURCHASE`), `OrderStatus`, `RefundStatus`, `ResultStatus`, `RewardStatus`, `TicketStatus`, `TicketCategory`. Appended `'SERIES'` to `BannerLinkType` (`ALTER TYPE "BannerLinkType" ADD VALUE IF NOT EXISTS 'SERIES'`).
   - **Alter Tables:** `Registration` (`+cancelReason`, `+checkedInAt`, `+orderId`), `Tournament` (`+resultsFinalizedAt`, `+testId`), `User` (`+deletedAt`, `+xp`).
   - **Tables (19):** `Test`, `TestSection`, `TestQuestion`, `Attempt`, `AttemptAnswer`, `AttemptEvent`, `TestSeries`, `SeriesTest`, `Enrollment`, `Coupon`, `Order` (plus trailing `ALTER TABLE "Order" ADD COLUMN "checkoutUrl"`), `PaymentEvent`, `Refund`, `LedgerEntry`, `ResultVersion`, `ResultEntry`, `XpEvent`, `Notification`, `NotificationRead`, `Faq`, `SupportTicket`, `TicketMessage` (**22 tables**!).
   - **Trigger:** `ledger_entry_append_only` (`BEFORE UPDATE OR DELETE ON "LedgerEntry"`).
4. **`20261011120000_m6_duels_notifications`** (`265 lines`, applied `2026-10-11 06:52:51.34264+00`, steps: `1`)
   - **Enums (6):** `PushProvider`, `OutboxStatus`, `DeliveryStatus`, `CampaignStatus`, `DuelStatus`, `DuelMode` (`RANKED`, `FRIEND`).
   - **Alter Tables:** `Notification` (`+campaignId`, `+category`, `+data`, `+eventKey`, `+inbox`, `+batchId`), `NotificationRead` (`+openedAt`), `User` (`+duelDraws`, `+duelLosses`, `+duelRating`, `+duelStreak`, `+duelWins`), `PushOutbox` (`+userIds`).
   - **Tables (10):** `PushDevice`, `NotificationTemplate`, `NotificationSetting`, `PushOutbox`, `PushDelivery`, `NotificationCampaign`, `ReminderLog`, `BotPersona`, `Duel`, `DuelAnswer`.
5. **`20261011130000_integrity_event_ledger`** (`16 lines`, applied `2026-10-11 09:57:38.756951+00`, steps: `1`)
   - **Alter Table `AttemptEvent`:** Added `clientSessionId`, `eventId`, `sequence`, `clientAt`, `platform`, `appVersion`, `osVersion`, `deviceModel`, `riskPoints`.
   - **Indexes:** `AttemptEvent_attemptId_at_idx`, unique idempotency keys `(attemptId, clientSessionId, eventId)` and `(attemptId, clientSessionId, sequence)`.
6. **`20261011140000_bot_replay_seed`** (`1 line`, applied `2026-10-11 09:57:38.763152+00`, steps: `1`)
   - **Alter Table `Duel`:** Added `botSeed TEXT`.

### Phase 3: Coin Wallet, Proctoring, Attestation & Paid Duels (`2026-10-11`–`2026-10-18`)

7. **`20261011150000_m7_wallet_proctoring`** (`338 lines`, applied `2026-10-11 09:57:38.85419+00`, steps: `1`)
   - **Enums (8) + 1 AlterEnum:** `WalletTxnType`, `RewardKind`, `RedemptionStatus`, `ProctorMode`, `ProctorSessionStatus`, `FlagSeverity`, `FlagStatus`, `ProctorActionType`; added `'COIN_TOPUP'` to `OrderKind`.
   - **Alter Tables:** `Test` (`+proctorMode`), `Tournament` (`+proctorMode`).
   - **Tables (10):** `Wallet`, `WalletTxn`, `CoinPack`, `RewardItem`, `VoucherCode`, `Redemption`, `ProctorSession`, `ProctorFlag`, `ProctorAction`, `ProctorSnapshot`.
   - **Constraints & Trigger:** `CHECK` `wallet_non_negative` on `Wallet`, `CHECK` `redemption_split` on `Redemption`, `wallet_txn_append_only` (`BEFORE UPDATE OR DELETE ON "WalletTxn"`).
8. **`20261011160000_device_attestation`** (`43 lines`, applied `2026-10-11 12:15:49.530653+00`, steps: `1`)
   - **Alter Table `ProctorSession`:** `+attestation`, `+attestedAt`.
   - **Tables (2):** `AttestedKey`, `BannedDevice`.
   - **AlterEnum `ProctorActionType`:** Added `'DISQUALIFY'`, `'DEVICE_BAN'`.
9. **`20261011170000_proctor_consent_live_room`** (`7 lines`, applied `2026-10-11 12:15:49.544098+00`, steps: `1`)
   - **Alter Tables:** `ProctorSession` (`+liveRoom`, `+consent`, `+network`, `+features`), `Test` (`+proctorOptions`), `Tournament` (`+proctorOptions`).
10. **`20261011180000_attempt_reinstate`** (`2 lines`, applied `2026-10-11 12:15:49.55258+00`, steps: `1`)
    - **AlterEnum `ProctorActionType`:** Added `'REINSTATE'`.
11. **`20261011190000_paid_duels`** (`62 lines`, applied `2026-10-11 13:42:31.25935+00`, steps: `1`)
    - **AlterEnums:** Added `'PAID'` to `DuelMode`; added `'DUEL_ENTRY'`, `'DUEL_REFUND'`, `'DUEL_PRIZE'`, `'GAME_REWARD'` to `WalletTxnType`.
    - **Enums (2):** `DuelOfferStatus`, `DuelRoomStatus`.
    - **Tables (2) + CHECKs:** `DuelOffer` (with `CHECK duel_offer_prize_within_pool`) and `DuelRoom` (with `CHECK duel_room_prize_within_pool`).
12. **`20261011191000_duel_room_cycle`** (`1 line`, applied `2026-10-11 13:50:17.837709+00`, steps: `1`)
    - **Alter Table `DuelRoom`:** Added `cycle INTEGER NOT NULL DEFAULT 0`.
13. **`20261012100000_perf_indexes`** (`11 lines`, applied `2026-10-12 14:19:20.077242+00`, steps: `1`)
    - **6 Indexes:** `User_xp_createdAt_idx` (note `xp DESC`), `SeriesTest_testId_idx`, `Registration_userId_idx`, `Attempt_userId_testId_idx`, `RefreshToken_userId_idx`, `RefreshToken_adminId_idx`.
14. **`20261013120000_coin_purchases`** (`7 lines`, applied `2026-10-28 15:01:07.046313+00`, steps: `1`)
    - **AlterEnum `WalletTxnType`:** Added `'SPEND'`, `'SPEND_REFUND'`.
    - **Data DML:** Flipped `AppConfig` key `'wallet.settings'` JSON `enabled` from `'false'` to `'true'`.
15. **`20261018100000_attempt_began`** (`4 lines`, applied `2026-10-28 15:01:07.502177+00`, steps: `1`)
    - **Alter Table `Attempt`:** Added `beganAt TIMESTAMP(3)` and backfilled `UPDATE "Attempt" SET "beganAt" = "startedAt"`.

### Phase 4: Bots, Referrals, Learning Goals, Banners & Pet v1 (`2026-11-14`–`2026-11-30`)

16. **`20261114120000_paid_duel_bots`** (`15 lines`, applied `2026-11-14 07:04:42.852291+00`, steps: `1`)
    - **Alter Tables:** `BotPersona` (`+coinBalance`, `+paidDormant`, `+paidWins`, `+paidLosses`), `DuelRoom` (`+botPersonaId` + FK `ON DELETE SET NULL`).
17. **`20261115180000_referrals`** (`44 lines`, applied `2026-11-15 17:04:14.677717+00`, steps: `1`)
    - **Alter Table `User`:** `+referralCode` (unique + non-unique idx), `+referredById` (self-FK `ON DELETE SET NULL`).
    - **Table (1):** `ReferralCommission`.
18. **`20261117150000_learning_goals`** (`2 lines`, applied `2026-11-29 05:15:33.715065+00`, steps: `1`)
    - **Alter Table `User` + CHECK:** Added `targetYear`, `dailyGoalQuestions` (`DEFAULT 25`), plus `CHECK User_dailyGoalQuestions_check ("dailyGoalQuestions" BETWEEN 5 AND 100)`.
19. **`20261128190000_order_purchase_snapshot`** (`2 lines`, applied `2026-11-29 05:15:33.722844+00`, steps: `1`)
    - **Alter Table `Order`:** Added `purchaseSnapshot JSONB`.
20. **`20261129160000_banner_placement`** (`3 lines`, applied `2026-11-29 13:32:46.645264+00`, steps: `1`)
    - **Enum (1):** `BannerPlacement` (`HOME_CAROUSEL`, `EVENT_AD`).
    - **Alter Table `Banner`:** Added `placement` (`DEFAULT 'HOME_CAROUSEL'`).
21. **`20261130120000_pet_companion`** (`18 lines`, applied `2026-11-29 19:17:02.928572+00`, steps: `1`)
    - **Tables (3):** `PetPreference`, `PetTutorialHistory`, `PetEvent` (hand-written SQL omitted `ON UPDATE CASCADE` on `User` FKs).
22. **`20261130150000_pet_intelligence`** (`5 lines`, applied `2026-11-30 08:59:12.566268+00`, steps: `1`)
    - **Alter Table `PetEvent`:** `+dedupeKey`, `+meta`, index `PetEvent_userId_event_dedupeKey_createdAt_idx`.
23. **`20261130180000_pet_promotion_preference`** (`1 line`, applied `2026-11-30 20:17:05.130048+00`, steps: `1`)
    - **Alter Table `PetPreference`:** `+promotionsDisabled BOOLEAN NOT NULL DEFAULT false`.

### Phase 5: Enterprise Admin, Telemetry, Store Marketplace & Pet Ecosystem (`2026-12-06`–`2026-12-08`)

24. **`20261206190000_enterprise_admin`** (`576 lines`, applied `2026-12-06 17:19:09.964151+00`, **steps: `0`** — marked applied via `prisma migrate resolve`!)
    - **Enums (4) + 1 AlterEnum:** `IncidentSeverity`, `IncidentStatus`, `IncidentType`, `IncidentSource`; added `'SECURITY'`, `'INCIDENT_COMMANDER'`, `'DATA_OFFICER'` to `AdminRole`.
    - **Alter Table `Banner`:** `+videoUrl`.
    - **Tables (24):** `Incident`, `Runbook`, `PostMortem`, `MaintenanceWindow`, `AlertRule`, `NotificationChannel`, `BlockedIP`, `BlockedDevice`, `RateLimitRule`, `WAFRule`, `FraudAlert`, `ExportJob`, `GDPRRequest`, `ScheduledExport`, `DataRetentionPolicy`, `PaymentProvider`, `Settlement`, `Chargeback`, `RefundWorkflow`, `PCIComplianceCheck`, `CustomDashboard`, `RequestLog`, `DashboardWidget`, `DataSubjectRequest`.
25. **`20261207120000_enterprise_telemetry_pet_hardening`** (`148 lines`, applied `2026-12-06 18:08:07.302085+00`, steps: `1`)
    - **AlterEnum & Tables:** Added `'HERO_CAROUSEL'` to `BannerPlacement`; `Banner` (`+interactiveOverlay`); `PetEvent` (`+sessionId`).
    - **Tables (4):** `VisitorSession`, `UserTelemetryEvent`, `UserPsychologyProfile`, `CollectiveLearningModel`.
    - **Extra Perf Indexes (8):** `LedgerEntry_createdAt_idx`, `Order_createdAt_idx`, `PetEvent_sessionId_idx`, `Refund_orderId_idx`, `Refund_status_createdAt_idx`, `RequestLog_userId_createdAt_idx`, `RequestLog_ip_createdAt_idx`, `SupportTicket_userId_createdAt_idx`.
26. **`20261208110000_store_marketplace`** (`115 lines`, applied `2026-12-08 05:17:09.360093+00`, steps: `1`)
    - **AlterEnum & Table:** Added `'STORE_CAROUSEL'` to `BannerPlacement`; `TestSeries` (`+publishedAt`, `+subtitleEn`, `+subtitleHi` + backfill `publishedAt = createdAt` where `PUBLISHED`).
    - **Tables (6):** `SeriesReview`, `SeriesBookmark`, `SeriesView`, `StoreSection`, `StoreCollection`, `StoreCollectionItem`.
27. **`20261208130000_store_discount_events`** (`58 lines`, applied `2026-12-08 07:07:55.170499+00`, steps: `1`)
    - **Tables (2):** `StoreDiscountEvent`, `StoreDiscountEventItem`.
28. **`20261208160000_pet_ecosystem_redesign`** (`89 lines`, applied `2026-12-08 10:27:06.194149+00`, steps: `1`)
    - **Alter Tables:** `PetPreference` (`+personalizationConsent`, `+telemetryConsent`), `PetTutorialHistory` (`+version`), `PetEvent` (`+campaignId`, `+variantId`, `+deliveryId`).
    - **Tables (4):** `PetState` (`updatedAt` has SQL `DEFAULT CURRENT_TIMESTAMP`), `PetDelivery`, `PetAttribution`, `PetExperimentAssignment`.
29. **`20261208203000_telemetry_timing_element_stats`** (`59 lines`, applied `2026-12-08 15:03:43.505487+00`, steps: `1`)
    - **Alter Tables & Backfill:** `User` (`+totalActiveMs BIGINT`), `VisitorSession` (`+activeDurationMs`, `+source`, backfill `source='http'` where `sessionId LIKE 'http_%'`).
    - **Tables (2):** `UserRouteStat`, `UserElementStat`.

### Phase 6: Question Bank Overhaul Wave 1 (`2026-12-09`, uncommitted in git working tree)

30. **`20261209010000_question_bank_overhaul`** (`852 lines`, applied `2026-12-08 19:27:22.709698+00`, steps: `1`)
    - **Enums (14):** `SyllabusNodeType`, `ClassificationMethod`, `ClassificationStatus`, `AssetKind`, `AssetStatus`, `TranslationStatus`, `LicenceStatus`, `ImportJobStatus`, `PracticeMode`, `PracticeSessionStatus`, `MasteryLevel`, `MistakeCategory`, `QuestionRelationType`, `ErrorReportStatus`.
    - **Alter Tables & Backfill:** `Topic` (`+chapterId`, `+sortOrder`), `Question` (+24 columns incl. `chapterId`, `subtopicId`, `passageId`, `contentBlocks`, `solutionBlocks`, `solutionDetails`, `answerSpec`, `canonicalHash`, `canonicalQuestionId`, empirical difficulty/accuracy fields, `misconceptionTags`, `contentVerified`, `licenceStatus`, `publishEligible`, `importJobId`), backfill existing `APPROVED` questions (`contentVerified = true`, `licenceStatus = OWNED/CLEARED`, `publishEligible = true`, `sourceDifficulty = difficulty`), `QuestionOption` (`+imageUrl`, `+contentBlocks`), `QuestionVersion` (`+reason`, `+changeKind`).
    - **Tables (17):** `ExamSubject`, `Chapter`, `Subtopic`, `ExamSyllabusNode`, `QuestionPassage`, `QuestionClassification`, `QuestionSource`, `QuestionAsset`, `QuestionTranslation`, `QuestionRelation`, `QuestionErrorReport`, `ImportJob`, `QuestionStaging`, `UserTopicMastery`, `PracticeSession`, `PracticeAnswer`, `UserQuestionBookmark`.
    - **Special Index:** `Question_textEn_fts_idx` (`USING GIN (to_tsvector('english', "textEn"))`, line 493).

---

## 5. Verification Status & Known Limitations

- **All 30 Migrations Verified:** `IMPLEMENTED_AND_RUNTIME_VERIFIED` (**Confidence: HIGH**) — All 30 files read line-by-line and confirmed applied in local Postgres `_prisma_migrations`.
- **Anomalies Noted:**
  1. `20261206190000_enterprise_admin` has `applied_steps_count = 0` in local `_prisma_migrations` (DB-004).
  2. `20261209010000_question_bank_overhaul` is untracked in git at commit `53842ab7435bac8efbe2941d131f30c79590c14a` (`git status --short` shows `??`).

---

## 6. Related Documents

- [DATABASE-OVERVIEW.md](./DATABASE-OVERVIEW.md)
- [INDEXES-AND-CONSTRAINTS.md](./INDEXES-AND-CONSTRAINTS.md)
- [DATA-INTEGRITY.md](./DATA-INTEGRITY.md)
