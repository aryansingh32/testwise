# My Tests Tab Page (`(tabs)/tests.tsx`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Documents `apps/mobile/src/app/(tabs)/tests.tsx` (185 lines), its 3 sub-tabs (`tournaments`, `series`, `history`), API data loading, empty/error states, and card interactions.

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/(tabs)/tests.tsx` | 185 | 1–185 |
| `apps/mobile/src/app/(tabs)/_layout.tsx` | 58 | 1–58 |
| `apps/mobile/src/components/SeriesCard.tsx` | 851 | 1–851 |
| `apps/mobile/src/lib/format.ts` | 76 | 36–43 |

---

## 2. Page Identity

- **Name:** `MyTests`
- **Route:** `/tests` (optionally `/tests?tab=tournaments|series|history`)
- **Source File:** `apps/mobile/src/app/(tabs)/tests.tsx:1-185`
- **Parent Layout:** `TabsLayout` (`(tabs)/_layout.tsx:53`, always visible tab `t('tabs.myTests')`)
- **Entry Points:** Bottom/rail tab `My Tests`; Home quick action tile `"My results"` (`home.tsx:430`); Home learning progress fallback button when Store flag is off (`home.tsx:534`); Exam Result screen Done button (`result/[attemptId].tsx:37, 94`).
- **Auth / Guard / Pet Integration:** Requires `user?.onboarded`. Calls `usePetPage({ route: '/tests', pageKey: 'tests', subTab: tab, scrollKey: 'tests' })` (`tests.tsx:68`) and `usePetScrollContainer('tests', 0)` (`tests.tsx:61`). Registers `tests.overview`, `tests.tabs`, `tests.tab.{tournaments|series|history}`, `tests.retry`, and `tests.list`.

---

## 3. Complete Visual Structure (Rendering Order)

1. **Top Header Container (`paddingHorizontal: 20, paddingTop: 16, gap: 12`, `tests.tsx:77-97`):**
   - `<PetAnchor id="tests.overview">`: Title `t('myTests.title')` (`variant="page"`, `accessibilityRole="header"`, `numberOfLines={1}`) + `<PetHelpButton label />` (`tests.tsx:78-85`).
   - `<PetAnchor id="tests.tabs">`: Segmented tab bar (`#F3F4F6`, `accessibilityRole="tablist"`) with 3 equal flex tabs (`minHeight: 48`, `tests.tsx:86-96`):
     - `'tournaments'` (`t('myTests.tournaments')`, `"Contests"`)
     - `'series'` (`t('myTests.series')`, `"Test series"`)
     - `'history'` (`t('myTests.history')`, `"Results"`)
2. **Body State Switch (`tests.tsx:98-168`):**
   - **Loading (`q.isLoading`):** `<Loading />` centered spinner.
   - **Error (`q.error`):** `<PetAnchor id="tests.retry"><ErrorState error={q.error} onRetry={q.refetch} /></PetAnchor>`.
   - **Loaded (`<PetAnchor id="tests.list" style={{ flex: 1 }}>`):** Renders one `FlatList` (`maxWidth: 800`, centered, pull-to-refresh `RefreshControl`) per active sub-tab:
     - **`tournaments` (`tests.tsx:106-120`):** Renders `<TournamentRow r={item} />` (`tests.tsx:26-53`) cards containing `46x46` colored trophy icon, title (`numberOfLines={1}`), `formatDateTime(r.startsAt, language)`, pill row (`tournament.live` red pill if `LIVE`, `myTests.status.${r.registrationStatus}` gray pill, `register.submitted` green pill if `r.attemptStatus && r.attemptStatus !== 'IN_PROGRESS'`), and right-side `#rank` + `score` or chevron. Empty state: `StateView` (`trophy-outline`, `t('myTests.noTournaments')`, `"Browse"` -> `/arena`).
     - **`series` (`tests.tsx:121-135`):** Renders standard `<SeriesCard s={item} />` list. Empty state: `StateView` (`library-outline`, `t('myTests.noSeries')`, `"Browse"` -> `/store`).
     - **`history` (`tests.tsx:136-166`):** Renders `<Card>` row with `52x52` amber score percentage circle (`Math.round((score/maxScore)*100)%`), attempt title (`L(titleEn, titleHi)`), dot-joined metadata (`score/maxScore`, `accuracy%`, `submittedAt`), and chevron. Empty state: `StateView` (`time-outline`, `t('myTests.noHistory')`, **no CTA**).

---

## 4. Interaction Tracing & Data Flow

| Control | Line | Query / Handler | Navigation / Effect |
| :--- | :--- | :--- | :--- |
| Segment Tabs (`tournaments`, `series`, `history`) | `88-93` | `setTab(x)` (also synced from `params.tab` via `resolveTestsTab` in `useEffect` at `63-66`) | Activates lazy `useQuery`: `['my-tournaments']` (`GET /v1/me/tournaments`), `['my-series']` (`GET /v1/me/series`), or `['my-history']` (`GET /v1/me/attempts`) |
| Pull-to-refresh | `115, 130, 145` | `refetch()` on active query | Refreshes active list |
| Retry Button (ErrorState) | `102` | `q.refetch()` | Retries active sub-tab query |
| Tournament Row | `32` | `router.push` | `/tournament/${r.slug}` |
| Series Card | `131` (`SeriesCard.tsx:170`) | `router.push` | `/series/${s.slug}` (note: `onToggleBookmark` omitted here, so bookmark icon is hidden in My Tests) |
| History Attempt Row | `147` | `router.push` | `/result/${item.id}` |
| Empty Contests CTA (`myTests.browse`) | `118` | `router.push` | `/arena` |
| Empty Series CTA (`myTests.browse`) | `133` | `router.push` | `/store` |

---

## 5. Variants & Edge Cases

- **Deep-linked Sub-Tab:** Opening `/tests?tab=series` or `/tests?tab=history` switches the mounted tab automatically via `useEffect` (`tests.tsx:63-66`). Invalid `tab` values fall back to `'tournaments'`.
- **Store Feature Flag Disabled Edge Case:** If `config?.['features.flags']?.store === false`, tapping `Browse` inside the empty `series` tab still pushes `/store` (`tests.tsx:133`), even though the Store tab icon is hidden in `_layout.tsx:54` (`store.tsx` itself stays accessible directly).
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)
