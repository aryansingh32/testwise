# Admin Page Audit — `Login.tsx`

- **File:** [`apps/admin/src/pages/Login.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Login.tsx) (60 lines; exports: `LoginPage`)
- **Route(s):** `/login` *(redirects when authenticated; rendered unauthenticated on any route)*
- **Route Guard (`Layout.tsx`):** Public
- **In-Page `can()` Checks:** *(none — relies on `Layout.tsx` + backend)*
- **Status:** Pass (minor network 404)
- **Score:** **85/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/login` | `1440×900` | NET-ERR | `1` | `0` | `0` | `0` / `0` | `1152ms` | `0` / `1` |

## Interactive Controls & State Handling
- **Controls:** Appearance selector (System/Light/Dark), Email input (`maxLength=254`), Password input (`maxLength=128`), Sign in submit button, ErrorBox.
- **Queries / Mutations:** `0` `useQuery` · `0` `useMutation` · `0` `QueryNotice` · `2` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **1** advisory item(s) (`design-system-font-size`: 1)

## API Endpoints Called
- `/v1/admin/auth/login`

## Issues Identified
- **P1 (`ADM-007`):** Calls `login()` (`lib/api.ts:19,113`) which persists `accessToken` + `refreshToken` in `localStorage` alongside `credentials: 'include'`.
- **P2 (`ADM-019`):** Live audit logged `404 http://127.0.0.1:5180/favicon.ico` — `apps/admin/index.html` has no `<link rel="icon">` and `apps/admin/public/` is empty.
- **P3 (`ADM-023`):** 1 Impeccable advisory (`10px` subtitle).

## Required Fixes
- [ ] Add SVG/ICO brand favicon in `apps/admin/public/` and link it in `apps/admin/index.html`.
- [ ] Migrate session persistence from `localStorage` to `HttpOnly; Secure; SameSite=Strict` cookies (coordinated with API).
