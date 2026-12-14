# Competition, Proctoring & Device Integrity — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + `docs/project-intelligence/` artifacts)

---

## 1. Scope & Investigation Methodology

This document verifies Testwise's competitive fairness and anti-cheat systems across three pillars:
1. **Exam & Tournament Engine (`AttemptsService`):** Server-frozen shuffled papers, answer stripping, atomic answer persistence, strict deadline + grace enforcement, admin-only reinstatement.
2. **Proctoring & Device Attestation (`ProctoringService`, `AttestationService`, `AnswerAnalysisService`, mobile native/web hooks):** Play Integrity, Apple App Attest (CBOR + X509), LiveKit audio/video/screen streaming, client-side ML Kit / MediaPipe / Speech Recognition detectors, native `FLAG_SECURE` / `UITextField` secure layers, and post-exam collusion/timing statistics.
3. **1v1 Duels & Paid Coin Duels (`DuelsService`, `DuelsGateway`, `PaidDuelsService`):** Matchmaking, Elo updates, server-authoritative timers, and **paid bot outcome-steering logic**.

---

## 2. Source Files Inspected

| Source File | Total Lines | Inspected Range | Purpose |
|---|---:|---|---|
| `apps/api/src/attempts/attempts.service.ts` | 807 | 1–807 (full) | Frozen `paper` generation, `clearance()`, `saveAnswers()`, deadline enforcement |
| `apps/api/src/attempts/scoring.ts` | 206 | 1–206 (full) | Server-side deterministic MCQ/Numeric scoring |
| `apps/api/src/proctoring/proctoring.service.ts` | 799 | 1–799 (full) | Preflight, flag ingestion, auto-submit/auto-DQ, device bans, reinstate, retention |
| `apps/api/src/proctoring/proctoring.controller.ts` | 280 | 1–280 (full) | Preflight/challenge/heartbeat/flag/snapshot/evidence/admin routes |
| `apps/api/src/proctoring/proctoring.gateway.ts` | 101 | 1–101 (full) | `/proctor` live heartbeats (`hb`), device-switch checks, admin live alerts |
| `apps/api/src/proctoring/attestation.service.ts` | 261 | 1–261 (full) | Play Integrity HTTP decode + App Attest CBOR/X509/counter verification |
| `apps/api/src/proctoring/cbor.ts` | 53 | 1–53 (full) | Bounded RFC 8949 CBOR parser (`MAX_ITEMS = 512`, `depth <= 16`) |
| `apps/api/src/proctoring/apple-root.ts` | 16 | 1–16 (full) | Pinned Apple App Attestation Root CA PEM |
| `apps/api/src/proctoring/livekit.service.ts` | 36 | 1–36 (full) | LiveKit RoomService & student/admin token minting |
| `apps/api/src/proctoring/answer-analysis.service.ts` | 144 | 1–144 (full) | Cohort timing sweep & tournament peer collusion sweep |
| `apps/api/src/proctoring/answer-patterns.ts` | 149 | 1–149 (full) | Exact Poisson-binomial DP collusion & timing anomaly rules |
| `apps/api/src/duels/duels.gateway.ts` | 892 | 1–892 (full) | Queue matchmaking, bot matchmaking, paid bot outcome steering |
| `apps/api/src/duels/duels.service.ts` | 405 | 1–405 (full) | `pickQuestions`, Elo updates, bot personas |
| `apps/api/src/duels/paid-duels.service.ts` | 467 | 1–467 (full) | Paid duel rooms, atomic bot/human matching, escrow & prize settlement |
| `apps/api/src/duels/duel-logic.ts` | 105 | 1–105 (full) | `answerPoints`, `seededRandom`, `botAnswer`, `eloUpdate` |
| `packages/shared/src/config.ts` | 691 | 515–691 | `proctoring.policy`, `duels.bots`, `exam.integrity` schemas/defaults |
| `apps/mobile/src/lib/proctor/useProctoring.ts` | 354 | 61–160, 216–315 | Native `FLAG_SECURE`, re-attestation, LiveKit, ML Kit face/object, speech |
| `apps/mobile/src/lib/proctor/useProctoring.web.ts` | 364 | 141–240 | Browser fullscreen/tab-blur, mic RMS noise, canvas black-frame/face checks |
| `apps/mobile/src/lib/proctor/webMedia.ts` | 58 | 1–58 (full) | Dynamic jsDelivr MediaPipe import & fail-open face check |
| `apps/mobile/modules/device-integrity/ios/DeviceIntegrityModule.swift` | 133 | 1–133 (full) | iOS `UITextField.isSecureTextEntry` overlay, jailbreak/dyld/debugger heuristics |
| `apps/mobile/modules/device-integrity/android/src/main/java/expo/modules/deviceintegrity/DeviceIntegrityModule.kt` | 157 | 1–157 (full) | Android `FLAG_SECURE`, `setHideOverlayWindows`, `filterTouchesWhenObscured`, root/hook/recording |
| `apps/mobile/src/app/exam/check.tsx` | 344 | 155–260 | Preflight consent, face check, attestation & LiveKit handoff |
| `apps/mobile/src/app/exam/[attemptId].tsx` | 849 | 1–849 (full) | Exam runtime UI, `!proctoring.live` preview suppression |

---

## 3. Actual Implementation Description

| Integrity Pillar | Implementation Summary | Status | Confidence |
|---|---|---|---|
| **Server-Frozen Exam Papers & Scoring** | `AttemptsService` freezes shuffled option labels (`paper` JSON) per attempt, strips answer keys/solutions before returning paper DTOs, enforces deadline + `gracePeriodSeconds`, and scores deterministically server-side (`attempts.service.ts:270-445`, `scoring.ts`). | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| **Apple App Attest (iOS)** | Verifies RFC 8949 CBOR (`MAX_ITEMS=512`, `depth<=16`), pins `APPLE_APP_ATTEST_ROOT_PEM`, validates certificate OID nonce `1.2.840.113635.100.8.2`, RP ID SHA-256, production AAGUID, strictly increasing atomic `counter` in `AttestedKey`, and derives salted `deviceHash` (`attestation.service.ts:170-254`, `cbor.ts:1-53`). | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| **Google Play Integrity (Android)** | Consumes single-use Redis nonce (`attest:chal:*`), validates 2m freshness, `PLAY_RECOGNIZED`, signing cert SHA-256, `MEETS_DEVICE_INTEGRITY`/`STRONG`, emulator/virtual integrity, and `appAccessRiskVerdict` (`CAPTURING|CONTROLLING|OVERLAYS`). **Caveat:** always returns `deviceHash: null` (`attestation.service.ts:135-161`). | `PARTIALLY_IMPLEMENTED` | `HIGH` |
| **LiveKit AI Bypass & Secure Screen Gap** | In `LIVE` proctoring mode, `useProctoring` checks `if (!active || ... || live) return;` (`useProctoring.ts:227,296`) and `[attemptId].tsx:634` hides `CameraView`, disabling automated ML Kit face/object detection, snapshots, and speech recognition whenever LiveKit connects — even when no admin is actively watching — and lifts `FLAG_SECURE` whenever screen sharing is active (`useProctoring.ts:85`). | **Gap `SEC-002`** | `HIGH` |
| **Post-Exam Collusion & Timing Analysis** | `AnswerAnalysisService` normalizes canonical answers from frozen papers and runs exact Poisson-binomial DP (`poissonBinomialTail`, `MAX_P_VALUE = 1e-4`, ignoring `list.length > 400` and `NUMERIC` questions) + timing/hard-question heuristics (`answer-analysis.service.ts:54-144`, `answer-patterns.ts:44-149`). | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| **Paid 1v1 Coin Duel Outcome Steering** | Despite RNG/persona simulation in `botAnswer()`, `DuelsGateway.start()` & `ask()` (`duels.gateway.ts:496-523,624-635`) support `FORCE_HUMAN_WIN`, `FORCE_BOT_WIN`, and `AUTO_TARGET` win-rate steering on **PAID coin duels**, altering bot accuracy to 95% (`0.75x` time) or dropping 60% of correct answers (`1.25x` time) to hit `paidTargetWinRate`. | **Critical Integrity Issue `SEC-001`** | `HIGH` |

---

## 4. Detailed Functionality & Control Flow

### 4.1 Proctored Exam Preflight, Attestation & Monitoring Loop

```mermaid
sequenceDiagram
    participant App as Mobile / Web Client
    participant API as ProctoringService / AttestationService
    participant LK as LiveKit (:7880)
    participant Att as AttemptsService

    App->>API: GET /v1/proctor/challenge -> Redis nonce (TTL short, 1-use)
    App->>App: Collect DeviceIntegrity claims + Play Integrity / App Attest proof + Face Check
    App->>API: POST /v1/proctor/preflight
    alt isWeb && allowWebProctoring && !requireNativeApp
        Note over API: Skips attestation completely!
    else Native App
        API->>API: Verify nonce + Play Integrity / App Attest (attestationFailOpen may warn)
    end
    API-->>App: ok=true + proctorToken (15m JWT, NO jti) + liveToken (optional)
    opt LIVE mode
        App->>LK: connectLive(cam, mic, screenShare)
        Note over App: sharing=true clears FLAG_SECURE; live=true halts ML Kit face/object/speech/snapshots!
    end
    App->>Att: POST /attempts (proctorToken) -> Open ProctorSession
    loop Every heartbeatSeconds
        App->>API: WS /proctor `hb` + optional reattest (errors swallowed client-side)
    end
```

### 4.2 Client-Side Protections & Enforceability Boundaries
- **Enforced OS Protections (cannot be spoofed inside unmodified app):**
  - **Android (`DeviceIntegrityModule.kt:59-68`):** Sets `WindowManager.LayoutParams.FLAG_SECURE` (blanks screenshots, screen recordings, casts, Recents thumbnail), calls `window.setHideOverlayWindows(true)` on Android 12+ (`API >= S`), and sets `decorView.filterTouchesWhenObscured = true` (tapjacking defense). Android 15+ (`API >= 35`) also registers `addScreenRecordingCallback` (`76-84`).
  - **iOS (`DeviceIntegrityModule.swift:65-85`):** Reparents `window.layer` inside a hidden `UITextField` with `isSecureTextEntry = true`, blanking screenshots, AirPlay/QuickTime mirroring, and system screen recordings, plus observes `UIScreen.capturedDidChangeNotification`.
- **Advisory Device Signals (Explicitly Untrusted Alone):** Both `DeviceIntegrityModule.kt:23-26` and `DeviceIntegrityModule.swift:6-7` note that root/jailbreak, hook detection (`frida`, `XposedBridge`, port `27042` check), sideload (`com.android.vending`), ADB/debugger flags, accessibility services, external displays, and multi-window reports are device-reported claims; true tamper resistance relies on Play Integrity / App Attest.

### 4.3 Critical Integrity Flaws & Bypass Paths Observed

1. **Paid Duel Bot Outcome Rigging (`SEC-001`):**
   - `DuelsGateway.start()` (`apps/api/src/duels/duels.gateway.ts:496-523`) evaluates `duels.bots` configuration whenever `mode === 'PAID'` and the opponent is a bot (`!players.B.userId`):
     - `FORCE_HUMAN_WIN` (`507-508`), `FORCE_BOT_WIN` (`509-510`), or `AUTO_TARGET` (`511-522`, comparing `(botRecord.paidWins / totalBotPaidDuels)` against `paidTargetWinRate`), bounded by `paidMaxConsecutiveWins` streak counters in Redis.
   - `DuelsGateway.ask()` (`624-635`) then reads the true question answer `qq.correct` (`knowsAnswers: true` on `607`) and mutates the bot's output:
     - On `HUMAN_WIN`: drops `60%` of correct bot answers (`questionRandom() < 0.60`) and inflates reaction delay by `1.25x`.
     - On `BOT_WIN`: forces `95%` accuracy (`questionRandom() < 0.95 ? qq.correct : a.label`) and accelerates speed by `0.75x`.
   - **Impact:** Paid coin duels pit real-money/earned-coin user stakes against house bots whose win probability can be programmatically tuned via admin config (`duels.bots`) rather than strictly simulated skill (`duel-logic.ts`), while bots appear as human-like personas (`pseudoId()`).

2. **LIVE Proctoring Blind Spot & Disabled Local Protections (`SEC-002`):**
   - When LiveKit connects (`streaming` / `live === true`), `useProctoring.ts:227` (`if (!active || ... || live) return;`) and `296` (`if (!active || ... || live || Platform.OS === 'web') return;`) shut down ML Kit face detection (`FACE_MISSING`, `MULTIPLE_FACES`, `LOOKING_AWAY`), object detection (`PHONE_DETECTED`, `OBJECT_DETECTED`), periodic wall snapshots, and `ExpoSpeechRecognitionModule` (`ANSWER_SPOKEN`). Similarly, `useProctoring.web.ts:158` checks `|| streaming` and skips all local browser webcam/microphone checks.
   - `[attemptId].tsx:634` hides `<CameraView>` when `proctoring.live` is true. Thus, if `liveStream` is enabled on an exam/tournament but **no human proctor is watching that LiveKit room**, **zero automated AI, snapshot, or audio monitoring runs**.
   - Furthermore, `useProctoring.ts:85` checks `if (!active || sharing) return;` — whenever Android screen-sharing (`features.screenShare`) starts, the entire secure surface (`FLAG_SECURE` + `setHideOverlayWindows` + `filterTouchesWhenObscured` + screenshot listener) turns OFF (`config.ts:547`), allowing local screenshots, overlay cheat apps, or unrecorded HDMI/ADB capture if an admin is not watching LiveKit.

3. **Attestation Gaps & Silent Bypass Surfaces (`SEC-003`):**
   - **Web Attestation Skip (`proctoring.service.ts:201`):** `if (policy.requireAttestation && !isWeb)` bypasses attestation completely whenever `integrity.platform === 'web'` (paired with `allowWebProctoring: true` and `requireNativeApp: false`). A modified mobile client or HTTP client claiming `platform: 'web'` avoids cryptographic attestation altogether unless `requireNativeApp` is enabled (disabled by default in `packages/shared/src/config.ts:604-605`).
   - **Play Integrity `deviceHash: null` (`attestation.service.ts:160`):** Google Play Integrity does not return a stable hardware identifier; Testwise sets `deviceHash: null` for Android. Banned Android devices only match `AttestationService.deviceHash('install', deviceId)` (`proctoring.service.ts:195`), which resets whenever app storage is cleared or reinstalled.
   - **Mid-Exam Re-attestation Fails Silently Client-Side (`useProctoring.ts:140-151`):** `reattest()` catches all errors (`/* the server flags a missing/failed proof only when it receives one */`), so blocking Play Integrity/App Attest calls or dropping `reattest` requests results in no immediate `ATTESTATION_FAILED` flag (only indirect `CONNECTION_LOST` if heartbeats also stop).
   - **15-Minute Reusable `proctorToken` (`tokens.service.ts:127-139`, `attempts.service.ts:303-305`):** Lacks a single-use `jti` claim.
   - **Default `DEVICE_HASH_SALT` (`attestation.service.ts:88`):** Falls back to `'testwise'` in `production` if `DEVICE_HASH_SALT` env var is unset (`production-env.ts` omits checking it), weakening salted device-ban hashes against offline guessing.

4. **Web Proctoring CDN Supply-Chain & Fail-Open (`SEC-004`):**
   - `apps/mobile/src/lib/proctor/webMedia.ts:12-27` bypasses bundler CSP/integrity checks via `new Function('u', 'return import(u)')`, dynamically loading `@mediapipe/tasks-vision@0.10.14` and WASM assets from `https://cdn.jsdelivr.net` with **no Subresource Integrity (SRI) or bundle pinning**.
   - `webMedia.ts:53` fails open on pre-flight (`out.faces = det ? ... : 1`), allowing browsers that fail/block CDN `jsdelivr` loading to report `faces: 1` and pass `FACE_CHECK`.

---

## 5. Edge Cases & Known Gaps

- **Tournament Collusion Cache Memory Bound (`AnswerAnalysisService.peersOf`):** `apps/api/src/proctoring/answer-analysis.service.ts:107-118` holds up to 3 full tournaments of finished `Attempt` rows (with `answers` and normalized labels) in a per-process `Map`, calling `this.peers.clear()` when `size >= 3`. Large tournaments load all rows + `paper` JSON in memory at once (**PERF-005**).
- **Android Emulator & Sideload Fallback:** `DeviceIntegrityModule.kt:128` skips `isSideloaded()` when `FLAG_DEBUGGABLE != 0`, and iOS `DeviceIntegrityModule.swift:100` skips `isJailbroken()` on simulator; server relies on `App Attest` / `Play Integrity` rather than client booleans when `requireAttestation: true`.
- **Single-Match Question Selection Bias (`DuelsService.pickQuestions`):** `duels.service.ts:60-66` loads at most `take: 3000` un-ordered IDs and sorts in JS (`Math.random() - 0.5`), biasing question selection to the first 3,000 rows in Postgres heap order (**PERF-004**).

---

## 6. Verification Status

- **Test Verified (`api-jest-real.log`):**
  - `attempts/scoring.spec.ts`, `attempts/begin.spec.ts`, `attempts/policy-snapshot.spec.ts`, `attempts/answer-consistency.spec.ts`
  - `proctoring/attestation.spec.ts`, `proctoring/heartbeat.spec.ts`, `proctoring/auto-submit.spec.ts`, `proctoring/reinstate.spec.ts`, `proctoring/features.spec.ts`, `proctoring/answer-patterns.spec.ts`, `proctoring/canonical-answers.spec.ts`
  - `duels/duel-logic.spec.ts`, `duels/paid-economy.spec.ts`

---

## 7. Related Documents

- [SECURITY-ARCHITECTURE.md](./SECURITY-ARCHITECTURE.md)
- [FINANCIAL-INTEGRITY.md](./FINANCIAL-INTEGRITY.md)
- [CONFIRMED-SECURITY-FINDINGS.md](./CONFIRMED-SECURITY-FINDINGS.md)
- [PROCTORING-AND-ANTI-CHEAT.md](../competitions/PROCTORING-AND-ANTI-CHEAT.md)
- [MODULES-DUELS-TOURNAMENTS-PROCTORING.md](../backend/modules/MODULES-DUELS-TOURNAMENTS-PROCTORING.md)
