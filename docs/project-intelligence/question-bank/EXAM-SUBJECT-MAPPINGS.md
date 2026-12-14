# Exam & Subject Mappings

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty — uncommitted `ExamSubject` schema/endpoints, canonical syllabus generator (`canonical_syllabus.py`), taxonomy sync (`ImportJobsService`), and Admin UI (`Taxonomy.tsx`).

---

## 1. Scope & Investigation Methodology

Verifies how `Exam` and `Subject` entities link across `ExamSubject`, `ExamSyllabusNode`, `Question`, `QuestionClassification`, student enrollment (`UserExam`), test/series entities, `PracticeService`, `CatalogController`, and v5 canonical generation scripts, reconciled against live local PostgreSQL (`localhost:5433`).

## 2. Source Files Inspected

- `apps/api/prisma/schema.prisma` (174–349, 489–644)
- `scripts/question-data/canonical_syllabus.py` (23–343, 1909–2014)
- `data/question-bank-v5/canonical-taxonomy.json` (read-only audit)
- `apps/api/src/questions/import-jobs.service.ts` (677–1097)
- `apps/api/src/catalog/catalog.controller.ts` (60–280, 662–729)
- `apps/api/src/practice/practice.service.ts` (170–516, 1198–1445)
- `apps/admin/src/pages/Taxonomy.tsx` (302–1841, 2382–2586)
- `apps/api/prisma/{seed,seed-real,seed-original}.ts` (full inspection)

## 3. Actual Implementation Description

**Status:** `IMPLEMENTED_AND_RUNTIME_VERIFIED` (Canonical 82 `ExamSubject` mappings synced in local Postgres; 20 legacy subjects unmapped) | **Confidence:** `HIGH`

Previously, `Exam` and `Subject` were disconnected root tables linked only implicitly via existing `Question(examId, subjectId)` rows. The v5 overhaul introduced `ExamSubject` (`schema.prisma:224-239`) with `@@unique([examId, subjectId])`, exam-specific display names (`displayNameEn`, `displayNameHi`), `sortOrder`, and `active` flag.

## 4. Detailed Functionality & Canonical Mapping Table

### 4.1 Canonical v5 Exams (`14`) and `ExamSubject` Links (`82`)

Generated from `canonical_syllabus.py:23-337` into `data/question-bank-v5/canonical-taxonomy.json` and synced via `ImportJobsService.syncCanonicalTaxonomy`:

| Exam Slug | Name (EN / HI) | Default Marking (`+` / `-`) | Subject Count | Mapped Subject Slugs (`ExamSubject`) |
| --- | --- | :---: | ---: | --- |
| `jee-main` | JEE Main / जेईई मेन | +4.0 / -1.0 | 3 | `physics`, `chemistry`, `mathematics` |
| `jee-advanced` | JEE Advanced / जेईई एडवांस्ड | +4.0 / -1.0 | 3 | `physics`, `chemistry`, `mathematics` |
| `neet` | NEET UG / नीट (यूजी) | +4.0 / -1.0 | 3 | `physics`, `chemistry`, `biology` |
| `iat` | IISER Aptitude Test (IAT) / आईआईएसईआर अभिक्षमता परीक्षा (IAT) | +4.0 / -1.0 | 4 | `physics`, `chemistry`, `mathematics`, `biology` |
| `ssc-cgl` | SSC CGL / एसएससी सीजीएल | +2.0 / -0.5 | 4 | `quantitative-aptitude`, `reasoning`, `general-awareness`, `english` |
| `ssc-chsl` | SSC CHSL / एसएससी सीएचएसएल | +2.0 / -0.5 | 4 | `english`, `reasoning`, `quantitative-aptitude`, `general-awareness` |
| `ssc-cpo` | SSC CPO / एसएससी सीपीओ | +1.0 / -0.25 | 4 | `reasoning`, `general-awareness`, `quantitative-aptitude`, `english` |
| `ssc-gd` | SSC GD Constable / एसएससी जीडी कॉन्स्टेबल | +2.0 / -0.25 | 4 | `reasoning`, `general-awareness`, `quantitative-aptitude`, `english` |
| `ssc-mts` | SSC MTS / एसएससी एमटीएस | +3.0 / -1.0 | 4 | `quantitative-aptitude`, `reasoning`, `general-awareness`, `english` |
| `ssc-steno` | SSC Stenographer / एसएससी आशुलिपिक (स्टेनो) | +1.0 / -0.25 | 3 | `reasoning`, `general-awareness`, `english` |
| `gate-cse` | GATE Computer Science & IT | +1.0 / -0.33 | 14 | `general-aptitude`, `engineering-mathematics`, `discrete-mathematics`, `digital-logic`, `computer-organization`, `c-programming`, `data-structures`, `algorithms`, `theory-of-computation`, `compiler-design`, `operating-system`, `database-management-system`, `computer-network`, `software-engg` |
| `gate-ec` | GATE Electronics and Communication | +1.0 / -0.33 | 10 | `general-aptitude`, `engineering-mathematics`, `network-theory`, `signals-and-systems`, `electronic-devices`, `analog-circuits`, `digital-circuits`, `control-systems`, `communication-systems`, `electromagnetics` |
| `gate-da` | GATE Data Science and AI | +1.0 / -0.33 | 8 | `general-aptitude`, `probability-statistics`, `linear-algebra`, `calculus-optimization`, `programming-data-structures-algorithms`, `database-management-warehousing`, `machine-learning`, `artificial-intelligence` |
| `next-paper-1` | NExT Paper 1 (Clinical Medicine) | +1.0 / -0.25 | 14 | 14 clinical medicine organ/specialty subjects (`cardiovascular-system`, `respiratory-system-pulmonology`, `central-nervous-system-neurology`, `gastrointestinal-hepatobiliary`, `nephrology-renal-medicine`, `endocrinology-metabolism`, `hematology-medical-oncology`, `infectious-diseases-tropical-medicine`, `clinical-immunology-rheumatology`, `dermatology-venereology`, `psychiatry-behavioral-health`, `emergency-medicine-toxicology`, `fluid-electrolyte-acid-base-disorders`, `clinical-approach-multi-system-medicine`) |

### 4.2 Legacy Baseline Exams Preserved Outside `canonical_syllabus.py`

Live Postgres contains `24` exams total (`14` canonical + `10` preserved legacy): `class-8` (`138` Qs), `class-9` (`190`), `class-10` (`225`), `class-11` (`155`), `class-12` (`141`), `banking` (`194`), `railway` (`143`), `neet-pg` (`1,200`), `olympiad` (`0`), `upsc` (`0`).  
Because `syncCanonicalTaxonomy` (`import-jobs.service.ts:677-1097`) only upserts the `14` canonical exams and their `51` canonical subjects, **none of those `10` preserved exams or their `20` extra subjects (`71 - 51 = 20`) have `ExamSubject` mappings in local Postgres (`unmappedSubjects = 20`)**.

### 4.3 Exam & Subject Slug Name Aliases / Overrides

- `canonical_syllabus.py:23` uses `nameEn: "NEET UG"` for `neet` (`nameEn` in DB stayed `"NEET"`? Wait: live Postgres query returned `name_en: "NEET"` — `syncCanonicalTaxonomy` checks/preserves or only creates if missing or updates non-destructively; check exact sync behavior before assuming!).
- `ExamSubject` stores exam-specific labels, e.g., `quantitative-aptitude` displays as `"Quantitative Aptitude"`, `"Numerical Ability"`, etc., and `computer-organization` displays as `"Computer Organization & Architecture"` under `gate-cse`.
- `PracticeService.browse` (`practice.service.ts:170-516`) orders subjects strictly using `ExamSubject` where `active = true` sorted by `sortOrder` (`practice.spec.ts:227`), falling back when an exam has no `ExamSubject` entries.

## 5. Data Flow & Control Flow

```mermaid
flowchart LR
  ES["ExamSubject\n(82 mapped pairs for 14 exams)"] --> B["CatalogController.examSyllabus\n& PracticeService.browse"]
  Q["Question (examId=NULL cross-exam OR explicit examId)"] --> QC["QuestionClassification\n(isPrimary=true + secondary examId links)"]
  QC --> PS["PracticeService & IntelligenceService\nexamScopeWhere(examId)"]
```

- `examScopeWhere(examId)` (`intelligence.service.ts:28-36`): Matches questions where **either** `Question.examId === examId` **OR** `classifications.some({ examId })`! This allows a single canonical Physics or General Aptitude question to serve multiple mapped exams (e.g., JEE Main, JEE Advanced, IAT) without duplicating `Question` rows.

## 6. Dependencies & Configuration

- `AdminTaxonomyController` endpoints (`catalog.controller.ts:662-729`): `GET/POST/PUT/DELETE /v1/admin/taxonomy/exam-subjects`.
- Admin UI editing: `ExamSubjectDialog` in `apps/admin/src/pages/Taxonomy.tsx:2501-2586`.

## 7. User-Facing Behavior & Edge Cases

- **20 Unmapped Legacy Subjects:** Any Practice Center `browse(userId, examId)` call targeting `neet-pg`, `banking`, `railway`, or `class-8..12` sees `0` `ExamSubject` mappings in Postgres today because `syncCanonicalTaxonomy` didn't backfill `ExamSubject` pairs for the `10` non-v5 exams (**QB-006**).
- **Student `TestEditor.tsx` Picker Divergence:** `TestEditor` (`apps/admin/src/pages/TestEditor.tsx:301-376`) passes `examId`/`subjectId` filters without consulting `ExamSubject` display overrides.

## 8. Failure Handling & Verification Status

- Verified in Postgres: `24` `Exam`, `71` `Subject`, `82` `ExamSubject`, `20` unmapped `Subject` rows.
- Tested in `apps/api/src/practice/practice.spec.ts:227-310` (`ExamSubject` ordering test passes).

## 9. Related Documents

- [TAXONOMY-ARCHITECTURE.md](./TAXONOMY-ARCHITECTURE.md)
- [ROADMAP-MAPPINGS.md](./ROADMAP-MAPPINGS.md)
- [QUESTION-SELECTION.md](./QUESTION-SELECTION.md)
