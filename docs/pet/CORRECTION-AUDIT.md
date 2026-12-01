# Companion corrective audit

This audit is open. The requested final acceptance has not been achieved.

Verified source defects: viewport-fixed dialogue disconnected from mascot; clipped ordinary dock; permanent greeting spacer; debug preview in customer menu; empty-string JSX conditional inside View; landing skipped idle.

Corrections in progress: character-relative speech with tail and small actions, transparent full-body rendering and text/icon recall, customer debug controls removed, full-body ordinary dock, reduced greeting spacer, curved two-stage movement, landing to idle, boolean dialogue guard.

The React Native Web View implementation reports every string child in development. The previous `(menu || tutorial || message) && ...` returns an empty string when inactive, providing a concrete source. An actual development console stack has not yet been captured; production export cannot verify a development-only warning.

Initial corrected 320px screenshot exposed target overlap; an additional mobile target-aware placement correction followed. Latest correction still needs fresh capture. Captures under correction/ are fixture-based and must not be treated as live backend verification.

Outstanding: full requested theme/account/network matrix, development console trace, recordings, frame alignment calibration, gameplay/navigation interruptions and safe positioning against all controls. No production or economy/bot changes.

## Continuation checkpoint

Removed jump-effect dependence on the changing destination so movement cannot restart itself. Added pure speech placement with viewport and target exclusion checks. Verified bounds at 320, 393, 768, 1115 and 1440px, including deliberate deferral when no non-overlapping position exists (`scripts/pet/position-check.mjs`). Dialogue is withheld during greeting/jump/walk/peek transitions and rendered at settled poses.

The local SQL migration (`20261130180000_pet_promotion_preference`) is applied to `localhost:5433/testwise`, `pet.draft`/`pet.published` config endpoints are live on local `:4000`, and fresh headless Chrome checks (`docs/pet/browser/evidence.json` + `docs/pet/browser/pet-393-screencast.mp4`) plus live Admin/Studio/Network verification (`docs/ADMIN-PANEL-AUDIT.md`) ran cleanly after the final fixes. Production deployment and native-device APK runs remain outside this local session.
