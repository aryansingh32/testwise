# WebSocket Events Reference

- **Title:** Testwise Socket.IO Gateways & Real-Time Events Reference
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Complete specification of Testwise's two Socket.IO namespaces (`/duels` and `/proctor`), Redis adapter propagation (`RedisIoAdapter`), handshake authentication, client->server `@SubscribeMessage` handlers, server->client events, room topology, and verified client subscribers/emitters. (Note: `apps/admin/src/hooks/useWebSocket.ts` defines unused native `WebSocket` and `EventSource` hooks that have no corresponding server endpoint and are never imported.)

### Source Files Inspected

- `apps/api/src/common/redis-io.adapter.ts` (1–26)
- `apps/api/src/duels/duels.gateway.ts` (1–892)
- `apps/api/src/proctoring/proctoring.gateway.ts` (1–101)
- `apps/api/src/proctoring/proctoring.service.ts` (`ProctorBus`, 43–59)
- `apps/mobile/src/lib/duelSocket.ts` (1–30) & `apps/mobile/src/app/duels/play.tsx` (event call sites)
- `apps/mobile/src/lib/proctor/useProctoring.ts` (1–354) & `useProctoring.web.ts` (1–364)
- `apps/admin/src/pages/Proctoring.tsx` (`useProctorSocket`, 34–70)
- `apps/admin/src/hooks/useWebSocket.ts` (1–180)
- `deploy/oracle/Caddyfile` (14–16)

---

## 2. Transport & Redis Adapter Infrastructure

- **Protocol:** Socket.IO v4 (`socket.io` / `socket.io-client` with `transports: ['websocket']` configured by mobile & admin clients).
- **Routing (`Caddyfile:14-16`):** `/socket.io/*` forwards exclusively to `worker` (`127.0.0.1:4010`).
- **Cross-Replica Adapter (`redis-io.adapter.ts:8-25`):** When `REDIS_URL` is configured, `main.ts:62` installs `RedisIoAdapter`, bridging Socket.IO emits from `api1` / `api2` (`ProctorBus.toStudent` / `ProctorBus.toAdmins`) through `@socket.io/redis-adapter` to sockets held on `worker`.
- **Rate Limits / Middleware Bypass:** `SecurityEnforcerMiddleware` and `ThrottlerGuard` protect HTTP upgrades/handshakes where routed by Express, whereas post-upgrade Socket.IO frames bypass HTTP middleware (`AllExceptionsFilter` also explicitly skips `'ws'` contexts at `all-exceptions.filter.ts:71`). `/proctor` `hb` calls `assertInputBudget(body)` directly (`proctoring.gateway.ts:80`).

---

## 3. Namespace 1: `/duels` (`DuelsGateway`)

- **Source:** `apps/api/src/duels/duels.gateway.ts:64-892`
- **Active Node Guard:** Requires `DUELS_ENGINE_ENABLED !== 'false'` (in prod must be explicitly `'true'` or `'false'`; `api1`/`api2` reject connections with `new Error('Duel sockets are served by the dedicated duel engine')` at line 160).
- **Handshake Auth (`lines 157-176`):** Reads `socket.handshake.auth?.token`, calls `TokensService.verifyAccess('USER', token)`, fetches `prisma.user` (`status === 'ACTIVE'`), assigns `socket.data.userId`, joins room `user:${userId}`.
  - **Defect `API-004` (`PARTIALLY_IMPLEMENTED`):** Does not check `user.deletedAt` or Redis `revoked:user:*` (compare HTTP `UserAuthGuard`).
- **On Connect (`lines 178-187`):** Increments `online` refcount, calls `sendState` if `userDuel` has an active duel, and emits `paid:matched` if the user has a `READY` / waiting matched `DuelRoom`.
- **On Disconnect (`lines 189-198`):** Decrements `online`; when `0`, removes player from matchmaking `queue` and `hostWaiting` set (active duel continues / times out server-side).

### 3.1 Client -> Server Messages (`@SubscribeMessage`)

| Event | Line | Payload | Response / Ack | Handler Behavior & Callers |
| :--- | :--- | :--- | :--- | :--- |
| `queue:join` | `206` | `{ examId?: string \| null }` | `{ ok: true, resumed?: boolean }` or `{ ok: false, error }` | Verifies duels enabled; if already in match, replays `duel:matched` + `duel:question`; else adds player to ranked `queue` (`duelSocket.ts` / `play.tsx`) |
| `queue:leave` | `223` | `—` | `{ ok: true }` | Removes user from `queue` (`play.tsx:162`) |
| `duel:answer` | `642` | `{ duelId: string, index: number, label: string \| null }` | `{ ok: true }` or `{ ok: false, error }` | Scores `(correct, timeMs)` (`pointsCorrect + speedBonus`), persists `DuelAnswer`, notifies opponent (`duel:opponent_answered`), triggers `resolve()` early if both answered (`play.tsx:186`) |
| `duel:forfeit` | `712` | `{ duelId: string }` | `{ ok: true }` or `{ ok: false }` | Forces opponent winning margin and immediately finishes match + ELO/paid settlement (`play.tsx:177`) |
| `duel:state` | `801` | `—` | `{ active: boolean, duelId: string \| null }` | Re-emits `duel:matched` (`resumed: true`) + current `duel:question` (`alreadyAnswered`) (`play.tsx:110`) |
| `rematch:request` | `811` | `{ duelId: string }` | `{ ok: true, waiting?: true, started?: true }` or `{ ok: false, error }` | Rejects paid duels; bot rematches after 1.5–4s delay; human rematches wait for both sides within `rematchWindowSeconds` (`play.tsx:377,389`) |
| `rematch:decline` | `852` | `{ duelId: string }` | `{ ok: true }` or `{ ok: false }` | Clears rematch entry and emits `rematch:declined` to opponent (`play.tsx:378`) |
| `challenge:wait` | `863` | `{ duelId: string }` | `{ ok: true, code, opponentJoined }` or `{ ok: false, error }` | Registers friend-duel host in `hostWaiting`; auto-starts if `playerBId` already online |
| `challenge:join` | `873` | `{ code: string }` | `{ ok: true, duelId }` or `{ ok: false, error }` | Calls `duels.joinChallenge`; starts friend duel immediately if host online else emits `challenge:joined` |

### 3.2 Server -> Client Events (`emit(userId, event, data)`)

| Event | Trigger Location | Payload Schema | Mobile Handler |
| :--- | :--- | :--- | :--- |
| `paid:matched` | `186`, `239-240` | `{ roomId: string, duelId: string }` | `play.tsx` (navigated via paid room) |
| `paid:cancelled` | `140`, `568` | `{ roomId?: string, duelId?: string \| null, message?: string }` | `play.tsx:118` |
| `queue:searching` | `matchmake` loop | `{ waitedSec: number, range: number }` | `play.tsx:116` |
| `queue:error` | `258`, `567` | `{ message: string }` | `play.tsx:117` |
| `duel:matched` | `544`, `791` | `{ duelId, you: DuelPlayerDto, opponent: DuelPlayerDto, questionCount, secondsPerQuestion, startsAt, mode, resumed?, scores? }` | `play.tsx:124` |
| `duel:question` | `594-595`, `797` | `{ index, total, textEn, textHi, imageUrl, options, endsAt, serverNow, alreadyAnswered? }` | `play.tsx:134` |
| `duel:opponent_answered` | `675` | `{ index: number }` | `play.tsx:142` |
| `duel:question_result` | `707` | `{ index, correctLabels, yourLabels, yourPoints, opponentLabels, opponentPoints, scores: { you, opponent } }` | `play.tsx:143` |
| `duel:finished` | `778` | `{ duelId, outcome: 'WIN'\|'LOSS'\|'DRAW', scores, ratingBefore, ratingAfter, xpEarned, opponent, rematchAvailableUntil }` | `play.tsx:144` |
| `rematch:offer` | `847` | `{ duelId, from: string, until: ISOString }` | `play.tsx:155` |
| `rematch:declined` | `857` | `{ duelId: string }` | `play.tsx:156` |
| `challenge:joined` | `879` | `{ duelId: string, waitingForHost: true }` | `play.tsx:123` |

---

## 4. Namespace 2: `/proctor` (`ProctoringGateway` + `ProctorBus`)

- **Source:** `apps/api/src/proctoring/proctoring.gateway.ts:25-101`, `apps/api/src/proctoring/proctoring.service.ts:43-59`
- **Handshake Auth (`lines 38-64`):**
  - **Admin (`handshake.auth.admin === true`):** Verifies `ADMIN` JWT (`TokensService.verifyAccess('ADMIN')`), checks `admin.active` and `hasPermission(admin.role, 'proctor.view')`. Sets `socket.data = { kind: 'admin', adminId }`.
  - **Student (`auth.admin` falsy):** Verifies `USER` JWT (`TokensService.verifyAccess('USER')`), validates `ProctorSession` for `(userId, attemptId)` via `ProctoringService.sessionForSocket`. Joins room `s:${session.id}`.
- **Connect/Disconnect Lifecycle (`lines 65-74`):** Student connect/disconnect immediately broadcasts `session:update` (`{ sessionId, online: true | false }`) to admin watchers via `ProctorBus.toAdmins`.

### 4.1 Client -> Server Messages (`@SubscribeMessage`)

| Event | Role | Line | Payload | Ack Response | Behavior & Callers |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `hb` | Student | `76` | `proctorHeartbeatSchema` (`appState`, `questionIndex`, `answered`, `marked`, `faces`, `noiseLevel`, `integrity?`, `deviceId?`) | `{ ok: boolean, status?: string, liveRequested?: boolean, reattestDue?: boolean, error?: string }` | Runs `assertInputBudget` + Zod validation, updates `ProctorSession` telemetry, computes re-attestation due flag (`useProctoring.ts:202`, `useProctoring.web.ts:290`) |
| `watch` | Admin | `92` | `{ scope?: string }` (`'all'`, `'practice'`, `'test:<id>'`, or `<tournamentId>`) | `{ ok: true }` (or `{ ok: false }`) | Leaves prior `admins:*` rooms and joins `admins:all`, `admins:practice`, or `admins:t:${scope}` (`Proctoring.tsx:46`) |

### 4.2 Server -> Client Events (`ProctorBus` via Redis Adapter)

Notice: `ProctorBus.toAdmins(tournamentId, event, data)` emits to **both** `'admins:all'` and either `admins:t:${tournamentId}` or `'admins:practice'` (`proctoring.service.ts:48-55`).

| Target | Event | Trigger Locations | Payload | Client Listener |
| :--- | :--- | :--- | :--- | :--- |
| Student (`s:${sessionId}`) | `proctor:warning` | Auto-warn threshold or Admin `warn` (`ProctoringService`) | `{ messageEn, messageHi, fromProctor: boolean }` | `useProctoring.ts:195`, `useProctoring.web.ts:285` |
| Student (`s:${sessionId}`) | `proctor:terminated` | Strict/critical auto-terminate or Admin `terminate`/`block`/`disqualify` | `{ reason: string }` | `useProctoring.ts:196`, `useProctoring.web.ts:286` |
| Student (`s:${sessionId}`) | `live:start` | Admin `POST /v1/admin/proctor/sessions/:id/live` | `{ sessionId }` | Emitted by `ProctoringService` (Note: mobile starts LiveKit upfront at preflight consent and checks `ack.liveRequested` / `rejoinLive`) |
| Student (`s:${sessionId}`) | `live:stop` | Admin `POST .../live/stop` | `{}` | Server updates `liveRequested: false` |
| Admins (`admins:*`) | `session:update` | Socket connect/disconnect, heartbeat, actions | `{ sessionId, online?, ...metrics }` | `Proctoring.tsx:54` |
| Admins (`admins:*`) | `session:snapshot` | `POST /v1/proctor/attempts/:attemptId/snapshot` | `{ sessionId, url, faces, at }` | `Proctoring.tsx:58` |
| Admins (`admins:*`) | `flag:new` | `POST .../flags` or `flagOffline` / `answer-analysis` | `ProctorFlagDto` | `Proctoring.tsx:59` (shows CRITICAL/HIGH toast + invalidates caches) |
| Admins (`admins:*`) | `action:new` | Admin warn/terminate/block/disqualify/reinstate/review | `{ sessionId, ... }` | `Proctoring.tsx:65` |

---

## 5. Related Documents

- [REALTIME-ARCHITECTURE.md](../architecture/REALTIME-ARCHITECTURE.md)
- [AUTHENTICATION-AND-AUTHORIZATION.md](./AUTHENTICATION-AND-AUTHORIZATION.md)
- [COMPLETE-API-REFERENCE.md](./COMPLETE-API-REFERENCE.md)
- [EXTERNAL-INTEGRATIONS.md](./EXTERNAL-INTEGRATIONS.md)
