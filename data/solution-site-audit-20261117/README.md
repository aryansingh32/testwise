# Live solution availability audit

Both original scripts (`pyqbox_scraper_v4.py` and `pyqbox_scraper_turbo.py`) were imported and their actual card parsers run against live question payloads. No source CSV or database was modified. Original scraper snapshots and SHA-256 hashes are preserved under `scraper-baseline/` and `report.json`.

The audit covers **47,910 / 47,910 source rows with missing/placeholder solutions**, across 623 chapters including positive controls. There are 11 positive controls drawn from source questions that already contain explanations. 0 missing rows remain unverified; failed fetches/index changes/unrecognized markup are never counted as proof of missing explanations.

## Findings by exam

| Source exam | Missing in CSV | Live answer key only | Live placeholder | Explanation available now | Unverified |
| --- | ---: | ---: | ---: | ---: | ---: |
| gate/cse | 4,056 | 4,056 | 0 | 0 | 0 |
| gate/da | 325 | 325 | 0 | 0 | 0 |
| gate/ec | 4,327 | 4,327 | 0 | 0 | 0 |
| iat | 0 | 0 | 0 | 0 | 0 |
| jee/advanced | 1,795 | 0 | 1,795 | 0 | 0 |
| jee/main | 9 | 0 | 9 | 0 | 0 |
| neet | 0 | 0 | 0 | 0 | 0 |
| next/paper-1 | 0 | 0 | 0 | 0 | 0 |
| ssc/cgl | 6,657 | 6,657 | 0 | 0 | 0 |
| ssc/chsl | 7,775 | 7,775 | 0 | 0 | 0 |
| ssc/cpo | 7,991 | 7,991 | 0 | 0 | 0 |
| ssc/gd | 3,250 | 3,250 | 0 | 0 | 0 |
| ssc/mts | 3,899 | 3,899 | 0 | 0 | 0 |
| ssc/steno | 7,826 | 7,826 | 0 | 0 | 0 |

The distinction is between a **correct answer/key** and a **worked explanation**. A card with “Correct option: A” contains an answer key but no reasoning; that key already exists in CSV `correct_answer` and is not a missing `solution_text` extraction.

The public SSC/GATE UI scripts were also inspected. Their answer/solution control toggles the existing card's `details.reveal`; no separate solution JSON endpoint was found in these scripts. `frontend-inspection.json` records the source script URLs, hashes and relevant code contexts. This is evidence for these public payloads, not a claim about private or future site functionality.

**0 substantive explanations are available now for formerly missing CSV rows.** If any are present, `recovered-solutions.json` contains the existing parsers' actual recovered text. If both parsers find a current explanation that the CSV lacks, that can indicate an older extraction or a later site update; it does not by itself prove the earlier scraper missed it. An independent DOM check also scans other explanation containers and leftover reveal content to flag markup that the original selectors might miss.

## Confirmed scraper issue

The original availability checks do not recognize “Solution coming soon” as a placeholder. This creates **1,795 false-positive `has_solution=TRUE` flags** among verified placeholder cards. It does not conceal an existing explanation. `availability-flag-corrections.csv` records 1,795 source-row metadata corrections for review; it is not automatically applied to the original CSV.

Both scrapers also resume by existing IDs/chapter counts. Rerunning against the same completed output files skips existing questions, so it does not repair old availability flags or fill later-added explanations. Use fresh output paths or an explicit refresh workflow; do not overwrite the original CSV blindly.

## Evidence and reproducibility

- `missing-by-exam.csv`: complete source inventory, including zero-gap exams.
- `verified-by-exam.csv`: source counts versus live outcomes by exam.
- `live-question-status.csv`, `question-results.jsonl`: row-level live classification and results from both parsers.
- `report.json`, `run.json`, `verification.json`: run metadata, complete coverage check and cached response hash verification.
- `http-cache/`: original chapter indexes, question payloads and UI scripts with URL/status/time/hash sidecars. Failures are recorded separately.
- `chapters/`: resumable chapter outcomes. `samples/`: raw representative question cards, including the answer/solution reveal.
- `scraper-baseline/`: exact original scraper versions used for the baseline diagnosis.
- `recovered-solutions.json`: explanations that are currently available but absent from the CSV.
- `availability-flag-corrections.csv`: verified availability-flag corrections; source unchanged.

Run from the repository root:

```bash
python3 scripts/question-data/audit-live-solutions.py --workers 4 --procs 4
python3 scripts/question-data/audit-live-solutions.py --inspect-ui
python3 scripts/question-data/summarize-live-solutions.py
```

The audit performs read-only public HTTP requests. It uses separate output paths and cache checkpoints. `--retry-failed` rechecks failed chapters while reusing successful payloads. Site availability is time-specific; preserve the timestamps in the evidence when comparing future runs.
