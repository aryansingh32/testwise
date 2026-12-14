# Frontend State Management (`apps/mobile`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Complete inventory of client-side state layers: React Context (`SessionProvider`, `PetProvider`, `PetAnchor`), TanStack React Query server cache (query keys, stale time, polling intervals, invalidation graphs, optimistic updates), cross-screen `useSyncExternalStore` / listener buses (`AlertHost`, `telemetry.ts`, `intent.ts`, `live.ts`), `AsyncStorage` / `SecureStore` / `localStorage` persistence, and public `AppConfig` runtime feature consumption.

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/_layout.tsx` | 222 | 38, 182–220 |
| `apps/mobile/src/lib/session.tsx` | 196 | 1–196 |
| `apps/mobile/src/lib/api.ts` | 351 | 199–351 |
| `apps/mobile/src/lib/storage.ts` | 39 | 1–39 |
| `apps/mobile/src/lib/alert.tsx` | 59 | 1–59 |
| `apps/mobile/src/pet/intent.ts` | 65 | 1–65 |
| `packages/shared/src/config.ts` | 691 | 1–691 |
| All 44 `src/app/` & 29 `src/components/` | Full | React Query key & storage key AST sweep |

---

## 2. State Layer Architecture

```mermaid
flowchart LR
    Disk["SecureStore / localStorage + Cookies"] -->|loadTokens / storage.get| SessionCtx["SessionProvider Context (user, config, language, ready, sessionUnavailable)"]
    SessionCtx -->|auth & user.onboarded| QueryCache["TanStack QueryClient (staleTime:30s, retry<=2 if ApiError.transient)"]
    QueryCache -->|invalidateQueries / refetchInterval| Screens["Route Screens & Hooks"]
    Screens -->|emitPetIntent / Alert.alert / enqueue| Stores["In-Memory Event Buses (intent, AlertHost, Telemetry, LiveKit, DuelSocket)"]
```

---

## 3. Session Context (`lib/session.tsx`)

`SessionProvider` exposes `{ ready, user, sessionUnavailable, sessionRecovering, config, configError, language, login, loginWithFirebase, register, logout, onboard, setLanguage, reloadConfig, retrySession, refreshUser }` (`session.tsx:10-28`):
- **Single-flight Session Restoration (`restoreUser`, `:68-86`):** Deduplicates concurrent `/v1/me` calls via `restoreInProgress.current`. If `/v1/me` fails AND `loadTokens()` still returns saved tokens (i.e., transient outage, NOT terminal 401 refresh rejection), keeps tokens intact and sets `sessionUnavailable = true` (`Gate` shows retry/logout screen rather than signing out a mid-exam student).
- **Optimistic Language Switching with Sequence Guard (`setLanguage`, `:166-184`):** Immediately flips `i18next` and React state, increments `languageRequestId`, and calls `PATCH /v1/me/preferences` if signed in; ignores out-of-order responses and rolls back on failure.
- **Sign-Out Cleanup (`logout`, `:154-161` & `setSignedOutHandler`, `:89-93`):** Unregisters push + Firebase (`Promise.allSettled`), clears `tw_session`, sets `user = null`, and calls `qc.clear()`.

---

## 4. TanStack React Query Cache Inventory

Configured in `_layout.tsx:183-191`: `staleTime: 30_000`, `retry: (failures, error) => failures < 2 && error instanceof ApiError && error.transient`, plus React Native `AppState -> focusManager.setFocused(s === 'active')` (`_layout.tsx:38`).

| Query Key | Owner(s) | Polling / Type | Primary Invalidations / Optimistic Updates |
| :--- | :--- | :--- | :--- |
| `['home']` | `home.tsx` | Standard query | Invalidated by `series/[slug]`, `TournamentActions`, `notifications`, `settings` |
| `['store-marketplace']` | `store.tsx` | Standard query | Invalidated by `store.tsx` bookmark toggle, `series/[slug]` view/purchase/bookmark/review |
| `['store-browse', ...]` | `store.tsx` | `useInfiniteQuery` (`page` param) | Invalidated by `store.tsx` bookmark toggle & `series/[slug]` purchase/bookmark |
| `['series', slug]` | `series/[slug].tsx` | Standard query | Invalidated by `store.tsx` bookmark, `series/[slug]` purchase/bookmark/review, `TestCard` (`['series']`) |
| `['catalog-exams']` | `arena.tsx`, `profile.tsx`, `onboarding.tsx`, `DuelHub.tsx` | Unauthenticated catalog | Read-only shared reference cache |
| `['tournaments', query]` | `arena.tsx` | 20s when tab active & urgent | Invalidated on `useTournamentClock` expiry (`3s` interval) |
| `['tournament', slug]` | `tournament/[slug]/index.tsx` | 20s if non-closed | Invalidated by `TournamentActions.refresh()` & `useTournamentClock` |
| `['tournament-me', slug]` | `TournamentActions.tsx` | 20s if non-closed | Subscribed by `tournament/[slug]/index.tsx` cache listener for funnel telemetry; invalidated on clock expiry |
| `['tournament-results', slug]` | `tournament/[slug]/results.tsx` | 20s when `LIVE` | Pull-to-refresh |
| `['my-tournaments']`, `['my-series']`, `['my-history']` | `tests.tsx` | Lazy (`enabled: tab === ...`) | `my-tournaments` invalidated by `TournamentActions`; `my-series` by `series/[slug]` purchase |
| `['analytics']` | `profile.tsx`, `analysis.tsx` | Standard query | Refetched on pull/mount |
| `['mistakes']` | `mistakes.tsx` | Standard query | Refetched on retry |
| `['result', attemptId]` | `result/[attemptId].tsx` | Standard query | Static completed result |
| `['paid-duels']` | `CoinDuels.tsx` | **8s** poll | Invalidated by `CoinDuels.join` and `duels/play` (`paid:cancelled`, `duel:finished`) |
| `['duel-profile']`, `['duel-history']`, `['duel-leaderboard']` | `DuelHub.tsx` | Standard query | Invalidated by `duels/play` on `duel:finished` |
| `['wallet']`, `['rewards']` | `Wallet.tsx` (`useWallet`, `useRewards`) | Standard query | `wallet` invalidated by `topup`, `series/[slug]`, `TournamentActions`, `redemptions`, `referral`, `reward/[id]`, `RewardsCard`, `CoinDuels`, `duels/play`, `settings` |
| `['wallet-txns']` | `wallet/index.tsx` | `useInfiniteQuery` (`50`/page) | Invalidated by `topup`, `redemptions`, `reward/[id]` |
| `['coin-packs']`, `['redemptions']`, `['referral-stats']`, `['coin-rewards']` | `topup`, `redemptions`, `referral`, `RewardsCard` | Standard query | Optimistic `setQueryData` on daily claim (`RewardsCard.tsx:34`) |
| `['orders']`, `['order', id]` | `orders/index.tsx`, `orders/[id].tsx` | Standard query | Pull-to-refresh |
| `['faqs']`, `['tickets']`, `['ticket', id]` | `support/*` | `ticket` polls **6s** | `['tickets']` invalidated by `support/new` & `PetProvider` bug report (`PetProvider.tsx:3523`) |
| `['notifications']`, `['notification-settings']` | `notifications.tsx`, `notification-settings.tsx` | Standard query | Optimistic toggle on `notification-settings` (`PUT` rollback via `refetch`); reading marks all read & invalidates `['home']` |
| `['pet-me']` | `settings.tsx`, `PetProvider` | Standard query | Optimistic single-key update in `settings.tsx:115-126` |

---

## 5. Persistent Local Storage Inventory (`storage.ts` + Memory/DOM Stores)

| Key | Persistence Layer | Writer(s) | Reader(s) & Cleanup |
| :--- | :--- | :--- | :--- |
| `tw_session` | `SecureStore` / `localStorage` | `api.ts:224` (`saveSession`) | `api.ts:208, 230` (`loadTokens`, `clearSession`) |
| `tw_visitor_id` / `tw_vid` | `SecureStore`/`localStorage` + Web Cookie (`1y`) | `api.ts:47, 63, 76` | `api.ts:25, 68, 90` |
| `tw_install_id` | `SecureStore` / `localStorage` | `proctor/identity.ts:20` | `proctor/identity.ts:17` |
| `tw_attest_key:${userId}` | `SecureStore` | `proctor/attest.ts:64, 72` | `proctor/attest.ts:56, 69, 76` (iOS App Attest keyId + confirmed flag) |
| `tw_push_token`, `tw_push_asked` | `SecureStore` / `localStorage` | `push.ts:51, 63`, `PushPrompt.tsx:29` | `push.ts:42, 79, 82` |
| `tw_device_fp`, `tw_telemetry_session` | `SecureStore` / `localStorage` / Web `sessionStorage` | `telemetry.ts:106, 132, 146, 155` | `telemetry.ts:95, 121, 140` |
| `pending-referral` | `SecureStore` / `localStorage` | `join.tsx:22` | `AuthForm.tsx:34, 63`, `onboarding.tsx:177, 237`, `referral.tsx:70, 97` |
| `onboarding:draft:v1:${user.id}` | `SecureStore` / `localStorage` | `onboarding.tsx` | `onboarding.tsx:144, 236` (cleared on finish) |
| `attempt:${attemptId}:pending` | `SecureStore` / `localStorage` | `exam/[attemptId].tsx:390` | `exam/[attemptId].tsx:380, 489` (local pending answer buffer cleared on submit) |
| `home_banner_playback` / `home_hero_carousel_playback` | `SecureStore` / `localStorage` | `home.tsx:176`, `HeroCarousel.tsx:217` | `home.tsx:88`, `HeroCarousel.tsx:90` |
| `store_recent_searches_v1` | `SecureStore` / `localStorage` | `store.tsx:296` | `store.tsx:149, 303` |
| `pet_session_id`, `pet_${id}`, `pet_behavior_${id}`, `pet_greeting_${id}`, `pet_weekly_promos_${id}`, `guide_dismissed_v2_${id}_${page}`, Pet learning/psych/cap keys | `SecureStore` / `localStorage` | `PetProvider.tsx`, `collectiveLearning.ts`, `psychologyProfiler.ts`, `revenueOptimizer.ts` | Preserves companion preferences, greeting timestamps, tour dismissals, promo caps |

---

## 6. Public `AppConfig` Consumption Matrix (`packages/shared/src/config.ts`)

Out of **19** public (`public: true`) keys in `CONFIG_REGISTRY`:
- **Consumed by `apps/mobile/src/` (16 keys):** `pet.published`, `auth.methods`, `policy.money`, `policy.age`, `app.status`, `features.flags` (`tournaments`, `duels`, `store`, `leaderboards`, `dailyMissions`), `exam.integrity`, `legal.links`, `support.contact`, `duels.settings`, `wallet.settings`, `referral.settings`, `crm.copy` (`wallet.redeemNotice`, `referral.heroTitle`/`heroSubtitle`), `duels.paid`, `gamification.coins`, `proctoring.policy`.
- **`CONFIGURED_BUT_NOT_CONSUMED` (`FE-003`):**
  - Top-level keys `results.policy`, `gamification.xp`, `gamification.missions` have `0` direct reads in `apps/mobile/src/` (their effects are projected through `/v1/home`, `/v1/me`, and `/v1/tournaments/:slug/results`).
  - Specific subkeys explicitly provided for student copy/toggles with **zero** readers in `apps/mobile/src/`: `crm.copy.home`, `crm.copy.store`, and `features.flags.hindiContent`.

## 7. Verification Status & Related Documents
- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**).
- **Related Documents:**
  - [Frontend Architecture](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/FRONTEND-ARCHITECTURE.md)
  - [API & Realtime Integration](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/API-INTEGRATION.md)
  - [Page State Matrix](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/PAGE-STATE-MATRIX.md)
