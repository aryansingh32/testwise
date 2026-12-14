# Proctoring, Device Integrity & Anti-Cheat Systems

- **Title:** Proctoring Modes, Cryptographic Attestation, Native Anti-Cheat, LiveKit & Collusion Analysis
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Status:** `IMPLEMENTED_SOURCE_VERIFIED` (core engines unit-tested across 7 spec files)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document examines every proctoring, anti-cheat, device-integrity, hardware-attestation, live-video monitoring, and post-attempt statistical collusion mechanism across backend services, native Android/iOS plugins, Expo web/mobile hooks, and admin review tooling.

### Source Files Inspected

- `packages/shared/src/{proctoring.ts (1–498), config.ts (606–607 / 691)}`
- `apps/api/src/proctoring/`: `proctoring.controller.ts` (1–280), `proctoring.gateway.ts` (1–101), `proctoring.service.ts` (1–799), `answer-analysis.service.ts` (1–144), `answer-patterns.ts` (1–149), `attestation.service.ts` (1–261), `canonical-answers.ts` (1–12), `livekit.service.ts` (1–36), `cbor.ts` (1–53), `apple-root.ts` (1–16), and specs `answer-patterns.spec.ts` (1–68), `attestation.spec.ts` (1–148), `auto-submit.spec.ts` (1–85), `canonical-answers.spec.ts` (1–12), `features.spec.ts` (1–28), `heartbeat.spec.ts` (1–47), `reinstate.spec.ts` (1–57)
- `apps/api/src/attempts/attempts.service.ts` (1–807; `L500–510`)
- `apps/api/src/common/storage.service.ts` (1–139)
- `apps/mobile/modules/device-integrity/`: `android/.../DeviceIntegrityModule.kt` (1–157), `ios/DeviceIntegrityModule.swift` (1–133)
- `apps/mobile/src/app/exam/check.tsx` (1–344) & `apps/mobile/src/lib/proctor/` (all 11 files: `attest.ts` 1–86, `flags.ts` 1–30, `identity.ts` 1–24, `live.ts` 1–93, `live.web.ts` 1–89, `netcheck.ts` 1–30, `report.ts` 1–59, `startProctored.ts` 1–11, `useProctoring.ts` 1–354, `useProctoring.web.ts` 1–364, `webMedia.ts` 1–58)
- `apps/admin/src/{pages/Proctoring.tsx (1–653), components/ProctorOptions.tsx (1–41), components/LiveProctorVideo.tsx (1–113)}`
- `deploy/oracle/docker-compose.yml` (1–142)

---

## 2. Scope & Feature Resolution (`resolveFeatures()`)

- **Protected Surfaces:** Proctoring binds to **Tournament** (`tournamentSlug`) and **Practice** (`testId`) exam attempts via `ProctorPreflightInput.attemptRef`. **1v1 Duels (Free, Friend, and Paid Coin Duels) have ZERO proctoring** (`CMP-009`).
- **Four Modes (`PROCTOR_MODE_INFO`, `packages/shared/src/proctoring.ts:1-498`):** `OFF`, `BASIC`, `AI`, `LIVE`.
- **Eight Feature Toggles (`PROCTOR_FEATURES`):** `autoSubmit`, `connectionCheck`, `faceCheck`, `objectDetection`, `speech`, `liveStream`, `screenShare`, `instantDisqualify`.
- **Policy Ceiling & Hardware Arbitrage (`resolveFeatures()`, `features.spec.ts`):**
  1. Global `proctoring.policy` acts as a master ceiling over per-test/per-tournament overrides.
  2. When `liveStream === true` (`LIVE` mode), `resolveFeatures()` automatically **disables** `faceCheck`, `objectDetection`, and `speech` because the camera/mic hardware is claimed by WebRTC/LiveKit.

---

## 3. Cryptographic Platform Attestation & Native Device Integrity

### Server Attestation (`AttestationService`, `attestation.service.ts:1-261`, `attestation.spec.ts`)

1. **Challenge Issuance:** `POST /v1/proctor/attest/challenge` stores a single-use nonce in Redis with **`300s` TTL**.
2. **Android Google Play Integrity:** Uses Google OAuth2 service-account JWT (`PLAY_INTEGRITY_SA_FILE` in `docker-compose.yml:17`) to call `decodeIntegrityToken`, then evaluates verdict payload via `evaluatePlayPayload()`.
3. **iOS Apple App Attest (`cbor.ts:1-53`, `apple-root.ts:1-16`):** Decodes CBOR attestation object, verifies X.509 certificate chain against pinned `APPLE_APP_ATTEST_ROOT_PEM`, verifies DER nonce extension OID `1.2.840.113635.100.8.2`, checks prod/dev AAGUID, and persists SPKI public key + strictly monotonic counter in `AttestedKey` to prevent assertion replay.
4. **Periodic Re-Attestation (`reattestMinutes: 20`):** `/proctor` WS heartbeat returns `reattestDue`; client posts `POST /v1/proctor/attempts/:attemptId/reattest`. Note `CMP-012`: native `useProctoring.ts:147` swallows errors silently, and web `useProctoring.web.ts:287-298` ignores `reattestDue`.

### Native Integrity Modules (`DeviceIntegrityModule.kt` & `DeviceIntegrityModule.swift`)

- **Android (`DeviceIntegrityModule.kt:1-157`):**
  - Enforces `FLAG_SECURE`, `setHideOverlayWindows`, and `filterTouchesWhenObscured` (tapjacking defense).
  - Scans root paths, root packages, and `which su`; probes Xposed / Frida (port `27042` and `/proc/self/maps`); inspects emulator build props, ADB/developer mode, `DisplayManager` external displays, `AudioManager` connected headphones, `isInMultiWindowMode`, Android 15+ `addScreenRecordingCallback`, and installer package (`com.android.vending`).
- **iOS (`DeviceIntegrityModule.swift:1-133`):**
  - Applies `UITextField` `secureTextEntry` layer trick to black out screenshots & AirPlay mirrors.
  - Checks jailbreak filesystem paths + sandbox write probe, dyld image scan for Frida/Substrate, `sysctl` `P_TRACED` debugger flag, `AVAudioSession` headphones, and `UIScreen.isCaptured`.

---

## 4. Behavioral Monitoring, Enforcement & `strictMode` Contradiction (`CMP-005`)

- **34 Flag Types (`PROCTOR_FLAG_TYPES`, `packages/shared/src/proctoring.ts`):** Scored via `trustScore()`, `trustBand()`, and `riskBand()`. Web/AI clients detect tab switches, screen sharing, face/object presence, and speech keyword matching against `DEFAULT_ANSWER_PATTERNS` via `matchAnswerSpeech()`.
- **Evidence Storage (`PrivateStorageService`, `storage.service.ts:1-139`):** Snapshots & audio clips are stored outside public `/uploads` in `PRIVATE_DIR` (`image/jpeg|png|webp` and `audio/*`, default `EVIDENCE_MAX_MB=8` MB) and served solely via 15-minute HMAC-SHA256 signed URLs (`GET /v1/proctor/evidence`).
- **Automated Termination Rule Conflict (`CMP-005`):**
  - `packages/shared/src/config.ts:606-607` ships **`strictMode: true`** with **14 `strictFlags`** enabled by default.
  - In `ProctoringService.ingestFlag()` (`proctoring.service.ts:461-466`), **any single `DEVICE` flag listed in `strictFlags` with confidence `>= 0.7` immediately triggers `terminate()`** (auto-submitting the exam attempt!).
  - Meanwhile, admin & shared copy (`Proctoring.tsx:472`, `proctoring.ts:31`, `auto-submit.spec.ts:5`) states: *"Only repeated app switching and repeated extra faces can submit a test automatically"* (`autoSubmitRules` default: `APP_SWITCH` ×3, `MULTIPLE_FACES` ×3).
- **Duplicate Unproctored Switch Path (`CMP-008`):** Even with `mode === 'OFF'`, `AttemptsService` (`attempts.service.ts:500-510`) records `APP_BACKGROUND` via `POST /v1/attempts/:id/events` against `exam.integrity.autoSubmitAfterBackgroundCount` (default `0`).

---

## 5. Live Video Proctoring (`/proctor` + LiveKit)

- **Roles (`livekit.service.ts:1-36`):** `LiveKitService.studentToken()` grants **publish-only** capabilities; `adminToken()` grants **subscribe-only** (`LiveProctorVideo.tsx:1-113`). Signalling flows through `/livekit/*` -> `127.0.0.1:7880`, media through `7881/tcp` and `7882/udp` (`Caddyfile:18-21`, `docker-compose.yml:105-118`).
- **Client Disconnect Between Trigger & Stream (`CMP-012`):** Although `AdminProctorController` provides `/live`, `/live/stop`, `/live/status`, and `ProctorGateway` emits `live:start`/`live:stop` to `s:${sessionId}`, neither `useProctoring.ts:184-223` nor `useProctoring.web.ts` listens for those events. In `LIVE` mode, students initiate `connectLive()` immediately during `exam/check.tsx:225` and stream continuously throughout the attempt.
- **Heartbeat & Retention Sweeps (`ProctoringService`):**
  - `15s` `job:proctor-offline` marks unresponsive `/proctor` sockets offline (`heartbeat.spec.ts`).
  - `1h` `job:proctor-retention` runs `applyRetention()` (also manually runnable by admins).

---

## 6. Post-Submission Statistical Collusion & Timing Analysis

`AnswerAnalysisService` (`answer-analysis.service.ts:1-144`) runs every **60 seconds** on `worker` (`ANSWER_ANALYSIS_ENABLED=true`; disabled on `api1`/`api2`) under Redis lock `job:answer-analysis` (and on-demand via `POST /v1/admin/proctor/analyse` or `/analysis/tournaments/:id`):

```mermaid
flowchart LR
    Sub["Submitted / Auto-Submitted Attempts"] --> Canon["canonicalLabels() (canonical-answers.ts)\nSHA-256 over [textEn, textHi]\nNormalizes shuffled options"]
    Canon --> Timing["timingAnomalies() (answer-patterns.ts)\nRaises ANSWER_SPEED / ANSWER_TIMING"]
    Canon --> Collusion["findCollusion() (answer-patterns.ts)\nExact poissonBinomialTail()\nRaises ANSWER_COLLUSION if p <= 1e-4"]
    Timing --> Review["Admin Review -> disqualify / ban-device / reinstateAttempt"]
    Collusion --> Review
```

- **Device Bans & Reinstatement:** Admins can ban hardware identifiers (`ban-device`, `banned-devices`, `lift`), disqualify (`disqualify`), or reinstate (`reinstateAttempt`, `reinstate.spec.ts`) during `IN_REVIEW`.

---

## 7. Related Documents

- [Tournaments & Test Wars](./TOURNAMENTS-AND-TEST-WARS.md)
- [Lobbies & Rooms](./LOBBIES-AND-ROOMS.md)
- [Disconnect & Recovery](./DISCONNECT-AND-RECOVERY.md)
- [Competition Settlement](./COMPETITION-SETTLEMENT.md)
- [Backend Modules: Duels, Tournaments & Proctoring](../backend/modules/MODULES-DUELS-TOURNAMENTS-PROCTORING.md)
