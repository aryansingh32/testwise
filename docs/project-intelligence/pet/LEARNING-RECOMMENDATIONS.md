# Pet Learning Recommendations & Mastery Intelligence Audit

- **Title:** Verification of Question/Topic Mastery, Practice Session Enrichment, Roadmaps & Broken `/practice` Deep Links
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `PARTIALLY_IMPLEMENTED` (server queries real mastery/attempts/practice DB; `/practice` deep links are **`BROKEN`** on mobile `PET-001`; client advice ignores `weakTopics` & Roadmaps `PET-009`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Directly verifies the critical audit question: *Do Pet learning recommendations actually inspect `Question` / `UserTopicMastery` / `PracticeSession` / Roadmaps, or only simple home/mistake signals — and what happens when students tap server-generated `/practice` links?*

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Finding Verified |
|---|---:|---|---|
| `apps/api/src/pet/pet.service.ts` | 4,705 | 1,244–1,910, 2,653–2,870 | `attemptAnswer`, `UserTopicMastery`, `PracticeSession`, `/practice` links |
| `apps/api/src/pet/pet-training.ts` | 2,739 | 2,316–2,739 | `rankServerRecommendations` practice scoring |
| `apps/mobile/src/pet/intelligence.ts` | 4,605 | 310–460, 2,163–2,254 | `buildNextPracticeAdvice`, `buildQuickActionsAdvice` |
| `apps/mobile/src/app/(tabs)/store.tsx` | 912 | 210–270 | `usePetPage` `/store` using `pageKey: 'practice'` |
| `apps/api/src/practice/practice.controller.ts` | 204 | 1–204 | Backend Practice API `/v1/practice/*` |
| `apps/api/src/practice/practice.service.ts` | 2,203 | 1–60 | Backend Practice module (isolated from mobile) |
| `packages/shared/src/pet-registry.ts` | 762 | 1–762 | Absence of `/practice` route & `practice.*` anchors |

---

## 2. Server-Side vs. Client-Side Learning Signal Depth

### A. What the Server ACTUALLY Queries (`PetService.getContext()`, `pet.service.ts:1244-1905`)
Contrary to older client heuristics, the backend context engine **does inspect real granular question, mastery, and practice records**:
1. **Submitted Attempts & Wrong Answers:** Calls `attempts.analytics()` and `attempts.mistakes()`, plus queries recent `attemptAnswer` + `question` topic/subject relations (`pet.service.ts:1667-1715`) to compute per-topic accuracy (`accuracy < 80` flagged as weak).
2. **`UserTopicMastery` (Spaced Repetition & Weak Skills):** Queries `userTopicMastery` (`pet.service.ts:1716-1765`), extracting:
   - `dueRevisionMasteries` (`nextReviewDueAt <= now`, sorted by `daysOverdue` descending, `masteryScore` ascending).
   - `weakMasteries` (`accuracy < 80 || masteryLevel === 'NEEDS_REVISION' || masteryScore < 65`).
   - Merges into top 5 `learning.weakTopics`.
3. **`PracticeSession` & `PracticeAnswer`:** Finds active `PracticeSession`, completed practice sessions (computing `recentPracticeImprovement` score delta), and recent incorrect `PracticeAnswer` rows.
4. **Enrolled Series Continuation:** Inspects `enrollment.series.tests` and completed attempts (`pet.service.ts:1645-1665`) to find the next uncompleted test.
5. **Zero Roadmap (`ExamSyllabusNode`) Integration:** Neither `PetService.getContext()` nor `pet-training.ts` queries `ExamSyllabusNode` or links to any study roadmap UI.

### B. Critical Bug: Server Generates Broken `/practice` Deep Links (`PET-001`, `BROKEN`, `HIGH`)
Inside `PetService.getContext()` (`apps/api/src/pet/pet.service.ts:2731-2831`), whenever `intelligenceHints.recommendations` contains a `'practice'` funnel card and `!openAttempt`, the server overwrites `rec.route` and `rec.anchorId`:

| Server Signal Priority | Overwritten `route` | Overwritten `anchorId` | Mobile Outcome Today |
|---|---|---|---|
| 1. Open `PracticeSession` | `/practice?sessionId=...` | `practice.resume` | **404 (`+not-found.tsx`)** |
| 2. Overdue/Due `UserTopicMastery` | `/practice?mode=REVISION&topicId=...` | `practice.revision` | **404 (`+not-found.tsx`)** |
| 3. Weak `UserTopicMastery` | `/practice?mode=ADAPTIVE&topicId=...` | `practice.adaptive` | **404 (`+not-found.tsx`)** |
| 4. Wrong `PracticeAnswer`s | `/practice?mode=MISTAKE` | `practice.mistakes` | **404 (`+not-found.tsx`)** |
| 5. Practice improvement `>= 5%` | `/practice?mode=ADAPTIVE` | `practice.adaptive` | **404 (`+not-found.tsx`)** |

Because `apps/mobile/src/app/practice*` **does not exist** (`apps/api/src/practice/*` is `BACKEND_ONLY`) and `PET_PAGE_REGISTRY` / `PET_ANCHOR_CATALOG` contain no `/practice` entry or `practice.*` anchors (only legacy `/store` tutorials use `practice.1`..`8`), tapping any enriched practice CTA in `PetBubble` routes the student to `+not-found.tsx` (where Twi becomes `blocked`).

### C. What the Mobile Client Actually Inspects (`intelligence.ts`, `PET-009`)
Client-side advice builders (`buildNextPracticeAdvice` at `intelligence.ts:310-422`, `buildQuickActionsAdvice` at `intelligence.ts:2163-2217`) operate purely on coarse `ctx.learning` fields:
- `unfinishedAttempt` -> `/exam/${attemptId}`
- `mistakesCount > 0` -> `/mistakes`
- `weakSubject` (`accuracy < 75`) -> `/analysis`
- `enrolledSeries` (`nextTestId`) -> `/series/${slug}`
- `goalCompletedToday` & `testsCompleted === 0` -> `/store` (`recommendedSeries[0]`)
Client advice builders **ignore `ctx.learning.weakTopics`** and have **no awareness of `PracticeSession` or `UserTopicMastery`**.

### D. Secondary Inconsistency (`PET-009`)
`PetService.getContext()` sets `ctx.learning.testsCompleted` (`pet.service.ts:2865`) strictly to `analytics.testsTaken` (omitting `typedPracticeSessions.length`), while passing `analytics.testsTaken + typedPracticeSessions.length` (`pet.service.ts:2653`) to `rankServerRecommendations`.

---

## 3. Verification Status & Related Documents

- **Verified:** `pet.spec.ts` explicitly unit-tests `PetService.getContext()` `UserTopicMastery` / `PracticeSession` enrichment producing `/practice?mode=REVISION&topicId=...` routes against a mocked database, while filesystem inspection confirms `apps/mobile/src/app/` lacks any `/practice` route.
- **Related Docs:** [CONTEXT-ENGINE.md](./CONTEXT-ENGINE.md) | [ROUTE-AWARENESS.md](./ROUTE-AWARENESS.md) | [PET-PAGE-COVERAGE.md](./PET-PAGE-COVERAGE.md) | [../user-flows/LEARNING-JOURNEYS.md](../user-flows/LEARNING-JOURNEYS.md)
