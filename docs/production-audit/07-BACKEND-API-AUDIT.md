# 07 — Backend API Contracts, Validation & WebSockets Audit

**Audit Date:** 2026-12-20  
**Scope:** NestJS REST controllers (49 `@Controller()` classes), Zod validation & `ZodPipe`, pagination/`take` bounds, Swagger/OpenAPI, WebSocket gateways (`/duels`, `/proctor`), client contract cross-check (`apps/admin/src/lib/{api,question-bank}.ts`, `apps/mobile/src/lib/{api,stakeApi}.ts`), `apps/mobile/scripts/test-api-client.mjs`, and `apps/api/scripts/load-test*.mjs`.  
**Mode:** Read-only audit + non-destructive execution of `pnpm --filter @testwise/mobile test:api`.

---

## Executive Summary

Most mutating endpoints use `ZodPipe` backed by `@testwise/shared` schemas and `assertInputBudget` (`apps/api/src/common/input-budget.ts`, capping depth at 32, array length at 2,000, and total nodes at 20,000), and `AllExceptionsFilter` (`apps/api/src/common/all-exceptions.filter.ts`) guarantees a uniform `{ statusCode, error, message, [issues], requestId }` JSON error envelope while mapping Prisma errors cleanly.

However, **contract governance and verification tooling have significant gaps**: **10 `@Body()` endpoints bypass `ZodPipe`**, **query-controlled `limit`/`take` values lack schema validation and upper bounds in key routes**, **Swagger/OpenAPI is installed but unmounted**, **`pet.settings` references a non-existent `CONFIG_REGISTRY` key**, **`pnpm --filter @testwise/mobile test:api` crashes on import with 0/20 tests run**, **both comprehensive load-test scripts target mostly 404/401 stale routes**, **4 endpoints unconditionally return 403**, and **the `/duels` WebSocket gateway has zero Zod validation across 16 message handlers**.

### Finding Counts

| Severity | Count | IDs |
|---|---|---|
| **P0** (Critical) | 0 | — |
| **P1** (High) | 6 | `API-001` – `API-006` |
| **P2** (Medium) | 7 | `API-007` – `API-013` |
| **P3** (Low) | 2 | `API-014` – `API-015` |
| **Total** | **15** | |

---

## Detailed Findings

### `API-001` [P1] — 10 Mutating `@Body()` Handlers Bypass `ZodPipe` (and `assertInputBudget`)

- **Evidence (all non-spec `@Body(` sites missing `ZodPipe`):**
  1. `apps/api/src/app-config/app-config.controller.ts:37` — `POST /v1/admin/config/:key/preview` (`@Body() body: { value: unknown }`)
  2. `apps/api/src/app-config/app-config.controller.ts:43` — `POST /v1/admin/config/:key/restore` (`@Body() body: { version: number; expectedVersion: number }`)
  3. `apps/api/src/app-config/app-config.controller.ts:49` — `PUT /v1/admin/config/:key` (`@Body() body: { value: unknown; expectedVersion?: number }`)
  4. `apps/api/src/duels/duels.controller.ts:247` — `PATCH /v1/admin/duels/bot-config` (`@Body() body: Record<string, unknown>`)
  5. `apps/api/src/duels/duels.controller.ts:342` — `POST /v1/admin/paid-duels/rooms/:id/cancel` (`@Body() body: { reason?: string } | undefined`)
  6. `apps/api/src/duels/compete-admin.controller.ts:188` — `POST /v1/admin/compete/crowns/compute` (`@Body('weekKey') weekKey?: string`)
  7. `apps/api/src/proctoring/proctoring.controller.ts:77` — `POST /v1/proctor/attempts/:attemptId/flag` (`@Body('data') data: string | undefined, @Body() json: unknown`)
  8. `apps/api/src/proctoring/proctoring.controller.ts:98` — `POST /v1/proctor/attempts/:attemptId/snapshot` (`@Body('faces') faces: string | undefined`)
  9. `apps/api/src/proctoring/proctoring.controller.ts:250` — `POST /v1/admin/proctor/sessions/:id/capture` (`@Body('message') message: string | undefined`)
  10. `apps/api/src/pet/pet.controller.ts:146` — `PUT /v1/pet/psychology` (`@Body() _body?: PsychologyPatchInput` — always throws 403, see `API-008`)
- **Impact:** Missing `ZodPipe` skips both schema validation (allowing unexpected fields, non-integer numbers, oversized strings, or missing `expectedVersion` checks) and `assertInputBudget()` pre-validation protection (leaving deeply nested JSON bodies unguarded prior to service logic).
- **Remediation:** Attach `new ZodPipe(...)` to every controller `@Body()` handler (wrapping multipart JSON strings inside a small transform schema for `proctoring.controller.ts:77,98`), and add a unit/lint check failing CI on any `@Body(` without `ZodPipe`.

---

### `API-002` [P1] — Unvalidated Query-Controlled `limit`/`take` & 434 Unbounded `findMany()` Calls

- **Evidence:**
  - `apps/api/src/questions/questions.controller.ts:313-320` passes `Number(limit)` (only checked with `Number.isFinite` — **no min/max clamp!**) straight into `apps/api/src/questions/questions.service.ts:895,901,907` (`take: limit` across 3 parallel `question.findMany` queries). A request with `?limit=100000` asks Prisma to load 300,000 rows, or `?limit=-5` triggers a Prisma error.
  - `apps/api/src/student.controller.ts:59-88` (`GET /v1/store/browse`) parses `minTests`, `maxCoins`, `page`, and `limit` using raw `Number(...)` instead of `parsePaging` / `ZodPipe` (note `NaN` or negative values propagate into `StoreService.browse`).
  - `apps/api/src/duels/duels.controller.ts:116-119` (`GET /v1/duels/paid/categories`) passes raw `Number(minEntry)`, `Number(maxEntry)`, `Number(minSeats)` without `ZodPipe` or `Number.isFinite` checks.
  - **434** non-spec `findMany(` calls in `apps/api/src/` omit an explicit `take:` clause, including user-facing endpoints:
    - `apps/api/src/student.controller.ts:396-400` (`GET /v1/me/export`) runs 5 unbounded `findMany()` queries (`registration`, `attempt`, `order`, `supportTicket`, `xpEvent`) in parallel for one user.
    - `apps/api/src/student.controller.ts:340` (`GET /v1/me/tickets`) loads all user tickets and all messages unbounded.
    - `apps/api/src/admin/admin-ops.controller.ts:155,496` loads all `coupon` and `faq` rows unbounded.
    - `apps/api/src/admin/admin.controller.ts:209` loads all `adminUser` rows unbounded.
- **Note (positive contrast):** `apps/api/src/common/pagination.ts:12-17` (`parsePaging`) properly bounds `page` (`1..100_000`) and `pageSize` (`1..100`).
- **Remediation:** Clamp `limit` in `questions.controller.ts:319` (`Math.min(100, Math.max(1, ...))`), validate query objects via `new ZodPipe(schema)` using `z.coerce.number().int().min(...).max(...)`, and paginate or stream `GET /v1/me/export` and unbounded admin lists.

---

### `API-003` [P1] — Broken `pet.settings` `AppConfig` Lookup in `EnterpriseOperationsController`

- **Evidence:**
  - `apps/api/src/admin/enterprise-operations.controller.ts:563`:
    ```ts
    this.prisma.appConfig.findUnique({ where: { key: 'pet.settings' } }).catch(() => null),
    ```
  - `packages/shared/src/config.ts` defines `pet.published` (line 12) and `pet.draft` (line 13) — **`pet.settings` does NOT exist anywhere in `CONFIG_REGISTRY`** (confirmed via repo-wide search: line 563 is the only reference to `pet.settings` in `apps/` and `packages/`).
- **Impact:** `settingsRow` at line 563 always resolves to `null`, making `settingsExps` (`enterprise-operations.controller.ts:592`) dead fallback code and masking misconfiguration via `.catch(() => null)`.
- **Remediation:** Remove the dead `pet.settings` query (since lines 561–562 already read `pet.published` and `pet.draft` via `AppConfigService.get()`).

---

### `API-004` [P1] — `apps/mobile` API Client Test Suite Fails on Build (0/20 Tests Run)

- **Live Reproduction Command:** `pnpm --filter @testwise/mobile test:api`
- **Observed Output (2026-12-20):**
  ```text
  Build failed with 1 error:
  ../../node_modules/.pnpm/react-native@0.86.3_.../node_modules/react-native/index.js:27:7: ERROR: Unexpected "typeof"
  # tests 20
  # suites 3
  # pass 0
  # fail 0
  # cancelled 20
  [ELIFECYCLE] Command failed with exit code 1.
  ```
- **Root Cause:** `apps/mobile/src/lib/api.ts:9` imports `{ Platform, Share } from 'react-native'` (added for `downloadNotebookPdf` at lines 473–534). `apps/mobile/scripts/test-api-client.mjs:36-46` only stubs `expo-constants` and `/\/storage$/` in esbuild, so esbuild bundles `react-native/index.js` directly and crashes on Flow syntax (`import typeof`).
- **Impact:** Zero automated regression coverage runs for mobile token refresh coalescing, `Retry-After` handling, timeout behavior, session recovery, or non-idempotent POST non-retry guarantees.
- **Remediation:** Either add a `react-native` esbuild stub in `test-api-client.mjs` (`export const Platform = { OS: 'ios' }; export const Share = { share: async () => ({}) };`) or split `downloadNotebookPdf` into `apps/mobile/src/lib/notebookDownload.ts` so `api.ts` stays pure platform-agnostic JS/TS.

---

### `API-005` [P1] — Stale Routes in Load-Test Scripts (6/8 and 5/7 Endpoints Fail)

- **Evidence (`apps/api/scripts/load-test-auth.mjs:23-33`):**
  | Script Route | Auth Sent | Status in `apps/api/src/` |
  |---|---|---|
  | `GET /health` | No | Exists (`app.module.ts:103`) |
  | `GET /v1/tournaments` | Yes | Exists (`tournaments.controller.ts:34`) |
  | `GET /v1/tests` | Yes | **STALE / 404** (only `/v1/admin/tests` & `POST /v1/tests/:id/attempts`) |
  | `GET /v1/store/series` | Yes | Exists (`student.controller.ts:94`) |
  | `GET /v1/questions?page=1&pageSize=10` | Yes | **STALE / 404** (only `/v1/admin/questions`) |
  | `GET /v1/duels/matchmaking/queue` | Yes | **STALE / 404** (matchmaking is Socket.IO `queue:join`) |
  | `GET /v1/pet/state` | Yes | **STALE / 404** (actual routes: `/v1/pet/me`, `/v1/pet/context`) |
  | `GET /v1/notifications?page=1&pageSize=10` | Yes | **STALE / 404** (actual route: `/v1/me/notifications`) |
  | `GET /v1/users/me` | Yes | **STALE / 404** (actual route: `/v1/me`) |
- **Evidence (`apps/api/scripts/load-test-comprehensive.mjs:12-21`):**
  - Sends **no `Authorization` header** to any endpoint: `/v1/store/series` requires `UserAuthGuard` (**401**), and the 5 stale routes above return **404**. Only `/health` and `/v1/tournaments` are valid unauthenticated GET routes.
- **Note:** `apps/api/scripts/load-test.mjs` hits only `GET /health` (which also resets shared `loopDelay` — see `OBS-009`).
- **Impact:** Running the load-test scripts either fails immediately with 401/404s or gives false confidence by measuring fast 404 responses instead of real database-backed endpoints.
- **Remediation:** Update both scripts to real student routes (`/v1/home`, `/v1/catalog/exams`, `/v1/tournaments`, `/v1/store/series`, `/v1/me`, `/v1/me/notifications`, `/v1/pet/me`, `/v1/duels/leaderboard`, `/v1/notebook`), assert `< 1%` 404/401 rate, and add a CI smoke check matching load-test paths against registered routes.

---

### `API-006` [P1] — `/duels` WebSocket Gateway Has Zero Zod Validation Across 16 `@SubscribeMessage` Handlers

- **Evidence:**
  - `apps/api/src/duels/duels.gateway.ts` exposes **16** `@SubscribeMessage` handlers (`paid:subscribe_room`, `paid:unsubscribe_room`, `paid:subscribe_category`, `paid:unsubscribe_category`, `queue:join`, `queue:leave`, `queue:start_ghost`, `duel:answer`, `duel:forfeit`, `duel:state`, `rematch:request`, `rematch:decline`, `challenge:wait`, `challenge:unwait`, `challenge:join`, `challenge:cancel`) with **zero `safeParse` / `Zod` imports or `assertInputBudget()` calls** (contrast `proctoring.gateway.ts:79-80` which validates `hb` with `assertInputBudget` + `proctorHeartbeatSchema.safeParse`).
  - `duels.gateway.ts:332-364` lets any authenticated socket join arbitrary room strings `paid_room:${body.roomId}` / `paid_category:${body.categoryId}` with only `typeof === 'string'` (no length limit, regex, or membership check).
  - `duels.gateway.ts:126` and `proctoring.gateway.ts:25` both declare `cors: { origin: true }`, bypassing `CORS_ORIGINS`.
- **Impact:** Malformed payloads, oversized room IDs (Socket.IO room-map bloat), or unexpected field types can trigger unhandled rejections or unnecessary DB queries on the real-time duel engine.
- **Remediation:** Define Zod schemas in `@testwise/shared` for every `/duels` event payload, run a shared WS validation helper calling `assertInputBudget()` + `safeParse()`, bound IDs (`z.string().min(1).max(80)`), verify room authorization where private, and enforce `CORS_ORIGINS`.

---

### `API-007` [P2] — Swagger/OpenAPI Dependencies Installed but Never Mounted

- **Evidence:**
  - `apps/api/package.json:31` includes `"@nestjs/swagger": "^12.1.3"` and line 51 includes `"swagger-ui-express": "^5.0.1"`.
  - Repo-wide search of `apps/api/src/` returns **zero references** to `SwaggerModule`, `DocumentBuilder`, or `swagger`. `apps/api/src/main.ts` mounts no OpenAPI JSON or docs route.
- **Impact:** Dead runtime dependencies bloat the production image/attack surface while offering zero machine-readable API contract for Admin/Mobile type generation, contract testing, or external integrator docs.
- **Remediation:** Either wire `DocumentBuilder` + `SwaggerModule.setup()` behind non-production/admin-auth gating (and generate typed client contracts / Zod-to-OpenAPI specs in CI), or remove `@nestjs/swagger` and `swagger-ui-express` from `apps/api/package.json`.

---

### `API-008` [P2] — Four Always-403 Endpoints (Including Active Mobile Client Wrapper `cancelStakeBooking`)

- **Evidence:**
  1. `GET /v1/pet/collective-model` (`apps/api/src/pet/pet.controller.ts:130-133`) — unconditionally throws `ForbiddenException('Operational intelligence controls are restricted to administrators')`.
  2. `GET /v1/pet/psychology` (`apps/api/src/pet/pet.controller.ts:140-143`) — unconditionally throws `ForbiddenException`.
  3. `PUT /v1/pet/psychology` (`apps/api/src/pet/pet.controller.ts:145-148`) — unconditionally throws `ForbiddenException`.
  4. `POST /v1/duels/paid/rooms/:id/leave` (`apps/api/src/duels/duels.controller.ts:165-171`) — unconditionally throws `ForbiddenException('Manual cancellation is not available once a room is booked...')`.
- **Client Mismatch:** `apps/mobile/src/lib/stakeApi.ts:72-74` still exports `cancelStakeBooking(roomId)` calling `POST /v1/duels/paid/rooms/${encodeURIComponent(roomId)}/leave` (dead/guaranteed-403 client contract).
- **Remediation:** Keep the 403 stubs only if intentional security tombstones for old app builds (documenting removal target version and keeping regression tests like `pet.spec.ts:906-908`), remove `cancelStakeBooking` if cancellation is disallowed by product policy, and ensure zero active UI buttons invoke them.

---

### `API-009` [P2] — WebSocket Handshakes Omit `deletedAt` / `user.status` / Revocation Checks

- **Evidence:**
  - `apps/api/src/duels/duels.gateway.ts:281-283` queries `select: { id: true, status: true }` and checks `user.status !== 'ACTIVE'`, **omitting `deletedAt`** and `revoked:user:${id}` check (unlike `UserAuthGuard` at `auth.guards.ts:72,80`).
  - `apps/api/src/proctoring/proctoring.service.ts:321-323` (`sessionForSocket`) queries `proctorSession.findFirst({ where: { attemptId, userId, status: 'ACTIVE' } })` without checking `user.status === 'ACTIVE'` or `deletedAt: null`.
- **Impact:** A soft-deleted user (if status remained `ACTIVE` during partial update) or a suspended user holding a pre-expiry access token can connect to `/proctor` (or `/duels` for `deletedAt`).
- **Remediation:** Reuse a shared user-eligibility check (`status === 'ACTIVE' && !deletedAt` + Redis `revoked:user:` lookup) in both WebSocket auth middlewares.

---

### `API-010` [P2] — Dual-Alias Fields in Enterprise Request Schemas

- **Evidence:** `packages/shared/src/enterprise.ts` accepts overlapping alias keys for the same logical field in 6+ schemas:
  - `blockedIpCreateSchema` (`ip` vs `cidr`, lines 55–61)
  - `rateLimitRuleSchema` (`path` vs `endpoint`, `windowSeconds` vs `windowMs`, `scope` vs `keyGenerator`, lines 70–83)
  - `wafRuleSchema` (`pattern` vs `condition`, lines 85–96)
  - `runbookSchema` (`triggerConditions` vs `triggers`, lines 118–126)
  - `maintenanceWindowSchema` (`name` vs `title`, `scheduledStart` vs `startsAt`, `scheduledEnd` vs `endsAt`, `affectedServices` vs `services`, lines 128–139)
  - `alertRuleSchema` (`windowSeconds` vs `windowMinutes`, `channels` vs `notificationChannels`, `SEV1..4` vs `low..critical`, lines 141–154)
  - `dataRetentionPolicySchema` (`entityType` vs `dataType`, `archiveAfterDays`/`deleteAfterDays`, lines 191–200)
- **Impact:** Clients can accidentally send conflicting aliases in one payload, and controllers contain ad-hoc precedence code (`body.name || body.title`, `body.windowMinutes ?? Math.round(body.windowSeconds / 60)`), increasing silent contract drift.
- **Remediation:** Standardize one canonical field name per concept (keep legacy alias support only via `.preprocess()` deprecation wrappers if backward compatibility is required).

---

### `API-011` [P2] — Client Fallback Chains Mask Backend Contract Drift

- **Evidence:**
  - `apps/admin/src/lib/api.ts:573-589` (`getAnalyticsOverview`): catches `404`/`405` on `/v1/admin/enterprise/analytics/overview` and falls back to `/analytics/live` + `/analytics/sessions`.
  - `apps/admin/src/lib/api.ts:637-648` (`trainPetCollectiveModel`): catches `404`/`405` on `/v1/admin/pet/collective-model/train` and falls back to `/retrain` (both exist at `pet.controller.ts:171,177`!).
  - `apps/mobile/src/lib/api.ts:380-390` (`fetchNotebook`): catches `404` on `/v1/notebook` and falls back to `/v1/notebook/entries`.
- **Impact:** Fallback chains mask real 404/routing regressions as extra round-trips and keep duplicate endpoint aliases alive indefinitely.
- **Remediation:** Confirm canonical endpoints exist on all deployed versions, emit telemetry warnings if a fallback ever triggers, and remove redundant routes/fallbacks.

---

### `API-012` [P2] — Webhook Raw Body Fallback Re-Serializes Parsed JSON

- **Evidence:** `apps/api/src/public.controller.ts:19` — `req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}))`.
- **Impact:** Although `rawBody: true` is configured in `main.ts:40`, silently falling back to `JSON.stringify(req.body)` changes whitespace/key order (invalidating HMAC signatures) rather than failing loudly if a middleware/proxy strips `rawBody` — and makes misconfiguration harder to diagnose.
- **Remediation:** Reject with `400 Bad Request` (and log a warning) if `!req.rawBody` for signed webhook providers.

---

### `API-013` [P2] — Monitoring Dashboard & Throughput Endpoints Have Unbounded/Mismatched Queries

- **Evidence:**
  - `apps/api/src/admin/enterprise.controller.ts:48-52` (`GET /v1/admin/enterprise/monitoring/throughput`) runs `requestLog.groupBy({ by: ['path'], ... })` across up to 31 days (`windowMs` max `31 * 86400000`) with **no `take`/limit on returned path groups**.
  - `apps/api/src/admin/enterprise.controller.ts:86-90` (`GET .../dashboards`) fetches `customDashboard.findMany({ take: 100 })` and **independently** fetches `dashboardWidget.findMany({ take: 500 })` without filtering by `dashboardId: { in: ids }`; if >500 widgets exist, newer dashboards appear empty.
- **Remediation:** Bound `throughput` `groupBy` with `orderBy: { _count: { path: 'desc' } }, take: 200` (plus an exact `count()` for total RPM/RPS), and filter widgets by `{ dashboardId: { in: dashboards.map(d => d.id) } }`.

---

### `API-014` [P3] — Untyped `_body` Parameter on `PUT /v1/pet/psychology`

- **Evidence:** `apps/api/src/pet/pet.controller.ts:146` accepts `@Body() _body?: PsychologyPatchInput` without `ZodPipe`. Even though it always throws 403 (`API-008`), removing the unused `@Body()` avoids confusion during static audits.

---

### `API-015` [P3] — Unvalidated Room Scope String in `ProctoringGateway.watch`

- **Evidence:** `apps/api/src/proctoring/proctoring.gateway.ts:91-97` reads `body?.scope ?? 'all'` and joins `` `admins:t:${scope}` `` without checking `typeof scope === 'string'`, length bounds, or valid characters (admin-only handler, so low blast radius).
- **Remediation:** Validate with `z.object({ scope: z.string().regex(/^(all|practice|test:[a-zA-Z0-9_-]{1,64}|[a-zA-Z0-9_-]{1,64})$/).default('all') })`.

---

## Contract Verification Summary

| Client File | Checked Against API | Result |
|---|---|---|
| `apps/admin/src/lib/api.ts` | `admin.controller.ts`, `enterprise-analytics.controller.ts`, `pet.controller.ts` | Paths match (`/v1/admin/client-telemetry`, `/analytics/{overview,pages,elements,heatmap/:route}`, `/pet/collective-model/{train,retrain}`); redundant fallbacks noted (`API-011`). |
| `apps/admin/src/lib/question-bank.ts` | `questions.controller.ts`, `import-jobs.controller.ts`, `catalog.controller.ts`, `ai.controller.ts` | All core routes (`/v1/admin/questions/*`, `/v1/admin/import-jobs/*`, `/v1/admin/taxonomy/*`, `/v1/admin/ai/*`) match controller declarations. |
| `apps/mobile/src/lib/api.ts` | `notebook.controller.ts`, `catalog.controller.ts` | Paths match; `/v1/notebook/entries` fallback noted (`API-011`); `react-native` import breaks `test:api` (`API-004`). |
| `apps/mobile/src/lib/stakeApi.ts` | `duels.controller.ts` | Discovery/booking/reconcile match; `cancelStakeBooking` calls always-403 `POST /v1/duels/paid/rooms/:id/leave` (`API-008`). |
| `apps/api/scripts/load-test-auth.mjs` | All controllers | **6/8 authenticated endpoints stale (404)** (`API-005`). |
| `apps/api/scripts/load-test-comprehensive.mjs` | All controllers | **5 stale (404) + 1 unauthenticated (401)** (`API-005`). |
