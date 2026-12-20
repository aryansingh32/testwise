# Admin Page Audit — `QuestionQueues.tsx`

- **File:** [`apps/admin/src/pages/QuestionQueues.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionQueues.tsx) (1,857 lines; exports: `QuestionQueuesPage`)
- **Route(s):** `/questions/queues`
- **Route Guard (`Layout.tsx`):** `content.read`
- **In-Page `can()` Checks:** `content.review`, `content.write`
- **Status:** Pass
- **Score:** **78/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/questions/queues` | `1440×900` | OK | `1` | `0` | `0` | `1` / `2` | `752ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** Tabbed moderation queues: Review queue (approve/reject/verify), Duplicate candidates (merge/resolve), Student error reports (resolve/dismiss), Passage management.
- **Queries / Mutations:** `0` `useQuery` · `5` `useMutation` · `0` `QueryNotice` · `11` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **0** advisory item(s)

## API Endpoints Called
- `/v1/admin/questions/duplicates`
- `/v1/admin/questions/duplicates/merge`
- `/v1/admin/questions/duplicates/resolve`
- `/v1/admin/questions/error-reports`
- `/v1/admin/questions/passages`
- `/v1/admin/questions/review`

## Issues Identified
- **P2 (`ADM-022`):** `0` `QueryNotice` components across 5 mutations/list fetches.
- **P3 (`ADM-024`):** Monolithic `1,857`-line file.

## Required Fixes
- [ ] Standardize failed queue queries on `QueryNotice` with retry.
- [ ] Split review, duplicates, and error-reports tabs into focused files.
