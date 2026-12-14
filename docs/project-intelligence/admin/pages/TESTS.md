# Admin Page: Tests (`TestsPage`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present)
- **Route(s):** `/tests` ([`apps/admin/src/main.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/main.tsx))
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

## Scope & Investigation Methodology

Line-by-line inspection of the frontend list page [`TestsPage`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Tests.tsx#L19-L74), the backend controller [`AdminTestsController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/admin-ops.controller.ts#L44-L96), and [`TestsService.list`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tests/tests.service.ts#L40-L52).

## Source Files Inspected

| File | Total Lines | Inspected Ranges | Symbols Covered |
| --- | --- | --- | --- |
| [`apps/admin/src/pages/Tests.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Tests.tsx) | 74 | 1-74 | `TestRow`, `TestsPage` |
| [`apps/api/src/admin/admin-ops.controller.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/admin-ops.controller.ts) | 500 | 1-160 | `AdminTestsController` |
| [`apps/api/src/tests/tests.service.ts`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tests/tests.service.ts) | 239 | 1-239 | `TestsService.list` |

## Actual Implementation & Detailed Functionality

### Access Control
- **Frontend Nav & Route Guard:** Requires `content.read` (`Permission.CONTENT_READ`).
- **Action Gating:** The `New test` button (`Link` to `/tests/new`) renders only when `can('content.write')` returns true ([`Tests.tsx:33-37`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Tests.tsx#L33-L37)).
- **Backend Endpoint:** `GET /v1/admin/tests` guarded by `AdminAuthGuard` and `@RequirePermission(Permission.CONTENT_READ)` ([`admin-ops.controller.ts:45-53`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/admin-ops.controller.ts#L45-L53)).

### UI Controls & State
All filter state is local component state (not persisted in URL query parameters):
1. **Header Action** ([`Tests.tsx:33-37`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Tests.tsx#L33-L37)): `+ New test` navigates to `/tests/new`.
2. **SearchBar** ([`Tests.tsx:41`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Tests.tsx#L41)): Submits `q` to filter by `titleEn` (case-insensitive substring match).
3. **Status Select** ([`Tests.tsx:42-45`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Tests.tsx#L42-L45)): `""` (All statuses), `DRAFT`, `PUBLISHED`, `ARCHIVED`.
4. **Kind Select** ([`Tests.tsx:46-49`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Tests.tsx#L46-L49)): `""` (All kinds), `MOCK`, `SECTIONAL`, `PRACTICE`, `PREVIOUS_YEAR`, `TOURNAMENT`.

### Data Display
- Table columns ([`Tests.tsx:56-70`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Tests.tsx#L56-L70)):
  - **Test**: `titleEn` linked to `/tests/${t.id}` + subtitle `${t.exam?.nameEn ?? 'Any exam'} · ${t.durationMinutes} min`
  - **Kind**: `t.kind.replace('_', ' ')`
  - **Status**: `Badge` mapped via `statusTone(t.status === 'PUBLISHED' ? 'APPROVED' : t.status === 'ARCHIVED' ? 'RETIRED' : 'DRAFT')`
  - **Questions**: `_count.questions`
  - **Attempts**: `_count.attempts`
  - **Updated**: `fmtDate(t.updatedAt)`

## Data Flow & Control Flow

```mermaid
flowchart LR
  UI["TestsPage (q, status, kind)"] -->|"GET /v1/admin/tests?status&kind&q"| CTRL["AdminTestsController.list"]
  CTRL -->|"@RequirePermission('content.read')"| SVC["TestsService.list (take: 300, orderBy updatedAt desc)"]
  SVC --> DB[("Prisma Test + exam + _count")]
```

## Dependencies, Configuration, Edge Cases & Failure Handling
- **Query Cap:** `TestsService.list` returns at most `300` rows (`take: 300`, [`tests.service.ts:49`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tests/tests.service.ts#L49)) with no pagination UI on `/tests`.
- **Loading / Error / Empty States:** Handled via `QueryNotice` (`error` + `Retry` button + `isLoading`) and `Empty` component ([`Tests.tsx:51-55`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Tests.tsx#L51-L55)).
- **User-Facing Behavior:** Clicking a test row link navigates to `TestEditorPage` (`/tests/:id`); tests with `status === 'PUBLISHED'` can be attached to Test Series (`/store/series/:id`) or Tournaments (`/tournaments/:id`).

## Verification Status & Known Limitations
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`).
- **Known Limitation:** Server query caps at `take: 300` without pagination (`TestsService.list:49`), so older tests drop off the list if more than 300 tests exist without filtering.

## Related Documents
- [`pages/TEST-EDITOR.md`](./TEST-EDITOR.md)
- [`CONTENT-MANAGEMENT.md`](../CONTENT-MANAGEMENT.md)
- [`COMPETITION-MANAGEMENT.md`](../COMPETITION-MANAGEMENT.md)
