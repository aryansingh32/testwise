# Domain Investigation: Financial Management, Ledger, Wallet & Payment Operations

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present; investigation strictly read-only on application code)

---

## 1. Scope & Investigation Methodology

End-to-end investigation of Testwise's financial subsystem across **4 admin pages** (`Finance` + `OrderDetail`, `Wallet`, `PaymentOperations`, and `BusinessIntelligence`), double-entry accounting (`LedgerService`), payment gateways (`RazorpayProvider`, `MockProvider`, `PaytmProvider`), refund/escrow workflows (`PaymentsService`, `WalletService`, `ReferralService`), and enterprise operations (`EnterprisePaymentsController`).

---

## 2. Source Files Inspected

| Layer | File | Lines Read | Role |
| :--- | :--- | :--- | :--- |
| Frontend | `apps/admin/src/pages/Finance.tsx` | `1-357` (full) | `FinancePage` & `OrderDetailPage` |
| Frontend | `apps/admin/src/pages/Wallet.tsx` | `1-548` (full) | `WalletPage` (Redemptions, Rewards, Coin Packs, User Wallets, 3-Tier Referrals) |
| Frontend | `apps/admin/src/pages/PaymentOperations.tsx` | `1-1430` (full) | `PaymentOperations` (Providers, Settlements, Chargebacks, RefundWorkflows, PCI, 30d Analytics) |
| Frontend | `apps/admin/src/pages/BusinessIntelligence.tsx` | `1-762` (full; summarized in `BUSINESS-INTELLIGENCE.md`) | Revenue, Retention, Features, Funnels, LTV, Experiments |
| Backend | `apps/api/src/admin/admin-ops.controller.ts` | `251-342` | `AdminFinanceController` |
| Backend | `apps/api/src/admin/enterprise-payments.controller.ts` | `1-274` (full) | `EnterprisePaymentsController` |
| Backend | `apps/api/src/wallet/wallet.controller.ts` | `1-307` (full) | `WalletController` & `AdminWalletController` |
| Backend | `apps/api/src/referral/referral.controller.ts` | `1-37` (full) | `ReferralController` |
| Backend | `apps/api/src/payments/payments.service.ts` | `1-721` (full) | Order creation, coupons, Razorpay verify, webhooks, refunds, reconciliation |
| Backend | `apps/api/src/payments/ledger.service.ts` | `1-78` (full) | Balanced 12-account immutable `LedgerEntry` engine |
| Backend | `apps/api/src/payments/providers.ts` | `1-320` (full) | `MockProvider`, `RazorpayProvider`, `PaytmProvider` |
| Backend | `apps/api/src/wallet/wallet.service.ts` | `1-861` (full) | Coin ledger, duel escrow, top-ups, redemptions, 3-tier commissions, adjust/freeze |
| Backend | `apps/api/src/referral/referral.service.ts` | `1-292` (full) | Code generation, claim bonus, admin stats |
| Backend | `apps/api/prisma/seed.ts` | `450-499` | Initial PCI-DSS compliance check seeds |

---

## 3. Financial Route & RBAC Matrix

| Route | Page | Read Guard | Write Guard | Page Doc |
| :--- | :--- | :--- | :--- | :--- |
| `/finance` & `/finance/orders/:id` | `FinancePage`, `OrderDetailPage` | `finance.read` | `finance.write` | [FINANCE.md](./pages/FINANCE.md) |
| `/wallet` | `WalletPage` | `wallet.read` | `wallet.write` | [WALLET.md](./pages/WALLET.md) |
| `/payments` | `PaymentOperations` | `payments.read` | `payments.write` | [PAYMENT-OPERATIONS.md](./pages/PAYMENT-OPERATIONS.md) |
| `/business` | `BusinessIntelligence` | `analytics.read` *(needs `monitoring.read` + `config.read` for some tabs — `ADM-007`)* | Read-only + CSV/JSON export | [BUSINESS-INTELLIGENCE.md](./pages/BUSINESS-INTELLIGENCE.md) |

---

## 4. Core Money & Coin Flows

```mermaid
flowchart TD
    Checkout["Student Order (Store Series / Tournament Entry / Coin Top-up)"] -->|Free / Coupon 100%| PaidDirect["status=PAID (NONE) -> fulfill()"]
    Checkout -->|Coins| CoinPay["WalletService.spendForOrder (purchased first, earned preserved) -> Ledger COIN_LIABILITY_* -> PLATFORM_REVENUE / PRIZE_POOL_LIABILITY"]
    Checkout -->|Razorpay / Mock| Webhook["Razorpay Webhook (HMAC-verified) / Client Verify / Poll"]
    Webhook --> Capture["PostCapture Ledger: Dr GATEWAY_RECEIVABLE -> Cr REVENUE / PRIZE_POOL_LIABILITY / COIN_LIABILITY_PURCHASED + Dr GATEWAY_FEES"]
    Capture -->|Fulfill| Deliver["Enrollment / Tournament Registration / Wallet TOPUP"]
    Deliver -->|OrderDetail Refund| DualRefund["Refund (REQUESTED) -> Dual Approval > threshold -> Gateway/Coin Reversal + Revoke Access"]
    Deliver -->|Wallet Redeem| Redeem["WalletService.redeem -> PENDING/APPROVED -> FULFILL -> PAYOUTS_BANK + 3-Tier Referral Commissions (on UPI_CASH)"]
```

### 4.1 Balanced Double-Entry Accounting (`LedgerService`, `ledger.service.ts:7-78`)
- Enforces `sum(debitPaise) === sum(creditPaise)` on every multi-line `txnId` across **12 accounts**: `GATEWAY_RECEIVABLE`, `GATEWAY_FEES`, `PLATFORM_REVENUE`, `PRIZE_POOL_LIABILITY`, `PLATFORM_PRIZE_EXPENSE`, `SPONSOR_FUNDS`, `PRIZES_PAYABLE`, `PAYOUTS_BANK`, `COIN_LIABILITY_PURCHASED`, `COIN_LIABILITY_EARNED`, `PLATFORM_PROMO_EXPENSE`, and `DUEL_ESCROW`.
- `AdminFinanceController.summary` reconciles `Order` captures minus `Refund` processed minus `GATEWAY_FEES` directly against `GATEWAY_RECEIVABLE` (`payments.service.ts:696-720`).

### 4.2 Coin Custody & Two-Bucket Segregation (`WalletService`, `wallet.service.ts`)
- Purchased coins (from `COIN_TOPUP`) and earned coins (prizes, duels, grants, referral commissions) are separated at DB and ledger levels.
- `spendForOrder` always burns `purchased` first so `earned` coins remain withdrawable for `UPI_CASH` payouts; `UPI_CASH` strictly forbids `allowPurchasedCoins` and `autoApprove`, enforces adult DOB check (`policy.age.adultAge`) + `policy.money.cashRewardsEnabled` + `wallet.settings.upiPayoutsEnabled`, and requires two distinct admins above `payments.policy.refundDualApprovalAbovePaise` (`wallet.service.ts:644-649`).
- **3-Tier Referral Commissions (`wallet.service.ts:697-785`):** Automatically pay Tier A/B/C coin commissions on fulfilled `UPI_CASH` redemptions (`>= minWithdrawalForCommissionPaise`) when `referral.settings.enabled && wallet.settings.enabled && wallet.settings.automaticCoinGrantsEnabled`.

---

## 5. Confirmed Financial Mismatches, Dead Controls & Architecture Gaps

| ID | Area | Finding & Evidence | Status Tag | Confidence |
| :--- | :--- | :--- | :--- | :---: |
| **`ADM-007`** | `/business` Permission Mismatch | `BusinessIntelligence` routes under `analytics.read`, but Revenue & Users tabs hit `/enterprise/monitoring/business` (`MONITORING_READ`) and Experiments hits `/admin/pet/analytics` (`CONFIG_READ`), causing `403` for `DATA_OFFICER` / `FRAUD`. | `BROKEN` | `HIGH` |
| **`ADM-009a`** | `payments.gateway` Method Flags | `Settings.tsx` configures `upiEnabled`, `cardsEnabled`, `netbankingEnabled`, yet `PaymentsService` & `RazorpayProvider` never read them. | `CONFIGURED_BUT_NOT_CONSUMED` | `HIGH` |
| **`ADM-009b`** | `wallet.settings` Conversion Knobs | `topUpCoinsPerRupee` and `withdrawalCoinValuePaise` have zero runtime consumers (`coinValuePaise` is used everywhere). Changing `coinValuePaise` after issuance triggers ledger liability drift alerts in `Wallet.tsx:47-49`. | `CONFIGURED_BUT_NOT_CONSUMED` | `HIGH` |
| **`ADM-017`** | Dual Disjoint Refund Models | `FinancePage` manages `Refund` with four-eyes approval (`payments.service.ts:561-583`) and top-up coin holds. `PaymentOperations` manages a separate `RefundWorkflow` model (`enterprise-payments.controller.ts:181-244`) that has **no** student/checkout producer, **no** four-eyes segregation, and marks workflows `'completed'` with fake `wf_ref_...` IDs when `linkedOrder.status !== 'PAID'`. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-018`** | Payment Operations Telemetry & Sync Gaps | In `/payments`: `providers/health` hardcodes `45ms` latency, static ₹10L/₹1L limits, and `bank_transfer` type for `MOCK`/`PAYTM`; `PaytmProvider` throws unimplemented errors (`providers.ts:303-320`); and `Settlement` & `Chargeback` tables have no automated Razorpay sync/webhook producers anywhere in `apps/api/src`. | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **`ADM-019`** | Referral & Bonus Coupling | `wallet.settings.automaticCoinGrantsEnabled` silently disables `CoinPack` bonus coins (`wallet.service.ts:312-314`), referral signup bonuses (`referral.service.ts:211,222`), and 3-tier withdrawal commissions (`wallet.service.ts:701`). | `IMPLEMENTED_SOURCE_VERIFIED` *(Coupling Risk)* | `HIGH` |

---

## 6. Related Documents

- [FINANCE.md](./pages/FINANCE.md)
- [WALLET.md](./pages/WALLET.md)
- [PAYMENT-OPERATIONS.md](./pages/PAYMENT-OPERATIONS.md)
- [BUSINESS-INTELLIGENCE.md](./pages/BUSINESS-INTELLIGENCE.md)
- [FEATURE-FLAGS-AND-CONFIGURATION.md](./FEATURE-FLAGS-AND-CONFIGURATION.md)
- [ADMIN-TO-RUNTIME-MATRIX.md](./ADMIN-TO-RUNTIME-MATRIX.md)
