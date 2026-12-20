# Admin Page Audit — `Store.tsx`

- **File:** [`apps/admin/src/pages/Store.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Store.tsx) (2,036 lines; exports: `StorePage`, `SeriesEditorPage`)
- **Route(s):** `/store`, `/store/series/new`, `/store/series/:id`
- **Route Guard (`Layout.tsx`):** `content.read` (`/store`), `store.write` (`/series/new`)
- **In-Page `can()` Checks:** `cms.write`, `config.read`, `finance.read`, `store.write`
- **Status:** Pass with unlabeled inputs & high sub-44px count
- **Score:** **68/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/store` | `1440×900` | OK | `1` | `0` | `0` | `5` / `5` | `432ms` | `0` / `0` |
| `/store/series/new` | `1440×900` | OK | `1` | `0` | `1` | `1` / `1` | `700ms` | `0` / `0` |
| `/store/series/cmxvhvzay09hhmzu862kf98hf` | `1440×900` | OK | `1` | `0` | `1` | `1` / `123` | `232ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** 5 tabs (Series, Collections, Discount Events, Merchandising, Coupons — no URL tab sync), full SeriesEditorPage (bilingual fields, cover image URL + file upload, pricing, test attachment, grant access, publish/archive).
- **Queries / Mutations:** `9` `useQuery` · `11` `useMutation` · `8` `QueryNotice` · `11` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** `L439`, `L783`
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **6** advisory item(s) (`design-system-font-size`: 6)

## API Endpoints Called
- `/v1/admin/cms/banners`
- `/v1/admin/cms/banners/${id}`
- `/v1/admin/config`
- `/v1/admin/store/collections`
- `/v1/admin/store/collections/${id}`
- `/v1/admin/store/collections/${initial.id}`
- `/v1/admin/store/coupons`
- `/v1/admin/store/coupons/${initial.id}`
- `/v1/admin/store/discount-events`
- `/v1/admin/store/discount-events/${ev.id}`
- `/v1/admin/store/discount-events/${id}`
- `/v1/admin/store/discount-events/${initial.id}`
- `/v1/admin/store/sections`
- `/v1/admin/store/series`
- `/v1/admin/store/series/${id}`
- `/v1/admin/store/series/${id}/grant`
- `/v1/admin/store/series/${id}/status`
- `/v1/admin/store/series/image`
- `/v1/admin/tests`

## Issues Identified
- **P1 (`ADM-005`):** Live audit flagged **1 unlabeled input** on both `/store/series/new` and `/store/series/:id` (`Store.tsx:1927-1945` nests `<Input placeholder="https://example.com/cover.jpg...">` inside `<div className="space-y-2">` inside `<Field>`).
- **P1 (`ADM-009`):** No `expectedVersion` optimistic concurrency on series/coupon/discount updates.
- **P1 (`ADM-010`):** `Store.tsx:439,783` use native `window.confirm()` for deleting collections and discount events.
- **P2 (`ADM-020`):** Live audit flagged **`123` sub-44px targets** on `/store/series/:id` and `5` tiny/sub-44px on `/store`.
- **P3 (`ADM-023`):** `6` Impeccable advisories.
- **P3 (`ADM-024`):** Monolithic `2,036`-line file.
- **P3 (`ADM-026`):** `example.com` placeholders at `Store.tsx:1284,1933`.

## Required Fixes
- [ ] Unwrap cover image `<Input>` from `<div className="space-y-2">` or supply explicit `id`/`htmlFor`/`aria-label`.
- [ ] Replace `window.confirm` calls with `<ConfirmDialog>` and add `?tab=` URL sync.
- [ ] Raise checkboxes/row buttons in `SeriesEditorPage` to `min-h-11` and replace `example.com` placeholders.
- [ ] Split tabs and `SeriesEditorPage` into separate files.
