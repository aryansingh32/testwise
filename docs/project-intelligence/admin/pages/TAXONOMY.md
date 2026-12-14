# Admin Page: Taxonomy & Exam Syllabus (`TaxonomyPage`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present)
- **Route(s):** `/taxonomy` ([`apps/admin/src/main.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/main.tsx))
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

## Scope & Investigation Methodology

Line-by-line inspection of all 2,857 lines of [`Taxonomy.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Taxonomy.tsx) and all 858 lines of [`CatalogController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/catalog/catalog.controller.ts#L60-L279) & [`AdminTaxonomyController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/catalog/catalog.controller.ts#L292-L858).

## Source Files Inspected

| File | Total Lines | Inspected Ranges | Symbols Covered |
| --- | --- | --- | --- |
| [`apps/admin/src/pages/Taxonomy.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Taxonomy.tsx) | 2,857 | 1-580, 581-1160, 1161-1740, 1741-2320, 2321-2857 | `TaxonomyPage`, `TopicRowItem`, `HindiStatusPill`, `SubjectDialog`, `ChapterDialog`, `TopicDialog`, `SubtopicDialog`, `ExamDialog`, `ExamSubjectDialog`, `SyllabusNodeDialog`, `NativeDialog` |
| [`apps/api/src/catalog/catalog.controller.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/catalog/catalog.controller.ts) | 858 | 1-280, 280-580, 581-858 | `CatalogController`, `AdminTaxonomyController` |

## Actual Implementation & Detailed Functionality

### Dual Workspace Tabs & Permissions
- **Access:** Requires `content.read` (`Permission.CONTENT_READ`) to view; `writable = can('content.write')` ([`Taxonomy.tsx:304`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Taxonomy.tsx#L304)) gates all create, edit, quick-Hindi, and delete buttons (`POST/PUT/DELETE` endpoints require `Permission.CONTENT_WRITE`).
- **Tab 1 (`canonical`): Canonical Hierarchy** (`Subject -> Chapter -> Topic -> Subtopic`) ([`Taxonomy.tsx:697-1154`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Taxonomy.tsx#L697-L1154)).
- **Tab 2 (`syllabus`): Exam Syllabus Builder** (`Exam`, `ExamSubject` mappings, and recursive `ExamSyllabusNode` tree) ([`Taxonomy.tsx:1155-1687`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Taxonomy.tsx#L1155-L1687)).

### Tab 1: Canonical Hierarchy (`canonical`)
- **Primary Data Source:** `GET /v1/admin/taxonomy/tree` ([`catalog.controller.ts:311-425`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/catalog/catalog.controller.ts#L311-L425)), returning all `exams`, nested `subjects -> chapters -> topics -> subtopics` plus `ungroupedTopics`, `examSubjects`, and aggregated `questionCount` / `publishEligibleCount` computed via `UNION` over primary columns and non-`REJECTED` `QuestionClassification` rows.
- **Bilingual Coverage Strip:** Counts Hindi coverage across Subjects, Chapters, Topics, and Subtopics (`hindiSummary`), showing `100% Bilingual` or `{N} missing Hindi` badge + `Missing Hindi only` filter toggle (`onlyMissingHindi`) and 1-click `Add Hindi` pills (`HindiStatusPill`) that open the edit modal focused on `nameHi` ([`Taxonomy.tsx:270-300,383-420,700-727`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Taxonomy.tsx#L700-L727)).
- **Left Rail (`Subjects`):** Searchable subject list (`subjectSearch`) + `+ Add` / `New Subject`.
- **Right Pane (`Chapters -> Topics -> Subtopics`):**
  - Search (`detailSearch`), `Expand all` / `Collapse all`, `Questions` deep-link (`/questions?subjectId=...`), `+ Chapter`, `+ Topic`, `Edit Subject`, `Delete Subject`.
  - Expandable Chapter rows (`#sortOrder`, description, topic count, question count, `/questions` deep-link, `+ Topic`, `Edit`, `Delete`).
  - Expandable `TopicRowItem` (`[1842-1989]`), highlighting `unclassified-review` with a `Review Bucket` badge, nested Subtopics, and inline `+ Subtopic` / `Edit` / `Delete`.
  - Dedicated **Ungrouped Topics** section for topics where `chapterId === null` ([`Taxonomy.tsx:1084-1148`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Taxonomy.tsx#L1084-L1148)).
- **CRUD Dialogs:** `SubjectDialog`, `ChapterDialog`, `TopicDialog`, `SubtopicDialog` auto-generate lowercase URL slugs from `nameEn` until `slug` is manually edited (`slugify`). Deletions invoke `NativeDialog` confirmation and surface `409 Conflict` if foreign keys (`P2003`) are still referenced by questions/tests ([`catalog.controller.ts:281-289`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/catalog/catalog.controller.ts#L281-L289)).

### Tab 2: Exam Syllabus Builder (`syllabus`)
- **Left Rail (`Exams`):** Search (`examSearch`), Category filter (`ALL | COMPETITIVE | SCHOOL`), `+ New Exam` button, color swatch, `Hidden` (`!active`), `No HI`, and question counts.
- **Right Pane (Per-Exam Configuration):**
  1. **Exam Overview Bar & `ExamDialog`:** Name EN/HI, slug, category (`COMPETITIVE | SCHOOL`), color picker, icon key, `sortOrder`, `active` toggle. Note: Exams have **no `DELETE` endpoint** or UI delete button; hiding uses `active = false`.
  2. **ExamSubject Mappings (`Mapped Subjects`):** Fetches `GET /v1/admin/taxonomy/exam-subjects?examId=...`. `ExamSubjectDialog` maps canonical subjects (disabling already-mapped subjects in create mode) with optional `displayNameEn` / `displayNameHi` overrides, `sortOrder`, and `active` flag (`POST/PUT/DELETE /v1/admin/taxonomy/exam-subjects`).
  3. **ExamSyllabusNode Hierarchy (`Syllabus Tree`):**
     - Fetches `GET /v1/admin/taxonomy/syllabus-nodes?examId=...&includeInactive=...`.
     - If `selectedExam.active === true`, also queries the **public** endpoint `GET /v1/catalog/exams/:slug/syllabus` ([`Taxonomy.tsx:468-473`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Taxonomy.tsx#L468-L473)) to display live `APPROVED + publishEligible` exam-scoped question counts per node, falling back to canonical counts when hidden/unavailable ([`Taxonomy.tsx:520-535`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Taxonomy.tsx#L520-L535)).
     - `SyllabusNodeDialog` (`[2587-2857]`): Configures `nodeType` (`SUBJECT | CHAPTER | TOPIC | SUBTOPIC`), `parentId` (client prevents selecting self or descendants via `excludedParentIds`, backend prevents self-parent and cross-exam parent via `assertSyllabusNodeRefs`), `titleEn`/`titleHi` (auto-populated from linked canonical node until manually edited), canonical `subjectId` -> `chapterId` -> `topicId` -> `subtopicId` cascade, `officialCode`, `weightagePercent` (`0-100`), `sortOrder`, and `active` toggle.

## Data Flow & Runtime Consumer
- All taxonomy updates immediately invalidate `['taxonomy-tree']`, `['taxonomy']`, `['exam-subjects']`, `['syllabus-nodes']`, and `['exam-syllabus-counts']`.
- Student/public consumers read directly from [`CatalogController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/catalog/catalog.controller.ts#L60-L279): `GET /v1/catalog/exams` (`active: true`) and `GET /v1/catalog/exams/:slug/syllabus` (`active` subjects/nodes + `publishEligible` question counts).

## Edge Cases & Failure Handling
- **Slug Uniqueness & Referential Integrity:** `uniqueGuard` in `AdminTaxonomyController` converts Prisma `P2002` -> `409 Conflict` (`Slug or mapping already in use`), `P2025` -> `404 Not Found`, and `P2003` -> `409 Conflict` (`This item is in use and cannot be deleted`).
- **Delete Cascade Warning on `ExamSyllabusNode`:** Deleting a parent node asks Prisma whether child nodes orphan or cascade depending on FK schema (UI warns child nodes become root nodes unless reassigned).

## Verification Status
- `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`).

## Related Documents
- [`pages/QUESTIONS.md`](./QUESTIONS.md)
- [`pages/IMPORT.md`](./IMPORT.md)
- [`CONTENT-MANAGEMENT.md`](../CONTENT-MANAGEMENT.md)
