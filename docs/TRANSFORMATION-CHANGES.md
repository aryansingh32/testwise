# Local transformation work — 28 November 2026

This records changes made in this work session, separately from the substantial pre-existing uncommitted work. Scope is **local only**. Production access was attempted before the user's local-only instruction, failed at SSH configuration, and was not completed. No production changes were made. Do not interpret this document as launch approval.

## Implemented

- `apps/api/src/attempts/attempts.service.ts`: answer saves and submission acquire the same attempt row lock. Saves recheck ownership, started state, status and deadline inside the transaction. Submission grades the answers read after acquiring the lock, prevents duplicate completion rewards, and measures time from the actual begin time when available. This closes a score/answer consistency race without changing bot behavior or relying on browser anti-cheat signals.
- `apps/api/src/tournaments/registrations.service.ts`: after the capacity lock, re-read tournament state and registration, enforce registration timestamps, recheck eligibility/money policy and use current prices/capacity. A concurrent request with a different idempotency key cannot create another confirmed registration debit. Waitlist promotion now uses the tournament lock and one transaction for seat updates, XP and notification creation.
- `apps/api/src/tournaments/tournaments.service.ts`: administrative edits acquire the same tournament lock. Material rules, including translated rules and competition format, cannot change while non-cancelled registrations exist. This is a protective interim rule, **not** a completed immutable snapshot system. The UI/API can still edit non-material descriptive content.
- `apps/api/src/app-config/app-config.service.ts`, controller and admin Settings: serialize writes even when no configuration row exists, reject malformed/stale version preconditions, and reject inherited object property names as config keys. Admin saves include the version shown to the editor. Admin values and versions now also come from the same database read rather than mixing cached values with newer versions. Existing callers without a version remain compatible; mandatory preconditions, preview and rollback remain planned.
- Learner Wallet helper, series and TournamentActions: insufficient-balance top-ups carry the original internal destination. Top-up validates the destination against permitted route shapes and returns there after verified completion; it does not automatically purchase an entry or series.
- Learner top-up: keep the idempotency key when reselecting the same pack, block pack switching during order creation/checkout, and provide a safe wallet fallback when no history exists.
- Checkout: manual payment-status errors now produce a visible message and release the busy state rather than escaping as an unhandled rejection.
- `scripts/readiness/browser-audit.mjs`: optional `AUDIT_OUTPUT` and `AUDIT_ALL_SCREENSHOTS=1` retain an isolated screenshot set. Results are saved after each route, and `AUDIT_RESUME=1` resumes an interrupted audit against the same unchanged builds; never resume after changing a build.
- Added regression tests for stale answer saves, expired/unstarted attempts, duplicate submission, stale admin edits, invalid config keys, concurrent registration retries and closing-time enforcement.

The plan in `TRANSFORMATION-PLAN.md` contains source findings, competitor positioning, example economics, priorities, affected modules, effort and acceptance criteria. Existing UI colors, typography and overall layout are retained. Coins remain the gameplay currency.

## Preservation evidence

SHA-256 comparison against the pre-edit baseline: all 13 protected duel/bot files unchanged. The entire shared `config.ts` also matches its baseline. The purchase-error hook retains its original behavior when no destination is supplied, as in the existing duel caller. No duel engine, bot algorithm, bot schema/default or tuning value was edited.

## Verification

- API full suite after registration/configuration changes: 31 suites / 217 tests passed.
- Targeted answer/config/registration regression run: 3 suites / 10 tests passed. Subsequent answer-consistency run: 5 tests passed, including duplicate submission. Final configuration-consistency run: 4 tests passed, including matching values and versions from one database read.
- API and learner typechecks passed, including the final API recheck.
- Learner Expo lint passed.
- Admin production build passed. Existing large-chunk and dependency annotation warnings remain; no claim of optimal mobile bundle size.
- `git diff --check` passed.
- Learner web export passed in offline mode with two Metro workers (initial export was stopped after stalling). Entry bundle: 4.7 MB before compression; further performance work remains. Browser verification outcome is recorded below; older reports are historical evidence only.

Mock-based regression tests verify branches and transaction boundaries; they are not a real PostgreSQL simultaneous-client load test. No local database migration was needed for these changes.

## Still required before production readiness

Immutable competition/policy snapshots and settlement integration; full generalized human-team formats; config preview/validated rollback; account-scoped interrupted-payment persistence; database-backed concurrency tests; real local/staging successful tournament, payment, refund and reconnect journeys; complete per-screen populated-state review; reliable cross-instance match recovery; ledger-derived retention/contribution analytics; content publication review and provenance; migration/backup/credential/release checks listed in the existing readiness report.

These are material remaining requirements, not cosmetic follow-ups. The application is **not yet certified production-ready**. No fake metrics, live traffic claims or test results are supplied.

## Render review notes

Current local screenshots preserve the amber/navy design. Home, wallet, top-up and competition-discovery error state were visually inspected at 390px. Top-up shows coin quantity and rupee purchase price clearly, with the primary action reachable at the bottom. Wallet guidance and discovery onboarding panels occupy substantial screen height; shorten or progressively reveal them in the next UX pass. Some wallet shortcut text truncates. Fixture error states demonstrate recovery layout but do not establish competition discoverability with populated data.

Additional source/render finding: the admin Questions list destructures only `data` and `isLoading`, so a failed list request is presented as “No questions match these filters.” This needs an explicit query-error/retry state. The audit's render PASS is deliberately not a claim that each page has correct business or error-state behavior. Login and the first onboarding step were also visually inspected; reducing the six-step onboarding flow remains planned.

## Final local browser outcome

`docs/readiness/browser-2026-11-28/results.json`: complete, **79 unique fixture scenarios**, zero detected blank pages, render crashes, horizontal overflows or assertion failures. The original script counted the privacy route twice; resumed results de-duplicate that route. Two interrupted processes were resumed against unchanged builds, with incremental results retained. All screenshot artifacts are in the same directory.

Coverage: learner routes primarily at 390px; selected home/Hindi views at 1440px; admin routes primarily at 1440px; denied access and admin sign-in at 390px. This is not every route at every viewport, nor a successful live-data end-to-end audit. Additional visually reviewed screenshots include login, initial onboarding, Questions admin and Settings admin. The Questions error-state issue remains open as documented above.

## Continuation: configuration, scoring and competition safeguards

All work in this continuation was local. No schema migration or production operation was performed.

### Changes

- **Frozen scoring policy:** new attempts store the multi-select scoring policy in the existing frozen paper JSON. Submission and review use that policy, preventing later global changes from changing their marks or explanations. Historical papers without a policy retain their previous fallback; their original policy cannot safely be reconstructed. This is an attempt-creation snapshot, not the still-required complete join-time competition snapshot.
- **Configuration preview:** `POST /v1/admin/config/:key/preview` runs schema/input-budget/business validation without saving. Admin Settings displays the normalized result and labels it unsaved. A response for an older edited value is not shown as a valid preview of the current value.
- **Configuration restoration:** `POST /v1/admin/config/:key/restore` accepts a historical version and mandatory expected current version. It applies current validation and creates a new configuration version and audit event, including the source version. History is never rewritten. The admin reviews the historical values and confirms before restoring. Both new routes require configuration write permission.
- **Admin recovery states:** Questions, Settings and configuration History show query failures and retry controls. A failed Questions request no longer masquerades as an empty question bank. This closes the Questions issue recorded earlier in this document.
- **Mobile Settings:** constrained grid children and locally scrollable array editors eliminate the detected page-level horizontal overflow at 390px. Titles/actions wrap while retaining the existing visual design.
- **Reward consistency:** reward state is claimed with a conditional database update before ledger postings. A concurrent or repeated action that no longer matches the stored state posts no money and sends no duplicate notification. Result reopening and reward processing lock the same result-version row and recheck status, preventing reopening from racing an approval/payout.
- **Start safeguards:** entry-funded tournaments compare the entire advertised prize tier total against net recorded prize-pool liability. The same start path protects manual and automatic starts, and checks minimum participation, test attachment and end time under the registration row lock. Underfunded tournaments remain closed and produce an actionable error; no prizes are silently reduced and no new automatic cancellation/refund behavior was added. Sponsor/platform funding validation is still outstanding.
- **Targeted browser verification:** runner supports `AUDIT_ROUTES` and an optional Settings interaction scenario. Fixture preview/restore endpoints exercise browser behavior only; backend validation is tested separately.

### Verification and limits

Admin production build passed. The targeted browser run in `docs/readiness/browser-config-phase2/results.json` passed five scenarios: Questions and Settings desktop rendering, denied access, Settings at 390px, and preview/restore interaction. The first run exposed mobile overflow; the final rebuilt run has zero detected issues. A preview causes no save/restore request; restoration requires review before exactly one restore request.

API regression runs passed for policy capture/review/legacy fallback, configuration preview/restoration, stale reward transitions, reopening before payout, minimum participation and net prize funding. Full-suite and final typecheck outcomes are recorded below. These are unit tests and local fixture browser tests, not a PostgreSQL concurrent-client load test or live payment certification.

All 13 protected bot/duel files and the shared configuration file remain byte-for-byte unchanged from the original baseline. No bot algorithms, tuning or configuration values were edited. Coins remain the existing primary currency.

Still required: complete join-time rules/fees/prize/policy snapshots with settlement integration, generalized team competitions, sponsor funding controls, payment persistence/recovery, broader admin/mobile journey coverage, genuine BI and release validation. The full product transformation is not yet production-ready.

Continuation final API suite: **34 suites / 231 tests passed**. Final rebuilt admin browser check: **5 scenarios / zero detected issues**. Protected-file hash verification and `git diff --check` passed. API typechecks passed during implementation; the final check after start safeguards is recorded next. An earlier final-check process was terminated (exit 143), so it was rerun rather than counted as a pass.
Final API typecheck after all continuation changes: **passed**. No learner source was changed in this continuation; the earlier learner typecheck/lint/export evidence applies to that unchanged source.

## Continuation: economy, onboarding and integrity (2026-11-29)

This section supersedes earlier outstanding notes only where explicitly addressed below. All operations were local; no production deployment or external payment was performed. Existing unrelated working-tree changes were retained.

### Implemented changes

- **Top-up terms:** added nullable `Order.purchaseSnapshot` and migration `20261128190000_order_purchase_snapshot`. New wallet top-ups save the server-selected pack's coins, bonus, title and coin valuation with the order. Fulfillment and reversal use that snapshot. Legacy orders retain their previous fallback; malformed snapshots fail rather than silently substituting current terms. User-row locking serializes top-up limits, and an existing idempotent order is checked before applying limits again.
- **Redemptions:** request transactions lock the user and reward, recheck availability, changed reward terms, wallet freeze, daily/per-reward limits and spendable balance, then calculate the purchased/earned split from the fresh balance. An idempotency key cannot be reused for another reward. UPI redemption and restricted top-ups require recorded age information. Replayed top-up reversals do not repeat financial ledger postings or notifications.
- **Referral commissions:** only fulfilled UPI cash redemptions generate withdrawal commissions. Voucher fulfillment does not. Fractional coins round down; sub-coin amounts no longer create a minimum one-coin award. Replayed awards do not create duplicate commission records or notifications. Recorded commission value matches the coins actually issued. Ancestor traversal excludes the source user and repeated recipients.
- **Referral linking:** signup/onboarding and referral claiming share an advisory transaction lock and recursive ancestry validation, preventing cycles and concurrent duplicate links/bonuses. Disabled referral programs report zero awarded bonus. The new public `/join` route preserves an invite for explicit review during registration/onboarding or in the existing referral screen; successful completion clears it.
- **Admin-controlled welcome reward:** `wallet.settings.newcomerBonusCoins` replaces the hardcoded onboarding award, defaults to 50 for compatibility, validates 0–10,000, and awards zero when the wallet is disabled. Onboarding no longer promises a fixed bonus irrespective of current configuration. Date of birth is also enforced on the backend.
- **Mobile onboarding:** reduced six steps to three: audience/language, learning details, age/consent. Exam selection is optional for exploring; school class selection remains required. Practice goals and invite entry are optional expandable sections. Invalid dates show a useful message. The existing amber/navy design and coin currency remain.
- **Cheating analysis:** answer similarity compares frozen option content rather than shuffled display letters, avoiding incorrect comparisons across randomized papers. Unknown labels are isolated by attempt. Client timing is explicitly described as supporting evidence, not proof. Devices cannot submit server/admin-only integrity event types.
- **Admin error visibility:** unhandled HTTP 5xx errors create sanitized `SystemError` audit events with method, route template, status and request ID. Raw request bodies, query strings and exception messages are excluded from these records. Pending writes are bounded; omitted-record counts accompany later records. Audit UI adds server-error and economic entity filters. Existing backend logs remain available. Database outage recording is best effort, not durable telemetry.

### Affected modules and verification scope

Wallet, payments, referrals, onboarding/auth, shared wallet configuration, frozen-paper answer analysis, proctoring ingestion, global HTTP error handling and admin Audit. Regression coverage includes purchase snapshots, invalid snapshot rejection, replay protection, commission rounding and voucher exclusions, referral-cycle validation, answer canonicalization and sanitized error recording.

The final API suite passed **37 suites / 244 tests**. API and learner typechecks passed. Admin production build passed with its existing chunk-size warning. Browser/export/lint and local startup evidence is appended below after completion. Unit tests use mocks; they do not certify concurrent PostgreSQL execution or real provider settlement.

The local database received the pending learning-goals migration and the additive order-snapshot migration. Neither migration was applied to production. No bot implementation, tuning, configuration or duel escrow algorithm was intentionally changed in this continuation. The shared configuration changed only outside bot settings; prior baseline hash claims above apply to their respective earlier batches, not a new whole-file comparison.

### Remaining production gates

- Real-provider top-up, interrupted checkout, refund and payout journeys; complete redemption valuation snapshots and legacy-order reconciliation.
- Concurrent-client database tests for seat, wallet, stock and referral invariants; reconciliation and monitoring during failures.
- Comprehensive populated screen/journey coverage, especially all three onboarding steps, payment recovery and admin handling of failed withdrawals.
- Full join-time competition snapshots, sponsor funding validation, generalized human teams and cross-instance recovery.
- Load measurement for answer analysis now that frozen papers are read; stronger trusted evidence and review workflows for cheating decisions.
- Referral budget/aggregate commission policy validation, ledger-derived liabilities and contribution reporting, durable error telemetry and operational alerting.

The application is **not yet certified production-ready**. These changes close specific verified defects; they do not establish that every economic flow works end to end.

### Impact and acceptance criteria for this batch

| Change / problem | Expected impact (not measured) | Effort | Acceptance evidence / remaining condition |
|---|---|---|---|
| Pack edits changed outstanding order fulfillment | Honor purchased terms | Medium | Snapshot and malformed-snapshot unit tests pass; legacy orders require reconciliation |
| Duplicate/circular referral and commission awards | Reduce unfunded coin issuance | Medium | Cycle, rounding, replay and voucher exclusion tests pass; concurrent database test remains |
| Redemption checks ran before transactional locking | Reduce balance/limit races | Medium | Locks and fresh reads implemented; multi-client stock/limit testing remains |
| Six-step onboarding and unconditional reward claims | Reduce setup friction and misleading promises | Medium | Typecheck/lint pass; final visual/interactions require completed browser evidence |
| Shuffled answer labels compared directly | Improve collusion evidence accuracy | Small | Canonical-answer tests pass; cohort query performance remains unmeasured |
| Server faults absent from admin audit | Give support a searchable request identifier | Small | Sanitization test passes; durable collection during database outages remains |

Final learner lint and `git diff --check`: passed. Direct comparison confirms the wallet duel escrow block remains unchanged from HEAD. Local HTTP checks returned 200 for API and admin. Learner startup and current browser verification are recorded separately below; historical screenshot evidence must not be treated as verification of this changed onboarding flow.

### Final local runtime and browser evidence

- Learner offline web export passed (entry JavaScript approximately 4.7 MB before compression; optimization remains).
- `docs/readiness/browser-economy-onboarding/results.json`: **9 fixture scenarios, zero detected issues**. Covers wallet, top-up, redemption list, referrals, guest invite entry, protected wallet redirect, first onboarding screen, optional-exam/optional-referral onboarding interaction and admin Audit. Mobile checks use 390px; admin Audit uses 1440px. Visually inspected initial onboarding, age/invite step and top-up. Successful payment/payout and completed onboarding submission are not covered by these fixtures.
- The first development-server browser attempt failed with connection refusal. It was replaced by a completed export run; early failures are not counted as successful checks. Interaction selectors were corrected to use the audience card's radio role.
- The user reported a white screen caused by a refused Metro development bundle. Port 8081 was switched to the successful exported build. Verification returned HTML without an Expo development bundle reference and HTTP 200 for its 4,732,161-byte JavaScript bundle. Hard refresh clears the old development HTML.
- Local usable addresses: learner `http://127.0.0.1:8081`, admin `http://127.0.0.1:5173`, API `http://127.0.0.1:4000` (health returned 200). Learner is a built preview, so edits require another export. `scripts/readiness/serve-web.py` provides a repeatable loopback-only SPA preview, sends no-store headers and rejects missing assets instead of serving HTML as JavaScript. It is not a production hosting configuration.
- Browser runner now supports an optional local learner port, guest `/join` coverage and an explicit onboarding interaction scenario. Tests remain local fixture tests.

## Localhost and LAN access (2026-11-29)

- Learner preview accepts an explicit bind host: `python3 scripts/readiness/serve-web.py 8081 0.0.0.0`. Default remains loopback when no host is given.
- Learner and admin clients replace a configured loopback API hostname with the browser's hostname. A phone visiting the laptop therefore calls the laptop's API, while localhost still works. Explicit non-loopback API URLs remain unchanged. No bot code changed.
- Re-exported learner web successfully; started admin with `vite --host 0.0.0.0`. Restarted the local API with CORS origins for localhost, 127.0.0.1 and 192.168.1.9 on ports 8081/5173. These CORS additions are process environment settings, not production changes.
- Verified HTTP 200 for learner (8081), admin (5173) and API health (4000) through both localhost and 192.168.1.9. Verified API CORS echoes `http://192.168.1.9:8081`. No router, firewall or production configuration was changed. Verification was performed from this laptop; a second physical device was not available for testing.
- Laptop: http://localhost:8081; same-Wi-Fi device: http://192.168.1.9:8081. Admin uses port 5173. If DHCP changes the laptop's address, update the local API CORS launch origins and use the new address.
