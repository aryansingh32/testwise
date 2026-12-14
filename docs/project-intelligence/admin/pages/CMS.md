# Page Doc: Home Screen CMS (`Cms.tsx`)

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree

---

## 1. Scope & Investigation Methodology

Full line-by-line review of `apps/admin/src/pages/Cms.tsx`, `AdminCmsController` + `HomeController` in `apps/api/src/cms/cms.controller.ts`, plus banner cross-reuse in `Store.tsx`.

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/admin/src/pages/Cms.tsx` | 405 | 1-405 |
| `apps/api/src/cms/cms.controller.ts` | 304 | 1-304 |
| `apps/admin/src/components/Layout.tsx` | 354 | 106, 156 |

---

## 3. Actual Implementation & Controls

**Status**: `IMPLEMENTED_SOURCE_VERIFIED` · **Confidence**: `HIGH`

- **Route & Guards**: `/cms` ("Home screen"), UI route & nav gated by `tournament.read`; write mutations gated by `can('cms.write')` (`SUPER_ADMIN`, `OPERATIONS`). Backend `AdminCmsController` (`cms.controller.ts:224-304`) enforces `TOURNAMENT_READ` on `GET` and `CMS_WRITE` on uploads/POST/PUT/DELETE.
- **Exported Reusable Components**: `Cms.tsx` exports `CmsPage`, plus `BannerList` (`:155-202`) and `BannerForm` (`:204-405`), which are imported and reused by `StorePage` (`Store.tsx:37`).
- **Banner Management (`Cms.tsx:74-120,155-405`)**:
  - Fetches `GET /v1/admin/cms/banners` ordered by `sortOrder ASC` and splits cards into 3 sections:
    1. **Carousel & Hero banners**: `HOME_CAROUSEL` (`#F59E0B`) and `HERO_CAROUSEL` (`#1E3A8A`).
    2. **Practice Store banners**: `STORE_CAROUSEL` (`#0F172A`) — note these are also edited on `/cms` as well as `/store`!
    3. **Special event ads**: `EVENT_AD` (`#24355A`, inactive by default).
  - **Form Controls (`BannerForm`, `:204-405`)**:
    - Bilingual fields (`tagEn/Hi`, `titleEn/Hi`, `subtitleEn/Hi`, `ctaEn/Hi`).
    - Placement selector (`HOME_CAROUSEL | HERO_CAROUSEL | STORE_CAROUSEL | EVENT_AD`).
    - Link target selector (`NONE | TOURNAMENT | SERIES | EXAM | URL`) dynamically fetching `/v1/admin/tournaments`, `/v1/admin/store/series`, and `useTaxonomy()` based on user read permissions (`:245-247`).
    - Media uploads: Image (`5 MiB`, `POST /v1/admin/cms/banners/image` → `storage.saveImage(..., 'banners')`) or manual URL; Video (`50 MiB` MP4/WebM, `POST /v1/admin/cms/banners/video` → `storage.saveVideo(..., 'banners/videos')`).
    - Interactive Overlay (`COUNTDOWN` targetDate/label, `CTA` bilingual label+badge, `PROGRESS` current/target/label).
    - Schedule window (`startsAt`, `endsAt` converted via local datetime helpers), hex color picker, `sortOrder`, `active` toggle.
- **Section Order Manager (`Cms.tsx:44-73,123-148`)**:
  - Fetches `GET /v1/admin/cms/sections` (`HomeSection` rows: `LIVE_TOURNAMENTS`, `CONTINUE_LEARNING`, `DAILY_MISSIONS`, `POPULAR_EXAMS`, `LEADERBOARD`).
  - Allows arrow reordering (`Up`/`Down`), editing `titleEn` / `titleHi`, and toggling `enabled`. Saves atomically via `PUT /v1/admin/cms/sections`.

---

## 4. Server Validation & Edge Cases

- **`EVENT_AD` Constraints (`cms.controller.ts:43-56`)**: Enforces `endsAt > startsAt`, mandates both `startsAt` and `endsAt` when `active === true`, disallows `SERIES` / `EXAM` links on event ads (`NONE | TOURNAMENT | URL` only), and rejects non-HTTPS URLs or URLs containing embedded username/password credentials.
- **Permission Edge Case on Banner Linking (`Cms.tsx:245-247`)**: `BannerForm` checks `can('content.read')` before querying `store/series` and `taxonomy`. Because `OPERATIONS` has both `cms.write` and `content.read` (`permissions.ts:48-69`), all dropdowns populate; if a future role had `cms.write` without `content.read`, `SERIES`/`EXAM` selectors would remain empty.
- **Home Propagation Delay**: `HomeController` caches banners and sections for 8 seconds (`TtlCache(8_000, 200)`, `cms.controller.ts:74`). Note also `features.flags` in `Settings.tsx` can still override and hide `LIVE_TOURNAMENTS`, `DAILY_MISSIONS`, and `LEADERBOARD` even when enabled in CMS (`cms.controller.ts:190-194`).

---

## 5. Related Documents

- [FEATURE-FLAGS-AND-CONFIGURATION.md](../FEATURE-FLAGS-AND-CONFIGURATION.md)
- [STORE.md](./STORE.md)
