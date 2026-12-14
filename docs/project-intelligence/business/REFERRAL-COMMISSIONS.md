# Multi-Tier Referral System & Commission Economics

- **Title:** 3-Tier Referral Tree, Signup Attribution Paths, Cycle Protection & Withdrawal Commissions
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document traces every invite-code generation path, three distinct signup/claim referral attribution handlers, PostgreSQL advisory cycle detection, 3-tier referral tree reporting, and UPI withdrawal commission payouts.

### Source Files Inspected

- `apps/api/src/referral/referral.controller.ts` (1–37)
- `apps/api/src/referral/referral.service.ts` (1–292)
- `apps/api/src/referral/referral-graph.ts` (1–16)
- `apps/api/src/referral/referral.service.spec.ts` (1–203)
- `apps/api/src/referral/referral-graph.spec.ts` (1–7)
- `apps/api/src/auth/auth.service.ts` (1–372)
- `apps/api/src/wallet/wallet.service.ts` (696–785)
- `apps/api/src/wallet/economy-safety.spec.ts` (1–232)
- `packages/shared/src/config.ts` (`referral.settings` L414–436)
- `apps/mobile/src/app/join.tsx` (1–45), `AuthForm.tsx` (1–183), `onboarding.tsx` (1–591), `wallet/referral.tsx` (1–419)

---

## 2. Referral Code Generation & Identity Graph

### 2.1 Code Format (`referral.service.ts:21-38`, `auth.service.ts:181`)
- Format: `'TW' + 6 chars` from unambiguous 30-character alphabet `'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'` (excludes `0, O, 1, I`).
- Generated lazily in `AuthService.register()` (if unique) and on demand in `ReferralService.getOrGenerateCode()` (retries up to 5 times on `P2002` collision, fallback to `TW` + base36 timestamp).
- Self-referential tree stored on `User.referredById` (`schema.prisma:89-91`), forming an N-ary forest up to unlimited depth (commissions walk 3 levels up).

### 2.2 Cycle Protection (`referral-graph.ts:1-16`)
- `lockReferralGraph(tx)`: Acquires PostgreSQL transaction-scoped advisory lock `pg_advisory_xact_lock(hashtextextended('testwise:referral-links', 0))`.
- `assertNoReferralCycle(tx, userId, referrerId)`: Rejects direct self-referral and walks recursive SQL CTE (`WITH RECURSIVE anc AS (...)`) across `referredById` up to `LIMIT 1000` hops checking `id = userId` to prevent `A -> B -> A` loops.

---

## 3. Three Referral Attribution & Signup Bonus Paths (`FIN-005`)

Every referral bonus requires `referral.settings.enabled && wallet.settings.enabled && wallet.settings.automaticCoinGrantsEnabled` and awards **EARNED** coins (`GAME_REWARD`), debiting `PLATFORM_PROMO_EXPENSE`.

| Entry Point | Source Line | Uses `lockReferralGraph` + Cycle Check? | Referrer Notification Sent? | Idempotency Keys (`WalletTxn`) |
|---|---|---|---|---|
| **1. `AuthService.register`** | `auth.service.ts:71-114` | **No** *(new user creation, cannot be ancestor of existing user unless recycled)* | **No** | `ref-welcome:${user.id}` <br>`ref-friend:${referrer.id}:${user.id}` |
| **2. `AuthService.onboard`** | `auth.service.ts:255-294` | **Yes** (`lockReferralGraph` + `assertNoReferralCycle`) | **Yes** (`COINS_CREDITED` when `referrerSignupBonusCoins > 0`) | `ref-onboard-student:${userId}` <br>`ref-onboard-referrer:${referrer.id}:${userId}` |
| **3. `ReferralService.claim` (`POST /v1/referral/claim`)** | `referral.service.ts:165-244` | **Yes** (`lockReferralGraph` + `assertNoReferralCycle`) | **Yes** (`COINS_CREDITED` for both when > 0) | `ref-signup-user:${userId}` <br>`ref-signup-referrer:${referrer.id}:${userId}` |

- **Double-Claim Prevention:** All three inspect `user.referredById` inside the transaction; once `referredById` is set (whether at register, onboard, or manual claim), subsequent attempts throw `ConflictException` (`claim`) or skip silently (`onboard`).
- **Defaults (`packages/shared/src/config.ts:428-435`):**
  - `referral.settings.enabled`: **`true`**
  - `signupBonusCoins` (new user): **`50`** earned coins (`₹5.00` value)
  - `referrerSignupBonusCoins` (inviter): **`25`** earned coins (`₹2.50` value)

---

## 4. Three-Tier Withdrawal Commission Engine (`wallet.service.ts:696-785`)

### 4.1 Trigger Condition (Crucial Limitation)
- Commissions are **NOT** paid on coin pack top-ups (`COIN_TOPUP`), test series purchases (`SERIES_PURCHASE`), paid tournaments, paid duels, vouchers, or merchandise!
- `distributeReferralCommissions` is invoked **exclusively** inside `WalletService.act` (`wallet.service.ts:679`) when:
  1. `redemption.reward.kind === 'UPI_CASH'` reaches `'FULFILLED'`, AND
  2. `redemption.costPaise >= referral.settings.minWithdrawalForCommissionPaise` (default **`1,000` paise = ₹10**), AND
  3. `referral.settings.enabled === true && wallet.settings.enabled === true && wallet.settings.automaticCoinGrantsEnabled === true`.

### 4.2 Commission Calculation & Walk-Up Algorithm

```mermaid
flowchart TD
    W["Source User completes UPI_CASH >= ₹10 (costPaise)"] --> A["Walk 1: Upline Tier A (referredBy)"]
    A -->|"pct = tierAPercent (3%)"| A_C["commissionPaise = round(costPaise * 3 / 100) -> floor(commissionPaise / coinValuePaise) EARNED"]
    A --> B["Walk 2: Upline Tier B (referredBy.referredBy)"]
    B -->|"pct = tierBPercent (2%)"| B_C["commissionPaise = round(costPaise * 2 / 100) -> floor(commissionPaise / coinValuePaise) EARNED"]
    B --> C["Walk 3: Upline Tier C (tierB.referredBy)"]
    C -->|"pct = tierCPercent (1%)"| C_C["commissionPaise = round(costPaise * 1 / 100) -> floor(commissionPaise / coinValuePaise) EARNED"]
```

- **Cycle Guard (`wallet.service.ts:721-728`):** Maintains `seen = new Set([sourceUserId])`; breaks immediately if `upline.id` was already visited.
- **Suspended User Filter:** Skips crediting (`continue`) if `upline.status !== 'ACTIVE'`, **while still walking up** to `upline.referredById` (`L730`)!
- **Exact Math (`wallet.service.ts:746-751`):**
  - `commissionPaise = Math.round(withdrawalPaise * (tier.percent / 100))`
  - `coins = Math.floor(commissionPaise / Math.max(1, coinValuePaise))`
  - If `coins <= 0`: skipped (no sub-coin row).
  - Creates `ReferralCommission` audit row (`tier: 'A'|'B'|'C'`, `percent`, `amountPaise: commissionPaise`, `coinsAwarded: coins`, `status: 'CREDITED'`) + calls `grantAutomatic(..., 'GAME_REWARD', { idempotencyKey: 'ref-comm:' + redemptionId + ':' + tier })` + sends push/inbox notification.
- **Note on Setting Hint vs. Default (`FIN` observation):** Notice `apps/admin/src/pages/Settings.tsx:41-43` hint copy claims `"Defaults to 0%"`, whereas `packages/shared/src/config.ts:430-434` actually sets defaults to **`tierAPercent: 3`, `tierBPercent: 2`, `tierCPercent: 1`** and `enabled: true`!

---

## 5. `[ILLUSTRATIVE EXAMPLE FROM VERIFIED CONFIG]` Commission Cost Model

At defaults (`referral.settings`: `enabled = true`, `signupBonusCoins = 50`, `referrerSignupBonusCoins = 25`, `tierA = 3%`, `tierB = 2%`, `tierC = 1%`, `minWithdrawalForCommissionPaise = 1000`, `coinValuePaise = 10`):
1. **On New User Invite Registration / Claim:**
   - Invitee receives **50 earned coins** (₹5.00 promo expense -> `COIN_LIABILITY_EARNED`).
   - Referrer receives **25 earned coins** (₹2.50 promo expense -> `COIN_LIABILITY_EARNED`).
   - Total immediate CAC promo liability = **₹7.50 per referred user** (even before revenue).
2. **On ₹100.00 (`10,000p`) Adult UPI Cashout Fulfillment:**
   - **Tier A (3%):** `round(10000 * 0.03) = 300p` -> `floor(300 / 10) = 30` earned coins (₹3.00).
   - **Tier B (2%):** `round(10000 * 0.02) = 200p` -> `20` earned coins (₹2.00).
   - **Tier C (1%):** `round(10000 * 0.01) = 100p` -> `10` earned coins (₹1.00).
   - Total commission payout = **60 earned coins (₹6.00)** = **6.0%** effective expense on `UPI_CASH` cashouts (compounding on any `3% -> 2% -> 1%` chain). Note: On a `₹15` (`1,500p`) UPI withdrawal, Tier C is `15p / 10 = floor(1.5) = 1` coin (`₹0.10`, a `0.67%` effective rate due to `Math.floor`).

---

## 6. Related Documents

- [REFERRAL-JOURNEYS.md](../user-flows/REFERRAL-JOURNEYS.md)
- [REWARD-ECONOMICS.md](./REWARD-ECONOMICS.md)
- [BUSINESS-RISKS-AND-DEPENDENCIES.md](./BUSINESS-RISKS-AND-DEPENDENCIES.md)
