# Admin Page Audit — `Proctoring.tsx`

- **File:** [`apps/admin/src/pages/Proctoring.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Proctoring.tsx) (653 lines; exports: `ProctoringPage`)
- **Route(s):** `/proctoring`
- **Route Guard (`Layout.tsx`):** `proctor.view`
- **In-Page `can()` Checks:** `proctor.act`
- **Status:** Pass
- **Score:** **84/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/proctoring` | `1440×900` | OK | `1` | `0` | `0` | `1` / `1` | `656ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** 4 KPI cards, LIVE badge, Rules & thresholds link, 3 tabs (Live monitor, Flags queue, Banned devices), exam/trust filters, Wall/Cards/Full screen toggles, lazy LiveProctorVideo modal, reinstate/review/lift ban actions.
- **Queries / Mutations:** `5` `useQuery` · `4` `useMutation` · `5` `QueryNotice` · `5` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **7** advisory item(s) (`design-system-font-size`: 7)

## API Endpoints Called
- `/v1/admin/proctor/attempts/${session.attemptId}/reinstate`
- `/v1/admin/proctor/banned-devices`
- `/v1/admin/proctor/banned-devices/${id}/lift`
- `/v1/admin/proctor/flags`
- `/v1/admin/proctor/flags/${f.id}/review`
- `/v1/admin/proctor/overview`
- `/v1/admin/proctor/sessions`
- `/v1/admin/proctor/sessions/${id}`
- `/v1/admin/proctor/sessions/${id}/analyse`
- `/v1/admin/proctor/sessions/${session.id}`

## Issues Identified
- **P3 (`ADM-023`):** `7` Impeccable advisories (+2 in `LiveProctorVideo.tsx`).

## Required Fixes
- [ ] Raise sub-11px badge/status font sizes per DESIGN.md ramp and test LiveKit video preview with an active session.
