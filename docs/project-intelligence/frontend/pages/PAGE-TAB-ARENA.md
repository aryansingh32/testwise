# Compete / Arena Tab Page (`(tabs)/arena.tsx`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Documents `apps/mobile/src/app/(tabs)/arena.tsx` (228 lines) and its sub-view components (`TournamentCard.tsx`, `DuelHub.tsx`, `CoinDuels.tsx`). All claims verified line-by-line.

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/(tabs)/arena.tsx` | 228 | 1–228 |
| `apps/mobile/src/app/(tabs)/_layout.tsx` | 58 | 45–52 |
| `apps/mobile/src/components/TournamentCard.tsx` | 134 | 1–134 |
| `apps/mobile/src/components/DuelHub.tsx` | 163 | 1–163 |
| `apps/mobile/src/components/CoinDuels.tsx` | 184 | 1–184 |

---

## 2. Page Identity

- **Name:** `Arena`
- **Route:** `/arena` (query params: `exam`, `tab=tournaments|duels|coin|leagues`)
- **Source File:** `apps/mobile/src/app/(tabs)/arena.tsx:1-228`
- **Parent Layout:** `TabsLayout` (`(tabs)/_layout.tsx:45-52`; hidden from tab bar via `href: null` only when **both** `flags?.tournaments === false && flags?.duels === false`).
- **Theme:** Dark `arena` (`#050A1A` / `#0B1530` gradient); `AnimatedTabBar.tsx:15` marks `'arena'` in `DARK_ROUTES` so the bottom bar / left rail cross-fades to dark navy `#0A1230`.
- **Pet Integration (`arena.tsx:62-75`):** `usePetPage({ route: '/arena', pageKey: 'arena', subTab: tab, scrollKey: 'arena-tournaments' | 'arena-duels' | 'arena-coin' | 'arena-leagues', dark: true })`.

---

## 3. Feature Flag & Tab Resolution (`arena.tsx:41-60, 86-91`)

Visible segmented sub-tabs are filtered dynamically from config flags:
1. **`tournaments`** (`t('arena.tournaments')`): shown when `flags?.tournaments !== false`
2. **`duels`** (`t('arena.duels')`): shown when `flags?.duels !== false`
3. **`coin`** (`t('coinDuels.title')`): shown when `config?.['duels.paid']?.enabled && config?.['wallet.settings']?.enabled && duelsOn` (`arena.tsx:45`)
4. **`leagues`** (`t('arena.leagues')`): shown when `flags?.duels !== false`

- `resolveArenaTab()` (`arena.tsx:23-32`) synchronizes incoming `params.tab` via `useEffect`, falling back cleanly in priority `tournaments -> duels -> coin`.
- If `<= 1` sub-tab is enabled, the segmented tab bar row (`arena.tabs`) hides cleanly (`arena.tsx:104`).
- Note: **Legacy unused i18n keys (`FE-005`):** `arena.duelsBody` (`"Duels arrive in an upcoming update."`) and `arena.leaguesBody` (`"Seasonal leagues and ratings arrive with duels."`) in `en.ts:220-222` are stale remnants from before `DuelHub` and `DuelLeagues` shipped.

---

## 4. Complete Visual Structure (Rendering Order)

### 4.1 Shared Scrollable Header (`topHeader`, `arena.tsx:94-116`)
1. Header row (`paddingHorizontal: 20, paddingTop/Bottom: 14`):
   - Left `<PetAnchor id="arena.overview">`: Title `t('arena.title')` (`variant="page"`, white) + muted subtitle `t('arena.subtitle')` (`size={13}`).
   - Right: `<PetHelpButton dark label />`.
2. Conditional Segmented Tab Switcher (`<PetAnchor id="arena.tabs">`, rendered if >1 visible tab):
   - Rounded pill track (`rgba(255,255,255,0.07)`), active tab gets white pill `#FFFFFF` with `#1F2937` text, `minHeight: 48`.

### 4.2 Sub-Tab 1: `tournaments` (`arena.tsx:118-207`)
- **Responsive Columns:** `columns = useWindowClass() === 'expanded' ? 2 : 1` (`arena.tsx:35`), `maxWidth: 1100`.
- **Header Filters (`tournamentFiltersHeader`):**
  - `<PetAnchor id="arena.groups">`: 3 status chips: `Live` (`live`), `Upcoming` (`upcoming`, default), `Completed` (`past`).
  - `<PetAnchor id="arena.filters">`: Horizontal scroll strip rendered when `exams.data?.length` or `paidAllowed`: `"All"` chip (clears both `examId` and `entry`), one chip per catalog exam (`GET /v1/catalog/exams`), plus `"Free"` and `"Paid"` chips when `config?.['policy.money'].paidEntryEnabled` is true (`arena.tsx:42, 134-139`).
- **List Body (`FlatList` fetching `GET /v1/tournaments?group=...` every `30s`):**
  - Loading -> `<Loading theme={arena} />`; Error -> `<ErrorState theme={arena} onRetry={list.refetch} />`.
  - Cards -> `<TournamentCard t={item} />` (`TournamentCard.tsx:45-112`) showing live red badge or format pill, exam pill, free/coin entry fee, title, Qs/min, prize trophy box, capacity bar, registered count, and live `useTournamentClock` countdown (invalidates status queries every 3s once timer hits 0).
  - Empty -> `StateView` (`trophy-outline`, `t('arena.empty')`) + conditional `Button` `t('store.clearFilters')` (`arena.tsx:189-201`) when `examId || entry` active.

### 4.3 Sub-Tab 2: `duels` (`<DuelHub header={topHeader} />`, `DuelHub.tsx:17-108`)
1. `<PetAnchor id="duel.rating">`: Rating card (`profile.data` from `GET /v1/duels/me`) with colored tier shield, tier name, large numeric rating, `W · L · D` record + `#rank`, streak flame pill (`streak > 1`), tier progress bar, and `"X to NextTier"` or `"Top league"`.
2. `<PetAnchor id="duel.exams">`: `"Questions from"` horizontal exam chips (`All subjects` + catalog exams).
3. `<PetAnchor id="duel.find">`: Primary amber Button `"Find a match"` (`flash`) -> navigates to `/duels/play?examId=...`.
4. `<PetAnchor id="duel.challenge">`: Light Button `"Challenge a friend"` (`people`) -> calls `POST /v1/duels/challenge { examId }`, then navigates to `/duels/play?host=ID&code=CODE`.
5. `<PetAnchor id="duel.join">`: Dashed input (`maxLength={8}`, auto-uppercased) + `"Join"` button (disabled until `code.trim().length >= 4`) -> navigates to `/duels/play?join=CODE`.
6. `<PetAnchor id="duel.recent">`: `"Recent duels"` list from `GET /v1/duels/history` showing opponent `Avatar`, score (`yourScore – opponentScore`), colored outcome (`Won`/`Lost`/`Draw`/`Abandoned`), and rating delta.

### 4.4 Sub-Tab 3: `coin` (`<CoinDuels header={topHeader} />`, `CoinDuels.tsx:112-172`)
1. `<PetAnchor id="coin.balance">`: Balance strip displaying `earned` balance (if `!user?.dateOfBirth || user.isMinor || entrySource === 'EARNED_ONLY'`) or `available` balance from `useWallet()`, plus `"Wallet"` / `"Try again"` link (`CoinDuels.tsx:148-160`).
2. Rules notes (`coinDuels.earnedOnly` if `earnedOnly`, plus `coinDuels.rules`).
3. `<PetAnchor id="coin.offers">`: Paid duel offer cards (`GET /v1/duels/paid`, `refetchInterval: 8000`) showing title, Qs/seconds, exam, entry coins vs prize coins, open/waiting room counts, and one of:
   - Red ineligibility reason if `!o.eligible`
   - Light `"You are in this duel"` resume CTA if `o.myRoom`
   - Primary `"Join · N coins"` / `"All rooms busy"` / `"Joining…"` CTA (`disabled={full || !canAfford || busy}`). Below it, if `balance !== null && !canAfford`, tappable shortfall prompt (`coinDuels.needCoins`) triggers telemetry (`coin_duel` / `shortfall_topup`) and `emitPetIntent({ type: 'coin_shortfall', kind: 'duel', ... })` so Pet offers coin top-up guidance (`CoinDuels.tsx:72-97`).

### 4.5 Sub-Tab 4: `leagues` (`<DuelLeagues header={topHeader} />`, `DuelHub.tsx:110-150`)
1. `<PetAnchor id="league.tiers">`: Horizontal sorted tier badges (`minRating+` from `config['duels.settings'].tiers`).
2. `<PetAnchor id="league.leaderboard">`: `"Duel leaderboard"` (`GET /v1/duels/leaderboard`) rows with rank, `Avatar`, name, tier + wins, rating, and amber border highlight when `r.isMe`.

---

## 5. Interaction Tracing Summary

| Control | File:Line | API / Nav / Error |
| :--- | :--- | :--- |
| Top Segment Tabs | `arena.tsx:108` | `setTab(x)`; lazily enables `tournaments` query or swaps child tab view |
| Group / Exam / Entry Chips | `arena.tsx:124-138` | Updates query params (`group`, `examId`, `entry`), triggers `GET /v1/tournaments` |
| `TournamentCard` | `TournamentCard.tsx:54-56` | `router.push('/tournament/' + t.slug)` |
| Clear Filters (`arena.clearFilters`) | `arena.tsx:191-199` | Resets `examId` and `entry` to `undefined` |
| Duel `Find a match` | `DuelHub.tsx:76` | `router.push('/duels/play', { examId })` |
| Duel `Challenge a friend` | `DuelHub.tsx:30-40, 77` | `POST /v1/duels/challenge` -> `/duels/play?host=...`; `Alert.alert` on error |
| Duel `Join` with Code | `DuelHub.tsx:81` | Disabled `<4` chars -> `router.push('/duels/play', { join })` |
| Coin Duel `Join` / Resume | `CoinDuels.tsx:124-142` | If `myRoom` -> `/duels/play?paid=1&room=...`; else `POST /v1/duels/paid/offers/${id}/join`, invalidates `['wallet']` & `['paid-duels']`, routes to `/duels/play`; `Alert.alert` on error |
| Coin Duel Shortfall Notice | `CoinDuels.tsx:74-90` | Emits `PetIntent` (`coin_shortfall`) + funnel telemetry |

- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)
