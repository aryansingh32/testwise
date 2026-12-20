# 04 — Admin Panel Production Readiness Audit

**Audit Date:** 2026-12-20 (`HEAD 3e8ba661`, branch `ux/project-wide-impeccable`)  
**Scope:** `apps/admin` — 36 page files in `apps/admin/src/pages/*.tsx`, 48 leaf routes (+ 1 `<Layout />` wrapper = 49 `<Route>` JSX elements) in `apps/admin/src/main.tsx`, shared shell/primitives (`Layout.tsx`, `ui.tsx`, `ErrorBoundary.tsx`, `ProgressionBadges.tsx`, `ProgressionConfigEditor.tsx`, `StakeDuelCategoriesManager.tsx`, `PaidBotControls.tsx`), `vite.config.ts`, `index.html`, `index.css`, and `lib/api.ts`.  
**Mode:** Read-only code inspection + live browser audit against isolated `http://127.0.0.1:5180` + API `:4100` + disposable `testwise_audit` DB. Production VM untouched.

---

## 1. Executive Summary

| Metric | Value | Source |
|---|---|---|
| Admin page files inspected | **36** (`.tsx` under `apps/admin/src/pages/`) | Static + per-page reports in [`pages/admin/`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/) |
| Leaf routes accounted for | **48** (plus `Layout` wrapper; `PaidDuels.tsx` embedded in `Duels.tsx`; `Login.tsx` rendered unauthenticated) | [`main.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/main.tsx#L98-L147) |
| Live routes tested (1440×900 light) | **41** routes (+ 4 dark-mode + 4 mobile 320×740 checks = 49 runs) | [`live-browser-audit-admin-before.json`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/test-results/live-browser-audit-admin-before.json) |
| **Hard crashes observed live** | **3 routes** (`/compete`, `/users`, `/settings`; also `/compete` at 320px) | `TypeError: Cannot read properties of undefined (reading 'default')` |
| Unlabeled form inputs observed live | **7 routes** (`/tournaments/new`, `/tournaments/:id`, `/store/series/new`, `/store/series/:id`, `/notifications`, `/announcements`, `/business`) | 10 total unlabeled controls live; 31 `<Field><DraftNumberInput>` occurrences in source |
| HTTP network errors observed live | **1** (`404 /favicon.ico` on `/login`) | `live-browser-audit-admin-before.json` |
| Routes with heading skips / missing `<h1>` | **6 heading skips**, **1 missing `<h1>`** (`/monitoring` while loading; crashed pages also `h1Count: 0`) | Live DOM telemetry |
| Impeccable design-system advisories | **136** (`105` `design-system-font-size`, `31` `design-system-color`) | [`impeccable-detect-admin.json`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/evidence/impeccable-detect-admin.json) |
| Consolidated findings | **26 total** (**2 P0**, **8 P1**, **12 P2**, **4 P3**) | Section 3 below |

> **Verdict: NO-GO** until `P0` runtime crashes + wallet ledger discrepancy and `P1` ErrorBoundary containment, form labeling, telemetry contamination, auth storage review, payment filter gaps, and native `window.confirm` financial flows are remediated and re-verified in live browser checks.

---

## 2. Severity Summary

| Severity | Count | Finding IDs |
|---|---:|---|
| **P0 — Critical / Release Blocker** | **2** | `ADM-001`, `ADM-002` |
| **P1 — High** | **8** | `ADM-003`–`ADM-010` |
| **P2 — Medium** | **12** | `ADM-011`–`ADM-022` |
| **P3 — Low / Polish & Maintainability** | **4** | `ADM-023`–`ADM-026` |
| **Total** | **26** | `ADM-001`–`ADM-026` |

*(Per project rules, the Bot system is preserved in backend and admin; `"Bots"` occurrences reported by the live audit script on every admin page reflect the authorized `"Duels & Bots"` navigation label and are **not** defects in `apps/admin`.)*

---

## 3. Consolidated Findings (`ADM-001` – `ADM-026`)

### P0 — Critical / Release Blockers

#### `ADM-001` — Runtime crash on `/compete`, `/users`, and `/settings` (`CONFIG_REGISTRY['gamification.progression'].default`)
- **Severity:** P0
- **Files:**
  - [`apps/admin/vite.config.ts:7`](file:///home/unknown/Desktop/projects/testwise/apps/admin/vite.config.ts#L7)
  - [`apps/admin/src/components/ProgressionBadges.tsx:48`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/components/ProgressionBadges.tsx#L48) (transpiled runtime line `28:67`)
  - [`apps/admin/src/components/ProgressionConfigEditor.tsx:33`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/components/ProgressionConfigEditor.tsx#L33) (transpiled runtime line `26:66`)
  - Affected callers: [`CompeteAdmin.tsx:226`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/CompeteAdmin.tsx#L226), [`Users.tsx:63,143`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Users.tsx#L63), [`Settings.tsx:579`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Settings.tsx#L579)
- **Evidence:** Live Chrome crashed on `/compete` (1440px & 320px), `/users` (1440px), and `/settings` (1440px) with `TypeError: Cannot read properties of undefined (reading 'default')` ([`admin-compete-1440.png`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/screenshots/before/admin-compete-1440.png)).
- **Root Cause:** `optimizeDeps: { include: ['@testwise/shared'] }` in `vite.config.ts` causes Vite to serve a stale pre-bundled CommonJS snapshot of workspace package `@testwise/shared` missing the `gamification.progression` registry entry. Neither `useProgressionConfig()` nor `normalizeProgression()` guards against a missing key.
- **Remediation:** Exclude workspace package `@testwise/shared` from stale `optimizeDeps.include` (or configure `force`/proper ESM entry + rebuild cache in dev startup), and add defensive optional-chaining/fallback defaults inside `ProgressionBadges.tsx` and `ProgressionConfigEditor.tsx`. Re-verify `/compete`, `/users`, `/settings` render cleanly at 1440px and 320px with zero console errors.

#### `ADM-002` — Live Wallet ledger liability (`₹0`) contradicts coins outstanding (`₹120`)
- **Severity:** P0
- **Files:** [`apps/admin/src/pages/Wallet.tsx:47-48`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Wallet.tsx#L47-L48)
- **Evidence:** Live screenshot [`admin-wallet-1440.png`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/screenshots/before/admin-wallet-1440.png) shows `EARNED COINS: 1,200`, `COIN LIABILITY: ₹0`, and red alert: *"Ledger liability (₹0) differs from coins outstanding (₹120) — usually because the coin value was changed after coins were issued."*
- **Root Cause:** Double-entry `COIN_LIABILITY_EARNED` journal entry is missing/zero while student wallet balances total 1,200 earned coins (`₹120`). Additionally, the admin UI only shows a passive red `<p>` with no diagnostic link, breakdown, or reconciliation drilldown.
- **Remediation:** Fix backend/seed coin-issuance paths so every coin credit writes a balanced ledger entry (tracked with backend/wallet audit). Upgrade `Wallet.tsx:47-48` to `role="alert"` with a direct link to `/finance?tab=ledger` (and `/security` coin integrity verification) and display exact variance in coins and rupees.

---

### P1 — High Severity

#### `ADM-003` — Dashboard labels `APPROVED` (`1,706`) as "Questions ready to use" while Question Bank shows `Publish-Eligible: 0`
- **Severity:** P1
- **Files:** [`apps/admin/src/pages/Dashboard.tsx:125`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Dashboard.tsx#L125) vs [`apps/admin/src/pages/Questions.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx)
- **Evidence:** [`admin-dashboard-1440.png`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/screenshots/before/admin-dashboard-1440.png) displays `QUESTIONS READY TO USE: 1,706` (`1,708 in total`), while [`admin-questions-1440.png`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/screenshots/before/admin-questions-1440.png) displays `Publish-Eligible: 0`, `Approved: 1,706` (because all 1,706 approved questions are `UNVERIFIED` / uncleared).
- **Root Cause:** `Dashboard.tsx:125` displays `q.APPROVED ?? 0` rather than true publish-eligible count (`APPROVED && contentVerified && licenceStatus IN ('CLEARED','OWNED')`).
- **Remediation:** Expose `publishEligible` in `/v1/admin/dashboard`, display it as the primary KPI ("Publish-eligible questions"), and show `Approved (unverified)` separately so operators cannot mistakenly assume content is ready for live exams.

#### `ADM-004` — `ErrorBoundary` wraps `<Routes>` instead of inside `<Layout>`, destroying navigation on crash
- **Severity:** P1
- **Files:** [`apps/admin/src/main.tsx:96-147`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/main.tsx#L96-L147), [`apps/admin/src/components/ErrorBoundary.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/components/ErrorBoundary.tsx)
- **Evidence:** [`admin-compete-1440.png`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/screenshots/before/admin-compete-1440.png) shows a blank full-screen error card with no sidebar/header despite the message claiming *"The rest of the admin console is unaffected."*
- **Root Cause:** `<ErrorBoundary resetKey={location.pathname}>` wraps `<Routes>`, unmounting `<Layout />` whenever any lazy page throws during render.
- **Remediation:** Move `<ErrorBoundary resetKey={location.pathname}>` inside `Layout.tsx` around `<PageAccess />` (keeping a lightweight outer fallback only for shell crashes).

#### `ADM-005` — Broken `<label htmlFor>` association on `<DraftNumberInput>` and composite `<Field>` controls
- **Severity:** P1
- **Files:**
  - Root helper: [`apps/admin/src/components/ui.tsx:50-56`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/components/ui.tsx#L50-L56) (`SINGLE_FIELD_CONTROLS` omits `DraftNumberInput`)
  - Live-flagged routes:
    - [`TournamentEditor.tsx:590-609`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/TournamentEditor.tsx#L590-L609) (`/tournaments/new` & `/tournaments/:id` — 2 unlabeled inputs each)
    - [`Store.tsx:1927-1945`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Store.tsx#L1927-L1945) (`/store/series/new` & `/store/series/:id` — `<Input>` nested inside `<div className="space-y-2">` inside `<Field>`)
    - [`Notifications.tsx:103-109`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Notifications.tsx#L103-L109) (`/notifications` & `/announcements` — `<Textarea>` paired with `<label>` CSV upload inside single `<Field>`)
    - [`BusinessIntelligence.tsx:248`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/BusinessIntelligence.tsx#L248) (`/business` — bare `<Select value={timeWindow}>` with no `<Field>` or `aria-label`; same pattern at lines 340, 451)
  - Additional pages with `<Field><DraftNumberInput>` in source (**31 total occurrences across 10 page files**): `Cms.tsx` (2), `Duels.tsx` (3), `Import.tsx` (1), `QuestionAnalytics.tsx` (2), `QuestionEnrichment.tsx` (3), `Settings.tsx` (1), `Support.tsx` (1), `Taxonomy.tsx` (5), `TournamentEditor.tsx` (5), `Wallet.tsx` (8).
- **Remediation:** Add `DraftNumberInput` to `SINGLE_FIELD_CONTROLS` in `ui.tsx` and forward `id`, `aria-describedby`, `aria-invalid` into its `<input>`. Move secondary upload buttons outside `<Field>` in `Store.tsx` and `Notifications.tsx`. Add `aria-label="Time window"` to all `timeWindow` `<Select>` elements in `BusinessIntelligence.tsx`.

#### `ADM-006` — `UserIntelligence` top route displays `[unmatched]` (53 hits) and mixes admin API calls into live activity
- **Severity:** P1
- **Files:** [`apps/api/src/admin/request-monitor.ts:32`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/request-monitor.ts#L32), [`apps/admin/src/pages/UserIntelligence.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/UserIntelligence.tsx)
- **Evidence:** [`admin-users_intelligence-1440.png`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/screenshots/before/admin-users_intelligence-1440.png) shows `TOP ROUTE: [unmatched]` (`53 hits (5m)`) and `Live Route Activity (Last 5m)` filled with `/v1/admin/taxonomy`, `/v1/admin/tests`, `/v1/admin/tournaments`, `/v1/admin/questions` while `ACTIVE USERS (5M): 0`, `TOTAL APP DWELL (24H): 0s`.
- **Root Cause:** `request-monitor.ts:32` buckets any request where `typeof req.route?.path !== 'string'` (preflight, 404, middleware) as `[unmatched]`, and fails to separate `/v1/admin/*` operator traffic from student app traffic.
- **Remediation:** Exclude `/v1/admin/*` and `OPTIONS`/health/404 requests from student route activity metrics (or add an explicit `App vs Admin API` toggle), normalize unmatched paths cleanly, and verify real mobile telemetry populates dwell/click leaderboards.

#### `ADM-007` — Admin JWT `accessToken` and `refreshToken` persisted in `localStorage` with mixed `credentials: 'include'`
- **Severity:** P1
- **Files:** [`apps/admin/src/lib/api.ts:19,92,113,147`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/lib/api.ts#L19)
- **Root Cause:** Full `AdminSession` (both `accessToken` and `refreshToken`) is stored in `localStorage` under `tw_admin_session`, while `fetchWithTimeout` also sets `credentials: 'include'`. Any XSS script can exfiltrate both admin tokens for arbitrary role escalation.
- **Remediation:** Move admin refresh token (and ideally session token) to `HttpOnly; Secure; SameSite=Strict` cookies with CSRF protection, keeping at most a short-lived in-memory access token. Keep strict CSP headers on the admin origin.

#### `ADM-008` — Incomplete payment provider filters and dead third-party provider union types in `PaymentOperations.tsx`
- **Severity:** P1
- **Files:** [`apps/admin/src/pages/PaymentOperations.tsx:34,740-741,855`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/PaymentOperations.tsx#L34)
- **Root Cause:** Line 34 declares unsupported provider literals (`'stripe' | 'paypal' | 'bank_transfer' | 'crypto'`), while the Settlements (`L740-741`) and Refunds (`L855`) dropdowns only allow `RAZORPAY` and `MOCK`, omitting `PAYTM` and `MANUAL_UPI` which are active options in [`Settings.tsx:125`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Settings.tsx#L125) and [`Finance.tsx`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/screenshots/before/admin-finance-1440.png).
- **Remediation:** Source provider enums from `@testwise/shared`, remove dead `stripe`/`paypal`/`bank_transfer`/`crypto` literals, and expose `MANUAL_UPI` and `PAYTM` filters across Payment Operations.

#### `ADM-009` — RBAC coupling, dead route guard, and narrow optimistic concurrency coverage
- **Severity:** P1
- **Files:** [`apps/admin/src/components/Layout.tsx:163-190`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/components/Layout.tsx#L163-L190), [`apps/admin/src/pages/Admins.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Admins.tsx), mutating pages across `apps/admin/src/pages/`
- **Details:**
  - **Optimistic concurrency (`expectedVersion`):** Only **3 of 36 pages** pass `expectedVersion` (`CompeteAdmin.tsx` ×14, `PetStudio.tsx` ×3, `Settings.tsx` ×2). All other mutating pages (`Duels.tsx`, `PaidDuels.tsx`, `Store.tsx`, `Cms.tsx`, `Taxonomy.tsx`, `TestEditor.tsx`, `TournamentEditor.tsx`, `QuestionEditor.tsx`, `Wallet.tsx`, `Finance.tsx`, `Results.tsx`) perform last-write-wins mutations without conflict detection.
  - **Duplicate route regex:** `Layout.tsx:188-189` repeats `/^\/payments\/.*/` immediately after `/^\/payments(\/|$)/`.
  - **Permission coupling:** `/cms` is gated on `tournament.read` instead of a dedicated `cms.read` permission; `Admins.tsx` relies purely on `Layout.tsx` + backend (no in-page `can('admins.manage')` guards).
  - **Note (verified clean):** Cross-domain queries in `Cms.tsx:1029,1034`, `Store.tsx:289`, and `Notifications.tsx:47` properly guard with `enabled: can(...)`.
- **Remediation:** Add `expectedVersion` (or ETag/`updatedAt` preconditions) to high-contention financial/content/tournament editors, remove duplicate `/^\/payments\/.*/`, consider a dedicated `cms.read` permission, and add in-page `can()` guards on `Admins.tsx`.

#### `ADM-010` — 23 blocking native `window.confirm()` / `window.prompt()` calls across 12 files (including irreversible financial actions)
- **Severity:** P1
- **Files (exact lines):**
  - `StakeDuelCategoriesManager.tsx:141` (`confirm`)
  - `Admins.tsx:39` (`confirm` on `<Select onChange>` role change)
  - `CompeteAdmin.tsx:1660,1719` (`confirm` room cancel + refund)
  - `Duels.tsx:179` (`confirm` delete bot persona)
  - `IncidentResponse.tsx:257,303` (`confirm` delete runbook / alert rule)
  - `Notifications.tsx:160` (`confirm` blast notification to all students)
  - `PaidDuels.tsx:541,797` (`confirm` close/cancel duel), **`PaidDuels.tsx:715` (`window.prompt` rename room)**
  - `Results.tsx:232,249,264` (`confirm` tie refund, finalize results, credit cash prizes to wallets!)
  - `SecurityDashboard.tsx:247,279` (`confirm` delete rate limit / WAF rule)
  - `Store.tsx:439,783` (`confirm` delete collection / discount event)
  - `Support.tsx:142,183` (`confirm` **permanently anonymize student**, delete FAQ)
  - `TestEditor.tsx:279`, `TournamentEditor.tsx:796`, `Wallet.tsx:337` (`confirm` delete test/tournament/unissued codes)
- **Root Cause:** Native browser dialogs bypass dark-mode theming, keyboard focus traps, audit reason entry, and automation reliability. For financial/GDPR actions (`Results.tsx`, `Support.tsx`, `CompeteAdmin.tsx`), they prevent operators from entering a mandatory reason or reviewing impact totals.
- **Remediation:** Replace all 23 native dialogs with an accessible `<ConfirmDialog>` built on `Modal` (`ui.tsx`), requiring typed/reason confirmation for irreversible money credits, refunds, account anonymization, and mass notifications.

---

### P2 — Medium Severity

#### `ADM-011` — Missing `<h1>` on `/monitoring` (and other tabbed pages) during initial loading
- **Severity:** P2
- **Files:** [`apps/admin/src/pages/ApiMonitoring.tsx:344-352`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/ApiMonitoring.tsx#L344-L352), [`BusinessIntelligence.tsx:241-243`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/BusinessIntelligence.tsx#L241-L243)
- **Evidence:** [`admin-monitoring-1440.png`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/screenshots/before/admin-monitoring-1440.png) rendered `h1Count: 0` with only `"Loading live API metrics…"` beneath the tab bar.
- **Remediation:** Always render `<PageHeader>` above the query conditional so landmark hierarchy (`<h1>`), context, and refresh controls stay visible during loading/error states.

#### `ADM-012` — Heading level skips (`h1` → `h3`) on 6 routes
- **Severity:** P2
- **Evidence:** Live browser audit recorded `headingSkips: 1` on `/payments`, `/duels`, `/users/intelligence`, `/security` (light & dark), `/business`, and `/incidents`.
- **Remediation:** Ensure section cards/subheadings inside those pages use `<h2>` before `<h3>` (or render via `<Card title="...">` which emits `<h2>`).

#### `ADM-013` — Unstyled bright white OS scrollbars on dark sidebar and main viewport
- **Severity:** P2
- **Files:** [`apps/admin/src/components/Layout.tsx:229,349`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/components/Layout.tsx#L229), [`apps/admin/src/index.css:136-143`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/index.css#L136-L143)
- **Evidence:** [`admin-dashboard-1440.png`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/screenshots/before/admin-dashboard-1440.png) and [`admin-dashboard-dark-1440.png`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/screenshots/before/admin-dashboard-dark-1440.png) display stark bright white Chromium scrollbars running along the dark `#1f2937` sidebar and dark viewport.
- **Remediation:** Add `color-scheme: dark; scrollbar-width: thin; scrollbar-color: #475569 transparent;` on the dark `<aside>`/`<nav>` and match root scrollbar colors to `var(--tw-border)` in `index.css`.

#### `ADM-014` — `Tournaments` table clips the `Results` action column at `1440px`
- **Severity:** P2
- **Files:** [`apps/admin/src/pages/Tournaments.tsx:319-399`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Tournaments.tsx#L319-L399), [`apps/admin/src/components/ui.tsx:319`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/components/ui.tsx#L319)
- **Evidence:** [`admin-tournaments-1440.png`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/screenshots/before/admin-tournaments-1440.png) renders a horizontal scrollbar with the rightmost link visibly truncated as `Result`.
- **Remediation:** Tighten horizontal cell padding, remove `min-w-max` where responsive wrapping works, or make the `Results` column sticky-right with compact header labeling (`Actions`).

#### `ADM-015` — Pet Studio `Render size preview` `<Select>` clips `"Studio Reference (192px)"`
- **Severity:** P2
- **Files:** [`apps/admin/src/pages/PetStudio.tsx:620-622`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/PetStudio.tsx#L620-L622)
- **Evidence:** [`admin-pet_studio-1440.png`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/screenshots/before/admin-pet_studio-1440.png) clips the option text to `Studio Reference (192p`.
- **Remediation:** Remove `max-w-[200px]` or widen to `min-w-[230px]` / `max-w-xs` to accommodate full option labels plus chevron padding (`pr-9`).

#### `ADM-016` — Dashboard `"Good afternoon, Super"` greeting, unbalanced 4+2 KPI grid, and wrong `Gift` icon for Revenue
- **Severity:** P2
- **Files:** [`apps/admin/src/pages/Dashboard.tsx:48,122-129`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Dashboard.tsx#L48)
- **Evidence:** [`admin-dashboard-1440.png`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/screenshots/before/admin-dashboard-1440.png) shows:
  1. `name.split(' ')[0]` turns `Super Admin` into **`Good afternoon, Super`**.
  2. 6 stat cards in `lg:grid-cols-4` leave 2 orphaned empty slots on row 2.
  3. Revenue card uses `icon={Gift}` instead of `IndianRupee` / `Banknote`.
- **Remediation:** Use `lg:grid-cols-3` (clean 3×2 grid) or `xl:grid-cols-6`, change Revenue icon to `IndianRupee` (or `Banknote`), and use the full display name when the first token is generic (`Super`, `Admin`, `Test`).

#### `ADM-017` — Question Bank displays two identical stacked gray `UNVERIFIED` badges & wraps header buttons awkwardly
- **Severity:** P2
- **Files:** [`apps/admin/src/pages/Questions.tsx:1837-1840`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Questions.tsx#L1837-L1840)
- **Evidence:** [`admin-questions-1440.png`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/screenshots/before/admin-questions-1440.png) shows each row displaying `APPROVED` followed by two identical gray `UNVERIFIED` pills (one for `contentVerified: false`, one for `licenceStatus: 'UNVERIFIED'`). Above the KPI bar, 6 secondary buttons sit on row 1 with primary `+ New Question` orphaned on row 2.
- **Remediation:** Disambiguate pill labels (`Content: Unverified` / `Licence: Unverified` or compact iconography with distinct colors) and group secondary links under a compact toolbar/overflow menu so `+ New Question` stays anchored top-right.

#### `ADM-018` — Duels & Bots repeated `10% fee` badge styling & off-brand violet/purple controls
- **Severity:** P2
- **Files:** [`apps/admin/src/components/StakeDuelCategoriesManager.tsx:92-94`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/components/StakeDuelCategoriesManager.tsx#L92-L94), [`apps/admin/src/components/PaidBotControls.tsx:174,261,281,309`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/components/PaidBotControls.tsx#L174), [`apps/admin/src/pages/PaidDuels.tsx:452,848`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/PaidDuels.tsx#L452)
- **Evidence:** [`admin-duels-1440.png`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/screenshots/before/admin-duels-1440.png) shows `10% fee` amber chips repeated across every category card (`#1`, `#2`, `#3`) alongside saturated `violet-600` slider/100% pill and purple icon/badge styling diverging from Testwise's amber/ink palette. *(Note: the code emits one `10% fee` badge per category card; when wrapped below the metadata row it visually repeats as a badge row on cards #1–#3.)*
- **Remediation:** Consolidate category fee text into a subtle tabular metadata line (highlight only non-default overrides) and align `PaidBotControls` / `PaidDuels` active controls with Testwise amber/slate tokens.

#### `ADM-019` — Missing favicon returns HTTP `404` on `/login`
- **Severity:** P2
- **Files:** [`apps/admin/index.html`](file:///home/unknown/Desktop/projects/testwise/apps/admin/index.html) (`apps/admin/public/` is empty)
- **Evidence:** Live browser audit recorded `404 http://127.0.0.1:5180/favicon.ico` on `/login`.
- **Remediation:** Add SVG/ICO brand favicon under `apps/admin/public/` and link it in `index.html`.

#### `ADM-020` — Widespread sub-44px interactive targets on dense editor and table pages
- **Severity:** P2
- **Evidence:** Live browser audit (`1440px` + `320px`) reported heavy `sub44Targets` / `tinyTargets`:
  - `/store/series/:id`: **123** sub-44px targets
  - `/tests/:id`: **92** sub-44px targets
  - `/tests`: **62** tiny & sub-44px targets
  - `/cms`: **40** sub-44px targets
  - `/questions`: **26** sub-44px targets
  - `/tournaments/:id`: **17** sub-44px targets
  - `/tournaments`: **5** tiny, **16** sub-44px targets
  - `/duels`: **2** tiny, **14** sub-44px targets
  - `/store`: **5** tiny & sub-44px targets
  - `/questions/new`, `/questions/:id`, `/tournaments/new`: **6** sub-44px targets each
  *(Baseline `tinyTargets: 1` on every authenticated route corresponds to the `1×1` `sr-only` skip link in `Layout.tsx:348` and is acceptable.)*
- **Remediation:** Enforce `min-h-11` (`44px`) on table row checkboxes/links/icon buttons, segmented pills, and inline action buttons (or increase row hit-area padding).

#### `ADM-021` — Security Dashboard OWASP widget shows slow plain-text loader & verify A06/A09/A10 coverage
- **Severity:** P2
- **Files:** [`apps/admin/src/pages/SecurityDashboard.tsx:480-514`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/SecurityDashboard.tsx#L480-L514)
- **Evidence:** [`admin-security-1440.png`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/screenshots/before/admin-security-1440.png) rendered plain text `"Checking compliance…"` while resolving; [`admin-security-dark-1440.png`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/screenshots/before/admin-security-dark-1440.png) shows `A01`, `A02`, `A03`, `A04`, `A05`, `A07`, `A08` above the fold — `A06` is visibly skipped between `A05` and `A07`!
- **Remediation:** Verify `/v1/admin/enterprise/security/owasp-status` returns all 10 categories (`A01`–`A10`) without silent omissions (or explicitly annotate `N/A` / `Pending` for A06/A09/A10), and replace raw loading text with compact skeleton rows.

#### `ADM-022` — Inconsistent loading/error recovery (`QueryNotice` missing on 7 major pages)
- **Severity:** P2
- **Files:** `CompeteAdmin.tsx` (4 Q, 14 M, **0** `QueryNotice`, 4 `ErrorBox`), `PaidDuels.tsx` (3 Q, 7 M, **0** `QueryNotice`), `PetStudio.tsx` (4 Q, 2 M, **0** `QueryNotice`), `QuestionEditor.tsx` (3 Q, 8 M, **0** `QueryNotice`), `QuestionEnrichment.tsx` (8 M, **0** `QueryNotice`), `QuestionQueues.tsx` (5 M, **0** `QueryNotice`), `Settings.tsx` (2 Q, 3 M, **0** `QueryNotice`), `Dashboard.tsx` (custom text fallback, no inline retry button inside attention card).
- **Remediation:** Standardize all query-backed sections on `<QueryNotice>` with retry and surface mutation errors right beside each trigger action (especially in `CompeteAdmin.tsx`, where 14 mutations share only 4 `<ErrorBox>` nodes).

---

### P3 — Low / Polish & Maintainability

#### `ADM-023` — 136 Impeccable design-system advisories (105 font-size, 31 color)
- **Severity:** P3
- **Evidence:** [`impeccable-detect-admin.json`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/evidence/impeccable-detect-admin.json)
  - `design-system-font-size` (**105**): `11px` ×62, `10px` ×32, `9px` ×9, `8px` ×2. Top offenders: `PaidDuels.tsx` (17), `NotebookConfigEditor.tsx` (16), `TournamentEditor.tsx` (8), `Proctoring.tsx` (7), `Store.tsx` (6), `Users.tsx` (5), `Notifications.tsx` (4).
  - `design-system-color` (**31**): `index.css` (17), `ApiMonitoring.tsx` (4), `BusinessIntelligence.tsx` (2), `Cms.tsx` (2), `Duels.tsx` (2), `PaidDuels.tsx` (2), `DuelSettingsCompeteCard.tsx` (1), `ProgressionConfigEditor.tsx` (1).
- **Remediation:** Raise sub-11px micro-text (`8px`, `9px`, `10px`) to `11px`/`12px` minimum for legibility and consolidate raw hex literals into `@theme` / CSS variables in `index.css`.

#### `ADM-024` — 11 monolithic page files (>1,000 lines each)
- **Severity:** P3
- **Files:** `QuestionEditor.tsx` (**5,458**), `PetStudio.tsx` (**3,405**), `Taxonomy.tsx` (**2,835**), `Questions.tsx` (**2,418**), `QuestionEnrichment.tsx` (**2,280**), `UserIntelligence.tsx` (**2,088**), `Import.tsx` (**2,087**), `PaidDuels.tsx` (**2,063**), `Store.tsx` (**2,036**), `QuestionQueues.tsx` (**1,857**), `CompeteAdmin.tsx` (**1,741**).
- **Remediation:** Split tab panels, modals, and DTO/hook layers into focused sub-modules under `apps/admin/src/features/<domain>/` incrementally as fixes land.

#### `ADM-025` — Ambiguous `"Collective Bot Model & Psychology Trainer"` title in Pet Studio
- **Severity:** P3
- **Files:** [`apps/admin/src/pages/PetStudio.tsx:1587`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/PetStudio.tsx#L1587)
- **Remediation:** Rename to `"Collective Companion Policy & Psychology Trainer"` so operators do not confuse the Twi/Pet recommendation bandit with Duel Bot personas.

#### `ADM-026` — Hardcoded `example.com` placeholders and missing mismatch drilldown link
- **Severity:** P3
- **Files:** `Cms.tsx:1291`, `Store.tsx:1284,1933`, `Notifications.tsx:104`, `Wallet.tsx:48`, `Layout.tsx:188-189`.
- **Remediation:** Replace `example.com` URL/email examples with neutral format hints (e.g. `https://cdn.testwise.in/...` or `student@domain`), remove duplicate `/^\/payments\/.*/`, and link `Wallet.tsx:48` directly to ledger reconciliation.

---

## 4. Cross-Cutting Audits

### 4.1 RBAC Matrix Summary (Frontend Guard vs Backend Decorators)
- **18 distinct permissions** referenced across `Layout.tsx` `NAV` and `PAGE_PERMISSIONS`: `admins.manage`, `analytics.read`, `audit.read`, `config.read`, `content.read`, `content.write`, `dashboard.view`, `exports.read`, `finance.read`, `incidents.read`, `monitoring.read`, `payments.read`, `proctor.view`, `security.read`, `store.write`, `support.read`, `tournament.read`, `tournament.write`, `users.read`, `wallet.read`.
- **Verified Backend Enforcement:** All 22 inspected admin controllers apply `@Permission`/`@RequirePermission` guards matching the above enum (`admin-ops`, `admin`, `enterprise-*`, `ai`, `app-config`, `catalog`, `cms`, `compete-admin`, `duels`, `notifications`, `pet`, `proctoring`, `import-jobs`, `questions`, `referral`, `tournaments`, `wallet`).
- **Notable Gaps:**
  - `Cms.tsx` has no dedicated `cms.read` permission (reuses `tournament.read` for read access, `cms.write` for writes).
  - `Admins.tsx` omits in-page `can('admins.manage')` button guards (relies on `Layout.tsx` + backend).
  - `Layout.tsx:188-189` duplicates `/^\/payments\/.*/` after `/^\/payments(\/|$)/`.

### 4.2 Hardcoded Defaults, Missing CRUD & Mock/Legacy Artifacts
- **No `console.log` / `TODO` / `FIXME` / `HACK` comments** found across `apps/admin/src/pages/*.tsx`.
- **Mock/legacy payment UI leakage:** `PaymentOperations.tsx:34` includes `stripe`, `paypal`, `bank_transfer`, `crypto`; settlement/refund filters omit `PAYTM` and `MANUAL_UPI`.
- **Missing dedicated admin route:** `PaidDuels.tsx` is embedded inside `Duels.tsx` (acceptable, documented via `paid-duels.md`); no standalone deep-link URL query parameter sync for tabs (`?tab=free|coin`, `?tab=redemptions|rewards|...`), making bookmarking/sharing specific tabs impossible across `Duels`, `Wallet`, `Finance`, `Store`, `PetStudio`, `SecurityDashboard`, `UserIntelligence`, `ApiMonitoring`, `BusinessIntelligence`, `PaymentOperations`.
- **Hardcoded client-side fallback defaults:** `ProgressionBadges.tsx` and `ProgressionConfigEditor.tsx` fall back to `CONFIG_REGISTRY['gamification.progression'].default`, which triggered `ADM-001` under stale Vite dep bundling; `PaidDuels.tsx:892,895,917` defaults `platformFeePercent` to `10` when category omits it (should match backend default from config registry).

### 4.3 Live Browser Perf & Viewport Summary
- **Dark-mode checks (1440px):** `/`, `/questions`, `/finance`, `/security` rendered cleanly with no crashes or horizontal overflow; dark scrollbars (`ADM-013`) remain bright white.
- **Mobile 320×740 checks:** `/`, `/questions`, `/wallet` rendered with `overflow: false` (`scrollWidth: 320`); `/compete` crashed identically (`ADM-001`).
- **404 fallback route (`/missing-page-check`):** Rendered cleanly (`h1Count: 1`, no console/network errors).
- **FCP range (working routes):** `228ms` (`/wallet` 320px) – `1,152ms` (`/login` 1440px). Note `/monitoring` finished page ready with `Loading live API metrics…` still visible (`ADM-011`).

---

## 5. Route & Page Connectivity Matrix (All 48 Leaf Routes / 36 Page Files)

| # | Route(s) | Page File | Report | Guard (`Layout.tsx`) | Live Check | Score | Key Findings |
|---:|---|---|---|---|---|---|---|
| 1 | `/` | `Dashboard.tsx` | [`dashboard.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/dashboard.md) | `dashboard.view` | Pass (1440 L/D, 320) | 72/100 | `ADM-003`, `ADM-013`, `ADM-016`, `ADM-022` |
| 2 | `/login` *(+ unauth)* | `Login.tsx` | [`login.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/login.md) | Public / redirect | Pass w/ 404 favicon | 85/100 | `ADM-007`, `ADM-019` |
| 3 | `/questions` | `Questions.tsx` | [`questions.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/questions.md) | `content.read` | Pass (1440 L/D, 320) | 74/100 | `ADM-003`, `ADM-017`, `ADM-020`, `ADM-024` |
| 4–5 | `/questions/new`, `/questions/:id` | `QuestionEditor.tsx` | [`question-editor.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/question-editor.md) | `content.write` / `content.read` | Pass (both) | 76/100 | `ADM-009`, `ADM-020`, `ADM-022`, `ADM-024` |
| 6 | `/questions/import` | `Import.tsx` | [`import.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/import.md) | `content.write` | Pass | 80/100 | `ADM-005`, `ADM-024` |
| 7 | `/questions/queues` | `QuestionQueues.tsx` | [`question-queues.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/question-queues.md) | `content.read` | Pass | 78/100 | `ADM-022`, `ADM-024` |
| 8 | `/questions/enrichment` | `QuestionEnrichment.tsx` | [`question-enrichment.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/question-enrichment.md) | `content.read` | Pass | 76/100 | `ADM-005`, `ADM-022`, `ADM-024` |
| 9 | `/questions/analytics` | `QuestionAnalytics.tsx` | [`question-analytics.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/question-analytics.md) | `content.read` | Pass | 84/100 | `ADM-005` |
| 10 | `/taxonomy` | `Taxonomy.tsx` | [`taxonomy.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/taxonomy.md) | `content.read` | Pass | 78/100 | `ADM-005`, `ADM-009`, `ADM-024` |
| 11 | `/tournaments` | `Tournaments.tsx` | [`tournaments.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/tournaments.md) | `tournament.read` | Pass | 74/100 | `ADM-014`, `ADM-020` |
| 12–13 | `/tournaments/new`, `/tournaments/:id` | `TournamentEditor.tsx` | [`tournament-editor.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/tournament-editor.md) | `tournament.write` / `tournament.read` | Unlabeled (2 each) | 70/100 | `ADM-005`, `ADM-009`, `ADM-010`, `ADM-020`, `ADM-023` |
| 14 | `/tournaments/:id/results` | `Results.tsx` | [`results.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/results.md) | `tournament.read` | Pass | 72/100 | `ADM-009`, `ADM-010` |
| 15 | `/tests` | `Tests.tsx` | [`tests.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/tests.md) | `content.read` | Pass (62 tiny) | 76/100 | `ADM-020` |
| 16–17 | `/tests/new`, `/tests/:id` | `TestEditor.tsx` | [`test-editor.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/test-editor.md) | `content.write` / `content.read` | Pass (92 sub44) | 72/100 | `ADM-009`, `ADM-010`, `ADM-020` |
| 18–20 | `/store`, `/store/series/new`, `/store/series/:id` | `Store.tsx` | [`store.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/store.md) | `content.read` / `store.write` | Unlabeled (1 each on series) | 68/100 | `ADM-005`, `ADM-009`, `ADM-010`, `ADM-020`, `ADM-023`, `ADM-024`, `ADM-026` |
| 21–22 | `/finance`, `/finance/orders/:id` | `Finance.tsx` | [`finance.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/finance.md) | `finance.read` | Pass (1440 L/D; `:id` untested live) | 84/100 | `ADM-009` |
| 23 | `/wallet` | `Wallet.tsx` | [`wallet.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/wallet.md) | `wallet.read` | Live mismatch alert | 60/100 | `ADM-002`, `ADM-005`, `ADM-009`, `ADM-010`, `ADM-026` |
| 24 | `/proctoring` | `Proctoring.tsx` | [`proctoring.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/proctoring.md) | `proctor.view` | Pass | 84/100 | `ADM-023` |
| 25–26 | `/support`, `/support/tickets/:id` | `Support.tsx` | [`support.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/support.md) | `support.read` | Pass (`/support`; `:id` untested live) | 76/100 | `ADM-005`, `ADM-010` |
| 27–28 | `/notifications`, `/announcements` | `Notifications.tsx` | [`notifications.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/notifications.md) | `support.read` | Unlabeled (1 each) | 72/100 | `ADM-005`, `ADM-010`, `ADM-023`, `ADM-026` |
| 29 | `/duels` | `Duels.tsx` | [`duels.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/duels.md) | `tournament.read` | Pass w/ h-skip | 70/100 | `ADM-005`, `ADM-009`, `ADM-010`, `ADM-012`, `ADM-018`, `ADM-020` |
| — | *(embedded in `/duels`)* | `PaidDuels.tsx` | [`paid-duels.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/paid-duels.md) | `tournament.read` / `.write` | Mounted in `/duels` | 66/100 | `ADM-009`, `ADM-010`, `ADM-018`, `ADM-022`, `ADM-023`, `ADM-024` |
| 30 | `/compete` | `CompeteAdmin.tsx` | [`compete-admin.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/compete-admin.md) | `analytics.read` | **CRASH** (1440 & 320) | 25/100 | `ADM-001`, `ADM-004`, `ADM-010`, `ADM-022`, `ADM-024` |
| 31 | `/cms` | `Cms.tsx` | [`cms.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/cms.md) | `tournament.read` | Pass (40 sub44) | 74/100 | `ADM-005`, `ADM-009`, `ADM-020`, `ADM-026` |
| 32 | `/users` | `Users.tsx` | [`users.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/users.md) | `users.read` | **CRASH** (1440) | 30/100 | `ADM-001`, `ADM-004`, `ADM-023` |
| 33 | `/pet-studio` | `PetStudio.tsx` | [`pet-studio.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/pet-studio.md) | `config.read` | Pass w/ clipped select | 74/100 | `ADM-015`, `ADM-022`, `ADM-024`, `ADM-025` |
| 34 | `/settings` | `Settings.tsx` | [`settings.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/settings.md) | `config.read` | **CRASH** (1440) | 30/100 | `ADM-001`, `ADM-004`, `ADM-005`, `ADM-022` |
| 35 | `/admins` | `Admins.tsx` | [`admins.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/admins.md) | `admins.manage` | Pass | 80/100 | `ADM-009`, `ADM-010` |
| 36 | `/audit` | `Audit.tsx` | [`audit.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/audit.md) | `audit.read` | Pass | 88/100 | `ADM-013` |
| 37 | `/security` | `SecurityDashboard.tsx` | [`security-dashboard.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/security-dashboard.md) | `security.read` | Pass (1440 L/D) | 74/100 | `ADM-010`, `ADM-012`, `ADM-021` |
| 38 | `/users/intelligence` | `UserIntelligence.tsx` | [`user-intelligence.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/user-intelligence.md) | `analytics.read` | `[unmatched]` top route | 66/100 | `ADM-006`, `ADM-012`, `ADM-024` |
| 39 | `/monitoring` | `ApiMonitoring.tsx` | [`api-monitoring.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/api-monitoring.md) | `monitoring.read` | Missing `<h1>` (loading) | 72/100 | `ADM-011`, `ADM-023` |
| 40 | `/business` | `BusinessIntelligence.tsx` | [`business-intelligence.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/business-intelligence.md) | `analytics.read` | Unlabeled (1), h-skip | 72/100 | `ADM-005`, `ADM-011`, `ADM-012`, `ADM-023` |
| 41–44 | `/incidents`, `/runbooks`, `/maintenance`, `/alerts` | `IncidentResponse.tsx` | [`incident-response.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/incident-response.md) | `incidents.read` | Pass (all 4) | 76/100 | `ADM-010`, `ADM-012` |
| 45–46 | `/exports`, `/gdpr` | `DataExport.tsx` | [`data-export.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/data-export.md) | `exports.read` | Pass (both) | 86/100 | `ADM-013` |
| 47 | `/payments` | `PaymentOperations.tsx` | [`payment-operations.md`](file:///home/unknown/Desktop/projects/testwise/docs/production-audit/pages/admin/payment-operations.md) | `payments.read` | Pass w/ h-skip | 70/100 | `ADM-008`, `ADM-009`, `ADM-012` |
| 48 | `*` *(404 fallback)* | Inline in `main.tsx:145` | *(covered here)* | Authenticated | Pass (`/missing-page-check`) | 85/100 | Clean 404 copy; add `<Link to="/">` button |

---

## 6. Recommended Remediation Sequence

1. **Immediate (`P0`):**
   - Fix Vite workspace optimization (`apps/admin/vite.config.ts`) + defensive defaults in `ProgressionBadges.tsx` & `ProgressionConfigEditor.tsx` (`ADM-001`).
   - Resolve `₹0` ledger vs `₹120` coins outstanding mismatch in coin issuance / seed paths + enhance `Wallet.tsx:47-48` alert (`ADM-002`).
2. **Release-Gating (`P1`):**
   - Move `<ErrorBoundary>` inside `Layout.tsx` (`ADM-004`).
   - Switch `Dashboard.tsx:125` to `publishEligible` (`ADM-003`).
   - Support `DraftNumberInput` in `ui.tsx` `Field` + fix composite fields in `Store.tsx`, `Notifications.tsx`, `BusinessIntelligence.tsx` (`ADM-005`).
   - Exclude `/v1/admin/*` and unmatched requests from student telemetry in `request-monitor.ts:32` (`ADM-006`).
   - Migrate admin session tokens from `localStorage` to HttpOnly cookies (`ADM-007`).
   - Clean up `PaymentOperations.tsx` provider filters/types (`ADM-008`) & remove duplicate `/^\/payments\/.*/` (`ADM-009`).
   - Replace all 23 `window.confirm`/`window.prompt` calls with accessible `<ConfirmDialog>` modals (`ADM-010`).
3. **Quality & Craft (`P2`–`P3`):**
   - Persistent `<PageHeader>` on `ApiMonitoring`/`BusinessIntelligence` (`ADM-011`), fix 6 heading skips (`ADM-012`), dark scrollbar styling (`ADM-013`), `Tournaments` column sizing (`ADM-014`), `PetStudio` select width (`ADM-015`), `Dashboard` greeting/grid/icon (`ADM-016`), `Questions` disambiguated badges (`ADM-017`), `Duels` brand palette (`ADM-018`), favicon (`ADM-019`), sub-44px hit targets (`ADM-020`), OWASP A06/A09/A10 contract check (`ADM-021`), `QueryNotice` consistency (`ADM-022`), Impeccable typography/color tokens (`ADM-023`), modularize >1k-line files (`ADM-024`), copy polish (`ADM-025`, `ADM-026`).
