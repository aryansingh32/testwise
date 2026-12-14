# Security Architecture — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + `docs/project-intelligence/` artifacts)

---

## 1. Scope & Investigation Methodology

This document analyzes the end-to-end runtime security posture of the Testwise platform across edge TLS/routing (`deploy/oracle/Caddyfile`), HTTP server hardening (`apps/api/src/main.ts`, `app.module.ts`), authentication and token rotation (`TokensService`, `AuthService`, `FirebaseVerifier`), request filtering and rate limiting (`SecurityEnforcerMiddleware`, `ThrottlerGuard`, `AllExceptionsFilter`), WebSocket authentication (`/duels`, `/proctor`), cryptographic storage signing (`PrivateStorageService`, `StorageService`), and production environment startup validation (`production-env.ts`).

Methodology: exhaustive line-by-line inspection of backend security guards, NestJS middleware, TypeScript/Expo client token handlers, deployment manifests, and Jest unit/integration specs (`api-jest-real.log`, `mobile-test-api.log`). No secret files, credentials, or production VM data were accessed.

---

## 2. Source Files Inspected

| Source File | Total Lines | Inspected Range | Purpose |
|---|---:|---|---|
| `deploy/oracle/Caddyfile` | 63 | 1–63 (full) | Edge reverse proxy, HTTP/WS routing, load balancing |
| `deploy/oracle/docker-compose.yml` | 142 | 1–142 (full) | Multi-container topology, secrets wiring, resource isolation |
| `deploy/oracle/Dockerfile` | 45 | 1–45 (full) | Production container image build & non-root/entrypoint setup |
| `apps/api/src/main.ts` | 101 | 1–101 (full) | Helmet, CORS, `trust proxy`, JSON rawBody, static uploads, shutdown drain |
| `apps/api/src/app.module.ts` | 220 | 1–220 (full) | Global `ThrottlerGuard`, `AllExceptionsFilter`, `SecurityEnforcerMiddleware`, `/health` |
| `apps/api/src/common/production-env.ts` | 16 | 1–16 (full) | Boot-time secret length/distinctness & HTTPS CORS validation |
| `apps/api/src/common/auth.guards.ts` | 134 | 1–134 (full) | `UserAuthGuard`, `AdminAuthGuard`, Redis revocation & Pub/Sub cache invalidation |
| `apps/api/src/common/tokens.service.ts` | 147 | 1–147 (full) | HS256 JWT issue/verify, refresh rotation & reuse-grace revocation, proctor tokens |
| `apps/api/src/common/all-exceptions.filter.ts` | 129 | 1–129 (full) | Error sanitization, Prisma error mapping, PII-redacted 5xx `AuditEvent` logging |
| `apps/api/src/common/input-budget.ts` | 17 | 1–17 (full) | Structural JSON payload bounds (`maxNodes`, `maxArrayLength`, `maxDepth`) |
| `apps/api/src/common/resilient-throttler-storage.ts` | 32 | 1–32 (full) | Fails-open wrapper around Redis throttler |
| `apps/api/src/common/storage.service.ts` | 139 | 1–139 (full) | Public upload magic-byte verification & private evidence HMAC URL signing |
| `apps/api/src/common/redis.service.ts` | 212 | 1–212 (full) | Redis timeouts, 5s circuit breaker, distributed locks (`RELEASE_LOCK` Lua) |
| `apps/api/src/auth/auth.controller.ts` | 76 | 1–76 (full) | Auth HTTP routes & per-route rate limits |
| `apps/api/src/auth/auth.service.ts` | 372 | 1–372 (full) | Password hashing (`bcrypt` cost 12), lockout, OTP/Firebase login, refresh, logout |
| `apps/api/src/auth/firebase-verifier.ts` | 67 | 1–67 (full) | Firebase Admin ID token verification |
| `apps/api/src/admin/security-enforcer.middleware.ts` | 201 | 1–201 (full) | IP CIDR blocklist, device blocklist, WAF regex matching, dynamic rate limit, maintenance |
| `apps/api/src/admin/enterprise-security.controller.ts` | 503 | 1–503 (full) | WAF/IP/Device/RateLimit CRUD, regex tester, coin-integrity & fraud endpoints |
| `apps/api/src/duels/duels.gateway.ts` | 892 | 1–892 (full) | `/duels` Socket.IO JWT handshake & input budgets |
| `apps/api/src/proctoring/proctoring.gateway.ts` | 101 | 1–101 (full) | `/proctor` Socket.IO student/admin auth handshake |
| `apps/mobile/src/lib/api.ts` | 351 | 1–351 (full) | Client bearer refresh deduplication, retry safety |
| `apps/mobile/src/lib/storage.ts` | 39 | 1–39 (full) | `SecureStore` (native) vs `localStorage` (web) session persistence |

---

## 3. Actual Implementation Description

| Security Layer | Implementation Summary | Status | Confidence |
|---|---|---|---|
| **Edge Reverse Proxy (`Caddyfile`)** | Terminates HTTPS (`https://testwise.duckdns.org` in production per `AGENTS.md`), routes `/socket.io/*` to single `worker:4010`, `/livekit/*` to `livekit:7880`, and `/v1/*`, `/health`, `/verify/*`, `/uploads/*`, `/payment-return`, `/join` across `api1:4001` & `api2:4002` with `least_conn` (`deploy/oracle/Caddyfile:13-34`). | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| **HTTP Hardening (`main.ts`)** | `trust proxy = 1`, `query parser = 'simple'`, `helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' }, hsts: isProd })`, allowlist `CORS_ORIGINS` + LAN regex only in non-prod, `rawBody: true` for webhook HMAC verification, static `/uploads/` with `index: false` (`apps/api/src/main.ts:36-74`). | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| **Boot Secret Validation** | `validateProductionEnvironment()` fails startup in `production` unless `JWT_USER_SECRET` & `JWT_ADMIN_SECRET` are >=32 chars and distinct, and `CORS_ORIGINS` are valid HTTPS origins without paths/creds/wildcards (`apps/api/src/common/production-env.ts:1-16`). | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| **Authentication & Token Lifecycle** | Dual HS256 JWT domains (`USER` 15m access / 30d refresh; `ADMIN` 30m access / 1d refresh), `sha256`-hashed `RefreshToken` table, atomic conditional rotation (`revokedAt: null`), 10s multi-tab/mobile retry grace (`REUSE_GRACE_MS`), whole-family `revokeAll` on replay (`apps/api/src/common/tokens.service.ts:7-9,49-120`). | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| **Global & Dynamic Rate Limiting** | Nest `ThrottlerGuard` (`300 req / 60s`) backed by Redis (`throttle:` prefix, `1000ms` timeout) wrapped in fail-open `ResilientThrottlerStorage` (`apps/api/src/app.module.ts:91-105`, `resilient-throttler-storage.ts:1-32`), plus DB-backed per-path `RateLimitRule` enforced via Redis `dynrl:*` (`security-enforcer.middleware.ts:144-166`). | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| **Dynamic WAF, IP & Device Blocking** | Global `SecurityEnforcerMiddleware` loads `BlockedIP`, `BlockedDevice`, `WAFRule`, `RateLimitRule`, `MaintenanceWindow` with a 3s per-process cache (`security-enforcer.middleware.ts:64-200`). | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **Exception & Audit Sanitization** | `AllExceptionsFilter` redacts Prisma codes and 5xx stack traces from clients, and persists 5xx telemetry to `AuditEvent` without bodies/query strings/headers (`apps/api/src/common/all-exceptions.filter.ts:18-129`). | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| **Upload & Evidence Storage** | Public `StorageService` enforces extension allowlist + magic bytes (`uploads/`). `PrivateStorageService` trusts MIME `PRIVATE_TYPES` without magic-byte sniffing and signs `/v1/proctor/evidence` downloads with 900s HMAC-SHA256 (`apps/api/src/common/storage.service.ts:44-139`). | `PARTIALLY_IMPLEMENTED` | `HIGH` |

---

## 4. Detailed Functionality, Data Flow & Control Flow

```mermaid
flowchart TD
    Client["Client (Mobile / Admin / Web)"] -->|"HTTPS / WSS"| Caddy["Caddy Reverse Proxy"]
    Caddy -->|"/v1/*, /health, /uploads/*"| Api["API Replicas (api1:4001, api2:4002)"]
    Caddy -->|"/socket.io/*"| Worker["Worker Node (:4010)"]
    Caddy -->|"/livekit/*"| LiveKit["LiveKit Server (:7880)"]

    Api --> HelmetCors["Helmet + CORS + rawBody + Express Request Hooks"]
    HelmetCors --> Throttle["ThrottlerGuard (Redis 300/60s, fail-open)"]
    Throttle --> Enforcer["SecurityEnforcerMiddleware (3s local cache)"]
    Enforcer -->|"Check IP CIDR / Device Header / Maintenance / WAF / DynRL"| Guards["UserAuthGuard / AdminAuthGuard"]
    Guards -->|"USER: Redis revoked + 5s local cache / ADMIN: live DB + RBAC"| Handler["Controller / Service / ZodPipe / assertInputBudget"]
    Handler -->|"Exceptions"| ExFilter["AllExceptionsFilter (PII-free 5xx AuditEvent)"]
```

### 4.1 Token Issuance, Password Hashing & Lockout
- **Password hashing (`AuthService` & `AdminController`):** Both `apps/api/src/auth/auth.service.ts:82,129` and `apps/api/src/admin/admin.controller.ts:99` hash passwords with **`bcrypt` (cost 12)** and run a constant-time dummy hash check (`DUMMY_HASH` / `DUMMY_ADMIN_HASH`) on unknown emails to prevent email enumeration. Failed student logins increment Redis key `login-fail:${email}` locking for 15 minutes (`LOGIN_LOCK_SECONDS = 15 * 60`) after **10** failures (`MAX_LOGIN_FAILURES = 10` at `auth.service.ts:29-30`); admin logins lock after **5** failures for 15 minutes (`admin-login-fail:${body.email}`, `@Throttle({ default: { limit: 5, ttl: 60_000 } })` at `admin.controller.ts:91-101`).
- **Firebase ID token login:** `FirebaseVerifier.verify(idToken)` (`apps/api/src/auth/firebase-verifier.ts`) calls `auth.verifyIdToken(idToken)` **without passing `checkRevoked: true`**, meaning Firebase-revoked Google/Phone tokens stay valid up to their 1-hour expiry unless also blocked on Testwise's `User.status`.
- **Proctor clearance tokens (`TokensService.signProctor` / `verifyProctor`):** `apps/api/src/common/tokens.service.ts:127-146` signs HS256 JWTs using the **same `USER` secret** with `typ: 'proctor'` and a fixed `15 * 60`s (`900s`) TTL, embedding `{ sub, ref, mode, consentVersion, deviceId, device, integrity, features, consent, network, liveRoom, attestation }`. Crucially, there is **no `jti` single-use claim or Redis consumption check** in `AttemptsService.clearance()` (`apps/api/src/attempts/attempts.service.ts:296-306`), allowing the same token to be replayed across start retries or multiple attempts within its 15-minute validity window (**SEC-003**).
- **Web vs Native token persistence:** On iOS/Android, `apps/mobile/src/lib/storage.ts:17` persists `{ accessToken, refreshToken }` in `expo-secure-store`; on web (`Platform.OS === 'web'`), it falls back to unencrypted `window.localStorage` (`KEY = 'tw.session'`), making web JWTs readable to any same-origin script (**SEC-009**).

### 4.2 Guard Verification & Cross-Replica Revocation
- **`UserAuthGuard` (`apps/api/src/common/auth.guards.ts:33-89`):** Verifies `USER` HS256 JWT, checks `Redis` key `revoked:user:${payload.sub}` (`401` if present), then fetches the active user via a `5,000ms` local in-memory `userCache` (max `50,000` entries; clears entire map on overflow) and subscribes to Redis Pub/Sub channel `'user:invalidated'` (`auth.guards.ts:43-50`) to evict suspended/deleted users across `api1`/`api2`/`worker`. Rejects `status !== 'ACTIVE' || user.deletedAt` with `403`.
- **`AdminAuthGuard` (`apps/api/src/common/auth.guards.ts:97-120`):** Verifies `ADMIN` HS256 JWT, **bypasses local caching** by querying `prisma.adminUser.findUnique` on every request, confirms `admin.active`, and evaluates `hasPermission(admin.role, requiredPermission)`.

### 4.3 Edge WAF, IP Blocking, Device Blocking & Structural Budgets
- **`SecurityEnforcerMiddleware` (`apps/api/src/admin/security-enforcer.middleware.ts:64-200`):**
  1. Ensures a visitor cookie (`tw_vid`) via `ensureVisitorCookie`.
  2. Checks active `BlockedIP` rows (capped at `take: 500`, `orderBy: { blockedAt: 'desc' }`) against CIDR/exact IP using bitwise IPv4 masking; exempts loopback `127.0.0.1`/`::1` on `/v1/admin/enterprise/security`.
  3. Checks `BlockedDevice` (capped at `take: 500`) against client-supplied headers `x-device-id` / `x-device-fingerprint`.
  4. Checks active `MaintenanceWindow` (`503`, exempting `/v1/admin`, `/v1/app/config`, `/v1/payments/webhooks`, `/uploads`).
  5. Evaluates active `WAFRule` rows (`take: 200`, `condition.length <= 240`, ignoring `testMode: true` except to log) against `${rawUrl}\n${decodedUrl}\n${ua}\n${rawBody}`. **Both `rawBody` inspection and decoded URL target are capped at `.slice(0, 2500)`** (`security-enforcer.middleware.ts:144-166` vs `testWafRule` capping `body.sample.slice(0, 2000)`).
  6. Enforces DB `RateLimitRule` (`take: 200`) in Redis (`dynrl:${rule.id}:${key}`).
  - **Multi-replica staleness (`SEC-005`):** `EnterpriseSecurityController` calls `this.enforcer.invalidateCache()` on mutations (`enterprise-security.controller.ts:61,105,139,205`), which clears only the local Node process's 3-second cache and publishes no Redis Pub/Sub invalidation to `api1`/`api2`.
  - **ReDoS test endpoint (`SEC-005`):** `POST /v1/admin/enterprise/security/waf-rules/test` (`enterprise-security.controller.ts:249-261`) compiles `new RegExp(body.pattern, 'i')` synchronously with no length cap or backtracking guard, unlike the middleware's `<= 240` check (and even at 240 chars, catastrophic backtracking patterns are unguarded in JS `RegExp`).
- **Structural JSON Budget (`apps/api/src/common/input-budget.ts:1-17`):** Explicit recursive guard (`maxNodes = 20_000`, `maxArrayLength = 2_000`, `maxDepth = 32`) invoked in selected DTOs/WebSocket handlers (e.g. `DuelsGateway`, `ProctoringGateway`, `ZodPipe`/selected schemas), complementing Express's default body parser limit (note: `main.ts` enables `rawBody: true` without raising Express's default JSON limit).
- **WebSocket CORS (`SEC-009`):** Both `DuelsGateway` (`duels.gateway.ts:64`) and `ProctoringGateway` (`proctoring.gateway.ts:25`) configure `@WebSocketGateway({ ..., cors: { origin: true } })`, reflecting any browser `Origin` rather than enforcing `CORS_ORIGINS` (auth still requires valid JWT in `socket.handshake.auth.token`, but cross-origin socket handshakes are permitted by CORS headers).

### 4.4 Storage Security & Cryptographic Defaults
- **`StorageService` (`apps/api/src/common/storage.service.ts:44-91`):** Validates extension allowlist AND magic bytes (`JPEG`, `PNG`, `WEBP`, `GIF`, `MP4/MOV ftyp`, `WEBM`) before writing to `UPLOAD_DIR` (`<= 5 MB` image, `<= 50 MB` video), neutralizing path traversal via UUID filenames.
- **`PrivateStorageService` (`apps/api/src/common/storage.service.ts:96-139`):** Writes proctoring snapshots/evidence into `PRIVATE_DIR` trusting only `mimetype` in `PRIVATE_TYPES` (**no magic-byte verification**) and signs `/v1/proctor/evidence?key=&exp=&sig=` with `evidenceSecret() = "evidence:" + (process.env.JWT_ADMIN_SECRET ?? 'dev')` (`ttl = 900s`). In production `JWT_ADMIN_SECRET` is enforced >=32 chars by `production-env.ts`, whereas non-prod silently falls back to `'dev'`. Similarly, `PaymentsService` falls back `MOCK_WEBHOOK_SECRET` to `sha256('mock:' + (JWT_ADMIN_SECRET ?? 'dev'))` (`payments.service.ts:62`), and `AttestationService.deviceHash` falls back `DEVICE_HASH_SALT` to `'testwise'` **even in production** because `production-env.ts` does not require `DEVICE_HASH_SALT` (`attestation.service.ts:88`, `production-env.ts:1-16`).

---

## 5. Dependencies & Configuration

| Env Variable / Key | Default / Enforcement | Consuming Security Component |
|---|---|---|
| `JWT_USER_SECRET` | Mandatory >=32 chars in `production` | `TokensService`, `UserAuthGuard`, `signProctor` |
| `JWT_ADMIN_SECRET` | Mandatory >=32 chars & != `JWT_USER_SECRET` in `production` | `TokensService`, `AdminAuthGuard`, `PrivateStorageService.evidenceSecret()`, `PaymentsService` mock fallback |
| `CORS_ORIGINS` | Mandatory non-empty HTTPS list in `production` | `apps/api/src/main.ts` HTTP CORS |
| `REDIS_URL` | Mandatory in `production` | `RedisService`, `ThrottlerModule`, `RedisIoAdapter`, lock/revocation/WAF rate-limits |
| `DEVICE_HASH_SALT` | Optional (`'testwise'` fallback) | `AttestationService.deviceHash()` |
| `EVIDENCE_MAX_MB` | `8` MB | `PrivateStorageService` |
| `PRIVATE_DIR` / `UPLOAD_DIR` | `./private-uploads` / `./uploads` (shared Docker volumes in Oracle Compose) | `PrivateStorageService`, `StorageService`, `EnterpriseExportsController` (`EXPORT_DIR = PRIVATE_DIR/exports`) |

---

## 6. Edge Cases & Failure Handling

- **Redis outage fail-open:** `ResilientThrottlerStorage` swallows Redis errors so global throttling degrades open rather than taking down all routes; `SecurityEnforcerMiddleware` rate-limit rules degrade open if `redis.incr` returns `null` during Redis's 5s circuit breaker (`redis.service.ts`). `TokensService` access tokens remain valid up to 15m (`USER`) / 30m (`ADMIN`) if Redis is unreachable because `UserAuthGuard` treats `redis.getJson` errors/null gracefully while `AdminAuthGuard` reads Postgres directly.
- **Database unavailability (`503`):** `AllExceptionsFilter` maps Prisma init/timeout/connection-refused codes (`P1001`, `P1002`, `P1008`, `P1017`, `P2024`) to HTTP `503` with `Retry-After: 3` (or `5`), rate-limiting log emission to once every 5s. High-throughput `AuditEvent` error logging drops entries when `pendingRecords >= 10` (`all-exceptions.filter.ts:95-120`).
- **Admin login lockouts & self-demotion guard:** `AdminController` blocks self-modification via `PATCH /v1/admin/admins/:id` (`admin.controller.ts:234`), preventing active admins from locking out or escalating their own role directly, and enforces 5-attempt lockout on login (`admin.controller.ts:91-109`).

---

## 7. Verification Status & Known Limitations

- **Runtime/Test Verified:** `api-jest-real.log` passes all 53 test suites / 407 tests including `production-env.spec.ts`, `credential-rules.spec.ts`, `auth-guards.spec.ts`, `tokens.spec.ts`, `input-budget.spec.ts`, `all-exceptions.filter.spec.ts`, `login-hardening.spec.ts`, `security-enterprise.spec.ts`, and `storage.spec.ts`; `mobile-test-api.log` verifies 20/20 client token-refresh & retry recovery tests.
- **Known Architectural Limitations (tracked in [CONFIRMED-SECURITY-FINDINGS.md](./CONFIRMED-SECURITY-FINDINGS.md)):** `SEC-003` (reusable `proctorToken`, missing `DEVICE_HASH_SALT` enforcement), `SEC-005` (`SecurityEnforcerMiddleware` 3s local cache desync, header-spoofable device ban, 2,500-byte WAF body slice, unvalidated regex in `testWafRule`), `SEC-006` (missing magic-byte verification on `PrivateStorageService`), `SEC-009` (`origin: true` WS CORS, web `localStorage` tokens, missing `checkRevoked: true` on Firebase verification).
- **Verified Framework Limits:** Source verification confirms `deploy/oracle/Caddyfile` specifies no 32MB body cap, `app.module.ts:191` sets global `ThrottlerModule` to `limit: 300, ttl: 60_000`, and `main.ts` relies on Express's default JSON size limit (~100KB) without a custom `json({ limit })` parser.

---

## 8. Related Documents

- [ACCESS-CONTROL-MATRIX.md](./ACCESS-CONTROL-MATRIX.md)
- [FINANCIAL-INTEGRITY.md](./FINANCIAL-INTEGRITY.md)
- [COMPETITION-INTEGRITY.md](./COMPETITION-INTEGRITY.md)
- [PRIVACY-AND-DATA-HANDLING.md](./PRIVACY-AND-DATA-HANDLING.md)
- [CONFIRMED-SECURITY-FINDINGS.md](./CONFIRMED-SECURITY-FINDINGS.md)
- [../backend/COMPLETE-API-REFERENCE.md](../backend/COMPLETE-API-REFERENCE.md)
