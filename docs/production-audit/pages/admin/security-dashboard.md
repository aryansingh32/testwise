# Admin Page Audit — `SecurityDashboard.tsx`

- **File:** [`apps/admin/src/pages/SecurityDashboard.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/SecurityDashboard.tsx) (1,595 lines; exports: `SecurityDashboard`)
- **Route(s):** `/security`
- **Route Guard (`Layout.tsx`):** `security.read`
- **In-Page `can()` Checks:** `security.write`
- **Status:** Pass (1440 L/D)
- **Score:** **74/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/security` | `1440×900` | OK | `1` | `1` | `0` | `1` / `1` | `332ms` | `0` / `0` |
| `/security` | `1440×900` | OK | `1` | `1` | `0` | `1` / `1` | `328ms` | `0` / `0` |

## Interactive Controls & State Handling
- **Controls:** 7 tabs (Overview, IP Blocks, Device Bans, Rate Limits, WAF Rules, Fraud Alerts, OWASP Top 10), Refresh, WAF Sandbox test modal, Verify Coin Integrity button, Global Threat Map, OWASP compliance list, CRUD modals for blocks/bans/limits/WAF.
- **Queries / Mutations:** `8` `useQuery` · `0` `useMutation` · `9` `QueryNotice` · `16` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `0` reference(s)
- **Native `window.confirm`/`prompt` Lines:** `L247`, `L279`
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `0` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **0** advisory item(s)

## API Endpoints Called
- `/v1/admin/enterprise/security/blocked-devices`
- `/v1/admin/enterprise/security/blocked-devices/${encodeURIComponent`
- `/v1/admin/enterprise/security/blocked-ips`
- `/v1/admin/enterprise/security/blocked-ips/${encodeURIComponent`
- `/v1/admin/enterprise/security/coin-integrity`
- `/v1/admin/enterprise/security/coin-integrity/verify`
- `/v1/admin/enterprise/security/fraud-alerts`
- `/v1/admin/enterprise/security/fraud-alerts/${encodeURIComponent`
- `/v1/admin/enterprise/security/fraud-alerts/scan`
- `/v1/admin/enterprise/security/live`
- `/v1/admin/enterprise/security/owasp-status`
- `/v1/admin/enterprise/security/rate-limits`
- `/v1/admin/enterprise/security/rate-limits/${encodeURIComponent`
- `/v1/admin/enterprise/security/waf-rules`
- `/v1/admin/enterprise/security/waf-rules/${encodeURIComponent`
- `/v1/admin/enterprise/security/waf-rules/test`
- `/v1/auth/login`
- `/v1/search`

## Issues Identified
- **P1 (`ADM-010`):** `SecurityDashboard.tsx:247,279` use native `window.confirm()` to delete rate limit and WAF rules.
- **P2 (`ADM-012`):** Live audit detected `headingSkips: 1` (both light and dark modes).
- **P2 (`ADM-021`):** Light screenshot `admin-security-1440.png` showed slow raw `"Checking compliance…"` text (`L514`); dark screenshot `admin-security-dark-1440.png` rendered `A01–A05, A07, A08` above fold — `A06` is visibly missing between `A05` and `A07` (verify backend returns all 10 categories).

## Required Fixes
- [ ] Replace native `window.confirm` with `<ConfirmDialog>` and fix heading skip.
- [ ] Verify `/v1/admin/enterprise/security/owasp-status` includes `A06`, `A09`, `A10` (or displays explicit status) and render skeleton rows instead of raw text.
