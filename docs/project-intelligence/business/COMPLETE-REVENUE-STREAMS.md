# Complete Revenue Streams Catalog

- **Title:** Complete Revenue Streams & Monetization Channels Catalog
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document audits every potential and implemented monetization, cash-collection, commission, rake, margin, sponsorship, and advertising mechanism across the codebase, classifying each with its exact implementation status, accounting behavior, and revenue-recognition timing.

### Source Files Inspected

- `apps/api/src/payments/payments.service.ts` (1–721)
- `apps/api/src/payments/ledger.service.ts` (1–78)
- `apps/api/src/payments/providers.ts` (1–320)
- `apps/api/src/wallet/wallet.controller.ts` (1–307)
- `apps/api/src/wallet/wallet.service.ts` (1–861)
- `apps/api/src/store/store.service.ts` (1–1,721)
- `apps/api/src/tournaments/registrations.service.ts` (1–259)
- `apps/api/src/tournaments/tournaments.service.ts` (1–459)
- `apps/api/src/results/results.service.ts` (1–396)
- `apps/api/src/duels/paid-duels.service.ts` (1–467)
- `apps/api/src/duels/duels.service.ts` (1–405)
- `apps/api/src/duels/duels.gateway.ts` (1–892)
- `apps/api/src/cms/cms.controller.ts` (1–304)
- `apps/api/src/admin/admin-ops.controller.ts` (1–500)
- `apps/api/src/admin/enterprise-payments.controller.ts` (1–274)
- `apps/api/src/admin/services/monitoring.service.ts` (1–1,033)
- `apps/api/prisma/seed.ts` (1–499)

---

## 2. Revenue & Cash-Flow Streams Matrix

| # | Stream / Mechanism | Implementation Status | Confidence | Cash vs. Coin Flow | Recognized Ledger Revenue (`PLATFORM_REVENUE`) | Default State | Primary Source Reference |
|---|---|---|---|---|---|---|---|
| **RS-1** | **Coin Pack Top-Ups (`COIN_TOPUP`)** | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` | **Real INR cash inflow** (Mock / Razorpay) | **Deferred liability (`COIN_LIABILITY_PURCHASED`)**; only recognizes spread if `pricePaise > coins * coinValuePaise` (starter packs = 0 spread) | `wallet.settings.topUpEnabled: true` (gateway `MOCK`) | `wallet.controller.ts:53-93`, `wallet.service.ts:346-361` |
| **RS-2** | **Paid Test Series (`SERIES_PURCHASE`)** | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` | **Coins only** (purchased first, then earned) | **100% of `payablePaise`** (`Dr COIN_LIABILITY_*`, `Cr PLATFORM_REVENUE`) | Enabled (`features.flags.store: true`) | `store.service.ts:1357-1404`, `payments.service.ts:246-255` |
| **RS-3** | **Paid Tournament Entries (`TOURNAMENT_ENTRY`)** | `IMPLEMENTED_AND_TEST_VERIFIED` (spec exists; `policy.money` defaults OFF) | `HIGH` | **Coins only** via `createCoinOrder` | `payablePaise` (if `PLATFORM`/`SPONSOR`) or `Math.round(payablePaise * platformFeePercent / 100)` (if `ENTRY_FEES`) | **Disabled** (`policy.money.paidEntryEnabled: false`) | `registrations.service.ts:162-177`, `payments.service.ts:241-255` |
| **RS-4** | **Paid 1v1 Coin Duels Rake (`DuelOffer`)** | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` | **Coins only** (escrowed in `DUEL_ESCROW`) | `(2 * entryCoins - prizeCoins) * coinValuePaise` per human match; see **FIN-008** for bot matches | **Disabled** (`duels.paid.enabled: false`) | `paid-duels.service.ts:237-285`, `wallet.service.ts:254-262` |
| **RS-5** | **Reward Catalog Spread / Positive Breakage Margin** | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` | **Coins burned -> Vendor/Bank payout** | `(coins * coinValuePaise) - costPaise` when positive (e.g., ₹100 voucher costing 1,200 coins = ₹120 vs ₹95 vendor cost -> ₹25 revenue) | `wallet.settings.redemptionsEnabled: true` | `wallet.service.ts:654-677`, `seed.ts:386-411` |
| **RS-6** | **Bot Duel Counterparty Surplus / Retention** | `IMPLEMENTED_BUT_DISABLED` | `HIGH` | Virtual (`BotPersona.coinBalance`) + `PLATFORM_PROMO_EXPENSE` | When bot wins `PAID` duel, credits `entryPaise` to `PLATFORM_REVENUE` (`paid-duels.service.ts:276`) | **Disabled** (`duels.bots.paidEnabled: false`) | `duels.gateway.ts:355-398`, `paid-duels.service.ts:259-280` |
| **RS-7** | **Tournament Sponsorships (`FundingSource.SPONSOR`)** | `PARTIALLY_IMPLEMENTED` | `HIGH` | Name field (`sponsorName`) only; **no payment intake** | **Broken ledger side (`FIN-007`):** `APPROVE` debits `SPONSOR_FUNDS` with zero credit intake path! | Field active; no billing flow | `results.service.ts:195-214`, `schema.prisma:1019-1020` |
| **RS-8** | **CMS Banners & Event Ads (`EVENT_AD`)** | `IMPLEMENTED_SOURCE_VERIFIED` (editorial promo only; **zero ad-revenue monetization**) | `HIGH` | None (links to internal series/tournaments/HTTPS URLs) | None (`NOT_IMPLEMENTED` for ad network / CPM / CPC billing) | Active (`HOME_CAROUSEL`, `EVENT_AD`, `STORE_CAROUSEL`) | `cms.controller.ts:1-304`, `event-ads.spec.ts:1-71` |
| **RS-9** | **Recurring Subscriptions / Membership Passes** | `NOT_IMPLEMENTED` | `HIGH` | `N/A` (fixed `validityDays` per `TestSeries` only) | None | Not implemented | `schema.prisma:1381`, `1559-1575` |
| **RS-10** | **Direct INR Store/Tournament Checkout & 2nd Gateway (Paytm)** | `NOT_IMPLEMENTED` / `STUB_OR_PLACEHOLDER` | `HIGH` | Only `COIN_TOPUP` uses Razorpay/Mock; `PaytmProvider` always returns unconfigured | None | Paytm `isConfigured() === false` | `providers.ts:303-320`, `store.service.ts:1391`, `registrations.service.ts:162` |

---

## 3. Detailed Stream Mechanics & Revenue Formulas

### 3.1 RS-1: Coin Pack Top-Ups (Cash Generation vs. Deferred Liability)
- **Trigger:** `POST /v1/wallet/topup` (`wallet.controller.ts:53-93`).
- **Gateway Call:** `PaymentsService.createOrder()` creates an `Order` (`kind: 'COIN_TOPUP'`) with Razorpay/Mock (`provider: 'RAZORPAY' | 'MOCK'`) for `pack.pricePaise`.
- **On Capture (`PaymentsService.postCapture`, `payments.service.ts:461-491`):**
  - `gatewayFee = Math.round((order.amountPaise * gatewayFeePercent) / 100)` (default `2%`).
  - `Dr GATEWAY_RECEIVABLE (order.amountPaise)` / `Cr COIN_LIABILITY_PURCHASED (order.amountPaise)`.
  - `Dr GATEWAY_FEES (gatewayFee)` / `Cr GATEWAY_RECEIVABLE (gatewayFee)`.
- **On Fulfillment (`WalletService.fulfilTopUp`, `wallet.service.ts:331-361`):**
  - Coins credited to `wallet.purchased` = frozen `purchaseSnapshot.coins` (base `pack.coins` + conditional `pack.bonusCoins` when `automaticCoinGrantsEnabled` at order creation).
  - Liability reconciliation `diff = totalCoins * coinValuePaise - order.amountPaise`:
    - If `diff > 0` (bonus coins granted): `Dr PLATFORM_PROMO_EXPENSE (diff)` / `Cr COIN_LIABILITY_PURCHASED (diff)`.
    - If `diff < 0` (pack priced above face coin value): `Dr COIN_LIABILITY_PURCHASED (-diff)` / `Cr PLATFORM_REVENUE (-diff)`.
- `[ILLUSTRATIVE EXAMPLE FROM VERIFIED CONFIG]` Starter pack (`seed.ts:380`: 500 coins, 0 bonus, ₹50 = 5,000p; `coinValuePaise = 10`, `gatewayFeePercent = 2`):
  - Cash collected = ₹50.00 (5,000p); Gateway fee = ₹1.00 (100p); Net Gateway Receivable = ₹49.00.
  - `diff = 500 * 10 - 5000 = 0` -> **₹0 immediate revenue**, **₹50.00 Coin Liability** + **₹1.00 Gateway Fee Expense**.

### 3.2 RS-2: Paid Test Series (Primary Coin Burn -> P&L Revenue)
- **Trigger:** `POST /v1/store/series/:slug/buy` (`store.service.ts:1357-1404`).
- **Pricing Formula (`store.service.ts:256-316`, `payments.service.ts:121-133,218-219`):**
  1. `basePricePaise = series.pricePaise`.
  2. Best active `StoreDiscountEvent` applies (highest `priority`, tie-break lowest price):
     - `PERCENT`: `Math.round(base * (100 - percentOff) / 100)`
     - `FLAT_PAISE`: `Math.max(0, base - amountOffPaise)`
  3. Optional `Coupon` applies **only if** no discount event won OR `winningEvent.stackWithCoupon === true` (`store.service.ts:1379`):
     - `couponDiscountPaise` deducted, floored at `0`.
  4. `payableCoins = paiseToCoins(effectivePaise - couponDiscountPaise, coinValuePaise)` (`Math.ceil(netPaise / coinValuePaise)`).
  5. `payablePaise = payableCoins * coinValuePaise`.
- **Coin Burn Order (`wallet.service.ts:288-289`):** Burns `purchased` first, `earned` second.
- **Ledger Recognition (`payments.service.ts:246-255`):**
  - `Dr COIN_LIABILITY_PURCHASED (fromPurchased * coinValuePaise)`
  - `Dr COIN_LIABILITY_EARNED (fromEarned * coinValuePaise)`
  - `Cr PLATFORM_REVENUE (payablePaise)`
- `[ILLUSTRATIVE EXAMPLE FROM VERIFIED CONFIG]` Seeded *SSC CGL Quant Booster* (`seed.ts:320`: `pricePaise = 19,900` = ₹199) with `WELCOME50` (`50%` off coupon, `seed.ts:338`) and `coinValuePaise = 10`:
  - Discount = `Math.round(19900 * 50 / 100) = 9,950p`; Net = `9,950p` -> `995` coins -> `payablePaise = 9,950p` (₹99.50).
  - Student spends 995 coins -> Testwise recognizes **₹99.50 `PLATFORM_REVENUE`**.

### 3.3 RS-3: Paid Tournament Platform Fee
- **Trigger:** `POST /v1/tournaments/:slug/register` (`registrations.service.ts:122-182`).
- **Gates:** Requires `policy.money.paidEntryEnabled === true`; if `fundingSource === 'ENTRY_FEES'`, requires `policy.money.entryFundedPrizesEnabled === true` (`tournaments.service.ts:138-140`); minors blocked unless `policy.age.minorPaidEntryAllowed === true` (`registrations.service.ts:135`).
- **Fee & Pool Split (`payments.service.ts:240-255`):**
  - Total entry debited in coins (`paiseToCoins(entryFeePaise, coinValuePaise)`), `payablePaise = coins * coinValuePaise`.
  - If `fundingSource === 'ENTRY_FEES'`:
    - `prizePoolShare = payablePaise - Math.round((payablePaise * tournament.platformFeePercent) / 100)` -> `Cr PRIZE_POOL_LIABILITY`.
    - `feeShare = Math.round((payablePaise * tournament.platformFeePercent) / 100)` -> `Cr PLATFORM_REVENUE`.
  - If `fundingSource === 'PLATFORM'` or `'SPONSOR'`:
    - **100% of `payablePaise`** -> `Cr PLATFORM_REVENUE` (`prize = 0`).

### 3.4 RS-4: Paid Coin Duels Rake
- **Constraint (`schema.prisma:2485-2486`, migration `20261011190000_paid_duels:28`):** `0 <= prizeCoins <= 2 * entryCoins`.
- **Rake Formula (`paid-duels.service.ts:116`, `wallet.service.ts:240-262`):**
  - `rakeCoins = (2 * entryCoins) - prizeCoins`.
  - On human-vs-human win: `Cr PLATFORM_REVENUE (rakeCoins * coinValuePaise)`.
  - Note on Draws (`paid-duels.service.ts:232-235`): **0% fee** — both players refunded 100% of original stakes.
  - Note on Bot Matches (`FIN-008`): When human wins vs bot, `PLATFORM_REVENUE` receives `rakeCoins * coinValuePaise`. When **bot wins vs human**, `paid-duels.service.ts:266-277` posts `Dr DUEL_ESCROW (2 * entryPaise)`, `Cr PLATFORM_PROMO_EXPENSE (entryPaise)`, `Cr PLATFORM_REVENUE (entryPaise)`, recognizing the entire human entry stake regardless of `prizeCoins` while returning `prizeCoins` to `BotPersona.coinBalance`.

### 3.5 RS-5: Reward Redemption Margin (Breakage & Vendor Arbitrage)
- **Trigger:** Admin fulfills redemption (`WalletService.act(..., { action: 'FULFILL' })` or auto-fulfilled voucher, `wallet.service.ts:640-694`).
- **Margin Formula (`wallet.service.ts:654-662`):**
  - `liabilitySettled = fromPurchased * coinValuePaise + fromEarned * coinValuePaise` (`= r.coins * coinValuePaise` if coin value unchanged since hold, or wait: `r.fromPurchased` & `r.fromEarned` are priced at live `coinValuePaise` at fulfillment!).
  - `margin = liabilitySettled - r.costPaise`.
  - If `margin > 0`: `Cr PLATFORM_REVENUE (margin)`.
  - If `margin < 0`: `Dr PLATFORM_PROMO_EXPENSE (-margin)`.
- `[ILLUSTRATIVE EXAMPLE FROM VERIFIED CONFIG]` From `apps/api/prisma/seed.ts:390-410` (`coinValuePaise = 10`):
  - **₹100 Voucher (`seed.ts:402`):** `coinCost = 1,200` (₹120 face value), `costPaise = 9,500` (₹95 cost) -> **+₹25.00 `PLATFORM_REVENUE`** (`+20.8%` spread margin).
  - **₹100 UPI Cash (`seed.ts:409`):** `coinCost = 1,100` (₹110 coin liability), `costPaise = 10,000` (₹100 cash) -> **+₹10.00 `PLATFORM_REVENUE`** (`+9.1%` spread margin).
  - **Testwise Hoodie (`seed.ts:390`):** `coinCost = 12,000` (₹1,200 liability), `costPaise = 65,000` (₹650 cost) -> **+₹550.00 `PLATFORM_REVENUE`** (`+45.8%` spread margin).
  - **Goodies Kit (`seed.ts:396`):** `coinCost = 5,000` (₹500 liability), `costPaise = 30,000` (₹300 cost) -> **+₹200.00 `PLATFORM_REVENUE`**.

---

## 4. Reporting Discrepancy Warning (`FIN-002`)

Do **not** read revenue from `GET /v1/admin/enterprise/analytics/ltv` or `getBusinessMetrics()` (`monitoring.service.ts:760-808`, rendered in `BusinessIntelligence.tsx`) for financial reporting:
- `MonitoringService` sums `COIN_TOPUP` + `SERIES_PURCHASE` + `TOURNAMENT_ENTRY` gross orders as `totalOrderPaise` (double-counting INR top-ups AND coin spends, and omitting refunds).
- **Authoritative Revenue Source:** `GET /v1/admin/finance/summary` (`admin-ops.controller.ts`, rendered in `Finance.tsx`), which sums `LedgerEntry` rows directly (`creditPaise - debitPaise` per account).

---

## 5. Related Documents

- [BUSINESS-MODEL-OVERVIEW.md](./BUSINESS-MODEL-OVERVIEW.md)
- [COIN-ECONOMY.md](./COIN-ECONOMY.md)
- [LEDGER-AND-ACCOUNTING.md](./LEDGER-AND-ACCOUNTING.md)
- [PLATFORM-FEES.md](./PLATFORM-FEES.md)
