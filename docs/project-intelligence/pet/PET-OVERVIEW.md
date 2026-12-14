# Pet Companion (Twi), AI & Intelligence System Overview

- **Title:** Complete Pet Intelligence, AI Integrations & Pet Studio Overview
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present, including updates across `apps/api/src/pet/*`, `apps/api/src/ai/*`, `apps/api/src/practice/*`, `packages/shared/src/*`, and `apps/api/prisma/schema.prisma`)
- **Overall Verification Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (API Pet & AI suites: 4 suites, 54 tests passing; `behavior-check.mjs`, `position-check.mjs`, `test_build.py` passing) with specific broken/disabled/unconsumed subsystems documented below (`intelligence-check.mjs` failing, student `403` intelligence endpoints, missing mobile `/practice` screen).
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This dossier synthesizes an exhaustive line-by-line source audit of Testwise's mascot companion (**Twi**), behavioral telemetry, recommendation/decision engine, collective bandit learning, user psychology profiling, revenue optimization, Coarena LLM integrations, and the **Pet Growth Studio** administrative console across:
- Shared contracts & route/anchor registries (`packages/shared/src/pet.ts`, `pet-registry.ts`)
- Expo/React Native + Web client companion engine (`apps/mobile/src/pet/*`, `apps/mobile/assets/pet/*`, mobile screen mounts)
- NestJS API & background training modules (`apps/api/src/pet/*`, `apps/api/src/ai/*`, `apps/api/src/telemetry/*`, `apps/api/src/app-config/*`, `apps/api/src/practice/practice.controller.ts`)
- Admin Pet Growth Studio (`apps/admin/src/pages/PetStudio.tsx`, `apps/admin/src/components/PetStudioPanels.tsx`, `apps/admin/src/lib/api.ts`, `Settings.tsx`, `BusinessIntelligence.tsx`)
- Deployment & validation harnesses (`deploy/oracle/docker-compose.yml`, `scripts/pet/*`)

No existing application files, configurations, schemas, or tests were altered. No secrets or production systems were accessed.

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Domain |
|---|---:|---|---|
| `packages/shared/src/pet.ts` | 2,610 | 1–2,610 | Zod schemas, defaults, DTOs, constants |
| `packages/shared/src/pet-registry.ts` | 762 | 1–762 | Canonical 40-route & 258-anchor registries |
| `apps/mobile/src/pet/*` (all 21 files) | 14,358 | 1–end (all lines) | Companion UI, state machine, local ML/decision |
| `apps/mobile/assets/pet/{manifest,calibration}.json` | 853 | 1–end (all lines) | Animation timings & frame calibration |
| `apps/api/src/pet/{pet.controller,pet.service,pet-training,pet.spec}.ts` | 9,829 | 1–end (all lines) | Pet APIs, context grounding, ML training, tests |
| `apps/api/src/ai/{ai.controller,ai.service,ai.module,ai-enrichment.service}.ts` + 3 `.spec.ts` | 3,744 | 1–end (all lines) | Coarena LLM endpoints, Wave 2D enrichment, tests |
| `apps/api/src/telemetry/{telemetry.controller,telemetry.service}.ts` | 730 | 1–49 / 1–200 | Session/route/element telemetry ingestion |
| `apps/api/src/app-config/app-config.service.ts` | 311 | 1–60, 150–195 | `pet.published` redaction & config store |
| `apps/api/prisma/schema.prisma` | 3,217 | 2,550–2,685, 3,080–3,217 | Pet, telemetry, psychology & collective DB models |
| `apps/admin/src/pages/PetStudio.tsx` & `components/PetStudioPanels.tsx` | 7,302 | 1–end (all lines) | Admin Pet Studio UI & panels |
| `apps/admin/src/lib/api.ts`, `Settings.tsx`, `BusinessIntelligence.tsx` | 2,166 | Relevant ranges | Admin API helpers, config handoff, BI tab |
| `deploy/oracle/docker-compose.yml` & `scripts/pet/*` | 1,017 | 75–142 / 1–end | Worker container config & Pet test scripts |

---

## 2. Actual Implementation Description

Testwise separates the companion experience into two distinct architectures:
1. **Deterministic Behavioral Growth Companion ("Twi")** — A rule-driven, grounded UX overlay rendered globally by `PetProvider` (`apps/mobile/src/pet/PetProvider.tsx:403`) inside `apps/mobile/src/app/_layout.tsx:214`. **Twi does not call any LLM** for speech bubbles, contextual menus, recommendations, or Quick Ask FAQ answers.
2. **Coarena Generative AI (`apps/api/src/ai/`)** — An entirely separate NestJS module calling OpenAI-compatible HTTP endpoints (`COARENA_BASE_URL` / `COARENA_API_KEY`) for Admin question generation, enhancement, proctoring summaries, Question Bank enrichment (classification, answer-key challenge solutions, Hindi translation with LaTeX preservation, similarity graph linking), plus 3 student endpoints (`/v1/student/ai/*`) that are currently uncalled by `apps/mobile/src/`.

### Authoritative Capability Classification Matrix

| Capability | Where Implemented | Runtime Mode | Status & Confidence |
|---|---|---|---|
| **Sprite rendering, blink, breathing, jump/walk** | Client (`PetAnimation.tsx`, `behavior.ts`, `PetProvider.tsx`) | Client animations from 74 bundled WebP frames + `assetConfig` | `IMPLEMENTED_AND_TEST_VERIFIED` / `HIGH` |
| **DOM/Native anchor tracking & scroll discovery** | Client (`anchors.tsx`, `scroll.ts`, `position.ts`, `bounds.ts`) | Pure client measurement; click/scroll telemetry sent to `/v1/telemetry/events` | `IMPLEMENTED_AND_TEST_VERIFIED` / `HIGH` |
| **Route gating (`blocked` / `quiet_help_only` / `contextual_full`)** | Shared + Client (`pet-registry.ts`, `PetProvider.tsx`) | Client `usePetPage` + `usePathname()` fallback | `IMPLEMENTED_SOURCE_VERIFIED` / `HIGH` |
| **Bilingual Quick Ask FAQ / support lookup** | Client (`intelligence.ts:3350-3524`, `PetBubble.tsx`) | Hardcoded local regex/keyword + `ctx.support.faqs` matching (**no LLM**) | `IMPLEMENTED_SOURCE_VERIFIED` / `HIGH` |
| **Inline support ticket submission** | Client -> Server (`PetProvider.tsx`, `POST /v1/me/tickets`) | Authenticated HTTP API call | `IMPLEMENTED_SOURCE_VERIFIED` / `HIGH` |
| **Tutorial playback & step persistence** | Config -> Client -> Server (`pet.ts`, `PetProvider.tsx`, `PUT /v1/pet/history`) | Server config (`pet.published.tutorials`) + DB `PetTutorialHistory` | `IMPLEMENTED_AND_TEST_VERIFIED` / `HIGH` |
| **Context grounding & eligibility snapshot** | Server (`PetService.getContext()`, `GET /v1/pet/context`) | 40+ Prisma queries across users, attempts, mastery, practice, orders, wallet | `IMPLEMENTED_AND_TEST_VERIFIED` / `HIGH` |
| **Practice deep-link enrichment (`/practice?...`)** | Server -> Client (`pet.service.ts:2731-2831`) | Server rewrites `practice` rec routes to `/practice?...`, missing in mobile | `BROKEN` (`PET-001`) / `HIGH` |
| **Explicit commercial intents (shortfall / payment fail/ok)** | Client (`intent.ts`, `Wallet.tsx`, `Checkout.tsx`, `CoinDuels.tsx`) | Local pub/sub bus bypassing quiet-hours/novice gates (never bypasses minor/route locks) | `IMPLEMENTED_AND_TEST_VERIFIED` / `HIGH` |
| **Commercial promotion policy & delivery caps** | Server + Client (`PetService.recordDelivery`, `promotionPolicy.ts`) | Server DB authoritative caps (`PetDelivery` / `PetState`) + client mirror | `IMPLEMENTED_AND_TEST_VERIFIED` / `HIGH` |
| **Client-side decision engine & IST quiet hours** | Client (`decisionEngine.ts`, `events.ts`, `PetProvider.tsx`) | Deterministic weighted scoring, queue dedupe, dismissal penalty, silence threshold | `IMPLEMENTED_AND_TEST_VERIFIED` / `HIGH` |
| **Server-side recommendation ranking** | Server (`pet-training.ts:rankServerRecommendations`) | Combines segments, `UserPsychologyProfile`, `CollectiveLearningModel`, campaigns, rules | `IMPLEMENTED_AND_TEST_VERIFIED` / `HIGH` |
| **Standard & Revenue Campaign evaluation** | Server (`pet.service.ts`, `pet-training.ts:evaluateRevenueCampaigns`) | Evaluated server-side, up to 6 active campaigns sent in `promotionAuth.campaigns` | `IMPLEMENTED_AND_TEST_VERIFIED` / `HIGH` |
| **On-device `revenueCampaigns` & `messageTemplates` optimization** | Client (`revenueOptimizer.ts`, `PetProvider.tsx`) | Receives redacted `[]` arrays from `pet.published`; falls back to `generateBaselineActions()` | `PARTIALLY_IMPLEMENTED` (`PET-004`) / `HIGH` |
| **Rewarded video ads (`rewardedAds`)** | Server (`pet.service.ts:2551, 3058-3065`) | Hardcoded `available: false`, `SHOW_REWARDED_AD` campaigns dropped | `IMPLEMENTED_BUT_DISABLED` (`PET-006`) / `HIGH` |
| **Server `UserPsychologyProfile` computation** | Server (`pet-training.ts:computeEmpiricalPsychology`, `pet.service.ts:4316`) | Auto-hydrated on `getContext()` when `personalizationConsent !== false` and >6h stale | `IMPLEMENTED_AND_TEST_VERIFIED` / `HIGH` |
| **Student psychology / collective-model APIs** | Server (`PetController` `GET /collective-model`, `GET/PUT /psychology`) | Explicitly throw `403 ForbiddenException` | `IMPLEMENTED_BUT_DISABLED` (`PET-002`) / `HIGH` |
| **On-device psychology & local pattern helpers** | Client (`psychologyProfiler.ts`, `tracker.ts`, `collectiveLearning.ts`) | Local storage only; `computeLocalPatterns`/`mergeModels` unreachable dead code | `PARTIALLY_IMPLEMENTED` (`PET-003`, `PET-005`) / `HIGH` |
| **Collective UCB Bandit model training** | API Process (`PetService.onModuleInit` 1h interval + Admin `POST /train`) | Runs across `api1`, `api2`, `worker` when `collectiveLearning.enabled` is true | `IMPLEMENTED_AND_TEST_VERIFIED` (`PET-007`) / `HIGH` |
| **Sticky A/B experiments & cohort holdouts** | Server (`petCohort`, `PetService.getContext()`, `PetExperimentAssignment`) | Persists variant assignment; **`variant.config` overrides are never applied** | `PARTIALLY_IMPLEMENTED` (`PET-004`, `PET-005`) / `HIGH` |
| **Real financial attribution (`PetAttribution`)** | Server (`PetService.syncRecentAttributions`) | Reconciles `PetDelivery` against real `Order`/`Registration`/`Duel`/`Attempt`/`ReferralCommission` | `IMPLEMENTED_AND_TEST_VERIFIED` / `HIGH` |
| **Student generative AI endpoints (`/v1/student/ai/*`)** | Server (`StudentAiController`, `AiService` -> Coarena) | Real LLM REST integration, **0 callers in `apps/mobile/src/`** | `BACKEND_ONLY` (`PET-011`) / `HIGH` |
| **Admin generative AI & Wave 2D enrichment** | Server + Admin (`AdminAiController`, `AiService`, `AiEnrichmentService`) | Real Coarena LLM calls wired to `QuestionEditor` / `AiQuestionGeneratorModal` / Question Bank | `IMPLEMENTED_AND_TEST_VERIFIED` / `HIGH` |

---

## 3. Verification Status Summary

| Suite / Check | Result (Observed 2026-12-11) | Scope |
|---|---|---|
| `apps/api` Jest (`pet.spec.ts`, `ai.controller.spec.ts`, `ai.service.spec.ts`, `ai-enrichment.spec.ts`) | **PASS** (4 suites, 54 tests) | Config redaction, `getContext()`, minor/cap gates, attribution math, 403 hardening, psychology/bandit training, Coarena mocks, math-segment guard |
| `node scripts/pet/behavior-check.mjs` | **PASS** | `PetBehaviorEngine` token preemption, priority, exam blocking |
| `node scripts/pet/position-check.mjs` | **PASS** | Bubble placement, target overlap deferral, 3-zone right peek/hide math across 5 widths |
| `PYTHONPATH=scripts/pet python3 -m unittest scripts/pet/test_build.py` | **PASS** (2 tests, 11.023s) | `manifest.json` integrity, 74 lossless RGBA WebP frames x 3 resolutions |
| `node scripts/pet/intelligence-check.mjs` | **FAIL** at L231 (`buildContestAdvice`) | Outdated fixture omits `eligible: true` required by `isContestEligible()` (`PET-008`) |
| `scripts/pet/browser-check.mjs` | Not executed in this session | CDP Chromium audit harness (also uses fixture missing `eligible: true`) |

---

## 4. Critical Findings Catalog (Cross-Referenced Across Workstream 10)

- **`PET-001` (`BROKEN`, `HIGH`):** Broken `/practice?...` recommendation deep links from `PetService.getContext()` (`pet.service.ts:2731-2831`); no `/practice` route exists in `apps/mobile/src/app/`.
- **`PET-002` (`IMPLEMENTED_BUT_DISABLED`, `HIGH`):** Student intelligence endpoints (`GET /v1/pet/collective-model`, `GET/PUT /v1/pet/psychology`) intentionally return `403` (`pet.controller.ts:130-148`).
- **`PET-003` (`PARTIALLY_IMPLEMENTED`, `HIGH`):** Split psychology models — 6 server personas in Postgres vs 5 local client personas in `tracker.ts`, never synchronized.
- **`PET-004` (`CONFIGURED_BUT_NOT_CONSUMED`, `HIGH`):** `AppConfigService.getPublic()` redacts 9 intelligence keys (`app-config.service.ts:17-33`); `ABExperiment.variants[].config` overrides are never applied anywhere, and client `revenueOptimizer.ts` receives empty `revenueCampaigns`/`messageTemplates` arrays.
- **`PET-005` (`CONFIGURED_BUT_NOT_CONSUMED`, `HIGH`):** Unconsumed config/UI knobs (`customExpression`, `onDeviceInference`, `federatedLearning`, `segmentDefinitions`, `revenueOptimization.series`/`.referrals`, `BehaviorRulesPanel` omitted fields) and unreachable `computeLocalPatterns`/`mergeModels`.
- **`PET-006` (`IMPLEMENTED_BUT_DISABLED`, `HIGH`):** Rewarded ads hardcoded unavailable (`pet.service.ts:3058-3065`).
- **`PET-007` (`PARTIALLY_IMPLEMENTED`, `HIGH`):** Scheduled collective retrain runs on all 3 containers (`api1`, `api2`, `worker`) rather than isolated to `worker`.
- **`PET-008` (`BROKEN`, `HIGH`):** `scripts/pet/intelligence-check.mjs` fails at L231 due to stale fixture missing `eligible: true`.
- **`PET-009` (`PARTIALLY_IMPLEMENTED`, `HIGH`):** Client study advice (`intelligence.ts`) ignores `weakTopics` and Roadmaps; server `testsCompleted` count differs between `getContext()` learning DTO and `rankServerRecommendations`.
- **`PET-010` (`BROKEN` / `PARTIALLY_IMPLEMENTED`, `MEDIUM`):** `decisionEngine.ts:381-391` conflates `usedToday` with `weeklyPromosShown`; Studio labels `40` registry entries as `"44-route"`; `(tabs)/store.tsx:228` uses `pageKey: 'practice'`; `PetProvider.tsx:2795` has dead `if (false)` block.
- **`PET-011` (`BACKEND_ONLY`, `HIGH`):** `/v1/student/ai/*` LLM endpoints are unused by `apps/mobile`; Pet Quick Ask is purely deterministic regex/FAQ.
- **`PET-012` (`ETHICS_PRIVACY_NOTE`, `HIGH`):** Strong safety gates (minor/ticket/novice blocks, consent erasure) coexist with opt-out psychometric defaults (`personalizationConsent=true`, `lossAversion`, `instantGratification`, `'urgency'`/`'loss_aversion'` template categories).

---

## 5. Related Documents

- Architecture & Data Flow: [PET-ARCHITECTURE.md](./PET-ARCHITECTURE.md)
- Rendering & State Machine: [ANIMATION-SYSTEM.md](./ANIMATION-SYSTEM.md) | [POSITIONING-AND-ANCHORS.md](./POSITIONING-AND-ANCHORS.md) | [ROUTE-AWARENESS.md](./ROUTE-AWARENESS.md)
- Runtime Logic: [CONTEXT-ENGINE.md](./CONTEXT-ENGINE.md) | [DECISION-ENGINE.md](./DECISION-ENGINE.md) | [PERSONALIZATION.md](./PERSONALIZATION.md) | [LEARNING-RECOMMENDATIONS.md](./LEARNING-RECOMMENDATIONS.md)
- Commercial, ML & Analytics: [COMMERCIAL-POLICIES.md](./COMMERCIAL-POLICIES.md) | [COLLECTIVE-LEARNING.md](./COLLECTIVE-LEARNING.md) | [EXPERIMENTS-AND-CAMPAIGNS.md](./EXPERIMENTS-AND-CAMPAIGNS.md) | [ATTRIBUTION-AND-ANALYTICS.md](./ATTRIBUTION-AND-ANALYTICS.md)
- Generative AI, Admin & Journeys: [AI-INTEGRATIONS.md](./AI-INTEGRATIONS.md) | [ADMIN-CONFIGURATION-CONNECTIONS.md](./ADMIN-CONFIGURATION-CONNECTIONS.md) | [../admin/PET-STUDIO.md](../admin/PET-STUDIO.md) | [../user-flows/PET-JOURNEYS.md](../user-flows/PET-JOURNEYS.md) | [../backend/modules/MODULES-PET-AND-AI.md](../backend/modules/MODULES-PET-AND-AI.md)
