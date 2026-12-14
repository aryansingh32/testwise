# Roadmap & Syllabus-Progression Mappings

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted v5 taxonomy/mastery/practice code).

---

## 1. Scope & Investigation Methodology

Independent audit to determine whether any literal "Roadmap" feature, model, endpoint, or mobile route exists, and to document the actual implemented syllabus-node progression and mastery systems (`ExamSyllabusNode`, `UserTopicMastery`, `IntelligenceService`, `PetService`) that serve roadmap-like progression.

## 2. Source Files Inspected

- Workspace-wide case-insensitive search (`grep -rni "roadmap" apps/api/src/ apps/admin/src/ apps/mobile/src/ packages/shared/src/ scripts/`) -> `ZERO_ROADMAP_MATCHES`.
- `apps/api/prisma/schema.prisma` (307–349, 439–452, 843–877)
- `apps/api/src/catalog/catalog.controller.ts` (70–280, 731–857)
- `apps/api/src/practice/intelligence.service.ts` (1–1192)
- `apps/api/src/practice/practice.service.ts` (170–699, 1198–1445)
- `apps/api/src/pet/pet.service.ts` (2730–2835)
- `apps/admin/src/pages/Taxonomy.tsx` (1456–1778, 2587–2857)
- `apps/mobile/src/app/` directory structure (no `roadmap/` or `practice/` routes)

## 3. Actual Implementation Description

| Capability | Status Tag | Confidence | Evidence |
| --- | --- | --- | --- |
| **Literal `Roadmap` Entity / Route / UI** | `NOT_IMPLEMENTED` | `HIGH` | Zero literal `roadmap` matches in code |
| **Exam Syllabus Tree (`ExamSyllabusNode`)** | `IMPLEMENTED_AND_RUNTIME_VERIFIED` (`1,239` nodes synced locally) | `HIGH` | `schema.prisma:314-349`, `catalog.controller.ts:70-280`, `Taxonomy.tsx:1456-1778` |
| **Mastery & Spaced Repetition Progression (`UserTopicMastery`)** | `BACKEND_ONLY` (`0` rows in DB; tested in `practice.spec.ts`) | `HIGH` | `schema.prisma:843-877`, `intelligence.service.ts:261-354, 538-929` |
| **Pet Contextual Study Deep-Links (`/practice?mode=...`)** | `BACKEND_ONLY` (`apps/mobile` target route absent) | `HIGH` | `pet.service.ts:2731-2830` vs absent `apps/mobile/src/app/practice/` |

There is **no dedicated `Roadmap` model, controller, or mobile screen**. What serves as Testwise's structured study/learning progression is the combination of:
1. **`ExamSyllabusNode` (`1,239` rows in DB):** Recursive ordered tree (`SUBJECT -> CHAPTER -> TOPIC -> SUBTOPIC`, `sortOrder`, `weightagePercent`, `officialCode`) per exam.
2. **`UserTopicMastery` + `PracticeService.browse` / `IntelligenceService.examIntelligence`:** Tracks 5 progression states (`MasteryLevel`: `NOT_STARTED` -> `LEARNING` -> `NEEDS_REVISION` -> `PROFICIENT` -> `MASTERED`), SM-2 spaced repetition (`easeFactor`, `intervalDays`, `nextReviewDueAt`), weightage-priority gaps (`priorityGapScore`), and sequential `ExamReadiness` scores.
3. **`PetService` Study Recommendations:** Emits deep links (`/practice?mode=REVISION&topicId=...`, `/practice?mode=ADAPTIVE&topicId=...`, `/practice?mode=MISTAKE`, `/practice?sessionId=...`) pointing to an unimplemented mobile screen (`QB-001`).

## 4. Detailed Functionality

### 4.1 `ExamSyllabusNode` Tree Hierarchy (`schema.prisma:314-349`)
- Links `examId`, optional `parentId` (`ExamSyllabusHierarchy`), `nodeType` (`SUBJECT|CHAPTER|TOPIC|SUBTOPIC`), canonical IDs (`subjectId`, `chapterId`, `topicId`, `subtopicId`), `titleEn`, `titleHi`, `officialCode`, `weightagePercent`, `sortOrder`, `active`.
- `CatalogController.examSyllabus` (`GET /v1/catalog/exams/:slug/syllabus`, `catalog.controller.ts:70-280`) builds the nested `syllabusNodes` tree for student-facing clients.

### 4.2 SM-2 Mastery Progression (`intelligence.service.ts:261-354`)
- Scope key (`buildMasteryScopeKey`, lines `64-78`): `${examId||'global'}:${subjectId}:${chapterId||'none'}:${topicId||'none'}:${subtopicId||'none'}` (`@@unique([userId, scopeKey])`).
- On practice answer submission (immediately in `LEARN`/`PRACTICE`/`SPEED`/`ADAPTIVE`/`MISTAKE`/`REVISION`/`CUSTOM`/`PYQ`, or deferred until `completeSession` in `EXAM` mode):
  - Updates `attemptedCount`, `correctCount`, `accuracy`, `avgTimeSec`, `streak`, `easeFactor`, `intervalDays`, `nextReviewDueAt`.
  - Computes `masteryScore` (`0–100`) and classifies `MasteryLevel`:
    - `attemptedCount === 0` -> `NOT_STARTED`
    - `masteryScore >= 85 && accuracy >= 85 && streak >= 3 && attemptedCount >= 5` -> `MASTERED`
    - `masteryScore >= 68 && accuracy >= 70 && attemptedCount >= 3` -> `PROFICIENT`
    - `accuracy < 55 || masteryScore < 45 || !isCorrect` -> `NEEDS_REVISION` (exact fallback order in `intelligence.service.ts:322-335`)
    - Otherwise -> `LEARNING`.

### 4.3 Examiner Intelligence & Readiness (`intelligence.service.ts:538-929`)
- `GET /v1/practice/exams/:examId/intelligence` aggregates `ExamSyllabusNode`, `QuestionClassification`, `QuestionSource` historical year weightages, and `UserTopicMastery` to produce `highYieldFocus` topics sorted by `priorityGapScore = weightagePercent * ((100 - masteryScore) / 100)`, plus an overall `readinessScore` combining `avgMasteryScore * 0.4` + coverage + recent accuracy + speed factors.

## 5. Data Flow & Control Flow

```mermaid
flowchart LR
  ESN["ExamSyllabusNode (1,239)"] --> EXP["GET /v1/catalog/exams/:slug/syllabus\n& /v1/practice/browse"]
  PA["PracticeAnswer submit / EXAM complete"] --> SM2["computeMasteryUpdate()\n(SM-2 interval + MasteryLevel)"]
  SM2 --> UTM["UserTopicMastery (0 rows in DB)"]
  UTM --> EI["IntelligenceService.examIntelligence()\n(priorityGapScore, readinessScore)"]
  UTM --> PET["PetService.getContext()\n(/practice?mode=REVISION/ADAPTIVE)"]
  PET -. "BROKEN IN MOBILE\nNo /practice route" .-> MOB["apps/mobile (Missing)"]
```

## 6. Dependencies & Configuration

- Relies on `ExamSyllabusNode.weightagePercent` for high-yield scoring (falls back to question share % when `weightagePercent` is null) and `AppConfig` practice/pet settings.

## 7. User-Facing Behavior, Edge Cases & Limitations

1. **Zero Student Roadmap / Practice UI (`QB-001`):** `apps/mobile/src/app/` has no `/roadmap` or `/practice` routes. Only `apps/admin` exposes the `ExamSyllabusNode` tree editor (`Taxonomy.tsx`).
2. **Exam Attempts Do Not Update `UserTopicMastery`:** `AttemptsService` (`attempts.service.ts:517-570`) writes `AttemptAnswer` and recalculates `Analytics` on demand, **NOT** updating `UserTopicMastery` or spaced-repetition `nextReviewDueAt`. Only `PracticeService` writes `UserTopicMastery`.
3. **Syllabus Weightage Coverage:** Need check on whether `ExamSyllabusNode.weightagePercent` is populated in `canonical-taxonomy.json`; when `null`, `intelligence.service.ts` derives empirical share from question counts.

## 8. Verification Status

- Verified zero `roadmap` occurrences across source trees.
- Mastery state machine (`NOT_STARTED`..`MASTERED`) & `examIntelligence` priority gap sorting unit-tested and passing in `apps/api/src/practice/practice.spec.ts:173-209, 751-815`.
- Local Postgres confirms `1,239` `ExamSyllabusNode` rows and `0` `UserTopicMastery` / `0` `PracticeSession` rows.

## 9. Related Documents

- [TAXONOMY-ARCHITECTURE.md](./TAXONOMY-ARCHITECTURE.md)
- [EXAM-SUBJECT-MAPPINGS.md](./EXAM-SUBJECT-MAPPINGS.md)
- [QUESTION-SELECTION.md](./QUESTION-SELECTION.md)
- [QUESTION-BANK-INTEGRATION-MATRIX.md](./QUESTION-BANK-INTEGRATION-MATRIX.md)
