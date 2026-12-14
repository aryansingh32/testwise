# UI/UX Audit — Student App & Admin Console (Live + Static)

- **Investigation Date**: 2026-12-11
- **Repository Branch**: `main`
- **Commit Hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status**: Dirty (`apps/admin/dist` reflects working-tree changes; `apps/mobile/dist` matches `53842ab7` HEAD)
- **Methodology**:
  - Live headless Chrome (`143.0.7499.169`) rendering of `34` pages/viewports (`320px`, `390px`, `768px`, `1280px`, `1440px`, light & dark mode) using controlled fixtures (`[CONTROLLED FIXTURE]`).
  - `impeccable detect --json apps/admin/src` static scan (`77` findings) and `impeccable detect --cdp` live browser scans.
  - Visual inspection of rendered PNG screenshots paired with source inspection (`apps/mobile/src/`, `apps/admin/src/`, `apps/mobile/DESIGN.md`, `apps/admin/DESIGN.md`).
  - Note: Per `impeccable` `audit.native.md`, `impeccable detect` was NOT run on native React Native source (`apps/mobile/src`), only via web-export browser rendering and source review. Native APK/iOS layout was not rendered on physical hardware.

---

## 1. Visual & Design System Assessment

### Student App (`apps/mobile`) — "Focused Daylight Desk & Floodlit Arena"
- **Visual Identity (`IMPLEMENTED_AND_RUNTIME_VERIFIED`)**: Clean contrast between high-luminance Daylight surfaces (`#ffffff` / `#f8fafc` on Home, Store, Exam Player, Wallet) and deep Arena navy (`#050a1a` on `/intro` and `/(tabs)/arena`) with amber primary CTAs (`#f59e0b`) and green exam submit/save actions (`#10B981`).
- **Responsive Shell (`IMPLEMENTED_AND_RUNTIME_VERIFIED`)**: `WebShell` (`apps/mobile/src/components/WebShell.tsx`) adapts cleanly from bottom 5-tab navigation at `320px–768px` (`mobile-home-390.png`) to a persistent left navigation rail + two-column content grid at `1440px` (`mobile-home-1440.png`) with `0` horizontal overflow.

### Admin Console (`apps/admin`) — "The Mission Control Ledger"
- **Visual Identity (`IMPLEMENTED_AND_RUNTIME_VERIFIED`)**: Consistent dark navy left sidebar (`#111827`/`#0f172a`), hairline-bordered crisp white cards in Light mode (`admin-dashboard-1440.png`), clean dark surfaces in Dark mode (`admin-dashboard-dark-1440.png`), tabular numerals (`tabular-nums`), and amber action hierarchy.
- **Static Design-System Drift (`impeccable detect`, `77` advisory findings)**:
  - `50` `design-system-font-size` occurrences using arbitrary `text-[10px]` / `text-[11px]` outside `DESIGN.md` type ramp (heaviest in `Proctoring.tsx` [7], `Store.tsx` [6], `Notifications.tsx` [4], `Users.tsx` [4], `MetricWidget.tsx` [3], `ThreatMap.tsx` [3]).
  - `27` `design-system-color` occurrences (17 in `index.css`, 4 in `ApiMonitoring.tsx`, 2 each in `BusinessIntelligence.tsx`, `Cms.tsx`, `Duels.tsx`).

---

## 2. Confirmed Live UI/UX & Usability Findings (`UX-001` .. `UX-008`)

### `UX-001` — P0/P1: Store Tab Mislabeled "Practice" & "Practice tests" (`IMPLEMENTED_AND_RUNTIME_VERIFIED`)
- **Evidence**: `mobile-home-390.png`, `mobile-home-1440.png`, `mobile-store-390.png`; `apps/mobile/src/app/(tabs)/_layout.tsx`, `apps/mobile/src/app/(tabs)/store.tsx`, `apps/mobile/src/i18n/en.ts`.
- **Observation**: The 4th bottom tab / desktop rail item routes to `/(tabs)/store`, displays a shopping-bag icon, yet its tab label reads **"Practice"**, and the Store screen H1 literally reads **"Practice tests"** ("Discover mocks, PYQs, and su..."). Meanwhile there is **no** actual Practice Center UI for `/v1/practice/*`, creating severe Information Architecture confusion between purchasing paid/free Test Series (`Store`) and topic/adaptive practice (`PracticeModule`).

### `UX-002` — P1: Pet Mascot Overlay Collides with Text & Primary CTA Buttons (`IMPLEMENTED_AND_RUNTIME_VERIFIED`)
- **Evidence**: `mobile-home-320.png`, `mobile-home-390.png`, `mobile-home-1440.png`, `mobile-wallet-390.png`.
- **Observation**: On `/home` (all viewports including `1440x900` desktop), the floating Pet character lands on top of `"What would you like to do today?"`. On `/wallet` (`390x844`), it covers `"Tier C: 1%"` and the `"Referral Hub"` primary button.

### `UX-003` — P1: Un-guarded `TournamentCard` & `ExamCategoryStrip` Interpolation Fallbacks (`IMPLEMENTED_AND_RUNTIME_VERIFIED`)
- **Evidence**: `mobile-arena-390.png`; earlier `mobile-store-390` run before `seriesCount` fixture fix; `apps/mobile/src/components/TournamentCard.tsx`, `ExamCategoryStrip.tsx:76`.
- **Observation**: If optional/nullable DTO properties are absent or malformed, `TournamentCard` renders raw fallback leakage (`tournament.formats.undefined`, `NaN Coins`, `undefined / 500 joined`), and `ExamCategoryStrip` renders literal `store.seriesCount` if `cat.seriesCount` is `undefined`.

### `UX-004` — P1: `Questions.tsx` Non-Defensive Property Access Crashes to ErrorBoundary (`IMPLEMENTED_AND_RUNTIME_VERIFIED`)
- **Evidence**: `admin-questions-1440.png` (prior to adding `options: []` in fixture); `apps/admin/src/pages/Questions.tsx:1578`.
- **Observation**: `q.options.some((o) => Boolean(o.imageUrl))` assumes `options` is always a non-null array; if a partial/malformed API row omits `options`, the entire `/questions` list crashes into `ErrorBoundary`.

### `UX-005` — P2: Control Label & Select Box Truncations Across Viewports (`IMPLEMENTED_AND_RUNTIME_VERIFIED`)
- **Evidence**:
  - `mobile-home-320.png`: `"Test..."` brand truncation in header; all 4 quick-action card descriptions truncate mid-word (`"Answer faster tha..."`, `"Revise question..."`).
  - `mobile-arena-390.png`: Subtitle truncates (`"Live contests and quiz battles with other studen..."`).
  - `mobile-exam-math-390.png`: Exam title truncates (`"Physics & Calcul..."`).
  - `mobile-wallet-390.png`: `"My redemp..."` truncates inside quick grid tile.
  - `admin-question-new-1440.png`: Question Type `<select>` truncates (`"MCQ — Singl"`).
  - `admin-pet-studio-1440.png`: Render size `<select>` truncates (`"Studio Reference (19..."`).

### `UX-006` — P2: Taxonomy "100% BILINGUAL" False Positive on Empty Tree (`IMPLEMENTED_AND_RUNTIME_VERIFIED`)
- **Evidence**: `admin-taxonomy-1440.png` (empty fixture check) vs populated check; `apps/admin/src/pages/Taxonomy.tsx`.
- **Observation**: When counts are `0/0`, the Bilingual Coverage bar renders a green `100% BILINGUAL` badge instead of `N/A` / `No items`.

### `UX-007` — P1: Missing Rich Content & LaTeX Rendering in Student Exam/Result/Duel UI (`IMPLEMENTED_SOURCE_VERIFIED` + `mobile-exam-math-390.png`)
- **Evidence**: `mobile-exam-math-390.png`, `apps/mobile/src/lib/math.ts`, `exam/[attemptId].tsx`, `ReviewItem.tsx`, `duels/play.tsx` vs `apps/admin/src/components/QuestionContentRenderer.tsx`.
- **Observation**: Admin uses KaTeX + structured `ContentBlock` rendering (tables, callouts, multi-block solutions, passages), whereas Mobile Student App still uses plain-text regex Unicode substitution (`formatMath`), cannot render v5 `contentBlocks`/`solutionBlocks`/`solutionDetails`/tables/passages, and `duels/play.tsx` lacks `resolveMediaUrl()` for relative `/uploads/` images.

### `UX-008` — P2: Sub-24px & High Density Controls in `QuestionEditor` (`IMPLEMENTED_AND_RUNTIME_VERIFIED`)
- **Evidence**: `admin-question-new-1440` DOM scan (`smallTargets44=14`, `smallTargets24=9`).
- **Observation**: Dense block controls and inline editor micro-buttons need minimum `24×24px` (ideally `32–44px` on admin web) targets.

---

## 3. Positive UX Highlights
- **Zero Horizontal Overflow** even at `320px` small mobile (`mobile-home-320.png`) and `390px` mobile admin (`admin-dashboard-390.png`).
- **Strong Empty/Zero-State Messaging**: Admin `QuestionAnalytics`, `BusinessIntelligence`, `Proctoring`, and `Import` clearly communicate empty telemetry/orders instead of displaying misleading placeholder numbers (honoring `DESIGN.md`).
- **Live Student Preview in `QuestionEditor`**: Real-time EN / HI / Both side-by-side preview (`admin-question-new-1440.png`) prevents authoring blind spots.
- **High-Clarity Mission Control Dashboard**: Action-oriented "Needs your attention" queue directly deep-links operators to pending items.

---

## Related Documents
- [SCREENSHOT-INDEX.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/SCREENSHOT-INDEX.md)
- [ACCESSIBILITY-AUDIT.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/ACCESSIBILITY-AUDIT.md)
- [DESIGN-SYSTEM.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/DESIGN-SYSTEM.md)
- [FRONTEND-OVERVIEW.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/FRONTEND-OVERVIEW.md)
