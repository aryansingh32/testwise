# API Authentication, Authorization & Security Architecture Review

**Target:** `/home/unknown/Desktop/projects/testwise/apps/api` + Web/Admin Clients  
**Parent Report:** [08-SECURITY-AUDIT.md](../08-SECURITY-AUDIT.md)  
**Audit Date:** 2026-12-20

This document maps Testwise's authentication flows, JWT & refresh-token rotation, NestJS guards, middleware pipeline, RBAC matrix, and Socket.IO WebSocket authentication, with exact `file:line` references and verified gaps.

---

## 1. Identity & Token Architecture

Testwise maintains **three distinct token types**, all signed with **HS256** via `@nestjs/jwt` (`apps/api/src/common/tokens.service.ts`):

| Token Type | Secret Env Var | `typ` Claim | TTL | Storage (DB / Client) | Verification Site |
| --- | --- | --- | --- | --- | --- |
| **Student Access JWT** | `JWT_USER_SECRET` | `'user'` | `15m` (`tokens.service.ts:7`) | Stateless JWT; mobile `SecureStore`, web `localStorage` (`apps/mobile/src/lib/storage.ts:14-37`) | `TokensService.verifyAccess('USER', token)` (`tokens.service.ts:90-97`) |
| **Student Refresh Token** | Opaque 48-byte CSPRNG (`base64url`) | N/A | `30d` (`tokens.service.ts:8`) | SHA-256 hash in `RefreshToken` table (`tokens.service.ts:35, 81`); same client storage as above | `TokensService.rotate('USER', rt)` (`tokens.service.ts:105-117`) |
| **Admin Access JWT** | `JWT_ADMIN_SECRET` | `'admin'` | `30m` (`tokens.service.ts:7`) | Stateless JWT; browser `localStorage` `tw_admin_session` (`apps/admin/src/lib/api.ts:19, 90-118`) | `TokensService.verifyAccess('ADMIN', token)` (`tokens.service.ts:90-97`) |
| **Admin Refresh Token** | Opaque 48-byte CSPRNG (`base64url`) | N/A | `1d` (`tokens.service.ts:8`) | SHA-256 hash in `RefreshToken` table; browser `localStorage` | `TokensService.rotate('ADMIN', rt)` (`tokens.service.ts:105-117`) |
| **Proctor Clearance JWT** | `JWT_USER_SECRET` | `'proctor'` | `15m` (`tokens.service.ts:128`) | Stateless JWT issued on preflight pass | `TokensService.verifyProctor(token)` (`tokens.service.ts:131-139`) |

### Positive Design Choices
- `validateProductionEnvironment` (`apps/api/src/common/production-env.ts:2-16`) enforces `>= 32` chars for both JWT secrets, requires them to differ, and validates HTTPS `CORS_ORIGINS`.
- `verifyKey()` (`tokens.service.ts:55-63`) caches `crypto.createSecretKey(Buffer.from(secret))` to avoid `jsonwebtoken`'s repeated `createPublicKey` fallback (~14% CPU saving) and pins `algorithms: ['HS256']`.
- Separate `typ` checks prevent cross-use of student tokens, admin tokens, and proctor clearance tokens.

### Verified Gaps
- **Client token persistence (`SEC-009`):** Both `apps/admin/src/lib/api.ts:92-114` and `apps/mobile/src/lib/storage.ts:7, 25, 33` (when `Platform.OS === 'web'`) store bearer access and refresh tokens in `localStorage` rather than `HttpOnly; Secure; SameSite` cookies + in-memory access tokens.
- **No access-token `jti` / `tokensValidAfter` revocation:** Access tokens remain structurally valid until expiry (15m/30m); revocation relies purely on DB/cache checks in guards.
- **Hardcoded secret fallbacks outside JWTs (`SEC-014`):** `DEVICE_HASH_SALT ?? 'testwise'` (`attestation.service.ts:88`) and `evidence:${JWT_ADMIN_SECRET ?? 'dev'}` (`storage.service.ts:161`).

---

## 2. Authentication Flows & Token Rotation

### Login & Federated Auth
- **Student password auth:** `POST /v1/auth/register` (5/min), `POST /v1/auth/login` (10/min), `POST /v1/auth/firebase` (10/min) — `apps/api/src/auth/auth.controller.ts:23-54`.
  - Bcrypt cost `12`, 72-byte password cap (`packages/shared/src/schemas.ts:27-33`), dummy-hash comparison on unknown emails (`auth.service.ts:32, 130`), Redis per-email lockout after 10 failures for 15 minutes (`auth.service.ts:29-30, 124-135`).
  - Firebase ID tokens verified server-side via `firebase-admin/auth` (`firebase-verifier.ts:53`); email auto-linking requires `emailVerified === true` (`auth.service.ts:165`). **Gap (`SEC-022`):** `checkRevoked` is not passed to `verifyIdToken`.
- **Admin password auth:** `POST /v1/admin/auth/login` (5/min), Redis lockout after 5 failures for 15 minutes (`admin.controller.ts:89-109`), dummy-hash comparison (`admin.controller.ts:78, 99`), audit logging of failures & successes.
  - **Gap (`SEC-005`):** No MFA (TOTP/WebAuthn), no step-up auth, no password-change or password-reset endpoint, and no IP allowlist. Note also lockout DoS risk (`SEC-021`): 5 failures on a known admin email lock it for 15 minutes globally across all IPs.

### Refresh Token Rotation & Reuse Grace Window (`SEC-007`)

```mermaid
sequenceDiagram
  participant C as Client / Attacker
  participant API as TokensService.rotate()
  participant DB as Postgres (RefreshToken)

  C->>API: POST /refresh { refreshToken }
  API->>DB: findUnique({ tokenHash: sha256(rt) })
  alt Missing / wrong owner / expired
    API-->>C: 401 Unauthorized
  else Valid
    API->>DB: UPDATE RefreshToken SET revokedAt=now WHERE id=? AND revokedAt IS NULL
    alt won.count === 1 (winner)
      API->>DB: issue() new access JWT + new opaque RT
      API-->>C: 200 { accessToken, refreshToken }
    else won.count === 0 (already rotated)
      alt now - rotatedAt < 10_000 ms (REUSE_GRACE_MS)
        API-->>C: 401 "retry with the newest token" (NO revokeAll, NO audit log!)
      else >= 10_000 ms
        API->>DB: revokeAll(owner, subjectId)
        API-->>C: 401 "Refresh token reuse detected"
      end
    end
  end
```

- **Strength:** Atomic conditional `UPDATE ... WHERE revokedAt IS NULL` (`tokens.service.ts:111`) prevents issuing two new token pairs from one refresh token under concurrent requests.
- **Weaknesses:**
  1. `REUSE_GRACE_MS = 10_000` (`tokens.service.ts:9, 114`) suppresses `revokeAll()` and writes **no audit/alert record** when a stolen token races the legitimate client inside 10 seconds.
  2. No `familyId` column (revocation either nukes nothing during grace or nukes *all* devices outside grace).
  3. `refreshSchema` (`packages/shared/src/schemas.ts:51`) lacks a `.max()` bound, and `/refresh` endpoints inherit the global 300/min throttle (`SEC-021`).

---

## 3. HTTP Guards & Suspension Revocation Matrix

### `UserAuthGuard` (`apps/api/src/common/auth.guards.ts:38-100`)
- Extracts Bearer header (`auth.guards.ts:26-30`), verifies access JWT.
- Maintains per-replica in-memory `userCache` (`TTL = 15s`, `MAX = 3,000`).
- On cache hit, checks Redis `revoked:user:${userId}` (`auth.guards.ts:71`). If absent, accepts cached `req.user` without querying Postgres.
- Subscribes to Redis pub/sub channel `user:invalidated` to evict local cache (`auth.guards.ts:47-53`).
- On cache miss, queries Postgres and rejects missing user (`401`) or `status !== 'ACTIVE' || deletedAt` (`403`).

### `AdminAuthGuard` (`apps/api/src/common/auth.guards.ts:108-133`)
- Queries Postgres `adminUser.findUnique` on **every request** (no stale cache); rejects `!admin || !admin.active` with `401`.
- Reads `@RequirePermission(...)` metadata via `reflector.getAllAndOverride` and enforces `hasPermission(admin.role, permission)` (`auth.guards.ts:125-130`).
- **Important limitation:** If a route omits `@RequirePermission`, `AdminAuthGuard` allows **any** active admin role (`SEC-008`).

### Revocation Consistency Across Suspension/Deletion Paths (`SEC-006`, `SEC-015`)

| Code Path | Sets DB `status='SUSPENDED'` | Calls `tokens.revokeAll` | Sets Redis `revoked:user:*` | Publishes `user:invalidated` | Disconnects Live WS Sockets |
| --- | :---: | :---: | :---: | :---: | :---: |
| `AdminController.setUserStatus` (`admin.controller.ts:427-432`) | Yes | Yes | Yes (30s) | Yes | **No** |
| `AdminSupportController.deleteUser` (`admin-ops.controller.ts:478-487`) | Yes (+ `deletedAt`) | Yes | Yes (30s) | Yes | **No** |
| `EnterpriseExportsController.processGdpr` (`enterprise-exports.controller.ts:300-307`) | Yes (+ `deletedAt`) | Yes | Yes (30s) | Yes | **No** |
| `ProctoringService.block` (`proctoring.service.ts:577-579`) | Yes | Yes | **NO** | **NO** | **No** |
| `EnterpriseSecurityController.updateFraudAlert` (`enterprise-security.controller.ts:306-315`) | Yes | **NO** | Yes (30s) | Yes | **No** |

---

## 4. Admin RBAC Audit & Decorator Gaps (`SEC-008`)

Controllers reviewed: `AdminController`, `AdminProctorController`, `AdminQuestionsController`, `AdminTestsController`, `AdminStoreController`, `AdminFinanceController`, `AdminResultsController`, `AdminSupportController`, `AdminWalletController`, `AdminAiController`, `AdminDuelsController`, `EnterpriseSecurityController`, `EnterpriseExportsController`, `EnterpriseAnalyticsController`, `EnterpriseOperationsController`, `EnterprisePaymentsController`, `EnterpriseMonitoringController`.

| Endpoint | File:Line | Current Permission | Required / Recommended | Risk |
| --- | --- | --- | --- | --- |
| `POST /v1/admin/proctor/sessions/:id/live` | `proctoring.controller.ts:254-258` | `PROCTOR_VIEW` | `PROCTOR_ACT` (or new `PROCTOR_LIVE`) | `OPERATIONS` can initiate live student camera/mic/screen streaming and mint LiveKit admin tokens. |
| `POST /v1/admin/proctor/sessions/:id/live/stop` | `proctoring.controller.ts:261-265` | `PROCTOR_VIEW` | `PROCTOR_ACT` | Read-only role can terminate live monitoring sessions. |
| `POST /v1/admin/questions/review` | `questions.controller.ts:401-405` | `CONTENT_WRITE` | `CONTENT_REVIEW` | Breaks author/reviewer separation of duties (bulk). |
| `POST /v1/admin/questions/:id/review` | `questions.controller.ts:498-507` | `CONTENT_WRITE` | `CONTENT_REVIEW` | Breaks author/reviewer separation of duties (single). |
| `POST /v1/admin/client-telemetry` | `admin.controller.ts:443-469` | *(none)* | `DASHBOARD_VIEW` + separate storage | Any authenticated admin can write `AuditEvent` records (`ClientDiagnostic`) and warn logs at 60/min. |
| `POST /v1/admin/enterprise/security/waf-rules/test` | `enterprise-security.controller.ts:249` | `SECURITY_READ` | `SECURITY_WRITE` + `re2` | Read-only roles (`OPERATIONS`, `INCIDENT_COMMANDER`, `FRAUD`, `SECURITY`) can trigger ReDoS (`SEC-004`). |
| `POST /v1/admin/enterprise/analytics/funnel` | `enterprise-analytics.controller.ts:560` | `ANALYTICS_READ` | OK (read-only query) | Minor REST semantics; verify DB query cost. |
| `PATCH /v1/admin/duels/bot-config` | `duels.controller.ts:248-252` | `CONFIG_WRITE` | Add strict `ZodPipe` | Unvalidated raw `@Body()` (`SEC-018`). |

---

## 5. Request Middleware Pipeline & CORS

Order configured in `apps/api/src/main.ts` and `apps/api/src/app.module.ts`:
1. `trust proxy = 1` (`main.ts:42`) — trusts first hop (Caddy on host network).
2. `query parser = 'simple'` (`main.ts:44`) — prevents nested object query parameter injection.
3. `requestId` & `requestMonitor` (`main.ts:45-46`).
4. Draining `Connection: close` hook (`main.ts:48-51`).
5. `helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' }, hsts: NODE_ENV === 'production' })` (`main.ts:53-56`).
6. `app.enableCors({ origin: corsOrigin, credentials: true, ... })` (`main.ts:59-66`) — prod uses `CORS_ORIGINS` (validated non-empty in `production-env.ts:8-15`, though dead `: true` branch exists at `main.ts:61`).
7. `RedisIoAdapter` (`main.ts:67`) for Socket.IO pub/sub across instances.
8. Static `/uploads/` assets (`main.ts:68-89`) with S3 fallback (`X-Content-Type-Options: nosniff` set on S3 fallback and via Helmet).
9. `SecurityEnforcerMiddleware` (`app.module.ts:252-254`, `security-enforcer.middleware.ts:127-213`):
   - Exempts `/health` and `GET`/`HEAD /ping`.
   - Calls `ensureVisitorCookie` (`tw_vid`, `httpOnly: false`, `telemetry.service.ts:124-134`).
   - Enforces IP blocklist (`ipMatchesCidr` — IPv4 only, accepts empty octets as `0`, `SEC-016`), spoofable `x-device-id`/`x-device-fingerprint` blocklist (`SEC-016`), maintenance window (exempting `/v1/admin`, `/v1/app/config`, `/v1/payments/webhooks`, `/uploads`), WAF regex inspection (240-char cap, 1,200-char JSON body / 2,500-char total truncation, ignores `target`, `SEC-004`/`SEC-016`), and dynamic Redis rate limits (spoofable when `keyGenerator === 'device'`).
10. Global `ThrottlerGuard` (`300 / 60s`, backed by Redis via `ResilientThrottlerStorage`) & `AllExceptionsFilter` (`app.module.ts:248`).

---

## 6. WebSocket Gateway Auth & Events (`/proctor`, `/duels`)

| Gateway | CORS Config | Auth Handshake Checks | Missing Checks / Risks |
| --- | --- | --- | --- |
| **`ProctoringGateway`** (`/proctor`, `proctoring.gateway.ts:25-100`) | `cors: { origin: true }` (`line 25`) — **reflects any Origin** | Admin: `verifyAccess('ADMIN')`, `admin.active`, `hasPermission('proctor.view')`. Student: `verifyAccess('USER')`, `sessionForSocket(sub, attemptId)`. | Student handshake **omits** `user.status`, `user.deletedAt`, and Redis `revoked:user:*` (`SEC-006`). No live disconnect on suspension. `watch` has no Zod validation on `body.scope` (falls back safely to `admins:t:${scope}` room name). `hb` properly runs `assertInputBudget` + `proctorHeartbeatSchema`. |
| **`DuelsGateway`** (`/duels`, `duels.gateway.ts:126-360, 1458-1970`) | `cors: { origin: true }` (`line 126`) — **reflects any Origin** | Student: `DUELS_ENGINE_ENABLED !== 'false'`, `verifyAccess('USER')`, `user.status === 'ACTIVE'`. | Handshake **omits** `user.deletedAt` and Redis `revoked:user:*` (`SEC-006`). No live disconnect on suspension. `paid:subscribe_room` (`lines 332-340`) joins any `paid_room:${roomId}` with **no membership check (`SEC-011`)**. Event payloads lack `assertInputBudget`/Zod validation & per-socket rate limits (`SEC-018`). |

```mermaid
sequenceDiagram
  participant S as Browser / App
  participant GW as Socket.IO Gateway (/proctor or /duels)
  participant T as TokensService
  participant DB as Postgres

  S->>GW: Handshake (Origin: https://evil.example, auth.token)
  Note over GW: cors: { origin: true } reflects ANY Origin (SEC-006)
  GW->>T: verifyAccess('USER' | 'ADMIN', token)
  T-->>GW: AccessPayload { sub, typ }
  alt /proctor (student)
    GW->>DB: proctorSession.findFirst(attemptId, userId, status='ACTIVE')
    Note over GW: Missing User.status, deletedAt, revoked:user:* check!
  else /duels (student)
    GW->>DB: user.findUnique(id, { status })
    Note over GW: Missing deletedAt & revoked:user:* check!
  end
  Note over GW: Never listens to user:invalidated to disconnect live sockets
```

---

## 7. Signed Evidence URLs & Storage Boundaries

- **`PrivateStorageService` (`apps/api/src/common/storage.service.ts:165-244`):**
  - Stores proctoring evidence (`proctor/<sessionId>/<uuid>.<ext>`) and exports (`exports/<jobId>.<ext>`) under `PRIVATE_DIR` or S3 private bucket.
  - `validateKey()` (`line 201`) enforces `/^[a-z0-9/_-]+\.[a-z0-9]+$/i` and `!key.includes('..')` on `saveRaw`, `read`, `remove` (not called in `signedUrl`, `SEC-023`).
  - `verify()` (`lines 235-239`) uses `timingSafeEqual` on 64-hex HMAC-SHA256 with integer epoch expiry check.
  - **Gaps:** No magic-byte validation on `save()` (`SEC-013`), `evidenceSecret()` fallback `'evidence:dev'` (`SEC-014`), `GET /v1/proctor/evidence` lacks `proctor/` prefix restriction and `CSP: sandbox` (`SEC-013`).
- **`StorageService` (`storage.service.ts:62-139`):**
  - Public uploads validate extension allowlist (no `.svg`), magic bytes, and 5 MB / 50 MB caps.
  - **Minor gap (`SEC-023`, `SEC-024`):** Add `path.resolve()` prefix check and full 8-byte PNG signature validation.

---

## 8. Auth & Security Hardening Checklist

- [ ] Replace `cors: { origin: true }` on `/proctor` and `/duels` gateways with `CORS_ORIGINS` validator (`SEC-006`).
- [ ] Add `user.status === 'ACTIVE' && !user.deletedAt` and `revoked:user:*` checks to WS handshakes, and subscribe WS gateways to `user:invalidated` (`SEC-006`).
- [ ] Unify user suspension into one helper calling DB update + `tokens.revokeAll` + Redis `revoked:user:*` + pub/sub (`SEC-015`).
- [ ] Fix `@RequirePermission` on `AdminProctorController.live`/`stopLive` (`PROCTOR_ACT`), `AdminQuestionsController.review`/`bulkReview` (`CONTENT_REVIEW`), and `AdminController.client-telemetry` (`SEC-008`).
- [ ] Require `DEVICE_HASH_SALT` (≥32 chars) in `validateProductionEnvironment` and add dedicated `EVIDENCE_SIGNING_SECRET` (`SEC-014`).
- [ ] Implement mandatory Admin MFA (TOTP/WebAuthn) and password change/reset lifecycle (`SEC-005`).
- [ ] Migrate admin and web sessions from `localStorage` to `HttpOnly; Secure; SameSite` refresh cookies + in-memory access tokens (`SEC-009`).
- [ ] Log/alert on refresh-token grace-window reuse, set `REUSE_GRACE_MS = 0` for admins, and add `familyId` (`SEC-007`).
- [ ] Check room membership on `DuelsGateway.paid:subscribe_room` and add `assertInputBudget` + Zod schemas to WS events (`SEC-011`, `SEC-018`).
- [ ] Add `checkRevoked: true` in `FirebaseVerifier.verify()` (`SEC-022`), `.max(256)` on `refreshSchema`, and per-endpoint `@Throttle` on `/refresh` (`SEC-021`).
