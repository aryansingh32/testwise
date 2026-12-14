# Student App Responsive Behavior & Platform Adaptation (`apps/mobile`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Exhaustive analysis of window-size breakpoints, responsive grid layouts, `WebShell` column framing, safe-area inset handling, web CSS overrides, keyboard avoidance, reduced-motion behavior, and Pet floating companion viewport clearances across `apps/mobile/src/`.

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/components/WebShell.tsx` | 46 | 1–46 |
| `apps/mobile/src/components/AnimatedTabBar.tsx` | 154 | 1–154 |
| `apps/mobile/src/app/(tabs)/_layout.tsx` | 58 | 1–58 |
| `apps/mobile/src/app/(tabs)/home.tsx` | 952 | 697–703 (plus layout sweep) |
| `apps/mobile/src/app/(tabs)/store.tsx` | 912 | 102–103, 207–210, 728–758 |
| `apps/mobile/src/app/wallet/rewards.tsx` | 108 | 22–23, 64–75 |
| `apps/mobile/src/app/duels/play.tsx` | 426 | 52–53, 275, 284, 415–418 |
| `apps/mobile/src/app/exam/[attemptId].tsx` | 849 | 238, 653 |
| `apps/mobile/src/theme/web.ts` | 33 | 1–33 |
| `apps/mobile/src/components/ui.tsx` | 378 | 70–98 |
| `apps/mobile/src/pet/position.ts` | 278 | 26, 53–54, 120 (from sweep) |

---

## 2. Window Size Classes & Breakpoint System (`components/WebShell.tsx`)

- **Web Root Frame (`WebShell.tsx:6, 23-46`):**
  - On `Platform.OS !== 'web'`, renders children unadorned.
  - On `Platform.OS === 'web'`, centers content in a vertical column (`maxWidth: 1180`, `WEB_MAX_WIDTH`) on `#EEF2F7` backdrop, adding left/right `1px #E2E8F0` hairlines when viewport `width > 1180` (`:36, 45`).
  - `useAppWidth()` (`:18-21`) clamps width to `Math.min(width, 1180)` on web so downstream card/carousel math respects the centered column instead of full browser width.
- **Window Class Hook (`useWindowClass`, `WebShell.tsx:8-16`):**
  - `'compact'`: `width < 768`
  - `'medium'`: `768 <= width < 1024`
  - `'expanded'`: `width >= 1024`

---

## 3. Adaptive Navigation & Grid Rules Across Routes

| Breakpoint | Surfaces Adapted | Exact Behavior & Source Citation |
| :--- | :--- | :--- |
| `< 375px` / `< 405px` | `MarketplaceHeader.tsx:57` | Enables `tightHeader` (`!wideLayout && (windowWidth < 375 \|\| (hasSaved && windowWidth < 405))`), tightening header spacing. |
| `< 400px` | `(tabs)/home.tsx:698` | Sets `tight = true` to compact header spacing/actions on narrow phones. |
| `< 480px` vs `>= 480px` | `(tabs)/home.tsx:379`, `wallet/rewards.tsx:23` | Home Exam Grid shifts from `3` columns (`33.333%`) to `4` columns (`25%`); Rewards Grid shifts from `1` column to `2` columns (`>= 480`) and `3` columns (`>= 768`). |
| `< 768px` vs `>= 768px` | `(tabs)/_layout.tsx:26,39-41`, `AnimatedTabBar.tsx:34,87-96` | Switches Tabs from `bottom` animated pill bar (`height: 64`) to `112px` `left` vertical rail. |
| `< 768px` vs `>= 768px` | `duels/play.tsx:53,275,284` | Question ScrollView widens `maxWidth: 680 -> 960`; option cards switch from 1-col vertical stack to 2-column grid (`width: '48.8%'`, `:418`). |
| `< 768px` vs `>= 768px` | `exam/[attemptId].tsx:238,653` | Exam question player widens `maxWidth: 760 -> 880`. |
| `< 768px` vs `>= 768px` | `PetProvider.tsx` & `pet/position.ts` | Bottom clearance drops from `56/80px` (above mobile tab bar) to `12/20px` when rail active; left margin increases to `120px` when left rail (`width >= 768 && TAB_RAIL_ROUTES`) is shown; compact `<PetHelpButton>` shows text label automatically at `width >= 768`. |
| `768–1023` (`medium`) vs `>= 1024` (`expanded`) | `(tabs)/store.tsx:207-210, 728-758`, `ProductShelf.tsx:108-174`, `ExamCategoryStrip.tsx:36`, `FilterBottomSheet.tsx:125,133` | Side padding `16 -> 24`; Store catalog grid `1 -> 2 -> 3` columns (`LIST_GRID` vs `list` toggle); `DEAL_GRID` shelves `1 -> 2` cols (`wideLayout`), `GRID_2COL` shelves `1 -> 2` cols (`medium\|\|wide`), `ExamCategoryStrip` tiles `6 -> 8`; `MarketplaceBannerCarousel` switches to `68%` split slide preview; desktop left/right arrow buttons appear on carousels & discount shelves; `FilterBottomSheet` shifts from bottom sheet to centered desktop modal (`maxWidth: 640`). |

---

## 4. Per-Screen Max-Width Container Hierarchy

Every scrollable screen constrains line length cleanly on tablets/desktop:
- `420–480px`: `intro` body/actions (`420`/`520`), `(auth)/phone` & `AuthForm` (`480`), `onboarding` celebration modal (`440`), `AlertHost` (`440`), `exam/[attemptId]` notice/exit dialogs (`420`).
- `560–640px`: `onboarding` content (`560`), `notification-settings` (`560`), `orders/[id]` (`560`), `privacy` (`560`), `settings` (`560`), `support/new` (`560`), `Checkout` sheet (`560`), `wallet/guide` (`640`), `exam/check` (`640`), `FilterBottomSheet` (`640`), `ExamCategoryStrip` modal (`620`), `AppText` prose (`640`).
- `760–960px`: `mistakes` (`760`), `notifications` (`760`), `result/[attemptId]` (`760`), `analysis` (`760`), `support/index` & `[id]` (`760`), `tournament/[slug]/results` (`760`), `(tabs)/tests` (`800`), `wallet/index`, `topup`, `rewards`, `referral` (`880`), `tournament/[slug]/index` (`960` body / `920` footer).
- `1100–1180px`: `(tabs)/arena`, `DuelHub`, `CoinDuels` (`1100`), `(tabs)/store` (`min(appWidth, 1180) - sidePadding * 2`), `WebShell` (`1180`).

---

## 5. Safe Areas, Native vs. Web Media, Keyboard & Accessibility

- **Foldable/Landscape Safe Areas (`ui.tsx:70-98`):** `<Screen>` automatically merges `['left', 'right']` into `edges` (`Array.from(new Set([...edges, 'left', 'right']))`) so notched phones in landscape or split-screen tablets never clip content horizontally.
- **Sticky Footer Bottom Padding (`exam/check`, `exam/[attemptId]`, `tournament/[slug]`, `wallet/topup`, `duels/play`, `Checkout`):** Applies `insets.bottom` plus `12–40px` breathing room; `store.tsx:483` adds `108px` bottom padding on native (above tab bar + Pet) vs `40px` on web.
- **Web vs Native Interactions:**
  - `Home` & `Store` carousels disable native drag/momentum listeners on `Platform.OS === 'web'` (`home.tsx:247-253`, `HeroCarousel.tsx:327-338`) and provide explicit clickable chevron arrows + `IntersectionObserver` pause when scrolled offscreen (`HeroCarousel.tsx:60`).
  - `web.ts:15-17` applies CSS `scroll-snap-type` & `scroll-snap-align` on `home-banner-track`, `store-banner-track`, and `store-shelf-track`.
  - `web.ts:18-24` scopes hover lift (`@media (hover: hover)`) to desktop pointers so touch devices don't get stuck in hover states.
  - `web.ts:9` sets `input, textarea, select { font-size: 16px !important }` to prevent iOS Safari focus auto-zoom, while `+html.tsx:16` adds `interactive-widget=resizes-content`.
  - `<KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>` wraps `AuthForm`, `phone`, `onboarding`, `wallet/reward/[id]`, `support/new`, and `support/[id]`.

---

## 6. Verification & Related Documents
- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**).
- **Related Documents:**
  - [Design System](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/DESIGN-SYSTEM.md)
  - [Navigation Architecture](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/NAVIGATION-ARCHITECTURE.md)
  - [Component Inventory](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/COMPONENT-INVENTORY.md)
