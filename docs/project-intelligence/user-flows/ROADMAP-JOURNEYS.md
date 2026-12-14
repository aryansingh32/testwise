# Roadmap User Journeys (Gap & Reality Verification)

- **Title:** Learning Roadmaps User Journey Verification & Syllabus/Readiness Alternatives
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Verification Status:** `NOT_IMPLEMENTED` (Literal student/API Learning Roadmaps do not exist anywhere in `apps/mobile`, `apps/api`, or `apps/api/prisma/schema.prisma`; underlying `ExamSyllabusNode` tree and `IntelligenceService.examIntelligence` readiness engine are `BACKEND_ONLY`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document explicitly audits whether any student-facing Roadmap user journey, API, or database model exists in Testwise, and documents the closest adjacent implemented structures (`ExamSyllabusNode` in `CatalogController`, `IntelligenceService.examIntelligence` in `PracticeController`, and Store `SUBJECT_PATHWAYS` section in `StoreService`).

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/mobile/src/lib/routes.ts` | 2 | 1–2 |
| `apps/mobile/src/app/(tabs)/_layout.tsx` | 58 | 1–58 |
| `apps/mobile/src/app/(tabs)/home.tsx` | 952 | 1–952 |
| `apps/api/src/catalog/catalog.controller.ts` | 858 | 1–300 (full file verified prior) |
| `apps/api/src/practice/intelligence.service.ts` | 1192 | 526–925 |
| `apps/api/src/store/store.service.ts` | 1721 | 101–114 |
| `packages/shared/src/schemas.ts` | 571 | 145–170 |
| `docs/project-intelligence/question-bank/ROADMAP-MAPPINGS.md` | 92 | 1–92 (cross-check only) |

*(Also verified via repo-wide search across `apps/api/src/`, `apps/mobile/src/`, `apps/admin/src/`, and `packages/shared/src/`: zero `Roadmap` Prisma models, controllers, services, or Expo routes exist.)*

---

## 2. Actual Implementation Description

1. **Literal Student Learning Roadmaps (`NOT_IMPLEMENTED`, `Confidence: HIGH`, Finding `LRN-003`):**
   - There is **no** `Roadmap`, `RoadmapStep`, `UserRoadmapProgress`, or sequential study-plan milestone table in `apps/api/prisma/schema.prisma`.
   - There is **no** `/v1/roadmaps` controller or service in `apps/api/src/`.
   - `STUDENT_ROUTES` (`apps/mobile/src/lib/routes.ts:2`) and `(tabs)/_layout.tsx` contain **zero** roadmap screens, milestone timelines, or syllabus progress checklists.

2. **Closest Adjacent Backend Capabilities (Unwired in Mobile):**
   - **Official Exam Syllabus Tree (`BACKEND_ONLY` for students, `IMPLEMENTED_SOURCE_VERIFIED` in Admin):** `CatalogController.examSyllabus()` (`GET /v1/catalog/exams/:slug/syllabus`, `catalog.controller.ts:70-278`) returns `ExamSubject` + `Chapter` + `Topic` + `Subtopic` hierarchies plus custom admin-authored `ExamSyllabusNode` trees (`parentId`, `nodeType`, `officialCode`, `weightagePercent`, live published question counts). `apps/mobile` only calls `GET /v1/catalog/exams` (`auth: false`) and **never calls** `GET /v1/catalog/exams/:slug/syllabus`.
   - **Exam Readiness & Priority Gap Engine (`BACKEND_ONLY`):** `IntelligenceService.examIntelligence()` (`GET /v1/practice/exams/:examId/intelligence`, `intelligence.service.ts:538-924`) computes a readiness band (`NOT_READY | BUILDING | COMPETITIVE | EXAM_READY`), `syllabusCoveragePercent`, `frequentlyTestedChapters`, `topicWeightage` with `priorityGapScore`, and top 5 `highYieldFocus` topics — effectively the analytical engine needed to prioritize a study plan, but never fetched by `apps/mobile`.
   - **Store "Exam & Subject Pathways" Shelf (`IMPLEMENTED_SOURCE_VERIFIED`):** `StoreService` (`store.service.ts:112`) includes a merchandising section titled `'Exam & Subject Pathways'` (`key: 'SUBJECT_PATHWAYS'`), which is a horizontal Store shelf of `TestSeries` cards rather than a curriculum roadmap.

---

## 3. Target User Journey Gap Map

```mermaid
flowchart LR
    Target["Expected Roadmap Journey"] --> S1["1. View Exam Syllabus & Weightage"]
    S1 --> S2["2. Inspect Current Readiness & Topic Mastery"]
    S2 --> S3["3. Follow Sequenced Milestones / Daily Tasks"]
    S3 --> S4["4. Launch Guided Topic Practice / Mock Checkpoint"]

    S1 -.->|"BACKEND_ONLY: GET /v1/catalog/exams/:slug/syllabus"| Cat["CatalogController (Unconsumed by Mobile)"]
    S2 -.->|"BACKEND_ONLY: GET /v1/practice/exams/:examId/intelligence"| Intel["IntelligenceService (Unconsumed by Mobile)"]
    S3 -.->|"NOT_IMPLEMENTED: No model, API, or UI"| Gap["Missing Roadmap State & Milestones"]
    S4 -.->|"BACKEND_ONLY / BROKEN: PracticeModule unwired"| Pract["PracticeService (LRN-001)"]
```

---

## 4. What Happens When Students Look for Guided Progression Today

- On **Onboarding (`onboarding.tsx`):** Students pick `audience` (`SCHOOL` or `EXAM`) and optional `examIds`, `targetYear`, and `dailyGoalQuestions`. These influence Home's daily question progress bar (`home.tsx:492`), Store recommendations (`StoreService`), and tournament sort ordering (`cms.controller.ts:185-188`), **not** a structured syllabus roadmap.
- On **Home (`home.tsx`):** Students see `ContinueCard` (resuming an open `Attempt` or enrolled `TestSeries`), `LearningProgress` (`answeredToday / dailyGoalQuestions` + XP level), `DAILY_MISSIONS`, and `Exams` tiles (which filter Tournaments in `/arena?exam={id}`).
- On **Store (`store.tsx`):** Students can browse series filtered by exam or subject, including any series listed under the `SUBJECT_PATHWAYS` shelf (`store.service.ts:112`).

---

## 5. Known Limitations & Gaps

- **`LRN-003` (`NOT_IMPLEMENTED` Literal Roadmaps & `BACKEND_ONLY` Syllabus/Intelligence):** No user-facing roadmap journey exists. Before any roadmap UI can work, a product choice is required between:
  1. Generating read-only guided paths dynamically from `GET /v1/catalog/exams/:slug/syllabus` + `GET /v1/practice/exams/:examId/intelligence` + `PracticeController` sessions, **or**
  2. Introducing persisted `Roadmap` / `RoadmapNode` / `UserRoadmapProgress` tables if admin-curated multi-week schedules or locked stage progression are needed.

---

## 6. Related Documents

- [ROADMAP-ENGINE.md](../learning/ROADMAP-ENGINE.md)
- [PRACTICE-JOURNEYS.md](./PRACTICE-JOURNEYS.md)
- [LEARNING-JOURNEYS.md](./LEARNING-JOURNEYS.md)
- [MASTERY-AND-PROGRESS.md](../learning/MASTERY-AND-PROGRESS.md)
