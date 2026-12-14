# Admin Page: Store & Series Editor (`StorePage`, `SeriesEditorPage`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present)
- **Route(s):** `/store` (`StorePage`), `/store/series/new`, `/store/series/:id` (`SeriesEditorPage`) ([`apps/admin/src/main.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/main.tsx))
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

## Scope & Investigation Methodology

Line-by-line inspection of all 2,036 lines of [`Store.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Store.tsx), [`AdminStoreController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/admin-ops.controller.ts#L98-L249), and all 1,721 lines of [`StoreService`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/store/store.service.ts).

## Source Files Inspected

| File | Total Lines | Inspected Ranges | Symbols Covered |
| --- | --- | --- | --- |
| [`apps/admin/src/pages/Store.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Store.tsx) | 2,036 | 1-520, 521-1040, 1041-1560, 1561-2036 | `StorePage`, `DiscountEventsTab`, `DiscountEventForm`, `CollectionForm`, `CouponForm`, `SeriesEditorPage` |
| [`apps/api/src/admin/admin-ops.controller.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/admin-ops.controller.ts) | 500 | 98-250 | `AdminStoreController` |
| [`apps/api/src/store/store.service.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/store/store.service.ts) | 1,721 | 1-500, 501-1100, 1101-1721 | `StoreService` (marketplace, browse, quote, purchase, admin series/sections/collections/discount-events) |

## Actual Implementation & Detailed Functionality

### StorePage (`/store`) — 5 Marketplace Tabs & Multi-Permission Model
`StorePage` gates features across three distinct permissions ([`Store.tsx:263-266`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Store.tsx#L263-L266)):
- **Read (`series`, `collections`, `discount-events`, `sections`):** `content.read` (`Permission.CONTENT_READ`).
- **Write (`series`, `collections`, `discount-events`, `sections`, `coupons` create/edit):** `store.write` (`Permission.STORE_WRITE`).
- **Banners (`STORE_CAROUSEL` inside Merchandising):** `cms.write` (`Permission.CMS_WRITE`) (`GET/POST/PUT/DELETE /v1/admin/cms/banners`).
- **Coupons View:** Requires `finance.read` (`Permission.FINANCE_READ`) (`GET /v1/admin/store/coupons`); UI shows permission notice when `finance.read` is absent ([`Store.tsx:540-543`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Store.tsx#L540-L543)).
- **Coin Preview Config Read:** Queries `/v1/admin/config` (`wallet.settings.coinValuePaise`) only when `can('config.read')` and Discount Events tab/modal is active, falling back to `10` paise/coin ([`Store.tsx:286-294`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Store.tsx#L286-L294)).

#### Tab 1: Test Series (`series`)
- Lists `GET /v1/admin/store/series`: swatch, `titleEn` linking to `/store/series/:id`, `featured` badge, exam & slug, `status`, rupees price & strikethrough MRP, `_count.{tests, enrollments, reviews}`.

#### Tab 2: Collections (`collections`)
- `GET/POST/PUT/DELETE /v1/admin/store/collections`.
- `CollectionForm` ([`Store.tsx:1644-1773`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Store.tsx#L1644-L1773)): Bilingual title/subtitle/badge, `slug`, `accentColor`, `layoutVariant` (`CAROUSEL | GRID_2COL | HORIZONTAL_LIST | DEAL_GRID`), `maxItems` (`1-24`), `sortOrder`, `startsAt`/`endsAt`, `active`, and `ruleType`:
  - `CURATED` (hand-pick `PUBLISHED` series), `EXAM`, `SUBJECT`, `TEST_KIND` (`PREVIOUS_YEAR | MOCK | SECTIONAL | PRACTICE`), `FREE`, `OFFERS`.
- **Runtime Consumer:** Consumed in `StoreService.marketplace` (`CUSTOM_COLLECTIONS` section) and `StoreService.browse` (`collectionSlug` filter) ([`store.service.ts:613-615,1064-1090`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/store/store.service.ts#L1064-L1090)).

#### Tab 3: Discount Events (`discount-events`)
- `GET/POST/PUT/DELETE /v1/admin/store/discount-events`.
- `DiscountEventsTab` ([`Store.tsx:579-797`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Store.tsx#L579-L797)): Auto-refreshes lifecycle clock every 30s (`ALL | Live | Scheduled | Paused | Ended`), 1-click Pause/Activate toggle, Edit, Delete.
- `DiscountEventForm` ([`Store.tsx:981-1642`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Store.tsx#L981-L1642)): Full Zod (`storeDiscountEventSchema`) + custom field validation (`validateDiscountEventDraft`):
  - Bilingual title/subtitle/badge, `slug`, `priority` (`-100..1000`), WCAG accent preset swatches + custom hex picker (`isLightHex`), optional banner artwork URL or multipart upload via `POST /v1/admin/store/series/image` (5 MB max).
  - `discountType`: `PERCENT` (`1-90%`) or `FLAT_PAISE` (`>= INR 1`).
  - `scopeType`: `ALL` paid series, `EXAM` (single exam), or `SELECTED` (hand-pick up to 200 paid series, with coin conversion preview).
  - `stackWithCoupon`, `active`, `startsAt`, `endsAt`.
- **Runtime Consumer:** `StoreService.resolveSeriesDiscount` ([`store.service.ts:286-316`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/store/store.service.ts#L286-L316)) selects the highest-priority active event (tie-breaking by lowest effective price >= 0 paise), adjusts card pricing across catalog/marketplace/detail, enforces `stackWithCoupon` in both `quote()` and `purchase()`, and lets 100%-discounted paid series clear cleanly through 0-paise coin orders ([`store.service.ts:280-283,1372-1441`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/store/store.service.ts#L1372-L1441)).

#### Tab 4: Merchandising (`merchandising`)
- **Marketplace Section Orchestration (`GET/PUT /v1/admin/store/sections`):** Reorder via up/down arrows, toggle `enabled`, edit EN/HI `title`, `subtitleEn`, `layoutVariant` (`CAROUSEL | HORIZONTAL_LIST | DEAL_GRID | GRID_2COL | EXAM_GRID | CATALOG`), and `maxItems` (`1-40`). Saves order + config via `PUT /v1/admin/store/sections`.
- **12 Orchestrated Section Keys (`DEFAULT_STORE_SECTIONS`, [`store.service.ts:101-114`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/store/store.service.ts#L101-L114)):** `STORE_PROMOS`, `SHOP_BY_EXAM`, `RECOMMENDED`, `RECENTLY_VIEWED` (note: backend enforces `CAROUSEL` layout capped at 10 items regardless of admin `layoutVariant` at [`store.service.ts:884-886`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/store/store.service.ts#L884-L886)), `BEST_OFFERS`, `WITHIN_BALANCE`, `TRENDING`, `FREE_PRACTICE`, `NEW_RELEASES`, `CUSTOM_COLLECTIONS`, `SUBJECT_PATHWAYS`, `BROWSE_ALL`.
- **Store Promotional Banners:** Reuses `BannerList` and `BannerForm` from `Cms.tsx` filtered to `placement === 'STORE_CAROUSEL'`.

#### Tab 5: Coupons (`coupons`)
- `GET /v1/admin/store/coupons` (`finance.read`), `POST /v1/admin/store/coupons` & `PUT /v1/admin/store/coupons/:id` (`store.write`).
- `CouponForm` ([`Store.tsx:1775-1815`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Store.tsx#L1775-L1815)): `code` (uppercased, min 3 chars), `appliesTo` (`ALL | SERIES | TOURNAMENT`), percentage (`1-90`) or fixed rupees (`>= 1`, converted to paise), `maxUses`, `descriptionEn`, `startsAt`, `endsAt`, `active`. Note: no delete endpoint exists; deactivation uses `active = false`.

### SeriesEditorPage (`/store/series/new`, `/store/series/:id`)
([`Store.tsx:1819-2036`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Store.tsx#L1819-L2036))
- **Form (`fieldset disabled={!writable}`):**
  - **Listing:** Bilingual title, subtitle, description, badge, `slug` (locked once `PUBLISHED` by `StoreService.update`, [`store.service.ts:1494`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/store/store.service.ts#L1494)), `examId`, `color`, `imageUrl` (paste URL or upload via `POST /v1/admin/store/series/image`), `featured` toggle, `sortOrder`.
  - **Price & Access:** `price` (rupees -> `pricePaise`, `0` = free), `mrp` (`mrpPaise`), `validityDays`.
  - **Highlights:** Up to 12 bilingual feature bullets (`features`).
  - **Tests in this Series:** Dropdown populated from `GET /v1/admin/tests?status=PUBLISHED`; ordered list with per-test `Free preview` checkbox, reorder arrows, and remove button.
- **Sidebar Actions (`writable`):**
  - **Visibility (`POST /v1/admin/store/series/:id/status`):** `Publish to Store` (`PUBLISHED` — server requires >= 1 attached `PUBLISHED` test, [`store.service.ts:1505`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/store/store.service.ts#L1505)), `Archive` (`ARCHIVED` — hides from store while preserving existing buyer enrollments), `Back to draft` (`DRAFT`).
  - **Grant Access (`POST /v1/admin/store/series/:id/grant`):** Upserts `ADMIN_GRANT` enrollment by student email + `days` (`1-3650`), writes audit log (`series.grant`), and dispatches `ACCESS_GRANTED` notification ([`store.service.ts:1517-1529`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/store/store.service.ts#L1517-L1529)).

## Edge Cases & Subtle Behaviors
- **Section Layout Override on `RECENTLY_VIEWED`:** Even if an admin sets `layoutVariant` on `RECENTLY_VIEWED` in the Merchandising tab, `StoreService.marketplace` forces `layoutVariant: 'CAROUSEL'` and caps `maxItems` at `Math.min(10, cap)` ([`store.service.ts:884-886`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/store/store.service.ts#L884-L886)).
- **`StorePage` Subtitle Editing:** `StorePage` merch section editor edits `titleEn`, `titleHi`, `subtitleEn`, `layoutVariant`, and `maxItems`, while `subtitleHi` is passed through unchanged from DB defaults (no UI input for `subtitleHi` on sections, [`Store.tsx:482-497`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Store.tsx#L482-L497)).
- **`StoreCollection` Empty Match Suppression:** `CUSTOM_COLLECTIONS` sections with 0 matching published series are omitted from student feeds automatically (`store.service.ts:1067`).

## Verification Status
- `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`).

## Related Documents
- [`pages/CMS.md`](./CMS.md)
- [`pages/TEST-EDITOR.md`](./TEST-EDITOR.md)
- [`pages/WALLET.md`](./WALLET.md)
- [`CONTENT-MANAGEMENT.md`](../CONTENT-MANAGEMENT.md)
- [`FINANCIAL-MANAGEMENT.md`](../FINANCIAL-MANAGEMENT.md)
