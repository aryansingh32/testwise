# Monetization User Flows & End-to-End Loops

- **Title:** Cross-System Monetization User Flows & Economic Flywheels
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document maps how student acquisition, engagement, wallet funding, product spending, competitive gameplay, cashout/rewards, referral growth, and Pet Companion contextual conversion prompts interconnect across backend and mobile. Detailed step-by-step UI screen walkthroughs live in `docs/project-intelligence/user-flows/`.

### Source Files Inspected

- `apps/api/src/auth/auth.service.ts` (1–372)
- `apps/api/src/wallet/wallet.controller.ts` (1–307) & `wallet.service.ts` (1–861)
- `apps/api/src/payments/payments.service.ts` (1–721)
- `apps/api/src/store/store.service.ts` (1–1,721)
- `apps/api/src/tournaments/registrations.service.ts` (1–259)
- `apps/api/src/duels/paid-duels.service.ts` (1–467) & `duels/duels.service.ts` (1–405)
- `apps/api/src/engagement/game-coins.service.ts` (1–116) & `engagement/engagement.services.ts` (1–95)
- `apps/api/src/referral/referral.service.ts` (1–292)
- `apps/api/src/pet/pet.service.ts` (3,085–3,430)
- `apps/mobile/src/components/Wallet.tsx` (1–181), `Checkout.tsx` (1–460), `CoinDuels.tsx` (1–184), `TournamentActions.tsx` (1–142)
- `apps/mobile/src/app/series/[slug].tsx` (1–1,221)

---

## 2. The Four Implemented Economic Loops

### Loop 1: Acquisition -> Free Practice / Engagement -> Paywall -> Coin Top-Up -> Store Conversion
1. **Free Onboarding & Preview:** Student signs up (`AuthService.register` / `onboard`). Free test series (`pricePaise: 0`) and `freePreview: true` tests inside paid series unlock without payment (`attempts.service.ts:248-254`). Practice sessions are completely free (`practice.service.ts` has zero payment/wallet logic).
2. **Paywall & Shortfall Detection:** When an enrolled-expired or unenrolled student attempts to buy a paid series (`store.service.ts:1357`) or join a paid tournament (`registrations.service.ts:162`), `PaymentsService.createCoinOrder()` (`payments.service.ts:206-258`) checks `wallet.availableCoins >= payableCoins`.
3. **Top-Up Redirect Loop (`usePurchaseError`, `Wallet.tsx:107-166`):** On HTTP `402` (`INSUFFICIENT_COINS` thrown by `WalletService.spendForOrder`), the mobile app triggers `emitPetIntent({ type: 'coin_shortfall', ... })` AND prompts/redirects to `/wallet/topup?requiredCoins=X&returnTo=...`.
4. **INR Checkout -> Auto-Return:** In `/wallet/topup.tsx`, selecting a `CoinPack` opens `CheckoutSheet` (`Checkout.tsx`). Once Razorpay/Mock captures INR, `PaymentsService.postCapture` -> `fulfill` credits `wallet.purchased`, invalidates `['wallet']`, and returns the student to the series or tournament screen to complete `createCoinOrder` immediately.

### Loop 2: Earned Coin Flywheel (Study -> Duels / Tournaments -> UPI / Vouchers / Store)
1. **Coin Earning Sources (`wallet.earned`):**
   - **Automatic / Promo Grants** (require `wallet.settings.automaticCoinGrantsEnabled === true`): Welcome bonus (`newcomerBonusCoins`), Referral signup bonuses (`signupBonusCoins` / `referrerSignupBonusCoins`), Daily Check-in, Streak Milestones, Level-Ups, Daily Missions (`gamification.coins.enabled`), Casual human 1v1 duel win (`wallet.settings.duelWinCoins`), and 3-tier referral withdrawal commissions.
   - **Competitive Wins** (bypass `automaticCoinGrantsEnabled`): Paid 1v1 Coin Duel wins (`duels.paid.enabled`) and Tournament Prizes paid as coins (`wallet.settings.tournamentPrizesAsCoins && PAY_COINS`).
2. **Earned Coin Allocation Choice:** Students can spend `earned` coins on:
   - Store Series / Paid Tournaments (`purchased` burns first, `earned` covers shortfall).
   - Paid Coin Duels (strictly `earned` only for minors/no-DOB or when `entrySource === 'EARNED_ONLY'`).
   - Non-UPI Rewards (`MERCH`, `VOUCHER`, `OTHER`) or **Adult UPI Cashout** (`UPI_CASH`, exclusively from `earned` coins, triggering up to 6% 3-tier `ReferralCommission` credits to uplines!).

### Loop 3: Paid 1v1 Coin Duel Sink & Bot Backstop
- **Flow (`paid-duels.service.ts`, `duels.gateway.ts`):** Students stake `entryCoins` into `DUEL_ESCROW`. If no real opponent matches within `duels.bots.paidWaitSecondsBeforeBot` (default 15s) and `duels.bots.paidEnabled` is true, a `BotPersona` fills Seat B using virtual `BotPersona.coinBalance`. Platform extracts rake `(2 * entryCoins - prizeCoins)` on wins (`0` fee on draws/cancellations).

### Loop 4: Pet Companion Revenue Optimization & Attribution Loop
- **Flow (`pet.service.ts:3088-3427`, `PetProvider.tsx`):** Configurable `revenueCampaigns` and `revenueOptimization` rules (top-up shortfall hints, contest recommendations, duel nudges, series prompts, referral nudges) show contextual Pet overlays (`PetDelivery`). Conversions within 72h post-click (`CLICK_72H`) or 24h post-view (`VIEW_24H`) reconcile into `PetAttribution` tracking `grossPaise`, `cashPaise`, `coinAmount`, `refundedPaise`, and estimated `gatewayFeePaise`.

---

## 3. Master End-to-End Monetization Flow Diagram

```mermaid
flowchart TD
    S["Student Signup / Onboard"] -->|Optional Ref Code| REF["Referral Bonus (EARNED)"]
    S -->|Study / Streak / Missions| ENG["GameCoinsService (EARNED, capped)"]
    S -->|Needs Coins / Shortfall 402| TOP["Wallet Top-Up: CoinPack (INR)"]
    TOP -->|Razorpay / Mock Capture| WP["Wallet.purchased"]
    REF --> WE["Wallet.earned"]
    ENG --> WE

    WP -->|"Spend 1st (No UPI)"| BUY["Store Series / Paid Tournament"]
    WE -->|"Spend 2nd / Earned Only"| BUY
    BUY -->|Series 100% / Tournament Fee%| REV["PLATFORM_REVENUE"]
    BUY -->|"Tournament (ENTRY_FEES)"| POOL["PRIZE_POOL_LIABILITY"]

    WP -->|"Adult (ANY mode)"| DUEL["Paid Duel Escrow"]
    WE -->|"Minors / EARNED_ONLY"| DUEL
    DUEL -->|Winner| WOUT["Purchased -> Purchased; Rest -> Earned"]
    DUEL -->|Rake| REV

    WP -->|Vouchers & Merch| RED["Redemption Hold -> Settle"]
    WE -->|Vouchers, Merch & Adult UPI| RED
    RED -->|Positive Cost Margin| REV
    RED -->|UPI >= minWithdrawal| COMM["3-Tier Referral Commissions (EARNED)"]
    COMM --> WE
```

---

## 4. Monetization Gates & Eligibility Constraints

| Flow | Age / DOB Gate (`user-mapper.ts`) | Config Switches Required | Balance Source Rule |
|---|---|---|---|
| **Coin Pack Top-Up** | Adult >= `adultAge` (18) unless `minorTopUpAllowed: true`; **DOB required** if `!minorTopUpAllowed` (`wallet.service.ts:323-329`) | `wallet.settings.enabled && wallet.settings.topUpEnabled` + gateway != unconfigured | Real INR only (coupons explicitly blocked, `payments.service.ts:127`) |
| **Test Series Purchase** | No age block on series themselves | `features.flags.store`; paid series additionally need `wallet.settings.enabled` | `purchased` first, then `earned` (`wallet.service.ts:288-289`) |
| **Paid Tournament Registration** | Blocked for minors unless `policy.age.minorPaidEntryAllowed` (`registrations.service.ts:135`) | `policy.money.paidEntryEnabled && wallet.settings.enabled` (+ `entryFundedPrizesEnabled` if `ENTRY_FEES`) | `purchased` first, then `earned` |
| **Paid Coin Duel Join** | Blocked for minors if `!duels.paid.minorsAllowed`; minors without guardian consent blocked (`paid-duels.service.ts:127-130`) | `duels.paid.enabled && wallet.settings.enabled` | Adults: `duels.paid.entrySource` (`EARNED_ONLY \| EARNED_FIRST \| ANY`). Minors/no-DOB: forced **`EARNED_ONLY`** (`paid-duels.service.ts:134`) |
| **Merch / Voucher Redemption** | Allowed per `reward.allowPurchasedCoins` | `wallet.settings.enabled && wallet.settings.redemptionsEnabled` | `fromPurchased = allowPurchasedCoins ? min(purchased, cost) : 0` |
| **UPI Cashout Redemption** | **Strictly Adults >= 18 with valid DOB** (`wallet.service.ts:528-531`) | `wallet.settings.enabled && redemptionsEnabled && upiPayoutsEnabled && policy.money.cashRewardsEnabled` | **Strictly `EARNED` only** (`allowPurchasedCoins` forced `false` in schema + service) |

---

## 5. Edge Cases & Known Loop Breaks

1. **Shortfall Dead-End for Minors on Top-Up:** If a minor hits `402 INSUFFICIENT_COINS` on a paid series and `minorTopUpAllowed === false` (default), `/wallet/topup` blocks INR top-up (`wallet.controller.ts:57` -> `assertCanTopUp` throws `ForbiddenException`). Minors can only accumulate coins via free study/referral grants (when enabled) or ask an admin for adjustment.
2. **Stale `Order.status === CREATED` Blocking Retry (`payments.service.ts:144-153`):** `createOrder` deduplicates by `idempotencyKey`. If a student backs out of Razorpay WebView before expiry (`orderExpiryMinutes = 30`), `/wallet/topup` (`topup.tsx:83-84`) generates a new `newKey()` on failure/cancel or reuses pending key per pack (`pack-topup:${id}:${attemptNonce}`). Wait-locked seats in `TOURNAMENT_ENTRY` keep status `PENDING_PAYMENT` until `expireOrders()` cancels expired orders every 60 seconds (`payments.service.ts:680-693`).
3. **Unreachable `Withdrawal` Rate Setting (`FIN-003`):** Both `WalletStrip` / `CoinTools` / `payments.service.ts` use `wallet.settings.coinValuePaise` (default `10`), while `topUpCoinsPerRupee` and `withdrawalCoinValuePaise` shown in Admin Settings have zero runtime effect.

---

## 6. Related Documents

- [PURCHASE-JOURNEYS.md](../user-flows/PURCHASE-JOURNEYS.md)
- [WALLET-JOURNEYS.md](../user-flows/WALLET-JOURNEYS.md)
- [BUSINESS-CONFIGURATION-MATRIX.md](./BUSINESS-CONFIGURATION-MATRIX.md)
