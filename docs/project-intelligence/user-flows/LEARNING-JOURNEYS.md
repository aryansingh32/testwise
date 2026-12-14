# Core Student Learning Journeys

- **Title:** Daily Learning Loop, Home Hub, Test Series Discovery, Analytics & Mistake Review Journeys
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (Home, Store, Series Detail, My Tests, Analysis, Mistakes, Rewards verified in mobile/backend source; Attempt scoring/analytics verified in Jest; Practice Center `/v1/practice/*` is `BACKEND_ONLY` `LRN-001`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document traces the active day-to-day learning loop currently experienced by students in `apps/mobile`, highlighting how Home (`(tabs)/home.tsx`), Test Series discovery (`(tabs)/store.tsx`, `series/[slug].tsx`), My Tests (`(tabs)/tests.tsx`), Learning Analytics (`analysis.tsx`), Mistakes Notebook (`mistakes.tsx`), and Competitive Practice (`(tabs)/arena.tsx`) connect to `apps/api`.

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/mobile/src/app/(tabs)/home.tsx` | 952 | 1–952 |
| `apps/mobile/src/app/(tabs)/store.tsx` | 912 | 351–912 (1–350 verified prior) |
| `apps/mobile/src/app/(tabs)/tests.tsx` | 185 | 1–185 |
| `apps/mobile/src/app/(tabs)/arena.tsx` | 228 | 1–228 |
| `apps/mobile/src/app/(tabs)/profile.tsx` | 178 | 1–178 |
| `apps/mobile/src/app/series/[slug].tsx` | 1221 | 1–1221 |
| `apps/mobile/src/app/analysis.tsx` | 112 | 1–112 |
| `apps/mobile/src/app/mistakes.tsx` | 37 | 1–37 |
| `apps/mobile/src/components/TestCard.tsx` | 77 | 1–77 |
| `apps/mobile/src/components/ReviewItem.tsx` | 81 | 1–81 |
| `apps/mobile/src/components/RewardsCard.tsx` | 234 | 1–234 |
| `apps/api/src/cms/cms.controller.ts` | 304 | 1–225, 301–304 |
| `apps/api/src/student.controller.ts` | 425 | 1–425 |
| `apps/api/src/store/store.service.ts` | 1721 | 1–300, 1160–1460 |
| `apps/api/src/attempts/attempts.service.ts` | 807 | 1–807 |
| `apps/api/src/engagement/engagement.services.ts` | 95 | 1–95 |
| `apps/api/src/engagement/game-coins.service.ts` | 116 | 1–116 |

---

## 2. Actual Implementation Description

1. **Test Series & Attempt-Centric Loop (`IMPLEMENTED_SOURCE_VERIFIED`, `Confidence: HIGH`):**
   - In production mobile code today, the **active student learning loop** runs exclusively through **Test Series (`Test` + `Attempt` + `AttemptAnswer`)**, **Tournaments (`Tournament`)**, and **1v1 Duels (`Duel`)**.
   - What Home labels **"Practice"** (`QuickActions` key `'practice'`, `home.tsx:426`, and `LearningProgress` CTA, `home.tsx:534`) actually pushes `/store` (Test Series catalog).

2. **Home Hub Aggregation (`HomeController.home`, `cms.controller.ts:145-221`, `home.tsx:693-876`):**
   - Polls `GET /v1/home` every `30,000 ms` (`home.tsx:710`).
   - Returns: `learning` (`answeredToday`, `testsCompleted`, `dailyGoalQuestions`), `continueLearning` (up to 3 active `IN_PROGRESS` attempts + up to 5 enrolled `PUBLISHED` series with completed-test counts), dynamic CMS `banners` / `heroCarousel` / `eventAds`, `sections`, `tournaments` (prioritizing `UserExam`), `exams`, XP `leaderboard`, `missions`, `unreadNotifications`, and updated `xp`.
   - Side effect on read (`LRN-008`): `HomeController.home()` invokes `MissionsService.forUser(user.id)` (`cms.controller.ts:180`), evaluating today's login (`1`), submitted `Attempt` counts, answered `Attempt` sums, and confirmed `Registration` counts, and awarding mission XP + coins during the `GET` request.

3. **Disconnected Pipelines (`LRN-001`, `LRN-005`):**
   - `HomeController.home()`, `MissionsService.readOnlyForUser()`, `AttemptsService.analytics()`, and `AttemptsService.mistakes()` **read ONLY `Attempt` / `AttemptAnswer`** and completely ignore the newer v5 `PracticeSession` / `PracticeAnswer` / `UserTopicMastery` tables.

---

## 3. End-to-End Student Learning Journeys

### 3.1 Daily Home Check-In & Progress Hub
1. Student lands on `(tabs)/home` (`home.tsx`).
2. Header renders greeting, XP pill (`data.xp`), optional `PetHelpButton`, Wallet `CoinPill` (`/wallet`, `/wallet/guide`), and notification bell (`/notifications`).
3. **Resume Card (`ContinueCard`, `home.tsx:461-484`):**
   - If `continueLearning[0]` has `attemptId != null`, tapping pushes `/exam/[attemptId]` to resume an open `IN_PROGRESS` test.
   - Otherwise pushes `/series/[slug]` for the most recently enrolled `TestSeries`.
4. **Quick Actions (`QuickActions`, `home.tsx:418-459`):**
   - `practice` -> `/store` (`TestSeries` catalog, gated by `flags.store !== false`)
   - `contest` -> `/arena` (`Tournaments`, gated by `flags.tournaments !== false`)
   - `battle` -> `/arena?tab=duels` (`1v1 Duels`, gated by `flags.duels !== false`)
   - `mistakes` -> `/mistakes` (Post-test wrong answers notebook)
   - `results` -> `/tests` (My Tests & Attempt History)
5. **Daily Goal Card (`LearningProgress`, `home.tsx:487-545`):**
   - Computes level via shared `levelForXp(data.xp, config['gamification.coins'].xpPerLevel ?? 100)`.
   - Renders `answeredToday / dailyGoalQuestions` progress bar (`home.tsx:507-522`).
   - Action button routes to `/store` (if `flags.store`) or `/tests` (`line 534`).
6. **Daily Coin Check-In (`RewardsCard compact`, `RewardsCard.tsx:61-132`):**
   - Queries `GET /v1/me/coin-rewards` (which executes `GameCoinsService.sync()` to award any unclaimed level-up or streak milestone coins).
   - Tapping Claim calls `POST /v1/me/coin-rewards/daily/claim`, invalidates `['wallet']`, and announces accessibility confirmation.
7. **Daily Missions (`DAILY_MISSIONS`, `home.tsx:626-650`):** Displays progress bars and `+XP` or `Done` states.
8. **Exam Grid & Leaderboard (`home.tsx:377-400, 654-687`):** Tapping an exam tile routes to `/arena?exam={e.id}` (tournaments filtered by exam, NOT topic practice).

### 3.2 Series Discovery, Preview & Enrollment (`/store` -> `/series/[slug]`)
1. Student opens Store (`(tabs)/store.tsx`) via tab bar or Home Practice CTA.
2. Marketplace view shows banners, Exam category strip, discount events, personalized shelves, and "Browse All". Selecting any filter or query transitions to Browse view (`GET /v1/store/browse`).
3. Tapping a series opens `/series/[slug]` (`series/[slug].tsx`):
   - Automatically records a series view (`POST /v1/store/series/:slug/view`).
   - Allows bookmarking (`POST /v1/store/series/:slug/bookmark`).
   - Shows coupon input & clickable `availableCoupons` chips (`GET /v1/store/series/:slug/quote?coupon=...`), disabled automatically when a non-stackable `StoreDiscountEvent` is active (`series/[slug].tsx:102, 479-485`; enforced on backend in `store.service.ts:1375-1377`).
   - Free series (`pricePaise === 0`) unlock immediately on `handleBuyTap()` (`line 172`) via `POST /v1/store/series/:slug/purchase`. Paid series open a confirmation modal checking `wallet.available >= priceCoins` or routing to `/wallet/topup?returnTo=/series/...` (`lines 840-848`).
   - Lists `TestCard` items (`series/[slug].tsx:549-555`), showing `freePreview` tests even before purchase, `attemptsUsed / maxAttempts`, `lastAttempt` review link, and `Start` / `Resume` / `Retake` CTAs (`TestCard.tsx:49-70`).
   - Once enrolled (or attempted for free series), allows submitting/updating a rating & review (`POST /v1/store/series/:slug/reviews`, `store.service.ts:1295-1353`).

### 3.3 Attempt Hub, Performance Analysis & Mistakes Revision Loop
1. `(tabs)/tests.tsx` has 3 segments:
   - `tournaments`: `GET /v1/me/tournaments` (`RegistrationsService.mine`)
   - `series`: `GET /v1/me/series` (`StoreService.mine`)
   - `history`: `GET /v1/me/attempts` (`AttemptsService.history`, last 50 submitted/auto-submitted attempts).
2. Tapping a history item or `Review ›` opens `/result/[attemptId]` (`result/[attemptId].tsx`).
3. Tapping Analytics in Profile opens `/analysis` (`analysis.tsx`, calling `GET /v1/me/analytics`):
   - Displays `testsTaken`, `averageAccuracy`, `questionsAnswered`, link CTA to `/mistakes`, **Subject Accuracy breakdown** sorted weakest-first (`attempts.service.ts:773`), and **Score Trend bar chart** across the last 10 submitted attempts (`attempts.service.ts:774-778`).
4. Tapping Mistakes on Home or Analysis opens `/mistakes` (`mistakes.tsx`, calling `GET /v1/me/mistakes`):
   - Displays up to 100 deduplicated wrong `AttemptAnswer` questions where `answerKeyPolicy` allows key release (`attempts.service.ts:783-806`), using `ReviewItem`.

---

## 4. Control Flow Diagram

```mermaid
flowchart TD
    Home["(tabs)/home (GET /v1/home -> MissionsService.forUser side effects)"]
    Home -->|"Continue ATTEMPT"| Exam["/exam/[attemptId]"]
    Home -->|"Continue SERIES"| Series["/series/[slug]"]
    Home -->|"Practice CTA / Store Tab"| Store["(tabs)/store"]
    Store --> Series
    Series -->|"Free / Coin Unlock"| Purchase["POST /v1/store/series/:slug/purchase"]
    Series -->|"TestCard Start / Free Preview"| AttemptStart["POST /v1/tests/:id/attempts"]
    AttemptStart -->|"PROCTOR_CHECK_REQUIRED"| Proctor["/exam/check"] --> Exam
    AttemptStart -->|"Direct Paper"| Exam
    Exam -->|"Submit"| Result["/result/[attemptId]"]
    Profile["(tabs)/profile"] --> Analysis["/analysis (GET /v1/me/analytics)"]
    Home -->|"Mistakes QuickAction"| Mistakes["/mistakes (GET /v1/me/mistakes)"]
    Analysis --> Mistakes
    Tests["(tabs)/tests (history)"] --> Result
```

---

## 5. Edge Cases & Known Limitations

1. **`LRN-001` ("Practice" Misdirection):** Mobile calls the `/store` shortcut `home.practice` (`home.tsx:426`) and `home.learning_practice` (`home.tsx:528`), while `/v1/practice/*` topic/adaptive sessions are unmounted in the app.
2. **`LRN-005` (Mock-Only Home/Analytics/Mistakes):** Completing v5 `PracticeSession` drills increments `PracticeAnswer`/`UserTopicMastery`, but `HomeController.home()` (`answeredToday`, `testsCompleted`), `MissionsService`, `AttemptsService.analytics()`, and `AttemptsService.mistakes()` read exclusively from `Attempt`/`AttemptAnswer`.
3. **`LRN-008` (`GET /v1/home` Mutation Side Effect):** Calling `GET /v1/home` or `GET /v1/me/coin-rewards` mutates XP (`XpEvent`), wallet ledger (`WalletTxn`), and inbox notifications (`MISSION_COMPLETED` / `COINS_CREDITED`).
4. **Rich Content Ignored in Review List (`ReviewItem.tsx:51-71`):** Although `AttemptsService.toQuestionReview()` (`attempts.service.ts:629-651`) returns `contentBlocks`, `passage`, `solutionImageUrl`, `solutionBlocks`, `solutionDetails`, and `misconceptionTags`, `ReviewItem` renders only `q.imageUrl`, `q.options`, and plain `q.solutionEn`/`q.solutionHi`.

---

## 6. Related Documents

- [PRACTICE-JOURNEYS.md](./PRACTICE-JOURNEYS.md)
- [EXAM-JOURNEYS.md](./EXAM-JOURNEYS.md)
- [TEST-SERIES.md](../learning/TEST-SERIES.md)
- [LEARNING-ANALYTICS.md](../learning/LEARNING-ANALYTICS.md)
- [XP-STREAKS-AND-ACHIEVEMENTS.md](../learning/XP-STREAKS-AND-ACHIEVEMENTS.md)
