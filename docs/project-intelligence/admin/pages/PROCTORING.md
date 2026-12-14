# Page Doc: Proctoring (`Proctoring.tsx` & `LiveProctorVideo.tsx`)

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree

---

## 1. Scope & Investigation Methodology

Full line-by-line review of `apps/admin/src/pages/Proctoring.tsx`, `apps/admin/src/components/LiveProctorVideo.tsx`, and `AdminProctorController` (`apps/api/src/proctoring/proctoring.controller.ts`).

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/admin/src/pages/Proctoring.tsx` | 653 | 1-653 |
| `apps/admin/src/components/LiveProctorVideo.tsx` | 113 | 1-113 |
| `apps/api/src/proctoring/proctoring.controller.ts` | 280 | 125-280 |

---

## 3. Actual Implementation & Controls

**Status**: `IMPLEMENTED_SOURCE_VERIFIED` · **Confidence**: `HIGH`

- **Route & Guards**: `/proctoring`, UI gated by `proctor.view` (`SUPER_ADMIN`, `OPERATIONS`, `FRAUD`); enforcement actions (`flag review`, `warn`, `terminate`, `block`, `reinstate`, `disqualify`, `ban-device`, `lift`, `analyse`, `flags` POST, `evidence` capture) gated by `proctor.act` (`SUPER_ADMIN`, `FRAUD`).
- **Real-Time Socket & Polling (`Proctoring.tsx:34-90`)**:
  - Socket.IO connection to `${API_BASE}/proctor` (WebSocket transport, bearer token `{ token, admin: true }`), subscribing to `{ scope }` (`all | practice | test:<id> | <tournamentId>`).
  - Auto-selects the first tournament with active sessions or `LIVE` status on initial load (`:85-90`).
  - Live-patches session trust/snapshots and invalidates flag/overview queries; raises toast alerts for incoming `HIGH`/`CRITICAL` flags.
- **3 Tabs + Scope Selector (`:115-146`)**:
  1. **`live` (`LiveWall`, `:168-281`)**: Polls `/v1/admin/proctor/sessions` every 20s; filters by status (`ACTIVE | ENDED | TERMINATED`) and admin-only `trustBand` (`LOW | REVIEW | OK`); toggles persisted `wall` (compact high-density grid with browser Fullscreen API) vs `cards` layout via `localStorage['tw_proctor_view']`.
  2. **`flags` (`FlagsQueue`, `:344-373`)**: Polls `/v1/admin/proctor/flags` every 20s filtered by status (`OPEN | CONFIRMED | DISMISSED`), severity, and all `PROCTOR_FLAG_TYPES`; renders image/audio evidence and `Confirm`/`Dismiss` buttons (`POST /flags/:id/review`).
  3. **`bans` (`BannedDevices`, `:627-653`)**: Lists hashed banned devices (`GET /banned-devices`) with `Lift ban` (`POST /banned-devices/:id/lift`).
- **Session Investigation Drawer (`SessionDrawer`, `:375-621`)**:
  - Polls `/v1/admin/proctor/sessions/:id` every 15s (`Esc` closes when no child modal is open).
  - **Camera & Voice (`LiveProctorVideo.tsx`)**: For `LIVE` + `ACTIVE` sessions when `overview.liveConfigured === true`, calls `POST /sessions/:id/live`, renders LiveKit `Room` remote camera + screen-share video + audio tracks, captures JPEG frames from `<video>` canvas to `POST /sessions/:id/evidence`, and posts `/live/stop` on close.
  - **Screen Mirror & Consent/Device Signals**: Shows online status, app foreground/background state, question progress, device integrity badges (rooted, emulator, USB debugging, accessibility/remote apps, Play Integrity / App Attest, network speed, consent record, and snapshot filmstrip).
  - **8 Human Enforcement Actions (`proctor.act`)**: `Send warning` (with 5 quick presets), `Add observation` (`ADMIN_NOTE`), `End test`, `Block account`, `Reinstate attempt` (optional `1-240` min), `Disqualify`, `Ban device`, `Re-run answer analysis` (`POST /sessions/:id/analyse`).

---

## 4. Unused Backend Endpoints & Edge Cases

- `POST /v1/admin/proctor/analysis/tournaments/:tournamentId` and `POST /v1/admin/proctor/retention/run` (`proctoring.controller.ts:198,274`) + `GET /v1/admin/proctor/live/status` (`:268`, `liveConfigured` comes from `overview` instead) have no direct UI triggers in `Proctoring.tsx` (`BACKEND_ONLY` endpoints).
- `POST /sessions/:id/live` and `/live/stop` require only `Permission.PROCTOR_VIEW` (`proctoring.controller.ts:256,263`), enabling `OPERATIONS` (read-only on enforcement) to open live WebRTC monitoring streams, though `Capture evidence` stays gated behind `can('proctor.act')` (`LiveProctorVideo.tsx:105`).

---

## 5. Related Documents

- [COMPETITION-MANAGEMENT.md](../COMPETITION-MANAGEMENT.md)
- [SETTINGS.md](./SETTINGS.md) (`proctoring.policy`)
- [RESULTS.md](./RESULTS.md)
