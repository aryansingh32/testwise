# Page Doc: Login (`Login.tsx`)

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree

---

## 1. Scope & Investigation Methodology

Full line-by-line review of `apps/admin/src/pages/Login.tsx` and its authentication/persistence pipeline across `main.tsx`, `api.ts`, `appearance.ts`, and `AdminAuthController`.

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/admin/src/pages/Login.tsx` | 60 | 1-60 |
| `apps/admin/src/main.tsx` | 164 | 84-103, 147 |
| `apps/admin/src/lib/api.ts` | 650 | 41-190, 288-321 |
| `apps/api/src/admin/admin.controller.ts` | 511 | 74-131 |

---

## 3. Actual Implementation & Control Flow

**Status**: `IMPLEMENTED_SOURCE_VERIFIED` · **Confidence**: `HIGH`

- **Rendering Gate (`main.tsx:85-95`)**: `LoginPage` is not rendered via `<Route path="login">`; instead, when `getSession()` returns `null`, `App` short-circuits before `<Routes>` and renders `<LoginPage />`. If an already-authenticated operator visits `/login`, `<Route path="login" element={<Navigate to="/" replace />} />` (`main.tsx:147`) redirects back to `/`.
- **UI Controls (`Login.tsx:6-60`)**:
  - Top-right `Appearance` dropdown (`system | light | dark`, backed by `localStorage['testwise-admin-appearance']`, `Login.tsx:29-34`).
  - Controlled `email` (`type="email"`, `maxLength={254}`, `autoComplete="username"`) and `password` (`type="password"`, `maxLength={128}`, `autoComplete="current-password"`) inputs.
  - Inline `<ErrorBox error={error} />` and single `Sign in` submit button disabled while `busy`.
- **API & Auth Pipeline (`api.ts:288-310`, `admin.controller.ts:89-109`)**:
  - Submits `POST ${API_BASE}/v1/admin/auth/login` with `{ email, password }`. Does **not** use `api()` (no automatic retry or bearer header).
  - Server throttles to 5 requests/min (`@Throttle`), checks Redis lockout key `admin-login-fail:${body.email}` (`>= 5` failures → `429` "Too many failed sign-in attempts. Try again in 15 minutes."), and performs constant-time `bcrypt.compare` against `admin.passwordHash` or `DUMMY_ADMIN_HASH` (`admin.controller.ts:78,94-105`).
  - On failure: increments Redis counter with 15-minute TTL and writes `AuditEvent` (`admin.login_failed`).
  - On success: resets counter, updates `adminUser.lastLoginAt`, writes `AuditEvent` (`admin.login`), issues `accessToken` + `refreshToken` + `publicAdmin` payload (`id`, `email`, `name`, `role`, `permissions`).
  - Frontend validates response shape via `isAdminSession()` (`api.ts:53-62`), persists to `localStorage['tw_admin_session']`, notifies listeners (`main.tsx:88-91`), and unmounts `<LoginPage />` to reveal the previously requested URL.

---

## 4. Edge Cases, Failure Handling & Limitations

- **MFA Not Implemented (`STUB_OR_PLACEHOLDER` / Planned)**: Code comment at `admin.controller.ts:75-77` explicitly notes *"Temporary admin auth (email + password). MFA will be enforced when Firebase Identity Platform is connected."* There is no OTP/TOTP/MFA challenge.
- **Per-Email Lockout**: Lockout keys only on `body.email` (`admin-login-fail:${email}`), not IP.
- **No Password Reset / Self-Service UI**: Admins cannot reset forgotten passwords from `LoginPage`; a `SUPER_ADMIN` must create a new account or update records externally (notice `Admins.tsx` only patches `active`/`role`, not password!).

---

## 5. Related Documents

- [ADMIN-OVERVIEW.md](../ADMIN-OVERVIEW.md)
- [ADMINS.md](./ADMINS.md)
