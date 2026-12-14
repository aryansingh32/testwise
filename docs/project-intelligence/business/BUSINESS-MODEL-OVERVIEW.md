# Business Model Overview

- **Title:** Testwise Business Model Overview & Economic Architecture
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present, primarily question-bank v5 overhaul)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document establishes the ground-truth business model, unit economics, accounting classifications, legal-policy gates, and real-money vs. virtual-coin flows actually implemented in the Testwise monorepo. Every claim is derived exclusively from inspecting backend services, Prisma schema/migrations, shared configuration registries, and client callers (not READMEs or planning docs).

### Source Files Inspected

| File | Total Lines | Inspected Range | Purpose |
|---|---:|---:|---|
| `packages/shared/src/config.ts` | 691 | 1–691 | Canonical runtime config registry (`CONFIG_REGISTRY`) & defaults |
| `packages/shared/src/wallet.ts` | 227 | 1–227 | Wallet DTOs, transaction types, validation schemas, `coinsToPaise` |
| `packages/shared/src/format.ts` | 28 | 1–28 | `paiseToCoins`, `formatRupees`, prize pool helpers |
| `packages/shared/src/types-m3.ts` | 805 | 1–805 | Store, tournament, order, checkout DTOs |
| `packages/shared/src/enums.ts` | 304 | 1–304 | Shared status/kind enums |
| `apps/api/prisma/schema.prisma` | 3,217 | 1–3,217 | Complete data model & relational constraints |
| `apps/api/prisma/seed.ts` | 499 | 1–499 | Starter coin packs, reward catalog, coupons, series, tournaments |
| `apps/api/src/payments/payments.service.ts` | 721 | 1–721 | Order lifecycle, gateway capture, coin burn, fulfillment, refunds |
| `apps/api/src/payments/ledger.service.ts` | 78 | 1–78 | 12-account balanced double-entry accounting ledger |
| `apps/api/src/wallet/wallet.service.ts` | 861 | 1–861 | Atomic wallet bucket mutations, redemptions, commissions |
| `apps/api/src/wallet/wallet.controller.ts` | 307 | 1–307 | Student & admin wallet endpoints |
| `apps/api/src/store/store.service.ts` | 1,721 | 1–1,721 | Store merchandising, discount events, coupons, enrollment |
| `apps/api/src/duels/paid-duels.service.ts` | 467 | 1–467 | Escrow 1v1 coin duels & bot settlement |
| `apps/api/src/tournaments/registrations.service.ts` | 259 | 1–259 | Free vs. coin-paid tournament entries |
| `apps/api/src/results/results.service.ts` | 396 | 1–396 | Leaderboard settlement & prize disbursements |
| `apps/api/src/engagement/game-coins.service.ts` | 116 | 1–116 | Study/streak/level-up/mission automatic coin grants |
| `apps/api/src/referral/referral.service.ts` | 292 | 1–292 | 3-tier referral network & signup bonuses |
| `apps/api/src/admin/services/monitoring.service.ts` | 1,033 | 1–1,033 | Business Intelligence metrics aggregation |
| `apps/api/src/admin/admin-ops.controller.ts` | 500 | 1–500 | Finance ledger summary, store/results admin controllers |
| `apps/api/src/pet/pet.service.ts` | 4,705 | 3,085–3,430 | Pet campaign attribution (`PetAttribution`) |

---

## 2. Actual Implementation Description: Core Business Model

Testwise operates a **closed-loop virtual currency ("Coins") monetization architecture layered over a real-money INR payment gateway** (`IMPLEMENTED_SOURCE_VERIFIED`, Confidence: `HIGH`).

### Core Architectural Thesis (`FIN-001`)

1. **Single Real-Money INR Entry Point:** Real INR cash inflow (`PaymentsService.createOrder`) is triggered **exclusively** by Coin Pack top-ups (`OrderKind.COIN_TOPUP` in `apps/api/src/wallet/wallet.controller.ts:74-78`).
2. **Coin-Only Product Consumption:** Both **Paid Test Series** (`apps/api/src/store/store.service.ts:1391`) and **Paid Tournament Entries** (`apps/api/src/tournaments/registrations.service.ts:162`) strictly call `PaymentsService.createCoinOrder()` (provider `'COINS'`, `payments.service.ts:206-258`). There is **no** direct Razorpay/INR checkout path for buying a test series or paying a tournament entry fee (`FIN-001`), even though admin prices (`TestSeries.pricePaise`, `Tournament.entryFeePaise`) are denominated in integer paise and converted at checkout/UI via `paiseToCoins(paise, coinValuePaise)` (`packages/shared/src/format.ts:26-28`).
3. **Two-Bucket Coin Separation:** `Wallet` (`schema.prisma:2113-2126`) separates **Purchased Coins** (loaded via INR top-up, usable for series, tournaments, merch, vouchers, and adult `ANY`-mode duels, **never withdrawable to UPI**) from **Earned Coins** (granted via prizes, duels, referrals, study/gamification rewards, or admin credit, **withdrawable to UPI** by adults when `upiPayoutsEnabled && cashRewardsEnabled`).
4. **Deferred Liability vs. Recognized Revenue:**
   - **INR Top-Up** creates **zero immediate revenue** on the accounting ledger (`LedgerService`): it debits `GATEWAY_RECEIVABLE` and credits `COIN_LIABILITY_PURCHASED` (`payments.service.ts:471`).
   - **Platform Revenue (`PLATFORM_REVENUE`)** is only recognized when coins are *spent* or *forfeited as fees*:
     - Test Series purchases (`Dr COIN_LIABILITY_*` -> `Cr PLATFORM_REVENUE`).
     - Paid Tournament entry fees (`Dr COIN_LIABILITY_*` -> `Cr PRIZE_POOL_LIABILITY` + `Cr PLATFORM_REVENUE` platform fee cut).
     - Paid Duel rake/fees (`Dr DUEL_ESCROW` -> `Cr PLATFORM_REVENUE`).
     - Positive redemption margins (`Dr COIN_LIABILITY_*` > `Cr PAYOUTS_BANK`, e.g., 1,200-coin voucher = ₹120 liability settled for ₹95 wholesale cost = ₹25 margin).
     - Negative pack price discounts (`amountPaise > coins * coinValuePaise`, though starter packs are priced at par).

---

## 3. Financial Classification Matrix

| Economic Object | Balance Sheet / P&L Nature | Ledger Account(s) (`ledger.service.ts:7-24`) | Wallet Bucket (`Wallet`) | Withdrawable to UPI? |
|---|---|---|---|---|
| **Purchased Coins** | Deferred Revenue Liability (1 coin = `coinValuePaise`, default 10p = ₹0.10) | `COIN_LIABILITY_PURCHASED` | `wallet.purchased` | **NEVER** (`wallet.ts:188`, `wallet.service.ts:529`) |
| **Earned Coins** | Deferred Promo/Prize Liability | `COIN_LIABILITY_EARNED` | `wallet.earned` | Adults >= 18 only when UPI payouts enabled |
| **Held Coins** | Reserved coins backing `PENDING`/`APPROVED` redemptions & refund holds | Remains in `COIN_LIABILITY_*` until settle/release | `wallet.held` | Locked pending fulfillment |
| **Escrowed Duel Stakes** | Temporary 1v1 contest escrow liability | `DUEL_ESCROW` | Debited from `purchased`/`earned` | Returned on draw/cancel/win |
| **Promo / Bonus Credits** | Marketing/Acquisition Expense | `Dr PLATFORM_PROMO_EXPENSE` -> `Cr COIN_LIABILITY_*` | Bonus pack -> `purchased`; Gamification/Referral -> `earned` | Pack bonus: No; Referral/Study: Yes (if adults & earned) |
| **Paid Tournament Pool** | Restricted Prize Pool Liability (`ENTRY_FEES` mode) | `PRIZE_POOL_LIABILITY` | `N/A` (until `APPROVE` -> `PRIZES_PAYABLE`) | Paid via external bank/UPI (`MARK_PAID`) or converted (`PAY_COINS`) |
| **Real-Money INR Inflow** | Cash / Gateway Receivable Asset | `GATEWAY_RECEIVABLE` (net of `GATEWAY_FEES`) | Triggers `wallet.purchased` top-up | Subject to `TOPUP_REFUND` hold |
| **Recognized Platform Revenue** | Earned Net Revenue (paise) | `PLATFORM_REVENUE` | `N/A` | Platform equity / net income |
| **Gateway Fees** | Payment Processing Expense (default `2%`) | `GATEWAY_FEES` | `N/A` | Non-reversed on refunds in ledger |

---

## 4. Data & Value Flow Architecture

```mermaid
flowchart LR
    U["Student Wallet / App"] -->|"1. INR via Mock/Razorpay (Top-Up Only)"| GW["Payment Gateway"]
    GW -->|"Dr GATEWAY_RECEIVABLE / Dr GATEWAY_FEES"| CL_P["COIN_LIABILITY_PURCHASED"]
    PROMO["Promo / Referral / Study / Bot Fill"] -->|"Dr PLATFORM_PROMO_EXPENSE"| CL_E["COIN_LIABILITY_EARNED"]

    CL_P -->|"Spend: Series (1st burn)"| REV["PLATFORM_REVENUE"]
    CL_E -->|"Spend: Series (2nd burn)"| REV

    CL_P -->|"Paid Tournament Entry"| SPLIT{"FundingSource"}
    CL_E -->|"Paid Tournament Entry"| SPLIT
    SPLIT -->|"ENTRY_FEES: (1 - fee%)"| PPL["PRIZE_POOL_LIABILITY"]
    SPLIT -->|"Platform Fee % or PLATFORM/SPONSOR"| REV

    CL_P -->|"Coin Duel Stake"| ESC["DUEL_ESCROW"]
    CL_E -->|"Coin Duel Stake"| ESC
    ESC -->|"Winner Payout"| CL_W["Winner Purchased/Earned"]
    ESC -->|"Rake (2*entry - prize)"| REV

    CL_E -->|"UPI Cashout (Adults >=18)"| BANK["PAYOUTS_BANK"]
    CL_P -->|"Merch / Voucher Redemption"| BANK
    CL_E -->|"Merch / Voucher Redemption"| BANK
    BANK -->|"Redemption Margin (+/-)"| REV
```

---

## 5. Regulatory & Safety Posture (Default-Safe Configuration)

By default (`packages/shared/src/config.ts`), **all real-money competition and cashout features are OFF** until explicitly switched on by an administrator:
- `payments.gateway.provider`: `'MOCK'` (`L35`; `MockProvider.isConfigured()` enforces `NODE_ENV !== 'production'`, `providers.ts:51`).
- `policy.money`: `paidEntryEnabled: false`, `cashRewardsEnabled: false`, `entryFundedPrizesEnabled: false` (`L46-49`).
- `wallet.settings`: `enabled: true`, `upiPayoutsEnabled: false`, `minorTopUpAllowed: false`, `tournamentPrizesAsCoins: false`, `duelWinCoins: 0`, `newcomerBonusCoins: 0` (`L395-412`).
- `duels.paid.enabled`: `false` (`L470`).
- `gamification.coins.enabled`: `false`, `dailyEarnCap: 0` (`L494-506`).
- `duels.bots.paidEnabled`: `false` (`L160`).
- `policy.age.ageVerificationEnabled`: `false` (`L67`) — note that DOB-based age enforcement for top-ups, paid tournaments, and UPI payouts **still checks** `user.dateOfBirth` and `isMinor(user)` (`wallet.service.ts:323-329,528-531`, `user-mapper.ts:13-17`).

**Tax & Statutory Compliance (`FIN-006`):** Zero GST (18% SaaS / 28% RMG) or TDS (30% Section 194BA net-winnings) computation or withholding logic exists in code (`NOT_IMPLEMENTED`, Confidence: `HIGH`).

---

## 6. Verification Status & Known Limitations

- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH` confidence across backend, schema, config, and UI). Unit test suite execution is tracked separately in ledger/wallet/store/concurrency docs.
- **Key Architectural Gaps:**
  - `FIN-001`: No direct INR purchase flow for series or tournaments despite ₹ pricing UI metaphors.
  - `FIN-002`: `MonitoringService.getBusinessMetrics()` (`apps/admin/src/pages/BusinessIntelligence.tsx`) double-counts Coin Top-ups + Series + Tournaments as "Revenue", whereas `AdminFinanceController.summary()` (`apps/admin/src/pages/Finance.tsx`) accurately reports ledger `PLATFORM_REVENUE`.
  - `FIN-003`: `topUpCoinsPerRupee` and `withdrawalCoinValuePaise` in `wallet.settings` are dead settings (`CONFIGURED_BUT_NOT_CONSUMED`).
  - `FIN-006`: Zero GST/TDS tax handling; `PaytmProvider` is an empty stub.

---

## 7. Related Documents

- [COMPLETE-REVENUE-STREAMS.md](./COMPLETE-REVENUE-STREAMS.md) — Exhaustive status & economics of all 10 revenue/monetization streams
- [COIN-ECONOMY.md](./COIN-ECONOMY.md) — Valuation, supply sources, sinks, rounding, and unit-economic margins
- [LEDGER-AND-ACCOUNTING.md](./LEDGER-AND-ACCOUNTING.md) — Full 12-account journal-entry catalog & reconciliation
- [BUSINESS-RISKS-AND-DEPENDENCIES.md](./BUSINESS-RISKS-AND-DEPENDENCIES.md) — Complete `FIN-*` audit findings & regulatory exposure
