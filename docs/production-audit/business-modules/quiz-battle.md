# Business Module — Quiz Battles (1v1 Ranked, Friend Challenges & Ghost Battles)

**Source Files Audited:**
- [duels.gateway.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/duels.gateway.ts) (1,996 lines)
- [duels.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/duels.service.ts) (1,326 lines)
- [duel-logic.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/duel-logic.ts) (154 lines)
- [question-selection.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/question-selection.service.ts) (653 lines)
- [compete.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/compete.service.ts) (1,615 lines)

**Related Master Findings:** `BIZ-002`, `BIZ-004`, `BIZ-005`, `BIZ-011`, `BIZ-021`, `BIZ-022`, `BIZ-026`, `BIZ-033`

---

## 1. State Machine (`DuelStatus`)

```mermaid
stateDiagram-v2
    [*] --> WAITING: "createChallenge (FRIEND) / Paid match creation"
    [*] --> ACTIVE: "startHumanDuel / startBotDuel / startGhostFromQueue / rematch"
    WAITING --> ACTIVE: "startFriend (both online & hostWaiting)"
    WAITING --> CANCELLED: "cancelChallenge / superseded by new challenge / expired"
    ACTIVE --> FINISHED: "All questions resolved / duel:forfeit"
    ACTIVE --> ABANDONED: "onModuleInit / 30m sweeper (startedAt < now - 15m)"
    ACTIVE --> CANCELLED: "start() failure rollback (existingId)"
```

### Allowed vs Prohibited Transitions
| Transition | Trigger / Guard | Enforcement |
|---|---|---|
| `WAITING -> ACTIVE` | Both players online, host emitted `challenge:wait` (`FRIEND`) | `duels.gateway.ts:startFriend()` |
| `WAITING -> CANCELLED` | Host creates new challenge, cancels, or `expiresAt < now` | Conditional `updateMany({ status: 'WAITING' })` |
| `ACTIVE -> FINISHED` | Question loop ends or `duel:forfeit` | Atomic `updateMany({ id, status: 'ACTIVE' })` inside `duels.service.ts:338` |
| `ACTIVE -> ABANDONED` | Crashed-instance sweep (`startedAt < now - 15m`) | `duels.gateway.ts:204` (`onModuleInit` + 30 min `setInterval`) |
| `FINISHED -> *` | Prohibited | Guarded by `status: 'ACTIVE'` |
| `ABANDONED -> FINISHED` | Prohibited | Guarded by `status: 'ACTIVE'` |
| `CANCELLED -> ACTIVE` | Prohibited | Guarded by `status: 'WAITING'` |

---

## 2. Server-Authoritative Match Loop & Timers

- **Single-Engine Requirement:** `DUELS_ENGINE_ENABLED` must be `'true'` on exactly one dedicated engine process and `'false'` on horizontally scaled API replicas ([duels.gateway.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/duels.gateway.ts#L199-L202)). Socket connections to API replicas with `DUELS_ENGINE_ENABLED=false` are rejected in `afterInit` middleware.
- **Matchmaking Loop (`AdaptiveScheduler`):** Base interval `1,000 ms`, idle backoff up to `1,800,000 ms` (30 min), woken via Redis key `duels-matchmake`.
  - Rating window widens linearly: `ratingWindow + ratingWindowGrowthPerSecond * waited`.
  - Compatibility requires exact match on `examId`, `subjectId`, `chapterId`, `topicId`, `subtopicId`, `difficulty`, `language`, `format`.
  - After `broadenSuggestionDelaySeconds` (default 18 s), emits `queue:alternatives` (broader scope / ghost replay option).
  - After `bots.waitSecondsBeforeBot` (default 10 s), automatically starts a `mode: 'RANKED', ranked: true` bot match (`startBotDuel`).
- **Question Timer Authority:**
  - `l.qStartedAt = Date.now()` set server-side in `ask()`.
  - `endsAt` and `serverNow` transmitted to clients.
  - Answer acceptance checks `timeMs = Date.now() - l.qStartedAt <= secondsPerQuestion * 1000 + 300`.
  - Forced round resolution timer fires at `secondsPerQuestion * 1000 + 400`.
  - Next question / finish delay: `2,500 ms`.
  - **Defect (`BIZ-021`):** `timeMs` is not clamped `>= 0` before writing `DuelAnswer.timeMs` (NTP backward step can store negative ms, though `answerPoints` clamps `remaining` to `[0, 1]`).
  - **Defect (`BIZ-021`):** Round result DTO reports `answered: Boolean(ans?.label)` (`duels.gateway.ts:1578`), falsely marking `NUMERIC` answers as unanswered.

---

## 3. Crash / Restart Recovery (`BIZ-004`, `BIZ-005`, `BIZ-033`)

- **All live state is ephemeral RAM:** `queue`, `live` (`LiveDuel`), `userDuel`, `online`, `rematch`, `hostWaiting`, `paidAnnounced`, `finishingDuels`, and `localStreaks` reside purely in memory.
- **What happens when the duel engine restarts mid-Quiz-Battle:**
  1. Running `setTimeout` timers and `LiveDuel` scores/answers disappear immediately.
  2. Reconnecting clients hit `handleConnection()` → `this.userDuel.get(userId)` is empty → `duel:state` returns `{ active: false, duelId: null }`.
  3. The Postgres `Duel` row remains `ACTIVE` until the sweeper marks rows older than **15 minutes** as `ABANDONED`. Because the sweeper interval is **30 minutes**, an aborted match can stay `ACTIVE` for **15 to 45 minutes**.
  4. `matchmakingQueueEntry` is written on `queue:join` and deleted on leave/disconnect/match, **but never reloaded on startup** — queued students silently vanish until they reconnect and rejoin.
  5. `ABANDONED` free battles award no Elo, XP, streak, or topic mastery sync.
- **Mid-`finish()` crash (`BIZ-005`):**
  - `duels.gateway.ts:1632` removes the duel from `this.live` **before** calling `duels.service.ts:finish()`.
  - `duels.service.ts:338` commits `status: 'FINISHED'` inside `$transaction`, then sequentially runs **outside** the transaction: `updateUserStats`, `ratingHistory`, `subjectRating`, `xp.award`, `seasonStanding`, `friendRivalry`, `touchStudyStreak`, `evaluatePostBattleRetention`, `syncDuelTopicMastery`, `missions.forUser`, `duelWinCoins` grant, and notifications.
  - A crash or DB error after line 338 leaves the duel permanently `FINISHED` with **missing Elo, stats, XP, and notifications** and no retry job.

---

## 4. Concurrency, Duplicate Answers & Tie Resolution

- **Duplicate answers:** In `record()`, `slot.has(playerKey)` is checked and `slot.set(playerKey, entry)` runs synchronously *before* the first `await` (`duels.settings()`), preventing double-answering within the single-engine event loop. `l.pendingRecords.add(work)` also runs synchronously so `resolve()` awaits all in-flight scoring calculations before aggregating round points.
- **Forfeit race:** `forfeit()` checks `l.finishing || this.finishingDuels.has(duelId)`, sets `l.scores[other] = Math.max(other, mine + 1)`, and calls `finish()`. No check on `l.resolving`, but score override ensures the forfeiting side loses cleanly.
- **Friend challenge join race:** `joinChallenge()` uses an atomic conditional `updateMany({ where: { id, status: 'WAITING', OR: [{ playerBId: null }, { playerBId: userId }] } })` — safe against simultaneous acceptance.
- **Tie resolution:** `scoreA === scoreB` produces `winner = 'DRAW'`. Both players receive Elo update with `result = 0.5` and `xpDraw`.
- **Demotion protection (`BIZ-026`):** `applyDemotionProtection()` shields **overall** `duelRating` from dropping below a major tier floor up to `demotionProtectionMatches` times, but is **not** applied to `SubjectRating` or `SeasonStanding`.

---

## 5. Bot System Behavior & Student Frontend Check

- **Free Quiz Battle Bots:** Deterministic PRNG (`seededRandom(botSeed)`) computes per-question `timeMs` and accuracy (`accuracyEasy`, `accuracyMedium`, `accuracyHard`) optionally adjusted by `playerRating` (`adaptiveToPlayerRating`). Opaque `pseudoId()` hides the bot's ID.
- **Defects & Policy Violations:**
  - **Bot matches are ranked (`BIZ-011`):** `startBotDuel()` sets `mode: 'RANKED', ranked: true`, allowing players to move `duelRating`, `SubjectRating`, and `SeasonStanding` against bots (and `xpFromBotDuels` defaults to `true`, though redacted from public config).
  - **Friend challenge farming (`BIZ-011`):** `FRIEND` duels default to `ranked: true` and credit `ws.duelWinCoins` (`duels.service.ts:611`) with zero pair cooldown or collusion cap.
  - **Dead referral hook (`BIZ-022`):** `referralFirstBattleCoins` is discarded via `void referralFirstBattleCoins;` (`duels.service.ts:760`).
  - **Question pool selection (`BIZ-026`):** `QuestionSelectionService` enforces `APPROVED + publishEligible + contentVerified + CLEARED/OWNED`, but uses biased `Math.random() - 0.5` shuffling and an unordered `take: 2500` pool limit.
  - **Frontend `"bot"` leak (`BIZ-002`):** While free Quiz Battle itself uses `pseudoId()`, `compete.service.ts:1324` returns `isBot` in `duelResultDetail`, and `@testwise/shared` exposes `CONFIG_REGISTRY['duels.bots']` inside the mobile web bundle (see `stake-duels.md` for full UI grep hits).
