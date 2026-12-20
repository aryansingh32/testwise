# Admin Page Audit — `Cms.tsx`

- **File:** [`apps/admin/src/pages/Cms.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Cms.tsx) (1,484 lines; exports: `CmsPage`, `BannerList`, `BannerForm`)
- **Route(s):** `/cms`
- **Route Guard (`Layout.tsx`):** `tournament.read` *(writes: `cms.write`)*
- **In-Page `can()` Checks:** `cms.write`, `content.read`, `tournament.read`
- **Status:** Pass (40 sub-44px targets)
- **Score:** **74/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/cms` | `1440×900` | OK | `1` | `0` | `0` | `1` / `40` | `752ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** Home screen section builder (reorder/enable/edit defaults), Banners CRUD (image/video upload, schedule, tournament/series link pickers gated by `can()`).
- **Queries / Mutations:** `4` `useQuery` · `3` `useMutation` · `3` `QueryNotice` · `8` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `2` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **3** advisory item(s) (`design-system-color`: 2, `design-system-font-size`: 1)

## API Endpoints Called
- `/v1/admin/cms/banners`
- `/v1/admin/cms/banners/${f.id}`
- `/v1/admin/cms/banners/${id}`
- `/v1/admin/cms/banners/image`
- `/v1/admin/cms/banners/video`
- `/v1/admin/cms/sections`
- `/v1/admin/store/series`
- `/v1/admin/tournaments`

## Issues Identified
- **P1 (`ADM-005`):** `2` `<Field><DraftNumberInput>` occurrences lose `<label htmlFor>` association (`ui.tsx:50-56`).
- **P1 (`ADM-009`):** No `expectedVersion` on section/banner saves; route is gated on `tournament.read` instead of dedicated `cms.read`.
- **P2 (`ADM-020`):** Live audit flagged **`40` sub-44px targets**.
- **P3 (`ADM-023`):** `3` Impeccable advisories.
- **P3 (`ADM-026`):** `example.com` banner URL placeholder (`L1291`).

## Required Fixes
- [ ] Support `DraftNumberInput` in `ui.tsx` `Field` and bump reorder/row controls to `min-h-11`.
- [ ] Add optimistic concurrency for home screen layout saves and replace `example.com` placeholder.
