# Admin Page: Finance & Order Details (`FinancePage`, `OrderDetailPage`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present; investigation strictly read-only on application code)

---

## 1. Scope & Investigation Methodology

Line-by-line inspection of [`Finance.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Finance.tsx) (`FinancePage` at `/finance` and `OrderDetailPage` at `/finance/orders/:id`), [`AdminFinanceController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/admin-ops.controller.ts#L251-L342), [`PaymentsService`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/payments.service.ts), [`LedgerService`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/ledger.service.ts), and payment providers ([`providers.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/payments/providers.ts)).

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Line Ranges | Symbols Covered |
| :--- | :---: | :--- | :--- |
| `apps/admin/src/pages/Finance.tsx` | 357 | `1-357` (full) | `FinancePage`, `Overview`, `Orders`, `Refunds`, `Ledger`, `Webhooks`, `OrderDetailPage`, `ACCOUNT_HELP` |
| `apps/api/src/admin/admin-ops.controller.ts` | 500 | `251-342` | `AdminFinanceController` (`summary`, `orders`, `order`, `refund`, `refunds`, `approve`, `reject`, `ledgerEntries`, `webhooks`) |
| `apps/api/src/payments/payments.service.ts` | 721 | `1-721` (full) | `PaymentsService` (`requestRefund`, `approveRefund`, `rejectRefund`, `processRefund`, `reconciliation`, `providerStatus`, `handleWebhook`, `postCapture`) |
| `apps/api/src/payments/ledger.service.ts` | 78 | `1-78` (full) | `Account`, `LedgerService.post`, `LedgerService.balances` |
| `apps/api/src/payments/providers.ts` | 320 | `1-320` (full) | `MockProvider`, `RazorpayProvider`, `PaytmProvider` |

---

## 3. Permissions & Navigation

- **UI Route Guards:** Both `/finance` (`FinancePage`) and `/finance/orders/:id` (`OrderDetailPage`) require `finance.read` (`SUPER_ADMIN`, `OPERATIONS`, `FINANCE`, `SUPPORT`).
- **Action Gating (`finance.write` — `SUPER_ADMIN`, `FINANCE`):**
  - `OrderDetailPage`: `Request refund` button (`Finance.tsx:312`) only renders when `can('finance.write')` and `o.status` is `PAID` or `REFUND_PENDING`.
  - `Refunds` tab: `Approve` / `Second approval` and `Reject` buttons (`Finance.tsx:186-191`) render only when `can('finance.write')` and status is `REQUESTED` or `APPROVED`.
- **Backend RBAC:** `AdminFinanceController` guards reads (`summary`, `orders`, `orders/:id`, `refunds`, `ledger`, `webhooks`) with `Permission.FINANCE_READ` and mutations (`orders/:id/refund`, `refunds/:id/approve`, `refunds/:id/reject`) with `Permission.FINANCE_WRITE` (`admin-ops.controller.ts:260-341`).

---

## 4. Tab Breakdown (`FinancePage`, `/finance`)

| Tab | Endpoint | Functionality & Live Runtime Semantics | Verification Status |
| :--- | :--- | :--- | :--- |
| **`overview`** (`:65-97`) | `GET /v1/admin/finance/summary` | Shows 4 KPIs (`Collected`, `Refunded`, `Net revenue` from `PLATFORM_REVENUE`, `Prize money owed` = `PRIZE_POOL_LIABILITY + PRIZES_PAYABLE`), Gateway vs Ledger Reconciliation check (`expectedReceivablePaise === ledgerReceivablePaise`, excluding `COINS` orders), failed webhook alert count, and Gateway configured status (`MOCK`, `RAZORPAY`, `PAYTM`). | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`orders`** (`:101-148`) | `GET /v1/admin/finance/orders` | Search by receipt no, email, or `providerPaymentId`; filter by `CREATED \| PAID \| FAILED \| CANCELLED \| REFUND_PENDING \| REFUNDED`; server-paginated (`Pager`, 20/page default via `page()` helper). Receipt number links to `/finance/orders/:id`. | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`refunds`** (`:152-216`) | `GET /v1/admin/finance/refunds` (`take: 200`), `POST .../approve`, `POST .../reject` | Filter by `REQUESTED` (default), `APPROVED`, `PROCESSED`, `REJECTED`, `FAILED`, or All. Enforces **four-eyes control** in `PaymentsService.approveRefund` (`payments.service.ts:561-583`): requester cannot approve own refund; amounts `> payments.policy.refundDualApprovalAbovePaise` require two distinct approvers (`approvedById` + `secondApproverId`) before `processRefund` fires gateway/coin reversal. Reject requires >= 3 char `reason` and releases any coin top-up refund hold. | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`ledger`** (`:218-258`) | `GET /v1/admin/finance/ledger` (50/page) | Displays net debit/credit/balance table for all 12 `Account` buckets with `ACCOUNT_HELP` descriptions; clicking any account filters the immutable `LedgerEntry` stream by `?account=...`. | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`webhooks`** (`:260-277`) | `GET /v1/admin/finance/webhooks` (`take: 100`) | Displays last 100 `PaymentEvent` webhook logs (`provider`, `type`, `eventId`, `signatureValid`, `error` or `processedAt`, order deep-link). Unsigned webhooks are rejected pre-persistence at `payments.service.ts:319-322`. | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |

---

## 5. `OrderDetailPage` (`/finance/orders/:id`, `Finance.tsx:279-357`)

- Fetches `GET /v1/admin/finance/orders/:id` (`user`, `refunds`, `events`, and `ledger` entries).
- Displays full order card (Student, Amount, Discount + `couponCode`, Gateway, `providerOrderId`, `providerPaymentId`, Created, Paid, Failure reason), Gateway webhook events list, Refunds list, and Order Ledger entries table.
- **Request Refund Modal (`:346-354`):** Submits `POST /v1/admin/finance/orders/:id/refund` (`{ amountPaise, reason }` where blank amount = full remaining captured amount).
  - For `COIN_TOPUP` or `COINS` orders, backend requires **full** refund only (`payments.service.ts:544-547`) and immediately locks `COIN_TOPUP` purchased coins via `WalletService.holdTopUpForRefund` (`wallet.service.ts:374-388`) so they cannot be spent while the refund is pending approval!
  - Partial refunds are supported on Razorpay/Mock gateway orders (`amount + refunded <= order.amountPaise`).

---

## 6. Data Flow & Failure Handling

```mermaid
flowchart LR
    Req["OrderDetailPage: POST /v1/admin/finance/orders/:id/refund"] --> Lock["TX SELECT Order FOR UPDATE -> Create Refund(REQUESTED), Order=REFUND_PENDING"]
    Lock -->|COIN_TOPUP| Hold["WalletService.holdTopUpForRefund (purchased -> held)"]
    App1["Refunds Tab: POST /refunds/:id/approve"] --> CheckSelf{"requestedBy === actor.id?"}
    CheckSelf -->|Yes| Deny1["403 ForbiddenException"]
    CheckSelf -->|No| Threshold{"amountPaise > refundDualApprovalAbovePaise?"}
    Threshold -->|No| Exec["processRefund() -> Razorpay / Mock / Coin reversal + Balanced LedgerEntry + Revoke Enrollment/Reg if full"]
    Threshold -->|Yes| Wait2["Status=APPROVED, Await 2nd distinct approver"]
    Wait2 --> Exec
```

- **Gateway Failure During Processing (`payments.service.ts:622-630`):** Marks `Refund.status = 'FAILED'`, releases top-up refund hold if `COIN_TOPUP`, logs `refund.failed`, and throws `503 ServiceUnavailableException`.
- **Two Separate Refund UIs (`ADM-017`):** `FinancePage` operates on the transactional `Refund` table (`AdminFinanceController`), whereas `PaymentOperations` operates on `RefundWorkflow` (`EnterprisePaymentsController`). See [FINANCIAL-MANAGEMENT.md](../FINANCIAL-MANAGEMENT.md).

---

## 7. Verification Status & Related Documents

- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence:** `HIGH`).
- **Related Documents:** [FINANCIAL-MANAGEMENT.md](../FINANCIAL-MANAGEMENT.md), [PAYMENT-OPERATIONS.md](./PAYMENT-OPERATIONS.md), [WALLET.md](./WALLET.md), [SETTINGS.md](./SETTINGS.md)
