# Pet Context Engine (`GET /v1/pet/context`)

- **Title:** Grounded Student Snapshot Aggregation, Eligibility Enrichment & Runtime Settings Hydration
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (`pet.spec.ts` covers grounding, minor flags, discounts, mastery enrichment, readOnly simulation, and trait stripping)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Documents `PetService.getContext()` (`apps/api/src/pet/pet.service.ts:890-3086`), `PetContextDto` (`packages/shared/src/pet.ts:1340-1745`), and client hydration in `PetProvider.tsx`.

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Role |
|---|---:|---|---|
| `apps/api/src/pet/pet.service.ts` | 4,705 | 843–3,086 | `buildRuntimeSettings` & `getContext` |
| `apps/api/src/pet/pet-training.ts` | 2,739 | 2,095–2,739 | `evaluateRevenueCampaigns` & `rankServerRecommendations` |
| `apps/api/src/pet/pet.spec.ts` | 2,130 | 1–2,130 | Context grounding, minor/mastery tests |
| `packages/shared/src/pet.ts` | 2,610 | 1,340–1,745 | `PetContextDto` interface |
| `apps/mobile/src/pet/PetProvider.tsx` | 4,157 | 608–665, 1,170–1,230 | Mobile fetch & settings merge |

---

## 2. How `PetService.getContext()` Works

Invoked via `GET /v1/pet/context` (throttled `60 req/min` per `PetController`, optional `?route=...`), and reused internally in `{ readOnly: true }` mode by Admin Simulator (`POST /v1/admin/pet/simulate`).

### Database Query Fan-Out (40+ Queries)
`getContext()` issues concurrent batched Prisma queries (plus helper service calls `MissionsService.readOnlyForUser`, `AttemptsService.analytics`, `AttemptsService.mistakes`, `DuelsService.listPaidOffers`) across:
- **User & Compliance:** `user` (`dob`, `audience`, `xp`, `streakDays`, `dailyGoalQuestions`, `examIds`, `isMinor`, `guardianConsent`), `petPreference` (`hidden`, `paused`, `promotionsDisabled`, `personalizationConsent`, `telemetryConsent`), `petState` (`sessionsCount`, `lastRoute`, `lastGreetedAt`, `lastProactiveAt`, `suppressedUntil`, `dismissalCounts`, `abandonedFlows`), `petDelivery` & `petEvent` today/recent counts, `userPsychologyProfile`, `collectiveLearningModel` (`status: 'active'`), `petExperimentAssignment`.
- **Learning & Practice:** Active `attempt` (`IN_PROGRESS`), `attemptAnswer` (recent wrong/all for topic accuracy), `enrollment` + `series.tests` + completed test counts (`attempt.groupBy`), `UserTopicMastery` (`dueRevisionMasteries`, `weakMasteries`), open `PracticeSession` (`status: 'ACTIVE'`), completed `PracticeSession`s, `PracticeAnswer` (wrong answers).
- **Competitions & Duels:** Live/reg-open `tournament`, user `registration`, upcoming registered start countdowns, duel ratings/wins/streaks, paid duel offers (filtered by server eligibility/minor gates).
- **Commerce, Wallet & Referrals:** `wallet` balance (`available = purchased + earned`, `frozen`, `wallet.settings` flags), cheapest active `CoinPack`, `RewardItem` next goal (`allowPurchasedCoins`, `UPI_CASH` vs voucher), `Order` (`PAID` counts, pending/failed in last 24h), active `StoreDiscountEvent` pricing, owned/recommended `TestSeries`, `Banner` (`EVENT_AD` / store promos), `ReferralCommission`, friends counts, active `Faq`, open `SupportTicket` count + latest ticket, unread `Notification`.

### Critical Side-Effect Guarantees
- Uses **`MissionsService.readOnlyForUser()`** (`pet.spec.ts` asserts opening the pet never silently grants coins or claims daily rewards!).
- When `personalizationConsent === true` and `UserPsychologyProfile` is missing or `> 6 hours` stale (`PSYCHOLOGY_STALE_MS`), non-readOnly calls invoke `hydrateUserPsychology()` (`pet.service.ts:2406-2422`) to refresh traits empirically; when `personalizationConsent === false`, `psychologyTraits` is `null`.
- Explicitly computes `minorTopUpAllowed` and `minorPaidEntryAllowed` (`user.isMinor` vs age/guardian/config rules) and filters `featuredContests` (`eligible`), `paidDuels`, and `packs`.

---

## 3. Returned `PetContextDto` Sections & Client Merge

| Section | Contents | Grounding & Privacy Notes |
|---|---|---|
| `companionEnabled` / `runtimeSettings` | Re-hydrates scalars, `arbitration`, `assetConfig`, effective boolean flags | Compensates for `AppConfigService.getPublic()` redacting `pet.published` (`PetProvider.tsx:608-664`). |
| `user` | `firstName`, `language`, `audience`, `examNames`, `xp`/`level`, streak, daily progress, `isMinor`, `minorTopUpAllowed`, `minorPaidEntryAllowed` | No email/phone/dob/guardian PII exposed. |
| `learning` | `testsCompleted`, `averageAccuracy`, `lastScorePercent`, `bestScorePercent`, `isLatestPersonalBest`, `unfinishedAttempt`, `enrolledSeries`, `weakSubject`, `weakTopics`, `mistakesCount`, `recentAccuracyPct` | Note `testsCompleted` = `analytics.testsTaken` (`pet.service.ts:2865`), while `rankServerRecommendations` receives `testsTaken + typedPracticeSessions.length` (`L2653`, `PET-009`). |
| `competitions` & `duels` | Featured contests (with `eligible`), `upcomingRegistered`, Elo `rating`/`tierName`, paid duel flags & `eligibleForPaid` | Enforces minor and paid-duel eligibility server-side. |
| `wallet` & `referral` & `commerce` | `availableCoins`, `earnedCoins`, `purchasedCoins`, `frozen`, `cheapestPack`, live discounted `recommendedSeries`, `lastOrder`, `pendingOrFailedOrder`, referral code & active rule numbers | Real server prices/discounts; hides referral coin promos if wallet disabled/frozen. |
| `rewardedAds` | **Hardcoded `{ available: false, provider: null, dailyRemaining: 0, ... }`** | Always unavailable (`pet.service.ts:3058-3065`, `PET-006`). |
| `promotionAuth` | `authorized`, `reason`, `sessionCap`, `dailyCap`, `usedToday`, `cohort`, `experiment`, `assignedVariants`, `matchedRuleIds`, top 6 `campaigns` | Authoritative server gate; blends standard `PetCampaign` + server `evaluateRevenueCampaigns`. |
| `intelligenceHints` | Top 7 `recommendations`, `primaryFunnel`, `bestHourIst`, `activeSignals` | Zero raw psychometric scores (`lossAversion`, `neuroticism`, `competitiveness`) or raw `banditArms` serialized (`pet.spec.ts:1990-1992`). |

---

## 4. Known Context Engine Issues

- **`PET-001` (`/practice` Enrichment Breakage):** `pet.service.ts:2731-2831` replaces `'practice'` funnel routes with `/practice?sessionId=...` or `/practice?mode={REVISION,ADAPTIVE,MISTAKE}`, targeting nonexistent mobile screens.
- **`PET-009` (`testsCompleted` Mismatch):** `PetContextDto.learning.testsCompleted` excludes `PracticeSession` count (`L2865`), whereas server ranking treats `testsTaken + practiceSessions` as experience (`L2653`).
- **Response Size / Latency Consideration:** A single `/v1/pet/context` request triggers 40+ Prisma queries (`Promise.all` batches + sequential topic-answer/mastery enrichment), without dedicated Redis caching per user — relying on client React Query staleness / `cooldown` throttling in `PetProvider.tsx:1172`.

---

## 5. Related Documents

- [PET-ARCHITECTURE.md](./PET-ARCHITECTURE.md) | [DECISION-ENGINE.md](./DECISION-ENGINE.md) | [LEARNING-RECOMMENDATIONS.md](./LEARNING-RECOMMENDATIONS.md) | [COMMERCIAL-POLICIES.md](./COMMERCIAL-POLICIES.md)
