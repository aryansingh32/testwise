# Deployment Verification

- **Investigation Date**: 2026-12-11
- **Repository Branch**: `main`
- **Commit Hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status**: Dirty (uncommitted v5 question bank, practice backend, and admin pages)

---

## Verification Boundary Matrix

| Verification Domain | Local Verified Result | Repo Deployment Config | Production Oracle VM (`161.118.171.193`) |
|---|---|---|---|
| **Shared Package (`@testwise/shared`)** | `tsc -p tsconfig.json` & `--noEmit` exit `0` | Built inside `deploy/oracle/Dockerfile:25` | `UNKNOWN` (not accessed) |
| **API (`@testwise/api`)** | `tsc --noEmit` exit `0`; `53` Jest suites (`407` mocked tests) exit `0`; `prisma validate` exit `0` | Multi-stage Docker target `api`, `prisma migrate deploy` on boot | `UNKNOWN` (not accessed) |
| **Admin (`@testwise/admin`)** | `tsc --noEmit` exit `0`; headless Chrome rendered `apps/admin/dist` | Built in `Dockerfile:29`, served from Caddy `/srv/admin` (note `Dockerfile` omits `apps/mobile/assets/pet/` imported by `PetStudio.tsx`) | `UNKNOWN` (not accessed) |
| **Mobile (`@testwise/mobile`)** | `tsc --noEmit` exit `0`; `test:api` `20/20` pass; headless Chrome rendered `apps/mobile/dist` | Built via EAS (`eas.json`), APK/AAB in `builds/` (Oct 2026) | Not served by Caddy (`apps/mobile` has 0 v5 working-tree changes) |
| **PostgreSQL Schema & Migrations** | `30` migrations applied locally (`129` tables: `128` Prisma models + `_prisma_migrations`); `83,420` `Question` rows | `migrate` container executes `prisma migrate deploy` | `UNKNOWN` (not accessed) |
| **Question Bank v5 Data Sync** | `80,914` JSONL & `9,232` uploads present locally | **NOT included** in `deploy/oracle/vm.sh sync` allowlist | `UNKNOWN` (likely pre-v5 unless manually synced) |

## Safe Verification Commands (Non-Destructive)
- Schema check: `pnpm --filter @testwise/api exec prisma validate`
- Workspace typecheck: `pnpm -r typecheck`
- Mocked backend tests: `pnpm --filter @testwise/api test`
- Mobile API client tests: `pnpm --filter @testwise/mobile test:api`
- Route guard test: `node --test scripts/readiness/routes.test.mjs` (currently fails 1/2 due to `join.tsx` omitted from `STUDENT_ROUTES`)
