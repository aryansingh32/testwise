# Page Doc: Dashboard (`Dashboard.tsx`)

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree

---

## 1. Scope & Investigation Methodology

Full line-by-line review of `apps/admin/src/pages/Dashboard.tsx` and its backing handler `AdminController.dashboard` in `apps/api/src/admin/admin.controller.ts`.

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/admin/src/pages/Dashboard.tsx` | 191 | 1-191 |
| `apps/api/src/admin/admin.controller.ts` | 511 | 146-203 |
| `apps/admin/src/components/Layout.tsx` | 354 | 56, 150 |
| `packages/shared/src/permissions.ts` | 81 | 46-77 |

---

## 3. Actual Implementation & Detailed Functionality

**Status**: `IMPLEMENTED_SOURCE_VERIFIED` · **Confidence**: `HIGH`

- **Route & Guard**: `/` (`index`), sidebar `"Dashboard"`, gated by `dashboard.view` (granted to **all 9 `AdminRole`s**, `permissions.ts:46-77`).
- **Query (`Dashboard.tsx:45-49`)**: Polls `GET /v1/admin/dashboard` every 30 seconds (`refetchInterval: 30_000`) plus manual `Refresh` action showing `en-IN` update timestamp.
- **UI Sections**:
  1. **Needs your attention (`Dashboard.tsx:57-66,91-112`)**: Renders non-zero action items permitted by `can(x.perm)`:
     - `questions.IN_REVIEW` → `/questions?status=IN_REVIEW` (`content.read`)
     - `needsAttention.openProctorFlags` → `/proctoring` (`proctor.view`)
     - `finance.pendingRefunds` → `/finance` (`finance.read`)
     - `support.openTickets` → `/support` (`support.read`)
     - `needsAttention.pendingRedemptions` → `/wallet` (`wallet.read`)
  2. **Quick actions (`Dashboard.tsx:68-74,114-122`)**: Links gated by `content.write` (Add question, Upload questions, Create test), `tournament.write` (Plan tournament), `notify.send` (Send notification).
  3. **6 KPI Stat Cards (`Dashboard.tsx:124-131`)**:
     - `Writing a test now` (`liveAttempts`, unlinked)
     - `Students` (`users.total`, `newLast7Days`, links to `/users` if `users.read`)
     - `Questions ready to use` (`APPROVED` count + total questions, links to `/questions` if `content.read`)
     - `Tests & series live` (`publishedTests · publishedSeries`, links to `/tests` if `content.read`)
     - `Open tournaments` (`REG_OPEN + SCHEDULED + LIVE`, subtext `${confirmedRegistrations} registrations · ${DRAFT} drafts`, links to `/tournaments` if `tournament.read`)
     - `Revenue` (`formatRupees(netRevenuePaise)` + `ordersLast24h`, links to `/finance` if `finance.read`)
  4. **Question library by exam (`Dashboard.tsx:134-149`)**: Horizontal percentage bars for top 10 exams sorted descending by `APPROVED` count (`Manage` link → `/taxonomy`).
  5. **Upcoming tournaments (`Dashboard.tsx:151-169`)**: Up to 5 `SCHEDULED | REG_OPEN | REG_CLOSED | LIVE` tournaments ordered by `startsAt ASC` (`_count.registrations / maxParticipants`).
  6. **Question review status (`Dashboard.tsx:172-188`)**: 5 clickable cards (`DRAFT`, `IN_REVIEW`, `APPROVED`, `REJECTED`, `RETIRED`) → `/questions?status=...` (non-clickable divs if `!can('content.read')`).

---

## 4. Backend Data Pipeline (`admin.controller.ts:148-202`)

Runs 3 `Promise.all` query batches across Prisma tables: `user`, `question`, `tournament`, `registration`, `banner`, `ledgerEntry` (`PLATFORM_REVENUE`), `refund` (`REQUESTED | APPROVED`), `supportTicket` (`OPEN`), `attempt` (`IN_PROGRESS`), `order` (`PAID` last 24h), `proctorFlag` (`OPEN`), `redemption` (`PENDING`), `test` (`PUBLISHED`), `testSeries` (`PUBLISHED`), `exam`.

---

## 5. Edge Cases, Failure Handling & Findings

- **Permission Leak / Over-Broad Exposure (`ADM-008`, `PARTIALLY_IMPLEMENTED`, Confidence: `HIGH`)**: Backend `GET /v1/admin/dashboard` checks only `Permission.DASHBOARD_VIEW` and returns financial metrics (`netRevenuePaise`, `pendingRefunds`), student totals, support queue counts, and proctor flags to ALL 9 roles. Frontend hides navigation links on some KPIs (`can('finance.read')`, etc.) while still rendering the raw KPI numbers (e.g., `Revenue`, `Students`) for every role!
- **Unused Payload Field**: `activeBanners` (`admin.controller.ts:199`) is returned in JSON but never rendered in `Dashboard.tsx`.
- **Error Handling**: Displays inline `<ErrorBox error={error} />` while rendering graceful fallback messages in cards; skeletons animate only during initial load (`isLoading`).

---

## 6. Related Documents

- [ADMIN-DASHBOARDS.md](../ADMIN-DASHBOARDS.md)
- [ADMIN-PERMISSIONS.md](../ADMIN-PERMISSIONS.md)
