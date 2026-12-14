# Admin Permissions & RBAC Enforcement Audit

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree

---

## 1. Scope & Investigation Methodology

Verification of how Testwise's 9 `AdminRole`s and 36 `Permission` keys (`packages/shared/src/permissions.ts`) are defined, issued during authentication, enforced in `apps/admin/src/components/Layout.tsx` + page components (`can()`), and enforced by NestJS `AdminAuthGuard` across every admin backend controller.

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `packages/shared/src/enums.ts` | 304 | 1-304 (`AdminRole`) |
| `packages/shared/src/permissions.ts` | 81 | 1-81 (36 permissions, `ROLE_PERMISSIONS`, `hasPermission`) |
| `apps/api/src/common/auth.guards.ts` | 134 | 91-134 (`RequirePermission`, `AdminAuthGuard`, `AdminActor`) |
| `apps/api/src/admin/admin.controller.ts` | 511 | 1-511 |
| `apps/api/src/admin/enterprise.controller.ts` | 215 | 1-215 |
| `apps/api/src/admin/enterprise-analytics.controller.ts` | 746 | 1-30 (class guard) |
| `apps/api/src/admin/enterprise-operations.controller.ts` | 901 | 1-190, 550-690 + `@RequirePermission` scan |
| `apps/admin/src/components/Layout.tsx` | 354 | 55-186 (`NAV`, `PAGE_PERMISSIONS`, `PageAccess`) |
| `apps/admin/src/lib/api.ts` | 650 | 41-62, 165-190, 316 (`can`) |
| `apps/admin/src/pages/Admins.tsx` | 112 | 1-112 |
| Repo-wide `rg` over `@RequirePermission` / `ANALYTICS_WRITE` | — | Every `@Controller('v1/admin...')` file (`steps/377/output.txt`) |

---

## 3. Roles & Permissions Definition

**Status**: `IMPLEMENTED_SOURCE_VERIFIED` · **Confidence**: `HIGH`

Defined identically for frontend and backend in `packages/shared/src/permissions.ts:3-81`:

| Role | Assigned Count | Exact Permissions (`ROLE_PERMISSIONS`, `permissions.ts:46-77`) |
|---|---:|---|
| `SUPER_ADMIN` | 36 | All 36 values in `Permission` (`permissions.ts:44,47`) |
| `OPERATIONS` | 20 | `dashboard.view`, `content.read`, `tournament.read`, `tournament.write`, `cms.write`, `users.read`, `config.read`, `audit.read`, `store.write`, `results.write`, `support.read`, `support.write`, `notify.send`, `finance.read`, `wallet.read`, `proctor.view`, `analytics.read`, `monitoring.read`, `incidents.read`, `security.read` |
| `FRAUD` | 14 | `dashboard.view`, `tournament.read`, `users.read`, `users.write`, `audit.read`, `results.write`, `support.read`, `wallet.read`, `proctor.view`, `proctor.act`, `security.read`, `security.write`, `analytics.read`, `exports.read` |
| `FINANCE` | 11 | `dashboard.view`, `tournament.read`, `users.read`, `audit.read`, `finance.read`, `finance.write`, `support.read`, `wallet.read`, `wallet.write`, `payments.read`, `payments.write` |
| `SECURITY` | 9 | `dashboard.view`, `security.read`, `security.write`, `analytics.read`, `exports.read`, `incidents.read`, `monitoring.read`, `users.read`, `audit.read` |
| `INCIDENT_COMMANDER` | 8 | `dashboard.view`, `incidents.read`, `incidents.write`, `monitoring.read`, `monitoring.write`, `analytics.read`, `security.read`, `exports.read` |
| `SUPPORT` | 7 | `dashboard.view`, `tournament.read`, `users.read`, `support.read`, `support.write`, `finance.read`, `wallet.read` |
| `CONTENT` | 6 | `dashboard.view`, `content.read`, `content.write`, `content.review`, `tournament.read`, `store.write` |
| `DATA_OFFICER` | 6 | `dashboard.view`, `exports.read`, `exports.write`, `analytics.read`, `audit.read`, `users.read` |

---

## 4. Enforcement Architecture (UI + API)

```mermaid
sequenceDiagram
  participant UI as "Admin SPA (can() + PageAccess)"
  participant API as "NestJS AdminAuthGuard"
  participant DB as "PostgreSQL AdminUser"
  UI->>API: "Request + Bearer ADMIN JWT"
  API->>API: "tokens.verifyAccess('ADMIN', token)"
  API->>DB: "prisma.adminUser.findUnique({ where: { id: sub } })"
  DB-->>API: "admin record (role, active)"
  alt "!admin || !admin.active"
    API-->>UI: "401 UnauthorizedException('Admin account disabled')"
  else "active"
    API->>API: "reflector.getAllAndOverride(PERMISSION_KEY, [handler, class])"
    alt "permission && !hasPermission(admin.role, permission)"
      API-->>UI: "403 ForbiddenException('Missing permission: ...')"
    else "allowed"
      API-->>UI: "200..204 Handler executes"
    end
  end
```

### 4.1 Backend Enforcement Characteristics (`auth.guards.ts:96-120`)
- **Per-request DB re-verification**: Unlike `UserAuthGuard` (which caches for 5s), `AdminAuthGuard` queries `prisma.adminUser.findUnique` on **every** admin API call (`auth.guards.ts:107`), so disabling or changing an admin's role takes effect immediately for access tokens as well as refresh token revocation (`admin.controller.ts:244`).
- **Role Lookup Is Server-Authoritative**: `hasPermission(admin.role, permission)` evaluates `ROLE_PERMISSIONS[admin.role]` from the DB row (`auth.guards.ts:115`), not from JWT claims or client-supplied headers.
- **`publicAdmin` Payload (`admin.controller.ts:61-70`)**: Returns computed `permissions: ROLE_PERMISSIONS[a.role]`, stored client-side in `tw_admin_session` and evaluated by `can(perm)` (`api.ts:316`).

### 4.2 Exceptions / Guard-Only Routes (No `@RequirePermission`)
Two authenticated endpoints deliberately omit `@RequirePermission(...)`, allowing any active admin role:
1. `GET /v1/admin/auth/me` (`admin.controller.ts:126-130`): Uses `@UseGuards(AdminAuthGuard)` only; returns caller's `publicAdmin`.
2. `POST /v1/admin/client-telemetry` (`admin.controller.ts:443-469`): On class `@UseGuards(AdminAuthGuard)` without method `@RequirePermission`, enabling every admin role's browser to report UI errors and 5xx telemetry (`Throttle` 60/min).

---

## 5. Backend Controller Guard Matrix

Verified across all admin controllers (`steps/377/output.txt:1-407`):

| Controller Base Route | File | Class Guard | Method Permissions Enforced |
|---|---|---|---|
| `v1/admin/auth` | `admin.controller.ts:80` | None (`login`/`refresh`/`logout`), `AdminAuthGuard` on `me` | None (5/min throttle + 5-fail/15m Redis lockout on `login`) |
| `v1/admin` | `admin.controller.ts:133` | `AdminAuthGuard` | `dashboard`: `DASHBOARD_VIEW`; `admins/*`: `ADMINS_MANAGE`; `users/*`: `USERS_READ` / `USERS_WRITE`; `audit`: `AUDIT_READ`; `client-telemetry`: guard only |
| `v1/admin/enterprise/monitoring` | `enterprise.controller.ts:16` | `AdminAuthGuard` + **`MONITORING_READ`** | `dashboards`/`widgets` POST/PATCH/DELETE override to `MONITORING_WRITE` |
| `v1/admin/enterprise/analytics` | `enterprise-analytics.controller.ts:13` | `AdminAuthGuard` + **`ANALYTICS_READ`** | All 15 endpoints inherit `ANALYTICS_READ` |
| `v1/admin/enterprise/security` | `enterprise-security.controller.ts:21` | `AdminAuthGuard` | Per-method `SECURITY_READ` / `SECURITY_WRITE` |
| `v1/admin/enterprise` (incidents/ops) | `enterprise-operations.controller.ts:154` | `AdminAuthGuard` | Per-method `INCIDENTS_READ` / `INCIDENTS_WRITE`, except `GET incidents/experiments` → `ANALYTICS_READ` (`:555`) |
| `v1/admin/enterprise/exports` | `enterprise-exports.controller.ts:57` | `AdminAuthGuard` | Per-method `EXPORTS_READ` / `EXPORTS_WRITE` |
| `v1/admin/enterprise/payments` | `enterprise-payments.controller.ts:22` | `AdminAuthGuard` | Per-method `PAYMENTS_READ` / `PAYMENTS_WRITE` |
| `v1/admin/questions` | `questions.controller.ts:205` | `AdminAuthGuard` | `CONTENT_READ` / `CONTENT_WRITE` (plus review/audit routes) |
| `v1/admin/import-jobs` | `import-jobs.controller.ts:68` | `AdminAuthGuard` | `CONTENT_READ` / `CONTENT_WRITE` |
| `v1/admin/taxonomy` | `catalog.controller.ts:292` | `AdminAuthGuard` | `CONTENT_READ` / `CONTENT_WRITE` |
| `v1/admin/tests` | `admin-ops.controller.ts:44` | `AdminAuthGuard` | `CONTENT_READ` / `CONTENT_WRITE` / `CONTENT_REVIEW` |
| `v1/admin/store` | `admin-ops.controller.ts:98` | `AdminAuthGuard` | `CONTENT_READ` / `STORE_WRITE` / `FINANCE_READ` |
| `v1/admin/tournaments` | `tournaments.controller.ts:30` | `AdminAuthGuard` | `TOURNAMENT_READ` / `TOURNAMENT_WRITE` |
| `v1/admin/duels` | `duels.controller.ts:64` | `AdminAuthGuard` | `TOURNAMENT_READ` / `CONFIG_READ` / `CONFIG_WRITE` |
| `v1/admin/paid-duels` | `duels.controller.ts:134` | `AdminAuthGuard` | `TOURNAMENT_READ` / `TOURNAMENT_WRITE` |
| `v1/admin/proctor` | `proctoring.controller.ts:128` | `AdminAuthGuard` | `PROCTOR_VIEW` / `PROCTOR_ACT` |
| `v1/admin/results` | `admin-ops.controller.ts:344` | `AdminAuthGuard` | `TOURNAMENT_READ` / `RESULTS_WRITE` / `FINANCE_WRITE` |
| `v1/admin/support` | `admin-ops.controller.ts:398` | `AdminAuthGuard` | `SUPPORT_READ` / `SUPPORT_WRITE` / `USERS_WRITE` |
| `v1/admin/notifications` | `notifications.controller.ts:60` | `AdminAuthGuard` | `SUPPORT_READ` / `NOTIFY` |
| `v1/admin/cms` | `cms.controller.ts:224` | `AdminAuthGuard` | `TOURNAMENT_READ` / `CMS_WRITE` |
| `v1/admin/wallet` & `referral` | `wallet.controller.ts:111`, `referral.controller.ts` | `AdminAuthGuard` | `WALLET_READ` / `WALLET_WRITE` |
| `v1/admin/finance` | `admin-ops.controller.ts:251` | `AdminAuthGuard` | `FINANCE_READ` / `FINANCE_WRITE` |
| `v1/admin/config` | `app-config.controller.ts:18` | `AdminAuthGuard` | `CONFIG_READ` / `CONFIG_WRITE` |
| `v1/admin/pet` | `pet.controller.ts:151` | `AdminAuthGuard` | `CONFIG_READ` / `CONFIG_WRITE` |
| `v1/admin/ai` | `ai.controller.ts:108` | `AdminAuthGuard` | `CONTENT_READ` / `CONTENT_WRITE` / `CONTENT_REVIEW` / `PROCTOR_VIEW` |

---

## 6. Verified RBAC Bugs, Mismatches & Unconsumed Permissions

1. **`ADM-001` (`Layout.tsx:159,168`) — UI Route Guard Precedence Bug (`BROKEN`, Confidence: `HIGH`)**:
   - `PAGE_PERMISSIONS` places `[/^\/users(\/|$)/, 'users.read']` at line 159 and `[/^\/users\/intelligence(\/|$)/, 'analytics.read']` at line 168.
   - `INCIDENT_COMMANDER` has `'analytics.read'` (`permissions.ts:75`), sees `"User Intelligence"` in `NAV` (`Layout.tsx:61`), navigates to `/users/intelligence`, and is falsely rejected by `PageAccess` (`Layout.tsx:184`) for lacking `'users.read'`. Backend `EnterpriseAnalyticsController` (`enterprise-analytics.controller.ts:15`) only requires `ANALYTICS_READ`.
2. **`ADM-007` (`Layout.tsx:63,170`; `BusinessIntelligence.tsx:143,169`; `enterprise.controller.ts:18`; `pet.controller.ts:224`) — Cross-Permission Page Failure (`BROKEN`, Confidence: `HIGH`)**:
   - `/business` (`BusinessIntelligence`) is gated in both `NAV` and `PAGE_PERMISSIONS` solely by `analytics.read`.
   - However, its `Revenue` and `Users` tabs call `GET /v1/admin/enterprise/monitoring/business` (`MONITORING_READ`), and its `Experiments` tab calls `GET /v1/admin/pet/analytics` (`CONFIG_READ`).
   - Result: `DATA_OFFICER` and `FRAUD` have `analytics.read` without `monitoring.read` or `config.read` → **403 Forbidden** on Revenue, Users, and Experiments tabs; `SECURITY` and `INCIDENT_COMMANDER` lack `config.read` → **403 Forbidden** on Experiments tab (though `incidents/experiments` catches or succeeds independently).
3. **`ADM-008` (`admin.controller.ts:148-202` vs `Dashboard.tsx:57-65,126-130`) — Sensitive Data Over-Exposure on `GET /v1/admin/dashboard` (`PARTIALLY_IMPLEMENTED`, Confidence: `HIGH`)**:
   - `GET /v1/admin/dashboard` checks only `Permission.DASHBOARD_VIEW` (granted to **all 9 roles**).
   - The JSON payload includes `finance.netRevenuePaise`, `finance.pendingRefunds`, `finance.ordersLast24h`, `support.openTickets`, `users.total`, `needsAttention.openProctorFlags`, and `needsAttention.pendingRedemptions`. `Dashboard.tsx` hides the clickable links (`can('finance.read')`, etc.) on the client, **but renders the KPI numbers (`Revenue`, `Students`, etc.)** and exposes the entire payload to `CONTENT`, `SECURITY`, `DATA_OFFICER`, `INCIDENT_COMMANDER`, etc.
4. **`ADM-011` (`permissions.ts:30`) — Unused `Permission.ANALYTICS_WRITE` (`CONFIGURED_BUT_NOT_CONSUMED`, Confidence: `HIGH`)**:
   - Repo-wide search across `apps/api/src` and `apps/admin/src` shows zero `@RequirePermission(Permission.ANALYTICS_WRITE)` decorators and zero `can('analytics.write')` UI checks. It is held only by `SUPER_ADMIN` (`ALL`, `permissions.ts:44,47`).
5. **Cross-Domain Read Coupling on Store/CMS/Duels/Notifications** (`IMPLEMENTED_SOURCE_VERIFIED`, Confidence: `HIGH`):
   - `CmsPage` (`/cms`) and `DuelsPage` (`/duels`) are gated by `tournament.read` (`Layout.tsx:99,106,156`), while writes require `cms.write`, `config.write`, or `tournament.write` depending on panel/tab.
   - `NotificationsPage` (`/notifications`) is gated by `support.read` (`Layout.tsx:109,158`), while sending/creating campaigns requires `notify.send` (`notifications.controller.ts:106-153`).
   - `StorePage` (`/store`) is gated by `content.read` (`Layout.tsx:92,155`), while writes use `store.write` and order revenue uses `finance.read`.

---

## 7. Related Documents

- [ADMIN-OVERVIEW.md](./ADMIN-OVERVIEW.md)
- [COMPLETE-ADMIN-ROUTES.md](./COMPLETE-ADMIN-ROUTES.md)
- [ADMIN-DASHBOARDS.md](./ADMIN-DASHBOARDS.md)
- [ADMINS.md](./pages/ADMINS.md)
