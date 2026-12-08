# Finance backend audit — 2026-12-06

Scope: payments service/providers/ledger; wallet controller and existing wallet safety checks; series purchase; tournament registration; related regression suites. This is source and mocked regression verification, not a live-money gateway certification. Existing unrelated working-tree changes were preserved. No bot or pet files were edited.

## Confirmed fixes in this audit workstream

- Checkout verification binds Razorpay order ID and provider to the authenticated user's local order, then verifies captured status, amount, currency and order ID using the gateway. Added replay/mismatch regression tests.
- Capture processing rejects missing/noninteger/wrong amounts.
- Ledger posting validates known accounts, nonnegative integer paise within database range, and disallows debit and credit on the same line before writing. Added tests.
- In-memory single-flight keys include user, purchase kind and target across top-up, series and tournament checkout. Existing database idempotency lookup now also checks purchase kind.
- Expired/revoked series access cannot be renewed by replaying an already-paid order. Added regression test.
- Tournament paid checkout rejects reuse of a prior checkout key.
- Refund requests reserve amounts inside an order-row-locked database transaction with the audit event; this fixes simultaneous requests over-reserving the capture, but does not solve processing recovery below.
- Shipment CSV neutralizes spreadsheet formula prefixes in user-controlled fields.
- Dynamically configured Razorpay checkout now rejects missing gateway configuration before proceeding.
- Failed persisted webhook events can be replayed using their original authenticated payload; only successfully processed events receive duplicate acknowledgement. Outcome failure now returns retryable 503, and successful recovery clears the stored error. Added tests.

## Remaining production blockers

1. Refund processing has no durable processing claim. Concurrent approvals may issue duplicate provider calls; a provider timeout can be ambiguous, but the current FAILED status removes its reservation from later refundable-amount calculations.
2. Gateway refund success followed by local database failure lacks a durable reconciliation path. REFUND_PROCESSED webhook currently resolves only an order ID, without reconciling refund/ledger state. This needs a processing/unknown state, provider refund correlation, and reconciliation worker with crash/concurrency tests.
3. Late captures require refund recovery after the order is marked paid; retrying capture alone does not guarantee the previously failed automatic refund will resume.
4. Gateway mock tests do not verify real credentials, provider capture/refund behavior, cross-process concurrency, or actual payout settlement.

## Validation

Targeted Jest command: `pnpm --filter @testwise/api test --runInBand payments wallet referral tournaments store attempts`.
The first run passed 12 suites and 77 tests but loaded payment service before the webhook edits; two newly added webhook recovery tests failed against the older loaded implementation. A fresh webhook-only run is required and recorded below when complete.

Coverage includes webhook signature rejection, captured payment binding, ledger invalid values, purchase replay, checkout single-flight, wallet economy safety, referrals, tournament registration consistency/start safety, and attempt scoring/answer consistency. This does not claim exhaustive manual review of every backend file.
