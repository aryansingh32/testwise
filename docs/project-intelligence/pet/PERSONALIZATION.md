# Pet Personalization, Segmentation & Psychology Profiling

- **Title:** Dual Client/Server Psychology Systems, 17 Audience Segments, Privacy Consent & Ethical Assessment
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `PARTIALLY_IMPLEMENTED` (server `UserPsychologyProfile` `IMPLEMENTED_AND_TEST_VERIFIED`; client `403` disabled endpoints `PET-002`; disconnected dual persona systems `PET-003`; custom `segmentDefinitions` `CONFIGURED_BUT_NOT_CONSUMED` `PET-005`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Examines how Testwise computes, stores, and applies audience segments, behavioral personas, Big-Five / behavioral-economics trait scores, and privacy consent controls across client and backend.

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Purpose |
|---|---:|---|---|
| `packages/shared/src/pet.ts` | 2,610 | 34–65, 632–662, 906–944, 1,172–1,192 | Segment IDs, personas, trait & consent schemas |
| `apps/mobile/src/pet/psychologyProfiler.ts` | 755 | 1–755 | Local-only Big-Five + behavioral-economics profiler |
| `apps/mobile/src/pet/segments.ts` | 125 | 1–125 | Client-side 17-segment evaluator |
| `apps/mobile/src/pet/tracker.ts` | 380 | 1–380 | Local behavioral profile, coinStage, 5 client personas |
| `apps/api/src/pet/pet.controller.ts` | 255 | 110–149, 223–228 | `PUT /preferences`, `403` student psych, admin summary |
| `apps/api/src/pet/pet.service.ts` | 4,705 | 344–376, 514–555, 2,404–2,453, 4,288–4,705 | Consent erasure, empirical hydration, server segments |
| `apps/api/src/pet/pet-training.ts` | 2,739 | 15–213, 353–1,019 | `computeEmpiricalPsychology`, 8 traits, 6 server personas |
| `apps/api/prisma/schema.prisma` | 3,217 | 2,553–2,564, 3,183–3,203 | `PetPreference`, `UserPsychologyProfile` |

---

## 2. Dual Disconnected Psychology Architectures (`PET-003`)

Testwise contains **two independent, non-synchronized psychology engines** running separately on server and device:

| Dimension | Server Engine (`pet-training.ts` + `pet.service.ts`) | Mobile Engine (`psychologyProfiler.ts` + `tracker.ts`) |
|---|---|---|
| **Storage** | Postgres `UserPsychologyProfile` (`schema.prisma:3183-3203`) | Device local storage `pet:psychology:${userId}` & `pet_${userId}` (`psychologyProfiler.ts:710`) |
| **Student HTTP API** | `GET /v1/pet/psychology` & `PUT /v1/pet/psychology` return **`403 ForbiddenException`** (`pet.controller.ts:140-148`, `PET-002`) | Client explicitly never calls `/v1/pet/psychology`; operates strictly locally |
| **8 Traits** | `openness`, `conscientiousness`, `extraversion`, `agreeableness`, `neuroticism`, `competitiveness`, `lossAversion`, `instantGratification` | Identical 8 trait keys (`TRAIT_NAMES`), neutral `0.5` fallback if consent revoked (`neuroticism: 0.3`) |
| **Personas** | **6 server personas** (`inferPersonaFromTraits`, `pet-training.ts:205-212`): `'competitor'`, `'scholar'`, `'socializer'`, `'cautious_value_seeker'`, `'achiever'`, `'explorer'` | **5 client personas** (`classifyPersona`, `tracker.ts:176-244`): `'newcomer'`, `'competitor'`, `'scholar'`, `'earner'`, `'ready_to_topup'` |
| **Inputs** | Telemetry (`UserRouteStat`, `UserTelemetryEvent`), `Attempt`, `Duel`, `Registration`, `Order`, `PetEvent`, `ReferralCommission` | Local route dwell/history (`tracker.ts`), local `PetBehaviorProfile`, current `PetContextDto` (`computeBehavioralFeatures` -> `inferTraits`) |
| **Visibility in `getContext()`** | Server strips internal trait scores & `banditArms` (`pet.spec.ts:1990-1992`); uses traits internally for `rankServerRecommendations()` and `evaluateBehaviorRules()` | Client `decisionEngine.ts` and `revenueOptimizer.ts` consume client-computed `UserPsychologyProfile` propensity locally |
| **Admin Inspection** | Exposed in aggregate ONLY via `GET /v1/admin/pet/psychology-summary` (profiles count, segment counts, persona counts, trait means) | Not synced back to admin |

### Auto-Hydration & Staleness (`pet.service.ts:2404-2422`)
Whenever `GET /v1/pet/context` runs in non-`readOnly` mode, `personalizationConsent` is `true`, and `UserPsychologyProfile` is missing or `> 6 hours` stale (`PSYCHOLOGY_STALE_MS`), `PetService` automatically calls `hydrateUserPsychology(userId)` (`pet.service.ts:4316-4569`) to recompute traits empirically from Postgres logs and persist the updated row.

---

## 3. Canonical 17 Audience Segments & Unconsumed Custom Definitions

Both `segments.ts:13-116` (client) and `deriveServerSegments()` (`pet.service.ts:344-376`) classify users across **`17` `PET_AUDIENCE_SEGMENTS`** (`packages/shared/src/pet.ts:34-53`):
`newly_registered` (account age <= 3d), `beginner_needs_guidance` (< 2 tests), `returning`, `experienced` (>= 5 tests or level >= 4), `active_free_learner` (>= 2 tests & 0 paid orders), `unfinished_activity`, `exam_specific`, `premium_interested`, `first_time_customer`, `existing_customer`, `topup_explorer`, `referral_participant`, `eligible_rewarded_ad` (always false server-side due to `PET-006`), `pending_support`, `event_interested`, `inactive` (>= 4 days), `promotions_opted_out`.

- **Admin Configuration Gap (`PET-005`):** Pet Studio allows creating/editing custom ML segments inside `psychologyProfiling.segmentDefinitions` (`PetStudioPanels.tsx:3796-3893`), but **zero code in `apps/api/src/` or `apps/mobile/src/` reads `psychologyProfiling.segmentDefinitions`** (`CONFIGURED_BUT_NOT_CONSUMED`).

---

## 4. Privacy Controls & Consent Architecture

- **User Switches (`PetPreference`, `schema.prisma:2553-2564`):**
  - `promotionsDisabled`: stops commercial nudges (`authorized = false`).
  - `personalizationConsent`: disabling via `PUT /v1/pet/preferences` triggers **`PetService.savePreferences()` (`pet.service.ts:514-555`) to delete the user's `UserPsychologyProfile` row (`deleteMany`)** and clears `PetState.topicInterests` / `abandonedFlows`; client falls back to `neutralTraits()`.
  - `telemetryConsent`: disabling halts `POST /v1/telemetry/events` ingestion (`TelemetryService.ingestBatch` returns `{ accepted: 0, skipped: 'telemetry_opt_out' }`, `telemetry.service.ts:164-166`) and pauses `collectiveLearning.ts` batch flushes.
- **Privacy Posture Note (`PET-012`):** `PET_DEFAULT_PREFERENCES` (`packages/shared/src/pet.ts:1184-1192`) initializes **`personalizationConsent: true` and `telemetryConsent: true` (opt-out rather than opt-in)**. Server and client still infer psychological traits (`neuroticism`, `lossAversion`, `instantGratification`) whenever personalization is not explicitly opted out, though raw trait names are blocked from `PetContextDto` (`pet.spec.ts:1990`).

---

## 5. Verification Status & Related Documents

- **Verified:** `pet.spec.ts` explicitly asserts consent deletion on `personalizationConsent: false`, empirical trait/persona hydration, `403` enforcement on `/v1/pet/psychology`, and secret trait exclusion from `getContext()`.
- **Related Docs:** [COMMERCIAL-POLICIES.md](./COMMERCIAL-POLICIES.md) | [COLLECTIVE-LEARNING.md](./COLLECTIVE-LEARNING.md) | [DECISION-ENGINE.md](./DECISION-ENGINE.md) | [EXPERIMENTS-AND-CAMPAIGNS.md](./EXPERIMENTS-AND-CAMPAIGNS.md)
