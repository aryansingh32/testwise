# Transactions, Locking & Concurrency Safety

- **Title:** Testwise Transactions, Row Locking & Concurrency Mechanisms
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Catalogs every concurrency-control mechanism in `apps/api/src/`: PostgreSQL `SELECT ... FOR UPDATE` & `FOR UPDATE SKIP LOCKED` row locks, Postgres `pg_advisory_xact_lock` transaction-scoped advisory locks, atomic conditional updates (`updateMany`), unique `idempotencyKey` constraints, `PaymentsService.singleFlight` request coalescing, Postgres `wallet_non_negative` check constraint handling, optimistic concurrency checks, and Redis distributed locks. Cross-referenced directly with `commerce-concurrency.spec.ts`, `config-concurrency.spec.ts`, `single-flight.spec.ts`, `tokens.spec.ts`, `registration-consistency.spec.ts`, `referral-graph.spec.ts`.

### Source Files Inspected

- `apps/api/src/wallet/wallet.service.ts` (1–861) & `wallet.controller.ts` (1–307)
- `apps/api/src/payments/payments.service.ts` (1–721), `ledger.service.ts` (1–78), `single-flight.spec.ts` (1–29)
- `apps/api/src/commerce-concurrency.spec.ts` (1–169)
- `apps/api/src/app-config/app-config.service.ts` (248–300) & `config-concurrency.spec.ts` (1–68)
- `apps/api/src/common/tokens.service.ts` (100–120) & `tokens.spec.ts` (1–20)
- `apps/api/src/common/redis.service.ts` (89–121)
- `apps/api/src/tournaments/tournaments.service.ts` (1–459) & `registrations.service.ts` (1–259)
- `apps/api/src/results/results.service.ts` (1–396)
- `apps/api/src/attempts/attempts.service.ts` (1–807)
- `apps/api/src/store/store.service.ts` (1340–1520)
- `apps/api/src/auth/auth.service.ts` (241–372)
- `apps/api/src/referral/referral.service.ts` (1–292) & `referral-graph.ts` (1–16)
- `apps/api/src/engagement/game-coins.service.ts` (1–116)
- `apps/api/src/duels/duels.gateway.ts` (642–783)

---

## 2. Complete Inventory of Database Row Locks & Advisory Locks

Every `$queryRaw` / `$executeRaw` locking call across `apps/api/src/` verified from source:

| Domain / Operation | File : Line | Lock Statement | Concurrency Guarantee |
| :--- | :--- | :--- | :--- |
| **Config Save / Restore** | `app-config/app-config.service.ts:255` | `SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${key}, 0))` | Serializes `update()` / `restore()` per `AppConfig.key` even before first insert; enforces optimistic `expectedVersion` (`409 ConflictException` on mismatch) |
| **Order & Coin Order Creation** | `payments/payments.service.ts:162, 210` | `SELECT pg_advisory_xact_lock(hashtextextended(${input.idempotencyKey}, 0))` | Prevents concurrent identical checkout retries from creating duplicate gateway orders / double-spending coins before unique constraint fails |
| **Order Refund Request** | `payments/payments.service.ts:537` | `SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE` | Serializes refund quota calculation across concurrent requests and moves `COIN_TOPUP` balance to `held` atomically |
| **Refund Approve / Reject / Fail / Process** | `payments/payments.service.ts:563, 587, 624, 632` | `SELECT id FROM "Refund" WHERE id = ${refundId} FOR UPDATE` | Serializes dual-approval state machine (`requestedBy !== actor.id`, second approver != first), prevents double gateway refunds and double hold release |
| **Wallet Redeem & Daily Cap Lock** | `wallet/wallet.service.ts:508, 514` | `SELECT id FROM "User" ... FOR UPDATE` & `SELECT id FROM "RewardItem" ... FOR UPDATE` | Serializes daily redemption cap check, stock decrement, and per-user limit per `(userId, rewardId)` |
| **Voucher Code Claim** | `wallet/wallet.service.ts:542` | `... ORDER BY "expiresAt" ASC NULLS LAST, "createdAt" ASC LIMIT 1 FOR UPDATE SKIP LOCKED` | Non-blocking concurrent claim of unique voucher inventory codes across parallel redemptions |
| **Wallet Top-Up Checkout Lock** | `wallet/wallet.controller.ts:61` | `SELECT id FROM "User" WHERE id = ${u.id} FOR UPDATE` | Serializes daily top-up cap (`maxTopUpPaisePerDay`) check + order creation per user |
| **Store Series Purchase / Unlock** | `store/store.service.ts:1361, 1382, 1383` | `SELECT id FROM "User" ... FOR UPDATE` + `pg_advisory_xact_lock(hashtextextended(${idempotencyKey}, 0))` + `SELECT 1 FROM "User" ... FOR UPDATE` | Serializes free/paid purchase per user + idempotency key; prevents double-charge on already active enrollments (`commerce-concurrency.spec.ts:122-141`) |
| **Tournament Transition & Cancellation** | `tournaments/tournaments.service.ts:165, 360` | `SELECT id FROM "Tournament" WHERE id = ${id} FOR UPDATE` | Serializes worker lifecycle transitions / cancellation & batch refund against registrations |
| **Tournament Registration & Cancel** | `tournaments/registrations.service.ts:109, 148, 203` | `SELECT id FROM "Tournament" ... FOR UPDATE` + `pg_advisory_xact_lock(hashtextextended(${idempotencyKey}, 0))` | Serializes seat capacity allocation, waitlist queue numbering, cancellation, and FIFO waitlist promotion |
| **Tournament Results Publish & Lock** | `results/results.service.ts:168, 200` | `SELECT id FROM "ResultVersion" WHERE id = ${v.id} FOR UPDATE` | Serializes result actions, finalization, and prize/payout triggering |
| **Attempt Start, Answers Save & Submit** | `attempts/attempts.service.ts:332, 419, 525` | `SELECT id FROM "User" ... FOR UPDATE` & `SELECT id FROM "Attempt" ... FOR UPDATE` | Enforces `maxAttempts`, serializes `PUT /answers` / `POST /events` / `POST /submit` & auto-submit against double XP/coin grants |
| **Onboarding & Preference Updates** | `auth/auth.service.ts:256, 345` | `SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE` | Prevents duplicate welcome coin grants and races around immutable `dateOfBirth` updates |
| **Referral Attribution & Anti-Cycle Graph** | `referral/referral.service.ts:199` & `referral-graph.ts:5` | `SELECT id FROM "User" ... FOR UPDATE` + `pg_advisory_xact_lock(hashtextextended('testwise:referral-links', 0))` | Global advisory lock serializes all referral graph edges so concurrent `A -> B` and `B -> A` referrals cannot form cycles |
| **Daily Coin Reward Claim** | `engagement/game-coins.service.ts:38` | `SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE` | Serializes daily check-in streak milestone and daily coin cap (`dailyEarnCap`) enforcement |

---

## 3. Atomic Conditional Updates (`updateMany`) & Check Constraints

1. **Wallet Bucket Non-Negativity (`wallet/wallet.service.ts:56-95`):**
   - `WalletService.move()` first deduplicates on `WalletTxn.idempotencyKey`, ensures the `Wallet` row exists (`upsert`), and applies atomic `{ purchased: { increment: p }, earned: { increment: e }, held: { increment: h } }`.
   - Postgres implicitly row-locks the `Wallet` row for the transaction and enforces CHECK constraint **`wallet_non_negative`** (`line 84`), throwing `'Not enough coins'` (`400 BadRequestException`) if any bucket (`purchased`, `earned`, `held`) would drop below `0`.
2. **Webhook / Gateway Capture Idempotency (`payments/payments.service.ts:342-353, 387-396`):**
   - Signature verification executes **before** writing `PaymentEvent` (`webhook.spec.ts:63-70`), blocking unauthenticated callers from pre-shadowing `(provider, eventId)` unique keys.
   - `applyOutcome()` transitions orders via conditional `tx.order.updateMany({ where: { id: order.id, status: { in: ['CREATED', 'CANCELLED', 'FAILED'] } }, data: { status: 'PAID', ... } })` (`lines 388-392`). Only the transaction with `res.count === 1` posts ledger entries and fulfills enrollment/registration/coins (or auto-refunds if `late === true`).
3. **Refresh Token Rotation (`common/tokens.service.ts:111-116`):**
   - Conditional `updateMany({ where: { id: record.id, revokedAt: null }, data: { revokedAt: new Date() } })`. Within `REUSE_GRACE_MS` (10s), concurrent client tabs receive 401 retry guidance; beyond 10s, `revokeAll()` invalidates all user/admin refresh tokens.
4. **Coupon Quota Claim (`payments/payments.service.ts:184-188, 221-225`):**
   - `updateMany({ where: { id: coupon.id, usedCount: { lt: coupon.maxUses } }, data: { usedCount: { increment: 1 } } })`, rejecting with `409 ConflictException` if `count === 0` (`commerce-concurrency.spec.ts:78-107`).
5. **App Attest Monotonic Counter (`proctoring/attestation.service.ts:231-232`):**
   - `updateMany({ where: { keyId, counter: { lt: counter } }, data: { counter, lastUsedAt } })` blocks iOS assertion replay.
6. **Push Outbox Job Claim (`notifications/push.worker.ts:45`):**
   - `updateMany({ where: { id: job.id, status: 'PENDING' }, data: { status: 'PROCESSING', attempts: { increment: 1 } } })`.

---

## 4. In-Process Coalescing & Financial Ledger Invariants

- **`PaymentsService.singleFlight(key, fn)` (`payments.service.ts:141-154`, `single-flight.spec.ts`):** Prevents connection-pool exhaustion when one client fires N parallel purchase retries with the same `idempotencyKey`: all N callers on that HTTP replica await a single DB transaction + Razorpay API call instead of N threads waiting on `pg_advisory_xact_lock`. Errors are not cached (`finally` deletes `inflight` key).
- **Double-Entry Ledger (`payments/ledger.service.ts:1-78`):** Every rupee capture, fee, coin spend, coin top-up variance (`PLATFORM_PROMO_EXPENSE` / `PLATFORM_REVENUE`), duel escrow (`DUEL_ESCROW`), prize payout, and refund executes inside the caller's `$transaction` and verifies `sum(debits) === sum(credits)` before insert.
- **Top-Up Refund Holds (`wallet.service.ts:364-420`, `commerce-concurrency.spec.ts:10-76`):** `requestRefund()` moves `COIN_TOPUP` coins from `purchased` -> `held` under `"Order" FOR UPDATE`; `rejectRefund` / gateway failure releases `held` -> `purchased`; `processRefund` reverses `held` once confirmed.
- **Duel Slot Locking (`duels/duels.gateway.ts:663-783`):** Synchronous memory slot reservation (`slot[side] = entry`) before async config/DB awaits + `pendingRecords` Promise drain + `finishingDuels` Set guard against simultaneous question resolution and double-forfeit.
- **Distributed Redis Locks (`common/redis.service.ts:89-121`):** `SET lock:{name} {token} PX {ttlMs} NX` + Lua owner-token compare-and-delete coordinates all 9 single-leader background workers across replicas (fails closed if Redis disconnected). Note defect **`API-003`**: `PetService.retrainTimer` lacks `withLock`, causing redundant multi-replica runs colliding on `CollectiveLearningModel.version` (`P2002`).

---

## 5. Related Documents

- [ERROR-HANDLING.md](./ERROR-HANDLING.md)
- [BACKGROUND-WORKERS.md](./BACKGROUND-WORKERS.md)
- [CACHING.md](./CACHING.md)
- [MODULES-CORE-IDENTITY-CMS-NOTIFS.md](./modules/MODULES-CORE-IDENTITY-CMS-NOTIFS.md)
