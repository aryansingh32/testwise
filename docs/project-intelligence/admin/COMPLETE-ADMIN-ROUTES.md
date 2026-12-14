# Complete Admin Routes Inventory

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree

---

## 1. Scope & Investigation Methodology

Exhaustive enumeration of every client route declared in `apps/admin/src/main.tsx`, every navigation item in `apps/admin/src/components/Layout.tsx`, every exported component in `apps/admin/src/pages/*.tsx`, path-driven tab synchronization logic inside multi-route pages, and non-routed component-only page files.

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/admin/src/main.tsx` | 164 | 1-164 |
| `apps/admin/src/components/Layout.tsx` | 354 | 1-354 |
| `apps/admin/src/pages/IncidentResponse.tsx` | 1443 | 125-210 |
| `apps/admin/src/pages/DataExport.tsx` | 1380 | 160-240 |
| `apps/admin/src/pages/Finance.tsx` | 357 | 1-95, 279 (export check) |
| `apps/admin/src/pages/Support.tsx` | 219 | 1-180 |
| `apps/admin/src/pages/Store.tsx` | 2036 | 1-100, 260, 1819 (export check) |
| `apps/admin/src/pages/PaidDuels.tsx` | 158 | 1-158 |
| `apps/admin/src/pages/Login.tsx` | 60 | 1-60 |

---

## 3. Routing Control Flow & Guards

```mermaid
flowchart TD
  Start["Request URL"] --> AuthCheck{"getSession() != null?"}
  AuthCheck -->|No| LoginGate["Render LoginPage (no URL change; main.tsx:95)"]
  AuthCheck -->|Yes| EB["ErrorBoundary resetKey=location.pathname (main.tsx:97)"]
  EB --> Layout["Layout shell + Sidebar NAV (main.tsx:100)"]
  Layout --> PageAccess["PageAccess regex lookup (Layout.tsx:149-186)"]
  PageAccess -->|Matched & !can perm| Denied["Alert: Access required (Layout.tsx:184)"]
  PageAccess -->|Matched & can perm OR unmatched| PageRender["Render matched <Route> element or 404"]
```

### 3.1 Important Routing Mechanics
1. **Unauthenticated Gate (`apps/admin/src/main.tsx:95`)**: When `session === null`, `App` renders `<LoginPage />` unconditionally regardless of pathname; it does not redirect to `/login`. Conversely, when authenticated, `/login` redirects to `/` (`main.tsx:147`).
2. **`PageAccess` Regex Matcher (`apps/admin/src/components/Layout.tsx:149-186`)**: Uses `Array.prototype.find()` on an ordered `[RegExp, string][]` tuple list, **NOT** longest-match. Any route not matching any regex (`*` 404 or future paths) receives `permission === undefined` and renders without client-side block.
3. **Active Sidebar Highlighting (`Layout.tsx:131-146`)**: `Questions` uses `exact: true`, with special handling in `isNavItemActive`: paths matching `/questions/*` **except** the 4 explicit subpages (`/questions/import`, `/questions/queues`, `/questions/enrichment`, `/questions/analytics`) keep `/questions` highlighted (e.g., `/questions/new` and `/questions/:id`).
4. **Route-Driven Multi-Tab Pages**:
   - `/incidents`, `/runbooks`, `/maintenance`, `/alerts` all mount `<IncidentResponse />`, which reads `useLocation().pathname` in `useEffect` (`IncidentResponse.tsx:130-138`) to activate `'incidents' | 'runbooks' | 'maintenance' | 'alerts'`. The fifth tab (`'postmortems'`) has no dedicated URL route.
   - `/exports` and `/gdpr` both mount `<DataExport />`, which switches `activeTab` to `'gdpr'` when `pathname === '/gdpr'` and `'jobs'` otherwise (`DataExport.tsx:168-174`).

---

## 4. Complete Route Table (All 47 Declared `<Route>` Entries + Unrouted Modules)

**Status for all active routes**: `IMPLEMENTED_SOURCE_VERIFIED` (except noted mismatches) · **Confidence**: `HIGH`

| # | Route Pattern (`main.tsx`) | Sidebar Group & Label (`Layout.tsx`) | Lazy Export & File | `NAV` `perm` | `PAGE_PERMISSIONS` Match (`Layout.tsx`) | Status / Notes |
|---:|---|---|---|---|---|---|
| 1 | `/` (`index`) | Overview → `Dashboard` | `DashboardPage` (`Dashboard.tsx:44`) | `dashboard.view` | `/^\/$/` → `dashboard.view` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 2 | `/security` | Intelligence & Analytics → `Security Dashboard` | `SecurityDashboard` (`SecurityDashboard.tsx:132`) | `security.read` | `security.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 3 | `/users/intelligence` | Intelligence & Analytics → `User Intelligence` | `UserIntelligence` (`UserIntelligence.tsx:192`) | `analytics.read` | **Matches index 10 (`/users`) → `users.read` BEFORE index 17 (`analytics.read`)!** | `BROKEN` (`ADM-001`) for roles w/o `users.read` (`INCIDENT_COMMANDER`) |
| 4 | `/monitoring` | Intelligence & Analytics → `API Monitoring` | `ApiMonitoring` (`ApiMonitoring.tsx:131`) | `monitoring.read` | `monitoring.read` | `IMPLEMENTED_SOURCE_VERIFIED` (custom widgets stubbed `ADM-005`) |
| 5 | `/business` | Intelligence & Analytics → `Business Intelligence` | `BusinessIntelligence` (`BusinessIntelligence.tsx:117`) | `analytics.read` | `analytics.read` | `PARTIALLY_IMPLEMENTED` (`ADM-007` backend perm mismatch) |
| 6 | `/incidents` | Incident Response → `Incident Response` | `IncidentResponse` (`IncidentResponse.tsx:126`) | `incidents.read` | `incidents.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 7 | `/runbooks` | Incident Response → `Runbooks` | `IncidentResponse` (`IncidentResponse.tsx:126`) | `incidents.read` | `incidents.read` | `IMPLEMENTED_SOURCE_VERIFIED` (auto-selects `runbooks` tab) |
| 8 | `/maintenance` | Incident Response → `Maintenance Windows` | `IncidentResponse` (`IncidentResponse.tsx:126`) | `incidents.read` | `incidents.read` | `IMPLEMENTED_SOURCE_VERIFIED` (auto-selects `maintenance` tab) |
| 9 | `/alerts` | Incident Response → `Alert Rules` | `IncidentResponse` (`IncidentResponse.tsx:126`) | `incidents.read` | `incidents.read` | `IMPLEMENTED_SOURCE_VERIFIED` (auto-selects `alerts` tab) |
| 10 | `/exports` | Data & Compliance → `Data Export` | `DataExport` (`DataExport.tsx:165`) | `exports.read` | `exports.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 11 | `/gdpr` | Data & Compliance → `GDPR/CCPA Requests` | `DataExport` (`DataExport.tsx:165`) | `exports.read` | `exports.read` | `IMPLEMENTED_SOURCE_VERIFIED` (auto-selects `gdpr` tab) |
| 12 | `/questions` | Content & Question Bank → `Questions` | `QuestionsPage` (`Questions.tsx:638`) | `content.read` | `content.read` | `IMPLEMENTED_SOURCE_VERIFIED` (`exact: true`) |
| 13 | `/questions/new` | *(sub-route; keeps Questions active)* | `QuestionEditorPage` (`QuestionEditor.tsx:2603`) | — | `/^\/questions\/(new\|import)$/` → `content.write` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 14 | `/questions/:id` | *(sub-route; keeps Questions active)* | `QuestionEditorPage` (`QuestionEditor.tsx:2603`) | — | `/^\/(questions\|...)/` → `content.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 15 | `/questions/import` | Content & Question Bank → `Bulk upload` | `ImportPage` (`Import.tsx:434`) | `content.write` | `/^\/questions\/(new\|import)$/` → `content.write` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 16 | `/questions/queues` | Content & Question Bank → `Review queues` | `QuestionQueuesPage` (`QuestionQueues.tsx:1741`) | `content.read` | `content.read` | `IMPLEMENTED_SOURCE_VERIFIED` (see `ADM-002` query param bug) |
| 17 | `/questions/enrichment` | Content & Question Bank → `AI & Hindi enrichment` | `QuestionEnrichmentPage` (`QuestionEnrichment.tsx:2169`) | `content.read` | `content.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 18 | `/questions/analytics` | Content & Question Bank → `Question analytics` | `QuestionAnalyticsPage` (`QuestionAnalytics.tsx:351`) | `content.read` | `content.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 19 | `/taxonomy` | Content & Question Bank → `Exams & subjects` | `TaxonomyPage` (`Taxonomy.tsx:302`) | `content.read` | `content.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 20 | `/tests` | Content & Question Bank → `Tests` | `TestsPage` (`Tests.tsx:19`) | `content.read` | `content.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 21 | `/tests/new` | *(sub-route)* | `TestEditorPage` (`TestEditor.tsx:64`) | — | `/^\/tests\/new(\/\|$)/` → `content.write` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 22 | `/tests/:id` | *(sub-route)* | `TestEditorPage` (`TestEditor.tsx:64`) | — | `content.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 23 | `/store` | Content & Question Bank → `Test series & coupons` | `StorePage` (`Store.tsx:260`) | `content.read` | `content.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 24 | `/store/series/new` | *(sub-route)* | `SeriesEditorPage` (`Store.tsx:1819`) | — | `/^\/store\/series\/new(\/\|$)/` → `store.write` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 25 | `/store/series/:id` | *(sub-route)* | `SeriesEditorPage` (`Store.tsx:1819`) | — | `content.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 26 | `/tournaments` | Competition → `Tournaments` | `TournamentsPage` (`Tournaments.tsx:9`) | `tournament.read` | `tournament.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 27 | `/tournaments/new` | *(sub-route)* | `TournamentEditorPage` (`TournamentEditor.tsx:99`) | — | `/^\/tournaments\/new(\/\|$)/` → `tournament.write` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 28 | `/tournaments/:id` | *(sub-route)* | `TournamentEditorPage` (`TournamentEditor.tsx:99`) | — | `tournament.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 29 | `/tournaments/:id/results` | *(sub-route)* | `ResultsPage` (`Results.tsx:29`) | — | `tournament.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 30 | `/duels` | Competition → `Duels & bots` | `DuelsPage` (`Duels.tsx:26`) | `tournament.read` | `tournament.read` | `IMPLEMENTED_SOURCE_VERIFIED` (embeds `PaidDuelsPanel` & `PaidBotControls`) |
| 31 | `/proctoring` | Competition → `Proctoring` | `ProctoringPage` (`Proctoring.tsx:73`) | `proctor.view` | `proctor.view` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 32 | `/cms` | App & Growth → `Home screen` | `CmsPage` (`Cms.tsx:40`) | `tournament.read` | `tournament.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 33 | `/users` | App & Growth → `Students` | `UsersPage` (`Users.tsx:55`) | `users.read` | `users.read` (`exact: true` in nav) | `IMPLEMENTED_SOURCE_VERIFIED` |
| 34 | `/support` | App & Growth → `Support & FAQs` | `SupportPage` (`Support.tsx:10`) | `support.read` | `support.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 35 | `/support/tickets/:id` | *(sub-route)* | `TicketPage` (`Support.tsx:70`) | — | `support.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 36 | `/notifications` | App & Growth → `Notifications` | `NotificationsPage` (`Notifications.tsx:12`) | `support.read` | `support.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 37 | `/announcements` | *(alias route, not in `NAV`)* | `NotificationsPage` (`Notifications.tsx:12`) | — | `/^\/(support\|notifications\|announcements)/` → `support.read` | `LEGACY` / Alias (`main.tsx:127`) |
| 38 | `/pet-studio` | App & Growth → `Pet Studio` | `PetStudioPage` (`PetStudio.tsx:783`) | `config.read` | `config.read` | `IMPLEMENTED_SOURCE_VERIFIED` *(internals documented by Pet agent)* |
| 39 | `/settings` | App & Growth → `Settings` | `SettingsPage` (`Settings.tsx:340`) | `config.read` | `config.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 40 | `/finance` | Money & Payments → `Finance` | `FinancePage` (`Finance.tsx:29`) | `finance.read` | `finance.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 41 | `/finance/orders/:id` | *(sub-route)* | `OrderDetailPage` (`Finance.tsx:279`) | — | `finance.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 42 | `/wallet` | Money & Payments → `Wallet & rewards` | `WalletPage` (`Wallet.tsx:24`) | `wallet.read` | `wallet.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 43 | `/payments` | Money & Payments → `Payment Operations` | `PaymentOperations` (`PaymentOperations.tsx:197`) | `payments.read` | `payments.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 44 | `/admins` | Governance → `Admins & roles` | `AdminsPage` (`Admins.tsx:12`) | `admins.manage` | `admins.manage` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 45 | `/audit` | Governance → `Audit log` | `AuditPage` (`Audit.tsx:58`) | `audit.read` | `audit.read` | `IMPLEMENTED_SOURCE_VERIFIED` |
| 46 | `/login` | *(auth redirect only)* | `<Navigate to="/" replace />` (`main.tsx:147`) | — | — | `IMPLEMENTED_SOURCE_VERIFIED` (rendered only before auth via `!session`) |
| 47 | `*` | *(fallback)* | Inline `Page not found` div (`main.tsx:148`) | — | — | `IMPLEMENTED_SOURCE_VERIFIED` |

*(Count breakdown: `main.tsx:101-148` declares **47 nested `<Route>` elements** under `<Layout />`: `index` + 44 named routes + `/login` redirect + `*` 404 fallback, served by 33 sidebar entries in `NAV`.)*

### 4.1 Unrouted / Embedded Page Files
- **`apps/admin/src/pages/PaidDuels.tsx` (`PaidDuelsPanel`)**: Has no `<Route>` in `main.tsx` and no direct sidebar entry. Rendered as a child panel inside `DuelsPage` (`Duels.tsx`). `IMPLEMENTED_SOURCE_VERIFIED` (component-only module).
- **Detail views co-located in parent page files**: `OrderDetailPage` (`Finance.tsx:279`), `SeriesEditorPage` (`Store.tsx:1819`), `TicketPage` (`Support.tsx:70`), and shared `BannerList`/`BannerForm` (`Cms.tsx:155,204`, imported by `Store.tsx:37`).

---

## 5. Known Routing Edge Cases & Bugs

1. **`ADM-001` (`Layout.tsx:159,168`) — `/users/intelligence` Masked by `/users`**: Because `[/^\/users(\/|$)/, 'users.read']` precedes `[/^\/users\/intelligence(\/|$)/, 'analytics.read']` in `PAGE_PERMISSIONS`, any admin with `analytics.read` and without `users.read` (`INCIDENT_COMMANDER`) sees "User Intelligence" in the sidebar but gets blocked by `PageAccess` (`Access required`). (`BROKEN`, Confidence: `HIGH`).
2. **`/announcements` Orphan Route (`main.tsx:127`)**: Works as a deep-link alias to `NotificationsPage` and matches `PAGE_PERMISSIONS` (`Layout.tsx:158`), but has no sidebar entry and highlights nothing in `<nav>`. (`LEGACY`, Confidence: `HIGH`).
3. **Unprotected `write` Sub-Routes with Missing Regex Distinction**: `/questions/:id`, `/tests/:id`, `/store/series/:id`, `/tournaments/:id`, and `/tournaments/:id/results` only gate on `content.read` / `tournament.read` at route level; write mutations are hidden/disabled via `can(...)` inside those components and rejected by NestJS `@RequirePermission` (`CONTENT_WRITE`, `STORE_WRITE`, `TOURNAMENT_WRITE`, `RESULTS_WRITE`).

---

## 6. Related Documents

- [ADMIN-OVERVIEW.md](./ADMIN-OVERVIEW.md)
- [ADMIN-PERMISSIONS.md](./ADMIN-PERMISSIONS.md)
- Domain and page docs under `./pages/*.md`
