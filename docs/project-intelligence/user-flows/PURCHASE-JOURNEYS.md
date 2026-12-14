# Purchase User Journeys (Store Series, Coin Top-Ups & Paid Tournaments)

- **Title:** End-to-End Student Purchase & Checkout Journeys
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document traces the exact screen-by-screen UI states, API calls, error recoveries, shortfall redirects, Razorpay vs. Mock checkouts, and order receipt screens across all three purchase types: (1) Test Series (`SERIES_PURCHASE`), (2) Coin Pack Top-Ups (`COIN_TOPUP`), and (3) Paid Tournament Registrations (`TOURNAMENT_ENTRY`).

### Source Files Inspected

- `apps/mobile/src/app/(tabs)/store.tsx` (1–912)
- `apps/mobile/src/components/SeriesCard.tsx` (1–851)
- `apps/mobile/src/app/series/[slug].tsx` (150–232, 277–450, 600–960, full 1,221 lines read)
- `apps/mobile/src/app/wallet/topup.tsx` (1–234)
- `apps/mobile/src/components/Checkout.tsx` (1–460)
- `apps/mobile/src/components/Wallet.tsx` (1–181)
- `apps/mobile/src/components/TournamentActions.tsx` (1–142)
- `apps/mobile/src/app/orders/index.tsx` (1–61) & `orders/[id].tsx` (1–95)
- `apps/api/src/student.controller.ts` (52–141, 207–266)
- `apps/api/src/wallet/wallet.controller.ts` (49–85)

---

## 2. Journey 1: Buying a Test Series (Free vs. Coin Checkout + Top-Up Shortfall Loop)

```mermaid
flowchart TD
    A["Store Tab /store or Banner -> Series Detail /series/slug"] --> B["GET /v1/store/series/:slug + POST /view"]
    B --> C{"series.pricePaise === 0?"}
    C -->|Yes| D["Tap Unlock Free -> POST /purchase"]
    D --> E["Enrollment FREE -> Unlocked Modal"]
    C -->|No| F["Optional Coupon Apply -> GET /quote?coupon=CODE"]
    F --> G["Tap Buy (X Coins)"]
    G --> H{"wallet.available >= priceCoins?"}
    H -->|Yes| I["Confirmation Modal -> Tap Confirm & Pay"]
    I --> J["POST /v1/store/series/:slug/purchase (COINS)"]
    J -->|200 Enrolled| E
    J -->|402 Insufficient Coins| K
    H -->|No| K["Shortfall Banner + Pet coin_shortfall Intent -> Tap Top Up"]
    K --> L["/wallet/topup?returnTo=/series/slug"]
    L --> M["Select Pack -> POST /v1/wallet/topup -> CheckoutSheet"]
    M -->|PAID| N["Router replaces returnTo -> Back on /series/slug with funded wallet"]
```

### Detailed Step-by-Step Behavior
1. **Discovery (`(tabs)/store.tsx`, `SeriesCard.tsx:161-171`):** Tapping any `SeriesCard` emits `series_purchase:series_card_click` telemetry and navigates to `/series/[slug]`.
2. **Pricing & Active Offer Banner (`series/[slug].tsx:365-435`):** Displays live discount event countdown (`EventCountdownChip`), base vs discounted price in Coins (`useCoinPrice` converts paise via `paiseToCoins(paise, coinValuePaise)`), and notice if `!liveEvent.stackWithCoupon`.
3. **Coupon Quote (`series/[slug].tsx:150-162`):** Calls `GET /v1/store/series/:slug/quote?coupon=CODE`. Server rejects non-stackable coupons when a non-stackable discount event applies (`store.service.ts:1375`).
4. **Confirmation Modal (`series/[slug].tsx:707-854`):**
   - Breaks down Original MRP, Event/Series discount, Coupon discount, Final coin price, Student balance, and Balance After (or negative shortfall).
   - If `hasEnoughCoins`: tapping Confirm generates a fresh `newKey()` idempotency key and calls `POST /v1/store/series/:slug/purchase` (`L208-211`). Success opens the Unlocked modal (`L856-877`) and jumps straight to unlocked tests.
   - If `!hasEnoughCoins`: shows amber shortfall notice (`L821-828`) and swaps Pay button for **Top Up** linking to `/wallet/topup?returnTo=/series/:slug` (`L840-848`), validated server/client-side via `isSafeReturnTo()` (`wallet/topup.tsx:24-29`).

---

## 3. Journey 2: Coin Pack Top-Up & Gateway Checkout (`wallet/topup.tsx`, `Checkout.tsx`)

### Pre-Flight Eligibility Notices (`wallet/topup.tsx:52-60, 130-161`)
Before allowing selection/purchase, `topup.tsx` displays specific blocking banners matching backend `WalletService.assertCanTopUp`:
1. `topUpEnabled === false` -> Paused notice.
2. `wallet.frozen === true` -> Frozen banner.
3. `!user.dateOfBirth && !minorTopUpAllowed` -> **"Add DOB" CTA** routing to `/settings`.
4. `user.isMinor && !minorTopUpAllowed` -> Minor top-up disabled notice.

### Payment Execution Modes (`Checkout.tsx:171-438`)
- **Idempotency Management (`topup.tsx:50, 83-85, 172-174, 218`):** Maintains one UUID `key` per selected pack; resets `newKey()` on pack switch, modal close, or non-transient error (`ApiError` check) so stale `CREATED` orders never block retries.
- **Mode A — `MOCK` Gateway (`Checkout.tsx:398-409`, dev only):** Renders labeled Test Mode sheet with two buttons calling `POST /v1/payments/mock/:orderId/pay` (`{ outcome: 'success' | 'failure' }`).
- **Mode B — `RAZORPAY` on Web (`Checkout.tsx:185-266, 412-418`):**
  - Dynamically injects `https://checkout.razorpay.com/v1/checkout.js` (`12s` script load timeout).
  - Opens standard Razorpay modal with `order_id` (`providerOrderId`), theme `#F59E0B`.
  - Success handler immediately posts `{ orderId, razorpayOrderId, razorpayPaymentId, razorpaySignature }` to `POST /v1/payments/razorpay/verify`.
  - Fallback if JS SDK fails to load: opens `checkout.checkoutUrl` (`short_url` payment link).
- **Mode C — `RAZORPAY` on Mobile Native (`Checkout.tsx:299-350`):**
  - Renders full-screen modal `<WebView source={{ uri: checkout.checkoutUrl }} />`.
  - Intercepts non-HTTP schemes (`onShouldStartLoadWithRequest`, `L332-336`) via `Linking.openURL()` to launch installed UPI apps (GPay, PhonePe, Paytm, BHIM, Cred).
  - Listens for `/payment-return` WebView navigation (`L337`) AND runs a **3-second interval** (`L159`) + **`AppState` foreground resume listener** (`L160`) polling `GET /v1/me/orders/:orderId`.

---

## 4. Journey 3: Paid Tournament Registration (`TournamentActions.tsx`)

1. Student views `/tournament/[slug]` (`tournament/[slug]/index.tsx:248-283`), showing Prize Table, Funding Source, Entry Fee (in coins via `coinPrice`), and `platformFeePercent`.
2. Tapping Register calls `POST /v1/tournaments/:slug/register` (`TournamentActions.tsx:71-78`) with memoized `registrationKey`.
3. Server executes `createCoinOrder` atomically (`registrations.service.ts:162-177`); on `402 Not enough coins`, `usePurchaseError` (`Wallet.tsx:48-73`) emits `coin_shortfall` intent (`kind: 'tournament'`) and alerts with a direct **Top Up** button routing to `/wallet/topup?returnTo=/tournament/:slug`.
4. While tournament status is `REG_OPEN` and `payments.policy.allowStudentCancelPaidEntry` is true, registered badge exposes inline **Cancel** (`POST /v1/tournaments/:slug/cancel`, `L80-84`) which triggers full automatic coin refund.

---

## 5. Post-Purchase Receipts (`/orders` & `/orders/[id]`)

- `orders/index.tsx:40-54`: Lists all `OrderDto`s, automatically formatting `amountPaise` as Coins when `o.provider === 'COINS'` and as ₹ Rupees when `'MOCK'` or `'RAZORPAY'`.
- `orders/[id].tsx:43-92`: Shows status badge, item, discount/coupon, `receiptNo`, `providerPaymentId`, refund history rows, native `Share.share` receipt exporter, and **Need help?** shortcut to `/support/new?category=PAYMENT&orderId=...`.

---

## 6. Related Documents

- [ORDERS-AND-CHECKOUT.md](../business/ORDERS-AND-CHECKOUT.md)
- [PAYMENT-ARCHITECTURE.md](../business/PAYMENT-ARCHITECTURE.md)
- [WALLET-JOURNEYS.md](./WALLET-JOURNEYS.md)
