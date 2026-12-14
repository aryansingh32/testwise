# Navigation Architecture & Routing Guards (`apps/mobile`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Exhaustive static trace of Expo Router stack protection guards (`_layout.tsx`), responsive tab bar / rail adaptation (`(tabs)/_layout.tsx`, `AnimatedTabBar.tsx`), URL deep-linking handlers (`push.ts`, `links.ts`, `join.tsx`, `duels/*`, `topup.tsx`, banners), navigation back/forfeit guards (`exam/[attemptId].tsx`, `duels/play.tsx`), and fallback routing (`Header.tsx`, `+not-found.tsx`).

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/_layout.tsx` | 222 | 161–180 |
| `apps/mobile/src/app/(tabs)/_layout.tsx` | 58 | 1–58 |
| `apps/mobile/src/app/(auth)/_layout.tsx` | 8 | 1–8 |
| `apps/mobile/src/app/index.tsx` | 9 | 1–9 |
| `apps/mobile/src/app/join.tsx` | 45 | 1–45 |
| `apps/mobile/src/app/+not-found.tsx` | 12 | 1–12 |
| `apps/mobile/src/lib/routes.ts` | 2 | 1–2 |
| `apps/mobile/src/lib/links.ts` | 9 | 1–9 |
| `apps/mobile/src/lib/push.ts` | 120 | 85–105 |
| `apps/mobile/src/components/AnimatedTabBar.tsx` | 154 | 1–154 |
| `apps/mobile/src/components/Header.tsx` | 74 | 1–74 |

---

## 2. Session-Gated Stack Architecture

```mermaid
flowchart TD
    Stack["SessionStack (_layout.tsx:161-179)"] --> Common["Always mounted: index, +not-found, join"]
    Stack --> P1["Stack.Protected guard={!user} -> (auth) stack (intro, login, register, phone)"]
    Stack --> P2["Stack.Protected guard={!!user} -> onboarding (gestureEnabled:false)"]
    Stack --> P3["Stack.Protected guard={!!user?.onboarded} -> (tabs) + 27 STUDENT_ROUTES"]
    P3 --> Tabs["(tabs) navigator: home, arena, tests, store, profile"]
    P3 --> Locked["gestureEnabled:false screens: exam/check, exam/[attemptId], duels/play"]
```

- **Auth Protection (`_layout.tsx:168-177`, `(auth)/_layout.tsx:4-7`, `(tabs)/_layout.tsx:27-28`):** Uses Expo Router `Stack.Protected` declarative guards PLUS redundant `<Redirect>` checks inside `(auth)/_layout.tsx` and `(tabs)/_layout.tsx` so deep links cannot mount stale screens when tokens load or clear.
- **Unprotected Exception (`join.tsx`):** `join` is **not** inside `(auth)` or `STUDENT_ROUTES`; it renders regardless of auth status, captures `ref` into storage `'pending-referral'`, and routes via `Continue`: signed-in onboarded -> `/wallet/referral`, signed-in un-onboarded -> `/onboarding`, signed-out -> `/register`.
- **Gesture & Exit Locks:**
  - `onboarding` (`_layout.tsx:172`), `exam/check`, `exam/[attemptId]`, and `duels/play` (`_layout.tsx:176`) disable swipe-back (`gestureEnabled: false`).
  - `exam/[attemptId].tsx` intercepts `navigation.addListener('beforeRemove')` while in `Player` to force confirmation / submission (`confirmExit` dialog).
  - `duels/play.tsx:171-181` intercepts `navigation.addListener('beforeRemove')` during `intro` or `question` to prompt forfeit and emit `duel:forfeit`.

---

## 3. Adaptive Tab Bar / Navigation Rail (`(tabs)/_layout.tsx`, `AnimatedTabBar.tsx`)

| Aspect | Compact (`width < 768`) | Medium/Expanded (`width >= 768`) | Source Citation |
| :--- | :--- | :--- | :--- |
| **Position & Geometry** | `bottom` tab bar (`height: 64`, `paddingTop: 6`, `minHeight: 60` row + bottom safe inset) | Fixed `left` vertical rail (`width: 112`, `minHeight: 64` per tab, vertical safe padding) | `(tabs)/_layout.tsx:26, 39-41`, `AnimatedTabBar.tsx:34, 87-105, 142-148` |
| **Indicator Style** | Animated horizontal amber pill sliding (`translateX`) beneath active tab | Active pill background highlight (`colors.pill`) directly on rail button | `AnimatedTabBar.tsx:60, 108-110, 128` |
| **Theme Cross-Fade** | Light (`#FFFFFF`) cross-fades to Arena dark (`#0A1230`) when `focusedRoute.name === 'arena'` (`200ms` cubic easing, `useNativeDriver: Platform.OS !== 'web'`) | Same plate cross-fade along `borderRightWidth` | `AnimatedTabBar.tsx:15-18, 38, 46-58` |
| **Feature-Flag Tab Hiding** | `arena` tab sets `href: null` when `flags?.tournaments === false && flags?.duels === false`; `store` tab sets `href: null` when `flags?.store === false`; `AnimatedTabBar` filters out `options.href === null` | Identical filtering on rail | `(tabs)/_layout.tsx:50, 54`, `AnimatedTabBar.tsx:35` |
| **Pet Integration** | Wraps entire bar in `<PetAnchor id="nav.bar" />` and each tab button in `<PetAnchor id="nav.<name>" />` | Same anchors with `rail` layout | `AnimatedTabBar.tsx:67, 89, 100` |

---

## 4. Deep Linking, Back Fallbacks & Open-Redirect Protections

1. **Scheme & Entry (`app.json:5, 114`):** `scheme: "testwise"`, plus web SPA routing (`output: "single"`).
2. **Push Tap Navigation (`push.ts:85-98`):** Reads cold-launch (`getLastNotificationResponseAsync`) and warm (`addNotificationResponseReceivedListener`) notification `data.link`, delays `300ms` so navigation tree mounts, then calls `openLink(data.link)`.
3. **Server Link Router (`lib/links.ts:5-9`):** Routes in-app paths starting with `/` via `router.push(...)` and external `http(s)://` links via `Linking.openURL(...)` (used by `notifications.tsx:78` and `push.ts:89`).
4. **Banner Link Routers (`HeroCarousel.tsx:226-234`, `home.tsx:182-186`, `MarketplaceBannerCarousel.tsx:34-48`):**
   - `TOURNAMENT` -> `/tournament/[slug]`
   - `SERIES` -> `/series/[slug]`
   - `EXAM` -> `/arena` (`home.tsx` / `HeroCarousel`) or `/store?examId=...` (`MarketplaceBannerCarousel`)
   - `URL` -> internal `/` paths (`MarketplaceBannerCarousel`) or external `Linking.openURL`.
5. **Duel Deep-Link Redirectors:** `/duels` (`duels/index.tsx:5`) -> `/arena?tab=duels`; `/duels/challenge/[id]` (`duels/challenge/[id].tsx:6`) -> `/duels/play?host=id`.
6. **Sanitized `returnTo` on `/wallet/topup` (`topup.tsx:24-29`):** Regex `isSafeReturnTo` strictly rejects `..` and allows only `/arena`, `/store`, `/wallet(/rewards(/[id]))`, or `/(series|tournament)/[slug]` before calling `router.replace(returnTo)`.
7. **Cold Deep-Link Back Recovery (`Header.tsx:34`):** Every pushed header executes `router.canGoBack() ? router.back() : router.replace(fallback)`. **Minor gap (`duels/play.tsx:200,237,394`, `exam/[attemptId].tsx:231`, `exam/check.tsx:335`):** Custom back buttons on those screens call bare `router.back()` without `canGoBack()` fallback!
8. **Pet Broken Practice Deep-Link (`FE-001`):** `PetProvider.tsx:3748-3754` pushes unvalidated `act.route` strings (`router.push(target as never)`); server-generated `/practice?mode=...` lands on `+not-found.tsx`.

---

## 5. Verification Status & Related Documents
- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**).
- **Related Documents:**
  - [Frontend Architecture](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/FRONTEND-ARCHITECTURE.md)
  - [Complete Route Inventory](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/COMPLETE-ROUTE-INVENTORY.md)
  - [Root, Index, Join & +not-found](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-ROOT-AND-FALLBACKS.md)
