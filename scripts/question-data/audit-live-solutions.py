#!/usr/bin/env python3
"""Recheck missing source explanations against live cards using BOTH existing scrapers.
Read-only network requests; separate outputs; caches HTTP evidence; never updates source CSV/DB.
"""
import argparse,collections,concurrent.futures,csv,hashlib,importlib.util,json,multiprocessing,os,re,threading,time
from datetime import datetime,timezone
from pathlib import Path
from urllib.parse import urljoin
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry
from lxml import html as lhtml
ROOT=Path(__file__).resolve().parents[2]
BASE='https://pyqbox.com'
MODULES={}
THREAD=threading.local()

def load_script(key):
    if key not in MODULES:
        spec=importlib.util.spec_from_file_location('audit_'+key,ROOT/f'pyqbox_scraper_{key}.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);MODULES[key]=m
    return MODULES[key]
def meaningful(text):
    normalized=re.sub(r'[^a-z0-9]+',' ',text.lower()).strip()
    return bool(normalized) and normalized not in {'solution coming soon','no solution available','solution not available','solution unavailable','none','n a','na'}
def exam(row):return '/'.join(row['chapter_url'].strip('/').split('/')[:-2])
def digest(s):return hashlib.sha256(s.encode()).hexdigest()

def parse_live(task):
    card,chapter=task
    v4=load_script('v4');turbo=load_script('turbo')
    try:
        root=lhtml.fromstring(card);qid=root.get('data-q')
        selectors=['soln','solution','explanation','q-solution','solution-content','worked-solution']
        nodes=[]
        for cls in selectors:
            nodes.extend(root.xpath(f'.//*[contains(concat(" ",normalize-space(@class)," ")," {cls} ")]'))
        nodes.extend(root.xpath('.//*[@data-solution or @itemprop="acceptedAnswer"]'))
        node_text='\n'.join(' '.join(n.itertext()).strip() for n in nodes)
        node_images=list(dict.fromkeys(urljoin(BASE,u) for n in nodes for u in n.xpath('.//img/@src')))
        has_explanation=meaningful(node_text) or bool(node_images)
        answer_nodes=root.xpath('.//*[contains(concat(" ",normalize-space(@class)," ")," answer ")]')
        answer_text=' '.join(' '.join(n.itertext()) for n in answer_nodes).strip()
        details=root.xpath('.//details[contains(concat(" ",normalize-space(@class)," ")," reveal ")]')
        residual=[];external=[]
        for detail in details:
            copy=lhtml.fromstring(lhtml.tostring(detail))
            for a in detail.xpath('.//a[@href]'):
                if re.search(r'solut|explan', ' '.join(a.itertext()),re.I): external.append(urljoin(BASE,a.get('href')))
            for n in copy.xpath('.//summary|.//script|.//style|.//svg|.//textarea|.//input|.//button|.//*[contains(concat(" ",normalize-space(@class)," ")," answer ") or contains(concat(" ",normalize-space(@class)," ")," reasons ")]'):
                if n.getparent() is not None:n.getparent().remove(n)
            residual.append(' '.join(copy.itertext()).strip())
        residual_text=re.sub(r'\s+',' ',' '.join(residual)).strip()
        if has_explanation:status='site_explanation_present'
        elif nodes and node_text.strip():status='site_placeholder'
        elif external:status='linked_solution_requires_check'
        elif meaningful(residual_text) and len(residual_text)>30:status='unclassified_reveal_content'
        elif answer_text:status='site_answer_key_only'
        elif nodes:status='site_empty_solution_container'
        else:status='site_no_explanation_or_answer_detected'
        before_v4,error_v4,_=v4.parse_question_card(card,chapter)
        before_turbo,error_turbo,_=turbo.parse_card_worker((card,chapter))
        result={'id':qid,'site_status':status,'raw_solution_text_length':len(node_text),'solution_node_classes':sorted(set(' '.join(n.get('class','').split()) for n in nodes)),
                'solution_images':node_images,'answer_text':answer_text,'residual_reveal_length':len(residual_text),'external_solution_links':external,
                'v4_has_solution_flag':before_v4.get('has_solution') if before_v4 else None,'turbo_has_solution_flag':before_turbo.get('has_solution') if before_turbo else None,
                'v4_substantive_solution':meaningful(before_v4.get('solution_text','')) if before_v4 else False,
                'turbo_substantive_solution':meaningful(before_turbo.get('solution_text','')) if before_turbo else False,
                'v4_parse_error':error_v4,'turbo_parse_error':error_turbo,'card_sha256':digest(card)}
        if has_explanation:
            result['recovered_solution_v4']=before_v4.get('solution_text','') if before_v4 else ''
            result['recovered_solution_turbo']=before_turbo.get('solution_text','') if before_turbo else ''
        return result
    except Exception as e:return {'id':None,'site_status':'parse_failed','error':str(e),'card_sha256':digest(card)}

class Fetcher:
    def __init__(self,out):self.out=out;self.cache=out/'http-cache';self.cache.mkdir(exist_ok=True);self.lock=threading.Lock();self.requests=0
    def get(self,url):
        key=digest(url);p=self.cache/(key+'.json');body=self.cache/(key+'.body')
        if p.exists() and body.exists():
            meta=json.loads(p.read_text())
            if meta['status']==200:return body.read_bytes(),meta
        if not hasattr(THREAD,'session'):
            THREAD.session=requests.Session();THREAD.session.headers.update(load_script('v4').DEFAULT_HEADERS)
            retries=Retry(total=2,backoff_factor=.8,status_forcelist=[429,500,502,503,504],allowed_methods=['GET'],respect_retry_after_header=True)
            THREAD.session.mount('https://',HTTPAdapter(max_retries=retries,pool_connections=4,pool_maxsize=4))
        meta={'url':url,'checked_at':datetime.now(timezone.utc).isoformat()}
        try:
            time.sleep(.10)
            response=THREAD.session.get(url,headers={'Referer':url.rsplit('/',1)[0]+'/'},timeout=(10,35));meta.update(status=response.status_code,content_type=response.headers.get('content-type'),sha256=hashlib.sha256(response.content).hexdigest())
            body.write_bytes(response.content);p.write_text(json.dumps(meta,indent=2))
            with self.lock:self.requests+=1
            if response.status_code!=200:return None,meta
            return response.content,meta
        except Exception as e:
            meta.update(status=0,error=str(e));p.write_text(json.dumps(meta,indent=2));return None,meta

def main():
    csv.field_size_limit(20_000_000)
    ap=argparse.ArgumentParser();ap.add_argument('--source',type=Path,default=ROOT/'all_questions_clean_v4.csv');ap.add_argument('--out',type=Path,default=ROOT/'data/solution-site-audit-20261117');ap.add_argument('--workers',type=int,default=4);ap.add_argument('--procs',type=int,default=4);ap.add_argument('--max-chapters',type=int,default=0);ap.add_argument('--retry-failed',action='store_true');ap.add_argument('--inspect-ui',action='store_true');a=ap.parse_args()
    out=a.out;out.mkdir(parents=True,exist_ok=True);(out/'chapters').mkdir(exist_ok=True);(out/'samples').mkdir(exist_ok=True)
    if a.inspect_ui:
        fetcher=Fetcher(out);results=[]
        for path in ['/ssc/app.js','/gate/app.js','/app.js']:
            data,meta=fetcher.get(BASE+path)
            if data is None:results.append({'url':BASE+path,'status':meta['status']});continue
            text=data.decode('utf-8',errors='replace')
            terms={term:[text[max(0,m.start()-160):m.end()+240] for m in list(re.finditer(re.escape(term),text,re.I))[:15]] for term in ['fetch(', 'solution', 'soln', 'reveal']}
            results.append({'url':BASE+path,'status':meta['status'],'sha256':meta['sha256'],'bytes':len(data),'matches':terms})
        (out/'frontend-inspection.json').write_text(json.dumps(results,indent=2)+'\n')
        print(json.dumps(results,indent=2));return
    with a.source.open(encoding='utf-8-sig',newline='') as f:rows=list(csv.DictReader(f))
    groups=collections.defaultdict(list);source_counts=collections.defaultdict(collections.Counter);controls=set()
    for r in rows:
        counts=source_counts[exam(r)];counts['total']+=1
        missing=not meaningful(r['solution_text'])
        if missing:
            counts['missing']+=1;counts['blank' if not r['solution_text'].strip() else 'placeholder']+=1;groups[r['chapter_url']].append((r,False))
        elif exam(r) not in controls:
            controls.add(exam(r));groups[r['chapter_url']].append((r,True))
    with (out/'missing-by-exam.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=['exam','total','missing','blank','placeholder']);w.writeheader()
        for k,v in sorted(source_counts.items()):w.writerow({'exam':k,**{field:v[field] for field in ['total','missing','blank','placeholder']}})
    load_script('v4');load_script('turbo');fetcher=Fetcher(out)
    tasks=sorted(groups.items(),key=lambda pair:(exam(pair[1][0][0]),pair[0]))
    if a.max_chapters:
        # First representative chapter in each bank, then the remainder; do not sample just one exam.
        first={};rest=[]
        for t in tasks:
            bank=exam(t[1][0][0])
            if bank not in first:first[bank]=t
            else:rest.append(t)
        tasks=(list(first.values())+rest)[:a.max_chapters]
    manifest={'source':str(a.source),'source_sha256':hashlib.sha256(a.source.read_bytes()).hexdigest(),'started_at':datetime.now(timezone.utc).isoformat(),'source_rows':len(rows),'missing_rows':sum(v['missing'] for v in source_counts.values()),'chapters_planned':len(tasks),'scripts':{k:hashlib.sha256((ROOT/f'pyqbox_scraper_{k}.py').read_bytes()).hexdigest() for k in ['v4','turbo']},'mode':'full' if not a.max_chapters else 'limited'}
    (out/'run.json').write_text(json.dumps(manifest,indent=2)+'\n');print(json.dumps(manifest),flush=True)
    with concurrent.futures.ProcessPoolExecutor(max_workers=a.procs,mp_context=multiprocessing.get_context('spawn')) as pool:
        def chapter(task):
            path,targets=task;checkpoint=out/'chapters'/(digest(path)+'.json')
            if checkpoint.exists():
                previous=json.loads(checkpoint.read_text())
                failures={'index_fetch_failed','chunk_fetch_failed','chunk_decode_failed','chapter_audit_failed','card_not_found_or_parse_failed'}
                # A checkpoint belongs to exact target IDs and parser versions, not just a chapter URL.
                baseline=out/'scraper-baseline'
                legacy_hashes={k:hashlib.sha256((baseline/f'pyqbox_scraper_{k}.py').read_bytes()).hexdigest() for k in ['v4','turbo']} if baseline.exists() else manifest['scripts']
                same_parsers=previous.get('parser_hashes',legacy_hashes)==manifest['scripts']
                same_targets={(r['id'],r['control']) for r in previous['results']}=={(r['id'],control) for r,control in targets}
                if same_parsers and same_targets and (not a.retry_failed or not any(r['site_status'] in failures for r in previous['results'])):return previous
            url=BASE+path;data,meta=fetcher.get(url+'idx.json');results=[]
            if data is None:
                for r,control in targets:results.append({'id':r['id'],'control':control,'site_status':'index_fetch_failed','http_status':meta['status']})
            else:
                try:
                    index=json.loads(data);locations={r[0]:r[1] for r in index if isinstance(r,list) and len(r)>1};batches=collections.defaultdict(list)
                    for r,control in targets:
                        if r['id'] not in locations:results.append({'id':r['id'],'control':control,'site_status':'source_id_not_in_live_index'})
                        else:batches[locations[r['id']]].append((r,control))
                    for number,wanted in sorted(batches.items()):
                        payload,pmeta=fetcher.get(url+f'q{number}.json')
                        if payload is None:
                            for r,control in wanted:results.append({'id':r['id'],'control':control,'site_status':'chunk_fetch_failed','http_status':pmeta['status'],'batch':number})
                            continue
                        cards=load_script('v4').safe_deobfuscate(json.loads(payload))
                        if not cards:
                            for r,control in wanted:results.append({'id':r['id'],'control':control,'site_status':'chunk_decode_failed','batch':number})
                            continue
                        wanted_ids={r['id'] for r,_ in wanted};selected={}
                        for card in cards:
                            # Read the ID without parsing the rest of the card twice.
                            match=re.search(r'\bdata-q=[\"\']([^\"\']+)',card)
                            if match and match.group(1) in wanted_ids:selected[match.group(1)]=card
                        selected_tasks=[(selected[r['id']],path) for r,_ in wanted if r['id'] in selected]
                        parsed=list(pool.map(parse_live,selected_tasks,chunksize=16));byid={r['id']:r for r in parsed if r.get('id')}
                        for r,control in wanted:
                            entry=byid.get(r['id'],{'id':r['id'],'site_status':'card_not_found_or_parse_failed'});entry.update(control=control,batch=number,chunk_url=url+f'q{number}.json',source_solution_missing=not meaningful(r['solution_text']),source_share_url=r['share_url'])
                            results.append(entry)
                        # Save one complete live card per chapter to make the findings inspectable.
                        if selected:
                            sample_id=next(iter(selected));(out/'samples'/(digest(path)+'.html')).write_text(selected[sample_id],encoding='utf-8')
                except Exception as e:
                    completed={r['id'] for r in results}
                    for r,control in targets:
                        if r['id'] not in completed:results.append({'id':r['id'],'control':control,'site_status':'chapter_audit_failed','error':str(e)})
            output={'chapter_url':path,'exam':exam(targets[0][0]),'parser_hashes':manifest['scripts'],'checked_at':datetime.now(timezone.utc).isoformat(),'results':results};checkpoint.write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n');return output
        outcomes=[]
        with concurrent.futures.ThreadPoolExecutor(max_workers=a.workers) as threads:
            for i,result in enumerate(threads.map(chapter,tasks),1):
                outcomes.append(result)
                print(f'[{i}/{len(tasks)}] {result["exam"]} {result["chapter_url"]} '+str(dict(collections.Counter(r['site_status'] for r in result['results']))),flush=True)
    allrows=[];summary=collections.defaultdict(collections.Counter);control_counts=collections.Counter();recovered=[]
    for ch in outcomes:
        for result in ch['results']:
            row={**result,'exam':ch['exam'],'chapter_url':ch['chapter_url']};allrows.append(row)
            if row['control']:control_counts[row['site_status']]+=1;continue
            summary[ch['exam']][row['site_status']]+=1
            if row['site_status']=='site_explanation_present':recovered.append(row)
    with (out/'question-results.jsonl').open('w',encoding='utf-8') as f:
        for row in allrows:f.write(json.dumps(row,ensure_ascii=False)+'\n')
    missing_results=[r for r in allrows if not r['control']]
    report={**manifest,'finished_at':datetime.now(timezone.utc).isoformat(),'audited_missing_rows':len(missing_results),'audited_controls':sum(control_counts.values()),'live_status_totals':dict(collections.Counter(r['site_status'] for r in missing_results)),'by_exam':{k:dict(v) for k,v in summary.items()},'control_statuses':dict(control_counts),'available_now_missing_in_csv':len(recovered),'parser_misses':sum(not r.get('v4_substantive_solution') or not r.get('turbo_substantive_solution') for r in recovered),'fresh_http_requests':fetcher.requests}
    (out/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n');(out/'recovered-solutions.json').write_text(json.dumps(recovered,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps(report,indent=2),flush=True)
    if hashlib.sha256(a.source.read_bytes()).hexdigest()!=manifest['source_sha256']:raise RuntimeError('Source changed during audit')
if __name__=='__main__':main()
