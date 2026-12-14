# Configuration Architecture

- **Title:** Testwise Environment Variables, Dynamic `CONFIG_REGISTRY` & Override Hierarchy
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (clean relative to `.env.example` and `config.ts`; secret `.env` and key files intentionally never read)
- **Overall Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (Supported by unit tests `production-env.spec.ts`, `prisma-url.spec.ts`, `config-concurrency.spec.ts`, `security-enterprise.spec.ts`, `ai.service.spec.ts`, `webhook.spec.ts`)
- **Confidence:** `HIGH`

> **Security Policy:** Zero credential or secret values were accessed or included. All defaults listed below come strictly from checked-in `.env.example` templates and shared TypeScript code (`packages/shared/src/config.ts`).

---

## 1. Scope & Investigation Methodology

This document maps Testwise's complete configuration architecture across:
1. Build-time and runtime environment variables read by `apps/api`, `apps/admin`, `apps/mobile`, Docker/Oracle deployment files, and repository scripts.
2. All **25** dynamic runtime configuration keys in `CONFIG_REGISTRY` (`packages/shared/src/config.ts`), backed by PostgreSQL `AppConfig` + `ConfigChange`, Redis cache/pub-sub, and local 2s process caches (`apps/api/src/app-config/app-config.service.ts`).
3. Precedence, masking, redaction, and cross-replica invalidation rules.

### Source Files Inspected

| File | Total Lines | Inspected Range | Configuration Surface |
| :--- | :--- | :--- | :--- |
| `packages/shared/src/config.ts` | 691 | 1–691 | 25 `CONFIG_REGISTRY` schemas and defaults |
| `apps/api/.env.example` | 71 | 1–71 | Backend env var template & documented defaults |
| `apps/admin/.env.example` | 1 | 1 | `VITE_API_URL` template |
| `apps/mobile/.env.example` | 1 | 1 | `EXPO_PUBLIC_API_URL` template |
| `apps/api/src/app-config/app-config.service.ts` | 311 | 1–311 | Redis/local caching, pub/sub sync, masking, `SERVER_ONLY`, advisory locks |
| `apps/api/src/app-config/app-config.controller.ts` | 52 | 1–52 | Public `/v1/app/config` & admin `/v1/admin/config/*` |
| `apps/api/src/common/production-env.ts` | 16 | 1–16 | Startup production invariant validator |
| `apps/api/src/common/prisma.service.ts` | 35 | 1–35 | `DATABASE_URL` timeout parameter defaults |
| `apps/api/src/common/redis.service.ts` | 212 | 1–212 | `REDIS_URL` requirement & circuit breaker |
| `apps/api/src/main.ts` | 101 | 1–101 | `.env` autoload, `PORT`, `CORS_ORIGINS`, `SHUTDOWN_*` |
| `apps/api/src/payments/providers.ts` | 320 | 1–320 | Razorpay AppConfig-over-env precedence, Mock/Paytm |
| `apps/api/src/ai/ai.service.ts` | 588 | 1–230 | `COARENA_*` env vars & `ai.settings` merge |
| `apps/admin/src/lib/api.ts` | 650 | 1–650 | `VITE_API_URL` hostname rewrite |
| `apps/mobile/app.config.ts` | 68 | 1–68 | `EAS_BUILD_PROFILE`, `EXPO_PUBLIC_*`, `ALLOW_CLEARTEXT`, Firebase files |
| `apps/mobile/eas.json` | 24 | 1–24 | EAS profile `env` overrides |
| `apps/mobile/src/lib/api.ts` | 351 | 1–351 | `EXPO_PUBLIC_API_URL` & `EXPO_PUBLIC_API_TIMEOUT_MS` resolution |
| `deploy/oracle/docker-compose.yml` | 142 | 1–142 | Production container env overrides & replica flags |
| `deploy/oracle/Dockerfile` | 45 | 1–45 | `NODE_ENV=production`, `VITE_API_URL=""` |
| `deploy/oracle/Caddyfile` | 63 | 1–63 | `{$DOMAIN}` TLS configuration |
| `deploy/oracle/livekit.yaml` | 12 | 1–12 | `LIVEKIT_KEYS` pointer |
| `webrun.sh` | 149 | 1–149 | `STARTUP_TIMEOUT`, `TESTWISE_API_MODE`, `TESTWISE_NETWORK`, `EXPO_OFFLINE` |

All `process.env.*` and `import.meta.env.*` references across `apps/`, `packages/`, `deploy/`, and `scripts/` were additionally audited via `rg`.

---

## 2. Environment Variable Inventory

### 2.1 Backend Core Runtime, Database, Auth & Scaling (`apps/api`)

| Variable | In `.env.example` | Code Consumer(s) | Behavior / Default / Prod Guard |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | Implicit | `production-env.ts:3`, `main.ts:48,53`, `redis.service.ts:53`, `duels.gateway.ts:123`, `providers.ts:51`, `telemetry.service.ts:128`, `attestation.service.ts:209`, workers | Enables strict checks & HSTS/secure cookies in `'production'`; disables background timers/crons when `'test'`; Dockerfile sets `production`. |
| `PORT` | `4000` | `main.ts:62` | Express listen port (default `4000`). |
| `DATABASE_URL` | `postgresql://testwise:testwise@localhost:5433/testwise` | `prisma.service.ts:25` (`withTimeoutDefaults`) | Appends `connect_timeout=3` and `pool_timeout=8` unless already present; Prod Compose supplies `?connection_limit=25&pool_timeout=10&connect_timeout=3`. |
| `REDIS_URL` | `redis://localhost:6379` | `redis.service.ts:51`, `app.module.ts:193` | **Required** in `production` (`redis.service.ts:53`); falls back to single-instance in-memory store in dev/test. |
| `JWT_USER_SECRET` | Yes (placeholder) | `production-env.ts:4-7`, `tokens.service.ts:66` | **Required** >=32 chars in `production`, must differ from `JWT_ADMIN_SECRET`. |
| `JWT_ADMIN_SECRET` | Yes (placeholder) | `production-env.ts:4-7`, `tokens.service.ts:66`, `storage.service.ts:91`, `payments.service.ts:62` | **Required** >=32 chars in `production`, distinct from `JWT_USER_SECRET`. Also derives evidence HMAC key & fallback mock webhook secret. |
| `CORS_ORIGINS` | `http://localhost:5173,http://localhost:8081` | `production-env.ts:8-15`, `main.ts:50-55` | Comma-separated origin list; **required** valid HTTPS origins (except localhost) in `production`. |
| `PUBLIC_BASE_URL` | `http://localhost:4000` | `storage.service.ts:55,68,126`, `providers.ts:119`, `import-jobs.service.ts:335`, `results.service.ts:255`, `seed-original.ts:34` | Used for upload URLs, HMAC proctor evidence URLs, verify URLs, and Razorpay `callback_url` (fallback `https://testwise.duckdns.org` in `providers.ts:119`). |
| `DUELS_ENGINE_ENABLED` | Empty | `duels.gateway.ts:122-123,159`, `paid-duels.service.ts:53`, `app.module.ts:103` | In `production`, `DuelsGateway` requires explicit `'true'` or `'false'`; `'false'` on `api1`/`api2`, `'true'` on `worker`. Enabled when unset in dev. |
| `ANSWER_ANALYSIS_ENABLED` | Empty | `answer-analysis.service.ts:37` | `'false'` disables collusion/timing analysis sweep on HTTP replicas; `'true'` on `worker`. |
| `SHUTDOWN_DELAY_MS` | Empty | `main.ts:82` | Pre-close delay after `/health` flips to `503` (default `0`; prod sets `"3000"`). |
| `SHUTDOWN_TIMEOUT_MS` | Empty | `main.ts:88` | Max graceful drain wait in ms (default `25_000`). |
| `SEED_ADMIN_EMAIL` | `admin@testwise.local` | `prisma/seed.ts:20` | Initial seed `SUPER_ADMIN` email. |
| `SEED_ADMIN_PASSWORD` | Placeholder | `prisma/seed.ts:21` | Initial seed `SUPER_ADMIN` password. |
| `JEST_WORKER_ID` | No | `pet.service.ts:450` | Suppresses background timers when executing inside Jest. |

*(Note: `apps/api/src/main.ts:4` loads `process.loadEnvFile('.env')` in a `try/catch`, falling back silently to container environment variables when `.env` is absent.)*

### 2.2 Payments, Firebase Auth, Push, Proctoring & AI (`apps/api`)

| Variable | In `.env.example` | Code Consumer(s) | Notes & Precedence |
| :--- | :--- | :--- | :--- |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Empty | `providers.ts:85-87` | Env fallback used only if `CONFIG_REGISTRY['payments.gateway']` string fields are empty/blank. |
| `MOCK_WEBHOOK_SECRET` | Empty | `payments.service.ts:62` | Overrides HMAC secret for simulated `MOCK` gateway webhooks; disabled in prod by `MockProvider`. |
| `FIREBASE_PROJECT_ID` | `testwisee` | `firebase-verifier.ts:24` | Verifies Firebase ID tokens (Google / phone OTP). |
| `FIREBASE_SERVICE_ACCOUNT`, `FIREBASE_SERVICE_ACCOUNT_PATH` | Empty | `firebase-verifier.ts:26`, `push.providers.ts:35-47` | Raw/base64 JSON or file path (`secrets/firebase-adminsdk.json` in prod compose). |
| `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY`, `APNS_BUNDLE_ID`, `APNS_PRODUCTION` | Yes (`app.testwise.student`, `false`) | `push.providers.ts:100-124` | Apple Push Notification ES256 JWT credentials & sandbox/prod endpoint selector. |
| `APNS_PRIVATE_KEY_PATH` | **No** | `push.providers.ts:100,111` | File-path alternative to inline `APNS_PRIVATE_KEY` PEM (undocumented in `.env.example`). |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | `ws://localhost:7880`, `devkey`, `secret` | `livekit.service.ts:11-24` | All three required for LiveKit live video room/token generation. |
| `EVIDENCE_MAX_MB` | `8` | `storage.service.ts:99`, `proctoring.controller.ts:27` | Max MB per private proctoring snapshot/audio upload (default `8`). |
| `PLAY_INTEGRITY_SA_JSON`, `PLAY_INTEGRITY_SA_FILE` | Empty | `attestation.service.ts:94` | Google Play Integrity service account JSON or file path (`secrets/firebase-adminsdk.json` in prod compose). |
| `DEVICE_HASH_SALT` | Placeholder | `attestation.service.ts:88` | SHA-256 salt for privacy-preserving device ban hashes (default `'testwise'`). |
| `COARENA_API_KEY` | Empty | `ai.service.ts:36` | Required bearer key for Coarena LLM API calls. |
| `COARENA_BASE_URL` | `https://coarena.ai/api/v1` | `ai.service.ts:42` | OpenAI-compatible base URL used by `AiService` and `AiEnrichmentService`. |
| `COARENA_MODEL` | `gemini-3-8-flash` | `ai.service.ts:52,69,108`, `ai-enrichment.service.ts:1044` | Fallback model ID when `ai.settings.model` is absent. |
| `COARENA_ANTHROPIC_BASE_URL` | `https://coarena.ai/api` | `ai.service.ts:46` (`anthropicBaseUrl`) | **`CONFIGURED_BUT_NOT_CONSUMED` (`Confidence: HIGH`)**: `anthropicBaseUrl` getter is never invoked anywhere in `apps/api/src/`. |

### 2.3 Frontend, Mobile, EAS, Deployment & Tooling Env Vars

| Scope | Variable(s) | Code / Config Location | Behavior |
| :--- | :--- | :--- | :--- |
| **Admin SPA** | `VITE_API_URL` | `apps/admin/.env.example`, `apps/admin/src/lib/api.ts:3`, `deploy/oracle/Dockerfile:29` | Dev default `http://localhost:4000` (with hostname rewrite); production Caddy build sets `""` (same-origin `/v1/...`). |
| **Mobile Runtime** | `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_API_TIMEOUT_MS`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | `apps/mobile/.env.example`, `app.config.ts:31,64`, `eas.json`, `apps/mobile/src/lib/api.ts:108,170` | Production EAS build rejects missing/HTTP/`localhost`/`10.0.2.2`/`example.com` `EXPO_PUBLIC_API_URL`; request timeout defaults to `20000` ms. |
| **Mobile Build** | `EAS_BUILD_PROFILE`, `ALLOW_CLEARTEXT`, `GOOGLE_SERVICES_JSON`, `GOOGLE_SERVICE_INFO_PLIST`, `EXPO_OFFLINE` | `apps/mobile/app.config.ts:29-58`, `webrun.sh:89` | `EAS_BUILD_PROFILE=production` forces HTTPS API check & Android `allowBackup: false`; `ALLOW_CLEARTEXT=1` injects `usesCleartextTraffic: true`. |
| **Oracle Infra** | `POSTGRES_PASSWORD`, `DOMAIN`, `LIVEKIT_KEYS` | `deploy/oracle/docker-compose.yml:44,81,111,127`, `Caddyfile:3` | Infra variables supplied via `/opt/testwise/.env`. |
| **Scripts & Audits** | `STARTUP_TIMEOUT`, `TESTWISE_API_MODE`, `TESTWISE_NETWORK`, `BASE_URL`, `CONCURRENCY`, `DURATION`, `ALLOW_REMOTE_LOAD_TEST`, `AUDIT_*`, `CHROME_BIN`, `PET_*` | `webrun.sh:11,76,84`, `apps/api/scripts/load-test*.mjs`, `scripts/readiness/browser-audit.mjs`, `scripts/pet/browser-check.mjs` | Local launcher (`STARTUP_TIMEOUT=900`), load-test safety guard (`ALLOW_REMOTE_LOAD_TEST !== '1'` blocks non-localhost), and Puppeteer/CDP audit flags. |

---

## 3. Dynamic Configuration Registry (`CONFIG_REGISTRY` — 25 Keys)

Defined in `packages/shared/src/config.ts:10-682`, all 25 keys are Zod-validated on both read and write, stored in Postgres `AppConfig`, versioned in `ConfigChange`, and exposed via `/v1/app/config` (public subset) or `/v1/admin/config` (full registry, guarded by `Permission.CONFIG_READ` / `CONFIG_WRITE`).

| Key | `public` | Purpose & Schema Highlights (`packages/shared/src/config.ts`) | Default / Security Redaction |
| :--- | :--- | :--- | :--- |
| `pet.published` | `true` | Published companion settings, custom strings, 13 knowledge items, 46 rules, 61 tutorials, campaigns/intelligence blocks | **Server-stripped (`SERVER_ONLY`)**: removes `campaigns`, `revenueCampaigns`, `experiments`, `behaviorRules`, `psychologyProfiling`, `collectiveLearning`, `revenueOptimization`, `messageTemplates`, `arbitration` from `/v1/app/config`. |
| `pet.draft` | `false` | Unpublished Pet Studio workspace (`petConfigSchema`) | Clone of `PET_DEFAULT_CONFIG`; admin-only. |
| `auth.methods` | `true` | Login flags: `emailPassword`, `google`, `phoneOtp` | `{ emailPassword: true, google: false, phoneOtp: false }` |
| `payments.gateway` | `false` | `provider` (`MOCK` \| `RAZORPAY` \| `PAYTM`), `upiEnabled`, `cardsEnabled`, `netbankingEnabled`, `razorpayKeyId`, `razorpayKeySecret`, `razorpayWebhookSecret` | Default `'MOCK'`. **`ADMIN_SECRET_FIELDS`** masks `razorpayKeySecret` & `razorpayWebhookSecret` as `'••••••••'` in admin reads, previews, history, and `AuditEvent`. |
| `payments.policy` | `false` | `orderExpiryMinutes` (30), `gatewayFeePercent` (2), `refundDualApprovalAbovePaise` (50000), `allowStudentCancelPaidEntry` (true), `waitlistEnabled` (true) | Private operational limits. |
| `policy.money` | `true` | `paidEntryEnabled`, `cashRewardsEnabled`, `entryFundedPrizesEnabled` | All `false` by default (compliance safety cap). |
| `policy.age` | `true` | `adultAge` (18), `minorPaidEntryAllowed` (false), `minorRequiresGuardianConsent` (true), `minorHideRealName` (true), `ageVerificationEnabled` (false) | Applied to auth, wallet, tournaments, paid duels. |
| `app.status` | `true` | `maintenance` (false), bilingual maintenance messages, `minAppVersion` (`0.1.0`) | Consumed by mobile root `Gate` (`apps/mobile/src/app/_layout.tsx`). |
| `features.flags` | `true` | `tournaments`, `duels`, `store`, `leaderboards`, `dailyMissions`, `hindiContent` | All `true` except `leaderboards: false`. |
| `duels.settings` | `true` | `questionCount` (5), `secondsPerQuestion` (20), Elo `K=32`, league tiers (5), `xpWin`/`Draw`/`Loss`, `xpFromBotDuels` | **`SERVER_ONLY`** strips `xpFromBotDuels` from `/v1/app/config`. |
| `duels.bots` | `false` | 25 free & paid duel bot tuning fields (`waitSecondsBeforeBot`, accuracies, `paidWinLossMode`, `paidTargetWinRate`, `defaultPaidBalance`) | Private to server matchmaking engine. |
| `duels.paid` | `true` | `enabled` (false), `entrySource` (`ANY` \| `EARNED_ONLY` \| `EARNED_FIRST`), `minorsAllowed`, caps (`waitMinutes`, `readySeconds`, `maxEntriesPerDay`, `maxEntryCoinsPerDay`) | Paid coin duel guardrails. |
| `exam.integrity` | `true` | `gracePeriodSeconds` (20), `autosaveIntervalSeconds` (10), `warnOnAppBackground`, `autoSubmitAfterBackgroundCount` (0), camera/screenshot/mic flags | Controls attempt timer tolerance & local surface guards. |
| `proctoring.policy` | `true` | 30+ fields covering `strictMode`, `strictFlags`, face/speech/network thresholds, Play Integrity/App Attest settings, collusion thresholds, `rules`, `blockedApps`, `accessibilityAllowlist`, `answerPatterns` | **`SERVER_ONLY`** strips 10 anti-cheat fields (`rules`, `autoTerminateAtPoints`, `autoTerminateOnCritical`, `collusionMinSharedWrong`, `collusionMinRatio`, `minSecondsPerAnswer`, `attestationCertDigests`, `attestationFailOpen`, `blockedApps`, `accessibilityAllowlist`). |
| `results.policy` | `true` | `multiSelectScoring` (`ALL_OR_NOTHING`), `showLiveLeaderboard`, `leaderboardSize` (100), `autoPublishProvisional`, `appealWindowHours` (48), `hideMinorNames` | Used by scoring, results & practice evaluation. |
| `gamification.xp` | `true` | `perTestCompleted` (10), `perCorrectAnswer` (2), `perTournamentJoined` (20), `top10TournamentBonus` (100), `perDailyLogin` (5), `homeLeaderboardSize` (5) | XP award multipliers. |
| `gamification.missions` | `true` | Array of up to 10 daily missions (`DAILY_LOGIN`, `COMPLETE_TESTS`, `CORRECT_ANSWERS`, `JOIN_TOURNAMENT`) | Default 3 active missions (reset IST midnight). |
| `gamification.coins` | `true` | `enabled` (false), 7-day `dailyRewards`, `streakMilestones`, `levelUpCoinsBase/Max`, `missionCoins`, `xpPerLevel` (100), `dailyEarnCap` | Server-computed coin rewards. |
| `wallet.settings` | `true` | 18 fields (`enabled`, `coinNameEn/Hi`, `coinValuePaise: 10`, `topUpCoinsPerRupee: 10`, `withdrawalCoinValuePaise: 10`, daily caps, `upiPayoutsEnabled: false`) | Controls wallet & redemption behavior. |
| `referral.settings` | `true` | `enabled`, 3-tier percentages (`tierAPercent: 3`, `tierBPercent: 2`, `tierCPercent: 1`), signup/referrer bonuses (`50`/`25`), `minWithdrawalForCommissionPaise` (`1000`) | 3-tier referral commission config. |
| `crm.copy` | `true` | Arbitrary nested string map `{ [page]: { [slot]: string } }` with defaults for `home`, `wallet`, `referral`, `store` | **`crm.copy.home` and `crm.copy.store` are `CONFIGURED_BUT_NOT_CONSUMED`** in mobile (`wallet/index.tsx:57` & `wallet/referral.tsx:137` only read `wallet` and `referral`). |
| `legal.links` | `true` | `termsUrl`, `privacyUrl` (empty string or HTTPS URL) | Legal link validation rejects non-HTTPS URLs. |
| `support.contact` | `true` | `email` (`support@testwise.app`), `hoursEn/Hi`, `ticketsEnabled` (`true`) | Help & support gate/metadata. |
| `notifications.schedule` | `false` | Reminders (`[1440, 60, 10]`), quiet hours IST (`22`–`7`), `maxPromotionsPerDay` (`2`), `streakReminderHourIst` (`19`) | Private push worker/scheduler schedule. |
| `ai.settings` | `false` | `enabled` (true), `model` (`gemini-3-8-flash`), `provider` (`coarena` \| `openai` \| `anthropic`), `temperature` (0.3), `maxTokens` (4096), `studentHintsEnabled`, `studentExplanationEnabled` | `COARENA_MODEL` overrides empty model; `provider` schema accepts `'openai'`/`'anthropic'` though runtime only calls OpenAI-style Coarena base URL (`ai.service.ts:45` unused). |

---

## 4. Configuration Precedence, Caching & Override Hierarchy

### 4.1 Read, Write & Cross-Replica Invalidation Flow (`app-config.service.ts:40-311`)

```mermaid
flowchart TB
  subgraph ReadPath["AppConfigService.get(key)"]
    R_LOC{"In-process Map hit\n(TTL: 2,000 ms)"} -->|Hit| R_CLONE["Return structuredClone(value)"]
    R_LOC -->|Miss / Expired| R_RED{"Redis GET\nconfig:<key> (TTL: 30s)"}
    R_RED -->|Miss| R_DB["Prisma appConfig.findUnique"]
    R_DB --> R_SET["Redis SET config:<key> (30s)"]
    R_RED -->|Hit| R_MERGE
    R_SET --> R_MERGE["mergeConfigDefaults(CONFIG_REGISTRY[key].default, stored.v)"]
    R_MERGE --> R_ZOD{"Zod safeParse"}
    R_ZOD -->|Valid| R_CACHE["Cache locally (2s) & return clone"]
    R_ZOD -->|Invalid| R_DEF["Warn log + fallback to registry default"]
  end

  subgraph WritePath["AppConfigService.update(key, value, expectedVersion)"]
    W_BUD["assertInputBudget(value) + schema.safeParse"] --> W_TX["Postgres TX: pg_advisory_xact_lock(hashtextextended(key,0))"]
    W_TX --> W_VER{"expectedVersion matches?"}
    W_VER -->|No| W_409["409 ConflictException"]
    W_VER -->|Yes| W_UNM["preserveMaskedSecrets + custom validator hook"]
    W_UNM --> W_UPS["Upsert AppConfig + ConfigChange + AuditEvent (secrets masked)"]
    W_UPS --> W_INV["DEL Redis config:<key> + Clear local cache\n+ PUBLISH config:changed -> flush api1/api2/worker local Map"]
  end
```

### 4.2 Domain Override & Fallback Precedence Rules

1. **AppConfig Defaults Merge (`app-config.service.ts:40-49`)**: Recursive `mergeConfigDefaults(default, stored)` overlays stored plain-object properties over registry defaults (while replacing arrays wholesale), preserving backward compatibility whenever new fields are added to `CONFIG_REGISTRY` without a data migration.
2. **Payment Gateway Credentials (`apps/api/src/payments/providers.ts:85-87`)**: Non-empty `payments.gateway` fields in `AppConfig` **take precedence** over `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` environment variables (`.env` acts as fallback). Selecting `PAYTM` triggers the unimplemented `PaytmProvider` stub (`ARCH-005`).
3. **AI Settings (`apps/api/src/ai/ai.service.ts:50-61,108`)**: Per-call `params.model` > DB `ai.settings.model` > `process.env.COARENA_MODEL` > `CONFIG_REGISTRY['ai.settings'].default.model` (`gemini-3-8-flash`).
4. **Proctoring Policy & Exam Presets (`packages/shared/src/proctoring.ts:48-66`)**: `resolveFeatures()` merges `PRESETS[mode]` + exam-level `proctorOptions`, then enforces `CONFIG_REGISTRY['proctoring.policy']` as an **upper-bound ceiling** that can only disable features (never enable them beyond global policy).
5. **Client API Base URL Resolution**:
   - **Mobile (`apps/mobile/app.config.ts:31`, `src/lib/api.ts:108-120`)**: `process.env.EXPO_PUBLIC_API_URL` (build-time / `eas.json`) > `app.json` `extra.apiUrl` > fallback `https://testwise.duckdns.org`. If the resulting host is `localhost`/`127.0.0.1`, runtime replaces it with `window.location.hostname` (web) or `Constants.expoConfig.hostUri` host (Expo dev client).
   - **Admin SPA (`apps/admin/src/lib/api.ts:3-6`)**: `import.meta.env.VITE_API_URL` (empty `""` in Caddy prod build -> same-origin `/v1/*`; default `http://localhost:4000` in dev with `window.location.hostname` rewrite).

---

## 5. Verification Status & Known Configuration Gaps

- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`). Verified by source code inspection and passing unit tests (`production-env.spec.ts`, `prisma-url.spec.ts`, `config-concurrency.spec.ts`, `security-enterprise.spec.ts`, `ai.service.spec.ts`, `webhook.spec.ts`).
- **Known Configuration Gaps & `CONFIGURED_BUT_NOT_CONSUMED` Items:**
  1. **`COARENA_ANTHROPIC_BASE_URL` (`ai.service.ts:45-46`, `.env.example:70`)** — `CONFIGURED_BUT_NOT_CONSUMED`: Env var getter `anthropicBaseUrl` is never referenced; `'anthropic'` and `'openai'` values in `ai.settings.provider` (`config.ts:666`) share the single OpenAI-format Coarena endpoint (`baseUrl`).
  2. **`crm.copy.home` & `crm.copy.store` (`config.ts:442-458`)** — `CONFIGURED_BUT_NOT_CONSUMED`: Only `wallet` and `referral` sub-objects of `crm.copy` are read by `apps/mobile/src/`.
  3. **`PAYTM` provider (`config.ts:29`, `Settings.tsx:122`, `providers.ts:303-320`)** — `STUB_OR_PLACEHOLDER` (`ARCH-005`): Configurable in schema/UI but throws `'Paytm integration is not available yet'` at runtime.
  4. **`APNS_PRIVATE_KEY_PATH` (`push.providers.ts:100,111`)**: Read by API push provider when inline PEM isn't set, yet missing from `apps/api/.env.example`.

### Related Documents
- [04-TECHNOLOGY-STACK.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/04-TECHNOLOGY-STACK.md)
- [05-SYSTEM-ARCHITECTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/05-SYSTEM-ARCHITECTURE.md)
- [architecture/APPLICATION-ARCHITECTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/APPLICATION-ARCHITECTURE.md)
- [architecture/SHARED-PACKAGES.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/SHARED-PACKAGES.md)
