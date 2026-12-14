# Page Doc: Admins & Roles (`Admins.tsx`)

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree

---

## 1. Scope & Investigation Methodology

Line-by-line audit of `apps/admin/src/pages/Admins.tsx` and admin account management endpoints in `apps/api/src/admin/admin.controller.ts`.

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/admin/src/pages/Admins.tsx` | 112 | 1-112 |
| `apps/api/src/admin/admin.controller.ts` | 511 | 42-47, 61-70, 204-248 |
| `packages/shared/src/permissions.ts` | 81 | 46-77 |

---

## 3. Actual Implementation & Controls

**Status**: `IMPLEMENTED_SOURCE_VERIFIED` · **Confidence**: `HIGH`

- **Route & Guard**: `/admins`, gated by `admins.manage` (held exclusively by `SUPER_ADMIN`, `permissions.ts:46-77`).
- **UI & API Actions**:
  1. **List Admins (`Admins.tsx:16,28-60`)**: Fetches `GET /v1/admin/admins` (`admin.controller.ts:206-211`) ordered by `createdAt ASC`, displaying `name`, `email`, role `<Select>`, active status badge, and `lastLoginAt`.
  2. **Change Role (`Admins.tsx:29-46`)**: Triggers `window.confirm` before sending `PATCH /v1/admin/admins/:id` with `{ role }`. Validates role key against `Object.hasOwn(ROLE_PERMISSIONS, body.role)` (`admin.controller.ts:240`).
  3. **Disable / Enable Admin (`Admins.tsx:50-56`)**: Sends `PATCH /v1/admin/admins/:id` with `{ active: !a.active }`. When `active === false`, backend revokes all admin refresh tokens (`tokens.revokeAll('ADMIN', id)`, `admin.controller.ts:244`), and `AdminAuthGuard` immediately rejects subsequent API calls on the next request (`auth.guards.ts:108`).
  4. **Self-Modification Protection (`Admins.tsx:36,51`; `admin.controller.ts:234`)**: Both UI (`a.id === me`) and API (`if (id === me.id) throw new ForbiddenException(...)`) block an operator from changing their own role or disabling themselves.
  5. **Create Admin Modal (`Admins.tsx:77-112`; `admin.controller.ts:213-224`)**: Enforces name length `2..80`, `@` check, password `10..72` chars AND UTF-8 `<= 72` bytes (`TextEncoder`, matching bcrypt's 72-byte limit). Backend hashes with `bcrypt.hash(body.password, 12)` and rejects duplicate emails with `409 ConflictException`.
  6. **Role Permissions Reference Card (`Admins.tsx:62-71`)**: Iterates `ROLE_PERMISSIONS` from `@testwise/shared` and renders every role's granted permission strings.
- **Auditing**: Both `admin.create` and `admin.update` log `AuditEvent` (`entityType: 'AdminUser'`) with `publicAdmin` snapshots (excluding `passwordHash`).

---

## 4. Known Limitations

- No password reset, password rotation, name editing, or admin deletion controls exist in `Admins.tsx` or `adminUpdateSchema` (`admin.controller.ts:42-47`).
- Changing an admin's role updates `AdminUser.role` in Postgres immediately (enforced on next backend request), though the target admin's client SPA (`localStorage['tw_admin_session'].admin.permissions`) only updates on refresh rotation or re-login.

---

## 5. Related Documents

- [ADMIN-PERMISSIONS.md](../ADMIN-PERMISSIONS.md)
- [LOGIN.md](./LOGIN.md)
- [AUDIT.md](./AUDIT.md)
