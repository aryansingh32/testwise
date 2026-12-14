# Backend Modules: Duels, Tournaments & Proctoring

- **Title:** NestJS Module Deep-Dive: `duels`, `tournaments`, `results` & `proctoring`
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present in `apps/api/src/duels/duels.service.ts`, `apps/api/src/attempts/{attempts.service.ts,scoring.ts}`, `apps/api/src/app.module.ts`, `apps/api/prisma/schema.prisma`, and `packages/shared/src/*`)
- **Overall Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This technical reference documents the internal NestJS architecture, controllers, providers, gateways, background intervals, Redis locks, database interactions, and test suites for the competitive backend modules (`apps/api/src/{duels, tournaments, proctoring, results}`) plus their cross-module ties (`attempts`, `wallet`, `payments`, `cms`, `pet`).

### Source Files Inspected

- `apps/api/src/duels/`: `duels.controller.ts` (1–163), `duels.service.ts` (1–405), `duels.gateway.ts` (1–892), `paid-duels.service.ts` (1–467), `duel-logic.ts` (1–105), `duel-logic.spec.ts` (1–112), `paid-economy.spec.ts` (1–103)
- `apps/api/src/tournaments/`: `tournaments.controller.ts` (1–76), `tournaments.service.ts` (1–459), `registrations.service.ts` (1–259), `registration-consistency.spec.ts` (1–42), `start-safety.spec.ts` (1–29)
- `apps/api/src/results/`: `results.service.ts` (1–396), `reward-consistency.spec.ts` (1–41)
- `apps/api/src/proctoring/`: `proctoring.controller.ts` (1–280), `proctoring.gateway.ts` (1–101), `proctoring.service.ts` (1–799), `answer-analysis.service.ts` (1–144), `answer-patterns.ts` (1–149), `attestation.service.ts` (1–261), `canonical-answers.ts` (1–12), `livekit.service.ts` (1–36), `cbor.ts` (1–53), `apple-root.ts` (1–16), `*.spec.ts` (7 files)
- `apps/api/src/app.module.ts` (1–220), `main.ts` (1–101), `cms/cms.controller.ts` (1–304), `student.controller.ts` (1–425), `attempts/{attempts.service.ts (1–807), scoring.ts (1–206)}`, `wallet/wallet.service.ts` (1–861), `payments/{payments.service.ts (1–721), ledger.service.ts (1–78)}`, `common/{redis.service.ts (1–212), redis-io.adapter.ts (1–26), storage.service.ts (1–139), eligibility.ts (1–47)}`
- `deploy/oracle/{Caddyfile (1–63), docker-compose.yml (1–142)}`

---

## 2. Module Topology & Runtime Split (`api1`/`api2` vs. `worker`)

```mermaid
flowchart TB
    subgraph Worker["Single Stateful Worker (DUELS_ENGINE_ENABLED=true, ANSWER_ANALYSIS_ENABLED=true)"]
        DG["DuelsGateway (/duels)\n1s matchmake() + RAM live/queue maps"]
        PG["ProctorGateway (/proctor)\nrooms s:sessionId & admin watch"]
        AA["AnswerAnalysisService\n60s job:answer-analysis"]
    end

    subgraph SharedLocks["Background Jobs (RedisService.withLock)"]
        L1["job:tournament-lifecycle (5s)\nTournamentsService.autoAdvance()"]
        L2["job:paid-duels-sweep (5s)\nPaidDuelsService.sweep()"]
        L3["job:proctor-offline (15s)\nProctoringService.flagOffline()"]
        L4["job:proctor-retention (1h)\nProctoringService.applyRetention()"]
    end

    Caddy["Caddy Proxy"] -->|"/socket.io/*"| Worker
    Caddy -->|"/v1/*"| Stat["api1 & api2\n(DUELS_ENGINE_ENABLED=false)"]
```

- **Redis Locks (`RedisService.withLock`):** Stateless API replicas AND `worker` register interval timers (`5s`, `15s`, `60s`, `1h`), relying on Redis distributed locks (`job:*`) for leader election, EXCEPT `DuelsGateway` and `AnswerAnalysisService` which additionally enforce environment flags (`DUELS_ENGINE_ENABLED`, `ANSWER_ANALYSIS_ENABLED`).

---

## 3. `duels` Module (`apps/api/src/duels/`)

| Component | Key Methods / Endpoints | Notes & Findings |
| :--- | :--- | :--- |
| **`DuelsController`** (`v1/duels`) | `me`, `history`, `leaderboard`, `paid`, `paid/offers/:id/join`, `paid/rooms/:id/leave`, `challenge` | `history` omits bot indicator (`CMP-001`) |
| **`AdminDuelsController`** (`v1/admin/duels`) | `stats`, `recent`, `bots` CRUD, `topup`, `topup-all`, `bot-config` GET/PATCH | Staff sees `(Bot)` labels & configures `paidWinLossMode` |
| **`AdminPaidDuelsController`** (`v1/admin/paid-duels`) | list `adminOffers`, create, update, `rooms/:id/cancel` | `adminOffers` L454 sums `feesCoins` across bot/promo rooms (`CMP-013`) |
| **`DuelsService`** (`1–405`) | `pickQuestions`, `randomPersona`, `finish`, `profile`, `history`, `leaderboard`, `createChallenge`, `joinChallenge`, bot/config CRUD | Free bot wins mutate Elo & XP (`CMP-004`); `EARN_DUEL` restricted to H2H (`L174-186`); dirty working tree |
| **`PaidDuelsService`** (`1–467`) | `offers`, `join` (`takeSeat`), `leave`, `markActive`, `matchedRoomFor`, `matchedRooms`, `settle`, `cancelRoom`, `sweep` (5s), `createOffer`, `updateOffer`, `adminOffers` | Atomic `takeSeat` `cycle` increments (`L179`); `settle` ledger nuance on bot win (`CMP-013`) |
| **`DuelsGateway`** (`1–892`) | `/duels`; `afterInit`, `queue:join/leave`, `matchmake` (1s), `startPaidRooms`, `fillPaidRoomsWithBots` (`L280-415`), `start` (`L496-523`), `ask` (`L597-637`), `duel:answer`, `record`, `resolve`, `duel:forfeit` (`L712-723`), `finish`, `sendState`, `rematch:*`, `challenge:*` | `DUELS_ENGINE_ENABLED` gate (`L122-162`); `targetOutcome` rigging (`CMP-002`); forfeit loss vs abandoned refund (`CMP-009`); in-memory lock-in (`CMP-010`) |
| **`duel-logic.ts`** (`1–105`) | `answerPoints`, `expectedScore`, `seededRandom`, `eloUpdate`, `tierFor`, `botAnswer`, `inviteCode`, `pseudoId` | `pseudoId()` spoofs Prisma CUID (`CMP-001`) |

---

## 4. `tournaments` & `results` Modules (`apps/api/src/{tournaments, results}/`)

| Component | Key Methods / Endpoints | Notes & Findings |
| :--- | :--- | :--- |
| **`TournamentsController`** (`v1/tournaments`) & **`AdminTournamentsController`** (`v1/admin/tournaments`) | Public `listPublic`, `detailPublic`; Admin CRUD, `duplicate`, `policyViolations`, `transition`, `remove` | `HomeController` (`v1/home`, `cms.controller.ts`) caches feed for 8s (`TtlCache`) sorted by student target exams |
| **`TournamentsService`** (`1–459`) | 5s `autoAdvance` (`L108-159`), `move` (`L172-177`), `endLive`, `cancel`, `update` (`MATERIAL_FIELDS`), `policyViolations` | Auto-cancels at `startsAt` if `< minParticipants`; checks `PRIZE_POOL_LIABILITY` `FOR UPDATE` before `LIVE`; `KNOCKOUT`/`LEAGUE`/`DUEL` unused (`CMP-006`) |
| **`RegistrationsService`** (`1–259`) | `eligibility`, `state`, `register`, `cancel`, `promoteWaitlist`, `cancelAll`, `mine` | Hard-locked to `payments.createCoinOrder` (`L161-165`, `CMP-007`) |
| **`ResultsService`** (`1–396`) | `generate`, `act`, `finalize`, `reopen` (`L162-180`), `rewards` (`L182-239`), `forStudent`, `forAdmin`, `proctorEvents`, `warnDuringAttempt`, `verify`, `globalLeaderboard` | Uses `rankEntries` (`scoring.ts:185-206`); `reopen` bypasses `TOURNAMENT_TRANSITIONS` (`CMP-011`); double-entry payout safety via `FOR UPDATE` (`reward-consistency.spec.ts`) |

---

## 5. `proctoring` Module (`apps/api/src/proctoring/`)

| Component | Key Methods / Endpoints | Notes & Findings |
| :--- | :--- | :--- |
| **`ProctorController`** (`v1/proctor`) & **`AdminProctorController`** (`v1/admin/proctor`) | Student: `netcheck`, `attest/challenge`, `attempts/:id/reattest`, `preflight`, `flags`, `snapshot`, `live-token`, `evidence`; Admin: `overview`, `sessions`, `flags`, `review`, `warn`, `terminate`, `block`, `analyse`, `analysis/tournaments/:id`, `reinstate`, `disqualify`, `ban-device`, `banned-devices`, `lift`, `live/*`, `retention/run` | Signed URLs for evidence (`PrivateStorageService`, 15m HMAC-SHA256) |
| **`ProctorGateway`** (`1–101`) | `/proctor`; `hb` heartbeat -> `{ reattestDue }`, admin `watch`, student `s:${sessionId}` | `live:start` / `live:stop` events not consumed by mobile (`CMP-012`) |
| **`ProctoringService`** (`1–799`) | `ProctorBus`, 15s `job:proctor-offline`, 1h `job:proctor-retention`, `preflight`, `ingestFlag` (`L461-466`), `snapshot`, `heartbeat`, `liveTokenForStudent`, `reattest`, `disqualify`, `reinstateAttempt`, `banDevice`, `warn`, `terminate`, `block`, `startLive`, `stopLive` | `strictMode: true` default terminates on 1st strict `DEVICE` flag (`CMP-005`) |
| **`AttestationService`** (`1–261`), **`cbor.ts`** (`1–53`), **`apple-root.ts`** (`1–16`) | Redis nonce (`300s`), Play Integrity (`decodeIntegrityToken` + `evaluatePlayPayload`), Apple App Attest (CBOR + X.509 + DER nonce + `AttestedKey` monotonic counter) | Enforced on `preflight` and periodic `reattest` (`20` min) |
| **`LiveKitService`** (`1–36`) | `studentToken` (publish-only), `adminToken` (subscribe-only) | Paired with `livekit:v1.9` container |
| **`AnswerAnalysisService`** (`1–144`), **`answer-patterns.ts`** (`1–149`), **`canonical-answers.ts`** (`1–12`) | 60s `job:answer-analysis` sweep, `canonicalLabels`, `timingAnomalies`, exact `poissonBinomialTail` `findCollusion` (`MAX_P_VALUE = 1e-4`) | Runs only on `worker` (`ANSWER_ANALYSIS_ENABLED=true`) |

---

## 6. Verification & Automated Test Inventory

Direct unit/domain specs inspected:
- `duels/`: `duel-logic.spec.ts` (1–112), `paid-economy.spec.ts` (1–103)
- `tournaments/` & `results/` & `wallet/`: `registration-consistency.spec.ts` (1–42), `start-safety.spec.ts` (1–29), `reward-consistency.spec.ts` (1–41), `economy-safety.spec.ts` (1–232)
- `proctoring/`: `answer-patterns.spec.ts` (1–68), `attestation.spec.ts` (1–148), `auto-submit.spec.ts` (1–85), `canonical-answers.spec.ts` (1–12), `features.spec.ts` (1–28), `heartbeat.spec.ts` (1–47), `reinstate.spec.ts` (1–57)

*(Note: `DuelsGateway` WebSocket orchestration, `TournamentsService.autoAdvance`, and `ProctoringService` end-to-end DB workflows are `IMPLEMENTED_SOURCE_VERIFIED` — unit specs cover pure domain rules, ledger invariants, attestation verification, pattern math, and targeted service behaviors rather than live browser/socket E2E.)*

---

## 7. Related Documents

- [Competition Overview](../../competitions/COMPETITION-OVERVIEW.md)
- [Competition State Machines](../../competitions/COMPETITION-STATE-MACHINES.md)
- [Bots & Fairness Analysis](../../competitions/BOTS-AND-FAIRNESS.md)
- [Proctoring & Anti-Cheat](../../competitions/PROCTORING-AND-ANTI-CHEAT.md)
- [Competition Settlement](../../competitions/COMPETITION-SETTLEMENT.md)
