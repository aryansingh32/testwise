# Question Bank Integration Matrix (Across All Student & Admin Flows)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty — backend API (`apps/api`) and admin UI (`apps/admin`) updated for v5; student mobile (`apps/mobile`) deferred to Wave 8.

---

## 1. Scope & Investigation Methodology

End-to-end integration matrix tracing **every** user-facing and admin workflow that touches Question Bank data across Database, Backend API, Web Admin, and Mobile Client — explicitly surfacing every gate, renderer, grading, and deep-link boundary.

## 2. Source Files Inspected

- Backend: `practice.{controller,service}.ts`, `intelligence.service.ts`, `attempts.service.ts`, `scoring.ts`, `tests.service.ts`, `tournaments.service.ts`, `duels.{controller,service,gateway}.ts`, `paid-duels.service.ts`, `questions.{controller,service}.ts`, `import-jobs.{controller,service}.ts`, `ai.{controller,service,enrichment.service}.ts`, `pet.service.ts`, `student.controller.ts`.
- Admin: `Questions.tsx`, `QuestionEditor.tsx`, `Taxonomy.tsx`, `Import.tsx`, `QuestionQueues.tsx`, `QuestionEnrichment.tsx`, `QuestionAnalytics.tsx`, `TestEditor.tsx`, `Tests.tsx`.
- Mobile: `apps/mobile/src/app/(tabs)/{home,tests}.tsx`, `exam/[attemptId].tsx`, `duels/play.tsx`, `result/[attemptId].tsx`, `mistakes.tsx`, `analysis.tsx`, `components/ReviewItem.tsx`, `lib/math.ts`.

## 3. Master End-to-End Integration Matrix

| Workflow / Surface | Backend API & Status | Admin / Mobile UI & Status | `publishEligible` Enforced? | Rich `ContentBlock[]` & `AnswerSpec` Support | Known Breakages / Gaps |
| --- | --- | --- | :---: | --- | --- |
| **1. Practice Question Center (Browse / For You / 9 Modes / Bookmarks / Library)** | `v1/practice/*` (`IMPLEMENTED_AND_TEST_VERIFIED`) | **Mobile UI: `NOT_IMPLEMENTED`** (No `/practice` route in `apps/mobile/src/app/`) | **YES** (`PUBLISHED_QUESTION_WHERE`) | API returns full `contentBlocks`, `passage`, `solutionBlocks`, `solutionDetails`, `answerSpec` | **QB-001:** Backend + Pet links exist, zero mobile UI |
| **2. Study Roadmap / Knowledge Map & Pet Deep-Links** | `ExamSyllabusNode` + `UserTopicMastery` + `PetService` (`BACKEND_ONLY`) | **Mobile Roadmap/Practice UI: `NOT_IMPLEMENTED`** (Admin has `Taxonomy.tsx` tree) | **YES** (`PracticeService` / `IntelligenceService`) | `ExamSyllabusNode` tree; `PetService` emits `/practice?mode=...` | **QB-001:** Tapping Pet `/practice?mode=...` links hits missing route |
| **3. Mock Tests (Test Series) & Scheduled Proctored Tests** | `AttemptsService` + `TestsService` (`IMPLEMENTED_AND_TEST_VERIFIED`) | **Mobile (`exam/[attemptId].tsx`, `series/[slug].tsx`)** (`LEGACY` renderer) | **NO** (`TestsService.setStatus` checks `status==='APPROVED'` only; `TestEditor` omits filter) | Backend freezes/grades full `contentBlocks`, `solutionDetails`, `AnswerSpec`; **Mobile ignores `contentBlocks`, `passage`, option images, `solutionDetails`** | **QB-003, QB-004, QB-007:** Gate bypass; legacy Unicode `formatMath`; `AttemptsService` never updates `Question` empirical stats |
| **4. Live & Scheduled Tournaments** | `TournamentsService` + `AttemptsService` (`IMPLEMENTED_SOURCE_VERIFIED`) | **Mobile (`exam/[attemptId].tsx`, `tests.tsx`, `result/[attemptId].tsx`)** (`LEGACY` renderer) | **NO** (Inherits `Test` questions; only checks `Test` `APPROVED` status) | Backend freezes & scores all 7 `AnswerSpec` kinds + shuffles `whyOthersIncorrect`; **Mobile drops rich blocks/passages/option images** | Same as Mock Tests + tournament answer-key release timing (`AnswerKeyPolicy`) |
| **5. Free Real-Time Duels (1v1 / Friend / Bot)** | `DuelsService` + `DuelsGateway` (`IMPLEMENTED_SOURCE_VERIFIED`) | **Mobile (`duels/play.tsx`)** (`LEGACY` + `BROKEN` media) | **PARTIAL** (Prefers `publishEligible: true`, falls back to any `APPROVED`) | `MCQ_SINGLE` only; `duels.service.ts` extracts `contentBlocks`, **dropped by `duels.gateway.ts:578-584`**, mobile renders `formatMath` + raw `q.imageUrl` **without `resolveMediaUrl()`** | **QB-003, QB-005:** Fallback to non-eligible; no `resolveMediaUrl` (`duels/play.tsx:281`); no passage filter |
| **6. Paid Coin Duels (`PaidDuelsService`)** | `PaidDuelsService` -> `DuelsGateway` -> `DuelsService.pickQuestions` (`IMPLEMENTED_SOURCE_VERIFIED`) | **Mobile (`duels/play.tsx?paid=1`)** (`LEGACY` + `BROKEN` media) | **PARTIAL** (Shares `DuelsService.pickQuestions` waterfall) | Same `DuelsGateway` DTO (`textEn`, `textHi`, `imageUrl`, `options` text only) | Same as Free Duels; additionally financial stakes amplify legacy media/renderer risk |
| **7. Mistakes Review & Result Inspection** | `GET /v1/me/mistakes` & `/v1/attempts/:id/result` (`AttemptsService`) + `PracticeMode.MISTAKE` | **Mobile (`mistakes.tsx`, `ReviewItem.tsx`, `result/[attemptId].tsx`)** (`LEGACY` renderer) | **NO** (`/v1/me/mistakes` draws from submitted `AttemptAnswer`s; `PracticeMode.MISTAKE` enforces `publishEligible`) | `AttemptsService.toQuestionReview` returns `solutionBlocks`, `solutionDetails`, `answerSpec`, `passage`; **`ReviewItem.tsx` only renders `textEn/Hi`, `imageUrl`, `options.textEn/Hi`, `solutionEn/Hi` via `formatMath`** | **QB-004:** Zero `solutionDetails` steps/shortcuts, no `solutionBlocks` multi-images, no `solutionImageUrl` rendered in `ReviewItem.tsx`! (`ReviewItem` omits `q.solutionImageUrl` completely!) |
| **8. Admin Question Explorer, Rich Editor & Bulk Jobs** | `AdminQuestionsController`, `ImportJobsController`, `AdminTaxonomyController` (`IMPLEMENTED_AND_RUNTIME_VERIFIED`) | **Admin (`Questions`, `QuestionEditor`, `Taxonomy`, `Import`)** (`IMPLEMENTED_SOURCE_VERIFIED`) | Displays badge + gate toggle (`contentVerified`, `licenceStatus`) | Full KaTeX, HTML sanitizer, `<dialog>` lightbox, 6 block types, 7 `AnswerSpec` editors, `SolutionDetails` builder, 5-level tree | **QB-002, QB-009:** `/queues?tab=errors` broken link; editing existing questions skips `QuestionAsset` row creation (`QuestionEditor.tsx:954`) |
| **9. Admin Queues (Verify, Duplicates, Reports) & AI Enrichment** | `QuestionsService` + `AiEnrichmentService` (`IMPLEMENTED_AND_TEST_VERIFIED`) | **Admin (`QuestionQueues`, `QuestionEnrichment`, `QuestionAnalytics`)** (`IMPLEMENTED_SOURCE_VERIFIED`) | Enforces/updates `publishEligible` (except AI key-dispute bug) | Renders full `QuestionFullPreview` w/ side-by-side EN/HI & `SolutionDetails` | **QB-002, QB-013:** Key-dispute leaves `publishEligible: true`; `?tab=errors` lands on Verification tab |

## 4. Detailed Observations Across Modes

- **Mock Tests & Tournaments vs Practice Asymmetry:** Backend `AttemptsService` already upgrades `AttemptPaperDto` / `QuestionReview` to include `passage`, `contentBlocks`, option `imageUrl`/`contentBlocks`, `solutionBlocks`, `solutionDetails`, and `answerSpec` (`attempts.service.ts:605-651`). The blockage is strictly on `apps/mobile` UI (`exam/[attemptId].tsx`, `ReviewItem.tsx`), which ignores those fields cleanly without crashing.
- **`ReviewItem.tsx` Solution Image Omission:** Even for legacy questions with `solutionImageUrl`, `apps/mobile/src/components/ReviewItem.tsx:64-69` only renders `L(q.solutionEn, q.solutionHi)` text — `solutionImageUrl` is not displayed at all (`ReviewItem.tsx` lines 53 only checks `q.imageUrl`).
- **`QuestionPicker` in `TestEditor.tsx` (`apps/admin/src/pages/TestEditor.tsx:307`):** Queries `/v1/admin/questions?status=APPROVED` without `publishEligible: 'true'`, allowing `APPROVED` questions whose `contentVerified` is false or `licenceStatus` is `UNVERIFIED`/`RESTRICTED` into Mock Tests and Tournaments.

## 5. Control Flow (Cross-Mode Eligibility & Rendering)

```mermaid
flowchart TD
  PG[("Postgres Question\n(83,420 total | 3,292 publishEligible)")]
  PG --> PRAC["v1/practice/* (API Only)\nSTRICT publishEligible=true\nFull rich DTOs"]
  PG --> TEST["AttemptsService / TestsService\nChecks APPROVED only (BYPASS)\nFull rich AttemptPaperDto"]
  PG --> DUEL["DuelsService / DuelsGateway\nPrefers publishEligible, falls back\nDrops contentBlocks + passage"]
  TEST --> MOB_E["Mobile Exam & Review\nLegacy formatMath(), no blocks/option imgs"]
  DUEL --> MOB_D["Mobile duels/play.tsx\nLegacy formatMath(), no resolveMediaUrl()"]
  PRAC -. "Deferred Wave 8" .-> MOB_P["Mobile /practice (Missing)"]
```

## 6. Verification Status & Known Limitations

- Backend contracts & cross-mode paths verified by reading every service/gateway/controller + Jest suites (`7 suites, 75/75 passed`).
- Mobile screen gaps verified directly in `apps/mobile/src/app/` files (`exam/[attemptId].tsx`, `duels/play.tsx`, `ReviewItem.tsx`, `mistakes.tsx`, `analysis.tsx`).

## 7. Related Documents

- [QUESTION-BANK-OVERVIEW.md](./QUESTION-BANK-OVERVIEW.md)
- [CONTENT-PUBLICATION.md](./CONTENT-PUBLICATION.md)
- [RICH-CONTENT-RENDERING.md](./RICH-CONTENT-RENDERING.md)
- [LEGACY-COMPATIBILITY.md](./LEGACY-COMPATIBILITY.md)
