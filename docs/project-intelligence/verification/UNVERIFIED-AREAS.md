# Unverified Areas, Verification Boundaries & Remaining Limitations

- **Title:** Exhaustive Register of Unverified Systems, Restricted Boundaries & Verification Gaps
- **Investigation date:** 2026-12-11 / 2026-12-12
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`31` modified tracked files + untracked v5 Question Bank / Admin / Practice files)
- **Scope:** Explicit disclosure of every subsystem, runtime behavior, deployment target, hardware capability, and live integration that could **not** be independently runtime-verified under strict read-only and credential-isolation rules.
- **Status:** `UNKNOWN` / Verification Boundaries Clearly Bounded
- **Confidence:** `HIGH`

---

## 1. Production Infrastructure (`161.118.171.193` — Oracle Cloud VM)

- **Boundary:** Strictly unaccessed per Operating Restrictions (no `ssh testwise`, no Docker inspection, no production `psql`, no Caddy TLS/route checks, no container restarts).
- **Consequences (`UNKNOWN`):**
  1. **Deployed Version vs Repository State:** Cannot confirm whether commit `53842ab7` (or the uncommitted v5 Question Bank / Admin / Practice working-tree changes) is currently running on `/opt/testwise`.
  2. **Production Schema & Data Counts:** Cannot verify production `_prisma_migrations` state, live `User` / `Question` / `Attempt` / `Wallet` / `Order` counts, or backup freshness in `/opt/testwise/backups`.
  3. **Live Runtime Configuration (`AppConfig`):** Production secrets in `/opt/testwise/{.env,app.env,seed.env}` and database `AppConfig` (`payments.gateway`, `proctoring.policy`, `pet.published`, `features.flags`, `ai.settings`, `duels.bots`) are unverified.
  4. **v5 Asset & Dataset Presence:** Because `deploy/oracle/vm.sh sync` omits `data/question-bank-v5/` (`447 MB`) and `uploads/` (`9,232`+ question images) and `deploy/oracle/Dockerfile` omits `apps/mobile/assets/pet/`, isolated clean container builds from `Dockerfile` were not executed.

---

## 2. Native Mobile Runtime (`Android` & `iOS`)

- **Boundary:** `adb devices` reported **0** connected physical devices or emulators; iOS Xcode Simulator is unavailable on Linux. Only the Expo web production export (`apps/mobile/dist`) ran in headless Chromium (`Chrome 143.0.7499.169`).
- **Per Instruction 7:** Browser rendering does **NOT** verify native mobile behavior.
- **Unverified Native Subsystems (`IMPLEMENTED_SOURCE_VERIFIED` only):**
  1. **Native Device Attestation:** Google Play Integrity (`@react-native-firebase` / native Play Integrity API token generation) and Apple App Attest CBOR/assertion key signing on physical iOS hardware.
  2. **Native Proctoring Guards (`useProctoring.ts`):** Android `FLAG_SECURE`, `setHideOverlayWindows`, `filterTouchesWhenObscured`, iOS screenshot/screen-capture listeners (`expo-screen-capture`), React Native `<CameraView>`, native ML Kit face detection, and Expo `Audio` microphone metering.
  3. **LiveKit Native WebRTC (`live.ts`):** `@livekit/react-native` audio/camera/screen track publishing to SFU `livekit:7880` over real cellular/NAT networks (`7881/tcp`, `7882/udp`).
  4. **Native Push Delivery:** Real Firebase Cloud Messaging (Android) & HTTP/2 Apple APNs (iOS) end-to-end delivery, notification channel rendering, deep-link wakeup (`testwise://join`), and `POST /v1/me/notifications/opened` round-trips.
  5. **Native Auth & Hardware UX:** Native Google Sign-In SDK, Phone OTP SMS verification, native keyboard avoidance (`KeyboardAvoidingView`), native SVG/WebView layouts, Android back button handling during active exam locks, and Android TalkBack / iOS VoiceOver screen-reader traversal.
  6. **EAS Cloud & Native Gradle Builds:** Only prebuilt artifacts from Oct 2026 (`builds/testwise-test.apk`, `builds/testwise-release-v2.aab`) exist; fresh native `.apk`/`.aab`/`.ipa` builds were not triggered.

---

## 3. External Third-Party Live Integrations

Per Section 3 (no real purchases, payments, external mutations, or credential reads):
1. **Razorpay Live Checkout & Webhooks:** Tested via Jest mocks (`webhook.spec.ts`) and ephemeral `MockProvider`; real Razorpay `/v1/orders`, `/v1/payment_links`, `/payments/{id}/refund`, and live HMAC webhooks (`x-razorpay-signature`) from Razorpay cloud were **not** invoked.
2. **Coarena AI Provider (`AiService` & `AiEnrichmentService`):** No valid live `COARENA_API_KEY` was exercised against `coarena.ai/api/v1/chat/completions`; prompt adherence, token cost per 1,000 questions, rate limits, and real Hindi translation quality remain unverified at runtime (`0` DB `QuestionTranslation` AI rows locally).
3. **Firebase Auth Token Issuance:** `FirebaseVerifier` is covered by Jest mocks (`firebase-auth.spec.ts`), not live Firebase client sign-in tokens.
4. **LiveKit SFU Container Media Routing:** `livekit-server:v1.9` was not exercised with live multi-participant bidirectional media streams.

---

## 4. Load, Multi-Replica Concurrency & Live E2E Database Flows

1. **No Live Supertest HTTP Integration Suite:** All `53` NestJS spec suites (`407` tests) mock Prisma or run unit helpers without real Postgres/Redis connections; PostgreSQL triggers (`5` triggers in schema/DB), `FOR UPDATE` row lock contention, and `pg_advisory_xact_lock` serializations are not runtime-tested under Jest.
2. **Current Capacity Unmeasured Under v5 Overhaul:** The Oct/Nov notes in `docs/SCALING-AND-EXAM-INTEGRITY.md` and `apps/api/scripts/load-test-comprehensive.mjs` preceded the v5 Question Bank overhaul (`83,420` questions, new JSONB columns, GIN FTS indexes, `PracticeModule`). Live `1,000`-user concurrent TPS/latency metrics with `83k` rows loaded and `api1`/`api2`/`worker` behind Caddy are **not verified**.
3. **Interactive Fixture-Only Web UI Limit:** Headless Chrome UI/UX verification (`browser-ui-audit.json`, `34` views) ran against static `dist` bundles with `[CONTROLLED FIXTURE]` API responses; multi-step authenticated mutations against live `localhost:4000` (e.g., creating/editing real v5 questions with image upload, committing an `ImportJob`, completing a full WebSocket duel match cleanly to settlement, running GDPR erasure, or executing interactive Admin `PetStudio` draft->publish) remain end-to-end unexecuted in this read-only audit pass.

---

## 5. Related Documents

- [BUILD-AND-TEST-RESULTS.md](./BUILD-AND-TEST-RESULTS.md)
- [TEST-COVERAGE.md](./TEST-COVERAGE.md)
- [RUNTIME-VERIFICATION.md](./RUNTIME-VERIFICATION.md)
- [DEPLOYMENT-VERIFICATION.md](../infrastructure/DEPLOYMENT-VERIFICATION.md)
- [MEASURED-BENCHMARKS.md](../performance/MEASURED-BENCHMARKS.md)
