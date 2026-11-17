# Testwise question bank v4

This is a local preparation package, not a production import. All 23,138 source rows are retained. No database has been modified. English upload files are ready for **Draft** import subject to the asset and row validation reports. Hindi translation is outstanding; no bilingual completion is claimed.

## Prepared result

| Outcome | Questions |
| --- | ---: |
| English text-only upload batches | 19,555 |
| English with verified image ZIPs | 2,905 |
| Held for content/layout review | 677 |
| Pending one corrupt source image | 1 |
| Total accounted for | 23,138 |

22,460 questions are packaged across 27 CSVs and 6 matching image ZIPs. 4,784 of 4,785 unique image references verified successfully. One embedded PNG has an invalid checksum and is excluded from image batches. Hindi translations and 1,804 explanations remain outstanding; packaged does not mean editorially approved.

## Counts and files

- `report.json`: source checksum, counts, quality reasons and text-only batch inventory.
- `bulk/*.csv`: actual Testwise bulk-upload columns; English questions with blank optional Hindi fields. Text-only batches contain at most 1,000 questions. `with-images` batches contain at most 500; upload their matching ZIP alongside the CSV.
- `taxonomy.json`: 3 exams, 4 subjects, 128 chapter Topics. Missing exams and subjects must exist before uploading. This is based on local schema/seed code, not a live production taxonomy snapshot.
- `catalog.json`: exact paper/year, original chapter, fine topic, subtopic, image arrays, answer, source URL, stable IDs and audit notes per question.
- `chapter-summary.csv`, `paper-summary.csv`, `year-summary.csv`: grouped counts and review/solution coverage.
- `review.csv`: disposition and reasons for every input row.
- `held-questions.csv`: 677 questions requiring editorial work; excluded from upload batches.
- `assets-pending.csv`: 2,906 otherwise valid image questions; use only packaged rows in `bulk/with-images*.csv` after asset validation.
- `images.json`: every source image URL with ordered question/solution associations; `asset-report.json` contains verified file hashes/dimensions or download errors. `asset-batches.json` lists packaged rows.
- `translation-worklist.csv`: all questions/options/solutions with separate Hindi columns and translation/reviewer status. These fields are blank because the source has no Hindi.
- `duplicates.json`: exact content duplicates, including differing answer conflicts where present.
- `source-archive.jsonl`: lossless original rows; no source question is discarded.
- `validation.json`: results from the actual application's ImportService with an isolated in-memory database/storage stub. This validates parsing, schema, image ZIP references and taxonomy resolution; it does not check live DB conflicts, storage limits or rendering correctness.

## Mapping and decisions

The current Prisma model has Exam → Subject → Topic and no separate Chapter or Subtopic relation. Each source chapter becomes a Topic; the full fine-topic/subtopic hierarchy remains in the catalog, with digest tags to stay within the schema's 40-character tag limit. Long chapter slugs use a stable hash suffix to prevent the importer's 40-character truncation from merging distinct chapters. Precreating the taxonomy also preserves readable chapter names.

`maths` maps to `mathematics`; botany and zoology map to `biology` with separate prefixed chapter slugs and branch tags. Exam categories are COMPETITIVE. Class is left blank: the source does not specify it. No tests or complete papers are invented from this chapter-organized source. Source labels cover 271 papers from 2002–2026, without independent authentication of paper metadata. 6,746 questions have no fine topic; generic Level L1/L2/L3 subtopic labels are retained as source metadata, not invented academic topics.

`single`, `multi`, `integer` map to MCQ_SINGLE, MCQ_MULTI, NUMERIC. L1/L2/L3 source metadata maps to EASY/MEDIUM/HARD; this is a source-derived estimate, not independent calibration. Numeric values use exact tolerance 0; 30 non-scalar answers (ranges/alternatives) are held because the current model cannot represent all such answer sets faithfully. Correct answers are preserved, not independently solved or verified.

Marks are **practice defaults +1/0**, explicitly tagged. Historical paper scoring is not supplied and is not inferred. Do not present these defaults as official JEE/NEET scoring.

The 1,804 placeholder explanations are cleared, flagged and retained as missing solutions. They may be imported as Draft but need authored explanations. Rows flagged by the source, short prompts, excessive field lengths, duplicate options, ambiguous answers and multi-image layouts are held. An exact duplicate after the first occurrence is held. Duplicate detection includes exam, subject, stem, options and question images; shared short stems alone are not treated as duplicates. This does not detect paraphrases or all cross-exam duplicates.

Source LaTeX is preserved; standalone literal newline escapes become newlines. Formula rendering still needs visual review on native and web clients. Remote images are downloaded and verified as image files, without reordering or compositing. Multi-image rows need editorial layout work because the current app has one question image and one solution image field, and no per-option image fields. Download success is not proof of correct placement.

Source URLs are provenance, not proof of a reuse licence. Licence remains blank and `licence-unverified` is tagged; no licence was fabricated.

## Reproduce and validate

From the repository root:

```bash
python3 scripts/question-data/prepare.py
python3 scripts/question-data/assets.py
cd apps/api
pnpm exec ts-node --transpile-only scripts/validate-question-bank.ts
pnpm exec ts-node --transpile-only scripts/prepare-question-taxonomy.ts
```

The last command is a dry run. An explicit `--apply` writes missing taxonomy to the database selected by DATABASE_URL and leaves existing taxonomy unchanged. **Ask for production DB write approval before using --apply on production.** Do not run the project's general seed for this import: it also seeds unrelated content.

After taxonomy exists, upload each CSV through Admin → Bulk upload; attach the matching image ZIP when provided. Check creates/updates and errors before committing. Stable `PYQBOX-<source id>` refs allow repeat imports to update rows, so compare the preview carefully against existing content. Commits create or reset questions to Draft. Review content before approval.

## Remaining bilingual/editorial work

To merge reviewed translations locally:

```bash
python3 scripts/question-data/merge-hindi.py path/to/reviewed-translations.csv
cd apps/api
pnpm exec ts-node --transpile-only scripts/validate-question-bank.ts ../../data/question-bank-v4 --bilingual
```

The merger requires REVIEWED status, a named reviewer, matching English source, populated Hindi counterparts, unchanged dollar-delimited formula segments and valid field lengths. It writes separate `bilingual/` sheets. These checks do not establish translation accuracy, and rows without reviewed translations remain English only.

Translate all prompts, options and available solutions into Hindi, preserving equations and answer labels; have a reviewer check scientific terminology and meaning. Record translation status and reviewer in the worklist. Reviewed Hindi fields must be merged by ref_id into the upload sheets and revalidated before reimport; do not import the worklist itself. Translate chapter names into taxonomy.nameHi separately. The source has no Hindi chapter names either.

Author missing solutions, resolve held rows and figure placement, verify answer keys and paper scoring, and inspect sample rendering before publication. Image failures, if any, remain listed in the asset report and are excluded from packaged batches.
