# Domain Models: Taxonomy, Question Bank v5, Import & Practice — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + project-intelligence docs: modified `apps/api/prisma/schema.prisma`, `apps/api/src/*`, `apps/admin/src/*`, `packages/shared/src/*`, `package.json`; untracked `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/`, `apps/api/scripts/questions-cli.ts`, `apps/api/src/practice/`, `data/question-bank-v5/`, `docs/question-bank/`, `docs/project-intelligence/`, `scripts/question-data/`)

---

## 1. Scope & Investigation Methodology

This document covers **19 enums** and **24 models** powering the multi-level syllabus taxonomy (`Exam`, `Subject`, `ExamSubject`, `Chapter`, `Topic`, `Subtopic`, `ExamSyllabusNode`), the v5 bilingual Question Bank (`Question`, `QuestionPassage`, `QuestionOption`, `QuestionVersion`, `QuestionClassification`, `QuestionSource`, `QuestionAsset`, `QuestionTranslation`, `QuestionRelation`, `QuestionErrorReport`), bulk staging/imports (`ImportBatch`, `ImportJob`, `QuestionStaging`), and adaptive student practice/spaced repetition (`UserTopicMastery`, `PracticeSession`, `PracticeAnswer`, `UserQuestionBookmark`).

---

## 2. Source Files Inspected

| Source | Inspected Range | Purpose |
|---|---|---|
| `apps/api/prisma/schema.prisma` | 174–956 | 19 enums, 24 models |
| `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/migration.sql` | 1–852 (full) | 14 enums, 17 v5 tables, 24 columns added to `Question`, GIN FTS index |
| `apps/api/src/catalog/catalog.controller.ts` | 1–70, 280–310, 420–670 | Taxonomy CRUD, `Subject` `RESTRICT` (`P2003`) guard |
| `apps/api/src/questions/questions.service.ts` | 1550–1732 | `QuestionVersion` snapshotting, review segregation, `publishEligible`, `remove` |
| `apps/api/src/questions/import-jobs.service.ts` | 2400–2550 | `ImportJob` state transitions, `QuestionStaging`, 120s commit/rollback tx |
| `apps/api/src/practice/practice.service.ts` | 755–830, 1600–1850 | GIN FTS `$queryRaw`, `UserTopicMastery.scopeKey` SM-2, empirical updates |
| `apps/api/src/tests/tests.service.ts` | 1–200 | Dual `Question` vs `QuestionClassification` query alignment |
| `apps/api/scripts/questions-cli.ts` | 1–219 (full) | Bulk v5 import execution populating ~83.4k questions |
| `apps/api/prisma/seed*.ts` + `content/*.ts` | Full | Seeded taxonomy, `jee-advanced.json` (467), `medmcqa.json` (1,200), SVGs |

---

## 3. Domain Architecture, Flows & Behavior

```mermaid
flowchart TD
  Seed["CLI / ImportJobsService"] --> IJ["ImportJob"] --> QS["QuestionStaging (80,914)"]
  QS -->|"commitJob (120s tx)"| Q["Question (83,420)"]
  Q --> QO["QuestionOption (313,040)"]
  Q --> QSrc["QuestionSource (82,469)"]
  Q --> QC["QuestionClassification (81,152)"]
  Q --> QA["QuestionAsset (10,622)"]
  Q --> QV["QuestionVersion (on edit)"]
  Tax["Exam / Subject / Chapter / Topic / Subtopic / ExamSyllabusNode"] --> Q
  Tax --> QC
  User["User"] --> PS["PracticeSession"] --> PA["PracticeAnswer"]
  User --> UTM["UserTopicMastery (scopeKey SM-2)"]
```

### 3.1 Key Operational Flows, Integrity Guards & Edge Cases
- **Taxonomy Hierarchy & Deletion Guards (`Exam`, `Subject`, `ExamSubject`, `Chapter`, `Topic`, `Subtopic`, `ExamSyllabusNode`):**
  - `Subject -> Question` uses **`ON DELETE RESTRICT`**; deleting a subject containing questions raises Prisma `P2003`, mapped to HTTP `409 Conflict` in `catalog.controller.ts`. `Chapter`, `Topic`, `Subtopic`, `Exam`, and `ExamSyllabusNode` cascade downward cleanly or `SET NULL` onto `Question` so syllabus refactoring never deletes authored items.
  - **Dual Classification (`DB-011`):** `Question` retains inline taxonomy columns (`examId`, `subjectId`, `chapterId`, `topicId`, `subtopicId`) alongside multi-exam/node rows in `QuestionClassification`. Search queries (`tests.service.ts:170-177`) query both via `OR`.
- **Question Versioning, Content Rights & Deletion (`DB-009`):**
  - Updating an item (`questions.service.ts:1619-1661`) snapshots prior state to `QuestionVersion`, bumps `version`, replaces `QuestionOption`s, and demotes `APPROVED -> IN_REVIEW`.
  - `publishEligible` is derived on review (`status === 'APPROVED' && contentVerified && licenceStatus IN ('CLEARED', 'OWNED')`).
  - **Edge Case (`DB-009`):** `TestQuestion.questionId` is `ON DELETE RESTRICT`, whereas `PracticeAnswer.questionId` is `ON DELETE CASCADE` and `PracticeSession.questionIds` is an un-validated `String[]`. Deleting a `DRAFT`/`REJECTED` item (`questions.service.ts:1719`) that had practice rows would drop answers and leave dangling IDs in `PracticeSession.questionIds`.
- **Search, Null-Safe Mastery & Empirical Loop (`DB-005`, `DB-007`):**
  - `Question_textEn_fts_idx` (`20261209010000:493`) powers `$queryRaw` English FTS in `practice.service.ts:777-790` (invisible in `schema.prisma`); Hindi `textHi` lacks FTS.
  - `UserTopicMastery.scopeKey` (`@@unique([userId, scopeKey])`) concatenates `examId:subjectId:chapterId:topicId:subtopicId` to avoid PostgreSQL `NULL != NULL` duplicate rows.
  - Nullable array drift (`DB-005`): `Question.correctLabels`, `Question.tags`, `QuestionStaging.reasons`, `PracticeSession.questionIds`, and `PracticeAnswer.selectedLabels` allow SQL `NULL` in PG despite non-null Prisma `String[]`.
- **Wave-1 Feature Adoption in Local PG:**
  - Heavy v5 tables (`QuestionOption` 313,040, `Question` 83,420, `QuestionSource` 82,469, `QuestionClassification` 81,152, `QuestionStaging` 80,914, `QuestionAsset` 10,622, `Topic` 2,673, `ExamSyllabusNode` 1,239, `Subtopic` 828, `Chapter` 477, `ExamSubject` 82, `Subject` 71, `Exam` 24, `ImportJob` 5, `ImportBatch` 1) are populated via `questions-cli.ts`.
  - Meanwhile, **9 Wave-1 tables** (`QuestionPassage`, `QuestionTranslation`, `QuestionRelation`, `QuestionVersion`, `QuestionErrorReport`, `UserTopicMastery`, `PracticeSession`, `PracticeAnswer`, `UserQuestionBookmark`) currently contain **0 rows** in local Postgres (and `20261209010000_question_bank_overhaul/` remains untracked in the dirty working tree).

---

## 4. Complete Schema Definitions (19 Enums, 24 Models)

## Enums (19)

| Enum Name | Schema Lines | Values |
|---|---|---|
| `ExamCategory` | `schema.prisma:174-177` | `SCHOOL`, `COMPETITIVE` |
| `SyllabusNodeType` | `schema.prisma:307-312` | `SUBJECT`, `CHAPTER`, `TOPIC`, `SUBTOPIC` |
| `QuestionType` | `schema.prisma:346-350` | `MCQ_SINGLE`, `MCQ_MULTI`, `NUMERIC` |
| `Difficulty` | `schema.prisma:352-356` | `EASY`, `MEDIUM`, `HARD` |
| `QuestionStatus` | `schema.prisma:358-364` | `DRAFT`, `IN_REVIEW`, `APPROVED`, `REJECTED`, `RETIRED` |
| `ClassificationMethod` | `schema.prisma:366-371` | `SOURCE_METADATA`, `RULE`, `AI`, `HUMAN` |
| `ClassificationStatus` | `schema.prisma:373-377` | `PENDING`, `VERIFIED`, `REJECTED` |
| `AssetKind` | `schema.prisma:379-384` | `QUESTION`, `SOLUTION`, `OPTION`, `PASSAGE` |
| `AssetStatus` | `schema.prisma:386-390` | `VERIFIED`, `PENDING`, `FAILED` |
| `TranslationStatus` | `schema.prisma:392-399` | `MISSING`, `AI_DRAFT`, `IN_REVIEW`, `REVIEWED`, `APPROVED`, `REJECTED` |
| `LicenceStatus` | `schema.prisma:401-407` | `UNVERIFIED`, `PENDING_REVIEW`, `CLEARED`, `RESTRICTED`, `OWNED` |
| `QuestionRelationType` | `schema.prisma:455-460` | `SIMILAR`, `PREREQUISITE`, `SAME_CONCEPT_DIFFERENT_PATTERN`, `PROGRESSIVE` |
| `ErrorReportStatus` | `schema.prisma:462-467` | `OPEN`, `TRIAGED`, `FIXED`, `DISMISSED` |
| `ImportStatus` | `schema.prisma:767-771` | `VALIDATED`, `IMPORTED`, `ROLLED_BACK` |
| `ImportJobStatus` | `schema.prisma:409-419` | `PENDING`, `STAGING`, `VALIDATING`, `CLASSIFYING`, `IMPORTING`, `COMPLETED`, `FAILED`, `PAUSED`, `ROLLED_BACK` |
| `PracticeMode` | `schema.prisma:421-431` | `LEARN`, `PRACTICE`, `EXAM`, `SPEED`, `PYQ`, `ADAPTIVE`, `MISTAKE`, `REVISION`, `CUSTOM` |
| `PracticeSessionStatus` | `schema.prisma:433-437` | `IN_PROGRESS`, `COMPLETED`, `ABANDONED` |
| `MasteryLevel` | `schema.prisma:439-445` | `NOT_STARTED`, `LEARNING`, `NEEDS_REVISION`, `PROFICIENT`, `MASTERED` |
| `MistakeCategory` | `schema.prisma:447-453` | `CONCEPTUAL`, `CALCULATION`, `MISREADING`, `GUESS`, `TIME_PRESSURE` |

## Models (24)

### `Exam` (`schema.prisma:179-203`)

- **Primary Key:** `Exam_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `slug` | `String` | `text` | NO | — | UNIQUE |
| `nameEn` | `String` | `text` | NO | — | — |
| `nameHi` | `String?` | `text` | YES | — | — |
| `category` | `ExamCategory` | `ExamCategory` | NO | — | — |
| `icon` | `String` | `text` | NO | `"book"` | — |
| `color` | `String` | `text` | NO | `"#F59E0B"` | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `active` | `Boolean` | `bool` | NO | `true` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `users` *(rel)* | `UserExam[]` | *(virtual)* | — | — | `relation` |
| `questions` *(rel)* | `Question[]` | *(virtual)* | — | — | `relation` |
| `tournaments` *(rel)* | `Tournament[]` | *(virtual)* | — | — | `relation` |
| `tests` *(rel)* | `Test[]` | *(virtual)* | — | — | `relation` |
| `series` *(rel)* | `TestSeries[]` | *(virtual)* | — | — | `relation` |
| `discountEvents` *(rel)* | `StoreDiscountEvent[]` | *(virtual)* | — | — | `relation` |
| `examSubjects` *(rel)* | `ExamSubject[]` | *(virtual)* | — | — | `relation` |
| `syllabusNodes` *(rel)* | `ExamSyllabusNode[]` | *(virtual)* | — | — | `relation` |
| `classifications` *(rel)* | `QuestionClassification[]` | *(virtual)* | — | — | `relation` |
| `topicMasteries` *(rel)* | `UserTopicMastery[]` | *(virtual)* | — | — | `relation` |
| `practiceSessions` *(rel)* | `PracticeSession[]` | *(virtual)* | — | — | `relation` |

### `Subject` (`schema.prisma:205-222`)

- **Primary Key:** `Subject_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `slug` | `String` | `text` | NO | — | UNIQUE |
| `nameEn` | `String` | `text` | NO | — | — |
| `nameHi` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `topics` *(rel)* | `Topic[]` | *(virtual)* | — | — | `relation` |
| `chapters` *(rel)* | `Chapter[]` | *(virtual)* | — | — | `relation` |
| `questions` *(rel)* | `Question[]` | *(virtual)* | — | — | `relation` |
| `tournaments` *(rel)* | `Tournament[]` | *(virtual)* | — | — | `relation` |
| `examSubjects` *(rel)* | `ExamSubject[]` | *(virtual)* | — | — | `relation` |
| `syllabusNodes` *(rel)* | `ExamSyllabusNode[]` | *(virtual)* | — | — | `relation` |
| `passages` *(rel)* | `QuestionPassage[]` | *(virtual)* | — | — | `relation` |
| `classifications` *(rel)* | `QuestionClassification[]` | *(virtual)* | — | — | `relation` |
| `topicMasteries` *(rel)* | `UserTopicMastery[]` | *(virtual)* | — | — | `relation` |
| `practiceSessions` *(rel)* | `PracticeSession[]` | *(virtual)* | — | — | `relation` |

### `ExamSubject` (`schema.prisma:224-239`)

- **Primary Key:** `ExamSubject_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([examId, subjectId])`, `@@index([examId, sortOrder])`, `@@index([subjectId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `examId` | `String` | `text` | NO | — | FK -> `Exam.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `subjectId` | `String` | `text` | NO | — | FK -> `Subject.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `displayNameEn` | `String?` | `text` | YES | — | — |
| `displayNameHi` | `String?` | `text` | YES | — | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `active` | `Boolean` | `bool` | NO | `true` | — |
| `exam` *(rel)* | `Exam` | *(virtual)* | — | — | `@relation(fields: [examId], references: [id], onDelete: Cascade)` |
| `subject` *(rel)* | `Subject` | *(virtual)* | — | — | `@relation(fields: [subjectId], references: [id], onDelete: Cascade)` |

### `Chapter` (`schema.prisma:241-262`)

- **Primary Key:** `Chapter_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([subjectId, slug])`, `@@index([subjectId, sortOrder])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `subjectId` | `String` | `text` | NO | — | FK -> `Subject.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `slug` | `String` | `text` | NO | — | — |
| `nameEn` | `String` | `text` | NO | — | — |
| `nameHi` | `String?` | `text` | YES | — | — |
| `description` | `String?` | `text` | YES | — | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `subject` *(rel)* | `Subject` | *(virtual)* | — | — | `@relation(fields: [subjectId], references: [id], onDelete: Cascade)` |
| `topics` *(rel)* | `Topic[]` | *(virtual)* | — | — | `relation` |
| `questions` *(rel)* | `Question[]` | *(virtual)* | — | — | `relation` |
| `syllabusNodes` *(rel)* | `ExamSyllabusNode[]` | *(virtual)* | — | — | `relation` |
| `classifications` *(rel)* | `QuestionClassification[]` | *(virtual)* | — | — | `relation` |
| `topicMasteries` *(rel)* | `UserTopicMastery[]` | *(virtual)* | — | — | `relation` |
| `practiceSessions` *(rel)* | `PracticeSession[]` | *(virtual)* | — | — | `relation` |

### `Topic` (`schema.prisma:264-285`)

- **Primary Key:** `Topic_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([subjectId, slug])`, `@@index([chapterId, sortOrder])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `subjectId` | `String` | `text` | NO | — | FK -> `Subject.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `chapterId` | `String?` | `text` | YES | — | FK -> `Chapter.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `slug` | `String` | `text` | NO | — | — |
| `nameEn` | `String` | `text` | NO | — | — |
| `nameHi` | `String?` | `text` | YES | — | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `subject` *(rel)* | `Subject` | *(virtual)* | — | — | `@relation(fields: [subjectId], references: [id], onDelete: Cascade)` |
| `chapter` *(rel)* | `Chapter?` | *(virtual)* | — | — | `@relation(fields: [chapterId], references: [id], onDelete: SetNull)` |
| `subtopics` *(rel)* | `Subtopic[]` | *(virtual)* | — | — | `relation` |
| `questions` *(rel)* | `Question[]` | *(virtual)* | — | — | `relation` |
| `syllabusNodes` *(rel)* | `ExamSyllabusNode[]` | *(virtual)* | — | — | `relation` |
| `classifications` *(rel)* | `QuestionClassification[]` | *(virtual)* | — | — | `relation` |
| `topicMasteries` *(rel)* | `UserTopicMastery[]` | *(virtual)* | — | — | `relation` |
| `practiceSessions` *(rel)* | `PracticeSession[]` | *(virtual)* | — | — | `relation` |

### `Subtopic` (`schema.prisma:287-305`)

- **Primary Key:** `Subtopic_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([topicId, slug])`, `@@index([topicId, sortOrder])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `topicId` | `String` | `text` | NO | — | FK -> `Topic.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `slug` | `String` | `text` | NO | — | — |
| `nameEn` | `String` | `text` | NO | — | — |
| `nameHi` | `String?` | `text` | YES | — | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `topic` *(rel)* | `Topic` | *(virtual)* | — | — | `@relation(fields: [topicId], references: [id], onDelete: Cascade)` |
| `questions` *(rel)* | `Question[]` | *(virtual)* | — | — | `relation` |
| `syllabusNodes` *(rel)* | `ExamSyllabusNode[]` | *(virtual)* | — | — | `relation` |
| `classifications` *(rel)* | `QuestionClassification[]` | *(virtual)* | — | — | `relation` |
| `topicMasteries` *(rel)* | `UserTopicMastery[]` | *(virtual)* | — | — | `relation` |
| `practiceSessions` *(rel)* | `PracticeSession[]` | *(virtual)* | — | — | `relation` |

### `ExamSyllabusNode` (`schema.prisma:314-342`)

- **Primary Key:** `ExamSyllabusNode_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([examId, parentId, sortOrder])`, `@@index([examId, nodeType, active])`, `@@index([subjectId, chapterId, topicId, subtopicId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `examId` | `String` | `text` | NO | — | FK -> `Exam.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `parentId` | `String?` | `text` | YES | — | FK -> `ExamSyllabusNode.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `nodeType` | `SyllabusNodeType` | `SyllabusNodeType` | NO | — | — |
| `subjectId` | `String?` | `text` | YES | — | FK -> `Subject.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `chapterId` | `String?` | `text` | YES | — | FK -> `Chapter.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `topicId` | `String?` | `text` | YES | — | FK -> `Topic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `subtopicId` | `String?` | `text` | YES | — | FK -> `Subtopic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `titleEn` | `String` | `text` | NO | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `officialCode` | `String?` | `text` | YES | — | — |
| `weightagePercent` | `Float?` | `float8` | YES | — | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `active` | `Boolean` | `bool` | NO | `true` | — |
| `exam` *(rel)* | `Exam` | *(virtual)* | — | — | `@relation(fields: [examId], references: [id], onDelete: Cascade)` |
| `parent` *(rel)* | `ExamSyllabusNode?` | *(virtual)* | — | — | `@relation("ExamSyllabusHierarchy", fields: [parentId], references: [id], onDelete: SetNull)` |
| `children` *(rel)* | `ExamSyllabusNode[]` | *(virtual)* | — | — | `@relation("ExamSyllabusHierarchy")` |
| `subject` *(rel)* | `Subject?` | *(virtual)* | — | — | `@relation(fields: [subjectId], references: [id], onDelete: SetNull)` |
| `chapter` *(rel)* | `Chapter?` | *(virtual)* | — | — | `@relation(fields: [chapterId], references: [id], onDelete: SetNull)` |
| `topic` *(rel)* | `Topic?` | *(virtual)* | — | — | `@relation(fields: [topicId], references: [id], onDelete: SetNull)` |
| `subtopic` *(rel)* | `Subtopic?` | *(virtual)* | — | — | `@relation(fields: [subtopicId], references: [id], onDelete: SetNull)` |
| `classifications` *(rel)* | `QuestionClassification[]` | *(virtual)* | — | — | `relation` |

### `QuestionPassage` (`schema.prisma:469-487`)

- **Primary Key:** `QuestionPassage_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([subjectId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `refId` | `String?` | `text` | YES | — | UNIQUE |
| `titleEn` | `String?` | `text` | YES | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `bodyEn` | `String` | `text` | NO | — | — |
| `bodyHi` | `String?` | `text` | YES | — | — |
| `contentBlocks` | `Json?` | `jsonb` | YES | — | — |
| `contentBlocksHi` | `Json?` | `jsonb` | YES | — | — |
| `subjectId` | `String?` | `text` | YES | — | FK -> `Subject.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `subject` *(rel)* | `Subject?` | *(virtual)* | — | — | `@relation(fields: [subjectId], references: [id], onDelete: SetNull)` |
| `questions` *(rel)* | `Question[]` | *(virtual)* | — | — | `relation` |
| `assets` *(rel)* | `QuestionAsset[]` | *(virtual)* | — | — | `relation` |

### `Question` (`schema.prisma:489-580`)

- **Primary Key:** `Question_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([status])`, `@@index([examId, subjectId, difficulty])`, `@@index([examId, subjectId, chapterId, topicId])`, `@@index([canonicalHash])`, `@@index([canonicalQuestionId])`, `@@index([subjectId, chapterId, topicId])`, `@@index([subjectId, chapterId, topicId, difficulty])`, `@@index([publishEligible, status])`, `@@index([importJobId])`, `@@index([passageId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `refId` | `String?` | `text` | YES | — | UNIQUE |
| `type` | `QuestionType` | `QuestionType` | NO | — | — |
| `difficulty` | `Difficulty` | `Difficulty` | NO | — | — |
| `status` | `QuestionStatus` | `QuestionStatus` | NO | `DRAFT` | — |
| `examId` | `String?` | `text` | YES | — | FK -> `Exam.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `subjectId` | `String` | `text` | NO | — | FK -> `Subject.id` (ON DELETE `RESTRICT`, ON UPDATE `CASCADE`) |
| `chapterId` | `String?` | `text` | YES | — | FK -> `Chapter.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `topicId` | `String?` | `text` | YES | — | FK -> `Topic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `subtopicId` | `String?` | `text` | YES | — | FK -> `Subtopic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `passageId` | `String?` | `text` | YES | — | FK -> `QuestionPassage.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `classLevel` | `Int?` | `int4` | YES | — | — |
| `textEn` | `String` | `text` | NO | — | — |
| `textHi` | `String?` | `text` | YES | — | — |
| `solutionEn` | `String?` | `text` | YES | — | — |
| `solutionHi` | `String?` | `text` | YES | — | — |
| `imageUrl` | `String?` | `text` | YES | — | — |
| `solutionImageUrl` | `String?` | `text` | YES | — | — |
| `contentVersion` | `Int` | `int4` | NO | `1` | — |
| `contentBlocks` | `Json?` | `jsonb` | YES | — | — |
| `solutionBlocks` | `Json?` | `jsonb` | YES | — | — |
| `solutionDetails` | `Json?` | `jsonb` | YES | — | — |
| `answerSpec` | `Json?` | `jsonb` | YES | — | — |
| `canonicalHash` | `String?` | `text` | YES | — | — |
| `canonicalQuestionId` | `String?` | `text` | YES | — | FK -> `Question.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `sourceDifficulty` | `Difficulty?` | `Difficulty` | YES | — | — |
| `estimatedDifficulty` | `Difficulty?` | `Difficulty` | YES | — | — |
| `empiricalDifficulty` | `Difficulty?` | `Difficulty` | YES | — | — |
| `difficultyConfidence` | `Float?` | `float8` | YES | — | — |
| `difficultySampleSize` | `Int` | `int4` | NO | `0` | — |
| `expectedTimeSec` | `Int?` | `int4` | YES | — | — |
| `avgTimeSec` | `Float?` | `float8` | YES | — | — |
| `empiricalAccuracy` | `Float?` | `float8` | YES | — | — |
| `attemptCount` | `Int` | `int4` | NO | `0` | — |
| `misconceptionTags` | `String[]` | `text[]` | NO | `[]` | — |
| `contentVerified` | `Boolean` | `bool` | NO | `false` | — |
| `licenceStatus` | `LicenceStatus` | `LicenceStatus` | NO | `UNVERIFIED` | — |
| `publishEligible` | `Boolean` | `bool` | NO | `false` | — |
| `correctLabels` | `String[]` | `text[]` | NO / **PG: YES** | — | — |
| `correctNumeric` | `Float?` | `float8` | YES | — | — |
| `numericTolerance` | `Float?` | `float8` | YES | — | — |
| `marks` | `Float` | `float8` | NO | `1` | — |
| `negativeMarks` | `Float` | `float8` | NO | `0` | — |
| `tags` | `String[]` | `text[]` | NO / **PG: YES** | — | — |
| `source` | `String?` | `text` | YES | — | — |
| `licence` | `String?` | `text` | YES | — | — |
| `version` | `Int` | `int4` | NO | `1` | — |
| `reviewNote` | `String?` | `text` | YES | — | — |
| `importBatchId` | `String?` | `text` | YES | — | FK -> `ImportBatch.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `importJobId` | `String?` | `text` | YES | — | FK -> `ImportJob.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `createdById` | `String?` | `text` | YES | — | — |
| `reviewedById` | `String?` | `text` | YES | — | — |
| `reviewedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `exam` *(rel)* | `Exam?` | *(virtual)* | — | — | `@relation(fields: [examId], references: [id])` |
| `subject` *(rel)* | `Subject` | *(virtual)* | — | — | `@relation(fields: [subjectId], references: [id])` |
| `chapter` *(rel)* | `Chapter?` | *(virtual)* | — | — | `@relation(fields: [chapterId], references: [id], onDelete: SetNull)` |
| `topic` *(rel)* | `Topic?` | *(virtual)* | — | — | `@relation(fields: [topicId], references: [id])` |
| `subtopic` *(rel)* | `Subtopic?` | *(virtual)* | — | — | `@relation(fields: [subtopicId], references: [id], onDelete: SetNull)` |
| `passage` *(rel)* | `QuestionPassage?` | *(virtual)* | — | — | `@relation(fields: [passageId], references: [id], onDelete: SetNull)` |
| `importBatch` *(rel)* | `ImportBatch?` | *(virtual)* | — | — | `@relation(fields: [importBatchId], references: [id])` |
| `importJob` *(rel)* | `ImportJob?` | *(virtual)* | — | — | `@relation(fields: [importJobId], references: [id], onDelete: SetNull)` |
| `canonicalQuestion` *(rel)* | `Question?` | *(virtual)* | — | — | `@relation("CanonicalQuestion", fields: [canonicalQuestionId], references: [id], onDelete: SetNull)` |
| `duplicateQuestions` *(rel)* | `Question[]` | *(virtual)* | — | — | `@relation("CanonicalQuestion")` |
| `options` *(rel)* | `QuestionOption[]` | *(virtual)* | — | — | `relation` |
| `versions` *(rel)* | `QuestionVersion[]` | *(virtual)* | — | — | `relation` |
| `tests` *(rel)* | `TestQuestion[]` | *(virtual)* | — | — | `relation` |
| `classifications` *(rel)* | `QuestionClassification[]` | *(virtual)* | — | — | `relation` |
| `sources` *(rel)* | `QuestionSource[]` | *(virtual)* | — | — | `relation` |
| `assets` *(rel)* | `QuestionAsset[]` | *(virtual)* | — | — | `relation` |
| `translations` *(rel)* | `QuestionTranslation[]` | *(virtual)* | — | — | `relation` |
| `relationsFrom` *(rel)* | `QuestionRelation[]` | *(virtual)* | — | — | `@relation("QuestionRelationsFrom")` |
| `relationsTo` *(rel)* | `QuestionRelation[]` | *(virtual)* | — | — | `@relation("QuestionRelationsTo")` |
| `errorReports` *(rel)* | `QuestionErrorReport[]` | *(virtual)* | — | — | `relation` |
| `stagedRows` *(rel)* | `QuestionStaging[]` | *(virtual)* | — | — | `relation` |
| `practiceAnswers` *(rel)* | `PracticeAnswer[]` | *(virtual)* | — | — | `relation` |
| `bookmarks` *(rel)* | `UserQuestionBookmark[]` | *(virtual)* | — | — | `relation` |

### `QuestionOption` (`schema.prisma:582-596`)

- **Primary Key:** `QuestionOption_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([questionId, label])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `label` | `String` | `text` | NO | — | — |
| `textEn` | `String` | `text` | NO | — | — |
| `textHi` | `String?` | `text` | YES | — | — |
| `imageUrl` | `String?` | `text` | YES | — | — |
| `contentBlocks` | `Json?` | `jsonb` | YES | — | — |
| `sortOrder` | `Int` | `int4` | NO | `0` | — |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: Cascade)` |
| `assets` *(rel)* | `QuestionAsset[]` | *(virtual)* | — | — | `relation` |

### `QuestionVersion` (`schema.prisma:599-612`)

- **Primary Key:** `QuestionVersion_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([questionId, version])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `version` | `Int` | `int4` | NO | — | — |
| `snapshot` | `Json` | `jsonb` | NO | — | — |
| `reason` | `String?` | `text` | YES | — | — |
| `changeKind` | `String?` | `text` | YES | — | — |
| `changedById` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: Cascade)` |

### `QuestionClassification` (`schema.prisma:614-644`)

- **Primary Key:** `QuestionClassification_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([examId, subjectId, chapterId, topicId])`, `@@index([questionId, isPrimary])`, `@@index([status])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `examId` | `String?` | `text` | YES | — | FK -> `Exam.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `subjectId` | `String` | `text` | NO | — | FK -> `Subject.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `chapterId` | `String?` | `text` | YES | — | FK -> `Chapter.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `topicId` | `String?` | `text` | YES | — | FK -> `Topic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `subtopicId` | `String?` | `text` | YES | — | FK -> `Subtopic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `syllabusNodeId` | `String?` | `text` | YES | — | FK -> `ExamSyllabusNode.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `isPrimary` | `Boolean` | `bool` | NO | `false` | — |
| `confidence` | `Float` | `float8` | NO | `1.0` | — |
| `method` | `ClassificationMethod` | `ClassificationMethod` | NO | `SOURCE_METADATA` | — |
| `evidence` | `String?` | `text` | YES | — | — |
| `status` | `ClassificationStatus` | `ClassificationStatus` | NO | `VERIFIED` | — |
| `verifiedById` | `String?` | `text` | YES | — | — |
| `verifiedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: Cascade)` |
| `exam` *(rel)* | `Exam?` | *(virtual)* | — | — | `@relation(fields: [examId], references: [id], onDelete: SetNull)` |
| `subject` *(rel)* | `Subject` | *(virtual)* | — | — | `@relation(fields: [subjectId], references: [id], onDelete: Cascade)` |
| `chapter` *(rel)* | `Chapter?` | *(virtual)* | — | — | `@relation(fields: [chapterId], references: [id], onDelete: SetNull)` |
| `topic` *(rel)* | `Topic?` | *(virtual)* | — | — | `@relation(fields: [topicId], references: [id], onDelete: SetNull)` |
| `subtopic` *(rel)* | `Subtopic?` | *(virtual)* | — | — | `@relation(fields: [subtopicId], references: [id], onDelete: SetNull)` |
| `syllabusNode` *(rel)* | `ExamSyllabusNode?` | *(virtual)* | — | — | `@relation(fields: [syllabusNodeId], references: [id], onDelete: SetNull)` |

### `QuestionSource` (`schema.prisma:646-672`)

- **Primary Key:** `QuestionSource_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([questionId, sourceQuestionId])`, `@@index([examSlug, examYear])`, `@@index([datasetName])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `examSlug` | `String` | `text` | NO | — | — |
| `rawSubject` | `String?` | `text` | YES | — | — |
| `rawChapter` | `String?` | `text` | YES | — | — |
| `rawTopic` | `String?` | `text` | YES | — | — |
| `rawSubtopic` | `String?` | `text` | YES | — | — |
| `paperName` | `String?` | `text` | YES | — | — |
| `examYear` | `Int?` | `int4` | YES | — | — |
| `shiftLabel` | `String?` | `text` | YES | — | — |
| `sourceUrl` | `String?` | `text` | YES | — | — |
| `sourceQuestionId` | `String` | `text` | NO | — | — |
| `datasetName` | `String?` | `text` | YES | — | — |
| `datasetSha256` | `String?` | `text` | YES | — | — |
| `licenceName` | `String?` | `text` | YES | — | — |
| `licenceUrl` | `String?` | `text` | YES | — | — |
| `originalAnswerRaw` | `String?` | `text` | YES | — | — |
| `rawPayload` | `Json?` | `jsonb` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: Cascade)` |

### `QuestionAsset` (`schema.prisma:674-701`)

- **Primary Key:** `QuestionAsset_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([questionId, kind])`, `@@index([sha256])`, `@@index([optionId])`, `@@index([passageId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `optionId` | `String?` | `text` | YES | — | FK -> `QuestionOption.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `passageId` | `String?` | `text` | YES | — | FK -> `QuestionPassage.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `kind` | `AssetKind` | `AssetKind` | NO | — | — |
| `position` | `Int` | `int4` | NO | `0` | — |
| `sha256` | `String` | `text` | NO | — | — |
| `mimeType` | `String` | `text` | NO | — | — |
| `width` | `Int?` | `int4` | YES | — | — |
| `height` | `Int?` | `int4` | YES | — | — |
| `byteSize` | `Int` | `int4` | NO | `0` | — |
| `storageKey` | `String` | `text` | NO | — | — |
| `url` | `String` | `text` | NO | — | — |
| `sourceUrl` | `String?` | `text` | YES | — | — |
| `altText` | `String?` | `text` | YES | — | — |
| `status` | `AssetStatus` | `AssetStatus` | NO | `VERIFIED` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: Cascade)` |
| `option` *(rel)* | `QuestionOption?` | *(virtual)* | — | — | `@relation(fields: [optionId], references: [id], onDelete: SetNull)` |
| `passage` *(rel)* | `QuestionPassage?` | *(virtual)* | — | — | `@relation(fields: [passageId], references: [id], onDelete: SetNull)` |

### `QuestionTranslation` (`schema.prisma:703-727`)

- **Primary Key:** `QuestionTranslation_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([questionId, language])`, `@@index([language, status])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `language` | `Language` | `Language` | NO | — | — |
| `text` | `String` | `text` | NO | — | — |
| `contentBlocks` | `Json?` | `jsonb` | YES | — | — |
| `optionsJson` | `Json?` | `jsonb` | YES | — | — |
| `solutionText` | `String?` | `text` | YES | — | — |
| `solutionBlocks` | `Json?` | `jsonb` | YES | — | — |
| `solutionDetails` | `Json?` | `jsonb` | YES | — | — |
| `status` | `TranslationStatus` | `TranslationStatus` | NO | `MISSING` | — |
| `provider` | `String?` | `text` | YES | — | — |
| `model` | `String?` | `text` | YES | — | — |
| `sourceHash` | `String` | `text` | NO | — | — |
| `reviewerId` | `String?` | `text` | YES | — | — |
| `reviewedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `reviewNote` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: Cascade)` |

### `QuestionRelation` (`schema.prisma:729-744`)

- **Primary Key:** `QuestionRelation_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([questionId, relatedQuestionId, relationType])`, `@@index([questionId, relationType])`, `@@index([relatedQuestionId])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `relatedQuestionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `relationType` | `QuestionRelationType` | `QuestionRelationType` | NO | — | — |
| `score` | `Float` | `float8` | NO | `1.0` | — |
| `reason` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation("QuestionRelationsFrom", fields: [questionId], references: [id], onDelete: Cascade)` |
| `relatedQuestion` *(rel)* | `Question` | *(virtual)* | — | — | `@relation("QuestionRelationsTo", fields: [relatedQuestionId], references: [id], onDelete: Cascade)` |

### `QuestionErrorReport` (`schema.prisma:746-765`)

- **Primary Key:** `QuestionErrorReport_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([questionId, status])`, `@@index([status, createdAt])`, `@@index([userId, createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `reasonCode` | `String` | `text` | NO | — | — |
| `description` | `String` | `text` | NO | — | — |
| `status` | `ErrorReportStatus` | `ErrorReportStatus` | NO | `OPEN` | — |
| `resolutionNote` | `String?` | `text` | YES | — | — |
| `resolvedById` | `String?` | `text` | YES | — | — |
| `resolvedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: Cascade)` |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |

### `ImportBatch` (`schema.prisma:773-788`)

- **Primary Key:** `ImportBatch_pkey` (`(id)`)

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `fileName` | `String` | `text` | NO | — | — |
| `status` | `ImportStatus` | `ImportStatus` | NO | `VALIDATED` | — |
| `totalRows` | `Int` | `int4` | NO | — | — |
| `validRows` | `Int` | `int4` | NO | — | — |
| `errorRows` | `Int` | `int4` | NO | — | — |
| `rows` | `Json` | `jsonb` | NO | — | — |
| `errors` | `Json` | `jsonb` | NO | — | — |
| `createdById` | `String` | `text` | NO | — | — |
| `importedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `questions` *(rel)* | `Question[]` | *(virtual)* | — | — | `relation` |

### `ImportJob` (`schema.prisma:790-815`)

- **Primary Key:** `ImportJob_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([status, createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `sourceDir` | `String` | `text` | NO | — | — |
| `jobType` | `String` | `text` | NO | `"BULK_V5"` | — |
| `status` | `ImportJobStatus` | `ImportJobStatus` | NO | `PENDING` | — |
| `totalItems` | `Int` | `int4` | NO | `0` | — |
| `processedItems` | `Int` | `int4` | NO | `0` | — |
| `createdItems` | `Int` | `int4` | NO | `0` | — |
| `updatedItems` | `Int` | `int4` | NO | `0` | — |
| `heldItems` | `Int` | `int4` | NO | `0` | — |
| `failedItems` | `Int` | `int4` | NO | `0` | — |
| `skippedItems` | `Int` | `int4` | NO | `0` | — |
| `checkpoint` | `Json?` | `jsonb` | YES | — | — |
| `summary` | `Json?` | `jsonb` | YES | — | — |
| `errorLog` | `Json?` | `jsonb` | YES | — | — |
| `createdById` | `String?` | `text` | YES | — | — |
| `startedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `finishedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `stagedRows` *(rel)* | `QuestionStaging[]` | *(virtual)* | — | — | `relation` |
| `questions` *(rel)* | `Question[]` | *(virtual)* | — | — | `relation` |

### `QuestionStaging` (`schema.prisma:817-839`)

- **Primary Key:** `QuestionStaging_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([jobId, refId])`, `@@index([jobId, status])`, `@@index([jobId, disposition])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `jobId` | `String` | `text` | NO | — | FK -> `ImportJob.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `refId` | `String` | `text` | NO | — | — |
| `sourceHash` | `String` | `text` | NO | — | — |
| `disposition` | `String` | `text` | NO | — | — |
| `reasons` | `String[]` | `text[]` | NO / **PG: YES** | — | — |
| `rawPayload` | `Json` | `jsonb` | NO | — | — |
| `normalizedPayload` | `Json?` | `jsonb` | YES | — | — |
| `classificationPayload` | `Json?` | `jsonb` | YES | — | — |
| `questionId` | `String?` | `text` | YES | — | FK -> `Question.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `errorMessage` | `String?` | `text` | YES | — | — |
| `status` | `String` | `text` | NO | `"STAGED"` | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `job` *(rel)* | `ImportJob` | *(virtual)* | — | — | `@relation(fields: [jobId], references: [id], onDelete: Cascade)` |
| `question` *(rel)* | `Question?` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: SetNull)` |

### `UserTopicMastery` (`schema.prisma:843-877`)

- **Primary Key:** `UserTopicMastery_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([userId, scopeKey])`, `@@index([userId, subjectId, masteryScore])`, `@@index([userId, nextReviewDueAt])`, `@@index([userId, masteryLevel])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `scopeKey` | `String` | `text` | NO | — | — |
| `examId` | `String?` | `text` | YES | — | FK -> `Exam.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `subjectId` | `String` | `text` | NO | — | FK -> `Subject.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `chapterId` | `String?` | `text` | YES | — | FK -> `Chapter.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `topicId` | `String?` | `text` | YES | — | FK -> `Topic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `subtopicId` | `String?` | `text` | YES | — | FK -> `Subtopic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `masteryLevel` | `MasteryLevel` | `MasteryLevel` | NO | `NOT_STARTED` | — |
| `masteryScore` | `Float` | `float8` | NO | `0` | — |
| `attemptedCount` | `Int` | `int4` | NO | `0` | — |
| `correctCount` | `Int` | `int4` | NO | `0` | — |
| `accuracy` | `Float` | `float8` | NO | `0` | — |
| `avgTimeSec` | `Float?` | `float8` | YES | — | — |
| `streak` | `Int` | `int4` | NO | `0` | — |
| `easeFactor` | `Float` | `float8` | NO | `2.5` | — |
| `intervalDays` | `Int` | `int4` | NO | `1` | — |
| `lastPracticedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `nextReviewDueAt` | `DateTime?` | `timestamp` | YES | — | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `exam` *(rel)* | `Exam?` | *(virtual)* | — | — | `@relation(fields: [examId], references: [id], onDelete: SetNull)` |
| `subject` *(rel)* | `Subject` | *(virtual)* | — | — | `@relation(fields: [subjectId], references: [id], onDelete: Cascade)` |
| `chapter` *(rel)* | `Chapter?` | *(virtual)* | — | — | `@relation(fields: [chapterId], references: [id], onDelete: SetNull)` |
| `topic` *(rel)* | `Topic?` | *(virtual)* | — | — | `@relation(fields: [topicId], references: [id], onDelete: SetNull)` |
| `subtopic` *(rel)* | `Subtopic?` | *(virtual)* | — | — | `@relation(fields: [subtopicId], references: [id], onDelete: SetNull)` |

### `PracticeSession` (`schema.prisma:879-916`)

- **Primary Key:** `PracticeSession_pkey` (`(id)`)
- **Schema Block Attributes:** `@@index([userId, status, startedAt])`, `@@index([userId, mode, startedAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `mode` | `PracticeMode` | `PracticeMode` | NO | — | — |
| `status` | `PracticeSessionStatus` | `PracticeSessionStatus` | NO | `IN_PROGRESS` | — |
| `titleEn` | `String` | `text` | NO | — | — |
| `titleHi` | `String?` | `text` | YES | — | — |
| `examId` | `String?` | `text` | YES | — | FK -> `Exam.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `subjectId` | `String?` | `text` | YES | — | FK -> `Subject.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `chapterId` | `String?` | `text` | YES | — | FK -> `Chapter.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `topicId` | `String?` | `text` | YES | — | FK -> `Topic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `subtopicId` | `String?` | `text` | YES | — | FK -> `Subtopic.id` (ON DELETE `SET NULL`, ON UPDATE `CASCADE`) |
| `difficulty` | `Difficulty?` | `Difficulty` | YES | — | — |
| `questionIds` | `String[]` | `text[]` | NO / **PG: YES** | — | — |
| `timeLimitSec` | `Int?` | `int4` | YES | — | — |
| `config` | `Json` | `jsonb` | NO | `"{}"` | — |
| `totalQuestions` | `Int` | `int4` | NO | `0` | — |
| `answeredCount` | `Int` | `int4` | NO | `0` | — |
| `correctCount` | `Int` | `int4` | NO | `0` | — |
| `wrongCount` | `Int` | `int4` | NO | `0` | — |
| `skippedCount` | `Int` | `int4` | NO | `0` | — |
| `score` | `Float` | `float8` | NO | `0` | — |
| `maxScore` | `Float` | `float8` | NO | `0` | — |
| `startedAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `completedAt` | `DateTime?` | `timestamp` | YES | — | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `exam` *(rel)* | `Exam?` | *(virtual)* | — | — | `@relation(fields: [examId], references: [id], onDelete: SetNull)` |
| `subject` *(rel)* | `Subject?` | *(virtual)* | — | — | `@relation(fields: [subjectId], references: [id], onDelete: SetNull)` |
| `chapter` *(rel)* | `Chapter?` | *(virtual)* | — | — | `@relation(fields: [chapterId], references: [id], onDelete: SetNull)` |
| `topic` *(rel)* | `Topic?` | *(virtual)* | — | — | `@relation(fields: [topicId], references: [id], onDelete: SetNull)` |
| `subtopic` *(rel)* | `Subtopic?` | *(virtual)* | — | — | `@relation(fields: [subtopicId], references: [id], onDelete: SetNull)` |
| `answers` *(rel)* | `PracticeAnswer[]` | *(virtual)* | — | — | `relation` |

### `PracticeAnswer` (`schema.prisma:918-939`)

- **Primary Key:** `PracticeAnswer_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([sessionId, questionId])`, `@@index([userId, questionId])`, `@@index([userId, isCorrect])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `sessionId` | `String` | `text` | NO | — | FK -> `PracticeSession.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `selectedLabels` | `String[]` | `text[]` | NO / **PG: YES** | — | — |
| `numericValue` | `Float?` | `float8` | YES | — | — |
| `isCorrect` | `Boolean?` | `bool` | YES | — | — |
| `mistakeCategory` | `MistakeCategory?` | `MistakeCategory` | YES | — | — |
| `skipped` | `Boolean` | `bool` | NO | `false` | — |
| `hintsUsed` | `Int` | `int4` | NO | `0` | — |
| `timeSpentSec` | `Int` | `int4` | NO | `0` | — |
| `answeredAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `session` *(rel)* | `PracticeSession` | *(virtual)* | — | — | `@relation(fields: [sessionId], references: [id], onDelete: Cascade)` |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: Cascade)` |

### `UserQuestionBookmark` (`schema.prisma:941-954`)

- **Primary Key:** `UserQuestionBookmark_pkey` (`(id)`)
- **Schema Block Attributes:** `@@unique([userId, questionId])`, `@@index([userId, createdAt])`

| Column / Field | Prisma Type | PG Type | Nullable (Schema / PG) | Default | Constraints & Relations |
|---|---|---|---|---|---|
| `id` | `String` | `text` | NO | `cuid()` | PK |
| `userId` | `String` | `text` | NO | — | FK -> `User.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `questionId` | `String` | `text` | NO | — | FK -> `Question.id` (ON DELETE `CASCADE`, ON UPDATE `CASCADE`) |
| `note` | `String?` | `text` | YES | — | — |
| `createdAt` | `DateTime` | `timestamp` | NO | `now()` | — |
| `updatedAt` | `DateTime` | `timestamp` | NO | `@updatedAt` | — |
| `user` *(rel)* | `User` | *(virtual)* | — | — | `@relation(fields: [userId], references: [id], onDelete: Cascade)` |
| `question` *(rel)* | `Question` | *(virtual)* | — | — | `@relation(fields: [questionId], references: [id], onDelete: Cascade)` |

---

## 5. Verification Status & Known Limitations

- **Schema & Catalog Parity:** `IMPLEMENTED_AND_RUNTIME_VERIFIED` (**Confidence: HIGH**) — All 24 models and 19 enums match local PostgreSQL (`313,040` options, `83,420` questions).
- **Uncommitted Migration State:** Migration `20261209010000_question_bank_overhaul` is applied in local PG (`steps = 1`) but untracked in git at commit `53842ab7435bac8efbe2941d131f30c79590c14a`.

---

## 6. Related Documents

- [COMPLETE-DATA-DICTIONARY.md](../COMPLETE-DATA-DICTIONARY.md)
- [INDEXES-AND-CONSTRAINTS.md](../INDEXES-AND-CONSTRAINTS.md)
- [DATA-LIFECYCLE.md](../DATA-LIFECYCLE.md)
- [DATA-INTEGRITY.md](../DATA-INTEGRITY.md)
