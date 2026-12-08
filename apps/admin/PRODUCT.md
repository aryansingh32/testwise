# Testwise Admin Console (`@testwise/admin`)

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Platform & SRE Operators:** Monitor API latency, errors, dependencies, and SLOs; manage custom dashboards, incident response, runbooks, maintenance windows, alert rules, and post-mortems.
- **Security & Trust Analysts:** Manage IP/CIDR blocks, device fingerprint bans, dynamic rate limits, WAF rules with test sandboxes, coin-ledger integrity verification, and fraud alert triage.
- **Growth & Product Analysts:** Inspect live user intelligence, per-user activity timelines, session replay, funnels, cohort retention, click/scroll heatmaps, and business intelligence.
- **Finance & Compliance Officers:** Reconcile settlements, review disputes and multi-step refunds, inspect PCI DSS checks, manage data exports, GDPR/CCPA requests, scheduled exports, and retention policies.
- **Content, Competition & Pet Studio Admins:** Curate question banks, tests, store test series & coupons, tournaments, paid coin duels, live proctoring, home screen CMS (carousel, video, overlays), and Pet Growth Studio (bilingual copy, campaigns, tutorials, A/B experiments, behavior rules, psychology profiling, collective learning trainer).

## Product Purpose

Serve as the internal operations, security, telemetry, proctoring, content, finance, and growth control center for the Testwise competitive-exam platform, enabling staff to inspect live platform state and perform audited administrative changes safely.

## Positioning

Combines operational telemetry, trust/finance auditing, assessment authoring, and live student companion configuration in one role-gated web console directly backed by the Testwise API.

## Operating Context

Admin web application built with React, React Router (`BrowserRouter`), TanStack Query, and Tailwind CSS v4 (`src/main.tsx`, `src/index.css`). Routes cover Dashboard (`/`), Question Bank & Import (`/questions*`, `/taxonomy`), Tests & Tournaments (`/tests*`, `/tournaments*`), Store (`/store*`), Finance & Wallet (`/finance*`, `/wallet`, `/payments`), Support & Notifications (`/support*`, `/notifications`), Users & User Intelligence (`/users`, `/users/intelligence`, `/business`), Security, Monitoring & Incidents (`/security`, `/monitoring`, `/incidents`, `/runbooks`, `/maintenance`, `/alerts`), Exports/GDPR (`/exports`, `/gdpr`), Duels, CMS, Proctoring, and Pet Studio (`/pet-studio`).

## Capabilities and Constraints

- Operate Mode discipline: every screen exists to inspect live data or execute an audited action; zero placeholder metrics or silent disabled stubs.
- Optimistic concurrency (`expectedVersion`), explicit confirmation dialogs for destructive actions, redacted secrets in settings, and bearer-authenticated API requests.
- Strictly separated from student accounts and public unauthenticated endpoints (`403`/redaction enforced at API boundary).

## Evidence on Hand

- `src/main.tsx`: lazy-loaded Admin route tree and React Query client configuration.
- `src/index.css` & `src/components/ui.tsx`: Tailwind v4 theme variables (`--tw-*`), accessible form fields, tabular numeric classes, and dark-theme overrides.
- `src/pages/PetStudio.tsx`, `src/pages/UserIntelligence.tsx`, `src/pages/Users.tsx`: implemented Pet Growth Studio, User Intelligence, and user audit modules.

## Product Principles

1. **Operate Mode Discipline:** Prioritize clarity, high-contrast scanability, and exact numbers over decorative prose.
2. **Server-Authoritative & Audited:** Enforce role authorization, version locking, and audit logging on sensitive mutations.
3. **Real Telemetry & Visual Clarity:** Surface real database metrics, time-on-page analytics, heatmaps, and crisp empty states without synthetic placeholders.
