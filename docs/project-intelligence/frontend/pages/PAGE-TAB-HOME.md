# Home Tab Page (`(tabs)/home.tsx`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Documents `apps/mobile/src/app/(tabs)/home.tsx` (952 lines) and every embedded module (`HeroCarousel`, `Banners`, `EventAds`, `WalletStrip`, `RewardsCard`, `NextGoal`, `PushPrompt`, `TournamentCard`, `LearningProgress`, `QuickActions`, `ContinueCard`) in actual rendering order across both single-column compact/medium and dual-column expanded viewports.

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/(tabs)/home.tsx` | 952 | 1–952 |
| `apps/mobile/src/components/HeroCarousel.tsx` | 603 | 1–603 |
| `apps/mobile/src/components/WalletStrip.tsx` | 327 | 1–327 |
| `apps/mobile/src/components/RewardsCard.tsx` | 234 | 1–234 |
| `apps/mobile/src/components/CoinTools.tsx` | 139 | 20–47 |
| `apps/mobile/src/components/PushPrompt.tsx` | 39 | 1–39 |
| `apps/mobile/src/components/TournamentCard.tsx` | 134 | 45–134 |

---

## 2. Page Identity

- **Name:** `Home`
- **Route:** `/home`
- **Source File:** `apps/mobile/src/app/(tabs)/home.tsx:1-952`
- **Parent Layout:** `TabsLayout` (`(tabs)/_layout.tsx:44`)
- **Entry Points:** Default post-onboarding destination (`index.tsx:8`, `onboarding.tsx:544`), Home tab icon, `+not-found.tsx:11`
- **Data Fetch:** `GET /v1/home` (`queryKey: ['home']`, `refetchInterval: 30_000`, `home.tsx:707-711`); child widgets fetch `GET /v1/wallet`, `GET /v1/wallet/rewards`, and `GET /v1/me/coin-rewards` conditionally.
- **Pet Integration:** `usePetPage({ route: '/home', pageKey: 'home', scrollKey: 'home' })` (`home.tsx:701`), `usePetScrollContainer('home', 0)` (`home.tsx:702`), plus 18 distinct `PetAnchor` IDs covering greeting, XP, coins, guide, notifications, continue card, quick actions, daily progress, hero carousel, wallet strip, rewards, goal, banners, event ads, tournaments, missions, exams, leaderboard, push prompt, and retry.

---

## 3. Complete Visual Structure (Rendering Order)

### 3.1 Fixed Top Header (`home.tsx:740-763`, `tight = windowWidth < 400`)
1. Left brand block: Amber square trophy emblem (`40x40`, or `34x34` when `tight`) + `"Testwise"` (`size={tight ? 18 : 20}`).
2. Right action strip (`flexWrap: 'nowrap'`, `gap: 6`):
   - Conditional `<PetHelpButton label />` wrapped in `PetAnchor id="home.overview"` (shown only when `petAvailable === true`, `home.tsx:746-750`).
   - Conditional `<CoinPill />` (shown when `config?.['wallet.settings']?.enabled === true`, `home.tsx:548-571`):
     - Left pill tap (`home.coins`): `CoinIcon` + formatted `available` balance (`–` while loading) -> `/wallet`
     - Vertical hairline divider -> Right `?` button (`home.coinGuide`) -> `/wallet/guide`
   - Notifications bell button (`home.notifications`, `38x38` circle): red unread badge (`> 9 ? '9+' : unreadNotifications`) -> `/notifications`.

### 3.2 Body States (`home.tsx:765-874`)
- **Loading (`isLoading`):** `<Loading />`
- **Error or missing data (`error || !data`):** `<PetAnchor id="home.retry"><ErrorState error={error} onRetry={refetch} /></PetAnchor>`
- **Compact / Medium Single-Column Layout (`width < 1024`, `home.tsx:818-872`):**
  1. `greetingBlock` (`home.tsx:719-736`): `"Hi {firstName}"` (adaptive font size `19`/`21`/`24` based on `firstName.length`) + subtitle `"What would you like to do today?"` + XP pill (`home.xp`: `"{data.xp} XP"`).
  2. Conditional `ContinueCard` (`data.continueLearning[0]`, `home.tsx:461-484`): dark `#0F1B3D` card with title, green progress bar, `"done of total done"`, and amber circular play icon.
  3. `QuickActions` (`home.tsx:418-459`): 2-column grid of tiles filtered by `config?.['features.flags']`:
     - `practice` (`store !== false`, blue -> `/store`)
     - `contest` (`tournaments !== false`, amber -> `/arena`)
     - `battle` (`duels !== false`, violet -> `/arena?tab=duels`)
     - `mistakes` (always shown, green -> `/mistakes`)
     - `results` (always shown, sky blue -> `/tests`)
  4. `LearningProgress` (`home.tsx:487-545`): Daily goal card (`"Today: X / Y Qs"`, `"Done"` when `answered >= goal`, amber/green progress bar, XP to next level derived via `levelForXp`, `"Practice ->"` CTA routing to `/store` if `features.flags.store` else `/tests`).
  5. Conditional `HeroCarousel` (`HeroCarousel.tsx:49-471`, when any banner has `placement === 'HERO_CAROUSEL' && active`): Full-width dark-scrimmed media slider with 7s auto-rotation (paused on hover, focus-visible, offscreen, app background, reduced motion, dragging, or video playback), persistent pause/play + slide dots controls (`home_hero_carousel_playback` storage key), per-slide `expo-av` `<Video>` toggle, and optional `interactiveOverlay` (`COUNTDOWN`, `PROGRESS`, `CTA`).
  6. Conditional `WalletStrip` (`WalletStrip.tsx:23-155`, when `wallet.settings.enabled && wallet`): Warm daylight panel with available coin balance + rupee worth, `"Wallet >"` pill button, Purchased / Earned / On hold 3-column split, and conditional 3-action dock (`Top up` if `topUpEnabled`, `Redeem` + `"Ready"` tag if `redemptionsEnabled`, `Refer & Earn` + `+{bonus}` tag if `referral.settings.enabled`).
  7. Conditional `RewardsCard compact` (`RewardsCard.tsx:19-132`, when `gamification.coins.enabled && wallet.enabled && automaticCoinGrantsEnabled`): Warm amber check-in banner with `"Claim +N"` button when claimable; collapses into a 1-row `"Daily check-in · Streak N · Claimed"` strip once claimed today.
  8. Conditional `HomeGoal` / `NextGoal` (`CoinTools.tsx:24-47`, when `wallet.enabled && redemptionsEnabled && w.data` and active in-stock rewards exist): Progress row toward nearest un-afforded or redeemable reward -> `/wallet/rewards`.
  9. Conditional `EventAds` (`home.tsx:301-321`): Timed promotional event banners expiring automatically via `setTimeout` (`receivedAt + ad.activeForMs > now`), rendered with `Banners` (`eventAds` disables auto-rotation).
  10. Conditional `Banners` (`home.tsx:49-299`): Promotional slider (`6s` auto-rotation persisted to `home_banner_playback`), image/gradient cards, playback pause/play + dot bar.
  11. Dynamic server-ordered `data.sections` (`home.tsx:585-691`, skipping `'CONTINUE_LEARNING'`):
      - `'LIVE_TOURNAMENTS'`: Section header + `"See all >"` (`/arena`) + horizontal `TournamentsRail` (`TournamentCard` carousel, or `"No contests right now"` empty card with `"Quiz battles ->"` / `"Compete ->"` link).
      - `'DAILY_MISSIONS'`: Card listing mission rows (done checkmark or `+N XP`, progress bar when `!m.done && m.target > 1`).
      - `'POPULAR_EXAMS'`: 3-column (`<480px`) or 4-column exam icon grid (`<= 8` exams) -> pushes `/arena?exam=id`.
      - `'LEADERBOARD'`: Shown only when `config?.['features.flags']?.leaderboards` is truthy and non-empty (`slice(0, 5)`), dark `#1F2937` card highlighting `e.isMe`.
  12. `PushPrompt` (`PushPrompt.tsx:11-34`): Shown once on native devices when OS notification permission is `'undetermined'` and `tw_push_asked !== '1'`; renders `"Turn on notifications"` (`registerForPush(true)`) and `"Not now"` (`storage.set('tw_push_asked', '1')`).

- **Expanded 2-Column Workspace (`width >= 1024`, `home.tsx:779-817`):**
  - Left `mainCol` (`flex: 1.55`): `greetingBlock`, `ContinueCard`, `QuickActions`, `HeroCarousel`, `EventAds`, `Banners`, and `mainSections` (excludes `CONTINUE_LEARNING` & `DAILY_MISSIONS`).
  - Right `sideCol` (`width: 360` fixed): `LearningProgress`, `WalletStrip`, `RewardsCard compact`, `HomeGoal`, `DAILY_MISSIONS` section (moved here from main feed), and `PushPrompt`.

---

## 4. Interaction Tracing Summary & Known Issues

- **Banner Click Routing (`home.tsx:182-187`, `HeroCarousel.tsx:225-235`):** Supports `TOURNAMENT -> /tournament/[slug]`, `SERIES -> /series/[slug]`, `URL -> Linking.openURL(...)`, and `EXAM -> /arena` (in `HeroCarousel`, passes `{ exam: b.linkTarget }` if present; in `Banners`, pushes plain `'/arena'`).
- **Localization Bug (`FE-005`):**
  - `home.tsx:564-565` calls `t('coinGuide.title', { coin: 'coins' })` with hardcoded lowercase `'coins'` instead of `useCoinName()` (showing English `'coins'` even in Hindi UI accessibility labels).
  - `home.tsx:530, 534, 538` checks truthiness `config?.['features.flags']?.store ? '/store' : '/tests'`, whereas `arena.tsx:43-44` and `QuickActions` at `home.tsx:426` treat `store !== false` (undefined defaults enabled). If `config` is missing/partial, `LearningProgress` points to `/tests` while `QuickActions` points to `/store`.
- **Note on Roadmap / PracticeModule (`FE-001`):** No PracticeMode card or Roadmap section exists on Home. `"Practice tests"` (`home.actions.practice`) navigates to `/store` (Test Series Marketplace).

- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)
