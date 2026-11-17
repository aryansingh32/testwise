#!/usr/bin/env python3
"""Merge explicitly REVIEWED translations into generated bulk files; never writes a DB."""
import argparse,csv,re
from pathlib import Path
from collections import Counter
ROOT=Path(__file__).resolve().parents[2]
def read(p):
    with p.open(encoding='utf-8-sig',newline='') as f:
        r=csv.DictReader(f); return r.fieldnames,list(r)
def maths(s): return Counter(re.findall(r'\$\$.*?\$\$|\$[^$]+\$',s,re.S))
def main():
    ap=argparse.ArgumentParser(); ap.add_argument('translations',type=Path); ap.add_argument('--data',type=Path,default=ROOT/'data/question-bank-v4'); a=ap.parse_args()
    _,rows=read(a.translations); translated={}
    for r in rows:
        if r['translation_status'].strip().upper()!='REVIEWED': continue
        ref=r['ref_id']
        if ref in translated: raise ValueError('Duplicate reviewed ref_id: '+ref)
        if not r['reviewer'].strip(): raise ValueError('Reviewer required: '+ref)
        for field in ['question']+['option_'+l for l in 'abcdef']+['solution']:
            en,hi=r.get(field+'_en',''),r.get(field+'_hi','')
            if en and not hi.strip(): raise ValueError(f'{ref}: missing {field}_hi')
            if en and maths(en)!=maths(hi): raise ValueError(f'{ref}: changed math in {field}')
            if len(hi)>(5000 if field.startswith('option') else 20000): raise ValueError(f'{ref}: Hindi field too long')
        translated[ref]=r
    if not translated: raise ValueError('No REVIEWED Hindi translations supplied')
    outputs=[]; matched=set()
    for p in sorted((a.data/'bulk').glob('*.csv')):
        fields,records=read(p); count=0
        for r in records:
            t=translated.get(r['ref_id'])
            if not t: continue
            # Stale translations must never be attached to edited source text.
            for field in ['question']+['option_'+l for l in 'abcdef']+['solution']:
                if r[field+'_en']!=t.get(field+'_en',''): raise ValueError(f'{r["ref_id"]}: source changed in {field}')
                r[field+'_hi']=t.get(field+'_hi','')
            r['tags']=r['tags'].replace('hindi-pending','hindi-reviewed'); count+=1; matched.add(r['ref_id'])
        if count: outputs.append((p.name,fields,records))
    dest=a.data/'bilingual';dest.mkdir(exist_ok=True)
    for name,fields,records in outputs:
        with (dest/name).open('w',encoding='utf-8-sig',newline='') as f:
            w=csv.DictWriter(f,fieldnames=fields);w.writeheader();w.writerows(records)
    print(f'{len(matched)} reviewed translations merged into {len(outputs)} files in {dest}. Other rows remain English only.')
    print(f'{len(set(translated)-matched)} reviewed refs not in importable batches (held or missing assets).')
    print('Use image ZIPs from bulk/ for matching with-images CSVs. Revalidate before import.')
if __name__=='__main__': main()
