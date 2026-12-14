# Root Layout, HTML Shell, Index, Join & Not-Found Pages (`_layout`, `+html`, `index`, `join`, `+not-found`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

This document covers the root application shell, web HTML wrapper, entry redirector, invite landing route, and fallback 404 route inside `apps/mobile/src/app/`. Every claim is traced directly to the source files listed below and verified against `src/lib/*`, `src/components/*`, and `src/pet/*`.

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/_layout.tsx` | 222 | 1–222 |
| `apps/mobile/src/app/+html.tsx` | 35 | 1–35 |
| `apps/mobile/src/app/index.tsx` | 9 | 1–9 |
| `apps/mobile/src/app/join.tsx` | 45 | 1–45 |
| `apps/mobile/src/app/+not-found.tsx` | 12 | 1–12 |
| `apps/mobile/src/lib/routes.ts` | 2 | 1–2 |
| `apps/mobile/src/lib/session.tsx` | 196 | 1–196 |
| `apps/mobile/src/components/WebShell.tsx` | 46 | 1–46 |
| `apps/mobile/src/theme/web.ts` | 33 | 1–33 |
| `apps/mobile/src/lib/alert.tsx` | 59 | 1–59 |

---

## 2. Root Web HTML Shell — `apps/mobile/src/app/+html.tsx`

### 2.1 Page Identity
- **Name:** Web HTML Document Shell (`Root`)
- **Route:** N/A (Expo Router static web document template, `"output": "single"` per `app.json:42`)
- **Source File:** `apps/mobile/src/app/+html.tsx:1-35`
- **Parent Layout:** None (wraps rendered web app)
- **Entry Points:** Web bundler root HTML (`expo start --web` / `expo export`)
- **Platform / Auth Requirements:** `Platform.OS === 'web'` build-time only; public

### 2.2 Visual & DOM Structure (Rendering Order)
1. `<html lang="en">` (`+html.tsx:11`; runtime language attribute updated client-side on `document.documentElement.lang` in `SessionProvider` at `src/lib/session.tsx:44-46` — initially `'en'` before hydration).
2. `<head>` (`+html.tsx:12-31`):
   - UTF-8 charset, `X-UA-Compatible: IE=edge`.
   - Viewport meta: `width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content` (`+html.tsx:16`) so notched viewports extend full-bleed and virtual keyboards resize layout cleanly.
   - PWA / iOS / Android theme metadata: `theme-color="#0B1530"`, `color-scheme="light"`, description, `application-name="Testwise"`, `mobile-web-app-capable="yes"`, `apple-mobile-web-app-capable="yes"`, `apple-mobile-web-app-status-bar-style="black-translucent"`, `format-detection="telephone=no"`.
   - Static links: `/manifest.webmanifest`, `/favicon-192.png`, `/icon-512.png`.
   - `<ScrollViewStyleReset />` from `expo-router/html` (`+html.tsx:29`).
   - Inline `<style dangerouslySetInnerHTML={{ __html: GLOBAL_CSS }} />` (`+html.tsx:30`, sourced from `src/theme/web.ts:2-33`, note also injected dynamically at runtime by `WebShell` in `src/components/WebShell.tsx:25-32`).
3. `<body>{children}</body>` (`+html.tsx:32`).

### 2.3 Verification Status & Variants
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)
- **Web vs Native:** Strictly web-only (`+html.tsx` ignored on iOS/Android native builds).

---

## 3. Root Layout & App Gate — `apps/mobile/src/app/_layout.tsx`

### 3.1 Page Identity
- **Name:** `RootLayout` (with `Gate`, `SessionStack`, `TelemetryBridge`, `PushBridge`, and exported `ErrorBoundary`)
- **Route:** Root Stack (`/` wrapper)
- **Source File:** `apps/mobile/src/app/_layout.tsx:1-222`
- **Parent Layout:** None
- **Entry Points:** App entry (`"main": "expo-router/entry"` in `package.json:4`)
- **Auth / Flag / Platform Requirements:** Handles font loading, session hydration (`/v1/app/config` + `/v1/me`), maintenance/min-version enforcement, and route-level `Stack.Protected` guards.

### 3.2 Actual Implementation & Provider Hierarchy
1. **Module-level initialization (`_layout.tsx:34-38`):**
   - Calls `SplashScreen.preventAutoHideAsync()` immediately (`_layout.tsx:34`).
   - On native (`Platform.OS !== 'web'`), subscribes `AppState.addEventListener('change', s => focusManager.setFocused(s === 'active'))` (`_layout.tsx:38`) so TanStack React Query refetches stale queries when returning from background.
2. **Font Loading (`_layout.tsx:192-202`):**
   - Loads 5 weights of `Plus Jakarta Sans` (`400`, `500`, `600`, `700`, `800`) and 2 weights of `Noto Sans Devanagari` (`400`, `700`).
   - Returns `null` while `!fontsLoaded && !fontError` (`_layout.tsx:202`), keeping the splash screen visible; on `fontError`, proceeds without blocking boot.
3. **Provider Nesting (`_layout.tsx:204-220`):**
   ```
   SafeAreaProvider
     └─ WebShell (max 1180px centered column on web; passthrough on native)
         └─ QueryClientProvider (staleTime: 30_000; retry up to 2x only for ApiError.transient)
             └─ SessionProvider (bootstraps /v1/app/config + /v1/me)
                 └─ Gate (blocks boot states, maintenance, forced native updates)
                     ├─ StatusBar style="auto"
                     ├─ TelemetryBridge (global click/scroll/dwell/route/api_error capture)
                     ├─ PushBridge (native push listeners once user?.onboarded)
                     ├─ AlertHost (custom web modal queue; null on native)
                     └─ PetProvider
                         └─ SessionStack (Expo Router Stack + Stack.Protected guards)
   ```

### 3.3 Visual Structure & Blocking States in `Gate` (`_layout.tsx:67-137`)
1. **`!ready` (`_layout.tsx:75`):** Returns `null`; SplashScreen remains up until `ready` flips `true` and triggers `SplashScreen.hideAsync()` (`_layout.tsx:72`).
2. **`sessionUnavailable` (`_layout.tsx:77-101`):** Triggered in `src/lib/session.tsx:74-78` when stored tokens exist on boot (`loadTokens()` truthy) but `/v1/me` failed with a **transient** error (tokens not rejected by 400/401/403 refresh). Renders full-screen dark `arena` `<Screen>` centered column (`gap: 12`) with:
   - `StateView` (`icon="person-circle-outline"`, `title={t('common.sessionUnavailable')}`, `body={t('common.sessionUnavailableBody')}`, `action={t('common.retry')}`, `loading={sessionRecovering}`, `onAction={retrySession}`).
   - Secondary `Button` (`title={t('profile.logout')}`, `variant="secondary"`, `size="md"`, `disabled={sessionRecovering}`, `onPress={() => void logout()}`).
3. **`!config && configError` (`_layout.tsx:103-109`):** Renders dark `arena` `<Screen>` with `StateView` (`title={t('common.offline')}`, `action={t('common.retry')}`, `onAction={reloadConfig}`). Note: if cached/existing `config` exists alongside a later transient `configError`, `Gate` does not block.
4. **Maintenance Mode (`status?.maintenance`, `_layout.tsx:111-125`):** Renders dark `arena` `<Screen>` with `StateView` (`icon="construct-outline"`, `title={t('maintenance.title')}`, bilingual `body={language === 'HI' ? status.maintenanceMessageHi : status.maintenanceMessageEn}`, `action={t('common.retry')}`, `onAction={reloadConfig}`).
5. **Forced Native Update (`Platform.OS !== 'web' && status && versionLess(appVersion, status.minAppVersion)`, `_layout.tsx:127-134`):** Compares 3-part semver `Constants.expoConfig?.version ?? '0.0.0'` against `status.minAppVersion`. Renders dark `arena` `<Screen>` with `StateView` (`icon="arrow-up-circle-outline"`, `title={t('update.title')}`, `body={t('update.body')}`) — intentionally has **no action/retry button** and never triggers on web.
6. **Ready (`_layout.tsx:136`):** Renders `<>{children}</>` (`StatusBar`, `TelemetryBridge`, `PushBridge`, `AlertHost`, `PetProvider`, `SessionStack`).

### 3.4 Route Stack & Protection (`SessionStack`, `_layout.tsx:161-180`)
- `Stack` defaults: `headerShown: false`, `animation: reduced ? 'none' : 'slide_from_right'`.
- Always registered: `index` (`animation: 'none'`) and `+not-found` (plus top-level `join.tsx` which sits outside `<Stack.Protected>`).
- `Stack.Protected guard={!user}` (`_layout.tsx:168-170`): `(auth)` group (`fade` unless reduced motion).
- `Stack.Protected guard={!!user}` (`_layout.tsx:171-173`): `onboarding` (`fade`, `gestureEnabled: false`).
- `Stack.Protected guard={!!user?.onboarded}` (`_layout.tsx:174-177`): `(tabs)` (`fade`) plus all 27 route names in `STUDENT_ROUTES` (`src/lib/routes.ts:2`). Routes starting with `exam/` (`exam/check`, `exam/[attemptId]`) or equal to `duels/play` set `{ gestureEnabled: false, animation: reduced ? 'none' : 'fade' }`.

### 3.5 Exported `ErrorBoundary` (`_layout.tsx:143-159`)
- Catches unhandled render errors anywhere in the Expo Router tree. Calls `SplashScreen.hideAsync()` (`_layout.tsx:145`) so splash does not hang on fatal crash, logs in `__DEV__`, and renders `<SafeAreaProvider><Screen><StateView icon="warning-outline" title="Something went wrong · कुछ गड़बड़ हो गई" body="Your saved answers are safe. Tap to reload this screen. · आपके सहेजे गए उत्तर सुरक्षित हैं।" action="Try again · दोबारा कोशिश करें" onAction={retry} /></Screen></SafeAreaProvider>`. Note bilingual hardcoded text ensures safety even if i18n failed before error.

### 3.6 Interactive Controls (`_layout.tsx`)
| Control | Condition | Action | API / State Effect |
| :--- | :--- | :--- | :--- |
| Retry Session (`StateView` action) | `sessionUnavailable === true` | `retrySession()` (`session.tsx:120-126`) | Re-checks `loadTokens()`; calls `/v1/me` via `restoreUser()` |
| Log out (`Button`) | `sessionUnavailable === true`; disabled while `sessionRecovering` | `logout()` (`session.tsx:154-161`) | Best-effort `unregisterPush()` + `firebaseSignOut()`, `clearSession()`, clears React Query cache & user |
| Retry Config (Offline / Maintenance) | `!config && configError` OR `status?.maintenance` | `reloadConfig()` (`session.tsx:59-66`) | `GET /v1/app/config` (`auth: false`) |
| Reload Screen (`ErrorBoundary` button) | Unhandled render error | `retry()` | Expo Router `ErrorBoundary` remount |

### 3.7 Control Flow
```mermaid
flowchart TD
    Boot[App Boot: Prevent Splash AutoHide] --> Fonts{Fonts Loaded or Error?}
    Fonts -- No --> Hold1[Return null]
    Fonts -- Yes --> SessionInit[SessionProvider: fetch /v1/app/config & check loadTokens]
    SessionInit --> Tokens{Stored Tokens?}
    Tokens -- Yes --> Me[GET /v1/me]
    Me -- 200 --> Ready[ready = true, user set]
    Me -- Refresh 400/401/403 --> Cleared[clearSession, user = null, ready = true]
    Me -- Transient/Offline --> Unavail[sessionUnavailable = true, ready = true]
    Tokens -- No --> ReadyGuest[ready = true, user = null]
    Ready --> GateChecks{Gate Checks}
    Cleared --> GateChecks
    Unavail --> GateChecks
    ReadyGuest --> GateChecks
    GateChecks -- sessionUnavailable --> RecoverUI[Arena Recovery: Retry / Logout]
    GateChecks -- "!config & configError" --> OfflineUI[Arena Offline: Retry]
    GateChecks -- maintenance --> MaintUI[Arena Maintenance: Retry]
    GateChecks -- "native & version < minAppVersion" --> UpdateUI[Arena Force Update]
    GateChecks -- OK --> PetAndStack[PetProvider + SessionStack]
```

- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)

---

## 4. Entry Redirector — `apps/mobile/src/app/index.tsx`

### 4.1 Page Identity
- **Name:** `Index`
- **Route:** `/`
- **Source File:** `apps/mobile/src/app/index.tsx:1-9`
- **Parent Layout:** `RootLayout` (`_layout.tsx`)
- **Entry Points:** Default root route `/` on web/app launch

### 4.2 Behavior & Visual Structure
- Renders zero visual UI; reads `{ user }` from `useSession()` (`index.tsx:5`) and immediately returns an Expo Router `<Redirect>`:
  - `!user` -> `<Redirect href="/intro" />` (`index.tsx:6`)
  - `user && !user.onboarded` -> `<Redirect href="/onboarding" />` (`index.tsx:7`)
  - `user?.onboarded` -> `<Redirect href="/home" />` (`index.tsx:8`)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)

---

## 5. Referral Invite Landing — `apps/mobile/src/app/join.tsx`

### 5.1 Page Identity
- **Name:** `Join`
- **Route:** `/join` (optionally `/join?ref=CODE`)
- **Source File:** `apps/mobile/src/app/join.tsx:1-45`
- **Parent Layout:** `RootLayout` (unprotected — accessible whether logged out or signed in, because `join` sits outside `Stack.Protected` in `_layout.tsx:161-180`)
- **Entry Points:** Shared referral links (`https://.../join?ref=CODE` or `testwise://join?ref=CODE`)
- **Pet Integration:** `usePetPage({ route: '/join', pageKey: 'join', scrollKey: 'join', mode: 'quiet_help_only' })` (`join.tsx:16`), `usePetScrollContainer('join', 0)` (`join.tsx:15`)

### 5.2 Visual Structure (Rendering Order)
1. `<Screen>` (default `light` theme, top safe edge + left/right from `Screen` in `ui.tsx:83`).
2. Scrollable centered container (`flexGrow: 1, justifyContent: 'center', padding: 24, gap: 20`, `join.tsx:28-33`):
   - `PetHelpButton` rendered **only when `user` is truthy** (`join.tsx:34`).
   - `<PetAnchor id="join.overview">` wrapping heading `"You’re invited to Testwise"` / `"Testwise में आपका स्वागत है"` (`size={28}`, `extrabold`, `join.tsx:35`).
   - Subtitle `"Practise, compete with peers and see your progress."` / HI equivalent (`size={16}`, `join.tsx:36`).
   - Conditional invite code display (`join.tsx:37`): rendered only if `ref` query param matches `/^[A-Z0-9]{2,20}$/i`; uppercased via `.toUpperCase()` (`join.tsx:17`), displayed as `"Invite code: CODE"` / `"निमंत्रण कोड: CODE"`.
   - Disclaimer muted copy (`size={14}`, `join.tsx:38`).
   - `<PetAnchor id="join.continue">` wrapping primary `<Button title="Continue" / "जारी रखें" loading={busy} onPress={continueWithCode} />` (`join.tsx:39-41`).

### 5.3 Interaction Tracing
| Control | Line | Condition | Handler & Effect |
| :--- | :--- | :--- | :--- |
| Help Icon (`PetHelpButton`) | `join.tsx:34` | Shown only if `user` is signed in | Opens quiet-mode Pet help sheet (`PetProvider.tsx`) |
| `"Continue"` / `"जारी रखें"` (`Button`) | `join.tsx:40` | Disabled while `busy` (`ui.tsx:131`) | `continueWithCode()` (`join.tsx:19-25`): if valid `code`, writes `storage.set('pending-referral', code)`, then calls `router.replace(user ? (user.onboarded ? '/wallet/referral' : '/onboarding') : '/register')` |

### 5.4 Page Variants, Edge Cases & Findings
- **Language variant (EN vs HI):** All copy in `join.tsx:35-40` uses **inline ternary strings** `hi ? ... : ...` rather than `i18n` `t()` keys.
- **Invalid/missing `ref` param:** Non-alphanumeric or out-of-range (`<2` or `>20` chars) `ref` params are silently ignored (`code = null`, `join.tsx:17`), no error banner is shown, and `'pending-referral'` is not written (`join.tsx:22`).
- **Referral routing note:** If an already-onboarded user opens `/join?ref=CODE`, `continueWithCode` stores `'pending-referral'` and redirects to `/wallet/referral` (`join.tsx:23`), where the referral page reads/applies pending codes if eligible.
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)

---

## 6. Not-Found Fallback — `apps/mobile/src/app/+not-found.tsx`

### 6.1 Page Identity
- **Name:** `NotFound`
- **Route:** `/+not-found` (Expo Router catch-all fallback)
- **Source File:** `apps/mobile/src/app/+not-found.tsx:1-12`
- **Parent Layout:** `RootLayout` (`_layout.tsx:167`)
- **Pet Integration:** `usePetPage({ route: '/+not-found', pageKey: 'not_found', mode: 'blocked' })` (`+not-found.tsx:10`)

### 6.2 Visual Structure & Interactions
- Renders `<Screen>` (`light` theme) with `<StateView icon="compass-outline" title={t('common.pageNotFound')} action={t('common.back')} onAction={...} />` (`+not-found.tsx:11`).
- Pressing `t('common.back')` executes `router.replace(user?.onboarded ? '/home' : user ? '/onboarding' : '/intro')`.
- **Cross-Module Defect (`FE-001`):** Because `apps/mobile/src/app/` contains no `/practice` route (unlike backend `PracticeModule` + `PetService.ts:2731-2829` which generates `/practice?mode=...` & `/practice?sessionId=...` links), following a backend practice recommendation lands users on `+not-found.tsx`.
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)

---

## 7. Related Documents
- [FRONTEND-ARCHITECTURE.md](../../architecture/FRONTEND-ARCHITECTURE.md)
- [COMPLETE-ROUTE-INVENTORY.md](../COMPLETE-ROUTE-INVENTORY.md)
- [NAVIGATION-ARCHITECTURE.md](../NAVIGATION-ARCHITECTURE.md)
- [PAGE-AUTH.md](./PAGE-AUTH.md)
- [PAGE-ONBOARDING.md](./PAGE-ONBOARDING.md)
