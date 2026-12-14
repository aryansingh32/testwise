# Financial Integrity & Ledger Architecture — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + `docs/project-intelligence/` artifacts)

---

## 1. Scope & Investigation Methodology

This document verifies the double-entry accounting ledger (`LedgerService`), Razorpay/Paytm/Mock payment provider adapters (`providers.ts`), checkout order idempotency & fulfillment (`PaymentsService`), two-bucket coin economy (`WalletService`, `purchased` vs `earned` vs `held`), merch/voucher/UPI redemptions, paid duel escrow/settlement (`PaidDuelsService`), multi-tier referral commission cycle guards (`ReferralService`, `referral-graph.ts`), and database triggers/`CHECK` constraints.

---

## 2. Source Files Inspected

| Source File | Total Lines | Inspected Range | Purpose |
|---|---:|---|---|
| `apps/api/src/payments/providers.ts` | 320 | 1–320 (full) | Razorpay / Paytm / Mock provider signature, timing-safe HMAC, HTTP timeouts |
| `apps/api/src/payments/ledger.service.ts` | 78 | 1–78 (full) | Balanced double-entry ledger invariant (`sum(debit) === sum(credit)`) |
| `apps/api/src/payments/payments.service.ts` | 721 | 1–721 (full) | `singleFlight`, `pg_advisory_xact_lock`, checkout, verify, webhooks, dual-approval refunds |
| `apps/api/src/wallet/wallet.service.ts` | 861 | 1–861 (full) | Atomic conditional balance moves, duel escrow, order spend, `SKIP LOCKED` vouchers, UPI adult/earned gates |
| `apps/api/src/wallet/wallet.controller.ts` | 307 | 1–307 (full) | Student/admin wallet routes & CSV formula escaping (`shippingCsv`) |
| `apps/api/src/duels/paid-duels.service.ts` | 467 | 1–467 (full) | Room join/cancel/settlement, bot bankroll, daily spend limits |
| `apps/api/src/referral/referral.service.ts` | 292 | 1–292 (full) | Referral code claim, tier A/B/C commission payouts, self/cycle prevention |
| `apps/api/src/referral/referral-graph.ts` | 16 | 1–16 (full) | Recursive CTE ancestor lookup + `pg_advisory_xact_lock` cycle prevention |
| `apps/api/src/engagement/game-coins.service.ts` | 116 | 1–116 (full) | Bounded XP/coin reward grants |
| `apps/api/src/admin/enterprise-payments.controller.ts` | 274 | 1–274 (full) | Admin refund dual-approval, chargebacks, reconciliation |
| `apps/api/src/admin/enterprise-security.controller.ts` | 503 | 330–388 | `verifyCoinIntegrity` reconciliation job |
| `apps/api/prisma/migrations/20261011060000_m3_m5/migration.sql` | 594 | 580–594 | `ledger_entry_append_only` trigger |
| `apps/api/prisma/migrations/20261011150000_m7_wallet_proctoring/migration.sql` | 338 | 320–338 | `wallet_non_negative`, `redemption_split`, `wallet_txn_append_only` |
| `apps/api/prisma/migrations/20261011190000_paid_duels/migration.sql` | 62 | 1–62 (full) | `duel_offer_prize_within_pool`, `duel_room_prize_within_pool` |

---

## 3. Actual Implementation Description

| Financial Control | Implementation Summary | Status | Confidence |
|---|---|---|---|
| **Double-Entry Cash & Coin Ledger (`LedgerService`)** | Every financial mutation posts >=2 balanced lines (`debitPaise`, `creditPaise`) enforcing `totalDebit === totalCredit` (`ledger.service.ts:25-70`) backed by PostgreSQL `ledger_entry_append_only` trigger (`forbid_mutation()`). | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| **Wallet Buckets & Conditional Atomic Moves (`WalletService`)** | Separates `purchased`, `earned`, and `held` integer coin balances; `move()` executes conditional `updateMany` (`purchased >= -delta`, `earned >= -delta`, `held >= -delta`), records `WalletTxn` (protected by `wallet_txn_append_only`), and is doubly guarded by Postgres `CHECK wallet_non_negative`. | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| **Gateway Order Idempotency & Verify** | `PaymentsService.singleFlight` deduplicates same-replica retries; `pg_advisory_xact_lock(hashtextextended(idempotencyKey, 0))` serializes cross-replica order creation; `verifyRazorpayPayment` verifies HMAC signature AND fetches order/payment directly from Razorpay API confirming `status === 'captured'`, `currency === 'INR'`, `amount`, and `order_id` (`payments.service.ts:148-199,312-436`). | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| **Paid Duel Escrow & Payout Bounds** | `holdDuelEntry` debits `COIN_LIABILITY_*` -> `DUEL_ESCROW`; `payDuelPrize` checks `entries.length === playerIds.length` and `prize <= entryCoins * 2`, backed by DB `CHECK duel_offer_prize_within_pool` & `duel_room_prize_within_pool`; preserves purchased-vs-earned coin provenance (`wallet.service.ts:178-266`). | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| **Redemption Atomicity & Controls** | `redeem()` locks `User` & `RewardItem` (`FOR UPDATE`), re-checks `reward.updatedAt` to detect concurrent admin price changes, claims vouchers with `SELECT id FROM "VoucherCode" ... FOR UPDATE SKIP LOCKED`, enforces adult (`>=18`) + `EARNED_ONLY` for UPI withdrawals, and enforces DB `CHECK redemption_split` (`wallet.service.ts:468-597`). | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| **Referral Commission Anti-Cycle & Anti-Self-Farm** | `referral-graph.ts:4-16` locks `pg_advisory_xact_lock(hashtext('testwise:referral-links'))` + recursive CTE to forbid cycles; `distributeReferralCommissions` deduplicates `seen` referrer IDs across tiers A/B/C (`referral.service.ts`). | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| **Coin Integrity Audit Endpoint** | `verifyCoinIntegrity` compares `Wallet.(purchased + earned + held)` against `SUM(WalletTxn.*Delta)` (`enterprise-security.controller.ts:338-388`). Capped at `take: 2000` wallets and sums across buckets rather than checking per-bucket parity. | `PARTIALLY_IMPLEMENTED` | `HIGH` |

---

## 4. Detailed Functionality, Data Flow & Control Flow

```mermaid
sequenceDiagram
    participant App as Student Client
    participant API as PaymentsService
    participant DB as PostgreSQL (Tx + Locks)
    participant PG as Razorpay API / Webhook

    App->>API: POST Checkout (idempotencyKey)
    API->>API: singleFlight(key) [in-process dedup]
    API->>DB: BEGIN Tx + pg_advisory_xact_lock(hashtextextended(key,0))
    Note over DB,PG: GAP SEC-010 / PERF-002: External HTTP createOrder holds DB lock!
    API->>PG: Razorpay createOrder / createPaymentLink (10s timeout)
    PG-->>API: providerOrderId + checkoutUrl
    API->>DB: Insert Order (status=CREATED) & COMMIT
    PG->>API: POST Webhook (X-Razorpay-Signature, rawBody)
    API->>API: timingSafeEqual(HMAC-SHA256(rawBody))
    API->>DB: Atomic status=CREATED->PAID + Ledger + Fulfil (Coins/Enroll/Tournament)
```

### 4.1 Database-Level Invariants (Migration-Only SQL)
Verified across `apps/api/prisma/migrations/` and `docs/project-intelligence/database/INDEXES-AND-CONSTRAINTS.md:65-88`:
- **Append-Only Triggers (`forbid_mutation()`):** `ledger_entry_append_only` (`BEFORE DELETE OR UPDATE`) and `wallet_txn_append_only` (`BEFORE DELETE OR UPDATE`) block retroactive tampering even by application code unless altered at DDL level. Note: `prisma db push` without migrations would omit all triggers and `CHECK` constraints (**DB-005**).
- **`CHECK` Constraints:**
  - `wallet_non_negative`: `purchased >= 0 AND earned >= 0 AND held >= 0`
  - `redemption_split`: `coins = fromPurchased + fromEarned AND fromPurchased >= 0 AND fromEarned >= 0`
  - `duel_offer_prize_within_pool`: `entryCoins > 0 AND prizeCoins >= 0 AND prizeCoins <= entryCoins * 2`
  - `duel_room_prize_within_pool`: `prizeCoins <= entryCoins * 2`

### 4.2 Payment Verification, Webhooks & Dual-Approval Refunds
- **HMAC Timing Safety (`apps/api/src/payments/providers.ts`):** Both `RazorpayProvider` and `MockProvider` use `crypto.timingSafeEqual` over SHA-256 HMAC digests computed on `req.rawBody` (never re-serialized JSON). **Caveat:** `PaytmProvider` is a stub/non-configured provider path unless wired; and `PaymentsService` constructor sets `mockSecret` fallback to `sha256('mock:' + (JWT_ADMIN_SECRET ?? 'dev'))` (`payments.service.ts:62`), which is safe only when `MOCK` provider is disabled in production config and `JWT_ADMIN_SECRET` is enforced in prod.
- **Double Verification on Client Return (`PaymentsService.verifyRazorpayPayment`):** Does NOT trust client-supplied success blindly; verifies HMAC signature of `orderId|paymentId`, then issues a server-to-server `provider.fetchPayment(paymentId)` call (`10_000ms` timeout) checking `status === 'captured'`, `currency === 'INR'`, `amount === order.amountPaise`, and `order_id === order.providerOrderId` before idempotently transitioning `Order.status` from `CREATED` -> `PAID`.
- **Dual-Approval Refunds:** Refunds exceeding `refundDualApprovalAbovePaise` (default `50,000` paise = ₹500) transition `REQUESTED -> APPROVED -> REFUNDED` requiring a second distinct admin actor (`approvedBy !== requestedBy`), reversing series enrollments, tournament registrations, or purchased coins atomically alongside `LedgerService` reversal entries.

### 4.3 Two-Bucket Coin Provenance (`purchased` vs `earned` vs `held`)
- **Why buckets matter:** India real-money/gaming & payout compliance requires preventing users from topping up coins via Razorpay and immediately cashing them out via UPI.
  - Top-ups credit `purchased`. Duels/referrals/tournaments/engagement credit `earned` (or preserve exact entry split on refund).
  - Store purchases (`spendForOrder`, `wallet.service.ts:280+`) consume **`purchased` first** so withdrawable `earned` coins remain intact.
  - UPI cash redemptions enforce **`EARNED_ONLY`** AND require the user to pass `isMinor === false` (adult check via `dateOfBirth` / `audience`).
  - Duel entries obey offer/room `entrySource` (`EARNED_ONLY`, `EARNED_FIRST`, or `ANY`), and `payDuelPrize` applies the platform rake against `earned` value first (`const purchased = Math.min(purchasedStakes, prize)` in `wallet.service.ts:249`).

### 4.4 Paid Duel Escrow & Multi-Replica Cancellation Edge Case
- **Escrow Settlement (`PaidDuelsService` & `WalletService`):** Holding entry debits `COIN_LIABILITY_*` and credits `DUEL_ESCROW`; settlement debits `DUEL_ESCROW` and credits `COIN_LIABILITY_*` (winner) + `PLATFORM_REVENUE` (rake = `2 * entryCoins - prize`). Bot stakes deduct/credit `BotPersona` / house ledger accounts transparently.
- **Pool Starvation Risk (`SEC-010` / `PERF-002`):** `PaymentsService.createOrder` (`162, 179`) acquires `pg_advisory_xact_lock` inside a Postgres transaction *before* calling Razorpay's `createOrder` / `createPaymentLink` HTTP APIs (up to two sequential `10_000ms` timeouts if fallback occurs). A slow payment gateway freezes pooled Prisma connections across retries (25 pool slots/container).

---

## 5. Edge Cases & Known Gaps

1. **Coin Integrity Audit Truncation & Bucket Blind Spot (`SEC-008`):** `EnterpriseSecurityController.verifyCoinIntegrity` (`enterprise-security.controller.ts:338-388`) fetches `wallets = await prisma.wallet.findMany({ take: 2000 })` with no cursor/pagination and compares total `(purchased + earned + held)` vs `SUM(purchasedDelta + earnedDelta + heldDelta)`. After 2,000 users, wallets beyond row 2,000 are never audited, and an equal-and-opposite cross-bucket corruption (`+100 earned`, `-100 purchased`) reports zero discrepancy.
2. **`PaymentsService.createOrder` External HTTP Inside DB Lock (`SEC-010` / `PERF-002`):** External Razorpay API latency directly stalls Postgres transaction slots and `pg_advisory_xact_lock` holders.
3. **`AdminWalletController.shippingCsv` vs `EnterpriseExportsController.rowsToCsv` (`SEC-006`):** `wallet.controller.ts:260-264` properly neutralizes CSV formula injection (`/^[\s]*[=+@-]|^[\t\r\n]/`), whereas `enterprise-exports.controller.ts:50-53` does NOT — exposing financial/order/user admin exports to spreadsheet formula injection.
4. **In-Memory Single-Flight Map:** `PaymentsService.inflight` deduplicates concurrent retries on the same replica; cross-replica retries serialize cleanly on Postgres `pg_advisory_xact_lock`, though waiting replicas still hold a DB pool slot while awaiting lock release.

---

## 6. Verification Status

- **Test Verified (`api-jest-real.log`):**
  - `payments/ledger.spec.ts` (double-entry balance invariants)
  - `payments/webhook.spec.ts` (HMAC signature rejection & idempotent fulfillment)
  - `payments/single-flight.spec.ts` (concurrent retry deduplication)
  - `commerce-concurrency.spec.ts` (concurrent purchase/redemption locking)
  - `wallet/economy-safety.spec.ts` (`wallet_non_negative`, `SKIP LOCKED` vouchers, UPI minor/earned-only gates)
  - `duels/paid-economy.spec.ts` (escrow, prize bounds, daily caps)
  - `referral/referral-graph.spec.ts` & `referral/referral.service.spec.ts` (cycle prevention & commission splits)
  - `results/reward-consistency.spec.ts` (tournament prize payout idempotency)

---

## 7. Related Documents

- [SECURITY-ARCHITECTURE.md](./SECURITY-ARCHITECTURE.md)
- [COMPETITION-INTEGRITY.md](./COMPETITION-INTEGRITY.md)
- [CONFIRMED-SECURITY-FINDINGS.md](./CONFIRMED-SECURITY-FINDINGS.md)
- [../database/INDEXES-AND-CONSTRAINTS.md](../database/INDEXES-AND-CONSTRAINTS.md)
