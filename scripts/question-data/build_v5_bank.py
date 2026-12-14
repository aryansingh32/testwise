#!/usr/bin/env python3
"""Build Testwise Question Bank v5 Staging Artifacts (Wave 1).

Reads `all_questions_clean_v4.csv` (83,272 rows) and `questions_review_v4.csv`
(5 rows) read-only, cleans OCR/encoding issues, recovers held questions
(option images, multi-image questions/solutions, disjoint/multi numeric answers,
GATE NAT single-option rows), runs canonical 14-exam bilingual classification,
deduplicates across papers and exams, and writes v5 staging artifacts into
`data/question-bank-v5/`.
"""
from __future__ import annotations

import argparse
import collections
import csv
import hashlib
import html
import json
import math
import re
import sys
import unicodedata
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import canonical_syllabus as cs  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_PRIMARY_CSV = ROOT / "all_questions_clean_v4.csv"
DEFAULT_REVIEW_CSV = ROOT / "questions_review_v4.csv"
DEFAULT_ASSET_REPORT = ROOT / "data" / "question-bank-v4-verified-20261117" / "asset-report.json"
DEFAULT_IMAGES_DIR = ROOT / "data" / "question-bank-v4-verified-20261117" / "images"
DEFAULT_OUT_DIR = ROOT / "data" / "question-bank-v5"

SOURCE_COLUMNS = [
    "id",
    "year",
    "type",
    "paper",
    "correct_answer",
    "topic",
    "subtopic",
    "chapter_url",
    "question_text",
    "option_A",
    "option_B",
    "option_C",
    "option_D",
    "option_E",
    "solution_text",
    "has_solution",
    "question_images",
    "solution_images",
    "quality_flags",
    "share_url",
]

PLACEHOLDERS = {
    "solution coming soon",
    "no solution available",
    "not available",
    "n a",
    "na",
    "none",
    "null",
}

NUMBER_RE = r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?"
IMAGE_MARKER_RE = re.compile(r"\[Image:\s*([^\]\s]+)\s*\]", re.IGNORECASE)
MARKDOWN_IMAGE_RE = re.compile(r"!\[[^\]]*\]\(([^\s)]+)\)")
HTML_IMAGE_RE = re.compile(r"<img\b[^>]*\bsrc=[\"']([^\"']+)[\"'][^>]*>", re.IGNORECASE)
COMBINED_IMAGE_RE = re.compile(
    r"\[Image:\s*([^\]\s]+)\s*\]|!\[[^\]]*\]\(([^\s)]+)\)|<img\b[^>]*\bsrc=[\"']([^\"']+)[\"'][^>]*>",
    re.IGNORECASE,
)

# Exact targeted Devanagari/OCR fixes in English options
EXACT_OPTION_OCR_FIXES: dict[tuple[str, str], tuple[str, str]] = {
    ("sscde1ac2a32d06d30", "option_A"): ("Mithali Raj", "devanagari_ocr_fixed:option_A"),
    ("ssce46f63dd6f3e783", "option_B"): ("15% profit", "devanagari_ocr_fixed:option_B"),
    ("sscf5c639ed026fc5a", "option_D"): ("Panaji, Goa", "devanagari_ocr_fixed:option_D"),
    ("0ad221b2-68f5-400b-8786-ca1d313d2d2b", "option_D"): ("$2 \\Omega$", "devanagari_ocr_fixed:option_D"),
}

INLINE_MATH_OR_DISPLAY_RE = re.compile(r"(\$\$.*?\$\$|(?<!\\)\$(?:\\.|[^$\\])+(?<!\\)\$)", re.DOTALL)


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def is_placeholder_solution(s: str) -> bool:
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip() in PLACEHOLDERS


def clean_text_field(
    raw: str,
    row_id: str,
    field_name: str,
    cleaning_notes: list[str],
    *,
    is_question: bool = False,
    is_solution: bool = False,
) -> str:
    """Apply lossless/auditable text cleaning and record exact cleaning notes."""
    s = raw or ""

    # Targeted Devanagari OCR fixes in English options
    if (row_id, field_name) in EXACT_OPTION_OCR_FIXES:
        replacement, note = EXACT_OPTION_OCR_FIXES[(row_id, field_name)]
        s = replacement
        cleaning_notes.append(note)

    # Fix invalid control characters & PDF extraction artifacts
    if "\ufffe" in s:
        s = s.replace("\ufffe", "")
        cleaning_notes.append(f"removed_soft_hyphen_ufffe:{field_name}")
    if "\x07lpha" in s:
        s = s.replace("\x07lpha", "$\\alpha$")
        cleaning_notes.append(f"fixed_escaped_bell_alpha:{field_name}")
    if "\x08eta" in s:
        s = re.sub(r"\x08eta", r"\\beta", s)
        cleaning_notes.append(f"fixed_escaped_backspace_beta:{field_name}")
    if "\x02" in s:
        s = s.replace("\x02", "-")
        cleaning_notes.append(f"fixed_stx_hyphen:{field_name}")
    if "\ufffd" in s and re.search(r"\d\ufffd\d", s):
        s = re.sub(r"(?<=\d)\ufffd(?=\d)", "–", s)
        cleaning_notes.append(f"fixed_replacement_char_endash:{field_name}")

    # Normalize line endings & standalone literal \n (not \nu, \nabla, \neq, etc.)
    old_s = s
    s = s.replace("\r\n", "\n").replace("\r", "\n")
    s = re.sub(r"\\n(?=\s|$)", "\n", s)
    if s != old_s:
        cleaning_notes.append(f"normalized_newlines:{field_name}")

    # Unescape HTML entities if present
    if "&" in s and re.search(r"&(?:[a-zA-Z]+|#\d+|#x[0-9a-fA-F]+);", s):
        unescaped = html.unescape(s)
        if unescaped != s:
            s = unescaped
            cleaning_notes.append(f"unescaped_html_entities:{field_name}")

    # Normalize \( ... \) and \[ ... \] LaTeX delimiters to $...$ and $$...$$
    if r"\(" in s or r"\[" in s:
        new_s = re.sub(r"\\\[\s*(.*?)\s*\\\]", lambda m: f"$${m.group(1)}$$", s, flags=re.DOTALL)
        new_s = re.sub(r"\\\(\s*(.*?)\s*\\\)", lambda m: f"${m.group(1)}$", new_s, flags=re.DOTALL)
        if new_s != s:
            s = new_s
            cleaning_notes.append(f"normalized_latex_delimiters:{field_name}")

    # Strip trailing "Your answer" UI suffix on numeric prompts
    if is_question and re.search(r"\n\s*Your answer\s*$", s, re.IGNORECASE):
        s = re.sub(r"\n\s*Your answer\s*$", "", s, flags=re.IGNORECASE).rstrip()
        cleaning_notes.append("removed_numeric_ui_suffix")

    s = unicodedata.normalize("NFC", s).strip()

    if is_solution and s and is_placeholder_solution(s):
        s = ""
        cleaning_notes.append("removed_solution_placeholder")

    return s


def load_asset_index(asset_report_path: Path, images_dir: Path) -> dict[str, dict[str, Any]]:
    """Map source image URL -> verified/failed metadata from asset-report.json."""
    entries = json.loads(asset_report_path.read_text(encoding="utf-8"))
    index: dict[str, dict[str, Any]] = {}
    for entry in entries:
        url = entry["url"]
        filename = entry["filename"]
        file_exists = (images_dir / filename).is_file()
        status = "VERIFIED" if entry.get("status") == "ok" and file_exists else "FAILED"
        index[url] = {
            "url": url,
            "filename": filename,
            "storageKey": f"data/question-bank-v4-verified-20261117/images/{filename}",
            "sha256": entry.get("sha256") or sha256_text(url),
            "mimeType": {
                "WEBP": "image/webp",
                "PNG": "image/png",
                "JPEG": "image/jpeg",
                "JPG": "image/jpeg",
                "GIF": "image/gif",
            }.get(str(entry.get("format", "")).upper(), "application/octet-stream"),
            "width": entry.get("width"),
            "height": entry.get("height"),
            "byteSize": entry.get("bytes", 0),
            "status": status,
            "error": entry.get("error"),
        }
    return index


def _split_text_and_math(text: str) -> tuple[list[dict[str, Any]], bool]:
    """Split plain text and $...$ / $$...$$ math into ordered contentBlocks."""
    if not text:
        return [], False
    blocks: list[dict[str, Any]] = []
    pos = 0
    for m in INLINE_MATH_OR_DISPLAY_RE.finditer(text):
        if m.start() > pos:
            chunk = text[pos:m.start()]
            if chunk.strip():
                blocks.append({"type": "text", "text": chunk.strip()})
        token = m.group(0)
        if token.startswith("$$") and token.endswith("$$"):
            blocks.append({"type": "math", "latex": token[2:-2].strip(), "display": True})
        else:
            blocks.append({"type": "math", "latex": token[1:-1].strip(), "display": False})
        pos = m.end()
    if pos < len(text):
        tail = text[pos:]
        if tail.strip():
            blocks.append({"type": "text", "text": tail.strip()})

    unbalanced = (len(re.findall(r"(?<!\\)\$", text)) % 2) == 1
    return blocks, unbalanced


def parse_rich_field(
    cleaned_text: str,
    explicit_image_urls: list[str],
    asset_index: dict[str, dict[str, Any]],
    kind: str,
    option_label: str | None = None,
) -> tuple[str, list[dict[str, Any]], list[dict[str, Any]], bool, list[str]]:
    """Parse text + inline images + explicit image URLs into clean text, contentBlocks, and assets[]."""
    blocks: list[dict[str, Any]] = []
    assets: list[dict[str, Any]] = []
    seen_urls: list[str] = []
    text_parts: list[str] = []
    unbalanced_dollar = False
    asset_errors: list[str] = []

    def _add_image(url: str) -> None:
        pos_idx = len(assets)
        info = asset_index.get(url)
        if info is None:
            fn = hashlib.sha256(url.encode("utf-8")).hexdigest()[:32]
            asset_obj = {
                "kind": kind,
                "optionLabel": option_label,
                "position": pos_idx,
                "sha256": sha256_text(url),
                "filename": fn,
                "storageKey": None,
                "mimeType": "application/octet-stream",
                "width": None,
                "height": None,
                "byteSize": 0,
                "sourceUrl": None if url.startswith("data:") else url,
                "status": "FAILED",
                "error": "missing_from_asset_report",
            }
        else:
            asset_obj = {
                "kind": kind,
                "optionLabel": option_label,
                "position": pos_idx,
                "sha256": info["sha256"],
                "filename": info["filename"],
                "storageKey": info["storageKey"] if info["status"] == "VERIFIED" else None,
                "mimeType": info["mimeType"],
                "width": info["width"],
                "height": info["height"],
                "byteSize": info["byteSize"],
                "sourceUrl": None if url.startswith("data:") else url,
                "status": info["status"],
                "error": info["error"],
            }
        if asset_obj["status"] != "VERIFIED":
            asset_errors.append(asset_obj["error"] or "asset_verification_failed")
        assets.append(asset_obj)
        blocks.append({
            "type": "image",
            "assetSha256": asset_obj["sha256"],
            "filename": asset_obj["filename"],
            "storageKey": asset_obj["storageKey"],
            "mimeType": asset_obj["mimeType"],
            "width": asset_obj["width"],
            "height": asset_obj["height"],
            "status": asset_obj["status"],
        })

    cursor = 0
    for m in COMBINED_IMAGE_RE.finditer(cleaned_text):
        seg = cleaned_text[cursor:m.start()]
        if seg.strip():
            text_parts.append(seg.strip())
            seg_blocks, unbal = _split_text_and_math(seg)
            blocks.extend(seg_blocks)
            unbalanced_dollar = unbalanced_dollar or unbal
        url = next(g for g in m.groups() if g is not None).strip()
        if url not in seen_urls:
            seen_urls.append(url)
        _add_image(url)
        cursor = m.end()

    if cursor < len(cleaned_text):
        tail = cleaned_text[cursor:]
        if tail.strip():
            text_parts.append(tail.strip())
            tail_blocks, unbal = _split_text_and_math(tail)
            blocks.extend(tail_blocks)
            unbalanced_dollar = unbalanced_dollar or unbal

    for url in explicit_image_urls:
        if url not in seen_urls:
            seen_urls.append(url)
            _add_image(url)

    plain_clean_text = re.sub(r"\n[ \t]*\n(?:[ \t]*\n)+", "\n\n", "\n".join(text_parts)).strip()
    return plain_clean_text, blocks, assets, unbalanced_dollar, asset_errors


def parse_numeric_answer(raw: str) -> tuple[dict[str, Any], float | None, float | None]:
    """Parse scalar, closed interval (with or without spaces), multi-scalar, or disjoint numeric answer."""
    s = raw.strip()
    # 1. Exact scalar
    if re.fullmatch(NUMBER_RE, s):
        v = Decimal(s)
        if not v.is_finite() or not math.isfinite(float(v)):
            raise ValueError("nonfinite_numeric")
        fval = float(v)
        return {"kind": "NUMERIC_EXACT", "value": fval, "tolerance": 0.0, "raw": s}, fval, 0.0

    # 2. Single closed interval (`a to b` or `a to b` without spaces like `0.62to0.63`)
    m = re.fullmatch(f"({NUMBER_RE})\\s*to\\s*({NUMBER_RE})", s, re.IGNORECASE)
    if m:
        lo, hi = Decimal(m.group(1)), Decimal(m.group(2))
        if lo > hi or not all(math.isfinite(float(x)) for x in (lo, hi)):
            raise ValueError("invalid_numeric_interval")
        mid = float((lo + hi) / 2)
        tol = float((hi - lo) / 2)
        return (
            {
                "kind": "NUMERIC_RANGE",
                "min": float(lo),
                "max": float(hi),
                "midpoint": mid,
                "tolerance": tol,
                "raw": s,
            },
            mid,
            tol,
        )

    # 3. Disjoint alternatives separated by `or` (e.g. `0.83 or 0.84`, `220 or 80 or 150`, `-29.95 to -29.8 or 29.8 to 29.95`)
    if re.search(r"\bor\b", s, re.IGNORECASE):
        parts = [p.strip() for p in re.split(r"\bor\b", s, flags=re.IGNORECASE) if p.strip()]
        if len(parts) >= 2:
            if all(re.fullmatch(NUMBER_RE, p) for p in parts):
                vals = [float(Decimal(p)) for p in parts]
                if all(math.isfinite(x) for x in vals):
                    return {"kind": "NUMERIC_MULTI", "values": vals, "raw": s}, None, None
            intervals = []
            for p in parts:
                if re.fullmatch(NUMBER_RE, p):
                    v = float(Decimal(p))
                    intervals.append({"min": v, "max": v})
                else:
                    im = re.fullmatch(f"({NUMBER_RE})\\s*to\\s*({NUMBER_RE})", p, re.IGNORECASE)
                    if not im:
                        raise ValueError(f"unsupported_disjoint_part:{p}")
                    lo, hi = Decimal(im.group(1)), Decimal(im.group(2))
                    if lo > hi:
                        raise ValueError("invalid_disjoint_interval")
                    intervals.append({"min": float(lo), "max": float(hi)})
            return {"kind": "NUMERIC_DISJOINT", "intervals": intervals, "raw": s}, None, None

    raise ValueError(f"unsupported_numeric_answer:{s}")


def normalize_for_hash(text: str) -> str:
    """Case-sensitive whitespace-collapsed NFC normalization for canonical deduplication."""
    s = unicodedata.normalize("NFC", text or "").strip()
    return re.sub(r"\s+", " ", s)


def compute_canonical_hash(
    prompt_text: str,
    options: list[dict[str, Any]],
    question_assets: list[dict[str, Any]],
) -> str:
    payload = {
        "prompt": normalize_for_hash(prompt_text),
        "options": [
            {
                "label": opt["label"],
                "text": normalize_for_hash(opt["textEn"]),
                "images": [a["sha256"] for a in opt.get("_assets", [])],
            }
            for opt in options
        ],
        "questionImages": [a["sha256"] for a in question_assets],
    }
    return sha256_text(json.dumps(payload, ensure_ascii=False, sort_keys=True))


def answer_signature(qtype: str, correct_labels: list[str], answer_spec: dict[str, Any]) -> str:
    return json.dumps(
        {"type": qtype, "labels": correct_labels, "spec": answer_spec},
        ensure_ascii=False,
        sort_keys=True,
    )


def parse_source_row(
    row: dict[str, str],
    dataset_name: str,
    dataset_sha256: str,
    row_order: int,
    asset_index: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    parts = urlparse(row["chapter_url"]).path.strip("/").split("/")
    if len(parts) < 3:
        raise ValueError(f"Malformed chapter_url for {row['id']}: {row['chapter_url']}")
    branch = "/".join(parts[:-2])
    raw_subject = parts[-2]
    raw_chapter = parts[-1]
    if branch not in cs.SOURCE_BRANCH_TO_EXAM:
        raise ValueError(f"Unknown source branch {branch} for {row['id']}")
    exam_slug = cs.SOURCE_BRANCH_TO_EXAM[branch]
    exam_meta = cs.EXAM_BY_SLUG[exam_slug]

    cleaning_notes: list[str] = []
    hold_reasons: list[str] = []
    notes: list[str] = []

    raw_type = row["type"].strip()
    qtype = {"single": "MCQ_SINGLE", "multi": "MCQ_MULTI", "integer": "NUMERIC"}[raw_type]
    recovered_gate_nat = False

    # Recover GATE NAT questions scraped as type='single', correct='A', only option_A populated as scalar number
    if (
        raw_type == "single"
        and row["correct_answer"].strip().upper() == "A"
        and row["option_A"].strip()
        and all(not row[f"option_{l}"].strip() for l in "BCDE")
        and re.fullmatch(NUMBER_RE, row["option_A"].strip())
    ):
        qtype = "NUMERIC"
        recovered_gate_nat = True
        cleaning_notes.append("recovered_gate_nat_from_single_option_a")

    # Clean text fields
    q_cleaned = clean_text_field(row["question_text"], row["id"], "question_text", cleaning_notes, is_question=True)
    sol_cleaned = clean_text_field(row["solution_text"], row["id"], "solution_text", cleaning_notes, is_solution=True)

    q_urls = json.loads(row["question_images"])
    s_urls = json.loads(row["solution_images"])
    if not isinstance(q_urls, list) or not isinstance(s_urls, list):
        raise ValueError(f"Invalid image JSON list on {row['id']}")

    text_en, content_blocks, q_assets, q_unbal, q_img_errs = parse_rich_field(
        q_cleaned, q_urls, asset_index, kind="QUESTION"
    )
    sol_text, solution_blocks, s_assets, s_unbal, s_img_errs = parse_rich_field(
        sol_cleaned, s_urls, asset_index, kind="SOLUTION"
    )

    if q_unbal:
        notes.append("unbalanced_dollar_delimiter:question")
    if s_unbal:
        notes.append("unbalanced_dollar_delimiter:solution")
    for err in q_img_errs + s_img_errs:
        hold_reasons.append(f"asset_failed:{err}")

    # Options
    options: list[dict[str, Any]] = []
    opt_assets_all: list[dict[str, Any]] = []
    if qtype != "NUMERIC":
        for idx, lbl in enumerate("ABCDE", start=1):
            raw_opt = row[f"option_{lbl}"]
            if not raw_opt.strip():
                continue
            opt_cleaned = clean_text_field(raw_opt, row["id"], f"option_{lbl}", cleaning_notes)
            opt_text, opt_blocks, opt_assets, opt_unbal, opt_img_errs = parse_rich_field(
                opt_cleaned, [], asset_index, kind="OPTION", option_label=lbl
            )
            if opt_unbal:
                notes.append(f"unbalanced_dollar_delimiter:option_{lbl}")
            for err in opt_img_errs:
                hold_reasons.append(f"asset_failed:{err}")
            if len(opt_text) > 5000:
                hold_reasons.append(f"field_length_limit:option_{lbl}")
            opt_img_url = opt_assets[0]["storageKey"] if opt_assets and opt_assets[0]["storageKey"] else None
            options.append({
                "label": lbl,
                "textEn": opt_text,
                "textHi": None,
                "imageUrl": opt_img_url,
                "contentBlocks": opt_blocks,
                "sortOrder": idx,
                "_assets": opt_assets,
            })
            opt_assets_all.extend(opt_assets)

    # Check length limits & remaining invalid chars on cleaned text
    for fn, val, lim in [("question", text_en, 20000), ("solution", sol_text, 20000)]:
        if len(val) > lim:
            hold_reasons.append(f"field_length_limit:{fn}")
        if "\ufffd" in val or re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]", val):
            hold_reasons.append(f"invalid_text_character:{fn}")
    for opt in options:
        if "\ufffd" in opt["textEn"] or re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]", opt["textEn"]):
            hold_reasons.append(f"invalid_text_character:option_{opt['label']}")

    # Validate prompt presence (image-only prompts with valid contentBlocks are VALID!)
    if not content_blocks:
        hold_reasons.append("empty_prompt")
    elif not text_en and not q_assets:
        hold_reasons.append("empty_prompt")

    # Figure reference without asset
    if re.search(
        r"\b(?:shown in (?:the )?figure|following figure|figure (?:given )?below|given figure|diagram below)\b",
        text_en,
        re.IGNORECASE,
    ) and not q_assets:
        hold_reasons.append("figure_reference_without_asset")

    # Answer parsing & validation
    correct_labels: list[str] = []
    correct_numeric: float | None = None
    numeric_tolerance: float | None = None
    answer_spec: dict[str, Any] = {}

    if qtype == "NUMERIC":
        raw_ans = row["option_A"].strip() if recovered_gate_nat else row["correct_answer"].strip()
        try:
            answer_spec, correct_numeric, numeric_tolerance = parse_numeric_answer(raw_ans)
        except (ValueError, InvalidOperation) as exc:
            hold_reasons.append(f"numeric_answer_requires_review:{exc}")
            answer_spec = {"kind": "UNSUPPORTED", "raw": raw_ans}
    else:
        labels = [x.strip().upper() for x in row["correct_answer"].split(",") if x.strip()]
        correct_labels = sorted(set(labels))
        if (
            not correct_labels
            or any(l not in {"A", "B", "C", "D", "E"} for l in correct_labels)
            or len(correct_labels) != len(labels)
            or (qtype == "MCQ_SINGLE" and len(correct_labels) != 1)
        ):
            hold_reasons.append("invalid_answer_labels")
        present_labels = {o["label"] for o in options}
        if len(options) < 2 or any(l not in present_labels for l in correct_labels):
            hold_reasons.append("missing_required_option")
        if any(l not in present_labels for l in ("A", "B", "C", "D")):
            hold_reasons.append("incomplete_four_option_source")

        # Case-sensitive duplicate option check (text + option image hashes)
        opt_sigs = [
            (normalize_for_hash(o["textEn"]), tuple(a["sha256"] for a in o["_assets"]))
            for o in options
        ]
        if len(set(opt_sigs)) < len(opt_sigs):
            hold_reasons.append("duplicate_option_text")

        answer_spec = {"kind": qtype, "correctLabels": correct_labels}

        # Solution key discrepancy check (explicit single-choice statement mismatch)
        if qtype == "MCQ_SINGLE" and sol_text:
            sol_labels = re.findall(
                r"(?i:correct (?:answer|option)\s*(?:is|:|=)\s*(?:option\s*)?)[\(\[]?([A-E])(?:[\)\]\.]|\b)",
                sol_text,
            )
            if any(lbl != correct_labels[0] for lbl in sol_labels):
                hold_reasons.append("solution_key_discrepancy_candidate")

    # Source quality flags
    flags = [x.strip() for x in row["quality_flags"].split("|") if x.strip()]
    for flag in flags:
        if flag == "no_solution_available":
            if sol_text or s_assets:
                notes.append("source_no_solution_flag_inconsistent")
        elif flag == "repeated_stem_warning":
            notes.append("source_repeated_stem_warning")
        else:
            hold_reasons.append(f"source_{flag.lower()}")

    # Year validation
    year_int: int | None = None
    if re.fullmatch(r"(?:19|20)\d{2}", row["year"].strip()):
        year_int = int(row["year"].strip())
    else:
        hold_reasons.append("invalid_year")

    # Classification
    classification = cs.classify_row(exam_slug, raw_subject, raw_chapter, row)
    branch_tag = classification.pop("branchTag", None)

    source_difficulty = cs.extract_source_difficulty(row["subtopic"])
    exp_time = cs.expected_time_sec(exam_slug, qtype)
    all_assets = q_assets + s_assets + opt_assets_all
    canon_hash = compute_canonical_hash(text_en, options, q_assets)

    # Strip internal _assets helper from options after hashing
    clean_options = [{k: v for k, v in o.items() if k != "_assets"} for o in options]

    # Tags
    tags = ["pyq" if row["paper"].strip() else "source-question-bank"]
    if year_int:
        tags.append(f"year:{year_int}")
    if branch_tag:
        tags.append(branch_tag)
    if not sol_text and not s_assets:
        tags.append("solution-missing")
    if classification["chapterSlug"] == "unclassified-review":
        tags.append("taxonomy-review")
    if answer_spec.get("kind") in {"NUMERIC_RANGE", "NUMERIC_MULTI", "NUMERIC_DISJOINT"}:
        tags.append(answer_spec["kind"].lower().replace("_", "-"))

    source_entry = {
        "sourceQuestionId": row["id"],
        "examSlug": exam_slug,
        "rawSubject": raw_subject,
        "rawChapter": raw_chapter,
        "rawTopic": row["topic"].strip() or None,
        "rawSubtopic": row["subtopic"].strip() or None,
        "paperName": row["paper"].strip() or None,
        "examYear": year_int,
        "sourceUrl": row["share_url"].strip() or None,
        "datasetName": dataset_name,
        "datasetSha256": dataset_sha256,
        "originalAnswerRaw": row["correct_answer"].strip(),
        "qualityFlags": flags,
        "cleaningNotes": sorted(set(cleaning_notes)),
        "rawPayload": dict(row),
    }

    return {
        "_rowOrder": row_order,
        "_answerSig": answer_signature(qtype, correct_labels, answer_spec),
        "refId": f"PYQBOX-{row['id']}",
        "canonicalHash": canon_hash,
        "type": qtype,
        "examSlug": exam_slug,
        "subjectSlug": classification["subjectSlug"],
        "chapterSlug": classification["chapterSlug"],
        "topicSlug": classification["topicSlug"],
        "subtopicSlug": classification["subtopicSlug"],
        "sourceDifficulty": source_difficulty,
        "estimatedDifficulty": None,
        "expectedTimeSec": exp_time,
        "marks": exam_meta["defaultMarks"],
        "negativeMarks": exam_meta["defaultNegativeMarks"],
        "textEn": text_en,
        "textHi": None,
        "contentBlocks": content_blocks,
        "solutionEn": sol_text or None,
        "solutionHi": None,
        "solutionBlocks": solution_blocks,
        "imageUrl": q_assets[0]["storageKey"] if q_assets and q_assets[0]["storageKey"] else None,
        "solutionImageUrl": s_assets[0]["storageKey"] if s_assets and s_assets[0]["storageKey"] else None,
        "options": clean_options,
        "correctLabels": correct_labels,
        "correctNumeric": correct_numeric,
        "numericTolerance": numeric_tolerance,
        "answerSpec": answer_spec,
        "assets": all_assets,
        "classifications": [classification],
        "sources": [source_entry],
        "tags": sorted(set(tags)),
        "cleaningNotes": sorted(set(cleaning_notes)),
        "notes": sorted(set(notes)),
        "holdReasons": sorted(set(hold_reasons)),
        "licenceStatus": "UNVERIFIED",
    }


def merge_canonical_group(group: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Merge duplicate group into one canonical question unless answers conflict."""
    if len(group) == 1:
        rec = group[0]
        rec["disposition"] = "HELD" if rec["holdReasons"] else "READY_DRAFT"
        return [rec]

    distinct_answers = {r["_answerSig"] for r in group}
    if len(distinct_answers) > 1:
        # Conflicting answers: keep each record held for explicit human review
        out: list[dict[str, Any]] = []
        for rec in group:
            rec["holdReasons"] = sorted(set(rec["holdReasons"] + ["duplicate_answer_conflict"]))
            rec["disposition"] = "HELD"
            out.append(rec)
        return out

    # Pick deterministic best primary record
    primary = min(
        group,
        key=lambda r: (
            bool(r["holdReasons"]),
            r["chapterSlug"] == "unclassified-review",
            r["classifications"][0]["method"] != "SOURCE_METADATA",
            not bool(r["solutionEn"]),
            r["_rowOrder"],
        ),
    )

    merged = dict(primary)
    # Merge classifications across exams/subjects/chapters, keeping one primary
    seen_cls: dict[tuple[str, str, str], dict[str, Any]] = {}
    p_cls = dict(primary["classifications"][0])
    p_cls["isPrimary"] = True
    seen_cls[(p_cls["examSlug"], p_cls["subjectSlug"], p_cls["chapterSlug"])] = p_cls

    for rec in group:
        for c in rec["classifications"]:
            k = (c["examSlug"], c["subjectSlug"], c["chapterSlug"])
            if k not in seen_cls:
                c_copy = dict(c)
                c_copy["isPrimary"] = False
                seen_cls[k] = c_copy
            else:
                # Upgrade if a better confidence/method is observed for same exam+subject+chapter
                existing = seen_cls[k]
                if not existing["isPrimary"] and c["confidence"] > existing["confidence"]:
                    c_copy = dict(c)
                    c_copy["isPrimary"] = False
                    seen_cls[k] = c_copy

    merged["classifications"] = list(seen_cls.values())
    merged["sources"] = [s for rec in group for s in rec["sources"]]
    merged["tags"] = sorted({t for rec in group for t in rec["tags"]})
    merged["cleaningNotes"] = sorted({n for rec in group for n in rec["cleaningNotes"]})
    merged["notes"] = sorted({n for rec in group for n in rec["notes"]})
    if len(group) > 1:
        merged["notes"] = sorted(set(merged["notes"] + [f"merged_source_count:{len(group)}"]))
    merged["disposition"] = "HELD" if merged["holdReasons"] else "READY_DRAFT"
    return [merged]


def build_v5_bank(
    primary_csv: Path = DEFAULT_PRIMARY_CSV,
    review_csv: Path = DEFAULT_REVIEW_CSV,
    asset_report_path: Path = DEFAULT_ASSET_REPORT,
    images_dir: Path = DEFAULT_IMAGES_DIR,
    out_dir: Path = DEFAULT_OUT_DIR,
) -> dict[str, Any]:
    csv.field_size_limit(20_000_000)
    out_dir.mkdir(parents=True, exist_ok=True)

    # Verify source hashes before reading
    primary_sha = hashlib.sha256(primary_csv.read_bytes()).hexdigest()
    review_sha = hashlib.sha256(review_csv.read_bytes()).hexdigest()

    asset_index = load_asset_index(asset_report_path, images_dir)

    raw_inputs: list[tuple[dict[str, str], str, str]] = []
    for path, sha in [(primary_csv, primary_sha), (review_csv, review_sha)]:
        with path.open(encoding="utf-8-sig", newline="") as f:
            reader = csv.DictReader(f)
            if reader.fieldnames != SOURCE_COLUMNS:
                raise ValueError(f"Unexpected headers in {path.name}: {reader.fieldnames}")
            for row in reader:
                if None in row or any(v is None for v in row.values()):
                    raise ValueError(f"Malformed CSV record in {path.name}: {row.get('id')}")
                raw_inputs.append((row, path.name, sha))

    source_ids = [r["id"] for r, _, _ in raw_inputs]
    if len(source_ids) != len(set(source_ids)) or any(not sid for sid in source_ids):
        raise ValueError("Duplicate or empty source IDs across inputs")

    parsed_rows = [
        parse_source_row(row, ds_name, ds_sha, idx, asset_index)
        for idx, (row, ds_name, ds_sha) in enumerate(raw_inputs)
    ]

    # Group by canonicalHash (exam-agnostic deduplication)
    groups: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for rec in parsed_rows:
        groups[rec["canonicalHash"]].append(rec)

    canonical_questions: list[dict[str, Any]] = []
    cross_exam_merges = 0
    within_exam_merges = 0
    conflict_groups = 0

    for chash, grp in groups.items():
        if len(grp) > 1:
            if len({r["_answerSig"] for r in grp}) > 1:
                conflict_groups += 1
            elif len({r["examSlug"] for r in grp}) > 1:
                cross_exam_merges += 1
            else:
                within_exam_merges += 1
        merged_list = merge_canonical_group(grp)
        for m in merged_list:
            m.pop("_rowOrder", None)
            m.pop("_answerSig", None)
            canonical_questions.append(m)

    # Sort deterministically by refId
    canonical_questions.sort(key=lambda q: q["refId"])

    # 1. Write canonical-taxonomy.json
    taxonomy = cs.write_canonical_taxonomy(out_dir / "canonical-taxonomy.json")

    # 2. Write questions.jsonl
    questions_path = out_dir / "questions.jsonl"
    with questions_path.open("w", encoding="utf-8") as f:
        for q in canonical_questions:
            f.write(json.dumps(q, ensure_ascii=False) + "\n")

    # 3. Build & write images-manifest.json
    ref_counts: collections.Counter[str] = collections.Counter()
    for q in canonical_questions:
        for a in q["assets"]:
            if a["status"] == "VERIFIED":
                ref_counts[a["sha256"]] += 1

    images_manifest: dict[str, Any] = {}
    for url, info in asset_index.items():
        if info["status"] == "VERIFIED":
            sha = info["sha256"]
            if sha not in images_manifest:
                images_manifest[sha] = {
                    "sha256": sha,
                    "filename": info["filename"],
                    "relativePath": info["storageKey"],
                    "mimeType": info["mimeType"],
                    "width": info["width"],
                    "height": info["height"],
                    "bytes": info["byteSize"],
                    "sourceUrl": None if url.startswith("data:") else url,
                    "referenceCount": ref_counts[sha],
                }
    (out_dir / "images-manifest.json").write_text(
        json.dumps(
            {
                "version": "v5",
                "verifiedImagesCount": len(images_manifest),
                "referencedImagesCount": sum(1 for v in images_manifest.values() if v["referenceCount"] > 0),
                "totalAssetReferences": sum(ref_counts.values()),
                "images": list(images_manifest.values()),
            },
            ensure_ascii=False,
            indent=2,
        ) + "\n",
        encoding="utf-8",
    )

    # 4. Build & write exam-subject-chapter-index.json (using all classifications, including cross-exam!)
    hierarchy: dict[str, Any] = {}
    for q in canonical_questions:
        for cls in q["classifications"]:
            ex = hierarchy.setdefault(cls["examSlug"], {"total": 0, "readyDraft": 0, "held": 0, "subjects": {}})
            ex["total"] += 1
            if q["disposition"] == "READY_DRAFT":
                ex["readyDraft"] += 1
            else:
                ex["held"] += 1

            su = ex["subjects"].setdefault(cls["subjectSlug"], {"total": 0, "readyDraft": 0, "held": 0, "chapters": {}})
            su["total"] += 1
            if q["disposition"] == "READY_DRAFT":
                su["readyDraft"] += 1
            else:
                su["held"] += 1

            ch = su["chapters"].setdefault(
                cls["chapterSlug"],
                {"total": 0, "readyDraft": 0, "held": 0, "verified": 0, "pending": 0, "topics": collections.Counter()},
            )
            ch["total"] += 1
            if q["disposition"] == "READY_DRAFT":
                ch["readyDraft"] += 1
            else:
                ch["held"] += 1
            if cls["status"] == "VERIFIED":
                ch["verified"] += 1
            else:
                ch["pending"] += 1
            if cls["topicSlug"]:
                ch["topics"][cls["topicSlug"]] += 1

    # Convert topic counters to plain dicts
    for ex in hierarchy.values():
        for su in ex["subjects"].values():
            for ch in su["chapters"].values():
                ch["topics"] = dict(sorted(ch["topics"].items()))

    (out_dir / "exam-subject-chapter-index.json").write_text(
        json.dumps({"version": "v5", "exams": hierarchy}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    # 5. Build & write reconciliation-report.json with strict accounting assertions
    accounted_source_ids = [s["sourceQuestionId"] for q in canonical_questions for s in q["sources"]]
    assert len(accounted_source_ids) == len(raw_inputs), (
        f"Source reconciliation mismatch: {len(accounted_source_ids)} != {len(raw_inputs)}"
    )
    assert set(accounted_source_ids) == set(source_ids), "Source ID set mismatch!"

    disposition_counts = collections.Counter(q["disposition"] for q in canonical_questions)
    hold_reason_counts = collections.Counter(hr for q in canonical_questions for hr in q["holdReasons"])
    cleaning_note_counts = collections.Counter(cn.split(":")[0] for q in canonical_questions for cn in q["cleaningNotes"])
    answer_kind_counts = collections.Counter(q["answerSpec"].get("kind") for q in canonical_questions)
    cls_method_counts = collections.Counter(c["method"] for q in canonical_questions for c in q["classifications"])
    cls_status_counts = collections.Counter(c["status"] for q in canonical_questions for c in q["classifications"])
    unclassified_count = sum(
        1 for q in canonical_questions if q["classifications"][0]["chapterSlug"] == "unclassified-review"
    )

    reconciliation = {
        "version": "v5",
        "sources": {
            "primaryFile": primary_csv.name,
            "primarySha256": primary_sha,
            "primaryRows": sum(1 for _, ds, _ in raw_inputs if ds == primary_csv.name),
            "reviewFile": review_csv.name,
            "reviewSha256": review_sha,
            "reviewRows": sum(1 for _, ds, _ in raw_inputs if ds == review_csv.name),
            "totalSourceRecords": len(raw_inputs),
            "accountedSourceRecords": len(accounted_source_ids),
            "uniqueSourceIds": len(set(accounted_source_ids)),
            "reconciledExact": len(accounted_source_ids) == len(raw_inputs) and set(accounted_source_ids) == set(source_ids),
        },
        "deduplication": {
            "canonicalQuestionsTotal": len(canonical_questions),
            "mergedSourceRecordsDelta": len(raw_inputs) - len(canonical_questions),
            "withinExamDuplicateGroups": within_exam_merges,
            "crossExamDuplicateGroups": cross_exam_merges,
            "conflictingDuplicateGroups": conflict_groups,
        },
        "dispositions": dict(disposition_counts),
        "holdReasons": dict(hold_reason_counts.most_common()),
        "cleaningNotes": dict(cleaning_note_counts.most_common()),
        "answerSpecKinds": dict(answer_kind_counts),
        "classifications": {
            "total": sum(cls_method_counts.values()),
            "byMethod": dict(cls_method_counts),
            "byStatus": dict(cls_status_counts),
            "primaryUnclassifiedReview": unclassified_count,
        },
        "taxonomy": {
            "exams": len(taxonomy["exams"]),
            "subjects": len(taxonomy["subjects"]),
            "chapters": len(taxonomy["chapters"]),
            "examSubjects": len(taxonomy["examSubjects"]),
            "examSyllabusNodes": len(taxonomy["examSyllabusNodes"]),
        },
        "recoveredQuestions": {
            "withOptionImages": sum(1 for q in canonical_questions if any(a["kind"] == "OPTION" for a in q["assets"])),
            "withMultiQuestionImages": sum(1 for q in canonical_questions if sum(1 for a in q["assets"] if a["kind"] == "QUESTION") > 1),
            "withMultiSolutionImages": sum(1 for q in canonical_questions if sum(1 for a in q["assets"] if a["kind"] == "SOLUTION") > 1),
            "numericRange": answer_kind_counts.get("NUMERIC_RANGE", 0),
            "numericMulti": answer_kind_counts.get("NUMERIC_MULTI", 0),
            "numericDisjoint": answer_kind_counts.get("NUMERIC_DISJOINT", 0),
            "recoveredGateNatFromSingle": cleaning_note_counts.get("recovered_gate_nat_from_single_option_a", 0),
        },
    }

    (out_dir / "reconciliation-report.json").write_text(
        json.dumps(reconciliation, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    # Verify source CSVs were never touched
    assert hashlib.sha256(primary_csv.read_bytes()).hexdigest() == primary_sha, "Primary CSV modified!"
    assert hashlib.sha256(review_csv.read_bytes()).hexdigest() == review_sha, "Review CSV modified!"

    return reconciliation


def main() -> None:
    ap = argparse.ArgumentParser(description="Build Testwise v5 staging question bank.")
    ap.add_argument("--primary-csv", type=Path, default=DEFAULT_PRIMARY_CSV)
    ap.add_argument("--review-csv", type=Path, default=DEFAULT_REVIEW_CSV)
    ap.add_argument("--asset-report", type=Path, default=DEFAULT_ASSET_REPORT)
    ap.add_argument("--images-dir", type=Path, default=DEFAULT_IMAGES_DIR)
    ap.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR)
    args = ap.parse_args()

    report = build_v5_bank(
        primary_csv=args.primary_csv,
        review_csv=args.review_csv,
        asset_report_path=args.asset_report,
        images_dir=args.images_dir,
        out_dir=args.out_dir,
    )
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
