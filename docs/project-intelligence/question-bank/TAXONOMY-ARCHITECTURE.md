# Taxonomy Architecture (5-Level Hybrid Syllabus Hierarchy)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty — uncommitted taxonomy schema, `CatalogController`/`AdminTaxonomyController`, `canonical_syllabus.py`, `ImportJobsService.syncCanonicalTaxonomy`, and `apps/admin/src/pages/Taxonomy.tsx`.

---

## 1. Scope & Investigation Methodology

End-to-end audit of Testwise's 5-level taxonomy architecture across Prisma schema, migration DDL, canonical Python generator, Node CLI/API taxonomy sync, catalog API endpoints, and the Admin Taxonomy UI, verified against live local PostgreSQL row counts.

## 2. Source Files Inspected

- `apps/api/prisma/schema.prisma` (174–349, 489–644)
- `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/migration.sql` (139–236, 466–480, 495–497)
- `apps/api/src/catalog/catalog.controller.ts` (1–858)
- `apps/api/src/questions/import-jobs.service.ts` (466–474, 677–1097)
- `apps/api/src/questions/questions.service.ts` (1013–1163, 1394–1590)
- `scripts/question-data/canonical_syllabus.py` (1–2014)
- `apps/admin/src/pages/Taxonomy.tsx` (1–2857)
- `packages/shared/src/schemas.ts` (103–171)

## 3. Actual Implementation Description

**Status:** `IMPLEMENTED_AND_RUNTIME_VERIFIED` (Backend API, DB & Sync) / `IMPLEMENTED_SOURCE_VERIFIED` (Admin UI) | **Confidence:** `HIGH`

Testwise implements a **dual-layer hybrid taxonomy**:
1. **Canonical Structural Entities (`Exam` → `Subject` → `Chapter` → `Topic` → `Subtopic`):** Shared canonical entities (`schema.prisma:179-305`) where `Chapter` (`@@unique([subjectId, slug])`), `Topic` (`@@unique([subjectId, slug])`, optional `chapterId`), and `Subtopic` (`@@unique([topicId, slug])`) provide globally normalized slugs reusable across exams.
2. **Exam-Specific Overlay (`ExamSubject`, `ExamSyllabusNode`, `QuestionClassification`):**
   - `ExamSubject` (`schema.prisma:224-239`) binds subjects to exams with optional exam-specific display names (`displayNameEn`, `displayNameHi`), ordering (`sortOrder`), and `active` flag (`@@unique([examId, subjectId])`).
   - `ExamSyllabusNode` (`schema.prisma:314-342`) defines an arbitrary-depth per-exam syllabus tree via recursive `parentId` self-relation (`ExamSyllabusHierarchy`), typed by `SyllabusNodeType` (`SUBJECT | CHAPTER | TOPIC | SUBTOPIC`), carrying optional `officialCode`, `weightagePercent`, and links back to canonical `subjectId`/`chapterId`/`topicId`/`subtopicId`.
   - `QuestionClassification` (`schema.prisma:614-644`) decouples question-to-syllabus membership from the single `Question.{examId,subjectId,chapterId,topicId,subtopicId}` fast-filter columns so one question can hold 1 primary classification + N secondary cross-exam classifications (e.g., JEE Main + JEE Advanced + IAT) with `confidence`, `method` (`SOURCE_METADATA|RULE|AI|HUMAN`), `evidence`, and verification `status`.

```mermaid
flowchart TD
  E["Exam (24 rows)"] --> ES["ExamSubject (82 rows)"]
  S["Subject (71 rows; 20 unmapped)"] --> ES
  S --> CH["Chapter (477 rows)\nunique(subjectId, slug)"]
  CH --> TP["Topic (2,673 rows)\nunique(subjectId, slug)"]
  TP --> ST["Subtopic (828 rows)\nunique(topicId, slug)"]
  E --> ESN["ExamSyllabusNode (1,239 rows)\nparentId self-tree + weightagePercent"]
  S -. "links" .- ESN
  CH -. "links" .- ESN
  TP -. "links" .- ESN
  ST -. "links" .- ESN
  Q["Question (83,420)\nprimary inline FKs"] --> QC["QuestionClassification (81,152)\nprimary + cross-exam secondary"]
  ESN -. "optional syllabusNodeId" .- QC
```

## 4. Detailed Functionality

### 4.1 Canonical Taxonomy Generator (`scripts/question-data/canonical_syllabus.py`)
- Defines `14` v5 exams (`EXAMS`, lines `23-192`), `51` canonical subjects (`SUBJECTS`, `201-266`), `82` `ExamSubject` specs (`EXAM_SUBJECTS_SPEC`, `272-337`), `477` `Chapter`s (`RAW_CHAPTERS`, `344-928`), and `1,239` `ExamSyllabusNode`s across `data/question-bank-v5/canonical-taxonomy.json`.
- **Non-destructive coexistence:** Pre-v5 school classes (`class-8`..`class-12`), `banking`, `railway`, `neet-pg`, `upsc`, and `olympiad` plus their `20` extra subjects (primarily NEET-PG clinical subjects) remain intact in local Postgres (`24` exams, `71` subjects, `2,673` topics, `828` subtopics total).

### 4.2 Idempotent Sync (`ImportJobsService.syncCanonicalTaxonomy`)
- Implemented at `apps/api/src/questions/import-jobs.service.ts:677-1097`:
  1. Upserts `Exam` and `Subject` (`findUnique` by `slug`, updates `nameHi` / metadata without wiping curated fields).
  2. Upserts `ExamSubject` pairs by `(examId, subjectId)`.
  3. Upserts `Chapter` rows by `(subjectId, slug)`.
  4. Reconstructs missing `Topic` rows by `(subjectId, slug)` attaching `chapterId`.
  5. Reconstructs `Subtopic` rows by `(topicId, slug)`.
  6. Upserts `ExamSyllabusNode` strictly in level order (`SUBJECT` → `CHAPTER` → `TOPIC` → `SUBTOPIC`, lines `997-1091`) resolving parent node IDs cleanly.

### 4.3 Public & Admin API Endpoints (`catalog.controller.ts`)
- **Public (`CatalogController`, lines `60-280`):**
  - `GET /v1/catalog/exams` (`64-68`): active exams ordered by `sortOrder`, `nameEn`.
  - `GET /v1/catalog/exams/:slug/syllabus` (`70-280`): returns `{ exam, examSubjects, syllabusNodes }` with recursive children tree (`buildNodeTree`), `approvedQuestionCount` per node (filtering `status: 'APPROVED'`), and `subjects` tree built directly from `ExamSubject`, `Chapter`, `Topic`, `Subtopic` (**note:** does NOT filter on `publishEligible: true`! See Known Limitations).
- **Admin (`AdminTaxonomyController`, `v1/admin/taxonomy/*`, lines `292-858`):**
  - `GET /v1/admin/taxonomy` (`300-309`): flat exams + subjects + topics.
  - `GET /v1/admin/taxonomy/tree` (`311-426`): full 5-level tree (`exams` w/ `examSubjects`, `subjects` -> `chapters` -> `topics` -> `subtopics`, plus per-node question counts via `groupBy` on `subjectId`, `chapterId`, `topicId`, `subtopicId`).
  - Full CRUD endpoints for `exams`, `subjects`, `chapters`, `topics`, `subtopics`, `exam-subjects`, and `syllabus-nodes` (`428-857`), protected by `@AdminRoles('SUPER_ADMIN', 'CONTENT_ADMIN')` / read roles and audited via `AuditService` + Prisma `P2002`/`P2003` guard (`uniqueGuard`, `281-290`).

### 4.4 Admin UI (`apps/admin/src/pages/Taxonomy.tsx`)
- Two-tab workbench (`'canonical'` 5-level tree + `'syllabus'` per-exam `ExamSubject` & recursive `ExamSyllabusNode` editor) with inline create/edit/delete `<dialog>` forms, Hindi completeness badges (`HindiStatusPill`), question-count deep links (`questionFilterLink`), and weightage % editing.

## 5. Data Flow & Control Flow

- **Question Creation/Edit (`QuestionsService.syncExtendedRelations`, lines `1425-1590`):** Ensures primary inline taxonomy (`examId, subjectId, chapterId, topicId, subtopicId`) and secondary `classifications[]` stay synchronized in a single transaction, validating that `chapter.subjectId === q.subjectId`, `topic.subjectId === q.subjectId`, and `subtopic.topicId === q.topicId` (`assertRefs`, lines `1394-1423`).
- **Admin Bulk Reclassify (`QuestionsService.bulkClassify`, lines `1013-1163`):** Reassigns primary `Question` taxonomy columns AND updates/inserts the primary `QuestionClassification` row (`method: 'HUMAN'`, `status: 'VERIFIED'`) inside one transaction.

## 6. Dependencies & Configuration

- Depends on `canonical-taxonomy.json` (`canonical_syllabus.py:17`) for bulk sync, `@testwise/shared` Zod schemas (`examSchema`, `subjectSchema`, `chapterSchema`, `topicSchema`, `subtopicSchema`, `examSubjectSchema`, `examSyllabusNodeSchema` in `schemas.ts:103-170`), and `AuditService`.

## 7. User-Facing Behavior & Edge Cases

- **`Topic` uniqueness constraint:** `Topic` has `@@unique([subjectId, slug])` (legacy pre-v5 constraint), NOT `@@unique([chapterId, slug])`. Consequently, `QuestionsService.assertRefs` & `ImportJobsService` cannot create two identically slugged topics in different chapters of the same subject.
- **Public syllabus `approvedQuestionCount` bug:** `CatalogController.examSyllabus` (`catalog.controller.ts:86-97`) groups approved question counts filtering ONLY `{ examId: exam.id, status: 'APPROVED' }` without `publishEligible: true`, and `AdminTaxonomyController.tree` (`catalog.controller.ts:311-426`) counts ALL questions including `DRAFT`. By contrast, `PracticeService.browse` (`practice.service.ts:170-516`) properly enforces `PUBLISHED_QUESTION_WHERE` (`status: 'APPROVED', publishEligible: true`).

## 8. Failure Handling

- `AdminTaxonomyController` converts Prisma `P2002` into `ConflictException` and `P2003` into `BadRequestException` (`uniqueGuard`, lines `281-290`), preventing orphaned deletes while allowing non-destructive `onDelete: SetNull` on optional hierarchy links.
- Deleting a parent `ExamSyllabusNode` sets children's `parentId = NULL` (`onDelete: SetNull`, `schema.prisma:338`), promoting them to root nodes rather than cascading deletes.

## 9. Verification Status

- `ImportJobsService.syncCanonicalTaxonomy` & taxonomy refs unit-tested in `apps/api/src/questions/import-jobs.spec.ts` (included in `7 suites, 75/75 passed`).
- Live Postgres confirms `24` `Exam`, `71` `Subject`, `82` `ExamSubject`, `477` `Chapter`, `2,673` `Topic`, `828` `Subtopic`, and `1,239` `ExamSyllabusNode` rows (`2026-12-11`).

## 10. Known Limitations

1. **Legacy Baseline Missing Secondary Classifications & `ExamSubject` Mappings:** `20` legacy subjects (`71 - 51`) have zero `ExamSubject` entries in Postgres (`unmappedSubjects = 20`).
2. **Pending Fallback Bucket (`8,013` rows):** Over `8k` `QuestionClassification` rows point to `chapter.slug = 'unclassified-review'` with `status = 'PENDING'` (mostly `SSC` / `GATE` questions lacking regex hits).
3. **`AdminTaxonomyController.updateChapter` / `updateTopic` Cascade:** Changing a `Topic.subjectId` checks consistency cleanly (`catalog.controller.ts:550-583`), though re-linking large chapters does not automatically update secondary `QuestionClassification.syllabusNodeId`.

## 11. Related Documents

- [EXAM-SUBJECT-MAPPINGS.md](./EXAM-SUBJECT-MAPPINGS.md)
- [ROADMAP-MAPPINGS.md](./ROADMAP-MAPPINGS.md)
- [CLASSIFICATION-AND-DEDUPLICATION.md](./CLASSIFICATION-AND-DEDUPLICATION.md)
- [QUESTION-SCHEMA.md](./QUESTION-SCHEMA.md)
