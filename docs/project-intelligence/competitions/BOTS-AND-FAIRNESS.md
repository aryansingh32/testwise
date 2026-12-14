# Bots, Outcome Manipulation & Fairness Audit

- **Title:** Exhaustive Audit of Duel Bots, Undisclosed Identity, Paid Outcome Control & Platform P&L
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present, including `apps/api/src/duels/duels.service.ts`)
- **Overall Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document presents a line-by-line audit of **every** bot subsystem in Testwise: `BotPersona` database entities, free ranked bot matchmaking, paid coin duel bot backfill, answer generation (`botAnswer`), admin bot controls (`PaidBotControls.tsx`), undisclosed bot identity (`pseudoId()`), active outcome manipulation (`targetOutcome`), Elo/leaderboard contamination, and platform P&L / ledger accounting.

### Source Files Inspected

- `apps/api/src/duels/duels.gateway.ts` (1–892/892; specifically `L262`, `L280–415`, `L444–477`, `L496–523`, `L597–637`, `L822`)
- `apps/api/src/duels/duel-logic.ts` (1–105/105)
- `apps/api/src/duels/duel-logic.spec.ts` (1–112/112)
- `apps/api/src/duels/duels.service.ts` (1–405/405)
- `apps/api/src/duels/duels.controller.ts` (1–163/163)
- `apps/api/src/duels/paid-duels.service.ts` (1–467/467; `L245–302`, `L454`)
- `apps/api/src/duels/paid-economy.spec.ts` (1–103/103)
- `apps/api/src/wallet/{wallet.service.ts (240–264), economy-safety.spec.ts (33–45)}`
- `apps/admin/src/components/PaidBotControls.tsx` (1–655/655)
- `apps/admin/src/pages/{Duels.tsx (1–231), PaidDuels.tsx (1–158)}`
- `packages/shared/src/{config.ts (136, 215), types-m3.ts (514), paid-duels.ts (1–90)}`
- `apps/mobile/src/app/duels/play.tsx` (1–426/426)

---

## 2. Executive Summary of Trust & Fairness Findings

| Finding ID | Classification | Summary | Evidence | Status |
| :--- | :--- | :--- | :--- | :--- |
| **`CMP-001`** | Trust / Disclosure | **Bots are completely disguised as human students** in both free and paid duels; `pseudoId()` mimics a Prisma CUID, and student UI/history strips bot indicators. | `duel-logic.ts:99-105`, `types-m3.ts:514`, `duels.service.ts:233`, `duels.gateway.ts:262,475` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **`CMP-002`** | Fairness / Rigging | **Paid Coin Duel bot outcomes are actively manipulated** using `targetOutcome` (`HUMAN_WIN`, `BOT_WIN`, `AUTO_TARGET`, win-streak cap, loss-streak rescue) that reads `qq.correct` upfront, flips bot answers (60% fail / 95% force-correct), and warps response speed (`*1.25` vs `*0.75`). | `duels.gateway.ts:496-523, 597-637` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **`CMP-003`** | Code Misrepresentation | Gateway comment falsely claims `"Bots only ever join free, no-reward ranked duels"`, directly contradicted by `fillPaidRoomsWithBots` in the same file. | `duels.gateway.ts:445` vs `L280-415` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **`CMP-004`** | Competitive Integrity | Free bot matches mutate real Elo (`ratingK: 32`), win/loss counts, streaks, XP (`xpFromBotDuels: true`), and public `v1/duels/leaderboard` rank. | `duels.service.ts:146-198` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **`CMP-013`** | Financial Accounting | On bot wins in Paid Coin Duels, `BotPersona.coinBalance` gains `prizeCoins` while ledger books full human `entryPaise` into `PLATFORM_REVENUE` (ignoring `feeCoins` split), and `adminOffers()` reports fees across bot/promo rooms. | `paid-duels.service.ts:260-280, 454` | `IMPLEMENTED_SOURCE_VERIFIED` |

---

## 3. Bot Identity & Disclosure Audit (`CMP-001`)

- **Synthetic CUID Spoofing (`duel-logic.ts:99-105`):** `pseudoId()` generates a 25-character string prefixed with `'c'` designed to match Prisma's CUID format. `packages/shared/src/types-m3.ts:514` explicitly states the design intent: *"synthetic ids keep bot identity indistinguishable from a player"*.
- **Live Match Payload (`duels.gateway.ts:262, 475`):** Emits `duel:matched` containing `DuelPlayerDto` (`{ id: pseudoId(), name: bot.name, rating: botRating, color, tier }`), identical in schema to human opponents. Mobile (`duels/play.tsx`) shows no bot badge or disclaimer.
- **Student History vs. Admin Views (`duels.service.ts:233` vs `DuelsController`):**
  - Student `GET /v1/duels/history` formats `opponentName: d.botPersona?.name ?? 'Player'` with **zero** `isBot` boolean (`duels.service.ts:233`).
  - By contrast, Admin `GET /v1/admin/duels/recent` (`Duels.tsx`) and `AdminPaidDuelsController` (`adminOffers`) explicitly expose `isBot` / `(Bot)` labels to staff operators.

---

## 4. Bot Matchmaking Triggers (Free vs. Paid)

### Free Ranked Bot Spawn (`duels.gateway.ts:444-477`)

- Active when `duels.bots.enabled === true` (default `true`).
- Note contradictory comment at `L445`: `// Bots only ever join free, no-reward ranked duels (all duels are free to play)`.
- After a queued student waits `duels.bots.waitSecondsBeforeBot` seconds (default `10`), `DuelsService.randomPersona()` picks an active `BotPersona`, emits `duel:matched`, and starts a 5-question duel. Bots also accept rematches (`duels.gateway.ts:822`).

### Paid Coin Duel Bot Backfill (`duels.gateway.ts:280-415`)

- Active **only** when both `duels.bots.paidEnabled` and `duels.paid.enabled` are `true` (both default **`false`** in `packages/shared/src/config.ts`).
- Evaluates `WAITING` `DuelRoom` rows in `matchmake()` (1s interval) when ALL of the following pass:
  1. Room `updatedAt <= now - paidWaitSecondsBeforeBot * 1000` (default **`15s`**).
  2. Student `playerAId` holds an active `/duels` socket (`this.online.has(r.playerAId)`).
  3. **Streak Cap (`L313-316`):** Reads Redis counter `duel:paid-bot-streak:${userId}` (TTL `21600s` = 6 hours). If `paidMaxConsecutiveWins > 0 && winStreak >= paidMaxConsecutiveWins`, the gateway **refuses** to match a bot—forcing consecutive winners to wait indefinitely for real human challengers!
  4. **Frequency Gate:** `Math.random() <= paidFrequencyPercent` (default `1.0`).
  5. **Human Priority Check:** Confirms no other real player is concurrently waiting on the same `offerId`.
  6. **Bot Bankroll Check:** Queries active, non-dormant `BotPersona` (`active: true, paidDormant: false, coinBalance >= r.entryCoins`). Deducts `r.entryCoins` (updating `paidDormant: newBalance <= 0`), posts ledger `DEBIT PLATFORM_PROMO_EXPENSE` / `CREDIT DUEL_ESCROW`, and creates `Duel` with `botSeed = randomUUID()`.

---

## 5. Paid Duel Outcome Manipulation (`targetOutcome`) & Answering Engine (`CMP-002`)

```mermaid
flowchart TD
    StartPaid["DuelsGateway.start() for PAID match vs Bot\n(duels.gateway.ts:496-523)"] --> C1{"paidMaxConsecutiveWins > 0\n& userWinStreak >= max?"}
    C1 -->|"Yes (Win Cap)"| Cap["targetOutcome =\n(paidWinLossMode == FORCE_BOT_WIN ? BOT_WIN : NATURAL)"]
    C1 -->|"No"| C2{"paidMaxConsecutiveWins > 0\n& botWinStreak >= max\n& mode != FORCE_BOT_WIN?"}
    C2 -->|"Yes (Loss Rescue)"| Rescue["targetOutcome = HUMAN_WIN"]
    C2 -->|"No"| Mode{"duels.bots.paidWinLossMode"}

    Mode -->|"FORCE_HUMAN_WIN"| HW["targetOutcome = HUMAN_WIN"]
    Mode -->|"FORCE_BOT_WIN"| BW["targetOutcome = BOT_WIN"]
    Mode -->|"AUTO_TARGET"| Auto{"botRate = paidWins / (paidWins + paidLosses)\n(0.5 if 0 played)\nvs paidTargetWinRate (0.40)"}
    Mode -->|"SKILL_ONLY / other"| Nat["targetOutcome = NATURAL (fallback)"]

    Auto -->|"> target"| HW
    Auto -->|"< target * 0.8"| BW
    Auto -->|"within band"| Nat
```

### Question-Level Manipulation Inside `ask()` (`duels.gateway.ts:597-637`)

When question `i` is dispatched:
1. **Answer Key Access (`L607`):** `botAnswer()` is invoked with `correct: qq.correct` and `knowsAnswers: true` (for paid duels)—the server passes the **true answer key** to the bot logic before the human student responds.
2. **Deterministic RNG Roll (`seededRandom`, `duel-logic.ts`):** Uses `${seed}:profile` to choose `performanceOffset` in `[-0.08, +0.08]`, and `${seed}:question:${i}` to determine base correctness & timing.
3. **Active Rigging Overrides (`duels.gateway.ts:624-635`):**
   - If `targetOutcome === 'HUMAN_WIN'`:
     - When `botAnswer` chooses `qq.correct`, there is a **60% probability** the gateway explicitly **flips the bot's choice to a wrong label**!
     - Bot response delay is artificially slowed: `timeMs = Math.min(seconds * 1000 - 500, Math.round(a.timeMs * 1.25))`.
   - If `targetOutcome === 'BOT_WIN'`:
     - Regardless of question difficulty or persona skill, there is a **95% probability** the gateway **forces `qq.correct`**!
     - Bot response delay is artificially accelerated: `timeMs = Math.max(2000, Math.round(a.timeMs * 0.75))`.
4. **Admin Label Misdirection (`PaidBotControls.tsx:13, 386-387`, `config.ts:136, 215`):**
   - `PaidBotControls.tsx:386` labels `FORCE_BOT_WIN` as *"Bot plays at max skill"* (understating the 95% forced answer-key override + 25% speed boost).
   - `SKILL_ONLY` exists in `PaidBotControls.tsx:13, 387` and `config.ts:136` but has no explicit `case` in `duels.gateway.ts:496-523` (works by falling through to `'NATURAL'`).

---

## 6. Impact on Rankings, Rewards & Platform P&L (`CMP-004`, `CMP-013`)

1. **Free Ranked Bot Impacts:**
   - **Rankings & XP (`duels.service.ts:148-198`):** Winning against a bot increases `duelRating`, `duelWins`, `duelStreak`, XP (`xpWin: 15`, `xpDraw: 8`, `xpLoss: 3` via `xpFromBotDuels: true`), Pet `quiz_battle` quests, and `v1/duels/leaderboard` rank.
   - **Free Coin Rewards (`L174-186`):** `EARN_DUEL` (`ws.duelWinCoins`) is explicitly gated on `else if (B && winner !== 'DRAW')`, so **0 free coins** are minted for bot wins despite UI copy (`en.ts:823`).
2. **Paid Bot P&L & Ledger Flows (`paid-duels.service.ts:245-302`, `wallet.service.ts:240-264`):**
   - **Match Entry (Bot):** `BotPersona.coinBalance -= entryCoins`; Ledger posts `DEBIT PLATFORM_PROMO_EXPENSE` / `CREDIT DUEL_ESCROW` (`entryPaise`).
   - **Human Wins:** `WalletService.payDuelPrize(..., [room.playerAId!])` debits `DUEL_ESCROW (2 * entryPaise)`, credits human `purchased`/`earned` wallet balances totaling `prizeCoins`, and credits `PLATFORM_REVENUE ((2*entryCoins - prizeCoins) * coinValuePaise)`. Net platform cost = `prizeCoins - entryCoins` subsidized from `PLATFORM_PROMO_EXPENSE`. Bot increments `paidLosses` and flips `paidDormant = true` if `coinBalance <= 0`.
   - **Bot Wins (`L260-280`, `CMP-013`):** `BotPersona.coinBalance += room.prizeCoins` (`paidWins += 1, paidDormant = false`). Ledger posts `DEBIT DUEL_ESCROW (2 * entryPaise)`, `CREDIT PLATFORM_PROMO_EXPENSE (entryPaise)` (reversing the bot's own promo debit), and `CREDIT PLATFORM_REVENUE (entryPaise)` (capturing the human's entire entry into platform revenue rather than distinguishing platform fee vs. bot virtual winnings!).
   - **Draw / Cancel:** Human receives `wallet.refundDuelEntry`; bot gets `coinBalance += entryCoins` and ledger posts `DEBIT DUEL_ESCROW (entryPaise)` / `CREDIT PLATFORM_PROMO_EXPENSE (entryPaise)`.
   - **Reporting Skew (`paid-duels.service.ts:454`):** `adminOffers()` aggregates `feesCoins` across all `FINISHED` rooms with a `winnerId`, mixing real H2H rake with promo-subsidized or bot-won matches.

---

## 7. Verification Status

- `duel-logic.spec.ts` (`1–112`) and `paid-economy.spec.ts` (`1–103`) verify `botAnswer`, Elo updates, `paidDormant`/balance rules conceptually, and `takeSeat` expiry refunds (`IMPLEMENTED_AND_TEST_VERIFIED` for pure math; live `targetOutcome` rigging and WS `DuelsGateway` execution are `IMPLEMENTED_SOURCE_VERIFIED`, `HIGH`).

---

## 8. Related Documents

- [1v1 Duels System](./DUELS.md)
- [Matchmaking](./MATCHMAKING.md)
- [Scoring & Ranking](./SCORING-AND-RANKING.md)
- [Competition Settlement](./COMPETITION-SETTLEMENT.md)
- [Duel User Journeys](../user-flows/DUEL-JOURNEYS.md)
