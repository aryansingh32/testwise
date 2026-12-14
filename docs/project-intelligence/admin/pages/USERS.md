# Admin Page: Students Directory & Profile Inspector (`UsersPage`, `UserDetail`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present; investigation strictly read-only on application code)

---

## 1. Scope & Investigation Methodology

Line-by-line inspection of all 469 lines of [`Users.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Users.tsx) (`/users`), [`AdminController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/admin.controller.ts#L250-L440) (`users`, `getUser`, `setUserStatus`), `PetAttribution` schema (`schema.prisma:2613-2656`), and [`EnterpriseAnalyticsController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/enterprise-analytics.controller.ts#L286-L500).

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Line Ranges | Symbols Covered |
| :--- | :---: | :--- | :--- |
| `apps/admin/src/pages/Users.tsx` | 469 | `1-469` (full) | `UsersPage`, `UserDetail`, `Info` |
| `apps/api/src/admin/admin.controller.ts` | 511 | `270-445` | `AdminController.getUser`, `AdminController.setUserStatus` |
| `apps/admin/src/lib/api.ts` | 650 | `355-545` | `PetUserSummary`, `PetAttributionRecord`, `PetDeliveryRecord` |
| `apps/api/prisma/schema.prisma` | 3,217 | `2613-2657` (`rg -A 22`) | `PetDelivery`, `PetAttribution` models |

---

## 3. Permissions & Cross-Domain Coupling

- **Route & Guard:** `/users` (sidebar `App & Growth -> Students`). Guarded by `users.read` (`SUPER_ADMIN`, `OPERATIONS`, `FRAUD`, `FINANCE`, `SUPPORT`, `SECURITY`, `DATA_OFFICER` — note `INCIDENT_COMMANDER` and `CONTENT` do not hold `users.read`).
- **Action & Cross-Query Gating inside `UserDetail` (`Users.tsx:111, 133, 139, 419, 437, 450`):**
  - Core profile (`GET /v1/admin/users/:id`): `users.read`.
  - Device, Network, IPs, Wallet & Journey sections (`GET /v1/admin/enterprise/analytics/user/:id/overview` & `/journey`): gated by `can('analytics.read')` (`Users.tsx:133, 139, 301`). Roles without `analytics.read` (`FINANCE`, `SUPPORT`) only see the summary engagement/Pet strip sourced from `getUser`!
  - Deep-links to `/finance/orders/:id` check `can('finance.read')`; deep-links to `/support/tickets/:id` check `can('support.read')`.
  - Suspend / Reinstate (`PATCH /v1/admin/users/:id/status`): gated by `can('users.write')` (`SUPER_ADMIN`, `FRAUD`) and hidden when `data.deletedAt` is set (`Users.tsx:450`).

---

## 4. Detailed Functionality

- **Directory Table (`UsersPage`, `Users.tsx:55-106`):**
  - SearchBar (`q`: searches email, name, or user ID — synced initially from `?q=` query param, e.g., from `TicketPage`), server-paginated via `Pager` (`GET /v1/admin/users`).
  - Displays student name/email (button opens `UserDetail`), Profile (`School · Class N` / `Exam aspirant` / `Not onboarded`), `language`, `authProvider`, `status` badge, and `createdAt`.
- **Profile Modal (`UserDetail`, `Users.tsx:108-465`):**
  - Identity grid (`email`, `status`, `audience`, `dateOfBirth`, `guardianConsent`, `streakDays`), target `exams`, `xp`, completed tests, orders count, and `totalActiveMs` (`formatDurationHms`).
  - **App Engagement, Dwell & Pet Intelligence (`:190-299`):** Pet psychology segment/persona/confidence, Pet deliveries/clicks/conversions/revenue, top 8 per-page route dwell rows, and top 8 clicked elements.
  - **Device, Network & Telemetry Intelligence (`:301-407`, `analytics.read`):** IPs seen, cookie visitor IDs, device fingerprints, wallet balance, recent wallet txns, redemptions, fraud alerts, and recent 12 journey clicks/routes.
  - **Account Ledgers (`:409-449`):** Recent attempts (`take: 30` server / `slice(0, 8)` UI), Orders, Test series access (`Enrollment`), Support tickets, Registrations, and `AuditEvent` enforcement history.
  - **Suspend / Reinstate Control (`:450-459`):** Mandatory reason (`>= 3` chars). On `SUSPENDED`, backend (`admin.controller.ts:428-436`) revokes all refresh tokens, sets Redis `revoked:user:{id}` (30s key) + publishes `user:invalidated` pub/sub event so `UserAuthGuard` rejects immediately across replicas, notifies `ACCOUNT_SUSPENDED`, and writes `AuditEvent`.

---

## 5. Confirmed Defects (`ADM-028`)

- **Pet Attributed Revenue & Summary Key Mismatch (`ADM-028`, `PARTIALLY_IMPLEMENTED`, Confidence: `HIGH`):**
  - `AdminController.getUser` (`admin.controller.ts:403-414`) populates `petSummary.attributedGrossPaise` and `petSummary.attributedCoins` (using Prisma `PetAttribution.grossPaise` / `coinAmount`, `schema.prisma:2645-2647`).
  - `Users.tsx:163-166` instead looks for `petSummary?.attributedRevenuePaise ?? petSummary?.cashRevenuePaise ?? petAttributions.reduce(..., a.revenuePaise ?? a.cashPaise ?? a.amountPaise ?? 0)`. Because `attributedGrossPaise` is omitted (and `grossPaise` on raw attribution rows is skipped when `analytics.read` loads `enterprise/analytics/user/:id/overview`), **gross/coin-purchased Pet revenue displays ₹0 (`cashPaise` only if paid in cash)**!

---

## 6. Related Documents

- [USER-INTELLIGENCE.md](./USER-INTELLIGENCE.md)
- [USER-MANAGEMENT.md](../USER-MANAGEMENT.md)
- [SUPPORT.md](./SUPPORT.md)
- [SECURITY-DASHBOARD.md](./SECURITY-DASHBOARD.md)
