# Testwise Student Frontend Architecture (`apps/mobile`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Exhaustive static architectural analysis of `apps/mobile` covering runtime entry, bundler/platform configuration (`app.json`, `app.config.ts`, `eas.json`, `package.json`), provider hierarchy, session/token lifecycle, React Query server-state caching, HTTP/Socket.IO/LiveKit/Razorpay transports, telemetry, push notifications, proctoring subsystems (`.ts` native vs `.web.ts` browser module resolution), and Pet companion integration surfaces. Verified exclusively from source code; no READMEs or unverified audit artifacts were used as evidence.

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/app.json` | 126 | 1–126 |
| `apps/mobile/app.config.ts` | 68 | 1–68 |
| `apps/mobile/eas.json` | 24 | 1–24 |
| `apps/mobile/package.json` | 73 | 1–73 |
| `apps/mobile/tsconfig.json` | 21 | 1–21 |
| `apps/mobile/src/app/_layout.tsx` | 222 | 1–222 |
| `apps/mobile/src/app/+html.tsx` | 35 | 1–35 |
| `apps/mobile/src/app/(tabs)/_layout.tsx` | 58 | 1–58 |
| `apps/mobile/src/lib/session.tsx` | 196 | 1–196 |
| `apps/mobile/src/lib/api.ts` | 351 | 1–351 |
| `apps/mobile/src/lib/duelSocket.ts` | 30 | 1–30 |
| `apps/mobile/src/lib/telemetry.ts` | 780 | 1–780 |
| `apps/mobile/src/lib/proctor/useProctoring.ts` | 354 | 1–354 |
| `apps/mobile/src/lib/proctor/useProctoring.web.ts` | 364 | 1–364 |
| `apps/mobile/src/components/WebShell.tsx` | 46 | 1–46 |
| `apps/mobile/src/components/Checkout.tsx` | 460 | 1–460 |
| `apps/mobile/modules/device-integrity/index.ts` | 2 | 1–2 |

---

## 2. Actual Implementation Overview

`apps/mobile` (`@testwise/mobile`) is a single universal Expo SDK 57 / React Native `0.86.3` / React `19.2.3` codebase compiled via Metro and `expo-router` (`~57.0.31`, typed routes enabled in `app.json:115-117`) into Android, iOS, and single-bundle static web (`web.output: "single"` in `app.json:42`) targets from **44 route/layout files**, **29 UI/domain components**, **24 utility/proctor libraries**, **3 localization modules**, **2 theme modules**, and a **21-file Pet Companion overlay runtime**.

### Build & Platform Matrix
- **Native Identifiers (`app.json:3-25`):** Bundle ID & Android package `app.testwise.student`, scheme `testwise`, app version `0.1.0`, EAS project ID `42eb7e46-cf61-445e-909f-4dace135d4f7`, EAS owner `hotian`.
- **Environment Resolution (`app.config.ts:28-68`, `eas.json:3-20`):**
  - `development`: `http://10.0.2.2:4000` (cleartext allowed only when `ALLOW_CLEARTEXT=1` is set).
  - `preview` / `production`: `https://testwise.duckdns.org`; `app.config.ts:33-35` throws at config evaluation if `EAS_BUILD_PROFILE === 'production'` points to non-HTTPS or local hosts (`localhost|127.0.0.1|10.0.2.2|example.com`), and `production` forces Android `allowBackup: false` (`:58`).
  - Dynamic LAN rewrite (`lib/api.ts:111-136`): when `API_URL` is `localhost`/`127.0.0.1`, runtime rewrites host to `window.location.hostname` (web) or `Constants.expoConfig.hostUri` (device/Expo Go).
- **Native Plugins (`app.json:44-113`, `app.config.ts:41-50`):** `expo-router`, `expo-secure-store`, `expo-localization`, `expo-font`, `expo-camera`, `expo-audio`, `expo-splash-screen`, `expo-notifications`, `expo-speech-recognition`, `@livekit/react-native-expo-plugin` (screen-share foreground service enabled), `@config-plugins/react-native-webrtc`, `@react-native-firebase/app`, `@react-native-firebase/auth`, `@react-native-google-signin/google-signin`, `expo-build-properties` (`ios.useFrameworks: "static"`), `expo-asset`, plus custom Expo module `modules/device-integrity`.

---

## 3. Provider Hierarchy, Boot Sequence & Layering

```mermaid
flowchart TD
    Root["RootLayout (_layout.tsx:182)"] --> Safe["SafeAreaProvider (_layout.tsx:205)"]
    Safe --> WebShell["WebShell (maxWidth 1180 column on web, WebShell.tsx:23)"]
    WebShell --> RQ["QueryClientProvider (staleTime 30s, transient retry <=2, _layout.tsx:185-190)"]
    RQ --> SP["SessionProvider (session.tsx:32)"]
    SP --> Gate["Gate (hides splash; handles sessionUnavailable / configError / maintenance / minAppVersion, _layout.tsx:67)"]
    Gate --> SideEffects["StatusBar + TelemetryBridge + PushBridge + AlertHost (_layout.tsx:210-213)"]
    Gate --> Pet["PetProvider (_layout.tsx:214)"]
    Pet --> Stack["SessionStack: index, +not-found, Protected(!user)->(auth), Protected(!!user)->onboarding, Protected(!!user.onboarded)->(tabs) + 27 STUDENT_ROUTES (_layout.tsx:161-179)"]
```

### Boot Sequence (`_layout.tsx:34, 71-75, 192-203`, `session.tsx:88-99`)
1. `SplashScreen.preventAutoHideAsync()` holds splash at module load (`_layout.tsx:34`).
2. `useFonts` loads 5 weights of `Plus Jakarta Sans` + 2 weights of `Noto Sans Devanagari` (`_layout.tsx:192-200`); `RootLayout` returns `null` until loaded or errored (`:202`).
3. `SessionProvider` registers `setSignedOutHandler` (clearing `user` and `QueryClient` on terminal 401 refresh failure), fetches unauthenticated `/v1/app/config`, checks `loadTokens()`, and calls `restoreUser()` (`GET /v1/me`) if tokens exist (`session.tsx:88-98`), then sets `ready = true`.
4. `Gate` hides the splash screen (`_layout.tsx:71-73`) and applies four blocking gates before rendering children:
   - `sessionUnavailable` -> Recovery card (`Retry` or `Logout`, `:77-101`)
   - `!config && configError` -> Offline retry screen (`:103-109`)
   - `config['app.status'].maintenance` -> Localized maintenance screen (`:111-125`)
   - `Platform.OS !== 'web' && versionLess(appVersion, status.minAppVersion)` -> Non-dismissible forced update screen (`:127-134`).
5. `ErrorBoundary` (`_layout.tsx:143-159`) catches React render errors, hides splash, and displays bilingual recovery prompt assuring saved exam answers are safe.

---

## 4. Platform-Split Subsystems & Core Services

| Subsystem | Native Implementation | Web Implementation | Architectural Role | Status Tag |
| :--- | :--- | :--- | :--- | :--- |
| **Token & Pref Storage** | `expo-secure-store` (`storage.ts:18,26,34`) | `globalThis.localStorage` + `document.cookie` visitor ID (`storage.ts:17,25`, `api.ts:43-51`) | Persists `tw_session`, install ID, visitor ID, onboarding draft, pending referral, exam autosave, Pet local state | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Alerts & Dialogs** | `ReactNative.Alert.alert` (`alert.tsx:16`) | Queued React `Modal` via `AlertHost` (`alert.tsx:30-52`) | Web compatibility shim for confirm/alert dialogs | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Proctoring Runtime** | `useProctoring.ts` (`ScreenCapture`, `DeviceIntegrity` Kotlin/Swift, ML Kit Face/Object, SpeechRecognition, Play Integrity/App Attest) | `useProctoring.web.ts` (`visibilitychange`, `blur`, `fullscreenchange`, `PrintScreen`/DevTools key traps, CSS `user-select:none`, WebRTC webcam canvas brightness + Chromium `FaceDetector`/CDN BlazeFace) | Metro platform-extension resolution (`live.ts`/`.web.ts`, `useProctoring.ts`/`.web.ts`); reports flags only, server decides termination | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Live Proctor Media** | `@livekit/react-native` (`live.ts:21-24`) with Android screen-share | Dynamic `import('livekit-client')` (`live.web.ts:40`) | Rejoins `/v1/proctor/attempts/:id/live-token`, emits `stopped`/`disconnected`/`reconnected` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Payments (`CheckoutSheet`)** | In-app `Modal` -> `WebView` intercepting UPI schemes (`onShouldStartLoadWithRequest`, `Checkout.tsx:300-350`) or `Linking.openURL`; `MOCK` simulator | `https://checkout.razorpay.com/v1/checkout.js` modal -> `POST /v1/payments/razorpay/verify` (`Checkout.tsx:185-266`) + 3s poll | Dual transport + `3000ms` order polling & `AppState` foreground re-poll | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Push Notifications** | `expo-notifications` (`FCM`/`APNs` registration `/v1/me/devices`, 5+ Android channels, background tap deep-links, `push.ts:12-105`) | Unsupported (`pushSupported = false`, `push.ts:12`) | Prompts once via `<PushPrompt />` on `/home` (`tw_push_asked`), respects OS permission status | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Telemetry Collector** | `AppState` listener, `Dimensions`, flush via `api('/v1/telemetry/events')` every `5s` / batch `15` (`telemetry.ts:16-24, 725-746`) | Capture-phase DOM `click`/`scroll`/`keydown`/`pointerdown`, `visibilitychange`, `pagehide`, `fetch(..., { keepalive: true })` / `sendBeacon` fallback (`telemetry.ts:283-322, 678-723`) | Captures route transitions, dwell, scroll milestones (25/50/75/100), clicks (deduped with `PetAnchor` clicks within `50ms`), searches, filters, funnels, API errors | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Realtime Duels** | Socket.IO WebSocket (`${API_URL}/duels`, `duelSocket.ts:7-30`) | Same Socket.IO WebSocket client | Matchmaking, private invite hosting/joining, paid coin escrow rooms, live question sync, rematch | `IMPLEMENTED_SOURCE_VERIFIED` |

---

## 5. Cross-Stack Architectural Gaps Discovered

- **`FE-001` (`NOT_IMPLEMENTED` / `BROKEN` Practice & Roadmap Surface):** Backend exposes `PracticeModule` (`/v1/practice/*` — 14 endpoints in `apps/api/src/practice/practice.controller.ts`) and `apps/api/src/pet/pet.service.ts:2731-2829` emits Pet recommendations with routes `/practice?mode=...` and `/practice?sessionId=...`. `apps/mobile/src/app/` contains **zero** `/practice` or Roadmap routes; `PetProvider.tsx:3753` calls `router.push('/practice?...')`, landing students directly on `+not-found.tsx`!
- **`FE-002` (`BACKEND_ONLY` Question Bank V5 Rich Payloads):** `exam/[attemptId].tsx:659-702` and `ReviewItem.tsx:51-71` only render plain `formatMath(L(textEn, textHi))` + single `imageUrl`, ignoring V5 `contentBlocks`, `passage`, `solutionImageUrl`, `solutionBlocks`, `solutionDetails`, `misconceptionTags`, `answerSpec`, and `expectedTimeSec`.
- **`FE-003` (`CONFIGURED_BUT_NOT_CONSUMED` Public AppConfig Keys):** `crm.copy.home`, `crm.copy.store`, `features.flags.hindiContent`, and `results.policy` (client-side; server enforces scoring/hiding) are defined in `CONFIG_REGISTRY` (`packages/shared/src/config.ts`) as public config keys without frontend consumption (`crm.copy.wallet` and `crm.copy.referral` ARE consumed).
- **`FE-004` / `FE-005` / `FE-006`:** See dedicated docs for Exam language state defect (`exam/[attemptId].tsx:253`), missing i18n keys (`errors.unknown`, `duels.cancelled`), unused `LEGACY` translation keys, hardcoded English copy in `join.tsx`/`onboarding.tsx`/`settings.tsx`/`home.tsx`, and `Avatar` ignoring `_uri`.

## 6. Verification & Related Documents

- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**) — `tsc --noEmit` (`0` errors) and `test:api` (`20/20` tests passing across `3` suites) verify core TypeScript compilation and HTTP client refresh/retry contracts (`scripts/test-api-client.mjs`).
- **Related Documents:**
  - [Frontend Overview](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/FRONTEND-OVERVIEW.md)
  - [Complete Route Inventory](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/COMPLETE-ROUTE-INVENTORY.md)
  - [Navigation Architecture](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/NAVIGATION-ARCHITECTURE.md)
  - [State Management](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/STATE-MANAGEMENT.md)
  - [API & Realtime Integration](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/API-INTEGRATION.md)
