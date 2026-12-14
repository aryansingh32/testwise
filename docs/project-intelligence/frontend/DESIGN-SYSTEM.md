# Student App Design System (`apps/mobile`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Complete line-by-line documentation of colors, dual-theme system (`light` vs `arena`), typography scale, Devanagari font & leading adjustments, spacing/radii tokens, touch target minimums, motion curves, reduced-motion hooks, and global browser CSS rules across `src/theme/*` and core primitives in `src/components/`.

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/theme/tokens.ts` | 109 | 1–109 |
| `apps/mobile/src/theme/web.ts` | 33 | 1–33 |
| `apps/mobile/src/components/ui.tsx` | 378 | 1–378 |
| `apps/mobile/src/components/Motion.tsx` | 92 | 1–92 |
| `apps/mobile/src/components/Depth.tsx` | 62 | 1–62 |
| `apps/mobile/src/components/CoinIcon.tsx` | 114 | 1–114 |
| `apps/mobile/src/app/+html.tsx` | 35 | 1–35 |

---

## 2. Color Palette & Dual-Theme Architecture (`theme/tokens.ts`)

### 2.1 Base Palette (`tokens.ts:5-14`)
- `amber`: `#F59E0B`, `amberDark`: `#D97706`
- `green`: `#10B981`, `blue`: `#3B82F6`, `violet`: `#8B5CF6`, `red`: `#EF4444`
- `ink`: `#1F2937`, `white`: `#FFFFFF`

### 2.2 Semantic Color Tokens (`tokens.ts:17-29`)
- `action`: `#F59E0B` (`actionForeground`: `#1F2937`, `actionText`: `#92400E`)
- `focus`: `#B45309`, `successText`: `#047857`, `dangerText`: `#B91C1C`
- `coin`: `#F59E0B`, `victory`: `#10B981`, `defeat`: `#EF4444`, `ranking`: `#8B5CF6`, `pending`: `#D97706`
- `ringColors` (`tokens.ts:109`, used on `<Avatar>`): `['#F97316', '#EC4899', '#8B5CF6', '#FACC15', '#22D3EE']`

### 2.3 Light vs. Dark Arena Themes (`tokens.ts:48-80`)

| Token | `light` Theme (Home, Store, Tests, Wallet, Profile, Settings) | `arena` Theme (Onboarding, Arena, Contests, Duels, Results, Gate) |
| :--- | :--- | :--- |
| `bg` | `#FFFFFF` | `#050A1A` |
| `surface` | `#FFFFFF` | `#0F1B3D` |
| `surfaceAlt` | `#F6F7F9` | `#16244D` |
| `border` | `#E5E7EB` | `rgba(255,255,255,0.08)` |
| `text` | `#1F2937` (`palette.ink`) | `#FFFFFF` |
| `textMuted` / `textFaint` | `#6B7280` | `rgba(255,255,255,0.65)` |
| `primary` / `primaryText` | `#F59E0B` / `#1F2937` | `#F59E0B` / `#1F2937` |
| `success` / `info` / `danger` | `#10B981` / `#3B82F6` / `#EF4444` | `#34D399` / `#60A5FA` / `#F87171` |
| `gradient` | `['#FFFFFF', '#FFFFFF']` | `['#0B1530', '#050A1A']` |

*(Note: `<Screen theme={arena}>` wraps content in `<LinearGradient colors={theme.gradient}>`, whereas `light` renders a solid `<SafeAreaView>` at `ui.tsx:84-97`.)*

---

## 3. Typography, Fonts & Accessibility Metrics

### 3.1 Font Families (`tokens.ts:85-93`, `_layout.tsx:192-200`, `ui.tsx:27-34`)
- **Latin (`en`):** `PlusJakartaSans_{400Regular, 500Medium, 600SemiBold, 700Bold, 800ExtraBold}`
- **Devanagari (`hi`):** `NotoSansDevanagari_400Regular` (for `regular` & `medium`) and `NotoSansDevanagari_700Bold` (for `semibold`, `bold`, `extrabold`) — loaded in `_layout.tsx:198-199`.
- **Hindi Line-Height Boost (`ui.tsx:52-53`):** When `i18n.language === 'hi'`, `AppText` enforces `leading = Math.max(1.6, baseLeading)` to prevent matra/ascender clipping.
- **Prose & Numeric Roles (`ui.tsx:50-63`):**
  - `variant="page" | "section"` automatically sets `accessibilityRole="header"` and `flexShrink: 1`.
  - `prose={true}` clamps line length via `maxWidth: 640` and sets `data-prose="true"` on web (`text-wrap: pretty; overflow-wrap: anywhere` in `web.ts:14`).
  - `numeric={true}` or `variant="metric"` enables `fontVariant: ['tabular-nums']`.

### 3.2 Type Scale (`tokens.ts:96-104`)

| Variant | Size (px) | Weight | Base Leading | Notes |
| :--- | ---: | :--- | ---: | :--- |
| `page` | `28` | `extrabold` | `1.25` | Page headings |
| `section` | `18` | `bold` | `1.35` | Section titles |
| `card` | `16` | `bold` | `1.40` | Card headings |
| `body` | `16` | `regular` | `1.55` | Default prose/copy |
| `label` | `13` | `semibold` | `1.40` | UI control labels |
| `caption` | `12` | `regular` | `1.50` | Secondary metadata |
| `metric` | `24` | `extrabold` | `1.25` | Tabular figures |

---

## 4. Radii, Spacing & Touch Discipline

- **Radii (`tokens.ts:82`):** `sm: 10`, `md: 16`, `lg: 24`, `xl: 32`, `pill: 999`
- **Spacing (`tokens.ts:83`):** `xs: 4`, `sm: 8`, `md: 12`, `lg: 16`, `xl: 20`, `xxl: 28`
- **Touch Target Floor (`ui.tsx:24, 134, 249, 371`, `Header.tsx:73`):** `MIN_TOUCH_TARGET = 48` enforced on `Button`, `Chip`, `Input` (`minHeight: 52`), `Header` back button (`48x48`), and `SectionHeader` action button.

---

## 5. Motion, Depth & Web CSS Rules (`Motion.tsx`, `Depth.tsx`, `web.ts`)

- **Motion Constants (`Motion.tsx:5-11`):**
  - `feedback: 140ms`, `change: 200ms`, `reveal: 280ms`, `ease: Easing.out(Easing.cubic)`, `distance: 6px`.
- **Reduced Motion (`Motion.tsx:16-59`):**
  - `useReducedMotion()` uses `useSyncExternalStore`, listening to `window.matchMedia('(prefers-reduced-motion: reduce)')` on web and `AccessibilityInfo.addEventListener('reduceMotionChanged')` on native (`nativeReduced` starts `false` before async resolution so animations aren't permanently paused on slow devices).
  - Respected by `<MotionCue>`, `<Reveal>`, `<AnimatedTabBar>`, `<HeroCarousel>`, `<MarketplaceBannerCarousel>`, `<ProductShelf>`, `<DiscountEventBanner>`, `<CheckoutSheet>`, `onboarding.tsx`, and `_layout.tsx` Stack transitions (`reduced ? 'none' : ...`).
- **Depth Primitives (`Depth.tsx:12-62`):** `<Reveal>` (bounded opacity `0.85 -> 1` and `<= 6px` rise), `<Glow>` (`filter: blur(48px)` on web, hidden from accessibility tree), `<Sparkle>` (decorative onboarding accent).
- **3D Coin Emblem (`CoinIcon.tsx:13-72`):** Pure React Native View/Ionicons vector coin with outer chamfered amber/gold rim borders, rotated `-35deg` specular sheen, inner embossed medallion, and dual-layered `flash` icon.
- **Global Web CSS (`theme/web.ts:2-33`, injected in `+html.tsx:30` & `WebShell.tsx:25-32`):**
  - Viewport dark background `#0B1530`, `100dvh`, `overscroll-behavior-y: none`
  - `touch-action: manipulation; user-select: none` on interactive roles
  - `input, textarea, select { font-size: 16px !important }` preventing iOS Safari focus zoom (`:9`)
  - Scroll-snap rules for `home-banner-track`, `store-banner-track`, and `store-shelf-track` (`:15-17`)
  - Hover elevation (`translateY(-2px)`, `#F59E0B` border) on `[data-store-card="true"]` and icon scale on `[data-wallet-action="true"]` inside `@media (hover: hover)` (`:18-24`)
  - Focus-visible amber outlines (`#92400E` / `#B45309`, `:28-29`) and `prefers-reduced-motion: reduce` universal override (`:30-32`).

---

## 6. Verification & Known Observations

- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**).
- **Known Observation (`ui.tsx:259` — `FE-006`):** `Avatar` accepts `uri?: string | null` renamed to `uri: _uri` and never renders an `<Image>`, always displaying initials on `#1E293B` with rank-tier border ring.

## 7. Related Documents
- [Component Inventory](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/COMPONENT-INVENTORY.md)
- [Responsive Behavior](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/RESPONSIVE-BEHAVIOR.md)
- [Localization](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/LOCALIZATION.md)
