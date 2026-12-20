# Admin Page Audit — `Taxonomy.tsx`

- **File:** [`apps/admin/src/pages/Taxonomy.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Taxonomy.tsx) (2,835 lines; exports: `TaxonomyPage`)
- **Route(s):** `/taxonomy`
- **Route Guard (`Layout.tsx`):** `content.read`
- **In-Page `can()` Checks:** `content.write`
- **Status:** Pass
- **Score:** **78/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/taxonomy` | `1440×900` | OK | `1` | `0` | `0` | `1` / `2` | `736ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** Exam/subject/chapter/topic/subtopic/syllabus-node CRUD tree, ExamHubStudioDialog integration, canonical question counts, drag/sort order fields.
- **Queries / Mutations:** `4` `useQuery` · `6` `useMutation` · `4` `QueryNotice` · `9` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `5` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **1** advisory item(s) (`design-system-font-size`: 1)

## API Endpoints Called
- `/v1/admin/taxonomy/chapters`
- `/v1/admin/taxonomy/chapters/${ch.id}`
- `/v1/admin/taxonomy/chapters/${initial.id}`
- `/v1/admin/taxonomy/exam-subjects`
- `/v1/admin/taxonomy/exam-subjects/${es.id}`
- `/v1/admin/taxonomy/exam-subjects/${initial.id}`
- `/v1/admin/taxonomy/exams/${exam.id}`
- `/v1/admin/taxonomy/exams/${selectedExam.id}`
- `/v1/admin/taxonomy/subjects`
- `/v1/admin/taxonomy/subjects/${initial.id}`
- `/v1/admin/taxonomy/subjects/${selectedSubject.id}`
- `/v1/admin/taxonomy/subtopics`
- `/v1/admin/taxonomy/subtopics/${initial.id}`
- `/v1/admin/taxonomy/subtopics/${st.id}`
- `/v1/admin/taxonomy/syllabus-nodes`
- `/v1/admin/taxonomy/syllabus-nodes/${initial.id}`
- `/v1/admin/taxonomy/syllabus-nodes/${node.id}`
- `/v1/admin/taxonomy/topics`
- `/v1/admin/taxonomy/topics/${initial.id}`
- `/v1/admin/taxonomy/topics/${tp.id}`
- `/v1/admin/taxonomy/tree`
- `/v1/catalog/exams/${encodeURIComponent`

## Issues Identified
- **P1 (`ADM-005`):** 5 `<Field><DraftNumberInput>` instances lose `<label htmlFor>` association (`ui.tsx:50-56`).
- **P1 (`ADM-009`):** No `expectedVersion` optimistic concurrency on syllabus edits.
- **P3 (`ADM-023`):** 1 Impeccable advisory (+3 in `ExamHubStudioDialog.tsx`).
- **P3 (`ADM-024`):** Monolithic `2,835`-line file.

## Required Fixes
- [ ] Add `DraftNumberInput` support in `ui.tsx` `Field`.
- [ ] Add version/ETag conflict checks on taxonomy updates and split CRUD modals out of `Taxonomy.tsx`.
