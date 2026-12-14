# Competition Management: Tournaments, Duels, Proctoring & Results

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree

---

## 1. Scope & Investigation Methodology

Comprehensive verification of the entire Competition Management domain across Admin UI, shared components, NestJS controllers, WebSocket gateways, LiveKit integration, and runtime configuration hooks:
- **Tournaments** (`Tournaments.tsx`, `TournamentEditor.tsx`, `AudiencePicker.tsx`, `ProctorOptions.tsx`, `AdminTournamentsController`)
- **Free & Paid Coin Duels + Bot Simulation** (`Duels.tsx`, `PaidDuels.tsx`, `PaidBotControls.tsx`, `AdminDuelsController`, `AdminPaidDuelsController`, `DuelsService`, `DuelsGateway`)
- **Live & Automated Proctoring** (`Proctoring.tsx`, `LiveProctorVideo.tsx`, `AdminProctorController`, `ProctorController`)
- **Results Verification, Adjustments & Rewards** (`Results.tsx`, `AdminResultsController`)

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/admin/src/pages/Tournaments.tsx` | 64 | 1-64 |
| `apps/admin/src/pages/TournamentEditor.tsx` | 442 | 1-442 |
| `apps/admin/src/pages/Duels.tsx` | 231 | 1-231 |
| `apps/admin/src/pages/PaidDuels.tsx` | 158 | 1-158 |
| `apps/admin/src/components/PaidBotControls.tsx` | 655 | 1-655 |
| `apps/admin/src/pages/Proctoring.tsx` | 653 | 1-653 |
| `apps/admin/src/pages/Results.tsx` | 293 | 1-293 |
| `apps/admin/src/components/ProctorOptions.tsx` | 41 | 1-41 |
| `apps/admin/src/components/LiveProctorVideo.tsx` | 113 | 1-113 |
| `apps/admin/src/components/AudiencePicker.tsx` | 84 | 1-84 |
| `apps/api/src/tournaments/tournaments.controller.ts` | 76 | 1-76 |
| `apps/api/src/duels/duels.controller.ts` | 163 | 1-163 |
| `apps/api/src/duels/duels.gateway.ts` | 892 | 575-660 *(plus 1-892 prior inspection)* |
| `apps/api/src/duels/duels.service.ts` | 405 | 375-405 *(plus 1-405 prior inspection)* |
| `apps/api/src/proctoring/proctoring.controller.ts` | 280 | 1-50, 125-280 |
| `apps/api/src/admin/admin-ops.controller.ts` | 500 | 344-396 (`AdminResultsController`) |

---

## 3. Domain Architecture & Data Flow

```mermaid
flowchart LR
  subgraph Content["Pre-Event Setup"]
    Tests["Published Test (/tests/:id)"] --> TE["TournamentEditor (/tournaments/:id)"]
    TE -->|"ProctorMode + ProctorOptions"| ProcPolicy["AppConfig: proctoring.policy"]
    TE -->|"Paid / Cash check on publish"| MoneyPolicy["AppConfig: policy.money"]
  end
  subgraph LiveRun["Live Execution & Monitoring"]
    TE -->|"LIVE status + attempts"| ProctorUI["Proctoring (/proctoring) via /proctor Socket.IO"]
    ProctorUI -->|"Live camera & screen share"| LK["LiveKit WebRTC (livekit-client)"]
    DuelsUI["Duels (/duels) + PaidDuelsPanel"] -->|"Offers / Bots / Config"| DuelGW["DuelsGateway + AppConfig duels.paid / duels.bots"]
  end
  subgraph PostEvent["Scoring & Settlement"]
    TE -->|"IN_REVIEW -> FINAL"| ResUI["Results (/tournaments/:id/results)"]
    ResUI -->|"Approve / Mark Paid / Pay Coins / Withhold"| WalletLedger["Wallet & Double-Entry Ledger"]
  end
```

---

## 4. Subsystem Breakdown

### 4.1 Tournaments (`Tournaments.tsx`, `TournamentEditor.tsx`)
**Status**: `IMPLEMENTED_SOURCE_VERIFIED` · **Confidence**: `HIGH`
- **Read/Write Split**: `TOURNAMENT_READ` views list & editor; `TOURNAMENT_WRITE` creates, updates, duplicates, transitions (`DRAFT → SCHEDULED → REG_OPEN → REG_CLOSED → LIVE → IN_REVIEW → FINAL → REWARDS_APPROVED → CLOSED` or `CANCELLED`), and deletes drafts (`tournaments.controller.ts:30-76`).
- **Transparency Rule Disclosure (`TournamentEditor.tsx:139-141,402-414`)**: Editing a public tournament triggers `409` or `changedFields` rejection unless an EN/HI rule-change disclosure note (`summaryEn`, `summaryHi`) is supplied, creating a public `ruleChanges` entry.
- **Eligibility & Proctoring Inheritance**: Uses `AudiencePicker` (`EVERYONE | SCHOOL [classLevels] | EXAM [examIds]` + `minAge`/`maxAge` + `requiresVerifiedEmail`) and `ProctorOptionsEditor` (stores only per-tournament overrides relative to preset mode, while `proctoring.policy` remains the global kill switch).

### 4.2 Duels, Paid Coin Duels & Bots (`Duels.tsx`, `PaidDuels.tsx`, `PaidBotControls.tsx`)
**Status**: `PARTIALLY_IMPLEMENTED` · **Confidence**: `HIGH`
- **Permission Split Across One Page (`Duels.tsx:26-195`, `duels.controller.ts:64-163`)**:
  - Viewing `/duels`, duel stats, recent duels, bot personas, and paid duel offers requires only `tournament.read`.
  - Creating/pausing/closing paid duel batches or cancelling active paid rooms requires `tournament.write`.
  - Viewing/editing `PaidBotControls` (`duels.bots` + `duels.paid`) and mutating bot personas (`savePersona`, `topUpBot`, `topUpAllBots`, `deletePersona`) requires `config.read` / `config.write`! Thus `CONTENT` and `SUPPORT` can read `/duels` (`tournament.read`), `OPERATIONS` can edit paid offers (`tournament.write`) but sees `PaidBotControls` read-only (`config.read` only), and only `SUPER_ADMIN` can edit bot personas or `duels.bots` (`config.write`).
- **Bot Behavior Runtime Discrepancy (`ADM-009` — `duels.gateway.ts:605-615`)**:
  - Free ranked bot duels obey `bots.knowsAnswers` along with `accuracyEasy`/`Medium`/`Hard`.
  - **Paid coin duels (`mode === 'PAID'`) hardcode `knowsAnswers: true` (`duels.gateway.ts:607`)**, bypassing `duels.bots.knowsAnswers`, and additionally modulate answer correctness/speed according to `l.targetOutcome` (`HUMAN_WIN` forces a 60% miss override + 1.25x latency; `BOT_WIN` forces 95% correct + 0.75x latency, `:624-635`).
- **Dormant Bot Bankroll Accounting (`Duels.tsx:146-171`, `duels.service.ts:375`)**: Paid bots deduct entry coins and earn prize coins against `BotPersona.coinBalance`; at `0`, `paidDormant = true` disables them from paid matchmaking until topped up (`+500` single or `+1,000 All Bots`).

### 4.3 Proctoring (`Proctoring.tsx`, `LiveProctorVideo.tsx`)
**Status**: `IMPLEMENTED_SOURCE_VERIFIED` · **Confidence**: `HIGH`
- **Real-Time Transport (`Proctoring.tsx:34-71`)**: Connects Socket.IO to `${API_BASE}/proctor` using `{ token, admin: true }`, emits `watch { scope }` (`all | practice | test:<id> | <tournamentId>`), and patches TanStack Query caches in real time on `session:update`, `session:snapshot`, `flag:new` (raises bottom-right floating alert toasts for `HIGH`/`CRITICAL`), and `action:new`.
- **Live WebRTC & Evidence (`LiveProctorVideo.tsx:1-113`)**: Calls `POST /v1/admin/proctor/sessions/:id/live`, attaches to LiveKit camera + screen-share video/audio tracks (`livekit-client`), allows in-browser canvas frame capture posted to `/evidence` (`proctor.act`), and notifies the server via `/live/stop` on unmount. Note: `POST /live` and `/live/stop` only require `PROCTOR_VIEW` (`proctoring.controller.ts:256,263`)!
- **Human-in-the-Loop Enforcement (`Proctoring.tsx:512-621`, `proctoring.controller.ts:161-279`)**:
  - Admins with `proctor.act` (`SUPER_ADMIN`, `FRAUD`) can confirm/dismiss flags, send live warnings, log manual `ADMIN_NOTE` flags, terminate active attempts, reinstate attempts (with optional `1..240` extra minutes), disqualify tournament attempts, ban device attestation keys (`BannedDevice` + lift), block student accounts, and trigger answer-pattern collusion/timing re-analysis (`/analyse`).
  - Note: Backend exposes `POST /v1/admin/proctor/analysis/tournaments/:tournamentId` and `POST /v1/admin/proctor/retention/run` (`proctoring.controller.ts:198,274`), neither wired into `Proctoring.tsx` buttons!

### 4.4 Results & Rewards (`Results.tsx`)
**Status**: `IMPLEMENTED_SOURCE_VERIFIED` · **Confidence**: `HIGH`
- **Three-Role Separation (`admin-ops.controller.ts:344-396`, `Results.tsx:160-218`)**:
  - View results & proctor event inspection (`GET /v1/admin/results/:id`, `proctor-events`): `TOURNAMENT_READ`.
  - Generate provisional ranks, adjust marks (`ADJUST`), `DISQUALIFY`/`REINSTATE`, send live warning, `finalize`, `reopen`: `RESULTS_WRITE` (`SUPER_ADMIN`, `OPERATIONS`, `FRAUD`).
  - Bulk reward settlement (`APPROVE`, `MARK_PAID` with `payoutRef`, `PAY_COINS`, `WITHHOLD`): **`FINANCE_WRITE`** (`SUPER_ADMIN`, `FINANCE`).
- **Immutability & Ledger Flow**: Adjustments/disqualifications during `IN_REVIEW` mint a new `ResultVersion`; finalizing creates a verified `FINAL` snapshot + public `${API_BASE}/verify/:verifyCode` URL (`Results.tsx:148-155`). Reopening is blocked once rewards are approved (`Results.tsx:167`).

---

## 5. Related Documents

- [TOURNAMENTS.md](./pages/TOURNAMENTS.md) · [TOURNAMENT-EDITOR.md](./pages/TOURNAMENT-EDITOR.md)
- [DUELS.md](./pages/DUELS.md) · [PAID-DUELS.md](./pages/PAID-DUELS.md)
- [PROCTORING.md](./pages/PROCTORING.md) · [RESULTS.md](./pages/RESULTS.md)
- [FEATURE-FLAGS-AND-CONFIGURATION.md](./FEATURE-FLAGS-AND-CONFIGURATION.md)
