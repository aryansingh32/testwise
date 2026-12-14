# Domain Models: Tournaments, Tests, Attempts, Results, Duels & Proctoring — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + project-intelligence docs: modified `apps/api/prisma/schema.prisma`, `apps/api/src/*`, `apps/admin/src/*`, `packages/shared/src/*`, `package.json`; untracked `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/`, `apps/api/scripts/questions-cli.ts`, `apps/api/src/practice/`, `data/question-bank-v5/`, `docs/question-bank/`, `docs/project-intelligence/`, `scripts/question-data/`)

---

## 1. Scope & Investigation Methodology

This document covers **21 enums** and **22 models** forming Testwise's competitive assessment, live duels, ranking, and anti-cheat engine: Tournaments & Registrations (`Tournament`, `TournamentRuleChange`, `Registration`), Test Composition & Execution (`Test`, `TestSection`, `TestQuestion`, `Attempt`, `AttemptAnswer`, `AttemptEvent`), Official Scoring (`ResultVersion`, `ResultEntry`), Free/Bot & Paid Duels (`BotPersona`, `Duel`, `DuelAnswer`, `DuelOffer`, `DuelRoom`), and Proctoring & Device Attestation (`ProctorSession`, `ProctorFlag`, `ProctorAction`, `ProctorSnapshot`, `AttestedKey`, `BannedDevice`).

---

## 2. Source Files Inspected

| Source | Inspected Range | Purpose |
|---|---|---|
| `apps/api/prisma/schema.prisma` | 958–1095, 1193–1361, 1709–1808, 2044–2126, 2283–2546 | 21 enums, 22 models |
| `apps/api/prisma/migrations/20261010200434_audit_append_only/migration.sql` | 16–18 (full) | `rule_change_append_only` trigger (`BEFORE UPDATE` only) |
| `apps/api/prisma/migrations/20261011190000_paid_duels/migration.sql` | 1–62 (full) | `DuelOffer` / `DuelRoom` CHECK constraints |
| `apps/api/src/tests/tests.service.ts` | 1–200 | Test composition locks, publish rules |
| `apps/api/src/attempts/attempts.service.ts` | 250–650 | `User FOR UPDATE`, frozen `paper`, `beganAt`, atomic answer upsert, 15s auto-submit |
| `apps/api/src/tournaments/tournaments.service.ts` | 150–459 | 5s state machine, `TournamentRuleChange` audit |
| `apps/api/src/tournaments/registrations.service.ts` | 1–259 (full) | `Registration`, waitlist promotion, `Order` linkage |
| `apps/api/src/results/results.service.ts` | 1–396 (full) | `ResultVersion` versioning, `ResultEntry`, reward eligibility & payout lock |
| `apps/api/src/duels/duels.service.ts` | 1–260 | Free/ranked/bot duels, ELO rating updates |
| `apps/api/src/duels/paid-duels.service.ts` | 1–467 (full) | `DuelOffer`, `DuelRoom` cycles, escrow settlement, 5s sweep |
| `apps/api/src/proctoring/proctoring.service.ts` | 730–799 | Heartbeat offline flagger (15s) & hourly evidence retention |

---

## 3. Domain Architecture, Flows & Behavior

```mermaid
flowchart LR
  Tourn["Tournament"] -->|"Test"| Test["Test + Sections + TestQuestions"]
  Tourn --> Reg["Registration (RESTRICT)"]
  Tourn --> RV["ResultVersion"] --> RE["ResultEntry (logical userId/attemptId)"]
  Test --> Att["Attempt (frozen paper JSON)"]
  Att --> AA["AttemptAnswer (155,085)"]
  Att --> AE["AttemptEvent (35,815)"]
  Att --> PS["ProctorSession (1:1)"] --> PF["ProctorFlag / Action / Snapshot"]
  DO["DuelOffer"] --> DR["DuelRoom (cycles)"] -->|"MATCHED"| D["Duel (1,023)"] --> DA["DuelAnswer (5,118)"]
```

### 3.1 Key Operational Flows, Constraints & Edge Cases
- **Tournament & Test Lifecycle (`Tournament`, `TournamentRuleChange`, `Registration`, `Test`, `TestSection`, `TestQuestion`):**
  - `TournamentsService` runs a 5s tick (`job:tournaments-lifecycle`) advancing `Tournament.status`. Once published (`registrations == 0`), rule edits append `TournamentRuleChange`; once `registrations > 0`, edits are blocked (`tournaments.service.ts:372-374`). **Asymmetric Trigger (`DB-005`):** `rule_change_append_only` blocks `BEFORE UPDATE` only (not `DELETE`), allowing `DRAFT` `Tournament` deletion to cascade away `TournamentRuleChange` rows.
  - `Test` sections and questions (`TestSection`, `TestQuestion`) can be rewritten only when `_count.attempts === 0` (`tests.service.ts:60-65`), and publishing requires all `TestQuestion.questionId` items to be `APPROVED`.
- **Attempt Execution & Concurrency (`Attempt`, `AttemptAnswer`, `AttemptEvent`):**
  - `Attempt` freezes question/option/answer JSON in `Attempt.paper` so edits to `Question` never invalidate live or historical attempts.
  - **`DB-007` Practice Uniqueness:** `@@unique([userId, tournamentId, attemptNo])` cannot prevent duplicate practice starts (`tournamentId IS NULL`) in Postgres; `AttemptsService.startPractice` locks `User ... FOR UPDATE` (`attempts.service.ts:332`) before computing `attemptNo`.
  - `AttemptEvent` (`attempts.service.ts:478-496`) supports unlimited server events (`clientSessionId IS NULL`) while enforcing dual-key idempotency `(attemptId, clientSessionId, eventId)` and `(attemptId, clientSessionId, sequence)` for offline-resilient client SDKs.
- **Results & Rewards (`ResultVersion`, `ResultEntry`):**
  - `ResultVersion` transitions `PROVISIONAL -> FINAL` (or `SUPERSEDED` on recomputation); `reopen()` (`results.service.ts:162-180`) aborts if any `ResultEntry` has `rewardStatus IN ('APPROVED', 'PAID')`. Note `ResultEntry.userId` and `ResultEntry.attemptId` lack DB FKs (`DB-006`).
- **Free & Paid Duels (`BotPersona`, `Duel`, `DuelAnswer`, `DuelOffer`, `DuelRoom`):**
  - **No User/Exam DB FKs (`DB-006`):** `Duel`, `DuelOffer`, and `DuelRoom` store `playerAId`, `playerBId`, `winnerId`, `examId`, `duelId`, and `rematchOfId` as un-constrained strings (only `BotPersona` and `DuelOffer` have DB FKs).
  - **Escrow & Pool CHECKs:** `duel_offer_prize_within_pool` (`entryCoins > 0 AND prizeCoins >= 0 AND prizeCoins <= entryCoins * 2`) and `duel_room_prize_within_pool` (`prizeCoins <= entryCoins * 2`) enforce valid prize math in SQL. `DuelRoom.cycle` increments whenever a room recycles back to `OPEN` (`PaidDuelsService.sweep`, 5s loop).
- **Proctoring & Retention (`ProctorSession`, `ProctorFlag`, `ProctorAction`, `ProctorSnapshot`, `AttestedKey`, `BannedDevice`):**
  - Hourly retention job (`job:proctor-retention`, `proctoring.service.ts:781-798`) purges `ProctorSnapshot` rows, strips `ProctorFlag.evidence` / `ProctorSession.snapshotKey`, and deletes private snapshot files on disk, while keeping `ProctorFlag` and `ProctorAction` audit records. Notice `ProctorSession.device` / `integrity` survive soft-deletion (`DB-003`).
- **Missing Non-PK Indexes:** `Test`, `TestSection` (`testId`), `TournamentRuleChange` (`tournamentId`), and `BotPersona` lack non-PK secondary indexes. `AttemptAnswer.selectedLabels` (`String[]`) is nullable in PG (`DB-005`).

---

## 4. Complete Schema Definitions (21 Enums, 22 Models)

## Enums (21)

| Enum Name | Schema Lines | Values |
|---|---|---|
| `TournamentStatus` | `schema.prisma:958-969` | `DRAFT`, `SCHEDULED`, `REG_OPEN`, `REG_CLOSED`, `LIVE`, `IN_REVIEW`, `FINAL`, `REWARDS_APPROVED`, `CLOSED`, `CANCELLED` |
| `TournamentFormat` | `schema.prisma:971-976` | `MASS`, `KNOCKOUT`, `LEAGUE`, `DUEL` |
| `EntryMode` | `schema.prisma:978-981` | `FREE`, `PAID` |
| `RewardType` | `schema.prisma:983-990` | `NONE`, `CASH`, `VOUCHER`, `SCHOLARSHIP`, `MERCHANDISE`, `MIXED` |
| `FundingSource` | `schema.prisma:992-996` | `PLATFORM`, `SPONSOR`, `ENTRY_FEES` |
| `RegistrationStatus` | `schema.prisma:1068-1073` | `PENDING_PAYMENT`, `CONFIRMED`, `WAITLISTED`, `CANCELLED` |
| `TestStatus` | `schema.prisma:1193-1197` | `DRAFT`, `PUBLISHED`, `ARCHIVED` |
| `TestKind` | `schema.prisma:1199-1205` | `MOCK`, `SECTIONAL`, `PRACTICE`, `PREVIOUS_YEAR`, `TOURNAMENT` |
| `AnswerKeyPolicy` | `schema.prisma:1207-1212` | `ON_SUBMIT`, `AFTER_WINDOW`, `AFTER_FINAL`, `NEVER` |
| `AttemptStatus` | `schema.prisma:1271-1275` | `IN_PROGRESS`, `SUBMITTED`, `AUTO_SUBMITTED` |
| `ResultStatus` | `schema.prisma:1709-1713` | `PROVISIONAL`, `FINAL`, `SUPERSEDED` |
| `RewardStatus` | `schema.prisma:1731-1737` | `NONE`, `ELIGIBLE`, `APPROVED`, `PAID`, `WITHHELD` |
| `DuelStatus` | `schema.prisma:2044-2050` | `WAITING`, `ACTIVE`, `FINISHED`, `CANCELLED`, `ABANDONED` |
| `DuelMode` | `schema.prisma:2052-2056` | `RANKED`, `FRIEND`, `PAID` |
| `DuelOfferStatus` | `schema.prisma:2462-2467` | `DRAFT`, `LIVE`, `PAUSED`, `CLOSED` |
| `DuelRoomStatus` | `schema.prisma:2469-2476` | `OPEN`, `WAITING`, `MATCHED`, `ACTIVE`, `FINISHED`, `CANCELLED` |
| `ProctorMode` | `schema.prisma:2283-2288` | `OFF`, `BASIC`, `AI`, `LIVE` |
| `ProctorSessionStatus` | `schema.prisma:2290-2294` | `ACTIVE`, `ENDED`, `TERMINATED` |
| `FlagSeverity` | `schema.prisma:2296-2301` | `LOW`, `MEDIUM`, `HIGH`, `CRITICAL` |
| `FlagStatus` | `schema.prisma:2303-2307` | `OPEN`, `CONFIRMED`, `DISMISSED` |
| `ProctorActionType` | `schema.prisma:2387-2399` | `WARN`, `TERMINATE`, `BLOCK`, `LIVE_VIEW`, `LIVE_END`, `FLAG_CONFIRMED`, `FLAG_DISMISSED`, `NOTE`, `DISQUALIFY`, `DEVICE_BAN`, `REINSTATE` |

## Models (22)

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

---

## 5. Verification Status & Known Limitations

- **Schema & Catalog Parity:** `IMPLEMENTED_AND_RUNTIME_VERIFIED` (**Confidence: HIGH**) — All 22 models and 21 enums match live PostgreSQL (`AttemptAnswer` 155,085 rows, `AttemptEvent` 35,815, `Attempt` 7,815, `DuelAnswer` 5,118, `TestQuestion` 4,155, `Duel` 1,023, `TestSection` 296, `Test` 199, `DuelRoom` 50, `BotPersona` 20, `DuelOffer` 20, `ProctorFlag` 7, `Tournament` 4, `ProctorSession` 1, `ProctorAction` 1; 0 rows in `Registration`, `ResultVersion`, `ResultEntry`, `ProctorSnapshot`, `AttestedKey`, `BannedDevice`, `TournamentRuleChange`).
- **Known Limitations:** Lack of DB FKs on `Duel*`, `ResultEntry`, `AttemptAnswer.questionId`, and `Proctor*` cross-references (`DB-006`), plus nullable `Attempt` practice uniqueness (`DB-007`) and `TournamentRuleChange` `BEFORE UPDATE`-only trigger (`DB-005`).

---

## 6. Related Documents

- [COMPLETE-DATA-DICTIONARY.md](../COMPLETE-DATA-DICTIONARY.md)
- [RELATIONSHIPS.md](../RELATIONSHIPS.md)
- [INDEXES-AND-CONSTRAINTS.md](../INDEXES-AND-CONSTRAINTS.md)
- [DATA-LIFECYCLE.md](../DATA-LIFECYCLE.md)
