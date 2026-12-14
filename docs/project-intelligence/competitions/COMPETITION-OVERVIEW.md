# Competition & Multiplayer Systems Overview

- **Title:** Competition & Multiplayer Systems Architecture Overview
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present across `apps/api/prisma/schema.prisma`, `apps/api/src/duels/duels.service.ts`, `apps/api/src/attempts/attempts.service.ts`, `apps/api/src/attempts/scoring.ts`, `apps/api/src/app.module.ts`, and `packages/shared/src/{enums,schemas,schemas-m3,types-m3}.ts`)
- **Overall Status:** `IMPLEMENTED_SOURCE_VERIFIED` (mixed subsystem statuses; see summary table)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document synthesizes the end-to-end competitive and multiplayer ecosystem of **Testwise** from direct line-by-line source inspection across the NestJS API (`apps/api/src`), Prisma schema & PostgreSQL migrations (`apps/api/prisma`), Expo React Native / Web mobile client (`apps/mobile/src` + native integrity modules), React admin console (`apps/admin/src`), shared contracts (`packages/shared/src`), and Oracle VM deployment configuration (`deploy/oracle/`).

No marketing docs or repository READMEs were relied upon as proof of implementation; every subsystem claim cites inspected source files and exact verification tags.

### Source Files Inspected

- **Backend Duels:** `apps/api/src/duels/duels.controller.ts` (1–163/163), `duels.service.ts` (1–405/405), `duels.gateway.ts` (1–892/892), `paid-duels.service.ts` (1–467/467), `duel-logic.ts` (1–105/105), `duel-logic.spec.ts` (1–112/112), `paid-economy.spec.ts` (1–103/103)
- **Backend Tournaments, Results & Attempts:** `apps/api/src/tournaments/tournaments.controller.ts` (1–76/76), `tournaments.service.ts` (1–459/459), `registrations.service.ts` (1–259/259), `registration-consistency.spec.ts` (1–42/42), `start-safety.spec.ts` (1–29/29), `results/results.service.ts` (1–396/396), `results/reward-consistency.spec.ts` (1–41/41), `attempts/attempts.service.ts` (1–807/807), `attempts/scoring.ts` (1–206/206)
- **Backend Proctoring:** `apps/api/src/proctoring/proctoring.controller.ts` (1–280/280), `proctoring.gateway.ts` (1–101/101), `proctoring.service.ts` (1–799/799), `answer-analysis.service.ts` (1–144/144), `answer-patterns.ts` (1–149/149), `attestation.service.ts` (1–261/261), `canonical-answers.ts` (1–12/12), `livekit.service.ts` (1–36/36), `cbor.ts` (1–53/53), `apple-root.ts` (1–16/16), and all 7 spec files (`answer-patterns.spec.ts` 1–68, `attestation.spec.ts` 1–148, `auto-submit.spec.ts` 1–85, `canonical-answers.spec.ts` 1–12, `features.spec.ts` 1–28, `heartbeat.spec.ts` 1–47, `reinstate.spec.ts` 1–57)
- **Supporting Backend, Wallet, CMS & Infra:** `apps/api/src/cms/cms.controller.ts` (1–304/304), `student.controller.ts` (1–425/425), `wallet/wallet.service.ts` (1–861/861), `wallet/economy-safety.spec.ts` (1–232/232), `payments/payments.service.ts` (1–721/721), `payments/ledger.service.ts` (1–78/78), `common/eligibility.ts` (1–47/47), `common/redis.service.ts` (1–212/212), `common/redis-io.adapter.ts` (1–26/26), `common/tokens.service.ts` (1–147/147), `pet/pet-training.ts` (lines 251–340, 2164, 2508–2524), `deploy/oracle/Caddyfile` (1–63/63), `deploy/oracle/docker-compose.yml` (1–142/142), `apps/api/prisma/migrations/20261011060000_m3_m5/migration.sql` (580–594), `apps/api/prisma/migrations/20261011150000_m7_wallet_proctoring/migration.sql` (325–338), `apps/api/prisma/schema.prisma` (partial: 1–120, 955–1100, 1210–1365, 1590–1780, 2020–2540 / 3217)
- **Mobile, Native & Admin:** `apps/mobile/src/app/(tabs)/{arena.tsx,home.tsx,tests.tsx}`, `duels/{index.tsx,play.tsx,challenge/[id].tsx}`, `tournament/[slug]/{index.tsx,results.tsx}`, `exam/{check.tsx,[attemptId].tsx}`, `components/{CoinDuels.tsx,DuelHub.tsx,TournamentActions.tsx,TournamentCard.tsx,Checkout.tsx}`, `lib/duelSocket.ts`, `lib/proctor/*` (all 11 files), `i18n/en.ts`, `modules/device-integrity/{android/.../DeviceIntegrityModule.kt,ios/DeviceIntegrityModule.swift}`, `apps/admin/src/pages/{Duels,PaidDuels,Tournaments,TournamentEditor,Proctoring,Results,Settings}.tsx`, `apps/admin/src/components/{PaidBotControls,ProctorOptions,LiveProctorVideo}.tsx`
- **Shared Packages:** `packages/shared/src/{config,enums,format,paid-duels,proctoring,schemas,schemas-m3,types,types-m3,pet,notifications}.ts`

---

## 2. Actual Implementation Description & Subsystem Inventory

Testwise runs **two distinct competitive engines** rather than four separate ones: **"Quiz Battle"** is product branding and a Pet-training funnel for **1v1 Duels**, and **"Test Wars"** is product branding for **Tournaments** (primarily `TournamentFormat.MASS`).

| Product / Feature Name | Underlying Engine | Status | Confidence | Primary Evidence |
| :--- | :--- | :--- | :--- | :--- |
| **Free Ranked 1v1 Duels ("Quiz Battle")** | `DuelsGateway` (`/duels`), `DuelsService` | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` | `duels.gateway.ts:444-477`, `duels.service.ts:1-405`, `en.ts:150,215` |
| **Friend Invite Duels ("Quiz Battle")** | `DuelsController` (`POST /v1/duels/challenge`) + `DuelsGateway` | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` | `duels.controller.ts`, `duels.gateway.ts`, `duels/challenge/[id].tsx:1-7` |
| **Paid Coin Duels (`coin_duel`)** | `PaidDuelsService` + `DuelsGateway` + `WalletService` | `IMPLEMENTED_SOURCE_VERIFIED` (disabled by default in config) | `HIGH` | `paid-duels.service.ts:1-467`, `duels.gateway.ts:280-415`, `CoinDuels.tsx:1-184` |
| **1v1 Duel Bot System & Outcome Control** | `BotPersona` + `duel-logic.ts` + `DuelsGateway` | `IMPLEMENTED_SOURCE_VERIFIED` (undisclosed identity; rigged paid outcome modes) | `HIGH` | `duels.gateway.ts:280-415,496-523,597-637`, `duel-logic.ts:99-105` |
| **Mass Tournaments ("Test Wars")** | `TournamentsService`, `RegistrationsService`, `AttemptsService`, `ResultsService` | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` | `tournaments.service.ts:1-459`, `en.ts:26,209`, `TournamentEditor.tsx:222` |
| **`KNOCKOUT` / `LEAGUE` / `DUEL` Tournament Formats** | `TournamentFormat` enum | `PARTIALLY_IMPLEMENTED` / `CONFIGURED_BUT_NOT_CONSUMED` | `HIGH` | `TournamentEditor.tsx:222`, `schema.prisma:971-976`, flat ranking in `scoring.ts:185-206` |
| **Proctoring (`OFF`, `BASIC`, `AI`, `LIVE`) & Attestation** | `ProctoringService`, `AttestationService`, `LiveKitService`, `AnswerAnalysisService` | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` | `proctoring.service.ts:1-799`, `attestation.service.ts:1-261`, `answer-analysis.service.ts:1-144` |
| **Gateway Cash Checkout for Paid Tournaments** | `CheckoutSheet` (`TournamentActions.tsx`) vs `PaymentsService.createCoinOrder` | `PARTIALLY_IMPLEMENTED` (coin-only backend; dead UI path) | `HIGH` | `registrations.service.ts:161-165`, `TournamentActions.tsx:53-65,131` |

---

## 3. Architecture, Data Flow & Deployment Topology

```mermaid
flowchart LR
    Mobile["Mobile / Web Client\n(Arena, DuelHub, CoinDuels, Tournament, Exam Player)"]
    Admin["Admin SPA\n(Duels, PaidDuels, Tournaments, Proctoring, Results)"]
    Caddy["Caddy Edge Reverse Proxy\n(deploy/oracle/Caddyfile)"]
    API["Stateless HTTP API Replicas\napi1 (:4001) & api2 (:4002)\nDUELS_ENGINE_ENABLED=false\nANSWER_ANALYSIS_ENABLED=false"]
    Worker["Stateful Realtime & Analysis Worker\nworker (:4010)\nDUELS_ENGINE_ENABLED=true\nANSWER_ANALYSIS_ENABLED=true"]
    LiveKit["LiveKit Server v1.9\n(:7880 sig, 7881/tcp, 7882/udp)"]
    PG["PostgreSQL 17\n(Prisma + Wallet/Ledger Triggers)"]
    Redis["Redis 7\n(Locks, Challenges, Pub/Sub Adapter)"]

    Mobile -->|"/v1/*"| Caddy
    Admin -->|"/v1/admin/*"| Caddy
    Mobile -->|"/socket.io/* (/duels, /proctor)"| Caddy
    Admin -->|"/socket.io/* (/proctor)"| Caddy
    Mobile -->|"/livekit/*"| Caddy
    Admin -->|"/livekit/*"| Caddy

    Caddy -->|"least_conn"| API
    Caddy -->|"single worker pin"| Worker
    Caddy --> LiveKit

    API --> PG
    API --> Redis
    Worker --> PG
    Worker --> Redis
```

1. **Single-Worker Realtime Pinning (`deploy/oracle/Caddyfile:13-34`, `docker-compose.yml:86-104`):** Because `DuelsGateway` stores matchmaking queues, active duel timers, live match state, and rematch offers in local process memory (`duels.gateway.ts:68-76`), `worker` runs with `DUELS_ENGINE_ENABLED=true` and `ANSWER_ANALYSIS_ENABLED=true`, while `api1`/`api2` set both to `false` and reject `/duels` socket connections in `afterInit()` (`duels.gateway.ts:159-162`). Caddy routes all `/socket.io/*` traffic exclusively to `127.0.0.1:4010`.
2. **Tournament Isolation vs. Duel Immediacy:**
   - **Tournaments** execute asynchronously over fixed calendar windows (`TournamentsService` 5s lifecycle ticker + `RegistrationsService` seat/waitlist allocation + `AttemptsService` exam sessions + `ProctoringService` integrity checks + `ResultsService` frozen `ResultVersion` snapshots + `AnswerAnalysisService` post-hoc collusion sweep).
   - **1v1 Duels** bypass `Attempt` and `ProctorSession` completely, running a synchronous 5-question server-driven WebSocket state loop inside `DuelsGateway` backed by `Duel` rows (and `DuelRoom` rows for Paid Coin Duels).

---

## 4. Cross-Cutting Rules & Findings Summary

| Finding ID | Summary | Severity / Area | Status |
| :--- | :--- | :--- | :--- |
| **`CMP-001`** | Undisclosed bot identity in free & paid duels (`pseudoId()`, no `isBot` in student API/UI) | Fairness / Trust | `IMPLEMENTED_SOURCE_VERIFIED` |
| **`CMP-002`** | Active paid-duel bot outcome rigging (`targetOutcome` answer flipping & speed warping) | Fairness / P&L | `IMPLEMENTED_SOURCE_VERIFIED` |
| **`CMP-003`** | False comment in `duels.gateway.ts:445` claiming bots only play free duels | Code Accuracy | `IMPLEMENTED_SOURCE_VERIFIED` |
| **`CMP-004`** | Free bot duels update competitive Elo, streaks, XP, and public `v1/duels/leaderboard` | Competitive Integrity | `IMPLEMENTED_SOURCE_VERIFIED` |
| **`CMP-005`** | `proctoring.policy.strictMode: true` default auto-terminates on first strict `DEVICE` flag despite UI copy claiming only repeated `APP_SWITCH`/`MULTIPLE_FACES` auto-submit | Proctoring Policy | `IMPLEMENTED_SOURCE_VERIFIED` |
| **`CMP-006`** | `TournamentFormat` values `KNOCKOUT`, `LEAGUE`, `DUEL` share flat mass leaderboard execution | Feature Gap | `PARTIALLY_IMPLEMENTED` |
| **`CMP-007`** | Tournament registrations hard-locked to `createCoinOrder`; gateway `CheckoutSheet` unreachable; editor labels `₹` while client displays coins | Commerce / UX | `PARTIALLY_IMPLEMENTED` |
| **`CMP-008`** | Duplicate background/app-switch auto-submit enforcement paths (`APP_BACKGROUND` vs `APP_SWITCH`) | Exam Integrity | `IMPLEMENTED_SOURCE_VERIFIED` |
| **`CMP-009`** | Paid duel UI forfeit scores an instant loss (losing entry coins), whereas timeout abandonment refunds; zero anti-cheat on 1v1 duels | Fairness / Recovery | `IMPLEMENTED_SOURCE_VERIFIED` |
| **`CMP-010`** | Single-process memory state coupling in `DuelsGateway` requires dedicated single-worker routing | Scalability / HA | `IMPLEMENTED_SOURCE_VERIFIED` |
| **`CMP-011`** | `ResultsService.reopen` forces `FINAL -> IN_REVIEW`, bypassing `TOURNAMENT_TRANSITIONS` | State Machine | `IMPLEMENTED_SOURCE_VERIFIED` |
| **`CMP-012`** | Mobile `useProctoring` swallows `reattest` errors, ignores `reattestDue` on web, and streams `LIVE` video unconditionally from preflight rather than listening to `live:start`/`live:stop` | Proctoring Client | `IMPLEMENTED_SOURCE_VERIFIED` |
| **`CMP-013`** | Paid bot win ledger credits `PLATFORM_REVENUE` with full `entryPaise` while mutating `BotPersona.coinBalance` by `prizeCoins`, and `adminOffers()` counts fees on bot/promo rooms | Financial Accounting | `IMPLEMENTED_SOURCE_VERIFIED` |

---

## 5. Verification Status & Known Limitations

- **Verification Status:** Source-verified via complete line-by-line reading of all duel, tournament, result, proctoring, mobile client, admin client, and shared contract files. Behavioral tests exist across 13 Jest spec files (`duel-logic.spec.ts`, `paid-economy.spec.ts`, `registration-consistency.spec.ts`, `start-safety.spec.ts`, `reward-consistency.spec.ts`, `economy-safety.spec.ts`, `answer-patterns.spec.ts`, `attestation.spec.ts`, `auto-submit.spec.ts`, `canonical-answers.spec.ts`, `features.spec.ts`, `heartbeat.spec.ts`, `reinstate.spec.ts`).
- **Known Limitations:** Live Oracle production VM runtime state and secret files were intentionally never accessed per security policy. `apps/api/prisma/schema.prisma` was inspected selectively rather than all 3,217 lines.

---

## 6. Related Documents

- [Duels System](./DUELS.md)
- [Quiz Battle Terminology & Funnel](./QUIZ-BATTLE.md)
- [Tournaments & Test Wars](./TOURNAMENTS-AND-TEST-WARS.md)
- [Matchmaking](./MATCHMAKING.md)
- [Lobbies & Rooms](./LOBBIES-AND-ROOMS.md)
- [Bots & Fairness Analysis](./BOTS-AND-FAIRNESS.md)
- [Proctoring & Anti-Cheat](./PROCTORING-AND-ANTI-CHEAT.md)
- [Competition Settlement](./COMPETITION-SETTLEMENT.md)
- [Competition State Machines](./COMPETITION-STATE-MACHINES.md)
- [Backend Modules: Duels, Tournaments & Proctoring](../backend/modules/MODULES-DUELS-TOURNAMENTS-PROCTORING.md)
