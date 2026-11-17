#!/usr/bin/env python3
"""Deterministic, lossless source audit and Testwise bulk-upload preparation. No DB access."""
import argparse, csv, hashlib, json, math, re, collections
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
def digest(s, n=10): return hashlib.sha256(s.encode()).hexdigest()[:n]
def slug(s): return re.sub('[^a-z0-9]+', '-', s.lower()).strip('-')
def short(s): return s if len(s) <= 40 else s[:29].rstrip('-') + '-' + digest(s)
def image_name(url):
    ext=Path(url.split('?')[0]).suffix.lower() if not url.startswith('data:') else {'image/png':'.png','image/jpeg':'.jpg','image/webp':'.webp'}.get(url.split(';')[0][5:], '')
    return digest(url,32)+ext
def clean(s): return re.sub(r'\\n(?=\s|$)', '\n', s).strip()  # preserve LaTeX commands, including \\nu
EXAMS = {'jee/main': ('jee-main','JEE Main','जेईई मेन'), 'jee/advanced': ('jee-advanced','JEE Advanced','जेईई एडवांस्ड'), 'neet': ('neet','NEET','नीट')}
SUBJECTS = {'physics': ('Physics','भौतिकी'), 'chemistry': ('Chemistry','रसायन विज्ञान'), 'mathematics': ('Mathematics','गणित'), 'biology': ('Biology','जीव विज्ञान')}
COLS = ['ref_id','exam','class','subject','topic','difficulty','type','question_en','question_hi'] + [f'option_{l}_{lang}' for l in 'abcdef' for lang in ['en','hi']] + ['correct','numeric_tolerance','marks','negative_marks','solution_en','solution_hi','question_image','solution_image','tags','source','licence']

def writecsv(path, rows, fields=None):
    rows=list(rows); path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('w', encoding='utf-8-sig', newline='') as f:
        w=csv.DictWriter(f, fieldnames=fields or list(rows[0] if rows else {})); w.writeheader(); w.writerows(rows)
def dump(path, obj): path.write_text(json.dumps(obj, ensure_ascii=False, indent=2)+'\n')

def main():
    ap=argparse.ArgumentParser(); ap.add_argument('--source',type=Path,default=ROOT/'all_questions_clean_v4.csv'); ap.add_argument('--out',type=Path,default=ROOT/'data/question-bank-v4'); args=ap.parse_args()
    out=args.out; out.mkdir(parents=True,exist_ok=True)
    with args.source.open(encoding='utf-8-sig',newline='') as f: rows=list(csv.DictReader(f))
    chapters={}; catalog=[]; audit=[]; manifest={}; fingerprints=collections.defaultdict(list); records=[]; reason_counts=collections.Counter()
    for line,r in enumerate(rows,2):
        parts=r['chapter_url'].strip('/').split('/'); branch='/'.join(parts[:-2]); rawsubject=parts[-2]; chapter=parts[-1]
        exam=EXAMS[branch][0]; subject={'maths':'mathematics','botany':'biology','zoology':'biology'}.get(rawsubject,rawsubject)
        # Source chapter keys are reused across exams. Keep biology branches explicit.
        topic=short((rawsubject+'-' if subject=='biology' else '')+chapter)
        key=(subject,topic)
        chapter_name=chapter.replace('-',' ').title()
        chapters.setdefault(key, {'subject':subject,'slug':topic,'nameEn':chapter_name,'nameHi':None,'sourceChapter':chapter,'branch':rawsubject})
        q={c:'' for c in COLS}; q.update(ref_id='PYQBOX-'+r['id'], exam=exam,subject=subject,topic=topic,type={'single':'MCQ_SINGLE','multi':'MCQ_MULTI','integer':'NUMERIC'}[r['type']],question_en=clean(r['question_text']),solution_en=clean(r['solution_text']),correct=r['correct_answer'].strip(),marks='1',negative_marks='0',source=r['paper']+' | '+r['share_url'])
        # Practice scoring, not inferred historical paper scoring.
        level=re.search(r'\bL([123])\b',r['subtopic']); q['difficulty']={'1':'EASY','2':'MEDIUM','3':'HARD'}.get(level.group(1) if level else '', 'MEDIUM')
        reasons=[]; notes=['hindi_missing','licence_unverified','practice_scoring']
        if not level: notes.append('difficulty_defaulted')
        for l in 'ABCD': q[f'option_{l.lower()}_en']=clean(r['option_'+l])
        if q['solution_en'].lower() in {'_solution coming soon._','no solution available','solution coming soon.'}:
            q['solution_en']=''; notes.append('solution_missing')
        if r['has_solution']=='FALSE' and q['solution_en']: notes.append('solution_flag_inconsistent')
        if r['quality_flags']: reasons.append('source_quality_flag')
        if q['type']=='NUMERIC':
            try:
                value=float(q['correct']); assert math.isfinite(value); q['correct']=str(value); q['numeric_tolerance']='0'
            except (ValueError,AssertionError): reasons.append('numeric_answer_requires_review')
        else:
            labels=q['correct'].replace(' ','').split(','); q['correct']=','.join(labels)
            if not labels or any(l not in 'ABCD' or len(l)!=1 for l in labels) or len(labels)!=len(set(labels)) or (q['type']=='MCQ_SINGLE' and len(labels)!=1): reasons.append('invalid_answer_labels')
            if any(not q[f'option_{l.lower()}_en'] for l in 'ABCD'): reasons.append('missing_option')
            opts=[q[f'option_{l.lower()}_en'] for l in 'ABCD'];
            if len(set(opts))<len(opts): reasons.append('duplicate_option_text')
        if len(q['question_en'])<20: reasons.append('short_prompt')
        if len(q['question_en'])>20000 or len(q['solution_en'])>20000 or any(len(q[f'option_{l}_en'])>5000 for l in 'abcd'): reasons.append('field_length_limit')
        if len(q['source'])>200: q['source']=r['share_url']; notes.append('paper_in_catalog')
        images={}
        for kind,src in [('question','question_images'),('solution','solution_images')]:
            urls=json.loads(r[src]); images[kind]=urls
            if len(urls)>1: reasons.append(kind+'_multiple_images_need_layout')
            if urls:
                q[kind+'_image']=image_name(urls[0])
            for i,u in enumerate(urls):
                filename=image_name(u)
                manifest.setdefault(u, {'url':u,'filename':filename,'references':[]})['references'].append({'refId':q['ref_id'],'kind':kind,'position':i})
        # Do not dedupe just the stem: many different figure/option questions share stems.
        fp=digest(json.dumps([exam,subject,q['question_en'],[q[f'option_{l}_en'] for l in 'abcd'],images['question']],ensure_ascii=False),64)
        fingerprints[fp].append((q['ref_id'],q['correct']))
        tags=['pyq','year:'+r['year'],'chapter:'+digest(chapter),'topic:'+digest(r['topic']),'subtopic:'+digest(r['subtopic']),'hindi-pending','practice-scoring','licence-unverified']
        if subject=='biology': tags.append(rawsubject)
        if not q['solution_en']: tags.append('solution-missing')
        if not level: tags.append('difficulty-unverified')
        q['tags']=','.join(tags)
        catalog.append({'refId':q['ref_id'],'sourceRow':line,'category':'COMPETITIVE','exam':exam,'subject':subject,'chapter':chapter,'topicSlug':topic,'fineTopic':r['topic'],'subtopic':r['subtopic'],'paper':r['paper'],'year':r['year'],'originalAnswer':r['correct_answer'],'questionImages':images['question'],'solutionImages':images['solution'],'source':r['share_url'],'fingerprint':fp,'notes':notes})
        records.append((q,reasons,notes,fp,line,r))
    duplicates=[]; conflict=set(); redundant=set()
    for fp,group in fingerprints.items():
        if len(group)>1:
            clash=len({a for _,a in group})>1
            duplicates.append({'fingerprint':fp,'refIds':[i for i,_ in group],'answerConflict':clash})
            if clash: conflict.update(i for i,_ in group)
            else: redundant.update(i for i,_ in group[1:])
    ready=[]; pending_images=[]; held=[]; translation=[]
    for q,reasons,notes,fp,line,r in records:
        if q['ref_id'] in conflict: reasons.append('duplicate_answer_conflict')
        if q['ref_id'] in redundant: reasons.append('exact_duplicate')
        reasons=sorted(set(reasons)); reason_counts.update(reasons)
        disposition='review' if reasons else 'assets_pending' if q['question_image'] or q['solution_image'] else 'ready_en'
        (held if reasons else pending_images if disposition=='assets_pending' else ready).append(q)
        audit.append({'source_row':line,'ref_id':q['ref_id'],'disposition':disposition,'reasons':'|'.join(reasons),'notes':'|'.join(notes),'source_flags':r['quality_flags']})
        translation.append({'ref_id':q['ref_id'],'question_en':q['question_en'],'question_hi':'',**{f'option_{l}_{lang}':q[f'option_{l}_{lang}'] for l in 'abcdef' for lang in ['en','hi']},'solution_en':q['solution_en'],'solution_hi':'','translation_status':'PENDING','reviewer':''})
    writecsv(out/'review.csv',audit); writecsv(out/'translation-worklist.csv',translation)
    writecsv(out/'held-questions.csv',held,COLS); writecsv(out/'assets-pending.csv',pending_images,COLS)
    # Per-exam, chapter-sorted chunks respect the actual 5000 row limit.
    batches=[]
    for exam in sorted({q['exam'] for q in ready}):
        group=sorted([q for q in ready if q['exam']==exam],key=lambda q:(q['subject'],q['topic'],q['ref_id']))
        for i in range(0,len(group),1000):
            p=out/'bulk'/f'{exam}-{i//1000+1:03d}.csv'; writecsv(p,group[i:i+1000],COLS); batches.append({'file':str(p.relative_to(out)),'rows':len(group[i:i+1000])})
    dump(out/'catalog.json',catalog); dump(out/'images.json',list(manifest.values())); dump(out/'duplicates.json',duplicates)
    taxonomy={'exams':[{'slug':s,'nameEn':en,'nameHi':hi,'category':'COMPETITIVE'} for s,en,hi in EXAMS.values()], 'subjects':[{'slug':s,'nameEn':en,'nameHi':hi} for s,(en,hi) in SUBJECTS.items()], 'topics':sorted(chapters.values(),key=lambda x:(x['subject'],x['slug']))}
    dump(out/'taxonomy.json',taxonomy)
    stats={'source':args.source.name,'sourceSha256':hashlib.sha256(args.source.read_bytes()).hexdigest(),'total':len(rows),'readyEnglish':len(ready),'assetsPending':len(pending_images),'heldForReview':len(held),'hindiAvailable':0,'missingSolutions':sum('solution_missing' in n for _,_,n,_,_,_ in records),'uniqueImageUrls':len(manifest),'duplicateGroups':len(duplicates),'reviewReasons':dict(reason_counts),'exams':dict(collections.Counter(q['exam'] for q, *_ in records)),'subjects':dict(collections.Counter(q['subject'] for q,*_ in records)),'chapters':len(chapters),'missingFineTopics':sum(not r['topic'].strip() for r in rows),'genericSubtopics':sum(bool(re.fullmatch(r'Level L[123]',r['subtopic'])) for r in rows),'sourcePapers':len({r['paper'] for r in rows}),'sourceYearRange':[min(int(r['year']) for r in rows),max(int(r['year']) for r in rows)],'batches':batches}
    assert len(ready)+len(pending_images)+len(held)==len(rows)
    audit_by_ref={r['ref_id']:r for r in audit}
    for name,keys in [('chapter-summary',['exam','subject','chapter']),('paper-summary',['exam','paper','year']),('year-summary',['exam','year'])]:
        groups=collections.defaultdict(collections.Counter)
        for r in catalog:
            g=groups[tuple(r[k] for k in keys)]; g['total']+=1; g[audit_by_ref[r['refId']]['disposition']]+=1; g['missing_solution']+='solution_missing' in r['notes']
        metrics=['total','ready_en','assets_pending','review','missing_solution']
        writecsv(out/(name+'.csv'), [dict(zip(keys,k))|{n:v[n] for n in metrics} for k,v in sorted(groups.items())],keys+metrics)
    dump(out/'report.json',stats)
    with (out/'source-archive.jsonl').open('w') as f:
        for r in rows: f.write(json.dumps(r,ensure_ascii=False)+'\n')
    print(json.dumps(stats,ensure_ascii=False,indent=2))
if __name__=='__main__': main()
