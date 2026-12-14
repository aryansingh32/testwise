# Onboarding User Journey

- **Title:** Student Onboarding, DPDP Age/Guardian Compliance, Study Preferences & Referral Attribution Journey
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Verification Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (Backend onboarding logic verified via `src/auth/onboarding.spec.ts` passing in Jest; Mobile multi-step flow `IMPLEMENTED_SOURCE_VERIFIED`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document traces the complete post-authentication student onboarding journey from first signed-in launch (including `/join?ref=` referral deep links and app-store/web sign-up) through profile finalization, DPDP age & guardian consent enforcement, referral attribution, welcome bonuses, and preference editing in Settings.

Every claim below was verified directly by reading backend controllers, NestJS services, shared Zod schemas, Prisma queries, and React Native / Expo Router screens.

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/mobile/src/app/index.tsx` | 9 | 1–9 |
| `apps/mobile/src/app/_layout.tsx` | 222 | 1–222 |
| `apps/mobile/src/app/join.tsx` | 45 | 1–45 |
| `apps/mobile/src/app/(auth)/intro.tsx` | 173 | 1–173 |
| `apps/mobile/src/app/(auth)/_layout.tsx` | 8 | 1–8 |
| `apps/mobile/src/app/onboarding.tsx` | 591 | 1–591 |
| `apps/mobile/src/lib/session.tsx` | 196 | 1–196 |
| `apps/api/src/auth/auth.controller.ts` | 76 | 1–76 |
| `apps/api/src/auth/auth.service.ts` | 372 | 1–372 |
| `apps/api/src/auth/user-mapper.ts` | 40 | 1–40 |
| `apps/api/src/catalog/catalog.controller.ts` | 858 | 1–858 |
| `packages/shared/src/schemas.ts` | 571 | 1–140 |

---

## 2. Actual Implementation Description

1. **Entry & Route Guard (`IMPLEMENTED_SOURCE_VERIFIED`, `Confidence: HIGH`):**
   - `Index` (`apps/mobile/src/app/index.tsx:4-9`) redirects signed-in users with `user.onboarded === false` (`user.onboardedAt == null` per `toMeDto`, `apps/api/src/auth/user-mapper.ts:34`) to `/onboarding`.
   - `SessionStack` (`apps/mobile/src/app/_layout.tsx:161-180`) uses Expo Router `<Stack.Protected>` guards: `onboarding` is accessible when `!!user`, while `(tabs)` and `STUDENT_ROUTES` are unlocked only when `!!user?.onboarded`. Back-swipe gestures are disabled (`gestureEnabled: false`, line `172`).
   - `Onboarding` (`apps/mobile/src/app/onboarding.tsx:182-183`) itself redirects `!user` to `/intro` and `user.onboarded && !showCelebration && !busy` to `/home`.

2. **Two-Step Active Wizard vs Unused Third Step (`IMPLEMENTED_SOURCE_VERIFIED`, `Confidence: HIGH`):**
   - Although `Step` union includes `'language' | 'audience' | 'details'` (`onboarding.tsx:22`) and JSX contains a `'language'` step branch (`lines 307-312`), the active step list is `STEPS = ['audience', 'details']` (`line 23`), starting at `'audience'` (`line 119`). Language selection (`EN` / `HI` chips) is rendered directly inside the `'audience'` step (`lines 317-320`) as well as on the `/intro` carousel (`intro.tsx:99-102`).

3. **Backend Persistence & Atomic Incentives (`IMPLEMENTED_AND_TEST_VERIFIED`, `Confidence: HIGH`):**
   - `MeController.onboard` (`PATCH /v1/me/onboarding`, `auth.controller.ts:67-70`) validates against `onboardingSchema` (`packages/shared/src/schemas.ts:52-69`) and executes `AuthService.onboard()` (`auth.service.ts:241-327`).
   - `AuthService.onboard()` executes a Prisma transaction locking both the referral graph (if `referralCode` is present) and the `User` row (`SELECT id FROM "User" WHERE id = ... FOR UPDATE`, line `256`), guaranteeing idempotency if `existing.onboardedAt` is already set (`line 259`).
   - Verified passing in `src/auth/onboarding.spec.ts` (`task-172`).

---

## 3. Detailed Functionality & Step-by-Step Journey

### Preconditions
- Student has authenticated via `/register`, `/login`, or `/phone`/Google (`user !== null` in `SessionProvider`, `session.tsx:35`) and has `user.onboarded === false`.
- Public config (`GET /v1/app/config`) has loaded `policy.age` (`_layout.tsx:95`, `onboarding.tsx:189`).

### End-to-End Steps

| Stage | Mobile UI / Action | Client Storage / State | Backend Route & Service | Database Writes |
|---|---|---|---|---|
| 0. Optional Invite Link | User opens `/join?ref=CODE` (`join.tsx:11-25`) | Saves sanitized `pending-referral` (`^[A-Z0-9]{2,20}$`) to `storage`; redirects `/register` or `/onboarding` | None | None |
| 1. Intro & Language | `/intro` 3-slide carousel (`intro.tsx:62-155`); `EN`/`HI` toggle updates i18n | `SessionProvider.setLanguage()` (`session.tsx:166-184`) updates local language before auth | On `register()`, if intro language differs from server default (`EN`), calls `PATCH /v1/me/preferences` (`session.tsx:143-151`) | `User.language` if patched |
| 2. Draft Restore | `Onboarding` mounts (`onboarding.tsx:142-180`) | Reads `onboarding-v1:${user.id}` JSON draft and `pending-referral`; waits until `loadedDraftKey === draftKey` (`line 184`) | `GET /v1/catalog/exams` (`auth: false`, line `139`) loads active exams | None |
| 3. Step 1: Audience & Language | Toggle `EN`/`HI` chips (`lines 317-320`); choose `SCHOOL` or `EXAM` (`lines 321-324`). Selecting `SCHOOL` clears `examIds`; choosing `EXAM` clears `examIds` and `classLevel` | Persists draft on every change to `storage` (`lines 168-174`) | If language changed while signed in, `setLanguage()` calls `PATCH /v1/me/preferences` (`session.tsx:174`) | `User.language` |
| 4. Step 2: Stream Details | If `SCHOOL`: pick Class `6`–`12` (required for `canNext`, line `202`), optional `board` (`CBSE`, `ICSE`, `State Board`, `Other`), optional `SCHOOL` category exams.<br>If `EXAM`: pick 0..N `COMPETITIVE` exams (`lines 356-380`, skipping exams allowed) | Draft persisted locally | Client filters `(exams.data ?? [])` by `category === 'SCHOOL'` or `'COMPETITIVE'` (`line 187`) | None |
| 5. Step 2: DOB, DPDP Consent, Goal & Referral | DOB card shown if `policy.age.ageVerificationEnabled` (`dobRequired`), draft had DOB, or user taps `dobOptionalToggle` (`lines 386-427`). If `age < adultAge` and `minorRequiresGuardianConsent`, requires `guardianConsent` checkbox (`lines 196, 205, 404-419`). Optional expanders for Target Year (`CURRENT_YEAR..+3`), Daily Goal (`10 | 25 | 50`), and Referral Code (`lines 430-494`) | Validates `YYYY-MM-DD` via `parseDobInfo()` (`lines 28-41`, age 5..100, not future) | Validation mirrored on server via `onboardingSchema` + `parseDateOfBirth()` | None |
| 6. Submit Onboarding | Tap `onboarding.finish` (`line 505`) -> `SessionProvider.onboard()` (`session.tsx:162-165`) | Shows `busy`; on success deletes `onboarding-v1:${user.id}` & `pending-referral` (`lines 236-237`), invalidates all React Query caches (`session.tsx:164`), opens Celebration Modal (`line 238`) | `PATCH /v1/me/onboarding` -> `AuthService.onboard()` (`auth.service.ts:241-327`) | Updates `User` (`audience`, `classLevel`, `board`, `targetYear`, `dailyGoalQuestions`, `dateOfBirth`, `guardianConsent`, `language`, `onboardedAt`, `streakDays: 1`, `lastActiveOn`), replaces `UserExam`, links `referredById`, grants `WalletTxn` bonuses |
| 7. Welcome Celebration -> Home | Modal renders wallet & first-practice cards (`lines 512-549`); tap `onboarding.startLearning` -> `router.replace('/home')` | `SessionStack` unlocks `(tabs)` & `STUDENT_ROUTES`; `PushBridge` starts listeners (`_layout.tsx:52`) | Next render of `Home` fetches `/v1/home`, `SessionProvider` triggers `registerForPush(false)` (`session.tsx:55`) | Push token saved via `POST /v1/me/devices` if permission granted |

---

## 4. Data Flow & Control Flow

```mermaid
sequenceDiagram
    participant U as Student App (onboarding.tsx)
    participant S as Local Storage
    participant API as PATCH /v1/me/onboarding
    participant PG as PostgreSQL (Tx)
    participant W as WalletService

    U->>S: Load draft "onboarding-v1:{userId}" & "pending-referral"
    U->>API: GET /v1/catalog/exams (public)
    API-->>U: Active ExamDto[]
    Note over U: Step 1 audience + language; Step 2 details + DOB + goal + referral
    U->>API: PATCH /v1/me/onboarding (OnboardingInput)
    API->>API: Validate policy.age.ageVerificationEnabled, DOB (5..100), guardianConsent
    API->>PG: Verify all examIds are active Exam rows
    PG->>PG: lockReferralGraph() if referralCode, SELECT User FOR UPDATE
    alt existing.onboardedAt != null
        PG-->>API: Return existing user unchanged (idempotent)
    else First-time onboarding
        PG->>PG: Delete & recreate UserExam rows
        opt referralCode valid & not self & !referredById & no cycle
            PG->>W: grantAutomatic(userId, signupBonusCoins, ref-onboard-student:{uid})
            PG->>W: grantAutomatic(referrerId, referrerSignupBonusCoins, ref-onboard-referrer:{ref}:{uid})
        end
        opt wallet.settings newcomerBonusCoins > 0
            PG->>W: grantAutomatic(userId, newcomerBonusCoins, newcomer-welcome:{uid})
        end
        PG->>PG: Update User (onboardedAt=now, streakDays=1, lastActiveOn=IST today)
    end
    API-->>U: MeDto (onboarded: true)
    U->>S: Remove draft & pending-referral
    U->>U: Show celebration modal -> router.replace('/home')
```

---

## 5. Dependencies & Configuration

### Runtime Configuration Keys (`GET /v1/app/config`)
- `policy.age`: `adultAge` (default fallback `18` in `onboarding.tsx:190` and `user-mapper.ts:14`), `ageVerificationEnabled` (`boolean`), `minorRequiresGuardianConsent` (`boolean`).
- `referral.settings`: `enabled`, `signupBonusCoins`, `referrerSignupBonusCoins` (`auth.service.ts:275-290`).
- `wallet.settings`: `enabled`, `automaticCoinGrantsEnabled`, `newcomerBonusCoins` (`auth.service.ts:296-303`).

### Post-Onboarding Preference Updates (`PATCH /v1/me/preferences`)
- Implemented in `AuthService.updatePreferences()` (`auth.service.ts:329-371`) with `preferencesSchema` (`schemas.ts:71-78`).
- Can update `language`, `displayName`, `dailyGoalQuestions`, `targetYear`, and initially null `dateOfBirth` / `guardianConsent`.
- **Immutability guard (`auth.service.ts:350-352`):** If `existing.dateOfBirth` is already set and the request passes a different `dateOfBirth`, the server throws `403 ForbiddenException` (`"Date of birth is already set; contact support to update"`).

---

## 6. Edge Cases & Failure Handling

1. **Duplicate Referral Prevention (`auth.service.ts:71-114, 267-293`):**
   - If the user entered a referral code during email/password registration (`register()`), `user.referredById` is already persisted and signup coins were credited under `ref-welcome:${user.id}`. During `onboard()`, `!currentUser?.referredById` (`line 270`) skips referral re-linking, though it still checks for newcomer bonus with its own idempotency key `newcomer-welcome:${user.id}`.
   - If `referralCode` matches the user's own code (`currentUser?.referralCode === refCode`), another invalid code, or creates a referral loop (`assertNoReferralCycle` in `line 273`), it is silently ignored or rejected by cycle check without corrupting the graph.
2. **Double-Tap / Retried Submission (`auth.service.ts:256-259`, `onboarding.tsx:216`):**
   - Client checks `if (busy || !canNext) return;`. Backend acquires `FOR UPDATE` row lock on `User` and returns immediately if `existing.onboardedAt` is non-null, preventing resetting `streakDays` back to `1` or re-running referral logic.
3. **DOB Boundary Discrepancy Between Client and Server (`onboarding.tsx:35-40` vs `user-mapper.ts:5-11`):**
   - `parseDateOfBirth` on the backend (`auth.service.ts:224-232`) computes age using `ageOn(dob)` in IST (`UTC+5:30`), rejecting `< 5` or `> 100` years old. `parseDobInfo()` on mobile (`onboarding.tsx:35-40`) uses the device's local timezone `new Date().getFullYear() / getMonth() / getDate()`, which can differ by 1 day near midnight UTC/non-IST timezones on an 18th birthday boundary.
4. **Offline / Network Drop During Final Submit (`onboarding.tsx:239-241`):**
   - Draft remains saved in `onboarding-v1:${user.id}` because `storage.remove(draftKey)` only executes after `await onboard(...)` resolves. User receives `common.offline` or server error message inline and can retry without losing selections.
5. **Streak Side Effect (`auth.service.ts:319-320`, `LRN-009`):**
   - Completing onboarding unconditionally sets `streakDays: 1` and `lastActiveOn: IST today` in DB, matching initial `register()` -> `touchStreak()` behavior for Day 1.

---

## 7. Known Limitations

- **`LRN-009` (`IMPLEMENTED_SOURCE_VERIFIED`):** Email-registration/onboarding referrals work, but `onboardingSchema` restricts `audience`, `examIds` cannot be edited from `PATCH /v1/me/preferences` (`preferencesSchema` omits `examIds`, `audience`, `classLevel`, `board` — wait: mobile Settings can change display/goal/language/DOB/targetYear, while exam/stream switching in Settings would need separate inspection of `settings.tsx`). *(Correction: only verified `preferencesSchema` directly here; see `SETTINGS` documentation or inspect `settings.tsx` before claiming exam updates.)*
- Client vs server timezone difference for DOB age check (`parseDobInfo` device TZ vs `ageOn` IST).
- Unused `step === 'language'` branch in `onboarding.tsx:307-312` (`STEPS` starts directly at `'audience'`).

---

## 8. Related Documents

- [USER-JOURNEY-OVERVIEW.md](./USER-JOURNEY-OVERVIEW.md)
- [AUTHENTICATION.md](./AUTHENTICATION.md)
- [XP-STREAKS-AND-ACHIEVEMENTS.md](../learning/XP-STREAKS-AND-ACHIEVEMENTS.md)
- [FAILURE-AND-RECOVERY-JOURNEYS.md](./FAILURE-AND-RECOVERY-JOURNEYS.md)
