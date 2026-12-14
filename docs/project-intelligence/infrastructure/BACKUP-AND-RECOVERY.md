# Backup and Recovery

- **Investigation Date**: 2026-12-11
- **Repository Branch**: `main`
- **Commit Hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Source Files Inspected**: `deploy/oracle/backup.sh`, `deploy/oracle/docker-compose.yml`, `docs/DEPLOY-ORACLE.md`, `CLAUDE.md`.

---

## Implemented Backup Mechanism

- **PostgreSQL Nightly Dump (`deploy/oracle/backup.sh:1-9`)**:
  - Scheduled via host cron at `02:30` daily (per `CLAUDE.md:12`).
  - Executes `docker exec testwise-postgres pg_dump -U testwise --no-owner testwise | gzip -9` to atomic `.tmp` then moves to `/opt/testwise/backups/testwise-YYYY-MM-DD-HHMM.sql.gz`.
  - Automatically prunes backups older than 14 days (`find "$DIR" -name 'testwise-*.sql.gz' -mtime +14 -delete`).

## Restore Procedure (`docs/DEPLOY-ORACLE.md:32`)
- `gunzip -c /opt/testwise/backups/FILE.sql.gz | sudo docker exec -i testwise-postgres psql -U testwise testwise`
- Note: Because `backup.sh` creates logical SQL dumps without `--clean --if-exists`, restoring over an existing populated database requires dropping/recreating the schema or restoring into a fresh `testwise` DB.

## Backup & Recovery Gaps
1. **No Volume / Media Backups**: `uploads` (SHA-256 question images), `private_uploads` (proctoring evidence & exports), and `/opt/testwise/{.env, app.env, secrets/}` are NOT backed up by `backup.sh`.
2. **No Off-Site Replication**: Backups reside on the same Oracle VM block volume (`/opt/testwise/backups`); loss of the VM/disk destroys both live DB and backups.
3. **Untested Point-in-Time Recovery (PITR)**: No WAL archiving (`archive_mode`) is enabled in `deploy/oracle/docker-compose.yml`.
4. **Redis Persistence**: Redis uses `--appendonly yes` inside Docker volume `redisdata`, acceptable for ephemeral caches/rate-limits/Socket.IO state, not backed up externally.
