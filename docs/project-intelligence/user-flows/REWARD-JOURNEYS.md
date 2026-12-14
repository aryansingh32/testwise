# Reward User Journeys (Gamification Check-In, Catalog Redemption, UPI & Tracking)

- **Title:** Student Earning, Gamification Claim & Catalog/UPI Redemption Journeys
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document maps all student reward journeys: (A) Daily check-in, streak milestone, XP level-up, and mission coin claiming (`RewardsCard`), (B) Browsing & filtering the Reward Catalog (`/wallet/rewards`), (C) Redeeming Merch, Vouchers, or UPI Cash (`/wallet/reward/[id]`), and (D) Managing pending/fulfilled redemptions (`/wallet/redemptions`).

### Source Files Inspected

- `apps/mobile/src/components/RewardsCard.tsx` (1–234)
- `apps/mobile/src/app/wallet/rewards.tsx` (1–108)
- `apps/mobile/src/app/wallet/reward/[id].tsx` (1–207)
- `apps/mobile/src/app/wallet/redemptions.tsx` (1–122)
- `apps/api/src/wallet/wallet.controller.ts` (87–108)
- `apps/api/src/wallet/wallet.service.ts` (421–694)
- `apps/api/src/engagement/game-coins.service.ts` (1–116)

---

## 2. Journey A: Gamification Rewards & Daily Check-In (`RewardsCard.tsx`)

1. **Visibility Gate (`RewardsCard.tsx:24-27`):** Completely hidden unless `gamification.coins.enabled && wallet.settings.enabled && wallet.settings.automaticCoinGrantsEnabled`.
2. **Home Compact Mode (`L61-132`):** When unclaimed today (`r.daily.claimable`), displays warm gold card with streak count & `Claim X Coins` pill calling `POST /v1/me/coin-rewards/daily/claim`. After claim, collapses into a 1-row `"Claimed"` strip.
3. **Wallet Full Mode (`L134-168`):** Displays current XP level, progress bar (`xpIntoLevel / xpForNext`), 7-day cycle tiles highlighting today, next streak milestone (`streakMilestones`), and today's IST cap status (`earnedTodayCoins / dailyEarnCap`).
4. **Daily Cap Conflict Handling:** If user hits `dailyEarnCap` via missions/level-ups prior to check-in, backend returns HTTP `409` (`"You have reached today's coin limit. Come back tomorrow."`, `game-coins.service.ts:113`), surfaced in Alert (`RewardsCard.tsx:38`).

---

## 3. Journey B: Reward Catalog, Validation & Redemption (`/wallet/rewards` -> `/wallet/reward/[id]`)

```mermaid
flowchart TD
    A["/wallet/rewards (Kind Chips: Merch / Voucher / UPI Cash)"] -->|"Tap Item"| B["/wallet/reward/:id"]
    B --> C{"Check Client & Server Gates"}
    C -->|"Vouchers/Merch: allowPurchasedCoins = true"| D1["Split Preview: Purchased 1st, Earned 2nd"]
    C -->|"UPI_CASH: allowPurchasedCoins = false"| D2["Earned Only + Adult DOB + UPI VPA Check"]
    D1 --> E["Optional: Variant Chip & Shipping Address Form"]
    D2 --> F["Enter UPI VPA (name@bank) -> Confirm"]
    E --> G["POST /v1/wallet/redeem (stable idempotencyKey)"]
    F --> G
    G --> H{"Voucher & autoApprove & code available?"}
    H -->|Yes| I["Instant FULFILLED: Code Assigned -> Alert + /wallet/redemptions"]
    H -->|No| J["PENDING Hold (REDEEM_HOLD) -> Admin Review Queue"]
```

### Detailed Screen Rules & Validations (`reward/[id].tsx:47-187`)
1. **Live Coin Split Preview (`L47-53, 159-163`):** Calculates `fromPurchased = allowPurchasedCoins ? min(purchased, coinCost) : 0` and `fromEarned = coinCost - fromPurchased` before submission, clearly informing the user which coin buckets will be consumed.
2. **Minimum Coin Balance Guard (`L102-103, 165`):** Disables Submit and shows notice if `wallet.available < wallet.settings.minRedemptionCoins`.
3. **UPI Cashout Adult/DOB Blocking (`L104-105, 166-175`):**
   - Missing `user.dateOfBirth`: shows inline prompt with **Add DOB** CTA routing to `/settings`.
   - `user.isMinor === true`: permanently blocks submit with `"minorUpiBlocked"` notice.
4. **Form Validations (`L60-71`):**
   - `MERCH`: requires variant selection (if `variants.length > 0`) and full `shippingAddressSchema` (10-digit phone, 6-digit pincode).
   - `UPI_CASH`: validates `upiVpaSchema` regex (`^[a-z0-9._-]{2,}@[a-z0-9]{2,}$`).
5. **Idempotency Stability (`L45`):** Uses a per-mount `newKey()` UUID so retrying after a network timeout replays safely without creating duplicate holds (`WalletService.redeem` checks `Redemption.idempotencyKey @unique`).

---

## 4. Journey C: Redemption Tracking, Voucher Copy & Cancellation (`/wallet/redemptions`)

`apps/mobile/src/app/wallet/redemptions.tsx:47-117`:
- **`PENDING` Status:** Renders **"Cancel request"** button with confirmation dialog calling `POST /v1/wallet/redemptions/:id/cancel` (`L55-74`). Server unlocks `held` coins back to original `purchased`/`earned` buckets (`REDEEM_RELEASE`), releases reserved voucher code / restores stock, and invalidates wallet queries.
- **`APPROVED` Status:** Cancel button disappears; awaiting Admin fulfillment (`MERCH` shipment / `UPI_CASH` transfer). Displays shipping summary.
- **`FULFILLED` Status:**
  - `VOUCHER`: Displays dashed gold card with `voucherCode` + optional `voucherPin` and 1-tap `Clipboard.setStringAsync` copy button (`L94-105`).
  - `UPI_CASH`: Displays VPA + bank UTR (`payoutRef`, `L106`).
  - `MERCH`: Displays `carrier` and `trackingNo` (`L107`).
- **`REJECTED` / `FAILED`:** Displays `rejectReason` alongside `"Coins returned"` notice (`L109`).

---

## 5. Related Documents

- [REWARD-ECONOMICS.md](../business/REWARD-ECONOMICS.md)
- [WALLET-JOURNEYS.md](./WALLET-JOURNEYS.md)
- [PURCHASE-JOURNEYS.md](./PURCHASE-JOURNEYS.md)
