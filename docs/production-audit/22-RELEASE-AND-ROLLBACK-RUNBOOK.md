# 22 — Release and Rollback Runbook

**Status:** Drafted for **Oracle VM** (`161.118.171.193`, `/opt/testwise`, `https://testwise.duckdns.org`).  
**Safety Notice:** No production deployment, container restart, database write/restore, or firewall change was executed during this audit. Explicit release approval is required before running any step below. Do **not** touch `/opt/sptc-finance`.

---

## 1. Pre-Release Mandatory Checks (Local / CI)

1. Confirm all release gates in [21-PRODUCTION-READINESS.md](./21-PRODUCTION-READINESS.md) are approved (or exceptions signed off).
2. Confirm clean git working tree with intended release commit tagged (e.g., `release-YYYYMMDD`).
3. Verify CI passes:
   - `pnpm install --frozen-lockfile`
   - `pnpm build:shared && pnpm --filter @testwise/api build && pnpm --filter @testwise/admin build`
   - `pnpm -r typecheck`
   - `pnpm --filter @testwise/api test` (`67/67` suites)
   - `pnpm --filter @testwise/mobile test:api` (`20/20`)
   - `(cd apps/mobile && npx eslint src --quiet)` (`0` errors)
   - `node --test scripts/readiness/routes.test.mjs` (`2/2`)
   - `python3 -m unittest discover -s scripts/question-data -p "test_*.py"` (`5/5`)
   - `pnpm audit --prod --audit-level=high` (`0` known vulnerabilities)
   - Student bot-mention check: `rg -in "\bbots?\b|बॉट" apps/mobile/src/` returns zero matches.
4. Verify Oracle VM `/opt/testwise/app.env` contains required production environment variables **before** deploying (without printing/copying values):
   - `JWT_USER_SECRET` (>= 32 chars) and `JWT_ADMIN_SECRET` (>= 32 chars, distinct)
   - **`DEVICE_HASH_SALT` (>= 16 chars — newly enforced by `validateProductionEnvironment` in `apps/api/src/common/production-env.ts`!)**
   - `CORS_ORIGINS` (exact HTTPS origins, no wildcards/paths)
   - `REDIS_URL`, `DATABASE_URL`, `LIVEKIT_*`, `RAZORPAY_*` (if enabled), `FIREBASE_*` (if enabled)

---

## 2. Pre-Deploy Database Backup (Mandatory)

```bash
# On Oracle VM (requires explicit approval)
ssh testwise 'mkdir -p /opt/testwise/backups && TS=$(date -u +%Y%m%dT%H%M%SZ) && sudo docker exec testwise-postgres pg_dump -U testwise testwise --no-owner --no-acl | gzip -9 > /opt/testwise/backups/pre-release-$TS.sql.gz && gzip -t /opt/testwise/backups/pre-release-$TS.sql.gz && ls -lh /opt/testwise/backups/pre-release-$TS.sql.gz'
```

Confirm backup file size is non-zero and `gzip -t` exits `0`.

---

## 3. Release Procedure (Requires Explicit Approval)

1. Record previous git SHA and running Docker image IDs for instant rollback:
   ```bash
   ssh testwise 'sudo docker ps --format "{{.Names}}\t{{.Image}}\t{{.Status}}"'
   ```
2. Sync repo to VM (`deploy/oracle/vm.sh sync` — now includes `apps/mobile/assets/pet` per `OPS-001` fix):
   ```bash
   deploy/oracle/vm.sh sync
   ```
3. Run database migrations (includes `20261220100000_rule_change_append_only_delete`, which adds `BEFORE DELETE OR UPDATE` trigger on `"TournamentRuleChange"`):
   ```bash
   ssh testwise 'cd /opt/testwise && sudo docker compose --env-file .env -f src/deploy/oracle/docker-compose.yml run --rm api1 npx prisma migrate deploy'
   ```
4. Build and restart services (`api1`, `api2`, `worker`, `caddy`):
   ```bash
   deploy/oracle/vm.sh deploy
   ```
   *(Verify `OPS-001`: Dockerfile now copies `apps/mobile/assets/pet`.)*
5. Post-deploy smoke verification:
   - `curl -fsS https://testwise.duckdns.org/health` → `HTTP 200`
   - `curl -fsS https://testwise.duckdns.org/ping` → `HTTP 200 OK`
   - Confirm zero `MaxListenersExceededWarning`, `503`, or crash loops in `deploy/oracle/vm.sh logs api1`, `api2`, `worker`.
   - Confirm Admin login, Dashboard (`publishEligibleQuestions`), Wallet liability reconciliation, `/compete`, `/users`, `/settings`.
   - Confirm Student login, `/home`, `/arena`, `/store`, `/wallet`, `/mistakes`.

---

## 4. Rollback Procedure

### A. Application Rollback (Code / Container Regression)
1. Re-tag/checkout previous approved commit locally and run `deploy/oracle/vm.sh deploy` (or restore previous Docker image tags if saved).
2. Confirm `/health` and `/ping` return `200`, check logs for errors, verify critical endpoints.

### B. Database Rollback (Only If Migration Caused Data Corruption)
1. Stop app traffic (`api1`, `api2`, `worker`) while keeping `postgres` running.
2. Restore pre-release dump into a **verification DB first** (`testwise_restore_check`) and verify row counts, then swap or restore into `testwise` with explicit DBA/owner approval.
3. For `20261220100000_rule_change_append_only_delete` specifically, it is purely additive and safe to keep across app rollbacks; if ever required to revert the trigger only:
   ```sql
   DROP TRIGGER IF EXISTS rule_change_append_only ON "TournamentRuleChange";
   CREATE TRIGGER rule_change_append_only BEFORE UPDATE ON "TournamentRuleChange" FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
   ```
4. Restart `api1`, `api2`, `worker` and re-run smoke checks.

---

## 5. Verified Local Backup & Restore Drill Evidence (2026-12-20)

Executed against disposable `testwise_audit` (`127.0.0.1:5433`):
- `pg_dump --no-owner --no-acl | gzip -9`: **`1,200 ms`**, archive **`676 KB`**, `gzip -t` exit `0`.
- Full restore into `testwise_restore_check`: **`89,651 ms`** (`~89.7 s`).
- Exact row/schema match: `User=2, Question=1708, Test=61, Tournament=4, LedgerEntry=4, Wallet=2, Tables=152` on both source and restored databases.
- Disposable `testwise_restore_check` dropped cleanly after verification.
- *Note:* Production dataset size will increase dump/restore duration proportionally; schedule periodic production-volume restore drills on a separate staging DB.
