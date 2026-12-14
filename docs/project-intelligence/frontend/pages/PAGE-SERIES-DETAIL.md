# Series Detail Page (`series/[slug].tsx`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Documents `apps/mobile/src/app/series/[slug].tsx` (1,221 lines) and embedded `<TestCard />` (`src/components/TestCard.tsx`, 77 lines), covering coin-denominated series unlocking, coupon quoting, non-stackable discount event gating, bookmarks, verified reviews, free sample jumps, and discovered missing i18n fallback (`errors.unknown`).

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/series/[slug].tsx` | 1,221 | 1–1221 |
| `apps/mobile/src/components/TestCard.tsx` | 77 | 1–77 |
| `apps/mobile/src/components/Wallet.tsx` | 181 | 48–81 |
| `apps/mobile/src/lib/proctor/startProctored.ts` | 11 | 1–11 |

---

## 2. Page Identity

- **Name:** `SeriesDetail`
- **Route:** `/series/[slug]`
- **Source File:** `apps/mobile/src/app/series/[slug].tsx:1-1221`
- **Parent Layout:** `SessionStack` (`_layout.tsx:176`, inside `STUDENT_ROUTES` -> requires `user?.onboarded`)
- **Entry Points:** `SeriesCard` on `/store` or `/tests?tab=series`; `ContinueCard` on `/home` (when `attemptId` absent); `BannerDto` / `HeroCarousel` / `MarketplaceBannerCarousel` with `linkType: 'SERIES'`; return from `/wallet/topup?returnTo=/series/...`.
- **Pet Integration (`series/[slug].tsx:61-62, 280-851`):** `usePetPage({ route: `/series/${slug ?? ''}`, pageKey: 'series_detail', scrollKey: 'series-detail' })`, `usePetScrollContainer('series-detail', 0)`, and anchors: `series.back`, `series.overview`, `series.bookmark`, `series.hero`, `series.discount`, `series.status`, `series.description`, `series.features`, `series.coupon`, `series.tests`, `series.test.${test.id}`, `series.reviews`, `series.reviewForm`, `series.purchase`, `series.buyButton`, `series.checkoutModal`.
- **Side Effects (`series/[slug].tsx:80-89`):** Logs `detail_view` funnel telemetry and posts `POST /v1/store/series/${slug}/view` once per loaded slug, invalidating `['store-marketplace']` on success.

---

## 3. Complete Visual Structure (Rendering Order)

### 3.1 Loading / Error State (`series/[slug].tsx:95-97`)
Renders `<DetailState title={t('store.title')} fallback="/store" ... right={<PetHelpButton />} />` while `GET /v1/store/series/${slug}` is loading or errored.

### 3.2 Fixed Header (`series/[slug].tsx:279-313`)
1. Back button (`series.back`, `48x48`, `router.canGoBack() ? back : replace('/store')`).
2. Page title (`series.overview`, `numberOfLines={1}`).
3. Right controls: `<PetHelpButton />` + Bookmark toggle button (`series.bookmark`, disabled while `bookmarkBusy`).

### 3.3 Scrollable Body (`series/[slug].tsx:315-670`)
1. **Dark Slate Hero (`series.hero`, `#1E293B`):**
   - Badges: `"Enrolled"` green pill if enrolled, Exam yellow pill if `s.exam`, star rating pill (`rating (reviewCount)`) if `reviewCount > 0`.
   - Series title (`variant="page"`, white) & metadata line (`N tests · D days access · K students enrolled`).
   - Conditional `"Try free sample (N free samples)"` button (`!s.enrolled && freeSamplesCount > 0`) -> scrolls smoothly to tests list (`jumpToTests()`).
2. **Conditional Sale Event Card (`series.discount`, `!s.enrolled && liveEvent`):**
   - Left accent bar, badge pill (`eventBadge || 'Limited time'`), discount pill (`% OFF` / `amount OFF`), live `EventCountdownChip`, event title/subtitle, before/after coin price comparison + `"Save X during this event"`, and `"Coupons do not stack"` note if `!liveEvent.stackWithCoupon`. Auto-refreshes series + store queries on countdown expiration (`useExpiryClock`).
3. **Conditional Enrollment Validity Strip (`series.status`, `s.enrolled && s.enrolledUntil`):** Green banner `"Access until {date}"`.
4. **Optional Bilingual Description (`series.description`).**
5. **Conditional Highlights Card (`series.features`, `s.features.length > 0`):** Green check list.
6. **Conditional Coupon Box (`series.coupon`, `!s.enrolled && s.pricePaise > 0`):**
   - If `liveEvent && !liveEvent.stackWithCoupon` (`couponBlockedByEvent`): displays yellow info banner `"Promo coupon codes cannot be stacked with this limited-time sale event."` and hides input/chips.
   - Else: Uppercase coupon `TextInput` + `"Apply"` button (disabled when blank), clickable `s.availableCoupons` chips, green savings line (`"You save X"`), or red `couponErr`.
   - **Defect (`FE-005`):** Non-`ApiError` coupon failures fall back to `t('errors.unknown')` (`series/[slug].tsx:160`), a missing i18n key (`en.ts`/`hi.ts` lack `errors`).
7. **Tests Inside Series (`series.tests`, `series/[slug].tsx:542-557`):**
   - Vertical stack of `<TestCard test={test} />` (`TestCard.tsx:16-73`), each displaying lock/document icon, title, question count / marks / duration, `"Free preview"` pill, attempts pill (`used/max`), last score + `"Solutions >"` link (`/result/${lastAttempt.id}`), and `"Start"` / `"Resume"` / `"Retake"` / `"No attempts left"` CTA (omitted when `test.locked`).
8. **Student Reviews Card (`series.reviews`, `series/[slug].tsx:559-668`):**
   - Summary pill when rated (`star rating (N reviews)`).
   - **Verified Reviewer Composer (`series.reviewForm`, shown only if `s.enrolled`):** 5 interactive star buttons, headline input, 3-line comment textarea, green `reviewMsg`, and `"Publish review"` button.
   - Reviews list or empty state `"No verified reviews yet..."`.

### 3.4 Sticky Purchase Footer (`!s.enrolled`, `series.purchase`, `series/[slug].tsx:672-705`)
- Left price display: `CoinIcon` + coin price (or `"Free"`), optional strikethrough base/MRP coin price, and sale badge/discount label.
- Right CTA (`series.buyButton`): `"Buy for N Coins"` or `"Unlock for free"`.

### 3.5 Modals (`series/[slug].tsx:707-877`)
1. **Coin Purchase Confirmation Modal (`confirmOpen`, `series.checkoutModal`):**
   - Itemized breakdown: MRP (strike), Original price, Sale discount / Series discount, Coupon discount, Final price / Series price, Current balance (`walletQ.data`), Balance after purchase (green if `>= 0`, red shortfall if `< 0`).
   - Shortfall warning banner when `!hasEnoughCoins`.
   - Footer actions: `"Cancel"` + either `"Confirm & pay {price}"` (calls `POST /v1/store/series/${slug}/purchase` with `idempotencyKey`) OR `"Top up"` -> closes modal and pushes `/wallet/topup?returnTo=/series/${slug}`.
2. **Unlocked Celebration Modal (`unlockedOpen`, `series-unlocked-modal`):**
   - Checkmark icon, `"Series unlocked"`, body text, and `"Start practicing"` button calling `jumpToTests()`.

---

## 4. Interaction Tracing Summary

| Control | Line | Condition | API / Socket / Nav | Error Handling |
| :--- | :--- | :--- | :--- | :--- |
| Bookmark button | `296` | `!bookmarkBusy` | `POST /v1/store/series/${slug}/bookmark`; invalidates `series`, `store-marketplace`, `store-browse` | `Alert.alert` |
| Apply coupon / chip | `498, 514` | `!couponBlockedByEvent` | `GET /v1/store/series/${slug}/quote?coupon=...` | Clears quote; `couponErr` (**broken key `errors.unknown`** on non-`ApiError`) |
| TestCard Start/Resume | `TestCard.tsx:23-36` | `!test.locked && !exhausted` | `POST /v1/tests/${id}/attempts`; invalidates `series` -> `/exam/${attemptId}` | Intercepts `PROCTOR_CHECK_REQUIRED` -> `/exam/check?kind=test&ref=${id}`; else `Alert.alert` |
| TestCard Solutions | `TestCard.tsx:58` | `!!test.lastAttempt` | `router.push('/result/' + lastAttempt.id)` | N/A |
| Publish review | `249-270, 623` | `s.enrolled` | `POST /v1/store/series/${slug}/reviews`; invalidates `series`, `store-marketplace` | `Alert.alert` |
| Buy / Unlock footer CTA | `164-196, 696` | `!s.enrolled` | If `pricePaise === 0` runs `executePurchase()` directly; if paid & insufficient coins emits `PetIntent(coin_shortfall)` + opens Confirm modal | See purchase row |
| Confirm & Pay modal CTA | `198-232, 833` | `hasEnoughCoins` | `POST /v1/store/series/${slug}/purchase { idempotencyKey, couponCode }` -> opens Unlocked modal & `refreshAll()` | `usePurchaseError`: emits `coin_shortfall` + offers Top up Alert if `"not enough coins"` |

- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)
