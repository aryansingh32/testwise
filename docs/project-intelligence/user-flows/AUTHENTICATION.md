# Authentication & Session Lifecycle User Journey

- **Title:** Student Authentication, Firebase Federation, Token Rotation & Session Recovery Journey
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Verification Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (`src/auth/firebase-auth.spec.ts`, `src/auth/login-hardening.spec.ts`, `src/auth/onboarding.spec.ts` verified passing in Jest; mobile Auth UI `IMPLEMENTED_SOURCE_VERIFIED`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document covers every student sign-up, login, token refresh, logout, lockout, Firebase account-linking, and session-recovery execution path across `apps/mobile` and `apps/api/src/auth/`.

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/api/src/auth/auth.controller.ts` | 76 | 1–76 |
| `apps/api/src/auth/auth.service.ts` | 372 | 1–372 |
| `apps/api/src/auth/firebase-verifier.ts` | 67 | 1–67 |
| `apps/api/src/auth/user-mapper.ts` | 40 | 1–40 |
| `apps/mobile/src/components/AuthForm.tsx` | 183 | 1–183 |
| `apps/mobile/src/app/(auth)/intro.tsx` | 173 | 1–173 |
| `apps/mobile/src/app/(auth)/login.tsx` | 5 | 1–5 |
| `apps/mobile/src/app/(auth)/register.tsx` | 5 | 1–5 |
| `apps/mobile/src/app/(auth)/phone.tsx` | 92 | 1–92 |
| `apps/mobile/src/app/(auth)/_layout.tsx` | 8 | 1–8 |
| `apps/mobile/src/lib/firebaseAuth.ts` | 69 | 1–69 |
| `apps/mobile/src/lib/session.tsx` | 196 | 1–196 |
| `apps/mobile/src/lib/api.ts` | 351 | 1–351 |
| `apps/mobile/src/app/_layout.tsx` | 222 | 1–222 |
| `packages/shared/src/schemas.ts` | 571 | 1–140 |

---

## 2. Actual Implementation Description

Testwise implements dual-path student authentication controlled dynamically by the `auth.methods` app configuration (`emailPassword`, `google`, `phoneOtp`), backed by NestJS JWT access + rotating refresh tokens:

1. **Email & Password (`IMPLEMENTED_AND_TEST_VERIFIED`, `Confidence: HIGH`):**
   - `POST /v1/auth/register` (`5 req/60s` IP throttle) and `POST /v1/auth/login` (`10 req/60s` IP throttle).
   - Uses `bcrypt` (`cost = 12`, `auth.service.ts:82`) with `MAX_PASSWORD_BYTES = 72` UTF-8 enforcement (`packages/shared/src/schemas.ts:26-32`) so passwords longer than bcrypt's 72-byte limit are explicitly rejected rather than silently truncated.
   - Login hardens against timing side-channels (`DUMMY_HASH`, line `32, 129`) and distributed credential stuffing (`login-fail:{email}` Redis counter: 10 failed attempts -> 900s lockout returning `429 Too Many Requests`, lines `123-134`; verified in `login-hardening.spec.ts`).

2. **Firebase Social / Phone OTP (`IMPLEMENTED_AND_TEST_VERIFIED`, `Confidence: HIGH`):**
   - `POST /v1/auth/firebase` (`10 req/60s` IP throttle) accepts a client Firebase ID token (`100..4000` chars, `auth.controller.ts:52`), verifies it against Google's public keys via `FirebaseVerifier.verify()` (`firebase-verifier.ts:50-66`), and accepts only `google.com` or `phone` sign-in providers (`auth.service.ts:157-159`).
   - Account linking matches `firebaseUid`, then verified `email` (`f.email && f.emailVerified === true`), then `phone`, preventing account takeover via unverified email claims (`firebase-auth.spec.ts`).
   - On `Platform.OS === 'web'`, Google and Phone OTP buttons and `/phone` screen are disabled (`AuthForm.tsx:19`, `phone.tsx:60`, `firebaseAuth.ts:15`).

3. **Token Lifecycle & Resilient Refresh (`IMPLEMENTED_SOURCE_VERIFIED`, `Confidence: HIGH`):**
   - `POST /v1/auth/refresh` rotates the refresh token (`TokensService.rotate('USER', refreshToken)`, `auth.service.ts:140`) and checks `status === 'ACTIVE'` and `deletedAt == null`.
   - Mobile `api.ts` (`lines 256-335`) ensures transient refresh failures (timeout / network / `5xx`) return `'unavailable'` instead of signing out the student, surfacing a non-destructive `sessionUnavailable` recovery screen (`_layout.tsx:77-101`).

---

## 3. Detailed Functionality

### 3.1 App Boot & Auth Gate (`_layout.tsx`, `session.tsx`)
1. `RootLayout` renders `SessionProvider` -> `Gate` -> `SessionStack`.
2. `SessionProvider` startup (`session.tsx:88-99`):
   - Registers `setSignedOutHandler` (`line 89`: clears React Query cache `qc.clear()`, nulls `user` and `sessionUnavailable`).
   - Calls `reloadConfig()` (`GET /v1/app/config`, `auth: false`).
   - Calls `loadTokens()` from persistent storage (`tw_session` key, `api.ts:207-220`). Corrupt JSON triggers immediate deletion of `tw_session`.
   - If tokens exist, calls `restoreUser()` (`GET /v1/me`), which updates `user`, syncs `language`, and triggers `registerForPush(false)` if `user.onboarded` (`session.tsx:51-56`).
3. If `GET /v1/me` fails:
   - If `api()` refreshed and hit `400/401/403`, `clearSession()` removed `tw_session` -> `loadTokens()` returns `null` -> `sessionUnavailable = false` -> user lands in `(auth)/intro`.
   - If failure was network/`5xx`, `loadTokens()` is still non-null -> `sessionUnavailable = true` -> `Gate` shows `common.sessionUnavailable` with **Retry** (`retrySession`) and **Log out** buttons (`_layout.tsx:77-101`).
4. Once `user` is non-null:
   - `(auth)/_layout.tsx:5-6` redirects out of auth routes to `/onboarding` or `/home`.
   - `SessionStack` (`_layout.tsx:168-177`) opens `onboarding` (`!!user`) and `(tabs)` + `STUDENT_ROUTES` (`!!user?.onboarded`).

### 3.2 Registration Flow (`AuthForm.tsx`, `AuthService.register`)
1. Client validates `registerSchema` (`displayName` 2..60 chars, normalized lowercase `email`, `password` >= 8 chars and <= 72 UTF-8 bytes, optional `referralCode`), pre-populating `pending-referral` from `storage` if present (`AuthForm.tsx:31-42`).
2. `POST /v1/auth/register`:
   - `requireMethod('emailPassword')` checks `config['auth.methods'].emailPassword` (`403` if disabled).
   - Rejects duplicate email (`409 ConflictException`).
   - Resolves optional `referredById` by uppercase `referralCode` lookup (`auth.service.ts:72-75`).
   - Generates unique 8-char `referralCode` prefixed `TW` (`generateReferralCode`, lines `47-52`).
   - Creates `User` (`authProvider: 'PASSWORD'`, `passwordHash` bcrypt cost 12).
   - Grants `signupBonusCoins` to new user (`ref-welcome:${user.id}`) and `referrerSignupBonusCoins` to referrer (`ref-friend:${referredById}:${user.id}`) if `referral.settings.enabled` (`lines 90-114`).
   - Logs audit event `user.register` and calls `session(user)` (issues tokens + `touchStreak(user.id)` -> `ToMeDto`).
3. Mobile `SessionProvider.register()` (`session.tsx:138-153`):
   - Saves tokens and applies user.
   - If user changed language to `'HI'` on `/intro` before registering, immediately sends `PATCH /v1/me/preferences` with `{ language }`; if that patch fails, keeps `'HI'` locally so `onboarding` persists it.

### 3.3 Login Flow (`AuthForm.tsx`, `AuthService.login`)
1. Client validates `loginSchema` (`email`, `password.min(1).max(128)`).
2. `POST /v1/auth/login` (`HttpCode(200)`):
   - Checks `requireMethod('emailPassword')`.
   - Checks Redis `login-fail:${email}` >= `10`; if exceeded -> `429 Too Many Requests` (`"Too many failed sign-in attempts. Try again in 15 minutes."`, `auth.service.ts:124-126`).
   - Fetches user and runs `bcrypt.compare(input.password, user?.passwordHash ?? await DUMMY_HASH)` (`line 129`) to prevent email-enumeration timing leaks.
   - On mismatch or missing hash: increments `login-fail:${email}` (TTL `900s`) and throws `401 UnauthorizedException`.
   - On success: resets counter (`line 134`), verifies `user.status === 'ACTIVE' && !user.deletedAt` (`403 ForbiddenException` if suspended), issues tokens + `touchStreak`, logs in.
3. **"Forgot password" behavior (`AuthForm.tsx:134`):**
   - **No self-service password reset endpoint exists (`NOT_IMPLEMENTED` / support fallback).** Pressing `auth.forgot` opens `mailto:${support.contact.email}?subject=Testwise%20sign-in%20help`.

### 3.4 Google & Phone OTP Sign-In (`firebaseAuth.ts`, `phone.tsx`, `AuthService.firebase`)
- **Mobile Runtime Check:** Both Google (`googleIdToken()`) and Phone (`sendPhoneCode()` / `confirmPhoneCode()`) require native modules `@react-native-firebase/auth` (plus `@react-native-google-signin/google-signin` and `extra.googleWebClientId` for Google). In Expo Go (`FirebaseUnavailable`) or Web (`Platform.OS === 'web'`), mobile surfaces an unavailable notice without crashing.
- **Phone OTP UI (`phone.tsx:24-82`):** Normalizes local numbers without `+` to `+91...` (`line 26`), validates `^\+\d{10,15}$`, calls `signInWithPhoneNumber`, then confirms 6-digit SMS code to obtain Firebase ID token and calls `POST /v1/auth/firebase`.
- **Server Resolution (`auth.service.ts:155-186`):**
  1. Verifies Firebase ID token (`FirebaseVerifier`).
  2. Checks `auth.methods.google` (`google.com`) or `auth.methods.phoneOtp` (`phone`); rejects other providers (`403`).
  3. Lookup precedence: `firebaseUid` -> `email` (ONLY if `emailVerified === true`) -> `phone`.
  4. If found: verifies active & not deleted, prevents stealing another `firebaseUid` (`409`), links `firebaseUid` (and phone if empty) with audit `user.firebase_link`.
  5. If not found: creates `User` (`authProvider: 'GOOGLE' | 'PHONE'`, fallback name `Student ${phone.slice(-4)}` or `'Student'`), generates `TW...` referral code, logs `user.register`, and issues session.

### 3.5 Daily Streak Side Effect on Session / `/v1/me` (`auth.service.ts:188-222`)
- `session()` (login, register, refresh, firebase) AND `GET /v1/me` both invoke `touchStreak(userId)`.
- An in-memory per-replica `streakDone` `Map<string, string>` (cleared at `200_000` entries) caches `userId -> istDateKey()` to avoid redundant DB updates within the same day on that process.
- Cache miss invokes `applyStreak(userId)`:
  - Awards `gamification.xp.perDailyLogin` XP idempotently (`source: 'login'`, `refId: istDateKey()`).
  - Shifts `lastActiveOn` to IST midnight (`YYYY-MM-DDT00:00:00.000Z`); increments `streakDays + 1` if `lastActiveOn` equals yesterday IST, otherwise resets `streakDays` to `1`.

### 3.6 Logout Flow (`session.tsx:154-161`, `api.ts:227-234`, `auth.service.ts:146-148`)
- Calls `unregisterPush()` (`POST /v1/me/devices/unregister`) and `firebaseSignOut()` via `Promise.allSettled` so offline devices never trap the user.
- `clearSession()` clears `tw_session` and fires best-effort `POST /v1/auth/logout` with `{ refreshToken }` (`TokensService.revoke`), then resets `user`, `sessionUnavailable`, and React Query cache.

---

## 4. Control Flow Diagram

```mermaid
sequenceDiagram
    participant App as Mobile Client (api.ts + session.tsx)
    participant FB as Firebase Auth (Native Only)
    participant API as AuthController (/v1/auth/*)
    participant Redis as Redis (login-fail)
    participant DB as PostgreSQL

    alt Email/Password Login
        App->>API: POST /v1/auth/login (email, password)
        API->>Redis: counter("login-fail:" + email)
        alt counter >= 10
            API-->>App: 429 Too Many Requests
        else
            API->>DB: Find User by email
            API->>API: bcrypt.compare(password, hash || DUMMY_HASH)
            alt Invalid credentials
                API->>Redis: incr("login-fail:" + email, 900s)
                API-->>App: 401 Unauthorized
            else Valid & ACTIVE
                API->>Redis: resetCounter
                API->>DB: TokensService.issue() + touchStreak()
                API-->>App: 200 AuthResponse (accessToken, refreshToken, user)
            end
        end
    else Google / Phone Sign-In (Android/iOS native)
        App->>FB: GoogleSignin / signInWithPhoneNumber -> ID Token
        FB-->>App: Firebase idToken
        App->>API: POST /v1/auth/firebase (idToken)
        API->>API: FirebaseVerifier.verify(idToken)
        API->>DB: Find by firebaseUid -> verified email -> phone (or create)
        API-->>App: 200 AuthResponse
    end

    Note over App,API: Transparent Token Refresh on 401
    App->>API: Any authed request -> 401 Unauthorized
    App->>API: POST /v1/auth/refresh (single-flight)
    alt 400 / 401 / 403
        App->>App: clearSession() & onSignedOut() -> redirect /intro
    else Network error or 5xx
        App-->>App: Keep tw_session & show offline error (no forced sign-out)
    end
```

---

## 5. Configuration & Error Handling Matrix

| Condition | HTTP / App Behavior | Source |
|---|---|---|
| Method disabled in `auth.methods` | `403 ForbiddenException` (`"This sign-in method is currently disabled"`), hidden in UI | `auth.service.ts:54-57`, `AuthForm.tsx:18-19` |
| Duplicate email on register | `409 ConflictException` (`"An account with this email already exists"`) | `auth.service.ts:69` |
| Wrong password / missing email | `401 UnauthorizedException`, increments Redis `login-fail:{email}` | `auth.service.ts:130-133` |
| >=10 failed logins in 15 min | `429 HttpStatus.TOO_MANY_REQUESTS` | `auth.service.ts:124-126` |
| Suspended or deleted user | `403 Forbidden` (login/firebase) or `401` (refresh) | `auth.service.ts:135, 142, 165` |
| Missing `FIREBASE_PROJECT_ID` on API | `503 ServiceUnavailableException` | `firebase-verifier.ts:42` |
| Invalid/expired Firebase token | `401 UnauthorizedException` | `firebase-verifier.ts:64` |
| Password > 72 UTF-8 bytes | `400 Bad Request` via Zod validation (`utf8ByteLength`) | `schemas.ts:27-32` |
| App offline on API call | Client retries `GET` or `idempotent: true` up to `2` times (`20s` timeout each), then throws `ApiError('offline', 0)` | `api.ts:170-186, 291-318` |

---

## 6. Known Limitations & Gaps

1. **No Self-Service Password Reset / Email Verification Flow (`NOT_IMPLEMENTED`):** `AuthForm` only exposes a `mailto:` support link for forgotten passwords (`AuthForm.tsx:134`). There are no `/v1/auth/forgot-password` or `/v1/auth/reset-password` endpoints.
2. **Web Social / OTP Sign-In Disabled (`IMPLEMENTED_BUT_DISABLED` on Web):** `AuthForm.tsx:19` and `phone.tsx:60` explicitly suppress Google Sign-In and Phone OTP when `Platform.OS === 'web'`.
3. **Mock Tests & Practice Sessions Do Not Call `touchStreak()`:** Only `session()` (login/register/refresh/firebase) and `GET /v1/me` call `AuthService.touchStreak()` (`auth.service.ts:61, 189`); completing a mock test (`attempts.service.ts`) or practice session (`practice.service.ts`) does not update `User.streakDays` / `lastActiveOn` if the student was already signed in before IST midnight (see `LRN-005`).
4. **In-Memory `streakDone` Cache (`auth.service.ts:195-204`):** Stored per API replica, capped at 200,000 entries (clearing entirely on overflow); DB idempotency (`lastActiveOn === today` and unique XP key) still keeps data consistent across replicas, though replicas may perform one extra DB check per user per day.

---

## 7. Related Documents

- [USER-JOURNEY-OVERVIEW.md](./USER-JOURNEY-OVERVIEW.md)
- [ONBOARDING.md](./ONBOARDING.md)
- [FAILURE-AND-RECOVERY-JOURNEYS.md](./FAILURE-AND-RECOVERY-JOURNEYS.md)
- [XP-STREAKS-AND-ACHIEVEMENTS.md](../learning/XP-STREAKS-AND-ACHIEVEMENTS.md)
