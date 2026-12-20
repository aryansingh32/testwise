# Admin Page Audit — `Results.tsx`

- **File:** [`apps/admin/src/pages/Results.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Results.tsx) (378 lines; exports: `ResultsPage`)
- **Route(s):** `/tournaments/:id/results`
- **Route Guard (`Layout.tsx`):** `tournament.read`
- **In-Page `can()` Checks:** `finance.write`, `results.write`
- **Status:** Pass
- **Score:** **72/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/tournaments/cmxvhv1ry0026mzbiv36oj2e1/results` | `1440×900` | OK | `1` | `0` | `0` | `2` / `2` | `900ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** Generate results, tie refund button, reopen/finalize result versions, approve/credit cash prizes to wallets, participant proctor event inspection, warning action.
- **Queries / Mutations:** `2` `useQuery` · `7` `useMutation` · `3` `QueryNotice` · `6` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** `L232`, `L249`, `L264`
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **2** advisory item(s) (`design-system-font-size`: 2)

## API Endpoints Called
- `/v1/admin/results/${id}`
- `/v1/admin/results/${id}/action`
- `/v1/admin/results/${id}/attempts/${reviewAttempt}/proctor-events`
- `/v1/admin/results/${id}/attempts/${reviewAttempt}/warn`
- `/v1/admin/results/${id}/finalize`
- `/v1/admin/results/${id}/generate`
- `/v1/admin/results/${id}/refund-tie`
- `/v1/admin/results/${id}/reopen`
- `/v1/admin/results/${id}/rewards`

## Issues Identified
- **P1 (`ADM-009`):** No `expectedVersion` / idempotency confirmation dialog token on financial finalization calls.
- **P1 (`ADM-010`):** `Results.tsx:232,249,264` trigger **irreversible financial operations** (refunding tied entry fees, finalizing results + notifying students, crediting cash prizes to student wallets) via native blocking `window.confirm()`.
- **P3 (`ADM-023`):** 2 Impeccable advisories.

## Required Fixes
- [ ] Replace all 3 `window.confirm` dialogs with `<ConfirmDialog>` summarizing exact rupee/coin impact and requiring explicit operator reason/acknowledgement.
- [ ] Pass result version ID / idempotency key on prize payout requests.
