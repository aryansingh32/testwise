#!/usr/bin/env python3
"""
pyqbox_scraper_v3.py
====================
Production-Grade PYQBox Pentest & Extraction Pipeline (v3)

Architectural Layers:
  1. Data Fetcher       : Resilient HTTP session, connection pooling, backoff on 429/5xx/timeouts.
  2. Payload Decoder    : Safe Base64 & XOR salt decryption with strict validation.
  3. Structural Parser  : DOM-based parsing with BeautifulSoup (no fragile regex).
  4. Content Normalizer : KaTeX-to-LaTeX conversion ($...$ / $$...$$), UI element purging,
                          and invisible watermark / zero-width space removal.
  5. Question Validator : Strict schema validation for MCQs vs Integer questions,
                          source reconciliation against idx.json.
  6. Output Manager     : Auto-resumes, outputs clean CSV, review CSV, and error logs.
"""

import argparse
import base64
import csv
import json
import os
import re
import sys
import time
from typing import Dict, List, Optional, Set, Tuple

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
    'solution_text', 'share_url',
]

ERROR_FIELDNAMES = [
    'timestamp', 'exam', 'chapter_url', 'question_id', 'stage', 'error_message'
]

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
    """Fetch URL with exponential backoff and timeout handling."""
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
    """Decode base64 XOR scrambled payload or return raw list if unencrypted."""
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

# ── 3 & 4. Structural Parser & Content Normalizer ─────────────────────────────

def normalize_html_content(soup_el) -> str:
    """
    Normalizes HTML content:
      - Converts KaTeX math tags to pure LaTeX ($...$ and $$...$$).
      - Decomposes non-content elements (svg, script, style, buttons, notes).
      - Normalizes whitespace and line breaks.
      - Strips zero-width fingerprinting watermarks.
    """
    if not soup_el:
        return ''

    # Operate on a clean clone
    clone = BeautifulSoup(str(soup_el), 'html.parser')

    # Decompose interface elements, but protect option buttons if el is an option
    for unwanted in clone(['script', 'style', 'svg', 'textarea', 'input']):
        unwanted.decompose()
    for btn in clone.find_all('button'):
        if 'opt' not in (btn.get('class') or []):
            btn.decompose()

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

    # Preserve block tag line breaks
    for br in clone.find_all('br'):
        br.replace_with('\n')
    for block in clone.find_all(['p', 'li', 'tr', 'h1', 'h2', 'h3', 'div']):
        block.append(' ')

    raw_text = clone.get_text(separator=' ')

    # Strip zero-width spaces & watermarks: U+200B through U+200D, U+FEFF, U+2060, non-breaking space U+00A0
    cleaned = re.sub(r'[\u200B-\u200D\uFEFF\u2060\u00A0]', ' ', raw_text)

    # Normalize whitespace
    cleaned = re.sub(r'[ \t]+', ' ', cleaned)
    cleaned = re.sub(r'\n\s*\n+', '\n\n', cleaned)
    return cleaned.strip()

def parse_question_card(card_html: str, chapter_url: str) -> Tuple[Optional[Dict], Optional[str]]:
    """
    Parses a single question card HTML using DOM selectors.
    Returns: (question_dict, validation_error_reason)
    """
    soup = BeautifulSoup(card_html, 'html.parser')
    article = soup.find('article') or soup

    qid = article.get('data-q', '').strip()
    q_year = article.get('data-year', '').strip()
    q_type = article.get('data-type', '').strip().lower()
    q_topic = article.get('data-topic', '').strip()
    q_key = article.get('data-key', '').strip()

    if not qid:
        return None, "Missing question ID (data-q)"

    # Paper & subtopic metadata
    paper_el = article.find(class_='q-paper')
    paper = paper_el.get_text().strip() if paper_el else ''

    subtopic_el = article.find(class_='subtopic-tag')
    subtopic = normalize_html_content(subtopic_el) if subtopic_el else ''

    # Share link
    share_el = article.find(attrs={'data-share': True}) or article.find('a', class_='share-q')
    share_path = share_el.get('href', '') if share_el else ''
    share_url = (BASE_URL + share_path) if share_path.startswith('/') else share_path

    # Question title and prompt extraction
    q_title_el = article.find('h2', class_='qtitle') or article.find(class_=re.compile(r'qtitle|question-title'))
    if q_title_el:
        question_text = normalize_html_content(q_title_el)
    else:
        # Robust fallback for Statement I/II, Assertion-Reason, Match Lists, or Passages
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
            if 'opts' in classes or 'verdict' in classes or 'reveal' in classes or child.name in ('details', 'input'):
                break
            prompt_nodes.append(child)

        if prompt_nodes:
            question_text = '\n\n'.join(normalize_html_content(n) for n in prompt_nodes if normalize_html_content(n)).strip()
        else:
            question_text = ''

    # Solution text (strictly extract from div.soln, excluding UI wrappers)
    soln_el = article.find('div', class_='soln') or article.find(class_='solution')
    solution_text = normalize_html_content(soln_el) if soln_el else ''

    # Options extraction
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
        'share_url': share_url,
    }

    # ── 5. Question Validator ────────────────────────────────────────────────
    validation_error = None
    if not question_text:
        validation_error = "Empty question prompt"
    elif not q_key:
        validation_error = "Missing correct answer key"
    elif q_type in ('single', 'multiple'):
        # MCQs must have at least 2 options
        valid_opts = [options.get(f'option_{c}') for c in 'ABCDE' if options.get(f'option_{c}')]
        if len(valid_opts) < 2:
            validation_error = f"MCQ has only {len(valid_opts)} options extracted"
    elif q_type == 'integer':
        # Numerical questions do not require options
        pass

    return record, validation_error

# ── 6. CSV Manager & Resume Handling ─────────────────────────────────────────

class ExtractionManager:
    def __init__(self, clean_path: str, review_path: str, error_path: str, overwrite: bool = False):
        self.clean_path = clean_path
        self.review_path = review_path
        self.error_path = error_path
        self.seen_ids: Set[str] = set()
        self.chapter_counts: Dict[str, int] = {}

        if overwrite:
            self._init_files('w')
        else:
            self._inspect_existing()
            self._init_files('a')

    def _inspect_existing(self):
        """Reads clean and review CSV files to identify already processed questions."""
        for path in (self.clean_path, self.review_path):
            if not os.path.exists(path) or os.path.getsize(path) == 0:
                continue
            try:
                with open(path, 'r', encoding='utf-8', errors='replace') as f:
                    reader = csv.DictReader(f)
                    for row in reader:
                        qid = row.get('id')
                        ch = row.get('chapter_url')
                        if qid:
                            self.seen_ids.add(qid)
                        if ch:
                            self.chapter_counts[ch] = self.chapter_counts.get(ch, 0) + 1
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

    def write_clean(self, record: dict):
        with open(self.clean_path, 'a', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=CSV_FIELDNAMES, extrasaction='ignore')
            writer.writerow(record)
        self.seen_ids.add(record['id'])
        ch = record['chapter_url']
        self.chapter_counts[ch] = self.chapter_counts.get(ch, 0) + 1

    def write_review(self, record: dict, reason: str):
        with open(self.review_path, 'a', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=CSV_FIELDNAMES, extrasaction='ignore')
            writer.writerow(record)
        self.seen_ids.add(record['id'])
        ch = record['chapter_url']
        self.chapter_counts[ch] = self.chapter_counts.get(ch, 0) + 1
        self.log_error(record.get('chapter_url', ''), record.get('id', ''), 'validation', reason)

    def log_error(self, chapter_url: str, qid: str, stage: str, message: str, exam: str = ''):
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

# ── Chapter Pipeline ─────────────────────────────────────────────────────────

def process_chapter(chapter_url: str, declared_count: int, manager: ExtractionManager, exam_name: str) -> Tuple[int, int]:
    base = BASE_URL + chapter_url
    idx_url = base + 'idx.json'
    idx_data = robust_fetch(idx_url, referer=base)

    if not idx_data or not isinstance(idx_data, list):
        manager.log_error(chapter_url, '', 'fetch_idx', f'Failed to retrieve idx.json', exam=exam_name)
        return 0, 0

    expected_ids = set()
    batches_needed = set()
    for row in idx_data:
        if len(row) > 0 and isinstance(row[0], str):
            expected_ids.add(row[0])
        if len(row) > 1 and isinstance(row[1], int):
            batches_needed.add(row[1])

    all_cards = []
    for b_num in sorted(batches_needed):
        chunk_url = base + f'q{b_num}.json'
        chunk_json = robust_fetch(chunk_url, referer=base)
        if not chunk_json:
            manager.log_error(chapter_url, '', 'fetch_chunk', f'Failed fetching batch q{b_num}.json', exam=exam_name)
            continue

        cards = safe_deobfuscate(chunk_json)
        if cards:
            all_cards.extend(cards)
        else:
            manager.log_error(chapter_url, '', 'decode_chunk', f'Failed decoding batch q{b_num}.json', exam=exam_name)

    clean_count = 0
    review_count = 0
    extracted_ids = set()

    for card_html in all_cards:
        record, val_err = parse_question_card(card_html, chapter_url)
        if not record:
            manager.log_error(chapter_url, '', 'parse_card', val_err or 'Card parsing failed', exam=exam_name)
            continue

        qid = record['id']
        extracted_ids.add(qid)

        # Skip if already in database
        if qid in manager.seen_ids:
            continue

        if val_err:
            manager.write_review(record, val_err)
            review_count += 1
        else:
            manager.write_clean(record)
            clean_count += 1

    # Reconcile against source idx.json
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
    parser = argparse.ArgumentParser(description='PYQBox High-Fidelity Extraction Pipeline v3')
    parser.add_argument('--exam', default='jee',
                        help='Exam bank: jee|neet|ssc|iat|next|gate|all (default: jee)')
    parser.add_argument('--clean-out', default='questions_clean.csv',
                        help='Path for clean, validated questions (default: questions_clean.csv)')
    parser.add_argument('--review-out', default='questions_review.csv',
                        help='Path for flagged questions needing review (default: questions_review.csv)')
    parser.add_argument('--error-out', default='scrape_errors.csv',
                        help='Path for network/parsing error log (default: scrape_errors.csv)')
    parser.add_argument('--max-chapters', type=int, default=0,
                        help='Limit total chapters to scrape (0 = all)')
    parser.add_argument('--delay', type=float, default=0.5,
                        help='Delay in seconds between chapters (default: 0.5s)')
    parser.add_argument('--overwrite', action='store_true',
                        help='Overwrite output files instead of auto-resuming')
    args = parser.parse_args()

    # Determine targets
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

            # Check if chapter is already complete
            already_have = manager.chapter_counts.get(ch_url, 0)
            if already_have > 0 and declared_n > 0 and already_have >= declared_n:
                skipped_chapters += 1
                print(f"  [{idx+1:3}/{len(chapters)}] {ch_title} ({declared_n} Qs) -> [SKIPPED: Already have {already_have} Qs]")
                continue

            print(f"  [{idx+1:3}/{len(chapters)}] {ch_title} ({declared_n} Qs) ... ", end='', flush=True)

            c_count, r_count = process_chapter(ch_url, declared_n, manager, exam_key.upper())
            session_clean += c_count
            session_review += r_count

            tot = manager.chapter_counts.get(ch_url, 0)
            status_parts = []
            if c_count: status_parts.append(f"{c_count} clean")
            if r_count: status_parts.append(f"{r_count} flagged")
            status_str = ', '.join(status_parts) if status_parts else '0 new'
            print(f"saved {status_str} (total: {tot}/{declared_n})")

            time.sleep(args.delay)

    print("\n" + "=" * 60)
    print("[+] Extraction Session Complete!")
    print(f"[+] Clean Questions Saved (This Session): {session_clean:,}")
    print(f"[+] Flagged for Review (This Session)   : {session_review:,}")
    print(f"[+] Total Clean Questions in File       : {len(manager.seen_ids):,}")
    print(f"[+] Chapters Skipped (Already Complete) : {skipped_chapters}")
    print(f"[+] Clean CSV   : {args.clean_out}")
    print(f"[+] Review CSV  : {args.review_out}")
    print(f"[+] Error Log   : {args.error_out}")
    print("=" * 60)

if __name__ == '__main__':
    main()
