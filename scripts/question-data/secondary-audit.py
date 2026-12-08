#!/usr/bin/env python3
"""Secondary review candidates; these are signals, never automatic key corrections."""
import argparse,csv,collections,hashlib,json,re,unicodedata
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
def normalized(s): return re.sub(r'\s+',' ',unicodedata.normalize('NFC',s)).strip()
def main():
    ap=argparse.ArgumentParser();ap.add_argument('--source',type=Path,default=ROOT/'all_questions_clean_v4.csv');ap.add_argument('--data',type=Path,required=True);a=ap.parse_args()
    csv.field_size_limit(20_000_000)
    with a.source.open(encoding='utf-8-sig',newline='') as f:rows=list(csv.DictReader(f))
    catalog={r['refId']:r for r in json.loads((a.data/'catalog.json').read_text())};groups=collections.defaultdict(list);answer_hints=[]
    for r in rows:
        ref='PYQBOX-'+r['id'];c=catalog[ref]
        data=[r['type'],normalized(r['question_text']),[normalized(r['option_'+l]) for l in 'ABCDE'],json.loads(r['question_images'])]
        fp=hashlib.sha256(json.dumps(data,ensure_ascii=False).encode()).hexdigest();groups[fp].append({'refId':ref,'exam':c['exam'],'subject':c['subject'],'paper':r['paper'],'answer':r['correct_answer']})
        matches=re.findall(r'(?i:correct (?:answer|option)\s*(?:is|:|=)\s*(?:option\s*)?)[\(\[]?([A-F])(?:[\)\]\.]|\b)',r['solution_text'])
        if matches and r['type']=='single' and any(m!=r['correct_answer'].strip() for m in matches): answer_hints.append({'refId':ref,'key':r['correct_answer'],'explicitSolutionLabels':matches,'status':'REVIEW_CANDIDATE_NOT_PROOF'})
    candidates=[{'fingerprint':fp,'sameExam':len({r['exam'] for r in group})==1,'answerConflict':len({r['answer'] for r in group})>1,'rows':group} for fp,group in groups.items() if len(group)>1]
    result={'normalization':'NFC and collapsed whitespace; candidate reporting only, no automatic deletion or answer changes','duplicateCandidateGroups':len(candidates),'withinSingleExamGroups':sum(x['sameExam'] for x in candidates),'crossExamGroups':sum(not x['sameExam'] for x in candidates),'answerConflictCandidateGroups':sum(x['answerConflict'] for x in candidates),'explicitSolutionKeyCandidates':len(answer_hints),'duplicateCandidates':candidates,'solutionKeyCandidates':answer_hints}
    (a.data/'secondary-review-candidates.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps({k:v for k,v in result.items() if k not in ['duplicateCandidates','solutionKeyCandidates']},indent=2))
if __name__=='__main__':main()
