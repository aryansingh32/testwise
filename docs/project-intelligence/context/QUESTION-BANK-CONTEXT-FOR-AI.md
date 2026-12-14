# Question Bank v5, Taxonomy & Practice Engine AI Context

- **Uncommitted Overhaul Scope:** Core changes sit uncommitted across `packages/shared`, `apps/api` (`questions`, `import-jobs`, `practice`, `ai`, `catalog`), `apps/admin` (`Questions`, `QuestionEditor`, `Taxonomy`, `Import`, `QuestionQueues`, `QuestionEnrichment`, `QuestionAnalytics`), and `scripts/question-data/*`.
- **Deep Docs:** [QUESTION-BANK-OVERVIEW.md](../question-bank/QUESTION-BANK-OVERVIEW.md) · [CURRENT-DATASET-STATUS.md](../question-bank/CURRENT-DATASET-STATUS.md) · [QUESTION-BANK-INTEGRATION-MATRIX.md](../question-bank/QUESTION-BANK-INTEGRATION-MATRIX.md) · [LEGACY-COMPATIBILITY.md](../question-bank/LEGACY-COMPATIBILITY.md)

---

## 1. Authoritative Corpus & DB Counts (Verified Locally 2026-12-11)

| Tier | Source / Location | Exact Measured Numbers |
|---|---|---|
| Raw CSV Corpus | `all_questions_clean_v4.csv` (`83,272`) + `questions_review_v4.csv` (`5`) | **`83,277`** source rows |
| Built v5 JSONL Corpus | `data/question-bank-v5/questions.jsonl` | **`80,914`** canonical questions (`80,126` `READY_DRAFT` + `788` `HELD`); `canonical-taxonomy.json` (`14` exams, `51` subjects, `477` chapters, `1,239` syllabus nodes) |
| Local PostgreSQL (`127.0.0.1:5433`) | `ImportJob cmxira7490000mz4mjl73rz7k` + `3,294` baseline rows | **`83,420`** `Question` rows (`3,292` `APPROVED` / `publishEligible: true`, `1` `IN_REVIEW`, `80,127` `DRAFT`), `10,622` `QuestionAsset`s, `82,469` `QuestionSource`s, `0` AI `QuestionTranslation`s, `0` `PracticeSession`s, `0` calibrated questions (`attemptCount > 0`) |
| Legacy Coexistence | `3,294` baseline questions (`TW-*`, `MEDMCQA-*`, `JEEADV-*`, `QA-*`, `SEED-*`), `199` `Test`s, `27` `TestSeries`, `7,815` `Attempt`s | **Intact**, dual-read fallback in `scoring.ts` & `parseLegacyRichText`, **zero** `QuestionClassification`/`QuestionSource`/`canonicalHash` backfill applied (`QB-006`) |

---

## 2. Critical Integration & Correctness Traps (`QB-*`, `PERF-004`)

1. **`PracticeModule` Is `BACKEND_ONLY` (`QB-001`):** 14 endpoints under `/v1/practice/*` (`browse`, `for-you`, `questions`, `library`, `bookmarks`, `error-reports`, `related`, `exams/:examId/intelligence`, sessions lifecycle + 7 intelligence engines) pass `practice.spec.ts`, enforce `publishEligible: true`, and populate `UserTopicMastery` — **zero mobile UI exists** (`FE-001`, `LRN-001`).
2. **Publication Gate Bypass (`QB-003`, `ADM-013`, `QB-013`):**
   - `publishEligible` requires `APPROVED && contentVerified && (CLEARED || OWNED)`.
   - **Broken enforcement:** `TestsService.setStatus('PUBLISHED')` (`tests.service.ts:115`) and `TestEditor` only check `status === 'APPROVED'`; `DuelsService.pickQuestions` falls back past `publishEligible` to any `APPROVED` row (`duels.service.ts:87-90`); `AiEnrichmentService` key-dispute leaves `publishEligible: true` while setting `contentVerified: false` (`QB-013`).
3. **Empirical Stats Never Updated by Tests (`QB-007`, `LRN-005`):** Contrary to historical `FINDINGS-TO-FIX.md F-12`, `AttemptsService.submit` never updates `Question.attemptCount`, `empiricalAccuracy`, or `avgTimeSec` (`QuestionAnalytics.tsx` shows `0` attempts locally). Only `PracticeService` updates them, with sequential loops (`EXAM` mode ~270 DB ops/session) and non-atomic lost-update arithmetic (`PERF-004`).
4. **Search & Scaling Hazards at 83k+ (`PERF-004`, `DB-005`):**
   - `QuestionsService.resolveSearchIds()` uses `to_tsvector('english', "textEn") @@ websearch_to_tsquery('english', q)` capped at `LIMIT 5000`; `>=5000` hits fall back to 4-column `ILIKE` sequential scans. Hindi `textHi` has NO GIN index.
   - `PracticeService.exploreQuestions()` (`777-790`) drops `examId`/`difficulty`/`subtopicId`/`year` filters inside its `LIMIT 500` FTS subquery, causing missing results or false empties.
   - `fetchBoundedCandidates` caps `maxSkip = 4000`, making questions beyond index 4,000 unreachable in broad random drills.
5. **Miscellaneous Bugs (`QB-002`, `QB-008..012`, `ADM-012`):**
   - `Questions.tsx:1132` links Open Error Reports to `/questions/queues?tab=errors` -> `QuestionQueues` defaults to `'verification'` (expects `tab=reports`).
   - Python vs TypeScript `canonicalHash` uses incompatible normalization (`QB-008`).
   - `QuestionEditor` drops Hindi rich blocks when plain `textHi` is blank, skips `QuestionAsset` rows when updating existing questions (`isNew` only), and calls `QuestionsController.review` guarded by `CONTENT_WRITE` instead of `CONTENT_REVIEW` (`ARCH-003`).
   - `StudentAiController.assertQuestionAccess()` blocks standalone `PracticeSession` questions (`QB-012`).
