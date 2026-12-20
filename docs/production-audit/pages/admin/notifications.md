# Admin Page Audit — `Notifications.tsx`

- **File:** [`apps/admin/src/pages/Notifications.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Notifications.tsx) (355 lines; exports: `NotificationsPage`)
- **Route(s):** `/notifications`, `/announcements` *(route alias)*
- **Route Guard (`Layout.tsx`):** `support.read`
- **In-Page `can()` Checks:** `content.read`, `notify.send`, `tournament.read`
- **Status:** Pass with unlabeled input (both aliases)
- **Score:** **72/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/notifications` | `1440×900` | OK | `1` | `0` | `1` | `1` / `1` | `572ms` | `0` / `0` |
| `/announcements` | `1440×900` | OK | `1` | `0` | `1` | `1` / `1` | `532ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** Compose campaign form (audience: USERS/TOURNAMENT/EXAM/SEGMENT/ALL, CSV upload, category, EN/HI title/body, push/inbox toggles, schedule, preview, send), Campaigns list + cancel, Templates CRUD/reset, Delivery log, Provider status.
- **Queries / Mutations:** `5` `useQuery` · `6` `useMutation` · `5` `QueryNotice` · `6` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** `L160`
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **4** advisory item(s) (`design-system-font-size`: 4)

## API Endpoints Called
- `/v1/admin/notifications/campaigns`
- `/v1/admin/notifications/campaigns/${id}/cancel`
- `/v1/admin/notifications/campaigns/preview`
- `/v1/admin/notifications/deliveries`
- `/v1/admin/notifications/status`
- `/v1/admin/notifications/templates`
- `/v1/admin/notifications/templates/${key}`
- `/v1/admin/notifications/templates/${t.key}`
- `/v1/admin/notifications/test`
- `/v1/admin/tournaments`

## Issues Identified
- **P1 (`ADM-005`):** Live audit flagged **1 unlabeled textarea** on both `/notifications` and `/announcements` (`Notifications.tsx:103-109` places `<Textarea>` + `<label>Upload CSV</label>` inside the same `<Field>`, defeating single-control `htmlFor`).
- **P1 (`ADM-010`):** `Notifications.tsx:160` uses native `window.confirm()` before blasting push/inbox campaigns to thousands of students.
- **P3 (`ADM-023`):** `4` Impeccable advisories.
- **P3 (`ADM-026`):** `riya@example.com` / `kabir@example.com` placeholder examples (`L104`).
- **Note:** `/announcements` renders identical UI to `/notifications` without defaulting to announcement category/tab.

## Required Fixes
- [ ] Move `Upload CSV` button outside `<Field>` so `<Textarea>` receives `<label htmlFor>`.
- [ ] Replace campaign blast `window.confirm` with `<ConfirmDialog>` showing audience preview count and test-send link.
- [ ] Differentiate `/announcements` initial view (e.g. default category/tab) or redirect cleanly if redundant.
