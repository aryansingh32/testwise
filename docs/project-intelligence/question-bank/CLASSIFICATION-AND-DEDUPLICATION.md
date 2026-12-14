# Classification & Deduplication

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty — uncommitted v5 classifiers (`canonical_syllabus.py`, `build_v5_bank.py`, `AiEnrichmentService.classifyBatch`), duplicate queues (`questions.service.ts:609-832`, `QuestionQueues.tsx:797-1310`), and shared `computeCanonicalHash`.

---

## 1. Scope & Investigation Methodology

Audits both **syllabus classification** (deterministic rules + AI classification + manual/bulk admin tagging) and **deduplication** (build-time v5 grouping, DB commit collision handling, and admin merge/unlink workflows), comparing `packages/shared`, Python build scripts, backend services, Admin UI, and local PostgreSQL counts.

## 2. Source Files Inspected

- `scripts/question-data/canonical_syllabus.py` (957–1891)
- `scripts/question-data/build_v5_bank.py` (383–742)
- `packages/shared/src/content-blocks.ts` (738–782)
- `apps/api/src/questions/import-jobs.service.ts` (1345–1385, 1971–1988, 2552–2623)
- `apps/api/src/questions/questions.service.ts` (609–833, 1013–1163)
- `apps/api/src/ai/ai-enrichment.service.ts` (293–512, 1489–1513)
- `apps/admin/src/pages/QuestionQueues.tsx` (797–1310)
- Local Postgres `QuestionClassification` & `Question` duplicate queries

## 3. Actual Implementation Description

| Mechanism | Status Tag | Confidence | Verified Behavior |
| --- | --- | --- | --- |
| **Deterministic Classification (`canonical_syllabus.py`)** | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` | Classified `80,914` canonical rows into `81,948` JSONL classifications (`80,126` committed -> `81,152` DB rows) |
| **AI Batch Classification (`AiEnrichmentService.classifyBatch`)** | `IMPLEMENTED_AND_TEST_VERIFIED` (mocked; `0` DB AI rows) | `HIGH` | Targets `unclassified-review` / `PENDING`; uses `ClassificationMethod = AI` |
| **Admin Manual/Bulk Classify (`QuestionsService.bulkClassify`)** | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` | Upserts primary `QuestionClassification` (`HUMAN`, `VERIFIED`) + updates `Question` FKs |
| **v5 Corpus Deduplication (`build_v5_bank.py`)** | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` | Merged `2,363` duplicate source rows into `QuestionSource[]` + secondary `QuestionClassification[]` |
| **Admin Duplicates & Merge Queue (`QuestionsService` / `QuestionQueues.tsx`)** | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` | SQL `GROUP BY canonicalHash` + cross-exam `QuestionSource` count inspection, `MERGE`/`MARK_DISTINCT`/`UNLINK` |

## 4. Detailed Functionality

### 4.1 Weighted Regex Reclassification (`canonical_syllabus.py:1025-1875`)
- Solves legacy mixed/glitch subjects (`gate-ec-mixed` `2,307` rows, `gate-da-mixed` `130` rows, `web-technology-only-for-isro-cse` `26` rows, and `15k` unclassified SSC/GATE rows):
  - `GATE_EC_RULES` (`1025-1195`), `GATE_DA_RULES` (`1196-1271`), `GATE_CSE_RULES` (`1272-1370`), `SSC_RULES` (`1371-1590`) apply weighted compiled regexes (`_score_rules`, `1591-1626`) across stem, topic, subtopic, and chapter URL text.
  - Non-fallback unmapped chapters raise `ValueError` (`1873`) to fail loudly during build; fallback buckets assign `chapterSlug = "unclassified-review"`, `confidence = 0.35`, `status = "PENDING"` (producing `8,044` `PENDING` DB classifications, of which `8,013` sit in `unclassified-review`).
- In local PostgreSQL (`81,152` `QuestionClassification` rows):
  - By `method`: `SOURCE_METADATA` (`67,651`), `RULE` (`13,501`), `AI` (`0`), `HUMAN` (`0`).
  - By `status`: `VERIFIED` (`73,108`), `PENDING` (`8,044`).

### 4.2 Deduplication (`83,277 -> 80,914`)
- **Build-Time Grouping (`build_v5_bank.py:681-742`):**
  - Computes `canonicalHash = SHA-256(normalize_for_hash(stem + "||" + sorted_options_text + "||" + answer_signature))`.
  - Groups matching canonical hashes (`merge_canonical_group`): retains one canonical `Question`, attaches every duplicate occurrence's provenance into `sources[]` (`2,193` within-exam + `169` cross-exam merged groups), promotes cross-exam classifications onto `classifications[]` (`~1,026` secondary classifications in DB), and preserves the fullest English solution & verified image set.
  - **Conflict Isolation:** When two items share stem+options hash *but disagree on answer key* (`1` conflicting duplicate group -> `2` records), neither is merged; both are flagged `duplicate_answer_conflict` and assigned disposition `HELD` (`holdReasons` in `reconciliation-report.json`).
- **Commit-Time Merging (`import-jobs.service.ts:1971-1988`):**
  - Matches incoming `refId` or `canonicalHash` against existing DB questions. If `existing.status !== 'DRAFT'`, appends `QuestionSource` links cleanly (`skipDuplicates: true`) and skips mutating `Question`.
  - If `HELD` record matches an existing `canonicalHash` (`1998`), links `canonicalQuestionId: byHash.id` instead of overwriting.
- **Admin Duplicate Console (`questions.service.ts:609-832`, `QuestionQueues.tsx:797-1310`):**
  - `GET /v1/admin/questions/duplicates?mode=exact|multi_source|linked`: queries repeated `canonicalHash` groups via PostgreSQL `HAVING COUNT(*) > 1`, multi-source merged questions, or linked `canonicalQuestionId` clusters.
  - `POST /v1/admin/questions/duplicates/merge`: moves `QuestionSource` & non-duplicate `QuestionClassification` rows onto `canonicalId`, sets `canonicalQuestionId` on duplicates, and optionally marks duplicates `status = 'RETIRED'`, `publishEligible = false`.
  - `POST /v1/admin/questions/duplicates/resolve`: handles `MERGE`, `MARK_DISTINCT` (clears `canonicalHash` + `canonicalQuestionId`), or `UNLINK`.

## 5. Data Flow & Control Flow

```mermaid
flowchart TD
  ROW["Raw CSV Row (83,277)"] --> CLS["canonical_syllabus.classify_row()"]
  CLS -- "Matched / Known" --> VER["Classification VERIFIED\n(73,108 DB rows)"]
  CLS -- "No Regex Hit" --> PEND["unclassified-review\nPENDING conf=0.35 (8,013 DB rows)"]
  PEND -. "Awaits AI or Admin" .-> AI["AiEnrichmentService.classifyBatch()\nor QuestionsService.bulkClassify()"]
  ROW --> HASH["compute_canonical_hash()"]
  HASH -- "Same hash + Same key" --> MERGE["Merged into 1 Question\n+ QuestionSource[] + QuestionClassification[]"]
  HASH -- "Same hash + Diff key (1 group)" --> HOLD["HELD: duplicate_answer_conflict"]
```

## 6. Edge Cases & Known Limitations

1. **Canonical Hash Algorithm Divergence Between Python and TypeScript (`QB-008`):**
   - `packages/shared/src/content-blocks.ts:746-782` (`normalizeCanonicalText` / `computeCanonicalHash`) NFKC-normalizes, **strips HTML tags (`<[^>]+>`)**, collapses whitespace, and **lowercases** stems & options, hashing `{ type, stem, options }`.
   - `scripts/question-data/build_v5_bank.py:383-406` (`normalize_for_hash` / `compute_canonical_hash`) NF**C**-normalizes, keeps **case-sensitivity**, does NOT strip HTML tags, and includes `answer_signature` in the hash!
   - `ImportJobsService` stores the JSONL's Python-computed `canonicalHash` verbatim (`import-jobs.service.ts:1347`). Therefore, admin-created or re-hashed questions using shared `computeCanonicalHash()` will **not** hash-match imported `PYQBOX-*` questions (**QB-008**)!
2. **Legacy `3,294` Baseline Missing `canonicalHash` & `QuestionClassification`:** All `3,294` pre-v5 DB questions (`TW-*`, `MEDMCQA-*`, `JEEADV-*`) have `canonicalHash = NULL` and `0` `QuestionClassification` rows (`QB-006`). Consequently, automated hash dedup against the `467` `JEEADV-*` questions vs `2,372` `PYQBOX-*` JEE Advanced questions did **not** occur on `canonicalHash` (only SQL duplicate groups on v5 rows appear).

## 7. Verification Status

- `canonical_syllabus.py` classification rules verified in `test_build_v5_bank.py` (`test_reclassification_rules`, `test_end_to_end_fixture_recovery_and_cross_exam_dedup` passed).
- `AiEnrichmentService.classifyBatch` verified in `ai-enrichment.spec.ts` (mocked).
- Postgres confirms `81,152` `QuestionClassification` rows (`73,108` `VERIFIED`, `8,044` `PENDING`), `82,469` `QuestionSource` rows (`2,343+` multi-source links beyond `80,126` base).

## 8. Related Documents

- [CURRENT-DATASET-STATUS.md](./CURRENT-DATASET-STATUS.md)
- [QUESTION-IMPORT-PIPELINE.md](./QUESTION-IMPORT-PIPELINE.md)
- [TAXONOMY-ARCHITECTURE.md](./TAXONOMY-ARCHITECTURE.md)
- [EXPLANATIONS-AND-TRANSLATIONS.md](./EXPLANATIONS-AND-TRANSLATIONS.md)
