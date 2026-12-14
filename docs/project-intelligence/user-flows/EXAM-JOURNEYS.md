# Mock Exam & Tournament Attempt User Journeys

- **Title:** Pre-Flight Proctoring, Instructions Gate, Live Exam Player, Auto-Submit & Result Review Journeys
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Verification Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (`src/attempts/*`, `src/results/reward-consistency.spec.ts` passing in Jest; mobile exam check, player, and results screens `IMPLEMENTED_SOURCE_VERIFIED`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document traces the complete student exam-taking journey for both Test Series mock/practice exams (`POST /v1/tests/:id/attempts`) and competitive Tournaments (`POST /v1/tournaments/:slug/attempt`), from start/pre-flight proctoring through instruction delay, active answering, autosave, integrity monitoring, submission, and post-exam result review.

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/mobile/src/components/TestCard.tsx` | 77 | 1–77 |
| `apps/mobile/src/lib/proctor/startProctored.ts` | 11 | 1–11 |
| `apps/mobile/src/app/exam/check.tsx` | 344 | 1–344 |
| `apps/mobile/src/lib/proctor/attest.ts` | 86 | 1–86 |
| `apps/mobile/src/lib/proctor/netcheck.ts` | 30 | 1–30 |
| `apps/mobile/src/lib/proctor/report.ts` | 59 | 1–59 |
| `apps/mobile/src/lib/proctor/flags.ts` | 30 | 1–30 |
| `apps/mobile/src/app/exam/[attemptId].tsx` | 849 | 1–849 |
| `apps/mobile/src/app/result/[attemptId].tsx` | 124 | 1–124 |
| `apps/mobile/src/components/ReviewItem.tsx` | 81 | 1–81 |
| `apps/api/src/student.controller.ts` | 425 | 143–240 |
| `apps/api/src/attempts/attempts.service.ts` | 807 | 1–807 |
| `apps/api/src/attempts/scoring.ts` | 206 | 1–206 |
| `apps/api/src/proctoring/proctoring.controller.ts` | 280 | 1–280 |
| `apps/api/src/tournaments/registrations.service.ts` | 259 | 1–259 |
| `apps/api/src/results/results.service.ts` | 396 | 1–396 |

---

## 2. Actual Implementation Description

1. **Two-Phase Attempt Start & Unstarted Clock Guarantee (`IMPLEMENTED_AND_TEST_VERIFIED`, `Confidence: HIGH`):**
   - `startPractice()` (`attempts.service.ts:323-350`) or `startTournament()` (`lines 352-375`) freezes a per-attempt shuffled paper (`freezePaper`), creates `Attempt` (`beganAt: null`), and returns `AttemptPaperDto` with **`questions: []`** (`line 214`).
   - Questions and the countdown clock do **NOT** start until the student taps "Start test" on the `Instructions` screen (`POST /v1/attempts/:id/begin`, `exam/[attemptId].tsx:167`, `attempts.service.ts:226-243`), verified in `src/attempts/begin.spec.ts`.

2. **Dynamic Proctoring Pre-Flight Gate (`IMPLEMENTED_SOURCE_VERIFIED`, `Confidence: HIGH`):**
   - If the test/tournament requires clearance (`PROCTOR_CHECK_REQUIRED` with `mode` and resolved `ProctorFeatures`), `routeToDeviceCheck()` (`startProctored.ts:7-11`) redirects to `/exam/check`.
   - Even resuming an existing `IN_PROGRESS` proctored attempt goes through `/v1/tests/:id/attempts` or `/v1/tournaments/:slug/attempt` (`TestCard.tsx:24-31`) so fresh device attestation and LiveKit tokens are verified every session.

3. **Offline-Resilient Player & Server-Authoritative Grading (`IMPLEMENTED_AND_TEST_VERIFIED`, `Confidence: HIGH`):**
   - Every answer tap/edit writes immediately to local `storage` (`answers:${attemptId}`, `exam/[attemptId].tsx:247, 388-400`) and flushes via idempotent `PUT /v1/attempts/:id/answers` (`idempotent: true`) on navigation, language switch, app background, and jittered autosave intervals (`autosaveIntervalSeconds * (0.85..1.15)`, `line 521`).

---

## 3. Step-by-Step Journey

### Phase 1: Eligibility, Access & Start
- **Test Series Path (`TestCard.tsx:16-72`, `attempts.service.ts:248-254, 323-350`):**
  - Verifies `test.status === 'PUBLISHED'` and `practiceAccess()` (active `Enrollment` OR `freePreview: true` OR `series.pricePaise === 0`).
  - Auto-submits any expired `IN_PROGRESS` attempt (`deadlineAt <= now`, `line 329`), resumes any open non-expired attempt (under `User FOR UPDATE` lock), or checks `used < test.maxAttempts`.
- **Tournament Path (`registrations.service.ts:59-84`, `attempts.service.ts:352-375`):**
  - Requires `tournament.status === 'LIVE'`, `now < t.endsAt`, and `registration.status === 'CONFIRMED'`.
  - Sets `checkedInAt` and clamps `deadline = min(now + durationMinutes * 60s, t.endsAt)`.

### Phase 2: Pre-Flight Proctoring (`/exam/check`, `exam/check.tsx:34-339`)
Triggered when `ApiError.code === 'PROCTOR_CHECK_REQUIRED'`:
1. **Immediate Probes on Mount:**
   - Runs `measureNetwork()` (`6` small pings to `/v1/proctor/netcheck?bytes=0` + `2` `256 KB` payload downloads, `netcheck.ts:19-30`) against `proctoring.policy.maxRttMs` / `minDownMbps`.
   - Checks native Mic permission if needed (`AudioModule.getRecordingPermissionsAsync`, `check.tsx:73-75`).
2. **Disclosure & Consent UI:** Renders System Check, Purposes ("What we ask for, and why"), Rules (strict mode / auto-submit / instant disqualify), live front-camera preview if needed, and consent checkbox (`check.tsx:264-327`).
3. **Execution on "Agree & start test" (`run()`, `lines 162-252`):**
   - On web, enters fullscreen (`requestFullscreen()`, `line 168`) and requests browser media + face detection (`webPermissionsAndFace`).
   - On native, requests Camera/Mic and runs `@react-native-ml-kit/face-detection` on a quick preview snapshot (`lines 184-190`).
   - Re-measures network, collects `DeviceInfo` & native `IntegrityReport` (`collectDevice`, `collectIntegrity`), fetches one-time nonce `POST /v1/proctor/attest/challenge`, and mints Google Play Integrity / Apple App Attest token (`attest()`).
   - Calls `POST /v1/proctor/preflight` -> receives `PreflightResultDto` (`ok`, `blockers`, `warnings`, `token`, optional `live: { url, token }`).
   - If `!r.ok`: clears invalid App Attest key if needed and displays localized `blockers` (`setStep('blocked')`).
   - If `r.live`: hides preview (`500 ms` delay to release camera hardware) and joins LiveKit room (`connectLive`).
   - Calls `POST /v1/tests/:id/attempts` or `POST /v1/tournaments/:slug/attempt` with `{ proctorToken: r.token }`, then `router.replace('/exam/[attemptId]')`.

### Phase 3: Instructions Gate (`exam/[attemptId].tsx:122-235`)
1. Fetches `GET /v1/attempts/:id`. If `status !== 'IN_PROGRESS'`, redirects to `/result/[attemptId]`.
2. If `!paper.begun`, displays test stats (`questionCount`, `totalMarks`, `durationMinutes`), rules, optional `instructionsEn/Hi`, palette legend, and optional `LangToggle` (`paper.allowLanguageSwitch`).
3. Tapping "Start test" requests legacy integrity permissions (`CAMERA_PERMISSION` / `MIC_PERMISSION` if `!proctored` and `exam.integrity` enables them) and calls `POST /v1/attempts/:id/begin`, setting `beganAt` & server `deadlineAt` and unlocking `questions`.

### Phase 4: Active Exam Player (`exam/[attemptId].tsx:237-800`)
- **Countdown Clock:** Computes clock skew `offset = serverNow - Date.now()` (`line 266`), ticks every `500 ms`, highlights timer red below `300 s`, and triggers `submit(true)` once at `remaining === 0`.
- **Question Answering & Navigation (`lines 393-478, 654-716`):**
  - Supports `MCQ_SINGLE` (radio toggle), `MCQ_MULTI` (checkbox set), and `NUMERIC` (sanitized decimal input), plus **Mark for Review** and **Clear Answer** tools.
  - Horizontal quick-jump strip (`lines 642-651`) + full **Question Palette Modal** grouped by `paper.sections` (`lines 739-763`) using 5 visual states (`answered`, `markedAnswered`, `marked`, `notAnswered`, `notVisited`).
  - `leaveQuestion()` accumulates per-question `timeSpentSec` on every question change or submit (`lines 462-469`).
- **Live Autosave & Integrity Monitoring:**
  - `PUT /v1/attempts/:id/answers` locks `Attempt FOR UPDATE` (`attempts.service.ts:419`), executes atomic raw `INSERT ... ON CONFLICT DO UPDATE` taking `GREATEST(timeSpentSec)` and incrementing `changeCount` on answer changes (`lines 429-441`).
  - App backgrounding flushes answers, schedules a local 5-minute warning notification (`scheduleLocal`, `line 538`), and posts `APP_BACKGROUND` to `/v1/attempts/:id/events`. If `exam.integrity.autoSubmitAfterBackgroundCount` is reached, backend auto-submits immediately and mobile routes to `/result/[attemptId]` with `reason=leftTooOften` (`lines 540-544`, `attempts.service.ts:500-510`).
  - Back button / swipe / close (`beforeRemove`, `lines 561-569`) flushes answers and shows an exit confirmation modal rather than silently exiting.
  - Non-proctored `exam.integrity.preventScreenshots` uses `expo-screen-capture` + logs `SCREENSHOT_TAKEN` (`lines 339-367`). Proctored `useProctoring` monitors LiveKit streams and shows a blocking modal if `proctoring.streamIssue` occurs (`lines 615-633`).

### Phase 5: Submission & Result Review (`result/[attemptId].tsx:17-114`)
1. Confirm modal -> `POST /v1/attempts/:id/submit` (sends all local answers in body so un-flushed offline selections are saved right before grading inside `StudentController.submit`, `student.controller.ts:175-184`).
2. `AttemptsService.submit()` locks `Attempt FOR UPDATE`, executes `scorePaper()`, updates `Attempt` + `AttemptAnswer` + ends `ProctorSession`, awards XP (`perTestCompleted` + `perCorrectAnswer * correct`), and dispatches `TEST_RESULT_READY` or `ATTEMPT_AUTO_SUBMITTED`.
3. Mobile clears `answers:${attemptId}` storage (`line 489`), invalidates React Query caches, refreshes `/v1/me`, and navigates to `/result/[attemptId]`.
4. Result screen shows percentage ring, accuracy, duration, XP badge, correct/wrong/skipped cards, per-section score bars, tournament leaderboard button (`tournamentSlug`), and expandable `ReviewItem` list (or locked `answerKeyMessage` until `answerKeyPolicy` `ON_SUBMIT | AFTER_WINDOW | AFTER_FINAL | NEVER` releases keys, `attempts.service.ts:592-603`).

---

## 4. Control Flow Diagram

```mermaid
sequenceDiagram
    participant U as Student (Mobile)
    participant API as StudentController / ProctorController
    participant Att as AttemptsService
    participant DB as PostgreSQL

    U->>API: POST /v1/tests/:id/attempts (or /tournaments/:slug/attempt)
    alt Proctor Check Required
        API-->>U: 403 PROCTOR_CHECK_REQUIRED (mode, features)
        U->>U: /exam/check: netcheck + device + integrity + ML Kit/Web face + attest
        U->>API: POST /v1/proctor/preflight
        API-->>U: PreflightResultDto (token, optional live room)
        U->>API: Retry start attempt with proctorToken
    end
    API->>Att: freezePaper() + create Attempt (beganAt=null)
    API-->>U: AttemptPaperDto (begun=false, questions=[])

    Note over U: Instructions Screen (timer NOT running)
    U->>API: POST /v1/attempts/:id/begin
    API->>DB: Set beganAt=now, deadlineAt=now+duration
    API-->>U: AttemptPaperDto (begun=true, questions unlocked)

    loop Periodic Jittered Autosave + Nav
        U->>U: Save to local storage ("answers:{attemptId}")
        U->>API: PUT /v1/attempts/:id/answers (idempotent)
        API->>DB: Attempt FOR UPDATE + INSERT ON CONFLICT DO UPDATE
    end

    U->>API: POST /v1/attempts/:id/submit (final answers)
    API->>Att: submit() -> scorePaper() + XpService.award()
    API-->>U: AttemptResultDto -> /result/[attemptId]
```

---

## 5. Edge Cases & Known Limitations

1. **Test Re-Resume Proctoring Requirement (`TestCard.tsx:24`):** Resuming a proctored test always re-requests `/v1/tests/:id/attempts` without a token first so `PROCTOR_CHECK_REQUIRED` triggers a fresh preflight check (`exam/check.tsx`) and live stream before re-entering the player.
2. **No Server-Side `Paper` Leak Before `Start`:** `buildPaperDto()` (`attempts.service.ts:214`) returns `questions: []` while `a.beganAt == null`, preventing question leaks if a client inspects network payloads on the instructions screen.
3. **Grace Period & Background Sweeper (`attempts.service.ts:54, 392-396, 572-581`):** `ownedOpen` and `autoSubmitDue` (every `15s` via Redis lock `job:auto-submit`) enforce `deadlineAt + exam.integrity.gracePeriodSeconds`.
4. **Attempt Result vs Practice Separation (`LRN-005`):** Completing a mock/tournament attempt never updates `UserTopicMastery`, `Question.attemptCount`, or `User.streakDays`.

---

## 6. Related Documents

- [ATTEMPT-LIFECYCLE.md](../learning/ATTEMPT-LIFECYCLE.md)
- [MOCK-EXAMINATIONS.md](../learning/MOCK-EXAMINATIONS.md)
- [TEST-SERIES.md](../learning/TEST-SERIES.md)
- [FAILURE-AND-RECOVERY-JOURNEYS.md](./FAILURE-AND-RECOVERY-JOURNEYS.md)
