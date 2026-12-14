# Webhooks & External Callbacks Reference

- **Title:** Testwise Webhooks & Server-to-Server Callback Architecture
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (existing uncommitted changes present)
- **Scope:** All inbound webhooks, return URLs, admin webhook observability, and outbound provider verification backstops across `apps/api/src/`, `apps/mobile/src/`, `apps/admin/src/`, and `deploy/oracle/`.
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (`Razorpay`, `MockProvider`), `STUB_OR_PLACEHOLDER` (`PaytmProvider`), `NOT_IMPLEMENTED` (LiveKit/Firebase server webhooks)
- **Confidence:** `HIGH`

---

## 1. Investigation Methodology & Source Files Inspected

Every inbound public callback route, payment provider adapter, raw-body parser configuration, WAF/maintenance bypass rule, idempotency guard, and admin inspection endpoint was traced end-to-end across source code and Jest integration tests:

| File | Inspected Range | Verified Responsibility |
| :--- | :--- | :--- |
| `apps/api/src/main.ts` | 1–101 | Express `rawBody: true` JSON parsing required for HMAC verification |
| `apps/api/src/public.controller.ts` | 1–45 | `POST /v1/payments/webhooks/:provider` & `GET /payment-return` |
| `apps/api/src/admin/security-enforcer.middleware.ts` | 140–170 | Maintenance window & WAF exemptions for `/v1/payments/webhooks*` |
| `apps/api/src/payments/payments.service.ts` | 45–100, 285–470, 710–721 | `handleWebhook`, `applyOutcome`, `verifyRazorpayPayment`, `mockPay`, poll backstop |
| `apps/api/src/payments/providers.ts` | 1–320 | `MockProvider`, `RazorpayProvider`, `PaytmProvider` signature & payload adapters |
| `apps/api/src/admin/admin-ops.controller.ts` | 337–341 | `GET /v1/admin/finance/webhooks` (latest 100 `PaymentEvent` audit rows) |
| `apps/api/src/payments/webhook.spec.ts` | 1–450 (targeted search + log) | `18` Jest tests covering signature rejection, idempotency, replay, amount checks |

---

## 2. Inbound Webhook Inventory

**Key Discovery:** Testwise implements **one** server-to-server webhook endpoint (`POST /v1/payments/webhooks/:provider`) plus one browser return redirect (`GET /payment-return`). There are **no inbound webhooks** configured for LiveKit SFU events, Firebase Auth, FCM delivery receipts, or APNs feedback; LiveKit/push states rely on client WebSocket events (`/proctor`) and direct push API error responses (`410`/`BadDeviceToken`) instead.

| Endpoint | Provider(s) | Auth Mechanism | Raw Body | Rate Limit / Bypass | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST /v1/payments/webhooks/:provider` (`public.controller.ts:16`) | `RAZORPAY`, `MOCK` (`PAYTM` throws) | Header HMAC-SHA256 | Yes (`req.rawBody` fallback `JSON.stringify(req.body)`) | Global throttler `120/60s`; bypasses maintenance mode & WAF regex inspection (`security-enforcer.middleware.ts:148,163`) | `IMPLEMENTED_AND_TEST_VERIFIED` |
| `GET /payment-return` (`public.controller.ts:23`) | Razorpay Payment Links | None (HTML landing page) | N/A | Standard public route | `IMPLEMENTED_SOURCE_VERIFIED` |
| LiveKit / Push / Auth Webhooks | — | — | — | — | `NOT_IMPLEMENTED` |

---

## 3. Payment Webhook Processing Architecture

```mermaid
sequenceDiagram
  autonumber
  participant RZP as Razorpay / Mock Gateway
  participant SEC as SecurityEnforcerMiddleware
  participant PUB as PublicController
  participant SVC as PaymentsService
  participant PRV as RazorpayProvider / MockProvider
  participant DB as PostgreSQL (PaymentEvent + Order + Ledger)

  RZP->>SEC: POST /v1/payments/webhooks/razorpay (+ x-razorpay-signature, raw JSON)
  Note over SEC: Bypasses maintenance window & WAF inspection (lines 148, 163)
  SEC->>PUB: Passes req.rawBody intact
  PUB->>SVC: handleWebhook(provider, rawBody, headers)
  SVC->>PRV: verifySignature(rawBody, headers)
  alt Invalid signature
    SVC-->>RZP: 403 Forbidden ("Invalid signature" - NOT persisted)
  else Valid signature
    SVC->>PRV: parseWebhook(body, x-razorpay-event-id)
    SVC->>DB: INSERT PaymentEvent (unique: provider + eventId)
    alt Duplicate eventId & processedAt != null
      SVC-->>RZP: 200 { ok: true, duplicate: true }
    else Duplicate eventId & processedAt == null (retry)
      Note over SVC: Re-parses stored event.payload, ignoring new payload
    end
    SVC->>SVC: applyOutcome(provider, outcome)
    alt Payment captured & Order in CREATED/CANCELLED/FAILED
      SVC->>DB: $transaction: Order -> PAID, postCapture(), fulfill() or late refund
      SVC->>DB: UPDATE PaymentEvent processedAt = now(), orderId
      SVC-->>RZP: 200 { ok: true }
    else Exception during applyOutcome
      SVC->>DB: UPDATE PaymentEvent error = message (first 500 chars)
      SVC-->>RZP: 503 ServiceUnavailable ("retry delivery")
    end
  end
```

### 3.1 Signature Verification & Secret Sourcing
1. **Raw Body Preservation (`apps/api/src/main.ts:35`):** `NestFactory.create(AppModule, { rawBody: true })` preserves exact incoming UTF-8 bytes on `req.rawBody` before JSON deserialization.
2. **Razorpay (`apps/api/src/payments/providers.ts:84-91, 206-209`):**
   - Resolves `razorpayWebhookSecret` from `AppConfig` key `payments.gateway` (`app-config.service.ts`), falling back to `process.env.RAZORPAY_WEBHOOK_SECRET`.
   - Computes `HMAC-SHA256(webhookSecret, rawBody)` in lowercase hex and compares with `headers['x-razorpay-signature']` via constant-time `safeEqual`.
3. **MockProvider (`apps/api/src/payments/providers.ts:47-62`):**
   - Active only outside production (`NODE_ENV !== 'production'`, disabled for `mockPay` in prod at `payments.service.ts:440`).
   - Signs and verifies `HMAC-SHA256(secret, rawBody)` against header `x-mock-signature`.
4. **PaytmProvider (`apps/api/src/payments/providers.ts:303-320`):**
   - `verifySignature()` unconditionally returns `false`; `parseWebhook()` throws `'Paytm integration is not available yet'`.
5. **Pre-Persistence Security Guard (`payments.service.ts:318-322`):** Requests with invalid signatures are rejected with HTTP `403` **before** inserting into `PaymentEvent`. This prevents an attacker from submitting an unsigned forged event carrying a genuine `eventId` to shadow/block a real Razorpay delivery via `P2002`.

### 3.2 Idempotency, Retry & Late-Payment Semantics
- **Primary Key Deduplication (`payments.service.ts:342-353`):** `PaymentEvent` enforces a unique index on `(provider, eventId)`. For Razorpay, `eventId` prefers header `x-razorpay-event-id` and falls back to `${event}:${payment?.id ?? order?.id ?? refund?.id}:${created_at}` (`providers.ts:231`).
- **Authenticated Retry Safety (`line 352`):** If a duplicate `(provider, eventId)` arrives whose prior processing failed (`processedAt === null`), `PaymentsService` re-parses the originally persisted `event.payload` rather than trusting any altered fields in the retried body.
- **Transient Failure Signalling (`lines 358-362`):** Any failure inside `applyOutcome` writes the truncated error message (`<= 500` chars) to `PaymentEvent.error` and returns HTTP `503 ServiceUnavailableException` so Razorpay's webhook retry schedule re-attempts delivery.
- **Strict Amount & Provider Binding (`lines 375, 384`):** Verifies `order.provider === provider` and exact integer equality `o.amountPaise === order.amountPaise`.
- **Expired Checkout Late-Capture Protection (`lines 386-399`):** If a payment capture arrives after the order transitioned to `CANCELLED` or `FAILED`, the transaction still records `PAID` + ledger capture (`postCapture`), omits fulfillment (`fulfill`), and triggers an automatic full system refund via `requestRefund(..., 'Payment received after checkout expired', { type: 'SYSTEM' }, true)`.

---

## 4. Event Mapping Matrix (`RazorpayProvider.parseWebhook`)

Source: `apps/api/src/payments/providers.ts:217-294` and `payments.service.ts:365-400`.

| Gateway Event (`b.event`) | Normalized `WebhookOutcome.type` | Extracted IDs & Notes | Side Effect in `applyOutcome` |
| :--- | :--- | :--- | :--- |
| `order.paid` | `PAYMENT_CAPTURED` | `order.entity.id` -> `providerOrderId`, `payment.entity.id`, `order.receipt`/`payment.notes.receipt` | Marks `Order` `PAID`, posts `LedgerEntry`, emits `PAYMENT_SUCCESS`, fulfills (`COIN_TOPUP` / `SERIES_PURCHASE` / `TOURNAMENT_ENTRY`), or auto-refunds if `late` |
| `payment.captured` | `PAYMENT_CAPTURED` | `payment.entity.order_id`, `payment.entity.id`, `payment.entity.amount` | Same capture & fulfillment pipeline as `order.paid` |
| `payment_link.paid` | `PAYMENT_CAPTURED` | `payment_link.entity.id` -> `providerOrderId`, `payment.entity.id`, `payment_link.reference_id` | Same capture & fulfillment pipeline as `order.paid` |
| `payment.failed` | `PAYMENT_FAILED` | `payment.entity.order_id`, `error_description` | Conditional `updateMany` (`status = 'CREATED' -> 'FAILED'`), sends `PAYMENT_FAILED` push/inbox notification |
| `refund.processed` | `REFUND_PROCESSED` | `refund.entity.payment_id` | Resolves `order.id` for `PaymentEvent.orderId` linkage; no ledger mutation here (ledger is posted when admin/system initiates `requestRefund`) |
| Any other event | `IGNORED` | `null` | Persists `PaymentEvent` with `processedAt = now()`, `orderId = null`, returns `200 { ok: true }` |

---

## 5. Dual Confirmation Paths & Admin Visibility

1. **Client-Side Checkout Verification (`POST /v1/payments/razorpay/verify`, `payments.service.ts:403-436`):**
   - Verifies `${razorpayOrderId}|${razorpayPaymentId}` HMAC-SHA256 with `razorpayKeySecret`.
   - Calls Razorpay REST `GET /payments/${id}` directly (`fetchPayment`) to independently confirm `status === 'captured'`, matching `order_id`, `currency === 'INR'`, and `amount === order.amountPaise`.
   - Calls `applyOutcome` with deterministic synthetic `eventId: "client-verify:${razorpayPaymentId}"` (`paymentEvent` unique key prevents double fulfillment if webhook races concurrently, alongside conditional `Order.status` `updateMany`).
2. **Polling Self-Heal Backstop (`GET /v1/me/orders/:id`, `payments.service.ts:288-306`):**
   - While an `Order` remains `CREATED`, polling calls `provider.fetchStatus()` against Razorpay `/orders/:id` or `/payment_links/:id` so missed webhooks heal transparently inside `Checkout.tsx`.
3. **Admin Audit Inspection (`GET /v1/admin/finance/webhooks`, `admin-ops.controller.ts:337-341`):**
   - Protected by `AdminAuthGuard` + `Permission.FINANCE_READ`.
   - Returns latest 100 `PaymentEvent` metadata rows (`id`, `provider`, `eventId`, `type`, `orderId`, `signatureValid`, `processedAt`, `error`, `receivedAt`), intentionally omitting raw webhook `payload` JSON from the summary list.

---

## 6. Known Limitations & Edge Cases

1. **`REFUND_PROCESSED` Does Not Transition `Refund.status`:** `applyOutcome` only links `orderId` (`payments.service.ts:367-370`) rather than transitioning `Order.status = 'REFUNDED'` or `Refund.status = 'PROCESSED'` upon async Razorpay refund settlement; synchronous `requestRefund()` assumes immediate refund success when Razorpay `/refund` returns HTTP 2xx.
2. **WAF Exemption Scope (`security-enforcer.middleware.ts:148, 163`):** Exemption uses `path.startsWith('/v1/payments/webhooks')`. This is safe because `PaymentsService` validates cryptographic signatures before JSON body inspection and `main.ts` caps JSON payload size at `1mb`.
3. **Test Coverage:** `apps/api/src/payments/webhook.spec.ts` covers **18 Jest unit/mock specs** (`api-jest-real.log`, `prisma` mocked). Live end-to-end delivery from Razorpay cloud to Oracle VM (`161.118.171.193`) is not runtime-tested in this workspace.

---

## 7. Related Documents

- [COMPLETE-API-REFERENCE.md](./COMPLETE-API-REFERENCE.md)
- [EXTERNAL-INTEGRATIONS.md](./EXTERNAL-INTEGRATIONS.md)
- [PAYMENT-ARCHITECTURE.md](../business/PAYMENT-ARCHITECTURE.md)
- [REFUNDS-AND-RECONCILIATION.md](../business/REFUNDS-AND-RECONCILIATION.md)
- [FINANCE.md](../admin/pages/FINANCE.md)
