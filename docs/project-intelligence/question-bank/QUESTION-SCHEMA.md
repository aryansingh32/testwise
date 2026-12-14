# Question Schema & Persistence Model

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty — additive schema changes exist uncommitted in `apps/api/prisma/schema.prisma` and `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/migration.sql`, deployed locally (`30` migrations up to date).

---

## 1. Scope & Investigation Methodology

Line-by-line audit of Prisma DDL, additive SQL migration, and `@testwise/shared` TypeScript/Zod schemas governing Questions, Options, Passages, Assets, Translations, Classifications, Provenance, Relations, Error Reports, Import Staging, Practice Mastery, and Test Snapshots. Verified live against local PostgreSQL (`localhost:5433`) via `@prisma/client@6.10.1`.

## 2. Source Files Inspected

- `apps/api/prisma/schema.prisma` (3217 lines; 1–3217 inspected, focus lines 174–965, 1214–1334)
- `apps/api/prisma/migrations/20261209010000_question_bank_overhaul/migration.sql` (852 lines; 1–852 inspected)
- `packages/shared/src/enums.ts` (304 lines; 1–304 inspected)
- `packages/shared/src/content-blocks.ts` (782 lines; 1–782 inspected)
- `packages/shared/src/schemas.ts` (571 lines; 1–571 inspected)
- `packages/shared/src/types-m3.ts` (805 lines; 1–805 inspected)

## 3. Actual Implementation Description

**Status:** `IMPLEMENTED_AND_RUNTIME_VERIFIED` (local Postgres matches Prisma schema 100%) | **Confidence:** `HIGH`

The Question Bank database design adds 17 new tables, 14 enums, and 27+ columns onto existing `Topic`, `Question`, `QuestionOption`, and `QuestionVersion` models cleanly in `20261209010000_question_bank_overhaul/migration.sql` without dropping or mutating existing rows.

```mermaid
erDiagram
  Exam ||--o{ Question : has
  Subject ||--o{ Question : has
  Chapter ||--o{ Question : has
  Topic ||--o{ Question : has
  Subtopic ||--o{ Question : has
  QuestionPassage ||--o{ Question : groups
  ImportJob ||--o{ Question : creates
  ImportJob ||--o{ QuestionStaging : stages
  ImportBatch ||--o{ Question : legacy_creates
  Question ||--o| Question : canonicalQuestion
  Question ||--o{ QuestionOption : has_options
  Question ||--o{ QuestionVersion : snapshots
  Question ||--o{ QuestionClassification : mapped_to
  Question ||--o{ QuestionSource : provenanced_by
  Question ||--o{ QuestionAsset : media_files
  Question ||--o{ QuestionTranslation : localized_in
  Question ||--o{ QuestionRelation : links_from
  Question ||--o{ QuestionErrorReport : reported_by_users
  Question ||--o{ PracticeAnswer : answered_in
  Question ||--o{ UserQuestionBookmark : bookmarked_by
```

## 4. Detailed Functionality & Model Inventory

### 4.1 Core `Question` Model (`schema.prisma:489-580`)

| Field Group | Columns & Types | Purpose & Constraints |
| --- | --- | --- |
| Identity & Refs | `id String @id @default(cuid())`, `refId String? @unique`, `importBatchId String?`, `importJobId String?` | CUID primary key; optional `PYQBOX-*`/`TW-*` external reference ID |
| Classification & Content Links | `type QuestionType`, `difficulty Difficulty`, `status QuestionStatus @default(DRAFT)`, `examId String?`, `subjectId String`, `chapterId String?`, `topicId String?`, `subtopicId String?`, `passageId String?`, `classLevel Int?` | Primary inline taxonomy pointers (`subjectId` required; `onDelete: SetNull` on chapter/subtopic/passage) |
| Legacy String & Image Stem | `textEn String`, `textHi String?`, `solutionEn String?`, `solutionHi String?`, `imageUrl String?`, `solutionImageUrl String?` | Backward-compatible raw stem/solution/single-image columns; GIN FTS index `Question_textEn_fts_idx` on `"textEn"` (`migration.sql:493`) |
| Structured v5 Rich Content | `contentVersion Int @default(1)`, `contentBlocks Json?`, `solutionBlocks Json?`, `solutionDetails Json?`, `answerSpec Json?` | Schema-validated `ContentBlock[]`, `SolutionDetails`, and 7-kind `AnswerSpec`. Note: **no `hiContentBlocks` or `hiSolutionBlocks` columns on `Question`** |
| Deduplication | `canonicalHash String?`, `canonicalQuestionId String?` | SHA-256 hash & self-relation (`"CanonicalQuestion"`) linking duplicates |
| Difficulty & Timing Calibration | `sourceDifficulty Difficulty?`, `estimatedDifficulty Difficulty?`, `empiricalDifficulty Difficulty?`, `difficultyConfidence Float?`, `difficultySampleSize Int @default(0)`, `expectedTimeSec Int?`, `avgTimeSec Float?`, `empiricalAccuracy Float?`, `attemptCount Int @default(0)`, `misconceptionTags String[] @default([])` | Multi-stage difficulty tracking + telemetry counters (`attemptCount`, `avgTimeSec`, `empiricalAccuracy`) |
| Publication Gates | `contentVerified Boolean @default(false)`, `licenceStatus LicenceStatus @default(UNVERIFIED)`, `publishEligible Boolean @default(false)` | Materialized gate boolean (`publishEligible = status==='APPROVED' && contentVerified && (licenceStatus==='CLEARED'||'OWNED')`) |
| Legacy Answer & Scoring | `correctLabels String[]`, `correctNumeric Float?`, `numericTolerance Float?`, `marks Float @default(1)`, `negativeMarks Float @default(0)`, `tags String[]`, `source String?`, `licence String?` | Legacy grading fields retained in sync alongside `answerSpec` |
| Editorial & Audit | `version Int @default(1)`, `reviewNote String?`, `createdById String?`, `reviewedById String?`, `reviewedAt DateTime?`, `createdAt DateTime @default(now())`, `updatedAt DateTime @updatedAt` | Monotonic version counter & reviewer audit metadata |

**Indexes on `Question` (`schema.prisma:570-579`, `migration.sql:485-493`):**
`status`, `(examId, subjectId, difficulty)`, `(examId, subjectId, chapterId, topicId)`, `canonicalHash`, `canonicalQuestionId`, `(subjectId, chapterId, topicId)`, `(subjectId, chapterId, topicId, difficulty)`, `(publishEligible, status)`, `importJobId`, `passageId`, plus custom SQL GIN index `"Question_textEn_fts_idx" USING GIN (to_tsvector('english', "textEn"))`.

### 4.2 Supporting Question Content & Provenance Models

1. **`QuestionPassage` (`schema.prisma:469-487`):** Comprehension groups with `refId @unique`, `titleEn`, `titleHi`, `bodyEn`, `bodyHi`, `contentBlocks Json?`, `contentBlocksHi Json?`, `subjectId?`. Note `QuestionPassage` **does** have `contentBlocksHi`, unlike `Question`!
2. **`QuestionOption` (`schema.prisma:582-596`):** `questionId`, `label` (`@@unique([questionId, label])`), `textEn`, `textHi?`, `imageUrl?`, `contentBlocks Json?`, `sortOrder Int @default(0)`. Options now support diagrams & rich blocks.
3. **`QuestionVersion` (`schema.prisma:599-612`):** Immutable snapshots (`@@unique([questionId, version])`, `snapshot Json`, `reason?`, `changeKind?`, `changedById?`).
4. **`QuestionClassification` (`schema.prisma:614-644`):** Multi-exam / secondary taxonomy overlay linking `questionId` to `(examId?, subjectId, chapterId?, topicId?, subtopicId?, syllabusNodeId?)` with `isPrimary Boolean`, `confidence Float @default(1.0)`, `method ClassificationMethod` (`SOURCE_METADATA|RULE|AI|HUMAN`), `evidence String?`, `status ClassificationStatus` (`PENDING|VERIFIED|REJECTED`), `verifiedById?`, `verifiedAt?`.
5. **`QuestionSource` (`schema.prisma:646-672`):** Multi-paper provenance (`@@unique([questionId, sourceQuestionId])`) holding `examSlug`, `rawSubject`, `rawChapter`, `rawTopic`, `rawSubtopic`, `paperName`, `examYear Int?`, `shiftLabel`, `sourceUrl`, `datasetName`, `datasetSha256`, `licenceName`, `licenceUrl`, `originalAnswerRaw`, `rawPayload Json?`.
6. **`QuestionAsset` (`schema.prisma:674-701`):** Content-addressed media registry linking `questionId` (and optionally `optionId` or `passageId`) with `kind AssetKind` (`QUESTION|SOLUTION|OPTION|PASSAGE`), `position`, `sha256`, `mimeType`, `width?`, `height?`, `byteSize`, `storageKey`, `url`, `sourceUrl?`, `altText?`, `status AssetStatus` (`VERIFIED|PENDING|FAILED`).
7. **`QuestionTranslation` (`schema.prisma:703-727`):** `@@unique([questionId, language])`, storing `text`, `contentBlocks Json?`, `optionsJson Json?`, `solutionText?`, `solutionBlocks Json?`, `solutionDetails Json?`, `status TranslationStatus` (`MISSING|AI_DRAFT|IN_REVIEW|REVIEWED|APPROVED|REJECTED`), `provider?`, `model?`, `sourceHash`, `reviewerId?`, `reviewedAt?`, `reviewNote?`. **Note:** `QuestionTranslation` is where Hindi `contentBlocks`, `solutionBlocks`, and `solutionDetails` actually live in Postgres (`QuestionEditor.tsx:917-925`).
8. **`QuestionRelation` (`schema.prisma:729-744`):** Graph edges (`@@unique([questionId, relatedQuestionId, relationType])`) with `QuestionRelationType` (`SIMILAR|PREREQUISITE|SAME_CONCEPT_DIFFERENT_PATTERN|PROGRESSIVE`), `score Float @default(1.0)`, `reason?`.
9. **`QuestionErrorReport` (`schema.prisma:746-765`):** Student issue reports (`questionId`, `userId`, `reasonCode`, `description`, `status ErrorReportStatus` `OPEN|TRIAGED|FIXED|DISMISSED`, `resolutionNote?`, `resolvedById?`, `resolvedAt?`).

### 4.3 Bulk Staging, Practice & Mastery Models

- **`ImportJob` (`schema.prisma:790-815`) & `QuestionStaging` (`schema.prisma:817-839`):** Resumable batch runner state (`ImportJobStatus`: `PENDING|STAGING|VALIDATING|CLASSIFYING|IMPORTING|COMPLETED|FAILED|PAUSED|ROLLED_BACK`) + per-row `@@unique([jobId, refId])` staging records storing `disposition` (`READY_DRAFT|HELD`), `reasons String[]`, `rawPayload`, `normalizedPayload`, `classificationPayload`.
- **`UserTopicMastery` (`schema.prisma:843-877`):** SM-2 spaced repetition & mastery telemetry keyed on `@@unique([userId, scopeKey])`, where `scopeKey` (`${examId||'global'}:${subjectId}:${chapterId||'none'}:${topicId||'none'}:${subtopicId||'none'}`) intentionally avoids PostgreSQL NULL-uniqueness pitfalls (`schema.prisma:846`).
- **`PracticeSession` (`schema.prisma:879-916`) & `PracticeAnswer` (`schema.prisma:918-939`):** Stores `PracticeMode` (`LEARN|PRACTICE|EXAM|SPEED|PYQ|ADAPTIVE|MISTAKE|REVISION|CUSTOM`), `questionIds String[]`, `config Json`, and per-question answers with `MistakeCategory`, `hintsUsed`, `timeSpentSec`.
- **`UserQuestionBookmark` (`schema.prisma:941-954`):** `@@unique([userId, questionId])` + `note?`.

## 5. Data Flow & Configuration

- Strict Zod validation exists at API boundaries in `packages/shared/src/schemas.ts:188-264` and `packages/shared/src/content-blocks.ts:5-197`.
- JSONB null normalization uses `Prisma.DbNull` vs `Prisma.JsonNull` (`questions.service.ts`) cleanly.

## 6. Edge Cases & Known Limitations / Mismatches

1. **Schema Drift vs Historical Docs:** Early planning docs (`docs/question-bank/{ARCHITECTURE,MIGRATION-PLAN,PROGRESS.json}`) reference non-existent models/fields `isImageBased`, `QuestionAssetLink`, `QuestionCalibration`, `AiEnrichmentJob`, `UserQuestionMastery`, `stemBlocksEn`, and `editorialState`. None exist in `schema.prisma`.
2. **Bilingual Rich-Block Asymmetry:** `QuestionPassage` has `contentBlocksHi` (`schema.prisma:477`), whereas `Question` stores Hindi rich blocks exclusively in `QuestionTranslation` (`708, 711-712`). Mobile or API DTO serializers (`PaperQuestion` in `types-m3.ts:45-60` and `attempts.service.ts:613-647`) only project a single `contentBlocks` / `solutionBlocks` array (English) — `PaperQuestion` has NO `contentBlocksHi`, `solutionBlocksHi`, or `solutionDetailsHi` (`QB-010`).
3. **Unconstrained `QuestionClassification` Uniqueness:** `QuestionClassification` (`schema.prisma:614-644`) has no unique constraint preventing duplicate secondary rows for the same `(questionId, examId, subjectId, chapterId, topicId, subtopicId)`.
4. **Cascade vs Freeze Safety:** `TestQuestion.question` uses `onDelete: Restrict` or default FK without cascade delete (preserving published tests), while `Attempt.paper` freezes an immutable JSON snapshot at attempt start (`attempts.service.ts:88-176`).

## 7. Related Documents

- [TAXONOMY-ARCHITECTURE.md](./TAXONOMY-ARCHITECTURE.md)
- [QUESTION-FORMATS.md](./QUESTION-FORMATS.md)
- [QUESTION-IMPORT-PIPELINE.md](./QUESTION-IMPORT-PIPELINE.md)
- [CURRENT-DATASET-STATUS.md](./CURRENT-DATASET-STATUS.md)
