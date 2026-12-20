# Admin Page Audit — `QuestionEditor.tsx`

- **File:** [`apps/admin/src/pages/QuestionEditor.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/QuestionEditor.tsx) (5,458 lines; exports: `QuestionEditorPage`)
- **Route(s):** `/questions/new`, `/questions/:id`
- **Route Guard (`Layout.tsx`):** `content.write` (`/new`), `content.read` (`/:id`)
- **In-Page `can()` Checks:** `content.review`, `content.write`
- **Status:** Pass (both routes)
- **Score:** **76/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/questions/new` | `1440×900` | OK | `1` | `0` | `0` | `1` / `6` | `648ms` | `0` / `0` |
| `/questions/cmxvhvy7i08fjmzu81kvwbifv` | `1440×900` | OK | `1` | `0` | `0` | `1` / `6` | `480ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** Full bilingual question editor (EN/HI prompt, options, solutions, LaTeX math preview, passage linking, image upload, taxonomy mapping, AI enhancement trigger, marking scheme, licence/content verification, review status transitions, version/save actions).
- **Queries / Mutations:** `3` `useQuery` · `8` `useMutation` · `0` `QueryNotice` · `11` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **0** advisory item(s)

## API Endpoints Called
- `/v1/admin/ai/enhance-question`
- `/v1/admin/questions`
- `/v1/admin/questions/:id`
- `/v1/admin/questions/images`
- `/v1/admin/questions/passages`
- `/v1/admin/questions/review`

## Issues Identified
- **P1 (`ADM-009`):** No `expectedVersion` optimistic concurrency on question updates (last-write-wins risk between concurrent editors/reviewers).
- **P2 (`ADM-020`):** Live audit recorded `6` sub-44px targets on both `/questions/new` and `/questions/:id`.
- **P2 (`ADM-022`):** `0` `QueryNotice` components for load/retry failures across 3 queries.
- **P3 (`ADM-024`):** Largest page file in the monorepo (`5,458` lines).

## Required Fixes
- [ ] Add `expectedVersion` conflict detection on PUT/PATCH saves.
- [ ] Wrap initial load errors in `QueryNotice` with retry.
- [ ] Raise sub-44px toolbar/option buttons to `min-h-11`.
- [ ] Decompose editor sections (stem/options, passage, AI assistant, taxonomy, licence/review) into separate feature modules.
