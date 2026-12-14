# Competition Economics: Tournaments & Paid 1v1 Coin Duels

- **Title:** Competition Economics: Tournaments, Prize Pool Funding, Waitlists, Settlements & Paid Coin Duels
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document verifies the financial mechanics of both competitive formats on Testwise: (1) Mass/Scheduled **Tournaments** (registration, pools, result scoring, prize payouts) and (2) **1v1 Duels** (Free Ranked/Friend duels and Paid Coin Duel rooms including bot counterparties).

### Source Files Inspected

- `apps/api/src/tournaments/tournaments.service.ts` (1–459)
- `apps/api/src/tournaments/registrations.service.ts` (1–259)
- `apps/api/src/tournaments/registration-consistency.spec.ts` (1–42)
- `apps/api/src/results/results.service.ts` (1–396)
- `apps/api/src/results/reward-consistency.spec.ts` (1–41)
- `apps/api/src/duels/paid-duels.service.ts` (1–467)
- `apps/api/src/duels/paid-economy.spec.ts` (1–103)
- `apps/api/src/duels/duels.service.ts` (1–405)
- `apps/api/src/duels/duels.gateway.ts` (1–892)
- `apps/api/src/common/eligibility.ts` (1–47)
- `apps/admin/src/pages/PaidDuels.tsx` (1–158), `TournamentEditor.tsx` (1–442), `Results.tsx` (1–293)

---

## 2. Tournament Economics (`tournaments/*`, `results/*`)

### 2.1 Monetization Policy & Validation Gates (`tournaments.service.ts:130-165, 290-330`)
- Publishing (`SCHEDULED`) or going live enforces `policy.money`:
  - `entryMode === 'PAID'` requires `policy.money.paidEntryEnabled === true` (`L135`).
  - `rewardType === 'CASH'` or non-zero `amountPaise` in `prizeTiers` requires `policy.money.cashRewardsEnabled === true` (`L137`).
  - `fundingSource === 'ENTRY_FEES'` requires `policy.money.entryFundedPrizesEnabled === true` (`L139`).
- **Pre-`LIVE` Pool Sufficiency Guard (`tournaments.service.ts:297-311`):**
  - When transitioning `REG_CLOSED -> LIVE` on an `ENTRY_FEES` tournament, Testwise enforces `confirmedCount >= minParticipants` AND `entryFeeAfterFee * confirmedCount >= prizePoolFromTiers(prizeTiers)`. If underfunded, going live is rejected (`ConflictException`), forcing admin cancellation (which auto-refunds entrants).
  - Note: Under `policy.money` defaults (`all false`), **no paid or cash-reward tournament can be published**.

### 2.2 Entry, Waitlist, Cancellation & Auto-Refund (`registrations.service.ts`)
- **Eligibility (`eligibility.ts:1-47`, `registrations.service.ts:130-145`):** Checks `audience`, `classLevels`, `examIds`, age/minors (`policy.age.minorPaidEntryAllowed`), `guardianConsent`, `requiresVerifiedEmail` (wait — `user-mapper` / user status checks).
- **Free Tournament Capacity (`registrations.service.ts:146-159`):** Locks `Tournament` row `FOR UPDATE`; confirms up to `maxParticipants`, else places into `WAITLISTED` (if `payments.policy.waitlistEnabled`). On cancel, `promoteWaitlist` promotes oldest `WAITLISTED` user FIFO (`L213-227`).
- **Paid Tournament Registration (`L160-178`):**
  - **Waitlist does not apply to paid tournaments:** Full capacity immediately rejects.
  - Strictly calls `PaymentsService.createCoinOrder()` (`kind: 'TOURNAMENT_ENTRY'`, coins = `paiseToCoins(entryFeePaise, coinValuePaise)`).
  - On coin spend success, `Registration` transitions to `CONFIRMED` in the same transaction.
  - **Self-Cancellation (`L184-205`):** Allowed while `status === 'REG_OPEN'` if `payments.policy.allowStudentCancelPaidEntry === true`; automatically calls `payments.processSystemRefund(orderId)` returning exact `fromPurchased` / `fromEarned` coins and reversing `PRIZE_POOL_LIABILITY` / `PLATFORM_REVENUE`.
  - **Tournament Cancellation (`L229-245`):** `cancelAll(tournamentId)` cancels every active registration and triggers automatic full coin refunds for all paid entries.

### 2.3 Prize Pool Distribution & Payout States (`results.service.ts:175-239`)
- Provisional -> Final scoring excludes `disqualified` users before ranking by `score + adjustment` DESC, `accuracy` DESC, `timeTakenSec` ASC, `submittedAt` ASC (`results.service.ts:55-95`).
- Top-10 `FINAL` finishers also earn `gamification.xp.top10TournamentBonus` (`100` XP default, `results.service.ts:148`).
- **Four Admin Reward Settlement Actions (`rewardActionSchema`, `results.service.ts:182-239`, guarded by `FOR UPDATE` locks):**

| Action | Allowed From | Ledger Entry Posted | Next Status |
|---|---|---|---|
| `APPROVE` | `ELIGIBLE` | `Dr prizeSource` (`PRIZE_POOL_LIABILITY` \| `SPONSOR_FUNDS` \| `PLATFORM_PRIZE_EXPENSE`) -> `Cr PRIZES_PAYABLE (rewardPaise)` | `APPROVED` |
| `MARK_PAID` | `APPROVED` | `Dr PRIZES_PAYABLE (rewardPaise)` -> `Cr PAYOUTS_BANK (rewardPaise)` (`payoutRef` saved) | `PAID` |
| `PAY_COINS` | `APPROVED` (needs `wallet.settings.tournamentPrizesAsCoins: true`) | `coins = Math.floor(rewardPaise / coinValuePaise)` -> `WalletService.earn(..., source: PRIZES_PAYABLE)`: `Dr PRIZES_PAYABLE` -> `Cr COIN_LIABILITY_EARNED` | `PAID` (`payoutRef = 'WALLET_COINS'`) |
| `WITHHOLD` | `ELIGIBLE` or `APPROVED` | If was `APPROVED`: `Dr PRIZES_PAYABLE` -> `Cr prizeSource`; if `ELIGIBLE`: no ledger move | `WITHHELD` |

---

## 3. Paid 1v1 Coin Duel Economics (`duels.paid`)

### 3.1 Room Economics & Constraints (`paid-duels.service.ts`, `schema.prisma:2480-2533`)
- An admin creates a `DuelOffer` with `1–200` identical `DuelRoom`s, `entryCoins >= 1`, `0 <= prizeCoins <= entryCoins * 2` (DB `CHECK` constraint `duel_offer_prize_within_pool`).
- **Rake:** `feeCoins = 2 * entryCoins - prizeCoins` (`0` when `prizeCoins === 2 * entryCoins`).
- **Limits (`config.ts:460-478`):** `maxActiveRoomsPerUser: 1`, `maxEntriesPerDay: 20` (IST), `maxEntryCoinsPerDay: 1000` (IST).
- **Coin Source Rule (`paid-duels.service.ts:134-141`):**
  - Minors (`isMinor`) or accounts with `dateOfBirth == null` are forced to **`EARNED_ONLY`** (cannot risk purchased coins).
  - Adults follow `duels.paid.entrySource`: `EARNED_ONLY` | `EARNED_FIRST` | `ANY` (`ANY` burns `purchased` first!).

### 3.2 Settlement & Bot Counterparty Mechanics (`duels.gateway.ts:355-398`, `paid-duels.service.ts:210-335`)

```mermaid
sequenceDiagram
    participant PA as Player A
    participant Room as DuelRoom + Escrow
    participant Bot as BotPersona (Optional)
    participant Rev as Ledger (PLATFORM_REVENUE)

    PA->>Room: join -> DUEL_ENTRY (purchased/earned -> DUEL_ESCROW)
    alt Real Player B Joins within Wait Window
        Note over Room: Player B stakes -> Match starts
    else Wait > paidWaitSecondsBeforeBot (15s) & paidEnabled & freq roll passes
        Bot->>Room: fillPaidRoomsWithBots() -> Bot.coinBalance -= entryCoins
        Note over Room: Dr PLATFORM_PROMO_EXPENSE -> Cr DUEL_ESCROW
    else Timeout > waitMinutes (10m) or Ready Timeout (90s) or Leave
        Room->>PA: DUEL_REFUND (exact original purchased/earned split)
    end

    alt Draw or Cancel
        Room->>PA: Full Refund (0 rake)
    else Human Wins
        Room->>PA: payDuelPrize (purchased <= purchasedStakes; remainder -> earned)
        Room->>Rev: Credit (2*entryCoins - prizeCoins) * coinValuePaise
    else Bot Wins (FIN-008)
        Room->>Bot: Bot.coinBalance += prizeCoins
        Room->>Rev: Dr DUEL_ESCROW(2*entryPaise) -> Cr PROMO_EXPENSE(entryPaise) + REV(entryPaise)
    end
```

### 3.3 Bot Rigging Controls (`packages/shared/src/config.ts:108-168`, `duels.gateway.ts`)
- `duels.bots` exposes server-only (not sent to mobile!) paid-duel win-rate tuning:
  - `paidWinLossMode`: `'AUTO_TARGET'` (default) | `'FORCE_HUMAN_WIN'` | `'FORCE_BOT_WIN'` | `'SKILL_ONLY'`.
  - `paidTargetWinRate`: default `0.40` (40% bot win / 60% human win target).
  - `paidMaxConsecutiveWins`: default `2` (prevents repeated loss streaks against bots).
- **Sweep Cron (`paid-duels.service.ts:45-55`):** Runs every `5,000 ms` under Redis lock `'job:paid-duels'` to refund expired waiting rooms (`waitingUntil`) and no-show matched rooms (`readyBy`).

---

## 4. `[ILLUSTRATIVE EXAMPLE FROM VERIFIED CONFIG]` Paid Duel Unit Flows

Assume `coinValuePaise = 10`, `entryCoins = 50` (₹5), `prizeCoins = 80` (₹8), rake = `20` coins (₹2, 20%):
- **Human vs Human Win:** Total pool = 100 coins (`1,000p` in `DUEL_ESCROW`).
  - If A paid 50 purchased & B paid 50 earned: Winner gets `min(50, 80) = 50 purchased` + `30 earned`; Platform recognizes **20 coins (`₹2.00`) `PLATFORM_REVENUE`**.
- **Human vs Bot (`FIN-008`):**
  - Bot enters from `BotPersona.coinBalance` (-50), posting `Dr PLATFORM_PROMO_EXPENSE (500p)` -> `Cr DUEL_ESCROW (500p)`.
  - **If Human wins:** Human gets `80` coins (including bot's stake as `earned` coins), `PLATFORM_REVENUE` gets `20` coins (`₹2.00`). Net economic outflow to Testwise = `80 - 50 = 30` coins (`₹3.00` net promo cost, or ₹5.00 promo expense offset by ₹2.00 rake).
  - **If Bot wins:** Bot balance gains `+80`, and ledger posts `Dr DUEL_ESCROW (1,000p)` -> `Cr PLATFORM_PROMO_EXPENSE (500p)` + `Cr PLATFORM_REVENUE (500p)` (recording full ₹5.00 revenue instead of ₹2.00 rake + ₹3.00 virtual bot net win!).

---

## 5. Related Documents

- [LEDGER-AND-ACCOUNTING.md](./LEDGER-AND-ACCOUNTING.md)
- [PLATFORM-FEES.md](./PLATFORM-FEES.md)
- [BUSINESS-CONFIGURATION-MATRIX.md](./BUSINESS-CONFIGURATION-MATRIX.md)
