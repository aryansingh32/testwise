# Student App Page State Matrix (`apps/mobile`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Exhaustive matrix documenting loading, error/retry, empty, pull-to-refresh, offline, platform-specific, policy/feature-flag disabled, and modal/overlay states for all **44** files in `apps/mobile/src/app/`. Cross-verified directly by source inspection across all route files.

### Source Files Inspected
- All 44 files in `apps/mobile/src/app/` (`100%` line-by-line inspection).

---

## 2. Global Blocking Gate States (`_layout.tsx`)

Before any page mounts, `Gate` (`_layout.tsx:67-137`) intercepts app state globally:
1. **Splash / Boot (`!ready`):** Keeps native splash visible (`SplashScreen.preventAutoHideAsync`, returns `null`).
2. **Session Unavailable (`sessionUnavailable`):** Dark Arena recovery screen (`common.sessionUnavailable` + Retry + Logout).
3. **Config Offline (`!config && configError`):** Dark Arena offline state + Retry (`/v1/app/config`).
4. **Maintenance Mode (`config['app.status'].maintenance`):** Full-screen localized maintenance message + Retry.
5. **Forced Update (`Platform.OS !== 'web' && version < minAppVersion`):** Non-dismissible update required screen.
6. **Unhandled Render Throw (`ErrorBoundary`):** Bilingual error screen preserving offline/autosaved exam answers.

---

## 3. Complete Route State Matrix (All 44 Files)

| # | Route / File | Loading State | Error / Retry | Empty State | Pull-to-Refresh | Modals / Gate / Variant States |
| ---: | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `_layout.tsx` | Returns `null` while fonts/session load (`:202,75`) | Global `Gate` states + `ErrorBoundary` | N/A | N/A | `Stack.Protected` auth/onboarding/onboarded guards |
| 2 | `+html.tsx` | Static HTML shell | N/A | N/A | N/A | Web-only SEO/PWA meta & `GLOBAL_CSS` |
| 3 | `+not-found.tsx` | Immediate | `StateView` (`pageNotFound`) | N/A | N/A | `Back` adapts target to `user?.onboarded` / `user` |
| 4 | `index.tsx` | Immediate `<Redirect>` | N/A | N/A | N/A | Redirects `/` -> `/intro`, `/onboarding`, or `/home` |
| 5 | `join.tsx` | Spinner inside `Continue` button (`busy`) | Silent storage catch | Defaults copy when `ref` invalid/missing | No | Bilingual `EN`/`HI` inline copy |
| 6 | `(auth)/_layout.tsx` | Guard `<Redirect>` if signed in | N/A | N/A | N/A | Stack of 4 auth routes |
| 7 | `(auth)/intro.tsx` | Immediate | N/A | N/A | N/A | 3 carousel slides + language pill |
| 8 | `(auth)/login.tsx` | `busy` spinner on buttons | `formError` banner + Zod field errors + offline check | N/A | N/A | Hides Google/OTP on web or config off; hides Email if `emailPassword: false` |
| 9 | `(auth)/register.tsx` | `busy` spinner on buttons | `formError` banner + Zod field errors | N/A | N/A | Pre-fills `pending-referral` code |
| 10 | `(auth)/phone.tsx` | `busy` spinner | `error` banner + Firebase errors | `methodUnavailable` `StateView` on web or `!phoneOtp` | No | 2-step form (`phone` -> `OTP`) |
| 11 | `onboarding.tsx` | Initial `Loading` / busy button | `ErrorState` on `/v1/catalog/exams` failure; inline `error` text | Empty exam hints (`details`) | No | Minor DOB reveals Guardian Consent; `showCelebration` bonus coin modal; `'language'` step dead (`FE-005`) |
| 12 | `(tabs)/_layout.tsx` | Redirects if unauth/un-onboarded | N/A | N/A | N/A | Hides `arena` (`!tournaments && !duels`) & `store` (`flags.store === false`); bottom bar vs left rail (`width >= 768`) |
| 13 | `(tabs)/home.tsx` | `<Loading />` (`:765`) | `<ErrorState onRetry={refetch} />` (`:769`) | Empty states for Upcoming Tournaments & XP Leaderboard | Yes (`:776`) | Flag-driven sections (`dailyMissions`, `store`, `tournaments`, `duels`, `leaderboards`, `wallet.settings`); `<PushPrompt />` |
| 14 | `(tabs)/arena.tsx` | `<Loading theme={arena} />` in Tournaments/Duels/CoinDuels/Leagues | `<ErrorState theme={arena} />` | `<StateView>` empty filtered contests + `"Clear filters"` | Yes (`:160` + `DuelHub`/`CoinDuels`) | 4 sub-tabs gated by flags & `paidEntryEnabled` |
| 15 | `(tabs)/tests.tsx` | `<Loading />` per active tab (`:98`) | `<ErrorState />` (`:102`) | `StateView` per tab (`noTournaments`, `noSeries`, `noHistory`) | Yes (`:115,130,145`) | 3 segmented tabs (`tournaments`, `series`, `history`) |
| 16 | `(tabs)/store.tsx` | `<Loading />` (`:447,712`) | `<ErrorState />` (`:461,716`) | `store.empty` `StateView` + `"Clear filters"` (`:719`) | Yes (`:486`) | Dual view (`marketplace` vs `browse`), Search suggestions dropdown, `FilterBottomSheet` Modal, `ExamCategoryStrip` Modal |
| 17 | `(tabs)/profile.tsx` | Shows `0` tests fallback while loading | Graceful degradation | Guest vs signed-in summary; minor `isMinor` shield badge; Exam names truncated | No | Conditional Wallet/Referral rows; `Alert` confirm before logout |
| 18 | `series/[slug].tsx` | `<DetailState loading />` (`:96`) | `<DetailState error onRetry />` | Empty reviews / no tests copy; `couponErr` inline | No | Confirm Purchase Modal (Sufficient vs Shortfall coins), Unlocked Modal, Active Discount Event banner, Enrolled vs Locked state |
| 19 | `tournament/[slug]/index.tsx` | `<DetailState theme={arena} loading />` (`:71`) | `<DetailState theme={arena} error />` | `tournament.noPrizes`, `tournament.noRuleChanges` | No | `CheckoutSheet` Modal; 10 CTA button states in `TournamentActions`; 20s poll |
| 20 | `tournament/[slug]/results.tsx` | `<DetailState theme={arena} loading />` (`:50`) | `<DetailState theme={arena} error />` | `results.noResults` `StateView` (`:147`) | Yes (`:69`) | `LIVE` 20s poll / `PROVISIONAL` appeal CTA / `FINAL`; `DISQUALIFIED` / `WITHHELD` / 3-step reward meter |
| 21 | `duels/index.tsx` | Immediate `<Redirect>` | N/A | N/A | N/A | Redirects to `/arena?tab=duels` |
| 22 | `duels/challenge/[id].tsx` | Immediate `<Redirect>` | N/A | N/A | N/A | Redirects to `/duels/play?host=id` |
| 23 | `duels/play.tsx` | `'connecting'` / `'searching'` phases | `'error'` phase (`Back to Arena`) + `connect_error` text | N/A (match states driven by socket) | No | 8 phases (`connecting`, `searching`, `hosting`, `waitingHost`, `intro`, `question`, `finished`, `error`); paid vs free UI |
| 24 | `exam/check.tsx` | Step `'checking'` spinner & status checks | Step `'blocked'` (`reasons[]`, `Check again`) or inline start error | N/A | No | Step `'ready'` checklist + live stream connection + consent gate; native vs web branch |
| 25 | `exam/[attemptId].tsx` | `<DetailState loading />` (`:115`) | `<DetailState error />` + Save/Begin/Submit error dialogs | Missing `paper` handled cleanly | No | Notice Modal (`:58`), Instructions View (`!started`), Active Player View, Stream Stopped Banner (`:616`), Palette Sheet (`:739`), Confirm Submit (`:763`) & Confirm Exit (`:774`) Modals |
| 26 | `result/[attemptId].tsx` | `<DetailState loading />` (`:25`) | `<DetailState error />` | Hides sections/review key if locked (`resultsLocked`) | No | Shows notice banner (`UNVERIFIED` / `DISQUALIFIED` / `resultsLocked`), leaderboard link if tournament |
| 27 | `analysis.tsx` | `<Loading />` (`:34`) | `<ErrorState />` (`:34`) | `analysis.empty` `StateView` (`:65`) | No | Summary cards, mistakes CTA (`wrongCount > 0`), subject bars, recent 8-bar trend chart |
| 28 | `mistakes.tsx` | `<Loading />` (`:21`) | `<ErrorState />` (`:21`) | `mistakes.empty` `StateView` (`:31`) | No | FlatList of expandable `<ReviewItem>` cards |
| 29 | `wallet/index.tsx` | `<Loading />` (`:44`, `:141`) | HTTP `403` -> `wallet.off` `StateView` (`:49`); generic `ErrorState` + Txn page errors (`:143,147`) | `noHistory` vs `emptyFiltered` vs `noMatchesLoaded` (`:144`) | Yes (`:67`) | Frozen banner (`:69`), CRM notice (`:77`), referral boost (`:102`), client `all/in/out` filter |
| 30 | `wallet/topup.tsx` | `<Loading />` (`:122`) | `<ErrorState />` (`:122`) + `Alert` on buy error | `wallet.noPacks` `StateView` (`:123`) | No | Policy gate notices (`topUpPaused`, `frozen`, `dobRequiredNotice`, `minorBlocked`) + `<CheckoutSheet>` Modal |
| 31 | `wallet/rewards.tsx` | `<Loading />` (`:54`) | `<ErrorState />` (`:56`) | `wallet.noRewards` `StateView` (`:71`) | Yes (`:70`) | Responsive `1/2/3` col grid + kind filters (`kinds.length > 1`) + sold-out / unaffordable styling |
| 32 | `wallet/reward/[id].tsx` | `<Loading />` (`:55`) | `<ErrorState />` (`notFound`, `:56`) + `Alert` on redeem | N/A | No | Conditional variant chips, UPI input (`needsDobForUpi` / `minorUpiBlocked`), 7-field shipping address form |
| 33 | `wallet/redemptions.tsx` | `<Loading />` (`:28`) | `<ErrorState />` (`:28`) + `Alert` on cancel | `noRedemptions` `StateView` (`:39`) | Yes (`:37`) | Status pills (`PENDING` shows Cancel, `FULFILLED` shows Voucher/UTR/Tracking) |
| 34 | `wallet/referral.tsx` | `<Loading />` (`:124`) | `<ErrorState />` (`:125`) + `Alert` on claim error | `referralOff` `StateView` (`:131`); `ledgerEmpty` `StateView` (`:375`) | Yes (`:188`) | Referred-By banner vs Claim code form; CRM hero copy override |
| 35 | `wallet/guide.tsx` | Synchronous (uses `config`) | N/A | N/A (step 1 & 3 always shown) | No | Conditional step 2 (`topUpEnabled`) & step 4 (`redemptionsEnabled`, `upiPayoutsEnabled` text switch) |
| 36 | `orders/index.tsx` | `<Loading />` (`:30`) | `<ErrorState />` (`:30`) | `orders.empty` `StateView` (`:55`) | Yes (`:39`) | Coin vs Rupee row formatting + status color |
| 37 | `orders/[id].tsx` | `<DetailState loading />` (`:42`) | `<DetailState error />` (`:42`) | Optional discount & refunds blocks hidden if empty | No | Share sheet + `/support/new` Payment Help |
| 38 | `support/index.tsx` | Independent `<Loading />` for Tickets (`:68`) & FAQs (`:87`) | Independent `<ErrorState />` (`:68,87`) | `support.noTickets` text (`:69`) | No | Hides tickets section if `ticketsEnabled === false`; accordion FAQ items |
| 39 | `support/new.tsx` | `busy` spinner on Send | Inline `error` text (`:62`) | Pre-filled category/subject from route params | No | Disabled Send until subject & message `>= 3` chars |
| 40 | `support/[id].tsx` | `<DetailState loading />` (`:45`) | `<DetailState error />` (`:45`) + `sendError` alert banner (`:62`) | Empty message array safe | No (6s auto-poll) | Two-sided chat bubbles (`admin` vs `mine`) |
| 41 | `notifications.tsx` | `<Loading />` (`:67`) | `<ErrorState />` (`:67`) | `notifications.empty` `StateView` (`:88`) | Yes (`:76`) | Auto marks all unread notifications read on open; category filter chips (`present.length > 1`) |
| 42 | `notification-settings.tsx` | `<Loading />` (`:39`) | `<ErrorState />` (`:39`) + optimistic rollback via `refetch()` | Empty categories array safe | No | Web note (`!pushSupported`); OS permission card (`undetermined` vs `denied`); `!p.mutable` disabled switches |
| 43 | `settings.tsx` | Pet switches disabled during `petMe.isLoading \|\| savingPref` | `msg` error/success banner; `petMe.isError` Retry row; `petError` inline | N/A | No | Read-only DOB vs editable DOB + minor Guardian Consent; EN/HI toggle; 6 Pet privacy/UI switches |
| 44 | `privacy.tsx` | `busy` spinner per card (`'export'` / `'delete'`) | `Alert` on export/delete failure | N/A | No | Web Blob download vs Native `Share.share`; Destructive confirm -> support ticket thread |

---

## 4. Verification Status & Related Documents
- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**).
- **Related Documents:**
  - [Button & Interaction Matrix](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/BUTTON-AND-INTERACTION-MATRIX.md)
  - [Complete Route Inventory](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/COMPLETE-ROUTE-INVENTORY.md)
  - [State Management](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/STATE-MANAGEMENT.md)
