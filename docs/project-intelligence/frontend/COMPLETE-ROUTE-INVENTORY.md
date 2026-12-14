# Complete Route Inventory (`apps/mobile/src/app`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

100% file-by-file inventory of all **44** route and layout files in `apps/mobile/src/app/` mapped against Expo Router segments, `lib/routes.ts` (`STUDENT_ROUTES`, **27** routes), session guards (`_layout.tsx:161-179`), Pet companion page registration (`usePetPage`), deep-linking capabilities, and corresponding per-page documentation.

### Source Files Inspected
- All 44 files under `apps/mobile/src/app/` (`100%` of lines read)
- `apps/mobile/src/lib/routes.ts` (`1–2`)
- `apps/mobile/src/app/_layout.tsx` (`1–222`)
- `apps/mobile/src/app/(tabs)/_layout.tsx` (`1–58`)

---

## 2. Structural Breakdown (44 Files)

- **Root & Special Files (4):** `_layout.tsx`, `+html.tsx`, `+not-found.tsx`, `index.tsx`
- **Top-Level Unprotected/Special Route Files (2):** `(auth)/_layout.tsx` + 4 `(auth)/*` auth screens; `join.tsx` (unlisted in `STUDENT_ROUTES` -> accessible both logged-out and signed-in!); `onboarding.tsx` (protected `!!user`)
- **Tab Layout & Tab Screens (6):** `(tabs)/_layout.tsx` + 5 tab screens (`home`, `arena`, `tests`, `store`, `profile`)
- **Registered `STUDENT_ROUTES` Screens (27):** Declared in `apps/mobile/src/lib/routes.ts:2` and mounted inside `<Stack.Protected guard={!!user?.onboarded}>` at `_layout.tsx:174-177`.
- *Total check:* `4` root/special + `1` onboarding + `1` join + `5` auth + `6` tabs + `27` student routes = **44 files**.

---

## 3. Master Route Inventory Table

| # | Route Path / Segment | Source File (`apps/mobile/src/app/...`) | LOC | Layout / Guard | Theme | Pet `pageKey` (`mode`) | Per-Page Documentation | Status |
| ---: | :--- | :--- | ---: | :--- | :--- | :--- | :--- | :--- |
| 1 | Root Layout | `_layout.tsx` | 222 | Root `SafeAreaProvider` + `Gate` + `SessionStack` | Light/Arena Gate | Provides `<PetProvider>` | [PAGE-ROOT-AND-FALLBACKS.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-ROOT-AND-FALLBACKS.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 2 | Web HTML Shell | `+html.tsx` | 35 | Static web `<html lang="en">` wrapper | `#0B1530` | *(None — HTML doc)* | [PAGE-ROOT-AND-FALLBACKS.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-ROOT-AND-FALLBACKS.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 3 | `/+not-found` | `+not-found.tsx` | 12 | Always registered in `SessionStack` (`_layout.tsx:167`) | Light | `not_found` (`blocked`) | [PAGE-ROOT-AND-FALLBACKS.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-ROOT-AND-FALLBACKS.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 4 | `/` | `index.tsx` | 9 | Redirect gate -> `/intro`, `/onboarding`, or `/home` | N/A | *(None)* | [PAGE-ROOT-AND-FALLBACKS.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-ROOT-AND-FALLBACKS.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 5 | `/join?ref=` | `join.tsx` | 45 | Unprotected public stack route (stores `pending-referral`) | Dark Arena | `join` (`quiet_help_only`) | [PAGE-ROOT-AND-FALLBACKS.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-ROOT-AND-FALLBACKS.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 6 | Auth Stack | `(auth)/_layout.tsx` | 8 | `Stack.Protected guard={!user}` + `<Redirect>` | Light | *(None)* | [PAGE-AUTH.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-AUTH.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 7 | `/intro` | `(auth)/intro.tsx` | 173 | `(auth)` (`!user`) | Light | *(None)* | [PAGE-AUTH.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-AUTH.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 8 | `/login` | `(auth)/login.tsx` | 5 | `(auth)` (`!user`) | Light | *(None)* | [PAGE-AUTH.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-AUTH.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 9 | `/register` | `(auth)/register.tsx` | 5 | `(auth)` (`!user`) | Light | *(None)* | [PAGE-AUTH.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-AUTH.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 10 | `/phone` | `(auth)/phone.tsx` | 92 | `(auth)` (`!user`); blocked on web / `!phoneOtp` | Light | *(None)* | [PAGE-AUTH.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-AUTH.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 11 | `/onboarding` | `onboarding.tsx` | 591 | `Stack.Protected guard={!!user}`, gesture disabled | Dark Arena + sheet | `onboarding` (`quiet_help_only`) | [PAGE-ONBOARDING.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-ONBOARDING.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 12 | Tabs Shell | `(tabs)/_layout.tsx` | 58 | `Stack.Protected guard={!!user?.onboarded}` + `<Redirect>` | Dynamic bottom/rail | Tab anchors `nav.*` | [PAGE-TAB-HOME.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-TAB-HOME.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 13 | `/home` | `(tabs)/home.tsx` | 952 | `(tabs)` (`user?.onboarded`) | Light | `home` (`active`) | [PAGE-TAB-HOME.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-TAB-HOME.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 14 | `/arena` | `(tabs)/arena.tsx` | 228 | `(tabs)`; hidden when `!tournaments && !duels` | Dark Arena | `arena` (`subTab: tab`) | [PAGE-TAB-ARENA.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-TAB-ARENA.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 15 | `/tests` | `(tabs)/tests.tsx` | 185 | `(tabs)` (`user?.onboarded`) | Light | `tests` (`subTab: tab`) | [PAGE-TAB-TESTS.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-TAB-TESTS.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 16 | `/store` | `(tabs)/store.tsx` | 912 | `(tabs)`; hidden when `flags.store === false` | Light | `practice` *(mis-keyed!)* | [PAGE-TAB-STORE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-TAB-STORE.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 17 | `/profile` | `(tabs)/profile.tsx` | 178 | `(tabs)` (`user?.onboarded`) | Light | `profile` | [PAGE-TAB-PROFILE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-TAB-PROFILE.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 18 | `/series/[slug]` | `series/[slug].tsx` | 1,221 | `STUDENT_ROUTES` | Light | `series_detail` | [PAGE-SERIES-DETAIL.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-SERIES-DETAIL.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 19 | `/tournament/[slug]` | `tournament/[slug]/index.tsx` | 354 | `STUDENT_ROUTES` | Dark Arena | `contest_detail` | [PAGE-TOURNAMENT.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-TOURNAMENT.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 20 | `/tournament/[slug]/results` | `tournament/[slug]/results.tsx` | 164 | `STUDENT_ROUTES` | Dark Arena | `contest_results` | [PAGE-TOURNAMENT.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-TOURNAMENT.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 21 | `/duels` | `duels/index.tsx` | 6 | `STUDENT_ROUTES` (redirects to `/arena?tab=duels`) | Redirect | *(None)* | [PAGE-DUELS.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-DUELS.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 22 | `/duels/challenge/[id]` | `duels/challenge/[id].tsx` | 7 | `STUDENT_ROUTES` (redirects to `/duels/play?host=id`) | Redirect | *(None)* | [PAGE-DUELS.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-DUELS.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 23 | `/duels/play` | `duels/play.tsx` | 426 | `STUDENT_ROUTES`; `gestureEnabled: false` | Dark Arena | `duels_play` (`blocked` in Q) | [PAGE-DUELS.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-DUELS.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 24 | `/exam/check` | `exam/check.tsx` | 344 | `STUDENT_ROUTES`; `gestureEnabled: false` | Light | *(None — suppressed)* | [PAGE-EXAM-CHECK.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-EXAM-CHECK.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 25 | `/exam/[attemptId]` | `exam/[attemptId].tsx` | 849 | `STUDENT_ROUTES`; `gestureEnabled: false` | Light | *(None — suppressed)* | [PAGE-EXAM-PLAYER.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-EXAM-PLAYER.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 26 | `/result/[attemptId]` | `result/[attemptId].tsx` | 124 | `STUDENT_ROUTES` | Light | `result_detail` | [PAGE-RESULT-ANALYSIS-MISTAKES.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-RESULT-ANALYSIS-MISTAKES.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 27 | `/analysis` | `analysis.tsx` | 112 | `STUDENT_ROUTES` | Light | `analysis` | [PAGE-RESULT-ANALYSIS-MISTAKES.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-RESULT-ANALYSIS-MISTAKES.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 28 | `/mistakes` | `mistakes.tsx` | 37 | `STUDENT_ROUTES` | Light | `mistakes` | [PAGE-RESULT-ANALYSIS-MISTAKES.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-RESULT-ANALYSIS-MISTAKES.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 29 | `/wallet` | `wallet/index.tsx` | 187 | `STUDENT_ROUTES` | Light | `wallet` | [PAGE-WALLET-AND-REWARDS.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-WALLET-AND-REWARDS.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 30 | `/wallet/topup` | `wallet/topup.tsx` | 234 | `STUDENT_ROUTES` | Light | `wallet_topup` (`quiet_help_only`) | [PAGE-WALLET-AND-REWARDS.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-WALLET-AND-REWARDS.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 31 | `/wallet/rewards` | `wallet/rewards.tsx` | 108 | `STUDENT_ROUTES` | Light | `wallet_rewards` | [PAGE-WALLET-AND-REWARDS.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-WALLET-AND-REWARDS.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 32 | `/wallet/reward/[id]` | `wallet/reward/[id].tsx` | 207 | `STUDENT_ROUTES` | Light | `wallet_reward_detail` (`quiet_help_only`) | [PAGE-WALLET-AND-REWARDS.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-WALLET-AND-REWARDS.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 33 | `/wallet/redemptions` | `wallet/redemptions.tsx` | 122 | `STUDENT_ROUTES` | Light | `wallet_redemptions` | [PAGE-WALLET-AND-REWARDS.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-WALLET-AND-REWARDS.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 34 | `/wallet/referral` | `wallet/referral.tsx` | 419 | `STUDENT_ROUTES` | Light | `wallet_referral` | [PAGE-WALLET-AND-REWARDS.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-WALLET-AND-REWARDS.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 35 | `/wallet/guide` | `wallet/guide.tsx` | 71 | `STUDENT_ROUTES` | Light | `wallet_guide` | [PAGE-WALLET-AND-REWARDS.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-WALLET-AND-REWARDS.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 36 | `/orders` | `orders/index.tsx` | 61 | `STUDENT_ROUTES` | Light | `orders` | [PAGE-ORDERS-AND-SUPPORT.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-ORDERS-AND-SUPPORT.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 37 | `/orders/[id]` | `orders/[id].tsx` | 95 | `STUDENT_ROUTES` | Light | `order_detail` (`quiet_help_only`) | [PAGE-ORDERS-AND-SUPPORT.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-ORDERS-AND-SUPPORT.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 38 | `/support` | `support/index.tsx` | 101 | `STUDENT_ROUTES` | Light | `support` | [PAGE-ORDERS-AND-SUPPORT.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-ORDERS-AND-SUPPORT.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 39 | `/support/new` | `support/new.tsx` | 75 | `STUDENT_ROUTES` | Light | `support_new` | [PAGE-ORDERS-AND-SUPPORT.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-ORDERS-AND-SUPPORT.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 40 | `/support/[id]` | `support/[id].tsx` | 82 | `STUDENT_ROUTES` | Light | `support_ticket` | [PAGE-ORDERS-AND-SUPPORT.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-ORDERS-AND-SUPPORT.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 41 | `/notifications` | `notifications.tsx` | 100 | `STUDENT_ROUTES` | Light | `notifications` | [PAGE-SETTINGS-NOTIFICATIONS-PRIVACY.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-SETTINGS-NOTIFICATIONS-PRIVACY.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 42 | `/notification-settings` | `notification-settings.tsx` | 80 | `STUDENT_ROUTES` | Light | `notification_settings` | [PAGE-SETTINGS-NOTIFICATIONS-PRIVACY.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-SETTINGS-NOTIFICATIONS-PRIVACY.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 43 | `/settings` | `settings.tsx` | 349 | `STUDENT_ROUTES` | Light | `settings` | [PAGE-SETTINGS-NOTIFICATIONS-PRIVACY.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-SETTINGS-NOTIFICATIONS-PRIVACY.md) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 44 | `/privacy` | `privacy.tsx` | 87 | `STUDENT_ROUTES` | Light | `privacy` | [PAGE-SETTINGS-NOTIFICATIONS-PRIVACY.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-SETTINGS-NOTIFICATIONS-PRIVACY.md) | `IMPLEMENTED_SOURCE_VERIFIED` |

---

## 4. Expected-But-Absent Routes & Unreachable Targets

| Expected Route | Evidence of Reference | Finding in `apps/mobile/src/app/` | Status |
| :--- | :--- | :--- | :--- |
| `/practice` (`/practice?mode=...`, `/practice?sessionId=...`) | Emitted by `apps/api/src/pet/pet.service.ts:2731-2829`; handled by `PetProvider.tsx:3753` (`router.push`); backed by 14 endpoints in `apps/api/src/practice/practice.controller.ts` | **No file** in `apps/mobile/src/app/`! Tapping Pet Practice recommendation navigates to `+not-found.tsx` (`FE-001`). | `NOT_IMPLEMENTED` / `BROKEN` |
| `/roadmap` / Roadmap UI | `PET_PAGE_REGISTRY` / practice roadmap backend concepts | **Absent** from `apps/mobile/src/`. | `NOT_IMPLEMENTED` |

---

## 5. Verification Status & Related Documents
- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**) — Exact 44-file filesystem enumeration matches `_layout.tsx` + `lib/routes.ts` 1:1.
- **Related Documents:**
  - [Navigation Architecture](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/NAVIGATION-ARCHITECTURE.md)
  - [Page State Matrix](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/PAGE-STATE-MATRIX.md)
  - [Button & Interaction Matrix](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/BUTTON-AND-INTERACTION-MATRIX.md)
