# Student Frontend AI Context (`apps/mobile` — React Native, Expo Router & Web)

- **Codebase State:** Clean relative to `HEAD` (`53842ab7`); zero uncommitted changes were applied to `apps/mobile/` during the Question Bank v5 backend/admin overhaul.
- **Scale:** `44` route/layout files (`src/app/`), `29` shared UI components (`src/components/`), `24` utility/proctor modules (`src/lib/`), `21` Pet engine files (`src/pet/`), native module `modules/device-integrity/`.
- **Deep Docs:** [FRONTEND-OVERVIEW.md](../frontend/FRONTEND-OVERVIEW.md) · [COMPLETE-ROUTE-INVENTORY.md](../frontend/COMPLETE-ROUTE-INVENTORY.md) · [UI-UX-AUDIT.md](../frontend/UI-UX-AUDIT.md) · [ACCESSIBILITY-AUDIT.md](../frontend/ACCESSIBILITY-AUDIT.md)

---

## 1. Routing, Auth Gate & Shells
- **Entry (`src/app/_layout.tsx`):** `AppGate` fetches `GET /v1/app/config` (`20s` timeout), checks maintenance (`app.status.maintenance`) & native `minAppVersion`, wraps authenticated sessions in `PetProvider` + `SessionStack` + `WebShell` (`768px` rail breakpoint).
- **Theme Dualism (`src/theme/tokens.ts`):**
  - *Daylight* (`#FFFFFF` / `#F6F7F9`, amber `#F59E0B`): `(tabs)/{home,tests,store,profile}`, `series/*`, `exam/*`, `result/*`, `wallet/*`, `support/*`, `orders/*`, `settings`, `privacy`.
  - *Floodlit Arena* (`#050A1A` / `#0B1530`): `(auth)/intro`, `onboarding`, `(tabs)/arena`, `tournament/[slug]/*`, `duels/*`.
- **State Management:** React Context (`SessionProvider`) + React Query (`@tanstack/react-query`) + AsyncStorage/web `localStorage` (`storage.ts`). Single-flight refresh retry in `src/lib/api.ts` (20/20 tests pass in `test-api-client.mjs`).

## 2. Critical Frontend Pitfalls & Bugs (`FE-*`, `UX-*`, `A11Y-*`)
1. **`FE-001` / `UX-001` — Missing Practice UI & Mislabeled Store Tab:** Bottom tab 4 displays `"Practice"` with a bag icon (`_layout.tsx`) -> opens `(tabs)/store.tsx` (`H1: "Practice tests"`). Meanwhile, backend `PracticeModule` (`/v1/practice/*`) and `StudentAiController` (`/v1/student/ai/*`) have **zero** frontend pages/calls. Pet server recs send `/practice?mode=...` straight to `+not-found.tsx`.
2. **`FE-002` / `UX-007` — Legacy Question & Review Rendering:** `src/lib/math.ts` (`formatMath`) does string regex replacements (`\frac`, `\sqrt`, `^2`), `exam/[attemptId].tsx` & `ReviewItem.tsx` ignore `contentBlocks`, `solutionBlocks`, `solutionDetails`, `passage`, and option images, `ReviewItem.tsx` omits `q.solutionImageUrl`, and `duels/play.tsx:281` renders `q.imageUrl` without `resolveMediaUrl()` (relative `/uploads/...` URLs fail). Also `duels/play.tsx` re-runs `formatMath` every 250ms countdown tick (`PERF-007`).
3. **`FE-004` — Exam Language Init Bug:** `exam/[attemptId].tsx:253` initializes `lang` from `paper.language` instead of `startLang`.
4. **`UX-002` / `A11Y-001` — Pet Overlay Layout Collision:** Floating `Twi` sprite covers `"What would you like to do today?"` on `/home` (`320–1440px`) and covers `"Tier C: 1%"` + `"Referral Hub"` CTA on `/wallet` (`390px`).
5. **`UX-003` — `TournamentCard` / `ExamCategoryStrip` Interpolation Leaks:** Missing optional DTO properties render `tournament.formats.undefined`, `NaN Coins`, or literal `store.seriesCount`.
6. **`FE-005` / `FE-003` — Localization & Config Gaps:** Missing keys `errors.unknown` & `duels.cancelled`, inline strings in `settings`/`onboarding`/`join`/`check`, unused `crm.copy.home/store` & `features.flags.hindiContent`, failing `scripts/readiness/routes.test.mjs` (`join` missing from `STUDENT_ROUTES` in `src/lib/routes.ts`).
7. **Unvirtualized Lists (`PERF-007`):** `store.tsx` renders catalog shelves and lists via `.map()` inside `<ScrollView>`.

## 3. Native-Specific Verification Boundary
- Chrome CDP (`34` views) verified Student Web responsive layout (`0` overflow, `0` uncaught JS exceptions under complete fixture JSON), **NOT** native Android/iOS runtime.
- `modules/device-integrity/` (`DeviceIntegrityModule.kt/.swift`), Play Integrity / App Attest (`attest.ts`), Android `FLAG_SECURE`, ML Kit face detection, and `@livekit/react-native` (`live.ts`) were audited statically (`adb devices = 0`). Keep `DEFAULT_BLOCKED_APPS` (`packages/shared/src/proctoring.ts`) mirrored in `AndroidManifest.xml` `<queries>` (`ARCH-006`).
