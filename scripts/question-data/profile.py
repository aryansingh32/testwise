#!/usr/bin/env python3
"""Independent raw CSV inventory and revision comparison. Does not import preparation code."""
import argparse,collections,csv,hashlib,json,subprocess
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
def main():
    csv.field_size_limit(20_000_000)
    ap=argparse.ArgumentParser();ap.add_argument('--source',type=Path,default=ROOT/'all_questions_clean_v4.csv');ap.add_argument('--data',type=Path,required=True);a=ap.parse_args()
    content=a.source.read_bytes();sha=hashlib.sha256(content).hexdigest()
    with a.source.open(encoding='utf-8-sig',newline='') as f:
        reader=csv.DictReader(f);headers=reader.fieldnames;rows=list(reader)
    current={r['id']:r for r in rows}
    old_bytes=subprocess.check_output(['git','show','HEAD:data/question-bank-v4/source-archive.jsonl'],cwd=ROOT)
    old={r['id']:r for r in map(json.loads,old_bytes.decode().splitlines())};changed=[];change_fields=collections.Counter()
    for k in sorted(old.keys() & current.keys()):
        diff=[f for f in headers if old[k].get(f)!=current[k].get(f)]
        if diff: changed.append({'id':k,'changedFields':diff});change_fields.update(diff)
    added=sorted(current.keys()-old.keys());removed=sorted(old.keys()-current.keys())
    report={'sourceSha256':sha,'bytes':len(content),'totalRows':len(rows),'uniqueIds':len(current),'malformedRows':sum(None in r or any(v is None for v in r.values()) for r in rows),'emptyFields':{k:sum(not r[k].strip() for r in rows) for k in headers},'questionTypes':dict(collections.Counter(r['type'] for r in rows)),'sourceExamPaths':dict(collections.Counter('/'.join(r['chapter_url'].strip('/').split('/')[:-2]) for r in rows)),'flags':dict(collections.Counter(flag for r in rows for flag in r['quality_flags'].split('|') if flag)),'revision':{'baseline':'HEAD:data/question-bank-v4/source-archive.jsonl','baselineRows':len(old),'addedRows':len(added),'removedRows':len(removed),'unchangedRows':len(old.keys() & current.keys())-len(changed),'changedRows':len(changed),'changedFields':dict(change_fields)}}
    (a.data/'source-profile.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
    (a.data/'revision-diff.json').write_text(json.dumps({'addedIds':added,'removedIds':removed,'changedRows':changed},ensure_ascii=False,indent=2)+'\n')
    print(json.dumps(report['revision'],indent=2))
if __name__=='__main__':main()
