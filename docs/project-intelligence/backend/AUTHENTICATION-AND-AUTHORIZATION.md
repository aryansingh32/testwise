# Authentication and Authorization

- **Title:** Testwise Authentication, Session Management & RBAC Authorization
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (Password/Firebase auth, refresh token rotation/reuse detection, user revocation & admin RBAC tested; `/duels` WS missing `deletedAt`/revocation check noted as `PARTIALLY_IMPLEMENTED`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document traces authentication and authorization across both student/user (`USER`) and administrator (`ADMIN`) principals, including JWT issuance/verification, rotating opaque refresh tokens, Firebase ID token verification, onboarding/minor guards, Socket.IO handshake authentication, and the 36-permission / 9-role RBAC system.

### Source Files Inspected

| File | Line Count | Inspected Range | Purpose |
| :--- | :--- | :--- | :--- |
| `apps/api/src/auth/auth.controller.ts` | 76 | 1–76 | `/v1/auth/*` and `/v1/me/*` HTTP endpoints + route-level `@Throttle` |
| `apps/api/src/auth/auth.service.ts` | 372 | 1–372 | Password register/login, lockout, timing equalization, Firebase link/create, onboarding, preferences |
| `apps/api/src/auth/firebase-verifier.ts` | 67 | 1–67 | Lazy-loaded `firebase-admin/auth` ID token verifier |
| `apps/api/src/auth/user-mapper.ts` | 40 | 1–40 | IST age & minor computation (`ageOn`, `isMinor`), `toMeDto` projection |
| `apps/api/src/common/tokens.service.ts` | 147 | 1–147 | HS256 JWT minting/verification (`USER`, `ADMIN`, `proctor`), SHA-256 refresh token rotation & reuse family revocation |
| `apps/api/src/common/auth.guards.ts` | 134 | 1–134 | `UserAuthGuard`, `AdminAuthGuard`, `@RequirePermission`, param decorators |
| `apps/api/src/admin/admin.controller.ts` | 511 | 1–511 | `/v1/admin/auth/{login,refresh,logout,me}` + admin CRUD + `setUserStatus` revocation |
| `packages/shared/src/permissions.ts` | 81 | 1–81 | 9 `AdminRole`s, 36 `Permission` constants, `ROLE_PERMISSIONS`, `hasPermission` |
| `apps/api/src/auth/*.spec.ts` | 164 | 1–end | `firebase-auth.spec.ts`, `login-hardening.spec.ts`, `onboarding.spec.ts` |
| `apps/api/src/common/tokens.spec.ts` | 20 | 1–20 | Refresh rotation & family revocation unit tests |
| `apps/api/src/common/auth-guards.spec.ts` | 18 | 1–18 | `UserAuthGuard` revocation & `AdminAuthGuard` RBAC unit tests |
| `apps/api/src/duels/duels.gateway.ts` | 892 | 157–186 | `/duels` Socket.IO JWT handshake authentication |
| `apps/api/src/proctoring/proctoring.gateway.ts` | 101 | 38–64 | `/proctor` Socket.IO dual student/admin JWT handshake authentication |

---

## 2. Token Architecture (`TokensService`)

`TokensService` (`apps/api/src/common/tokens.service.ts:43-147`) isolates student (`USER`) and administrator (`ADMIN`) authentication with **strictly separate HS256 secrets**:

- **Environment Secrets (`tokens.service.ts:65-69`, `production-env.ts:2-16`):**
  - `JWT_USER_SECRET` (minimum 32 chars; also signs 15-minute `proctor` clearance tokens).
  - `JWT_ADMIN_SECRET` (minimum 32 chars; must strictly differ from `JWT_USER_SECRET` in `NODE_ENV=production`).
  - Performance optimization (`tokens.service.ts:49-63`): Secrets are converted once into cached `crypto.KeyObject` handles (`keyObjects` map) to avoid ~14% CPU overhead per verification.
- **Access Tokens (`tokens.service.ts:7, 71-98`):**
  - `USER`: HS256 JWT, `typ: 'user'`, TTL **900s (15 min)**.
  - `ADMIN`: HS256 JWT, `typ: 'admin'`, TTL **1,800s (30 min)**, includes `role`.
  - `PROCTOR`: HS256 JWT, `typ: 'proctor'`, TTL **900s (15 min)**, signed with `JWT_USER_SECRET` (`signProctor` / `verifyProctor`, lines 127–139).
- **Refresh Tokens (`tokens.service.ts:8-9, 77-88, 106-124`):**
  - 48 cryptographically random bytes (`base64url` encoded).
  - Stored in Postgres `RefreshToken` table as SHA-256 hex digest (`tokenHash`), separated by `owner` enum (`USER` or `ADMIN`).
  - Lifetime: `USER` **30 days**, `ADMIN` **1 day**.
- **Atomic Rotation & Reuse Detection (`tokens.service.ts:106-117`):**
  - Conditional atomic `updateMany({ where: { id: record.id, revokedAt: null }, data: { revokedAt: new Date() } })`. Exactly one concurrent request wins (`count === 1`).
  - If `count === 0` (`already revoked`), checks `REUSE_GRACE_MS = 10_000` (10 seconds):
    - Within 10s of prior rotation: rejects with `401 Refresh token was just used; retry with the newest token` (tolerates mobile/browser concurrent-tab refresh races without signing the user out).
    - After >= 10s: treats presentation as refresh-token theft, revokes **all active refresh tokens** for `(owner, subjectId)` via `revokeAll()`, and returns `401 Refresh token reuse detected; please sign in again`.

---

## 3. Student Authentication Flows (`/v1/auth/*` & `/v1/me/*`)

```mermaid
flowchart TD
    Req["POST /v1/auth/{register,login,firebase}"] --> Throttle["@Throttle per route (5 or 10 / 60s)"]
    Throttle -->|"/register"| Reg["bcrypt cost-12 hash -> User + Wallet tx + issue()"]
    Throttle -->|"/login"| LockCheck{"Redis lock\nlogin-fail:email >= 10?"}
    LockCheck -->|"Yes (15m lock)"| E429["429 Too Many Attempts"]
    LockCheck -->|"No"| Verify["Equal-time verify vs DUMMY_HASH if missing"]
    Verify -->|"Invalid"| IncrFail["Incr failure counter in Redis"]
    Verify -->|"Valid & ACTIVE & not deleted"| Issue["TokensService.issue('USER') + touchStreak"]
    Throttle -->|"/firebase"| FB["FirebaseVerifier.verify(idToken)"]
    FB --> Match{"Match firebaseUid OR verified email?"}
    Match -->|"Found & ACTIVE"| Link["Link firebaseUid if needed -> issue()"]
    Match -->|"Not found"| Create["Create User + Wallet tx -> issue()"]
```

### Detailed Endpoint Safeguards
- **Registration (`auth.controller.ts:23-27`, `auth.service.ts:82`):** `@Throttle(5 req / 60s)`. Hashes password with `bcrypt` (cost `12`), creates `User` + `Wallet` atomically inside `$transaction`, optionally creates referral link or onboarding state.
- **Email/Password Login (`auth.controller.ts:29-34`, `auth.service.ts`):** `@Throttle(10 req / 60s)`. Enforces **10-failure Redis lockout for 15 minutes** per normalized email (`login-hardening.spec.ts`) and verifies against `DUMMY_HASH` when user is missing or passwordless (`authProvider !== 'PASSWORD'`) to equalize timing against user enumeration.
- **Firebase Sign-In (`auth.controller.ts:49-54`, `auth.service.ts:155-205`, `firebase-verifier.ts:1-67`):** `@Throttle(10 req / 60s)`. Accepts `idToken` (100–4000 chars). Verifies via `firebase-admin/auth` (`FirebaseVerifier` lazy-initializes Firebase app named `'testwise-auth'` from `FIREBASE_SERVICE_ACCOUNT_JSON` / `FIREBASE_PROJECT_ID`). Links by `firebaseUid` first, else links by `email` **only if `emailVerified === true`** (`firebase-auth.spec.ts:33-36`). Blocks `SUSPENDED` or soft-deleted (`deletedAt !== null`) accounts with `403`.
- **Onboarding & Preferences (`auth.controller.ts:57-76`, `auth.service.ts`):** Protected by `UserAuthGuard`. `PATCH /v1/me/onboarding` runs transactionally (`onboarding` + minor age calculation in IST + optional welcome coin grant + cycle-checked referral attribution). `PATCH /v1/me/preferences` enforces **DOB immutability once set**.
- **Streak Touch Cache (`auth.service.ts`):** Uses an in-memory `Map` (capped at 200,000 entries) keyed by IST day to avoid updating `lastActiveOn`/`streakDays` on every authenticated call.

---

## 4. `UserAuthGuard` & Instant Session Revocation

`UserAuthGuard` (`apps/api/src/common/auth.guards.ts:37-89`) guards all authenticated student endpoints:
1. Extracts `Bearer <token>` (`lines 26-30`) and verifies `USER` HS256 JWT (`typ === 'user'`).
2. Checks local 5-second in-memory `userCache` (`USER_CACHE_TTL_MS = 5_000`, `USER_CACHE_MAX = 50_000`, `lines 33-34`).
3. **Critical Safety Check on Cache Hit (`lines 70-77`):** Even when `userCache` hits within 5s, `UserAuthGuard` still queries Redis `revoked:user:${payload.sub}` (`30s` TTL). If present, evicts cache and forces DB reload!
4. **Cross-Replica Invalidation (`lines 46-63`):** Subscribes to Redis pub/sub channel `'user:invalidated'`. Whenever an admin suspends a user (`admin.controller.ts:430`), deletes an account (`admin-ops.controller.ts:463`), executes GDPR erasure (`enterprise-exports.controller.ts:291`), or auto-blocks via fraud actions (`enterprise-security.controller.ts:314`), the controller sets `revoked:user:${id}` in Redis (TTL 30s) and publishes `'user:invalidated'`, revoking all `USER` refresh tokens (`tokens.revokeAll`) and clearing all replicas' caches immediately.
5. On DB fetch (`lines 78-83`), rejects missing users with `401` and `user.status !== 'ACTIVE' || user.deletedAt` with `403`.

### WebSocket Auth Divergence (`API-004`)
- **`ProctoringGateway` (`proctoring.gateway.ts:38-64`):** Verifies `ADMIN` (`active` + `PROCTOR_VIEW`) or `USER` (`TokensService.verifyAccess('USER')` + active `ProctorSession` DB check).
- **`DuelsGateway` (`duels.gateway.ts:157-176`):** Verifies `TokensService.verifyAccess('USER')` and checks `user.status !== 'ACTIVE'`, **but omits `user.deletedAt` and does NOT consult Redis `revoked:user:*`**. Newly suspended/deleted users already connected to `/duels` or reconnecting within JWT expiry bypass revocation checks until access token expiry (15m) or status flip.

---

## 5. Administrator Authentication & RBAC Matrix

### Admin Auth Endpoints (`apps/api/src/admin/admin.controller.ts`)
- `POST /v1/admin/auth/login` (public + `@Throttle`): Authenticates `AdminUser` (`active === true`), issues 30m `ADMIN` access JWT + 1d refresh token + `role` + resolved `permissions[]`.
- `POST /v1/admin/auth/refresh` (public): Rotates `ADMIN` refresh token via `TokensService.rotate('ADMIN', ...)`.
- `POST /v1/admin/auth/logout` (public): Revokes `ADMIN` refresh token.
- `GET /v1/admin/auth/me` (`AdminAuthGuard`): Returns current admin profile & permissions.

### `AdminAuthGuard` (`common/auth.guards.ts:97-120`)
Unlike `UserAuthGuard`, `AdminAuthGuard` performs **zero local caching** — every admin API call loads `prisma.adminUser.findUnique({ where: { id: payload.sub } })` and verifies `admin.active === true`, guaranteeing instant disablement across all replicas when a super-admin toggles `active: false`. It then resolves `@RequirePermission(perm)` metadata (`Reflector.getAllAndOverride` on handler then class) and checks `hasPermission(admin.role, permission)`.

### 9 Roles × 36 Permissions (`packages/shared/src/permissions.ts:3-81`)

| Role | Grants / Scope (`ROLE_PERMISSIONS`) |
| :--- | :--- |
| **`SUPER_ADMIN`** | All 36 permissions (full system, admin creation, secrets, ledger, GDPR, incident, security) |
| **`OPERATIONS`** | 20 perms: `dashboard.view`, `content.read`, `tournament.*`, `cms.write`, `users.read`, `config.read`, `audit.read`, `store.write`, `results.write`, `support.*`, `notify.send`, `finance.read`, `wallet.read`, `proctor.view`, `analytics.read`, `monitoring.read`, `incidents.read`, `security.read` |
| **`CONTENT`** | 6 perms: `dashboard.view`, `content.read`, `content.write`, `content.review`, `tournament.read`, `store.write` |
| **`FINANCE`** | 11 perms: `dashboard.view`, `tournament.read`, `users.read`, `audit.read`, `finance.read`, `finance.write`, `support.read`, `wallet.read`, `wallet.write`, `payments.read`, `payments.write` |
| **`FRAUD`** | 14 perms: `dashboard.view`, `tournament.read`, `users.read`, `users.write`, `audit.read`, `results.write`, `support.read`, `wallet.read`, `proctor.view`, `proctor.act`, `security.read`, `security.write`, `analytics.read`, `exports.read` |
| **`SUPPORT`** | 7 perms: `dashboard.view`, `tournament.read`, `users.read`, `support.read`, `support.write`, `finance.read`, `wallet.read` |
| **`SECURITY`** | 9 perms: `dashboard.view`, `security.read`, `security.write`, `analytics.read`, `exports.read`, `incidents.read`, `monitoring.read`, `users.read`, `audit.read` |
| **`INCIDENT_COMMANDER`** | 8 perms: `dashboard.view`, `incidents.read`, `incidents.write`, `monitoring.read`, `monitoring.write`, `analytics.read`, `security.read`, `exports.read` |
| **`DATA_OFFICER`** | 6 perms: `dashboard.view`, `exports.read`, `exports.write`, `analytics.read`, `audit.read`, `users.read` |

### Notable Authorization Findings
1. **`API-009` (Permission Mismatches / Missing `@RequirePermission`):**
   - `AdminController.recordClientTelemetry` (`POST /v1/admin/client-telemetry`, `admin.controller.ts:443`) has `@UseGuards(AdminAuthGuard)` with **no `@RequirePermission`** (any active admin role can submit telemetry).
   - `AdminCmsController.banners()` & `sections()` (`cms.controller.ts:252, 286`) require `Permission.TOURNAMENT_READ` instead of `CMS_WRITE` or `CONTENT_READ` — meaning `CONTENT` role gets `banners()` via `tournament.read`, while `CMS_WRITE` admins like `OPERATIONS` also have `tournament.read`.
   - `ReferralController.adminStats()` (`GET /v1/referral/admin/stats`, `referral.controller.ts:15-17`) uses `@UseGuards(AdminAuthGuard)` + `@RequirePermission(Permission.WALLET_READ)`.
   - `AdminPetController` (`GET /v1/admin/pet/*`, `POST /v1/admin/pet/*`, `pet.controller.ts:39-105`) uses `Permission.CONFIG_READ` / `Permission.CONFIG_WRITE`.
2. **`API-010` (Unconditional 403 Routes on `PetController`):** `GET /v1/pet/collective-model`, `GET /v1/pet/psychology`, and `PUT /v1/pet/psychology` (`pet.controller.ts:130-148`) sit behind `UserAuthGuard` and unconditionally throw `ForbiddenException` to enforce strict admin/client-local isolation of collective-learning & psychology models.

---

## 6. Related Documents

- [COMPLETE-API-REFERENCE.md](./COMPLETE-API-REFERENCE.md)
- [WEBSOCKET-EVENTS.md](./WEBSOCKET-EVENTS.md)
- [ERROR-HANDLING.md](./ERROR-HANDLING.md)
- [MODULES-CORE-IDENTITY-CMS-NOTIFS.md](./modules/MODULES-CORE-IDENTITY-CMS-NOTIFS.md)
