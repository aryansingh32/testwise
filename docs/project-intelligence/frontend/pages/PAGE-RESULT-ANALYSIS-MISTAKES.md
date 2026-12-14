# Attempt Result, Performance Analysis & Mistakes Pages (`result/[attemptId]`, `analysis`, `mistakes`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Documents the three post-test learning review routes (`result/[attemptId].tsx`, `analysis.tsx`, `mistakes.tsx`) plus shared expandable `<ReviewItem />` (`src/components/ReviewItem.tsx`).

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/result/[attemptId].tsx` | 124 | 1–124 |
| `apps/mobile/src/app/analysis.tsx` | 112 | 1–112 |
| `apps/mobile/src/app/mistakes.tsx` | 37 | 1–37 |
| `apps/mobile/src/components/ReviewItem.tsx` | 81 | 1–81 |

---

## 2. Attempt Result Page (`result/[attemptId].tsx`)

### 2.1 Page Identity
- **Name:** `Result`
- **Route:** `/result/[attemptId]` (optional query params: `reason`, `auto`)
- **Source File:** `apps/mobile/src/app/result/[attemptId].tsx:1-124`
- **Parent Layout:** `SessionStack` (`_layout.tsx:176`, inside `STUDENT_ROUTES`)
- **Entry Points:** Auto/manual submission (`exam/[attemptId].tsx:100, 415`), `MyTests` history rows (`tests.tsx:147`), `TestCard` `"Solutions >"` (`TestCard.tsx:58`), `TournamentResults` `"View my solutions"` (`tournament/[slug]/results.tsx:69`).
- **Pet Integration:** `usePetPage({ route: `/result/${attemptId ?? ''}`, pageKey: 'result_detail', scrollKey: 'result-detail' })` (`result/[attemptId].tsx:22`); note anchors use prefix `results.*` (`results.title`, `results.notice`, `results.score`, `results.stats`, `results.sections`, `results.leaderboard`, `results.review`, `results.reviewItems`, `results.lockedKey`, `results.done`).

### 2.2 Visual Structure & Interactions
1. **Header (`result/[attemptId].tsx:30`):** Title `L(r.titleEn, r.titleHi) ?? ''` (`FE-006`: passes empty string fallback if localized title missing), fallback `/tests`, `<PetHelpButton />`. Loading/error uses `<DetailState title={t('result.title')} fallback="/tests" />`.
2. **Conditional Reason Notice Banner (`!!reason`, `results.notice`):** Amber info card rendering `reason` (e.g. `leftTooOften` or proctor termination message). *(Note: `auto` param passed by `exam/[attemptId].tsx:415` is never read — `FE-005`.)*
3. **Dark Navy Score Hero (`results.score`, `#0B1530`):** Amber ring displaying `score / maxScore`, percentage, `"Accuracy X% · Time Y"`, and XP pill when `r.xpEarned > 0`.
4. **3-Card Breakdown (`results.stats`):** `Correct` (green), `Wrong` (red), `Skipped` (gray).
5. **Conditional Section-Wise Breakdown (`r.sections.length > 1`, `results.sections`):** Per-section score, green bar, and `✓ / ✗ / –` counts.
6. **Conditional Tournament Leaderboard Button (`Boolean(r.tournamentSlug)`, `results.leaderboard`):** Dark `Button` `"See leaderboard"` -> `router.push('/tournament/' + r.tournamentSlug + '/results')`.
7. **Solutions Section (`results.review`):**
   - When `r.review` is populated: renders expandable `<ReviewItem q={q} n={i + 1} />` list (`ReviewItem.tsx:15-74`). Clicking toggles `open` accordion revealing optional `imageUrl`, color-coded options (`correct` green, picked `wrong` red), and blue `Solution` box (`formatMath`). **Gap (`FE-002`):** Ignores `contentBlocks`, `passage`, `solutionImageUrl`, `solutionBlocks`, and `misconceptionTags`.
   - When `r.review` is null (e.g. withheld while tournament live): renders lock card (`results.lockedKey`) showing `L(r.answerKeyMessageEn, r.answerKeyMessageHi)`.
8. **Done Button (`results.done`, `result/[attemptId].tsx:108-110`):** Secondary `Button` calling `router.replace('/tests')`.

---

## 3. Performance Analysis Page (`analysis.tsx`)

### 3.1 Page Identity
- **Name:** `Analysis`
- **Route:** `/analysis`
- **Source File:** `apps/mobile/src/app/analysis.tsx:1-112`
- **Data Fetch:** `GET /v1/me/analytics` (`queryKey: ['analytics']`)
- **Pet Integration:** `usePetPage({ route: '/analysis', pageKey: 'analysis', scrollKey: 'analysis' })` (`analysis.tsx:29`).

### 3.2 Visual Structure & Interactions
1. **Header:** `t('analysis.title')` (`"Performance"`), fallback `/profile`, `<PetHelpButton />`.
2. **Summary Metrics Row (`analysis.summary`):** 3 equal cards: `Tests taken`, `Avg. accuracy`, `Questions`.
3. **Mistakes Notebook Shortcut (`analysis.mistakesCta`, `analysis.tsx:51-62`):** Violet bookmark icon + `"Mistakes notebook"` + `"Revise questions you got wrong"` -> `router.push('/mistakes')`.
4. **Empty State vs Detailed Analytics (`analysis.tsx:64-98`):**
   - If `data.testsTaken === 0`: `<StateView icon="analytics-outline" title={t('analysis.empty')} />`.
   - Else:
     - **By Subject (`analysis.subjects`):** Progress bars color-coded green (`>= 75%`), amber (`>= 50%`), red (`< 50%`) with `correct/attempted` counts.
     - **Recent Scores Chart (`data.trend.length > 1`, `analysis.trend`):** Vertical amber bar chart scaled proportionally to 110px max height.

---

## 4. Mistakes Notebook Page (`mistakes.tsx`)

### 4.1 Page Identity
- **Name:** `Mistakes`
- **Route:** `/mistakes`
- **Source File:** `apps/mobile/src/app/mistakes.tsx:1-37`
- **Entry Points:** Home QuickAction `"Fix mistakes"` (`home.tsx:429`), Analysis CTA (`analysis.tsx:52`).
- **Data Fetch:** `GET /v1/me/mistakes` (`queryKey: ['mistakes']`).
- **Pet Integration:** `usePetPage({ route: '/mistakes', pageKey: 'mistakes', scrollKey: 'mistakes' })` (`mistakes.tsx:16`).

### 4.2 Visual Structure & Interactions
1. **Header:** `t('analysis.mistakes')`, fallback `/analysis`, `<PetHelpButton />`.
2. **State Switch:** `<Loading />`, `<ErrorState onRetry={refetch} />`, or `FlatList` (`mistakes.list`, `maxWidth: 760`) rendering expandable `<ReviewItem q={item} n={index + 1} />` items (read-only revision; no "mark mastered", filter, or re-drill Practice session action; empty state shows `"No mistakes to revise yet. Keep practising!"`).

- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)
