from pathlib import Path
from datetime import datetime,timezone
from collections import Counter
import hashlib,json
root=Path('.')
inv=json.loads(Path('AUDIT_INVENTORY.json').read_text())
records={}
rejected=[]
sources=[]
for f in sorted(Path('audit/pet').glob('*progress.json')):
 o=json.loads(f.read_text()); sources.append(str(f))
 vv=o.get('files',o.get('progress',[]))
 if isinstance(vv,dict): vv=[{'path':k,**v} for k,v in vv.items()]
 for x in vv:
  key=x.get('path',x.get('file'))
  if not key: continue
  r=x.get('lineRanges',x.get('rangesRead',x.get('linesRead',[])))
  batches=x.get('batches',[])
  if not r and batches: r=[span for b in batches for span in b.get('rangesRead',[])]
  if not r: continue
  if isinstance(r,str):
   r=[list(map(int,t.split('-'))) if '-' in t else [int(t),int(t)] for t in r.split(',')]
  data=Path(key).read_bytes()
  sha=hashlib.sha256(data).hexdigest()
  total=data.count(b'\n')+bool(data and not data.endswith(b'\n'))
  provided=x.get('sha256')
  if not provided or provided!=sha:
   rejected.append(dict(path=key,reason='missing or mismatched read-time hash',tracker=str(f)))
   continue
  if isinstance(r[0],int): r=[r]
  lines=set()
  for low,high in r:
   lines.update(range(low,high+1))
  status='complete' if total and lines==set(range(1,total+1)) else 'partial'
  record=dict(path=key,sha256=sha,linesRead=r,lineCount=total,status=status,functionsUnderstood=x.get('functionsUnderstood',[]),dependencies=x.get('dependencies',[]),findings=x.get('findings',[]),unresolvedQuestions=x.get('unresolvedQuestions',x.get('unresolved',[])),timestamp=x.get('timestamp',x.get('inspectedAt',x.get('readAt',None))),tracker=str(f))
  if batches:
   record['batches']=batches
   record['functionsUnderstood']=list(dict.fromkeys(item for b in batches for item in b.get('functionsUnderstood',[])))
   record['dependencies']=list(dict.fromkeys(item for b in batches for item in b.get('dependencies',[])))
   record['findings']=[b['observations'] for b in batches if b.get('observations')]
   record['timestamp']=batches[-1].get('inspectedAtUtc')
  current=records.get(key)
  if current and current['sha256']==sha:
   merged=set(lines)
   for low,high in current['linesRead']: merged.update(range(low,high+1))
   if len(merged)>len(lines):
    record['linesRead']=sorted({tuple(span) for span in current['linesRead']+r})
    record['status']='complete' if total and merged==set(range(1,total+1)) else 'partial'
   if current['status']=='complete' and status!='complete':
    current.setdefault('relatedTrackers',[]).append(record)
    continue
   record['relatedTrackers']=[current]
  records[key]=record
counts=Counter()
by_module={}
for f in inv['files']:
 if f['kind']!='first-party': continue
 p=records.get(f['path'])
 f['status']='pending'
 if p and p['sha256']==f['sha256']: f['status']=p['status']
 counts[f['status']]+=1
 by_module.setdefault(f['module'],Counter())[f['status']]+=1
agg={k:counts[k] for k in ('complete','partial','pending')}
inv['coverage'].update(agg)
inv['coverage']['statusByModule']=by_module
old=json.loads(Path('audit/legacy-progress.json').read_text())
now=datetime.now(timezone.utc).isoformat()
prog=dict(updatedAt=now,commit=inv['commit'],reconciledLegacyRecords=len(old['progress']),legacyBasis='Legacy progress lacked verifiable snapshot hashes and full line ranges. Only current source reads count.',progress=[records[k] for k in sorted(records)],coverage=dict(inScope=sum(counts.values()),**agg),batchSources=sources,rejectedRecords=rejected)
def write(p,o):
 dest=Path(p)
 tmp=dest.with_suffix('.audit-tmp')
 tmp.write_text(json.dumps(o,indent=2,ensure_ascii=False)+'\n')
 tmp.replace(dest)
write('AUDIT_INVENTORY.json',inv)
write('AUDIT_PROGRESS.json',prog)
print(agg,len(rejected),by_module)
