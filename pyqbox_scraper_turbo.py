#!/usr/bin/env python3
"""
PYQBox Bug Bounty & Academic Quality Audit Scraper (Turbo Edition)
==================================================================
Features:
  - C-accelerated DOM parsing (lxml)
  - Multi-process parallel card parsing across all CPU cores
  - Multi-threaded batch chunk fetching (ThreadPoolExecutor)
  - Seamless auto-resume from existing CSV outputs
  - 100% preservation of math LaTeX ($...$, $$...$$)
  - Full match-table (List-I / List-II) markdown reconstruction
  - CDN diagram/figure extraction (question_images, solution_images)
  - Comprehensive quality control auditing and summary generation
"""

import sys
import os
import re
import json
import base64
import time
import argparse
import csv
from urllib.parse import urljoin
from typing import Optional, List, Dict, Tuple, Set
from concurrent.futures import ThreadPoolExecutor, ProcessPoolExecutor

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry
from bs4 import BeautifulSoup, NavigableString

# ── 1. Configuration & Constants ──────────────────────────────────────────────

BASE_URL = "https://pyqbox.com"
XOR_KEY = "pqb_2026_x7k!"

DEFAULT_HEADERS = {
    'User-Agent': (
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
        'AppleWebKit/537.36 (KHTML, like Gecko) '
        'Chrome/124.0.0.0 Safari/537.36'
    ),
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'en-US,en;q=0.9',
    'Origin': 'https://pyqbox.com',
    'Referer': 'https://pyqbox.com/',
}

EXAM_CATALOGUES = {
    'jee':  '/jee/chapters.json',
    'neet': '/neet/chapters.json',
    'ssc':  '/ssc/chapters.json',
    'iat':  '/iat/chapters.json',
    'next': '/next/chapters.json',
    'gate': '/gate/chapters.json',
}

CSV_FIELDNAMES = [
    'id', 'year', 'type', 'paper', 'correct_answer',
    'topic', 'subtopic', 'chapter_url',
    'question_text',
    'option_A', 'option_B', 'option_C', 'option_D', 'option_E',
    'solution_text',
    'has_solution',
    'question_images',
    'solution_images',
    'quality_flags',
    'share_url'
]

ERROR_FIELDNAMES = ['timestamp', 'exam', 'chapter_url', 'question_id', 'stage', 'error_message']

# ── 2. Networking & De-obfuscation ───────────────────────────────────────────

def create_resilient_session(pool_size: int = 16) -> requests.Session:
    session = requests.Session()
    retries = Retry(
        total=5,
        backoff_factor=0.5,
        status_forcelist=[429, 500, 502, 503, 504],
        allowed_methods=["GET"],
        raise_on_status=False
    )
    adapter = HTTPAdapter(
        max_retries=retries,
        pool_connections=pool_size,
        pool_maxsize=pool_size
    )
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    session.headers.update(DEFAULT_HEADERS)
    return session

GLOBAL_SESSION = create_resilient_session(24)

def robust_fetch(url: str, referer: Optional[str] = None, timeout: int = 15) -> Optional[dict]:
    headers = {'Referer': referer} if referer else None
    try:
        resp = GLOBAL_SESSION.get(url, headers=headers, timeout=timeout)
        if resp.status_code == 200:
            return resp.json()
        elif resp.status_code == 429:
            time.sleep(2.0)
            resp = GLOBAL_SESSION.get(url, headers=headers, timeout=timeout)
            if resp.status_code == 200:
                return resp.json()
    except Exception:
        pass
    return None

def xor_decrypt(data_bytes: bytes, key_str: str) -> str:
    k_bytes = key_str.encode('utf-8')
    k_len = len(k_bytes)
    return bytes([b ^ k_bytes[i % k_len] for i, b in enumerate(data_bytes)]).decode('utf-8', errors='replace')

def safe_deobfuscate(chunk_payload: dict) -> List[str]:
    p = chunk_payload.get('p', '')
    if not p:
        return []
    try:
        raw_b64 = base64.b64decode(p)
        decrypted = xor_decrypt(raw_b64, XOR_KEY)
        return json.loads(decrypted)
    except Exception:
        return []

# ── 3. DOM Text Normalization & Math Reconstruction ──────────────────────────

def has_substantive_solution(text: str) -> bool:
    """A coming-soon/unavailable placeholder is not a worked explanation."""
    normalized = re.sub(r'[^a-z0-9]+', ' ', text.lower()).strip()
    return bool(normalized) and normalized not in {
        'solution coming soon', 'no solution available', 'solution not available',
        'solution unavailable', 'none', 'n a', 'na',
    }

def normalize_html_content(element) -> str:
    if not element:
        return ''

    # Fast lxml-based parsing
    clone = BeautifulSoup(str(element), 'lxml')

    for unwanted in clone(['script', 'style', 'svg', 'textarea', 'input']):
        unwanted.decompose()
    for btn in clone.find_all('button'):
        btn_classes = btn.get('class') if (hasattr(btn, 'attrs') and btn.attrs) else []
        if 'opt' not in (btn_classes or []):
            btn.decompose()

    for tr in clone.find_all('tr'):
        tr.append(' \n')
    for cell in clone.find_all(['td', 'th']):
        cell.append(' | ')

    # Convert KaTeX nodes to canonical LaTeX
    for katex in clone.find_all(class_='katex'):
        ann = katex.find('annotation')
        if ann:
            latex = ann.get_text().strip()
            is_display = 'katex-display' in (katex.get('class') or []) or (katex.parent and 'katex-display' in (katex.parent.get('class') or []))
            wrapper = f' $${latex}$$ ' if is_display else f' ${latex}$ '
            katex.replace_with(NavigableString(wrapper))
        else:
            mathml = katex.find(class_='katex-mathml')
            txt = mathml.get_text().strip() if mathml else katex.get_text().strip()
            katex.replace_with(NavigableString(f' {txt} '))

    # Format images inline
    for img in clone.find_all('img'):
        src = img.get('src', '').strip()
        if src:
            full_url = urljoin(BASE_URL, src)
            img.replace_with(NavigableString(f' [Image: {full_url}] '))

    for br in clone.find_all('br'):
        br.replace_with('\n')
    for block in clone.find_all(['p', 'li', 'h1', 'h2', 'h3', 'div', 'table']):
        block.append(' ')

    raw_text = clone.get_text(separator=' ')
    cleaned = re.sub(r'[\u200B-\u200D\uFEFF\u2060\u00A0]', ' ', raw_text)
    cleaned = re.sub(r'[ \t]+', ' ', cleaned)
    cleaned = re.sub(r'\n\s*\n+', '\n\n', cleaned)
    return cleaned.strip()

# ── 4. Card Parser Worker (Top-Level for Multiprocessing) ─────────────────────

def parse_card_worker(args: Tuple[str, str]) -> Tuple[Optional[Dict], Optional[str], List[str]]:
    card_html, chapter_url = args
    try:
        soup = BeautifulSoup(card_html, 'lxml')
        article = soup.find('article') or soup

        qid = article.get('data-q', '').strip()
        q_year = article.get('data-year', '').strip()
        q_type = article.get('data-type', '').strip().lower()
        q_topic = article.get('data-topic', '').strip()
        q_key = article.get('data-key', '').strip()

        if not qid:
            return None, "Missing question ID (data-q)", []

        paper_el = article.find(class_='q-paper')
        paper = paper_el.get_text().strip() if paper_el else ''

        subtopic_el = article.find(class_='subtopic-tag')
        subtopic = normalize_html_content(subtopic_el) if subtopic_el else ''

        share_el = article.find(attrs={'data-share': True}) or article.find('a', class_='share-q')
        share_path = share_el.get('href', '') if share_el else ''
        share_url = urljoin(BASE_URL, share_path) if share_path else ''

        # Full Question Prompt Extraction
        prompt_nodes = []
        past_head = False
        for child in article.children:
            if not hasattr(child, 'get') or child.attrs is None:
                continue
            classes = child.get('class') or []
            tag = getattr(child, 'name', '')

            if 'q-head' in classes or tag == 'header':
                past_head = True
                continue

            if past_head:
                if tag == 'ul' or 'opts' in classes or 'reveal' in classes or tag == 'details':
                    break
                if 'verdict' in classes or 'q-nav' in classes:
                    break
                prompt_nodes.append(str(child))

        if prompt_nodes:
            prompt_html = ''.join(prompt_nodes)
            prompt_soup = BeautifulSoup(prompt_html, 'lxml')
            question_text = normalize_html_content(prompt_soup)
        else:
            title_el = article.find(class_='qtitle') or article.find('h2')
            question_text = normalize_html_content(title_el) if title_el else ''

        # Image Extraction
        question_images = []
        if prompt_nodes:
            for img in BeautifulSoup(''.join(prompt_nodes), 'lxml').find_all('img'):
                src = img.get('src', '').strip() if (hasattr(img, 'attrs') and img.attrs) else ''
                if src:
                    question_images.append(urljoin(BASE_URL, src))

        # Options Extraction
        options = {'A': '', 'B': '', 'C': '', 'D': '', 'E': ''}
        opts_container = article.find(class_='opts') or article.find('ul')

        if opts_container:
            opt_buttons = opts_container.find_all(class_='opt')
            if not opt_buttons:
                opt_buttons = opts_container.find_all('button')

            for idx, btn in enumerate(opt_buttons[:5]):
                letter = chr(ord('A') + idx)
                key_span = btn.find(class_='opt-key')
                if key_span:
                    btn_clone = BeautifulSoup(str(btn), 'lxml')
                    for k in btn_clone.find_all(class_='opt-key'):
                        k.decompose()
                    opt_text = normalize_html_content(btn_clone)
                else:
                    opt_text = normalize_html_content(btn)

                for img in btn.find_all('img'):
                    src = img.get('src', '').strip() if (hasattr(img, 'attrs') and img.attrs) else ''
                    if src:
                        full_img = urljoin(BASE_URL, src)
                        if full_img not in question_images:
                            question_images.append(full_img)

                options[letter] = opt_text

        # Solution Extraction
        # Pure worked step-by-step solution is exclusively in <div class="soln">
        soln_el = article.find('div', class_='soln')
        solution_text = normalize_html_content(soln_el) if soln_el else ''

        solution_images = []
        if soln_el:
            for img in soln_el.find_all('img'):
                src = img.get('src', '').strip() if (hasattr(img, 'attrs') and img.attrs) else ''
                if src:
                    solution_images.append(urljoin(BASE_URL, src))

        # Academic Quality Auditing
        sol_lower = solution_text.lower().strip()
        has_solution = bool(solution_images) or has_substantive_solution(solution_text)

        quality_flags = []
        if not has_solution:
            quality_flags.append('NO_SOLUTION_AVAILABLE')

        figure_keywords = ['shown in figure', 'given figure', 'shown in graph', 'shown below in the diagram', 'the figure shows', 'in the given diagram']
        has_figure_ref = any(kw in question_text.lower() for kw in figure_keywords)
        if has_figure_ref and not question_images:
            quality_flags.append('FIGURE_MENTIONED_NO_IMAGE')

        suspicious_keywords = ['official key is wrong', 'discrepancy in the question', 'bonus question', 'none of the options match', 'ambiguous question', 'correct answer should be']
        if any(sk in sol_lower for sk in suspicious_keywords):
            quality_flags.append('OFFICIAL_KEY_DISPUTED')

        if len(question_text) < 25 and not question_images:
            quality_flags.append('SHORT_PROMPT')

        validation_error = None
        if q_type in ('single', 'multiple', 'mcq'):
            filled_opts = [v for v in [options['A'], options['B'], options['C'], options['D']] if v]
            if len(filled_opts) < 2:
                validation_error = f"MCQ missing options (found {len(filled_opts)}): {options}"
        elif q_type in ('integer', 'numerical', 'numeric'):
            pass

        record = {
            'id': qid,
            'year': q_year,
            'type': q_type,
            'paper': paper,
            'correct_answer': q_key,
            'topic': q_topic,
            'subtopic': subtopic,
            'chapter_url': chapter_url,
            'question_text': question_text,
            'option_A': options['A'],
            'option_B': options['B'],
            'option_C': options['C'],
            'option_D': options['D'],
            'option_E': options['E'],
            'solution_text': solution_text,
            'has_solution': 'TRUE' if has_solution else 'FALSE',
            'question_images': json.dumps(question_images),
            'solution_images': json.dumps(solution_images),
            'quality_flags': ';'.join(quality_flags),
            'share_url': share_url
        }

        return record, validation_error, quality_flags
    except Exception as exc:
        return None, f"Parse error: {exc}", ['PARSE_EXCEPTION']

# ── 5. Extraction Manager ───────────────────────────────────────────────────

class ExtractionManager:
    def __init__(self, clean_path: str, review_path: str, error_path: str, qc_json_path: str, qc_summary_path: str, overwrite: bool = False):
        self.clean_path = clean_path
        self.review_path = review_path
        self.error_path = error_path
        self.qc_json_path = qc_json_path
        self.qc_summary_path = qc_summary_path

        self.seen_ids: Set[str] = set()
        self.chapter_counts: Dict[str, int] = {}
        self.prompt_hashes: Dict[str, str] = {}

        self.qc_metrics = {
            'total_clean': 0,
            'total_review': 0,
            'total_errors': 0,
            'mcq_count': 0,
            'integer_count': 0,
            'questions_with_images': 0,
            'solutions_with_images': 0,
            'no_solution_available': [],
            'figure_referenced_missing_image': [],
            'suspicious_solutions': [],
            'short_prompts': [],
            'duplicate_prompts': [],
        }

        if overwrite:
            self._init_files('w')
        else:
            self._inspect_existing()
            self._init_files('a')

    def _inspect_existing(self):
        for path in (self.clean_path, self.review_path):
            if not os.path.exists(path) or os.path.getsize(path) == 0:
                continue
            try:
                with open(path, 'r', encoding='utf-8', errors='replace') as f:
                    reader = csv.DictReader(f)
                    for row in reader:
                        qid = row.get('id')
                        ch = row.get('chapter_url')
                        q_text = row.get('question_text', '').strip()
                        if qid:
                            self.seen_ids.add(qid)
                        if ch:
                            self.chapter_counts[ch] = self.chapter_counts.get(ch, 0) + 1
                        if q_text:
                            if q_text in self.prompt_hashes and qid not in self.seen_ids:
                                self.qc_metrics['duplicate_prompts'].append({
                                    'id': qid,
                                    'matches_id': self.prompt_hashes[q_text],
                                    'text_preview': q_text[:80]
                                })
                            else:
                                self.prompt_hashes[q_text] = qid
            except Exception as e:
                print(f"[!] Warning reading {path}: {e}", file=sys.stderr)

    def _init_files(self, mode: str):
        for path, fields in [(self.clean_path, CSV_FIELDNAMES),
                             (self.review_path, CSV_FIELDNAMES),
                             (self.error_path, ERROR_FIELDNAMES)]:
            file_exists = os.path.exists(path) and os.path.getsize(path) > 0
            if mode == 'w' or not file_exists:
                with open(path, 'w', newline='', encoding='utf-8') as f:
                    writer = csv.DictWriter(f, fieldnames=fields, extrasaction='ignore')
                    writer.writeheader()

    def record_qc_flags(self, record: dict, flags: List[str]):
        qid = record['id']
        q_type = record['type']
        q_images = json.loads(record['question_images'])
        s_images = json.loads(record['solution_images'])
        q_text = record['question_text']

        if q_type in ('single', 'multiple'):
            self.qc_metrics['mcq_count'] += 1
        elif q_type in ('integer', 'numerical'):
            self.qc_metrics['integer_count'] += 1

        if q_images:
            self.qc_metrics['questions_with_images'] += 1
        if s_images:
            self.qc_metrics['solutions_with_images'] += 1

        if 'NO_SOLUTION_AVAILABLE' in flags:
            self.qc_metrics['no_solution_available'].append({'id': qid, 'paper': record['paper']})
        if 'FIGURE_MENTIONED_NO_IMAGE' in flags:
            self.qc_metrics['figure_referenced_missing_image'].append({'id': qid, 'prompt_snippet': q_text[:100]})
        if 'OFFICIAL_KEY_DISPUTED' in flags:
            self.qc_metrics['suspicious_solutions'].append({'id': qid, 'paper': record['paper']})
        if 'SHORT_PROMPT' in flags:
            self.qc_metrics['short_prompts'].append({'id': qid, 'prompt': q_text})

    def write_clean_batch(self, records: List[Tuple[dict, List[str]]]):
        if not records:
            return
        with open(self.clean_path, 'a', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=CSV_FIELDNAMES, extrasaction='ignore')
            for record, flags in records:
                self.record_qc_flags(record, flags)
                writer.writerow(record)
                self.seen_ids.add(record['id'])
                ch = record['chapter_url']
                self.chapter_counts[ch] = self.chapter_counts.get(ch, 0) + 1
                self.qc_metrics['total_clean'] += 1

    def write_review(self, record: dict, reason: str, flags: List[str]):
        self.record_qc_flags(record, flags)
        with open(self.review_path, 'a', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=CSV_FIELDNAMES, extrasaction='ignore')
            writer.writerow(record)
        self.seen_ids.add(record['id'])
        ch = record['chapter_url']
        self.chapter_counts[ch] = self.chapter_counts.get(ch, 0) + 1
        self.qc_metrics['total_review'] += 1
        self.log_error(record.get('chapter_url', ''), record.get('id', ''), 'validation', reason)

    def log_error(self, chapter_url: str, qid: str, stage: str, message: str, exam: str = ''):
        self.qc_metrics['total_errors'] += 1
        with open(self.error_path, 'a', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=ERROR_FIELDNAMES, extrasaction='ignore')
            writer.writerow({
                'timestamp': time.strftime('%Y-%m-%d %H:%M:%S'),
                'exam': exam,
                'chapter_url': chapter_url,
                'question_id': qid,
                'stage': stage,
                'error_message': message,
            })

    def generate_qc_report(self):
        with open(self.qc_json_path, 'w', encoding='utf-8') as f:
            json.dump(self.qc_metrics, f, indent=2)

        summary_lines = [
            "=" * 70,
            "PYQBox Data Quality Control & Academic Audit Summary",
            f"Generated: {time.strftime('%Y-%m-%d %H:%M:%S')}",
            "=" * 70,
            f"Total Validated Clean Questions : {self.qc_metrics['total_clean']:,}",
            f"Total Flagged for Manual Review : {self.qc_metrics['total_review']:,}",
            f"Total Extraction Errors Logged  : {self.qc_metrics['total_errors']:,}",
            "-" * 70,
            "Question Types:",
            f"  - Multiple Choice (MCQs)      : {self.qc_metrics['mcq_count']:,}",
            f"  - Numerical / Integer Questions: {self.qc_metrics['integer_count']:,}",
            "-" * 70,
            "Figures & Image Preservation:",
            f"  - Questions with Extracted Imgs: {self.qc_metrics['questions_with_images']:,}",
            f"  - Solutions with Extracted Imgs: {self.qc_metrics['solutions_with_images']:,}",
            f"  - Figure Mentioned, No Img Found: {len(self.qc_metrics['figure_referenced_missing_image'])}",
            "-" * 70,
            "Academic Integrity & Verification:",
            f"  - 'No Solution Available' Count: {len(self.qc_metrics['no_solution_available'])}",
            f"  - Suspicious Explanations / Key Disputes: {len(self.qc_metrics['suspicious_solutions'])}",
            f"  - Short Prompts (< 25 chars)   : {len(self.qc_metrics['short_prompts'])}",
            f"  - Duplicate / Repeated Stems   : {len(self.qc_metrics['duplicate_prompts'])}",
            "=" * 70,
        ]

        summary_text = '\n'.join(summary_lines)
        with open(self.qc_summary_path, 'w', encoding='utf-8') as f:
            f.write(summary_text)

        print("\n" + summary_text)

# ── 6. Chapter Pipeline ───────────────────────────────────────────────────────

def process_chapter(chapter_url: str, declared_count: int, manager: ExtractionManager, exam_name: str, max_workers: int = 8, proc_pool: Optional[ProcessPoolExecutor] = None) -> Tuple[int, int]:
    base = BASE_URL + chapter_url
    idx_url = base + 'idx.json'
    idx_data = robust_fetch(idx_url, referer=base)

    if not idx_data or not isinstance(idx_data, list):
        manager.log_error(chapter_url, '', 'fetch_idx', 'Failed to retrieve idx.json', exam=exam_name)
        return 0, 0

    batches_needed = set()
    for row in idx_data:
        if len(row) > 1 and isinstance(row[1], int):
            batches_needed.add(row[1])

    def _fetch_single_batch(b_num: int) -> Tuple[int, List[str]]:
        chunk_url = base + f'q{b_num}.json'
        chunk_json = robust_fetch(chunk_url, referer=base)
        if not chunk_json:
            manager.log_error(chapter_url, '', 'fetch_chunk', f'Failed fetching batch q{b_num}.json', exam=exam_name)
            return b_num, []

        cards = safe_deobfuscate(chunk_json)
        if cards:
            return b_num, cards
        else:
            manager.log_error(chapter_url, '', 'decode_chunk', f'Failed decoding batch q{b_num}.json', exam=exam_name)
            return b_num, []

    all_cards = []
    sorted_batches = sorted(batches_needed)
    if len(sorted_batches) > 1 and max_workers > 1:
        pool_size = min(len(sorted_batches), max_workers)
        with ThreadPoolExecutor(max_workers=pool_size) as executor:
            batch_results = list(executor.map(_fetch_single_batch, sorted_batches))
        for _, cards in sorted(batch_results, key=lambda x: x[0]):
            all_cards.extend(cards)
    else:
        for b_num in sorted_batches:
            _, cards = _fetch_single_batch(b_num)
            all_cards.extend(cards)

    if not all_cards:
        return 0, 0

    # Parallel parsing across CPU cores
    items = [(card, chapter_url) for card in all_cards]
    if proc_pool and len(items) > 1:
        parse_results = list(proc_pool.map(parse_card_worker, items, chunksize=8))
    else:
        parse_results = [parse_card_worker(it) for it in items]

    clean_batch = []
    review_count = 0

    for record, val_err, quality_flags in parse_results:
        if not record:
            manager.log_error(chapter_url, '', 'parse_card', val_err or 'Card parsing failed', exam=exam_name)
            continue

        qid = record['id']
        if qid in manager.seen_ids:
            continue

        if val_err:
            manager.write_review(record, val_err, quality_flags)
            review_count += 1
        else:
            clean_batch.append((record, quality_flags))

    manager.write_clean_batch(clean_batch)
    return len(clean_batch), review_count

# ── 7. Main Runner ────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="PYQBox Pentest Scraper & Academic Quality Control Pipeline (Turbo Edition)")
    parser.add_argument('--exam', choices=['jee', 'neet', 'ssc', 'iat', 'next', 'gate', 'all'], default='all',
                        help="Target exam bank (default: all)")
    parser.add_argument('--clean-out', default='all_questions_clean_v4.csv',
                        help="Clean production-grade output CSV (default: all_questions_clean_v4.csv)")
    parser.add_argument('--review-out', default='questions_review_v4.csv',
                        help="CSV for flagged questions requiring human review (default: questions_review_v4.csv)")
    parser.add_argument('--error-log', default='extraction_errors.csv',
                        help="CSV logging network or parse exceptions (default: extraction_errors.csv)")
    parser.add_argument('--qc-json', default='quality_report.json',
                        help="JSON dump of statistical quality metrics (default: quality_report.json)")
    parser.add_argument('--qc-summary', default='quality_summary.txt',
                        help="Human-readable academic summary report (default: quality_summary.txt)")
    parser.add_argument('--workers', type=int, default=8,
                        help="ThreadPool concurrency for chunk downloading (default: 8)")
    parser.add_argument('--procs', type=int, default=os.cpu_count() or 4,
                        help="ProcessPool concurrency for card parsing (default: all CPU cores)")
    parser.add_argument('--delay', type=float, default=0.02,
                        help="Polite pause between chapters in seconds (default: 0.02)")
    parser.add_argument('--overwrite', action='store_true',
                        help="Overwrite existing output files instead of resuming")
    args = parser.parse_args()

    print("[*] Initializing PYQBox Scraper (Turbo Edition)...")
    print(f"[*] Network Workers: {args.workers} | CPU Parsing Processes: {args.procs}")
    manager = ExtractionManager(
        clean_path=args.clean_out,
        review_path=args.review_out,
        error_path=args.error_log,
        qc_json_path=args.qc_json,
        qc_summary_path=args.qc_summary,
        overwrite=args.overwrite
    )

    if manager.seen_ids:
        print(f"[*] Auto-Resume active: Found {len(manager.seen_ids):,} existing questions across {len(manager.chapter_counts)} chapters. Skipping completed.")

    target_exams = list(EXAM_CATALOGUES.keys()) if args.exam == 'all' else [args.exam]

    with ProcessPoolExecutor(max_workers=args.procs) as proc_pool:
        for exam_key in target_exams:
            cat_url = BASE_URL + EXAM_CATALOGUES[exam_key]
            print(f"\n[*] Fetching catalogue for {exam_key.upper()}: {cat_url}")
            chapters_data = robust_fetch(cat_url, referer=BASE_URL)

            if not chapters_data or not isinstance(chapters_data, list):
                print(f"[!] Failed to fetch catalogue for {exam_key.upper()}")
                continue

            total_q_declared = sum(c.get('n', 0) for c in chapters_data)
            print(f"[*] {exam_key.upper()}: {len(chapters_data)} chapters ({total_q_declared:,} declared questions)")

            for idx, ch in enumerate(chapters_data, 1):
                ch_url = ch.get('u', '')
                ch_title = ch.get('t', ch_url)
                declared_n = ch.get('n', 0)

                already_scraped = manager.chapter_counts.get(ch_url, 0)
                if declared_n > 0 and already_scraped >= declared_n:
                    print(f"  [{idx:3d}/{len(chapters_data)}] {ch_title} ({declared_n} Qs) -> [SKIPPED: Already have {already_scraped} Qs]")
                    continue

                print(f"  [{idx:3d}/{len(chapters_data)}] {ch_title} ({declared_n} Qs) ... ", end='', flush=True)

                c_count, r_count = process_chapter(
                    ch_url, declared_n, manager, exam_key.upper(),
                    max_workers=args.workers, proc_pool=proc_pool
                )

                tot = manager.chapter_counts.get(ch_url, 0)
                status_str = f"saved {c_count} clean"
                if r_count > 0:
                    status_str += f", {r_count} flagged"
                status_str += f" (total: {tot}/{declared_n})"
                print(status_str)

                if args.delay > 0:
                    time.sleep(args.delay)

    print("\n[*] Extraction complete across all specified exams!")
    manager.generate_qc_report()

if __name__ == '__main__':
    main()

