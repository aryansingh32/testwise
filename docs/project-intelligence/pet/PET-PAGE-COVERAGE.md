# Pet Page & Anchor Coverage Audit

- **Title:** Route-by-Route Inventory of Mobile Screens, `usePetPage`, `PetHelpButton`, `PET_PAGE_REGISTRY` & `PET_ANCHOR_CATALOG`
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` with `BROKEN` `/practice` server deep-link omission (`PET-001`) and `pageKey` / label drifts (`PET-010`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Cross-references every screen file in `apps/mobile/src/app/`, every `usePetPage` & `PetHelpButton` mount, every `<PetAnchor>` component mount, `PET_PAGE_REGISTRY` (`40` entries), and `PET_ANCHOR_CATALOG` (`258` anchors across `30` groups).

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Role |
|---|---:|---|---|
| `packages/shared/src/pet-registry.ts` | 762 | 1–762 | Canonical 40 routes & 258 anchors |
| `apps/mobile/src/app/**` (all `.tsx` routes) | — | Inspected all route/component mounts (`rg`) | Verified `usePetPage`, `PetHelpButton`, `<PetAnchor>` |
| `apps/mobile/src/components/{Header,AnimatedTabBar,HeroCarousel,WalletStrip,RewardsCard,SeriesCard,DuelHub,CoinDuels}.tsx` & `store/*` | — | Inspected `<PetAnchor>` mounts (`rg`) | Shared component anchor bindings |
| `apps/api/src/pet/pet.service.ts` | 4,705 | 2,731–2,831 | Unmatched `/practice` recommendations |

---

## 2. Complete Route Coverage Matrix

### A. Tabs & Primary Student Surfaces (`contextual_full`)

| Route Pattern | Mobile Screen File | `usePetPage` Params | `PetHelpButton` | Registry Mode & Canonical Anchors |
|---|---|---|---|---|
| `/home` | `(tabs)/home.tsx:701` | `route: '/home', pageKey: 'home', scrollKey: 'home'` | Yes (`L748`, `label`) | `contextual_full` · **41** anchors (`home.*`, `nav.*`) |
| `/store` | `(tabs)/store.tsx:226` | **`pageKey: 'practice'` (drift vs `'store'`, `PET-010`)**, `subTab: browse\|marketplace` | Yes (`MarketplaceHeader.tsx:140`) | `contextual_full` · **24** anchors (`store.*`) |
| `/arena` | `(tabs)/arena.tsx:62` | `route: '/arena', dark: true, subTab` | Yes (`L101`, `dark label`) | `contextual_full` · **20** anchors (`arena.*`, `duel.*`, `coin.*`, `league.*`) |
| `/tests` | `(tabs)/tests.tsx:68` | `route: '/tests', pageKey: 'tests', subTab: tab` | Yes (`L83`, `label`) | `contextual_full` · **7** anchors (`tests.*`) |
| `/profile` | `(tabs)/profile.tsx:44` | `route: '/profile', pageKey: 'profile', scrollKey: 'profile'` | Yes (`L66`, `dark`) | `contextual_full` · **13** anchors (`profile.*`) |

### B. Learning, Contests, Wallet, Orders, Support & Settings (`contextual_full`)

| Route Pattern | Mobile Screen File | `usePetPage` + `PetHelpButton` | Registry Anchors (`PET_ANCHOR_GROUPS`) |
|---|---|---|---|
| `/series/:slug` | `series/[slug].tsx:62` | Yes + `PetHelpButton` (`L96, L294`) | `contextual_full` · **15** (`series.*`, plus dynamic `series.test.${id}`) |
| `/tournament/:slug` | `tournament/[slug]/index.tsx:63` | Yes (`dark: true`) + `PetHelpButton dark` (`L71, L185`) | `contextual_full` · **11** (`contest.*`) |
| `/tournament/:slug/results` | `tournament/[slug]/results.tsx:43` | Yes (`dark: true`) + `PetHelpButton dark` (`L50, L62`) | `contextual_full` · **4** (`ranking.*`) |
| `/result/:attemptId` | `result/[attemptId].tsx:22` | Yes + `PetHelpButton` (`L25, L30`) | `contextual_full` · **10** (`results.*`) |
| `/analysis` | `analysis.tsx:29` | Yes + `PetHelpButton` (`L33`) | `contextual_full` · **5** (`analysis.*`) |
| `/mistakes` | `mistakes.tsx:16` | Yes + `PetHelpButton` (`L20`) | `contextual_full` · **2** (`mistakes.*`) |
| `/wallet` | `wallet/index.tsx:25` | Yes + `PetHelpButton` (`L44, L48, L61`) | `contextual_full` · **10** (`wallet.*`) |
| `/wallet/guide` | `wallet/guide.tsx:24` | Yes + `PetHelpButton` (`L36`) | `contextual_full` · **8** (`coins.*`) |
| `/wallet/rewards` | `wallet/rewards.tsx:25` | Yes + `PetHelpButton` (`L34`) | `contextual_full` · **6** (`rewards.*` + dynamic `rewards.card.${id}`) |
| `/wallet/redemptions` | `wallet/redemptions.tsx:23` | Yes + `PetHelpButton` (`L27`) | `contextual_full` · **4** (`redemptions.*`) |
| `/wallet/referral` | `wallet/referral.tsx:67` | Yes + `PetHelpButton` (`L124..L182`) | `contextual_full` · **14** (`referral.*`) |
| `/orders` | `orders/index.tsx:25` | Yes + `PetHelpButton` (`L29`) | `contextual_full` · **2** (`orders.*`) |
| `/support` | `support/index.tsx:36` | Yes + `PetHelpButton` (`L44`) | `contextual_full` · **5** (`support.*`) |
| `/support/new` | `support/new.tsx:22` | Yes + `PetHelpButton` (`L48`) | `contextual_full` · **2** (`support-new.*`) |
| `/support/:id` | `support/[id].tsx:24` | Yes + `PetHelpButton` (`L45, L48`) | `contextual_full` · **3** (`support-ticket.*`) |
| `/notifications` | `notifications.tsx:25` | Yes + `PetHelpButton` (`L45`) | `contextual_full` · **4** (`notifications.*`) |
| `/notification-settings` | `notification-settings.tsx:24` | Yes + `PetHelpButton` (`L38`) | `contextual_full` · **3** (`notification-settings.*`) |
| `/settings` | `settings.tsx:38` | Yes + `PetHelpButton` (`L185`) | `contextual_full` · **5** (`settings.*`) |
| `/privacy` | `privacy.tsx:19` | Yes + `PetHelpButton` (`L70`) | `contextual_full` · **2** (`privacy.*`) |

### C. Quiet Help Only (`6` Routes)

| Route Pattern | Mobile Screen File | `usePetPage` / `PetHelpButton` | Anchors |
|---|---|---|---|
| `/onboarding` | `onboarding.tsx:135` | `mode: 'quiet_help_only', dark: true` + `PetHelpButton dark` (`L284`) | **9** (`onboarding.*`) |
| `/join` | `join.tsx:16` | `mode: 'quiet_help_only'` + conditional `{user ? <PetHelpButton /> : null}` (`L34`) | **2** (`join.*`) |
| `/duels/play` | `duels/play.tsx:76` | `usePetPage` + `PetHelpButton dark` (`L256, L333`) | **12** (`duel.waiting`, `duel.intro.*`, `duel.finished.*` + runtime `duel.question.*`) |
| `/wallet/topup` | `wallet/topup.tsx:43` | `mode: 'quiet_help_only'` + `PetHelpButton` (`L120`) | **7** (`wallet.topup.*` + `wallet.topup.pack.${id}`) |
| `/wallet/reward/:id` | `wallet/reward/[id].tsx:30` | `usePetPage` + `PetHelpButton` (`L55..L108`) | **5** (`reward.*`) |
| `/orders/:id` | `orders/[id].tsx:35` | `usePetPage` + `PetHelpButton` (`L42, L54`) | **3** (`order.*`) |

### D. Blocked Routes (`10` Entries in `PET_PAGE_REGISTRY`)
- Auth & Bootstrap: `/`, `/intro`, `/login`, `/register`, `/phone`, `/+not-found` (`+not-found.tsx:10` calls `usePetPage({ mode: 'blocked' })`; auth screens omit `usePetPage` and resolve `'blocked'` via `usePathname()`).
- Live Exams & Device Check: `/exam/check` (`exam/check.tsx`), `/exam/:attemptId` (`exam/[attemptId].tsx`) — intentionally omit `usePetPage` & `PetHelpButton`; `PetProvider` hides Twi completely.
- Redirects: `/duels` (`duels/index.tsx` -> `/arena?tab=duels`), `/duels/challenge/:id` (`duels/challenge/[id].tsx` -> `/duels/play?host=:id`).

---

## 3. Coverage Findings & Drift

1. **`PET-001` Missing `/practice` Route & Anchors:** `PetService.getContext()` (`pet.service.ts:2731-2831`) produces `/practice?sessionId=...` and `/practice?mode={REVISION,ADAPTIVE,MISTAKE}` routes with anchors `practice.resume`, `practice.revision`, `practice.adaptive`, `practice.mistakes` — **none exist** in `apps/mobile/src/app/`, `PET_PAGE_REGISTRY`, or `PET_ANCHOR_CATALOG`.
2. **`PET-010` `40` vs `"44-route"` Claim:** `PetStudio.tsx:725` and `PetStudioPanels.tsx:346` display `"44-route registry"`, whereas `PET_PAGE_REGISTRY` contains **40** entries (`10 blocked`, `6 quiet_help_only`, `24 contextual_full`), while `PET_ANCHOR_CATALOG` holds **258** anchors across **30** route groups.
3. **`PET-010` `(tabs)/store.tsx` `pageKey` Drift:** Calls `usePetPage({ route: '/store', pageKey: 'practice', ... })` (`store.tsx:228`) instead of `pageKey: 'store'`.
4. **Dynamic Anchors Beyond Static 258 Catalog:** Screens wrap per-item cards with dynamic IDs (`wallet.topup.pack.${id}`, `rewards.card.${id}`, `series.test.${id}`, `home.mission_${id}`, `duel.question.*`), which work at runtime for telemetry/anchoring while `AnchorPickerField` strictly catalogs the **258** static IDs.

---

## 4. Related Documents

- [ROUTE-AWARENESS.md](./ROUTE-AWARENESS.md) | [POSITIONING-AND-ANCHORS.md](./POSITIONING-AND-ANCHORS.md) | [LEARNING-RECOMMENDATIONS.md](./LEARNING-RECOMMENDATIONS.md)
