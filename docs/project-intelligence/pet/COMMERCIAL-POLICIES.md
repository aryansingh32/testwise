# Pet Commercial Policies, Safety Gates & Ethical / Privacy Assessment

- **Title:** Minor Protection, Opt-Outs, Support/Novice Holds, Balance Gating, Explicit Intents & Dark-Pattern Audit
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (`pet.spec.ts` proves minor/opt-out/cap/ticket compliance; rewarded ads `IMPLEMENTED_BUT_DISABLED` `PET-006`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Independently verifies every commercial guardrail across server (`PetService`), shared (`pet.ts`), mobile (`promotionPolicy.ts`, `revenueOptimizer.ts`, `decisionEngine.ts`, `intent.ts`), and Admin validator (`PetStudio.tsx`), and provides an objective privacy & dark-pattern posture evaluation.

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Role |
|---|---:|---|---|
| `apps/mobile/src/pet/promotionPolicy.ts` | 193 | 1–193 | 36 `commercialRules` & `promotionDecision` |
| `apps/mobile/src/pet/intent.ts` | 65 | 1–65 | Explicit shortfall & payment failure/success bus |
| `apps/mobile/src/pet/revenueOptimizer.ts` | 1,263 | 109–288, 338–399 | Minor, cap, dismissal, wallet gating |
| `apps/api/src/pet/pet.service.ts` | 4,705 | 625–842, 985–995, 1,923–2,115, 2,490–2,605, 3,058–3,065 | Server delivery caps, minor/ticket/wallet/cohort gates |
| `apps/api/src/pet/pet.spec.ts` | 2,130 | 1–2,130 | Automated compliance unit tests |
| `apps/admin/src/pages/PetStudio.tsx` | 3,405 | 1,080–1,193, 1,388–1,431 | Anti-lifetime validator & immediate kill switch |

---

## 2. Commercial Eligibility & Compliance Matrix (`IMPLEMENTED_AND_TEST_VERIFIED`)

`promotionPolicy.ts:5-45` classifies **36** rule IDs into `commercialRules`. Every commercial candidate must pass **both** authoritative server gates (`PetService.getContext()` / `recordDelivery()`) and client mirror checks (`promotionDecision`):

| Guardrail | Server Enforcement (`pet.service.ts`) | Client Mirror (`promotionPolicy.ts` / `revenueOptimizer.ts`) | Exception for Explicit User Intent? |
|---|---|---|---|
| **Emergency Kill Switch** (`enabled=false` or `promotionsEnabled=false`) | Immediately sets `authorized=false` (`promotion_kill_switch`, `L2507`); kill-switch endpoint logs `AuditEvent` (`L811-840`). | Denies all `commercialRules` (`promotions_disabled`, `L100`). | **No** (for promos), though explicit shortfall UI help still runs if `enabled=true` and adult/allowed (`intelligence-check.mjs:339-349`). |
| **User Opt-Out** (`promotionsDisabled=true` / `paused` / `hidden`) | `authorized=false` (`user_opted_out`), plus `'promotions_opted_out'` segment. | `promotionDecision` denies (`user_opt_out`, `L99`). | Explicit `coin_shortfall_detected` / `payment_failed` / `payment_succeeded` can assist (`L84-93`) unless minor/protected route forbids. |
| **Minor Protection** (`isMinor`, DOB, `SCHOOL`, guardian consent) | Computes `minorTopUpAllowed`, `minorPaidEntryAllowed` (`L1923-1973, 2071-2112`); blocks `SHOW_TOPUP_OPTIONS` campaigns (`L2547`), paid duels, paid contests, topup baseline actions. | Blocks topup nudges when `!minorTopUpAllowed` (`promotionPolicy.ts:121-123`) & paid duel/contest offers (`revenueOptimizer.ts:109-125`). | **NEVER bypassed** (`minorTopUpAllowed=false` suppresses even explicit coin shortfall CTA — `intelligence-check.mjs:351-361`). |
| **Protected Routes** (`/exam/*`, `/duels/play`, `/orders/*`, `/wallet/topup`, `/support*`, auth) | `petProtectedRoute()` & `mode === 'blocked'`. | `promotionDecision` blocks (`protected_task` / `blocked_route`, `L96-112`). | **NEVER bypassed** (`promotionPolicy.ts:90`). |
| **Novice Journey Hold** (`testsCompleted === 0`) | Suppresses commercial campaigns (`authorized=false`, `novice_protection` / `beginner_journey`). | Denies commercial rules (`beginner_journey`, `L115`). | **Bypassed** only when user explicitly hits coin shortfall or payment failure/success (`L84-93`). |
| **Open Support Ticket Hold** (`openTicketsCount > 0`) | Sets `authorized=false` (`pending_support`, `L2511`). | Denies commercial rules (`support_pending`, `L117`). | **Bypassed** for explicit payment/shortfall assistance (`L84-93`). |
| **Wallet Frozen & Coin Balance Gating** | Blocks topup/paid actions if `wallet.frozen`; filters campaigns by `[minBalanceCoins, maxBalanceCoins]` (`L2536-2537, 2595`). | Mirrors wallet enabled/balance checks (`revenueOptimizer.ts`). | **NEVER** suggests top-up if wallet top-up disabled/frozen. |
| **Frequency, Cooldown & Dismissal Suppression** | Authoritative DB `PetDelivery` daily/session caps (`recordDelivery` returns `{ allowed: false }`, `L645-695`) + `PetState.suppressedUntil` after `quietAfterDismissals` dismissals (`L780-795`). | Enforces `maxPromotionsPerSession`, `maxPromotionsPerDay`, `dismissalCounts` (`>= quietAfterDismissals`), and `pet:rev_caps:${userId}`. | Explicit intents still respect post-dismissal cooldowns on repeat triggers. |
| **Cohort Holdout** | `petCohort` returns `'control'` (`15%`) when `experiment` contains `'-ab'` -> `authorized=false` (`experiment_holdout_control`, `L2525-2528`). | Checks `ctx.promotionAuth?.cohort !== 'control'` (`PetProvider.tsx:1067`). | Explicit UI help still functions. |
| **Rewarded Ads (`PET-006`)** | Hardcoded `rewardedAds.available: false`, drops `SHOW_REWARDED_AD` (`L2551, 3058`). | `buildRewardedAdAdvice` gives honest unavailable notice. | N/A (`IMPLEMENTED_BUT_DISABLED`). |

---

## 3. Authoritative Attribution & Financial Grounding

Commercial attribution is verified against authoritative server records (`Order`, `Registration`, `DuelRoom`, `Duel`, `Attempt`, `ReferralCommission`) in `PetService.syncRecentAttributions()` (`pet.service.ts:3092-3420`):
- Client `POST /v1/pet/analytics/batch` cannot inject conversions or revenue — `PetService.recordAnalyticsBatch()` explicitly strips `reward`, `revenuePaise`, `revenue`, `conversion` (`pet.service.ts:4239-4285`).
- `COINS` orders are tracked separately (`coinAmount`) from INR cash (`cashPaise`), and processed `Refund`s plus `gatewayFeePercent` (`2%` default) are deducted from net contribution margin (`pet.spec.ts:1500+`).

---

## 4. Objective Ethics, Privacy & Manipulative-Design Review (`PET-012`)

**Positive Safeguards Implemented in Code:**
- Hard blocks for minors, exam/checkout tasks, open support tickets, and novices with 0 tests.
- Silence-first threshold (`silenceThreshold = 12`), quiet hours (`quietHoursStartIst`..`EndIst`), dismissal back-off, explicit opt-outs (`promotionsDisabled`, `paused`, `hidden`), and immediate audited kill switches.
- Pet Studio localization validator (`PetStudio.tsx:1082`) explicitly bans `"lifetime"` / `"आजीवन"` misleading claims and HTML tags across strings/campaigns/templates, matching server grounded copy (`intelligence-check.mjs:224-226`).

**Objective Concerns / Trade-Offs Observed:**
1. **Opt-Out Consent Defaults (`schema.prisma:2561-2562`, `pet.ts:1190-1191`):** Both `personalizationConsent` and `telemetryConsent` default to `true` for all new users (requiring user opt-out in Settings/Pet controls rather than explicit opt-in), though revocation deletes `UserPsychologyProfile`.
2. **Dark-Pattern-Adjacent Psychometric Vocabulary & Categories:** Although `PetContextDto` suppresses secret trait names (`pet.spec.ts:1990`), both server (`pet-training.ts`) and client (`psychologyProfiler.ts`) explicitly compute **`lossAversion`**, **`instantGratification`**, and **`neuroticism`** scores to rank monetization offers (`rankServerRecommendations`), and `MessageTemplate` / `PET_MICRO_EVENT_IDS` formally define categories named **`'urgency'`**, **`'loss_aversion'`**, **`loss_aversion_trigger`**, and **`urgency_countdown`** (`pet.ts:189-190`, `PetStudioPanels.tsx:76-77`). *(No fabricated timers exist in default grounded code, as `formatRealCountdown` reads actual DB `endsAt`, yet the template taxonomy exposes these levers to operators).*
3. **Holdout Naming Trap (`pet.ts:1746-1750`, `PetStudio.tsx:1656`):** Only experiments whose `experiment` ID ends/includes `'-ab'` allocate a 15% control group; default `'companion-v1'` places **100% of users in `'treatment'`**.

---

## 5. Related Documents

- [DECISION-ENGINE.md](./DECISION-ENGINE.md) | [PERSONALIZATION.md](./PERSONALIZATION.md) | [EXPERIMENTS-AND-CAMPAIGNS.md](./EXPERIMENTS-AND-CAMPAIGNS.md) | [ATTRIBUTION-AND-ANALYTICS.md](./ATTRIBUTION-AND-ANALYTICS.md)
