# Wallet User Journeys (Balance, Guide, Converter, Goals & Ledger History)

- **Title:** Student Wallet Hub, Bucket Transparency, Converter & Transaction History Journeys
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document covers every student-facing wallet screen and component (`WalletHome`, `WalletStrip`, `BalanceCard`, `CoinGuide`, `NextGoal`, `CoinConverter`, `EarnWays`, and infinite-scroll `TxnRow` ledger history), including disabled/frozen states and failure recovery.

### Source Files Inspected

- `apps/mobile/src/app/wallet/index.tsx` (1–187)
- `apps/mobile/src/app/wallet/guide.tsx` (1–71)
- `apps/mobile/src/components/Wallet.tsx` (1–181)
- `apps/mobile/src/components/WalletStrip.tsx` (1–327)
- `apps/mobile/src/components/CoinTools.tsx` (1–139)
- `apps/api/src/wallet/wallet.controller.ts` (39–52)
- `apps/api/src/wallet/wallet.service.ts` (43–129, 819–861)

---

## 2. Wallet Entry & Hub Flow (`/wallet`)

```mermaid
flowchart TD
    H["Home WalletStrip"] -->|"Tap Wallet / Guide"| W["/wallet (WalletHome)"]
    W --> G["GET /v1/wallet + GET /v1/wallet/transactions"]
    G -->|403 Forbidden| OFF["StateView: Wallet disabled"]
    G -->|Success| HUB["BalanceCard (Available, Purchased, Earned, Held)"]
    HUB --> ACT["Quick Actions Bar"]
    ACT -->|topUpEnabled & !frozen| TU["/wallet/topup"]
    ACT -->|redemptionsEnabled & !frozen| RW["/wallet/rewards"]
    ACT --> RD["/wallet/redemptions"]
    ACT -->|referral & autoGrants enabled| RF["/wallet/referral"]
    HUB --> TOOLS["NextGoal + RewardsCard + EarnWays"]
    HUB --> HIST["Transaction History (All / In / Out + Cursor Pagination)"]
```

### Detailed Screen Breakdown
1. **Home Entry (`WalletStrip.tsx`):** Shows compact available coins, top-up quick action, and rewards summary on the Home dashboard when `wallet.settings.enabled === true`.
2. **Wallet Hub (`wallet/index.tsx:44-160`):**
   - **Disabled Guard (`L49`):** If server returns HTTP `403` (`wallet.settings.enabled === false`), displays empty state `"Wallet off"` instead of raw error.
   - **Frozen Banner (`L69-74`):** When `wallet.frozen === true`, renders red alert banner with `wallet.frozenReason`, disables **Top Up** and **Rewards** quick-action tiles (`L95-96`), while leaving **My Rewards** (`/wallet/redemptions`), **Referral Hub**, and **Transaction History** accessible.
   - **Balance Card (`Wallet.tsx:94-125`):** Displays total `available = purchased + earned`, rupee equivalent via `coinsToPaise(wallet.available, coinValuePaise)`, and explicit 3-column breakdown: `Purchased`, `Earned`, `On hold`.
   - **CRM Compliance Notice (`wallet/index.tsx:77-84`):** Renders dynamic `crm.copy.wallet.redeemNotice` card if configured.
   - **3-Tier Referral Card (`L102-118`):** Shown only when `settings.automaticCoinGrantsEnabled && referral.enabled`, displaying `tierAPercent`, `tierBPercent`, `tierCPercent` pills.

---

## 3. Coin Education, Goals & Value Tools

1. **4-Step Coin Guide (`/wallet/guide`, `guide.tsx:26-64`):** Dynamically omits Step 2 (Buying Coins) if `!topUpEnabled` and Step 4 (Withdrawals/Rewards) if `!redemptionsEnabled`, and adjusts withdrawal copy between UPI-enabled (`withdrawBody`) vs merch/voucher-only (`withdrawNoUpi`).
2. **Next Goal Widget (`CoinTools.tsx:24-47`):** Queries `/v1/wallet/rewards`, filters `active && inStock && coinCost > 0`, finds the cheapest reward above `wallet.available`, and renders progress bar `Math.round((available / goal.coinCost) * 100)%` (or invites instant redemption if user can already afford the highest reward).
3. **Interactive Coin Converter (`CoinTools.tsx:52-93`):** Renders quick-select chips `[100, 500, 1000, 5000]` + numeric keypad converting arbitrary coins to ₹ via `coinValuePaise`, plus explicitly shows `wallet.withdrawable` (= `wallet.earned` when `upiPayoutsEnabled`, `0` otherwise) vs total `available`.
4. **Earn Ways Summary (`CoinTools.tsx:96-125`):** Dynamically reflects live config values (`automaticCoinGrantsEnabled`, `gamification.coins`, `wallet.settings.duelWinCoins`) so the displayed earning rules never drift from server logic. *(Note: hides gamification rows if `dailyEarnCap <= 0` even when `gamification.coins.enabled === true`, a subtle UI guard on `L105` vs backend behavior!)*

---

## 4. Transaction Ledger Filtering & Pagination (`wallet/index.tsx:27-43, 124-158`, `Wallet.tsx:146-172`)

- **API Pagination (`GET /v1/wallet/transactions?before=ISO`):** Cursor-paginated in batches of `50` ordered by `createdAt DESC`.
- **Client Filter Pills:** `All`, `In` (`purchasedDelta + earnedDelta > 0`), `Out` (`< 0`). Note: **filtering applies client-side to loaded pages**, so if 50 loaded rows have no `'In'` matches while `hasNextPage` is true, UI displays `"No matches in loaded history"` (`L144`) alongside **Load more**.
- **`REDEEM_SETTLE` UX Trick (`Wallet.tsx:150-168`):** Since coins leave `available` at `REDEEM_HOLD` time (`REDEEM_HOLD` shows negative delta + `"On hold"` subtitle), `REDEEM_SETTLE` shows `"Settled"` in muted gray rather than showing a confusing second `-X` deduction!

---

## 5. Related Documents

- [WALLET-ARCHITECTURE.md](../business/WALLET-ARCHITECTURE.md)
- [REWARD-JOURNEYS.md](./REWARD-JOURNEYS.md)
- [PURCHASE-JOURNEYS.md](./PURCHASE-JOURNEYS.md)
