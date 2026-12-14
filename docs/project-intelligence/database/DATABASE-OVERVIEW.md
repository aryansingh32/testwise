# Database Overview — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + project-intelligence docs: modified `apps/api/prisma/schema.prisma`, `apps/api/src/*`, `apps/admin/src/*`, `packages/shared/src/*`, `package.json`; untracked `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/`, `apps/api/scripts/questions-cli.ts`, `apps/api/src/practice/`, `data/question-bank-v5/`, `docs/question-bank/`, `docs/project-intelligence/`, `scripts/question-data/`)

---

## 1. Scope & Investigation Methodology

This document summarizes the PostgreSQL + Prisma database architecture, runtime client wiring, seed pipelines, and local runtime state of the Testwise API (`@testwise/api`).

**Methodology:**
1. Line-by-line inspection of `apps/api/prisma/schema.prisma` (3,217 lines), `apps/api/prisma/migrations/migration_lock.toml`, and all 30 SQL migration files under `apps/api/prisma/migrations/*/migration.sql`.
2. Full inspection of all seed scripts (`seed.ts`, `seed-real.ts`, `seed-original.ts`), seed content generators (`apps/api/prisma/content/*.ts`), and JSON dataset shapes (`apps/api/prisma/content/data/*.json`).
3. Line-by-line inspection of `apps/api/src/common/prisma.service.ts`, `apps/api/src/common/audit.service.ts`, and static AST/regex cross-referencing of all `prisma.<model>.<op>`, `$queryRaw`, `$executeRaw`, and `$transaction` call sites across `apps/api/src/` and `apps/api/scripts/`.
4. Read-only catalog and aggregate row-count inspection against the local PostgreSQL instance (`postgresql://testwise:testwise@localhost:5433/testwise`), without dumping or exposing PII or credentials.

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Range | Purpose |
|---|---:|---|---|
| `apps/api/prisma/schema.prisma` | 3,217 | 1–3,217 (full) | Canonical Prisma schema (128 models, 67 enums) |
| `apps/api/prisma/migrations/migration_lock.toml` | 3 | 1–3 (full) | Provider lock (`postgresql`) |
| `apps/api/prisma/migrations/*/migration.sql` (30 files) | 3,848 | All lines (full) | DDL, triggers, CHECK constraints, backfills |
| `apps/api/prisma/seed.ts` | 499 | 1–499 (full) | Idempotent development & baseline prod seed |
| `apps/api/prisma/seed-real.ts` | 95 | 1–95 (full) | Open-licensed JEE Advanced & MedMCQA seed |
| `apps/api/prisma/seed-original.ts` | 137 | 1–137 (full) | Original generated school/quant + SVG figures seed |
| `apps/api/prisma/content/core.ts` | 153 | 1–153 (full) | Deterministic RNG and question expansion helpers |
| `apps/api/prisma/content/db.ts` | 39 | 1–39 (full) | Idempotent Prisma upsert helpers for content seeds |
| `apps/api/prisma/content/figures.ts` | 92 | 1–92 (full) | SVG diagram & bar-chart generators |
| `apps/api/prisma/content/quant.ts` | 229 | 1–229 (full) | Quantitative aptitude template specs |
| `apps/api/prisma/content/school.ts` | 261 | 1–261 (full) | Classes 8–12 math/science templates and facts |
| `apps/api/prisma/content/syllabus.ts` | 70 | 1–70 (full) | CBSE/NCERT & ICSE chapter metadata mapper |
| `apps/api/src/common/prisma.service.ts` | 35 | 1–35 (full) | NestJS `PrismaClient` lifecycle + timeout defaults |
| `apps/api/src/common/audit.service.ts` | 47 | 1–47 (full) | Atomic `AuditEvent` logger with BigInt serialization |
| `apps/api/package.json` | 72 | 1–72 (full) | Prisma CLI & seed scripts (`prisma@6.10.1`) |
| `apps/api/scripts/questions-cli.ts` | 219 | 1–219 (full) | Bulk v5 import CLI (`ImportJob` / `QuestionStaging`) |
| `apps/api/scripts/prepare-question-taxonomy.ts` | 22 | 1–22 (full) | v4 taxonomy pre-seeder |

---

## 3. High-Level Architecture & Key Metrics

| Metric | Verified Value | Evidence |
|---|---|---|
| Database Engine | PostgreSQL (local & prod) | `apps/api/prisma/migrations/migration_lock.toml:3` |
| ORM / Client | Prisma `6.10.1` (`@prisma/client`) | `apps/api/package.json:45,51`; `schema.prisma:1-3` |
| Prisma Models / Tables | **128** models (`129` PG tables incl. `_prisma_migrations`) | `schema.prisma:1-3217`; local `information_schema.tables` |
| Prisma Enums / PG Types | **67** enums | `schema.prisma:1-3217`; local `pg_enum` |
| Model Fields | **1,860** total (**1,574** scalar/enum DB columns, **286** relation fields) | `schema.prisma:1-3217`; local `information_schema.columns` |
| Migrations | **30** applied migrations (`20261010200328_init` to `20261209010000_question_bank_overhaul`) | `apps/api/prisma/migrations/*`; local `_prisma_migrations` |
| Non-PK Indexes | **261** in PostgreSQL (**260** in `schema.prisma` + 1 GIN FTS index) | `schema.prisma`; `20261209010000:493`; local `pg_index` |
| Foreign Keys | **143** FK constraints in PostgreSQL | Local `pg_constraint` (`contype = 'f'`) |
| DB Triggers | **5** append-only `forbid_mutation()` triggers (`AuditEvent`, `ConfigChange`, `TournamentRuleChange`, `LedgerEntry`, `WalletTxn`) | `20261010200434:2-18`, `20261011060000:588-590`, `20261011150000:336-338` |
| DB CHECK Constraints | **5** CHECK constraints (`User`, `Wallet`, `Redemption`, `DuelOffer`, `DuelRoom`) | `20261011150000:332-333`, `20261011190000:28,49`, `20261117150000:2` |
| App-Referenced Models | **125 / 128** models referenced in `apps/api/src/`; **3** models completely unreferenced (`NotificationChannel`, `PaymentProvider`, `DataSubjectRequest`) | Code scan of `apps/api/src/` (incl. nested write on `TicketMessage`) |

---

## 4. Runtime Client Configuration (`PrismaService` & `AuditService`)

```mermaid
flowchart LR
  App["NestJS Controllers & Services"] --> PS["PrismaService (Global CoreModule)"]
  App --> AS["AuditService (Global CoreModule)"]
  PS -->|"withTimeoutDefaults(DATABASE_URL)"| URL["connect_timeout=3 & pool_timeout=8"]
  PS -->|"transactionOptions"| TX["maxWait=15000ms, timeout=20000ms"]
  URL --> PG[("PostgreSQL")]
  TX --> PG
  AS -->|"tx.auditEvent.create()"| PG
```

1. **Connection & Pool Timeouts (`apps/api/src/common/prisma.service.ts:9-26`):**
   - `withTimeoutDefaults(process.env.DATABASE_URL)` injects `connect_timeout=3` and `pool_timeout=8` query parameters if not already present in `DATABASE_URL`. Rationale in source comment (`prisma.service.ts:4-8`): prevents requests from hanging 10–15s on Prisma defaults (5s connect, 10s pool) when DB is unreachable so `/health` and endpoints fail fast with `503`.
   - `transactionOptions` sets `maxWait: 15_000` (15s, overriding Prisma's 2s default for burst queues) and `timeout: 20_000` (20s). Long-running batch import commits/rollbacks explicitly override transaction timeouts per call (e.g., `120_000` ms in `import-jobs.service.ts:2473` and `prepare-question-taxonomy.ts:19`).
2. **Health Probe (`apps/api/src/app.module.ts:91-104`):**
   - `GET /health` races `this.prisma.$queryRaw\`SELECT 1\`` against a 1,500ms timeout; returns HTTP `503` if DB is down or `lifecycle.draining` is `true`.
3. **Audit Writer (`apps/api/src/common/audit.service.ts:22-46`):**
   - `AuditService.log(actor, entry, tx = this.prisma)` writes to `AuditEvent` either standalone or inside the caller's `Prisma.TransactionClient` for atomic rollback/commit guarantees.
   - `toJson()` serializes `BigInt` values to strings via `JSON.stringify` replacer and converts `undefined`/`null` to `Prisma.DbNull`.

---

## 5. Domain Partitioning (128 Models, 67 Enums)

| Domain Group | Models | Enums | Primary Reference Doc |
|---|---:|---:|---|
| 1. Identity, Auth, CMS, Notifications, Support, Referrals & Telemetry | 27 | 15 | [MODELS-IDENTITY-AND-SOCIAL.md](./models/MODELS-IDENTITY-AND-SOCIAL.md) |
| 2. Taxonomy, Question Bank, Bulk Import & Student Practice | 24 | 19 | [MODELS-QUESTION-BANK-AND-LEARNING.md](./models/MODELS-QUESTION-BANK-AND-LEARNING.md) |
| 3. Tournaments, Tests, Attempts, Results, Duels & Proctoring | 22 | 21 | [MODELS-COMPETITIONS-AND-PROCTORING.md](./models/MODELS-COMPETITIONS-AND-PROCTORING.md) |
| 4. Store, Payments/Ledger, Wallet/Rewards, Pet/Psych & Enterprise Admin | 55 | 12 | [MODELS-ECONOMY-ADMIN-AND-PET.md](./models/MODELS-ECONOMY-ADMIN-AND-PET.md) |
| **Total** | **128** | **67** | [COMPLETE-DATA-DICTIONARY.md](./COMPLETE-DATA-DICTIONARY.md) |

---

## 6. Seed Architecture & Data Sources

All three seed entrypoints are defined in `apps/api/package.json:55-58` and are idempotent on re-run:

1. **`seed.ts` (`pnpm --filter @testwise/api seed`, 499 lines):**
   - Creates `AdminUser` (`SUPER_ADMIN`, bcrypt cost 12, `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` fallback).
   - Upserts 9 `Exam` records (`ssc-cgl`, `banking`, `jee-main`, `neet`, `upsc`, `railway`, `class-10`, `class-12`, `olympiad`), 6 `Subject` records, 13 `Topic` records, 5 starter `Question`s (`SEED-QA-001..003`, `SEED-PHY-001`, `SEED-MATH-001`) plus 36 generated practice questions (`SEED-PCT-001..012`, `SEED-RAT-001..006`, `SEED-KIN-001..008`, `SEED-LIN-001..010`).
   - Seeds 5 `HomeSection`s, 3 `Banner`s, 4 `Tournament`s, 6 `Test`s (plus sections/questions), 2 `TestSeries` + `SeriesTest` links, 1 `Coupon` (`WELCOME50`), 8 `Faq`s, 20 `BotPersona`s, 3 `CoinPack`s, 4 `RewardItem`s + 10 `VoucherCode`s (`SAMPLE-TW-0001..0010`), 3 `WAFRule`s, 5 `PCIComplianceCheck`s, and 3 `DataRetentionPolicy` rows (`RequestLog` 30d, `UserTelemetryEvent` 90d, `ExportJob` 7d).
2. **`seed-real.ts` (`pnpm --filter @testwise/api seed:real`, 95 lines):**
   - Reads `apps/api/prisma/content/data/jee-advanced.json` (**467** questions: 92 `MCQ_SINGLE`, 159 `MCQ_MULTI`, 216 `NUMERIC`; 113 physics, 136 chemistry, 218 mathematics across 15 paper sources) and `medmcqa.json` (**1,200** `MCQ_SINGLE` questions across 20 subjects, all 1,200 with explanations, 716 with topics).
   - Upserts `jee-advanced` and `neet-pg` `Exam`s, creates `PREVIOUS_YEAR` `Test`s and 2 free `TestSeries`.
3. **`seed-original.ts` (`pnpm --filter @testwise/api seed:original`, 137 lines):**
   - Combines `schoolQuestions` (`content/school.ts`), `figureQuestions` (`content/figures.ts`), and `quantQuestions` (`content/quant.ts`) mapped via `applySyllabus` (`content/syllabus.ts`), renders SVG diagrams/charts via `@resvg/resvg-js` to PNGs under `uploads/questions/fig-*.png`, and creates `TW-*` `APPROVED` questions, chapter/sectional `Test`s, and free `TestSeries`.
4. **Question Bank CLI (`apps/api/scripts/questions-cli.ts`, 219 lines):**
   - Bulk v5 pipeline (`ImportJobsService`) staging into `ImportJob` / `QuestionStaging` and committing into `ExamSubject`, `Chapter`, `Topic`, `Subtopic`, `ExamSyllabusNode`, `Question`, `QuestionOption`, `QuestionClassification`, `QuestionSource`, and `QuestionAsset` (which explains the ~83.4k questions in the local database).

---

## 7. Local PostgreSQL Runtime Snapshot (Non-PII Aggregates)

Queried read-only on `postgresql://testwise:testwise@localhost:5433/testwise` on 2026-12-11:

- **High-volume Question Bank & Import tables:** `QuestionOption` (313,040), `Question` (83,420), `QuestionSource` (82,469), `QuestionClassification` (81,152), `QuestionStaging` (80,914), `QuestionAsset` (10,622), `Topic` (2,673), `ExamSyllabusNode` (1,239), `Subtopic` (828), `Chapter` (477), `ExamSubject` (82), `Subject` (71), `Exam` (24), `ImportJob` (5), `ImportBatch` (1).
- **Assessment & Competition tables:** `AttemptAnswer` (155,085), `AttemptEvent` (35,815), `Attempt` (7,815), `DuelAnswer` (5,118), `TestQuestion` (4,155), `Duel` (1,023), `TestSection` (296), `Test` (199), `SeriesTest` (188), `DuelRoom` (50), `TestSeries` (27), `BotPersona` (20), `DuelOffer` (20), `Tournament` (4), `Registration` (0), `ResultVersion` (0), `ResultEntry` (0), `ProctorFlag` (7), `ProctorSession` (1), `ProctorAction` (1), `ProctorSnapshot` (0).
- **Identity, Engagement & Economy tables:** `Notification` (36,130), `XpEvent` (32,178), `RequestLog` (21,178), `LedgerEntry` (18,232), `User` (11,175), `PushOutbox` (9,373), `WalletTxn` (9,098), `Wallet` (6,918), `UserTelemetryEvent` (4,838), `PetEvent` (2,987), `AuditEvent` (2,719), `RefreshToken` (1,622), `PetTutorialHistory` (285), `VisitorSession` (179), `ConfigChange` (154), `NotificationRead` (84), `UserElementStat` (54), `Order` (35), `UserExam` (35), `UserRouteStat` (32), `PaymentEvent` (28), `SeriesView` (22), `AdminUser` (21), `Enrollment` (21), `PetPreference` (18), `PetState` (17), `UserPsychologyProfile` (17), `PetDelivery` (16), `CollectiveLearningModel` (13), `ReminderLog` (13), `StoreSection` (12), `TicketMessage` (10), `VoucherCode` (10), `AppConfig` (9), `Faq` (8), `PushDelivery` (6), `SupportTicket` (6), `Banner` (5), `HomeSection` (5), `PCIComplianceCheck` (5), `RewardItem` (4), `CoinPack` (3), `DataRetentionPolicy` (3), `PetAttribution` (3), `Redemption` (3), `WAFRule` (3), `FraudAlert` (2), `Coupon` (1), `PushDevice` (1).
- **Zero-row tables (51 tables):** Includes all Wave-1 Practice tables (`PracticeSession`, `PracticeAnswer`, `UserTopicMastery`, `UserQuestionBookmark`, `QuestionErrorReport`, `QuestionPassage`, `QuestionRelation`, `QuestionTranslation`, `QuestionVersion`), Store v2 optional tables (`SeriesBookmark`, `SeriesReview`, `StoreCollection`, `StoreCollectionItem`, `StoreDiscountEvent`, `StoreDiscountEventItem`), empty Competition/Proctor tables (`Registration`, `ResultVersion`, `ResultEntry`, `ProctorSnapshot`, `AttestedKey`, `BannedDevice`, `TournamentRuleChange`), `ReferralCommission`, `Refund`, `PetExperimentAssignment`, `NotificationCampaign`/`Setting`/`Template`/`PushDevice` (only 1 PushDevice), and 20 of 24 Enterprise tables (`AlertRule`, `BlockedDevice`, `BlockedIP`, `Chargeback`, `CustomDashboard`, `DashboardWidget`, `DataSubjectRequest`, `ExportJob`, `GDPRRequest`, `Incident`, `MaintenanceWindow`, `NotificationChannel`, `PaymentProvider`, `PostMortem`, `RateLimitRule`, `RefundWorkflow`, `Runbook`, `ScheduledExport`, `Settlement`).

---

## 8. Verification Status & Known Limitations

- **Schema & Catalog Parity:** `IMPLEMENTED_AND_RUNTIME_VERIFIED` (**Confidence: HIGH**) — Local PostgreSQL schema exactly matches all 128 models and 67 enums, with documented drifts in triggers, CHECKs, `BannerLinkType` value order, nullable array columns, raw-SQL FK `ON UPDATE`, `PetState.updatedAt` default, and `Question_textEn_fts_idx` (see [DATA-INTEGRITY.md](./DATA-INTEGRITY.md)).
- **Dead Models (`NotificationChannel`, `PaymentProvider`, `DataSubjectRequest`):** `PRESENT_BUT_UNREACHABLE` (**Confidence: HIGH**) — Confirmed 0 references in `apps/api/src/`, `apps/api/scripts/`, and `apps/api/prisma/seed*.ts`.
- **Production DB Data:** Intentionally NOT inspected per read-only & zero-secret rules (`UNKNOWN` runtime counts on production VM).

---

## 9. Related Documents

- [COMPLETE-DATA-DICTIONARY.md](./COMPLETE-DATA-DICTIONARY.md)
- [RELATIONSHIPS.md](./RELATIONSHIPS.md)
- [INDEXES-AND-CONSTRAINTS.md](./INDEXES-AND-CONSTRAINTS.md)
- [MIGRATION-HISTORY.md](./MIGRATION-HISTORY.md)
- [DATA-LIFECYCLE.md](./DATA-LIFECYCLE.md)
- [DATA-INTEGRITY.md](./DATA-INTEGRITY.md)
- [ENTITY-RELATIONSHIP-DIAGRAMS.md](./ENTITY-RELATIONSHIP-DIAGRAMS.md)
