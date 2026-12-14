#!/usr/bin/env python3
"""Canonical 14-Exam Bilingual Syllabus & Deterministic Multi-Signal Classifier.

Generates `data/question-bank-v5/canonical-taxonomy.json` with 100% English + Hindi
names for all 14 exams, canonical subjects, canonical chapters, examSubjects,
and examSyllabusNodes, eliminating mixed-paper subjects, `general-core-topics`,
`other`, and `botany-*`/`zoology-*` duplicate chapters.
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUT = ROOT / "data" / "question-bank-v5" / "canonical-taxonomy.json"

# ---------------------------------------------------------------------------
# 1. Canonical 14 Exams
# ---------------------------------------------------------------------------

EXAMS: list[dict[str, Any]] = [
    {
        "slug": "jee-main",
        "sourceBranch": "jee/main",
        "nameEn": "JEE Main",
        "nameHi": "जेईई मेन",
        "category": "COMPETITIVE",
        "sortOrder": 1,
        "defaultMarks": 4.0,
        "defaultNegativeMarks": 1.0,
        "expectedTimeSecByType": {"MCQ_SINGLE": 105, "MCQ_MULTI": 120, "NUMERIC": 120},
        "active": True,
    },
    {
        "slug": "jee-advanced",
        "sourceBranch": "jee/advanced",
        "nameEn": "JEE Advanced",
        "nameHi": "जेईई एडवांस्ड",
        "category": "COMPETITIVE",
        "sortOrder": 2,
        "defaultMarks": 4.0,
        "defaultNegativeMarks": 1.0,
        "expectedTimeSecByType": {"MCQ_SINGLE": 150, "MCQ_MULTI": 180, "NUMERIC": 180},
        "active": True,
    },
    {
        "slug": "neet",
        "sourceBranch": "neet",
        "nameEn": "NEET UG",
        "nameHi": "नीट (यूजी)",
        "category": "COMPETITIVE",
        "sortOrder": 3,
        "defaultMarks": 4.0,
        "defaultNegativeMarks": 1.0,
        "expectedTimeSecByType": {"MCQ_SINGLE": 60, "MCQ_MULTI": 90, "NUMERIC": 90},
        "active": True,
    },
    {
        "slug": "iat",
        "sourceBranch": "iat",
        "nameEn": "IISER Aptitude Test (IAT)",
        "nameHi": "आईआईएसईआर अभिक्षमता परीक्षा (IAT)",
        "category": "COMPETITIVE",
        "sortOrder": 4,
        "defaultMarks": 4.0,
        "defaultNegativeMarks": 1.0,
        "expectedTimeSecByType": {"MCQ_SINGLE": 90, "MCQ_MULTI": 105, "NUMERIC": 105},
        "active": True,
    },
    {
        "slug": "ssc-cgl",
        "sourceBranch": "ssc/cgl",
        "nameEn": "SSC CGL",
        "nameHi": "एसएससी सीजीएल",
        "category": "COMPETITIVE",
        "sortOrder": 5,
        "defaultMarks": 2.0,
        "defaultNegativeMarks": 0.5,
        "expectedTimeSecByType": {"MCQ_SINGLE": 45, "MCQ_MULTI": 60, "NUMERIC": 60},
        "active": True,
    },
    {
        "slug": "ssc-chsl",
        "sourceBranch": "ssc/chsl",
        "nameEn": "SSC CHSL",
        "nameHi": "एसएससी सीएचएसएल",
        "category": "COMPETITIVE",
        "sortOrder": 6,
        "defaultMarks": 2.0,
        "defaultNegativeMarks": 0.5,
        "expectedTimeSecByType": {"MCQ_SINGLE": 45, "MCQ_MULTI": 60, "NUMERIC": 60},
        "active": True,
    },
    {
        "slug": "ssc-cpo",
        "sourceBranch": "ssc/cpo",
        "nameEn": "SSC CPO",
        "nameHi": "एसएससी सीपीओ",
        "category": "COMPETITIVE",
        "sortOrder": 7,
        "defaultMarks": 1.0,
        "defaultNegativeMarks": 0.25,
        "expectedTimeSecByType": {"MCQ_SINGLE": 45, "MCQ_MULTI": 60, "NUMERIC": 60},
        "active": True,
    },
    {
        "slug": "ssc-gd",
        "sourceBranch": "ssc/gd",
        "nameEn": "SSC GD Constable",
        "nameHi": "एसएससी जीडी कॉन्स्टेबल",
        "category": "COMPETITIVE",
        "sortOrder": 8,
        "defaultMarks": 2.0,
        "defaultNegativeMarks": 0.25,
        "expectedTimeSecByType": {"MCQ_SINGLE": 45, "MCQ_MULTI": 60, "NUMERIC": 60},
        "active": True,
    },
    {
        "slug": "ssc-mts",
        "sourceBranch": "ssc/mts",
        "nameEn": "SSC MTS",
        "nameHi": "एसएससी एमटीएस",
        "category": "COMPETITIVE",
        "sortOrder": 9,
        "defaultMarks": 3.0,
        "defaultNegativeMarks": 1.0,
        "expectedTimeSecByType": {"MCQ_SINGLE": 45, "MCQ_MULTI": 60, "NUMERIC": 60},
        "active": True,
    },
    {
        "slug": "ssc-steno",
        "sourceBranch": "ssc/steno",
        "nameEn": "SSC Stenographer",
        "nameHi": "एसएससी आशुलिपिक (स्टेनो)",
        "category": "COMPETITIVE",
        "sortOrder": 10,
        "defaultMarks": 1.0,
        "defaultNegativeMarks": 0.25,
        "expectedTimeSecByType": {"MCQ_SINGLE": 45, "MCQ_MULTI": 60, "NUMERIC": 60},
        "active": True,
    },
    {
        "slug": "gate-cse",
        "sourceBranch": "gate/cse",
        "nameEn": "GATE Computer Science & IT",
        "nameHi": "गेट कंप्यूटर विज्ञान एवं सूचना प्रौद्योगिकी",
        "category": "COMPETITIVE",
        "sortOrder": 11,
        "defaultMarks": 1.0,
        "defaultNegativeMarks": 0.33,
        "expectedTimeSecByType": {"MCQ_SINGLE": 150, "MCQ_MULTI": 180, "NUMERIC": 180},
        "active": True,
    },
    {
        "slug": "gate-ec",
        "sourceBranch": "gate/ec",
        "nameEn": "GATE Electronics and Communication",
        "nameHi": "गेट इलेक्ट्रॉनिक्स एवं संचार अभियांत्रिकी",
        "category": "COMPETITIVE",
        "sortOrder": 12,
        "defaultMarks": 1.0,
        "defaultNegativeMarks": 0.33,
        "expectedTimeSecByType": {"MCQ_SINGLE": 150, "MCQ_MULTI": 180, "NUMERIC": 180},
        "active": True,
    },
    {
        "slug": "gate-da",
        "sourceBranch": "gate/da",
        "nameEn": "GATE Data Science and Artificial Intelligence",
        "nameHi": "गेट डेटा विज्ञान एवं कृत्रिम बुद्धिमत्ता",
        "category": "COMPETITIVE",
        "sortOrder": 13,
        "defaultMarks": 1.0,
        "defaultNegativeMarks": 0.33,
        "expectedTimeSecByType": {"MCQ_SINGLE": 150, "MCQ_MULTI": 180, "NUMERIC": 180},
        "active": True,
    },
    {
        "slug": "next-paper-1",
        "sourceBranch": "next/paper-1",
        "nameEn": "NExT Paper 1 (Clinical Medicine)",
        "nameHi": "नेक्स्ट पेपर 1 (नैदानिक चिकित्सा)",
        "category": "COMPETITIVE",
        "sortOrder": 14,
        "defaultMarks": 1.0,
        "defaultNegativeMarks": 0.25,
        "expectedTimeSecByType": {"MCQ_SINGLE": 75, "MCQ_MULTI": 90, "NUMERIC": 90},
        "active": True,
    },
]

EXAM_BY_SLUG = {e["slug"]: e for e in EXAMS}
SOURCE_BRANCH_TO_EXAM = {e["sourceBranch"]: e["slug"] for e in EXAMS}

# ---------------------------------------------------------------------------
# 2. Canonical Subjects (100% EN + HI; zero mixed-paper or ISRO-only subjects)
# ---------------------------------------------------------------------------

SUBJECTS: list[dict[str, Any]] = [
    # JEE / NEET / IAT
    {"slug": "physics", "nameEn": "Physics", "nameHi": "भौतिक विज्ञान"},
    {"slug": "chemistry", "nameEn": "Chemistry", "nameHi": "रसायन विज्ञान"},
    {"slug": "mathematics", "nameEn": "Mathematics", "nameHi": "गणित"},
    {"slug": "biology", "nameEn": "Biology", "nameHi": "जीव विज्ञान"},
    # SSC
    {"slug": "quantitative-aptitude", "nameEn": "Quantitative Aptitude", "nameHi": "मात्रात्मक अभिक्षमता"},
    {"slug": "reasoning", "nameEn": "General Intelligence & Reasoning", "nameHi": "सामान्य बुद्धिमत्ता एवं तर्कशक्ति"},
    {"slug": "general-awareness", "nameEn": "General Awareness", "nameHi": "सामान्य जागरूकता"},
    {"slug": "english", "nameEn": "English Comprehension", "nameHi": "अंग्रेज़ी बोधगम्यता"},
    # Shared GATE
    {"slug": "general-aptitude", "nameEn": "General Aptitude", "nameHi": "सामान्य अभिक्षमता"},
    {"slug": "engineering-mathematics", "nameEn": "Engineering Mathematics", "nameHi": "अभियांत्रिकी गणित"},
    # GATE CSE
    {"slug": "discrete-mathematics", "nameEn": "Discrete Mathematics", "nameHi": "विविक्त गणित"},
    {"slug": "digital-logic", "nameEn": "Digital Logic", "nameHi": "डिजिटल तर्क"},
    {"slug": "computer-organization", "nameEn": "Computer Organization & Architecture", "nameHi": "कंप्यूटर संगठन एवं वास्तुकला"},
    {"slug": "c-programming", "nameEn": "Programming in C", "nameHi": "सी प्रोग्रामिंग"},
    {"slug": "data-structures", "nameEn": "Data Structures", "nameHi": "डेटा संरचनाएँ"},
    {"slug": "algorithms", "nameEn": "Algorithms", "nameHi": "कलन विधियाँ"},
    {"slug": "theory-of-computation", "nameEn": "Theory of Computation", "nameHi": "संगणना का सिद्धांत"},
    {"slug": "compiler-design", "nameEn": "Compiler Design", "nameHi": "कंपाइलर अभिकल्पना"},
    {"slug": "operating-system", "nameEn": "Operating Systems", "nameHi": "प्रचालन तंत्र"},
    {"slug": "database-management-system", "nameEn": "Database Management Systems", "nameHi": "डेटाबेस प्रबंधन तंत्र"},
    {"slug": "computer-network", "nameEn": "Computer Networks", "nameHi": "कंप्यूटर नेटवर्क"},
    {"slug": "software-engg", "nameEn": "Software Engineering", "nameHi": "सॉफ्टवेयर अभियांत्रिकी"},
    # GATE EC
    {"slug": "network-theory", "nameEn": "Network Theory", "nameHi": "नेटवर्क सिद्धांत"},
    {"slug": "signals-and-systems", "nameEn": "Signals and Systems", "nameHi": "सिग्नल एवं सिस्टम"},
    {"slug": "electronic-devices", "nameEn": "Electronic Devices", "nameHi": "इलेक्ट्रॉनिक युक्तियाँ"},
    {"slug": "analog-circuits", "nameEn": "Analog Circuits", "nameHi": "एनालॉग परिपथ"},
    {"slug": "digital-circuits", "nameEn": "Digital Circuits", "nameHi": "डिजिटल परिपथ"},
    {"slug": "control-systems", "nameEn": "Control Systems", "nameHi": "नियंत्रण तंत्र"},
    {"slug": "communication-systems", "nameEn": "Communication Systems", "nameHi": "संचार तंत्र"},
    {"slug": "electromagnetics", "nameEn": "Electromagnetics", "nameHi": "विद्युतचुंबकत्व"},
    # GATE DA
    {"slug": "probability-statistics", "nameEn": "Probability and Statistics", "nameHi": "प्रायिकता एवं सांख्यिकी"},
    {"slug": "linear-algebra", "nameEn": "Linear Algebra", "nameHi": "रैखिक बीजगणित"},
    {"slug": "calculus-optimization", "nameEn": "Calculus and Optimization", "nameHi": "कलन एवं इष्टतमीकरण"},
    {
        "slug": "programming-data-structures-algorithms",
        "nameEn": "Programming, Data Structures and Algorithms",
        "nameHi": "प्रोग्रामिंग, डेटा संरचनाएँ एवं कलन विधियाँ",
    },
    {"slug": "database-management-warehousing", "nameEn": "Database Management and Warehousing", "nameHi": "डेटाबेस प्रबंधन एवं वेयरहाउसिंग"},
    {"slug": "machine-learning", "nameEn": "Machine Learning", "nameHi": "मशीन लर्निंग"},
    {"slug": "artificial-intelligence", "nameEn": "Artificial Intelligence", "nameHi": "कृत्रिम बुद्धिमत्ता"},
    # NExT Paper 1
    {"slug": "cardiovascular-system", "nameEn": "Cardiovascular System", "nameHi": "हृदय एवं संवहनी तंत्र"},
    {"slug": "central-nervous-system-neurology", "nameEn": "Central Nervous System & Neurology", "nameHi": "केंद्रीय तंत्रिका तंत्र एवं तंत्रिका विज्ञान"},
    {"slug": "clinical-approach-multi-system-medicine", "nameEn": "Multi-System Clinical Medicine", "nameHi": "बहु-तंत्र नैदानिक चिकित्सा"},
    {"slug": "clinical-immunology-rheumatology", "nameEn": "Clinical Immunology & Rheumatology", "nameHi": "नैदानिक प्रतिरक्षा विज्ञान एवं संधिवात विज्ञान"},
    {"slug": "dermatology-venereology", "nameEn": "Dermatology & Venereology", "nameHi": "त्वचा एवं रतिज रोग विज्ञान"},
    {"slug": "emergency-medicine-toxicology", "nameEn": "Emergency Medicine & Toxicology", "nameHi": "आपातकालीन चिकित्सा एवं विष विज्ञान"},
    {"slug": "endocrinology-metabolism", "nameEn": "Endocrinology & Metabolism", "nameHi": "अंतःस्रावी एवं चयापचय विज्ञान"},
    {"slug": "fluid-electrolyte-acid-base-disorders", "nameEn": "Fluid, Electrolyte & Acid-Base Disorders", "nameHi": "द्रव, विद्युत-अपघट्य एवं अम्ल-क्षार विकार"},
    {"slug": "gastrointestinal-hepatobiliary", "nameEn": "Gastrointestinal & Hepatobiliary System", "nameHi": "जठरांत्र एवं यकृत-पित्त तंत्र"},
    {"slug": "hematology-medical-oncology", "nameEn": "Hematology & Medical Oncology", "nameHi": "रुधिर विज्ञान एवं चिकित्सा अर्बुद विज्ञान"},
    {"slug": "infectious-diseases-tropical-medicine", "nameEn": "Infectious Diseases & Tropical Medicine", "nameHi": "संक्रामक रोग एवं उष्णकटिबंधीय चिकित्सा"},
    {"slug": "nephrology-renal-medicine", "nameEn": "Nephrology & Renal Medicine", "nameHi": "वृक्क रोग विज्ञान"},
    {"slug": "psychiatry-behavioral-health", "nameEn": "Psychiatry & Behavioral Health", "nameHi": "मनोचिकित्सा एवं व्यवहार स्वास्थ्य"},
    {"slug": "respiratory-system-pulmonology", "nameEn": "Respiratory System & Pulmonology", "nameHi": "श्वसन तंत्र एवं फुफ्फुस विज्ञान"},
]

SUBJECT_BY_SLUG = {s["slug"]: s for s in SUBJECTS}

# ---------------------------------------------------------------------------
# 3. Exam -> Subject Mapping (with official order & weightage metadata)
# ---------------------------------------------------------------------------

EXAM_SUBJECTS_SPEC: dict[str, list[tuple[str, float]]] = {
    "jee-main": [("physics", 33.3), ("chemistry", 33.3), ("mathematics", 33.4)],
    "jee-advanced": [("physics", 33.3), ("chemistry", 33.3), ("mathematics", 33.4)],
    "neet": [("physics", 25.0), ("chemistry", 25.0), ("biology", 50.0)],
    "iat": [("biology", 25.0), ("chemistry", 25.0), ("mathematics", 25.0), ("physics", 25.0)],
    "ssc-cgl": [("reasoning", 25.0), ("general-awareness", 25.0), ("quantitative-aptitude", 25.0), ("english", 25.0)],
    "ssc-chsl": [("english", 25.0), ("reasoning", 25.0), ("quantitative-aptitude", 25.0), ("general-awareness", 25.0)],
    "ssc-cpo": [("reasoning", 25.0), ("general-awareness", 25.0), ("quantitative-aptitude", 25.0), ("english", 25.0)],
    "ssc-gd": [("reasoning", 25.0), ("general-awareness", 25.0), ("quantitative-aptitude", 25.0), ("english", 25.0)],
    "ssc-mts": [("quantitative-aptitude", 22.2), ("reasoning", 22.2), ("general-awareness", 27.8), ("english", 27.8)],
    "ssc-steno": [("reasoning", 25.0), ("general-awareness", 25.0), ("english", 50.0)],
    "gate-cse": [
        ("general-aptitude", 15.0),
        ("engineering-mathematics", 7.0),
        ("discrete-mathematics", 8.0),
        ("digital-logic", 6.0),
        ("computer-organization", 8.0),
        ("c-programming", 6.0),
        ("data-structures", 7.0),
        ("algorithms", 8.0),
        ("theory-of-computation", 7.0),
        ("compiler-design", 5.0),
        ("operating-system", 8.0),
        ("database-management-system", 7.0),
        ("computer-network", 7.0),
        ("software-engg", 1.0),
    ],
    "gate-ec": [
        ("general-aptitude", 15.0),
        ("engineering-mathematics", 13.0),
        ("network-theory", 10.0),
        ("signals-and-systems", 10.0),
        ("electronic-devices", 9.0),
        ("analog-circuits", 9.0),
        ("digital-circuits", 9.0),
        ("control-systems", 9.0),
        ("communication-systems", 8.0),
        ("electromagnetics", 8.0),
    ],
    "gate-da": [
        ("general-aptitude", 15.0),
        ("probability-statistics", 16.0),
        ("linear-algebra", 12.0),
        ("calculus-optimization", 10.0),
        ("programming-data-structures-algorithms", 15.0),
        ("database-management-warehousing", 10.0),
        ("machine-learning", 13.0),
        ("artificial-intelligence", 9.0),
    ],
    "next-paper-1": [
        ("cardiovascular-system", 10.0),
        ("respiratory-system-pulmonology", 8.0),
        ("central-nervous-system-neurology", 8.0),
        ("gastrointestinal-hepatobiliary", 9.0),
        ("nephrology-renal-medicine", 6.0),
        ("endocrinology-metabolism", 7.0),
        ("hematology-medical-oncology", 10.0),
        ("infectious-diseases-tropical-medicine", 8.0),
        ("clinical-immunology-rheumatology", 10.0),
        ("fluid-electrolyte-acid-base-disorders", 8.0),
        ("emergency-medicine-toxicology", 5.0),
        ("dermatology-venereology", 4.0),
        ("psychiatry-behavioral-health", 4.0),
        ("clinical-approach-multi-system-medicine", 3.0),
    ],
}

# ---------------------------------------------------------------------------
# 4. Canonical Chapters per Subject (100% EN + HI)
#    Tuple format: (slug, nameEn, nameHi) or (slug, nameEn, nameHi, branchTag)
# ---------------------------------------------------------------------------

RAW_CHAPTERS: dict[str, list[tuple[str, str, str] | tuple[str, str, str, str]]] = {
    "physics": [
        ("units-and-dimensions", "Units and Dimensions", "मात्रक एवं विमाएँ"),
        ("mathematics-in-physics", "Basic Mathematics & Vectors in Physics", "भौतिकी में आधारभूत गणित एवं सदिश"),
        ("vector-algebra", "Vector Algebra", "सदिश बीजगणित"),
        ("motion-in-one-dimension", "Motion in One Dimension", "एकविमीय गति"),
        ("motion-in-two-dimensions", "Motion in Two Dimensions", "द्विविमीय गति"),
        ("laws-of-motion", "Laws of Motion", "गति के नियम"),
        ("work-power-energy", "Work, Power and Energy", "कार्य, शक्ति एवं ऊर्जा"),
        ("center-of-mass-momentum-and-collision", "Centre of Mass, Momentum and Collision", "द्रव्यमान केंद्र, संवेग एवं संघट्ट"),
        ("rotational-motion", "Rotational Motion", "घूर्णन गति"),
        ("gravitation", "Gravitation", "गुरुत्वाकर्षण"),
        ("mechanical-properties-of-solids", "Mechanical Properties of Solids", "ठोसों के यांत्रिक गुण"),
        ("mechanical-properties-of-fluids", "Mechanical Properties of Fluids", "तरलों के यांत्रिक गुण"),
        ("thermal-properties-of-matter", "Thermal Properties of Matter", "द्रव्य के तापीय गुण"),
        ("kinetic-theory-of-gases", "Kinetic Theory of Gases", "गैसों का अणुगति सिद्धांत"),
        ("thermodynamics", "Thermodynamics", "ऊष्मागतिकी"),
        ("oscillations", "Oscillations", "दोलन"),
        ("waves-and-sound", "Waves and Sound", "तरंगें एवं ध्वनि"),
        ("electrostatics", "Electrostatics", "स्थिरवैद्युतिकी"),
        ("capacitance", "Capacitance", "धारिता एवं संधारित्र"),
        ("current-electricity", "Current Electricity", "विद्युत धारा"),
        ("magnetic-effects-of-current", "Magnetic Effects of Current", "विद्युत धारा के चुंबकीय प्रभाव"),
        ("magnetic-properties-of-matter", "Magnetism and Matter", "चुंबकत्व एवं द्रव्य"),
        ("electromagnetic-induction", "Electromagnetic Induction", "विद्युतचुंबकीय प्रेरण"),
        ("alternating-current", "Alternating Current", "प्रत्यावर्ती धारा"),
        ("electromagnetic-waves", "Electromagnetic Waves", "विद्युतचुंबकीय तरंगें"),
        ("ray-optics", "Ray Optics", "किरण प्रकाशिकी"),
        ("wave-optics", "Wave Optics", "तरंग प्रकाशिकी"),
        ("dual-nature-of-matter", "Dual Nature of Radiation and Matter", "विकिरण तथा द्रव्य की द्वैत प्रकृति"),
        ("atomic-physics", "Atomic Physics", "परमाणु भौतिकी"),
        ("nuclear-physics", "Nuclear Physics", "नाभिकीय भौतिकी"),
        ("semiconductors", "Semiconductor Electronics", "अर्धचालक इलेक्ट्रॉनिकी"),
        ("experimental-physics", "Experimental Physics", "प्रायोगिक भौतिकी"),
    ],
    "chemistry": [
        ("some-basic-concepts-of-chemistry", "Some Basic Concepts of Chemistry", "रसायन विज्ञान की कुछ मूल अवधारणाएँ"),
        ("structure-of-atom", "Structure of Atom", "परमाणु की संरचना"),
        ("classification-of-elements-and-periodicity", "Classification of Elements and Periodicity", "तत्वों का वर्गीकरण एवं गुणधर्मों में आवर्तिता"),
        ("chemical-bonding-and-molecular-structure", "Chemical Bonding and Molecular Structure", "रासायनिक आबंधन एवं आण्विक संरचना"),
        ("states-of-matter", "States of Matter", "द्रव्य की अवस्थाएँ"),
        ("thermodynamics-c", "Chemical Thermodynamics", "रासायनिक ऊष्मागतिकी"),
        ("thermodynamics", "Thermodynamics (IAT)", "ऊष्मागतिकी"),
        ("chemical-equilibrium", "Chemical Equilibrium", "रासायनिक साम्य"),
        ("ionic-equilibrium", "Ionic Equilibrium", "आयनिक साम्य"),
        ("equilibrium", "Equilibrium (Combined)", "साम्यावस्था"),
        ("redox-reactions", "Redox Reactions", "रेडॉक्स अभिक्रियाएँ"),
        ("hydrogen", "Hydrogen", "हाइड्रोजन"),
        ("s-block-elements", "The s-Block Elements", "s-ब्लॉक तत्व"),
        ("s-block-elements-hydrogen", "s-Block Elements and Hydrogen", "s-ब्लॉक तत्व एवं हाइड्रोजन"),
        ("p-block-elements-group-13-14", "p-Block Elements (Groups 13 & 14)", "p-ब्लॉक तत्व (समूह 13 एवं 14)"),
        ("p-block-elements-group-15-16-17-18", "p-Block Elements (Groups 15–18)", "p-ब्लॉक तत्व (समूह 15–18)"),
        ("p-block-elements", "p-Block Elements (Combined)", "p-ब्लॉक तत्व"),
        ("d-and-f-block-elements", "d- and f-Block Elements", "d- एवं f-ब्लॉक तत्व"),
        ("coordination-compounds", "Coordination Compounds", "उपसहसंयोजन यौगिक"),
        ("isolation-of-elements", "General Principles of Metallurgy", "धातुकर्म एवं तत्वों के निष्कर्षण के सिद्धांत"),
        ("general-principles-of-metallurgy", "Metallurgy (IAT)", "धातुकर्म के सामान्य सिद्धांत"),
        ("solid-state", "The Solid State", "ठोस अवस्था"),
        ("solutions", "Solutions", "विलयन"),
        ("electrochemistry", "Electrochemistry", "वैद्युत रसायन"),
        ("chemical-kinetics", "Chemical Kinetics", "रासायनिक बलगतिकी"),
        ("surface-chemistry", "Surface Chemistry", "पृष्ठ रसायन"),
        ("general-organic-chemistry", "General Organic Chemistry", "सामान्य कार्बनिक रसायन"),
        ("hydrocarbons", "Hydrocarbons", "हाइड्रोकार्बन"),
        ("haloalkanes-and-haloarenes", "Haloalkanes and Haloarenes", "हैलोऐल्केन तथा हैलोऐरीन"),
        ("alcohols-phenols-and-ethers", "Alcohols, Phenols and Ethers", "ऐल्कोहॉल, फ़ीनॉल एवं ईथर"),
        ("aldehydes-and-ketones", "Aldehydes and Ketones", "ऐल्डिहाइड एवं कीटोन"),
        ("carboxylic-acid-derivatives", "Carboxylic Acids and Derivatives", "कार्बोक्सिलिक अम्ल एवं व्युत्पन्न"),
        ("aldehydes-ketones-and-carboxylic-acids", "Aldehydes, Ketones and Carboxylic Acids", "ऐल्डिहाइड, कीटोन एवं कार्बोक्सिलिक अम्ल"),
        ("amines", "Amines", "ऐमीन"),
        ("biomolecules", "Biomolecules", "जैव अणु"),
        ("polymers", "Polymers", "बहुलक"),
        ("biomolecules-and-polymers", "Biomolecules and Polymers", "जैव अणु एवं बहुलक"),
        ("chemistry-in-everyday-life", "Chemistry in Everyday Life", "दैनिक जीवन में रसायन"),
        ("practical-chemistry", "Practical Chemistry", "प्रायोगिक रसायन"),
    ],
    "mathematics": [
        ("basic-of-mathematics", "Fundamentals of Mathematics", "गणित के मूल सिद्धांत"),
        ("sets-and-relations", "Sets and Relations", "समुच्चय एवं संबंध"),
        ("functions", "Functions", "फलन"),
        ("quadratic-equation", "Quadratic Equations", "द्विघात समीकरण"),
        ("complex-number", "Complex Numbers", "सम्मिश्र संख्याएँ"),
        ("sequences-and-series", "Sequences and Series", "अनुक्रम तथा श्रेणी"),
        ("permutation-combination", "Permutations and Combinations", "क्रमचय और संचय"),
        ("binomial-theorem", "Binomial Theorem", "द्विपद प्रमेय"),
        ("matrices", "Matrices", "आव्यूह"),
        ("determinants", "Determinants", "सारणिक"),
        ("probability", "Probability", "प्रायिकता"),
        ("statistics", "Statistics", "सांख्यिकी"),
        ("trigonometric-ratios-identities", "Trigonometric Ratios and Identities", "त्रिकोणमितीय अनुपात एवं सर्वसमिकाएँ"),
        ("trigonometric-equations", "Trigonometric Equations", "त्रिकोणमितीय समीकरण"),
        ("inverse-trigonometric-functions", "Inverse Trigonometric Functions", "प्रतिलोम त्रिकोणमितीय फलन"),
        ("straight-lines", "Straight Lines", "सरल रेखाएँ"),
        ("circle", "Circles", "वृत्त"),
        ("parabola", "Parabola", "परवलय"),
        ("ellipse", "Ellipse", "दीर्घवृत्त"),
        ("hyperbola", "Hyperbola", "अतिपरवलय"),
        ("limits", "Limits", "सीमाएँ"),
        ("continuity-and-differentiability", "Continuity and Differentiability", "सांतत्य तथा अवकलनीयता"),
        ("differentiation", "Methods of Differentiation", "अवकलन की विधियाँ"),
        ("application-of-derivatives", "Applications of Derivatives", "अवकलज के अनुप्रयोग"),
        ("indefinite-integration", "Indefinite Integration", "अनिश्चित समाकलन"),
        ("definite-integration", "Definite Integration", "निश्चित समाकलन"),
        ("area-under-curves", "Area Under Curves", "वक्रों के अंतर्गत क्षेत्रफल"),
        ("differential-equations", "Differential Equations", "अवकल समीकरण"),
        ("trigonometry-and-calculus", "Trigonometry and Calculus", "त्रिकोणमिति एवं कलन"),
        ("vector-algebra", "Vector Algebra", "सदिश बीजगणित"),
        ("three-dimensional-geometry", "Three-Dimensional Geometry", "त्रिविमीय ज्यामिति"),
    ],
    "biology": [
        # Shared & merged Botany/Zoology/IAT canonical chapters
        ("the-living-world", "The Living World", "जीव जगत", "botany"),
        ("biological-classification", "Biological Classification", "जीव जगत का वर्गीकरण", "botany"),
        ("diversity-in-the-living-world", "Diversity in the Living World", "जीव जगत में विविधता", "biology"),
        ("plant-kingdom", "Plant Kingdom", "पादप जगत", "botany"),
        ("animal-kingdom", "Animal Kingdom", "प्राणी जगत", "zoology"),
        ("morphology-of-flowering-plants", "Morphology of Flowering Plants", "पुष्पी पादपों की आकारिकी", "botany"),
        ("anatomy-of-flowering-plants", "Anatomy of Flowering Plants", "पुष्पी पादपों का शारीर", "botany"),
        ("structural-organisation-in-animals", "Structural Organisation in Animals", "प्राणियों में संरचनात्मक संगठन", "zoology"),
        ("cell-the-unit-of-life", "Cell: The Unit of Life", "कोशिका: जीवन की इकाई", "botany"),
        ("biomolecules", "Biomolecules", "जैव अणु", "biology"),
        ("cell-cycle-and-cell-division", "Cell Cycle and Cell Division", "कोशिका चक्र और कोशिका विभाजन", "botany"),
        ("transport-in-plants-and-mineral-nutrition", "Transport in Plants & Mineral Nutrition", "पादपों में परिवहन एवं खनिज पोषण", "botany"),
        ("photosynthesis-in-higher-plants", "Photosynthesis in Higher Plants", "उच्च पादपों में प्रकाश संश्लेषण", "botany"),
        ("respiration-in-plants", "Respiration in Plants", "पादप में श्वसन", "botany"),
        ("plant-growth-and-development", "Plant Growth and Development", "पादप वृद्धि एवं परिवर्धन", "botany"),
        ("breathing-and-exchange-of-gases", "Breathing and Exchange of Gases", "श्वसन और गैसों का विनिमय", "zoology"),
        ("body-fluids-and-circulation", "Body Fluids and Circulation", "शरीर द्रव तथा परिसंचरण", "zoology"),
        ("excretory-products-and-their-elimination", "Excretory Products and their Elimination", "उत्सर्जी उत्पाद एवं उनका निष्कासन", "zoology"),
        ("human-respiration-digestion-excretion", "Human Digestion, Respiration & Excretion", "मानव पाचन, श्वसन एवं उत्सर्जन", "zoology"),
        ("locomotion-and-movement", "Locomotion and Movement", "गमन एवं संचलन", "zoology"),
        ("neural-control-and-coordination", "Neural Control and Coordination", "तंत्रिकीय नियंत्रण एवं समन्वय", "zoology"),
        ("locomotion-and-neural-control", "Locomotion and Neural Control", "गमन एवं तंत्रिकीय नियंत्रण", "zoology"),
        ("chemical-coordination-and-integration", "Chemical Coordination and Integration", "रासायनिक समन्वय तथा एकीकरण", "zoology"),
        ("sexual-reproduction-in-flowering-plants", "Sexual Reproduction in Flowering Plants", "पुष्पी पादपों में लैंगिक जनन", "botany"),
        ("human-reproduction", "Human Reproduction", "मानव जनन", "zoology"),
        ("reproductive-health", "Reproductive Health", "जनन स्वास्थ्य", "zoology"),
        ("human-reproduction-reproductive-health", "Human Reproduction & Reproductive Health", "मानव जनन एवं जनन स्वास्थ्य", "zoology"),
        ("principles-of-inheritance-and-variation", "Principles of Inheritance and Variation", "वंशागति तथा विविधता के सिद्धांत", "biology"),
        ("molecular-basis-of-inheritance", "Molecular Basis of Inheritance", "वंशागति के आणविक आधार", "biology"),
        ("evolution", "Evolution", "विकास", "biology"),
        ("human-health-and-diseases", "Human Health and Diseases", "मानव स्वास्थ्य तथा रोग", "zoology"),
        ("microbes-in-human-welfare", "Microbes in Human Welfare", "मानव कल्याण में सूक्ष्मजीव", "zoology"),
        ("biotechnology-principles-and-processes", "Biotechnology: Principles and Processes", "जैव प्रौद्योगिकी: सिद्धांत व प्रक्रम", "biology"),
        ("biotechnology-and-its-applications", "Biotechnology and Its Applications", "जैव प्रौद्योगिकी एवं उसके उपयोग", "biology"),
        ("organisms-and-populations", "Organisms and Populations", "जीव और समष्टियाँ", "biology"),
        ("ecosystem", "Ecosystem", "पारितंत्र", "botany"),
        ("biodiversity-and-conservation", "Biodiversity and Conservation", "जैव विविधता एवं संरक्षण", "biology"),
    ],
    "quantitative-aptitude": [
        ("number-system", "Number System", "संख्या पद्धति"),
        ("simplification", "Simplification & Surds", "सरलीकरण एवं करणी"),
        ("percentage", "Percentage", "प्रतिशतता"),
        ("ratio-proportion", "Ratio and Proportion", "अनुपात एवं समानुपात"),
        ("average", "Average", "औसत"),
        ("mixture-alligation", "Mixture and Alligation", "मिश्रण एवं पृथ्थीकरण"),
        ("partnership", "Partnership", "साझेदारी"),
        ("profit-loss", "Profit, Loss and Discount", "लाभ, हानि एवं बट्टा"),
        ("simple-compound-interest", "Simple and Compound Interest", "साधारण एवं चक्रवृद्धि ब्याज"),
        ("time-work", "Time and Work", "समय एवं कार्य"),
        ("pipes-cisterns", "Pipes and Cisterns", "नल एवं टंकी"),
        ("time-speed-distance", "Time, Speed and Distance", "समय, चाल एवं दूरी"),
        ("boats-streams", "Boats and Streams", "नाव एवं धारा"),
        ("algebra", "Algebra", "बीजगणित"),
        ("geometry", "Geometry", "ज्यामिति"),
        ("coordinate-geometry", "Coordinate Geometry", "निर्देशांक ज्यामिति"),
        ("mensuration", "Mensuration", "क्षेत्रमिति"),
        ("trigonometry", "Trigonometry", "त्रिकोणमिति"),
        ("height-distance", "Height and Distance", "ऊँचाई एवं दूरी"),
        ("data-interpretation", "Data Interpretation", "आँकड़ा निर्वचन"),
        ("unclassified-review", "Unclassified Quantitative Aptitude (Review)", "अवर्गीकृत मात्रात्मक अभिक्षमता (समीक्षा हेतु)"),
    ],
    "reasoning": [
        ("analogy", "Analogy", "सादृश्यता"),
        ("odd-one-out", "Classification / Odd One Out", "वर्गीकरण / विषम चुनना"),
        ("series", "Number & Alphabet Series", "संख्या एवं अक्षर श्रृंखला"),
        ("coding-decoding", "Coding and Decoding", "कूटलेखन एवं कूटवाचन"),
        ("blood-relations", "Blood Relations", "रक्त संबंध"),
        ("direction-sense", "Direction Sense", "दिशा ज्ञान"),
        ("order-ranking", "Order and Ranking", "क्रम एवं रैंकिंग"),
        ("seating-arrangement", "Seating Arrangement", "बैठक व्यवस्था"),
        ("syllogism", "Syllogism", "न्याय निगमन"),
        ("statement-assumption", "Statements, Conclusions & Assumptions", "कथन, निष्कर्ष एवं पूर्वधारणाएँ"),
        ("venn-diagram", "Venn Diagrams", "वेन आरेख"),
        ("mathematical-operations", "Mathematical Operations", "गणितीय संक्रियाएँ"),
        ("arithmetic-reasoning", "Arithmetical Reasoning", "अंकगणितीय तर्कशक्ति"),
        ("calendar-clock", "Calendar and Clock", "कैलेंडर एवं घड़ी"),
        ("dice-cubes", "Dice and Cubes", "पासा एवं घन"),
        ("counting-figures", "Counting of Figures", "आकृतियों की गणना"),
        ("figure-completion", "Figure Completion & Series", "आकृति पूर्ण करना एवं श्रृंखला"),
        ("mirror-water-image", "Mirror and Water Images", "दर्पण एवं जल प्रतिबिंब"),
        ("word-formation", "Word Formation & Dictionary Order", "शब्द निर्माण एवं शब्दकोश क्रम"),
        ("address-data-matching", "Address & Data Matching", "पता एवं आँकड़ा मिलान"),
        ("unclassified-review", "Unclassified Reasoning (Review)", "अवर्गीकृत तर्कशक्ति (समीक्षा हेतु)"),
    ],
    "general-awareness": [
        ("history", "History", "इतिहास"),
        ("geography", "Geography", "भूगोल"),
        ("polity-constitution", "Indian Polity and Constitution", "भारतीय राजव्यवस्था एवं संविधान"),
        ("economics", "Economics", "अर्थशास्त्र"),
        ("physics", "General Science: Physics", "सामान्य विज्ञान: भौतिकी"),
        ("chemistry", "General Science: Chemistry", "सामान्य विज्ञान: रसायन विज्ञान"),
        ("biology", "General Science: Biology", "सामान्य विज्ञान: जीव विज्ञान"),
        ("science-technology", "Science and Technology", "विज्ञान एवं प्रौद्योगिकी"),
        ("art-culture", "Art and Culture", "कला एवं संस्कृति"),
        ("awards-honours", "Awards and Honours", "पुरस्कार एवं सम्मान"),
        ("books-authors", "Books and Authors", "पुस्तकें एवं लेखक"),
        ("sports", "Sports", "खेलकूद"),
        ("schemes-government", "Government Schemes & Policies", "सरकारी योजनाएँ एवं नीतियाँ"),
        ("international-organisations", "International Organisations", "अंतरराष्ट्रीय संगठन"),
        ("current-affairs", "Current Affairs", "समसामयिकी"),
        ("static-gk", "Static General Knowledge", "स्थिर सामान्य ज्ञान"),
        ("unclassified-review", "Unclassified General Awareness (Review)", "अवर्गीकृत सामान्य जागरूकता (समीक्षा हेतु)"),
    ],
    "english": [
        ("synonyms", "Synonyms", "पर्यायवाची शब्द"),
        ("antonyms", "Antonyms", "विलोम शब्द"),
        ("one-word-substitution", "One-Word Substitution", "अनेक शब्दों के लिए एक शब्द"),
        ("idioms-phrases", "Idioms and Phrases", "मुहावरे एवं लोकोक्तियाँ"),
        ("spelling", "Spelling Correction", "वर्तनी शुद्धि"),
        ("homonyms-confusables", "Homonyms and Confusable Words", "समोच्चारित एवं भ्रामक शब्द"),
        ("error-spotting", "Spotting Errors", "त्रुटि पहचान"),
        ("sentence-improvement", "Sentence Improvement", "वाक्य सुधार"),
        ("fill-in-the-blanks", "Fill in the Blanks", "रिक्त स्थान पूर्ति"),
        ("voice", "Active and Passive Voice", "कर्तृवाच्य एवं कर्मवाच्य"),
        ("narration", "Direct and Indirect Narration", "प्रत्यक्ष एवं अप्रत्यक्ष कथन"),
        ("para-jumbles", "Para Jumbles / Sentence Rearrangement", "वाक्य पुनर्व्यवस्थापन"),
        ("cloze-test", "Cloze Test", "क्लोज़ टेस्ट"),
        ("reading-comprehension", "Reading Comprehension", "अपठित गद्यांश"),
        ("unclassified-review", "Unclassified English (Review)", "अवर्गीकृत अंग्रेज़ी (समीक्षा हेतु)"),
    ],
    "general-aptitude": [
        ("verbal-aptitude", "Verbal Aptitude", "शाब्दिक अभिक्षमता"),
        ("quantitative-aptitude", "Quantitative Aptitude", "मात्रात्मक अभिक्षमता"),
        ("analytical-aptitude", "Analytical Aptitude", "विश्लेषणात्मक अभिक्षमता"),
        ("spatial-aptitude", "Spatial Aptitude", "स्थानिक अभिक्षमता"),
        ("unclassified-review", "Unclassified General Aptitude (Review)", "अवर्गीकृत सामान्य अभिक्षमता (समीक्षा हेतु)"),
    ],
    "engineering-mathematics": [
        ("linear-algebra", "Linear Algebra", "रैखिक बीजगणित"),
        ("calculus", "Calculus", "कलन"),
        ("differential-equations", "Differential Equations", "अवकल समीकरण"),
        ("vector-calculus", "Vector Calculus", "सदिश कलन"),
        ("complex-variables", "Complex Variables", "सम्मिश्र चर"),
        ("probability-and-statistics", "Probability and Statistics", "प्रायिकता एवं सांख्यिकी"),
        ("numerical-method", "Numerical Methods", "संख्यात्मक विधियाँ"),
        ("transform-methods", "Laplace & Fourier Transforms", "लाप्लास एवं फूरियर रूपांतरण"),
        ("unclassified-review", "Unclassified Engineering Mathematics (Review)", "अवर्गीकृत अभियांत्रिकी गणित (समीक्षा हेतु)"),
    ],
    "discrete-mathematics": [
        ("propositional-logic", "Propositional & First-Order Logic", "साध्य एवं प्रथम-क्रम तर्क"),
        ("set-theory", "Set Theory", "समुच्चय सिद्धांत"),
        ("relation", "Relations", "संबंध"),
        ("functions", "Functions", "फलन"),
        ("group-theory", "Group Theory & Algebraic Structures", "समूह सिद्धांत एवं बीजीय संरचनाएँ"),
        ("lattice", "Lattices & Partial Orders", "जालक एवं आंशिक क्रम"),
        ("combination", "Combinatorics", "संचयिकी"),
        ("recurrence", "Recurrence Relations & Generating Functions", "पुनरावृत्ति संबंध"),
        ("graph-theory", "Graph Theory", "ग्राफ सिद्धांत"),
        ("planar-graph", "Planar Graphs & Graph Colouring", "समतल ग्राफ"),
        ("probability-theory", "Discrete Probability", "विविक्त प्रायिकता"),
        ("unclassified-review", "Unclassified Discrete Mathematics (Review)", "अवर्गीकृत विविक्त गणित (समीक्षा हेतु)"),
    ],
    "digital-logic": [
        ("number-system", "Number Systems & Codes", "संख्या प्रणाली एवं कोड"),
        ("boolean-algebra", "Boolean Algebra & Minimization", "बूलियन बीजगणित एवं न्यूनीकरण"),
        ("combinational-circuit", "Combinational Circuits", "संयोजन परिपथ"),
        ("sequential-circuit", "Sequential Circuits", "अनुक्रमिक परिपथ"),
        ("unclassified-review", "Unclassified Digital Logic (Review)", "अवर्गीकृत डिजिटल तर्क (समीक्षा हेतु)"),
    ],
    "computer-organization": [
        ("machine-instruction", "Machine Instructions & ISA", "मशीन निर्देश एवं वास्तुकला"),
        ("addressing-modes", "Addressing Modes", "एड्रेसिंग मोड"),
        ("alu-data-path-and-control-unit", "ALU, Data Path and Control Unit", "एएलयू, डेटा पथ एवं नियंत्रण इकाई"),
        ("pipeline-processor", "Instruction Pipelining", "निर्देश पाइपलाइनिंग"),
        ("cache-memory", "Cache Memory & Memory Hierarchy", "कैश मेमोरी एवं पदानुक्रम"),
        ("memory-chip-design", "Main Memory & Chip Interfacing", "मुख्य मेमोरी एवं चिप अभिकल्पना"),
        ("io-interface", "I/O Interface & DMA", "इनपुट/आउटपुट अंतरापृष्ठ एवं डीएमए"),
        ("interrupt", "Interrupts", "व्यवधान (इंटरप्ट)"),
        ("secondary-storage", "Secondary Storage & Disk Organization", "द्वितीयक भंडारण"),
        ("unclassified-review", "Unclassified Computer Organization (Review)", "अवर्गीकृत कंप्यूटर संगठन (समीक्षा हेतु)"),
    ],
    "c-programming": [
        ("arithmetic-operation", "Operators, Expressions & Data Types", "ऑपरेटर एवं डेटा प्रकार"),
        ("conditional-statement", "Conditional Statements", "सशर्त कथन"),
        ("loops", "Loops & Control Flow", "लूप एवं नियंत्रण प्रवाह"),
        ("function", "Functions & Recursion", "फलन एवं पुनरावर्तन"),
        ("and-pointer", "Arrays, Pointers & Strings", "ऐरे, पॉइंटर एवं स्ट्रिंग"),
        ("unclassified-review", "Unclassified C Programming (Review)", "अवर्गीकृत सी प्रोग्रामिंग (समीक्षा हेतु)"),
    ],
    "data-structures": [
        ("arrays-and-searching", "Arrays and Searching", "ऐरे एवं खोज"),
        ("stack", "Stacks", "स्टैक"),
        ("queue", "Queues", "क्यू"),
        ("link-list", "Linked Lists", "लिंक्ड लिस्ट"),
        ("binary-tree", "Binary Trees", "बाइनरी ट्री"),
        ("binary-search-tree", "Binary Search Trees", "बाइनरी सर्च ट्री"),
        ("avl-tree", "AVL Trees", "एवीएल ट्री"),
        ("b-tree", "B-Trees and B+ Trees", "बी-ट्री एवं बी+ ट्री"),
        ("n-ary-tree", "N-ary Trees", "एन-एरी ट्री"),
        ("heap-tree", "Heaps & Priority Queues", "हीप एवं प्राथमिकता क्यू"),
        ("hashing", "Hashing", "हैशिंग"),
        ("unclassified-review", "Unclassified Data Structures (Review)", "अवर्गीकृत डेटा संरचनाएँ (समीक्षा हेतु)"),
    ],
    "algorithms": [
        ("asymptotic-notation", "Asymptotic Analysis", "एसिम्प्टोटिक विश्लेषण"),
        ("recurrence-relation", "Recurrence Relations", "पुनरावृत्ति संबंध"),
        ("sorting", "Sorting Algorithms", "सॉर्टिंग कलन विधियाँ"),
        ("divide-and-conquer", "Divide and Conquer", "विभाजन एवं विजय"),
        ("greedy-technique", "Greedy Algorithms", "लोभी कलन विधियाँ"),
        ("dynamic-programming", "Dynamic Programming", "गतिक प्रोग्रामन"),
        ("graph-traversal", "Graph Traversal (BFS/DFS)", "ग्राफ ट्रैवर्सल"),
        ("minimum-spanning-tree", "Minimum Spanning Trees", "न्यूनतम जनक वृक्ष"),
        ("shortest-path", "Shortest Path Algorithms", "लघुत्तम पथ कलन विधियाँ"),
        ("unclassified-review", "Unclassified Algorithms (Review)", "अवर्गीकृत कलन विधियाँ (समीक्षा हेतु)"),
    ],
    "theory-of-computation": [
        ("finite-automata", "Finite Automata", "परिमित स्वचल"),
        ("regular-expression", "Regular Expressions", "नियमित व्यंजक"),
        ("regular-grammar", "Regular Grammars", "नियमित व्याकरण"),
        ("regular-language", "Regular Languages & Pumping Lemma", "नियमित भाषाएँ"),
        ("context-free-grammar", "Context-Free Grammars", "प्रसंग-मुक्त व्याकरण"),
        ("context-free-language", "Context-Free Languages", "प्रसंग-मुक्त भाषाएँ"),
        ("push-down-automata", "Pushdown Automata", "पुशडाउन स्वचल"),
        ("turing-machine", "Turing Machines", "ट्यूरिंग मशीन"),
        ("recursive-language", "Recursive & Recursively Enumerable Languages", "पुनरावर्ती भाषाएँ"),
        ("undecidability", "Undecidability & Reducibility", "अनिर्णयता"),
        ("unclassified-review", "Unclassified Theory of Computation (Review)", "अवर्गीकृत संगणना का सिद्धांत (समीक्षा हेतु)"),
    ],
    "compiler-design": [
        ("lexical-analysis", "Lexical Analysis", "शाब्दिक विश्लेषण"),
        ("parsing", "Syntax Analysis & Parsing", "वाक्य-विन्यास विश्लेषण एवं पार्सिंग"),
        ("syntax-directed-translation", "Syntax-Directed Translation", "वाक्य-निर्देशित अनुवाद"),
        ("intermediate-code-generation", "Intermediate Code Generation", "मध्यवर्ती कोड जनन"),
        ("runtime-environment", "Runtime Environments", "रनटाइम वातावरण"),
        ("matching", "Code Optimization & Data Flow", "कोड इष्टतमीकरण"),
        ("unclassified-review", "Unclassified Compiler Design (Review)", "अवर्गीकृत कंपाइलर अभिकल्पना (समीक्षा हेतु)"),
    ],
    "operating-system": [
        ("process", "Processes & Process Control", "प्रक्रियाएँ एवं नियंत्रण"),
        ("thread", "Threads & Concurrency", "थ्रेड एवं समवर्तीता"),
        ("system-call", "System Calls & OS Structure", "सिस्टम कॉल"),
        ("cpu-scheduling", "CPU Scheduling", "सीपीयू अनुसूचन"),
        ("process-synchronization", "Process Synchronization", "प्रक्रिया तुल्यकालन"),
        ("deadlock", "Deadlocks", "गतिरोध (डेडलॉक)"),
        ("memory-management", "Memory Management & Virtual Memory", "मेमोरी प्रबंधन एवं आभासी मेमोरी"),
        ("file-systems", "File Systems", "फ़ाइल तंत्र"),
        ("disk-scheduling", "Disk Scheduling", "डिस्क अनुसूचन"),
        ("secondary-storage", "Secondary Storage Management", "द्वितीयक भंडारण प्रबंधन"),
        ("io-interface", "I/O Subsystem", "इनपुट/आउटपुट उपतंत्र"),
        ("unclassified-review", "Unclassified Operating Systems (Review)", "अवर्गीकृत प्रचालन तंत्र (समीक्षा हेतु)"),
    ],
    "database-management-system": [
        ("er-model", "ER Model", "ईआर मॉडल"),
        ("relational-schema", "Relational Model & Schema Design", "संबंधपरक मॉडल एवं स्कीमा"),
        ("integrity-constraints", "Integrity Constraints & Keys", "अखंडता अवरोध एवं कुंजियाँ"),
        ("normal-form", "Normalization & Functional Dependencies", "सामान्यीकरण एवं प्रकार्यात्मक निर्भरता"),
        ("relational-algebra", "Relational Algebra", "संबंधपरक बीजगणित"),
        ("tuple-calculus", "Tuple & Domain Relational Calculus", "टपल संबंधपरक कलन"),
        ("sql", "SQL Queries", "एसक्यूएल क्वेरी"),
        ("transactions", "Transactions & Concurrency Control", "लेनदेन एवं समवर्ती नियंत्रण"),
        ("file-system", "File Organization & Indexing", "फ़ाइल संगठन एवं अनुक्रमण"),
        ("unclassified-review", "Unclassified DBMS (Review)", "अवर्गीकृत डेटाबेस प्रबंधन तंत्र (समीक्षा हेतु)"),
    ],
    "computer-network": [
        ("osi-layer", "OSI & TCP/IP Reference Models", "ओएसआई एवं टीसीपी/आईपी मॉडल"),
        ("physical-layer", "Physical Layer & Transmission", "भौतिक परत एवं संचरण"),
        ("data-link-layer", "Data Link Layer & Framing/MAC", "डेटा लिंक परत"),
        ("network-layer-protocol", "Network Layer & IP Routing", "नेटवर्क परत एवं रूटिंग"),
        ("transport-layer-protocol", "Transport Layer (TCP/UDP)", "परिवहन परत (टीसीपी/यूडीपी)"),
        ("application-layer-protocols", "Application Layer Protocols & Web", "अनुप्रयोग परत प्रोटोकॉल एवं वेब"),
        ("network-security", "Network Security & Cryptography", "नेटवर्क सुरक्षा एवं कूटलेखन"),
        ("unclassified-review", "Unclassified Computer Networks (Review)", "अवर्गीकृत कंप्यूटर नेटवर्क (समीक्षा हेतु)"),
    ],
    "software-engg": [
        ("software-process-and-sdlc", "Software Process Models & SDLC", "सॉफ्टवेयर प्रक्रिया मॉडल एवं एसडीएलसी"),
        ("requirements-and-design", "Requirements & Software Design", "आवश्यकता विश्लेषण एवं अभिकल्पना"),
        ("testing-and-maintenance", "Software Testing & Quality Assurance", "सॉफ्टवेयर परीक्षण एवं गुणवत्ता आश्वासन"),
        ("project-management-and-metrics", "Project Management & Metrics", "परियोजना प्रबंधन एवं मेट्रिक्स"),
        ("unclassified-review", "Unclassified Software Engineering (Review)", "अवर्गीकृत सॉफ्टवेयर अभियांत्रिकी (समीक्षा हेतु)"),
    ],
    # GATE EC subjects
    "network-theory": [
        ("network-theorems", "Network Laws & Theorems", "नेटवर्क नियम एवं प्रमेय"),
        ("ac-dc-steady-state-analysis", "AC/DC Steady-State & Phasor Analysis", "एसी/डीसी स्थायी अवस्था विश्लेषण"),
        ("transient-analysis", "Transient & Laplace Circuit Analysis", "क्षणिक एवं लाप्लास परिपथ विश्लेषण"),
        ("two-port-networks", "Two-Port Networks & Network Functions", "द्वि-पोर्ट नेटवर्क एवं नेटवर्क फलन"),
        ("sinusoidal-resonance-and-coupled-circuits", "Resonance, Coupled Circuits & Three-Phase", "अनुनाद, युग्मित परिपथ एवं त्रि-कला"),
        ("unclassified-review", "Unclassified Network Theory (Review)", "अवर्गीकृत नेटवर्क सिद्धांत (समीक्षा हेतु)"),
    ],
    "signals-and-systems": [
        ("continuous-and-discrete-signals", "Continuous & Discrete-Time Signals", "सतत एवं असतत-काल सिग्नल"),
        ("lti-systems", "LTI Systems & Convolution", "एलटीआई तंत्र एवं संवलन"),
        ("fourier-analysis", "Fourier Series, FT, DTFT & DFT", "फूरियर श्रेणी एवं फूरियर रूपांतरण"),
        ("laplace-transform", "Laplace Transform", "लाप्लास रूपांतरण"),
        ("z-transform", "Z-Transform", "ज़ेड-रूपांतरण"),
        ("sampling-theorem", "Sampling Theorem & Signal Reconstruction", "प्रतिचयन प्रमेय"),
        ("unclassified-review", "Unclassified Signals & Systems (Review)", "अवर्गीकृत सिग्नल एवं सिस्टम (समीक्षा हेतु)"),
    ],
    "electronic-devices": [
        ("semiconductor-physics", "Energy Bands & Carrier Transport", "अर्धचालक भौतिकी एवं आवेश वाहक"),
        ("pn-junction-diodes", "PN Junction, Zener & Tunnel Diodes", "पीएन संधि एवं विशेष डायोड"),
        ("bjt-and-mosfet-physics", "BJT, JFET & MOSFET Device Physics", "बीजेटी एवं मॉसफेट युक्ति भौतिकी"),
        ("optoelectronics", "Optoelectronic Devices (LED, Photodiode, Solar Cell)", "प्रकाश-इलेक्ट्रॉनिक युक्तियाँ"),
        ("unclassified-review", "Unclassified Electronic Devices (Review)", "अवर्गीकृत इलेक्ट्रॉनिक युक्तियाँ (समीक्षा हेतु)"),
    ],
    "analog-circuits": [
        ("diode-circuits", "Diode Circuits, Clippers, Clampers & Rectifiers", "डायोड परिपथ एवं दिष्टकारी"),
        ("bjt-mosfet-amplifiers", "BJT & MOSFET Biasing & Small-Signal Amplifiers", "बीजेटी एवं मॉसफेट प्रवर्धक"),
        ("frequency-response-and-feedback", "Frequency Response & Feedback Amplifiers", "आवृत्ति अनुक्रिया एवं पुनर्भरण प्रवर्धक"),
        ("op-amp-circuits", "Operational Amplifier Circuits", "संक्रियात्मक प्रवर्धक (ऑप-ऐम्प) परिपथ"),
        ("oscillators-and-555-timer", "Oscillators, Wave Shaping & 555 Timer", "दोलित्र एवं 555 टाइमर"),
        ("unclassified-review", "Unclassified Analog Circuits (Review)", "अवर्गीकृत एनालॉग परिपथ (समीक्षा हेतु)"),
    ],
    "digital-circuits": [
        ("number-systems-and-boolean-algebra", "Number Systems, Boolean Algebra & Logic Gates", "संख्या प्रणाली एवं बूलियन बीजगणित"),
        ("combinational-circuits", "Combinational Logic Circuits", "संयोजन तर्क परिपथ"),
        ("sequential-circuits", "Sequential Circuits, Flip-Flops & Counters", "अनुक्रमिक परिपथ एवं काउंटर"),
        ("adc-dac-and-semiconductor-memories", "ADC/DAC, Logic Families & Memories", "एडीसी/डीएससी एवं अर्धचालक मेमोरी"),
        ("microprocessors-8085", "Microprocessors & Embedded Interfacing", "माइक्रोप्रोसेसर"),
        ("unclassified-review", "Unclassified Digital Circuits (Review)", "अवर्गीकृत डिजिटल परिपथ (समीक्षा हेतु)"),
    ],
    "control-systems": [
        ("transfer-function-and-block-diagrams", "Transfer Functions, Block Diagrams & SFG", "अंतरण फलन एवं ब्लॉक आरेख"),
        ("time-domain-analysis", "Time-Domain Response & Steady-State Error", "समय-प्रांत विश्लेषण"),
        ("stability-routh-nyquist", "Stability, Routh-Hurwitz & Nyquist Criterion", "स्थायित्व एवं नाइक्विस्ट मानदंड"),
        ("root-locus", "Root Locus Technique", "मूल बिंदुपथ (रूट लोकस)"),
        ("bode-plots-and-compensators", "Frequency Response, Bode Plots & Compensators", "बोडे आरेख एवं प्रतिकारक"),
        ("state-space-analysis", "State-Space Analysis", "अवस्था-समष्टि विश्लेषण"),
        ("unclassified-review", "Unclassified Control Systems (Review)", "अवर्गीकृत नियंत्रण तंत्र (समीक्षा हेतु)"),
    ],
    "communication-systems": [
        ("random-processes", "Random Variables & Random Processes", "यादृच्छिक प्रक्रम एवं रव"),
        ("analog-modulation", "Analog Modulation (AM, FM, PM)", "एनालॉग मॉडुलन"),
        ("digital-modulation-and-baseband", "PCM, Baseband & Digital Modulation (ASK/PSK/QAM)", "डिजिटल मॉडुलन एवं पीसीएम"),
        ("information-theory-and-coding", "Information Theory, Entropy & Channel Coding", "सूचना सिद्धांत एवं त्रुटि नियंत्रण कोडिंग"),
        ("noise-in-communication", "Noise Performance & Matched Filter", "संचार में रव विश्लेषण"),
        ("unclassified-review", "Unclassified Communication Systems (Review)", "अवर्गीकृत संचार तंत्र (समीक्षा हेतु)"),
    ],
    "electromagnetics": [
        ("electrostatics-and-magnetostatics", "Vector Calculus, Electrostatics & Magnetostatics", "स्थिरवैद्युतिकी एवं स्थिरचुंबकत्व"),
        ("maxwells-equations-and-plane-waves", "Maxwell's Equations & Uniform Plane Waves", "मैक्सवेल समीकरण एवं समतल तरंगें"),
        ("transmission-lines", "Transmission Lines & Smith Chart", "संचरण लाइनें एवं स्मिथ चार्ट"),
        ("waveguides", "Waveguides & Resonators", "तरंग-पथक (वेवगाइड)"),
        ("antennas", "Antennas & Radiation", "ऐन्टेना एवं विकिरण"),
        ("unclassified-review", "Unclassified Electromagnetics (Review)", "अवर्गीकृत विद्युतचुंबकत्व (समीक्षा हेतु)"),
    ],
    # GATE DA subjects
    "probability-statistics": [
        ("probability-axioms-and-bayes", "Counting, Probability Axioms & Bayes Theorem", "प्रायिकता अभिगृहीत एवं बेज़ प्रमेय"),
        ("random-variables-and-distributions", "Random Variables & Standard Distributions", "यादृच्छिक चर एवं बंटन"),
        ("expectation-correlation-and-clt", "Expectation, Joint Distributions & CLT", "प्रत्याशा, सहसंबंध एवं केंद्रीय सीमा प्रमेय"),
        ("statistical-inference-and-hypothesis-testing", "Estimation & Hypothesis Testing", "सांख्यिकीय अनुमान एवं परिकल्पना परीक्षण"),
        ("unclassified-review", "Unclassified Probability & Statistics (Review)", "अवर्गीकृत प्रायिकता एवं सांख्यिकी (समीक्षा हेतु)"),
    ],
    "linear-algebra": [
        ("vector-spaces-and-matrices", "Vector Spaces, Subspaces & Matrix Operations", "सदिश समष्टि एवं आव्यूह"),
        ("systems-of-linear-equations", "Systems of Linear Equations & Rank", "रैखिक समीकरण निकाय एवं कोटि"),
        ("eigenvalues-and-svd", "Eigenvalues, Eigenvectors & Matrix Decomposition (SVD/PCA)", "आइगेनमान एवं आव्यूह वियोजन"),
        ("unclassified-review", "Unclassified Linear Algebra (Review)", "अवर्गीकृत रैखिक बीजगणित (समीक्षा हेतु)"),
    ],
    "calculus-optimization": [
        ("limits-continuity-and-derivatives", "Single-Variable Calculus & Limits", "एक-चर कलन एवं सीमाएँ"),
        ("multivariable-calculus-and-taylor", "Multivariable Calculus, Gradients & Taylor Series", "बहु-चर कलन एवं टेलर श्रेणी"),
        ("optimization-and-convexity", "Optimization, Maxima/Minima & Convexity", "इष्टतमीकरण एवं उत्तलता"),
        ("unclassified-review", "Unclassified Calculus & Optimization (Review)", "अवर्गीकृत कलन एवं इष्टतमीकरण (समीक्षा हेतु)"),
    ],
    "programming-data-structures-algorithms": [
        ("python-programming", "Programming in Python", "पायथन प्रोग्रामिंग"),
        ("data-structures", "Data Structures (Stacks, Queues, Trees, Hash Tables)", "डेटा संरचनाएँ"),
        ("algorithms", "Algorithms (Searching, Sorting, Graphs)", "कलन विधियाँ"),
        ("unclassified-review", "Unclassified Programming, DS & Algorithms (Review)", "अवर्गीकृत प्रोग्रामिंग एवं कलन विधियाँ (समीक्षा हेतु)"),
    ],
    "database-management-warehousing": [
        ("er-model-and-relational-algebra", "ER Model & Relational Algebra", "ईआर मॉडल एवं संबंधपरक बीजगणित"),
        ("sql-and-normalization", "SQL, Integrity Constraints & Normalization", "एसक्यूएल एवं सामान्यीकरण"),
        ("data-warehousing-and-olap", "Data Warehousing, Star Schema & OLAP", "डेटा वेयरहाउसिंग एवं ओएलएपी"),
        ("unclassified-review", "Unclassified DB & Warehousing (Review)", "अवर्गीकृत डेटाबेस एवं वेयरहाउसिंग (समीक्षा हेतु)"),
    ],
    "machine-learning": [
        ("supervised-learning-regression-classification", "Regression, Classification & Neural Networks", "प्रतिगमन, वर्गीकरण एवं तंत्रिका नेटवर्क"),
        ("svm-trees-and-ensembles", "SVM, Decision Trees & Ensemble Methods", "एसवीएम एवं निर्णय वृक्ष"),
        ("unsupervised-learning-clustering-pca", "Clustering & Dimensionality Reduction (k-Means, PCA)", "क्लस्टरिंग एवं विमा न्यूनीकरण"),
        ("model-evaluation-and-regularization", "Bias-Variance, Cross-Validation & Regularization", "मॉडल मूल्यांकन एवं नियमितीकरण"),
        ("unclassified-review", "Unclassified Machine Learning (Review)", "अवर्गीकृत मशीन लर्निंग (समीक्षा हेतु)"),
    ],
    "artificial-intelligence": [
        ("search-strategies", "Informed & Uninformed Search, Adversarial Search", "खोज रणनीतियाँ एवं गेम प्लेइंग"),
        ("logic-and-knowledge-representation", "Propositional & First-Order Logic in AI", "तर्क एवं ज्ञान निरूपण"),
        ("probabilistic-reasoning-and-bayesian-networks", "Reasoning Under Uncertainty & Bayesian Networks", "संभाव्य तर्क एवं बेज़ियन नेटवर्क"),
        ("unclassified-review", "Unclassified Artificial Intelligence (Review)", "अवर्गीकृत कृत्रिम बुद्धिमत्ता (समीक्षा हेतु)"),
    ],
    # NExT Paper 1 clinical subjects
    "cardiovascular-system": [
        ("aortic-vascular-diseases", "Aortic and Vascular Diseases", "महाधमनी एवं संवहनी रोग"),
        ("arrhythmias-cardiac-electrophysiology", "Arrhythmias and Cardiac Electrophysiology", "हृदय अतालता एवं विद्युत-शरीरक्रियाविज्ञान"),
        ("heart-failure-cardiomyopathies-pericardial-diseases", "Heart Failure, Cardiomyopathies & Pericardial Diseases", "हृदयाघात, कार्डियोमायोपैथी एवं परिहृद रोग"),
        ("ischemic-heart-disease-acute-coronary-syndromes", "Ischemic Heart Disease & Acute Coronary Syndromes", "इस्केमिक हृदय रोग एवं तीव्र कोरोनरी सिंड्रोम"),
        ("valvular-structural-heart-disease", "Valvular and Structural Heart Disease", "कपालीय एवं संरचनात्मक हृदय रोग"),
    ],
    "central-nervous-system-neurology": [
        ("clinical-approach-general-neurology", "Clinical Approach in General Neurology", "सामान्य तंत्रिका विज्ञान में नैदानिक दृष्टिकोण"),
        ("dementia-cognitive-disorders", "Dementia and Cognitive Disorders", "मनोभ्रंश एवं संज्ञानात्मक विकार"),
        ("headaches-cranial-neuralgias", "Headaches and Cranial Neuralgias", "सिरदर्द एवं कपाल तंत्रिकाशूल"),
        ("movement-disorders", "Movement Disorders", "गति विकार"),
        ("neuromuscular-infectious-neuro-immunology", "Neuromuscular, Infectious & Neuro-Immunology", "तंत्रिका-पेशी एवं संक्रामक तंत्रिका रोग"),
        ("seizure-disorders-epilepsy", "Seizure Disorders and Epilepsy", "दौरे के विकार एवं मिर्गी"),
        ("stroke-cerebrovascular-disorders", "Stroke and Cerebrovascular Disorders", "आघात (स्ट्रोक) एवं मस्तिष्क-संवहनी विकार"),
    ],
    "clinical-approach-multi-system-medicine": [
        ("clinical-approach-multi-system-medicine", "Multi-System Clinical Approach", "बहु-तंत्र नैदानिक दृष्टिकोण"),
    ],
    "clinical-immunology-rheumatology": [
        ("clinical-approach-general-rheumatology", "Clinical Approach in General Rheumatology", "सामान्य संधिवात विज्ञान में नैदानिक दृष्टिकोण"),
        ("rheumatoid-crystal-arthropathies", "Rheumatoid and Crystal Arthropathies", "रूमेटॉइड एवं क्रिस्टल संधिरोग"),
        ("spondyloarthropathies-connective-tissue-diseases", "Spondyloarthropathies & Connective Tissue Diseases", "स्पॉन्डिलोआर्थ्रोपैथी एवं संयोजी ऊतक रोग"),
        ("systemic-lupus-erythematosus-antiphospholipid-syndrome", "SLE & Antiphospholipid Syndrome", "एसएलई एवं एंटीफॉस्फोलिपिड सिंड्रोम"),
        ("systemic-vasculitides", "Systemic Vasculitides", "प्रणालीगत वाहिकाशोथ"),
    ],
    "dermatology-venereology": [
        ("bullous-dermatoses-stis-cutaneous-emergencies", "Bullous Dermatoses, STIs & Cutaneous Emergencies", "छालेदार चर्मरोग, यौन संचारित संक्रमण एवं त्वचीय आपात"),
        ("clinical-dermatology-papulosquamous-disorders", "Clinical Dermatology & Papulosquamous Disorders", "नैदानिक चर्मरोग विज्ञान"),
    ],
    "emergency-medicine-toxicology": [
        ("medical-toxicology-envenomation", "Medical Toxicology and Envenomation", "चिकित्सा विष विज्ञान एवं सर्पदंश"),
        ("resuscitation-critical-care-emergencies", "Resuscitation and Critical Care Emergencies", "पुनर्जीवन एवं गहन देखभाल आपात चिकित्सा"),
    ],
    "endocrinology-metabolism": [
        ("adrenal-gland-disorders", "Adrenal Gland Disorders", "अधिवृक्क ग्रंथि विकार"),
        ("clinical-approach-general-endocrinology", "Clinical Approach in General Endocrinology", "सामान्य अंतःस्रावी विज्ञान में नैदानिक दृष्टिकोण"),
        ("diabetes-mellitus-metabolic-complications", "Diabetes Mellitus & Metabolic Complications", "मधुमेह एवं चयापचयी जटिलताएँ"),
        ("lipid-metabolic-bone-disorders", "Lipid & Metabolic Bone Disorders", "लिपिड एवं चयापचयी अस्थि विकार"),
        ("pituitary-hypothalamic-disorders", "Pituitary and Hypothalamic Disorders", "पीयूष एवं हाइपोथैलेमस विकार"),
        ("thyroid-disorders", "Thyroid Disorders", "थायरॉइड विकार"),
    ],
    "fluid-electrolyte-acid-base-disorders": [
        ("acid-base-arterial-blood-gas-disorders", "Acid-Base & Arterial Blood Gas Disorders", "अम्ल-क्षार एवं धमनी रक्त गैस विकार"),
        ("calcium-magnesium-phosphate-disorders", "Calcium, Magnesium & Phosphate Disorders", "कैल्शियम, मैग्नीशियम एवं फॉस्फेट विकार"),
        ("clinical-approach-diagnostic-workup", "Diagnostic Workup in Fluid & Electrolyte Disorders", "द्रव एवं विद्युत-अपघट्य निदान दृष्टिकोण"),
        ("potassium-balance-disorders", "Potassium Balance Disorders", "पोटैशियम संतुलन विकार"),
        ("sodium-water-homeostasis-disorders", "Sodium and Water Homeostasis Disorders", "सोडियम एवं जल समस्थैतिकता विकार"),
    ],
    "gastrointestinal-hepatobiliary": [
        ("biliary-tract-pancreatic-disorders", "Biliary Tract and Pancreatic Disorders", "पित्त नली एवं अग्न्याशय विकार"),
        ("clinical-approach-general-gastroenterology", "Clinical Approach in Gastroenterology", "सामान्य जठरांत्र विज्ञान दृष्टिकोण"),
        ("esophageal-disorders", "Esophageal Disorders", "ग्रासनली विकार"),
        ("gastroduodenal-acid-peptic-disorders", "Gastroduodenal & Acid-Peptic Disorders", "जठर-ग्रहणी एवं अम्ल-पेप्टिक विकार"),
        ("hepatology-chronic-liver-disease", "Hepatology and Chronic Liver Disease", "यकृत विज्ञान एवं दीर्घकालिक यकृत रोग"),
        ("intestinal-disorders-malabsorption", "Intestinal Disorders and Malabsorption", "आंत्र विकार एवं कुअवशोषण"),
    ],
    "hematology-medical-oncology": [
        ("anemias-red-cell-disorders", "Anemias and Red Cell Disorders", "रक्ताल्पता एवं लाल रक्त कोशिका विकार"),
        ("hematologic-malignancies-plasma-cell-disorders", "Hematologic Malignancies & Plasma Cell Disorders", "रुधिर अर्बुद एवं प्लाज़्मा कोशिका विकार"),
        ("hemostasis-coagulation-disorders", "Hemostasis and Coagulation Disorders", "रक्तस्तंभन एवं स्कंदन विकार"),
    ],
    "infectious-diseases-tropical-medicine": [
        ("bacterial-infections-sepsis", "Bacterial Infections and Sepsis", "जीवाणु संक्रमण एवं सेप्सिस"),
        ("clinical-approach-general-infectious-diseases", "Clinical Approach in Infectious Diseases", "संक्रामक रोगों में नैदानिक दृष्टिकोण"),
        ("fungal-opportunistic-infections", "Fungal and Opportunistic Infections", "कवक एवं अवसरवादी संक्रमण"),
        ("hiv-viral-infections", "HIV and Viral Infections", "एचआईवी एवं विषाणु संक्रमण"),
        ("parasitic-vector-borne-diseases", "Parasitic and Vector-Borne Diseases", "परजीवी एवं वाहक-जनित रोग"),
        ("tuberculosis-mycobacterial-infections", "Tuberculosis and Mycobacterial Infections", "क्षय रोग एवं माइकोबैक्टीरियल संक्रमण"),
        ("zoonoses-rickettsial-infections", "Zoonoses and Rickettsial Infections", "पशुजन्य एवं रिकेट्सियल संक्रमण"),
    ],
    "nephrology-renal-medicine": [
        ("acute-kidney-injury-tubulointerstitial-diseases", "Acute Kidney Injury & Tubulointerstitial Diseases", "तीव्र वृक्क क्षति एवं नलिका-अंतरालीय रोग"),
        ("clinical-approach-general-nephrology", "Clinical Approach in General Nephrology", "सामान्य वृक्क विज्ञान दृष्टिकोण"),
        ("glomerular-chronic-kidney-diseases", "Glomerular & Chronic Kidney Diseases", "केशिकागुच्छीय एवं दीर्घकालिक वृक्क रोग"),
        ("urinary-tract-infections-reflux-nephropathy", "Urinary Tract Infections & Reflux Nephropathy", "मूत्र पथ संक्रमण एवं प्रतिवाह वृक्कविकृति"),
    ],
    "psychiatry-behavioral-health": [
        ("depressive-anxiety-neurocognitive-disorders", "Depressive, Anxiety & Neurocognitive Disorders", "अवसाद, चिंता एवं तंत्रिका-संज्ञानात्मक विकार"),
        ("psychotic-mood-disorders", "Psychotic and Mood Disorders", "मनोविक्षिप्ति एवं भावदशा विकार"),
    ],
    "respiratory-system-pulmonology": [
        ("clinical-approach-general-pulmonology", "Clinical Approach in Pulmonology", "सामान्य फुफ्फुस विज्ञान दृष्टिकोण"),
        ("interstitial-diffuse-lung-diseases", "Interstitial and Diffuse Lung Diseases", "अंतरालीय एवं विसरित फेफड़े के रोग"),
        ("obstructive-airway-diseases", "Obstructive Airway Diseases (Asthma/COPD)", "अवरोधक वायुमार्ग रोग"),
        ("pleural-diseases-pneumothorax", "Pleural Diseases and Pneumothorax", "फुफ्फुसावरण रोग एवं वातवक्ष"),
        ("pulmonary-infections", "Pulmonary Infections and Pneumonia", "फुफ्फुसीय संक्रमण एवं निमोनिया"),
        ("pulmonary-vascular-diseases-thromboembolism", "Pulmonary Vascular Diseases & Thromboembolism", "फुफ्फुसीय संवहनी रोग एवं थ्रोम्बोएम्बोलिज़्म"),
        ("respiratory-failure-critical-care", "Respiratory Failure and Critical Care", "श्वसन विफलता एवं गहन देखभाल"),
        ("thoracic-oncology-lung-neoplasms", "Thoracic Oncology and Lung Neoplasms", "वक्ष अर्बुद विज्ञान एवं फेफड़ों के अर्बुद"),
    ],
}

# Build fast lookup structures
CHAPTERS: list[dict[str, Any]] = []
CHAPTER_LOOKUP: dict[tuple[str, str], dict[str, Any]] = {}
for subj_slug, ch_list in RAW_CHAPTERS.items():
    for order_idx, item in enumerate(ch_list, start=1):
        if len(item) == 4:
            ch_slug, name_en, name_hi, branch_tag = item
        else:
            ch_slug, name_en, name_hi = item
            branch_tag = None
        entry = {
            "subjectSlug": subj_slug,
            "slug": ch_slug,
            "nameEn": name_en,
            "nameHi": name_hi,
            "sortOrder": order_idx,
            "branchTag": branch_tag,
            "isFallbackReview": ch_slug == "unclassified-review",
        }
        CHAPTERS.append(entry)
        CHAPTER_LOOKUP[(subj_slug, ch_slug)] = entry


# ---------------------------------------------------------------------------
# 5. Source-to-Canonical Direct Aliases (for clean explicit metadata)
# ---------------------------------------------------------------------------

RAW_SUBJECT_ALIASES = {
    "maths": "mathematics",
    "botany": "biology",
    "zoology": "biology",
    "data-structure": "data-structures",
    "general-aptitude-cse": "general-aptitude",
}

RAW_CHAPTER_ALIASES: dict[tuple[str, str], str] = {
    ("physics", "work-energy-and-power"): "work-power-energy",
    ("physics", "thermodynamics-c"): "thermodynamics",
    ("chemistry", "classification-of-elements-and-periodicity-in"): "classification-of-elements-and-periodicity",
    ("biology", "biodiversity-and-its-conservation"): "biodiversity-and-conservation",
    ("discrete-mathematics", "graph-traversal"): "graph-theory",
    ("data-structures", "question"): "arrays-and-searching",
    ("general-aptitude", "numerical-ability-cse"): "quantitative-aptitude",
    ("general-aptitude", "verbal-ability-cse"): "verbal-aptitude",
    ("general-aptitude", "ce"): "analytical-aptitude",
    ("general-aptitude", "general-aptitude-ce"): "quantitative-aptitude",
    ("general-aptitude", "general-aptitude-me"): "quantitative-aptitude",
}

# Source chapter slugs that were scraping glitches across unrelated GATE subjects
GATE_GLITCH_CHAPTERS = {
    ("c-programming", "asymptotic-notation"),
    ("c-programming", "divide-and-conquer"),
    ("compiler-design", "divide-and-conquer"),
    ("computer-network", "divide-and-conquer"),
    ("computer-network", "syntax-directed-translation"),
    ("computer-organization", "parsing"),
    ("computer-organization", "physical-layer"),
    ("computer-organization", "syntax-directed-translation"),
    ("database-management-system", "binary-search-tree"),
    ("discrete-mathematics", "binary-search-tree"),
    ("discrete-mathematics", "interrupt"),
    ("discrete-mathematics", "sorting"),
    ("discrete-mathematics", "syntax-directed-translation"),
    ("discrete-mathematics", "web-technology"),
    ("operating-system", "intermediate-code-generation"),
    ("operating-system", "minimum-spanning-tree"),
    ("operating-system", "parsing"),
    ("operating-system", "syntax-directed-translation"),
    ("software-engg", "divide-and-conquer"),
    ("software-engg", "regular-language"),
    ("theory-of-computation", "binary-tree"),
    ("theory-of-computation", "intermediate-code-generation"),
    ("theory-of-computation", "interrupt"),
    ("theory-of-computation", "syntax-directed-translation"),
    ("electronic-devices", "interrupt"),
}


# ---------------------------------------------------------------------------
# 6. Weighted Multi-Signal Deterministic Reclassification Engine
# ---------------------------------------------------------------------------

def _rx(pattern: str) -> re.Pattern[str]:
    return re.compile(pattern, re.IGNORECASE)


# Rules map: (subjectSlug, chapterSlug) -> list of (compiled_regex, weight, label)
# Used for:
# - gate-ec-mixed (2,310 rows) -> picks best (subject, chapter)
# - gate-da-mixed (130 rows) -> picks best (subject, chapter)
# - general-core-topics / glitch chapters -> picks best chapter within known subject
# - web-technology-only-for-isro-cse (26 rows) -> picks best GATE CSE (subject, chapter)
# - ssc other (10,321 rows) -> picks best chapter within known SSC subject

GATE_EC_RULES: dict[tuple[str, str], list[tuple[re.Pattern[str], float, str]]] = {
    # General Aptitude (must distinguish cleanly)
    ("general-aptitude", "verbal-aptitude"): [
        (_rx(r"\b(?:synonym|antonym|idiom|grammatically|correctly spelled|closest in meaning|opposite in meaning|passage|author implies|most appropriate word|fill in the blank|verb|noun|adjective|preposition)\b"), 2.4, "verbal_kw"),
    ],
    ("general-aptitude", "quantitative-aptitude"): [
        (_rx(r"\b(?:profit|loss|discount|simple interest|compound interest|percentage|ratio|average|speed|distance|train|boat|stream|pipes|cistern|work and time|age of|sum of money|pie chart|bar graph|histogram)\b"), 2.3, "quant_kw"),
    ],
    ("general-aptitude", "analytical-aptitude"): [
        (_rx(r"\b(?:syllogism|all [a-z]+ are|some [a-z]+ are|seating|sitting in a row|facing north|coded as|code language|blood relation|brother of|sister of|odd one out|missing term|logically follows)\b"), 2.4, "analytical_kw"),
    ],
    ("general-aptitude", "spatial-aptitude"): [
        (_rx(r"\b(?:mirror image|water image|paper folding|folded|unfolded|cube is painted|transparent sheet|embedded figure|rotat(?:ed|ion) by)\b"), 2.5, "spatial_kw"),
    ],
    # Engineering Mathematics
    ("engineering-mathematics", "linear-algebra"): [
        (_rx(r"\b(?:eigenvalue|eigenvector|eigen value|eigen vector|determinant|rank of (?:the )?matrix|nullity|invertible|singular matrix|cayley[- ]hamilton|diagonalizable|orthogonal matrix|hermitian|symmetric matrix|linearly independent|span|basis|system of linear equations)\b"), 2.5, "linalg_kw"),
        (_rx(r"\\begin\{[bpv]?matrix\}"), 1.8, "matrix_tex"),
    ],
    ("engineering-mathematics", "calculus"): [
        (_rx(r"\b(?:taylor series|maclaurin|rolle'?s theorem|mean value theorem|l'?h[oô]pital|partial derivative|jacobian|maxima|minima|directional derivative|double integral|triple integral|limit\b|continuous|differentiable)\b"), 2.2, "calc_kw"),
        (_rx(r"\\lim_"), 1.6, "limit_tex"),
    ],
    ("engineering-mathematics", "differential-equations"): [
        (_rx(r"\b(?:differential equation|ode|pde|boundary value|initial value|wronskian|homogeneous|particular integral|integrating factor|runge[- ]kutta|euler'?s method|newton[- ]raphson)\b"), 2.5, "de_kw"),
        (_rx(r"\\frac\{d\^?2?y\}\{dx\^?2?\}|y''|y'|\\dot\{w\}"), 1.8, "de_tex"),
    ],
    ("engineering-mathematics", "vector-calculus"): [
        (_rx(r"\b(?:divergence|curl|gradient|stokes'? theorem|gauss'?s? divergence|green'?s theorem|line integral|surface integral|solenoidal|irrotational|conservative vector field)\b"), 2.6, "veccalc_kw"),
        (_rx(r"\\nabla\s*(\\cdot|\\times)?"), 1.5, "nabla_tex"),
    ],
    ("engineering-mathematics", "complex-variables"): [
        (_rx(r"\b(?:analytic function|cauchy[- ]riemann|cauchy'?s integral|residue theorem|laurent series|isolated singularity|essential singularity|removable singularity|contour integral|harmonic conjugate)\b"), 2.7, "complex_kw"),
        (_rx(r"\\oint"), 1.6, "contour_tex"),
    ],
    ("engineering-mathematics", "probability-and-statistics"): [
        (_rx(r"\b(?:probability|random variable|pdf|cdf|gaussian|normal distribution|poisson|binomial|exponential distribution|bayes|conditional probability|variance|standard deviation|mean of|unbiased dice|tossed|cards drawn)\b"), 2.2, "prob_kw"),
    ],
    # Network Theory
    ("network-theory", "network-theorems"): [
        (_rx(r"\b(?:thevenin|norton|superposition|maximum power transfer|millman|reciprocity|tellegen|kcl|kvl|kirchhoff|nodal analysis|mesh analysis|dependent source|equivalent resistance|resistor|resistances|voltage source|current source|ohm)\b"), 2.3, "net_theorem_kw"),
    ],
    ("network-theory", "ac-dc-steady-state-analysis"): [
        (_rx(r"\b(?:phasor|rms|power factor|active power|reactive power|apparent power|complex power|steady[- ]state|impedance|admittance)\b"), 2.1, "ac_steady_kw"),
    ],
    ("network-theory", "transient-analysis"): [
        (_rx(r"\b(?:switch is closed|switch is opened|t\s*=\s*0\^?[+-]|transient|time constant|initial condition|rlc circuit|rc circuit|rl circuit|natural response|forced response|damping ratio|underdamped|overdamped)\b"), 2.3, "transient_kw"),
    ],
    ("network-theory", "two-port-networks"): [
        (_rx(r"\b(?:two[- ]port|z[- ]parameter|y[- ]parameter|h[- ]parameter|abcd parameter|transmission parameter|hybrid parameter|short[- ]circuit admittance|open[- ]circuit impedance|driving point)\b"), 2.7, "twoport_kw"),
    ],
    ("network-theory", "sinusoidal-resonance-and-coupled-circuits"): [
        (_rx(r"\b(?:series resonance|parallel resonance|resonant frequency|quality factor|q[- ]factor|bandwidth of rlc|mutual inductance|coefficient of coupling|dot convention|three[- ]phase|star[- ]delta|delta[- ]star)\b"), 2.4, "resonance_kw"),
    ],
    # Signals & Systems
    ("signals-and-systems", "continuous-and-discrete-signals"): [
        (_rx(r"\b(?:even signal|odd signal|periodic signal|fundamental period|energy signal|power signal|unit impulse|dirac delta|unit step|signum|sinc)\b"), 2.3, "sig_kw"),
    ],
    ("signals-and-systems", "lti-systems"): [
        (_rx(r"\b(?:lti system|linear time[- ]invariant|impulse response|convolution|bibo stable|causal system|time[- ]invariant|memoryless|eigenfunction of lti)\b"), 2.5, "lti_kw"),
    ],
    ("signals-and-systems", "fourier-analysis"): [
        (_rx(r"\b(?:fourier series|fourier transform|dtft|dft|fft|parseval|energy spectral density|power spectral density|hilbert transform|ctft)\b"), 2.5, "fourier_kw"),
    ],
    ("signals-and-systems", "laplace-transform"): [
        (_rx(r"\b(?:laplace transform|region of convergence|roc|initial value theorem|final value theorem|inverse laplace|bilateral laplace|unilateral laplace)\b"), 2.5, "laplace_kw"),
    ],
    ("signals-and-systems", "z-transform"): [
        (_rx(r"\b(?:z[- ]transform|inverse z[- ]transform|unit circle|difference equation|causal lti discrete|h\(z\)|x\(z\)|fir filter|iir filter|butterworth|chebyshev)\b"), 2.6, "ztrans_kw"),
    ],
    ("signals-and-systems", "sampling-theorem"): [
        (_rx(r"\b(?:nyquist rate|sampling frequency|sampling theorem|aliasing|bandlimited|sample and hold|nyquist interval|reconstruction filter)\b"), 2.5, "sampling_kw"),
    ],
    # Electronic Devices
    ("electronic-devices", "semiconductor-physics"): [
        (_rx(r"\b(?:fermi|bandgap|band gap|valence band|conduction band|intrinsic|extrinsic|dopant|doped|n-type|p-type|donor|acceptor|mobility|drift current|diffusion current|einstein relation|hall effect|recombination|lifetime|effective mass|density of states|silicon|germanium|gaas)\b"), 2.4, "semi_kw"),
    ],
    ("electronic-devices", "pn-junction-diodes"): [
        (_rx(r"\b(?:p[- ]?n junction|built[- ]in potential|depletion width|depletion region|depletion capacitance|junction capacitance|diffusion capacitance|zener|avalanche breakdown|tunnel diode|varactor|schottky|ideal diode|reverse saturation current)\b"), 2.5, "pn_kw"),
    ],
    ("electronic-devices", "bjt-and-mosfet-physics"): [
        (_rx(r"\b(?:bjt|bipolar junction transistor|early voltage|early effect|base width modulation|ebers[- ]moll|nmos|pmos|mosfet|channel length modulation|threshold voltage|flat[- ]band|oxide capacitance|inversion layer|pinch[- ]off|subthreshold|mos capacitor|accumulation|depletion mode|enhancement mode)\b"), 2.5, "mos_phys_kw"),
    ],
    ("electronic-devices", "optoelectronics"): [
        (_rx(r"\b(?:photodiode|solar cell|photovoltaic|responsivity|quantum efficiency|light emitting diode|led|laser diode|optical power|photocurrent|dark current|open[- ]circuit voltage)\b"), 2.7, "opto_kw"),
    ],
    # Analog Circuits
    ("analog-circuits", "diode-circuits"): [
        (_rx(r"\b(?:rectifier|half[- ]wave|full[- ]wave|bridge rectifier|clipper|clamper|peak detector|voltage regulator|zener diode.*load|cut[- ]in voltage|ripple factor)\b"), 2.5, "diode_ckt_kw"),
    ],
    ("analog-circuits", "bjt-mosfet-amplifiers"): [
        (_rx(r"\b(?:common emitter|common collector|emitter follower|common base|common source|common drain|source follower|common gate|current mirror|differential amplifier|cmrr|transconductance|g_m|small[- ]signal|q[- ]point|operating point|class a|class b|class ab)\b"), 2.5, "amp_kw"),
    ],
    ("analog-circuits", "frequency-response-and-feedback"): [
        (_rx(r"\b(?:miller theorem|miller capacitance|gain[- ]bandwidth|feedback amplifier|voltage[- ]series|current[- ]series|voltage[- ]shunt|current[- ]shunt|desensitivity|3[- ]db|lower cutoff|upper cutoff|dominant pole)\b"), 2.5, "fb_kw"),
    ],
    ("analog-circuits", "op-amp-circuits"): [
        (_rx(r"\b(?:op[- ]?amp|operational amplifier|inverting amplifier|non[- ]inverting|summing amplifier|instrumentation amplifier|schmitt trigger|comparator|integrator|differentiator|slew rate|input offset|virtual ground|active filter)\b"), 2.6, "opamp_kw"),
    ],
    ("analog-circuits", "oscillators-and-555-timer"): [
        (_rx(r"\b(?:barkhausen|wein bridge|wien bridge|phase shift oscillator|colpitts|hartley|crystal oscillator|astable|monostable|bistable|555 timer|multivibrator)\b"), 2.7, "osc_kw"),
    ],
    # Digital Circuits
    ("digital-circuits", "number-systems-and-boolean-algebra"): [
        (_rx(r"\b(?:2'?s complement|1'?s complement|binary|hexadecimal|octal|bcd|gray code|excess-3|boolean|k[- ]?map|karnaugh|minterm|maxterm|sop|pos|prime implicant|quine[- ]mccluskey|nand gate|nor gate|xor gate|xnor|logic gate|propagation delay)\b"), 2.4, "bool_kw"),
    ],
    ("digital-circuits", "combinational-circuits"): [
        (_rx(r"\b(?:multiplexer|mux|demultiplexer|encoder|decoder|priority encoder|half adder|full adder|carry look[- ]ahead|ripple carry|comparator|parity generator|hazard)\b"), 2.5, "comb_kw"),
    ],
    ("digital-circuits", "sequential-circuits"): [
        (_rx(r"\b(?:flip[- ]?flop|sr latch|jk flip|d flip|t flip|master[- ]slave|shift register|ring counter|johnson counter|ripple counter|synchronous counter|mod[- ]?\d+|state diagram|mealy|moore|setup time|hold time|clock skew)\b"), 2.6, "seq_kw"),
    ],
    ("digital-circuits", "adc-dac-and-semiconductor-memories"): [
        (_rx(r"\b(?:dac|adc|digital[- ]to[- ]analog|analog[- ]to[- ]digital|r-2r|weighted resistor|successive approximation|flash adc|dual slope|cmos inverter|noise margin|fan[- ]out|ttl|ecl|rom|ram|sram|dram|pla|pal|fpga)\b"), 2.6, "adc_mem_kw"),
    ],
    ("digital-circuits", "microprocessors-8085"): [
        (_rx(r"\b(?:8085|8086|microprocessor|accumulator|stack pointer|program counter|opcode|ale|trap|rst\s*7\.5|mvi|lxi|lda|sta|flag register|machine cycle|t[- ]states)\b"), 2.7, "uproc_kw"),
    ],
    # Control Systems
    ("control-systems", "transfer-function-and-block-diagrams"): [
        (_rx(r"\b(?:transfer function|block diagram|signal flow graph|mason'?s gain|forward path|loop gain|open[- ]loop|closed[- ]loop|unity feedback)\b"), 2.5, "tf_kw"),
    ],
    ("control-systems", "time-domain-analysis"): [
        (_rx(r"\b(?:steady[- ]state error|position error|velocity error|acceleration error|type[- ]0|type[- ]1|type[- ]2|settling time|rise time|peak overshoot|percent overshoot|natural frequency|damping ratio|second[- ]order system|pid controller|pd controller|pi controller)\b"), 2.6, "ctrl_time_kw"),
    ],
    ("control-systems", "stability-routh-nyquist"): [
        (_rx(r"\b(?:routh[- ]hurwitz|routh array|nyquist|encirclement|marginally stable|bibo|asymptotically stable|characteristic equation)\b"), 2.6, "routh_nyq_kw"),
    ],
    ("control-systems", "root-locus"): [
        (_rx(r"\b(?:root locus|breakaway point|asymptote|angle of departure|angle of arrival|centroid)\b"), 2.7, "rlocus_kw"),
    ],
    ("control-systems", "bode-plots-and-compensators"): [
        (_rx(r"\b(?:bode plot|gain margin|phase margin|gain crossover|phase crossover|corner frequency|lead compensator|lag compensator|lag[- ]lead|polar plot|all[- ]pass|minimum phase|non[- ]minimum phase)\b"), 2.6, "bode_kw"),
    ],
    ("control-systems", "state-space-analysis"): [
        (_rx(r"\b(?:state[- ]space|state transition matrix|controllability|observability|kalman|canonical form|state equation|\\dot\{x\}\s*=)\b"), 2.7, "ss_kw"),
    ],
    # Communication Systems
    ("communication-systems", "random-processes"): [
        (_rx(r"\b(?:wide[- ]sense stationary|wss|autocorrelation|power spectral density|white gaussian noise|awgn|ergodic|rayleigh|rician|ensemble average|crosscorrelation)\b"), 2.5, "rand_proc_kw"),
    ],
    ("communication-systems", "analog-modulation"): [
        (_rx(r"\b(?:amplitude modulation|am wave|dsb[- ]sc|ssb[- ]sc|vsb|modulation index|carrier power|sideband|frequency modulation|phase modulation|narrowband fm|wideband fm|carson'?s rule|superheterodyne|image frequency|if amplifier|pre[- ]emphasis|de[- ]emphasis)\b"), 2.7, "am_fm_kw"),
    ],
    ("communication-systems", "digital-modulation-and-baseband"): [
        (_rx(r"\b(?:pcm|pulse code modulation|quantization noise|sqnr|dpcm|delta modulation|slope overload|isi|intersymbol interference|raised cosine|nyquist pulse|bpsk|qpsk|qam|fsk|ask|msk|constellation|bit error rate|ber|erfc|q\s*\()\b"), 2.7, "dig_comm_kw"),
    ],
    ("communication-systems", "information-theory-and-coding"): [
        (_rx(r"\b(?:entropy|mutual information|channel capacity|shannon[- ]hartley|huffman|source coding|bsc|binary symmetric channel|hamming distance|linear block code|parity check|cyclic code|convolutional code|viterbi|syndrome|cdma|orthogonal signature|chips)\b"), 2.7, "info_kw"),
    ],
    ("communication-systems", "noise-in-communication"): [
        (_rx(r"\b(?:matched filter|maximum likelihood|map detector|noise figure|friis|noise temperature|signal[- ]to[- ]noise ratio|snr|eb/n0)\b"), 2.4, "comm_noise_kw"),
    ],
    # Electromagnetics
    ("electromagnetics", "electrostatics-and-magnetostatics"): [
        (_rx(r"\b(?:electric flux|gauss law|coulomb|biot[- ]savart|ampere'?s law|poisson'?s equation|laplace'?s equation|boundary condition|dielectric|magnetic dipole|magnetic vector potential|inductance of coaxial|capacitance per unit length)\b"), 2.4, "em_static_kw"),
    ],
    ("electromagnetics", "maxwells-equations-and-plane-waves"): [
        (_rx(r"\b(?:maxwell'?s equation|displacement current|poynting vector|uniform plane wave|intrinsic impedance|skin depth|lossy dielectric|brewster angle|snell'?s law|total internal reflection|phase velocity|group velocity|polarization|circularly polarized)\b"), 2.6, "plane_wave_kw"),
    ],
    ("electromagnetics", "transmission-lines"): [
        (_rx(r"\b(?:transmission line|characteristic impedance|vswr|standing wave ratio|reflection coefficient|smith chart|quarter[- ]wave|half[- ]wave|stub matching|input impedance of.*line|telegrapher)\b"), 2.7, "tx_line_kw"),
    ],
    ("electromagnetics", "waveguides"): [
        (_rx(r"\b(?:waveguide|te_?\{?\d+|tm_?\{?\d+|dominant mode|cutoff frequency.*waveguide|rectangular waveguide|circular waveguide|cavity resonator|guide wavelength)\b"), 2.8, "wg_kw"),
    ],
    ("electromagnetics", "antennas"): [
        (_rx(r"\b(?:antenna|radiation resistance|directivity|isotropic|hertzian dipole|half[- ]wave dipole|friis'? transmission|radar|array factor|radiation pattern|beamwidth|effective aperture|monopole)\b"), 2.7, "ant_kw"),
    ],
}

GATE_DA_RULES: dict[tuple[str, str], list[tuple[re.Pattern[str], float, str]]] = {
    ("general-aptitude", "verbal-aptitude"): GATE_EC_RULES[("general-aptitude", "verbal-aptitude")],
    ("general-aptitude", "quantitative-aptitude"): GATE_EC_RULES[("general-aptitude", "quantitative-aptitude")],
    ("general-aptitude", "analytical-aptitude"): GATE_EC_RULES[("general-aptitude", "analytical-aptitude")],
    ("general-aptitude", "spatial-aptitude"): GATE_EC_RULES[("general-aptitude", "spatial-aptitude")],
    ("probability-statistics", "probability-axioms-and-bayes"): [
        (_rx(r"\b(?:bayes|conditional probability|mutually exclusive|independent events|urn|dice|coin|cards|probability that)\b"), 2.3, "da_prob_kw"),
    ],
    ("probability-statistics", "random-variables-and-distributions"): [
        (_rx(r"\b(?:random variable|standard normal|normal distribution|gaussian|poisson|binomial|exponentially distributed|bernoulli|uniform distribution|pmf|pdf|cdf|chi[- ]square|t[- ]distribution)\b"), 2.6, "da_rv_kw"),
    ],
    ("probability-statistics", "expectation-correlation-and-clt"): [
        (_rx(r"\b(?:conditional expectation|e\[e\[|covariance|correlation coefficient|central limit theorem|chebyshev|markov inequality|joint distribution|marginal|variance of)\b"), 2.6, "da_exp_kw"),
    ],
    ("probability-statistics", "statistical-inference-and-hypothesis-testing"): [
        (_rx(r"\b(?:maximum likelihood|mle|hypothesis test|null hypothesis|p[- ]value|confidence interval|z[- ]test|t[- ]test|chi[- ]squared test|unbiased estimator|sample mean|sample variance)\b"), 2.7, "da_stat_kw"),
    ],
    ("linear-algebra", "vector-spaces-and-matrices"): [
        (_rx(r"\b(?:vector space|subspace|orthogonal|orthonormal|projection|basis|span|inner product|norm|positive semi[- ]?definite|positive definite|symmetric matrix)\b"), 2.5, "da_vec_kw"),
    ],
    ("linear-algebra", "systems-of-linear-equations"): [
        (_rx(r"\b(?:rank of|null space|nullity|row space|column space|linear system|ax\s*=\s*b|gaussian elimination|determinant|invertible)\b"), 2.5, "da_sys_kw"),
    ],
    ("linear-algebra", "eigenvalues-and-svd"): [
        (_rx(r"\b(?:eigenvalue|eigenvector|singular value|svd|qr decomposition|lu decomposition|diagonalizable|spectral theorem|trace of)\b"), 2.7, "da_svd_kw"),
    ],
    ("calculus-optimization", "limits-continuity-and-derivatives"): [
        (_rx(r"\b(?:limit|continuous|differentiable|l'?h[oô]pital|rolle'?s|mean value theorem|integral|definite integral)\b"), 2.2, "da_calc_kw"),
    ],
    ("calculus-optimization", "multivariable-calculus-and-taylor"): [
        (_rx(r"\b(?:taylor series|maclaurin|partial derivative|gradient|hessian|directional derivative|jacobian)\b"), 2.5, "da_mvar_kw"),
    ],
    ("calculus-optimization", "optimization-and-convexity"): [
        (_rx(r"\b(?:convex|concave|global minimum|local minimum|gradient descent|lagrange multiplier|kkt|stationary point|saddle point|maximiz|minimiz)\b"), 2.5, "da_opt_kw"),
    ],
    ("programming-data-structures-algorithms", "python-programming"): [
        (_rx(r"\b(?:python|list|tuple|dictionary|dict|set\(|def |lambda|slice|append|extend|print\(|range\(|numpy|pandas|comprehension)\b"), 2.6, "da_py_kw"),
    ],
    ("programming-data-structures-algorithms", "data-structures"): [
        (_rx(r"\b(?:stack|queue|linked list|binary tree|binary search tree|bst|heap|hash table|hashing|collision|avl|adjacency)\b"), 2.5, "da_ds_kw"),
    ],
    ("programming-data-structures-algorithms", "algorithms"): [
        (_rx(r"\b(?:time complexity|big[- ]o|\\theta\(|\\omega\(|quicksort|mergesort|heapsort|binary search|bfs|dfs|dijkstra|shortest path|minimum spanning|dynamic programming|divide and conquer|recurrence)\b"), 2.6, "da_alg_kw"),
    ],
    ("database-management-warehousing", "er-model-and-relational-algebra"): [
        (_rx(r"\b(?:er diagram|entity[- ]relationship|relational algebra|projection|selection|natural join|cartesian product|tuple calculus|foreign key|candidate key|superkey)\b"), 2.7, "da_er_kw"),
    ],
    ("database-management-warehousing", "sql-and-normalization"): [
        (_rx(r"\b(?:sql|select |from |where |group by|having |order by|inner join|left join|normal form|bcnf|3nf|2nf|functional dependency|lossless|dependency preserving)\b"), 2.7, "da_sql_kw"),
    ],
    ("database-management-warehousing", "data-warehousing-and-olap"): [
        (_rx(r"\b(?:data warehouse|olap|oltp|star schema|snowflake schema|fact table|dimension table|rollup|drill[- ]down|slice|dice|etl|normalization vs denormalization|concept hierarchy)\b"), 2.8, "da_dw_kw"),
    ],
    ("machine-learning", "supervised-learning-regression-classification"): [
        (_rx(r"\b(?:linear regression|ridge|lasso|logistic regression|sigmoid|softmax|perceptron|multilayer perceptron|mlp|neural network|backpropagation|linear classifier|naive bayes|k[- ]nearest|knn|lda|qda|loss function|cross[- ]entropy|hinge loss)\b"), 2.7, "da_ml_sup_kw"),
    ],
    ("machine-learning", "svm-trees-and-ensembles"): [
        (_rx(r"\b(?:support vector machine|svm|kernel|margin|support vector|decision tree|gini|information gain|entropy.*split|random forest|boosting|adaboost|gradient boosting|bagging)\b"), 2.8, "da_ml_tree_kw"),
    ],
    ("machine-learning", "unsupervised-learning-clustering-pca"): [
        (_rx(r"\b(?:k[- ]means|clustering|hierarchical clustering|dendrogram|pca|principal component|dimensionality reduction|gaussian mixture|em algorithm|expectation[- ]maximization|silhouette)\b"), 2.8, "da_ml_unsup_kw"),
    ],
    ("machine-learning", "model-evaluation-and-regularization"): [
        (_rx(r"\b(?:bias[- ]variance|overfitting|underfitting|cross[- ]validation|confusion matrix|precision|recall|f1|roc|auc|regularization|l1|l2)\b"), 2.6, "da_ml_eval_kw"),
    ],
    ("artificial-intelligence", "search-strategies"): [
        (_rx(r"\b(?:a\*|astar|heuristic|admissible|consistent heuristic|bfs|dfs|iterative deepening|uniform cost|minimax|alpha[- ]beta|pruning|game tree|hill climbing|simulated annealing|state space search)\b"), 2.8, "da_ai_search_kw"),
    ],
    ("artificial-intelligence", "logic-and-knowledge-representation"): [
        (_rx(r"\b(?:propositional logic|first[- ]order logic|fol|quantifier|resolution|unification|skolem|cnf|horn clause|entails|satisfiable|valid formula|knowledge base)\b"), 2.7, "da_ai_logic_kw"),
    ],
    ("artificial-intelligence", "probabilistic-reasoning-and-bayesian-networks"): [
        (_rx(r"\b(?:bayesian network|belief network|d[- ]separation|markov blanket|conditional independence|exact inference|variable elimination|hidden markov|markov decision|mdp|bellman)\b"), 2.8, "da_ai_bayes_kw"),
    ],
}

GATE_CSE_RULES: dict[tuple[str, str], list[tuple[re.Pattern[str], float, str]]] = {
    ("general-aptitude", "verbal-aptitude"): GATE_EC_RULES[("general-aptitude", "verbal-aptitude")],
    ("general-aptitude", "quantitative-aptitude"): GATE_EC_RULES[("general-aptitude", "quantitative-aptitude")],
    ("general-aptitude", "analytical-aptitude"): GATE_EC_RULES[("general-aptitude", "analytical-aptitude")],
    ("general-aptitude", "spatial-aptitude"): GATE_EC_RULES[("general-aptitude", "spatial-aptitude")],
    ("engineering-mathematics", "linear-algebra"): GATE_EC_RULES[("engineering-mathematics", "linear-algebra")],
    ("engineering-mathematics", "calculus"): GATE_EC_RULES[("engineering-mathematics", "calculus")],
    ("engineering-mathematics", "probability-and-statistics"): GATE_EC_RULES[("engineering-mathematics", "probability-and-statistics")],
    ("engineering-mathematics", "numerical-method"): [
        (_rx(r"\b(?:newton[- ]raphson|bisection|secant|regula falsi|trapezoidal|simpson|runge[- ]kutta|euler method|interpolation)\b"), 2.7, "num_kw"),
    ],
    ("discrete-mathematics", "propositional-logic"): [
        (_rx(r"\b(?:tautology|contradiction|quantifier|predicate|first[- ]order|propositional|truth table|implication|modus ponens)\b"), 2.5, "dm_logic_kw"),
    ],
    ("discrete-mathematics", "set-theory"): [(_rx(r"\b(?:subset|power set|cardinality|venn|inclusion[- ]exclusion)\b"), 2.3, "dm_set_kw")],
    ("discrete-mathematics", "relation"): [(_rx(r"\b(?:reflexive|symmetric|transitive|equivalence relation|antisymmetric|poset|hasse)\b"), 2.5, "dm_rel_kw")],
    ("discrete-mathematics", "functions"): [(_rx(r"\b(?:bijective|injective|surjective|one[- ]to[- ]one|onto|pigeonhole)\b"), 2.5, "dm_fn_kw")],
    ("discrete-mathematics", "group-theory"): [(_rx(r"\b(?:abelian|subgroup|lagrange|cyclic group|monoid|semigroup|ring|field|homomorphism)\b"), 2.6, "dm_grp_kw")],
    ("discrete-mathematics", "lattice"): [(_rx(r"\b(?:lattice|lub|glb|join|meet|distributive lattice|boolean lattice)\b"), 2.6, "dm_lat_kw")],
    ("discrete-mathematics", "combination"): [(_rx(r"\b(?:permutation|combination|derangement|generating function|catalan|binomial)\b"), 2.4, "dm_comb_kw")],
    ("discrete-mathematics", "recurrence"): [(_rx(r"\b(?:recurrence|master theorem|fibonacci|characteristic root)\b"), 2.4, "dm_rec_kw")],
    ("discrete-mathematics", "graph-theory"): [(_rx(r"\b(?:chromatic|eulerian|hamiltonian|bipartite|planar|degree of vertex|handshaking|isomorphic|clique|vertex cover|independent set)\b"), 2.6, "dm_graph_kw")],
    ("digital-logic", "boolean-algebra"): GATE_EC_RULES[("digital-circuits", "number-systems-and-boolean-algebra")],
    ("digital-logic", "combinational-circuit"): GATE_EC_RULES[("digital-circuits", "combinational-circuits")],
    ("digital-logic", "sequential-circuit"): GATE_EC_RULES[("digital-circuits", "sequential-circuits")],
    ("digital-logic", "number-system"): [(_rx(r"\b(?:2'?s complement|ieee[- ]?754|floating point|sign[- ]magnitude|hexadecimal|octal|binary representation)\b"), 2.6, "dl_num_kw")],
    ("computer-organization", "cache-memory"): [(_rx(r"\b(?:cache|direct[- ]mapped|set[- ]associative|hit rate|miss penalty|amat|write[- ]back|write[- ]through|tag bits|block offset)\b"), 2.7, "co_cache_kw")],
    ("computer-organization", "pipeline-processor"): [(_rx(r"\b(?:pipeline|speedup|hazard|data hazard|control hazard|structural hazard|forwarding|stall|cpi)\b"), 2.6, "co_pipe_kw")],
    ("computer-organization", "addressing-modes"): [(_rx(r"\b(?:addressing mode|immediate|indirect|indexed|pc[- ]relative|base register|effective address)\b"), 2.6, "co_addr_kw")],
    ("computer-organization", "machine-instruction"): [(_rx(r"\b(?:instruction format|opcode|risc|cisc|instruction length|register|program counter|microinstruction)\b"), 2.4, "co_isa_kw")],
    ("computer-organization", "alu-data-path-and-control-unit"): [(_rx(r"\b(?:control unit|microprogrammed|hardwired|alu|carry look[- ]ahead|booth|restoring division)\b"), 2.5, "co_alu_kw")],
    ("computer-organization", "io-interface"): [(_rx(r"\b(?:dma|direct memory access|cycle stealing|burst mode|programmed i/o|memory[- ]mapped i/o)\b"), 2.6, "co_io_kw")],
    ("computer-organization", "interrupt"): [(_rx(r"\b(?:interrupt|isr|vectored interrupt|daisy chain|polling|maskable)\b"), 2.6, "co_int_kw")],
    ("computer-organization", "memory-chip-design"): [(_rx(r"\b(?:dram|sram|memory chip|refresh|decoder.*memory|ram chip|address lines)\b"), 2.5, "co_mem_kw")],
    ("computer-organization", "secondary-storage"): [(_rx(r"\b(?:seek time|rotational latency|disk|track|sector|cylinder|transfer rate)\b"), 2.5, "co_disk_kw")],
    ("c-programming", "and-pointer"): [(_rx(r"\b(?:pointer|\*[a-z_]|&[a-z_]|malloc|calloc|sizeof|char\s*\*|int\s*\*|printf\(\"%s)\b"), 2.5, "c_ptr_kw")],
    ("c-programming", "function"): [(_rx(r"\b(?:recursion|static\s+int|extern|call by|return\s+|func\(|foo\(|bar\()\b"), 2.3, "c_fn_kw")],
    ("c-programming", "loops"): [(_rx(r"\b(?:for\s*\(|while\s*\(|do\s*\{|break;|continue;)\b"), 2.2, "c_loop_kw")],
    ("c-programming", "conditional-statement"): [(_rx(r"\b(?:switch\s*\(|case\s+\d|if\s*\(.*else)\b"), 2.2, "c_cond_kw")],
    ("c-programming", "arithmetic-operation"): [(_rx(r"\b(?:precedence|associativity|\+\+|--|bitwise|<<|>>|sizeof)\b"), 2.3, "c_arith_kw")],
    ("data-structures", "arrays-and-searching"): [(_rx(r"\b(?:array|bitonic|binary search|linear search|matrix|row[- ]major|column[- ]major|inversion)\b"), 2.4, "ds_arr_kw")],
    ("data-structures", "binary-tree"): [(_rx(r"\b(?:binary tree|preorder|inorder|postorder|leaf node|height of.*tree|traversal)\b"), 2.5, "ds_bt_kw")],
    ("data-structures", "binary-search-tree"): [(_rx(r"\b(?:binary search tree|bst)\b"), 2.7, "ds_bst_kw")],
    ("data-structures", "avl-tree"): [(_rx(r"\b(?:avl|balance factor|rotation)\b"), 2.7, "ds_avl_kw")],
    ("data-structures", "b-tree"): [(_rx(r"\b(?:b-tree|b\+ tree|order of b)\b"), 2.8, "ds_b_kw")],
    ("data-structures", "heap-tree"): [(_rx(r"\b(?:max[- ]heap|min[- ]heap|binary heap|heapify|priority queue)\b"), 2.7, "ds_heap_kw")],
    ("data-structures", "hashing"): [(_rx(r"\b(?:hash|linear probing|quadratic probing|chaining|load factor|collision)\b"), 2.7, "ds_hash_kw")],
    ("data-structures", "stack"): [(_rx(r"\b(?:stack|postfix|prefix|infix|push|pop|lifo)\b"), 2.6, "ds_stack_kw")],
    ("data-structures", "queue"): [(_rx(r"\b(?:queue|circular queue|fifo|enqueue|dequeue)\b"), 2.6, "ds_queue_kw")],
    ("data-structures", "link-list"): [(_rx(r"\b(?:linked list|singly linked|doubly linked|circular linked|next pointer)\b"), 2.7, "ds_ll_kw")],
    ("algorithms", "asymptotic-notation"): [(_rx(r"\b(?:asymptotic|big[- ]o|theta|omega|time complexity|growth rate)\b"), 2.5, "alg_asym_kw")],
    ("algorithms", "recurrence-relation"): [(_rx(r"\b(?:recurrence|master theorem|t\(n\)\s*=)\b"), 2.6, "alg_rec_kw")],
    ("algorithms", "sorting"): [(_rx(r"\b(?:quicksort|quick sort|mergesort|merge sort|insertion sort|selection sort|bubble sort|counting sort|radix sort|heapsort|comparison[- ]based)\b"), 2.7, "alg_sort_kw")],
    ("algorithms", "divide-and-conquer"): [(_rx(r"\b(?:divide and conquer|strassen|karatsuba|median of medians)\b"), 2.6, "alg_dc_kw")],
    ("algorithms", "greedy-technique"): [(_rx(r"\b(?:greedy|huffman|fractional knapsack|activity selection|job sequencing)\b"), 2.6, "alg_greedy_kw")],
    ("algorithms", "dynamic-programming"): [(_rx(r"\b(?:dynamic programming|optimal substructure|overlapping subproblems|0/1 knapsack|longest common subsequence|lcs|matrix chain|floyd[- ]warshall|bellman[- ]ford)\b"), 2.7, "alg_dp_kw")],
    ("algorithms", "graph-traversal"): [(_rx(r"\b(?:bfs|dfs|breadth[- ]first|depth[- ]first|topological sort|strongly connected|articulation point|bridge)\b"), 2.7, "alg_trav_kw")],
    ("algorithms", "minimum-spanning-tree"): [(_rx(r"\b(?:minimum spanning tree|mst|kruskal|prim'?s)\b"), 2.8, "alg_mst_kw")],
    ("algorithms", "shortest-path"): [(_rx(r"\b(?:shortest path|dijkstra|bellman|single[- ]source|all[- ]pairs)\b"), 2.7, "alg_sp_kw")],
    ("theory-of-computation", "finite-automata"): [(_rx(r"\b(?:dfa|nfa|finite automaton|finite automata|moore|mealy|myhill[- ]nerode|minimal dfa)\b"), 2.7, "toc_fa_kw")],
    ("theory-of-computation", "regular-expression"): [(_rx(r"\b(?:regular expression|kleene)\b"), 2.6, "toc_re_kw")],
    ("theory-of-computation", "regular-language"): [(_rx(r"\b(?:regular language|pumping lemma.*regular|closure property.*regular)\b"), 2.6, "toc_rl_kw")],
    ("theory-of-computation", "context-free-grammar"): [(_rx(r"\b(?:cfg|context[- ]free grammar|ambiguous grammar|chomsky normal|greibach|leftmost derivation|parse tree)\b"), 2.7, "toc_cfg_kw")],
    ("theory-of-computation", "context-free-language"): [(_rx(r"\b(?:cfl|context[- ]free language|deterministic context[- ]free|dcfl)\b"), 2.7, "toc_cfl_kw")],
    ("theory-of-computation", "push-down-automata"): [(_rx(r"\b(?:pda|pushdown automat|dpda|npda)\b"), 2.7, "toc_pda_kw")],
    ("theory-of-computation", "turing-machine"): [(_rx(r"\b(?:turing machine|halting problem|tape alphabet)\b"), 2.7, "toc_tm_kw")],
    ("theory-of-computation", "undecidability"): [(_rx(r"\b(?:undecidable|decidable|rice'?s theorem|recursively enumerable|semi[- ]decidable|post correspondence)\b"), 2.7, "toc_undec_kw")],
    ("compiler-design", "lexical-analysis"): [(_rx(r"\b(?:lexical|lexeme|token|scanner)\b"), 2.6, "cd_lex_kw")],
    ("compiler-design", "parsing"): [(_rx(r"\b(?:ll\(1\)|lr\(0\)|slr|lalr|lr\(1\)|first\(|follow\(|shift[- ]reduce|top[- ]down|bottom[- ]up|predictive parser)\b"), 2.8, "cd_parse_kw")],
    ("compiler-design", "syntax-directed-translation"): [(_rx(r"\b(?:syntax[- ]directed|s-attributed|l-attributed|synthesized attribute|inherited attribute)\b"), 2.8, "cd_sdt_kw")],
    ("compiler-design", "intermediate-code-generation"): [(_rx(r"\b(?:three[- ]address code|static single assignment|ssa|quadruple|triple|basic block|control flow graph|live variable|reaching definition)\b"), 2.8, "cd_icg_kw")],
    ("compiler-design", "runtime-environment"): [(_rx(r"\b(?:activation record|static scoping|dynamic scoping|display|access link|control link|garbage collection|parameter passing)\b"), 2.7, "cd_rt_kw")],
    ("operating-system", "cpu-scheduling"): [(_rx(r"\b(?:cpu scheduling|round robin|sjf|srtf|fcfs|turnaround time|waiting time|response time|priority scheduling|preemptive)\b"), 2.7, "os_sched_kw")],
    ("operating-system", "process-synchronization"): [(_rx(r"\b(?:semaphore|mutex|critical section|peterson|producer[- ]consumer|dining philosopher|race condition|test[- ]and[- ]set|monitor)\b"), 2.7, "os_sync_kw")],
    ("operating-system", "deadlock"): [(_rx(r"\b(?:deadlock|banker'?s algorithm|safe state|resource allocation graph|circular wait|hold and wait)\b"), 2.8, "os_dl_kw")],
    ("operating-system", "memory-management"): [(_rx(r"\b(?:virtual memory|page fault|tlb|page table|paging|segmentation|lru|fifo.*page|belady|thrashing|working set|internal fragmentation|external fragmentation)\b"), 2.8, "os_mem_kw")],
    ("operating-system", "file-systems"): [(_rx(r"\b(?:inode|unix file|fat|directory|indirect block|file allocation)\b"), 2.6, "os_fs_kw")],
    ("operating-system", "disk-scheduling"): [(_rx(r"\b(?:disk scheduling|sstf|scan|c-scan|look|head movement)\b"), 2.7, "os_disk_kw")],
    ("operating-system", "process"): [(_rx(r"\b(?:pcb|process state|fork\(\)|zombie|orphan|context switch)\b"), 2.6, "os_proc_kw")],
    ("operating-system", "thread"): [(_rx(r"\b(?:kernel[- ]level thread|user[- ]level thread|multithreading)\b"), 2.6, "os_thr_kw")],
    ("operating-system", "system-call"): [(_rx(r"\b(?:system call|kernel mode|user mode|trap|privileged instruction)\b"), 2.6, "os_sys_kw")],
    ("database-management-system", "er-model"): [(_rx(r"\b(?:er diagram|entity set|weak entity|cardinality|participation constraint)\b"), 2.7, "db_er_kw")],
    ("database-management-system", "normal-form"): [(_rx(r"\b(?:bcnf|1nf|2nf|3nf|4nf|functional dependency|candidate key|closure of|lossless join|dependency preserving)\b"), 2.8, "db_nf_kw")],
    ("database-management-system", "sql"): [(_rx(r"\b(?:sql|select\s+.*from|group by|having|nested query|exists|aggregate)\b"), 2.7, "db_sql_kw")],
    ("database-management-system", "relational-algebra"): [(_rx(r"\b(?:relational algebra|natural join|outer join|division operator|\\bowtie|\\sigma|\\pi)\b"), 2.7, "db_ra_kw")],
    ("database-management-system", "transactions"): [(_rx(r"\b(?:serializability|conflict serializable|view serializable|2pl|two[- ]phase locking|timestamp ordering|acid|dirty read|cascadeless|recoverable|thomas write)\b"), 2.8, "db_tx_kw")],
    ("database-management-system", "file-system"): [(_rx(r"\b(?:b\+[- ]?tree|b[- ]?tree|clustered index|unclustered index|blocking factor|dense index|sparse index)\b"), 2.7, "db_idx_kw")],
    ("computer-network", "data-link-layer"): [(_rx(r"\b(?:stop[- ]and[- ]wait|go[- ]back[- ]n|selective repeat|sliding window|crc|hamming|csma|aloha|ethernet|mac address|arp|bridge|switch|framing|bit stuffing)\b"), 2.7, "cn_dll_kw"),],
    ("computer-network", "network-layer-protocol"): [(_rx(r"\b(?:ipv4|ipv6|subnet|cidr|nat|icmp|rip|ospf|bgp|distance vector|link state|routing table|ttl|fragmentation|longest prefix)\b"), 2.7, "cn_net_kw")],
    ("computer-network", "transport-layer-protocol"): [(_rx(r"\b(?:tcp|udp|three[- ]way handshake|syn|ack|congestion window|slow start|aimd|flow control|rtt|silly window|nagle|port number|socket)\b"), 2.7, "cn_trans_kw")],
    ("computer-network", "application-layer-protocols"): [(_rx(r"\b(?:http|https|dns|smtp|pop3|imap|ftp|dhcp|html|xml|xpath|dtd|jsp|javascript|url|cookie|mime|web server|webpage|web page)\b"), 2.7, "cn_app_kw")],
    ("computer-network", "physical-layer"): [(_rx(r"\b(?:manchester|baud rate|bit rate|shannon capacity|nyquist.*channel|wimax|ieee 802\.16|tdm|fdm|cdma|bandwidth)\b"), 2.5, "cn_phy_kw")],
    ("computer-network", "network-security"): [(_rx(r"\b(?:rsa|diffie[- ]hellman|aes|des|public key|private key|digital signature|firewall|tls|ssl|mac|hash.*crypt|cipher)\b"), 2.7, "cn_sec_kw")],
    ("software-engg", "software-process-and-sdlc"): [(_rx(r"\b(?:waterfall|spiral|agile|scrum|prototype|sdlc|rad|incremental|cmmi|capability maturity|software process)\b"), 2.6, "se_sdlc_kw")],
    ("software-engg", "requirements-and-design"): [(_rx(r"\b(?:cohesion|coupling|dfd|data flow diagram|uml|use case|srs|requirement|modular|architecture|cyclomatic)\b"), 2.6, "se_des_kw")],
    ("software-engg", "testing-and-maintenance"): [(_rx(r"\b(?:black[- ]box|white[- ]box|unit testing|integration testing|regression testing|equivalence partitioning|boundary value|mutation|mc[- ]?cabe|cyclomatic complexity|maintenance)\b"), 2.7, "se_test_kw")],
    ("software-engg", "project-management-and-metrics"): [(_rx(r"\b(?:cocomo|function point|loc|pert|cpm|gantt|effort|person[- ]month|reliability|mtbf|mttf)\b"), 2.7, "se_pm_kw")],
}

SSC_RULES: dict[str, dict[str, list[tuple[re.Pattern[str], float, str]]]] = {
    "quantitative-aptitude": {
        "simplification": [
            (_rx(r"\b(?:simplify|value of|evaluate|bodmas|surds|cube root|square root|decimal|fraction)\b"), 1.8, "qa_simp_kw"),
            (_rx(r"\\sqrt\{|\^\{\d+\}\s*=|\d+\^\{\d+\}"), 1.8, "qa_pow_tex"),
            (_rx(r"^[\s\d\.\+\-\*×÷/=?\(\)\$\^\\frac\{\}]+$"), 2.0, "qa_arith_expr"),
        ],
        "number-system": [
            (_rx(r"\b(?:divisible by|remainder|hcf|lcm|gcd|prime|composite|co-prime|unit digit|natural number|consecutive|perfect square|factors of|square tiles|largest size)\b"), 2.4, "qa_num_kw"),
        ],
        "percentage": [
            (_rx(r"\b(?:percent|%|increased by|decreased by|population|election|votes|passed|failed|expenditure|savings|income)\b"), 2.1, "qa_pct_kw"),
        ],
        "profit-loss": [
            (_rx(r"\b(?:cost price|selling price|marked price|profit|loss|discount|cp|sp|mp|dishonest|gain)\b"), 2.5, "qa_pl_kw"),
        ],
        "simple-compound-interest": [
            (_rx(r"\b(?:simple interest|compound interest|rate of interest|per annum|compounded|principal|installment|amount becomes)\b"), 2.6, "qa_si_ci_kw"),
        ],
        "ratio-proportion": [
            (_rx(r"\b(?:ratio|proportion|mean proportional|third proportional|fourth proportional|ages|present age|coins of)\b"), 2.3, "qa_ratio_kw"),
            (_rx(r"[a-z]\s*:\s*[a-z]\s*=|\d+\s*:\s*\d+\s*:\s*\d+"), 2.5, "qa_ratio_colon"),
        ],
        "average": [
            (_rx(r"\b(?:average|mean weight|mean marks|innings|runs|consecutive.*average)\b"), 2.4, "qa_avg_kw"),
        ],
        "mixture-alligation": [
            (_rx(r"\b(?:mixture|alligation|milk and water|acid and water|alloy|concentration|replaced by water)\b"), 2.6, "qa_mix_kw"),
        ],
        "partnership": [
            (_rx(r"\b(?:partnership|invested|business|capital.*months|share of profit)\b"), 2.6, "qa_part_kw"),
        ],
        "time-work": [
            (_rx(r"\b(?:days to complete|alone can do|together can do|efficiency|men and women|boys and girls|wages|work in \d+ days)\b"), 2.5, "qa_tw_kw"),
        ],
        "pipes-cisterns": [
            (_rx(r"\b(?:pipe|cistern|tank|fill.*hours|empty.*hours|leak|inlet|outlet)\b"), 2.7, "qa_pipe_kw"),
        ],
        "time-speed-distance": [
            (_rx(r"\b(?:speed|km/h|km/hr|m/s|train|platform|overtakes|crossing|relative speed|stops for|reaches late|reaches early)\b"), 2.4, "qa_tsd_kw"),
        ],
        "boats-streams": [
            (_rx(r"\b(?:boat|stream|upstream|downstream|still water|current speed|rower)\b"), 2.8, "qa_boat_kw"),
        ],
        "algebra": [
            (_rx(r"\b(?:x\s*\+\s*1/x|polynomial|quadratic|roots of|linear equations|system of equations|algebraic|factor)\b"), 2.4, "qa_alg_kw"),
            (_rx(r"\b[a-z]\s*[+-]\s*[a-z]\s*=|x\^\{?[23]\}?|[ab]\^\{?[23]\}?"), 2.3, "qa_alg_sym"),
        ],
        "coordinate-geometry": [
            (_rx(r"\b(?:intercept|slope|coordinates|collinear|midpoint|distance between points|equation of.*line|quadrant)\b"), 2.6, "qa_coord_kw"),
        ],
        "geometry": [
            (_rx(r"\b(?:triangle|circle|chord|tangent|secant|quadrilateral|parallelogram|rhombus|trapezium|cyclic|angle|bisector|incentre|circumcentre|centroid|orthocentre|similar triangles|congruent|polygon|diagonal)\b"), 2.5, "qa_geom_kw"),
        ],
        "mensuration": [
            (_rx(r"\b(?:area|perimeter|circumference|volume|surface area|curved surface|total surface|sphere|hemisphere|cylinder|cone|cuboid|cube|prism|pyramid|frustum|radius|diameter|melted and recast|rectangular)\b"), 2.5, "qa_mens_kw"),
        ],
        "trigonometry": [
            (_rx(r"(?:\\(?:sin|cos|tan|cot|sec|cosec)\b|\b(?:sin|cos|tan|cot|sec|cosec)(?:\b|\d|[A-Zθ])|\\theta|radian|trigonometric)"), 2.6, "qa_trig_kw"),
        ],
        "height-distance": [
            (_rx(r"\b(?:angle of elevation|angle of depression|shadow|tower|lighthouse|ladder|kite)\b"), 2.8, "qa_hd_kw"),
        ],
        "data-interpretation": [
            (_rx(r"\b(?:table|bar graph|pie chart|line graph|histogram|study the following|given graph|given chart|given table)\b"), 2.5, "qa_di_kw"),
        ],
    },
    "reasoning": {
        "analogy": [
            (_rx(r"(?:::|is related to|same way as|same relationship|select the option that is related)"), 2.4, "rs_ana_kw"),
        ],
        "odd-one-out": [
            (_rx(r"\b(?:odd one out|does not belong|different from|not follow the same|odd letter|odd number|three of the following four)\b"), 2.7, "rs_ooo_kw"),
        ],
        "series": [
            (_rx(r"(?:\b(?:missing number|question mark|complete the series|next term|wrong term|letter-cluster series|number series|replace the)\b|,\s*\?|\s\?\s*$)"), 2.4, "rs_ser_kw"),
        ],
        "coding-decoding": [
            (_rx(r"\b(?:code language|coded as|written as|in that code|decoding)\b"), 2.7, "rs_code_kw"),
        ],
        "blood-relations": [
            (_rx(r"\b(?:father|mother|brother|sister|uncle|aunt|nephew|niece|cousin|son-in-law|daughter-in-law|husband|wife|paternal|maternal|A\s*[+\-×÷@#%&]\s*B means)\b"), 2.7, "rs_blood_kw"),
        ],
        "direction-sense": [
            (_rx(r"\b(?:north|south|east|west|left turn|right turn|clockwise|anticlockwise|turns to|facing|shortest distance.*starting point)\b"), 2.5, "rs_dir_kw"),
        ],
        "order-ranking": [
            (_rx(r"\b(?:from the left|from the right|top to bottom|heavier than|taller than|older than|scored more|rank|row of \d+ students)\b"), 2.6, "rs_rank_kw"),
        ],
        "seating-arrangement": [
            (_rx(r"\b(?:sitting around|circular table|facing the centre|facing north|sitting in a row|immediate left|immediate right|adjacent to)\b"), 2.7, "rs_seat_kw"),
        ],
        "syllogism": [
            (_rx(r"\b(?:statements?:.*conclusions?:|all [a-z]+ are [a-z]+|some [a-z]+ are|no [a-z]+ is|neither conclusion|only conclusion)\b"), 2.8, "rs_syl_kw"),
        ],
        "statement-assumption": [
            (_rx(r"\b(?:assumption|argument|course of action|assertion\s*\(a\)|reason\s*\(r\)|inference|most appropriate|most suitable|appropriate response|co-worker|issues/disputes/problem)\b"), 2.6, "rs_assump_kw"),
        ],
        "arithmetic-reasoning": [
            (_rx(r"\b(?:travels at a speed|distance will it cover|ages of|present age|ratio of|legs and heads|total number of)\b"), 2.4, "rs_arith_kw"),
        ],
        "venn-diagram": [
            (_rx(r"\b(?:venn diagram|best represents the relationship)\b"), 2.8, "rs_venn_kw"),
        ],
        "mathematical-operations": [
            (_rx(r"\b(?:interchanging|signs|symbols|equation|correct|stands for|denotes|mathematical signs|\+\s*and\s*-|÷\s*and\s*×)\b"), 2.7, "rs_math_kw"),
        ],
        "calendar-clock": [
            (_rx(r"\b(?:calendar|day of the week|leap year|monday|tuesday|wednesday|thursday|friday|saturday|sunday|clock|hour hand|minute hand)\b"), 2.7, "rs_cal_kw"),
        ],
        "dice-cubes": [
            (_rx(r"\b(?:dice|die|cube|opposite face|faces of a cube|painted cube)\b"), 2.7, "rs_dice_kw"),
        ],
        "counting-figures": [
            (_rx(r"\b(?:how many triangles|how many squares|how many rectangles|how many straight lines|number of triangles)\b"), 2.8, "rs_cnt_kw"),
        ],
        "figure-completion": [
            (_rx(r"\b(?:complete the pattern|embedded|figure series|next figure|paper folded|unfolded|punched)\b"), 2.5, "rs_fig_kw"),
        ],
        "mirror-water-image": [
            (_rx(r"\b(?:mirror image|water image|mirror is placed)\b"), 2.8, "rs_mir_kw"),
        ],
        "word-formation": [
            (_rx(r"\b(?:english dictionary|alphabetical order|meaningful word|letters of the word|cannot be formed|can be formed)\b"), 2.7, "rs_word_kw"),
        ],
    },
    "general-awareness": {
        "polity-constitution": [
            (_rx(r"\b(?:constitution|article \d+|amendment|fundamental right|fundamental duty|directive principle|parliament|lok sabha|rajya sabha|president of india|prime minister|supreme court|high court|governor|panchayati raj|election commission|writ|schedule|citizenship|preamble|cabinet|niti aayog|attorney general|comptroller)\b"), 2.6, "ga_pol_kw"),
        ],
        "history": [
            (_rx(r"\b(?:harappa|indus valley|vedic|maurya|ashoka|gupta|mughal|akbar|aurangzeb|babur|delhi sultanate|maratha|british|east india|revolt of 1857|gandhi|congress|swadeshi|quit india|non[- ]cooperation|civil disobedience|viceroy|governor[- ]general|dynasty|battle of|treaty of|freedom struggle|satyagraha|sikh guru|khalsa|1699|empire|ancient|medieval)\b"), 2.5, "ga_hist_kw"),
        ],
        "geography": [
            (_rx(r"\b(?:river|tributary|mountain|pass|plateau|island|peninsula|monsoon|climate|soil|atmosphere|troposphere|stratosphere|latitude|longitude|equator|tropic of|ocean|strait|canal|dam|national park|biosphere|wildlife sanctuary|earthquake|volcano|mineral|coal|iron ore|crop|kharif|rabi|continent|desert|lake|earth|moon)\b"), 2.4, "ga_geo_kw"),
        ],
        "economics": [
            (_rx(r"\b(?:gdp|gnp|nnp|national income|rbi|reserve bank|repo rate|reverse repo|inflation|deflation|fiscal|monetary policy|budget|tax|gst|five[- ]year plan|poverty|unemployment|balance of payments|sebi|nabard|microfinance|demand|supply|elasticity|monopoly|oligopoly|per capita|census|sex ratio|literacy rate|sez|cooperative)\b"), 2.5, "ga_eco_kw"),
        ],
        "physics": [
            (_rx(r"\b(?:si unit|newton|joule|watt|ohm|ampere|volt|pascal|hertz|refraction|reflection|lens|mirror|gravity|velocity|acceleration|momentum|thermodynamics|frequency|wavelength|magnetic|electricity|nuclear|radioactive|sound wave|weight.*earth|weight.*moon)\b"), 2.3, "ga_phy_kw"),
        ],
        "chemistry": [
            (_rx(r"\b(?:atomic number|periodic table|acid|base|ph value|alkali|halogen|noble gas|alloy|brass|bronze|oxidation|reduction|carbon|hydrocarbon|polymer|bleaching powder|baking soda|washing soda|gypsum|plaster of paris|chemical formula|valency|isotope|catalyst)\b"), 2.4, "ga_chem_kw"),
        ],
        "biology": [
            (_rx(r"\b(?:cell|mitochondria|ribosome|nucleus|dna|rna|chromosome|gene|pleiotropy|photosynthesis|chlorophyll|vitamin|deficiency|disease|bacteria|virus|fungus|protozoa|blood|hemoglobin|heart|kidney|liver|pancreas|insulin|hormone|enzyme|xylem|phloem|kingdom|taxonomy|ecosystem|food chain|carnivore|translocation)\b"), 2.5, "ga_bio_kw"),
        ],
        "art-culture": [
            (_rx(r"\b(?:dance|classical dance|bharatanatyam|kathak|kathakali|odissi|manipuri|kuchipudi|sattriya|mohiniyattam|folk dance|festival|fair|temple|architecture|sculpture|painting|music|instrument|tabla|sitar|flute|shehnai|sarod|santoor|raga|ghazal|unesco|heritage|padma|ustad|pandit)\b"), 2.6, "ga_art_kw"),
        ],
        "sports": [
            (_rx(r"\b(?:cricket|football|hockey|badminton|tennis|olympic|asian games|commonwealth|world cup|fifa|ipl|chess|boxing|wrestling|shooting|athletics|gold medal|silver medal|trophy|cup|stadium|grand slam|bcci)\b"), 2.6, "ga_spt_kw"),
        ],
        "awards-honours": [
            (_rx(r"\b(?:bharat ratna|padma vibhushan|padma bhushan|padma shri|nobel prize|jnanpith|sahitya akademi|dadasaheb phalke|arjuna award|khel ratna|dronacharya|grammy|oscar|booker|magsaysay)\b"), 2.7, "ga_awd_kw"),
        ],
        "books-authors": [
            (_rx(r"\b(?:autobiography|biography|book\b|novel|authored by|written by|penned by)\b"), 2.4, "ga_book_kw"),
        ],
        "schemes-government": [
            (_rx(r"\b(?:yojana|scheme|mission|abhiyan|pradhan mantri|pm[- ]|ayushman|ujjwala|jan dhan|swachh bharat|mgnrega|startup india|make in india|skill india|launched.*ministry)\b"), 2.6, "ga_sch_kw"),
        ],
        "science-technology": [
            (_rx(r"\b(?:isro|nasa|drdo|satellite|missile|rocket|pslv|gslv|chandrayaan|mangalyaan|supercomputer|artificial intelligence|ai model|cyber|protocol|http|cpu|ram|browser|operating system|national science day)\b"), 2.5, "ga_tech_kw"),
        ],
        "international-organisations": [
            (_rx(r"\b(?:united nations|unesco|unicef|who|imf|world bank|wto|brics|saarc|asean|g20|g7|nato|headquarters|international court|asian development bank)\b"), 2.6, "ga_org_kw"),
        ],
        "current-affairs": [
            (_rx(r"\b(?:appointed as|chief minister|governor of|hosted by|military exercise|2022|2023|2024|2025|2026|summit|index|ranking)\b"), 1.9, "ga_ca_kw"),
        ],
    },
    "english": {
        "voice": [
            (_rx(r"\b(?:passive voice|active voice|active form|passive form|active to passive|passive to active|change the voice)\b"), 3.0, "en_voice_kw"),
        ],
        "narration": [
            (_rx(r"\b(?:indirect speech|direct speech|direct voice|indirect voice|direct to indirect|indirect to direct|reported speech|narration)\b"), 3.0, "en_narr_kw"),
        ],
        "synonyms": [
            (_rx(r"\b(?:synonym|similar in meaning|nearest in meaning|same meaning)\b"), 2.8, "en_syn_kw"),
        ],
        "antonyms": [
            (_rx(r"\b(?:antonym|opposite in meaning)\b"), 2.8, "en_ant_kw"),
        ],
        "idioms-phrases": [
            (_rx(r"\b(?:idiom|proverb|phrase)\b"), 2.7, "en_idm_kw"),
        ],
        "one-word-substitution": [
            (_rx(r"\b(?:one[- ]word|substitute for the given|group of words)\b"), 2.8, "en_ows_kw"),
        ],
        "spelling": [
            (_rx(r"\b(?:correctly spelt|incorrectly spelt|misspelt|spelling)\b"), 2.9, "en_spl_kw"),
        ],
        "error-spotting": [
            (_rx(r"\b(?:grammatical error|segment which contains|no error|error spotting)\b"), 2.8, "en_err_kw"),
        ],
        "sentence-improvement": [
            (_rx(r"\b(?:improve the underlined|substitute the underlined|no improvement|no substitution|underlined segment|bracketed part)\b"), 2.8, "en_imp_kw"),
        ],
        "para-jumbles": [
            (_rx(r"\b(?:jumbled|correct order|meaningful paragraph|rearrange|PQRS|ABCD)\b"), 2.7, "en_pj_kw"),
        ],
        "cloze-test": [
            (_rx(r"\b(?:some words have been deleted|cloze|blank no\.?|passage.*fill)\b"), 2.8, "en_cloze_kw"),
        ],
        "reading-comprehension": [
            (_rx(r"\b(?:read the given passage|according to the passage|tone of the passage|author of the passage)\b"), 2.8, "en_rc_kw"),
        ],
        "fill-in-the-blanks": [
            (_rx(r"\b(?:fill in the blank|appropriate word to fill|_____)\b"), 2.2, "en_fib_kw"),
        ],
        "homonyms-confusables": [
            (_rx(r"\b(?:homonym|homophone|confusable)\b"), 2.8, "en_hom_kw"),
        ],
    },
}


def _score_rules(
    text: str,
    rules: dict[Any, list[tuple[re.Pattern[str], float, str]]],
) -> tuple[Any, float, str]:
    """Return (best_key, confidence 0..1, evidence_str) or (None, 0.0, 'no_match')."""
    scores: dict[Any, float] = {}
    hits: dict[Any, list[str]] = {}
    for key, patterns in rules.items():
        total = 0.0
        matched_labels: list[str] = []
        for pat, weight, label in patterns:
            matches = pat.findall(text)
            if matches:
                # Diminishing returns for repeated hits of same pattern
                total += weight * (1.0 + 0.25 * min(len(matches) - 1, 3))
                matched_labels.append(f"{label}x{len(matches)}")
        if total > 0:
            scores[key] = total
            hits[key] = matched_labels

    if not scores:
        return None, 0.0, "no_rule_match"

    ranked = sorted(scores.items(), key=lambda kv: (-kv[1], str(kv[0])))
    best_key, best_score = ranked[0]
    second_score = ranked[1][1] if len(ranked) > 1 else 0.0
    margin = best_score - second_score

    # Calibrate deterministic confidence in [0.45, 0.96]
    # Single strong match (~2.5) with clean margin (>=1.5) -> ~0.85 (>= 0.75 VERIFIED)
    raw_conf = 0.42 + 0.14 * min(best_score, 4.0) + 0.06 * min(margin, 2.0)
    confidence = round(max(0.40, min(0.96, raw_conf)), 3)
    evidence = f"score={best_score:.2f},margin={margin:.2f},hits={'+'.join(hits[best_key])}"
    return best_key, confidence, evidence


def _combined_text(row: dict[str, str]) -> str:
    parts = [
        row.get("question_text", ""),
        row.get("option_A", ""),
        row.get("option_B", ""),
        row.get("option_C", ""),
        row.get("option_D", ""),
        row.get("option_E", ""),
        row.get("solution_text", ""),
    ]
    return "\n".join(p for p in parts if p)


def _strip_botany_zoology_prefix(slug: str) -> str:
    if slug.startswith("botany-"):
        return slug[len("botany-"):]
    if slug.startswith("zoology-"):
        return slug[len("zoology-"):]
    return slug


def classify_row(
    exam_slug: str,
    raw_subject: str,
    raw_chapter: str,
    row: dict[str, str],
) -> dict[str, Any]:
    """Deterministically classify a raw CSV row into canonical taxonomy."""
    text = _combined_text(row)
    fine_topic = (row.get("topic") or "").strip()
    raw_subtopic = (row.get("subtopic") or "").strip()

    # 1. Mixed-paper GATE EC (2,310 rows)
    if exam_slug == "gate-ec" and raw_subject == "full-exam-papers":
        best, conf, ev = _score_rules(text, GATE_EC_RULES)
        if best is not None:
            subj, chap = best
            return {
                "examSlug": exam_slug,
                "subjectSlug": subj,
                "chapterSlug": chap,
                "topicSlug": _slugify_or_none(fine_topic),
                "subtopicSlug": _clean_subtopic_slug(raw_subtopic),
                "isPrimary": True,
                "confidence": conf,
                "method": "RULE",
                "evidence": f"gate_ec_mixed_paper({raw_chapter}):{ev}",
                "status": "VERIFIED" if conf >= 0.75 else "PENDING",
                "branchTag": None,
            }
        # Fallback if no keyword matched
        return {
            "examSlug": exam_slug,
            "subjectSlug": "electronic-devices",
            "chapterSlug": "unclassified-review",
            "topicSlug": _slugify_or_none(fine_topic),
            "subtopicSlug": _clean_subtopic_slug(raw_subtopic),
            "isPrimary": True,
            "confidence": 0.35,
            "method": "RULE",
            "evidence": f"gate_ec_mixed_paper({raw_chapter}):fallback_unclassified",
            "status": "PENDING",
            "branchTag": None,
        }

    # 2. Mixed-paper GATE DA (130 rows)
    if exam_slug == "gate-da" and raw_subject == "full-exam-papers":
        best, conf, ev = _score_rules(text, GATE_DA_RULES)
        if best is not None:
            subj, chap = best
            return {
                "examSlug": exam_slug,
                "subjectSlug": subj,
                "chapterSlug": chap,
                "topicSlug": _slugify_or_none(fine_topic),
                "subtopicSlug": _clean_subtopic_slug(raw_subtopic),
                "isPrimary": True,
                "confidence": conf,
                "method": "RULE",
                "evidence": f"gate_da_mixed_paper({raw_chapter}):{ev}",
                "status": "VERIFIED" if conf >= 0.75 else "PENDING",
                "branchTag": None,
            }
        return {
            "examSlug": exam_slug,
            "subjectSlug": "machine-learning",
            "chapterSlug": "unclassified-review",
            "topicSlug": _slugify_or_none(fine_topic),
            "subtopicSlug": _clean_subtopic_slug(raw_subtopic),
            "isPrimary": True,
            "confidence": 0.35,
            "method": "RULE",
            "evidence": f"gate_da_mixed_paper({raw_chapter}):fallback_unclassified",
            "status": "PENDING",
            "branchTag": None,
        }

    # 3. GATE DA canonical subject consolidation (programming-in-python / data-structures / algorithms)
    if exam_slug == "gate-da" and raw_subject in {"programming-in-python", "data-structures", "algorithms"}:
        ch_map = {
            "programming-in-python": "python-programming",
            "data-structures": "data-structures",
            "algorithms": "algorithms",
        }
        return {
            "examSlug": exam_slug,
            "subjectSlug": "programming-data-structures-algorithms",
            "chapterSlug": ch_map[raw_subject],
            "topicSlug": _slugify_or_none(fine_topic),
            "subtopicSlug": _clean_subtopic_slug(raw_subtopic),
            "isPrimary": True,
            "confidence": 1.0,
            "method": "SOURCE_METADATA",
            "evidence": f"gate_da_pdsa_canonical:{raw_subject}",
            "status": "VERIFIED",
            "branchTag": None,
        }

    # 4. Web Technology Only for ISRO CSE (26 rows in gate-cse)
    if exam_slug == "gate-cse" and raw_subject == "web-technology-only-for-isro-cse":
        # Check GATE CSE rules (chiefly computer-network / application-layer-protocols, physical-layer, compiler-design)
        best, conf, ev = _score_rules(text, GATE_CSE_RULES)
        if best is not None:
            subj, chap = best
            return {
                "examSlug": exam_slug,
                "subjectSlug": subj,
                "chapterSlug": chap,
                "topicSlug": _slugify_or_none(fine_topic) or "web-technologies",
                "subtopicSlug": _clean_subtopic_slug(raw_subtopic),
                "isPrimary": True,
                "confidence": max(conf, 0.78),
                "method": "RULE",
                "evidence": f"web_tech_isro_reclassified:{ev}",
                "status": "VERIFIED",
                "branchTag": None,
            }
        return {
            "examSlug": exam_slug,
            "subjectSlug": "computer-network",
            "chapterSlug": "application-layer-protocols",
            "topicSlug": "web-technologies",
            "subtopicSlug": _clean_subtopic_slug(raw_subtopic),
            "isPrimary": True,
            "confidence": 0.76,
            "method": "RULE",
            "evidence": "web_tech_isro_default_app_layer",
            "status": "VERIFIED",
            "branchTag": None,
        }

    # 5. Map raw subject to canonical subject
    subj = RAW_SUBJECT_ALIASES.get(raw_subject, raw_subject)
    branch_tag = raw_subject if raw_subject in {"botany", "zoology"} else None

    # 6. Handle `other` in SSC
    if exam_slug.startswith("ssc-") and raw_chapter == "other":
        subj_rules = SSC_RULES.get(subj, {})
        best_chap, conf, ev = _score_rules(text, subj_rules)
        if best_chap is not None and (subj, best_chap) in CHAPTER_LOOKUP:
            return {
                "examSlug": exam_slug,
                "subjectSlug": subj,
                "chapterSlug": best_chap,
                "topicSlug": _slugify_or_none(fine_topic),
                "subtopicSlug": _clean_subtopic_slug(raw_subtopic),
                "isPrimary": True,
                "confidence": conf,
                "method": "RULE",
                "evidence": f"ssc_other_reclassified:{ev}",
                "status": "VERIFIED" if conf >= 0.75 else "PENDING",
                "branchTag": branch_tag,
            }
        return {
            "examSlug": exam_slug,
            "subjectSlug": subj,
            "chapterSlug": "unclassified-review",
            "topicSlug": _slugify_or_none(fine_topic),
            "subtopicSlug": _clean_subtopic_slug(raw_subtopic),
            "isPrimary": True,
            "confidence": 0.35,
            "method": "RULE",
            "evidence": "ssc_other_fallback_unclassified",
            "status": "PENDING",
            "branchTag": branch_tag,
        }

    # 7. Handle `general-core-topics` or cross-subject glitch chapters in GATE EC / DA / CSE
    if raw_chapter == "general-core-topics" or (subj, raw_chapter) in GATE_GLITCH_CHAPTERS:
        rule_bank = (
            GATE_EC_RULES
            if exam_slug == "gate-ec"
            else GATE_DA_RULES
            if exam_slug == "gate-da"
            else GATE_CSE_RULES
        )
        # Filter to the known subject first for higher precision
        same_subj_rules = {k: v for k, v in rule_bank.items() if k[0] == subj}
        best, conf, ev = _score_rules(text, same_subj_rules)
        if best is not None and best in CHAPTER_LOOKUP:
            return {
                "examSlug": exam_slug,
                "subjectSlug": best[0],
                "chapterSlug": best[1],
                "topicSlug": _slugify_or_none(fine_topic),
                "subtopicSlug": _clean_subtopic_slug(raw_subtopic),
                "isPrimary": True,
                "confidence": conf,
                "method": "RULE",
                "evidence": f"core_or_glitch_reclassified({raw_chapter}):{ev}",
                "status": "VERIFIED" if conf >= 0.75 else "PENDING",
                "branchTag": branch_tag,
            }
        return {
            "examSlug": exam_slug,
            "subjectSlug": subj,
            "chapterSlug": "unclassified-review",
            "topicSlug": _slugify_or_none(fine_topic),
            "subtopicSlug": _clean_subtopic_slug(raw_subtopic),
            "isPrimary": True,
            "confidence": 0.35,
            "method": "RULE",
            "evidence": f"core_or_glitch_fallback({raw_chapter})",
            "status": "PENDING",
            "branchTag": branch_tag,
        }

    # 8. Direct canonical chapter lookup (including botany/zoology merge & aliases)
    canon_chap = _strip_botany_zoology_prefix(raw_chapter)
    canon_chap = RAW_CHAPTER_ALIASES.get((subj, canon_chap), canon_chap)

    if (subj, canon_chap) in CHAPTER_LOOKUP:
        return {
            "examSlug": exam_slug,
            "subjectSlug": subj,
            "chapterSlug": canon_chap,
            "topicSlug": _slugify_or_none(fine_topic),
            "subtopicSlug": _clean_subtopic_slug(raw_subtopic),
            "isPrimary": True,
            "confidence": 1.0,
            "method": "SOURCE_METADATA",
            "evidence": f"source_chapter_url:{raw_subject}/{raw_chapter}",
            "status": "VERIFIED",
            "branchTag": branch_tag,
        }

    raise ValueError(f"Unmapped canonical chapter: exam={exam_slug} raw_subject={raw_subject}->{subj} raw_chapter={raw_chapter}->{canon_chap}")


def _slugify_or_none(val: str) -> str | None:
    val = val.strip()
    if not val:
        return None
    slug = re.sub(r"[^a-z0-9]+", "-", val.lower()).strip("-")
    return slug[:80] if slug else None


def _clean_subtopic_slug(raw_subtopic: str) -> str | None:
    s = raw_subtopic.strip()
    if not s or re.fullmatch(r"Level\s+L[123]", s, re.IGNORECASE):
        return None
    s = re.sub(r"\s*\(L[123]\)\s*$", "", s, flags=re.IGNORECASE).strip()
    return _slugify_or_none(s)


def extract_source_difficulty(raw_subtopic: str) -> str | None:
    """Extract L1/L2/L3 from subtopic into EASY/MEDIUM/HARD; return None when absent."""
    m = re.search(r"\bL([123])\b", raw_subtopic or "")
    if not m:
        return None
    return {"1": "EASY", "2": "MEDIUM", "3": "HARD"}[m.group(1)]


def expected_time_sec(exam_slug: str, question_type: str) -> int:
    exam = EXAM_BY_SLUG[exam_slug]
    return int(exam["expectedTimeSecByType"].get(question_type, 90))


# ---------------------------------------------------------------------------
# 7. Build Canonical Taxonomy JSON (exams, subjects, chapters, examSubjects, examSyllabusNodes)
# ---------------------------------------------------------------------------

def build_canonical_taxonomy() -> dict[str, Any]:
    exam_subjects: list[dict[str, Any]] = []
    syllabus_nodes: list[dict[str, Any]] = []

    for exam in EXAMS:
        e_slug = exam["slug"]
        specs = EXAM_SUBJECTS_SPEC[e_slug]
        for s_order, (s_slug, weight_pct) in enumerate(specs, start=1):
            subj_obj = SUBJECT_BY_SLUG[s_slug]
            exam_subjects.append({
                "examSlug": e_slug,
                "subjectSlug": s_slug,
                "displayNameEn": subj_obj["nameEn"],
                "displayNameHi": subj_obj["nameHi"],
                "sortOrder": s_order,
                "weightagePct": weight_pct,
                "active": True,
            })
            subj_node_id = f"{e_slug}::{s_slug}"
            syllabus_nodes.append({
                "nodeId": subj_node_id,
                "examSlug": e_slug,
                "parentNodeId": None,
                "nodeType": "SUBJECT",
                "subjectSlug": s_slug,
                "chapterSlug": None,
                "topicSlug": None,
                "titleEn": subj_obj["nameEn"],
                "titleHi": subj_obj["nameHi"],
                "officialCode": f"{e_slug.upper()}-{s_order:02d}",
                "sortOrder": s_order,
                "weightagePct": weight_pct,
                "active": True,
            })

            subj_chapters = [c for c in CHAPTERS if c["subjectSlug"] == s_slug]
            for c_order, ch in enumerate(subj_chapters, start=1):
                ch_node_id = f"{e_slug}::{s_slug}::{ch['slug']}"
                syllabus_nodes.append({
                    "nodeId": ch_node_id,
                    "examSlug": e_slug,
                    "parentNodeId": subj_node_id,
                    "nodeType": "CHAPTER",
                    "subjectSlug": s_slug,
                    "chapterSlug": ch["slug"],
                    "topicSlug": None,
                    "titleEn": ch["nameEn"],
                    "titleHi": ch["nameHi"],
                    "officialCode": f"{e_slug.upper()}-{s_order:02d}-{c_order:02d}",
                    "sortOrder": c_order,
                    "weightagePct": None,
                    "active": True,
                })

    # Sanity assertions: 100% EN & HI names, no forbidden legacy slugs
    for e in EXAMS:
        assert e["nameEn"] and e["nameHi"], f"Missing bilingual name on exam {e['slug']}"
    for s in SUBJECTS:
        assert s["nameEn"] and s["nameHi"], f"Missing bilingual name on subject {s['slug']}"
        assert s["slug"] not in {"gate-ec-mixed", "gate-da-mixed", "web-technology-only-for-isro-cse"}
    for c in CHAPTERS:
        assert c["nameEn"] and c["nameHi"], f"Missing bilingual name on chapter {c['subjectSlug']}/{c['slug']}"
        assert c["slug"] not in {"general-core-topics", "other", "question"}
        assert not c["slug"].startswith("botany-") and not c["slug"].startswith("zoology-")
        assert not re.fullmatch(r"gate-(?:ec|da)-\d{4}(?:-set-\d+)?", c["slug"])

    return {
        "version": "v5",
        "exams": [
            {
                "slug": e["slug"],
                "nameEn": e["nameEn"],
                "nameHi": e["nameHi"],
                "category": e["category"],
                "sortOrder": e["sortOrder"],
                "defaultMarks": e["defaultMarks"],
                "defaultNegativeMarks": e["defaultNegativeMarks"],
                "expectedTimeSecByType": e["expectedTimeSecByType"],
                "active": e["active"],
            }
            for e in EXAMS
        ],
        "subjects": [
            {"slug": s["slug"], "nameEn": s["nameEn"], "nameHi": s["nameHi"], "sortOrder": idx}
            for idx, s in enumerate(SUBJECTS, start=1)
        ],
        "chapters": CHAPTERS,
        "examSubjects": exam_subjects,
        "examSyllabusNodes": syllabus_nodes,
    }


def write_canonical_taxonomy(out_path: Path = DEFAULT_OUT) -> dict[str, Any]:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    taxonomy = build_canonical_taxonomy()
    out_path.write_text(json.dumps(taxonomy, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return taxonomy


if __name__ == "__main__":
    tax = write_canonical_taxonomy()
    print(
        f"Wrote {DEFAULT_OUT}: exams={len(tax['exams'])}, subjects={len(tax['subjects'])}, "
        f"chapters={len(tax['chapters'])}, examSubjects={len(tax['examSubjects'])}, "
        f"syllabusNodes={len(tax['examSyllabusNodes'])}"
    )
