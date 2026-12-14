# Proctored Pre-Exam Device Check & Consent Page (`exam/check.tsx`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Documents `apps/mobile/src/app/exam/check.tsx` (344 lines) and its pre-flight verification modules (`attest.ts`, `report.ts`, `netcheck.ts`, `live.ts`/`live.web.ts`, `webMedia.ts`, `startProctored.ts`).

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/exam/check.tsx` | 344 | 1–344 |
| `apps/mobile/src/lib/proctor/startProctored.ts` | 11 | 1–11 |
| `apps/mobile/src/lib/proctor/netcheck.ts` | 30 | 1–30 |
| `apps/mobile/src/lib/proctor/report.ts` | 59 | 1–59 |
| `apps/mobile/src/lib/proctor/attest.ts` | 86 | 1–86 |
| `apps/mobile/src/lib/proctor/live.ts` | 93 | 1–93 |
| `apps/mobile/src/lib/proctor/live.web.ts` | 89 | 1–89 |
| `apps/mobile/src/lib/proctor/webMedia.ts` | 58 | 1–58 |

---

## 2. Page Identity

- **Name:** `DeviceCheck`
- **Route:** `/exam/check` (params: `kind: 'test' | 'tournament'`, `ref: string`, `mode: string`, `features: string` JSON-encoded `Partial<ProctorFeatures>`)
- **Source File:** `apps/mobile/src/app/exam/check.tsx:1-344`
- **Parent Layout:** `SessionStack` (`_layout.tsx:176`, inside `STUDENT_ROUTES`, sets `gestureEnabled: false, animation: fade` because route starts with `'exam/'`)
- **Entry Points:** `routeToDeviceCheck()` (`startProctored.ts:4-11`) triggered when `POST /v1/tests/:id/attempts` (`TestCard.tsx:31`) or `POST /v1/tournaments/:slug/attempt` (`TournamentActions.tsx:46`) rejects with `ApiError code === 'PROCTOR_CHECK_REQUIRED'`.
- **Pet Integration:** None (`usePetPage` is not invoked on `exam/check.tsx`).

---

## 3. Complete Visual Structure (Rendering Order)

1. **Title & Intro (`check.tsx:258-262`):** Shield icon + `"Before you start"` (`"शुरू करने से पहले"`) + notice explaining permissions stay off until explicit consent.
2. **System Check Card (`check.tsx:264-278`):** Live checklist (`checks` array):
   - **Internet connection** (`features.connectionCheck`): Auto-runs `measureNetwork()` on mount (`6` zero-byte latency probes + `2` 256 KB downloads on `/v1/proctor/netcheck`). Shows RTT + Mbps; warns if exceeding `policy.maxRttMs` or below `policy.minDownMbps`. Inline `"Test again"` button retries.
   - **Camera** (`faceCheck || objectDetection || liveStream`): Native shows green/red permission status + `"Allow"` / `"Open settings"` inline action; Web shows informational `"Your browser will ask... when you tap Start"`.
   - **Microphone** (`speech || liveStream`): Native checks `AudioModule.getRecordingPermissionsAsync()` + `"Allow"` / `"Open settings"` action; Web shows `"browser will ask..."`.
   - **Screen sharing** (`features.screenShare && Platform.OS === 'android'`): Info row (**note `needScreen` line 44 restricts to `Platform.OS === 'android'`** despite branch text referencing `isWeb` on line 131!).
   - **Device security**: Static info row stating Google/Apple verification runs when tapping Start.
3. **Consent Purpose Card (`check.tsx:280-289`):** `"What we ask for, and why"` bulleted list matching enabled proctoring capabilities + audio/photo retention notice.
4. **Rules Card (`check.tsx:291-299`, amber border):** `"Rules"` card detailing quiet room rules, `strictMode` vs `autoSubmitRules` violation thresholds, and `instantDisqualifyFlags` vs human proctor review.
5. **Front Camera Live Preview (`check.tsx:301-306`):** Shown when `needCamera && camPerm?.granted && showCamera && !busy` (hidden right before LiveKit connects at line 222 so native camera releases smoothly).
6. **Consent Agreement Checkbox (`check.tsx:308-311`):** Mandatory toggle (`agreed` boolean, `accessibilityRole="checkbox"`).
7. **Conditional Server Blockers / Warnings / Errors (`check.tsx:313-326`):**
   - `step === 'blocked' && result`: Red-bordered `"You cannot start yet"` card listing localized blockers (`b.messageEn`/`Hi`) and blocked remote-app packages (`b.packages`).
   - Any `result?.warnings` (amber text).
   - Red runtime `error` (live connect failure, offline error, etc.).
   - Web-only warning paragraph (`isWeb`) explaining fullscreen + tab-switch strict policy.
8. **Sticky Bottom Footer (`check.tsx:329-336`):**
   - While `busy` (`checking` or `starting`): Amber spinner + localized live `phase` status label.
   - Otherwise: Primary `<Button>` (`"Check again"` when `step === 'blocked'`, else `"Agree & start test"`, disabled when `!policy || !agreed || !ready`) + `"Cancel"` text (`router.back()`).

---

## 4. Preflight Verification Pipeline & Controls (`run()`, `check.tsx:162-252`)

```mermaid
flowchart TD
    TapStart["Agree & start test"] --> FS["Web only: requestFullscreen()"]
    FS --> Perm{"Need Cam or Mic?"}
    Perm -- Web --> WebFace["webPermissionsAndFace() 900ms sample + FaceDetector/MediaPipe"]
    Perm -- Native --> NativeFace["requestCam/Mic + Camera.takePictureAsync + MLKit FaceDetection"]
    WebFace --> Net["measureNetwork(): /v1/proctor/netcheck x8"]
    NativeFace --> Net
    Net --> DevAttest["collectDevice + collectIntegrity + fetchChallenge (/v1/proctor/attest/challenge) + attest()"]
    DevAttest --> Preflight["POST /v1/proctor/preflight"]
    Preflight -- "!r.ok" --> Blocked["forgetAttestedKey if tampered/untrusted -> step='blocked'"]
    Preflight -- "r.ok" --> ConfirmKey["confirmAttestedKey(userId)"]
    ConfirmKey --> LiveCheck{"r.live present?"}
    LiveCheck -- Yes --> ReleaseCam["Hide preview 500ms -> connectLive(url, token)"]
    LiveCheck -- No --> StartAttempt
    ReleaseCam -- Fails --> StreamErr["Reset step='consent', restore preview, show error"]
    ReleaseCam -- Ok --> StartAttempt["POST /v1/tests/:ref/attempts OR /v1/tournaments/:ref/attempt { proctorToken }"]
    StartAttempt --> PlayerNav["router.replace('/exam/' + paper.attemptId)"]
```

- **Bilingual Handling (`FE-005`):** All strings in `check.tsx` are implemented with inline `tx(en, hi)` rather than `i18n` JSON keys.
- **Notice on `needScreen` (`check.tsx:44`):** `const needScreen = !!features.screenShare && Platform.OS === 'android';` means `needScreen` evaluates `false` on web, yet `check.tsx:131` contains a dead `isWeb ? ... : ...` ternary inside the `needScreen` block (`PRESENT_BUT_UNREACHABLE` web screen-share prompt text).

- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)
