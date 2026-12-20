# 10 — Wallet, Payments, Refunds & Referral Financial Audit

**Audit Date:** 2026-12-20  
**Scope:** Read-only code, schema, migration, and unit-test audit of wallet, payment gateways (`MOCK`, `RAZORPAY`, `MANUAL_UPI`, `PAYTM`), double-entry ledger, refunds, dual-approval workflows, store purchases/discounts/coupons, tournament registrations/results payouts, paid-duel escrow/settlement, enterprise payments admin, and multi-tier referrals.  
**Repository:** `/home/unknown/Desktop/projects/testwise`  
**Companion Architecture Doc:** [wallet-payments.md](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/business-modules/wallet-payments.md)

> [!CAUTION]
> **Audit Verdict — Not Ready for Real-Money Scale Without P0/P1 Remediation.**  
> Three P0 flaws allow (1) complete single-admin bypass of dual-approval refund controls via `EnterprisePaymentsController`, (2) real-money refund vs. coin double-spend on re-requested `COIN_TOPUP` refunds, and (3) silently dropped refunds on failed late-payment/over-capacity tournament captures. In addition, external Razorpay HTTP calls run inside `pg_advisory_xact_lock` + `User FOR UPDATE` transactions with a timeout exceeding the DB transaction limit.

---

## Executive Summary

| Severity | Count | Findings |
|---|---|---|
| **P0 — Critical** | **3** | `FIN-001`, `FIN-002`, `FIN-003` |
| **P1 — High** | **9** | `FIN-004` – `FIN-012` |
| **P2 — Medium** | **8** | `FIN-013` – `FIN-020` |
| **P3 — Low / Hygiene** | **4** | `FIN-021` – `FIN-024` |
| **Total** | **24** | `FIN-001` – `FIN-024` |

### Top Verified Strengths
- **Append-only DB triggers** actively guard `LedgerEntry` (`ledger_entry_append_only`), `WalletTxn` (`wallet_txn_append_only`), `AuditEvent` (`audit_event_append_only`), and `ConfigChange` (`config_change_append_only`).
- **Dual-bucket DB CHECK constraints** enforce `Wallet` non-negativity (`wallet_non_negative`), `Redemption` bucket split integrity (`redemption_split`), and team-duel prize caps (`duel_offer_prize_within_pool`, `duel_room_prize_within_pool` updated in `20261219161000`).
- **Unsigned webhook rejection**: `PaymentsService.handleWebhook` rejects invalid HMAC signatures (`timingSafeEqual`) before inserting into `PaymentEvent`, preventing forged event-ID poisoning (`payments.service.ts:445-449`).
- **Cycle-safe referral linking**: Both `ReferralService.claim` and `AuthService.onboard` acquire `pg_advisory_xact_lock(hashtextextended('testwise:referral-links', 0))` and run recursive CTE cycle detection (`referral-graph.ts:4-16`). `WalletService.distributeReferralCommissions` tracks `seen = new Set([sourceUserId])`, floors sub-coin commissions, and fires **only** for `UPI_CASH` redemptions (not `VOUCHER`).
- **Top-up term snapshotting**: `Order.purchaseSnapshot` pins `coins`, `bonusCoins`, `coinValuePaise`, and `title` (`topup-snapshot.ts:3-11`), rejecting corrupt payloads rather than falling back to modified packs.
- **`mockPay` production gate**: `PaymentsService.mockPay` and `activeTopUpMethod` reject `MOCK` when `NODE_ENV === 'production'`.
- **CSV formula injection defense**: `AdminWalletController.shippingCsv` neutralizes leading `=`, `+`, `@`, `-`, `\t`, `\r`, `\n` (`wallet.controller.ts:260-264`).

### Live Test Verification (Read-Only)
Executed `cd apps/api && npx jest src/wallet/economy-safety.spec.ts --no-color`:
- **Result:** `1 failed, 14 passed, 15 total` (`Command exited with code 0` — Jest exited non-zero under `|| true`).
- **Failing Test:** `WalletService.assertCanTopUp() excludes expired CREATED orders from the 24h cap`
- **Error:** `ForbiddenException: Daily top-up limit is ₹2,000` at [wallet.service.ts:419](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/wallet.service.ts#L419) — see `FIN-011`.

---

## Financial Invariant Matrix

| # | Invariant | Enforced In App? | Enforced In DB? | Status | Evidence / Violating Findings |
|---|---|---|---|---|---|
| 1 | `Wallet.purchased >= 0`, `earned >= 0`, `held >= 0` | Yes (`move`) | **Yes** (`wallet_non_negative` CHECK) | **PASS** | `20261011150000_m7_wallet_proctoring/migration.sql:332` |
| 2 | `Redemption.coins = fromPurchased + fromEarned`, both `>= 0` | Yes (`redeem`) | **Yes** (`redemption_split` CHECK) | **PASS** | `20261011150000_m7_wallet_proctoring/migration.sql:333` |
| 3 | `purchased` coins can never be cashed out to `UPI_CASH` | Yes (`wallet.service.ts:515` + Zod `wallet.ts:185`) | **No** (no CHECK across tables) | **PARTIAL** | App-only; `FIN-007` |
| 4 | `LedgerEntry` & `WalletTxn` rows are immutable (no UPDATE/DELETE) | Yes (append-only API) | **Yes** (`forbid_mutation()` triggers) | **PASS** | `20261011060000_m3_m5/migration.sql:588`, `20261011150000:336` |
| 5 | `SUM(debitPaise) = SUM(creditPaise)` per `txnId` & nonnegative single-sided lines | Yes (`ledger.service.ts:42-52`) | **No** (no CHECK / constraint trigger) | **PARTIAL** | DB bypassable via raw SQL/migrations; `FIN-007` |
| 6 | Outstanding wallet coins × `coinValuePaise` = `COIN_LIABILITY_PURCHASED + COIN_LIABILITY_EARNED` | **No** (live rate re-read on spend/redeem/duel) | **No** | **FAIL** | `FIN-005`, `FIN-017` |
| 7 | Refunds > `refundDualApprovalAbovePaise` (₹500) require two distinct admins | **Bypassed** | **No** | **FAIL** | `FIN-001`, `FIN-008`, `FIN-016` |
| 8 | Refund requester cannot approve own refund | **Bypassed** | **No** | **FAIL** | `FIN-001`, `FIN-008` |
| 9 | `COIN_TOPUP` refund cannot execute after coins are spent (no double-spend) | **Broken on retry** | **No** | **FAIL** | `FIN-002` |
| 10 | Every captured payment is either fulfilled OR refunded | **Broken on error** | **No** | **FAIL** | `FIN-003` |
| 11 | No external gateway HTTP I/O inside DB transactions / row / advisory locks | **Violated** | N/A | **FAIL** | `FIN-004` |
| 12 | Webhook HMAC verified against raw bytes, currency=`INR`, amount=exact, idempotent | Partial (currency missing; `REFUND_PROCESSED` & disputes ignored) | Unique `(provider, eventId)` | **FAIL** | `FIN-006`, `FIN-021` |
| 13 | Spending drains `purchased` before `earned` (protects withdrawable balance) | Broken in `compete.service.ts` | N/A | **FAIL** | `FIN-012` |
| 14 | `DuelRoom`/`DuelOffer` prize `<= entryCoins * teamSize * 2` | Yes | **Yes** (`duel_*_prize_within_pool`) | **PARTIAL** | `DuelRoom` lacks `entryCoins > 0`; `FIN-007`, `FIN-014` |
| 15 | `BotPersona.coinBalance >= 0` | Racy (read-modify-write) | **No** | **FAIL** | `FIN-007`, `FIN-014` |
| 16 | Referral graph is acyclic (no self/circular commissions) | Yes (`lockReferralGraph` + CTE + `seen`) | **No** | **PASS (App)** | `referral-graph.ts:4-16`, `wallet.service.ts:821` |
| 17 | Referral commissions trigger only on `UPI_CASH`, never on `VOUCHER` | Yes (`wallet.service.ts:758`) | N/A | **PASS** | `economy-safety.spec.ts` |
| 18 | Referral signup bonuses resist Sybil farming & commission % capped <= reasonable bound | **No** (no verification, up to 300% total) | **No** | **FAIL** | `FIN-010` |
| 19 | `Order` / `Refund` / `CoinPack` / `RewardItem` / `Coupon` positive & bound checks | Partial | **No** | **FAIL** | `FIN-007`, `FIN-015` |
| 20 | `TournamentRuleChange` append-only for UPDATE and DELETE | N/A | **UPDATE only** (DELETE allowed) | **PARTIAL** | `FIN-007` |
| 21 | Paid tournament cancellations occur only while `REG_OPEN` (under row lock) | **No** (TOCTOU outside TX) | N/A | **FAIL** | `FIN-009` |
| 22 | Integer paise/coin precision without silent rounding loss or overflow | Partial (`Int` 32-bit vs `BigInt`, `ceil` vs `round`) | `Int` max ₹2.14 Cr | **PARTIAL** | `FIN-005`, `FIN-007`, `FIN-008`, `FIN-015`, `FIN-017` |

---

## Detailed Findings

### P0 — Critical

#### `FIN-001` — Dual-Approval, Self-Approval & State-Machine Bypass in `EnterprisePaymentsController` Refund Workflows
- **Severity:** **P0 — Critical**
- **Evidence:**
  - [enterprise-payments.controller.ts:195-243](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/enterprise-payments.controller.ts#L195-L243)
  - [payments.service.ts:662-687](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/payments.service.ts#L662-L687) (`requestRefund(..., autoApprove = false)`)
  - [payments.service.ts:690-709](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/payments.service.ts#L690-L709) (`approveRefund` dual-approval check)
  - [config.ts:229,236](file:///home/unknown/Desktop/projects/testwise/packages/shared/src/config.ts#L229-L236) (`refundDualApprovalAbovePaise: 50000`)
- **Root Cause:**
  1. `POST /v1/admin/enterprise/payments/refunds/:id/process` (`processRefundWorkflow`, line 195) calls `this.payments.requestRefund(linkedOrder.id, Number(wf.amountPaise), wf.reason, actor, true)` with **`autoApprove = true`**. This skips `approveRefund()` completely, bypassing both `r.requestedBy === actor.id` self-approval prevention and `r.amountPaise > refundDualApprovalAbovePaise` dual-approval enforcement.
  2. The endpoint requires only `Permission.PAYMENTS_WRITE` (not `Permission.FINANCE_WRITE`).
  3. There is **no status guard** on `wf.status`: a workflow in `requested`, `rejected`, or even `completed` can be processed directly.
  4. When `linkedOrder` is missing or not in `'PAID'` status (e.g., `REFUND_PENDING`, `CANCELLED`), line 199-215 **still marks the workflow `'completed'`** and fabricates `providerRefundId = "wf_ref_" + Date.now()`.
  5. `PATCH /v1/admin/enterprise/payments/refunds/:id` (`actionRefundWorkflow`, line 222) permits arbitrary status transitions (`completed` → `rejected` → `process`) with no separation of duties between entries in `approvalChain`.
- **Reproduction:**
  1. Obtain one admin JWT possessing `PAYMENTS_WRITE` (even without `FINANCE_WRITE`).
  2. Locate any `RefundWorkflow` row with `amountPaise = 500000` (₹5,000, 10× the dual-approval threshold) and `status = 'requested'` (or `'rejected'`).
  3. Call `POST /v1/admin/enterprise/payments/refunds/<wfId>/process`.
  4. The API immediately invokes Razorpay refund with `autoApprove = true`, marks the refund `PROCESSED`, and sets `RefundWorkflow.status = 'completed'`.
- **Impact:** Unauthorized or collusive single-admin exfiltration of real funds via refunds of arbitrary size; fabricated `wf_ref_*` settlement records in finance dashboards; complete circumvention of `AdminFinanceController` dual-approval controls.
- **Remediation:**
  - Remove `autoApprove = true` from `processRefundWorkflow`; route enterprise refund workflows through the same `requestRefund` → `approveRefund` (first + second distinct approver) state machine in `PaymentsService`.
  - Enforce `Permission.FINANCE_WRITE` on refund approval/processing.
  - Validate strict state transitions (`requested` → `under_review` → `approved` → `completed`, or → `rejected`) inside a row-locked DB transaction (`FOR UPDATE`), and never fabricate `providerRefundId` when `linkedOrder` is missing or not `PAID`.
  - Require `actor.id` distinct from `wf.requestedBy` and prior `approvalChain` approvers.

---

#### `FIN-002` — Re-requested `COIN_TOPUP` Refund Replays Hold Key, Enables Coin Double-Spend, and Leaves `Order` Stuck in `REFUND_PENDING`
- **Severity:** **P0 — Critical**
- **Evidence:**
  - [wallet.service.ts:443-496](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/wallet.service.ts#L443-L496) (`assertTopUpRefundable`, `holdTopUpForRefund`, `releaseTopUpRefundHold`, `reverseTopUp`)
  - [payments.service.ts:750-758](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/payments.service.ts#L750-L758) (`processRefund` catch block)
- **Root Cause:**
  1. All three top-up refund hold keys are scoped to **`order.id`** rather than **`refund.id`**: `topup-hold:${order.id}` (line 465), `topup-release:${order.id}` (line 478), and `topup-refund:${order.id}` (line 490).
  2. When Refund #1 is rejected (`rejectRefund`) or fails at Razorpay (`processRefund` line 755), `releaseTopUpRefundHold` creates `topup-release:${order.id}` returning coins to `purchased`.
  3. Worse, in `processRefund`'s `catch` block (lines 751-756), `Refund.status` is set to `'FAILED'` **but `Order.status` is never reverted from `'REFUND_PENDING'` back to `'PAID'`**.
  4. When Refund #2 is later requested on the same order:
     - `holdTopUpForRefund` checks `w.purchased < txn.purchasedDelta` (passes), then calls `this.move(..., idempotencyKey: 'topup-hold:${order.id}')`. Because that key already exists, `move` returns `replayed: true` and **moves zero coins into `held`**.
     - The student is now free to spend all purchased coins (e.g., buy test series, enter paid duels, redeem merch/vouchers).
     - On approval/execution of Refund #2, `assertTopUpRefundable` (lines 446-447) sees the old `topup-hold:${order.id}` row with `refType === 'TopupRefundHold'` and **returns early** without checking `w.purchased`.
     - Razorpay executes the **real-money refund**.
     - `reverseTopUp` (lines 485-490) sees `hold?.refType === 'TopupRefundHold' && hold.heldDelta === txn.purchasedDelta`, attempts `{ held: -txn.purchasedDelta }`, hits DB CHECK `wallet_non_negative`, and **rolls back the DB transaction** — leaving real money refunded externally while the coins were already spent and the DB refund remains un-processed.
  5. Additionally, when no `topup-hold` exists (legacy path), `assertTopUpRefundable` runs outside any transaction before the external Razorpay HTTP call (`payments.service.ts:739`), creating a TOCTOU spend window.
- **Reproduction:**
  1. Student buys ₹100 coin pack (1,000 coins).
  2. Admin requests Refund #1 → `topup-hold:<orderId>` moves 1,000 coins `purchased → held`.
  3. Admin rejects Refund #1 (or Razorpay returns transient 502) → `topup-release:<orderId>` moves 1,000 coins `held → purchased`. (On gateway failure, `Order.status` remains stuck in `REFUND_PENDING`.)
  4. Admin requests Refund #2 → `holdTopUpForRefund` silently replays `topup-hold:<orderId>`, leaving all 1,000 coins in `purchased`.
  5. Student spends 1,000 coins in Store or Stake Duels (`purchased = 0, held = 0`).
  6. Admin approves Refund #2 → `assertTopUpRefundable` short-circuits `true` → Razorpay refunds ₹100 → `reverseTopUp` throws `Not enough coins` (`wallet_non_negative`), rolling back ledger/status updates.
- **Impact:** Direct double-payout loss (real money refunded + coins spent on real goods/stakes), corrupted `Order`/`Refund` state, and manual reconciliation required.
- **Remediation:**
  - Scope hold, release, and reversal idempotency keys to **`refund.id`** (`topup-hold:${refund.id}`, `topup-release:${refund.id}`, `topup-refund:${refund.id}`), and track hold ownership by `refundId` (or a `released` check comparing hold count vs release count).
  - In `processRefund`'s `catch` block, recompute `Order.status` (`PAID` if no remaining `REQUESTED`/`APPROVED` refunds and processed < amountPaise), matching `rejectRefund` (`payments.service.ts:724-728`).
  - Pass `refund.id` into `assertTopUpRefundable` and confirm net active hold for *that* refund inside a locked transaction before executing Razorpay HTTP, failing closed if absent.

---

#### `FIN-003` — Late Payment Capture & Over-Capacity Tournament Fulfillment Silently Lose Refunds on Failure
- **Severity:** **P0 — Critical**
- **Evidence:**
  - [payments.service.ts:513-528](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/payments.service.ts#L513-L528) (`applyOutcome` late capture)
  - [payments.service.ts:633-636](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/payments.service.ts#L633-L636) (`fulfill` over-capacity tournament)
- **Root Cause:**
  1. For a late capture (`CANCELLED` or `FAILED` order paid after expiry), `applyOutcome` commits `Order.status = 'PAID'` and `postCapture` in a transaction, **does not fulfill**, and only afterward calls `this.requestRefund(order.id, order.amountPaise, ..., true)` (line 526). If `requestRefund` throws (e.g., Razorpay API down, timeout, or transient DB error), `handleWebhook` records `PaymentEvent.error` and throws `503 ServiceUnavailableException`. When Razorpay retries the webhook, line 513 sees **`order.status === 'PAID'`** and immediately returns `order.id`, so `handleWebhook` marks `PaymentEvent.processedAt = now()` and returns **`200 OK`** — permanently swallowing the unissued refund!
  2. For an over-capacity or closed tournament in `fulfill()` (line 635), the registration is marked `CANCELLED` inside the capture transaction, and the refund is triggered via fire-and-forget `setImmediate(() => void this.requestRefund(...).catch((e) => this.logger.error(e)))`. A pod restart, deploy, or Razorpay error between commit and execution permanently drops the refund.
- **Reproduction:**
  1. Let a Razorpay `COIN_TOPUP` or `SERIES_PURCHASE` order expire (`status = 'CANCELLED'`).
  2. Deliver a signed `payment.captured` webhook while Razorpay's `/refund` endpoint returns `502`.
  3. Attempt #1 commits `Order.status = 'PAID'`, posts `GATEWAY_RECEIVABLE` capture, skips fulfillment, fails `requestRefund`, and responds `503`.
  4. Razorpay retries the webhook → line 513 returns early → API marks `PaymentEvent.processedAt` and responds `200 OK`. Customer has **neither coins/series nor refund**.
- **Impact:** Silent capture of student funds without delivering goods or returning money, violating consumer-protection obligations and leaving zero `Refund` row for Finance to spot.
- **Remediation:**
  - Persist a durable `Refund` row with `status = 'REQUESTED'` (and `Order.status = 'REFUND_PENDING'`) **inside the same database transaction** as the late-capture commit or the over-capacity registration cancellation (transactional outbox pattern).
  - Run an `AdaptiveScheduler` refund-outbox worker that retries `REQUESTED`/`APPROVED` system refunds with exponential backoff and alerts Finance on repeated failures.
  - Eliminate `setImmediate` fire-and-forget financial side effects.

---

### P1 — High

#### `FIN-004` — `pg_advisory_xact_lock` + `User FOR UPDATE` Held Across 1–3 External Razorpay HTTP Calls
- **Severity:** **P1 — High**
- **Evidence:**
  - [wallet.controller.ts:59-82](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/wallet.controller.ts#L59-L82) (`$transaction(..., { maxWait: 5_000, timeout: 25_000 })`, `SELECT id FROM "User" FOR UPDATE`)
  - [payments.service.ts:199,221](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/payments.service.ts#L199-L221) (`pg_advisory_xact_lock(hashtextextended(idempotencyKey, 0))`, `await method.provider.createOrder(...)`)
  - [providers.ts:100,133,144,154-179](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/providers.ts#L100-L179) (`AbortSignal.timeout(10_000)`, sequential `/orders` + `/payment_links` + callback retry)
- **Root Cause:**
  1. `WalletController.topUp` opens a Prisma transaction with `timeout: 25_000`, locks the `"User"` row (`FOR UPDATE`), and invokes `PaymentsService.createOrder`.
  2. `createOrder` acquires `pg_advisory_xact_lock(hashtextextended(input.idempotencyKey, 0))` and then awaits `method.provider.createOrder(...)`.
  3. `RazorpayProvider.createOrder` performs **sequential external HTTPS calls** each with a 10s timeout: `POST /orders` (up to 10s) → fallback/optional `POST /payment_links` with `callback_url` (up to 10s) → retry `POST /payment_links` without `callback_url` (up to 10s). Total wall-clock latency can reach **30–40s**, exceeding Prisma's **25s transaction timeout**.
  4. `PaymentsService.singleFlight` (`payments.service.ts:183-189`) is an **in-memory `Map`** — ineffective across `api1` and `api2` replicas in production.
- **Reproduction:**
  1. Simulate 9s latency on Razorpay `/orders` and `/payment_links` (or 15 concurrent users hitting `/v1/wallet/topup`).
  2. Transactions hold DB pool connections, `User` row locks, and advisory locks throughout the HTTP wait; any request exceeding 25s aborts at commit **after** Razorpay already created an order/payment link.
  3. All other endpoints touching the same user's `"User"` row (`redeem`, `store.purchase`, `GameCoinsService.grant`, `updatePreferences`) stall behind the HTTP wait.
- **Impact:** Connection-pool exhaustion / cascading API outage during Razorpay degradation; **orphaned Razorpay orders and payment links** that cannot be matched if paid (since `Order` insert rolled back).
- **Remediation:**
  - Split `createOrder` into two short DB phases:
    1. Short TX (~5ms): lock `User`, check daily cap/idempotency, persist `Order` in a `'CREATING'`/`'CREATED'` state (with `providerOrderId: null`, `receiptNo` already assigned).
    2. Outside any DB transaction/lock: call Razorpay `/orders` (and optionally `/payment_links`) with idempotent `receipt` / Redis distributed single-flight.
    3. Short TX (~5ms): persist `providerOrderId` and `checkoutUrl` (reconcile/expire if orphaned).
  - Never perform external network I/O while holding `FOR UPDATE` or `pg_advisory_xact_lock`.

---

#### `FIN-005` — Mutable `coinValuePaise` Breaks Coin-Order Refunds & Causes Permanent Ledger Liability Drift
- **Severity:** **P1 — High**
- **Evidence:**
  - [config.ts:402-404,422-424](file:///home/unknown/Desktop/projects/testwise/packages/shared/src/config.ts#L402-L404) (`coinValuePaise`, plus unused `topUpCoinsPerRupee` & `withdrawalCoinValuePaise`)
  - [payments.service.ts:264-266,774-785](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/payments.service.ts#L264-L266) (`createCoinOrder` vs `processRefund`)
  - [wallet.service.ts:223,258,304,731,743-756](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/wallet.service.ts#L223-L258) (`refundDuelEntry`, `payDuelPrize`, `payTeamDuelPrizes`, `act`)
  - [paid-duels.service.ts:1576,1710](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/paid-duels.service.ts#L1576) & [duels.gateway.ts:685](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/duels.gateway.ts#L685)
- **Root Cause:**
  - Only `COIN_TOPUP` snapshots `coinValuePaise` (`Order.purchaseSnapshot`).
  - `createCoinOrder` (`payments.service.ts:264-266`) stores `amountPaise = coins * coinValuePaise` without snapshotting `coinValuePaise`. When `processRefund` runs (`payments.service.ts:774-785`), it debits `order.amountPaise` (old rate) and credits `(fromPurchased + fromEarned) * liveCoinValuePaise` (new rate). If `coinValuePaise` changed (e.g., `10 → 20`), `LedgerService.post` throws **`Unbalanced ledger transaction: 1000 ≠ 2000`**, permanently breaking refunds of historical coin orders.
  - `Redemption` stores no `coinValuePaise`: changing it between `redeem` and `act(FULFILL)` drifts `COIN_LIABILITY_*` against `Wallet`.
  - Duel escrow entries/refunds/prizes (`DUEL_ESCROW`) re-read live `coinValuePaise`, stranding non-zero residuals in `DUEL_ESCROW` if the rate changes while any duel room is open/active.
  - `topUpCoinsPerRupee` and `withdrawalCoinValuePaise` exist in `CONFIG_REGISTRY['wallet.settings']` (`config.ts:403-404,423-424`) but are **never read anywhere in `apps/api/src`**, misleading admins.
- **Reproduction:**
  1. Student buys a ₹100 series using `COINS` at `coinValuePaise = 10` (1,000 coins = 10,000 paise).
  2. Admin updates `wallet.settings.coinValuePaise` from `10` to `20`.
  3. Admin approves a refund for the order → `LedgerService.post` receives debit `10000`, credit `20000` → throws `Unbalanced ledger transaction`, leaving refund permanently un-processable.
- **Impact:** Permanent inability to refund pre-change coin orders; irreconcilable drift across `COIN_LIABILITY_PURCHASED`, `COIN_LIABILITY_EARNED`, and `DUEL_ESCROW`.
- **Remediation:**
  - Treat `coinValuePaise` as immutable once live financial entries exist (lock it via config validator), **or** snapshot `coinValuePaise` on `Order.purchaseSnapshot` (for `COINS` orders), `Redemption`, and `DuelRoom` / `WalletTxn`, and always reverse ledger entries at the exact captured rate.
  - Remove or wire up the dead `topUpCoinsPerRupee` and `withdrawalCoinValuePaise` config fields.

---

#### `FIN-006` — Webhook Blind Spots: Missing Currency Check, `REFUND_PROCESSED` No-Op, Ignored Disputes/Settlements & Polling Audit Bypass
- **Severity:** **P1 — High**
- **Evidence:**
  - [providers.ts:183-203,217-293](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/providers.ts#L183-L293) (`fetchStatus`, `parseWebhook`)
  - [payments.service.ts:336-352,495-498](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/payments.service.ts#L495-L498) (`myOrder` polling, `applyOutcome`)
- **Root Cause:**
  1. `RazorpayProvider.parseWebhook` and `fetchStatus` **never check `currency === 'INR'`** (unlike `verifyRazorpayPayment` at `payments.service.ts:550`). `applyOutcome` checks only `o.amountPaise !== order.amountPaise`.
  2. `REFUND_PROCESSED` (`payments.service.ts:495-498`) is a **no-op** — it returns `order?.id ?? null` without updating `Refund.status`, `providerRefundId`, refunded amount, or flagging out-of-band refunds issued directly from the Razorpay Dashboard.
  3. Razorpay dispute/chargeback events (`payment.dispute.created`, `won`, `lost`, `closed`), `settlement.processed`, and `payment_link.expired`/`cancelled` all fall through to `IGNORED` (`providers.ts:292`).
  4. `myOrder()` polling (`payments.service.ts:336-352`) invokes `applyOutcome` directly with synthetic `eventId: 'poll:' + providerOrderId`, **without creating a `PaymentEvent` row**, leaving no audit trail in Finance → Webhooks.
  5. When `x-razorpay-event-id` header is absent, `eventId` falls back to `${event}:${id}:${created_at}` (`providers.ts:231`), which can collide within the same second.
- **Reproduction:**
  1. Send a signed Razorpay `refund.processed` event for a dashboard-initiated refund → API returns `200 OK`, `Refund` table and `LedgerEntry` remain untouched, `GATEWAY_RECEIVABLE` silently diverges from Razorpay.
  2. Send a signed `payment.captured` payload with `currency: 'USD'`, `amount: 10000` for a ₹100 order → accepted if `order.amountPaise === 10000`.
  3. Send a signed `payment.dispute.created` event → ignored; no `Chargeback` record created, evidence deadline missed.
- **Impact:** Silent reconciliation drift, missed chargeback evidence windows, undetected dashboard refunds, and potential foreign-currency confusion if multi-currency is enabled in Razorpay.
- **Remediation:**
  - Extract `currency` in `parseWebhook` and `fetchStatus` and reject non-`INR` captures in `applyOutcome` (matching `verifyRazorpayPayment`).
  - Handle `REFUND_PROCESSED` idempotently (match by `providerRefundId`, reconcile pending refunds, flag/alert on unmatched external refunds).
  - Map `payment.dispute.*` and `settlement.processed` into `Chargeback` and `Settlement` records (with ledger hold/loss postings and optional wallet freeze on dispute loss).
  - Persist `PaymentEvent` rows (or distinct audit records) for gateway status-poll captures.

---

#### `FIN-007` — Missing Database Integrity Constraints, Append-Only Delete Gap & `Int`/`BigInt` Asymmetry
- **Severity:** **P1 — High**
- **Evidence:**
  - [schema.prisma:1738-1870,2352-2520,3320-3385](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/schema.prisma#L1738-L1870)
  - [20261010200434_audit_append_only/migration.sql:16-18](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/migrations/20261010200434_audit_append_only/migration.sql#L16-L18)
  - [20261114120000_paid_duel_bots/migration.sql:1-15](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/migrations/20261114120000_paid_duel_bots/migration.sql#L1-L15)
  - [20261219161000_fix_team_duel_prize_check_constraints/migration.sql:3-9](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/migrations/20261219161000_fix_team_duel_prize_check_constraints/migration.sql#L3-L9)
  - [enterprise-payments.controller.ts:19,201](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/enterprise-payments.controller.ts#L19)
- **Root Cause:** Verified across all 41 SQL migrations — the following DB-level invariants are absent:
  - `LedgerEntry`: No `CHECK ("debitPaise" >= 0 AND "creditPaise" >= 0)`, no `CHECK (NOT ("debitPaise" > 0 AND "creditPaise" > 0))`, and **no deferred constraint trigger enforcing `SUM(debitPaise) = SUM(creditPaise)` per `txnId`**.
  - `Order`: No `CHECK ("amountPaise" >= 0 AND "discountPaise" >= 0)`.
  - `Refund`: No `CHECK ("amountPaise" > 0)`.
  - `CoinPack`: No `CHECK ("coins" > 0 AND "bonusCoins" >= 0 AND "pricePaise" > 0)`.
  - `RewardItem`: No `CHECK ("coinCost" > 0 AND "valuePaise" >= 0 AND "costPaise" >= 0 AND ("stock" IS NULL OR "stock" >= 0))`.
  - `Coupon`: No `CHECK ("usedCount" >= 0 AND ("maxUses" IS NULL OR "usedCount" <= "maxUses"))`.
  - `BotPersona`: No `CHECK ("coinBalance" >= 0)`.
  - `DuelRoom`: `duel_room_prize_within_pool` lacks `"entryCoins" > 0 AND "teamSize" > 0`.
  - `WalletTxn`: No `CHECK ("purchasedAfter" >= 0 AND "earnedAfter" >= 0 AND "heldAfter" >= 0)`.
  - `Redemption`: No DB-level enforcement blocking `fromPurchased > 0` for `UPI_CASH` rewards (depends on app check + `RewardItem.allowPurchasedCoins`).
  - `TournamentRuleChange`: `rule_change_append_only` fires `BEFORE UPDATE` only — `DELETE` is **allowed**!
  - **Column width asymmetry**: `Order.amountPaise`, `Refund.amountPaise`, `LedgerEntry.debitPaise`/`creditPaise` are 32-bit `INT` (max `2,147,483,647` paise = ₹2.147 Cr), while `Settlement`, `Chargeback`, and `RefundWorkflow` use `BigInt`. `enterprise-payments.controller.ts:19` converts `BigInt` via `Number(x)` (unsafe > `2^53 - 1`), and `LedgerService.post` rejects values > `2147483647` (`ledger.service.ts:45`).
- **Impact:** Any app bug, race, direct SQL fix, or future migration can violate double-entry balance, allow negative bot bankroll/stock/coupons, delete tournament rule history, or hit 32-bit integer caps.
- **Remediation:** Add a hardening migration with the missing `CHECK` constraints, update `rule_change_append_only` to `BEFORE UPDATE OR DELETE`, add a deferred constraint trigger verifying `LedgerEntry` txn balance at commit, and plan `BigInt` standardization across money columns with safe string serialization in JSON responses.

---

#### `FIN-008` — `ResultsService.refundTiedEntries` & `rewards` Bypass `refundOnTie`, Dual-Approval, and Strand Sub-Coin Remainders
- **Severity:** **P1 — High**
- **Evidence:**
  - [results.service.ts:316-369](file:///home/unknown/Desktop/projects/testwise/apps/api/src/results/results.service.ts#L316-L369) (`refundTiedEntries`)
  - [results.service.ts:399-448](file:///home/unknown/Desktop/projects/testwise/apps/api/src/results/results.service.ts#L399-L448) (`rewards`)
  - [admin-ops.controller.ts:399-407](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/admin-ops.controller.ts#L399-L407)
- **Root Cause:**
  1. `POST /v1/admin/results/:tournamentId/refund-tie` calls `refundTiedEntries`, which **never checks `t.refundOnTie` or `t.entryMode === 'PAID'`** and invokes `this.payments.requestRefund(orderId, undefined, ..., actor, true)` (`autoApprove = true`). Any single `FINANCE_WRITE` admin can force automatic full refunds of tied entries even when `refundOnTie` is disabled and above `refundDualApprovalAbovePaise`.
  2. `POST /v1/admin/results/:tournamentId/rewards` allows a **single `FINANCE_WRITE` admin** to call `APPROVE` followed immediately by `MARK_PAID` or `PAY_COINS` on unlimited cash prizes with zero dual-approval or requester/approver separation.
  3. Under `PAY_COINS` (`results.service.ts:409,433-434`), `coinsFor = Math.floor(rewardPaise / ws.coinValuePaise)` marks `ResultEntry.rewardStatus = 'PAID'` while leaving the sub-coin remainder (e.g., 5 paise when `rewardPaise = 15, coinValuePaise = 10`) permanently stranded in `PRIZES_PAYABLE` with no payout or write-off mechanism.
  4. On tie refund, `processRefund` cancels `Registration.status = 'CANCELLED'` (`payments.service.ts:796`) even though the tournament is already `FINAL` (skewing confirmed participant counts).
- **Reproduction:**
  1. On a finalized paid tournament with `refundOnTie = false` and a 2-way tie at ₹1,000 entry each, a single `FINANCE_WRITE` admin calls `POST /v1/admin/results/:id/refund-tie` → both orders are auto-refunded past the ₹500 dual-approval limit.
  2. Same admin calls `rewards` with `APPROVE` then `MARK_PAID` on a ₹50,000 prize → settled with zero second approver.
- **Impact:** Unauthorized prize payouts or unwanted auto-refunds; permanently stranded `PRIZES_PAYABLE` balances.
- **Remediation:**
  - Require `t.refundOnTie && t.entryMode === 'PAID'` in `refundTiedEntries` (or require explicit dual approval for manual tie overrides).
  - Enforce dual approval on `ResultEntry` `MARK_PAID` / `PAY_COINS` above `refundDualApprovalAbovePaise` (distinct admin from `APPROVE` actor).
  - Explicitly sweep sub-coin remainders from `PRIZES_PAYABLE` to `PLATFORM_REVENUE` (or record `remainderPaise`) so `PRIZES_PAYABLE` clears to 0 when marked `PAID`.

---

#### `FIN-009` — Paid Tournament Cancellation Lacks Row Lock & Status Recheck (`REG_OPEN` Race)
- **Severity:** **P1 — High**
- **Evidence:**
  - [registrations.service.ts:230-258](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tournaments/registrations.service.ts#L230-L258) (`cancel`)
- **Root Cause:**
  - For `FREE` and `PENDING_PAYMENT` registrations (lines 242-257), `cancel()` acquires `SELECT id FROM "Tournament" FOR UPDATE` and re-verifies `current.status === 'REG_OPEN' && current.registrationClosesAt > new Date()`.
  - For **`CONFIRMED` + `PAID` registrations** (lines 236-240), `cancel()` checks `t.status !== 'REG_OPEN'` **outside any transaction** (line 232), does **not** check `registrationClosesAt`, calls `requestRefund(..., autoApprove = true)` directly, and releases the room slot (`releaseSlot`) in a separate non-atomic call **after** the refund finishes.
- **Reproduction:**
  1. Student registers for a paid tournament.
  2. Right as `t.registrationClosesAt` passes or admin transitions tournament `REG_OPEN → REG_CLOSED → LIVE`, student calls `POST /v1/tournaments/:slug/cancel` (using the pre-transition snapshot).
  3. Automatic refund succeeds even though registration closed/started; if slot release fails after refund, slot remains occupied while order is `REFUNDED`.
- **Impact:** Free-roll / late cancellation abuse in paid tournaments (cancel after seeing competition/start), slot/registration desync.
- **Remediation:** Move paid-registration cancellation validation (`Tournament FOR UPDATE`, `status === 'REG_OPEN'`, `registrationClosesAt > now`), `Registration` update, slot release, and refund-outbox creation into a single transaction.

---

#### `FIN-010` — Referral Signup Bonus Farming, Unbounded Commission % (Up to 300%), and `GAME_REWARD` Daily Cap Cross-Contamination
- **Severity:** **P1 — High**
- **Evidence:**
  - [config.ts:443-456](file:///home/unknown/Desktop/projects/testwise/packages/shared/src/config.ts#L443-L456) (`tierAPercent`/`tierBPercent`/`tierCPercent` max `100`, defaults `enabled: true`, `50` + `25` coins)
  - [referral.service.ts:166-247](file:///home/unknown/Desktop/projects/testwise/apps/api/src/referral/referral.service.ts#L166-L247) (`claim`)
  - [auth.service.ts:67-115,246-288](file:///home/unknown/Desktop/projects/testwise/apps/api/src/auth/auth.service.ts#L67-L115) (`register`, `onboard`)
  - [wallet.service.ts:776-864](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/wallet.service.ts#L776-L864) (`distributeReferralCommissions`)
  - [game-coins.service.ts:24-26](file:///home/unknown/Desktop/projects/testwise/apps/api/src/engagement/game-coins.service.ts#L24-L26) (`earnedToday`)
  - [admin-ops.controller.ts:465-483](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/admin-ops.controller.ts#L465-L483) (`deleteUser`)
- **Root Cause:**
  1. **Immediate withdrawable Sybil farming:** `referral.settings` defaults to `enabled: true` with `signupBonusCoins: 50` + `referrerSignupBonusCoins: 25` (**75 `EARNED` withdrawable coins = ₹7.50 per account**). Neither `register`, `onboard`, nor `claim` requires verified email/phone, device uniqueness, account age window, or a qualifying test/purchase.
  2. **Unbounded commission config:** `tierAPercent`, `tierBPercent`, and `tierCPercent` each permit `0–100` with no sum check — an admin typo can configure up to **300%** commission payable in withdrawable `EARNED` coins!
  3. **Suspended/deleted user links:** `claim`, `register`, and `onboard` do not check `user.status === 'ACTIVE'` or `referrer.status === 'ACTIVE' && !referrer.deletedAt`. `deleteUser` (`admin-ops.controller.ts:465-483`) does not clear `referralCode`.
  4. **Three divergent idempotency key schemes & split TX:** `auth.service.ts:99,110` (`ref-welcome:` / `ref-friend:` in two separate transactions outside `user.create` — partial failure drops bonuses), `auth.service.ts:273,281` (`ref-onboard-student:` / `ref-onboard-referrer:`), and `referral.service.ts:214,225` (`ref-signup-user:` / `ref-signup-referrer:`). Also `claim` sets `referredById` even when `referral.settings.enabled === false`.
  5. **`GAME_REWARD` cap collision:** All referral bonuses and commissions post with `WalletTxnType = 'GAME_REWARD'`, which **bypasses** `GameCoinsService`'s `dailyEarnCap` while **consuming** `GameCoinsService.earnedToday()` (`game-coins.service.ts:25`), silently blocking legitimate daily check-in/mission payouts.
- **Note on Cycle & Voucher Gating (Verified Safe):** `referral-graph.ts:4-16` prevents cycles under `lockReferralGraph` in both `referral.service.ts:198` and `auth.service.ts:247`; `wallet.service.ts:821` deduplicates `seen`; `wallet.service.ts:758` pays commissions strictly on `UPI_CASH` (never `VOUCHER`).
- **Impact:** Automated account farms can drain `PLATFORM_PROMO_EXPENSE` / `PAYOUTS_BANK` into withdrawable `EARNED` coins; config mistake could cause 3× withdrawal liability explosion.
- **Remediation:**
  - Gate referral signup bonuses on verified email/phone + qualifying action (e.g., first paid/completed test) and consider awarding signup bonuses into a non-withdrawable promo bucket or vesting upon qualifying withdrawal.
  - Add Zod `.refine` capping `tierAPercent + tierBPercent + tierCPercent <= 20` (or configured ceiling).
  - Require `ACTIVE`, non-deleted `user` and `referrer`; clear `referralCode` in `deleteUser`; block `claim` when `!settings.enabled`.
  - Wrap `auth.service.ts:register` user creation + bonus grants in one TX and unify idempotency key naming (`ref-signup:*`).
  - Introduce dedicated `REFERRAL_BONUS` / `REFERRAL_COMMISSION` `WalletTxnType` values (or filter `refType: 'GameReward'` in `GameCoinsService.earnedToday`).

---

#### `FIN-011` — Failing `economy-safety.spec.ts` Test (`assertCanTopUp`) & Daily Cap Excludes `REFUND_PENDING`/`REFUNDED`
- **Severity:** **P1 — High**
- **Evidence:**
  - [wallet.service.ts:408-420](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/wallet.service.ts#L408-L420)
  - [economy-safety.spec.ts:115-147](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/economy-safety.spec.ts#L115-L147)
- **Root Cause:**
  1. When Manual UPI checkout (`PENDING_REVIEW`) was added, `WalletService.assertCanTopUp` (`wallet.service.ts:413`) changed the Prisma query from:
     ```ts
     OR: [{ status: 'PAID' }, { status: 'CREATED', expiresAt: { gt: now } }]
     ```
     to:
     ```ts
     OR: [{ status: { in: ['PAID', 'PENDING_REVIEW'] } }, { status: 'CREATED', expiresAt: { gt: now } }]
     ```
     The mock DB filter in `economy-safety.spec.ts:117` checks `c.status === 'PAID'` (fails for `{ in: [...] }`), returning `200_000` instead of `100_000`, so the test throws `ForbiddenException: Daily top-up limit is ₹2,000` (`1 failed, 14 passed`). Line 146 also asserts the obsolete exact `OR` clause.
  2. Separately, `assertCanTopUp` omits `REFUND_PENDING` and `REFUNDED` orders from the 24h cap, allowing repeated top-up/refund cycling beyond `maxTopUpPaisePerDay`.
- **Reproduction:** Run `cd apps/api && npx jest src/wallet/economy-safety.spec.ts` → fails at line 141 (`ForbiddenException: Daily top-up limit is ₹2,000`).
- **Impact:** CI/safety suite regression masking real wallet regressions; minor daily-limit cycling exposure via refunded top-ups.
- **Remediation:** Update `economy-safety.spec.ts:117,146` to match `status: { in: ['PAID', 'PENDING_REVIEW', 'REFUND_PENDING', 'REFUNDED'] }` (and update `wallet.service.ts:413` to include `REFUND_PENDING`/`REFUNDED` if product policy wants gross daily purchase velocity capped, or explicitly document exclusion if net cap is intended).

---

#### `FIN-012` — `CompeteService.buyCosmetic()` Reverses Bucket Priority, Skips Frozen Check & Lock, Uses `ADMIN_DEBIT`
- **Severity:** **P1 — High**
- **Evidence:**
  - [compete.service.ts:1460-1484](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/compete.service.ts#L1460-L1484)
- **Root Cause:**
  1. Calls `this.wallet.wallet(userId)` **outside** `$transaction` and without locking `"User"` or `"Wallet"` (TOCTOU race).
  2. **Never checks `w.frozen`** — users whose wallets are frozen for fraud/disputes can still spend coins on cosmetics!
  3. Drains **`earned` before `purchased`** (lines 1465-1466), the exact inverse of `WalletService.spendForOrder` (`wallet.service.ts:367`), silently burning users' withdrawable UPI-eligible coins before purchased coins!
  4. Posts `WalletTxnType = 'ADMIN_DEBIT'` instead of `'SPEND'`, falsifying audit logs and admin wallet adjustment views.
  5. Calls `ledger.post` without checking `move(...).replayed` (currently mitigated only by `userCosmetic.create` unique constraint rolling back the TX).
- **Reproduction:**
  1. Freeze a user's wallet (`frozen = true`), give them 100 `purchased` + 100 `earned` coins.
  2. Call cosmetic unlock for a 50-coin item → succeeds despite `frozen = true`, leaves `purchased = 100, earned = 50`, and logs an `ADMIN_DEBIT` txn.
- **Impact:** Frozen-account policy bypass, unfair depletion of withdrawable student funds, corrupted ledger/audit classification.
- **Remediation:** Route cosmetic purchases through `WalletService.spendForOrder` (or lock `"User" FOR UPDATE`, check `frozen`, drain `purchased` first, use `SPEND` txn type, guard `ledger.post` on `!txn.replayed`).

---

### P2 — Medium

#### `FIN-013` — Silent Gateway Fallback to `MANUAL_UPI`, Dead `PAYTM` Provider, Singleton Mutation & `NODE_ENV` Check
- **Severity:** **P2 — Medium**
- **Evidence:**
  - [payments.service.ts:122-128,141-155,567-569](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/payments.service.ts#L141-L155)
  - [providers.ts:300-318](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/providers.ts#L300-L318)
- **Root Cause:**
  1. In `activeTopUpMethod()` (lines 141-155), if `gw.provider === 'RAZORPAY'` (or `'PAYTM'`, where `PaytmProvider.isConfigured()` is hardcoded `false`) and keys are missing/blank, checkout **silently falls back to `MANUAL_UPI`** whenever `manual.enabled` is true — instead of failing/alerting Ops.
  2. `razorpayProvider()` mutates shared singleton fields `this.razorpayConfig` and `this.providers.RAZORPAY` across concurrent async calls (`payments.service.ts:124-125`), creating config-swap races during key rotation.
  3. `mockPay` (line 567) checks only `process.env.NODE_ENV === 'production'`. Any staging/preview deployment with `NODE_ENV` unset or `'staging'` permits arbitrary coin minting via `POST /v1/payments/mock/:orderId/pay`.
- **Remediation:** Return a fresh local `RazorpayProvider` instance instead of mutating `this.providers.RAZORPAY`; explicitly gate `MANUAL_UPI` fallback behind an intentional config flag; invert `mockPay` / `MOCK` check to allow only explicit `NODE_ENV === 'development' || NODE_ENV === 'test'`.

---

#### `FIN-014` — Bot Bankroll Race Condition & Unescrowed Scheduled Team-Fill Bots
- **Severity:** **P2 — Medium**
- **Evidence:**
  - [duels.gateway.ts:794-802](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/duels.gateway.ts#L794-L802)
  - [paid-duels.service.ts:1303-1317,1565-1635](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/paid-duels.service.ts#L1303-L1317)
- **Root Cause:**
  1. `duels.gateway.ts:795-800` reads `freshBot.coinBalance`, subtracts `r.entryCoins` in JS, and updates `coinBalance: newBalance` **without** `where: { id, paidDormant: false, coinBalance: { gte: r.entryCoins } }` (nor a DB CHECK constraint). Two simultaneous rooms picking the same bot can overwrite each other's debit or drive `coinBalance` negative.
  2. `PaidDuelsService.prepareScheduledTeams` (`paid-duels.service.ts:1303-1317`) assigns bots via `fillWithBots` **without** debiting `botPersona.coinBalance` or posting `PLATFORM_PROMO_EXPENSE` → `DUEL_ESCROW`. (`teamPrize` caps human payouts to `entry * humans`, so there is no unfunded payout, but bot bankroll telemetry diverges from 1v1 bot duels.)
  3. `payTeamDuelPrizes` (`wallet.service.ts:328`) triggers the full-pool `ledger.post` whenever `anyNew` is true (safe inside one atomic TX, fragile if partial winner keys pre-existed).
- **Remediation:** Use atomic conditional `updateMany({ where: { id: chosenBot.id, paidDormant: false, coinBalance: { gte: r.entryCoins } }, data: { coinBalance: { decrement: r.entryCoins } } })`, add `CHECK ("coinBalance" >= 0)` to `BotPersona`, and reconcile `fillWithBots` bot-entry policy explicitly.

---

#### `FIN-015` — Coupon Claim Races, Permanent Coupon Burn, Stale Discount Events & Rounding Divergence
- **Severity:** **P2 — Medium**
- **Evidence:**
  - [payments.service.ts:158-170,206,227-232,262-272,810-818](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/payments.service.ts#L158-L170)
  - [store.service.ts:1372-1435](file:///home/unknown/Desktop/projects/testwise/apps/api/src/store/store.service.ts#L1372-L1435)
  - [student.controller.ts:130-133](file:///home/unknown/Desktop/projects/testwise/apps/api/src/student.controller.ts#L130-L133)
  - [format.ts:25-28](file:///home/unknown/Desktop/projects/testwise/packages/shared/src/format.ts#L25-L28)
- **Root Cause:**
  1. `quoteCoupon` reads `this.prisma.coupon.findUnique` **outside `tx`**. The atomic claim `tx.coupon.updateMany` (lines 227-230, 267-270) guards only `usedCount: { lt: coupon.maxUses }` and omits `active: true`, `startsAt`, and `endsAt` — a coupon deactivated or expired mid-flight still succeeds.
  2. No per-user redemption limit exists on `Coupon` (`schema.prisma:1738-1751`).
  3. `expireSingleOrder` (`payments.service.ts:810-818`), failed orders, and cancelled/refunded orders **never decrement `coupon.usedCount`**, permanently burning limited-use coupons on abandoned checkouts.
  4. `StoreService.purchase` reads `TestSeries` and `loadActiveDiscountEvents()` **outside** `$transaction` (lines 1356, 1372), allowing checkout at stale prices if an admin modifies/ends a sale concurrently.
  5. `GET /v1/store/series/:slug/quote` inherits the global 300 req/min limit (`app.module.ts:227`), enabling coupon-code brute-forcing.
  6. Rounding mismatch: `quoteCoupon` uses `Math.round` (line 167), while `paiseToCoins` uses `Math.ceil` (`format.ts:26`). `createCoinOrder` (line 266) stores `order.amountPaise = coins * coinValuePaise`, **silently inflating `Order.amountPaise` above the advertised series/tournament rupee price** (e.g., ₹0.95 → 10 coins → `order.amountPaise = 100`). In `store.service.ts:1435`, `discountCoins` ignores `eventDiscountPaise`.
- **Remediation:** Re-read `TestSeries`, `StoreDiscountEvent`, and `Coupon` inside `$transaction` (with `active`, `startsAt`, `endsAt` in the `updateMany` predicate), add a `CouponRedemption` table for per-user limits, release `usedCount` conditionally on `CREATED → CANCELLED`/`FAILED` expiry, tighten `@Throttle` on `/quote`, and store both `listPricePaise` and `chargedCoins` cleanly.

---

#### `FIN-016` — Dual-Approval Split-Threshold Bypass (Partial Refunds & Repeated `UPI_CASH` Payouts)
- **Severity:** **P2 — Medium**
- **Evidence:**
  - [payments.service.ts:698](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/payments.service.ts#L698) (`r.amountPaise > refundDualApprovalAbovePaise`)
  - [wallet.service.ts:726-727](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/wallet.service.ts#L726-L727) (`r.costPaise > refundDualApprovalAbovePaise && r.reviewedById === actor.id`)
- **Root Cause:**
  1. `approveRefund` evaluates `refundDualApprovalAbovePaise` (₹500 = `50000` paise) on each **individual `Refund` row** rather than cumulative refunded paise per order. Splitting a ₹1,000 refund into two ₹500 partial refunds (`50000 > 50000` is `false`) completely bypasses dual approval.
  2. `WalletService.act` evaluates `refundDualApprovalAbovePaise` per single `Redemption` row (no daily/per-user/per-admin cumulative cap), and does not guard against `actor.id == null`.
- **Remediation:** Sum all active/processed refunds for the order (and trailing 24h payouts per recipient/admin) when checking `>= refundDualApprovalAbovePaise`; use `>=` instead of `>` for cleaner threshold semantics and require non-null `actor.id`.

---

#### `FIN-017` — Partial-Refund Rounding Drift, Reconciliation Blind Spots & Lifetime Counter Drift
- **Severity:** **P2 — Medium**
- **Evidence:**
  - [payments.service.ts:771,845-874](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/payments.service.ts#L771)
  - [wallet.service.ts:78-79,925-926](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/wallet.service.ts#L78-L79)
- **Root Cause:**
  1. `prizePart = Math.round((r.amountPaise * prizeCredit) / order.amountPaise)` across multiple partial refunds can drift ±1 paisa from `prizeCredit`, leaving residual balance in `PRIZE_POOL_LIABILITY`.
  2. `reconciliation()` (`payments.service.ts:845-874`):
     - Filters `MANUAL_UPI` to `status: 'PAID'` only (ignoring `REFUND_PENDING`/`REFUNDED`).
     - Does not incorporate `Chargeback`, `PAYOUTS_BANK`, `DUEL_ESCROW`, or `SUM(debitPaise) === SUM(creditPaise)` invariant verification.
     - Does not assert `Wallet` totals × `coinValuePaise` === `COIN_LIABILITY_PURCHASED + COIN_LIABILITY_EARNED` (admin `overview()` lines 925-926 displays both without flagging mismatch).
  3. `Wallet.lifetimePurchased` is never decremented on `TOPUP_REFUND` and `lifetimeEarned` is never decremented on `ADMIN_DEBIT` (`wallet.service.ts:78-79`).
- **Remediation:** Track already-reversed `PRIZE_POOL_LIABILITY` on partial refunds and clamp the final refund to the exact remaining balance; expand `reconciliation()` to verify global trial balance, `DUEL_ESCROW`, `Wallet` vs `COIN_LIABILITY_*`, and `Chargeback`/`Settlement` variance.

---

#### `FIN-018` — Disjoint Locking Domains Between `PaidDuelsService` and `WalletService` / `StoreService`
- **Severity:** **P2 — Medium**
- **Evidence:**
  - [paid-duels.service.ts:753](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/paid-duels.service.ts#L753) (`pg_advisory_xact_lock('stake-duel-join:${userId}')`)
  - [wallet.controller.ts:61](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/wallet.controller.ts#L61), [wallet.service.ts:587](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/wallet.service.ts#L587), [store.service.ts:1383](file:///home/unknown/Desktop/projects/testwise/apps/api/src/store/store.service.ts#L1383), [game-coins.service.ts:38](file:///home/unknown/Desktop/projects/testwise/apps/api/src/engagement/game-coins.service.ts#L38) (`SELECT id FROM "User" FOR UPDATE`)
  - [wallet.service.ts:178-206,359-370](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/wallet.service.ts#L178-L206) (`upsert` without `FOR UPDATE`)
- **Root Cause:** `PaidDuelsService.join` locks a custom advisory key while all other wallet mutations lock `"User" FOR UPDATE`, and `holdDuelEntry`/`spendForOrder` read `"Wallet"` without locking it.
- **Impact:** A duel join racing a `redeem()`, `store.purchase()`, or `wallet.freeze()` can compute stale `purchased`/`earned` splits (causing spurious `Not enough coins` failures even with adequate total balance) or slip past a concurrent `wallet.freeze()`.
- **Remediation:** Standardize all wallet-mutating transactions on locking `SELECT id FROM "User" WHERE id = $1 FOR UPDATE` (or `Wallet FOR UPDATE`) as the single per-user serialization lock.

---

#### `FIN-019` — Enterprise Settlements, Chargebacks, Provider Health & Analytics Are Partially Stubbed / Non-Atomic
- **Severity:** **P2 — Medium**
- **Evidence:**
  - [enterprise-payments.controller.ts:53,87,114-141,161-178](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/enterprise-payments.controller.ts#L114-L178)
- **Root Cause:**
  1. `reconcileSettlement` (lines 114-141) compares only `grossAmountPaise` against `Order` sums by `paidAt` window — ignores `feesPaise`, `netAmountPaise`, refunds in the period, and `bankReference`, and posts **no ledger clearing entries** (`GATEWAY_RECEIVABLE` → bank).
  2. `updateChargeback` (lines 161-178) allows arbitrary state transitions (`won → lost → evidence_submitted`), posts **no ledger loss/fee entry**, never updates `netImpactPaise`, and does not freeze the user's wallet or revoke coins/series on a lost dispute.
  3. `providerHealth` (line 53) returns hardcoded `latencyMs: 45` and static `limits`.
  4. `analytics` (line 87) calculates `refundRate = refundedAgg._count / paidOrders` using currently-`PAID` orders in the denominator (excluding `REFUNDED`), which can exceed 100%.
- **Remediation:** Enforce valid chargeback state machines, post ledger entries for lost chargebacks/dispute fees and settlements, include `REFUNDED` orders in the `refundRate` denominator, and replace hardcoded health metrics with real probes or explicitly mark them unavailable.

---

#### `FIN-020` — Manual UPI Operational Gaps: Uncapped Expired-Order Resurrection, Missing Dual Approval & No Refund Workflow
- **Severity:** **P2 — Medium**
- **Evidence:**
  - [payments.service.ts:378-434,668](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/payments.service.ts#L378-L434)
- **Root Cause:**
  1. `submitManualUtr` (lines 378-383) allows any user to resurrect a `CANCELLED` order (`failureReason === 'Checkout expired'`) into `PENDING_REVIEW` with **no maximum age limit** (even weeks/months later; safe for snapshotted orders, risky for legacy null snapshots).
  2. `reviewManualUpi` (lines 396-434) has **no dual-approval** requirement even for large manual UPI bank transfers (e.g., > `refundDualApprovalAbovePaise` or > ₹5,000), relying on a single admin's self-reported `amountPaise`.
  3. `requestRefund` (line 668) rejects `MANUAL_UPI` with a message to contact finance, yet no dedicated bank-refund ledger endpoint exists to reverse `MANUAL_UPI_BANK` and `COIN_LIABILITY_PURCHASED` with auditability.
- **Remediation:** Cap expired manual-UPI UTR submission window (e.g., 48h), require dual approval on large manual top-up credits, and add an auditable manual-bank refund flow mirroring `reverseTopUp`.

---

### P3 — Low / Hygiene / Hardening

#### `FIN-021` — PCI Self-Attestation Only, Webhook Timestamp Skew & RawBody Fallback
- **Severity:** **P3 — Low**
- **Evidence:** [enterprise-payments.controller.ts:242-265](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/enterprise-payments.controller.ts#L242-L265), [public.controller.ts:19](file:///home/unknown/Desktop/projects/testwise/apps/api/src/public.controller.ts#L19), [providers.ts:226](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/providers.ts#L226)
- **Root Cause:**
  - `PCIComplianceCheck` permits marking requirements `'compliant'` via manual text evidence with no verification workflow (Testwise uses hosted/standard Razorpay checkout and never handles card PANs; formally scope SAQ-A).
  - `public.controller.ts:19` falls back to `Buffer.from(JSON.stringify(req.body ?? {}))` if `rawBody` is missing (fail-closed for HMAC, but returning explicit `400` is clearer).
  - `parseWebhook` lacks a `created_at` freshness/skew policy and accesses `b.payload.payment` without checking `b.payload` exists (throws TypeError → 400).
- **Remediation:** Reject missing `req.rawBody` with `400`, validate webhook payload shape via Zod, log webhook age warnings, and document SAQ-A scope.

#### `FIN-022` — `ReferralService.ensureUserCode` Race, Predictable Fallback & Deleted Users in Stats
- **Severity:** **P3 — Low**
- **Evidence:** [referral.service.ts:24-42,60-83](file:///home/unknown/Desktop/projects/testwise/apps/api/src/referral/referral.service.ts#L24-L42)
- **Root Cause:** Concurrent `GET /v1/referral/stats` for a user missing `referralCode` can race on `user.update` and fail with `P2002`. Fallback `TW${Date.now().toString(36).toUpperCase()}` is predictable. Tier A/B/C counts omit `deletedAt: null`.
- **Remediation:** Retry/re-read on `P2002`, use `randomBytes` fallback, and filter `deletedAt: null` in active referral stats.

#### `FIN-023` — Pagination Caps (`take: 300` / `200`), Unchecked Manual Voucher Code & `deleteUser` Seat Blind Spot
- **Severity:** **P3 — Low**
- **Evidence:** [wallet.service.ts:693-695,729-730,873-878](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/wallet.service.ts#L873-L878), [wallet.controller.ts:302](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/wallet.controller.ts#L302), [admin-ops.controller.ts:465-478](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/admin-ops.controller.ts#L465-L478), [payments.service.ts:104](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/payments.service.ts#L104)
- **Root Cause:**
  - `adminRedemptions` orders `createdAt: 'asc'` with hardcoded `take: 300` and no pagination — once >300 historical redemptions exist, newer `PENDING` requests vanish from the admin queue!
  - Manual `voucherCode` entry on `FULFILL` is not checked for uniqueness against `VoucherCode` or prior `Redemption` rows.
  - `close()` releases expired voucher codes back into the unassigned pool (skipped on redeem, minor clutter).
  - `AdminSupportController.deleteUser` checks `activeDuelRooms` via `playerAId`/`playerBId` only — misses team-duel participants seated in `DuelRoomSeat` slots 3–8!
- **Remediation:** Add proper pagination to `adminRedemptions` and `transactions`; filter `deleteUser` via `seats: { some: { userId } }`; validate manual voucher code uniqueness.

#### `FIN-024` — Wallet Txn Type / Idempotency Key Hygiene & Free-Order Provider Coercion
- **Severity:** **P3 — Low**
- **Evidence:** [wallet.service.ts:460,473,644-646](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/wallet.service.ts#L460-L473), [payments.service.ts:318](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/payments.service.ts#L318), [admin-ops.controller.ts:40,148](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/admin-ops.controller.ts#L40)
- **Root Cause:**
  - `holdTopUpForRefund` / `releaseTopUpRefundHold` reuse `REDEEM_HOLD` / `REDEEM_RELEASE` instead of distinct txn types.
  - `REDEEM_HOLD`, `REDEEM_RELEASE`, `REDEEM_SETTLE` omit `idempotencyKey` (add defense-in-depth `redeem:*:${r.id}`).
  - `checkout()` coerces `provider === 'NONE'` (0-paise orders) to `'MOCK'` (`payments.service.ts:318`).
  - `POST /v1/admin/store/series/:id/grant` allows comp grants up to 3,650 days with no `Order`/`LedgerEntry` (audited only in `AuditEvent`).
- **Remediation:** Add distinct `TOPUP_REFUND_HOLD`/`RELEASE` enum values, supply redemption idempotency keys, preserve `'NONE'` provider in `CheckoutDto`, and document comp grants clearly in Finance reports.

---

## Prioritized Remediation Roadmap

1. **Immediate Hotfix (Pre-Launch Blockers — P0):**
   - Patch `EnterprisePaymentsController` (`FIN-001`) to remove `autoApprove = true`, enforce `FINANCE_WRITE`, and lock state transitions.
   - Scope top-up refund hold/release/reversal idempotency keys to `refund.id` and revert `Order.status` on `FAILED` refund (`FIN-002`).
   - Add durable refund-outbox table/status inside late-capture & over-capacity TXs (`FIN-003`).
2. **Hardening Sprint (Before Real-Money Scale — P1):**
   - Move Razorpay HTTP calls outside `pg_advisory_xact_lock` / `User FOR UPDATE` TX (`FIN-004`).
   - Snapshot `coinValuePaise` on coin orders, redemptions, and duel rooms; remove dead config fields (`FIN-005`).
   - Add webhook currency checks, `REFUND_PROCESSED` reconciliation, and dispute/settlement event ingestion (`FIN-006`).
   - Ship DB migration with missing `CHECK` constraints, `TournamentRuleChange` DELETE block, and balanced-txn deferred trigger (`FIN-007`).
   - Gate `refundTiedEntries` on `refundOnTie` + add dual approval on tournament prize payouts (`FIN-008`).
   - Lock `Tournament` on paid cancellation (`FIN-009`), harden referral anti-Sybil & cap % (`FIN-010`), fix `economy-safety.spec.ts` (`FIN-011`), fix `CompeteService.buyCosmetic` (`FIN-012`).
3. **Operational Polish (P2–P3):** Address `FIN-013` through `FIN-024`.
