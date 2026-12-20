# Frontend Route Audit — App Shell & System Routes (5 of 50)

**Files Covered:** `_layout.tsx`, `+html.tsx`, `+not-found.tsx`, `index.tsx`, `join.tsx`

| Route File | Lines | Live Check (`390px`) | Error/Loading | i18n | Findings |
|---|---|---|---|---|---|
| `apps/mobile/src/app/_layout.tsx` | 281 | Indirect (all routes) | Boot splash + `ErrorBoundary` | Partial | `FE-002`, `FE-011` (`ErrorBoundary` bilingual combined string) |
| `apps/mobile/src/app/+html.tsx` | 36 | Indirect (all routes) | N/A (HTML doc) | Hardcoded `lang="en"` | `FE-015` (duplicate `GLOBAL_CSS`), `A11Y-009` |
| `apps/mobile/src/app/+not-found.tsx` | 13 | `/missing-page-check` (`ready: true`, `h1=0`, `fcp=348ms`) | Static | `useTranslation` | `A11Y-004` (`h1Count: 0` — `StateView` uses `aria-level=2`) |
| `apps/mobile/src/app/index.tsx` | 10 | Redirect root | N/A | N/A | Pass (minimal redirect) |
| `apps/mobile/src/app/join.tsx` | 46 | `/join?ref=TEST123` (`ready: true`, `h1=0`, `fcp=2620ms`) | Local busy state | Inline `hi ? :` ternaries | `FE-007` (FCP 2.62s), `FE-011` (bypasses `i18next`), `A11Y-004` (`h1Count: 0`) |

## Key Notes
- **`_layout.tsx`:** Transient `503` on initial `/v1/me` leaves `<InitialBootScreen />` mounted with `ready: false` (`FE-002`, `student-home-390.png`). `ErrorBoundary` (`_layout.tsx:188-206`) protects against crashes; replace combined EN+HI fallback string with localized copy.
- **`+html.tsx`:** Sets `lang="en"` statically (`+html.tsx:11`); update `document.documentElement.lang` dynamically in Hindi mode (`A11Y-009`). Remove duplicate `GLOBAL_CSS` injection in `WebShell.tsx:27-32` (`FE-015`).
- **`join.tsx`:** Validates referral code regex (`^[A-Z0-9]{2,20}$/i`), stores `pending-referral`, routes cleanly. Add `variant="page"` / `aria-level={1}` on headline (`join.tsx:35`) and migrate inline ternaries to `i18n/{en,hi}.ts`.
- **`+not-found.tsx`:** Renders cleanly with 0 console errors; elevate title to `aria-level={1}` when used as standalone route.
