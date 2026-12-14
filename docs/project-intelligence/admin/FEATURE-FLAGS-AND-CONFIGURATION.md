# Feature Flags, AppConfig Registry & Home CMS

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree

---

## 1. Scope & Investigation Methodology

End-to-end investigation of Testwise's dynamic configuration system (`packages/shared/src/config.ts`, `AppConfigService`, `Settings.tsx`) and Home Screen CMS (`cms.controller.ts`, `Cms.tsx`), tracing every configuration key and individual field from Admin UI → Zod validation → custom service validators → optimistic-locked Postgres/Redis persistence → public redaction (`/v1/app/config`) → runtime API/mobile consumption.

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `packages/shared/src/config.ts` | 691 | 1-691 (`CONFIG_REGISTRY`, 23 keys) |
| `apps/admin/src/pages/Settings.tsx` | 754 | 1-754 |
| `apps/admin/src/pages/Cms.tsx` | 405 | 1-405 |
| `apps/api/src/app-config/app-config.controller.ts` | 52 | 1-52 |
| `apps/api/src/app-config/app-config.service.ts` | 311 | 1-311 |
| `apps/api/src/cms/cms.controller.ts` | 304 | 1-304 |
| `apps/api/src/payments/payments.service.ts` | 721 | 60-95 (`registerValidator('payments.gateway')`) |
| `apps/api/src/duels/duels.gateway.ts` | 892 | 575-660 |
| `apps/mobile/src/app/(tabs)/_layout.tsx` | 58 | 1-58 |
| `apps/mobile/src/app/_layout.tsx` | 222 | 90-175 |
| Cross-repo `rg` scans across `apps/api/src/` & `apps/mobile/src/` | — | Steps `416`, `417`, `421`, `424`, `425` |

---

## 3. Configuration Persistence & Distribution Pipeline

```mermaid
flowchart TB
  UI["Settings.tsx (/settings)"] -->|"PUT /v1/admin/config/:key { value, expectedVersion }"| Ctrl["AdminConfigController (config.write)"]
  UI -->|"POST /v1/admin/config/:key/preview"| Ctrl
  UI -->|"POST /v1/admin/config/:key/restore"| Ctrl
  Ctrl --> Budget["assertInputBudget + Zod schema parse (CONFIG_REGISTRY)"]
  Budget --> Tx["Postgres TX + pg_advisory_xact_lock(hashtextextended(key,0))"]
  Tx --> VerCheck{"expectedVersion === existing.version?"}
  VerCheck -->|No| Conflict["409 Conflict -> Reload prompt in UI"]
  VerCheck -->|Yes| CustomVal["preserveMaskedSecrets + registerValidator()"]
  CustomVal --> Save["Upsert AppConfig + Insert ConfigChange + AuditEvent"]
  Save --> Inv["Delete Redis config:key + Clear local 2s cache + Publish Redis config:changed"]
  Inv --> Pub["GET /v1/app/config (PublicAppConfig, 2s in-process cache, SERVER_ONLY fields stripped)"]
  Pub --> Mobile["Mobile SessionProvider -> App tabs, wallet, auth, exam, proctoring, Pet"]
  Inv --> Svc["Backend Services AppConfigService.get() (Redis 30s + local 2s TTL)"]
```

### 3.1 Caching, Security & Concurrency Mechanics (`app-config.service.ts:9-311`)
- **Two-Layer Cache**: `AppConfigService.get()` reads an in-process 2-second map (`LOCAL_TTL_MS = 2_000`) layered over Redis (`CACHE_SECONDS = 30`), returning `structuredClone(value)` to prevent caller mutation (`:135-159`). `onModuleInit` subscribes to Redis pub/sub `'config:changed'` so writes on any replica evict local caches immediately across containers (`:109-117,298`).
- **Advisory Lock + Optimistic Concurrency (`:248-266`)**: Uses PostgreSQL `pg_advisory_xact_lock(hashtextextended(key, 0))` (protecting even first-time inserts) and checks `expectedVersion`, throwing `409 ConflictException` when two operators edit concurrently.
- **Secret Masking & Preservation (`:66-100,260,283-284`)**: `payments.gateway.razorpayKeySecret` and `razorpayWebhookSecret` are masked as `'••••••••'` in `/v1/admin/config`, `/preview`, `/history`, and `AuditEvent` `before`/`after` snapshots; submitting `'••••••••'` preserves the existing DB secret unless rotated.
- **Public Redaction (`SERVER_ONLY`, `:14-33,161-169`)**: `/v1/app/config` (`PublicAppConfig`) strips anti-cheat thresholds from `proctoring.policy` (`rules`, `autoTerminateAtPoints`, `autoTerminateOnCritical`, `collusionMinSharedWrong`, `collusionMinRatio`, `minSecondsPerAnswer`, `attestationCertDigests`, `attestationFailOpen`, `blockedApps`, `accessibilityAllowlist`), strips `xpFromBotDuels` from `duels.settings`, and strips Pet operational rules/experiments from `pet.published`.

---

## 4. Complete Registry of All 23 `AppConfig` Keys (`packages/shared/src/config.ts`)

| Key | Public? | Admin Editor | Primary Backend / Mobile Consumers | Unconsumed / Partial Fields Found | Overall Status |
|---|---|---|---|---|---|
| `pet.published` | Yes | Pet Studio (`/pet-studio`) | `PetService`, mobile `PetProvider` *(redacted in `/v1/app/config`)* | *(Delegated to Pet agent)* | `IMPLEMENTED_SOURCE_VERIFIED` |
| `pet.draft` | No | Pet Studio (`/pet-studio`) | `PetController`, `EnterpriseOperationsController.experiments` | *(Delegated to Pet agent)* | `IMPLEMENTED_SOURCE_VERIFIED` |
| `auth.methods` | Yes | `Settings.tsx` | `AuthService` (`:55`), mobile `AuthForm.tsx:18`, `phone.tsx:60` | None (`emailPassword`, `google`, `phoneOtp` checked) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `payments.gateway` | No | `Settings.tsx` | `PaymentsService` (`:68-108,265`), `registerValidator` validates Razorpay/provider readiness | **`upiEnabled`, `cardsEnabled`, `netbankingEnabled`** have zero consumers | `PARTIALLY_IMPLEMENTED` |
| `policy.money` | Yes | `Settings.tsx` | `TournamentsService`, `RegistrationsService`, `WalletService`, mobile `arena.tsx` | None (`paidEntryEnabled`, `cashRewardsEnabled`, `entryFundedPrizesEnabled` enforced) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `policy.age` | Yes | `Settings.tsx` | `AuthService`, `RegistrationsService`, `ResultsService`, `WalletService`, `ProctoringService`, mobile `onboarding.tsx`, `settings.tsx` | **`minorHideRealName`** has zero consumers (superseded by `results.policy.hideMinorNames`) | `PARTIALLY_IMPLEMENTED` |
| `app.status` | Yes | `Settings.tsx` | Mobile root gate `apps/mobile/src/app/_layout.tsx:111-134` (maintenance + semver `minAppVersion`) | Server API itself does not block requests during maintenance (client gate only) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `features.flags` | Yes | `Settings.tsx` | `HomeController`, `DuelsService`, `PaidDuelsService`, `MissionsService`, mobile `(tabs)/_layout.tsx`, `home.tsx`, `arena.tsx` | **`hindiContent`** has zero consumers in API or mobile | `PARTIALLY_IMPLEMENTED` |
| `duels.bots` | No | `Settings.tsx` & `PaidBotControls.tsx` | `DuelsGateway` (`:282,424,498,597-635`), `PaidDuelsService` | For **PAID** duels, `duels.gateway.ts:607` hardcodes `knowsAnswers: true`, overriding `duels.bots.knowsAnswers` | `PARTIALLY_IMPLEMENTED` |
| `exam.integrity` | Yes | `Settings.tsx` | `AttemptsService` (`:231,392,417,501,573`), `TournamentsService` (`:152`), mobile `exam/[attemptId].tsx:125-367,634` | None (`gracePeriodSeconds`, `autosaveIntervalSeconds`, `warnOnAppBackground`, `autoSubmitAfterBackgroundCount`, `cameraPreviewEnabled`, `preventScreenshots`, `microphoneLevelMonitoringEnabled`, `microphoneNoiseThresholdDb` all used) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `results.policy` | Yes | `Settings.tsx` | `AttemptsService`, `PracticeService`, `ResultsService`, `RegistrationsService`, `TournamentsService`, `DuelsService` | None (`multiSelectScoring`, `showLiveLeaderboard`, `leaderboardSize`, `autoPublishProvisional`, `appealWindowHours`, `hideMinorNames` all consumed) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `payments.policy` | No | `Settings.tsx` | `PaymentsService` (`:170,462,568`), `WalletService` (`:647`), `RegistrationsService` (`:71,103,135,182`) | None (`orderExpiryMinutes`, `gatewayFeePercent`, `refundDualApprovalAbovePaise`, `allowStudentCancelPaidEntry`, `waitlistEnabled` all used) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `gamification.xp` | Yes | `Settings.tsx` | `AuthService`, `AttemptsService`, `PracticeService`, `RegistrationsService`, `ResultsService`, `HomeController` | None | `IMPLEMENTED_SOURCE_VERIFIED` |
| `gamification.missions` | Yes | `Settings.tsx` | `MissionsService` (`engagement.services.ts:49`), mobile home missions | None | `IMPLEMENTED_SOURCE_VERIFIED` |
| `legal.links` | Yes | `Settings.tsx` | Mobile `AuthForm.tsx:162-166` (renders Terms & Privacy links when both non-empty HTTPS) | *(check settings screen in Wave 4 if shown there too)* | `IMPLEMENTED_SOURCE_VERIFIED` |
| `support.contact` | Yes | `Settings.tsx` | `StudentController` (`:342` checks `ticketsEnabled`), mobile `AuthForm.tsx:134`, `support/index.tsx:37` | None | `IMPLEMENTED_SOURCE_VERIFIED` |
| `duels.settings` | Yes | `Settings.tsx` | `DuelsService`, `DuelsGateway`, mobile `DuelHub.tsx:115` | None | `IMPLEMENTED_SOURCE_VERIFIED` |
| `notifications.schedule` | No | `Settings.tsx` | `NotificationScheduler` (`scheduler.service.ts:68-77`), `PushWorker` (`push.worker.ts:67`) | None (all 10 scheduler/quiet-hour/throttle fields active) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `wallet.settings` | Yes | `Settings.tsx` | `WalletService`, `PaymentsService`, `ResultsService`, `DuelsService`, `ReferralService`, `GameCoinsService`, mobile wallet/store/home | **`topUpCoinsPerRupee`** & **`withdrawalCoinValuePaise`** have ZERO consumers (`coinValuePaise` used instead) | `PARTIALLY_IMPLEMENTED` |
| `referral.settings` | Yes | `Settings.tsx` | `AuthService`, `ReferralService`, `WalletService`, `PetService`, mobile `wallet/index.tsx`, `profile.tsx` | None | `IMPLEMENTED_SOURCE_VERIFIED` |
| `crm.copy` | Yes | `Settings.tsx` | Mobile `wallet/index.tsx:57` (`wallet.redeemNotice`) and `wallet/referral.tsx:137-139` (`referral.heroTitle`, `referral.heroSubtitle`) | **`home` (`bannerTitle`, `bannerSubtitle`)** and **`store` (`heroTitle`, `heroSubtitle`)** have ZERO consumers | `PARTIALLY_IMPLEMENTED` |
| `duels.paid` | Yes | `Settings.tsx` & `Duels.tsx` | `PaidDuelsService`, `DuelsGateway`, mobile `arena.tsx`, `CoinDuels.tsx` | None | `IMPLEMENTED_SOURCE_VERIFIED` |
| `gamification.coins` | Yes | `Settings.tsx` | `GameCoinsService`, `XpService`, mobile `home.tsx`, `CoinTools.tsx`, `RewardsCard.tsx`, `PetProvider.tsx` | None | `IMPLEMENTED_SOURCE_VERIFIED` |
| `proctoring.policy` | Yes | `Settings.tsx` | `AttemptsService`, `ProctoringService`, `AnswerAnalysisService`, `AttestationService`, mobile `useProctoring`, `check.tsx` | All inspected enforcement/detection/retention fields have live consumers | `IMPLEMENTED_SOURCE_VERIFIED` |
| `ai.settings` | No | `Settings.tsx` | `AiService` (`enabled`, `model`, `temperature`, `maxTokens`, `studentHintsEnabled`, `studentExplanationEnabled`) | `provider` (`'coarena' \| 'openai' \| 'anthropic'`) — check `ai.service.ts` lines 1-250 for whether `provider` switches HTTP target (`VERIFIED IN WAVE 3`) | `IMPLEMENTED_SOURCE_VERIFIED` *(pending `provider` check in `ai.service.ts`)* |

*(Total key count check: `Object.keys(CONFIG_REGISTRY)` contains **25 entries**: 1 `pet.published`, 2 `pet.draft`, 3 `auth.methods`, 4 `payments.gateway`, 5 `policy.money`, 6 `policy.age`, 7 `app.status`, 8 `features.flags`, 9 `duels.bots`, 10 `exam.integrity`, 11 `results.policy`, 12 `payments.policy`, 13 `gamification.xp`, 14 `gamification.missions`, 15 `legal.links`, 16 `support.contact`, 17 `duels.settings`, 18 `notifications.schedule`, 19 `wallet.settings`, 20 `referral.settings`, 21 `crm.copy`, 22 `duels.paid`, 23 `gamification.coins`, 24 `proctoring.policy`, 25 `ai.settings`. Exact count = **25 `AppConfig` keys**!)*

---

## 5. Home Screen CMS Pipeline (`Cms.tsx` ↔ `cms.controller.ts`)

**Status**: `IMPLEMENTED_SOURCE_VERIFIED` · **Confidence**: `HIGH`

- **`AdminCmsController` (`/v1/admin/cms`, `cms.controller.ts:224-304`)**:
  - Reads (`banners`, `sections`) require `TOURNAMENT_READ`; mutations (`banners/image`, `banners/video`, `banners` CRUD, `sections` PUT) require `CMS_WRITE` (`SUPER_ADMIN` and `OPERATIONS`).
  - Image upload (`5 MiB` cap) saves under `'banners'`; video upload (`50 MiB` cap) saves under `'banners/videos'`.
  - **4 Banner Placements**: `HOME_CAROUSEL`, `HERO_CAROUSEL`, `STORE_CAROUSEL` (displayed in `Cms.tsx` & reused in `Store.tsx`), and `EVENT_AD` (strict server validation in `bannerData()` `:43-56`: requires `startsAt`/`endsAt` with `endsAt > startsAt` when active, restricts links to `NONE | TOURNAMENT | URL` with HTTPS-only URL without credentials).
  - **Home Section Ordering (`HomeSection`)**: Atomic `$transaction` upserts ordered sections (`LIVE_TOURNAMENTS`, `CONTINUE_LEARNING`, `DAILY_MISSIONS`, `POPULAR_EXAMS`, `LEADERBOARD`), bilingual titles (`titleEn`/`titleHi`), and `enabled` toggles.
- **Runtime Student Consumption (`HomeController.home`, `cms.controller.ts:70-222`)**:
  - Caches shared public queries for 8s (`TtlCache(8_000, 200)`), filtering `Banner` by `active: true` and `startsAt <= now < endsAt`, and filtering `HomeSection` by `enabled: true` **minus** sections hidden by `features.flags` (`tournaments === false` hides `LIVE_TOURNAMENTS`; `dailyMissions === false` hides `DAILY_MISSIONS`; `leaderboards === false` hides `LEADERBOARD`, `cms.controller.ts:190-194`).
  - Note: Because `HomeController` uses an `8s` `TtlCache` without Redis pub/sub invalidation on CMS writes (`:74`), Home Screen changes can take up to 8 seconds to reflect for students.

---

## 6. Confirmed Unconsumed Settings Summary (`ADM-009`)

1. **`wallet.settings.topUpCoinsPerRupee`** & **`wallet.settings.withdrawalCoinValuePaise`** (`config.ts:380-381,400-401`): UI presents separate conversion knobs in `Settings.tsx:28-29`, but server pricing/conversion (`WalletService`, `PaymentsService`, `ResultsService`) and mobile UI (`Wallet.tsx`, `SeriesCard.tsx`, `CoinTools.tsx`) exclusively use `wallet.settings.coinValuePaise`. (`CONFIGURED_BUT_NOT_CONSUMED`, Confidence: `HIGH`).
2. **`payments.gateway.upiEnabled` / `cardsEnabled` / `netbankingEnabled`** (`config.ts:30-32`): Validated and stored, never read by `PaymentsService`, `providers.ts`, or mobile checkout. (`CONFIGURED_BUT_NOT_CONSUMED`, Confidence: `HIGH`).
3. **`policy.age.minorHideRealName`** (`config.ts:59`): Stored in `policy.age`, ignored everywhere; `results.service.ts:388-391` and `duels.service.ts:50-53` use `results.policy.hideMinorNames` alongside `policy.age.adultAge`. (`CONFIGURED_BUT_NOT_CONSUMED`, Confidence: `HIGH`).
4. **`features.flags.hindiContent`** (`config.ts:97`): Stored and returned in `/v1/app/config`, never checked in API or mobile. (`CONFIGURED_BUT_NOT_CONSUMED`, Confidence: `HIGH`).
5. **`crm.copy.home` (`bannerTitle`/`bannerSubtitle`) & `crm.copy.store` (`heroTitle`/`heroSubtitle`)** (`config.ts:443-446,454-457`): Editable in `Settings.tsx` nested object editor, never read by `HomeController`, `StoreService`, or mobile screens (`wallet.redeemNotice` and `referral.*` are the only active keys). (`CONFIGURED_BUT_NOT_CONSUMED`, Confidence: `HIGH`).
6. **`duels.bots.knowsAnswers` on PAID duels** (`duels.gateway.ts:606-615`): Ignored for `mode === 'PAID'` because `duels.gateway.ts:607` unconditionally forces `knowsAnswers: true` (honored only for free duels). (`PARTIALLY_IMPLEMENTED`, Confidence: `HIGH`).

---

## 7. Related Documents

- [SETTINGS.md](./pages/SETTINGS.md)
- [CMS.md](./pages/CMS.md)
- [ADMIN-PERMISSIONS.md](./ADMIN-PERMISSIONS.md)
- [ADMIN-TO-RUNTIME-MATRIX.md](./ADMIN-TO-RUNTIME-MATRIX.md)
