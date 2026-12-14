# Frontend Performance & Rendering Architecture — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + `docs/project-intelligence/` artifacts)

---

## 1. Scope & Investigation Methodology

This document inspects client-side bundle sizing, math rendering pipelines, polling intervals, list virtualization, and re-render behavior across both frontends:
1. **Mobile + Expo Web Client (`apps/mobile/`):** `home.tsx`, `store.tsx`, `exam/[attemptId].tsx`, `duels/play.tsx`, `lib/math.ts`, `lib/api.ts`, `lib/telemetry.ts`.
2. **Admin Vite React SPA (`apps/admin/`):** Production Vite build output (`docs/project-intelligence/evidence/test-logs/builds.log`), `MathText.tsx`, `QuestionContentRenderer.tsx`, `ApiMonitoring.tsx`, `SecurityDashboard.tsx`.

---

## 2. Source Files Inspected

| Source File | Total Lines | Inspected Range | Purpose |
|---|---:|---|---|
| `docs/project-intelligence/evidence/test-logs/builds.log` | 243 | 1–243 (full) | Real Vite production build chunk/font metrics & exit codes |
| `apps/admin/src/components/MathText.tsx` | 470 | 1–100, 390–470 | KaTeX `renderToString` + `Element.setHTML`/React fallback + `useMemo` |
| `apps/admin/src/components/QuestionContentRenderer.tsx` | 1158 | 1–100, 601–1158 | Rich block/table/callout/lightbox `<dialog>` question renderer |
| `apps/admin/src/pages/ApiMonitoring.tsx` | 1076 | 1–100, 140–230 | 7 React Query monitoring polls (10s / 30s / 60s) |
| `apps/admin/src/pages/SecurityDashboard.tsx` | 1595 | 1–100, 160–270 | Multi-tab security console & 30s `/live` polling |
| `apps/mobile/src/lib/math.ts` | 42 | 1–42 (full) | Regex-to-Unicode LaTeX formatter (`formatMath`) |
| `apps/mobile/src/app/(tabs)/home.tsx` | 952 | 690–845 | 30s `/v1/home` poll, `FlatList` banners vs outer `ScrollView` |
| `apps/mobile/src/app/(tabs)/store.tsx` | 912 | 1–45, 230–315, 655–785 | Unvirtualized `<ScrollView>` rendering `browseItems.map()` (`PAGE_LIMIT = 12`) |
| `apps/mobile/src/app/duels/play.tsx` | 426 | 1–100 (plus `grep` 280–295) | 250ms countdown clock state (`setInterval`) + inline `formatMath` |
| `apps/mobile/src/app/exam/[attemptId].tsx` | 849 | 1–849 (full) | Exam runtime, horizontal question strip `ScrollView`, autosave & `formatMath` |
| `apps/mobile/src/lib/telemetry.ts` | 780 | 1–780 (full) | Client-side event queue & periodic flush |
| `apps/mobile/src/lib/api.ts` | 351 | 1–351 (full) | Single-flight bearer refresh, bounded retries honoring `Retry-After` |

---

## 3. Actual Implementation Description

| Area | Architecture & Measured Behavior | Status | Confidence |
|---|---|---|---|
| **Admin SPA Bundle & Code Splitting** | Vite splits routes into lazy chunks (`builds.log:200-237`), leaving two chunks above Vite's 500 kB threshold (`index-BbEGGH6f.js` **767.83 kB** / 176.71 kB gzip, `LiveProctorVideo-BVdrxfFv.js` **613.82 kB** / 163.99 kB gzip) plus `MathText-Bu5ZofRx.js` (**268.92 kB**) & ~60 KaTeX font files (`woff2`/`woff`/`ttf`). Built in `48.36s`. | `IMPLEMENTED_AND_RUNTIME_VERIFIED` | `HIGH` |
| **Admin Math Rendering (`MathText`)** | `apps/admin/src/components/MathText.tsx:71-100,451-470` memoizes `katex.renderToString(..., { trust: false, strict: 'ignore' })` per `KatexNode` and HTML sanitization per `(text, inline)` via `useMemo`, preventing repeated KaTeX parses on parent re-renders. | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| **Mobile Math Rendering (`formatMath`)** | `apps/mobile/src/lib/math.ts:1-42` transforms inline `$...$` LaTeX synchronously into Unicode superscripts/subscripts/symbols (`^2` -> `²`, `\frac` -> `⁄`) in 5 bounded loop passes. Avoids WebView/MathJax memory spikes (`0` WebViews during timed exams/duels), trading full LaTeX fidelity for near-zero render cost. | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| **Mobile Home & Store List Rendering** | `home.tsx` uses `<FlatList>` for horizontal carousels (`237,353`) inside an outer `<ScrollView>` (`772`), and polls `/v1/home` every **30s** (`707-711`). `store.tsx` uses `<ScrollView>` (`450,476`) and maps `browseItems.map(...)` directly into `<View>` (`737-758`) via `useInfiniteQuery` (`PAGE_LIMIT = 12`). | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| **Duel Play Render Cadence (`duels/play.tsx`)** | `play.tsx:87-90` ticks `setNow(Date.now())` every `250ms` at root component level while rendering `formatMath(L(q.textEn, q.textHi))` (`280,295`) without `useMemo`, re-executing regex replacements across stem + all options 4 times/second during active questions. | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| **Admin Monitoring & Security Polling** | `ApiMonitoring.tsx:164-207` fires **6 concurrent intervals** simultaneously whenever mounted (`autoRefresh=true`): `/live` every **10s**, `/latency`, `/error-rate`, `/throughput`, `/dependencies` every **30s**, `/slos` every **60s**. `SecurityDashboard.tsx:172-176` polls `/security/live` every **30s**. | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |

---

## 4. Detailed Functionality & Bundle Telemetry (`builds.log`)

### 4.1 Verified Admin Vite Build Sizes (`docs/project-intelligence/evidence/test-logs/builds.log:26-243`)
Total transform: `2114 modules` built in `48.36s` (`ADMIN_BUILD_EXIT=0`). Key JS chunks:

| Chunk | Uncompressed Size | Gzip Size | Assessment |
|---|---:|---:|---|
| `dist/assets/index-BbEGGH6f.js` | **767.83 kB** | 176.71 kB | Core app entry exceeds 500 kB Vite limit (`PERF-007`) |
| `dist/assets/LiveProctorVideo-BVdrxfFv.js` | **613.82 kB** | 163.99 kB | LiveKit client SDK isolated to async route chunk (`good split`, still >500 kB) |
| `dist/assets/index-UqAbzBn6.js` | 317.88 kB | 101.65 kB | Secondary shared vendor chunk |
| `dist/assets/MathText-Bu5ZofRx.js` | **268.92 kB** | 80.72 kB | KaTeX core renderer + styles |
| `dist/assets/PetStudio-Co6boAAX.js` | 184.47 kB | 44.48 kB | Admin pet asset editor |
| `dist/assets/QuestionEditor-CwfNt3Qx.js` | 112.33 kB | 27.17 kB | Heavy editor route |
| Remaining route pages (`Proctoring`, `Questions`, `Store`, etc.) | 6.21–79.27 kB | 2.58–24.53 kB | Clean per-route chunking |

- **Caddy Delivery (`deploy/oracle/Caddyfile:4,58-61`):** Admin static files are served directly from Caddy `/srv/admin` with `encode zstd gzip`, `Cache-Control: "no-cache"` on `/index.html`, and immutable content-hashed assets under `/assets/*` (plus `@missingfile` 404 protection for stale script hashes).
- **Web Proctoring External Overhead:** On mobile-web (`apps/mobile/src/lib/proctor/webMedia.ts:11-23`), loading MediaPipe BlazeFace fetches `@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs`, WASM runtime, and `blaze_face_short_range.tflite` (~230 KB + WASM) at preflight from external CDNs rather than local bundle cache.

### 4.2 Mobile Client Rendering & Network Patterns
- **Home Polling (`apps/mobile/src/app/(tabs)/home.tsx:707-711`):** `useQuery({ queryKey: ['home'], queryFn: () => api('/v1/home'), refetchInterval: 30_000 })` triggers full Home aggregation every 30s per foregrounded Home tab across all active students (`PERF-003`).
- **Store Virtualization Gap (`apps/mobile/src/app/(tabs)/store.tsx:728-778`):** `browseItems` accumulates 12 cards per `"Load More"` click inside `ScrollView`, instantiating all `SeriesCard` trees simultaneously rather than virtualizing with `FlatList` / `FlashList` (`PERF-007`). Notice `numColumns` multi-column responsiveness (`styles.catalogGrid`) drove the choice of flex-wrap inside `<ScrollView>`.
- **Exam Player Strip (`apps/mobile/src/app/exam/[attemptId].tsx:642-653`):** Renders all question palette pills inside a horizontal `ScrollView` (`questions.map(...)`) and the active single question inside a vertical `ScrollView` (`1` active question at a time, bounding per-render DOM nodes to O(options) rather than O(paper.length)). Autosave batches answers cleanly rather than hitting the API on every tap, and `api.ts` honors `Retry-After` headers and deduplicates concurrent 401 token refreshes (`mobile-test-api.log: 20/20 passed`).
- **Duel Countdown Re-renders (`apps/mobile/src/app/duels/play.tsx:87-90,280,295`):** Updating `now` every `250ms` in the parent `DuelPlay` component re-renders the entire tree 4x/sec during live duels, re-running `formatMath(...)` on question text and option labels each tick unless memoized.

---

## 5. Edge Cases & Known Limitations

- **Unmeasured Mobile Runtime Bundle / Hermes Profile:** Exact Expo APK/IPA JS bundle size and Hermes startup/FPS metrics were not executed in this workspace; measurements above cover verified React render code + Admin Vite `builds.log`.
- **Admin Monitoring Request Amplification (`ApiMonitoring.tsx`):** Every open browser tab on `/monitoring` sends ~13 queries/minute (`6` for `/live` + `2 * 4` for 30s metrics + `1` for `/slos`) hitting heavy `RequestLog` percentile/groupBy SQL (`PERF-006`). Keeping `ApiMonitoring` open across multiple admin tabs magnifies DB load directly.

---

## 6. Related Documents

- [PERFORMANCE-OVERVIEW.md](./PERFORMANCE-OVERVIEW.md)
- [BACKEND-PERFORMANCE.md](./BACKEND-PERFORMANCE.md)
- [QUESTION-BANK-SCALABILITY.md](./QUESTION-BANK-SCALABILITY.md)
- [MEASURED-BENCHMARKS.md](./MEASURED-BENCHMARKS.md)
