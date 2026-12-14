# Revision Queues, Bookmarks & Mistake Intelligence

- **Title:** Dual Revision Systems: Active Mock Mistakes Notebook vs Backend-Only Practice Mistake Intelligence, Library & Spaced Revision
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Verification Status:** `PARTIALLY_IMPLEMENTED` (Mock Mistakes Notebook `/v1/me/mistakes` & `mistakes.tsx` `IMPLEMENTED_SOURCE_VERIFIED`; Practice Mistake Classifier, `MISTAKE`/`REVISION` modes, `UserQuestionBookmark` & Library are `BACKEND_ONLY` & `IMPLEMENTED_AND_TEST_VERIFIED` via `practice.spec.ts`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document compares the student-visible Mock Mistakes screen (`apps/mobile/src/app/mistakes.tsx` -> `AttemptsService.mistakes`) against the v5 Mistake Intelligence, Bookmark/Notes Library, `MISTAKE` drill, and `REVISION` spaced-repetition queues inside `apps/api/src/practice/`.

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/mobile/src/app/mistakes.tsx` | 37 | 1–37 |
| `apps/mobile/src/components/ReviewItem.tsx` | 81 | 1–81 |
| `apps/api/src/attempts/attempts.service.ts` | 807 | 592–651, 782–806 |
| `apps/api/src/practice/intelligence.service.ts` | 1192 | 188–234 |
| `apps/api/src/practice/practice.service.ts` | 2203 | 869–1053, 1230–1312, 1892–1896, 2186–2202 |
| `apps/api/prisma/schema.prisma` | 3217 | 447–453, 918–954 |

---

## 2. Actual Implementation Description

Testwise has **two separate revision/mistake pipelines**:

1. **Active Mobile Pipeline — Attempt Mistakes Notebook (`IMPLEMENTED_SOURCE_VERIFIED`):**
   - `GET /v1/me/mistakes` (`student.controller.ts:202-205` -> `AttemptsService.mistakes`, `attempts.service.ts:783-806`).
   - Fetches the latest `100` wrong `AttemptAnswer` rows (`isCorrect: false`) from `SUBMITTED` / `AUTO_SUBMITTED` `Attempt`s, filters out tests whose `answerKeyPolicy` hasn't released keys yet (`keyRelease()`, lines `592-603`), deduplicates by `questionId`, extracts `PaperKeyQuestion` from the frozen `Attempt.paper` JSON, and returns `QuestionReview & { attemptId }`.
   - Rendered in `apps/mobile/src/app/mistakes.tsx` using expandable `ReviewItem` cards (read-only review — cannot re-drill, bookmark, classify mistake type, or mark mastered).

2. **v5 Practice Center Pipeline (`BACKEND_ONLY`, `IMPLEMENTED_AND_TEST_VERIFIED` via `practice.spec.ts`):**
   - **Automatic Mistake Classification (`classifyMistake`, `intelligence.service.ts:191-233`):** Categorizes every wrong `PracticeAnswer` into `MistakeCategory` (`CONCEPTUAL`, `CALCULATION`, `MISREADING`, `GUESS`, `TIME_PRESSURE`):
     1. Honors explicit `clientCategory` if supplied.
     2. `TIME_PRESSURE`: `timeSpentSec > max(10, expectedTimeSec ?? 60) * 1.5`.
     3. `MISREADING`: `0 < timeSpentSec < 10`.
     4. `CALCULATION`: for `NUMERIC` questions with finite `givenNumeric` and numeric `target` — sign inversion (`|given + target| <= 1e-6`), power-of-10 factor (`0.01, 0.1, 10, 100, 1000` within `5%`), or rounding closeness (`|given - target| <= max(2, |target| * 0.25)`).
     5. `CONCEPTUAL`: fallback default.
     *(Note: `'GUESS'` is only recorded when explicitly supplied by the client; the automatic heuristic never emits `'GUESS'`.)*
   - **Distractor Feedback (`practice.service.ts:1892-1896`):** Extracts `whySelectedIncorrect` from `solutionDetails.whyOthersIncorrect[selectedLabels[0]]`.
   - **`MISTAKE` Practice Mode (`practice.service.ts:1231-1257`):** Bridges BOTH pipelines in selection by pulling `wrongIds` from BOTH `PracticeAnswer` (`isCorrect: false`) AND submitted `AttemptAnswer` (`isCorrect: false`), intersecting with `PUBLISHED_QUESTION_WHERE` and user filters.
   - **`REVISION` Practice Mode (`practice.service.ts:1260-1312`):** Combines SM-2 overdue scopes (`UserTopicMastery.nextReviewDueAt <= now`, sorted oldest-due first) and `UserQuestionBookmark` question IDs, falling back to lowest-mastery practiced topics.
   - **Personal Library (`PracticeService.library`, `practice.service.ts:871-1029`):** Paginated 6-tab repository (`bookmarked`, `incorrect`, `skipped`, `difficult`, `notes`, `history`) backed by `UserQuestionBookmark` (`addBookmark`/`removeBookmark`, `lines 1031-1052`, with study `note`) and `PracticeAnswer`. *(Bookmark & note editing work ONLY via `/v1/practice/bookmarks/:questionId` — `SeriesBookmark` on mobile bookmarks test series, not questions.)*

---

## 3. Data Flow Comparison

```mermaid
flowchart LR
    subgraph ActiveMobile["Mobile Today (Mock/Series Only)"]
        MockSubmit["Attempt Submit"] --> WrongMock["AttemptAnswer (isCorrect=false)"]
        WrongMock -->|"GET /v1/me/mistakes"| MistakesScreen["/mistakes (Read-only ReviewItem)"]
    end

    subgraph V5Practice["Backend-Only v5 Practice & Revision"]
        PractAns["PracticeAnswer (isCorrect=false)"] --> Classifier["classifyMistake() + whySelectedIncorrect"]
        Classifier --> MistakeDrill["POST /v1/practice/sessions mode=MISTAKE (Reads Practice + Attempt wrongs)"]
        MasteryDue["UserTopicMastery (nextReviewDueAt <= now)"] --> RevDrill["POST /v1/practice/sessions mode=REVISION"]
        QBM["UserQuestionBookmark + notes"] --> RevDrill
        QBM --> Library["GET /v1/practice/library (6 tabs)"]
        PractAns --> Library
    end

    WrongMock -.->|"Bridged in MISTAKE mode (BACKEND_ONLY)"| MistakeDrill
```

---

## 4. Edge Cases & Known Limitations

1. **`LRN-001` (`BACKEND_ONLY` Interactive Drilling & Bookmarks):** Mobile `/mistakes` is purely a passive read-only list (`mistakes.tsx`). Students have no UI to launch a `MISTAKE` re-attempt drill, trigger `REVISION`, filter by `MistakeCategory`, bookmark individual questions, or save personal question notes.
2. **No Resolution / Clearance Tracking in `MISTAKE` Drill (`practice.service.ts:1233-1249`):** `selectQuestionsForMode` for `MISTAKE` fetches `isCorrect: false` history unconditionally (even if the student subsequently answered the same question correctly in a later `PracticeAnswer` or `MISTAKE` drill!). A student can keep receiving already-corrected questions until older wrongs drop past `take: count * 3`.
3. **Mistake Deduction on `Attempt` Requires Released Key (`attempts.service.ts:794-796`):** Tournament mistakes stay hidden from `/v1/me/mistakes` while `answerKeyPolicy` is `AFTER_WINDOW` / `AFTER_FINAL` / `NEVER`.

---

## 5. Related Documents

- [PRACTICE-ENGINE.md](./PRACTICE-ENGINE.md)
- [MASTERY-AND-PROGRESS.md](./MASTERY-AND-PROGRESS.md)
- [LEARNING-JOURNEYS.md](../user-flows/LEARNING-JOURNEYS.md)
- [MOCK-EXAMINATIONS.md](./MOCK-EXAMINATIONS.md)
