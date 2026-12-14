# Lobbies, Waiting Rooms & Preflight Gates

- **Title:** Lobbies, Waiting Rooms, Capacity & Preflight Controls
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document covers every pre-match waiting construct and room abstraction across Testwise: Paid Duel `DuelRoom` seats, Friend Duel challenge rooms, LiveKit streaming rooms (`ProctorSession.liveRoom`), Socket.IO room namespaces (`d:${duelId}`, `s:${sessionId}`), Tournament waitlists, and the mandatory pre-exam preflight gate (`/exam/check`).

### Source Files Inspected

- `apps/api/src/duels/paid-duels.service.ts` (1–467/467)
- `apps/api/src/duels/duels.gateway.ts` (1–892/892)
- `apps/api/src/duels/duels.service.ts` (1–405/405)
- `apps/api/src/tournaments/registrations.service.ts` (1–259/259)
- `apps/api/src/proctoring/{proctoring.service.ts (1–799), proctoring.gateway.ts (1–101), livekit.service.ts (1–36), attestation.service.ts (1–261)}`
- `apps/mobile/src/{app/exam/check.tsx (1–344), app/duels/play.tsx (1–426), components/CoinDuels.tsx (1–184), components/DuelHub.tsx (1–163), lib/proctor/*}`

---

## 2. Actual Implementation Description

| Construct | Scope / Owner | Backing Store | Capacity / Expiry | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Paid `DuelRoom`** | `PaidDuelsService` | Postgres `DuelRoom` (`OPEN`, `WAITING`, `ACTIVE`, etc.) | 2 seats (`playerAId`, `playerBId`); `waitingUntil` timeout + 5s `sweep()` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Duel Socket Room** | `DuelsGateway` (`/duels`) | In-memory Socket.IO room + `this.live` map | 2 players (or 1 human + 1 virtual bot) | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Friend Challenge Lobby** | `DuelsService` + `DuelsGateway` | Postgres `Duel` (`inviteCode`) + in-memory wait socket | Host waits on `challenge:wait`; guest connects via `challenge:join` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Tournament Cohort & Waitlist** | `RegistrationsService` | Postgres `TournamentRegistration` (`CONFIRMED`, `WAITLISTED`, `CANCELLED`) | Up to `maxParticipants`; excess auto-waitlisted & auto-promoted | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Exam Preflight Gate** | `ProctoringService.preflight()` + `/exam/check` | Postgres `ProctorSession` + Redis nonce (`300s` TTL) | Per-attempt; validates camera/mic, netcheck, attestation, device integrity | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Proctor Socket & LiveKit Rooms** | `ProctorGateway` (`/proctor`) + `LiveKitService` | Socket.IO rooms (`s:${sessionId}`, admin `watch`) + LiveKit room | Student publish-only, Admin subscribe-only | `IMPLEMENTED_SOURCE_VERIFIED` |

---

## 3. Detailed Functionality

### Paid Coin Duel Rooms (`PaidDuelsService`)

- **`takeSeat()` Optimistic Concurrency Loop (`paid-duels.service.ts:179`):**
  1. Searches for an existing `WAITING` room on the requested `offerId` whose `waitingUntil > now` and `playerAId !== userId` -> claims `playerBId`, preparing immediate match start.
  2. Otherwise claims an `OPEN` room, OR reclaims an expired `WAITING` room (`waitingUntil <= now`), refunding the expired stale `playerA` first and **incrementing `room.cycle`** (`paid-economy.spec.ts`) before seating the caller as `playerAId` (`status = 'WAITING'`).
  3. **Idempotency Keys:** Debit key `duel:entry:${room.id}:${cycle}:${userId}`; leave/cancel refund key `duel:refund:${room.id}:${room.cycle}:${userId}`.
- **`leave()` (`paid-duels.service.ts:190-200`):** Before `startPaidRooms()` claims the room, `playerA` can leave via `POST /v1/duels/paid/rooms/:id/leave`, which resets `status: 'OPEN', playerAId: null, waitingUntil: null` (leaving `cycle` unchanged; next `takeSeat()` increments `cycle`) and refunds escrowed coins.
- **5-Second Room Sweeper (`sweep()`, `paid-duels.service.ts`):** Runs under Redis lock `job:paid-duels-sweep`. Expires stale `WAITING` rooms past `waitingUntil` and cancels/refunds abandoned `ACTIVE` paid rooms where `Duel.status === 'ABANDONED'` (`L384-388`).

### Tournament Waitlists (`RegistrationsService`, `registrations.service.ts:1-259`)

- When `maxParticipants` is full and waitlist is enabled, new registrations are created in waitlisted status rather than `CONFIRMED`.
- On user cancellation (`cancel()`), `promoteWaitlist()` atomically promotes the earliest eligible waitlisted registration while registration remains open.
- Note: Free/paid registration is gated via `Eligibility` checks (`common/eligibility.ts:1-47`) and `TournamentStatus.REG_OPEN`.

### Exam & Tournament Preflight Lobby (`/exam/check`, `exam/check.tsx:1-344`)

Before an exam attempt begins when proctoring is active (`mode !== 'OFF'`):
1. Mobile loads `GET /v1/proctor/netcheck` (`netcheck.ts:1-30`) to verify RTT/connectivity when `connectionCheck` is enabled.
2. Mobile requests single-use Redis challenge (`POST /v1/proctor/attest/challenge`, 300s TTL) and obtains native hardware attestation (Android Play Integrity token or iOS App Attest assertion/attestation via `DeviceIntegrityModule`).
3. Mobile inspects native device flags (root/jailbreak, Frida/Xposed, debugger, external display, multi-window, screen recording, emulator, installer) + requests camera/mic/screen-share permissions per `resolveFeatures()`.
4. Mobile posts `POST /v1/proctor/preflight`, creating a `ProctorSession`. If `LIVE` mode (`liveStream: true`), `exam/check.tsx:225` immediately calls `connectLive()` to obtain a publish-only LiveKit token (`POST /v1/proctor/live-token`) and begin streaming before entering `/exam/[attemptId]`.

---

## 4. Edge Cases & Known Limitations

- **Duel Rooms Bypass Preflight (`CMP-009`):** 1v1 Duels have no lobby device/network/integrity preflight. Students enter `/duels/play` directly via Socket.IO `/duels`.
- **Paid Waiting Race Protected:** Because `takeSeat()` uses conditional DB updates + `cycle` increment on seat takeover (`paid-duels.service.ts:179`), double-charging or double-refunding on simultaneous expiry + join is prevented (`paid-economy.spec.ts`).
- **LiveKit Continuous Stream (`CMP-012`):** In `LIVE` proctored tests, mobile connects to LiveKit during `exam/check.tsx:225` (`connectLive`) and remains streaming regardless of admin `live:start`/`live:stop` events (`useProctoring.ts:184-223` never attaches listeners for those socket events).

---

## 5. Related Documents

- [Matchmaking](./MATCHMAKING.md)
- [Disconnect & Recovery](./DISCONNECT-AND-RECOVERY.md)
- [Proctoring & Anti-Cheat](./PROCTORING-AND-ANTI-CHEAT.md)
- [Competition User Journeys](../user-flows/COMPETITION-JOURNEYS.md)
