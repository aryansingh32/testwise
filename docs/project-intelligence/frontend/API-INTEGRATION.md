# Student App API, Realtime, Payment & Telemetry Integration (`apps/mobile`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Exhaustive catalog of every HTTP endpoint, Socket.IO namespace & event, LiveKit room session, Razorpay checkout flow, native attestation/proctoring upload, and backend mismatch across `apps/mobile/src/` and cross-checked with `apps/api/src/practice/practice.controller.ts` and `apps/api/src/pet/pet.service.ts`.

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/lib/api.ts` | 351 | 1–351 |
| `apps/mobile/src/lib/duelSocket.ts` | 30 | 1–30 |
| `apps/mobile/src/lib/telemetry.ts` | 780 | 1–780 |
| `apps/mobile/src/lib/push.ts` | 120 | 1–120 |
| `apps/mobile/src/lib/proctor/*` | 1,148 (11 files) | 100% |
| `apps/mobile/src/components/Checkout.tsx` | 460 | 1–460 |
| `apps/mobile/scripts/test-api-client.mjs` | 141 | 1–141 |
| `apps/api/src/practice/practice.controller.ts` | Cross-check | Confirmed `BACKEND_ONLY` routes |
| All 44 `src/app/` + 29 `src/components/` | Full | AST extraction of all `/v1/*` paths |

---

## 2. HTTP Client (`lib/api.ts`)

- **Base URL Resolution (`:107-136`):** `EXPO_PUBLIC_API_URL` -> `Constants.expoConfig.extra.apiUrl` -> `'https://testwise.duckdns.org'`. Automatically swaps `localhost` / `127.0.0.1` to `window.location.hostname` (web) or `Constants.expoConfig.hostUri` (LAN Metro preview).
- **Headers & Credentials (`:184-197, 293-298`):**
  - Sends `accept: application/json`, `x-visitor-id: getVisitorIdSync()`, and `authorization: Bearer <accessToken>` (unless `auth: false`).
  - On web requests to `API_URL`, sets `credentials: 'include'`. Captures updated `x-visitor-id` response headers (`:321-322`).
- **Timeout & Retry (`:170-181, 286-310`):**
  - `REQUEST_TIMEOUT_MS = 20_000` (overridable via `EXPO_PUBLIC_API_TIMEOUT_MS`).
  - Automatic retries (up to `MAX_RETRIES = 2`) ONLY on `GET` or `init.idempotent === true` when response is `null` (offline/timeout) or status `429 | 502 | 503 | 504`, using server `Retry-After` (capped `5s`) or `400 * 2^attempt + jitter`.
- **Single-Flight Token Refresh (`:256-284, 324-335`):**
  - On `401`, shares a single `refresh()` promise posting `/v1/auth/refresh`.
  - `'rejected'` (`400|401|403`) clears tokens and triggers `onSignedOut()`. `'unavailable'` (`>=500`/network) preserves tokens and throws transient `ApiError('offline', 0)` so mid-exam sessions never log out on transient drops (`test-api-client.mjs` tests this behavior across 20 passing assertions).
- **Error Telemetry Hook (`:311-315`):** Emits non-`/v1/telemetry` errors to `setApiErrorListener` in `telemetry.ts`.

---

## 3. Complete HTTP Endpoint Catalog (Consumed by `apps/mobile`)

### 3.1 Config, Auth & Profile
- `GET /v1/app/config` (`auth:false`, `session.tsx:61`)
- `POST /v1/auth/login`, `POST /v1/auth/register`, `POST /v1/auth/firebase` (`auth:false`, `session.tsx:131,134,139`)
- `POST /v1/auth/refresh`, `POST /v1/auth/logout` (`api.ts:268, 232`)
- `GET /v1/me`, `PATCH /v1/me/preferences`, `PATCH /v1/me/onboarding` (`session.tsx:73,128,145,163,174`, `settings.tsx:87`)
- `GET /v1/me/export`, `POST /v1/me/delete-request` (`privacy.tsx:24,55`)
- `GET /v1/me/analytics`, `GET /v1/me/mistakes` (`profile.tsx:47`, `analysis.tsx:30`, `mistakes.tsx:17`)
- `GET /v1/home`, `GET /v1/catalog/exams` (`auth:false`) (`home.tsx:709`, `arena.tsx:77`, `profile.tsx:46`, `onboarding.tsx:139`, `DuelHub.tsx:27`)

### 3.2 Store, Series, Payments & Orders
- `GET /v1/store/marketplace`, `GET /v1/store/browse?...`, `POST /v1/store/series/:slug/bookmark` (`store.tsx:246,284,389`, `series/[slug].tsx:238`)
- `GET /v1/store/series/:slug`, `POST /v1/store/series/:slug/view`, `GET /v1/store/series/:slug/quote?coupon=...`, `POST /v1/store/series/:slug/purchase`, `POST /v1/store/series/:slug/reviews` (`series/[slug].tsx:68,84,155,208,254`)
- `GET /v1/me/series`, `GET /v1/me/tournaments`, `GET /v1/me/attempts` (`tests.tsx:70-72`)
- `POST /v1/payments/mock/:id/pay`, `POST /v1/payments/razorpay/verify` (`Checkout.tsx:175,219`)
- `GET /v1/me/orders`, `GET /v1/me/orders/:id` (`orders/index.tsx:26`, `orders/[id].tsx:41`, `Checkout.tsx:143,284`)

### 3.3 Exams, Results & Proctoring
- `POST /v1/tests/:id/attempts`, `POST /v1/tournaments/:slug/attempt` (`TestCard.tsx:27`, `TournamentActions.tsx:89`, `check.tsx:243`)
- `GET /v1/attempts/:id`, `POST /v1/attempts/:id/begin`, `POST /v1/attempts/:id/events`, `PUT /v1/attempts/:id/answers` (`idempotent:true`), `POST /v1/attempts/:id/submit` (`idempotent:true`), `GET /v1/attempts/:id/result` (`exam/[attemptId].tsx:76,98,167,292,350,444,488`, `result/[attemptId].tsx:23`)
- `POST /v1/proctor/attest/challenge`, `GET /v1/proctor/netcheck?bytes=0|262144`, `POST /v1/proctor/preflight`, `POST /v1/proctor/attempts/:id/flags` (JSON or multipart FormData `data` + `evidence`), `POST /v1/proctor/attempts/:id/snapshot` (multipart `image` + `faces`), `GET /v1/proctor/attempts/:id/live-token`, `POST /v1/proctor/attempts/:id/reattest` (`attest.ts:25`, `netcheck.ts:21,25`, `check.tsx:211`, `flags.ts:10,16,23`, `live.ts:76`, `useProctoring.ts:146`)

### 3.4 Tournaments, Duels, Wallet, Rewards, Notifications, Support, Telemetry & Pet
- **Tournaments:** `GET /v1/tournaments?...` (`arena.tsx:81`), `GET /v1/tournaments/:slug` (`auth:false`, `tournament/[slug]/index.tsx:66`), `GET /v1/tournaments/:slug/me`, `POST /v1/tournaments/:slug/register`, `POST /v1/tournaments/:slug/cancel` (`TournamentActions.tsx:36,73,83`), `GET /v1/tournaments/:slug/results` (`results.tsx:46`)
- **Duels (HTTP):** `GET /v1/duels/me`, `GET /v1/duels/history`, `POST /v1/duels/challenge`, `GET /v1/duels/leaderboard` (`DuelHub.tsx:25,26,33,114`); `GET /v1/duels/paid`, `POST /v1/duels/paid/offers/:id/join` (`CoinDuels.tsx:117,133`), `POST /v1/duels/paid/rooms/:id/leave` (`duels/play.tsx:161`)
- **Wallet, Rewards & Referrals:** `GET /v1/wallet`, `GET /v1/wallet/rewards`, `GET /v1/wallet/transactions`, `GET /v1/wallet/packs`, `POST /v1/wallet/topup`, `POST /v1/wallet/redeem`, `GET /v1/wallet/redemptions`, `POST /v1/wallet/redemptions/:id/cancel` (`Wallet.tsx:31,35`, `wallet/*`); `GET /v1/me/coin-rewards`, `POST /v1/me/coin-rewards/daily/claim` (`RewardsCard.tsx:25,33`); `GET /v1/referral/stats`, `POST /v1/referral/claim` (`referral.tsx:78,84`)
- **Notifications, Support & Telemetry:** `POST /v1/me/devices`, `POST /v1/me/devices/unregister`, `POST /v1/me/notifications/opened` (`push.ts:47,81,88`); `GET /v1/me/notifications`, `POST /v1/me/notifications/read`, `GET|PUT /v1/me/notification-settings` (`notifications.tsx:27,34`, `notification-settings.tsx:25,33`); `GET /v1/support/faqs` (`auth:false`), `GET|POST /v1/me/tickets`, `GET /v1/me/tickets/:id`, `POST /v1/me/tickets/:id/reply` (`support/*`); `POST /v1/telemetry/events` (`telemetry.ts:287,326` + `navigator.sendBeacon`)
- **Pet:** `GET /v1/pet/context`, `GET /v1/pet/me`, `PUT /v1/pet/preferences`, `PUT /v1/pet/history`, `POST /v1/pet/events`, `POST /v1/pet/delivery`, `POST /v1/pet/analytics/batch` (`PetProvider.tsx`, `collectiveLearning.ts`, `settings.tsx`)

---

## 4. Realtime Channels (Socket.IO & LiveKit)

| Channel | Module & Connection | Client Emits | Server Listens | Auth |
| :--- | :--- | :--- | :--- | :--- |
| **`/duels` Socket.IO** | `duelSocket.ts:7-18` (`transports: ['websocket']`, `reconnectionDelay: 800`) | `challenge:wait`, `challenge:join`, `queue:join`, `queue:leave`, `duel:state`, `duel:answer`, `duel:forfeit`, `rematch:request`, `rematch:decline` | `connect`, `connect_error`, `queue:searching`, `queue:error`, `paid:cancelled`, `challenge:joined`, `duel:matched`, `duel:question`, `duel:opponent_answered`, `duel:question_result`, `duel:finished`, `rematch:offer`, `rematch:declined` | `cb({ token: await freshAccessToken() })` |
| **`/proctor` Socket.IO** | `useProctoring.ts:188-210`, `useProctoring.web.ts:279-301` (`reconnectionDelay: 1000`) | `hb` every `Math.max(5, policy.heartbeatSeconds)` seconds (5s ack timeout checking `ack.status !== 'ACTIVE'` & `ack.reattestDue`) | `proctor:warning`, `proctor:terminated` | `cb({ token, attemptId })` |
| **LiveKit Room** | `live.ts` (native `@livekit/react-native`), `live.web.ts` (web `livekit-client`) | Publishes `{ camera, microphone, screen }` tracks (`adaptiveStream`, `dynacast`) | `LocalTrackUnpublished`, `Disconnected`, `Reconnected` | LiveKit URL + JWT from `/v1/proctor/preflight` or `/v1/proctor/attempts/:id/live-token` |

---

## 5. Unwired Backend Modules (`BACKEND_ONLY` — `FE-001`)

Verified against `apps/api/src/practice/practice.controller.ts` and `apps/api/src/app.module.ts`:
- `PracticeModule` exposes 14 backend endpoints under `/v1/practice/*` (browse, for-you, explore questions, library, bookmarks, error reports, related questions, exam intelligence, session lifecycle, hints, answers, completion).
- **Zero** references to `/v1/practice` exist anywhere in `apps/mobile/src/`.
- `apps/api/src/pet/pet.service.ts:2731-2829` recommends `/practice?mode=...` and `/practice?sessionId=...` to students via `GET /v1/pet/context`, which `PetProvider.tsx:3753` routes directly to non-existent `/practice?...` (`+not-found.tsx`).

---

## 6. Verification & Related Documents
- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**), backed by passing offline API client test suite `pnpm --filter @testwise/mobile test:api` (`20/20` assertions passing in `scripts/test-api-client.mjs`).
- **Related Documents:**
  - [State Management](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/STATE-MANAGEMENT.md)
  - [Exam Pre-Flight Check](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-EXAM-CHECK.md)
  - [Exam Player](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-EXAM-PLAYER.md)
  - [Duels Routes](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-DUELS.md)
