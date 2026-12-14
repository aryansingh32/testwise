# Deployment Architecture

- **Investigation Date**: 2026-12-11
- **Repository Branch**: `main`
- **Commit Hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status**: Dirty (uncommitted question-bank v5 / admin / practice changes)
- **Scope**: Local development (`docker-compose.yml`, `webrun.sh`), Oracle Cloud VM production stack (`deploy/oracle/*`), Railway manifest (`apps/api/railway.json`), and Mobile build/release config (`apps/mobile/{eas.json,app.config.ts,app.json}`).

---

## Deployment Truth Distinction

| Environment Tier | Status | Evidence |
|---|---|---|
| **Local Development** | `IMPLEMENTED_AND_RUNTIME_VERIFIED` | PostgreSQL (`127.0.0.1:5433`) & Redis (`127.0.0.1:6379`) running in Docker; `30` migrations applied; `apps/api/dist` & `apps/admin/dist` & `apps/mobile/dist` present locally |
| **Repository Deployment Config (Oracle VM)** | `IMPLEMENTED_SOURCE_VERIFIED` | `deploy/oracle/{docker-compose.yml,Dockerfile,Caddyfile,livekit.yaml,vm.sh,backup.sh}` |
| **Alternative Railway Manifest** | `LEGACY` / `CONFIGURED_BUT_NOT_CONSUMED` | `apps/api/railway.json` present alongside Oracle VM config; `docs/DEPLOY-ORACLE.md` indicates Oracle VM is the active target |
| **Verified Production Runtime State (Oracle VM)** | `UNKNOWN` (Intentionally Unaccessed) | Per read-only audit rules, SSH/Docker/DB inspection on `161.118.171.193` was **not** performed; whether the Dec 9–11 uncommitted working tree is deployed is **unverified (`UNKNOWN`)** |

---

## Production Topology (Oracle Cloud VM — Source-Verified from `deploy/oracle/`)

Target host documented in `CLAUDE.md` and `docs/DEPLOY-ORACLE.md`: Oracle `VM.Standard.A1.Flex` (`4 OCPU`, `24 GB RAM`, Ubuntu 24.04 ARM, OCI Mumbai, public URL `https://testwise.duckdns.org`).

```mermaid
flowchart LR
  Internet((Students & Admins\nHTTPS / WSS)) --> Caddy[testwise-caddy\nhost network :80/:443\nTLS + Admin SPA /srv/admin]
  Caddy -->|/v1/* /health /verify/*\n/uploads/* /payment-return /join| API1[testwise-api1 :4001\nDUELS_ENGINE=false]
  Caddy -->|/v1/* ...| API2[testwise-api2 :4002\nDUELS_ENGINE=false]
  Caddy -->|/socket.io/*| Worker[testwise-worker :4010\nDUELS_ENGINE=true\nANSWER_ANALYSIS=true]
  Caddy -->|/livekit/*| LiveKit[testwise-livekit :7880\nMedia TCP 7881 / UDP 7882]
  API1 & API2 & Worker --> PG[(testwise-postgres\nPG 17 Alpine)]
  API1 & API2 & Worker --> Redis[(testwise-redis\nRedis 7 Alpine)]
  Migrate[migrate one-shot\nprisma migrate deploy] -.-> PG
```

### Container Inventory (`deploy/oracle/docker-compose.yml`)
1. **`postgres` (`postgres:17-alpine`)**: Internal network only (`shm_size: 1gb`, `max_connections=200`, `shared_buffers=2GB`, `effective_cache_size=12GB`, `log_min_duration_statement=500`, `pgdata` volume).
2. **`redis` (`redis:7-alpine`)**: Internal network only (`--appendonly yes --maxmemory 512mb --maxmemory-policy volatile-lru`, `redisdata` volume).
3. **`migrate` (one-shot)**: Runs `node_modules/.bin/prisma migrate deploy` on boot before `api1`, `api2`, `worker` start (`depends_on: migrate completed_successfully`).
4. **`api1` & `api2`**: Stateless NestJS replicas on `127.0.0.1:4001` & `4002` (`DUELS_ENGINE_ENABLED="false"`, `ANSWER_ANALYSIS_ENABLED="false"`, `SHUTDOWN_DELAY_MS="3000"`, `SHUTDOWN_TIMEOUT_MS="25000"`, Node `--max-old-space-size=2048`).
5. **`worker`**: Single stateful WebSocket/background replica on `127.0.0.1:4010` (`DUELS_ENGINE_ENABLED="true"`, `ANSWER_ANALYSIS_ENABLED="true"`).
6. **`livekit` (`livekit/livekit-server:v1.9`)**: WebRTC SFU for live proctoring (`127.0.0.1:7880` signalling behind Caddy `/livekit/*`; direct `7881/tcp` & `7882/udp` media with `node_ip: 161.118.171.193` hardcoded in `livekit.yaml:9`).
7. **`caddy` (`caddy:2-alpine`)**: `network_mode: host`, auto-HTTPS via Let's Encrypt for `{$DOMAIN}`, security headers (`Strict-Transport-Security`, `X-Content-Type-Options`, `Referrer-Policy`, `-Server`), dotfile 404 filter (allowing `/.well-known/*`), static Admin SPA baked into `/srv/admin` with `VITE_API_URL=""` (same-origin `/v1/...`).

---

## Local Development Stack (`docker-compose.yml`, `webrun.sh`)

- **Services**: `postgres:17-alpine` (`127.0.0.1:5433`), `redis:7-alpine` (`127.0.0.1:6379`), `livekit/livekit-server:v1.9` (`--dev`, `7880`, `7881`, `7882/udp`, dev key `devkey`/`secret`).
- **Launcher (`webrun.sh`)**: Starts Docker Compose + builds `@testwise/shared`, then starts Nest API (`4000`, watch or `compiled` mode), Admin Vite (`5173`), and Expo Student Web (`8081`, `EXPO_OFFLINE=1` default). Supports `TESTWISE_NETWORK=1` for LAN/Tailscale binding.

---

## Mobile Builds (`apps/mobile/`)

- **Profiles (`apps/mobile/eas.json`)**:
  - `development`: Dev client APK, `EXPO_PUBLIC_API_URL=http://10.0.2.2:4000`.
  - `preview`: Internal APK, `EXPO_PUBLIC_API_URL=https://testwise.duckdns.org`.
  - `production`: Play Store AAB (`autoIncrement: true`), `EXPO_PUBLIC_API_URL=https://testwise.duckdns.org`.
- **Production Safety Guard (`apps/mobile/app.config.ts:33-35`)**: Refuses `EAS_BUILD_PROFILE=production` if `EXPO_PUBLIC_API_URL` is non-HTTPS or points to `localhost`, `127.0.0.1`, `10.0.2.2`, or `example.com`.
- **Android Build (`apps/mobile/android/app/build.gradle:112-116`)**: Local Gradle `buildTypes.release` uses `signingConfigs.debug` (EAS manages cloud release signing separately).
- **Prebuilt Artifacts in Repo**: `builds/testwise-test.apk` (`131 MiB`, Oct 11) and `builds/testwise-release-v2.aab` (`146 MiB`, Oct 18).

---

## Critical Operational Observations

1. **Question Bank v5 Assets Not Synced by `vm.sh sync` (`deploy/oracle/vm.sh:14-17`)**: `vm.sh sync` syncs `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `packages/shared`, `apps/api`, `apps/admin`, `apps/mobile/package.json`, and `deploy/oracle` — excluding `uploads/`, `data/question-bank-v5/` (`447 MB`), and `scripts/question-data/`. Importing the 80k v5 bank on production requires explicit data/uploads transfer outside `vm.sh sync`.
2. **Same-Origin Admin vs Mobile Separation**: Caddy serves the Admin SPA at `https://testwise.duckdns.org/` (`Dockerfile:29,45`), while the Student Web bundle (`apps/mobile/dist`) has no Caddy/Nginx static deployment route in `deploy/oracle/Caddyfile`.
3. **Hardcoded LiveKit Node IP (`deploy/oracle/livekit.yaml:9`)**: `node_ip: 161.118.171.193` is hardcoded in YAML.
4. **Dual App-Instance Gaps (`API-001`..`API-003`)**: Because `api1`/`api2` run separately from `worker`, in-memory state (e.g., `PaidDuelsService.roomCancelledListeners`, `SecurityEnforcerMiddleware` 3s local cache invalidation, un-locked `PetService.retrainTimer`) exhibits cross-container consistency gaps.

---

## Related Documents
- [ENVIRONMENT-CONFIGURATION.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/infrastructure/ENVIRONMENT-CONFIGURATION.md)
- [CI-CD.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/infrastructure/CI-CD.md)
- [STORAGE-AND-CACHING.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/infrastructure/STORAGE-AND-CACHING.md)
- [MONITORING-AND-OBSERVABILITY.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/infrastructure/MONITORING-AND-OBSERVABILITY.md)
- [BACKUP-AND-RECOVERY.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/infrastructure/BACKUP-AND-RECOVERY.md)
- [DEPLOYMENT-VERIFICATION.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/infrastructure/DEPLOYMENT-VERIFICATION.md)
