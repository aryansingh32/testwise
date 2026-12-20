# 00 — Testwise Production Readiness Master Audit Plan

**Audit Start:** 2026-12-20 (`HEAD 3e8ba661`, branch `ux/project-wide-impeccable`)  
**Environment Policy:** All runtime, destructive, security, payment, and load testing is strictly isolated to disposable local databases (`testwise_audit` on local Docker PostgreSQL `127.0.0.1:5433`), local Redis (`127.0.0.1:6379/1`), local LiveKit (`127.0.0.1:7880`), synthetic test accounts, and sandbox/mock payment gateways. Production Oracle VM (`161.118.171.193` / `https://testwise.duckdns.org`) is **untouched** and will **not** be deployed to or mutated.

---

## 1. Non-Negotiable Audit & Execution Rules
1. Preserve all legitimate existing features; never delete features to hide bugs.
2. Preserve current Bot system in backend/admin while ensuring **zero mentions of "bot" in student-facing frontend** (`apps/mobile`).
3. Never trust client-supplied prices, balances, rewards, scores, permissions, or outcomes.
4. No mock statistics, placeholder APIs, fabricated dashboards, or weakened security/validation controls.
5. Never claim tests passed unless executed after the final edit with observed passing output.
6. Every confirmed issue gets a unique ID (`F-xxx`), severity (`P0`–`P3`), root cause, reproduction, remediation, regression test, independent verification, and evidence.

---

## 2. Phase Progression & Parallel Audit Workstreams

### Phase 0 — Project Discovery & Baseline (Completed)
- Inventoried all 4 workspace packages (`@testwise/shared`, `@testwise/api`, `@testwise/admin`, `@testwise/mobile`), 151 Prisma models, 39 migrations, 49 NestJS controllers, 2 WebSocket gateways, 11 `AdaptiveScheduler` jobs, 48 Admin routes / 36 pages, 50 Mobile route files, 34 `CONFIG_REGISTRY` keys, deployment configs, and test suites.
- Measured baseline builds, typecheck, Jest tests, `mobile test:api`, `routes.test.mjs`, and `pnpm audit --prod`.

### Phase 1 — Multi-Agent Deep Auditing (Controlled Parallel Batches)
We run specialized audit agents in parallel batches writing individual reports into `docs/production-audit/`:
- **Batch A — Frontend & Admin Page Audits + Real Browser Inspection:**
  - Student App page-by-page & component audits (`docs/production-audit/pages/frontend/`), checking live rendered routes across `320px`, `360px`/`375px`/`390px`, `768px`, `1024px`, `1280px`, `1440px`, `1920px`, WCAG 2.2 AA accessibility, Impeccable (`audit`, `critique`, `harden`, `optimize`, `polish`) & UI/UX Pro Max compliance, loading/skeleton states, error recovery, and zero bot-mention enforcement.
  - Admin Console page-by-page audits (`docs/production-audit/pages/admin/`), checking light/dark themes, RBAC visibility vs execution, form labels/accessibility, loading/error states, optimistic concurrency (`expectedVersion`), and operational completeness.
- **Batch B — Backend, API, Security & Database Audits:**
  - Architecture & Code Quality (`02-ARCHITECTURE-REVIEW.md`)
  - Backend APIs, Contracts & WebSockets (`07-BACKEND-API-AUDIT.md`, `api/`)
  - Application & Infrastructure Cybersecurity (`08-SECURITY-AUDIT.md`, OWASP ASVS L2 / API Top 10 / SAST / DAST / SCA)
  - Database Schema, Migrations, Indexes, Transactions & Backup/Restore (`11-DATABASE-AUDIT.md`)
- **Batch C — Business Modules, Finance & Content Quality Audits:**
  - Quiz Battles, Stake Duels, Test Wars / Tournaments, Exam Prep & Practice, Mistakes Notebook, Referrals/Rewards/Progression, Pet/Twi, Proctoring (`09-BUSINESS-LOGIC-AUDIT.md`, `business-modules/`)
  - Wallet, Razorpay/Manual UPI/Mock Payments, Refunds, Double-Entry Ledger & Concurrency (`10-WALLET-PAYMENTS-AUDIT.md`)
  - Question Bank v5, Import Pipelines, LaTeX/Math Rendering, Assets & Answer Isolation (`12-QUESTION-BANK-AUDIT.md`)
- **Batch D — DevOps, Observability, Compliance, Performance & Scalability:**
  - DevOps, Docker, Oracle/Render/Cloudflare/EAS (`16-DEVOPS-AUDIT.md`)
  - Logging, Monitoring, Metrics & Alerts (`17-OBSERVABILITY-AUDIT.md`)
  - Compliance, Age Gate, Privacy, Data Deletion & Configurable Policies (`18-COMPLIANCE-AUDIT.md`)
  - Performance Profiling & Bundle/Query Optimization (`13-PERFORMANCE-AUDIT.md`)
  - Load & Scalability Benchmarking (`14-LOAD-TEST-REPORT.md`)

### Phases 2–20 — Execution, Remediation & Testing
- **Isolated Disposable Live Environment:** Boot local API + Admin + Student Web backed by disposable `testwise_audit` PostgreSQL DB, Redis DB 1, and local LiveKit.
- **Remediation Order:** Fix `P0` blockers first, then `P1` high-priority defects, then `P2`/`P3` usability, visual craft, performance, and maintainability fixes, enforcing exclusive file ownership per implementing agent.
- **Testing Matrix:** Unit, integration/supertest against live Postgres/Redis, contract/OpenAPI, Playwright/CDP E2E across responsive viewports & light/dark modes, accessibility checks, security & race-condition tests, fault-injection/recovery tests, and staged load tests (`10` -> `50` -> `100` -> `250` -> `500+` concurrent users as local resources permit).

### Phase 23 — Independent Final Verification & Release Decision
- Independent verifier subagents re-run builds, typecheck, linting, tests, security scans, real-browser E2E + before/after screenshots, performance benchmarks, DB integrity, and backup/restore checks.
- Issue evidence-based `GO` or `NO-GO` decision in `21-PRODUCTION-READINESS.md` with release/rollback runbook (`22-RELEASE-AND-ROLLBACK-RUNBOOK.md`).

---

## 3. Master Deliverables Checklist (`docs/production-audit/`)
| Report | Purpose | Status |
|---|---|---|
| `00-MASTER-AUDIT-PLAN.md` | Orchestration & methodology | Created |
| `01-PROJECT-INVENTORY.md` | Full Phase 0 inventory & baseline | Created |
| `02-ARCHITECTURE-REVIEW.md` | Monorepo coupling, boundaries & patterns | Pending |
| `03-FRONTEND-AUDIT.md` | Student app functional & state audit | Pending |
| `04-ADMIN-PANEL-AUDIT.md` | Admin console functional & CRUD audit | Pending |
| `05-UI-UX-VISUAL-AUDIT.md` | Impeccable + UI/UX Pro Max visual audit | Pending |
| `06-ACCESSIBILITY-AUDIT.md` | WCAG 2.2 AA & keyboard/SR audit | Pending |
| `07-BACKEND-API-AUDIT.md` | API contracts, WebSockets & validation | Pending |
| `08-SECURITY-AUDIT.md` | OWASP ASVS L2 / API Top 10 / SAST / DAST | Pending |
| `09-BUSINESS-LOGIC-AUDIT.md` | Battles, Duels, Wars, Exams, Notebook, Pet | Pending |
| `10-WALLET-PAYMENTS-AUDIT.md` | Wallet ledger, Razorpay/UPI, invariants | Pending |
| `11-DATABASE-AUDIT.md` | Schema, FKs, indexes, locks, backup/restore | Pending |
| `12-QUESTION-BANK-AUDIT.md` | 80k+ bank validation, math, imports, leaks | Pending |
| `13-PERFORMANCE-AUDIT.md` | Bundles, CWV, DB queries, caching | Pending |
| `14-LOAD-TEST-REPORT.md` | Staged concurrency & fault tolerance | Pending |
| `15-TEST-COVERAGE-REPORT.md` | Automated test matrix & branch coverage | Pending |
| `16-DEVOPS-AUDIT.md` | Docker, Caddy, Render, Cloudflare, EAS | Pending |
| `17-OBSERVABILITY-AUDIT.md` | Logs, request IDs, telemetry & alerts | Pending |
| `18-COMPLIANCE-AUDIT.md` | Age/consent, GDPR/exports, retention | Pending |
| `19-FIX-TRACKER.md` | Consolidated finding & remediation ledger | Pending |
| `20-REGRESSION-REPORT.md` | Post-fix regression verification | Pending |
| `21-PRODUCTION-READINESS.md` | Scores, release gates & GO/NO-GO decision | Pending |
| `22-RELEASE-AND-ROLLBACK-RUNBOOK.md` | Deployment, verification & rollback steps | Pending |
| `audit-coverage-matrix.json` | Machine-readable route/API/module coverage | Pending |
| `findings.json` | Machine-readable consolidated findings | Pending |
