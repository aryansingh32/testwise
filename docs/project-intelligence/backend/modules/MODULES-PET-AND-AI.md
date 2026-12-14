# Backend Modules Deep-Dive: Pet Intelligence & Coarena AI

- **Title:** `PetController`, `AdminPetController`, `PetService`, `pet-training.ts`, `AiModule`, `StudentAiController`, `AdminAiController` & `AiService`
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (`pet.spec.ts`, `ai.controller.spec.ts`, `ai.service.spec.ts`, `ai-enrichment.spec.ts`: 4 suites, 54 tests pass)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Documents the NestJS backend architecture for Pet Intelligence (registered directly on root `AppModule`) and Generative AI (`AiModule`), covering all HTTP routes, guards, RBAC permissions, rate limits, scheduled jobs, Prisma persistence models, and brief cross-reference to `AiEnrichmentService`.

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Purpose |
|---|---:|---|---|
| `apps/api/src/app.module.ts` | 220 | 1–220 | Root wiring (`PetController`, `AdminPetController`, `PetService`, `AiModule`, `ThrottlerGuard`) |
| `apps/api/src/pet/pet.controller.ts` | 255 | 1–255 | Student `/v1/pet/*` & Admin `/v1/admin/pet/*` routes |
| `apps/api/src/pet/pet.service.ts` | 4,705 | 1–4,705 | Context, delivery/caps, kill-switch, attribution, analytics, simulator, ML |
| `apps/api/src/pet/pet-training.ts` | 2,739 | 1–2,739 | Empirical psychology, UCB bandit trainer, campaign evaluator, ranking |
| `apps/api/src/pet/pet.spec.ts` | 2,130 | 1–2,130 | Comprehensive Pet Jest test suite |
| `apps/api/src/ai/ai.module.ts` | 12 | 1–12 | `AiModule` exports (`AiService`, `AiEnrichmentService`) |
| `apps/api/src/ai/ai.controller.ts` | 447 | 1–447 | `AdminAiController` & `StudentAiController` |
| `apps/api/src/ai/ai.service.ts` | 588 | 1–588 | Coarena OpenAI REST wrapper & `ai.settings` gate |
| `apps/api/src/ai/ai-enrichment.service.ts` | 1,642 | 1–1,642 | Wave 2D question enrichment (cross-referenced) |
| `apps/api/src/ai/{ai.controller,ai.service,ai-enrichment}.spec.ts` | 1,055 | 1–end (all lines) | AI unit test suites |
| `apps/api/prisma/schema.prisma` | 3,217 | 2,553–2,667, 3,183–3,217 | Pet & ML PostgreSQL models |

---

## 2. NestJS Module Wiring (`app.module.ts` & `ai.module.ts`)

- **No Separate `PetModule`:** `PetController`, `AdminPetController`, and `PetService` are registered directly in `AppModule` (`apps/api/src/app.module.ts:213-214`), injecting global `CoreModule` providers (`PrismaService`, `AppConfigService`, `AuditService`, etc.) plus `CompetitionModule` (`AttemptsService`, `StoreService`), `NotificationsModule`, `TournamentsModule`, `WalletModule` (`ReferralService`), and `DuelsModule` (`DuelsService`, `PaidDuelsService`).
- **Lifecycle Hook (`PetService.onModuleInit()`, `pet.service.ts:449-486`):** Starts a `30s` delayed boot check + `60 * 60_000` (1 hour) interval calling `maybeRunScheduledRetrain()`, running in all non-test containers (`api1`, `api2`, and `worker`, `PET-007`).
- **`AiModule` (`apps/api/src/ai/ai.module.ts:1-12`):** Imports no external module (uses global `CoreModule` `PrismaService`, `AppConfigService`, `AuditService`), declares `AdminAiController` + `StudentAiController`, and exports `AiService` + `AiEnrichmentService`.

---

## 3. Complete HTTP Endpoint Inventory

### A. Student Pet Routes (`/v1/pet/*`, `@UseGuards(UserAuthGuard)`, global `300 req/min` throttle)

| Method & Path | Service Method | Key Behavior / Status |
|---|---|---|
| `GET /v1/pet/me` | `PetService.getMe` | Returns `preferences` (`PetPreference` or defaults) & tutorial `history` map (`pet.service.ts:488-513`). |
| `GET /v1/pet/context` | `PetService.getContext` | Runs 40+ grounded DB queries (`readOnly: false`), hydrates stale `UserPsychologyProfile` (>6h), assigns `PetExperimentAssignment`, evaluates `BehaviorRule`s & `Campaign`/`RevenueCampaign`s, scores `intelligenceHints`, and **rewrites `'practice'` funnel links to `/practice?...` (`PET-001` broken on mobile)**. |
| `PUT /v1/pet/preferences` | `PetService.savePreferences` | Upserts `PetPreference`; if `personalizationConsent: false`, **deletes `UserPsychologyProfile` and resets `PetState.topicInterests` / `abandonedFlows`** (`pet.service.ts:514-555`). |
| `PUT /v1/pet/history` | `PetService.saveHistory` | Upserts `PetTutorialHistory` keyed by `(userId, tutorialId)` (`pet.service.ts:556-571`). |
| `POST /v1/pet/events` | `PetService.recordEvent` | Validates `PET_EVENT_NAMES`, deduplicates 30m per `dedupeKey`, inserts `PetEvent` (`pet.service.ts:572-624`). |
| `POST /v1/pet/delivery` | `PetService.recordDelivery` | Enforces daily/session/min-interval caps on `'shown'`, persists `PetDelivery` & updates `PetState` (`lastProactiveAt`, `dismissalCounts`, `suppressedUntil`) (`pet.service.ts:625-810`). |
| `POST /v1/pet/analytics/batch` | `PetService.recordAnalyticsBatch` | Whitelists only `SAFE_INTERACTION_BATCH_EVENTS`; strips revenue/conversion/reward keys (`banditUpdated: 0`, `pet.service.ts:4204-4285`). |
| `GET /v1/pet/collective-model` | — | **Always throws `403 ForbiddenException`** (`pet.controller.ts:130-133`, `PET-002`). |
| `GET /v1/pet/psychology` | — | **Always throws `403 ForbiddenException`** (`pet.controller.ts:140-143`, `PET-002`). |
| `PUT /v1/pet/psychology` | — | **Always throws `403 ForbiddenException`** (`pet.controller.ts:145-148`, `PET-002`). |

### B. Admin Pet Routes (`/v1/admin/pet/*`, `@UseGuards(AdminAuthGuard)`)

| Method & Path | Permission | Behavior & Side Effects |
|---|---|---|
| `GET /v1/admin/pet/analytics` | `CONFIG_READ` | Calls `syncRecentAttributions()`, then aggregates 30d & 7d KPIs, `campaigns[]`, `experiments[]` *(note `PET-010`: `expFinancials` empty when `PetDelivery` rows exist)*, `silenceReasons[]`, `recentEvents` (latest 40) (`pet.service.ts:3422-3786`). |
| `GET /v1/admin/pet/collective-model` | `CONFIG_READ` | Returns active `CollectiveLearningModel` formatted via `formatCollectiveModel()` (`pet.service.ts:3938-3946`). |
| `POST /v1/admin/pet/collective-model/train` & `/retrain` | `CONFIG_WRITE` | Runs `retrainCollectiveModel()`, increments active model version, logs `AuditEvent` (`pet.controller.ts:171-202`). |
| `POST /v1/admin/pet/kill-switch` | `CONFIG_WRITE` | Flips `pet.published.enabled` or `.promotionsEnabled`, invalidates config cache, logs `AuditEvent` `pet.kill_switch` (`pet.controller.ts:204-221`). |
| `GET /v1/admin/pet/psychology-summary` | `CONFIG_READ` | Aggregates `UserPsychologyProfile` counts, segment/persona distribution & mean trait values (`pet.service.ts:4630-4705`). |
| `POST /v1/admin/pet/simulate` | `CONFIG_READ` | Runs `PetService.simulate()` (`readOnly: true` for real `userId`); evaluates `campaigns` & `tutorials` only (`pet.service.ts:3787-3936`). |

### C. AI Module Routes (`/v1/student/ai/*` & `/v1/admin/ai/*`)

| Controller & Route | Guard / Throttle / Perm | Functionality |
|---|---|---|
| `POST /v1/student/ai/explain/:questionId` | `UserAuthGuard`, `12/60s` | `assertQuestionAccess('explain')` blocks active tests; requires `ai.settings.enabled && studentExplanationEnabled`; calls `AiService.explainQuestion` (`BACKEND_ONLY`, `PET-011`). |
| `POST /v1/student/ai/hint/:questionId` | `UserAuthGuard`, `12/60s` | `assertQuestionAccess('hint')` blocks live tournaments; requires `studentHintsEnabled`; calls `AiService.generateHint` (`BACKEND_ONLY`, `PET-011`). |
| `POST /v1/student/ai/page-guide` | `UserAuthGuard`, `20/60s` | Calls `AiService.generatePageGuide` with hardcoded bilingual fallback (`BACKEND_ONLY`, `PET-011`). |
| `GET /v1/admin/ai/models` | `CONTENT_READ` | Lists Coarena `/models` (`ai.controller.ts:125-129`). |
| `POST /v1/admin/ai/generate-questions` | `CONTENT_WRITE` | Generates structured MCQs & writes `AuditEvent` (`L131-178`). |
| `POST /v1/admin/ai/enhance-question` | `CONTENT_WRITE` | Enhances/translates draft question (`L180-191`). |
| `POST /v1/admin/ai/proctoring-summary` | `PROCTOR_VIEW` | AI narrative summary of proctoring flags (`L193-203`). |
| `POST /v1/admin/ai/{classify-batch, solutions-batch, translate-batch}` & `GET/POST /translations*`, `POST /link-relations/:id` | `CONTENT_READ` / `CONTENT_WRITE` | Delegates to `AiEnrichmentService` (Wave 2D Question Bank enrichment, key-challenge guard `ai-key-disputed`, LaTeX `verifyMathSegmentsPreserved`, `QuestionTranslation` `AI_DRAFT` review queue, `QuestionRelation` graph — detailed in Question Bank docs). |

---

## 4. Prisma Models Owned / Read (`apps/api/prisma/schema.prisma`)

- **Pet Models (`L2553-2667`):** `PetPreference` (PK `userId`), `PetTutorialHistory` (PK `[userId, tutorialId]`), `PetEvent`, `PetState` (PK `userId`), `PetDelivery`, `PetAttribution` (`@unique([conversionKind, refId])`), `PetExperimentAssignment` (PK `[experimentId, userId]`).
- **ML & Psychology Models (`L3183-3217`):** `UserPsychologyProfile` (PK `userId`, 8 traits, `segment`, `persona`, `confidence`, `features`), `CollectiveLearningModel` (`@unique version`, `arms`, `segmentStats` + `_meta`).
- **AI Enrichment Models:** `QuestionClassification`, `QuestionTranslation` (`AI_DRAFT` / `APPROVED` / `REJECTED` + `sourceHash`), `QuestionRelation`.

---

## 5. Verification Status & Related Documents

- **Verified (`IMPLEMENTED_AND_TEST_VERIFIED`):** `pnpm --filter @testwise/api exec jest src/pet/pet.spec.ts src/ai/ai.controller.spec.ts src/ai/ai.service.spec.ts src/ai/ai-enrichment.spec.ts` passed **4 suites, 54 tests**.
- **Related Docs:** [../../pet/PET-ARCHITECTURE.md](../../pet/PET-ARCHITECTURE.md) | [../../pet/CONTEXT-ENGINE.md](../../pet/CONTEXT-ENGINE.md) | [../../pet/AI-INTEGRATIONS.md](../../pet/AI-INTEGRATIONS.md) | [../../pet/ATTRIBUTION-AND-ANALYTICS.md](../../pet/ATTRIBUTION-AND-ANALYTICS.md)
