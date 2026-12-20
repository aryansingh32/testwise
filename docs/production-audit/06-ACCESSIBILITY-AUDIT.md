# 06 — Accessibility Audit (WCAG 2.2 AA & Devanagari Readiness)

**Audit Date:** 2026-12-20  
**Standard:** WCAG 2.2 Level AA  
**Scope:** `apps/mobile` Student Web & Native (50 route files, 57 live browser checks across `320px`–`1920px`, design tokens `apps/mobile/src/theme/tokens.ts`, `ui.tsx`, `web.ts`, `+html.tsx`), plus Admin Console cross-references (`05-UI-UX-VISUAL-AUDIT.md`).  
**Mode:** Read-only audit + mathematical WCAG relative-luminance contrast calculations.

---

## Executive Summary

The Student App establishes solid accessibility foundations: `AppText` supports dynamic Devanagari font switching with **expanded `line-height >= 1.6` for Hindi** (`ui.tsx:50`), `GLOBAL_CSS` honors `prefers-reduced-motion: reduce` and `forced-colors: active` (`web.ts:34-36`), `Input` wires `aria-invalid`, `aria-describedby`, and `aria-live="polite"` error messages (`ui.tsx:188-199`), and `AnimatedTabBar` exposes `role="tablist"`, `role="tab"`, and `aria-selected` (`AnimatedTabBar.tsx:96,126`).

However, **critical WCAG 2.2 AA failures remain**:
- **Severe contrast failure (`2.54–2.78:1`) on `/intro`** secondary CTA (`intro.tsx:152` omits `theme={arena}`), plus **4 additional sub-4.5:1 / sub-3.0:1 text & icon pairings**.
- **Unlabeled search `<TextInput>` on `/mistakes`** (`mistakes.tsx:348`).
- **Tiny (`< 24px`) touch targets on `/home`, `/login`, `/register`** (WCAG 2.2 **SC 2.5.8** failure!) and **dozens of sub-44px targets** across `/store` (25–29), `/home` (12), `/exams/ssc-cgl` (9), `/tests` (4), `/profile` (3), and `/series/*` (3).
- **Heading hierarchy breaks** (`4` `<h1>` elements on `/intro`, `0` `<h1>` on `/join`, `/duels/bookings`, `/+not-found`, loading `/store`, and 503 `/home`).
- **Floating Twi mascot (`zIndex: 80`) obscures focused/interactive elements** (WCAG 2.2 **SC 2.4.11** risk).
- **Hardcoded `<html lang="en">`** (`+html.tsx:11`) never updates to `lang="hi"` when the user toggles Hindi.

### Finding Counts

| Severity | Count | IDs |
|---|---|---|
| **P0** (Critical) | 0 | — |
| **P1** (High) | 3 | `A11Y-001`, `A11Y-003`, `A11Y-005` |
| **P2** (Medium) | 5 | `A11Y-002`, `A11Y-004`, `A11Y-006`, `A11Y-007`, `A11Y-009` |
| **P3** (Low) | 1 | `A11Y-008` |
| **Total** | **9** | |

---

## Computed WCAG Contrast Matrix (Verified Relative Luminance)

| Foreground / Background Pair | Source | Ratio | WCAG 2.2 AA |
|---|---|---|---|
| `ghost` button on `#0B1530` (top of Arena gradient) — `#92400E` / `#0B1530` | `intro.tsx:152` + `ui.tsx:128` | **2.54:1** | **FAIL** (text < 4.5:1) |
| `ghost` button on `#050A1A` (Arena bg) — `#92400E` / `#050A1A` | `intro.tsx:152` + `ui.tsx:128` | **2.78:1** | **FAIL** (text < 4.5:1) |
| Placeholder / inactive tab tint — `#9CA3AF` / `#FFFFFF` | `series/[slug].tsx:492`, `_layout.tsx:35` | **2.54:1** | **FAIL** (text < 4.5:1) |
| Wallet transaction credit green — `#10B981` / `#FFFFFF` | `Wallet.tsx:148` | **2.54:1** | **FAIL** (text < 4.5:1) |
| Wallet quick action icon — `#D97706` / `#FEF3C7` | `wallet/index.tsx:160` | **2.86:1** | **FAIL** (UI icon < 3.0:1) |
| Profile destructive row — `#EF4444` / `#FFFFFF` | `profile.tsx:50` | **3.76:1** | **FAIL** (normal text < 4.5:1) |
| Disabled top-up button — `#1F2937@56%` on `#F59E0B@56%/#FFF` | `ui.tsx:144` + `wallet/topup.tsx` | **3.17:1** | Weak (exempt only while `disabled`) |
| Focus outline on Arena — `#B45309` / `#050A1A` | `web.ts:32` | **3.93:1** | Passes SC 1.4.11 (≥ 3:1), low legibility |
| Red pill text — `#450A0A` / `#EF4444` | `ui.tsx:257` | **4.29:1** | **FAIL** (small 11px text < 4.5:1) |
| Disabled coupon Apply — `#6B7280` / `#FEF3C7` | `series/[slug].tsx:502` | **4.34:1** | Borderline (disabled state) |
| Primary button — `#1F2937` / `#F59E0B` | `ui.tsx:120,125` | **6.83:1** | **PASS AA** |
| Arena `ghost` button (with `theme={arena}`) — `#E2E8F0` / `#050A1A` | `ui.tsx:128` | **16.00:1** | **PASS AAA** |
| Light `textMuted` — `#6B7280` / `#FFFFFF` | `tokens.ts:56` | **4.83:1** | **PASS AA** |
| Light `textMuted` — `#6B7280` / `#F6F7F9` | `tokens.ts:50,56` | **4.51:1** | **PASS AA** (zero headroom) |
| `actionText` — `#92400E` / `#FFFFFF` | `tokens.ts:21` | **7.09:1** | **PASS AAA** |
| `successText` — `#047857` / `#ECFDF5` | `tokens.ts:23` | **5.21:1** | **PASS AA** |
| `dangerText` — `#B91C1C` / `#FEF2F2` | `tokens.ts:24` | **5.91:1** | **PASS AA** |
| `bonusCorner` white / `#6D28D9` | `HomeWalletCard.tsx:331` | **7.10:1** | **PASS AA** (but off-system & `9px`!) |
| Profile email — `rgba(255,255,255,0.62)` / `#171A21` | `profile.tsx:139` | **7.32:1** | **PASS AAA** |
| Arena `textMuted` — `rgba(255,255,255,0.65)` / `#0F1B3D` | `tokens.ts:74` | **7.70:1** | **PASS AAA** |

---

## Detailed Findings

### `A11Y-001` [P1] — `/intro` `"I already have an account"` Ghost Button Fails Contrast (`2.54–2.78:1`)

- **WCAG Criterion:** SC 1.4.3 Contrast (Minimum) — Level AA (requires ≥ 4.5:1 for normal text).
- **Evidence:**
  - `apps/mobile/src/app/(auth)/intro.tsx:152`: `<Button title={t('intro.haveAccount')} variant="ghost" onPress={() => router.push('/login')} />` — **missing `theme={arena}`!**
  - Because `theme` defaults to `light` in `apps/mobile/src/components/ui.tsx:112`, the label renders in `semanticColor.actionText` (`#92400E`) instead of `#E2E8F0` on the `#050A1A`–`#0B1530` navy Arena gradient (`2.54:1`–`2.78:1`!).
  - Clearly visible in `docs/production-audit/screenshots/before/student-intro-390.png` — nearly invisible at the bottom of the screen.
- **Remediation:** Add `theme={arena}` to line 152 (raises contrast from **2.54:1 → 16.00:1**!). Also audit every `<Button variant="ghost">` / `<Button variant="secondary">` inside `theme={arena}` screens to verify `theme={arena}` is passed.

---

### `A11Y-002` [P2] — Secondary Text, Icon & Pill Contrast Failures

- **WCAG Criteria:** SC 1.4.3 Contrast (Minimum) & SC 1.4.11 Non-Text Contrast.
- **Evidence:**
  - `apps/mobile/src/app/series/[slug].tsx:492`: coupon input `placeholderTextColor="#9CA3AF"` on `#FFFFFF` = **2.54:1** (replace with `light.textMuted` `#6B7280` = 4.83:1).
  - `apps/mobile/src/app/(tabs)/_layout.tsx:35`: `tabBarInactiveTintColor: '#9CA3AF'` (note `AnimatedTabBar.tsx:17` overrides inactive tint with `#6B7280`, so clean up `_layout.tsx:35` for safety!).
  - `apps/mobile/src/components/Wallet.tsx:148`: `TxnRow` uses `palette.green` (`#10B981`) for positive coin amounts on `#FFFFFF` = **2.54:1** (use `semanticColor.successText` `#047857` = 5.49:1!).
  - `apps/mobile/src/app/wallet/index.tsx:160`: `Action` icon uses `palette.amberDark` (`#D97706`) on `#FEF3C7` = **2.86:1** (use `#92400E` = 6.21:1).
  - `apps/mobile/src/app/(tabs)/profile.tsx:50`: `Row` `danger` uses `palette.red` (`#EF4444`) on `#FFFFFF` = **3.76:1** (use `semanticColor.dangerText` `#B91C1C` = 6.47:1!).
  - `apps/mobile/src/components/ui.tsx:257`: `Pill` red variant uses `#450A0A` on `#EF4444` = **4.29:1** at `11px` (darken bg to `#B91C1C` with `#FFFFFF`, or tint `#FEE2E2` with `#991B1B`).
  - `apps/mobile/src/theme/web.ts:32`: `:focus-visible` uses `#B45309` outline globally — `3.93:1` on dark Arena `#050A1A`; consider `#FCD34D` (`13.8:1`!) inside dark/arena surfaces.

---

### `A11Y-003` [P1] — Unlabeled Search Input on `/mistakes` (Plus 7 Admin Routes)

- **WCAG Criteria:** SC 1.3.1 Info and Relationships & SC 4.1.2 Name, Role, Value.
- **Evidence:**
  - `apps/mobile/src/app/mistakes.tsx:348`: raw `<TextInput>` uses only `placeholder={t('notebook.searchPlaceholder')}` (`"Search notebook…"`), with **no `accessibilityLabel`, no `aria-label`, and no `<label>`**. Confirmed live: `unlabeledInputs: ["INPUT:Search notebook…"]`.
  - Admin Console cross-reference (`UX-A02`): 7 Admin routes (`/tournaments/new`, `/tournaments/:id`, `/store/series/new`, `/store/series/:id`, `/notifications`, `/announcements`, `/business`) also have unlabeled inputs/textareas/selects.
- **Remediation:** Add `accessibilityLabel={t('notebook.searchPlaceholder')}` (and `role="searchbox"` where supported) on `mistakes.tsx:348`, and verify all raw `<TextInput>` usages outside the shared `<Input>` component carry explicit labels.

---

### `A11Y-004` [P2] — Missing & Duplicate `<h1>` Heading Landmarks

- **WCAG Criteria:** SC 1.3.1 Info and Relationships & SC 2.4.6 Headings and Labels.
- **Evidence (`live-browser-audit-mobile-before.json`):**
  - `/intro`: **`h1Count: 4`** — `intro.tsx:97` brand wordmark (`accessibilityRole="header"`) + all 3 off-screen carousel slide titles (`intro.tsx:131`, `accessibilityRole="header"`) are exposed simultaneously as `<h1>` (`aria-level` defaults to 1 via React Native Web `role="heading"`!).
  - `/join?ref=TEST123`: **`h1Count: 0`** (`join.tsx:35` renders `<AppText size={28} weight="extrabold">` without `variant="page"` / `aria-level={1}`).
  - `/duels/bookings`: **`h1Count: 0`** (`duels/bookings.tsx:41` renders custom obsidian header without `accessibilityRole="header"` / `aria-level={1}`).
  - `/missing-page-check` (`+not-found.tsx`): **`h1Count: 0`** (`StateView` uses `variant="section"` → `aria-level={2}`).
  - `/store@390` (during `StoreSkeleton`): **`h1Count: 0`**.
  - `/home@390` (during `503` splash hang): **`h1Count: 0`**.
- **Remediation:** Make `intro.tsx` brand wordmark non-heading text, apply `aria-level={1}` only to the currently visible slide title (hiding inactive slides with `aria-hidden`), use `variant="page"` or `aria-level={1}` on `join.tsx` & `duels/bookings.tsx`, and keep `<h1>` mounted during `/store` skeleton loading.

---

### `A11Y-005` [P1] — Tiny Touch Targets (`< 24px`) Fail WCAG 2.2 SC 2.5.8

- **WCAG Criterion:** SC 2.5.8 Target Size (Minimum) — Level AA (`>= 24×24px` CSS box or sufficient spacing).
- **Evidence (`live-browser-audit-mobile-before.json`):**
  - `/home` at **all 5 widths** (`320`, `768`, `1024`, `1440`, `1920` px): **`tinyTargets: 3`**.
  - `/login@390`: **`tinyTargets: 1`** — likely `AuthForm.tsx:159` `"Create an account"` inline `Pressable` (`hitSlop={8}` does NOT enlarge DOM layout bounding box on React Native Web!).
  - `/register@390`: **`tinyTargets: 1`** — same `AuthForm.tsx:159` `"Sign in"` link.
- **Remediation:** Replace `hitSlop`-only sizing with explicit `minHeight: 44–48`, `minWidth: 44–48`, and padding on web/native interactive controls (`AuthForm.tsx:159,179`, compact badges/icon toggles on `/home`).

---

### `A11Y-006` [P2] — Widespread Sub-44px Touch Targets Violating Project `48px` Floor

- **Design System Rule Violated:** `apps/mobile/DESIGN.md` ("Do preserve `48px` minimum hit targets").
- **Live Browser Counts (`sub44Targets`):**
  - `/store`: **25** (`320px`), **29** (`768`, `1024`, `1440`, `1920` px)
  - `/home`: **12** (all widths)
  - `/exams/ssc-cgl`: **9** (`390px`)
  - `/arena`: **1–2** (`320–1440px`), **6** (`1920px`)
  - `/tests`: **4** (`390px`)
  - `/profile`: **3** (`390px`)
  - `/series/ssc-cgl-quant-pack`: **3** (`390px`)
  - `/wallet/reward/:id`: **2** (`390px`)
  - `/wallet`: **1** (all widths)
  - `/login`, `/register`: **1** (`390px`)
- **Verified Source Hotspots:**
  - `HomeProgressionHero.tsx:395,406`: `minHeight: 32`
  - `StakeDuelView.tsx:753,821,828`: `minHeight: 32`; `:792`: `minHeight: 38`
  - `TournamentCard.tsx:482`: `minHeight: 36`; `:413`: `minHeight: 42`
  - `ExamOverviewTab.tsx:553`, `ExamCategoryStrip.tsx:156`, `ProductShelf.tsx:368`, `MarketplaceBannerCarousel.tsx:436`, `BattleLobbyStage.tsx:939`, `BattleResultView.tsx:1115`, `HeroCarousel.tsx:584`: `minHeight: 36`
  - `CompeteHeader.tsx:220,245,256,267`, `MarketplaceHeader.tsx:315,330`, `home.tsx:1108,1116`, `ExamPracticeTab.tsx:269`: `minHeight: 38`
  - `AuthForm.tsx:179`: back button `40×40`
  - `BookingReviewPanel.tsx:617`: `closeCircle` `42×42`; `:657`: `reconcileBtn` `minHeight: 42`
  - `profile.tsx:450`: `wBtn` `minHeight: 40`
  - `mistakes.tsx:772`: `clearBtn` `32×32`
- **Remediation:** Standardize interactive controls to `minHeight: MIN_TOUCH_TARGET` (`48px`, or `44px` minimum inside dense toolbars on desktop) across shared components first (`Header`, `MarketplaceHeader`, `CompeteHeader`, `HomeWalletCard`, `AuthForm`, `BookingReviewPanel`).

---

### `A11Y-007` [P2] — Floating Twi Mascot Can Obscure Focused Elements (SC 2.4.11)

- **WCAG Criterion:** SC 2.4.11 Focus Not Obscured (Minimum) — WCAG 2.2 Level AA.
- **Evidence:** `PetProvider.tsx:4335` (`zIndex: 80`) floats over `"View all series ›"` (`student-exams_ssc_cgl-390.png`), `"Tier C: 1%"` (`student-wallet-390.png`), and the sticky `"Choose a pack"` bar (`student-wallet_topup-390.png`). When tabbing via keyboard, focused links/buttons near the bottom-right corner can fall behind the mascot or bubble.
- **Remediation:** Coordinate overlay docking with sticky bars and auto-reposition/fade when a keyboard-focused control intersects the mascot bounding box.

---

### `A11Y-008` [P3] — Loading Progress & Pull-Snap Motion Gaps

- **Evidence:**
  - `StoreSkeleton` (`store.tsx:83-96`) has no `accessibilityRole="progressbar"` or `accessibilityState={{ busy: true }}` / label announcing `"Loading store…"`.
  - `duels/stake/[id].tsx:396-403` triggers `Animated.spring(detailPullY, ...)` on touch end without guarding `reducedMotion` (unlike `detailScrollY`).
- **Positive note:** `GLOBAL_CSS` enforces `@media (prefers-reduced-motion: reduce)` (`web.ts:34-36`), and `Motion.tsx`, `Depth.tsx`, `AnimatedTabBar.tsx`, `intro.tsx`, and `BookingReviewPanel.tsx` all honor `useReducedMotion()`.

---

### `A11Y-009` [P2] — `<html lang="en">` Never Updates to `"hi"` in Hindi Mode

- **WCAG Criterion:** SC 3.1.1 Language of Page — Level A.
- **Evidence:** `apps/mobile/src/app/+html.tsx:11` hardcodes `<html lang="en">`. Neither `SessionProvider` nor `WebShell` updates `document.documentElement.lang` when the student switches to Hindi (`HI`).
- **Impact:** Screen readers pronounce Devanagari Hindi text with an English synthesizer, making it unintelligible.
- **Remediation:** Add a `useEffect` in `SessionProvider` / `WebShell` setting `document.documentElement.lang = language === 'HI' ? 'hi' : 'en'` on web.
- **Positive note (Devanagari typography):** `apps/mobile/src/components/ui.tsx:31,50` cleanly swaps to `NotoSansDevanagari_400Regular` / `NotoSansDevanagari_700Bold` and enforces `line-height >= 1.6` for Hindi matras — prevent regressions here by also verifying `mistakes.tsx`'s raw `<TextInput>` and `duels/stake/[id].tsx` inline English fallbacks (`FE-011`).

---

## WCAG 2.2 AA Principle Summary

| Principle | Status | Key Gaps |
|---|---|---|
| **1. Perceivable** | **FAIL** | `A11Y-001` (`2.54:1` CTA), `A11Y-002` (secondary pairs), `A11Y-004` (`h1` landmarks), `A11Y-009` (`lang`) |
| **2. Operable** | **FAIL** | `A11Y-005` (`tinyTargets` < 24px), `A11Y-006` (`sub44Targets`), `A11Y-007` (Twi focus obscuration) |
| **3. Understandable** | **PARTIAL** | `FE-011` mixed EN/HI copy, `FE-010` misleading `"Try again"` on 404, `FE-009` wrong referral copy |
| **4. Robust** | **PARTIAL** | `A11Y-003` unlabeled `/mistakes` search input, `A11Y-008` unannounced `StoreSkeleton` |
