# CI/CD & Release Pipelines

- **Investigation Date**: 2026-12-11
- **Repository Branch**: `main`
- **Commit Hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Source Files Inspected**: `.github/` (absent), `deploy/oracle/vm.sh`, `deploy/oracle/Dockerfile`, `apps/api/railway.json`, `apps/mobile/eas.json`, `package.json`, `docs/DEPLOY-ORACLE.md`, `docs/PLAY-STORE-RELEASE.md`.

---

## Current CI/CD Status

| Pipeline | Status | Details |
|---|---|---|
| **GitHub Actions / Automated CI** | `NOT_IMPLEMENTED` | `.github/workflows` directory does not exist in the repository (`NO_GITHUB_WORKFLOWS`). No automated PR checks, test gates, or lint gates run on push. |
| **Backend + Admin Production Release** | `IMPLEMENTED_SOURCE_VERIFIED` (Manual CLI) | `deploy/oracle/vm.sh deploy` performs `rsync` allowlist copy to `/opt/testwise/src/` on Oracle VM + `docker compose up -d --build`, automatically running `prisma migrate deploy` before starting `api1`, `api2`, `worker`, and rebuilding `caddy` with `/srv/admin`. |
| **Alternative Railway Backend Config** | `LEGACY` / `CONFIGURED_BUT_NOT_CONSUMED` | `apps/api/railway.json` defines `RAILPACK` build/start commands (`prisma migrate deploy && pnpm --filter @testwise/api start`). Unused when deploying to Oracle VM. |
| **Mobile App Release (EAS Build / Submit)** | `IMPLEMENTED_SOURCE_VERIFIED` (Manual CLI) | `apps/mobile/eas.json` configures `development` (APK), `preview` (APK -> prod URL), and `production` (AAB -> Play production track). `apps/mobile/package.json` defines `eas-build-post-install` (`pnpm --filter @testwise/shared build`) added in commit `6b4bf8f4`. |
| **Dependency Security Auditing** | `IMPLEMENTED_SOURCE_VERIFIED` (Manual Script) | Root `package.json` exposes `pnpm audit:ci` (`pnpm audit --prod --audit-level=high`) and `pnpm-workspace.yaml` pins transitive security overrides. |

---

## Release Risk Summary
- **No automated CI test/typecheck gate**: Code can be committed/synced to Oracle VM without automated verification unless the operator runs `pnpm -r typecheck` and `pnpm --filter @testwise/api test` manually beforehand.
- **Uncommitted working tree vs `53842ab7`**: Currently 31 modified tracked files and large untracked folders (`apps/api/src/practice/`, `20261209010000_question_bank_overhaul`, etc.) exist only locally and have not been committed or deployed to Oracle VM.
- **Mobile production build guard**: `app.config.ts` prevents accidental `localhost`/HTTP production builds when `EAS_BUILD_PROFILE=production`.
