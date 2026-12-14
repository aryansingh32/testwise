# Disconnect, Reconnect, Abandonment & Crash Recovery

- **Title:** Disconnect Handling, State Recovery, Heartbeats & Escrow Refund Sweeps
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document traces how both competitive subsystems handle network drops, socket disconnects, client backgrounding, mid-match reloads, single-worker crashes, and orphaned payment locks across mobile clients and backend sweeps.

### Source Files Inspected

- `apps/api/src/duels/{duels.gateway.ts (1–892), paid-duels.service.ts (1–467), paid-economy.spec.ts (1–103)}`
- `apps/api/src/tournaments/tournaments.service.ts` (1–459/459)
- `apps/api/src/attempts/attempts.service.ts` (1–807/807)
- `apps/api/src/proctoring/{proctoring.service.ts (1–799), proctoring.gateway.ts (1–101), heartbeat.spec.ts (1–47)}`
- `apps/mobile/src/{app/duels/play.tsx (1–426), lib/duelSocket.ts (1–30), lib/proctor/useProctoring.ts (1–354), lib/proctor/useProctoring.web.ts (1–364), app/exam/[attemptId].tsx (1–849)}`
- `deploy/oracle/docker-compose.yml` (1–142/142)

---

## 2. Actual Implementation Description

| Scenario | Recovery Mechanism | Timeout / Interval | Economic / Match Outcome | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Duel Transient Socket Drop** | Client reconnects to `/duels` (`duelSocket.ts`), emits `duel:state` -> server `sendState()` resyncs round/timer | Round timer continues on server (`worker`) | Match continues seamlessly unless round/match finishes (`DUEL_STATE`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Duel Explicit Back / Exit** | `duels/play.tsx:177` emits `duel:forfeit` (`duels.gateway.ts:712-723`) | Immediate | Opponent score forced above forfeiter -> settles as **LOSS** (`CMP-009`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Duel Unhandled Stale Match** | Gateway marks `Duel.status = 'ABANDONED'` (`duels.gateway.ts:131`); 5s `PaidDuelsService.sweep()` runs `cancelRoom()` (`paid-duels.service.ts:384-388`) | 15 min stale duel + 5s room sweeper | Paid stakes **refunded** to human(s) & bot (`CMP-009`) | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Paid Waiting Room Timeout** | 5s `PaidDuelsService.sweep()` (`job:paid-duels-sweep`) OR `takeSeat()` reclaim (`paid-duels.service.ts:179`) | `waitingUntil` deadline / 5s sweep | Room reopened/cancelled; `playerA` entry refunded idempotently | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Proctored Exam Network Drop** | `/proctor` WS `hb` every `heartbeatSeconds` (`10s`); `15s` `job:proctor-offline` calls `flagOffline()` | `15s` sweeper (`heartbeat.spec.ts`) | Session marked offline / flagged; client reconnects & resumes `Attempt` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Tournament Window End Lag** | `TournamentsService.autoAdvance()` waits `endsAt + exam.integrity.gracePeriodSeconds` before `endLive()` | `5s` ticker (`job:tournament-lifecycle`) | Open `Attempt` records auto-submitted cleanly after grace window | `IMPLEMENTED_SOURCE_VERIFIED` |

---

## 3. Detailed Recovery Mechanics

### 1v1 Duels Disconnect & State Resync

1. **Client Reconnect (`duels/play.tsx`, `lib/duelSocket.ts:1-30`, `en.ts:669`):**
   - When Socket.IO drops, UI displays `"Connection lost. Reconnecting…"`.
   - Upon reconnect to `worker`, `DuelsGateway` identifies `userId` from JWT handshake (`afterInit` auth) and looks up `this.userDuel`. Calling `duel:state` triggers `sendState()` (`duels.gateway.ts`), restoring current question `i`, remaining seconds, and cumulative scores.
2. **Paid Room Disconnect Before Match Start (`duels.gateway.ts:280-415`, `paid-duels.service.ts`):**
   - If `playerA` disconnects while `WAITING`, `this.online.has(r.playerAId)` evaluates `false`, so `fillPaidRoomsWithBots()` **will not** spawn a bot against an offline human.
   - `playerA` may explicitly exit via `POST /v1/duels/paid/rooms/:id/leave` (`paid-duels.service.ts:190-200`), or let `sweep()` expire the `waitingUntil` timestamp and refund via `wallet.refundDuelEntry`.
3. **Asymmetric Forfeit vs. Abandonment Outcomes (`CMP-009`):**
   - **Intentional Quit (`duel:forfeit`):** Forces `scores[other] >= scores[quitter] + 1` and calls `finish()`, so a `PAID` duel settles in the opponent's favor (forfeiter loses entry stake).
   - **15-Minute Abandonment / Worker Restart:** Sets `Duel.status = 'ABANDONED'` (`duels.gateway.ts:131`). `PaidDuelsService.sweep()` (`paid-duels.service.ts:384-388`) detects `ABANDONED` rooms and runs `cancelRoom()`, **refunding** escrowed coins rather than awarding a win! Note: if `worker` restarts cleanly (`stop_grace_period: 40s` in `docker-compose.yml:27`), volatile `this.live` matches in RAM disappear (`CMP-010`) and become orphaned `ACTIVE` rooms until cleared via admin cancel or abandonment sweep.

### Tournaments & Proctored Exams Recovery

1. **Exam Progress Preservation (`/exam/[attemptId].tsx`, `AttemptsService`):**
   - Answers are persisted per selection/navigation to the server, allowing recovery after app kill/reconnect while the tournament remains `LIVE` (plus `gracePeriodSeconds`).
   - Note unproctored background rule (`CMP-008`): `POST /v1/attempts/:id/events` (`attempts.service.ts:500-510`) counts `APP_BACKGROUND` events and auto-submits if `exam.integrity.autoSubmitAfterBackgroundCount > 0`.
2. **Proctor Heartbeat & Re-Attestation Recovery (`proctoring.service.ts`, `useProctoring.ts:147`, `useProctoring.web.ts:287-298`):**
   - Student client emits `/proctor` `hb` events (`heartbeat.spec.ts`); server replies with `{ reattestDue }`.
   - **`CMP-012` Error Swallowing:** On native mobile (`useProctoring.ts:147`), if periodic re-attestation (`POST /v1/proctor/attempts/:id/reattest`) throws a network or Play Integrity / App Attest error, the catch block swallows it silently and retries on the next heartbeat `reattestDue` trigger. On web (`useProctoring.web.ts:287-298`), `reattestDue` is completely ignored.

---

## 4. Related Documents

- [1v1 Duels System](./DUELS.md)
- [Lobbies & Rooms](./LOBBIES-AND-ROOMS.md)
- [Competition Settlement](./COMPETITION-SETTLEMENT.md)
- [Proctoring & Anti-Cheat](./PROCTORING-AND-ANTI-CHEAT.md)
