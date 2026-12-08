#!/usr/bin/env python3
"""Compare patched scrapers with frozen originals on captured real-site HTML, offline."""
import argparse,hashlib,importlib.util,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]

def module(path,label):
    spec=importlib.util.spec_from_file_location(label,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m

def parse(m,name,html,chapter):return m.parse_question_card(html,chapter) if name=='v4' else m.parse_card_worker((html,chapter))
def main():
    ap=argparse.ArgumentParser();ap.add_argument('--data',type=Path,default=ROOT/'data/solution-site-audit-20261117');a=ap.parse_args();p=a.data;samples={}
    for f in sorted((p/'chapters').glob('*.json')):
        ch=json.loads(f.read_text());sample=p/'samples'/(hashlib.sha256(ch['chapter_url'].encode()).hexdigest()+'.html')
        if sample.exists():samples.setdefault(ch['exam'],(sample,ch['chapter_url']))
    results=[]
    for name in ['v4','turbo']:
        old=module(p/'scraper-baseline'/f'pyqbox_scraper_{name}.py','before_'+name);new=module(ROOT/f'pyqbox_scraper_{name}.py','after_'+name)
        for exam,(path,chapter) in sorted(samples.items()):
            html=path.read_text();before,before_error,_=parse(old,name,html,chapter);after,after_error,_=parse(new,name,html,chapter)
            assert before and after,(name,exam,before_error,after_error)
            for k in before:
                if k not in ['has_solution','quality_flags']:assert before[k]==after[k],(name,exam,k)
            results.append({'scraper':name,'exam':exam,'id':after['id'],'old_has_solution':before['has_solution'],'new_has_solution':after['has_solution'],'all_content_and_answer_fields_unchanged':True})
    report={'status':'PASS','real_html_cases':len(results),'scraper_hashes':{name:hashlib.sha256((ROOT/f'pyqbox_scraper_{name}.py').read_bytes()).hexdigest() for name in ['v4','turbo']},'cases':results}
    (p/'fixed-scraper-validation.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps({k:v for k,v in report.items() if k!='cases'},indent=2))
if __name__=='__main__':main()
