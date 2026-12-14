# Refunds, Settlement Reconciliation & Chargeback Architecture

- **Title:** Refund State Machines, Coin/Gateway Reversals, Enterprise Workflow Split & Gateway Reconciliation
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document analyzes refund request/approval/processing pipelines, coin vs. gateway accounting reversals, `TopupRefundHold` safety locks, the duplicate `RefundWorkflow` enterprise subsystem (`FIN-004`), and ledger-vs-gateway reconciliation.

### Source Files Inspected

- `apps/api/src/payments/payments.service.ts` (534–721)
- `apps/api/src/payments/providers.ts` (242–301)
- `apps/api/src/wallet/wallet.service.ts` (294–419)
- `apps/api/src/commerce-concurrency.spec.ts` (1–169)
- `apps/api/src/admin/admin-ops.controller.ts` (1–500)
- `apps/api/src/admin/enterprise-payments.controller.ts` (1–274)
- `apps/admin/src/pages/Finance.tsx` (1–357)
- `apps/admin/src/pages/PaymentOperations.tsx` (1–1,430)

---

## 2. Primary Refund Engine (`Refund` Model & `PaymentsService`)

### 2.1 Strict Full-Only Rules (`payments.service.ts:534-565`)
1. **Valid Order Statuses:** Only orders with `status` in `['PAID', 'REFUND_PENDING']`.
2. **Duplicate Pending Guard:** Blocks creating a new refund if `order.refunds` already has `REQUESTED` or `APPROVED`.
3. **Full-Refund Mandatory Enforcement:**
   - `COIN_TOPUP`: Must refund **exact full `order.amountPaise`** (blocks partial top-up refunds, `L542`), AND checks `wallet.purchased >= topupCoins` (`L555` -> `wallet.service.ts:363-388`).
   - `COINS` provider (`SERIES_PURCHASE`, `TOURNAMENT_ENTRY`): Must refund **exact full remaining `order.amountPaise`** (`L543`).
4. **Top-Up Hold Lock (`holdTopUpForRefund`, `wallet.service.ts:363-388`):**
   - Immediately upon calling `requestRefund` for a `COIN_TOPUP`, `topupCoins` are moved `purchased -> held` (`REDEEM_HOLD`, memo `Refund hold <receiptNo>`).
   - If the student already spent part of those purchased coins (`wallet.purchased < topupCoins`), refund request fails with `ConflictException` (`L377-379`).
   - If the refund is later **rejected** or **fails** at Razorpay, `releaseTopUpRefundHold()` restores `held -> purchased` (`REDEEM_RELEASE`).

### 2.2 Dual-Approval Policy (`approveRefund`, `payments.service.ts:567-591`)
- Threshold: `payments.policy.refundDualApprovalAbovePaise` (default **`50,000` paise = ₹500**, `config.ts:222`).
- **Rule 1 (`L572`):** The user/admin who created the refund request (`r.requestedBy`) **cannot approve it** (`ForbiddenException` — tested in `commerce-concurrency.spec.ts`).
- **Rule 2 (`L575-580`):** When `r.amountPaise > refundDualApprovalAbovePaise`:
  - First admin call sets `approvedById = actor.id`, keeps status `'REQUESTED'`, returns `{ ...updated, needsSecondApprover: true }`.
  - Second *distinct* admin (`r.approvedById !== actor.id`) sets `secondApproverId = actor.id` and transitions `status` -> `'APPROVED'`, then automatically invokes `processRefund(id, actor)`.
- **Auto-Refund Path (`processSystemRefund`, `L603-607`):** Used when a student cancels an open paid tournament registration (`registrations.service.ts:199`) or an admin cancels a tournament (`cancelAll`). Marks `requestedBy: 'SYSTEM'`, skips human approval, and processes immediately.

### 2.3 Gateway Execution & Failure Rollback (`processRefund`, `payments.service.ts:609-677`)
1. Marks `'MOCK'` (`mock_ref_*`), `'COINS'` (`'coins'`), or calls `RazorpayProvider.refund()` (`POST /v1/payments/{id}/refund` with `amount` & `receipt`).
2. **If Razorpay HTTP call throws (`L622-630`):** Inside DB transaction, locks `Refund FOR UPDATE`, sets `status: 'FAILED'`, calls `releaseTopUpRefundHold(tx, order)` (returning coins to student's `purchased` bucket so coins aren't stranded in `held`), leaves `Order.status` as-is (`Order` reverts/stays `REFUND_PENDING` if another refund? Wait: `L625` only updates `Refund.status = 'FAILED'`, leaving `Order.status === 'REFUND_PENDING'` if previously set by `requestRefund` — minor edge case!).
3. **If Refund Succeeds (`L631-676`):**
   - `Refund.status = 'PROCESSED'`, `Order.status = 'REFUNDED'`.
   - `COIN_TOPUP`: calls `wallet.reverseTopUp()` (`TOPUP_REFUND` burns `held` coins + reverses top-up promo/margin `diff` in `LedgerEntry`), AND `PaymentsService` posts `Dr COIN_LIABILITY_PURCHASED (amountPaise)` -> `Cr GATEWAY_RECEIVABLE (amountPaise)`. Note: `GATEWAY_FEES` (`2%`) is **never** reversed.
   - `COINS` order (`SERIES_PURCHASE` / `TOURNAMENT_ENTRY`): calls `wallet.refundSpend()` restoring exact `fromPurchased` and `fromEarned` coins (`SPEND_REFUND`), and posts `Dr PLATFORM_REVENUE` (+ `Dr PRIZE_POOL_LIABILITY` if `ENTRY_FEES`) -> `Cr COIN_LIABILITY_PURCHASED` + `Cr COIN_LIABILITY_EARNED`.
   - Revokes entitlement: sets `Enrollment.revokedAt = now` (Series) or `Registration.status = 'CANCELLED'` (Tournament).

---

## 3. Enterprise Duplicate Refund Subsystem (`FIN-004`)

`apps/api/src/admin/enterprise-payments.controller.ts:181-245` + `apps/admin/src/pages/PaymentOperations.tsx` expose a parallel `RefundWorkflow` model (`schema.prisma:2987-3006`):
- **Critical Finding (`FIN-004`):**
  1. `RefundWorkflow` rows are **never created** automatically anywhere in `apps/api/src/` or `seed.ts`.
  2. Calling `POST /v1/admin/enterprise/payments/refunds/:id/process` (`L195-220`) bypasses dual approval via `this.payments.requestRefund(wf.orderId, ..., { type: 'SYSTEM' }, true)` when `order.status === 'PAID'`.
  3. **Even worse:** If `order.status !== 'PAID'`, `processRefundWorkflow` skips `payments.requestRefund()` completely and still marks `RefundWorkflow.status = 'completed'` with synthetic `providerRefundId: 'wf_ref_' + id` (`L202-209`) without issuing any gateway refund or ledger reversal!

---

## 4. Reconciliation & Chargebacks

### 4.1 Automated Ledger vs. Gateway Reconciliation (`PaymentsService.reconciliation`, `payments.service.ts:696-720`)
Exposed via `GET /v1/admin/finance/reconciliation` (`admin-ops.controller.ts`, shown on `Finance.tsx`):
- `capturedPaise` = sum of `Order.amountPaise` where `provider != 'COINS'` and `status IN ('PAID', 'REFUND_PENDING', 'REFUNDED')`.
- `refundedPaise` = sum of `Refund.amountPaise` where `status = 'PROCESSED'` and `order.provider != 'COINS'`.
- `expectedReceivablePaise = capturedPaise - refundedPaise - netLedgerGatewayFees`.
- `ledgerReceivablePaise = sum(GATEWAY_RECEIVABLE.debitPaise - creditPaise)`.
- `matched = expectedReceivablePaise === ledgerReceivablePaise`.
- Also surfaces `failedWebhookEvents` (`PaymentEvent` with `error != null`).

### 4.2 Enterprise Settlement Batches & Chargebacks (`enterprise-payments.controller.ts:97-179`)
- **Settlement Batches:** `POST /v1/admin/enterprise/payments/settlements/:id/reconcile` sums `Order.amountPaise` (`provider: settlement.provider`, `paidAt` in `[periodStart, periodEnd]`) and compares against `settlement.grossAmountPaise` to mark `'reconciled'` or `'disputed'`. Does **not** post `PAYOUTS_BANK` or bank fee true-up ledger entries, and has **no** automated Razorpay Settlement API sync (`PARTIALLY_IMPLEMENTED`).
- **Chargebacks:** `Chargeback` rows have no Razorpay dispute webhook handler (`payment.dispute.*` is ignored in `handleWebhook`, `payments.service.ts:310-375`). Only manual triage status updates exist (`PATCH .../chargebacks/:id`), with **no** ledger debit (`PLATFORM_PROMO_EXPENSE` / `GATEWAY_RECEIVABLE`) or coin/enrollment clawback when a chargeback is marked `'lost'`!

---

## 5. Related Documents

- [PAYMENT-ARCHITECTURE.md](./PAYMENT-ARCHITECTURE.md)
- [LEDGER-AND-ACCOUNTING.md](./LEDGER-AND-ACCOUNTING.md)
- [BUSINESS-RISKS-AND-DEPENDENCIES.md](./BUSINESS-RISKS-AND-DEPENDENCIES.md)
