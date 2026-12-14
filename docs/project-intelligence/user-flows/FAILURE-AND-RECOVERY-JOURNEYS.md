# Failure, Resilience & Recovery User Journeys

- **Title:** Network Failure, Offline Exam Buffering, Auth Token Recovery, Auto-Submit & Error Boundary Journeys
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (API retry/refresh, Boot Gate, ErrorBoundary, Exam local answer buffering, Autosave/Auto-Submit sweeper, Idempotency guards verified in source; Proctoring reinstatement & Scoring verified in Jest)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document maps every defensive failure and recovery path across mobile networking, session restoration, UI crash boundaries, exam taking, proctoring interruptions, purchase/checkout concurrency, and missing routes.

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/mobile/src/lib/api.ts` | 351 | 1–351 |
| `apps/mobile/src/lib/session.tsx` | 196 | 1–196 |
| `apps/mobile/src/app/_layout.tsx` | 222 | 1–222 |
| `apps/mobile/src/app/+not-found.tsx` | 12 | 1–12 |
| `apps/mobile/src/app/onboarding.tsx` | 591 | 141–245 |
| `apps/mobile/src/app/exam/check.tsx` | 344 | 162–339 |
| `apps/mobile/src/app/exam/[attemptId].tsx` | 849 | 378–633, 765–797 |
| `apps/api/src/common/all-exceptions.filter.ts` | 129 | 101–129 (1–100 verified prior) |
| `apps/api/src/attempts/attempts.service.ts` | 807 | 226–243, 388–588 |
| `apps/api/src/student.controller.ts` | 425 | 173–185 |
| `apps/api/src/store/store.service.ts` | 1721 | 1355–1408 |
| `apps/api/src/auth/auth.service.ts` | 372 | 120–145, 241–327 |
| `apps/api/src/proctoring/proctoring.controller.ts` | 280 | 55–61, 205–210 |

---

## 2. Failure & Recovery Matrix

| Failure Mode | Trigger / Cause | Client & Server Behavior | Recovery Outcome | Source |
|---|---|---|---|---|
| Transient Network / Overload (`429/502/503/504` / Timeout `20s`) | Flaky mobile data, server restart, rate limit | `api()` retries `GET` or `{ idempotent: true }` requests up to **2 times** using `Retry-After` (capped at `5s`) or `400 * 2^attempt + jitter`; React Query retries `ApiError.transient` `< 2` times | Transparent recovery; `ApiError('offline', 0)` if exhausted | `api.ts:165-186, 286-319`; `_layout.tsx:188` |
| Expired `15m` Access Token During Exam / Browse | `401 Unauthorized` response | Single-flight `refresh()` calls `POST /v1/auth/refresh` | If `ok`: replays original request transparently | `api.ts:256-284, 324-326` |
| Refresh Fails Due to Offline / `5xx` | Network drop at exact expiry moment | `refresh()` returns `'unavailable'` — **keeps `tw_session` tokens intact**; boot `Gate` shows `sessionUnavailable` screen with **Retry** & **Logout** | Student NEVER forced to log out mid-exam on transient drop | `api.ts:260-284, 330-334`; `session.tsx:74-78`; `_layout.tsx:77-101` |
| Refresh Rejected (`400/401/403`) | Revoked token / suspended account | `clearSession()` deletes `tw_session`, `onSignedOut()` clears query cache & `user` | Clean redirect to `(auth)/intro` | `api.ts:273, 327-329`; `session.tsx:89-93` |
| Server Maintenance or Old Native App | `app.status.maintenance` or `appVersion < minAppVersion` | `Gate` blocks UI with localized maintenance message + Retry or Force Update prompt | Restores automatically once maintenance clears (`reloadConfig`) | `_layout.tsx:111-135` |
| Render / Uncaught React Screen Crash | Runtime JS exception inside route | Root `ErrorBoundary` displays reassurance message ("Your saved answers are safe") + Retry button | Remounts route; local `storage` preserves answers/drafts | `_layout.tsx:143-159` |
| Offline During Live Exam | Signal drops while answering | Every selection/numeric entry saves immediately to `storage` (`answers:${attemptId}`); failed `flush()` sets yellow `offline` banner; `flush()` retries on nav & jittered intervals | Reconnects and batch-saves dirty questions; final `submit()` sends full `answersRef` map | `exam/[attemptId].tsx:379-400, 439-529, 486-498` |
| App Killed / Phone Battery Dies Mid-Exam | OS process death before `submit()` | Answers saved on server (`AttemptAnswer`) + locally (`answers:${attemptId}`) are merged on reopen (`paper.answers` + `storage`); server clock (`beganAt + duration`) continues | Reopening `/tests` or Home `ContinueCard` resumes open attempt until `deadlineAt + gracePeriodSeconds` | `exam/[attemptId].tsx:249-251, 379-386`; `attempts.service.ts:331-346` |
| Client Fails to Submit When Clock Hits 0 | Offline at `deadlineAt` or app killed | Backend `AttemptsService.onModuleInit()` runs `15s` distributed Redis-locked (`job:auto-submit`) `autoSubmitDue()` checking `deadlineAt < now - gracePeriodSeconds` | Server auto-grades saved `AttemptAnswer`s (`AUTO_SUBMITTED`) & sends `ATTEMPT_AUTO_SUBMITTED` notification | `attempts.service.ts:52-55, 572-588` |
| Concurrent / Duplicate `submit()` Requests | Clock auto-submit + manual submit + sweeper race | `submit()` locks `Attempt FOR UPDATE` inside `$transaction` + conditional `updateMany({ where: { id, status: 'IN_PROGRESS' } })` | First writer scores & awards XP once (`XpEvent` `skipDuplicates`); subsequent calls return saved attempt | `attempts.service.ts:517-570`; `engagement.services.ts:25-34` |
| App Background Violations | Student switches apps repeatedly | `POST /v1/attempts/:id/events` deduplicates via `(attemptId, clientSessionId, eventId/sequence)`; warns up to `autoSubmitAfterBackgroundCount`, then auto-submits | Redirects to `/result/[attemptId]` with localized notice | `exam/[attemptId].tsx:532-558`; `attempts.service.ts:494-511` |
| Proctoring Stream / Attestation Drop | Camera/mic/screen share stops or Play/App Attest fails | Blocking modal prompts `proctoring.resumeStream()` (`lines 615-633`); failed preflight attestation clears iOS key (`forgetAttestedKey`) and lets user retry (`check.tsx:214-216`); runtime re-attest via `POST /v1/proctor/attempts/:attemptId/reattest` | Admin can reinstate terminated/DQ attempts via `POST /v1/admin/proctor/attempts/:attemptId/reinstate` | `check.tsx:214-216`; `proctoring.controller.ts:55-60, 205-210` |
| Onboarding Crash / Offline Submit | App closes mid-onboarding | Draft JSON auto-saved in `onboarding-v1:${user.id}`; cleared ONLY after `await onboard()` succeeds | Resuming restores step, audience, exams, DOB, goal; server `FOR UPDATE` prevents double referral/streak | `onboarding.tsx:142-174, 236-241`; `auth.service.ts:256-259` |
| Duplicate Purchase / Payment Tap | Double-click or network retry on coin checkout | Client sends `idempotencyKey = newKey()`; backend enforces `singleFlight` + `pg_advisory_xact_lock` + `User FOR UPDATE` + `Order.idempotencyKey` uniqueness | Prevents double coin deduction | `series/[slug].tsx:210`; `store.service.ts:1380-1406` |
| Unknown Deep Link (e.g., Pet `/practice?...`) | Invalid/unimplemented route (`LRN-002`) | Expo Router renders `+not-found.tsx` with Back action redirecting to `/home`, `/onboarding`, or `/intro` | Safe escape hatch back to app workspace | `+not-found.tsx:7-12` |

---

## 3. Control Flow: Exam Disconnection & Server Fallback

```mermaid
flowchart TD
    Tap["Student Selects Option"] --> Local["Write local storage answers:{attemptId} + dirty Set"]
    Local --> Flush{"flush() PUT /v1/attempts/:id/answers"}
    Flush -->|"200 OK"| ClearDirty["Clear dirty Set & hide offline banner"]
    Flush -->|"409 (Already Submitted / Time Up)"| GoRes["Redirect -> /result/[attemptId]"]
    Flush -->|"Network / 5xx (after 2 retries)"| Banner["Show offline banner; keep dirty Set + storage"]
    Banner --> Later{"Next Sync Trigger"}
    Later -->|"Question Nav / Background / 10s Jitter Timer"| Flush
    Later -->|"Student Taps Submit with Network Back"| Submit["POST /v1/attempts/:id/submit (full answersRef)"]
    Later -->|"Student Remains Offline Past Deadline + Grace"| Sweeper["Server 15s Sweeper: autoSubmitDue() -> AUTO_SUBMITTED"]
    Sweeper --> Notif["ATTEMPT_AUTO_SUBMITTED Notification -> /result/[attemptId]"]
```

---

## 4. Edge Cases & Known Gaps

1. **`saveAnswers` Silent Drop During Final `submit()` (`student.controller.ts:176-181`):** `POST /v1/attempts/:id/submit` catches and ignores errors from `saveAnswers(body.answers)` before calling `submit()`, so if `deadlineAt + gracePeriodSeconds` already elapsed, the server grades previously persisted `AttemptAnswer` rows rather than failing the user's result view.
2. **Stale `PracticeSession` Has No Server Expiry Sweeper:** Unlike mock `Attempt`s, `PracticeSession` rows (`practice.service.ts`) have no background `autoSubmitDue()` worker and stay `IN_PROGRESS` until completed via `POST /v1/practice/sessions/:id/complete` (which is itself `BACKEND_ONLY` per `LRN-001`).
3. **Broken Pet Deep Link Landing (`LRN-002`):** `PetService` deep links (`/practice?...`) land on `+not-found.tsx`, whose back button sends the user back to `/home`, creating a dead-end loop if they keep tapping the same companion recommendation.
4. **Account Lockout Recovery (`auth.service.ts:123-134`):** Wait 15 minutes (`LOGIN_LOCK_SECONDS = 900`) or use Firebase Google/Phone OTP (if enabled and on native iOS/Android); no self-service password reset exists (`AuthForm.tsx:134`).

---

## 5. Related Documents

- [AUTHENTICATION.md](./AUTHENTICATION.md)
- [EXAM-JOURNEYS.md](./EXAM-JOURNEYS.md)
- [PRACTICE-JOURNEYS.md](./PRACTICE-JOURNEYS.md)
- [ATTEMPT-LIFECYCLE.md](../learning/ATTEMPT-LIFECYCLE.md)
