#!/usr/bin/env python3
"""Offline / CLI Wave 2D AI enrichment batch runner for Testwise Question Bank v5.

Reads staged `data/question-bank-v5/questions.jsonl` (read-only), calls the
Coarena OpenAI-compatible chat completions endpoint via `COARENA_API_KEY`, and
writes deterministic JSONL proposals (never directly writing `APPROVED` or
mutating any database).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import urllib.error
import urllib.request
from collections import Counter
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_INPUT = ROOT / "data" / "question-bank-v5" / "questions.jsonl"
DEFAULT_TAXONOMY = ROOT / "data" / "question-bank-v5" / "canonical-taxonomy.json"
DEFAULT_BASE_URL = "https://coarena.ai/api/v1"
DEFAULT_MODEL = "gemini-3-8-flash"

TIER_2_TOP_SSC = {"ssc-cgl", "ssc-chsl"}
TIER_4_STEM = {"jee-main", "jee-advanced", "neet", "iat", "iiser-iat"}


def _is_escaped(src: str, idx: int) -> bool:
    backslashes = 0
    k = idx - 1
    while k >= 0 and src[k] == "\\":
        backslashes += 1
        k -= 1
    return backslashes % 2 == 1


def _find_closing_delim(src: str, start: int, delim: str) -> int:
    idx = start
    while idx < len(src):
        found = src.find(delim, idx)
        if found == -1:
            return -1
        if not _is_escaped(src, found):
            return found
        idx = found + 1
    return -1


def _looks_like_currency_prose(inner: str) -> bool:
    if not inner:
        return True
    if re.search(r"[-+*/,(]$", inner):
        return True
    if re.match(r"^\d[\d,.]*(?:[a-zA-Z]{2,}|\s+\S*[a-zA-Z]{2,})", inner) and not re.search(
        r"[\\^_{}=*<>]", inner
    ):
        return True
    parens = 0
    for ch in inner:
        if ch == "(":
            parens += 1
        elif ch == ")":
            parens -= 1
        if parens < 0:
            return True
    return parens != 0 and bool(re.match(r"^\d", inner))


def extract_math_segments(text: str) -> list[str]:
    """Extract LaTeX math payloads matching `packages/shared/src/content-blocks.ts` `parseMathSegments`."""
    if not text:
        return []
    segments: list[str] = []
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if ch == "\\":
            if text.startswith("\\$", i):
                i += 2
                continue
            if text.startswith("\\[", i):
                close = _find_closing_delim(text, i + 2, "\\]")
                if close != -1:
                    val = text[i + 2 : close].strip()
                    if val:
                        segments.append(val)
                    i = close + 2
                    continue
            if text.startswith("\\(", i):
                close = _find_closing_delim(text, i + 2, "\\)")
                if close != -1:
                    val = text[i + 2 : close].strip()
                    if val:
                        segments.append(val)
                    i = close + 2
                    continue
            if text.startswith("\\begin{", i):
                m = re.match(r"^\\begin\{([a-zA-Z*]+)\}", text[i:])
                if m:
                    env = m.group(1)
                    end_tok = f"\\end{{{env}}}"
                    close = text.find(end_tok, i + len(m.group(0)))
                    if close != -1:
                        segments.append(text[i : close + len(end_tok)].strip())
                        i = close + len(end_tok)
                        continue
            i += 1
            continue

        if ch == "$":
            if text.startswith("$$", i):
                close = _find_closing_delim(text, i + 2, "$$")
                if close != -1:
                    val = text[i + 2 : close].strip()
                    if val:
                        segments.append(val)
                    i = close + 2
                    continue
                i += 2
                continue
            prev_ch = text[i - 1] if i > 0 else ""
            next_ch = text[i + 1] if i + 1 < n else ""
            if next_ch and not next_ch.isspace() and not prev_ch.isdigit():
                close = -1
                scan = i + 1
                while scan < n:
                    if text[scan : scan + 2] == "\n\n":
                        break
                    if text[scan] == "$" and not _is_escaped(text, scan):
                        if not text.startswith("$$", scan):
                            close = scan
                        break
                    scan += 1
                if close != -1:
                    inner = text[i + 1 : close]
                    after_ch = text[close + 1] if close + 1 < n else ""
                    if (
                        inner
                        and not inner[-1].isspace()
                        and not after_ch.isdigit()
                        and not _looks_like_currency_prose(inner)
                    ):
                        segments.append(inner.strip())
                        i = close + 1
                        continue
            i += 1
            continue

        i += 1
    return segments


def verify_math_preserved(en_text: str, hi_text: str, field: str) -> tuple[bool, str | None]:
    en_segs = [re.sub(r"\s+", " ", s).strip() for s in extract_math_segments(en_text)]
    hi_segs = [re.sub(r"\s+", " ", s).strip() for s in extract_math_segments(hi_text)]
    if len(en_segs) != len(hi_segs):
        return (
            False,
            f"Math segment count mismatch in {field}: expected {len(en_segs)}, got {len(hi_segs)}",
        )
    if Counter(en_segs) != Counter(hi_segs):
        return False, f"Math segment LaTeX content altered in {field}"
    return True, None


def translation_priority_key(row: dict[str, Any]) -> tuple[int, int, str]:
    slug = (row.get("examSlug") or "").strip().lower()
    has_text_hi = bool((row.get("textHi") or "").strip())
    if slug.startswith("ssc"):
        if not has_text_hi:
            sub_rank = 0 if slug == "ssc-cgl" else (1 if slug == "ssc-chsl" else 2)
            return (2, sub_rank, row.get("refId") or "")
        sub_rank = 0 if slug in TIER_2_TOP_SSC else 1
        return (3, sub_rank, row.get("refId") or "")
    if slug in TIER_4_STEM:
        order = ["jee-main", "jee-advanced", "neet", "iat", "iiser-iat"]
        return (4, order.index(slug), row.get("refId") or "")
    return (5, 0, row.get("refId") or "")


def parse_json_output(raw: str) -> dict[str, Any]:
    cleaned = raw.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned).strip()
    first = cleaned.find("{")
    last = cleaned.rfind("}")
    if first != -1 and last != -1 and last > first:
        cleaned = cleaned[first : last + 1]
    return json.loads(cleaned)


def call_coarena_chat(
    *,
    base_url: str,
    api_key: str,
    model: str,
    system: str,
    user: str,
    temperature: float = 0.1,
    max_tokens: int = 4096,
) -> dict[str, Any]:
    url = base_url.rstrip("/") + "/chat/completions"
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        "temperature": temperature,
        "max_tokens": max_tokens,
        "response_format": {"type": "json_object"},
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            body = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"Coarena API HTTP {exc.code}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Coarena API connection error: {exc.reason}") from exc

    content = body.get("choices", [{}])[0].get("message", {}).get("content", "")
    if not content:
        raise RuntimeError("Empty response content from Coarena API")
    return parse_json_output(content)


def compare_answer_key(row: dict[str, Any], ai_data: dict[str, Any]) -> dict[str, Any]:
    qtype = (row.get("type") or "MCQ_SINGLE").upper()
    spec = row.get("answerSpec") or {}
    kind = (spec.get("kind") or "").upper() if isinstance(spec, dict) else ""

    if qtype == "NUMERIC" or kind.startswith("NUMERIC"):
        raw_num = ai_data.get("computedNumeric")
        ai_num: float | None = None
        if isinstance(raw_num, (int, float)) and not isinstance(raw_num, bool):
            ai_num = float(raw_num)
        elif isinstance(raw_num, str) and raw_num.strip():
            try:
                ai_num = float(raw_num.strip())
            except ValueError:
                ai_num = None

        eps = 1e-6
        if kind == "NUMERIC_EXACT" and isinstance(spec.get("value"), (int, float)):
            src = float(spec["value"])
            ok = ai_num is not None and abs(ai_num - src) <= eps
            return {"disagrees": not ok, "aiAnswer": ai_num, "sourceAnswer": src}
        if kind == "NUMERIC_TOLERANCE" and isinstance(spec.get("value"), (int, float)):
            src = float(spec["value"])
            tol = float(spec.get("tolerance") or 0.0)
            ok = ai_num is not None and abs(ai_num - src) <= tol + eps
            return {"disagrees": not ok, "aiAnswer": ai_num, "sourceAnswer": src}
        if kind == "NUMERIC_RANGE":
            lo, hi = float(spec["min"]), float(spec["max"])
            inc = spec.get("inclusive", True)
            ok = ai_num is not None and ((lo - eps <= ai_num <= hi + eps) if inc else (lo + eps < ai_num < hi - eps))
            return {"disagrees": not ok, "aiAnswer": ai_num, "sourceAnswer": [lo, hi]}
        if kind == "NUMERIC_MULTI":
            vals = [float(v) for v in spec.get("values", [])]
            tol = float(spec.get("tolerance") or 0.0)
            ok = ai_num is not None and any(abs(ai_num - v) <= tol + eps for v in vals)
            return {"disagrees": not ok, "aiAnswer": ai_num, "sourceAnswer": vals}
        if kind == "NUMERIC_DISJOINT":
            ranges = spec.get("ranges", [])
            ok = False
            if ai_num is not None:
                for r in ranges:
                    lo, hi = float(r["min"]), float(r["max"])
                    inc = r.get("inclusive", True)
                    if (lo - eps <= ai_num <= hi + eps) if inc else (lo + eps < ai_num < hi - eps):
                        ok = True
                        break
            return {"disagrees": not ok, "aiAnswer": ai_num, "sourceAnswer": ranges}

        src_num = row.get("correctNumeric")
        if src_num is None:
            return {"disagrees": True, "aiAnswer": ai_num, "sourceAnswer": None, "reason": "Missing source numeric key"}
        tol = float(row.get("numericTolerance") or max(1e-4, abs(float(src_num)) * 1e-4))
        ok = ai_num is not None and abs(ai_num - float(src_num)) <= tol
        return {"disagrees": not ok, "aiAnswer": ai_num, "sourceAnswer": float(src_num)}

    ai_labels = sorted({str(x).strip().upper() for x in (ai_data.get("computedLabels") or []) if str(x).strip()})
    src_labels_raw = row.get("correctLabels") or []
    if kind == "SINGLE" and spec.get("correctLabel"):
        src_labels_raw = [spec["correctLabel"]]
    elif kind in {"MULTI", "MCQ_MULTI", "MCQ_SINGLE"} and spec.get("correctLabels"):
        src_labels_raw = spec["correctLabels"]
    src_labels = sorted({str(x).strip().upper() for x in src_labels_raw if str(x).strip()})
    if not src_labels:
        return {"disagrees": True, "aiAnswer": ai_labels, "sourceAnswer": src_labels, "reason": "Missing source MCQ key"}
    return {
        "disagrees": ai_labels != src_labels,
        "aiAnswer": ai_labels,
        "sourceAnswer": src_labels,
    }


def load_taxonomy_index(taxonomy_path: Path) -> dict[str, Any]:
    if not taxonomy_path.exists():
        return {"subjects": [], "chapters_by_subject": {}}
    data = json.loads(taxonomy_path.read_text(encoding="utf-8"))
    chapters_by_subject: dict[str, list[dict[str, str]]] = {}
    for ch in data.get("chapters", []):
        subj = ch.get("subjectSlug") or ch.get("subject_slug") or ""
        if subj:
            chapters_by_subject.setdefault(subj, []).append(
                {"slug": ch.get("slug", ""), "nameEn": ch.get("nameEn", "")}
            )
    return {
        "subjects": [{"slug": s.get("slug", ""), "nameEn": s.get("nameEn", "")} for s in data.get("subjects", [])],
        "chapters_by_subject": chapters_by_subject,
    }


def process_row(
    row: dict[str, Any],
    mode: str,
    taxonomy: dict[str, Any],
    *,
    base_url: str,
    api_key: str,
    model: str,
) -> dict[str, Any]:
    ref_id = row.get("refId")
    canonical_hash = row.get("canonicalHash")
    stem_en = row.get("textEn") or ""
    options = row.get("options") or []
    source_hash = hashlib.sha256(stem_en.encode("utf-8")).hexdigest()

    if mode == "classify":
        subj_slug = row.get("subjectSlug") or ""
        chapters = taxonomy["chapters_by_subject"].get(subj_slug, [])[:100]
        system = (
            "You are a canonical syllabus classifier for Testwise. Select subjectSlug and chapterSlug "
            "ONLY from the supplied lists. Return JSON: "
            '{"subjectSlug":"...","chapterSlug":"... or null","topicSlug":"... or null","confidence":0.9,"evidence":"..."}'
        )
        user = (
            f"Exam: {row.get('examSlug')}\nCurrent subjectSlug: {subj_slug}\n"
            f"Question: {stem_en}\n"
            f"Subjects: {json.dumps(taxonomy['subjects'][:60])}\n"
            f"Chapters for {subj_slug}: {json.dumps(chapters)}"
        )
        data = call_coarena_chat(base_url=base_url, api_key=api_key, model=model, system=system, user=user)
        valid_subjs = {s["slug"] for s in taxonomy["subjects"]}
        proposed_subj = data.get("subjectSlug") if data.get("subjectSlug") in valid_subjs else subj_slug
        valid_chaps = {c["slug"] for c in taxonomy["chapters_by_subject"].get(proposed_subj, [])}
        proposed_chap = data.get("chapterSlug") if data.get("chapterSlug") in valid_chaps else None
        conf = max(0.0, min(1.0, float(data.get("confidence") or 0.5)))
        return {
            "refId": ref_id,
            "canonicalHash": canonical_hash,
            "mode": "classify",
            "method": "AI",
            "status": "VERIFIED" if conf >= 0.85 else "PENDING",
            "subjectSlug": proposed_subj,
            "chapterSlug": proposed_chap,
            "topicSlug": data.get("topicSlug"),
            "confidence": round(conf, 3),
            "evidence": str(data.get("evidence") or "")[:500],
            "model": model,
        }

    if mode == "explain":
        system = (
            "Solve the question independently from first principles BEFORE finalizing your answer. "
            "Return JSON: "
            '{"computedLabels":["A"],"computedNumeric":null,"reasoningSummary":"...",'
            '"estimatedDifficulty":"EASY|MEDIUM|HARD","expectedTimeSec":60,"misconceptionTags":[],'
            '"solutionDetails":{"stepByStep":[{"stepNumber":1,"title":"...","content":"..."}],'
            '"shortcutMethod":null,"conceptAndFormula":{"summary":"...","keyFormulas":[]},'
            '"whyOthersIncorrect":{},"commonMistakes":[],"hints":[{"level":1,"text":"..."}]}}'
        )
        opts_txt = "\n".join(f"{o.get('label')}: {o.get('textEn')}" for o in options)
        user = (
            f"Type: {row.get('type')}\nExam: {row.get('examSlug')}\nSubject: {row.get('subjectSlug')}\n"
            f"Question:\n{stem_en}\n" + (f"Options:\n{opts_txt}" if opts_txt else "Numeric question")
        )
        data = call_coarena_chat(base_url=base_url, api_key=api_key, model=model, system=system, user=user)
        cmp_res = compare_answer_key(row, data)
        if cmp_res["disagrees"]:
            return {
                "refId": ref_id,
                "canonicalHash": canonical_hash,
                "mode": "explain",
                "status": "KEY_DISPUTED",
                "contentVerified": False,
                "tagsToAdd": ["ai-key-disputed"],
                "keyChallenge": {
                    "disagrees": True,
                    "aiAnswer": cmp_res["aiAnswer"],
                    "sourceAnswer": cmp_res["sourceAnswer"],
                    "reason": str(data.get("reasoningSummary") or cmp_res.get("reason") or "AI key disagreement"),
                },
                "model": model,
            }
        return {
            "refId": ref_id,
            "canonicalHash": canonical_hash,
            "mode": "explain",
            "status": "PROPOSED",
            "keyChallenge": {
                "disagrees": False,
                "aiAnswer": cmp_res["aiAnswer"],
                "sourceAnswer": cmp_res["sourceAnswer"],
            },
            "estimatedDifficulty": data.get("estimatedDifficulty") or row.get("sourceDifficulty") or "MEDIUM",
            "expectedTimeSec": int(data.get("expectedTimeSec") or row.get("expectedTimeSec") or 60),
            "misconceptionTags": list(data.get("misconceptionTags") or [])[:10],
            "solutionDetails": data.get("solutionDetails") or {},
            "model": model,
        }

    if mode == "translate":
        sol_en = row.get("solutionEn") or ""
        system = (
            "Translate the English exam question, options, and solution into natural academic Hindi. "
            "CRITICAL: Keep all LaTeX math segments ($...$, $$...$$, \\(...\\), \\[...\\]) completely unchanged. "
            'Return JSON: {"textHi":"...","options":[{"label":"A","textHi":"..."}],"solutionHi":"... or null"}'
        )
        opts_txt = "\n".join(f"{o.get('label')}: {o.get('textEn')}" for o in options)
        user = (
            f"Exam: {row.get('examSlug')}\nQuestion (EN):\n{stem_en}\n"
            + (f"Options (EN):\n{opts_txt}\n" if opts_txt else "Options: None\n")
            + (f"Solution (EN):\n{sol_en}" if sol_en.strip() else "Solution (EN): None")
        )
        data = call_coarena_chat(base_url=base_url, api_key=api_key, model=model, system=system, user=user)
        text_hi = str(data.get("textHi") or "").strip()
        sol_hi = str(data.get("solutionHi") or "").strip() if sol_en.strip() and data.get("solutionHi") else None
        hi_opts = {
            str(o.get("label") or "").strip().upper(): str(o.get("textHi") or "").strip()
            for o in (data.get("options") or [])
        }
        issues: list[str] = []
        ok, err = verify_math_preserved(stem_en, text_hi, "text")
        if not ok and err:
            issues.append(err)
        out_opts = []
        for o in options:
            lbl = str(o.get("label") or "").strip().upper()
            val_hi = hi_opts.get(lbl, "")
            if not val_hi:
                issues.append(f"Missing Hindi option {lbl}")
            else:
                ok_opt, err_opt = verify_math_preserved(o.get("textEn") or "", val_hi, f"option_{lbl}")
                if not ok_opt and err_opt:
                    issues.append(err_opt)
            out_opts.append({"label": lbl, "textHi": val_hi})
        if sol_en.strip() and sol_hi:
            ok_sol, err_sol = verify_math_preserved(sol_en, sol_hi, "solution")
            if not ok_sol and err_sol:
                issues.append(err_sol)

        if issues or not text_hi:
            return {
                "refId": ref_id,
                "canonicalHash": canonical_hash,
                "mode": "translate",
                "language": "HI",
                "status": "MATH_MISMATCH",
                "sourceHash": source_hash,
                "mathVerified": False,
                "issues": issues or ["Empty textHi"],
                "model": model,
            }
        return {
            "refId": ref_id,
            "canonicalHash": canonical_hash,
            "mode": "translate",
            "language": "HI",
            "status": "AI_DRAFT",
            "sourceHash": source_hash,
            "mathVerified": True,
            "textHi": text_hi,
            "options": out_opts,
            "solutionHi": sol_hi,
            "model": model,
        }

    # mode == "difficulty"
    system = (
        "Calibrate exam question difficulty and solving time for Indian competitive exams. "
        'Return JSON: {"estimatedDifficulty":"EASY|MEDIUM|HARD","expectedTimeSec":60,"difficultyConfidence":0.85,"misconceptionTags":[],"reason":"..."}'
    )
    user = (
        f"Exam: {row.get('examSlug')} | Subject: {row.get('subjectSlug')} | Type: {row.get('type')}\n"
        f"Question: {stem_en}"
    )
    data = call_coarena_chat(base_url=base_url, api_key=api_key, model=model, system=system, user=user)
    diff = str(data.get("estimatedDifficulty") or "MEDIUM").upper()
    if diff not in {"EASY", "MEDIUM", "HARD"}:
        diff = "MEDIUM"
    return {
        "refId": ref_id,
        "canonicalHash": canonical_hash,
        "mode": "difficulty",
        "status": "PROPOSED",
        "estimatedDifficulty": diff,
        "expectedTimeSec": max(10, min(900, int(data.get("expectedTimeSec") or 60))),
        "difficultyConfidence": round(max(0.0, min(1.0, float(data.get("difficultyConfidence") or 0.7))), 3),
        "misconceptionTags": list(data.get("misconceptionTags") or [])[:10],
        "reason": str(data.get("reason") or "")[:400],
        "model": model,
    }


def select_rows(
    input_path: Path,
    *,
    mode: str,
    exam: str | None,
    offset: int,
    limit: int | None,
) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    exam_norm = exam.strip().lower() if exam else None
    with input_path.open("r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            row = json.loads(line)
            if exam_norm and (row.get("examSlug") or "").strip().lower() != exam_norm:
                continue
            rows.append(row)

    if mode == "translate":
        rows.sort(key=translation_priority_key)

    if offset > 0:
        rows = rows[offset:]
    if limit is not None and limit >= 0:
        rows = rows[:limit]
    return rows


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Wave 2D AI enrichment batch proposal generator.")
    ap.add_argument("--mode", required=True, choices=["classify", "explain", "translate", "difficulty"])
    ap.add_argument("--input", type=Path, default=DEFAULT_INPUT)
    ap.add_argument("--taxonomy", type=Path, default=DEFAULT_TAXONOMY)
    ap.add_argument("--output", type=Path, default=None)
    ap.add_argument("--exam", type=str, default=None, help="Filter by exam slug (e.g. ssc-cgl)")
    ap.add_argument("--offset", type=int, default=0)
    ap.add_argument("--limit", type=int, default=20)
    ap.add_argument("--dry-run", action="store_true", help="Inspect selected slice without calling AI or writing output")
    ap.add_argument("--base-url", type=str, default=os.environ.get("COARENA_BASE_URL", DEFAULT_BASE_URL))
    ap.add_argument("--model", type=str, default=os.environ.get("COARENA_MODEL", DEFAULT_MODEL))
    args = ap.parse_args(argv)

    if not args.input.exists():
        print(f"Input file not found: {args.input}", file=sys.stderr)
        return 1

    rows = select_rows(
        args.input,
        mode=args.mode,
        exam=args.exam,
        offset=args.offset,
        limit=args.limit,
    )
    out_path = args.output or (args.input.parent / f"ai-proposals-{args.mode}.jsonl")

    if args.dry_run:
        preview = {
            "dryRun": True,
            "mode": args.mode,
            "exam": args.exam,
            "selectedCount": len(rows),
            "outputPath": str(out_path),
            "sampleRefIds": [r.get("refId") for r in rows[:5]],
        }
        print(json.dumps(preview, indent=2))
        return 0

    api_key = os.environ.get("COARENA_API_KEY", "").strip()
    if not api_key:
        print("COARENA_API_KEY environment variable is required when not using --dry-run.", file=sys.stderr)
        return 2

    taxonomy = load_taxonomy_index(args.taxonomy) if args.mode == "classify" else {"subjects": [], "chapters_by_subject": {}}
    out_path.parent.mkdir(parents=True, exist_ok=True)

    emitted = 0
    errors = 0
    with out_path.open("w", encoding="utf-8") as out_fh:
        for row in rows:
            try:
                proposal = process_row(
                    row,
                    args.mode,
                    taxonomy,
                    base_url=args.base_url,
                    api_key=api_key,
                    model=args.model,
                )
            except Exception as exc:  # noqa: BLE001
                errors += 1
                proposal = {
                    "refId": row.get("refId"),
                    "canonicalHash": row.get("canonicalHash"),
                    "mode": args.mode,
                    "status": "ERROR",
                    "error": str(exc),
                }
            out_fh.write(json.dumps(proposal, ensure_ascii=False, sort_keys=True) + "\n")
            emitted += 1

    print(json.dumps({"mode": args.mode, "emitted": emitted, "errors": errors, "outputPath": str(out_path)}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
