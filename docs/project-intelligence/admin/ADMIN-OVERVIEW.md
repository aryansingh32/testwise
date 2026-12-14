# Administrative Panel & Operational Controls Overview

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree (uncommitted changes spanning question-bank overhaul, admin UI/taxonomy/import pages, API modules, and untracked scripts/docs)

---

## 1. Scope & Investigation Methodology

This document provides the architectural and operational overview of the Testwise Administrative Console (`apps/admin`) and its corresponding server-side API surface (`apps/api/src/admin/*` and domain admin controllers).

Methodology:
- Line-by-line inspection of the frontend bootstrap, routing shell, styling, HTTP client, diagnostics buffer, authentication/RBAC definitions, and page modules under `apps/admin/`.
- Direct inspection of NestJS guards, decorators, controllers, middleware, and services handling admin authentication, RBAC enforcement, dashboard aggregation, audit logging, and telemetry/monitoring.
- Cross-verification between frontend route/menu gating and backend `@RequirePermission(...)` metadata. No existing application files, configs, or tests were modified, and no production credentials or live databases were accessed.

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges | Role |
|---|---:|---|---|
| `apps/admin/package.json` | 33 | 1-33 | Admin workspace dependencies & scripts |
| `apps/admin/vite.config.ts` | 10 | 1-10 | Vite + Tailwind v4 dev/build config |
| `apps/admin/index.html` | 15 | 1-15 | Root HTML + pre-render dark-theme boot script |
| `apps/admin/src/index.css` | 196 | 1-196 | Tailwind v4 theme tokens, dark-mode overrides, table/dialog CSS |
| `apps/admin/src/main.tsx` | 164 | 1-164 | Router, lazy-loaded pages, React Query client, ErrorBoundary |
| `apps/admin/src/components/Layout.tsx` | 354 | 1-354 | Navigation sidebar, drawer focus trap, `PAGE_PERMISSIONS` gate |
| `apps/admin/src/components/ErrorBoundary.tsx` | 67 | 1-67 | Route-keyed React error boundary & diagnostics export |
| `apps/admin/src/components/ui.tsx` | 589 | 1-589 | Shared UI primitives (`Modal`, `Table`, `DraftNumberInput`, etc.) |
| `apps/admin/src/components/MetricWidget.tsx` | 379 | 1-379 | KPI card & HiDPI Canvas sparkline widget |
| `apps/admin/src/lib/api.ts` | 650 | 1-650 | Auth session, refresh rotation, retry fetch, analytics & Pet helpers |
| `apps/admin/src/lib/appearance.ts` | 36 | 1-36 | Light/dark/system theme store |
| `apps/admin/src/lib/diagnostics.ts` | 150 | 1-150 | Session ring buffer (`150` entries) & server telemetry reporter |
| `apps/admin/src/lib/diagnostics-react.ts` | 13 | 1-13 | React subscription hook `useDiagnosticsSnapshot` |
| `apps/admin/src/lib/hooks.ts` | 60 | 1-60 | Cached taxonomy & question-summary hooks |
| `apps/admin/src/hooks/useWebSocket.ts` | 180 | 1-180 | Unused WebSocket & SSE React hooks |
| `packages/shared/src/permissions.ts` | 81 | 1-81 | `Permission` map (36 keys) & `ROLE_PERMISSIONS` (9 roles) |
| `packages/shared/src/enums.ts` | 304 | 1-304 | Shared enums (`AdminRole`, domain statuses, store sections) |
| `packages/shared/src/enterprise.ts` | 244 | 1-244 | Shared Zod validation schemas for enterprise ops/monitoring |
| `apps/api/src/common/auth.guards.ts` | 134 | 1-134 | `AdminAuthGuard`, `RequirePermission`, `CurrentAdmin`, `AdminActor` |
| `apps/api/src/admin/admin.controller.ts` | 511 | 1-511 | `AdminAuthController` (`/v1/admin/auth/*`) & `AdminController` (`/v1/admin/*`) |

---

## 3. Actual Implementation Overview

**Status**: `IMPLEMENTED_SOURCE_VERIFIED` · **Confidence**: `HIGH`

The Testwise Admin Console (`@testwise/admin`, `apps/admin/package.json:1-33`) is a single-page application built with React `19.1.1`, React Router `7.18.5`, TanStack Query `5.90.2`, Lucide icons `0.544.0`, KaTeX `0.19.0`, `socket.io-client` `4.8.4`, `livekit-client` `2.22.4`, and Tailwind CSS `4.1.13` bundled by Vite `7.1.7`.

### 3.1 Inventory Summary

- **Frontend Page Modules (`apps/admin/src/pages/*.tsx`)**: **35 files** totaling 32,200+ lines.
  - 34 page modules are reachable via React Router declarations in `apps/admin/src/main.tsx:33-72,100-149` (either directly or as multi-export detail components: `OrderDetailPage` in `Finance.tsx`, `SeriesEditorPage` in `Store.tsx`, `TicketPage` in `Support.tsx`).
  - 1 module (`PaidDuels.tsx`) is **not** a standalone route in `main.tsx`; it exports `PaidDuelsPanel`, which is embedded inside `Duels.tsx`.
  - `Login.tsx` (`LoginPage`) renders automatically before `<Routes>` whenever `getSession()` is null (`main.tsx:95`); navigating to `/login` while authenticated redirects to `/` (`main.tsx:147`).
- **Frontend Shared Components (`apps/admin/src/components/*.tsx`)**: **15 files** (`ui.tsx`, `Layout.tsx`, `ErrorBoundary.tsx`, `MetricWidget.tsx`, `QuestionContentRenderer.tsx`, `MathText.tsx`, `AiQuestionGeneratorModal.tsx`, `PaidBotControls.tsx`, `ProctorOptions.tsx`, `LiveProctorVideo.tsx`, `AudiencePicker.tsx`, `ThreatMap.tsx`, `IncidentForm.tsx`, `IncidentTimeline.tsx`, `PetStudioPanels.tsx`).
- **Frontend Route Declarations**: **47 nested `<Route>` elements** inside `<Layout />` in `apps/admin/src/main.tsx:100-149` (`index` + 44 named routes + `/login` redirect + `*` 404 fallback), backed by **33 sidebar links** across **9 navigation groups** (`Layout.tsx:55-129`).
- **RBAC Model**: **9 `AdminRole`s** (`SUPER_ADMIN`, `OPERATIONS`, `CONTENT`, `FINANCE`, `FRAUD`, `SUPPORT`, `SECURITY`, `INCIDENT_COMMANDER`, `DATA_OFFICER`) mapped to **36 `Permission` keys** (`packages/shared/src/permissions.ts:3-81`).

---

## 4. Architecture, Data Flow & Control Flow

```mermaid
flowchart LR
  Browser["Browser (React 19 + Router 7)"] -->|"localStorage: tw_admin_session"| ApiClient["apps/admin/src/lib/api.ts"]
  ApiClient -->|"GET retry x2 / 30s timeout"| Guard["NestJS AdminAuthGuard"]
  ApiClient -->|"401 -> single-flight POST /v1/admin/auth/refresh"| AuthCtrl["AdminAuthController"]
  ApiClient -->|"sessionStorage ring buffer + 4s throttled errors"| Diag["diagnostics.ts -> POST /v1/admin/client-telemetry"]
  Guard -->|"Verify JWT('ADMIN') + load Prisma.adminUser + check active + hasPermission"| Controllers["Admin & Enterprise Controllers"]
  Controllers -->|"Atomic mutations + AuditService.log"| PG[("PostgreSQL / Prisma")]
  AuthCtrl -->|"Refresh token rotation + fail counter (5/15m)"| Redis[("Redis")]
```

### 4.1 Bootstrap, Session & Request Pipeline
1. **Pre-paint theme initialization**: `apps/admin/index.html:6` synchronously reads `localStorage['testwise-admin-appearance']` (`'light' | 'dark' | 'system'`) and sets `html[data-theme]` and `colorScheme` before React mounts, matching `apps/admin/src/lib/appearance.ts:1-36`.
2. **Router & Error Isolation**: `apps/admin/src/main.tsx:73-170` configures a global `QueryClient` (`retry: failures < 2 && error instanceof ApiError && error.transient`, `refetchOnWindowFocus: false`, `staleTime: 10_000`). Authenticated sessions mount `<ErrorBoundary resetKey={location.pathname}>`, so navigating to another path resets UI crashes (`ErrorBoundary.tsx:30-32`).
3. **API Transport (`apps/admin/src/lib/api.ts:3-263`)**:
   - Computes `API_BASE` from `VITE_API_URL ?? 'http://localhost:4000'`, rewriting `localhost` / `127.0.0.1` hostnames to `window.location.hostname` (`api.ts:3-6`) for LAN/VM access.
   - Attaches `Bearer <accessToken>` and `credentials: 'include'` with a hardcoded 30s `AbortController` timeout (`REQUEST_TIMEOUT_MS = 30_000`, `api.ts:135-152`).
   - Retries only `GET` requests or calls with `{ idempotent: true }` up to 2 times (`MAX_RETRIES = 2`) on network errors (`null`) or `429/502/503/504`, honoring `Retry-After` up to 5s (`api.ts:129-144,205,221-224`).
   - Performs single-flight refresh rotation via `POST /v1/admin/auth/refresh` on `401`. Only `400/401/403` from `/refresh` clears `tw_admin_session`; transient errors preserve the local session (`api.ts:154-190`).
4. **Client Diagnostics & Telemetry (`apps/admin/src/lib/diagnostics.ts:1-150`, `api.ts:21-39,227-259`)**:
   - Every API call, conflict (`409`), React `ErrorBoundary` catch, `window.error`, and `window.unhandledrejection` writes a sanitized entry (Bearer tokens redacted) into a 150-item `sessionStorage` ring buffer (`tw_admin_diag_v1`).
   - Failures with `status >= 500 || status === 409 || status === 403`, UI errors, and `window.error` trigger `POST /v1/admin/client-telemetry` (throttled to 1 identical key per 4 seconds).
   - On the server, `AdminController.recordClientTelemetry()` (`apps/api/src/admin/admin.controller.ts:443-469`, throttled 60/min) logs a warning and persists `AuditEvent` (`entityType: 'ClientDiagnostic'`) for `ui_error`, `config_conflict`, or `status >= 500`.

### 4.2 Unused Transport Modules
- **`apps/admin/src/hooks/useWebSocket.ts:1-180`** (`PRESENT_BUT_UNREACHABLE` · Confidence: `HIGH`): Implements `useWebSocket` and `useServerSentEvents`, neither of which is imported anywhere in `apps/admin/src`. Live proctoring uses `socket.io-client` + `livekit-client`, and dashboards poll via TanStack Query `refetchInterval`.

---

## 5. Verification Status & Key Systemic Findings

| Finding ID | Classification | Confidence | Evidence | Summary |
|---|---|---|---|---|
| `ADM-001` | `BROKEN` | `HIGH` | `Layout.tsx:159,168`; `permissions.ts:75` | `PAGE_PERMISSIONS` regex order matches `/users(\/\|$)` (`users.read`) before `/users/intelligence(\/\|$)` (`analytics.read`), blocking `INCIDENT_COMMANDER` on the UI route guard. |
| `ADM-003` | `PRESENT_BUT_UNREACHABLE` | `HIGH` | `apps/admin/src/hooks/useWebSocket.ts:1-180` | Generic WS/SSE hooks exist but have zero callers. |
| `ADM-005` | `STUB_OR_PLACEHOLDER` | `HIGH` | `ApiMonitoring.tsx:308-342`; `monitoring.service.ts:944-991` | Custom dashboards & widgets save metadata (`query`, `position`) to DB but render only raw query strings without executing queries. |
| `ADM-006` | `BROKEN` | `HIGH` | `monitoring.service.ts:107-109,246-249` | `RequestLog.responseBody` is hardcoded `null`, leaving `topErrors` perpetually empty. |
| `ADM-007` | `BROKEN` | `HIGH` | `Layout.tsx:63,170`; `enterprise.controller.ts:18`; `pet.controller.ts:224` | `BusinessIntelligence` UI requires `analytics.read`, but Revenue/Users call `monitoring/business` (`monitoring.read`) and Experiments calls `pet/analytics` (`config.read`), causing 403s for `DATA_OFFICER` and `FRAUD` (and `SECURITY`/`INCIDENT_COMMANDER` on Pet analytics). |
| `ADM-008` | `PARTIALLY_IMPLEMENTED` | `HIGH` | `admin.controller.ts:148-202` | `GET /v1/admin/dashboard` returns platform revenue, refunds, flags, tickets, and users to every role holding `dashboard.view`, even if UI links are hidden. |

---

## 6. Related Documents

- [COMPLETE-ADMIN-ROUTES.md](./COMPLETE-ADMIN-ROUTES.md) — Full route table, sidebar map, detail routes, aliases, and component-only panels.
- [ADMIN-PERMISSIONS.md](./ADMIN-PERMISSIONS.md) — Complete 9-role x 36-permission enforcement audit across frontend and backend.
- [ADMIN-DASHBOARDS.md](./ADMIN-DASHBOARDS.md) — Deep dive into Dashboard, API Monitoring, and Business Intelligence.
- Domain & page breakdowns under `./pages/*.md`.
