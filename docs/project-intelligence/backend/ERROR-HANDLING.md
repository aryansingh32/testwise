# Error Handling, Validation & Failure Recovery

- **Title:** Testwise Error Handling, Input Budgets & Exception Filter Reference
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Documents how Testwise validates incoming requests, protects against structural/DoS payloads, catches and normalizes all HTTP exceptions globally (`AllExceptionsFilter`), maps PostgreSQL/Prisma and body-parser errors to standardized JSON envelopes without leaking internals, logs/audits 5xx faults under backpressure, and propagates `x-request-id` correlation headers to clients.

### Source Files Inspected

- `apps/api/src/common/all-exceptions.filter.ts` (1–129) & `all-exceptions.filter.spec.ts` (1–98)
- `apps/api/src/common/zod.pipe.ts` (1–20)
- `apps/api/src/common/input-budget.ts` (1–17) & `input-budget.spec.ts` (1–25)
- `apps/api/src/common/request-id.ts` (1–18)
- `apps/api/src/common/audit.service.ts` (1–47)
- `apps/api/src/admin/security-enforcer.middleware.ts` (1–201)
- `apps/api/src/main.ts` (1–101)
- `apps/admin/src/lib/api.ts` (64–88, 128–256)
- `apps/mobile/src/lib/api.ts` (1–351)

---

## 2. Canonical HTTP Error Envelope (`AllExceptionsFilter`)

Registered globally via `{ provide: APP_FILTER, useClass: AllExceptionsFilter }` in `apps/api/src/app.module.ts:212`. Applies solely when `host.getType() === 'http'` (non-HTTP contexts such as Socket.IO `'ws'` are rethrown cleanly at `all-exceptions.filter.ts:91`).

### Guaranteed Response Shape (`lines 108-113`)
```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": "Validation failed",
  "issues": [{ "path": "email", "message": "Invalid email" }],
  "requestId": "6f8c..."
}
```
Notice that custom `HttpException` payloads (for example `{ code: 'PROCTOR_CHECK_REQUIRED', mode: 'LIVE', features: {...} }` or `{ code: 'MAINTENANCE_ACTIVE' }`) spread directly into the JSON body alongside `statusCode`, `error`, `message`, and `requestId`. Note also `SecurityEnforcerMiddleware` writes `403`/`429`/`503` directly on `res.status(...).json(...)` before Nest pipes/filters run (with `{ code, message, reason? }` and `Retry-After` on 429/503).

---

## 3. Exception Mapping Rules (`apps/api/src/common/all-exceptions.filter.ts`)

| Source Exception | Filter Handler | HTTP Status | Headers | Response `message` | Notes / Tests |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`HttpException`** | `fromHttpException` (`55-61`) | `e.getStatus()` | Existing/custom | Preserves `res` object or string | Preserves machine `code` fields (`PROCTOR_CHECK_REQUIRED`, etc.) |
| **`Prisma P2025`** | `fromPrisma` (`25`) | `404 Not Found` | — | `'Not found'` | Record missing on `update`/`delete`/`OrThrow` |
| **`Prisma P2002`** | `fromPrisma` (`26`) | `409 Conflict` | — | `'That already exists'` | Unique constraint collision |
| **`Prisma P2003, P2014`** | `fromPrisma` (`27`) | `409 Conflict` | — | `'This change conflicts with related records'` | Foreign key or relation violation |
| **`Prisma P2034`** | `fromPrisma` (`28`) | `409 Conflict` | `Retry-After: 1` | `'Please retry: the record was changed at the same time'` | Transaction write conflict / deadlock |
| **`Prisma P1001, P1002, P1008, P1017, P2024, P2037`** | `fromPrisma` (`19, 29`) | `503 Service Unavailable` | `Retry-After: 3` | `'The service is busy, please retry shortly'` | DB unreachable, timed out, pool exhausted (`P2024`) |
| **`Prisma P2000, P2005–P2009, P2011–P2013, P2019–P2020, P2023`** | `fromPrisma` (`21, 30`) | `400 Bad Request` | — | `'Invalid value in request'` | Field length/type/nullability constraint |
| **`PrismaClientValidationError`** | `fromPrisma` (`33`) | `400 Bad Request` | — | `'Invalid request parameters'` | Malformed Prisma query args |
| **`PrismaClientInitializationError`** | `fromPrisma` (`34`) | `503 Service Unavailable` | `Retry-After: 5` | `'The service is busy, please retry shortly'` | Startup/connection init failure |
| **`PrismaClientUnknownRequestError` (Postgres 22021)** | `fromPrisma` (`36`) | `400 Bad Request` | — | `'Invalid characters in request'` | Null byte (`\0`) in UTF-8 string |
| **`PrismaClientUnknownRequestError` (Postgres 53300)** | `fromPrisma` (`37`) | `503 Service Unavailable` | `Retry-After: 3` | `'The service is busy, please retry shortly'` | Too many Postgres clients/connections |
| **`entity.too.large`** | `fromHttpLayer` (`48`) | `413 Payload Too Large` | — | `'Request body is too large'` | Express body-parser limit |
| **`entity.parse.failed`** | `fromHttpLayer` (`49`) | `400 Bad Request` | — | `'Malformed JSON body'` | Broken JSON syntax |
| **`encoding.unsupported`, `charset.unsupported`** | `fromHttpLayer` (`50`) | `415 Unsupported Media Type` | — | `'Unsupported content encoding'` | — |
| **`request.aborted`** | `fromHttpLayer` (`51`) | `400 Bad Request` | — | `'Request was aborted'` | Client closed mid-body |
| **Any other 4xx Express error** | `fromHttpLayer` (`52`) | `4xx` | — | `STATUS_TEXT[status]` | — |
| **Unhandled runtime error / unknown Prisma** | Fallback (`100`) | `500 Internal Server Error` | — | `'Internal server error'` | **Never leaks raw error/stack to client** |

---

## 4. Input Structural Budgets & Zod Validation

1. **`assertInputBudget` (`apps/api/src/common/input-budget.ts:1-17`):** Runs iteratively using an explicit stack (preventing recursion stack-overflow crashes) before any Zod validation (`ZodPipe.transform`) or `AppConfigService.parseSchema` (`app-config.service.ts:198`) and on `/proctor` Socket.IO heartbeats (`proctoring.gateway.ts:80`):
   - Default caps: `maxNodes = 20_000`, `maxArrayLength = 2_000`, `maxDepth = 32` (large bulk notification campaigns explicitly raise limits to `{ maxArrayLength: 50_000, maxNodes: 100_000 }` at `notifications.controller.ts:135,141`).
   - Any violation immediately throws `400 Bad RequestException('Input exceeds size or depth limit')` before Zod traverses massive/deep JSON payloads.
2. **`ZodPipe` (`apps/api/src/common/zod.pipe.ts:6-20`):** Normalizes Zod validation errors to `400 { message: 'Validation failed', issues: [{ path, message }] }`.

---

## 5. Logging, Redaction, Backpressure & Crash Handling

- **503 Log Throttling (`all-exceptions.filter.ts:118-125`):** When the database is saturated or unavailable (HTTP 503), logs at most **1 warning per 5,000 ms** (`lastOverloadLog`) to avoid flooding disk logs during DB outages.
- **5xx System Error Audit Backpressure (`all-exceptions.filter.ts:77-88`):** Logs `action: 'http.error'` into `AuditEvent` with **zero body/query/header/exception strings** — only `{ status, method, route, requestId, omittedRecords }`. Caps concurrent writes at `pendingRecords >= 10` (`omittedRecords` counter reports dropped error rows once capacity resumes).
- **Sensitive Audit Scrubbing (`audit.service.ts:4-12`):** `AuditService.sanitize` strips any key matching `/password|secret|token|authorization|cookie|hash|privatekey|apikey/i` and truncates strings at 500 chars / depth at 6.
- **Process Crash Handlers (`main.ts:24-32`):** Attaches `unhandledRejection` & `uncaughtException` handlers on `process`, logging stack trace and exiting (`process.exit(1)`) after 100ms timeout (`unref()`).
- **Client Integration (`apps/admin/src/lib/api.ts:64-88, 196-249` & `apps/mobile/src/lib/api.ts`):** Clients parse `requestId` from `x-request-id` / body, treat `status === 0 | 429 | 502 | 503 | 504` as `transient` (retrying `GET` and `idempotent: true` mutations up to 2 times respecting `Retry-After` capped at 5s), and avoid double-logout when `/auth/refresh` encounters a 5xx/network error.

---

## 6. Related Documents

- [BACKEND-ARCHITECTURE.md](../architecture/BACKEND-ARCHITECTURE.md)
- [AUTHENTICATION-AND-AUTHORIZATION.md](./AUTHENTICATION-AND-AUTHORIZATION.md)
- [COMPLETE-API-REFERENCE.md](./COMPLETE-API-REFERENCE.md)
- [TRANSACTIONS-AND-CONCURRENCY.md](./TRANSACTIONS-AND-CONCURRENCY.md)
