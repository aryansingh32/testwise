# Admin Page: User Intelligence & Telemetry (`UserIntelligence`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present; investigation strictly read-only on application code)

---

## 1. Scope & Investigation Methodology

Line-by-line inspection of all 2,088 lines of [`UserIntelligence.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/UserIntelligence.tsx) (`/users/intelligence`), [`EnterpriseAnalyticsController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/enterprise-analytics.controller.ts), and [`MonitoringService`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/services/monitoring.service.ts).

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Line Ranges | Symbols Covered |
| :--- | :---: | :--- | :--- |
| `apps/admin/src/pages/UserIntelligence.tsx` | 2,088 | `1-2088` (full, 4 chunks) | `UserIntelligence`, `UserOverviewModal`, `SessionReplayPlayer`, `ClickHeatmapSvg`, `RouteBarChart` |
| `apps/api/src/admin/enterprise-analytics.controller.ts` | 746 | `1-746` (full, 2 chunks) | `EnterpriseAnalyticsController` (all telemetry, journey, replay, funnel, retention, heatmap routes) |
| `apps/api/src/admin/services/monitoring.service.ts` | 1,033 | `1-1033` (full) | `computeSequentialFunnel`, `buildRetentionGrid` |
| `apps/admin/src/components/Layout.tsx` | 354 | `61, 159, 168` | `ADM-001` route precedence bug |

---

## 3. Permissions & Critical Route Guard Bug (`ADM-001`)

- **Intended Guard:** `analytics.read` (`SUPER_ADMIN`, `OPERATIONS`, `FRAUD`, `SECURITY`, `INCIDENT_COMMANDER`, `DATA_OFFICER`). Backend `EnterpriseAnalyticsController` enforces `@RequirePermission(Permission.ANALYTICS_READ)` at class level (`enterprise-analytics.controller.ts:15`).
- **Confirmed Defect `ADM-001` (`BROKEN`, Confidence: `HIGH`):** In `Layout.tsx:159, 168`, `[/^\/users(\/|$)/, 'users.read']` appears **before** `[/^\/users\/intelligence(\/|$)/, 'analytics.read']`. Consequently, `INCIDENT_COMMANDER` (who holds `analytics.read` without `users.read`) sees `"User Intelligence"` in the sidebar, clicks `/users/intelligence`, and gets blocked by the client `PageAccess` guard!

---

## 4. Eight Workspace Tabs & Modal Inspector

| Tab | API Endpoints & Polling | Functionality & Limitations | Status / Confidence |
| :--- | :--- | :--- | :--- |
| **`overview`** (`:490-657`) | `GET /v1/admin/enterprise/analytics/overview` (30s poll) + fallback `/sessions` | 6 KPI widgets (`Active Users (5m)`, `Events/sec`, `Total App Dwell (24h)`, `Avg Page Dwell (24h)`, `Top Route`, `Avg App Session`), 5m `RouteBarChart`, Top 8 Clicked Elements, and Top 10 App Sessions (`source === 'app'` preferred) with clickable User ID (`UserOverviewModal`) and `Replay` trigger. | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`pages`** (`:659-856`) | `GET .../analytics/pages?days=7\|30\|90`, `GET .../analytics/elements?days&route` | Route dwell table (`visitors`, `visits`, `totalActiveMs`, `avgDwellMs`, `maxScrollDepth`, `clickCount`, `topElements`; clicking route filters leaderboard) + `Element Click Leaderboard` w/ client text search (`take: 200` max server rows). | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`search`** (`:858-966`) | `GET .../analytics/search?q=` (`take: 25`) | Searches `User.id`, `email`, `displayName`, AND `VisitorSession.ip`, `visitorId`, `deviceFingerprint` (empty search = 25 newest users). Opens `UserOverviewModal` or `User Journey`. | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`journey`** (`:968-1096`) | `GET .../analytics/user/:userId/journey?limit=10..200` | Unified chronological stream merging `UserTelemetryEvent`, `RequestLog`, `Order`, `WalletTxn`, and `Attempt` sorted newest-first with client CSV/JSON download (`exportJourney`) and direct Replay links (omitting synthetic `'http'`, `'commerce'`, `'wallet'`, `'exam'` sessions). | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`replay`** (`:1098-1172`, `:1549-1678`) | `GET .../analytics/sessions`, `GET .../analytics/sessions/:sessionId` (`take: 300` events) | Interactive timeline slider + JSON metadata inspector for a `VisitorSession`. **Minor Defect (`ADM-029`, `PARTIALLY_IMPLEMENTED`):** Clicking `Step / Play` sets `replayPlaying = true`, **but no `useEffect` interval advances `replayCursor` automatically**, so playback only advances when the admin clicks `Next` or drags the range slider! | `PARTIALLY_IMPLEMENTED` (`HIGH`) |
| **`funnel`** (`:1174-1253`) | `POST /v1/admin/enterprise/analytics/funnel` (`steps`, `days`) | Interactive sequential funnel builder (calls `MonitoringService.computeSequentialFunnel`), rendering conversion rates, step drop-offs, and median conversion time. | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`cohort`** (`:1255-1341`) | `GET .../analytics/retention?cohortSize=7\|14\|30&periods=6\|8\|12` | Cohort retention heatmap matrix (`>=50%` green, `>=25%` amber, `>0%` indigo) via `MonitoringService.buildRetentionGrid`. | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`heatmap`** (`:1343-1463`, `:1490-1547`) | `GET .../analytics/heatmap/:route?route=...&breakpoint=all\|desktop\|mobile` | SVG coordinate hotspot overlay (25px grid buckets over up to `5,000` click events in 30d), viewport breakpoint filter (`viewportW >= 768` vs `< 768`), top elements on route, and 25/50/75/100% scroll depth reach bars. | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`UserOverviewModal`** (`:1680-2088`) | `GET .../analytics/user/:userId/overview` | Comprehensive single-student dossier: wallet, active dwell, IPs, visitor IDs, fingerprints, per-page dwell, top clicked elements, recent search/filter queries, 8-trait `psychologyProfile`, Pet deliveries/conversions, wallet txns, redemptions, and fraud alerts. **Bug (`ADM-028`):** Revenue sums `a.revenuePaise ?? a.cashPaise ?? a.amountPaise` (ignoring `grossPaise`) and reads `a.coinSpend` instead of Prisma's `a.coinAmount` (`:1704, 2009`). Also `recentSearches` reads `meta` while backend extracts `query`/`tab` without `filters` (`enterprise-analytics.controller.ts:389-400` returns `meta` instead of `filters`, whereas UI `:1853` reads `qRow.filters`). | `PARTIALLY_IMPLEMENTED` (`HIGH`) |

---

## 5. Additional Confirmed Field-Contract Mismatches

1. **`ADM-029` (`UserIntelligence.tsx:224, 1553-1600`, `PARTIALLY_IMPLEMENTED`, Confidence: `HIGH`):** `SessionReplayPlayer` toggles `playing` state (`Step / Play` <-> `Pause`), but lacks any timer/effect to increment `cursor` automatically.
2. **`ADM-028` (`UserIntelligence.tsx:1704, 2007-2009`, `PARTIALLY_IMPLEMENTED`, Confidence: `HIGH`):** `UserOverviewModal` misses `PetAttribution.grossPaise` and checks non-existent `a.coinSpend` instead of `PetAttribution.coinAmount`.
3. **`ADM-030` (`UserIntelligence.tsx:1853` vs `enterprise-analytics.controller.ts:389-400`, `PARTIALLY_IMPLEMENTED`, Confidence: `HIGH`):** `UserOverviewModal` reads `qRow.filters` (`formatSearchFilters(qRow.filters)`), whereas `/analytics/user/:id/overview` returns `{ id, eventType, route, query, tab, meta, createdAt }` without a `filters` property — so search filter badges inside `UserOverviewModal` always render blank.

---

## 6. Related Documents

- [USERS.md](./USERS.md)
- [USER-MANAGEMENT.md](../USER-MANAGEMENT.md)
- [ADMIN-PERMISSIONS.md](../ADMIN-PERMISSIONS.md)
- [BUSINESS-INTELLIGENCE.md](./BUSINESS-INTELLIGENCE.md)
