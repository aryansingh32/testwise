# Question Selection, Assembly & Discovery Engines

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty — uncommitted Practice Question Center (`PracticeService`, `IntelligenceService`), Test Auto-Assemble (`TestsService.assemble`), Duel Selection (`DuelsService.pickQuestions`), and Admin search/filtering (`QuestionsService.list`).

---

## 1. Scope & Investigation Methodology

Documents every query, sampling, filtering, shuffling, and eligibility algorithm selecting questions for: Student Practice Modes (`9` modes), Explorer & For-You feeds, Next-Question Adaptive recommendations, Mock Test assembly, Duels, Tournaments, and Admin Bank filtering at 80k+ scale.

## 2. Source Files Inspected

- `apps/api/src/practice/practice.service.ts` (170–1445)
- `apps/api/src/practice/intelligence.service.ts` (23–55, 931–1192)
- `apps/api/src/tests/tests.service.ts` (155–239)
- `apps/api/src/duels/duels.service.ts` (57–122)
- `apps/api/src/tournaments/tournaments.service.ts` (296–324)
- `apps/api/src/attempts/attempts.service.ts` (88–176)
- `apps/api/src/questions/questions.service.ts` (302–535)
- `apps/admin/src/pages/TestEditor.tsx` (301–376)

## 3. Actual Implementation Description

**Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (Backend API) / `NOT_IMPLEMENTED` (Mobile Practice Discovery UI) | **Confidence:** `HIGH`

Every selection subsystem replaces naive full-table reads with bounded/indexed queries, though Duel and Test selectors have minor scale/gate caveats documented below.

## 4. Detailed Functionality by Consumer

### 4.1 Practice Center Discovery (`PracticeService.browse`, `forYou`, `exploreQuestions`)
- **Enforced Base Gate (`intelligence.service.ts:23-26`):** `PUBLISHED_QUESTION_WHERE = { status: 'APPROVED', publishEligible: true }`.
- **Cross-Exam Scope (`examScopeWhere(examId)` `28-36`):** Matches `Question.examId === examId` OR `classifications.some({ examId, status: { not: 'REJECTED' } })`.
- **Question Explorer (`exploreQuestions`, `practice.service.ts:700-870`):**
  - Supports filtering by 5-level taxonomy, `examYear` (via `QuestionSource`), `difficulty`, `type`, `status` (`ALL|UNSOLVED|WRONG|SOLVED|BOOKMARKED`), `hasSolution`, `hasShortcut`, `bilingualOnly`, `q` search, and keyset/page pagination.
  - Note: Does NOT pass `publishEligible` optionally — always strictly enforces `PUBLISHED_QUESTION_WHERE`.
- **Smart Question Discovery / Next Recommendation (`IntelligenceService.recommendNextQuestion`, `1132-1192`):** After answering a question, checks outgoing `QuestionRelation` edges (`PROGRESSIVE` -> `SAME_CONCEPT_DIFFERENT_PATTERN` -> `SIMILAR`) excluding already-seen session IDs, falling back to same-topic questions matching adaptive difficulty.

### 4.2 All 9 Practice Session Modes (`PracticeService.selectQuestionsForMode`, `1198-1440`)

| `PracticeMode` | Selection Strategy | Fallback & Bounds |
| --- | --- | --- |
| `LEARN`, `PRACTICE`, `EXAM`, `SPEED`, `CUSTOM` | Filters by `PUBLISHED_QUESTION_WHERE` + taxonomy + `bilingualOnly`/`hasShortcut`/`onlyBookmarked`/`examYear`; prefers **unsolved** (`NOT practiceAnswers.some({ userId, isCorrect: true })`) | `fetchBoundedCandidates`: `count()` + random `skip` capped at `min(total-take, 4000)`, `take = min(200, max(count*3, count))`, Fisher-Yates shuffle. Backfills solved items if < `count`. |
| `PYQ` | Adds `sources: { some: examYear ? { examYear } : { examYear: { not: null } } }` | Same bounded sampler (`fetchBoundedCandidates`). |
| `MISTAKE` | Collects recent wrong `questionId`s from **both** `PracticeAnswer` (`isCorrect: false`, `take: count*3`) and submitted `AttemptAnswer` (`isCorrect: false`, `take: count*3`), filters by `PUBLISHED_QUESTION_WHERE` & taxonomy | Fisher-Yates shuffle up to `count`. |
| `REVISION` | Collects due `UserTopicMastery` (`nextReviewDueAt <= now`, `take: 10`) + `UserQuestionBookmark` IDs (`take: count`) -> queries `PUBLISHED_QUESTION_WHERE` matching those topics/chapters/subjects/bookmarks | Falls back to lowest-mastery practiced `UserTopicMastery` rows, then standard bounded candidates. |
| `ADAPTIVE` | Reads user's recent `UserTopicMastery` scores (`avgMastery`, default `30`): `>=75` -> 65% `HARD` + 35% `MEDIUM`; `40..74.9` -> 55% `MEDIUM` + 25% `HARD` + 20% `EASY`; `<40` -> 65% `EASY` + 35% `MEDIUM` | Excludes solved items per difficulty tier via `fetchBoundedCandidates`; backfills across any difficulty if a tier runs short. |

### 4.3 Mock Test Auto-Assemble & Tournaments (`TestsService.assemble`, `TournamentsService`)
- `TestsService.assemble` (`tests.service.ts:155-239`) filters `status: 'APPROVED'`, `excludeIds`, `difficulty`, optional `publishEligible`, multi-level taxonomy (`Question` OR `classifications` where `status !== 'REJECTED'`), `sources.examYear`, `hasSolution` (`solutionEn|solutionHi|solutionImageUrl|solutionBlocks`), and `bilingualOnly` (`textHi` OR `QuestionTranslation(HI)` in `REVIEWED|APPROVED`). Takes up to `2000` rows + `seededShuffle`.
- Tournaments (`TournamentsService`, `tournaments.service.ts:296-302`) simply attach an existing `Test` (`testId`), inheriting whatever questions were frozen into `TestSection` / `TestQuestion` (`Attempt` freezes the entire paper JSON at start via `AttemptsService.freezePaper`, `attempts.service.ts:88-176` using `seededShuffle` when `shuffleQuestions` or `shuffleOptions` is enabled).

### 4.4 Duel Matchmaking Selection (`DuelsService.pickQuestions`, `57-122`)
- Selects `count` `MCQ_SINGLE` `APPROVED` questions in 4 waterfall tiers:
  1. `examWhere + publishEligible: true`
  2. `any exam + publishEligible: true`
  3. `examWhere` (any `APPROVED`, **ignoring `publishEligible`!**)
  4. `any APPROVED` (ignoring `publishEligible`)
- **Note:** Unlike `PROGRESS.json` `F-15` claims ("Upgraded duel question selection to enforce `publishEligible: true`, short/duel-compatible constraints"), `DuelsService.pickQuestions` does **NOT** filter out long/passage questions (`passageId: null` is NOT in `where`), does NOT filter out image questions, and **falls back** to `publishEligible: false` (`QB-003`), still calling `findMany({ select: { id: true }, take: 3000 })` + `.sort(() => Math.random() - 0.5)`.

### 4.5 Admin Bank Search (`QuestionsService.list`, `302-535`)
- Uses raw SQL Postgres GIN Full-Text Search (`to_tsvector('english', "textEn") @@ websearch_to_tsquery('english', q)` or exact `refId`/`id` match) capped at `5,000` IDs (`resolveSearchIds`, `302-317`), combined with keyset cursor (`cursor` ID) or offset pagination + taxonomy/classification/translation/source filters.

## 5. Data Flow & Control Flow

```mermaid
flowchart TD
  REQ["Selection Request\n(Practice / Test / Duel)"] --> TYPE{"Target Mode"}
  TYPE -- "Practice (9 modes)" --> PR["Enforce PUBLISHED_QUESTION_WHERE\n+ examScopeWhere + fetchBoundedCandidates\n(count + random skip <= 4000)"]
  TYPE -- "Test Assemble" --> TA["Filter APPROVED + optional publishEligible\n+ taxonomy/year/bilingual/solution\n(take 2000 + seededShuffle)"]
  TYPE -- "Duels (MCQ_SINGLE)" --> DU["Waterfall: exam+publishEligible -> global+publishEligible\n-> fallback exam APPROVED -> global APPROVED\n(take 3000 + Math.random)"]
```

## 6. Edge Cases & Known Limitations

1. **Test / Duel Gate Drift:** Neither `TestEditor.tsx:307-313` nor `TestsService.setStatus('PUBLISHED')` passes/enforces `publishEligible: true`, and `DuelsService.pickQuestions` drops `publishEligible` on fallback.
2. **Duel Passage / Image Blindness:** `DuelsService.pickQuestions` does NOT filter `passageId: null`, and `duels.gateway.ts:578-584` drops `passage` and `contentBlocks` when emitting `duel:question`. (In current DB `passageId` count is `0`, masking this today.)
3. **Bias in Random Sampling (`fetchBoundedCandidates` `1429-1435`):** Because `orderBy: [{ createdAt: 'desc' }, { id: 'asc' }]` + `maxSkip = 4000` caps random offset at the newest 4,000 rows, if >4,000 `publishEligible` questions exist under a single broad filter, rows beyond offset 4,000 will never be sampled by `PracticeService`!
4. **Mobile Discovery Absent:** `v1/practice/{browse,for-you,questions,library}` endpoints exist solely in backend API (`BACKEND_ONLY`).

## 7. Verification Status

- All 9 practice modes, bounded sampling, `MISTAKE`, `REVISION`, and `ADAPTIVE` selection verified in `apps/api/src/practice/practice.spec.ts` (mocked Prisma).
- Test assembly & Duel logic verified in `tests.service.ts` / `duels.service.ts` source inspection.

## 8. Related Documents

- [CONTENT-PUBLICATION.md](./CONTENT-PUBLICATION.md)
- [ANSWER-AND-GRADING-ENGINE.md](./ANSWER-AND-GRADING-ENGINE.md)
- [QUESTION-BANK-INTEGRATION-MATRIX.md](./QUESTION-BANK-INTEGRATION-MATRIX.md)
- [QUESTION-BANK-PERFORMANCE.md](./QUESTION-BANK-PERFORMANCE.md)
