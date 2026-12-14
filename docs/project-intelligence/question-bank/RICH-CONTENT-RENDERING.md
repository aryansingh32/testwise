# Rich Content Parsing & Multi-Client Rendering

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty — uncommitted shared parser/sanitizer (`content-blocks.ts`) and Admin KaTeX/Block renderer (`MathText.tsx`, `QuestionContentRenderer.tsx`); mobile still on legacy `math.ts`.

---

## 1. Scope & Investigation Methodology

Compares rich math, LaTeX environment, HTML, table, code, passage, and multi-image rendering across the shared AST parser (`@testwise/shared`), Web Admin panel (`apps/admin`), and Student Mobile app (`apps/mobile`).

## 2. Source Files Inspected

- `packages/shared/src/content-blocks.ts` (315–737)
- `apps/admin/src/components/MathText.tsx` (1–470)
- `apps/admin/src/components/QuestionContentRenderer.tsx` (1–1158)
- `apps/admin/src/lib/api.ts` (1–650) & `apps/admin/src/index.css` (1–196)
- `apps/mobile/src/lib/math.ts` (1–42)
- `apps/mobile/src/lib/api.ts` (138–148 `resolveMediaUrl`)
- `apps/mobile/src/components/ReviewItem.tsx` (1–81)
- `apps/mobile/src/app/exam/[attemptId].tsx` (653–703)
- `apps/mobile/src/app/duels/play.tsx` (262–321)

## 3. Actual Implementation Description

| Surface / Renderer | Status Tag | Confidence | Capabilities & Limitations |
| --- | --- | --- | --- |
| **Shared Math/HTML Parser (`packages/shared`)** | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` | `parseMathSegments`, `sanitizeSafeHtml`, `parseLegacyRichText` (`content-blocks.ts:323-737`) |
| **Admin KaTeX Math (`MathText.tsx`)** | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` | KaTeX v0.19.0 + HTML Sanitizer (`Element.setHTML` fallback React DOM parser) |
| **Admin Block & Preview (`QuestionContentRenderer.tsx`)** | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` | Renders all 6 `ContentBlock` types, `QuestionPassage`, option images/blocks, `<dialog>` lightbox, `SolutionDetails` |
| **Mobile Exam & Review (`exam/[attemptId].tsx`, `ReviewItem.tsx`)** | `LEGACY` / `PARTIALLY_IMPLEMENTED` | `HIGH` | Uses regex Unicode `formatMath()`; ignores `contentBlocks`, `solutionBlocks`, `solutionDetails`, option images, `passage` |
| **Mobile Duels (`duels/play.tsx`)** | `LEGACY` / `BROKEN` (relative media) | `HIGH` | Uses `formatMath()`; passes raw `q.imageUrl` **without `resolveMediaUrl()`** at line 281 (`QB-005`) |

## 4. Detailed Functionality

### 4.1 Shared Math Tokenizer & Sanitizer (`packages/shared/src/content-blocks.ts`)
- **`parseMathSegments(text)` (lines `406-569`):**
  - Recognizes 5 delimiter forms: `$$...$$` (display), `$...$` (inline), `\[...\]` (display), `\(...\)` (inline), and nested `\begin{env}...\end{env}` environments (`findMatchingEnvEnd`, `367-386`).
  - Handles backslash escapes (`\$`, `isEscaped`) and guards currency prose (`$10`, `($10)-($20)`, `looksLikeCurrencyProse`, lines `388-400`) so `$10 and $20` does not turn `and` into math italics.
- **`sanitizeSafeHtml(html)` (lines `323-342`):**
  - 5-pass loop stripping null bytes, `<script>/<style>/<iframe>/...`, `on*=`, `style=`, `javascript:/vbscript:/data:text/html`, keeping only allow-listed tags (`b`, `strong`, `i`, `em`, `u`, `sub`, `sup`, `code`, `pre`, `ul`, `ol`, `li`, `table`, `thead`, `tbody`, `tr`, `th`, `td`, `br`, `p`, `span`) and sanitized `colspan`/`rowspan` attributes on `td`/`th`.
- **`parseLegacyRichText(input, images?)` (lines `570-737`):** Splits legacy strings + image URLs into typed `ContentBlock[]` (`text`, `math`, `image`, `table`).

### 4.2 Admin Web Renderer (`MathText.tsx` & `QuestionContentRenderer.tsx`)
- **`MathText.tsx` (470 lines):**
  - `renderKatexHtml` (`71-83`): calls `katex.renderToString(latex, { displayMode, throwOnError: false, strict: 'ignore', output: 'htmlAndMathml' })`.
  - When HTML tags are detected (`LIKELY_HTML_TAG_RE`), masks math segments with Private Use Area sentinel tokens (`\uE000TW_MATH_<idx>\uE001`), runs `sanitizeSafeHtml`, checks `Element.prototype.setHTML` / Sanitizer API when available, and parses sanitized DOM into React elements (`parseSafeHtmlToReact`, `271-377`), hydrating masked math tokens back into `KatexNode` components inside HTML tables, bold tags, lists, etc.
- **`QuestionContentRenderer.tsx` (1158 lines):**
  - Renders `ContentBlock[]` cleanly; falls back to `parseLegacyRichText(fallbackText, fallbackImages)` when `blocks` are null/empty.
  - Supports inline text/math flow (`isInlineFlowBlock`), zoomable images with accessible native `<dialog>` lightbox (`ImageZoomDialog`, `62-140`), multi-column `table` blocks with per-cell `MathText`, `code` blocks, `callout`/`passage` cards, and `QuestionFullPreview` (`802-1158`) rendering EN/HI/Both language views, `formatAnswerSpecSummary`, option images/blocks, and full `SolutionDetailsSection` (`635-801`).

### 4.3 Student Mobile Legacy Renderer (`apps/mobile/src/lib/math.ts`)
- **`formatMath(text)` (lines `39-42`):** Only runs `.replace(/\$([^$]+)\$/g, (_, tex) => convert(tex))` with 5 regex iterations mapping `^`/`_` to Unicode superscripts/subscripts and `\frac` to `a⁄b`.
- **Critical Gaps vs Corpus:**
  - Fails on `$$...$$` display blocks (empty `$` captures leave literal `$`), `\(...\)`, `\[...\]`, `\begin{bmatrix/array/aligned/cases}` (strips `\begin{...}`/`\end{...}` completely into flat space-separated tokens, line 34!), `\frac{a+b}{c+d}` nested braces beyond 5 flat regex loops, HTML `<table>`/`<sub>`/`<sup>` tags, and currency `$10 ... $20` prose!
  - Neither `exam/[attemptId].tsx`, `duels/play.tsx`, nor `ReviewItem.tsx` imports `contentBlocks`, `solutionBlocks`, `solutionDetails`, `passage`, or option `imageUrl` (`QB-004`).
  - `duels/play.tsx:281` renders `<Image source={{ uri: q.imageUrl }} />` directly without `resolveMediaUrl(q.imageUrl)` (`QB-005`), whereas `exam/[attemptId].tsx:660` and `ReviewItem.tsx:53` correctly call `resolveMediaUrl(q.imageUrl)` to rewrite `/uploads/...` or dev `localhost` URLs against `API_URL`. Notice `duels/play.tsx:292-298` doesn't render `o.imageUrl` either!

## 5. Data Flow & Control Flow

```mermaid
flowchart TD
  IN["Raw Stem / ContentBlock[]"] --> SH{"Client Environment"}
  SH -- "apps/admin (Wave 6)" --> MT["parseMathSegments + sanitizeSafeHtml\n+ KaTeX 0.19.0 + Lightbox Dialog"]
  SH -- "apps/mobile (Legacy)" --> FM["formatMath(): single-regex $...$\n-> Unicode string (no KaTeX/HTML/Blocks)"]
```

## 6. Dependencies & Configuration

- **Admin CSS/Fonts (`apps/admin/src/index.css`):** Imports KaTeX styles (`katex/dist/katex.min.css` in `main.tsx`) and `.hindi` Devanagari styling.
- **Media URL Resolution:** Both `apps/admin/src/lib/api.ts` (`resolveMediaUrl`) and `apps/mobile/src/lib/api.ts:139-147` (`resolveMediaUrl`) normalize `/uploads/...` relative paths against configured API base URLs (except `duels/play.tsx:281` which omits the call).

## 7. Verification Status & Known Limitations

- `MathText` / `QuestionContentRenderer` typecheck cleanly (`ADMIN_TYPECHECK_OK`).
- `parseMathSegments` & `sanitizeSafeHtml` live in `packages/shared` (no dedicated standalone Jest spec in `packages/shared` itself, exercised indirectly by `apps/api` tests & admin typecheck).
- Mobile Wave 8 WebView/Tier-1/Tier-2 hybrid renderer (`QuestionContentRenderer.tsx` in `apps/mobile`) does not exist yet.

## 8. Related Documents

- [QUESTION-FORMATS.md](./QUESTION-FORMATS.md)
- [QUESTION-BANK-INTEGRATION-MATRIX.md](./QUESTION-BANK-INTEGRATION-MATRIX.md)
- [LEGACY-COMPATIBILITY.md](./LEGACY-COMPATIBILITY.md)
