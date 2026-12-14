# Access Control Matrix & RBAC — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + `docs/project-intelligence/` artifacts)

---

## 1. Scope & Investigation Methodology

This document maps every authentication domain (`USER`, `ADMIN`, unauthenticated/webhook, signed-URL), the 9 `AdminRole` definitions, all **36** `Permission` constants defined in `packages/shared/src/permissions.ts`, exact controller-level `@UseGuards` / `@RequirePermission` bindings, WebSocket handshake permissions, and verified authorization gaps across the NestJS API.

---

## 2. Source Files Inspected

| Source File | Total Lines | Inspected Range | Purpose |
|---|---:|---|---|
| `packages/shared/src/enums.ts` | 304 | 1–304 (full) | `AdminRole` enum definitions (`SUPER_ADMIN`..`DATA_OFFICER`) |
| `packages/shared/src/permissions.ts` | 81 | 1–81 (full) | All 36 `Permission` keys, `ROLE_PERMISSIONS`, `hasPermission()` |
| `apps/api/src/common/auth.guards.ts` | 134 | 1–134 (full) | `UserAuthGuard`, `AdminAuthGuard`, `@RequirePermission` decorator |
| `apps/api/src/admin/admin.controller.ts` | 511 | 1–511 (full) | Core admin auth, self-edit check, login lockouts, unpermissioned `client-telemetry` |
| `apps/api/src/admin/admin-ops.controller.ts` | 500 | 1–500 (full) | Store, Finance, Results, Support, User delete, FAQ/Notices RBAC |
| `apps/api/src/admin/enterprise.controller.ts` | 215 | 1–215 (full) | `MONITORING_READ` / `MONITORING_WRITE` endpoints |
| `apps/api/src/admin/enterprise-analytics.controller.ts` | 746 | 1–746 (full) | Class-level `ANALYTICS_READ` endpoints |
| `apps/api/src/admin/enterprise-exports.controller.ts` | 465 | 1–465 (full) | `EXPORTS_READ` / `EXPORTS_WRITE` (jobs, GDPR, schedules, retention) |
| `apps/api/src/admin/enterprise-operations.controller.ts` | 901 | 1–901 (full) | `INCIDENTS_READ` / `INCIDENTS_WRITE` / `ANALYTICS_READ` |
| `apps/api/src/admin/enterprise-payments.controller.ts` | 274 | 1–274 (full) | `PAYMENTS_READ` / `PAYMENTS_WRITE` |
| `apps/api/src/admin/enterprise-security.controller.ts` | 503 | 1–503 (full) | `SECURITY_READ` / `SECURITY_WRITE` |
| `apps/api/src/cms/cms.controller.ts` | 304 | 1–304 (full) | `HomeController` vs `AdminCmsController` (`TOURNAMENT_READ` read gate) |
| `apps/api/src/proctoring/proctoring.controller.ts` | 280 | 1–280 (full) | Student proctoring vs admin `PROCTOR_VIEW`/`PROCTOR_ACT` vs signed evidence URLs |
| `apps/api/src/proctoring/proctoring.gateway.ts` | 101 | 1–101 (full) | `/proctor` WS student vs admin (`proctor.view`) handshake |
| `apps/api/src/duels/duels.gateway.ts` | 892 | 1–892 (full) | `/duels` WS student handshake (`USER` JWT) |
| `apps/api/src/questions/questions.controller.ts` | 528 | 1–528 (full) | `CONTENT_READ` / `CONTENT_WRITE` Question Bank v5 routes |
| `apps/api/src/questions/import-jobs.controller.ts` | 192 | 1–192 (full) | `CONTENT_READ` / `CONTENT_WRITE` bulk import jobs |
| `apps/api/src/wallet/wallet.controller.ts` | 307 | 1–307 (full) | Student wallet vs admin `WALLET_READ` / `WALLET_WRITE` |
| `apps/api/src/student.controller.ts` | 425 | 1–425 (full) | Student-scoped endpoints (`UserAuthGuard`) |
| `apps/api/src/public.controller.ts` | 85 | 1–85 (full) | Unauthenticated catalog/leaderboard endpoints |
| `apps/api/src/app-config/app-config.controller.ts` | 52 | 1–52 (full) | Public `/v1/app/config` & admin `CONFIG_READ` / `CONFIG_WRITE` |
| `apps/api/src/ai/ai.controller.ts` | 447 | 1–447 (full) | Admin `CONTENT_READ`/`CONTENT_WRITE`/`CONTENT_REVIEW` + `PROCTOR_VIEW` (`proctoring-summary`) |
| `apps/api/src/notifications/notifications.controller.ts` | 192 | 1–192 (full) | Student notification preferences/devices (`UserAuthGuard`) |
| `apps/api/src/pet/pet.controller.ts` | 255 | 1–255 (full) | Student pet telemetry/chat endpoints |

---

## 3. Actual Implementation Description & Role Matrix

### 3.1 Role Hierarchy (`packages/shared/src/enums.ts:12-23`, `permissions.ts:3-81`)
`AdminAuthGuard` queries `adminUser` in Postgres on every request (`auth.guards.ts:97-120`), checks `admin.active`, and calls `hasPermission(admin.role, requiredPermission)` (`IMPLEMENTED_AND_TEST_VERIFIED`, `HIGH`). Note that `ROLE_PERMISSIONS.SUPER_ADMIN` expands to `ALL` (`Object.values(Permission)` — all **36** keys).

| `AdminRole` | Granted Permissions (Verbatim from `packages/shared/src/permissions.ts:46-77`) | Effective Scope |
|---|---|---|
| `SUPER_ADMIN` | All **36** permissions (`ALL = Object.values(Permission)`) | Platform owner / root admin (`admins.manage`, `config.write`, all domains) |
| `OPERATIONS` | `dashboard.view`, `content.read`, `tournament.read`, `tournament.write`, `cms.write`, `users.read`, `config.read`, `audit.read`, `store.write`, `results.write`, `support.read`, `support.write`, `notify.send`, `finance.read`, `wallet.read`, `proctor.view`, `analytics.read`, `monitoring.read`, `incidents.read`, `security.read` | Daily tournament ops, CMS, store, results, support, notifications, read-only monitoring/security/finance (`cms.write` restricted to `SUPER_ADMIN` + `OPERATIONS`) |
| `CONTENT` | `dashboard.view`, `content.read`, `content.write`, `content.review`, `tournament.read`, `store.write` | Question Bank curation/AI enrichment, test series (`store.write`); **note:** lacks `cms.write` |
| `FINANCE` | `dashboard.view`, `tournament.read`, `users.read`, `audit.read`, `finance.read`, `finance.write`, `support.read`, `wallet.read`, `wallet.write`, `payments.read`, `payments.write` | Payouts, refunds, chargebacks, wallet credit/debit, redemptions, payment ops |
| `FRAUD` | `dashboard.view`, `tournament.read`, `users.read`, `users.write`, `audit.read`, `results.write`, `support.read`, `wallet.read`, `proctor.view`, `proctor.act`, `security.read`, `security.write`, `analytics.read`, `exports.read` | Live proctoring, DQs, device/IP blocking, WAF, fraud scans, user suspension, result review |
| `SUPPORT` | `dashboard.view`, `tournament.read`, `users.read`, `support.read`, `support.write`, `finance.read`, `wallet.read` | Support tickets, FAQs, notices, read-only user/finance/wallet lookup |
| `SECURITY` | `dashboard.view`, `security.read`, `security.write`, `analytics.read`, `exports.read`, `incidents.read`, `monitoring.read`, `users.read`, `audit.read` | Security enforcement (IP/device/WAF/rate limits/fraud), audit & monitoring read; **lacks** `proctor.view`/`proctor.act` & `users.write` |
| `INCIDENT_COMMANDER` | `dashboard.view`, `incidents.read`, `incidents.write`, `monitoring.read`, `monitoring.write`, `analytics.read`, `security.read`, `exports.read` | Incident response, maintenance windows, webhooks, feature flags, SLA dashboards |
| `DATA_OFFICER` | `dashboard.view`, `exports.read`, `exports.write`, `analytics.read`, `audit.read`, `users.read` | Data exports, GDPR processing, scheduled exports, retention triggers |

---

## 4. Endpoint Domain Access Matrix

### 4.1 Authentication & Trust Boundaries

```mermaid
flowchart LR
    Pub["Unauthenticated Routes (/health, /v1/public/*, /v1/app/config, /v1/auth/*, /v1/telemetry/events, /v1/payments/webhooks/*, /v1/proctor/evidence)"] -->|"No JWT"| Engine["Public / Signature / Signed URL"]
    Stu["Student App / Web (/v1/home, /v1/practice/*, /v1/attempts/*, /v1/wallet/*, /v1/store/*, /v1/duels/*, /v1/proctor/attempts/*, /duels WS, /proctor WS)"] -->|"USER HS256 JWT + Redis revoked check"| UserGuard["UserAuthGuard"]
    Adm["Admin Console (/v1/admin/*, /proctor WS admin=true)"] -->|"ADMIN HS256 JWT + live AdminUser DB + hasPermission()"| AdminGuard["AdminAuthGuard + @RequirePermission"]
```

### 4.2 Controller & Gateway Access Summary

| Surface / Controller | Guard / Mechanism | Required Permission(s) / Token Rules | Verified Status & Notes |
|---|---|---|---|
| `HealthController` (`app.module.ts`) | `@SkipThrottle()`, unauthenticated | None; DB `SELECT 1` + Redis `PING` + event-loop delay | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PublicController` (`public.controller.ts`) | Unauthenticated | None; public exams, tournaments, published series, leaderboards | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AppConfigController` (`app-config.controller.ts:24-48`) | Public `GET /v1/app/config`; Admin mutations guarded | Only exposes `PUBLIC_KEYS`; admin updates require `CONFIG_READ` / `CONFIG_WRITE` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `TelemetryController` (`telemetry.controller.ts:16-48`) | Optional Bearer `USER` JWT (`tokens.verifyAccess`); `@Throttle(120/60s)` | Records `userId` only if JWT verifies; falls back to `tw_vid` visitor cookie | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `ProctorStudentController` (`proctoring.controller.ts:109-125`) | `UserAuthGuard` on `/attempts/*`; **`GET /v1/proctor/evidence` unauthenticated** | Signed URL verified via `PrivateStorageService.verify(key, exp, sig)` HMAC-SHA256 (900s TTL) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PaymentsWebhookController` (`payments.controller.ts` / `payments.service.ts`) | Unauthenticated; `rawBody` HMAC signature | Razorpay/Mock HMAC-SHA256 over raw bytes + `timingSafeEqual` | `IMPLEMENTED_AND_TEST_VERIFIED` (`HIGH`) |
| `AdminController` (`admin.controller.ts:91-511`) | `AdminAuthGuard` (`@UseGuards`) except login/refresh | `DASHBOARD_VIEW`, `ADMINS_MANAGE` (blocks self-edit at `234`), `USERS_READ`, `USERS_WRITE`, `AUDIT_READ`; **EXCEPTION:** `POST /v1/admin/client-telemetry` (`443-468`) has **NO `@RequirePermission`** (any active admin role can emit diagnostic/AuditEvent entries) | **Gap `SEC-009`** (`HIGH`) |
| `AdminOpsController` (`admin-ops.controller.ts:1-500`) | `AdminAuthGuard` | `STORE_WRITE`, `CONTENT_READ`, `FINANCE_READ`, `FINANCE_WRITE`, `TOURNAMENT_READ`, `RESULTS_WRITE`, `SUPPORT_READ`, `SUPPORT_WRITE`, `USERS_WRITE` (`users/:userId/delete` at `442`) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminCmsController` (`cms.controller.ts:235-295`) | `AdminAuthGuard` | `CMS_WRITE` on uploads & POST/PUT/DELETE, **but `GET /banners` (`252`) and `GET /sections` (`286`) require `Permission.TOURNAMENT_READ`** rather than a CMS permission (Note: `CONTENT` role has neither `CMS_WRITE` nor CMS read alignment) | **Mismatch `SEC-009`** (`HIGH`) |
| `AdminProctorController` (`proctoring.controller.ts:128-280`) | `AdminAuthGuard` | `PROCTOR_VIEW` on reads + LiveKit start/stop; `PROCTOR_ACT` on flags, evidence capture, DQ, ban, reinstate, retention run | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `QuestionsController` & `ImportJobsController` (`questions.controller.ts`, `import-jobs.controller.ts`) | `AdminAuthGuard` | `CONTENT_READ` / `CONTENT_WRITE` (Note: `OPERATIONS` has `content.read` only; `CONTENT` has both) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AiController` (`ai.controller.ts:126-296`) | `AdminAuthGuard` | `CONTENT_READ`, `CONTENT_WRITE`, `CONTENT_REVIEW`, and `PROCTOR_VIEW` specifically on `POST /proctoring-summary` (`194`) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseController` (`enterprise.controller.ts:18-202`) | `AdminAuthGuard` | `MONITORING_READ` (class-level) / `MONITORING_WRITE` (widget & alert rule mutations) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseAnalyticsController` (`enterprise-analytics.controller.ts:15`) | `AdminAuthGuard` | Class-level `ANALYTICS_READ` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseExportsController` (`enterprise-exports.controller.ts:68-444`) | `AdminAuthGuard` | `EXPORTS_READ` / `EXPORTS_WRITE` (includes GDPR erasure & data retention run) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterprisePaymentsController` (`enterprise-payments.controller.ts:32-253`) | `AdminAuthGuard` | `PAYMENTS_READ` / `PAYMENTS_WRITE` | `IMPLEMENTED_AND_TEST_VERIFIED` (`HIGH`) |
| `EnterpriseSecurityController` (`enterprise-security.controller.ts:33-447`) | `AdminAuthGuard` | `SECURITY_READ` / `SECURITY_WRITE` (IP/device blocks, WAF, dynamic RL, fraud alerts/scans, coin integrity) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `EnterpriseOperationsController` (`enterprise-operations.controller.ts:168-798`) | `AdminAuthGuard` | `INCIDENTS_READ` / `INCIDENTS_WRITE`, and `ANALYTICS_READ` on line `555` (`feature-flags/usage` or metrics) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AdminWalletController` (`wallet.controller.ts:122-297`) | `AdminAuthGuard` | `WALLET_READ` / `WALLET_WRITE` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `ProctoringGateway` (`/proctor`, `proctoring.gateway.ts:36-64`) | WS `server.use` middleware | `auth.admin === true`: requires valid `ADMIN` JWT + active DB admin + `hasPermission(admin.role, 'proctor.view')`; student requires `USER` JWT + `sessionForSocket` ownership | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `DuelsGateway` (`/duels`, `duels.gateway.ts`) | WS `server.use` middleware | Valid `USER` JWT (`ACCESS`); room/duel authorization verified per event by `socket.data.userId` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |

---

## 5. Privilege Escalation & Separation-of-Duties Controls

1. **Admin Self-Modification Prevention:** `AdminController.updateAdmin` (`apps/api/src/admin/admin.controller.ts:234`) explicitly rejects self-modification (`id === actor.id`), preventing active admins from escalating their own `role` or deactivating themselves. (`IMPLEMENTED_SOURCE_VERIFIED`, `HIGH`)
2. **Dual-Approval Refunds:** Refunds exceeding `payments.policy.refundDualApprovalAbovePaise` (default `50,000` paise / ₹500) cannot be requested and approved by the same `adminId` (`payments.service.ts` / `enterprise-payments.controller.ts`). (`IMPLEMENTED_AND_TEST_VERIFIED`, `HIGH`)
3. **Attempt Reinstate Restriction:** `ProctoringService.reinstateAttempt()` (`apps/api/src/proctoring/proctoring.service.ts:356`) rejects non-`ADMIN` actors, ensuring neither students nor system tasks can reopen submitted attempts. (`IMPLEMENTED_AND_TEST_VERIFIED`, `HIGH`)
4. **Client-Forged Proctor Signal Prevention:** `ProctoringService.ingestFlag` (`apps/api/src/proctoring/proctoring.service.ts:234-236`) rejects client attempts to inject server/admin signals (`ANSWER_COLLUSION`, `ANSWER_TIMING`, `ANSWER_SPEED`, `ADMIN_NOTE`, `LOW_TRUST`, `ATTESTATION_FAILED`, `MULTIPLE_DEVICES`, `CONNECTION_LOST`). (`IMPLEMENTED_SOURCE_VERIFIED`, `HIGH`)
5. **Minor Age Restrictions:** Pre-flight camera proctoring (`proctoring.service.ts:157-159`), real-money/UPI cashouts (`wallet.service.ts:468-597`), and paid duels (`paid-duels.service.ts`) gate on `isMinor(user, age.adultAge)`. (`IMPLEMENTED_SOURCE_VERIFIED`, `HIGH`)

---

## 6. Known Access-Control Gaps & Edge Cases

- **`POST /v1/admin/client-telemetry` Unpermissioned (`SEC-009`):** `AdminController.recordClientTelemetry` (`admin.controller.ts:443-468`) sits behind `@UseGuards(AdminAuthGuard)` without `@RequirePermission(...)`, permitting any active admin regardless of role to emit diagnostic warnings and write `AuditEvent` entries (`ui_error`/`config_conflict`/5xx).
- **`AdminCmsController` Permission Alignment (`SEC-009`):** `GET /v1/admin/cms/banners` (`cms.controller.ts:252`) and `GET /v1/admin/cms/sections` (`286`) check `Permission.TOURNAMENT_READ`, while mutations check `Permission.CMS_WRITE`. Meanwhile `CONTENT` role holds `content.write` and `store.write` but lacks `cms.write`.
- **Unauthenticated Signed URL `GET /v1/proctor/evidence`:** Protected solely by 900s HMAC-SHA256 `(key, exp)` signature (`proctoring.controller.ts:110-125`, `storage.service.ts:127-137`) without admin identity/IP binding (`SEC-006`).
- **5-Second `UserAuthGuard` Local Cache Window:** If Redis is unreachable/circuit-broken (`5s`), `UserAuthGuard` serves cached `ACTIVE` user objects up to 5 seconds after suspension (`auth.guards.ts:33-89`).

---

## 7. Related Documents

- [SECURITY-ARCHITECTURE.md](./SECURITY-ARCHITECTURE.md)
- [FINANCIAL-INTEGRITY.md](./FINANCIAL-INTEGRITY.md)
- [CONFIRMED-SECURITY-FINDINGS.md](./CONFIRMED-SECURITY-FINDINGS.md)
- [../backend/COMPLETE-API-REFERENCE.md](../backend/COMPLETE-API-REFERENCE.md)
