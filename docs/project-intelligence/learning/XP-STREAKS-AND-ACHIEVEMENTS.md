# XP, Levels, Daily Streaks, Missions, Coin Check-Ins & Achievements Audit

- **Title:** Gamification Progression: XP Ledger, Quadratic Level Curve, IST Streaks, Missions, Game Coins & Absence of Achievements/Badges
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Verification Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (`src/engagement/dates.spec.ts`, `src/engagement/rewards.spec.ts`, `src/results/reward-consistency.spec.ts`, `src/practice/practice.spec.ts` passing in Jest; Mobile RewardsCard/Home `IMPLEMENTED_SOURCE_VERIFIED`; Standalone Achievements/Badges `NOT_IMPLEMENTED` — `LRN-006`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document covers every progression and engagement mechanic in Testwise: XP ledger (`XpService`), quadratic level curve (`levelForXp`), IST streak maintenance (`AuthService.touchStreak` / `PracticeService.completeSession`), daily missions (`MissionsService`), 7-day coin check-in & streak milestones (`GameCoinsService`), duel Elo/tiers, and explicit verification of whether Achievements/Badges exist.

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/api/src/engagement/engagement.services.ts` | 95 | 1–95 |
| `apps/api/src/engagement/game-coins.service.ts` | 116 | 1–116 |
| `apps/api/src/auth/auth.service.ts` | 372 | 188–222, 319–320 |
| `apps/api/src/attempts/attempts.service.ts` | 807 | 558–560 |
| `apps/api/src/tournaments/registrations.service.ts` | 259 | 142, 212 |
| `apps/api/src/results/results.service.ts` | 396 | 152–154 |
| `apps/api/src/duels/duels.service.ts` | 405 | 149–173, 204–214 |
| `apps/api/src/practice/practice.service.ts` | 2203 | 70, 2117–2162 |
| `apps/api/src/cms/cms.controller.ts` | 304 | 180, 219 |
| `apps/api/src/notifications/scheduler.service.ts` | 207 | 181–194 |
| `apps/api/prisma/schema.prisma` | 3217 | 1768–1780 |
| `packages/shared/src/paid-duels.ts` | 90 | 83–90 |
| `packages/shared/src/config.ts` | 691 | 225–272, 479–508 |
| `apps/mobile/src/components/RewardsCard.tsx` | 234 | 1–234 |
| `apps/mobile/src/app/(tabs)/home.tsx` | 952 | 486–545, 626–687 |

---

## 2. XP System & Quadratic Level Curve (`IMPLEMENTED_AND_TEST_VERIFIED`)

### 2.1 Idempotent XP Ledger (`XpService`, `engagement.services.ts:20-35`)
- `XpEvent` (`schema.prisma:1768-1780`) enforces `@@unique([userId, reason, refId])`.
- `XpService.award()` executes `createMany({ skipDuplicates: true })` inside a transaction and increments `User.xp` only if `created.count > 0`, making retries and concurrent submissions strictly idempotent.

### 2.2 Complete Map of XP Sources

| Source / Activity | `reason` Key | `refId` | Config / Formula (`gamification.xp`, `duels.settings`) | File:Line |
|---|---|---|---|---|
| Daily login / `/v1/me` / session refresh | `'login'` | `istDateKey()` | `perDailyLogin` (default `5`) | `auth.service.ts:209` |
| Daily mission completion | `` `mission:${m.id}` `` | `istDateKey()` | `m.xp` (default `5, 20, 30`) | `engagement.services.ts:78` |
| Mock / Tournament attempt submit | `'test'` | `attempt.id` | `perTestCompleted` (default `10`) | `attempts.service.ts:559` |
| Mock / Tournament correct answers | `'correct'` | `attempt.id` | `perCorrectAnswer * correct` (default `2 * correct`) | `attempts.service.ts:560` |
| Tournament registration (free / waitlist promo) | `'tournament'` | `tournament.id` | `perTournamentJoined` (default `20`) | `registrations.service.ts:142, 212` |
| Tournament Top 10 final finish | `'top10'` | `tournament.id` | `top10TournamentBonus` (default `100`) | `results.service.ts:153` |
| 1v1 Duel finish (Win / Draw / Loss) | `'duel'` | `duel.id` | `xpWin (15) / xpDraw (8) / xpLoss (3)` (0 vs bot if `!xpFromBotDuels`) | `duels.service.ts:149, 171-172` |
| Practice session completion *(BACKEND_ONLY)* | `'practice_session'` | `session.id` | If `graded >= 3`: `min(10, perTestCompleted)` else `min(5, perTestCompleted)`, capped within `DAILY_PRACTICE_XP_CAP = 300` | `practice.service.ts:2131-2136` |
| Practice correct answers *(BACKEND_ONLY)* | `'practice_correct'` | `session.id` | `min(remainingCap, 100, correctCount * perCorrectAnswer)` | `practice.service.ts:2140-2142` |

### 2.3 Level Formula (`levelForXp`, `packages/shared/src/paid-duels.ts:84-90`)
- Level `n` requires `xpPerLevel * n * (n - 1) / 2` cumulative XP (`xpPerLevel` from `gamification.coins`, default `100`):
  - Level 1: `0–99` XP (`100` to Level 2)
  - Level 2: `100–299` XP (`200` to Level 3)
  - Level 3: `300–599` XP (`300` to Level 4)
- Used both on backend (`GameCoinsService`) and mobile (`LearningProgress` in `home.tsx:490`, `RewardsCard` in `RewardsCard.tsx:137-141`).

---

## 3. Daily Streaks (`User.streakDays`, IST Timezone)

All day boundaries use India Standard Time (`UTC+5:30`) via `istDayStart()` and `istDateKey()` (`engagement.services.ts:12-18`, verified in `dates.spec.ts`):
- **Onboarding (`auth.service.ts:319-320`):** Initializes `streakDays: 1, lastActiveOn: today` once (`onboardedAt == null` check).
- **Login / Refresh / `GET /v1/me` (`auth.service.ts:195-222`):** `touchStreak()` uses a per-replica `streakDone` Map (`200k` cap) and `applyStreak()` to advance `streakDays + 1` if `lastActiveOn === yesterday`, or reset to `1`.
- **Practice Completion (`practice.service.ts:2145-2159`, `BACKEND_ONLY`):** Updates `lastActiveOn` / `streakDays` when `gradedCount > 0`.
- **Streak Reminder Cron (`scheduler.service.ts:181-194`):** At configured `streakReminderHourIst` (default `19` IST), sends `STREAK_REMINDER` notifications to `ACTIVE` users with `streakDays >= 1 && lastActiveOn < todayUtc` (Note UTC vs IST date detail in `scheduler.service.ts:186`!).
- **Gap (`LRN-005`):** Completing a mock/tournament `Attempt` in `AttemptsService.submit()` does **NOT** touch `streakDays` or `lastActiveOn`.

---

## 4. Daily Missions & Game Coins (`MissionsService`, `GameCoinsService`)

- **Daily Missions (`engagement.services.ts:38-88`):**
  - Config key `gamification.missions` supports `COMPLETE_TESTS`, `CORRECT_ANSWERS`, `JOIN_TOURNAMENT`, `DAILY_LOGIN` (always progress `1` on Home load).
  - Read-only progress evaluated by `readOnlyForUser()` — **queries `Attempt` & `Registration` ONLY**, ignoring `PracticeSession`/`PracticeAnswer` (`LRN-008`).
  - `forUser()` (called by `GET /v1/home` and `GET /v1/me/missions`) awards mission XP (`XpService`), triggers `GameCoinsService.missionCompleted()`, and sends `MISSION_COMPLETED` notification.
- **Game Coins (`game-coins.service.ts:15-116`, verified in `rewards.spec.ts`):**
  - Enabled when `gamification.coins.enabled && wallet.settings.enabled && automaticCoinGrantsEnabled`.
  - Protected per grant by `User FOR UPDATE` lock + `WalletTxn.idempotencyKey` + `gamification.coins.dailyEarnCap`:
    - **7-Day Check-In Cycle:** `cycleDay = ((max(1, streakDays) - 1) % 7) + 1`, claiming `dailyRewards[cycleDay - 1]` via `POST /v1/me/coin-rewards/daily/claim` (`game:daily:${userId}:${day}`).
    - **Automatic Sync (`sync()`, invoked by `GET /v1/me/coin-rewards`):** Grants recent level-up coins `min(levelUpCoinsBase * lvl, levelUpCoinsMax)` for `[max(2, level - 1)..level]` (`game:level:${userId}:${lvl}`), and streak milestone coins for `streakDays >= m.days` keyed by streak `runStart` (`game:streak:${userId}:${runStart}:${m.days}`).

---

## 5. Achievements & Badges Audit (`LRN-006`)

- **Status:** `NOT_IMPLEMENTED` (`Confidence: HIGH`).
- **Evidence:** There is **no** `Achievement`, `Badge`, `UserAchievement`, or trophy-collection Prisma model, controller, or screen in Testwise.
- The only mentions across the codebase are:
  1. Companion script cue enum `'achievement_unlocked'` in `packages/shared/src/pet.ts`
  2. Competitive **Duel Rating Tiers** (`Bronze | Silver | Gold | Platinum | Diamond` in `duels.settings.tiers`, `config.ts:329-335`)
  3. Merchandising promo badges on Store series/banners (`badgeEn` / `badgeHi`) and level pill on Home.

---

## 6. Known Limitations

1. **`LRN-006`:** No standalone Achievements or Badges system exists.
2. **`LRN-008`:** `MissionsService` rewards are triggered by `GET /v1/home` and ignore v5 `PracticeSession` / `PracticeAnswer` work.
3. **`LRN-005`:** Mock/tournament `AttemptsService.submit()` awards XP, but never updates `streakDays` / `lastActiveOn` if the user was signed in prior to midnight IST.
4. **Notification Scheduler Timezone Mix (`scheduler.service.ts:186`):** `streaks()` builds `todayUtc = new Date(new Date().toISOString().slice(0, 10))` while `AuthService` stores `lastActiveOn` using `istDateKey()`; between `00:00` and `05:30` IST (which falls on the prior UTC calendar date if not normalized), checks remain consistent at 19:00 IST (`13:30` UTC), when UTC and IST share the same date.

---

## 7. Related Documents

- [LEARNING-JOURNEYS.md](../user-flows/LEARNING-JOURNEYS.md)
- [PRACTICE-ENGINE.md](./PRACTICE-ENGINE.md)
- [MOCK-EXAMINATIONS.md](./MOCK-EXAMINATIONS.md)
- [LEARNING-SYSTEM-OVERVIEW.md](./LEARNING-SYSTEM-OVERVIEW.md)
