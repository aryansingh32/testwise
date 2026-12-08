#!/usr/bin/env python3
"""Lossless source profiling and deterministic Testwise Draft bulk-upload preparation.
No database access. Use a new output directory for every source revision.
"""
import argparse
import collections
import csv
import hashlib
import json
import math
import re
import unicodedata
from decimal import Decimal, InvalidOperation
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[2]
SOURCE_COLUMNS = ['id','year','type','paper','correct_answer','topic','subtopic','chapter_url','question_text','option_A','option_B','option_C','option_D','option_E','solution_text','has_solution','question_images','solution_images','quality_flags','share_url']
COLS = ['ref_id','exam','class','subject','topic','difficulty','type','question_en','question_hi'] + [f'option_{l}_{lang}' for l in 'abcdef' for lang in ['en','hi']] + ['correct','numeric_tolerance','marks','negative_marks','solution_en','solution_hi','question_image','solution_image','tags','source','licence']
EXAMS = {
    'jee/main': ('jee-main','JEE Main','जेईई मेन'), 'jee/advanced': ('jee-advanced','JEE Advanced','जेईई एडवांस्ड'),
    'neet': ('neet','NEET','नीट'), 'iat': ('iat','IISER Aptitude Test (IAT)','आईआईएसईआर अभिक्षमता परीक्षा'),
    'ssc/cgl': ('ssc-cgl','SSC CGL','एसएससी सीजीएल'), 'ssc/chsl': ('ssc-chsl','SSC CHSL','एसएससी सीएचएसएल'),
    'ssc/cpo': ('ssc-cpo','SSC CPO','एसएससी सीपीओ'), 'ssc/gd': ('ssc-gd','SSC GD','एसएससी जीडी'),
    'ssc/mts': ('ssc-mts','SSC MTS','एसएससी एमटीएस'), 'ssc/steno': ('ssc-steno','SSC Stenographer','एसएससी आशुलिपिक'),
    'gate/cse': ('gate-cse','GATE Computer Science','गेट कंप्यूटर विज्ञान'),
    'gate/ec': ('gate-ec','GATE Electronics and Communication','गेट इलेक्ट्रॉनिक्स एवं संचार'),
    'gate/da': ('gate-da','GATE Data Science and Artificial Intelligence','गेट डेटा विज्ञान एवं कृत्रिम बुद्धिमत्ता'),
    'next/paper-1': ('next-paper-1','NExT Paper 1 (source question bank)','नेक्स्ट पेपर 1 (प्रश्न बैंक)'),
}
NAMES = {
    'physics': ('Physics','भौतिकी'), 'chemistry': ('Chemistry','रसायन विज्ञान'), 'mathematics': ('Mathematics','गणित'), 'biology': ('Biology','जीव विज्ञान'),
    'quantitative-aptitude': ('Quantitative Aptitude','मात्रात्मक योग्यता'), 'reasoning': ('Reasoning','तर्कशक्ति'),
    'general-awareness': ('General Awareness','सामान्य जागरूकता'), 'english': ('English','अंग्रेज़ी'),
    'algorithms': ('Algorithms','कलन विधियाँ'), 'data-structures': ('Data Structures','डेटा संरचनाएँ'),
    'operating-system': ('Operating Systems','प्रचालन तंत्र'), 'computer-network': ('Computer Networks','कंप्यूटर नेटवर्क'),
    'computer-organization': ('Computer Organization','कंप्यूटर संगठन'), 'database-management-system': ('Database Management Systems','डेटाबेस प्रबंधन तंत्र'),
    'c-programming': ('C Programming','सी प्रोग्रामिंग'), 'compiler-design': ('Compiler Design','कंपाइलर अभिकल्पना'),
    'theory-of-computation': ('Theory of Computation','संगणना का सिद्धांत'), 'digital-logic': ('Digital Logic','डिजिटल तर्क'),
    'engineering-mathematics': ('Engineering Mathematics','अभियांत्रिकी गणित'), 'general-aptitude': ('General Aptitude','सामान्य अभिक्षमता'),
}
ALIASES = {'maths':'mathematics','botany':'biology','zoology':'biology','data-structure':'data-structures','general-aptitude-cse':'general-aptitude'}
PLACEHOLDERS = {'solution coming soon','no solution available','not available','n a','na','none','null'}
NUMBER = r'[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?'
IMAGE_MARKER = re.compile(r'\[Image:\s*([^\]\s]+)\s*\]',re.I)
MARKDOWN_IMAGE = re.compile(r'!\[[^\]]*\]\(([^\s)]+)\)')
HTML_IMAGE = re.compile(r'<img\b[^>]*\bsrc=[\"\']([^\"\']+)[\"\'][^>]*>',re.I)

def digest(s,n=10): return hashlib.sha256(s.encode()).hexdigest()[:n]
def short(s): return s if len(s)<=40 else s[:29].rstrip('-')+'-'+digest(s)
def title(s):
    text=s.replace('-',' ').title()
    return text if len(text)<=80 else text[:68]+' '+digest(text)
def image_name(url):
    ext = {'image/png':'.png','image/jpeg':'.jpg','image/webp':'.webp','image/gif':'.gif'}.get(url.split(';')[0][5:],'') if url.startswith('data:') else Path(urlparse(url).path).suffix.lower()
    return digest(url,32)+ext

def clean(s):
    # A standalone literal newline escape is not the LaTeX command \\nu.
    return re.sub(r'\\n(?=\s|$)','\n',s).replace('\r\n','\n').strip()
def normalize(s):
    # Whitespace INSIDE formula/code segments can be meaningful. Keep exact source there.
    return unicodedata.normalize('NFC',s).strip()
def placeholder(s): return re.sub(r'[^a-z0-9]+',' ',s.lower()).strip() in PLACEHOLDERS

def numeric(raw):
    """Represent only a scalar or a single closed interval. Never widen disjoint alternatives."""
    s=raw.strip()
    if re.fullmatch(NUMBER,s):
        v=Decimal(s)
        if not v.is_finite() or not math.isfinite(float(v)): raise ValueError('nonfinite')
        return format(v,'f'),'0','scalar'
    m=re.fullmatch(f'({NUMBER})\\s+to\\s+({NUMBER})',s,re.I)
    if m:
        lo,hi=map(Decimal,m.groups())
        if lo>hi or not all(math.isfinite(float(v)) for v in [lo,hi]): raise ValueError('invalid interval')
        return format((lo+hi)/2,'f'),format((hi-lo)/2,'f'),'closed_interval'
    raise ValueError('disjoint or unsupported numeric answer')

def writecsv(path,rows,fields):
    path.parent.mkdir(parents=True,exist_ok=True)
    with path.open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=fields);w.writeheader();w.writerows(rows)
def dump(path,obj): path.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')

def extract(text):
    urls=[]
    for pattern in [IMAGE_MARKER,MARKDOWN_IMAGE,HTML_IMAGE]: urls.extend(m.group(1) for m in pattern.finditer(text))
    return urls

def main():
    csv.field_size_limit(20_000_000)
    ap=argparse.ArgumentParser();ap.add_argument('--source',type=Path,default=ROOT/'all_questions_clean_v4.csv');ap.add_argument('--out',type=Path,required=True);a=ap.parse_args()
    out=a.out
    # Prevent stale bulk files silently surviving a rebuild, and preserve prior/user artifacts.
    if (out/'bulk').exists() or (out/'source-archive.jsonl').exists(): raise SystemExit('Output already contains a build; select a new --out directory.')
    out.mkdir(parents=True,exist_ok=True)
    initial_hash=hashlib.sha256(a.source.read_bytes()).hexdigest()
    with a.source.open(encoding='utf-8-sig',newline='') as f:
        reader=csv.DictReader(f)
        if reader.fieldnames!=SOURCE_COLUMNS: raise ValueError('Unexpected source headers: '+str(reader.fieldnames))
        rows=list(reader)
    if any(None in r or any(v is None for v in r.values()) for r in rows): raise ValueError('Malformed source CSV records')
    ids=[r['id'] for r in rows]
    if len(ids)!=len(set(ids)) or any(not x for x in ids): raise ValueError('Empty or duplicate source IDs')
    chapters={};subjects={};catalog=[];manifest={};fingerprints=collections.defaultdict(list);records=[];mapping=collections.Counter();normalizations=collections.Counter()
    for line,r in enumerate(rows,2):
        parts=urlparse(r['chapter_url']).path.strip('/').split('/');branch='/'.join(parts[:-2]);rawsubject=parts[-2];chapter=parts[-1]
        if branch not in EXAMS: raise ValueError(f'Unknown exam path: {r["chapter_url"]}')
        exam=EXAMS[branch][0];subject=ALIASES.get(rawsubject,rawsubject)
        if rawsubject=='full-exam-papers': subject=exam+'-mixed'
        subject=short(subject)
        subject_name,subject_hi=NAMES.get(subject,(title(rawsubject),None))
        if rawsubject=='full-exam-papers': subject_name=EXAMS[branch][1]+' — Mixed Paper'
        subjects.setdefault(subject,{'slug':subject,'nameEn':subject_name,'nameHi':subject_hi})
        topic=short((rawsubject+'-' if rawsubject in ['botany','zoology'] else '')+chapter)
        key=(subject,topic);chapter_name=title(chapter)
        entry={'subject':subject,'slug':topic,'nameEn':chapter_name,'nameHi':None,'sourceChapter':chapter,'sourceSubjects':[],'sourceBranches':[]}
        existing=chapters.setdefault(key,entry)
        if existing['sourceChapter']!=chapter: raise ValueError('Topic slug collision')
        for k,v in [('sourceSubjects',rawsubject),('sourceBranches',branch)]:
            if v not in existing[k]: existing[k].append(v)
        mapping[(branch,rawsubject,chapter,exam,subject,topic)]+=1
        q={c:'' for c in COLS}
        q.update(ref_id='PYQBOX-'+r['id'],exam=exam,subject=subject,topic=topic,type={'single':'MCQ_SINGLE','multi':'MCQ_MULTI','integer':'NUMERIC'}[r['type']],question_en=clean(r['question_text']),solution_en=clean(r['solution_text']),correct=r['correct_answer'].strip(),marks='1',negative_marks='0')
        reasons=[];notes=['hindi_missing','licence_unverified','practice_scoring'];flags=[x.strip() for x in r['quality_flags'].split('|') if x.strip()]
        level=re.search(r'\bL([123])\b',r['subtopic']);q['difficulty']={'1':'EASY','2':'MEDIUM','3':'HARD'}.get(level.group(1) if level else '', 'MEDIUM')
        if not level: notes.append('difficulty_defaulted')
        if not r['topic'].strip(): notes.append('fine_topic_missing')
        if chapter in {'other','general-core-topics','general','full-exam-papers'} or rawsubject=='full-exam-papers': notes.append('taxonomy_review_required')
        if not r['paper'].strip(): notes.append('paper_missing')
        if not r['share_url'].strip(): notes.append('source_url_missing')
        for l in 'ABCDE': q[f'option_{l.lower()}_en']=clean(r['option_'+l])
        if not q['solution_en'] or placeholder(q['solution_en']):
            if q['solution_en']: normalizations['solution_placeholder_removed']+=1
            q['solution_en']='';notes.append('solution_missing')
        real_solution=bool(q['solution_en'] or json.loads(r['solution_images']))
        if (r['has_solution'].upper()=='TRUE') != real_solution: notes.append('solution_flag_inconsistent')
        # Missing explanations and repeated stems are review notes, not defective answer structures.
        for flag in flags:
            if flag=='no_solution_available':
                if real_solution: notes.append('source_no_solution_flag_inconsistent')
            elif flag=='repeated_stem_warning': notes.append('source_repeated_stem_warning')
            else: reasons.append('source_'+flag.lower())
        solution_labels=re.findall(r'(?i:correct (?:answer|option)\s*(?:is|:|=)\s*(?:option\s*)?)[\(\[]?([A-F])(?:[\)\]\.]|\b)',r['solution_text'])
        if r['type']=='single' and any(label!=r['correct_answer'].strip() for label in solution_labels):
            reasons.append('solution_key_discrepancy_candidate')
        answer_mode='labels'
        if q['type']=='NUMERIC':
            try: q['correct'],q['numeric_tolerance'],answer_mode=numeric(q['correct'])
            except (ValueError,InvalidOperation): reasons.append('numeric_answer_requires_review');answer_mode='unsupported'
            if any(q[f'option_{l}_en'] for l in 'abcde'): reasons.append('numeric_has_options')
        else:
            labels=q['correct'].upper().replace(' ','').split(',');q['correct']=','.join(sorted(set(labels)))
            if not labels or any(l not in list('ABCDEF') for l in labels) or len(labels)!=len(set(labels)) or (q['type']=='MCQ_SINGLE' and len(labels)!=1): reasons.append('invalid_answer_labels')
            opts=[(l,q[f'option_{l.lower()}_en']) for l in 'ABCDEF' if q[f'option_{l.lower()}_en']]
            if len(opts)<2 or any(not q[f'option_{l.lower()}_en'] for l in labels if l in list('ABCDEF')): reasons.append('missing_required_option')
            # Source normally has A-D; a missing D is retained for review rather than assumed intentional.
            if any(not q[f'option_{l}_en'] for l in 'abcd'): reasons.append('incomplete_four_option_source')
            if len({normalize(v) for _,v in opts})<len(opts): reasons.append('duplicate_option_text')
        images={};option_images={}
        for l in 'abcdef':
            found=extract(q[f'option_{l}_en'])
            if found: option_images[l.upper()]=found;reasons.append('option_images_need_layout')
        for kind,src,field in [('question','question_images','question_en'),('solution','solution_images','solution_en')]:
            urls=json.loads(r[src])
            if not isinstance(urls,list) or any(not isinstance(u,str) for u in urls): raise ValueError('Malformed image list')
            inline=extract(q[field]);combined=list(dict.fromkeys(urls+inline))
            if any(u not in urls for u in inline): normalizations['inline_image_reference_recovered']+=1
            if len(combined)>1: reasons.append(kind+'_multiple_images_need_layout')
            images[kind]=combined
            if combined: q[kind+'_image']=image_name(combined[0])
            # The renderer only supports one separate question/solution image; strip markers only when safely represented.
            if len(combined)==1 and not option_images:
                old=q[field]
                for pattern in [IMAGE_MARKER,MARKDOWN_IMAGE,HTML_IMAGE]: q[field]=pattern.sub('',q[field])
                q[field]=re.sub(r'\n[ \t]*\n(?:[ \t]*\n)+','\n\n',q[field]).strip()
                if old!=q[field]: normalizations['inline_image_marker_removed']+=1
            for i,u in enumerate(combined):
                if not (u.startswith('https://') or u.startswith('data:image/')): reasons.append('unsupported_image_url')
                manifest.setdefault(u,{'url':u,'filename':image_name(u),'references':[]})['references'].append({'refId':q['ref_id'],'kind':kind,'position':i})
        for label,urls in option_images.items():
            for i,u in enumerate(urls): manifest.setdefault(u,{'url':u,'filename':image_name(u),'references':[]})['references'].append({'refId':q['ref_id'],'kind':'option_'+label,'position':i})
        if re.search(r'\n\s*Your answer\s*$',q['question_en'],re.I):
            q['question_en']=re.sub(r'\n\s*Your answer\s*$','',q['question_en'],flags=re.I).rstrip();normalizations['numeric_ui_suffix_removed']+=1
        if not q['question_en']: reasons.append('empty_prompt')
        elif len(q['question_en'])<20: notes.append('short_prompt_manual_check')
        if re.search(r'\b(?:shown in (?:the )?figure|following figure|figure (?:given )?below|given figure|diagram below)\b',q['question_en'],re.I) and not images['question']:
            reasons.append('figure_reference_without_asset')
        fields=['question_en','solution_en']+[f'option_{l}_en' for l in 'abcdef']
        for field in fields:
            text=q[field]
            if len(text)>(5000 if field.startswith('option') else 20000): reasons.append('field_length_limit')
            if '\ufffd' in text or re.search(r'[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]',text): reasons.append('invalid_text_character')
            if len(re.findall(r'(?<!\\)\$',text))%2: notes.append('unbalanced_dollar_delimiter')
        if len(q['ref_id'])>80: reasons.append('ref_id_length_limit')
        if not re.fullmatch(r'(?:19|20)\d{2}',r['year']): reasons.append('invalid_year')
        years=re.findall(r'\b(?:19|20)\d{2}\b',r['paper'])
        if years and r['year'] not in years: reasons.append('paper_year_mismatch')
        provenance=' | '.join(x for x in [r['paper'],r['share_url']] if x)
        if len(provenance)>200: provenance=r['share_url'] if len(r['share_url'])<=200 else 'PYQBox | '+r['id'];notes.append('full_source_in_catalog')
        q['source']=provenance or 'PYQBox | '+r['id']
        fingerprint_data=[exam,normalize(q['question_en']),[(l,normalize(q[f'option_{l.lower()}_en'])) for l in 'ABCDEF'],images['question']]
        fp=digest(json.dumps(fingerprint_data,ensure_ascii=False),64)
        signature=[q['type'],q['correct'],q['numeric_tolerance']]
        fingerprints[fp].append((q['ref_id'],signature))
        tags=['pyq' if r['paper'] else 'source-question-bank','year:'+r['year'],'chapter:'+digest(chapter),'topic:'+digest(r['topic']),'subtopic:'+digest(r['subtopic']),'hindi-pending','practice-scoring','licence-unverified']
        if rawsubject in ['botany','zoology']: tags.append(rawsubject)
        if 'solution_missing' in notes: tags.append('solution-missing')
        if not level: tags.append('difficulty-unverified')
        if 'taxonomy_review_required' in notes: tags.append('taxonomy-review')
        if answer_mode=='closed_interval': tags.append('numeric-range-mapped')
        q['tags']=','.join(tags)
        catalog.append({'refId':q['ref_id'],'sourceRow':line,'category':'COMPETITIVE','exam':exam,'subject':subject,'sourceBranch':branch,'sourceSubject':rawsubject,'sourceChapterUrl':r['chapter_url'],'chapter':chapter,'topicSlug':topic,'fineTopic':r['topic'],'subtopic':r['subtopic'],'paper':r['paper'],'year':r['year'],'originalAnswer':r['correct_answer'],'answerMode':answer_mode,'questionImages':images['question'],'solutionImages':images['solution'],'optionImages':option_images,'source':r['share_url'],'fingerprint':fp,'notes':sorted(set(notes))})
        records.append((q,reasons,notes,fp,line,r))
    duplicates=[];conflict=set();redundant=set();canonical_by_ref={}
    by_ref={record[0]['ref_id']:record for record in records}
    for fp,group in fingerprints.items():
        if len(group)>1:
            clash=len({json.dumps(a) for _,a in group})>1
            # Do not keep an unclassified mixed-paper copy when a valid subject-specific copy exists.
            canonical=min((i for i,_ in group),key=lambda ref:(bool(by_ref[ref][1]),'taxonomy_review_required' in by_ref[ref][2],not bool(by_ref[ref][0]['solution_en']),by_ref[ref][4]))
            duplicates.append({'fingerprint':fp,'refIds':[i for i,_ in group],'answerConflict':clash,'canonicalRef':None if clash else canonical,'classifications':[{'refId':i,'subject':by_ref[i][0]['subject'],'topic':by_ref[i][0]['topic'],'paper':by_ref[i][5]['paper']} for i,_ in group]})
            if clash: conflict.update(i for i,_ in group)
            else:
                redundant.update(i for i,_ in group if i!=canonical)
                canonical_by_ref.update({i:canonical for i,_ in group if i!=canonical})
    ready=[];pending=[];held=[];audit=[];reason_counts=collections.Counter();note_counts=collections.Counter()
    for q,reasons,notes,fp,line,r in records:
        if q['ref_id'] in conflict: reasons.append('duplicate_answer_conflict')
        if q['ref_id'] in redundant:
            reasons.append('exact_duplicate');notes.append('duplicate_of:'+canonical_by_ref[q['ref_id']])
        reasons=sorted(set(reasons));notes=sorted(set(notes));reason_counts.update(reasons);note_counts.update('duplicate_occurrence' if n.startswith('duplicate_of:') else n for n in notes)
        disposition='review' if reasons else 'assets_pending' if q['question_image'] or q['solution_image'] else 'ready_en'
        (held if reasons else pending if disposition=='assets_pending' else ready).append(q)
        audit.append({'source_row':line,'ref_id':q['ref_id'],'disposition':disposition,'reasons':'|'.join(reasons),'notes':'|'.join(notes),'source_flags':r['quality_flags']})
    for entry in catalog:
        if entry['refId'] in canonical_by_ref: entry['duplicateOf']=canonical_by_ref[entry['refId']]
    writecsv(out/'review.csv',audit,['source_row','ref_id','disposition','reasons','notes','source_flags'])
    translation_fields=['ref_id','question_en','question_hi']+[f'option_{l}_{lang}' for l in 'abcdef' for lang in ['en','hi']]+['solution_en','solution_hi','translation_status','reviewer']
    writecsv(out/'translation-worklist.csv',({**{k:q.get(k,'') for k in translation_fields},'translation_status':'PENDING'} for q,*_ in records),translation_fields)
    writecsv(out/'held-questions.csv',held,COLS);writecsv(out/'assets-pending.csv',pending,COLS)
    batches=[]
    for exam in sorted({q['exam'] for q in ready}):
        group=sorted([q for q in ready if q['exam']==exam],key=lambda q:(q['subject'],q['topic'],q['ref_id']))
        for i in range(0,len(group),1000):
            p=out/'bulk'/f'{exam}-{i//1000+1:03d}.csv';writecsv(p,group[i:i+1000],COLS);batches.append({'file':str(p.relative_to(out)),'rows':len(group[i:i+1000])})
    dump(out/'catalog.json',catalog);dump(out/'images.json',list(manifest.values()));dump(out/'duplicates.json',duplicates)
    numeric_cases=[]
    for (q,*_),c in zip(records,catalog):
        if c['answerMode']=='closed_interval':
            lo,hi=map(float,re.split(r'\s+to\s+',c['originalAnswer'],flags=re.I))
            numeric_cases.append({'refId':q['ref_id'],'answer':float(q['correct']),'tolerance':float(q['numeric_tolerance']),'lo':lo,'hi':hi})
    dump(out/'numeric-cases.json',numeric_cases)
    taxonomy={'exams':[{'slug':s,'nameEn':en,'nameHi':hi,'category':'COMPETITIVE'} for branch,(s,en,hi) in EXAMS.items() if any(c['sourceBranch']==branch for c in catalog)],'subjects':sorted(subjects.values(),key=lambda x:x['slug']),'topics':sorted(chapters.values(),key=lambda x:(x['subject'],x['slug']))}
    dump(out/'taxonomy.json',taxonomy)
    writecsv(out/'taxonomy-mapping.csv',[dict(zip(['source_branch','source_subject','source_chapter','exam','subject','topic'],k))|{'questions':v} for k,v in sorted(mapping.items())],['source_branch','source_subject','source_chapter','exam','subject','topic','questions'])
    stats={'source':a.source.name,'sourceSha256':initial_hash,'total':len(rows),'readyEnglish':len(ready),'assetsPending':len(pending),'heldForReview':len(held),'hindiAvailable':0,'missingSolutions':note_counts['solution_missing'],'uniqueImageUrls':len(manifest),'duplicateGroups':len(duplicates),'conflictingDuplicateGroups':sum(x['answerConflict'] for x in duplicates),'reviewReasons':dict(reason_counts),'notes':dict(note_counts),'normalizations':dict(normalizations),'exams':dict(collections.Counter(q['exam'] for q,*_ in records)),'subjects':dict(collections.Counter(q['subject'] for q,*_ in records)),'questionTypes':dict(collections.Counter(q['type'] for q,*_ in records)),'numericAnswerModes':dict(collections.Counter(c['answerMode'] for c in catalog if c['answerMode']!='labels')),'chapters':len(chapters),'missingFineTopics':sum(not r['topic'].strip() for r in rows),'genericSubtopics':sum(bool(re.fullmatch(r'Level L[123]',r['subtopic'])) for r in rows),'sourcePapers':len({r['paper'] for r in rows if r['paper']}),'sourceYearRange':[min(int(r['year']) for r in rows),max(int(r['year']) for r in rows)],'batches':batches}
    assert len(ready)+len(pending)+len(held)==len(rows)
    audit_by_ref={r['ref_id']:r for r in audit}
    for name,keys in [('chapter-summary',['exam','subject','chapter']),('paper-summary',['exam','paper','year']),('year-summary',['exam','year'])]:
        groups=collections.defaultdict(collections.Counter)
        for r in catalog:
            g=groups[tuple(r[k] for k in keys)];g['total']+=1;g[audit_by_ref[r['refId']]['disposition']]+=1;g['missing_solution']+='solution_missing' in r['notes']
        metrics=['total','ready_en','assets_pending','review','missing_solution']
        writecsv(out/(name+'.csv'),[dict(zip(keys,k))|{n:v[n] for n in metrics} for k,v in sorted(groups.items())],keys+metrics)
    dump(out/'report.json',stats)
    with (out/'source-archive.jsonl').open('w',encoding='utf-8') as f:
        for r in rows: f.write(json.dumps(r,ensure_ascii=False)+'\n')
    if hashlib.sha256(a.source.read_bytes()).hexdigest()!=initial_hash: raise ValueError('Source changed during processing')
    print(json.dumps({k:v for k,v in stats.items() if k!='batches'},ensure_ascii=False,indent=2))
if __name__=='__main__': main()
