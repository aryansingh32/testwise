# Backend Overview

- **Title:** Testwise Backend Overview
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This overview summarizes the structure, module inventory, runtime surface area, shared infrastructure, security model, and high-level subsystem health of `apps/api/src/`. Exact implementation mechanics are broken out into the companion deep-dive documents under `docs/project-intelligence/backend/` and `docs/project-intelligence/architecture/`.

### Source Files Inspected

- `apps/api/src/main.ts` (1–101), `apps/api/src/app.module.ts` (1–220)
- All 27 controller files hosting **45 `@Controller` classes** and **461 HTTP route handlers**
- Both `@WebSocketGateway` classes (`duels.gateway.ts` 1–892, `proctoring.gateway.ts` 1–101)
- All 28 files in `apps/api/src/common/` (1–end)
- Domain core services across `auth/`, `app-config/`, `catalog/`, `cms/`, `notifications/`, `telemetry/`, `payments/`, `wallet/`, `duels/`, `proctoring/`, `ai/`, `practice/`, `tournaments/`, `attempts/`, `results/`, `referral/`, `store/`, `tests/`, `admin/services/monitoring.service.ts`

---

## 2. Backend Surface Metrics (Verified)

| Dimension | Verified Count | Notes & Breakdown |
| :--- | :--- | :--- |
| **NestJS Modules** | **13 + Root `AppModule`** | `@Global() CoreModule`, `NotificationsModule`, `DuelsModule`, `CompetitionModule`, `ProctoringModule`, `WalletModule`, `IdentityModule`, `AdminModule`, `ContentModule`, `PracticeModule`, `TournamentsModule`, `CmsModule`, `AiModule` |
| **HTTP `@Controller` Classes** | **45** | Across 27 controller source files (including `HealthController` in `app.module.ts`) |
| **HTTP Route Handlers** | **461** | `@Get`, `@Post`, `@Put`, `@Patch`, `@Delete` decorators across all 45 controllers |
| **Socket.IO Gateways** | **2** | `DuelsGateway` (`/duels`), `ProctoringGateway` (`/proctor`) |
| **Recurring `setInterval` Loops** | **12** | 9 Redis-locked jobs, 2 `worker`-only duel loops, 1 un-locked `PetService` hourly retrain (+ 1 shutdown socket sweep in `main.ts:86`) |
| **RBAC Roles / Permissions** | **9 / 36** | `SUPER_ADMIN`, `OPERATIONS`, `CONTENT`, `FINANCE`, `FRAUD`, `SUPPORT`, `SECURITY`, `INCIDENT_COMMANDER`, `DATA_OFFICER` (`packages/shared/src/permissions.ts`) |
| **Managed Runtime Config Keys** | **25** | Validated & versioned in `AppConfig` (`packages/shared/src/config.ts:10-682`; 19 public, 6 admin-only) |
| **Notification Event Templates** | **50** | Bilingual `EN`/`HI` templates (`packages/shared/src/notifications.ts:46-110`) |
| **Unit Spec Suites (`apps/api/src`)** | **53** | `*.spec.ts` files verified in `apps/api/src/` (`407/407` mocked/unit tests pass) |

---

## 3. Core Subsystem Responsibilities

| Subsystem | Location | Summary of Capabilities | Verification Tag |
| :--- | :--- | :--- | :--- |
| **Core Infrastructure** | `apps/api/src/common/` | Prisma 17 pooling, dual `ioredis` pub/sub + distributed locks, HS256 JWT + SHA-256 rotating refresh tokens, RBAC guards, Zod + structural input-budget pipe, global Prisma/HTTP error mapper, private HMAC-signed storage | `IMPLEMENTED_AND_TEST_VERIFIED` |
| **Identity & Auth** | `apps/api/src/auth/` | Email/password bcrypt-12 login with 10-fail Redis lockout, Firebase Google/Phone link & sign-in, IST minor DOB detection & immutability, onboarding + welcome coins + cycle-checked referral | `IMPLEMENTED_AND_TEST_VERIFIED` |
| **Runtime Configuration** | `apps/api/src/app-config/` | Versioned optimistic-concurrency `AppConfig` CRUD, secret field masking (`••••••••`) & hydration on write, Redis `config:changed` invalidation, preview validators | `IMPLEMENTED_AND_TEST_VERIFIED` |
| **Catalog & Taxonomy** | `apps/api/src/catalog/` | Public exam list & normalized syllabus tree; admin CRUD for exams, subjects, chapters, topics, subtopics, exam-subject links, syllabus hierarchy | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Home CMS & Merchandising** | `apps/api/src/cms/` | Personalized `/v1/home` feed (banners, event ads, live tournaments, XP/XP leaderboard, streaks, sections) + admin banner image/video uploads and section layout | `IMPLEMENTED_AND_TEST_VERIFIED` |
| **Notifications & Engagement** | `apps/api/src/notifications/`, `engagement/` | Push outbox + FCM/APNs/Expo (`PushWorker`), scheduled reminders (`NotificationScheduler` + `ReminderLog`), campaign segmentation, IST quiet hours & promo caps | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Student Commerce & Exams** | `student.controller.ts`, `store/`, `attempts/`, `tests/` | Test series marketplace, discount events, coupons, Razorpay/Mock orders, attempt lifecycle (begin, save, events, submit, auto-submit, review, mistakes) | `IMPLEMENTED_AND_TEST_VERIFIED` |
| **Wallet & Referrals** | `wallet/`, `payments/`, `referral/` | Purchased vs. earned vs. held dual-bucket ledger (`WalletTxn` + `LedgerEntry`), UPI/voucher/physical redemptions, 3-tier referral commissions, refund holds | `IMPLEMENTED_AND_TEST_VERIFIED` |
| **Tournaments & Results** | `tournaments/`, `results/` | Eligibility rules, waitlists/capacity locks, automatic lifecycle advancement, provisional/final ranking, score adjustment, verification codes | `IMPLEMENTED_AND_TEST_VERIFIED` |
| **Duels (Free & Paid)** | `duels/` | Real-time Socket.IO `/duels` 1v1 ranked matchmaking, bot personas with ELO/accuracy/paid win-rate steering, friend invite codes, paid escrow rooms | `IMPLEMENTED_AND_TEST_VERIFIED` (`API-001` multi-replica cancel gap) |
| **Proctoring & Anti-Cheat** | `proctoring/` | Play Integrity / Apple App Attest verification, preflight clearance JWT, Socket.IO `/proctor` telemetry, LiveKit WebRTC, HMAC-signed evidence, answer/collusion analysis | `IMPLEMENTED_AND_TEST_VERIFIED` |
| **Practice & Pet Companion** | `practice/`, `pet/` | Adaptive question bank practice sessions (backend ready, **unused in mobile**), Pet behavioral preferences, context, deliveries, hourly collective-learning retrain | `PARTIALLY_IMPLEMENTED` |
| **AI Generation & Student Help** | `ai/` | Coarena OpenAI/Anthropic proxy for admin question/solution/translation generation; student AI explain/hint/page-guide (BOLA-guarded; **student routes unused in mobile**) | `IMPLEMENTED_AND_TEST_VERIFIED` |
| **Enterprise Ops, Sec & BI** | `admin/`, `telemetry/` | `SecurityEnforcerMiddleware` (IP/device/WAF/maintenance/rate-limit), `RequestLog` APM, funnel/retention/heatmap telemetry, GDPR/data exports, incident runbooks & PCI checks | `IMPLEMENTED_AND_TEST_VERIFIED` |

---

## 4. Client Consumer Coverage Summary

Cross-checking all 461 backend HTTP handlers against `apps/mobile/src/` and `apps/admin/src/` reveals:
- **Student / Mobile Surface:** Active consumers exist across authentication, home, catalog, store/orders, exams/attempts, tournaments, duels & paid duels, wallet & referrals, support, notifications, proctoring, pet preferences/events, and client telemetry.
- **Unconsumed Student Subsystems (Backend-Only / Unused):**
  - All **14** endpoints of `PracticeController` (`/v1/practice/*`) have **zero callers** in `apps/mobile/src/` or `apps/admin/src/`.
  - All **3** endpoints of `StudentAiController` (`/v1/student/ai/*`) have **zero callers** in `apps/mobile/src/`.
  - **3** `PetController` routes (`GET /v1/pet/collective-model`, `GET/PUT /v1/pet/psychology`) intentionally return unconditional `403 Forbidden` (client enforces privacy locally).
  - `GET /v1/me/missions`, `GET /v1/store/series` (superseded by `/store/browse` & `/store/marketplace`), `GET /v1/store/series/:slug/reviews` (GET; mobile only POSTs reviews), and `GET /v1/results/verify/:code` (JSON variant; admin links to HTML `/verify/:code`) have zero frontend callers.
- **Admin SPA Coverage:** Almost all admin controllers are wired in `apps/admin/src/pages/*` and `apps/admin/src/lib/question-bank.ts`, with specific unconsumed utility endpoints (`GET /v1/admin/notifications/jobs`, `GET /v1/admin/ai/models`, `POST /v1/admin/ai/proctoring-summary`, `GET /v1/admin/proctor/live/status`, `POST /v1/admin/proctor/retention/run`, `POST /v1/admin/proctor/analysis/tournaments/:id`, `GET /v1/admin/wallet/transactions`, `DELETE .../monitoring/dashboards/:id`, `PATCH .../monitoring/widgets/:id`).

---

## 5. Companion Reference Documents

- [COMPLETE-API-REFERENCE.md](./COMPLETE-API-REFERENCE.md) — Endpoint-by-endpoint directory of all 461 HTTP routes
- [BACKEND-ARCHITECTURE.md](../architecture/BACKEND-ARCHITECTURE.md) — Deployment topology, module wiring, middleware pipeline
- [AUTHENTICATION-AND-AUTHORIZATION.md](./AUTHENTICATION-AND-AUTHORIZATION.md) — JWT/refresh lifecycle & RBAC matrix
- [WEBSOCKET-EVENTS.md](./WEBSOCKET-EVENTS.md) — `/duels` & `/proctor` Socket.IO protocol specs
- [BACKGROUND-WORKERS.md](./BACKGROUND-WORKERS.md) & [SCHEDULED-JOBS.md](./SCHEDULED-JOBS.md)
- [EXTERNAL-INTEGRATIONS.md](./EXTERNAL-INTEGRATIONS.md)
- [CACHING.md](./CACHING.md), [ERROR-HANDLING.md](./ERROR-HANDLING.md), [TRANSACTIONS-AND-CONCURRENCY.md](./TRANSACTIONS-AND-CONCURRENCY.md)
- [MODULES-CORE-IDENTITY-CMS-NOTIFS.md](./modules/MODULES-CORE-IDENTITY-CMS-NOTIFS.md)
