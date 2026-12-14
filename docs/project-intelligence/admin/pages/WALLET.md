# Admin Page: Wallet, Rewards & Referrals (`WalletPage`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present; investigation strictly read-only on application code)

---

## 1. Scope & Investigation Methodology

Line-by-line inspection of [`Wallet.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Wallet.tsx) (`/wallet`), [`AdminWalletController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/wallet.controller.ts#L111-L307), [`WalletService`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/wallet.service.ts), and [`ReferralController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/referral/referral.controller.ts) + [`ReferralService`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/referral/referral.service.ts).

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Line Ranges | Symbols Covered |
| :--- | :---: | :--- | :--- |
| `apps/admin/src/pages/Wallet.tsx` | 548 | `1-548` (full) | `WalletPage`, `Redemptions`, `ProcessRedemption`, `Rewards`, `RewardEditor`, `VoucherCodes`, `Packs`, `UserWallets`, `UserWallet`, `ReferralsView` |
| `apps/api/src/wallet/wallet.controller.ts` | 307 | `1-307` (full) | `WalletController`, `AdminWalletController` |
| `apps/api/src/wallet/wallet.service.ts` | 861 | `1-861` (full) | `WalletService` (coin ledger, top-ups, redeem, act, distributeReferralCommissions, adjust, freeze, overview) |
| `apps/api/src/referral/referral.controller.ts` | 37 | `1-37` (full) | `ReferralController` (`GET /v1/referral/admin/stats`) |
| `apps/api/src/referral/referral.service.ts` | 292 | `1-292` (full) | `ReferralService` (`getStats`, `claim`, `adminStats`) |

---

## 3. Permissions & Navigation

- **Route:** `/wallet` (sidebar `Wallet & rewards` under `Money & Payments`).
- **RBAC:**
  - Read: `wallet.read` (`SUPER_ADMIN`, `OPERATIONS`, `FINANCE`, `FRAUD`, `SUPPORT`).
  - Write: `wallet.write` (`SUPER_ADMIN`, `FINANCE`) — gates fulfillment/rejection buttons, shipping CSV download (`GET /v1/admin/wallet/redemptions/shipping.csv`), reward/voucher/pack CRUD, wallet coin credit/debit adjustments, and wallet freeze/unfreeze (`Wallet.tsx:106, 126, 196, 208, 360, 373, 458`).
  - Header shortcut: `Wallet settings` -> `/settings#wallet.settings`.
  - Referrals tab links `Configure 3-Tier Rates` -> `/settings#referral.settings`.

---

## 4. Overview KPI Strip (`WalletPage`, `Wallet.tsx:26-49`)

Polls `GET /v1/admin/wallet/overview` every **30s**:
- `Pending requests` (`pendingRedemptions`)
- `Purchased coins` (`SUM(Wallet.purchased)`)
- `Earned coins` (`SUM(Wallet.earned)`)
- `On hold` (`SUM(Wallet.held)`)
- `Coin liability` (`COIN_LIABILITY_PURCHASED + COIN_LIABILITY_EARNED` net credit)
- `Top-ups` (count + total paid paise)
- Displays automatic reconciliation warning (`Wallet.tsx:47-49`) if `ledgerLiabilityPaise !== outstandingValuePaise` (e.g., if `coinValuePaise` changed after coins were issued).

---

## 5. Five Workspace Tabs (`Wallet.tsx:55-547`)

| Tab | Controls & Actions | Backend APIs & Runtime Guards | Verification Status |
| :--- | :--- | :--- | :--- |
| **`redemptions`** (`:77-184`) | Filter `PENDING \| APPROVED \| FULFILLED \| REJECTED \| FAILED \| CANCELLED` + `RewardKind`; polls every **20s**. `Approved merch -> shipping CSV` downloads formula-injection-escaped CSV (`wallet.controller.ts:260-264`). `ProcessRedemption` modal triggers `APPROVE`, `REJECT`, `FAIL`, or `FULFILL` (`UPI_CASH` UTR, `MERCH` courier/tracking, `VOUCHER` code/PIN). | `GET /v1/admin/wallet/redemptions`, `POST .../redemptions/:id/action`, `GET .../shipping.csv`. For `UPI_CASH`: must be `APPROVED` first, **never auto-approves**, cannot spend `purchased` coins, requires `dateOfBirth` adult check, and enforces **dual admin confirmation** (`r.reviewedById !== actor.id`) when `costPaise > payments.policy.refundDualApprovalAbovePaise` (`wallet.service.ts:644-649`). On `FULFILL` of `UPI_CASH`, automatically executes `distributeReferralCommissions` (`wallet.service.ts:679-681`). | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`rewards`** (`:190-342`) | Create/edit `MERCH \| VOUCHER \| UPI_CASH \| DIGITAL` items (`POST/PUT /v1/admin/wallet/rewards`); image upload (`POST .../rewards/image`, 5 MB max); `VoucherCodes` bulk text/CSV uploader (`POST .../codes`, `DELETE .../codes/unused`, skips duplicates and never writes codes to `AuditEvent`). | Server locks `requiresAddress = true` for `MERCH`, blocks `UPI_CASH` `allowPurchasedCoins` / `autoApprove`, and prevents changing `kind` once redemptions exist (`wallet.controller.ts:183, 193`). Free stock checks `VoucherCode` rows atomically with `FOR UPDATE SKIP LOCKED` at student redeem time (`wallet.service.ts:540-543`). | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`packs`** (`:346-397`) | Create/edit coin top-up packs (`titleEn/Hi`, `coins`, `bonusCoins`, `pricePaise >= 100`, `badgeEn/Hi`, `sortOrder`, `active`), calculates live coins/₹ preview. | `GET/POST/PUT /v1/admin/wallet/packs`. Note: UI has no Delete button (`DELETE .../packs/:id` exists on controller `:153-160` as soft deactivate `active: false`). Runtime student `WalletService.packs()` strips `bonusCoins` & badges whenever `wallet.settings.automaticCoinGrantsEnabled === false` (`wallet.service.ts:312-314`). | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`users`** (`:401-497`) | Debounced (300ms) student search (`GET /v1/admin/users`), loads wallet balances, recent 50 txns, redemptions (`GET /v1/admin/wallet/users/:id`). Credit/debit coins (`EARNED` or `PURCHASED`, `reason` min 5 chars, `notify` toggle) and `Freeze` / `Unfreeze` wallet. | `POST .../adjust` posts balanced `PLATFORM_PROMO_EXPENSE <-> COIN_LIABILITY_*` entries and rejects negative resulting balances via DB CHECK constraint `wallet_non_negative` (`wallet.service.ts:84`). `POST .../freeze` blocks student top-ups, duel escrow holds, coin spends, and redemptions immediately (`wallet.service.ts:181, 283, 325, 484`). | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`referrals`** (`:499-548`) | Shows 4 KPIs (`Total Referrals`, `Commissions Paid`, `Coins Distributed`, `Rupee Value`) and Top 10 Referrers leaderboard. | `GET /v1/referral/admin/stats` (`WALLET_READ`, `referral.controller.ts:31-36`). Triggered in runtime when a referred student claims a code (`ReferralService.claim`, requires `automaticCoinGrantsEnabled`) or completes a `UPI_CASH` withdrawal (`WalletService.distributeReferralCommissions`, Tier A/B/C %, requires `referral.settings.enabled && wallet.settings.enabled && automaticCoinGrantsEnabled`). | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |

---

## 6. Subtle Dependencies & Edge Cases

- **`automaticCoinGrantsEnabled` Side Effect on Referrals & Coin Packs (`IMPLEMENTED_SOURCE_VERIFIED`, Confidence: `HIGH`):**
  - Turning off `wallet.settings.automaticCoinGrantsEnabled` in Settings silently disables **bonus coins on Coin Packs**, **referral signup bonuses** (`referral.service.ts:211, 222`), and **3-tier UPI withdrawal referral commissions** (`wallet.service.ts:701`), even if `referral.settings.enabled` is `true`.
- **Voucher Codes Audit Safety:** `AdminWalletController.addCodes` explicitly logs only `{ submitted, added }` counts and omits raw voucher codes/PINs from `AuditEvent` (`wallet.controller.ts:227-228`).
- **Admin Audit Route Not Surfaced in `WalletPage`:** `GET /v1/admin/wallet/transactions` (`wallet.controller.ts:296-306`) is implemented on the backend for global coin transaction auditing (`take: 200`), but `WalletPage` only queries per-user transactions (`/users/:id`).

---

## 7. Verification Status & Related Documents

- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence:** `HIGH`).
- **Related Documents:** [FINANCIAL-MANAGEMENT.md](../FINANCIAL-MANAGEMENT.md), [FINANCE.md](./FINANCE.md), [SETTINGS.md](./SETTINGS.md), [ADMIN-TO-RUNTIME-MATRIX.md](../ADMIN-TO-RUNTIME-MATRIX.md)
