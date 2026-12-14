# Educational AI Subsystem (`AiModule`)

- **Title:** Coarena AI Integration, Student AI Tutor/Hints (`BACKEND_ONLY`), Bilingual Page Guide & Admin Enrichment Pipeline
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Verification Status:** `BACKEND_ONLY` for Student AI (`StudentAiController` & `AiService` `IMPLEMENTED_AND_TEST_VERIFIED` via `ai.controller.spec.ts` & `ai.service.spec.ts` passing in Jest; zero mobile callers — `LRN-004`); `IMPLEMENTED_SOURCE_VERIFIED` for Admin AI Generation & Enrichment (`AdminAiController`, `AiEnrichmentService`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document analyzes `apps/api/src/ai/`: `AiModule`, `StudentAiController`, `AdminAiController`, `AiService` (Coarena OpenAI-compatible completion client), and `AiEnrichmentService` (classification, independent key-challenge solution generation, priority-ordered Hindi translation with LaTeX preservation, and curriculum relation linking).

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/api/src/ai/ai.module.ts` | 12 | 1–12 |
| `apps/api/src/ai/ai.controller.ts` | 447 | 1–447 |
| `apps/api/src/ai/ai.service.ts` | 588 | 1–588 |
| `apps/api/src/ai/ai-enrichment.service.ts` | 1642 | 1–300, 513–612, 902–1001, 1092–1291, 1332–1431, 1489–1642 |
| `packages/shared/src/schemas.ts` | 571 | 498–525 |
| `packages/shared/src/config.ts` | 691 | 659–682 |

*(Verified via repo-wide `grep` across `apps/mobile/src/`: zero files call `/v1/student/ai/*`. Jest verified `src/ai/ai.controller.spec.ts` & `src/ai/ai.service.spec.ts` passing in `task-172`.)*

---

## 2. Provider & Configuration (`AiService`)

- **Transport (`ai.service.ts:35-145`):** Calls OpenAI-compatible `${COARENA_BASE_URL || 'https://coarena.ai/api/v1'}/chat/completions` (`45s` `AbortSignal.timeout`) using `Authorization: Bearer ${COARENA_API_KEY}`, returning `503 ServiceUnavailableException` if `COARENA_API_KEY` is missing or the upstream call fails. Note `anthropicBaseUrl` getter exists (`line 45`) but is never invoked.
- **Dynamic Settings (`ai.settings`, `config.ts:659-682`):** `enabled` (`true`), `model` (`COARENA_MODEL` or `'gemini-3-8-flash'`), `provider` (`'coarena' | 'openai' | 'anthropic'`, informational only — `AiService` always uses Coarena URL), `temperature` (`0.3`), `maxTokens` (`4096`), `studentHintsEnabled` (`true`), `studentExplanationEnabled` (`true`).

---

## 3. Student Educational AI (`StudentAiController`, `BACKEND_ONLY`)

Protected by `@UseGuards(UserAuthGuard)` at `/v1/student/ai` (`ai.controller.ts:325-447`):

### 3.1 Access Guard (`assertQuestionAccess`, `ai.controller.ts:333-389`)
Before calling `explain` or `hint` for a `questionId` (must be `status === 'APPROVED'`):
1. Checks student's active `IN_PROGRESS` `Attempt`s (`deadlineAt > now`, take 10):
   - If the question is inside an active `Attempt.paper`: **`explain` ALWAYS throws `403`** ("AI explanations unlock once you submit this test"); **`hint` throws `403`** if `a.tournamentId !== null` ("Hints are disabled during live tournament exams"), otherwise allows practice-test hints.
2. Checks last `50` `SUBMITTED`/`AUTO_SUBMITTED` `Attempt`s: if contained, grants access.
3. Checks `TestQuestion` inside `PUBLISHED` `Test` & `TestSeries` with `freePreview: true` or active `Enrollment`: if matched, grants access.
4. **Gap (`LRN-004`):** Never checks `PracticeSession` or `PracticeAnswer`! Standalone Question Center items outside a published `TestSeries` fail with `403 ForbiddenException`.

### 3.2 Student Endpoints (`throttle` per IP/user)
1. **`POST /v1/student/ai/explain/:questionId` (`12/60s`):** Checks `ai.settings.studentExplanationEnabled`. Sends bilingual stem, options, `correctLabels`, `officialSolution`, and student's `selectedLabel` -> returns `{ explanation, conceptKey, stepByStep, commonMistake, isCorrect }` (`ai.service.ts:341-408`). *(Note: does not pass `numericTolerance`/`correctNumeric` for `NUMERIC` questions — `correctLabels` is empty!)*
2. **`POST /v1/student/ai/hint/:questionId` (`12/60s`):** Checks `ai.settings.studentHintsEnabled`. Socratic prompt instructing <=3 sentences without revealing answer -> returns `{ hint, keyFormulaOrConcept }` (`ai.service.ts:413-442`).
3. **`POST /v1/student/ai/page-guide` (`20/60s`):** Validates `page` against `PET_PAGE_REGISTRY` keys (`ai.controller.ts:56-70, 442-446`). `generatePageGuide()` (`ai.service.ts:488-586`) calls Coarena for 3 onboarding tips, falling back gracefully on error to hardcoded bilingual guides (`pageGuidesFallback` defines ONLY `home | practice | arena | wallet`, defaulting other pages like `store`/`profile` to `home`).
   - **Verified `BACKEND_ONLY` (`LRN-004`):** Mobile's `PetProvider` uses offline/context rules + `/v1/pet/context` and **never calls** `/v1/student/ai/page-guide`, `explain`, or `hint`.

---

## 4. Admin AI Question Generation & Batch Enrichment Pipeline

Protected by `AdminAuthGuard` at `/v1/admin/ai` (`ai.controller.ts:108-317`, `ai-enrichment.service.ts`):
- **Single/Batch Creation (`AiService`):**
  - `GET /v1/admin/ai/models` (`CONTENT_READ`)
  - `POST /v1/admin/ai/generate-questions` (`CONTENT_WRITE`, 1..10 items per call, `EN | HI | BOTH`, audited)
  - `POST /v1/admin/ai/enhance-question` (`CONTENT_WRITE`: translates stem, drafts 4 options, solutions, tags)
  - `POST /v1/admin/ai/proctoring-summary` (`PROCTOR_VIEW`: risk assessment `LOW..CRITICAL` over flags & trust score)
- **v5 Batch Enrichment (`AiEnrichmentService`):**
  - `POST /v1/admin/ai/classify-batch` (`1..100` IDs, `dryRun` option; preserves verified `HUMAN` classifications)
  - `POST /v1/admin/ai/solutions-batch` (`1..50` IDs): **Withholds answer keys from prompt** (`lines 553-566`) so AI solves from first principles (`compareIndependentAnswer`); if AI disagrees with source key, tags `ai-key-disputed` & appends dispute note rather than blindly overwriting (`lines 588-612`). Generates structured `solutionDetails` (`stepByStep`, `shortcutMethod`, `conceptAndFormula`, `whyOthersIncorrect`, `commonMistakes`, `hints`).
  - `POST /v1/admin/ai/translate-batch`: Wave 2D priority order (`getTranslationPriorityRank`: SSC CGL/CHSL stems -> SSC solutions -> JEE/NEET/IAT -> remaining exams), enforces verbatim LaTeX math match across EN/HI (`verifyMathSegmentsPreserved`, `lines 165-210`).
  - `GET /v1/admin/ai/translations` & `POST /v1/admin/ai/translations/:id/review`: Human approval queue with SHA-256 `sourceHash` staleness guard (`lines 1255-1262`); copies reviewed Hindi onto `Question`/`QuestionOption` **without modifying `Question.status` or `contentVerified`** (`lines 1284-1291`).
  - `POST /v1/admin/ai/link-relations/:id` (`maxLinks 1..10`): Suggests `SIMILAR`, `PROGRESSIVE`, `PREREQUISITE`, `SAME_CONCEPT_DIFFERENT_PATTERN` links among topic/chapter siblings.

---

## 5. Known Limitations (`LRN-004`)

1. **Zero Student UI Integration (`BACKEND_ONLY`):** Students cannot trigger AI Tutor explanations or Socratic hints anywhere in `apps/mobile`.
2. **Standalone Practice Bank Blocked (`403`):** `StudentAiController.assertQuestionAccess()` lacks a `PracticeSession` / `PracticeAnswer` check.
3. **`explain` Numeric Gap:** `StudentAiController.explain()` passes `correctLabels: q.correctLabels` and `options` (`ai.controller.ts:408-415`) without passing `correctNumeric` or `answerSpec`, degrading AI explanations for `NUMERIC` questions unless `officialSolution` contains the number.
4. **Hardcoded Page-Guide Fallback Scope:** `generatePageGuide` fallback only distinguishes 4 page keys (`home | practice | arena | wallet`), silently falling back to `home` copy for the other `PET_PAGE_REGISTRY` keys if Coarena is unconfigured or times out.

---

## 6. Related Documents

- [LEARNING-SYSTEM-OVERVIEW.md](./LEARNING-SYSTEM-OVERVIEW.md)
- [PRACTICE-ENGINE.md](./PRACTICE-ENGINE.md)
- [EXPLANATIONS-AND-TRANSLATIONS.md](../question-bank/EXPLANATIONS-AND-TRANSLATIONS.md)
