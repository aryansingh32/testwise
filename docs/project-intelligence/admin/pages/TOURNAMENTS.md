# Page Doc: Tournaments (`Tournaments.tsx`)

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree

---

## 1. Scope & Investigation Methodology

Line-by-line review of `apps/admin/src/pages/Tournaments.tsx` and list endpoint in `apps/api/src/tournaments/tournaments.controller.ts`.

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/admin/src/pages/Tournaments.tsx` | 64 | 1-64 |
| `apps/api/src/tournaments/tournaments.controller.ts` | 76 | 30-40 |

---

## 3. Actual Implementation & Controls

**Status**: `IMPLEMENTED_SOURCE_VERIFIED` · **Confidence**: `HIGH`

- **Route & Guards**: `/tournaments`, UI + API guarded by `tournament.read` (`SUPER_ADMIN`, `OPERATIONS`, `CONTENT`, `FINANCE`, `FRAUD`, `SUPPORT`). `"New tournament"` CTA (`/tournaments/new`) gated by `can('tournament.write')` (`SUPER_ADMIN`, `OPERATIONS`).
- **Search & Filter Controls (`Tournaments.tsx:10-35`)**:
  - `SearchBar` (`q`: searches title or slug),
  - `status` dropdown: `All statuses`, `DRAFT`, `SCHEDULED`, `REG_OPEN`, `REG_CLOSED`, `LIVE`, `IN_REVIEW`, `FINAL`, `CLOSED`, `CANCELLED` *(note: `REWARDS_APPROVED` is omitted from the filter dropdown even though `TournamentStatus` & `statusTone` support it!)*,
  - Calls `GET /v1/admin/tournaments?status=...&q=...`.
- **Table Columns (`:41-60`)**:
  - `Tournament`: Color swatch (`bannerColor`), `<Link to="/tournaments/:id">`, `featured` badge, exam name (`All exams`), `format`, `questionCount Qs / durationMinutes min`.
  - `Status`, `Starts` (`fmtDate`), `Entry` (`Free` or `formatRupees(entryFeePaise)`), `Registered` (`participantCount / maxParticipants`), `Reward` (`formatRupees(prizePoolPaise)` or `topRewardEn` or `rewardType`).

---

## 4. Known Limitations

- `REWARDS_APPROVED` exists in `TournamentStatus` (`ui.tsx:189`, `TournamentEditor.tsx:96`) but is missing from `Tournaments.tsx:33`'s status filter options (`PARTIALLY_IMPLEMENTED`).
- No pagination (`Pager`) is present on `TournamentsPage`; all matching tournaments return in one array.

---

## 5. Related Documents

- [TOURNAMENT-EDITOR.md](./TOURNAMENT-EDITOR.md)
- [RESULTS.md](./RESULTS.md)
- [COMPETITION-MANAGEMENT.md](../COMPETITION-MANAGEMENT.md)
