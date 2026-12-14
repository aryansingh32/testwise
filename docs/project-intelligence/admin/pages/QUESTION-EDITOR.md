# Admin Page: Question Editor (`/questions/new`, `/questions/:id`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present; investigation strictly read-only on application code)

---

## 1. Scope & Investigation Methodology

This document records the complete code-verified behavior of Testwise's primary question authoring, translation, mathematical/rich-block editing, psychometric metadata, provenance/licensing, four-eyes editorial review, relation linking, and version inspection workspace at `/questions/new` and `/questions/:id`.

Investigation followed the frontend form hydration (`fromApi`), block editors (`ContentBlocksBuilder`, `TableBlockEditor`), client-side answer/solution serialization (`buildAnswerSpec`, `buildSolutionDetails`, `toPayload`), Zod validation (`submit`), API client transport (`questionBankApi`), and backend persistence/review guards (`AdminQuestionsController`, `QuestionsService`).

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Line Ranges | Role |
| :--- | :---: | :--- | :--- |
| `apps/admin/src/pages/QuestionEditor.tsx` | 5,456 | `1-5456` (full, 10 chunks) | Main editor UI, subcomponents, serializers, validation, workflow actions |
| `apps/admin/src/components/QuestionContentRenderer.tsx` | 1,158 | `1-1158` (full, 2 chunks) | Live sticky preview (`QuestionFullPreview`), `ContentBlock[]` & math rendering |
| `apps/admin/src/lib/question-bank.ts` | 1,023 | `1-1023` (full, 2 chunks) | Typed API client (`questionBankApi`), `QuestionBankItem` DTOs |
| `apps/api/src/questions/questions.controller.ts` | 528 | `1-528` (full) | `AdminQuestionsController`, `adminQuestionInputSchema`, RBAC guards |
| `apps/api/src/questions/questions.service.ts` | 1,732 | `1-1732` (full, 3 chunks) | `QuestionsService` persistence, extended relation sync, review & versioning |
| `apps/api/src/ai/ai.controller.ts` | 447 | `1-400` | `AdminAiController` (`POST /v1/admin/ai/enhance-question`) |
| `apps/api/src/ai/ai-enrichment.service.ts` | 1,642 | `1-1642` (full, 3 chunks) | AI question enhancement logic |

---

## 3. Page Architecture & Permissions

- **Routes:** `/questions/new` (draft creation) and `/questions/:id` (edit, review, relation management, version inspection).
- **UI Permission & Lock Gates (`QuestionEditor.tsx:2638-2639, 3043`):**
  - `canWrite = can('content.write')`
  - `canReview = can('content.review')`
  - `readOnly = !canWrite || q?.status === 'RETIRED'`
  - All five form sections are wrapped inside `<fieldset disabled={readOnly}>` (`QuestionEditor.tsx:3136-5039`), locking content mutation when the admin lacks `content.write` or when an existing question has `status === 'RETIRED'`.
  - Editorial workflow actions (`Review Gate & Workflow`, `RelatedQuestionsPanel`, `Version History`) sit **outside** the disabled fieldset (`QuestionEditor.tsx:5058-5273`), allowing `REOPEN` on a `RETIRED` question without unlocking stale form state directly (`QuestionEditor.tsx:5058-5273`).
- **Backend RBAC & Four-Eyes Segregation (`questions.controller.ts:400,485`; `questions.service.ts:1675-1679`):**
  - Question CRUD endpoints guard with `@RequirePermission(CONTENT_WRITE)` (or read guard for `GET`).
  - `POST /v1/admin/questions/review` and `POST /v1/admin/questions/:id/review` specify `@RequirePermission(CONTENT_WRITE)` at the controller guard (`questions.controller.ts:400,485`) and enforce `hasPermission(admin.role, 'content.review')` programmatically inside `QuestionsService.review` for `APPROVE`, `REJECT`, and `RETIRE` actions (`questions.service.ts:1675-1679`).
  - Self-approval is blocked for non-`SUPER_ADMIN` authors (`q.createdById === admin.id && admin.role !== 'SUPER_ADMIN'`, `questions.service.ts:1675-1679`).
- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence:** `HIGH`).

---

## 4. Internal Component & Helper Architecture

All helper functions and modal dialogs live inside `QuestionEditor.tsx`:

| Symbol | Line Range | Responsibility | Status / Confidence |
| :--- | :---: | :--- | :--- |
| `NumericSpecMode` | `:88` | Union `'EXACT' \| 'RANGE' \| 'MULTI' \| 'DISJOINT'` for numeric answer key modes | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `FormState` | `:149-194` | Full client editor state (taxonomy, multi-exam `classifications`, EN/HI stems, `ContentBlock[]`, options, `NumericSpec`, `solutionDetails`, provenance) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `UploadedAssetMeta` | `:196-204` | Client-captured `{ sha256, width, height, mimeType, sizeBytes, url }` metadata | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `uploadQuestionImageWithMeta` | `:385-400` | Computes SHA-256 + `createImageBitmap`/Image dimensions, uploads file to `/v1/admin/questions/images` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `normalizeLoadedBlocks` | `:402-427` | Converts legacy `callout` blocks into `passage` blocks during API hydration | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `fromApi` | `:505-635` | Maps `QuestionBankItem` (EN/HI stems, `translations`, `answerSpec`, `solutionDetails`, `classifications`) into `FormState` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `buildAnswerSpec` | `:637-801` | Serializes UI selections into `SINGLE`, `MULTI`, `NUMERIC_EXACT`, `NUMERIC_TOLERANCE`, `NUMERIC_RANGE`, `NUMERIC_MULTI`, or `NUMERIC_DISJOINT` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `buildSolutionDetails` | `:803-874` | Compiles `steps`, `shortcut`, `conceptFormula`, `whyOthersIncorrect`, `commonMistakes`, and `hints` (L1–L3) | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `toPayload` | `:876-1047` | Assembles create/update body including optional `translations[]`, `classifications[]`, and create-only `assets[]` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `SegmentedTabBar` | `:1049-1109` | Reusable EN / HI / mode tab switcher | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `LedgerSection` | `:1111-1145` | Numbered collapsible/framed section wrapper for the 5 editor sections | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `NativeModalDialog` | `:1147-1258` | Accessible modal dialog wrapper used by editor sub-modals | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `ContentBlocksBuilder` | `:1260-1713` | Block editor (`text` plain/markdown/html, `math` inline/display w/ live `MathText`, `image`, `table`, `code`, `passage`); compact option mode hides `table`/`code`/`passage` (`:1679,1699`); includes `Sync starter blocks from text` (`parseLegacyRichText`) and reorder arrows | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `TableBlockEditor` | `:1715-1876` | Grid editor with caption, header toggle, `+ Col`, `- Col`, `+ Row`, and delete row controls | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `PassageCreateDialog` | `:1878-2023` | Validates with `questionPassageSchema`, posts via `questionBankApi.createPassage` (`POST /v1/admin/questions/passages`), shows live English preview | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `AiEnhanceConfirmDialog` | `:2025-2246` | Displays field-by-field diff of AI output from `POST /v1/admin/ai/enhance-question`; auto-checks only missing fields; selectively applies `textHi`, `options`, `correctLabels`, `solutionEn`, `solutionHi`, `tags`, `difficulty` | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `VersionInspectorDialog` | `:2248-2340` | Fetches `GET /v1/admin/questions/:id/versions/:version`, renders `QuestionFullPreview` alongside raw snapshot JSON | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| `RelatedQuestionsPanel` | `:2342-2601` | Lists outgoing (`relationsFrom`) & incoming (`relationsTo`) links, searches questions (min 2 chars), creates (`POST /v1/admin/questions/:id/relations`) and removes (`DELETE /v1/admin/questions/:id/relations/:relationId`) relations | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |

---

## 5. Five Editor Form Sections (`QuestionEditorPage`, `:2603-5456`)

### Header & Status Banners (`:3083-3132`)
- Displays `version`, `updatedAt`, warning note when `status === 'APPROVED'` ("Saving edits returns status to review"), four status pills (`status`, `contentVerified`, `licenceStatus`, `Publish-Eligible` / `Gated`), `reviewerNote` callout banner (`:3119-3126`), and `RETIRED` read-only lock banner (`:3128-3132`).

### Section 1: Classification & Hierarchy (`:3138-3590`)
- Primary fields: `type` (`SINGLE_CHOICE` / `MULTI_CHOICE` / `NUMERIC` / `COMPREHENSION` / etc.), `difficulty`, `refId`, `classLevel` (`1–12`), and cascading taxonomy selects (`examId -> subjectId* -> chapterId -> topicId -> subtopicId`).
- Multi-exam `classifications[]` table: dynamically add/remove rows with `examId`, `subjectId*`, `chapterId`, `topicId`, `subtopicId`, `status`, `evidence`, and `isPrimary` toggle. Existing `classifications` from the API are preserved untouched on save unless `classificationsTouched` becomes true.
- Comprehension passage selector (`:3515-3589`): search/link existing `QuestionPassage` records or open `PassageCreateDialog` (`+ New Passage`).

### Section 2: Prompt & Rich Content Blocks (`:3593-3757`)
- `Enhance with AI` button triggers `POST /v1/admin/ai/enhance-question` and opens `AiEnhanceConfirmDialog`.
- Side-by-side / tabbed EN & HI stem textareas (`text`, `textHi`), legacy `imageUrl` upload via `uploadQuestionImageWithMeta`, and `EN | HI` `ContentBlocksBuilder` (`contentBlocks`, `hiContentBlocks`, `:3735-3748`).

### Section 3: Options & Answer Key / Numeric AnswerSpec & Scoring (`:3760-4250`)
- When `type === 'NUMERIC'`: exposes `NumericSpecMode` switcher (`EXACT` with tolerance, `RANGE`, `MULTI`, `DISJOINT`) plus optional `unit`.
- For option-based types: 2–6 options (`A–F`) with correct-key checkbox/radio toggles, EN/HI option text, direct option image upload (auto-updating or appending an `image` block inside that option's `contentBlocks`), and collapsible `Option Blocks` (`ContentBlocksBuilder` in compact mode, omitting `table`/`code`/`passage` at `:1679,1699`).
- Scoring & metadata inputs: `marks`, `negativeMarks`, `expectedTimeSec` (`1–3600`), `sourceDifficulty`, `estimatedDifficulty`, `tags` (`CsvInput`, max 20), and `misconceptionTags` (`CsvInput`, max 30).

### Section 4: Solution & Pedagogical Intelligence (`:4253-4834`)
- EN & HI solution textareas (`solution`, `solutionHi`), legacy `solutionImageUrl` upload, and `EN | HI` solution `ContentBlocksBuilder` (`solutionBlocks`, `hiSolutionBlocks`, `:4359-4372`).
- Collapsible 6-tab `solutionDetails` builder (`Steps`, `Shortcut`, `Concept & Formula`, `Why Others Incorrect` [mapped across editable option keys `A..max(4, options.length)`], `Mistakes`, and `Hints` L1/L2/L3).

### Section 5: Provenance, Licence & Empirical Telemetry (`:4837-5038`)
- Editable compliance controls: `source`, `licence`, `licenceStatus`, and `contentVerified` toggle.
- Read-only telemetry & gate panel (for existing questions): 3-point Publication Gate status, `empiricalDifficulty`, `attemptCount`, `empiricalAccuracy`, `avgTimeSec`, plus read-only cards displaying linked `Provenance Sources` (`sources`), `Verified Assets` (`assets`), and `Translations` (`translations`).

### Sticky Right Preview Pane (`:5277-5317`)
- Renders live `<QuestionFullPreview>` (`QuestionContentRenderer.tsx:802-1158`) with `EN | HI | Both` language mode switcher and `Show Solution` toggle reflecting unsaved edits in real time.

---

## 6. Validation, Data Flow & Backend Sync

```mermaid
flowchart LR
    Edit["QuestionEditorPage FormState"] --> Val["submit() (:2781-2848): subjectId + buildAnswerSpec + answerSpecSchema + solutionDetailsSchema + expectedTimeSec + questionSchema"]
    Val --> Pay["toPayload() (:876-1047): base fields + optional translations[HI] + classifications + new-only assets"]
    Pay --> API["POST /v1/admin/questions OR PATCH /v1/admin/questions/:id"]
    API --> SrvVal["Server adminQuestionInputSchema (questions.controller.ts:103-197)"]
    SrvVal --> Svc["QuestionsService create/update -> syncExtendedRelations (:1532-1571) & version snapshot"]
    Svc --> Gate["If was APPROVED on PATCH: reset status='IN_REVIEW', publishEligible=false (:1640-1643)"]
```

- **Sticky Preview Renderer (`QuestionContentRenderer.tsx:464-528, 558-616, 635-796, 802-1158`):**
  - `QuestionContentRenderer` renders `ContentBlock[]` (and legacy `callout` blocks), merges inline `text` + `math` runs, falls back to `parseLegacyRichText` when blocks are absent, deduplicates `fallbackImageUrl`/`extraImages`, and attaches click-to-zoom `ImageZoomDialog`.
  - `formatAnswerSpecSummary` formats `NUMERIC_*` specs cleanly; `SolutionDetailsSection` renders all 6 structured pedagogical sections.
- **Review & Lifecycle Actions (`:5058-5273`):**
  - `Create Draft` / `Save Changes`
  - `Delete Question` confirmation modal (permitted only in `DRAFT` or `REJECTED` status)
  - `Review Gate & Workflow`: optional `reviewNote`, `Submit for Review` (`SUBMIT`), `Verify Content` (`bulkLicence`), `Approve` (`APPROVE`), `Reject` modal (`REJECT`, min 3 chars note), `Retire` (`RETIRE`), and `Reopen as Draft` (`REOPEN`, works even when `RETIRED`).

---

## 7. Confirmed Findings, Mismatches & Edge Cases (`ADM-012`)

1. **`ADM-012a` — Silent Drop of Hindi Rich Blocks When `textHi` Is Blank (`PARTIALLY_IMPLEMENTED` / Data Loss Risk, Confidence: `HIGH`):**
   - `ContentBlocksBuilder` allows authors to construct `hiContentBlocks` (`QuestionEditor.tsx:3735-3748`) and `hiSolutionBlocks` (`:4359-4372`), and `QuestionsService.syncExtendedRelations` (`questions.service.ts:1532-1571`) persists `t.contentBlocks` and `t.solutionBlocks` onto `QuestionTranslation` when `translations[]` is supplied.
   - However, `toPayload` (`QuestionEditor.tsx:911-933, 1013, 1017`) gates emitting the `HI` entry inside `translations[]` on `f.textHi.trim()` being non-empty (`!hiTextTrimmed`). If an editor builds Hindi blocks (`hiContentBlocks` or `hiSolutionBlocks`) without typing plain `textHi`, `translations` is sent as `undefined` and the Hindi rich blocks are **silently discarded on save**.

2. **`ADM-012b` — `QuestionAsset` Records Captured Only on Initial Create (`PARTIALLY_IMPLEMENTED`, Confidence: `HIGH`):**
   - `uploadQuestionImageWithMeta` (`QuestionEditor.tsx:385-400`) computes SHA-256 checksums and pixel dimensions on every image upload.
   - However, `toPayload` (`QuestionEditor.tsx:954-996`) populates `assets` (`newAssetsPayload`) **only when `isNew === true`**. Images uploaded later while editing an existing question update `imageUrl`, `solutionImageUrl`, or block `url` fields, but do **not** register new `QuestionAsset` audit/provenance rows.

3. **`ADM-012c` — Client vs Server Validation Split (`PARTIALLY_IMPLEMENTED`, Confidence: `HIGH`):**
   - Client `submit()` (`QuestionEditor.tsx:2781-2848`) validates base fields against `questionSchema.safeParse(payload)`, which does not enforce `adminQuestionExtrasSchema` (`classifications`, `translations`, `assets`); validation of extended relations is deferred to server-side `adminQuestionInputSchema` (`questions.controller.ts:103-197`).

4. **`ADM-012d` — Saving Approved Question Reverts Editorial State (`IMPLEMENTED_SOURCE_VERIFIED`, Confidence: `HIGH`):**
   - Although the header warns editors (`QuestionEditor.tsx:3083-3108`), saving any modification to an `APPROVED` question unconditionally resets `status = 'IN_REVIEW'` and recomputes `publishEligible = false` in `QuestionsService` (`questions.service.ts:1640-1643`), requiring four-eyes re-approval before re-entering the live pool.

---

## 8. Related Documents

- [CONTENT-MANAGEMENT.md](../CONTENT-MANAGEMENT.md)
- [QUESTIONS.md](./QUESTIONS.md)
- [QUESTION-QUEUES.md](./QUESTION-QUEUES.md)
- [QUESTION-ENRICHMENT.md](./QUESTION-ENRICHMENT.md)
- [QUESTION-ANALYTICS.md](./QUESTION-ANALYTICS.md)
- [IMPORT.md](./IMPORT.md)
- [ADMIN-PERMISSIONS.md](../ADMIN-PERMISSIONS.md)
