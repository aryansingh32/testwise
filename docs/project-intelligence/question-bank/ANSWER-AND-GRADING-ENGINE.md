# Answer Keys, AnswerSpec & Multi-Mode Grading Engine

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty — uncommitted `evaluateAnswerSpec`, upgraded `scoring.ts`, `gradeQuestionAnswer` in `intelligence.service.ts`, and `normalizeAnswerSpec` in `import.service.ts`.

---

## 1. Scope & Investigation Methodology

Verifies answer-key normalization, option-label remapping on shuffle, grading precision across all 7 `AnswerSpec` variants + legacy columns, partial/all-or-nothing MCQ_MULTI policies, and negative marking across Mock Tests, Tournaments, Practice Modes, and Duels.

## 2. Source Files Inspected

- `packages/shared/src/content-blocks.ts` (122–277)
- `apps/api/src/attempts/scoring.ts` (1–206) & `scoring.spec.ts` (1–496)
- `apps/api/src/attempts/attempts.service.ts` (88–176, 517–570)
- `apps/api/src/practice/intelligence.service.ts` (80–234)
- `apps/api/src/practice/practice.service.ts` (157–166, 1607–1954)
- `apps/api/src/duels/duel-logic.ts` (1–105) & `duels/duels.service.ts` (92–121) & `duels/duels.gateway.ts` (652–712)
- `apps/api/src/questions/import.service.ts` (106–211)
- `apps/mobile/src/app/exam/[attemptId].tsx` (665–703) & `apps/mobile/src/app/duels/play.tsx` (183–187)

## 3. Actual Implementation Description

| Grading Path | Status Tag | Confidence | Capabilities |
| --- | --- | --- | --- |
| **Shared `evaluateAnswerSpec()` (`content-blocks.ts`)** | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` | Grades `SINGLE`, `MULTI`, `NUMERIC_EXACT`, `NUMERIC_TOLERANCE`, `NUMERIC_RANGE`, `NUMERIC_MULTI`, `NUMERIC_DISJOINT` |
| **Mock / Tournament Scorer (`scoring.ts`)** | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` | `remapAnswerSpec` + `remapSolutionDetails` on shuffle; `scoreQuestion` + `scorePaper` |
| **Practice Grader (`intelligence.service.ts`)** | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` | `gradeQuestionAnswer` with legacy fallback (`correctLabels`/`correctNumeric`/`numericTolerance`) |
| **Duel Grader (`duel-logic.ts`, `duels.gateway.ts`)** | `IMPLEMENTED_SOURCE_VERIFIED` (`MCQ_SINGLE` only) | `HIGH` | Speed-weighted 0–100 points + streak/accuracy (`MCQ_SINGLE` only) |
| **Mobile Numeric UI (`exam/[attemptId].tsx`)** | `PARTIALLY_IMPLEMENTED` | `HIGH` | Single float input only (`numericValue`); ignores `answerSpec.unit` and multi-value guidance |

## 4. Detailed Functionality

### 4.1 Core `evaluateAnswerSpec` Logic (`packages/shared/src/content-blocks.ts:221-276`)
- **`SINGLE` (`230-233`):** `chosen.length === 1 && chosen[0] === spec.correctLabel`. Unattempted returns `{ attempted: false, isCorrect: null, creditRatio: 0 }`.
- **`MULTI` (`235-248`):**
  - Exact set match (`!anyWrong && chosen.length === correct.size`) -> `{ attempted: true, isCorrect: true, creditRatio: 1 }`.
  - Any wrong option selected OR `multiSelectPolicy === 'ALL_OR_NOTHING'` -> `{ attempted: true, isCorrect: false, creditRatio: 0 }`.
  - Partial subset (`!anyWrong`, `multiSelectPolicy === 'PARTIAL'`) -> `{ attempted: true, isCorrect: false, creditRatio: round4(chosen.length / correct.size) }`.
- **Numeric Specs (`250-275`):** Uses epsilon `NUMERIC_EPS` for IEEE-754 safety (`NUMERIC_EXACT`: `|val - target| <= eps`; `NUMERIC_TOLERANCE`: `|val - target| <= tol + eps`; `NUMERIC_RANGE`: inclusive/exclusive `[min, max]`/`(min, max)`; `NUMERIC_MULTI`: `some(v => |val - v| <= tol + eps)`; `NUMERIC_DISJOINT`: `some(r => inRange(val, r))`).

### 4.2 Exam Freezing & Option-Shuffle Remapping (`attempts.service.ts:88-176`, `scoring.ts:70-123`)
- When `AttemptsService.freezePaper` freezes a test (`startPractice` / `startTournament`), if `test.shuffleOptions` is true:
  - Builds `oldToNew` map from original labels (`A..F`) to shuffled labels.
  - Remaps `correctLabels`, **`remapAnswerSpec(q.answerSpec, oldToNew)`** (`70-78`), and **`remapSolutionDetails(q.solutionDetails, oldToNew)`** (`81-88`) so `whyOthersIncorrect` option keys match shuffled labels!
- `scoreQuestion` (`scoring.ts:90-123`):
  - If `q.answerSpec` exists -> evaluates via `evaluateAnswerSpec`, awards `q.marks`, `round2(q.marks * ev.creditRatio)` on partial multi-select, or `-q.negativeMarks` (`0` if unattempted).
  - If `q.answerSpec` is null (`3,294` legacy DB rows) -> falls back to legacy `correctNumeric`/`numericTolerance` and `correctLabels`.
- Multi-select policy comes from frozen `paper.scoringPolicy` or `AppConfig` `'results.policy'.multiSelectScoring`.

### 4.3 Practice Grading (`intelligence.service.ts:110-186`, `practice.service.ts:157-166, 1607-1954`)
- `PracticeService.getMultiSelectPolicy` reads `AppConfig` `'results.policy'.multiSelectScoring` (`'ALL_OR_NOTHING'` default).
- In `PracticeService.submitAnswer`, **scoring rules depend on mode:**
  - In `EXAM` mode, uses question/negative marks; in `PRACTICE`/`LEARN`/`SPEED`/etc., awards `question.marks * creditRatio` (or `-negativeMarks` on wrong when configured) and records `PracticeAnswer` + `MistakeCategory`.

### 4.4 Real-Time Duels (`duels.service.ts:92-121`, `duel-logic.ts`, `duels.gateway.ts:652-712`)
- `DuelsService.pickQuestions` filters `type: 'MCQ_SINGLE'` only, shuffles options (`Math.random() - 0.5`), maps `correct` from `q.correctLabels[0] ?? spec.correctLabel ?? 'A'`.
- `duel-logic.ts` scores speed-weighted points on exact string match (`label === correct`); no `NUMERIC`, `MCQ_MULTI`, or partial credit in duels.

## 5. Data Flow & Control Flow

```mermaid
flowchart LR
  IN["Student Answer\n(selectedLabels[] / numericValue)"] --> SRC{"Mode"}
  SRC -- "Mock / Tournament" --> SCR["scoring.ts:scoreQuestion()\n(uses frozen Attempt.paper w/ remapped AnswerSpec)"]
  SRC -- "Practice Session" --> PRG["intelligence.ts:gradeQuestionAnswer()\n(uses AnswerSpec or builds fallbackSpec)"]
  SRC -- "Live Duel (MCQ_SINGLE)" --> DUL["duels.gateway.ts + duel-logic.ts\n(exact label match + response speed)"]
  SCR & PRG --> EV["packages/shared:evaluateAnswerSpec()\n(SINGLE, MULTI, 5 NUMERIC kinds)"]
```

## 6. Dependencies & Configuration

- `AppConfig['results.policy'].multiSelectScoring`: `'ALL_OR_NOTHING' | 'PARTIAL'` governs both Practice and Attempts (unless overridden by frozen `Attempt.paper`).
- Unit validation via `answerSpecSchema` (`content-blocks.ts:175-197`) enforces `max >= min` on all range/disjoint intervals.

## 7. Edge Cases & Known Limitations

1. **Practice vs Mock Partial Marking Policy Parity (`scoring.ts:99` vs `intelligence.service.ts`):** When `creditRatio > 0 && isCorrect === false` (partial `MCQ_MULTI` under `'PARTIAL'` policy), `scoreQuestion` treats `isCorrect` as `false` in summary wrong-count while awarding partial positive marks (`marks * creditRatio`)!
2. **Legacy `3,294` Baseline Questions:** All `3,294` pre-v5 rows have `answerSpec = NULL` in Postgres, relying continuously on fallback grading paths (`scoring.ts:105-123` and `intelligence.service.ts:147-185`).
3. **Exam Numeric Mobile Input (`apps/mobile/src/app/exam/[attemptId].tsx:665-677`):** `NUMERIC` accepts single decimal/negative numeric values (`v.replace(/[^0-9.\-]/g, '')`), ignoring `answerSpec.unit` hints and not informing students if `NUMERIC_RANGE`/`NUMERIC_MULTI`/`NUMERIC_DISJOINT` applies.

## 8. Verification Status

- `apps/api/src/attempts/scoring.spec.ts` (includes `remapAnswerSpec`, `remapSolutionDetails`, `NUMERIC_RANGE`, `NUMERIC_DISJOINT`, `PARTIAL` multi-select): passed.
- `apps/api/src/practice/practice.spec.ts` (`gradeQuestionAnswer` tests): passed.

## 9. Related Documents

- [QUESTION-FORMATS.md](./QUESTION-FORMATS.md)
- [QUESTION-SELECTION.md](./QUESTION-SELECTION.md)
- [LEGACY-COMPATIBILITY.md](./LEGACY-COMPATIBILITY.md)
