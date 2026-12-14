# Student App Localization & Bilingual Implementation (`apps/mobile`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Exhaustive static AST parity verification between `src/i18n/en.ts` and `src/i18n/hi.ts`, cross-reference of every `t(...)` / `tr(...)` / `i18n.t(...)` call site across `apps/mobile/src/`, audit of missing/unused `LEGACY` translation keys, server-content `useLocalized()` (`pickLang`), currency/date/font handling, inline bilingual bypasses, and feature-flag consumption (`features.flags.hindiContent`).

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/i18n/index.ts` | 27 | 1–27 |
| `apps/mobile/src/i18n/en.ts` | 935 | 1–935 |
| `apps/mobile/src/i18n/hi.ts` | 936 | 1–936 (TypeScript AST evaluated 1:1 against `en.ts`) |
| `apps/mobile/src/lib/format.ts` | 76 | 1–76 |
| `apps/mobile/src/lib/session.tsx` | 196 | 44–56, 138–153, 166–184 |
| `apps/mobile/src/components/ui.tsx` | 378 | 27–68 |
| All `apps/mobile/src/**/*.ts(x)` | Full | Static key resolution & inline bilingual scan |

---

## 2. i18n Initialization & Language Switching Lifecycle (`i18n/index.ts`, `session.tsx`)

1. **Initialization (`i18n/index.ts:11-19`):** Reads device locale via `expo-localization` (`getLocales()[0]?.languageCode === 'hi' ? 'HI' : 'EN'`), creates an isolated `i18next` instance with static `en` and `hi` bundles, `fallbackLng: 'en'`, `interpolation: { escapeValue: false }`, and `returnNull: false`.
2. **Session Sync (`session.tsx:44-56, 143-152, 166-184`):**
   - When `applyUser(u)` runs on sign-in or session restore, updates `i18next` to `u.language`.
   - On `register()` (`session.tsx:143-152`), if the student picked a language on `/intro` before signing up that differs from the newly created user's default, immediately patches `/v1/me/preferences` `{ language }` (falling back gracefully so `/onboarding` saves it on failure).
   - On web, updates `<html lang="hi|en">` dynamically (`session.tsx:45`).
3. **Typography & Formatting (`ui.tsx:27-60`, `lib/format.ts:7-45`):**
   - Hindi renders using `NotoSansDevanagari_400Regular` / `NotoSansDevanagari_700Bold` (`ui.tsx:33`) and boosts line height to `>= 1.6` (`ui.tsx:53`).
   - `formatDateTime(iso, lang)` uses `'hi-IN'` vs `'en-IN'` locales (`format.ts:37`).
   - `fmtCoins` formats integers with `'en-IN'` (Indian lakh/crore grouping, `Wallet.tsx:45`).
   - `useLocalized()` (`format.ts:7-10`) delegates to `@testwise/shared`'s `pickLang(en, hi, language)`.
   - **Coin Naming:** `useCoinName()` (`Wallet.tsx:39-43`) resolves `config['wallet.settings'].coinNameEn / coinNameHi` dynamically (default `'Coins'`).

---

## 3. EN / HI Parity Verification (TypeScript AST Check)

Verified by transpiling both `src/i18n/en.ts` and `src/i18n/hi.ts` with the repo TypeScript compiler and flattening all leaf paths:
- **Total Leaf Keys:** `923` in `en.ts`, `923` in `hi.ts` (`100%` structural parity).
- **Missing Keys Between Files:** `missingInHi = []`, `missingInEn = []`.
- **Interpolation Parameter Mismatches (`{{var}}`):** `0`.
- **Intentionally Empty Values (both EN & HI):** `results.rewardStatus.NONE` (`""`), `myTests.status.NONE` (`""`).

---

## 4. Defects Found (`FE-003`, `FE-004`, `FE-005`, `FE-006`)

### 4.1 Missing Translation Keys Called at Runtime (`BROKEN` — `FE-005`)

| Called Key | Exact Call Site | Behavior at Runtime |
| :--- | :--- | :--- |
| `duels.cancelled` | `apps/mobile/src/app/duels/play.tsx:121` | `fail(d?.message \|\| t('duels.cancelled'))` — key does **not** exist in `en.ts` or `hi.ts`; renders literal `'duels.cancelled'` if server omits `message`. |
| `errors.unknown` | `apps/mobile/src/app/series/[slug].tsx:160` | `setCouponErr(e instanceof ApiError ? e.message : t('errors.unknown'))` — key does **not** exist in `en.ts` or `hi.ts`; renders literal `'errors.unknown'` on non-`ApiError` coupon failures. |
| `common.share` | `apps/mobile/src/app/orders/[id].tsx:58` | Called with `{ defaultValue: 'Share' }` — key is absent from `en.ts`/`hi.ts`, so Hindi accessibility label stays English `'Share'`. |

*(Note: Pluralized keys `store.tests`, `store.freeSamplesCount`, `store.reviewsCount`, `store.seriesCount`, and `referral.friendsCount` resolve cleanly via `i18next` `_one` / `_other` suffixes present in both `en.ts` and `hi.ts`.)*

### 4.2 Unconsumed Localization Controls & Hardcoded Strings (`FE-003`, `FE-004`, `FE-006`)
- **`features.flags.hindiContent` (`CONFIGURED_BUT_NOT_CONSUMED` — `FE-003`):** Declared public in `packages/shared/src/config.ts:97, 105`, never read anywhere in `apps/mobile/src/`. Language switching (`EN`/`HI`) is always active regardless of this flag.
- **`Exam` Start Language Bug (`BROKEN` — `FE-004`):** `exam/[attemptId].tsx:253` initializes `Player` state `const [lang, setLang] = useState<'EN' | 'HI'>(paper.language);` instead of `startLang ?? paper.language`, discarding any language change selected on `Instructions` before tapping "Start Now".
- **Hardcoded / English-Only Leaks (`FE-005` / `FE-006`):**
  - `home.tsx:564-565`: `accessibilityLabel={t('coinGuide.title', { coin: 'coins' })}` instead of `useCoinName()`.
  - `wallet/index.tsx:89`: passes `w.data.settings.coinNameEn` instead of localized `useCoinName()`.
  - `orders/index.tsx:45` & `orders/[id].tsx:74`: display `o.descriptionEn` only.
  - `tournament/[slug]/index.tsx:242, 308`: `d.descriptionEn` and `d.refundPolicyEn` gate visibility even if Hindi text exists.
- **Inline Bilingual Ternaries & `L('...', '...')` Bypassing `i18next`:**
  - `settings.tsx`: `15` inline `L('Show Companion', 'साथी दिखाएँ')`-style strings for Pet preferences (`:141-180, 296-304`).
  - `onboarding.tsx`: `9` inline `language === 'HI' ? ... : ...` ternaries (including celebration reward copy despite unused `onboarding.welcomeCoins`/`welcomeStreak` keys in `en.ts`).
  - `join.tsx`: `5` inline `hi ? ... : ...` ternaries (`:19-40`).
  - `exam/check.tsx`: `4` inline `tx(...)` calls (`:333-335`).
  - `exam/[attemptId].tsx`: `2` inline `tx(...)` / Hindi ternary (`:231, 629`).
  - `notification-settings.tsx` (`3`), `DuelHub.tsx` (`2`), `_layout.tsx` (`ErrorBoundary` bilingual strings `:151-153`), `notifications.tsx` (`1`), `series/[slug].tsx` (`1`), `SeriesCard.tsx` (`1`), `support/index.tsx` (`1`), `Wallet.tsx` (`1`), `wallet/rewards.tsx` (`1`), `wallet/reward/[id].tsx` (`1`), `session.tsx` (`1`).

### 4.3 Unused / Legacy i18n Keys Found (`LEGACY`)
Static + dynamic-prefix analysis found **67 non-plural leaf keys** in `en.ts`/`hi.ts` with no static `t('key')` or dynamic prefix prefix consumer outside `src/i18n/`:
- **Auth & Onboarding:** `auth.forgotSoon`, `onboarding.goalSubtitle`, `onboarding.goalTitle`, `onboarding.referralSkip`, `onboarding.referralSubtitle`, `onboarding.welcomeCoins`, `onboarding.welcomeStreak`
- **Arena / Profile / Notifications:** `arena.duelsBody`, `arena.duelsTitle`, `arena.leaguesBody`, `profile.rating`, `profile.title`, `profile.wins`, `notifications.markAll` (notifications auto-mark read on open), `gettingStarted.{title,s1,s2,s3,done}`, `missions.title`
- **Home / Learning / Practice Remnants:** `home.learning.{chooseTopic,daily,exploreSeries,goalDone,reviewMistakes,submittedOnly}`, `pet.{assistantLabel,continueTourNext,defaultSummary,skip,stepCount,suggestionsTitle}`
- **Store / Wallet / Misc Remnants:** `store.{advancedSearch,allPrices,coinRange,eventsPetNonStackable,eventsPetTip,eventsPetTitle,locked,plusCoins,price100to499,price500plus,resultsCount,search,subtitle,under99,underCoins}`, `wallet.{browseRewards,buyCoins,redeem,redeemNow,redeemStore}`, `coinDuels.{off,subtitle}`, `coinGuide.{earnBody,earnDaily,earnTitle}`, `common.{appName,coins,comingSoon,done,tagline}`, `orders.paidOn`, `referral.inviteEarn`, `register.full`, `results.reward`, `rewards.{capReached,comeBack}`.

---

## 5. Verification Status & Related Documents
- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**) — Verified by TypeScript compiler transpilation & complete AST key audit.
- **Related Documents:**
  - [Design System](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/DESIGN-SYSTEM.md)
  - [State Management](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/STATE-MANAGEMENT.md)
  - [Onboarding Page](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-ONBOARDING.md)
