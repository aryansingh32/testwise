# Admin Page: Payment Operations (`PaymentOperations`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present; investigation strictly read-only on application code)

---

## 1. Scope & Investigation Methodology

Line-by-line inspection of all 1,430 lines of [`PaymentOperations.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/PaymentOperations.tsx) (`/payments`), [`EnterprisePaymentsController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/enterprise-payments.controller.ts), seed usage in [`apps/api/prisma/seed.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/seed.ts#L465-L477), and repo-wide search across `apps/api/src/` for runtime producers of `Settlement`, `Chargeback`, `RefundWorkflow`, and `PCIComplianceCheck`.

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Line Ranges | Symbols Covered |
| :--- | :---: | :--- | :--- |
| `apps/admin/src/pages/PaymentOperations.tsx` | 1,430 | `1-500`, `501-1000`, `1001-1430` (full) | `PaymentOperations`, modals for Chargeback, RefundWorkflow, PCI check, SVG bar chart |
| `apps/api/src/admin/enterprise-payments.controller.ts` | 274 | `1-274` (full) | `EnterprisePaymentsController` |
| `apps/api/prisma/seed.ts` | 499 | `450-499` | Default `pCIComplianceCheck` upsert seeds |
| Cross-repo `rg` scan (`apps/api/src/`, `apps/api/prisma/`, `packages/shared/`) | — | Full scan | Confirmed zero runtime writers for `Settlement`, `Chargeback`, `RefundWorkflow` outside admin controller |

---

## 3. Permissions & Navigation

- **Route:** `/payments` (`Money & Payments` -> `Payment Operations`).
- **RBAC:**
  - Read (`payments.read`): `SUPER_ADMIN`, `FINANCE`.
  - Write (`payments.write`): `SUPER_ADMIN`, `FINANCE` — gates `Reconcile` (`settlements/:id/reconcile`), `Update Chargeback` (`chargebacks/:id`), `Review / Approve / Reject / Process` (`refunds/:id`), and `Update` PCI check (`pci-compliance/:id`) (`PaymentOperations.tsx:199, 814, 1228, 1303, 1421`).

---

## 4. Tab-by-Tab Reality Check (7 Tabs)

| Tab | API Endpoint | What Actually Happens Behind the Endpoint | Status / Confidence |
| :--- | :--- | :--- | :--- |
| **`overview`** (`:521-662`) | Calls `providers/health`, `analytics`, `settlements`, `chargebacks`, `refunds`, `pci-compliance` | Aggregates 30d payment metrics + 24h gateway health + counts of the 4 operational tables. | `PARTIALLY_IMPLEMENTED` (`HIGH`) |
| **`providers`** (`:664-724`) | `GET /v1/admin/enterprise/payments/providers/health` (polls 60s) | Computes **real** 24h order success rate via `prisma.order.groupBy`, **but hardcodes** `latencyMs: p.configured ? 45 : 0`, `limits: { daily: 1_000_000_00, perTransaction: 100_000_00 }`, and labels both `MOCK` and `PAYTM` as `type: 'bank_transfer'` (`enterprise-payments.controller.ts:44-59`). | `PARTIALLY_IMPLEMENTED` (`HIGH`) |
| **`settlements`** (`:726-838`) | `GET /settlements`, `POST /settlements/:id/reconcile` | Reconciles an existing `Settlement` row against `Order` gross totals (`PAID \| REFUND_PENDING \| REFUNDED` within `[periodStart, periodEnd]`), setting `status = 'settled'` or `'disputed'`. **Critical Gap:** No Razorpay Settlement API sync or creator job exists anywhere in `apps/api/src/` — unless rows are inserted externally/manually, the table stays empty. Also UI provider dropdown only offers `RAZORPAY \| MOCK`. | `PARTIALLY_IMPLEMENTED` (`HIGH`) |
| **`chargebacks`** (`:840-942`, `:1135-1234`) | `GET /chargebacks`, `PATCH /chargebacks/:id` | Allows updating dispute `status` (`evidence_submitted \| won \| lost \| resolved`) and evidence JSON. **Critical Gap:** `PaymentsService` / `providers.ts` has no webhook handler for Razorpay `payment.dispute.*` events, so `Chargeback` rows are never created automatically at runtime. | `PARTIALLY_IMPLEMENTED` (`HIGH`) |
| **`refunds`** (`:944-1032`, `:1237-1371`) | `GET /refunds`, `PATCH /refunds/:id`, `POST /refunds/:id/process` | **Disjoint Secondary Workflow (`ADM-017`):** Operates on `RefundWorkflow` rows rather than the transactional `Refund` table used by `FinancePage` / `PaymentsService`. No runtime flow creates `RefundWorkflow` rows; `PATCH` does **not** enforce four-eyes separation (`same admin` can `review`, `approve`, and `process`); and if `linkedOrder.status !== 'PAID'` (e.g., test or already `REFUND_PENDING` order), `processRefundWorkflow` still marks `RefundWorkflow.status = 'completed'` with a synthetic `wf_ref_${Date.now()}` (`enterprise-payments.controller.ts:199-214`). | `PARTIALLY_IMPLEMENTED` (`HIGH`) |
| **`pci`** (`:1034-1078`, `:1374-1427`) | `GET /pci-compliance`, `PATCH /pci-compliance/:id` | Displays 5 seeded PCI-DSS checklist rows (`seed.ts:465-477`) and lets finance admins update `status` (`compliant \| pending \| non_compliant`), `evidence`, stamping `lastVerified = now` and `nextReview = +90d`. Purely compliance attestation ledger (no automated scanner). | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`analytics`** (`:1080-1132`) | `GET /v1/admin/enterprise/payments/analytics` | Queries real 30d `Order` (`PAID` & total), `Refund` (`PROCESSED`), `Chargeback` counts, and renders inline SVG horizontal bar chart + provider breakdown table. | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |

---

## 5. Confirmed Defects & Gaps

1. **`ADM-017` — Disconnected Dual Refund System (`PARTIALLY_IMPLEMENTED`, Confidence: `HIGH`):**
   - `FinancePage` (`AdminFinanceController`) enforces dual approval (`Refund`), locks `COIN_TOPUP` balances, and executes real `PaymentsService.processRefund`.
   - `PaymentOperations` (`EnterprisePaymentsController`) operates on `RefundWorkflow` with no four-eyes check, no automatic producer in checkout/support, and synthetic `'wf_ref_...'` completion when `linkedOrder.status !== 'PAID'`.
2. **`ADM-018` — Synthetic Telemetry & Missing Gateway Producers in `/payments` (`PARTIALLY_IMPLEMENTED`, Confidence: `HIGH`):**
   - `providerHealth()` hardcodes `45ms` latency, static ₹10L/₹1L limits, and `bank_transfer` type for `MOCK`/`PAYTM`.
   - `Settlement` and `Chargeback` have working reconcile/dispute state machines on `EnterprisePaymentsController`, **zero** webhook/cron producers creating them from Razorpay.
3. **`Chargeback` UI vs Schema Option Check (`PaymentOperations.tsx:1185-1195`):** Edit modal targets only `evidence_submitted | won | lost | resolved`, while list filters also include `contested` (non-writeable via modal after `received`, though `PATCH` Zod schema may differ).

---

## 6. Related Documents

- [FINANCIAL-MANAGEMENT.md](../FINANCIAL-MANAGEMENT.md)
- [FINANCE.md](./FINANCE.md)
- [WALLET.md](./WALLET.md)
- [ADMIN-TO-RUNTIME-MATRIX.md](../ADMIN-TO-RUNTIME-MATRIX.md)
