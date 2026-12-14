# Admin Configuration-to-Runtime Wiring Matrix (Pet Config)

- **Title:** Tracing `pet.draft` & `pet.published` Across Pet Studio, Settings, `AppConfigService` Redaction, `PetService` & `PetProvider`
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `PARTIALLY_IMPLEMENTED` (`runtimeSettings` + kill-switches + server campaigns live-synced; `ABExperiment.variants[].config`, `customExpression`, `segmentDefinitions`, `onDeviceInference`, `federatedLearning`, `revenueOptimization.{series,referrals}` `CONFIGURED_BUT_NOT_CONSUMED` `PET-004`, `PET-005`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Maps every configuration section authored in Pet Growth Studio (`apps/admin/src/pages/PetStudio.tsx`, `PetStudioPanels.tsx`) and gated out of generic Settings (`apps/admin/src/pages/Settings.tsx:225`) through `AppConfig` persistence (`pet.draft` / `pet.published`), `AppConfigService.getPublic()`, `PetService`, and mobile `PetProvider.tsx` to expose exact live vs. unconsumed behavior.

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Role |
|---|---:|---|---|
| `packages/shared/src/pet.ts` | 2,610 | 1,018–1,170, 2,498–2,610 | `petConfigSchema` & `PET_DEFAULT_CONFIG` |
| `apps/admin/src/pages/Settings.tsx` | 754 | 225, 362–408 | `PET_MANAGED_KEYS` lock -> `/pet-studio` link |
| `apps/admin/src/pages/PetStudio.tsx` | 3,405 | 392–454, 921–1,036, 1,388–1,521 | Draft/publish saves, version history, kill switches |
| `apps/admin/src/components/PetStudioPanels.tsx` | 3,897 | 442–3,897 | Templates, Revenue, Experiments, Behavior Rules, ML panels |
| `apps/api/src/app-config/app-config.service.ts` | 311 | 1–60, 150–195 | Redis/local TTL cache (`30s` / `2s`) & `redactPublic` |
| `apps/api/src/pet/pet.service.ts` | 4,705 | 168–230, 811–885, 2,365–2,620 | `setKillSwitch`, `buildRuntimeSettings`, `getContext` |
| `apps/mobile/src/pet/PetProvider.tsx` | 4,157 | 608–665, 1,034–1,085 | Runtime settings merge over redacted public config |

---

## 2. Config Lifecycle: Draft -> Published -> Redacted Public -> Context Re-hydration

1. **Settings Page Handoff (`Settings.tsx:225, 362-408`):** Generic Settings marks `'pet.draft'` and `'pet.published'` in `PET_MANAGED_KEYS`, disabling inline JSON edits and routing admins to `/pet-studio`.
2. **Draft & Publish Concurrency (`PetStudio.tsx:950-1,036`):**
   - *"Save draft"* validates locally (`validatePetDraft`), then sends `PUT /v1/admin/config/pet.draft` with optimistic locking (`expectedVersion`, `409 Conflict` prompt). **Draft changes affect ONLY `AdminPetController.simulate` (`useDraft: true`), never students.**
   - *"Publish Live"* writes `pet.draft` then `PUT /v1/admin/config/pet.published`.
   - *"Emergency Disable/Re-enable"* (`POST /v1/admin/pet/kill-switch`) directly mutates `pet.published.enabled` or `pet.published.promotionsEnabled` with mandatory `>= 5` char audit reason logged to `AuditEvent` (`pet.service.ts:811-840`), without touching `pet.draft`.
3. **Propagation Delay:** `AppConfigService` caches configs in-process for `2s` (`LOCAL_TTL_MS`) and Redis for `30s` (`CACHE_SECONDS`). Mobile learns updates on next `GET /v1/app/config` or `GET /v1/pet/context` (`PetProvider.tsx:608-664`).

---

## 3. Section-by-Section Admin-to-Runtime Connection Matrix

| `PetConfig` Section | Transport Path to Runtime | Actual Consumer | Effective Status & Notes |
|---|---|---|---|
| **`enabled`, `promotionsEnabled`** | `getPublic()` + `runtimeSettings` + `companionEnabled` | `PetService.getContext()` & `PetProvider.tsx` | **`IMPLEMENTED_AND_TEST_VERIFIED`** — Immediate kill-switch override. |
| **Behavior scalars (`speed`, `greetingHours`, `greetingDelayMs`, `cooldownSeconds`, `maxAppearances`, `maxUnsolicitedPerSession`, `minSecondsBetweenUnsolicited`, `maxPromotionsPerDay`, `maxPromotionsPerSession`, `quietAfterDismissals`, `idleSeconds`, `idlePeekSeconds`, `peekProbability`, `dock`, `rolloutPercent`, `peekZones`, `safeZones`) & feature toggles** | `getPublic()` + `runtimeSettings` | `PetProvider.tsx:617-660`, `PetService.recordDelivery()`, `PetService.getContext()` | **`IMPLEMENTED_AND_TEST_VERIFIED`** — Note: `experiment` ID is read server-side by `PetService` (`pet.service.ts:3079`) and NOT overridden inside `runtimeSettings` (client reads `getPublic().experiment`). |
| **`assetConfig` (`scaleMobile`, `scaleDesktop`, `preferredReducedMotionPose`, `disabledAnimations`)** | `getPublic()` + `runtimeSettings` | `PetProvider.tsx:164-175, 647`, `PetAnimation.tsx` | **`IMPLEMENTED_SOURCE_VERIFIED`** — Disabling any pose cleanly falls back to `Idle_and_Blinking`. |
| **`arbitration` (IST quiet hours, `silenceThreshold`, `maxWeeklyPromotions`, `mutualExclusionWindowSeconds`, 8 `recommendationWeights`)** | Stripped by `getPublic()`; restored via **`runtimeSettings.arbitration`** | `decisionEngine.ts`, `pet-training.ts:rankServerRecommendations` | **`IMPLEMENTED_AND_TEST_VERIFIED`** — Client bug: `decisionEngine.ts:381-391` conflates `usedToday` into `weeklyUsed` (`PET-010`). |
| **`tutorials[]`, `knowledge[]`, `eventRules[]`, `customStrings`** | Unredacted inside `getPublic()['pet.published']` | `PetProvider.tsx`, `intelligence.ts` | **`IMPLEMENTED_AND_TEST_VERIFIED`** — Changes apply cleanly on next config fetch. |
| **`campaigns[]` (Standard `PetCampaign`)** | Stripped by `getPublic()`; evaluated **server-side** | `PetService.getContext()` -> `promotionAuth.campaigns` | **`IMPLEMENTED_AND_TEST_VERIFIED`** — Delivered as pre-authorized top-6 `PetCampaignSummary[]`. |
| **`revenueCampaigns[]` + `messageTemplates[]`** | Stripped by `getPublic()`; **NOT** sent in `runtimeSettings` | Server: `evaluateRevenueCampaigns()` -> `promotionAuth.campaigns`; Client: receives `[]`, falls back to `generateBaselineActions()` (`revenueOptimizer.ts`) | **`PARTIALLY_IMPLEMENTED` (`PET-004`)** — Works via server `promotionAuth.campaigns`, while client `revenueOptimizer` ignores Admin campaigns/templates. Note `Studio` *"Run Simulation"* ignores `revenueCampaigns` (`pet.service.ts:3883`)! |
| **`revenueOptimization` (topup, contests, duels, series, referrals)** | Stripped by `getPublic()`; only `.enabled` flag restored via `runtimeSettings.revenueEnabled` | Client `revenueOptimizer.ts` reads default params (`.enabled` toggled by `rt.revenueEnabled`) | **`PARTIALLY_IMPLEMENTED` (`PET-004`, `PET-005`)** — Admin edits to `minShortfallCoins`, `packRecommendationStrategy`, `winProbabilityThreshold`, `ratingBandWidth` are **stripped** by `getPublic()` and NOT synced in `runtimeSettings`! `.series` & `.referrals` also lack Studio UI (`PetStudioPanels.tsx:1032-1174`). |
| **`experiments[]` (`ABExperiment`)** | Stripped by `getPublic()`; NOT in `runtimeSettings` | Server assigns `PetExperimentAssignment` (`assignedVariants`) | **`PARTIALLY_IMPLEMENTED` (`PET-004`)** — Sticky assignment works, but **`variants[].config` JSON overrides are never executed** on server or client, and Studio `simulate()` ignores `experiments`. |
| **`behaviorRules[]`** | Stripped by `getPublic()`; NOT in `runtimeSettings` | Server `evaluateBehaviorRules()` (`matchedRuleIds`, `suppressedByRule`) + `rankServerRecommendations` | **`PARTIALLY_IMPLEMENTED` (`PET-004`, `PET-005`)** — Server checks route/segments/IST hours/day/urgencySignals/traits/`suppress_pet`; ignores `customExpression`, `motivationLevel`, `frustrationLevel`, `confidenceLevel`, `recentActions`, `update_trait`, `schedule_followup`. |
| **`psychologyProfiling.enabled`, `.updateIntervalHours`, `.traits`** | Stripped by `getPublic()`; `psychologyEnabled` in `runtimeSettings` | `PetService.getContext()` / `hydrateUserPsychology()` | **`IMPLEMENTED_AND_TEST_VERIFIED`** — `traits` filter & `updateIntervalHours` are largely superseded by fixed `PSYCHOLOGY_STALE_MS` (6h) + full 8-trait DB model (`pet-training.ts`). |
| **`psychologyProfiling.segmentDefinitions[]`** | Stripped by `getPublic()`; no reader anywhere | **None** | **`CONFIGURED_BUT_NOT_CONSUMED` (`PET-005`)** |
| **`collectiveLearning.enabled`, `.retrainIntervalHours`, `.minSamplesForUpdate`, `.explorationRate`** | Stripped by `getPublic()`; `collectiveEnabled` in `runtimeSettings` | `PetService.maybeRunScheduledRetrain()`, `retrainCollectiveModel()` | **`IMPLEMENTED_AND_TEST_VERIFIED`** (subject to multi-replica `PET-007` note). |
| **`collectiveLearning.featureFlags.{onDeviceInference, federatedLearning, realTimePersonalization}`** | Stripped by `getPublic()`; no reader anywhere | **None** | **`CONFIGURED_BUT_NOT_CONSUMED` (`PET-005`)** |

---

## 4. Related Documents

- [PET-ARCHITECTURE.md](./PET-ARCHITECTURE.md) | [EXPERIMENTS-AND-CAMPAIGNS.md](./EXPERIMENTS-AND-CAMPAIGNS.md) | [../admin/PET-STUDIO.md](../admin/PET-STUDIO.md)
