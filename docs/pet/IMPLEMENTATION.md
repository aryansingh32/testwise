# Testwise companion — implementation and verification

The pet is integrated into the authenticated application root, rather than mounted on individual pages. The implementation is still being refined; full production acceptance is not established.

## Implemented

- Root PetProvider, isolated playback, cancellation tokens and prioritized behaviors.
- Homepage greeting anchor, jump/dock sequence, edge clipping, recall, hide and pause controls.
- All ten supplied animation sequences; fixed per-sequence scale calibration (including Pointing_Right), current/next-frame loading and static fallback.
- English/Hindi tutorial configuration, per-route matching, actual measured anchors, spotlight and manual help.
- Migration of legacy local guide dismissals. The four old guide integrations now open the companion.
- Authenticated preference/history endpoints and additive database migration; applied only to local localhost:5433/testwise.
- Pet Studio at `/pet-studio`: non-locking draft/publish workflow (`pet.draft` / `pet.published`), recursive default merging, `409 Conflict` recovery, schema validation, animation previews, campaign/knowledge/tutorial editors, live Server Decision Simulator (with unsaved-draft preview & `decisionTrace`), localization completeness checks, 72h conversion attribution & 7-day trend/silence breakdown analytics, and client diagnostic buffer.
- Deterministic unfinished-learning recommendation, intent-grounded coin shortfalls, active-terms referral guidance, quiet budgets (`maxPromotionsPerDay`, `maxPromotionsPerSession`, `quietAfterDismissals`), and `promotionsDisabled` opt-out (`20261130180000_pet_promotion_preference` applied locally).
- Timed exam, duel gameplay and financial-action routes suppress the overlay.

## Changed areas

`apps/mobile/src/pet/`, root layout, homepage, guide entry points, shared Header, profile/test anchors and greeting translations; `packages/shared/src/pet.ts`, shared config registry; API pet controller/tests, Prisma schema/migration and module registration; admin PetStudio route/navigation; `scripts/pet/` verification tools.

Original PNG masters and existing generated WebP frames remain unchanged. Calibration is stored separately in `apps/mobile/assets/pet/calibration.json`.

## Evidence

`docs/pet/browser/` contains browser fixture screenshots and JSON traces. These are explicitly synthetic authenticated data, not evidence of live account behavior. Earlier checks observed greeting → jump → landing → peek, a single overlay, recall/hide, protected-route suppression and rendered sequences in Studio without JavaScript exceptions. Updated layout/playback fixes require a fresh capture before final acceptance.

Passed: asset validation (2 tests), controller isolation/configuration tests (4 tests), behavior cancellation/priority check, mobile/admin/API typechecks at the previous integration checkpoint, admin production build. Subsequent changes are being rechecked.

The migration was first tested in a temporary schema inside a rolled-back local transaction, then applied to the verified local database. Production was not contacted or deployed.

## Performance scope

An initial single-run fixture comparison at 1440px measured baseline FCP 576 ms / LCP 668 ms, versus initial pet build FCP 732 ms / LCP 920 ms. CLS was approximately 0.00564 versus 0.00567. These noisy samples used an older baseline artifact and preceded final playback changes; they cannot establish a causal performance regression or improvement. Repeat cold/warm measurements and device profiling remain necessary.

## Remaining acceptance gaps

Native-device verification; exhaustive route/control collision checks; live authenticated persistence and admin publish/rollback journeys; reliable offline mutation replay; complete per-feature action/achievement analytics and retention cohorts; animation anchor calibration beyond visual fixed-scale correction; all audience/feature-availability cases. Configurable tutorial animation choices are not yet fully honored by spatial guidance. Registration before authentication has no companion. No claim of production readiness, retention gains or revenue improvement is made.

## Latest local verification (2026-12-01)

- **Services running on `localhost`, LAN (`192.168.1.11`), and Tailscale (`100.116.229.117`)**: PostgreSQL (`:5433`), Redis (`:6379`), NestJS API (`0.0.0.0:4000`), Admin Vite (`0.0.0.0:5173`), Expo Metro/Web (`0.0.0.0:8081`).
- **Migration**: Applied `20261130180000_pet_promotion_preference` locally (`23` migrations total, `0` pending).
- **Recordings & visual checks**: `scripts/pet/browser-check.mjs` (`PET_RECORD=1`) verified 320/393/768/1115/1440px viewports, Hindi menu, Arena dark theme, protected route suppression, Escape dismissal, all 10 animation sequences (9/4/7/6/6/8/8/6/9/6 distinct frames), `0` blank sprites, and produced `docs/pet/browser/pet-393-screencast.mp4` (`200` frames).
- **Live Admin & Network Chrome checks**: Verified all 23 Admin routes across Light/Dark desktop (`1280px`) and Dark mobile (`393px`), mobile drawer Escape/focus, live Pet Studio Draft Save/Reload/Simulate/Publish Live persistence, and Student/Admin accessibility over `192.168.1.11` (LAN) and `100.116.229.117` (Tailscale); see `docs/ADMIN-PANEL-AUDIT.md`.
- **Remaining**: Physical Android/iOS APK device runs and production deployment (not executed in this local session).
