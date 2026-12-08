#!/usr/bin/env python3
"""Independent full-source reconciliation, media and real-importer round-trip verification.
Intentionally does not import prepare.py or assets.py.
"""
import argparse,collections,csv,hashlib,json,re,zipfile
from decimal import Decimal
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]

def readcsv(p):
    with p.open(encoding='utf-8-sig',newline='') as f:
        reader=csv.DictReader(f);fields=reader.fieldnames;return fields,list(reader)
def h(obj): return hashlib.sha256(json.dumps(obj,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
def tidied(s): return re.sub(r'\\n(?=\s|$)','\n',s).replace('\r\n','\n').strip()
PATTERNS=[re.compile(r'\[Image:\s*([^\]\s]+)\s*\]',re.I),re.compile(r'!\[[^\]]*\]\(([^\s)]+)\)'),re.compile(r'<img\b[^>]*\bsrc=[\"\']([^\"\']+)[\"\'][^>]*>',re.I)]
def inline(text): return [m.group(1) for p in PATTERNS for m in p.finditer(text)]
def main():
    csv.field_size_limit(20_000_000)
    ap=argparse.ArgumentParser();ap.add_argument('--source',type=Path,default=ROOT/'all_questions_clean_v4.csv');ap.add_argument('--data',type=Path,required=True);a=ap.parse_args();p=a.data
    checks=[]
    def check(condition,label):
        if not condition: raise AssertionError(label)
        checks.append(label)
    _,source=readcsv(a.source);raw={'PYQBOX-'+r['id']:r for r in source}
    archived=[json.loads(s) for s in (p/'source-archive.jsonl').open()]
    check(archived==source,'Every source record is archived exactly and in order')
    report=json.loads((p/'report.json').read_text());check(hashlib.sha256(a.source.read_bytes()).hexdigest()==report['sourceSha256'],'Current source checksum matches the prepared snapshot')
    check(len(raw)==len(source)==report['total'],'Source IDs are unique and counts agree')
    catalog=json.loads((p/'catalog.json').read_text());cat={r['refId']:r for r in catalog}
    check(len(cat)==len(catalog)==len(raw) and cat.keys()==raw.keys(),'Catalog covers each source ID once')
    _,review=readcsv(p/'review.csv');audit={r['ref_id']:r for r in review}
    check(audit.keys()==raw.keys() and len(review)==len(raw),'Review ledger covers every source ID once')
    mapping={}
    for slug,field in [('exam','exams'),('subject','subjects')]:
        check(dict(collections.Counter(c[slug] for c in catalog))==report[field],f'{field} counts reconcile')
    taxonomy=json.loads((p/'taxonomy.json').read_text());exams={r['slug'] for r in taxonomy['exams']};subjects={r['slug'] for r in taxonomy['subjects']};topics={(r['subject'],r['slug']) for r in taxonomy['topics']}
    check(len(topics)==len(taxonomy['topics'])==report['chapters'],'Taxonomy topic keys are unique')
    check(all(c['exam'] in exams and c['subject'] in subjects and (c['subject'],c['topicSlug']) in topics for c in catalog),'Every question resolves to a declared exam, subject and topic')
    _,held=readcsv(p/'held-questions.csv');_,pending=readcsv(p/'assets-pending.csv');batchrows=[];bulkfiles=sorted((p/'bulk').glob('*.csv'));textrows=[]
    all_expected={}
    numeric_intervals=0
    for file in bulkfiles:
        fields,rows=readcsv(file);check(0<len(rows)<=5000,f'{file.name}: bulk row limit')
        check(file.stat().st_size<50*1024*1024,f'{file.name}: file size limit')
        if any(re.search(r'[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]',value) for row in rows for value in row.values()): raise AssertionError('XML-invalid character escaped into '+file.name)
        batchrows.extend(rows)
        if not file.name.startswith('with-images'): textrows.extend(rows)
        for q in rows:
            if q['ref_id'] in all_expected: raise AssertionError('Duplicate bulk ref '+q['ref_id'])
            all_expected[q['ref_id']]=(file.name,q)
        images={r[k] for r in rows for k in ['question_image','solution_image'] if r[k]}
        if file.name.startswith('with-images'):
            zpath=file.with_suffix('.zip');check(zpath.stat().st_size<50*1024*1024,f'{file.name}: ZIP size limit')
            with zipfile.ZipFile(zpath) as z:
                check(z.testzip() is None,f'{file.name}: ZIP CRC verification')
                check(set(z.namelist())==images and len(z.namelist())==len(images),f'{file.name}: exact ZIP filename coverage')
                for name in images:
                    check(hashlib.sha256(z.read(name)).digest()==hashlib.sha256((p/'images'/name).read_bytes()).digest(),f'{file.name}: image bytes match {name}')
        else: check(not images,f'{file.name}: text-only sheet has no missing assets')
    all_partition=held+pending+textrows
    ids=[r['ref_id'] for r in all_partition]
    check(len(ids)==len(set(ids))==len(raw) and set(ids)==set(raw),'Held + pending assets + text batches form an exact source partition')
    check(len(held)==report['heldForReview'] and len(pending)==report['assetsPending'] and len(textrows)==report['readyEnglish'],'Preparation disposition totals match')
    by_ref={r['ref_id']:r for r in all_partition}
    duplicates=json.loads((p/'duplicates.json').read_text())
    for group in duplicates:
        canonical=group.get('canonicalRef')
        if group['answerConflict']:
            if any(audit[ref]['disposition']!='review' for ref in group['refIds']): raise AssertionError('Conflicting duplicate escaped review')
        else:
            for ref in group['refIds']:
                if ref!=canonical and ('exact_duplicate' not in audit[ref]['reasons'] or cat[ref].get('duplicateOf')!=canonical): raise AssertionError('Duplicate provenance lost '+ref)
    checks.append('Every duplicate has an explicit canonical link or is held for key conflict')
    option_fields=[f'option_{l}_en' for l in 'abcde']
    for q in all_partition:
        ref=q['ref_id'];r=raw[ref];c=cat[ref]
        if q['ref_id']!='PYQBOX-'+r['id']: raise AssertionError('Rewritten ID: '+ref)
        if q['type']!={'single':'MCQ_SINGLE','multi':'MCQ_MULTI','integer':'NUMERIC'}[r['type']]: raise AssertionError('Rewritten type: '+ref)
        if any(q[f]!=tidied(r['option_'+f[7].upper()]) for f in option_fields): raise AssertionError('Changed option: '+ref)
        # Verify all text changes are confined to declared newline, placeholder, image marker and UI suffix cleanup.
        for kind,outfield,infield in [('question','question_en','question_text'),('solution','solution_en','solution_text')]:
            expected=tidied(r[infield])
            if kind=='solution' and re.sub(r'[^a-z0-9]+',' ',expected.lower()).strip() in {'solution coming soon','no solution available','not available','n a','na','none','null'}: expected=''
            if len(c[kind+'Images'])==1 and not c['optionImages']:
                for pattern in PATTERNS: expected=pattern.sub('',expected)
                expected=re.sub(r'\n[ \t]*\n(?:[ \t]*\n)+','\n\n',expected).strip()
            if kind=='question': expected=re.sub(r'\n\s*Your answer\s*$','',expected,flags=re.I).rstrip()
            if q[outfield]!=expected: raise AssertionError(f'Undeclared text edit in {ref} {outfield}')
        for kind in ['question','solution']:
            original=json.loads(r[kind+'_images']);expected=list(dict.fromkeys(original+inline(tidied(r[kind+'_text']))))
            if c[kind+'Images']!=expected: raise AssertionError('Lost/reordered image reference '+ref)
        if q['type']=='NUMERIC' and c['answerMode']!='unsupported':
            answer=Decimal(q['correct']);tol=Decimal(q['numeric_tolerance'])
            if c['answerMode']=='closed_interval':
                lo,hi=map(Decimal,re.split(r'\s+to\s+',r['correct_answer'],flags=re.I))
                if answer-tol!=lo or answer+tol!=hi: raise AssertionError('Numeric interval changed '+ref)
                numeric_intervals+=1
            elif answer!=Decimal(r['correct_answer']): raise AssertionError('Numeric scalar changed '+ref)
        elif q['type']!='NUMERIC':
            if set(q['correct'].split(','))!=set(r['correct_answer'].upper().replace(' ','').split(',')): raise AssertionError('Correct labels changed '+ref)
    checks.append(f'All {len(all_partition)} source rows preserve text, options, types, answers and ordered images under declared transforms')
    check(numeric_intervals==report['numericAnswerModes']['closed_interval'],'Every numeric interval preserves both source endpoints')
    # Verify all image associations, including option images held outside of bulk upload.
    manifest=json.loads((p/'images.json').read_text());by_url={r['url']:r for r in manifest};expected_refs=collections.defaultdict(list)
    for c in catalog:
        for kind,key in [('question','questionImages'),('solution','solutionImages')]:
            for i,u in enumerate(c[key]): expected_refs[u].append({'refId':c['refId'],'kind':kind,'position':i})
        for label,urls in c['optionImages'].items():
            for i,u in enumerate(urls): expected_refs[u].append({'refId':c['refId'],'kind':'option_'+label,'position':i})
    check(len({r['filename'] for r in manifest})==len(manifest),'Image filenames are collision-free')
    check(by_url.keys()==expected_refs.keys() and len(by_url)==len(manifest),'Image manifest URL coverage and uniqueness')
    check(all(v['references']==expected_refs[u] for u,v in by_url.items()),'All image positions and option associations reconcile')
    assets=json.loads((p/'asset-report.json').read_text());assetmap={r['url']:r for r in assets};check(assetmap.keys()==by_url.keys(),'Every image URL has an asset outcome')
    for r in assets:
        if r['status']=='ok':
            path=p/'images'/r['filename']
            if not path.exists() or hashlib.sha256(path.read_bytes()).hexdigest()!=r['sha256'] or path.stat().st_size>5*1024*1024: raise AssertionError('Invalid cached image '+r['filename'])
    checks.append('Every verified asset has matching cached bytes and fits the importer size limit')
    _,failures=readcsv(p/'asset-failures.csv');_,final=readcsv(p/'final-status.csv');finalby={r['ref_id']:r for r in final}
    check(len(batchrows)+len(held)+len(failures)==len(raw),'Packaged + editorial holds + asset failures account for all source rows')
    check(set(finalby)==set(raw) and len(final)==len(raw),'Final status covers every source row once')
    check({r['ref_id'] for r in batchrows}=={r['ref_id'] for r in final if r['disposition'] in ['ready_en','ready_with_images']},'Final readiness equals bulk membership')
    for name in ['chapter-summary.csv','paper-summary.csv','year-summary.csv']:
        _,summary=readcsv(p/name);check(sum(int(x['total']) for x in summary)==len(raw),name+' totals reconcile')
    # Independently reconstruct each input payload and compare hashes from the ACTUAL ImportService.
    roundtrip=[];validation=[]
    for mode in ['text','image']:
        roundtrip.extend(json.loads(s) for s in (p/f'{mode}-roundtrip.jsonl').open() if s.strip())
        validation.extend(json.loads((p/f'{mode}-validation.json').read_text()))
    check(len(roundtrip)==len(batchrows) and len({r['refId'] for r in roundtrip})==len(batchrows),'Real-importer output covers every packaged ref exactly once')
    for actual in roundtrip:
        ref=actual['refId'];file,q=all_expected[ref];opts=[] if q['type']=='NUMERIC' else [[l,q[f'option_{l.lower()}_en'],q[f'option_{l.lower()}_hi']] for l in 'ABCDEF' if q[f'option_{l.lower()}_en'] or q[f'option_{l.lower()}_hi']]
        text=[ref,q['type'],q['difficulty'],q['question_en'],q['question_hi'],q['solution_en'],q['solution_hi'],opts,q['tags'].split(','),q['source'],q['licence'],q['exam'],q['subject'],q['subject']+':'+q['topic'],('/uploads/questions/'+q['question_image']) if q['question_image'] else '',('/uploads/questions/'+q['solution_image']) if q['solution_image'] else '']
        if actual['file']!=file or actual['textHash']!=h(text): raise AssertionError('Real importer changed text or taxonomy for '+ref)
        if q['type']=='NUMERIC':
            if actual['correctNumeric']!=float(q['correct']) or actual['numericTolerance']!=float(q['numeric_tolerance']): raise AssertionError('Real importer changed numeric key '+ref)
        elif actual['correctLabels']!=q['correct'].split(','): raise AssertionError('Real importer changed labels '+ref)
        if actual['marks']!=float(q['marks']) or actual['negativeMarks']!=float(q['negative_marks']) or actual['classLevel'] is not None: raise AssertionError('Real importer changed scoring/class '+ref)
    checks.append(f'All {len(roundtrip)} real-importer payloads preserve every text, taxonomy, option, answer, scoring and media field')
    check(sum(r['valid'] for r in validation)==len(batchrows) and all(not r['errors'] and not r['newTopics'] for r in validation),'Every bulk row passes the real importer without errors or undeclared taxonomy')
    excel=[json.loads(s) for s in (p/'xlsx-roundtrip.jsonl').open() if s.strip()]
    csv_by_ref={r['refId']:r for r in roundtrip}
    check(len(excel)==len(batchrows) and len({r['refId'] for r in excel})==len(batchrows),'Excel importer covers every packaged ref exactly once')
    for r in excel:
        expected=csv_by_ref[r['refId']]
        if {k:v for k,v in r.items() if k!='file'}!={k:v for k,v in expected.items() if k!='file'}: raise AssertionError('Excel/CSV ingestion differs '+r['refId'])
    excel_validation=json.loads((p/'xlsx-validation.json').read_text())
    check(sum(r['valid'] for r in excel_validation)==len(batchrows) and all(not r['errors'] and not r['newTopics'] for r in excel_validation),'Excel and CSV importer paths preserve identical payloads with zero row errors')
    numeric=json.loads((p/'numeric-scoring-validation.json').read_text())
    check(numeric['status']=='PASS' and numeric['intervals']==numeric_intervals,'Every numeric interval passed the actual scoring function')
    result={'sourceSha256':report['sourceSha256'],'sourceRows':len(raw),'packagedRows':len(batchrows),'heldRows':len(held),'assetBlockedRows':len(failures),'realImporterValidatedRows':len(roundtrip),'excelImporterValidatedRows':len(excel),'numericIntervalsVerified':numeric_intervals,'uniqueImages':len(manifest),'checksPassed':len(checks),'status':'PASS','checks':checks}
    (p/'independent-verification.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps({k:v for k,v in result.items() if k!='checks'},indent=2))
if __name__=='__main__':main()
