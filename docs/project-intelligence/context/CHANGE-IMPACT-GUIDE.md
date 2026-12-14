# Change Impact & Safe Modification Guide

- **Title:** Pre-Change Blast-Radius, Invariants & Cross-Layer Verification Playbook
- **Investigation date:** 2026-12-11 / 2026-12-12
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Purpose:** Consult this guide **before** modifying any core Testwise subsystem to identify every coupled schema, shared package rebuild requirement, RBAC rule, cache invalidation channel, or multi-replica side effect.

---

## Mandatory Global Build Invariant

> **CRITICAL:** Downstream apps (`apps/api`, `apps/admin`, `apps/mobile`) import compiled output from `packages/shared/dist/`, NOT `packages/shared/src/`. Whenever you modify any file in `packages/shared/src/`, you **MUST** run `pnpm --filter @testwise/shared build` (`pnpm build:shared`) before running `typecheck`, Jest, Vite builds, or Expo!

---

## High-Risk Modification Matrices

### 1. Modifying Shared Schemas, Enums or Config (`packages/shared/src/*`)
- **Files Touched:** `enums.ts`, `schemas*.ts`, `types*.ts`, `content-blocks.ts`, `permissions.ts`, `config.ts`, `pet*.ts`, `proctoring.ts`, `wallet.ts`.
- **Downstream Blast Radius:**
  - `apps/api`: `ZodPipe`, `AppConfigService` (`mergeConfigDefaults`), Prisma enum equality checks, `scoring.ts`.
  - `apps/admin`: Local copies in `apps/admin/src/pages/{Import,Taxonomy,Store}.tsx` and `lib/question-bank.ts` (`ARCH-004` — must update manually alongside shared!). `Layout.tsx` `PAGE_PERMISSIONS` regex rules must match `permissions.ts`.
  - `apps/mobile`: `apps/mobile/modules/device-integrity/android/.../AndroidManifest.xml` must manually mirror `DEFAULT_BLOCKED_APPS` (`ARCH-006`). If adding student deep links, update `STUDENT_ROUTES` in `apps/mobile/src/lib/routes.ts` so `scripts/readiness/routes.test.mjs` stays valid.
- **Required Checks:** `pnpm build:shared && pnpm -r typecheck && pnpm --filter @testwise/api test`.

### 2. Modifying Question Bank, Content Rendering or Practice (`questions/`, `practice/`, `attempts/`, `tests/`, `duels/`)
- **Critical Invariants to Preserve:**
  - Never mutate/delete existing `3,294` baseline questions referenced by `199` tests / `7,815` frozen `Attempt.paper` JSONB snapshots.
  - Keep `textEn` / `textHi` / `imageUrl` / `solutionEn` fallback fields populated on DTOs until `apps/mobile` implements `QuestionContentRenderer` (or existing mobile Exam/Review/Duel screens will show blank stems!).
  - If enforcing `publishEligible` strictly in `TestsService.setStatus`, `TestEditor`, or `DuelsService.pickQuestions`, ensure sufficient `APPROVED && contentVerified && (CLEARED|OWNED)` questions exist per exam in DB first (`3,292` currently locally; `80,127` are `DRAFT`).
  - If wiring `/practice` routes in `apps/mobile`, verify `PET_PAGE_REGISTRY` (`packages/shared/src/pet-registry.ts`), `STUDENT_ROUTES` (`apps/mobile/src/lib/routes.ts`), `PetService.getContext()`, and `StudentAiController.assertQuestionAccess()` (`QB-012` currently blocks standalone `PracticeSession`s!).

### 3. Modifying Monetization, Wallet, Ledger, Webhooks or Refunds (`payments/`, `wallet/`, `store/`, `referral/`, `tournaments/`, `paid-duels/`)
- **Financial & Concurrency Invariants:**
  - Never run `prisma db push` in production: **5** PostgreSQL append-only `forbid_mutation()` triggers (`WalletTxn`, `LedgerEntry`, `AuditEvent`, `ConfigChange`, `TournamentRuleChange`) and **5** `CHECK` constraints exist only in SQL migrations (`DB-005`).
  - Every coin mutation MUST lock rows (`FOR UPDATE` or `pg_advisory_xact_lock`) inside `prisma.$transaction`, write both `WalletTxn` (exact delta = balance delta) and balanced `LedgerEntry` (`sum(debit) === sum(credit)`).
  - Do NOT hold PostgreSQL transactions open across external Razorpay HTTP calls (`SEC-010` / `PERF-002`: extract HTTP calls outside DB TX with idempotent claim state).
  - Test `webhook.spec.ts`, `economy-safety.spec.ts`, `ledger.spec.ts`, `commerce-concurrency.spec.ts`, `paid-economy.spec.ts`, `reward-consistency.spec.ts` after edits.

### 4. Modifying Duels or Proctoring WebSockets (`duels.gateway.ts`, `proctoring.gateway.ts`, `livekit`, `useProctoring*`)
- **Multi-Replica Architecture Warning (`CMP-010`, `API-001`):**
  - `DuelsGateway` stores queues, timers, and matches in **process memory** on the single `worker` container (`DUELS_ENGINE_ENABLED=true`). HTTP admin actions executing on `api1`/`api2` (`PaidDuelsService.cancelRoom`, `SecurityEnforcerMiddleware.invalidateCache`) **do not sync automatically** to `worker` without publishing over Redis pub/sub!
  - Changing socket auth or revocation must update BOTH `ProctoringGateway` and `DuelsGateway` (which currently lacks Redis `revoked:user:*` and `deletedAt` checks -> `API-004`).

### 5. Modifying Pet Companion, Telemetry or Admin Config (`pet/`, `PetProvider`, `PetStudio`, `app-config/`)
- **Couplings & Pitfalls:**
  - `PetService.getContext()` & `simulate()` currently invoke `MissionsService.forUser()` (write side-effect on GET) and `evaluateRevenueCampaigns()`.
  - `AppConfigService.getPublic()` strips 9 `SERVER_ONLY` keys under `pet.published`; exposing any of them to mobile leaks campaign/experiment rules, while hiding them keeps client `revenueOptimizer` & `ABExperiment.variants[].config` inert (`PET-004`).
  - **Docker Deployment Coupling (`DEP-01`):** `apps/admin/src/pages/PetStudio.tsx` imports image manifest/frames from `../../mobile/assets/pet/...` which `deploy/oracle/Dockerfile` and `vm.sh sync` do **NOT** copy into the Docker build context! Keep shared assets or update `Dockerfile`/`vm.sh` cleanly before deploying Admin changes.
  - Any Pet UI anchor/tutorial changes should run `scripts/pet/behavior-check.mjs`, `position-check.mjs`, and `PYTHONPATH=scripts/pet python3 -m unittest scripts/pet/test_build.py`.

### 6. Deploying or Syncing to Oracle VM (`deploy/oracle/*`)
- **Strict Operational Guardrails (`AGENTS.md`):**
  - Require explicit user confirmation before `deploy`, container restarts, DB migrations/restores, or firewall changes.
  - `deploy/oracle/vm.sh sync` excludes `data/question-bank-v5/` (`447 MB`), `uploads/` (`9,238` files), and `scripts/question-data/`. Always verify disk space (`/opt/testwise`), take a pre-deploy `/opt/testwise/src/deploy/oracle/backup.sh`, and run additive `prisma migrate deploy` before updating API replicas.
