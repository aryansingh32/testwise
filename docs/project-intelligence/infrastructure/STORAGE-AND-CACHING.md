# Storage, Media, Caching & Observability Infrastructure

- **Investigation Date**: 2026-12-11
- **Repository Branch**: `main`
- **Commit Hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Source Files Inspected**: `deploy/oracle/docker-compose.yml`, `deploy/oracle/Caddyfile`, `deploy/oracle/backup.sh`, `apps/api/src/common/{storage.service.ts,redis.service.ts,ttl-cache.ts,resilient-throttler-storage.ts}`, `apps/api/src/app.module.ts`, `apps/api/src/admin/services/monitoring.service.ts`, `apps/api/src/admin/request-monitor.ts`.

---

## 1. Storage & Caching Infrastructure (`STORAGE-AND-CACHING`)

- **Object / File Storage**: Local disk volumes (`apps/api/uploads` public media, `apps/api/private-uploads` proctoring snapshots & GDPR/CSV exports), mounted as named Docker volumes (`uploads`, `private_uploads`) on Oracle VM (`docker-compose.yml:20-21`). No S3/GCS/R2 adapter exists (`StorageService` & `PrivateStorageService` use `node:fs`).
- **Question Assets**: Deduplicated by SHA-256 content hash under `apps/api/uploads/questions/<sha256>.<ext>` (`9,232` files currently on local disk); served statically via Express/Caddy `/uploads/*`.
- **Private Evidence & Exports**: Served strictly via signed HMAC-SHA256 URLs (`GET /v1/proctor/evidence`) or admin-authenticated export download endpoints.
- **Caching (`Redis 7 Alpine` + In-Process `TtlCache`)**:
  - Redis (`maxmemory 512mb`, `volatile-lru`, `--appendonly yes`): Used for Socket.IO Redis adapter fan-out, rate-limit counters (`ThrottlerStorageRedisService` with `ResilientThrottlerStorage` in-memory circuit-breaker fallback), distributed locks (`RedisService.withLock`), token revocation sets (`revoked:user:*`), login lockouts, and shared JSON caching.
  - Process-local `TtlCache` & in-flight deduplication: Used in `AppConfigService`, `HomeController`, and `SecurityEnforcerMiddleware` (3s local cache). Cross-instance invalidation gaps exist where Redis pub/sub is not wired (`API-002`).

---

## 2. Monitoring & Observability (`MONITORING-AND-OBSERVABILITY`)

- **Health Check (`GET /health` in `app.module.ts:92-104`)**: Checks Postgres `SELECT 1` (1.5s race timeout), Redis `PING`, `lifecycle.draining`, `duelsEngineEnabled`, and `eventLoopLagMs` (`monitorEventLoopDelay` p50/p99/max). Returns HTTP `503` when DB is unreachable or instance is draining so Caddy automatically stops routing to that replica (`Caddyfile:29-32`).
- **Request Telemetry (`requestMonitor` + `MonitoringService`)**: Samples HTTP requests into PostgreSQL `RequestLog` (batch flushed periodically) powering `ApiMonitoring.tsx` (RPM, error rates, p50/p95/p99 latency, SLOs). Known quirk: SLO availability formula counts 4xx responses (`monitoring.service.ts:911-942`), and `visitorId` reads before `SecurityEnforcerMiddleware` sets `tw_vid` (`API-006`).
- **Admin Client Diagnostics (`ClientDiagnostic`)**: Admin browser captures up to 150 session events in `sessionStorage` and flushes non-routine errors to `POST /v1/admin/client-telemetry` -> `AuditEvent`.
- **External Alerting / APM**: `AlertRule` and `Incident` models exist in PostgreSQL, but automated background alert evaluation is `NOT_IMPLEMENTED` (triggered manually via `POST /v1/admin/enterprise/incidents/alerts/evaluate`); no Prometheus, Grafana, Sentry, or Datadog exporter is installed.

---

## 3. Backup & Recovery (`BACKUP-AND-RECOVERY`)

- **Automated Database Backup (`deploy/oracle/backup.sh`)**: Cron at `02:30` runs `pg_dump -U testwise --no-owner testwise | gzip -9` into `/opt/testwise/backups/testwise-YYYY-MM-DD-HHMM.sql.gz` atomically via `.tmp`, pruning backups older than `14` days (`-mtime +14 -delete`).
- **Restore Procedure (`docs/DEPLOY-ORACLE.md:32`)**: `gunzip -c FILE.sql.gz | sudo docker exec -i testwise-postgres psql -U testwise testwise`.
- **Media / Volume Backup Gap**: `backup.sh` backs up **only PostgreSQL**, not Docker volumes `uploads` (9k+ question images), `private_uploads` (proctor snapshots), or `secrets/`. Off-site backup replication is not configured in repo scripts.

---

## 4. Deployment Verification Matrix (`DEPLOYMENT-VERIFICATION`)

| Check | Local Status | Prod Oracle VM Status |
|---|---|---|
| `prisma validate` | `PASS` (`0` errors, `30` migrations) | `UNKNOWN` (not accessed) |
| `pnpm -r typecheck` | `PASS` (`4/4` packages exit `0`) | `N/A` |
| `pnpm --filter @testwise/api test` | `PASS` (`53` suites, `407` mocked tests) | `N/A` |
| Live local API `/health` | `PASS` (`db: true`, `redis: PONG` observed prior to restart) | `UNKNOWN` (not accessed) |
| Docker Compose prod build | Not executed locally | `UNKNOWN` (not accessed) |
