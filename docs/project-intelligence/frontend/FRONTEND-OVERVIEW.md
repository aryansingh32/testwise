# Student App Frontend Overview (`apps/mobile`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

High-level capability inventory and functional map of the Testwise Student App (`apps/mobile`), synthesized directly from all 44 route/layout files in `src/app/`, all 29 components in `src/components/`, all 24 utility/proctor modules in `src/lib/`, `src/i18n/`, `src/theme/`, and integration points into `src/pet/`.

### Source Files Inspected

| Group | File Count | Inspected Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/**/*` | 44 files | 100% of every file |
| `apps/mobile/src/components/**/*` | 29 files | 100% of component modules & props |
| `apps/mobile/src/lib/**/*` | 24 files | 100% of every file |
| `apps/mobile/src/i18n/*`, `src/theme/*` | 5 files | `en.ts`, `hi.ts` (key/param AST parity), `index.ts`, `tokens.ts`, `web.ts` |
| `apps/mobile/src/pet/*` (integration boundary) | Key surfaces | `PetProvider.tsx`, `PetBubble.tsx`, `intelligence.ts`, `anchors.tsx`, `intent.ts`, `PetPreview.tsx`, `position.ts` |

---

## 2. Codebase Footprint & Domain Modules

| Functional Domain | Routes | Key UI Components | Feature Gate / Backend Link | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Root, Gate & Onboarding** | `_layout.tsx`, `+html.tsx`, `+not-found.tsx`, `index.tsx`, `join.tsx`, `onboarding.tsx` | `WebShell`, `AlertHost`, `Reveal`, `Glow`, `Sparkle` | Public `/v1/app/config`, `/v1/me/onboarding`, `/v1/catalog/exams` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Authentication** | `(auth)/_layout`, `intro.tsx`, `login.tsx`, `register.tsx`, `phone.tsx` | `AuthForm` | `config['auth.methods']`, `/v1/auth/{login,register,firebase}` (Google & Phone OTP native-only) | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Student Home & Discovery** | `(tabs)/home.tsx` | `HeroCarousel`, `WalletStrip`, `RewardsCard(compact)`, `PushPrompt`, `TournamentCard`, `SeriesCard` | `/v1/home`, `features.flags` (`tournaments`, `duels`, `store`, `leaderboards`, `dailyMissions`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Competitive Arena (Contests, Duels, Leagues)** | `(tabs)/arena.tsx`, `tournament/[slug]/index.tsx`, `tournament/[slug]/results.tsx`, `duels/{index,challenge/[id],play}.tsx` | `TournamentCard`, `TournamentActions`, `DuelHub`, `CoinDuels`, `Avatar`, `MotionCue` | `/v1/tournaments*`, Socket.IO `/duels`, `/v1/duels/*`, `/v1/duels/paid/*`; hidden if `!flags.tournaments && !flags.duels` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Test Series Storefront & Checkout** | `(tabs)/store.tsx`, `series/[slug].tsx` | `MarketplaceHeader`, `MarketplaceBannerCarousel`, `DiscountEventBanner`, `ExamCategoryStrip`, `ProductShelf`, `FilterBottomSheet`, `SeriesCard`, `TestCard`, `ReviewItem`, `CheckoutSheet` | `/v1/store/*`, `/v1/payments/*`, Razorpay Web SDK / Native WebView; tab hidden if `flags.store === false` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Exam Player & Proctoring** | `exam/check.tsx`, `exam/[attemptId].tsx`, `result/[attemptId].tsx`, `(tabs)/tests.tsx`, `analysis.tsx`, `mistakes.tsx` | `TestCard`, `ReviewItem`, `Header`, `DetailState` | `/v1/tests/*`, `/v1/attempts/*`, `/v1/proctor/*`, Socket.IO `/proctor`, LiveKit WebRTC, `modules/device-integrity` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Coins Wallet, Rewards & Referrals** | `wallet/{index,topup,rewards,reward/[id],redemptions,referral,guide}.tsx` | `BalanceCard`, `TxnRow`, `CoinIcon`, `CoinTools` (`NextGoal`, `EarnWays`, `CoinConverter`), `RewardsCard`, `CheckoutSheet` | `/v1/wallet/*`, `/v1/referral/*`, `wallet.settings`, `referral.settings`, `policy.age`, `crm.copy.{wallet,referral}` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Profile, Orders, Support, Settings & Privacy** | `(tabs)/profile.tsx`, `orders/{index,[id]}.tsx`, `support/{index,new,[id]}.tsx`, `notifications.tsx`, `notification-settings.tsx`, `settings.tsx`, `privacy.tsx` | `Header`, `DetailState`, `Card`, `Switch` | `/v1/me/{orders,tickets,notifications,notification-settings,preferences,export,delete-request}`, `/v1/pet/{me,preferences}`, `/v1/support/faqs` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Practice & Learning Roadmap** | *(None in `apps/mobile/src/app/`)* | *(None; helper utilities `apps/mobile/src/lib/animated.ts` & `apps/mobile/src/pet/rng.ts` are active across UI/Pet motion)* | Backend `/v1/practice/*` (`PracticeModule`, 14 endpoints); Pet hints still emit `/practice?...` (`FE-001`) | `NOT_IMPLEMENTED` / `BACKEND_ONLY` |

---

## 3. Core User Flows

```mermaid
flowchart LR
    Launch["Launch /"] --> AuthCheck{"Signed in?"}
    AuthCheck -- No --> Intro["(auth)/intro -> login | register | phone"]
    AuthCheck -- Yes --> OnbCheck{"user.onboarded?"}
    OnbCheck -- No --> Onb["/onboarding (Audience + Details + DOB + Optional Goal/Referral)"]
    OnbCheck -- Yes --> Home["(tabs)/home"]
    Home --> Store["(tabs)/store -> series/[slug] -> TestCard"]
    Home --> Arena["(tabs)/arena -> tournament/[slug] | duels/play"]
    Store --> ProctorCheck{"PROCTOR_CHECK_REQUIRED?"}
    Arena --> ProctorCheck
    ProctorCheck -- Yes --> Check["exam/check (Device, Attest, Network, Media, LiveKit)"]
    ProctorCheck -- No --> Player["exam/[attemptId] (Instructions -> Timed Player)"]
    Check --> Player
    Player --> Submit["result/[attemptId] -> analysis / mistakes / tournament/results"]
```

---

## 4. Platform, Localization & Verification Summary

- **Design Dualism:** Daylight light theme (`#FFFFFF` / `#F6F7F9`) across Home, Store, My Tests, Wallet, Profile, and Settings; Dark Navy Arena theme (`#0B1530` -> `#050A1A`) across Onboarding, Arena, Tournament Detail/Results, Live Duels, and Maintenance/Session Gate overlays (`tokens.ts:48-80`).
- **Accessibility & Touch Discipline:** `MIN_TOUCH_TARGET = 48` (`ui.tsx:24`), `AppText` enforces Devanagari font & `>= 1.6` line-height in Hindi (`ui.tsx:53`), `WebShell` enforces `font-size: 16px` input zoom protection and `prefers-reduced-motion` (`theme/web.ts:9, 30-32`), and `Motion.tsx` honours OS reduced-motion settings.
- **Verification:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**). Static check `pnpm --filter @testwise/mobile test:api && pnpm --filter @testwise/mobile typecheck` passed (`20/20` unit tests across `3` suites; `tsc --noEmit` `0` errors).
- **Major Discoveries (`FE-001`..`FE-006`):**
  1. `FE-001` (`BROKEN` Pet link / `NOT_IMPLEMENTED` feature): Backend `PracticeModule` & Roadmap UI are completely missing in `apps/mobile/src/`, yet Pet server hints route students to `/practice?...` (`+not-found.tsx`).
  2. `FE-002` (`PARTIALLY_IMPLEMENTED` V5 questions): Rich Question Bank V5 fields (`contentBlocks`, `passage`, `solutionBlocks`, `solutionImageUrl`, `solutionDetails`, `misconceptionTags`) are omitted by `exam/[attemptId].tsx` and `ReviewItem.tsx`.
  3. `FE-003` (`CONFIGURED_BUT_NOT_CONSUMED`): `crm.copy.home`, `crm.copy.store`, and `features.flags.hindiContent` are configured in `packages/shared/src/config.ts` and ignored on the client.
  4. `FE-004` (`BROKEN` start language): `exam/[attemptId].tsx:253` initializes `Player` `lang` from `paper.language` instead of `startLang`.
  5. `FE-005` (`BROKEN`/`LEGACY` i18n): Missing keys `errors.unknown` (`series/[slug].tsx:160`) and `duels.cancelled` (`duels/play.tsx:121`); 78 unused/dynamic keys in `en.ts`/`hi.ts`; `settings.tsx`, `onboarding.tsx`, `join.tsx`, `exam/check.tsx` contain inline bilingual strings bypassing `i18next`.
  6. `FE-006` (`PARTIALLY_IMPLEMENTED` / minor): `Avatar` ignores `uri: _uri` (`ui.tsx:259`); `store.tsx:226` sets Pet `pageKey: 'practice'`; `wallet/index.tsx:89` uses English-only `coinNameEn`; `home.tsx:564-565` hardcodes `{ coin: 'coins' }`; `result/[attemptId].tsx:18` ignores `auto` param.

## 5. Related Documents
- [Frontend Architecture](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/FRONTEND-ARCHITECTURE.md)
- [Complete Route Inventory](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/COMPLETE-ROUTE-INVENTORY.md)
- [Component Inventory](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/COMPONENT-INVENTORY.md)
- [Button & Interaction Matrix](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/BUTTON-AND-INTERACTION-MATRIX.md)
- [Page State Matrix](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/PAGE-STATE-MATRIX.md)
