#!/usr/bin/env python3
"""Unit and integration tests for Wave 1 canonical syllabus and v5 bank builder."""
from __future__ import annotations

import csv
import json
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import build_v5_bank as b5  # noqa: E402
import canonical_syllabus as cs  # noqa: E402


class TestCanonicalSyllabus(unittest.TestCase):
    def test_bilingual_completeness_and_no_legacy_noise(self) -> None:
        tax = cs.build_canonical_taxonomy()
        self.assertEqual(len(tax["exams"]), 14)
        for exam in tax["exams"]:
            self.assertTrue(exam["nameEn"])
            self.assertTrue(exam["nameHi"])
            self.assertGreater(exam["defaultMarks"], 0)

        subj_slugs = {s["slug"] for s in tax["subjects"]}
        for forbidden in ("gate-ec-mixed", "gate-da-mixed", "web-technology-only-for-isro-cse"):
            self.assertNotIn(forbidden, subj_slugs)
        for subj in tax["subjects"]:
            self.assertTrue(subj["nameEn"])
            self.assertTrue(subj["nameHi"], f"Missing Hindi for subject {subj['slug']}")

        for ch in tax["chapters"]:
            self.assertIn(ch["subjectSlug"], subj_slugs)
            self.assertTrue(ch["nameEn"])
            self.assertTrue(ch["nameHi"], f"Missing Hindi for {ch['subjectSlug']}/{ch['slug']}")
            self.assertNotIn(ch["slug"], {"general-core-topics", "other", "question"})
            self.assertFalse(ch["slug"].startswith("botany-"))
            self.assertFalse(ch["slug"].startswith("zoology-"))

        exam_slugs = {e["slug"] for e in tax["exams"]}
        for es in tax["examSubjects"]:
            self.assertIn(es["examSlug"], exam_slugs)
            self.assertIn(es["subjectSlug"], subj_slugs)
            self.assertTrue(es["displayNameHi"])

        # GATE EC must have 10 canonical subjects, GATE DA must have 8
        ec_subjs = {es["subjectSlug"] for es in tax["examSubjects"] if es["examSlug"] == "gate-ec"}
        da_subjs = {es["subjectSlug"] for es in tax["examSubjects"] if es["examSlug"] == "gate-da"}
        self.assertEqual(len(ec_subjs), 10)
        self.assertEqual(len(da_subjs), 8)
        self.assertIn("programming-data-structures-algorithms", da_subjs)

    def test_reclassification_rules(self) -> None:
        # GATE EC mixed -> Control / Linear Algebra / Electromagnetics
        c1 = cs.classify_row(
            "gate-ec",
            "full-exam-papers",
            "gate-ec-2026",
            {"question_text": "Consider the differential equation y'' + 2y' + y = 0.", "topic": "", "subtopic": ""},
        )
        self.assertEqual((c1["subjectSlug"], c1["chapterSlug"]), ("engineering-mathematics", "differential-equations"))
        self.assertEqual(c1["method"], "RULE")
        self.assertEqual(c1["status"], "VERIFIED")

        # GATE DA mixed -> Python
        c2 = cs.classify_row(
            "gate-da",
            "full-exam-papers",
            "gate-da-2025",
            {"question_text": "Consider the following Python declarations of two lists A = [1,2,3].", "topic": "", "subtopic": ""},
        )
        self.assertEqual((c2["subjectSlug"], c2["chapterSlug"]), ("programming-data-structures-algorithms", "python-programming"))

        # SSC English `other` -> narration / voice
        c3 = cs.classify_row(
            "ssc-chsl",
            "english",
            "other",
            {"question_text": "Select the option that expresses the given sentence in direct voice.", "topic": "", "subtopic": ""},
        )
        self.assertEqual(c3["chapterSlug"], "narration")
        self.assertEqual(c3["status"], "VERIFIED")

        # SSC Quant `other` -> sin2A
        c4 = cs.classify_row(
            "ssc-chsl",
            "quantitative-aptitude",
            "other",
            {"question_text": "If sin2A = 3/5, what is cos2A?", "topic": "", "subtopic": ""},
        )
        self.assertEqual(c4["chapterSlug"], "trigonometry")

        # SSC Reasoning `other` -> series with `?`
        c5 = cs.classify_row(
            "ssc-chsl",
            "reasoning",
            "other",
            {"question_text": "Find the next element that replace the ? Logically 10, 24, 52, 108, ?", "topic": "", "subtopic": ""},
        )
        self.assertEqual(c5["chapterSlug"], "series")

        # NEET botany/zoology merge preserves branchTag
        c6 = cs.classify_row(
            "neet",
            "botany",
            "biomolecules",
            {"question_text": "Which amino acid...", "topic": "Biomolecules", "subtopic": "Amino Acids (L2)"},
        )
        self.assertEqual(c6["subjectSlug"], "biology")
        self.assertEqual(c6["chapterSlug"], "biomolecules")
        self.assertEqual(c6["branchTag"], "botany")
        self.assertEqual(c6["subtopicSlug"], "amino-acids")
        self.assertEqual(cs.extract_source_difficulty("Amino Acids (L2)"), "MEDIUM")
        self.assertIsNone(cs.extract_source_difficulty(""))


class TestCleaningNumericAndDeduplication(unittest.TestCase):
    def test_numeric_answer_variants(self) -> None:
        spec1, val1, tol1 = b5.parse_numeric_answer("42")
        self.assertEqual(spec1["kind"], "NUMERIC_EXACT")
        self.assertEqual(val1, 42.0)
        self.assertEqual(tol1, 0.0)

        spec2, val2, tol2 = b5.parse_numeric_answer("0.62to0.63")
        self.assertEqual(spec2["kind"], "NUMERIC_RANGE")
        self.assertAlmostEqual(val2, 0.625)
        self.assertAlmostEqual(tol2, 0.005)

        spec3, val3, _ = b5.parse_numeric_answer("220 or 80 or 150")
        self.assertEqual(spec3["kind"], "NUMERIC_MULTI")
        self.assertEqual(spec3["values"], [220.0, 80.0, 150.0])
        self.assertIsNone(val3)

        spec4, val4, _ = b5.parse_numeric_answer("-29.95 to -29.8 or 29.8 to 29.95")
        self.assertEqual(spec4["kind"], "NUMERIC_DISJOINT")
        self.assertEqual(spec4["intervals"], [{"min": -29.95, "max": -29.8}, {"min": 29.8, "max": 29.95}])
        self.assertIsNone(val4)

    def test_end_to_end_fixture_recovery_and_cross_exam_dedup(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tdir = Path(tmp)
            img_dir = tdir / "images"
            img_dir.mkdir()
            (img_dir / "q1.webp").write_bytes(b"RIFFdemo")
            (img_dir / "optA.webp").write_bytes(b"RIFFoptA")
            (img_dir / "sol1.webp").write_bytes(b"RIFFsol1")
            (img_dir / "sol2.webp").write_bytes(b"RIFFsol2")

            asset_report = [
                {"url": "https://cdn.example/q1.webp", "filename": "q1.webp", "width": 100, "height": 100, "format": "WEBP", "status": "ok", "bytes": 8, "sha256": "sha_q1"},
                {"url": "https://cdn.example/optA.webp", "filename": "optA.webp", "width": 50, "height": 50, "format": "WEBP", "status": "ok", "bytes": 8, "sha256": "sha_optA"},
                {"url": "https://cdn.example/sol1.webp", "filename": "sol1.webp", "width": 100, "height": 100, "format": "WEBP", "status": "ok", "bytes": 8, "sha256": "sha_sol1"},
                {"url": "https://cdn.example/sol2.webp", "filename": "sol2.webp", "width": 100, "height": 100, "format": "WEBP", "status": "ok", "bytes": 8, "sha256": "sha_sol2"},
            ]
            ar_path = tdir / "asset-report.json"
            ar_path.write_text(json.dumps(asset_report), encoding="utf-8")

            rows_primary = [
                # Row 1: Pure image prompt + option image + multi-solution image + Devanagari fix + \( \) math
                {
                    "id": "sscde1ac2a32d06d30",
                    "year": "2023",
                    "type": "single",
                    "paper": "SSC CGL 2023",
                    "correct_answer": "B",
                    "topic": "Sports",
                    "subtopic": "Level L1",
                    "chapter_url": "/ssc/cgl/general-awareness/sports/",
                    "question_text": "[Image: https://cdn.example/q1.webp]\\nYour answer",
                    "option_A": "मिताली राज",
                    "option_B": "[Image: https://cdn.example/optA.webp] \\(x^2\\)",
                    "option_C": "Virat Kohli",
                    "option_D": "PV Sindhu",
                    "option_E": "",
                    "solution_text": "Solution coming soon",
                    "has_solution": "FALSE",
                    "question_images": "[\"https://cdn.example/q1.webp\"]",
                    "solution_images": "[\"https://cdn.example/sol1.webp\", \"https://cdn.example/sol2.webp\"]",
                    "quality_flags": "",
                    "share_url": "https://pyqbox.com/1",
                },
                # Row 2 & 3: Cross-exam identical duplicate (gate-cse & gate-ec)
                {
                    "id": "ga_cse_1",
                    "year": "2020",
                    "type": "single",
                    "paper": "GATE CSE 2020",
                    "correct_answer": "C",
                    "topic": "",
                    "subtopic": "",
                    "chapter_url": "/gate/cse/general-aptitude-cse/numerical-ability-cse/",
                    "question_text": "What is the ratio of 2 to 4?",
                    "option_A": "1:1",
                    "option_B": "1:3",
                    "option_C": "1:2",
                    "option_D": "2:1",
                    "option_E": "",
                    "solution_text": "2/4 = 1/2.",
                    "has_solution": "TRUE",
                    "question_images": "[]",
                    "solution_images": "[]",
                    "quality_flags": "",
                    "share_url": "https://pyqbox.com/2",
                },
                {
                    "id": "ga_ec_1",
                    "year": "2020",
                    "type": "single",
                    "paper": "GATE EC 2020",
                    "correct_answer": "C",
                    "topic": "",
                    "subtopic": "",
                    "chapter_url": "/gate/ec/full-exam-papers/gate-ec-2020/",
                    "question_text": "What is the ratio of 2 to 4?",
                    "option_A": "1:1",
                    "option_B": "1:3",
                    "option_C": "1:2",
                    "option_D": "2:1",
                    "option_E": "",
                    "solution_text": "",
                    "has_solution": "FALSE",
                    "question_images": "[]",
                    "solution_images": "[]",
                    "quality_flags": "no_solution_available",
                    "share_url": "https://pyqbox.com/3",
                },
            ]
            rows_review = [
                # GATE NAT recovered from single/option_A
                {
                    "id": "gate-ec_nat_1",
                    "year": "2014",
                    "type": "single",
                    "paper": "GATE EC 2014 SET-1",
                    "correct_answer": "A",
                    "topic": "",
                    "subtopic": "",
                    "chapter_url": "/gate/ec/communication-systems/general-core-topics/",
                    "question_text": "In a CDMA system with N = 8 chips, max orthogonal users is ____.",
                    "option_A": "8",
                    "option_B": "",
                    "option_C": "",
                    "option_D": "",
                    "option_E": "",
                    "solution_text": "",
                    "has_solution": "FALSE",
                    "question_images": "[]",
                    "solution_images": "[]",
                    "quality_flags": "no_solution_available",
                    "share_url": "https://pyqbox.com/4",
                },
            ]

            p_csv = tdir / "primary.csv"
            r_csv = tdir / "review.csv"
            for path, rlist in [(p_csv, rows_primary), (r_csv, rows_review)]:
                with path.open("w", encoding="utf-8-sig", newline="") as f:
                    w = csv.DictWriter(f, fieldnames=b5.SOURCE_COLUMNS)
                    w.writeheader()
                    w.writerows(rlist)

            out_dir = tdir / "out"
            rep = b5.build_v5_bank(p_csv, r_csv, ar_path, img_dir, out_dir)
            self.assertTrue(rep["sources"]["reconciledExact"])
            self.assertEqual(rep["sources"]["totalSourceRecords"], 4)
            self.assertEqual(rep["deduplication"]["canonicalQuestionsTotal"], 3)
            self.assertEqual(rep["deduplication"]["crossExamDuplicateGroups"], 1)
            self.assertEqual(rep["dispositions"].get("READY_DRAFT"), 3)

            qs = [json.loads(line) for line in (out_dir / "questions.jsonl").read_text(encoding="utf-8").splitlines()]
            by_ref = {q["refId"]: q for q in qs}

            q_img = by_ref["PYQBOX-sscde1ac2a32d06d30"]
            self.assertEqual(q_img["options"][0]["textEn"], "Mithali Raj")
            self.assertEqual(q_img["options"][1]["imageUrl"], "data/question-bank-v4-verified-20261117/images/optA.webp")
            self.assertEqual(len(q_img["solutionBlocks"]), 2)
            self.assertIsNone(q_img["solutionEn"])

            q_dup = by_ref["PYQBOX-ga_cse_1"]
            self.assertEqual(len(q_dup["sources"]), 2)
            self.assertEqual(len(q_dup["classifications"]), 2)

            q_nat = by_ref["PYQBOX-gate-ec_nat_1"]
            self.assertEqual(q_nat["type"], "NUMERIC")
            self.assertEqual(q_nat["answerSpec"]["value"], 8.0)


if __name__ == "__main__":
    unittest.main()
