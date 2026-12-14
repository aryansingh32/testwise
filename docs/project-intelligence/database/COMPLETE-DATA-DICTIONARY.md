# Complete Data Dictionary — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + project-intelligence docs: modified `apps/api/prisma/schema.prisma`, `apps/api/src/*`, `apps/admin/src/*`, `packages/shared/src/*`, `package.json`; untracked `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/`, `apps/api/scripts/questions-cli.ts`, `apps/api/src/practice/`, `data/question-bank-v5/`, `docs/question-bank/`, `docs/project-intelligence/`, `scripts/question-data/`)

---

## 1. Scope & Investigation Methodology

This master data dictionary documents **every single enum (`67`)**, **every single model/table (`128`)**, and **every single field/column (`1,860` total: `1,574` PostgreSQL scalar/enum columns + `286` Prisma relation fields)** in Testwise. Every row was parsed directly from `apps/api/prisma/schema.prisma` (lines 1–3,217) and cross-verified 1:1 against live PostgreSQL `information_schema.columns`, `pg_type`/`pg_enum`, `pg_constraint`, and `pg_index` on `postgresql://testwise:testwise@localhost:5433/testwise`.

For domain-specific behavioral narratives, ER context, and runtime CRUD lifecycles, consult the four domain slices under `models/`:
- [MODELS-IDENTITY-AND-SOCIAL.md](./models/MODELS-IDENTITY-AND-SOCIAL.md) (15 enums, 27 models)
- [MODELS-QUESTION-BANK-AND-LEARNING.md](./models/MODELS-QUESTION-BANK-AND-LEARNING.md) (19 enums, 24 models)
- [MODELS-COMPETITIONS-AND-PROCTORING.md](./models/MODELS-COMPETITIONS-AND-PROCTORING.md) (21 enums, 22 models)
- [MODELS-ECONOMY-ADMIN-AND-PET.md](./models/MODELS-ECONOMY-ADMIN-AND-PET.md) (12 enums, 55 models)

---

## 2. Source Files Inspected

| Source | Lines / Rows | Inspected Range | Purpose |
|---|---|---|---|
| `apps/api/prisma/schema.prisma` | 3,217 lines | 1–3,217 (full) | Canonical Prisma models, enums, types, defaults, indexes |
| `apps/api/prisma/migrations/*/migration.sql` | 3,848 lines | All 30 files (full) | Triggers, CHECKs, GIN FTS, enum value ordering, array nullability |
| Local PostgreSQL `information_schema.columns` | 1,574 columns | Full catalog | Live `data_type`, `udt_name`, `is_nullable`, `column_default` |
| Local PostgreSQL `pg_enum` + `pg_constraint` + `pg_index` | 67 / 148 / 389 | Full catalog | Enum order, FKs/CHECKs, PK/unique/secondary indexes |

---

## 3. Summary & Known Schema-vs-Postgres Parity Notes

- **Total Enums:** **67** (`BannerLinkType` PG enum sort order differs from `schema.prisma` — see `DB-005`).
- **Total Models:** **128** (`125` actively referenced in `apps/api/src/`; **3** completely unused: `NotificationChannel`, `PaymentProvider`, `DataSubjectRequest` — see `DB-001`).
- **Nullability Column Legend (`Nullable (Schema / PG)`):**
  - `NO` / `YES`: Agrees between Prisma and Postgres.
  - `NO (Schema) / YES (PG)`: **14 array (`String[]`) columns** declared non-nullable in `schema.prisma` are physically nullable (`is_nullable = 'YES'`) in PostgreSQL (`Question.correctLabels`, `Question.tags`, `QuestionStaging.reasons`, `PracticeSession.questionIds`, `PracticeAnswer.selectedLabels`, `AttemptAnswer.selectedLabels`, `PushOutbox.userIds`, `DuelAnswer.selectedLabels`, `RewardItem.variants`, `Incident.affectedServices`, `Runbook.triggerConditions`, `PostMortem.contributingFactors`, `MaintenanceWindow.affectedServices`, `PaymentProvider.capabilities`).
- **Trigger/CHECK/FTS Notes:** 5 `forbid_mutation()` triggers, 5 `CHECK` constraints, and `Question_textEn_fts_idx` exist in Postgres via migrations and are documented in [INDEXES-AND-CONSTRAINTS.md](./INDEXES-AND-CONSTRAINTS.md).

---

## 4. Complete Enum Reference (67 Enums)

| Enum Name | Schema Lines | Values |
|---|---|---|
| `Language` | `schema.prisma:12-15` | `EN`, `HI` |
| `Audience` | `schema.prisma:17-20` | `SCHOOL`, `EXAM` |
| `AuthProvider` | `schema.prisma:22-26` | `PASSWORD`, `GOOGLE`, `PHONE` |
| `UserStatus` | `schema.prisma:28-31` | `ACTIVE`, `SUSPENDED` |
| `TokenOwner` | `schema.prisma:122-125` | `USER`, `ADMIN` |
| `AdminRole` | `schema.prisma:146-156` | `SUPER_ADMIN`, `OPERATIONS`, `CONTENT`, `FINANCE`, `FRAUD`, `SUPPORT`, `SECURITY`, `INCIDENT_COMMANDER`, `DATA_OFFICER` |
| `ExamCategory` | `schema.prisma:174-177` | `SCHOOL`, `COMPETITIVE` |
| `SyllabusNodeType` | `schema.prisma:307-312` | `SUBJECT`, `CHAPTER`, `TOPIC`, `SUBTOPIC` |
| `QuestionType` | `schema.prisma:346-350` | `MCQ_SINGLE`, `MCQ_MULTI`, `NUMERIC` |
| `Difficulty` | `schema.prisma:352-356` | `EASY`, `MEDIUM`, `HARD` |
| `QuestionStatus` | `schema.prisma:358-364` | `DRAFT`, `IN_REVIEW`, `APPROVED`, `REJECTED`, `RETIRED` |
| `ClassificationMethod` | `schema.prisma:366-371` | `SOURCE_METADATA`, `RULE`, `AI`, `HUMAN` |
| `ClassificationStatus` | `schema.prisma:373-377` | `PENDING`, `VERIFIED`, `REJECTED` |
| `AssetKind` | `schema.prisma:379-384` | `QUESTION`, `SOLUTION`, `OPTION`, `PASSAGE` |
| `AssetStatus` | `schema.prisma:386-390` | `VERIFIED`, `PENDING`, `FAILED` |
| `TranslationStatus` | `schema.prisma:392-399` | `MISSING`, `AI_DRAFT`, `IN_REVIEW`, `REVIEWED`, `APPROVED`, `REJECTED` |
| `LicenceStatus` | `schema.prisma:401-407` | `UNVERIFIED`, `PENDING_REVIEW`, `CLEARED`, `RESTRICTED`, `OWNED` |
| `ImportJobStatus` | `schema.prisma:409-419` | `PENDING`, `STAGING`, `VALIDATING`, `CLASSIFYING`, `IMPORTING`, `COMPLETED`, `FAILED`, `PAUSED`, `ROLLED_BACK` |
| `PracticeMode` | `schema.prisma:421-431` | `LEARN`, `PRACTICE`, `EXAM`, `SPEED`, `PYQ`, `ADAPTIVE`, `MISTAKE`, `REVISION`, `CUSTOM` |
| `PracticeSessionStatus` | `schema.prisma:433-437` | `IN_PROGRESS`, `COMPLETED`, `ABANDONED` |
| `MasteryLevel` | `schema.prisma:439-445` | `NOT_STARTED`, `LEARNING`, `NEEDS_REVISION`, `PROFICIENT`, `MASTERED` |
| `MistakeCategory` | `schema.prisma:447-453` | `CONCEPTUAL`, `CALCULATION`, `MISREADING`, `GUESS`, `TIME_PRESSURE` |
| `QuestionRelationType` | `schema.prisma:455-460` | `SIMILAR`, `PREREQUISITE`, `SAME_CONCEPT_DIFFERENT_PATTERN`, `PROGRESSIVE` |
| `ErrorReportStatus` | `schema.prisma:462-467` | `OPEN`, `TRIAGED`, `FIXED`, `DISMISSED` |
| `ImportStatus` | `schema.prisma:767-771` | `VALIDATED`, `IMPORTED`, `ROLLED_BACK` |
| `TournamentStatus` | `schema.prisma:958-969` | `DRAFT`, `SCHEDULED`, `REG_OPEN`, `REG_CLOSED`, `LIVE`, `IN_REVIEW`, `FINAL`, `REWARDS_APPROVED`, `CLOSED`, `CANCELLED` |
| `TournamentFormat` | `schema.prisma:971-976` | `MASS`, `KNOCKOUT`, `LEAGUE`, `DUEL` |
| `EntryMode` | `schema.prisma:978-981` | `FREE`, `PAID` |
| `RewardType` | `schema.prisma:983-990` | `NONE`, `CASH`, `VOUCHER`, `SCHOLARSHIP`, `MERCHANDISE`, `MIXED` |
| `FundingSource` | `schema.prisma:992-996` | `PLATFORM`, `SPONSOR`, `ENTRY_FEES` |
| `RegistrationStatus` | `schema.prisma:1068-1073` | `PENDING_PAYMENT`, `CONFIRMED`, `WAITLISTED`, `CANCELLED` |
| `BannerLinkType` | `schema.prisma:1097-1103` | `NONE`, `TOURNAMENT`, `EXAM`, `SERIES`, `URL` *(PG order: `NONE`, `TOURNAMENT`, `EXAM`, `URL`, `SERIES`)* |
| `BannerPlacement` | `schema.prisma:1105-1110` | `HOME_CAROUSEL`, `EVENT_AD`, `HERO_CAROUSEL`, `STORE_CAROUSEL` |
| `ActorType` | `schema.prisma:1167-1171` | `ADMIN`, `USER`, `SYSTEM` |
| `TestStatus` | `schema.prisma:1193-1197` | `DRAFT`, `PUBLISHED`, `ARCHIVED` |
| `TestKind` | `schema.prisma:1199-1205` | `MOCK`, `SECTIONAL`, `PRACTICE`, `PREVIOUS_YEAR`, `TOURNAMENT` |
| `AnswerKeyPolicy` | `schema.prisma:1207-1212` | `ON_SUBMIT`, `AFTER_WINDOW`, `AFTER_FINAL`, `NEVER` |
| `AttemptStatus` | `schema.prisma:1271-1275` | `IN_PROGRESS`, `SUBMITTED`, `AUTO_SUBMITTED` |
| `SeriesStatus` | `schema.prisma:1363-1367` | `DRAFT`, `PUBLISHED`, `ARCHIVED` |
| `EnrollmentSource` | `schema.prisma:1553-1557` | `PURCHASE`, `FREE`, `ADMIN_GRANT` |
| `OrderKind` | `schema.prisma:1594-1598` | `TOURNAMENT_ENTRY`, `SERIES_PURCHASE`, `COIN_TOPUP` |
| `OrderStatus` | `schema.prisma:1600-1607` | `CREATED`, `PAID`, `FAILED`, `CANCELLED`, `REFUND_PENDING`, `REFUNDED` |
| `RefundStatus` | `schema.prisma:1662-1668` | `REQUESTED`, `APPROVED`, `REJECTED`, `PROCESSED`, `FAILED` |
| `ResultStatus` | `schema.prisma:1709-1713` | `PROVISIONAL`, `FINAL`, `SUPERSEDED` |
| `RewardStatus` | `schema.prisma:1731-1737` | `NONE`, `ELIGIBLE`, `APPROVED`, `PAID`, `WITHHELD` |
| `TicketStatus` | `schema.prisma:1835-1839` | `OPEN`, `ANSWERED`, `CLOSED` |
| `TicketCategory` | `schema.prisma:1841-1848` | `GENERAL`, `PAYMENT`, `RESULT_APPEAL`, `TECHNICAL`, `ACCOUNT`, `DATA_DELETION` |
| `PushProvider` | `schema.prisma:1881-1884` | `FCM`, `APNS` |
| `OutboxStatus` | `schema.prisma:1929-1934` | `PENDING`, `PROCESSING`, `DONE`, `FAILED` |
| `DeliveryStatus` | `schema.prisma:1961-1966` | `SENT`, `FAILED`, `INVALID_TOKEN`, `SKIPPED` |
| `CampaignStatus` | `schema.prisma:1985-1991` | `SCHEDULED`, `SENDING`, `SENT`, `CANCELLED`, `FAILED` |
| `DuelStatus` | `schema.prisma:2044-2050` | `WAITING`, `ACTIVE`, `FINISHED`, `CANCELLED`, `ABANDONED` |
| `DuelMode` | `schema.prisma:2052-2056` | `RANKED`, `FRIEND`, `PAID` |
| `WalletTxnType` | `schema.prisma:2128-2144` | `TOPUP`, `TOPUP_REFUND`, `EARN_PRIZE`, `EARN_DUEL`, `ADMIN_CREDIT`, `ADMIN_DEBIT`, `REDEEM_HOLD`, `REDEEM_RELEASE`, `REDEEM_SETTLE`, `DUEL_ENTRY`, `DUEL_REFUND`, `DUEL_PRIZE`, `GAME_REWARD`, `SPEND`, `SPEND_REFUND` |
| `RewardKind` | `schema.prisma:2185-2190` | `MERCH`, `VOUCHER`, `UPI_CASH`, `OTHER` |
| `RedemptionStatus` | `schema.prisma:2239-2246` | `PENDING`, `APPROVED`, `FULFILLED`, `REJECTED`, `CANCELLED`, `FAILED` |
| `ProctorMode` | `schema.prisma:2283-2288` | `OFF`, `BASIC`, `AI`, `LIVE` |
| `ProctorSessionStatus` | `schema.prisma:2290-2294` | `ACTIVE`, `ENDED`, `TERMINATED` |
| `FlagSeverity` | `schema.prisma:2296-2301` | `LOW`, `MEDIUM`, `HIGH`, `CRITICAL` |
| `FlagStatus` | `schema.prisma:2303-2307` | `OPEN`, `CONFIRMED`, `DISMISSED` |
| `ProctorActionType` | `schema.prisma:2387-2399` | `WARN`, `TERMINATE`, `BLOCK`, `LIVE_VIEW`, `LIVE_END`, `FLAG_CONFIRMED`, `FLAG_DISMISSED`, `NOTE`, `DISQUALIFY`, `DEVICE_BAN`, `REINSTATE` |
| `DuelOfferStatus` | `schema.prisma:2462-2467` | `DRAFT`, `LIVE`, `PAUSED`, `CLOSED` |
| `DuelRoomStatus` | `schema.prisma:2469-2476` | `OPEN`, `WAITING`, `MATCHED`, `ACTIVE`, `FINISHED`, `CANCELLED` |
| `IncidentSeverity` | `schema.prisma:2671-2676` | `SEV1`, `SEV2`, `SEV3`, `SEV4` |
| `IncidentStatus` | `schema.prisma:2678-2684` | `open`, `investigating`, `mitigating`, `resolved`, `closed` |
| `IncidentType` | `schema.prisma:2686-2694` | `outage`, `degradation`, `security`, `data`, `performance`, `payment`, `fraud` |
| `IncidentSource` | `schema.prisma:2696-2702` | `alert`, `manual`, `monitoring`, `user_report`, `external` |

---

## 5. Complete Model & Column Reference (128 Models, 1,860 Fields)

### `User` (`schema.prisma:33-111`)

- **Primary Key:** `User_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([createdAt])`, `@@index([xp(sort: Desc), createdAt])`, `@@index([referralCode])`, `@@index([referredById])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `email` | `String?` | `text` | YES | — | UNIQUE |
| `passwordHash` | `String?` | `text` | YES | — | — |
| `firebaseUid` | `String?` | `text` | YES | — | UNIQUE |
| `phone` | `String?` | `text` | YES | — | UNIQUE |
| `authProvider` | `AuthProvider` | `AuthProvider` | NO | `PASSWORD` | — |
| `displayName` | `String` | `text` | NO | — | — |
| `avatarUrl` | `String?` | `text` | YES | — | — |
| `language` | `Language` | `Language` | NO | `EN` | — |
| `audience` | `Audience?` | `Audience` | YES | — | — |
| `classLevel` | `Int?` | `int4` | YES | — | — |
| `targetYear` | `Int?` | `int4` | YES | — | — |
| `dailyGoalQuestions` | `Int` | `int4` | NO | `25` | — |
| `board` | `String?` | `text` | YES | — | — |
| `dateOfBirth` | `DateTime?` | `date` | YES | — | `@db.Date` |
| `guardianConsent` | `Boolean` | `bool` | NO | `false` | — |
| `status` | `UserStatus` | `UserStatus` | NO | `ACTIVE` | — |
| `onboardedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `lastActiveOn` | `DateTime?` | `date` | YES | — | `@db.Date` |
| `streakDays` | `Int` | `int4` | NO | `0` | — |
| `xp` | `Int` | `int4` | NO | `0` | — |
| `duelRating` | `Int` | `int4` | NO | `1200` | — |
| `duelWins` | `Int` | `int4` | NO | `0` | — |
| `duelLosses` | `Int` | `int4` | NO | `0` | — |
| `duelDraws` | `Int` | `int4` | NO | `0` | — |
| `duelStreak` | `Int` | `int4` | NO | `0` | — |
| `totalActiveMs` | `BigInt` | `int8` | NO | `0` | — |
| `deletedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `petPreference` *(rel)* | `PetPreference?` | *(virtual)* | — | — | `relation` |
| `petState` *(rel)* | `PetState?` | *(virtual)* | — | — | `relation` |
| `petTutorialHistory` *(rel)* | `PetTutorialHistory[]` | *(virtual)* | — | — | `relation` |
| `petEvents` *(rel)* | `PetEvent[]` | *(virtual)* | — | — | `relation` |
| `petDeliveries` *(rel)* | `PetDelivery[]` | *(virtual)* | — | — | `relation` |
| `petAttributions` *(rel)* | `PetAttribution[]` | *(virtual)* | — | — | `relation` |
| `petExperimentAssignments` *(rel)* | `PetExperimentAssignment[]` | *(virtual)* | — | — | `relation` |
| `exams` *(rel)* | `UserExam[]` | *(virtual)* | — | — | `relation` |
| `refreshTokens` *(rel)* | `RefreshToken[]` | *(virtual)* | — | — | `relation` |
| `registrations` *(rel)* | `Registration[]` | *(virtual)* | — | — | `relation` |
| `attempts` *(rel)* | `Attempt[]` | *(virtual)* | — | — | `relation` |
| `orders` *(rel)* | `Order[]` | *(virtual)* | — | — | `relation` |
| `enrollments` *(rel)* | `Enrollment[]` | *(virtual)* | — | — | `relation` |
| `tickets` *(rel)* | `SupportTicket[]` | *(virtual)* | — | — | `relation` |
| `notifications` *(rel)* | `NotificationRead[]` | *(virtual)* | — | — | `relation` |
| `xpEvents` *(rel)* | `XpEvent[]` | *(virtual)* | — | — | `relation` |
| `devices` *(rel)* | `PushDevice[]` | *(virtual)* | — | — | `relation` |
| `notificationSettings` *(rel)* | `NotificationSetting[]` | *(virtual)* | — | — | `relation` |
| `wallet` *(rel)* | `Wallet?` | *(virtual)* | — | — | `relation` |
| `walletTxns` *(rel)* | `WalletTxn[]` | *(virtual)* | — | — | `relation` |
| `redemptions` *(rel)* | `Redemption[]` | *(virtual)* | — | — | `relation` |
| `proctorSessions` *(rel)* | `ProctorSession[]` | *(virtual)* | — | — | `relation` |
| `attestedKeys` *(rel)* | `AttestedKey[]` | *(virtual)* | — | — | `relation` |
| `referralCode` | `String?` | `text` | YES | — | UNIQUE |
| `referredById` | `String?` | `text` | YES | — | FK -> `User.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `referredBy` *(rel)* | `User?` | *(virtual)* | — | — | `@relation("UserReferrals", fields: [referredById], references: [id], onDelete: SetNull)` |
| `referrals` *(rel)* | `User[]` | *(virtual)* | — | — | `@relation("UserReferrals")` |
| `referralCommissions` *(rel)* | `ReferralCommission[]` | *(virtual)* | — | — | `relation` |
| `visitorSessions` *(rel)* | `VisitorSession[]` | *(virtual)* | — | — | `relation` |
| `telemetryEvents` *(rel)* | `UserTelemetryEvent[]` | *(virtual)* | — | — | `relation` |
| `routeStats` *(rel)* | `UserRouteStat[]` | *(virtual)* | — | — | `relation` |
| `elementStats` *(rel)* | `UserElementStat[]` | *(virtual)* | — | — | `relation` |
| `psychologyProfile` *(rel)* | `UserPsychologyProfile?` | *(virtual)* | — | — | `relation` |
| `seriesReviews` *(rel)* | `SeriesReview[]` | *(virtual)* | — | — | `relation` |
| `seriesBookmarks` *(rel)* | `SeriesBookmark[]` | *(virtual)* | — | — | `relation` |
| `seriesViews` *(rel)* | `SeriesView[]` | *(virtual)* | — | — | `relation` |
| `topicMasteries` *(rel)* | `UserTopicMastery[]` | *(virtual)* | — | — | `relation` |
| `practiceSessions` *(rel)* | `PracticeSession[]` | *(virtual)* | — | — | `relation` |
| `practiceAnswers` *(rel)* | `PracticeAnswer[]` | *(virtual)* | — | — | `relation` |
| `questionBookmarks` *(rel)* | `UserQuestionBookmark[]` | *(virtual)* | — | — | `relation` |
| `questionErrorReports` *(rel)* | `QuestionErrorReport[]` | *(virtual)* | — | — | `relation` |

### `UserExam` (`schema.prisma:113-120`)

- **Primary Key:** `UserExam_pkey` (`("userId", "examId")`)
- **Schema Block Attributes:** `@@id([userId, examId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `examId` | `String` | `text` | NO | — | FK -> `Exam.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `exam` *(rel)* | `Exam` | *(virtual)* | — | — | `@relation(fields: [examId], references: [id], onDelete: Cascade)` |

### `RefreshToken` (`schema.prisma:128-144`)

- **Primary Key:** `RefreshToken_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([userId])`, `@@index([adminId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `owner` | `TokenOwner` | `TokenOwner` | NO | — | — |
| `userId` | `String?` | `text` | YES | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `adminId` | `String?` | `text` | YES | — | FK -> `AdminUser.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `tokenHash` | `String` | `text` | NO | — | UNIQUE |
| `expiresAt` | `DateTime` | `timestamp` | NO | — | — |
| `revokedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `replacedBy` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `user` *(rel)* | `User?` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `admin` *(rel)* | `AdminUser?` | *(virtual)* | — | — | `@relation(fields: [adminId], references: [id], onDelete: Cascade)` |

### `AdminUser` (`schema.prisma:158-170`)

- **Primary Key:** `AdminUser_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `email` | `String` | `text` | NO | — | UNIQUE |
| `name` | `String` | `text` | NO | — | — |
| `passwordHash` | `String` | `text` | NO | — | — |
| `role` | `AdminRole` | `AdminRole` | NO | — | — |
| `active` | `Boolean` | `bool` | NO | `true` | — |
| `lastLoginAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `refreshTokens` *(rel)* | `RefreshToken[]` | *(virtual)* | — | — | `relation` |

### `Exam` (`schema.prisma:179-203`)

- **Primary Key:** `Exam_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `slug` | `String` | `text` | NO | — | UNIQUE |
| `nameEn` | `String` | `text` | NO | — | — |
| `nameHi` | `String?` | `text` | YES | — | — |
| `category` | `ExamCategory` | `ExamCategory` | NO | — | — |
| `icon` | `String` | `text` | NO | `"book"` | — |
| `color` | `String` | `text` | NO | `"#F59E0B"` | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `active` | `Boolean` | `bool` | NO | `true` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `users` *(rel)* | `UserExam[]` | *(virtual)* | — | — | `relation` |
| `questions` *(rel)* | `Question[]` | *(virtual)* | — | — | `relation` |
| `tournaments` *(rel)* | `Tournament[]` | *(virtual)* | — | — | `relation` |
| `tests` *(rel)* | `Test[]` | *(virtual)* | — | — | `relation` |
| `series` *(rel)* | `TestSeries[]` | *(virtual)* | — | — | `relation` |
| `discountEvents` *(rel)* | `StoreDiscountEvent[]` | *(virtual)* | — | — | `relation` |
| `examSubjects` *(rel)* | `ExamSubject[]` | *(virtual)* | — | — | `relation` |
| `syllabusNodes` *(rel)* | `ExamSyllabusNode[]` | *(virtual)* | — | — | `relation` |
| `classifications` *(rel)* | `QuestionClassification[]` | *(virtual)* | — | — | `relation` |
| `topicMasteries` *(rel)* | `UserTopicMastery[]` | *(virtual)* | — | — | `relation` |
| `practiceSessions` *(rel)* | `PracticeSession[]` | *(virtual)* | — | — | `relation` |

### `Subject` (`schema.prisma:205-222`)

- **Primary Key:** `Subject_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `slug` | `String` | `text` | NO | — | UNIQUE |
| `nameEn` | `String` | `text` | NO | — | — |
| `nameHi` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `topics` *(rel)* | `Topic[]` | *(virtual)* | — | — | `relation` |
| `chapters` *(rel)* | `Chapter[]` | *(virtual)* | — | — | `relation` |
| `questions` *(rel)* | `Question[]` | *(virtual)* | — | — | `relation` |
| `tournaments` *(rel)* | `Tournament[]` | *(virtual)* | — | — | `relation` |
| `examSubjects` *(rel)* | `ExamSubject[]` | *(virtual)* | — | — | `relation` |
| `syllabusNodes` *(rel)* | `ExamSyllabusNode[]` | *(virtual)* | — | — | `relation` |
| `passages` *(rel)* | `QuestionPassage[]` | *(virtual)* | — | — | `relation` |
| `classifications` *(rel)* | `QuestionClassification[]` | *(virtual)* | — | — | `relation` |
| `topicMasteries` *(rel)* | `UserTopicMastery[]` | *(virtual)* | — | — | `relation` |
| `practiceSessions` *(rel)* | `PracticeSession[]` | *(virtual)* | — | — | `relation` |

### `ExamSubject` (`schema.prisma:224-239`)

- **Primary Key:** `ExamSubject_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([examId, subjectId])`, `@@index([examId, sortOrder])`, `@@index([subjectId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `examId` | `String` | `text` | NO | — | FK -> `Exam.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `subjectId` | `String` | `text` | NO | — | FK -> `Subject.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `displayNameEn` | `String?` | `text` | YES | — | — |
| `displayNameHi` | `String?` | `text` | YES | — | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `active` | `Boolean` | `bool` | NO | `true` | — |
| `exam` *(rel)* | `Exam` | *(virtual)* | — | — | `@relation(fields: [examId], references: [id], onDelete: Cascade)` |
| `subject` *(rel)* | `Subject` | *(virtual)* | — | — | `@relation(fields: [subjectId], references: [id], onDelete: Cascade)` |

### `Chapter` (`schema.prisma:241-262`)

- **Primary Key:** `Chapter_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([subjectId, slug])`, `@@index([subjectId, sortOrder])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `subjectId` | `String` | `text` | NO | — | FK -> `Subject.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `slug` | `String` | `text` | NO | — | — |
| `nameEn` | `String` | `text` | NO | — | — |
| `nameHi` | `String?` | `text` | YES | — | — |
| `description` | `String?` | `text` | YES | — | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `subject` *(rel)* | `Subject` | *(virtual)* | — | — | `@relation(fields: [subjectId], references: [id], onDelete: Cascade)` |
| `topics` *(rel)* | `Topic[]` | *(virtual)* | — | — | `relation` |
| `questions` *(rel)* | `Question[]` | *(virtual)* | — | — | `relation` |
| `syllabusNodes` *(rel)* | `ExamSyllabusNode[]` | *(virtual)* | — | — | `relation` |
| `classifications` *(rel)* | `QuestionClassification[]` | *(virtual)* | — | — | `relation` |
| `topicMasteries` *(rel)* | `UserTopicMastery[]` | *(virtual)* | — | — | `relation` |
| `practiceSessions` *(rel)* | `PracticeSession[]` | *(virtual)* | — | — | `relation` |

### `Topic` (`schema.prisma:264-285`)

- **Primary Key:** `Topic_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([subjectId, slug])`, `@@index([chapterId, sortOrder])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `subjectId` | `String` | `text` | NO | — | FK -> `Subject.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `chapterId` | `String?` | `text` | YES | — | FK -> `Chapter.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `slug` | `String` | `text` | NO | — | — |
| `nameEn` | `String` | `text` | NO | — | — |
| `nameHi` | `String?` | `text` | YES | — | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `subject` *(rel)* | `Subject` | *(virtual)* | — | — | `@relation(fields: [subjectId], references: [id], onDelete: Cascade)` |
| `chapter` *(rel)* | `Chapter?` | *(virtual)* | — | — | `@relation(fields: [chapterId], references: [id], onDelete: SetNull)` |
| `subtopics` *(rel)* | `Subtopic[]` | *(virtual)* | — | — | `relation` |
| `questions` *(rel)* | `Question[]` | *(virtual)* | — | — | `relation` |
| `syllabusNodes` *(rel)* | `ExamSyllabusNode[]` | *(virtual)* | — | — | `relation` |
| `classifications` *(rel)* | `QuestionClassification[]` | *(virtual)* | — | — | `relation` |
| `topicMasteries` *(rel)* | `UserTopicMastery[]` | *(virtual)* | — | — | `relation` |
| `practiceSessions` *(rel)* | `PracticeSession[]` | *(virtual)* | — | — | `relation` |

### `Subtopic` (`schema.prisma:287-305`)

- **Primary Key:** `Subtopic_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([topicId, slug])`, `@@index([topicId, sortOrder])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `topicId` | `String` | `text` | NO | — | FK -> `Topic.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `slug` | `String` | `text` | NO | — | — |
| `nameEn` | `String` | `text` | NO | — | — |
| `nameHi` | `String?` | `text` | YES | — | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `topic` *(rel)* | `Topic` | *(virtual)* | — | — | `@relation(fields: [topicId], references: [id], onDelete: Cascade)` |
| `questions` *(rel)* | `Question[]` | *(virtual)* | — | — | `relation` |
| `syllabusNodes` *(rel)* | `ExamSyllabusNode[]` | *(virtual)* | — | — | `relation` |
| `classifications` *(rel)* | `QuestionClassification[]` | *(virtual)* | — | — | `relation` |
| `topicMasteries` *(rel)* | `UserTopicMastery[]` | *(virtual)* | — | — | `relation` |
| `practiceSessions` *(rel)* | `PracticeSession[]` | *(virtual)* | — | — | `relation` |

### `ExamSyllabusNode` (`schema.prisma:314-342`)

- **Primary Key:** `ExamSyllabusNode_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([examId, parentId, sortOrder])`, `@@index([examId, nodeType, active])`, `@@index([subjectId, chapterId, topicId, subtopicId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `examId` | `String` | `text` | NO | — | FK -> `Exam.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `parentId` | `String?` | `text` | YES | — | FK -> `ExamSyllabusNode.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `nodeType` | `SyllabusNodeType` | `SyllabusNodeType` | NO | — | — |
| `subjectId` | `String?` | `text` | YES | — | FK -> `Subject.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `chapterId` | `String?` | `text` | YES | — | FK -> `Chapter.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `topicId` | `String?` | `text` | YES | — | FK -> `Topic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `subtopicId` | `String?` | `text` | YES | — | FK -> `Subtopic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `titleEn` | `String` | `text` | NO | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `officialCode` | `String?` | `text` | YES | — | — |
| `weightagePercent` | `Float?` | `float8` | YES | — | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `active` | `Boolean` | `bool` | NO | `true` | — |
| `exam` *(rel)* | `Exam` | *(virtual)* | — | — | `@relation(fields: [examId], references: [id], onDelete: Cascade)` |
| `parent` *(rel)* | `ExamSyllabusNode?` | *(virtual)* | — | — | `@relation("ExamSyllabusHierarchy", fields: [parentId], references: [id], onDelete: SetNull)` |
| `children` *(rel)* | `ExamSyllabusNode[]` | *(virtual)* | — | — | `@relation("ExamSyllabusHierarchy")` |
| `subject` *(rel)* | `Subject?` | *(virtual)* | — | — | `@relation(fields: [subjectId], references: [id], onDelete: SetNull)` |
| `chapter` *(rel)* | `Chapter?` | *(virtual)* | — | — | `@relation(fields: [chapterId], references: [id], onDelete: SetNull)` |
| `topic` *(rel)* | `Topic?` | *(virtual)* | — | — | `@relation(fields: [topicId], references: [id], onDelete: SetNull)` |
| `subtopic` *(rel)* | `Subtopic?` | *(virtual)* | — | — | `@relation(fields: [subtopicId], references: [id], onDelete: SetNull)` |
| `classifications` *(rel)* | `QuestionClassification[]` | *(virtual)* | — | — | `relation` |

### `QuestionPassage` (`schema.prisma:469-487`)

- **Primary Key:** `QuestionPassage_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([subjectId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `refId` | `String?` | `text` | YES | — | UNIQUE |
| `titleEn` | `String?` | `text` | YES | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `bodyEn` | `String` | `text` | NO | — | — |
| `bodyHi` | `String?` | `text` | YES | — | — |
| `contentBlocks` | `Json?` | `jsonb` | YES | — | — |
| `contentBlocksHi` | `Json?` | `jsonb` | YES | — | — |
| `subjectId` | `String?` | `text` | YES | — | FK -> `Subject.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `subject` *(rel)* | `Subject?` | *(virtual)* | — | — | `@relation(fields: [subjectId], references: [id], onDelete: SetNull)` |
| `questions` *(rel)* | `Question[]` | *(virtual)* | — | — | `relation` |
| `assets` *(rel)* | `QuestionAsset[]` | *(virtual)* | — | — | `relation` |

### `Question` (`schema.prisma:489-580`)

- **Primary Key:** `Question_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([status])`, `@@index([examId, subjectId, difficulty])`, `@@index([examId, subjectId, chapterId, topicId])`, `@@index([canonicalHash])`, `@@index([canonicalQuestionId])`, `@@index([subjectId, chapterId, topicId])`, `@@index([subjectId, chapterId, topicId, difficulty])`, `@@index([publishEligible, status])`, `@@index([importJobId])`, `@@index([passageId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `refId` | `String?` | `text` | YES | — | UNIQUE |
| `type` | `QuestionType` | `QuestionType` | NO | — | — |
| `difficulty` | `Difficulty` | `Difficulty` | NO | — | — |
| `status` | `QuestionStatus` | `QuestionStatus` | NO | `DRAFT` | — |
| `examId` | `String?` | `text` | YES | — | FK -> `Exam.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `subjectId` | `String` | `text` | NO | — | FK -> `Subject.id` (ON DELETE `RESTRICT`, ON UPDATE `CASCADE`) |
| `chapterId` | `String?` | `text` | YES | — | FK -> `Chapter.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `topicId` | `String?` | `text` | YES | — | FK -> `Topic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `subtopicId` | `String?` | `text` | YES | — | FK -> `Subtopic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `passageId` | `String?` | `text` | YES | — | FK -> `QuestionPassage.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `classLevel` | `Int?` | `int4` | YES | — | — |
| `textEn` | `String` | `text` | NO | — | — |
| `textHi` | `String?` | `text` | YES | — | — |
| `solutionEn` | `String?` | `text` | YES | — | — |
| `solutionHi` | `String?` | `text` | YES | — | — |
| `imageUrl` | `String?` | `text` | YES | — | — |
| `solutionImageUrl` | `String?` | `text` | YES | — | — |
| `contentVersion` | `Int` | `int4` | NO | `1` | — |
| `contentBlocks` | `Json?` | `jsonb` | YES | — | — |
| `solutionBlocks` | `Json?` | `jsonb` | YES | — | — |
| `solutionDetails` | `Json?` | `jsonb` | YES | — | — |
| `answerSpec` | `Json?` | `jsonb` | YES | — | — |
| `canonicalHash` | `String?` | `text` | YES | — | — |
| `canonicalQuestionId` | `String?` | `text` | YES | — | FK -> `Question.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `sourceDifficulty` | `Difficulty?` | `Difficulty` | YES | — | — |
| `estimatedDifficulty` | `Difficulty?` | `Difficulty` | YES | — | — |
| `empiricalDifficulty` | `Difficulty?` | `Difficulty` | YES | — | — |
| `difficultyConfidence` | `Float?` | `float8` | YES | — | — |
| `difficultySampleSize` | `Int` | `int4` | NO | `0` | — |
| `expectedTimeSec` | `Int?` | `int4` | YES | — | — |
| `avgTimeSec` | `Float?` | `float8` | YES | — | — |
| `empiricalAccuracy` | `Float?` | `float8` | YES | — | — |
| `attemptCount` | `Int` | `int4` | NO | `0` | — |
| `misconceptionTags` | `String[]` | `text[]` | NO | `[]` | — |
| `contentVerified` | `Boolean` | `bool` | NO | `false` | — |
| `licenceStatus` | `LicenceStatus` | `LicenceStatus` | NO | `UNVERIFIED` | — |
| `publishEligible` | `Boolean` | `bool` | NO | `false` | — |
| `correctLabels` | `String[]` | `text[]` | NO / **PG: YES** | — | — |
| `correctNumeric` | `Float?` | `float8` | YES | — | — |
| `numericTolerance` | `Float?` | `float8` | YES | — | — |
| `marks` | `Float` | `float8` | NO | `1` | — |
| `negativeMarks` | `Float` | `float8` | NO | `0` | — |
| `tags` | `String[]` | `text[]` | NO / **PG: YES** | — | — |
| `source` | `String?` | `text` | YES | — | — |
| `licence` | `String?` | `text` | YES | — | — |
| `version` | `Int` | `int4` | NO | `1` | — |
| `reviewNote` | `String?` | `text` | YES | — | — |
| `importBatchId` | `String?` | `text` | YES | — | FK -> `ImportBatch.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `importJobId` | `String?` | `text` | YES | — | FK -> `ImportJob.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `createdById` | `String?` | `text` | YES | — | — |
| `reviewedById` | `String?` | `text` | YES | — | — |
| `reviewedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `exam` *(rel)* | `Exam?` | *(virtual)* | — | — | `@relation(fields: [examId], references: [id])` |
| `subject` *(rel)* | `Subject` | *(virtual)* | — | — | `@relation(fields: [subjectId], references: [id])` |
| `chapter` *(rel)* | `Chapter?` | *(virtual)* | — | — | `@relation(fields: [chapterId], references: [id], onDelete: SetNull)` |
| `topic` *(rel)* | `Topic?` | *(virtual)* | — | — | `@relation(fields: [topicId], references: [id])` |
| `subtopic` *(rel)* | `Subtopic?` | *(virtual)* | — | — | `@relation(fields: [subtopicId], references: [id], onDelete: SetNull)` |
| `passage` *(rel)* | `QuestionPassage?` | *(virtual)* | — | — | `@relation(fields: [passageId], references: [id], onDelete: SetNull)` |
| `importBatch` *(rel)* | `ImportBatch?` | *(virtual)* | — | — | `@relation(fields: [importBatchId], references: [id])` |
| `importJob` *(rel)* | `ImportJob?` | *(virtual)* | — | — | `@relation(fields: [importJobId], references: [id], onDelete: SetNull)` |
| `canonicalQuestion` *(rel)* | `Question?` | *(virtual)* | — | — | `@relation("CanonicalQuestion", fields: [canonicalQuestionId], references: [id], onDelete: SetNull)` |
| `duplicateQuestions` *(rel)* | `Question[]` | *(virtual)* | — | — | `@relation("CanonicalQuestion")` |
| `options` *(rel)* | `QuestionOption[]` | *(virtual)* | — | — | `relation` |
| `versions` *(rel)* | `QuestionVersion[]` | *(virtual)* | — | — | `relation` |
| `tests` *(rel)* | `TestQuestion[]` | *(virtual)* | — | — | `relation` |
| `classifications` *(rel)* | `QuestionClassification[]` | *(virtual)* | — | — | `relation` |
| `sources` *(rel)* | `QuestionSource[]` | *(virtual)* | — | — | `relation` |
| `assets` *(rel)* | `QuestionAsset[]` | *(virtual)* | — | — | `relation` |
| `translations` *(rel)* | `QuestionTranslation[]` | *(virtual)* | — | — | `relation` |
| `relationsFrom` *(rel)* | `QuestionRelation[]` | *(virtual)* | — | — | `@relation("QuestionRelationsFrom")` |
| `relationsTo` *(rel)* | `QuestionRelation[]` | *(virtual)* | — | — | `@relation("QuestionRelationsTo")` |
| `errorReports` *(rel)* | `QuestionErrorReport[]` | *(virtual)* | — | — | `relation` |
| `stagedRows` *(rel)* | `QuestionStaging[]` | *(virtual)* | — | — | `relation` |
| `practiceAnswers` *(rel)* | `PracticeAnswer[]` | *(virtual)* | — | — | `relation` |
| `bookmarks` *(rel)* | `UserQuestionBookmark[]` | *(virtual)* | — | — | `relation` |

### `QuestionOption` (`schema.prisma:582-596`)

- **Primary Key:** `QuestionOption_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([questionId, label])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `label` | `String` | `text` | NO | — | — |
| `textEn` | `String` | `text` | NO | — | — |
| `textHi` | `String?` | `text` | YES | — | — |
| `imageUrl` | `String?` | `text` | YES | — | — |
| `contentBlocks` | `Json?` | `jsonb` | YES | — | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: Cascade)` |
| `assets` *(rel)* | `QuestionAsset[]` | *(virtual)* | — | — | `relation` |

### `QuestionVersion` (`schema.prisma:599-612`)

- **Primary Key:** `QuestionVersion_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([questionId, version])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `version` | `Int` | `int4` | NO | — | — |
| `snapshot` | `Json` | `jsonb` | NO | — | — |
| `reason` | `String?` | `text` | YES | — | — |
| `changeKind` | `String?` | `text` | YES | — | — |
| `changedById` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: Cascade)` |

### `QuestionClassification` (`schema.prisma:614-644`)

- **Primary Key:** `QuestionClassification_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([examId, subjectId, chapterId, topicId])`, `@@index([questionId, isPrimary])`, `@@index([status])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `examId` | `String?` | `text` | YES | — | FK -> `Exam.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `subjectId` | `String` | `text` | NO | — | FK -> `Subject.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `chapterId` | `String?` | `text` | YES | — | FK -> `Chapter.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `topicId` | `String?` | `text` | YES | — | FK -> `Topic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `subtopicId` | `String?` | `text` | YES | — | FK -> `Subtopic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `syllabusNodeId` | `String?` | `text` | YES | — | FK -> `ExamSyllabusNode.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `isPrimary` | `Boolean` | `bool` | NO | `false` | — |
| `confidence` | `Float` | `float8` | NO | `1.0` | — |
| `method` | `ClassificationMethod` | `ClassificationMethod` | NO | `SOURCE_METADATA` | — |
| `evidence` | `String?` | `text` | YES | — | — |
| `status` | `ClassificationStatus` | `ClassificationStatus` | NO | `VERIFIED` | — |
| `verifiedById` | `String?` | `text` | YES | — | — |
| `verifiedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: Cascade)` |
| `exam` *(rel)* | `Exam?` | *(virtual)* | — | — | `@relation(fields: [examId], references: [id], onDelete: SetNull)` |
| `subject` *(rel)* | `Subject` | *(virtual)* | — | — | `@relation(fields: [subjectId], references: [id], onDelete: Cascade)` |
| `chapter` *(rel)* | `Chapter?` | *(virtual)* | — | — | `@relation(fields: [chapterId], references: [id], onDelete: SetNull)` |
| `topic` *(rel)* | `Topic?` | *(virtual)* | — | — | `@relation(fields: [topicId], references: [id], onDelete: SetNull)` |
| `subtopic` *(rel)* | `Subtopic?` | *(virtual)* | — | — | `@relation(fields: [subtopicId], references: [id], onDelete: SetNull)` |
| `syllabusNode` *(rel)* | `ExamSyllabusNode?` | *(virtual)* | — | — | `@relation(fields: [syllabusNodeId], references: [id], onDelete: SetNull)` |

### `QuestionSource` (`schema.prisma:646-672`)

- **Primary Key:** `QuestionSource_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([questionId, sourceQuestionId])`, `@@index([examSlug, examYear])`, `@@index([datasetName])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `examSlug` | `String` | `text` | NO | — | — |
| `rawSubject` | `String?` | `text` | YES | — | — |
| `rawChapter` | `String?` | `text` | YES | — | — |
| `rawTopic` | `String?` | `text` | YES | — | — |
| `rawSubtopic` | `String?` | `text` | YES | — | — |
| `paperName` | `String?` | `text` | YES | — | — |
| `examYear` | `Int?` | `int4` | YES | — | — |
| `shiftLabel` | `String?` | `text` | YES | — | — |
| `sourceUrl` | `String?` | `text` | YES | — | — |
| `sourceQuestionId` | `String` | `text` | NO | — | — |
| `datasetName` | `String?` | `text` | YES | — | — |
| `datasetSha256` | `String?` | `text` | YES | — | — |
| `licenceName` | `String?` | `text` | YES | — | — |
| `licenceUrl` | `String?` | `text` | YES | — | — |
| `originalAnswerRaw` | `String?` | `text` | YES | — | — |
| `rawPayload` | `Json?` | `jsonb` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: Cascade)` |

### `QuestionAsset` (`schema.prisma:674-701`)

- **Primary Key:** `QuestionAsset_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([questionId, kind])`, `@@index([sha256])`, `@@index([optionId])`, `@@index([passageId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `optionId` | `String?` | `text` | YES | — | FK -> `QuestionOption.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `passageId` | `String?` | `text` | YES | — | FK -> `QuestionPassage.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `kind` | `AssetKind` | `AssetKind` | NO | — | — |
| `position` | `Int` | `int4` | NO | `0` | — |
| `sha256` | `String` | `text` | NO | — | — |
| `mimeType` | `String` | `text` | NO | — | — |
| `width` | `Int?` | `int4` | YES | — | — |
| `height` | `Int?` | `int4` | YES | — | — |
| `byteSize` | `Int` | `int4` | NO | `0` | — |
| `storageKey` | `String` | `text` | NO | — | — |
| `url` | `String` | `text` | NO | — | — |
| `sourceUrl` | `String?` | `text` | YES | — | — |
| `altText` | `String?` | `text` | YES | — | — |
| `status` | `AssetStatus` | `AssetStatus` | NO | `VERIFIED` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: Cascade)` |
| `option` *(rel)* | `QuestionOption?` | *(virtual)* | — | — | `@relation(fields: [optionId], references: [id], onDelete: SetNull)` |
| `passage` *(rel)* | `QuestionPassage?` | *(virtual)* | — | — | `@relation(fields: [passageId], references: [id], onDelete: SetNull)` |

### `QuestionTranslation` (`schema.prisma:703-727`)

- **Primary Key:** `QuestionTranslation_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([questionId, language])`, `@@index([language, status])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `language` | `Language` | `Language` | NO | — | — |
| `text` | `String` | `text` | NO | — | — |
| `contentBlocks` | `Json?` | `jsonb` | YES | — | — |
| `optionsJson` | `Json?` | `jsonb` | YES | — | — |
| `solutionText` | `String?` | `text` | YES | — | — |
| `solutionBlocks` | `Json?` | `jsonb` | YES | — | — |
| `solutionDetails` | `Json?` | `jsonb` | YES | — | — |
| `status` | `TranslationStatus` | `TranslationStatus` | NO | `MISSING` | — |
| `provider` | `String?` | `text` | YES | — | — |
| `model` | `String?` | `text` | YES | — | — |
| `sourceHash` | `String` | `text` | NO | — | — |
| `reviewerId` | `String?` | `text` | YES | — | — |
| `reviewedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `reviewNote` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: Cascade)` |

### `QuestionRelation` (`schema.prisma:729-744`)

- **Primary Key:** `QuestionRelation_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([questionId, relatedQuestionId, relationType])`, `@@index([questionId, relationType])`, `@@index([relatedQuestionId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `relatedQuestionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `relationType` | `QuestionRelationType` | `QuestionRelationType` | NO | — | — |
| `score` | `Float` | `float8` | NO | `1.0` | — |
| `reason` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation("QuestionRelationsFrom", fields: [questionId], references: [id], onDelete: Cascade)` |
| `relatedQuestion` *(rel)* | `Question` | *(virtual)* | — | — | `@relation("QuestionRelationsTo", fields: [relatedQuestionId], references: [id], onDelete: Cascade)` |

### `QuestionErrorReport` (`schema.prisma:746-765`)

- **Primary Key:** `QuestionErrorReport_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([questionId, status])`, `@@index([status, createdAt])`, `@@index([userId, createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `reasonCode` | `String` | `text` | NO | — | — |
| `description` | `String` | `text` | NO | — | — |
| `status` | `ErrorReportStatus` | `ErrorReportStatus` | NO | `OPEN` | — |
| `resolutionNote` | `String?` | `text` | YES | — | — |
| `resolvedById` | `String?` | `text` | YES | — | — |
| `resolvedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: Cascade)` |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |

### `ImportBatch` (`schema.prisma:773-788`)

- **Primary Key:** `ImportBatch_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `fileName` | `String` | `text` | NO | — | — |
| `status` | `ImportStatus` | `ImportStatus` | NO | `VALIDATED` | — |
| `totalRows` | `Int` | `int4` | NO | — | — |
| `validRows` | `Int` | `int4` | NO | — | — |
| `errorRows` | `Int` | `int4` | NO | — | — |
| `rows` | `Json` | `jsonb` | NO | — | — |
| `errors` | `Json` | `jsonb` | NO | — | — |
| `createdById` | `String` | `text` | NO | — | — |
| `importedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `questions` *(rel)* | `Question[]` | *(virtual)* | — | — | `relation` |

### `ImportJob` (`schema.prisma:790-815`)

- **Primary Key:** `ImportJob_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([status, createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `sourceDir` | `String` | `text` | NO | — | — |
| `jobType` | `String` | `text` | NO | `"BULK_V5"` | — |
| `status` | `ImportJobStatus` | `ImportJobStatus` | NO | `PENDING` | — |
| `totalItems` | `Int` | `int4` | NO | `0` | — |
| `processedItems` | `Int` | `int4` | NO | `0` | — |
| `createdItems` | `Int` | `int4` | NO | `0` | — |
| `updatedItems` | `Int` | `int4` | NO | `0` | — |
| `heldItems` | `Int` | `int4` | NO | `0` | — |
| `failedItems` | `Int` | `int4` | NO | `0` | — |
| `skippedItems` | `Int` | `int4` | NO | `0` | — |
| `checkpoint` | `Json?` | `jsonb` | YES | — | — |
| `summary` | `Json?` | `jsonb` | YES | — | — |
| `errorLog` | `Json?` | `jsonb` | YES | — | — |
| `createdById` | `String?` | `text` | YES | — | — |
| `startedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `finishedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `stagedRows` *(rel)* | `QuestionStaging[]` | *(virtual)* | — | — | `relation` |
| `questions` *(rel)* | `Question[]` | *(virtual)* | — | — | `relation` |

### `QuestionStaging` (`schema.prisma:817-839`)

- **Primary Key:** `QuestionStaging_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([jobId, refId])`, `@@index([jobId, status])`, `@@index([jobId, disposition])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `jobId` | `String` | `text` | NO | — | FK -> `ImportJob.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `refId` | `String` | `text` | NO | — | — |
| `sourceHash` | `String` | `text` | NO | — | — |
| `disposition` | `String` | `text` | NO | — | — |
| `reasons` | `String[]` | `text[]` | NO / **PG: YES** | — | — |
| `rawPayload` | `Json` | `jsonb` | NO | — | — |
| `normalizedPayload` | `Json?` | `jsonb` | YES | — | — |
| `classificationPayload` | `Json?` | `jsonb` | YES | — | — |
| `questionId` | `String?` | `text` | YES | — | FK -> `Question.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `errorMessage` | `String?` | `text` | YES | — | — |
| `status` | `String` | `text` | NO | `"STAGED"` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `job` *(rel)* | `ImportJob` | *(virtual)* | — | — | `@relation(fields: [jobId], references: [id], onDelete: Cascade)` |
| `question` *(rel)* | `Question?` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: SetNull)` |

### `UserTopicMastery` (`schema.prisma:843-877`)

- **Primary Key:** `UserTopicMastery_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([userId, scopeKey])`, `@@index([userId, subjectId, masteryScore])`, `@@index([userId, nextReviewDueAt])`, `@@index([userId, masteryLevel])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `scopeKey` | `String` | `text` | NO | — | — |
| `examId` | `String?` | `text` | YES | — | FK -> `Exam.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `subjectId` | `String` | `text` | NO | — | FK -> `Subject.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `chapterId` | `String?` | `text` | YES | — | FK -> `Chapter.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `topicId` | `String?` | `text` | YES | — | FK -> `Topic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `subtopicId` | `String?` | `text` | YES | — | FK -> `Subtopic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `masteryLevel` | `MasteryLevel` | `MasteryLevel` | NO | `NOT_STARTED` | — |
| `masteryScore` | `Float` | `float8` | NO | `0` | — |
| `attemptedCount` | `Int` | `int4` | NO | `0` | — |
| `correctCount` | `Int` | `int4` | NO | `0` | — |
| `accuracy` | `Float` | `float8` | NO | `0` | — |
| `avgTimeSec` | `Float?` | `float8` | YES | — | — |
| `streak` | `Int` | `int4` | NO | `0` | — |
| `easeFactor` | `Float` | `float8` | NO | `2.5` | — |
| `intervalDays` | `Int` | `int4` | NO | `1` | — |
| `lastPracticedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `nextReviewDueAt` | `DateTime?` | `timestamp` | YES | — | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `exam` *(rel)* | `Exam?` | *(virtual)* | — | — | `@relation(fields: [examId], references: [id], onDelete: SetNull)` |
| `subject` *(rel)* | `Subject` | *(virtual)* | — | — | `@relation(fields: [subjectId], references: [id], onDelete: Cascade)` |
| `chapter` *(rel)* | `Chapter?` | *(virtual)* | — | — | `@relation(fields: [chapterId], references: [id], onDelete: SetNull)` |
| `topic` *(rel)* | `Topic?` | *(virtual)* | — | — | `@relation(fields: [topicId], references: [id], onDelete: SetNull)` |
| `subtopic` *(rel)* | `Subtopic?` | *(virtual)* | — | — | `@relation(fields: [subtopicId], references: [id], onDelete: SetNull)` |

### `PracticeSession` (`schema.prisma:879-916`)

- **Primary Key:** `PracticeSession_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([userId, status, startedAt])`, `@@index([userId, mode, startedAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `mode` | `PracticeMode` | `PracticeMode` | NO | — | — |
| `status` | `PracticeSessionStatus` | `PracticeSessionStatus` | NO | `IN_PROGRESS` | — |
| `titleEn` | `String` | `text` | NO | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `examId` | `String?` | `text` | YES | — | FK -> `Exam.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `subjectId` | `String?` | `text` | YES | — | FK -> `Subject.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `chapterId` | `String?` | `text` | YES | — | FK -> `Chapter.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `topicId` | `String?` | `text` | YES | — | FK -> `Topic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `subtopicId` | `String?` | `text` | YES | — | FK -> `Subtopic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `difficulty` | `Difficulty?` | `Difficulty` | YES | — | — |
| `questionIds` | `String[]` | `text[]` | NO / **PG: YES** | — | — |
| `timeLimitSec` | `Int?` | `int4` | YES | — | — |
| `config` | `Json` | `jsonb` | NO | `"{}"` | — |
| `totalQuestions` | `Int` | `int4` | NO | `0` | — |
| `answeredCount` | `Int` | `int4` | NO | `0` | — |
| `correctCount` | `Int` | `int4` | NO | `0` | — |
| `wrongCount` | `Int` | `int4` | NO | `0` | — |
| `skippedCount` | `Int` | `int4` | NO | `0` | — |
| `score` | `Float` | `float8` | NO | `0` | — |
| `maxScore` | `Float` | `float8` | NO | `0` | — |
| `startedAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `completedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `exam` *(rel)* | `Exam?` | *(virtual)* | — | — | `@relation(fields: [examId], references: [id], onDelete: SetNull)` |
| `subject` *(rel)* | `Subject?` | *(virtual)* | — | — | `@relation(fields: [subjectId], references: [id], onDelete: SetNull)` |
| `chapter` *(rel)* | `Chapter?` | *(virtual)* | — | — | `@relation(fields: [chapterId], references: [id], onDelete: SetNull)` |
| `topic` *(rel)* | `Topic?` | *(virtual)* | — | — | `@relation(fields: [topicId], references: [id], onDelete: SetNull)` |
| `subtopic` *(rel)* | `Subtopic?` | *(virtual)* | — | — | `@relation(fields: [subtopicId], references: [id], onDelete: SetNull)` |
| `answers` *(rel)* | `PracticeAnswer[]` | *(virtual)* | — | — | `relation` |

### `PracticeAnswer` (`schema.prisma:918-939`)

- **Primary Key:** `PracticeAnswer_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([sessionId, questionId])`, `@@index([userId, questionId])`, `@@index([userId, isCorrect])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `sessionId` | `String` | `text` | NO | — | FK -> `PracticeSession.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `selectedLabels` | `String[]` | `text[]` | NO / **PG: YES** | — | — |
| `numericValue` | `Float?` | `float8` | YES | — | — |
| `isCorrect` | `Boolean?` | `bool` | YES | — | — |
| `mistakeCategory` | `MistakeCategory?` | `MistakeCategory` | YES | — | — |
| `skipped` | `Boolean` | `bool` | NO | `false` | — |
| `hintsUsed` | `Int` | `int4` | NO | `0` | — |
| `timeSpentSec` | `Int` | `int4` | NO | `0` | — |
| `answeredAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `session` *(rel)* | `PracticeSession` | *(virtual)* | — | — | `@relation(fields: [sessionId], references: [id], onDelete: Cascade)` |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: Cascade)` |

### `UserQuestionBookmark` (`schema.prisma:941-954`)

- **Primary Key:** `UserQuestionBookmark_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([userId, questionId])`, `@@index([userId, createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `note` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: Cascade)` |

### `Tournament` (`schema.prisma:998-1054`)

- **Primary Key:** `Tournament_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([status, startsAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `slug` | `String` | `text` | NO | — | UNIQUE |
| `titleEn` | `String` | `text` | NO | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `descriptionEn` | `String?` | `text` | YES | — | — |
| `descriptionHi` | `String?` | `text` | YES | — | — |
| `rulesEn` | `String?` | `text` | YES | — | — |
| `rulesHi` | `String?` | `text` | YES | — | — |
| `scoringEn` | `String?` | `text` | YES | — | — |
| `scoringHi` | `String?` | `text` | YES | — | — |
| `refundPolicyEn` | `String?` | `text` | YES | — | — |
| `refundPolicyHi` | `String?` | `text` | YES | — | — |
| `examId` | `String?` | `text` | YES | — | FK -> `Exam.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `subjectId` | `String?` | `text` | YES | — | FK -> `Subject.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `status` | `TournamentStatus` | `TournamentStatus` | NO | `DRAFT` | — |
| `format` | `TournamentFormat` | `TournamentFormat` | NO | — | — |
| `entryMode` | `EntryMode` | `EntryMode` | NO | — | — |
| `entryFeePaise` | `Int` | `int4` | NO | `0` | — |
| `platformFeePercent` | `Float` | `float8` | NO | `0` | — |
| `rewardType` | `RewardType` | `RewardType` | NO | — | — |
| `fundingSource` | `FundingSource` | `FundingSource` | NO | — | — |
| `sponsorName` | `String?` | `text` | YES | — | — |
| `prizeTiers` | `Json` | `jsonb` | NO | `"[]"` | — |
| `prizePoolPaise` | `Int` | `int4` | NO | `0` | — |
| `maxParticipants` | `Int` | `int4` | NO | — | — |
| `minParticipants` | `Int` | `int4` | NO | `1` | — |
| `registrationOpensAt` | `DateTime` | `timestamp` | NO | — | — |
| `registrationClosesAt` | `DateTime` | `timestamp` | NO | — | — |
| `startsAt` | `DateTime` | `timestamp` | NO | — | — |
| `endsAt` | `DateTime` | `timestamp` | NO | — | — |
| `durationMinutes` | `Int` | `int4` | NO | — | — |
| `questionCount` | `Int` | `int4` | NO | — | — |
| `eligibility` | `Json` | `jsonb` | NO | `"{}"` | — |
| `bannerColor` | `String` | `text` | NO | `"#1E3A8A"` | — |
| `bannerImageUrl` | `String?` | `text` | YES | — | — |
| `featured` | `Boolean` | `bool` | NO | `false` | — |
| `testId` | `String?` | `text` | YES | — | FK -> `Test.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `proctorMode` | `ProctorMode` | `ProctorMode` | NO | `OFF` | — |
| `proctorOptions` | `Json` | `jsonb` | NO | `"{}"` | — |
| `publishedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `cancelledReason` | `String?` | `text` | YES | — | — |
| `resultsFinalizedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdById` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `exam` *(rel)* | `Exam?` | *(virtual)* | — | — | `@relation(fields: [examId], references: [id])` |
| `subject` *(rel)* | `Subject?` | *(virtual)* | — | — | `@relation(fields: [subjectId], references: [id])` |
| `test` *(rel)* | `Test?` | *(virtual)* | — | — | `@relation(fields: [testId], references: [id])` |
| `ruleChanges` *(rel)* | `TournamentRuleChange[]` | *(virtual)* | — | — | `relation` |
| `registrations` *(rel)* | `Registration[]` | *(virtual)* | — | — | `relation` |
| `attempts` *(rel)* | `Attempt[]` | *(virtual)* | — | — | `relation` |
| `resultVersions` *(rel)* | `ResultVersion[]` | *(virtual)* | — | — | `relation` |

### `TournamentRuleChange` (`schema.prisma:1057-1066`)

- **Primary Key:** `TournamentRuleChange_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `tournamentId` | `String` | `text` | NO | — | FK -> `Tournament.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `summaryEn` | `String` | `text` | NO | — | — |
| `summaryHi` | `String?` | `text` | YES | — | — |
| `changedById` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `tournament` *(rel)* | `Tournament` | *(virtual)* | — | — | `@relation(fields: [tournamentId], references: [id], onDelete: Cascade)` |

### `Registration` (`schema.prisma:1075-1093`)

- **Primary Key:** `Registration_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([tournamentId, userId])`, `@@index([tournamentId, status])`, `@@index([userId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `tournamentId` | `String` | `text` | NO | — | FK -> `Tournament.id` (ON DELETE `RESTRICT`, ON UPDATE `CASCADE`) |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `RESTRICT`, ON UPDATE `CASCADE`) |
| `status` | `RegistrationStatus` | `RegistrationStatus` | NO | — | — |
| `orderId` | `String?` | `text` | YES | — | UNIQUE; FK -> `Order.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `checkedInAt` | `DateTime?` | `timestamp` | YES | — | — |
| `cancelReason` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `tournament` *(rel)* | `Tournament` | *(virtual)* | — | — | `@relation(fields: [tournamentId], references: [id])` |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id])` |
| `order` *(rel)* | `Order?` | *(virtual)* | — | — | `@relation(fields: [orderId], references: [id])` |

### `Banner` (`schema.prisma:1112-1135`)

- **Primary Key:** `Banner_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `tagEn` | `String?` | `text` | YES | — | — |
| `tagHi` | `String?` | `text` | YES | — | — |
| `titleEn` | `String` | `text` | NO | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `subtitleEn` | `String?` | `text` | YES | — | — |
| `subtitleHi` | `String?` | `text` | YES | — | — |
| `ctaEn` | `String?` | `text` | YES | — | — |
| `ctaHi` | `String?` | `text` | YES | — | — |
| `color` | `String` | `text` | NO | `"#F59E0B"` | — |
| `imageUrl` | `String?` | `text` | YES | — | — |
| `videoUrl` | `String?` | `text` | YES | — | — |
| `placement` | `BannerPlacement` | `BannerPlacement` | NO | `HOME_CAROUSEL` | — |
| `interactiveOverlay` | `Json?` | `jsonb` | YES | — | — |
| `linkType` | `BannerLinkType` | `BannerLinkType` | NO | `NONE` | — |
| `linkTarget` | `String?` | `text` | YES | — | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `active` | `Boolean` | `bool` | NO | `true` | — |
| `startsAt` | `DateTime?` | `timestamp` | YES | — | — |
| `endsAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |

### `HomeSection` (`schema.prisma:1137-1143`)

- **Primary Key:** `HomeSection_pkey` (`(key)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `key` | `String` | `text` | NO | — | PK |
| `titleEn` | `String` | `text` | NO | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `enabled` | `Boolean` | `bool` | NO | `true` | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |

### `AppConfig` (`schema.prisma:1147-1153`)

- **Primary Key:** `AppConfig_pkey` (`(key)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `key` | `String` | `text` | NO | — | PK |
| `value` | `Json` | `jsonb` | NO | — | — |
| `version` | `Int` | `int4` | NO | `1` | — |
| `updatedById` | `String?` | `text` | YES | — | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |

### `ConfigChange` (`schema.prisma:1155-1165`)

- **Primary Key:** `ConfigChange_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([key, createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `key` | `String` | `text` | NO | — | — |
| `version` | `Int` | `int4` | NO | — | — |
| `oldValue` | `Json?` | `jsonb` | YES | — | — |
| `newValue` | `Json` | `jsonb` | NO | — | — |
| `changedById` | `String` | `text` | NO | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |

### `AuditEvent` (`schema.prisma:1174-1189`)

- **Primary Key:** `AuditEvent_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([entityType, entityId])`, `@@index([createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `actorType` | `ActorType` | `ActorType` | NO | — | — |
| `actorId` | `String?` | `text` | YES | — | — |
| `action` | `String` | `text` | NO | — | — |
| `entityType` | `String` | `text` | NO | — | — |
| `entityId` | `String?` | `text` | YES | — | — |
| `before` | `Json?` | `jsonb` | YES | — | — |
| `after` | `Json?` | `jsonb` | YES | — | — |
| `meta` | `Json?` | `jsonb` | YES | — | — |
| `ip` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |

### `Test` (`schema.prisma:1214-1242`)

- **Primary Key:** `Test_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `titleEn` | `String` | `text` | NO | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `instructionsEn` | `String?` | `text` | YES | — | — |
| `instructionsHi` | `String?` | `text` | YES | — | — |
| `examId` | `String?` | `text` | YES | — | FK -> `Exam.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `kind` | `TestKind` | `TestKind` | NO | `MOCK` | — |
| `status` | `TestStatus` | `TestStatus` | NO | `DRAFT` | — |
| `durationMinutes` | `Int` | `int4` | NO | — | — |
| `shuffleQuestions` | `Boolean` | `bool` | NO | `false` | — |
| `shuffleOptions` | `Boolean` | `bool` | NO | `false` | — |
| `allowLanguageSwitch` | `Boolean` | `bool` | NO | `true` | — |
| `answerKeyPolicy` | `AnswerKeyPolicy` | `AnswerKeyPolicy` | NO | `ON_SUBMIT` | — |
| `maxAttempts` | `Int` | `int4` | NO | `1` | — |
| `proctorMode` | `ProctorMode` | `ProctorMode` | NO | `OFF` | — |
| `proctorOptions` | `Json` | `jsonb` | NO | `"{}"` | — |
| `publishedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdById` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `exam` *(rel)* | `Exam?` | *(virtual)* | — | — | `@relation(fields: [examId], references: [id])` |
| `sections` *(rel)* | `TestSection[]` | *(virtual)* | — | — | `relation` |
| `questions` *(rel)* | `TestQuestion[]` | *(virtual)* | — | — | `relation` |
| `attempts` *(rel)* | `Attempt[]` | *(virtual)* | — | — | `relation` |
| `series` *(rel)* | `SeriesTest[]` | *(virtual)* | — | — | `relation` |
| `tournaments` *(rel)* | `Tournament[]` | *(virtual)* | — | — | `relation` |

### `TestSection` (`schema.prisma:1244-1253`)

- **Primary Key:** `TestSection_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `testId` | `String` | `text` | NO | — | FK -> `Test.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `titleEn` | `String` | `text` | NO | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `test` *(rel)* | `Test` | *(virtual)* | — | — | `@relation(fields: [testId], references: [id], onDelete: Cascade)` |
| `questions` *(rel)* | `TestQuestion[]` | *(virtual)* | — | — | `relation` |

### `TestQuestion` (`schema.prisma:1255-1269`)

- **Primary Key:** `TestQuestion_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([testId, questionId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `testId` | `String` | `text` | NO | — | FK -> `Test.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `sectionId` | `String` | `text` | NO | — | FK -> `TestSection.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `RESTRICT`, ON UPDATE `CASCADE`) |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `marks` | `Float?` | `float8` | YES | — | — |
| `negativeMarks` | `Float?` | `float8` | YES | — | — |
| `test` *(rel)* | `Test` | *(virtual)* | — | — | `@relation(fields: [testId], references: [id], onDelete: Cascade)` |
| `section` *(rel)* | `TestSection` | *(virtual)* | — | — | `@relation(fields: [sectionId], references: [id], onDelete: Cascade)` |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id])` |

### `Attempt` (`schema.prisma:1277-1313`)

- **Primary Key:** `Attempt_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([userId, tournamentId, attemptNo])`, `@@index([userId, status])`, `@@index([tournamentId, status])`, `@@index([status, deadlineAt])`, `@@index([userId, testId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `RESTRICT`, ON UPDATE `CASCADE`) |
| `testId` | `String` | `text` | NO | — | FK -> `Test.id` (ON DELETE `RESTRICT`, ON UPDATE `CASCADE`) |
| `tournamentId` | `String?` | `text` | YES | — | FK -> `Tournament.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `attemptNo` | `Int` | `int4` | NO | `1` | — |
| `status` | `AttemptStatus` | `AttemptStatus` | NO | `IN_PROGRESS` | — |
| `language` | `Language` | `Language` | NO | `EN` | — |
| `startedAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `beganAt` | `DateTime?` | `timestamp` | YES | — | — |
| `deadlineAt` | `DateTime` | `timestamp` | NO | — | — |
| `submittedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `paper` | `Json` | `jsonb` | NO | — | — |
| `score` | `Float?` | `float8` | YES | — | — |
| `maxScore` | `Float?` | `float8` | YES | — | — |
| `correctCount` | `Int?` | `int4` | YES | — | — |
| `wrongCount` | `Int?` | `int4` | YES | — | — |
| `skippedCount` | `Int?` | `int4` | YES | — | — |
| `accuracy` | `Float?` | `float8` | YES | — | — |
| `timeTakenSec` | `Int?` | `int4` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id])` |
| `test` *(rel)* | `Test` | *(virtual)* | — | — | `@relation(fields: [testId], references: [id])` |
| `tournament` *(rel)* | `Tournament?` | *(virtual)* | — | — | `@relation(fields: [tournamentId], references: [id])` |
| `answers` *(rel)* | `AttemptAnswer[]` | *(virtual)* | — | — | `relation` |
| `events` *(rel)* | `AttemptEvent[]` | *(virtual)* | — | — | `relation` |
| `proctor` *(rel)* | `ProctorSession?` | *(virtual)* | — | — | `relation` |

### `AttemptAnswer` (`schema.prisma:1315-1332`)

- **Primary Key:** `AttemptAnswer_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([attemptId, questionId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `attemptId` | `String` | `text` | NO | — | FK -> `Attempt.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `questionId` | `String` | `text` | NO | — | — |
| `selectedLabels` | `String[]` | `text[]` | NO / **PG: YES** | — | — |
| `numericValue` | `Float?` | `float8` | YES | — | — |
| `markedForReview` | `Boolean` | `bool` | NO | `false` | — |
| `visited` | `Boolean` | `bool` | NO | `true` | — |
| `timeSpentSec` | `Int` | `int4` | NO | `0` | — |
| `changeCount` | `Int` | `int4` | NO | `0` | — |
| `isCorrect` | `Boolean?` | `bool` | YES | — | — |
| `marksAwarded` | `Float?` | `float8` | YES | — | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `attempt` *(rel)* | `Attempt` | *(virtual)* | — | — | `@relation(fields: [attemptId], references: [id], onDelete: Cascade)` |

### `AttemptEvent` (`schema.prisma:1335-1359`)

- **Primary Key:** `AttemptEvent_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([attemptId, clientSessionId, eventId])`, `@@unique([attemptId, clientSessionId, sequence])`, `@@index([attemptId])`, `@@index([attemptId, at])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `attemptId` | `String` | `text` | NO | — | FK -> `Attempt.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `type` | `String` | `text` | NO | — | — |
| `meta` | `Json?` | `jsonb` | YES | — | — |
| `clientSessionId` | `String?` | `text` | YES | — | — |
| `eventId` | `String?` | `text` | YES | — | — |
| `sequence` | `Int?` | `int4` | YES | — | — |
| `clientAt` | `DateTime?` | `timestamp` | YES | — | — |
| `platform` | `String?` | `text` | YES | — | — |
| `appVersion` | `String?` | `text` | YES | — | — |
| `osVersion` | `String?` | `text` | YES | — | — |
| `deviceModel` | `String?` | `text` | YES | — | — |
| `riskPoints` | `Int` | `int4` | NO | `0` | — |
| `at` | `DateTime` | `timestamp` | NO | `now()` | — |
| `attempt` *(rel)* | `Attempt` | *(virtual)* | — | — | `@relation(fields: [attemptId], references: [id], onDelete: Cascade)` |

### `TestSeries` (`schema.prisma:1369-1403`)

- **Primary Key:** `TestSeries_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `slug` | `String` | `text` | NO | — | UNIQUE |
| `titleEn` | `String` | `text` | NO | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `subtitleEn` | `String?` | `text` | YES | — | — |
| `subtitleHi` | `String?` | `text` | YES | — | — |
| `descriptionEn` | `String?` | `text` | YES | — | — |
| `descriptionHi` | `String?` | `text` | YES | — | — |
| `examId` | `String?` | `text` | YES | — | FK -> `Exam.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `pricePaise` | `Int` | `int4` | NO | `0` | — |
| `mrpPaise` | `Int?` | `int4` | YES | — | — |
| `validityDays` | `Int` | `int4` | NO | `365` | — |
| `color` | `String` | `text` | NO | `"#F59E0B"` | — |
| `imageUrl` | `String?` | `text` | YES | — | — |
| `badgeEn` | `String?` | `text` | YES | — | — |
| `badgeHi` | `String?` | `text` | YES | — | — |
| `features` | `Json` | `jsonb` | NO | `"[]"` | — |
| `status` | `SeriesStatus` | `SeriesStatus` | NO | `DRAFT` | — |
| `featured` | `Boolean` | `bool` | NO | `false` | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `publishedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `exam` *(rel)* | `Exam?` | *(virtual)* | — | — | `@relation(fields: [examId], references: [id])` |
| `tests` *(rel)* | `SeriesTest[]` | *(virtual)* | — | — | `relation` |
| `enrollments` *(rel)* | `Enrollment[]` | *(virtual)* | — | — | `relation` |
| `reviews` *(rel)* | `SeriesReview[]` | *(virtual)* | — | — | `relation` |
| `bookmarks` *(rel)* | `SeriesBookmark[]` | *(virtual)* | — | — | `relation` |
| `views` *(rel)* | `SeriesView[]` | *(virtual)* | — | — | `relation` |
| `collectionItems` *(rel)* | `StoreCollectionItem[]` | *(virtual)* | — | — | `relation` |
| `discountEvents` *(rel)* | `StoreDiscountEventItem[]` | *(virtual)* | — | — | `relation` |

### `SeriesReview` (`schema.prisma:1405-1421`)

- **Primary Key:** `SeriesReview_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([seriesId, userId])`, `@@index([seriesId, createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `seriesId` | `String` | `text` | NO | — | FK -> `TestSeries.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `rating` | `Int` | `int4` | NO | — | — |
| `title` | `String?` | `text` | YES | — | — |
| `comment` | `String?` | `text` | YES | — | — |
| `verifiedPurchase` | `Boolean` | `bool` | NO | `false` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `series` *(rel)* | `TestSeries` | *(virtual)* | — | — | `@relation(fields: [seriesId], references: [id], onDelete: Cascade)` |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |

### `SeriesBookmark` (`schema.prisma:1423-1433`)

- **Primary Key:** `SeriesBookmark_pkey` (`("userId", "seriesId")`)
- **Schema Block Attributes:** `@@id([userId, seriesId])`, `@@index([userId, createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `seriesId` | `String` | `text` | NO | — | FK -> `TestSeries.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `series` *(rel)* | `TestSeries` | *(virtual)* | — | — | `@relation(fields: [seriesId], references: [id], onDelete: Cascade)` |

### `SeriesView` (`schema.prisma:1435-1445`)

- **Primary Key:** `SeriesView_pkey` (`("userId", "seriesId")`)
- **Schema Block Attributes:** `@@id([userId, seriesId])`, `@@index([userId, viewedAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `seriesId` | `String` | `text` | NO | — | FK -> `TestSeries.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `viewedAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `series` *(rel)* | `TestSeries` | *(virtual)* | — | — | `@relation(fields: [seriesId], references: [id], onDelete: Cascade)` |

### `StoreSection` (`schema.prisma:1447-1457`)

- **Primary Key:** `StoreSection_pkey` (`(key)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `key` | `String` | `text` | NO | — | PK |
| `titleEn` | `String` | `text` | NO | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `subtitleEn` | `String?` | `text` | YES | — | — |
| `subtitleHi` | `String?` | `text` | YES | — | — |
| `layoutVariant` | `String` | `text` | NO | `"CAROUSEL"` | — |
| `maxItems` | `Int` | `int4` | NO | `8` | — |
| `enabled` | `Boolean` | `bool` | NO | `true` | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |

### `StoreCollection` (`schema.prisma:1459-1485`)

- **Primary Key:** `StoreCollection_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([active, sortOrder])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `slug` | `String` | `text` | NO | — | UNIQUE |
| `titleEn` | `String` | `text` | NO | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `subtitleEn` | `String?` | `text` | YES | — | — |
| `subtitleHi` | `String?` | `text` | YES | — | — |
| `badgeEn` | `String?` | `text` | YES | — | — |
| `badgeHi` | `String?` | `text` | YES | — | — |
| `accentColor` | `String` | `text` | NO | `"#F59E0B"` | — |
| `ruleType` | `String` | `text` | NO | `"CURATED"` | — |
| `examId` | `String?` | `text` | YES | — | — |
| `subjectId` | `String?` | `text` | YES | — | — |
| `testKind` | `String?` | `text` | YES | — | — |
| `layoutVariant` | `String` | `text` | NO | `"CAROUSEL"` | — |
| `maxItems` | `Int` | `int4` | NO | `8` | — |
| `active` | `Boolean` | `bool` | NO | `true` | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `startsAt` | `DateTime?` | `timestamp` | YES | — | — |
| `endsAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `items` *(rel)* | `StoreCollectionItem[]` | *(virtual)* | — | — | `relation` |

### `StoreCollectionItem` (`schema.prisma:1487-1496`)

- **Primary Key:** `StoreCollectionItem_pkey` (`("collectionId", "seriesId")`)
- **Schema Block Attributes:** `@@id([collectionId, seriesId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `collectionId` | `String` | `text` | NO | — | FK -> `StoreCollection.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `seriesId` | `String` | `text` | NO | — | FK -> `TestSeries.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `collection` *(rel)* | `StoreCollection` | *(virtual)* | — | — | `@relation(fields: [collectionId], references: [id], onDelete: Cascade)` |
| `series` *(rel)* | `TestSeries` | *(virtual)* | — | — | `@relation(fields: [seriesId], references: [id], onDelete: Cascade)` |

### `StoreDiscountEvent` (`schema.prisma:1498-1527`)

- **Primary Key:** `StoreDiscountEvent_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([active, startsAt, endsAt])`, `@@index([priority])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `slug` | `String` | `text` | NO | — | UNIQUE |
| `titleEn` | `String` | `text` | NO | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `subtitleEn` | `String?` | `text` | YES | — | — |
| `subtitleHi` | `String?` | `text` | YES | — | — |
| `badgeEn` | `String?` | `text` | YES | — | — |
| `badgeHi` | `String?` | `text` | YES | — | — |
| `accentColor` | `String` | `text` | NO | `"#F59E0B"` | — |
| `bannerImageUrl` | `String?` | `text` | YES | — | — |
| `scopeType` | `String` | `text` | NO | `"ALL"` | — |
| `examId` | `String?` | `text` | YES | — | FK -> `Exam.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `discountType` | `String` | `text` | NO | `"PERCENT"` | — |
| `percentOff` | `Int?` | `int4` | YES | — | — |
| `amountOffPaise` | `Int?` | `int4` | YES | — | — |
| `stackWithCoupon` | `Boolean` | `bool` | NO | `false` | — |
| `priority` | `Int` | `int4` | NO | `0` | — |
| `active` | `Boolean` | `bool` | NO | `true` | — |
| `startsAt` | `DateTime` | `timestamp` | NO | — | — |
| `endsAt` | `DateTime` | `timestamp` | NO | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `exam` *(rel)* | `Exam?` | *(virtual)* | — | — | `@relation(fields: [examId], references: [id], onDelete: SetNull)` |
| `items` *(rel)* | `StoreDiscountEventItem[]` | *(virtual)* | — | — | `relation` |

### `StoreDiscountEventItem` (`schema.prisma:1529-1538`)

- **Primary Key:** `StoreDiscountEventItem_pkey` (`("eventId", "seriesId")`)
- **Schema Block Attributes:** `@@id([eventId, seriesId])`, `@@index([seriesId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `eventId` | `String` | `text` | NO | — | FK -> `StoreDiscountEvent.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `seriesId` | `String` | `text` | NO | — | FK -> `TestSeries.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `event` *(rel)* | `StoreDiscountEvent` | *(virtual)* | — | — | `@relation(fields: [eventId], references: [id], onDelete: Cascade)` |
| `series` *(rel)* | `TestSeries` | *(virtual)* | — | — | `@relation(fields: [seriesId], references: [id], onDelete: Cascade)` |

### `SeriesTest` (`schema.prisma:1540-1551`)

- **Primary Key:** `SeriesTest_pkey` (`("seriesId", "testId")`)
- **Schema Block Attributes:** `@@id([seriesId, testId])`, `@@index([testId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `seriesId` | `String` | `text` | NO | — | FK -> `TestSeries.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `testId` | `String` | `text` | NO | — | FK -> `Test.id` (ON DELETE `RESTRICT`, ON UPDATE `CASCADE`) |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `freePreview` | `Boolean` | `bool` | NO | `false` | — |
| `series` *(rel)* | `TestSeries` | *(virtual)* | — | — | `@relation(fields: [seriesId], references: [id], onDelete: Cascade)` |
| `test` *(rel)* | `Test` | *(virtual)* | — | — | `@relation(fields: [testId], references: [id])` |

### `Enrollment` (`schema.prisma:1559-1575`)

- **Primary Key:** `Enrollment_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([userId, seriesId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `RESTRICT`, ON UPDATE `CASCADE`) |
| `seriesId` | `String` | `text` | NO | — | FK -> `TestSeries.id` (ON DELETE `RESTRICT`, ON UPDATE `CASCADE`) |
| `source` | `EnrollmentSource` | `EnrollmentSource` | NO | — | — |
| `orderId` | `String?` | `text` | YES | — | UNIQUE; FK -> `Order.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `startsAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `expiresAt` | `DateTime` | `timestamp` | NO | — | — |
| `revokedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id])` |
| `series` *(rel)* | `TestSeries` | *(virtual)* | — | — | `@relation(fields: [seriesId], references: [id])` |
| `order` *(rel)* | `Order?` | *(virtual)* | — | — | `@relation(fields: [orderId], references: [id])` |

### `Coupon` (`schema.prisma:1577-1590`)

- **Primary Key:** `Coupon_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `code` | `String` | `text` | NO | — | UNIQUE |
| `descriptionEn` | `String?` | `text` | YES | — | — |
| `percentOff` | `Int?` | `int4` | YES | — | — |
| `amountOffPaise` | `Int?` | `int4` | YES | — | — |
| `maxUses` | `Int?` | `int4` | YES | — | — |
| `usedCount` | `Int` | `int4` | NO | `0` | — |
| `appliesTo` | `String` | `text` | NO | `"ALL"` | — |
| `startsAt` | `DateTime?` | `timestamp` | YES | — | — |
| `endsAt` | `DateTime?` | `timestamp` | YES | — | — |
| `active` | `Boolean` | `bool` | NO | `true` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |

### `Order` (`schema.prisma:1609-1642`)

- **Primary Key:** `Order_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([userId, createdAt])`, `@@index([status])`, `@@index([createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `receiptNo` | `String` | `text` | NO | — | UNIQUE |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `RESTRICT`, ON UPDATE `CASCADE`) |
| `kind` | `OrderKind` | `OrderKind` | NO | — | — |
| `refId` | `String` | `text` | NO | — | — |
| `descriptionEn` | `String` | `text` | NO | — | — |
| `amountPaise` | `Int` | `int4` | NO | — | — |
| `discountPaise` | `Int` | `int4` | NO | `0` | — |
| `couponCode` | `String?` | `text` | YES | — | — |
| `currency` | `String` | `text` | NO | `"INR"` | — |
| `status` | `OrderStatus` | `OrderStatus` | NO | `CREATED` | — |
| `provider` | `String` | `text` | NO | — | — |
| `providerOrderId` | `String?` | `text` | YES | — | UNIQUE |
| `providerPaymentId` | `String?` | `text` | YES | — | — |
| `checkoutUrl` | `String?` | `text` | YES | — | — |
| `idempotencyKey` | `String` | `text` | NO | — | UNIQUE |
| `purchaseSnapshot` | `Json?` | `jsonb` | YES | — | — |
| `failureReason` | `String?` | `text` | YES | — | — |
| `paidAt` | `DateTime?` | `timestamp` | YES | — | — |
| `expiresAt` | `DateTime` | `timestamp` | NO | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id])` |
| `registration` *(rel)* | `Registration?` | *(virtual)* | — | — | `relation` |
| `enrollment` *(rel)* | `Enrollment?` | *(virtual)* | — | — | `relation` |
| `refunds` *(rel)* | `Refund[]` | *(virtual)* | — | — | `relation` |
| `events` *(rel)* | `PaymentEvent[]` | *(virtual)* | — | — | `relation` |

### `PaymentEvent` (`schema.prisma:1645-1660`)

- **Primary Key:** `PaymentEvent_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([provider, eventId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `provider` | `String` | `text` | NO | — | — |
| `eventId` | `String` | `text` | NO | — | — |
| `type` | `String` | `text` | NO | — | — |
| `orderId` | `String?` | `text` | YES | — | FK -> `Order.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `signatureValid` | `Boolean` | `bool` | NO | — | — |
| `payload` | `Json` | `jsonb` | NO | — | — |
| `processedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `error` | `String?` | `text` | YES | — | — |
| `receivedAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `order` *(rel)* | `Order?` | *(virtual)* | — | — | `@relation(fields: [orderId], references: [id])` |

### `Refund` (`schema.prisma:1670-1687`)

- **Primary Key:** `Refund_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([orderId])`, `@@index([status, createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `orderId` | `String` | `text` | NO | — | FK -> `Order.id` (ON DELETE `RESTRICT`, ON UPDATE `CASCADE`) |
| `amountPaise` | `Int` | `int4` | NO | — | — |
| `reason` | `String` | `text` | NO | — | — |
| `status` | `RefundStatus` | `RefundStatus` | NO | `REQUESTED` | — |
| `requestedBy` | `String` | `text` | NO | — | — |
| `approvedById` | `String?` | `text` | YES | — | — |
| `secondApproverId` | `String?` | `text` | YES | — | — |
| `providerRefundId` | `String?` | `text` | YES | — | — |
| `processedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `order` *(rel)* | `Order` | *(virtual)* | — | — | `@relation(fields: [orderId], references: [id])` |

### `LedgerEntry` (`schema.prisma:1690-1705`)

- **Primary Key:** `LedgerEntry_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([txnId])`, `@@index([account])`, `@@index([orderId])`, `@@index([createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `txnId` | `String` | `text` | NO | — | — |
| `account` | `String` | `text` | NO | — | — |
| `debitPaise` | `Int` | `int4` | NO | `0` | — |
| `creditPaise` | `Int` | `int4` | NO | `0` | — |
| `orderId` | `String?` | `text` | YES | — | — |
| `tournamentId` | `String?` | `text` | YES | — | — |
| `memo` | `String` | `text` | NO | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |

### `ResultVersion` (`schema.prisma:1715-1729`)

- **Primary Key:** `ResultVersion_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([tournamentId, version])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `tournamentId` | `String` | `text` | NO | — | FK -> `Tournament.id` (ON DELETE `RESTRICT`, ON UPDATE `CASCADE`) |
| `version` | `Int` | `int4` | NO | — | — |
| `status` | `ResultStatus` | `ResultStatus` | NO | — | — |
| `notes` | `String?` | `text` | YES | — | — |
| `publishedById` | `String?` | `text` | YES | — | — |
| `publishedAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `verifyCode` | `String` | `text` | NO | — | UNIQUE |
| `tournament` *(rel)* | `Tournament` | *(virtual)* | — | — | `@relation(fields: [tournamentId], references: [id])` |
| `entries` *(rel)* | `ResultEntry[]` | *(virtual)* | — | — | `relation` |

### `ResultEntry` (`schema.prisma:1739-1764`)

- **Primary Key:** `ResultEntry_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([versionId, userId])`, `@@index([versionId, rank])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `versionId` | `String` | `text` | NO | — | FK -> `ResultVersion.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `userId` | `String` | `text` | NO | — | — |
| `attemptId` | `String` | `text` | NO | — | — |
| `rank` | `Int?` | `int4` | YES | — | — |
| `score` | `Float` | `float8` | NO | — | — |
| `adjustment` | `Float` | `float8` | NO | `0` | — |
| `adjustReason` | `String?` | `text` | YES | — | — |
| `accuracy` | `Float` | `float8` | NO | — | — |
| `timeTakenSec` | `Int` | `int4` | NO | — | — |
| `submittedAt` | `DateTime` | `timestamp` | NO | — | — |
| `percentile` | `Float?` | `float8` | YES | — | — |
| `disqualified` | `Boolean` | `bool` | NO | `false` | — |
| `dqReason` | `String?` | `text` | YES | — | — |
| `rewardEn` | `String?` | `text` | YES | — | — |
| `rewardHi` | `String?` | `text` | YES | — | — |
| `rewardPaise` | `Int` | `int4` | NO | `0` | — |
| `rewardStatus` | `RewardStatus` | `RewardStatus` | NO | `NONE` | — |
| `payoutRef` | `String?` | `text` | YES | — | — |
| `version` *(rel)* | `ResultVersion` | *(virtual)* | — | — | `@relation(fields: [versionId], references: [id], onDelete: Cascade)` |

### `XpEvent` (`schema.prisma:1768-1780`)

- **Primary Key:** `XpEvent_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([userId, reason, refId])`, `@@index([userId, createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `amount` | `Int` | `int4` | NO | — | — |
| `reason` | `String` | `text` | NO | — | — |
| `refId` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |

### `Notification` (`schema.prisma:1782-1810`)

- **Primary Key:** `Notification_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([userId, createdAt])`, `@@index([campaignId])`, `@@index([batchId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String?` | `text` | YES | — | — |
| `tournamentId` | `String?` | `text` | YES | — | — |
| `category` | `String` | `text` | NO | `"ACCOUNT"` | — |
| `eventKey` | `String?` | `text` | YES | — | — |
| `campaignId` | `String?` | `text` | YES | — | FK -> `NotificationCampaign.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `batchId` | `String?` | `text` | YES | — | — |
| `inbox` | `Boolean` | `bool` | NO | `true` | — |
| `data` | `Json?` | `jsonb` | YES | — | — |
| `titleEn` | `String` | `text` | NO | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `bodyEn` | `String` | `text` | NO | — | — |
| `bodyHi` | `String?` | `text` | YES | — | — |
| `link` | `String?` | `text` | YES | — | — |
| `createdById` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `reads` *(rel)* | `NotificationRead[]` | *(virtual)* | — | — | `relation` |
| `campaign` *(rel)* | `NotificationCampaign?` | *(virtual)* | — | — | `@relation(fields: [campaignId], references: [id])` |
| `outbox` *(rel)* | `PushOutbox[]` | *(virtual)* | — | — | `relation` |

### `NotificationRead` (`schema.prisma:1812-1822`)

- **Primary Key:** `NotificationRead_pkey` (`("notificationId", "userId")`)
- **Schema Block Attributes:** `@@id([notificationId, userId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `notificationId` | `String` | `text` | NO | — | FK -> `Notification.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `readAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `openedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `notification` *(rel)* | `Notification` | *(virtual)* | — | — | `@relation(fields: [notificationId], references: [id], onDelete: Cascade)` |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |

### `Faq` (`schema.prisma:1824-1833`)

- **Primary Key:** `Faq_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `category` | `String` | `text` | NO | `"GENERAL"` | — |
| `questionEn` | `String` | `text` | NO | — | — |
| `questionHi` | `String?` | `text` | YES | — | — |
| `answerEn` | `String` | `text` | NO | — | — |
| `answerHi` | `String?` | `text` | YES | — | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `active` | `Boolean` | `bool` | NO | `true` | — |

### `SupportTicket` (`schema.prisma:1850-1866`)

- **Primary Key:** `SupportTicket_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([status, updatedAt])`, `@@index([userId, createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `RESTRICT`, ON UPDATE `CASCADE`) |
| `category` | `TicketCategory` | `TicketCategory` | NO | — | — |
| `subject` | `String` | `text` | NO | — | — |
| `status` | `TicketStatus` | `TicketStatus` | NO | `OPEN` | — |
| `tournamentId` | `String?` | `text` | YES | — | — |
| `orderId` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id])` |
| `messages` *(rel)* | `TicketMessage[]` | *(virtual)* | — | — | `relation` |

### `TicketMessage` (`schema.prisma:1868-1877`)

- **Primary Key:** `TicketMessage_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `ticketId` | `String` | `text` | NO | — | FK -> `SupportTicket.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `fromAdmin` | `Boolean` | `bool` | NO | — | — |
| `authorId` | `String` | `text` | NO | — | — |
| `body` | `String` | `text` | NO | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `ticket` *(rel)* | `SupportTicket` | *(virtual)* | — | — | `@relation(fields: [ticketId], references: [id], onDelete: Cascade)` |

### `PushDevice` (`schema.prisma:1886-1902`)

- **Primary Key:** `PushDevice_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([userId, active])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `token` | `String` | `text` | NO | — | UNIQUE |
| `provider` | `PushProvider` | `PushProvider` | NO | — | — |
| `platform` | `String` | `text` | NO | — | — |
| `appVersion` | `String?` | `text` | YES | — | — |
| `locale` | `String?` | `text` | YES | — | — |
| `active` | `Boolean` | `bool` | NO | `true` | — |
| `lastSeenAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `deliveries` *(rel)* | `PushDelivery[]` | *(virtual)* | — | — | `relation` |

### `NotificationTemplate` (`schema.prisma:1905-1916`)

- **Primary Key:** `NotificationTemplate_pkey` (`(key)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `key` | `String` | `text` | NO | — | PK |
| `titleEn` | `String` | `text` | NO | — | — |
| `titleHi` | `String` | `text` | NO | — | — |
| `bodyEn` | `String` | `text` | NO | — | — |
| `bodyHi` | `String` | `text` | NO | — | — |
| `push` | `Boolean` | `bool` | NO | — | — |
| `inbox` | `Boolean` | `bool` | NO | — | — |
| `enabled` | `Boolean` | `bool` | NO | `true` | — |
| `updatedById` | `String?` | `text` | YES | — | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |

### `NotificationSetting` (`schema.prisma:1919-1927`)

- **Primary Key:** `NotificationSetting_pkey` (`("userId", category)`)
- **Schema Block Attributes:** `@@id([userId, category])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `category` | `String` | `text` | NO | — | — |
| `push` | `Boolean` | `bool` | NO | — | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |

### `PushOutbox` (`schema.prisma:1937-1959`)

- **Primary Key:** `PushOutbox_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([status, nextAttemptAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `notificationId` | `String` | `text` | NO | — | FK -> `Notification.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `audience` | `String` | `text` | NO | — | — |
| `userId` | `String?` | `text` | YES | — | — |
| `userIds` | `String[]` | `text[]` | NO / **PG: YES** | — | — |
| `tournamentId` | `String?` | `text` | YES | — | — |
| `status` | `OutboxStatus` | `OutboxStatus` | NO | `PENDING` | — |
| `attempts` | `Int` | `int4` | NO | `0` | — |
| `nextAttemptAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `cursor` | `String?` | `text` | YES | — | — |
| `sent` | `Int` | `int4` | NO | `0` | — |
| `failed` | `Int` | `int4` | NO | `0` | — |
| `skipped` | `Int` | `int4` | NO | `0` | — |
| `error` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `finishedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `notification` *(rel)* | `Notification` | *(virtual)* | — | — | `@relation(fields: [notificationId], references: [id], onDelete: Cascade)` |
| `deliveries` *(rel)* | `PushDelivery[]` | *(virtual)* | — | — | `relation` |

### `PushDelivery` (`schema.prisma:1968-1983`)

- **Primary Key:** `PushDelivery_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([outboxId])`, `@@index([createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `outboxId` | `String` | `text` | NO | — | FK -> `PushOutbox.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `deviceId` | `String?` | `text` | YES | — | FK -> `PushDevice.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `userId` | `String` | `text` | NO | — | — |
| `provider` | `String` | `text` | NO | — | — |
| `status` | `DeliveryStatus` | `DeliveryStatus` | NO | — | — |
| `error` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `outbox` *(rel)* | `PushOutbox` | *(virtual)* | — | — | `@relation(fields: [outboxId], references: [id], onDelete: Cascade)` |
| `device` *(rel)* | `PushDevice?` | *(virtual)* | — | — | `@relation(fields: [deviceId], references: [id], onDelete: SetNull)` |

### `NotificationCampaign` (`schema.prisma:1993-2016`)

- **Primary Key:** `NotificationCampaign_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([status, sendAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `audience` | `String` | `text` | NO | — | — |
| `filter` | `Json` | `jsonb` | NO | — | — |
| `category` | `String` | `text` | NO | — | — |
| `titleEn` | `String` | `text` | NO | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `bodyEn` | `String` | `text` | NO | — | — |
| `bodyHi` | `String?` | `text` | YES | — | — |
| `link` | `String?` | `text` | YES | — | — |
| `push` | `Boolean` | `bool` | NO | — | — |
| `inbox` | `Boolean` | `bool` | NO | — | — |
| `sendAt` | `DateTime` | `timestamp` | NO | — | — |
| `status` | `CampaignStatus` | `CampaignStatus` | NO | `SCHEDULED` | — |
| `targetCount` | `Int` | `int4` | NO | `0` | — |
| `error` | `String?` | `text` | YES | — | — |
| `createdById` | `String` | `text` | NO | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `sentAt` | `DateTime?` | `timestamp` | YES | — | — |
| `notifications` *(rel)* | `Notification[]` | *(virtual)* | — | — | `relation` |

### `ReminderLog` (`schema.prisma:2019-2022`)

- **Primary Key:** `ReminderLog_pkey` (`(key)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `key` | `String` | `text` | NO | — | PK |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |

### `BotPersona` (`schema.prisma:2026-2042`)

- **Primary Key:** `BotPersona_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `name` | `String` | `text` | NO | — | — |
| `city` | `String?` | `text` | YES | — | — |
| `color` | `String` | `text` | NO | `"#8B5CF6"` | — |
| `ratingMin` | `Int` | `int4` | NO | — | — |
| `ratingMax` | `Int` | `int4` | NO | — | — |
| `coinBalance` | `Int` | `int4` | NO | `1000` | — |
| `paidDormant` | `Boolean` | `bool` | NO | `false` | — |
| `paidWins` | `Int` | `int4` | NO | `0` | — |
| `paidLosses` | `Int` | `int4` | NO | `0` | — |
| `active` | `Boolean` | `bool` | NO | `true` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `duels` *(rel)* | `Duel[]` | *(virtual)* | — | — | `relation` |
| `duelRooms` *(rel)* | `DuelRoom[]` | *(virtual)* | — | — | `relation` |

### `Duel` (`schema.prisma:2058-2091`)

- **Primary Key:** `Duel_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([playerAId, createdAt])`, `@@index([playerBId, createdAt])`, `@@index([status])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `mode` | `DuelMode` | `DuelMode` | NO | `RANKED` | — |
| `status` | `DuelStatus` | `DuelStatus` | NO | `WAITING` | — |
| `examId` | `String?` | `text` | YES | — | — |
| `inviteCode` | `String?` | `text` | YES | — | UNIQUE |
| `playerAId` | `String` | `text` | NO | — | — |
| `playerBId` | `String?` | `text` | YES | — | — |
| `botPersonaId` | `String?` | `text` | YES | — | FK -> `BotPersona.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `botRating` | `Int?` | `int4` | YES | — | — |
| `botSeed` | `String?` | `text` | YES | — | — |
| `paper` | `Json?` | `jsonb` | YES | — | — |
| `questionCount` | `Int` | `int4` | NO | — | — |
| `secondsPerQuestion` | `Int` | `int4` | NO | — | — |
| `scoreA` | `Int` | `int4` | NO | `0` | — |
| `scoreB` | `Int` | `int4` | NO | `0` | — |
| `winner` | `String?` | `text` | YES | — | — |
| `ratingABefore` | `Int?` | `int4` | YES | — | — |
| `ratingAAfter` | `Int?` | `int4` | YES | — | — |
| `ratingBBefore` | `Int?` | `int4` | YES | — | — |
| `ratingBAfter` | `Int?` | `int4` | YES | — | — |
| `rematchOfId` | `String?` | `text` | YES | — | — |
| `startedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `finishedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `botPersona` *(rel)* | `BotPersona?` | *(virtual)* | — | — | `@relation(fields: [botPersonaId], references: [id])` |
| `answers` *(rel)* | `DuelAnswer[]` | *(virtual)* | — | — | `relation` |

### `DuelAnswer` (`schema.prisma:2093-2107`)

- **Primary Key:** `DuelAnswer_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([duelId, side, questionIndex])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `duelId` | `String` | `text` | NO | — | FK -> `Duel.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `side` | `String` | `text` | NO | — | — |
| `questionIndex` | `Int` | `int4` | NO | — | — |
| `selectedLabels` | `String[]` | `text[]` | NO / **PG: YES** | — | — |
| `isCorrect` | `Boolean` | `bool` | NO | — | — |
| `timeMs` | `Int` | `int4` | NO | — | — |
| `points` | `Int` | `int4` | NO | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `duel` *(rel)* | `Duel` | *(virtual)* | — | — | `@relation(fields: [duelId], references: [id], onDelete: Cascade)` |

### `Wallet` (`schema.prisma:2113-2126`)

- **Primary Key:** `Wallet_pkey` (`("userId")`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `userId` | `String` | `text` | NO | — | PK; FK -> `User.id` (ON DELETE `RESTRICT`, ON UPDATE `CASCADE`) |
| `purchased` | `Int` | `int4` | NO | `0` | — |
| `earned` | `Int` | `int4` | NO | `0` | — |
| `held` | `Int` | `int4` | NO | `0` | — |
| `lifetimePurchased` | `Int` | `int4` | NO | `0` | — |
| `lifetimeEarned` | `Int` | `int4` | NO | `0` | — |
| `frozen` | `Boolean` | `bool` | NO | `false` | — |
| `frozenReason` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id])` |

### `WalletTxn` (`schema.prisma:2147-2168`)

- **Primary Key:** `WalletTxn_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([userId, createdAt])`, `@@index([refType, refId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `RESTRICT`, ON UPDATE `CASCADE`) |
| `type` | `WalletTxnType` | `WalletTxnType` | NO | — | — |
| `purchasedDelta` | `Int` | `int4` | NO | `0` | — |
| `earnedDelta` | `Int` | `int4` | NO | `0` | — |
| `heldDelta` | `Int` | `int4` | NO | `0` | — |
| `purchasedAfter` | `Int` | `int4` | NO | — | — |
| `earnedAfter` | `Int` | `int4` | NO | — | — |
| `heldAfter` | `Int` | `int4` | NO | — | — |
| `memo` | `String` | `text` | NO | — | — |
| `refType` | `String?` | `text` | YES | — | — |
| `refId` | `String?` | `text` | YES | — | — |
| `actorId` | `String?` | `text` | YES | — | — |
| `idempotencyKey` | `String?` | `text` | YES | — | UNIQUE |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id])` |

### `CoinPack` (`schema.prisma:2170-2183`)

- **Primary Key:** `CoinPack_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `titleEn` | `String` | `text` | NO | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `coins` | `Int` | `int4` | NO | — | — |
| `bonusCoins` | `Int` | `int4` | NO | `0` | — |
| `pricePaise` | `Int` | `int4` | NO | — | — |
| `badgeEn` | `String?` | `text` | YES | — | — |
| `badgeHi` | `String?` | `text` | YES | — | — |
| `active` | `Boolean` | `bool` | NO | `true` | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |

### `RewardItem` (`schema.prisma:2192-2222`)

- **Primary Key:** `RewardItem_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `kind` | `RewardKind` | `RewardKind` | NO | — | — |
| `titleEn` | `String` | `text` | NO | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `descriptionEn` | `String?` | `text` | YES | — | — |
| `descriptionHi` | `String?` | `text` | YES | — | — |
| `termsEn` | `String?` | `text` | YES | — | — |
| `termsHi` | `String?` | `text` | YES | — | — |
| `imageUrl` | `String?` | `text` | YES | — | — |
| `brand` | `String?` | `text` | YES | — | — |
| `coinCost` | `Int` | `int4` | NO | — | — |
| `valuePaise` | `Int` | `int4` | NO | `0` | — |
| `costPaise` | `Int` | `int4` | NO | `0` | — |
| `variants` | `String[]` | `text[]` | NO / **PG: YES** | `[]` | — |
| `stock` | `Int?` | `int4` | YES | — | — |
| `perUserLimit` | `Int?` | `int4` | YES | — | — |
| `requiresAddress` | `Boolean` | `bool` | NO | `false` | — |
| `allowPurchasedCoins` | `Boolean` | `bool` | NO | `true` | — |
| `autoApprove` | `Boolean` | `bool` | NO | `false` | — |
| `active` | `Boolean` | `bool` | NO | `true` | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `codes` *(rel)* | `VoucherCode[]` | *(virtual)* | — | — | `relation` |
| `redemptions` *(rel)* | `Redemption[]` | *(virtual)* | — | — | `relation` |

### `VoucherCode` (`schema.prisma:2224-2237`)

- **Primary Key:** `VoucherCode_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([rewardId, code])`, `@@index([rewardId, redemptionId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `rewardId` | `String` | `text` | NO | — | FK -> `RewardItem.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `code` | `String` | `text` | NO | — | — |
| `pin` | `String?` | `text` | YES | — | — |
| `expiresAt` | `DateTime?` | `timestamp` | YES | — | — |
| `redemptionId` | `String?` | `text` | YES | — | UNIQUE |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `reward` *(rel)* | `RewardItem` | *(virtual)* | — | — | `@relation(fields: [rewardId], references: [id], onDelete: Cascade)` |

### `Redemption` (`schema.prisma:2248-2279`)

- **Primary Key:** `Redemption_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([status, createdAt])`, `@@index([userId, createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `RESTRICT`, ON UPDATE `CASCADE`) |
| `rewardId` | `String` | `text` | NO | — | FK -> `RewardItem.id` (ON DELETE `RESTRICT`, ON UPDATE `CASCADE`) |
| `coins` | `Int` | `int4` | NO | — | — |
| `fromPurchased` | `Int` | `int4` | NO | — | — |
| `fromEarned` | `Int` | `int4` | NO | — | — |
| `status` | `RedemptionStatus` | `RedemptionStatus` | NO | `PENDING` | — |
| `variant` | `String?` | `text` | YES | — | — |
| `shippingAddress` | `Json?` | `jsonb` | YES | — | — |
| `upiVpa` | `String?` | `text` | YES | — | — |
| `voucherCode` | `String?` | `text` | YES | — | — |
| `voucherPin` | `String?` | `text` | YES | — | — |
| `payoutRef` | `String?` | `text` | YES | — | — |
| `carrier` | `String?` | `text` | YES | — | — |
| `trackingNo` | `String?` | `text` | YES | — | — |
| `adminNote` | `String?` | `text` | YES | — | — |
| `rejectReason` | `String?` | `text` | YES | — | — |
| `costPaise` | `Int` | `int4` | NO | `0` | — |
| `idempotencyKey` | `String` | `text` | NO | — | UNIQUE |
| `reviewedById` | `String?` | `text` | YES | — | — |
| `reviewedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `fulfilledAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id])` |
| `reward` *(rel)* | `RewardItem` | *(virtual)* | — | — | `@relation(fields: [rewardId], references: [id])` |

### `ProctorSession` (`schema.prisma:2309-2355`)

- **Primary Key:** `ProctorSession_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([tournamentId, status])`, `@@index([status, lastSeenAt])`, `@@index([userId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `attemptId` | `String` | `text` | NO | — | UNIQUE; FK -> `Attempt.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `RESTRICT`, ON UPDATE `CASCADE`) |
| `tournamentId` | `String?` | `text` | YES | — | — |
| `testId` | `String` | `text` | NO | — | — |
| `mode` | `ProctorMode` | `ProctorMode` | NO | — | — |
| `status` | `ProctorSessionStatus` | `ProctorSessionStatus` | NO | `ACTIVE` | — |
| `consentAt` | `DateTime` | `timestamp` | NO | — | — |
| `consentVersion` | `String` | `text` | NO | — | — |
| `device` | `Json?` | `jsonb` | YES | — | — |
| `integrity` | `Json?` | `jsonb` | YES | — | — |
| `deviceId` | `String?` | `text` | YES | — | — |
| `riskScore` | `Int` | `int4` | NO | `0` | — |
| `warningCount` | `Int` | `int4` | NO | `0` | — |
| `flagCount` | `Int` | `int4` | NO | `0` | — |
| `appState` | `String?` | `text` | YES | — | — |
| `questionIndex` | `Int?` | `int4` | YES | — | — |
| `answered` | `Int` | `int4` | NO | `0` | — |
| `faces` | `Int?` | `int4` | YES | — | — |
| `snapshotKey` | `String?` | `text` | YES | — | — |
| `snapshotAt` | `DateTime?` | `timestamp` | YES | — | — |
| `lastSeenAt` | `DateTime?` | `timestamp` | YES | — | — |
| `liveRequested` | `Boolean` | `bool` | NO | `false` | — |
| `attestation` | `Json?` | `jsonb` | YES | — | — |
| `attestedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `liveRoom` | `String?` | `text` | YES | — | — |
| `consent` | `Json?` | `jsonb` | YES | — | — |
| `network` | `Json?` | `jsonb` | YES | — | — |
| `features` | `Json?` | `jsonb` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `endedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `attempt` *(rel)* | `Attempt` | *(virtual)* | — | — | `@relation(fields: [attemptId], references: [id], onDelete: Cascade)` |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id])` |
| `flags` *(rel)* | `ProctorFlag[]` | *(virtual)* | — | — | `relation` |
| `actions` *(rel)* | `ProctorAction[]` | *(virtual)* | — | — | `relation` |
| `snapshots` *(rel)* | `ProctorSnapshot[]` | *(virtual)* | — | — | `relation` |

### `ProctorFlag` (`schema.prisma:2357-2385`)

- **Primary Key:** `ProctorFlag_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([status, severity, createdAt])`, `@@index([sessionId, createdAt])`, `@@index([tournamentId, status])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `sessionId` | `String` | `text` | NO | — | FK -> `ProctorSession.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `attemptId` | `String` | `text` | NO | — | — |
| `userId` | `String` | `text` | NO | — | — |
| `tournamentId` | `String?` | `text` | YES | — | — |
| `type` | `String` | `text` | NO | — | — |
| `severity` | `FlagSeverity` | `FlagSeverity` | NO | — | — |
| `source` | `String` | `text` | NO | — | — |
| `confidence` | `Float?` | `float8` | YES | — | — |
| `message` | `String` | `text` | NO | — | — |
| `details` | `Json` | `jsonb` | NO | `"{}"` | — |
| `evidence` | `Json` | `jsonb` | NO | `"[]"` | — |
| `points` | `Int` | `int4` | NO | `0` | — |
| `status` | `FlagStatus` | `FlagStatus` | NO | `OPEN` | — |
| `reviewedById` | `String?` | `text` | YES | — | — |
| `reviewedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `reviewNote` | `String?` | `text` | YES | — | — |
| `occurredAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `session` *(rel)* | `ProctorSession` | *(virtual)* | — | — | `@relation(fields: [sessionId], references: [id], onDelete: Cascade)` |

### `ProctorAction` (`schema.prisma:2401-2416`)

- **Primary Key:** `ProctorAction_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([sessionId, createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `sessionId` | `String` | `text` | NO | — | FK -> `ProctorSession.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `userId` | `String` | `text` | NO | — | — |
| `type` | `ProctorActionType` | `ProctorActionType` | NO | — | — |
| `actor` | `String` | `text` | NO | — | — |
| `adminId` | `String?` | `text` | YES | — | — |
| `flagId` | `String?` | `text` | YES | — | — |
| `message` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `session` *(rel)* | `ProctorSession` | *(virtual)* | — | — | `@relation(fields: [sessionId], references: [id], onDelete: Cascade)` |

### `ProctorSnapshot` (`schema.prisma:2418-2429`)

- **Primary Key:** `ProctorSnapshot_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([sessionId, takenAt])`, `@@index([takenAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `sessionId` | `String` | `text` | NO | — | FK -> `ProctorSession.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `key` | `String` | `text` | NO | — | — |
| `faces` | `Int?` | `int4` | YES | — | — |
| `takenAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `session` *(rel)* | `ProctorSession` | *(virtual)* | — | — | `@relation(fields: [sessionId], references: [id], onDelete: Cascade)` |

### `AttestedKey` (`schema.prisma:2432-2444`)

- **Primary Key:** `AttestedKey_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([userId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `keyId` | `String` | `text` | NO | — | UNIQUE |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `publicKey` | `String` | `text` | NO | — | — |
| `counter` | `Int` | `int4` | NO | `0` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `lastUsedAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |

### `BannedDevice` (`schema.prisma:2447-2458`)

- **Primary Key:** `BannedDevice_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([userId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `deviceHash` | `String` | `text` | NO | — | UNIQUE |
| `userId` | `String?` | `text` | YES | — | — |
| `reason` | `String` | `text` | NO | — | — |
| `adminId` | `String?` | `text` | YES | — | — |
| `sessionId` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `liftedAt` | `DateTime?` | `timestamp` | YES | — | — |

### `DuelOffer` (`schema.prisma:2480-2499`)

- **Primary Key:** `DuelOffer_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([status])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `titleEn` | `String` | `text` | NO | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `examId` | `String?` | `text` | YES | — | — |
| `entryCoins` | `Int` | `int4` | NO | — | — |
| `prizeCoins` | `Int` | `int4` | NO | — | — |
| `questionCount` | `Int` | `int4` | NO | — | — |
| `secondsPerQuestion` | `Int` | `int4` | NO | — | — |
| `status` | `DuelOfferStatus` | `DuelOfferStatus` | NO | `DRAFT` | — |
| `eligibility` | `Json` | `jsonb` | NO | `"{}"` | — |
| `createdById` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `rooms` *(rel)* | `DuelRoom[]` | *(virtual)* | — | — | `relation` |

### `DuelRoom` (`schema.prisma:2501-2533`)

- **Primary Key:** `DuelRoom_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([offerId, seq])`, `@@index([offerId, status])`, `@@index([playerAId])`, `@@index([playerBId])`, `@@index([botPersonaId])`, `@@index([status, waitingUntil])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `offerId` | `String` | `text` | NO | — | FK -> `DuelOffer.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `seq` | `Int` | `int4` | NO | — | — |
| `status` | `DuelRoomStatus` | `DuelRoomStatus` | NO | `OPEN` | — |
| `entryCoins` | `Int` | `int4` | NO | — | — |
| `prizeCoins` | `Int` | `int4` | NO | — | — |
| `playerAId` | `String?` | `text` | YES | — | — |
| `playerBId` | `String?` | `text` | YES | — | — |
| `botPersonaId` | `String?` | `text` | YES | — | FK -> `BotPersona.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `duelId` | `String?` | `text` | YES | — | UNIQUE |
| `cycle` | `Int` | `int4` | NO | `0` | — |
| `winnerId` | `String?` | `text` | YES | — | — |
| `waitingUntil` | `DateTime?` | `timestamp` | YES | — | — |
| `readyBy` | `DateTime?` | `timestamp` | YES | — | — |
| `matchedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `settledAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `offer` *(rel)* | `DuelOffer` | *(virtual)* | — | — | `@relation(fields: [offerId], references: [id], onDelete: Cascade)` |
| `botPersona` *(rel)* | `BotPersona?` | *(virtual)* | — | — | `@relation(fields: [botPersonaId], references: [id], onDelete: SetNull)` |

### `ReferralCommission` (`schema.prisma:2535-2551`)

- **Primary Key:** `ReferralCommission_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([userId, createdAt])`, `@@index([sourceUserId])`, `@@index([redemptionId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `sourceUserId` | `String` | `text` | NO | — | — |
| `redemptionId` | `String?` | `text` | YES | — | — |
| `tier` | `String` | `text` | NO | — | — |
| `percent` | `Float` | `float8` | NO | — | — |
| `amountPaise` | `Int` | `int4` | NO | — | — |
| `coinsAwarded` | `Int` | `int4` | NO | — | — |
| `status` | `String` | `text` | NO | `"CREDITED"` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |

### `PetPreference` (`schema.prisma:2553-2564`)

- **Primary Key:** `PetPreference_pkey` (`("userId")`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `userId` | `String` | `text` | NO | — | PK; FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `NO ACTION`) |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `hidden` | `Boolean` | `bool` | NO | `false` | — |
| `paused` | `Boolean` | `bool` | NO | `false` | — |
| `reducedMotion` | `Boolean` | `bool` | NO | `false` | — |
| `muted` | `Boolean` | `bool` | NO | `true` | — |
| `promotionsDisabled` | `Boolean` | `bool` | NO | `false` | — |
| `personalizationConsent` | `Boolean` | `bool` | NO | `true` | — |
| `telemetryConsent` | `Boolean` | `bool` | NO | `true` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |

### `PetTutorialHistory` (`schema.prisma:2566-2574`)

- **Primary Key:** `PetTutorialHistory_pkey` (`("userId", "tutorialId")`)
- **Schema Block Attributes:** `@@id([userId, tutorialId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `NO ACTION`) |
| `tutorialId` | `String` | `text` | NO | — | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `status` | `String` | `text` | NO | — | — |
| `version` | `Int` | `int4` | NO | `1` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |

### `PetEvent` (`schema.prisma:2576-2597`)

- **Primary Key:** `PetEvent_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([createdAt, event])`, `@@index([userId, createdAt])`, `@@index([userId, event, dedupeKey, createdAt])`, `@@index([sessionId])`, `@@index([campaignId, createdAt])`, `@@index([deliveryId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `NO ACTION`) |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `event` | `String` | `text` | NO | — | — |
| `tutorialId` | `String?` | `text` | YES | — | — |
| `route` | `String` | `text` | NO | — | — |
| `experiment` | `String` | `text` | NO | — | — |
| `dedupeKey` | `String?` | `text` | YES | — | — |
| `sessionId` | `String?` | `text` | YES | — | — |
| `campaignId` | `String?` | `text` | YES | — | — |
| `variantId` | `String?` | `text` | YES | — | — |
| `deliveryId` | `String?` | `text` | YES | — | — |
| `meta` | `Json?` | `jsonb` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |

### `PetState` (`schema.prisma:2599-2611`)

- **Primary Key:** `PetState_pkey` (`("userId")`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `userId` | `String` | `text` | NO | — | PK; FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `sessionsCount` | `Int` | `int4` | NO | `0` | — |
| `lastRoute` | `String?` | `text` | YES | — | — |
| `lastGreetedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `lastProactiveAt` | `DateTime?` | `timestamp` | YES | — | — |
| `suppressedUntil` | `DateTime?` | `timestamp` | YES | — | — |
| `dismissalCounts` | `Json` | `jsonb` | NO | `"{}"` | — |
| `topicInterests` | `Json` | `jsonb` | NO | `"{}"` | — |
| `abandonedFlows` | `Json` | `jsonb` | NO | `"{}"` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` / PG: `CURRENT_TIMESTAMP` | — |

### `PetDelivery` (`schema.prisma:2613-2633`)

- **Primary Key:** `PetDelivery_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([userId, shownAt])`, `@@index([userId, sourceId, shownAt])`, `@@index([userId, sessionId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `sessionId` | `String?` | `text` | YES | — | — |
| `sourceKind` | `String` | `text` | NO | — | — |
| `sourceId` | `String` | `text` | NO | — | — |
| `variantId` | `String?` | `text` | YES | — | — |
| `actionId` | `String?` | `text` | YES | — | — |
| `route` | `String` | `text` | NO | — | — |
| `shownAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `clickedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `dismissedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `ignoredAt` | `DateTime?` | `timestamp` | YES | — | — |
| `outcomeKind` | `String?` | `text` | YES | — | — |
| `outcomeRefId` | `String?` | `text` | YES | — | — |

### `PetAttribution` (`schema.prisma:2635-2656`)

- **Primary Key:** `PetAttribution_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([conversionKind, refId])`, `@@index([sourceId, attributedAt])`, `@@index([userId, attributedAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `deliveryId` | `String?` | `text` | YES | — | — |
| `sourceKind` | `String` | `text` | NO | — | — |
| `sourceId` | `String` | `text` | NO | — | — |
| `variantId` | `String?` | `text` | YES | — | — |
| `conversionKind` | `String` | `text` | NO | — | — |
| `refId` | `String` | `text` | NO | — | — |
| `grossPaise` | `Int` | `int4` | NO | `0` | — |
| `cashPaise` | `Int` | `int4` | NO | `0` | — |
| `coinAmount` | `Int` | `int4` | NO | `0` | — |
| `refundedPaise` | `Int` | `int4` | NO | `0` | — |
| `gatewayFeePaise` | `Int` | `int4` | NO | `0` | — |
| `attributionType` | `String` | `text` | NO | — | — |
| `attributedAt` | `DateTime` | `timestamp` | NO | `now()` | — |

### `PetExperimentAssignment` (`schema.prisma:2658-2667`)

- **Primary Key:** `PetExperimentAssignment_pkey` (`("experimentId", "userId")`)
- **Schema Block Attributes:** `@@id([experimentId, userId])`, `@@index([userId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `experimentId` | `String` | `text` | NO | — | — |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `variantId` | `String` | `text` | NO | — | — |
| `assignedAt` | `DateTime` | `timestamp` | NO | `now()` | — |

### `Incident` (`schema.prisma:2704-2728`)

- **Primary Key:** `Incident_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([status, severity])`, `@@index([createdAt])`, `@@index([assignee])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `title` | `String` | `varchar(200)` | NO | — | `@db.VarChar(200)` |
| `description` | `String` | `varchar(2000)` | NO | — | `@db.VarChar(2000)` |
| `severity` | `IncidentSeverity` | `IncidentSeverity` | NO | — | — |
| `status` | `IncidentStatus` | `IncidentStatus` | NO | `open` | — |
| `type` | `IncidentType` | `IncidentType` | NO | — | — |
| `source` | `IncidentSource` | `IncidentSource` | NO | — | — |
| `affectedServices` | `String[]` | `text[]` | NO / **PG: YES** | — | — |
| `affectedUsers` | `Int` | `int4` | NO | `0` | — |
| `assignee` | `String?` | `text` | YES | — | — |
| `commander` | `String?` | `text` | YES | — | — |
| `runbookId` | `String?` | `text` | YES | — | — |
| `runbookProgress` | `Json?` | `jsonb` | YES | — | — |
| `postMortem` *(rel)* | `PostMortem?` | *(virtual)* | — | — | `relation` |
| `timeline` | `Json` | `jsonb` | NO | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `acknowledgedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `resolvedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `closedAt` | `DateTime?` | `timestamp` | YES | — | — |

### `Runbook` (`schema.prisma:2730-2740`)

- **Primary Key:** `Runbook_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([name])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `name` | `String` | `varchar(120)` | NO | — | `@db.VarChar(120)` |
| `description` | `String` | `varchar(500)` | NO | — | `@db.VarChar(500)` |
| `triggerConditions` | `String[]` | `text[]` | NO / **PG: YES** | — | — |
| `steps` | `Json` | `jsonb` | NO | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `createdBy` | `String` | `text` | NO | — | — |

### `PostMortem` (`schema.prisma:2742-2758`)

- **Primary Key:** `PostMortem_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `incidentId` | `String` | `text` | NO | — | UNIQUE; FK -> `Incident.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `incident` *(rel)* | `Incident` | *(virtual)* | — | — | `@relation(fields: [incidentId], references: [id], onDelete: Cascade)` |
| `summary` | `String` | `varchar(2000)` | NO | — | `@db.VarChar(2000)` |
| `timeline` | `Json` | `jsonb` | NO | — | — |
| `rootCause` | `String` | `text` | NO | — | `@db.Text` |
| `contributingFactors` | `String[]` | `text[]` | NO / **PG: YES** | — | — |
| `impact` | `Json` | `jsonb` | NO | — | — |
| `actionItems` | `Json` | `jsonb` | NO | — | — |
| `lessonsLearned` | `String` | `text` | NO | — | `@db.Text` |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `createdBy` | `String` | `text` | NO | — | — |
| `reviewedBy` | `String?` | `text` | YES | — | — |
| `publishedAt` | `DateTime?` | `timestamp` | YES | — | — |

### `MaintenanceWindow` (`schema.prisma:2760-2774`)

- **Primary Key:** `MaintenanceWindow_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([status, scheduledStart])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `name` | `String` | `varchar(120)` | NO | — | `@db.VarChar(120)` |
| `description` | `String` | `varchar(1000)` | NO | — | `@db.VarChar(1000)` |
| `scheduledStart` | `DateTime` | `timestamp` | NO | — | — |
| `scheduledEnd` | `DateTime` | `timestamp` | NO | — | — |
| `actualStart` | `DateTime?` | `timestamp` | YES | — | — |
| `actualEnd` | `DateTime?` | `timestamp` | YES | — | — |
| `status` | `String` | `text` | NO | `"scheduled"` | — |
| `affectedServices` | `String[]` | `text[]` | NO / **PG: YES** | — | — |
| `notificationSent` | `Boolean` | `bool` | NO | `false` | — |
| `createdBy` | `String` | `text` | NO | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |

### `AlertRule` (`schema.prisma:2776-2792`)

- **Primary Key:** `AlertRule_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([enabled, metric])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `name` | `String` | `varchar(120)` | NO | — | `@db.VarChar(120)` |
| `description` | `String` | `varchar(500)` | NO | — | `@db.VarChar(500)` |
| `metric` | `String` | `text` | NO | — | — |
| `condition` | `String` | `text` | NO | — | — |
| `threshold` | `Float` | `float8` | NO | — | — |
| `windowMinutes` | `Int` | `int4` | NO | — | — |
| `severity` | `IncidentSeverity` | `IncidentSeverity` | NO | — | — |
| `enabled` | `Boolean` | `bool` | NO | `true` | — |
| `notificationChannels` | `Json` | `jsonb` | NO | — | — |
| `cooldownMinutes` | `Int` | `int4` | NO | `60` | — |
| `lastTriggered` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |

### `NotificationChannel` (`schema.prisma:2794-2800`)

- **Primary Key:** `NotificationChannel_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `type` | `String` | `text` | NO | — | — |
| `config` | `Json` | `jsonb` | NO | — | — |
| `enabled` | `Boolean` | `bool` | NO | `true` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |

### `BlockedIP` (`schema.prisma:2802-2812`)

- **Primary Key:** `BlockedIP_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([expiresAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `cidr` | `String` | `text` | NO | — | UNIQUE |
| `reason` | `String` | `varchar(500)` | NO | — | `@db.VarChar(500)` |
| `blockedBy` | `String` | `text` | NO | — | — |
| `blockedAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `expiresAt` | `DateTime?` | `timestamp` | YES | — | — |
| `isPermanent` | `Boolean` | `bool` | NO | `true` | — |
| `metadata` | `Json?` | `jsonb` | YES | — | — |

### `BlockedDevice` (`schema.prisma:2814-2825`)

- **Primary Key:** `BlockedDevice_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([expiresAt])`, `@@index([userId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `fingerprint` | `String` | `text` | NO | — | UNIQUE |
| `reason` | `String` | `varchar(500)` | NO | — | `@db.VarChar(500)` |
| `blockedBy` | `String` | `text` | NO | — | — |
| `blockedAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `expiresAt` | `DateTime?` | `timestamp` | YES | — | — |
| `userId` | `String?` | `text` | YES | — | — |
| `metadata` | `Json?` | `jsonb` | YES | — | — |

### `RateLimitRule` (`schema.prisma:2827-2839`)

- **Primary Key:** `RateLimitRule_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([enabled, path])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `path` | `String` | `text` | NO | — | — |
| `method` | `String` | `text` | NO | — | — |
| `limit` | `Int` | `int4` | NO | — | — |
| `windowMs` | `Int` | `int4` | NO | — | — |
| `keyGenerator` | `String` | `text` | NO | — | — |
| `customKey` | `String?` | `text` | YES | — | — |
| `enabled` | `Boolean` | `bool` | NO | `true` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |

### `WAFRule` (`schema.prisma:2841-2853`)

- **Primary Key:** `WAFRule_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([enabled, priority])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `name` | `String` | `varchar(120)` | NO | — | `@db.VarChar(120)` |
| `description` | `String` | `varchar(500)` | NO | — | `@db.VarChar(500)` |
| `condition` | `String` | `text` | NO | — | — |
| `action` | `String` | `text` | NO | — | — |
| `priority` | `Int` | `int4` | NO | `0` | — |
| `enabled` | `Boolean` | `bool` | NO | `true` | — |
| `testMode` | `Boolean` | `bool` | NO | `false` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |

### `FraudAlert` (`schema.prisma:2855-2868`)

- **Primary Key:** `FraudAlert_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([userId, status])`, `@@index([createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | — |
| `type` | `String` | `text` | NO | — | — |
| `severity` | `String` | `text` | NO | — | — |
| `description` | `String` | `varchar(1000)` | NO | — | `@db.VarChar(1000)` |
| `evidence` | `Json` | `jsonb` | NO | — | — |
| `status` | `String` | `text` | NO | `"open"` | — |
| `assignedTo` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |

### `ExportJob` (`schema.prisma:2870-2888`)

- **Primary Key:** `ExportJob_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([status, requestedAt])`, `@@index([requestedBy])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `type` | `String` | `text` | NO | — | — |
| `status` | `String` | `text` | NO | `"pending"` | — |
| `format` | `String` | `text` | NO | — | — |
| `filters` | `Json` | `jsonb` | NO | — | — |
| `requestedBy` | `String` | `text` | NO | — | — |
| `requestedAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `startedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `completedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `expiresAt` | `DateTime` | `timestamp` | NO | — | — |
| `fileUrl` | `String?` | `text` | YES | — | — |
| `fileSize` | `Int?` | `int4` | YES | — | — |
| `recordCount` | `Int?` | `int4` | YES | — | — |
| `error` | `String?` | `text` | YES | — | — |
| `checksum` | `String?` | `text` | YES | — | — |

### `GDPRRequest` (`schema.prisma:2890-2904`)

- **Primary Key:** `GDPRRequest_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([userId, status])`, `@@index([verificationToken])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | — |
| `type` | `String` | `text` | NO | — | — |
| `status` | `String` | `text` | NO | `"pending"` | — |
| `requestedAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `processedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `processedBy` | `String?` | `text` | YES | — | — |
| `reason` | `String?` | `text` | YES | — | — |
| `exportJobId` | `String?` | `text` | YES | — | — |
| `verificationToken` | `String` | `text` | NO | — | UNIQUE |
| `verified` | `Boolean` | `bool` | NO | `false` | — |

### `ScheduledExport` (`schema.prisma:2906-2922`)

- **Primary Key:** `ScheduledExport_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([enabled, nextRun])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `name` | `String` | `varchar(120)` | NO | — | `@db.VarChar(120)` |
| `type` | `String` | `text` | NO | — | — |
| `format` | `String` | `text` | NO | — | — |
| `filters` | `Json` | `jsonb` | NO | — | — |
| `schedule` | `String` | `text` | NO | — | — |
| `cronExpression` | `String?` | `text` | YES | — | — |
| `destination` | `String` | `text` | NO | `"local"` | — |
| `destinationConfig` | `Json` | `jsonb` | NO | — | — |
| `enabled` | `Boolean` | `bool` | NO | `true` | — |
| `lastRun` | `DateTime?` | `timestamp` | YES | — | — |
| `nextRun` | `DateTime` | `timestamp` | NO | — | — |
| `createdBy` | `String` | `text` | NO | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |

### `DataRetentionPolicy` (`schema.prisma:2924-2934`)

- **Primary Key:** `DataRetentionPolicy_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([entityType])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `entityType` | `String` | `text` | NO | — | — |
| `retentionDays` | `Int` | `int4` | NO | — | — |
| `archiveAfterDays` | `Int?` | `int4` | YES | — | — |
| `deleteAfterDays` | `Int?` | `int4` | YES | — | — |
| `enabled` | `Boolean` | `bool` | NO | `true` | — |
| `lastRun` | `DateTime?` | `timestamp` | YES | — | — |
| `nextRun` | `DateTime?` | `timestamp` | YES | — | — |

### `PaymentProvider` (`schema.prisma:2936-2946`)

- **Primary Key:** `PaymentProvider_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `name` | `String` | `text` | NO | — | UNIQUE |
| `type` | `String` | `text` | NO | — | — |
| `config` | `Json` | `jsonb` | NO | — | — |
| `capabilities` | `String[]` | `text[]` | NO / **PG: YES** | — | — |
| `limits` | `Json` | `jsonb` | NO | — | — |
| `enabled` | `Boolean` | `bool` | NO | `true` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |

### `Settlement` (`schema.prisma:2948-2964`)

- **Primary Key:** `Settlement_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([provider, status])`, `@@index([periodStart, periodEnd])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `provider` | `String` | `text` | NO | — | — |
| `periodStart` | `DateTime` | `timestamp` | NO | — | — |
| `periodEnd` | `DateTime` | `timestamp` | NO | — | — |
| `grossAmountPaise` | `BigInt` | `int8` | NO | — | — |
| `feesPaise` | `BigInt` | `int8` | NO | — | — |
| `netAmountPaise` | `BigInt` | `int8` | NO | — | — |
| `currency` | `String` | `text` | NO | `"INR"` | — |
| `status` | `String` | `text` | NO | `"pending"` | — |
| `providerSettlementId` | `String?` | `text` | YES | — | — |
| `bankReference` | `String?` | `text` | YES | — | — |
| `settledAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |

### `Chargeback` (`schema.prisma:2966-2985`)

- **Primary Key:** `Chargeback_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([orderId])`, `@@index([status, provider])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `orderId` | `String` | `text` | NO | — | — |
| `provider` | `String` | `text` | NO | — | — |
| `providerChargebackId` | `String` | `text` | NO | — | UNIQUE |
| `amountPaise` | `BigInt` | `int8` | NO | — | — |
| `currency` | `String` | `text` | NO | `"INR"` | — |
| `reason` | `String` | `varchar(500)` | NO | — | `@db.VarChar(500)` |
| `reasonCode` | `String` | `varchar(20)` | NO | — | `@db.VarChar(20)` |
| `status` | `String` | `text` | NO | `"received"` | — |
| `evidenceDeadline` | `DateTime` | `timestamp` | NO | — | — |
| `evidenceSubmittedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `evidence` | `Json?` | `jsonb` | YES | — | — |
| `resolvedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `netImpactPaise` | `BigInt` | `int8` | NO | `0` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |

### `RefundWorkflow` (`schema.prisma:2987-3006`)

- **Primary Key:** `RefundWorkflow_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([status, requestedAt])`, `@@index([userId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `orderId` | `String` | `text` | NO | — | — |
| `userId` | `String` | `text` | NO | — | — |
| `amountPaise` | `BigInt` | `int8` | NO | — | — |
| `reason` | `String` | `varchar(500)` | NO | — | `@db.VarChar(500)` |
| `status` | `String` | `text` | NO | `"requested"` | — |
| `requestedBy` | `String` | `text` | NO | — | — |
| `requestedAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `reviewedBy` | `String?` | `text` | YES | — | — |
| `reviewedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `reviewNotes` | `String?` | `text` | YES | — | — |
| `approvalChain` | `Json` | `jsonb` | NO | — | — |
| `processedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `providerRefundId` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |

### `PCIComplianceCheck` (`schema.prisma:3008-3018`)

- **Primary Key:** `PCIComplianceCheck_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([status])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `requirement` | `String` | `varchar(100)` | NO | — | UNIQUE; `@db.VarChar(100)` |
| `description` | `String` | `varchar(500)` | NO | — | `@db.VarChar(500)` |
| `status` | `String` | `text` | NO | `"not_applicable"` | — |
| `evidence` | `String?` | `text` | YES | — | — |
| `lastVerified` | `DateTime` | `timestamp` | NO | — | — |
| `verifiedBy` | `String` | `text` | NO | — | — |
| `nextReview` | `DateTime` | `timestamp` | NO | — | — |

### `CustomDashboard` (`schema.prisma:3020-3030`)

- **Primary Key:** `CustomDashboard_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([createdBy])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `name` | `String` | `varchar(120)` | NO | — | `@db.VarChar(120)` |
| `description` | `String` | `varchar(500)` | NO | — | `@db.VarChar(500)` |
| `widgets` | `Json` | `jsonb` | NO | — | — |
| `createdBy` | `String` | `text` | NO | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `isDefault` | `Boolean` | `bool` | NO | `false` | — |

### `RequestLog` (`schema.prisma:3032-3054`)

- **Primary Key:** `RequestLog_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([createdAt])`, `@@index([path, method])`, `@@index([userId])`, `@@index([userId, createdAt])`, `@@index([ip, createdAt])`, `@@index([responseStatus])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `requestId` | `String` | `text` | NO | — | UNIQUE |
| `method` | `String` | `text` | NO | — | — |
| `path` | `String` | `text` | NO | — | — |
| `responseStatus` | `Int` | `int4` | NO | — | — |
| `responseTimeMs` | `Int` | `int4` | NO | — | — |
| `ip` | `String` | `text` | NO | — | — |
| `queryParams` | `Json?` | `jsonb` | YES | — | — |
| `bodyParams` | `Json?` | `jsonb` | YES | — | — |
| `responseBody` | `Json?` | `jsonb` | YES | — | — |
| `userId` | `String?` | `text` | YES | — | — |
| `userAgent` | `String?` | `text` | YES | — | — |
| `createdBy` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `piiRedacted` | `Boolean` | `bool` | NO | `false` | — |

### `DashboardWidget` (`schema.prisma:3056-3067`)

- **Primary Key:** `DashboardWidget_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([dashboardId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `dashboardId` | `String` | `text` | NO | — | — |
| `type` | `String` | `text` | NO | — | — |
| `title` | `String` | `text` | NO | — | — |
| `query` | `String` | `text` | NO | — | — |
| `visualization` | `Json` | `jsonb` | NO | — | — |
| `position` | `Json` | `jsonb` | NO | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |

### `DataSubjectRequest` (`schema.prisma:3069-3083`)

- **Primary Key:** `DataSubjectRequest_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([userId, status])`, `@@index([verificationToken])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | — |
| `type` | `String` | `text` | NO | — | — |
| `status` | `String` | `text` | NO | `"pending"` | — |
| `requestedAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `processedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `processedBy` | `String?` | `text` | YES | — | — |
| `reason` | `String?` | `text` | YES | — | — |
| `exportJobId` | `String?` | `text` | YES | — | — |
| `verificationToken` | `String` | `text` | NO | — | UNIQUE |
| `verified` | `Boolean` | `bool` | NO | `false` | — |

### `VisitorSession` (`schema.prisma:3085-3113`)

- **Primary Key:** `VisitorSession_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([visitorId, startedAt])`, `@@index([userId, lastSeenAt])`, `@@index([ip, lastSeenAt])`, `@@index([deviceFingerprint])`, `@@index([source, lastSeenAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `visitorId` | `String` | `text` | NO | — | — |
| `sessionId` | `String` | `text` | NO | — | UNIQUE |
| `userId` | `String?` | `text` | YES | — | FK -> `User.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `user` *(rel)* | `User?` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: SetNull)` |
| `ip` | `String` | `text` | NO | — | — |
| `userAgent` | `String?` | `text` | YES | — | — |
| `deviceFingerprint` | `String?` | `text` | YES | — | — |
| `firstRoute` | `String` | `text` | NO | `"/"` | — |
| `lastRoute` | `String` | `text` | NO | `"/"` | — |
| `referrer` | `String?` | `text` | YES | — | — |
| `pageViews` | `Int` | `int4` | NO | `0` | — |
| `clickCount` | `Int` | `int4` | NO | `0` | — |
| `durationMs` | `Int` | `int4` | NO | `0` | — |
| `activeDurationMs` | `Int` | `int4` | NO | `0` | — |
| `source` | `String` | `text` | NO | `"app"` | — |
| `cookieConsent` | `Json?` | `jsonb` | YES | — | — |
| `startedAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `lastSeenAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `endedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `meta` | `Json?` | `jsonb` | YES | — | — |

### `UserRouteStat` (`schema.prisma:3115-3130`)

- **Primary Key:** `UserRouteStat_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([userId, route])`, `@@index([route, totalActiveMs])`, `@@index([userId, totalActiveMs])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `route` | `String` | `text` | NO | — | — |
| `visitCount` | `Int` | `int4` | NO | `0` | — |
| `totalActiveMs` | `BigInt` | `int8` | NO | `0` | — |
| `maxScrollDepth` | `Float` | `float8` | NO | `0` | — |
| `clickCount` | `Int` | `int4` | NO | `0` | — |
| `lastVisitedAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |

### `UserElementStat` (`schema.prisma:3132-3148`)

- **Primary Key:** `UserElementStat_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([userId, route, elementId])`, `@@index([elementId, clickCount])`, `@@index([route, clickCount])`, `@@index([userId, clickCount])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `route` | `String` | `text` | NO | — | — |
| `elementId` | `String` | `text` | NO | — | — |
| `elementTag` | `String?` | `text` | YES | — | — |
| `label` | `String?` | `text` | YES | — | — |
| `clickCount` | `Int` | `int4` | NO | `0` | — |
| `lastClickedAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |

### `UserTelemetryEvent` (`schema.prisma:3150-3181`)

- **Primary Key:** `UserTelemetryEvent_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([createdAt])`, `@@index([userId, createdAt])`, `@@index([visitorId, createdAt])`, `@@index([sessionId, createdAt])`, `@@index([route, eventType, createdAt])`, `@@index([ip, createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String?` | `text` | YES | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `user` *(rel)* | `User?` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `visitorId` | `String?` | `text` | YES | — | — |
| `sessionId` | `String?` | `text` | YES | — | — |
| `eventType` | `String` | `text` | NO | — | — |
| `route` | `String` | `text` | NO | — | — |
| `elementId` | `String?` | `text` | YES | — | — |
| `elementTag` | `String?` | `text` | YES | — | — |
| `elementText` | `String?` | `text` | YES | — | — |
| `x` | `Float?` | `float8` | YES | — | — |
| `y` | `Float?` | `float8` | YES | — | — |
| `viewportW` | `Int?` | `int4` | YES | — | — |
| `viewportH` | `Int?` | `int4` | YES | — | — |
| `scrollDepth` | `Float?` | `float8` | YES | — | — |
| `durationMs` | `Int?` | `int4` | YES | — | — |
| `statusCode` | `Int?` | `int4` | YES | — | — |
| `ip` | `String?` | `text` | YES | — | — |
| `userAgent` | `String?` | `text` | YES | — | — |
| `deviceFingerprint` | `String?` | `text` | YES | — | — |
| `referrer` | `String?` | `text` | YES | — | — |
| `meta` | `Json?` | `jsonb` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |

### `UserPsychologyProfile` (`schema.prisma:3183-3203`)

- **Primary Key:** `UserPsychologyProfile_pkey` (`("userId")`)
- **Schema Block Attributes:** `@@index([segment])`, `@@index([persona])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `userId` | `String` | `text` | NO | — | PK; FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `openness` | `Float` | `float8` | NO | `0.5` | — |
| `conscientiousness` | `Float` | `float8` | NO | `0.5` | — |
| `extraversion` | `Float` | `float8` | NO | `0.5` | — |
| `agreeableness` | `Float` | `float8` | NO | `0.5` | — |
| `neuroticism` | `Float` | `float8` | NO | `0.3` | — |
| `competitiveness` | `Float` | `float8` | NO | `0.5` | — |
| `lossAversion` | `Float` | `float8` | NO | `0.5` | — |
| `instantGratification` | `Float` | `float8` | NO | `0.5` | — |
| `segment` | `String` | `text` | NO | `"general"` | — |
| `persona` | `String` | `text` | NO | `"explorer"` | — |
| `confidence` | `Float` | `float8` | NO | `0.2` | — |
| `sampleCount` | `Int` | `int4` | NO | `0` | — |
| `features` | `Json?` | `jsonb` | YES | — | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |

### `CollectiveLearningModel` (`schema.prisma:3205-3217`)

- **Primary Key:** `CollectiveLearningModel_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([status, version])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `version` | `Int` | `int4` | NO | — | UNIQUE |
| `status` | `String` | `text` | NO | `"active"` | — |
| `sampleCount` | `Int` | `int4` | NO | `0` | — |
| `explorationRate` | `Float` | `float8` | NO | `0.1` | — |
| `arms` | `Json` | `jsonb` | NO | — | — |
| `segmentStats` | `Json` | `jsonb` | NO | — | — |
| `trainedAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |

---

## 6. Verification Status & Known Limitations

- **Model/Column/Enum Completeness:** `IMPLEMENTED_AND_RUNTIME_VERIFIED` (**Confidence: HIGH**) — 128/128 models, 67/67 enums, and 1,574/1,574 PostgreSQL columns match live local Postgres.
- **Unverified Runtime:** Production VM PostgreSQL table/column definitions were intentionally not queried per strict read-only and zero-secret rules (`UNKNOWN` on prod VM).

---

## 7. Related Documents

- [DATABASE-OVERVIEW.md](./DATABASE-OVERVIEW.md)
- [RELATIONSHIPS.md](./RELATIONSHIPS.md)
- [INDEXES-AND-CONSTRAINTS.md](./INDEXES-AND-CONSTRAINTS.md)
- [DATA-INTEGRITY.md](./DATA-INTEGRITY.md)
- [DATA-LIFECYCLE.md](./DATA-LIFECYCLE.md)
- [ENTITY-RELATIONSHIP-DIAGRAMS.md](./ENTITY-RELATIONSHIP-DIAGRAMS.md)
