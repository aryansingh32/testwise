#!/usr/bin/env python3
"""Validate every referenced image and build bounded CSV/ZIP pairs. No DB access."""
import argparse
import concurrent.futures
import csv
import hashlib
import io
import json
import re
import shutil
import urllib.request
import zipfile
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[2]
ALLOWED={'.png':'PNG','.jpg':'JPEG','.jpeg':'JPEG','.webp':'WEBP','.gif':'GIF'}
MAX_IMAGE=5*1024*1024

def writecsv(path,rows,fields):
    with path.open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=fields);w.writeheader();w.writerows(rows)
def main():
    ap=argparse.ArgumentParser();ap.add_argument('--data',type=Path,required=True);ap.add_argument('--cache-dir',type=Path);ap.add_argument('--offline',action='store_true');ap.add_argument('--retry',action='store_true');a=ap.parse_args()
    if (a.data/'asset-batches.json').exists():
        if not a.retry: raise SystemExit('Asset build already exists; use --retry to rebuild generated image batches.')
        previous=json.loads((a.data/'asset-batches.json').read_text())
        for batch in previous:
            for key in ['file','zip']:
                name=batch[key]
                if Path(name).name!=name or not name.startswith('with-images-') or Path(name).suffix not in ['.csv','.zip']: raise ValueError('Unsafe generated batch filename')
                (a.data/'bulk'/name).unlink(missing_ok=True)

    images=json.loads((a.data/'images.json').read_text());cache=a.data/'images';cache.mkdir(exist_ok=True)
    def get(item):
        p=cache/item['filename'];result={'url':item['url'],'filename':item['filename']}
        try:
            source=p if p.exists() else a.cache_dir/item['filename'] if a.cache_dir and (a.cache_dir/item['filename']).exists() else None
            if source:
                content=source.read_bytes();origin='cache'
            elif a.offline: raise ValueError('Asset not cached; network access required')
            else:
                if not item['url'].startswith(('https://','data:image/')): raise ValueError('Unsupported image URL')
                candidates=[item['url']]
                # jsDelivr's gh endpoint identifies the exact repository/revision/path.
                # The raw GitHub endpoint is a provenance-preserving fallback for CDN failures.
                mirror=re.fullmatch(r'https://cdn\.jsdelivr\.net/gh/([^/]+)/([^@/]+)@([^/]+)/(.+)',item['url'])
                if mirror: candidates.append('https://raw.githubusercontent.com/'+ '/'.join(mirror.groups()))
                attempts=[]
                for url in candidates:
                    try:
                        req=urllib.request.Request(url,headers={'User-Agent':'Testwise-content-preparation/2.0'})
                        with urllib.request.urlopen(req,timeout=25) as response: content=response.read(MAX_IMAGE+1)
                        result['resolvedUrl']=url
                        if attempts: result['priorAttempts']=attempts
                        break
                    except Exception as error:
                        attempts.append({'url':url,'error':str(error)})
                else:
                    result['attempts']=attempts
                    raise ValueError(attempts[-1]['error'])
                origin='download'
            if len(content)>MAX_IMAGE: raise ValueError('Image exceeds importer 5 MiB limit')
            if p.suffix not in ALLOWED: raise ValueError('Unsupported importer image extension: '+p.suffix)
            with Image.open(io.BytesIO(content)) as im:
                result.update(width=im.width,height=im.height,format=im.format);im.verify()
            with Image.open(io.BytesIO(content)) as im: im.load()
            if result['format']!=ALLOWED[p.suffix]: raise ValueError('Image extension/content mismatch')
            if not p.exists(): p.write_bytes(content)
            result.update(status='ok',bytes=len(content),sha256=hashlib.sha256(content).hexdigest(),origin=origin)
        except Exception as e: result.update(status='failed',error=str(e))
        return result
    results=[]
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        for i,result in enumerate(pool.map(get,images),1):
            results.append(result)
            if i%500==0: print(f'{i}/{len(images)} images verified',flush=True)
    (a.data/'asset-report.json').write_text(json.dumps(results,ensure_ascii=False,indent=2)+'\n')
    ok={r['filename'] for r in results if r['status']=='ok'}
    with (a.data/'assets-pending.csv').open(encoding='utf-8-sig',newline='') as f:
        reader=csv.DictReader(f);fields=reader.fieldnames;rows=list(reader)
    ready=sorted([r for r in rows if all(not r[k] or r[k] in ok for k in ['question_image','solution_image'])],key=lambda r:(r['exam'],r['subject'],r['topic'],r['ref_id']))
    ready_ids={r['ref_id'] for r in ready}
    failed=[r for r in rows if r['ref_id'] not in ready_ids]
    writecsv(a.data/'asset-failures.csv',failed,fields)
    groups=[];group=[];names=set();size=0;exam=None
    for r in ready:
        newnames={r[k] for k in ['question_image','solution_image'] if r[k]}-names
        added=sum((cache/n).stat().st_size for n in newnames)
        if group and (len(group)>=500 or size+added>45*1024*1024 or r['exam']!=exam):
            groups.append(group);group=[];names=set();size=0;newnames={r[k] for k in ['question_image','solution_image'] if r[k]};added=sum((cache/n).stat().st_size for n in newnames)
        group.append(r);names.update(newnames);size+=added;exam=r['exam']
    if group: groups.append(group)
    batches=[]
    for i,group in enumerate(groups,1):
        stem=f'with-images-{group[0]["exam"]}-{i:03d}'
        writecsv(a.data/'bulk'/f'{stem}.csv',group,fields)
        with zipfile.ZipFile(a.data/'bulk'/f'{stem}.zip','w',zipfile.ZIP_DEFLATED) as z:
            for name in sorted({r[k] for r in group for k in ['question_image','solution_image'] if r[k]}): z.write(cache/name,name)
        assert (a.data/'bulk'/f'{stem}.zip').stat().st_size<50*1024*1024
        batches.append({'file':stem+'.csv','zip':stem+'.zip','rows':len(group),'exam':group[0]['exam']})
    (a.data/'asset-batches.json').write_text(json.dumps(batches,indent=2)+'\n')
    report_path=a.data/'report.json';report=json.loads(report_path.read_text())
    report.update(verifiedImages=len(ok),invalidImages=len(results)-len(ok),packagedImageQuestions=len(ready),totalPackagedQuestions=report['readyEnglish']+len(ready),remainingAssetQuestions=report['assetsPending']-len(ready))
    report_path.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
    with (a.data/'review.csv').open(encoding='utf-8-sig',newline='') as f: audit=list(csv.DictReader(f))
    ready_refs={r['ref_id'] for r in ready}
    for r in audit:
        if r['disposition']=='assets_pending': r['disposition']='ready_with_images' if r['ref_id'] in ready_refs else 'asset_failure'
    writecsv(a.data/'final-status.csv',audit,list(audit[0]))
    print(json.dumps({'ok':len(ok),'failed':len(results)-len(ok),'imageQuestionsPackaged':len(ready),'assetBlockedQuestions':len(failed),'imageBatches':len(batches)},indent=2))
if __name__=='__main__': main()
