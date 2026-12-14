# Coin Economy & Virtual Currency Mechanics

- **Title:** Virtual Coin Economy: Valuation, Supply, Burn Mechanics & Accounting Spread
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document details every numeric constant, rounding function, minting gate, burn-priority algorithm, liability revaluation rule, and unit-economic formula governing Testwise Coins.

### Source Files Inspected

- `packages/shared/src/config.ts` (1–691)
- `packages/shared/src/wallet.ts` (1–227)
- `packages/shared/src/format.ts` (1–28)
- `packages/shared/src/paid-duels.ts` (1–90)
- `apps/api/src/wallet/wallet.service.ts` (1–861)
- `apps/api/src/wallet/topup-snapshot.ts` (1–11)
- `apps/api/src/payments/payments.service.ts` (1–721)
- `apps/api/src/engagement/game-coins.service.ts` (1–116)
- `apps/api/src/duels/paid-duels.service.ts` (1–467)
- `apps/api/src/duels/duels.service.ts` (1–405)
- `apps/api/src/referral/referral.service.ts` (1–292)
- `apps/api/src/auth/auth.service.ts` (1–372)
- `apps/api/prisma/seed.ts` (1–499)

---

## 2. Denomination, Valuation & Rounding Rules

### 2.1 Authoritative Coin Value Constant
- **Single Runtime Source of Truth:** `wallet.settings.coinValuePaise` (`packages/shared/src/config.ts:379,399`), default **`10` paise per 1 coin** (`10 coins = ₹1.00`, `1 coin = ₹0.10`, allowed range `1–1000` paise).
- **Dead Config Keys (`FIN-003`):** `wallet.settings.topUpCoinsPerRupee` (default `10`, `L380`) and `wallet.settings.withdrawalCoinValuePaise` (default `10`, `L381`) are **never read** by any backend or mobile pricing calculation (`CONFIGURED_BUT_NOT_CONSUMED`).
  - Top-up pack pricing comes from `CoinPack.coins`, `CoinPack.bonusCoins`, and `CoinPack.pricePaise` in PostgreSQL (`schema.prisma:2170-2183`).
  - UPI cashout pricing comes from `RewardItem.coinCost`, `RewardItem.valuePaise`, and `RewardItem.costPaise` (`schema.prisma:2192-2208`).

### 2.2 Asymmetric Rounding Rules (Platform-Favorable)
Testwise uses three distinct rounding helpers across code paths so rounding never leaks value out of the platform:

| Direction | Formula | Source | Economic Effect |
|---|---|---|---|
| **Spend (INR -> Coins)** | `paiseToCoins(paise, cv) = paise <= 0 ? 0 : Math.ceil(paise / Math.max(1, cv))` | `packages/shared/src/format.ts:26-28`, `payments.service.ts:218` | Always rounds **up** (`₹99.91` at 10p/coin = `1,000` coins = `10,000p` payablePaise!) |
| **Valuation (Coins -> Paise)** | `coinsToPaise(coins, cv) = coins * cv` | `packages/shared/src/wallet.ts:225-227` | Exact integer multiplication |
| **Prize / Commission Conversion (Paise -> Earned Coins)** | `Math.floor(paise / Math.max(1, cv))` | `results.service.ts:215`, `wallet.service.ts:747` | Always rounds **down**; sub-coin remainder stays unissued in `PRIZES_PAYABLE` or uncredited |
| **Admin Manual Valuation Override** | If an admin changes `wallet.settings.coinValuePaise` later, existing coins are valued at the *new* `coinValuePaise` at spend/redemption (`Settings.tsx:27` warning) | `wallet.service.ts:357,657` | Revalues outstanding `COIN_LIABILITY_*` dynamically at settlement |

---

## 3. Coin Supply Mechanics (Minting Sources)

### 3.1 Purchased Coin Inflow (`wallet.purchased`)
1. **Coin Pack Top-Up (`TOPUP`):** Frozen at order creation in `Order.purchaseSnapshot` (`wallet.controller.ts:75`, `topup-snapshot.ts:1-11`):
   - `bonus = ws.automaticCoinGrantsEnabled ? pack.bonusCoins : 0` (`wallet.controller.ts:69`).
   - `totalCoins = pack.coins + bonus`.
   - `diff = totalCoins * coinValuePaise - order.amountPaise` reconciled in `fulfilTopUp` (`wallet.service.ts:357-360`): positive `diff` debits `PLATFORM_PROMO_EXPENSE`, negative `diff` credits `PLATFORM_REVENUE`.
2. **Paid Duel Purchased Stake Return (`DUEL_PRIZE` / `DUEL_REFUND`):** Only recovers up to original purchased stake debited (`purchased = Math.min(purchasedStakes, prizeCoins)` in `wallet.service.ts:250`). A winner can **never** mint *more* `purchased` coins than were staked in purchased coins across the room!
3. **Refund Reversals (`SPEND_REFUND` / `REDEEM_RELEASE`):** Strictly restores original `fromPurchased` portion (`wallet.service.ts:300,594,630`).

### 3.2 Earned Coin Inflow (`wallet.earned`)
Grouped by whether `wallet.settings.automaticCoinGrantsEnabled` (`L375`, default `true`) is checked via `WalletService.grantAutomatic()` (`wallet.service.ts:157-166`) vs. direct `WalletService.earn()` (`wallet.service.ts:130-149`):

| Event | Method Called | Gated by `automaticCoinGrantsEnabled`? | Feature Switch | Default Value (`config.ts`) | Ledger Debit Account | Citation |
|---|---|---|---|---|---|---|
| **Tournament Prize as Coins** (`PAY_COINS`) | `earn` (`EARN_PRIZE`) | **No** | `wallet.settings.tournamentPrizesAsCoins` | `false` (`L410`) | `PRIZES_PAYABLE` | `results.service.ts:217` |
| **Paid Duel Prize Excess** (`prizeCoins - purchasedStakes`) | `payDuelPrize` (`DUEL_PRIZE`) | **No** | `duels.paid.enabled` | `false` (`L470`) | `DUEL_ESCROW` | `wallet.service.ts:251` |
| **Admin Manual Credit** (`ADMIN_CREDIT`) | `adjust` (`ADMIN_CREDIT`) | **No** | RBAC `wallet.write` | Manual | `PLATFORM_PROMO_EXPENSE` | `wallet.service.ts:793-813` |
| **Newcomer Welcome Bonus** | `grantAutomatic` (`GAME_REWARD`) | **Yes** | `newcomerBonusCoins > 0` | `0` (`L396`) | `PLATFORM_PROMO_EXPENSE` | `auth.service.ts:297-305` |
| **Referral Signup / Claim (Invitee)** | `grantAutomatic` (`GAME_REWARD`) | **Yes** | `referral.settings.enabled` | `50` (`L432`) | `PLATFORM_PROMO_EXPENSE` | `referral.service.ts:227`, `auth.service.ts:95,280` |
| **Referral Signup / Claim (Referrer)** | `grantAutomatic` (`GAME_REWARD`) | **Yes** | `referral.settings.enabled` | `25` (`L433`) | `PLATFORM_PROMO_EXPENSE` | `referral.service.ts:229`, `auth.service.ts:103,286` |
| **Referral 3-Tier Withdrawal Commission** | `grantAutomatic` (`GAME_REWARD`) | **Yes** | `referral.settings.enabled` + UPI payout `>= minWithdrawal` | `3% / 2% / 1%` (`>= ₹10`) | `PLATFORM_PROMO_EXPENSE` | `wallet.service.ts:751-771` |
| **Daily Check-In / Streak / Level-Up / Mission** | `grantAutomatic` (`GAME_REWARD`) | **Yes** | `gamification.coins.enabled` + IST `dailyEarnCap > 0` | `false` / `0` (`L494-506`) | `PLATFORM_PROMO_EXPENSE` | `game-coins.service.ts:29-85` |
| **Free Casual Duel Win (Human vs Human)** | `grantAutomatic` (`EARN_DUEL`) | **Yes** | `wallet.settings.duelWinCoins > 0` | `0` (`L409`) | `PLATFORM_PROMO_EXPENSE` | `duels.service.ts:179-184` |

> **Important Guard:** Bot duels in **free** mode (`duels.service.ts:179`) explicitly check `!duel.botPersonaId` and **never** pay `duelWinCoins` (`Settings.tsx:37`). Only **paid** duels filled by `BotPersona` (`duels.gateway.ts:370`) put virtual coins into escrow backed by `PLATFORM_PROMO_EXPENSE`.

---

## 4. Burn Priority & Sinks

| Sink | Burn Order (`purchased` vs `earned`) | Irreversible? | Source Reference |
|---|---|---|---|
| **Test Series Purchase (`SPEND`)** | **Purchased first**, then Earned (`fromPurchased = min(w.purchased, coins)`) | Only refundable by Admin full refund | `wallet.service.ts:288-289`, `payments.service.ts:534` |
| **Paid Tournament Entry (`SPEND`)** | **Purchased first**, then Earned | Auto-refunded on student cancel (if allowed) or tournament cancellation | `registrations.service.ts:162,188-200`, `wallet.service.ts:288-289` |
| **Paid 1v1 Duel Entry (`DUEL_ENTRY`)** | Adults: configurable (`ANY` = purchased first; `EARNED_FIRST` = earned first; `EARNED_ONLY`). **Minors/No-DOB: strictly `EARNED_ONLY`** | Refunded on cancel / draw / leave / timeout | `paid-duels.service.ts:134-141`, `wallet.service.ts:183-189` |
| **Non-UPI Reward (`MERCH`/`VOUCHER`/`OTHER`)** | If `reward.allowPurchasedCoins`: **Purchased first**, then Earned. Else `EARNED` only | Refunded on student cancel (if `PENDING`) or admin reject/fail | `wallet.service.ts:535-538` |
| **UPI Cashout (`UPI_CASH`)** | **Strictly `EARNED` only** (`allowPurchasedCoins` forced `false`; Purchased forbidden) | Released on reject/fail | `wallet.ts:188`, `wallet.service.ts:529` |
| **Admin Debit (`ADMIN_DEBIT`)** | Negative delta applies to specified bucket (`purchasedDelta` or `earnedDelta`) | Manual reversal via `ADMIN_CREDIT` | `wallet.service.ts:793-813` |

### Why Burn Order Protects Cash Float & Liabilities
1. **On Store/Tournament Spend:** Burning **`purchased` first** immediately retires `COIN_LIABILITY_PURCHASED` into `PLATFORM_REVENUE`, while leaving **`earned` intact** (unless purchased balance is insufficient).
2. **On `UPI_CASH`:** Blocking `purchased` coins enforces anti-money-laundering / payment-aggregator rules (a user cannot top up via credit card/UPI and withdraw cash back out) and preserves positive spread on catalog items.
3. **On Paid Duels (`wallet.service.ts:249-250`):** A winner only recovers `purchased` up to the combined `purchasedStakes` of both players (`Math.min(purchasedStakes, prizeCoins)`). Thus, staking `earned` against an `earned` opponent never converts to `purchased`, and staking `purchased` cannot convert into withdrawable `earned` unless the `prizeCoins` exceeds both players' combined purchased stakes! Wait: if Player A stakes 50 `purchased` and Player B stakes 50 `earned` (prize = 90), `purchasedStakes = 50`, so Player A or Player B winning receives **50 `purchased` + 40 `earned`**! Notice this subtle behavior: if Player A (who paid `purchased`) **loses** to Player B (who paid `earned`), Player B gets 50 `purchased` + 40 `earned` (converting 10 of Player B's staked `earned` into `purchased`, while retiring Player A's 50 `purchased` onto Player B!).

---

## 5. `[ILLUSTRATIVE EXAMPLE FROM VERIFIED CONFIG]` Unit Economics & Spreads

Using exact values from `packages/shared/src/config.ts` and `apps/api/prisma/seed.ts`:
- `coinValuePaise = 10` (`₹0.10/coin`), `gatewayFeePercent = 2%`.
- **Top-Up Cash Flow:** Student buys `Value Pack` (`1,000` coins, `bonusCoins = 0`, `pricePaise = 10,000` = ₹100.00):
  - Razorpay gross: **₹100.00**; Estimated Gateway Fee (2%): **₹2.00**; Net Cash Settled: **₹98.00**.
- **Scenario A — Student buys Test Series (`₹199` list = `1,990` coins; or ₹99.50 with `WELCOME50` = `995` coins):**
  - Gross cash collected for 1,000 coins = ₹100.00 (- ₹2.00 fee = ₹98.00).
  - Student spends 995 coins on series -> `PLATFORM_REVENUE` = ₹99.50; Remaining unused `COIN_LIABILITY_PURCHASED` = ₹0.50 (5 coins).
  - **Gross Margin after Gateway Fee on used coins:** `₹99.50 - ₹1.99 = ₹97.51` (`98.0%`).
- **Scenario B — Student earns 1,200 `earned` coins & redeems ₹100 Voucher (`seed.ts:402`):**
  - `coinCost = 1,200` (₹120.00 liability settled); `costPaise = 9,500` (₹95.00 vendor cost).
  - **Redemption Margin:** `+₹25.00` (`Cr PLATFORM_REVENUE`). Net economic cost of the promotional award = `₹120 promo expense - ₹25 margin = ₹95.00 cash`.
- **Scenario C — Adult wins 1,100 `earned` coins & redeems ₹100 UPI Cash (`seed.ts:409`):**
  - `coinCost = 1,100` (₹110.00 liability settled); `costPaise = 10,000` (₹100.00 bank payout).
  - **Redemption Margin:** `+₹10.00` (`Cr PLATFORM_REVENUE`).
  - **Cascading Referral Commission (`referral.settings` defaults: 3% / 2% / 1%):**
    - Tier A (`3%` of ₹100 = 300p -> `floor(300/10)` = **30 coins** = ₹3.00 promo expense)
    - Tier B (`2%` = **20 coins** = ₹2.00)
    - Tier C (`1%` = **10 coins** = ₹1.00)
    - **Total Payout + Referral Expense:** ₹100.00 cash + up to ₹6.00 earned coin liability (`6%` effective commission overhead).

---

## 6. Related Documents

- [WALLET-ARCHITECTURE.md](./WALLET-ARCHITECTURE.md)
- [REWARD-ECONOMICS.md](./REWARD-ECONOMICS.md)
- [REFERRAL-COMMISSIONS.md](./REFERRAL-COMMISSIONS.md)
- [BUSINESS-CONFIGURATION-MATRIX.md](./BUSINESS-CONFIGURATION-MATRIX.md)
