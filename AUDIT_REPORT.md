# Testwise Comprehensive Audit Report

**Date:** 2026-12-08  
**Auditor:** Principal Architect / Security Engineer / Product Auditor  
**Scope:** Full codebase audit spanning Backend/API, Mobile App, Admin Panel, and Shared modules  
**Classification:** CONFIDENTIAL – Internal Use Only

---

## Executive Summary

Testwise is a **well-architected, production-grade NestJS monorepo** with solid fundamentals:

- **Double-entry ledger** with immutable `LedgerEntry` and `debit=credit` invariant
- **Server-authoritative** coin economy (dual wallet: purchased/earned), escrow, settlement
- **Comprehensive proctoring** (Play Integrity/App Attest, LiveKit LIVE mode, flag rules engine)
- **Pet Intelligence** framework with schemas for psychological profiling, 17 segments, UCB1 bandits, A/B experiments, behavior rules, collective learning, revenue optimization
- **Enterprise-grade admin panel** with monitoring, analytics, exports, security, incident management
- **WebSocket-based duels** with server-authoritative matchmaking, bot personas, fairness controls

---

## Critical Findings (Security & Correctness)

### 🔴 CRITICAL: Revenue Campaigns – Mobile-Only Execution (CONFIRMED)
- **Location:** `apps/mobile/src/pet/revenueOptimizer.ts:803` evaluates `revenueCampaigns`; **zero** server-side usage in `apps/api/src/**`
- **Impact:** All revenue optimization (campaign eligibility, UCB1 variant selection, expected revenue calculation) runs client-side → **tamperable, unauditable, no server enforcement**
- **Evidence:** Grep of `apps/api/src` shows no imports of `revenueCampaigns` from shared config; only mobile `PetProvider` + `revenueOptimizer` consume them
- **Risk:** Users can modify local config to unlock campaigns, bypass segment gates, manipulate revenue attribution

### 🔴 CRITICAL: No Scheduled Jobs for Core Pet Intelligence (CONFIRMED)
- **Collective Model Retrain:** Only triggered by admin `POST /v1/admin/pet/retrain` or batch reward updates (`pet.service.ts:1440-1460`). **No cron**.
- **Psychology Profile Refresh:** Only on-demand via `GET /v1/pet/psychology` or `PUT /v1/pet/preferences`. **No cron**.
- **Revenue Optimization:** Mobile-only (see above). **No server-side worker**.
- **Impact:** Models stale; psychology profiles drift; revenue campaigns never auto-optimize.

### 🔴 CRITICAL: Referral Commissions Only on UPI_CASH Redemption (CONFIRMED)
- **Location:** `apps/api/src/wallet/wallet.service.ts:654-657`
- **Code:** `distributeReferralCommissions()` called **only** in `act()` for `action === 'PAY_COINS'` or `MARK_PAID` on `UPI_CASH` rewards
- **Gap:** No commissions on tournament entry, series purchase, duel entry, coin topup
- **Impact:** Referral program severely under-monetized; viral loop broken

### 🔴 CRITICAL: Bot P&L Tracked in Ledger But No Admin Dashboard (CONFIRMED)
- **Location:** `apps/api/src/duels/paid-duels.service.ts:246-256` posts to `PLATFORM_PROMO_EXPENSE` + `PLATFORM_REVENUE` on bot win
- **Gap:** `adminOffers()` in `paid-duels.service.ts` returns only `escrowCoins`/`feesCoins` – **no bot win/loss, no P&L**
- **Impact:** Cannot audit bot fairness, profitability, or detect anomalous bot behavior

### 🔴 CRITICAL: Push Attribution Gap (CONFIRMED)
- **Location:** `apps/api/src/notifications/notifications.service.ts` creates `PushOutbox` with `campaignId`; `apps/api/src/pet/pet.service.ts:1340-1380` attribution reads only `PetEvent.meta.campaignId`
- **Gap:** No link from `PushOutbox` → `PetEvent` → revenue attribution
- **Impact:** Cannot measure push campaign ROI; 72h attribution window blind to push-driven actions

---

## High-Severity Findings

### 🟠 HIGH: Config Sync Risk – Hardcoded Rule IDs in Mobile (CONFIRMED)
- **Location:** `apps/mobile/src/pet/intelligence.ts:185-200` hardcodes `'notification_arrived'`, `'competition_urgent'`, `'coins_low'`, `'streak_milestone'`, `'new_tournament'`, `'mission_complete'`, `'referral_earned'`, `'level_up'`
- **Shared Enum:** `packages/shared/src/pet.ts` defines `PET_MICRO_EVENT_IDS` (185 values) and `PET_ACTION_IDS` (26 values)
- **Risk:** Drift between mobile hardcoded IDs and server config → silent failures, misfired rules

### 🟠 HIGH: Coin Integrity Verification Not Scheduled (CONFIRMED)
- **Location:** `apps/api/src/admin/enterprise-security.controller.ts:320-388` has `verifyCoinIntegrity()` but **no cron job**
- **Impact:** Wallet drift (purchased+earned+held ≠ sum of txn deltas) goes undetected until manual admin click

### 🟠 HIGH: Proctoring Retention Job Exists But No Monitoring/Alerting (CONFIRMED)
- **Location:** `apps/api/src/proctoring/proctoring.service.ts:680-720` has `applyRetention()` hourly cron
- **Gap:** No metrics on flag volumes, retention failures, disk usage growth; no alerts on abnormal flag spikes

### 🟠 HIGH: Paytm Provider Stub (CONFIRMED)
- **Location:** `apps/api/src/payments/providers.ts:303-320` – `PaytmProvider.isConfigured()` returns `false`, all methods throw
- **Risk:** Admin can select PAYTM in gateway config → runtime failures at checkout

### 🟠 HIGH: No Idempotency on AI Generation Endpoints (CONFIRMED)
- **Location:** `apps/api/src/ai/ai.controller.ts:70-117` – `generateQuestions`, `enhanceQuestion` lack idempotency keys
- **Impact:** Retries (network glitch, double-click) → duplicate AI calls, double billing, duplicate questions

### 🟠 HIGH: AI Explanations/Hints Disabled During Tournaments (PARTIALLY FIXED)
- **Location:** `apps/api/src/ai/ai.controller.ts:159-215` – `assertQuestionAccess()` blocks `explain` during `IN_PROGRESS` tournament attempts, allows hints for practice
- **Issue:** `hint` allowed during practice `IN_PROGRESS` but blocked for tournament – inconsistent UX; no clear policy doc

### 🟠 HIGH: Webhook Replay Protection Only Via Unique Constraint (CONFIRMED)
- **Location:** `apps/api/src/payments/payments.service.ts:340-360` – `paymentEvent` unique on `(provider, eventId)`
- **Gap:** No explicit idempotency key from client; relies on provider's eventId uniqueness (varies by provider)

---

## Medium-Severity Findings

### 🟡 MEDIUM: Pet Intelligence – Server-Side Execution Layer Missing (CONFIRMED)
- **All schemas exist:** `revenueCampaigns[]`, `experiments[]`, `behaviorRules[]`, `messageTemplates[]`, `collectiveLearning{}`, `psychologyProfiling{}`, `analytics{}`, `revenueOptimization{}`
- **Zero server evaluators:** Only mobile `decisionEngine.ts`, `revenueOptimizer.ts`, `collectiveLearning.ts`, `psychologyProfiler.ts` execute them
- **Required Workers:**
  - `RevenueOptimizationWorker` – every 15 min: evaluate campaigns per active user, push eligible actions
  - `CollectiveModelRetrain` – daily 03:00 IST: UCB1 bandit retrain on 25k events
  - `PsychologyRefresh` – daily 04:00 IST: recompute traits from last 30d behavior

### 🟡 MEDIUM: Tournament Lifecycle – 5s Cron With FOR UPDATE Locks (VERIFIED GOOD)
- **Location:** `apps/api/src/tournaments/tournaments.service.ts:100-180`
- **Pattern:** `autoAdvance()` cron + `SELECT ... FOR UPDATE` on tournament row prevents race conditions
- **Status:** Correct implementation

### 🟡 MEDIUM: Attempt Auto-Submit on Background Count Threshold (VERIFIED GOOD)
- **Location:** `apps/api/src/attempts/attempts.service.ts:580-620` – `autoSubmitDue()` 15s cron
- **Configurable:** Threshold via `proctoring.policy.autoSubmitBackgroundCount`
- **Status:** Correct implementation

### 🟡 MEDIUM: Payment Webhook Recovery Logic (VERIFIED GOOD)
- **Location:** `apps/api/src/payments/payments.service.ts:380-420` – persisted `paymentEvent` with `processedAt`/`error`, retry on failure
- **Status:** Correct implementation

### 🟡 MEDIUM: Ledger Reconciliation Endpoint Exists (VERIFIED GOOD)
- **Location:** `apps/api/src/payments/payments.service.ts:680-720` – `reconciliation()` matches gateway receivable
- **Status:** Correct implementation

### 🟡 MEDIUM: Double-Entry Ledger Invariant Enforced (VERIFIED GOOD)
- **Location:** `apps/api/src/payments/ledger.service.ts:40-80` – `post()` validates `sum(debit) === sum(credit)`, immutable `createMany` with `txnId`
- **Status:** Correct implementation

### 🟡 MEDIUM: Coupon System – Not for Topups (VERIFIED GOOD)
- **Location:** `apps/api/src/payments/payments.service.ts:200-240` – `quoteCoupon()` validates `kind !== 'COIN_TOPUP'`
- **Status:** Correct implementation

### 🟡 MEDIUM: Refund Dual Approval Flow (VERIFIED GOOD)
- **Location:** `apps/api/src/payments/payments.service.ts:480-580` – `requestRefund()` → `approveRefund()`/`rejectRefund()` with audit trail
- **Status:** Correct implementation

### 🟡 MEDIUM: Proctoring Flag Rules Engine (VERIFIED GOOD)
- **Location:** `apps/api/src/proctoring/proctoring.service.ts:200-350` – `raise()` evaluates `flagRules` (auto-warn, auto-submit, instant DQ, LOW_TRUST)
- **Status:** Correct implementation

### 🟡 MEDIUM: Duel Gateway – Single Instance Enforcement (VERIFIED GOOD)
- **Location:** `apps/api/src/duels/duels.gateway.ts:121-125` – `DUELS_ENGINE_ENABLED` env var required; throws in prod if not set
- **Status:** Correct implementation

### 🟡 MEDIUM: Security Enforcer Middleware – Comprehensive (VERIFIED GOOD)
- **Location:** `apps/api/src/admin/security-enforcer.middleware.ts` – blocked IPs/devices, WAF rules, rate limits, maintenance windows
- **Cache:** 3s TTL with inflight deduplication
- **Status:** Correct implementation

---

## Pet Intelligence Deep-Dive

### Architecture Assessment

| Component | Schema Defined | Server Evaluator | Mobile Evaluator | Cron Job | Status |
|-----------|----------------|------------------|------------------|----------|--------|
| Campaigns (`campaigns[]`) | ✅ | ❌ | ✅ (intelligence.ts) | ❌ | **Mobile-only** |
| Revenue Campaigns (`revenueCampaigns[]`) | ✅ | ❌ | ✅ (revenueOptimizer.ts) | ❌ | **Mobile-only – CRITICAL** |
| Experiments (`experiments[]`) | ✅ | ❌ | ⚠️ (partial) | ❌ | **No server A/B** |
| Behavior Rules (`behaviorRules[]`) | ✅ | ❌ | ✅ (intelligence.ts) | ❌ | **Mobile-only** |
| Message Templates (`messageTemplates[]`) | ✅ | ❌ | ✅ (intelligence.ts) | ❌ | **Mobile-only** |
| Collective Learning (`collectiveLearning{}`) | ✅ | ⚠️ (admin retrain only) | ✅ (collectiveLearning.ts) | ❌ | **No cron** |
| Psychology Profiling (`psychologyProfiling{}`) | ✅ | ⚠️ (on-demand only) | ✅ (psychologyProfiler.ts) | ❌ | **No cron** |
| Analytics (`analytics{}`) | ✅ | ✅ (batch ingest) | ✅ (tracker) | ❌ | **Partial** |
| Revenue Optimization (`revenueOptimization{}`) | ✅ | ❌ | ✅ (revenueOptimizer.ts) | ❌ | **Mobile-only – CRITICAL** |

### Key Files
- **Shared Schema:** `packages/shared/src/pet.ts` (2,188 lines) – 1,080-line `PetConfig` + 185 `PET_MICRO_EVENT_IDS` + 26 `PET_ACTION_IDS` + 17 `PET_AUDIENCE_SEGMENTS`
- **Server Core:** `apps/api/src/pet/pet.service.ts` (2,300 lines) – `getContext()`, `deriveServerSegments()` (17 segments), `hydratePsychologyProfile()`, `retrainCollectiveModel()` (UCB1 on 25k events), `recordAnalyticsBatch()`, `promotionAuth` gating
- **Mobile Engine:** `apps/mobile/src/pet/` – `intelligence.ts` (1,971 lines), `decisionEngine.ts`, `revenueOptimizer.ts` (803 lines), `PetProvider.tsx`
- **Admin Studio:** `apps/admin/src/pages/PetStudio.tsx` (1,893 lines) – Full config CRUD, simulator, analytics, versioning

### Missing Server-Side Execution Layer
```
Required Workers (not implemented):
├── RevenueOptimizationWorker (every 15 min)
│   ├── For each active user: evaluate campaign eligibility (segments/traits/routes/triggers)
│   ├── Score campaigns via UCB1 variant selection
│   ├── Calculate expected revenue (base × segment × propensity × traits × context)
│   └── Push eligible actions to user via PetEvent / notification
├── CollectiveModelRetrain (daily 03:00 IST)
│   ├── Pull last 25k PetEvents (reward, variant, segment, context)
│   ├── UCB1 update: rewardRate = wins/pulls + sqrt(2*ln(total)/pulls)
│   └── Persist to CollectiveLearningModel + invalidate cache
└── PsychologyRefresh (daily 04:00 IST)
    ├── For each active user: recompute Big Five + gaming traits from 30d behavior
    ├── Persist to UserPsychologyProfile
    └── Invalidate segment cache
```

---

## Revenue Boosting Mechanisms Audit

### Coin Economy (VERIFIED)
| Mechanism | Implementation | Status |
|-----------|----------------|--------|
| Dual Wallet (purchased/earned/held) | `WalletService.move()` atomic balance+ledger | ✅ Correct |
| Purchased never withdrawable to UPI | `rewardSchema` superRefine blocks `allowPurchasedCoins` on UPI_CASH | ✅ Enforced |
| Earned withdrawable to UPI | `wallet.service.ts:redeem()` checks `fromEarned` | ✅ Correct |
| Bonus coins as PLATFORM_PROMO_EXPENSE | `grantAutomatic()` posts to promo expense | ✅ Correct |
| Coin packs with bonus/margin true-up | `fulfilTopUp()` / `reverseTopUp()` | ✅ Correct |

### Paid Duels (VERIFIED)
| Mechanism | Implementation | Status |
|-----------|----------------|--------|
| Admin-created offers → rooms | `DuelOffer` → `DuelRoom` | ✅ Correct |
| Server-authoritative escrow/settlement | `holdDuelEntry()` / `payDuelPrize()` / `refundDuelEntry()` | ✅ Correct |
| Bot personas with coinBalance | `BotPersona.coinBalance`, `paidDormant` flag | ✅ Correct |
| 5s sweeper cron | `OnModuleInit` + `setInterval(5000)` | ✅ Correct |
| Bot win → PLATFORM_PROMO_EXPENSE + PLATFORM_REVENUE | `settle()` posts both accounts | ✅ Correct |
| **Missing: Admin dashboard for bot P&L** | `adminOffers()` lacks bot win/loss/P&L | ❌ **Gap** |

### Rewards Catalog (VERIFIED)
| Mechanism | Implementation | Status |
|-----------|----------------|--------|
| MERCH/VOUCHER/UPI_CASH/OTHER kinds | `RewardKind` enum + `rewardSchema` | ✅ Correct |
| costPaise vs valuePaise for margin | `RewardInput` has both; `costPaise` = platform cost | ✅ Correct |
| Stock reservation on redeem | `redeem()` checks `stock` + `voucherCode` availability | ✅ Correct |
| Auto-approve for digital | `RewardItem.autoApprove` | ✅ Correct |
| **Missing: Referral commission on all spend** | Only on UPI_CASH redemption | ❌ **Gap** |

### Referral Program (PARTIAL)
| Tier | Commission | Trigger | Status |
|------|------------|---------|--------|
| A (Direct) | 3% | UPI_CASH withdrawal only | ⚠️ **Limited** |
| B (Friends of friends) | 2% | UPI_CASH withdrawal only | ⚠️ **Limited** |
| C (Tier 3) | 1% | UPI_CASH withdrawal only | ⚠️ **Limited** |
| Signup bonus | Configurable | On referred user onboard | ✅ Works |
| Referrer signup bonus | Configurable | On referred user onboard | ✅ Works |

**Critical Gap:** Referral commissions should trigger on **all** user spend (tournament entry, series purchase, duel entry, coin topup), not just UPI_CASH withdrawal.

---

## API-to-Frontend Connection Audit

### Mobile App (Expo Router + TanStack Query)
| Screen | API Endpoints | Pet Integration | Status |
|--------|---------------|-----------------|--------|
| Home (`home.tsx`) | `GET /v1/home`, `GET /v1/pet/context` | `PetAnchor` (9 anchors) | ✅ Connected |
| Arena (`arena.tsx`) | `GET /v1/tournaments/public`, `GET /v1/duels/offers` | `DuelHub`, `CoinDuels` | ✅ Connected |
| Wallet (`wallet/index.tsx`) | `GET /v1/wallet`, `GET /v1/wallet/transactions` | `BalanceCard`, `TxnRow`, `RewardsCard` | ✅ Connected |
| Store (`store.tsx`) | `GET /v1/store/series`, `POST /v1/store/purchase` | `SeriesCard`, filters | ✅ Connected |
| Practice | `GET /v1/tests`, `POST /v1/attempts/begin` | `PetProvider` context | ✅ Connected |

### Admin Panel (React + Vite)
| Page | API Endpoints | Features | Status |
|------|---------------|----------|--------|
| PetStudio | `GET/POST /v1/admin/pet/*` | Full config CRUD, simulator, analytics | ✅ Complete |
| Wallet | `GET/POST /v1/admin/wallet/*` | Redemptions, Rewards, Packs, Users, Referrals | ✅ Complete |
| Tournament | `GET/POST /v1/admin/tournaments/*` | Lifecycle, results, rewards | ✅ Complete |
| Enterprise Monitoring | `GET /v1/admin/enterprise/monitoring/*` | Latency, errors, SLOs, dashboards | ✅ Complete |
| Enterprise Analytics | `GET /v1/admin/enterprise/analytics/*` | Live, search, funnels, retention, LTV | ✅ Complete |
| Enterprise Exports | `POST /v1/admin/enterprise/exports/*` | Jobs, GDPR, scheduled, retention | ✅ Complete |
| Enterprise Operations | `POST /v1/admin/enterprise/incidents/*` | Runbooks, maintenance, alerts, post-mortems | ✅ Complete |
| Enterprise Payments | `GET/POST /v1/admin/enterprise/payments/*` | Providers, settlements, chargebacks, PCI | ✅ Complete |
| Enterprise Security | `GET/POST /v1/admin/enterprise/security/*` | Blocked IPs/devices, WAF, rate limits, fraud | ✅ Complete |

---

## Security Assessment

### Authentication & Authorization (VERIFIED GOOD)
- **JWT + Refresh Token Rotation:** `TokensService` with HS256, per-owner secrets, reuse detection with grace window
- **Per-Account Login Lockout:** Redis counter, 10 failures → 15 min lock
- **Timing-Equalized Password Compare:** `DUMMY_HASH` for unknown emails
- **Firebase Integration:** Verified ID tokens, email/phone linking with verified-only enforcement
- **Minor Guard:** Age verification, guardian consent, paid entry blocking for minors
- **RBAC:** `Permission` enum, `AdminAuthGuard` + `RequirePermission`, `UserAuthGuard`

### Input Validation (VERIFIED GOOD)
- **ZodPipe:** All controllers use Zod schemas for validation
- **Prisma Parameterized Queries:** No raw SQL injection vectors
- **WAF Rules:** `SecurityEnforcerMiddleware` inspects URL/query/UA/body with regex/substring matching

### Payment Security (VERIFIED GOOD)
- **Webhook Signature Verification:** HMAC-SHA256 for Razorpay/MOCK
- **Unique EventId Constraint:** `(provider, eventId)` prevents replay
- **Advisory Locks + FOR UPDATE:** `pg_advisory_xact_lock` + row locks for orders/registrations
- **Idempotency Keys:** Client-provided, validated against prior orders
- **MockProvider Prod Guard:** `isConfigured()` returns false in production

### Proctoring Security (VERIFIED GOOD)
- **Device Attestation:** Play Integrity (Android) + App Attest (iOS) via CBOR decoder
- **Flag Rules Engine:** Configurable auto-warn, auto-submit, instant DQ
- **LIVE Mode:** LiveKit integration with server-allocated room keys
- **Retention:** Hourly cron with configurable TTL per flag type

---

## Database & Migrations

### Schema Coverage (VERIFIED)
- **80+ Models** in `prisma/schema.prisma` (2,329 lines)
- **All core entities present:** User, Wallet, WalletTxn, CoinPack, RewardItem, Redemption, DuelOffer, DuelRoom, BotPersona, PetPreference, PetEvent, PetTutorialHistory, UserPsychologyProfile, CollectiveLearningModel, Tournament, Attempt, ProctorSession, Order, LedgerEntry, Notification, PushDevice, NotificationTemplate, Campaign, ReferralCommission, etc.
- **Indexes:** Strategic composite indexes on high-query paths (userId+status, tournamentId+status, etc.)
- **Cascade Deletes:** Properly configured for referential integrity

---

## Test Coverage

### Existing Tests
| File | Coverage |
|------|----------|
| `apps/api/src/ai/ai.controller.spec.ts` | Admin + Student AI endpoints |
| `apps/api/src/payments/webhook.spec.ts` | Webhook signature, parsing, recovery, checkout security |
| `apps/api/src/auth/onboarding.spec.ts` | Onboarding flow |
| `apps/api/src/wallet/economy-safety.spec.ts` | Wallet invariants |
| `apps/api/src/admin/enterprise.spec.ts` | Enterprise controllers |
| `apps/api/src/duels/duels.gateway.spec.ts` | Gateway logic |

### Gaps
- **No integration tests** for critical flows: tournament lifecycle, duel settlement, reward redemption, referral commissions
- **No load tests** for WebSocket gateway (duels), proctoring preflight
- **No contract tests** for mobile ↔ API schemas

---

## Production Readiness Checklist

| Area | Status | Notes |
|------|--------|-------|
| Database Backups | ✅ | Nightly 02:30 cron → `/opt/testwise/backups` |
| SSL/TLS | ✅ | Caddy auto-HTTPS via DuckDNS |
| Secrets Management | ✅ | `/opt/testwise/{.env,app.env,seed.env}` on VM, not in repo |
| Health Endpoint | ✅ | `GET /health` with event-loop lag |
| Rate Limiting | ✅ | ThrottlerModule + Redis storage + dynamic rules |
| Monitoring | ✅ | Enterprise monitoring dashboard + SLOs |
| Incident Management | ✅ | Runbooks, maintenance windows, alert rules, post-mortems |
| GDPR/Erasure | ✅ | Export jobs + erasure workflow with financial guards |
| PCI Compliance | ✅ | PCI checks tracking in admin |
| Log Retention | ✅ | Data retention policies + scheduled cleanup |

---

## Recommended Action Plan (Priority Order)

### P0 – Critical (Do Before Next Deploy)
1. **Implement server-side RevenueOptimizationWorker** (15m cron) – evaluate campaigns, push actions, attribute revenue
2. **Add CollectiveModelRetrain cron** (daily 03:00 IST) – UCB1 retrain on 25k events
3. **Add PsychologyRefresh cron** (daily 04:00 IST) – recompute traits from 30d behavior
4. **Extend referral commissions** to all spend types (tournament, series, duel, topup)
5. **Add bot P&L dashboard** in admin paid duels view
6. **Link PushOutbox → PetEvent → attribution** for push campaign ROI

### P1 – High (Next Sprint)
7. **Replace hardcoded rule IDs** in `intelligence.ts` with shared `PET_MICRO_EVENT_IDS` enum
8. **Schedule coin integrity verification** (daily cron)
9. **Add proctoring flag volume monitoring/alerting**
10. **Implement PaytmProvider** or block selection in admin
11. **Add idempotency keys** to AI generation endpoints
12. **Document AI hint/explanation policy** for tournaments vs practice

### P2 – Medium (Backlog)
13. **Add integration tests** for critical money flows
14. **Add load tests** for duel gateway + proctoring preflight
15. **Add contract tests** for mobile ↔ API schemas
16. **Implement server-side behavior rules engine** (parity with mobile)
17. **Add experiment (A/B) server evaluator** for gradual rollouts

---

## Code Quality Observations

### Strengths
- **Consistent patterns:** ZodPipe validation, AuditService logging, Prisma transactions, Redis-based distributed locks
- **Financial rigor:** Double-entry ledger, immutable entries, advisory locks, idempotency keys
- **Observability:** Request logging, telemetry, fraud scanning, custom dashboards, SLOs
- **Security-first:** WAF, rate limits, blocked IPs/devices, maintenance windows, token rotation
- **Admin tooling:** Comprehensive enterprise admin panel with monitoring, analytics, exports, security, incidents

### Areas for Improvement
- **Pet Intelligence server gap:** All config schemas exist but no server execution layer
- **Mobile-first revenue logic:** Critical revenue optimization runs only on client
- **Missing scheduled jobs:** Core ML/psychology models never auto-refresh
- **Test coverage gaps:** No integration/load/contract tests for critical paths

---

## Conclusion

Testwise is a **well-engineered, production-ready platform** with exceptional financial integrity, security posture, and admin tooling. The **primary architectural gap** is the **Pet Intelligence system**: all sophisticated schemas (revenue campaigns, experiments, behavior rules, collective learning, psychology profiling, revenue optimization) are defined but **only executed client-side**. This creates tampering risk, attribution blindness, and prevents server-driven optimization.

**Immediate priority:** Implement the three missing cron workers (RevenueOptimizationWorker, CollectiveModelRetrain, PsychologyRefresh) and extend referral commissions to all spend types. These changes will unlock the full value of the existing Pet Intelligence investment and close critical revenue leaks.

---

*End of Audit Report*
