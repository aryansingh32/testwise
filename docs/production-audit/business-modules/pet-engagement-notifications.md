# Business Module — Leaderboards, Progression, Notifications & Pet/Twi

**Source Files Audited:**
- **Engagement & Coins:** [engagement.services.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/engagement/engagement.services.ts) (365 lines), [game-coins.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/engagement/game-coins.service.ts) (155 lines)
- **Leaderboards / Seasons / Cosmetics / Legal:** [compete.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/compete.service.ts), [compete-admin.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/compete-admin.service.ts) (709 lines), [compete.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/compete.controller.ts), [compete-admin.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/compete-admin.controller.ts)
- **Notifications:** [notifications.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notifications/notifications.controller.ts), [notifications.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notifications/notifications.service.ts), [campaigns.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notifications/campaigns.service.ts), [push.worker.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notifications/push.worker.ts), [push.providers.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notifications/push.providers.ts), [scheduler.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notifications/scheduler.service.ts)
- **Pet / Twi:** [pet.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/pet/pet.controller.ts) (255 lines), [pet.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/pet/pet.service.ts) (4,734 lines), [app-config.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/app-config/app-config.service.ts), and `apps/mobile/src/pet/{behavior,promotionPolicy,collectiveLearning,decisionEngine,psychologyProfiler,revenueOptimizer,PetProvider}.*`

**Related Master Findings:** `BIZ-009`, `BIZ-013`, `BIZ-017`, `BIZ-023`, `BIZ-024`, `BIZ-025`, `BIZ-031`, `BIZ-032`, `BIZ-034`, `BIZ-037`, `BIZ-038`

---

## 1. Leaderboards, Progression, Cosmetics & Legal Governance

- **XP & Daily Streak Idempotency (Solid):**
  - `XpService.award()` uses `createMany({ skipDuplicates: true })` keyed on `(userId, reason, refId)` so retries never abort surrounding Postgres transactions.
  - `touchStudyStreak()` advances `lastActiveOn` on IST midnight boundaries using conditional `updateMany({ where: { id, lastActiveOn: last } })` (non-atomic `update` fallback exists only for minimal test mocks — `BIZ-032`).
  - `MissionsService.readOnlyForUser()` is strictly side-effect-free; `forUser()` retries `game.missionCompleted()` independently of XP so transient wallet errors do not permanently lose mission coins.
- **Game Coins Daily Cap (`BIZ-032`):** `GameCoinsService.grant()` locks `User FOR UPDATE` before reading `earnedToday` — prevents cross-device cap bypasses. However, `sync()` loops across level-up and streak milestone tiers in separate transactions; hitting `dailyEarnCap` mid-loop silently leaves remaining milestones unclaimed without UI indication.
- **Cosmetics Purchase Defects (`BIZ-023`):** In [compete.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/compete.service.ts#L1463-L1485), `acquireCosmetic()` reads `this.wallet.wallet(userId)` *outside* the transaction (risking stale `earned`/`purchased` split), never checks `wallet.frozen` (frozen wallets can still buy cosmetics), logs txn type `'ADMIN_DEBIT'` instead of a dedicated purchase type, and invokes `equipCosmetic()` outside the transaction.
- **Weekly Topic Crowns Bug (`BIZ-024`):** `CompeteAdminService.computeWeeklyCrowns()` ([compete-admin.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/compete-admin.service.ts#L508-L545)) queries **all-time** `SubjectRating` rows with no week filter (crowning inactive all-time leaders every week) and stores win rate (`wins / matchesPlayed`) in the `accuracy` field.
- **Weekly Leaderboard Performance (`BIZ-037`):** `CompeteService.leaderboard({ category: 'weekly' })` scans every ranked duel since `weekStart` in 2,000-row pages on every request with no cache or rollup table.
- **Minor Privacy Leak (`BIZ-009`):** `weeklyCrowns` ([compete.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/compete.service.ts#L306)) and `rivalries` (line 376) expose raw `displayName` without `publicName()`.
- **Legal Policy & Season Finalization (`BIZ-025`):**
  - `createLegalPolicy()` contains a dead check `if (!(policyKey in CONFIG_REGISTRY) && !policyKey.trim())`.
  - `approveLegalPolicy()` allows `DRAFT -> APPROVED` directly (bypassing `PENDING_APPROVAL`) and lacks maker-checker validation (`createdById !== actor.id`).
  - `finalizeSeason()` uses dense rank (`1, 1, 2`) rather than standard competition ranking (`1, 1, 3`), permits finalizing before `endsAt`, and silently skips coin rewards when `automaticCoinGrantsEnabled === false` while permanently setting `active: false`.

---

## 2. Notifications & Push Outbox State Machine

```mermaid
stateDiagram-v2
    [*] --> PENDING: "writeForUsers / writeBroadcast / eventToTournament"
    PENDING --> PROCESSING: "PushWorker.tick() [attempts++]"
    PROCESSING --> DONE: "All pages sent/skipped"
    PROCESSING --> PENDING: "Error & attempts < 5 [backoff 2^attempts * 15s]"
    PROCESSING --> FAILED: "Error & attempts >= 5 (DLQ terminal)"
```

### Push Outbox, DLQ & Scheduler Findings
- **No Stale-`PROCESSING` Reaper (`BIZ-013` — P1):** If a worker crashes or is killed mid-`process()`, the claimed `PushOutbox` row stays `status = 'PROCESSING'` permanently because `tick()` only queries `status: 'PENDING'`.
- **No DLQ Replay Endpoint (`BIZ-013` — P1):** Once `attempts >= 5`, rows enter terminal `status = 'FAILED'`. `AdminNotificationsController` provides read-only `GET /jobs` and `GET /deliveries` with **no** retry/replay route.
- **Duplicate-Send Crash Window (`BIZ-013` — P1):** `process()` sends up to `PAGE = 500` notifications via FCM/APNs *before* updating `cursor` on `PushOutbox`. A crash in that window replays the page on retry.
- **Tournament Audience Filter (`BIZ-031` — P2):** `deviceWhere()` for `TOURNAMENT` omits `status: 'CONFIRMED'` ([push.worker.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notifications/push.worker.ts#L92)), delivering `TOURNAMENT_LIVE` / `STARTING_SOON` pushes to `CANCELLED` and `WAITLISTED` registrants (appropriate only for `TOURNAMENT_CANCELLED`).
- **Scheduler Idle Backoff & Streak Retry (`BIZ-031` — P2):** `NotificationScheduler` uses `maxIdleIntervalMs: 1_800_000` (30 min) when no tournaments/campaigns exist, risking missed/late `streakReminderHourIst` dispatch. `streaks()` sets `this.lastStreakDay = day` ([scheduler.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notifications/scheduler.service.ts#L209-L210)) before `once()`/`eventToUsers()`, preventing retry on transient failure.
- **Quiet Hours & Invalid Tokens (Solid):** Promotional pushes defer outside IST quiet hours (22:00–07:00 default); FCM `registration-token-not-registered` / APNs `410`/`BadDeviceToken` automatically deactivate stale `PushDevice` rows; campaign dispatch uses atomic `SCHEDULED -> SENDING` claiming.

---

## 3. Pet / Twi — Client vs Server Split Audit (`BIZ-017`, `BIZ-034`, `BIZ-038`)

### Client–Server Ownership Matrix
| Capability | Server (`apps/api/src/pet/`) | Mobile Client (`apps/mobile/src/pet/`) | Split Verdict |
|---|---|---|---|
| **Admin config (`pet.published`)** | Redacts `campaigns`, `revenueCampaigns`, `experiments`, `behaviorRules`, `psychologyProfiling`, `collectiveLearning`, `revenueOptimization`, `messageTemplates`, `arbitration` in `AppConfigService.getPublic()` | Merges `runtimeSettings` over redacted `pet.published` (falls back to `PET_DEFAULT_CONFIG`) | **Broken split (`BIZ-017`, `BIZ-038`)** |
| **Campaigns & A/B experiments** | `getContext()` filters standard + `revenueCampaigns`, assigns `petCohort` variants (`A`/`B`), returns `promotionAuth.campaigns` (max 6) | `PetProvider.tsx:1132-1133` passes empty/redacted `curSettings.revenueCampaigns \|\| []` & `experiments \|\| []` into 1,263-line `revenueOptimizer.ts`! Uses `ctx.promotionAuth.campaigns` only to seed `eventVariantMapRef` | **Broken / duplicated** |
| **Behavior rules & arbitration** | `getContext()` evaluates `behaviorRules`, quiet hours, `control` holdout, `beginner_journey`, `support_pending` | `decisionEngine.ts` (579 lines) re-evaluates redacted `settings.behaviorRules` + local `psychologyProfileRef` | **Duplicated / stale** |
| **Collective learning** | `GET /v1/pet/collective-model` returns **403**; `pet.service.ts` retrains on 6h timer with `redis.withLock` (unlocked without Redis — `BIZ-034`) | `collectiveLearning.ts` caches local-only model; batches only safe `impression`/`click`/`dismiss` to `POST /v1/pet/analytics/batch` | **Safe security boundary** |
| **Psychology profiling** | `GET`/`PUT /v1/pet/psychology` return **403**; server computes `hydrateUserPsychology()` independently | `psychologyProfiler.ts` (755 lines) computes traits locally on-device only | **Safe, duplicated** |
| **Delivery caps & kill switches** | `recordDelivery()` enforces kill-switch, opt-out, dismissal suppression, daily/session caps (`istDayStart`) | Local `persistedCaps` uses **UTC** `todayKey()` ([revenueOptimizer.ts](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/pet/revenueOptimizer.ts#L97)) and device-local `getHours()` / `getDay()` | **Timezone & lock drift (`BIZ-017`)** |

### Specific Pet/Twi Defects Verified
1. **Redacted-config mismatch (`BIZ-017`, `BIZ-038`):** `PetProvider.tsx:1157` checks `curSettings.revenueOptimization?.enabled`, which was stripped by `app-config.service.ts:17-27`, while the server sends `runtimeSettings.revenueEnabled` ([pet.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/pet/pet.service.ts#L895)). Client `selectRevenueActions()` receives empty admin `revenueCampaigns` and `experiments`.
2. **Missing query parameters on `/v1/pet/context` (`BIZ-017`):** [PetProvider.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/pet/PetProvider.tsx#L1273) calls `api('/v1/pet/context')` with no `route` or `sessionId`, so server-side campaign route filtering and session-scoped impression caps (`sessionImpressionsByCamp`) are bypassed during context fetch.
3. **Unserialized `recordDelivery('shown')` (`BIZ-017`):** No `FOR UPDATE` row lock protects `dailyCap`/`sessionCap`/`cooldownSeconds` in `pet.service.ts:638-745`, allowing concurrent requests from two devices to exceed caps. `recordDelivery()` also skips quiet-hours, `beginner_journey`, `support_pending`, and `control` holdout checks.
4. **UTC vs IST Drift (`BIZ-017`):** Client `revenueOptimizer.ts` resets daily caps at UTC midnight (05:30 IST), while the server resets at IST midnight (`istDayStart()`).
5. **Unlocked Retrain Fallback (`BIZ-034`):** `pet.service.ts:454-495` starts `retrainTimer` on every API replica and runs `exec()` without a lock when Redis is unavailable.
6. **Positive Security Controls Verified:** `recordAnalyticsBatch()` checks `telemetryConsent` and explicitly deletes untrusted `reward`, `revenuePaise`, `revenue`, `conversion`, `userPsychology`, and `outcome` keys; admin-only ML endpoints (`collective-model`, `psychology`) consistently return `403 Forbidden`; `PetBehaviorEngine` (`behavior.ts`) uses token-invalidated transitions that always yield to `blocked` (exams/active duels).
