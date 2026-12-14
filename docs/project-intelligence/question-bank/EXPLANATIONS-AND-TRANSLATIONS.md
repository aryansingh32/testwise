# Explanations, Rich Solutions & Bilingual Translation Pipeline

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty — uncommitted `AiEnrichmentService`, `AdminAiController` endpoints, `enrich_ai_batch.py`, `QuestionTranslation` schema, `StudentAiController`, and Admin `QuestionEnrichment.tsx`.

---

## 1. Scope & Investigation Methodology

Audits English/Hindi explanation generation (`solutionEn`, `solutionHi`, `solutionBlocks`, `solutionDetails`), AI answer-key challenging, Hindi translation priority queues + LaTeX math-preservation guards, human translation approval workflows, and runtime student AI explain/hint gating.

## 2. Source Files Inspected

- `apps/api/src/ai/ai.controller.ts` (1–447)
- `apps/api/src/ai/ai.service.ts` (1–588)
- `apps/api/src/ai/ai-enrichment.service.ts` (1–1642)
- `apps/api/src/ai/ai-enrichment.spec.ts` (1–647), `ai.controller.spec.ts` (1–188), `ai.service.spec.ts` (1–220)
- `scripts/question-data/enrich_ai_batch.py` (1–629)
- `apps/admin/src/pages/QuestionEnrichment.tsx` (1–2280)
- `apps/admin/src/pages/QuestionEditor.tsx` (899–930, 2970–2995, 4252–4835)
- `data/hindi-solution-pilot-20261117/pilot-quality-checks.json` & local Postgres counts

## 3. Actual Implementation Description

| Component | Status Tag | Confidence | Evidence & Measured Runtime State |
| --- | --- | --- | --- |
| **Coarena LLM Gateway (`AiService`)** | `IMPLEMENTED_AND_TEST_VERIFIED` (`CONFIGURED_BUT_NOT_CONSUMED` w/o active batch run) | `HIGH` | `ai.service.ts:35-181`; OpenAI/Anthropic gateway w/ `COARENA_API_KEY` |
| **Rich `solutionDetails` + Answer Key Challenge (`AiEnrichmentService`)** | `IMPLEMENTED_AND_TEST_VERIFIED` (mocked) | `HIGH` | `ai-enrichment.service.ts:513-806`; **`0` `solutionDetails` rows in DB** |
| **Formula-Preserving Hindi Translation Queue (`QuestionTranslation`)** | `IMPLEMENTED_AND_TEST_VERIFIED` (mocked) | `HIGH` | `ai-enrichment.service.ts:902-1326`; **`0` `QuestionTranslation` rows in DB** |
| **Offline Python AI Batch Script (`enrich_ai_batch.py`)** | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` | Resumable JSONL batch script w/ Tier 2–5 ordering & `verify_math_preserved` |
| **Admin AI & Translation Studio (`QuestionEnrichment.tsx`)** | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` | 3 tabs: AI Enrichment Runner, Translation Review Queue, Licence Gatekeeper |
| **Student On-Demand Explain & Hint (`StudentAiController`)** | `IMPLEMENTED_AND_TEST_VERIFIED` (`PARTIALLY_IMPLEMENTED` for Practice) | `HIGH` | `ai.controller.ts:325-447`; Practice-only sessions w/o published TestSeries return `403`! |

## 4. Detailed Functionality

### 4.1 Rich Solution & Answer-Key Challenge (`AiEnrichmentService.generateRichSolution`, `513-677`)
1. Sends question + options + difficulty context to Coarena LLM, requesting independent answer derivation (`computedLabels` or `computedNumeric`) plus structured `solutionDetails` (`stepByStep`, `shortcutMethod`, `conceptAndFormula`, `whyOthersIncorrect`, `commonMistakes`, `hints`), `estimatedDifficulty`, `expectedTimeSec`, and `misconceptionTags`.
2. **Independent Answer-Key Challenge (`compareIndependentAnswer`, `679-799`):** Compares AI answer against `AnswerSpec` (`evaluateAnswerSpec`) or legacy fields.
   - If AI disagrees (`disagrees: true`) **and** `question.type` fails validation: sets `contentVerified = false`, appends `ai-key-disputed` tag & `[AI Key Dispute]` banner to `reviewNote`, and returns `status: 'KEY_DISPUTED'` **without overwriting `solutionDetails` or changing the official answer key**.
   - If AI agrees: persists sanitized `solutionDetails`, `estimatedDifficulty`, `expectedTimeSec`, `misconceptionTags`, and fills `solutionEn` from steps if blank.

### 4.2 Hindi Translation & Priority Ordering (`getTranslationPriorityRank`, `verifyMathSegmentsPreserved`)
- **Prioritization Tiers (`ai-enrichment.service.ts:125-159`, mirrored in `enrich_ai_batch.py:172-184`):**
  - **Tier 2:** SSC exams missing `textHi` (`ssc-cgl` subrank `0`, `ssc-chsl` `1`, other SSC `2`).
  - **Tier 3:** SSC exams already having `textHi` (translating `solutionHi`).
  - **Tier 4:** STEM (`jee-main`, `jee-advanced`, `neet`, `iat`, `iiser-iat`).
  - **Tier 5:** All remaining exams.
- **Formula-Preservation Guard (`verifyMathSegmentsPreserved`, `165-210`):** Extracts math tokens via shared `parseMathSegments()` from English & translated Hindi for stem, options, and solution. Rejects with `status: 'MATH_MISMATCH'` (never persisting `AI_DRAFT`) if segment counts or whitespace-normalized LaTeX expressions diverge!
- **Draft Isolation & Review (`reviewTranslation`, `1207-1326`):**
  - AI writes strictly into `QuestionTranslation` with `status: 'AI_DRAFT'` and `sourceHash`.
  - Approving via `POST /v1/admin/ai/translations/:id/review` copies `text -> Question.textHi`, `solutionText -> Question.solutionHi`, and `optionsJson -> QuestionOption.textHi` atomically while explicitly leaving `Question.status` and `Question.contentVerified` unchanged (`1284-1294`).

### 4.3 Live Corpus Numbers (`2026-12-11`)
- In `data/question-bank-v5/questions.jsonl`: `0` Hindi text/solutions, `0` `solutionDetails`, `35,362` `solutionEn`/`solutionBlocks`.
- In local PostgreSQL (`83,420` rows): `Question.textHi`: `1,289` (legacy baseline only), `Question.solutionEn`: `37,421`, `Question.solutionHi`: `37`, `Question.solutionDetails`: `0`, `QuestionTranslation`: `0`.

## 5. Data Flow & Control Flow

```mermaid
flowchart TD
  Q["Question (EN stem/solution)"] --> SOL["AiEnrichmentService.generateRichSolution()"]
  SOL --> CHK{"AI key matches\nofficial key?"}
  CHK -- "Disagrees" --> DISP["KEY_DISPUTED:\ncontentVerified=false + reviewNote\n(BUG: publishEligible NOT updated)"]
  CHK -- "Agrees" --> SAVE["Save solutionDetails,\nmisconceptionTags, expectedTimeSec"]
  Q --> TR["AiEnrichmentService.translateQuestionToHindi()"]
  TR --> MATH{"verifyMathSegmentsPreserved()"}
  MATH -- "Mismatch" --> FAIL["MATH_MISMATCH (discarded)"]
  MATH -- "Exact match" --> DRAFT["Upsert QuestionTranslation\nstatus = AI_DRAFT"]
  DRAFT --> REV["POST /v1/admin/ai/translations/:id/review"]
  REV --> LIVE["Sync Question.textHi / solutionHi\n& Option.textHi"]
```

## 6. Edge Cases & Known Limitations

1. **Key-Challenge Leaves Stale `publishEligible = true` (`QB-013`):** In `ai-enrichment.service.ts:609-616`, when `KEY_DISPUTED` triggers on an `APPROVED` question, it updates `contentVerified: false` without setting `publishEligible: false`! Thus `publishEligible` becomes inconsistent with `computePublishEligible(status, false, licenceStatus)` until another edit/review runs.
2. **Practice-Only `StudentAiController` Block (`QB-012`):** Contrary to `PROGRESS.json` `F-20`, `StudentAiController.assertQuestionAccess` (`ai.controller.ts:333-389`) only checks `Attempt` and published `TestSeries` enrollment — it **never** checks `PracticeSession`! Students practicing standalone `publishEligible` questions get `403` on `/v1/student/ai/explain/:id` or `/hint/:id` (though `PracticeController` serves pre-stored `solutionDetails.hints` via `/v1/practice/sessions/:id/hint` when enriched).
3. **No Caching of Student AI Responses:** `StudentAiController.explain` calls live Coarena completions on every request without reading/persisting `Question.solutionDetails`.
4. **Translation Approve vs Direct Edit Asymmetry:** `QuestionEnrichment.tsx` approval preserves `Question.status === 'APPROVED'`, whereas editing Hindi text in `QuestionEditor.tsx` triggers `QuestionsService.update`, demoting an `APPROVED` question to `'IN_REVIEW'` and setting `publishEligible = false`.
5. **Hindi Rich Blocks Location:** `QuestionTranslation` stores `contentBlocks`, `solutionBlocks`, and `solutionDetails` in Postgres (`schema.prisma:708-712`), NOT `Question`, and `reviewTranslation` (`1286-1301`) copies ONLY `text` (`textHi`), `solutionText` (`solutionHi`), and `optionsJson` (`Option.textHi`) onto `Question` — `QuestionTranslation.solutionDetails` / `contentBlocks` remain unread by `AttemptsService` (`PaperQuestion` has no Hindi block fields).

## 7. Verification Status

- `ai-enrichment.spec.ts`, `ai.controller.spec.ts`, `ai.service.spec.ts` passed (mocked LLM & Prisma).
- `hindi-solution-pilot-20261117/pilot-quality-checks.json` shows `18` offline sample items checked (`16` draft candidates, `2` holds), `expert_review_completed: false`, `full_corpus_started: false`.

## 8. Related Documents

- [QUESTION-FORMATS.md](./QUESTION-FORMATS.md)
- [CONTENT-PUBLICATION.md](./CONTENT-PUBLICATION.md)
- [QUESTION-BANK-INTEGRATION-MATRIX.md](./QUESTION-BANK-INTEGRATION-MATRIX.md)
