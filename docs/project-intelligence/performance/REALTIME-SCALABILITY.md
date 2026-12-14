# Realtime, WebSockets & LiveKit Scalability — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + `docs/project-intelligence/` artifacts)

---

## 1. Scope & Investigation Methodology

This document analyzes WebSocket (`/duels`, `/proctor`), Socket.IO Redis adapter fan-out, single-worker duel engine constraints (`DUELS_ENGINE_ENABLED`), matchmaking & bot-filling timers, LiveKit WebRTC SFU scaling, and background post-exam/notification workers (`AnswerAnalysisService`, `PushWorker`).

---

## 2. Source Files Inspected

| Source File | Total Lines | Inspected Range | Purpose |
|---|---:|---|---|
| `deploy/oracle/Caddyfile` | 63 | 13–21 | `/socket.io/*` -> `worker:4010`; `/livekit/*` -> `livekit:7880` |
| `deploy/oracle/docker-compose.yml` | 142 | 86–119 | `api1`/`api2` vs single `worker` (`DUELS_ENGINE_ENABLED=true`, `ANSWER_ANALYSIS_ENABLED=true`), LiveKit ports |
| `deploy/oracle/livekit.yaml` | 12 | 1–12 (full) | Single-node SFU configuration (`port: 7880`, `tcp_port: 7881`, `udp_port: 7882`) |
| `apps/api/src/common/redis-io.adapter.ts` | 26 | 1–26 (full) | `@socket.io/redis-adapter` using `RedisService.duplicatePair()` |
| `apps/api/src/duels/duels.gateway.ts` | 892 | 1–645 | In-memory duel maps, `afterInit` replica gate, 1s `matchmake()`, paid bot filling, `ask()` timers |
| `apps/api/src/duels/paid-duels.service.ts` | 467 | 1–467 (full) | Paid duel DB room transitions & `onRoomCancelled` in-process EventEmitter callback |
| `apps/api/src/proctoring/proctoring.gateway.ts` | 101 | 1–101 (full) | `/proctor` WS heartbeats, device-switch detection, admin room broadcasts |
| `apps/api/src/proctoring/proctoring.service.ts` | 799 | 87–88, 766–778 | 15s offline sweeper (`flagOffline`), Redis `proctor-offline:*` deduplication |
| `apps/api/src/proctoring/livekit.service.ts` | 36 | 1–36 (full) | LiveKit per-session room tokens (`proctor-{liveRoom}`) |
| `apps/api/src/proctoring/answer-analysis.service.ts` | 144 | 1–144 (full) | `ANSWER_ANALYSIS_ENABLED` 60s sweep & `peersOf` RAM cache |

---

## 3. Architecture & Routing Constraints

```mermaid
flowchart LR
    WS["Mobile/Web Clients (Socket.IO /duels & /proctor)"] -->|"Caddy /socket.io/*"| Worker["Single worker Node (:4010)"]
    RTC["Student/Proctor WebRTC Media"] -->|"Caddy /livekit/* + TCP 7881 / UDP 7882"| LK["LiveKit SFU (:7880)"]
    Worker -->|"Process RAM State (queue, live, userDuel, rematch, online)"| WorkerMem["Non-Replicable In-Memory State"]
    Worker -->|"RedisIoAdapter Pub/Sub"| Redis["Redis 7 (:6379, 512mb)"]
    Worker -->|"DB Sweeps: matchmake 1s, analysis 60s, push 2s"| PG["PostgreSQL 17"]
```

---

## 4. Realtime & Worker Bottlenecks (`PERF-005`)

### 4.1 Single-Instance `worker` Statefulness & Recovery Gap (`DuelsGateway`)
- **Explicit Scaling Fence (`duels.gateway.ts:121-126,158-161`):** `DUELS_ENGINE_ENABLED=true` is restricted to one `worker` container (`docker-compose.yml:103`). `api1` and `api2` reject Socket.IO handshakes (`Duel sockets are served by the dedicated duel engine`), and `Caddyfile:14-16` pins all `/socket.io/*` traffic (both `/duels` AND `/proctor`) to `127.0.0.1:4010`.
- **Non-Recoverable In-Memory Maps (`duels.gateway.ts:68-80`):** Active matchmaking queue (`queue`), live match states/answers/scores/NodeJS `setTimeout` handles (`live`), `userDuel`, `online` socket counts, `rematch`, `hostWaiting`, and `paidAnnounced` live exclusively in `worker` RAM.
- **Impact:**
  1. Cannot scale WebSockets horizontally across nodes (`RedisIoAdapter` provides Pub/Sub transport fan-out across rooms, **not shared game state**).
  2. All `/proctor` student heartbeats and admin monitoring sockets also share the single `worker` event loop with duel timers and background sweeps (`flagOffline`, `autoSubmitDue`, `answer-analysis`, `push.worker`).
  3. Any `worker` container restart or crash loses all active matches (marking duels `ABANDONED` 15 minutes later via `sweep()` at `130-132`), and note `PaidDuelsService.cancelRoom` HTTP calls arriving at `api1`/`api2` emit cancellation callbacks only in-process (`duels.gateway.ts:134`) unless routed through Redis Pub/Sub! *(Cross-verified with `docs/SCALING-AND-EXAM-INTEGRITY.md:9`.)*

### 4.2 1-Second Global Matchmaking & DB Poll Loop (`duels.gateway.ts:144,417-456`)
- `this.ticker = setInterval(() => void this.matchmake(), 1000)` executes every **1,000ms** on `worker`:
  - Unconditionally calls `startPaidRooms()` and `fillPaidRoomsWithBots()` **every second**, issuing `AppConfigService.get` checks + `prisma.duelRoom.findMany(...)` against Postgres **even when zero users are queued or online**.
  - Runs an **O(N^2)** nested scan over `entries = [...this.queue.values()]` (`428-438`) looking for closest rating matches (`ratingWindow`), while firing unawaited `startHumanDuel` / `startBotDuel` promises (each fetching `pickQuestions()` with `take: 3000` at `duels.service.ts:63`).

### 4.3 LiveKit SFU & Proctoring Media Limits (`livekit.service.ts`, `livekit.yaml`, `useProctoring.ts`)
- **Single-Node SFU:** `livekit/livekit-server:v1.9` runs on the same 4-OCPU ARM VM sharing CPU/bandwidth with Postgres, Redis, Caddy, `api1`, `api2`, and `worker`, exposing `7881/tcp` and `7882/udp` (`livekit.yaml:6-9`).
- **Per-Student Room Design (`livekit.service.ts:18-31`):** `LIVE` proctoring pre-opens 1 WebRTC room (`proctor-{liveRoom}`) per student (`preflight` mints student token with `canPublish: true` BEFORE any admin subscribes). Because every student in a `LIVE` exam streams camera + microphone (+ Android screen share) continuously to the SFU regardless of whether a human proctor is watching, bandwidth and SFU CPU scale linearly with `LIVE` exam concurrency (as explicitly cautioned in `docs/SCALING-AND-EXAM-INTEGRITY.md:170`).
- **Socket Heartbeat Load (`proctoring.gateway.ts`):** Every proctored student emits WebSocket `hb` events (`proctoring.policy.heartbeatSeconds`, schema min `5s`, max `60s`), updating `ProctorSession.lastSeenAt` in Postgres and publishing `session:update` over `RedisIoAdapter` to watching admin tabs.

### 4.4 Post-Exam Collusion Memory Spike & Push Head-of-Line Blocking
- **`AnswerAnalysisService.peersOf` (`answer-analysis.service.ts:32,107-118`):** Every 60s on `worker`, `sweep()` analyzes up to 200 recently finished attempts. For tournament attempts, `peersOf()` queries **every `FINISHED` `Attempt` + `answers` + full `Attempt.paper` JSON** for that tournament and caches up to 3 tournaments in `this.peers` (`clear()` when `>= 3`). Large tournaments (1,000+ finishers with 100-question frozen JSON papers) cause multi-hundred-MB heap spikes in `worker` RAM.
- **`PushWorker` Sequential Queue (`push.worker.ts:43-147`):** Polls `pushOutbox` every 2s (`take: 20`) and processes jobs one by one in `PAGE = 500` cursor chunks with sequential HTTP sends per `(provider, lang)` batch — delaying high-priority transactional notifications behind large promotional/tournament broadcasts.

---

## 5. Verification Status

- **Source & Test Verified:** `DuelsGateway` & `ProctoringGateway` authentication/lifecycle, `RedisIoAdapter` wiring, and `AnswerAnalysisService` DP algorithm verified via `duels/*.spec.ts`, `proctoring/*.spec.ts`, and `api-jest-real.log`.
- **Single-Worker Limits Documented:** Confirmed against `deploy/oracle/docker-compose.yml:86-103`, `Caddyfile:14-16`, and `docs/SCALING-AND-EXAM-INTEGRITY.md:9,62-63`.

---

## 6. Related Documents

- [PERFORMANCE-OVERVIEW.md](./PERFORMANCE-OVERVIEW.md)
- [BACKEND-PERFORMANCE.md](./BACKEND-PERFORMANCE.md)
- [MEASURED-BENCHMARKS.md](./MEASURED-BENCHMARKS.md)
- [PROCTORING-AND-ANTI-CHEAT.md](../competitions/PROCTORING-AND-ANTI-CHEAT.md)
- [MODULES-DUELS-TOURNAMENTS-PROCTORING.md](../backend/modules/MODULES-DUELS-TOURNAMENTS-PROCTORING.md)
