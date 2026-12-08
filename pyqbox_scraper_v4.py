#!/usr/bin/env python3
"""
pyqbox_scraper_v4.py
====================
Production-Grade PYQBox Extraction Pipeline (v4)

Key Upgrades in v4:
  1. Complete Match/Table Extraction: Captures full match-list tables and instructions,
     eliminating truncated prompts like 'Match' or 'Match List I with'.
  2. Dedicated Image & Figure Extraction: Extracts all <img> URLs into structured JSON
     arrays (question_images, solution_images) and places inline [Image: URL] markers.
  3. Solution Integrity Verification: Flags 'No Solution Available' and marks has_solution.
  4. Academic Quality Analysis: Flags suspicious solution reasoning (calculation errors,
     discrepancies in official keys, dropped questions, bonus marks).
  5. Figure Reference Audit: Detects if question text says 'as shown in figure' but lacks an image.
  6. Automated Quality-Control Reporting: Generates quality_report.json and quality_summary.txt.
  7. Full Auto-Resume & Resilience: Point-in-time recovery, connection pooling, and 429 backoff.
"""

import argparse
import base64
import csv
import json
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Dict, List, Optional, Set, Tuple
from urllib.parse import urljoin

try:
    import requests
    from requests.adapters import HTTPAdapter
    from urllib3.util.retry import Retry
except ImportError:
    print("[!] 'requests' library required. Run: pip3 install requests", file=sys.stderr)
    sys.exit(1)

try:
    from bs4 import BeautifulSoup, NavigableString
except ImportError:
    print("[!] 'beautifulsoup4' library required. Run: pip3 install beautifulsoup4", file=sys.stderr)
    sys.exit(1)

# ── Configuration & Constants ────────────────────────────────────────────────

XOR_SALT = b'pqb_2026_x7k!'
BASE_URL = 'https://pyqbox.com'

DEFAULT_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/html, */*',
    'Accept-Language': 'en-US,en;q=0.9',
    'Referer': 'https://pyqbox.com/',
}

EXAM_BANKS = {
    'jee' : '/jee',
    'neet': '/neet',
    'iat' : '/iat',
    'ssc' : '/ssc',
    'next': '/next',
    'gate': '/gate',
}

CSV_FIELDNAMES = [
    'id', 'year', 'type', 'paper', 'correct_answer',
    'topic', 'subtopic', 'chapter_url',
    'question_text',
    'option_A', 'option_B', 'option_C', 'option_D', 'option_E',
    'solution_text', 'has_solution',
    'question_images', 'solution_images',
    'quality_flags', 'share_url',
]

ERROR_FIELDNAMES = [
    'timestamp', 'exam', 'chapter_url', 'question_id', 'stage', 'error_message'
]

FIGURE_REF_REGEX = re.compile(
    r'\b(as shown in (?:the )?(?:figure|fig\.|diagram|graph)|given (?:figure|diagram|graph)|in the (?:figure|diagram|graph)|refer to (?:the )?figure)\b',
    re.I
)

SUSPICIOUS_SOL_REGEX = re.compile(
    r'\b(calculation error|discrepancy in (?:official|given) (?:key|answer)|flawed (?:question|derivation)|bonus (?:question|marks)|dropped question|none of the options (?:are|is) correct|ambiguity in the question)\b',
    re.I
)

# ── 1. Data Fetcher ──────────────────────────────────────────────────────────

def create_session() -> requests.Session:
    sess = requests.Session()
    sess.headers.update(DEFAULT_HEADERS)
    retries = Retry(
        total=5,
        backoff_factor=1.5,
        status_forcelist=[429, 500, 502, 503, 504],
        raise_on_status=False
    )
    adapter = HTTPAdapter(max_retries=retries, pool_connections=15, pool_maxsize=30)
    sess.mount('https://', adapter)
    sess.mount('http://', adapter)
    return sess

SESSION = create_session()

def robust_fetch(url: str, referer: str = 'https://pyqbox.com/', retries: int = 5, timeout: Tuple[int, int] = (15, 60)):
    headers = {'Referer': referer}
    for attempt in range(1, retries + 1):
        try:
            resp = SESSION.get(url, headers=headers, timeout=timeout)
            if resp.status_code == 200:
                try:
                    return resp.json()
                except ValueError:
                    return resp.text
            elif resp.status_code == 404:
                return None
            elif resp.status_code == 429:
                wait_time = int(resp.headers.get('Retry-After', 5 * attempt))
                print(f"\n  [!] Rate limited (429) on {url}. Backing off {wait_time}s...", file=sys.stderr)
                time.sleep(wait_time)
                continue
            else:
                print(f"\n  [!] HTTP {resp.status_code} on {url} (attempt {attempt}/{retries})", file=sys.stderr)
        except (requests.exceptions.RequestException, TimeoutError, OSError) as exc:
            print(f"\n  [!] Network error on {url} (attempt {attempt}/{retries}): {exc}", file=sys.stderr)

        if attempt < retries:
            time.sleep(2.0 * attempt)

    return None

# ── 2. Payload Decoder ───────────────────────────────────────────────────────

def safe_deobfuscate(chunk_data) -> Optional[List[str]]:
    if isinstance(chunk_data, list):
        return chunk_data

    if not isinstance(chunk_data, dict) or chunk_data.get('v') != 1 or 'p' not in chunk_data:
        return None

    try:
        raw_b64 = chunk_data['p']
        raw_bytes = base64.b64decode(raw_b64)
        decrypted = bytes([b ^ XOR_SALT[i % len(XOR_SALT)] for i, b in enumerate(raw_bytes)])
        text = decrypted.decode('utf-8', errors='replace')
        cards = json.loads(text)
        if isinstance(cards, list):
            return cards
    except Exception as e:
        print(f"\n  [!] Payload decode error: {e}", file=sys.stderr)
    return None

# ── 3. Content Normalizer & Image Extractor ──────────────────────────────────

def extract_images_from_elements(elements) -> List[str]:
    """Collects absolute URLs of all images inside the given elements or soup."""
    images = []
    if not isinstance(elements, list):
        elements = [elements]

    for el in elements:
        if not el:
            continue
        if getattr(el, 'name', None) == 'img':
            src = el.get('src', '').strip()
            if src:
                images.append(urljoin(BASE_URL, src))
        elif hasattr(el, 'find_all'):
            for img in el.find_all('img'):
                src = img.get('src', '').strip()
                if src:
                    images.append(urljoin(BASE_URL, src))

    # Deduplicate while preserving order
    seen = set()
    deduped = []
    for img_url in images:
        if img_url not in seen:
            seen.add(img_url)
            deduped.append(img_url)
    return deduped

def has_substantive_solution(text: str) -> bool:
    """A coming-soon/unavailable placeholder is not a worked explanation."""
    normalized = re.sub(r'[^a-z0-9]+', ' ', text.lower()).strip()
    return bool(normalized) and normalized not in {
        'solution coming soon', 'no solution available', 'solution not available',
        'solution unavailable', 'none', 'n a', 'na',
    }

def normalize_html_content(soup_el) -> str:
    """
    Normalizes HTML content:
      - Converts KaTeX math tags to pure LaTeX ($...$ and $$...$$).
      - Inlines readable markers for images [Image: URL].
      - Formats tables cleanly with pipe delimiters.
      - Decomposes non-content elements (svg, script, style, buttons, notes).
      - Strips zero-width fingerprinting watermarks.
    """
    if not soup_el:
        return ''

    clone = BeautifulSoup(str(soup_el), 'html.parser')

    # Decompose interface elements
    for unwanted in clone(['script', 'style', 'svg', 'textarea', 'input']):
        unwanted.decompose()
    for btn in clone.find_all('button'):
        if 'opt' not in (btn.get('class') or []):
            btn.decompose()

    # Format tables cleanly
    for tr in clone.find_all('tr'):
        tr.append(' \n')
    for cell in clone.find_all(['td', 'th']):
        cell.append(' | ')

    # Convert KaTeX nodes to canonical LaTeX ($...$ and $$...$$)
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

    # Format images cleanly inline
    for img in clone.find_all('img'):
        src = img.get('src', '').strip()
        if src:
            full_url = urljoin(BASE_URL, src)
            img.replace_with(NavigableString(f' [Image: {full_url}] '))

    # Preserve block tag line breaks
    for br in clone.find_all('br'):
        br.replace_with('\n')
    for block in clone.find_all(['p', 'li', 'h1', 'h2', 'h3', 'div', 'table']):
        block.append(' ')

    raw_text = clone.get_text(separator=' ')

    # Strip zero-width watermark characters: U+200B..U+200D, U+FEFF, U+2060, U+00A0
    cleaned = re.sub(r'[\u200B-\u200D\uFEFF\u2060\u00A0]', ' ', raw_text)
    cleaned = re.sub(r'[ \t]+', ' ', cleaned)
    cleaned = re.sub(r'\n\s*\n+', '\n\n', cleaned)
    return cleaned.strip()

# ── 4. Card Parser & Quality Auditor ─────────────────────────────────────────

def parse_question_card(card_html: str, chapter_url: str) -> Tuple[Optional[Dict], Optional[str], List[str]]:
    """
    Parses question card HTML, extracts complete prompt, images, solution,
    and returns: (record_dict, validation_error, quality_flags_list)
    """
    soup = BeautifulSoup(card_html, 'html.parser')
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

    # ── Full Question Prompt Extraction (Heading + Tables + Paragraphs + Figures) ──
    prompt_nodes = []
    past_head = False
    for child in article.children:
        if not getattr(child, 'name', None):
            continue
        classes = child.get('class') or []
        if 'q-head' in classes:
            past_head = True
            continue
        if not past_head:
            continue
        # Stop at options container, verdict, details, or numerical input
        if 'opts' in classes or 'verdict' in classes or 'reveal' in classes or child.name in ('details', 'input'):
            break
        prompt_nodes.append(child)

    if prompt_nodes:
        question_text = '\n\n'.join(normalize_html_content(n) for n in prompt_nodes if normalize_html_content(n)).strip()
        q_images = extract_images_from_elements(prompt_nodes)
    else:
        # Fallback to h2 alone if structure is unexpected
        q_title_el = article.find('h2', class_='qtitle') or article.find(class_=re.compile(r'qtitle|question-title'))
        question_text = normalize_html_content(q_title_el) if q_title_el else ''
        q_images = extract_images_from_elements(q_title_el) if q_title_el else []

    # ── Solution Extraction ──────────────────────────────────────────────────
    soln_el = article.find('div', class_='soln') or article.find(class_='solution')
    solution_text = normalize_html_content(soln_el) if soln_el else ''
    sol_images = extract_images_from_elements(soln_el) if soln_el else []

    # Check solution availability
    has_solution = bool(sol_images) or has_substantive_solution(solution_text)

    # ── Options Extraction ───────────────────────────────────────────────────
    options = {}
    opts_container = article.find('ul', class_='opts')
    if opts_container:
        opt_elements = opts_container.find_all(['button', 'label', 'li'], class_=re.compile(r'\bopt\b'))
        for idx, opt_el in enumerate(opt_elements[:5]):
            key_el = opt_el.find(class_='opt-key')
            key = key_el.get_text().strip() if key_el else chr(65 + idx)
            if key_el:
                key_el.decompose()
            for s in opt_el.find_all('svg'):
                s.decompose()
            opt_text = normalize_html_content(opt_el)
            options[f'option_{key}'] = opt_text

    # ── Quality Control & Academic Auditing Flags ────────────────────────────
    quality_flags = []

    if not has_solution:
        quality_flags.append('no_solution_available')

    if FIGURE_REF_REGEX.search(question_text) and not q_images:
        quality_flags.append('figure_referenced_but_missing_image')

    if solution_text and SUSPICIOUS_SOL_REGEX.search(solution_text):
        quality_flags.append('suspicious_solution_discrepancy')

    if len(question_text) < 25:
        quality_flags.append('short_prompt_warning')

    # ── Strict Validation ────────────────────────────────────────────────────
    validation_error = None
    if not question_text:
        validation_error = "Empty question prompt"
    elif not q_key:
        validation_error = "Missing correct answer key"
    elif q_type in ('single', 'multiple'):
        valid_opts = [options.get(f'option_{c}') for c in 'ABCDE' if options.get(f'option_{c}')]
        if len(valid_opts) < 2:
            validation_error = f"MCQ has only {len(valid_opts)} options extracted"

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
        'option_A': options.get('option_A', ''),
        'option_B': options.get('option_B', ''),
        'option_C': options.get('option_C', ''),
        'option_D': options.get('option_D', ''),
        'option_E': options.get('option_E', ''),
        'solution_text': solution_text,
        'has_solution': 'TRUE' if has_solution else 'FALSE',
        'question_images': json.dumps(q_images),
        'solution_images': json.dumps(sol_images),
        'quality_flags': '|'.join(quality_flags),
        'share_url': share_url,
    }

    return record, validation_error, quality_flags

# ── 5. CSV Manager & Quality Report Aggregator ───────────────────────────────

class ExtractionManager:
    def __init__(self, clean_path: str, review_path: str, error_path: str, qc_json_path: str, qc_summary_path: str, overwrite: bool = False):
        self.clean_path = clean_path
        self.review_path = review_path
        self.error_path = error_path
        self.qc_json_path = qc_json_path
        self.qc_summary_path = qc_summary_path

        self.seen_ids: Set[str] = set()
        self.chapter_counts: Dict[str, int] = {}
        self.prompt_hashes: Dict[str, str] = {}  # prompt_text -> first qid (for duplicate detection)

        # Quality Control Metrics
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
        elif q_type == 'integer':
            self.qc_metrics['integer_count'] += 1

        if q_images:
            self.qc_metrics['questions_with_images'] += 1
        if s_images:
            self.qc_metrics['solutions_with_images'] += 1

        # Check duplicate prompts
        if q_text in self.prompt_hashes:
            self.qc_metrics['duplicate_prompts'].append({
                'id': qid,
                'matches_id': self.prompt_hashes[q_text],
                'text_preview': q_text[:80]
            })
            if 'repeated_stem_warning' not in flags:
                flags.append('repeated_stem_warning')
                record['quality_flags'] = '|'.join(flags)
        else:
            self.prompt_hashes[q_text] = qid

        if 'no_solution_available' in flags:
            self.qc_metrics['no_solution_available'].append({'id': qid, 'paper': record['paper']})
        if 'figure_referenced_but_missing_image' in flags:
            self.qc_metrics['figure_referenced_missing_image'].append({'id': qid, 'paper': record['paper']})
        if 'suspicious_solution_discrepancy' in flags:
            self.qc_metrics['suspicious_solutions'].append({'id': qid, 'paper': record['paper']})
        if 'short_prompt_warning' in flags:
            self.qc_metrics['short_prompts'].append({'id': qid, 'prompt': q_text})

    def write_clean(self, record: dict, flags: List[str]):
        self.record_qc_flags(record, flags)
        with open(self.clean_path, 'a', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=CSV_FIELDNAMES, extrasaction='ignore')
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
        """Generates quality_report.json and a formatted quality_summary.txt."""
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

        if self.qc_metrics['no_solution_available']:
            summary_lines.append("\n[!] Questions with 'No Solution Available':")
            for item in self.qc_metrics['no_solution_available'][:15]:
                summary_lines.append(f"  - ID: {item['id']} | Paper: {item['paper']}")

        if self.qc_metrics['suspicious_solutions']:
            summary_lines.append("\n[!] Suspicious Solutions (Official Key / Calculation Disputes):")
            for item in self.qc_metrics['suspicious_solutions'][:15]:
                summary_lines.append(f"  - ID: {item['id']} | Paper: {item['paper']}")

        summary_text = '\n'.join(summary_lines)
        with open(self.qc_summary_path, 'w', encoding='utf-8') as f:
            f.write(summary_text)

        print("\n" + summary_text)

# ── 6. Chapter Pipeline ───────────────────────────────────────────────────────

def process_chapter(chapter_url: str, declared_count: int, manager: ExtractionManager, exam_name: str, max_workers: int = 6) -> Tuple[int, int]:
    base = BASE_URL + chapter_url
    idx_url = base + 'idx.json'
    idx_data = robust_fetch(idx_url, referer=base)

    if not idx_data or not isinstance(idx_data, list):
        manager.log_error(chapter_url, '', 'fetch_idx', 'Failed to retrieve idx.json', exam=exam_name)
        return 0, 0

    expected_ids = set()
    batches_needed = set()
    for row in idx_data:
        if len(row) > 0 and isinstance(row[0], str):
            expected_ids.add(row[0])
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

    clean_count = 0
    review_count = 0
    extracted_ids = set()

    for card_html in all_cards:
        record, val_err, quality_flags = parse_question_card(card_html, chapter_url)
        if not record:
            manager.log_error(chapter_url, '', 'parse_card', val_err or 'Card parsing failed', exam=exam_name)
            continue

        qid = record['id']
        extracted_ids.add(qid)

        if qid in manager.seen_ids:
            continue

        if val_err:
            manager.write_review(record, val_err, quality_flags)
            review_count += 1
        else:
            manager.write_clean(record, quality_flags)
            clean_count += 1

    missing_ids = expected_ids - extracted_ids
    if missing_ids:
        manager.log_error(
            chapter_url,
            ','.join(list(missing_ids)[:5]),
            'reconciliation',
            f'Missing {len(missing_ids)} questions declared in idx.json',
            exam=exam_name
        )

    return clean_count, review_count

# ── Main Entrypoint ──────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description='PYQBox High-Fidelity Extraction Pipeline v4')
    parser.add_argument('--exam', default='jee',
                        help='Exam bank: jee|neet|ssc|iat|next|gate|all (default: jee)')
    parser.add_argument('--clean-out', default='questions_clean_v4.csv',
                        help='Path for clean, validated questions')
    parser.add_argument('--review-out', default='questions_review_v4.csv',
                        help='Path for flagged questions needing review')
    parser.add_argument('--error-out', default='scrape_errors_v4.csv',
                        help='Path for network/parsing error log')
    parser.add_argument('--qc-json', default='quality_report.json',
                        help='Path for detailed QC metrics JSON')
    parser.add_argument('--qc-summary', default='quality_summary.txt',
                        help='Path for human-readable QC summary text')
    parser.add_argument('--max-chapters', type=int, default=0,
                        help='Limit total chapters to scrape (0 = all)')
    parser.add_argument('--workers', type=int, default=6,
                        help='Number of parallel batch download workers (default: 6)')
    parser.add_argument('--delay', type=float, default=0.05,
                        help='Delay in seconds between chapters (default: 0.05s)')
    parser.add_argument('--overwrite', action='store_true',
                        help='Overwrite output files instead of auto-resuming')
    args = parser.parse_args()

    if args.exam == 'all':
        targets = list(EXAM_BANKS.items())
    elif args.exam in EXAM_BANKS:
        targets = [(args.exam, EXAM_BANKS[args.exam])]
    else:
        print(f"[!] Invalid exam '{args.exam}'. Available: {', '.join(EXAM_BANKS.keys())}, all", file=sys.stderr)
        sys.exit(1)

    manager = ExtractionManager(
        clean_path=args.clean_out,
        review_path=args.review_out,
        error_path=args.error_out,
        qc_json_path=args.qc_json,
        qc_summary_path=args.qc_summary,
        overwrite=args.overwrite
    )

    if not args.overwrite and manager.seen_ids:
        print(f"[+] Auto-Resume Active: {len(manager.seen_ids):,} existing questions loaded.")

    session_clean = 0
    session_review = 0
    skipped_chapters = 0

    for exam_key, bank_path in targets:
        chapters_url = BASE_URL + bank_path + '/chapters.json'
        print(f"\n[*] Fetching catalogue for {exam_key.upper()}: {chapters_url}")
        chapters = robust_fetch(chapters_url, referer=BASE_URL + bank_path + '/')
        if not chapters or not isinstance(chapters, list):
            print(f"  [!] Could not load chapters for {exam_key.upper()}")
            continue

        if args.max_chapters > 0:
            chapters = chapters[:args.max_chapters]

        total_declared = sum(c.get('n', 0) for c in chapters)
        print(f"[*] {exam_key.upper()}: {len(chapters)} chapters ({total_declared:,} declared questions)")

        for idx, ch in enumerate(chapters):
            ch_url = ch.get('u', '')
            ch_title = ch.get('t', ch_url)
            declared_n = ch.get('n', 0)

            already_have = manager.chapter_counts.get(ch_url, 0)
            if already_have > 0 and declared_n > 0 and already_have >= declared_n:
                skipped_chapters += 1
                print(f"  [{idx+1:3}/{len(chapters)}] {ch_title} ({declared_n} Qs) -> [SKIPPED: Already have {already_have} Qs]")
                continue

            print(f"  [{idx+1:3}/{len(chapters)}] {ch_title} ({declared_n} Qs) ... ", end='', flush=True)

            c_count, r_count = process_chapter(ch_url, declared_n, manager, exam_key.upper(), max_workers=args.workers)
            session_clean += c_count
            session_review += r_count

            tot = manager.chapter_counts.get(ch_url, 0)
            status_parts = []
            if c_count: status_parts.append(f"{c_count} clean")
            if r_count: status_parts.append(f"{r_count} flagged")
            status_str = ', '.join(status_parts) if status_parts else '0 new'
            print(f"saved {status_str} (total: {tot}/{declared_n})")

            time.sleep(args.delay)

    # Generate complete QC report
    manager.generate_qc_report()

    print("\n" + "=" * 60)
    print("[+] v4 Extraction Session Complete!")
    print(f"[+] Clean Questions Saved (This Session): {session_clean:,}")
    print(f"[+] Flagged for Review (This Session)   : {session_review:,}")
    print(f"[+] Total Clean Questions in File       : {len(manager.seen_ids):,}")
    print(f"[+] Chapters Skipped (Already Complete) : {skipped_chapters}")
    print(f"[+] Clean CSV       : {args.clean_out}")
    print(f"[+] Review CSV      : {args.review_out}")
    print(f"[+] Quality Report  : {args.qc_json}")
    print(f"[+] Quality Summary : {args.qc_summary}")
    print("=" * 60)

if __name__ == '__main__':
    main()

