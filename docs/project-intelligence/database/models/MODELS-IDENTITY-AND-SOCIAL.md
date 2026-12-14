# Domain Models: Identity, Config, Notifications, Support, Referrals & Telemetry — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + project-intelligence docs: modified `apps/api/prisma/schema.prisma`, `apps/api/src/*`, `apps/admin/src/*`, `packages/shared/src/*`, `package.json`; untracked `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/`, `apps/api/scripts/questions-cli.ts`, `apps/api/src/practice/`, `data/question-bank-v5/`, `docs/question-bank/`, `docs/project-intelligence/`, `scripts/question-data/`)

---

## 1. Scope & Investigation Methodology

This document covers **15 enums** and **27 models** forming the platform's identity, RBAC, runtime configuration, CMS, notification/push delivery, customer support, XP/referral growth, and visitor/route telemetry layer. Every column definition was cross-verified against `apps/api/prisma/schema.prisma`, SQL migrations, service implementations (`auth`, `tokens`, `app-config`, `notifications`, `telemetry`, `student`, `admin-ops`), and live local PostgreSQL (`postgresql://testwise:testwise@localhost:5433/testwise`).

---

## 2. Source Files Inspected

| Source | Inspected Range | Purpose |
|---|---|---|
| `apps/api/prisma/schema.prisma` | 12–160, 1097–1191, 1810–2042, 2410–2546 | 15 enums, 27 models |
| `apps/api/src/auth/auth.service.ts` | 1–372 (full) | `User`, `UserExam`, `streakDays`, `referredById`, DOB lock |
| `apps/api/src/common/tokens.service.ts` | 1–147 (full) | `RefreshToken` hashing, rotation, 10s reuse grace window |
| `apps/api/src/common/audit.service.ts` | 1–47 (full) | Atomic `AuditEvent` logging |
| `apps/api/src/app-config/app-config.service.ts` | 1–311 (full) | `AppConfig`, `ConfigChange`, Redis/in-memory cache, `pg_advisory_xact_lock` |
| `apps/api/src/notifications/scheduler.service.ts` | 1–207 (full) | `Notification`, `NotificationCampaign`, `ReminderLog`, `PushOutbox` |
| `apps/api/src/notifications/push.worker.ts` | 1–120 | 2s outbox worker, `PushDelivery`, `PushDevice` invalidation |
| `apps/api/src/student.controller.ts` | 315–420 | `SupportTicket`, `TicketMessage`, GDPR export/delete ticket creation |
| `apps/api/src/admin/admin-ops.controller.ts` | 415–475 | `deleteUser` soft-anonymization, `TicketMessage` admin replies |
| `apps/api/src/telemetry/telemetry.service.ts` | 1–450 | `VisitorSession`, `UserTelemetryEvent`, `UserRouteStat`, `UserElementStat` |

---

## 3. Domain Architecture, Flows & Behavior

```mermaid
flowchart LR
  Auth["AuthService"] -->|"register / firebase / onboard"| U["User + UserExam"]
  Auth -->|"TokensService.issue/rotate"| RT["RefreshToken (userId / adminId)"]
  U -->|"3-tier referral tree"| RC["ReferralCommission"]
  Sched["NotificationScheduler (30s)"] -->|"ReminderLog / Campaign"| N["Notification"]
  N -->|"enqueue"| PO["PushOutbox"] -->|"PushWorker (2s)"| PD["PushDelivery -> PushDevice"]
  Tel["TelemetryService"] --> VS["VisitorSession + UserTelemetryEvent + Route/ElementStats"]
  Cfg["AppConfigService"] --> AC["AppConfig"] -->|"forbid_mutation()"| CC["ConfigChange"]
```

### 3.1 Key Operational Flows, Dependencies & Configuration
- **Identity & Auth (`User`, `UserExam`, `RefreshToken`, `AdminUser`):**
  - `User` supports `PASSWORD` (bcrypt cost 12), `GOOGLE`, and `PHONE` (Firebase Auth via `firebaseUid`). Daily streak checks (`applyStreak()`) use IST calendar dates (`lastActiveOn`), updating `streakDays` and inserting idempotent `XpEvent` rows (`@@unique([userId, reason, refId])`). `User_dailyGoalQuestions_check` enforces `dailyGoalQuestions BETWEEN 5 AND 100` in SQL.
  - `RefreshToken` stores SHA-256 `tokenHash` (30d user / 1d admin TTL) with a 10s `REUSE_GRACE_MS` rotation window. **`DB-010`:** `RefreshToken.replacedBy` has zero writes (`tokens.service.ts:106-117`) and revoked/expired tokens accumulate without pruning (1,622 rows in local PG).
- **Soft-Anonymization & Deletion (`DB-003`):**
  - Hard SQL deletion of `User` is blocked by 9 `ON DELETE RESTRICT` FKs (`Attempt`, `Enrollment`, `Order`, `ProctorSession`, `Redemption`, `Registration`, `SupportTicket`, `Wallet`, `WalletTxn`).
  - `deleteUser()` (`admin-ops.controller.ts:441-468`) clears 7 PII columns on `User`, sets `status = 'SUSPENDED'` and `deletedAt = now()`, revokes `RefreshToken`s, and closes `DATA_DELETION` tickets, while leaving secondary PII intact on `User.referralCode`, `PushDevice.token`, `SupportTicket`/`TicketMessage`, `VisitorSession`, and `UserTelemetryEvent`.
- **Dynamic Config & Audit (`AppConfig`, `ConfigChange`, `AuditEvent`):**
  - `AppConfigService.update` (`app-config.service.ts:255`) acquires `pg_advisory_xact_lock`, increments `AppConfig.version`, writes an immutable `ConfigChange` row (protected by `config_change_append_only` `BEFORE UPDATE OR DELETE` trigger), and broadcasts invalidation over Redis Pub/Sub.
- **Notifications & Push (`Notification`, `NotificationRead`, `NotificationTemplate`, `NotificationSetting`, `PushDevice`, `PushOutbox`, `PushDelivery`, `NotificationCampaign`, `ReminderLog`):**
  - `NotificationScheduler` (`scheduler.service.ts`) polls every 30s (`job:notification-scheduler`), deduplicates automated nudges via `ReminderLog(key)` PK, creates inbox `Notification`s, and enqueues `PushOutbox` jobs processed every 2s by `PushWorker` (`push.worker.ts`), which skips users where `deletedAt IS NOT NULL` (`:56`) and deactivates invalid tokens (`PushDevice.active = false`).
- **Telemetry (`VisitorSession`, `UserTelemetryEvent`, `UserRouteStat`, `UserElementStat`):**
  - **Local PG State:** Active (`VisitorSession` 179, `UserTelemetryEvent` 4,838, `UserElementStat` 54, `UserRouteStat` 32). Stores unredacted `ip`, `userAgent`, and `deviceFingerprint` (`DB-012`); `UserTelemetryEvent` cleanup exists only on manual trigger (`DB-002`) and `VisitorSession` is never purged.
- **Schema/Migration Edge Cases:**
  - `BannerLinkType` PG enum sort order places `'SERIES'` after `'URL'`, diverging from `schema.prisma:1097-1103` (`DB-005`).
  - `PushOutbox.userIds` (`String[]`) is nullable in PostgreSQL despite non-nullable schema declaration (`DB-005`).
  - `TicketMessage` (no index on `ticketId`) and `NotificationRead` (no index with leading `userId`) are among the 24 tables without non-PK indexes.

---

## 4. Complete Schema Definitions (15 Enums, 27 Models)

## Enums (15)

| Enum Name | Schema Lines | Values |
|---|---|---|
| `Language` | `schema.prisma:12-15` | `EN`, `HI` |
| `Audience` | `schema.prisma:17-20` | `SCHOOL`, `EXAM` |
| `AuthProvider` | `schema.prisma:22-26` | `PASSWORD`, `GOOGLE`, `PHONE` |
| `UserStatus` | `schema.prisma:28-31` | `ACTIVE`, `SUSPENDED` |
| `TokenOwner` | `schema.prisma:122-125` | `USER`, `ADMIN` |
| `AdminRole` | `schema.prisma:146-156` | `SUPER_ADMIN`, `OPERATIONS`, `CONTENT`, `FINANCE`, `FRAUD`, `SUPPORT`, `SECURITY`, `INCIDENT_COMMANDER`, `DATA_OFFICER` |
| `BannerLinkType` | `schema.prisma:1097-1103` | `NONE`, `TOURNAMENT`, `EXAM`, `SERIES`, `URL` *(PG order: `NONE`, `TOURNAMENT`, `EXAM`, `URL`, `SERIES`)* |
| `BannerPlacement` | `schema.prisma:1105-1110` | `HOME_CAROUSEL`, `EVENT_AD`, `HERO_CAROUSEL`, `STORE_CAROUSEL` |
| `ActorType` | `schema.prisma:1167-1171` | `ADMIN`, `USER`, `SYSTEM` |
| `TicketStatus` | `schema.prisma:1835-1839` | `OPEN`, `ANSWERED`, `CLOSED` |
| `TicketCategory` | `schema.prisma:1841-1848` | `GENERAL`, `PAYMENT`, `RESULT_APPEAL`, `TECHNICAL`, `ACCOUNT`, `DATA_DELETION` |
| `PushProvider` | `schema.prisma:1881-1884` | `FCM`, `APNS` |
| `OutboxStatus` | `schema.prisma:1929-1934` | `PENDING`, `PROCESSING`, `DONE`, `FAILED` |
| `DeliveryStatus` | `schema.prisma:1961-1966` | `SENT`, `FAILED`, `INVALID_TOKEN`, `SKIPPED` |
| `CampaignStatus` | `schema.prisma:1985-1991` | `SCHEDULED`, `SENDING`, `SENT`, `CANCELLED`, `FAILED` |

## Models (27)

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

---

## 5. Verification Status & Known Limitations

- **Schema & Catalog Parity:** `IMPLEMENTED_AND_RUNTIME_VERIFIED` (**Confidence: HIGH**) — All 27 models verified against `schema.prisma` and local PostgreSQL (`User` 11,175 rows, `Notification` 36,130, `XpEvent` 32,178, `PushOutbox` 9,373, `UserTelemetryEvent` 4,838, `AuditEvent` 2,719, `RefreshToken` 1,622, `VisitorSession` 179, `ConfigChange` 154, `NotificationRead` 84, `UserElementStat` 54, `UserExam` 35, `UserRouteStat` 32, `AdminUser` 21, `ReminderLog` 13, `TicketMessage` 10, `AppConfig` 9, `Faq` 8, `PushDelivery` 6, `SupportTicket` 6, `Banner` 5, `HomeSection` 5, `PushDevice` 1; 0 rows in `NotificationCampaign`, `NotificationSetting`, `NotificationTemplate`, `ReferralCommission`).
- **Known Limitations:** Soft-delete PII gaps (`DB-003`), unbounded `RefreshToken` (`DB-010`), and unindexed `TicketMessage.ticketId` noted above.

---

## 6. Related Documents

- [COMPLETE-DATA-DICTIONARY.md](../COMPLETE-DATA-DICTIONARY.md)
- [RELATIONSHIPS.md](../RELATIONSHIPS.md)
- [DATA-LIFECYCLE.md](../DATA-LIFECYCLE.md)
- [DATA-INTEGRITY.md](../DATA-INTEGRITY.md)
