# Admin Page Audit — `QuestionEnrichment.tsx`

- **File:** [`apps/admin/src/pages/QuestionEnrichment.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionEnrichment.tsx) (2,280 lines; exports: `QuestionEnrichmentPage`)
- **Route(s):** `/questions/enrichment`
- **Route Guard (`Layout.tsx`):** `content.read`
- **In-Page `can()` Checks:** `content.review`, `content.write`
- **Status:** Pass
- **Score:** **76/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/questions/enrichment` | `1440×900` | OK | `1` | `0` | `0` | `1` / `1` | `748ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** Batch AI operations (translate EN→HI, generate solutions, auto-classify, link relations), translation review queue with inline edit/approve/reject.
- **Queries / Mutations:** `0` `useQuery` · `8` `useMutation` · `0` `QueryNotice` · `11` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `3` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **0** advisory item(s)

## API Endpoints Called
- `/v1/admin/ai/classify-batch`
- `/v1/admin/ai/link-relations/:id`
- `/v1/admin/ai/solutions-batch`
- `/v1/admin/ai/translate-batch`
- `/v1/admin/ai/translations`
- `/v1/admin/ai/translations/:id`

## Issues Identified
- **P1 (`ADM-005`):** 3 `<Field><DraftNumberInput>` instances lose `<label htmlFor>` association (`ui.tsx:50-56`).
- **P2 (`ADM-022`):** `0` `QueryNotice` components across queue/list fetches.
- **P3 (`ADM-024`):** Monolithic `2,280`-line file.

## Required Fixes
- [ ] Add `DraftNumberInput` support in `ui.tsx` `Field`.
- [ ] Add `QueryNotice` for translation queue load errors and split batch runners from review inspector.
