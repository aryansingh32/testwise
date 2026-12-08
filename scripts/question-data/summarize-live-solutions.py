#!/usr/bin/env python3
"""Reconcile the complete live audit against source IDs and publish exam-level evidence."""
import argparse,collections,csv,hashlib,json,re
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]

def substantive(s):return re.sub(r'[^a-z0-9]+',' ',s.lower()).strip() not in {'','solution coming soon','no solution available','solution not available','solution unavailable','none','n a','na'}
def main():
    csv.field_size_limit(20_000_000);ap=argparse.ArgumentParser();ap.add_argument('--source',type=Path,default=ROOT/'all_questions_clean_v4.csv');ap.add_argument('--data',type=Path,default=ROOT/'data/solution-site-audit-20261117');a=ap.parse_args();p=a.data
    with a.source.open(encoding='utf-8-sig',newline='') as f:source=list(csv.DictReader(f))
    byid={r['id']:r for r in source};expected={r['id'] for r in source if not substantive(r['solution_text'])}
    report=json.loads((p/'report.json').read_text());outcomes=[json.loads(s) for s in (p/'question-results.jsonl').open()];missing=[r for r in outcomes if not r['control']];controls=[r for r in outcomes if r['control']]
    assert report['mode']=='full','Full audit has not completed'
    assert hashlib.sha256(a.source.read_bytes()).hexdigest()==report['source_sha256'],'Source changed'
    assert len(missing)==len(expected)==len({r['id'] for r in missing}) and {r['id'] for r in missing}==expected,'Missing IDs not covered exactly'
    assert all(r['id'] in byid and substantive(byid[r['id']]['solution_text']) for r in controls),'Invalid controls'
    verified={'site_answer_key_only','site_placeholder','site_empty_solution_container','site_explanation_present'}
    statuses=collections.Counter(r['site_status'] for r in missing);unknown=[r for r in missing if r['site_status'] not in verified]
    corrections=[]
    for r in missing:
        if r['site_status'] not in verified:continue
        raw=byid[r['id']];new='TRUE' if r['site_status']=='site_explanation_present' else 'FALSE'
        if raw['has_solution']!=new:corrections.append({'id':r['id'],'exam':r['exam'],'old_has_solution':raw['has_solution'],'verified_has_solution':new,'site_status':r['site_status'],'chapter_url':r['chapter_url'],'chunk_url':r.get('chunk_url','')})
    def csvout(file,rows,fields):
        with (p/file).open('w',encoding='utf-8-sig',newline='') as f:
            w=csv.DictWriter(f,fieldnames=fields);w.writeheader();w.writerows(rows)
    csvout('availability-flag-corrections.csv',corrections,['id','exam','old_has_solution','verified_has_solution','site_status','chapter_url','chunk_url'])
    csvout('live-question-status.csv',[{k:r.get(k,'') for k in ['id','exam','chapter_url','site_status','v4_has_solution_flag','turbo_has_solution_flag','v4_substantive_solution','turbo_substantive_solution','chunk_url']} for r in missing],['id','exam','chapter_url','site_status','v4_has_solution_flag','turbo_has_solution_flag','v4_substantive_solution','turbo_substantive_solution','chunk_url'])
    by_exam=collections.defaultdict(collections.Counter)
    for r in source:
        exam='/'.join(r['chapter_url'].strip('/').split('/')[:-2]);by_exam[exam]['source_total']+=1;by_exam[exam]['source_missing']+=not substantive(r['solution_text'])
    for r in missing:
        v=by_exam[r['exam']];v[r['site_status']]+=1
        if r['site_status'] not in verified:v['unverified']+=1
    examrows=[{'exam':k,**{field:v[field] for field in ['source_total','source_missing','site_answer_key_only','site_placeholder','site_empty_solution_container','site_explanation_present','unverified']}} for k,v in sorted(by_exam.items())]
    csvout('verified-by-exam.csv',examrows,list(examrows[0]))
    # Validate all cached response hashes and complete question HTML evidence.
    checked=0
    for meta_file in (p/'http-cache').glob('*.json'):
        meta=json.loads(meta_file.read_text());body=meta_file.with_suffix('.body')
        if meta['status']==200:
            assert body.exists() and hashlib.sha256(body.read_bytes()).hexdigest()==meta['sha256'];checked+=1
    flag_false_positives=sum(r.get('v4_has_solution_flag')=='TRUE' and not r.get('v4_substantive_solution') for r in missing if r['site_status']=='site_placeholder')
    validation={'status':'PASS','source_sha256':report['source_sha256'],'source_missing_rows':len(expected),'audited_missing_rows':len(missing),'positive_controls':len(controls),'positive_controls_with_explanations':sum(r['site_status']=='site_explanation_present' for r in controls),'verified_cached_responses':checked,'verified_site_rows':len(missing)-len(unknown),'unverified_rows':len(unknown),'available_now_missing_in_csv':statuses['site_explanation_present'],'availability_flag_corrections':len(corrections),'v4_placeholder_flag_false_positives':flag_false_positives,'statuses':dict(statuses)}
    (p/'verification.json').write_text(json.dumps(validation,indent=2)+'\n')
    table='\n'.join(f"| {r['exam']} | {r['source_missing']:,} | {r['site_answer_key_only']:,} | {r['site_placeholder']:,} | {r['site_explanation_present']:,} | {r['unverified']:,} |" for r in examrows)
    text=f'''# Live solution availability audit

Both original scripts (`pyqbox_scraper_v4.py` and `pyqbox_scraper_turbo.py`) were imported and their actual card parsers run against live question payloads. No source CSV or database was modified. Original scraper snapshots and SHA-256 hashes are preserved under `scraper-baseline/` and `report.json`.

The audit covers **{len(missing):,} / {len(expected):,} source rows with missing/placeholder solutions**, across {report['chapters_planned']} chapters including positive controls. There are {len(controls)} positive controls drawn from source questions that already contain explanations. {len(unknown)} missing rows remain unverified; failed fetches/index changes/unrecognized markup are never counted as proof of missing explanations.

## Findings by exam

| Source exam | Missing in CSV | Live answer key only | Live placeholder | Explanation available now | Unverified |
| --- | ---: | ---: | ---: | ---: | ---: |
{table}

The distinction is between a **correct answer/key** and a **worked explanation**. A card with “Correct option: A” contains an answer key but no reasoning; that key already exists in CSV `correct_answer` and is not a missing `solution_text` extraction.

The public SSC/GATE UI scripts were also inspected. Their answer/solution control toggles the existing card's `details.reveal`; no separate solution JSON endpoint was found in these scripts. `frontend-inspection.json` records the source script URLs, hashes and relevant code contexts. This is evidence for these public payloads, not a claim about private or future site functionality.

**{statuses['site_explanation_present']:,} substantive explanations are available now for formerly missing CSV rows.** If any are present, `recovered-solutions.json` contains the existing parsers' actual recovered text. If both parsers find a current explanation that the CSV lacks, that can indicate an older extraction or a later site update; it does not by itself prove the earlier scraper missed it. An independent DOM check also scans other explanation containers and leftover reveal content to flag markup that the original selectors might miss.

## Confirmed scraper issue

The original availability checks do not recognize “Solution coming soon” as a placeholder. This creates **{flag_false_positives:,} false-positive `has_solution=TRUE` flags** among verified placeholder cards. It does not conceal an existing explanation. `availability-flag-corrections.csv` records {len(corrections):,} source-row metadata corrections for review; it is not automatically applied to the original CSV.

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
'''
    (p/'README.md').write_text(text,encoding='utf-8')
    print(json.dumps(validation,indent=2))
if __name__=='__main__':main()
