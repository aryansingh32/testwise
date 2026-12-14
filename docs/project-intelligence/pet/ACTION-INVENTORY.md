# Pet Action & Interaction Inventory

- **Title:** Canonical Action IDs, Behavior Rule Actions, Bubble Controls & Deep-Link Execution
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`BROKEN` `/practice` navigation targets `PET-001`; disabled `SHOW_REWARDED_AD` `PET-006`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Inventories every action Twi can propose or execute across campaigns (`PET_ACTION_IDS`), behavioral if-then rules (`BehaviorRule['action']`), contextual assistant recommendations (`PetContextualAssistantAction`), speech bubble cards (`PetBubble.tsx`), and deep-link routing (`PetProvider.tsx`).

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Purpose |
|---|---:|---|---|
| `packages/shared/src/pet.ts` | 2,610 | 84–116, 804–855 | 29 `PET_ACTION_IDS`, `BehaviorRule` action union |
| `apps/mobile/src/pet/PetBubble.tsx` | 1,014 | 1–1,014 | Interactive speech card, assistant menu, support UI |
| `apps/mobile/src/pet/intelligence.ts` | 4,605 | 120–181, 310–751, 3,120–4,605 | Action builders, `buildContextualAssistantView` |
| `apps/mobile/src/pet/PetProvider.tsx` | 4,157 | 1–4,157 | Navigation, scroll, copy/share, ticket, mute/pause/hide |
| `apps/api/src/pet/pet.service.ts` | 4,705 | 2,547–2,553, 2,731–2,831 | Action gate filtering & `/practice` route enrichment |

---

## 2. Canonical `PET_ACTION_IDS` (29 Actions)

Defined in `packages/shared/src/pet.ts:84-115` and selectable in Pet Growth Studio Campaigns (`PetStudio.tsx:2115-2121`):

| Group | Action IDs | Execution / Gating Behavior |
|---|---|---|
| **Navigation & UI** (5) | `EXPLAIN_PAGE`, `START_TUTORIAL`, `HIGHLIGHT_ELEMENT`, `SCROLL_TO_ANCHOR`, `NAVIGATE_TO_ROUTE` | Opens page summary/knowledge, triggers `tutorialId`, scrolls to `PetAnchor`, or `router.push(route)` |
| **Learning & Contests** (7) | `RESUME_LEARNING`, `SHOW_PROGRESS`, `RECOMMEND_PRACTICE`, `SHOW_TEST_SERIES`, `OPEN_COIN_DUELS`, `OPEN_QUIZ_BATTLES`, `OPEN_CONTESTS` | Resumes `unfinishedAttempt`, navigates `/analysis`, `/store` (or `/practice?...` on server recs — **`PET-001` broken**), `/arena?tab=coin`, `/arena?tab=duels`, `/arena` |
| **Wallet & Checkout** (6) | `SHOW_TOPUP_OPTIONS`, `EXPLAIN_COIN_BALANCE`, `SHOW_COIN_SHORTFALL`, `OPEN_WALLET`, `SHOW_ACTIVE_OFFER`, `RESUME_CHECKOUT` | Routes to `/wallet/topup`, `/wallet/guide`, `/wallet`, `/orders/:id` (gated by `wallet.topUpEnabled`, `minorTopUpAllowed`, `walletFrozen`) |
| **Referral & Ads** (4) | `SHOW_REFERRAL_PROGRAM`, `COPY_REFERRAL_CODE`, `SHARE_REFERRAL_LINK`, `SHOW_REWARDED_AD` | Routes `/wallet/referral`, copies referral code (`Clipboard.setStringAsync`), invokes `Share.share`, **or suppressed (`SHOW_REWARDED_AD` filtered out at `pet.service.ts:2551`, `PET-006`)** |
| **Events** (2) | `SHOW_ACTIVE_EVENTS`, `OPEN_EVENT_DETAILS` | Routes `/arena` or `/tournament/:slug` (requires `tournamentsEnabled`) |
| **Support & Controls** (5) | `OPEN_SUPPORT`, `PREPARE_SUPPORT_REQUEST`, `PAUSE_PET`, `HIDE_PET`, `SUPPRESS_PROMOTIONS` | Switches `PetBubble` to FAQ / inline Support ticket composer (`POST /v1/me/tickets`), or mutates `PetPreference` (`PUT /v1/pet/preferences`) |

---

## 3. `BehaviorRule` Action Types (7 Types)

Configured in `BehaviorRulesPanel` (`PetStudioPanels.tsx:91-99`, `pet.ts:836-852`):
1. `show_message` — Links `messageTemplateId` (server checks `route`, `elementAnchor`, `campaignId` during `rankServerRecommendations` at `pet-training.ts:2703-2711`).
2. `highlight_element` — Targets `elementAnchor`.
3. `navigate` — Targets `route`.
4. `trigger_campaign` — Links `campaignId`.
5. `update_trait` — Mutates traits (`traitUpdates`).
6. `schedule_followup` — Delayed trigger (`followupDelaySeconds`).
7. `suppress_pet` — Sets `suppressedByRule = true` inside `PetService.getContext()` (`pet.service.ts:428-430`), returning `companionEnabled` authorization suppression cleanly!

*(Note: While `suppress_pet` executes in `evaluateBehaviorRules()` and `show_message`/`trigger_campaign` influence server recommendation ranking, `update_trait` and `schedule_followup` have schema definitions and Admin dropdown options without dedicated execution loops in `PetProvider.tsx` or `pet.service.ts`.)*

---

## 4. `PetBubble` User Actions (`PetBubble.tsx`)

When a student interacts with a proactive card or taps Twi / `PetHelpButton` to open the **Contextual Assistant Menu**:
- **Primary / Secondary CTAs:** Execute route navigation (`router.push`), sub-tab switching (`router.setParams` / pathname params), `scrollToAnchor(scrollAnchorId)`, copy code, or native share, while emitting `PetDelivery` `'click'` (`POST /v1/pet/delivery`) and `PetEvent` (`POST /v1/pet/events`).
- **Quick Replies (`PetContextualQuickReply`):** Deterministic follow-up replies generated in `buildQuickRepliesForFunnelContext()` (`intelligence.ts:3226-3349`) — switch guidance topics inside the bubble without leaving the screen.
- **Top Recommendations (Max 3):** Displayed in assistant menu via `buildContextualAssistantView()` (`intelligence.ts:3599-4605`) combining server `intelligenceHints.recommendations`, active route context, and eligible revenue actions.
- **Quick Ask Input:** Text box routed to local deterministic `answerQuickSupportQuestion()` (`intelligence.ts:3350-3524`), NOT an LLM.
- **Tour Controls:** *"Show me around"* / *"Continue tour"* / *"Guide me here"* triggers manual tutorial chains (`trigger: 'manual'`).
- **Inline Support Panel (`overview -> compose -> confirm`):** Allows filing a support ticket directly from Twi (`POST /v1/me/tickets` inside `PetProvider.tsx`), displaying FAQ entries from `ctx.support.faqs` and contact info.
- **Companion Privacy & Comfort Controls:** Mute/Unmute speech bubble auto-popups (`muted`), Pause (`paused`), Hide (`hidden` -> shows compact bottom-edge `pet-recall` pill), Reduced Motion (`reducedMotion`), Disable Promotions (`promotionsDisabled`), plus Dismiss (`dismiss` / `Escape` key / `Suppress` after dismissals).

---

## 5. Known Broken Action Targets

- **`PET-001` (`BROKEN`, `HIGH`):** Any recommendation in `ctx.intelligenceHints.recommendations` with `funnel === 'practice'` whose route is rewritten by `PetService.getContext()` (`pet.service.ts:2731-2831`) to `/practice?sessionId=...`, `/practice?mode=REVISION&...`, `/practice?mode=ADAPTIVE&...`, or `/practice?mode=MISTAKE` opens Expo Router's `+not-found` screen because `apps/mobile/src/app/practice*` does not exist.

---

## 6. Related Documents

- [EVENT-AND-TRIGGER-INVENTORY.md](./EVENT-AND-TRIGGER-INVENTORY.md) | [TUTORIAL-SYSTEM.md](./TUTORIAL-SYSTEM.md) | [LEARNING-RECOMMENDATIONS.md](./LEARNING-RECOMMENDATIONS.md) | [../user-flows/PET-JOURNEYS.md](../user-flows/PET-JOURNEYS.md)
