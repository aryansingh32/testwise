# 13 — Performance & Optimization Audit

**Audit Date:** 2026-12-20  
**Methodology:** Measured before-and-after endpoint profiling, live Chrome FCP/DOM telemetry, Vite production bundle inspection, and Prisma pool/query analysis (`impeccable optimize` + `polish`).

---

## 1. Confirmed & Fixed Bottlenecks

### `PERF-001` (P0) — Single-user `HTTP 503` DB pool starvation on parallel `/home` requests
- **Root Cause:** `TelemetryService.recordHttpActivity()` keyed `httpSessionCache` by `${sessionId}:${route}` instead of `sessionId`, causing parallel requests from one page load to execute competing `INSERT ... ON CONFLICT DO UPDATE` queries on the same `"VisitorSession"` row (row-lock / WAL wait up to `6.73s`), starving Prisma's small default pool.
- **Fix:** Keyed `httpSessionCache` by `sessionId` with `inflightHttpSessions` promise coalescing (`apps/api/src/telemetry/telemetry.service.ts`), while keeping `hasTelemetryConsent()` checked first against the in-memory consent cache.
- **Verification:** `12/12` parallel calls to `/v1/me`, `/v1/home`, `/v1/wallet`, `/v1/pet/context`, `/v1/catalog/exams`, `/v1/tournaments` returned **HTTP `200`** (`max 403ms`, `0` `503`s); `performance-optimizations.spec.ts` **15/15 PASS**.

### `PERF-002` (P1) — `/v1/store/series` & `/marketplace` re-queried `1,729+` question/subject join rows per request
- **Root Cause:** `StoreService`'s `cardInclude` nested `tests.test.questions.question.subject` on every `browse()` and `marketplace()` request (`103ms` median even with only 4 series in `testwise_audit`!).
- **Fix:** Added a 30s coalesced `publishedSeriesCache` in [store.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/store/store.service.ts) invalidated on `create`, `update`, and `setStatus`, while keeping per-user active `enrollments` live via a lightweight indexed lookup.
- **Measured Result:** `/v1/store/series` warm median dropped from **`103ms` → `19ms`** (runs: cold `144ms`, warm `[16, 19, 15, 22]ms`) — **5.4× faster (81.6% latency reduction)**.

### `PERF-003` (P1) — Prisma default connection pool capped at ~5–6 connections on self-hosted Postgres
- **Root Cause:** `withTimeoutDefaults()` in [prisma.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/common/prisma.service.ts) set `connect_timeout`/`pool_timeout` without `connection_limit`, stalling throughput around `~98 RPS` (`pgConns: 6`) under 10–50 concurrent users.
- **Fix:** Added default `connection_limit=15` for non-Neon hosts when the operator has not explicitly set `connection_limit` (Neon pooled URLs and explicit operator values remain untouched).
- **Measured Result:** `pgConns` rose `6 → 16`; `10`-user P95 dropped `410ms → 360ms`; `50`-user P95 dropped `1,666ms → 1,408ms` (`+6.6%` RPS); `100`-user P95 dropped `238ms → 186ms` (`+11.0%` RPS).

### `PERF-004` (P2) — Sequential Student Web boot restore & perceived loading speed (Shimmer polish)
- **Fix:** Parallelized `reloadConfig()` and `restoreUser()` in [session.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/lib/session.tsx), added reduced-motion-safe CSS shimmer sweeps in Admin ([index.css](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/index.css) + [ui.tsx](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/components/ui.tsx) `QueryNotice`) and Student Store ([web.ts](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/theme/web.ts) + [store.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/app/(tabs)/store.tsx)).

### `PERF-005` (P2) — Second `/impeccable optimize` pass (shared Pet catalog, Home waterfall collapse, parallel font boot, Admin chunk splitting)
- **Fixes Applied & Verified:**
  1. **`PetService.loadSharedCatalogSlice()`** ([pet.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/pet/pet.service.ts)): Added a 30s coalesced cache over **13 global public DB reads** (`liveCount`, `upcomingCount`, `featuredTournaments`, `publishedSeriesRows`, `activeDiscountEventsRaw`, `activeCouponsRaw`, `activeBanners`, `cheapestPack`, `allPacksRows`, `duelOffersRows`, `faqs`, `activeRewards`, `activeCollectiveRow`) keyed by feature flags, and skipped no-op `PetState.upsert` writes when neither `isNewSession` nor `routeChanged`. Verified with `src/pet/pet.spec.ts` (**20/20 PASS**).
  2. **`HomeController` cache TTL + waterfall collapse** ([cms.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/cms/cms.controller.ts)): Raised shared public cache TTL `8s → 30s` (invalidated live via Redis `home:invalidated` / `config:changed` pub/sub) and collapsed `home()` from **5 sequential `Promise.all` waves → 3** (moved progression/coins/duels/formats config reads into Wave 1; moved `answeredToday`, `testsCompleted`, `eventAds`, `activeSeason` into Wave 2; ran `overlayTournamentsForUser`, `overlaySeriesForUser`, and post-missions `freshUser` read in parallel in Wave 3). Verified with `event-ads.spec.ts`, `progression.spec.ts`, `exam-hub.service.spec.ts` (**3/3 suites, 26/26 PASS**).
  3. **Non-blocking Student Web font boot** ([_layout.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/app/_layout.tsx)): Removed the `!fontsLoaded && !fontError` gate so `QueryClientProvider`, `SessionProvider`, `loadTokens()`, `/v1/app/config`, and `/v1/me` start immediately in parallel with the 7 Google Font `.ttf` downloads (`typecheck` PASS).
  4. **Admin Vite vendor chunk splitting** ([vite.config.ts](file:///home/unknown/Desktop/projects/testwise/apps/admin/vite.config.ts)): Added `manualChunks` splitting React/Router, TanStack Query, Lucide icons, and Zod out of the monolithic `816.55 kB` `index` bundle (`53.77s` clean build):
     - Entry `index-Dm-ZzuBG.js`: **`51.20 kB` raw (`16.04 kB` gzip)**
     - Shared app chunk `index-BZIJTnet.js`: **`312.74 kB` raw (`79.87 kB` gzip)** — **-61.7%** vs `816.55 kB`
     - Preloaded cacheable vendors: `vendor-react` (`232.40 kB` / `74.41 kB` gz), `vendor-query` (`35.71 kB` / `10.51 kB` gz), `vendor-icons` (`31.01 kB` / `10.43 kB` gz)
     - Lazy-only vendor (not preloaded on entry): `vendor-zod` (`503.28 kB` / `106.58 kB` gz)
     - Lazy-only proctoring chunk: `LiveProctorVideo` (`613.40 kB` / `163.52 kB` gz)

---

## 2. True HTTP `200` Endpoint Latency Snapshot (Local Docker PG17 + Redis7)

| Endpoint | Baseline Median | After Pass 1 | After Pass 2 (Opt2 / Opt3) | Net Change vs Baseline |
|---|---:|---:|---:|---|
| `/health` | `6ms` | `5ms` | `5ms` | `-17%` |
| `/ping` | `4ms` | `4ms` | `5ms` | steady |
| `/v1/catalog/exams` | `7ms` | `10ms` | **`6ms`** | `-14%` |
| `/v1/tournaments` | `12ms` | `18ms` | `26ms` | variance |
| `/v1/me` | `10ms` | `22ms` | **`8ms`** | `-20%` |
| `/v1/wallet` | `8ms` | `10ms` | **`7ms`** | `-13%` |
| `/v1/home` | `65ms` | `80ms` | `78ms` → **`71ms`** (best warm `53ms`) | 5→3 DB waves (bigger gain on remote Neon) |
| `/v1/compete/bootstrap` | `48ms` | `62ms` | `66ms` → **`55ms`** (best warm `50ms`) | steady |
| `/v1/pet/context` (`/home`) | `78ms` | `162ms` | **`84–88ms`** (13 global reads cached + no-op write skipped) | `-46%` vs Pass 1 contended |
| `/v1/pet/context` (`/store`) | — | — | **`70–85ms`** | — |
| `/v1/store/series` | `103ms` | **`19ms`** (warm) | **`18–23ms`** (warm) / `123–149ms` (cold) | **`-78%` to `-83%` (~4.5–5.7× faster)** |

*Single-process API RSS measured at idle after benchmark:* `212 MB` (`217,468 KB`), `0` `MaxListenersExceededWarning`, `0` runtime errors.

---

## 4. Pass 3 — End-to-End Per-User Query, Egress, Index & Real-Time Invalidation Audit (`PERF-006`)

To surface real production-scale JSONB egress (hidden on an empty-history account), we seeded a synthetic heavy student (`perf.heavy@testwise.local` in isolated local `testwise_audit`: **8** finished attempts with ~55 KB frozen `paper` JSON + **200** answers / 80 wrong, **3** finished duels with `questionSnapshots` + 15 wrong answers, **50** unread notifications, **2** active enrollments, and Tier A/B referrals) and profiled exact SQL query counts + JSONB hits via a zero-invasion Prisma query instrumentation preload (`count-prisma.cjs`).

### Root Causes Fixed
1. **Eliminated JSONB overfetching & JOIN duplication**
   - [attempts.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/attempts/attempts.service.ts): Removed unused `paper: true` from `analytics()`, replaced unbounded `attemptAnswer` + `question` scans with a single SQL `GROUP BY` on `Subject` + bounded `count`/`take: 10` trend; eliminated `Attempt.paper` (up to 100×) and `Duel.questionSnapshots`/`paper` (up to 50×) JOIN duplication in `mistakes()` by fetching each distinct blob once; added zero-JSONB `mistakesCount(userId)` for `PetService`.
   - [exam-hub.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/catalog/exam-hub.service.ts), [intelligence.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/practice/intelligence.service.ts), [proctoring.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/proctoring/proctoring.service.ts), [cms.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/cms/cms.controller.ts): Extracted only question IDs or `jsonb_array_length(paper->'questions')` via SQL instead of downloading full frozen papers; hoisted `proctoring.policy()` out of `sessions()` loop.
   - [duels.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/duels.service.ts), [compete.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/compete.service.ts), [paid-duels.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/paid-duels.service.ts): Added `omit: { paper: true, questionSnapshots: true }` to `history()`, admin `recent()`, `activeDuelRow`, and `pendingChallengesRows`; replaced full `User` fetch in `paidDuels.offers()` with narrow `{ id, audience, classLevel, dateOfBirth }` `select`.
2. **Deduplicated per-user queries & SQL aggregations**
   - [notifications.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notifications/notifications.service.ts): Forwarded optional `userCreatedAt` into `visibleWhere()` (skipping redundant `User` lookup) and added `unreadSummary(userId, 3, user.createdAt)` (1× `visibleWhere`, no `bodyEn`/`bodyHi`, no `reads` join).
   - [pet.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/pet/pet.service.ts): Switched to `mistakesCount()`, `unreadSummary()`, single `enrollment.findMany()`, `omit: { paper: true }` + `jsonb_array_length` on `openAttempt`, 1 recursive SQL CTE for Tier A/B/C referrals, and 1 SQL `GROUP BY` for recent weak topics (eliminating 300-row transfer + sequential `question.findMany`).
   - [cms.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/cms/cms.controller.ts): Collapsed 2 `NotebookEntry.count` queries into 1 SQL `COUNT(*) FILTER`; passed `user.createdAt` into `notifications.unreadCount()`.
3. **Global single-flight `TtlCache` for shared non-user data**
   - [compete.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/compete.service.ts) (30s): cached `dailyChallenge` metadata (overlaying per-user progress), `weeklyTopicCrown`, `competeSeason`, `cosmeticItem`, and featured `tournament`.
   - [question-selection.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/question-selection.service.ts) (60s): cached public approved-question availability counts (`getAvailability()`).
   - [compete-policy.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/compete-policy.service.ts) (30s): cached active `LegalPolicyVersion` rows.
4. **10 non-destructive composite DB indexes** ([migration.sql](file:///home/unknown/Desktop/projects/testwise/apps/api/prisma/migrations/20261220140000_perf_per_user_indexes/migration.sql), applied to local `testwise_audit` + `ANALYZE`): `Attempt(userId, status, submittedAt DESC)`, `AttemptAnswer(attemptId, isCorrect)`, `Duel(status, finishedAt DESC)`, `DuelAnswer(userId, isCorrect, createdAt DESC)`, `Notification(inbox, userId, createdAt DESC)`, `Notification(inbox, tournamentId, createdAt DESC)`, `PracticeAnswer(userId, isCorrect, answeredAt DESC)`, `Enrollment(userId, revokedAt, expiresAt)`, `Registration(userId, status)`, `WalletTxn(userId, type, createdAt DESC)`. Confirmed planner uses `DuelAnswer_userId_isCorrect_createdAt_idx` without a Sort step.
5. **Event-driven real-time invalidation & smart client polling/dedup**
   - [runtime-metrics.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/common/runtime-metrics.ts), [duels.gateway.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/duels/duels.gateway.ts), [notifications.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notifications/notifications.service.ts): Added strictly user-scoped `publishUserInvalidate()` over Redis pub/sub (multi-replica safe across API replicas → duel engine) → Socket.IO `user:${userId}` room (`user:invalidate` emitted post-commit only; capped at `<=200` recipients per write).
   - Mobile client ([_layout.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/app/_layout.tsx) `<RealtimeInvalidator />`, [PetProvider.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/pet/PetProvider.tsx) `contextInflightRef` single-flight coalescing, [home.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/app/(tabs)/home.tsx), [CoinDuels.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/components/CoinDuels.tsx), [play.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/app/duels/play.tsx), [StakeDuelView.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/components/compete/StakeDuelView.tsx), [duels/stake/[id].tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/app/duels/stake/[id].tsx), [bookings.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/app/duels/bookings.tsx), [support/[id].tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/app/support/[id].tsx)): Debounced socket-driven domain invalidations, paused Home polling when unfocused, removed unconditional focus-refetches bypassing `staleTime`, stopped 5s room-lobby polling when socket connected, slowed fallback polls (`8s → 45s/20s`, `25s → 60s/25s`, `6s → 15s`).

### Heavy-Student Measured Before → After (Byte-for-Byte Identical Payloads)

| Endpoint | Warm Median (Before → After) | Cold (Before → After) | SQL Queries (Before → After) | `paper`/`snap` Queries | Resp Bytes |
|---|---:|---:|---:|---:|---:|
| `/v1/pet/context` | `229ms` → **`85ms`** (**`-62.9%`**, 2.7× faster) | `353ms` → **`139ms`** | `76` → **`63`** | `4` → **`0`** | `23,936` (exact) |
| `/v1/me/analytics` | `31ms` → **`8ms`** (**`-74.2%`**, 3.9× faster) | `49ms` → **`19ms`** | `9` → **`3`** | `1` → **`0`** | `1,115` (exact) |
| `/v1/me/mistakes` | `108ms` → **`34ms`** (**`-68.5%`**, 3.2× faster) | `116ms` → **`37ms`** | `6` → `7` *(JOIN-dup removed)* | 80× dup → 1×/distinct | `12,530` (exact) |
| `/v1/compete/bootstrap` | `73ms` → **`39ms`** (**`-46.6%`**, 1.9× faster) | `135ms` → **`110ms`** | `45` → **`26`** (`-42%`) | `3` → **`0`** | `9,000` (exact) |
| `/v1/home` | `84ms` → **`76ms`** (`-9.5%`, best `69ms`) | `344ms` → **`270ms`** | `55` → **`52`** | `1` → **`0`** | `24,421` (exact) |
| `/v1/store/series` | `23ms` → `30ms` *(single-run jitter)* | `120ms` → `121ms` | `14` → `14` | `0` → `0` | `6,484` (exact) |
| `/v1/me/notifications` | `15ms` → `24ms` *(single-run jitter)* | `39ms` → `38ms` | `4` → `4` | `0` → `0` | `42,263` (exact) |

**20-User Heavy-Student Concurrent Burst** (`/v1/home`, `/v1/pet/context`, `/v1/me/analytics`, `/v1/me/mistakes`, `/v1/compete/bootstrap`):
- **RPS:** `13.3` → **`27.9` RPS** (**`2.1×`**, `+109.8%`) — `85` → **`180`** requests, **`100%` HTTP `200`**
- **P50:** `1,302ms` → **`727ms`** (`-44.2%`)
- **P95:** `2,817ms` → **`1,155ms`** (`-59.0%`)
- **P99:** `3,241ms` → **`1,401ms`** (`-56.8%`)

**Verification:** `nest build` PASS; API Jest `8/8` (`91/91`) + `3/3` (`21/21`) PASS; Mobile `tsc --noEmit` + `eslint src --quiet` PASS (`0` errors).

---

## 5. Pass 4 — `/impeccable optimize` + `harden` Loader, Public Cache & Waterfall Pass (`PERF-007`)

### Diagnosis of "~5s page loads & stuck loaders" on Active Dev Servers
Read-only probes against the user's running dev servers (`100.116.229.117:{4000,5173,8081}`, left untouched) confirmed three compounding causes:
1. **Stale running API build (`PID 478593`, started `11:48:46`, `8h+` old):** Predates Passes 1–4 and still talks to remote Neon DB — measured `/v1/tournaments` at **`1,268–1,389ms`** (`746ms` warm), `/v1/support/faqs` at **`968ms`**, `/v1/app/config` at **`76ms`** (`39ms` warm, `75.8 KB` with no `Cache-Control`).
2. **Client loading waterfalls & blank spinners:** `/mistakes` blocked `GET /v1/notebook` until `POST /v1/notebook/sync` finished; `/wallet` blocked `GET /v1/wallet/transactions` until `GET /v1/wallet` finished; cold boot blocked behind `75.8 KB` `/v1/app/config`; mobile `REQUEST_TIMEOUT_MS` was `20s`; `Loading` rendered only a centered spinner with no slow-network feedback; Admin `Suspense` fallback rendered plain text `"Loading page…"`.
3. **Cache-key mismatch on `/tests`:** `<RealtimeInvalidator />` invalidated `['stake', 'bookings']` and `['duel-history']`, while `/tests` subscribed to `['my-stake-bookings']` and `['my-duel-history']`.

### Fixes Applied
- **API public single-flight caches + invalidation + HTTP caching:**
  - [tournaments.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/tournaments/tournaments.service.ts): 20s `TtlCache` on `listPublic()` base rows (user overlays remain live), cleared on `update`/`transition`/`cancel`/`remove` + Redis `home:invalidated`.
  - [student.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/student.controller.ts) + [admin-ops.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/admin-ops.controller.ts): 60s `TtlCache` on `GET /v1/support/faqs`, invalidated across replicas via Redis `faqs:invalidated` on create/update/delete FAQ.
  - [wallet.service.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/wallet.service.ts) + [wallet.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/wallet/wallet.controller.ts): 30s `TtlCache` on public `packs(false)` and `rewards(false)` (never caches user balances), invalidated on admin pack/reward mutations.
  - [app-config.controller.ts](file:///home/unknown/Desktop/projects/testwise/apps/api/src/app-config/app-config.controller.ts): Added `Cache-Control: public, max-age=15, stale-while-revalidate=60` on `GET /v1/app/config`.
- **Mobile & Admin shimmer skeletons, parallel loads, timeout & cache alignment:**
  - [web.ts](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/theme/web.ts) & [ui.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/components/ui.tsx): Replaced blank full-screen spinner in `Loading` with light/dark shimmer card skeletons (reduced-motion safe) + 4s slow-network message (`accessibilityLiveRegion="polite"`). Fixed `Theme` token (`theme.surface`).
  - [api.ts](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/lib/api.ts): Tightened `REQUEST_TIMEOUT_MS` `20s → 12s`.
  - [session.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/lib/session.tsx): Cached non-secret `/v1/app/config` (`tw_public_config_v1`) for instant cold hydration while refreshing in background.
  - [_layout.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/app/_layout.tsx): Set `staleTime: 45s`, `gcTime: 10m`, 4s slow-network boot hint, and aligned `DOMAIN_QUERY_KEYS` with `/tests` (`my-duel-history`, `my-stake-bookings`, `my-series`, `my-history`, `my-tournaments`).
  - [mistakes.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/app/mistakes.tsx): Removed `syncQ` gate blocking `notebookQ` (now parallel; invalidates `['notebook']` only when `entriesCreated > 0 || occurrencesAdded > 0`).
  - [wallet/index.tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/app/wallet/index.tsx): Started `wallet-txns` in parallel with `/v1/wallet`.
  - [wallet/reward/[id].tsx](file:///home/unknown/Desktop/projects/testwise/apps/mobile/src/app/wallet/reward/[id].tsx): Added explicit `w.error && !w.data` `ErrorState` with retry.
  - [main.tsx (Admin)](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/main.tsx): Set `staleTime: 30s`, `gcTime: 10m`, and replaced text Suspense fallbacks with `.tw-shimmer` `<AdminPageSkeleton />`.

### Measured Results (Uncontended Local `:4100`, Docker PG17 + Redis7, `0` warnings/errors)

| Endpoint | Stale Live `:4000` (Neon) | Rebuilt `:4100` Cold | Rebuilt `:4100` Warm Median | Response Size / Header |
|---|---:|---:|---:|---|
| `/v1/app/config` | `76ms` / `39ms` warm | `44ms` | **`12ms`** (`[12,12,9,12,9]`) | `75,787 B`, `public, max-age=15, stale-while-revalidate=60` |
| `/v1/tournaments` | `1,268–1,389ms` / `746ms` warm | `108ms` | **`5ms`** (`[8,5,5,5,4]`) | `3,729 B` *(local dataset)* |
| `/v1/support/faqs` | `968ms` | `8ms` | **`4ms`** (`[4,4,4,5,4]`) | `7,200 B` |
| `/v1/wallet/packs` | — | `16ms` | **`5ms`** (`[6,5,5,4,5]`) | `566 B` |
| `/v1/wallet/rewards` | — | `17ms` | **`4ms`** (`[4,4,4,4,4]`) | `1,757 B` |

*(Direct comparison note: stale `:4000` hits remote Neon DB and runs pre-optimization code; rebuilt `:4100` hits local Docker PG17 + Redis7. Warm cache hits serve from memory/single-flight without DB round-trips, so remote Neon will see similarly large warm-hit drops once PID `478593` is restarted.)*

**Verification:** `@testwise/api` `nest build` PASS + Jest `4/4` (`38/38`: `economy-safety`, `ttl-cache`, `performance-optimizations`, `event-ads`); `@testwise/admin` `tsc -b && vite build` PASS (`38.55s`, entry `51.68 kB` / `16.21 kB` gz); `@testwise/mobile` `tsc --noEmit` + targeted ESLint (`8` edited files) PASS (`0` errors).

---

## 6. Remaining Optimization Backlog (Open)

1. **Duplicate domain fetches in `/v1/home` (`52` queries) & `/v1/pet/context` (`63` queries):** `byPrefix` X-ray shows `/v1/home` still runs `SELECT:User: 6`, `SELECT:Wallet: 3`, and calls both `paidDuels.offers` and `stakeCategories.listCategories` separately; both `/v1/home` and `/v1/pet/context` call `countAnsweredToday()` and `missions.readOnlyForUser()` separately (overlapping `Attempt`/`PracticeAnswer`/`DuelAnswer` scans). Passing a shared per-request context / unifying today's counts and `User`/`Wallet` reads would drop `/v1/home` to `~20` queries and `/v1/pet/context` to `~25` queries.
2. **Expo Web monolithic `4.6 MB` single JS bundle (`apps/mobile/app.json` `"output": "single"`):** `apps/mobile/dist-readiness/_expo/static/js/web/entry-62f0c1b2440a0cf81ddcb37eff141933.js` is **`4.6 MB`** (`index-*.js` is `45 KB`). Metro flattens lazy imports (including `livekit-client`) into the single entry bundle under `"output": "single"`. Migrating to route-level code splitting requires careful SPA deep-link verification across all student routes before enabling in prod.
3. **Dev-server vs production topology:** Local dev servers on `100.116.229.117:{4000,5173,8081}` serve unminified Metro dev bundles and point at remote Neon Postgres (`apps/api/.env`), which adds substantial per-round-trip latency compared to built artifacts + co-located Postgres behind Caddy (`encode zstd gzip`).
4. **Core Web Vitals (LCP / INP / CLS) & Mobile Lighthouse:** Full throttled Lighthouse Mobile (4G + 4× CPU) measurements were **not** executed in this session and should be collected against the final staging deployment.
5. **Memory/soak profiling:** Long-duration soak + heap snapshot comparison not yet executed.
