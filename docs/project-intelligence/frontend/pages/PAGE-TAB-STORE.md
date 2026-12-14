# Practice / Store Marketplace Tab Page (`(tabs)/store.tsx`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Documents `apps/mobile/src/app/(tabs)/store.tsx` (912 lines) and its 7 child marketplace components (`MarketplaceHeader`, `MarketplaceBannerCarousel`, `ExamCategoryStrip`, `DiscountEventBanner`, `ProductShelf`, `FilterBottomSheet`, `scrollUtils`) plus `SeriesCard.tsx` (851 lines).

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/(tabs)/store.tsx` | 912 | 1–912 |
| `apps/mobile/src/components/SeriesCard.tsx` | 851 | 1–851 |
| `apps/mobile/src/components/store/MarketplaceHeader.tsx` | 447 | 1–447 |
| `apps/mobile/src/components/store/MarketplaceBannerCarousel.tsx` | 460 | 1–460 |
| `apps/mobile/src/components/store/ExamCategoryStrip.tsx` | 251 | 1–251 |
| `apps/mobile/src/components/store/DiscountEventBanner.tsx` | 510 | 1–510 |
| `apps/mobile/src/components/store/ProductShelf.tsx` | 401 | 1–401 |
| `apps/mobile/src/components/store/FilterBottomSheet.tsx` | 374 | 1–374 |
| `apps/mobile/src/components/store/scrollUtils.ts` | 32 | 1–32 |

---

## 2. Page Identity

- **Name:** `Store` (labelled `"Practice"` / `"अभ्यास"` in `tabs.store`, `"Practice tests"` in `store.title`)
- **Route:** `/store` (query params: `examId`, `subjectId`, `pricing`, `discounted`, `testKind`, `collection`, `q`, `sort`, `browse=1`)
- **Source File:** `apps/mobile/src/app/(tabs)/store.tsx:1-912`
- **Parent Layout:** `TabsLayout` (`(tabs)/_layout.tsx:54`, hidden from tab bar when `config?.['features.flags']?.store === false`)
- **Pet Integration (`store.tsx:226-232`):** Calls `usePetPage({ route: '/store', pageKey: 'practice', subTab: isBrowsing ? 'browse' : 'marketplace', viewState: isBrowsing ? 'browse' : 'marketplace', scrollKey: 'store' })`. *Note:* Uses `pageKey: 'practice'` on `/store` (`FE-006`) while no standalone `/practice` route exists (`FE-001`).

---

## 3. Dual-Mode State Machine (`store.tsx:212-225`)

`Store` operates in two modes within a single screen:
1. **`marketplace` mode (`!isBrowsing`):** Shown when `!forceBrowse` and no query/filter/collection criteria are active (`hasActiveCriteria === false`). Queries `GET /v1/store/marketplace` (`queryKey: ['store-marketplace']`).
2. **`browse` mode (`isBrowsing === true`):** Activated whenever any search `debouncedQ`, `examId`, `subjectId`, `pricing !== 'all'`, `testKind`, `difficulty`, `minTests`, `bookmarkedOnly`, `collectionSlug`, non-default `sort`, or `forceBrowse` is true. Lazily executes `useInfiniteQuery` against `GET /v1/store/browse?...&page=N&limit=12`.

---

## 4. Complete Visual Structure (Rendering Order)

### 4.1 Loading / Initial Error Guards (`store.tsx:447-465`)
- **`marketplaceQuery.isLoading && !mp`:** Renders `<StoreSkeleton />` (4 rounded gray shimmer placeholder boxes).
- **`marketplaceQuery.error && !mp`:** Renders `<PetAnchor id="store.retry"><ErrorState /></PetAnchor>`.

### 4.2 Persistent `MarketplaceHeader` (`MarketplaceHeader.tsx:34-264`)
1. **Top Row:**
   - Left (`store.overview`): Conditional back arrow (`isBrowsing === true`, `store.back`) resetting to marketplace + `"Practice tests"` heading + summary (`"{total} series · {free} free"` or subtitle).
   - Right controls (`tightHeader` hides `+ Top up` label when `< 375px` or `< 405px` with saved chip):
     - Conditional Saved toggle pill (`bookmarkedCount > 0 || bookmarkedOnly`, `store.saved`) toggling `bookmarkedOnly`.
     - Conditional Wallet pill (`walletEnabled`, `store.wallet`) showing balance + `"+ Top up"` -> navigates to `/wallet`.
     - `<PetHelpButton label={wideLayout} />`.
2. **Search + Filter Row (`store.filters`):**
   - `TextInput` (`debounce 220ms` into `debouncedQ`, `returnKeyType="search"`, `onSubmitEditing` saves recent search up to 6 entries under `'store_recent_searches'`, inline clear `X` icon when `q.length > 0`).
   - Filters button showing active filter count badge (`activeFilterCount > 0`) -> opens `FilterBottomSheet`.
3. **Search Suggestions Card (`store.searchSuggestions`):** Shown while `searchFocused && q.trim().length < 2` if `recentSearches` or `popularQueries` exist. Includes `"Clear"` recent history button and clickable term chips.

### 4.3 `marketplace` Mode Content (`store.tsx:515-585`)
1. **`MarketplaceBannerCarousel`** (`banners` with `active === true`): Promo slide track with left/right arrows & dot indicators (`totalPages > 1`). Slide click routes to `/series/[slug]`, `/tournament/[slug]`, `/store?examId=...`, or relative/external `URL`.
2. **`ExamCategoryStrip`** (`mp.categories`): Preview strip (`8` desktop / `6` mobile) with gold preferred indicator dot; `"All N exams"` opens all-exams modal; tapping any tile sets `filters.examId` (entering browse mode).
3. **`DiscountEventBanner`** (`mp.activeDiscountEvents`, filtered live via `useExpiryClock`): Flash/percent discount event cards with live `EventCountdownChip`, non-stackable badge, desktop carousel arrows, and `"Shop sale"` CTA (`applyViewAll({ pricing: 'discounted', examId })`).
4. **Curated Shelves (`ProductShelf`, `orderedSections` excluding `SHOP_BY_EXAM` & `BROWSE_ALL`):** Supports 4 server-driven `layoutVariant` layouts:
   - `CAROUSEL`: Horizontal scrollable `SeriesCard` (`variant="featured"` for `RECOMMENDED`, else `"compact"`) with desktop prev/next arrows.
   - `HORIZONTAL_LIST`: 1 or 2-col `SeriesCard` (`variant="horizontal"`).
   - `DEAL_GRID`: 1 or 2-col `SeriesCard` (`variant="deal"`).
   - `GRID_2COL`: 1 / 2 / 3-col `SeriesCard` (`variant="standard"`).
   - Every shelf header includes optional `"See all >"` calling `applyViewAll(sec.viewAllParams)`.
5. **`Browse all test series` Footer Banner (`store-browse-all-cta`, `store.tsx:557-584`):** Amber callout setting `forceBrowse(true)`.

### 4.4 `browse` Mode Content (`store.tsx:586-777`)
1. **Horizontal Quick Filter Strip (`store.quickFilters`):** 6 toggle `Chip` controls (`Free`, `Within your balance`, `Offers & deals`, `Has free sample`, `PYQ`, `Full Mock`) + inline `"Clear Filters"` button.
2. **Results Bar (`store.browse.results`):** Match count heading + Grid (`grid-outline`) / List (`list-outline`) layout switcher.
3. **Catalog Results List / Grid (`browseItems`):**
   - Loading: `<Loading />`; Error: `<ErrorState onRetry={browseQuery.refetch} />`; Empty: `<StateView action="Clear Filters" onAction={clearAllFilters} />`.
   - Items: `SeriesCard` rendered in 1-col (`compact` or `list` mode), 2-col (`medium`), or 3-col (`expanded`) grid.
   - Pagination: Conditional `"Load more (N left)"` `Button` calling `browseQuery.fetchNextPage()`.

### 4.5 `FilterBottomSheet` Modal (`FilterBottomSheet.tsx:73-305`)
- Bottom sheet on compact/medium screens; centered `640px` modal on `wideLayout`.
- Local `draft` state (discards edits if dismissed via backdrop or `X`).
- Groups: **Sort by** (7 sorts), **Price & access** (7 pricing modes + Saved only), **Exam** (facet counts), **Subject** (facet counts), **Test type** (4 kinds), **Difficulty** (3 levels), **Test count** (`Any`, `5+`, `10+`, `20+`).
- Sticky footer: `"Clear Filters"` (disabled when at default) and `"Show results"` (appends `(totalMatching)` when unchanged).

---

## 5. Interaction Tracing & Data Mutations

- **Bookmark Toggle (`handleToggleBookmark`, `store.tsx:380-402`):** Calls `POST /v1/store/series/${slug}/bookmark`, logs funnel telemetry `bookmark_series` / `unbookmark_series`, invalidates `['store-marketplace']`, `['store-browse']`, and `['series', slug]`, and swallows non-blocking errors silently.
- **Series Card Click (`SeriesCard.tsx:161-171`):** Emits `series_card_click` funnel telemetry when active route is `/store`, then navigates to `/series/${s.slug}`.
- **Localization & Config Gaps (`FE-003`, `FE-005`):**
  - `en.ts:277-282` legacy currency keys `store.under99`, `store.price100to499`, `store.price500plus` remain unused (`LEGACY`), since Store switched to coin pricing (`useCoinPrice`).
  - `config?.['crm.copy']?.store` (`packages/shared/src/config.ts:449`) is never read by `store.tsx` (`CONFIGURED_BUT_NOT_CONSUMED`).

- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)
