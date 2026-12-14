# Business, Financial, Technical & Regulatory Risks Catalog

- **Title:** Financial Findings (`FIN-001` to `FIN-011`), Regulatory Exposure & Operational Dependencies
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document consolidates every verified financial flaw, accounting mismatch, dead setting, security/compliance gap, and operational dependency discovered during Workstream 09 code inspection, each backed by exact file paths, line numbers, severity, and concrete remediation impact.

### Source Files Inspected

All files read across Workstream 09 (payments, ledger, wallet, store, referrals, duels, tournaments, results, engagement, CMS, monitoring, enterprise payments, Prisma schema/seed, shared schemas/config, admin, and mobile UI).

---

## 2. Verified Financial & Business Findings Registry (`FIN-*`)

| ID | Severity | Status Tag | Title & Exact Root Cause (`file:line`) | Impact / Risk |
|---|---|---|---|---|
| **FIN-001** | **HIGH** | `IMPLEMENTED_SOURCE_VERIFIED` | **Coin-Only Product Checkout (Two-Step INR Friction):** Only `WalletController.topUp()` (`wallet.controller.ts:74`) calls `PaymentsService.createOrder()` for INR. `StoreService.purchase()` (`store.service.ts:1391`) and `RegistrationsService.register()` (`registrations.service.ts:162`) strictly use `createCoinOrder()`. Legacy gateway branches in `PaymentsService.postCapture()`/`fulfill()` exist (`payments.service.ts:461-531`) but have zero callers. | Users cannot pay directly via UPI/Card for a series or tournament; creates two-checkout funnel drop-off and leaves unused coin liability balances. |
| **FIN-002** | **HIGH** | `BROKEN` / `MISLEADING_METRICS` | **Business Intelligence Double-Counts Revenue & Subtracts Gross From Net:** `MonitoringService.getBusinessMetrics()` (`monitoring.service.ts:760-808`, rendered in `BusinessIntelligence.tsx`) sums `COIN_TOPUP` + `SERIES_PURCHASE` + `TOURNAMENT_ENTRY` gross `PAID` orders without deducting refunds (`totalOrderPaise`), treats `COIN_TOPUP` as revenue (it is `COIN_LIABILITY_PURCHASED`), and computes `duelRevenuePaise = Math.max(0, netRevenue - seriesRev - contestRev)`. `EnterpriseAnalyticsController.ltv()` (`L718-745`) sums both cash and coin `Order`s per user. | Executive BI dashboard and LTV charts massively overstate cash revenue (often 2x–3x) and misreport duel earnings vs. authoritative `AdminFinanceController.summary()` (`Finance.tsx`). |
| **FIN-003** | **MEDIUM-HIGH** | `CONFIGURED_BUT_NOT_CONSUMED` | **Dead Wallet Rate Settings in `AppConfig`:** `wallet.settings.topUpCoinsPerRupee` (`config.ts:380,400`) and `wallet.settings.withdrawalCoinValuePaise` (`config.ts:381,401`) are exposed & edited in `Settings.tsx:28-29`, but **zero backend or mobile files ever read them** (`rg` confirmed). Top-ups rely on `CoinPack` rows; spend/redemption valuation relies strictly on `coinValuePaise` & `RewardItem`. | Admins editing these two fields in Settings expect coin-rate changes that never take effect in checkout or UPI payouts. |
| **FIN-004** | **HIGH** | `BROKEN` / `PARTIALLY_IMPLEMENTED` | **Enterprise `RefundWorkflow`, `Settlement`, `Chargeback` Disconnected & Bypassing Dual Approval:** `Settlement`, `Chargeback`, and `RefundWorkflow` tables (`schema.prisma:2948-3006`) have zero automated creation/webhook ingestion paths. Furthermore, `EnterprisePaymentsController.processRefundWorkflow()` (`enterprise-payments.controller.ts:195-220`) bypasses `Refund` dual approval (`autoApprove = true`) and fabricates `'wf_ref_' + id` status `'completed'` if `order.status !== 'PAID'`, without calling Razorpay or ledger reversals. | Creates phantom completed refund states without returning money, bypasses the `> ₹500` dual-approver control, and leaves chargeback losses unposted in `LedgerEntry`. |
| **FIN-005** | **MEDIUM** | `PARTIALLY_IMPLEMENTED` | **Three Divergent Referral Signup Paths:** `AuthService.register()` (`auth.service.ts:71-114`), `AuthService.onboard()` (`L255-294`), and `ReferralService.claim()` (`referral.service.ts:165-244`) each apply invite codes using different `idempotencyKey` prefixes (`ref-welcome:`, `ref-onboard-student:`, `ref-signup-user:`), and `register()` omits `lockReferralGraph`, `assertNoReferralCycle`, and referrer notifications. Additionally, commissions **only** fire on `UPI_CASH` fulfillment >= `minWithdrawalForCommissionPaise` (`wallet.service.ts:679`) and silently suppress when `automaticCoinGrantsEnabled === false`. | Inconsistent UX notifications across registration vs. manual claim; students earning coins solely for Test Series generate 0% recurring commission for referrers (contradicting generic marketing impressions if copy isn't clear). |
| **FIN-006** | **CRITICAL** | `NOT_IMPLEMENTED` | **Zero GST / TDS Tax Handling & Unimplemented Paytm Stub:** Search across entire monorepo confirmed **zero** tax calculation, GST invoice fields (GSTIN, SAC, CGST/SGST/IGST split), or Section 194BA TDS withholding on real-money payouts/cash prizes. `PaytmProvider` (`providers.ts:303-320`) is a non-functional stub (`isConfigured() => false`). | Deploying paid competitions, series, or UPI cash payouts in India without GST/TDS infrastructure exposes operators to statutory non-compliance; failover gateway switching to Paytm is impossible. |
| **FIN-007** | **MEDIUM** | `PARTIALLY_IMPLEMENTED` | **Broken `SPONSOR_FUNDS` Accounting & Zero Commercial Ad Billing:** `results.service.ts:195,213` debits `Account.SPONSOR_FUNDS` when approving prizes on `FundingSource.SPONSOR` tournaments, yet **no endpoint or ledger entry ever credits `SPONSOR_FUNDS`**. Separately, `cms.controller.ts` `Banner` (`EVENT_AD` / carousels) has zero paid sponsorship billing, CPM/CPC pricing, or impression-revenue ledger links. | Any cash/coin prize payout on a `SPONSOR`-funded tournament leaves `SPONSOR_FUNDS` permanently negative/unreconciled in `Finance.tsx`. |
| **FIN-008** | **MEDIUM** | `BROKEN` / `ASYMMETRIC` | **Paid Duel Bot-Win Ledger Distortion:** In `paid-duels.service.ts:273-277`, when a bot wins a `PAID` room, ledger credits `PLATFORM_PROMO_EXPENSE (entryPaise)` and `PLATFORM_REVENUE (entryPaise)` regardless of `prizeCoins` (which only updates `BotPersona.coinBalance += prizeCoins`). Contrast with human-win where `PLATFORM_REVENUE` only receives the rake `(2*entryCoins - prizeCoins) * cv`. | Overstates `PLATFORM_REVENUE` on bot-win rounds (recognizing 100% of human's entry fee as revenue rather than rake or net bot liability settlement) and fails to trace actual bot virtual coin liability changes cleanly. |
| **FIN-009** | **HIGH** | `IMPLEMENTED_SOURCE_VERIFIED` | **Online Gaming Act & Minor Protection Dependency:** Real-money paid tournaments (`policy.money`), `UPI_CASH` cashouts (`wallet.settings.upiPayoutsEnabled`), and paid duels (`duels.paid.enabled`) are gated OFF by default in `config.ts`. Notice however that `wallet.settings.coinValuePaise` revalues existing liability dynamically **without posting ledger revaluation entries**, and admin manual coin adjustments (`WalletService.adjust`) require only single-admin `WALLET_WRITE` without dual approval! | Single compromised `WALLET_WRITE` admin can mint arbitrary `EARNED` coins -> convert to UPI/vouchers without dual approval (above ₹500 cashout still needs a 2nd admin to *fulfill* UPI, but `MERCH`/`VOUCHER` do not!). |
| **FIN-010** | **MEDIUM** | `NOT_IMPLEMENTED` | **Manual UPI Payouts Only:** There is zero RazorpayX / Cashfree Payouts API integration. Fulfilling `UPI_CASH` (`wallet.service.ts:640-694`) requires an admin to pay externally and paste a manual `payoutRef`. Also, `GameCoinsService` daily earn cap (`walletTxn` sum of `type = 'GAME_REWARD'`) shares the same `GAME_REWARD` type with referral bonuses/commissions (`game-coins.service.ts:25`), causing referral payouts to consume a user's study check-in cap. | Manual payout ops overhead at scale + UTR typo risk; referrers receiving commissions cannot claim daily check-in coins on busy days. |
| **FIN-011** | **LOW-MEDIUM** | `IMPLEMENTED_SOURCE_VERIFIED` | **Failed Gateway Refund Leaves `Order.status = 'REFUND_PENDING'`:** In `payments.service.ts:622-630`, when `RazorpayProvider.refund()` throws, `Refund.status` becomes `'FAILED'` and `TopupRefundHold` coins are released back to `purchased`, but `Order.status` remains `'REFUND_PENDING'` (`L625`) instead of returning to `'PAID'`. | Blocked subsequent self/admin operations expecting `Order.status === 'PAID'`, though `requestRefund` itself accepts `['PAID', 'REFUND_PENDING']` (`L539`). |

---

## 3. External & Runtime Dependencies

| Dependency | Role | Failure / Missing-Secret Mode | Fallback Implemented? |
|---|---|---|---|
| **Razorpay REST API (`api.razorpay.com/v1`)** | INR Order creation, Payment Links, Payment verification, Webhook capture, Refunds | Requires `razorpayKeyId`, `razorpayKeySecret`, `razorpayWebhookSecret` (AppConfig or `.env`) | Polling `myOrder()` fetches live Razorpay status (`L290-306`) if webhook delayed; Web JS SDK falls back to `checkoutUrl` |
| **PostgreSQL + Advisory Locks & Triggers** | ACID row locking (`FOR UPDATE`), `pg_advisory_xact_lock`, append-only `WalletTxn` & `LedgerEntry` & `AuditEvent` | DB unreachable -> `/health` returns `503`, mutations fail cleanly | Zero financial mutation proceeds without DB TX commit |
| **Redis (`REDIS_URL`)** | Distributed cron locks (`job:expire-orders`, `job:paid-duels`, `job:auto-submit`), L2 config cache & pub/sub | `withLock` fails closed when Redis down | Cron jobs skip execution rather than racing across `api1`/`api2`/`worker` |

---

## 4. Related Documents

- [BUSINESS-MODEL-OVERVIEW.md](./BUSINESS-MODEL-OVERVIEW.md)
- [LEDGER-AND-ACCOUNTING.md](./LEDGER-AND-ACCOUNTING.md)
- [REFUNDS-AND-RECONCILIATION.md](./REFUNDS-AND-RECONCILIATION.md)
- [BUSINESS-CONFIGURATION-MATRIX.md](./BUSINESS-CONFIGURATION-MATRIX.md)
