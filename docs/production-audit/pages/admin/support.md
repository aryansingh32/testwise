# Admin Page Audit — `Support.tsx`

- **File:** [`apps/admin/src/pages/Support.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Support.tsx) (219 lines; exports: `SupportPage`, `TicketPage`)
- **Route(s):** `/support`, `/support/tickets/:id`
- **Route Guard (`Layout.tsx`):** `support.read`
- **In-Page `can()` Checks:** `support.write`, `users.write`
- **Status:** Pass (`/support`; `:id` untested live — 0 tickets in seed)
- **Score:** **76/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/support` | `1440×900` | OK | `1` | `0` | `0` | `1` / `1` | `604ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** 2 tabs (Tickets with status/category filters + pagination, FAQs CRUD), TicketPage (reply, status change, permanent user anonymization).
- **Queries / Mutations:** `3` `useQuery` · `4` `useMutation` · `4` `QueryNotice` · `5` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** `L142`, `L183`
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `1` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **1** advisory item(s) (`design-system-font-size`: 1)

## API Endpoints Called
- `/v1/admin/support/faqs`
- `/v1/admin/support/faqs/${id}`
- `/v1/admin/support/faqs/${initial.id}`
- `/v1/admin/support/tickets`
- `/v1/admin/support/tickets/${id}`
- `/v1/admin/support/tickets/${id}/reply`
- `/v1/admin/support/users/${t`

## Issues Identified
- **P1 (`ADM-005`):** 1 `<Field><DraftNumberInput>` occurrence loses `<label htmlFor>` association (`ui.tsx:50-56`).
- **P1 (`ADM-010`):** `Support.tsx:142` uses native `window.confirm()` to **permanently anonymize a student account**, and `L183` uses `window.confirm()` to delete FAQs.
- **P3 (`ADM-023`):** `1` Impeccable advisory.

## Required Fixes
- [ ] Replace student anonymization `window.confirm` with typed-email confirmation `<ConfirmDialog>` capturing ticket/audit reference.
- [ ] Support `DraftNumberInput` in `ui.tsx` `Field` and verify `/support/tickets/:id` live with seeded ticket.
