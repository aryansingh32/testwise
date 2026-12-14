# Backend Architecture

- **Title:** Testwise Backend Architecture
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (Core architecture, deployment topology, middleware/guard/filter pipeline, modular NestJS graph verified directly from source; runtime verification against live containers not performed)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document covers the architecture of the Testwise backend (`apps/api/src/`), its NestJS module wiring, HTTP request lifecycle, WebSocket adapter, deployment topology (`deploy/oracle/`), database/Redis connectivity, file storage model, and cross-replica state synchronization.

**Methodology:** Exhaustive line-by-line source inspection of `apps/api/src/main.ts`, `apps/api/src/app.module.ts`, all 28 files in `apps/api/src/common/`, `apps/api/src/admin/security-enforcer.middleware.ts`, `apps/api/src/admin/request-monitor.ts`, all 45 HTTP controllers, both WebSocket gateways, key domain services, and Oracle deployment manifests (`deploy/oracle/docker-compose.yml`, `deploy/oracle/Caddyfile`).

### Source Files Inspected

| File | Line Count | Inspected Range | Purpose |
| :--- | :--- | :--- | :--- |
| `apps/api/src/main.ts` | 101 | 1–101 | Process bootstrap, Express middleware, Redis WS adapter, graceful shutdown |
| `apps/api/src/app.module.ts` | 220 | 1–220 | Root `AppModule`, 13 internal `@Module`s, global `ThrottlerGuard` & `AllExceptionsFilter`, `HealthController` |
| `apps/api/src/common/prisma.service.ts` | 35 | 1–35 | PrismaClient lifecycle & slow/timeout connection options |
| `apps/api/src/common/redis.service.ts` | 212 | 1–212 | Dual `ioredis` client (commands + pub/sub), distributed locking, graceful fallback |
| `apps/api/src/common/redis-io.adapter.ts` | 26 | 1–26 | `@socket.io/redis-adapter` wiring for cross-replica Socket.IO emits |
| `apps/api/src/common/resilient-throttler-storage.ts` | 32 | 1–32 | Redis throttler storage with 5s circuit breaker to in-memory storage |
| `apps/api/src/common/production-env.ts` | 16 | 1–16 | Startup environment guardrails in `NODE_ENV=production` |
| `apps/api/src/common/request-id.ts` | 18 | 1–18 | `x-request-id` extraction/generation middleware |
| `apps/api/src/common/lifecycle.ts` | 2 | 1–2 | Shared mutable `lifecycle.draining` flag |
| `apps/api/src/common/all-exceptions.filter.ts` | 129 | 1–129 | Global HTTP exception mapper & sanitized system error auditing |
| `apps/api/src/common/auth.guards.ts` | 134 | 1–134 | `UserAuthGuard` (5s cache + Redis revocation) and `AdminAuthGuard` (RBAC) |
| `apps/api/src/common/zod.pipe.ts` | 20 | 1–20 | Input budget check + Zod schema validation pipe |
| `apps/api/src/common/storage.service.ts` | 139 | 1–139 | Public/private filesystem media storage + HMAC-signed evidence URLs |
| `apps/api/src/admin/security-enforcer.middleware.ts` | 201 | 1–201 | Visitor cookie, IP CIDR block, device block, maintenance mode, WAF, dynamic rate limiting |
| `apps/api/src/admin/request-monitor.ts` | 50 | 1–50 | Post-response `RequestLog` persistence & HTTP synthetic activity recording |
| `deploy/oracle/docker-compose.yml` | 142 | 1–142 | Multi-container service definitions (`api1`, `api2`, `worker`, `postgres`, `redis`, `livekit`, `caddy`) |
| `deploy/oracle/Caddyfile` | 63 | 1–63 | Edge TLS proxy, load balancing, WebSocket/LiveKit routing, admin SPA serving |

---

## 2. Actual Implementation Overview

Testwise runs as a **single NestJS 11 / Express TypeScript monolith** (`apps/api`) organized into a root `AppModule` containing **13 module declarations** directly in `apps/api/src/app.module.ts`, exposing **45 HTTP `@Controller` classes** and **2 Socket.IO `@WebSocketGateway` namespaces** (`/duels` and `/proctor`), backed by **PostgreSQL 17** (via Prisma) and **Redis 7** (via `ioredis`).

In production (`deploy/oracle/docker-compose.yml` + `deploy/oracle/Caddyfile`), the exact same NestJS binary is deployed as **three horizontally split Node.js containers** behind **Caddy**:
1. **`api1` (`127.0.0.1:4001`) & `api2` (`127.0.0.1:4002`)**: Stateless HTTP API replicas (`DUELS_ENGINE_ENABLED="false"`, `ANSWER_ANALYSIS_ENABLED="false"`).
2. **`worker` (`127.0.0.1:4010`)**: Stateful real-time & background engine replica (`DUELS_ENGINE_ENABLED="true"`, `ANSWER_ANALYSIS_ENABLED="true"`), pinned as the **sole upstream** for `/socket.io/*`.

Supporting infrastructure containers in the stack:
- **`postgres`** (`postgres:17-alpine`): Primary transactional database; Prisma connection pool configured via `DATABASE_URL` (`connection_limit=25&pool_timeout=10&connect_timeout=3`).
- **`redis`** (`redis:7-alpine`): Shared throttler counters, dynamic rate-limit counters, distributed job locks (`job:*`), user revocation cache (`revoked:user:*`), pub/sub invalidation (`config:changed`, `user:invalidated`), proctor disconnect deduplication (`proctor:offline:*`), and Socket.IO Redis adapter streams.
- **`livekit`** (`livekit/livekit-server:v1.9`): WebRTC SFU for live proctoring video/audio/screen streams (`/livekit/*` signaling + `7881/tcp`, `7882/udp` media).
- **`caddy`**: Edge reverse proxy, TLS termination, static admin SPA (`/srv/admin`), and `/health`-checked `least_conn` HTTP load balancer (`api1`, `api2`).

All three API/worker containers share two host/Docker volumes (`uploads:/repo/apps/api/uploads` and `private_uploads:/repo/apps/api/private-uploads`) so media uploaded to `api1` or `api2` is readable across replicas and by `worker`.

---

## 3. Edge & Cluster Topology

```mermaid
flowchart LR
    ClientMob["Mobile / Web Client"]
    ClientAdmin["Admin SPA Browser"]
    Caddy["Caddy Edge Proxy (TLS)"]

    subgraph Compute["NestJS Containers (Same Image)"]
        API1["api1 :4001 (HTTP only; Duels/Analysis OFF)"]
        API2["api2 :4002 (HTTP only; Duels/Analysis OFF)"]
        Worker["worker :4010 (Socket.IO /duels & /proctor + Analysis ON)"]
    end

    subgraph Stateful["Data & Media Plane"]
        PG[("Postgres 17")]
        Redis[("Redis 7 (Locks, Pub/Sub, Throttler, IO Adapter)")]
        LK["LiveKit Server v1.9 (:7880)"]
        Vol["Shared Volumes: uploads & private-uploads"]
    end

    ClientMob -->|"/v1/*, /health, /verify/*, /uploads/*, /payment-return, /join"| Caddy
    ClientMob -->|"/socket.io/*"| Caddy
    ClientMob -->|"/livekit/*"| Caddy
    ClientAdmin -->|"/* (SPA /srv/admin) & /v1/* & /socket.io/*"| Caddy

    Caddy -->|"least_conn + /health check every 5s"| API1
    Caddy -->|"least_conn + /health check every 5s"| API2
    Caddy -->|"pinned upstream"| Worker
    Caddy -->|"handle_path /livekit/*"| LK

    API1 --> PG
    API2 --> PG
    Worker --> PG
    API1 --> Redis
    API2 --> Redis
    Worker --> Redis
    API1 --- Vol
    API2 --- Vol
    Worker --- Vol
```

### Routing Split (`deploy/oracle/Caddyfile:14-34`)
- `/socket.io/*` -> `127.0.0.1:4010` (`worker` only — avoids Socket.IO polling/sticky-session split across `api1`/`api2`, while `DuelsGateway`'s in-memory matchmaking and `live` duel maps remain coherent on one node).
- `/livekit/*` -> stripped `/livekit` prefix and proxied to `127.0.0.1:7880`.
- `/v1/*`, `/health`, `/verify/*`, `/uploads/*`, `/payment-return`, `/join` -> `127.0.0.1:4001 127.0.0.1:4002` with `lb_policy least_conn`, `health_uri /health`, `health_interval 5s`, `health_timeout 2s`, `fail_duration 10s`, `max_fails 2`.
- All other paths -> static admin SPA from `/srv/admin` with `try_files {path} /index.html` fallback.

---

## 4. Module Dependency Graph (`apps/api/src/app.module.ts`)

`apps/api/src/app.module.ts` defines `@Global() CoreModule` (lines 78–92) and registers 12 domain modules alongside `ThrottlerModule.forRootAsync` (lines 189–201) and `HealthController` (`GET /health`, lines 94–113):

```mermaid
flowchart TD
    Root["AppModule (app.module.ts)"]
    Core["CoreModule (@Global)\nPrismaService, RedisService, StorageService,\nAuditService, TokensService, AppConfigService,\nTelemetryService"]
    Throttler["ThrottlerModule (60s / 300 req)\nResilientThrottlerStorage + ThrottlerGuard"]
    Notif["NotificationsModule\nNotificationsService, PushProviders,\nPushWorker, CampaignsService, NotificationScheduler"]
    Wallet["WalletModule\nWalletService, LedgerService,\nPaymentsService, ReferralService"]
    Proctor["ProctoringModule\nLiveKitService, AttestationService,\nProctorBus, ProctoringService,\nProctoringGateway, AnswerAnalysisService"]
    Engage["CompetitionModule\nStreakService, XpService, GameCoinsService,\nTestsService, AttemptsService"]
    Duels["DuelsModule\nDuelsService, PaidDuelsService, DuelsGateway"]
    Identity["IdentityModule\nFirebaseVerifier, AuthService"]
    Admin["AdminModule\nMonitoringService, AnalyticsService,\nSecurity/Ops/Payments/Exports controllers"]
    Content["ContentModule\nStoreService, Support controllers, Catalog"]
    Practice["PracticeModule\nPracticeService"]
    Tourn["TournamentsModule\nTournamentsService, RegistrationsService, ResultsService"]
    Cms["CmsModule\nHome & CMS Admin"]
    Ai["AiModule\nAiService, AiEnrichmentService"]

    Root --> Core
    Root --> Throttler
    Root --> Notif
    Root --> Wallet
    Root --> Proctor
    Root --> Engage
    Root --> Duels
    Root --> Identity
    Root --> Admin
    Root --> Content
    Root --> Practice
    Root --> Tourn
    Root --> Cms
    Root --> Ai

    Admin -->|"imports"| Notif
    Admin -->|"imports"| Wallet
    Admin -->|"imports"| Proctor
    Duels -->|"imports"| Wallet
    Proctor -->|"imports"| Notif
    Engage -->|"imports"| Notif
    Engage -->|"imports"| Proctor
    Engage -->|"imports"| Wallet
    Tourn -->|"imports"| Notif
    Tourn -->|"imports"| Proctor
    Tourn -->|"imports"| Wallet
    Wallet -->|"imports"| Notif
    Content -->|"imports"| Engage
    Content -->|"imports"| Wallet
    Content -->|"imports"| Notif
    Cms -->|"imports"| Content
    Cms -->|"imports"| Engage
    Cms -->|"imports"| Notif
```

Note that `CoreModule` is decorated with `@Global()` (`app.module.ts:78`), making `PrismaService`, `RedisService`, `StorageService`, `AuditService`, `TokensService`, `AppConfigService`, and `TelemetryService` injectable across every module without explicit re-import. Note also that `PetController` and `AdminPetController` (`PetService`) and `AdminAiController`/`StudentAiController` (`AiService`) are declared inside their respective domain modules (`AdminModule`/`AiModule` etc.), whereas `PracticeController` is declared directly in `PracticeModule` (`apps/api/src/practice/practice.module.ts:1-12`).

---

## 5. HTTP Request Lifecycle & Middleware Pipeline

Every incoming HTTP request traverses a deterministic multi-layer pipeline configured in `main.ts` and `app.module.ts`:

```mermaid
sequenceDiagram
    participant C as Client / Caddy
    participant R as requestId (main.ts:39)
    participant M as requestMonitor (main.ts:40)
    participant D as Drain Check (main.ts:42)
    participant H as Helmet & CORS (main.ts:47-61)
    participant S as SecurityEnforcerMiddleware (app.module.ts:217)
    participant T as ThrottlerGuard (APP_GUARD)
    participant G as Route AuthGuard (UserAuthGuard / AdminAuthGuard)
    participant P as ZodPipe (zod.pipe.ts)
    participant K as Controller -> Service -> Prisma/Redis
    participant F as AllExceptionsFilter (APP_FILTER)

    C->>R: HTTP Request
    R->>R: Accept safe x-request-id or assign UUID; set x-request-id response header
    R->>M: Attach res.once('finish') listener (concurrency cap = 100)
    M->>D: If lifecycle.draining === true, set Connection: close
    D->>H: Apply security headers (HSTS in prod) & CORS policy
    H->>S: Skip if /health; else visitor cookie tw_vid -> BlockedIP -> BlockedDevice -> Maintenance -> WAF -> DynRateLimit
    alt Blocked by SecurityEnforcer
        S-->>C: 403 / 429 / 503 JSON response
    else Passed SecurityEnforcer
        S->>T: Global rate limit (300 req / 60s via ResilientThrottlerStorage)
        T->>G: Verify Bearer JWT, cache/revocation, RBAC @RequirePermission
        G->>P: assertInputBudget (maxNodes=20k, maxDepth=32, maxArray=2k) + Zod parse
        P->>K: Execute business handler
        alt Exception thrown
            K->>F: Map HttpException / Prisma code / body-parser error -> HTTP status + Audit
            F-->>C: Normalized error JSON
        else Success
            K-->>C: JSON response (200/201)
        end
    end
    Note over M: On res finish: log redacted RequestLog & upsert HTTP VisitorSession
```

### Detailed Pipeline Stages
1. **Startup Env Guardrail (`apps/api/src/main.ts:35`, `apps/api/src/common/production-env.ts:2-16`):** Before creating the Nest application, when `NODE_ENV === 'production'`, `validateProductionEnvironment` throws if `JWT_USER_SECRET` or `JWT_ADMIN_SECRET` is `< 32` characters, if the two secrets match, or if `CORS_ORIGINS` is empty or contains non-HTTPS non-localhost origins.
2. **Nest/Express Initialization (`main.ts:36-38`):** `NestFactory.create(AppModule, { rawBody: true })` preserves raw payload buffers required for webhook HMAC verification. Sets `trust proxy` = `1` (honors single Caddy hop `X-Forwarded-For`) and `query parser` = `'simple'`.
3. **Request Correlation (`common/request-id.ts:12-18`):** Reuses incoming `x-request-id` if it matches `/^[A-Za-z0-9._-]{8,64}$/`; otherwise generates `crypto.randomUUID()`. Echoes `x-request-id` on response and attaches `req.requestId`.
4. **Request Telemetry (`admin/request-monitor.ts:9-50`):** Registers `res.once('finish')` to invoke `MonitoringService.logRequest(...)` (redacting query/body/userAgent to `null`, using matched `req.route?.path ?? '[unmatched]'`, capped at `pending >= 100` concurrent writes) and `TelemetryService.recordHttpActivity(...)`.
5. **Graceful Drain Header (`main.ts:42-45`):** Checks `lifecycle.draining` and sets `Connection: close` so Caddy & mobile keep-alive pools tear down sockets prior to container stop.
6. **Helmet & CORS (`main.ts:47-61`):** `helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' }, hsts: NODE_ENV === 'production' })`. Production CORS parses comma-separated `CORS_ORIGINS`; dev allows arbitrary origins plus LAN/Tailscale regex `devLanOrigin`. Exposes `x-request-id`, `retry-after`, and `x-visitor-id`.
7. **Security Enforcer (`admin/security-enforcer.middleware.ts:41-201`):** Applied via `AppModule.configure()` `.forRoutes('*')`:
   - Bypasses `/health` (`line 93`).
   - Issues/echoes `tw_vid` visitor cookie (`365d` `httpOnly`, `sameSite: 'lax'`) and `x-visitor-id` header (`line 96`).
   - Loads `BlockedIP`, `BlockedDevice`, `WAFRule`, `RateLimitRule`, `MaintenanceWindow` via a **3s** single-flight local cache (`lines 60-90`).
   - Evaluates IPv4/CIDR IP blocks (403 `IP_BLOCKED`, exempting `127.0.0.1` on `/v1/admin/enterprise/security`), device ID/fingerprint header blocks (403 `DEVICE_BLOCKED`), MaintenanceWindow (503 `MAINTENANCE_ACTIVE` + `Retry-After: 120`, exempting `/v1/admin`, `/v1/app/config`, `/v1/payments/webhooks`, `/uploads`), WAF rules (403 `WAF_BLOCKED` on non-test rules matching `rawUrl + decodedUrl + ua + body.slice(0,1200)`), and dynamic path/method rate limits in Redis (`dynrl:...`, 429 `RATE_LIMITED`).
8. **Global Throttler (`app.module.ts:189-206`, `common/resilient-throttler-storage.ts:11-32`):** Default ceiling **300 requests / 60,000 ms** backed by Redis (`throttle:` prefix) with a **5s** circuit breaker falling back to in-memory storage on Redis failure.
9. **Static Uploads (`main.ts:65-66`):** `GET /uploads/*` serves `apps/api/uploads` via Express static middleware (`maxAge: '7d'`, `index: false`). Private proctoring evidence is NOT mounted here; it lives in `apps/api/private-uploads` (`storage.service.ts:24-28`) and requires an HMAC-signed query token at `GET /v1/proctor/evidence`.
10. **Guards, Pipes, Global Filter:** Per-route `UserAuthGuard` / `AdminAuthGuard`, explicit `ZodPipe` input budget + validation, and global `AllExceptionsFilter`.

---

## 6. Cross-Replica State & Inter-Process Synchronization

Because `api1`, `api2`, and `worker` run as independent Node.js processes, NestJS splits shared state across three mechanisms:

| Mechanism | Scope / Keys / Channels | Consumers |
| :--- | :--- | :--- |
| **Redis Pub/Sub (`RedisService.onMessage`)** | `config:changed`, `user:invalidated` | Invalidates local `AppConfigService` map (`app-config.service.ts:95`) and `UserAuthGuard.userCache` (`auth.guards.ts:49-53`) across all replicas |
| **Redis Socket.IO Adapter (`RedisIoAdapter`)** | `@socket.io/redis-adapter` pub/sub streams | Allows HTTP routes on `api1`/`api2` (e.g., `AdminProctorController`, `ProctoringService`) to emit `/proctor` events via `ProctorBus` through Redis to `worker`'s connected sockets (`proctoring.gateway.ts`) |
| **Redis Distributed Locks (`RedisService.withLock`)** | `job:push`, `job:notification-scheduler`, `job:auto-submit`, `job:tournament-lifecycle`, `job:expire-orders`, `job:proctor-offline`, `job:proctor-retention`, `job:answer-analysis`, `job:paid-duels-sweep` | Single-leader execution of periodic background ticks using `SET key token PX ttlMs NX` + Lua compare-and-delete (`redis.service.ts:89-121`) |
| **Node-local Single-Process State** | `DuelsGateway` matchmaking queue & `live` duel maps; `PaymentsService.inflight` single-flight map; `SecurityEnforcerMiddleware.cache` (3s); `AuthService.streakCache` (200k max); `TtlCache` maps in `AttemptsService` & `HomeController` | Safe for pinned `/duels` on `worker` or short-lived cache; creates multi-replica drift where explicit Redis pub/sub invalidation is absent (see Findings) |

---

## 7. Health Check, Timeouts, & Graceful Shutdown

- **Health Endpoint (`app.module.ts:94-113`):** `GET /health` executes `SELECT 1` against Postgres (1,500 ms race timeout) and `redis.ping()` (1,000 ms race timeout). Returns `200` with `{ ok: true, db: true, redis: true, draining: lifecycle.draining }` when both pass and `draining === false`, or **HTTP 503** (`ServiceUnavailableException`) when DB is down or draining is active (Redis failure alone flips `redis: false` in the body but returns 200 unless DB fails or draining is true — verified at `app.module.ts:103,108`: `if (!db || lifecycle.draining) throw new ServiceUnavailableException(body)`).
- **Socket Keep-Alive Alignment (`main.ts:69-70`):** `server.keepAliveTimeout = 65_000` and `server.headersTimeout = 66_000` exceed standard 60s reverse-proxy idle timeouts to avoid Caddy 502 race conditions.
- **Shutdown Sequence (`main.ts:72-97`):** On `SIGTERM` or `SIGINT`, sets `lifecycle.draining = true` immediately (causing `/health` to return 503 and responses to carry `Connection: close`), optionally waits `SHUTDOWN_DELAY_MS` (default 0 ms) for proxy healthcheck convergence, closes idle keep-alive sockets every 200ms while waiting up to `SHUTDOWN_TIMEOUT_MS` (default 10,000 ms) for `app.close()`, and exits with code 1 if `app.close()` rejects.

---

## 8. Configuration & Verification Status

| Area | Verification Status | Confidence | Source Citation |
| :--- | :--- | :--- | :--- |
| Bootstrap, Keep-Alive, Graceful Drain | `IMPLEMENTED_SOURCE_VERIFIED` | HIGH | `apps/api/src/main.ts:21-101` |
| Production Env Startup Guardrails | `IMPLEMENTED_AND_TEST_VERIFIED` | HIGH | `apps/api/src/common/production-env.ts:2-16`; `production-env.spec.ts` |
| Caddy Routing & 3-Container Topology | `IMPLEMENTED_SOURCE_VERIFIED` | HIGH | `deploy/oracle/Caddyfile:14-34`; `deploy/oracle/docker-compose.yml:1-142` |
| `HealthController` DB + Redis + Drain Probe | `IMPLEMENTED_SOURCE_VERIFIED` | HIGH | `apps/api/src/app.module.ts:94-113` |
| `SecurityEnforcerMiddleware` Pipeline | `IMPLEMENTED_AND_TEST_VERIFIED` | HIGH | `apps/api/src/admin/security-enforcer.middleware.ts:41-201`; `security-enterprise.spec.ts:22-106` |
| `AllExceptionsFilter` & Sanitized Error Audit | `IMPLEMENTED_AND_TEST_VERIFIED` | HIGH | `apps/api/src/common/all-exceptions.filter.ts:70-129`; `all-exceptions.filter.spec.ts:1-98` |
| Multi-Replica Sync Gaps (`API-001`, `API-002`, `API-003`) | `PARTIALLY_IMPLEMENTED` / `BROKEN` | HIGH | `paid-duels.service.ts:356`; `security-enforcer.middleware.ts:51-53`; `pet.service.ts:451-486` |

---

## 9. Known Limitations & Architecture Findings

- **`API-001` (`BROKEN` cross-replica state, HIGH confidence):** `PaidDuelsService.cancelRoom()` (`apps/api/src/duels/paid-duels.service.ts:356`) notifies only in-process listeners (`roomCancelledListeners`). When an admin cancels a paid duel room or closes an offer via HTTP (`api1`/`api2`), `worker`'s `DuelsGateway` is never notified over Redis pub/sub, and `PaidDuelsService.sweep()` (`384-388`) skips rooms already marked `CANCELLED`, leaving `worker`'s in-memory `userDuel` map stale until reconnect or forfeit.
- **`API-002` (`PARTIALLY_IMPLEMENTED` cache invalidation, HIGH confidence):** `SecurityEnforcerMiddleware.invalidateCache()` (`apps/api/src/admin/security-enforcer.middleware.ts:51-53`) only clears local `this.cache` on the HTTP replica executing an admin mutation, without publishing to Redis pub/sub. Other replicas serve stale IP blocks, device bans, WAF rules, dynamic rate limits, or maintenance windows for up to 3 seconds.
- **`API-003` (`PARTIALLY_IMPLEMENTED` lock omission, HIGH confidence):** `PetService` (`apps/api/src/pet/pet.service.ts:451-486`) runs its hourly collective-model retrain loop on every replica (`api1`, `api2`, `worker`) without `RedisService.withLock`, triggering redundant database scans before colliding on `CollectiveLearningModel.version` (`P2002`).
- **`API-006` (`PARTIALLY_IMPLEMENTED` unredacted first-request visitor correlation, HIGH confidence):** In `AppModule`, `requestMonitor` (`main.ts:40`) registers its `finish` handler before `SecurityEnforcerMiddleware` runs `ensureVisitorCookie` (`security-enforcer.middleware.ts:96`), which writes `tw_vid` to `res.cookie` / `x-visitor-id` response header rather than mutating `req.headers`. In `request-monitor.ts:38`, `extractVisitorId(req)` reads `req.headers`, yielding `null` for `TelemetryService.recordHttpActivity` on a client's very first unauthenticated request.
- **`API-007` (`PARTIALLY_IMPLEMENTED` route-template logging on middleware blocks, HIGH confidence):** `requestMonitor` (`admin/request-monitor.ts:27`) falls back to `req.route?.path ?? '[unmatched]'`. Requests short-circuited by `SecurityEnforcerMiddleware` (403 IP/device/WAF, 429 rate-limit, 503 maintenance) or `ThrottlerGuard` before controller dispatch record `path = '[unmatched]'` in `RequestLog` and `MonitoringService`.

---

## 10. Related Documents

- [BACKEND-OVERVIEW.md](../backend/BACKEND-OVERVIEW.md)
- [EVENT-ARCHITECTURE.md](./EVENT-ARCHITECTURE.md)
- [REALTIME-ARCHITECTURE.md](./REALTIME-ARCHITECTURE.md)
- [COMPLETE-API-REFERENCE.md](../backend/COMPLETE-API-REFERENCE.md)
- [CACHING.md](../backend/CACHING.md)
- [TRANSACTIONS-AND-CONCURRENCY.md](../backend/TRANSACTIONS-AND-CONCURRENCY.md)
