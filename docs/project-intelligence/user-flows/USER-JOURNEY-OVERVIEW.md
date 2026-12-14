# Student User Journey Overview

- **Title:** End-to-End Student User Journeys, Navigation Graph & Implementation Coverage Matrix
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (Core mobile navigation, Auth, Onboarding, Store, Exam, Results, Support, Settings, Notifications verified in source; `PracticeModule`, `Catalog` syllabus, and `StudentAiController` are `BACKEND_ONLY`; Roadmaps and Achievements are `NOT_IMPLEMENTED`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This overview synthesizes the complete student-facing navigation topology, entry gates, tab workspaces, deep links, learning/assessment workflows, and support/recovery loops in `apps/mobile` and their backing `apps/api` endpoints.

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/mobile/src/app/_layout.tsx` | 222 | 1–222 |
| `apps/mobile/src/app/index.tsx` | 9 | 1–9 |
| `apps/mobile/src/app/join.tsx` | 45 | 1–45 |
| `apps/mobile/src/lib/routes.ts` | 2 | 1–2 |
| `apps/mobile/src/lib/links.ts` | 9 | 1–9 |
| `apps/mobile/src/lib/session.tsx` | 196 | 1–196 |
| `apps/mobile/src/lib/api.ts` | 351 | 1–351 |
| `apps/mobile/src/app/(auth)/intro.tsx` | 173 | 1–173 |
| `apps/mobile/src/app/(auth)/_layout.tsx` | 8 | 1–8 |
| `apps/mobile/src/app/onboarding.tsx` | 591 | 1–591 |
| `apps/mobile/src/app/(tabs)/_layout.tsx` | 58 | 1–58 |
| `apps/mobile/src/app/(tabs)/home.tsx` | 952 | 1–952 |
| `apps/mobile/src/app/(tabs)/arena.tsx` | 228 | 1–228 |
| `apps/mobile/src/app/(tabs)/tests.tsx` | 185 | 1–185 |
| `apps/mobile/src/app/(tabs)/store.tsx` | 912 | 1–912 |
| `apps/mobile/src/app/(tabs)/profile.tsx` | 178 | 1–178 |
| `apps/api/src/practice/practice.controller.ts` | 204 | 1–204 |
| `apps/api/src/ai/ai.controller.ts` | 447 | 1–447 |

---

## 2. Actual Implementation Description

1. **Root Route Protection & Boot Gates (`_layout.tsx:67-180`, `routes.ts:1-2`):**
   - App launch loads `/v1/app/config` (`auth: false`) and restores saved `tw_session` tokens via `GET /v1/me`.
   - `Gate` (`_layout.tsx:67-137`) intercepts boot for: `sessionUnavailable` recovery screen (`lines 77-101`), offline config retry (`lines 103-109`), admin maintenance mode (`lines 111-125`), and native forced update (`versionLess(appVersion, minAppVersion)`, `lines 127-134`).
   - `SessionStack` (`_layout.tsx:161-180`) uses `<Stack.Protected>` to isolate unauthenticated `(auth)` routes, signed-in `onboarding`, and onboarded `(tabs)` + the **27 whitelisted `STUDENT_ROUTES`** (`routes.ts:2`).

2. **5-Tab Primary Workspace (`(tabs)/_layout.tsx:44-56`):**
   - `home` (`/home`): Dynamic CMS Home dashboard (`GET /v1/home`).
   - `arena` (`/arena`): Tournaments (`tournaments`), 1v1 Duels (`duels`), Coin Duels (`coin`), Leagues (`leagues`). Hidden when both `tournaments === false` and `duels === false`.
   - `tests` (`/tests`): Enrolled Tournaments, Enrolled Test Series (`GET /v1/me/series`), and Attempt History (`GET /v1/me/attempts`).
   - `store` (`/store`): Test Series Marketplace & Catalog (`GET /v1/store/marketplace`, `GET /v1/store/browse`). Hidden when `features.flags.store === false`.
   - `profile` (`/profile`): Streak/XP/Tests stats, target exams, Analytics, Wallet, Referrals, Orders, Language/Settings/Notifications/Privacy, Support, Logout.

3. **Crucial Discovery — Missing UI Routes (`LRN-001`, `LRN-002`, `LRN-003`, `LRN-004`):**
   - **No Practice Center UI:** `STUDENT_ROUTES` has no `/practice` route and `apps/mobile/src/` makes zero calls to `/v1/practice/*` (`LRN-001`). Home's `practice` tile (`home.tsx:426, 534`) routes to `/store` (`TestSeries` tests), while `PetService.getContext()` (`pet.service.ts:2731-2830`) constructs `/practice?...` deep links that resolve to `+not-found.tsx` (`LRN-002`).
   - **No Roadmap UI or API:** Neither a `Roadmap` backend module nor mobile roadmap screen exists (`LRN-003`).
   - **No Student AI Tutor UI:** `/v1/student/ai/explain/:questionId`, `hint/:questionId`, and `page-guide` are `BACKEND_ONLY` (`LRN-004`).

---

## 3. Master Journey Topology (Mermaid Flowchart)

```mermaid
flowchart TD
    Start["App Launch (_layout.tsx)"] --> Gate{"Boot Gate Checks"}
    Gate -->|"sessionUnavailable (network/5xx)"| Recover["Recovery Screen (Retry / Logout)"]
    Gate -->|"configError & !config"| Offline["Offline Retry Screen"]
    Gate -->|"app.status.maintenance"| Maint["Maintenance Screen"]
    Gate -->|"Native version < minAppVersion"| Update["Force Update Screen"]
    Gate -->|"Ready"| AuthCheck{"Authenticated User?"}

    AuthCheck -->|"No"| Intro["(auth)/intro Carousel"]
    Join["Deep Link /join?ref=CODE"] -->|"unauth"| Reg["(auth)/register"]
    Join -->|"auth & !onboarded"| Onboard
    Join -->|"auth & onboarded"| WalletRef["/wallet/referral"]
    Intro --> Login["(auth)/login"]
    Intro --> Reg
    Login --> Phone["(auth)/phone (Native OTP)"]
    Reg --> Onboard

    AuthCheck -->|"Yes & !onboarded"| Onboard["/onboarding (Audience, Class/Exams, DOB, DPDP, Goal, Referral)"]
    Onboard -->|"Celebration Modal"| Home

    AuthCheck -->|"Yes & onboarded"| Tabs["(tabs) Workspace"]
    Tabs --> Home["(tabs)/home"]
    Tabs --> Arena["(tabs)/arena"]
    Tabs --> Tests["(tabs)/tests"]
    Tabs --> Store["(tabs)/store"]
    Tabs --> Profile["(tabs)/profile"]

    Home -->|"Continue / Tests"| Series["/series/[slug]"]
    Home -->|"Practice Quick Action / CTA"| Store
    Home -->|"Tournaments"| Tourn["/tournament/[slug]"]
    Home -->|"Mistakes Tile"| Mistakes["/mistakes"]
    Home -->|"Bell Icon"| Notifs["/notifications"]
    Store --> Series
    Tests --> Series
    Tests --> Tourn
    Tests -->|"Attempt History Row"| Result["/result/[attemptId]"]

    Series -->|"Start / Resume Test"| ProctorGate{"Proctoring Enabled?"}
    Tourn -->|"Start Live Test"| ProctorGate
    ProctorGate -->|"Yes"| Check["/exam/check (Preflight)"] --> Player["/exam/[attemptId]"]
    ProctorGate -->|"No"| Player
    Player -->|"Submit / Auto-Submit"| Result
    Result --> Analysis["/analysis"]

    Profile --> Analysis
    Profile --> Support["/support -> /support/new -> /support/[id]"]
    Profile --> Settings["/settings"]
    Profile --> Privacy["/privacy (Export & Delete)"]
    Profile --> NotifSet["/notification-settings"]
```

---

## 4. Journey Implementation Matrix

| Journey Domain | Mobile Screen(s) | Primary Backend Controller / Service | Status | Confidence |
|---|---|---|---|---|
| Boot Gate & Crash Recovery | `_layout.tsx`, `+not-found.tsx` | `app-config`, `auth` | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| Auth (Email, Google, Phone OTP) | `(auth)/intro`, `login`, `register`, `phone`, `AuthForm` | `AuthController` / `AuthService`, `FirebaseVerifier` | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| Onboarding & DPDP Consent | `join.tsx`, `onboarding.tsx` | `MeController.onboard` / `AuthService.onboard` | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| Daily Learning Home Hub | `(tabs)/home.tsx` | `HomeController`, `MissionsService`, `GameCoinsService` | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| Test Series Store & Enrollment | `(tabs)/store.tsx`, `series/[slug].tsx` | `StudentController`, `StoreService` | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| Mock & Tournament Exam Taking | `exam/check.tsx`, `exam/[attemptId].tsx` | `AttemptsService`, `ProctoringService`, `scoring.ts` | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| Results, Certificates & Mistakes | `result/[attemptId].tsx`, `analysis.tsx`, `mistakes.tsx` | `StudentController`, `ResultsService`, `AttemptsService` | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| 9-Mode Practice & 7 Intelligence Engines | **None (`LRN-001`)** | `PracticeController` (`/v1/practice/*`), `PracticeService`, `IntelligenceService` | `BACKEND_ONLY` (`PracticeModule` tests pass) | `HIGH` |
| Learning Roadmaps | **None (`LRN-003`)** | None (`ExamSyllabusNode` tree in `CatalogController` is `BACKEND_ONLY`) | `NOT_IMPLEMENTED` | `HIGH` |
| Student Educational AI Tutor/Hints | **None (`LRN-004`)** | `StudentAiController`, `AiService` | `BACKEND_ONLY` (tests pass) | `HIGH` |
| Support, Notifications & DPDP Privacy | `support/*`, `notifications.tsx`, `settings.tsx`, `privacy.tsx` | `SupportController`, `NotificationsController` | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |

---

## 5. Cross-Cutting Concerns & Related Documents

- [ONBOARDING.md](./ONBOARDING.md) — Stream, DPDP DOB/guardian consent, referral linking, welcome coins.
- [AUTHENTICATION.md](./AUTHENTICATION.md) — Login hardening, Firebase federation, resilient refresh.
- [LEARNING-JOURNEYS.md](./LEARNING-JOURNEYS.md) — Home progress, series discovery, test selection, analytics loop.
- [PRACTICE-JOURNEYS.md](./PRACTICE-JOURNEYS.md) — Intended `/v1/practice/*` journeys vs actual Test Series fallback.
- [ROADMAP-JOURNEYS.md](./ROADMAP-JOURNEYS.md) — Gap analysis for missing Roadmaps vs `ExamSyllabusNode` catalog.
- [EXAM-JOURNEYS.md](./EXAM-JOURNEYS.md) — Preflight proctoring, exam player, live save, submission, results.
- [SUPPORT-JOURNEYS.md](./SUPPORT-JOURNEYS.md) — FAQs, tickets, notifications, settings, DPDP export/deletion.
- [FAILURE-AND-RECOVERY-JOURNEYS.md](./FAILURE-AND-RECOVERY-JOURNEYS.md) — Offline queues, auth recovery, auto-submit, reinstatement.
