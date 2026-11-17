#!/usr/bin/env python3
"""Fetch source images with bounded concurrency; record failures, never drop references."""
import argparse, concurrent.futures, hashlib, io, json, time, urllib.request, zipfile, csv
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[2]
def main():
    ap=argparse.ArgumentParser(); ap.add_argument('--data',type=Path,default=ROOT/'data/question-bank-v4'); ap.add_argument('--limit',type=int); a=ap.parse_args()
    images=json.loads((a.data/'images.json').read_text()); cache=a.data/'images'; cache.mkdir(exist_ok=True)
    def get(item):
        p=cache/item['filename']; result={'url':item['url'],'filename':item['filename']}
        try:
            if not p.exists():
                req=urllib.request.Request(item['url'],headers={'User-Agent':'Testwise-content-preparation/1.0'})
                with urllib.request.urlopen(req,timeout=25) as response: content=response.read(15*1024*1024+1)
                if len(content)>15*1024*1024: raise ValueError('Image exceeds 15 MiB')
                Image.open(io.BytesIO(content)).verify(); p.write_bytes(content)
            with Image.open(p) as im: result.update(width=im.width,height=im.height,format=im.format)
            result.update(status='ok',sha256=hashlib.sha256(p.read_bytes()).hexdigest())
        except Exception as e: result.update(status='failed',error=str(e))
        return result
    results=[]
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        for i,result in enumerate(pool.map(get,images[:a.limit] if a.limit else images),1):
            results.append(result)
            if i%250==0: print(f'{i} images processed',flush=True)
    (a.data/'asset-report.json').write_text(json.dumps(results,indent=2)+'\n')
    ok={r['filename'] for r in results if r['status']=='ok'}
    with (a.data/'assets-pending.csv').open(encoding='utf-8-sig',newline='') as f:
        reader=csv.DictReader(f); fields=reader.fieldnames; rows=list(reader)
    ready=[r for r in rows if all(not r[k] or r[k] in ok for k in ['question_image','solution_image'])]
    batches=[]
    for start in range(0,len(ready),500):
        group=ready[start:start+500]; stem=f'with-images-{start//500+1:03d}'
        with (a.data/'bulk'/f'{stem}.csv').open('w',encoding='utf-8-sig',newline='') as f:
            w=csv.DictWriter(f,fieldnames=fields); w.writeheader(); w.writerows(group)
        with zipfile.ZipFile(a.data/'bulk'/f'{stem}.zip','w',zipfile.ZIP_DEFLATED) as z:
            for name in sorted({r[k] for r in group for k in ['question_image','solution_image'] if r[k]}): z.write(cache/name,name)
        batches.append({'file':stem+'.csv','zip':stem+'.zip','rows':len(group)})
    (a.data/'asset-batches.json').write_text(json.dumps(batches,indent=2)+'\n')
    report_path=a.data/'report.json'
    report=json.loads(report_path.read_text())
    report.update(verifiedImages=len(ok),invalidImages=len(results)-len(ok),packagedImageQuestions=len(ready),totalPackagedQuestions=report['readyEnglish']+len(ready),remainingAssetQuestions=report['assetsPending']-len(ready))
    report_path.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps({'ok':len(ok),'failed':len(results)-len(ok),'imageQuestionsPackaged':len(ready)},indent=2))
if __name__=='__main__': main()
