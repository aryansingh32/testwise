# Production readiness review — 18 November 2026

Release decision: **not yet approved for production**. Local improvements are implemented. Production deployment, migration application, native-device validation and the remaining dependency findings require completion before sign-off. No production deployment, restart or database write was performed.

## Implemented

- Persist onboarding target year and daily question goal; expose them on the profile; let students change their daily goal in Settings.
- Resume account-scoped onboarding study preferences, without storing birth date or guardian consent in the draft. Validate real calendar dates, use current target years, prevent duplicate completion and preserve established streaks on retries.
- Home now leads with actual answered-question progress for tests submitted today in IST, level progress, unfinished learning and practice actions. Remove unsupported XP multipliers and referral reward promises.
- Instant English/Hindi page guidance replaces routine AI generation; guide dismissal is scoped to each account. Returning students get a compact guide.
- Responsive browser content up to 960 px, accessible web confirmation dialogs, a not-found screen, protected student deep links and native-only sign-in methods hidden on browsers.
- Corrupt persisted sessions recover to sign-in. Offline push cleanup cannot prevent sign-out. Language metadata follows the selected language.
- Coin reward cap checked under a per-student PostgreSQL row lock. Mission coins retry independently of XP. XP event and balance writes share a transaction.
- Exam timeout auto-submission runs once instead of looping after a network failure.
- Admin pages load on demand; initial entry bundle reduced from about 1.67 MB to about 319 KB before compression. Proctoring remains a large on-demand chunk.
- Admin direct links respect role permissions, list failures display errors, dialogs trap/restore keyboard focus and support Escape, and navigation has a skip link.
- Remove embedded AI credential fallback and example credential, add provider timeouts and avoid exposing provider bodies/model text through error messages.
- Production startup checks independent JWT secrets and explicit allowed web origins.
- Apply Expo SDK 57 patch updates and compatible dependency security patches; add a bounded structural check before API schema validation.

## Evidence and limits

The page inventory covers 63 student/admin source modules. The browser audit covers all screen routes plus guest redirects, Hindi/desktop layouts, unavailable-data states, malformed stored sessions and denied admin access. `browser/results.json` contains per-scenario results; screenshots are in `browser/`. The audit blocks external network calls and supplies fixture API responses. A successful render/error-state check does **not** prove the real payment, test, proctoring, upload or authentication journey works end to end.

The final browser run against the exported student web bundle and admin production build passed all 80 fixture scenarios on 18 November: 47 student and 33 admin. It recorded zero blank pages, render exceptions, horizontal overflows or assertion failures. The web account-deletion dialog passed confirmation, cancellation and simulated API-error recovery. New API tests cover onboarding persistence and retries, reward caps and retries, XP atomicity, validation budgets and production config.

## Required before release

1. Apply `apps/api/prisma/migrations/20261117150000_learning_goals/migration.sql` through the normal migration workflow **before deploying the updated API**. The generated client alone does not update a database. Local Prisma generation passed after the dependency updates. Verify backup and migration on staging first.
2. Resolve or explicitly accept the four current production dependency advisories in `dependency-audit.json`. These include two URI-decoder advisories used by Expo tooling, one transitive UUID advisory and picomatch (no published patched version reported). Do not replace CommonJS dependencies with incompatible ES modules just to remove audit warnings.
3. Rotate the previously embedded AI provider credential at its provider and configure the server environment. Removal from source does not revoke an exposed credential or erase git history.
4. Configure `legal.links` with approved HTTPS Terms and Privacy Policy pages. The application supplies links, not legal documents. Confirm support email delivery. Password recovery currently directs students to support; automated password reset and admin MFA remain absent.
5. Test release builds on physical Android/iOS devices: Google/phone sign-in, consent, push notifications, exam foreground/background transitions, offline answer recovery, microphone/camera permissions, screen capture protection and proctoring streams. Browser fixtures cannot certify native behavior.
6. Run staging-backed successful student/admin journeys: registration → onboarding → free test → answers → submit → solution review; series enrollment; tournament registration/results; support; import with images; reward claims and parallel daily cap checks against PostgreSQL.
7. Verify real payment signatures, refunds, reconciliation, duplicate webhook handling and reward fulfillment in provider test mode before enabling paid features. No payment was initiated in this review.
8. Confirm production CORS origins/JWT configuration, health checks, Redis-backed multi-instance behavior, backup restoration, alerting and an agreed load target. Browser tokens remain in localStorage; migration to an HttpOnly-cookie browser session remains security work.

## Reproduction

- `pnpm --filter @testwise/shared build`
- `pnpm -r typecheck`
- `pnpm --filter @testwise/mobile lint`
- `pnpm --filter @testwise/api test --runInBand`
- `pnpm --filter @testwise/mobile test:api` (localhost server)
- `node --test scripts/readiness/routes.test.mjs`
- `pnpm --filter @testwise/admin build`
- `pnpm --filter @testwise/mobile exec expo export --platform web --output-dir dist-readiness`
- `node scripts/readiness/browser-audit.mjs` (Chrome and localhost servers; fixture-only)
- `pnpm audit --prod`
- `CI=1 pnpm --filter @testwise/mobile exec expo install --check`

## Post-upgrade verification

- Shared build and all package type checks: passed after upgrading to Zod 4.6.7 and adjusting eligibility defaults with `prefault`.
- Mobile lint: passed with zero errors or warnings.
- Admin production build: passed with on-demand page chunks.
- API production build: passed after the dependency upgrades.
- Prisma client generation: passed; no migration was applied.
- API regression tests after the validation-library upgrade: 28 suites, 206 tests passed.
- Mobile API-client behavior tests: 20 passed against a localhost fixture server.
- Route-gate and web-alert import checks: passed.
- Online Expo SDK compatibility: passed.
- Production dependency audit: four advisories remain (two high, two moderate), preserved in `dependency-audit.json`.
