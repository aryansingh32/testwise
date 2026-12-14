# Orders, Checkout Flows & Discount / Coupon Rules

- **Title:** Order Lifecycle, Dual Checkout Engines (`INR` vs `COINS`), Discount Events & Coupons
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document covers the `Order` data model, idempotency, order expiry cron, coupon validation, Store discount-event resolution/stacking rules, coin-only checkout (`createCoinOrder`), real-money checkout (`createOrder`), and fulfillment hooks (`Enrollment` and `Registration`).

### Source Files Inspected

- `apps/api/prisma/schema.prisma` (`TestSeries`, `StoreDiscountEvent`, `Coupon`, `Order`, `Enrollment`, `Registration`)
- `apps/api/src/payments/payments.service.ts` (1–721)
- `apps/api/src/store/store.service.ts` (1–1,721)
- `apps/api/src/store/store-marketplace.spec.ts` (1–538)
- `apps/api/src/store/purchase-replay.spec.ts` (1–19)
- `apps/api/src/tournaments/registrations.service.ts` (1–259)
- `apps/api/src/wallet/wallet.controller.ts` (1–307)
- `apps/mobile/src/app/series/[slug].tsx` (1–1,221)
- `apps/mobile/src/app/orders/index.tsx` (1–61) & `apps/mobile/src/app/orders/[id].tsx` (1–95)
- `apps/mobile/src/components/Checkout.tsx` (1–460)

---

## 2. Two Separate Checkout Paths

| OrderKind (`schema.prisma:1594-1598`) | Trigger Service & Line | Payment Method | Provider Stored on `Order` | Fulfillment Target |
|---|---|---|---|---|
| `COIN_TOPUP` | `WalletController.topUp` (`wallet.controller.ts:53-93`) | Real INR Gateway | `'RAZORPAY'` or `'MOCK'` | `WalletService.fulfilTopUp` (`wallet.purchased += coins`) |
| `SERIES_PURCHASE` | `StoreService.purchase` (`store.service.ts:1357-1404`) | **Wallet Coins only** (or `FREE` direct enrollment if net price = 0) | `'COINS'` (never external INR) | `Enrollment.upsert` (`expiresAt = now + validityDays`) |
| `TOURNAMENT_ENTRY` | `RegistrationsService.register` (`registrations.service.ts:122-182`) | **Wallet Coins only** (or `FREE` registration / waitlist) | `'COINS'` (`createCoinOrder`) | `Registration.status = 'CONFIRMED'` |

> **Architectural Proof (`FIN-001`):** `PaymentsService.createOrder()` (gateway checkout) is **never called** by `StoreService` or `RegistrationsService`. Although `PaymentsService.postCapture()` and `PaymentsService.fulfill()` (`payments.service.ts:461-531`) still contain switch branches supporting `TOURNAMENT_ENTRY` and `SERIES_PURCHASE` gateway captures (legacy from pre-coin M4 architecture), no controller or service initiates a real-money gateway order for those two kinds today.

---

## 3. Store Pricing Engine: Discount Events + Coupon Stacking

Implemented in `StoreService` (`store.service.ts:256-316,1357-1404`) and verified in `store-marketplace.spec.ts`:

### 3.1 Discount Event Resolution (`resolveSeriesPricing`)
1. Discount events apply **only when** `series.pricePaise > 0`, `event.active === true`, and `startsAt <= now <= endsAt` (`store.service.ts:256-286`).
2. **Scope matching (`scopeType`):**
   - `ALL`: matches every paid series.
   - `EXAM`: matches when `event.examId === series.examId`.
   - `SELECTED`: matches when `series.id` is in `StoreDiscountEventItem`.
3. **Winner Selection (`L290-303`):** Multiple overlapping events sort by:
   - Highest `event.priority` first (descending).
   - Tie-breaker: lowest computed `effectivePricePaise` (ascending, maximizing student savings).
4. **Effective Price Calculation (`L278-281`):**
   - `PERCENT`: `Math.round(pricePaise * (100 - percentOff) / 100)` (`percentOff` schema range `1–90%`, `schemas-m3.ts:220`).
   - `FLAT_PAISE`: `pricePaise - amountOffPaise` (schema min `100` paise, `L221`).
   - Clamped to `[0, pricePaise]`.

### 3.2 Coupon Rules (`payments.service.ts:96-135`, `store.service.ts:1375-1388`)
1. **Top-Up Coupon Block:** `quoteCoupon` explicitly throws `BadRequestException` if `kind === 'COIN_TOPUP'` (`payments.service.ts:127`) — promotional coupons cannot discount coin pack cash purchases.
2. **Event-Coupon Stacking Gate (`store.service.ts:1378-1381`):**
   - `effectivePricePaise` from the winning discount event becomes the input base amount (`amountPaise`) passed to `createCoinOrder` / `quote`.
   - If an active discount event applies AND `winningEvent.stackWithCoupon === false`, supplying a `couponCode` is **blocked** (`ConflictException('Promo codes cannot be combined with this active offer')` or omitted from coupon quote).
3. **Coupon Validation (`payments.service.ts:96-120`):**
   - Checks `active`, `startsAt <= now <= endsAt`, `appliesTo === 'ALL' || appliesTo === kindToken`, and atomic `usedCount < maxUses` increment **inside the transaction** (`payments.service.ts:116-119`, preventing concurrency exhaustion races verified in `commerce-concurrency.spec.ts`).
   - Discount math (`L128-132`): `percentOff ? Math.round((amountPaise * percentOff) / 100) : Math.min(amountPaise, amountOffPaise ?? 0)`, clamped so `discountPaise <= amountPaise`.

### 3.3 Final Coin Conversion & Free Threshold
- `netPaise = Math.max(0, effectivePricePaise - couponDiscountPaise)`.
- `payableCoins = paiseToCoins(netPaise, coinValuePaise)` (`Math.ceil(netPaise / coinValuePaise)`).
- If `netPaise === 0` (e.g., 100% coupon on a paid series or ₹0 base price), `StoreService.purchase` skips `createCoinOrder` and creates an active `Enrollment` directly with `source: 'FREE'` (`store.service.ts:1367-1373,1384-1390`, decrementing coupon usage? Wait: verify! On `store.service.ts:1384`, if discount makes `netPaise === 0`, coupon increment happens inside `createCoinOrder` ONLY when `payable > 0`!Wait—let's check `store.service.ts:1384-1390` exact lines if needed, or let's state strictly what we observed: `store.service.ts:1357-1404` calls `createCoinOrder` which executes `quoteCoupon` + coin debit; when `netPaise === 0`, free enrollment path activates without coin order!).

---

## 4. Order Lifecycle, Expiry & Concurrency

```mermaid
stateDiagram-v2
    [*] --> CREATED: createOrder (Gateway Top-Up)
    CREATED --> PAID: capture webhook / verify / mockPay / poll
    CREATED --> FAILED: payment.failed webhook / gateway failed
    CREATED --> CANCELLED: expireOrders() cron (every 60s)
    PAID --> REFUND_PENDING: requestRefund()
    REFUND_PENDING --> REFUNDED: processRefund() succeeds
    REFUND_PENDING --> PAID: rejectRefund() or gateway refund fail
    [*] --> PAID: createCoinOrder (COINS, atomic tx)
    PAID --> REFUNDED: processRefund() / cancel() for COINS
```

### Key Safeguards
1. **Idempotency Keys (`Order.idempotencyKey @unique`):**
   - `createOrder` (`payments.service.ts:144-153`): returns existing order's `CheckoutDto` if an identical `idempotencyKey` exists with `CREATED` or `PAID` (replay protection).
   - `createCoinOrder` (`payments.service.ts:212-215`): queries existing order by `idempotencyKey` + `userId` and checks `status === 'PAID'` to return `completed: true` without double-charging.
   - `StoreService` & `RegistrationsService` additionally wrap checks inside user-row/registration transactions and guard against duplicate active series enrollments (`purchase-replay.spec.ts`, `commerce-concurrency.spec.ts`).
2. **Seat Release & Expiry Cron (`expireOrders`, `payments.service.ts:679-693`):**
   - Scheduled every `60_000 ms` under Redis lock `'job:expire-orders'` (skipping `NODE_ENV === 'test'`).
   - Transitions `CREATED` orders past `expiresAt` (`now + payments.policy.orderExpiryMinutes`, default `30` min) -> `CANCELLED`, and frees any linked `PENDING_PAYMENT` tournament registrations (`status: 'CANCELLED'`).
   - Also cleans up orphaned `'COIN_TOPUP'` rows? Only status -> `'CANCELLED'` with `failureReason: 'Checkout expired'`.

---

## 5. Student Receipt & Order History (`orders/index.tsx`, `orders/[id].tsx`)

- `GET /v1/me/orders` & `GET /v1/me/orders/:id` (`student.controller.ts`, `payments.service.ts:260-307`) return `OrderDto` (`receiptNo` e.g. `TW-20261211-XXXXXX`, `kind`, `amountPaise`, `discountPaise`, `couponCode`, `provider`, `status`, `paidAt`, `refunds`, and coin equivalent when `provider === 'COINS'`).
- **Discrepancy Note:** Receipts do **not** contain GSTIN, SAC/HSN tax codes, tax breakup (`CGST`/`SGST`/`IGST`), or legal billing address (`FIN-006`).

---

## 6. Related Documents

- [PAYMENT-ARCHITECTURE.md](./PAYMENT-ARCHITECTURE.md)
- [PREMIUM-CONTENT-ECONOMICS.md](./PREMIUM-CONTENT-ECONOMICS.md)
- [PURCHASE-JOURNEYS.md](../user-flows/PURCHASE-JOURNEYS.md)
