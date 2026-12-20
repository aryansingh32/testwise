# 17 — Observability, Logging, Metrics & Alerting Audit

**Audit Date:** 2026-12-20  
**Scope:** Structured logging, request correlation (`x-request-id`), `AllExceptionsFilter`, `requestMonitor`, `MonitoringService` (`RequestLog` flushing/retention, SLOs, error rates, business metrics), `HealthController`, `runtimeMetrics`, `AdaptiveScheduler` observability, `TelemetryService`, alert rules, fraud scans, and `PushOutbox` dead-letter handling.  
**Mode:** Read-only code audit.

---

## Executive Summary

Testwise includes thoughtful baseline primitives: `requestId` middleware validates incoming `x-request-id` headers (`apps/api/src/common/request-id.ts`), `AllExceptionsFilter` logs 5xx faults with `req.id` without leaking query strings or bodies (`apps/api/src/common/all-exceptions.filter.ts`), `StructuredLogger` emits single-line JSON in production (`apps/api/src/common/structured-logger.ts`), `MonitoringService` buffers `RequestLog` writes with a 14-day retention scheduler (`apps/api/src/admin/services/monitoring.service.ts`), and `/health` reports DB, Redis, memory, and event-loop lag (`apps/api/src/app.module.ts:94-127`).

However, **operational visibility is predominantly passive and pull-only — there is no automated alerting pipeline**: **`AlertRule` rules are never evaluated on a schedule and never notify external channels**, **no dead-letter alerting exists for `PushOutbox` terminal failures or background jobs**, **no Prometheus/OpenTelemetry/Sentry instrumentation is present**, **`RequestLog.requestId` breaks correlation with `x-request-id`**, and **`MonitoringService.flushRequestLogs()` silently drops failed or overflowed batches**.

### Finding Counts

| Severity | Count | IDs |
|---|---|---|
| **P0** (Critical) | 0 | — |
| **P1** (High) | 5 | `OBS-001` – `OBS-005` |
| **P2** (Medium) | 5 | `OBS-006` – `OBS-010` |
| **P3** (Low) | 4 | `OBS-011` – `OBS-014` |
| **Total** | **14** | |

---

## Detailed Findings

### `OBS-001` [P1] — Alert Rules Are Manual-Only & `notificationChannels` Are Never Dispatched

- **Evidence:**
  - `apps/api/src/admin/enterprise-operations.controller.ts:346-429` — `evaluateAlertRules` is exposed **solely** as an HTTP endpoint `POST /v1/admin/enterprise/incidents/alert-rules/evaluate`. Repo-wide search confirms **zero schedulers, crons, or background workers ever invoke it**.
  - `apps/api/src/admin/enterprise-operations.controller.ts:324-336,444-458` stores `notificationChannels` (Slack/email/webhook/etc.) on `AlertRule`, **but lines 390-419 only insert an `Incident` DB row and write an `AuditEvent`** — zero outbound delivery exists anywhere in the codebase.
  - Note also line 378 ignores `rule.windowMinutes` completely: it evaluates `getRealtimeMetrics()` (hardcoded 60s window at `monitoring.service.ts:1114`).
- **Impact:** Operators who configure alert rules in the Admin Incident Response UI receive **zero automated alerts or incidents** during outages, latency spikes, or error storms unless a human manually clicks "Evaluate".
- **Remediation:** Move alert evaluation into a dedicated `AlertEvaluatorService` driven by `AdaptiveScheduler` (e.g., 60s interval with Redis distributed lock), honor each rule's `windowMinutes`, and implement outbound notification dispatch (webhook/Slack/email/PagerDuty) with retry, failure logging, and escalation tests.

---

### `OBS-002` [P1] — Missing Dead-Letter Alerting for `PushOutbox` & Background Jobs

- **Evidence:**
  - `apps/api/src/notifications/push.worker.ts:183-190`:
    ```ts
    await this.prisma.pushOutbox.update({
      where: { id: job.id },
      data: attempts >= 5
        ? { status: 'FAILED', error: (e as Error).message.slice(0, 500), finishedAt: new Date() }
        : { status: 'PENDING', error: (e as Error).message.slice(0, 500), nextAttemptAt: new Date(Date.now() + 2 ** attempts * 15_000) },
    });
    ```
    After 5 failed attempts, the job enters terminal `status: 'FAILED'` silently — **no `Incident`, no admin notification, no webhook, no dead-letter queue metric, and no automated replay/alert** (only a passive count on `GET /v1/admin/notifications/status` at `notifications.controller.ts:77`).
  - `apps/api/src/common/adaptive-scheduler.ts:174-182` — When any of the 11 scheduled jobs throws (e.g., tournament lifecycle, payment expiry, attempt auto-submit, proctor offline check, request-log retention), it logs an error and increments `runtimeMetrics` in-memory `errors` counter — **no consecutive-failure threshold alert, no persisted failure record, and no external notification**.
- **Impact:** Critical background workflows (exam auto-submission, payment reconciliation, push notifications) can silently stall or drop messages without paging anyone.
- **Remediation:** Emit structured dead-letter logs + create/update an `Incident` (and page via `OBS-001` dispatcher) when a `PushOutbox` row reaches terminal `FAILED`, when `PushOutbox` age/backlog exceeds SLA, or when any `AdaptiveScheduler` job records N consecutive errors or misses its heartbeat deadline.

---

### `OBS-003` [P1] — Zero External Metrics, Distributed Tracing, or Error-Tracking Integration

- **Evidence:** `apps/api/package.json` contains **no** `prom-client`, `@opentelemetry/*`, `@sentry/*`, or Datadog/Loki/OTLP exporter dependencies. Repo-wide checks confirm no `/metrics` endpoint exists.
- **Operational Impact:** All runtime telemetry (`runtimeMetrics.snapshot()`, `GET /v1/admin/enterprise/monitoring/runtime`) lives **in-process per replica** and vanishes on container restart/crash; API crashes leave no correlated trace or error-tracking breadcrumbs; horizontal scaling (`api1`, `api2`, `worker`) has no unified time-series view of RPS, p95/p99 latency, DB pool saturation, Redis breaker state, Socket.IO room counts, or GC pauses.
- **Remediation:** Expose a protected Prometheus `/metrics` endpoint (or OTLP exporter) covering HTTP histograms (by route/method/status), active WS connections, Redis breaker status, `RequestLog` dropped counts, `PushOutbox` queue depth/DLQ count, and `AdaptiveScheduler` run/error/lag metrics; integrate Sentry (or equivalent) with `requestId` tags and PII scrubbing.

---

### `OBS-004` [P1] — `requestMonitor` Generates a New `randomUUID()` Instead of Reusing `req.id`

- **Evidence:**
  - `apps/api/src/common/request-id.ts:12-17` sets `req.id` and echoes `x-request-id` in the response header.
  - `apps/api/src/common/all-exceptions.filter.ts:104-110` logs and returns `req.id`.
  - `apps/api/src/admin/request-monitor.ts:35`:
    ```ts
    requestId: randomUUID(), method: req.method, path,
    ```
    It completely ignores `req.id` (even though `main.ts:43-44` mounts `requestId` **before** `requestMonitor`!).
- **Impact:** The `x-request-id` shown to a student or admin in an error banner **never matches** the `RequestLog.requestId` stored in PostgreSQL, breaking request-to-DB correlation during incident triage.
- **Remediation:** Change line 35 to `requestId: (req as RequestWithId).id ?? randomUUID()` and add a regression test asserting `RequestLog.requestId === res.getHeader('x-request-id')`.

---

### `OBS-005` [P1] — `RequestLog` Buffer Drops Batches on DB Failure, Overflows Silently, and Races Shutdown

- **Evidence (`apps/api/src/admin/services/monitoring.service.ts`):**
  - **Retention (verified present):** `LOG_RETENTION_DAYS = 14` (line 100) is pruned automatically via `AdaptiveScheduler` (`request-log-retention`, 6–12h interval, lines 113–123).
  - **Silent batch loss on DB error (lines 169–179):** `const batch = this.logBuffer.splice(0, 50);` removes entries *before* `createMany()`. If Postgres throws (transient restart, pool exhaustion), the `catch` block only logs a warning and returns `0` — the 50 logs are permanently discarded with no retry or counter.
  - **Silent overflow drop (lines 139–141):** When `logBuffer.length >= 500`, `this.logBuffer.shift()` drops the oldest log **with no warning log and no drop counter metric**.
  - **Shutdown flush race (lines 127–130):** `while (this.logBuffer.length > 0 && !this.flushing)` immediately exits if a flush is already in flight when `SIGTERM` runs, leaving remaining buffered logs unflushed.
  - **Concurrent burst loss:** When `logBuffer.length >= 50` and `flushing` is already `true`, `queueRequestLog` returns while logs pile up; if `pending >= 100` in `request-monitor.ts:29`, requests stop being recorded completely.
- **Remediation:** Track `droppedRequestLogs` counter (exposed in `/health`/metrics), log rate-limited warnings on buffer eviction, await any in-flight flush promise inside `onModuleDestroy()` before draining remaining items, and optionally re-queue failed batches once (bounded) when the DB recovers.

---

### `OBS-006` [P2] — `TelemetryService.runFraudScan()` Is Manual-Only & `http_auth_abuse_burst` Has Race/Anon Gaps

- **Evidence:**
  - `apps/api/src/telemetry/telemetry.service.ts:628-680` (`runFraudScan`) is invoked **only** by manual endpoint `POST /v1/admin/enterprise/security/fraud-alerts/scan` (`apps/api/src/admin/enterprise-security.controller.ts:273`). Zero scheduler runs it automatically.
  - `apps/api/src/telemetry/telemetry.service.ts:555-566`:
    ```ts
    const hits = await this.redis.incr(`sec:abuse:${params.ip}`, 300);
    if (hits === 25 && params.userId) {
    ```
    Only fires if the **exact 25th** rejected request in 5 minutes is authenticated (`params.userId` truthy). Anonymous brute-force/credential-stuffing bursts and bursts where request #25 is unauthenticated produce **zero** fraud alerts.
- **Impact:** Automated fraud detection (redemption velocity, failed payment bursts, multi-IP hopping) never fires proactively.
- **Remediation:** Schedule `runFraudScan()` via `AdaptiveScheduler` (e.g., every 10–15 min with Redis lock), trigger abuse alerts for anonymous IPs as well (or emit a `SecurityEvent` / alert without requiring `userId`), and deduplicate via Redis flag rather than `hits === 25`.

---

### `OBS-007` [P2] — No Automated Retention Job for `UserTelemetryEvent` or `VisitorSession`

- **Evidence:**
  - Repo-wide search confirms `userTelemetryEvent.deleteMany` appears **only** in the manual endpoint `POST /v1/admin/enterprise/exports/retention/run` (`apps/api/src/admin/enterprise-exports.controller.ts:469`).
  - `visitorSession.deleteMany` does **not exist anywhere** in `apps/api/src/`.
  - No `AdaptiveScheduler` runs `DataRetentionPolicy` rules automatically (`nextRun` written at `enterprise-exports.controller.ts:474` is never read by any scheduler!).
- **Impact:** High-volume click/scroll/heartbeat/HTTP session tables grow unboundedly on the production database, increasing storage costs, vacuum pressure, and backup size (plus DPDP retention risk — cross-reference `18-COMPLIANCE-AUDIT.md`).
- **Remediation:** Add an `AdaptiveScheduler` job (daily off-peak with Redis lock and chunked `DELETE ... LIMIT` batches to avoid long table locks) executing enabled `DataRetentionPolicy` rows, and add a retention rule for `VisitorSession`.

---

### `OBS-008` [P2] — `MonitoringService.getErrorRate` Always Returns Empty `topErrors` & Miscomputes Rates Above 10,000 Errors

- **Evidence (`apps/api/src/admin/services/monitoring.service.ts:313-355`):**
  - `request-monitor.ts:39` always saves `responseBody: null` (and `logRequest` / `queueRequestLog` never write `responseBody`). Yet `getErrorRate` selects `responseBody` and aggregates `topErrors` from `log.responseBody.message` (lines 328, 339–342), so `topErrors` is **always `[]`**.
  - Line 328 fetches `errorLogs` with `take: 10000`, then sets `const errorCount = errorLogs.length;` (line 331) while `totalRequests` uses an exact `count()` (line 327). During an outage with >10,000 errors in the window, `errorRate` is silently understated (and `getSLOs()` availability reads artificially healthy!).
- **Remediation:** Replace `findMany({ take: 10000 })` with SQL/Prisma `count()` for `errorCount` and `groupBy(['responseStatus'])` / `groupBy(['method', 'path'])` for breakdowns; either remove `topErrors` from the response or populate it from a sanitized, bounded error-code/exception-name column.

---

### `OBS-009` [P2] — `/health` Resets Shared `loopDelay` Histogram on Every Request

- **Evidence:** `apps/api/src/app.module.ts:90-109` — `loopDelay` is a module-singleton `monitorEventLoopDelay` histogram, and every `GET /health` request calls `loopDelay.reset()` (line 108).
- **Impact:** When Docker healthchecks, Caddy active checks, uptime monitors, and `load-test.mjs` all poll `/health`, each caller wipes the histogram for the next caller, producing noisy/zeroed lag readings and hiding real event-loop stalls.
- **Remediation:** Reset `loopDelay` on a fixed background interval (e.g., every 10s via `setInterval(...).unref()`), caching the latest `{ p50, p99, max }` snapshot for `/health` to read non-destructively.

---

### `OBS-010` [P2] — `requestMonitor` Omits Backpressure Metrics & Tags Middleware Rejections `[unmatched]`

- **Evidence (`apps/api/src/admin/request-monitor.ts:29-33`):**
  - When `pending >= 100`, `requestMonitor` returns early with only a 60s-throttled `Logger.warn` and no dropped-request counter.
  - Line 32 reads `typeof req.route?.path === 'string' ? req.route.path : '[unmatched]'`. Requests rejected early by `SecurityEnforcerMiddleware` (WAF block, IP/device block, dynamic rate limit, maintenance 503) and all 404s lack `req.route`, collapsing into a single `[unmatched]` bucket with no distinction between 404 scans and security blocks.
- **Impact:** During a WAF block burst or DDoS, `RequestLog` cannot show which paths were blocked or how many logs were shed under backpressure.
- **Remediation:** Increment a `runtimeMetrics` counter for dropped telemetry events; record a bounded, normalized path template (e.g., `/v1/<prefix>` or `req.path` truncated/sanitized for known middleware status codes like 403/429/503) alongside `unmatched` marker, avoiding high-cardinality raw paths.

---

### `OBS-011` [P3] — Dead Method `MonitoringService.getLatencyByEndpoint`

- **Evidence:** `apps/api/src/admin/services/monitoring.service.ts:278-310` defines `getLatencyByEndpoint()`, which has **zero callers** anywhere in `apps/api/src/`.
- **Remediation:** Either wire it to `GET /v1/admin/enterprise/monitoring/latency/by-endpoint` or remove it.

---

### `OBS-012` [P3] — `StructuredLogger` Disabled Outside `NODE_ENV=production` & Lacks Request Context Propagation

- **Evidence:**
  - `apps/api/src/main.ts:41` only attaches `StructuredLogger` when `process.env.NODE_ENV === 'production'`.
  - `apps/api/src/common/structured-logger.ts:7-39` ignores `LOG_LEVEL` for `log`/`warn`/`error`, and never reads an `AsyncLocalStorage` context for `requestId`, `userId`, or `adminId` — so service-layer `this.logger.warn()`/`error()` lines cannot be joined to the failing HTTP request in Loki/Docker logs.
- **Remediation:** Store `req.id` in `AsyncLocalStorage` inside `requestId` middleware and emit `requestId` automatically inside `StructuredLogger.emit()`.

---

### `OBS-013` [P3] — `getBusinessMetrics` Silently Turns DB Failures Into `0` / `[]`

- **Evidence (`apps/api/src/admin/services/monitoring.service.ts:846-847,872`):** `duelRoom.count(...).catch(() => 0)`, `redemption.count(...).catch(() => 0)`, and `ledgerEntry.groupBy(...).catch(() => [])` swallow errors silently (same pattern in `getFeatureUsageCounts` line 409 and `loadRules` in `security-enforcer.middleware.ts:85-106`).
- **Impact:** A schema mismatch or query timeout renders as "0 duels / 0 redemptions / 0 coin liability" on the executive dashboard instead of flagging degraded data.
- **Remediation:** Log errors with context and attach a `partial: true` / `warnings: [...]` field to dashboard responses instead of swallowing failures silently.

---

### `OBS-014` [P3] — Competing Metric Definitions (`runtimeMetrics` vs `getRealtimeMetrics`) & Mislabelled `activeConnections`

- **Evidence:**
  - `apps/api/src/common/runtime-metrics.ts` tracks live in-memory HTTP counts/status buckets, while `apps/api/src/admin/services/monitoring.service.ts:1113-1131` (`getRealtimeMetrics`) queries `RequestLog` in Postgres — meaning buffered/dropped/503-shed requests cause the two admin monitoring endpoints (`/monitoring/runtime` vs `/monitoring/live`) to disagree.
  - `monitoring.service.ts:1123,1130` sets `activeConnections: activeSessions`, where `activeSessions` is `visitorSession.count({ source: 'app', lastSeenAt >= 5m, endedAt: null })` — **not** HTTP keep-alive or Socket.IO connections!
  - `monitoring.service.ts:1080` labels `slo-avail-24h` as "non-4xx/5xx API responses" (counting client `400`/`401`/`404` mistakes against API **availability** SLO!).
- **Remediation:** Exclude client 4xx (except optionally 429) from availability SLO numerator (`5xx` only), rename `activeConnections` to `activeAppSessions` (and report real Socket.IO + HTTP socket counts separately), and document `/monitoring/runtime` as per-replica vs `/monitoring/live` as cluster-wide DB aggregate.

---

## Observability Capability Matrix

| Capability | Present? | Details |
|---|---|---|
| Request ID echo (`x-request-id`) | Partial | Echoed in headers & `AllExceptionsFilter`, **broken** in `RequestLog` (`OBS-004`). |
| Structured JSON logs | Partial | Prod only; no `AsyncLocalStorage` `requestId` injection (`OBS-012`). |
| Health & readiness probe | Yes | `/ping` (zero-dep) and `/health` (DB 2.5s timeout, Redis, draining=503); `loopDelay.reset()` race (`OBS-009`). |
| `RequestLog` buffering & retention | Partial | 14d retention scheduled; silent drops/no shutdown drain wait (`OBS-005`). |
| `UserTelemetryEvent` / `VisitorSession` retention | No | Manual endpoint only (`OBS-007`). |
| Alert rule evaluation & paging | No | Manual HTTP trigger only; channels never sent (`OBS-001`). |
| Dead-letter alerting (`PushOutbox` / jobs) | No | Silent terminal `FAILED` after 5 retries (`OBS-002`). |
| Prometheus / OpenTelemetry / Sentry | No | Zero external exporters installed (`OBS-003`). |
| Fraud anomaly scheduling | No | Manual HTTP trigger only (`OBS-006`). |
| SLO tracking | Partial | Counts 4xx against availability; undercounts >10k errors (`OBS-008`, `OBS-014`). |
