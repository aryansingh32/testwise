# Admin Page Audit — `PaymentOperations.tsx`

- **File:** [`apps/admin/src/pages/PaymentOperations.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/PaymentOperations.tsx) (1,430 lines; exports: `PaymentOperations`)
- **Route(s):** `/payments`
- **Route Guard (`Layout.tsx`):** `payments.read`
- **In-Page `can()` Checks:** `payments.write`
- **Status:** Pass with h-skip & incomplete filters
- **Score:** **70/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/payments` | `1440×900` | OK | `1` | `1` | `0` | `1` / `1` | `772ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** 7 tabs (Analytics, Provider Health, Settlements + reconcile, Refunds + process, Chargebacks, PCI Compliance), provider/status filters.
- **Queries / Mutations:** `6` `useQuery` · `4` `useMutation` · `8` `QueryNotice` · `4` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **2** advisory item(s) (`design-system-font-size`: 2)

## API Endpoints Called
- `/v1/admin/enterprise/payments/analytics`
- `/v1/admin/enterprise/payments/chargebacks`
- `/v1/admin/enterprise/payments/chargebacks/${id}`
- `/v1/admin/enterprise/payments/pci-compliance`
- `/v1/admin/enterprise/payments/pci-compliance/${id}`
- `/v1/admin/enterprise/payments/providers/health`
- `/v1/admin/enterprise/payments/refunds`
- `/v1/admin/enterprise/payments/refunds/${id}`
- `/v1/admin/enterprise/payments/refunds/${id}/process`
- `/v1/admin/enterprise/payments/settlements`
- `/v1/admin/enterprise/payments/settlements/${id}/reconcile`

## Issues Identified
- **P1 (`ADM-008`):** `PaymentOperations.tsx:34` contains dead unsupported provider union literals (`stripe | paypal | bank_transfer | crypto`); Settlements (`L740-741`) and Refunds (`L855`) dropdowns omit `PAYTM` and `MANUAL_UPI` even though `Settings.tsx:125` and `Finance.tsx` support all 4 providers.
- **P1 (`ADM-009`):** `Layout.tsx:188-189` duplicates `/^\/payments\/.*/` immediately after `/^\/payments(\/|$)/`.
- **P2 (`ADM-012`):** Live audit detected `headingSkips: 1`.
- **P3 (`ADM-023`):** `2` Impeccable advisories.

## Required Fixes
- [ ] Source provider enum from `@testwise/shared`, remove dead `stripe`/`paypal`/`bank_transfer`/`crypto` literals, and add `PAYTM` & `MANUAL_UPI` filter options.
- [ ] Remove duplicate regex in `Layout.tsx:189` and fix heading skip.
