# Pet Experiments, Targeted Campaigns & Revenue Optimization

- **Title:** Cohort Holdouts, Sticky `ABExperiment` Assignments, Standard & Revenue Campaigns, Templates & Bandit Exploration
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `PARTIALLY_IMPLEMENTED` (Server sticky experiment assignment, `PetCampaign` + `RevenueCampaign` evaluation & `petCohort` holdout are `IMPLEMENTED_AND_TEST_VERIFIED`; `ABExperiment.variants[].config` overrides & per-experiment telemetry are `CONFIGURED_BUT_NOT_CONSUMED` / disconnected `PET-004`, `PET-010`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Examines both experimentation mechanisms (top-level `experiment` `-ab` cohort holdout + `ABExperiment` multi-variant schema) and both campaign systems (`campaigns: PetCampaign[]` + `revenueCampaigns: RevenueCampaign[]` backed by `messageTemplates: MessageTemplate[]`), tracing client vs. server execution paths.

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Purpose |
|---|---:|---|---|
| `packages/shared/src/pet.ts` | 2,610 | 583–803, 979–1,017, 1,746–1,751 | Campaign, Template, `ABExperiment`, `RevenueOptimization` schemas, `petCohort` |
| `apps/api/src/app-config/app-config.service.ts` | 311 | 17–34 | Redaction of `campaigns`, `revenueCampaigns`, `experiments`, `messageTemplates`, `revenueOptimization` |
| `apps/api/src/pet/pet.service.ts` | 4,705 | 2,365–2,402, 2,525–2,615, 3,485–3,786 | Sticky `PetExperimentAssignment`, campaign assembly, analytics aggregation |
| `apps/api/src/pet/pet-training.ts` | 2,739 | 2,095–2,199 | `evaluateRevenueCampaigns` server evaluator |
| `apps/mobile/src/pet/revenueOptimizer.ts` | 1,263 | 1–1,263 | Client revenue actions, baseline fallback, trigger evaluation, ε-greedy exploration |
| `apps/mobile/src/pet/PetProvider.tsx` | 4,157 | 608–665, 1,034–1,120 | Redacted inputs passed to `selectRevenueActions` |
| `apps/admin/src/pages/PetStudio.tsx` | 3,405 | 1,962–2,365 | Standard Campaigns UI, `experiment` field |
| `apps/admin/src/components/PetStudioPanels.tsx` | 3,897 | 442–2,264 | `MessageTemplatesPanel`, `RevenueCampaignsPanel`, `ExperimentsPanel` |

---

## 2. Two Experimentation Systems

### A. Global Companion Holdout (`settings.experiment` + `petCohort`)
- `petCohort(userId, experiment)` (`packages/shared/src/pet.ts:1746-1751`) computes a deterministic FNV-style 0–99 hash bucket:
  - When `experiment` includes `'-ab'`, buckets `< 15` (15%) receive **`'control'`** (`authorized = false`, `reason = 'experiment_holdout_control'` in `pet.service.ts:2525-2528`), suppressing promotions.
  - Otherwise (**including the default `experiment: 'companion-v1'`**), **100% of users** are assigned `'treatment'`!
- All `PetEvent` rows record `experiment = petCfg.experiment`, powering `PetService.getAnalytics().experiments`.

### B. Multi-Variant `ABExperiment` (`PetExperimentAssignment`, `PET-004`)
- **Schema (`abExperimentSchema`, `pet.ts:763-803`):** Supports `status` (`DRAFT | RUNNING | PAUSED | COMPLETED | ARCHIVED`), `trafficAllocation` (`0..1`), `variants[]` (`id`, `name`, `weight`, freeform `config` JSON), `targetSegments`, `targetRoutes`, `primaryMetric`, `secondaryMetrics`, `statisticalTest` (`bayesian | z_test | chi_square`), `confidenceLevel`, `minimumDetectableEffect`.
- **What Actually Runs on Server (`pet.service.ts:2365-2401`):**
  - Iterates `petCfg.experiments` where `status === 'RUNNING'` matching `targetSegments` and `targetRoutes`.
  - Reads existing sticky `PetExperimentAssignment` (`experimentId_userId`) or deterministically samples `petCohort(userId, '${exp.id}:traffic')` & `${exp.id}:variant`, persisting the chosen `variantId` to `PetExperimentAssignment`.
  - Returns `assignedVariants: Record<string, string>` inside `PetContextDto.promotionAuth`.
- **What Does NOT Run (`CONFIGURED_BUT_NOT_CONSUMED`):**
  1. **`variant.config` JSON overrides** edited in `VariantConfigJsonField` (`PetStudioPanels.tsx:1688-1773`) are **never applied** on the server to `PetContextDto.runtimeSettings` and are **stripped** from `pet.published` by `AppConfigService.getPublic()` (`app-config.service.ts:20`), so the mobile client never receives them (`PetProvider.tsx:1041` passes `curSettings.experiments || []` = `[]`).
  2. Statistical Bayesian / Z-test / Chi-square significance calculators exist in schema/UI metadata only; backend `getAnalytics()` computes simple counts/margins without running hypothesis tests, and groups `experiments[]` by `petCfg.experiment` (`'companion-v1'`) rather than `PetExperimentAssignment.experimentId`.

---

## 3. Two Campaign Engines & Redaction Dynamics

### A. Standard `PetCampaign` (`campaigns[]`, `pet.ts:595-630`)
- Configured in Pet Studio *Campaigns* tab (presets: Top-Up, Referral, Series, Custom; `PetStudio.tsx:1250-1384`).
- Evaluated strictly **server-side** in `PetService.getContext()` (`pet.service.ts:2530-2578`) for status `ACTIVE`, schedule `[startsAt, endsAt]`, `[minBalanceCoins, maxBalanceCoins]`, segments, routes, dismissals, daily/session/cooldown caps, minor & feature gates (excluding `SHOW_REWARDED_AD`), and deterministic A/B weight (`variantAWeight`).

### B. `RevenueCampaign` + `MessageTemplate` (`revenueCampaigns[]` + `messageTemplates[]`, `PET-004`)
- **Server-Side Evaluation (`IMPLEMENTED_AND_TEST_VERIFIED`):** `evaluateRevenueCampaigns()` (`pet-training.ts:2095-2199`, invoked at `pet.service.ts:2581-2603`) checks `RevenueCampaign` triggers, conditions, segments, routes, gates, and template variants, merges winners with `standardCampaigns` (deduped, top 6 by priority), and delivers them to mobile inside `ctx.promotionAuth.campaigns`.
- **Client-Side Evaluator (`revenueOptimizer.ts`):** `PetProvider.tsx:1035-1055` calls `selectRevenueActions({ activeCampaigns: curSettings.revenueCampaigns || [], ... })`. Because `AppConfigService.getPublic()` redacts `revenueCampaigns`, `messageTemplates`, `experiments`, and `revenueOptimization` from `pet.published`, **`curSettings.revenueCampaigns` and `curSettings.messageTemplates` are always `[]` on mobile devices**.
  - As a result, `getEligibleCampaigns()` in `revenueOptimizer.ts:338` yields `[]` on-device, and `selectRevenueActions()` falls back to hardcoded **`generateBaselineActions()` (`revenueOptimizer.ts:922-1063`)** whenever `revenueEnabled` is true (using `ε = 0.1` exploration from `applyBanditExploration()` at `L1246`), while server-evaluated `RevenueCampaign`s arrive separately via `ctx.promotionAuth.campaigns` (`deriveContextEvents`).
  - Note also client local time discrepancy: `PetProvider.tsx:1049-1054` constructs `timeContext` using device-local `nowDate.getHours()`, unlike server & `decisionEngine.ts` which normalize to IST.

---

## 4. Known Gaps & Discrepancies

- **`PET-004`:** `ABExperiment.variants[].config`, `experiments[]`, `revenueCampaigns[]`, and `messageTemplates[]` are stripped from `pet.published`; mobile `revenueOptimizer.ts` only runs baseline hardcoded actions while server delivers merged `promotionAuth.campaigns`.
- **`PET-005`:** `RevenueCampaignsPanel` (`PetStudioPanels.tsx:1032-1174`) exposes `revenueOptimization.{enabled, topup, contests, duels}`, omitting UI controls for `revenueOptimization.series` and `revenueOptimization.referrals`. Static metric fields on `MessageVariant`, `RevenueCampaign`, and `BehaviorRule` (`impressions`, `clicks`, `conversions`, `revenue`) remain `0` defaults in config JSON; live metrics live in `PetAnalytics`.
- **`PET-010`:** When `PetDelivery` rows exist in DB, `getAnalytics().experiments` reports `0` paid orders / `₹0` gross & net margin because `expFinancials` is only updated inside the `else` (`deliveriesRows.length === 0`) branch (`pet.service.ts:3601-3680`).

---

## 5. Related Documents

- [COMMERCIAL-POLICIES.md](./COMMERCIAL-POLICIES.md) | [ATTRIBUTION-AND-ANALYTICS.md](./ATTRIBUTION-AND-ANALYTICS.md) | [ADMIN-CONFIGURATION-CONNECTIONS.md](./ADMIN-CONFIGURATION-CONNECTIONS.md) | [../admin/PET-STUDIO.md](../admin/PET-STUDIO.md)
