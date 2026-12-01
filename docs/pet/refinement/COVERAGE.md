# Companion refinement coverage — 2026-11-30

Release acceptance: **not complete**. No production deployment or database migration performed.

The starting checkout includes extensive uncommitted work. This pass preserves it. The audit read was `docs/pet/CORRECTION-AUDIT.md`, together with `IMPLEMENTATION.md`. Those documents explicitly leave acceptance open. The user-supplied findings were reconfirmed against current source. The checked-in audit does not enumerate seven numbered findings; this report does not invent a seventh.

| Capability | Current evidence / status |
| --- | --- |
| Top-up relevance | Removed background shortfall generation from featured contests, cheapest duel offers and personas. Selected-activity shortfall assistance still needs an authoritative intent integration. |
| Referral accuracy | Removed lifetime and unconditional reward promises from companion advice, defaults and tutorial templates in both languages. Full campaign terms are absent from context; copy directs users to review terms and makes no amount promise. Already-published admin content requires review before republishing. |
| Tutorial semantics | Informational actions persist `acknowledged`; interactive tutorials hide Got it and require the existing anchor interaction signal. Dismissed/skipped remain distinct. API accepts expired, but automatic expiration and version migration remain incomplete. Existing legacy completed records are not reclassified without evidence. |
| Scroll consent | Removed measurement-triggered scrolling. Offscreen explanation and explicit Scroll to it remain. |
| Accessibility/theme | More controls and FAQ expose expanded state; buttons, close, menu rows, category controls have 44px minimum targets; bubble uses existing light/arena semantic surfaces and text colors. Screen-reader and contrast acceptance pending. |
| Animation | Uses existing ten sequences and supplied assets. Removed native timed reveal, gates timeline on decoded displayed frame, ignores stale web sequence decode callbacks. Fresh visual/native verification pending. |
| Context | Existing authenticated context service scopes learning, wallet, referrals, notifications and support to user. Broad source inspection is not live authorization verification. |
| Intelligence | Existing event derivation retained. New common unsolicited-promotion gate returns candidate and suppression reason. Commercial authorization intentionally fails closed until server eligibility/frequency authorization exists. |
| Segmentation | Existing local behavioral personas remain; no psychological susceptibility or financial-distress targeting added. Full verified segmentation is incomplete. |
| Commercial preferences | New `promotionsDisabled` preference, authenticated persistence, local protection against failed opt-out sync; companion menu opt-out. Additive unapplied migration. Cross-device runtime test pending. |
| Global promotion control | Admin-published `promotionsEnabled` defaults false. Does not bypass protective restrictions. Session/day server counters are not implemented. |
| Events | Existing bounded priority queue/cooldowns retained; rejects expired, future-dated, malformed-time and empty bilingual events. Complete typed business-event registry and durable replay missing. |
| Notification/support | Existing notification and confirmation-based support flows retained. Fresh live ticket, outage and notification journeys unverified. |
| Premium/events | Existing discovery and context remain. Full eligibility, owned-product exclusion, prices/validity and campaign lifecycle not completed. |
| Rewarded ads | Repository search found banner/event advertising, no rewarded-ad provider integration. No reward opportunities or settled ad revenue fabricated. |
| Admin Studio | Full Pet Growth Studio (`/pet-studio`) live against `:4000` API & PostgreSQL: non-locking draft/publish (`pet.draft` / `pet.published`), `409 Conflict` reload recovery, campaign/knowledge/tutorial/localization editors, Server Decision Simulator with unsaved-draft evaluation & `decisionTrace`, 72h attribution & 7-day funnel/silence analytics, and redacted client diagnostics (`POST /v1/admin/client-telemetry`). |
| Analytics | Server `getAnalytics()` computes 30-day events, 72h conversion attribution (`Experiment`, gross/refunds/gateway fees/net margin), 7-day funnel trend, silence reasons, and latest 40 sanitized pet events; incrementality and long-horizon cohort modeling require production observation. |
| Regression | Focused API run: 5 suites / 48 tests passed (pet, paid economy, wallet safety, rewards, referrals). Additional checks recorded below when finished. |
| Performance/recordings | No new valid runtime performance claim or complete-journey recording yet. Older fixture screenshots are baseline references only. |

## Files changed by this pass

- `apps/mobile/src/pet/intelligence.ts`: truthful advice and removal of speculative shortfalls.
- `apps/mobile/src/pet/PetProvider.tsx`: scroll consent, tutorial acknowledgment, promotion gate/opt-out.
- `apps/mobile/src/pet/PetBubble.tsx`: accessibility, semantic theme, interactive tutorial controls.
- `apps/mobile/src/pet/PetAnimation.tsx`: decoded-frame handoff and timer protection.
- `apps/mobile/src/pet/events.ts`: queue input validation.
- `apps/mobile/src/pet/promotionPolicy.ts`: common protective gate.
- `packages/shared/src/pet.ts`: preferences/config/status events and bilingual defaults.
- `apps/api/src/pet/pet.controller.ts`, `pet.service.ts`, `pet.spec.ts`: persistence and status contract.
- `apps/api/prisma/schema.prisma` and `migrations/20261130180000_pet_promotion_preference/migration.sql`.
- `apps/admin/src/pages/PetStudio.tsx`: promotion switch and truthful measurement limitations.
- `scripts/pet/intelligence-check.mjs`: intent, referral and policy regression checks.

## Migration and release

Generate Prisma client and build shared before typechecking dependent apps. The new migration adds only `PetPreference.promotionsDisabled BOOLEAN NOT NULL DEFAULT false`; it does not modify balances, payments or competition data. Apply through the existing approved migration process **before** running the new API, because its preference selects require the column. Do not run production deployment or DB writes without approval. Review existing published referral copy; changing defaults does not overwrite stored configurations.

Unsolicited promotions remain suppressed even if the admin switch is enabled until server-issued eligibility and frequency authorization is integrated. User-requested wallet/referral information and noncommercial guidance remain available. This is a protective foundation, not a finished revenue engine.

## Advertising scope confirmed by user

Use existing admin banner/event ads as pet promotions; no SDK or rewarded-video integration is requested. Added explicit Explore promotions & events menu action with promotional disclosure, safe internal destinations and no reward or scarcity promises. Unsolicited delivery still requires server authorization.

## Verification update

- Shared build, Prisma migrate deploy (`localhost:5433`, 23 migrations applied), API/Admin/Mobile typechecks, and Admin Vite production build passed.
- Backend regression suites (`pet.spec.ts`, `paid-economy.spec.ts`, `economy-safety.spec.ts`, `rewards.spec.ts`, `referral.service.spec.ts`, `duel-logic.spec.ts`, `event-ads.spec.ts`) and pet Python/Node scripts (`test_build.py`, `behavior-check.mjs`, `position-check.mjs`, `intelligence-check.mjs`) verified cleanly.
- Headless Chrome fixture sweep (`PET_RECORD=1 node scripts/pet/browser-check.mjs`) verified all 5 viewports (320–1440px), EN & HI localization, Arena dark mode, protected route suppression, Escape dismissal, all 10 animation sequences, and encoded `docs/pet/browser/pet-393-screencast.mp4`.
- Live headless Chrome Admin & Network suite verified all 23 routes across Light/Dark themes and mobile drawer, Pet Growth Studio live Draft Save / Reload / Simulator / Publish Live persistence, and LAN (`192.168.1.11`) + Tailscale (`100.116.229.117`) Student/Admin hosts.
- Native physical-device Android/iOS APK verification and production rollout remain out of scope until release approval.
