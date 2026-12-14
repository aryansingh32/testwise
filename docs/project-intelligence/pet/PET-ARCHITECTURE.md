# Pet Companion & Intelligence System Architecture

- **Title:** End-to-End Architecture Across Shared Contracts, Mobile Runtime, API, Worker Topology & Admin Studio
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document maps module boundaries, runtime processes, network protocols, storage layers, and authority boundaries connecting `@testwise/shared`, `apps/mobile`, `apps/api`, `deploy/oracle`, and `apps/admin` for the Pet Companion and AI subsystems.

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Purpose |
|---|---:|---|---|
| `packages/shared/src/pet.ts` | 2,610 | 1–2,610 | Shared schemas, DTOs, defaults, cohort/route helpers |
| `packages/shared/src/pet-registry.ts` | 762 | 1–762 | Route & anchor registry |
| `apps/mobile/src/pet/PetProvider.tsx` | 4,157 | 1–4,157 | Mobile root orchestrator |
| `apps/mobile/src/app/_layout.tsx` | — | Cited L1, L214 (`rg`) | Root `<PetProvider>` mount |
| `apps/mobile/src/lib/telemetry.ts` | 780 | 1–250 | Telemetry queue & batch sender |
| `apps/api/src/app.module.ts` | 220 | 1–120 | NestJS module registration |
| `apps/api/src/app-config/app-config.service.ts` | 311 | 1–60, 150–195 | Config caching & `pet.published` redaction |
| `apps/api/src/pet/pet.controller.ts` | 255 | 1–255 | Student & Admin Pet endpoints |
| `apps/api/src/pet/pet.service.ts` | 4,705 | 1–4,705 | Core backend intelligence & attribution |
| `apps/api/src/pet/pet-training.ts` | 2,739 | 1–2,739 | Empirical psychology, bandit training, ranking |
| `apps/api/src/telemetry/telemetry.controller.ts` | 49 | 1–49 | Telemetry ingestion endpoint |
| `apps/api/src/telemetry/telemetry.service.ts` | 681 | 1–200 | Consent check & session/route/element writes |
| `apps/api/prisma/schema.prisma` | 3,217 | 2,550–2,685, 3,080–3,217 | PostgreSQL persistence schema |
| `deploy/oracle/docker-compose.yml` | 142 | 75–142 | Production container topology |

---

## 2. Layered System Topology

Testwise runs **one NestJS codebase** packaged into three backend containers (`api1`, `api2`, `worker` in `deploy/oracle/docker-compose.yml:86-103`), backed by PostgreSQL (`pgdata`) and Redis (`redisdata`), serving Expo mobile/web (`apps/mobile`) and Vite Admin (`apps/admin`).

```mermaid
flowchart LR
  subgraph Client["apps/mobile (iOS / Android / Web)"]
    UI["Screens + PetAnchor + usePetPage + intent.ts"]
    PP["PetProvider & Companion"]
    ENG["decisionEngine + intelligence + promotionPolicy"]
    LOC["Local Store: psychologyProfiler + revenueCaps + behaviorProfile"]
    ANIM["PetAnimation + PetBubble"]
    TEL["lib/telemetry.ts"]
  end

  subgraph Shared["packages/shared"]
    SCH["pet.ts (Zod + PET_DEFAULT_CONFIG)"]
    REG["pet-registry.ts (40 routes, 258 anchors)"]
  end

  subgraph API["apps/api (api1, api2, worker)"]
    CFG["AppConfigService (redactPublic on pet.published)"]
    PC["PetController (/v1/pet/*) + AdminPetController (/v1/admin/pet/*)"]
    PS["PetService (+ 1h OnModuleInit Retrain Timer)"]
    PT["pet-training.ts (Psychology + Bandit + Ranking)"]
    TC["TelemetryController (/v1/telemetry/events)"]
    AI["AiController + AiService + AiEnrichmentService"]
  end

  subgraph Data["PostgreSQL + Redis + Coarena"]
    DB[("Prisma Postgres")]
    RD[("Redis")]
    LLM["Coarena OpenAI API"]
  end

  subgraph Admin["apps/admin"]
    PSUI["PetStudio.tsx + PetStudioPanels.tsx"]
  end

  Shared --> Client
  Shared --> API
  Shared --> Admin
  Client -->|"GET /v1/app/config (redacted pet.published)"| CFG
  PP -->|"GET /v1/pet/me, /context, PUT /preferences, /history, POST /events, /delivery, /analytics/batch"| PC
  TEL -->|"POST /v1/telemetry/events"| TC
  PSUI -->|"PUT /v1/admin/config/pet.{draft,published}, POST /kill-switch, /simulate, /train"| PC
  PC --> PS --> PT --> DB
  PS --> RD
  TC --> DB
  CFG --> RD
  CFG --> DB
  AI --> LLM
```

---

## 3. Configuration Split, Redaction & Hydration Architecture

A defining architectural boundary exists in `AppConfigService.getPublic()` (`apps/api/src/app-config/app-config.service.ts:17-33`):

1. **Bootstrap Public Config (`GET /v1/app/config`):**
   `SERVER_ONLY['pet.published']` strips 9 sensitive intelligence/strategy keys before sending `pet.published` to unauthenticated or student clients:
   - `campaigns`, `revenueCampaigns`, `experiments`, `behaviorRules`, `psychologyProfiling`, `collectiveLearning`, `revenueOptimization`, `messageTemplates`, `arbitration`.
   Only UI-safe fields remain (master toggles, speeds, thresholds, `tutorials`, `knowledge`, `eventRules`, `customStrings`, `peekZones`, `safeZones`, `assetConfig`).

2. **Authenticated Context Hydration (`GET /v1/pet/context`):**
   `PetService.getContext()` (`apps/api/src/pet/pet.service.ts:843-884, 3071-3085`) evaluates redacted policies server-side and returns two filtered projections inside `PetContextDto`:
   - `runtimeSettings`: restores authoritative scalars, cooldowns, `arbitration` (weights, quiet hours, weekly cap, silence threshold), `assetConfig`, and effective boolean flags (`analyticsEnabled`, `psychologyEnabled`, `collectiveEnabled`, `revenueEnabled`).
   - `promotionAuth`: contains server-verified `authorized` flag, `reason`, `usedToday`, `cohort`, `experiment`, `assignedVariants`, `matchedRuleIds`, and up to 6 pre-filtered `campaigns` (`PetCampaignSummary[]`, combining standard `PetCampaign`s and evaluated `RevenueCampaign`s).
   - `intelligenceHints`: pre-scored top 7 server `recommendations`, `primaryFunnel`, `bestHourIst`, and `activeSignals`.

3. **Client Merge (`apps/mobile/src/pet/PetProvider.tsx:610-664`):**
   `PetProvider` merges `petContext.runtimeSettings` over `config['pet.published']`. If `petContext.companionEnabled === false || rt.enabled === false`, `killSwitchOff` immediately sets `settings.enabled = false`.

> [!WARNING]
> **Redaction Gap (`PET-004`):** Because `buildRuntimeSettings()` does **not** re-hydrate `experiments`, `behaviorRules`, `revenueCampaigns`, or `messageTemplates`, client-side evaluators in `PetProvider.tsx:1035-1055` (`revenueOptimizer.ts:selectRevenueActions`) and `decisionEngine.ts:305` always receive empty `[]` arrays for those four Admin-configured lists on mobile devices. Server evaluation compensates via `promotionAuth.campaigns`, `promotionAuth.matchedRuleIds`, and `intelligenceHints`, **except** `ABExperiment.variants[].config` JSON overrides, which are neither applied server-side nor delivered to the client.

---

## 4. Storage Architecture & Local vs. Server Authority

| Layer | Stores | Authority & Purpose |
|---|---|---|
| **PostgreSQL (Prisma)** | `AppConfig`, `ConfigChange`, `PetPreference`, `PetTutorialHistory`, `PetEvent`, `PetState`, `PetDelivery`, `PetAttribution`, `PetExperimentAssignment`, `UserPsychologyProfile`, `CollectiveLearningModel`, `VisitorSession`, `UserRouteStat`, `UserElementStat`, `UserTelemetryEvent` | Authoritative source of truth for config versions, user consent/opt-outs, proactive caps, dismissal cooldowns, attribution, sticky experiment variants, server psychology profiles, and bandit models (`schema.prisma:2553-2667, 3085-3217`). |
| **Redis** | `AppConfigService` (`CACHE_SECONDS = 30`, plus 2s in-process `LOCAL_TTL_MS = 2_000`) | Low-latency config distribution (`app-config.service.ts:9-11`). |
| **Client Local Storage** | `pet_greeting_${userId}`, `pet_${userId}`, `pet:psychology:${userId}`, `pet:rev_caps:${userId}`, `pet:collective_analytics:${userId}`, `tw_telemetry_session`, `tw_device_fp` | Fast UI state, local behavior profile (`tracker.ts`), local-only Big-Five profile (`psychologyProfiler.ts`), queued safe analytics batches (`collectiveLearning.ts`), and local campaign cap fallback. |

---

## 5. Worker vs. API Replica Behavior

In `deploy/oracle/docker-compose.yml:86-103`, `api1` and `api2` disable duels/proctoring background jobs (`DUELS_ENGINE_ENABLED="false"`, `ANSWER_ANALYSIS_ENABLED="false"`), while `worker` enables both. However, `PetService` (`apps/api/src/pet/pet.service.ts:449-486`) registers its hourly `setInterval` (`SCHEDULED_RETRAIN_CHECK_MS = 60 * 60_000`, initial 30s delay) inside `onModuleInit()` unconditionally across all non-test instances (`NODE_ENV !== 'test' && JEST_WORKER_ID === undefined`). Thus, **all 3 containers run scheduled retrain checks if `collectiveLearning.enabled` is toggled on (`PET-007`)**, relying only on a Prisma `P2002` unique-version catch (`pet.service.ts:4189`) to handle race collisions.

---

## 6. Dependencies & Verification Status

- **Backend deps:** NestJS, Prisma, Zod (`@testwise/shared`), Redis, native `fetch` (for `AiService` Coarena calls), `@nestjs/throttler`.
- **Frontend deps:** React Native, `expo-router`, `@tanstack/react-query`, `react-native-reanimated` / `Animated`, `expo-clipboard`.
- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`), backed by `pet.spec.ts` passing tests on config redaction, `getContext()`, sticky assignments, attribution, and 403 hardening.

---

## 7. Related Documents

- [PET-OVERVIEW.md](./PET-OVERVIEW.md) | [CONTEXT-ENGINE.md](./CONTEXT-ENGINE.md) | [DECISION-ENGINE.md](./DECISION-ENGINE.md) | [ADMIN-CONFIGURATION-CONNECTIONS.md](./ADMIN-CONFIGURATION-CONNECTIONS.md) | [../backend/modules/MODULES-PET-AND-AI.md](../backend/modules/MODULES-PET-AND-AI.md)
