# Backend AI Context (`apps/api` — NestJS, Prisma 17, Redis, Socket.IO, LiveKit)

- **Scope:** `13` NestJS feature modules (`app.module.ts`), `45` HTTP `@Controller` classes (`461` route handlers), `2` Socket.IO gateways (`/duels`, `/proctor`), `12` `setInterval` background loops, `128` Prisma models / `67` enums / `30` SQL migrations.
- **Tests:** `53` Jest suites (`407/407` pass in `348.014s`) — `19` pure unit specs, `34` Prisma/provider-mocked specs, `0` Supertest live-DB HTTP integration tests.
- **Deep Docs:** [BACKEND-ARCHITECTURE.md](../architecture/BACKEND-ARCHITECTURE.md) · [COMPLETE-API-REFERENCE.md](../backend/COMPLETE-API-REFERENCE.md) · [API-CALLER-MATRIX.md](../backend/API-CALLER-MATRIX.md) · [DATABASE-OVERVIEW.md](../database/DATABASE-OVERVIEW.md)

---

## 1. Request Lifecycle, Auth, Config & Guards
- **Pipeline (`main.ts`, `app.module.ts`):** Express `{ rawBody: true }`, `trust proxy = 1`, `query parser = 'simple'`, `helmet`, `requestId` -> `requestMonitor` (buffers `RequestLog` + calls `telemetry.recordHttpActivity`) -> `SecurityEnforcerMiddleware` (maintenance, blocked IPs/devices, WAF regexes <=2500B, dynamic rate limits, `tw_vid` cookie) -> Global `ThrottlerGuard` (**`300` req / `60_000` ms** per IP, Redis-backed via `ResilientThrottlerStorage`) -> Controller Guards (`UserAuthGuard` with 5s `Map` + Redis `revoked:user:{id}` + `'user:invalidated'` pub/sub; `AdminAuthGuard` with live DB lookup + `@RequirePermission` across **36** permissions).
- **Passwords (`auth.service.ts:82,129`, `admin.controller.ts:99`):** **`bcrypt` cost `12`** with `DUMMY_HASH` timing equalization; Redis fail counters lock student after `10` fails/15m (`login-fail:{email}`) and admin after `5` fails/15m (`admin-login-fail:{email}`).
- **`AppConfigService` (`app-config.service.ts`):** Manages **25** Zod-validated keys (`19` public, `6` private). Reads cache 2s in-process -> 30s Redis -> Postgres; writes use `pg_advisory_xact_lock`, optimistic `expectedVersion`, `'••••••••'` secret hydration, `ConfigChange` history, and Redis `'config:changed'` broadcast across `api1`/`api2`/`worker`.

## 2. Database Invariants (`DB-001`..`DB-012`)
- **Triggers & CHECKs Not in `schema.prisma` (`DB-005`):** SQL migrations create **5** append-only `forbid_mutation()` triggers (`AuditEvent`, `ConfigChange`, `TournamentRuleChange`, `LedgerEntry`, `WalletTxn`), **5** `CHECK` constraints, and 1 GIN FTS index (`Question_textEn_fts_idx`). **Never run `prisma db push` against production.**
- **40+ Logical FKs (`DB-006`):** `Duel*`, `ResultEntry`, `Proctor*`, `LedgerEntry`, `Pet*`, and 22 enterprise tables omit Postgres FK constraints.
- **Unreferenced Models (`DB-001`):** `NotificationChannel`, `PaymentProvider`, `DataSubjectRequest` have `0` code references.

## 3. Critical Backend Concurrency, Scaling & Security Traps (`API-*`, `PERF-*`, `SEC-*`)
1. **Multi-Replica State Split (`API-001..003`, `CMP-010`):** Production Caddy pins `/socket.io/*` to 1 `worker` (`DUELS_ENGINE_ENABLED=true`, `ANSWER_ANALYSIS_ENABLED=true`) and load-balances HTTP to `api1`/`api2` (`false`). HTTP calls cancelling paid duel rooms (`PaidDuelsService.cancelRoom`) or banning IPs (`SecurityEnforcerMiddleware.invalidateCache`) do **not** notify peer containers via Redis pub/sub! Meanwhile `PetService`'s hourly retrain `setInterval` runs on all 3 containers without a Redis lock (`API-003`).
2. **Request Monitor Write Amplification (`PERF-001`):** Every non-`/health` response triggers `INSERT RequestLog` + `SELECT PetPreference` + `UPSERT VisitorSession`, plus `requestMonitor` runs before `tw_vid` creation (`API-006`) and logs middleware blocks as `[unmatched]` (`API-007`).
3. **Razorpay External HTTP Inside PG Lock (`SEC-010` / `PERF-002`):** `PaymentsService.createOrder` executes gateway REST calls while holding `pg_advisory_xact_lock`.
4. **Permissions & Auth Gaps (`API-004`, `API-009`, `SEC-009`):** `DuelsGateway` omits `deletedAt` and `revoked:user:*` checks; `POST /v1/admin/client-telemetry` lacks `@RequirePermission`; `AdminCmsController` reads check `TOURNAMENT_READ`.
5. **Unscheduled Enterprise Jobs (`API-005`, `DB-002`, `SEC-007/008`):** `AlertRule`, `ScheduledExport`, `DataRetentionPolicy`, `Runbook.autoExecute`, `verifyCoinIntegrity` (capped `take: 2000`), and `runFraudScan` execute only on manual admin triggers. GDPR erasure misses PII in secondary tables.
6. **Stale Load Scripts (`PERF-008`):** `load-test-auth.mjs` & `load-test-comprehensive.mjs` target nonexistent `/v1/tests`, `/v1/questions`, `/v1/pet/state`, `/v1/users/me` 404 routes.
