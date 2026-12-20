# 03 — Student App Frontend Audit (Functional, State, Lint & Connectivity)

**Audit Date:** 2026-12-20  
**Scope:** `apps/mobile` (`expo` / React Native Web, **50** `.tsx` route files under `apps/mobile/src/app/`), shared components (`apps/mobile/src/components/`), Pet/Twi overlay (`apps/mobile/src/pet/`), i18n (`en.ts`, `hi.ts`), API clients (`lib/api.ts`, `lib/stakeApi.ts`), and `expo lint`.  
**Live Environment:** Real Chrome headless run against Student Web (`:8180`) + NestJS API (`:4100`) + disposable `testwise_audit` PostgreSQL DB. **57 checks** across `320px`, `390px`, `768px`, `1024px`, `1440px`, and `1920px` viewports (`docs/production-audit/test-results/live-browser-audit-mobile-before.json`).  
**Mode:** Read-only audit on application code. Zero application files modified.

---

## Executive Summary

Across all 57 live browser checks, the Student Web app recorded **0 uncaught JavaScript exceptions**, **0 console errors**, **0 broken images**, **0 horizontal overflows** (even at `320px`), **0 nested card violations**, and **0 visible `"bot"` mentions in the initially rendered unauthenticated/tab routes**.

However, **functional correctness, copy compliance, lint hygiene, and cold-load resilience have critical gaps**:
- **Student-facing bot disclosure leaks** remain across English & Hindi i18n strings and 4 compete components (`StakeTeamNotice.tsx`, `BattleLobbyStage.tsx`, `SeatSelector.tsx`, `StakeRoomModal.tsx`), directly violating the zero-student-bot-mention requirement.
- **Transient `503` on `/v1/me` leaves `/home` stranded on the dark splash loader** (`student-home-390.png`, `ready: false`, `textLen: 0`).
- **`expo lint` fails with 14 errors and 76 warnings** across 7 files (`react-hooks/refs`, `react-hooks/set-state-in-effect`, `react-hooks/immutability`, `react-hooks/purity`), and `pnpm --filter @testwise/mobile test:api` crashes on build (0/20 tests executed).
- **Truthfulness / state bugs** degrade core journeys: `/profile` displays **`0 Coins`** while the wallet query is pending/unloaded (real balance is `600`), `/practice` renders a completely blank `Subjects` section, `/arena` Quiz Battle defaults to a dead-end empty warning despite 1,706 approved questions in the DB, `/wallet` shows the **wrong referral subtitle** (`onboarding` copy duplicated), and `/duels/stake/missing` presents a permanent 404 with an infinite `"Try again"` button.
- **13 of 37 mobile `390px` checks painted at FCP ≥ 2,000 ms**, peaking at **9,508 ms** on `/arena?tab=stake_duel`.

### Finding Counts

| Severity | Count | IDs |
|---|---|---|
| **P0** (Critical) | 0 | — |
| **P1** (High) | 7 | `FE-001` – `FE-007` |
| **P2** (Medium) | 9 | `FE-008` – `FE-016` |
| **P3** (Low) | 3 | `FE-017` – `FE-019` |
| **Total** | **19** | |

---

## Live Browser Baseline Summary (57 Checks)

| Metric | Result | Notes |
|---|---|---|
| Total checks | 57 | 37 at `390×844`, plus 4 core routes (`/home`, `/arena`, `/store`, `/wallet`) at `320`, `768`, `1024`, `1440`, `1920` px |
| `ready: false` | 4 | `/home@390` (`503 /v1/me`), `/arena?tab=quiz_battle@390`, `/arena?tab=stake_duel@390`, `/tournament/ssc-cgl-weekend-war@390` |
| Horizontal overflow | 0 | Clean at `320px`–`1920px` |
| Console errors / JS exceptions | 0 / 0 | Clean |
| Broken images / missing `alt` | 0 / 0 | Clean |
| Network errors (`>= 400`) | 1 | `503 http://127.0.0.1:4100/v1/me` during `/home@390` |
| FCP ≥ 2,000 ms (`390px`) | 13 / 37 | Worst: `/arena?tab=stake_duel` (`9,508 ms`), `/arena?tab=quiz_battle` (`9,004 ms`), `/arena` (`6,884 ms`) |
| Rendered `"bot"` mentions | 0 | None visible in visited non-live-match screens; **6 code sites + 6 i18n keys leak on live/team rooms** (`FE-001`) |
| Unlabeled inputs | 1 | `/mistakes` `INPUT:Search notebook…` (`A11Y-003`) |
| `h1Count !== 1` | 6 | `/intro` (4), `/join` (0), `/home@390` (0, splash), `/store@390` (0, skeleton), `/duels/bookings` (0), `/missing-page-check` (0) |

---

## Detailed Findings

### `FE-001` [P1] — Student-Facing Bot Disclosure Leakage (i18n + 4 Compete Components)

- **Policy Violated:** Master Audit Rule #2 — keep the backend/admin bot system intact, but ensure **zero mentions or indicators of `"bot"` in the student-facing frontend** (`apps/mobile`).
- **Evidence (all verified via `grep` + file reads):**
  - `apps/mobile/src/i18n/en.ts:757` — `optionalBotNotice: 'An available bot may fill an open seat after both teams meet the player minimum.'`
  - `apps/mobile/src/i18n/en.ts:766` — `shortTeamBot: 'Your team has open seats. An available bot may fill a seat at kickoff.'`
  - `apps/mobile/src/i18n/en.ts:843` — `botTag: 'Bot'`
  - `apps/mobile/src/i18n/hi.ts:759` — `optionalBotNotice: '...उपलब्ध बॉट खाली सीट भर सकता है।...'`
  - `apps/mobile/src/i18n/hi.ts:768` — `shortTeamBot: '...उपलब्ध बॉट सीट भर सकता है।...'`
  - `apps/mobile/src/i18n/hi.ts:845` — `botTag: 'बॉट'`
  - `apps/mobile/src/components/compete/StakeTeamNotice.tsx:36` — renders `coinDuels.shortTeamBot` whenever `room.fillWithBots` is true.
  - `apps/mobile/src/components/compete/BattleLobbyStage.tsx:621` — renders `(${t('coinDuels.botTag')})` next to occupied seats when `sp.isBot` is true.
  - `apps/mobile/src/components/compete/SeatSelector.tsx:60` — swaps icon from `'person-outline'` to `'hardware-chip-outline'` when `occupied.isBot` is true (visual bot tell!).
  - `apps/mobile/src/components/compete/StakeRoomModal.tsx:314-318` — renders a visible `botTag` badge (`styles.botTag`, line 924) when `seat.isBot` is true.
  - `apps/mobile/src/components/compete/StakeRoomModal.tsx:600-601` — renders `coinDuels.optionalBotNotice` when `activeRoom?.fillWithBots` is true.
  - **Related note:** `apps/mobile/src/app/duels/stake/[id].tsx:885` also checks `activeRoom.allowBots` to display `"remaining open slots may use balanced practice opponents"` — verify product/compliance stance on whether indirect opponent disclosure should also be removed or kept generic.
- **Note:** Automated live browser scans missed these because no active `fillWithBots` / `isBot` room was entered during passive route loading.
- **Remediation:** Remove all `"bot"` / `"बॉट"` copy keys from `en.ts`/`hi.ts`, replace `StakeTeamNotice.tsx:36`, `BattleLobbyStage.tsx:621`, `StakeRoomModal.tsx:314-318,600-601`, and switch `SeatSelector.tsx:60` unconditionally to `'person-outline'`. Add a CI grep guard failing on student-facing `\b(bot|bots|बॉट)\b` strings under `apps/mobile/src/{app,components,i18n,pet}/`.

---

### `FE-002` [P1] — `/home` Stuck on Dark Boot Splash When `/v1/me` Returns `503`

- **Evidence:**
  - Live browser run: `/home@390` recorded `ready: false`, `textLen: 0`, `h1Count: 0`, `networkErrors: ["503 http://127.0.0.1:4100/v1/me"]`.
  - Screenshot: `docs/production-audit/screenshots/before/student-home-390.png` shows the dark obsidian `InitialBootScreen` with `SpeederLoader` and zero text, zero error message, and zero retry button.
  - Root code: `apps/mobile/src/app/_layout.tsx:100-112` renders `<InitialBootScreen />` whenever `!ready && !initialBootDone`. If initial `/v1/me` transiently returns `503`, `SessionProvider` retries/waits without flipping `ready` to surface the existing `sessionUnavailable` recovery view (`_layout.tsx:114-137`).
- **Impact:** A brief API overload or rolling deploy leaves students staring at an indefinite blank dark animation with no retry or sign-out escape.
- **Remediation:** Ensure `SessionProvider` bounds initial `/v1/me` boot retry time and flips `ready = true` with `sessionUnavailable = true` on `503`/timeout so the student immediately sees `common.sessionUnavailable` + Retry / Sign Out.

---

### `FE-003` [P1] — 14 `expo lint` Errors (React 19 / React Compiler Rules) + 76 Warnings

- **Live Verification Command:** `pnpm --filter @testwise/mobile exec expo lint` → **90 problems (14 errors, 76 warnings)**.
- **Complete 14-Error Inventory (exact lines confirmed):**

| # | File | Line | Rule | Issue |
|---|---|---|---|---|
| 1 | `apps/mobile/src/app/(tabs)/arena.tsx` | 587 | `react-hooks/refs` | `stakeControllerRef.current = stakeController` assigned during render |
| 2 | `apps/mobile/src/app/(tabs)/arena.tsx` | 670 | `react-hooks/refs` | `Animated.event` listener closure referencing refs during render |
| 3 | `apps/mobile/src/app/(tabs)/tests.tsx` | 161 | `react-hooks/set-state-in-effect` | `setTab(resolveTestsTab(params.tab))` called synchronously inside `useEffect` |
| 4 | `apps/mobile/src/app/duels/stake/[id].tsx` | 193 | `react-hooks/set-state-in-effect` | `setSelectedSeat(null)` called synchronously inside `useEffect` |
| 5 | `apps/mobile/src/app/duels/stake/[id].tsx` | 409 | `react-hooks/refs` | `Animated.event` listener closure referencing refs during render |
| 6 | `apps/mobile/src/components/compete/BookingReviewPanel.tsx` | 60 | `react-hooks/set-state-in-effect` | Resets `idempotencyKey`/error/confirmed state in `useEffect([room.id])` |
| 7 | `apps/mobile/src/components/compete/BookingReviewPanel.tsx` | 69 | `react-hooks/set-state-in-effect` | Resets `idempotencyKey`/error/confirmed state in `useEffect([room.id, selectedSeat])` |
| 8 | `apps/mobile/src/components/compete/StakeDuelView.tsx` | 59 | `react-hooks/set-state-in-effect` | `setFilters(...)` called synchronously in `useEffect` |
| 9 | `apps/mobile/src/components/exam/ExamPyqTab.tsx` | 165 | `react-hooks/set-state-in-effect` | `setYear(initialYear)` called synchronously in `useEffect` |
| 10 | `apps/mobile/src/components/exam/ExamPyqTab.tsx` | 166 | `react-hooks/immutability` | `setPage(1)` accessed **before** `const [page, setPage] = useState(1)` on line 174 |
| 11 | `apps/mobile/src/pet/PetProvider.tsx` | 797 | `react-hooks/refs` | `useState<PetNavMemory>(navMemoryRef.current)` reads ref during render |
| 12 | `apps/mobile/src/pet/PetProvider.tsx` | 4210 | `react-hooks/refs` | `PanResponder.create(...)` accesses refs inside `useMemo` |
| 13 | `apps/mobile/src/pet/PetProvider.tsx` | 4240 | `react-hooks/purity` | `Date.now()` called inside `PanResponder` `useMemo` factory |
| 14 | `apps/mobile/src/pet/PetProvider.tsx` | 4260 | `react-hooks/purity` | `Date.now()` called inside `PanResponder` `useMemo` factory |

- **Notable Warnings (76 total):** Unused imports (e.g., `semanticColor` in `HomeWalletCard.tsx:9`), `react-hooks/exhaustive-deps` gaps in `PetProvider.tsx` (`1782`, `2350`, `2936`, `3892`), and `@typescript-eslint/array-type` (`Array<T>` vs `T[]`).
- **Remediation:** Fix declaration order in `ExamPyqTab.tsx` first, replace render-time ref mutations with effects/callbacks, derive resettable state via React `key` or state-transition helpers instead of cascading `useEffect` `setState`, and gate CI on `expo lint` passing with 0 errors.

---

### `FE-004` [P1] — Mobile API Client Test Suite Fails to Build (`0/20` Tests Run)

- **Cross-Reference:** `API-004` in `07-BACKEND-API-AUDIT.md`.
- **Evidence:** `pnpm --filter @testwise/mobile test:api` crashes inside esbuild when bundling `react-native/index.js` (Flow `typeof` syntax), because `apps/mobile/src/lib/api.ts:9` imports `{ Platform, Share } from 'react-native'` for `downloadNotebookPdf`.
- **Impact:** Zero automated regression protection for token refresh coalescing, `Retry-After`, timeout handling, or non-idempotent POST non-retry guarantees.
- **Remediation:** Split `downloadNotebookPdf` into a dedicated `lib/notebookDownload.ts` or stub `react-native` in `apps/mobile/scripts/test-api-client.mjs`.

---

### `FE-005` [P1] — Misleading `0 Coins` Displayed on `/profile` While Wallet Loads or Fails

- **Evidence:**
  - `apps/mobile/src/app/(tabs)/profile.tsx:112`: `const availableCoins = walletQ.data?.wallet.available ?? 0;`
  - Live screenshot: `docs/production-audit/screenshots/before/student-profile-390.png` displays **`0 Coins`** for the QA student whose real authoritative balance is **`600 Coins`** (confirmed on `/home`, `/wallet`, `/store`, `/wallet/topup`, `/arena`).
  - Also `profile.tsx:194`: `analytics.data?.testsTaken ?? '—'` correctly uses `'—'` when unloaded, demonstrating inconsistency within the very same screen!
- **Impact:** Violates the truthfulness rule (`DESIGN.md`: "real authoritatively fetched balances") and causes student panic ("where did my 600 coins go?").
- **Remediation:** Render `'—'` (or a subtle inline skeleton placeholder) whenever `walletQ.isLoading || !walletQ.data`, and show an inline retry affordance on `walletQ.error` instead of coercing unknown balance to `0`.

---

### `FE-006` [P1] — Blank `Subjects` Section on `/practice`

- **Evidence:**
  - `apps/mobile/src/app/practice/index.tsx:151-177`: unconditionally renders `<AppText variant="section">Subjects</AppText>` followed by `{data.subjects.map(...)}` with **zero empty-state handling** when `data.subjects.length === 0`.
  - Live screenshot: `docs/production-audit/screenshots/before/student-practice-390.png` shows the `"Subjects"` heading sitting above ~400px of blank white canvas.
- **Impact:** Appears broken / failed to load on any exam whose subject taxonomy has zero published practice questions.
- **Remediation:** Render a clear empty state (`StateView` / compact card) explaining no practice subjects are available for the selected exam yet, with a CTA to switch exam or try Quiz Battle / Test Wars.

---

### `FE-007` [P1] — Slow Initial Paint / Hydration Waterfall (13 Checks FCP ≥ 2 s, Peak 9.5 s)

- **Evidence (`live-browser-audit-mobile-before.json`, `390×844`):**
  - `/arena?tab=stake_duel`: **9,508 ms** (`ready: false`)
  - `/arena?tab=quiz_battle`: **9,004 ms** (`ready: false`)
  - `/arena`: **6,884 ms** (shows `—` coins + blank bottom sheet spinner in `student-arena-390.png`)
  - `/analysis`: **4,864 ms**
  - `/tests`: **4,828 ms**
  - `/tournament/ssc-cgl-weekend-war/results`: **4,660 ms**
  - `/tournament/ssc-cgl-weekend-war`: **3,840 ms** (`ready: false`, `textLen: 13`)
  - `/orders`: **2,720 ms**
  - `/join?ref=TEST123`: **2,620 ms**
  - `/duels/stake/missing`: **2,432 ms**
  - `/series/ssc-cgl-quant-pack`: **2,360 ms**
  - `/arena?tab=test_wars`: **2,332 ms**
  - `/register`: **2,092 ms**
- **Impact:** Well above the 1.8 s "Good" Web Vitals FCP threshold; students on 4G mobile devices see prolonged spinners and partial headers (`—` balance).
- **Remediation:** Profile Expo Web bundle size & route-level code splitting, avoid blocking shell render on secondary queries (`wallet`, `compete-bootstrap`), prefetch `/v1/home` + `/v1/wallet` once at session ready, and measure post-fix cold & warm FCP (`13-PERFORMANCE-AUDIT.md`).

---

### `FE-008` [P2] — Hardcoded Demo Names & Unverified Marketing Claim on `/intro`

- **Evidence:**
  - `apps/mobile/src/app/(auth)/intro.tsx:35-37`: hardcoded opponent avatar names `"Charmie K"`, `"Rohan D"`, `"Iram S"`.
  - `apps/mobile/src/i18n/en.ts:35`: `slide1Body: 'Join Test Wars with thousands of students and see where you really stand.'` (unverified scale claim; `testwise_audit` DB has 2 users).
- **Impact:** Violates truthfulness & anti-fabrication rules; hardcoded personal names risk confusion or compliance issues if not clearly abstract.
- **Remediation:** Replace `"Charmie K"`, `"Rohan D"`, `"Iram S"` with generic labels (e.g., `"P1"`, `"P2"`, `"P3"` / `"Peer"` icons) and rewrite `intro.slide1Body` to a truthful capability statement without fabricated user counts.

---

### `FE-009` [P2] — Wrong Referral Banner Copy on `/wallet`

- **Evidence:**
  - `apps/mobile/src/i18n/en.ts:1168`: `wallet.referralSubtitle: 'Have an invite code? Add it here, or continue without one.'` — verbatim copy-paste of `onboarding.referralSubtitle` (`en.ts:102`)!
  - Live screenshot: `docs/production-audit/screenshots/before/student-wallet-390.png` shows `"Refer & Earn (3 Tiers)"` paired with `"Have an invite code? Add it here, or continue without one."` (completely wrong context — there is no input box there!).
- **Remediation:** Replace `wallet.referralSubtitle` (and check `hi.ts` equivalent) with accurate 3-tier referral program copy explaining earning percentages on qualifying friend activity.

---

### `FE-010` [P2] — Permanent 404 Renders Generic `"Something went wrong"` + Infinite `"Try again"`

- **Evidence:**
  - `apps/mobile/src/app/duels/stake/[id].tsx:235-244` delegates error state to `DetailState` (`apps/mobile/src/components/Header.tsx:55-68`), which delegates to `ErrorState` (`apps/mobile/src/components/ui.tsx:357-387`).
  - `ErrorState` checks `status === 0` (offline) and `429 / >= 500` (temporary), **but still renders `onRetry` (`"Try again"`) and generic `"Something went wrong"` title for permanent `404` errors**!
  - Live screenshot: `docs/production-audit/screenshots/before/student-duels_stake_missing-390.png` shows `"Something went wrong"` / `"Stake Duel category not found"` / `"Try again"` (retrying re-fetches 404 indefinitely).
- **Remediation:** Handle `status === 404` explicitly in `ErrorState` / `DetailState` with a `"Not found"` heading and a `"Go back"` / `"Return to Arena"` action instead of `"Try again"`. Also omit retry for `400`/`403` permanent errors.

---

### `FE-011` [P2] — Extensive Unlocalized English Strings Bypassing `i18n`

- **Evidence:**
  - `apps/mobile/src/app/duels/stake/[id].tsx`: `'Rooms & Seats'`, `'Overview & Rules'`, `'1 · SELECT FORMAT'`, `'2 · CHOOSE ROOM'`, `'3 · PICK SEAT'`, `'Booked'`, `'Review & Book'`, `'Tap an open seat above'`, `'Manage booking / View details'`, `'CATEGORY OVERVIEW'`, `'Active Format'`, `'Quiz Structure'`, `'PRIZE BREAKDOWN'`, `'Back to Rooms & Seat Selection'`, `'All Exams'`.
  - `apps/mobile/src/components/compete/BookingReviewPanel.tsx`: `'Escrow protected'`, `'BOOKING DETAILS'`, `'No seat selected yet'`, `'Select an available seat to review'`, `'Previous attempt did not complete.'`, `'No charge was recorded for that request. You may confirm again safely.'`, `'Not eligible'`, `'Starts in ...'`, `'commission fee · Auto-refund on underfill or tie'`.
  - `apps/mobile/src/components/compete/SeatSelector.tsx`: `'Player A'`, `'Team A'`, `'Player ${side}'`, `'Seat ${...}'`, `'${filled}/${max} filled'`.
  - `apps/mobile/src/app/practice/index.tsx`: `'Practice Hub'`, `'Revise mistakes (${n})'`, `'Bookmarks & Vault'`, `'Subjects'`, `'Practise'`, empty-state message.
  - `apps/mobile/src/app/join.tsx:18-38`: inline `hi ? '...' : '...'` ternaries instead of `i18next`.
  - `apps/mobile/src/app/_layout.tsx:200`: `ErrorBoundary` concatenates EN + HI strings together.
  - `apps/mobile/src/components/Checkout.tsx`: review fallback strings when `t()` defaults aren't localized across all failure branches.
- **Impact:** Hindi-mode students encounter mixed Hinglish/English on core booking, practice, and checkout paths.
- **Remediation:** Move all visible UI copy into `apps/mobile/src/i18n/{en,hi}.ts` and add a key-parity check (`en.ts` vs `hi.ts`).

---

### `FE-012` [P2] — Redundant & Potentially Misleading Merchandising Copy on `/series/[slug]`

- **Evidence:**
  - `apps/mobile/src/app/series/[slug].tsx:357`: `{t('store.tryFreeSample')} ({t('store.freeSamplesCount', { count: freeSamplesCount })})` renders **`"Try free sample (1 free sample)"`** verbatim in `student-series_ssc_cgl_quant_pack-390.png`!
  - Same screenshot shows feature bullet **`"Bilingual questions & solutions"`** (seeded copy), even though the DB/store card does not verify whether every test inside the series actually has complete Hindi translations.
  - On `/store` (`student-store-1440.png`), the paid `"SSC CGL Quant Booster"` card simultaneously shows `"60% off"`, `"1,990 Coins"` (`4,990` strikethrough), and green `"Free sample"` text next to `"2 tests · Medium"` — visually cluttered and ambiguous.
- **Remediation:** Deduplicate CTA copy (`"Try 1 free sample"` / `"Try {{count}} free samples"`), compute bilingual badges dynamically from actual `hasHindi` coverage, and clarify `"1 free preview test"` vs `"Free"` series pricing.

---

### `FE-013` [P2] — Duplicate Filter Chips & Misleading Chapter Count on `/mistakes`

- **Evidence:**
  - `apps/mobile/src/app/mistakes.tsx:379-400`: renders `"Needs revision"` (`needsRevision` boolean chip) immediately followed by `NOTEBOOK_ENTRY_STATUSES` chips including `"Needs Review"` (`status === 'NEEDS_REVIEW'`). Seen live in `student-mistakes-390.png`.
  - Same screenshot displays **`"0 questions to review"`** above **`"Browse chapters (1)"`** (the `"All Mistakes"` default chapter counts as `1` even when there are 0 entries).
- **Remediation:** Differentiate or merge `"Needs revision"` vs `"Needs Review"` clearly (e.g., `"Due for revision"` vs status `"Reviewing"` or explain difference), and exclude empty pseudo-chapters / hide `"Browse chapters"` when `totalEntries === 0`.

---

### `FE-014` [P2] — Dead Client API Wrapper & Silent Route Fallback

- **Cross-References:** `API-008`, `API-011` in `07-BACKEND-API-AUDIT.md`.
- **Evidence:**
  - `apps/mobile/src/lib/stakeApi.ts:72-74` exports `cancelStakeBooking(roomId)` calling `POST /v1/duels/paid/rooms/:id/leave`, which **unconditionally returns `403`** (`duels.controller.ts:165-171`).
  - `apps/mobile/src/lib/api.ts:380-390` (`fetchNotebook`) silently falls back from `GET /v1/notebook` to `GET /v1/notebook/entries` on `404`.
- **Remediation:** Remove unused `cancelStakeBooking` wrapper if manual cancellation is permanently disallowed; keep canonical `/v1/notebook` without masking 404 regressions.

---

### `FE-015` [P2] — Duplicate `GLOBAL_CSS` Injection on Web

- **Evidence:**
  - `apps/mobile/src/app/+html.tsx:30` injects `<style dangerouslySetInnerHTML={{ __html: GLOBAL_CSS }} />` into `<head>`.
  - `apps/mobile/src/components/WebShell.tsx:27-32` creates a **second** `<style id="testwise-browser-styles">` with identical `GLOBAL_CSS` inside `useEffect`.
- **Impact:** Duplicate style sheet parsing/recalculation on every web mount.
- **Remediation:** Remove the duplicate injection from `WebShell.tsx` (or skip when `+html.tsx` already rendered it) so a single stylesheet owns global CSS.

---

### `FE-016` [P2] — `/arena` Quiz Battle Default Filter Lands on Dead-End Empty Warning

- **Evidence:**
  - Live screenshot `docs/production-audit/screenshots/before/student-arena-1440.png` shows the default `"All exams · Mixed subjects"` / `"Any level · EN"` Quiz Battle card displaying **`"No approved verified questions match this exact filter yet."`** with a disabled gray **`"Find a battle"`** button, even though the Admin Dashboard confirms **1,706 ready-to-use questions** exist in `testwise_audit` (`admin-dashboard-1440.png`)!
- **Impact:** First-time competitors visiting `/arena` immediately hit a blocked CTA and think the product has no questions.
- **Remediation:** Investigate the verified-question filter criteria on `/v1/compete/bootstrap` vs the seeded question bank (`language`/`status`/verified flags) and ensure the default Quiz Battle filter resolves to an active playable pool whenever ready questions exist.

---

### `FE-017` [P3] — Transient `—` Coin Display & Blank Bottom Sheet Spinner on `/arena`

- **Evidence:** `student-arena-390.png` displays `—` next to the Coin icon and an empty alabaster bottom sheet containing only a spinner before data resolves (`profile.tsx:194` similarly shows `—` for `Tests taken` while loading).
- **Remediation:** Render a compact skeleton pill/row for coin balance and Quiz Battle lobby card during loading, and hydrate from the shared `['wallet']` cache immediately.

---

### `FE-018` [P3] — Positive Baseline Verification Notes

- Zero console errors, zero JS exceptions, zero broken images, zero missing `alt`, zero nested card errors, and zero horizontal overflow across all 57 checks (`320px`–`1920px`).
- All 34 `CONFIG_REGISTRY` feature flags cleanly gate optional UI blocks (e.g., `duelsEnabled`, `walletEnabled`, `pdfEnabled`, `notebookCfg.enabled`).
- Error boundary (`apps/mobile/src/app/_layout.tsx:188-206`) safely catches render crashes without blanking the viewport.

---

### `FE-019` [P3] — Auto-Triggered Pet Tutorial Spotlight Interrupts Initial Route Visits

- **Evidence:** `apps/mobile/src/pet/PetProvider.tsx:4339-4353` renders `testID="pet-spotlight"` (`borderWidth: 2, borderColor: palette.amberDark`) and opens bubbles automatically on first visit — observed live on `student-wallet-390.png` (thick amber frame around the dark balance card), `student-store-1440.png` (thick amber frame around the Store header + `"Twi · Store"` bubble), and `student-tests-390.png` (`"New notification: Mission complete! +5 XP"`).
- **Impact:** Adds visual noise and steals attention on task-focused pages before the student has oriented themselves; can be mistaken for a stuck keyboard focus ring.
- **Remediation:** Trigger contextual spotlights only on explicit `"Show me around"` click (or after a deliberate non-blocking prompt) and cap notification toasts cleanly away from primary content.

---

## Mobile API Connectivity Summary

| Client Call / Module | Status | Notes |
|---|---|---|
| `GET /v1/me`, `/v1/home`, `/v1/wallet`, `/v1/catalog/exams` | Active | Transient `503` on cold `/v1/me` leaves `/home` stuck (`FE-002`) |
| `GET /v1/store/series/:slug`, `/v1/store/browse`, `/v1/store/marketplace` | Active | Raw `Number(...)` query parsing on API (`API-002`) |
| `GET /v1/notebook`, `POST /v1/notebook/sync` | Active | Redundant 404 fallback to `/v1/notebook/entries` (`FE-014`) |
| `POST /v1/duels/paid/rooms/:id/leave` (`cancelStakeBooking`) | **Dead (403)** | Remove dead client wrapper (`FE-014` / `API-008`) |
| `GET /v1/practice/browse` | Active | Empty `subjects` array renders blank section (`FE-006`) |
| `Socket.IO /duels` | Active | Backend lacks Zod validation on 16 handlers (`API-006`) |
| `pnpm --filter @testwise/mobile test:api` | **Broken** | Fails esbuild compile on `react-native` import (`FE-004`) |
