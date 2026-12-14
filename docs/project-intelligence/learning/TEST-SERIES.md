# Test Series Architecture & Enrollment Lifecycle

- **Title:** Test Series Marketplace, Pricing, Discount Events, Coupons, Coin Checkout & Access Control
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`StoreService` & `AttemptsService.testCards` & mobile `store.tsx` / `series/[slug].tsx` verified in source; `AttemptsService.practiceAccess` verified via Jest `scoring`/`begin` tests)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document covers how Testwise models, prices, discounts, sells, unlocks, and reviews `TestSeries` collections (`TestSeries`, `SeriesTest`, `Enrollment`, `SeriesReview`, `SeriesBookmark`, `SeriesView`) across `apps/api` and `apps/mobile`.

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/api/prisma/schema.prisma` | 3217 | 1363–1430 |
| `apps/api/src/store/store.service.ts` | 1721 | 1–300, 1160–1460 |
| `apps/api/src/student.controller.ts` | 425 | 51–142 |
| `apps/api/src/attempts/attempts.service.ts` | 807 | 247–254, 699–729 |
| `apps/mobile/src/app/(tabs)/store.tsx` | 912 | 351–912 (1–350 verified prior) |
| `apps/mobile/src/app/series/[slug].tsx` | 1221 | 1–1221 |
| `apps/mobile/src/components/TestCard.tsx` | 77 | 1–77 |

---

## 2. Actual Implementation Description

1. **Schema & Structure (`schema.prisma:1369-1429`):**
   - `TestSeries` holds pricing (`pricePaise`, `mrpPaise`), access duration (`validityDays`, default `365`), merchandising metadata (`slug`, bilingual title/subtitle/description/badge, `features` JSON array, `status`: `DRAFT | PUBLISHED | ARCHIVED`, `featured`, `sortOrder`).
   - Joined to `Test` via `SeriesTest` (`freePreview: boolean`, `sortOrder`). Only `Test.status === 'PUBLISHED'` tests are returned to students (`store.service.ts:40, 1181`, `attempts.service.ts:702`).
   - Supports user state via `Enrollment` (`revokedAt`, `expiresAt`, `source`), `SeriesBookmark`, `SeriesView`, and `SeriesReview` (1 review per `(seriesId, userId)`).

2. **Coin-Only Purchase & Free Unlock (`store.service.ts:1355-1408`):**
   - Free series (`pricePaise === 0`) immediately upsert `Enrollment` (`source: 'FREE'`, `expiresAt: now + validityDays * 86_400_000`) under a `User FOR UPDATE` lock without creating an `Order`.
   - Paid series compute effective price after active `StoreDiscountEvent`s (`PERCENT` or `FLAT_PAISE`, highest `priority` wins, `store.service.ts:256-300`), validate non-stackable event vs coupon rules (`line 1375`), serialize via `payments.singleFlight` + `pg_advisory_xact_lock(idempotencyKey)` + `User FOR UPDATE`, and debit wallet coins via `PaymentsService.createCoinOrder` -> `PaymentsService.fulfill` (including 0-paise fulfillment when a 100% discount event/coupon reduces price to 0, `lines 280-281`).

3. **Access & Free Previews (`attempts.service.ts:248-254, 699-729`):**
   - A student can start a series test if any published `SeriesTest` linking that `testId` satisfies: `freePreview === true` **OR** active `Enrollment` (`revokedAt == null && expiresAt > now`) **OR** `series.pricePaise === 0`.
   - Note: `AttemptsService.practiceAccess()` (`line 253`) grants access to tests inside free series (`pricePaise === 0`) even without an explicit `Enrollment` row, while `SeriesDetail` (`store.service.ts:1220`) marks `enrolled = s.enrollments.length > 0 || s.pricePaise === 0`.

---

## 3. Data & Pricing Pipeline

```mermaid
flowchart LR
    List["Base Series pricePaise"] --> Event{"Active StoreDiscountEvent?"}
    Event -->|"Yes (highest priority)"| EvPrice["effectivePricePaise = max(0, apply PERCENT/FLAT_PAISE)"]
    Event -->|"No"| Base["effectivePricePaise = pricePaise"]
    EvPrice --> StackCheck{"!stackWithCoupon && coupon?"}
    StackCheck -->|"Yes"| Err["400 Promo codes cannot be combined"]
    StackCheck -->|"No"| Coupon["payments.quoteCoupon() -> finalPaise"]
    Base --> Coupon
    Coupon --> Coins["payableCoins = paiseToCoins(finalPaise, coinValuePaise)"]
    Coins --> Purchase["POST /v1/store/series/:slug/purchase (idempotent singleFlight + User FOR UPDATE)"]
```

---

## 4. Detailed Features

- **Store Marketplace & Browse (`student.controller.ts:52-99`, `store.tsx`):** Supports 12 configurable `DEFAULT_STORE_SECTIONS` (`STORE_PROMOS`, `SHOP_BY_EXAM`, `RECOMMENDED`, `RECENTLY_VIEWED`, `BEST_OFFERS`, `WITHIN_BALANCE`, `TRENDING`, `FREE_PRACTICE`, `NEW_RELEASES`, `CUSTOM_COLLECTIONS`, `SUBJECT_PATHWAYS`, `BROWSE_ALL`, `store.service.ts:101-114`), faceted search (`examId`, `subjectId`, `pricing`: `free | within_balance | discounted | sample_available`, `testKind`, `difficulty`, `minTests`, `maxCoins`, `collectionSlug`, `bookmarkedOnly`, `q`, `sort`), bookmarking, and recently-viewed tracking.
- **Quote Endpoint (`GET /v1/store/series/:slug/quote?coupon=`, `store.service.ts:1410-1442`):** Live preview of coupon + active event discount before purchase confirmation.
- **Verified Purchase Reviews (`submitReview`, `store.service.ts:1295-1353`):** Requires active/unrevoked enrollment OR >=1 attempt in a free series (`s.pricePaise === 0`); sets `verifiedPurchase: enrollment?.source === 'PURCHASE'`.

---

## 5. Edge Cases & Known Limitations

1. **Duplicate Enrollment Guard (`store.service.ts:1384-1385`):** If an active enrollment (`revokedAt == null && expiresAt > now`) already exists inside the transaction, `purchase()` returns `{ enrolled: true, checkout: null }` without debiting coins. Renewal before expiry is blocked.
2. **Test Sharing Across Series:** `practiceAccess()` (`attempts.service.ts:248-254`) checks all published `SeriesTest` rows containing `testId`, so if the same `Test` is linked in a `freePreview: true` or free series AND a paid series, the test is unlocked everywhere.
3. **Attempt Counts Per Test, Not Per Series (`attempts.service.ts:703, 710, 722`):** `testCards()` counts attempts across `(userId, testId, tournamentId: null)`, so attempts on a shared test count globally across all series containing it.

---

## 6. Related Documents

- [LEARNING-JOURNEYS.md](../user-flows/LEARNING-JOURNEYS.md)
- [MOCK-EXAMINATIONS.md](./MOCK-EXAMINATIONS.md)
- [ATTEMPT-LIFECYCLE.md](./ATTEMPT-LIFECYCLE.md)
