# Admin Page Audit — `Questions.tsx`

- **File:** [`apps/admin/src/pages/Questions.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx) (2,418 lines; exports: `QuestionsPage`)
- **Route(s):** `/questions`
- **Route Guard (`Layout.tsx`):** `content.read`
- **In-Page `can()` Checks:** `content.review`, `content.write`
- **Status:** Pass with UI/data defects
- **Score:** **74/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/questions` | `1440×900` | OK | `1` | `0` | `0` | `1` / `26` | `744ms` | `0` / `0` |
| `/questions` | `1440×900` | OK | `1` | `0` | `0` | `1` / `26` | `348ms` | `0` / `0` |
| `/questions` | `320×740` | OK | `1` | `0` | `0` | `1` / `26` | `244ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** 6 secondary nav buttons + Generate AI modal + New Question CTA, 9-tile KPI summary strip, FTS search/filter bar (status, exam, subject, chapter, topic, year, paper, licence, verified, more filters), sortable ledger table, bulk selection bar (review/classify/licence modal), Preview/Edit buttons.
- **Queries / Mutations:** `1` `useQuery` · `5` `useMutation` · `0` `QueryNotice` · `7` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **0** advisory item(s)

## API Endpoints Called
- `/v1/admin/questions`
- `/v1/admin/questions/bulk-classify`
- `/v1/admin/questions/bulk-licence`
- `/v1/admin/questions/review`
- `/v1/admin/questions/summary`

## Issues Identified
- **P1 (`ADM-003`):** Live `Publish-Eligible: 0` vs `Approved: 1,706` contradicts `Dashboard.tsx:125`.
- **P2 (`ADM-017`):** `Questions.tsx:1837-1840` renders two visually identical stacked gray `UNVERIFIED` badges (`contentVerified` + `licenceStatus`). Header wraps 7 buttons awkwardly across 2 rows with `+ New Question` orphaned on row 2.
- **P2 (`ADM-020`):** Live audit recorded `26` sub-44px targets.
- **P3 (`ADM-024`):** Monolithic `2,418`-line file.

## Required Fixes
- [ ] Disambiguate `Content: Unverified` vs `Licence: Unverified` pills with distinct iconography/tones.
- [ ] Consolidate secondary header links so `+ New Question` remains anchored top-right.
- [ ] Increase hit target height (`min-h-11`) on table row links/checkboxes/pills.
- [ ] Extract filter panel, bulk-licence modal, and preview modal into modular sub-components.
