# Confirmed Security & Integrity Findings — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + `docs/project-intelligence/` artifacts)

---

## 1. Scope & Investigation Methodology

This register consolidates every verified security, competition-integrity, financial-concurrency, and privacy vulnerability confirmed directly from repository source code (and cross-checked against tests and deployment manifests). No secret files, credentials, or production VM states were inspected or copied.

---

## 2. Source Files Inspected

Primary sources across findings: `apps/api/src/duels/duels.gateway.ts`, `apps/mobile/src/lib/proctor/{useProctoring.ts,useProctoring.web.ts,webMedia.ts}`, `apps/mobile/src/app/exam/[attemptId].tsx`, `apps/api/src/proctoring/{attestation.service.ts,proctoring.service.ts,proctoring.gateway.ts}`, `apps/api/src/common/{tokens.service.ts,storage.service.ts,production-env.ts,auth.guards.ts}`, `apps/api/src/attempts/attempts.service.ts`, `apps/api/src/admin/{security-enforcer.middleware.ts,enterprise-security.controller.ts,enterprise-exports.controller.ts,admin.controller.ts,admin-ops.controller.ts}`, `apps/api/src/payments/payments.service.ts`, `apps/api/src/wallet/wallet.controller.ts`, `apps/api/src/cms/cms.controller.ts`, `apps/api/src/auth/firebase-verifier.ts`, `apps/api/src/telemetry/telemetry.service.ts`, `apps/mobile/src/lib/storage.ts`, `deploy/oracle/docker-compose.yml`, and `packages/shared/src/config.ts`.

---

## 3. Security Findings Summary Matrix

| ID | Severity | Domain | Title | Verification Status | Confidence |
|---|---|---|---|---|---|
| `SEC-001` | **High** | Competition & Economy | Paid 1v1 coin duel bot outcome steering (`FORCE_HUMAN_WIN` / `FORCE_BOT_WIN` / `AUTO_TARGET`) | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `SEC-002` | **High** | Proctoring | LIVE-mode client bypass halts AI/snapshots/speech & drops Android `FLAG_SECURE` during screen share | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `SEC-003` | **High** | Attestation | Play Integrity `deviceHash: null`, reusable 15m `proctorToken`, swallowed `reattest` errors, web attestation skip & `'testwise'` salt fallback | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `SEC-004` | **Medium** | Web Proctoring | Dynamic unpinned CDN import (`new Function` -> jsDelivr) & fail-open face count (`faces: 1`) | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `SEC-005` | **Medium** | WAF / Edge Filter | Multi-replica cache desync, header-spoofable device ban, 2,500-byte WAF body truncation, unvalidated `testWafRule` regex & `take: 500` blocklist cap | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `SEC-006` | **Medium** | Exports & Storage | Missing CSV formula neutralization in `EnterpriseExportsController`, missing magic-byte validation in `PrivateStorageService`, `'dev'` secret fallbacks | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `SEC-007` | **Medium** | Privacy / GDPR | Incomplete GDPR erasure across secondary PII tables & unscheduled/3-table `runRetention()` leaving disk export files orphaned | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| `SEC-008` | **Medium** | Fraud / Coin Audit | Coin integrity audit caps at `take: 2000` & masks cross-bucket drift; fraud scanner lacks scheduled execution | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| `SEC-009` | **Medium** | RBAC & Transport | Unpermissioned `POST /v1/admin/client-telemetry`, `CMS` read permission mismatch, `cors: { origin: true }` on WS gateways, unrevoked Firebase check, web `localStorage` tokens | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| `SEC-010` | **Medium** | Financial Concurrency | External Razorpay HTTP calls executed inside Postgres transaction holding `pg_advisory_xact_lock` | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |

---

## 4. Detailed Findings Catalog

### `SEC-001` — Paid 1v1 Coin Duel Bot Outcome Steering
- **Severity:** High | **Status:** `IMPLEMENTED_SOURCE_VERIFIED` | **Confidence:** `HIGH`
- **Evidence:** `apps/api/src/duels/duels.gateway.ts:496-523, 605-635`; `apps/api/src/duels/duel-logic.ts:71-90, 100-105`.
- **Technical Mechanism:** For paid coin duels matched against server bots (`mode === 'PAID' && !players.B.userId`), `DuelsGateway.start()` assigns `targetOutcome` (`HUMAN_WIN` / `BOT_WIN` / `NATURAL`) from `duels.bots.paidWinLossMode` (`FORCE_HUMAN_WIN`, `FORCE_BOT_WIN`, `AUTO_TARGET` comparing `botRecord.paidWins` vs `paidTargetWinRate`) and Redis streak counters. In `ask()`, the server inspects `qq.correct` (`knowsAnswers: true`) and overrides bot simulation: `HUMAN_WIN` flips `60%` of correct bot picks to wrong options (`timeMs * 1.25`), while `BOT_WIN` forces `95%` correct accuracy (`timeMs * 0.75`).
- **Impact:** Undermines fairness of real-stake coin competitions and enables admin-configured outcome manipulation while bots are presented via `pseudoId()` with human-like names.
- **Remediation:** Remove outcome-steering overrides (`targetOutcome`) from paid duels; require strictly skill-matched/natural RNG simulation or transparent player-vs-house disclosure.

### `SEC-002` — LIVE-Mode Automated Proctoring Shutdown & Secure Screen Lift
- **Severity:** High | **Status:** `IMPLEMENTED_SOURCE_VERIFIED` | **Confidence:** `HIGH`
- **Evidence:** `apps/mobile/src/lib/proctor/useProctoring.ts:83-85, 226-227, 295-296`; `apps/mobile/src/lib/proctor/useProctoring.web.ts:157-158`; `apps/mobile/src/app/exam/[attemptId].tsx:634`; `packages/shared/src/config.ts:547`.
- **Technical Mechanism:**
  1. When LiveKit connects (`live === true`), `useProctoring.ts:227` (`if (!active || ... || live) return;`) and `296` abort ML Kit face/object detection, periodic wall snapshots, and on-device speech detection; `[attemptId].tsx:634` unmounts `<CameraView>`. `useProctoring.web.ts:158` skips browser camera/mic monitoring whenever `streaming` is true. Because no human proctor presence check gates this shutdown, unmonitored `LIVE` sessions run with **zero AI flags or snapshot evidence**.
  2. When Android screen sharing is active (`sharing === true`), `useProctoring.ts:85` (`if (!active || sharing) return;`) disables `FLAG_SECURE`, `setHideOverlayWindows`, `filterTouchesWhenObscured`, and screenshot listeners.
- **Impact:** Cheating goes completely undetected in `LIVE` rooms without active human watchers, and Android candidates can trigger screenshots/overlay tools while screen share is open.
- **Remediation:** Keep periodic server snapshots and client AI detection active unless an admin actively joins the LiveKit room (or run server-side frame sampling), and surface explicit admin warning UI when `FLAG_SECURE` is temporarily suspended.

### `SEC-003` — Attestation Blind Spots, Reusable `proctorToken`, Swallowed `reattest` & Weak Salt Fallback
- **Severity:** High | **Status:** `IMPLEMENTED_SOURCE_VERIFIED` | **Confidence:** `HIGH`
- **Evidence:** `apps/api/src/proctoring/attestation.service.ts:87-89, 160`; `apps/api/src/common/tokens.service.ts:127-146`; `apps/api/src/attempts/attempts.service.ts:296-306`; `apps/api/src/proctoring/proctoring.service.ts:201`; `apps/mobile/src/lib/proctor/useProctoring.ts:140-151`; `apps/api/src/common/production-env.ts:1-16`; `packages/shared/src/config.ts:604-605`.
- **Technical Mechanism:**
  - `evaluatePlayPayload` (`attestation.service.ts:160`) returns `deviceHash: null` on Android, limiting device bans on Android to mutable app-install `deviceId`.
  - `signProctor` / `verifyProctor` (`tokens.service.ts:127-146`) issues 15-minute clearance JWTs signed with `JWT_USER_SECRET` and **no `jti`**, so `AttemptsService.clearance()` (`303-305`) permits token replay.
  - Client `reattest()` (`useProctoring.ts:147-149`) silently catches failures without emitting a local telemetry signal.
  - `proctoring.service.ts:201` skips attestation whenever `integrity.platform === 'web'`; with default `requireNativeApp: false, allowWebProctoring: true` (`config.ts:604-605`), a spoofed client claiming `platform: 'web'` skips native attestation.
  - `AttestationService.deviceHash` defaults `DEVICE_HASH_SALT` to `'testwise'` (`attestation.service.ts:88`), unvalidated by `production-env.ts`.
- **Remediation:** Add `jti` Redis one-time consumption to `proctorToken`; enforce `DEVICE_HASH_SALT` >=32 chars in `production-env.ts`; require server-tracked `reattestDue` escalation (`CONNECTION_LOST` / `ATTESTATION_FAILED` timeout if proof overdue); disable `allowWebProctoring` on high-stakes tournaments.

### `SEC-004` — Unpinned CDN `new Function` Import & Fail-Open Face Check in Web Proctoring
- **Severity:** Medium | **Status:** `IMPLEMENTED_SOURCE_VERIFIED` | **Confidence:** `HIGH`
- **Evidence:** `apps/mobile/src/lib/proctor/webMedia.ts:12-27, 52-53`.
- **Technical Mechanism:** `loadFaceDetector()` uses `new Function('u', 'return import(u)')` to dynamically import `@mediapipe/tasks-vision@0.10.14` and WASM/TFLite models from `cdn.jsdelivr.net` and `storage.googleapis.com` without SRI hashes or CSP bundling; if CDN loading fails or is blocked by adblockers/DNS, `webPermissionsAndFace()` (`53`) defaults `out.faces = 1`.
- **Impact:** Allows external CDN supply-chain compromise in web exam sessions and lets web candidates bypass preflight face detection by blocking `cdn.jsdelivr.net`.
- **Remediation:** Bundle MediaPipe locally in the Expo web build with SRI/CSP lock-down and fail closed (`faces: 0`) when face check is required.

### `SEC-005` — Multi-Replica WAF/Blocklist Desync, Spoofable Device Headers, Truncated Body Inspection & ReDoS Surface
- **Severity:** Medium | **Status:** `IMPLEMENTED_SOURCE_VERIFIED` | **Confidence:** `HIGH`
- **Evidence:** `apps/api/src/admin/security-enforcer.middleware.ts:64-200`; `apps/api/src/admin/enterprise-security.controller.ts:61, 105, 139, 205, 249-261`.
- **Technical Mechanism:**
  - `SecurityEnforcerMiddleware` caches rules for 3s per Node replica; controller mutations call `this.enforcer.invalidateCache()` locally without publishing a Redis invalidation channel across `api1`/`api2`.
  - Device blocking matches plain client HTTP headers `x-device-id` / `x-device-fingerprint`, trivially bypassed by clearing/changing headers.
  - Blocked IP/device lists cap at `take: 500` (`BlockedIP`/`BlockedDevice`) and WAF rules at `take: 200`, silently ignoring older blocks past row 500.
  - WAF inspection target truncates `${rawUrl}\n${decodedUrl}\n${ua}\n${rawBody}` via `.slice(0, 2500)` (`144-166`), allowing payload smuggling past byte 2,500.
  - `testWafRule` (`enterprise-security.controller.ts:249-261`) compiles `new RegExp(body.pattern, 'i')` without length limit or safe-regex / timeout protection (ReDoS risk on API event loop).
- **Remediation:** Publish Redis invalidation events for security rules; enforce RE2 (`re2` package) or safe-regex checks on both WAF creation and `/waf-rules/test`; paginate/Redis-cache IP/device block sets; bind device bans to authenticated session/attestation hashes rather than raw headers alone.

### `SEC-006` — CSV Formula Injection, Missing Private Magic-Byte Validation & `'dev'` Crypto Fallbacks
- **Severity:** Medium | **Status:** `IMPLEMENTED_SOURCE_VERIFIED` | **Confidence:** `HIGH`
- **Evidence:** `apps/api/src/admin/enterprise-exports.controller.ts:47-55`; `apps/api/src/wallet/wallet.controller.ts:260-264`; `apps/api/src/common/storage.service.ts:96-139`; `apps/api/src/payments/payments.service.ts:62`.
- **Technical Mechanism:**
  - `EnterpriseExportsController.rowsToCsv` (`47-55`) lacks formula-prefix sanitization (`=`, `+`, `-`, `@`, `\t`, `\r`) that `AdminWalletController.shippingCsv` (`260-264`) implements, creating spreadsheet formula injection when exporting user-controlled fields (`displayName`, audit meta).
  - `PrivateStorageService.save` (`storage.service.ts:96-107`) trusts client `file.mimetype` against `PRIVATE_TYPES` without verifying magic bytes (`StorageService` checks magic bytes for public uploads).
  - `PrivateStorageService.evidenceSecret()` (`124`) and `PaymentsService` `mockSecret` (`62`) fall back to `'dev'` if `JWT_ADMIN_SECRET` is unset (mitigated in `production` by `production-env.ts`, exposed in misconfigured staging/non-prod instances), and `evidence` signed URLs lack admin/IP binding.
- **Remediation:** Reuse `shippingCsv` escaping in `rowsToCsv`; inspect magic bytes in `PrivateStorageService.save`; disallow `'dev'` secret fallbacks outside `NODE_ENV === 'test'`.

### `SEC-007` — Incomplete GDPR Erasure & Unscheduled / Orphan-Prone Retention Engine
- **Severity:** Medium | **Status:** `PARTIALLY_IMPLEMENTED` | **Confidence:** `HIGH`
- **Evidence:** `apps/api/src/admin/admin-ops.controller.ts:456-466`; `apps/api/src/admin/enterprise-exports.controller.ts:285-293, 443-464`.
- **Technical Mechanism:** Both GDPR deletion handlers blank PII only on `User`, leaving unmasked user PII (`ip`, `userAgent`, `deviceFingerprint`, `shippingAddress`, `ProctorSnapshot`, `ProctorSession.device`, `SupportTicketMessage` text, `Order` / `AuditEvent` links) in secondary tables. Moreover, `runRetention()` has no background scheduler, handles only 3 hardcoded entities (`RequestLog`, `UserTelemetryEvent`, `ExportJob`), ignores `archiveAfterDays`/`deleteAfterDays`, and deletes `ExportJob` DB records (`457`) without deleting exported CSV/JSON files in `PRIVATE_DIR/exports`.
- **Remediation:** Extend GDPR anonymization across telemetry/session/shipping/proctoring PII; schedule `runRetention()` via Redis-locked worker interval; unlink expired export files on disk before removing `ExportJob` rows.

### `SEC-008` — Coin Integrity Audit Truncation & Unscheduled Fraud Scan
- **Severity:** Medium | **Status:** `PARTIALLY_IMPLEMENTED` | **Confidence:** `HIGH`
- **Evidence:** `apps/api/src/admin/enterprise-security.controller.ts:338-388`; `apps/api/src/telemetry/telemetry.service.ts:612-680`.
- **Technical Mechanism:** `verifyCoinIntegrity` (`339-361`) fetches only `take: 2000` `Wallet` rows (no cursor pagination) and sums `purchased + earned + held` vs `SUM(purchasedDelta + earnedDelta + heldDelta)`, hiding cross-bucket discrepancies (e.g., `+earned / -purchased`) and ignoring wallets beyond 2,000 users. `runFraudScan()` runs only on manual admin POST (`enterprise-security.controller.ts:270-275`), with no automated periodic job.
- **Remediation:** Cursor-paginate or aggregate in SQL (`HAVING ...`) per individual bucket (`purchased`, `earned`, `held`) and schedule `runFraudScan` on `worker`.

### `SEC-009` — RBAC Permission Gaps, WS Permissive CORS, Unrevoked Firebase & Web `localStorage` Tokens
- **Severity:** Medium | **Status:** `IMPLEMENTED_SOURCE_VERIFIED` | **Confidence:** `HIGH`
- **Evidence:** `apps/api/src/admin/admin.controller.ts:443-468`; `apps/api/src/cms/cms.controller.ts:251-289`; `apps/api/src/duels/duels.gateway.ts:64`; `apps/api/src/proctoring/proctoring.gateway.ts:25`; `apps/api/src/auth/firebase-verifier.ts:1-67`; `apps/mobile/src/lib/storage.ts:17`.
- **Technical Mechanism:**
  - `POST /v1/admin/client-telemetry` (`admin.controller.ts:443`) lacks `@RequirePermission(...)`, permitting any active admin role to emit diagnostic/AuditEvent entries.
  - `AdminCmsController` reads (`GET /banners`, `GET /sections`) require `Permission.TOURNAMENT_READ` instead of a CMS permission (`cms.controller.ts:252, 286`).
  - `/duels` and `/proctor` Socket.IO gateways specify `cors: { origin: true }`.
  - `FirebaseVerifier.verify` omits `checkRevoked: true`, keeping revoked Firebase sessions accepted until ID token expiry.
  - Web client stores `accessToken`/`refreshToken` in plaintext `localStorage` (`storage.ts:17`), accessible to any XSS script.
- **Remediation:** Add explicit `@RequirePermission` on `/client-telemetry` and align CMS read permissions; enforce `CORS_ORIGINS` on WS gateways; pass `checkRevoked: true` in `verifyIdToken`; migrate web auth tokens to `HttpOnly` SameSite cookies.

### `SEC-010` — External Payment Gateway HTTP Call Inside DB Advisory Lock Transaction
- **Severity:** Medium | **Status:** `IMPLEMENTED_SOURCE_VERIFIED` | **Confidence:** `HIGH`
- **Evidence:** `apps/api/src/payments/payments.service.ts:156-199`; `apps/api/src/payments/providers.ts`.
- **Technical Mechanism:** `PaymentsService.createOrder()` acquires `pg_advisory_xact_lock(hashtextextended(idempotencyKey, 0))` (`162`) inside a Postgres transaction and then executes `await p.createOrder(...)` (`179`), making 1–2 external Razorpay HTTP requests (up to `10_000ms` timeout each) while holding a pooled database connection and lock.
- **Impact:** Payment gateway slowness or targeted concurrent order requests can exhaust Prisma's 25-connection pool per API container (`PERF-002`).
- **Remediation:** Insert the `CREATED`/`PENDING` order row first (`commit` fast), call Razorpay outside any open DB transaction, then finalize `providerOrderId` / `checkoutUrl` in a second short update transaction.

---

## 5. Related Documents

- [SECURITY-ARCHITECTURE.md](./SECURITY-ARCHITECTURE.md)
- [ACCESS-CONTROL-MATRIX.md](./ACCESS-CONTROL-MATRIX.md)
- [FINANCIAL-INTEGRITY.md](./FINANCIAL-INTEGRITY.md)
- [COMPETITION-INTEGRITY.md](./COMPETITION-INTEGRITY.md)
- [PRIVACY-AND-DATA-HANDLING.md](./PRIVACY-AND-DATA-HANDLING.md)
- [../performance/BACKEND-PERFORMANCE.md](../performance/BACKEND-PERFORMANCE.md)
