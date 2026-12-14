# Reward Economics: Gamification Grants, Merch, Vouchers & UPI Cashouts

- **Title:** Reward Catalog Spreads, Study Gamification Coin Grants, Daily Caps & Payout Controls
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document analyzes both sides of Testwise's reward economics: (A) **Automatic / Gamification Coin Grants** (check-ins, streak milestones, XP level-ups, daily missions, casual duels, welcome bonuses) and (B) **Wallet Reward Catalog Redemptions** (`MERCH`, `VOUCHER`, `UPI_CASH`, `OTHER`).

### Source Files Inspected

- `apps/api/src/engagement/game-coins.service.ts` (1–116)
- `apps/api/src/engagement/engagement.services.ts` (1–95)
- `apps/api/src/engagement/rewards.spec.ts` (1–78)
- `apps/api/src/wallet/wallet.service.ts` (1–861)
- `apps/api/src/auth/auth.service.ts` (1–372)
- `apps/api/src/duels/duels.service.ts` (1–405)
- `packages/shared/src/config.ts` (`wallet.settings` L367–413, `gamification.coins` L479–508, `gamification.xp` L225–245)
- `packages/shared/src/paid-duels.ts` (`levelForXp` L84–90)
- `packages/shared/src/wallet.ts` (1–227)
- `apps/api/prisma/seed.ts` (L386–412)
- `apps/mobile/src/components/RewardsCard.tsx` (1–234)
- `apps/mobile/src/app/wallet/rewards.tsx` (1–108), `reward/[id].tsx` (1–207), `redemptions.tsx` (1–122)

---

## 2. Gamification & Study Coin Grants (`GameCoinsService`)

### 2.1 Master Gate & IST Daily Earn Cap
- **Requirements:** `gamification.coins.enabled === true` AND `wallet.settings.enabled === true` AND `wallet.settings.automaticCoinGrantsEnabled === true` (`game-coins.service.ts:57-58`).
- **Default Configuration (`packages/shared/src/config.ts:479-508`):** Currently **disabled** (`enabled: false`, `dailyRewards: [0,0,0,0,0,0,0]`, `streakMilestones: []`, `levelUpCoinsBase: 0`, `levelUpCoinsMax: 0`, `missionCoins: 0`, `xpPerLevel: 100`, `dailyEarnCap: 0`).
- **IST Daily Cap Enforcement (`game-coins.service.ts:24-48`):**
  - Uses IST midnight (`istDayStart()`, UTC+5:30).
  - Locks `User` row `FOR UPDATE`, sums all today's `WalletTxn` where `type === 'GAME_REWARD'`, computes `room = cap > 0 ? Math.max(0, cap - earnedToday) : coins` (Wait: note if `dailyEarnCap === 0` while `enabled === true`, `cap > 0 ? ... : coins` makes `0` mean **unlimited**, unless individual reward numbers are `0`!).
  - **Cross-Module Interaction Edge Case:** Referral bonuses and withdrawal commissions ALSO emit `type: 'GAME_REWARD'` (`referral.service.ts:227`, `wallet.service.ts:751`). While referral payouts are *not* capped by `dailyEarnCap`, they **inflate** the `earnedToday` total checked by `GameCoinsService.grant()`, potentially exhausting a referrer's study/check-in cap for that day!

### 2.2 Reward Formulas
1. **Daily Check-In (`claimDaily`, `game-coins.service.ts:104-115`):**
   - Idempotency key: `game:daily:${userId}:${istDateKey}`.
   - Coin amount: `dailyRewards[(Math.max(1, u.streakDays) - 1) % 7]` (cycles 7-day array by current streak).
   - If `dailyEarnCap` already reached before claiming: throws `ConflictException('You have reached today’s coin limit. Come back tomorrow.')`.
2. **Streak Milestones (`checkInStreak`, `L67-76`):**
   - Uses `runStart = istDateKey(new Date(Date.now() - (streakDays - 1) * 86_400_000))` so a user who breaks and restarts a streak can earn the milestone again on a new run!
   - Key: `game:streak:${userId}:${runStart}:${m.days}`.
3. **XP Level-Up (`xpGained`, `L56-65`, `paid-duels.ts:84-90`):**
   - Formula: Level `n` starts at total XP `>= xpPerLevel * n * (n - 1) / 2` (`levelForXp`, e.g., with `xpPerLevel = 100`: Level 1 = 0, Level 2 = 100, Level 3 = 300, Level 4 = 600).
   - Per crossed level `lvl` from `before + 1` to `after`: grants `Math.min(levelUpCoinsBase * lvl, levelUpCoinsMax)` under key `game:level:${userId}:${lvl}` (once per lifetime level).
4. **Daily Missions (`missionCompleted`, `engagement.services.ts:78-85`):**
   - Awards mission XP first; if XP awarded successfully, calls `game.missionCompleted(userId, missionId, title, day)`. If wallet call throws transiently, `MissionsService` avoids marking failure fatally so a subsequent refresh/mission check retries `game:mission:${userId}:${day}:${missionId}` without duplicating XP (`rewards.spec.ts:53-77`).
5. **Newcomer Welcome Bonus (`auth.service.ts:297-305`):**
   - Key `newcomer-welcome:${userId}`, amount `wallet.settings.newcomerBonusCoins` (`0` default).
6. **Casual Human Duel Win (`duels.service.ts:179-184`):**
   - Only when `!duel.botPersonaId` and `wallet.settings.duelWinCoins > 0` (`0` default).

---

## 3. Reward Catalog Redemptions (`MERCH`, `VOUCHER`, `UPI_CASH`, `OTHER`)

Implemented in `WalletService.rewards`, `redeem`, `cancel`, `act` (`wallet.service.ts:421-694`):

### 3.1 Catalog Item Controls (`RewardItem`, `schema.prisma:2192-2222`)
- `coinCost`: Coins deducted from student wallet on hold.
- `valuePaise`: Face value (UPI cash payout or voucher MRP shown to user).
- `costPaise`: Actual INR cash/wholesale unit cost to Testwise used in ledger settlement (`Cr PAYOUTS_BANK`).
- `allowPurchasedCoins`: Whether `wallet.purchased` can fund the redemption (`false` forced for `UPI_CASH`).
- `stock`: Null = unlimited; for `VOUCHER`, unassigned `VoucherCode` rows (`redemptionId IS NULL`) determine availability!
- `perUserLimit`: Count of non-`CANCELLED`/`REJECTED`/`FAILED` redemptions for `(userId, rewardId)`.
- `autoApprove`: Grants instant fulfillment for `VOUCHER` items when a valid unassigned `VoucherCode` exists. Global fallback: `wallet.settings.autoApproveBelowCoins > 0 && coinCost <= autoApproveBelowCoins` (for `VOUCHER` only; **`UPI_CASH` NEVER auto-approves**).

### 3.2 Redemption Lifecycle & Accounting Margins

```mermaid
stateDiagram-v2
    [*] --> PENDING: redeem() -> REDEEM_HOLD (purchased/earned -> held)
    PENDING --> FULFILLED: Auto-approve VOUCHER (REDEEM_SETTLE + ledger margin)
    PENDING --> APPROVED: Admin APPROVE (wallet.write)
    PENDING --> CANCELLED: Student cancel() -> REDEEM_RELEASE
    PENDING --> REJECTED: Admin REJECT -> REDEEM_RELEASE
    APPROVED --> FULFILLED: Admin FULFILL -> REDEEM_SETTLE + ledger + UPI Commissions
    APPROVED --> FAILED: Admin FAIL -> REDEEM_RELEASE
    APPROVED --> REJECTED: Admin REJECT -> REDEEM_RELEASE
```

- **Bucket Hold Split (`wallet.service.ts:535-538`):**
  - If `UPI_CASH`: requires `wallet.settings.upiPayoutsEnabled && policy.money.cashRewardsEnabled`, DOB present, `!isMinor`, `allowPurchasedCoins === false`, valid UPI VPA (`upiVpaSchema`), and **`wallet.earned >= coinCost`**.
  - Otherwise: `fromPurchased = reward.allowPurchasedCoins ? Math.min(w.purchased, reward.coinCost) : 0`; `fromEarned = reward.coinCost - fromPurchased`.
- **Margin Posting (`wallet.service.ts:654-677`):**
  - `vp = r.fromPurchased * coinValuePaise`, `ve = r.fromEarned * coinValuePaise`.
  - `margin = (vp + ve) - r.costPaise`.
  - Ledger:
    - `Dr COIN_LIABILITY_PURCHASED (vp)` (if > 0)
    - `Dr COIN_LIABILITY_EARNED (ve)` (if > 0)
    - `Dr PLATFORM_PROMO_EXPENSE (-margin)` (if `margin < 0`)
    - `Cr PAYOUTS_BANK (r.costPaise)` (if > 0)
    - `Cr PLATFORM_REVENUE (margin)` (if `margin > 0`)
- **Dual Approval (`L647-648`):** If `isUpi && r.costPaise > payments.policy.refundDualApprovalAbovePaise` (default `50,000p` = ₹500), fulfillment rejects if `r.reviewedById === actor.id` — requiring two distinct admins to approve and fulfill.
- **Automated UPI Transfer (`FIN-010`):** Zero RazorpayX / bank-payout integration exists! Admin fulfillment of `UPI_CASH` manually records `payoutRef` (UTR) after offline bank/UPI transfer.

---

## 4. `[ILLUSTRATIVE EXAMPLE FROM VERIFIED CONFIG]` Seeded Catalog Margins

From `apps/api/prisma/seed.ts:386-411` at `coinValuePaise = 10` (`₹0.10/coin`):

| Seeded Item | Kind | Coin Cost | Liability Value (`coins * 10p`) | Actual Platform Cost (`costPaise`) | Ledger Margin (`PLATFORM_REVENUE`) | Commission Triggered? |
|---|---|---:|---:|---:|---:|---|
| **Testwise Hoodie** | `MERCH` | 12,000 | ₹1,200.00 | ₹650.00 | **+₹550.00** (`+45.8%`) | No |
| **Goodies Kit** | `MERCH` | 5,000 | ₹500.00 | ₹300.00 | **+₹200.00** (`+40.0%`) | No |
| **₹100 Shopping Voucher** | `VOUCHER` | 1,200 | ₹120.00 | ₹95.00 | **+₹25.00** (`+20.8%`) | No |
| **₹100 to UPI** | `UPI_CASH` | 1,100 | ₹110.00 | ₹100.00 | **+₹10.00** (`+9.1%`) | **Yes** (`₹100 >= ₹10` -> up to 6% = 60 earned coins = ₹6.00) |

---

## 5. Related Documents

- [WALLET-ARCHITECTURE.md](./WALLET-ARCHITECTURE.md)
- [REFERRAL-COMMISSIONS.md](./REFERRAL-COMMISSIONS.md)
- [REWARD-JOURNEYS.md](../user-flows/REWARD-JOURNEYS.md)
