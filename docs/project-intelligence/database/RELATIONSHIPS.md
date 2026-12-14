# Database Relationships & Referential Integrity Matrix — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + project-intelligence docs: modified `apps/api/prisma/schema.prisma`, `apps/api/src/*`, `apps/admin/src/*`, `packages/shared/src/*`, `package.json`; untracked `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/`, `apps/api/scripts/questions-cli.ts`, `apps/api/src/practice/`, `data/question-bank-v5/`, `docs/question-bank/`, `docs/project-intelligence/`, `scripts/question-data/`)

---

## 1. Scope & Investigation Methodology

This document maps all **143 PostgreSQL foreign-key constraints**, **286 Prisma relation fields**, self-referential hierarchies, polymorphic reference conventions, and **40+ unconstrained logical ID references** (`DB-006`) across all 128 models, derived from `apps/api/prisma/schema.prisma` (lines 1–3,217) and verified against `pg_constraint` (`contype = 'f'`) on local PostgreSQL (`postgresql://testwise:testwise@localhost:5433/testwise`).

---

## 2. Source Files Inspected

| Source | Inspected Range | Purpose |
|---|---|---|
| `apps/api/prisma/schema.prisma` | 1–3,217 (full) | `@relation` attributes, `onDelete` declarations, self-relations |
| `apps/api/prisma/migrations/20261130120000_pet_companion/migration.sql` | 1–18 (full) | Raw SQL FKs omitting `ON UPDATE CASCADE` |
| `apps/api/src/admin/admin-ops.controller.ts` | 415–475 | `deleteUser` pre-flight dependency checks (`RESTRICT` blockers) |
| `apps/api/src/admin/enterprise.controller.ts` | 120–145 | Manual cascade delete (`DashboardWidget` -> `CustomDashboard`) |
| `apps/api/src/admin/enterprise-exports.controller.ts` | 219–305 | GDPR erasure dependency guards |
| `apps/api/src/catalog/catalog.controller.ts` | 420–670 | `P2003` foreign-key conflict handling on `Subject` delete |
| `apps/api/src/questions/questions.service.ts` | 1716–1725 | `TestQuestion` (`ON DELETE RESTRICT`) protection |
| Local PostgreSQL `pg_constraint` | Full catalog | Live `confdeltype` and `confupdtype` verification (`143` FKs) |

---

## 3. Foreign Key Distribution & Referential Actions

```mermaid
flowchart LR
  Total["143 PostgreSQL Foreign Keys"] --> Del["ON DELETE Actions"]
  Total --> Upd["ON UPDATE Actions"]
  Del --> C["CASCADE: 77 (53.8%)"]
  Del --> N["SET NULL: 48 (33.6%)"]
  Del --> R["RESTRICT: 18 (12.6%)"]
  Upd --> UC["CASCADE: 140 (97.9%)"]
  Upd --> UA["NO ACTION: 3 (2.1%) - Pet* raw SQL drift"]
```

### 3.1 Most Referenced Parent Models

| Parent Table | Inbound DB FKs | Breakdown (`RESTRICT` / `CASCADE` / `SET NULL`) | Primary Lifecycle Impact |
|---|---:|---|---|
| `User` | **38** | `9` `RESTRICT`, `27` `CASCADE`, `2` `SET NULL` | Hard SQL `DELETE` blocked by financial/exam/ticket records (`admin-ops.controller.ts:441-468` uses soft-anonymization). |
| `Question` | **14** | `1` `RESTRICT`, `11` `CASCADE` *(10 tables, 2 FKs on `QuestionRelation`)*, `2` `SET NULL` | `TestQuestion` blocks deleting exam-attached questions; deleting draft questions cascades options/versions/practice answers (`DB-009`). |
| `Exam` | **11** | `0` `RESTRICT`, `4` `CASCADE`, `7` `SET NULL` | Deleting an `Exam` cascades `UserExam`, `ExamSubject`, `ExamSyllabusNode`, and nulls `Exam` links on `Question`, `Test`, `Tournament`, `TestSeries`, etc. |
| `Subject` | **10** | `1` `RESTRICT`, `5` `CASCADE`, `4` `SET NULL` | `Question.subjectId` (`RESTRICT`) blocks deleting subjects containing questions (`catalog.controller.ts` catches `P2003`). |
| `TestSeries` | **7** | `1` `RESTRICT`, `6` `CASCADE`, `0` `SET NULL` | `Enrollment.seriesId` (`RESTRICT`) prevents deleting any series with active/historical student enrollments. |
| `Chapter` / `Topic` / `Subtopic` | **6 / 6 / 5** | Cascade downward (`Subject`->`Chapter`->`Topic`->`Subtopic`), `SET NULL` to `Question`, `ExamSyllabusNode`, `PracticeSession`, `UserTopicMastery` | Reorganizing chapters/topics never cascades-deletes `Question`s. |
| `Test` | **5** | `2` `RESTRICT`, `2` `CASCADE`, `1` `SET NULL` | `Attempt` and `SeriesTest` block deleting used papers; `TestSection`/`TestQuestion` cascade. |
| `Tournament` | **4** | `2` `RESTRICT`, `1` `CASCADE`, `1` `SET NULL` | `Registration` and `ResultVersion` block deleting active/completed tournaments. |
| `Order` | **4** | `1` `RESTRICT`, `0` `CASCADE`, `3` `SET NULL` | `Refund` blocks deleting refunded orders; `Enrollment`, `Registration`, `PaymentEvent` null `orderId`. |
| `Attempt` | **3** | `0` `RESTRICT`, `3` `CASCADE`, `0` `SET NULL` | Deleting an `Attempt` cascades `AttemptAnswer`, `AttemptEvent`, and `ProctorSession` (plus nested flags/actions/snapshots). |

### 3.2 `ON UPDATE NO ACTION` Drift (`DB-005`)
Every Prisma-generated FK (`140 / 143`) compiles with `ON UPDATE CASCADE`. Three hand-written FKs from `20261130120000_pet_companion/migration.sql:2,8,13` omitted `ON UPDATE CASCADE` and remain `NO ACTION` (`confupdtype = 'a'`) in PostgreSQL:
- `PetPreference.userId -> User.id` (`PetPreference_userId_fkey`)
- `PetTutorialHistory.userId -> User.id` (`PetTutorialHistory_userId_fkey`)
- `PetEvent.userId -> User.id` (`PetEvent_userId_fkey`)

---

## 4. Self-Referential & Polymorphic Relationship Patterns

### 4.1 Self-Referential Trees & Graphs
| Model | FK Column(s) | DB Constraint? | Semantic Role |
|---|---|---|---|
| `User` | `referredById -> User.id` | **YES** (`SET NULL`) | 3-tier referral attribution tree (`auth.service.ts`, `wallet.service.ts:697-785`). |
| `ExamSyllabusNode` | `parentId -> ExamSyllabusNode.id` | **YES** (`SET NULL`) | Hierarchical exam blueprint tree (`SUBJECT -> CHAPTER -> TOPIC -> SUBTOPIC`). |
| `Question` | `canonicalQuestionId -> Question.id` | **YES** (`SET NULL`) | Deduplication link from duplicate question back to canonical item (`duplicateQuestions`). |
| `QuestionRelation` | `questionId`, `relatedQuestionId -> Question.id` | **YES** (`CASCADE` x2) | Directed typed question graph (`SIMILAR`, `PREREQUISITE`, `SAME_CONCEPT_DIFFERENT_PATTERN`, `PROGRESSIVE`). |
| `Duel` | `rematchOfId` | **NO** (`DB-006`) | Logical self-reference to prior duel ID without DB FK. |

### 4.2 Polymorphic Reference Patterns (No DB FK Possible)
- **`Order.kind` + `Order.refId` (`schema.prisma:1615-1616`):** References `Tournament.id` (`TOURNAMENT_ENTRY`), `TestSeries.id` (`SERIES_PURCHASE`), or `CoinPack.id` (`COIN_TOPUP`).
- **`WalletTxn.refType` + `WalletTxn.refId` (`schema.prisma:2152-2153`):** Links wallet debits/credits to `Order`, `Redemption`, `DuelRoom`, `ResultVersion`, or `ReferralCommission`.
- **`XpEvent.reason` + `XpEvent.refId` (`schema.prisma:1815-1816`):** Enforces idempotent XP awards via `@@unique([userId, reason, refId])` across logins, attempts, and tournament ranks.
- **`AuditEvent.entityType` + `AuditEvent.entityId` (`schema.prisma:1178-1179`):** Generic audit trail across all mutated models.
- **`PetAttribution.conversionKind` + `PetAttribution.refId` (`schema.prisma:2643-2644`):** Deduplicates pet-attributed conversions via `@@unique([conversionKind, refId])`.

---

## 5. Unconstrained Logical Foreign Keys (`DB-006`, App-Enforced Only)

Over **40** single-entity ID columns across the schema lack PostgreSQL `FOREIGN KEY` constraints and therefore permit orphan IDs if rows are deleted or inserted directly in SQL:

| Domain | Model & Columns Missing DB FK | Logical Target(s) | Application Mitigation / Risk |
|---|---|---|---|
| **Duels** | `Duel.playerAId`, `playerBId`, `examId`, `rematchOfId`; `DuelOffer.examId`; `DuelRoom.playerAId`, `playerBId`, `duelId`, `winnerId` | `User.id`, `Exam.id`, `Duel.id` | `PaidDuelsService` & `deleteUser` check active `DuelRoom` seats (`admin-ops.controller.ts:448`). |
| **Results & Attempts** | `ResultEntry.userId`, `attemptId`; `AttemptAnswer.questionId` | `User.id`, `Attempt.id`, `Question.id` | `Attempt.paper` freezes question snapshots; `deleteUser` checks eligible `ResultEntry` rows (`admin-ops.controller.ts:445`). |
| **Proctoring** | `ProctorSession.tournamentId`, `testId`; `ProctorFlag.attemptId`, `userId`, `tournamentId`; `ProctorAction.userId`, `adminId`, `flagId`; `BannedDevice.userId`, `adminId`, `sessionId` | `Tournament`, `Test`, `Attempt`, `User`, `AdminUser`, `ProctorFlag`, `ProctorSession` | Preserves audit evidence independently of `Test`/`Tournament` cleanup, except orphan IDs cannot join via Prisma relations. |
| **Payments & Store** | `Order.refId`; `LedgerEntry.orderId`, `tournamentId`; `Chargeback.orderId`; `RefundWorkflow.orderId`, `userId`; `StoreCollection.examId`, `subjectId`; `ReferralCommission.sourceUserId`, `redemptionId` | Polymorphic / `Order`, `Tournament`, `User`, `Exam`, `Subject`, `Redemption` | `LedgerEntry` immutability prevents cascading edits; `ReferralCommission` keeps audit trail if source user is missing. |
| **Notifications & Support** | `Notification.userId`, `tournamentId`; `PushOutbox.userId`, `tournamentId`; `PushDelivery.userId`; `SupportTicket.tournamentId`, `orderId` | `User.id`, `Tournament.id`, `Order.id` | Nullable broadcast rows (`Notification.userId IS NULL`) share the table with targeted notifications. |
| **Pet & Telemetry** | `PetEvent.tutorialId`, `sessionId`, `campaignId`, `deliveryId`; `PetDelivery.sessionId`; `PetAttribution.deliveryId`; `VisitorSession` vs `UserTelemetryEvent.sessionId` (uses `sessionId` string, not PK `id`) | `PetDelivery`, `VisitorSession` | Telemetry events retain anonymous/post-logout continuity even if `VisitorSession` is rotated. |
| **Enterprise Admin** | 22 of 24 enterprise tables (`Incident.runbookId`, `assignee`, `commander`; `DashboardWidget.dashboardId`; `FraudAlert.userId`; `GDPRRequest.userId`, `exportJobId`; `RequestLog.userId`; etc.) | `Runbook`, `AdminUser`, `CustomDashboard`, `User`, `ExportJob` | Only `PostMortem.incidentId -> Incident.id` has a DB FK; `enterprise.controller.ts:132` manually deletes `DashboardWidget` inside a transaction. |
| **Admin Actor Refs** | All `createdById`, `reviewedById`, `changedById`, `resolvedById`, `updatedById`, `verifiedBy` columns across `Question`, `Tournament`, `ConfigChange`, `AuditEvent`, `Redemption`, `Refund`, etc. | `AdminUser.id` / `User.id` | `AdminUser.id` has only **1** inbound DB FK (`RefreshToken.adminId`), preserving immutable historical actor IDs even if an admin leaves. |

---

## 6. Complete PostgreSQL Foreign Key Matrix (143 Constraints)

*(Ordered alphabetically by child table and column name; `Schema onDelete = (implicit)` means Prisma omitted explicit `onDelete`, defaulting nullable FKs to `SET NULL` and non-nullable FKs to `RESTRICT` in migration SQL.)*

| # | Child Table | FK Column | Parent Table | Parent Col | On Delete (PG) | On Update (PG) | Schema `onDelete` | Constraint Name |
|---:|---|---|---|---|---|---|---|---|
| 1 | `Attempt` | `testId` | `Test` | `id` | `RESTRICT` | `CASCADE` | (implicit) | `Attempt_testId_fkey` |
| 2 | `Attempt` | `tournamentId` | `Tournament` | `id` | `SET NULL` | `CASCADE` | (implicit) | `Attempt_tournamentId_fkey` |
| 3 | `Attempt` | `userId` | `User` | `id` | `RESTRICT` | `CASCADE` | (implicit) | `Attempt_userId_fkey` |
| 4 | `AttemptAnswer` | `attemptId` | `Attempt` | `id` | `CASCADE` | `CASCADE` | Cascade | `AttemptAnswer_attemptId_fkey` |
| 5 | `AttemptEvent` | `attemptId` | `Attempt` | `id` | `CASCADE` | `CASCADE` | Cascade | `AttemptEvent_attemptId_fkey` |
| 6 | `AttestedKey` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `AttestedKey_userId_fkey` |
| 7 | `Chapter` | `subjectId` | `Subject` | `id` | `CASCADE` | `CASCADE` | Cascade | `Chapter_subjectId_fkey` |
| 8 | `Duel` | `botPersonaId` | `BotPersona` | `id` | `SET NULL` | `CASCADE` | (implicit) | `Duel_botPersonaId_fkey` |
| 9 | `DuelAnswer` | `duelId` | `Duel` | `id` | `CASCADE` | `CASCADE` | Cascade | `DuelAnswer_duelId_fkey` |
| 10 | `DuelRoom` | `botPersonaId` | `BotPersona` | `id` | `SET NULL` | `CASCADE` | SetNull | `DuelRoom_botPersonaId_fkey` |
| 11 | `DuelRoom` | `offerId` | `DuelOffer` | `id` | `CASCADE` | `CASCADE` | Cascade | `DuelRoom_offerId_fkey` |
| 12 | `Enrollment` | `orderId` | `Order` | `id` | `SET NULL` | `CASCADE` | (implicit) | `Enrollment_orderId_fkey` |
| 13 | `Enrollment` | `seriesId` | `TestSeries` | `id` | `RESTRICT` | `CASCADE` | (implicit) | `Enrollment_seriesId_fkey` |
| 14 | `Enrollment` | `userId` | `User` | `id` | `RESTRICT` | `CASCADE` | (implicit) | `Enrollment_userId_fkey` |
| 15 | `ExamSubject` | `examId` | `Exam` | `id` | `CASCADE` | `CASCADE` | Cascade | `ExamSubject_examId_fkey` |
| 16 | `ExamSubject` | `subjectId` | `Subject` | `id` | `CASCADE` | `CASCADE` | Cascade | `ExamSubject_subjectId_fkey` |
| 17 | `ExamSyllabusNode` | `chapterId` | `Chapter` | `id` | `SET NULL` | `CASCADE` | SetNull | `ExamSyllabusNode_chapterId_fkey` |
| 18 | `ExamSyllabusNode` | `examId` | `Exam` | `id` | `CASCADE` | `CASCADE` | Cascade | `ExamSyllabusNode_examId_fkey` |
| 19 | `ExamSyllabusNode` | `parentId` | `ExamSyllabusNode` | `id` | `SET NULL` | `CASCADE` | SetNull | `ExamSyllabusNode_parentId_fkey` |
| 20 | `ExamSyllabusNode` | `subjectId` | `Subject` | `id` | `SET NULL` | `CASCADE` | SetNull | `ExamSyllabusNode_subjectId_fkey` |
| 21 | `ExamSyllabusNode` | `subtopicId` | `Subtopic` | `id` | `SET NULL` | `CASCADE` | SetNull | `ExamSyllabusNode_subtopicId_fkey` |
| 22 | `ExamSyllabusNode` | `topicId` | `Topic` | `id` | `SET NULL` | `CASCADE` | SetNull | `ExamSyllabusNode_topicId_fkey` |
| 23 | `Notification` | `campaignId` | `NotificationCampaign` | `id` | `SET NULL` | `CASCADE` | (implicit) | `Notification_campaignId_fkey` |
| 24 | `NotificationRead` | `notificationId` | `Notification` | `id` | `CASCADE` | `CASCADE` | Cascade | `NotificationRead_notificationId_fkey` |
| 25 | `NotificationRead` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `NotificationRead_userId_fkey` |
| 26 | `NotificationSetting` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `NotificationSetting_userId_fkey` |
| 27 | `Order` | `userId` | `User` | `id` | `RESTRICT` | `CASCADE` | (implicit) | `Order_userId_fkey` |
| 28 | `PaymentEvent` | `orderId` | `Order` | `id` | `SET NULL` | `CASCADE` | (implicit) | `PaymentEvent_orderId_fkey` |
| 29 | `PetAttribution` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `PetAttribution_userId_fkey` |
| 30 | `PetDelivery` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `PetDelivery_userId_fkey` |
| 31 | `PetEvent` | `userId` | `User` | `id` | `CASCADE` | `NO ACTION` | Cascade | `PetEvent_userId_fkey` |
| 32 | `PetExperimentAssignment` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `PetExperimentAssignment_userId_fkey` |
| 33 | `PetPreference` | `userId` | `User` | `id` | `CASCADE` | `NO ACTION` | Cascade | `PetPreference_userId_fkey` |
| 34 | `PetState` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `PetState_userId_fkey` |
| 35 | `PetTutorialHistory` | `userId` | `User` | `id` | `CASCADE` | `NO ACTION` | Cascade | `PetTutorialHistory_userId_fkey` |
| 36 | `PostMortem` | `incidentId` | `Incident` | `id` | `CASCADE` | `CASCADE` | Cascade | `PostMortem_incidentId_fkey` |
| 37 | `PracticeAnswer` | `questionId` | `Question` | `id` | `CASCADE` | `CASCADE` | Cascade | `PracticeAnswer_questionId_fkey` |
| 38 | `PracticeAnswer` | `sessionId` | `PracticeSession` | `id` | `CASCADE` | `CASCADE` | Cascade | `PracticeAnswer_sessionId_fkey` |
| 39 | `PracticeAnswer` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `PracticeAnswer_userId_fkey` |
| 40 | `PracticeSession` | `chapterId` | `Chapter` | `id` | `SET NULL` | `CASCADE` | SetNull | `PracticeSession_chapterId_fkey` |
| 41 | `PracticeSession` | `examId` | `Exam` | `id` | `SET NULL` | `CASCADE` | SetNull | `PracticeSession_examId_fkey` |
| 42 | `PracticeSession` | `subjectId` | `Subject` | `id` | `SET NULL` | `CASCADE` | SetNull | `PracticeSession_subjectId_fkey` |
| 43 | `PracticeSession` | `subtopicId` | `Subtopic` | `id` | `SET NULL` | `CASCADE` | SetNull | `PracticeSession_subtopicId_fkey` |
| 44 | `PracticeSession` | `topicId` | `Topic` | `id` | `SET NULL` | `CASCADE` | SetNull | `PracticeSession_topicId_fkey` |
| 45 | `PracticeSession` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `PracticeSession_userId_fkey` |
| 46 | `ProctorAction` | `sessionId` | `ProctorSession` | `id` | `CASCADE` | `CASCADE` | Cascade | `ProctorAction_sessionId_fkey` |
| 47 | `ProctorFlag` | `sessionId` | `ProctorSession` | `id` | `CASCADE` | `CASCADE` | Cascade | `ProctorFlag_sessionId_fkey` |
| 48 | `ProctorSession` | `attemptId` | `Attempt` | `id` | `CASCADE` | `CASCADE` | Cascade | `ProctorSession_attemptId_fkey` |
| 49 | `ProctorSession` | `userId` | `User` | `id` | `RESTRICT` | `CASCADE` | (implicit) | `ProctorSession_userId_fkey` |
| 50 | `ProctorSnapshot` | `sessionId` | `ProctorSession` | `id` | `CASCADE` | `CASCADE` | Cascade | `ProctorSnapshot_sessionId_fkey` |
| 51 | `PushDelivery` | `deviceId` | `PushDevice` | `id` | `SET NULL` | `CASCADE` | SetNull | `PushDelivery_deviceId_fkey` |
| 52 | `PushDelivery` | `outboxId` | `PushOutbox` | `id` | `CASCADE` | `CASCADE` | Cascade | `PushDelivery_outboxId_fkey` |
| 53 | `PushDevice` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `PushDevice_userId_fkey` |
| 54 | `PushOutbox` | `notificationId` | `Notification` | `id` | `CASCADE` | `CASCADE` | Cascade | `PushOutbox_notificationId_fkey` |
| 55 | `Question` | `canonicalQuestionId` | `Question` | `id` | `SET NULL` | `CASCADE` | SetNull | `Question_canonicalQuestionId_fkey` |
| 56 | `Question` | `chapterId` | `Chapter` | `id` | `SET NULL` | `CASCADE` | SetNull | `Question_chapterId_fkey` |
| 57 | `Question` | `examId` | `Exam` | `id` | `SET NULL` | `CASCADE` | (implicit) | `Question_examId_fkey` |
| 58 | `Question` | `importBatchId` | `ImportBatch` | `id` | `SET NULL` | `CASCADE` | (implicit) | `Question_importBatchId_fkey` |
| 59 | `Question` | `importJobId` | `ImportJob` | `id` | `SET NULL` | `CASCADE` | SetNull | `Question_importJobId_fkey` |
| 60 | `Question` | `passageId` | `QuestionPassage` | `id` | `SET NULL` | `CASCADE` | SetNull | `Question_passageId_fkey` |
| 61 | `Question` | `subjectId` | `Subject` | `id` | `RESTRICT` | `CASCADE` | (implicit) | `Question_subjectId_fkey` |
| 62 | `Question` | `subtopicId` | `Subtopic` | `id` | `SET NULL` | `CASCADE` | SetNull | `Question_subtopicId_fkey` |
| 63 | `Question` | `topicId` | `Topic` | `id` | `SET NULL` | `CASCADE` | (implicit) | `Question_topicId_fkey` |
| 64 | `QuestionAsset` | `optionId` | `QuestionOption` | `id` | `SET NULL` | `CASCADE` | SetNull | `QuestionAsset_optionId_fkey` |
| 65 | `QuestionAsset` | `passageId` | `QuestionPassage` | `id` | `SET NULL` | `CASCADE` | SetNull | `QuestionAsset_passageId_fkey` |
| 66 | `QuestionAsset` | `questionId` | `Question` | `id` | `CASCADE` | `CASCADE` | Cascade | `QuestionAsset_questionId_fkey` |
| 67 | `QuestionClassification` | `chapterId` | `Chapter` | `id` | `SET NULL` | `CASCADE` | SetNull | `QuestionClassification_chapterId_fkey` |
| 68 | `QuestionClassification` | `examId` | `Exam` | `id` | `SET NULL` | `CASCADE` | SetNull | `QuestionClassification_examId_fkey` |
| 69 | `QuestionClassification` | `questionId` | `Question` | `id` | `CASCADE` | `CASCADE` | Cascade | `QuestionClassification_questionId_fkey` |
| 70 | `QuestionClassification` | `subjectId` | `Subject` | `id` | `CASCADE` | `CASCADE` | Cascade | `QuestionClassification_subjectId_fkey` |
| 71 | `QuestionClassification` | `subtopicId` | `Subtopic` | `id` | `SET NULL` | `CASCADE` | SetNull | `QuestionClassification_subtopicId_fkey` |
| 72 | `QuestionClassification` | `syllabusNodeId` | `ExamSyllabusNode` | `id` | `SET NULL` | `CASCADE` | SetNull | `QuestionClassification_syllabusNodeId_fkey` |
| 73 | `QuestionClassification` | `topicId` | `Topic` | `id` | `SET NULL` | `CASCADE` | SetNull | `QuestionClassification_topicId_fkey` |
| 74 | `QuestionErrorReport` | `questionId` | `Question` | `id` | `CASCADE` | `CASCADE` | Cascade | `QuestionErrorReport_questionId_fkey` |
| 75 | `QuestionErrorReport` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `QuestionErrorReport_userId_fkey` |
| 76 | `QuestionOption` | `questionId` | `Question` | `id` | `CASCADE` | `CASCADE` | Cascade | `QuestionOption_questionId_fkey` |
| 77 | `QuestionPassage` | `subjectId` | `Subject` | `id` | `SET NULL` | `CASCADE` | SetNull | `QuestionPassage_subjectId_fkey` |
| 78 | `QuestionRelation` | `questionId` | `Question` | `id` | `CASCADE` | `CASCADE` | Cascade | `QuestionRelation_questionId_fkey` |
| 79 | `QuestionRelation` | `relatedQuestionId` | `Question` | `id` | `CASCADE` | `CASCADE` | Cascade | `QuestionRelation_relatedQuestionId_fkey` |
| 80 | `QuestionSource` | `questionId` | `Question` | `id` | `CASCADE` | `CASCADE` | Cascade | `QuestionSource_questionId_fkey` |
| 81 | `QuestionStaging` | `jobId` | `ImportJob` | `id` | `CASCADE` | `CASCADE` | Cascade | `QuestionStaging_jobId_fkey` |
| 82 | `QuestionStaging` | `questionId` | `Question` | `id` | `SET NULL` | `CASCADE` | SetNull | `QuestionStaging_questionId_fkey` |
| 83 | `QuestionTranslation` | `questionId` | `Question` | `id` | `CASCADE` | `CASCADE` | Cascade | `QuestionTranslation_questionId_fkey` |
| 84 | `QuestionVersion` | `questionId` | `Question` | `id` | `CASCADE` | `CASCADE` | Cascade | `QuestionVersion_questionId_fkey` |
| 85 | `Redemption` | `rewardId` | `RewardItem` | `id` | `RESTRICT` | `CASCADE` | (implicit) | `Redemption_rewardId_fkey` |
| 86 | `Redemption` | `userId` | `User` | `id` | `RESTRICT` | `CASCADE` | (implicit) | `Redemption_userId_fkey` |
| 87 | `ReferralCommission` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `ReferralCommission_userId_fkey` |
| 88 | `RefreshToken` | `adminId` | `AdminUser` | `id` | `CASCADE` | `CASCADE` | Cascade | `RefreshToken_adminId_fkey` |
| 89 | `RefreshToken` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `RefreshToken_userId_fkey` |
| 90 | `Refund` | `orderId` | `Order` | `id` | `RESTRICT` | `CASCADE` | (implicit) | `Refund_orderId_fkey` |
| 91 | `Registration` | `orderId` | `Order` | `id` | `SET NULL` | `CASCADE` | (implicit) | `Registration_orderId_fkey` |
| 92 | `Registration` | `tournamentId` | `Tournament` | `id` | `RESTRICT` | `CASCADE` | (implicit) | `Registration_tournamentId_fkey` |
| 93 | `Registration` | `userId` | `User` | `id` | `RESTRICT` | `CASCADE` | (implicit) | `Registration_userId_fkey` |
| 94 | `ResultEntry` | `versionId` | `ResultVersion` | `id` | `CASCADE` | `CASCADE` | Cascade | `ResultEntry_versionId_fkey` |
| 95 | `ResultVersion` | `tournamentId` | `Tournament` | `id` | `RESTRICT` | `CASCADE` | (implicit) | `ResultVersion_tournamentId_fkey` |
| 96 | `SeriesBookmark` | `seriesId` | `TestSeries` | `id` | `CASCADE` | `CASCADE` | Cascade | `SeriesBookmark_seriesId_fkey` |
| 97 | `SeriesBookmark` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `SeriesBookmark_userId_fkey` |
| 98 | `SeriesReview` | `seriesId` | `TestSeries` | `id` | `CASCADE` | `CASCADE` | Cascade | `SeriesReview_seriesId_fkey` |
| 99 | `SeriesReview` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `SeriesReview_userId_fkey` |
| 100 | `SeriesTest` | `seriesId` | `TestSeries` | `id` | `CASCADE` | `CASCADE` | Cascade | `SeriesTest_seriesId_fkey` |
| 101 | `SeriesTest` | `testId` | `Test` | `id` | `RESTRICT` | `CASCADE` | (implicit) | `SeriesTest_testId_fkey` |
| 102 | `SeriesView` | `seriesId` | `TestSeries` | `id` | `CASCADE` | `CASCADE` | Cascade | `SeriesView_seriesId_fkey` |
| 103 | `SeriesView` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `SeriesView_userId_fkey` |
| 104 | `StoreCollectionItem` | `collectionId` | `StoreCollection` | `id` | `CASCADE` | `CASCADE` | Cascade | `StoreCollectionItem_collectionId_fkey` |
| 105 | `StoreCollectionItem` | `seriesId` | `TestSeries` | `id` | `CASCADE` | `CASCADE` | Cascade | `StoreCollectionItem_seriesId_fkey` |
| 106 | `StoreDiscountEvent` | `examId` | `Exam` | `id` | `SET NULL` | `CASCADE` | SetNull | `StoreDiscountEvent_examId_fkey` |
| 107 | `StoreDiscountEventItem` | `eventId` | `StoreDiscountEvent` | `id` | `CASCADE` | `CASCADE` | Cascade | `StoreDiscountEventItem_eventId_fkey` |
| 108 | `StoreDiscountEventItem` | `seriesId` | `TestSeries` | `id` | `CASCADE` | `CASCADE` | Cascade | `StoreDiscountEventItem_seriesId_fkey` |
| 109 | `Subtopic` | `topicId` | `Topic` | `id` | `CASCADE` | `CASCADE` | Cascade | `Subtopic_topicId_fkey` |
| 110 | `SupportTicket` | `userId` | `User` | `id` | `RESTRICT` | `CASCADE` | (implicit) | `SupportTicket_userId_fkey` |
| 111 | `Test` | `examId` | `Exam` | `id` | `SET NULL` | `CASCADE` | (implicit) | `Test_examId_fkey` |
| 112 | `TestQuestion` | `questionId` | `Question` | `id` | `RESTRICT` | `CASCADE` | (implicit) | `TestQuestion_questionId_fkey` |
| 113 | `TestQuestion` | `sectionId` | `TestSection` | `id` | `CASCADE` | `CASCADE` | Cascade | `TestQuestion_sectionId_fkey` |
| 114 | `TestQuestion` | `testId` | `Test` | `id` | `CASCADE` | `CASCADE` | Cascade | `TestQuestion_testId_fkey` |
| 115 | `TestSection` | `testId` | `Test` | `id` | `CASCADE` | `CASCADE` | Cascade | `TestSection_testId_fkey` |
| 116 | `TestSeries` | `examId` | `Exam` | `id` | `SET NULL` | `CASCADE` | (implicit) | `TestSeries_examId_fkey` |
| 117 | `TicketMessage` | `ticketId` | `SupportTicket` | `id` | `CASCADE` | `CASCADE` | Cascade | `TicketMessage_ticketId_fkey` |
| 118 | `Topic` | `chapterId` | `Chapter` | `id` | `SET NULL` | `CASCADE` | SetNull | `Topic_chapterId_fkey` |
| 119 | `Topic` | `subjectId` | `Subject` | `id` | `CASCADE` | `CASCADE` | Cascade | `Topic_subjectId_fkey` |
| 120 | `Tournament` | `examId` | `Exam` | `id` | `SET NULL` | `CASCADE` | (implicit) | `Tournament_examId_fkey` |
| 121 | `Tournament` | `subjectId` | `Subject` | `id` | `SET NULL` | `CASCADE` | (implicit) | `Tournament_subjectId_fkey` |
| 122 | `Tournament` | `testId` | `Test` | `id` | `SET NULL` | `CASCADE` | (implicit) | `Tournament_testId_fkey` |
| 123 | `TournamentRuleChange` | `tournamentId` | `Tournament` | `id` | `CASCADE` | `CASCADE` | Cascade | `TournamentRuleChange_tournamentId_fkey` |
| 124 | `User` | `referredById` | `User` | `id` | `SET NULL` | `CASCADE` | SetNull | `User_referredById_fkey` |
| 125 | `UserElementStat` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `UserElementStat_userId_fkey` |
| 126 | `UserExam` | `examId` | `Exam` | `id` | `CASCADE` | `CASCADE` | Cascade | `UserExam_examId_fkey` |
| 127 | `UserExam` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `UserExam_userId_fkey` |
| 128 | `UserPsychologyProfile` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `UserPsychologyProfile_userId_fkey` |
| 129 | `UserQuestionBookmark` | `questionId` | `Question` | `id` | `CASCADE` | `CASCADE` | Cascade | `UserQuestionBookmark_questionId_fkey` |
| 130 | `UserQuestionBookmark` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `UserQuestionBookmark_userId_fkey` |
| 131 | `UserRouteStat` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `UserRouteStat_userId_fkey` |
| 132 | `UserTelemetryEvent` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `UserTelemetryEvent_userId_fkey` |
| 133 | `UserTopicMastery` | `chapterId` | `Chapter` | `id` | `SET NULL` | `CASCADE` | SetNull | `UserTopicMastery_chapterId_fkey` |
| 134 | `UserTopicMastery` | `examId` | `Exam` | `id` | `SET NULL` | `CASCADE` | SetNull | `UserTopicMastery_examId_fkey` |
| 135 | `UserTopicMastery` | `subjectId` | `Subject` | `id` | `CASCADE` | `CASCADE` | Cascade | `UserTopicMastery_subjectId_fkey` |
| 136 | `UserTopicMastery` | `subtopicId` | `Subtopic` | `id` | `SET NULL` | `CASCADE` | SetNull | `UserTopicMastery_subtopicId_fkey` |
| 137 | `UserTopicMastery` | `topicId` | `Topic` | `id` | `SET NULL` | `CASCADE` | SetNull | `UserTopicMastery_topicId_fkey` |
| 138 | `UserTopicMastery` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `UserTopicMastery_userId_fkey` |
| 139 | `VisitorSession` | `userId` | `User` | `id` | `SET NULL` | `CASCADE` | SetNull | `VisitorSession_userId_fkey` |
| 140 | `VoucherCode` | `rewardId` | `RewardItem` | `id` | `CASCADE` | `CASCADE` | Cascade | `VoucherCode_rewardId_fkey` |
| 141 | `Wallet` | `userId` | `User` | `id` | `RESTRICT` | `CASCADE` | (implicit) | `Wallet_userId_fkey` |
| 142 | `WalletTxn` | `userId` | `User` | `id` | `RESTRICT` | `CASCADE` | (implicit) | `WalletTxn_userId_fkey` |
| 143 | `XpEvent` | `userId` | `User` | `id` | `CASCADE` | `CASCADE` | Cascade | `XpEvent_userId_fkey` |

---

## 7. Verification Status & Known Limitations

- **Foreign Key Catalog:** `IMPLEMENTED_AND_RUNTIME_VERIFIED` (**Confidence: HIGH**) — All 143 constraints verified directly against `pg_constraint` (`contype = 'f'`) and `schema.prisma`.
- **Unconstrained References (`DB-006`):** `PARTIALLY_IMPLEMENTED` (**Confidence: HIGH**) — Over 40 relational ID columns rely purely on application checks without DB FKs.
- **Enterprise Table Isolation:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**) — 22 of 24 enterprise tables have zero DB FKs (`PostMortem -> Incident` is the sole exception).

---

## 8. Related Documents

- [ENTITY-RELATIONSHIP-DIAGRAMS.md](./ENTITY-RELATIONSHIP-DIAGRAMS.md)
- [DATA-INTEGRITY.md](./DATA-INTEGRITY.md)
- [INDEXES-AND-CONSTRAINTS.md](./INDEXES-AND-CONSTRAINTS.md)
- [COMPLETE-DATA-DICTIONARY.md](./COMPLETE-DATA-DICTIONARY.md)
