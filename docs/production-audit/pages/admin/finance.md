# Admin Page Audit — `Finance.tsx`

- **File:** [`apps/admin/src/pages/Finance.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Finance.tsx) (444 lines; exports: `FinancePage`, `OrderDetailPage`)
- **Route(s):** `/finance`, `/finance/orders/:id`
- **Route Guard (`Layout.tsx`):** `finance.read`
- **In-Page `can()` Checks:** `finance.write`
- **Status:** Pass (`/finance` L/D; `:id` untested live — 0 orders in seed)
- **Score:** **84/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/finance` | `1440×900` | OK | `1` | `0` | `0` | `1` / `1` | `272ms` | `0` / `0` |
| `/finance` | `1440×900` | OK | `1` | `0` | `0` | `1` / `1` | `260ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** 6 tabs (Overview, Orders, UPI review, Refunds, Ledger, Webhooks — no URL tab sync), reconciliation banner, gateway status card, OrderDetailPage (manual UPI review, refund creation/approval/processing).
- **Queries / Mutations:** `6` `useQuery` · `3` `useMutation` · `7` `QueryNotice` · `5` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **2** advisory item(s) (`design-system-font-size`: 2)

## API Endpoints Called
- `/v1/admin/finance/ledger`
- `/v1/admin/finance/orders`
- `/v1/admin/finance/orders/${id}`
- `/v1/admin/finance/orders/${id}/refund`
- `/v1/admin/finance/orders/${id}/upi-review`
- `/v1/admin/finance/refunds${status`
- `/v1/admin/finance/refunds/${id}/${action}`
- `/v1/admin/finance/summary`
- `/v1/admin/finance/webhooks`

## Issues Identified
- **P1 (`ADM-009`):** No `expectedVersion` / idempotency token shown on refund/UPI review mutations; no URL query sync for `?tab=ledger` (needed for cross-linking from `Wallet.tsx:48`).
- **P3 (`ADM-023`):** `2` Impeccable advisories.

## Required Fixes
- [ ] Sync active tab with `?tab=` query param so `Wallet` and `Dashboard` can deep-link straight to Ledger / Refunds / UPI review.
- [ ] Verify `/finance/orders/:id` live once synthetic orders are seeded in post-fix audit.
