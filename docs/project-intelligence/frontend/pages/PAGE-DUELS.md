# Duels Routes & Real-Time Battle Player (`duels/*`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Exhaustive line-by-line analysis of all 3 route files under `apps/mobile/src/app/duels/` (`index.tsx`, `challenge/[id].tsx`, `play.tsx`), Socket.IO client transport (`lib/duelSocket.ts`), and entry hubs (`DuelHub.tsx`, `CoinDuels.tsx`).

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/duels/index.tsx` | 6 | 1–6 |
| `apps/mobile/src/app/duels/challenge/[id].tsx` | 7 | 1–7 |
| `apps/mobile/src/app/duels/play.tsx` | 426 | 1–426 |
| `apps/mobile/src/lib/duelSocket.ts` | 30 | 1–30 |
| `apps/mobile/src/components/DuelHub.tsx` | 163 | 1–163 |
| `apps/mobile/src/components/CoinDuels.tsx` | 184 | 1–184 |

---

## 2. Redirect Deep-Link Routes

### 2.1 `duels/index.tsx`
- **Name:** `DuelsIndex` (`duels/index.tsx:4-6`)
- **Route:** `/duels` (registered in `STUDENT_ROUTES` as `"duels/index"`)
- **Behavior:** Immediately returns `<Redirect href={{ pathname: '/arena', params: { tab: 'duels' } }} />` (`:5`) so push/deep links targeting `/duels` land on Arena's Duels tab.

### 2.2 `duels/challenge/[id].tsx`
- **Name:** `ChallengeLink` (`duels/challenge/[id].tsx:4-7`)
- **Route:** `/duels/challenge/[id]` (registered in `STUDENT_ROUTES` as `"duels/challenge/[id]"`)
- **Behavior:** Extracts `{ id } = useLocalSearchParams<{ id: string }>()` and returns `<Redirect href={{ pathname: '/duels/play', params: { host: id } }} />` (`:5-6`) to resume hosting when a friend accepts a challenge.

---

## 3. Live Duel Arena (`duels/play.tsx`)

### 3.1 Page Identity
- **Name:** `DuelPlay` (`duels/play.tsx:51-401`)
- **Route:** `/duels/play`
- **Query Params (`:54`):** `{ examId?, host?, code?, join?, paid?, room?, entry?, prize? }`
- **Parent Layout:** `SessionStack` (`_layout.tsx`, `STUDENT_ROUTES` `"duels/play"` -> requires authenticated `user?.onboarded`)
- **Entry Points:**
  - `DuelHub` (`DuelHub.tsx:34, 76, 81`) -> matchmaking (`examId`), hosting (`host`, `code`), or joining by code (`join`)
  - `CoinDuels` (`CoinDuels.tsx:127, 136`) -> escrowed paid room (`paid: '1', room, entry, prize`)
  - `duels/challenge/[id].tsx:6` -> `host: id`
- **Pet Integration (`duels/play.tsx:76-83, 211-394`):**
  - `usePetPage({ route: '/duels/play', pageKey: 'duels_play', subTab: phase, scrollKey: 'duels-play', dark: true, mode: phase === 'question' ? 'blocked' : 'quiet_help_only' })`
  - Scroll container: `'duels-play'` (bound in `finished` phase `:330`).
  - Anchors: `duel.waiting`, `duel.intro.title`, `duel.intro.vs`, `duel.intro.timer`, `duel.question.header`, `duel.question.timer`, `duel.question.card`, `duel.question.options`, `duel.question.option.${o.label}`, `duel.question.reveal`, `duel.question.waiting`, `duel.finished.back`, `duel.finished.title`, `duel.finished.vsRow`, `duel.finished.rating`, `duel.finished.coins`, `duel.finished.rematchOffer`, `duel.finished.rematch`, `duel.finished.backToArena`.
  - `<PetHelpButton dark />` is mounted in `intro` (`:256`) and `finished` (`:333`), and suppressed during `question` (`mode: 'blocked'`).

### 3.2 Socket.IO State Machine & Lifecycle

```mermaid
stateDiagram-v2
    [*] --> connecting
    connecting --> hosting : "params.host -> ack challenge:wait ok"
    connecting --> searching : "queue:join ok (!resumed) or params.paid='1'"
    connecting --> error : "ack error / queue:error / paid:cancelled"
    searching --> intro : "duel:matched"
    hosting --> intro : "duel:matched"
    connecting --> waitingHost : "challenge:joined"
    waitingHost --> intro : "duel:matched"
    intro --> question : "duel:question"
    question --> question : "duel:question (next) / duel:question_result"
    question --> finished : "duel:finished"
    finished --> intro : "rematch accepted -> duel:matched"
    connecting --> error : "fail()"
    searching --> error : "paid:cancelled / queue:error"
```

- **Socket Client (`lib/duelSocket.ts:7-30`):** Singleton Socket.IO connection to `${API_URL}/duels` (`transports: ['websocket']`, `autoConnect: false`, `reconnectionDelay: 800`), calling `freshAccessToken()` asynchronously in `auth` callback before connecting; `emitAck()` enforces an `8_000ms` timeout (`{ ok: false, error: 'timeout' }`).
- **Connection & Join Handshake (`duels/play.tsx:92-167`):**
  - If `params.host`: emits `challenge:wait` `{ duelId: params.host }`, transitions to `'hosting'` if still `'connecting'`.
  - Else if `params.join`: emits `challenge:join` `{ code: params.join }`.
  - Else if `params.paid`: relies on HTTP escrow (`POST /v1/duels/paid/offers/:id/join` already ran in `CoinDuels.tsx:133`), sets phase `'searching'` if `'connecting'`.
  - Else if phase is `'connecting'` or `'searching'`: emits `queue:join` `{ examId: params.examId || null }`, moving to `'searching'` unless `r.resumed`.
  - Else (reconnection while in progress): emits `'duel:state'`.
- **Inbound Socket Listeners (`duels/play.tsx:114-156`):**
  - `connect_error` -> sets `error` state text to `t('duels.disconnected')` (note: stays in current phase unless failed).
  - `queue:searching` -> updates `waited` seconds (`:116`).
  - `queue:error` -> `fail(d.message)` (`:117`).
  - `paid:cancelled` -> invalidates `['wallet']` & `['paid-duels']`, then calls `fail(d?.message || t('duels.cancelled'))` (`:118-122`). **Defect (`FE-005`):** `duels.cancelled` key does not exist in `en.ts` or `hi.ts`!
  - `challenge:joined` -> `setPhase('waitingHost')`.
  - `duel:matched` -> resets timer offset, match metadata, scores, reveal, question; enters `'intro'` (`:124-133`).
  - `duel:question` -> syncs clock `offset = new Date(q.serverNow).getTime() - Date.now()`, stores question, sets `picked = q.alreadyAnswered ? '?' : null`, enters `'question'` (`:134-141`).
  - `duel:opponent_answered` -> `setOppAnswered(true)` (`:142`).
  - `duel:question_result` -> stores `reveal` & updates `scores` (`:143`).
  - `duel:finished` -> stores `finished` payload, invalidates `['wallet']`, `['paid-duels']`, `['duel-profile']`, `['duel-history']`, `['duel-leaderboard']`, calls `refreshUser()`, enters `'finished'` (`:144-154`).
  - `rematch:offer` / `rematch:declined` -> updates `rematchState` (`:155-156`).
- **Clock Tick (`:87-90, 189-191`):** `setInterval(..., 250)` drives smooth `remainingMs`, timer progress fraction, and `introLeft` countdown.
- **Cleanup & Forfeit Protection (`:159-181`):**
  - On unmount (`:159-165`): if still `searching` (or `paid` & `connecting`), leaves paid room via `POST /v1/duels/paid/rooms/${params.room}/leave` + wallet invalidation, or emits `queue:leave`; removes all 13 socket listeners.
  - Navigation `beforeRemove` guard (`:171-181`): intercepts back navigation during `'question'` or `'intro'`, asks confirmation, and emits `'duel:forfeit'` `{ duelId: match?.duelId }` before dispatching `e.data.action`.

### 3.3 Visual Structure by Phase (Rendering Order)
1. **`phase === 'error'` (`:194-204`):** Centered alert icon, `error` text, light `"Back to Arena"` button (`router.back()`).
2. **`phase` in `connecting | searching | hosting | waitingHost` (`:206-241`):**
   - `hosting`: Title, description, dashed `codeBox` with `params.code`, **Share Code** button (`Share.share`), waiting hint.
   - `connecting | searching | waitingHost`: `<MatchSearchMark>` concentric rings (`accessibilityElementsHidden`, `aria-hidden`), italic heading (`waitingHost` / `coinDuels.waiting` / `duels.searching`), elapsed timer (`duels.searchingFor`) or paid escrow text + **Leave Coin Duel** button (`:228`), plus bottom **Cancel** button (`:237`).
3. **`phase === 'intro'` (`:243-260`):** `"Get Ready"` title, animated `<MotionCue>` VS row (`You` rating vs `Opponent` rating), large `64px` countdown timer (falls back to `⚡`), `<PetHelpButton dark />`.
4. **`phase === 'question'` (`:262-321`):**
   - Header (`duel.question.header`): `<PlayerBadge align="left" />`, index pill (`q.index + 1 / q.total`), `<PlayerBadge align="right" />`.
   - Countdown bar (`duel.question.timer`): transitions amber -> red below `25%` (`fraction < 0.25`).
   - Scrollable Question Card (`qCard`, `maxWidth: width >= 768 ? 960 : 680`): tag pill (`Question N`), `formatMath(L(q.textEn, q.textHi))`, optional `imageUrl` (`180px` contain), option grid (`1` col `< 768px`, `2` cols `>= 768px`, `A..F` letters, opponent dot indicator once revealed).
   - Footer status: either `<MotionCue>` points reveal (`revealRow`) or `"Waiting for opponent..."` / `"Opponent answered!"` / remaining seconds.
5. **`phase === 'finished'` (`:323-398`):**
   - Top row (`:331-334`): `44x44` close (`X`) button + `<PetHelpButton dark />`.
   - Outcome title (`You Won` / `Draw` / `You Lost`).
   - VS avatars (winner enlarged to `110` vs `84`) + final scores (`duel.finished.vsRow`).
   - Unpaid mode (`!params.paid`): New ELO Rating card + +/- delta + `xpEarned` badge (`duel.finished.rating`).
   - Paid mode (`Boolean(params.paid)`): Coin outcome card (`coinDuels.won` / `drew` / `lost` using `params.prize`/`params.entry`) + coin duel rules (`duel.finished.coins`). *(Note: checks truthiness of string `'1'` safely via `Boolean(params.paid)`.)*
   - Rematch section (`canRematch && rematchState !== 'declined'`): either incoming Offer (`Accept` / `Decline` emitting `rematch:request` / `rematch:decline`) or `"Rematch with ..."` button.
   - Bottom **"Back to Arena"** button (`duel.finished.backToArena`).
6. Fallback return (`:400`): centered connecting message.

### 3.4 Interaction Matrix (`duels/play.tsx` & Hub Entry)

| Control | File:Line | Condition / Disabled | Action / Emit / Navigation |
| :--- | :--- | :--- | :--- |
| Error Back | `duels/play.tsx:200` | `phase === 'error'` | `router.back()` |
| Share Challenge Code | `duels/play.tsx:217` | `phase === 'hosting'` | `Share.share({ message })` |
| Leave Paid Room | `duels/play.tsx:228` | `phase === 'searching' && params.paid` | `router.back()` -> unmount cleanup POSTs `/v1/duels/paid/rooms/:room/leave` |
| Cancel Search/Host | `duels/play.tsx:237` | `connecting/searching/hosting/waitingHost` | `router.back()` |
| Option `A..F` Pressable | `duels/play.tsx:293-297` | Disabled once `picked` or `reveal` set | Sets `picked`, emits Socket `duel:answer` `{ duelId, index, label }` |
| Finished Close `X` | `duels/play.tsx:332` | `phase === 'finished'` | `router.back()` |
| Rematch Accept | `duels/play.tsx:377` | `rematchState === 'offered'` | `setRematchState('waiting')`, emits `rematch:request` |
| Rematch Decline | `duels/play.tsx:378` | `rematchState === 'offered'` | `setRematchState('declined')`, emits `rematch:decline` |
| Request Rematch | `duels/play.tsx:384-391` | `canRematch && rematchState !== 'offered'` | `setRematchState('waiting')`, emits `rematch:request` |
| Back to Arena | `duels/play.tsx:394` | `phase === 'finished'` | `router.back()` |
| BeforeRemove Back Guard | `duels/play.tsx:171-181` | `phase === 'question' || phase === 'intro'` | Prompts forfeit confirm; emits `duel:forfeit` on confirm |

---

## 4. Verification Status & Known Limitations

- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**) — All 3 duel routes, Socket.IO helper, and both Arena duel tabs read 100% line-by-line.
- **Known Limitations / Defects:**
  - **Missing i18n Key (`FE-005`):** `duels/play.tsx:121` calls `t('duels.cancelled')` when `paid:cancelled` omits `d.message`, but `duels.cancelled` is absent from `en.ts` and `hi.ts` (renders raw key `'duels.cancelled'`).
  - **Paid Coin Text String Reliance:** `duels/play.tsx:366` displays prize/entry amounts directly from URL search params `params.prize` and `params.entry` rather than reading from `duel:finished` socket payload (`DuelFinishedDto` lacks coin payout breakdown in UI).
  - **No Automatic Back Recovery in `duels/play.tsx:200, 237, 394`:** `router.back()` assumes navigation history exists; if opened as a cold deep link (e.g. from challenge notification via `duels/challenge/[id].tsx` while app stack is empty), `router.back()` may be a no-op compared to `router.canGoBack() ? router.back() : router.replace('/arena')`.

## 5. Related Documents
- [Tab: Arena (Contests, Duels & Leagues)](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-TAB-ARENA.md)
- [Tournament Detail & Results](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-TOURNAMENT.md)
- [API & Realtime Integration](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/API-INTEGRATION.md)
