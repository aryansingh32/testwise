# 05 — System Architecture

- **Title:** Testwise System Architecture & Runtime Topology
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted changes; `pnpm -r typecheck` and API tests pass)
- **Overall Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (Verified across entry points, middleware/adapters, Redis/Postgres integrations, and Oracle production compose/Caddy configs; live VM inspection intentionally omitted per read-only policy)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document details Testwise's end-to-end distributed system architecture: client surfaces, edge proxy, stateless vs. stateful backend replica topology, data and cache tiers, real-time Socket.IO and WebRTC LiveKit channels, external service integrations, local development orchestration, and failure/degradation modes.

### Source Files Inspected

| File | Total Lines | Inspected Range | Purpose |
| :--- | :--- | :--- | :--- |
| `apps/api/src/main.ts` | 101 | 1–101 | Express tuning, CORS, Helmet, RedisIoAdapter, graceful drain |
| `apps/api/src/app.module.ts` | 220 | 1–220 | Module topology, Throttler Redis storage, `/health` endpoint |
| `apps/api/src/common/prisma.service.ts` | 35 | 1–35 | Postgres connection pool & timeout defaults |
| `apps/api/src/common/redis.service.ts` | 212 | 1–212 | Dual Redis client, distributed locks, 5s circuit breaker |
| `apps/api/src/common/redis-io.adapter.ts` | 26 | 1–26 | Socket.IO Redis pub/sub adapter |
| `apps/api/src/common/storage.service.ts` | 139 | 1–139 | Disk media uploads & HMAC-signed proctor evidence URLs |
| `apps/api/src/admin/security-enforcer.middleware.ts` | 201 | 1–120 | Global security filter (IP/device/WAF/rate-limit/maintenance) |
| `apps/api/src/payments/providers.ts` | 320 | 1–320 | Mock, Razorpay, and stub Paytm payment adapters |
| `apps/api/src/proctoring/attestation.service.ts` | 261 | 1–120 | Play Integrity & Apple App Attest verification |
| `apps/api/src/ai/ai.service.ts` | 588 | 1–130 | Coarena LLM API client |
| `deploy/oracle/docker-compose.yml` | 142 | 1–142 | Production container topology |
| `deploy/oracle/Caddyfile` | 63 | 1–63 | Edge TLS & upstream routing rules |
| `deploy/oracle/livekit.yaml` | 12 | 1–12 | LiveKit SFU ports & node IP |
| `docker-compose.yml` | 29 | 1–29 | Local dev Postgres, Redis, LiveKit |
| `webrun.sh` | 149 | 1–149 | Local full-stack launcher |

---

## 2. Actual System Architecture & Production Runtime Topology

Testwise deploys a **horizontally split NestJS monolith** behind a **Caddy 2 edge reverse proxy** on an Oracle Cloud ARM VM (`161.118.171.193`, domain `testwise.duckdns.org`). Rather than maintaining separate codebases for background workers and real-time servers, the **exact same `testwise-api:latest` Docker image** (`deploy/oracle/Dockerfile:32-40`) runs in two distinct roles controlled by environment flags:

1. **Stateless HTTP Replicas (`api1` on `:4001`, `api2` on `:4002`)**:
   - Set `DUELS_ENGINE_ENABLED="false"` and `ANSWER_ANALYSIS_ENABLED="false"` (`deploy/oracle/docker-compose.yml:90,96`).
   - Serve all REST endpoints (`/v1/*`), `/health`, `/verify/*`, static `/uploads/*`, `/payment-return`, and `/join` under Caddy `least_conn` load balancing with 5s `/health` probes (`deploy/oracle/Caddyfile:24-34`).
2. **Stateful Worker Replica (`worker` on `:4010`)**:
   - Sets `DUELS_ENGINE_ENABLED="true"` and `ANSWER_ANALYSIS_ENABLED="true"` (`deploy/oracle/docker-compose.yml:103`).
   - Owns the in-memory 1s matchmaking ticker and active duel loops (`DuelsGateway`, `PaidDuelsService`), runs post-attempt answer collusion/timing analysis (`AnswerAnalysisService`), and is the **sole upstream** for `/socket.io/*` (`deploy/oracle/Caddyfile:14-16`).

```mermaid
flowchart TB
  subgraph Clients
    M["Mobile App (Android / iOS)\nExpo SDK 57 + DeviceIntegrity"]
    W["Student Web App\nExpo Web SPA"]
    A["Admin Console\nReact 19 + Vite SPA"]
  end

  subgraph Edge["Oracle VM Edge (network_mode: host)"]
    C["Caddy 2 (TLS :443 / :80)\n/srv/admin static SPA"]
  end

  subgraph Backend["Internal Docker Network (testwise)"]
    API1["api1 (:4001)\nDUELS_ENGINE=false\nANSWER_ANALYSIS=false"]
    API2["api2 (:4002)\nDUELS_ENGINE=false\nANSWER_ANALYSIS=false"]
    WRK["worker (:4010)\nDUELS_ENGINE=true\nANSWER_ANALYSIS=true\nSocket.IO /duels & /proctor"]
    MIG["migrate (one-shot)\nprisma migrate deploy"]
    PG[("PostgreSQL 17\nmax_connections=200")]
    RD[("Redis 7\nCache, Locks, Pub/Sub,\nThrottler, WS Adapter")]
    LK["LiveKit SFU v1.9\n:7880 WS / :7881 TCP / :7882 UDP"]
    VOL[("Shared Volumes\nuploads / private-uploads")]
  end

  subgraph External["External Services"]
    RZP["Razorpay API\nOrders, Payment Links, Webhooks"]
    FB["Firebase Admin / FCM / APNs\nID Tokens & Push"]
    ATT["Google Play Integrity\nApple App Attest"]
    LLM["Coarena Model API\nLLM Generation & Enrichment"]
  end

  M -->|HTTPS /v1/*| C
  W -->|HTTPS /v1/*| C
  A -->|HTTPS /* & /v1/*| C
  M -->|WSS /socket.io/*| C
  W -->|WSS /socket.io/*| C
  A -->|WSS /socket.io/*| C
  M -->|WSS /livekit/* + WebRTC 7881/7882| C
  A -->|WSS /livekit/* + WebRTC 7881/7882| C

  C -->|/v1/*, /health, /uploads/*, /verify/*, /join, /payment-return| API1
  C -->|/v1/*, /health, /uploads/*, /verify/*, /join, /payment-return| API2
  C -->|/socket.io/*| WRK
  C -->|/livekit/*| LK
  C -->|/* fallback index.html| C

  MIG --> PG
  API1 --> PG
  API2 --> PG
  WRK --> PG
  API1 --> RD
  API2 --> RD
  WRK --> RD
  API1 --- VOL
  API2 --- VOL
  WRK --- VOL
  API1 --> RZP
  API2 --> RZP
  WRK --> FB
  API1 --> ATT
  API2 --> ATT
  API1 --> LLM
  API2 --> LLM
  API1 --> LK
  API2 --> LK
  WRK --> LK
```

---

## 3. Data Flow & Cross-Replica Synchronization

1. **HTTP Request Pipeline (`apps/api/src/main.ts:36-61`, `app.module.ts:189-219`)**:
   - `trust proxy = 1` & `query parser = 'simple'` (prevents bracketed array/object injection into Prisma filters).
   - `requestId` attaches/echoes `x-request-id`.
   - `requestMonitor` records latency/status to `MonitoringService` and `TelemetryService`.
   - Drain check sets `Connection: close` when `lifecycle.draining === true`.
   - `helmet` sets security headers (`crossOriginResourcePolicy: 'cross-origin'`, `hsts` in production).
   - `SecurityEnforcerMiddleware` checks visitor cookie (`tw_vid`), `BlockedIP`, `BlockedDevice`, active `MaintenanceWindow`, `WAFRule`, and dynamic `RateLimitRule`.
   - Global `ThrottlerGuard` enforces `300 req / 60s` backed by Redis (`throttle:` prefix) wrapped in `ResilientThrottlerStorage`.
   - Global `AllExceptionsFilter` normalizes Nest `HttpException`, Prisma errors (`P2025` -> 404, `P2002` -> 409, pool/DB down -> 503 + `Retry-After`), and body-parser errors.

2. **Cross-Replica State Sync via Redis**:
   - **Config Invalidation (`apps/api/src/app-config/app-config.service.ts:109-116,295-298`)**: Config writes execute inside a Postgres transaction with `pg_advisory_xact_lock`, invalidate Redis `cache:config:<key>`, delete local 2s cache, and publish `config:changed` on Redis pub/sub to flush `api1`, `api2`, and `worker` in-process caches.
   - **User Suspension / Revocation (`apps/api/src/common/auth.guards.ts:46-63`)**: `UserAuthGuard` caches active users locally for 5s, checks `revoked:user:<id>` in Redis, and broadcasts `user:invalidated` across instances.
   - **Distributed Background Locks (`apps/api/src/common/redis.service.ts:102-123`)**: Cron/interval jobs (`NotificationScheduler`, `PushWorker`, `TournamentsService`, `AttemptsService`, `PaymentsService`, `ProctoringService`, `PaidDuelsService`) wrap sweeps in `redis.withLock(name, ttlMs, fn)` using atomic `SET NX PX` + Lua token release so only one instance executes a given sweep tick.
   - **Socket.IO Fan-Out (`apps/api/src/common/redis-io.adapter.ts:12-26`)**: `RedisIoAdapter` attaches `@socket.io/redis-adapter` using `RedisService.duplicatePair()` so HTTP endpoints on `api1`/`api2` (e.g., proctor warnings/terminations or paid duel notifications) can emit events to sockets connected to `worker`.

3. **Shared Disk Media Volumes (`apps/api/src/common/storage.service.ts:8,73-139`)**:
   - Public images/videos (`StorageService`) write to `/repo/apps/api/uploads` (served statically at `/uploads/*` with `maxAge: 7d`).
   - Private proctor snapshots & audio clips (`PrivateStorageService`) write to `/repo/apps/api/private-uploads` and are **never** served statically; admins access them via HMAC-SHA256 signed URLs (`/v1/proctor/evidence?key=...&exp=...&sig=...`, 900s TTL) keyed from `evidence:${JWT_ADMIN_SECRET}`.
   - Both directories map to Docker named volumes (`uploads`, `private_uploads`) shared across `api1`, `api2`, and `worker` (`deploy/oracle/docker-compose.yml:19-21,139-140`).

---

## 4. Local Development vs. Production Topology

| Aspect | Local Development (`docker-compose.yml` + `webrun.sh`) | Production (`deploy/oracle/docker-compose.yml`) |
| :--- | :--- | :--- |
| **PostgreSQL** | `postgres:17-alpine` on `127.0.0.1:5433` (`testwise`/`testwise`) | `testwise-postgres` (`postgres:17-alpine`) on internal Docker network, tuned for 24 GB ARM VM |
| **Redis** | `redis:7-alpine` on `127.0.0.1:6379` | `testwise-redis` (`512mb` `volatile-lru`) |
| **LiveKit** | `livekit/livekit-server:v1.9 --dev` (`devkey`/`secret`, `:7880`) | `testwise-livekit` with `livekit.yaml` & `node_ip: 161.118.171.193` |
| **API Process** | Single Nest watcher process (`:4000`) with `DUELS_ENGINE_ENABLED` unset (= enabled) | `api1` (`:4001`) + `api2` (`:4002`) + `worker` (`:4010`) + one-shot `migrate` |
| **Admin SPA** | Vite dev server on `:5173` (`VITE_API_URL=http://localhost:4000`) | Static bundle built with `VITE_API_URL=""` served by Caddy (`:443`) |
| **Student App** | Expo Metro web (`:8081`) or mobile Expo dev client (`EXPO_PUBLIC_API_URL`) | Built via EAS (`preview` APK / `production` AAB -> `https://testwise.duckdns.org`) |

---

## 5. Graceful Shutdown, Failure Handling & Degradation

```mermaid
sequenceDiagram
  participant Docker as Docker / Orchestrator
  participant API as NestJS Process (main.ts)
  participant Health as GET /health
  participant Caddy as Caddy Load Balancer

  Docker->>API: SIGTERM
  API->>API: lifecycle.draining = true
  API->>API: Add "Connection: close" header to responses
  Caddy->>Health: Poll /health every 5s
  Health-->>Caddy: HTTP 503 { ok: false, status: "draining" }
  Note over Caddy: Stops routing new HTTP requests to this replica
  API->>API: Wait SHUTDOWN_DELAY_MS (3000ms in prod)
  API->>API: server.close() + sweep idle keep-alive every 200ms
  API->>API: Race drain vs SHUTDOWN_TIMEOUT_MS (25000ms)
  API->>API: app.close() -> Prisma $disconnect & Redis quit
  API->>Docker: process.exit(0)
```

- **Redis Unavailability**:
  - `RedisService` (`apps/api/src/common/redis.service.ts:28-44`) triggers a **5-second circuit breaker** on command failures and falls back to in-process `Map` caches, counters, locks, and `EventEmitter` pub/sub.
  - `ResilientThrottlerStorage` (`apps/api/src/common/resilient-throttler-storage.ts`) trips a 5-second circuit breaker to in-memory rate-limit counters.
  - `/health` (`apps/api/src/app.module.ts:91-105`) reports HTTP `200` with `status: "degraded"` when Redis is `DOWN` (as long as Postgres responds within 1.5s), preventing Caddy from taking down the entire API during transient Redis restarts.
- **Database Unavailability**:
  - `PrismaService` bounds `connect_timeout=3` and `pool_timeout=8` (`apps/api/src/common/prisma.service.ts:13-14`, overridden to `pool_timeout=10` in prod `DATABASE_URL`).
  - `/health` races `SELECT 1` against a 1500ms timeout and returns HTTP `503` when Postgres is unreachable.
- **Uncaught Errors**: `main.ts:25-31` logs `unhandledRejection` without crashing active exams, while `uncaughtException` logs and exits (`process.exit(1)`) so Docker restarts the container.

---

## 6. Verification Status & Known Limitations

- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (Confidence: `HIGH`). Graceful shutdown, health, Redis fallback, throttler, and production env checks are also covered in unit tests (`apps/api` 53 suites / 407 tests passing).
- **Known Limitations:**
  1. **Single-Worker Realtime Bottleneck**: All Socket.IO traffic (`/duels` and `/proctor`) and in-memory duel state run on a single `worker` container (`deploy/oracle/Caddyfile:14-16`); if `worker` restarts, active duels in memory are lost (`DuelsGateway` relies on 5-minute Postgres sweepers to clean orphaned matches).
  2. **Local Disk Volume Coupling**: `uploads` and `private-uploads` use Docker local named volumes on the single Oracle VM (`deploy/oracle/docker-compose.yml:139-140`), preventing multi-host horizontal scaling without swapping `StorageService` / `PrivateStorageService` to S3/R2 object storage (as noted in `apps/api/src/common/storage.service.ts:40-41`).

### Related Documents
- [04-TECHNOLOGY-STACK.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/04-TECHNOLOGY-STACK.md)
- [07-MODULE-DEPENDENCY-MAP.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/07-MODULE-DEPENDENCY-MAP.md)
- [architecture/APPLICATION-ARCHITECTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/APPLICATION-ARCHITECTURE.md)
- [architecture/BACKEND-ARCHITECTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/BACKEND-ARCHITECTURE.md)
- [architecture/CONFIGURATION-ARCHITECTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/CONFIGURATION-ARCHITECTURE.md)
