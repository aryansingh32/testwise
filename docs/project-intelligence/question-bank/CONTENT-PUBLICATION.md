# Content Publication, Moderation & Compliance Gates

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty — uncommitted `publishEligible`, `contentVerified`, `licenceStatus`, `bulkLicence`, `review` segregation-of-duties, and Admin Queue/Enrichment UI.

---

## 1. Scope & Investigation Methodology

Traces every editorial, verification, copyright/licence, and `publishEligible` gate from question creation/import through moderation queues, test assembly/publishing, duel selection, practice discovery, and student error reporting.

## 2. Source Files Inspected

- `apps/api/src/questions/questions.service.ts` (228–235, 941–1012, 1317–1384, 1592–1715)
- `apps/api/src/questions/questions.controller.ts` (278–528)
- `apps/api/src/questions/import-jobs.service.ts` (2004–2008)
- `apps/api/src/tests/tests.service.ts` (110–239)
- `apps/api/src/duels/duels.service.ts` (57–92)
- `apps/api/src/practice/intelligence.service.ts` (23–26)
- `apps/api/src/practice/practice.service.ts` (700–1445)
- `apps/api/src/catalog/catalog.controller.ts` (71–110)
- `apps/admin/src/pages/{Questions,QuestionEditor,QuestionQueues,QuestionEnrichment,TestEditor}.tsx`

## 3. Actual Implementation Description

**Overall Gate Model:** `IMPLEMENTED_AND_TEST_VERIFIED` in Question CRUD + Practice API | **Enforcement Consistency:** `PARTIALLY_IMPLEMENTED` (bypassed in Test publishing & Duel fallback) | **Confidence:** `HIGH`

Testwise enforces a **three-factor publication gate** materialized into `Question.publishEligible` (`questions.service.ts:228-235`):
```ts
publishEligible = status === 'APPROVED' && contentVerified && (licenceStatus === 'CLEARED' || licenceStatus === 'OWNED')
```

| Consumer / Surface | Enforces `status === 'APPROVED'` | Enforces `contentVerified` / `publishEligible` | Evidence |
| --- | :---: | :---: | --- |
| **v5 Bulk Import Commit (`ImportJobsService`)** | Sets `'DRAFT'` | Sets `contentVerified=false`, `licenceStatus='UNVERIFIED'`, `publishEligible=false` | `import-jobs.service.ts:2004-2007` |
| **Practice Question Center (`PracticeService` / `IntelligenceService`)** | YES | **YES** (`PUBLISHED_QUESTION_WHERE`) | `intelligence.service.ts:23-26` |
| **Test Publishing (`TestsService.setStatus`)** | YES | **NO (`BROKEN` gate enforcement)** | `tests.service.ts:110-122` only checks `status !== 'APPROVED'` |
| **Test Auto-Assemble (`TestsService.assemble` & `TestEditor.tsx`)** | YES | **Optional (`TestEditor.tsx` omits `publishEligible`)** | `tests.service.ts:155, 212`; `TestEditor.tsx:307-313` |
| **Duel Matchmaking (`DuelsService.pickQuestions`)** | YES | **Preferred with fallback (`publishEligible` dropped if < count)** | `duels.service.ts:84-90` |
| **Public Syllabus Question Counts (`CatalogController.examSyllabus`)** | YES | **NO** | `catalog.controller.ts:86-97` |

## 4. Detailed Functionality

### 4.1 Editorial State Machine & Segregation of Duties (`questions.service.ts:1663-1715`)
- **Transitions (`review`):**
  - `SUBMIT`: `DRAFT | REJECTED -> IN_REVIEW`
  - `APPROVE`: `IN_REVIEW | DRAFT -> APPROVED` (requires `content.review` permission; **blocks self-approval** if `q.createdById === admin.id && admin.role !== 'SUPER_ADMIN'`)
  - `REJECT`: `IN_REVIEW -> REJECTED` (requires non-empty `note`; frontend `QuestionEditor.tsx:5399` requires >= 3 chars)
  - `RETIRE`: `APPROVED -> RETIRED`
  - `REOPEN`: `REJECTED | RETIRED -> DRAFT`
- **Automatic Re-Review on Edit (`questions.service.ts:1640-1643`):** Any `PUT /v1/admin/questions/:id` on an `APPROVED` question resets `status = 'IN_REVIEW'`, recomputes `publishEligible = false`, creates an immutable `QuestionVersion` snapshot (`1636-1638`), and increments `version`.
- **Direct Verification Toggle:** `PATCH` / `PUT` or Admin `Verify Content` button (`QuestionEditor.tsx:5126-5143`, `QuestionQueues.tsx:189-796`) updates `contentVerified` and recomputes `publishEligible`.

### 4.2 Copyright / Licence Clearance Gate (`questions.service.ts:941-1012`)
- `LicenceStatus` (`enums.ts:230-237`): `UNVERIFIED`, `PENDING_REVIEW`, `CLEARED`, `RESTRICTED`, `OWNED`.
- `POST /v1/admin/questions/bulk-licence` (`bulkLicence`, up to 1000 IDs): atomically updates `licenceStatus`, optional `licence` string & `contentVerified`, and recalculates `publishEligible` per question cleanly (`computePublishEligible`), audited in `AuditEvent`.
- In local PostgreSQL (`83,420` rows): `UNVERIFIED: 80,128`, `CLEARED: 1,913`, `OWNED: 1,379`; `publishEligible = true` on `3,292` rows (`100%` of `APPROVED` rows).

### 4.3 Error Reports Loop (`QuestionErrorReport`)
- Student endpoint: `POST /v1/practice/questions/:questionId/report` (`practice.controller.ts:140`, `practice.service.ts:1054-1102`) — rate-guarded/logged (`AuditEvent`), creates `status = 'OPEN'`. (`apps/mobile` has no UI calling this endpoint.)
- Admin resolution: `GET /v1/admin/questions/error-reports` & `POST /v1/admin/questions/error-reports/:reportId/resolve` (`TRIAGED | FIXED | DISMISSED` + `resolutionNote`), rendered in `QuestionQueues.tsx:1311-1740`.

## 5. Data Flow & Control Flow

```mermaid
flowchart LR
  IMP["Import / Create\nDRAFT + contentVerified=false\n+ licence=UNVERIFIED"] --> VER["Content Verification\ncontentVerified=true"]
  IMP --> LIC["Licence Gatekeeper\nCLEARED / OWNED"]
  IMP --> REV["Editorial Review\nAPPROVE (non-author)"]
  VER & LIC & REV --> PE["publishEligible = true"]
  PE --> PRAC["Practice Center\n(STRICT ENFORCEMENT)"]
  PE -. "Bypassed on Test Publish\n& Duel Fallback" .-> TEST["Tests & Duels"]
```

## 6. Edge Cases & Known Limitations

1. **Broken Admin Error-Report Deep Link (`QB-002`):** `apps/admin/src/pages/Questions.tsx:1132` navigates to `/questions/queues?tab=errors`, while `QuestionQueues.tsx:86-88` (`parseQueueTab`) only recognizes `'duplicates'` and `'reports'`, silently defaulting `'errors'` to `'verification'`.
2. **Test Publishing Gate Gap (`QB-003`):** Even though all `3,292` `APPROVED` questions in local DB currently have `publishEligible = true`, if an admin marks a newly imported question `APPROVED` before verifying content or clearing copyright (`licenceStatus = UNVERIFIED` -> `publishEligible = false`), `TestsService.setStatus('PUBLISHED')` (`tests.service.ts:115`) and `TestEditor.tsx:307` will still allow it into published Mock Tests & Tournaments, and `DuelsService.pickQuestions` (`duels.service.ts:87-90`) will fall back to it!
3. **Translation Review vs Question Status Asymmetry:** Approving a Hindi `QuestionTranslation` via `POST /v1/admin/ai/translations/:id/review` syncs `textHi`/`solutionHi` onto `Question` WITHOUT resetting `Question.status` to `'IN_REVIEW'`, whereas editing Hindi text directly via `QuestionEditor.tsx` (`PUT /v1/admin/questions/:id`) *does* revert an `APPROVED` question to `'IN_REVIEW'` (`QuestionEnrichment.tsx:1505`, `questions.service.ts:1640`).

## 7. Verification Status

- Segregation-of-duties (`self-approve` ForbiddenException for non-`SUPER_ADMIN`), `computePublishEligible`, and `Test` publish rules verified in source and typechecked.
- Local DB shows `3,292` `publishEligible: true`, `80,128` `publishEligible: false`, `0` `QuestionErrorReport` rows.

## 8. Related Documents

- [QUESTION-BANK-OVERVIEW.md](./QUESTION-BANK-OVERVIEW.md)
- [QUESTION-SELECTION.md](./QUESTION-SELECTION.md)
- [CURRENT-DATASET-STATUS.md](./CURRENT-DATASET-STATUS.md)
