# Accessibility Audit — Student Web/Mobile & Admin Console

- **Investigation Date**: 2026-12-11
- **Repository Branch**: `main`
- **Commit Hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status**: Dirty (`apps/admin` working-tree updates compiled into `apps/admin/dist`; `apps/mobile` unmodified from `53842ab7`)
- **Methodology**:
  1. Automated headless Chrome CDP DOM/layout accessibility checks across 34 viewports (`docs/project-intelligence/evidence/runtime-traces/browser-ui-audit.json`).
  2. `impeccable detect --cdp` pixel/computed-style checks on rendered Admin views (`admin-dashboard-1440`, `admin-pet-studio-1440`, `admin-questions-1440`).
  3. Static source-code inspection against WCAG 2.1/2.2 AA and Impeccable native (`audit.native.md`) & web (`audit.md`) criteria.

---

## Executive Accessibility Summary

| Surface | Semantic Labels | Touch Targets (<44px / <24px) | Motion Sensitivity | Text Size / Contrast | Verification Scope |
|---|---|---|---|---|---|
| **Student App (`apps/mobile`)** | Good button labels (`0` unlabeled visible buttons in web render) | **Gap**: `1–4` controls `<44px` on Home/Store/Exam/Tests/Arena/Profile/Wallet (`0` `<24px`) | Implemented (`useReducedMotion()` in `Motion.tsx`) | Good high-contrast Daylight & Arena `#050a1a` tokens; minor truncation at `320px` | Web export (`apps/mobile/dist`) in headless Chrome; native VoiceOver/TalkBack untested |
| **Admin Console (`apps/admin`)** | Good `<Field>`/`<label htmlFor>` usage (`0` unlabeled visible buttons) | **Gap**: `14` `<44px` and `9` `<24px` controls on `/questions/new`; `1–3` `<44px` on most other pages (`1` `<24px` global appearance/collapse control) | `@media (prefers-reduced-motion: reduce)` CSS rule present in `index.css` | **Gap**: `15` `undersized-ui-text` (`<12px`) flags on Dashboard and `10` on Pet Studio via `impeccable detect --cdp` | Live Vite bundle (`apps/admin/dist`) in headless Chrome + `impeccable detect` |

---

## Measured Accessibility Telemetry (Headless Chromium CDP)

Source: `docs/project-intelligence/evidence/runtime-traces/browser-ui-audit.json`.

| Check ID | Viewport | Interactive Elements | Targets `<44x44px` | Targets `<24x24px` | Unlabeled Visible Buttons | `impeccable detect --cdp` |
|---|---|---|---|---|---|---|
| `mobile-intro-390` | `390x844` | Measured | `0` | `0` | `0` | Not run |
| `mobile-login-390` | `390x844` | Measured | `0` | `0` | `0` | Not run |
| `mobile-home-320` | `320x680` | Measured | `4` | `0` | `0` | Not run |
| `mobile-home-390` | `390x844` | Measured | `4` | `0` | `0` | Not run |
| `mobile-home-1440` | `1440x900` | Measured | `4` | `0` | `0` | Not run |
| `mobile-store-390` | `390x844` | Measured | `3` | `0` | `0` | Not run |
| `mobile-exam-math-390` | `390x844` | Measured | `2` | `0` | `0` | Not run |
| `mobile-wallet-390` | `390x844` | Measured | `2` | `0` | `0` | Not run |
| `mobile-tests-390` / `arena-390` / `profile-390` | `390x844` | Measured | `1` each | `0` | `0` | Not run |
| `admin-dashboard-1440` | `1440x900` | Measured | `2` | `1` | `0` | `15` (`undersized-ui-text`) |
| `admin-question-new-1440` | `1440x900` | Measured | **`14`** | **`9`** | `0` | Not run |
| `admin-taxonomy-1440` | `1440x900` | Measured | `3` | `1` | `0` | Not run |
| `admin-pet-studio-1440` | `1440x900` | Measured | `1` | `1` | `0` | `10` (`undersized-ui-text`) |
| `admin-enrichment` / `analytics` / `import` / `settings` / `security` / `business` / `proctoring` | `1440x900` / `1280x800` | Measured | `1` each | `1` each | `0` | Not run |

---

## Confirmed Accessibility Issues (`A11Y-001` .. `A11Y-006`)

### `A11Y-001` — Floating Pet Overlay Obscures Interactive Buttons & Text (`P1 Major`, `IMPLEMENTED_AND_RUNTIME_VERIFIED`)
- **Evidence**: `mobile-home-320.png`, `mobile-home-390.png`, `mobile-home-1440.png`, `mobile-wallet-390.png`; `apps/mobile/src/pet/PetProvider.tsx` & `position.ts`.
- **Observed Impact**: On initial `/home` load across `320x680`, `390x844`, and `1440x900`, the floating Pet mascot covers `"What would you like to do today?"`. On `/wallet` at `390x844`, the Pet mascot sits directly on top of the `"Tier C: 1%"` pill and `"Referral Hub"` primary CTA button, obscuring text and intercepting touch/pointer hits (WCAG 2.4.11 Focus Not Obscured / overlapping hit target).

### `A11Y-002` — QuestionEditor Touch/Click Targets Below WCAG 2.5.8 24×24px Minimum (`P1 Major`, `IMPLEMENTED_AND_RUNTIME_VERIFIED`)
- **Evidence**: `admin-question-new-1440` DOM metrics (`smallTargets44=14`, `smallTargets24=9`); `apps/admin/src/pages/QuestionEditor.tsx`.
- **Observed Impact**: Compact icon toggles, block move/delete controls, and inline chip buttons in `QuestionEditor` render below `24×24px`, violating WCAG 2.2 SC 2.5.8 (Target Size Minimum) when adjacent controls lack sufficient spacing.

### `A11Y-003` — Sub-12px Micro Typography in Admin Console (`P2 Minor`, `IMPLEMENTED_AND_RUNTIME_VERIFIED`)
- **Evidence**: `impeccable detect --cdp` reported `15` `undersized-ui-text` violations on `admin-dashboard-1440` and `10` on `admin-pet-studio-1440`. Static scan (`impeccable-admin-detect.json`) found `50` `design-system-font-size` `text-[10px]` / `text-[11px]` instances across `Proctoring.tsx`, `Store.tsx`, `Notifications.tsx`, `Users.tsx`, `MetricWidget.tsx`, `ThreatMap.tsx`, `AiQuestionGeneratorModal.tsx`, `Layout.tsx`, `Dashboard.tsx`, `ui.tsx`, etc.
- **Observed Impact**: Micro-labels, table headers, and badge captions at `10px–11px` strain readability and violate `apps/admin/DESIGN.md` type-ramp rules.

### `A11Y-004` — Student Web Sub-44px Header/Chip Hit Targets (`P2 Minor`, `IMPLEMENTED_AND_RUNTIME_VERIFIED`)
- **Evidence**: `mobile-home-*` (`small44=4`), `mobile-store-*` (`small44=3`), `mobile-exam-math-390` (`small44=2`), `mobile-wallet-390` (`small44=2`).
- **Observed Impact**: Small header/inline links and secondary pill buttons fall under the `44×44px` recommended touch target (`48px` goal in `apps/mobile/DESIGN.md`), though all passed the `>=24×24px` WCAG AA hard floor (`smallTargets24=0` across all 18 mobile views).

### `A11Y-005` — Mathematics Rendering Not Screen-Reader Semantic (`P2 Minor`, `IMPLEMENTED_SOURCE_VERIFIED`)
- **Evidence**: `apps/mobile/src/lib/math.ts:1-42`, `apps/mobile/src/app/exam/[attemptId].tsx:659-701`.
- **Observed Impact**: Mobile converts LaTeX into Unicode strings (`∫₀^π sin²(x) dx`) inside plain `<AppText>` without MathML or spoken `accessibilityLabel` equivalents, causing screen readers (TalkBack/VoiceOver) to read raw superscript/symbol characters inconsistently.

### `A11Y-006` — Keyboard Focus & Screen Reader Native Parity Unverified (`UNKNOWN`)
- **Limitation**: Tab-order keyboard traversal across all admin modals and native Android TalkBack / iOS VoiceOver focus order were not executed in this phase (`adb devices` = 0 connected devices).

---

## Positive Accessibility Findings
- **Zero horizontal overflow (`0 / 34`)** across `320px` through `1440px`.
- **Zero unlabeled visible buttons (`0 / 34`)** in web/admin DOM audits (`<Field>`, `<label>`, `aria-label` consistently applied).
- **Reduced Motion Support**: `apps/mobile/src/components/Motion.tsx` (`useReducedMotion`) and `apps/admin/src/index.css` both honor `prefers-reduced-motion` (and `PetStudio` includes a reduced-motion static pose preview).
- **Dual-Theme Contrast**: Admin Dark mode (`admin-dashboard-dark-1440.png`) and Mobile Dark Arena (`mobile-intro-390.png`, `mobile-arena-390.png`) preserve clear foreground/background separation.

---

## Related Documents
- [UI-UX-AUDIT.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/UI-UX-AUDIT.md)
- [SCREENSHOT-INDEX.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/SCREENSHOT-INDEX.md)
- [DESIGN-SYSTEM.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/DESIGN-SYSTEM.md)
