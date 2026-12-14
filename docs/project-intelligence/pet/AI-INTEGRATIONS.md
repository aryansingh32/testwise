# Generative AI Integrations vs. Deterministic Pet Intelligence

- **Title:** Coarena LLM Service, Admin Enrichment Pipeline, Unused Student AI Endpoints & Pet Rule-Engine Boundary
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (Admin AI + Enrichment: 3 Jest suites pass) / `BACKEND_ONLY` (Student AI `/v1/student/ai/*` has 0 callers in `apps/mobile/src/`, `PET-011`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Precisely distinguishes **real Generative AI (LLM) integrations** inside `apps/api/src/ai/` from **deterministic, zero-LLM rule/template logic** in Twi (`apps/mobile/src/pet/`).

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Role |
|---|---:|---|---|
| `apps/api/src/ai/ai.controller.ts` | 447 | 1–447 | `AdminAiController` (`/v1/admin/ai/*`) & `StudentAiController` (`/v1/student/ai/*`) |
| `apps/api/src/ai/ai.service.ts` | 588 | 1–588 | Coarena REST client, model config, student/admin prompts |
| `apps/api/src/ai/ai-enrichment.service.ts` | 1,642 | 1–1,642 | Classification, key-challenge solutions, Hindi translations, similarity |
| `apps/api/src/ai/ai.module.ts` | 12 | 1–12 | NestJS DI module |
| `apps/api/src/ai/{ai.controller,ai.service,ai-enrichment}.spec.ts` | 1,055 | 1–end (all lines) | AI unit & verification test suites |
| `apps/mobile/src/pet/intelligence.ts` | 4,605 | 3,350–3,525 | Deterministic `answerQuickSupportQuestion` |
| `apps/mobile/src/**` | — | Global `rg` for `student/ai` | Mobile caller verification |
| `apps/admin/src/**` | — | Global `rg` for `/v1/admin/ai` | Admin caller verification |

---

## 2. Core Architectural Separation: Twi Companion vs. Coarena LLM

> [!IMPORTANT]
> **Twi (Pet Companion) NEVER calls an LLM.** All speech bubbles, greetings, proactive nudges, contextual assistant menus, and **Quick Ask** replies (`answerQuickSupportQuestion` at `apps/mobile/src/pet/intelligence.ts:3350-3524`) run deterministically on-device via regex/keyword matching against `ctx` fields and `ctx.support.faqs`, plus Admin-configured templates (`PetStudio`).

Conversely, **real generative LLM inference** lives exclusively inside `apps/api/src/ai/`:
- **Provider:** Coarena OpenAI-compatible HTTP REST (`COARENA_BASE_URL` defaulting to `https://coarena.ai/api/v1`, authenticated by `COARENA_API_KEY`; Anthropic base env helper exists at `ai.service.ts:46`).
- **Model & Config (`ai.service.ts:52-70, 104-145`):** Reads `AppConfig` key `ai.settings` (`enabled`, `model` default `gemini-3-8-flash`, `temperature` default `0.3`, `maxTokens`, `studentExplanationEnabled`, `studentHintsEnabled`). If `COARENA_API_KEY` is missing, `chatCompletion()` fails safely with `ServiceUnavailableException` without hitting the network (`ai.service.spec.ts:23-28`); if `ai.settings.enabled` is false, throws `ForbiddenException`.

---

## 3. Admin Generative AI & Wave 2D Question Bank Enrichment (`IMPLEMENTED_AND_TEST_VERIFIED`)

| Endpoint (`AdminAiController`, `@UseGuards(AdminAuthGuard)`) | Permission | Admin Callers & Behavior |
|---|---|---|
| `GET /v1/admin/ai/models` | `CONTENT_READ` | Fetches Coarena `/models` list (`ai.controller.ts:125-129`). |
| `POST /v1/admin/ai/generate-questions` | `CONTENT_WRITE` | Generates structured bilingual MCQs (`AiQuestionGeneratorModal.tsx:61`), logs `AuditEvent` `ai.generate_questions`. |
| `POST /v1/admin/ai/enhance-question` | `CONTENT_WRITE` | Translates/polishes question draft + solution (`QuestionEditor.tsx:2746`). |
| `POST /v1/admin/ai/proctoring-summary` | `PROCTOR_VIEW` | Summarizes proctoring flags & trust score (`ai.controller.ts:193-203`). |
| `POST /v1/admin/ai/classify-batch` | `CONTENT_WRITE` | `AiEnrichmentService.classifyBatch`: preserves `HUMAN` `VERIFIED` classifications (`PRESERVED_HUMAN`), writes `VERIFIED` (`confidence >= 0.85`, updating `Question` taxonomy) or `PENDING` `QuestionClassification` rows (`lib/question-bank.ts:1005`). |
| `POST /v1/admin/ai/solutions-batch` | `CONTENT_WRITE` | **Answer-Key Challenge Guard:** Omits source `correctLabels`/`solutionEn` from AI prompt; if AI independently solves a different answer, refuses to generate justification, tags question **`ai-key-disputed`**, sets `contentVerified: false`, and appends `[AI Key Dispute]` note (`ai-enrichment.service.ts:513`, `ai-enrichment.spec.ts:217-281`). Otherwise persists structured `solutionDetails`. |
| `POST /v1/admin/ai/translate-batch` | `CONTENT_WRITE` | Generates Hindi drafts prioritized by Wave 2D rules (SSC CGL -> SSC solutions -> JEE/NEET/IAT -> rest). Enforces **`verifyMathSegmentsPreserved()`** (`$...$` LaTeX preservation check) rejecting DB write on mismatch (`MATH_MISMATCH`); stores valid output strictly as **`QuestionTranslation` `AI_DRAFT`** with canonical `sourceHash`, never mutating live `Question` directly. |
| `GET /v1/admin/ai/translations` & `POST .../review` | `CONTENT_READ` / `CONTENT_WRITE` | Human review queue (`APPROVE` checks `sourceHash` hasn't gone stale, copies `textHi`/`solutionHi`/options to `Question` without altering `Question.status` or `contentVerified`; `REJECT` marks translation rejected; both logged to `AuditEvent`). |
| `POST /v1/admin/ai/link-relations/:id` | `CONTENT_WRITE` | Links same-topic/chapter canonical `QuestionRelation` edges (`SIMILAR`, `PROGRESSIVE`), discarding any hallucinated IDs (`ai-enrichment.spec.ts:570-605`). |

---

## 4. Student Generative AI Endpoints (`BACKEND_ONLY`, `PET-011`)

`StudentAiController` (`apps/api/src/ai/ai.controller.ts:325-447`, `@UseGuards(UserAuthGuard)`) exposes 3 real Coarena-backed student endpoints:
1. **`POST /v1/student/ai/explain/:questionId`** (`12 req/min` throttle): Protected by `assertQuestionAccess(..., 'explain')` (`ai.controller.ts:333-389`), which **forbids** explanation during any `IN_PROGRESS` test/tournament attempt containing the question, requiring prior attempt submission or free-preview/enrolled series access, plus `ai.settings.studentExplanationEnabled`.
2. **`POST /v1/student/ai/hint/:questionId`** (`12 req/min` throttle): Protected by `assertQuestionAccess(..., 'hint')` — explicitly **forbids hints during live tournament attempts** (`tournamentId !== null`), permits hints for non-tournament practice attempts, plus `ai.settings.studentHintsEnabled`.
3. **`POST /v1/student/ai/page-guide`** (`20 req/min` throttle): Calls `AiService.generatePageGuide(page, language)` (`ai.service.ts:488-586`), attempting a JSON Coarena completion and gracefully degrading to hardcoded bilingual fallback cards (`home`, `practice`, `arena`, `wallet`) when Coarena is disabled/unavailable.

> [!WARNING]
> **Uncalled Mobile Integration (`PET-011`):** Comprehensive grep across `apps/mobile/src/` confirms **zero calls** to `/v1/student/ai/explain`, `/v1/student/ai/hint`, or `/v1/student/ai/page-guide`. All 3 student endpoints are currently **`BACKEND_ONLY`**.

---

## 5. Verification Status & Related Documents

- **Verified:** All 3 Jest AI suites pass (`ai.service.spec.ts`, `ai.controller.spec.ts`, `ai-enrichment.spec.ts`).
- **Related Docs:** [PET-OVERVIEW.md](./PET-OVERVIEW.md) | [../backend/modules/MODULES-PET-AND-AI.md](../backend/modules/MODULES-PET-AND-AI.md) | [../question-bank/](../question-bank/)
