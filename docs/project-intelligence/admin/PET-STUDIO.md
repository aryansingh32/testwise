# Admin Panel: Pet Growth Studio (`/pet-studio`)

- **Title:** Complete Pet Growth Studio Architecture, 10 Tabs, Live Simulator, Kill Switches, ML Trainer & Schema Gaps
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (fully functional Admin CRUD, optimistic concurrency, audited kill-switch, trainer & analytics; partial simulator/schema mismatches documented under `PET-004`, `PET-005`, `PET-010`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Documents the `/pet-studio` administrative console (`apps/admin/src/pages/PetStudio.tsx`, `apps/admin/src/components/PetStudioPanels.tsx`), its lockstep handoff from `Settings.tsx` (`PET_MANAGED_KEYS`), its REST integrations (`apps/admin/src/lib/api.ts`), and its cross-link in `BusinessIntelligence.tsx`.

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Purpose |
|---|---:|---|---|
| `apps/admin/src/pages/PetStudio.tsx` | 3,405 | 1–3,405 | Studio shell, 10 tabs, preview, simulator, validator, kill-switch |
| `apps/admin/src/components/PetStudioPanels.tsx` | 3,897 | 1–3,897 | Templates, Revenue Campaigns, A/B Experiments, Behavior Rules, Psychology & ML |
| `apps/admin/src/lib/api.ts` | 650 | 470–650 | Collective ML types & `trainPetCollectiveModel()` helper |
| `apps/admin/src/pages/Settings.tsx` | 754 | 215–270, 330–420 | `PET_MANAGED_KEYS` lock routing admins to `/pet-studio` |
| `apps/admin/src/pages/BusinessIntelligence.tsx` | 762 | 155–230 | BI Experiments tab fetching `/v1/admin/pet/analytics` |

---

## 2. Permissions, Concurrency & Live Safety Controls

- **RBAC (`PetStudio.tsx:785, 1231-1238, 1386`):** Requires `config.read` to view (locks all fieldsets/buttons into read-only banner without `config.write`) and `config.write` to save draft, publish live, restore versions, retrain the ML model, or trigger kill switches.
- **Draft vs. Live Versioning (`PetStudio.tsx:832-857, 950-1,036`):**
  - Hydrates `pet.draft` (falling back to `pet.published` if draft is v0) merged over `PET_DEFAULT_CONFIG`.
  - Validates via `validatePetDraft()` (`L474-524`), jumping focus directly to the failing tab/item via `[data-field-path]` + `focusRequest`.
  - Sends `PUT /v1/admin/config/pet.draft` (or both `pet.draft` + `pet.published` on *"Publish Live"*) with optimistic `expectedVersion`; handles `409 Conflict` with explicit *"Reload latest config"* workflow.
  - Restores older versions via `POST /v1/admin/config/pet.published/restore` without overwriting local `pet.draft`.
- **Emergency Kill Switches (`PetStudio.tsx:1388-1431, 1491-1521, 3289-3368`):** Top safety banner triggers `POST /v1/admin/pet/kill-switch` (`target: 'companion' | 'promotions'`, mandatory audit reason `>= 5` chars) mutating `pet.published` directly with `AuditEvent` logging, bypassing Draft & Publish.

---

## 3. All 10 Pet Studio Tabs & Functional Breakdown

| Tab ID | Tab Label | Key Components & Features | Backend Endpoints Used |
|---|---|---|---|
| `overview` | **Overview** | 6 KPI cards (Live/Draft status, Exposed Users, Attributed Orders, Net Contribution, Opt-Out Rate, Diagnostics/Referral Cost), **Calibrated Animation Preview** (`L526-668`, 10 sequences / 74 frames across Reference 192px / Desktop / Mobile sizes, locally duplicated `RAW_CENTER_X`), Collective ML summary | `/v1/admin/config`, `/v1/admin/pet/analytics`, `/v1/admin/pet/collective-model` |
| `behavior` | **Behavior & Safety** | 10 `BEHAVIOR_TOGGLES`, `name`, `dock`, `experiment` (note `-ab` hint), 14 timing/cap sliders (`speed`, cooldowns, appearances, promos/day, peek probability, rollout %), `peekZones` & `safeZones` pickers, **Arbitration Engine** (IST quiet hours, `silenceThreshold`, `maxWeeklyPromotions`, `mutualExclusionWindowSeconds`, 8 `recommendationWeights`), **Asset & Motion Controls** (`scaleMobile`, `scaleDesktop`, `preferredReducedMotionPose`, `disabledAnimations`) | Config save/publish |
| `campaigns` | **Campaigns** | Standard `PetCampaign` CRUD with Top-Up / Referral / Series / Custom presets (`L1250-1384`), segment/route/balance/cap/schedule controls; **`RevenueCampaignsPanel`** (`PetStudioPanels.tsx:926-1682`) for `revenueOptimization.{enabled, topup, contests, duels}` and `RevenueCampaign` trigger-condition matrices & variant weight overrides | Config save/publish |
| `templates` | **Templates** | **`MessageTemplatesPanel`** (`PetStudioPanels.tsx:442-841`): reusable bilingual `MessageTemplate` CRUD with bandit-weighted `MessageVariant`s, animations, CTA routes & variable tokens | Config save/publish |
| `experiments` | **A/B & Rules** | **`ExperimentsPanel`** (`PetStudioPanels.tsx:1775-2264`): 30d live attribution banner, multi-variant weights + normalization, hypothesis/metric metadata, `VariantConfigJsonField` JSON override editor; **`BehaviorRulesPanel`** (`PetStudioPanels.tsx:2296-2800`): condition builder + action selector | `/v1/admin/pet/analytics` + config |
| `intelligence` | **Psychology & ML** | **`PsychologyAndCollectivePanel`** (`L3097-3897`): ML trainer (`"Train Bot Model Now"` -> `POST /train` fallback `/retrain`), top 12 bandit arms table, IST optimal timing windows, 7-funnel coverage badges & drivers, top converting UI elements, `PsychologyProfiling` toggles + live distributions + custom `segmentDefinitions` CRUD; **`DecisionSimulator`** (`PetStudio.tsx:670-781`); **Application Knowledge Base** (`knowledge[]` CRUD, `AnchorPickerField`) | `/v1/admin/pet/collective-model`, `/collective-model/train`, `/psychology-summary`, `/simulate` |
| `tutorials` | **Tutorials** | **Tutorial Builder** (`L2566-2753`): CRUD over `tutorials[]` (`route`, `AnchorPickerField`, `next` cross-route linking, `trigger`, `completion`, `animation`, `audience`, `priority`, `minXp`, `version` bump, `expiresAt`, `enabled`) | Config save/publish |
| `localization` | **Greetings & Rules** | **Bilingual Quality, Reference & Compliance Validator** (`L1080-1193`: checks missing EN/HI pairs, `{{token}}` mismatches, broken template/campaign references, and **bans `"lifetime"` / `"आजीवन"` / `<` / `>` HTML**); `customStrings` editor; searchable & categorized micro-event `eventRules` editor + *"Add Missing Default Rules"* | Config save/publish |
| `analytics` | **Attribution & Logs** | 5 KPI cards, **Experiment Revenue & Net Margin (72h)** table, **Per-Campaign ROI, Cash Revenue, Coin Spend & Conversion Types** table, **7-Day Funnel Trend**, **Silence Breakdown**, **30d Telemetry Events**, **Tutorial Completion**, **Recent Event Stream (Latest 40)** | `/v1/admin/pet/analytics` |
| `admin` | **Versioning & Safety** | Emergency kill switches, *"Load Published into Draft"*, *"Reset Draft to Safe Defaults"* modal, **Published Configuration History** (`Restore vN`), and **Admin Client Diagnostics** JSON clipboard export | `/v1/admin/config/pet.published/history`, `/restore`, `/kill-switch` |

---

## 4. Confirmed Studio vs. Runtime Discrepancies

1. **Overview & Experiment Tables Show `₹0` When Deliveries Exist (`PET-010`):** Overview's *"Attributed Orders"* and *"Net Contribution"* KPI cards (`PetStudio.tsx:1241-1248, 1559-1569`) sum `analytics.experiments[]` rather than `analytics.campaigns[]`, and `ExperimentsPanel` (`PetStudioPanels.tsx:1865`) searches `analytics.experiments[]` by `exp.id` — but `PetService.getAnalytics()` leaves `expFinancials` empty whenever `PetDelivery` rows exist (`pet.service.ts:3601-3680`) and groups `experiments[]` by `petCfg.experiment` (`'companion-v1'`).
2. **Simulator Blind Spots (`PetStudio.tsx:670-780`, `pet.service.ts:3883-3920`):** `DecisionSimulator` passes `draftConfig` to `POST /v1/admin/pet/simulate`, which evaluates **only** `campaigns[]` and `tutorials[]` — completely ignoring `revenueCampaigns`, `behaviorRules`, and `experiments`!
3. **Unrendered / Unconsumed Studio Schema Fields (`PET-004`, `PET-005`):**
   - `RevenueCampaignsPanel` omits `revenueOptimization.series` and `.referrals` (`PetStudio.tsx:435-436` preserves them, no UI exists).
   - `BehaviorRulesPanel` omits UI editors for `condition.userState.{frustrationLevel, urgencySignals}`, `condition.context.{dayOfWeek, recentActions}`, `condition.customExpression`, and `action.{traitUpdates, parameters, followupDelaySeconds}`.
   - `VariantConfigJsonField` (`experiments[].variants[].config`), `psychologyProfiling.segmentDefinitions`, `collectiveLearning.featureFlags.{onDeviceInference, federatedLearning, realTimePersonalization}`, and `revenueOptimization.{topup, contests, duels}` thresholds are redacted/unused at runtime.
4. **Inaccurate Registry Route Label (`PET-010`):** Simulator hints (`PetStudio.tsx:725`) and `RouteDatalist` (`PetStudioPanels.tsx:346`) state `"44-route registry"` whereas `PET_PAGE_REGISTRY` holds **40** entries.

---

## 5. Related Documents

- [ADMIN-CONFIGURATION-CONNECTIONS.md](../pet/ADMIN-CONFIGURATION-CONNECTIONS.md) | [EXPERIMENTS-AND-CAMPAIGNS.md](../pet/EXPERIMENTS-AND-CAMPAIGNS.md) | [ATTRIBUTION-AND-ANALYTICS.md](../pet/ATTRIBUTION-AND-ANALYTICS.md) | [../admin/ADMIN-OVERVIEW.md](./ADMIN-OVERVIEW.md)
