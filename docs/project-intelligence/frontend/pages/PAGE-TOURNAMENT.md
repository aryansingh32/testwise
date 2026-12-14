# Tournament Detail & Results Pages (`tournament/[slug]/*`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Exhaustive line-by-line static analysis of tournament detail, registration/start lifecycle, countdown synchronization, and tournament leaderboard/results flows in `apps/mobile/src/app/tournament/[slug]/`.

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/tournament/[slug]/index.tsx` | 354 | 1–354 |
| `apps/mobile/src/app/tournament/[slug]/results.tsx` | 164 | 1–164 |
| `apps/mobile/src/components/TournamentActions.tsx` | 142 | 1–142 |
| `apps/mobile/src/components/TournamentCard.tsx` | 134 | 1–134 |
| `apps/mobile/src/lib/proctor/startProctored.ts` | 11 | 1–11 |

---

## 2. Page 1: Tournament Detail (`tournament/[slug]/index.tsx`)

### 2.1 Page Identity
- **Name:** `TournamentDetail` / `Detail` (`tournament/[slug]/index.tsx:57-334`)
- **Route:** `/tournament/[slug]`
- **Parent Layout:** `SessionStack` (`_layout.tsx` via `STUDENT_ROUTES` `"tournament/[slug]/index"` — requires authenticated `user?.onboarded`)
- **Entry Points:**
  - `TournamentCard` (`TournamentCard.tsx:54-56`) on `/home`, `/arena`, and `/tests?tab=tournaments`
  - `HeroCarousel` (`HeroCarousel.tsx:227`) / `MarketplaceBannerCarousel` (`MarketplaceBannerCarousel.tsx:42`) with `linkType: 'TOURNAMENT'`
  - `ContinueCard` on `/home` (when `tournamentSlug` present without `attemptId`)
- **Theme & Platform:** Dark Arena theme (`<Screen theme={arena} edges={[]}>`, `tournament/[slug]/index.tsx:174`); centered `maxWidth: 960` body (`:175`), `maxWidth: 920` sticky footer (`:353`).
- **Pet Integration (`tournament/[slug]/index.tsx:63, 76, 176-331`):** `usePetPage({ route: `/tournament/${slug ?? ''}`, pageKey: 'contest_detail', scrollKey: 'contest-detail', dark: true })`; scroll container `'contest-detail'`; anchors: `contest.hero` (loading/error header fallback + hero), `contest.back`, `contest.share`, `contest.trust`, `contest.prizes`, `contest.feeBreakdown`, `contest.schedule`, `contest.eligibility`, `contest.rules`, `contest.refundPolicy`, `contest.action` (`funnel="contest"`).

### 2.2 Detailed Data & Control Flow

```mermaid
flowchart TD
    A["Mount /tournament/[slug]"] --> B["GET /v1/tournaments/:slug (auth:false, 20s poll if SCHEDULED|REG_OPEN|REG_CLOSED|LIVE)"]
    A --> C["TournamentActions: GET /v1/tournaments/:slug/me (20s poll)"]
    B --> D["Track contest detail_view once per slug"]
    C --> E["Subscribe query cache: track registered / waitlisted / entered funnels"]
    F["useTournamentClock expired"] -->|invalidate 5 queries every 3s| B
    G["Tap CTA in TournamentActions"] -->|REG_OPEN & canRegister| H["POST /v1/tournaments/:slug/register {idempotencyKey}"]
    H -->|checkout incomplete| I["CheckoutSheet"]
    H -->|completed or wallet| J["Refresh me/tournament/home/my-tournaments/wallet"]
    G -->|canStart| K["POST /v1/tournaments/:slug/attempt"]
    K -->|OK| L["/exam/[attemptId]"]
    K -->|ApiError PROCTOR_CHECK_REQUIRED| M["/exam/check?kind=tournament&ref=:slug"]
    G -->|attempt submitted or resultAvailable| N["/tournament/[slug]/results"]
```

- **Telemetry (`tournament/[slug]/index.tsx:92-171`):**
  - Logs `trackTelemetryFunnel('contest', 'detail_view', ...)` once per slug (`:92-100`).
  - Subscribes to React Query cache updates on `['tournament-me', d.slug]` to emit `registered`, `waitlisted`, and `entered` (`:111-149`).
  - Subscribes to `anchors?.onInteraction` on `contest.action` to emit `entry_tap` (`me?.canStart`) or `register_tap` (`me?.canRegister && (REG_OPEN || PENDING_PAYMENT)`) (`:151-165`).
- **Clock Sync (`TournamentCard.tsx:18-43`):** `useTournamentClock` counts down to `endsAt` (`LIVE`), `registrationOpensAt` (`SCHEDULED`), `registrationClosesAt` (`REG_OPEN`), or `startsAt` (`REG_CLOSED`). Once `expired` (`active && c.done`), polls query invalidation across `['tournament', 'tournaments', 'tournament-me', 'home', 'my-tournaments']` every `3_000ms` until status transitions (`:35-41`).

### 2.3 Complete Visual Structure (Rendering Order)
1. **Loading / Error State (`:71`):** Renders `<DetailState title={t('arena.tournaments')} fallback="/arena" theme={arena} ... petAnchorId="contest.hero" right={<PetHelpButton dark />} />`.
2. **Hero Gradient (`:176-229`, `PetAnchor="contest.hero"`):**
   - `LinearGradient` from `d.bannerColor` to `#050A1A`.
   - Top bar (`:178-192`): `48x48` circular/rounded Back button (`contest.back`), `<PetHelpButton dark />`, and `48x48` Share button (`contest.share`).
   - Pill strip (`:193-197`): `LIVE` pill (if `d.status === 'LIVE'`), format pill (`tournament.formats.${d.format}`), optional localized `d.exam` pill.
   - Title (`:198`): `28px` extrabold white `L(d.titleEn, d.titleHi)`.
   - Countdown badge (`:200-205`): shown when `clock.active && d.status !== 'CANCELLED'`.
   - Stats trio (`:207-219`): Questions (`d.questionCount`), Minutes (`d.durationMinutes`), Winners (`d.winnerCount`).
   - Registration capacity progress bar (`:221-227`): `fill = participantCount / maxParticipants` (min width `2%`), registered ratio + seats left (`en-IN` formatted).
3. **Body Blocks (`:231-326`, padding `20`, gap `14`):**
   - **Transparency Trust Banner (`:232-240`, `contest.trust`):** `shield-checkmark` green badge + `tournament.transparencyTitle` / `tournament.transparencyBody`.
   - **About Block (`:242-246`, conditional `d.descriptionEn`):** `<Expandable>` collapses text `> 220` chars to `4` lines with `+` / `−` toggle. Note: `d.descriptionHi` alone without `d.descriptionEn` skips rendering (`:242` checks `d.descriptionEn`).
   - **Prize Table (`:248-270`, `contest.prizes`):** Maps `d.prizeTiers` (`#fromRank` or `#fromRank–toRank`, highlights index `0`, formats rupees + localized non-cash reward) + `fundedBy` attribution (`d.sponsorName ?? t('tournament.funding.${d.fundingSource}')`), or `tournament.noPrizes`.
   - **Fee Breakdown (`:272-283`, `contest.feeBreakdown`):** Free notice (`entryMode === 'FREE'`) or entry fee (`coinPrice(d.entryFeePaise)`) + optional `platformFeePercent%`.
   - **Schedule (`:285-293`, `contest.schedule`):** `registrationOpensAt`, `registrationClosesAt`, `startsAt`, `endsAt` (`formatDateTime(..., language)`), plus duration.
   - **Eligibility (`:295-300`, `contest.eligibility`):** Joins `audience`, `classLevels`, `minAge–maxAge`, or `tournament.eligibleEveryone`, plus optional `minParticipants > 1` notice.
   - **Rules & Scoring (`:302-307`, `contest.rules`):** Conditional `<Expandable>` blocks when `d.rulesEn || d.scoringEn`.
   - **Refund Policy (`:308-312`, `contest.refundPolicy`):** Conditional `<Expandable>` block when `d.refundPolicyEn` is truthy.
   - **Rule Changes Log (`:314-325`):** Lists `d.ruleChanges` timestamps + localized summary or `tournament.noRuleChanges`.
4. **Sticky Bottom Footer (`:329-331`, `contest.action`):** Wraps `<TournamentActions d={d} />` with bottom safe-area inset (`16 + insetsBottom`).
5. **Embedded Modal:** `<CheckoutSheet />` inside `TournamentActions.tsx:131-135`.

### 2.4 Interaction Matrix (`tournament/[slug]/index.tsx` & `TournamentActions.tsx`)

| Control | File:Line | Condition / Disabled | Action / Handler | API / Navigation |
| :--- | :--- | :--- | :--- | :--- |
| Back button | `index.tsx:180-182` | Always enabled | `router.canGoBack() ? back() : replace('/arena')` | Pop or replace `/arena` |
| Share button | `index.tsx:187-189` | Always enabled | `Share.share({ message })` | Native/web share sheet |
| `<Expandable>` block | `index.tsx:39-44` | `text.length > 220` | Toggles `open` boolean | Local state |
| Cancel registration | `TournamentActions.tsx:80-84, 123-127` | Shown only if `me?.canCancel` | `Alert` confirm -> `POST /v1/tournaments/:slug/cancel` | Refreshes `tournament-me`, `tournament`, `home`, `my-tournaments` |
| Primary CTA Button | `TournamentActions.tsx:106-115, 130` | Priority state machine (see below); disabled while `busy` or terminal/waiting states | `register` / `start` / `viewResults` | See state mapping below |
| `<CheckoutSheet>` | `TournamentActions.tsx:131-135` | `checkout != null` | `onClose` / `onPaid` clears state & refreshes | Handles Razorpay/coins checkout |

**Primary CTA Priority State Machine (`TournamentActions.tsx:106-115`):**
1. `d.status === 'CANCELLED'` -> `"Cancelled"` (disabled)
2. `me?.canStart` -> `"Resume"` (`attempt.status === 'IN_PROGRESS'`) or `"Start"`, triggers `POST /v1/tournaments/:slug/attempt` (`start`)
3. `me?.attempt && me.attempt.status !== 'IN_PROGRESS'` -> `"View Results"` -> `/tournament/[slug]/results`
4. `me?.resultAvailable && ['LIVE', 'IN_REVIEW', 'FINAL', 'REWARDS_APPROVED', 'CLOSED'].includes(d.status)` -> `"View Results"` -> `/tournament/[slug]/results`
5. `status === 'PENDING_PAYMENT' && me?.canRegister` -> `"Pay Now"` -> `register`
6. `status === 'CONFIRMED' && (REG_OPEN || REG_CLOSED)` -> `"Starts in <clock>"` (disabled)
7. `status === 'WAITLISTED'` -> `"Waitlisted"` (disabled)
8. `d.status === 'REG_OPEN'` -> `"Register · Free / CoinPrice"` -> `register` (disabled if `!me?.canRegister`)
9. `d.status === 'SCHEDULED'` -> `"Opens in <clock>"` (disabled)
10. Fallback -> `"Registration Closed"` (disabled)

**Error Handling (`TournamentActions.tsx:52-66`):** `run()` catches errors and routes through `usePurchaseError('/tournament/' + encodeURIComponent(d.slug))` (`components/Wallet.tsx:48-81`), opening the insufficient-coins top-up prompt on `INSUFFICIENT_COINS` (for `PAID` tournaments, passing verified coin amount) or a localized alert.

---

## 3. Page 2: Tournament Results & Leaderboard (`tournament/[slug]/results.tsx`)

### 3.1 Page Identity
- **Name:** `TournamentResults` (`tournament/[slug]/results.tsx:37-153`)
- **Route:** `/tournament/[slug]/results`
- **Parent Layout:** `SessionStack` (`_layout.tsx` via `STUDENT_ROUTES` `"tournament/[slug]/results"`)
- **Entry Points:** `TournamentActions` CTA (`TournamentActions.tsx:109-110`), `result/[attemptId].tsx:89` (when `r.tournamentSlug` present).
- **Theme & Layout:** Dark Arena theme (`<Screen theme={arena}>`), `<FlatList>` `maxWidth: 760` centered (`:70`), pull-to-refresh white spinner (`:69`).
- **Pet Integration (`tournament/[slug]/results.tsx:42-43, 50, 62, 80, 134, 143-148`):** `usePetPage({ route: `/tournament/${slug ?? ''}/results`, pageKey: 'contest_results', scrollKey: 'contest-results', dark: true })`; scrollKey `'contest-results'`; anchors `ranking.overview`, `ranking.summary`, `ranking.verify`, `ranking.leaderboard`.

### 3.2 Data Fetching & Polling
- Queries `GET /v1/tournaments/${slug}/results` (`queryKey: ['tournament-results', slug]`, `:44-48`).
- Auto-refreshes every `20_000ms` while `r.resultStatus === 'LIVE'` (`:47`).

### 3.3 Complete Visual Structure (Rendering Order)
1. **Loading / Error State (`:50`):** `<DetailState title={t('results.title')} fallback="/arena" theme={arena} ... right={<PetHelpButton dark />} />`.
2. **Header (`:62`):** `<Header title={L(r.titleEn, r.titleHi) ?? ''} theme={arena} fallback="/tests" petAnchorId="ranking.overview" right={<PetHelpButton dark />} />` *(note: fallback differs between Loading `/arena` and Loaded `/tests`)*.
3. **ListHeader (`:71-140`):**
   - Status pill (`FINAL` green / `PROVISIONAL` amber / `LIVE` red) + participant count (`:73-76`).
   - Result status explanatory note (`finalNote`, `provisionalNote`, or `liveNote`) (`:77`).
   - **Personal Result Card (`meCard`, `:79-132`, `PetAnchor="ranking.summary"`):** shown if `r.me` exists:
     - 3-column metrics (`Rank` with `<MotionCue>`, `Score`, `Percentile` rounded).
     - Unranked notice (`!me.rank && !me.disqualified`) or disqualification reason (`me.disqualified`).
     - Reward box (`me.rewardStatus !== 'NONE'`): trophy + rupees/reward title; shows `WITHHELD` text or 3-step progress bar (`ELIGIBLE` -> `APPROVED` -> `PAID`) (`:18, 98-119`).
     - Action pills (`:120-129`): **Review** (`/result/${me.attemptId}`) and conditional **Appeal** (`/support/new?category=RESULT_APPEAL&tournamentId=...` only when `r.resultStatus === 'PROVISIONAL'`).
   - **Verify Integrity Button (`:133-137`, `ranking.verify`):** shown if `r.verifyUrl` is non-null; calls `Linking.openURL(resolveMediaUrl(r.verifyUrl) ?? r.verifyUrl!)`.
   - Leaderboard section heading (`:138`).
4. **Leaderboard Rows (`:20-35, 141-150`):** `<FlatList>` rendering `<Row>` (rank with `<MotionCue>`, `<Avatar>`, display name + `"You"` badge if `isMe`, accuracy + duration, score; dimmed to `0.5` opacity if `disqualified`; highlighted amber border if `isMe`). Index `0` wrapped in `ranking.leaderboard`. Empty list renders `<StateView icon="podium-outline" title={t('results.noResults')} />`.

### 3.4 Interaction Matrix (`tournament/[slug]/results.tsx`)

| Control | Line | Condition | Handler / Navigation |
| :--- | :--- | :--- | :--- |
| Header back | `62` | Always | `router.canGoBack() ? back : replace('/tests')` (or `/arena` while loading `:50`) |
| Pull-to-refresh | `69` | Loaded | `refetch()` |
| Review Answers pill | `121-123` | `me != null` | `router.push({ pathname: '/result/[attemptId]', params: { attemptId: me.attemptId } })` |
| Appeal Result pill | `124-128` | `me != null && r.resultStatus === 'PROVISIONAL'` | `router.push({ pathname: '/support/new', params: { category: 'RESULT_APPEAL', tournamentId: r.tournamentId, subject: ... } })` |
| Verify Results button | `133-136` | `r.verifyUrl` truthy | `Linking.openURL(resolveMediaUrl(r.verifyUrl) ?? r.verifyUrl!)` |

---

## 4. Verification Status & Known Limitations

- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**) — Complete code path inspected across all 4 component/page files (`650+` lines). Typecheck passes (`tsc --noEmit` exit `0`). No live Socket/API runtime execution performed in this workstream.
- **Known Limitations / Observations:**
  - `tournament/[slug]/index.tsx:242, 308`: Conditional gates check `d.descriptionEn` and `d.refundPolicyEn`, ignoring Hindi-only values if English fields were ever empty.
  - `tournament/[slug]/results.tsx:50 vs 62`: Loading/error state sets Header fallback to `/arena`, whereas loaded screen sets fallback to `/tests`.
  - `tournament/[slug]/index.tsx:41-44`: `<Expandable>` collapses/expands using `+` / `−` glyphs without `accessibilityRole="button"` or `accessibilityState={{ expanded }}`.

## 5. Related Documents
- [Tab: Arena (Contests, Duels & Leagues)](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-TAB-ARENA.md)
- [Exam Player Page](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-EXAM-PLAYER.md)
- [Exam Pre-Flight Device Check Page](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-EXAM-CHECK.md)
- [Result, Analysis & Mistakes Pages](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-RESULT-ANALYSIS-MISTAKES.md)
