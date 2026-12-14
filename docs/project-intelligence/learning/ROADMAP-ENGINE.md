# Roadmap Engine (Gap Analysis & Syllabus Infrastructure)

- **Title:** Roadmap Engine Audit: Absence of Persisted Roadmaps vs ExamSyllabusNode & Readiness Intelligence
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Verification Status:** `NOT_IMPLEMENTED` (Zero `Roadmap` models, state machines, or student routes exist; `ExamSyllabusNode` tree and `examIntelligence` exist as `BACKEND_ONLY` building blocks — `LRN-003`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document records the engineering verification of learning roadmaps across `apps/api/prisma/schema.prisma`, `apps/api/src/`, `packages/shared/src/`, and `apps/mobile/src/`.

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/api/prisma/schema.prisma` | 3217 | 310–345, 421–467, 843–954 |
| `apps/api/src/catalog/catalog.controller.ts` | 858 | 1–300 |
| `apps/api/src/practice/intelligence.service.ts` | 1192 | 526–925 |
| `packages/shared/src/schemas.ts` | 571 | 145–170 |
| `apps/mobile/src/lib/routes.ts` | 2 | 1–2 |
| `docs/project-intelligence/question-bank/ROADMAP-MAPPINGS.md` | 92 | 1–92 (cross-check) |

---

## 2. Actual Implementation Description

1. **No `Roadmap` Engine Exists (`NOT_IMPLEMENTED`, `Confidence: HIGH`, `LRN-003`):**
   - Searching the entire codebase (`schema.prisma`, `apps/api/src`, `apps/mobile/src`, `apps/admin/src`, `packages/shared`) confirms there are **zero** models, enums, services, controllers, or mobile screens implementing a `Roadmap`, curriculum sequence, milestone gating, prerequisite unlock DAG, or step-completion state for students.

2. **Existing Curriculum & Readiness Primitives (`BACKEND_ONLY` for Students):**
   - **`ExamSyllabusNode` & `GET /v1/catalog/exams/:slug/syllabus` (`catalog.controller.ts:70-278`, `schema.prisma:314-342`):**
     - Supports nested `parentId` hierarchy with `nodeType` (`SUBJECT | CHAPTER | TOPIC | SUBTOPIC`), `officialCode`, `weightagePercent` (`0..100`), `sortOrder`, `active`, and links to `subjectId`, `chapterId`, `topicId`, `subtopicId`.
     - Computes live Postgres `GROUPING SETS` counts of `APPROVED` + `publishEligible` questions (including verified multi-exam `QuestionClassification` mappings) per subject, chapter, topic, and subtopic (`catalog.controller.ts:85-133`), rolling child sums up `ExamSyllabusNode` trees (`lines 242-269`).
     - Authored in Admin (`apps/admin/src/pages/Taxonomy.tsx`) via `/v1/admin/taxonomy/*`; **never consumed by `apps/mobile`**.
   - **`IntelligenceService.examIntelligence()` (`intelligence.service.ts:538-924`):**
     - Joins `ExamSyllabusNode.weightagePercent`, PYQ frequencies (`QuestionSource`), and `UserTopicMastery` to rank `highYieldFocus` topics (`priorityGapScore`) and track `syllabusCoveragePercent` + `readiness.band` (`NOT_READY | BUILDING | COMPETITIVE | EXAM_READY`).
   - **`QuestionRelation` Graph (`schema.prisma:729-744`):**
     - Encodes directed pedagogical edges (`PREREQUISITE`, `PROGRESSIVE`, `SIMILAR`, `SAME_CONCEPT_DIFFERENT_PATTERN`) consumed by `relatedQuestions()` and `recommendNextQuestion()`, NOT a macro-level exam roadmap.

---

## 3. Data Structures Comparison

| Required for a True Roadmap Engine | Current Status in Repo | Where Equivalent Primitive Exists |
|---|---|---|
| Curriculum hierarchy + exam weightage | `IMPLEMENTED_SOURCE_VERIFIED` (`BACKEND_ONLY` to student) | `ExamSyllabusNode` (`schema.prisma:314-342`), `CatalogController.examSyllabus` (`catalog.controller.ts:70-278`) |
| Per-topic student mastery & SM-2 schedule | `IMPLEMENTED_AND_TEST_VERIFIED` (`BACKEND_ONLY` to student) | `UserTopicMastery` (`schema.prisma:843-877`), `IntelligenceService` |
| High-yield focus / priority gap scoring | `IMPLEMENTED_AND_TEST_VERIFIED` (`BACKEND_ONLY` to student) | `IntelligenceService.examIntelligence` (`intelligence.service.ts:538-924`) |
| Ordered study milestones / checkpoints / phase locks | `NOT_IMPLEMENTED` | Missing from schema, API, and mobile |
| Persisted user roadmap progress / target schedule pacing | `NOT_IMPLEMENTED` | Only scalar `User.targetYear` & `dailyGoalQuestions` exist |
| Mobile Roadmap UI | `NOT_IMPLEMENTED` | Absent from `STUDENT_ROUTES` (`apps/mobile/src/lib/routes.ts:2`) |

---

## 4. Known Limitations

- **`LRN-003`:** Students cannot view a syllabus tree, topic mastery checklist, or guided multi-week roadmap anywhere in `apps/mobile`. Even `GET /v1/catalog/exams/:slug/syllabus` and `GET /v1/practice/exams/:examId/intelligence` have zero mobile callers.

---

## 5. Related Documents

- [ROADMAP-JOURNEYS.md](../user-flows/ROADMAP-JOURNEYS.md)
- [PRACTICE-ENGINE.md](./PRACTICE-ENGINE.md)
- [MASTERY-AND-PROGRESS.md](./MASTERY-AND-PROGRESS.md)
- [ROADMAP-MAPPINGS.md](../question-bank/ROADMAP-MAPPINGS.md)
