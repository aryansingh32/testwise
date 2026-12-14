# Application Architecture

- **Title:** Testwise Application Architecture (Backend API, Admin SPA, Student Mobile/Web & Native Integrity Bridge)
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (31 modified tracked files and 40+ untracked files in working tree; zero modifications to source code by this audit)
- **Overall Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (Backend API additionally `IMPLEMENTED_AND_TEST_VERIFIED` via 53 suites / 407 tests passing; workspace typecheck passing)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document describes the internal software architecture of Testwise's three runnable applications and native mobile bridge, tracing entry points, HTTP/WebSocket request pipelines, authentication and authorization guards, state management, navigation gating, native anti-cheat integrations, and cross-application divergences.

Every statement is derived directly from reading source files line-by-line rather than README/audit documentation or filenames.

### Source Files Inspected

| Layer / File | Total Lines | Inspected Range | Architectural Scope |
| :--- | :--- | :--- | :--- |
| **Backend (`apps/api`)** | | | |
| `apps/api/package.json` | 75 | 1–75 | Scripts, NestJS/Prisma/Redis dependencies |
| `apps/api/src/main.ts` | 101 | 1–101 | Express tuning, CORS, Helmet, RedisIoAdapter, graceful shutdown |
| `apps/api/src/app.module.ts` | 220 | 1–220 | Root `AppModule`, `@Global() CoreModule`, 13 modules, `/health` |
| `apps/api/src/common/production-env.ts` | 16 | 1–16 | Startup production invariant assertions |
| `apps/api/src/common/prisma.service.ts` | 35 | 1–35 | PostgreSQL connection pool and timeout settings |
| `apps/api/src/common/redis.service.ts` | 212 | 1–212 | Dual Redis client, distributed locks, 5s in-memory fallback |
| `apps/api/src/common/redis-io.adapter.ts` | 26 | 1–26 | `@socket.io/redis-adapter` pub/sub fan-out |
| `apps/api/src/common/tokens.service.ts` | 147 | 1–147 | JWT KeyObject caching, refresh rotation, proctor clearance |
| `apps/api/src/common/auth.guards.ts` | 134 | 1–134 | `UserAuthGuard` (5s cache + Redis revocation) & `AdminAuthGuard` |
| `apps/api/src/common/storage.service.ts` | 139 | 1–139 | Public `/uploads` & HMAC-signed `private-uploads` |
| `apps/api/src/common/all-exceptions.filter.ts` | 129 | 1–129 | Global HTTP/Prisma error mapper & `http.error` audit logging |
| `apps/api/src/common/audit.service.ts` | 47 | 1–47 | Buffered audit log writer with backpressure |
| `apps/api/src/admin/security-enforcer.middleware.ts` | 201 | 1–120 | Global IP/device/WAF/rate-limit/maintenance middleware |
| `apps/api/src/app-config/app-config.service.ts` | 311 | 1–311 | Dynamic config store, Postgres advisory locks, Redis pub/sub |
| `apps/api/src/questions/questions.controller.ts` | 528 | 290–528 | Question review & admin endpoints (RBAC check `ARCH-003`) |
| `apps/api/src/questions/import-jobs.controller.ts` | 192 | 1–192 | V5 JSONL import job API |
| `apps/api/src/questions/import.service.ts` | 954 | 1–100 | Legacy question importer & local magic-byte validation |
| `apps/api/src/practice/practice.controller.ts` | 204 | 1–204 | Adaptive practice & mastery API |
| `apps/api/src/practice/practice.module.ts` | 12 | 1–12 | `PracticeModule` DI graph |
| `apps/api/src/payments/providers.ts` | 320 | 1–320 | Razorpay, Mock, and unimplemented `PaytmProvider` |
| `apps/api/src/ai/ai.service.ts` | 588 | 1–230 | Coarena LLM API client & JSON parser |
| `apps/api/src/proctoring/attestation.service.ts` | 261 | 1–120 | Play Integrity & Apple App Attest verification |
| `apps/api/src/pet/pet.service.ts` | 4,705 | 2720–2860 | Pet deep-link recommendation emitter (`/practice` bug) |
| **Admin SPA (`apps/admin`)** | | | |
| `apps/admin/package.json` | 33 | 1–33 | React 19, Vite 6, React Router 7, React Query 5 |
| `apps/admin/vite.config.ts` | 10 | 1–10 | CommonJS interop for `@testwise/shared` |
| `apps/admin/index.html` | 15 | 1–15 | Admin SPA root document |
| `apps/admin/src/main.tsx` | 164 | 1–164 | React Query config, auth gate, `ErrorBoundary`, 40+ routes |
| `apps/admin/src/lib/api.ts` | 650 | 1–650 | Session storage, retry policy, single-flight refresh, media rewrite |
| `apps/admin/src/lib/question-bank.ts` | 1,023 | 1–300 | Local question bank DTOs & taxonomy/import helpers |
| `apps/admin/src/components/MathText.tsx` | 470 | 1–470 | KaTeX/HTML renderer & divergent `SAFE_HTML_ELEMENTS` |
| `apps/admin/src/components/QuestionContentRenderer.tsx` | 1,158 | 1–120 | Structured block renderer with local `callout` block |
| `apps/admin/src/pages/Settings.tsx` | 754 | 1–250 | `CONFIG_REGISTRY` management UI (`PAYTM` option present) |
| `apps/admin/src/pages/Import.tsx` | 2,087 | 1–100 | Legacy/v5 import UI (local `JobStatus` duplicate) |
| `apps/admin/src/pages/Taxonomy.tsx` | 2,857 | 1–100 | Syllabus tree UI (local `SyllabusNodeType` duplicate) |
| `apps/admin/src/pages/Questions.tsx` | 2,293 | 1–100 | Question bank listing UI |
| `apps/admin/src/pages/QuestionEditor.tsx` | 5,456 | 1–100 | Rich question authoring studio |
| **Student Client (`apps/mobile`)** | | | |
| `apps/mobile/package.json` | 73 | 1–73 | Expo SDK 57, React 19.2, TS ~6.0, EAS post-install build |
| `apps/mobile/app.config.ts` | 68 | 1–68 | Dynamic EAS profile, bundle IDs, Play/APNs/Google config |
| `apps/mobile/app.json` | 126 | 1–126 | Base Expo manifest, plugins, typed routes |
| `apps/mobile/eas.json` | 24 | 1–24 | `development`, `preview`, `production` build profiles |
| `apps/mobile/android/app/build.gradle` | 184 | 1–184 | Android SDK versions & `release` signing config (`ARCH-006`) |
| `apps/mobile/src/app/_layout.tsx` | 222 | 1–222 | Root layout, maintenance/version gate, `Stack.Protected` |
| `apps/mobile/src/app/(tabs)/_layout.tsx` | 58 | 1–58 | Authenticated tab navigation layout |
| `apps/mobile/src/app/exam/[attemptId].tsx` | 849 | 1–120 | Exam runner screen (legacy flat `textEn`/`textHi` rendering) |
| `apps/mobile/src/app/wallet/index.tsx` | 187 | 1–80 | Student wallet & `crm.copy` consumption |
| `apps/mobile/src/lib/api.ts` | 351 | 1–351 | Hostname rewrite, visitor ID, 20s timeout, single-flight refresh |
| `apps/mobile/src/lib/session.tsx` | 196 | 1–196 | Auth state, config bootstrap, transient failure tolerance |
| `apps/mobile/src/lib/routes.ts` | 2 | 1–2 | `STUDENT_ROUTES` allowlist (27 routes) |
| `apps/mobile/src/lib/math.ts` | 42 | 1–42 | Regex Unicode LaTeX converter |
| `apps/mobile/src/lib/format.ts` | 76 | 1–76 | Mobile formatting helpers |
| `apps/mobile/src/lib/proctor/report.ts` | 59 | 1–59 | Native `DeviceIntegrity` bridge wrapper & web/Expo Go fallback |
| `apps/mobile/src/lib/proctor/attest.ts` | 86 | 1–86 | Platform attestation flow (`DeviceIntegrity` + Play/App Attest) |
| `apps/mobile/src/components/ReviewItem.tsx` | 81 | 1–81 | Exam solution review component (legacy text only) |
| **Native Expo Module (`apps/mobile/modules/device-integrity`)** | | | |
| `expo-module.config.json`, `index.ts`, `src/*` | 53 | Full | TypeScript interface & Web empty module stub |
| `android/build.gradle`, `AndroidManifest.xml`, `DeviceIntegrityModule.kt` | 209 | Full | Android root/hook/overlay/screen-capture checks & `FLAG_SECURE` |
| `ios/DeviceIntegrityModule.swift`, `DeviceIntegrity.podspec` | 156 | Full | iOS jailbreak/dyld/debugger checks & `UITextField` secure layer |

---

## 2. Multi-Application Architecture Overview

Testwise operates a four-package TypeScript monorepo (`packages/shared` + three deployable applications) plus a local Kotlin/Swift Expo native module inside `apps/mobile`.

```mermaid
flowchart TB
  subgraph Shared["@testwise/shared (Compiled CommonJS dist/)"]
    SH_VAL["Zod Schemas, Enums, Permissions,\nContent Blocks, Pet Registry, Config Registry"]
  end

  subgraph AdminApp["@testwise/admin (React 19 + Vite 6 SPA)"]
    ADM_MAIN["main.tsx: QueryClient + Session Gate + ErrorBoundary + 40+ Routes"]
    ADM_API["lib/api.ts: localStorage Session + Single-Flight Refresh + Idempotent Retry"]
    ADM_UI["QuestionContentRenderer + MathText (KaTeX) + Admin Studios"]
    ADM_MAIN --> ADM_API
    ADM_MAIN --> ADM_UI
  end

  subgraph MobileApp["@testwise/mobile (Expo SDK 57 / RN 0.84.1 + Web)"]
    MOB_LAY["_layout.tsx: Operational Gate + Bridges + Stack.Protected"]
    MOB_SES["session.tsx + api.ts: SecureStore Session + Single-Flight Refresh"]
    MOB_PRO["Proctor Engine: attest.ts + report.ts"]
    MOB_NAT["Native Module: DeviceIntegrity (Kotlin / Swift / Web Stub)"]
    MOB_LAY --> MOB_SES
    MOB_LAY --> MOB_PRO
    MOB_PRO --> MOB_NAT
  end

  subgraph ApiApp["@testwise/api (NestJS 11 + Express 5 + Socket.IO)"]
    API_PIPE["HTTP Pipeline: helmet -> requestId -> SecurityEnforcer -> ThrottlerGuard -> Guards"]
    API_CORE["@Global() CoreModule (18 Providers)"]
    API_DOM["12 Domain Modules + Root Pet/Telemetry/Health"]
    API_ERR["Global AllExceptionsFilter -> Prisma/HTTP Map + http.error Audit"]
    API_PIPE --> API_CORE --> API_DOM
    API_DOM --> API_ERR
  end

  SH_VAL -->|build-time dist/| AdminApp
  SH_VAL -->|build-time dist/| MobileApp
  SH_VAL -->|build-time dist/| ApiApp
  ADM_API -->|HTTPS /v1/admin/* + WSS /livekit/*| API_PIPE
  MOB_SES -->|HTTPS /v1/* + WSS /socket.io/* + WSS /livekit/*| API_PIPE
```

---

## 3. Backend Application Architecture (`apps/api`)

**Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (`Confidence: HIGH`)

### 3.1 HTTP Bootstrap & Server Tuning (`apps/api/src/main.ts:33-101`)

The NestJS bootstrap sequence configures the Express 5 host defensively for production behind Caddy (`deploy/oracle/Caddyfile`):

1. **Startup Invariant Gate (`apps/api/src/main.ts:34`, `common/production-env.ts:1-16`)**: Calls `validateProductionEnvironment(process.env)` prior to creating the Nest container, failing fast if `NODE_ENV === 'production'` lacks >=32-byte distinct `JWT_USER_SECRET`/`JWT_ADMIN_SECRET`, `REDIS_URL`, `CORS_ORIGINS`, or explicit `'true'|'false'` `DUELS_ENGINE_ENABLED`.
2. **Express Configuration (`main.ts:35-42`)**: Enables `{ rawBody: true }` (required for Razorpay webhook HMAC verification), sets `trust proxy = 1` (accurate client IP resolution behind Caddy), and forces `query parser = 'simple'` (neutralizes Express bracket object/array query injection into Prisma `where` filters).
3. **Middleware Chain (`main.ts:44-68`)**:
   - `requestId` (`common/request-id.ts:1-18`): reads or generates an `x-request-id` UUID and echoes it on responses.
   - `requestMonitor` (`main.ts:45`): streams per-request status and latency metrics to `MonitoringService` and `TelemetryService`.
   - Drain hook (`main.ts:47-51`): injects `Connection: close` once `lifecycle.draining === true` (`SIGTERM`).
   - `helmet` (`main.ts:52-55`): sets security headers with `crossOriginResourcePolicy: { policy: 'cross-origin' }` (allowing mobile/web clients to embed `/uploads/*` images) and `hsts` enabled only in production.
   - CORS (`main.ts:57-66`): in development, accepts `localhost`, `127.0.0.1`, RFC 1918 LAN IPs (`10.*`, `192.168.*`, `172.16-31.*`), and Tailscale CGNAT (`100.64-127.*`); in production, enforces `CORS_ORIGINS` allowlist.
4. **WebSocket Adapter & Static Media (`main.ts:68-73`)**: Registers `RedisIoAdapter` when Redis is configured and serves `/repo/apps/api/uploads` statically at `/uploads/` with `maxAge: '7d'`.
5. **Keep-Alive & Graceful Shutdown (`main.ts:75-100`)**: Listens on `0.0.0.0:PORT` with `keepAliveTimeout = 65_000` and `headersTimeout = 66_000` (exceeding upstream proxy idle timeouts). On `SIGTERM`/`SIGINT`, sets `lifecycle.draining = true`, waits `SHUTDOWN_DELAY_MS` (`3000` ms in prod), closes the HTTP server, sweeps idle keep-alive sockets every 200 ms, and races `app.close()` against `SHUTDOWN_TIMEOUT_MS` (`25000` ms).

### 3.2 Request Execution & Global Error Pipeline

```mermaid
sequenceDiagram
  participant Client as Client (Admin / Mobile)
  participant MW as SecurityEnforcerMiddleware
  participant Guard as AuthGuard / ThrottlerGuard
  participant Ctrl as Controller + ZodPipe
  participant Filter as AllExceptionsFilter
  participant Audit as AuditService

  Client->>MW: HTTP Request (/v1/*)
  MW->>MW: Skip /health; cache 3s (BlockedIP, BlockedDevice, WAF, RateLimit, Maintenance)
  alt IP/Device/WAF/Maintenance violation
    MW-->>Client: 403 / 429 / 503 JSON error
  else Allowed
    MW->>Guard: Global ThrottlerGuard (300/60s) + Route Guard
    alt UserAuthGuard
      Guard->>Guard: Verify JWT_USER_SECRET + 5s userCache + Redis revoked:user:<id>
    else AdminAuthGuard
      Guard->>Guard: Verify JWT_ADMIN_SECRET + DB AdminUser + hasPermission(role, perm)
    end
    Guard->>Ctrl: Execute Handler & Service
    alt Exception thrown
      Ctrl->>Filter: Catch Error
      alt Prisma P2025 / P2002 / P2034 / P1001..P2037
        Filter-->>Client: 404 / 409 (+Retry-After:1) / 503 (+Retry-After:3)
      else 5xx Internal Error
        Filter->>Audit: Enqueue http.error (if pendingRecords < 10)
        Filter-->>Client: 500 + requestId (no stack trace in prod)
      end
    end
  end
```

- **`SecurityEnforcerMiddleware` (`apps/api/src/admin/security-enforcer.middleware.ts:41-120`)**: Bound globally via `consumer.apply(SecurityEnforcerMiddleware).forRoutes('*')` (`app.module.ts:218`). Skips `/health`, assigns/reads visitor cookie `tw_vid`, and caches active `BlockedIP`, `BlockedDevice`, `WAFRule`, `RateLimitRule`, and `MaintenanceWindow` records for 3 seconds (`CACHE_TTL = 3_000`).
- **Token Architecture (`apps/api/src/common/tokens.service.ts:7-147`)**:
  - TTLs: User access `15m`, Admin access `30m`; User refresh `30d`, Admin refresh `1d`.
  - CPU Optimization (`tokens.service.ts:52-63`): Caches Node `crypto.KeyObject` handles (`createSecretKey`) for user and admin JWT secrets, avoiding repeated buffer wrapping (~14% JWT verify CPU reduction noted in source).
  - Refresh Token Rotation & Replay Detection: Stores SHA-256 hashes in `RefreshToken`. Rotation uses an atomic `updateMany({ where: { id, revokedAt: null }})`; concurrent refresh requests within `REUSE_GRACE_MS` (`10_000` ms) are tolerated cleanly, whereas replay outside the 10s grace window revokes the entire token family for that subject.
  - Proctor Clearance Tokens: `signProctor()` / `verifyProctor()` mint 15-minute `typ: 'proctor'` JWTs (`ProctorClearance`) signed with `JWT_USER_SECRET`.
- **Route Guards (`apps/api/src/common/auth.guards.ts:37-134`)**:
  - `UserAuthGuard`: Verifies bearer JWT, validates against a bounded 5-second in-memory `userCache` (max 50,000 entries) plus Redis key `revoked:user:${id}` (30s TTL) synchronized across replicas via Redis pub/sub channel `user:invalidated`.
  - `AdminAuthGuard`: Verifies bearer JWT, fetches `AdminUser` from PostgreSQL on every request (rejects `!admin || !admin.active`), and enforces `@RequirePermission(...)` using `@testwise/shared`'s `hasPermission(admin.role, permission)`.
  - **Defect `ARCH-003` (`IMPLEMENTED_SOURCE_VERIFIED`, `HIGH`)**: `apps/api/src/questions/questions.controller.ts:400,485` guards `POST /v1/admin/questions/review` and `POST /v1/admin/questions/:id/review` with `Permission.CONTENT_WRITE` rather than `Permission.CONTENT_REVIEW`, inconsistent with `apps/api/src/ai/ai.controller.ts:174` (`Permission.CONTENT_REVIEW`). This grants reviewers with write-only roles unintended review authority (or blocks `CONTENT_REVIEW`-only roles depending on role matrix).
- **Global Exception Normalization (`apps/api/src/common/all-exceptions.filter.ts:70-129`)**: Produces `{ statusCode, error, message, [issues], requestId }`. Maps Prisma `P2025` -> `404`, `P2002` / `P2003` / `P2014` -> `409`, `P2034` (write conflict/deadlock) -> `409` with `Retry-After: 1`, and connection/pool errors (`P1001`, `P1002`, `P1008`, `P1017`, `P2024`, `P2037`) -> `503` with `Retry-After: 3`. Logs `5xx` events to `AuditService` (`action: 'http.error'`) only when `pendingRecords < 10` to prevent cascading DB exhaustion.

### 3.3 Module Organization & Replica Role Split (`apps/api/src/app.module.ts:1-220`)

The monolith organizes providers into `@Global() CoreModule` (18 shared infrastructure, auth, XP, ledger, wallet, notification, telemetry, and security services), 12 feature modules (`CompetitionModule`, `NotificationsModule`, `DuelsModule`, `WalletModule`, `ProctoringModule`, `IdentityModule`, `AdminModule`, `ContentModule`, `PracticeModule`, `TournamentsModule`, `CmsModule`, `AiModule`), and root-bound Pet/Telemetry/Health controllers. See [07-MODULE-DEPENDENCY-MAP.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/07-MODULE-DEPENDENCY-MAP.md) for the complete NestJS dependency diagram.

In production (`deploy/oracle/docker-compose.yml:90-103`), `DUELS_ENGINE_ENABLED` and `ANSWER_ANALYSIS_ENABLED` are `'false'` on stateless HTTP replicas (`api1`, `api2`) and `'true'` exclusively on the `worker` container (`:4010`), isolating Socket.IO matchmaking state and background collusion analysis from HTTP request latency.

---

## 4. Admin Web Application Architecture (`apps/admin`)

**Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)

### 4.1 Entrypoint, Auth Gate & Routing (`apps/admin/src/main.tsx:1-164`)

1. **Query Client (`main.tsx`)**: Configures React Query v5 with `staleTime: 10_000`, `refetchOnWindowFocus: false`, and conditional retries (`retry` up to 2 attempts **only** when `error instanceof ApiError && error.transient`).
2. **Session Gate (`App()`)**: Synchronously checks `getSession()` (`localStorage['tw_admin_session']` validated by `isAdminSession()`). Unauthenticated sessions render only the lazy `LoginPage`; authenticated sessions mount `Layout` wrapping an `ErrorBoundary` (keyed by `location.pathname` so route transitions auto-reset render crashes), React `Suspense`, and 40+ `<Route>` declarations backed by **35 `React.lazy` page bundles**.
3. **Vite Configuration (`apps/admin/vite.config.ts:1-10`)**: Forces `optimizeDeps.include: ['@testwise/shared']` and `build.commonjsOptions.include: [/shared/, /node_modules/]` because `@testwise/shared` compiles to CommonJS in `dist/`.

### 4.2 Admin HTTP Transport (`apps/admin/src/lib/api.ts:1-650`)

- **Dynamic API Base**: Reads `import.meta.env.VITE_API_URL` and substitutes `window.location.hostname` whenever the configured host is `localhost` or `127.0.0.1`, enabling seamless LAN/Tailscale testing without rebuilding.
- **Resilience & Single-Flight Refresh**: Enforces a 30-second timeout via `fetchWithTimeout(..., { credentials: 'include' })`. Automatically retries `GET` requests or calls flagged `idempotent: true` up to 2 times on HTTP `429/502/503/504` or network faults. On HTTP `401`, coalesces concurrent callers behind a single-flight `refresh()` promise to `POST /v1/admin/auth/refresh`, clearing session storage only on terminal `400/401/403` failures.
- **Media URL Rewrite & Telemetry**: `resolveMediaUrl()` rewrites `/uploads/...` or stale `localhost` URLs onto `API_BASE`. Client crashes and telemetry batches report through `setTelemetrySender` to `/v1/admin/client-telemetry`.

### 4.3 Rich Content & Math Rendering Pipeline (`apps/admin/src/components/`)

`QuestionContentRenderer.tsx` (`1,158` lines) and `MathText.tsx` (`470` lines) implement structured block rendering and LaTeX typesetting via `katex` (`apps/admin/package.json`). However, inspection revealed contract drift against `@testwise/shared` (`ARCH-004`):
- `MathText.tsx:6-27` maintains a local `SAFE_HTML_ELEMENTS` allowlist containing `span` and omitting `pre`, whereas `@testwise/shared`'s `SAFE_HTML_TAGS` (`packages/shared/src/content-blocks.ts:280-301`) permits `pre` and omits `span`.
- `QuestionContentRenderer.tsx:33-42` defines a local `CalloutContentBlock` (`type: 'callout'`) not present in `contentBlockSchema` (`packages/shared/src/content-blocks.ts`), creating risk that callout blocks authored or previewed in Admin fail backend Zod validation.
- `Import.tsx:46-55`, `Taxonomy.tsx:35`, and `lib/question-bank.ts` duplicate shared enums/DTOs locally (`JobStatus`, `SyllabusNodeType`, `Question`, `Passage`).

---

## 5. Student Mobile & Web Client Architecture (`apps/mobile`)

**Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)

### 5.1 App Identity, Build Profiles & Native Config (`apps/mobile/`)

- **Framework & SDK**: Expo SDK 57 (`expo ~55.0.0-preview.7` in `package.json`, React `19.2.3`, React Native `0.84.1`, Expo Router file-based navigation, TypeScript `~6.0.3` — skews ahead of `apps/api`/`apps/admin` React `^19.1.1` and TS `5.9.3`, `ARCH-006`).
- **Build Profiles (`eas.json:1-24`, `app.config.ts:1-68`, `app.json:1-126`)**: Supports `development` (internal dev client), `preview` (internal APK), and `production` (store AAB/IPA). Runs `eas-build-post-install` (`apps/mobile/package.json:70`) to compile `@testwise/shared` before native bundling.
- **Android Build Alert (`ARCH-006`, `apps/mobile/android/app/build.gradle:112-116`)**: `buildTypes.release.signingConfig` currently points to `signingConfigs.debug` in checked-in Gradle sources (relying on EAS managed credentials during store builds or local debug keystore for raw Gradle release builds).

### 5.2 Root Layout, Operational Gate & Protected Navigation (`apps/mobile/src/app/_layout.tsx:1-222`)

```mermaid
flowchart TD
  BOOT["App Boot: SplashScreen.preventAutoHideAsync()"] --> RQ["QueryClientProvider (staleTime: 30s) + WebShell"]
  RQ --> SES["SessionProvider: Load SecureStore Session + GET /v1/config"]
  SES --> GATE{"Gate Checks"}
  GATE -->|sessionUnavailable| BLK_SES["Block: Session Recovery Screen"]
  GATE -->|!config && configError| BLK_CFG["Block: Config Unreachable Screen"]
  GATE -->|app.status.maintenance| BLK_MNT["Block: Maintenance Notice"]
  GATE -->|native appVersion < minAppVersion| BLK_UPD["Block: Force Update Prompt"]
  GATE -->|All clear| BRIDGES["Mount TelemetryBridge, PushBridge (if onboarded), AlertHost, PetProvider"]
  BRIDGES --> STACK["Stack.Protected Router"]
  STACK -->|!user| AUTH["(auth) Stack"]
  STACK -->|!!user && !onboarded| ONB["onboarding Route"]
  STACK -->|!!user?.onboarded| MAIN["(tabs) + 27 STUDENT_ROUTES\n(exam/* & duels/play disable gestures)"]
```

- **Auth & Offline/Transient Tolerance (`apps/mobile/src/lib/session.tsx:1-196`, `api.ts:1-351`)**:
  - `API_URL` dynamically swaps `localhost`/`127.0.0.1` for `window.location.hostname` (web) or `Constants.expoConfig.hostUri` (Expo LAN/Tailscale dev client).
  - Sessions persist as JSON under `tw_session` in `SecureStore` (native) or browser storage (web), accompanied by a `tw_visitor_id` / `tw_vid` cookie and `x-visitor-id` header for anonymous telemetry/security correlation.
  - Enforces a 20-second request timeout (`EXPO_PUBLIC_API_TIMEOUT_MS` default `20000`). On `401`, coalesces requests into a single-flight `POST /v1/auth/refresh` call and **preserves** the stored session across network/5xx transient errors, signing out only on explicit `400/401/403` token rejection.
- **Working-Tree Client Lag (`ARCH-001` & `ARCH-002`)**:
  - `apps/mobile/` has **zero** modified or untracked files in the current working tree. `exam/[attemptId].tsx` and `ReviewItem.tsx` still render flat `textEn`/`textHi` strings using regex-based Unicode formatting in `apps/mobile/src/lib/math.ts:1-42`, ignoring `contentBlocks`, `solutionDetails`, `answerSpec`, `QuestionPassageDto`, and `practice/*` APIs (`BACKEND_ONLY`).
  - Meanwhile, backend `PetService` (`apps/api/src/pet/pet.service.ts:2736-2828`) already emits deep links such as `/practice?mode=ADAPTIVE` and `/practice?sessionId=...` that do not exist in `STUDENT_ROUTES` (`apps/mobile/src/lib/routes.ts:2`) or `PET_PAGE_REGISTRY`, causing Expo Router to hit `+not-found.tsx` (`BROKEN`, `Confidence: HIGH`).

### 5.3 Native `DeviceIntegrity` Module & Proctoring Pipeline

**Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)

Testwise ships an in-house Expo native module (`apps/mobile/modules/device-integrity/`) consumed by `apps/mobile/src/lib/proctor/report.ts:1-59` and `attest.ts:1-86`. On Web or Expo Go (where native code is absent), `report.ts:10-19` gracefully degrades with `{ nativeChecks: false }` while `DeviceIntegrityModule.web.ts` registers an empty stub.

| Capability | Android (`DeviceIntegrityModule.kt:27-157`, `AndroidManifest.xml:4-34`) | iOS (`DeviceIntegrityModule.swift:8-133`) | Web / Expo Go Stub (`DeviceIntegrityModule.web.ts`) |
| :--- | :--- | :--- | :--- |
| **Root / Jailbreak Detection** | Checks `su`, Magisk, KernelSU binaries, `test-keys`, LSPosed/Xposed/Frida maps (`/proc/self/maps`) + Frida TCP `27042` | Jailbreak file paths + sandbox write probe to `/private/tw_*` + `_dyld_image_count()` hooking dylib scan (Frida, Substrate, libhooker, Substitute, Cycript, SSLKillSwitch) | `nativeChecks: false` |
| **Emulator / Debugger** | Build/emulator properties, `ADB_ENABLED`, `DEVELOPMENT_SETTINGS_ENABLED`, `isSideloaded` (`!= com.android.vending` on non-debuggable builds) | `#if targetEnvironment(simulator)` + `sysctl` `P_TRACED` debugger flag | Disabled |
| **Screen Capture / Mirroring** | Non-default `DisplayManager` displays; Android 15 (SDK >= 35) `addScreenRecordingCallback` (`DETECT_SCREEN_RECORDING`) | `UIScreen.screens.count - 1` external displays + `UIScreen.capturedDidChangeNotification` (`onCaptureState`) | No-op |
| **Secure Window (`setSecure`)** | Toggles `FLAG_SECURE`, Android 12+ (SDK >= 31) `window.setHideOverlayWindows(enabled)` (`HIDE_OVERLAY_WINDOWS`), `filterTouchesWhenObscured` | Reparents `window.layer` inside an invisible `UITextField` (`isSecureTextEntry = true`) for black-screen capture protection | No-op |
| **Apps, Overlays & Audio** | `<queries>` scan for `blockedPackages` (synced manually with `DEFAULT_BLOCKED_APPS` + 9 root/hook packages), `ENABLED_ACCESSIBILITY_SERVICES`, multi-window/PiP, wired/BT/USB/BLE audio routes | `AVAudioSession` headphones/AirPlay detection (`remoteApps` and `accessibilityServices` always empty) | Empty arrays |

---

## 6. Dependencies & Configuration Touchpoints

- Workspace dependency resolution requires compiled `packages/shared/dist/` (`pnpm build:shared`); see [07-MODULE-DEPENDENCY-MAP.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/07-MODULE-DEPENDENCY-MAP.md).
- Environment variables, dynamic `CONFIG_REGISTRY` precedence, and Vite/EAS build-time variables are documented in [CONFIGURATION-ARCHITECTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/CONFIGURATION-ARCHITECTURE.md).
- Payment provider architecture notes `PaytmProvider` (`apps/api/src/payments/providers.ts:303-320`) remains a `STUB_OR_PLACEHOLDER` throwing `'Paytm integration is not available yet'` (`ARCH-005`), and `apps/api/package.json` includes unused `@prisma/adapter-pg` / `pg` dependencies.

---

## 7. Verification Status & Known Architectural Issues

| ID | Status | Confidence | Summary & File Evidence |
| :--- | :--- | :--- | :--- |
| **`ARCH-001`** | `BACKEND_ONLY` | `HIGH` | Working-tree v5 Question Bank, `contentBlocks`, `solutionDetails`, `answerSpec`, `QuestionPassageDto`, syllabus endpoint, and 14 `/v1/practice/*` endpoints are unimplemented in `apps/mobile/` (0 files changed). |
| **`ARCH-002`** | `BROKEN` | `HIGH` | `apps/api/src/pet/pet.service.ts:2736-2828` emits `/practice?...` deep links missing from `apps/mobile/src/lib/routes.ts:2` and `PET_PAGE_REGISTRY`, navigating students to `+not-found.tsx`. |
| **`ARCH-003`** | `IMPLEMENTED_SOURCE_VERIFIED` (RBAC Bug) | `HIGH` | `apps/api/src/questions/questions.controller.ts:400,485` enforces `Permission.CONTENT_WRITE` on review routes instead of `Permission.CONTENT_REVIEW` (contrast `ai.controller.ts:174`). |
| **`ARCH-004`** | `PARTIALLY_IMPLEMENTED` | `HIGH` | Contract drift between `@testwise/shared` and app-local duplicates (`MathText.tsx:6-27` `SAFE_HTML_ELEMENTS`, `QuestionContentRenderer.tsx:33-42` `callout` block, `Import.tsx`, `Taxonomy.tsx`, `import.service.ts` vs `storage.service.ts`). |
| **`ARCH-005`** | `STUB_OR_PLACEHOLDER` / `CONFIGURED_BUT_NOT_CONSUMED` | `HIGH` | `PaytmProvider` throws unimplemented error (`providers.ts:303-320`); `crm.copy.home`/`store` unused in mobile (`wallet/index.tsx:57`); `@prisma/adapter-pg`/`pg` unused in `apps/api`. |
| **`ARCH-006`** | `IMPLEMENTED_SOURCE_VERIFIED` (Build Note) | `HIGH` | `apps/mobile/android/app/build.gradle:112-116` uses `signingConfigs.debug` for `release`; TS `~6.0.3` / React `19.2.3` version skew; manual sync required between `DEFAULT_BLOCKED_APPS` (`proctoring.ts:170-187`) and `AndroidManifest.xml:4-30`. |

### Related Documents
- [05-SYSTEM-ARCHITECTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/05-SYSTEM-ARCHITECTURE.md)
- [07-MODULE-DEPENDENCY-MAP.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/07-MODULE-DEPENDENCY-MAP.md)
- [08-CURRENT-WORKING-TREE-CHANGES.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/08-CURRENT-WORKING-TREE-CHANGES.md)
- [architecture/SHARED-PACKAGES.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/SHARED-PACKAGES.md)
- [architecture/CONFIGURATION-ARCHITECTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/CONFIGURATION-ARCHITECTURE.md)
