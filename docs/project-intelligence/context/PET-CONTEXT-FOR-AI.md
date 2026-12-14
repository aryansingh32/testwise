# Pet Companion (Twi), Personalization & Generative AI Context

- **Dual Systems Warning:**
  1. **Twi Pet Companion** (`apps/mobile/src/pet/*`, `apps/api/src/pet/*`, `packages/shared/src/pet*.ts`, `apps/admin/src/pages/PetStudio*.tsx`): **100% deterministic rules, state machines, psychometric/bandit heuristics, and templates — ZERO LLM calls.**
  2. **Coarena Generative AI** (`apps/api/src/ai/*`): OpenAI-compatible HTTP client (`gemini-3-8-flash` default) used by Admin Question Bank Enrichment (`IMPLEMENTED_AND_TEST_VERIFIED`) and Student AI tutor routes (`BACKEND_ONLY`, `PET-011`).
- **Deep Docs:** [PET-OVERVIEW.md](../pet/PET-OVERVIEW.md) · [PET-ARCHITECTURE.md](../pet/PET-ARCHITECTURE.md) · [DECISION-ENGINE.md](../pet/DECISION-ENGINE.md) · [COMMERCIAL-POLICIES.md](../pet/COMMERCIAL-POLICIES.md) · [ADMIN-CONFIGURATION-CONNECTIONS.md](../pet/ADMIN-CONFIGURATION-CONNECTIONS.md) · [AI-INTEGRATIONS.md](../pet/AI-INTEGRATIONS.md)

---

## 1. Critical Pet Bugs & Server-Client Split (`PET-001..012`)

1. **Broken `/practice` Deep Links (`PET-001`):** `PetService.getContext()` (`apps/api/src/pet/pet.service.ts:2731-2831`) emits `/practice?mode={REVISION,ADAPTIVE,MISTAKE}` and `/practice?sessionId=...` hints plus missing `practice.*` anchors, causing `PetProvider.tsx` navigation to land on `+not-found.tsx` (`apps/mobile` has no `/practice` route).
2. **`403 Forbidden` Student Intelligence Routes (`PET-002`, `API-010`):** `GET /v1/pet/collective-model`, `GET /v1/pet/psychology`, and `PUT /v1/pet/psychology` unconditionally throw `403` in `PetController`. Client `collectiveLearning.ts` and `psychologyProfiler.ts` run isolated on local storage.
3. **`AppConfigService.getPublic()` Redaction Trap (`PET-004`, `PET-005`):**
   - `SERVER_ONLY['pet.published']` strips `9` keys: `campaigns`, `revenueCampaigns`, `experiments`, `behaviorRules`, `psychologyProfiling`, `collectiveLearning`, `revenueOptimization`, `messageTemplates`, `arbitration`.
   - `PetService.getContext()` re-hydrates `runtimeSettings` (`arbitration` + scalar toggles) and up to 6 evaluated `promotionAuth.campaigns` + 7 `intelligenceHints.recommendations`.
   - **What remains inert (`CONFIGURED_BUT_NOT_CONSUMED` / `PARTIALLY_IMPLEMENTED`):** `ABExperiment.variants[].config` overrides, `behaviorRules[].condition.customExpression` / mood fields / `update_trait` / `schedule_followup`, `psychologyProfiling.segmentDefinitions`, `collectiveLearning.featureFlags.{onDeviceInference, federatedLearning, realTimePersonalization}`, and Studio `simulate()` ignores `experiments` & `revenueCampaigns`.
4. **Hard-Disabled Rewarded Ads (`PET-006`):** `pet.service.ts:2551, 3058` hardcodes `rewardedAds.available: false` and strips `SHOW_REWARDED_AD`.
5. **Analytics & Cap Logic Defects (`PET-010`, `PET-007`):**
   - `PetService.getAnalytics()` zeros `expFinancials` whenever deliveries exist.
   - Client `decisionEngine.ts:381-391` conflates `usedToday` into `weeklyUsed`.
   - `(tabs)/store.tsx:226-228` passes `pageKey: 'practice'` instead of `'store'`.
   - `PET_PAGE_REGISTRY` contains **40** entries (`PetStudio` UI claims `"44-route registry"`) across **258** static anchors (`PET_ANCHOR_CATALOG`).
   - `PetService` `onModuleInit` starts the 1h collective retrain timer across `api1`, `api2`, and `worker` with **no Redis distributed lock** (`API-003`, `PET-007`).
6. **Student Visual Collision (`UX-002` / `A11Y-001`):** Floating sprite/bubble overlaps `/home` greeting subtitle (`320–1440px`) and `/wallet` Tier C / `"Referral Hub"` CTA (`390px`).
7. **Consent & Ethical Posture (`PET-012`):** `personalizationConsent` and `telemetryConsent` default to `true` (`opt-out` rather than `opt-in`); internal psychometric ranking computes `lossAversion`, `instantGratification`, and `neuroticism`; `-ab` suffix is required in `experiment` ID to activate a 15% control holdout (`'companion-v1'` is 100% treatment).

---

## 2. Generative AI Boundary (`apps/api/src/ai/`)

- **Admin AI (`IMPLEMENTED_AND_TEST_VERIFIED`, 3 Jest suites):** Batch classify (`classify-batch`), key-independent solution + key-dispute flagging (`solutions-batch`, note `QB-013` bug keeping `publishEligible: true`), math-preserving Hindi translation drafts (`translate-batch` -> `QuestionTranslation` `AI_DRAFT` + human review queue), canonical question linking (`link-relations`), question generation, and proctoring summaries. `0` live DB AI rows exist locally without `COARENA_API_KEY`.
- **Student AI (`BACKEND_ONLY`, `PET-011`, `QB-012`):** `/v1/student/ai/{explain/:id, hint/:id, page-guide}` have `0` mobile callers and `assertQuestionAccess` currently rejects standalone `PracticeSession` questions (`QB-012`).
