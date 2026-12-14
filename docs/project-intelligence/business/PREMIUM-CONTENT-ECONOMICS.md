# Premium Content Economics: Test Series Store, Merchandising & Previews

- **Title:** Test Series Economics, Dynamic Discount Events, Coupon Stacking & Entitlement Controls
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document covers the digital content catalog (`TestSeries`, `SeriesTest`, `Enrollment`), freemium gating (`freePreview` vs paid access), marketplace personalization/merchandising (`StoreSection`, `StoreCollection`), dynamic discount campaigns (`StoreDiscountEvent`), coupon stacking, and review verification economics.

### Source Files Inspected

- `apps/api/src/store/store.service.ts` (1–1,721)
- `apps/api/src/store/store-marketplace.spec.ts` (1–538)
- `apps/api/src/store/purchase-replay.spec.ts` (1–19)
- `apps/api/src/attempts/attempts.service.ts` (245–350)
- `apps/api/src/admin/admin-ops.controller.ts` (1–500)
- `apps/admin/src/pages/Store.tsx` (1–2,036)
- `apps/mobile/src/app/(tabs)/store.tsx` (1–912)
- `apps/mobile/src/app/series/[slug].tsx` (1–1,221)
- `apps/mobile/src/components/SeriesCard.tsx` (1–851)

---

## 2. Digital Product Model (`TestSeries` & `Enrollment`)

### 2.1 Fixed-Validity Bundles (`schema.prisma:1369-1403, 1559-1575`)
- **Pricing Units:** Stored in PostgreSQL as integer paise (`pricePaise >= 0`, optional `mrpPaise`), with validity (`validityDays`: `1–3650`, default `365`). There are **no** auto-renewing subscriptions (`NOT_IMPLEMENTED`).
- **Checkout Settlement:** Free series (`pricePaise === 0`) enroll directly (`EnrollmentSource.FREE`); paid series (`pricePaise > 0`) strictly transact via **Wallet Coins** (`provider: 'COINS'`, `store.service.ts:1391`).
- **Access Control Gate (`AttemptsService.practiceAccess`, `attempts.service.ts:248-254`):**
  A student can start a `Test` in practice mode if **any** linked `PUBLISHED` `TestSeries` satisfies:
  - `SeriesTest.freePreview === true` (freemium sample test inside a paid series!), OR
  - `TestSeries.pricePaise === 0`, OR
  - An active `Enrollment` row exists (`revokedAt IS NULL && expiresAt > now`).
- **Practice Mode Boundary:** Standalone topic/mode practice (`practice.service.ts`) is completely free and unmonetized; paid gating exists solely at `Test` attempt start (`AttemptsService.practiceAccess`) and `Tournament` registration.

---

## 3. Merchandising & Conversion Engine (`StoreService`)

### 3.1 12 Configurable Store Sections (`StoreSection`, `enums.ts:131-145`)
`GET /v1/store/marketplace` (`store.service.ts`) orchestrates up to 12 admin-ordered storefront rails (`Store.tsx`):
- `STORE_PROMOS` (active `STORE_CAROUSEL` banners + live `StoreDiscountEvent` banners)
- `SHOP_BY_EXAM`, `RECENTLY_VIEWED` (from `SeriesView`), `RECOMMENDED` (scored by user exam match, popularity, affordability, rating), `TRENDING`, `BEST_OFFERS` (largest live discount / active coupon), `WITHIN_BALANCE` (paid series where `paiseToCoins(effectivePricePaise, coinValuePaise) <= wallet.available`), `FREE_PRACTICE` (`pricePaise === 0`), `NEW_RELEASES`, `SUBJECT_PATHWAYS`, `CUSTOM_COLLECTIONS` (`StoreCollection`: `CURATED | EXAM | SUBJECT | TEST_KIND | FREE | OFFERS`), and `BROWSE_ALL`.
- **`WITHIN_BALANCE` Conversion Section:** Explicitly filters paid series affordable with the user's current coin balance to increase wallet burn without requiring an INR top-up!

### 3.2 Dynamic Discount Events & Coupon Stacking (`store.service.ts:256-316, 1372-1388`)
1. **Priority + Best-Deal Resolution:** Active events (`active === true && startsAt <= now <= endsAt`) matching `ALL`, `EXAM`, or `SELECTED` resolve deterministically by highest `priority` DESC, breaking ties by lowest resulting `effectivePricePaise` ASC (`store-marketplace.spec.ts` tested).
2. **Coupon Stacking Control:**
   - `stackWithCoupon === false` (default): Rejects coupon codes at quote (`GET /v1/store/series/:slug/quote`) and checkout (`POST /v1/store/series/:slug/buy`) when a discount event applies (`store.service.ts:1375-1376`).
   - `stackWithCoupon === true`: Coupon applies sequentially *after* the event discount (`effectivePricePaise` -> coupon discount -> `paiseToCoins()`).
3. **Zero-Cost Safeguard (`netPaise === 0`):** Discount events clamp `effectivePricePaise >= 0`, and coupons cap `discountPaise <= effectivePricePaise` (`payments.service.ts:132`).

---

## 4. `[ILLUSTRATIVE EXAMPLE FROM VERIFIED CONFIG]` Series Pricing Scenarios

From `seed.ts:320,338` (*SSC CGL Quant Booster*, `pricePaise = 19,900`, `mrpPaise = 49,900`, `validityDays = 180`, `coinValuePaise = 10`):

| Scenario | Effective INR | Coins Charged (`paiseToCoins`) | Recognized `PLATFORM_REVENUE` |
|---|---:|---:|---:|
| **Standard Price (No Event, No Coupon)** | ₹199.00 (`19,900p`) | **1,990 Coins** | ₹199.00 (`19,900p`) |
| **With Seeded `WELCOME50` (`50%` off coupon)** | ₹99.50 (`9,950p`) | **995 Coins** | ₹99.50 (`9,950p`) |
| **Flash Event (`20%` off, `stackWithCoupon: false`)** | ₹159.20 (`15,920p`) | **1,592 Coins** *(WELCOME50 blocked)* | ₹159.20 (`15,920p`) |
| **Flash Event (`20%` off, `stackWithCoupon: true`) + `WELCOME50`** | `15,920p - round(15,920 * 0.5) = 7,960p` (₹79.60) | **796 Coins** | ₹79.60 (`7,960p`) |
| **Odd-Paise Discount (`FLAT_PAISE`: `-₹99.05` off = `9,995p`)** | ₹99.95 -> **rounds up to `1,000` Coins** (`10,000p`) | **1,000 Coins** | **₹100.00 (`10,000p`)** (+5p rounding surplus) |

---

## 5. Reviews, Renewal & Refund Behavior

- **Verified Purchase Reviews (`SeriesReview`, `store.service.ts:1440-1495`):** Anyone who holds an `Enrollment` or submits a review gets `verifiedPurchase` flagged `true` only if an active/historical `Enrollment` exists.
- **Renewal Prevention (`store.service.ts:1384-1385`):** Purchasing a series while an existing non-revoked enrollment has `expiresAt > now` is **idempotently skipped without charging**, returning `{ enrolled: true }`. Only after `expiresAt <= now` or `revokedAt != null` can the user repurchase!
- **Refunds (`payments.service.ts:669-671`):** Full coin refund sets `Enrollment.revokedAt = now` and returns exact `purchased`/`earned` coins to the student's wallet.

---

## 6. Related Documents

- [ORDERS-AND-CHECKOUT.md](./ORDERS-AND-CHECKOUT.md)
- [PURCHASE-JOURNEYS.md](../user-flows/PURCHASE-JOURNEYS.md)
- [COIN-ECONOMY.md](./COIN-ECONOMY.md)
