# Admin Page Audit — `Wallet.tsx`

- **File:** [`apps/admin/src/pages/Wallet.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Wallet.tsx) (548 lines; exports: `WalletPage`)
- **Route(s):** `/wallet`
- **Route Guard (`Layout.tsx`):** `wallet.read`
- **In-Page `can()` Checks:** `wallet.write`
- **Status:** Live financial integrity alert
- **Score:** **60/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/wallet` | `1440×900` | OK | `1` | `0` | `0` | `1` / `1` | `440ms` | `0` / `0` |
| `/wallet` | `320×740` | OK | `1` | `0` | `0` | `1` / `1` | `228ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** 6 KPI cards (30s poll), 5 tabs (Redemptions, Rewards, Coin packs, Student wallets, 3-Tier Referrals), shipping CSV download, redemption approve/reject/fulfill, reward CRUD + image upload + code management, coin pack CRUD, wallet adjust/freeze.
- **Queries / Mutations:** `8` `useQuery` · `7` `useMutation` · `2` `QueryNotice` · `13` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** `L337`
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `8` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **0** advisory item(s)

## API Endpoints Called
- `/v1/admin/users`
- `/v1/admin/wallet/overview`
- `/v1/admin/wallet/packs`
- `/v1/admin/wallet/packs/${id}`
- `/v1/admin/wallet/redemptions`
- `/v1/admin/wallet/redemptions/${r.id}/action`
- `/v1/admin/wallet/redemptions/shipping.csv`
- `/v1/admin/wallet/rewards`
- `/v1/admin/wallet/rewards/${id}`
- `/v1/admin/wallet/rewards/${reward.id}/codes`
- `/v1/admin/wallet/rewards/${reward.id}/codes/unused`
- `/v1/admin/wallet/rewards/image`
- `/v1/admin/wallet/users/${userId}`
- `/v1/admin/wallet/users/${userId}/adjust`
- `/v1/admin/wallet/users/${userId}/freeze`
- `/v1/referral/admin/stats`

## Issues Identified
- **P0 (`ADM-002`):** Live screenshot `admin-wallet-1440.png` shows red alert: `Ledger liability (₹0) differs from coins outstanding (₹120)` (1,200 earned coins with `₹0` ledger liability). Only passive text with no `role="alert"` or reconciliation drilldown link.
- **P1 (`ADM-005`):** **8** `<Field><DraftNumberInput>` occurrences lose `<label htmlFor>` association (`ui.tsx:50-56`).
- **P1 (`ADM-009`):** No `expectedVersion` on reward/pack updates or coin adjustment conflict checks.
- **P1 (`ADM-010`):** `Wallet.tsx:337` uses native `window.confirm()` to purge unissued reward codes.

## Required Fixes
- [ ] Fix backend/seed coin issuance double-entry posting so ledger liability equals outstanding coin value at all times.
- [ ] Upgrade `Wallet.tsx:47-48` to `role="alert"` with exact coin variance and link to `/finance?tab=ledger` & `/security`.
- [ ] Add `DraftNumberInput` support in `ui.tsx` `Field` and replace `window.confirm` with `<ConfirmDialog>`.
