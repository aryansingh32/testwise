# Business Module — Wallet, Payments, Refunds, Escrow & Referrals

**Source of Truth Audited:** `apps/api/src/{wallet,payments,referral,store,tournaments,results,admin,engagement,duels}` & `apps/api/prisma/{schema.prisma,migrations}`  
**Companion Findings Report:** [10-WALLET-PAYMENTS-AUDIT.md](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/10-WALLET-PAYMENTS-AUDIT.md)

---

## 1. Dual-Bucket Wallet Model & Transitions

Every student has one `Wallet` row with three non-negative integer coin counters enforced by PostgreSQL `CHECK ("purchased" >= 0 AND "earned" >= 0 AND "held" >= 0)` (`wallet_non_negative`), plus monotonic audit counters `lifetimePurchased` and `lifetimeEarned`. Every balance mutation executes inside `WalletService.move()` and appends an immutable `WalletTxn` row (DB trigger `wallet_txn_append_only` blocks `UPDATE` and `DELETE`).

### Bucket Semantics
| Bucket | Source | Spendable On | Withdrawable to `UPI_CASH`? |
|---|---|---|---|
| `purchased` | `COIN_TOPUP` (`RAZORPAY`, `MANUAL_UPI`, `MOCK`), `ADMIN_CREDIT` (purchased) | Store series, paid tournaments, merch/vouchers (when `allowPurchasedCoins=true`), duels (when `entrySource` allows adults) | **Never** (blocked in app + Zod; minors restricted to `EARNED_ONLY` in duels) |
| `earned` | `EARN_PRIZE`, `EARN_DUEL`, `DUEL_PRIZE` (earned portion), `GAME_REWARD` (missions/streaks/levels/referrals), `ADMIN_CREDIT` (earned) | Everything above **plus** `UPI_CASH` redemptions | **Yes** (adults only, when `upiPayoutsEnabled && cashRewardsEnabled`) |
| `held` | Pending `Redemption` holds (`REDEEM_HOLD`), `COIN_TOPUP` refund holds (`TopupRefundHold`) | Locked; unspendable until settled or released | N/A |

### Bucket Transition Matrix
| Event / `WalletTxnType` | `purchased` | `earned` | `held` | Priority / Split Rule | Source Location |
|---|---|---|---|---|---|
| `TOPUP` | `+coins` | `0` | `0` | `coins = snapshot.coins + snapshot.bonusCoins` | `wallet.service.ts:430` |
| `TopupRefundHold` (reuses `REDEEM_HOLD`) | `-coins` | `0` | `+coins` | Full unspent top-up only (**keyed by `orderId` — see `FIN-002`**) | `wallet.service.ts:460` |
| `TopupRefundRelease` (reuses `REDEEM_RELEASE`) | `+coins` | `0` | `-coins` | On refund reject/fail (**leaves Order `REFUND_PENDING` on fail — see `FIN-002`**) | `wallet.service.ts:473` |
| `TOPUP_REFUND` | `0` (or `-coins`) | `0` | `-coins` (or `0`) | Reverses held (or purchased if legacy no-hold) | `wallet.service.ts:490` |
| `SPEND` (Store / Tournament `COINS` order) | `-fromP` | `-fromE` | `0` | **`purchased` first** (`fromP = min(purchased, coins)`) | `wallet.service.ts:369` |
| `SPEND_REFUND` | `+fromP` | `+fromE` | `0` | Restores exact `spend:${orderId}` split | `wallet.service.ts:383` |
| `CompeteService.buyCosmetic` (**`ADMIN_DEBIT` bug**) | `-fromP` | `-fromE` | `0` | **BUG: `earned` first, no frozen check (`FIN-012`)** | `compete.service.ts:1468` |
| `REDEEM_HOLD` (`UPI_CASH`) | `0` | `-coinCost` | `+coinCost` | `earned` only (`allowPurchasedCoins` forced `false`) | `wallet.service.ts:644` |
| `REDEEM_HOLD` (Merch / Voucher / Other) | `-fromP` | `-fromE` | `+coinCost` | `purchased` first if `allowPurchasedCoins`, else `earned` only | `wallet.service.ts:644` |
| `REDEEM_RELEASE` (Cancel / Reject / Fail) | `+fromP` | `+fromE` | `-coinCost` | Restores exact `Redemption` split | `wallet.service.ts:692` |
| `REDEEM_SETTLE` (Instant Voucher or Admin `FULFILL`) | `0` | `0` | `-coinCost` | Permanently burns `held` | `wallet.service.ts:646,742` |
| `DUEL_ENTRY` | `-fromP` | `-fromE` | `0` | `EARNED_ONLY`, `EARNED_FIRST`, or `ANY` (`purchased` first); minors forced `EARNED_ONLY` | `wallet.service.ts:206` |
| `DUEL_REFUND` | `+fromP` | `+fromE` | `0` | Restores exact `duel:entry:${roomId}:${cycle}:${userId}` split | `wallet.service.ts:225` |
| `DUEL_PRIZE` (1v1 & Team) | `+min(pStakes, prize)` | `+rem` | `0` | Preserves `purchased` classification (fee taken from `earned` first) | `wallet.service.ts:259,313` |
| `EARN_PRIZE` (Tournament `PAY_COINS`) | `0` | `+floor(p/v)` | `0` | Sub-coin paise remainder left in `PRIZES_PAYABLE` (`FIN-008`) | `results.service.ts:434` |
| `GAME_REWARD` (Missions/Streaks/Levels/Referrals) | `0` | `+coins` | `0` | Gated by `automaticCoinGrantsEnabled`; referral bypasses `dailyEarnCap` (`FIN-010`) | `game-coins.service.ts:44`, `wallet.service.ts:829` |
| `ADMIN_CREDIT` / `ADMIN_DEBIT` | `±amt` (if `PURCHASED`) | `±amt` (if `EARNED`) | `0` | Manual admin adjustment (`wallet.adjust`) | `wallet.service.ts:890` |

---

## 2. State Machines

### 2.1 Order Lifecycle (`OrderStatus`)
```mermaid
stateDiagram-v2
    [*] --> CREATED: "createOrder (payable > 0)"
    [*] --> PAID: "createOrder (payable == 0) / createCoinOrder"
    CREATED --> PAID: "Webhook capture / verifyRazorpay / poll fetchStatus"
    CREATED --> PENDING_REVIEW: "submitManualUtr (MANUAL_UPI)"
    CREATED --> FAILED: "Webhook payment.failed"
    CREATED --> CANCELLED: "expireOrders (past expiresAt) / reg cancel"
    CANCELLED --> PENDING_REVIEW: "submitManualUtr (if reason='Checkout expired', no age cap)"
    CANCELLED --> PAID: "Late webhook capture (auto-refund triggered)"
    FAILED --> PAID: "Late webhook capture (auto-refund triggered)"
    PENDING_REVIEW --> PAID: "reviewManualUpi(approved=true)"
    PENDING_REVIEW --> FAILED: "reviewManualUpi(approved=false)"
    PAID --> REFUND_PENDING: "requestRefund()"
    REFUND_PENDING --> PAID: "rejectRefund() [when no open refunds left]"
    REFUND_PENDING --> REFUND_PENDING: "BUG: processRefund() gateway fail leaves REFUND_PENDING"
    REFUND_PENDING --> REFUNDED: "processRefund() [sum(PROCESSED) >= amountPaise]"
```

### 2.2 Refund Lifecycle (`RefundStatus`) & Dual-Approval Path
```mermaid
stateDiagram-v2
    [*] --> REQUESTED: "requestRefund (Admin or System)"
    REQUESTED --> PROCESSED: "autoApprove=true (System, OR BYPASS via EnterprisePayments / refund-tie)"
    REQUESTED --> APPROVED: "approveRefund (actor != requestedBy)"
    REQUESTED --> REJECTED: "rejectRefund"
    APPROVED --> PROCESSED: "amount <= threshold -> processRefund"
    APPROVED --> APPROVED: "amount > threshold -> wait 2nd admin (!= approvedById)"
    APPROVED --> PROCESSED: "2nd distinct approveRefund -> processRefund"
    APPROVED --> REJECTED: "rejectRefund"
    APPROVED --> FAILED: "Gateway HTTP error (releases TopupRefundHold)"
```

> [!WARNING]
> **Parallel Uncoupled State Machine:** `RefundWorkflow` (enterprise admin table) uses lowercase strings (`requested`, `under_review`, `approved`, `rejected`, `completed`) with **no enforced transitions** (`FIN-001`). Calling `/refunds/:id/process` jumps straight to `requestRefund(..., autoApprove=true)`.

### 2.3 Redemption Lifecycle (`RedemptionStatus`)
```mermaid
stateDiagram-v2
    [*] --> FULFILLED: "instantVoucher (autoApprove && VOUCHER && VoucherCode available)"
    [*] --> APPROVED: "autoApprove && !isUpi (not instant voucher)"
    [*] --> PENDING: "Standard / UPI_CASH (autoApprove always false for UPI)"
    PENDING --> CANCELLED: "User cancel (releases coins + code/stock)"
    PENDING --> REJECTED: "Admin REJECT (releases coins + code/stock)"
    PENDING --> APPROVED: "Admin APPROVE (sets reviewedById)"
    PENDING --> FULFILLED: "Admin FULFILL (non-UPI only; skips APPROVE)"
    APPROVED --> REJECTED: "Admin REJECT"
    APPROVED --> FAILED: "Admin FAIL (releases coins + code/stock)"
    APPROVED --> FULFILLED: "Admin FULFILL (UPI requires distinct actor if cost > threshold)"
```

### 2.4 Paid Duel Room Lifecycle (`DuelRoom.status`)
```mermaid
stateDiagram-v2
    [*] --> OPEN: "Offer created / autoReplenish"
    OPEN --> WAITING: "First player joins (holdDuelEntry, cycle+1)"
    OPEN --> CANCELLED: "Scheduled startsAt passed with 0 players"
    WAITING --> OPEN: "Last player leaves / unscheduled waitingUntil lapsed (refunds)"
    WAITING --> MATCHED: "All seats filled OR prepareScheduledTeams (bots optional)"
    WAITING --> CANCELLED: "Scheduled startsAt underfilled / team leave drops below min (refunds)"
    MATCHED --> WAITING: "Scheduled player leaves >30s before start (refunds)"
    MATCHED --> ACTIVE: "startRoom (all checked in)"
    MATCHED --> CANCELLED: "readyBy passed / duel cancelled (refunds)"
    ACTIVE --> FINISHED: "settle (payDuelPrize / payTeamDuelPrizes / DRAW refund)"
    ACTIVE --> CANCELLED: "Admin cancel / duel abandoned (refunds)"
```

---

## 3. Payment Provider Flow Comparison

| Provider | Configured? | Order Creation | Confirmation | Refunds | Key Risks |
|---|---|---|---|---|---|
| `MOCK` | `NODE_ENV !== 'production'` | Fake `mock_order_${receiptNo}` | Self-signed HMAC webhook (`x-mock-signature`) | Fake `mock_refund_*` | Non-`production` staging envs can mint coins (`FIN-013`) |
| `RAZORPAY` | `keyId && keySecret && webhookSecret` | `/orders` + optional `/payment_links` (+ callback retry) inside TX | `x-razorpay-signature` webhook OR `verifyRazorpayPayment` OR `myOrder` `fetchStatus` | `/payments/:id/refund` | TX holds lock across 10–40s HTTP (`FIN-004`); no webhook currency check (`FIN-006`); `REFUND_PROCESSED` no-op (`FIN-006`); silent fallback to `MANUAL_UPI` (`FIN-013`) |
| `MANUAL_UPI` | `payments.manualUpi.enabled` | Snapshot `{upiId, payeeName, reviewHours}`, no gateway call | Student submits 12-digit unique UTR → `PENDING_REVIEW` → Admin `reviewManualUpi` | **Blocked** in `requestRefund` (`payments.service.ts:668`) | Expired orders resurrectable forever; no dual-approval; no bank-refund workflow (`FIN-020`) |
| `PAYTM` | Always `false` | Throws not available | Returns `false` | Throws not available | Dead adapter; triggers silent `MANUAL_UPI` fallback if selected (`FIN-013`) |
| `COINS` | When `wallet.enabled` | `createCoinOrder` (instant `PAID`, `Math.ceil` coins) | Immediate wallet debit inside TX | `refundSpend` restores exact split | Live `coinValuePaise` re-read breaks refunds on rate change (`FIN-005`); `amountPaise` rounded up (`FIN-015`) |

---

## 4. Double-Entry Ledger Accounts & Postings

All postings pass through `LedgerService.post()` (`ledger.service.ts:41-66`), which asserts known accounts, non-negative single-sided integer paise (`<= 2,147,483,647`), and `SUM(debit) === SUM(credit)` per `txnId`.

### Chart of Accounts (`ledger.service.ts:7-26`)
- **Assets / Receivables:** `GATEWAY_RECEIVABLE`, `MANUAL_UPI_BANK`, `PAYOUTS_BANK` (credit-normal outbound settlement tracking), `SPONSOR_FUNDS`
- **Expenses:** `GATEWAY_FEES`, `PLATFORM_PRIZE_EXPENSE`, `PLATFORM_PROMO_EXPENSE`
- **Liabilities:** `COIN_LIABILITY_PURCHASED`, `COIN_LIABILITY_EARNED`, `DUEL_ESCROW`, `PRIZE_POOL_LIABILITY`, `PRIZES_PAYABLE`
- **Revenue:** `PLATFORM_REVENUE`

### Journal Entry Catalog
| Business Event | Debit Account(s) | Credit Account(s) | Notes |
|---|---|---|---|
| **Gateway Capture — `COIN_TOPUP`** (`payments.service.ts:601`) | `GATEWAY_RECEIVABLE` (`amountPaise`) | `COIN_LIABILITY_PURCHASED` (`amountPaise`) | Separate entry: `GATEWAY_FEES` Dr / `GATEWAY_RECEIVABLE` Cr (`fee`) |
| **Top-up Bonus/Margin True-Up** (`wallet.service.ts:435-437`) | Bonus: `PLATFORM_PROMO_EXPENSE` (`diff`) / Margin: `COIN_LIABILITY_PURCHASED` (`-diff`) | Bonus: `COIN_LIABILITY_PURCHASED` (`diff`) / Margin: `PLATFORM_REVENUE` (`-diff`) | `diff = (coins + bonusCoins) * coinValuePaise - amountPaise` |
| **Manual UPI Top-Up Approval** (`payments.service.ts:414`) | `MANUAL_UPI_BANK` (`amountPaise`) | `COIN_LIABILITY_PURCHASED` (`amountPaise`) | Followed by Bonus/Margin true-up in `fulfilTopUp` |
| **Gateway Capture — Series / Tournament** (`payments.service.ts:601`) | `GATEWAY_RECEIVABLE` (`amountPaise`) | `PRIZE_POOL_LIABILITY` (`prize`), `PLATFORM_REVENUE` (`amountPaise - prize`) | Plus `GATEWAY_FEES` entry (`fee`) |
| **Coin Purchase — Series / Tournament** (`payments.service.ts:289`) | `COIN_LIABILITY_PURCHASED` (`p * v`), `COIN_LIABILITY_EARNED` (`e * v`) | `PRIZE_POOL_LIABILITY` (`prize`), `PLATFORM_REVENUE` (`payablePaise - prize`) | Uses `paiseToCoins` (`Math.ceil`); no `coinValuePaise` snapshot (`FIN-005`) |
| **Gateway Refund** (`payments.service.ts:785`) | `PRIZE_POOL_LIABILITY` (`prizePart`), `COIN_LIABILITY_PURCHASED` (top-up) or `PLATFORM_REVENUE` (`amount - prizePart`) | `GATEWAY_RECEIVABLE` (`amountPaise`) | Top-up also reverses bonus/margin true-up; `GATEWAY_FEES` not reversed |
| **Coin Order Refund** (`payments.service.ts:779-789`) | `PRIZE_POOL_LIABILITY` (`prizePart`), `PLATFORM_REVENUE` (`amount - prizePart`) | `COIN_LIABILITY_PURCHASED` (`fromP * liveV`), `COIN_LIABILITY_EARNED` (`fromE * liveV`) | **Unbalanced if `coinValuePaise` changed (`FIN-005`)** |
| **Earned Coins / Promo / Referral** (`wallet.service.ts:141`) | `PLATFORM_PROMO_EXPENSE` (or `PRIZES_PAYABLE`) | `COIN_LIABILITY_EARNED` (`coins * v`) | Referral bonuses & commissions debit `PLATFORM_PROMO_EXPENSE` |
| **Tournament Prize Approve** (`results.service.ts:430`) | `PRIZE_POOL_LIABILITY` / `SPONSOR_FUNDS` / `PLATFORM_PRIZE_EXPENSE` | `PRIZES_PAYABLE` (`rewardPaise`) | Single-admin; no dual approval (`FIN-008`) |
| **Tournament Prize Mark Paid** (`results.service.ts:436`) | `PRIZES_PAYABLE` (`rewardPaise`) | `PAYOUTS_BANK` (`rewardPaise`) | Reversal on `WITHHOLD` after `APPROVED` flips back to `prizeSource` |
| **Tournament Prize Pay Coins** (`results.service.ts:434`) | `PRIZES_PAYABLE` (`floor(p/v) * v`) | `COIN_LIABILITY_EARNED` (`floor(p/v) * v`) | Sub-coin remainder left in `PRIZES_PAYABLE` (`FIN-008`) |
| **Redemption Fulfill (Instant / Admin)** (`wallet.service.ts:650,746`) | `COIN_LIABILITY_PURCHASED` (`p*v`), `COIN_LIABILITY_EARNED` (`e*v`), `PLATFORM_PROMO_EXPENSE` (if `margin < 0`) | `PAYOUTS_BANK` (`costPaise`), `PLATFORM_REVENUE` (if `margin > 0`) | `margin = (p + e) * v - costPaise` |
| **Duel Entry (Human / Bot)** (`wallet.service.ts:207`, `duels.gateway.ts:807`) | Human: `COIN_LIABILITY_PURCHASED` + `COIN_LIABILITY_EARNED` / Bot: `PLATFORM_PROMO_EXPENSE` | `DUEL_ESCROW` (`entry * v`) | Scheduled `fillWithBots` skips bot entry posting (`FIN-014`) |
| **Duel Refund (Human / Bot)** (`wallet.service.ts:227`, `paid-duels.service.ts:1632,1746`) | `DUEL_ESCROW` | Human: `COIN_LIABILITY_PURCHASED` + `COIN_LIABILITY_EARNED` / Bot: `PLATFORM_PROMO_EXPENSE` | Exact entry split restored |
| **Duel Prize (Human Win / Bot Win)** (`wallet.service.ts:261,329`, `paid-duels.service.ts:1611`) | `DUEL_ESCROW` (`pool * v`) | Human: `COIN_LIABILITY_PURCHASED` + `COIN_LIABILITY_EARNED` + `PLATFORM_REVENUE` (`fee`) / Bot: `PLATFORM_PROMO_EXPENSE` (`entry*v`) + `PLATFORM_REVENUE` (`entry*v`) | Fee = `totalPool - totalPrize` |
| **Cosmetic Purchase** (`compete.service.ts:1475`) | `COIN_LIABILITY_PURCHASED` (`p*v`), `COIN_LIABILITY_EARNED` (`e*v`) | `PLATFORM_REVENUE` (`coinPrice * v`) | Wrong bucket order & txn type (`FIN-012`) |
| **Admin Wallet Adjust** (`wallet.service.ts:891`) | Credit: `PLATFORM_PROMO_EXPENSE` / Debit: `COIN_LIABILITY_*` | Credit: `COIN_LIABILITY_*` / Debit: `PLATFORM_PROMO_EXPENSE` | Uses `Math.abs(amount) * coinValuePaise` |

---

## 5. Multi-Tier Referral Commission Flow

```mermaid
flowchart TD
    A["User Links Code: register() / onboard() / POST /v1/referral/claim"] --> B["lockReferralGraph advisory lock + CTE cycle check (onboard & claim)"]
    B --> C["Set User.referredById"]
    C --> D["Grant signupBonusCoins (50) & referrerSignupBonusCoins (25) as GAME_REWARD -> earned"]
    E["Redemption FULFILLED"] --> F{"reward.kind == UPI_CASH && costPaise > 0?"}
    F -- No --> G["Stop (No commission on VOUCHER / MERCH / OTHER)"]
    F -- Yes --> H["Walk up to 3 ancestors with seen Set(sourceUserId)"]
    H --> I["Tier A (3%), Tier B (2%), Tier C (1%)"]
    I --> J["coins = floor(round(costPaise * pct / 100) / coinValuePaise)"]
    J --> K{"coins > 0?"}
    K -- Yes --> L["grantAutomatic(GAME_REWARD, idempotencyKey=ref-comm:tier:redemption:uid) -> earned"]
    L --> M["Insert ReferralCommission + notify (skipped if replayed)"]
```

- **Key Gating Check:** `distributeReferralCommissions` is **only** invoked at `wallet.service.ts:758-760` (`if (r.reward.kind === 'UPI_CASH' && r.costPaise > 0)`). Instant and admin-fulfilled `VOUCHER` redemptions emit **zero** commissions.
- **Anti-Fraud Gaps:** No verification/activity gate before signup bonus (`FIN-010`), percentage schema allows `100%` per tier (`300%` total), and `GAME_REWARD` reuse depletes `GameCoinsService`'s daily cap.
