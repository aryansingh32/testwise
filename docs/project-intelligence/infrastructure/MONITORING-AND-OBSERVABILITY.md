# Monitoring and Observability

- **Investigation Date**: 2026-12-11
- **Repository Branch**: `main`
- **Commit Hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Source Files Inspected**: `apps/api/src/app.module.ts` (`HealthController`), `apps/api/src/admin/request-monitor.ts`, `apps/api/src/admin/services/monitoring.service.ts`, `apps/api/src/admin/enterprise.controller.ts`, `apps/api/src/admin/enterprise-operations.controller.ts`, `apps/api/src/admin/admin.controller.ts`, `apps/admin/src/lib/diagnostics.ts`, `apps/admin/src/pages/ApiMonitoring.tsx`, `deploy/oracle/docker-compose.yml`.

---

## Implemented Telemetry & Health Layers

1. **Container & Load-Balancer Health (`GET /health`)**:
   - Implemented in `HealthController.health()` (`apps/api/src/app.module.ts:84-105`), exempt from rate limiting (`@SkipThrottle()`).
   - Evaluates: Postgres `SELECT 1` (1.5s race timeout), Redis `PING`, `lifecycle.draining`, `duelsEngineEnabled`, and Node `perf_hooks.monitorEventLoopDelay({ resolution: 20 })` (`p50`, `p99`, `max` ms, reset per call).
   - Returns HTTP `503` when DB fails or `lifecycle.draining` is active so Docker Compose healthchecks and Caddy `health_uri /health` immediately stop routing traffic during rolling restarts (`SHUTDOWN_DELAY_MS=3000`).
2. **HTTP Request Sampling & SLO Metrics (`requestMonitor` + `MonitoringService`)**:
   - `request-monitor.ts` attaches Express response-finish hooks capturing path, method, `responseStatus`, latency ms, IP, `visitorId` (`tw_vid`), and `userId`, buffered in memory and batch-inserted into `RequestLog`.
   - `MonitoringService` (`apps/api/src/admin/services/monitoring.service.ts`) aggregates RPM, latency percentiles, endpoint error lists, SLOs (`getSLOs()`), and live traffic windows for `ApiMonitoring.tsx`.
   - Known defect (`API-006`/`API-007`): `requestMonitor` reads `tw_vid` before `SecurityEnforcerMiddleware` sets it (`visitorId` null on first unauthenticated call), short-circuited requests record `[unmatched]`, and availability SLO treats `responseStatus >= 400` (including client 4xx) as SLO errors.
3. **Database Slow-Query Logging**:
   - Production Postgres (`deploy/oracle/docker-compose.yml:51`) sets `-c log_min_duration_statement=500` (logs queries >500 ms to container stdout).
4. **Admin Browser Diagnostics (`ClientDiagnostic`)**:
   - `apps/admin/src/lib/diagnostics.ts` buffers up to 150 redacted client diagnostics (`api_error`, `config_conflict`, `ui_error`) and posts throttled batches to `POST /v1/admin/client-telemetry` -> persisted as `AuditEvent` (`action = 'ClientDiagnostic'`).
5. **Enterprise Incidents & Alert Rules (`PARTIALLY_IMPLEMENTED`)**:
   - `AlertRule`, `Incident`, `PostMortem`, and `MaintenanceWindow` models exist; `IncidentResponse.tsx` renders them. However, **no background scheduler automatically evaluates `AlertRule` thresholds** — evaluation runs only on manual `POST /v1/admin/enterprise/incidents/alerts/evaluate`.

## Missing Observability Capabilities (`NOT_IMPLEMENTED`)
- No Prometheus `/metrics` endpoint, OpenTelemetry tracing, Sentry/Bugsnag crash reporting, Grafana dashboards, or automated PagerDuty/Slack/webhook alert dispatchers.
- No disk-space alert for `/opt/testwise/backups`, `uploads/`, or `private-uploads/`.
