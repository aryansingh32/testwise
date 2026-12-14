# Business & Monetization Configuration Matrix

- **Title:** Authoritative Business Configuration Matrix (`CONFIG_REGISTRY`)
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document enumerates every business, monetization, wallet, referral, tournament, duel, bot, gamification, and policy key defined in `packages/shared/src/config.ts`, showing Zod schema constraints, verified defaults, public vs. server-only redaction rules (`app-config.service.ts`), live code consumers, and **unused / dead config fields** (`CONFIGURED_BUT_NOT_CONSUMED`).

### Source Files Inspected

- `packages/shared/src/config.ts` (1–250, 365–515, full 691 lines previously audited)
- `apps/api/src/app-config/app-config.service.ts` (1–311)
- `apps/admin/src/pages/Settings.tsx` (1–754)
- Monorepo-wide `rg` search across `apps/api/src`, `apps/admin/src`, `apps/mobile/src`, `packages/shared/src`

---

## 2. Config Architecture & Cache Propagation (`AppConfigService`)

- **Persistence:** `AppConfig` table (`key` `@id`, JSON `value`, optimistic `version`), with immutable `ConfigChange` history + `AuditEvent` logging protected by PostgreSQL `config_change_append_only` trigger and `pg_advisory_xact_lock` on writes (`app-config.service.ts:248-300`).
- **2-Tier Caching (`app-config.service.ts:9-11,135-169`):**
  - Layer 1: In-process `Map` TTL **`2,000 ms`** (`LOCAL_TTL_MS = 2_000`) returning `structuredClone()` copies.
  - Layer 2: Redis key `config:{key}` TTL **`30 s`** (`CACHE_SECONDS = 30`).
  - Invalidation: Redis pub/sub channel `'config:changed'` clears L1 caches across all API replicas (`L110-115, 298`).
- **Redaction (`L14-33, 67-100`):** Keys with `public: false` are never sent to `GET /v1/app/config`. `SERVER_ONLY` further strips specific sensitive fields on `public: true` keys (`proctoring.policy`, `duels.settings.xpFromBotDuels`, `pet.published` internal rules/campaigns/optimization). Admin reads mask `razorpayKeySecret` and `razorpayWebhookSecret` as `'••••••••'`.

---

## 3. Master Business Configuration Matrix

### 3.1 `payments.gateway` (`public: false`, `config.ts:24-39`)
| Field | Zod Type / Bounds | Default | Consumer(s) & Behavior | Status |
|---|---|---|---|---|
| `provider` | `'MOCK' \| 'RAZORPAY' \| 'PAYTM'` | `'MOCK'` | `PaymentsService.createOrder`, `handleWebhook`. Validated via `isConfigured()` (`MOCK` blocked in `NODE_ENV=production`; `PAYTM` always fails validation). | `IMPLEMENTED_SOURCE_VERIFIED` |
| `upiEnabled` | `boolean` | `true` | Returned in gateway settings / admin UI | `IMPLEMENTED_SOURCE_VERIFIED` |
| `cardsEnabled` | `boolean` | `true` | Returned in gateway settings / admin UI | `IMPLEMENTED_SOURCE_VERIFIED` |
| `netbankingEnabled` | `boolean` | `true` | Returned in gateway settings / admin UI | `IMPLEMENTED_SOURCE_VERIFIED` |
| `razorpayKeyId` | `string (<=100)?` | `''` | `RazorpayProvider` + `CheckoutDto.keyId` (falls back to `process.env.RAZORPAY_KEY_ID`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `razorpayKeySecret` | `string (<=100)?` | `''` | Masked `'••••••••'` in Admin; HTTP Basic Auth + signature verify (`RAZORPAY_KEY_SECRET` fallback) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `razorpayWebhookSecret` | `string (<=100)?` | `''` | Masked `'••••••••'` in Admin; HMAC webhook signature (`RAZORPAY_WEBHOOK_SECRET` fallback) | `IMPLEMENTED_SOURCE_VERIFIED` |

### 3.2 `payments.policy` (`public: false`, `config.ts:206-224`)
| Field | Zod Type / Bounds | Default | Consumer(s) & Behavior | Status |
|---|---|---|---|---|
| `orderExpiryMinutes` | `int [5..1440]` | `30` | Sets `Order.expiresAt`; cron cancels expired orders every 60s (`payments.service.ts:171,681`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `gatewayFeePercent` | `number [0..10]` | `2` | Ledger `GATEWAY_FEES` calculation at capture & `PetAttribution.gatewayFeePaise` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `refundDualApprovalAbovePaise` | `int >= 0` | `50000` (₹500) | Dual-admin check on `Refund` (`approveRefund`) AND `UPI_CASH` redemption fulfillment (`wallet.service.ts:648`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `allowStudentCancelPaidEntry` | `boolean` | `true` | Enables self-cancel + auto-refund during `REG_OPEN` (`registrations.service.ts:189`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `waitlistEnabled` | `boolean` | `true` | Enables FIFO waitlist for full **free** tournaments (`registrations.service.ts:154`) | `IMPLEMENTED_SOURCE_VERIFIED` |

### 3.3 `policy.money` (`public: true`, `config.ts:40-50`)
| Field | Zod Type / Bounds | Default | Consumer(s) & Behavior | Status |
|---|---|---|---|---|
| `paidEntryEnabled` | `boolean` | **`false`** | Gates publishing/registering `entryMode: 'PAID'` tournaments & UI filter chip | `IMPLEMENTED_SOURCE_VERIFIED` |
| `cashRewardsEnabled` | `boolean` | **`false`** | Gates `rewardType: 'CASH'` tournaments, cash tiers, AND `UPI_CASH` redemptions (`wallet.service.ts:526`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `entryFundedPrizesEnabled` | `boolean` | **`false`** | Gates `fundingSource: 'ENTRY_FEES'` tournaments (`tournaments.service.ts:139`) | `IMPLEMENTED_SOURCE_VERIFIED` |

### 3.4 `policy.age` (`public: true`, `config.ts:51-69`)
| Field | Zod Type / Bounds | Default | Consumer(s) & Behavior | Status |
|---|---|---|---|---|
| `adultAge` | `int [13..21]` | `18` | Threshold for `user-mapper.ts:ageOn` / `isMinor` (IST date comparison) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `minorPaidEntryAllowed` | `boolean` | `false` | Gates paid tournament entry for minors (`registrations.service.ts:135`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `minorRequiresGuardianConsent` | `boolean` | `true` | Enforced on onboarding & paid duel eligibility for minors (`paid-duels.service.ts:130`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `minorHideRealName` | `boolean` | `true` | Redacts real names on public/student surfaces | `IMPLEMENTED_SOURCE_VERIFIED` |
| `ageVerificationEnabled` | `boolean` | `false` | Controls whether onboarding requires DOB (`onboarding.tsx:191`); top-ups & UPI still enforce DOB independently | `IMPLEMENTED_SOURCE_VERIFIED` |

### 3.5 `wallet.settings` (`public: true`, `config.ts:367-413`)
| Field | Zod Type / Bounds | Default | Consumer(s) & Behavior | Status |
|---|---|---|---|---|
| `enabled` | `boolean` | `true` | Master kill switch for wallet routes, top-ups, redemptions, referral hub, coin duels | `IMPLEMENTED_SOURCE_VERIFIED` |
| `automaticCoinGrantsEnabled` | `boolean` | `true` | Master switch for newcomer, referral, gamification, casual-duel, and pack-bonus coin minting (`wallet.service.ts:157-166`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `newcomerBonusCoins` | `int [0..10000]` | `0` | Welcome bonus at onboarding completion (`auth.service.ts:297`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `coinNameEn` / `coinNameHi` | `string [1..20]` | `'Coins'` / `'कॉइन'` | Localized currency label in mobile UI | `IMPLEMENTED_SOURCE_VERIFIED` |
| `coinValuePaise` | `int [1..10000]` | `10` | **Primary accounting & spend conversion rate** (`paiseToCoins`, `coinsToPaise`, ledger valuation) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `topUpCoinsPerRupee` | `int [1..10000]` | `10` | **Dead config (`FIN-003`):** Rendered in Admin Settings only; top-ups read `CoinPack` table rows | **`CONFIGURED_BUT_NOT_CONSUMED`** |
| `withdrawalCoinValuePaise` | `int [1..10000]` | `10` | **Dead config (`FIN-003`):** Rendered in Admin Settings only; UPI redemptions read `RewardItem` + `coinValuePaise` | **`CONFIGURED_BUT_NOT_CONSUMED`** |
| `topUpEnabled` | `boolean` | `true` | Allows `/v1/wallet/topup` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `maxTopUpPaisePerDay` | `int [0..10M]` | `200000` (₹2,000) | Rolling 24-hour (`Date.now() - 86_400_000`) paid top-up cap (`wallet.service.ts:331-339`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `minorTopUpAllowed` | `boolean` | `false` | Allows under-18 / no-DOB top-up when `true`; blocks minors when `false` (`wallet.service.ts:323-329`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `redemptionsEnabled` | `boolean` | `true` | Allows `/v1/wallet/redeem` | `IMPLEMENTED_SOURCE_VERIFIED` |
| `upiPayoutsEnabled` | `boolean` | **`false`** | Secondary gate (with `policy.money.cashRewardsEnabled`) for `UPI_CASH` catalog & redemptions | `IMPLEMENTED_SOURCE_VERIFIED` |
| `maxRedemptionsPerDay` | `int [1..50]` | `3` | IST daily redemption limit (`wallet.service.ts:496-499`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `minRedemptionCoins` | `int [0..1M]` | `0` | Minimum `wallet.available` coins required to initiate any redemption (`L487, 521`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `duelWinCoins` | `int [0..10000]` | `0` | Earned coins per free human-vs-human duel win (`duels.service.ts:179`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `tournamentPrizesAsCoins` | `boolean` | **`false`** | Allows `PAY_COINS` prize disbursement on finalized tournament results (`results.service.ts:214`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `autoApproveBelowCoins` | `int [0..1M]` | `0` | Auto-fulfills `VOUCHER` redemptions `<=` threshold (`wallet.service.ts:550`); ignored for `UPI_CASH` | `IMPLEMENTED_SOURCE_VERIFIED` |

### 3.6 `referral.settings` (`public: true`, `config.ts:414-436`)
| Field | Zod Type / Bounds | Default | Consumer(s) & Behavior | Status |
|---|---|---|---|---|
| `enabled` | `boolean` | **`true`** | Gates invite bonuses & 3-tier commissions (`referral.service.ts`, `auth.service.ts`, `wallet.service.ts`) | `IMPLEMENTED_AND_TEST_VERIFIED` |
| `tierAPercent` / `tierBPercent` / `tierCPercent` | `number [0..100]` | `3` / `2` / `1` | 3-tier withdrawal commission % on `UPI_CASH` fulfillment (`wallet.service.ts:741-755`) | `IMPLEMENTED_AND_TEST_VERIFIED` |
| `signupBonusCoins` | `int [0..10000]` | `50` | Invitee earned coins on register / onboard / claim (`GAME_REWARD`) | `IMPLEMENTED_AND_TEST_VERIFIED` |
| `referrerSignupBonusCoins` | `int [0..10000]` | `25` | Referrer earned coins on friend's register / onboard / claim | `IMPLEMENTED_AND_TEST_VERIFIED` |
| `minWithdrawalForCommissionPaise` | `int [0..1M]` | `1000` (₹10) | Minimum `UPI_CASH` `costPaise` required to emit upline commissions | `IMPLEMENTED_AND_TEST_VERIFIED` |

### 3.7 `duels.paid` (`public: true`, `config.ts:460-478`) & `duels.bots` (`public: false`, `config.ts:108-168`)
| Key.Field | Zod Type / Bounds | Default | Consumer(s) & Behavior | Status |
|---|---|---|---|---|
| `duels.paid.enabled` | `boolean` | **`false`** | Master toggle for Arena Coin Duels tab & endpoints | `IMPLEMENTED_AND_TEST_VERIFIED` |
| `duels.paid.entrySource` | `'EARNED_ONLY' \| 'EARNED_FIRST' \| 'ANY'` | `'ANY'` | Controls adult coin bucket priority; minors/no-DOB forced `'EARNED_ONLY'` | `IMPLEMENTED_AND_TEST_VERIFIED` |
| `duels.paid.minorsAllowed` | `boolean` | `true` | Allows under-18s (with guardian consent & earned coins) to join paid duels | `IMPLEMENTED_AND_TEST_VERIFIED` |
| `duels.paid.waitMinutes` | `int [1..120]` | `10` | Refund timeout waiting in lobby | `IMPLEMENTED_AND_TEST_VERIFIED` |
| `duels.paid.readySeconds` | `int [30..600]` | `90` | Cancel/refund if either matched player fails WS connect | `IMPLEMENTED_AND_TEST_VERIFIED` |
| `duels.paid.maxActiveRoomsPerUser` | `int [1..5]` | `1` | Concurrent active paid room cap | `IMPLEMENTED_SOURCE_VERIFIED` |
| `duels.paid.maxEntriesPerDay` / `maxEntryCoinsPerDay` | `int` | `20` / `1000` | IST daily entry & coin stake caps | `IMPLEMENTED_SOURCE_VERIFIED` |
| `duels.bots.paidEnabled` | `boolean` | **`false`** | Allows `BotPersona` filling unoccupied paid duel rooms | `IMPLEMENTED_BUT_DISABLED` |
| `duels.bots.paidWaitSecondsBeforeBot` | `int [3..120]` | `15` | Seconds player waits before bot fill runs (`duels.gateway.ts`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| `duels.bots.paidFrequencyPercent` | `number [0..1]` | `1.0` | Probability (`100%`) bot joins after wait threshold | `IMPLEMENTED_SOURCE_VERIFIED` |
| `duels.bots.paidWinLossMode` | `'AUTO_TARGET' \| 'FORCE_HUMAN_WIN' \| 'FORCE_BOT_WIN' \| 'SKILL_ONLY'` | `'AUTO_TARGET'` | Bot difficulty/outcome control in paid bot duels | `IMPLEMENTED_SOURCE_VERIFIED` |
| `duels.bots.paidTargetWinRate` / `paidMaxConsecutiveWins` | `[0..1]` / `[1..10]` | `0.40` / `2` | Target 40% bot wins (60% human win) & max loss-streak cap | `IMPLEMENTED_SOURCE_VERIFIED` |
| `duels.bots.defaultPaidBalance` | `int [0..100000]` | `1000` | Starting virtual balance assigned to new bot personas | `IMPLEMENTED_SOURCE_VERIFIED` |

### 3.8 `gamification.coins` (`public: true`, `config.ts:479-508`) & `features.flags` (`public: true`, `config.ts:87-107`)
| Key.Field | Zod Type / Bounds | Default | Consumer(s) & Behavior | Status |
|---|---|---|---|---|
| `gamification.coins.enabled` | `boolean` | **`false`** | Enables check-in, milestones, level-up, mission coin grants (`GameCoinsService`) | `IMPLEMENTED_AND_TEST_VERIFIED` |
| `gamification.coins.dailyRewards` | `int[7]` | `[0,0,0,0,0,0,0]` | 7-day cycle streak rewards | `IMPLEMENTED_AND_TEST_VERIFIED` |
| `gamification.coins.streakMilestones` | `array({days, coins}) <= 12` | `[]` | One-time per streak-run milestone grants | `IMPLEMENTED_SOURCE_VERIFIED` |
| `gamification.coins.levelUpCoinsBase` / `Max` | `int [0..1000]` / `[0..10000]` | `0` / `0` | `min(base * level, max)` per new XP level reached | `IMPLEMENTED_SOURCE_VERIFIED` |
| `gamification.coins.missionCoins` / `xpPerLevel` / `dailyEarnCap` | `int` | `0` / `100` / `0` | Mission bonus & IST daily earn cap (`0` = no cap when enabled!) | `IMPLEMENTED_AND_TEST_VERIFIED` |
| `features.flags.store` / `tournaments` / `duels` | `boolean` | `true` | Top-level mobile navigation & module availability | `IMPLEMENTED_SOURCE_VERIFIED` |
| `features.flags.leaderboards` | `boolean` | `false` | Toggles leaderboard vs promotional spotlight (`Settings.tsx:47`) | `IMPLEMENTED_SOURCE_VERIFIED` |

---

## 4. Verification Status & Related Documents

- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH` confidence).
- **Related Documents:** [BUSINESS-MODEL-OVERVIEW.md](./BUSINESS-MODEL-OVERVIEW.md), [BUSINESS-RISKS-AND-DEPENDENCIES.md](./BUSINESS-RISKS-AND-DEPENDENCIES.md).
