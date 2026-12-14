# Admin Panel, RBAC & Enterprise Operations AI Context (`apps/admin`)

- **Scope:** Vite 7 + React 19 SPA (`35` page files under `apps/admin/src/pages/`, `47` `<Route>` entries in `apps/admin/src/main.tsx`, `15` components in `src/components/`, `7` modules in `src/lib/` & `src/hooks/`, `33` sidebar links across `9` groups in `Layout.tsx`).
- **RBAC:** `9` `AdminRole`s × `36` `Permission` keys (`packages/shared/src/permissions.ts:3-81`; `ANALYTICS_WRITE` is unused; `AdminAuthGuard` queries PostgreSQL on every request).
- **Deep Docs:** [ADMIN-OVERVIEW.md](../admin/ADMIN-OVERVIEW.md) · [COMPLETE-ADMIN-ROUTES.md](../admin/COMPLETE-ADMIN-ROUTES.md) · [ADMIN-CONTROL-INVENTORY.md](../admin/ADMIN-CONTROL-INVENTORY.md) · [ADMIN-TO-RUNTIME-MATRIX.md](../admin/ADMIN-TO-RUNTIME-MATRIX.md) · [ADMIN-API-MATRIX.md](../admin/ADMIN-API-MATRIX.md)

---

## 1. Critical Routing, RBAC & UI Pitfalls (`ADM-*`, `UX-*`, `A11Y-*`)

1. **`PageAccess` Regex Ordering Bug (`ADM-001`, `Layout.tsx:159,168`):** `[/^\/users(\/|$)/, 'users.read']` matches `/users/intelligence` **before** `[/^\/users\/intelligence(\/|$)/, 'analytics.read']`. Roles with `analytics.read` but without `users.read` (`INCIDENT_COMMANDER`) see `"User Intelligence"` in the sidebar yet get blocked on navigation.
2. **Broken `?tab=errors` Cross-Link (`ADM-002`, `QB-002`, `Questions.tsx:1132`):** Open Error Reports KPI links to `/questions/queues?tab=errors`, while `QuestionQueues.tsx` expects `tab=reports` and falls back to `'verification'`.
3. **Silent Crash Under Partial Question DTOs (`UX-004`, `Questions.tsx:1578`):** `q.options.some(...)` throws if `q.options` is omitted or undefined, triggering React `ErrorBoundary`.
4. **Dead WebSocket Client Hook (`API-008`, `src/hooks/useWebSocket.ts`):** `180` lines targeting `/ws` (`0` backend `/ws` gateways exist). Live proctoring uses `/proctor` Socket.IO directly inside `Proctoring.tsx`.
5. **Controller Guard Quirks (`API-009`, `SEC-009`, `ADM-007`):**
   - `BusinessIntelligence.tsx` triggers `/monitoring/slo-burn-rate` (`MONITORING_READ`) and `/incidents/experiments` while only gated on `analytics.read` (`403` for `DATA_OFFICER` / `FRAUD`).
   - `AdminCmsController` GET routes require `TOURNAMENT_READ`; `POST /v1/admin/client-telemetry` has `@UseGuards(AdminAuthGuard)` without `@RequirePermission`.
6. **Admin Build & Accessibility State:** `vite build` succeeds (`0`) with large chunks (`index` `767.83 kB`, `LiveProctorVideo` `613.82 kB`, `PERF-007`). Static `impeccable detect` flagged `77` items (`50` `<12px` font size, `27` colors), and `QuestionEditor` contains `14` targets `<44px` (`9` `<24px`, `A11Y-002`). Zero Jest/Vitest/lint scripts exist in `apps/admin/package.json`.

---

## 2. Admin-to-Runtime Wiring Gaps (`ADM-005..032`, `QB-*`, `FIN-*`)

- **Dead `AppConfig` Subfields (`ADM-009`, `ADM-019`):** `payments.gateway.{upiEnabled, cardsEnabled, netbankingEnabled}`, `policy.age.minorHideRealName`, `features.flags.hindiContent`, `wallet.settings.{topUpCoinsPerRupee, withdrawalCoinValuePaise}`, and `crm.copy.{home, store}` have **zero** runtime consumers. Note `wallet.settings.automaticCoinGrantsEnabled` also unexpectedly gates CoinPack bonus coins & Referral commissions (`ADM-019`).
- **Publication Gate Bypass (`ADM-013`, `QB-003`, `QB-013`):** `TestEditor` and `TestsService.setStatus('PUBLISHED')` check `status === 'APPROVED'` only (ignoring `publishEligible`). `AiEnrichmentService` key-dispute leaves `publishEligible: true` while clearing `contentVerified`. `QuestionEditor` guards review actions on `CONTENT_WRITE` instead of `CONTENT_REVIEW` (`ARCH-003`) and skips `QuestionAsset` creation on edits (`QB-009`).
- **Paid Duels Stealth Bot Override (`ADM-009`, `SEC-001`):** `duels.bots.knowsAnswers` is overridden to `true` inside `DuelsGateway` for all `PAID` rooms regardless of saved config, while `PaidDuels.tsx` is embedded inside `Duels.tsx` (unrouted standalone).
- **Manual-Only Enterprise Automation (`API-005`, `ADM-005/006/017/018/020..030`):**
  - `ApiMonitoring` custom Dashboards tab uses mock data (`ADM-005`) and `topErrors` is blank because `RequestLog.responseBody` is always `null` (`ADM-006`).
  - `AlertRule`, `Runbook.autoExecute`, `ScheduledExport`, `DataRetentionPolicy`, `verifyCoinIntegrity` (capped `take: 2000`), and `runFraudScan` run **only** on manual button clicks (`0` cron schedulers).
  - `Settlement`, `Chargeback`, and `RefundWorkflow` in `PaymentOperations.tsx` lack Razorpay webhook sync and bypass dual-approval `> ₹500`.
  - `Audit.tsx` dropdown omits `20+` audited entities (`ADM-031`), `Users.tsx` reads mismatched Pet counters (`ADM-028`), and `UserIntelligence` Session Replay lacks an interval timer (`ADM-029`).
- **Docker Build Dependency (`PetStudio.tsx`):** `PetStudio.tsx` imports mobile sprite assets from `apps/mobile/assets/pet/...`, which `deploy/oracle/Dockerfile` currently excludes from the container image (`DEP-01`).
