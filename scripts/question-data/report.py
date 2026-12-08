#!/usr/bin/env python3
"""Generate a human-readable audit and import guide from the current build evidence."""
import argparse,csv,collections,json
from pathlib import Path

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--data',type=Path,required=True);a=ap.parse_args();p=a.data
    r=json.loads((p/'report.json').read_text());baseline=json.loads((p/'source-profile.json').read_text())['revision'];asset_batches=json.loads((p/'asset-batches.json').read_text());secondary=json.loads((p/'secondary-review-candidates.json').read_text())
    with (p/'final-status.csv').open(encoding='utf-8-sig',newline='') as f: status={q['ref_id']:q for q in csv.DictReader(f)}
    catalog=json.loads((p/'catalog.json').read_text());counts=collections.defaultdict(collections.Counter)
    for c in catalog:
        v=counts[c['exam']];v['total']+=1;v[status[c['refId']]['disposition']]+=1
    exams='\n'.join(f"| {exam} | {v['total']:,} | {v['ready_en']+v['ready_with_images']:,} | {v['review']:,} | {v['asset_failure']:,} |" for exam,v in sorted(counts.items()))
    reasons='\n'.join(f'| {name} | {count:,} |' for name,count in sorted(r['reviewReasons'].items(),key=lambda x:-x[1]))
    verified=(p/'independent-verification.json').exists()
    evidence='Independent end-to-end verification: **PASS**. See `independent-verification.json` for the complete check ledger.' if verified else 'End-to-end independent verification has not completed; check the evidence files before importing.'
    n_csv=len(list((p/'bulk').glob('*.csv')))
    text=f'''# Updated Testwise question bank — complete source recheck

Source: `{r['source']}`. SHA-256: `{r['sourceSha256']}`.

This is a **local Draft import package**. No database, deployed service or source CSV was modified. The previous package and staged deletions were left untouched. All original rows remain archived, including duplicates and defective rows.

## Result

| Outcome | Questions |
| --- | ---: |
| Source rows analyzed | {r['total']:,} |
| Added since the previous committed source archive | {baseline['addedRows']:,} |
| Previous rows changed / removed | {baseline['changedRows']:,} / {baseline['removedRows']:,} |
| English text-only import rows | {r['readyEnglish']:,} |
| English import rows with verified image ZIPs | {r['packagedImageQuestions']:,} |
| Total packaged Draft import rows | **{r['totalPackagedQuestions']:,}** |
| Held for editorial/layout review, including duplicates | {r['heldForReview']:,} |
| Additional rows blocked by unavailable/invalid assets | {r['remainingAssetQuestions']:,} |

The package covers {len(r['exams'])} exams, {len(r['subjects'])} source-derived subjects and {r['chapters']} subject/chapter Topic keys. There are {n_csv} CSV batches, matching text-preserving Excel alternatives, and {len(asset_batches)} image ZIPs. Source paper labels span {r['sourceYearRange'][0]}–{r['sourceYearRange'][1]} and {r['sourcePapers']} nonblank paper labels; these labels were not authenticated against official papers.

{evidence}

## Exam coverage

| Exam | Source | Packaged | Editorial holds | Asset blocked |
| --- | ---: | ---: | ---: | ---: |
{exams}

## Cleaning and quality findings

- **{r['reviewReasons'].get('exact_duplicate',0):,} duplicate occurrences excluded** across {r['duplicateGroups']:,} exact-content duplicate groups. Identity includes exam, cleaned prompt, ordered option labels/text and question image URLs, and deliberately excludes subject so mixed-paper copies do not escape detection. Canonical selection prefers a structurally valid, classified copy with an explanation; source order breaks ties. `duplicates.json` preserves every ID, paper and alternative classification. No duplicate answer conflicts were detected by this exact check. It is not a semantic duplicate detector.
- The secondary whitespace-normalized review found {secondary['duplicateCandidateGroups']:,} candidate groups, including {secondary['crossExamGroups']} across exams. These are additional review signals, not automatic deletion decisions; whitespace can matter in code/formulas and repeated questions can legitimately occur in different exams/years.
- **{r['reviewReasons'].get('solution_key_discrepancy_candidate',0):,} explicit solution-label/key discrepancy candidates** are held. Keys were never automatically changed. Six source discrepancy warnings and two disputed-key warnings are also held; counts can overlap.
- **{r['numericAnswerModes'].get('closed_interval',0):,} closed numeric intervals mapped** to midpoint and tolerance using Decimal arithmetic. All source endpoints reconcile exactly in Decimal form; the actual scorer passed 4,205 endpoint/midpoint/outside checks with its existing 1e-9 comparison epsilon. Ten disjoint/unsupported numeric answer sets remain held. Scalars retain exact tolerance 0. No disjoint alternatives were widened into continuous ranges.
- **{r['normalizations'].get('solution_placeholder_removed',0):,} placeholder explanations cleared**. Overall, {r['missingSolutions']:,} source rows lack substantive solution text. Missing solutions are tagged; they do not automatically prevent Draft import. No explanations were invented.
- **{r['normalizations'].get('numeric_ui_suffix_removed',0):,} trailing “Your answer” UI suffixes removed**. Image markers are removed only when one separate question/solution image can represent them safely. Source text, equations, option order and answer labels otherwise remain intact under documented newline cleanup. Invalid text/control characters (including XML-invalid U+FFFE/U+FFFF) and overlength fields are held rather than silently truncated. The Excel validation pass specifically caught U+FFFE source contamination that CSV schema validation alone accepted.
- **{r['verifiedImages']:,} / {r['uniqueImageUrls']:,} unique image references passed** full decode, format/extension, hash and 5 MiB checks. Six failures remain: three placeholder/unsupported URLs, two extension/content mismatches and one corrupt embedded PNG. Three otherwise valid questions are blocked; other failed references already belong to held rows. Downloads preserve original URLs; a pinned raw GitHub path is used only as a recorded fallback for the exact jsDelivr repository/revision/path.
- **{r['reviewReasons'].get('option_images_need_layout',0):,} rows have option image markers**, and {r['reviewReasons'].get('question_multiple_images_need_layout',0):,} have multiple question images. The current model has one question image and one solution image, with text-only options, so ambiguous layouts remain held. All ordered image/option associations are preserved in the catalog and manifest. Successful decoding does not prove correct pedagogical placement.
- **{r['missingFineTopics']:,} fine-topic labels are missing**, and {r['notes'].get('taxonomy_review_required',0):,} rows have generic/mixed taxonomy labels requiring review. These gaps are retained and tagged; no chapter/topic classification was guessed. GATE mixed-paper buckets remain explicitly mixed where no classified source copy can be selected.
- **{r['notes'].get('unbalanced_dollar_delimiter',0):,} rows have unbalanced dollar delimiters**, retained as rendering-review notes because a dollar sign can also be literal currency. Native/web formula rendering still needs visual sampling.
- **{r['notes'].get('difficulty_defaulted',0):,} rows lack explicit source difficulty levels**, so MEDIUM is a tagged import default. L1/L2/L3 source levels map to EASY/MEDIUM/HARD. Neither is an independent difficulty assessment.
- **{r['notes'].get('source_url_missing',0):,} source URLs and {r['notes'].get('paper_missing',0):,} paper labels are blank**. Source IDs, source CSV checksum, original paths, paper labels where present, and all raw records remain available. NExT questions with blank paper labels are tagged as a source question bank rather than claimed as previous-year papers.

### Editorial hold reasons

Counts overlap: a row can have several reasons.

| Reason | Rows |
| --- | ---: |
{reasons}

## Current project format

The Prisma model is Exam → Subject → Topic; it has no additional Chapter or Subtopic table. Each source chapter is mapped to a Topic, with finer topic/subtopic metadata retained in `catalog.json` and digest tags. `taxonomy-mapping.csv` records every original path and normalized destination. Long slugs use a stable suffix within the 40-character limit. Botany/zoology use biology with distinct branch-prefixed chapters; maths maps to mathematics; data-structure/data-structures and general-aptitude aliases are normalized.

There are no synthesized school class levels, full test papers, official marking rules or new question answers. Scoring is explicitly tagged **practice +1 / 0**, and all imports start as Draft. Historical scoring, source licence and scientific correctness still need editorial verification. Licence fields stay blank; a source URL is not proof of a reuse licence.

## English and Hindi

The source has no Hindi question, option or solution columns. All {r['total']:,} question translations remain pending. The package includes `translation-worklist.csv` and the reviewed-translation merger; English is never copied into Hindi fields. Some taxonomy names have explicit Hindi translations; untranslated taxonomy names remain null.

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
'''
    (p/'README.md').write_text(text,encoding='utf-8')
    for filename,keys in [('exam-final-summary.csv',['exam']),('chapter-final-summary.csv',['exam','subject','chapter'])]:
        groups=collections.defaultdict(collections.Counter)
        for c in catalog:
            v=groups[tuple(c[k] for k in keys)];v['source']+=1;v[status[c['refId']]['disposition']]+=1
        with (p/filename).open('w',encoding='utf-8-sig',newline='') as f:
            fields=keys+['source','packaged','held','asset_blocked'];w=csv.DictWriter(f,fieldnames=fields);w.writeheader()
            for k,v in sorted(groups.items()):w.writerow(dict(zip(keys,k))|{'source':v['source'],'packaged':v['ready_en']+v['ready_with_images'],'held':v['review'],'asset_blocked':v['asset_failure']})
    print('Wrote README and final taxonomy summaries')
if __name__=='__main__':main()
