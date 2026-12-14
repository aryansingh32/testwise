# Wallet Architecture & Atomic Concurrency Controls

- **Title:** Two-Bucket Wallet Schema, Append-Only Transaction Log & Safety Invariants
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document covers the PostgreSQL tables, triggers, `CHECK` constraints, row-level locking semantics, transaction types, freeze mechanics, and API/admin operations of `Wallet` and `WalletTxn`.

### Source Files Inspected

- `apps/api/prisma/schema.prisma` (2111–2280)
- `apps/api/prisma/migrations/20261011150000_m7_wallet_proctoring/migration.sql` (1–340 via `rg` matches)
- `apps/api/prisma/migrations/20261013120000_coin_purchases/migration.sql`
- `apps/api/prisma/migrations/20261011190000_paid_duels/migration.sql`
- `packages/shared/src/wallet.ts` (1–227)
- `apps/api/src/wallet/wallet.service.ts` (1–861)
- `apps/api/src/wallet/wallet.controller.ts` (1–307)
- `apps/api/src/wallet/topup-snapshot.ts` (1–11)
- `apps/api/src/wallet/economy-safety.spec.ts` (1–232)
- `apps/admin/src/pages/Wallet.tsx` (1–548)
- `apps/mobile/src/components/Wallet.tsx` (1–181), `apps/mobile/src/app/wallet/index.tsx` (1–187)

---

## 2. Database Schema & Hardware-Enforced Invariants

### 2.1 `Wallet` Model (`schema.prisma:2113-2126`)
- Keyed by `userId` (`@id`, 1:1 with `User`, created lazily via `INSERT ... ON CONFLICT DO NOTHING` in `WalletService.ensure()` at `wallet.service.ts:62`).
- **Four Integer Buckets + Lifetime Counters:**
  - `purchased` (`Int`, default `0`): Spendable on Store, Paid Tournaments, non-UPI Rewards, `ANY` Duels. **Never UPI-withdrawable.**
  - `earned` (`Int`, default `0`): Spendable anywhere; **only bucket eligible for `UPI_CASH` redemptions** and minor/`EARNED_ONLY` duels.
  - `held` (`Int`, default `0`): Coins frozen inside active `Redemption` requests (`PENDING`/`APPROVED`) or `TOPUP_REFUND` holds (`payments.service.ts:555`).
  - `lifetimePurchased`, `lifetimeEarned` (`Int`, default `0`): Monotonically increased on `TOPUP` and `EARN_*`/`GAME_REWARD`/`ADMIN_CREDIT`/`DUEL_PRIZE` credits (`wallet.service.ts:79-80`); **not decremented** on spend or refund!
  - `frozen` (`Boolean`, default `false`) + `frozenReason` (`String?`).
- **PostgreSQL `CHECK` Constraints:**
  - `wallet_non_negative`: `CHECK ("purchased" >= 0 AND "earned" >= 0 AND "held" >= 0)` (`20261011150000_m7_wallet_proctoring:332`).
  - `redemption_split`: `CHECK ("coins" = "fromPurchased" + "fromEarned" AND "fromPurchased" >= 0 AND "fromEarned" >= 0)` (`line 333`).

### 2.2 `WalletTxn` Model (`schema.prisma:2147-2168`)
- **Immutability Trigger (`wallet_txn_append_only`):** `BEFORE UPDATE OR DELETE ON "WalletTxn"` blocks any row modification or deletion at the PostgreSQL trigger layer (`20261011150000_m7_wallet_proctoring:336-337`).
- **Idempotency Constraint:** `idempotencyKey` (`@unique`, `schema.prisma:2161`).
- **15 Transaction Types (`WalletTxnType`, `schema.prisma:2128-2144` & `packages/shared/src/wallet.ts:6-22`):**

| `WalletTxnType` | Bucket Delta Pattern | Origin / Caller |
|---|---|---|
| `TOPUP` | `+purchasedDelta`, `+lifetimePurchased` | `WalletService.fulfilTopUp` (`L351`) |
| `TOPUP_REFUND` | `-heldDelta`, `purchasedDelta` (or negative `purchased` / `held`) | `WalletService.reverseTopUp` (`L395`) |
| `EARN_PRIZE` | `+earnedDelta`, `+lifetimeEarned` | `ResultsService.rewards` (`PAY_COINS`) |
| `EARN_DUEL` | `+earnedDelta`, `+lifetimeEarned` | `DuelsService` free H2H win (`duels.service.ts:182`) |
| `ADMIN_CREDIT` | `+purchasedDelta` OR `+earnedDelta` | `WalletService.adjust` (`L793`) |
| `ADMIN_DEBIT` | `-purchasedDelta` OR `-earnedDelta` | `WalletService.adjust` (`L793`) |
| `REDEEM_HOLD` | `-purchasedDelta`, `-earnedDelta`, `+heldDelta` | `WalletService.redeem` (`L542`), `holdTopUpForRefund` (`L370`) |
| `REDEEM_RELEASE` | `+purchasedDelta`, `+earnedDelta`, `-heldDelta` | `cancel`, `reject/fail`, `releaseTopUpRefundHold` |
| `REDEEM_SETTLE` | `-heldDelta` (burns held coins permanently) | `WalletService.act` (`FULFILL`, `L671`) |
| `DUEL_ENTRY` | `-purchasedDelta`, `-earnedDelta` | `WalletService.holdDuelEntry` (`L194`) |
| `DUEL_REFUND` | `+purchasedDelta`, `+earnedDelta` | `WalletService.refundDuelEntry` (`L222`) |
| `DUEL_PRIZE` | `+purchasedDelta`, `+earnedDelta` (`+lifetimeEarned += earned`) | `WalletService.payDuelPrize` (`L252`) |
| `GAME_REWARD` | `+earnedDelta`, `+lifetimeEarned` | `GameCoinsService`, `AuthService`, `ReferralService`, commissions |
| `SPEND` | `-purchasedDelta` (first), `-earnedDelta` (overflow) | `WalletService.spendForOrder` (`L290`) |
| `SPEND_REFUND` | `+purchasedDelta`, `+earnedDelta` | `WalletService.refundSpend` (`L304`) |

---

## 3. Atomic Mutation Engine (`WalletService.move`, `wallet.service.ts:55-115`)

Every single coin movement in the application funnels through `WalletService.move(tx, opts)`:

```mermaid
flowchart TD
    A["Call move(tx, opts)"] --> B{"idempotencyKey set?"}
    B -->|Yes| C["SELECT WalletTxn WHERE idempotencyKey = key"]
    C -->|Found| D["Return existing txn + replayed: true (No-Op)"]
    B -->|No| E
    C -->|Not Found| E["INSERT INTO Wallet DO NOTHING (ensure row)"]
    E --> F["SELECT Wallet FOR UPDATE (Row Lock)"]
    F --> G{"opts.allowFrozen || !w.frozen?"}
    G -->|Frozen| H["Throw ForbiddenException"]
    G -->|OK| I["Compute after = before + delta"]
    I --> J{"purchasedAfter >= 0 && earnedAfter >= 0 && heldAfter >= 0?"}
    J -->|Negative| K["Throw HttpException(402 INSUFFICIENT_COINS) or BadRequestException"]
    J -->|Valid| L["UPDATE Wallet balances + lifetime counters"]
    L --> M["INSERT immutable WalletTxn (catching P2002 replay)"]
```

### Key Concurrency & Safety Properties
1. **Pessimistic Row Locking:** `SELECT "purchased", "earned", "held", "frozen", "frozenReason" FROM "Wallet" WHERE "userId" = ${userId} FOR UPDATE` (`wallet.service.ts:63`) prevents lost updates and double-spend race conditions across concurrent requests or multi-replica deployments.
2. **Idempotent Replay (`P2002` + Pre-check):** Handles both explicit sequential retries (finding `seen` row before mutation) and parallel race collisions (catching Prisma `P2002` on `idempotencyKey` at `L91-94`, throwing unless inside rollback-safe tx and looking up committed txn). Note: in PostgreSQL, catching a `P2002` inside a transaction requires re-checking before `INSERT`, because an aborted statement in PG invalidates the subtransaction unless `SAVEPOINT` is used—which is why `WalletService.move` checks `findUnique({ where: { idempotencyKey } })` *at the start* (`L59`), minimizing `P2002` to concurrent races!
3. **Freeze Semantics (`wallet.service.ts:67,331-418,787`):**
   - When `wallet.frozen === true`: normal `spendForOrder`, `holdDuelEntry`, `redeem` are **blocked** (`allowFrozen` omitted/false).
   - **Exception (`allowFrozen: true`):** Incoming settlements (`earn`, `fulfilTopUp`, `payDuelPrize`, `refundDuelEntry`, `refundSpend`, `releaseTopUpRefundHold`, `holdTopUpForRefund`, `reverseTopUp`, `cancel`, `reject/fail`, `act FULFILL`, `adjust`) pass `allowFrozen: true` (`wallet.service.ts:138,162,221,251,303,350,369,378,394,593,629,670,803`) so frozen accounts still settle refunds, cancellations, and admin reversals without stranding escrow!
4. **Top-Up Refund Hold Lock (`holdTopUpForRefund`, `wallet.service.ts:363-373`):** Immediately when an admin or system requests a `COIN_TOPUP` refund, `fromPurchased` coins equal to `topupCoins` are moved `purchased -> held` (`REDEEM_HOLD`, memo `TopupRefundHold:${orderId}`) **before** refund approval completes, preventing the student from spending those coins while the refund is pending review!

---

## 4. API Surface & Admin Operations (`wallet.controller.ts`, `admin/Wallet.tsx`)

### Student Endpoints (`/v1/wallet/*`, `UserAuthGuard`)
- `GET /v1/wallet`: Returns `{ wallet: { purchased, earned, available: purchased+earned, held, lifetimePurchased, lifetimeEarned, frozen, frozenReason, coinValuePaise }, txns }` (`page=1..30` default 30, filtered by `type`, `q`).
- `GET /v1/wallet/packs`: Returns active `CoinPack` rows + `wallet` settings context.
- `POST /v1/wallet/topup`: Validates `topUpSchema`, checks caps & minor/DOB rules, freezes `TopUpSnapshot`, creates `COIN_TOPUP` INR order.
- `GET /v1/wallet/rewards`: Returns active `RewardItem` catalog (`with stock remaining`, `myCount` per-user limit tracking).
- `POST /v1/wallet/redeem`: Creates `Redemption` + holds coins + optional auto-fulfill for `VOUCHER`.
- `GET /v1/wallet/redemptions` & `POST /v1/wallet/redemptions/:id/cancel`: Student self-cancellation when status is still `PENDING`.

### Admin Endpoints (`/v1/admin/wallet/*`, `AdminAuthGuard`)
- `GET /v1/admin/wallet/overview` (`wallet.read`): Totals across all wallets (`purchased`, `earned`, `held`), liability in paise, pending redemptions count & cost, packs, rewards, redemptions, and `users` list.
- `POST /v1/admin/wallet/packs` / `PATCH .../packs/:id`: Manage Coin Packs.
- `POST /v1/admin/wallet/rewards` / `PATCH .../rewards/:id` / `POST .../rewards/:id/codes`: Manage Reward Catalog & upload `VoucherCode` batches (`skipDuplicates`).
- `POST /v1/admin/wallet/redemptions/:id/action` (`wallet.write`): `APPROVE`, `FULFILL` (with dual-approval check above ₹500 for `UPI_CASH`), `REJECT`, `FAIL`.
- `POST /v1/admin/wallet/adjust` (`wallet.write`): Manual `purchased` or `earned` credit/debit (`bucket: 'PURCHASED' | 'EARNED'`, positive or negative `coins`, `idempotencyKey`, `reason`). **No dual approval** on manual coin adjustments!
- `POST /v1/admin/wallet/users/:id/freeze` (`wallet.write`): Toggle `frozen` + `frozenReason`.

---

## 5. Verification Status & Known Edge Cases

- **Test Coverage (`economy-safety.spec.ts:1-232`, `commerce-concurrency.spec.ts:1-169`):** Verifies non-negative constraints, `TopupRefundHold` / release flows, snapshot immutability on top-ups, and 24-hour top-up cap calculations.
- **Edge Case 1 — Revaluation Risk:** Updating `wallet.settings.coinValuePaise` immediately revalues `availablePaise = (purchased + earned) * coinValuePaise` for existing balances (`wallet.service.ts:832-835`) and ledger liability deltas on redemption, without creating a balance-sheet revaluation journal entry in `LedgerEntry`.
- **Edge Case 2 — `GDPR` Erasure Safety (`admin-ops.controller.ts:440-470`):** Account deletion/anonymization checks active/pending financial state before erasing PII (`commerce-concurrency.spec.ts` tested).
- **Edge Case 3 — Negative Hold Prevention on `ADMIN_DEBIT`:** `ADMIN_DEBIT` only touches `purchasedDelta` or `earnedDelta`, never `held`; therefore an admin cannot directly debit held coins without first rejecting/failing the underlying redemption or refund hold.

---

## 6. Related Documents

- [COIN-ECONOMY.md](./COIN-ECONOMY.md)
- [REWARD-ECONOMICS.md](./REWARD-ECONOMICS.md)
- [WALLET-JOURNEYS.md](../user-flows/WALLET-JOURNEYS.md)
- [MODULES-PAYMENTS-STORE-WALLET-REFERRAL.md](../backend/modules/MODULES-PAYMENTS-STORE-WALLET-REFERRAL.md)
