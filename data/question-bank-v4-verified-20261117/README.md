# Updated Testwise question bank — complete source recheck

Source: `all_questions_clean_v4.csv`. SHA-256: `d8089106fd42e805e987dbcaa8ece1e5f8dfba2057f99800965b40503de4bdeb`.

This is a **local Draft import package**. No database, deployed service or source CSV was modified. The previous package and staged deletions were left untouched. All original rows remain archived, including duplicates and defective rows.

## Result

| Outcome | Questions |
| --- | ---: |
| Source rows analyzed | 83,272 |
| Added since the previous committed source archive | 60,134 |
| Previous rows changed / removed | 0 / 0 |
| English text-only import rows | 75,032 |
| English import rows with verified image ZIPs | 4,777 |
| Total packaged Draft import rows | **79,809** |
| Held for editorial/layout review, including duplicates | 3,460 |
| Additional rows blocked by unavailable/invalid assets | 3 |

The package covers 14 exams, 54 source-derived subjects and 487 subject/chapter Topic keys. There are 94 CSV batches, matching text-preserving Excel alternatives, and 13 image ZIPs. Source paper labels span 1994–2026 and 784 nonblank paper labels; these labels were not authenticated against official papers.

Independent end-to-end verification: **PASS**. See `independent-verification.json` for the complete check ledger.

## Exam coverage

| Exam | Source | Packaged | Editorial holds | Asset blocked |
| --- | ---: | ---: | ---: | ---: |
| gate-cse | 4,056 | 3,916 | 140 | 0 |
| gate-da | 325 | 207 | 118 | 0 |
| gate-ec | 4,327 | 3,095 | 1,232 | 0 |
| iat | 480 | 440 | 39 | 1 |
| jee-advanced | 2,418 | 2,233 | 185 | 0 |
| jee-main | 14,436 | 13,560 | 875 | 1 |
| neet | 6,284 | 5,936 | 347 | 1 |
| next-paper-1 | 1,863 | 1,862 | 1 | 0 |
| ssc-cgl | 11,951 | 11,748 | 203 | 0 |
| ssc-chsl | 9,190 | 9,134 | 56 | 0 |
| ssc-cpo | 9,649 | 9,596 | 53 | 0 |
| ssc-gd | 3,951 | 3,949 | 2 | 0 |
| ssc-mts | 4,781 | 4,771 | 10 | 0 |
| ssc-steno | 9,561 | 9,362 | 199 | 0 |

## Cleaning and quality findings

- **1,321 duplicate occurrences excluded** across 1,320 exact-content duplicate groups. Identity includes exam, cleaned prompt, ordered option labels/text and question image URLs, and deliberately excludes subject so mixed-paper copies do not escape detection. Canonical selection prefers a structurally valid, classified copy with an explanation; source order breaks ties. `duplicates.json` preserves every ID, paper and alternative classification. No duplicate answer conflicts were detected by this exact check. It is not a semantic duplicate detector.
- The secondary whitespace-normalized review found 1,490 candidate groups, including 169 across exams. These are additional review signals, not automatic deletion decisions; whitespace can matter in code/formulas and repeated questions can legitimately occur in different exams/years.
- **23 explicit solution-label/key discrepancy candidates** are held. Keys were never automatically changed. Six source discrepancy warnings and two disputed-key warnings are also held; counts can overlap.
- **841 closed numeric intervals mapped** to midpoint and tolerance using Decimal arithmetic. All source endpoints reconcile exactly in Decimal form; the actual scorer passed 4,205 endpoint/midpoint/outside checks with its existing 1e-9 comparison epsilon. Ten disjoint/unsupported numeric answer sets remain held. Scalars retain exact tolerance 0. No disjoint alternatives were widened into continuous ranges.
- **1,804 placeholder explanations cleared**. Overall, 47,910 source rows lack substantive solution text. Missing solutions are tagged; they do not automatically prevent Draft import. No explanations were invented.
- **5,459 trailing “Your answer” UI suffixes removed**. Image markers are removed only when one separate question/solution image can represent them safely. Source text, equations, option order and answer labels otherwise remain intact under documented newline cleanup. Invalid text/control characters (including XML-invalid U+FFFE/U+FFFF) and overlength fields are held rather than silently truncated. The Excel validation pass specifically caught U+FFFE source contamination that CSV schema validation alone accepted.
- **10,175 / 10,181 unique image references passed** full decode, format/extension, hash and 5 MiB checks. Six failures remain: three placeholder/unsupported URLs, two extension/content mismatches and one corrupt embedded PNG. Three otherwise valid questions are blocked; other failed references already belong to held rows. Downloads preserve original URLs; a pinned raw GitHub path is used only as a recorded fallback for the exact jsDelivr repository/revision/path.
- **1,086 rows have option image markers**, and 543 have multiple question images. The current model has one question image and one solution image, with text-only options, so ambiguous layouts remain held. All ordered image/option associations are preserved in the catalog and manifest. Successful decoding does not prove correct pedagogical placement.
- **56,419 fine-topic labels are missing**, and 15,140 rows have generic/mixed taxonomy labels requiring review. These gaps are retained and tagged; no chapter/topic classification was guessed. GATE mixed-paper buckets remain explicitly mixed where no classified source copy can be selected.
- **93 rows have unbalanced dollar delimiters**, retained as rendering-review notes because a dollar sign can also be literal currency. Native/web formula rendering still needs visual sampling.
- **59,654 rows lack explicit source difficulty levels**, so MEDIUM is a tagged import default. L1/L2/L3 source levels map to EASY/MEDIUM/HARD. Neither is an independent difficulty assessment.
- **49,083 source URLs and 1,863 paper labels are blank**. Source IDs, source CSV checksum, original paths, paper labels where present, and all raw records remain available. NExT questions with blank paper labels are tagged as a source question bank rather than claimed as previous-year papers.

### Editorial hold reasons

Counts overlap: a row can have several reasons.

| Reason | Rows |
| --- | ---: |
| exact_duplicate | 1,321 |
| option_images_need_layout | 1,086 |
| question_multiple_images_need_layout | 543 |
| source_short_prompt_warning | 514 |
| source_short_prompt | 83 |
| duplicate_option_text | 66 |
| figure_reference_without_asset | 39 |
| source_figure_referenced_but_missing_image | 36 |
| solution_multiple_images_need_layout | 25 |
| solution_key_discrepancy_candidate | 23 |
| invalid_text_character | 22 |
| field_length_limit | 20 |
| incomplete_four_option_source | 16 |
| source_figure_mentioned_no_image | 11 |
| empty_prompt | 10 |
| numeric_answer_requires_review | 10 |
| source_suspicious_solution_discrepancy | 6 |
| source_official_key_disputed | 2 |
| unsupported_image_url | 1 |

## Current project format

The Prisma model is Exam → Subject → Topic; it has no additional Chapter or Subtopic table. Each source chapter is mapped to a Topic, with finer topic/subtopic metadata retained in `catalog.json` and digest tags. `taxonomy-mapping.csv` records every original path and normalized destination. Long slugs use a stable suffix within the 40-character limit. Botany/zoology use biology with distinct branch-prefixed chapters; maths maps to mathematics; data-structure/data-structures and general-aptitude aliases are normalized.

There are no synthesized school class levels, full test papers, official marking rules or new question answers. Scoring is explicitly tagged **practice +1 / 0**, and all imports start as Draft. Historical scoring, source licence and scientific correctness still need editorial verification. Licence fields stay blank; a source URL is not proof of a reuse licence.

## English and Hindi

The source has no Hindi question, option or solution columns. All 83,272 question translations remain pending. The package includes `translation-worklist.csv` and the reviewed-translation merger; English is never copied into Hindi fields. Some taxonomy names have explicit Hindi translations; untranslated taxonomy names remain null.

`merge-hindi.py` accepts only REVIEWED records with a named reviewer, matching English source and unchanged dollar-delimited formulas. It writes separate bilingual sheets and leaves untranslated rows English only. This is a structural safeguard, not a translation-quality assessment.

## Which files to use

**Use `xlsx/` when preserving spreadsheet content.** Every content cell is stored as text, preserving leading zeros, exponent-like strings and date-like answer choices. Literal carriage returns are encoded as XML character references so Excel reading preserves the exact source text rather than normalizing it to line feeds. Attach the corresponding `bulk/with-images-*.zip` when importing an image workbook. `xlsx-batches.json` provides exact workbook/ZIP pairings.

The old CSV reader coerced `001` → `1`, `1e3` → `1000`, and date-like strings into timestamps. The local importer now reads all CSV cells as strings, and the regression test passes. This code fix has **not been deployed**. CSV batches require the corrected reader; Excel workbooks avoid this coercion through the existing XLSX path. A second local importer fix makes exact taxonomy slugs take precedence over matching display names; without that fix, seven rows in the intermediate audit resolved to the wrong topic. Both local fixes must be present for the complete verified mapping. No production deployment was performed. The actual ImportService is used to validate both formats, with DB/storage stubbed to avoid writes.

1. Inspect `report.json`, `independent-verification.json`, `numeric-scoring-validation.json`, and the importer validation files.
2. Review `taxonomy.json`. Missing exams/subjects/topics must exist before question import. Run `prepare-question-taxonomy.ts` without `--apply` for a dry run. Existing taxonomy is not overwritten. Live DB conflicts and existing ref IDs have not been queried.
3. Upload Excel batches in Admin → Bulk upload, attaching matching ZIPs. Confirm creates/updates in each preview. Stable `PYQBOX-<source-id>` refs can update existing questions on repeat import.
4. Commit only after review. Questions are Draft and require editorial approval before publication. A successful schema/import check does not independently establish every factual answer.

**Production DB writes, deployment and restarts still require user approval.** No such action was taken.

## Files and evidence

- `source-profile.json`, `revision-diff.json`: independent raw inventory and exact comparison with the previous committed archive.
- `source-archive.jsonl`: all original records, byte values preserved as parsed CSV fields.
- `catalog.json`, `taxonomy.json`, `taxonomy-mapping.csv`: complete provenance, hierarchy, original answers, duplicate links and image associations.
- `bulk/`, `xlsx/`, `asset-batches.json`, `xlsx-batches.json`: seedable sheets and image ZIP pairings.
- `review.csv`, `final-status.csv`, `held-questions.csv`, `asset-failures.csv`: complete disposition and all exclusions. `assets-pending.csv` is an intermediate preparation inventory; use `final-status.csv` for final readiness.
- `chapter-summary.csv`, `paper-summary.csv`, `year-summary.csv`: source totals and initial preparation outcomes. `exam-final-summary.csv` and `chapter-final-summary.csv` provide final ready/held/asset-blocked counts.
- `images.json`, `asset-report.json`, `images/`: ordered references, decode/hash/size evidence and local valid assets.
- `text-validation.json`, `image-validation.json`, `xlsx-validation.json`: real importer validation; `*-roundtrip.jsonl` stores per-row payload hashes checked independently.
- `numeric-cases.json`, `numeric-scoring-validation.json`: interval inputs and actual scorer checks.
- `independent-verification.json`: source partition, fidelity, taxonomy, answer, media, ZIP and cross-format checks.
- `secondary-review-candidates.json`: additional normalized duplicate and answer-label review signals.
- `translation-worklist.csv`: pending Hindi translations, including held source records.

## Reproduce on a fresh output directory

From the repository root (replace OUTPUT with a **new** directory):

```bash
python3 scripts/question-data/prepare.py --out OUTPUT
python3 scripts/question-data/profile.py --data OUTPUT
python3 scripts/question-data/secondary-audit.py --data OUTPUT
python3 scripts/question-data/assets.py --data OUTPUT --cache-dir data/question-bank-v4-verified-20261117/images
cd apps/api
pnpm exec ts-node --transpile-only scripts/package-question-xlsx.ts ../../OUTPUT
pnpm exec ts-node --transpile-only scripts/validate-question-bank.ts ../../OUTPUT --text-only
pnpm exec ts-node --transpile-only scripts/validate-question-bank.ts ../../OUTPUT --images-only
pnpm exec ts-node --transpile-only scripts/validate-question-bank.ts ../../OUTPUT --xlsx
pnpm exec ts-node --transpile-only scripts/validate-question-numeric.ts ../../OUTPUT
cd ../..
python3 scripts/question-data/verify.py --data OUTPUT
python3 scripts/question-data/report.py --data OUTPUT
```

Use absolute paths instead of `../../OUTPUT` if OUTPUT is absolute. The preparation command refuses to mix a new source revision into an existing build, preventing stale batches. The revision comparator uses the committed `HEAD:data/question-bank-v4/source-archive.jsonl` baseline named in its report.
