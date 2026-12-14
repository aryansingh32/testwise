# Student App Complete Button & Interaction Matrix (`apps/mobile`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Exhaustive interaction-level matrix cataloging interactive buttons, switches, chips, radio options, inputs, modal dismisses, share/external links, and navigation actions across all **44** route files and reusable components in `apps/mobile/src/`. Every row cites exact `file:line`, enable/disable guards, handler actions, API calls, cache updates, and error handling. Detailed per-screen visual context is linked in `pages/PAGE-*.md`.

### Source Files Inspected
- All 44 files in `apps/mobile/src/app/` and all 29 files in `apps/mobile/src/components/` (`100%` of interactive lines extracted and verified).

---

## 2. Global Chrome, Gates & Navigation Controls

| Surface / File:Line | Label / Control | Visibility / Disabled Condition | Action / API Call | Navigation / State Update | Error Handling |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `_layout.tsx:86-88` | `Retry` (`sessionUnavailable`) | Shown when `/v1/me` failed with saved tokens | `retrySession()` -> `GET /v1/me` | Clears `sessionUnavailable` or mounts app | Stays on recovery view |
| `_layout.tsx:90-96` | `Log Out` (`sessionUnavailable`) | Disabled while `sessionRecovering` | `logout()` -> clears push, Firebase, `tw_session`, `qc.clear()` | `Protected` stack sends to `/intro` | `Promise.allSettled` silent |
| `_layout.tsx:106` | `Retry` (config offline) | Shown when `!config && configError` | `reloadConfig()` -> `GET /v1/app/config` | Clears `configError` | Stays on offline view |
| `_layout.tsx:120-121` | `Retry` (maintenance) | Shown when `app.status.maintenance` true | `reloadConfig()` | Enters app when flag false | Shows maintenance msg |
| `_layout.tsx:154` | `Try again` (`ErrorBoundary`) | Shown on unhandled React render throw | `retry()` | Remounts error boundary subtree | Logged in `__DEV__` |
| `Header.tsx:33-40` | Back chevron (`Header`) | Always enabled on pushed screens | `router.canGoBack() ? back() : replace(fallback)` | Pops or replaces to fallback | None |
| `AnimatedTabBar.tsx:121-137` | Tab buttons (`home`, `arena`, `tests`, `store`, `profile`) | Filtered when `options.href === null` (feature flags) | Emits `tabPress`, calls `navigation.navigate(route.name)` | Switches tab; animates plate/pill (`200ms`) | Respects `defaultPrevented` |
| `alert.tsx:43` | Web Alert dialog buttons | Shown when `Platform.OS === 'web'` & queued dialog exists | `finishDialog(dialog, button)` | Shifts queue, fires `button.onPress?.()` | N/A |
| `PetBubble.tsx:725-780`, `PetProvider.tsx:3722-3755` | Pet Recommendation cards | Hidden when `quietOnly` or `mode === 'blocked'` | Records profile, funnel `pet_rec_click`, delivery click, `scrollToAnchor` or `router.push(target)` | **DEFECT `FE-001`:** `/practice?...` hits `+not-found.tsx` | None |

---

## 3. Public, Auth & Onboarding Controls

| File:Line | Label / Control | Condition / Disabled | Action / API Call | State / Navigation |
| :--- | :--- | :--- | :--- | :--- |
| `+not-found.tsx:11` | `Back` button | Unmatched route | `router.replace(user?.onboarded ? '/home' : user ? '/onboarding' : '/intro')` | Leaves 404 |
| `join.tsx:40` | `Continue` (`कायम रखें` / `जारी रखें`) | Valid referral or fallback | Saves `pending-referral` (`storage.set`) if valid `ref` | Routes to `/wallet/referral`, `/onboarding`, or `/register` |
| `(auth)/intro.tsx:99` | `EN / हिन्दी` toggle pill | Always enabled | `setLanguage('EN' \| 'HI')` | Updates `i18next` pre-signup |
| `(auth)/intro.tsx:151` | `Continue` / `Get Started` | Always enabled | Advances FlatList slide or `router.push('/register')` | Slide state or Push |
| `(auth)/intro.tsx:152` | `I already have an account` | Always enabled | `router.push('/login')` | Navigates to login |
| `AuthForm.tsx:91` | Back button | Always | `canGoBack() ? back() : replace('/intro')` | Auth navigation |
| `AuthForm.tsx:134` | `Forgot password?` | Login mode | `Linking.openURL('mailto:' + support.email + '...')` | External mail or error alert |
| `AuthForm.tsx:138` | `Sign In` / `Sign Up` | Guarded by `busy`, Zod validated | `POST /v1/auth/{login,register}`, clears `pending-referral`, syncs intro lang | Root Stack auto-redirects |
| `AuthForm.tsx:150` | `Continue with Google` | Native only & `auth.methods.google` | `googleIdToken()` -> `POST /v1/auth/firebase` | `FirebaseUnavailable` alert or form error |
| `AuthForm.tsx:151` | `Phone OTP` | Native only & `auth.methods.phoneOtp` | `router.push('/phone')` | Phone auth route |
| `AuthForm.tsx:158` | Switch Login/Register link | Always | `router.replace(isLogin ? '/register' : '/login')` | Toggles mode |
| `AuthForm.tsx:165-166` | Terms & Privacy links | `legal.links.{termsUrl,privacyUrl}` | `Linking.openURL(...)` | External browser |
| `(auth)/phone.tsx:73` | `Send Code` | Disabled `< 10` digits | `sendPhoneCode('+91' + digits)` | Reveals OTP input |
| `(auth)/phone.tsx:79` | `Verify` | Disabled `< 6` chars | `confirmPhoneCode()` -> `POST /v1/auth/firebase` | Session auto-redirects |
| `(auth)/phone.tsx:80` | `Change number` | OTP sent stage | Resets `sent=false`, clears `code` & `error` | Local form state |
| `onboarding.tsx:271` | Back arrow (`onboarding.back`) | `step === 'details'`, disabled if `busy` | Returns to `'audience'` step | Updates `step` |
| `onboarding.tsx:318-319` | Language pills | Unreachable (`'language'` not in `STEPS`, `FE-005`) | `setLanguage('EN' \| 'HI')` | Unreachable dead branch |
| `onboarding.tsx:323-325` | Audience cards (`SCHOOL`, `EXAM`) | `'audience'` step | Sets `audience`, clears exam selection | Persists draft |
| `onboarding.tsx:336, 343, 349, 368` | Class `6..12`, Board chips, Exam checkboxes | `'details'` step | Updates `classLevel`, `board`, `examIds` | Persists draft |
| `onboarding.tsx:388, 422` | DOB Input & Guardian consent checkbox | Visible when `!user?.dateOfBirth`; checkbox shown for minors | `parseDobInfo(dob, adultAge)`, toggles `consent` | Unblocks Finish button |
| `onboarding.tsx:431, 437, 456` | Practice goal toggle + Target Year / Daily Question pills | Toggle reveals goal panel | Sets `targetYear`, `goal` (`10/25/50/100`) | Persists draft |
| `onboarding.tsx:471, 484` | Invite code toggle & Input | Toggle reveals input | Normalizes uppercase alphanumeric `<= 10` | Sent as `referralCode` on save |
| `onboarding.tsx:505` | `Continue` / `Finish` (`onboarding.submit`) | Disabled if `!canNext \|\| busy` | `PATCH /v1/me/onboarding`, removes draft & `pending-referral` | Opens celebration modal (`coinsGranted > 0`) or `/home` |
| `onboarding.tsx:542-545` | Celebration CTA (`Go to Home`) | Modal open | `router.replace('/home')` | Enters tabs |

---

## 4. Main Tabs Controls (`home`, `tests`, `arena`, `store`, `profile`)

| File:Line | Label / Control | Condition / Disabled | Action / API Call | State / Navigation |
| :--- | :--- | :--- | :--- | :--- |
| `home.tsx:753` | Notifications bell | Always | `router.push('/notifications')` | Opens inbox |
| `home.tsx:200` | Banner Play/Pause button | Disabled while `playback === 'loading'` | Toggles `home_banner_playback` in storage | Pauses/resumes 6s timer |
| `home.tsx:219, 293` | Banner Slide & Pagination dots | Active banners | Scrolls carousel or `open(b)` (`TOURNAMENT`/`SERIES`/`EXAM`/`URL`) | Deep links or `Linking.openURL` |
| `HeroCarousel.tsx:277, 296, 410, 452` | Hero slide, video play/mute, pause, dots | `HERO_CAROUSEL` active slides | Video control or banner link push | Navigation / storage playback pref |
| `home.tsx:426-430, 408` | Quick Actions (`Practice`, `Contests`, `Duels`, `Mistakes`, `Results`) | Flag-gated (`store`, `tournaments`, `duels`) | Navigates to `/store`, `/arena`, `/arena?tab=duels`, `/mistakes`, `/tests` | Route push |
| `home.tsx:467` | Continue Learning card | When `d.continueCard` exists | `router.push('/exam/[id]')` if `attemptId`, else `/series/[slug]` or `/tournament/[slug]` | Resumes/opens |
| `home.tsx:532` | Recommended Practice row | When `store` or `tests` enabled | **Minor bug:** checks `Boolean(flags?.store)` (`home.tsx:534`) | Push `/store` or `/tests` |
| `WalletStrip.tsx:53,69,85,117` | Wallet pill, `Top Up`, `Rewards`, `Refer` | Wallet enabled & loaded | Navigates to `/wallet`, `/wallet/topup`, `/wallet/rewards`, `/wallet/referral` | Push |
| `home.tsx:555, 565` | Coin Balance pill & Guide `?` link | `wallet` enabled | Navigates to `/wallet` or `/wallet/guide` | Push |
| `RewardsCard.tsx:47, 116` | `Claim` daily check-in | Disabled if `!claimable \|\| busy` | `POST /v1/me/coin-rewards/daily/claim` | Sets cache `['coin-rewards']`, invalidates `['wallet']`, announces a11y |
| `PushPrompt.tsx:28-29` | `Enable` / `Maybe later` | `undetermined && !wasAsked` | `registerForPush(true)` (`POST /v1/me/devices`) or stores `tw_push_asked='1'` | Hides prompt card |
| `home.tsx:611, 338, 390` | Arena `"See all"`, Duel empty link, Exam icons | `tournaments`/`duels` flags | Navigates to `/arena` or `/arena?exam=<id>` or `/arena?tab=duels` | Push |
| `tests.tsx:90` | Segment tabs (`Tournaments`, `Series`, `History`) | Always | `setTab(x)` -> enables corresponding query | Sub-tab switch |
| `tests.tsx:32, 118, 133, 147` | My Tournament card, Empty CTAs, Attempt History card | Per tab data | Navigates to `/tournament/[slug]`, `/arena`, `/store`, or `/result/[id]` | Push |
| `arena.tsx:108` | Sub-tabs (`Tournaments`, `Duels`, `Coin Duels`, `Leagues`) | Filtered by `flags.tournaments`, `flags.duels`, `duels.paid.enabled && money.paidEntryEnabled` | `setTab(x.key)` | Tab switch |
| `arena.tsx:124-137, 191` | Status group (`live`/`upcoming`/`past`), Exam & Entry filters, `Clear filters` | On `tournaments` tab | Updates filter state -> `GET /v1/tournaments?...` | Re-queries list |
| `DuelHub.tsx:71-83` | Exam chips, `Find Match`, `Challenge Friend`, Code Input + `Join` (`>= 4` chars) | `duels` tab | `POST /v1/duels/challenge` or push `/duels/play?examId|join` | Matchmaking/host |
| `CoinDuels.tsx:65,70,74,155` | Offer `Join`/`Resume`, Shortfall top-up hint, Wallet link | Disabled if `full \|\| !canAfford \|\| busy` | `POST /v1/duels/paid/offers/:id/join` -> `/duels/play?paid=1...`, or `emitPetIntent('coin_shortfall')` | Escrowed match |
| `MarketplaceHeader.tsx:69-241` | Back-to-Store, Saved filter pill, Wallet chip, `<PetHelpButton>`, Search input, Clear search, Filter badge, Recent/Popular suggestion pills | Store screen | `setQ`, `setForceBrowse`, `router.push('/wallet')`, `setFilterOpen(true)` | Filters & browse transitions |
| `DiscountEventBanner.tsx`, `ExamCategoryStrip.tsx`, `MarketplaceBannerCarousel.tsx`, `ProductShelf.tsx`, `FilterBottomSheet.tsx` | Event promo cards, Exam tiles (`All Exams` modal), Slide arrows/dots, Shelf `View All`/arrows, Buffered Filter Apply/Reset chips | Store marketplace & browse | `updateFilters`, `handleToggleBookmark` (`POST /v1/store/series/:slug/bookmark`), `router.push('/series/[slug]')` | Bookmark optimistic toggle + cache invalidation |
| `store.tsx:559, 590-700, 762` | `Browse All`, Quick-Filter Chips (6), `Clear all`, Grid/List toggle, `Load More` | `store.tsx` browse/marketplace | `setForceBrowse`, `updateQuickFilter`, `clearAllFilters`, `setViewMode`, `fetchNextPage()` | Paginated catalog query |
| `profile.tsx:101-158` | Row links (`Analysis`, `Wallet`, `Referral`, `Orders`, `Notifications`, `Settings`, `Privacy`, `Support`, `Sign Out`) | Conditional Wallet/Referral flags; destructive Confirm before `logout()` | Navigates to respective routes or runs `logout()` | Push / Sign-out |

---

## 5. Commerce, Exam, Results, Tournament, Duels, Wallet & Account Controls

| Screen | Interactive Controls (`file:line`) | Key Actions, Guards & APIs |
| :--- | :--- | :--- |
| **`series/[slug].tsx`** | Back (`:281`), Bookmark heart (`:296`, `POST .../bookmark`), Free Sample jump (`:354`), Coupon input/Apply/Chips (`:489,498,514`, `GET .../quote`), Star ratings `1..5` + Review Inputs + `Submit Review` (`:584-623`, `POST .../reviews`), `TestCard` Start/Resume (`TestCard.tsx:62`, `POST /v1/tests/:id/attempts`), `Unlock / Buy` (`:696`), Confirm modal Cancel / Pay Coins / `Top Up` (`:720,831-844`, `POST .../purchase`), Unlocked modal `Continue Practice` (`:874`). | Coupon handles errors with missing `errors.unknown` (`:160`, `FE-005`). Sufficient balance executes purchase & invalidates 5 queries; shortfall jumps to `/wallet/topup?returnTo=...`. |
| **`Checkout.tsx`** | WebView Close (`:312`), UPI Intent interceptor (`:334`), Check Status (`:345,428`), Backdrop/Sheet close (`:355,365`), `MOCK` Pay Success/Fail (`:407-408`, `POST /v1/payments/mock/:id/pay`), Razorpay Web (`:413`, loads `checkout.razorpay.com` -> `POST /v1/payments/razorpay/verify`), Native Hosted URL (`:420`). | Polls `/v1/me/orders/:id` every `3s` + `AppState`; emits `payment_failed` Pet intent on failures/cancels. |
| **`exam/check.tsx`** | Consent checkbox (`:308`), `Agree & Start Test` / `Check again` (`:333`), `Cancel` (`:335`, bare `router.back()`). | Runs attestation (`fetchChallenge` + Play Integrity / App Attest), integrity report, network speed (`measureNetwork`), OS permissions + ML Kit/WebRTC face count, `POST /v1/proctor/preflight`, connects LiveKit, starts test/tournament attempt. |
| **`exam/[attemptId].tsx`** | Notice OK (`:68`), `Start Now` (`:230`, `POST .../begin`), Back (`:231`, bare `router.back()`), Close/Exit (`:593`), Live Stream Resume (`:629`), Scrollable Question Strip (`:646`), Numeric `<TextInput>` (`:666`), Option selector (`:682`), Mark Review (`:706`), Clear Response (`:711`), Prev (`:720`), Palette trigger (`:724`), Next (`:728`), Submit (`:730,733`), Palette Modal grid (`:740,754`), Confirm Submit/Keep Going (`:770-771`), Confirm Exit Stay/Submit (`:782-783`), Language EN/HI (`:806`). | Autosaves pending answers (`PUT .../answers`, `10s` interval) + offline storage backup; AppState/beforeRemove send `POST .../events`; `submit()` removes storage backup & replaces route with `/result/[attemptId]`. |
| **`result/[attemptId].tsx`**, **`analysis.tsx`**, **`mistakes.tsx`** | `View Leaderboard` (`result:89` -> `/tournament/[slug]/results`), `Done` (`result:109` -> `replace('/tests')`), `<ReviewItem>` expand accordions (`ReviewItem.tsx:41`), `Review Mistakes` card (`analysis:52` -> `/mistakes`). | Read-only result/analytics surfaces; `result/[attemptId]` ignores passed `auto` query param (`FE-006`). |
| **`tournament/[slug]/*` & `TournamentActions.tsx`** | Back (`index:180`), Share (`index:187`), `<Expandable>` text (`index:41`), Cancel Registration (`Actions:124`, `POST .../cancel`), Dynamic Primary CTA (`Actions:130`: `register` -> `POST .../register`, `start` -> `POST .../attempt`, `viewResults` -> `/results`), Results Review (`results:121`), Appeal (`results:125` -> `/support/new`), `Verify` link (`results:135` -> `Linking.openURL`). | Captures `PROCTOR_CHECK_REQUIRED` on start -> `/exam/check`; countdown expiry auto-invalidates queries every `3s`. |
| **`duels/play.tsx`** | Error Back (`:200`), Share Invite Code (`:217`), Leave Paid Room (`:228`), Cancel (`:237`), Option cards (`:293`, emits `duel:answer`), Finished Close (`:332`), Rematch Accept (`:377`), Decline (`:378`), Request Rematch (`:384`), Back to Arena (`:394`). | `beforeRemove` confirms forfeit & emits `duel:forfeit`; unmount leaves paid HTTP room or queue. |
| **`wallet/*` (7 routes)** | `wallet/index`: Guide link (`:87`), TopUp/Rewards/MyRewards/Referral actions (`:95-98`), Referral CTA (`:117`), `NextGoal` (`CoinTools:35`), Txn filters `all/in/out` (`:129`), `Load More` (`:151`). `topup`: Pack radio (`:168`), Add DOB (`:151`), `Pay` (`:208`). `rewards`: Kind filter chips (`:48-49`), Card press (`:77`). `reward/[id]`: Variant chips (`:132`), UPI/Address inputs (`:140-155`), Add DOB (`:170`), `Redeem` (`:181`). `redemptions`: Copy code (`:96`), Cancel PENDING (`:112`). `referral`: Copy (`:213`), Share (`:223`), Claim Input + `Apply` (`:326,335`). `guide`: Step Action buttons (`:51`). | All coin purchases/redemptions carry client `idempotencyKey`; `topup` sanitizes `returnTo` and regenerates key on non-transient `ApiError`; `redemptions` copies code via `expo-clipboard`. |
| **`orders/*`, `support/*`, `notifications*`, `settings`, `privacy`** | `orders`: Receipt row (`orders/index:41`), Share (`orders/[id]:55`), Need Help (`:90` -> prefilled `/support/new`). `support`: Contact email link (`index:50`), New Ticket (`:64`), Ticket row (`:71`), FAQ toggle (`Faq:22`), `support/new`: Category chips (`:55`), Inputs & `Send` (`:60-63`), `support/[id]`: Reply Input & Send (`:65-66`). `notifications`: Settings gear (`:47`), Category chips (`:62-63`), Notification row (`:78` -> `openLink`). `notification-settings`: Enable/OS Settings (`:50,52`), Category switches (`:66`). `settings`: Name/Goal/DOB/Guardian checkbox (`:189-254`), `Save` (`:277`), Language EN/HI (`:285`), Companion Retry & 6 Switches (`:305,316`). `privacy`: `Export Data` (`:76`, Blob/`Share`), `Delete Account` (`:81`, `POST /v1/me/delete-request` -> `/support/[id]`). | All validated with loading/busy locks; optimistic toggles in `notification-settings` & `settings` Pet prefs revert on API failure. |

---

## 6. Verification & Summary Statistics

- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**).
- **Traced Totals:** `44` route/layout files, `29` component files, `120+` distinct user interactive controls traced end-to-end (`<= 0` dead/unhandled click stubs among mounted screens, aside from the server-driven Pet `/practice` deep link [`FE-001`], unreachable `'language'` onboarding step [`FE-005`], unused `CoinConverter` export, and missing i18n keys [`FE-005`]).

## 7. Related Documents
- [Page State Matrix](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/PAGE-STATE-MATRIX.md)
- [Complete Route Inventory](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/COMPLETE-ROUTE-INVENTORY.md)
- [API & Realtime Integration](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/API-INTEGRATION.md)
