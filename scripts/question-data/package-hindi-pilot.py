#!/usr/bin/env python3
"""Package reviewed-by-assistant pilot candidates without changing source keys or source files.
Every output is still an unapproved Draft; source-problem cases are excluded from the import sheet.
"""
import argparse,collections,csv,hashlib,json,math,re,shutil,zipfile
from fractions import Fraction
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
MATH=re.compile(r'\$\$.*?\$\$|\$[^$]+\$',re.S)

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--pilot',type=Path,default=ROOT/'data/hindi-solution-pilot-20261117');ap.add_argument('--bank',type=Path,default=ROOT/'data/question-bank-v4-verified-20261117');a=ap.parse_args();p=a.pilot
    source=json.loads((p/'source-pilot.json').read_text());byref={q['ref_id']:q for q in source};proposals=json.loads((p/'reviewed-generation/model-proposals.json').read_text());edits=[]
    def edit(r,field,value,reason):
        before=r[field]
        if before!=value:edits.append({'ref_id':r['ref_id'],'field':field,'reason':reason,'before_sha256':hashlib.sha256(before.encode()).hexdigest(),'after_sha256':hashlib.sha256(value.encode()).hexdigest()});r[field]=value
    for r in proposals:
        ref=r['ref_id']
        if ref=='PYQBOX-gate-da_calculus--optimization_7':
            edit(r,'question_hi',r['question_hi'].replace('पूर्णांकित','सन्निकटित'),'Round to one decimal place; do not imply rounding to an integer.')
            edit(r,'solution_hi',r['solution_hi'].replace('पूर्णांकित','सन्निकटित'),'Consistent Hindi rounding terminology.')
        if ref=='PYQBOX-gate-ec_gate-ec-2010_60':
            edit(r,'solution_hi',r['solution_hi'].replace('दहाई स्थान','आधार-8 का दूसरा स्थान').replace('सैकड़ा स्थान','आधार-8 का तीसरा स्थान'),'Base-8 place values are not decimal tens/hundreds.')
        if ref=='PYQBOX-d6855824-826a-4462-9285-1023603190bd':
            edit(r,'solution_en','Albumin is a water-soluble globular protein. Among the given choices, albumin is the water-soluble option, so B is correct.','Remove unnecessary blanket claims about all globular proteins.')
            edit(r,'solution_hi','ऐल्बुमिन एक जल-विलेय गोलाकार (globular) प्रोटीन है। दिए गए विकल्पों में जल में विलेय प्रोटीन ऐल्बुमिन है; इसलिए विकल्प B सही है।','Match the concise English explanation without overgeneralization.')
        if ref=='PYQBOX-ca50c375-beb1-4131-82dd-e32d75eed092':
            edit(r,'question_hi','निम्नलिखित में से कौन-सा पौधा एकगृही (monoecious) है?','Use unambiguous monoecious terminology for a whole plant.')
            edit(r,'solution_en','Pinus bears male and female cones on the same individual tree. A plant with both kinds of reproductive structures on the same individual is monoecious. Therefore B, Pinus, is correct.','Keep the required concept and avoid unnecessary distractor-specific botanical generalizations.')
            edit(r,'solution_hi','एक ही पाइनस वृक्ष पर नर तथा मादा दोनों शंकु बनते हैं। जिस पौधे पर दोनों प्रकार की जनन संरचनाएँ एक ही व्यष्टि पर होती हैं, वह एकगृही (monoecious) होता है। इसलिए विकल्प B, पाइनस, सही है।','Align botanical terminology and English/Hindi scope.')
        if ref=='PYQBOX-sscebac4a2747e1c04':
            edit(r,'solution_en','Milk of magnesia is an aqueous suspension of magnesium hydroxide. The school-textbook pH scale shows its approximate pH as 10; among these choices C (10) is the expected answer. This is an approximate educational value, not a concentration-independent constant.','Use the NCERT school approximation and avoid confusing mildness with weak-base dissociation.')
            edit(r,'solution_hi','मिल्क ऑफ मैग्नीशिया, मैग्नीशियम हाइड्रॉक्साइड का जलीय निलंबन है। विद्यालयी पाठ्यपुस्तक के pH पैमाने पर इसका लगभग pH 10 दर्शाया जाता है। इसलिए दिए गए विकल्पों में C (10) अपेक्षित उत्तर है। यह सन्निकट मान है, सांद्रता से स्वतंत्र कोई नियतांक नहीं।','Match the documented approximate pH value; remove the ambiguous weak-base wording.')
        if ref=='PYQBOX-ssc5ec2ce2c982b79d':
            edit(r,'question_hi','श्रृंखला में लुप्त अक्षर ज्ञात कीजिए: '+r['question_hi'],'Add a natural Hindi instruction while preserving the tested Latin-letter sequence and source formula.')
    facts={
        'PYQBOX-ssc04ef63f82264c93':['https://periodic-table.rsc.org/element/29/copper'],
        'PYQBOX-sscffb32d328b00b24':['https://periodic-table.rsc.org/element/79/gold'],
        'PYQBOX-sscebac4a2747e1c04':['https://ncert.nic.in/textbook/pdf/jesc102.pdf'],
        'PYQBOX-ca50c375-beb1-4131-82dd-e32d75eed092':['https://sathee.iitk.ac.in/sathee-cuet/cuet-ug/biology/english/study-materials/ncert/nb-bio-11/bio-11-chapter-3-plant-kingdom/'],
        'PYQBOX-gate-cse_compiler-design_23':['https://www.gnu.org/software/bison/manual/bison.html'],
        'PYQBOX-ssc2d17c11ddc132ee':['https://dictionary.cambridge.org/dictionary/english/stretch'],
    }
    candidates=[];review=[];provenance=[]
    for r in proposals:
        q=dict(byref[r['ref_id']]);issues=list(r['structural_review_issues'])
        assert collections.Counter(MATH.findall(q['question_en']))==collections.Counter(MATH.findall(r['question_hi'])),q['ref_id']
        assert set(o['label'] for o in r['options'])=={l for l in 'ABCDEF' if q['option_'+l.lower()+'_en']}
        q['question_hi']=r['question_hi']
        for o in r['options']:
            field='option_'+o['label'].lower()
            assert collections.Counter(MATH.findall(q[field+'_en']))==collections.Counter(MATH.findall(o['text_hi']))
            q[field+'_hi']=o['text_hi']
            if q['subject']=='english':assert q[field+'_hi']==q[field+'_en'],'Assessed spelling words must stay English'
        if not issues:
            assert r['solution_en'].strip() and r['solution_hi'].strip()
            q['solution_en']=r['solution_en'];q['solution_hi']=r['solution_hi']
            q['tags']=','.join([t.replace('hindi-pending','hindi-draft') for t in q['tags'].split(',') if t!='solution-missing']+['ai-draft','pilot-only','solution-draft'])
            candidates.append(q)
        status='BLOCKED_SOURCE_REVIEW' if issues else 'DRAFT_REQUIRES_HUMAN_REVIEW'
        review.append({'ref_id':q['ref_id'],'exam':q['exam'],'subject':q['subject'],'type':q['type'],'review_status':status,'issues':'|'.join(issues),'source_correct':q['correct'],'proposed_labels':','.join(r.get('proposed_labels',[])),'proposed_numeric':r.get('proposed_numeric'),'exact_answer':r.get('exact_answer'),'review_notes':' | '.join(r['review_notes']),'source_solution_present':bool(byref[q['ref_id']]['solution_en']),'diagram_used':bool(q['question_image'])})
        provenance.append({'ref_id':q['ref_id'],'source_row':byref[q['ref_id']],'proposal':r,'review_status':status,'references':facts.get(q['ref_id'],[]),'human_expert_approved':False,'source_keys_changed':False,'original_english_explanation_retained':True})
    assert len(candidates)==16 and len(provenance)==18,'Unexpected pilot result count; review before exporting'
    bulk=p/'bulk';bulk.mkdir(exist_ok=True);fields=list(source[0])
    with (bulk/'with-images-pilot-001.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=fields);w.writeheader();w.writerows(candidates)
    (p/'images').mkdir(exist_ok=True)
    with zipfile.ZipFile(bulk/'with-images-pilot-001.zip','w',zipfile.ZIP_DEFLATED) as z:
        for name in sorted({q[k] for q in candidates for k in ['question_image','solution_image'] if q[k]}):
            src=a.bank/'images'/name;shutil.copyfile(src,p/'images'/name);z.write(src,name)
    shutil.copyfile(a.bank/'taxonomy.json',p/'taxonomy.json')
    with (p/'pilot-review.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(review[0]));w.writeheader();w.writerows(review)
    (p/'pilot-provenance.json').write_text(json.dumps(provenance,ensure_ascii=False,indent=2)+'\n');(p/'assistant-editorial-adjustments.json').write_text(json.dumps(edits,ensure_ascii=False,indent=2)+'\n')
    # Independent exact arithmetic and circuit checks for the selected worked examples.
    n=20000;end=100.;step=end/n
    def sq(t):return 1. if t==0 else (math.sin(4*math.pi*t)/(4*math.pi*t))**2
    energy=2*step/3*(sq(0)+sq(end)+sum((4 if i%2 else 2)*sq(i*step) for i in range(1,n)))
    checks={
        'modular_power':pow(3,51,5)==2,
        'octal_initial_relation':int('137',8)+int('276',8)==int('435',8),
        'octal_result':int('731',8)+int('672',8)==int('1623',8),
        'gcd':math.gcd(238,832)==2,
        'order_of_operations':Fraction(32,8)*3-3*3==3,
        'provided_ion_gap_formula':140+3-112-16==15,
        'derivative_inconsistent_with_source':8*Fraction(1,2)**7*Fraction(1,4)==Fraction(1,64) and Fraction(1,64) not in [4,8,16,2],
        'limit_rationalized_at_large_t':abs(1/(math.sqrt(1+1/1e12)+1)-.5)<1e-9,
        'signal_energy_numerical_crosscheck':abs(energy-.25)<.001,
        'inspected_three_xor_circuit':all(((0^x)^x)^x==x for x in [0,1]),
        'letter_sequence':''.join(chr(ord(v)+1)+v for v in 'AEIOU')=='BAFEJIPOVU',
    }
    assert all(checks.values()),checks
    validation={'status':'PASS','sample_questions':18,'draft_import_candidates':16,'source_problem_holds':2,'manual_editorial_adjustments':len(edits),'deterministic_checks':checks,'signal_energy_numerical_value':energy,'protected_source_formulas_preserved':True,'source_options_and_keys_unchanged':True,'expert_review_completed':False,'full_corpus_started':False}
    (p/'pilot-quality-checks.json').write_text(json.dumps(validation,indent=2)+'\n');print(json.dumps(validation,indent=2))
if __name__=='__main__':main()
