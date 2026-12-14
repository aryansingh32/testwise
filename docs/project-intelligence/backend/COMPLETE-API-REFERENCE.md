# Complete HTTP API Reference

- **Title:** Testwise Complete HTTP API Reference (45 Controllers, 461 Endpoints)
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document is the exhaustive HTTP endpoint directory for the Testwise backend (`apps/api/src/`). Every `@Controller` class and `@Get` / `@Post` / `@Put` / `@Patch` / `@Delete` route decorator across the entire backend was read directly from source, mapped to its global and controller-level middleware, guards, permissions, `ZodPipe` schema / Multer file upload interceptors, custom `@Throttle` overrides, `@HttpCode` status codes, query/path parameters, and cross-referenced against callers in `apps/mobile/src/` and `apps/admin/src/`.

WebSocket / Socket.IO namespaces (`/duels` and `/proctor`) are documented separately in [WEBSOCKET-EVENTS.md](./WEBSOCKET-EVENTS.md).

### Source Files Inspected

- **Global Bootstrap, Pipeline & Shared Plumbing:**
  - `apps/api/src/main.ts` (1–101), `apps/api/src/app.module.ts` (1–220)
  - `apps/api/src/common/auth.guards.ts` (1–134), `apps/api/src/common/zod.pipe.ts` (1–20), `apps/api/src/common/input-budget.ts` (1–17), `apps/api/src/common/all-exceptions.filter.ts` (1–129), `apps/api/src/common/resilient-throttler-storage.ts` (1–32)
  - `apps/api/src/admin/security-enforcer.middleware.ts` (1–201), `apps/api/src/admin/request-monitor.ts` (1–50)
- **All 27 Controller Source Files (8,865 total lines read 1–end):**
  1. `apps/api/src/app.module.ts` (220 lines) — `HealthController`
  2. `apps/api/src/public.controller.ts` (85 lines) — `PublicController`
  3. `apps/api/src/student.controller.ts` (425 lines) — `StudentController`, `SupportController`
  4. `apps/api/src/auth/auth.controller.ts` (76 lines) — `AuthController`, `MeController`
  5. `apps/api/src/app-config/app-config.controller.ts` (52 lines) — `PublicConfigController`, `AdminConfigController`
  6. `apps/api/src/catalog/catalog.controller.ts` (858 lines) — `CatalogController`, `AdminTaxonomyController`
  7. `apps/api/src/cms/cms.controller.ts` (304 lines) — `HomeController`, `AdminCmsController`
  8. `apps/api/src/notifications/notifications.controller.ts` (192 lines) — `MeNotificationsController`, `AdminNotificationsController`
  9. `apps/api/src/telemetry/telemetry.controller.ts` (49 lines) — `TelemetryController`
  10. `apps/api/src/admin/admin.controller.ts` (511 lines) — `AdminAuthController`, `AdminController`
  11. `apps/api/src/admin/admin-ops.controller.ts` (500 lines) — `AdminTestsController`, `AdminStoreController`, `AdminFinanceController`, `AdminResultsController`, `AdminSupportController`
  12. `apps/api/src/admin/enterprise.controller.ts` (215 lines) — `EnterpriseMonitoringController`
  13. `apps/api/src/admin/enterprise-analytics.controller.ts` (746 lines) — `EnterpriseAnalyticsController`
  14. `apps/api/src/admin/enterprise-exports.controller.ts` (465 lines) — `EnterpriseExportsController`
  15. `apps/api/src/admin/enterprise-operations.controller.ts` (901 lines) — `EnterpriseOperationsController`
  16. `apps/api/src/admin/enterprise-payments.controller.ts` (274 lines) — `EnterprisePaymentsController`
  17. `apps/api/src/admin/enterprise-security.controller.ts` (503 lines) — `EnterpriseSecurityController`
  18. `apps/api/src/ai/ai.controller.ts` (447 lines) — `AdminAiController`, `StudentAiController`
  19. `apps/api/src/duels/duels.controller.ts` (163 lines) — `DuelsController`, `AdminDuelsController`, `AdminPaidDuelsController`
  20. `apps/api/src/pet/pet.controller.ts` (255 lines) — `PetController`, `AdminPetController`
  21. `apps/api/src/practice/practice.controller.ts` (204 lines) — `PracticeController`
  22. `apps/api/src/proctoring/proctoring.controller.ts` (280 lines) — `ProctorController`, `AdminProctorController`
  23. `apps/api/src/questions/questions.controller.ts` (528 lines) — `AdminQuestionsController`
  24. `apps/api/src/questions/import-jobs.controller.ts` (192 lines) — `ImportJobsController`
  25. `apps/api/src/referral/referral.controller.ts` (37 lines) — `ReferralController`
  26. `apps/api/src/tournaments/tournaments.controller.ts` (76 lines) — `TournamentsController`, `AdminTournamentsController`
  27. `apps/api/src/wallet/wallet.controller.ts` (307 lines) — `WalletController`, `AdminWalletController`
- **Client Call Sites Audited:** `apps/mobile/src/` (all routes, components, `lib/`) and `apps/admin/src/` (all pages, components, `lib/`)

---

## 2. Global HTTP Pipeline, Limits & Summary Metrics

### Global Request Pipeline (`main.ts`, `app.module.ts`)
1. **Ingress Proxy (`deploy/oracle/Caddyfile:1-63`):** Terminates TLS on `{$DOMAIN}`, applies `zstd`/`gzip`, security headers (`HSTS`, `X-Content-Type-Options`, `Referrer-Policy`, `-Server`), `least_conn` load-balances `/v1/*`, `/health`, `/payment-return`, `/join`, `/verify/*`, and `/uploads/*` across `127.0.0.1:4001` & `127.0.0.1:4002`, and pins `/socket.io/*` to `127.0.0.1:4010` (`worker`).
2. **Trust Proxy & Body Parsers (`main.ts:35-40`):** `trust proxy = 1`; `query parser = 'simple'`; `NestFactory.create(..., { rawBody: true })` (uses standard Express JSON/urlencoded body parsers).
3. **Middleware Chain (`main.ts:39-49`, `app.module.ts:217-219`):**
   - `helmet` (`crossOriginResourcePolicy: 'cross-origin'`, HSTS in prod)
   - `requestId` (`x-request-id` UUID)
   - `requestMonitor` (`apps/api/src/admin/request-monitor.ts`) — buffers `RequestLog` APM telemetry; **note `API-006`/`API-007`:** runs before `SecurityEnforcerMiddleware`, so newly minted `tw_vid` cookies aren't on `req.headers` yet and blocked paths log `[unmatched]`.
   - `SecurityEnforcerMiddleware` (`apps/api/src/admin/security-enforcer.middleware.ts:55-199`) — checks maintenance mode (exempting `/health`, `/v1/admin/*`, `/v1/auth/login`), IP blocks, device blocks, WAF rules, dynamic rate-limit rules, and mints `tw_vid` cookie.
4. **Global Guards (`app.module.ts:190-214`):** Global `ThrottlerGuard` (`300` requests per `60_000` ms per IP/key via `ResilientThrottlerStorage` in `apps/api/src/common/resilient-throttler-storage.ts`, unless overridden per-route with `@Throttle` or `@SkipThrottle()`). Endpoint-level `UserAuthGuard` (`Authorization: Bearer <userJwt>`) and `AdminAuthGuard` (`Authorization: Bearer <adminJwt>` + `@RequirePermission(...)`) execute after global throttler.
5. **Input Validation & Exception Mapping (`main.ts:46-66`):**
   - Per-parameter/handler `ZodPipe` calls `assertInputBudget` (`maxDepth: 8`, `maxKeys: 1500`, `maxArray: 500`, `maxStringBytes: 200_000`) then `schema.safeParse()`.
   - Global `AllExceptionsFilter` normalizes NestJS `HttpException`, body-parser errors (`400`/`413`), and Prisma `P2002` (`409`), `P2025` (`404`), `P2003` (`400`), `P2028`/`P2034` (`503`) into `{ code, message, requestId, details? }`.
   - Note: No Swagger/OpenAPI module is mounted in `apps/api/src/`.

### Controller & Endpoint Inventory Summary

| File | Controllers | Endpoints | Primary Guard / Audience |
| :--- | :--- | :--- | :--- |
| `app.module.ts` | `HealthController` | 1 | Public (`@SkipThrottle()`) |
| `public.controller.ts` | `PublicController` | 5 | Public / Razorpay Webhook |
| `auth/auth.controller.ts` | `AuthController`, `MeController` | 8 | Public (5) + `UserAuthGuard` (3) |
| `app-config/app-config.controller.ts` | `PublicConfigController`, `AdminConfigController` | 6 | Public (1) + `AdminAuthGuard` (5) |
| `catalog/catalog.controller.ts` | `CatalogController`, `AdminTaxonomyController` | 29 | Public (2) + `AdminAuthGuard` (27) |
| `cms/cms.controller.ts` | `HomeController`, `AdminCmsController` | 9 | `UserAuthGuard` (1) + `AdminAuthGuard` (8) |
| `notifications/notifications.controller.ts` | `MeNotificationsController`, `AdminNotificationsController` | 16 | `UserAuthGuard` (5) + `AdminAuthGuard` (11) |
| `pet/pet.controller.ts` | `PetController`, `AdminPetController` | 17 | `UserAuthGuard` (10) + `AdminAuthGuard` (7) |
| `telemetry/telemetry.controller.ts` | `TelemetryController` | 1 | Optional Bearer + Public Telemetry |
| `student.controller.ts` | `StudentController`, `SupportController` | 43 | Public (1: `/support/faqs`) + `UserAuthGuard` (42) |
| `practice/practice.controller.ts` | `PracticeController` | 14 | `UserAuthGuard` (14) |
| `tournaments/tournaments.controller.ts` | `TournamentsController`, `AdminTournamentsController` | 9 | Public (2) + `AdminAuthGuard` (7) |
| `duels/duels.controller.ts` | `DuelsController`, `AdminDuelsController`, `AdminPaidDuelsController` | 21 | `UserAuthGuard` (7) + `AdminAuthGuard` (14) |
| `proctoring/proctoring.controller.ts` | `ProctorController`, `AdminProctorController` | 29 | `UserAuthGuard` (7) + Signed URL (1) + `AdminAuthGuard` (21) |
| `wallet/wallet.controller.ts` | `WalletController`, `AdminWalletController` | 27 | `UserAuthGuard` (8) + `AdminAuthGuard` (19) |
| `referral/referral.controller.ts` | `ReferralController` | 3 | `UserAuthGuard` (2) + `AdminAuthGuard` (1) |
| `ai/ai.controller.ts` | `AdminAiController`, `StudentAiController` | 13 | `AdminAuthGuard` (10) + `UserAuthGuard` (3) |
| `questions/questions.controller.ts` | `AdminQuestionsController` | 31 | `AdminAuthGuard` (31) |
| `questions/import-jobs.controller.ts` | `ImportJobsController` | 12 | `AdminAuthGuard` (12) |
| `admin/admin.controller.ts` | `AdminAuthController`, `AdminController` | 13 | Public Admin Auth (3) + `AdminAuthGuard` (10) |
| `admin/admin-ops.controller.ts` | `AdminTestsController`, `AdminStoreController`, `AdminFinanceController`, `AdminResultsController`, `AdminSupportController` | 53 | `AdminAuthGuard` (53) |
| `admin/enterprise.controller.ts` | `EnterpriseMonitoringController` | 14 | `AdminAuthGuard` (14) |
| `admin/enterprise-analytics.controller.ts` | `EnterpriseAnalyticsController` | 15 | `AdminAuthGuard` (15) |
| `admin/enterprise-exports.controller.ts` | `EnterpriseExportsController` | 17 | `AdminAuthGuard` (17) |
| `admin/enterprise-operations.controller.ts` | `EnterpriseOperationsController` | 22 | `AdminAuthGuard` (22) |
| `admin/enterprise-payments.controller.ts` | `EnterprisePaymentsController` | 11 | `AdminAuthGuard` (11) |
| `admin/enterprise-security.controller.ts` | `EnterpriseSecurityController` | 22 | `AdminAuthGuard` (22) |
| **TOTAL (27 files)** | **45 Controllers** | **461 Routes** | **419 active UI + 1 wrapper-only + 20 unused student + 14 unused admin + 3 403-disabled + 4 infra/external** |

---

## 3. Unconsumed, Disabled & Non-SPA Endpoints Audit

### 3.1 Student Endpoints with Zero Frontend Callers (`BACKEND_ONLY` — 20 Endpoints)
1. **All 14 `PracticeController` routes (`/v1/practice/*`):** `browse`, `for-you`, `questions`, `library`, `POST/DELETE bookmarks/:questionId`, `questions/:questionId/report`, `questions/:id/related`, `exams/:examId/intelligence`, `POST/GET sessions`, `hint`, `answer`, `complete`. Fully implemented in backend (`practice/`), zero callers in `apps/mobile/src/`.
2. **All 3 `StudentAiController` routes (`/v1/student/ai/*`):** `POST /v1/student/ai/explain/:questionId`, `POST /v1/student/ai/hint/:questionId`, `POST /v1/student/ai/page-guide`. Fully implemented + BOLA-guarded (`ai.controller.ts:391-447`), zero callers in `apps/mobile/src/`.
3. **`GET /v1/me/missions`** (`student.controller.ts:279`): Returns `EngagementService.missions(userId)`, unused by mobile.
4. **`GET /v1/store/series`** (`student.controller.ts:91`): Superseded in mobile by `/v1/store/marketplace` and `/v1/store/browse`.
5. **`GET /v1/store/series/:slug/reviews`** (`student.controller.ts:113`): Mobile reads reviews embedded in `GET /v1/store/series/:slug` and only calls `POST /v1/store/series/:slug/reviews`.

### 3.2 Intentionally Disabled Endpoints (`IMPLEMENTED_BUT_DISABLED` — 3 Endpoints)
- `GET /v1/pet/collective-model` (`pet.controller.ts:130`), `GET /v1/pet/psychology` (`140`), `PUT /v1/pet/psychology` (`145`) throw unconditional `ForbiddenException` (`403`) on student access; mobile `collectiveLearning.ts:205` and `psychologyProfiler.ts:744` explicitly avoid calling them to preserve device-local privacy.

### 3.3 Admin Endpoints Without Active UI Page Callers (14 Zero-Caller + 1 Wrapper-Only)
- **Zero callers anywhere in `apps/admin/src/` (14 endpoints):**
  1. `GET /v1/admin/auth/me` (`admin.controller.ts:126`)
  2. `GET /v1/admin/taxonomy/topics` (`catalog.controller.ts:593`) — `admin/lib/question-bank.ts` omits topics lookup and uses `/v1/admin/taxonomy/tree`
  3. `DELETE /v1/admin/enterprise/monitoring/dashboards/:id` (`enterprise.controller.ts:126`)
  4. `GET /v1/admin/enterprise/monitoring/widgets` (`enterprise.controller.ts:143`)
  5. `PATCH /v1/admin/enterprise/monitoring/widgets/:id` (`enterprise.controller.ts:175`)
  6. `PATCH /v1/admin/enterprise/incidents/runbooks/:id` (`enterprise-operations.controller.ts:192`)
  7. `GET /v1/admin/ai/models` (`ai.controller.ts:125`)
  8. `POST /v1/admin/ai/proctoring-summary` (`ai.controller.ts:193`)
  9. `GET /v1/admin/notifications/jobs` (`notifications.controller.ts:183`)
  10. `POST /v1/admin/proctor/analysis/tournaments/:tournamentId` (`proctoring.controller.ts:198`)
  11. `GET /v1/admin/proctor/live/status` (`proctoring.controller.ts:268`)
  12. `POST /v1/admin/proctor/retention/run` (`proctoring.controller.ts:274`)
  13. `DELETE /v1/admin/wallet/packs/:id` (`wallet.controller.ts:153`)
  14. `GET /v1/admin/wallet/transactions` (`wallet.controller.ts:296`)
- **API-wrapper defined, unreferenced by UI pages (1 endpoint):**
  - `GET /v1/admin/questions/passages/:passageId` (`questions.controller.ts:333`) — exposed as `questionBankApi.getPassage` (`apps/admin/src/lib/question-bank.ts:927`), not called by any page.

### 3.4 Non-SPA / Infrastructure / Programmatic Endpoints (4 Endpoints)
- `GET /health` (`app.module.ts:92`) — Caddy container healthcheck (`deploy/oracle/Caddyfile:25`)
- `POST /v1/payments/webhooks/:provider` (`public.controller.ts:16`) — Razorpay / Mock server-to-server webhook
- `GET /v1/proctor/evidence` (`proctoring.controller.ts:110`) — HMAC-signed image/audio stream consumed by browser `<img src>` / `<audio src>`
- `GET /v1/results/verify/:code` (`public.controller.ts:56`) — Programmatic JSON verification endpoint (`admin/pages/Results.tsx:149` links to HTML `GET /verify/:code`)

### 3.5 Client-to-Server Mismatches & RBAC Observations
- **Zero broken client paths:** Every `api()`, `fetch()`, `post()`, and `upload()` call in `apps/mobile/src/` and `apps/admin/src/` resolves to a valid backend HTTP route.
- **`API-009` Permission Quirks:** `POST /v1/admin/client-telemetry` (`admin.controller.ts:443`) uses `AdminAuthGuard` with **no `@RequirePermission`** (any active admin role may post); `AdminCmsController.banners()` (`cms.controller.ts:252`) and `sections()` (`cms.controller.ts:286`) require `Permission.TOURNAMENT_READ` instead of a CMS permission, forcing `Cms.tsx` reads to depend on tournament read rights.

---

## 4. Complete HTTP Endpoint Reference (45 Controllers, 461 Endpoints)

### 4.1 Health, Public, Auth, Config, Catalog, CMS, Notifications, Pet & Telemetry (15 Controllers, 92 Endpoints)

#### Controller 1: `HealthController` (`apps/api/src/app.module.ts`) — 1 Endpoint
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `GET` | `/health` | `health` (`92`) | Public | `@SkipThrottle()` | Checks Postgres (`SELECT 1`), Redis (`ping()`), returning `{ status, db, redis, uptimeSec }`. | Caddy (`deploy/oracle/Caddyfile:25`); `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 2: `PublicController` (`apps/api/src/public.controller.ts`) — 5 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2 | `POST` | `/v1/payments/webhooks/:provider` | `webhook` (`16`) | Public (HMAC header signature) | `@HttpCode(200)` | `:provider`; forwards `req.rawBody` + headers to `PaymentsService.handleWebhook`. | Razorpay webhook / `MockProvider`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 3 | `GET` | `/payment-return` | `paymentReturn` (`23`) | Public | `200` (`text/html`) | Razorpay PaymentLink redirect HTML landing page instructing return to app. | `mobile/components/Checkout.tsx:337`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 4 | `GET` | `/join` | `joinPage` (`29`) | Public | `200` (`text/html`) | `?ref`; deep-link landing page redirecting/displaying invite referral code. | `mobile/app/join.tsx:16`, `mobile/pet/PetProvider.tsx:3665`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 5 | `GET` | `/v1/results/verify/:code` | `verifyJson` (`56`) | Public | `200` | `:code`; public certificate verification JSON payload. | *(External JSON verifier; 0 UI callers)*; `BACKEND_ONLY` |
| 6 | `GET` | `/verify/:code` | `verifyPage` (`62`) | Public | `200` (`text/html`) | `:code`; public certificate HTML verification page. | `admin/pages/Results.tsx:149`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 3: `AuthController` (`apps/api/src/auth/auth.controller.ts`) — 5 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 7 | `POST` | `/v1/auth/register` | `register` (`23`) | Public | `registerSchema`; `@Throttle(5/60s)`; `201` | Email/password student signup + access/refresh JWT pair + welcome coins. | `mobile/lib/session.tsx:139`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 8 | `POST` | `/v1/auth/login` | `login` (`29`) | Public | `loginSchema`; `@Throttle(10/60s)`; `@HttpCode(200)` | Email/password bcrypt verification with 10-fail Redis lockout + JWT pair. | `mobile/lib/session.tsx:131`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 9 | `POST` | `/v1/auth/refresh` | `refresh` (`36`) | Public | `refreshSchema`; `@HttpCode(200)` | Rotating SHA-256 refresh token with 10s reuse grace window. | `mobile/lib/api.ts:268`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 10 | `POST` | `/v1/auth/logout` | `logout` (`42`) | Public | `refreshSchema`; `@HttpCode(204)` | Revokes refresh token chain. | `mobile/lib/api.ts:232`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 11 | `POST` | `/v1/auth/firebase` | `firebase` (`49`) | Public | Inline `z.object({ idToken })`; `@Throttle(10/60s)`; `@HttpCode(200)` | Verifies Firebase ID token (Google/Phone), auto-links or registers student. | `mobile/lib/session.tsx:134`; `IMPLEMENTED_AND_TEST_VERIFIED` |

#### Controller 4: `MeController` (`apps/api/src/auth/auth.controller.ts`) — 3 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 12 | `GET` | `/v1/me` | `me` (`62`) | `UserAuthGuard` | `200` | Current student profile, streak, onboarding state, wallet summary, referral info. | `mobile/lib/session.tsx:73`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 13 | `PATCH` | `/v1/me/onboarding` | `onboard` (`67`) | `UserAuthGuard` | `onboardingSchema`; `200` | Completes onboarding (`targetExamId`, immutable `dob` + minor check, optional `referralCode`). | `mobile/lib/session.tsx:163`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 14 | `PATCH` | `/v1/me/preferences` | `preferences` (`72`) | `UserAuthGuard` | `preferencesSchema`; `200` | Updates student profile fields (`displayName`, `language`, `targetExamId`, etc.). | `mobile/app/settings.tsx:87`, `mobile/lib/session.tsx:145,174`; `IMPLEMENTED_AND_TEST_VERIFIED` |

#### Controller 5: `PublicConfigController` (`apps/api/src/app-config/app-config.controller.ts`) — 1 Endpoint
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 15 | `GET` | `/v1/app/config` | `getPublic` (`12`) | Public | `200` (2s local / 30s Redis cached) | Public runtime bootstrap flags, feature toggles, proctoring/pet/store client config (secrets excluded). | `mobile/lib/session.tsx:61`; `IMPLEMENTED_AND_TEST_VERIFIED` |

#### Controller 6: `AdminConfigController` (`apps/api/src/app-config/app-config.controller.ts`) — 5 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 16 | `GET` | `/v1/admin/config` | `list` (`23`) | `AdminAuthGuard` + `CONFIG_READ` | `200` | Lists all 19 `AppConfig` keys with secret values masked (`••••••••`). | `admin/pages/Settings.tsx:341`, `PetStudio.tsx:818`, `PaidBotControls.tsx:55`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 17 | `GET` | `/v1/admin/config/:key/history` | `history` (`29`) | `AdminAuthGuard` + `CONFIG_READ` | `200` | `:key`; version audit history for config key. | `admin/pages/Settings.tsx:663`, `PetStudio.tsx:819`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 18 | `POST` | `/v1/admin/config/:key/preview` | `preview` (`35`) | `AdminAuthGuard` + `CONFIG_WRITE` | `201` | `:key`; dry-run validates candidate JSON value against registry Zod schema. | `admin/pages/Settings.tsx:462`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 19 | `POST` | `/v1/admin/config/:key/restore` | `restore` (`41`) | `AdminAuthGuard` + `CONFIG_WRITE` | `201` | `:key`; restores a prior `AppConfigHistory` version with optimistic lock check. | `admin/pages/Settings.tsx:652`, `PetStudio.tsx:1024`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 20 | `PUT` | `/v1/admin/config/:key` | `update` (`47`) | `AdminAuthGuard` + `CONFIG_WRITE` | `200` | `:key`; hydrates masked secrets, bumps version atomically, publishes Redis `config:changed`. | `admin/components/PaidBotControls.tsx:111`, `PetStudio.tsx:983,989`; `IMPLEMENTED_AND_TEST_VERIFIED` |

#### Controller 7: `CatalogController` (`apps/api/src/catalog/catalog.controller.ts`) — 2 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 21 | `GET` | `/v1/catalog/exams` | `exams` (`64`) | Public | `200` | Active exams (`Exam`) for onboarding, store & arena filters. | `mobile/app/(tabs)/arena.tsx:77`, `profile.tsx:46`, `onboarding.tsx:139`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 22 | `GET` | `/v1/catalog/exams/:slug/syllabus` | `examSyllabus` (`70`) | Public | `200` | `:slug`; hierarchical syllabus tree for an exam. | `admin/pages/Taxonomy.tsx:470`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 8: `AdminTaxonomyController` (`apps/api/src/catalog/catalog.controller.ts`) — 27 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 23 | `GET` | `/v1/admin/taxonomy` | `all` (`300`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | Flat exams/subjects taxonomy list for pickers. | `admin/lib/hooks.ts:38`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 24 | `GET` | `/v1/admin/taxonomy/tree` | `tree` (`311`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | Full nested taxonomy tree (exams, subjects, chapters, topics, subtopics, counts). | `admin/lib/question-bank.ts:949`, `admin/pages/Taxonomy.tsx:310`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 25 | `POST` | `/v1/admin/taxonomy/exams` | `createExam` (`428`) | `AdminAuthGuard` + `CONTENT_WRITE` | `examSchema` | Creates exam record. | `admin/pages/Taxonomy.tsx:2408`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 26 | `PUT` | `/v1/admin/taxonomy/exams/:id` | `updateExam` (`436`) | `AdminAuthGuard` + `CONTENT_WRITE` | `examSchema` | `:id`; updates exam metadata. | `admin/pages/Taxonomy.tsx:2408`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 27 | `POST` | `/v1/admin/taxonomy/subjects` | `createSubject` (`446`) | `AdminAuthGuard` + `CONTENT_WRITE` | `subjectSchema` | Creates subject record. | `admin/pages/Taxonomy.tsx:2010`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 28 | `PUT` | `/v1/admin/taxonomy/subjects/:id` | `updateSubject` (`454`) | `AdminAuthGuard` + `CONTENT_WRITE` | `subjectSchema` | `:id`; updates subject. | `admin/pages/Taxonomy.tsx:2010`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 29 | `DELETE` | `/v1/admin/taxonomy/subjects/:id` | `deleteSubject` (`462`) | `AdminAuthGuard` + `CONTENT_WRITE` | `200` | `:id`; deletes subject (if unreferenced). | `admin/pages/Taxonomy.tsx:562,890`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 30 | `GET` | `/v1/admin/taxonomy/chapters` | `chapters` (`471`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | `?subjectId`; lists chapters for a subject. | `admin/lib/question-bank.ts:951`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 31 | `POST` | `/v1/admin/taxonomy/chapters` | `createChapter` (`481`) | `AdminAuthGuard` + `CONTENT_WRITE` | `chapterSchema` | Creates chapter. | `admin/pages/Taxonomy.tsx:2101`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 32 | `PUT` | `/v1/admin/taxonomy/chapters/:id` | `updateChapter` (`493`) | `AdminAuthGuard` + `CONTENT_WRITE` | `chapterUpdateSchema` | `:id`; updates chapter. | `admin/pages/Taxonomy.tsx:2101`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 33 | `DELETE` | `/v1/admin/taxonomy/chapters/:id` | `deleteChapter` (`523`) | `AdminAuthGuard` + `CONTENT_WRITE` | `200` | `:id`; deletes chapter. | `admin/pages/Taxonomy.tsx:562,1006`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 34 | `POST` | `/v1/admin/taxonomy/topics` | `createTopic` (`532`) | `AdminAuthGuard` + `CONTENT_WRITE` | `topicSchema` | Creates topic. | `admin/pages/Taxonomy.tsx:2203`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 35 | `PUT` | `/v1/admin/taxonomy/topics/:id` | `updateTopic` (`548`) | `AdminAuthGuard` + `CONTENT_WRITE` | `topicUpdateSchema` | `:id`; updates topic. | `admin/pages/Taxonomy.tsx:2203`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 36 | `DELETE` | `/v1/admin/taxonomy/topics/:id` | `deleteTopic` (`585`) | `AdminAuthGuard` + `CONTENT_WRITE` | `200` | `:id`; deletes topic. | `admin/pages/Taxonomy.tsx:562,1048,1119`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 37 | `GET` | `/v1/admin/taxonomy/topics` | `topics` (`593`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | `?subjectId,chapterId`; filtered topics list. | *(No client caller)*; `BACKEND_ONLY` |
| 38 | `GET` | `/v1/admin/taxonomy/subtopics` | `subtopics` (`603`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | `?topicId`; subtopics list for topic. | `admin/lib/question-bank.ts:953`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 39 | `POST` | `/v1/admin/taxonomy/subtopics` | `createSubtopic` (`612`) | `AdminAuthGuard` + `CONTENT_WRITE` | `subtopicSchema` | Creates subtopic. | `admin/pages/Taxonomy.tsx:2309`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 40 | `PUT` | `/v1/admin/taxonomy/subtopics/:id` | `updateSubtopic` (`624`) | `AdminAuthGuard` + `CONTENT_WRITE` | `subtopicUpdateSchema` | `:id`; updates subtopic. | `admin/pages/Taxonomy.tsx:2309`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 41 | `DELETE` | `/v1/admin/taxonomy/subtopics/:id` | `deleteSubtopic` (`653`) | `AdminAuthGuard` + `CONTENT_WRITE` | `200` | `:id`; deletes subtopic. | `admin/pages/Taxonomy.tsx:562,1070,1141`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 42 | `GET` | `/v1/admin/taxonomy/exam-subjects` | `examSubjects` (`662`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | `?examId`; lists exam-to-subject bindings & weights. | `admin/lib/question-bank.ts:955`, `Taxonomy.tsx:455`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 43 | `POST` | `/v1/admin/taxonomy/exam-subjects` | `createExamSubject` (`675`) | `AdminAuthGuard` + `CONTENT_WRITE` | `examSubjectSchema` | Binds subject to exam. | `admin/pages/Taxonomy.tsx:2530`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 44 | `PUT` | `/v1/admin/taxonomy/exam-subjects/:id` | `updateExamSubject` (`698`) | `AdminAuthGuard` + `CONTENT_WRITE` | `examSubjectUpdateSchema` | `:id`; updates exam-subject weight/order. | `admin/pages/Taxonomy.tsx:2530`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 45 | `DELETE` | `/v1/admin/taxonomy/exam-subjects/:id` | `deleteExamSubject` (`722`) | `AdminAuthGuard` + `CONTENT_WRITE` | `200` | `:id`; removes exam-subject binding. | `admin/pages/Taxonomy.tsx:562,1436`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 46 | `GET` | `/v1/admin/taxonomy/syllabus-nodes` | `syllabusNodes` (`731`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | `?examId,includeInactive`; flat/tree exam syllabus nodes. | `admin/lib/question-bank.ts:957`, `Taxonomy.tsx:463`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 47 | `POST` | `/v1/admin/taxonomy/syllabus-nodes` | `createSyllabusNode` (`781`) | `AdminAuthGuard` + `CONTENT_WRITE` | `examSyllabusNodeSchema` | Creates exam syllabus node. | `admin/pages/Taxonomy.tsx:2667`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 48 | `PUT` | `/v1/admin/taxonomy/syllabus-nodes/:id` | `updateSyllabusNode` (`807`) | `AdminAuthGuard` + `CONTENT_WRITE` | `examSyllabusNodeUpdateSchema` | `:id`; updates syllabus node. | `admin/pages/Taxonomy.tsx:2667`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 49 | `DELETE` | `/v1/admin/taxonomy/syllabus-nodes/:id` | `deleteSyllabusNode` (`851`) | `AdminAuthGuard` + `CONTENT_WRITE` | `200` | `:id`; deletes syllabus node. | `admin/pages/Taxonomy.tsx:562,1664`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 9: `HomeController` (`apps/api/src/cms/cms.controller.ts`) — 1 Endpoint
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 50 | `GET` | `/v1/home` | `home` (`145`) | `UserAuthGuard` | `200` | Personalized mobile home feed: banners, event ads, live tournaments, XP/streak, missions, sections. | `mobile/app/(tabs)/home.tsx:709`; `IMPLEMENTED_AND_TEST_VERIFIED` |

#### Controller 10: `AdminCmsController` (`apps/api/src/cms/cms.controller.ts`) — 8 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 51 | `POST` | `/v1/admin/cms/banners/image` | `bannerImage` (`234`) | `AdminAuthGuard` + `CMS_WRITE` | `FileInterceptor('file')` (public image upload) | Uploads banner image asset (`StorageService.savePublic`). | `admin/pages/Cms.tsx:221`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 52 | `POST` | `/v1/admin/cms/banners/video` | `bannerVideo` (`243`) | `AdminAuthGuard` + `CMS_WRITE` | `FileInterceptor('file')` (public video upload) | Uploads banner video asset. | `admin/pages/Cms.tsx:236`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 53 | `GET` | `/v1/admin/cms/banners` | `banners` (`251`) | `AdminAuthGuard` + `TOURNAMENT_READ` *(Quirk `API-009`)* | `200` | Lists CMS banners and event ads. | `admin/pages/Cms.tsx:43`, `Store.tsx:277`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 54 | `POST` | `/v1/admin/cms/banners` | `createBanner` (`257`) | `AdminAuthGuard` + `CMS_WRITE` | `bannerSchema` | Creates CMS banner or event ad. | `admin/pages/Cms.tsx:258`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 55 | `PUT` | `/v1/admin/cms/banners/:id` | `updateBanner` (`265`) | `AdminAuthGuard` + `CMS_WRITE` | `bannerSchema` | `:id`; updates CMS banner / event ad. | `admin/pages/Cms.tsx:258`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 56 | `DELETE` | `/v1/admin/cms/banners/:id` | `deleteBanner` (`275`) | `AdminAuthGuard` + `CMS_WRITE` | `200` | `:id`; deletes CMS banner. | `admin/pages/Cms.tsx:64`, `Store.tsx:341`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 57 | `GET` | `/v1/admin/cms/sections` | `sections` (`285`) | `AdminAuthGuard` + `TOURNAMENT_READ` *(Quirk `API-009`)* | `200` | Lists home feed section configuration. | `admin/pages/Cms.tsx:44`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 58 | `PUT` | `/v1/admin/cms/sections` | `updateSections` (`291`) | `AdminAuthGuard` + `CMS_WRITE` | `homeSectionUpdateSchema` | Bulk updates home feed section ordering/flags. | `admin/pages/Cms.tsx:54`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 11: `MeNotificationsController` (`apps/api/src/notifications/notifications.controller.ts`) — 5 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 59 | `POST` | `/v1/me/devices` | `register` (`31`) | `UserAuthGuard` | `deviceSchema`; `@HttpCode(200)` | Registers Expo/FCM/APNs device push token. | `mobile/lib/push.ts:47`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 60 | `POST` | `/v1/me/devices/unregister` | `unregister` (`37`) | `UserAuthGuard` | `unregisterSchema`; `@HttpCode(200)` | Deactivates push token on logout. | `mobile/lib/push.ts:81`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 61 | `GET` | `/v1/me/notification-settings` | `prefs` (`43`) | `UserAuthGuard` | `200` | Student channel/category notification preferences. | `mobile/app/notification-settings.tsx:25`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 62 | `PUT` | `/v1/me/notification-settings` | `setPrefs` (`48`) | `UserAuthGuard` | `notificationPrefsSchema` | Updates notification opt-in preferences. | `mobile/app/notification-settings.tsx:33`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 63 | `POST` | `/v1/me/notifications/opened` | `opened` (`53`) | `UserAuthGuard` | `openSchema`; `@HttpCode(200)` | Marks push delivery opened (`openedAt`). | `mobile/lib/push.ts:88`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 12: `AdminNotificationsController` (`apps/api/src/notifications/notifications.controller.ts`) — 11 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 64 | `GET` | `/v1/admin/notifications/status` | `status` (`71`) | `AdminAuthGuard` + `SUPPORT_READ` | `200` | Provider readiness (`FCM`, `APNs`, `Expo`), active device counts, queue backlog, 24h deliveries. | `admin/pages/Notifications.tsx:319`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 65 | `GET` | `/v1/admin/notifications/templates` | `templates` (`89`) | `AdminAuthGuard` + `SUPPORT_READ` | `200` | Merges 39 `NOTIFICATION_EVENTS` code defaults with DB overrides (`NotificationTemplate`). | `admin/pages/Notifications.tsx:231`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 66 | `PUT` | `/v1/admin/notifications/templates/:key` | `updateTemplate` (`105`) | `AdminAuthGuard` + `NOTIFY` | `templateUpdateSchema` | `:key`; saves bilingual `titleEn`/`titleHi`/`bodyEn`/`bodyHi` & channel overrides. | `admin/pages/Notifications.tsx:233`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 67 | `DELETE` | `/v1/admin/notifications/templates/:key` | `resetTemplate` (`116`) | `AdminAuthGuard` + `NOTIFY` | `200` | `:key`; reverts template to code default. | `admin/pages/Notifications.tsx:236`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 68 | `GET` | `/v1/admin/notifications/campaigns` | `list` (`126`) | `AdminAuthGuard` + `SUPPORT_READ` | `200` | Lists up to 50 push/inbox campaigns with delivery stats. | `admin/pages/Notifications.tsx:200`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 69 | `POST` | `/v1/admin/notifications/campaigns/preview` | `preview` (`132`) | `AdminAuthGuard` + `NOTIFY` | `campaignSchema`; `@HttpCode(200)` | Estimates audience students, push tokens & missing email refs. | `admin/pages/Notifications.tsx:67`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 70 | `POST` | `/v1/admin/notifications/campaigns` | `create` (`139`) | `AdminAuthGuard` + `NOTIFY` | `campaignSchema` | Schedules/creates push+inbox campaign. | `admin/pages/Notifications.tsx:69,200`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 71 | `POST` | `/v1/admin/notifications/campaigns/:id/cancel` | `cancel` (`145`) | `AdminAuthGuard` + `NOTIFY` | `201` | `:id`; cancels scheduled/running campaign & queued outbox jobs. | `admin/pages/Notifications.tsx:201`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 72 | `POST` | `/v1/admin/notifications/test` | `test` (`152`) | `AdminAuthGuard` + `NOTIFY` | `testSchema` | Enqueues test push + inbox message to target user. | `admin/pages/Notifications.tsx:320`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 73 | `GET` | `/v1/admin/notifications/deliveries` | `deliveries` (`164`) | `AdminAuthGuard` + `SUPPORT_READ` | `200` | `?status,userRef`; latest 100 `NotificationDelivery` rows. | `admin/pages/Notifications.tsx:288`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 74 | `GET` | `/v1/admin/notifications/jobs` | `jobs` (`183`) | `AdminAuthGuard` + `SUPPORT_READ` | `200` | Latest 50 `PushJob` outbox rows (queued/failed diagnostics). | *(No client caller)*; `BACKEND_ONLY` |

#### Controller 13: `PetController` (`apps/api/src/pet/pet.controller.ts`) — 10 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 75 | `GET` | `/v1/pet/me` | `me` (`96`) | `UserAuthGuard` | `200` | Student pet profile, preferences, history & streak context. | `mobile/app/settings.tsx:48`, `mobile/pet/PetProvider.tsx:2064`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 76 | `GET` | `/v1/pet/context` | `context` (`101`) | `UserAuthGuard` | `200` | `?route,sessionId`; contextual Pet copy/behavior guidance for active screen. | `mobile/pet/PetProvider.tsx:1181`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 77 | `PUT` | `/v1/pet/preferences` | `preferences` (`110`) | `UserAuthGuard` | `petPreferencesPatchSchema` | Updates companion personality, cadence & mute preferences. | `mobile/app/settings.tsx:119`, `mobile/pet/PetProvider.tsx:2136`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 78 | `PUT` | `/v1/pet/history` | `history` (`115`) | `UserAuthGuard` | `historySchema` | Persists Pet interaction history snapshot. | `mobile/pet/PetProvider.tsx:2071,2158`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 79 | `POST` | `/v1/pet/events` | `event` (`120`) | `UserAuthGuard` | `eventSchema` | Logs Pet interaction/reaction event. | `mobile/pet/PetProvider.tsx:852`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 80 | `POST` | `/v1/pet/delivery` | `delivery` (`125`) | `UserAuthGuard` | `deliverySchema` | Records Pet message delivery telemetry. | `mobile/pet/PetProvider.tsx:889`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 81 | `GET` | `/v1/pet/collective-model` | `collectiveModel` (`130`) | `UserAuthGuard` | Throws `ForbiddenException` (`403`) | Intentionally disabled on student side (`collectiveLearning.ts:205`). | *(No client caller)*; `IMPLEMENTED_BUT_DISABLED` |
| 82 | `POST` | `/v1/pet/analytics/batch` | `analyticsBatch` (`135`) | `UserAuthGuard` | `analyticsBatchSchema` | Batches anonymized collective learning interaction signals. | `mobile/pet/collectiveLearning.ts:359`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 83 | `GET` | `/v1/pet/psychology` | `psychology` (`140`) | `UserAuthGuard` | Throws `ForbiddenException` (`403`) | Intentionally disabled on student side (`psychologyProfiler.ts:744`). | *(No client caller)*; `IMPLEMENTED_BUT_DISABLED` |
| 84 | `PUT` | `/v1/pet/psychology` | `updatePsychology` (`145`) | `UserAuthGuard` | Throws `ForbiddenException` (`403`) | Intentionally disabled on student side (client enforces local-only privacy). | *(No client caller)*; `IMPLEMENTED_BUT_DISABLED` |

#### Controller 14: `AdminPetController` (`apps/api/src/pet/pet.controller.ts`) — 7 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 85 | `GET` | `/v1/admin/pet/analytics` | `analytics` (`159`) | `AdminAuthGuard` + `CONFIG_READ` | `200` | Companion analytics rollup for Pet Studio & BI. | `admin/pages/PetStudio.tsx:822`, `BusinessIntelligence.tsx:169`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 86 | `GET` | `/v1/admin/pet/collective-model` | `collectiveModel` (`165`) | `AdminAuthGuard` + `CONFIG_READ` | `200` | Latest active `CollectiveLearningModel` weights & metrics. | `admin/pages/PetStudio.tsx:827`, `PetStudioPanels.tsx:3126`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 87 | `POST` | `/v1/admin/pet/collective-model/retrain` | `retrainCollectiveModel` (`171`) | `AdminAuthGuard` + `CONFIG_WRITE` | `201` | Triggers collective model retraining (`PetService.retrainCollectiveModel`). | `admin/lib/api.ts:644`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 88 | `POST` | `/v1/admin/pet/collective-model/train` | `trainCollectiveModel` (`177`) | `AdminAuthGuard` + `CONFIG_WRITE` | `201` | Trains model with supplied parameter overrides. | `admin/lib/api.ts:639`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 89 | `POST` | `/v1/admin/pet/kill-switch` | `killSwitch` (`204`) | `AdminAuthGuard` + `CONFIG_WRITE` | `killSwitchSchema` | Emergency enable/disable kill switch for companion system. | `admin/pages/PetStudio.tsx:924`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 90 | `GET` | `/v1/admin/pet/psychology-summary` | `psychologySummary` (`223`) | `AdminAuthGuard` + `CONFIG_READ` | `200` | Aggregated companion state distribution metrics. | `admin/components/PetStudioPanels.tsx:3132`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 91 | `POST` | `/v1/admin/pet/simulate` | `simulate` (`229`) | `AdminAuthGuard` + `CONFIG_READ` | Inline `z.object(...)` | Simulates companion dialogue/intervention output. | `admin/pages/PetStudio.tsx:685`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 15: `TelemetryController` (`apps/api/src/telemetry/telemetry.controller.ts`) — 1 Endpoint
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 92 | `POST` | `/v1/telemetry/events` | `ingest` (`16`) | Public + Optional Bearer | `userTelemetryBatchSchema`; `@Throttle(120/60s)`; `@HttpCode(202)`; 256 KB body limit | Batches mobile/web sessions, screen views, taps, searches & funnel events into buffered Redis/Postgres storage. | `mobile/lib/telemetry.ts:287,326`; `IMPLEMENTED_SOURCE_VERIFIED` |


### 4.2 Student Commerce, Exams, Practice, Tournaments, Duels, Proctoring, Wallet, Referral, AI & Question Bank (17 Controllers, 202 Endpoints)

#### Controller 16: `StudentController` (`apps/api/src/student.controller.ts`) — 36 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 93 | `GET` | `/v1/store/marketplace` | `marketplace` (`52`) | `UserAuthGuard` | `200` | Curated marketplace home (collections, featured series, discount events). | `mobile/app/(tabs)/store.tsx:246`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 94 | `GET` | `/v1/store/browse` | `browse` (`57`) | `UserAuthGuard` | `200` | `?examId,subjectId,pricing,testKind,difficulty,minTests,maxCoins,collectionSlug,bookmarkedOnly,q,sort,page,limit` | `mobile/app/(tabs)/store.tsx:284`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 95 | `GET` | `/v1/store/series` | `series` (`91`) | `UserAuthGuard` | `200` | `?examId,q`; flat published series list (superseded by `/store/browse`). | *(No client caller)*; `BACKEND_ONLY` |
| 96 | `GET` | `/v1/store/series/:slug` | `seriesDetail` (`96`) | `UserAuthGuard` | `200` | `:slug`; full series details, included tests, enrollment state, reviews summary. | `mobile/app/series/[slug].tsx:68`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 97 | `POST` | `/v1/store/series/:slug/view` | `recordSeriesView` (`101`) | `UserAuthGuard` | `@HttpCode(200)` | `:slug`; increments series view counter. | `mobile/app/series/[slug].tsx:84`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 98 | `POST` | `/v1/store/series/:slug/bookmark` | `toggleSeriesBookmark` (`107`) | `UserAuthGuard` | `@HttpCode(200)` | `:slug`; toggles saved/bookmarked test series. | `mobile/app/(tabs)/store.tsx:389`, `series/[slug].tsx:238`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 99 | `GET` | `/v1/store/series/:slug/reviews` | `seriesReviews` (`113`) | `UserAuthGuard` | `200` | `:slug`; series reviews list. | *(No client caller)*; `BACKEND_ONLY` |
| 100 | `POST` | `/v1/store/series/:slug/reviews` | `submitSeriesReview` (`118`) | `UserAuthGuard` | `seriesReviewSchema` | `:slug`; creates/updates student rating & review for enrolled series. | `mobile/app/series/[slug].tsx:254`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 101 | `GET` | `/v1/store/series/:slug/quote` | `quote` (`127`) | `UserAuthGuard` | `200` | `:slug`, `?coupon`; calculates INR + coin discount price breakdown. | `mobile/app/series/[slug].tsx:155`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 102 | `POST` | `/v1/store/series/:slug/purchase` | `purchase` (`132`) | `UserAuthGuard` | `checkoutSchema`; `@Throttle(10/60s)`; `201` | `:slug`; executes coin/coupon/INR order creation or instant entitlement. | `mobile/app/series/[slug].tsx:208`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 103 | `GET` | `/v1/me/series` | `mySeries` (`138`) | `UserAuthGuard` | `200` | Enrolled test series for the student. | `mobile/app/(tabs)/tests.tsx:71`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 104 | `POST` | `/v1/tests/:id/attempts` | `startPractice` (`144`) | `UserAuthGuard` | `startAttemptSchema` | `:id`; creates/resumes practice attempt on enrolled/free test. | `mobile/app/exam/check.tsx:243`, `TestCard.tsx:27`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 105 | `GET` | `/v1/attempts/:id` | `paper` (`149`) | `UserAuthGuard` | `200` | `:id`; loads hydrated exam questions/options/saved state (`STARTED`/`IN_PROGRESS`). | `mobile/app/exam/[attemptId].tsx:98`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 106 | `POST` | `/v1/attempts/:id/begin` | `begin` (`155`) | `UserAuthGuard` | `@HttpCode(200)` | `:id`; starts exam timer (`IN_PROGRESS`, `startedAt`, deadline). | `mobile/app/exam/[attemptId].tsx:167`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 107 | `PUT` | `/v1/attempts/:id/answers` | `save` (`161`) | `UserAuthGuard` | `saveAnswersSchema` | `:id`; autosaves selected answers & per-question time spent. | `mobile/app/exam/[attemptId].tsx:444`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 108 | `POST` | `/v1/attempts/:id/events` | `event` (`166`) | `UserAuthGuard` | `attemptEventSchema`; `@Throttle(60/60s)`; `@HttpCode(200)` | `:id`; records client focus/blur/fullscreen/violation exam events. | `mobile/app/exam/[attemptId].tsx:76,292,350`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 109 | `POST` | `/v1/attempts/:id/submit` | `submit` (`173`) | `UserAuthGuard` | `saveAnswersSchema.partial()`; `@HttpCode(200)` | `:id`; finalizes & scores attempt (`idempotent`). | `mobile/app/exam/[attemptId].tsx:488`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 110 | `GET` | `/v1/attempts/:id/result` | `result` (`187`) | `UserAuthGuard` | `200` | `:id`; score breakdown, solutions, rank/percentile (if tournament released). | `mobile/app/result/[attemptId].tsx:23`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 111 | `GET` | `/v1/me/attempts` | `history` (`192`) | `UserAuthGuard` | `200` | Recent practice & tournament attempts history. | `mobile/app/(tabs)/tests.tsx:72`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 112 | `GET` | `/v1/me/analytics` | `analytics` (`197`) | `UserAuthGuard` | `200` | Topic/subject accuracy & speed diagnostics for student. | `mobile/app/(tabs)/profile.tsx:47`, `analysis.tsx:30`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 113 | `GET` | `/v1/me/mistakes` | `mistakes` (`202`) | `UserAuthGuard` | `200` | Incorrectly answered questions mistake notebook. | `mobile/app/mistakes.tsx:17`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 114 | `GET` | `/v1/tournaments/:slug/me` | `myState` (`208`) | `UserAuthGuard` | `200` | `:slug`; student registration/waitlist/attempt state in tournament. | `mobile/components/TournamentActions.tsx:36`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 115 | `POST` | `/v1/tournaments/:slug/register` | `register` (`213`) | `UserAuthGuard` | `checkoutSchema`; `@Throttle(10/60s)`; `201` | `:slug`; checks eligibility, capacity lock, coins/order & registers/waitlists student. | `mobile/components/TournamentActions.tsx:73`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 116 | `POST` | `/v1/tournaments/:slug/cancel` | `cancel` (`219`) | `UserAuthGuard` | `@HttpCode(200)` | `:slug`; cancels registration, applies cutoff refund policy, promotes waitlist. | `mobile/components/TournamentActions.tsx:83`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 117 | `POST` | `/v1/tournaments/:slug/attempt` | `startTournament` (`225`) | `UserAuthGuard` | `startAttemptSchema`; `@HttpCode(200)` | `:slug`; creates tournament attempt after proctoring/device attestation gates. | `mobile/app/exam/check.tsx:243`, `TournamentActions.tsx:89`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 118 | `GET` | `/v1/tournaments/:slug/results` | `results_` (`231`) | `UserAuthGuard` | `200` | `:slug`; published leaderboard, student rank, verification code & prize. | `mobile/app/tournament/[slug]/results.tsx:46`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 119 | `GET` | `/v1/me/tournaments` | `myTournaments` (`236`) | `UserAuthGuard` | `200` | Student's upcoming/live/past tournament registrations. | `mobile/app/(tabs)/tests.tsx:70`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 120 | `GET` | `/v1/me/orders` | `orders` (`242`) | `UserAuthGuard` | `200` | Student payment order history. | `mobile/app/orders/index.tsx:26`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 121 | `GET` | `/v1/me/orders/:id` | `order` (`247`) | `UserAuthGuard` | `200` | `:id`; single order status (also polls Razorpay gateway directly when pending). | `mobile/app/orders/[id].tsx:41`, `Checkout.tsx:143,284`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 122 | `POST` | `/v1/payments/mock/:orderId/pay` | `mockPay` (`253`) | `UserAuthGuard` | `mockPaySchema`; `@HttpCode(200)` | `:orderId`; dev/test-only mock payment settlement (`403` when `NODE_ENV === 'production'`). | `mobile/components/Checkout.tsx:175`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 123 | `POST` | `/v1/payments/razorpay/verify` | `verifyRazorpay` (`260`) | `UserAuthGuard` | `razorpayVerifySchema`; `@Throttle(20/60s)`; `@HttpCode(200)` | Verifies client SDK Razorpay HMAC signature and settles order idempotently. | `mobile/components/Checkout.tsx:219`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 124 | `GET` | `/v1/me/notifications` | `inbox` (`268`) | `UserAuthGuard` | `200` | Student in-app notification inbox & unread count. | `mobile/app/notifications.tsx:27`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 125 | `POST` | `/v1/me/notifications/read` | `readAll` (`273`) | `UserAuthGuard` | `@HttpCode(200)` | Marks all student inbox notifications as read. | `mobile/app/notifications.tsx:34`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 126 | `GET` | `/v1/me/missions` | `myMissions` (`279`) | `UserAuthGuard` | `200` | Student mission progress rollup. | *(No client caller)*; `BACKEND_ONLY` |
| 127 | `GET` | `/v1/me/coin-rewards` | `coinRewards` (`285`) | `UserAuthGuard` | `200` | Daily check-in streak ladder & claimable coin rewards state. | `mobile/components/RewardsCard.tsx:25`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 128 | `POST` | `/v1/me/coin-rewards/daily/claim` | `claimDaily` (`290`) | `UserAuthGuard` | `@Throttle(10/60s)`; `@HttpCode(200)` | Claims daily check-in reward coins atomically via advisory lock. | `mobile/components/RewardsCard.tsx:33`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 17: `SupportController` (`apps/api/src/student.controller.ts`) — 7 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 129 | `GET` | `/v1/support/faqs` | `faqs` (`307`) | Public | `200` | Published FAQs (`Faq`). | `mobile/app/support/index.tsx:38`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 130 | `GET` | `/v1/me/tickets` | `tickets` (`323`) | `UserAuthGuard` | `200` | Student support tickets list. | `mobile/app/support/index.tsx:39`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 131 | `GET` | `/v1/me/tickets/:id` | `ticket` (`330`) | `UserAuthGuard` | `200` | `:id`; single ticket message thread (`userId` ownership checked). | `mobile/app/support/[id].tsx:28`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 132 | `POST` | `/v1/me/tickets` | `create` (`338`) | `UserAuthGuard` | `ticketCreateSchema`; `@Throttle(5/60s)`; `201` | Creates support ticket + first message. | `mobile/app/support/new.tsx:33`, `PetProvider.tsx:3517`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 133 | `POST` | `/v1/me/tickets/:id/reply` | `reply` (`363`) | `UserAuthGuard` | `ticketReplySchema` | `:id`; appends student message to open ticket. | `mobile/app/support/[id].tsx:35`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 134 | `GET` | `/v1/me/export` | `export` (`376`) | `UserAuthGuard` | `@Throttle(2/60s)`; `200` | Student GDPR self-service personal data export JSON. | `mobile/app/privacy.tsx:24`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 135 | `POST` | `/v1/me/delete-request` | `deleteRequest` (`393`) | `UserAuthGuard` | `deletionRequestSchema`; `201` | Submits account deletion request ticket / GDPR queue entry. | `mobile/app/privacy.tsx:55`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 18: `PracticeController` (`apps/api/src/practice/practice.controller.ts`) — 14 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 136 | `GET` | `/v1/practice/browse` | `browse` (`77`) | `UserAuthGuard` | `200` | `?examId`; browsable question sets by subject/chapter/topic. | *(No client caller)*; `BACKEND_ONLY` |
| 137 | `GET` | `/v1/practice/for-you` | `forYou` (`82`) | `UserAuthGuard` | `200` | `?examId`; personalized weak-topic recommendations. | *(No client caller)*; `BACKEND_ONLY` |
| 138 | `GET` | `/v1/practice/questions` | `exploreQuestions` (`87`) | `UserAuthGuard` | `practiceExplorerQuerySchema` | Interactive question bank explorer with filters. | *(No client caller)*; `BACKEND_ONLY` |
| 139 | `GET` | `/v1/practice/library` | `library` (`111`) | `UserAuthGuard` | `practiceLibraryQuerySchema` | Student saved bookmarks, wrong questions, practiced library. | *(No client caller)*; `BACKEND_ONLY` |
| 140 | `POST` | `/v1/practice/bookmarks/:questionId` | `addBookmark` (`125`) | `UserAuthGuard` | `questionBookmarkSchema.default({})`; `@HttpCode(200)` | `:questionId`; saves question bookmark. | *(No client caller)*; `BACKEND_ONLY` |
| 141 | `DELETE` | `/v1/practice/bookmarks/:questionId` | `removeBookmark` (`135`) | `UserAuthGuard` | `200` | `:questionId`; deletes question bookmark. | *(No client caller)*; `BACKEND_ONLY` |
| 142 | `POST` | `/v1/practice/questions/:questionId/report` | `reportQuestionError` (`140`) | `UserAuthGuard` | `questionErrorReportCreateSchema`; `@Throttle(10/60s)` | `:questionId`; submits student question erratum report. | *(No client caller)*; `BACKEND_ONLY` |
| 143 | `GET` | `/v1/practice/questions/:id/related` | `relatedQuestions` (`150`) | `UserAuthGuard` | `200` | `:id`, `?limit`; related/prerequisite questions graph lookup. | *(No client caller)*; `BACKEND_ONLY` |
| 144 | `GET` | `/v1/practice/exams/:examId/intelligence` | `examIntelligence` (`160`) | `UserAuthGuard` | `200` | `:examId`; topic frequency/weightage intelligence summary. | *(No client caller)*; `BACKEND_ONLY` |
| 145 | `POST` | `/v1/practice/sessions` | `createSession` (`165`) | `UserAuthGuard` | `practiceSessionCreateSchema`; `@Throttle(30/60s)` | Creates adaptive drill session. | *(No client caller)*; `BACKEND_ONLY` |
| 146 | `GET` | `/v1/practice/sessions/:id` | `getSession` (`174`) | `UserAuthGuard` | `200` | `:id`; fetches practice session questions/progress. | *(No client caller)*; `BACKEND_ONLY` |
| 147 | `POST` | `/v1/practice/sessions/:id/hint` | `getHint` (`179`) | `UserAuthGuard` | `practiceHintSchema`; `@HttpCode(200)` | `:id`; records/returns hint for question in practice session. | *(No client caller)*; `BACKEND_ONLY` |
| 148 | `POST` | `/v1/practice/sessions/:id/answer` | `submitAnswer` (`189`) | `UserAuthGuard` | `practiceAnswerSubmitSchema`; `@HttpCode(200)` | `:id`; checks/records single-question response in drill mode. | *(No client caller)*; `BACKEND_ONLY` |
| 149 | `POST` | `/v1/practice/sessions/:id/complete` | `completeSession` (`199`) | `UserAuthGuard` | `@HttpCode(200)` | `:id`; completes practice session & awards stats. | *(No client caller)*; `BACKEND_ONLY` |

#### Controller 19: `TournamentsController` (`apps/api/src/tournaments/tournaments.controller.ts`) — 2 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 150 | `GET` | `/v1/tournaments` | `list` (`19`) | Public | `200` | `?group,examId,entryMode`; lists published tournaments (`SCHEDULED`/`LIVE`/`ENDED`/`PUBLISHED`). | `mobile/app/(tabs)/arena.tsx:81`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 151 | `GET` | `/v1/tournaments/:slug` | `detail` (`24`) | Public | `200` | `:slug`; full tournament rules, prizes, eligibility & timeline. | `mobile/app/tournament/[slug]/index.tsx:66`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 20: `AdminTournamentsController` (`apps/api/src/tournaments/tournaments.controller.ts`) — 7 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 152 | `GET` | `/v1/admin/tournaments` | `list` (`35`) | `AdminAuthGuard` + `TOURNAMENT_READ` | `200` | `?status,q`; lists all tournaments including drafts. | `admin/pages/Tournaments.tsx:14`, `Cms.tsx:245`, `Notifications.tsx:47`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 153 | `GET` | `/v1/admin/tournaments/:id` | `get` (`41`) | `AdminAuthGuard` + `TOURNAMENT_READ` | `200` | `:id`; tournament details for editor. | `admin/pages/TournamentEditor.tsx:116`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 154 | `POST` | `/v1/admin/tournaments` | `create` (`47`) | `AdminAuthGuard` + `TOURNAMENT_WRITE` | `tournamentSchema` | Creates new tournament draft. | `admin/pages/TournamentEditor.tsx:130`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 155 | `PUT` | `/v1/admin/tournaments/:id` | `update` (`53`) | `AdminAuthGuard` + `TOURNAMENT_WRITE` | `updateSchema` | `:id`; updates tournament schedule, pricing, prizes, rules. | `admin/pages/TournamentEditor.tsx:131`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 156 | `POST` | `/v1/admin/tournaments/:id/duplicate` | `duplicate` (`59`) | `AdminAuthGuard` + `TOURNAMENT_WRITE` | `201` | `:id`; clones tournament as new draft. | `admin/pages/TournamentEditor.tsx:155`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 157 | `POST` | `/v1/admin/tournaments/:id/transition` | `transition` (`65`) | `AdminAuthGuard` + `TOURNAMENT_WRITE` | `tournamentTransitionSchema` | `:id`; enforces FSM transition (`DRAFT`→`SCHEDULED`→`LIVE`→`ENDED`→`PUBLISHED` / `CANCELLED`). | `admin/pages/TournamentEditor.tsx:145`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 158 | `DELETE` | `/v1/admin/tournaments/:id` | `remove` (`71`) | `AdminAuthGuard` + `TOURNAMENT_WRITE` | `200` | `:id`; deletes draft/unregistered tournament. | `admin/pages/TournamentEditor.tsx:160`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 21: `DuelsController` (`apps/api/src/duels/duels.controller.ts`) — 7 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 159 | `GET` | `/v1/duels/me` | `me` (`22`) | `UserAuthGuard` | `200` | Student ELO rating, rank tier, wins/losses, win streak. | `mobile/components/DuelHub.tsx:25`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 160 | `GET` | `/v1/duels/history` | `history` (`27`) | `UserAuthGuard` | `200` | Recent free & paid duel match history. | `mobile/components/DuelHub.tsx:26`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 161 | `GET` | `/v1/duels/leaderboard` | `leaderboard` (`32`) | `UserAuthGuard` | `200` | Global ELO duel leaderboard. | `mobile/components/DuelHub.tsx:114`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 162 | `GET` | `/v1/duels/paid` | `paidOffers` (`38`) | `UserAuthGuard` | `200` | Active paid coin duel offers (`PaidDuelOffer`) & open waiting rooms. | `mobile/components/CoinDuels.tsx:117`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 163 | `POST` | `/v1/duels/paid/offers/:id/join` | `joinPaid` (`43`) | `UserAuthGuard` | `@Throttle(20/60s)`; `@HttpCode(200)` | `:id`; locks/debits entry stake from student wallet & joins/creates paid duel room. | `mobile/components/CoinDuels.tsx:133`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 164 | `POST` | `/v1/duels/paid/rooms/:id/leave` | `leavePaid` (`50`) | `UserAuthGuard` | `@HttpCode(200)` | `:id`; leaves unstarted paid duel room & refunds escrow stake. | `mobile/app/duels/play.tsx:161`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 165 | `POST` | `/v1/duels/challenge` | `challenge` (`56`) | `UserAuthGuard` | `challengeSchema`; `201` | Creates friend invite code duel room (`DuelInvite`). | `mobile/components/DuelHub.tsx:33`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 22: `AdminDuelsController` (`apps/api/src/duels/duels.controller.ts`) — 10 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 166 | `GET` | `/v1/admin/duels/stats` | `stats` (`69`) | `AdminAuthGuard` + `TOURNAMENT_READ` | `200` | Matchmaking volume, bot vs human counts, coin escrow metrics. | `admin/pages/Duels.tsx:46`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 167 | `GET` | `/v1/admin/duels` | `recent` (`75`) | `AdminAuthGuard` + `TOURNAMENT_READ` | `200` | Recent duel matches audit list. | `admin/pages/Duels.tsx:49`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 168 | `GET` | `/v1/admin/duels/bots` | `personas` (`81`) | `AdminAuthGuard` + `TOURNAMENT_READ` | `200` | Lists `DuelBotPersona` bot accounts & their coin balances. | `admin/pages/Duels.tsx:50`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 169 | `POST` | `/v1/admin/duels/bots` | `create` (`87`) | `AdminAuthGuard` + `CONFIG_WRITE` | `botPersonaSchema` | Creates synthetic duel bot persona + backing wallet. | `admin/pages/Duels.tsx:212`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 170 | `PUT` | `/v1/admin/duels/bots/:id` | `update` (`93`) | `AdminAuthGuard` + `CONFIG_WRITE` | `botPersonaSchema` | `:id`; updates bot ELO/accuracy/status. | `admin/pages/Duels.tsx:212`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 171 | `POST` | `/v1/admin/duels/bots/:id/topup` | `topUp` (`99`) | `AdminAuthGuard` + `CONFIG_WRITE` | `topUpSchema` | `:id`; mints coins into bot persona wallet for paid duels. | `admin/pages/Duels.tsx:53`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 172 | `POST` | `/v1/admin/duels/bots/topup-all` | `topUpAll` (`105`) | `AdminAuthGuard` + `CONFIG_WRITE` | `topUpSchema` | Tops up all active bot wallets atomically. | `admin/pages/Duels.tsx:57`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 173 | `DELETE` | `/v1/admin/duels/bots/:id` | `remove` (`111`) | `AdminAuthGuard` + `CONFIG_WRITE` | `200` | `:id`; deletes/deactivates bot persona. | `admin/pages/Duels.tsx:51`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 174 | `GET` | `/v1/admin/duels/bot-config` | `botConfig` (`117`) | `AdminAuthGuard` + `CONFIG_READ` | `200` | Reads paid-duel bot behavioral & target win-rate config (`duels_bot_config`). | `admin/components/PaidBotControls.tsx:49`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 175 | `PATCH` | `/v1/admin/duels/bot-config` | `updateBotConfig` (`123`) | `AdminAuthGuard` + `CONFIG_WRITE` | `200` | Updates paid-duel bot steering parameters. | `admin/components/PaidBotControls.tsx:89`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 23: `AdminPaidDuelsController` (`apps/api/src/duels/duels.controller.ts`) — 4 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 176 | `GET` | `/v1/admin/paid-duels` | `list` (`139`) | `AdminAuthGuard` + `TOURNAMENT_READ` | `200` | Lists paid duel offers & active/recent escrow rooms. | `admin/pages/PaidDuels.tsx:19`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 177 | `POST` | `/v1/admin/paid-duels` | `create` (`145`) | `AdminAuthGuard` + `TOURNAMENT_WRITE` | `paidDuelOfferSchema` | Creates new paid duel offer tier. | `admin/pages/PaidDuels.tsx:122`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 178 | `PATCH` | `/v1/admin/paid-duels/:id` | `update` (`151`) | `AdminAuthGuard` + `TOURNAMENT_WRITE` | `paidDuelOfferUpdateSchema` | `:id`; updates stake/commission/win-reward/schedule. | `admin/pages/PaidDuels.tsx:21`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 179 | `POST` | `/v1/admin/paid-duels/rooms/:id/cancel` | `cancel` (`157`) | `AdminAuthGuard` + `TOURNAMENT_WRITE` | `@HttpCode(200)` | `:id`; refunds escrow entries; *(note `API-001`: fails to push WS cancel across replicas)*. | `admin/pages/PaidDuels.tsx:25`; `PARTIALLY_IMPLEMENTED` |

#### Controller 24: `ProctorController` (`apps/api/src/proctoring/proctoring.controller.ts`) — 8 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 180 | `GET` | `/v1/proctor/netcheck` | `netcheck` (`37`) | `UserAuthGuard` | `@Throttle(40/60s)`; `200` | `?bytes`; random/zero payload download to test bandwidth before exam start. | `mobile/lib/proctor/netcheck.ts:21,25`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 181 | `POST` | `/v1/proctor/attest/challenge` | `challenge` (`47`) | `UserAuthGuard` | `attestChallengeSchema`; `@Throttle(30/60s)`; `@HttpCode(200)` | Issues 300s Redis-stored nonce challenge for Play Integrity / App Attest. | `mobile/lib/proctor/attest.ts:25`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 182 | `POST` | `/v1/proctor/attempts/:attemptId/reattest` | `reattest` (`55`) | `UserAuthGuard` | Inline `z.object({ challengeId, ... })`; `@Throttle(20/60s)`; `@HttpCode(200)` | `:attemptId`; mid-exam device re-attestation check. | `mobile/lib/proctor/useProctoring.ts:146`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 183 | `POST` | `/v1/proctor/preflight` | `preflight` (`63`) | `UserAuthGuard` | `proctorPreflightSchema`; `@Throttle(20/60s)`; `@HttpCode(200)` | Verifies device attestation + telemetry + environment and returns signed 10-min `preflightToken`. | `mobile/app/exam/check.tsx:211`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 184 | `POST` | `/v1/proctor/attempts/:attemptId/flags` | `flag` (`72`) | `UserAuthGuard` | `FilesInterceptor('files', 4)`; `@Throttle(60/60s)`; `@HttpCode(200)` | `:attemptId`; multipart upload of proctoring violation telemetry + JPEG/audio evidence. | `mobile/lib/proctor/flags.ts:10`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 185 | `POST` | `/v1/proctor/attempts/:attemptId/snapshot` | `snapshot` (`93`) | `UserAuthGuard` | `FileInterceptor('file')`; `@Throttle(30/60s)`; `@HttpCode(200)` | `:attemptId`; periodic webcam/front-camera snapshot upload during active session. | `mobile/lib/proctor/flags.ts:23`, `useProctoring.web.ts:256`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 186 | `GET` | `/v1/proctor/attempts/:attemptId/live-token` | `liveToken` (`103`) | `UserAuthGuard` | `200` | `:attemptId`; fetches LiveKit room publisher token if live watch requested. | `mobile/lib/proctor/live.ts:76`, `live.web.ts:72`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 187 | `GET` | `/v1/proctor/evidence` | `evidence` (`110`) | Signed HMAC URL (`?key,exp,sig`) | `200` (binary stream) | Verifies HMAC-SHA256 expiry + serves evidence JPEG/audio from `PrivateStorageService`. | Signed `<img>`/`<audio>` URL (`Proctoring.tsx`); `IMPLEMENTED_AND_TEST_VERIFIED` |

#### Controller 25: `AdminProctorController` (`apps/api/src/proctoring/proctoring.controller.ts`) — 21 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 188 | `GET` | `/v1/admin/proctor/overview` | `overview` (`137`) | `AdminAuthGuard` + `PROCTOR_VIEW` | `200` | Active sessions, pending flags, LiveKit availability & summary metrics. | `admin/pages/Proctoring.tsx:78`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 189 | `GET` | `/v1/admin/proctor/sessions` | `sessions` (`143`) | `AdminAuthGuard` + `PROCTOR_VIEW` | `200` | `?tournamentId,testId,status,practice`; lists proctor sessions. | `admin/pages/Proctoring.tsx:181`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 190 | `GET` | `/v1/admin/proctor/sessions/:id` | `session` (`149`) | `AdminAuthGuard` + `PROCTOR_VIEW` | `200` | `:id`; session timeline, signed evidence URLs, suspicion score & answer analysis. | `admin/pages/Proctoring.tsx:377`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 191 | `GET` | `/v1/admin/proctor/flags` | `flags` (`155`) | `AdminAuthGuard` + `PROCTOR_VIEW` | `200` | `?status,severity,type,tournamentId,userId,testId,practice`; flag triage queue. | `admin/pages/Proctoring.tsx:360`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 192 | `POST` | `/v1/admin/proctor/flags/:id/review` | `review` (`161`) | `AdminAuthGuard` + `PROCTOR_ACT` | `flagReviewSchema`; `@HttpCode(200)` | `:id`; dismisses/confirms proctoring flag (`DISMISSED`/`CONFIRMED`). | `admin/pages/Proctoring.tsx:301`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 193 | `POST` | `/v1/admin/proctor/sessions/:id/warn` | `warn` (`168`) | `AdminAuthGuard` + `PROCTOR_ACT` | `proctorWarnSchema`; `@HttpCode(200)` | `:id`; emits live `/proctor` socket `warn` message to candidate. | `admin/pages/Proctoring.tsx:586`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 194 | `POST` | `/v1/admin/proctor/sessions/:id/terminate` | `terminate` (`175`) | `AdminAuthGuard` + `PROCTOR_ACT` | `proctorReasonSchema`; `@HttpCode(200)` | `:id`; emits socket `terminate` and force-closes active exam attempt. | `admin/pages/Proctoring.tsx:586`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 195 | `POST` | `/v1/admin/proctor/sessions/:id/block` | `block` (`182`) | `AdminAuthGuard` + `PROCTOR_ACT` | `proctorReasonSchema`; `@HttpCode(200)` | `:id`; locks session (`BLOCKED`) until reinstated or disqualified. | `admin/pages/Proctoring.tsx:586`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 196 | `POST` | `/v1/admin/proctor/sessions/:id/analyse` | `analyse` (`190`) | `AdminAuthGuard` + `PROCTOR_ACT` | `@HttpCode(200)` | `:id`; runs immediate statistical answer-latency & collusion analysis on attempt. | `admin/pages/Proctoring.tsx:381`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 197 | `POST` | `/v1/admin/proctor/analysis/tournaments/:tournamentId` | `analyseTournament` (`198`) | `AdminAuthGuard` + `PROCTOR_ACT` | `@HttpCode(200)` | `:tournamentId`; runs full-tournament cross-candidate collusion scan. | *(No client caller)*; `BACKEND_ONLY` |
| 198 | `POST` | `/v1/admin/proctor/attempts/:attemptId/reinstate` | `reinstate` (`205`) | `AdminAuthGuard` + `PROCTOR_ACT` | Inline `z.object({ reason })`; `@HttpCode(200)` | `:attemptId`; clears disqualified/terminated/blocked state & unlocks candidate. | `admin/pages/Proctoring.tsx:582`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 199 | `POST` | `/v1/admin/proctor/sessions/:id/disqualify` | `disqualify` (`212`) | `AdminAuthGuard` + `PROCTOR_ACT` | `proctorReasonSchema`; `@HttpCode(200)` | `:id`; marks session & attempt `DISQUALIFIED` (excluded from tournament ranks). | `admin/pages/Proctoring.tsx:586`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 200 | `POST` | `/v1/admin/proctor/sessions/:id/ban-device` | `banDevice` (`219`) | `AdminAuthGuard` + `PROCTOR_ACT` | `proctorReasonSchema`; `@HttpCode(200)` | `:id`; inserts hardware fingerprint into `BannedDevice` table. | `admin/pages/Proctoring.tsx:586`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 201 | `GET` | `/v1/admin/proctor/banned-devices` | `banned` (`226`) | `AdminAuthGuard` + `PROCTOR_VIEW` | `200` | Lists hardware device bans (`BannedDevice`). | `admin/pages/Proctoring.tsx:629`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 202 | `POST` | `/v1/admin/proctor/banned-devices/:id/lift` | `lift` (`232`) | `AdminAuthGuard` + `PROCTOR_ACT` | `@HttpCode(200)` | `:id`; lifts hardware device ban. | `admin/pages/Proctoring.tsx:631`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 203 | `POST` | `/v1/admin/proctor/sessions/:id/flags` | `addFlag` (`239`) | `AdminAuthGuard` + `PROCTOR_ACT` | `adminFlagSchema`; `@HttpCode(200)` | `:id`; creates manual proctor observation flag. | `admin/pages/Proctoring.tsx:585`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 204 | `POST` | `/v1/admin/proctor/sessions/:id/evidence` | `capture` (`246`) | `AdminAuthGuard` + `PROCTOR_ACT` | `FileInterceptor('file')`; `@HttpCode(200)` | `:id`; uploads live proctor snapshot captured from Admin WebRTC view. | `admin/components/LiveProctorVideo.tsx:84`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 205 | `POST` | `/v1/admin/proctor/sessions/:id/live` | `live` (`254`) | `AdminAuthGuard` + `PROCTOR_VIEW` | `@HttpCode(200)` | `:id`; issues admin LiveKit viewer token + signals student client to publish video. | `admin/components/LiveProctorVideo.tsx:25`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 206 | `POST` | `/v1/admin/proctor/sessions/:id/live/stop` | `stopLive` (`261`) | `AdminAuthGuard` + `PROCTOR_VIEW` | `@HttpCode(200)` | `:id`; ends admin live-watch session. | `admin/components/LiveProctorVideo.tsx:28,63`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 207 | `GET` | `/v1/admin/proctor/live/status` | `liveStatus` (`268`) | `AdminAuthGuard` + `PROCTOR_VIEW` | `200` | Returns LiveKit integration health & active live-watch counts. | *(No client caller)*; `BACKEND_ONLY` |
| 208 | `POST` | `/v1/admin/proctor/retention/run` | `retention` (`274`) | `AdminAuthGuard` + `PROCTOR_ACT` | `@HttpCode(200)` | Manually triggers proctoring evidence file retention cleanup. | *(No client caller)*; `BACKEND_ONLY` |

#### Controller 26: `WalletController` (`apps/api/src/wallet/wallet.controller.ts`) — 8 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 209 | `GET` | `/v1/wallet` | `me` (`39`) | `UserAuthGuard` | `200` | Coin balance summary (`purchasedCoins`, `earnedCoins`, `heldCoins`, minor freeze flags). | `mobile/components/Wallet.tsx:31`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 210 | `GET` | `/v1/wallet/transactions` | `txns` (`44`) | `UserAuthGuard` | `200` | `?before`; cursor-paginated `WalletTxn` history. | `mobile/app/wallet/index.tsx:30`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 211 | `GET` | `/v1/wallet/packs` | `packs` (`49`) | `UserAuthGuard` | `200` | Active purchasable coin packs (`CoinPack`). | `mobile/app/wallet/topup.tsx:45`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 212 | `POST` | `/v1/wallet/topup` | `topUp` (`54`) | `UserAuthGuard` | `topUpSchema`; `@Throttle(10/60s)`; `@HttpCode(200)` | Initiates Razorpay / Mock payment order for selected coin pack. | `mobile/app/wallet/topup.tsx:72`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 213 | `GET` | `/v1/wallet/rewards` | `rewards` (`87`) | `UserAuthGuard` | `200` | Redeemable rewards catalog (vouchers, UPI cashout, physical merch). | `mobile/components/Wallet.tsx:35`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 214 | `POST` | `/v1/wallet/redeem` | `redeem` (`92`) | `UserAuthGuard` | `redeemSchema`; `@Throttle(10/60s)`; `@HttpCode(200)` | Places redemption request; holds/debits coins & reserves voucher code if instant. | `mobile/app/wallet/reward/[id].tsx:77`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 215 | `GET` | `/v1/wallet/redemptions` | `redemptions` (`99`) | `UserAuthGuard` | `200` | Student redemption orders & statuses. | `mobile/app/wallet/redemptions.tsx:24`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 216 | `POST` | `/v1/wallet/redemptions/:id/cancel` | `cancel` (`104`) | `UserAuthGuard` | `@HttpCode(200)` | `:id`; cancels pending redemption & returns held coins. | `mobile/app/wallet/redemptions.tsx:58`; `IMPLEMENTED_AND_TEST_VERIFIED` |

#### Controller 27: `AdminWalletController` (`apps/api/src/wallet/wallet.controller.ts`) — 19 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 217 | `GET` | `/v1/admin/wallet/overview` | `overview` (`121`) | `AdminAuthGuard` + `WALLET_READ` | `200` | Coin economy circulation totals, liabilities & pending redemptions. | `admin/pages/Wallet.tsx:26`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 218 | `GET` | `/v1/admin/wallet/packs` | `packs` (`129`) | `AdminAuthGuard` + `WALLET_READ` | `200` | Lists all coin top-up packs. | `admin/pages/Wallet.tsx:348`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 219 | `POST` | `/v1/admin/wallet/packs` | `createPack` (`135`) | `AdminAuthGuard` + `WALLET_WRITE` | `coinPackSchema` | Creates coin top-up pack. | `admin/pages/Wallet.tsx:354`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 220 | `PUT` | `/v1/admin/wallet/packs/:id` | `updatePack` (`143`) | `AdminAuthGuard` + `WALLET_WRITE` | `coinPackSchema` | `:id`; updates coin pack pricing/bonus. | `admin/pages/Wallet.tsx:354`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 221 | `DELETE` | `/v1/admin/wallet/packs/:id` | `deletePack` (`153`) | `AdminAuthGuard` + `WALLET_WRITE` | `200` | `:id`; deletes/deactivates coin pack. | *(No client caller)*; `BACKEND_ONLY` |
| 222 | `GET` | `/v1/admin/wallet/rewards` | `rewards` (`164`) | `AdminAuthGuard` + `WALLET_READ` | `200` | Lists wallet rewards & voucher inventory counts. | `admin/pages/Wallet.tsx:192`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 223 | `POST` | `/v1/admin/wallet/rewards` | `createReward` (`180`) | `AdminAuthGuard` + `WALLET_WRITE` | `rewardSchema` | Creates reward catalog item. | `admin/pages/Wallet.tsx:238`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 224 | `PUT` | `/v1/admin/wallet/rewards/:id` | `updateReward` (`188`) | `AdminAuthGuard` + `WALLET_WRITE` | `rewardSchema` | `:id`; updates reward catalog item. | `admin/pages/Wallet.tsx:238`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 225 | `POST` | `/v1/admin/wallet/rewards/image` | `image` (`199`) | `AdminAuthGuard` + `WALLET_WRITE` | `FileInterceptor('file')` | Uploads reward thumbnail image. | `admin/pages/Wallet.tsx:248`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 226 | `GET` | `/v1/admin/wallet/rewards/:id/codes` | `codes` (`207`) | `AdminAuthGuard` + `WALLET_WRITE` | `200` | `:id`; lists voucher inventory codes for reward. | `admin/pages/Wallet.tsx:304`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 227 | `POST` | `/v1/admin/wallet/rewards/:id/codes` | `addCodes` (`218`) | `AdminAuthGuard` + `WALLET_WRITE` | `voucherCodesSchema` | `:id`; bulk imports voucher codes for reward. | `admin/pages/Wallet.tsx:325`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 228 | `DELETE` | `/v1/admin/wallet/rewards/:id/codes/unused` | `clearCodes` (`232`) | `AdminAuthGuard` + `WALLET_WRITE` | `200` | `:id`; purges unassigned voucher codes. | `admin/pages/Wallet.tsx:326`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 229 | `GET` | `/v1/admin/wallet/redemptions` | `redemptions` (`242`) | `AdminAuthGuard` + `WALLET_READ` | `200` | `?status,kind,userId`; lists redemption fulfillment queue. | `admin/pages/Wallet.tsx:83`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 230 | `POST` | `/v1/admin/wallet/redemptions/:id/action` | `act` (`248`) | `AdminAuthGuard` + `WALLET_WRITE` | `redemptionActionSchema`; `@HttpCode(200)` | `:id`; fulfills/approves/rejects redemption & releases/refunds hold. | `admin/pages/Wallet.tsx:140`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 231 | `GET` | `/v1/admin/wallet/redemptions/shipping.csv` | `shippingCsv` (`256`) | `AdminAuthGuard` + `WALLET_WRITE` | `200` (`text/csv`) | Exports approved physical merch shipping labels CSV. | `admin/pages/Wallet.tsx:88`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 232 | `GET` | `/v1/admin/wallet/users/:userId` | `user` (`275`) | `AdminAuthGuard` + `WALLET_READ` | `200` | `:userId`; user wallet balances & full `WalletTxn` history. | `admin/pages/Wallet.tsx:429`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 233 | `POST` | `/v1/admin/wallet/users/:userId/adjust` | `adjust` (`281`) | `AdminAuthGuard` + `WALLET_WRITE` | `walletAdjustSchema`; `@HttpCode(200)` | `:userId`; manual admin credit/debit adjustment. | `admin/pages/Wallet.tsx:432`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 234 | `POST` | `/v1/admin/wallet/users/:userId/freeze` | `freeze` (`288`) | `AdminAuthGuard` + `WALLET_WRITE` | `walletFreezeSchema`; `@HttpCode(200)` | `:userId`; freezes/unfreezes wallet redemptions & transfers. | `admin/pages/Wallet.tsx:441`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 235 | `GET` | `/v1/admin/wallet/transactions` | `transactions` (`296`) | `AdminAuthGuard` + `WALLET_READ` | `200` | `?type`; global latest wallet ledger entries filter. | *(No client caller)*; `BACKEND_ONLY` |

#### Controller 28: `ReferralController` (`apps/api/src/referral/referral.controller.ts`) — 3 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 236 | `GET` | `/v1/referral/stats` | `stats` (`18`) | `UserAuthGuard` | `200` | Student referral code, 3-tier downline counts & earned commissions. | `mobile/app/wallet/referral.tsx:78`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 237 | `POST` | `/v1/referral/claim` | `claim` (`24`) | `UserAuthGuard` | `claimSchema`; `@Throttle(5/60s)`; `201` | Retroactively binds referrer (`referralGraph` BFS cycle check + welcome coins). | `mobile/app/wallet/referral.tsx:84`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 238 | `GET` | `/v1/referral/admin/stats` | `adminStats` (`31`) | `AdminAuthGuard` + `WALLET_READ` | `200` | Top referrers & platform referral payout stats. | `admin/pages/Wallet.tsx:515`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 29: `AdminAiController` (`apps/api/src/ai/ai.controller.ts`) — 10 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 239 | `GET` | `/v1/admin/ai/models` | `models` (`125`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | Lists available Coarena LLM models & configured status. | *(No client caller)*; `BACKEND_ONLY` |
| 240 | `POST` | `/v1/admin/ai/generate-questions` | `generateQuestions` (`131`) | `AdminAuthGuard` + `CONTENT_WRITE` | `aiGenerateQuestionsSchema` | Generates exam-grade bilingual MCQs/numerical questions via Coarena. | `admin/components/AiQuestionGeneratorModal.tsx:61`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 241 | `POST` | `/v1/admin/ai/enhance-question` | `enhanceQuestion` (`180`) | `AdminAuthGuard` + `CONTENT_WRITE` | `aiEnhanceQuestionSchema` | Generates explanations/formatting/Hindi translations for a question. | `admin/pages/QuestionEditor.tsx:2746`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 242 | `POST` | `/v1/admin/ai/proctoring-summary` | `proctoringSummary` (`193`) | `AdminAuthGuard` + `PROCTOR_VIEW` | `proctoringSummarySchema` | AI natural-language risk narrative for a proctoring session. | *(No client caller)*; `BACKEND_ONLY` |
| 243 | `POST` | `/v1/admin/ai/classify-batch` | `classifyBatch` (`205`) | `AdminAuthGuard` + `CONTENT_WRITE` | `classifyBatchSchema` | Batch AI taxonomy classification of question IDs. | `admin/lib/question-bank.ts:1005`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 244 | `POST` | `/v1/admin/ai/solutions-batch` | `solutionsBatch` (`225`) | `AdminAuthGuard` + `CONTENT_WRITE` | `solutionsBatchSchema` | Batch AI step-by-step solution generation. | `admin/lib/question-bank.ts:1007`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 245 | `POST` | `/v1/admin/ai/translate-batch` | `translateBatch` (`246`) | `AdminAuthGuard` + `CONTENT_WRITE` | `translateBatchSchema` | Batch English→Hindi translation staged into review queue. | `admin/lib/question-bank.ts:1009`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 246 | `GET` | `/v1/admin/ai/translations` | `getTranslationQueue` (`272`) | `AdminAuthGuard` + `CONTENT_READ` | `translationQueueQuerySchema` | Fetches pending/approved AI Hindi translations queue. | `admin/lib/question-bank.ts:1015`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 247 | `POST` | `/v1/admin/ai/translations/:id/review` | `reviewTranslation` (`285`) | `AdminAuthGuard` + `CONTENT_REVIEW` | `reviewTranslationSchema` | `:id`; approves/edits/rejects AI Hindi translation. | `admin/lib/question-bank.ts:1018`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 248 | `POST` | `/v1/admin/ai/link-relations/:id` | `linkRelations` (`295`) | `AdminAuthGuard` + `CONTENT_WRITE` | `linkRelationsSchema` | `:id`; AI-suggested similar/conceptually related question linking. | `admin/lib/question-bank.ts:1022`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 30: `StudentAiController` (`apps/api/src/ai/ai.controller.ts`) — 3 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 249 | `POST` | `/v1/student/ai/explain/:questionId` | `explain` (`391`) | `UserAuthGuard` | `aiExplainQuestionSchema`; `@Throttle(12/60s)` | `:questionId`; BOLA-guarded student AI explanation (requires submitted/practiced attempt). | *(No client caller)*; `BACKEND_ONLY` |
| 250 | `POST` | `/v1/student/ai/hint/:questionId` | `hint` (`418`) | `UserAuthGuard` | `studentHintSchema`; `@Throttle(12/60s)` | `:questionId`; BOLA-guarded AI hint during practice/review. | *(No client caller)*; `BACKEND_ONLY` |
| 251 | `POST` | `/v1/student/ai/page-guide` | `pageGuide` (`442`) | `UserAuthGuard` | `studentPageGuideSchema`; `@Throttle(20/60s)` | AI contextual study guide assistant for current screen. | *(No client caller)*; `BACKEND_ONLY` |

#### Controller 31: `AdminQuestionsController` (`apps/api/src/questions/questions.controller.ts`) — 31 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 252 | `GET` | `/v1/admin/questions/import/template` | `template` (`216`) | `AdminAuthGuard` + `CONTENT_WRITE` | `200` (CSV/JSON download) | `?format`; downloads sample question import template. | `admin/pages/Import.tsx:1873,1876`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 253 | `GET` | `/v1/admin/questions/import` | `importList` (`229`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | Lists legacy bulk CSV/JSON import batches. | `admin/pages/Import.tsx:1811`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 254 | `GET` | `/v1/admin/questions/import/:id` | `importGet` (`235`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | `:id`; inspects import batch preview rows & validation errors. | `admin/pages/Import.tsx:1873,1876`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 255 | `POST` | `/v1/admin/questions/import/validate` | `validate` (`241`) | `AdminAuthGuard` + `CONTENT_WRITE` | `FileFieldsInterceptor([file, zip])` | Validates uploaded question CSV/JSON + optional image zip bundle. | `admin/pages/Import.tsx:1819`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 256 | `POST` | `/v1/admin/questions/import/:id/commit` | `importCommit` (`254`) | `AdminAuthGuard` + `CONTENT_WRITE` | `201` | `:id`; commits validated import batch into `Question` bank. | `admin/pages/Import.tsx:1844`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 257 | `POST` | `/v1/admin/questions/import/:id/rollback` | `importRollback` (`260`) | `AdminAuthGuard` + `CONTENT_WRITE` | `201` | `:id`; rolls back uncommitted/clean legacy import batch. | `admin/pages/Import.tsx:1854`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 258 | `POST` | `/v1/admin/questions/images` | `uploadImage` (`268`) | `AdminAuthGuard` + `CONTENT_WRITE` | `FileInterceptor('file')` | Uploads question/option/solution diagram image (`StorageService`). | `admin/lib/question-bank.ts:897`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 259 | `GET` | `/v1/admin/questions/summary` | `summary` (`278`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | Counts by status, translation, taxonomy classification, verification & license. | `admin/lib/question-bank.ts:873`, `Import.tsx:570`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 260 | `GET` | `/v1/admin/questions/duplicates` | `duplicates` (`284`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | `?mode,page,pageSize`; finds duplicate content hashes / multi-source clusters. | `admin/lib/question-bank.ts:910`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 261 | `POST` | `/v1/admin/questions/duplicates/merge` | `mergeDuplicates` (`291`) | `AdminAuthGuard` + `CONTENT_WRITE` | `mergeDuplicatesSchema` | Merges duplicate questions onto canonical question ID. | `admin/lib/question-bank.ts:913`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 262 | `POST` | `/v1/admin/questions/duplicates/resolve` | `resolveDuplicates` (`297`) | `AdminAuthGuard` + `CONTENT_WRITE` | `resolveDuplicatesSchema` | Resolves duplicate clusters (`MERGE`/`MARK_DISTINCT`/`UNLINK`). | `admin/lib/question-bank.ts:922`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 263 | `GET` | `/v1/admin/questions/analytics` | `analytics` (`303`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | `?examId,subjectId,minAttempts,limit`; IRT/p-value & discrimination stats. | `admin/lib/question-bank.ts:924`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 264 | `GET` | `/v1/admin/questions/passages` | `listPassages` (`321`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | `?q,subjectId,page,pageSize`; comprehension passages library. | `admin/lib/question-bank.ts:926`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 265 | `GET` | `/v1/admin/questions/passages/:passageId` | `getPassage` (`333`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | `:passageId`; single passage + linked child questions. | `admin/lib/question-bank.ts:927` *(wrapper only; 0 UI callers)*; `BACKEND_ONLY` |
| 266 | `POST` | `/v1/admin/questions/passages` | `createPassage` (`339`) | `AdminAuthGuard` + `CONTENT_WRITE` | `questionPassageSchema` | Creates comprehension passage. | `admin/lib/question-bank.ts:929`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 267 | `PUT` | `/v1/admin/questions/passages/:passageId` | `updatePassage` (`345`) | `AdminAuthGuard` + `CONTENT_WRITE` | `questionPassageUpdateSchema` | `:passageId`; updates comprehension passage. | `admin/lib/question-bank.ts:931`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 268 | `DELETE` | `/v1/admin/questions/passages/:passageId` | `deletePassage` (`355`) | `AdminAuthGuard` + `CONTENT_WRITE` | `200` | `:passageId`; deletes comprehension passage. | `admin/lib/question-bank.ts:933`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 269 | `GET` | `/v1/admin/questions/error-reports` | `listErrorReports` (`361`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | `?status,questionId,reasonCode,q,page,pageSize`; student errata queue. | `admin/lib/question-bank.ts:941`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 270 | `POST` | `/v1/admin/questions/error-reports/:reportId/resolve` | `resolveErrorReport` (`375`) | `AdminAuthGuard` + `CONTENT_WRITE` | `questionErrorReportResolveSchema` | `:reportId`; resolves/dismisses student question error report. | `admin/lib/question-bank.ts:943`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 271 | `POST` | `/v1/admin/questions/bulk-licence` | `bulkLicence` (`387`) | `AdminAuthGuard` + `CONTENT_WRITE` | `bulkLicenceSchema` | Bulk updates licensing status across question IDs. | `admin/lib/question-bank.ts:891`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 272 | `POST` | `/v1/admin/questions/bulk-classify` | `bulkClassify` (`393`) | `AdminAuthGuard` + `CONTENT_WRITE` | `bulkClassifySchema` | Bulk assigns subject/chapter/topic taxonomy tags. | `admin/lib/question-bank.ts:893`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 273 | `POST` | `/v1/admin/questions/review` | `bulkReview` (`399`) | `AdminAuthGuard` + `CONTENT_WRITE` | `bulkReviewSchema` | Bulk approves/rejects/publishes question workflow states. | `admin/lib/question-bank.ts:889`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 274 | `GET` | `/v1/admin/questions` | `list` (`405`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | 22 query filters (`q,status,examId,subjectId,chapterId,topicId,subtopicId,difficulty,type,licenceStatus,contentVerified,publishEligible,hasSolution,missingHindi,translationStatus,classificationStatus,hasImages,importBatchId,importJobId,cursor,page,pageSize`). | `admin/lib/question-bank.ts:875`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 275 | `GET` | `/v1/admin/questions/:id` | `get` (`460`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | `:id`; full question detail, versions, classifications & relations. | `admin/lib/question-bank.ts:876`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 276 | `GET` | `/v1/admin/questions/:id/versions/:version` | `version` (`466`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | `:id,:version`; historical JSON snapshot for question revision. | `admin/lib/question-bank.ts:879`, `QuestionEditor.tsx:2259`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 277 | `POST` | `/v1/admin/questions` | `create` (`472`) | `AdminAuthGuard` + `CONTENT_WRITE` | `adminQuestionInputSchema` | Creates new question + version v1 + optional taxonomy links. | `admin/lib/question-bank.ts:882`, `TestEditor.tsx:308`, `AiQuestionGeneratorModal.tsx:93`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 278 | `PUT` | `/v1/admin/questions/:id` | `update` (`478`) | `AdminAuthGuard` + `CONTENT_WRITE` | `adminQuestionInputSchema` | `:id`; updates question and records incremented `QuestionVersion`. | `admin/lib/question-bank.ts:884`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 279 | `POST` | `/v1/admin/questions/:id/review` | `review` (`484`) | `AdminAuthGuard` + `CONTENT_WRITE` | `questionReviewSchema` | `:id`; single-question editorial workflow transition. | `admin/lib/question-bank.ts:887`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 280 | `POST` | `/v1/admin/questions/:id/relations` | `addRelation` (`495`) | `AdminAuthGuard` + `CONTENT_WRITE` | `questionRelationBodySchema` | `:id`; creates directed/undirected `QuestionRelation`. | `admin/lib/question-bank.ts:902`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 281 | `DELETE` | `/v1/admin/questions/:id/relations/:relationId` | `removeRelation` (`517`) | `AdminAuthGuard` + `CONTENT_WRITE` | `200` | `:id,:relationId`; removes question relation link. | `admin/lib/question-bank.ts:904`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 282 | `DELETE` | `/v1/admin/questions/:id` | `remove` (`523`) | `AdminAuthGuard` + `CONTENT_WRITE` | `200` | `:id`; archives/deletes unused question. | `admin/lib/question-bank.ts:885`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 32: `ImportJobsController` (`apps/api/src/questions/import-jobs.controller.ts`) — 12 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 283 | `GET` | `/v1/admin/import-jobs` | `listJobs` (`73`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | Lists staged bulk question bank ingestion jobs (`ImportJob`). | `admin/lib/question-bank.ts:960`, `Import.tsx:508`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 284 | `POST` | `/v1/admin/import-jobs/inventory` | `inventory` (`79`) | `AdminAuthGuard` + `CONTENT_READ` | `sourceDirBodySchema` | Scans server import dataset folder (`docs/question-bank/` or configured source) for files. | `admin/lib/question-bank.ts:967`, `Import.tsx:566`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 285 | `POST` | `/v1/admin/import-jobs/classify` | `classify` (`85`) | `AdminAuthGuard` + `CONTENT_READ` | `classifyBodySchema` | Runs dry-run taxonomy/exam classification on source files. | `admin/lib/question-bank.ts:969`, `Import.tsx:585`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 286 | `POST` | `/v1/admin/import-jobs/verify` | `verify` (`94`) | `AdminAuthGuard` + `CONTENT_READ` | `verifyBodySchema` | Verifies parsed dataset schema, options, hashes & media links. | `admin/lib/question-bank.ts:971`, `Import.tsx:690`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 287 | `POST` | `/v1/admin/import-jobs/sync-taxonomy` | `syncTaxonomy` (`100`) | `AdminAuthGuard` + `CONTENT_WRITE` | `syncTaxonomyBodySchema` | Pre-creates missing exams/subjects/chapters/topics from dataset manifest. | `admin/lib/question-bank.ts:976`, `Import.tsx:596`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 288 | `POST` | `/v1/admin/import-jobs/stage` | `stage` (`112`) | `AdminAuthGuard` + `CONTENT_WRITE` | `stageJobBodySchema` | Persists staged `ImportJob` + `ImportJobRow` batch ready for commit. | `admin/lib/question-bank.ts:987`, `Import.tsx:613`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 289 | `GET` | `/v1/admin/import-jobs/:id` | `getJob` (`127`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | `:id`; reads job progress & counters. | `admin/lib/question-bank.ts:961`, `Import.tsx:529`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 290 | `GET` | `/v1/admin/import-jobs/:id/rows` | `listJobRows` (`133`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | `:id`, `?status,disposition,page,pageSize`; paginated staged rows. | `admin/pages/Import.tsx:546`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 291 | `POST` | `/v1/admin/import-jobs/:id/commit` | `commitJob` (`151`) | `AdminAuthGuard` + `CONTENT_WRITE` | `commitJobBodySchema` | `:id`; starts/runs batch commit into `Question` bank. | `admin/lib/question-bank.ts:992`, `Import.tsx:638`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 292 | `POST` | `/v1/admin/import-jobs/:id/resume` | `resumeJob` (`166`) | `AdminAuthGuard` + `CONTENT_WRITE` | `commitJobBodySchema` | `:id`; resumes paused/partial import job commit. | `admin/lib/question-bank.ts:994`, `Import.tsx:638`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 293 | `POST` | `/v1/admin/import-jobs/:id/pause` | `pauseJob` (`181`) | `AdminAuthGuard` + `CONTENT_WRITE` | `201` | `:id`; pauses in-flight import job commit. | `admin/lib/question-bank.ts:996`, `Import.tsx:676`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 294 | `POST` | `/v1/admin/import-jobs/:id/rollback` | `rollbackJob` (`187`) | `AdminAuthGuard` + `CONTENT_WRITE` | `201` | `:id`; deletes questions imported exclusively by this job. | `admin/lib/question-bank.ts:999`, `Import.tsx:709`; `IMPLEMENTED_SOURCE_VERIFIED` |


### 4.3 Admin Auth, Core Operations & Enterprise Control-Plane (13 Controllers, 167 Endpoints)

#### Controller 33: `AdminAuthController` (`apps/api/src/admin/admin.controller.ts`) — 4 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 295 | `POST` | `/v1/admin/auth/login` | `login` (`89`) | Public | `adminLoginSchema`; `@Throttle(5/60s)`; `@HttpCode(200)` | Admin email/password bcrypt auth with 5-fail/15m Redis lockout (`admin-login-fail:*`). | `admin/lib/api.ts:291`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 296 | `POST` | `/v1/admin/auth/refresh` | `refresh` (`111`) | Public | `refreshSchema`; `@HttpCode(200)` | Rotates admin refresh token (`kind='admin'`) with 10s reuse grace window. | `admin/lib/api.ts:162`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 297 | `POST` | `/v1/admin/auth/logout` | `logout` (`120`) | Public | `refreshSchema`; `@HttpCode(204)` | Revokes admin refresh token chain. | `admin/lib/api.ts:307`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 298 | `GET` | `/v1/admin/auth/me` | `me` (`126`) | `AdminAuthGuard` | `200` | Returns active admin profile, role & expanded 36-permission list. | *(No client caller)*; `BACKEND_ONLY` |

#### Controller 34: `AdminController` (`apps/api/src/admin/admin.controller.ts`) — 9 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 299 | `GET` | `/v1/admin/dashboard` | `dashboard` (`148`) | `AdminAuthGuard` + `DASHBOARD_VIEW` | `200` | Executive KPI summary: users, orders, active attempts, revenue, alerts & recent signups. | `admin/pages/Dashboard.tsx:47`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 300 | `GET` | `/v1/admin/admins` | `listAdmins` (`206`) | `AdminAuthGuard` + `ADMINS_MANAGE` | `200` | Lists admin accounts & roles. | `admin/pages/Admins.tsx:16`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 301 | `POST` | `/v1/admin/admins` | `createAdmin` (`213`) | `AdminAuthGuard` + `ADMINS_MANAGE` | `adminCreateSchema` | Creates new admin account & assigns RBAC role. | `admin/pages/Admins.tsx:83`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 302 | `PATCH` | `/v1/admin/admins/:id` | `updateAdmin` (`226`) | `AdminAuthGuard` + `ADMINS_MANAGE` | `adminUpdateSchema` | `:id`; updates admin role, password, or active status. | `admin/pages/Admins.tsx:18`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 303 | `GET` | `/v1/admin/users` | `listUsers` (`251`) | `AdminAuthGuard` + `USERS_READ` | `200` | `?q,page,pageSize`; paginated student search directory. | `admin/pages/Users.tsx:62`, `Wallet.tsx:409`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 304 | `GET` | `/v1/admin/users/:id` | `getUser` (`274`) | `AdminAuthGuard` + `USERS_READ` | `200` | `:id`; comprehensive student profile, wallet, attempts, orders, tickets & flags. | `admin/pages/Users.tsx:127`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 305 | `PATCH` | `/v1/admin/users/:id/status` | `setUserStatus` (`418`) | `AdminAuthGuard` + `USERS_WRITE` | `userStatusSchema` | `:id`; toggles `ACTIVE` / `SUSPENDED` / `BANNED` and increments/revokes session access. | `admin/pages/Users.tsx:143`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 306 | `POST` | `/v1/admin/client-telemetry` | `recordClientTelemetry` (`443`) | `AdminAuthGuard` *(No `@RequirePermission` — Quirk `API-009`)* | `clientTelemetrySchema`; `@Throttle(60/60s)`; `@HttpCode(202)` | Ingests Admin SPA runtime JS errors & latency telemetry into `AuditLog`. | `admin/lib/api.ts:22,23`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 307 | `GET` | `/v1/admin/audit` | `auditLog` (`471`) | `AdminAuthGuard` + `AUDIT_READ` | `200` | `?entityType,entityId,actorId,action,q,page,pageSize`; paginated `AuditLog` explorer. | `admin/pages/Audit.tsx:71`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 35: `AdminTestsController` (`apps/api/src/admin/admin-ops.controller.ts`) — 8 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 308 | `GET` | `/v1/admin/tests` | `list` (`49`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | `?status,q,kind`; lists mock/practice/tournament test blueprints. | `admin/pages/Tests.tsx:25`, `Store.tsx:1854`, `TournamentEditor.tsx:105`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 309 | `POST` | `/v1/admin/tests/assemble` | `assemble` (`55`) | `AdminAuthGuard` + `CONTENT_WRITE` | `assembleSchema` | Auto-assembles balanced question paper from blueprints & difficulty quotas. | `admin/pages/TestEditor.tsx:310`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 310 | `GET` | `/v1/admin/tests/:id` | `get` (`61`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | `:id`; loads test paper sections, marking rules & questions. | `admin/pages/TestEditor.tsx:81`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 311 | `POST` | `/v1/admin/tests` | `create` (`67`) | `AdminAuthGuard` + `CONTENT_WRITE` | `testSchema` | Creates new test blueprint. | `admin/pages/TestEditor.tsx:130`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 312 | `PUT` | `/v1/admin/tests/:id` | `update` (`73`) | `AdminAuthGuard` + `CONTENT_WRITE` | `testSchema` | `:id`; updates sections, negative marking, shuffle & question order. | `admin/pages/TestEditor.tsx:130`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 313 | `POST` | `/v1/admin/tests/:id/status` | `status` (`79`) | `AdminAuthGuard` + `CONTENT_REVIEW` | `statusSchema` | `:id`; publishes/archives test after verifying all linked questions are publish-eligible. | `admin/pages/TestEditor.tsx:138`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 314 | `POST` | `/v1/admin/tests/:id/duplicate` | `duplicate` (`85`) | `AdminAuthGuard` + `CONTENT_WRITE` | `201` | `:id`; duplicates test structure & question selections as draft. | `admin/pages/TestEditor.tsx:144`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 315 | `DELETE` | `/v1/admin/tests/:id` | `remove` (`91`) | `AdminAuthGuard` + `CONTENT_WRITE` | `200` | `:id`; removes unused test blueprint. | `admin/pages/TestEditor.tsx:145`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 36: `AdminStoreController` (`apps/api/src/admin/admin-ops.controller.ts`) — 20 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 316 | `POST` | `/v1/admin/store/series/image` | `seriesImage` (`108`) | `AdminAuthGuard` + `STORE_WRITE` | `FileInterceptor('file')` | Uploads test series cover artwork. | `admin/pages/Store.tsx:1067,1843`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 317 | `GET` | `/v1/admin/store/series` | `list` (`116`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | Lists all store test series & pricing. | `admin/pages/Store.tsx:268`, `Cms.tsx:246`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 318 | `GET` | `/v1/admin/store/series/:id` | `get` (`122`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | `:id`; series configuration & attached tests. | `admin/pages/Store.tsx:1853`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 319 | `POST` | `/v1/admin/store/series` | `create` (`128`) | `AdminAuthGuard` + `STORE_WRITE` | `seriesSchema` | Creates test series bundle. | `admin/pages/Store.tsx:1878`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 320 | `PUT` | `/v1/admin/store/series/:id` | `update` (`134`) | `AdminAuthGuard` + `STORE_WRITE` | `seriesSchema` | `:id`; updates series metadata, tests & pricing. | `admin/pages/Store.tsx:1878`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 321 | `POST` | `/v1/admin/store/series/:id/status` | `status` (`140`) | `AdminAuthGuard` + `STORE_WRITE` | `statusSchema` | `:id`; transitions series `DRAFT`/`PUBLISHED`/`ARCHIVED`. | `admin/pages/Store.tsx:1886`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 322 | `POST` | `/v1/admin/store/series/:id/grant` | `grant` (`146`) | `AdminAuthGuard` + `STORE_WRITE` | `grantSchema` | `:id`; manually grants complimentary series access to student by email. | `admin/pages/Store.tsx:1889`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 323 | `GET` | `/v1/admin/store/coupons` | `coupons` (`152`) | `AdminAuthGuard` + `FINANCE_READ` | `200` | Lists promo coupon codes & redemption stats. | `admin/pages/Store.tsx:269`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 324 | `POST` | `/v1/admin/store/coupons` | `createCoupon` (`162`) | `AdminAuthGuard` + `STORE_WRITE` | `couponSchema` | Creates promo discount coupon. | `admin/pages/Store.tsx:1791`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 325 | `PUT` | `/v1/admin/store/coupons/:id` | `updateCoupon` (`173`) | `AdminAuthGuard` + `STORE_WRITE` | `couponSchema` | `:id`; updates coupon rules/caps/expiry. | `admin/pages/Store.tsx:1791`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 326 | `GET` | `/v1/admin/store/sections` | `sections` (`183`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | Lists storefront discovery section blocks. | `admin/pages/Store.tsx:276`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 327 | `PUT` | `/v1/admin/store/sections` | `updateSections` (`189`) | `AdminAuthGuard` + `STORE_WRITE` | `storeSectionUpdateSchema` | Updates storefront section merchandising order. | `admin/pages/Store.tsx:302`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 328 | `GET` | `/v1/admin/store/collections` | `collections` (`195`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | Lists curated series collections. | `admin/pages/Store.tsx:270`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 329 | `POST` | `/v1/admin/store/collections` | `createCollection` (`201`) | `AdminAuthGuard` + `STORE_WRITE` | `storeCollectionSchema` | Creates curated collection. | `admin/pages/Store.tsx:1694`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 330 | `PUT` | `/v1/admin/store/collections/:id` | `updateCollection` (`207`) | `AdminAuthGuard` + `STORE_WRITE` | `storeCollectionSchema` | `:id`; updates curated collection. | `admin/pages/Store.tsx:1693`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 331 | `DELETE` | `/v1/admin/store/collections/:id` | `deleteCollection` (`213`) | `AdminAuthGuard` + `STORE_WRITE` | `200` | `:id`; deletes collection. | `admin/pages/Store.tsx:322`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 332 | `GET` | `/v1/admin/store/discount-events` | `discountEvents` (`219`) | `AdminAuthGuard` + `CONTENT_READ` | `200` | Lists scheduled flash-sale / promotional discount campaigns. | `admin/pages/Store.tsx:273`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 333 | `POST` | `/v1/admin/store/discount-events` | `createDiscountEvent` (`225`) | `AdminAuthGuard` + `STORE_WRITE` | `storeDiscountEventSchema` | Creates scheduled store discount event. | `admin/pages/Store.tsx:1083`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 334 | `PUT` | `/v1/admin/store/discount-events/:id` | `updateDiscountEvent` (`234`) | `AdminAuthGuard` + `STORE_WRITE` | `storeDiscountEventSchema` | `:id`; updates discount event percentages/dates. | `admin/pages/Store.tsx:328,1082`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 335 | `DELETE` | `/v1/admin/store/discount-events/:id` | `deleteDiscountEvent` (`244`) | `AdminAuthGuard` + `STORE_WRITE` | `200` | `:id`; removes discount event. | `admin/pages/Store.tsx:336`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 37: `AdminFinanceController` (`apps/api/src/admin/admin-ops.controller.ts`) — 9 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 336 | `GET` | `/v1/admin/finance/summary` | `summary` (`260`) | `AdminAuthGuard` + `FINANCE_READ` | `200` | Gross revenue, net refunds, pending orders & coin liability metrics. | `admin/pages/Finance.tsx:66`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 337 | `GET` | `/v1/admin/finance/orders` | `orders` (`271`) | `AdminAuthGuard` + `FINANCE_READ` | `200` | `?status,q,page,pageSize`; paginated orders table. | `admin/pages/Finance.tsx:105`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 338 | `GET` | `/v1/admin/finance/orders/:id` | `order` (`286`) | `AdminAuthGuard` + `FINANCE_READ` | `200` | `:id`; detailed order + ledger + refund audit trace. | `admin/pages/Finance.tsx:287`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 339 | `POST` | `/v1/admin/finance/orders/:id/refund` | `refund` (`295`) | `AdminAuthGuard` + `FINANCE_WRITE` | `refundRequestSchema` | `:id`; initiates admin refund request (`Refund`) on settled order. | `admin/pages/Finance.tsx:291`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 340 | `GET` | `/v1/admin/finance/refunds` | `refunds` (`301`) | `AdminAuthGuard` + `FINANCE_READ` | `200` | `?status`; lists pending/processed refunds. | `admin/pages/Finance.tsx:156`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 341 | `POST` | `/v1/admin/finance/refunds/:id/approve` | `approve` (`312`) | `AdminAuthGuard` + `FINANCE_WRITE` | `201` | `:id`; executes Razorpay gateway refund + reverses entitlements/coins. | `admin/pages/Finance.tsx:158`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 342 | `POST` | `/v1/admin/finance/refunds/:id/reject` | `reject` (`318`) | `AdminAuthGuard` + `FINANCE_WRITE` | `reasonSchema` | `:id`; rejects pending refund request. | `admin/pages/Finance.tsx:158`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 343 | `GET` | `/v1/admin/finance/ledger` | `ledgerEntries` (`324`) | `AdminAuthGuard` + `FINANCE_READ` | `200` | `?account,page`; double-entry `LedgerEntry` journal browser. | `admin/pages/Finance.tsx:221`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 344 | `GET` | `/v1/admin/finance/webhooks` | `webhooks` (`337`) | `AdminAuthGuard` + `FINANCE_READ` | `200` | Recent `WebhookEvent` delivery logs & signatures. | `admin/pages/Finance.tsx:261`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 38: `AdminResultsController` (`apps/api/src/admin/admin-ops.controller.ts`) — 8 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 345 | `GET` | `/v1/admin/results/:tournamentId` | `get` (`349`) | `AdminAuthGuard` + `TOURNAMENT_READ` | `200` | `:tournamentId`; full tournament ranking board, disqualifications & review flags. | `admin/pages/Results.tsx:44`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 346 | `GET` | `/v1/admin/results/:tournamentId/attempts/:attemptId/proctor-events` | `proctorEvents` (`355`) | `AdminAuthGuard` + `TOURNAMENT_READ` | `200` | `:tournamentId,:attemptId`; attempt violation events for ranking review. | `admin/pages/Results.tsx:51`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 347 | `POST` | `/v1/admin/results/:tournamentId/attempts/:attemptId/warn` | `warn` (`361`) | `AdminAuthGuard` + `RESULTS_WRITE` | `reasonSchema` | `:tournamentId,:attemptId`; records warning remark on attempt result. | `admin/pages/Results.tsx:99`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 348 | `POST` | `/v1/admin/results/:tournamentId/generate` | `generate` (`367`) | `AdminAuthGuard` + `RESULTS_WRITE` | `201` | `:tournamentId`; computes/regenerates provisional tournament ranks & verification codes. | `admin/pages/Results.tsx:57`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 349 | `POST` | `/v1/admin/results/:tournamentId/action` | `action` (`373`) | `AdminAuthGuard` + `RESULTS_WRITE` | `resultActionSchema` | `:tournamentId`; disqualifies, adjusts score, or reinstates candidate ranking. | `admin/pages/Results.tsx:69`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 350 | `POST` | `/v1/admin/results/:tournamentId/finalize` | `finalize` (`379`) | `AdminAuthGuard` + `RESULTS_WRITE` | `201` | `:tournamentId`; transitions tournament `ENDED`→`PUBLISHED`, releases scores & prizes. | `admin/pages/Results.tsx:58`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 351 | `POST` | `/v1/admin/results/:tournamentId/reopen` | `reopen` (`385`) | `AdminAuthGuard` + `RESULTS_WRITE` | `reasonSchema` | `:tournamentId`; reopens published results to `ENDED` for corrections. | `admin/pages/Results.tsx:60`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 352 | `POST` | `/v1/admin/results/:tournamentId/rewards` | `rewards` (`391`) | `AdminAuthGuard` + `FINANCE_WRITE` | `rewardActionSchema` | `:tournamentId`; triggers prize pool coin/monetary reward payout approval/disbursement. | `admin/pages/Results.tsx:86`; `IMPLEMENTED_AND_TEST_VERIFIED` |

#### Controller 39: `AdminSupportController` (`apps/api/src/admin/admin-ops.controller.ts`) — 8 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 353 | `GET` | `/v1/admin/support/tickets` | `tickets` (`409`) | `AdminAuthGuard` + `SUPPORT_READ` | `200` | `?status,category,page`; paginated support desk inbox. | `admin/pages/Support.tsx:35`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 354 | `GET` | `/v1/admin/support/tickets/:id` | `ticket` (`421`) | `AdminAuthGuard` + `SUPPORT_READ` | `200` | `:id`; single ticket conversation & student link. | `admin/pages/Support.tsx:77`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 355 | `POST` | `/v1/admin/support/tickets/:id/reply` | `reply` (`429`) | `AdminAuthGuard` + `SUPPORT_WRITE` | `ticketReplySchema` | `:id`; sends admin reply + optionally closes ticket + notifies student. | `admin/pages/Support.tsx:80`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 356 | `POST` | `/v1/admin/support/users/:userId/delete` | `deleteUser` (`441`) | `AdminAuthGuard` + `USERS_WRITE` | `reasonSchema` | `:userId`; GDPR anonymizes & soft-deletes student (`deletedAt`), revokes active tokens. | `admin/pages/Support.tsx:84`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 357 | `GET` | `/v1/admin/support/faqs` | `faqs` (`471`) | `AdminAuthGuard` + `SUPPORT_READ` | `200` | Lists all FAQs (bilingual `EN`/`HI`). | `admin/pages/Support.tsx:161`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 358 | `POST` | `/v1/admin/support/faqs` | `createFaq` (`477`) | `AdminAuthGuard` + `SUPPORT_WRITE` | `faqSchema` | Creates FAQ item. | `admin/pages/Support.tsx:201`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 359 | `PUT` | `/v1/admin/support/faqs/:id` | `updateFaq` (`485`) | `AdminAuthGuard` + `SUPPORT_WRITE` | `faqSchema` | `:id`; updates FAQ item. | `admin/pages/Support.tsx:201`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 360 | `DELETE` | `/v1/admin/support/faqs/:id` | `deleteFaq` (`493`) | `AdminAuthGuard` + `SUPPORT_WRITE` | `200` | `:id`; deletes FAQ item. | `admin/pages/Support.tsx:162`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 40: `EnterpriseMonitoringController` (`apps/api/src/admin/enterprise.controller.ts`) — 14 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 361 | `GET` | `/v1/admin/enterprise/monitoring/latency` | `latency` (`26`) | `AdminAuthGuard` + `MONITORING_READ` | `monitoringQuery` | P50/P95/P99 HTTP latency distribution & breakdown (`RequestLog`). | `admin/pages/ApiMonitoring.tsx:174`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 362 | `GET` | `/v1/admin/enterprise/monitoring/error-rate` | `errors` (`32`) | `AdminAuthGuard` + `MONITORING_READ` | `monitoringQuery` | 4xx/5xx error rate trends & failing routes. | `admin/pages/ApiMonitoring.tsx:183`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 363 | `GET` | `/v1/admin/enterprise/monitoring/dependencies` | `dependencies` (`38`) | `AdminAuthGuard` + `MONITORING_READ` | `200` | Live Postgres, Redis, LiveKit, Razorpay, Firebase & Coarena health checks. | `admin/pages/ApiMonitoring.tsx:199`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 364 | `GET` | `/v1/admin/enterprise/monitoring/throughput` | `throughput` (`41`) | `AdminAuthGuard` + `MONITORING_READ` | `monitoringQuery` | Requests/sec throughput time series & `byPath` counts. | `admin/pages/ApiMonitoring.tsx:192`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 365 | `GET` | `/v1/admin/enterprise/monitoring/live` | `live` (`54`) | `AdminAuthGuard` + `MONITORING_READ` | `200` | Real-time RPS, active connections, top endpoints & slow routes. | `admin/pages/ApiMonitoring.tsx:166`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 366 | `GET` | `/v1/admin/enterprise/monitoring/business` | `business` (`68`) | `AdminAuthGuard` + `MONITORING_READ` | `monitoringQuery` | Real-time orders, signups, exams started/min business telemetry. | `admin/pages/BusinessIntelligence.tsx:143`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 367 | `GET` | `/v1/admin/enterprise/monitoring/slos` | `slos` (`74`) | `AdminAuthGuard` + `MONITORING_READ` | `200` | Evaluates availability/latency/error-budget SLOs *(4xx included in error rate)*. | `admin/pages/ApiMonitoring.tsx:205`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 368 | `GET` | `/v1/admin/enterprise/monitoring/dashboards` | `listDashboards` (`79`) | `AdminAuthGuard` + `MONITORING_READ` | `200` | Lists custom monitoring dashboards with nested `widgets`. | `admin/pages/ApiMonitoring.tsx:211`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 369 | `POST` | `/v1/admin/enterprise/monitoring/dashboards` | `createDashboard` (`97`) | `AdminAuthGuard` + `MONITORING_WRITE` | `customDashboardSchema` | Creates custom monitoring dashboard. | `admin/pages/ApiMonitoring.tsx:965`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 370 | `DELETE` | `/v1/admin/enterprise/monitoring/dashboards/:id` | `deleteDashboard` (`126`) | `AdminAuthGuard` + `MONITORING_WRITE` | `200` | `:id`; deletes custom monitoring dashboard. | *(No client caller)*; `BACKEND_ONLY` |
| 371 | `GET` | `/v1/admin/enterprise/monitoring/widgets` | `listWidgets` (`143`) | `AdminAuthGuard` + `MONITORING_READ` | `200` | Flat list of dashboard widgets. | *(No client caller)*; `BACKEND_ONLY` |
| 372 | `POST` | `/v1/admin/enterprise/monitoring/widgets` | `createWidget` (`148`) | `AdminAuthGuard` + `MONITORING_WRITE` | `dashboardWidgetSchema` | Adds chart/metric/SLO widget to dashboard. | `admin/pages/ApiMonitoring.tsx:1021`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 373 | `PATCH` | `/v1/admin/enterprise/monitoring/widgets/:id` | `updateWidget` (`175`) | `AdminAuthGuard` + `MONITORING_WRITE` | `dashboardWidgetSchema.partial()` | `:id`; updates widget config/layout. | *(No client caller)*; `BACKEND_ONLY` |
| 374 | `DELETE` | `/v1/admin/enterprise/monitoring/widgets/:id` | `deleteWidget` (`201`) | `AdminAuthGuard` + `MONITORING_WRITE` | `200` | `:id`; removes widget from dashboard. | `admin/pages/ApiMonitoring.tsx:229`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 41: `EnterpriseAnalyticsController` (`apps/api/src/admin/enterprise-analytics.controller.ts`) — 15 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 375 | `GET` | `/v1/admin/enterprise/analytics/live` | `live` (`49`) | `AdminAuthGuard` + `ANALYTICS_READ` | `200` | Live active user sessions & current screen telemetry. | `admin/lib/api.ts:579`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 376 | `GET` | `/v1/admin/enterprise/analytics/overview` | `overview` (`84`) | `AdminAuthGuard` + `ANALYTICS_READ` | `200` | `?days,includeHttp`; DAU/WAU/MAU, session duration & top actions. | `admin/lib/api.ts:574`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 377 | `GET` | `/v1/admin/enterprise/analytics/pages` | `pages` (`161`) | `AdminAuthGuard` + `ANALYTICS_READ` | `200` | `?days`; page views, bounce & dwell metrics by screen route. | `admin/lib/api.ts:598`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 378 | `GET` | `/v1/admin/enterprise/analytics/elements` | `elements` (`229`) | `AdminAuthGuard` + `ANALYTICS_READ` | `200` | `?days,route`; tap/click element frequency on screen route. | `admin/lib/api.ts:609`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 379 | `GET` | `/v1/admin/enterprise/analytics/search` | `search` (`237`) | `AdminAuthGuard` + `ANALYTICS_READ` | `200` | `?q`; searches tracked users & visitor journeys. | `admin/pages/UserIntelligence.tsx:336`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 380 | `GET` | `/v1/admin/enterprise/analytics/user/:userId/overview` | `userOverview` (`286`) | `AdminAuthGuard` + `ANALYTICS_READ` | `200` | `:userId`; individual user engagement & device telemetry summary. | `admin/pages/UserIntelligence.tsx:1694`, `Users.tsx:132`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 381 | `GET` | `/v1/admin/enterprise/analytics/user/:userId/journey` | `userJourney` (`414`) | `AdminAuthGuard` + `ANALYTICS_READ` | `200` | `:userId`, `?limit`; chronological telemetry event timeline for user. | `admin/pages/UserIntelligence.tsx:297`, `Users.tsx:138`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 382 | `GET` | `/v1/admin/enterprise/analytics/sessions` | `listSessions` (`502`) | `AdminAuthGuard` + `ANALYTICS_READ` | `200` | `?userId,ip,includeHttp`; recent tracked telemetry sessions. | `admin/lib/api.ts:581`, `UserIntelligence.tsx:251`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 383 | `GET` | `/v1/admin/enterprise/analytics/sessions/:sessionId` | `getSessionReplay` (`521`) | `AdminAuthGuard` + `ANALYTICS_READ` | `200` | `:sessionId`; full chronological event stream for session replay. | `admin/pages/UserIntelligence.tsx:349`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 384 | `POST` | `/v1/admin/enterprise/analytics/funnel` | `computeFunnel` (`560`) | `AdminAuthGuard` + `ANALYTICS_READ` | `funnelQuerySchema` | Computes ad-hoc multi-step conversion funnel across telemetry events. | `admin/pages/UserIntelligence.tsx:415`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 385 | `GET` | `/v1/admin/enterprise/analytics/funnels` | `funnels` (`569`) | `AdminAuthGuard` + `ANALYTICS_READ` | `200` | Standard onboarding, checkout & duel conversion funnels. | `admin/pages/BusinessIntelligence.tsx:159`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 386 | `GET` | `/v1/admin/enterprise/analytics/retention` | `retention` (`607`) | `AdminAuthGuard` + `ANALYTICS_READ` | `200` | `?cohortSize,periods`; D1/D7/D30 cohort retention matrix. | `admin/pages/UserIntelligence.tsx:312`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 387 | `GET` | `/v1/admin/enterprise/analytics/heatmap/:route` | `heatmap` (`615`) | `AdminAuthGuard` + `ANALYTICS_READ` | `200` | `:route`, `?route,breakpoint`; normalized `(x,y)` click heatmap coordinates. | `admin/lib/api.ts:624`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 388 | `GET` | `/v1/admin/enterprise/analytics/features` | `features` (`711`) | `AdminAuthGuard` + `ANALYTICS_READ` | `queryWindow` | Product feature adoption metrics. | `admin/pages/BusinessIntelligence.tsx:152`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 389 | `GET` | `/v1/admin/enterprise/analytics/ltv` | `ltv` (`718`) | `AdminAuthGuard` + `ANALYTICS_READ` | `200` | Revenue & lifetime value cohort curves. | `admin/pages/BusinessIntelligence.tsx:164`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 42: `EnterpriseExportsController` (`apps/api/src/admin/enterprise-exports.controller.ts`) — 17 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 390 | `GET` | `/v1/admin/enterprise/exports/jobs` | `listJobs` (`67`) | `AdminAuthGuard` + `EXPORTS_READ` | `listFilters` | Lists dataset export jobs (`ExportJob`). | `admin/pages/DataExport.tsx:249`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 391 | `POST` | `/v1/admin/enterprise/exports/jobs` | `createJob` (`82`) | `AdminAuthGuard` + `EXPORTS_WRITE` | `exportJobCreateSchema` | Enqueues async CSV/JSON dataset export job record. | `admin/pages/DataExport.tsx:298`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 392 | `POST` | `/v1/admin/enterprise/exports/jobs/:id/process` | `processJob` (`102`) | `AdminAuthGuard` + `EXPORTS_WRITE` | `201` | `:id`; generates export payload and writes artifact to `PrivateStorageService`. | `admin/pages/DataExport.tsx:303,321`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 393 | `GET` | `/v1/admin/enterprise/exports/jobs/:id/download` | `downloadJob` (`186`) | `AdminAuthGuard` + `EXPORTS_READ` | `200` (file download) | `:id`; streams completed export file artifact. | `admin/pages/DataExport.tsx:287`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 394 | `DELETE` | `/v1/admin/enterprise/exports/jobs/:id` | `deleteJob` (`202`) | `AdminAuthGuard` + `EXPORTS_WRITE` | `200` | `:id`; deletes export job & artifact. | `admin/pages/DataExport.tsx:335`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 395 | `GET` | `/v1/admin/enterprise/exports/gdpr` | `listGdpr` (`214`) | `AdminAuthGuard` + `EXPORTS_READ` | `listFilters` | Lists GDPR data access/erasure requests. | `admin/pages/DataExport.tsx:261`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 396 | `POST` | `/v1/admin/enterprise/exports/gdpr` | `createGdpr` (`232`) | `AdminAuthGuard` + `EXPORTS_WRITE` | `gdprRequestCreateSchema` | Logs manual GDPR export or erasure ticket. | `admin/pages/DataExport.tsx:347`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 397 | `POST` | `/v1/admin/enterprise/exports/gdpr/:id/process` | `processGdpr` (`253`) | `AdminAuthGuard` + `EXPORTS_WRITE` | `201` | `:id`; executes GDPR bundle export or student data erasure. | `admin/pages/DataExport.tsx:359`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 398 | `GET` | `/v1/admin/enterprise/exports/scheduled` | `listScheduled` (`308`) | `AdminAuthGuard` + `EXPORTS_READ` | `200` | Lists `ScheduledExport` configurations. | `admin/pages/DataExport.tsx:268`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 399 | `POST` | `/v1/admin/enterprise/exports/scheduled` | `createScheduled` (`317`) | `AdminAuthGuard` + `EXPORTS_WRITE` | `scheduledExportSchema` | Creates scheduled export definition *(manual trigger only — `API-005`)*. | `admin/pages/DataExport.tsx:379`; `PARTIALLY_IMPLEMENTED` |
| 400 | `PATCH` | `/v1/admin/enterprise/exports/scheduled/:id` | `toggleScheduled` (`343`) | `AdminAuthGuard` + `EXPORTS_WRITE` | `scheduledExportSchema.partial()` | `:id`; toggles/updates scheduled export config. | `admin/pages/DataExport.tsx:400`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 401 | `DELETE` | `/v1/admin/enterprise/exports/scheduled/:id` | `deleteScheduled` (`358`) | `AdminAuthGuard` + `EXPORTS_WRITE` | `200` | `:id`; deletes scheduled export config. | `admin/pages/DataExport.tsx:413`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 402 | `POST` | `/v1/admin/enterprise/exports/scheduled/run` | `runScheduled` (`366`) | `AdminAuthGuard` + `EXPORTS_WRITE` | `201` | Manually executes due `ScheduledExport` definitions *(no cron exists — `API-005`)*. | `admin/pages/DataExport.tsx:423`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 403 | `GET` | `/v1/admin/enterprise/exports/retention` | `listRetention` (`392`) | `AdminAuthGuard` + `EXPORTS_READ` | `200` | Lists generic `DataRetentionPolicy` rules. | `admin/pages/DataExport.tsx:274`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 404 | `POST` | `/v1/admin/enterprise/exports/retention` | `upsertRetention` (`398`) | `AdminAuthGuard` + `EXPORTS_WRITE` | `dataRetentionPolicySchema` | Creates/updates data retention policy rule *(manual trigger only — `API-005`)*. | `admin/pages/DataExport.tsx:440`; `PARTIALLY_IMPLEMENTED` |
| 405 | `PATCH` | `/v1/admin/enterprise/exports/retention/:id` | `updateRetention` (`425`) | `AdminAuthGuard` + `EXPORTS_WRITE` | `dataRetentionPolicySchema.partial()` | `:id`; updates retention days/enabled status. | `admin/pages/DataExport.tsx:453`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 406 | `POST` | `/v1/admin/enterprise/exports/retention/run` | `runRetention` (`443`) | `AdminAuthGuard` + `EXPORTS_WRITE` | `201` | Manually purges records past `DataRetentionPolicy` age *(no cron exists — `API-005`)*. | `admin/pages/DataExport.tsx:467`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 43: `EnterpriseOperationsController` (`apps/api/src/admin/enterprise-operations.controller.ts`) — 22 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 407 | `GET` | `/v1/admin/enterprise/incidents/runbooks` | `runbooks` (`167`) | `AdminAuthGuard` + `INCIDENTS_READ` | `200` | Lists incident response playbooks (`Runbook`). | `admin/pages/IncidentResponse.tsx:173`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 408 | `POST` | `/v1/admin/enterprise/incidents/runbooks` | `createRunbook` (`173`) | `AdminAuthGuard` + `INCIDENTS_WRITE` | `runbookSchema` | Creates ordered incident runbook steps. | `admin/pages/IncidentResponse.tsx:1105`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 409 | `PATCH` | `/v1/admin/enterprise/incidents/runbooks/:id` | `updateRunbook` (`192`) | `AdminAuthGuard` + `INCIDENTS_WRITE` | `runbookSchema.partial()` | `:id`; updates runbook steps/metadata. | *(No client caller)*; `BACKEND_ONLY` |
| 410 | `DELETE` | `/v1/admin/enterprise/incidents/runbooks/:id` | `deleteRunbook` (`215`) | `AdminAuthGuard` + `INCIDENTS_WRITE` | `200` | `:id`; deletes runbook. | `admin/pages/IncidentResponse.tsx:261`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 411 | `GET` | `/v1/admin/enterprise/incidents/maintenance` | `maintenance` (`227`) | `AdminAuthGuard` + `INCIDENTS_READ` | `200` | Lists scheduled maintenance windows. | `admin/pages/IncidentResponse.tsx:178`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 412 | `GET` | `/v1/admin/enterprise/incidents/maintenance/active` | `activeMaintenance` (`233`) | `AdminAuthGuard` + `INCIDENTS_READ` | `200` | Currently active maintenance windows affecting public traffic. | `admin/pages/IncidentResponse.tsx:188`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 413 | `POST` | `/v1/admin/enterprise/incidents/maintenance` | `createMaintenance` (`242`) | `AdminAuthGuard` + `INCIDENTS_WRITE` | `maintenanceWindowSchema` | Schedules/starts maintenance mode window & clears local enforcer cache. | `admin/pages/IncidentResponse.tsx:1169`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 414 | `PATCH` | `/v1/admin/enterprise/incidents/maintenance/:id` | `updateMaintenance` (`273`) | `AdminAuthGuard` + `INCIDENTS_WRITE` | `maintenanceWindowSchema.partial()` | `:id`; updates/ends maintenance window. | `admin/pages/IncidentResponse.tsx:274`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 415 | `GET` | `/v1/admin/enterprise/incidents/alert-rules` | `alerts` (`311`) | `AdminAuthGuard` + `INCIDENTS_READ` | `200` | Lists `AlertRule` threshold definitions. | `admin/pages/IncidentResponse.tsx:183`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 416 | `POST` | `/v1/admin/enterprise/incidents/alert-rules` | `createAlertRule` (`317`) | `AdminAuthGuard` + `INCIDENTS_WRITE` | `alertRuleSchema` | Creates monitoring alert threshold rule *(manual evaluation — `API-005`)*. | `admin/pages/IncidentResponse.tsx:1250`; `PARTIALLY_IMPLEMENTED` |
| 417 | `POST` | `/v1/admin/enterprise/incidents/alert-rules/evaluate` | `evaluateAlertRules` (`344`) | `AdminAuthGuard` + `INCIDENTS_WRITE` | `201` | Evaluates alert thresholds & opens incidents *(no background evaluator loop — `API-005`)*. | `admin/pages/IncidentResponse.tsx:322`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 418 | `PATCH` | `/v1/admin/enterprise/incidents/alert-rules/:id` | `updateAlertRule` (`433`) | `AdminAuthGuard` + `INCIDENTS_WRITE` | `alertRuleSchema.partial()` | `:id`; updates alert threshold rule. | `admin/pages/IncidentResponse.tsx:290`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 419 | `DELETE` | `/v1/admin/enterprise/incidents/alert-rules/:id` | `deleteAlertRule` (`466`) | `AdminAuthGuard` + `INCIDENTS_WRITE` | `200` | `:id`; removes alert threshold rule. | `admin/pages/IncidentResponse.tsx:307`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 420 | `GET` | `/v1/admin/enterprise/incidents/postmortems` | `postMortems` (`478`) | `AdminAuthGuard` + `INCIDENTS_READ` | `200` | Lists post-incident review reports. | `admin/pages/IncidentResponse.tsx:194`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 421 | `POST` | `/v1/admin/enterprise/incidents/postmortems` | `createPostMortem` (`488`) | `AdminAuthGuard` + `INCIDENTS_WRITE` | `postMortemSchema` | Creates postmortem document for resolved incident. | `admin/pages/IncidentResponse.tsx:1364`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 422 | `PATCH` | `/v1/admin/enterprise/incidents/postmortems/:id` | `updatePostMortem` (`520`) | `AdminAuthGuard` + `INCIDENTS_WRITE` | `postMortemPatchSchema` | `:id`; updates postmortem action items & status. | `admin/pages/IncidentResponse.tsx:340`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 423 | `GET` | `/v1/admin/enterprise/incidents/experiments` | `experiments` (`554`) | `AdminAuthGuard` + `ANALYTICS_READ` | `200` | Feature experiment A/B analytics rollup. | `admin/pages/BusinessIntelligence.tsx:175`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 424 | `GET` | `/v1/admin/enterprise/incidents` | `incidents` (`690`) | `AdminAuthGuard` + `INCIDENTS_READ` | `incidentFilters` | Lists operational incidents. | `admin/pages/IncidentResponse.tsx:163`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 425 | `POST` | `/v1/admin/enterprise/incidents` | `createIncident` (`707`) | `AdminAuthGuard` + `INCIDENTS_WRITE` | `incidentInput` | Opens incident record. | `admin/components/IncidentForm.tsx:9`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 426 | `PATCH` | `/v1/admin/enterprise/incidents/:id` | `updateIncident` (`730`) | `AdminAuthGuard` + `INCIDENTS_WRITE` | `incidentUpdate` | `:id`; updates severity, owner & lifecycle status (`OPEN`→`MITIGATED`→`RESOLVED`). | `admin/components/IncidentForm.tsx:24`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 427 | `POST` | `/v1/admin/enterprise/incidents/:id/comments` | `addIncidentComment` (`767`) | `AdminAuthGuard` + `INCIDENTS_WRITE` | `incidentCommentSchema` | `:id`; posts timeline update comment on incident. | `admin/pages/IncidentResponse.tsx:200`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 428 | `POST` | `/v1/admin/enterprise/incidents/:id/runbook/:runbookId/step` | `executeRunbookStep` (`797`) | `AdminAuthGuard` + `INCIDENTS_WRITE` | `runbookStepExecSchema` | `:id,:runbookId`; records execution status of runbook step during incident. | `admin/pages/IncidentResponse.tsx:234`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 44: `EnterprisePaymentsController` (`apps/api/src/admin/enterprise-payments.controller.ts`) — 11 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 429 | `GET` | `/v1/admin/enterprise/payments/providers/health` | `providerHealth` (`31`) | `AdminAuthGuard` + `PAYMENTS_READ` | `200` | Live Razorpay/Mock provider success rate & latency health. | `admin/pages/PaymentOperations.tsx:243`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 430 | `GET` | `/v1/admin/enterprise/payments/analytics` | `analytics` (`62`) | `AdminAuthGuard` + `PAYMENTS_READ` | `200` | Payment gateway conversion, failure reasons & volume analytics. | `admin/pages/PaymentOperations.tsx:249`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 431 | `GET` | `/v1/admin/enterprise/payments/settlements` | `settlements` (`97`) | `AdminAuthGuard` + `PAYMENTS_READ` | `listFilters` | Lists payment settlement batches. | `admin/pages/PaymentOperations.tsx:254`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 432 | `POST` | `/v1/admin/enterprise/payments/settlements/:id/reconcile` | `reconcileSettlement` (`112`) | `AdminAuthGuard` + `PAYMENTS_WRITE` | `201` | `:id`; marks settlement batch reconciled against gateway orders. | `admin/pages/PaymentOperations.tsx:278`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 433 | `GET` | `/v1/admin/enterprise/payments/chargebacks` | `chargebacks` (`144`) | `AdminAuthGuard` + `PAYMENTS_READ` | `listFilters` | Lists disputed chargeback cases. | `admin/pages/PaymentOperations.tsx:260`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 434 | `PATCH` | `/v1/admin/enterprise/payments/chargebacks/:id` | `updateChargeback` (`159`) | `AdminAuthGuard` + `PAYMENTS_WRITE` | `chargebackActionSchema` | `:id`; updates chargeback dispute evidence/status. | `admin/pages/PaymentOperations.tsx:303`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 435 | `GET` | `/v1/admin/enterprise/payments/refunds` | `refundWorkflows` (`181`) | `AdminAuthGuard` + `PAYMENTS_READ` | `listFilters` | Enterprise refund workflow approval queue. | `admin/pages/PaymentOperations.tsx:266`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 436 | `POST` | `/v1/admin/enterprise/payments/refunds/:id/process` | `processRefundWorkflow` (`193`) | `AdminAuthGuard` + `PAYMENTS_WRITE` | `201` | `:id`; processes approved enterprise refund workflow. | `admin/pages/PaymentOperations.tsx:334`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 437 | `PATCH` | `/v1/admin/enterprise/payments/refunds/:id` | `actionRefundWorkflow` (`220`) | `AdminAuthGuard` + `PAYMENTS_WRITE` | `refundWorkflowActionSchema` | `:id`; approves/rejects/assigns refund workflow item. | `admin/pages/PaymentOperations.tsx:336`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 438 | `GET` | `/v1/admin/enterprise/payments/pci-compliance` | `pciChecks` (`246`) | `AdminAuthGuard` + `PAYMENTS_READ` | `200` | Lists PCI-DSS compliance checklist items. | `admin/pages/PaymentOperations.tsx:272`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 439 | `PATCH` | `/v1/admin/enterprise/payments/pci-compliance/:id` | `updatePciCheck` (`252`) | `AdminAuthGuard` + `PAYMENTS_WRITE` | `pciCheckUpdateSchema` | `:id`; records PCI compliance review signoff/evidence. | `admin/pages/PaymentOperations.tsx:357`; `IMPLEMENTED_SOURCE_VERIFIED` |

#### Controller 45: `EnterpriseSecurityController` (`apps/api/src/admin/enterprise-security.controller.ts`) — 22 Endpoints
| # | Method | Path | Handler (Line) | Auth & Permissions | Validation / Throttle / Code | Params & Purpose | Verified Callers & Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 440 | `GET` | `/v1/admin/enterprise/security/blocked-ips` | `listBlockedIps` (`32`) | `AdminAuthGuard` + `SECURITY_READ` | `200` | Lists `BlockedIp` rules enforced by `SecurityEnforcerMiddleware`. | `admin/pages/SecurityDashboard.tsx:144`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 441 | `POST` | `/v1/admin/enterprise/security/blocked-ips` | `createBlockedIp` (`38`) | `AdminAuthGuard` + `SECURITY_WRITE` | `blockedIpCreateSchema` | Blocks IP/CIDR + clears local enforcer cache *(note `API-002`: local-replica only)*. | `admin/pages/SecurityDashboard.tsx:970`; `PARTIALLY_IMPLEMENTED` |
| 442 | `DELETE` | `/v1/admin/enterprise/security/blocked-ips/:id` | `removeBlockedIp` (`66`) | `AdminAuthGuard` + `SECURITY_WRITE` | `200` | `:id`; lifts IP block rule. | `admin/pages/SecurityDashboard.tsx:205`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 443 | `GET` | `/v1/admin/enterprise/security/blocked-devices` | `listBlockedDevices` (`77`) | `AdminAuthGuard` + `SECURITY_READ` | `200` | Lists `BlockedDevice` rules (`x-device-id`). | `admin/pages/SecurityDashboard.tsx:149`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 444 | `POST` | `/v1/admin/enterprise/security/blocked-devices` | `createBlockedDevice` (`83`) | `AdminAuthGuard` + `SECURITY_WRITE` | `blockedDeviceCreateSchema` | Blocks device ID *(note `API-002`: local-replica cache invalidation only)*. | `admin/pages/SecurityDashboard.tsx:1029`; `PARTIALLY_IMPLEMENTED` |
| 445 | `DELETE` | `/v1/admin/enterprise/security/blocked-devices/:id` | `removeBlockedDevice` (`110`) | `AdminAuthGuard` + `SECURITY_WRITE` | `200` | `:id`; removes device block rule. | `admin/pages/SecurityDashboard.tsx:219`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 446 | `GET` | `/v1/admin/enterprise/security/rate-limits` | `listRateLimits` (`121`) | `AdminAuthGuard` + `SECURITY_READ` | `200` | Lists dynamic `RateLimitRule` definitions. | `admin/pages/SecurityDashboard.tsx:154`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 447 | `POST` | `/v1/admin/enterprise/security/rate-limits` | `createRateLimit` (`127`) | `AdminAuthGuard` + `SECURITY_WRITE` | `rateLimitRuleSchema` | Adds dynamic Redis-backed path rate-limit rule. | `admin/pages/SecurityDashboard.tsx:1112`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 448 | `PATCH` | `/v1/admin/enterprise/security/rate-limits/:id` | `updateRateLimit` (`144`) | `AdminAuthGuard` + `SECURITY_WRITE` | `rateLimitRuleSchema.partial()` | `:id`; updates dynamic rate-limit rule. | `admin/pages/SecurityDashboard.tsx:233,1107`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 449 | `DELETE` | `/v1/admin/enterprise/security/rate-limits/:id` | `deleteRateLimit` (`170`) | `AdminAuthGuard` + `SECURITY_WRITE` | `200` | `:id`; deletes rate-limit rule. | `admin/pages/SecurityDashboard.tsx:251`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 450 | `GET` | `/v1/admin/enterprise/security/waf-rules` | `listWafRules` (`181`) | `AdminAuthGuard` + `SECURITY_READ` | `200` | Lists custom regex `WafRule` definitions. | `admin/pages/SecurityDashboard.tsx:159`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 451 | `POST` | `/v1/admin/enterprise/security/waf-rules` | `createWafRule` (`187`) | `AdminAuthGuard` + `SECURITY_WRITE` | `wafRuleSchema` | Creates WAF rule with ReDoS safety validation. | `admin/pages/SecurityDashboard.tsx:1215`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 452 | `PATCH` | `/v1/admin/enterprise/security/waf-rules/:id` | `updateWafRule` (`210`) | `AdminAuthGuard` + `SECURITY_WRITE` | `wafRuleSchema.partial()` | `:id`; updates WAF rule regex/action. | `admin/pages/SecurityDashboard.tsx:265,1210`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 453 | `DELETE` | `/v1/admin/enterprise/security/waf-rules/:id` | `deleteWafRule` (`236`) | `AdminAuthGuard` + `SECURITY_WRITE` | `200` | `:id`; deletes WAF rule. | `admin/pages/SecurityDashboard.tsx:283`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 454 | `POST` | `/v1/admin/enterprise/security/waf-rules/test` | `testWafRule` (`247`) | `AdminAuthGuard` + `SECURITY_READ` | `wafTestSchema` | Dry-run evaluates sample payload/headers against regex without saving. | `admin/pages/SecurityDashboard.tsx:1311`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 455 | `GET` | `/v1/admin/enterprise/security/fraud-alerts` | `listFraudAlerts` (`264`) | `AdminAuthGuard` + `SECURITY_READ` | `200` | Lists detected fraud/abuse alerts (`FraudAlert`). | `admin/pages/SecurityDashboard.tsx:164`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 456 | `POST` | `/v1/admin/enterprise/security/fraud-alerts/scan` | `scanFraud` (`270`) | `AdminAuthGuard` + `SECURITY_WRITE` | `201` | Runs synchronous anomaly/fraud heuristic scan across recent transactions & signups. | `admin/pages/SecurityDashboard.tsx:298`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 457 | `PATCH` | `/v1/admin/enterprise/security/fraud-alerts/:id` | `updateFraudAlert` (`278`) | `AdminAuthGuard` + `SECURITY_WRITE` | `fraudAlertUpdateSchema` | `:id`; updates fraud alert resolution status. | `admin/pages/SecurityDashboard.tsx:1510`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 458 | `GET` | `/v1/admin/enterprise/security/coin-integrity` | `coinIntegrity` (`320`) | `AdminAuthGuard` + `SECURITY_READ` | `200` | Latest coin ledger reconciliation & mismatch status. | `admin/pages/SecurityDashboard.tsx:1389`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 459 | `POST` | `/v1/admin/enterprise/security/coin-integrity/verify` | `verifyCoins` (`326`) | `AdminAuthGuard` + `SECURITY_WRITE` | `201` | Audits `Wallet.purchasedCoins`/`earnedCoins` against sum of `WalletTxn` entries. | `admin/pages/SecurityDashboard.tsx:1401`; `IMPLEMENTED_AND_TEST_VERIFIED` |
| 460 | `GET` | `/v1/admin/enterprise/security/owasp-status` | `owaspStatus` (`390`) | `AdminAuthGuard` + `SECURITY_READ` | `200` | Evaluates runtime OWASP Top 10 / security hygiene checklist checks. | `admin/pages/SecurityDashboard.tsx:169`; `IMPLEMENTED_SOURCE_VERIFIED` |
| 461 | `GET` | `/v1/admin/enterprise/security/live` | `live` (`446`) | `AdminAuthGuard` + `SECURITY_READ` | `200` | Live security events stream (WAF blocks, failed auth bursts, rate-limit hits). | `admin/pages/SecurityDashboard.tsx:174`; `IMPLEMENTED_SOURCE_VERIFIED` |

---

## 5. Verification Status, Limitations & Related Documents

- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` across all 45 controllers and all 461 HTTP handlers (`HIGH` confidence); endpoints backed by NestJS unit/security specs (`apps/api/src/**/*.spec.ts`) are additionally tagged `IMPLEMENTED_AND_TEST_VERIFIED` where verified against read spec files.
- **Known Limitations:** Live runtime HTTP probing against the production VM (`161.118.171.193`) and execution of `jest` suites were intentionally not performed under strict read-only investigation rules. Detailed per-endpoint request DTO JSON field catalogs inside `packages/shared/src/` schemas beyond validation schema names are split into domain deep-dive documents.
- **Related Documents:**
  - [BACKEND-OVERVIEW.md](./BACKEND-OVERVIEW.md) — Subsystem metrics and coverage summary
  - [BACKEND-ARCHITECTURE.md](../architecture/BACKEND-ARCHITECTURE.md) — Topology, middleware, module wiring
  - [AUTHENTICATION-AND-AUTHORIZATION.md](./AUTHENTICATION-AND-AUTHORIZATION.md) — JWT/refresh lifecycle & RBAC role-permission matrix
  - [WEBSOCKET-EVENTS.md](./WEBSOCKET-EVENTS.md) — Socket.IO `/duels` & `/proctor` events
  - [ERROR-HANDLING.md](./ERROR-HANDLING.md) — `AllExceptionsFilter`, `ZodPipe` input budget, error payloads
