"""
Download openly-licensed REAL exam questions and write compact JSON for prisma/content/seed-real.ts.

  JEEBench (MIT)         https://github.com/dair-iitd/jeebench          JEE Advanced 2016-2023
  MedMCQA  (Apache-2.0)  https://huggingface.co/datasets/openlifescienceai/medmcqa   AIIMS / NEET-PG (postgraduate)

Usage: python3 -m venv /tmp/v && /tmp/v/bin/pip install pyarrow && /tmp/v/bin/python scripts/fetch-real-questions.py
Only sources whose licence allows redistribution belong here. Do not add scraped coaching-site or publisher content.
"""
import collections, io, json, os, random, re, urllib.request, zipfile

OUT = os.path.join(os.path.dirname(__file__), '..', 'prisma', 'content', 'data')
os.makedirs(OUT, exist_ok=True)
get = lambda url: urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'testwise-seed'}), timeout=300).read()

# ---------------------------------------------------------------- JEEBench
BAD = re.compile(r'\\begin\{(tabular|figure|center)|includegraphics|\\begin\{array\}\s*\{[^}]*\|', re.I)
z = zipfile.ZipFile(io.BytesIO(get('https://github.com/dair-iitd/jeebench/raw/main/data.zip')))
jee = json.loads(z.read('data/dataset.json'))
SUBJ = {'phy': 'physics', 'chem': 'chemistry', 'math': 'mathematics'}
items = []
for q in jee:
    text, typ, gold = q['question'].strip(), q['type'], str(q['gold']).strip()
    if BAD.search(text) or 'figure' in text.lower() and 'shown' in text.lower():
        continue
    row = {'src': q['description'], 'idx': q['index'], 'subject': SUBJ[q['subject']]}
    if typ in ('MCQ', 'MCQ(multiple)'):
        parts = re.split(r'\n\s*\(([A-D])\)\s*', '\n' + text)
        if len(parts) < 9:
            continue
        stem = parts[0].strip()
        opts = {parts[i]: parts[i + 1].strip() for i in range(1, len(parts) - 1, 2)}
        if sorted(opts) != ['A', 'B', 'C', 'D'] or not stem or not all(opts.values()):
            continue
        correct = sorted(set(gold))
        if not correct or any(c not in opts for c in correct):
            continue
        row.update(type='MCQ_MULTI' if typ == 'MCQ(multiple)' else 'MCQ_SINGLE', question=stem, options=[opts[k] for k in 'ABCD'], correct=correct)
    else:
        try:
            num = float(gold)
        except ValueError:
            continue
        row.update(type='NUMERIC', question=text, correct=num)
    items.append(row)
json.dump(items, open(os.path.join(OUT, 'jee-advanced.json'), 'w'), ensure_ascii=False, indent=0)
print('JEE Advanced', len(items), collections.Counter((i['subject'], i['type']) for i in items))

# ---------------------------------------------------------------- MedMCQA
import pyarrow.parquet as pq
raw = get('https://huggingface.co/datasets/openlifescienceai/medmcqa/resolve/main/data/train-00000-of-00001.parquet')
rows = pq.read_table(io.BytesIO(raw)).to_pylist()
IMG = re.compile(r'\b(image|images|picture|figure|photograph|shown|seen in the|xray|x-ray|ct scan|mri|ecg|marked|arrow)\b', re.I)
by = collections.defaultdict(list)
seen = set()
for r in rows:
    if r['choice_type'] != 'single' or r['subject_name'] in (None, 'Unknown'):
        continue
    q = (r['question'] or '').strip()
    opts = [(r[k] or '').strip() for k in ('opa', 'opb', 'opc', 'opd')]
    exp = re.sub(r'\s+', ' ', (r['exp'] or '')).strip()
    if not (30 <= len(q) <= 350) or not all(opts) or max(map(len, opts)) > 110 or len(set(opts)) < 4 or len(exp) < 40 or IMG.search(q) or q in seen:
        continue
    if r['cop'] not in (0, 1, 2, 3):
        continue
    seen.add(q)
    by[r['subject_name']].append({'subject': r['subject_name'], 'topic': r['topic_name'], 'question': q, 'options': opts, 'correct': 'ABCD'[r['cop']], 'exp': exp[:700]})
rnd = random.Random(2026)
picked = []
for s, xs in sorted(by.items()):
    rnd.shuffle(xs)
    picked += xs[:60]
json.dump(picked, open(os.path.join(OUT, 'medmcqa.json'), 'w'), ensure_ascii=False, indent=0)
print('MedMCQA', len(picked), {s: min(60, len(x)) for s, x in sorted(by.items())})
