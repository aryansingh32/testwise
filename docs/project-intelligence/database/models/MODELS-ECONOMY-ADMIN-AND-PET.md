# Domain Models: Store Marketplace, Payments/Ledger, Wallet, Pet/Psych & Enterprise Admin — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + project-intelligence docs: modified `apps/api/prisma/schema.prisma`, `apps/api/src/*`, `apps/admin/src/*`, `packages/shared/src/*`, `package.json`; untracked `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/`, `apps/api/scripts/questions-cli.ts`, `apps/api/src/practice/`, `data/question-bank-v5/`, `docs/question-bank/`, `docs/project-intelligence/`, `scripts/question-data/`)

---

## 1. Scope & Investigation Methodology

This document covers **12 enums** and **55 models** across four interconnected subsystems:
1. **Store Marketplace (12 models):** `TestSeries`, `SeriesReview`, `SeriesBookmark`, `SeriesView`, `StoreSection`, `StoreCollection`, `StoreCollectionItem`, `StoreDiscountEvent`, `StoreDiscountEventItem`, `SeriesTest`, `Enrollment`, `Coupon`.
2. **Payments, Double-Entry Ledger & Coin Wallet (10 models):** `Order`, `PaymentEvent`, `Refund`, `LedgerEntry`, `Wallet`, `WalletTxn`, `CoinPack`, `RewardItem`, `VoucherCode`, `Redemption`.
3. **Pet Companion, Experiments & Collective Psychology (9 models):** `PetPreference`, `PetTutorialHistory`, `PetEvent`, `PetState`, `PetDelivery`, `PetAttribution`, `PetExperimentAssignment`, `UserPsychologyProfile`, `CollectiveLearningModel`.
4. **Enterprise Admin, SRE, WAF, Compliance & Observability (24 models):** `Incident`, `Runbook`, `PostMortem`, `MaintenanceWindow`, `AlertRule`, `NotificationChannel` *(dead)*, `BlockedIP`, `BlockedDevice`, `RateLimitRule`, `WAFRule`, `FraudAlert`, `ExportJob`, `GDPRRequest`, `ScheduledExport`, `DataRetentionPolicy`, `PaymentProvider` *(dead)*, `Settlement`, `Chargeback`, `RefundWorkflow`, `PCIComplianceCheck`, `CustomDashboard`, `RequestLog`, `DashboardWidget`, `DataSubjectRequest` *(dead)*.

---

## 2. Source Files Inspected

| Source | Inspected Range | Purpose |
|---|---|---|
| `apps/api/prisma/schema.prisma` | 1363–1707, 2128–2281, 2547–3217 | 12 enums, 55 models |
| `apps/api/prisma/migrations/20261206190000_enterprise_admin/migration.sql` | 1–576 (full) | 24 enterprise tables (`applied_steps_count = 0` in local PG) |
| `apps/api/prisma/migrations/20261130120000_pet_companion/migration.sql` | 1–18 (full) | Raw-SQL FKs omitting `ON UPDATE CASCADE` |
| `apps/api/prisma/migrations/20261208160000_pet_ecosystem_redesign/migration.sql` | 1–89 (full) | `PetState.updatedAt` SQL `DEFAULT CURRENT_TIMESTAMP` |
| `apps/api/src/payments/payments.service.ts` | 1–721 (full) | Orders, webhook idempotency, gateway/coin checkout, refunds, 60s expiry |
| `apps/api/src/payments/ledger.service.ts` | 1–78 (full) | Double-entry posting (`debit == credit`), 32-bit `INT4` ceiling check |
| `apps/api/src/wallet/wallet.service.ts` | 1–861 (full) | `Wallet.move`, `wallet_non_negative`, `SKIP LOCKED` vouchers, 3-tier referral |
| `apps/api/src/store/store.service.ts` | 1340–1510 | Series enrollments, discount events, coin checkout |
| `apps/api/src/pet/pet.service.ts` | 430–520 (+ grep) | Pet state/deliveries/attributions, bandit retraining |
| `apps/api/src/admin/services/monitoring.service.ts` | 1–135 | `RequestLog` PII redaction |
| `apps/api/src/admin/enterprise.controller.ts` | 120–145 | Manual cascade delete of `DashboardWidget` |
| `apps/api/src/admin/enterprise-operations.controller.ts` | 320–475 | Inline `AlertRule.notificationChannels` vs dead `NotificationChannel` |
| `apps/api/src/admin/enterprise-exports.controller.ts` | 1–465 (full) | `ExportJob`, `GDPRRequest`, manual `ScheduledExport` / `DataRetentionPolicy` |

---

## 3. Domain Architecture, Flows & Critical Findings

```mermaid
flowchart LR
  User["User"] -->|"cash / coins"| Ord["Order (refId polymorphic)"]
  Ord --> PE["PaymentEvent (provider, eventId UK)"]
  Ord --> Ref["Refund (RESTRICT)"]
  Ord -->|"fulfill()"| Enr["Enrollment (RESTRICT)"]
  Ord -->|"balanced tx"| Led["LedgerEntry (forbid_mutation)"]
  User -->|"1:1"| Wal["Wallet (CHECK >= 0)"]
  Wal --> WT["WalletTxn (forbid_mutation)"]
  User --> Red["Redemption (CHECK split)"] -->|"SKIP LOCKED"| VC["VoucherCode"]
  User --> Pet["PetState / Delivery / Attribution"]
```

### 3.1 Store, Payments & Wallet
- **Polymorphic `Order.refId` & Ledger Symmetry (`DB-006`, `DB-008`):** `Order.refId` has no DB FK because it spans `Tournament`, `TestSeries`, and `CoinPack`. Successful payments post balanced debit/credit pairs in `LedgerEntry` (`ledger.service.ts`) protected by `ledger_entry_append_only` (`BEFORE UPDATE OR DELETE`). Unlike `Settlement`, `Chargeback`, and `RefundWorkflow` (`BigInt` paise), `LedgerEntry.debitPaise`/`creditPaise` are 32-bit `Int` (`INT4`, max ₹2.14 crore enforced in `ledger.service.ts:44`).
- **Wallet & Voucher Concurrency:** `Wallet` (`wallet_non_negative` CHECK) and `WalletTxn` (`wallet_txn_append_only` trigger) guarantee non-negative coin buckets and immutable coin audit logs. Instant voucher redemptions claim `VoucherCode` rows via `FOR UPDATE SKIP LOCKED` (`wallet.service.ts:540-542`). `RewardItem.variants` is physically nullable in PG despite `@default([])` (`DB-005`).

### 3.2 Pet Companion & Collective Learning
- **FK Update & Default Drifts (`DB-005`):** `PetPreference`, `PetTutorialHistory`, and `PetEvent` FKs to `User` have `ON UPDATE NO ACTION` (`20261130120000:2,8,13`) instead of `CASCADE`, and `PetState.updatedAt` carries an explicit SQL `DEFAULT CURRENT_TIMESTAMP` (`20261208160000:28`).
- **Logical Refs (`DB-006`):** `PetEvent.tutorialId`/`sessionId`/`campaignId`/`deliveryId`, `PetDelivery.sessionId`, and `PetAttribution.deliveryId`/`refId` omit DB FKs.

### 3.3 Enterprise Admin & Compliance Subsystems
- **Three Dead Models (`DB-001`):** `NotificationChannel`, `PaymentProvider`, and `DataSubjectRequest` have **0** code references across `apps/api/src/`, `scripts/`, and `seed*.ts`, and **0 rows** in local PG (`AlertRule.notificationChannels` uses inline JSON, `payments.gateway` uses `AppConfig` + TS adapters, and GDPR flows exclusively use `GDPRRequest`).
- **Out-of-Band Migration (`DB-004`):** `20261206190000_enterprise_admin` has `applied_steps_count = 0` in local `_prisma_migrations`.
- **Unautomated Retention & Scheduled Exports (`DB-002`):** `DataRetentionPolicy` (3 seeded rows) and `ScheduledExport` have no background worker loop; `runRetention()` ignores `archiveAfterDays` and `deleteAfterDays` and handles only `RequestLog`, `UserTelemetryEvent`, and `ExportJob`.
- **Enterprise Structural Conventions (`DB-005`, `DB-006`, `DB-008`, `DB-012`):**
  - Only `PostMortem.incidentId -> Incident.id` has a DB FK across all 24 enterprise tables (`DashboardWidget` cascade relies on manual `deleteMany` in `enterprise.controller.ts:132`).
  - Only `Incident` uses Prisma enums; all other enterprise tables use string-typed statuses/severities and nullable array columns (`Incident.affectedServices`, `Runbook.triggerConditions`, `PostMortem.contributingFactors`, `MaintenanceWindow.affectedServices`, `PaymentProvider.capabilities`).
  - `RequestLog` redacts `userAgent: null` and `piiRedacted: true` (`monitoring.service.ts:103-108`), though raw `ip` remains unredacted during soft account deletion (`DB-003`).

---

## 4. Complete Schema Definitions (12 Enums, 55 Models)

## Enums (12)

| Enum Name | Schema Lines | Values |
|---|---|---|
| `SeriesStatus` | `schema.prisma:1363-1367` | `DRAFT`, `PUBLISHED`, `ARCHIVED` |
| `EnrollmentSource` | `schema.prisma:1553-1557` | `PURCHASE`, `FREE`, `ADMIN_GRANT` |
| `OrderKind` | `schema.prisma:1594-1598` | `TOURNAMENT_ENTRY`, `SERIES_PURCHASE`, `COIN_TOPUP` |
| `OrderStatus` | `schema.prisma:1600-1607` | `CREATED`, `PAID`, `FAILED`, `CANCELLED`, `REFUND_PENDING`, `REFUNDED` |
| `RefundStatus` | `schema.prisma:1662-1668` | `REQUESTED`, `APPROVED`, `REJECTED`, `PROCESSED`, `FAILED` |
| `WalletTxnType` | `schema.prisma:2128-2144` | `TOPUP`, `TOPUP_REFUND`, `EARN_PRIZE`, `EARN_DUEL`, `ADMIN_CREDIT`, `ADMIN_DEBIT`, `REDEEM_HOLD`, `REDEEM_RELEASE`, `REDEEM_SETTLE`, `DUEL_ENTRY`, `DUEL_REFUND`, `DUEL_PRIZE`, `GAME_REWARD`, `SPEND`, `SPEND_REFUND` |
| `RewardKind` | `schema.prisma:2185-2190` | `MERCH`, `VOUCHER`, `UPI_CASH`, `OTHER` |
| `RedemptionStatus` | `schema.prisma:2239-2246` | `PENDING`, `APPROVED`, `FULFILLED`, `REJECTED`, `CANCELLED`, `FAILED` |
| `IncidentSeverity` | `schema.prisma:2671-2676` | `SEV1`, `SEV2`, `SEV3`, `SEV4` |
| `IncidentStatus` | `schema.prisma:2678-2684` | `open`, `investigating`, `mitigating`, `resolved`, `closed` |
| `IncidentType` | `schema.prisma:2686-2694` | `outage`, `degradation`, `security`, `data`, `performance`, `payment`, `fraud` |
| `IncidentSource` | `schema.prisma:2696-2702` | `alert`, `manual`, `monitoring`, `user_report`, `external` |

## Models (55)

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

---

## 5. Verification Status & Known Limitations

- **Schema & Catalog Parity:** `IMPLEMENTED_AND_RUNTIME_VERIFIED` (**Confidence: HIGH**) — All 55 models and 12 enums match live PostgreSQL (`RequestLog` 21,178 rows, `LedgerEntry` 18,232, `WalletTxn` 9,098, `Wallet` 6,918, `PetEvent` 2,987, `PetTutorialHistory` 285, `Order` 35, `PaymentEvent` 28, `SeriesView` 22, `Enrollment` 21, `PetPreference` 18, `PetState` 17, `UserPsychologyProfile` 17, `PetDelivery` 16, `CollectiveLearningModel` 13, `StoreSection` 12, `VoucherCode` 10, `PCIComplianceCheck` 5, `RewardItem` 4, `CoinPack` 3, `DataRetentionPolicy` 3, `PetAttribution` 3, `Redemption` 3, `WAFRule` 3, `FraudAlert` 2, `Coupon` 1; 29 tables at 0 rows).
- **Dead Models (`NotificationChannel`, `PaymentProvider`, `DataSubjectRequest`):** `PRESENT_BUT_UNREACHABLE` (**Confidence: HIGH**).
- **Retention & Scheduled Export Automation:** `PARTIALLY_IMPLEMENTED` (**Confidence: HIGH**) — Manual admin triggers only (`DB-002`).

---

## 6. Related Documents

- [COMPLETE-DATA-DICTIONARY.md](../COMPLETE-DATA-DICTIONARY.md)
- [RELATIONSHIPS.md](../RELATIONSHIPS.md)
- [DATA-INTEGRITY.md](../DATA-INTEGRITY.md)
- [DATA-LIFECYCLE.md](../DATA-LIFECYCLE.md)
