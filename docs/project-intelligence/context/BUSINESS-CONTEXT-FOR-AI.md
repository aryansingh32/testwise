# Business Model, Payments, Wallet & Financial Accounting Context

- **Core Reality (`FIN-001`):** Closed-loop **Coins** economy (`1 coin = wallet.settings.coinValuePaise = 10p = ₹0.10` default). Real-money INR flows **exclusively** through **Coin Pack Top-Ups (`OrderKind.COIN_TOPUP`)** via `RazorpayProvider` / `MockProvider`.
- **Tests:** `webhook.spec.ts`, `ledger.spec.ts`, `economy-safety.spec.ts`, `single-flight.spec.ts`, `commerce-concurrency.spec.ts`, `paid-economy.spec.ts`, `purchase-replay.spec.ts`, `reward-consistency.spec.ts` (all Postgres-mocked).
- **Deep Docs:** [BUSINESS-MODEL-OVERVIEW.md](../business/BUSINESS-MODEL-OVERVIEW.md) · [LEDGER-AND-ACCOUNTING.md](../business/LEDGER-AND-ACCOUNTING.md) · [PAYMENT-ARCHITECTURE.md](../business/PAYMENT-ARCHITECTURE.md) · [BUSINESS-RISKS-AND-DEPENDENCIES.md](../business/BUSINESS-RISKS-AND-DEPENDENCIES.md)

---

## 1. Accounting & Wallet Rules
- **Two Coin Buckets (`Wallet`):**
  - `purchasedCoins` (`COIN_LIABILITY_PURCHASED` deferred liability): Loaded via INR `COIN_TOPUP` (`amountPaise` posts zero revenue on deposit!). Spendable on Test Series, Paid Tournaments, Vouchers, Merch, and `ANY`-mode Duels. **Never withdrawable to UPI.**
  - `earnedCoins` (`COIN_LIABILITY_EARNED`): Granted via Prizes, Duels, Referrals, Missions/Check-Ins, or manual Admin `adjust`. Withdrawable to UPI (adults `>= 18` only) when `upiPayoutsEnabled && cashRewardsEnabled`.
  - `heldCoins`: Locked atomically (`FOR UPDATE`) during pending Redemptions or Top-Up Refund Holds.
- **When Revenue Is Recognized (`LedgerService`, 12 balanced accounts, append-only PG trigger):**
  - Series purchases (`StoreService.purchase` -> `createCoinOrder`): `Dr COIN_LIABILITY_* -> Cr PLATFORM_REVENUE`.
  - Paid Tournament entry (`RegistrationsService.register` -> `createCoinOrder`): splits `platformFeePercent` to `PLATFORM_REVENUE` and remainder to `PRIZE_POOL_LIABILITY` (if `ENTRY_FEES`).
  - Paid Duel settlements (`PaidDuelsService`): Winner gets `prizeCoins`, house rake (`2 * entry - prize`) credits `PLATFORM_REVENUE`.
  - Redemption margin: Face value vs settled bank/wholesale cost (`PAYOUTS_BANK`).
- **Default Production Safety Posture (`CONFIG_REGISTRY`):** `payments.gateway.provider='MOCK'` (blocked if `NODE_ENV==='production'`), `policy.money` flags all `false`, `duels.paid.enabled=false`, `wallet.settings.upiPayoutsEnabled=false`, `gamification.coins.enabled=false`.

---

## 2. Critical Financial Bugs & Compliance Gaps (`FIN-*`, `CMP-*`, `SEC-*`)
1. **Business Intelligence Revenue Double-Count (`FIN-002`):** `MonitoringService.getBusinessMetrics()` (`BusinessIntelligence.tsx`) sums `COIN_TOPUP` + `SERIES_PURCHASE` + `TOURNAMENT_ENTRY` gross `PAID` orders without refunds, reporting deferred liability top-ups as immediate revenue (2x–3x overstatement vs `AdminFinanceController.summary()`).
2. **Zero GST / TDS Compliance & Throwing Paytm Stub (`FIN-006`):** No GST calculation, GSTIN/SAC invoice fields, or Section 194BA TDS logic exists anywhere. `PaytmProvider` throws `'Paytm integration is not available yet'`.
3. **Paid Duel Bot Outcome Steering & Ledger Distortion (`SEC-001`, `CMP-002`, `CMP-013`, `FIN-008`):** Bots play paid coin rooms without player disclosure (`pseudoId()`); `targetOutcome` (`FORCE_HUMAN_WIN`/`FORCE_BOT_WIN`/`AUTO_TARGET`) reads `qq.correct` and warps accuracy; on bot wins, ledger posts full `entryPaise` to `PLATFORM_REVENUE` & `PLATFORM_PROMO_EXPENSE` rather than net rake.
4. **Disconnected Enterprise Payment Tables (`FIN-004`, `ADM-017/018`):** `Settlement`, `Chargeback`, and `RefundWorkflow` have no automated Razorpay ingestion; `processRefundWorkflow` bypasses dual-approval (`> ₹500`) and fabricates `'wf_ref_*'` when `order.status !== 'PAID'`. `REFUND_PROCESSED` webhook (`payments.service.ts:367-370`) only links `orderId` without transitioning `Refund`/`Order` statuses. Failed gateway refunds leave `Order.status = 'REFUND_PENDING'` (`FIN-011`).
5. **`SPONSOR_FUNDS` Negative Account & Unbilled Ads (`FIN-007`):** `results.service.ts` debits `Account.SPONSOR_FUNDS` on `SPONSOR`-funded prize approval, with **0** credits ever posted to `SPONSOR_FUNDS`. Banner/Event Ads have zero paid sponsorship billing.
6. **Dead Configs & Manual UPI (`FIN-003`, `FIN-005`, `FIN-009`, `FIN-010`):** `wallet.settings.{topUpCoinsPerRupee, withdrawalCoinValuePaise}` are dead (`0` callers). Manual `WalletService.adjust` lacks dual approval. Referral commissions (`3%/2%/1%`) trigger solely on `UPI_CASH` payouts `>= ₹10` (requiring manual admin UTR entry; zero RazorpayX Payouts integration) and share `GAME_REWARD` daily caps with study rewards.
