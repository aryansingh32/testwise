# Double-Entry Ledger & Accounting Architecture

- **Title:** 12-Account Double-Entry Ledger (`LedgerEntry`), Journal Postings & Financial Statements
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document exhaustively maps the 12-account internal double-entry ledger (`LedgerService`), every transaction journal posting emitted across the codebase, append-only PostgreSQL immutability guarantees, and balance-reconciliation formulas in Admin Finance vs. Business Intelligence.

### Source Files Inspected

- `apps/api/src/payments/ledger.service.ts` (1–78)
- `apps/api/src/payments/ledger.spec.ts` (1–15)
- `apps/api/src/payments/payments.service.ts` (1–721)
- `apps/api/src/wallet/wallet.service.ts` (1–861)
- `apps/api/src/results/results.service.ts` (1–396)
- `apps/api/src/duels/paid-duels.service.ts` (1–467)
- `apps/api/src/duels/duels.gateway.ts` (1–892)
- `apps/api/src/admin/admin-ops.controller.ts` (1–500)
- `apps/api/src/admin/services/monitoring.service.ts` (1–1,033)
- `apps/admin/src/pages/Finance.tsx` (1–357)
- `apps/admin/src/pages/BusinessIntelligence.tsx` (1–762)
- `apps/api/prisma/schema.prisma` (`LedgerEntry` L1690–1705)
- `apps/api/prisma/migrations/20261011060000_m3_m5/migration.sql` (L284–589 via `rg`)

---

## 2. Ledger Invariants & Account Chart (`ledger.service.ts:7-78`)

### 2.1 Core Accounting Engine Invariants
1. **Strict Balancing (`ledger.service.ts:43-58`):** `LedgerService.post(lines, meta, tx)` rejects empty postings, non-integer amounts, negative amounts, integers `> 2,147,483,647` (32-bit signed Postgres `Int` limit), lines with both debit and credit `0` or both `> 0`, and **any posting where `sum(debit) !== sum(credit)`** (`BadRequestException('Ledger must balance')`).
2. **Append-Only Trigger (`ledger_entry_append_only`, `20261011060000_m3_m5:588-589`):** PostgreSQL trigger blocks `UPDATE` and `DELETE` on `LedgerEntry`. Reversals and adjustments must insert new counter-entries.
3. **12 Chart Accounts (`Account`, `ledger.service.ts:7-24`):**

| Account Key | Type | Normal Balance | Admin Finance Description (`Finance.tsx:10-25`) |
|---|---|---|---|
| `GATEWAY_RECEIVABLE` | Asset | Debit | Gross cash owed by gateway less `GATEWAY_FEES` |
| `GATEWAY_FEES` | Expense | Debit | Gateway fee % recorded at capture (not reversed on refund) |
| `PAYOUTS_BANK` | Asset/Outflow | Credit (cash out) | Bank/UPI cash disbursed for prizes, redemptions, and refunds |
| `COIN_LIABILITY_PURCHASED` | Liability | Credit | Value of purchased coins owed (`wallet.purchased * coinValuePaise`) |
| `COIN_LIABILITY_EARNED` | Liability | Credit | Value of earned coins owed (`wallet.earned * coinValuePaise`) |
| `DUEL_ESCROW` | Liability | Credit | Coins staked inside open/waiting/matched/active paid duel rooms |
| `PRIZE_POOL_LIABILITY` | Liability | Credit | Entry-funded tournament prize pool held before award approval |
| `PRIZES_PAYABLE` | Liability | Credit | Approved tournament cash/coin prizes awaiting payout (`MARK_PAID` / `PAY_COINS`) |
| `SPONSOR_FUNDS` | Liability / Clearing | Credit *(broken: see `FIN-007`)* | Prizes funded by external sponsors (**never credited in code!**) |
| `PLATFORM_REVENUE` | Revenue | Credit | Recognized net platform income (series, tournament fees, duel rake, positive margins) |
| `PLATFORM_PRIZE_EXPENSE` | Expense | Debit | Tournament prizes funded by Testwise (`FundingSource.PLATFORM`) |
| `PLATFORM_PROMO_EXPENSE` | Expense | Debit | Marketing/promo cost (bonus pack coins, referrals, gamification, bot stakes, admin credits, redemption subsidies) |

---

## 3. Complete Journal Entry Schedule (All Event Postings)

| Business Event | Debit Lines (`Dr`) | Credit Lines (`Cr`) | Exact Source |
|---|---|---|---|
| **1. Gateway Capture (`COIN_TOPUP`)** | `GATEWAY_RECEIVABLE (amount)` <br>`GATEWAY_FEES (fee)` | `COIN_LIABILITY_PURCHASED (amount)` <br>`GATEWAY_RECEIVABLE (fee)` | `payments.service.ts:471,488` |
| **2. Top-Up Fulfillment Diff** (`diff = coins*cv - amount`) | If `diff > 0`: `PLATFORM_PROMO_EXPENSE (diff)` <br>If `diff < 0`: `COIN_LIABILITY_PURCHASED (-diff)` | If `diff > 0`: `COIN_LIABILITY_PURCHASED (diff)` <br>If `diff < 0`: `PLATFORM_REVENUE (-diff)` | `wallet.service.ts:357-360` |
| **3. Coin Spend (`SERIES_PURCHASE`)** | `COIN_LIABILITY_PURCHASED (p*cv)` <br>`COIN_LIABILITY_EARNED (e*cv)` | `PLATFORM_REVENUE (payable)` | `payments.service.ts:246-255` |
| **4. Coin Spend (`TOURNAMENT_ENTRY`)** | `COIN_LIABILITY_PURCHASED (p*cv)` <br>`COIN_LIABILITY_EARNED (e*cv)` | If `ENTRY_FEES`: `PRIZE_POOL_LIABILITY (pool)` + `PLATFORM_REVENUE (fee)` <br>Else: `PLATFORM_REVENUE (payable)` | `payments.service.ts:241-255` |
| **5. Paid Duel Join (Human)** | `COIN_LIABILITY_PURCHASED (p*cv)` <br>`COIN_LIABILITY_EARNED (e*cv)` | `DUEL_ESCROW (entry*cv)` | `wallet.service.ts:198-206` |
| **6. Paid Duel Bot Fill** | `PLATFORM_PROMO_EXPENSE (entry*cv)` | `DUEL_ESCROW (entry*cv)` | `duels.gateway.ts:379` |
| **7. Paid Duel Refund (User / Bot)** | `DUEL_ESCROW (entry*cv)` | User: `COIN_LIABILITY_PURCHASED / EARNED` <br>Bot: `PLATFORM_PROMO_EXPENSE` | `wallet.service.ts:224-230` <br>`paid-duels.service.ts:294` |
| **8. Paid Duel Win (Human Wins)** | `DUEL_ESCROW (2*entry*cv)` | `COIN_LIABILITY_PURCHASED (p*cv)` <br>`COIN_LIABILITY_EARNED (e*cv)` <br>`PLATFORM_REVENUE (rake*cv)` | `wallet.service.ts:254-262` |
| **9. Paid Duel Win (Bot Wins, `FIN-008`)** | `DUEL_ESCROW (2*entry*cv)` | `PLATFORM_PROMO_EXPENSE (entry*cv)` <br>`PLATFORM_REVENUE (entry*cv)` | `paid-duels.service.ts:273-277` |
| **10. Automatic Coin Grant / Admin Credit** | `PLATFORM_PROMO_EXPENSE (coins*cv)` (or `PRIZES_PAYABLE`) | `COIN_LIABILITY_EARNED / PURCHASED (coins*cv)` | `wallet.service.ts:144,809` |
| **11. Admin Manual Debit** | `COIN_LIABILITY_PURCHASED / EARNED (coins*cv)` | `PLATFORM_PROMO_EXPENSE (coins*cv)` | `wallet.service.ts:809` |
| **12. Tournament Reward `APPROVE`** | `PRIZE_POOL_LIABILITY` / `SPONSOR_FUNDS` / `PLATFORM_PRIZE_EXPENSE` (`rewardPaise`) | `PRIZES_PAYABLE (rewardPaise)` | `results.service.ts:195,213` |
| **13. Tournament Reward `MARK_PAID`** | `PRIZES_PAYABLE (rewardPaise)` | `PAYOUTS_BANK (rewardPaise)` | `results.service.ts:219` |
| **14. Tournament Reward `PAY_COINS`** | `PRIZES_PAYABLE (coins*cv)` | `COIN_LIABILITY_EARNED (coins*cv)` | `results.service.ts:217` -> `wallet.service.ts:144` |
| **15. Tournament Reward `WITHHOLD`** | `PRIZES_PAYABLE (rewardPaise)` | `prizeSource (rewardPaise)` | `results.service.ts:221` |
| **16. Reward Redemption `FULFILL`** (`margin = vp+ve - cost`) | `COIN_LIABILITY_PURCHASED (vp)` <br>`COIN_LIABILITY_EARNED (ve)` <br>`[PLATFORM_PROMO_EXPENSE (-margin) if < 0]` | `PAYOUTS_BANK (costPaise)` <br>`[PLATFORM_REVENUE (margin) if > 0]` | `wallet.service.ts:654-677` |
| **17. Refund Processed (`COIN_TOPUP`)** | `COIN_LIABILITY_PURCHASED (amountPaise)` <br>`[plus reverseTopUp diff reversal]` | `GATEWAY_RECEIVABLE (amountPaise)` <br>`[plus reverseTopUp diff]` | `payments.service.ts:645,656-664`, `wallet.service.ts:403-418` |
| **18. Refund Processed (`COINS` Order)** | If `ENTRY_FEES` tournament: `PRIZE_POOL_LIABILITY (prize)` + `PLATFORM_REVENUE (fee)` <br>Else: `PLATFORM_REVENUE (payable)` | `COIN_LIABILITY_PURCHASED (p*cv)` <br>`COIN_LIABILITY_EARNED (e*cv)` | `payments.service.ts:624-639` |

---

## 4. Accounting Balance Sheet Consistency & Known Discrepancies

### 4.1 Ledger vs. Wallet Liability Tie-Out
Under fixed `coinValuePaise = cv`:
- Sum of all `Wallet.purchased * cv` equals `COIN_LIABILITY_PURCHASED` net credit balance (**except** for coins currently in `wallet.held`, which stay in `COIN_LIABILITY_PURCHASED` / `EARNED` until `REDEEM_SETTLE` or `REDEEM_RELEASE` because `REDEEM_HOLD` posts **no** `LedgerEntry`!).
- Sum of `Wallet.held` splits across `Redemption` (`fromPurchased + fromEarned`) and `TOPUP_REFUND` holds (`TopupRefundHold:*`), keeping total `Wallet.purchased + Wallet.earned + Wallet.held` * `cv` reconciled to `COIN_LIABILITY_PURCHASED + COIN_LIABILITY_EARNED`.
- **Exception (`REVALUATION_DRIFT`):** Because `LedgerEntry` is immutable in paise while `Wallet` stores coin counts, changing `wallet.settings.coinValuePaise` makes historical ledger credits differ from live liability (`(purchased + earned + held) * new_cv`).

### 4.2 Discrepancies Summary
1. **`FIN-002` BI vs. Finance Revenue Mismatch:** `Finance.tsx` (`/v1/admin/finance/summary`) correctly computes net revenue as `creditPaise - debitPaise` on `PLATFORM_REVENUE`. `BusinessIntelligence.tsx` (`/v1/admin/enterprise/analytics/ltv`) erroneously sums raw `Order` amounts across top-ups, series, and contests.
2. **`FIN-007` Sponsor Deficit:** `SPONSOR_FUNDS` is only ever **debited** when `results.service.ts:195,213` approves a `SPONSOR`-funded prize; no code ever posts a credit to `SPONSOR_FUNDS`.
3. **`FIN-008` Bot Duel Win Overstatement:** When a bot wins a `PAID` duel room, `paid-duels.service.ts:273-277` credits `entryPaise` to `PLATFORM_REVENUE` and `entryPaise` to `PLATFORM_PROMO_EXPENSE`, whereas the actual economic outcome left `prizeCoins` inside `BotPersona.coinBalance` (ignoring whether `prizeCoins < 2 * entryCoins`).

---

## 5. Related Documents

- [REFUNDS-AND-RECONCILIATION.md](./REFUNDS-AND-RECONCILIATION.md)
- [COMPETITION-ECONOMICS.md](./COMPETITION-ECONOMICS.md)
- [BUSINESS-RISKS-AND-DEPENDENCIES.md](./BUSINESS-RISKS-AND-DEPENDENCIES.md)
