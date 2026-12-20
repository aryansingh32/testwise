# Business Module — Exam Attempts & Proctoring

**Source Files Audited:**
- [attempts.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/attempts/attempts.service.ts) (1,112 lines)
- [scoring.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/attempts/scoring.ts) (206 lines)
- [proctoring.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/proctoring/proctoring.controller.ts) (280 lines)
- [proctoring.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/proctoring/proctoring.service.ts) (861 lines)
- [proctoring.gateway.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/proctoring/proctoring.gateway.ts) (101 lines)
- [livekit.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/proctoring/livekit.service.ts) (36 lines)
- [attestation.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/proctoring/attestation.service.ts) (261 lines)
- [answer-analysis.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/proctoring/answer-analysis.service.ts) (164 lines)

**Related Master Findings:** `BIZ-003`, `BIZ-014`, `BIZ-015`, `BIZ-016`, `BIZ-029`, `BIZ-030`, `BIZ-035`

---

## 1. Exam Attempt & Proctor Session State Machines

### 1.1 Attempt (`AttemptStatus`)
```mermaid
stateDiagram-v2
    [*] --> IN_PROGRESS: "startPractice / startTournament [beganAt = null, questions hidden]"
    IN_PROGRESS --> IN_PROGRESS: "begin() [beganAt = now, deadlineAt reset/capped]; saveAnswers() [FOR UPDATE]"
    IN_PROGRESS --> SUBMITTED: "submit(auto=false) [student]"
    IN_PROGRESS --> AUTO_SUBMITTED: "submit(auto=true) [deadline+grace / closeTournament / APP_BACKGROUND / proctor terminate]"
    SUBMITTED --> IN_PROGRESS: "reinstateAttempt() [ADMIN only, clears scores & marks]"
    AUTO_SUBMITTED --> IN_PROGRESS: "reinstateAttempt() [ADMIN only, clears scores & marks]"
```

### 1.2 Proctor Session (`ProctorSessionStatus`)
```mermaid
stateDiagram-v2
    [*] --> ACTIVE: "openSession() [upsert after valid proctorToken]"
    ACTIVE --> ENDED: "attempts.submit() sets ENDED"
    ACTIVE --> TERMINATED: "terminate() [calls submit() then updates TERMINATED]"
    ENDED --> TERMINATED: "terminate() step 2 (non-atomic — BIZ-029)"
    ENDED --> ACTIVE: "reinstateAttempt()"
    TERMINATED --> ACTIVE: "reinstateAttempt()"
```

---

## 2. Server-Authoritative Exam Timers & Paper Integrity

- **Answer Key Withholding:** `buildPaperDto()` strips `correctLabels`, `answerSpec`, and solutions, and **withholds all question text** until `beganAt != null`.
- **Single-Flight Paper Freezing:** `freezePaper()` shuffles questions/options deterministically via `seededShuffle()` and remaps option labels in `correctLabels`, `answerSpec`, and `solutionDetails.whyOthersIncorrect`. Papers are cached in memory (`TtlCache(10 min, 400)`), which is safe because frozen papers are immutable.
- **Autosave Locking:** `saveAnswers()` locks `Attempt FOR UPDATE`, validates `status === 'IN_PROGRESS'`, `beganAt != null`, and `now <= deadlineAt + gracePeriodSeconds`, then executes a single atomic `INSERT ... ON CONFLICT DO UPDATE` statement tracking `changeCount` and monotonic `GREATEST(timeSpentSec)`.
- **Practice `begin()` Clock Reset (`BIZ-029`):** Leaving a created attempt unbegun lets `begin()` reset `startedAt = now` and `deadlineAt = now + durationMinutes` (tournament attempts remain capped at `t.endsAt`). Questions cannot be read before `begin()`, so exploit value is low.
- **`startTournament()` Early `checkedInAt` (`BIZ-035`):** `checkedInAt` is written ([attempts.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/attempts/attempts.service.ts#L402)) before `create()`/`freezePaper()`, leaving `checkedInAt` populated if paper freezing fails.
- **Answer-Key Release Gate:** `keyRelease()` enforces `NEVER` / `ON_SUBMIT` / `AFTER_WINDOW` / `AFTER_FINAL`, mirrored in `mistakes()` and `syncPostSubmitInsights()` so wrong answers do not leak into the revision notebook before release.

---

## 3. Critical & High Proctoring Gaps

### 3.1 `preflight()` Missing Access Control & Early LiveKit Token (`BIZ-003` — P0)
In [proctoring.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/proctoring/proctoring.service.ts#L154-L169):
- For `tournamentSlug`, `preflight()` checks `registration.status === 'CONFIRMED'`.
- For `testId`, it **only** checks `if (!test) throw NotFoundException`. It omits `test.status === 'PUBLISHED'`, `this.attempts.practiceAccess(userId, test.id)`, and remaining `maxAttempts`.
- Worse, lines [240-246](file:///home/unknown/Desktop/projects/testwise/apps/api/src/proctoring/proctoring.service.ts#L240-L246) immediately mint a **4-hour LiveKit publish token** (`canPublish: true`) before any `Attempt` or `ProctorSession` exists.
- Any active user can enumerate/probe unpublished tests and obtain unauthorized LiveKit publish tokens.

### 3.2 Client-Trusted Checks, Concurrent `terminate()` & Non-Atomic Nonce (`BIZ-014` — P1)
- **Client-reported integrity JSON:** `rooted`, `emulator`, `usbDebugging`, `screenCaptured`, `externalDisplays`, `multiWindow`, `accessibilityServices`, `headphones`, `remoteApps`, and `faceCheck` are trusted as submitted unless `requireAttestation` is enabled. On `platform === 'web'`, attestation is bypassed completely.
- **Uncaught concurrent `terminate()` race:** In `ProctoringService.raise()`, `strictMode` ([proctoring.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/proctoring/proctoring.service.ts#L489)) catches errors from `terminate()`, but `autoSubmitRules` (line 505), `instantDisqualify` (line 359 catches inside `disqualify`), and `overPoints`/`critical` (line 526) do **not** catch `ConflictException('This attempt has already been submitted')` when two flags arrive simultaneously.
- **Non-atomic attestation nonce:** [attestation.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/proctoring/attestation.service.ts#L58-L63) calls `redis.getJson(key)` then `redis.del(key)` separately — two parallel requests with the same `challengeId` can both read the nonce before deletion.

### 3.3 Reinstated Attempt Re-Auto-Submit Bug (`BIZ-015` — P1)
- `ProctoringService.raise()` ([proctoring.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/proctoring/proctoring.service.ts#L498)) resets violation counts to after the latest `REINSTATE` action.
- **However**, `AttemptsService.logEvent()` ([attempts.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/attempts/attempts.service.ts#L533-L542)) counts **all** historical `APP_BACKGROUND` rows for the attempt. A reinstated student who backgrounds the app once immediately hits `n >= autoSubmitAfterBackgroundCount` and is re-auto-submitted.

### 3.4 Answer-Analysis Heap Blowup, 6h Blind Spot & Dedupe Race (`BIZ-016` — P1)
- `peersOf()` ([answer-analysis.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/proctoring/answer-analysis.service.ts#L119-L135)) caches up to 3 tournaments' entire finished attempts — **including full `paper` JSON** — in heap memory for 10 min, running O(N²) collusion checks per finisher.
- `sweep()` ([answer-analysis.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/proctoring/answer-analysis.service.ts#L70)) only inspects `submittedAt >= now - 6h`. Attempts missed during a longer outage are never analysed automatically.
- `report()` dedupes via `proctorFlag.findFirst` without a unique DB constraint or lock, allowing duplicate collusion flags when `sweep()` overlaps `analyseTournament()`.

### 3.5 Additional Medium Gaps (`BIZ-029`, `BIZ-030`)
- **`terminate()` non-atomic status (`BIZ-029`):** Calls `attempts.submit()` (which commits `proctorSession.status = 'ENDED'`) before updating `status = 'TERMINATED'` and logging `PROCTOR_TERMINATED`. A crash between them hides termination status/reason.
- **Attestation & Review Edge Cases (`BIZ-030`):**
  - Empty `attestationCertDigests` skips signing-cert digest verification ([attestation.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/proctoring/attestation.service.ts#L147)).
  - `attestedKey` check-then-create does not handle `P2002` concurrency races.
  - `extractNonce()` ([attestation.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/proctoring/attestation.service.ts#L239)) assumes the nonce sits in the trailing 34 bytes of the extension.
  - `reviewFlag()` updates `riskScore` based on `f.status` read outside the transaction — concurrent `DISMISSED`/`CONFIRMED` calls can double-decrement or double-increment `riskScore`.
- **LiveKit Design (Solid):** `studentToken` grants `canPublish: true, canSubscribe: false, canPublishData: false`; `adminToken` grants `canPublish: false, canSubscribe: true`. `ProctoringGateway` verifies `USER`/`ADMIN` JWT and `proctor.view` permission before joining socket rooms.
- **Offline Heartbeat Flagging:** `flagOfflineScheduled()` uses Redis key `proctor-offline:${id}:${lastSeenAt}` (one `CONNECTION_LOST` flag per gap). `ingestFlag()` properly rejects server/admin-only flag types (`ANSWER_COLLUSION`, `LOW_TRUST`, `ATTESTATION_FAILED`, `MULTIPLE_DEVICES`, `CONNECTION_LOST`, etc.) and caps uploads at 150 flags / 600 s and 12 snapshots / 60 s.
