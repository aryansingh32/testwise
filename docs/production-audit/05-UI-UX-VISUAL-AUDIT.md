# 05 — Visual UI/UX Audit (Impeccable + UI/UX Pro Max)

**Audit Date:** 2026-12-20  
**Scope:** Both **Student Web (`apps/mobile`)** and **Admin Console (`apps/admin`)**  
**Methodology:** Impeccable (`critique`, `audit`, `polish`, `harden`) visual inspection of 18 Student + 17 Admin live screenshots (`docs/production-audit/screenshots/before/`), `impeccable-detect-admin.json` (**136** findings), `apps/mobile/DESIGN.md`, `apps/mobile/src/theme/tokens.ts`, and the **UI/UX Pro Max** pre-delivery checklist.

---

## Executive Summary

The product's **Dual-World visual direction** (`"Focused Daylight Desk & Floodlit Arena"` — warm alabaster `#FAF9F5` + obsidian `#171A21` + amber `#F59E0B` primary actions, paired with Plus Jakarta Sans + Noto Sans Devanagari and consistent Ionicons instead of emojis) is **distinctive, cohesive, and far stronger than generic template UI**.

However, **visual polish and execution defects undermine production craft** across both apps:
- **Student Web:** Floating Twi mascot collides with text/buttons on **5+** captured screens; `320px`/`390px` labels truncate harshly (`"Tes..."`, `"Top ..."`, `"Red..."`, `"My redemp..."`, `"JEE Advanc"`); unblurred translucent circles render as muddy brown discs over dark cards; an off-system purple `"+25"` corner badge uses `9px` font; `/store` shows a flat static gray skeleton with no shimmer or header; and `/intro` uses hardcoded personal avatar names + an unverified `"thousands of students"` claim.
- **Admin Console:** **3 routes crash with a React error boundary** (`/compete`, `/users`, `/settings`); **136 advisory design-system drift items** (`105` off-ramp font sizes `8px–11px`, `31` undocumented colors); bright light-mode OS scrollbars cut across the dark sidebar in both themes; Dashboard KPI grid leaves an awkward 2-card orphan row with `"Good afternoon, Super"` and ambiguous `"61 · 4"`; and `Pet Growth Studio` truncates its `<select>` label (`"Studio Reference (192p"`).

### Finding Counts

| App | P0 | P1 | P2 | P3 | Total |
|---|---|---|---|---|---|
| **Student App (`UX-001`–`UX-011`)** | 0 | 2 | 7 | 2 | **11** |
| **Admin Console (`UX-A01`–`UX-A06`)** | 1 | 1 | 4 | 0 | **6** |
| **Combined Total** | **1** | **3** | **11** | **2** | **17** |

---

## Part A — Student App Visual & UX Findings (`apps/mobile`)

### `UX-001` [P1] — Floating Twi Mascot Overlaps Critical Content & Sticky Actions Across 5+ Screens

- **Screenshots Inspected:**
  - `student-wallet-390.png`: Mascot completely covers **`"Tier C: 1%"`** pill and part of `"continue"` text on the Refer & Earn card.
  - `student-exams_ssc_cgl-390.png`: Mascot sits directly over the **`"View all series ›"`** link next to `"Mapped Test Series"`.
  - `student-series_ssc_cgl_quant_pack-390.png`: Mascot straddles the sticky checkout bar seam directly over `"Tests in this series"`.
  - `student-home-320.png`: Mascot overlaps the **`"1 Get coins"`** guide card copy.
  - `student-wallet_topup-390.png`: Mascot sits right on top of the sticky **`"Choose a pack"`** CTA bar.
- **Root Cause:** `apps/mobile/src/pet/PetProvider.tsx:4335` mounts an absolute overlay at `zIndex: 80` pinned near the bottom-right corner without reserving scroll bottom padding, detecting sticky bottom action bars, or auto-docking above headers/footers.
- **Impact:** Blocks reading, blocks clicks/taps on links and pills, and obscures WCAG focus visibility (`A11Y-007`).
- **Remediation:** Respect active sticky footer bar height (`bottomInset`), make the mascot smoothly dock/minimize to a compact corner chip during scroll or interaction, and add extra bottom safe padding inside scrollable views when the floating dock is visible.

---

### `UX-002` [P1] — Harsh Label Truncation at `320px` and `390px` Viewports

- **Screenshots Inspected:**
  - `student-home-320.png`: Brand header reads **`"Tes..."`**; compact wallet buttons read **`"Top ..."`** and **`"Red..."`** (`HomeWalletCard.tsx:118-137` forces `numberOfLines={1}` on 3 equal columns inside `320px`!).
  - `student-wallet-390.png`: 3rd quick-action tile reads **`"My redemp..."`** (`wallet/index.tsx:161` forces `numberOfLines={1}` inside `minWidth: 72`!).
  - `student-practice-390.png`: 4th exam chip clips abruptly to **`"JEE Advanc"`** at the right viewport edge with no fade hint.
- **Impact:** Truncated 3-letter words look broken and make navigation actions ambiguous for Hindi/English learners on compact Android phones (`320–360px`).
- **Remediation:** At `< 360px`, hide the `"Testwise"` wordmark or tighten header icon gaps so the full brand stays legible; allow 2-line wrapping or shorter keys (`"History"` / `"Orders"` instead of `"My redemptions"`, stacking or 2×2 grid at `320px` for wallet tiles); remove `numberOfLines={1}` where buttons have vertical room.

---

### `UX-003` [P2] — Opaque Muddy Brown Circles From Unblurred Translucent `Glow` Layers

- **Screenshots Inspected:**
  - `student-wallet-390.png`: Top-right of dark navy `BalanceCard` shows a sharp-edged dark brown circle (`apps/mobile/src/components/Wallet.tsx:177`: `balanceGlow` uses `backgroundColor: 'rgba(245,158,11,0.18)'` with **zero blur or radial gradient**).
  - `student-exams_ssc_cgl-390.png`: Top-right of dark obsidian `ExamHubHeader` shows a huge flat brown disc behind the compass and `"Follow exam"` controls (`apps/mobile/src/components/exam/ExamHubHeader.tsx:69,232`: `accentGlow` uses `accentHex + '22'` with **zero blur or radial gradient**).
  - Contrast against `apps/mobile/src/components/Depth.tsx:48`, where `Glow` applies `filter: 'blur(48px)'` on web — note even `Depth.tsx` omits radial gradient on native iOS/Android!
- **Remediation:** Replace flat translucent discs with true CSS `radial-gradient(...)` on web and `expo-linear-gradient` / `react-native-svg` `<RadialGradient>` (or remove the disc entirely on `BalanceCard`/`ExamHubHeader`) for clean atmospheric depth across web and native.

---

### `UX-004` [P2] — Off-System Purple `"+25"` Corner Badge & `9px` Font Size

- **Evidence:** `apps/mobile/src/components/home/HomeWalletCard.tsx:320-335` + line 151 (`size={9}`, `backgroundColor: '#6D28D9'`, `top: -7, right: -4`). Also `profile.tsx:464` uses violet (`#F5F3FF`/`#DDD6FE`/`#6D28D9`) on the Refer button.
- **Screenshot:** `student-home-320.png` shows a bright purple `"+25"` sticker overlapping the corner of the Refer button, competing with Amber `#F59E0B` primary identity and `DESIGN.md` palette (`violet: #8B5CF6` is reserved for **ranking**, per `tokens.ts:28`, NOT referrals!).
- **Remediation:** Re-style referral incentive badges with Amber/warm token tints (`#FEF3C7` / `#92400E` or `#171A21` obsidian), raise text size from `9px` to `>= 11px`, and position inline rather than overflowing the button corner.

---

### `UX-005` [P2] — Flat Static Gray Skeleton on `/store`

- **Screenshot:** `docs/production-audit/screenshots/before/student-store-390.png` (`textLen: 45`, `h1Count: 0` — only bottom tabs + 6 flat `#F3F4F6` rectangles!).
- **Evidence:** `apps/mobile/src/app/(tabs)/store.tsx:83-96` (`StoreSkeleton`) renders plain static `<View>` boxes with no pulse/shimmer animation, no persistent page header/`<h1>`, and no `accessibilityRole="progressbar"` / `aria-busy="true"`.
- **Remediation:** Keep `MarketplaceHeader` (`<h1>Store</h1>`) mounted during loading, add a subtle reduced-motion-safe opacity pulse/shimmer, and mark the container `accessibilityRole="progressbar"` + `accessibilityState={{ busy: true }}`.

---

### `UX-006` [P2] — Missing Scroll Affordance on Horizontal Tab & Chip Strips

- **Screenshots Inspected:** `student-exams_ssc_cgl-390.png` (4th tab white pill clipped at right edge), `student-practice-390.png` (`"JEE Advanc"` hard-cut at right edge), `student-store-1440.png` (4th recommended card `"Class"` hard-cut next to carousel edge).
- **Remediation:** Add subtle trailing gradient fade masks on scrollable horizontal strips (and chevron buttons on desktop carousels — note `store-1440` already has `‹`/`›` arrows on `Recommended for You`!).

---

### `UX-007` [P2] — Awkward Wrapped Action Buttons & Headers on Compact Viewports

- **Screenshots Inspected:**
  - `student-practice-390.png`: Both `"Revise mistakes (0)"` and `"Bookmarks & Vault"` wrap unevenly onto two lines with unbalanced vertical padding.
  - `student-mistakes-390.png`: `"Mistakes Notebook"` wraps onto two lines squeezed between the back button and `"Export PDF"` pill + PetHelpButton.
- **Remediation:** Use concise action labels (`"Revise (0)"`, `"Bookmarks"`), or stack full-width below `390px`; shorten header title to `"Mistakes"` or drop `"Export PDF"` text to an icon-labeled compact button on narrow phones (`< 400px`).

---

### `UX-008` [P2] — `pet-spotlight` Thick Amber Frame Clashes With Surface Chrome

- **Screenshots:** `student-wallet-390.png` (amber outline hugs dark navy `BalanceCard` right next to the card's own rounded corner), `student-store-1440.png` (amber outline wraps the `Store` header text + `+ Top up` edge awkwardly).
- **Root Cause:** `apps/mobile/src/pet/PetProvider.tsx:4339-4353` (`borderWidth: 2, borderColor: palette.amberDark`, `borderRadius: 16`, outside by `4px`).
- **Remediation:** Trigger spotlights only when user explicitly asks for a tour (`FE-019`), dim surrounding backdrop subtly or use an animated soft ring matching the target radius, and avoid framing raw page headers.

---

### `UX-009` [P2] — AI-Slop & Fabrication Check (`DESIGN.md` & Impeccable Floor)

- **Positive checks (PASS):**
  - Zero raw emojis used as UI icons (consistent `Ionicons` vector icon set across both web & native).
  - Strong Dual-World color discipline (`#FAF9F5`/`#FFFFFF` study surfaces vs `#050A1A`/`#171A21` competitive/arena surfaces).
  - Real `Plus Jakarta Sans` + `Noto Sans Devanagari` font pairing loaded cleanly (no default Arial/Inter slop).
- **Defects found (FAIL):**
  - Unverified scale claim on `/intro`: `"Join Test Wars with thousands of students"` (`en.ts:35`, `FE-008`).
  - Hardcoded demo names on `/intro`: `"Charmie K"`, `"Rohan D"`, `"Iram S"` (`intro.tsx:35-37`, `FE-008`).
  - Wrong referral subtitle copy on `/wallet` (`en.ts:1168`, `FE-009`).
  - Redundant CTA copy on `/series/ssc-cgl-quant-pack`: `"Try free sample (1 free sample)"` (`FE-012`).

---

### `UX-010` [P3] — Crowded Pricing Signals on Store Cards & Tiny Strikethrough MRP

- **Screenshots:** `student-store-1440.png` and `student-series_ssc_cgl_quant_pack-390.png`.
- **Details:** `"SSC CGL Quant Booster"` mixes `"60% off"` pill, `"Includes free sample test"`, `"2 tests · Medium · Free sample"`, `"1,990 Coins"`, and faint `"4,990 Coins"` strikethrough in a single compact card — `"Free sample"` appears twice!
- **Remediation:** Show `"Includes 1 free test"` once (not both orange eyebrow and green metadata dot), and increase strikethrough contrast/size slightly (`>= 12px`, `#5E6474`).

---

### `UX-011` [P3] — Cheerful Mascot Creates Tonal Mismatch on Error / 404 Screens

- **Screenshots:** `student-duels_stake_missing-390.png` (smiling waving Twi mascot on `"Something went wrong / Stake Duel category not found"`), `student-practice-390.png` (smiling Twi mascot over empty blank `Subjects` area).
- **Remediation:** Hide or switch Twi to a calm/curious idle state (or neutral help icon) on error/404 screens (`+not-found`, `DetailState` error mode).

---

## Part B — Admin Console Visual & UX Summary (`apps/admin`)

*(Grounded in `live-browser-audit-admin-before.json` [54 checks], `impeccable-detect-admin.json` [136 advisories], and screenshots `admin-dashboard-1440.png`, `admin-dashboard-dark-1440.png`, `admin-finance-1440.png`, `admin-compete-1440.png`, `admin-pet_studio-1440.png`.)*

### `UX-A01` [P0] — 3 Admin Routes Crash on Load (`TypeError`)

- **Routes Affected:** `/compete` (`1440px` & `320px`), `/users` (`1440px`), `/settings` (`1440px`).
- **Console Error:** `TypeError: Cannot read properties of undefined (reading 'default')` at:
  - `apps/admin/src/components/ProgressionBadges.tsx:28:67` (`useProgressionConfig`)
  - `apps/admin/src/components/ProgressionConfigEditor.tsx:26:66` (`normalizeProgression`)
- **Screenshot:** `docs/production-audit/screenshots/before/admin-compete-1440.png` renders `"Something went wrong on this page"`.
- **Remediation:** Guard `CONFIG_REGISTRY['progression.config']` import/key lookup with safe defaults and add an automated Playwright smoke test asserting zero error-boundary screens across all 48 Admin routes.

---

### `UX-A02` [P1] — 7 Admin Routes Have Unlabeled Form Controls

- **Evidence (`live-browser-audit-admin-before.json`):**
  - `/tournaments/new` & `/tournaments/:id`: `['INPUT:e.g. 2 or 4', 'INPUT:number']`
  - `/store/series/new` & `/store/series/:id`: `['INPUT:https://example.com/cover.jpg or /upload']`
  - `/notifications` & `/announcements`: `['TEXTAREA:riya@example.com\nkabir@example.com']`
  - `/business`: `['SELECT:select-one']`
- **Remediation:** Associate every input/textarea/select with a visible `<label htmlFor>` or explicit `aria-label`.

---

### `UX-A03` [P2] — 136 Impeccable Design-System Drift Advisories

- **Evidence (`docs/production-audit/evidence/impeccable-detect-admin.json`):**
  - `design-system-font-size`: **105 advisories** — arbitrary `text-[8px]`, `text-[9px]`, `text-[10px]`, `text-[11px]` micro-text off the `DESIGN.md` type ramp (heaviest in `NotebookConfigEditor.tsx` [16 hits, down to **`8px`**!], `MetricWidget.tsx`, `Layout.tsx`, `ThreatMap.tsx`, `StakeDuelCategoriesManager.tsx`, `ui.tsx:182`).
  - `design-system-color`: **31 advisories** — undocumented literal hexes (`#0EA5E9`, `#111827`, `#fef3c7`, `#293a55`, `#7f2936`, etc.) outside `DESIGN.md`.
- **Remediation:** Enforce a `>= 11px`/`12px` floor (eliminating `8px–10px` labels) and document intentional dark-mode surface tokens in `DESIGN.md` so drift detection stays meaningful.

---

### `UX-A04` [P2] — Bright Light-Mode Scrollbars Inside Dark Sidebar (Light & Dark Themes)

- **Screenshots:** `admin-dashboard-1440.png` and `admin-dashboard-dark-1440.png` both show a bright white/gray classic Windows-style scrollbar track directly inside the dark navy left navigation rail — jarring visual contrast.
- **Remediation:** Style sidebar scrollbar with `scrollbar-color: rgba(255,255,255,0.22) transparent; scrollbar-width: thin;` (plus `::-webkit-scrollbar` rules) and sync `color-scheme: dark` on the dark theme root.

---

### `UX-A05` [P2] — Dashboard KPI Orphan Row, Greeting Split & Ambiguous Metric

- **Screenshot:** `admin-dashboard-1440.png`
- **Issues:**
  - `"Good afternoon, Super"` splits `"Super Admin"` awkwardly on the first space.
  - 6 KPI cards laid out in a 4-column grid leave 2 orphan cards (`OPEN TOURNAMENTS`, `REVENUE`) and 2 empty slots on row 2.
  - **`"61 · 4"`** under `"TESTS & SERIES LIVE"` is harder to scan than two distinct values (`"61 tests · 4 series"`).
- **Remediation:** Display full display name (or `"Super Admin"`), use a balanced 3×2 grid (6 cards = 2 complete rows on `1440px`!), and format `"61 tests · 4 series"` clearly.

---

### `UX-A06` [P2] — `Pet Growth Studio` `<select>` Truncation, Sub-44px Controls & `/login` Favicon 404

- **Evidence:**
  - `admin-pet_studio-1440.png`: `"Render size preview"` select cuts off **`"Studio Reference (192p"`**, and 10 tabs wrap unevenly onto 2 rows.
  - `live-browser-audit-admin-before.json`: sub-44px interactive targets appear across ~40 admin routes (worst: `/store/series/:id` **123**, `/tests/:id` **92**, `/tests` **62**, `/cms` **40**, `/questions` **26**).
  - `/login` logs `404 http://127.0.0.1:5180/favicon.ico`.
- **Remediation:** Widen the preview `<select>` or shorten option label (`"192px reference"`), enable horizontal scroll or compact tab grouping on Pet Studio, add `favicon.ico` (or `<link rel="icon">`) to `apps/admin/index.html`, and raise admin button/chip hit areas on dense editors.

---

## UI/UX Pro Max Pre-Delivery Checklist

| Check | Student App | Admin Console | Evidence |
|---|---|---|---|
| No emojis as UI icons | **PASS** | **PASS** | Ionicons / Lucide SVG icons used consistently |
| Light/dark contrast ≥ 4.5:1 | **FAIL** | **PARTIAL** | `intro.tsx:152` `2.54–2.78:1`, `#9CA3AF` `2.54:1`, `TxnRow` green `2.54:1` (`06-ACCESSIBILITY-AUDIT.md`) |
| No content hidden behind fixed/floating chrome | **FAIL** | **PASS** | Twi mascot overlaps content on 5+ screens (`UX-001`) |
| Responsive at 320 / 390 / 768 / 1024 / 1440 / 1920 | **PARTIAL** | **PARTIAL** | Zero horizontal overflow, but severe label truncation at `320/390px` (`UX-002`) |
| All inputs have labels | **FAIL** | **FAIL** | `/mistakes` search (`A11Y-003`); 7 admin routes (`UX-A02`) |
| `prefers-reduced-motion` respected | **PASS** | **PARTIAL** | Global CSS + `useReducedMotion()` hook present |
| Skeleton/loading states clear & branded | **FAIL** | **PASS** | Flat static gray `/store` skeleton (`UX-005`), stuck splash on `/home` (`FE-002`) |
| Consistent type ramp & palette vs `DESIGN.md` | **PARTIAL** | **FAIL** | Purple `9px` badge (`UX-004`); 136 advisories in Admin (`UX-A03`) |
| Focus indicators visible & unobscured | **PARTIAL** | **PARTIAL** | `:focus-visible` present, but `arena` `3.93:1` + Twi overlap (`A11Y-007`) |
| Copy truthful & free of AI slop / bot leaks | **FAIL** | **PASS** (internal) | Hardcoded names, `"thousands of students"`, bot leaks (`FE-001`, `FE-008`, `FE-009`) |
