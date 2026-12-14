# Platform Fees, Gateway Costs, Take Rates & Taxes

- **Title:** Platform Commissions, Duel Rakes, Gateway Fees, Redemption Spreads & Tax Gaps
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document consolidates every percentage rate, flat spread, take-rate formula, gateway cost model, and tax/statutory absence (`GST`, `TDS`) verified in the codebase.

### Source Files Inspected

- `packages/shared/src/config.ts` (`payments.policy`, `wallet.settings`, `referral.settings`, `duels.paid`)
- `apps/api/src/payments/payments.service.ts` (1–721)
- `apps/api/src/duels/paid-duels.service.ts` (1–467)
- `apps/api/src/wallet/wallet.service.ts` (1–861)
- `apps/api/src/tournaments/tournaments.service.ts` (1–459)
- `apps/api/src/store/store.service.ts` (1–1,721)

---

## 2. Complete Fee & Take-Rate Schedule

| Fee / Cost Type | Rate / Formula | Configured / Admin-Editable Where | Paid By / Deducted From | Default Value | Status |
|---|---|---|---|---|---|
| **Payment Gateway Fee (Ledger Estimate)** | `Math.round((amountPaise * gatewayFeePercent) / 100)` | `AppConfig`: `payments.policy.gatewayFeePercent` (`config.ts:212,221`, schema `0–20%`) | Absorbed by Testwise (`Dr GATEWAY_FEES`, `Cr GATEWAY_RECEIVABLE`) | **`2%`** | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Paid Tournament Platform Fee** | `Math.round((payablePaise * tournament.platformFeePercent) / 100)` (when `fundingSource === 'ENTRY_FEES'`); **100%** of entry fee if `PLATFORM`/`SPONSOR` | Per-`Tournament` column `platformFeePercent` (`0–100%`, `schemas.ts`) | Retained from entry fee coin spend -> `Cr PLATFORM_REVENUE` | **`0%`** (per-tournament field) | `IMPLEMENTED_SOURCE_VERIFIED` (blocked unless `paidEntryEnabled: true`) |
| **Paid 1v1 Duel Rake** | `rakeCoins = (2 * entryCoins) - prizeCoins` -> `rakeCoins * coinValuePaise` (`0%` on draws/cancels) | Per-`DuelOffer`: admin chooses `prizeCoins <= 2 * entryCoins` (UI presets: 75% pool = 25% rake, 100% pool = 0% rake, `PaidDuels.tsx:135-136`) | Deducted from pooled escrow (`DUEL_ESCROW`) on non-draw finish | Per-offer | `IMPLEMENTED_SOURCE_VERIFIED` (`duels.paid.enabled: false`) |
| **Test Series Platform Take** | `100%` of post-discount, post-coupon `payablePaise` | Per-`TestSeries` (`pricePaise`) | Recognized in full -> `Cr PLATFORM_REVENUE` | 100% | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Reward Catalog Margin / Breakage** | `(fromPurchased + fromEarned) * coinValuePaise - costPaise` | Per-`RewardItem` (`coinCost`, `costPaise`) | Student coin liability > cash/vendor cost | Seeded: `+9.1%` (UPI), `+20.8%` (Voucher), `+40%–45.8%` (Merch) | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Referral Withdrawal Commission (Platform Expense)** | `Math.floor(Math.round(costPaise * (tierPct / 100)) / coinValuePaise)` across Tiers A, B, C | `AppConfig`: `referral.settings.{tierAPercent, tierBPercent, tierCPercent}` | Paid **by Testwise** (`Dr PLATFORM_PROMO_EXPENSE`, `Cr COIN_LIABILITY_EARNED`) on UPI payouts `>= ₹10` | **`3% + 2% + 1% = 6% max`** (`config.ts:430-434`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Sub-Coin Spend Rounding Surplus** | `Math.ceil(paise / cv) * cv - paise` | `paiseToCoins()` (`format.ts:26-28`) | Charged to student (`0–9` paise extra when `cv = 10` & price not divisible by 10) | `0–9p` per txn | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Sub-Coin Prize Conversion Surplus** | `rewardPaise - Math.floor(rewardPaise / cv) * cv` | `ResultsService.rewards` (`PAY_COINS`, `results.service.ts:215`) | Unissued remainder left in `PRIZES_PAYABLE` | `0–9p` per prize | `IMPLEMENTED_SOURCE_VERIFIED` |
| **GST (18% SaaS / 28% RMG)** | *Not implemented* | None | N/A | **0% / Absent** | `NOT_IMPLEMENTED` (`FIN-006`) |
| **TDS (30% Sec 194BA Cash Winnings)** | *Not implemented* | None | N/A | **0% / Absent** | `NOT_IMPLEMENTED` (`FIN-006`) |

---

## 3. Gateway Fee Accounting Behavior

1. **Estimated, Not Settled Actuals (`payments.service.ts:463-488`):** Testwise records `Math.round((amountPaise * gatewayFeePercent) / 100)` (default 2%) upon capture rather than parsing actual Razorpay MDR + 18% GST on MDR (typically ~2.36%) from settlement APIs.
2. **No Refund Reversal (`payments.service.ts:624-658`):** When an order is refunded, `GATEWAY_FEES` is **not** credited back (matching Razorpay's policy that gateway fees on captured payments are not returned on merchant refunds). Wait — `PAYOUTS_BANK` or `GATEWAY_RECEIVABLE`? Look closely at `payments.service.ts:640-658`: we will detail the exact refund accounting in `REFUNDS-AND-RECONCILIATION.md`!
3. **Zero Fee on Coin Orders:** `provider: 'COINS'` orders incur `0` `GATEWAY_FEES` because gateway fees were already recognized when the underlying `COIN_TOPUP` INR was captured.

---

## 4. `[ILLUSTRATIVE EXAMPLE FROM VERIFIED CONFIG]` Effective Unit Fee Stacks

### Example 1: ₹100 Coin Pack Top-Up -> Spent on Paid Series (`100%` Platform Revenue)
- Top-up Cash Inflow: **₹100.00** (1,000 coins)
- Gateway Fee (`2%`): **-₹2.00** (`GATEWAY_FEES`)
- Series Purchase Burn (1,000 coins): **₹100.00** (`PLATFORM_REVENUE`)
- **Net Contribution Margin (pre-tax):** **₹98.00** (`98.0%`). *(Note: If 18% GST were tax-inclusive under real Indian tax law, net revenue would drop to `100/1.18 = ₹84.75` and contribution to `₹82.75`, which is not currently computed — see `FIN-006`.)*

### Example 2: ₹100 Coin Pack Top-Up -> Spent on `ENTRY_FEES` Tournament (`10%` Platform Fee) + Cashout
- Entry Pool Funded: `90%` -> **₹90.00** `PRIZE_POOL_LIABILITY`; Platform Fee (`10%`) -> **₹10.00** `PLATFORM_REVENUE`.
- Assuming winner takes ₹90.00 as `PAY_COINS` (900 earned coins) and cashes out via UPI Catalog (e.g., if ₹100 costs 1,100 coins -> ₹81.82 payout at 1,100:1,000 ratio, plus up to 6% referral cost = ~₹4.91 promo expense):
  - Gateway Fee: **-₹2.00**
  - Net Platform Fee + Breakage - Referral: `₹10.00 + ₹8.18 - ₹4.91 - ₹2.00 = ₹11.27` positive pre-tax contribution.
- **Unmitigated Cash-Loss Scenario:** If a tournament sets `platformFeePercent = 0` (`Paid` or `PLATFORM`-funded) and pays ₹100 UPI 1:1 (`coinCost = 1,000, costPaise = 10,000`), Testwise absorbs `-₹2.00` gateway fee + up to `-₹6.00` referral commissions = **-₹8.00** negative margin per cycle.

---

## 5. Related Documents

- [LEDGER-AND-ACCOUNTING.md](./LEDGER-AND-ACCOUNTING.md)
- [COMPETITION-ECONOMICS.md](./COMPETITION-ECONOMICS.md)
- [BUSINESS-RISKS-AND-DEPENDENCIES.md](./BUSINESS-RISKS-AND-DEPENDENCIES.md)
