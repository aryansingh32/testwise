# Admin Page Audit — `QuestionAnalytics.tsx`

- **File:** [`apps/admin/src/pages/QuestionAnalytics.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionAnalytics.tsx) (710 lines; exports: `QuestionAnalyticsPage`)
- **Route(s):** `/questions/analytics`
- **Route Guard (`Layout.tsx`):** `content.read`
- **In-Page `can()` Checks:** *(none — relies on `Layout.tsx` + backend)*
- **Status:** Pass
- **Score:** **84/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/questions/analytics` | `1440×900` | OK | `1` | `0` | `0` | `1` / `1` | `536ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** Exam/subject/difficulty/coverage breakdown filters, quality KPIs, discrimination/accuracy tables.
- **Queries / Mutations:** `0` `useQuery` · `0` `useMutation` · `0` `QueryNotice` · `2` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `2` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **0** advisory item(s)

## API Endpoints Called
- `/v1/admin/questions/analytics`
- `/v1/admin/questions/summary`
- `/v1/admin/taxonomy/tree`

## Issues Identified
- **P1 (`ADM-005`):** 2 `<Field><DraftNumberInput>` instances lose `<label htmlFor>` association (`ui.tsx:50-56`).
- **P2 (`ADM-022`):** Uses custom `ErrorBox` (`0` `QueryNotice`).

## Required Fixes
- [ ] Add `DraftNumberInput` support in `ui.tsx` `Field` and switch query states to `QueryNotice`.
