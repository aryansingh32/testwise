# Admin Page Audit — `Audit.tsx`

- **File:** [`apps/admin/src/pages/Audit.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Audit.tsx) (197 lines; exports: `AuditPage`)
- **Route(s):** `/audit`
- **Route Guard (`Layout.tsx`):** `audit.read`
- **In-Page `can()` Checks:** *(none — relies on `Layout.tsx` + backend)*
- **Status:** Pass
- **Score:** **88/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/audit` | `1440×900` | OK | `1` | `0` | `0` | `1` / `1` | `304ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** Copy client debug bundle button, Entity type dropdown (32 entities), SearchBar, paginated append-only audit table, JSON before/after/meta modal, live session browser diagnostics card.
- **Queries / Mutations:** `1` `useQuery` · `0` `useMutation` · `2` `QueryNotice` · `0` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **2** advisory item(s) (`design-system-font-size`: 2)

## API Endpoints Called
- `/v1/admin/audit`

## Issues Identified
- **P2 (`ADM-013`):** Bright white OS scrollbar on dark sidebar.
- **P3 (`ADM-023`):** `2` Impeccable advisories (`11px` JSON pre blocks).

## Required Fixes
- [ ] Add date-range / actor filter for high-volume production audit logs and themed scrollbars inside sidebar.
