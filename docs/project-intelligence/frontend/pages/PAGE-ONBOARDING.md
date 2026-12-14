# Onboarding Flow Page (`onboarding.tsx`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Documents `apps/mobile/src/app/onboarding.tsx` line-by-line, including draft persistence, age/guardian-consent compliance gates, dynamic catalog filtering, referral/goal drawers, celebration modal, Pet anchors, and discovered dead/hardcoded branches (`FE-005`).

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/onboarding.tsx` | 591 | 1–591 |
| `apps/mobile/src/lib/session.tsx` | 196 | 162–184 |
| `apps/mobile/src/i18n/en.ts` | 935 | 70–130 |
| `apps/mobile/src/theme/tokens.ts` | 109 | 1–109 |

---

## 2. Page Identity

- **Name:** `Onboarding`
- **Route:** `/onboarding`
- **Source File:** `apps/mobile/src/app/onboarding.tsx:1-591`
- **Parent Layout:** `SessionStack` (`_layout.tsx:171-173`, `Stack.Protected guard={!!user}`, `gestureEnabled: false`, `animation: fade`)
- **Entry Points:** Automatic redirect when `user && !user.onboarded` (`index.tsx:7`, `(auth)/_layout.tsx:6`, `join.tsx:23`)
- **Auth / Guard Behavior (`onboarding.tsx:182-184`):**
  - `!user` -> `<Redirect href="/intro" />`
  - `user.onboarded && !showCelebration && !busy` -> `<Redirect href="/home" />` (stays mounted during celebration modal after completion!)
  - `loadedDraftKey !== draftKey` -> renders `<Screen><Loading /></Screen>` until draft hydration completes.
- **Pet Integration (`onboarding.tsx:135, 284`):**
  - `usePetPage({ route: '/onboarding', pageKey: 'onboarding', subTab: step, scrollKey: 'onboarding', dark: true, mode: 'quiet_help_only' })`
  - `usePetScrollContainer('onboarding', 0)` (`onboarding.tsx:117`)
  - `PetHelpButton dark` in header (`onboarding.tsx:284`)
  - 7 `PetAnchor` tags: `onboarding.back`, `onboarding.overview`, `onboarding.language`, `onboarding.audience`, `onboarding.details`, `onboarding.dob`, `onboarding.goal`, `onboarding.invite`, `onboarding.submit` (8 total anchor IDs wrapped around controls).

---

## 3. Complete Visual Structure (Rendering Order)

1. **Dark Arena Hero Backdrop (`onboarding.tsx:260-302`):**
   - `<Screen theme={arena} edges={['top']}>` with two decorative `Glow` circles and two `Sparkle` dots.
   - **Header (`onboarding.tsx:268-285`):**
     - Left: Conditional back chevron inside `<PetAnchor id="onboarding.back">` when `index > 0` (`step === 'details'`); `44px` spacer when `index === 0`.
     - Center: `ProgressBar` showing `(index + 1) / STEPS.length` (`50%` on step 1, `100%` on step 2).
     - Right: `"Step N of 2"` (`t('onboarding.step')`) + `<PetHelpButton dark />`.
   - **Hero Icon & Heading (`onboarding.tsx:287-301`):** Adapts spacing when `height < 680` (`compact`). Shows step icon badge (`compass` for audience, `school`/`trophy` for details) + `<PetAnchor id="onboarding.overview">` header + optional subtitle.
2. **White Rounded Sheet (`onboarding.tsx:303-508`, `maxWidth: 640`, `borderTopLeftRadius/RightRadius: 32`):**
   - **Unreachable Dead Branch (`step === 'language'`, `onboarding.tsx:307-312`):** Defined in `Step` union type (`onboarding.tsx:22`), but `STEPS` only contains `['audience', 'details']` (`onboarding.tsx:23`) and `step` initializes to `'audience'` (`onboarding.tsx:119`). Language chips were merged into the `audience` step (`PRESENT_BUT_UNREACHABLE`).
   - **Step 1 — `'audience'` (`onboarding.tsx:315-326`):**
     - `<PetAnchor id="onboarding.language">`: Language selector chips (`"English"` and `"हिन्दी"`).
     - `<PetAnchor id="onboarding.audience">`: Two radio `Option` cards: `SCHOOL` (`t('onboarding.school')`) and `EXAM` (`t('onboarding.exam')`).
   - **Step 2 — `'details'` (`onboarding.tsx:329-497`):**
     - `<PetAnchor id="onboarding.details">`:
       - **If `audience === 'SCHOOL'` (`onboarding.tsx:332-354`):**
         - Class boxes `6..12` (`72x72`, radio role, required for `canNext`).
         - Board chips (`BOARDS = ['CBSE', 'ICSE', 'State Board', 'Other']`, optional toggleable).
         - Optional school-category exams filtered from `GET /v1/catalog/exams` (`e.category === 'SCHOOL'`).
       - **If `audience === 'EXAM'` (`onboarding.tsx:356-380`):**
         - `Loading` spinner or `ErrorState` (with Retry) if catalog query loading/failed; otherwise muted guidance + 2-column grid of competitive exam cards (`e.category === 'COMPETITIVE'`) with 2-letter color dot, localized name, and amber checkmark when selected (`examIds` multi-select; continuing with 0 exams allowed).
     - **Date of Birth & Age Policy Section (`<PetAnchor id="onboarding.dob">`, `onboarding.tsx:385-428`):**
       - Controlled by `config?.['policy.age']` (`adultAge ?? 18`, `ageVerificationEnabled`, `minorRequiresGuardianConsent ?? true`, `onboarding.tsx:189-196`).
       - Shown immediately if `dobRequired || showDob`; otherwise renders secondary `"Set date of birth"` button (`t('onboarding.dobOptionalToggle')`) to expand.
       - Text input filters to `[0-9-]`, max 10 (`YYYY-MM-DD`). Validates via `parseDobInfo()` (`onboarding.tsx:28-41`: calendar validity, not future, age 5–100).
       - If `needsGuardianConsent` (`dobInfo.valid && dobInfo.isMinor && minorRequiresConsent`), reveals consent explanation + checkbox `Option` (`t('onboarding.guardianCheck')`).
     - **Practice Goal Drawer (`<PetAnchor id="onboarding.goal">`, `onboarding.tsx:430-468`):**
       - Secondary toggle button (`showPreferences`, inline bilingual copy `"Set a practice goal (optional)"`).
       - Expanded view: `TARGET_YEARS` (`[CURRENT_YEAR .. +3]`) row + 3 daily target radio options (`10`, `25` [default, badge `"BUILD A HABIT"`], `50` questions/day).
     - **Invite Code Drawer (`<PetAnchor id="onboarding.invite">`, `onboarding.tsx:470-494`):**
       - Secondary toggle button (`showReferral`, auto-expanded on mount if `'pending-referral'` matches `/^[A-Z0-9]{2,20}$/` at `onboarding.tsx:176-180`).
       - Expanded view: Amber banner with `CoinIcon` + uppercase `referralCode` `Input` (`[^A-Z0-9]`, max 10).
   - **Error text (`onboarding.tsx:499`):** Red API error banner below form content.
   - **Sticky Footer (`onboarding.tsx:503-507`):** Safe-bottom padded white footer containing `<PetAnchor id="onboarding.submit">` and full-width primary `<Button>` (`t('common.continue')` on step 1, `t('onboarding.finish')` on step 2, disabled when `!canNext`, `loading={busy}`).
3. **Welcome Celebration Modal (`onboarding.tsx:512-549`):**
   - Transparent dark backdrop modal visible when `showCelebration === true`.
   - Trophy badge + `t('onboarding.welcomeTitle')` + `t('onboarding.welcomeReady')` + 2 gift summary cards (note: uses **inline hardcoded strings** instead of `en.ts:97-99` keys `welcomeCoins`/`welcomeStreak` — `FE-005`) + CTA Button `t('onboarding.startLearning')`.

---

## 4. Interaction Tracing

| Control | Line | Visibility / Disabled | Handler & API / Storage Effect |
| :--- | :--- | :--- | :--- |
| Back button | `271` | Shown only when `step === 'details'`; disabled while `busy` | Sets `step` back to `'audience'` (persisted in draft) |
| Language chips (`EN`/`HI`) | `318-319` | Step `'audience'` | `changeLanguage(next)` (`207-213`): calls `SessionProvider.setLanguage(next)` -> `PATCH /v1/me/preferences`; failure alerts via `Alert.alert` |
| `SCHOOL` / `EXAM` option cards | `322-323` | Step `'audience'` | Sets `audience`; clears `examIds` (and clears `classLevel` when switching to `EXAM`) |
| Class boxes `6..12` | `336` | `step === 'details' && audience === 'SCHOOL'` | Sets `classLevel` (required for `canNext`) |
| Board & School Exam chips | `343, 349` | Same | Toggles `board` (`null` on re-tap) / `examIds` array |
| Competitive Exam tiles | `368` | `audience === 'EXAM'` | `toggleExam(e.id)` |
| Catalog Retry button | `360` | When `exams.error` on `EXAM` | `exams.refetch()` (`GET /v1/catalog/exams`) |
| DOB Reveal button / Input / Guardian Checkbox | `394-425` | `dobRequired` skips toggle button | Validates `YYYY-MM-DD`; disables guardian consent if not minor; blocks `canNext` when required or invalid or minor lacks consent |
| Practice goal toggle / Year / Target options | `431-465` | Optional drawer | Updates `targetYear` / `dailyGoal` (`10 | 25 | 50`) |
| Invite code toggle / Input | `471-491` | Optional drawer (auto-open if `'pending-referral'`) | Sanitizes uppercase alphanumeric `<= 10` chars |
| Primary Submit (`Continue` / `Finish`) | `505` | Disabled if `!canNext` or `busy` | Step 1 -> `'details'`. Step 2 -> `onboard(...)` (`PATCH /v1/me/onboarding`), clears `onboarding-v1:${user.id}` draft + `'pending-referral'`, sets `showCelebration = true`; offline shows `t('common.offline')` |
| Modal CTA (`onboarding.startLearning`) & `onRequestClose` | `512, 544` | When `showCelebration === true` | `router.replace('/home')` |

---

## 5. Draft Persistence, Variants & Findings

- **Per-User Draft Key (`onboarding.tsx:136, 142-174`):** Persists `{ audience, classLevel, board, examIds, targetYear, dailyGoal, dateOfBirth, guardianConsent, step }` in `storage` (`SecureStore` native / `localStorage` web) under `onboarding-v1:${user?.id ?? 'guest'}` whenever `loadedDraftKey === draftKey && user && !user.onboarded`. Silently ignores corrupt JSON (`onboarding.tsx:162`).
- **Age Policy Variant:** When `config?.['policy.age']?.ageVerificationEnabled` is `true`, DOB input is forced visible and required to advance; minors (< `adultAge`, default 18) must tick guardian consent when `minorRequiresGuardianConsent !== false`.
- **Compact Height Variant (`height < 680`):** Shrinks hero padding, icon badge (`64` -> `44`), title size (`26` -> `22`), and sheet content padding (`onboarding.tsx:115, 287-304, 560-567`).
- **Findings (`FE-005`):**
  1. `step === 'language'` branch (`onboarding.tsx:22, 199, 249-250, 307-312`) is `PRESENT_BUT_UNREACHABLE` dead UI; `STEPS` omits `'language'`.
  2. Celebration modal (`onboarding.tsx:530-539`) hardcodes English/Hindi copy instead of consuming `onboarding.welcomeCoins` & `onboarding.welcomeStreak` (`en.ts:97-99`), leaving those keys `LEGACY` / unused.
  3. Inline ternary bilingual copy (`hi ? ... : ...`) is mixed with `t('onboarding.*')` across subtitle, goal button, habit badge, and invite card (`onboarding.tsx:252, 363, 431, 457, 471-480, 531, 537`).

- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)

## 6. Related Documents
- [PAGE-AUTH.md](./PAGE-AUTH.md)
- [PAGE-TAB-HOME.md](./PAGE-TAB-HOME.md)
- [STATE-MANAGEMENT.md](../STATE-MANAGEMENT.md)
- [LOCALIZATION.md](../LOCALIZATION.md)
