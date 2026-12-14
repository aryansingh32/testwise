# Page Doc: Tournament Results (`Results.tsx`)

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree

---

## 1. Scope & Investigation Methodology

Full line-by-line review of `apps/admin/src/pages/Results.tsx` and `AdminResultsController` in `apps/api/src/admin/admin-ops.controller.ts`.

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/admin/src/pages/Results.tsx` | 293 | 1-293 |
| `apps/api/src/admin/admin-ops.controller.ts` | 500 | 344-396 (`AdminResultsController`) |

---

## 3. Actual Implementation & Controls

**Status**: `IMPLEMENTED_SOURCE_VERIFIED` · **Confidence**: `HIGH`

- **Route & Multi-Permission Guards**: `/tournaments/:id/results`.
  - Read (`GET /v1/admin/results/:id`, `GET .../attempts/:attemptId/proctor-events`): `TOURNAMENT_READ`.
  - Scoring / moderation (`generate`, `finalize`, `reopen`, `action`, `warn`): `RESULTS_WRITE` (`SUPER_ADMIN`, `OPERATIONS`, `FRAUD`).
  - Reward payouts (`POST /v1/admin/results/:id/rewards`): `FINANCE_WRITE` (`SUPER_ADMIN`, `FINANCE`).
- **Auto-Refresh**: Polls results every 15 seconds (`refetchInterval: 15_000`) and open attempt proctor-event inspector every 10 seconds (`:44,53`).
- **Workflow & Controls**:
  1. **Lifecycle Actions (`:160-172`)**: During `IN_REVIEW`, buttons generate/rebuild provisional results (`/generate`) and finalize results (`/finalize` with `confirm()`, generating public verification link `${API_BASE}/verify/${verifyCode}`). During `FINAL`, `Reopen for corrections` (`/reopen`) opens a mandatory reason modal (disallowed once rewards are approved).
  2. **Bulk Reward Settlement Bar (`:174-182`)**: Appears when tournament status is `['FINAL', 'REWARDS_APPROVED', 'CLOSED']`, user has `finance.write`, and `>= 1` non-`NONE` entries are checked: `Approve rewards` (`APPROVE`), `Mark paid / delivered` (`MARK_PAID` + `payoutRef`), `Pay as wallet coins` (`PAY_COINS`), `Withhold` (`WITHHOLD` + `reason`).
  3. **Active Attempts Card (`:185-192`)**: Lists in-progress attempts with `Review signals` modal (shows device telemetry, timestamps, risk points, JSON meta, and `Send student warning` button posting `/attempts/:attemptId/warn`).
  4. **Ranked Entries Table (`:194-222`)**: Shows rank, student, adjusted score, accuracy, duration, integrity summary (excluding `APP_FOREGROUND` and showing `RISK_POINTS` separately), reward amount/status/payoutRef, `Review signals`, and (during `IN_REVIEW` + `results.write`) `Adjust` (float marks delta + reason), `Disqualify`, or `Reinstate`. Every score/DQ action opens a reason modal and generates a new provisional `ResultVersion` (`Version history` card `:224-228`).

---

## 4. Known Limitations

- **Checkbox Guard vs Status**: Reward checkboxes appear whenever `final === true` (`FINAL | REWARDS_APPROVED | CLOSED`) and `e.rewardStatus !== 'NONE'` (`:200`), relying on server `ResultsService.rewards()` to reject invalid state transitions or zero-eligible selections (showing `No eligible rows changed...` banner at `:89`).

---

## 5. Related Documents

- [TOURNAMENT-EDITOR.md](./TOURNAMENT-EDITOR.md)
- [PROCTORING.md](./PROCTORING.md)
- [COMPETITION-MANAGEMENT.md](../COMPETITION-MANAGEMENT.md)
