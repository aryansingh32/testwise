# Learning System Overview

- **Title:** Testwise Learning, Practice, Assessment, Mastery & Gamification Architecture
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (Assessment/Scoring/Attempt/Engagement/Practice/AI unit tests `IMPLEMENTED_AND_TEST_VERIFIED` via 13 Jest suites / 92 tests; Mobile exposes Test Series + Attempts + Tournaments + Duels + Coin Rewards; v5 Practice Center, Syllabus Tree, and Student AI Tutor/Hints are `BACKEND_ONLY`; Roadmaps and Achievements are `NOT_IMPLEMENTED`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document establishes the authoritative system map of Testwise's learning architecture across `apps/api`, `apps/mobile`, `packages/shared`, and PostgreSQL (`schema.prisma`), distinguishing between capabilities shipped end-to-end vs newly implemented v5 backend subsystems not yet wired to mobile screens (`LRN-001`–`LRN-009`).

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/api/src/practice/practice.module.ts` | 12 | 1–12 |
| `apps/api/src/practice/practice.controller.ts` | 204 | 1–204 |
| `apps/api/src/practice/practice.service.ts` | 2203 | 1–2203 |
| `apps/api/src/practice/intelligence.service.ts` | 1192 | 1–1192 |
| `apps/api/src/attempts/attempts.service.ts` | 807 | 1–807 |
| `apps/api/src/attempts/scoring.ts` | 206 | 1–206 |
| `apps/api/src/tests/tests.service.ts` | 239 | 1–239 |
| `apps/api/src/results/results.service.ts` | 396 | 1–396 |
| `apps/api/src/engagement/engagement.services.ts` | 95 | 1–95 |
| `apps/api/src/engagement/game-coins.service.ts` | 116 | 1–116 |
| `apps/api/src/store/store.service.ts` | 1721 | 1–300, 1160–1460 |
| `apps/api/src/catalog/catalog.controller.ts` | 858 | 1–300 |
| `apps/api/src/cms/cms.controller.ts` | 304 | 1–225 |
| `apps/api/src/ai/ai.controller.ts` | 447 | 1–447 |
| `apps/api/src/ai/ai.service.ts` | 588 | 1–588 |
| `apps/api/src/ai/ai-enrichment.service.ts` | 1642 | 1–300, 513–612, 902–1001, 1092–1291, 1332–1431, 1489–1642 |
| `apps/api/src/duels/duels.service.ts` | 405 | 1–405 |
| `apps/api/prisma/schema.prisma` | 3217 | 310–470, 725–780, 840–965, 1190–1430, 1705–1790 |
| `packages/shared/src/config.ts` | 691 | 1–691 |
| `packages/shared/src/content-blocks.ts` | 782 | 215–360 |
| `packages/shared/src/paid-duels.ts` | 90 | 75–90 |

---

## 2. Two Coexisting Learning Subsystems

Testwise currently contains **two separate learning pipelines** inside `apps/api`:

1. **Production Mobile-Connected Assessment Pipeline (`Test` -> `TestSeries` / `Tournament` -> `Attempt` -> `AttemptAnswer`):**
   - Powers all student-facing testing on `apps/mobile` (`store.tsx`, `series/[slug].tsx`, `tests.tsx`, `exam/check.tsx`, `exam/[attemptId].tsx`, `result/[attemptId].tsx`, `analysis.tsx`, `mistakes.tsx`, `arena.tsx`).
   - Supports timed/proctored mock exams, sectional tests, PYQs, free previews, coin-purchased series, live tournaments, rankings, certificates, XP awards, daily missions, and daily coin check-ins.
2. **v5 Interactive Question Center & Intelligence Pipeline (`/v1/practice/*` -> `PracticeSession` -> `PracticeAnswer` -> `UserTopicMastery`):**
   - Built in the uncommitted working-tree overhaul across `PracticeModule`, `AiEnrichmentService`, `ExamSyllabusNode`, `QuestionRelation`, and `QuestionErrorReport`.
   - Implements 9 practice modes, SM-2 spaced repetition, mistake heuristics, empirical difficulty calibration, examiner readiness scoring, bookmark notes, and related-question recommendations.
   - **Status (`LRN-001`):** `BACKEND_ONLY` (`apps/mobile` makes zero calls to `/v1/practice/*`).

---

## 3. Master Architecture Diagram

```mermaid
flowchart TB
    subgraph Mobile["apps/mobile (Student Client)"]
        Home["(tabs)/home.tsx"]
        Store["(tabs)/store.tsx + series/[slug].tsx"]
        Arena["(tabs)/arena.tsx + duels/* + tournament/*"]
        Exam["exam/check.tsx + exam/[attemptId].tsx"]
        Results["result/[attemptId].tsx + analysis.tsx + mistakes.tsx"]
        NoPractice["MISSING: No /practice or /roadmap UI (LRN-001, LRN-003)"]
    end

    subgraph ApiProd["apps/api Active Pipelines"]
        HomeCtrl["HomeController + MissionsService + GameCoinsService"]
        StoreSvc["StoreService (TestSeries, Enrollments, Coupons, Events)"]
        AttemptSvc["AttemptsService + scoring.ts (Attempt, AttemptAnswer)"]
        ResultSvc["ResultsService (ResultVersion, ResultEntry, /verify)"]
        DuelSvc["DuelsService (Elo, Tiers, Matchmaking)"]
        AuthSvc["AuthService (touchStreak, onboard)"]
    end

    subgraph ApiV5["apps/api v5 Learning & AI Pipelines (Unwired to Mobile)"]
        PracticeSvc["PracticeController -> PracticeService (9 Modes)"]
        IntelSvc["IntelligenceService (7 Engines, SM-2 Mastery)"]
        CatCtrl["CatalogController /syllabus (ExamSyllabusNode)"]
        StudentAi["StudentAiController (explain, hint, page-guide)"]
    end

    Home --> HomeCtrl
    Store --> StoreSvc
    Exam --> AttemptSvc
    Results --> AttemptSvc
    Results --> ResultSvc
    Arena --> DuelSvc
    HomeCtrl -->|"Reads Attempt only (LRN-005)"| AttemptSvc
    NoPractice -.->|"Unconnected (LRN-001, LRN-004)"| PracticeSvc
    NoPractice -.->|"Unconnected (LRN-003)"| CatCtrl
    NoPractice -.->|"Unconnected (LRN-004)"| StudentAi
```

---

## 4. Capability Inventory & Verification Status Matrix

| Capability | Backend Status | Mobile Status | Test Coverage | Ref |
|---|---|---|---|---|
| 9-Mode Practice Center (`LEARN..CUSTOM`) | `IMPLEMENTED_AND_TEST_VERIFIED` | `NOT_IMPLEMENTED` (`LRN-001`) | `practice.spec.ts` passes | [PRACTICE-ENGINE.md](./PRACTICE-ENGINE.md) |
| 7 Intelligence Engines (SM-2, Mistakes, Readiness, Adaptive, Related, Empirical, AnswerSpec) | `IMPLEMENTED_AND_TEST_VERIFIED` | `NOT_IMPLEMENTED` (`LRN-001`) | `practice.spec.ts` passes | [PRACTICE-ENGINE.md](./PRACTICE-ENGINE.md) |
| Learning Roadmaps (Steps / User Progress) | `NOT_IMPLEMENTED` (`LRN-003`) | `NOT_IMPLEMENTED` | None | [ROADMAP-ENGINE.md](./ROADMAP-ENGINE.md) |
| Official Syllabus Tree (`/v1/catalog/exams/:slug/syllabus`) | `IMPLEMENTED_SOURCE_VERIFIED` | `NOT_IMPLEMENTED` (`LRN-003`) | Catalog admin/DB | [ROADMAP-ENGINE.md](./ROADMAP-ENGINE.md) |
| Test Series Store, Coupons & Events | `IMPLEMENTED_SOURCE_VERIFIED` | `IMPLEMENTED_SOURCE_VERIFIED` | `commerce-concurrency.spec.ts` (outside batch) | [TEST-SERIES.md](./TEST-SERIES.md) |
| Mock & Tournament Exam Engine | `IMPLEMENTED_AND_TEST_VERIFIED` | `IMPLEMENTED_SOURCE_VERIFIED` | `scoring`, `begin`, `policy-snapshot`, `answer-consistency` pass | [MOCK-EXAMINATIONS.md](./MOCK-EXAMINATIONS.md) |
| Attempt Lifecycle (Begin, Autosave, Events, Auto-Submit) | `IMPLEMENTED_AND_TEST_VERIFIED` | `IMPLEMENTED_SOURCE_VERIFIED` | `attempts/*.spec.ts` pass | [ATTEMPT-LIFECYCLE.md](./ATTEMPT-LIFECYCLE.md) |
| Topic Mastery & Spaced Repetition | `IMPLEMENTED_AND_TEST_VERIFIED` | `NOT_IMPLEMENTED` (`LRN-001`) | `practice.spec.ts` passes | [MASTERY-AND-PROGRESS.md](./MASTERY-AND-PROGRESS.md) |
| Mistake Classification vs Mock Mistakes Notebook | Mock: `IMPLEMENTED_SOURCE_VERIFIED`; Practice: `BACKEND_ONLY` | Mock `/mistakes`: `IMPLEMENTED_SOURCE_VERIFIED` | `practice.spec.ts` passes | [REVISION-AND-MISTAKES.md](./REVISION-AND-MISTAKES.md) |
| Analytics (`/v1/me/analytics` vs `examIntelligence`) | Mock: `IMPLEMENTED_SOURCE_VERIFIED`; ExamIntel: `BACKEND_ONLY` | `/analysis`: `IMPLEMENTED_SOURCE_VERIFIED` | `practice.spec.ts` passes | [LEARNING-ANALYTICS.md](./LEARNING-ANALYTICS.md) |
| XP, Levels, Streaks, Missions & 7-Day Coin Check-In | `IMPLEMENTED_AND_TEST_VERIFIED` | `IMPLEMENTED_SOURCE_VERIFIED` | `dates`, `rewards`, `reward-consistency` pass | [XP-STREAKS-AND-ACHIEVEMENTS.md](./XP-STREAKS-AND-ACHIEVEMENTS.md) |
| Standalone Achievements / Badges System | `NOT_IMPLEMENTED` (`LRN-006`) | `NOT_IMPLEMENTED` (Pet cue only) | None | [XP-STREAKS-AND-ACHIEVEMENTS.md](./XP-STREAKS-AND-ACHIEVEMENTS.md) |
| Student AI (`explain`, `hint`, `page-guide`) | `IMPLEMENTED_AND_TEST_VERIFIED` | `NOT_IMPLEMENTED` (`LRN-004`) | `ai.controller.spec.ts`, `ai.service.spec.ts` pass | [EDUCATIONAL-AI.md](./EDUCATIONAL-AI.md) |
| Admin AI Generation & Enrichment Pipeline | `IMPLEMENTED_SOURCE_VERIFIED` | N/A (Admin SPA) | `ai.service.spec.ts` passes | [EDUCATIONAL-AI.md](./EDUCATIONAL-AI.md) |

---

## 5. Known Architectural Disconnections

- **`LRN-001` (`BACKEND_ONLY` Practice Center):** Whole `PracticeModule` exists with rich features unmounted in mobile.
- **`LRN-002` (`BROKEN` Pet Links):** `PetService` generates `/practice?...` recommendations that hit `+not-found.tsx`.
- **`LRN-003` (`NOT_IMPLEMENTED` Roadmaps):** Zero `Roadmap` models/APIs; `ExamSyllabusNode` is unwired in mobile.
- **`LRN-004` (`BACKEND_ONLY` Student AI + Auth Gap):** Student AI endpoints are unused by mobile, and `StudentAiController.assertQuestionAccess()` only checks `Attempt`/`TestQuestion`, blocking standalone `PracticeSession` questions.
- **`LRN-005` (Dual Silos):** Mock `AttemptsService` never updates `UserTopicMastery`, empirical question stats, or `streakDays`; `HomeController`, `MissionsService`, `AttemptsService.analytics()`, and `AttemptsService.mistakes()` ignore `PracticeSession`/`PracticeAnswer`.

---

## 6. Related Documents

- [PRACTICE-ENGINE.md](./PRACTICE-ENGINE.md)
- [ROADMAP-ENGINE.md](./ROADMAP-ENGINE.md)
- [TEST-SERIES.md](./TEST-SERIES.md)
- [MOCK-EXAMINATIONS.md](./MOCK-EXAMINATIONS.md)
- [ATTEMPT-LIFECYCLE.md](./ATTEMPT-LIFECYCLE.md)
- [MODULES-PRACTICE-ATTEMPTS-TESTS-RESULTS.md](../backend/modules/MODULES-PRACTICE-ATTEMPTS-TESTS-RESULTS.md)
