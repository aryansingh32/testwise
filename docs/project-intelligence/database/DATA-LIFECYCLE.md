# Data Lifecycle — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + project-intelligence docs)

---

## 1. Scope & Investigation Methodology

This document traces end-to-end **Create / Read / Update / Delete (CRUD), Archival, Retention, and Background Worker** execution paths for every core domain entity in `@testwise/api`, verified directly against source code and local Postgres.

---

## 2. Source Files Inspected

| File | Inspected Range | Domain Covered |
|---|---|---|
| `apps/api/src/auth/auth.service.ts` | 1–372 (full) | `User`, `UserExam`, onboarding, login streak, DOB locks |
| `apps/api/src/common/tokens.service.ts` | 1–147 (full) | `RefreshToken` issuance, rotation, family revocation |
| `apps/api/src/admin/admin-ops.controller.ts` | 415–475 | `SupportTicket`, `TicketMessage`, `User` deletion |
| `apps/api/src/admin/enterprise-exports.controller.ts` | 1–465 (full) | `ExportJob`, `GDPRRequest`, `ScheduledExport`, `DataRetentionPolicy` |
| `apps/api/src/student.controller.ts` | 315–420 | Student `SupportTicket`, `/me/export`, `/me/delete-request` |
| `apps/api/src/app-config/app-config.service.ts` | 1–311 (full) | `AppConfig`, `ConfigChange`, Redis/local caching, rollback |
| `apps/api/src/catalog/catalog.controller.ts` | 1–70, 280–310, 420–670 | `Exam`, `Subject`, `Chapter`, `Topic`, `Subtopic`, `ExamSubject`, `ExamSyllabusNode` |
| `apps/api/src/questions/questions.service.ts` | 1550–1732 | `Question`, `QuestionVersion`, `QuestionOption`, review states |
| `apps/api/src/questions/import-jobs.service.ts` | 2400–2550 | `ImportJob`, `QuestionStaging`, commit/pause/resume/rollback |
| `apps/api/src/practice/practice.service.ts` | 755–830, 1600–1850 | `PracticeSession`, `PracticeAnswer`, `UserTopicMastery`, empirical stats |
| `apps/api/src/tests/tests.service.ts` | 1–200 | `Test`, `TestSection`, `TestQuestion` lifecycle |
| `apps/api/src/attempts/attempts.service.ts` | 250–650 | `Attempt`, `AttemptAnswer`, `AttemptEvent`, scoring, auto-submit |
| `apps/api/src/tournaments/tournaments.service.ts` | 150–459 | `Tournament`, `TournamentRuleChange` state machine |
| `apps/api/src/tournaments/registrations.service.ts` | 1–259 (full) | `Registration`, waitlist promotion, cancellations |
| `apps/api/src/results/results.service.ts` | 1–396 (full) | `ResultVersion`, `ResultEntry`, reward approval & payout |
| `apps/api/src/duels/duels.service.ts` | 1–260 | `Duel`, `BotPersona`, ELO updates |
| `apps/api/src/duels/paid-duels.service.ts` | 1–467 (full) | `DuelOffer`, `DuelRoom` cycles, escrow settlement & sweep |
| `apps/api/src/proctoring/proctoring.service.ts` | 730–799 | `ProctorSession`, `ProctorFlag`, `ProctorSnapshot`, media retention |
| `apps/api/src/store/store.service.ts` | 1340–1510 | `TestSeries`, `Enrollment`, discount events, coin checkout |
| `apps/api/src/payments/payments.service.ts` | 1–721 (full) | `Order`, `PaymentEvent`, `Refund`, order expiry |
| `apps/api/src/payments/ledger.service.ts` | 1–78 (full) | `LedgerEntry` double-entry posting |
| `apps/api/src/wallet/wallet.service.ts` | 1–861 (full) | `Wallet`, `WalletTxn`, `VoucherCode`, `Redemption`, `ReferralCommission` |
| `apps/api/src/notifications/scheduler.service.ts` | 1–207 (full) | `Notification`, `NotificationCampaign`, `ReminderLog` |
| `apps/api/src/notifications/push.worker.ts` | 1–120 | `PushOutbox`, `PushDelivery`, `PushDevice` |
| `apps/api/src/telemetry/telemetry.service.ts` | 1–450 | `VisitorSession`, `UserTelemetryEvent`, `UserRouteStat`, `UserElementStat` |
| `apps/api/src/pet/pet.service.ts` | 430–520 (+ grep) | `PetPreference`, `PetState`, `PetEvent`, `PetDelivery`, `PetAttribution`, `CollectiveLearningModel` |
| `apps/api/src/admin/services/monitoring.service.ts` | 1–135 | `RequestLog` ingestion |

---

## 3. Background Workers & Automated Lifecycle Loops

All automated timers are initialized in `OnModuleInit` (skipped when `NODE_ENV === 'test'`), distributed across API/worker replicas via Redis locks (`this.redis.withLock(...)`):

| Service | Interval | Redis Lock Key | Tables Mutated | Source |
|---|---:|---|---|---|
| `PushWorker` | 2,000 ms | `job:push` (30s) | `PushOutbox`, `PushDelivery`, `PushDevice` | `push.worker.ts:26-47` |
| `TournamentsService` | 5,000 ms | `job:tournaments-lifecycle` | `Tournament`, `Attempt`, `ResultVersion`, `ResultEntry` | `tournaments.service.ts:111-158` |
| `PaidDuelsService` | 5,000 ms | `job:paid-duels-sweep` (20s) | `DuelRoom`, `Duel`, `Wallet`, `WalletTxn`, `LedgerEntry`, `BotPersona` | `paid-duels.service.ts:52-55,363-396` |
| `AttemptsService` | 15,000 ms | `job:auto-submit` (60s) | `Attempt`, `AttemptAnswer`, `ProctorSession`, `XpEvent` | `attempts.service.ts:54,572-581` |
| `ProctoringService` (`flagOffline`) | 15,000 ms | `job:proctor-offline` (30s) | `ProctorFlag`, `ProctorSession` | `proctoring.service.ts:87,766-778` |
| `NotificationScheduler` | 30,000 ms | `job:notification-scheduler` (120s) | `ReminderLog`, `NotificationCampaign`, `Notification`, `PushOutbox` | `scheduler.service.ts:42-83` |
| `PaymentsService` (`expireOrders`) | 60,000 ms | `job:expire-orders` (60s) | `Order`, `Registration`, `Notification` | `payments.service.ts:78,681-693` |
| `AnswerAnalysisService` | 60,000 ms | `job:answer-analysis` (120s) | `ProctorFlag`, `ProctorSession` | `answer-analysis.service.ts:36-38` |
| `DuelsGateway` (`matchmake` / `sweep`) | 1s / 5m | In-memory / Redis adapter | `Duel`, `DuelAnswer`, `User` | `duels.gateway.ts:143-144` |
| `ProctoringService` (`applyRetention`) | 3,600,000 ms | `job:proctor-retention` (10m) | `ProctorSnapshot`, `ProctorFlag`, `ProctorSession` + private files | `proctoring.service.ts:88,781-798` |
| `PetService` (`maybeRunScheduledRetrain`) | Startup + timer | Config `pet.published` interval | `CollectiveLearningModel`, `UserPsychologyProfile` | `pet.service.ts:449-486` |

---

## 4. Entity Lifecycles by Core Domain

### 4.1 `User` & `RefreshToken` Lifecycle

```mermaid
stateDiagram-v2
  [*] --> Registered: register() or firebase()
  Registered --> Onboarded: onboard() sets onboardedAt, UserExam, streakDays=1
  Onboarded --> Active: touchStreak() / login() / refresh()
  Active --> Suspended: Admin suspends (status=SUSPENDED)
  Active --> DeletedAnonymized: deleteUser() or processGdpr('erasure')
  Suspended --> DeletedAnonymized: deleteUser() or processGdpr('erasure')
```

- **Create:** `AuthService.register` (`auth.service.ts:79-88`) or `AuthService.firebase` (`:174-183`) generates a `TW******` `referralCode`, hashes password with `bcrypt(12)`, optionally links `referredById`, and awards referral/welcome coins via `WalletService.grantAutomatic` inside `$transaction`.
- **Read & Session Refresh:** Every `login`, `firebase`, `refresh`, or `me` calls `touchStreak()` -> `applyStreak()` (`auth.service.ts:198-222`), awarding daily login XP (`XpEvent`) and updating `lastActiveOn` (IST date) and `streakDays`. `TokensService.issue` creates a `RefreshToken` (`sha256` hash, 30d user / 1d admin TTL). `TokensService.rotate` (`tokens.service.ts:106-117`) atomically sets `revokedAt = now()` (`updateMany` where `revokedAt: null`); reuse beyond the 10s grace window (`REUSE_GRACE_MS`) revokes all tokens for that owner/subject (`revokeAll`).
- **Update:** `onboard()` (`auth.service.ts:241-327`) locks `User` `FOR UPDATE`, is idempotent once `onboardedAt` is set, replaces `UserExam`, writes profile fields, and awards newcomer coins. `updatePreferences()` (`:329-371`) blocks modifying `dateOfBirth` once set (`ForbiddenException`).
- **Delete (Soft-Anonymization):** Hard SQL `DELETE` is blocked by 9 `ON DELETE RESTRICT` FKs. Both `AdminSupportController.deleteUser` (`admin-ops.controller.ts:441-468`) and `EnterpriseExportsController.processGdpr` (`enterprise-exports.controller.ts:274-293`) verify 0 open refunds/rewards/redemptions/held-coins/duel-seats, then overwrite 7 PII columns on `User`, set `status = 'SUSPENDED'` and `deletedAt = now()`, revoke all `RefreshToken`s, publish Redis `user:invalidated`, and close `DATA_DELETION` tickets.

### 4.2 `Question`, Taxonomy & `ImportJob` Lifecycle

```mermaid
stateDiagram-v2
  [*] --> Staged: validateAndStage() -> QuestionStaging (STAGED)
  Staged --> DRAFT: commitJob() or questions.create()
  DRAFT --> IN_REVIEW: review('SUBMIT')
  DRAFT --> APPROVED: review('APPROVE')
  IN_REVIEW --> APPROVED: review('APPROVE') [publishEligible computed]
  IN_REVIEW --> REJECTED: review('REJECT')
  REJECTED --> IN_REVIEW: review('SUBMIT')
  REJECTED --> DRAFT: review('REOPEN')
  APPROVED --> IN_REVIEW: update() [snapshots QuestionVersion]
  APPROVED --> RETIRED: review('RETIRE')
  RETIRED --> DRAFT: review('REOPEN')
  DRAFT --> [*]: remove() or rollbackJob()
  REJECTED --> [*]: remove()
```

- **Bulk Import Pipeline:** `ImportJobsService` (`import-jobs.service.ts`, `questions-cli.ts`) creates `ImportJob` (`PENDING` → `STAGING` → `VALIDATING` → `IMPORTING` → `COMPLETED` / `PAUSED` / `FAILED` / `ROLLED_BACK`) and stages rows in `QuestionStaging`. Committing upserts taxonomy (`ExamSubject`, `Chapter`, `Topic`, `Subtopic`, `ExamSyllabusNode`), `Question`, `QuestionOption`, `QuestionClassification`, `QuestionSource`, and `QuestionAsset`.
- **Versioning & Review:** `QuestionsService.update` (`questions.service.ts:1619-1661`) saves a full JSON snapshot into `QuestionVersion` (`version = before.version`), increments `Question.version`, replaces `QuestionOption`s, and demotes `APPROVED` → `IN_REVIEW`. `review()` (`:1663-1701`) enforces segregation of duties (`createdById !== admin.id` unless `SUPER_ADMIN`) and recomputes `publishEligible = (status === 'APPROVED' && contentVerified && (licenceStatus === 'CLEARED' || licenceStatus === 'OWNED'))`.
- **Empirical Updates:** `PracticeService.submitAnswer` (`practice.service.ts:1817-1865`) updates `UserTopicMastery` (SM-2 `easeFactor`, `intervalDays`, `nextReviewDueAt`) and `Question` empirical counters (`attemptCount`, `avgTimeSec`, `empiricalAccuracy`) inside a transaction in non-`EXAM` modes (or at session completion in `EXAM` mode).
- **Delete / Rollback:**
  - `QuestionsService.remove` (`questions.service.ts:1716-1725`) permits deletion **only** when `status IN ('DRAFT', 'REJECTED')`; `TestQuestion.questionId` (`ON DELETE RESTRICT`) prevents deleting questions attached to tests.
  - `ImportJobsService.rollbackJob` (`import-jobs.service.ts:2432-2477`) blocks if any job question is non-`DRAFT` or attached to a `Test`, then deletes `DRAFT` questions and resets `QuestionStaging` rows to `ROLLED_BACK`.
  - Taxonomy deletes (`catalog.controller.ts:462-857`) catch `P2003` (`Subject` restricted if `Question`s exist) as HTTP `409`; `Chapter`, `Topic`, `Subtopic` delete and cascade `SET NULL` to `Question`.

### 4.3 `Tournament`, `Test`, `Attempt`, `ResultVersion` Lifecycle

- **`Test`:** Mutable (`writeSections` deletes and recreates `TestSection` and `TestQuestion`) while `_count.attempts === 0` (`tests.service.ts:60-65`). Publishing requires >= 1 question and all questions `APPROVED`. Deletion blocked if attempts, series, or tournaments reference it.
- **`Tournament`:** Moves `DRAFT` → `SCHEDULED` → `REG_OPEN` → `REG_CLOSED` → `LIVE` → `IN_REVIEW` → `FINAL` → `REWARDS_APPROVED` → `CLOSED` (or `CANCELLED`) driven by admin endpoints or the 5s `TournamentsService.autoAdvance` ticker (`tournaments.service.ts:111-188`). Editing material fields after publishing with 0 registrations writes an append-only `TournamentRuleChange` (`:385-389`); edits with `registrations > 0` are blocked (`:372-374`). Only `DRAFT` tournaments can be deleted (`:452`).
- **`Attempt`:** `startPractice` / `startTournament` freezes `Test` + `Question` + `QuestionOption` + answer keys into `Attempt.paper` JSON (`attempts.service.ts:266-272`). Timer starts only when `beganAt` is stamped (`saveAnswers` requires `beganAt !== null`, `:423`). `saveAnswers` uses a single atomic SQL `INSERT ... ON CONFLICT ("attemptId", "questionId") DO UPDATE` (`:429-441`) under `Attempt ... FOR UPDATE`. `submit` (`:517-570`) grades answers in bulk, ends any active `ProctorSession`, and awards XP (`XpEvent`). `autoSubmitDue` sweeps expired attempts every 15s.
- **`ResultVersion` & `ResultEntry`:** `ResultsService.generate` (`results.service.ts:50-119`) marks prior `PROVISIONAL` versions `SUPERSEDED` and creates an immutable ranked snapshot (`ResultEntry`). `finalize` transitions to `FINAL` and awards top-10 XP. `reopen` (`:162-180`) is blocked once any `ResultEntry` has `rewardStatus IN ('APPROVED', 'PAID')`.

### 4.4 `Order`, `PaymentEvent`, `Refund`, `Wallet`, `WalletTxn`, `LedgerEntry` & `Redemption`

- **Orders & Payments (`payments.service.ts`):**
  - Gateway orders (`COIN_TOPUP`, `SERIES_PURCHASE`, `TOURNAMENT_ENTRY`) start `CREATED` (with `expiresAt`, expired every 60s by `expireOrders()`). Webhooks deduplicate via unique `(provider, eventId)` on `PaymentEvent`; capture transitions `CREATED` → `PAID`, posts balanced `LedgerEntry` rows (`GATEWAY_RECEIVABLE` debit, `COIN_LIABILITY_PURCHASED` or `PLATFORM_REVENUE` / `PRIZE_POOL_LIABILITY` credit, plus `GATEWAY_FEES`), and calls `fulfill()`.
  - Coin-funded store/tournament orders (`createCoinOrder`, `:206-258`) deduct `Wallet` (`SPEND` `WalletTxn`) and create `Order` directly in `PAID` (`provider = 'COINS'`).
- **Wallet & Redemptions (`wallet.service.ts`):**
  - `WalletService.move` (`:56-95`) atomically increments/decrements `purchased`, `earned`, `held` under the Postgres `wallet_non_negative` CHECK constraint and appends a `WalletTxn` (immutable via `wallet_txn_append_only` trigger).
  - `redeem` (`:468-597`) acquires `User ... FOR UPDATE` and `RewardItem ... FOR UPDATE`, claims `VoucherCode` via `FOR UPDATE SKIP LOCKED` (or decrements `RewardItem.stock`), checks `redemption_split` CHECK, holds coins (`REDEEM_HOLD`), and either auto-fulfills instant vouchers (`REDEEM_SETTLE`) or waits for admin `APPROVE` / `FULFILL` (with dual-admin check for high-value `UPI_CASH` payouts, `:647-648`) -> triggers 3-tier `ReferralCommission` payouts (`:697-785`).
- **Refunds (`payments.service.ts:534-677`):** `requestRefund` locks `Order`, holds `COIN_TOPUP` coins (`REDEEM_HOLD`) if applicable, creates `Refund` (`REQUESTED`), and sets `Order.status = 'REFUND_PENDING'`. Dual-approval enforced above `refundDualApprovalAbovePaise` (`:569-579`). Processing reverses `LedgerEntry`, `WalletTxn`, `Enrollment` (`revokedAt = now()`), or `Registration` (`CANCELLED`).

### 4.5 `DuelOffer`, `DuelRoom`, `Duel`, `ProctorSession`, `Telemetry` & `Pet`

- **Paid Duels (`paid-duels.service.ts`):** Admin creates `DuelOffer` + `N` `DuelRoom`s (`OPEN`). Player A takes a seat (`WAITING`, `cycle` increments, `holdDuelEntry` moves coins to `DUEL_ESCROW`). Player B joins (`MATCHED`, `Duel` created) or `PaidDuelsService.sweep()` (every 5s) refunds lapsed `WAITING` rooms (`OPEN`) and no-show `MATCHED` rooms (`CANCELLED`). `settle()` pays `winnerId` (`DUEL_PRIZE`) or refunds draws (`DUEL_REFUND`).
- **Proctoring (`proctoring.service.ts`):** `ProctorSession` links 1:1 to `Attempt` (`onDelete: Cascade` from `Attempt`, `Restrict` from `User`). Heartbeat lapses generate `CONNECTION_LOST` `ProctorFlag`s every 15s. Hourly `applyRetention()` purges `ProctorSnapshot` rows, strips `ProctorFlag.evidence`, clears `ProctorSession.snapshotKey`, and deletes private evidence files on disk while keeping `ProctorFlag` rows for audit.
- **Telemetry & Pet (`telemetry.service.ts`, `pet.service.ts`):** Telemetry batches upsert `VisitorSession`, append `UserTelemetryEvent`, and atomically upsert `UserRouteStat` and `UserElementStat`, while updating `User.totalActiveMs` and `PetState` signals. `PetService` tracks `PetPreference`, `PetTutorialHistory`, `PetDelivery` -> `PetAttribution` conversion outcomes, `PetExperimentAssignment`, `UserPsychologyProfile`, and periodic `CollectiveLearningModel` retraining.

### 4.6 Retention & Pruning Summary

| Table(s) | Automated Deletion / Retention? | Manual Admin Deletion? | Trigger / App Guard |
|---|---|---|---|
| `ProctorSnapshot` + `ProctorFlag.evidence` | **YES** (1h `applyRetention()` job) | N/A | Keeps `ProctorFlag` audit record |
| `RequestLog`, `UserTelemetryEvent`, `ExportJob` | **NO** (manual `retention/run` only; DB-002) | **YES** (`POST .../retention/run`, `DELETE jobs/:id`) | Ignores `archiveAfterDays` / `deleteAfterDays` |
| `AuditEvent`, `ConfigChange`, `LedgerEntry`, `WalletTxn` | **NEVER** | **BLOCKED** | `forbid_mutation()` `BEFORE UPDATE OR DELETE` |
| `TournamentRuleChange` | **NEVER** (unless `DRAFT` `Tournament` deleted) | **BLOCKED** on `UPDATE` | `forbid_mutation()` `BEFORE UPDATE` only |
| `RefreshToken`, `AttemptEvent`, `VisitorSession`, `PetEvent`, `PushOutbox`, `PushDelivery`, `Notification` | **NO** (unbounded accumulation) | None | None |

---

## 5. Verification Status & Known Limitations

- **Core Lifecycle & Worker Audit:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**) — All 11 automated interval/scheduler loops and CRUD transaction boundaries verified directly in `apps/api/src/` and local PostgreSQL aggregate counts.
- **Enterprise Retention & Scheduled Exports (`DB-002`):** `PARTIALLY_IMPLEMENTED` (**Confidence: HIGH**) — No automated timer exists; triggers manually via admin endpoints and only deletes `RequestLog`, `UserTelemetryEvent`, and `ExportJob`.
- **Unbounded Token/Event Retention (`DB-010`, `DB-012`):** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**) — `RefreshToken`, `VisitorSession`, `AttemptEvent`, `PetEvent`, `PushOutbox`, `PushDelivery`, and `Notification` lack automated pruning.

---

## 6. Related Documents

- [DATABASE-OVERVIEW.md](./DATABASE-OVERVIEW.md)
- [DATA-INTEGRITY.md](./DATA-INTEGRITY.md)
- [INDEXES-AND-CONSTRAINTS.md](./INDEXES-AND-CONSTRAINTS.md)
- [RELATIONSHIPS.md](./RELATIONSHIPS.md)
