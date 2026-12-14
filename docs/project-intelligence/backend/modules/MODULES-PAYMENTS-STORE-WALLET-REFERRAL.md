# Payments, Store, Wallet, Referral, Paid Duels & Engagement Modules

- **Title:** Backend Module Architecture: Competition Commerce, Payments, Wallet, Referrals & Gamification
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED` *(14 unit test suites / 101 mocked tests passed)*
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This backend engineering dossier covers the internal NestJS module wiring (`AppModule`, `CoreModule`, `CompetitionModule`, `WalletModule`, `DuelsModule`, `TournamentsModule`, `AdminModule`), every service, controller route, RBAC permission, cron job, database lock, and unit test suite across Testwise's monetization and financial engine.

### Source Files Inspected

| Module / Directory | Files Inspected & Exact Line Ranges |
|---|---|
| `apps/api/src/app.module.ts` | `1–220` |
| `apps/api/src/payments/` | `payments.service.ts` (`1–721`), `providers.ts` (`1–320`), `ledger.service.ts` (`1–78`), `ledger.spec.ts` (`1–15`), `single-flight.spec.ts` (`1–29`), `webhook.spec.ts` (`1–459`) |
| `apps/api/src/wallet/` | `wallet.controller.ts` (`1–307`), `wallet.service.ts` (`1–861`), `topup-snapshot.ts` (`1–11`), `economy-safety.spec.ts` (`1–232`) |
| `apps/api/src/store/` | `store.service.ts` (`1–1,721`), `store-marketplace.spec.ts` (`1–538`), `purchase-replay.spec.ts` (`1–19`) |
| `apps/api/src/referral/` | `referral.controller.ts` (`1–37`), `referral.service.ts` (`1–292`), `referral-graph.ts` (`1–16`), `referral-graph.spec.ts` (`1–7`), `referral.service.spec.ts` (`1–203`) |
| `apps/api/src/duels/` | `paid-duels.service.ts` (`1–467`), `paid-economy.spec.ts` (`1–103`), `duels.service.ts` (`1–405`), `duels.gateway.ts` (`1–892`), `duels.controller.ts` (`1–163`) |
| `apps/api/src/tournaments/` & `results/` | `registrations.service.ts` (`1–259`), `registration-consistency.spec.ts` (`1–42`), `tournaments.service.ts` (`1–459`), `tournaments.controller.ts` (`1–76`), `results.service.ts` (`1–396`), `reward-consistency.spec.ts` (`1–41`) |
| `apps/api/src/engagement/` | `game-coins.service.ts` (`1–116`), `engagement.services.ts` (`1–95`), `rewards.spec.ts` (`1–78`) |
| `apps/api/src/admin/` & Root Specs | `admin-ops.controller.ts` (`1–500`), `enterprise-payments.controller.ts` (`1–274`), `enterprise-analytics.controller.ts` (`1–746`), `services/monitoring.service.ts` (`1–1,033`), `student.controller.ts` (`1–425`), `public.controller.ts` (`1–85`), `commerce-concurrency.spec.ts` (`1–169`) |

---

## 2. NestJS Module Wiring & Dependency Topology (`app.module.ts:107-184`)

```mermaid
flowchart TB
    CORE["@Global CoreModule\n(LedgerService, WalletService, GameCoinsService,\nXpService, MissionsService, AppConfigService, Prisma, Redis)"]
    COMP["CompetitionModule\n(PaymentsService, StoreService, RegistrationsService,\nResultsService, AttemptsService, TestsService)"]
    WAL["WalletModule\n(WalletController, AdminWalletController,\nReferralController, ReferralService)"]
    DUEL["DuelsModule\n(DuelsService, DuelsGateway, PaidDuelsService)"]
    TOURN["TournamentsModule\n(TournamentsService)"]
    ADM["AdminModule\n(EnterprisePaymentsController, MonitoringService,\nEnterpriseAnalyticsController)"]

    CORE --> COMP
    COMP --> WAL
    CORE --> DUEL
    COMP --> TOURN
    COMP --> ADM
```

Notice that **no separate `PaymentsModule` or `StoreModule` file exists**: `PaymentsService`, `StoreService`, `RegistrationsService`, `ResultsService`, and `AdminStoreController` / `AdminFinanceController` / `AdminResultsController` all live inside `CompetitionModule` (`app.module.ts:130-135`), while student Store/Order/Payment endpoints live in `StudentController` (`student.controller.ts:37-296`) and webhooks in `PublicController` (`public.controller.ts:16-22`).

---

## 3. Service Responsibilities & Internal Concurrency Controls

### 3.1 `PaymentsService`, `LedgerService` & Providers (`apps/api/src/payments/`)
- **`PaymentsService` (`payments.service.ts:1-721`):**
  - `createOrder` (`L156-204`): Real-money gateway orders (`COIN_TOPUP` today). Enforces `singleFlight(order.id)`, generates unique `TW-YYYYMMDD-XXXXXX` receipt, sets `expiresAt`.
  - `createCoinOrder` (`L206-258`): Coin-only settlement (`SERIES_PURCHASE`, `TOURNAMENT_ENTRY`). Quotes coupon atomically (`quoteCoupon`, `L96-135`), rounds up via `paiseToCoins`, burns coins (`wallet.spendForOrder`), posts balanced `LedgerEntry` lines, marks `PAID`.
  - `handleWebhook` (`L310-375`) & `verifyRazorpayPayment` (`L378-440`): Signature verification (`timingSafeEqual`), `PaymentEvent` `(provider, eventId)` replay protection, `applyOutcome` locking `Order FOR UPDATE`.
  - `requestRefund`, `approveRefund`, `rejectRefund`, `processRefund` (`L534-677`): Full refunds only, dual approval above `refundDualApprovalAbovePaise` (₹500), top-up coin hold lock, Razorpay refund execution with rollback on failure.
  - Background Cron (`onModuleInit`, `L61-63`): Calls `expireOrders()` every **`60,000 ms`** under Redis lock `'job:expire-orders'`.
- **`LedgerService` (`ledger.service.ts:1-78`):** Enforces balanced debits = credits, non-negative safe 32-bit integers, across 12 accounts; PostgreSQL trigger `ledger_entry_append_only` prevents updates/deletes.

### 3.2 `WalletService` & `WalletController` (`apps/api/src/wallet/`)
- **`WalletService` (`wallet.service.ts:1-861`):**
  - `move(tx, opts)` (`L55-115`): Central atomic mutation engine (`INSERT ON CONFLICT DO NOTHING` + `SELECT FOR UPDATE` + `wallet_non_negative` constraint + `WalletTxn_idempotencyKey_key` + `wallet_txn_append_only` DB trigger).
  - Handles `earn`, `grantAutomatic`, `holdDuelEntry`, `refundDuelEntry`, `payDuelPrize`, `spendForOrder`, `refundSpend`, `assertCanTopUp` (24h rolling ₹2,000 cap & DOB/minor check), `fulfilTopUp`, `holdTopUpForRefund`, `releaseTopUpRefundHold`, `reverseTopUp`, `redeem` (`FOR UPDATE SKIP LOCKED` voucher reservation), `cancel`, `act`, `distributeReferralCommissions`, `adjust`, `freeze`, `overview`.

### 3.3 `StoreService` (`apps/api/src/store/store.service.ts:1-1,721`)
- Merchandising engine powering `/v1/store/marketplace` (12 dynamic rails), `/v1/store/browse`, `/v1/store/series/:slug`, `resolveSeriesDiscount` (priority + lowest-price tiebreak + `stackWithCoupon`), `purchase` (serially locked with `pg_advisory_xact_lock(hashtextextended(idempotencyKey, 0))` + `User FOR UPDATE`), reviews/bookmarks/views, and full Admin CRUD (`AdminStoreController`).

### 3.4 `ReferralService` & Graph Safety (`apps/api/src/referral/`)
- **`ReferralService` (`referral.service.ts:1-292`):** Manages `TW`+6 code generation, 3-tier aggregate `getStats`, `claim` (`lockReferralGraph` + `assertNoReferralCycle` CTE `LIMIT 1000` + signup/referrer earned bonuses), and `adminStats`.
- **Note (`FIN-005`):** Signup referral bonuses also run inside `AuthService.register` and `AuthService.onboard` (`auth.service.ts:71-114, 255-294`).

### 3.5 `PaidDuelsService`, `DuelsService` & `DuelsGateway` (`apps/api/src/duels/`)
- **`PaidDuelsService` (`paid-duels.service.ts:1-467`):** Room batch management (`DuelOffer`/`DuelRoom`), IST daily limits, minor `EARNED_ONLY` enforcement, `settle` (`human vs human` & `human vs bot`), `cancelRoom`.
- Background Cron (`L48-55`): Runs `sweep()` every **`5,000 ms`** under Redis lock `'job:paid-duels'` to refund timed-out waiting/matched rooms.
- **`DuelsGateway` (`duels.gateway.ts:1-892`):** Socket.IO `/duels` namespace driving live 1v1 gameplay and `fillPaidRoomsWithBots()`.

### 3.6 `RegistrationsService`, `TournamentsService`, `ResultsService`, `GameCoinsService`
- **`RegistrationsService` (`registrations.service.ts:1-259`):** Eligibility verification, capacity lock (`Tournament FOR UPDATE`), FIFO waitlist, coin-only registration, auto-refund cancellations.
- **`ResultsService` (`results.service.ts:1-396`):** Result version generation/finalization + `APPROVE`/`MARK_PAID`/`PAY_COINS`/`WITHHOLD` reward settlements.
- **`GameCoinsService` (`game-coins.service.ts:1-116`):** IST daily check-in, streak milestones, XP level-ups, daily missions, subject to IST `dailyEarnCap`.

---

## 4. Complete HTTP API Endpoint Inventory

| Area | Method & Route | Auth / Guard / Permission | Target Handler |
|---|---|---|---|
| **Wallet (Student)** | `GET /v1/wallet`, `/transactions`, `/packs`, `/rewards`, `/redemptions` | `UserAuthGuard` | `WalletController` |
| **Wallet Actions** | `POST /v1/wallet/topup` (10/60s), `/redeem` (10/60s), `/redemptions/:id/cancel` | `UserAuthGuard` | `WalletController` |
| **Wallet Admin** | `GET/POST/PUT/DELETE /v1/admin/wallet/{overview,packs,rewards,codes,redemptions,shipping.csv,users/:id/adjust\|freeze,transactions}` | `AdminAuthGuard` (`WALLET_READ` / `WALLET_WRITE`) | `AdminWalletController` |
| **Store (Student)** | `GET /v1/store/{marketplace,browse,series,series/:slug,series/:slug/reviews,series/:slug/quote}` | `UserAuthGuard` | `StudentController` |
| **Store Actions** | `POST /v1/store/series/:slug/{view,bookmark,reviews,purchase}`, `GET /v1/me/series` | `UserAuthGuard` | `StudentController` |
| **Store Admin** | `GET/POST/PUT/DELETE /v1/admin/store/{series,coupons,sections,collections,discount-events}` + `grant` | `AdminAuthGuard` (`CONTENT_READ`/`FINANCE_READ`/`STORE_WRITE`) | `AdminStoreController` |
| **Payments & Orders** | `GET /v1/me/orders`, `/me/orders/:id`; `POST /v1/payments/mock/:orderId/pay`, `/razorpay/verify` (20/60s) | `UserAuthGuard` | `StudentController` |
| **Webhooks (Public)** | `POST /v1/payments/webhooks/:provider`; `GET /payment-return`, `/join` | Public (HMAC verified for webhooks) | `PublicController` |
| **Finance Admin** | `GET /v1/admin/finance/{summary,orders,orders/:id,refunds,ledger,webhooks}`; `POST .../orders/:id/refund`, `refunds/:id/{approve,reject}` | `AdminAuthGuard` (`FINANCE_READ` / `FINANCE_WRITE`) | `AdminFinanceController` |
| **Enterprise Payments** | `GET/POST/PATCH /v1/admin/enterprise/payments/{providers/health,analytics,settlements,settlements/:id/reconcile,chargebacks,refunds,refunds/:id/process,pci-compliance}` | `AdminAuthGuard` (`PAYMENTS_READ` / `PAYMENTS_WRITE`) | `EnterprisePaymentsController` |
| **Referrals** | `GET /v1/referral/stats`, `POST /v1/referral/claim` (5/60s), `GET /v1/referral/admin/stats` | `UserAuthGuard` / `AdminAuthGuard (WALLET_READ)` | `ReferralController` |
| **Paid Duels** | `GET /v1/duels/paid`, `POST /v1/duels/paid/offers/:id/join`, `/rooms/:id/leave`; Admin CRUD `/v1/admin/paid-duels/*` | `UserAuthGuard` / `AdminAuthGuard (TOURNAMENT_READ\|WRITE)` | `DuelsController` / `AdminPaidDuelsController` |
| **Rewards / GameCoins** | `GET /v1/me/coin-rewards`, `POST /v1/me/coin-rewards/daily/claim` | `UserAuthGuard` | `StudentController` |

---

## 5. Verification Status (Unit Test Execution Results)

Executed `pnpm --filter @testwise/api test -- --runInBand` across all **14** relevant backend test suites (mocked Prisma/Redis):
- **Passed (`14/14` suites, `101/101` tests, exit code `0`):**
  - `payments/ledger.spec.ts`
  - `payments/single-flight.spec.ts`
  - `payments/webhook.spec.ts`
  - `wallet/economy-safety.spec.ts`
  - `store/store-marketplace.spec.ts`
  - `store/purchase-replay.spec.ts`
  - `referral/referral-graph.spec.ts`
  - `referral/referral.service.spec.ts`
  - `duels/paid-economy.spec.ts`
  - `engagement/rewards.spec.ts`
  - `tournaments/registration-consistency.spec.ts`
  - `results/reward-consistency.spec.ts`
  - `commerce-concurrency.spec.ts`
  - `cms/event-ads.spec.ts`
- **Condition:** All tests run against mocked Prisma/Redis/service boundaries; end-to-end live PostgreSQL trigger/Razorpay integration was **not** executed in this read-only audit.

---

## 6. Related Documents

- [BUSINESS-MODEL-OVERVIEW.md](../../business/BUSINESS-MODEL-OVERVIEW.md)
- [LEDGER-AND-ACCOUNTING.md](../../business/LEDGER-AND-ACCOUNTING.md)
- [BUSINESS-RISKS-AND-DEPENDENCIES.md](../../business/BUSINESS-RISKS-AND-DEPENDENCIES.md)
