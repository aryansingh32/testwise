# Student App Component Inventory (`apps/mobile/src/components` & Pet Integration Boundary)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Exhaustive component catalog covering all **29** files in `apps/mobile/src/components/` (`22` root files + `7` files under `components/store/`), plus the Pet Companion student-page integration boundary in `src/pet/`. Every component export, prop interface, API/navigation behavior, and verification status is traced directly from source code.

### Source Files Inspected

| Group | Files | LOC | Inspected Line Ranges |
| :--- | :--- | ---: | :--- |
| UI & Layout Core | `ui.tsx` (378), `Header.tsx` (74), `AnimatedTabBar.tsx` (154), `WebShell.tsx` (46), `Motion.tsx` (92), `Depth.tsx` (62) | 806 | 100% |
| Auth & Commerce | `AuthForm.tsx` (183), `Checkout.tsx` (460), `SeriesCard.tsx` (851), `TestCard.tsx` (77), `ReviewItem.tsx` (81) | 1,652 | 100% |
| Home & Wallet | `HeroCarousel.tsx` (603), `PushPrompt.tsx` (39), `Wallet.tsx` (181), `WalletStrip.tsx` (327), `CoinIcon.tsx` (114), `CoinTools.tsx` (139), `RewardsCard.tsx` (234) | 1,637 | 100% |
| Arena, Contests & Duels | `TournamentCard.tsx` (134), `TournamentActions.tsx` (142), `DuelHub.tsx` (163), `CoinDuels.tsx` (184) | 623 | 100% |
| Store Marketplace (`components/store/*`) | `MarketplaceHeader.tsx` (447), `MarketplaceBannerCarousel.tsx` (460), `DiscountEventBanner.tsx` (510), `ExamCategoryStrip.tsx` (251), `ProductShelf.tsx` (401), `FilterBottomSheet.tsx` (374), `scrollUtils.ts` (32) | 2,475 | 100% |
| Pet Boundary (`src/pet/*`) | `PetProvider.tsx`, `PetBubble.tsx`, `intelligence.ts`, `anchors.tsx`, `intent.ts`, `PetPreview.tsx`, `position.ts` | Boundary | Integration hooks, anchors, intents & nav handlers |

---

## 2. Core UI, Layout & Motion Primitives (6 Files)

| Component / File | Exports (`file:line`) | Key Props & Behavior | Consumers | Status |
| :--- | :--- | :--- | :--- | :--- |
| `ui.tsx` | `useFont` (`:27`), `AppText` (`:36`), `Screen` (`:70`), `Button` (`:102`), `Input` (`:152`), `Card` (`:184`), `Chip` (`:198`), `Pill` (`:231`), `SectionHeader` (`:242`), `Avatar` (`:259`), `StateView` (`:278`), `ErrorState` (`:313`), `Loading` (`:328`), `MIN_TOUCH_TARGET` (`:24`), `light`, `arena` | Theme-aware primitives, `MIN_TOUCH_TARGET=48`, Devanagari leading `>=1.6`, tabular-nums, `Button` 5 variants (`primary`, `dark`, `secondary`, `ghost`, `light`). **Defect:** `Avatar` ignores `uri: _uri` (`FE-006`). | App-wide (`40+` files) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `Header.tsx` | `Header` (`:13`), `DetailState` (`:51`) | Back button (`router.canGoBack() ? back() : replace(fallback)`), `<PetAnchor>` title (`petAnchorId` or `${petPageKeyFromRoute}.overview`), `right` slot; `DetailState` unifies loading/error screen wrappers. | Pushed routes (`wallet/*`, `orders/*`, `support/*`, `tournament/*`, `settings`, `privacy`, `notifications`, `analysis`, `mistakes`, `result`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `AnimatedTabBar.tsx` | `AnimatedTabBar` (`:29`) | Switches between bottom tab bar (`width < 768`) and `112px` left vertical rail (`width >= 768`); cross-fades light/dark plates for `arena`; hides `href === null` tabs; mounts `nav.bar` & `nav.*` Pet anchors. | `(tabs)/_layout.tsx:33` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `WebShell.tsx` | `WEB_MAX_WIDTH=1180` (`:6`), `WindowClass` (`:8`), `useWindowClass` (`:11`), `useAppWidth` (`:18`), `WebShell` (`:23`) | Injects `GLOBAL_CSS` on web, constrains web app inside centered `1180px` shell on `#EEF2F7` backdrop; exposes responsive breakpoints (`>=768`, `>=1024`). | `_layout.tsx`, `home.tsx`, `store.tsx`, `DiscountEventBanner.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `Motion.tsx` | `motion` (`:5`), `useReducedMotion` (`:57`), `MotionCue` (`:62`) | `useSyncExternalStore` reduced-motion detector; opacity/translateY highlight cue (`140/200/280ms`). | `_layout.tsx`, `AnimatedTabBar`, `Checkout`, `RewardsCard`, `duels/play`, `tournament/results`, `alert.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `Depth.tsx` | `Reveal` (`:12`), `Glow` (`:43`), `Sparkle` (`:56`), `useReducedMotion` (`:9`) | Staged fade/rise (`delay <= 45ms`), web blurred ambient glow, decorative sparkles (`aria-hidden`). | `onboarding.tsx`, `(auth)/intro.tsx`, `(tabs)/home.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |

---

## 3. Auth, Store, Series & Exam Review Components (12 Files)

| Component / File | Exports (`file:line`) | Key Props & Behavior | Status |
| :--- | :--- | :--- | :--- |
| `AuthForm.tsx` | `AuthForm` (`:15`) | Shared email/password login & register form, Zod validation (`loginSchema`, `registerSchema`), referral code hydration from `'pending-referral'`, Google Sign-In (`googleIdToken`, native-only), `/phone` OTP button, `mailto:` forgot-password help (`support.contact.email`), and terms/privacy links. | `(auth)/login.tsx`, `(auth)/register.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `Checkout.tsx` | `CheckoutSheet` (`:58`) | Dual payment sheet: `MOCK` simulator (`pay`/`fail`), Web Razorpay SDK script loader + verification (`POST /v1/payments/razorpay/verify`), Native `Modal` `<WebView>` intercepting UPI app schemes + `3000ms` order polling & `AppState` foreground recheck. | `series/[slug]`, `TournamentActions`, `wallet/topup` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `HeroCarousel.tsx` | `HeroCarousel` (`:49`) | Full-width hero banner slider (`7000ms` interval persisted in `home_hero_carousel_playback`), `expo-av` `<Video>` per-slide play/pause/mute, `IntersectionObserver` viewport gating on web, `<PetAnchor id="home.hero_carousel">`. | `(tabs)/home.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `PushPrompt.tsx` | `PushPrompt` (`:11`) | One-time dark push notification prompt card (`tw_push_asked`), triggers `registerForPush(true)` when OS status is `'undetermined'`. | `(tabs)/home.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `SeriesCard.tsx` | `SeriesCard` (`:84`), `SeriesCardVariant`, `SeriesCardProps` | 5 variants (`standard`, `compact`, `horizontal`, `featured`, `deal`); coin pricing, live discount event countdown chip, savings badge, bookmark heart toggle, funnel telemetry, `[data-store-card]` hover lift on web. | `store.tsx`, `ProductShelf.tsx`, `home.tsx`, `tests.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `TestCard.tsx` | `TestCard` (`:16`) | Displays test metadata, `freePreview` / attempt limit pills, last attempt score + Review link (`/result/[id]`), and Start/Resume/Retake CTA (`POST /v1/tests/:id/attempts`, intercepts `PROCTOR_CHECK_REQUIRED`). | `series/[slug].tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `ReviewItem.tsx` | `ReviewItem` (`:15`) | Expandable question review card formatting question, single `imageUrl`, options, and plain `solutionEn/Hi` with `formatMath()`. Ignores Question Bank V5 blocks (`FE-002`). | `result/[attemptId].tsx`, `mistakes.tsx` | `PARTIALLY_IMPLEMENTED` |
| `MarketplaceHeader.tsx` | `MarketplaceHeader` (`:34`) | Store search bar with recent/popular suggestions dropdown, saved bookmarks pill badge, wallet chip -> `/wallet`, filter badge trigger, `<PetHelpButton>`, back-to-marketplace button. | `(tabs)/store.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `MarketplaceBannerCarousel.tsx` | `MarketplaceBannerCarousel` (`:50`) | Responsive banner carousel (`68%` split slide on desktop `wideLayout` when multiple), arrow/dot navigation, telemetry `banner_click`. | `(tabs)/store.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `DiscountEventBanner.tsx` | `DiscountEventBanner` (`:142`), helpers (`:26-104`) | Live countdown discount event cards (`useExpiryClock`, `EventCountdownChip`, safe hex tinting, filter toggle on click). | `(tabs)/store.tsx`, `SeriesCard.tsx`, `series/[slug].tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `ExamCategoryStrip.tsx` | `ExamCategoryStrip` (`:29`) | Horizontal exam category strip (`8` desktop / `6` mobile tiles + `"View all"` Modal grid) with preferred-exam dot indicator. | `(tabs)/store.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `ProductShelf.tsx` | `ProductShelf` (`:50`) | Dynamic marketplace section renderer (`CAROUSEL`, `HORIZONTAL_LIST`, `DEAL_GRID`, `GRID_2COL`), desktop web left/right arrows via `ResizeObserver` & `scrollUtils.ts`. | `(tabs)/store.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `FilterBottomSheet.tsx` | `FilterBottomSheet` (`:73`), `StoreFilterState`, `DEFAULT_STORE_FILTERS` | Buffered draft filter modal (sort, pricing, exam, subject, testKind, difficulty, minTests, bookmarkedOnly) adapting between bottom sheet (`!wideLayout`) and centered desktop dialog (`wideLayout`). | `(tabs)/store.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `scrollUtils.ts` | `getWebScrollNode` (`:9`), `nativeHorizontalScrollTo` (`:21`) | Web RNW DOM ScrollView unwrap + `Element.prototype.scrollTo` wrapper for smooth arrow scrolling. | `ProductShelf.tsx`, `MarketplaceBannerCarousel.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |

---

## 4. Wallet, Coin, Arena, Contest & Duel Components (9 Files)

| Component / File | Exports (`file:line`) | Key Props & Behavior | Status |
| :--- | :--- | :--- | :--- |
| `Wallet.tsx` | `useWallet`, `useRewards`, `useCoinName`, `useCoinPrice`, `usePurchaseError`, `BalanceCard`, `TxnRow`, `fmtCoins`, `STATUS_COLOR` | Central wallet data hooks (`['wallet']`, `['rewards']`), `en-IN` formatter, coin price converter (`coinValuePaise`), shortfall detector (`emitPetIntent({ type: 'coin_shortfall' })` + top-up alert), dark `BalanceCard`, `TxnRow` (`REDEEM_SETTLE` shows `"Settled"` without double deduction). | `home`, `wallet/*`, `series/[slug]`, `TournamentActions`, `CoinDuels`, `orders/*`, `store` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `WalletStrip.tsx` | `WalletStrip` (`:23`) | Compact daylight Home summary card showing available balance + rupee equivalent, `purchased / earned / on hold` columns, Wallet pill button, and Top-Up / Rewards / Referral action dock. | `(tabs)/home.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `CoinIcon.tsx` | `CoinIcon` (`:13`) | Layered 3D vector gold coin icon (`size` scaled rim & lightning crest). | `Wallet.tsx`, `WalletStrip.tsx`, `CoinDuels.tsx`, `CoinTools.tsx`, `SeriesCard.tsx`, `topup`, `rewards`, `reward/[id]`, `referral` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `CoinTools.tsx` | `useCoinRate` (`:14`), `NextGoal` (`:24`), `CoinConverter` (`:52`), `EarnWays` (`:96`) | Nearest reward progress card (`NextGoal` -> `/wallet/rewards`), interactive coin-to-rupee calculator (`CoinConverter` — *Note: defined & exported in `CoinTools.tsx` but currently NOT imported by any route!*), and config-driven earning guide (`EarnWays`). | `wallet/index.tsx` (`NextGoal`, `EarnWays`), `wallet/guide.tsx` (`EarnWays`); `CoinConverter` (`PRESENT_BUT_UNREACHABLE`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `RewardsCard.tsx` | `RewardsCard` (`:19`) | Daily check-in (`POST /v1/me/coin-rewards/daily/claim`), 7-day cycle streak, XP level bar; collapses to slim claimed strip in `compact` Home mode. | `(tabs)/home.tsx` (`compact`), `wallet/index.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `TournamentCard.tsx` | `useTournamentClock` (`:18`), `TournamentCard` (`:45`) | Live countdown hook invalidating 5 tournament/home queries every `3s` on expiry (`:35-41`); dark gradient contest card navigating to `/tournament/[slug]`. | `(tabs)/home.tsx`, `(tabs)/arena.tsx`, `tournament/[slug]/index.tsx`, `TournamentActions.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `TournamentActions.tsx` | `TournamentActions` (`:21`) | Stateful sticky footer for `/tournament/[slug]`: queries `['tournament-me', slug]`, renders status/ineligibility badge, cancel link, dynamic priority primary CTA (`register`, `start`, `viewResults`, countdown), `PROCTOR_CHECK_REQUIRED` redirect, and `<CheckoutSheet>`. | `tournament/[slug]/index.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `DuelHub.tsx` | `DuelHub` (`:17`), `DuelLeagues` (`:110`) | Casual ELO duels hub (rating card, exam selector chips, Find Match, Create Challenge, Join Code, recent history) and global Leagues tier/leaderboard view. | `(tabs)/arena.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `CoinDuels.tsx` | `CoinDuels` (`:112`) | Escrow-backed coin duel lobby polling `/v1/duels/paid` every `8s`, enforces earned-coin-only hint for minors/missing-DOB, joins/resumes rooms into `/duels/play?paid=1...`, emits `coin_shortfall` Pet intent when balance insufficient. | `(tabs)/arena.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |

---

## 5. Pet Companion Student Integration Boundary (`src/pet/`)

Without duplicating Pet's internal engine architecture, student pages integrate with `src/pet/` via 5 concrete APIs:
1. **`<PetProvider>` (`_layout.tsx:214`):** Wraps `SessionStack` globally; renders floating character, speech bubble, recommendation cards (`PetBubble.tsx`), and tutorial spotlights.
2. **`usePetPage(...)`:** Called on **31** route files to declare `{ route, pageKey, subTab, viewState, scrollKey, dark, mode }`.
   - Suppressed on `(auth)/*`, `exam/check`, `exam/[attemptId]`, `duels/play` during `'question'` (`mode: 'blocked'`), and `+not-found` (`mode: 'blocked'`).
   - **Defect (`FE-006`):** `apps/mobile/src/app/(tabs)/store.tsx:226` mistakenly declares `pageKey: 'practice'` on `/store`.
3. **`<PetAnchor id="..." funnel="..." />`:** Wraps layout sections & CTAs across `34` route/component files (`AnimatedTabBar`, `HeroCarousel`, `WalletStrip`, `RewardsCard`, `DuelHub`, `CoinDuels`, `store/*`, `Header`, and pages), supplying bounding boxes for spotlight tours, telemetry `click` enrichment (`telemetry.ts:474-498`), and scroll-to targets (`anchors.tsx`).
4. **`<PetHelpButton dark? label? />`:** Header/contextual assistant trigger mounted on **24** screen/component headers (`home`, `tests`, `arena`, `profile`, `MarketplaceHeader`, `series/[slug]`, `tournament/*`, `duels/play`, `wallet/*`, `orders/*`, `support/*`, `settings`, `privacy`, `notifications`, `notification-settings`, `analysis`, `mistakes`, `result/[attemptId]`, `onboarding`, `join`).
5. **`emitPetIntent(...)` (`src/pet/intent.ts`):** Emits real-time commerce intents (`coin_shortfall` from `Wallet.tsx:59` & `CoinDuels.tsx:79`; `payment_failed` from `Checkout.tsx:118`; `payment_succeeded` from `series/[slug].tsx:183` & `topup.tsx:102`).
6. **`PetPreview` (`src/pet/PetPreview.tsx:8-34`):** Dev-only animation tester (`if (!__DEV__) return null;`) — never mounted in any route (`PRESENT_BUT_UNREACHABLE` dev utility).
7. **Low-Level Helpers (`apps/mobile/src/lib/animated.ts` & `apps/mobile/src/pet/rng.ts`):** `animated.ts` (19 lines) wraps shared `react-native-reanimated` animation helpers; `rng.ts` (33 lines) implements seeded deterministic PRNG for Pet timing/selection (`21` Pet files total).

---

## 6. Verification Status & Known Unwired Exports

- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**).
- **Unreached Export (`PRESENT_BUT_UNREACHABLE`):** `CoinConverter` exported from `apps/mobile/src/components/CoinTools.tsx:52` is never imported anywhere in `apps/mobile/src/app/` or `components/`.
- **Broken / Incomplete UI Elements:**
  - `Avatar` ignores `uri` prop (`ui.tsx:259`).
  - `store.tsx:226` passes `pageKey: 'practice'` instead of `'store'`.
  - `PetProvider.tsx:3753` navigates to `/practice?...` server hints without checking route existence (`FE-001`).

## 7. Related Documents
- [Design System](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/DESIGN-SYSTEM.md)
- [State Management](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/STATE-MANAGEMENT.md)
- [Button & Interaction Matrix](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/BUTTON-AND-INTERACTION-MATRIX.md)
