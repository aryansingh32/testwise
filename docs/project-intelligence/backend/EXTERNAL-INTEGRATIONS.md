# External Integrations Reference

- **Title:** Testwise External Service Integrations
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document catalogs every third-party external API, SDK, or hosted service integrated into `apps/api/src/` (and corresponding client counterparts in `apps/mobile/src/` / `apps/admin/src/`): authentication flows, environment variables & AppConfig secrets, cryptographic verification, timeouts, fallback/retry behavior, and explicit stubs.

### Source Files Inspected

- `apps/api/src/auth/firebase-verifier.ts` (1–67)
- `apps/api/src/notifications/push.providers.ts` (1–158)
- `apps/api/src/notifications/push.worker.ts` (1–160)
- `apps/api/src/payments/providers.ts` (1–320) & `payments.service.ts` (1–721)
- `apps/api/src/proctoring/livekit.service.ts` (1–36)
- `apps/api/src/proctoring/attestation.service.ts` (1–261) & `cbor.ts` (1–53)
- `apps/api/src/ai/ai.service.ts` (1–220 verified; `listModels`/`chatCompletion`)
- `apps/api/src/app-config/app-config.service.ts` (66–100, 171–300)
- `apps/mobile/src/lib/proctor/attest.ts` (1–86), `live.ts` (1–93), `live.web.ts` (1–89), `webMedia.ts` (1–58)

---

## 2. Integration Summary Matrix

| Integration | Component | Protocol / SDK | Timeout | Env / Config Inputs | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Firebase Auth** | `FirebaseVerifier` | `firebase-admin/app` & `firebase-admin/auth` (lazy import) | SDK default | `FIREBASE_PROJECT_ID` / `FIREBASE_SERVICE_ACCOUNT` / `FIREBASE_SERVICE_ACCOUNT_PATH` | `IMPLEMENTED_AND_TEST_VERIFIED` |
| **Firebase Cloud Messaging (FCM)** | `FcmSender` | `firebase-admin/messaging` (`sendEachForMulticast`, batch 500) | SDK default | `FIREBASE_SERVICE_ACCOUNT` / `FIREBASE_SERVICE_ACCOUNT_PATH` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Apple APNs** | `ApnsSender` | Native Node `node:http2` (`/3/device/{token}`, ES256 JWT) | Per-stream connection | `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY` / `_PATH`, `APNS_BUNDLE_ID`, `APNS_PRODUCTION` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Razorpay** | `RazorpayProvider` | REST `https://api.razorpay.com/v1/*` (`Basic` auth `fetch`) | `10,000 ms` | `payments.gateway` (`razorpayKeyId`, `razorpayKeySecret`, `razorpayWebhookSecret`) or env `RAZORPAY_*` + `PUBLIC_BASE_URL` | `IMPLEMENTED_AND_TEST_VERIFIED` |
| **Paytm** | `PaytmProvider` | Interface stub | — | None | `STUB_OR_PLACEHOLDER` |
| **LiveKit SFU** | `LiveKitService` | `livekit-server-sdk` (`AccessToken`) + LiveKit Server v1.9 (`Caddyfile` `/livekit/*`) | JWT TTL (300s min; 2h admin, 4h preflight) | `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Coarena AI** | `AiService` | REST (`${COARENA_BASE_URL}/models`, `/chat/completions`) | `30,000 ms` (models) / `45,000 ms` (chat) | `COARENA_API_KEY`, `COARENA_BASE_URL`, `COARENA_ANTHROPIC_BASE_URL`, `COARENA_MODEL`, `ai.settings` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Google Play Integrity** | `AttestationService` | Google OAuth2 RS256 JWT (`oauth2.googleapis.com/token`) + `playintegrity.googleapis.com/v1/{pkg}:decodeIntegrityToken` | `8,000 ms` each | `PLAY_INTEGRITY_SA_JSON` / `PLAY_INTEGRITY_SA_FILE`, `proctoring.policy` (`attestationAndroidPackage`, `attestationCertDigests`, `requireStrongIntegrity`, `blockRiskyApps`) | `IMPLEMENTED_AND_TEST_VERIFIED` |
| **Apple App Attest** | `AttestationService` | Local offline X.509 certificate chain (pinned `APPLE_APP_ATTEST_ROOT_PEM`), `decodeCbor`, DER OID `1.2.840.113635.100.8.2`, ECDSA counter replay | Challenge Redis TTL `300s` | `proctoring.policy.attestationIosAppId` (`TEAMID.bundleId`), `AtteestedKey` table | `IMPLEMENTED_AND_TEST_VERIFIED` |

---

## 3. Firebase Auth (`FirebaseVerifier`)

- **File:** `apps/api/src/auth/firebase-verifier.ts:19-67`
- **Initialization:** Resolves `FIREBASE_PROJECT_ID`, or extracts `project_id` from `FIREBASE_SERVICE_ACCOUNT` (raw JSON or base64) or `FIREBASE_SERVICE_ACCOUNT_PATH`. Dynamically imports `firebase-admin/app` & `firebase-admin/auth`, creating named app `'testwise-auth'` (`line 45`).
- **Verification:** `verify(idToken)` executes `auth.verifyIdToken(idToken)` using Google's public keys; returns `{ uid, email, emailVerified, phone, name, provider }`. Missing project config raises `503 ServiceUnavailableException`; invalid/expired tokens raise `401 UnauthorizedException`.
- **Identity Linking Policy (`auth.service.ts:155-205`, `firebase-auth.spec.ts`):** Matches by `firebaseUid`, else links to existing account by `email` **only if `emailVerified === true`**.

---

## 4. Push Notifications: FCM & APNs

- **Files:** `apps/api/src/notifications/push.providers.ts:28-158`, `push.worker.ts:18, 113-148`
- **Important Observation:** There is **no Expo Push API integration** (`exp.host`) in `apps/api/src/` — `PushWorker` dispatches strictly to `FCM` (Android) and `APNS` (iOS) using native device tokens.
- **FCM (`FcmSender`, lines 28-87):** Initializes Firebase Admin app named `'testwise'` with `FIREBASE_SERVICE_ACCOUNT` / `FIREBASE_SERVICE_ACCOUNT_PATH`. Batches tokens into slices of **500** (`messaging.sendEachForMulticast`) with Android `priority: 'high'`, channel ID `category.toLowerCase()`, sound `'default'`, color `'#F59E0B'`. Flags `'messaging/registration-token-not-registered'`, `'messaging/invalid-registration-token'`, and `'messaging/invalid-argument'` as invalid (`PushDevice.active = false`).
- **APNs (`ApnsSender`, lines 94-158):** Signs provider JWT (`ES256`, cached for 50 min) using `APNS_KEY_ID`, `APNS_TEAM_ID`, and `.p8` key (`APNS_PRIVATE_KEY` / `_PATH`). Opens an HTTP/2 client session (`node:http2`) to `https://api.push.apple.com` (`APNS_PRODUCTION === 'true'`) or `https://api.sandbox.push.apple.com`, sending `apns-topic: APNS_BUNDLE_ID ?? 'app.testwise.student'`, `apns-push-type: 'alert'`, `apns-priority: '10'`. Marks HTTP `410`, `BadDeviceToken`, and `Unregistered` as invalid tokens.

---

## 5. Payment Gateways: Razorpay, Mock & Paytm

- **Files:** `apps/api/src/payments/providers.ts:47-320`, `payments.service.ts:62-721`, `app-config.service.ts:66-100`
- **Configuration Resolution (`RazorpayProvider`, `providers.ts:84-88`, `payments.service.ts:91-97`):** Reads `payments.gateway` (`AppConfig`, where `razorpayKeySecret` & `razorpayWebhookSecret` are masked as `'••••••••'` in admin responses and preserved intact on save) and falls back to `process.env.RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`.
- **Razorpay Order & Payment Link Flow (`providers.ts:115-180`):**
  1. Attempts `POST https://api.razorpay.com/v1/orders` (`currency: 'INR'`, 10s `AbortSignal.timeout`).
  2. Also attempts `POST /payment_links` (`expire_by: now + 30m`) for webview/hosted fallback checkout. If `PUBLIC_BASE_URL` is a public HTTPS non-localhost URL, passes `callback_url: "${baseUrl}/payment-return"` (retrying without `callback_url` on non-timeout rejection). If `/orders` itself failed, falls back to returning `link.id` as `providerOrderId`.
- **Signature Verification & Reconcilers:**
  - **Webhook (`verifySignature`, `lines 206-209`):** Timing-safe HMAC-SHA256 of `rawBody` with `webhookSecret` against header `x-razorpay-signature`. Parses `order.paid`, `payment.captured`, `payment_link.paid`, `payment.failed`, `refund.processed`.
  - **Client Checkout Verify (`verifyPaymentSignature`, `lines 211-215`):** Timing-safe HMAC-SHA256 of `${razorpayOrderId}|${razorpayPaymentId}` with `keySecret`. Followed in `PaymentsService` by `fetchPayment(paymentId)` server-side capture confirmation.
  - **Poll Backstop (`fetchStatus`, `lines 186-204`, `payments.service.ts:289-306`):** `GET /v1/me/orders/:id` calls Razorpay `/orders/:id` (+ `/payments`) or `/payment_links/:id` while `status === 'CREATED'` so missed webhooks self-heal during student polling.
  - **Refunds (`lines 296-299`):** `POST /payments/${providerPaymentId}/refund`.
- **`MockProvider` (`providers.ts:47-71`):** Disabled in production (`isConfigured()` returns `NODE_ENV !== 'production'`, `mockPay()` throws `403`).
- **`PaytmProvider` (`providers.ts:303-320`):** Complete **stub** (`isConfigured() === false`, all methods throw `'Paytm integration is not available yet'`).

---

## 6. LiveKit WebRTC SFU (`LiveKitService`)

- **Files:** `apps/api/src/proctoring/livekit.service.ts:9-36`, `deploy/oracle/Caddyfile:18-20`, `deploy/oracle/docker-compose.yml`
- **Configuration:** Requires `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`.
- **Grants (`lines 22-35`):**
  - `studentToken`: identity `student:${userId}`, room `proctor-${sessionId}`, `{ roomJoin: true, canPublish: true, canSubscribe: false, canPublishData: false, canUpdateOwnMetadata: false }`.
  - `adminToken`: identity `admin:${adminId}:${ts}`, TTL 7,200s, `{ roomJoin: true, canPublish: false, canSubscribe: true, canPublishData: false, canUpdateOwnMetadata: false }`.
- **Proxy:** Caddy exposes `/livekit/*` -> `livekit:7880`; media ports `7881/tcp` and `7882/udp` open directly on `livekit`.

---

## 7. Coarena AI (`AiService`)

- **Files:** `apps/api/src/ai/ai.service.ts:30-220`, `ai.controller.ts:108-447`
- **Endpoints & Auth:** Reads `COARENA_API_KEY` (`Bearer`), `COARENA_BASE_URL` (default `https://coarena.ai/api/v1`), `COARENA_ANTHROPIC_BASE_URL` (env helper at line 46, default `https://coarena.ai/api`), and `COARENA_MODEL` / `ai.settings` (`default model: 'gemini-3-8-flash'`, `temperature: 0.3`, `maxTokens: 4096`).
- **HTTP Calls:**
  - `GET ${baseUrl}/models` (`30,000 ms` timeout)
  - `POST ${baseUrl}/chat/completions` (`45,000 ms` timeout), passing optional `response_format: { type: 'json_object' }`, with `parseJsonFromOutput()` stripping markdown code fences.
- **Safety Gate:** Throws `403 ForbiddenException` if `ai.settings.enabled === false`; `StudentAiController` additionally verifies the student does not have an open/proctored attempt on the requested question (`security-enterprise.spec.ts:108-131`).

---

## 8. Device Attestation: Google Play Integrity & Apple App Attest

- **Files:** `apps/api/src/proctoring/attestation.service.ts:38-261`, `apps/api/src/proctoring/cbor.ts:1-53`
- **Single-Use Challenge (`lines 51-65`):** Generates 32-byte `base64url` nonce stored in Redis `attest:chal:${id}` (TTL `300s`). Deleted immediately upon `consume()` before cryptographic checks run so failed attempts cannot replay nonces.
- **Android — Play Integrity (`lines 93-161`):**
  - Mints RS256 Google OAuth2 JWT (`scope: https://www.googleapis.com/auth/playintegrity`) and exchanges at `https://oauth2.googleapis.com/token` (8s timeout, cached until `exp - 60s`).
  - Calls `POST https://playintegrity.googleapis.com/v1/${pkg}:decodeIntegrityToken` (8s timeout). HTTP 429/5xx marks `unavailable: true` (subject to `policy.attestationFailOpen`).
  - Checks `requestHash === nonce`, package name, freshness (`<= 2 min`), `PLAY_RECOGNIZED`, signing cert SHA-256 digests, device integrity (`STRONG` / `DEVICE`), emulator rejection, `appAccessRiskVerdict` (`CAPTURING|CONTROLLING|OVERLAYS`), and `playProtectVerdict`.
- **iOS — Apple App Attest (`lines 165-234`):**
  - Fully offline cryptographic verification against pinned `APPLE_APP_ATTEST_ROOT_PEM`.
  - Attestation registration (`verifyAttestationObject`): decodes bounded CBOR (`MAX_ITEMS = 512`, `depth <= 16`), verifies `leaf -> intermediate -> appleRoot` X.509 validity, checks OID `1.2.840.113635.100.8.2` nonce == `SHA256(authData || SHA256(nonce))`, verifies `keyId == SHA256(0x04 || x || y)`, validates `rpIdHash`, counter `0`, environment AAGUID (`appattest` in production), and persists `AttestedKey` bound to `userId`.
  - Exam assertions (`verifyAssertion`): verifies ECDSA-SHA256 signature against stored SPKI public key, checks `rpIdHash`, and executes atomic `updateMany({ where: { keyId, counter: { lt: counter } } })` to defeat replay attacks.
- **Browser Web Media CDN Note (`apps/mobile/src/lib/proctor/webMedia.ts:16-23`):** On browser/web proctoring, if `globalThis.FaceDetector` is unavailable, mobile web dynamically loads `@mediapipe/tasks-vision@0.10.14` from `cdn.jsdelivr.net` and BlazeFace model from `storage.googleapis.com` (fails soft to brightness-covered checks if unreachable).

---

## 9. Related Documents

- [AUTHENTICATION-AND-AUTHORIZATION.md](./AUTHENTICATION-AND-AUTHORIZATION.md)
- [BACKGROUND-WORKERS.md](./BACKGROUND-WORKERS.md)
- [REALTIME-ARCHITECTURE.md](../architecture/REALTIME-ARCHITECTURE.md)
- [COMPLETE-API-REFERENCE.md](./COMPLETE-API-REFERENCE.md)
