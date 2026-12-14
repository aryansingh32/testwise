# Question Formats, Structured Content Blocks & AnswerSpec

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty — uncommitted `content-blocks.ts`, `schemas.ts`, `import.service.ts` `normalizeAnswerSpec`, `build_v5_bank.py`, and `QuestionEditor.tsx`.

---

## 1. Scope & Investigation Methodology

Complete audit of all supported question formats (`QuestionType`), ordered rich content block schemas (`ContentBlock[]`), pedagogical explanation structure (`SolutionDetails`), and 7-kind answer specification schemas (`AnswerSpec`) across `@testwise/shared`, Python v5 corpus outputs, import normalizers, local PostgreSQL, and Admin UI.

## 2. Source Files Inspected

- `packages/shared/src/enums.ts` (25–304)
- `packages/shared/src/content-blocks.ts` (1–220)
- `packages/shared/src/schemas.ts` (172–244)
- `apps/api/src/questions/import.service.ts` (106–211)
- `apps/api/src/questions/import-jobs.service.ts` (1099–1409)
- `scripts/question-data/build_v5_bank.py` (203–382, 417–680)
- `apps/admin/src/pages/QuestionEditor.tsx` (1260–1877, 3759–4835)
- Local Postgres `Question.type` & `Question.answerSpec->>'kind'` SQL audit (`localhost:5433`)

## 3. Actual Implementation Description

**Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (Shared + API + DB + Admin) / `PARTIALLY_IMPLEMENTED` (Mobile only renders legacy single numeric & MCQ text) | **Confidence:** `HIGH`

Every question uses two complementary axes:
1. **Structural `QuestionType` (`enums.ts:25-30`):** `'MCQ_SINGLE' | 'MCQ_MULTI' | 'NUMERIC'`.
2. **Typed Rich Format (`ContentBlock[]` + `AnswerSpec` + `SolutionDetails` + optional `QuestionPassage`):** Replaces flat plain-string + single-URL limits with ordered multi-block payloads and 7 typed grading rules.

## 4. Detailed Functionality

### 4.1 Question Types & Measured Corpus Counts

| `QuestionType` | Shared `AnswerSpec` Kind(s) | Options Constraints (`schemas.ts:202-242`) | v5 JSONL Count | Local DB Total (`83,420`) |
| --- | --- | --- | ---: | ---: |
| `MCQ_SINGLE` | `SINGLE` (Note: `questions.jsonl` calls this `MCQ_SINGLE`) | 2–6 options (`A..F`), `correctLabels.length === 1` | 75,147 | 77,268 (`74,385` `answerSpec` + `2,883` legacy `null`) |
| `MCQ_MULTI` | `MULTI` (Note: `questions.jsonl` calls this `MCQ_MULTI`) | 2–6 options (`A..F`), `correctLabels.length >= 1` | 841 | 992 (`824` `answerSpec` + `168` legacy `null`) |
| `NUMERIC` | `NUMERIC_EXACT`, `NUMERIC_TOLERANCE`, `NUMERIC_RANGE`, `NUMERIC_MULTI`, `NUMERIC_DISJOINT` | 0 options required | 4,926 (`EXACT` 4,453, `RANGE` 464, `MULTI` 7, `DISJOINT` 2) | 5,160 (`EXACT` 4,445, `RANGE` 463, `MULTI` 7, `DISJOINT` 2, legacy `null` 243) |

### 4.2 Ordered `ContentBlock[]` Schema (`packages/shared/src/content-blocks.ts:5-73`)

Six discriminated block types (`contentBlockSchema`, with non-recursive `leafContentBlockSchema` inside passages):

| `type` | Required Fields | Optional Fields | Intended Use |
| --- | --- | --- | --- |
| `text` | `text: string` | `html?: string`, `format?: 'plain' \| 'markdown' \| 'html'` | Prose, paragraphs, inline `$...$` LaTeX, sanitized safe HTML (`<p>`, `<ul>`, `<ol>`, `<li>`, `<table>`, `<b>`, `<sup>`, etc.) |
| `math` | `latex: string` | `display?: boolean` | Standalone inline/block equations or `\begin{bmatrix/array/aligned/cases}` environments |
| `image` | `url: string` (min 1) | `assetId?: string`, `alt?: string`, `caption?: string`, `width?: int`, `height?: int` | Diagrams & figures; supports multi-image stems, option figures, and multi-image solutions |
| `table` | `rows: string[][]` | `headers?: string[]`, `caption?: string` | Structured tabular matrices/data; each cell renders inline `MathText` |
| `code` | `code: string` | `language?: string` | Monospace programming snippets (GATE CSE/DA C/Python/SQL) |
| `passage` | `body: string` | `title?: string`, `blocks?: LeafContentBlock[]` | Inline callouts / comprehension passages (`PassageContentBlock`) |

### 4.3 Seven-Kind `AnswerSpec` Discriminated Union (`content-blocks.ts:122-197`)

1. `SINGLE`: `{ kind: 'SINGLE', correctLabel }`
2. `MULTI`: `{ kind: 'MULTI', correctLabels: string[] }` (min 1)
3. `NUMERIC_EXACT`: `{ kind: 'NUMERIC_EXACT', value: number, unit?: string }`
4. `NUMERIC_TOLERANCE`: `{ kind: 'NUMERIC_TOLERANCE', value: number, tolerance: number >= 0, unit?: string }`
5. `NUMERIC_RANGE`: `{ kind: 'NUMERIC_RANGE', min: number, max: number, inclusive?: boolean, unit?: string }` (validated `max >= min`)
6. `NUMERIC_MULTI`: `{ kind: 'NUMERIC_MULTI', values: number[], tolerance?: number >= 0, unit?: string }` (min 1)
7. `NUMERIC_DISJOINT`: `{ kind: 'NUMERIC_DISJOINT', ranges: Array<{ min, max, inclusive? }>, unit?: string }` (validated `max >= min` per interval)

### 4.4 `SolutionDetails` Pedagogical Structure (`content-blocks.ts:79-118`)
- `stepByStep`: `Array<{ stepNumber: int > 0, title?, content, blocks? }>`
- `shortcutMethod`: `{ title?, content, blocks?, timeSavedSec?: 0..3600 } | null`
- `conceptAndFormula`: `{ summary, keyFormulas: string[], chapterTopicNote? } | null`
- `whyOthersIncorrect`: `Partial<Record<'A'|'B'|'C'|'D'|'E'|'F', string>> | null`
- `commonMistakes`: `string[]`
- `hints`: `Array<{ level?: 1|2|3, text, blocks? }>`

### 4.5 Comprehension Groups (`QuestionPassage`)
- Linked via `Question.passageId` (`schema.prisma:500`). Supports EN/HI `title`, `body`, `contentBlocks`, and **`contentBlocksHi`** (`schema.prisma:476-477`). Currently `0` passages exist in `questions.jsonl` and local Postgres.

## 5. Data Flow & Format Bridging (`build_v5_bank.py` -> DB)

```mermaid
flowchart LR
  V5["questions.jsonl\nkind: MCQ_SINGLE / MCQ_MULTI\nDISJOINT.intervals[]"] --> NORM["import.service.ts:normalizeAnswerSpec()\nMCQ_SINGLE->SINGLE, MCQ_MULTI->MULTI\nintervals->ranges, tol>0->NUMERIC_TOLERANCE"]
  NORM --> ZOD["answerSpecSchema.safeParse()"]
  ZOD --> PG["Postgres Question.answerSpec (JSONB)\n+ legacy correctLabels/correctNumeric/numericTolerance"]
```

- **Important normalization in `normalizeAnswerSpec` (`import.service.ts:106-210`):**
  - Maps `MCQ_SINGLE -> SINGLE` and `MCQ_MULTI -> MULTI`.
  - Upgrades `NUMERIC_EXACT` with `tolerance > 0` automatically to `NUMERIC_TOLERANCE`.
  - Translates `NUMERIC_DISJOINT.intervals` emitted by `build_v5_bank.py:378` into `NUMERIC_DISJOINT.ranges`.
  - Constructs an `AnswerSpec` from legacy `(type, correctLabels, correctNumeric, numericTolerance)` when raw `answerSpec` is absent (`186-199`).

## 6. Dependencies & Configuration

- Shared across API (`QuestionsService`, `ImportService`, `ImportJobsService`, `AttemptsService`, `PracticeService`, `IntelligenceService`, `AiEnrichmentService`) and Admin UI (`QuestionEditor.tsx`, `QuestionContentRenderer.tsx`, `Questions.tsx`).
- Mobile (`apps/mobile/src/app/exam/[attemptId].tsx:665-677`, `duels/play.tsx`) ignores `answerSpec` (`unit`, `NUMERIC_MULTI`) and `contentBlocks`, reading only single `numericValue` and flat option strings.

## 7. Edge Cases & Known Limitations

1. **Schema Divergence Between v5 JSONL & Zod (`QB-011`):** Direct ingestion of `data/question-bank-v5/questions.jsonl` bypassing `normalizeAnswerSpec` would fail `answerSpecSchema` due to `MCQ_SINGLE`/`MCQ_MULTI` and `DISJOINT.intervals`. (`ImportJobsService` always routes through `normalizeAnswerSpec`.)
2. **Legacy Baseline `3,294` Rows Have `answerSpec = NULL`:** All `3,294` pre-v5 DB questions rely on fallback conversion in `scoring.ts` / `intelligence.service.ts` rather than persisted JSONB `answerSpec`.
3. **Option-Text Requirement Exception (`schemas.ts:194-200`):** Options can now leave `textEn` empty *if* `imageUrl` or non-empty `contentBlocks` is provided — enabling pure image-option questions (`4,150` DB options have `imageUrl`).

## 8. Verification Status

- `answerSpecSchema`, `contentBlockSchema`, and `solutionDetailsSchema` verified via Jest (`scoring.spec.ts`, `import.service.spec.ts`, `import-jobs.spec.ts`, `practice.spec.ts` — all passed).
- `build_v5_bank.py` numeric range/multi/disjoint parser verified in `test_build_v5_bank.py` (`Ran 5 tests OK`).
- Local Postgres `"answerSpec"->>'kind'` verified: `SINGLE` (`74,385`), `NUMERIC_EXACT` (`4,445`), `(null)` (`3,294`), `MULTI` (`824`), `NUMERIC_RANGE` (`463`), `NUMERIC_MULTI` (`7`), `NUMERIC_DISJOINT` (`2`).

## 9. Related Documents

- [QUESTION-SCHEMA.md](./QUESTION-SCHEMA.md)
- [RICH-CONTENT-RENDERING.md](./RICH-CONTENT-RENDERING.md)
- [ANSWER-AND-GRADING-ENGINE.md](./ANSWER-AND-GRADING-ENGINE.md)
- [LEGACY-COMPATIBILITY.md](./LEGACY-COMPATIBILITY.md)
