# Real-Time Architecture

- **Title:** Testwise Real-Time Architecture (Socket.IO, LiveKit SFU & Worker Engine)
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document covers the real-time subsystem across Testwise: Socket.IO server configuration, Redis pub/sub adapter bridging (`RedisIoAdapter`), deployment pinning to the `worker` container, the `/duels` real-time 1v1 matchmaking & gameplay gateway, the `/proctor` live exam telemetry & warning gateway, LiveKit WebRTC media streaming (`livekit-server:v1.9`), and verification of real-time client hooks across `apps/mobile/src/` and `apps/admin/src/`.

### Source Files Inspected

| File | Line Count | Inspected Range | Purpose |
| :--- | :--- | :--- | :--- |
| `apps/api/src/main.ts` | 101 | 1–101 | Attaches `RedisIoAdapter` before `app.listen` |
| `apps/api/src/common/redis-io.adapter.ts` | 26 | 1–26 | Custom Nest `IoAdapter` wrapping `@socket.io/redis-adapter` |
| `apps/api/src/duels/duels.gateway.ts` | 892 | 1–892 | `/duels` Socket.IO gateway, matchmaking ticker, bot simulation, gameplay state machine |
| `apps/api/src/duels/duels.service.ts` | 405 | 1–405 | Duel ELO ratings, question selection, bot persona stats, transaction completion |
| `apps/api/src/duels/paid-duels.service.ts` | 467 | 1–467 | Paid coin-duel room matching, escrow, bot-fill eligibility, settlement |
| `apps/api/src/proctoring/proctoring.gateway.ts` | 101 | 1–101 | `/proctor` Socket.IO gateway, student heartbeats, admin room subscriptions |
| `apps/api/src/proctoring/proctoring.service.ts` | 799 | 1–799 | `ProctorBus` event broadcaster, session heartbeat evaluation, auto-termination |
| `apps/api/src/proctoring/livekit.service.ts` | 36 | 1–36 | LiveKit JWT access token minting for student publish & admin subscribe |
| `apps/mobile/src/lib/duelSocket.ts` | 30 | 1–30 | Mobile Socket.IO `/duels` client wrapper |
| `apps/mobile/src/app/duels/play.tsx` | — | Event call sites verified | Mobile duel match screen Socket.IO handlers |
| `apps/mobile/src/lib/proctor/useProctoring.ts` | 354 | 1–354 | Native mobile `/proctor` Socket.IO heartbeat, ML Kit vision, speech, LiveKit |
| `apps/mobile/src/lib/proctor/useProctoring.web.ts` | 364 | 1–364 | Browser `/proctor` Socket.IO heartbeat, DOM lock, MediaPipe, LiveKit |
| `apps/mobile/src/lib/proctor/live.ts` / `live.web.ts` | 93 / 89 | 1–93 / 1–89 | LiveKit room connector (`livekit-client`) |
| `apps/admin/src/pages/Proctoring.tsx` | 653 | 1–100 (verified callers) | Admin `/proctor` Socket.IO live monitor (`useProctorSocket`) |
| `apps/admin/src/components/LiveProctorVideo.tsx` | 113 | 1–113 | Admin LiveKit WebRTC subscriber UI |
| `apps/admin/src/hooks/useWebSocket.ts` | 180 | 1–180 | Unused native WebSocket & SSE hook (confirmed dead code) |
| `deploy/oracle/Caddyfile` | 63 | 1–63 | Routes `/socket.io/*` -> `worker:4010`, `/livekit/*` -> `livekit:7880` |
| `deploy/oracle/docker-compose.yml` | 142 | 1–142 | `worker` (`DUELS_ENGINE_ENABLED=true`) vs `api1`/`api2` (`false`), `livekit` service |

---

## 2. Topology & Cross-Replica Bridging

In production, WebSocket connections never hit `api1` or `api2`. Caddy proxies `/socket.io/*` exclusively to `worker` (`127.0.0.1:4010`), where `DUELS_ENGINE_ENABLED="true"` (`deploy/oracle/docker-compose.yml`, `Caddyfile:14-16`).

```mermaid
flowchart TB
    subgraph Clients
        Mob["Mobile App (iOS/Android/Web)"]
        Adm["Admin SPA"]
    end

    Caddy["Caddy Edge Proxy"]

    subgraph APIReplicas["HTTP Replicas (DUELS_ENGINE_ENABLED=false)"]
        API1["api1 :4001\nProctorBus / Admin HTTP"]
        API2["api2 :4002\nProctorBus / Student HTTP"]
    end

    Worker["worker :4010 (DUELS_ENGINE_ENABLED=true)\nDuelsGateway (/duels) + ProctoringGateway (/proctor)"]
    Redis[("Redis 7\n@socket.io/redis-adapter Streams")]
    LK["LiveKit SFU v1.9\n:7880 Signalling / :7881 TCP / :7882 UDP"]

    Mob -->|"wss://.../socket.io (EIO=4)"| Caddy
    Adm -->|"wss://.../socket.io (EIO=4)"| Caddy
    Caddy -->|"/socket.io/*"| Worker
    Caddy -->|"/v1/*"| API1
    Caddy -->|"/v1/*"| API2
    Caddy -->|"/livekit/*"| LK

    Mob -->|"WebRTC Publish (camera/mic/screen)"| LK
    Adm -->|"WebRTC Subscribe"| LK

    API1 -.->|"ProctorBus.server.to(...).emit via Redis Adapter"| Redis
    API2 -.->|"ProctorBus.server.to(...).emit via Redis Adapter"| Redis
    Redis -.->|"Forwarded to connected Socket.IO clients"| Worker
```

### How `RedisIoAdapter` Works (`apps/api/src/common/redis-io.adapter.ts:8-25`)
During `main.ts:62`, `app.useWebSocketAdapter(new RedisIoAdapter(app, redis))` initializes a Socket.IO `RedisAdapter` whenever `REDIS_URL` is configured:
- Creates two duplicated `ioredis` connections (`pubClient = raw.duplicate()`, `subClient = raw.duplicate()`).
- Because `ProctoringGateway.afterInit(server)` stores `this.bus.server = server` on EVERY NestJS instance (`api1`, `api2`, `worker`), an HTTP endpoint running on `api1` (e.g., `POST /v1/proctor/attempts/:attemptId/flags` triggering an auto-warning or termination, or `POST /v1/admin/proctor/sessions/:id/warn`) emits via `ProctorBus` -> Redis Adapter -> `worker`'s Socket.IO server -> student/admin sockets!
- **Crucial Exception (`API-001`):** `DuelsGateway` keeps active `Duel` rooms, player socket IDs, countdown timers, and matchmaking queues **in process memory** (`worker` only). `api1` and `api2` have `DUELS_ENGINE_ENABLED="false"`, so `DuelsGateway.afterInit` disables its socket handshake and background intervals (`duels.gateway.ts:127-158`). Because `PaidDuelsService` runs on `api1`/`api2` too without Redis pub/sub to `worker`, admin cancellations on HTTP cannot reach `worker`'s in-memory `DuelsGateway` state.

---

## 3. Real-Time Engine 1: `/duels` (`DuelsGateway`)

- **Namespace:** `/duels` (`duels.gateway.ts:64`, `cors: { origin: true }`)
- **Feature Flag:** Controlled by `DUELS_ENGINE_ENABLED`. In `NODE_ENV === 'production'`, `duels.gateway.ts:128-130` throws at startup unless `DUELS_ENGINE_ENABLED` is explicitly `'true'` or `'false'`. When disabled (`api1`/`api2`), connections fail with `duels engine runs on worker` (`duels.gateway.ts:154`).
- **Authentication (`duels.gateway.ts:157-176`):**
  - Reads JWT from `socket.handshake.auth?.token`.
  - Verifies with `TokensService.verifyAccess('USER', token)`.
  - Loads `prisma.user` (`displayName`, `avatarUrl`, `duelRating`, `dateOfBirth`, `audience`, `status`).
  - **Gap (`API-004`):** Checks `user.status !== 'ACTIVE'`, but **does NOT check `user.deletedAt`** and **does NOT check Redis `revoked:user:${id}`**, unlike HTTP `UserAuthGuard`.
  - On success, joins room `user:${userId}` (`line 185`).
- **Background Matchmaking & Lifecycle Loops (`duels.gateway.ts:143-144`):**
  - `ticker` (`1,000 ms`): Calls `matchmake()`, which executes:
    1. `startPaidRooms()`: Starts paid rooms (`READY` or `WAITING` if ready) from `PaidDuelsService`.
    2. `fillPaidRoomsWithBots()`: Assigns an admin-managed `BotPersona` when a single human has waited >= `paidWaitSecondsBeforeBot` and probability roll (`paidFrequencyPercent`) succeeds.
    3. Ranked free queue matching: Sorts queued players by `examId` and expands allowed Elo band `ratingWindow + waitedSec * ratingWindowGrowthPerSecond` per waiting player; after `waitSecondsBeforeBot`, pairs with a rated bot persona if `duels.bots.enabled`.
  - `sweeper` (`300,000 ms` / 5 min): Marks `ACTIVE` DB `Duel` records older than 15 minutes as `ABANDONED`.
- **In-Memory Match Runtime (`duels.gateway.ts:523-780`):**
  - When matched (`startDuel`): transitions via `Duel.ACTIVE`, emits `duel:matched`, waits 3.5s, and drives questions 0..N-1 (`ask()`).
  - Pre-computes bot answer times (`minAnswerSeconds..maxAnswerSeconds`) and accuracy (`accuracyEasy/Medium/Hard` + optional adaptive rating or paid win-rate steering via `PaidDuelsService.decidePaidBotOutcome`).
  - Resolves each question as soon as **both** players answer OR when `secondsPerQuestion * 1000 + 400` ms elapses, emits `duel:question_result`, waits 2.5s, then advances or calls `finish()`.
  - On `finish()`: persists final scores, adjusts ELO (`k * (actual - expected)` for human vs human or unranked/XP policy for bot duels), awards XP, credits free duel win coins (`wallet.settings.duelWinCoins`) or settles `PaidDuel` escrow atomically via `PaidDuelsService.settle()`, and emits `duel:finished`.

---

## 4. Real-Time Engine 2: `/proctor` (`ProctoringGateway` + `ProctorBus`)

- **Namespace:** `/proctor` (`proctoring.gateway.ts:25`)
- **Dual Authentication (`proctoring.gateway.ts:38-64`):**
  - **Admin Branch (`auth.admin === true`):** Verifies `TokensService.verifyAccess('ADMIN', token)`, `admin.active === true`, and `hasPermission(admin.role, Permission.PROCTOR_VIEW)`. Stores `socket.data = { role: 'admin', adminId }`. Admins then emit `'watch'` (`scope: 'all' | 'practice' | testId | tournamentId`) to join `admins:all`, `admins:practice`, `admins:t:${id}`, or `admins:test:${id}` (`lines 92-99`).
  - **Student Branch (`auth.admin` falsy):** Verifies `TokensService.verifyAccess('USER', token)` and validates an active `ProctorSession` for `(userId, attemptId)` via `ProctoringService.sessionForSocket`. Joins room `s:${session.id}` (`line 61`).
- **Heartbeat Flow (`hb` event, `proctoring.gateway.ts:76-89`):**
  - Student mobile/web clients emit `'hb'` every `max(5, policy.heartbeatSeconds)` seconds (default 10s) with `{ appState, questionIndex, answered, marked, faces, noiseLevel, integrity?, deviceId? }` using a 5,000 ms socket timeout ack.
  - `ProctoringService.heartbeat()` updates `ProctorSession` telemetry, computes risk/trust, resets offline flags, emits `session:update` to matching admin rooms via `ProctorBus`, and returns `{ ok: true, status, liveRequested, reattestDue }` in the Socket.IO ack callback.
- **Disconnect Handling (`proctoring.gateway.ts:67-73`):** On student disconnect, clears `ProctorSession.socketConnected = false` via `ProctoringService.disconnected(sessionId)`. Persistent offline disconnects (> `offlineFlagSeconds`, default 45s) are flagged asynchronously by `ProctoringService`'s 15s `flagOffline` background sweeper.

---

## 5. LiveKit WebRTC Streaming (`LIVE` Proctoring Mode)

1. **Server Integration (`apps/api/src/proctoring/livekit.service.ts:1-36`):**
   - Uses `livekit-server-sdk` (`AccessToken`) configured via `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET`.
   - `studentToken(room, userId, name, ttlSeconds)`: Grants `{ roomJoin: true, room, canPublish: true, canSubscribe: false, canPublishData: false, canUpdateOwnMetadata: false }` (`livekit.service.ts:25-30`, TTL 4h during preflight). Called during `POST /v1/proctor/preflight` and `GET /v1/proctor/attempts/:attemptId/live-token`.
   - `adminToken(room, adminId, name)`: Grants `{ roomJoin: true, room, canPublish: false, canSubscribe: true, canPublishData: false, canUpdateOwnMetadata: false }` (`ttl: 7200`, `livekit.service.ts:25,33-35`). Called when admin opens `POST /v1/admin/proctor/sessions/:id/live`, which also sets `ProctorSession.liveRequested = true` and emits `live:start` over `/proctor`.
2. **Client Publishers & Subscribers:**
   - **Mobile Native (`apps/mobile/src/lib/proctor/live.ts:45-93`):** Loads `@livekit/react-native` + `livekit-client`, calls `registerGlobals()`, connects with `{ adaptiveStream: true, dynacast: true }`, publishes camera, microphone, and (on Android when `features.screenShare`) screen share. Notice `useProctoring.ts:85` temporarily disables `FLAG_SECURE` (`ScreenCapture.allowScreenCaptureAsync`) while screen-sharing is active because `FLAG_SECURE` causes Android's MediaProjection capture to render black!
   - **Mobile Web (`apps/mobile/src/lib/proctor/live.web.ts:33-89`):** Dynamic ESM import of `livekit-client` without RN globals.
   - **Admin Viewer (`apps/admin/src/components/LiveProctorVideo.tsx:1-113`):** Subscribes to `Track.Source.ScreenShare`, `Camera`, and `Microphone` (`livekit-client` `Room`), and supports capturing a canvas JPEG frame from the live remote `<video>` and uploading evidence via `POST /v1/admin/proctor/sessions/:id/evidence`.

---

## 6. Verification of Client Hooks & Unused Code

- **Mobile Duel Client (`apps/mobile/src/lib/duelSocket.ts`):** Uses `socket.io-client` (`transports: ['websocket']`) connecting to `${API_URL}/duels` with dynamic async `auth: (cb) => freshAccessToken().then(token => cb({ token }))`.
- **Admin Proctor Socket (`apps/admin/src/pages/Proctoring.tsx:34-70`):** Uses `socket.io-client` directly (`io(`${API_BASE}/proctor`, { auth: { token, admin: true }, transports: ['websocket'] })`) inside `useProctorSocket()`.
- **`API-008` (`PRESENT_BUT_UNREACHABLE` / dead frontend code, HIGH confidence):** `apps/admin/src/hooks/useWebSocket.ts` (180 lines) exports `useWebSocket` (raw browser `new WebSocket(...)`) and `useServerSentEvents` (raw `new EventSource(...)`), **neither of which is imported anywhere** in `apps/admin/src/` and neither of which has any matching raw WS or SSE endpoint on the NestJS backend (which uses Socket.IO on `/duels` and `/proctor`).

---

## 7. Known Real-Time Limitations & Edge Cases

1. **Single-Worker Scalability Ceiling:** Because `/socket.io/*` is pinned to a single `worker` instance (`Caddyfile:14-16`), scaling `/duels` to multiple worker processes is currently unsafe because `DuelGateway.queue`, `live` match state, timers, and `rematch` maps are purely in-memory on `worker`.
2. **Proctor Disconnect Grace & Restart Recovery:** If the mobile app restarts mid-exam, `useProctoring` (`useProctoring.ts:160`, `useProctoring.web.ts:313`) fetches a fresh LiveKit token via `GET /v1/proctor/attempts/:attemptId/live-token` and reconnects Socket.IO `/proctor` automatically.
3. **Graceful Drain Interaction:** When `worker` receives `SIGTERM`, it enters drain mode (`lifecycle.draining = true`); active Socket.IO matches in progress will terminate when `app.close()` completes (up to 10s), potentially abandoning any mid-flight 1v1 duels until `sweep()` marks them `ABANDONED` or reconnects occur.

---

## 8. Related Documents

- [BACKEND-ARCHITECTURE.md](./BACKEND-ARCHITECTURE.md)
- [EVENT-ARCHITECTURE.md](./EVENT-ARCHITECTURE.md)
- [WEBSOCKET-EVENTS.md](../backend/WEBSOCKET-EVENTS.md)
- [EXTERNAL-INTEGRATIONS.md](../backend/EXTERNAL-INTEGRATIONS.md)
- [BACKGROUND-WORKERS.md](../backend/BACKGROUND-WORKERS.md)
