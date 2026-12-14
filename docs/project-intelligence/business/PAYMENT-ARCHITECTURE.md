# Payment Architecture & Gateway Providers

- **Title:** Payment Gateway Architecture, Provider Integrations & Webhook Verification
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document explains the real-money gateway abstraction (`PaymentProvider`), `RazorpayProvider`, `MockProvider`, `PaytmProvider` stub, server-side checkout & signature verification, webhook idempotency (`PaymentEvent`), client-side WebView/Web JS SDK flows (`Checkout.tsx`), and the separate `EnterprisePaymentsController` operational tables (`Settlement`, `Chargeback`, `RefundWorkflow`, `PCIComplianceCheck`).

### Source Files Inspected

- `apps/api/src/payments/providers.ts` (1–320)
- `apps/api/src/payments/payments.service.ts` (1–721)
- `apps/api/src/payments/ledger.service.ts` (1–78)
- `apps/api/src/payments/webhook.spec.ts` (1–459)
- `apps/api/src/payments/single-flight.spec.ts` (1–29)
- `apps/api/src/public.controller.ts` (1–85)
- `apps/api/src/student.controller.ts` (1–425)
- `apps/api/src/admin/enterprise-payments.controller.ts` (1–274)
- `apps/mobile/src/components/Checkout.tsx` (1–460)
- `apps/admin/src/pages/PaymentOperations.tsx` (1–1,430)
- `packages/shared/src/config.ts` (`payments.gateway` L24–39, `payments.policy` L206–224)

---

## 2. Gateway Provider Implementations (`apps/api/src/payments/providers.ts`)

| Provider | Status | Confidence | Runtime Behavior & API Endpoints | Source Citation |
|---|---|---|---|---|
| **Razorpay (`RazorpayProvider`)** | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` | REST Basic Auth against `https://api.razorpay.com/v1`: creates `/orders`, attempts `/payment_links` fallback for WebView (`checkoutUrl`) with retry dropping `callback_url`/`callback_method` on Razorpay HTTP 400 (`callback_url` not whitelisted). Implements `fetchPayment`, `fetchStatus`, HMAC-SHA256 webhook verification (`timingSafeEqual`), client payment signature verification (`hmac(razorpayOrderId + '|' + razorpayPaymentId)`), and `refund` (`POST /payments/{id}/refund`). | `providers.ts:75-301` |
| **Mock (`MockProvider`)** | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` | Dev-only gateway (`isConfigured()` returns `process.env.NODE_ENV !== 'production'`, `L51`). Generates `mock_ord_*` and `checkoutUrl: /v1/payments/mock/pay/${receiptNo}`. Captures via `POST /v1/payments/mock/:id/complete` (`PaymentsService.mockPay`, rejected in production, `payments.service.ts:442-458`). | `providers.ts:46-73`, `payments.service.ts:442-458` |
| **Paytm (`PaytmProvider`)** | `STUB_OR_PLACEHOLDER` | `HIGH` | Unimplemented placeholder. `isConfigured()` unconditionally returns `false`; `createOrder`, `verifyWebhook`, `fetchStatus`, `refund` throw/reject unconfigured. | `providers.ts:303-320` |
| **Coins (`COINS` / `NONE`)** | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` | Internal virtual wallet provider (`provider: 'COINS'`, or `'NONE'` if `amountPaise === 0`). Never hits external gateway. | `payments.service.ts:206-258` |

### 2.1 Credential Resolution & Production Safeguards
- **Config + Env Fallback (`providers.ts:81-106`, `payments.service.ts:55-77`):**
  - `RazorpayProvider` resolves credentials from runtime `payments.gateway` AppConfig first (`razorpayKeyId`, `razorpayKeySecret`, `razorpayWebhookSecret`), falling back to `process.env.RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`.
  - `AppConfigService` masks secrets (`'••••••••'`) on admin API reads (`app-config.service.ts:67-100`).
  - `PaymentsService.onModuleInit()` registers an `AppConfigService` validator for `'payments.gateway'` preventing selecting `'RAZORPAY'` or `'PAYTM'` unless that provider's `isConfigured(value)` returns `true` (`payments.service.ts:68-76`).

---

## 3. Payment Capture, Verification & Single-Flight Convergence

```mermaid
sequenceDiagram
    participant Client as Mobile/Web Checkout
    participant API as PaymentsService
    participant RZP as Razorpay API
    participant DB as PostgreSQL (Order/Wallet/Ledger)

    Client->>API: POST /v1/wallet/topup (coinPackId, idempotencyKey)
    API->>RZP: POST /v1/orders + optional /v1/payment_links
    RZP-->>API: providerOrderId + short_url?
    API-->>Client: CheckoutDto (razorpayKeyId, providerOrderId, checkoutUrl)

    alt Web Razorpay JS SDK
        Client->>RZP: modal payment -> razorpayPaymentId + signature
        Client->>API: POST /v1/payments/razorpay/verify
    else Mobile WebView (payment_links) or App Switch
        Client->>API: Poll GET /v1/me/orders/:id (every 3s)
        Note over API,RZP: myOrder() fetches RZP status if CREATED & polls payment state
    else Razorpay Webhook (payment.captured / order.paid / payment_link.paid)
        RZP->>API: POST /v1/payments/webhooks/razorpay (rawBody + x-razorpay-signature)
    end

    API->>DB: singleFlight(order.id) -> applyOutcome('PAID')
    Note over DB: Locks Order FOR UPDATE -> LedgerService.post -> fulfilTopUp
```

### Key Reliability Mechanisms
1. **Webhook Replay Defense (`PaymentEvent`, `payments.service.ts:310-375`):**
   - `PublicController` (`public.controller.ts:26-34`) preserves `req.rawBody` for exact HMAC verification and validates header `x-razorpay-signature`.
   - Event ID resolution checks `x-razorpay-event-id` header first, falling back to deterministic body payload key (`payments.service.ts:320-325`).
   - Inserts into `PaymentEvent` with `@@unique([provider, eventId])`; Prisma `P2002` immediately returns deduplicated OK.
2. **In-Process Single-Flight (`PaymentsService.singleFlight`, `payments.service.ts:81-94`, `single-flight.spec.ts`):**
   - Prevents redundant concurrent polling / webhook / client-verify calls for the same `order.id` in one API process from stamping over each other before hitting DB `SELECT ... FOR UPDATE`.
3. **Dual Client + Webhook Convergence (`verifyRazorpayPayment`, `payments.service.ts:378-440`):**
   - On Web (`Checkout.tsx:148-198`), Razorpay JS checkout handler calls `POST /v1/payments/razorpay/verify` (`student.controller.ts:209`). Server verifies HMAC SHA-256 `(razorpayOrderId + '|' + razorpayPaymentId)` with `timingSafeEqual`, checks `fetchPayment` status (`captured` or `authorized`, matching `order_id` and `amount`), and immediately transitions `Order` to `'PAID'`.
   - On Mobile Native WebView (`Checkout.tsx:224-390`), `CheckoutSheet` intercepts `razorpay://`, `upi://`, `phonepe://`, `gpay://`, `paytmmp://`, `bhim://`, `credpay://` intents to launch UPI apps, catches `/payment-return`, and polls `GET /v1/me/orders/:id` every 3 seconds (`L230`). `PaymentsService.myOrder` (`payments.service.ts:285-307`) proactively calls `provider.fetchStatus()` if the order is still `'CREATED'`, recovering silently if a webhook is delayed or blocked.

---

## 4. Enterprise Payment Operations Tables (`FIN-004`)

`apps/api/src/admin/enterprise-payments.controller.ts` (1–274) and `apps/admin/src/pages/PaymentOperations.tsx` (1–1,430) manage four Prisma tables added in migration `20261206190000_enterprise_admin`:
- `PaymentProvider`, `Settlement`, `Chargeback`, `RefundWorkflow`, `PCIComplianceCheck`.
- **Actual Code Evidence:**
  - `Settlement`, `Chargeback`, and `RefundWorkflow` have **no webhook ingestion or automated row creation anywhere** in `apps/api/src/` (`rg` confirmed zero `.create` calls outside migrations/schema).
  - `reconcileSettlement` (`enterprise-payments.controller.ts:112-142`) sums `Order.amountPaise` (`status IN ('PAID','REFUND_PENDING','REFUNDED')`) in `[periodStart, periodEnd]` and compares `orderGross === settlement.grossAmountPaise` to mark `'reconciled'` vs `'disputed'`.
  - `processRefundWorkflow` (`L195-220`) bypasses `Refund` dual-approval (`payments.requestRefund(..., autoApprove=true)`) and fabricates `'wf_ref_' + id` if order is not `PAID` (`FIN-004`).

---

## 5. Related Documents

- [ORDERS-AND-CHECKOUT.md](./ORDERS-AND-CHECKOUT.md)
- [REFUNDS-AND-RECONCILIATION.md](./REFUNDS-AND-RECONCILIATION.md)
- [LEDGER-AND-ACCOUNTING.md](./LEDGER-AND-ACCOUNTING.md)
