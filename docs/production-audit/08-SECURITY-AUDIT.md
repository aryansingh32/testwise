# Testwise Cybersecurity & Authentication Audit

**Audit Type:** Focused, read-only static security & authentication review  
**Standards:** OWASP ASVS Level 2 & OWASP API Security Top 10 (2023)  
**Target:** `/home/unknown/Desktop/projects/testwise` (API, Admin Console, Mobile/Web Client, Shared Schemas, Oracle Deploy Config)  
**Audit Date:** 2026-12-20  
**Companion Document:** [auth-and-security.md](./api/auth-and-security.md)

> **Scope & Safety Note:** No application source code was modified during this audit, and production infrastructure was not accessed. Reproduction sections describe theoretical triggering conditions and verification steps at an architectural level without weaponized payloads or exploit scripts. No real `.env` values or secret contents were read or printed.

---

## 1. Executive Summary

Testwise exhibits strong baseline engineering in several core areas: HS256 algorithm pinning with cached `KeyObject` verification, bcrypt(12) password hashing with dummy-hash timing equalization, strict `validateProductionEnvironment` startup guards, flat query parsing (`query parser: 'simple'`), recursive Zod input budgeting (`assertInputBudget`), atomic conditional refresh-token rotation, parameterized Prisma queries, non-leaking exception handling (`AllExceptionsFilter`), and clean git-tracked secret hygiene.

However, the audit identified **24 findings** across the API, WebSocket gateways, admin console, mobile/web client, and dependencies—including **2 Critical (P0)** issues in the Headless Chromium PDF rendering pipeline and **7 High (P1)** issues covering a vulnerable transitive archive dependency, WAF ReDoS, missing admin MFA/credential lifecycle, WebSocket origin/revocation bypasses, refresh-token reuse grace-window suppression, RBAC decorator mismatches, and `localStorage` session token storage.

### Finding Counts by Severity

| Severity | Count | Finding IDs |
| --- | :---: | --- |
| **P0 — Critical** | 2 | `SEC-001`, `SEC-002` |
| **P1 — High** | 7 | `SEC-003`, `SEC-004`, `SEC-005`, `SEC-006`, `SEC-007`, `SEC-008`, `SEC-009` |
| **P2 — Medium** | 9 | `SEC-010`, `SEC-011`, `SEC-012`, `SEC-013`, `SEC-014`, `SEC-015`, `SEC-016`, `SEC-017`, `SEC-018` |
| **P3 — Low / Info** | 6 | `SEC-019`, `SEC-020`, `SEC-021`, `SEC-022`, `SEC-023`, `SEC-024` |
| **Total** | **24** | `SEC-001` – `SEC-024` |

### Top Priority Findings

1. **`SEC-001` (P0):** Bypassable regex HTML sanitizer feeds Headless Chromium launched with `--no-sandbox`, `--allow-file-access-from-files`, `file://` navigation, and no egress blocking — creating a path to local container file disclosure (secrets/environment) and SSRF inside the PDF worker.
2. **`SEC-002` (P0):** Notebook PDF image loader (`resolveImageAsset`) checks literal hostnames only (missing IPv6 bracket notation `[::1]`, DNS resolution/rebinding, HTTP redirects, CGNAT `100.64.0.0/10`, and alternative IP encodings) and passes unvalidated URLs straight to Chromium when server-side `fetch()` fails.
3. **`SEC-003` (P1):** `pnpm audit` reports 1 high-severity advisory: `unzipper@0.10.14` (`GHSA-2756-j7rr-9464`, CWE-22 Zip Slip) pulled in transitively via `exceljs@4.4.0` used for `.xlsx` bulk question imports.
4. **`SEC-004` (P1):** `POST /v1/admin/enterprise/security/waf-rules/test` executes user-supplied regexes up to 500 characters against 4,000-character samples on the Node.js event loop under `SECURITY_READ`; `SecurityEnforcerMiddleware` similarly compiles arbitrary `<240`-char regexes without safe-regex enforcement.
5. **`SEC-005` (P1):** Admin authentication is password-only with no MFA/TOTP/WebAuthn, no self-service password change or reset workflow, and no admin IP restriction.
6. **`SEC-006` (P1):** Both Socket.IO gateways (`/proctor`, `/duels`) reflect any origin (`cors: { origin: true }`), skip `deletedAt`/`revoked:user:*` checks (`ProctoringGateway` omits `user.status` entirely), and do not disconnect live sockets on suspension.
7. **`SEC-007` (P1):** `TokensService.rotate()` suppresses refresh-token family revocation during the 10-second `REUSE_GRACE_MS` window without audit logging or session-family isolation.
8. **`SEC-008` (P1):** RBAC permission mismatches on `AdminProctorController` (`live`/`stopLive` use `PROCTOR_VIEW`), `AdminQuestionsController` (`review`/`bulkReview` use `CONTENT_WRITE` instead of `CONTENT_REVIEW`), and `AdminController.client-telemetry` (no `@RequirePermission`).
9. **`SEC-009` (P1):** Admin SPA and mobile web build persist long-lived bearer access and refresh tokens in `localStorage`.

---

## 2. Scope, Files Reviewed & Positive Controls

### Files Inspected
- **Bootstrap & Common:** `apps/api/src/main.ts`, `apps/api/src/app.module.ts`, `apps/api/src/common/{production-env,tokens.service,auth.guards,storage.service,s3-storage,input-budget,zod.pipe,all-exceptions.filter,audit.service,redis.service,redis-io.adapter}.ts`
- **Auth:** `apps/api/src/auth/{auth.controller,auth.service,firebase-verifier}.ts`, `packages/shared/src/{schemas,permissions,enterprise,ecosystem}.ts`
- **Admin & Security:** `apps/api/src/admin/{admin.controller,admin-ops.controller,security-enforcer.middleware,enterprise-security.controller,enterprise-exports.controller,enterprise-analytics.controller,enterprise-operations.controller,enterprise-payments.controller,enterprise.controller}.ts`
- **Proctoring & Duels:** `apps/api/src/proctoring/{proctoring.controller,proctoring.service,attestation.service,proctoring.gateway,livekit.service}.ts`, `apps/api/src/duels/{duels.gateway,duels.controller,duels.service}.ts`
- **PDF, Student, Wallet, AI, Imports:** `apps/api/src/notebook/{notebook-pdf.service,notebook.controller,notebook.service}.ts`, `apps/api/src/student.controller.ts`, `apps/api/src/wallet/wallet.controller.ts`, `apps/api/src/ai/ai.controller.ts`, `apps/api/src/questions/{questions.controller,import.service}.ts`, `apps/api/src/attempts/attempts.service.ts`, `apps/api/src/payments/payments.service.ts`, `apps/api/src/telemetry/telemetry.service.ts`
- **Clients & Deployment:** `apps/mobile/src/lib/{storage,api}.ts`, `apps/admin/src/lib/api.ts`, `apps/admin/src/components/{MathText,QuestionContentRenderer}.tsx`, `deploy/oracle/{Caddyfile,docker-compose.yml}`, `.gitignore`, `apps/api/.env.example`, `pnpm-lock.yaml`

### Verified Positive Controls
- **Startup Guardrails:** `validateProductionEnvironment` (`apps/api/src/common/production-env.ts:2-16`) enforces ≥32-char distinct `JWT_USER_SECRET`/`JWT_ADMIN_SECRET`, non-empty HTTPS `CORS_ORIGINS` without wildcards/paths/credentials.
- **JWT & Password Hardening:** HS256 algorithm pinning and cached `KeyObject` (`tokens.service.ts:55-63, 92, 133`), `typ` claim separation (`user`/`admin`/`proctor`), bcrypt cost 12 with dummy-hash comparison on unknown emails (`auth.service.ts:32, 83, 130`; `admin.controller.ts:78, 99`), 72-byte password cap (`packages/shared/src/schemas.ts:27-33`), and lowercase trimmed email normalization (`schemas.ts:35`).
- **Input & Error Hygiene:** `app.set('query parser', 'simple')` (`main.ts:44`), `assertInputBudget` (`input-budget.ts:5-17`) invoked inside `ZodPipe` (`zod.pipe.ts:10`) and proctoring flag/heartbeat paths, and `AllExceptionsFilter` (`all-exceptions.filter.ts:70-128`) sanitizes Prisma/HTTP errors without leaking stack traces or request bodies.
- **Ownership & Anti-Leak Controls:** `AttemptsService` checks `userId` ownership on `paperDto`, `begin`, `ownedOpen`, `saveAnswers`, `result` (`attempts.service.ts:210, 258, 422, 453, 878`). `PaymentsService` verifies `userId` ownership and disables `mockPay` in production (`payments.service.ts:334, 375, 536, 568-570`). `StudentAiController.assertQuestionAccess` (`ai.controller.ts:333-387`) blocks explanations during active exams and verifies enrollment/preview/attempt history. `AdminAuthGuard` queries Postgres on every request (`auth.guards.ts:121-122`).
- **Shipping CSV Neutralization:** `AdminWalletController.shippingCsv` (`wallet.controller.ts:256-270`) **properly** neutralizes spreadsheet formulas via `/^[\s]*[=+@-]|^[\t\r\n]/` prefixing `'`.
- **Safe Client-Side Math Rendering:** `MathText.tsx` (`apps/admin/src/components/MathText.tsx:73-78, 102, 375-425`) and `QuestionContentRenderer.tsx:222-227, 243` configure KaTeX with `trust: false` and `throwOnError: false`, and `MathText.tsx` uses `Element.setHTML()` with a strict allowlist and DOM-free React fallback.
- **Firebase Account Linking:** `AuthService.firebase` (`auth.service.ts:165`) links by email only when `f.emailVerified === true`, preventing email-claim account takeover.
- **Public Image/Video Magic Bytes:** `StorageService.saveImage` / `saveVideo` (`storage.service.ts:120-137`) validate extensions, magic bytes, and size limits; `.svg` is excluded from `ALLOWED`.
- **Transport Headers:** Helmet is enabled globally (`main.ts:53-56`) with HSTS in production; Caddy adds `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and strips `Server` (`deploy/oracle/Caddyfile:6-11`), blocking dotfiles (`Caddyfile:37-44`).
- **Password Hash Omission:** `AdminController.getUser` (`admin.controller.ts:282`) and `SupportController.export` (`student.controller.ts:402`) strip `passwordHash`.

---

## 3. Threat Model

```mermaid
flowchart LR
  subgraph Untrusted["Untrusted Clients & Origins"]
    M["Mobile App / Expo Web"]
    A["Admin Browser SPA"]
    EXT["External Origin / Attacker"]
  end

  subgraph Edge["Oracle VM Edge (Caddy TLS)"]
    C["Caddy Reverse Proxy"]
  end

  subgraph TrustAPI["API & Worker Tier (Docker internal)"]
    API["api1 / api2 (NestJS HTTP)"]
    WS["worker (/duels, /proctor WS)"]
    CHR["Headless Chromium (--no-sandbox)"]
    IMP["ExcelJS / AdmZip Importer"]
  end

  subgraph Sensitive["Sensitive Data & Internal Services"]
    DB[("PostgreSQL 17")]
    RD[("Redis 7")]
    FS["Container FS + /repo/apps/api/secrets + /proc/self/environ"]
    IMDS["Cloud Metadata / Internal RFC1918 / CGNAT"]
    S3["Private Evidence / Public Uploads"]
  end

  M -->|HTTPS Bearer JWT| C
  A -->|HTTPS Bearer JWT| C
  EXT -->|Cross-Origin WS / Spoofed Headers| C
  C --> API
  C --> WS
  API --> DB
  API --> RD
  API --> S3
  API -->|Untrusted HTML & URLs| CHR
  CHR -.->|SEC-001 file://| FS
  CHR -.->|SEC-002 HTTP/DNS| IMDS
  API -->|SEC-003/017 .xlsx/.zip| IMP
  WS --> DB
  WS --> RD
```

### Key Assets
1. **Signing secrets & cloud credentials:** `JWT_USER_SECRET`, `JWT_ADMIN_SECRET`, `DATABASE_URL`, `LIVEKIT_API_SECRET`, `FIREBASE_SERVICE_ACCOUNT_PATH` (`/repo/apps/api/secrets/firebase-adminsdk.json` mounted in `docker-compose.yml:22`).
2. **Exam & tournament integrity:** Unreleased questions/answer keys, proctoring evidence/live video streams, device attestation trust.
3. **Financial & coin ledger:** Razorpay orders, wallet balances, double-entry ledger, redemptions, shipping PII.
4. **Student & minor PII:** Emails, phone numbers, dates of birth, guardian consent, behavioral telemetry, proctoring snapshots/audio.
5. **Platform availability:** Single-threaded Node.js event loop across `api1`/`api2`/`worker`.

### Primary Threat Actors
- **Malicious or cheating student** (authenticated `USER`): attempts answer-key theft, proctoring bypass, room eavesdropping, PDF renderer exploitation, or DoS.
- **Compromised or malicious content importer / insider** (lower-privilege `ADMIN` such as `CONTENT`, `OPERATIONS`, `SECURITY` read-only): imports crafted HTML/SVG/XLSX/ZIP content or abuses RBAC gaps and regex testing.
- **External unauthenticated attacker / XSS vector:** targets `localStorage` tokens, cross-origin Socket.IO handshakes, stolen refresh tokens, or admin password-only login.

---

## 4. Detailed Findings

### P0 — Critical

#### `SEC-001` — Server-Side HTML/XSS Injection in Unsandboxed Headless Chromium PDF Renderer
- **Severity:** P0 (Critical)
- **Standards:** OWASP ASVS V5.2.1, V5.2.2, V12.3.1, V14.4; API8:2023 (Security Misconfiguration)
- **Location:**
  - `apps/api/src/notebook/notebook-pdf.service.ts:182-189` (`sanitizeSafeHtml`)
  - `apps/api/src/notebook/notebook-pdf.service.ts:599-605` (SVG data-URI regex check)
  - `apps/api/src/notebook/notebook-pdf.service.ts:651, 662` (`block.html` interpolation and inline `onerror` attribute)
  - `apps/api/src/notebook/notebook-pdf.service.ts:1473-1486` (Chromium launch flags)
  - `apps/api/src/notebook/notebook-pdf.service.ts:1581` (`file://${htmlPath}` navigation)
- **Root Cause:**
  1. `sanitizeSafeHtml` uses a brittle regex blacklist instead of a proper HTML parser/allowlist sanitizer (e.g., DOMPurify / `sanitize-html`). It fails to strip `<svg>`, `<math>`, `<style>`, `<form>`, `<input>`, HTML-entity-obfuscated schemes, `vbscript:`, `data:text/html`, malformed/nested tags, or attributes separated by `/` or whitespace anomalies.
  2. Data-URI SVGs (`lines 599-605`) are similarly checked with a regex blacklist (`/<script|\bon\w+\s*=|javascript:/i`), which does not guard against entity encoding, CDATA, `<foreignObject>`, or CSS references.
  3. Headless Chromium is launched with `--no-sandbox`, `--disable-setuid-sandbox`, and `--allow-file-access-from-files` (`lines 1477-1483`), loads the generated document over `file://` (`line 1581`), and has no CDP request interception or network egress block. Note that `renderBlocksHtml` also inserts an inline `onerror="this.style.display='none'"` handler (`line 662`), confirming JavaScript execution is enabled in the rendering context.
- **Verification Scenario (Conceptual):** Any question `contentBlocks`/`solutionBlocks` entry containing `format: 'html'` with disallowed tags or obfuscated active markup (authored via admin panel, bulk import, or upstream scraped question bank datasets) is passed through `sanitizeSafeHtml` into `notebook.html` and rendered by Chromium when a student triggers `POST /v1/notebook/export/pdf`. Because Chromium executes scripts with `file://` cross-file access enabled and no sandbox, active markup or CSS/resource loads can inspect local files reachable by uid `1000` (including mounted `secrets/firebase-adminsdk.json` and `/proc/self/environ` containing JWT secrets and `DATABASE_URL`).
- **Impact:** Remote/local file read of secrets and environment variables, SSRF from the Chromium process, and full API/database compromise if untrusted question HTML enters the bank.
- **Remediation:**
  1. Replace `sanitizeSafeHtml` with an allowlist-based HTML parser/sanitizer (`sanitize-html` or `DOMPurify` with `jsdom`), strictly allowing only safe formatting tags (`p`, `b`, `strong`, `i`, `em`, `u`, `sub`, `sup`, `br`, `ul`, `ol`, `li`, `code`, `span`, `table`, `thead`, `tbody`, `tr`, `th`, `td`) and zero attributes except validated `colspan`/`rowspan`. Reject `data:image/svg+xml` in PDF exports (rasterize or drop).
  2. Remove `--allow-file-access-from-files` and inline `onerror` handlers. Inline KaTeX fonts as data URIs or serve assets from a local ephemeral allowlist.
  3. Disable JavaScript during PDF rendering (or set a strict Content-Security-Policy meta header: `default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:;` — no scripts, no network, no frames) and enable CDP `Fetch.enable` to fail every request whose scheme is not `data:`/`about:blank` (plus pre-inlined local font files).
  4. Re-enable Chromium sandboxing where supported by the container runtime (seccomp profile / unprivileged user namespace instead of `--no-sandbox`), or isolate PDF rendering in a separate low-privilege worker container with zero secrets mounted and blocked egress.

---

#### `SEC-002` — SSRF, Redirect, IPv6-Bracket & DNS-Rebinding Bypass in Notebook PDF Image Fetcher
- **Severity:** P0 (Critical)
- **Standards:** OWASP ASVS V12.6.1; API7:2023 (Server Side Request Forgery)
- **Location:**
  - `apps/api/src/notebook/notebook-pdf.service.ts:270-291` (`isDisallowedHost`)
  - `apps/api/src/notebook/notebook-pdf.service.ts:594-641` (`resolveImageAsset`)
- **Root Cause:**
  1. `isDisallowedHost(hostname)` performs string-only checks on literal hostnames:
     - **IPv6 bracket bug:** Node's `new URL('http://[::1]/').hostname` returns `'[::1]'` (including brackets), so `host === '::1'` (`line 274`) **never matches**.
     - **Missing IP ranges:** Omits IPv4-mapped IPv6 (`::ffff:127.0.0.1`, `::ffff:169.254.169.254`), IPv6 ULA (`fc00::/7`), IPv6 link-local (`fe80::/10`), CGNAT (`100.64.0.0/10` — Tailscale/OCI internal), and integer/hex/octal/short-form IPv4 notations.
     - **No DNS resolution validation:** A domain resolving to loopback, RFC1918, or cloud metadata (`169.254.169.254`) bypasses string checks; TOCTOU DNS rebinding is also unmitigated.
  2. `fetch(url)` (`line 628`) uses the default `redirect: 'follow'`, so an allowed public host responding with HTTP `301`/`302` to an internal address bypasses `isDisallowedHost`.
  3. On non-200 responses, non-image content types, oversized responses, timeouts, or in `NODE_ENV=test`, `resolveImageAsset` **returns the raw external `url`** (`line 638`), which is embedded directly into `<img src="...">` and fetched unfiltered by Headless Chromium inside the container network.
- **Verification Scenario (Conceptual):** When `POST /v1/notebook/export/pdf` processes a question or branding config (`ctx.cfg.logoUrl`) referencing an external HTTP(S) image URL that uses bracketed IPv6, DNS pointing to a private address, or a 3xx redirect toward internal services (`postgres`, `redis`, `livekit:7880`, `api1:4000`, or OCI metadata `169.254.169.254`), the server-side `fetch()` or fallback Chromium request reaches the internal target.
- **Impact:** Internal network reconnaissance, blind/semi-blind SSRF against internal Docker services and OCI instance metadata (`169.254.169.254`), and potential embedding of internal HTTP responses via Chromium.
- **Remediation:**
  1. Never fall back to returning raw external URLs (`line 638`): return `null` if server-side validation/fetching fails.
  2. Implement a strict egress allowlist of trusted CDN/storage domains (or fetch exclusively from `StorageService`/S3).
  3. If arbitrary HTTPS fetches must remain: enforce `https:` only, resolve DNS via `dns.lookup(..., { all: true })`, parse canonical IP bytes (IPv4 + IPv6 + IPv4-mapped IPv6) with `ipaddr.js`, block all non-global-unicast ranges (loopback, private, link-local, CGNAT `100.64.0.0/10`, multicast, unspecified, metadata), pin the resolved IP in the HTTP agent (`undici` dispatcher/custom `lookup`) to prevent DNS rebinding, set `redirect: 'manual'` and re-validate every hop (max 2–3 redirects).
  4. Combine with Chromium egress blocking (`SEC-001`).

---

### P1 — High

#### `SEC-003` — High-Severity Vulnerable Dependency `unzipper@0.10.14` (GHSA-2756-j7rr-9464)
- **Severity:** P1 (High)
- **Standards:** OWASP ASVS V14.2.1; API8:2023 (Security Misconfiguration)
- **Location:**
  - `pnpm-lock.yaml:8116, 13528, 17553` (`unzipper@0.10.14` via `exceljs@4.4.0`)
  - `apps/api/package.json:41` (`"exceljs": "^4.4.0"`)
  - `apps/api/src/questions/import.service.ts:362` (`await wb.xlsx.load(...)`)
- **Root Cause:** `pnpm audit --json` reports 1 high-severity vulnerability (`id: 1252759`, `GHSA-2756-j7rr-9464`, CWE-22): *unzipper: Zip Slip Arbitrary File Write via Sibling-Prefix Path Validation Bypass*, affecting `<=0.12.4`, patched in `>=0.12.5`. Path: `apps__api>exceljs>unzipper` (`dev: false`).
- **Verification Scenario (Conceptual):** Run `pnpm audit --json`. While `ImportService.readRows()` calls `wb.xlsx.load(data)` in memory rather than `unzipper.Extract` directly to disk, shipping a vulnerable runtime archive library (`dev: false`) leaves any future or indirect extraction path exposed to sibling-prefix path traversal.
- **Impact:** Arbitrary file write outside target extraction directory if any extraction code path is invoked on untrusted ZIP/XLSX archives.
- **Remediation:**
  1. Add a `pnpm.overrides` entry in root `package.json` pinning `"unzipper": ">=0.12.5"` (or upgrade `exceljs` once an upstream release bumps `unzipper`), run `pnpm install`, and verify compatibility of `ImportService` `.xlsx` read/write unit tests.
  2. Add CI gating (`pnpm audit --audit-level=high`) to detect regressions.

---

#### `SEC-004` — ReDoS Exposure in `testWafRule` and `SecurityEnforcerMiddleware`
- **Severity:** P1 (High)
- **Standards:** OWASP ASVS V5.3.4, V11.1.4; API4:2023 (Unrestricted Resource Consumption)
- **Location:**
  - `apps/api/src/admin/enterprise-security.controller.ts:249-260` (`testWafRule`)
  - `apps/api/src/admin/security-enforcer.middleware.ts:108-115, 185-186` (`loadRules`, `use`)
  - `packages/shared/src/enterprise.ts:85-102` (`wafRuleSchema`, `wafTestSchema`)
- **Root Cause:**
  1. `POST /v1/admin/enterprise/security/waf-rules/test` (`enterprise-security.controller.ts:249`) compiles an arbitrary `body.pattern` (up to 500 chars per `wafTestSchema`) using V8's backtracking `new RegExp(body.pattern, 'i')` and runs `.test(body.sample.slice(0, 2000))` synchronously on the main event loop with no safe-regex validation, no length cap comparable to the middleware's 240-char limit, and no timeout/worker isolation. Moreover, it only requires `Permission.SECURITY_READ`, exposing it to read-only roles (`OPERATIONS`, `INCIDENT_COMMANDER`, `FRAUD`, `SECURITY`).
  2. `SecurityEnforcerMiddleware.loadRules()` (`security-enforcer.middleware.ts:111`) only checks `r.condition.length <= 240`; short regexes (<30 chars) with nested quantifiers can still induce exponential backtracking against the 2,500-char `inspect` string on **every incoming HTTP request**, stalling the entire API replica (including active proctored exams).
- **Verification Scenario (Conceptual):** An admin with `SECURITY_READ` submits a regex with ambiguous/nested repetition against a non-matching sample string to `/waf-rules/test`, or a `SECURITY_WRITE` admin saves such a rule (even `<240` chars) via `POST /waf-rules`. Node's single-threaded event loop blocks during backtracking, causing health checks (`/health`) to stall and dropping traffic.
- **Impact:** Complete API replica denial of service (affecting concurrent students and exams), triggered with a single authenticated request.
- **Remediation:**
  1. Replace JavaScript `RegExp` evaluation in both `SecurityEnforcerMiddleware` and `testWafRule` with a linear-time regex engine (`re2` / `node-re2`) that mathematically guarantees O(n) execution with no catastrophic backtracking.
  2. If `re2` cannot be added immediately, validate patterns with `safe-regex2` on creation and test, run `testWafRule` inside a short-lived `worker_threads` worker with a hard timeout (e.g., 50 ms), cap pattern length consistently (≤120 chars), and restrict `testWafRule` to `Permission.SECURITY_WRITE`.
  3. Add rate limiting (`@Throttle`) on `/waf-rules/test`.

---

#### `SEC-005` — Missing Admin MFA, Password Change/Reset Lifecycle & IP Restrictions
- **Severity:** P1 (High)
- **Standards:** OWASP ASVS V2.1, V2.5, V2.8.1 (MFA required for privileged accounts at L2); API2:2023 (Broken Authentication)
- **Location:**
  - `apps/api/src/admin/admin.controller.ts:74-129` (`AdminAuthController`: login comment notes MFA is deferred)
  - `apps/api/src/admin/admin.controller.ts:226-247` (`updateAdmin` — supports only `active` and `role`, no password reset)
  - `apps/api/src/common/auth.guards.ts:115-133` (`AdminAuthGuard`)
- **Root Cause:** Admin authentication relies solely on a static email + password (`adminLoginSchema`). There is no TOTP/WebAuthn MFA enrollment or verification, no step-up authentication for destructive actions (`ADMINS_MANAGE`, `SECURITY_WRITE`, `FINANCE_WRITE`, `EXPORTS_WRITE`, user deletion), no password change or reset endpoint/forced rotation, and no optional IP/network allowlist (e.g., VPN/Tailscale) protecting `/v1/admin/*`.
- **Verification Scenario (Conceptual):** Any compromise, phishing, reuse, or `localStorage` exfiltration of a `SUPER_ADMIN` or `FINANCE` credential/password grants unrestricted access to all admin operations without a second factor; if an admin password is leaked, there is no self-service password rotation UI/API.
- **Impact:** High blast radius for credential compromise (financial payouts, coin adjustments, proctor live streams, user data exports, WAF/maintenance controls).
- **Remediation:**
  1. Implement TOTP (RFC 6238) or WebAuthn/Passkeys as a mandatory second factor for all `AdminUser` accounts (especially `SUPER_ADMIN`, `FINANCE`, `SECURITY`, `DATA_OFFICER`, `FRAUD`), storing encrypted TOTP secrets and hashed recovery codes.
  2. Add authenticated password-change (requiring current password + revoking all other admin refresh tokens) and `SUPER_ADMIN`-initiated password reset with forced change-on-next-login.
  3. Enforce Caddy/middleware IP allowlisting for `/v1/admin/*` where feasible and require step-up MFA for high-risk actions.

---

#### `SEC-006` — WebSocket Origin Reflection (`cors: { origin: true }`) & Missing `deletedAt` / `revoked:user:*` Checks
- **Severity:** P1 (High)
- **Standards:** OWASP ASVS V3.3.1, V3.5, V14.5.3; API2:2023 (Broken Authentication), API8:2023
- **Location:**
  - `apps/api/src/proctoring/proctoring.gateway.ts:25, 49-59`
  - `apps/api/src/duels/duels.gateway.ts:126, 271-289`
  - `apps/api/src/main.ts:59-65` (dead fallback `origins.length ? origins : true`)
  - `apps/api/src/common/auth.guards.ts:45-64` (`user:invalidated` subscribed only in `UserAuthGuard`, not WS gateways)
- **Root Cause:**
  1. Both `@WebSocketGateway` decorators hardcode `cors: { origin: true }`, reflecting any `Origin` header on Socket.IO HTTP polling/upgrade handshakes regardless of `CORS_ORIGINS`. `validateProductionEnvironment` (`production-env.ts:8-15`) validates HTTP `CORS_ORIGINS` only and does not affect the gateway decorators.
  2. `ProctoringGateway.afterInit()` (`lines 49-59`) verifies the student's JWT and calls `proctoring.sessionForSocket(p.sub, attemptId)`, which queries only `proctorSession.findFirst({ where: { attemptId, userId, status: 'ACTIVE' } })` (`proctoring.service.ts:346-348`). It **never checks** `user.status === 'ACTIVE'`, `user.deletedAt`, or Redis `revoked:user:${p.sub}`.
  3. `DuelsGateway.afterInit()` (`lines 281-282`) checks `user.status !== 'ACTIVE'` but **omits** `deletedAt` and `revoked:user:${payload.sub}`.
  4. Neither gateway subscribes to `user:invalidated` to disconnect already-connected sockets when a student is suspended, blocked, or deleted; an already-authenticated socket stays open indefinitely even after revocation. (Additionally, `Admin` sockets on `/proctor` are never disconnected when an admin is deactivated.)
- **Verification Scenario (Conceptual):** A suspended or deleted user holding a still-unexpired 15-minute access token (or already-connected WebSocket) continues sending heartbeats on `/proctor` or maintaining an active session on `/duels`. Any third-party origin can initiate credentialed Socket.IO handshakes against `/proctor` and `/duels`.
- **Impact:** Continued real-time access by suspended/deleted accounts (including live proctored exams and paid duels) and broadened cross-origin attack surface against WebSocket endpoints.
- **Remediation:**
  1. Replace `cors: { origin: true }` on both gateways with a shared origin-validation function reading `CORS_ORIGINS` (matching `main.ts` and rejecting unknown origins in production). Also clean up the dead `: true` ternary branch in `main.ts:61`.
  2. In both gateways' handshake middleware, verify `user.status === 'ACTIVE' && !user.deletedAt` and check Redis `revoked:user:${payload.sub}`.
  3. Subscribe both gateways to `user:invalidated` (and a new `admin:invalidated` channel) to forcibly call `socket.disconnect(true)` on matching active sockets.

---

#### `SEC-007` — Refresh Token Reuse Grace Window Suppresses Theft Detection & Lacks Session-Family Isolation
- **Severity:** P1 (High)
- **Standards:** OWASP ASVS V3.2.2, V3.3.1, V7.2; API2:2023 (Broken Authentication)
- **Location:** `apps/api/src/common/tokens.service.ts:9, 103-116`
- **Root Cause:** `TokensService.rotate()` implements a 10-second `REUSE_GRACE_MS` window (`line 9`). When an already-rotated refresh token is presented within 10 seconds of rotation, it throws `401 "Refresh token was just used; retry with the newest token"` (`line 114`) **without** calling `revokeAll(owner, subjectId)` and **without** emitting an audit event or security alert. There is also no `familyId` column, no device/IP binding on refresh tokens, and no `jti` revocation for access tokens.
- **Verification Scenario (Conceptual):** If an attacker steals a refresh token and rotates it within 10 seconds before or after the victim's client refreshes (e.g., race condition, leaked `localStorage`, or MITM replay), the second request is rejected politely with no session revocation and no audit record. The attacker retains their valid newly issued refresh/access token pair indefinitely (up to 30 days for users, 1 day for admins) with zero alert raised to the user or security team.
- **Impact:** Silent session hijacking window with suppressed reuse telemetry and no breach notification.
- **Remediation:**
  1. Either eliminate `REUSE_GRACE_MS` (preferred for `ADMIN` tokens — set to `0` so any admin reuse triggers immediate revocation) or narrow the user grace window (e.g., ≤2–3 s) **while coordinating refresh client-side** (Web Locks API / cross-tab mutex / single-flight storage sync) and **always** logging an `audit.log` security event (`auth.refresh_reuse_grace`) on grace hits, alerting on repeated hits.
  2. Add a `familyId` column to `RefreshToken` so legitimate multi-device logins can isolate family revocation rather than nuking unrelated devices, and bind optional hashed client metadata (user-agent family/deviceId) to detect anomalous rotation.
  3. Consider tracking `revokedAt` / password-change timestamp (`tokensValidAfter`) on `User` and `AdminUser` to shorten stolen access-token lifetime.

---

#### `SEC-008` — RBAC Permission Mismatches & Missing `@RequirePermission` Decorator
- **Severity:** P1 (High)
- **Standards:** OWASP ASVS V4.1.1, V4.2.1; API5:2023 (Broken Function Level Authorization)
- **Location:**
  - `apps/api/src/proctoring/proctoring.controller.ts:254-266` (`AdminProctorController.live` & `stopLive`)
  - `apps/api/src/questions/questions.controller.ts:401-405, 498-507` (`AdminQuestionsController.bulkReview` & `review`)
  - `apps/api/src/admin/admin.controller.ts:443-469` (`AdminController.recordClientTelemetry`)
  - `packages/shared/src/permissions.ts:7, 26, 52-84`
- **Root Cause:**
  1. **`AdminProctorController` live endpoints (`lines 254-266`):** `POST /v1/admin/proctor/sessions/:id/live` and `.../live/stop` require only `Permission.PROCTOR_VIEW` instead of `Permission.PROCTOR_ACT`. `startLive` (`proctoring.service.ts:620-631`) is a mutating, privacy-sensitive action: it generates an admin LiveKit subscribe token, updates `liveRequested = true`, writes a `ProctorAction` row, and emits `live:start` to trigger the student's camera/mic/screen stream. Consequently, `OPERATIONS` (which has `proctor.view` but **not** `proctor.act` per `permissions.ts:71`) can secretly/actively start and stop live video surveillance on students.
  2. **`AdminQuestionsController` review endpoints (`lines 401-405, 498-507`):** `POST /v1/admin/questions/review` (bulk) and `POST /v1/admin/questions/:id/review` require `Permission.CONTENT_WRITE` rather than `Permission.CONTENT_REVIEW`, defeating separation of duties between authoring and approving questions (whereas `AdminTestsController` `status` correctly uses `CONTENT_REVIEW` at `admin-ops.controller.ts:81`).
  3. **`AdminController.recordClientTelemetry` (`lines 443-469`):** `POST /v1/admin/client-telemetry` has **no** `@RequirePermission` decorator (only class-level `AdminAuthGuard`). Any authenticated admin regardless of role can write arbitrary `ClientDiagnostic` entries into `AuditEvent` (60/min) and flood server warn logs (log-forging/audit pollution).
- **Verification Scenario (Conceptual):** An `OPERATIONS` admin (without `proctor.act`) calls `POST /v1/admin/proctor/sessions/:id/live` to obtain a LiveKit token and initiate student surveillance; a content author with `content.write` only (without `content.review`) self-approves questions; any admin role sends 60 fabricated `ui_error` telemetry events/minute to pollute the immutable `AuditEvent` table.
- **Impact:** Unauthorized live video access to students (including privacy/compliance violation), broken content approval segregation of duties, and audit-log flooding/pollution.
- **Remediation:**
  1. Change `live` and `stopLive` (`proctoring.controller.ts:256, 263`) to `@RequirePermission(Permission.PROCTOR_ACT)` (or introduce a dedicated `PROCTOR_LIVE` permission if `OPERATIONS` needs view-only monitoring).
  2. Change `bulkReview` and `review` (`questions.controller.ts:402, 499`) to `@RequirePermission(Permission.CONTENT_REVIEW)` and consider enforcing four-eyes approval (`reviewerId !== authorId`) for high-stakes exams.
  3. Add `@RequirePermission(Permission.DASHBOARD_VIEW)` (or `CLIENT_TELEMETRY` / strict rate limit + capped audit writes) on `POST /v1/admin/client-telemetry`, sanitize newlines/control chars before calling `this.logger.warn`, and isolate client telemetry from the security `AuditEvent` table (e.g., separate table or sampled logs).

---

#### `SEC-009` — Bearer Access & Refresh Tokens Stored in `localStorage` (Admin Console & Mobile Web)
- **Severity:** P1 (High)
- **Standards:** OWASP ASVS V3.4.1, V3.4.2; API2:2023 (Broken Authentication)
- **Location:**
  - `apps/admin/src/lib/api.ts:90-118` (`tw_admin_session` persisted in `localStorage` with `accessToken` + `refreshToken`)
  - `apps/mobile/src/lib/storage.ts:5-38` (`tw_session` persisted in `globalThis.localStorage` when `Platform.OS === 'web'`)
- **Root Cause:** Both browser applications persist full JWT access tokens and rotating refresh tokens (30-day user / 1-day admin lifetime) in `localStorage`, which is synchronously readable by any JavaScript executing in the same origin (XSS, compromised third-party dependency, browser extension). While native iOS/Android properly uses `expo-secure-store`, web builds lack `HttpOnly; Secure; SameSite` cookie-based session storage.
- **Verification Scenario (Conceptual):** Any XSS flaw on the admin or mobile web origin (or supply-chain compromise of a client npm package) immediately reads `localStorage.getItem('tw_admin_session')` or `'tw_session'`, exfiltrating the refresh token and establishing persistent offline session access.
- **Impact:** Complete account takeover for students or privileged administrators following any client-side script execution.
- **Remediation:**
  1. Migrate both the admin console and Expo web build to store **refresh tokens** in `HttpOnly; Secure; SameSite=Strict` (admin) / `SameSite=Lax` (student) cookies set by `/v1/**/auth/login` and `/refresh`, with CSRF protection (`Origin` validation + custom header / double-submit token).
  2. Hold short-lived access tokens strictly in JavaScript memory (no persistence in `localStorage`/`sessionStorage`), refreshing silently on boot via the `HttpOnly` cookie.
  3. Deploy a strict Content-Security-Policy (`script-src 'self'`) on Caddy for `/srv/admin` and the web build to reduce XSS likelihood in parallel.

---

### P2 — Medium

#### `SEC-010` — BOLA / Entitlement Bypass in Manual Notebook Entry Creation
- **Severity:** P2 (Medium)
- **Standards:** OWASP ASVS V4.2.1; API1:2023 (Broken Object Level Authorization)
- **Location:** `apps/api/src/notebook/notebook.service.ts:189-193, 270-273, 968-1035` (`createManualEntry`, `mapNotebookEntryDto`)
- **Root Cause:** `createManualEntry` allows saving a question if `isPublicQuestion` (`question.status === 'APPROVED' && question.publishEligible === true`) is true and the question is not in `getBlockedAttemptQuestionIds(userId)` (which only checks the calling user's *own* open/unreleased attempts). Unlike `StudentAiController.assertQuestionAccess` (`ai.controller.ts:363-384`), it does **not** verify whether the question belongs exclusively to a paid test series the user has not purchased or to an upcoming/live tournament the user has not yet started. Once saved, the response DTO immediately includes `correctLabels` (`line 270`) and `solutionEn` (`line 273`).
- **Verification Scenario (Conceptual):** An authenticated student who obtains a `questionId` from a paid series or an upcoming tournament (before opening their own attempt) calls `POST /v1/notebook/entries` with that `questionId` and receives the full question, correct answer key, and official solution.
- **Impact:** Paid-content bypass and pre-exam answer-key leakage if question IDs are discoverable.
- **Remediation:** Apply the same entitlement check used by `StudentAiController.assertQuestionAccess`: require `hasLegitimateExposure` (prior practice/duel/released attempt) or verified `freePreview`/active enrollment for the question, AND reject any question included in a scheduled/live/unreleased tournament.

---

#### `SEC-011` — Missing Membership Check on `DuelsGateway` `paid:subscribe_room`
- **Severity:** P2 (Medium)
- **Standards:** OWASP ASVS V4.1.3, V4.2.1; API1:2023 (BOLA)
- **Location:** `apps/api/src/duels/duels.gateway.ts:332-340`
- **Root Cause:** `subscribePaidRoom` joins any authenticated socket directly into `paid_room:${body.roomId}` without verifying that `socket.data.userId` holds a seat in that room (or that the room is public/discoverable). It also omits `roomId` format validation beyond `typeof === 'string'`.
- **Verification Scenario (Conceptual):** Any authenticated student emits `paid:subscribe_room` with an arbitrary `roomId` and receives all `paid:lobby_update` broadcasts emitted for that room (`duels.gateway.ts:226`).
- **Impact:** Unauthorized observation of private/targeted paid-duel room state transitions and seat occupancy.
- **Remediation:** Validate `roomId` with Zod (`z.string().min(1).max(80)`), verify via `PaidDuelsService` that the user is a participant (or that the room is explicitly public lobby metadata without user PII), and limit the number of joined rooms per socket.

---

#### `SEC-012` — CSV Formula Injection in `EnterpriseExportsController.rowsToCsv`
- **Severity:** P2 (Medium)
- **Standards:** OWASP ASVS V5.3.6; API8:2023
- **Location:** `apps/api/src/admin/enterprise-exports.controller.ts:48-55, 158` (contrast positive control: `apps/api/src/wallet/wallet.controller.ts:256-270` `shipping.csv`)
- **Root Cause:** `rowsToCsv` wraps cell values in double quotes and doubles internal quotes, **but does not neutralize leading formula-trigger characters** (`=`, `+`, `-`, `@`, `\t`, `\r`, `\n`). Notably, `AdminWalletController.shippingCsv` (`wallet.controller.ts:261-263`) *does* properly prefix `'` before cells matching `/^[\s]*[=+@-]|^[\t\r\n]/`, creating an inconsistency across CSV exporters.
- **Verification Scenario (Conceptual):** A student sets their `displayName` or triggers telemetry/audit metadata starting with a spreadsheet formula prefix. When an admin exports `users`, `audit_logs`, or `telemetry` as CSV via `/v1/admin/enterprise/exports/jobs` and opens the downloaded file in Excel or LibreOffice Calc, the cell is evaluated as a formula.
- **Impact:** Client-side formula execution/DDE/data exfiltration on admin workstations opening exported CSVs.
- **Remediation:** Extract the formula-neutralization helper already used in `wallet.controller.ts:261-263` into a shared utility (`apps/api/src/common/csv.ts`) and reuse it across `rowsToCsv` and all CSV exporters (including `ImportService` error exports if any).

---

#### `SEC-013` — Missing Magic-Byte Validation & Response Hardening on `PrivateStorageService`
- **Severity:** P2 (Medium)
- **Standards:** OWASP ASVS V12.1.1, V12.2.1, V12.5.1; API8:2023
- **Location:**
  - `apps/api/src/common/storage.service.ts:176-184` (`PrivateStorageService.save`)
  - `apps/api/src/proctoring/proctoring.controller.ts:111-126` (`GET /v1/proctor/evidence`)
- **Root Cause:**
  1. Unlike `StorageService.saveImage`/`saveVideo` (`storage.service.ts:120-137`), `PrivateStorageService.save()` trusts the client-supplied `f.mimetype` header from multipart uploads without verifying file magic bytes (for `image/jpeg`, `image/png`, `image/webp`, or audio containers).
  2. `GET /v1/proctor/evidence` (`proctoring.controller.ts:121-125`) serves files directly via signed query-string URLs with `Content-Type: mimeOf(key)` and no `Content-Disposition: attachment` or `Content-Security-Policy: sandbox; default-src 'none'`. (Helmet supplies `X-Content-Type-Options: nosniff` globally, which helps, though `evidence` returns arbitrary `text/csv`/`application/json` if a signed key ever points to an export file.)
- **Verification Scenario (Conceptual):** A student uploads an HTML/polyglot/arbitrary file to `POST /v1/proctor/attempts/:attemptId/flags` or `/snapshot` declaring `Content-Type: image/jpeg`. The server stores it under `.jpg` with zero byte-signature check.
- **Impact:** Storage of spoofed/malicious payloads masquerading as proctoring evidence and increased risk of client-side parser exploits on admin review workstations; also `signedUrl()` does not restrict keys to the `proctor/` prefix (though `signedUrl` is only called server-side).
- **Remediation:**
  1. Validate magic bytes for all accepted image and audio types inside `PrivateStorageService.save()` (reusing `hasValidImageMagic` and adding audio container checks).
  2. Scope `GET /v1/proctor/evidence` strictly to keys under `proctor/` (never `exports/`), set `Content-Security-Policy: default-src 'none'; sandbox`, `X-Content-Type-Options: nosniff`, and `Content-Disposition: inline` only for verified images/audio (otherwise `attachment`).
  3. Consider logging evidence downloads and shortening `ttlSeconds` (currently 900s) where practical.

---

#### `SEC-014` — Hardcoded Cryptographic Fallbacks (`DEVICE_HASH_SALT` & `evidenceSecret`) Missing From Prod Env Validation
- **Severity:** P2 (Medium)
- **Standards:** OWASP ASVS V6.2.1, V6.4.1; API2:2023
- **Location:**
  - `apps/api/src/proctoring/attestation.service.ts:87-89` (`DEVICE_HASH_SALT ?? 'testwise'`)
  - `apps/api/src/common/storage.service.ts:160-162` (`evidence:${JWT_ADMIN_SECRET ?? 'dev'}`)
  - `apps/api/src/common/production-env.ts:1-16`
- **Root Cause:** `AttestationService.deviceHash` hashes device/key IDs with a hardcoded default salt `'testwise'` if `DEVICE_HASH_SALT` is unset, and `validateProductionEnvironment` (`production-env.ts`) never validates `DEVICE_HASH_SALT` (nor checks it isn't `'change-me'` from `apps/api/.env.example:78`). `evidenceSecret()` falls back to `'evidence:dev'` when `JWT_ADMIN_SECRET` is unset (production blocks missing `JWT_ADMIN_SECRET`, but dev/staging environments share a predictable key and key rotation of `JWT_ADMIN_SECRET` invalidates all evidence links).
- **Verification Scenario (Conceptual):** Deploy production without explicitly setting `DEVICE_HASH_SALT` (or leaving `.env.example`'s `change-me`). All banned device hashes in `BannedDevice` become predictable unsalted SHA-256 digests reversible by rainbow/brute-force lookup of known install IDs/UUIDs.
- **Impact:** Weak pseudonymization of device identifiers (privacy/PII exposure) and predictability of `evidenceSecret` in non-prod environments.
- **Remediation:**
  1. Require `DEVICE_HASH_SALT` (≥32 chars, not `'testwise'`/`'change-me'`) in `validateProductionEnvironment` and remove silent hardcoded fallbacks in production (throw on missing).
  2. Introduce a dedicated `EVIDENCE_SIGNING_SECRET` (with fallback to `JWT_ADMIN_SECRET` only during transition, never `'dev'` in production).
  3. Use HMAC-SHA256 instead of raw `sha256(salt:kind:value)` for `deviceHash`.

---

#### `SEC-015` — Incomplete Revocation in `ProctoringService.block` & `EnterpriseSecurityController.updateFraudAlert`
- **Severity:** P2 (Medium)
- **Standards:** OWASP ASVS V3.3.1, V3.5.3; API2:2023
- **Location:**
  - `apps/api/src/proctoring/proctoring.service.ts:572-585` (`block`)
  - `apps/api/src/admin/enterprise-security.controller.ts:306-315` (`updateFraudAlert`)
- **Root Cause:**
  1. `ProctoringService.block()` suspends the user and calls `this.tokens.revokeAll('USER', s.userId)`, **but omits** setting `revoked:user:${id}` in Redis and publishing `user:invalidated` (unlike `AdminController.setUserStatus` at `admin.controller.ts:429-431`). Consequently, `UserAuthGuard`'s 15-second in-memory cache (`auth.guards.ts:34, 71-78`) stays valid across all replicas for up to 15 seconds after a proctor blocks a student.
  2. `EnterpriseSecurityController.updateFraudAlert()` sets `user.status = 'SUSPENDED'` and sets Redis `revoked:user:*` + `user:invalidated`, **but omits** calling `this.tokens.revokeAll('USER', before.userId)`. Refresh tokens stay active in Postgres, so if the account is later reinstated (or if a stolen token is refreshed), old pre-fraud refresh tokens remain valid.
- **Verification Scenario (Conceptual):** A proctor blocks a cheating student during a live exam (`POST /v1/admin/proctor/sessions/:id/block`); for up to 15 seconds, the student's HTTP requests continue hitting cached `req.user` on other API replicas. Separately, suspending a user via a fraud alert leaves all refresh tokens unrevoked in the DB.
- **Impact:** Delayed enforcement of emergency account suspensions and stale surviving refresh tokens post-fraud investigation.
- **Remediation:** Extract a single shared `UserSuspensionService.suspend(userId, reason, actor)` method that atomically updates `User.status`, revokes all refresh tokens, sets `revoked:user:${id}` in Redis (TTL ≥ max access token TTL or driven by `tokensValidAfter`), and publishes `user:invalidated` (which also disconnects WS clients per `SEC-006`).

---

#### `SEC-016` — WAF Inspection Truncation, Unenforced `target`, Spoofable `X-Device-Id` & IPv4-Only CIDR Bug
- **Severity:** P2 (Medium)
- **Standards:** OWASP ASVS V11.1, V14.4; API4:2023, API8:2023
- **Location:** `apps/api/src/admin/security-enforcer.middleware.ts:17-37, 139-206`
- **Root Cause:**
  1. **Truncation bypass (`lines 183-184`):** Only the first 1,200 chars of `JSON.stringify(req.body)` and first 2,500 chars of `inspect` are inspected; payloads placed past byte 1,200 bypass all WAF rules. Non-JSON bodies (multipart, text) and request headers other than `user-agent` are ignored despite `wafRuleSchema` advertising `target: ['uri', 'body', 'headers', 'query', 'ip', 'user_agent']` (`enterprise.ts:89`), and `rule.target` is never stored or checked.
  2. **Spoofable device headers (`lines 146-153, 201`):** `deviceFp` trusts unverified client headers `x-device-id` / `x-device-fingerprint` for both device blocking and dynamic device-scoped rate limiting (`dynrl:${rl.id}:${subjectKey}`). Rotating the header trivially evades both controls.
  3. **IPv4-only & lax CIDR parser (`lines 17-37`):** `ipv4ToInt` returns `null` for IPv6 (CIDR blocks do not work for IPv6 clients) and accepts empty octets because `Number('') === 0` (e.g., `".1.2.3"` parses as `0.1.2.3`).
  4. **Silent rule-drop (`line 111`):** Rules longer than 240 chars silently fall back to literal substring matching with no admin warning.
  5. **Emergency unlock check (`line 140`):** Exempts `127.0.0.1` for `/v1/admin/enterprise/security` (safe behind Caddy `trust proxy: 1` when properly configured, though fragile if proxy headers are misconfigured).
- **Verification Scenario (Conceptual):** Attackers evade a WAF rule by padding JSON keys before the payload (>1,200 bytes) or rotate `X-Device-Id` on each request to bypass device bans and dynamic rate limits.
- **Impact:** Reduced effectiveness of WAF, IP/CIDR blocks, and dynamic rate limits; false sense of security for admins configuring `target`-scoped rules.
- **Remediation:**
  1. Use an upstream/edge WAF (Cloudflare / ModSecurity / Caddy Coraza) rather than a custom in-process regex middleware.
  2. Validate CIDRs on creation with `ipaddr.js` (supporting IPv4 + IPv6) and reject empty octets.
  3. Bind device-based bans/rate-limits to attested device hashes or authenticated `userId`, not raw client-supplied headers.
  4. Reject unsupported `condition` lengths or `target` values at validation time instead of silently ignoring/degrading them.

---

#### `SEC-017` — Unrestricted In-Memory ZIP Extraction (Zip Bomb / DoS) in Question Import
- **Severity:** P2 (Medium)
- **Standards:** OWASP ASVS V12.1.2, V12.4.1; API4:2023
- **Location:** `apps/api/src/questions/import.service.ts:461-470` (`validate`)
- **Root Cause:** Although the multipart upload cap limits the compressed `.zip` to 50 MB (`questions.controller.ts:247`), `validate()` calls `new AdmZip(images.buffer)` and iterates over **every** entry invoking `entry.getData()` (`line 468`) into an in-memory `Map` with **no** entry-count cap, **no** per-entry uncompressed size cap, and **no** cumulative uncompressed byte cap.
- **Verification Scenario (Conceptual):** A `CONTENT_WRITE` admin uploads a small highly compressed archive (zip bomb) whose entries expand to gigabytes in RAM; `entry.getData()` exhausts Node.js heap/container memory and crashes the API replica.
- **Impact:** Memory exhaustion / OOM crash of an API container handling concurrent students.
- **Remediation:** Enforce strict zip extraction guards before calling `entry.getData()`: max entry count (e.g., 500), max single-entry uncompressed size (`MAX_IMAGE_BYTES = 5 MB` via `entry.header.size`), max total uncompressed size (e.g., 100 MB), reject suspicious compression ratios (>100:1), ignore unexpected extensions before decompression, and stream/count actual decompressed bytes rather than trusting zip header metadata alone.

---

#### `SEC-018` — Unvalidated Payloads on `DuelsGateway` Events & `AdminDuelsController.updateBotConfig`
- **Severity:** P2 (Medium)
- **Standards:** OWASP ASVS V5.1.1, V5.1.3; API3:2023, API8:2023
- **Location:**
  - `apps/api/src/duels/duels.gateway.ts:332-487, 1458, 1610, 1846-1970`
  - `apps/api/src/duels/duels.controller.ts:248-252` (`updateBotConfig`)
- **Root Cause:**
  1. Unlike `ProctoringGateway.heartbeat` (`proctoring.gateway.ts:80-81`), `DuelsGateway` handlers (`paid:subscribe_room`, `queue:join`, `duel:answer`, `duel:forfeit`, `duel:state`, `rematch:*`, `challenge:*`) do not run `assertInputBudget` or Zod schema validation on incoming Socket.IO payloads.
  2. `AdminDuelsController.updateBotConfig` (`duels.controller.ts:248-252`) accepts raw `@Body() body: Record<string, unknown>` with no `ZodPipe` and spreads `{ ...current, ...patch }` in `duels.service.ts:1322`. (If `AppConfigService.update` validates the merged config, invalid values may still fail downstream, though mass-assignment of unexpected keys or deep objects bypasses input budgeting at the controller boundary.)
- **Verification Scenario (Conceptual):** Malformed/unexpected types or deeply nested objects sent to `/duels` socket events (no `assertInputBudget`/rate limiting per socket) can trigger unhandled edge cases or excess allocations; extra keys sent to `PATCH /v1/admin/duels/bot-config` bypass controller-level strict Zod stripping.
- **Impact:** Input-validation inconsistencies, potential event-loop/memory overhead on the single stateful `worker` container hosting all duels and proctoring sockets, and mass-assignment risk if `AppConfigService.update` persists unknown fields.
- **Remediation:** Add `assertInputBudget` + strict Zod schemas (and per-socket event rate limiting) to every `DuelsGateway` handler, and wrap `updateBotConfig` with a strict Zod schema (`CONFIG_REGISTRY['duels.bots']` partial + `expectedVersion`).

---

### P3 — Low / Informational

#### `SEC-019` — Local Untracked Credential File Permissions & Redundant Key Copy
- **Severity:** P3 (Low)
- **Standards:** OWASP ASVS V14.1, V6.4
- **Location:** Local repo root (all gitignored; **not tracked in git**):
  - `.env.local` (mode `0664` — world-readable)
  - `rzp-key.csv` (mode `0664` — world-readable Razorpay key CSV in repo root)
  - `oracle_sptc_backend.txt` (mode `0600` — redundant SSH private key copy in repo root)
  - `.env` (mode `0600` — OK)
  - `apps/api/secrets/firebase-adminsdk.json` (mode `0600` — OK)
- **Git-Tracked Secret Hygiene Result:** Automated regex scan across **2,717 git-tracked paths** under `apps/`, `packages/`, `deploy/`, `scripts/`, and `docs/` found **0 real secrets, API keys, private keys, or JWTs**. All 15 `postgres://`/`redis://` pattern matches were placeholder examples (`apps/api/.env.example:3`, `docs/project-intelligence/**`) or short unit-test dummy strings (`prisma-url.spec.ts`, `redis.spec.ts`).
- **Remediation:** Run `chmod 600 .env.local rzp-key.csv`, delete the redundant `oracle_sptc_backend.txt` (canonical copy lives at `~/.ssh/oracle_sptc_backend`) and remove `rzp-key.csv` once credentials are safely stored in a password manager / VM secrets file.

#### `SEC-020` — Hardcoded `'protected'` Statuses in `EnterpriseSecurityController.owaspStatus`
- **Severity:** P3 (Low)
- **Standards:** OWASP ASVS V1.1 (Security Architecture Verification)
- **Location:** `apps/api/src/admin/enterprise-security.controller.ts:392-447`
- **Root Cause:** `GET /v1/admin/enterprise/security/owasp-status` hardcodes `status: 'protected'` for A01, A02, A04, A05, A07, and A08 regardless of live posture (e.g., claiming A07 is protected despite missing admin MFA, and A05 is protected despite Chromium `--no-sandbox` and WS `origin: true`).
- **Impact:** False assurance in executive/security dashboards causing real gaps to go unnoticed.
- **Remediation:** Drive status dynamically from automated checks or mark as static policy attestations with an explicit `lastVerifiedAt` and owner.

#### `SEC-021` — Missing `.max()` on `refreshSchema`, Refresh Throttle Override & Account-Lockout DoS
- **Severity:** P3 (Low)
- **Standards:** OWASP ASVS V2.2.1, V5.1.3; API4:2023
- **Location:** `packages/shared/src/schemas.ts:51`, `apps/api/src/auth/auth.controller.ts:36-40`, `apps/api/src/admin/admin.controller.ts:95-118`
- **Root Cause:** `refreshSchema` validates `z.string().min(10)` without `.max(200)` (issued tokens are 64 base64url chars); `/v1/auth/refresh` and `/v1/admin/auth/refresh` rely only on the global 300/min throttle rather than a tighter per-IP throttle. Additionally, per-email lockout (`5` failures for admins, `10` for users over 15 min) enables targeted lockout DoS against known admin emails (e.g., `admin@...`) with no IP-scoped bucketing or CAPTCHA/alerting.
- **Remediation:** Add `.max(256)` to `refreshSchema`, apply `@Throttle({ default: { limit: 30, ttl: 60_000 } })` on refresh endpoints, and combine `(email + ip)` throttling with progressive delay / alerting on admin login failures.

#### `SEC-022` — `FirebaseVerifier.verify()` Does Not Check Token Revocation
- **Severity:** P3 (Low)
- **Standards:** OWASP ASVS V3.3, V6.2
- **Location:** `apps/api/src/auth/firebase-verifier.ts:53`
- **Root Cause:** `auth.verifyIdToken(idToken)` omits the second argument `checkRevoked = true`. A Firebase account disabled or revoked at the IdP can exchange an unexpired cached Firebase ID token (up to 1 hour) at `POST /v1/auth/firebase` (though if the local Testwise account is suspended/deleted, local checks still block it).
- **Remediation:** Pass `true` (`verifyIdToken(idToken, true)`) when a service account is configured (already mounted in prod via `docker-compose.yml:22`), handling network errors cleanly.

#### `SEC-023` — Defense-in-Depth Path Resolution Containment & Local `EXPORT_DIR` Fallback
- **Severity:** P3 (Low)
- **Standards:** OWASP ASVS V12.3.1
- **Location:** `apps/api/src/common/storage.service.ts:86-96, 200-209`, `apps/api/src/admin/enterprise-exports.controller.ts:39, 166-167, 203, 222-223`
- **Root Cause:** Regex `/^[a-z0-9/_-]+\.[a-z0-9]+$/i` + `!includes('..')` currently blocks traversal in `StorageService` and `PrivateStorageService`, and `job.id` comes from Prisma lookup in `EnterpriseExportsController`. However, neither uses canonical `path.resolve()` + `resolved.startsWith(baseDir + path.sep)` containment checks, and `PrivateStorageService.signedUrl()` (`storage.service.ts:229`) does not call `validateKey(key)`. Also in `EnterpriseExportsController`, `privateStorage` is `@Optional()`, falling back to direct `fs` writes under `EXPORT_DIR`.
- **Remediation:** Add canonical `resolve()` prefix checks after regex validation, call `validateKey(key)` inside `signedUrl()`, and make `PrivateStorageService` required (non-optional) in `EnterpriseExportsController`.

#### `SEC-024` — Additional Hardening Observations (Consolidated)
- **Severity:** P3 (Informational)
- **Items:**
  1. `apps/api/src/main.ts:61`: Dead production fallback `origins.length ? origins : true` (guarded today by `validateProductionEnvironment`, but should fail closed `false` or throw if empty).
  2. `apps/api/src/telemetry/telemetry.service.ts:127`: Visitor cookie `tw_vid` is set with `httpOnly: false` (intentional for JS read in `apps/mobile/src/lib/api.ts:32`; low risk since it is an anonymous analytics ID, not an auth token — ensure it is never trusted for security decisions).
  3. `apps/api/src/admin/enterprise-analytics.controller.ts:560`: `@Post('funnel')` is read-only query computation under class-level `ANALYTICS_READ`; safe today, though confirm query complexity cannot cause heavy DB load (bounded `days`).
  4. `apps/api/src/admin/enterprise-exports.controller.ts:260-261`: Admin-created GDPR requests generate `verificationToken` yet immediately set `verified: true` (acceptable for internal admin-entered verified tickets, but ensure identity verification is documented in runbooks/audit note).
  5. `apps/api/src/admin/admin.controller.ts:274-415`: `GET /v1/admin/users/:id` returns extensive PII, IP history, wallet ledger, telemetry, and psychology profile to any role holding `users.read` (`OPERATIONS`, `SUPPORT`, `FINANCE`, `SECURITY`, `FRAUD`, `DATA_OFFICER`). Consider field-level scoping by permission (`SECURITY`/`FRAUD` vs `SUPPORT`).
  6. `apps/api/src/common/s3-storage.ts:91-93`: `canonicalQuery` sorts by key only rather than `(key, value)` for duplicate query parameters; harmless for current parameterless S3 calls, worth fixing before adding presigned URL query parameters.
  7. `apps/api/src/admin/security-enforcer.middleware.ts:141, 154`: Returns raw admin-entered `reason` strings in public `403` JSON responses (ensure internal notes/PII are not entered in ban reasons).
  8. `apps/api/src/common/storage.service.ts:23-24`: `hasValidImageMagic` checks only 4 bytes for PNG (full signature is 8 bytes: `89 50 4E 47 0D 0A 1A 0A`).

---

## 5. OWASP ASVS Level 2 Compliance Matrix

| ASVS Domain | Status | Key Evidence / Gaps |
| --- | :---: | --- |
| **V1 Architecture, Design & Threat Modeling** | Partial | Clean modular guards & prod env checks; hardcoded `owaspStatus` (`SEC-020`); missing Chromium isolation (`SEC-001`). |
| **V2 Authentication** | **Fail** | Strong bcrypt(12) + dummy hash + lockout + Firebase verified-email linking; **NO Admin MFA or password reset (`SEC-005`)**; lockout DoS (`SEC-021`). |
| **V3 Session Management** | **Fail** | Atomic refresh rotation + HS256 pinning; **10s reuse grace suppresses revocation (`SEC-007`)**; **`localStorage` tokens (`SEC-009`)**; incomplete suspension revocation (`SEC-015`); WS live session not revoked (`SEC-006`). |
| **V4 Access Control** | **Fail** | Good ownership checks in Attempts/Payments/AI; **RBAC gaps in Proctor live, Questions review, client-telemetry (`SEC-008`)**; Notebook manual entry bypass (`SEC-010`); Duels `paid:subscribe_room` (`SEC-011`). |
| **V5 Validation, Sanitization & Encoding** | **Fail** | `ZodPipe` + `assertInputBudget` + `query parser: 'simple'`; **bypassable regex HTML sanitizer (`SEC-001`)**; **CSV formula injection in `rowsToCsv` (`SEC-012`)**; **ReDoS (`SEC-004`)**; unvalidated WS/botConfig inputs (`SEC-018`). |
| **V6 Stored Cryptography** | Partial | SHA-256 refresh hashes, bcrypt(12), timing-safe HMAC compare; **hardcoded `DEVICE_HASH_SALT` & `evidenceSecret` fallbacks (`SEC-014`)**; local `.env.local`/`rzp-key.csv` mode `0664` (`SEC-019`). |
| **V7 Error Handling & Logging** | Partial | `AllExceptionsFilter` prevents stack/body leaks; `AuditService` records actions; **missing reuse-grace audit event (`SEC-007`)**; log pollution via `client-telemetry` (`SEC-008`). |
| **V8 Data Protection** | Partial | `passwordHash` omitted on user/export DTOs; `PrivateStorageService` separated; **broad `users.read` PII (`SEC-024`)**; predictable device hash fallback (`SEC-014`). |
| **V9 Communication** | Pass / Partial | TLS + HSTS via Caddy & Helmet; **WS `cors: { origin: true }` (`SEC-006`)**; S3 endpoint lacks TLS assertion. |
| **V10 Malicious Code** | N/A | Static audit only; **vulnerable `unzipper` dep (`SEC-003`)**. |
| **V11 Business Logic** | Partial | Double-entry ledger, row locks, server-side scoring; **Notebook answer-key leak (`SEC-010`)**; ReDoS availability (`SEC-004`). |
| **V12 Files & Resources** | **Fail** | Public image/video magic bytes validated; **Chromium `--no-sandbox` + `file://` (`SEC-001`)**; **SSRF (`SEC-002`)**; **no private upload magic bytes (`SEC-013`)**; **zip bomb (`SEC-017`)**. |
| **V13 API & Web Service** | Partial | REST versioning & global throttling; **unvalidated WS payloads & origin reflection (`SEC-006`, `SEC-018`)**. |
| **V14 Configuration** | Partial | Strong `validateProductionEnvironment`; **missing `DEVICE_HASH_SALT` validation (`SEC-014`)**; **WAF truncation/IPv4-only (`SEC-016`)**; **`unzipper` CVE (`SEC-003`)**; missing CSP on `/srv/admin`. |

---

## 6. OWASP API Security Top 10 (2023) Mapping

| Category | Status | Findings |
| --- | :---: | --- |
| **API1:2023 Broken Object Level Authorization** | At Risk | `SEC-010` (Notebook manual entry), `SEC-011` (`paid:subscribe_room`). Positive controls on Attempts, Orders, Tickets, AI. |
| **API2:2023 Broken Authentication** | **High Risk** | `SEC-005` (No Admin MFA/reset), `SEC-006` (WS `deletedAt`/`revoked`), `SEC-007` (Refresh grace window), `SEC-009` (`localStorage`), `SEC-015` (Incomplete revocation), `SEC-022`. |
| **API3:2023 Broken Object Property Level Auth** | Low/Med Risk | `SEC-018` (`updateBotConfig` raw body), `SEC-024` (broad `users.read` PII). |
| **API4:2023 Unrestricted Resource Consumption** | **High Risk** | `SEC-004` (WAF/test ReDoS), `SEC-017` (AdmZip bomb), `SEC-021` (refresh throttle/lockout). |
| **API5:2023 Broken Function Level Authorization** | **High Risk** | `SEC-008` (`PROCTOR_VIEW` on live stream, `CONTENT_WRITE` on review, `client-telemetry` unguarded). |
| **API6:2023 Unrestricted Access to Sensitive Flows** | Low Risk | Per-account lockouts and throttles present on auth/checkout/AI; monitor `client-telemetry` abuse (`SEC-008`). |
| **API7:2023 Server Side Request Forgery** | **Critical Risk** | `SEC-002` (PDF image fetcher IPv6/DNS/redirect/Chromium fallback). |
| **API8:2023 Security Misconfiguration** | **Critical Risk** | `SEC-001` (Chromium flags/file://), `SEC-003` (`unzipper`), `SEC-006` (WS `origin: true`), `SEC-013`, `SEC-016`, `SEC-019`. |
| **API9:2023 Improper Inventory Management** | Info | `SEC-020` (`owaspStatus` drift); `client-telemetry` lacks explicit permission policy. |
| **API10:2023 Unsafe Consumption of APIs** | Medium Risk | `SEC-002` (external image URLs), `SEC-013` (unverified upload MIME), `SEC-022` (Firebase revocation). |

---

## 7. Prioritized Remediation Roadmap

### Immediate (0–48 Hours)
1. **`SEC-001` & `SEC-002` (P0):** Disable Chromium JS/network/file access (or temporarily force PDFKit fallback in production until isolated), replace `sanitizeSafeHtml` with an allowlist HTML sanitizer, remove `--allow-file-access-from-files` and raw external URL fallback, and add DNS + canonical IP + no-redirect SSRF guards.
2. **`SEC-008` (P1):** Update `@RequirePermission` on `AdminProctorController.live`/`stopLive` (`PROCTOR_ACT`), `AdminQuestionsController.review`/`bulkReview` (`CONTENT_REVIEW`), and `AdminController.client-telemetry` (`DASHBOARD_VIEW` + control-char stripping).
3. **`SEC-004` (P1):** Gate `testWafRule` behind `SECURITY_WRITE` + throttle and cap pattern length; begin migrating to `re2`.
4. **`SEC-019` (P3):** `chmod 600 .env.local rzp-key.csv` and delete redundant root `oracle_sptc_backend.txt` / `rzp-key.csv` copies.

### Short-Term (3–7 Days)
5. **`SEC-003` (P1):** Override `unzipper >=0.12.5` in `package.json`, re-run `pnpm install` + import tests + `pnpm audit`.
6. **`SEC-006` & `SEC-015` (P1/P2):** Enforce `CORS_ORIGINS` on `/proctor` and `/duels` gateways, add `deletedAt` + `revoked:user:*` checks, subscribe WS gateways to `user:invalidated` to disconnect sockets, and unify user suspension (`tokens.revokeAll` + Redis + pub/sub).
7. **`SEC-010`, `SEC-011`, `SEC-012` (P2):** Enforce entitlement checks in `NotebookService.createManualEntry`, verify room membership in `DuelsGateway.paid:subscribe_room`, and reuse CSV formula neutralization in `EnterpriseExportsController.rowsToCsv`.
8. **`SEC-014` & `SEC-013` (P2):** Require `DEVICE_HASH_SALT` (≥32 chars) in `validateProductionEnvironment`, add magic-byte verification to `PrivateStorageService.save()`, and harden `GET /v1/proctor/evidence` headers + `proctor/` prefix restriction.

### Medium-Term (Within 30 Days)
9. **`SEC-005` (P1):** Deploy mandatory MFA (TOTP/WebAuthn) and password change/reset lifecycle for all `AdminUser` accounts + optional IP allowlisting on `/v1/admin/*`.
10. **`SEC-007` & `SEC-009` (P1):** Move web/admin refresh tokens to `HttpOnly; Secure; SameSite` cookies with in-memory access tokens and Caddy CSP; add `familyId`, audit refresh-reuse grace hits, and zero out `REUSE_GRACE_MS` for admins.
11. **`SEC-016`, `SEC-017`, `SEC-018` (P2):** Add zip-bomb extraction limits to `ImportService`, add `assertInputBudget`/Zod validation to `DuelsGateway` and `updateBotConfig`, and move WAF/IP blocking to Caddy/edge with `ipaddr.js` IPv4+IPv6 CIDR parsing.
12. **`SEC-020`–`SEC-024` (P3):** Dynamic/honest `owaspStatus`, `refreshSchema` `.max()`, `FirebaseVerifier` `checkRevoked: true`, canonical `path.resolve()` checks, and field-level `users.read` PII scoping.
