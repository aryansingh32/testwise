# Admin Page Audit — `Settings.tsx`

- **File:** [`apps/admin/src/pages/Settings.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Settings.tsx) (855 lines; exports: `SettingsPage`)
- **Route(s):** `/settings`
- **Route Guard (`Layout.tsx`):** `config.read`
- **In-Page `can()` Checks:** `config.write`
- **Status:** **CRASH** (1440px)
- **Score:** **30/100**

## Live Browser Check (`live-browser-audit-admin-before.json`)
| Route | Viewport | Result | `h1` | H-Skips | Unlabeled | Tiny/Sub44 | FCP | Console/Net Err |
|---|---|---|---:|---:|---:|---|---:|---|
| `/settings` | `1440×900` | CRASH | `0` | `0` | `0` | `0` / `0` | `532ms` | `2` / `0` |

## Interactive Controls & State Handling
- **Controls:** Categorized registry editor for `CONFIG_REGISTRY` keys (including `CrmCopyEditor`, `NotebookConfigEditor`, `ProgressionConfigEditor`, payment gateway provider selector `MOCK|RAZORPAY|PAYTM`, manual UPI toggle), preview diff, version history & restore (`expectedVersion`).
- **Queries / Mutations:** `2` `useQuery` · `3` `useMutation` · `0` `QueryNotice` · `7` `ErrorBox`
- **Optimistic Concurrency (`expectedVersion`):** `2` reference(s)
- **Native `window.confirm`/`prompt` Lines:** None
- **`<Field><DraftNumberInput>` Unlabeled Pattern:** `1` occurrence(s)
- **Impeccable Advisories (`impeccable-detect-admin.json`):** **1** advisory item(s) (`design-system-font-size`: 1)

## API Endpoints Called
- `/v1/admin/config`
- `/v1/admin/config/${configKey}/history`
- `/v1/admin/config/${configKey}/restore`
- `/v1/admin/config/${entry.key}`
- `/v1/admin/config/${entry.key}/preview`
- `/v1/models`

## Issues Identified
- **P0 (`ADM-001`):** Crashes on load at `1440px` with `TypeError: Cannot read properties of undefined (reading 'default')` at `ProgressionConfigEditor.tsx:33` (runtime `26:66`) called from `Settings.tsx:579` due to stale Vite `optimizeDeps.include: ['@testwise/shared']`.
- **P1 (`ADM-004`):** Crash removes sidebar/header due to `<ErrorBoundary>` placement.
- **P1 (`ADM-005`):** `1` `<Field><DraftNumberInput>` occurrence loses `<label htmlFor>` association.
- **P2 (`ADM-022`):** `0` `QueryNotice` components.
- **P3 (`ADM-023`):** `1` Impeccable advisory (`+16` in `NotebookConfigEditor.tsx`, `+1` in `ProgressionConfigEditor.tsx`, `+1` in `CrmCopyEditor.tsx`, `+2` in `DuelSettingsCompeteCard.tsx`).

## Required Fixes
- [ ] Fix Vite `@testwise/shared` optimization cache + guard `CONFIG_REGISTRY['gamification.progression']` (`ADM-001`).
- [ ] Move `<ErrorBoundary>` inside `Layout.tsx`, add `QueryNotice`, and re-test all config sections live.
