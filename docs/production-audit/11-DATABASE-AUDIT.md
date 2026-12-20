# 11 — Database Integrity, Schema, Migrations & Seed Audit

**Audit Date:** 2026-12-20  
**Scope (Read-Only):** [schema.prisma](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/schema.prisma), all 39 migrations under `apps/api/prisma/migrations/`, `apps/api/prisma/seed*.ts`, [prisma.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/common/prisma.service.ts), [prisma-url.spec.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/common/prisma-url.spec.ts), and read-only SQL inspection of local Docker database `testwise_audit` (`docker exec testwise-postgres-1 psql -U testwise -d testwise_audit`). No application code or database state was mutated.

---

## 1. Live `testwise_audit` Baseline Metrics

| Metric | Value | Notes |
|---|---|---|
| Base tables (`public`) | 152 | 151 Prisma models + `_prisma_migrations` |
| Views (`public`) | 0 | — |
| Enums (`public`) | 73 | Matches `schema.prisma` (`73` enums) |
| Total indexes | 484 | 152 PK indexes, 98 unique indexes, 1 GIN FTS index, 0 invalid indexes |
| Total constraints (`pg_constraint`) | 364 | 152 PK, 207 FK, 0 `UNIQUE` constraints (Prisma uses unique indexes), 5 `CHECK` |
| Triggers (`public`, non-internal) | 5 | Append-only triggers using `forbid_mutation()` |
| Applied Prisma migrations | 39 | 0 failed / 0 rolled back |
| Unindexed FK constraints (`pg_constraint` vs `pg_index`) | **83** | Confirmed in both `schema.prisma` and live PostgreSQL catalog |
| FK `confdeltype` distribution | 103 Cascade (`c`), 86 SetNull (`n`), 18 Restrict (`r`) | 207 total FKs |
| `timestamp without time zone` columns | **321** | Only 3 columns (all on `_prisma_migrations`) use `timestamptz` |

### Existing DB Safety Controls Verified
- **Append-only `forbid_mutation()` triggers:** `AuditEvent` (`BEFORE DELETE OR UPDATE`), `ConfigChange` (`BEFORE DELETE OR UPDATE`), `LedgerEntry` (`BEFORE DELETE OR UPDATE`), `WalletTxn` (`BEFORE DELETE OR UPDATE`), and `TournamentRuleChange` (`BEFORE UPDATE` only — see `DB-001`).
- **DB `CHECK` constraints (5):**
  - `Wallet.wallet_non_negative`: `purchased >= 0 AND earned >= 0 AND held >= 0`
  - `Redemption.redemption_split`: `coins = fromPurchased + fromEarned AND fromPurchased >= 0 AND fromEarned >= 0`
  - `User.User_dailyGoalQuestions_check`: `dailyGoalQuestions BETWEEN 5 AND 100`
  - `DuelOffer.duel_offer_prize_within_pool`: `entryCoins > 0 AND prizeCoins >= 0 AND prizeCoins <= entryCoins * teamSize * 2` (fixed for team duels in `20261219161000_fix_team_duel_prize_check_constraints`)
  - `DuelRoom.duel_room_prize_within_pool`: `prizeCoins >= 0 AND prizeCoins <= entryCoins * teamSize * 2`
- **GIN Full-Text Search index:** `Question_textEn_fts_idx` using `to_tsvector('english', "textEn")`.
- **No invalid indexes** (`indisvalid = false` count is `0`) and **every model defines a PK**.
- **Note on `prisma-url.ts`:** No standalone `apps/api/src/common/prisma-url.ts` file exists; `withTimeoutDefaults()` is defined in [prisma.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/common/prisma.service.ts#L9-L21) and unit-tested by [prisma-url.spec.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/common/prisma-url.spec.ts).

---

## 2. Findings Summary

| Severity | Count | IDs |
|---|---|---|
| P0 | 0 | — |
| P1 | 5 | `DB-001`, `DB-002`, `DB-003`, `DB-004`, `DB-005` |
| P2 | 6 | `DB-006`, `DB-007`, `DB-008`, `DB-009`, `DB-010`, `DB-011` |
| P3 | 1 | `DB-012` |

---

## 3. Detailed Findings

### `DB-001` (P1) — `TournamentRuleChange` append-only trigger omits `BEFORE DELETE` and cascades from `Tournament`
- **Location:** [migration.sql](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/migrations/20261010200434_audit_append_only/migration.sql#L16-L18), [schema.prisma](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/schema.prisma#L1150-L1155)
- **Evidence:** Live `pg_trigger` shows:
  `CREATE TRIGGER rule_change_append_only BEFORE UPDATE ON public."TournamentRuleChange" FOR EACH ROW EXECUTE FUNCTION forbid_mutation()`.
  Unlike `AuditEvent`, `ConfigChange`, `LedgerEntry`, and `WalletTxn` (all `BEFORE DELETE OR UPDATE`), `TournamentRuleChange` omits `DELETE`, and its `tournamentId` FK has `onDelete: Cascade`.
- **Impact:** Deleting a `Tournament` (or issuing a direct `DELETE`) silently erases its supposedly immutable public rule-change history.
- **Remediation:** Change `TournamentRuleChange.tournamentId` FK to `onDelete: Restrict`, and replace `rule_change_append_only` with `BEFORE UPDATE OR DELETE`.

### `DB-002` (P1) — 83 unindexed foreign key columns in schema and live PostgreSQL
- **Location:** [schema.prisma](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/schema.prisma), verified via `pg_constraint` vs `pg_index` (`indisvalid AND indpred IS NULL`, leading-column prefix match) returning `83`.
- **Impact:** Parent deletes/updates (`SetNull`/`Cascade`/`Restrict`) trigger full sequential scans on child tables, causing lock amplification and latency spikes at 80k+ questions and high attempt volume. Joins and filters on `Question(chapterId|topicId|subtopicId|importBatchId)`, `PracticeAnswer(questionId)`, `TestQuestion(questionId|sectionId)`, `Attempt(testId)`, `NotebookEntry(questionId|examId)`, `UserTopicMastery`, and `Duel`/`Tournament` taxonomy filters degrade sharply.
- **All 83 unindexed FKs by domain:**
  - **Question Bank & Taxonomy (15):** `UserExam(examId)`, `ExamSyllabusNode(parentId, chapterId, topicId, subtopicId)`, `Question(chapterId, topicId, subtopicId, importBatchId)`, `QuestionClassification(subjectId, chapterId, topicId, subtopicId, syllabusNodeId)`, `QuestionStaging(questionId)`.
  - **Practice & Notebook (15):** `UserTopicMastery(examId, subjectId, chapterId, topicId, subtopicId)`, `PracticeSession(examId, subjectId, chapterId, topicId, subtopicId)`, `PracticeAnswer(questionId)`, `UserQuestionBookmark(questionId)`, `NotebookEntry(questionId, examId)`, `NotebookOccurrence(examId)`.
  - **Tests & Tournaments (13):** `Tournament(subjectId, chapterId, topicId, sponsorId, seasonId, testId)`, `TournamentRuleChange(tournamentId)`, `Banner(examId)`, `Test(examId)`, `TestSection(testId)`, `TestQuestion(sectionId, questionId)`, `Attempt(testId)`.
  - **Store, Orders & Rewards (9):** `TestSeries(examId)`, `SeriesReview(userId)`, `SeriesBookmark(seriesId)`, `SeriesView(seriesId)`, `StoreCollectionItem(seriesId)`, `StoreDiscountEvent(examId)`, `Enrollment(seriesId)`, `PaymentEvent(orderId)`, `Redemption(rewardId)`.
  - **Notifications & Support (4):** `NotificationRead(userId)`, `TicketMessage(ticketId)`, `PushOutbox(notificationId)`, `PushDelivery(deviceId)`.
  - **Duels, Compete & Cosmetics (27):** `Duel(examId, chapterId, topicId, subtopicId, seasonId, botPersonaId)`, `DuelParticipant(botPersonaId)`, `DuelCategory(subjectId, chapterId, topicId)`, `DuelOffer(subjectId, chapterId, topicId, subtopicId)`, `DuelRoomSeat(botPersonaId)`, `RatingHistory(duelId, subjectId, seasonId)`, `SeasonStanding(userId)`, `QuestionExposure(questionId)`, `DailyChallenge(examId, subjectId, chapterId, topicId)`, `WeeklyTopicCrown(subjectId)`, `CosmeticItem(seasonId)`, `UserCosmetic(cosmeticId)`.
  *(Counts sum to 15 + 15 + 13 + 9 + 4 + 27 = 83 exact.)*
- **Remediation:** Add `@@index` on high-traffic FKs first (`Question`, `QuestionClassification`, `PracticeAnswer`, `TestQuestion`, `Attempt`, `TestSection`, `PaymentEvent`, `Enrollment`, `NotebookEntry`, `UserQuestionBookmark`, `UserTopicMastery`, `DuelRoomSeat`), deploying online via `CREATE INDEX CONCURRENTLY` in non-transactional migrations for large tables.

### `DB-003` (P1) — 321 timestamp columns lack timezone (`timestamp without time zone`)
- **Location:** [schema.prisma](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/schema.prisma) (Prisma `DateTime` without `@db.Timestamptz(3)`).
- **Evidence:** `information_schema.columns` on `testwise_audit` reports `321` `timestamp without time zone` columns and only `3` `timestamp with time zone` columns (all on `_prisma_migrations`).
- **Impact:** Timestamps depend on session `TimeZone`. Any session/client connected in IST (`Asia/Kolkata`) or local TZ vs UTC silently shifts deadlines (`Attempt.deadlineAt`, `Tournament.endsAt`), daily XP/streak boundaries, and audit logs.
- **Remediation:** Migrate timestamp columns to `timestamptz(3)` (`@db.Timestamptz(3)`) with explicit `USING col AT TIME ZONE 'UTC'` during a scheduled maintenance window, and ensure `TZ=UTC` + Postgres `timezone = 'UTC'` everywhere.

### `DB-004` (P1) — Duplicate migration timestamp prefix `20261219160000`
- **Location:**
  - `apps/api/prisma/migrations/20261219160000_seed_home_sections_defaults/`
  - `apps/api/prisma/migrations/20261219160000_stake_duels_categories_and_idempotency/`
- **Evidence:** Confirmed in `_prisma_migrations`: both share prefix `20261219160000`, relying solely on lexicographical suffix ordering (`seed_home_sections_defaults` ran at `06:57:36.484`, `stake_duels_categories_and_idempotency` at `06:57:36.640`).
- **Impact:** Ambiguous migration ordering creates confusion during reviews/rollbacks and risks collision if Prisma or deployment tooling sorts/keys by timestamp prefix.
- **Remediation:** Avoid rewriting already-applied production migration history; instead enforce unique timestamp prefixes in CI (`ls apps/api/prisma/migrations | cut -d_ -f1 | uniq -d` must be empty) and add a no-op guard for future migrations. For purely fresh DBs only if not yet deployed to prod, rename one prefix and regenerate checksums.

### `DB-005` (P1) — Seed scripts lack production guards, contain hardcoded credentials, and bypass `StorageService`
- **Location:**
  - [seed.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/seed.ts#L19-L25), [seed.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/seed.ts#L497)
  - [seed-stake-categories.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/seed-stake-categories.ts#L6-L31), [seed-stake-categories.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/seed-stake-categories.ts#L75), [seed-stake-categories.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/seed-stake-categories.ts#L337-L338)
  - [seed-original.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/seed-original.ts#L32-L40)
  - [seed-real.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/seed-real.ts), [seed-compete.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/seed-compete.ts)
- **Evidence:**
  - None of the 5 seed scripts guard against `process.env.NODE_ENV === 'production'`.
  - `seed.ts` falls back to `'ChangeMe!2026'` for `SUPER_ADMIN` (`admin@testwise.local`) and prints the plaintext password to stdout (`console.log(\`Seed complete. Admin login: ${email} / ${password}\`)`).
  - `seed-stake-categories.ts` provisions two `ACTIVE` student accounts (`qa.stake.audit@testwise.local`, `qa.stake.rival@testwise.local` — both confirmed present and `ACTIVE` in `testwise_audit`!) with hardcoded password `'QaAudit!2026Password'`, `600` earned coins each, and uses `Date.now()` in `idempotencyKey` on top-up (`qa-topup:${user.id}:${Date.now()}`), breaking strict idempotency on concurrent runs.
  - `seed-original.ts` writes PNG figures directly to `join(process.cwd(), 'uploads', 'questions')` bypassing `StorageService` (and stores relative `/uploads/questions/...` when `PUBLIC_BASE_URL` is unset).
- **Remediation:** Add an explicit `if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_SEED !== 'true') throw new Error(...)` guard at the top of every seed script; require `SEED_ADMIN_PASSWORD` without printing it; gate QA student seeding behind `SEED_QA_USERS=true`; switch `seed-original.ts` to `StorageService`.

### `DB-006` (P2) — 146 unlinked scalar `*Id` columns lacking database FK constraints
- **Location:** [schema.prisma](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/schema.prisma) (117 internal-looking references excluding obvious external/provider IDs).
- **Notable Examples:**
  - Gameplay & Scoring: `AttemptAnswer.questionId`, `ResultEntry.userId`/`attemptId`, `Duel.playerAId`/`playerBId`/`ghostSourceDuelId`/`rematchOfId`, `DuelAnswer.userId`/`questionId`, `DuelRoom.playerAId`/`playerBId`/`duelId`/`winnerId`, `DuelBookingAttempt.seatId`/`duelId`, `TournamentRoom.duelId`.
  - Financial & Compliance: `WalletTxn.refId`/`actorId`, `Order.refId`, `Refund.approvedById`/`secondApproverId`, `VoucherCode.redemptionId`, `Redemption.reviewedById`, `ReferralCommission.redemptionId`, `LedgerEntry.tournamentId`.
  - Content & Admin Actors: `Question.createdById`/`reviewedById`, `QuestionVersion.changedById`, `QuestionClassification.verifiedById`, `QuestionTranslation.reviewerId`, `QuestionErrorReport.resolvedById`, `ImportBatch.createdById`, `ImportJob.createdById`, `AppConfig.updatedById`, `ConfigChange.changedById`, `AuditEvent.actorId`/`entityId`.
  - Proctoring & Cosmetics: `ProctorSession.tournamentId`/`testId`, `ProctorFlag.attemptId`/`userId`/`tournamentId`/`reviewedById`, `ProctorAction.userId`/`adminId`/`flagId`, `User.equippedFrameId`/`equippedTitleId`/`equippedAvatarThemeId`/`equippedTwiCostumeId`.
- **Impact:** PostgreSQL cannot prevent dangling references (e.g., deleting a `Question` leaves orphaned `AttemptAnswer.questionId` / `DuelAnswer.questionId`, or deleting a `User` leaves stale actor/player references).
- **Remediation:** Add DB FKs (with `onDelete: Restrict` or `SetNull` as appropriate, never `Cascade` on financial/audit tables) for core relational columns (`AttemptAnswer.questionId`, `ResultEntry.userId`/`attemptId`, `Duel.playerAId`/`playerBId`, `DuelRoom.duelId`/`winnerId`, `ProctorFlag.attemptId`, `ProctorSession.testId`, etc.). Leave polymorphic `refId`/`actorId`/`entityId` columns documented intentionally.

### `DB-007` (P2) — Implicit default `onDelete` (32 FKs) and risky `Cascade` edges (103 total)
- **Location:** [schema.prisma](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/schema.prisma)
- **Evidence:**
  - 32 Prisma relations omit `onDelete` (PostgreSQL resolves 18 non-null FKs to `RESTRICT` and 14 nullable FKs to `SET NULL`).
  - 29 risky-domain `onDelete: Cascade` relations exist across questions, attempts, duels, and tournaments — including `QuestionOption`, `QuestionVersion`, `QuestionClassification`, `QuestionSource`, `QuestionAsset`, `QuestionTranslation`, `QuestionErrorReport`, `UserQuestionBookmark`, `TournamentRuleChange`, `AttemptAnswer`, `AttemptEvent`, `DuelParticipant`, `DuelAnswer`, `DuelBookingAttempt`, `QuestionExposure`, and `NotebookEntry`.
- **Impact:** Accidental deletion of a parent `Question`, `Attempt`, `Duel`, `Tournament`, or `User` silently destroys historical evidence, error reports, version snapshots, and rule-change logs.
- **Remediation:** Make `onDelete` explicit on all 32 default FKs; change `QuestionVersion`, `QuestionErrorReport`, `TournamentRuleChange`, `AttemptAnswer`, `AttemptEvent`, `DuelAnswer`, and `DuelParticipant` to `Restrict` (use soft-delete/retirement workflows).

### `DB-008` (P2) — 21 nullable unique indexes (5 composite) allow duplicate `NULL` rows under PG defaults
- **Location:** [schema.prisma](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/schema.prisma#L1469), [schema.prisma](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/schema.prisma#L1516-L1517), [schema.prisma](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/schema.prisma#L1945), [schema.prisma](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/schema.prisma#L2876)
- **Evidence:**
  - Composite nullable uniques:
    1. `Attempt(userId, tournamentId, attemptNo)` — `tournamentId` nullable (practice attempts rely on application-level `User FOR UPDATE` lock).
    2. `AttemptEvent(attemptId, clientSessionId, eventId)` — `clientSessionId`, `eventId` nullable.
    3. `AttemptEvent(attemptId, clientSessionId, sequence)` — `clientSessionId`, `sequence` nullable.
    4. `XpEvent(userId, reason, refId)` — `refId` nullable (two events with `refId = NULL` are NOT deduplicated!).
    5. `DuelRoomSeat(roomId, cycle, userId)` — `userId` nullable (expected for empty/bot seats).
  - Single-column nullable uniques (16): `User(email, firebaseUid, phone, referralCode)`, `QuestionPassage(refId)`, `Question(refId)`, `Registration(orderId)`, `TournamentRoom(duelId)`, `TournamentSlot(registrationId)`, `Enrollment(orderId)`, `Order(providerOrderId, manualUtr)`, `Duel(inviteCode)`, `WalletTxn(idempotencyKey)`, `VoucherCode(redemptionId)`, `DuelRoom(duelId)`. (Most single-column nullable uniques are intentional.)
- **Impact:** Duplicate practice `Attempt` rows (if any code path bypasses `User FOR UPDATE`), duplicate `XpEvent` grants with `refId = NULL`, and duplicate `AttemptEvent` rows when `clientSessionId` is omitted.
- **Remediation:** Add partial unique indexes where needed (e.g., `CREATE UNIQUE INDEX ... ON "Attempt" ("userId", "testId", "attemptNo") WHERE "tournamentId" IS NULL` and `ON "XpEvent" ("userId", "reason") WHERE "refId" IS NULL` if one-off grants are intended).

### `DB-009` (P2) — 7 redundant btree indexes add write overhead
- **Location:** [schema.prisma](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/schema.prisma)
- **Evidence:** Leftmost-prefix / duplicate indexes:
  1. `User(referralCode)` — covered by `UNIQUE(referralCode)`
  2. `Question(subjectId, chapterId, topicId)` — covered by `INDEX(subjectId, chapterId, topicId, difficulty)`
  3. `AttemptEvent(attemptId)` — covered by `UNIQUE(attemptId, clientSessionId, eventId)`
  4. `Duel(status)` — covered by `INDEX(status, inviteCode)`
  5. `GDPRRequest(verificationToken)` — covered by `UNIQUE(verificationToken)`
  6. `RequestLog(userId)` — covered by `INDEX(userId, createdAt)`
  7. `DataSubjectRequest(verificationToken)` — covered by `UNIQUE(verificationToken)`
- **Remediation:** Verify zero explicit planner hints / `pg_stat_user_indexes` dependency, then drop the redundant indexes in a migration.

### `DB-010` (P2) — 15 `Float` (`double precision`) columns for marks, scores, mastery, and fee percentages
- **Location:** [schema.prisma](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/schema.prisma)
- **Evidence:** Monetary integer fields (`paise`, `coins`) are cleanly integer-typed; however, scoring/fee fields use IEEE-754 `Float`:
  `Question.{marks, negativeMarks}`, `TestQuestion.{marks, negativeMarks}`, `Attempt.{score, maxScore}`, `AttemptAnswer.marksAwarded`, `ResultEntry.score`, `PracticeSession.{score, maxScore}`, `UserTopicMastery.masteryScore`, `QuestionRelation.score`, `Tournament.platformFeePercent`, `DuelCategory.platformFeePercent`, `CollectiveLearningModel.explorationRate`.
- **Impact:** Binary floating-point artifacts (e.g., `0.33 * 3 != 1.0`, `1.2 - 0.5`) can subtly affect tie-break comparisons or fee percent conversions.
- **Remediation:** Migrate marks/scores and `platformFeePercent` to fixed-point `DECIMAL(10,2)` (or integer hundredths / basis points) where exact arithmetic matters.

### `DB-011` (P2) — Heavy JSON/array denormalization & 52 models lacking `createdAt`
- **Location:** [schema.prisma](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/schema.prisma)
- **Evidence:**
  - **96 `Json` columns**, including large frozen `Attempt.paper` payloads. In [attempts.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/attempts/attempts.service.ts#L918-L999), `testCards()`, `history()`, and `analytics()` load `Attempt.paper` even though it is never used (`analytics()` even explicitly selects `paper: true`!).
  - **17 scalar array columns**, including `PracticeSession.questionIds: String[]` (no normalized join table and no frozen snapshot — see `PRAC-008`).
  - **52 models lack `createdAt`**, including `PracticeSession` (has `startedAt`), `PracticeAnswer` (has `answeredAt`), `QuestionOption`, `AttemptAnswer`, `PaymentEvent`, `ResultEntry`, `ResultVersion`, `UserTopicMastery`, `DuelRoomSeat`, `AppConfig`, and `NotificationRead`.
- **Impact:** Unnecessary heap/TOAST reads and memory pressure on list endpoints; harder forensic auditing and incremental ETL on models without `createdAt`.
- **Remediation:** Add `omit: { paper: true }` (or explicit `select`) to `AttemptsService.{testCards,history,analytics}`; normalize `PracticeSession` items or add a frozen snapshot column; add `createdAt` where missing on operational/financial event tables (`PaymentEvent`, `ResultEntry`, `ResultVersion`, `AttemptAnswer`).

### `DB-012` (P3) — Missing `statement_timeout` & `connection_limit` guidance in Prisma URL helper
- **Location:** [prisma.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/common/prisma.service.ts#L9-L29)
- **Evidence:** `withTimeoutDefaults()` bounds `connect_timeout` (`3s`, `10s` for `.neon.tech`) and `pool_timeout` (`8s`), and `PrismaService` sets `transactionOptions: { maxWait: 15_000, timeout: 20_000 }`. However, it does not append `statement_timeout` or document `connection_limit` per replica (`api1`, `api2`, `worker` sharing one Postgres instance).
- **Impact:** A single runaway full-table `ILIKE` query (e.g., from `QB-008` or `NB-008`) can hold a pool connection indefinitely until client disconnect.
- **Remediation:** Configure Postgres role/database `statement_timeout` (e.g., `15s` for API role, longer for worker/import jobs) and size `connection_limit` explicitly in Compose/Neon env configs.
