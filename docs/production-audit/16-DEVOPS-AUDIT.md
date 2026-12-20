# 16 — DevOps, Deployment, Supply Chain & Infrastructure Audit

**Audit Date:** 2026-12-20 · **Commit:** `3e8ba661` · **Production VM:** **NOT touched / NOT deployed**

---

## 1. Deployment Topology Inventory
| Target | Manifest(s) | Topology | Runtime Status |
|---|---|---|---|
| **Oracle Cloud VM (Primary)** | `deploy/oracle/{docker-compose.yml,Dockerfile,Caddyfile,livekit.yaml,backup.sh,vm.sh}` | `caddy` (host net) → `api1`/`api2` (`4001`/`4002`), `worker` (`4010`, `/socket.io/*` + duel engine + answer analysis), `livekit` (`7880` private, `7881/tcp`, `7882/udp`), `postgres:17-alpine`, `redis:7-alpine`, one-shot `migrate` | **Blocked on clean build** (`OPS-001`) |
| **Render Free API Blueprint** | `render.yaml`, `docs/DEPLOY-RENDER.md` | Single Node web service (`--max-old-space-size=384`, `healthCheckPath: /ping`, `DUELS_ENGINE_ENABLED=true`) paired with Neon + Upstash + Tigris | High risk for stateful duels (`OPS-005`) |
| **Railway (Legacy)** | `apps/api/railway.json` | Railpack build + `prisma migrate deploy` + `start`, `healthcheckPath: /health` | Alternative/legacy manifest |
| **Cloudflare Workers (Student Web)** | `apps/mobile/{wrangler.jsonc,public/_headers,scripts/patch-web-html.mjs}` | Static SPA `./dist` with immutable cache headers on `/_expo/static/*` | `patch-web-html.mjs` ignores CLI target (`OPS-009`) |
| **EAS / Mobile Native** | `apps/mobile/{eas.json,app.config.ts,app.json}` | Production AAB with HTTPS-only URL guard, `allowBackup: false`, Firebase dynamic config | Store signing & SHA-1/256 manual |
| **Local Development** | `docker-compose.yml`, `webrun.sh` | Tailscale-bound API (`4000`), Admin Vite (`5173`), Student Web (`8081`), local PG (`5433`), Redis (`6379`), LiveKit (`7880`) | Note: `.env` currently targets remote Neon (`OPS-010`) |

---

## 2. Confirmed DevOps & Infrastructure Findings

### `OPS-001` — **P0 (Critical)** — Clean Oracle Docker Build & `vm.sh sync` Missing Pet Assets Required by Admin Build
- **Files:** `deploy/oracle/Dockerfile:12-27`, `deploy/oracle/vm.sh:14-17`, `apps/admin/src/pages/PetStudio.tsx:64-67,590`
- **Root Cause:** `PetStudio.tsx` statically imports `../../../mobile/assets/pet/calibration.json`, `manifest.json`, and `import.meta.glob('../../../mobile/assets/pet/256/**/*.webp')`. Both `deploy/oracle/Dockerfile` (lines 16, 20-23) and `deploy/oracle/vm.sh` (line 16) copy only `apps/mobile/package.json`, omitting `apps/mobile/assets/pet`.
- **Impact:** Clean `docker compose up -d --build` for `caddy` (which builds `@testwise/admin`) fails immediately with unresolved module import for `calibration.json` / `manifest.json` (or ships empty animations if mocked).
- **Remediation:** Add `apps/mobile/assets/pet` to `vm.sh` `rsync` allowlist and `COPY apps/mobile/assets/pet apps/mobile/assets/pet` in `deploy/oracle/Dockerfile` (`build` stage).
- **Status:** Open (pending fix in Phase 2).

### `OPS-002` — **P1 (High)** — Zero Automated CI/CD Workflows (`.github/workflows/` Absent)
- **Files:** Repository root (no `.github/workflows/` directory exists).
- **Impact:** Linting, typechecking, Jest unit/integration tests, dependency CVE scans (`pnpm audit`), secret scans, and production build checks are not enforced automatically on PRs or commits. Confirmed regressions (`economy-safety.spec.ts`, `mobile test:api`, `expo lint` 14 errors, `unzipper` CVE) entered `HEAD` undetected.
- **Remediation:** Add `.github/workflows/ci.yml` running `pnpm -r typecheck`, `build:shared`, `admin build`, `api build`, `api test`, `mobile test:api`, `node --test scripts/readiness/routes.test.mjs`, `python3 -m unittest discover -s scripts/question-data`, `pnpm audit --prod --audit-level=high`, and secret scanning.
- **Status:** Open.

### `OPS-003` — **P1 (High)** — Backups Cover Only Local PostgreSQL Dump (No Uploads, No Off-Site Copy, No Integrity Test, No PITR)
- **Files:** `deploy/oracle/backup.sh:1-9`, `deploy/oracle/docker-compose.yml:136-138`
- **Root Cause:** `backup.sh` runs `pg_dump | gzip -9` to `/opt/testwise/backups` on the same VM disk and deletes >14 days. It does **not** run `gzip -t` integrity checks, **does not** copy backups off-site (e.g., S3/OCI Object Storage/B2), **does not** back up Docker volumes `uploads` / `private_uploads` (proctoring evidence + uploaded question images) or `/opt/testwise/secrets`, and lacks WAL archiving / PITR.
- **Impact:** VM disk loss or volume corruption causes total loss of DB + uploaded media + proctor evidence.
- **Remediation:** Add `gzip -t` verification + manifest checksum + optional S3/OCI upload hook (`BACKUP_S3_BUCKET`) + tar backup of `uploads`/`private_uploads` volumes + documented restore drill script.
- **Status:** Open.

### `OPS-004` — **P1 (High)** — High-Severity Supply Chain Vulnerability: `unzipper <= 0.12.4` (`GHSA-2756-j7rr-9464`)
- **Files:** `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `apps/api/package.json` (`exceljs@4.4.0` -> `unzipper@0.10.14`)
- **Root Cause:** `pnpm audit --prod --audit-level=high` reports 1 HIGH vulnerability: `unzipper: Zip Slip Arbitrary File Write via Sibling-Prefix Path Validation Bypass` (`<= 0.12.4`, patched `>= 0.12.5`).
- **Impact:** Supply-chain / CI gate failure and risk if any `exceljs` extraction code path touches attacker-supplied archives.
- **Remediation:** Pin/override `exceljs>unzipper` (or `unzipper`) to `>= 0.12.5` in `pnpm-workspace.yaml` only after confirming `exceljs` compatibility with `0.12.x` via spreadsheet import tests (or verify exact API compatibility and test!).
- **Status:** Open.

### `OPS-005` — **P1 (High)** — Render Blueprint Single-Instance Ephemeral Host Incompatible With Stateful In-Memory Duels & Memory Headroom
- **Files:** `render.yaml:1-49`, `apps/api/src/duels/duels.gateway.ts`
- **Root Cause:** `render.yaml` sets `plan: free` (`512 MB` RAM, auto-sleep after inactivity), `--max-old-space-size=384`, and `DUELS_ENGINE_ENABLED="true"`. Active `LiveDuel` matches, timers, and matchmaking queues live in process memory (`api.log` shows baseline idle RSS `210 MB`!).
- **Impact:** Any Render free-tier sleep, deploy, or OOM restart silently drops active matches; Chromium PDF export easily spikes past `512 MB`.
- **Remediation:** Document `render.yaml` explicitly as non-production staging/preview only, or move to always-on Oracle/paid multi-container topology with persistent duel state recovery (see `09-BUSINESS-LOGIC-AUDIT.md`).
- **Status:** Open.

### `OPS-006` — **P2 (Medium)** — Oracle Caddyfile Missing Clickjacking & CSP Security Headers on Admin SPA + Missing Container Hardening Limits
- **Files:** `deploy/oracle/Caddyfile:6-11`, `deploy/oracle/docker-compose.yml:6-142`
- **Root Cause:**
  1. `Caddyfile` serves `/srv/admin` with `HSTS`, `nosniff`, `Referrer-Policy`, `-Server`, **but omits** `X-Frame-Options "DENY"`, `Permissions-Policy`, and `Content-Security-Policy` (`frame-ancestors 'none'`).
  2. `deploy/oracle/docker-compose.yml` sets no container `mem_limit` / `cpus`, no `security_opt: ["no-new-privileges:true"]`, no `logging` rotation limits (`max-size`/`max-file` — unbounded Docker json-file logs can fill disk!).
- **Remediation:** Add security headers to `Caddyfile` and `logging`, `security_opt: ["no-new-privileges:true"]`, and memory caps to `docker-compose.yml` (Oracle VM: 4 OCPU / 24 GB).
- **Status:** Open.

### `OPS-007` — **P2 (Medium)** — Non-Minimal Production Docker Image (`build` Stage Copied Directly to `api` Runtime)
- **Files:** `deploy/oracle/Dockerfile:3-42`
- **Root Cause:** `FROM build AS api` ships `python3`, `make`, `g++`, `apps/admin` source + `node_modules`, and all TypeScript/Jest devDependencies inside the runtime API container (`chmod -R a+rX /repo`).
- **Impact:** Larger image attack surface and slower container pulls/rebuilds.
- **Remediation:** Split runtime stage keeping only required runtime libs (`openssl`, `ca-certificates`, `fonts-*`, `chromium`), compiled `dist/`, Prisma schema/migrations + generated client, and prod dependencies (`prisma` CLI in `migrate` image or separate stage).
- **Status:** Open.

### `OPS-008` — **P2 (Medium)** — `vm.sh sync` Omits `data/question-bank-v5/` and Seed Scripts Have Zero `NODE_ENV=production` Guard
- **Files:** `deploy/oracle/vm.sh:14-17`, `apps/api/prisma/seed*.ts`
- **Root Cause:** None of the 5 seed scripts guard against `NODE_ENV === 'production'`. `seed.ts` falls back to `admin@testwise.local` / `ChangeMe!2026`; `seed-stake-categories.ts` creates active QA accounts with hardcoded password and `600` **earned** coins. `vm.sh` omits `data/question-bank-v5/` (if CLI imports are run on VM).
- **Remediation:** Add explicit `NODE_ENV === 'production'` safety guards requiring `ALLOW_PRODUCTION_SEED=1` (and forbidding default passwords / QA accounts in prod). Note `data/question-bank-v5/` sync as optional CLI profile.
- **Status:** Open.

### `OPS-009` — **P2 (Medium)** — `apps/mobile/scripts/patch-web-html.mjs` Ignores Output Directory Argument
- **Files:** `apps/mobile/scripts/patch-web-html.mjs:8`
- **Root Cause:** Hardcodes `const htmlPath = resolve(mobileRoot, 'dist/index.html');`, ignoring CLI arguments like `dist-audit/index.html` or `dist-readiness/index.html`.
- **Impact:** Running `expo export --output-dir <custom>` followed by `patch-web-html.mjs` silently leaves `<custom>/index.html` unpatched (causing white pre-hydration flash and missing `theme-color` / viewport-fit metadata) while overwriting `dist/index.html`.
- **Remediation:** Accept optional `process.argv[2]` defaulting to `'dist/index.html'`.
- **Status:** Open.

### `OPS-010` — **P2 (Medium)** — Local `.env` Targets Remote Neon Database & Live Local Dev Server Reports `503`
- **Files:** `apps/api/.env` (host only checked; secrets never printed), local Docker PostgreSQL (`127.0.0.1:5433`)
- **Root Cause:** Running local `webrun.sh` picks up `apps/api/.env` pointing to remote Neon (`ep-royal-night-bivc6kof-pooler.c-5.ap-southeast-1.aws.neon.tech`), while local Docker Postgres is behind on migrations (143 tables vs 152). Observed live `http://100.116.229.117:4000/health` returning `HTTP 503` (`db: false`).
- **Remediation:** Document explicit local `.env.local` / Docker DB connection separation; never run destructive tests or seed scripts with default `.env` loaded.
- **Status:** Open (documented; do NOT overwrite user's `.env`).

### `OPS-011` — **P3 (Low)** — `DEVICE_HASH_SALT` Not Validated in `production-env.ts` & Hardcoded `node_ip` in `livekit.yaml`
- **Files:** `apps/api/src/common/production-env.ts:2-16`, `deploy/oracle/livekit.yaml:9`
- **Root Cause:** `DEVICE_HASH_SALT` falls back to `'testwise'` in `attestation.service.ts:88` and is absent from `validateProductionEnvironment()`. `livekit.yaml` hardcodes IP `161.118.171.193`.
- **Remediation:** Enforce `DEVICE_HASH_SALT` (>=16 chars) in `production-env.ts` (cross-referenced with `SEC-*`) and document `livekit.yaml` IP templating.
- **Status:** Open.

---

## 3. Verification Note
Oracle VM live state (`161.118.171.193`) was intentionally **not** modified or inspected mutatively per policy ("Ask before deploy/restarting containers/DB writes/firewall changes" and "Do not deploy to production without separate explicit release approval"). Backup/restore execution will be verified on our isolated local `testwise_audit` PostgreSQL database in Phase 15/23.
