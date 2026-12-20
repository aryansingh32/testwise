# Admin Page Audit — `BusinessIntelligence.tsx`

- **File:** [`apps/admin/src/pages/BusinessIntelligence.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/BusinessIntelligence.tsx) (773 lines; exports: `BusinessIntelligence`)
- **Route(s):** `/business`
- **Route Guard (`Layout.tsx`):** `analytics.read`
- **In-Page `can()` Checks:** *(none — relies on `Layout.tsx` + backend)*
- **Status:** Pass with unlabeled `<Select>` & h-skip
- **Score:** **72/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/business` | `1440×900` | OK | `1` | `1` | `1` | `1` / `1` | `576ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** 6 tabs (Revenue, Cohorts, Features, Funnels, LTV, Experiments/Pet Analytics), time-window `<Select>`, CSV/JSON summary export.
- **Queries / Mutations:** `6` `useQuery` · `0` `useMutation` · `6` `QueryNotice` · `2` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **2** advisory item(s) (`design-system-color`: 2)

## API Endpoints Called
- `/v1/admin/enterprise/analytics/features`
- `/v1/admin/enterprise/analytics/funnels`
- `/v1/admin/enterprise/analytics/ltv`
- `/v1/admin/enterprise/incidents/experiments`
- `/v1/admin/enterprise/monitoring/business`
- `/v1/admin/pet/analytics`

## Issues Identified
- **P1 (`ADM-005`):** Live audit flagged **1 unlabeled `<Select>`** (`BusinessIntelligence.tsx:248`, repeated at `L340,451` — bare `<Select value={timeWindow}>` with no `<Field>` or `aria-label`).
- **P2 (`ADM-011`):** Conditional `<PageHeader>` inside query resolution branch (`L241-243`).
- **P2 (`ADM-012`):** Live audit detected `headingSkips: 1`.
- **P3 (`ADM-023`):** `2` Impeccable color advisories.

## Required Fixes
- [ ] Add `aria-label="Time window"` to all `timeWindow` selects.
- [ ] Hoist `<PageHeader>` above loading checks and fix heading skip.
