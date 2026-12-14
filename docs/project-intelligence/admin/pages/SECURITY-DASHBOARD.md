# Admin Page: Security Dashboard (`SecurityDashboard`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present; investigation strictly read-only on application code)

---

## 1. Scope & Investigation Methodology

Line-by-line inspection of all 1,595 lines of [`SecurityDashboard.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/SecurityDashboard.tsx) (`/security`), [`ThreatMap.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/components/ThreatMap.tsx), [`EnterpriseSecurityController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/enterprise-security.controller.ts), [`SecurityEnforcerMiddleware`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/security-enforcer.middleware.ts), and [`TelemetryService`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/telemetry/telemetry.service.ts#L500-L681).

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Line Ranges | Symbols Covered |
| :--- | :---: | :--- | :--- |
| `apps/admin/src/pages/SecurityDashboard.tsx` | 1,595 | `1-1595` (full, 3 chunks) | `SecurityDashboard`, `BlockIPModal`, `BlockDeviceModal`, `RateLimitModal`, `WAFRuleModal`, `TestWAFModal`, `VerifyCoinsModal`, `FraudAlertModal` |
| `apps/admin/src/components/ThreatMap.tsx` | 359 | `1-359` (full) | `ThreatMap`, `ThreatTooltip`, `projectCoord` |
| `apps/api/src/admin/enterprise-security.controller.ts` | 503 | `1-503` (full) | `EnterpriseSecurityController` |
| `apps/api/src/admin/security-enforcer.middleware.ts` | 201 | `1-201` (full) | `SecurityEnforcerMiddleware` (`use`, `loadRules`, `ipMatchesCidr`) |
| `apps/api/src/telemetry/telemetry.service.ts` | 681 | `500-681` | `recordHttpActivity`, `checkDeviceSharing`, `ensureFraudAlert`, `runFraudScan` |
| `apps/api/src/app.module.ts` | 220 | `1-220` (full) | Global `consumer.apply(SecurityEnforcerMiddleware).forRoutes('*')` registration (`:218`) |

---

## 3. Permissions & Navigation

- **Route:** `/security` (`Intelligence & Analytics -> Security Dashboard`).
- **RBAC:**
  - Read (`security.read` — `SUPER_ADMIN`, `OPERATIONS`, `FRAUD`, `SECURITY`, `INCIDENT_COMMANDER`): grants access to all 7 tabs, `POST /waf-rules/test` sandbox (`enterprise-security.controller.ts:248`), and read-only `GET /coin-integrity` (`:321`).
  - Write (`security.write` — `SUPER_ADMIN`, `FRAUD`, `SECURITY`): gates IP block/unblock, Device ban/unban, Rate limit CRUD, WAF CRUD/mode toggles, `Scan for Fraud`, `Verify & Flag Discrepancies`, and Fraud Alert resolution (including wallet freeze & account suspension).

---

## 4. Tab-by-Tab Controls & Runtime Enforcement

| Tab | Controls & Modals | API Endpoints | Live Runtime Consumer & Verification |
| :--- | :--- | :--- | :--- |
| **`overview`** (`:422-519`) | 4 live KPIs (30s poll), interactive SVG `ThreatMap`, OWASP compliance card, `Test WAF Sandbox`, `Verify Coin Integrity`. | `GET .../live`, `GET .../owasp-status` | **Partially Synthetic Map (`ADM-020`):** Request/alert telemetry is real (`RequestLog` 401/403/429 bursts + open `FraudAlert`s), but `enterprise-security.controller.ts:476-489` hardcodes lat/lon coordinates to Mumbai (`19.076, 72.8777`) and Delhi (`28.6139, 77.209`) rather than real GeoIP! |
| **`ip-blocks`** (`:521-582`, `BlockIPModal`) | Add IP/CIDR (`isPermanent` or `expiresAt`), `Unblock`. | `GET/POST/DELETE .../blocked-ips` | **Enforced (`IMPLEMENTED_SOURCE_VERIFIED`, `HIGH`):** `SecurityEnforcerMiddleware` checks IPv4 CIDR rules on every request (`:128-131`) returning `403 IP_BLOCKED` (only `127.0.0.1` hitting `/v1/admin/enterprise/security` is exempt). |
| **`device-bans`** (`:584-637`, `BlockDeviceModal`) | Ban fingerprint (`userId` optional, `expiresAt` optional), `Unban`. | `GET/POST/DELETE .../blocked-devices` | **Enforced (`IMPLEMENTED_SOURCE_VERIFIED`, `HIGH`):** Middleware matches `x-device-id` / `x-device-fingerprint` headers (`:134-141`) returning `403 DEVICE_BLOCKED`. |
| **`rate-limits`** (`:639-711`, `RateLimitModal`) | Path prefix, method (`ALL \| GET \| ...`), limit, window (s), scope (`ip \| user \| device \| composite`), enable/disable/edit/delete. | `GET/POST/PATCH/DELETE .../rate-limits` | **Partially Enforced (`ADM-021`, `PARTIALLY_IMPLEMENTED`, `HIGH`):** Redis counter `dynrl:{id}:{subjectKey}` enforces `429 RATE_LIMITED` (`:187-197`), **however** `keyGenerator` `'user'` and `'composite'` silently fall back to `ip` (`:190` only checks `'device'` vs `ip`). |
| **`waf`** (`:713-828`, `WAFRuleModal`, `TestWAFModal`) | Create/edit rules (`name`, `target`, `action`, `condition`, `severity`, `priority`, `enabled`, `testMode`), `Enable/Disable`, `Go Live / Set Test`, `Test Rule Sandbox`. | `GET/POST/PATCH/DELETE .../waf-rules`, `POST .../waf-rules/test` | **Partially Enforced (`ADM-022`, `PARTIALLY_IMPLEMENTED`, `HIGH`):** Middleware evaluates `condition` regex (<=240 chars) or substring (`:99,176`) against concatenated `rawUrl + decodedUrl + ua + rawBody`. `target` (`uri\|body\|headers\|query\|ip\|user_agent`) and `severity` exist **only in `description`** (`:197`) and are ignored at runtime; `challenge` and `rate_limit` actions only log warnings — only `action === 'block' && !testMode` blocks (`403 WAF_BLOCKED`, `:179-181`). |
| **`fraud`** (`:830-905`, `VerifyCoinsModal`, `FraudAlertModal`) | `Scan for Fraud`, list/triage `FraudAlert`s (`open \| investigating \| confirmed_fraud \| false_positive \| resolved`), optionally `Freeze user's coin wallet` and `Suspend user account & revoke tokens`; `Verify Coin Integrity` modal audits wallets vs `WalletTxn`. | `GET .../fraud-alerts`, `POST .../fraud-alerts/scan`, `PATCH .../fraud-alerts/:id`, `GET .../coin-integrity`, `POST .../coin-integrity/verify` | **Implemented (`IMPLEMENTED_SOURCE_VERIFIED`, `HIGH`):** `runFraudScan` detects `redemption_velocity` (>=4/24h), `payment_failure_burst` (>=5/1h), and `multi_ip_hopping` (>=6 IPs/24h). Triage atomically freezes `Wallet`, suspends `User`, writes `AuditEvent`, and broadcasts Redis `revoked:user:{id}` + `user:invalidated`. Note: `VerifyCoinsModal` scans at most `take: 2000` wallets (`:340`), and `SecurityDashboard.tsx:302` looks for an unreturned `res.scannedUsers` field (`runFraudScan` returns `scannedAt, alertsEvaluated, alertsCreated`). |
| **`owasp`** (`:907-952`) | Refresh OWASP compliance posture table. | `GET .../owasp-status` | **Partially Complete (`PARTIALLY_IMPLEMENTED`, `HIGH`):** Evaluates 7 categories (`A01, A02, A03, A04, A05, A07, A08`) from real counters + descriptive prose; omits A06, A09, and A10 despite "OWASP Top 10" title. |

---

## 5. Multi-Replica Middleware Caching Note

- `EnterpriseSecurityController` calls `this.enforcer.invalidateCache()` on every IP/Device/RateLimit/WAF mutation (`enterprise-security.controller.ts:61, 72, 105, 116, 139, 165, 176, 205, 231, 242`).
- Because `SecurityEnforcerMiddleware` stores its rule snapshot in local process memory with a **3-second TTL** (`security-enforcer.middleware.ts:107`) without Redis pub/sub invalidation, rules propagate to sibling API containers (`api1` vs `api2` behind Caddy) within up to **3 seconds**.

---

## 6. Related Documents

- [USER-MANAGEMENT.md](../USER-MANAGEMENT.md)
- [INCIDENT-RESPONSE.md](./INCIDENT-RESPONSE.md)
- [USERS.md](./USERS.md)
- [ADMIN-TO-RUNTIME-MATRIX.md](../ADMIN-TO-RUNTIME-MATRIX.md)
