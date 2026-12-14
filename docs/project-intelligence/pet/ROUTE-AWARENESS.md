# Pet Route Awareness & Mode Enforcement

- **Title:** Canonical Page Registry, Route Modes, Protected Task Locking & Screen Integration
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Documents how Twi identifies the current route, sub-tab, and visual theme across mobile/web screens, and enforces `'blocked'`, `'quiet_help_only'`, and `'contextual_full'` modes.

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Role |
|---|---:|---|---|
| `packages/shared/src/pet-registry.ts` | 762 | 1–762 | `PET_PAGE_REGISTRY`, matchers, mode/theme helpers |
| `packages/shared/src/pet.ts` | 2,610 | 1,750–1,780 | `petRouteMatches`, `petProtectedRoute` |
| `apps/mobile/src/pet/PetProvider.tsx` | 4,157 | 266–402, 675–900 | `usePetPage`, `PetHelpButton`, `usePathname()` fallback |
| `apps/mobile/src/app/**` (all screen files) | — | Checked all `.tsx` via `rg`/`find` | `usePetPage` / `PetHelpButton` mount verification |
| `apps/admin/src/pages/PetStudio.tsx` | 3,405 | 720–735 | Studio route datalist label |
| `apps/admin/src/components/PetStudioPanels.tsx` | 3,897 | 345–358 | `RouteDatalist` comment |

---

## 2. Three-Tier Route Mode Policy

Every route in `PET_PAGE_REGISTRY` (`packages/shared/src/pet-registry.ts`, verified `40` entries total) resolves to one of three `PetRouteMode` policies:

| Mode | Count | Companion Behavior |
|---|---:|---|
| **`blocked`** | **10** | Companion completely hidden (`engine.setBlocked(true)`), `PetHelpButton` returns `null`, zero unsolicited bubbles, zero tutorials, zero peeking, zero commercial nudges. Protects authentication/splash flows, live proctored exams, device checks, and not-found fallback. |
| **`quiet_help_only`** | **6** | Companion will **not** proactively speak, walk, peek, or launch automatic tutorials (`decisionEngine` blocks unsolicited/promo nudges unless user explicitly taps `PetHelpButton` or triggers an explicit user intent where policy allows). Used on focused transactional or active battle routes (`/onboarding`, `/join`, `/duels/play`, `/wallet/topup`, `/wallet/reward/:id`, `/orders/:id`). |
| **`contextual_full`** | **24** | Full proactive capabilities allowed (greetings, first-visit tutorials, scroll hints, idle peeking, study/contest/commercial suggestions, contextual assistant menu), subject to `decisionEngine` budgets, user preferences, and safety gates. |

---

## 3. Complete `PET_PAGE_REGISTRY` Route Inventory (40 Entries)

Derived verbatim from `packages/shared/src/pet-registry.ts`:

- **Blocked (`10`):** `/` (`L31`), `/intro` (`L40`), `/login` (`L49`), `/register` (`L58`), `/phone` (`L67`), `/+not-found` (`L76`), `/duels` (`L298`), `/duels/challenge/:id` (`L307`), `/exam/check` (`L357`), `/exam/:attemptId` (`L366`). *(Note: `/duels` and `/duels/challenge/:id` are redirect wrappers to `/arena` and `/duels/play` respectively).*
- **Quiet Help Only (`6`):** `/onboarding` (`L85`, dark), `/join` (`L104`), `/duels/play` (`L316`, dark), `/wallet/topup` (`L462`), `/wallet/reward/:id` (`L497`), `/orders/:id` (`L566`).
- **Contextual Full (`24`):**
  - Core Tabs: `/home` (`L116`), `/store` (`L168`), `/arena` (`L229`, dark), `/tests` (`L338`), `/profile` (`L580`, dark)
  - Learning & Results: `/series/:slug` (`L203`), `/tournament/:slug` (`L261`, dark), `/tournament/:slug/results` (`L283`, dark), `/result/:attemptId` (`L375`), `/analysis` (`L395`), `/mistakes` (`L410`)
  - Wallet & Orders: `/wallet` (`L422`), `/wallet/guide` (`L443`), `/wallet/rewards` (`L480`), `/wallet/redemptions` (`L513`), `/wallet/referral` (`L528`), `/orders` (`L553`)
  - Support, Notifications & Settings: `/support` (`L603`), `/support/new` (`L618`), `/support/:id` (`L630`), `/notifications` (`L643`), `/notification-settings` (`L657`), `/settings` (`L670`), `/privacy` (`L685`).

### Helper Functions (`packages/shared/src/pet-registry.ts` & `pet.ts`)
- `normalizePetRoute(raw)` strips query strings/hashes and trailing slashes.
- `matchPetRoutePattern(pattern, route)` matches exact patterns or `:param` dynamic segments (plus `*` in `petRouteMatches`).
- `resolvePetPageEntry(route)` looks up the canonical registry entry.
- `petProtectedRoute(route)` (`packages/shared/src/pet.ts:1758`) strictly blocks exams (`/exam/*`), live duel gameplay (`/duels/play`), checkout/orders (`/orders/*`), top-up (`/wallet/topup`), auth (`/intro`, `/login`, `/register`, `/phone`), and `/support*` from commercial promotions — note that `/support`, `/support/new`, `/support/:id` are `contextual_full` for **help** (`PetHelpButton` & FAQ), yet protected from **promotions** by `petProtectedRoute()` and `promotionPolicy.ts` (`openTicketsCount` / `protected_task`).

---

## 4. Client Route Binding (`usePetPage` vs. `usePathname()`)

1. Screens call `usePetPage({ route, pageKey, subTab, viewState, scrollKey, dark, mode })` (`PetProvider.tsx:298-322`), pushing live page metadata into `PetProvider` without remounting the overlay.
2. Screens that omit `usePetPage` (`(auth)/*`, `exam/check`, `exam/[attemptId]`, `duels/index`, `duels/challenge/[id]`) rely on `usePathname()` inside `PetProvider` -> `petRouteMode(pathname)` -> `'blocked'`, guaranteeing Twi stays `HIDDEN` even on unannotated blocked routes.
3. On dark-themed screens (`/arena`, `/profile`, `/onboarding`, `/duels/play`, `/tournament/:slug/*`), `isPetDarkRoute` / `dark: true` passes `dark` styling into `PetBubble` and `PetHelpButton`.

---

## 5. Gaps & Inconsistencies Found

- **`PET-010` Registry Count Label Drift:** `PetStudio.tsx:725` and `PetStudioPanels.tsx:346` describe `PET_PAGE_REGISTRY` in UI labels/comments as `"44-route"`, whereas the array in `packages/shared/src/pet-registry.ts` actually has **40** entries (`10 + 6 + 24`).
- **`PET-010` Store `pageKey` Mismatch:** `apps/mobile/src/app/(tabs)/store.tsx:226-232` passes `pageKey: 'practice'` (`route: '/store'`), while `PET_PAGE_REGISTRY` (`pet-registry.ts:168-174`) defines `pageKey: 'store'`.
- **`PET-001` Missing `/practice` Route:** `PetService.getContext()` emits `/practice?...` recommendations (`pet.service.ts:2731-2831`), but `/practice` is missing from both `apps/mobile/src/app/` and `PET_PAGE_REGISTRY`.

---

## 6. Related Documents

- [PET-PAGE-COVERAGE.md](./PET-PAGE-COVERAGE.md) | [COMMERCIAL-POLICIES.md](./COMMERCIAL-POLICIES.md) | [POSITIONING-AND-ANCHORS.md](./POSITIONING-AND-ANCHORS.md) | [../user-flows/PET-JOURNEYS.md](../user-flows/PET-JOURNEYS.md)
