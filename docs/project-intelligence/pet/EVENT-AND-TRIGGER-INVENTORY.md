# Pet Event, Micro-Event & Trigger Inventory

- **Title:** Micro-Event Queue, Event Rules, Context Triggers, Explicit Intents & Telemetry Events
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (`pet.spec.ts` passes) / `PARTIALLY_IMPLEMENTED` (1 rule omitted from `PET_DEFAULT_EVENT_RULES`; client `intelligence-check.mjs` fails at contest advice test)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Catalogs every trigger mechanism in the Pet Companion: the 79 `PET_MICRO_EVENT_IDS`, 46 `PET_DEFAULT_EVENT_RULES`, `PetEventQueue`, context-derived rules (`deriveContextEvents`, Home/Store/Arena page rules), explicit real-time intents (`intent.ts`), telemetry `PET_EVENT_NAMES` (55 events), and safe analytics batch interaction events.

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Role |
|---|---:|---|---|
| `packages/shared/src/pet.ts` | 2,610 | 84–205, 533–581, 1,194–1,250 | Micro-event IDs, default rules, telemetry event names |
| `apps/mobile/src/pet/events.ts` | 172 | 1–172 | `PetEventQueue` priority, dedupe, expiry, coalescing |
| `apps/mobile/src/pet/intent.ts` | 65 | 1–65 | Real-time pub/sub intent bus |
| `apps/mobile/src/pet/intelligence.ts` | 4,605 | 1–4,605 | Context event & Home/Store/Arena derivations |
| `apps/mobile/src/pet/PetProvider.tsx` | 4,157 | 1–4,157 | Event queue loop, greeting, XP/level, scroll & idle triggers |
| `apps/api/src/pet/pet.service.ts` | 4,705 | 159–166, 572–790, 4,204–4,285 | Server event & safe batch ingestion |

---

## 2. Priority Queue & Deduplication (`PetEventQueue` in `events.ts`)

`PetEventQueue` (`apps/mobile/src/pet/events.ts:48-172`) bounds proactive triggers before they reach `decisionEngine`:
- **Capacity:** `MAX_QUEUE_SIZE = 8` (drops lowest-priority item if full).
- **Deduplication:** Tracks `seenKeys` with a **30-minute** dedupe window and **60-minute** prune TTL.
- **Rule Cooldowns:** `canSchedule(rule, dedupeKey, now)` enforces `rule.cooldownSeconds * 1000` per `ruleId` across enqueues.
- **Notification Coalescing:** Consecutive `notification_arrived` items coalesce cleanly instead of stacking notifications.
- **Ranking (`compareEventRank` at `events.ts:39`):** Sorts by `priority` descending, then oldest `createdAt` first; expired events (`expiresAt <= now`) are pruned automatically on `takeNext()`.

---

## 3. All 79 `PET_MICRO_EVENT_IDS` & 46 `PET_DEFAULT_EVENT_RULES`

`packages/shared/src/pet.ts:117-200` declares **79** canonical `PET_MICRO_EVENT_IDS`, grouped as:
1. **Core Lifecycle & Engagement (41):** `app_opened`, `page_first_visit`, `unfinished_activity`, `weak_topic_ready`, `notification_arrived`, `competition_approaching`, `competition_urgent`, `test_completed`, `personal_best`, `level_up`, `daily_goal_completed`, `achievement_unlocked`, `scroll_discovery`, `user_inactivity`, `support_requested`, `network_error`, `referral_prompt`, `topup_hint`, `duel_invite`, `idle_practice_nudge`, `ad_promoted`, `coin_stage_intro`, `coin_shortfall_detected`, `topup_pack_compared`, `payment_failed`, `checkout_resumed`, `payment_succeeded`, `referral_shared`, `referral_code_copied`, `campaign_impression`, `campaign_clicked`, `campaign_dismissed`, `campaign_converted`, `promotions_opted_out`, `silence_chosen`, `premium_series_viewed`, `event_discovered`, `daily_reward_hint`, `rewarded_ad_shown`, `rewarded_ad_completed`, `tutorial_expired`.
2. **Home Spotlights (11):** `hero_carousel_spotlight`, `wallet_strip_guidance`, `quick_actions_smart`, `continue_learning_guidance`, `tournament_rail_spotlight`, `exam_grid_guidance`, `daily_missions_guidance`, `rewards_card_guidance`, `next_goal_guidance`, `referral_card_guidance`, `smart_welcome`.
3. **Store Spotlights (7):** `store_carousel_spotlight`, `store_events_spotlight`, `store_recommended_nudge`, `store_offers_savings`, `store_within_balance`, `store_recent_resume`, `store_free_sample_hook`.
4. **Revenue & Growth Signals (20):** `topup_conversion_nudge`, `contest_entry_optimization`, `duel_matchmaking_nudge`, `series_purchase_recommendation`, `referral_viral_prompt`, `retention_reengagement`, `streak_risk_alert`, `skill_gap_guidance`, `social_proof_showcase`, `loss_aversion_trigger`, `urgency_countdown`, `personalized_pack_offer`, `win_probability_boost`, `content_gap_filler`, `referral_milestone_reward`, `revenue_optimization`, `coin_duel_promoted`, `quiz_battle_promoted`, `contest_promoted`, `referral_celebrated`.

`PET_DEFAULT_EVENT_RULES` (`packages/shared/src/pet.ts:533-581`) configures **46** enabled-by-default rules with priority `4..40`, cooldowns `0..43200s`, bilingual copy templates (`{{name}}`, `{{title}}`, `{{topic}}`, `{{percent}}`, `{{minutes}}`, `{{level}}`, `{{coins}}`, `{{code}}`, `{{shortfall}}`, `{{label}}`), and target `PetAnimation` (`Greetings`, `Pointing_Left`, `Pointing_Right`, `Corner_Peeking`, `Thinking`, `Celebration`, `Idle_and_Blinking`). *(The remaining 33 IDs in `PET_MICRO_EVENT_IDS` represent telemetry/analytics outcomes, revenue-campaign sub-types, or fallback rules resolved via `revenue_optimization`).*

---

## 4. Trigger Sources in Runtime

### A. Explicit Real-Time User Intents (`intent.ts`)
Three event-bus signals emitted synchronously from transactional components bypass quiet hours and novice holds (`promotionPolicy.ts:84-93`):
- **`coin_shortfall`** (`Wallet.tsx:59`, `CoinDuels.tsx:79` -> `buildShortfallEvent` at `intelligence.ts:752`)
- **`payment_failed`** (`Checkout.tsx:118` -> `buildPaymentFailureEvent` at `intelligence.ts:827`)
- **`payment_succeeded`** (`Checkout.tsx` -> `buildPaymentSuccessEvent` at `intelligence.ts:849`)

### B. Server-Context Derived Triggers (`intelligence.ts`)
Called inside `PetProvider.tsx` whenever `PetContextDto` hydrates or route/tab changes:
- **`deriveContextEvents()` (`intelligence.ts:868-1473`):** Fires unread notifications, registered approaching/urgent contests, personal bests, unfinished attempts, weak subjects, featured ads (`ad_promoted`), coin stage progression, pending/failed checkouts, daily check-in claims, and authorized `promotionAuth.campaigns` (`campaign_impression`).
- **`deriveHomePageContextEvents()` (`intelligence.ts:1474-2056`):** Route `/home` spotlights (hero carousel, wallet strip, quick actions, continue learning, tournament rail, exam grid, missions, rewards, next goal, referral card, smart welcome).
- **`deriveStorePageContextEvents()` (`intelligence.ts:2489-2875`):** Route `/store` spotlights (featured carousel, active discount events, exam-matched recommended series, bundles/coupons, within-balance packs, recently viewed series, free sample hooks).
- **`deriveArenaPageContextEvents()` (`intelligence.ts:3529-3598`):** Route `/arena` tab-specific battle & contest triggers.

### C. Lifecycle, Timer & Gesture Triggers (`PetProvider.tsx`)
- **Launch Greeting (`app_opened`):** Fires on mount when `alwaysGreetOnOpen` and `greetingHours` window elapsed (tracked in local `pet_greeting_${userId}` & server `PetState.lastGreetedAt`).
- **XP / Level / Daily Goal Celebrations:** Subscribes to `['pet-me']` / user React Query updates (`level_up`, `daily_goal_completed`, XP delta).
- **Scroll Discovery (`scroll_discovery`):** After scroll activity pauses (`scroll.ts`), inspects `registry.findBelowViewport()`.
- **Idle Edge Peek (`user_inactivity`):** Timer governed by `idleSeconds` (`10..120`), `idlePeekSeconds` (`30..1800`), and `peekProbability` (`0..1`).
- **Slow/Offline Network (`network_error`):** Reacts when API context/me fetches fail cleanly.

---

## 5. Persistent Telemetry Event Names

1. **Direct Companion Events (`POST /v1/pet/events`):** Accepts the **55** `PET_EVENT_NAMES` (`packages/shared/src/pet.ts:1194-1250`), written to `PetEvent` in Postgres and driving `PetStudio` Analytics & Attribution.
2. **Batched Interaction Telemetry (`POST /v1/pet/analytics/batch`):** `PetService.recordAnalyticsBatch()` (`pet.service.ts:159-166, 4204-4285`) enforces `SAFE_INTERACTION_BATCH_EVENTS` (`impression`, `click`, `dismiss`, `campaign_impression`, `campaign_clicked`, `campaign_dismissed`), silently skipping all other event names and stripping client-supplied `reward`/`revenue`/`conversion` metadata.

---

## 6. Related Documents

- [ACTION-INVENTORY.md](./ACTION-INVENTORY.md) | [DECISION-ENGINE.md](./DECISION-ENGINE.md) | [CONTEXT-ENGINE.md](./CONTEXT-ENGINE.md) | [ATTRIBUTION-AND-ANALYTICS.md](./ATTRIBUTION-AND-ANALYTICS.md)
