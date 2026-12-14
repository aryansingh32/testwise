# Student User Flows: Pet Companion Journeys

- **Title:** End-to-End Companion Lifecycles, Guided Tours, Contextual Assistance, Intent Recovery & Opt-Out Flows
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` with `BROKEN` `/practice` server recommendation destination (`PET-001`) and stale `intelligence-check.mjs` fixture (`PET-008`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Documents the concrete UX journeys a Testwise student experiences with Twi across mobile and web, strictly grounded in `PetProvider.tsx`, `PetBubble.tsx`, `PetAnimation.tsx`, `intelligence.ts`, `intent.ts`, `decisionEngine.ts`, and `PetService`.

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Role |
|---|---:|---|---|
| `apps/mobile/src/pet/PetProvider.tsx` | 4,157 | 1–4,157 | Companion mount, greetings, tours, support tickets, opt-outs |
| `apps/mobile/src/pet/PetBubble.tsx` | 1,014 | 1–1,014 | Speech cards, assistant menu, Quick Ask, inline support |
| `apps/mobile/src/pet/intelligence.ts` | 4,605 | 1–4,605 | Quick Ask matcher, contextual menu, advice cards |
| `apps/mobile/src/pet/intent.ts` | 65 | 1–65 | Shortfall & payment intent triggers |
| `apps/mobile/src/components/{Wallet,Checkout,CoinDuels}.tsx` | — | Examined intent call sites (`rg`) | Real-time emission sites |
| `apps/api/src/pet/pet.service.ts` | 4,705 | 2,731–2,831 | Practice deep-link destination generation |

---

## 2. Journey 1 — App Launch, Greeting & First-Visit Spotlight Tour (`contextual_full`)

1. **Hydration:** `_layout.tsx:214` mounts `<PetProvider>` around `<SessionStack>`. For authenticated students outside `blocked` routes, `PetProvider` fetches `GET /v1/pet/me` (`preferences` + tutorial `history`) and `GET /v1/pet/context?route=...` (`PetContextDto`).
2. **Launch Greeting (`app_opened`):** When `alwaysGreetOnOpen` is true and `greetingHours` (default `24h`) have elapsed since `pet_greeting_${userId}`, `PetBehaviorEngine` enters `GREETING` (`Greetings` animation with `greetingDelayMs` hold), chains automatically into `JUMPING` (`Jump_and_Landing`), lands on `dockPosition`, and displays a bilingual welcome bubble (`customStrings.welcomeEn/Hi`).
3. **First-Visit Guided Tour (`home.welcome` etc.):**
   - If the student hasn't completed the route's `trigger: 'visit'` tutorial at its current `version`, Twi locates the `<PetAnchor>` (`PetAnchorRegistry`), scrolls to it if below the fold (`scrollToAnchor`), walks smoothly (`WALKING`) to `beside(targetRect)`, and points (`POINTING_LEFT` / `POINTING_RIGHT` with spotlight mask).
   - Stepping through `next` links can even jump routes (`router.push`) and resume the tour seamlessly; `PUT /v1/pet/history` persists each completed/skipped/acknowledged step.

---

## 3. Journey 2 — Tapping Twi / `PetHelpButton` (Contextual Assistant & Quick Ask)

Available on all **`24` `contextual_full`** and **`6` `quiet_help_only`** screens (`PetHelpButton` returns `null` on `blocked` routes):
1. Tapping Twi or header *"Ask"* / *"Ask your companion"* (`PetHelpButton`) opens `PetBubble` populated by `buildContextualAssistantView()` (`intelligence.ts:3599-4605`):
   - **Page Summary & Sub-Tab Explanation:** Grounded copy from `PET_DEFAULT_KNOWLEDGE` / route state.
   - **Up to 3 Contextual Recommendations:** Ranked actions (e.g., resume `unfinishedAttempt`, weak subject review, upcoming tournament, series discovery).
   - **Quick Replies:** Deterministic interactive pills (`buildQuickRepliesForFunnelContext`) switching sub-topics in-bubble.
   - **Manual Tour & Support Controls:** *"Show me around"*, *"Guide me here"*, *"Get Help"* inline support composer (`overview -> compose -> confirm` submitting `POST /v1/me/tickets`), and Privacy/Comfort toggles.
2. **Quick Ask (`answerQuickSupportQuestion`, `intelligence.ts:3350-3524`):** Typing a freeform question matches local regex patterns (coins, withdrawal, referral, tests, proctoring, contests, duels) and `ctx.support.faqs` — **zero network LLM calls**.
3. **Broken Journey Alert (`PET-001`):** If a student taps a server-recommended `practice` CTA whose route was rewritten by `PetService.getContext()` (`pet.service.ts:2731-2831`) to `/practice?mode=...` or `/practice?sessionId=...`, the router lands on **`+not-found.tsx`** (which sets `mode: 'blocked'`) because no `/practice` screen exists in `apps/mobile/src/app/`.

---

## 4. Journey 3 — Idle Edge Peeking, Scroll Hints & XP Celebrations

- **Idle Edge Peeking (`user_inactivity`):** After `idleSeconds` (default `18s`), Twi transitions toward `SLEEPING`, and on idle peek intervals (`idlePeekSeconds`, `peekProbability: 0.35`, `peekingEnabled: true`), may peek from an allowed `peekZones` corner (`Corner_Peeking` -> `Corner_Hiding` -> `HIDDEN`).
- **Scroll-Depth Discovery (`scroll_discovery`):** When `scrollSuggestionsEnabled` is true and a user stops scrolling above off-screen anchors, `findBelowViewport()` prompts pointing downward.
- **Milestones (`CELEBRATING`):** Watching `['pet-me']` React Query updates, Twi plays `Celebration` on XP gains, level-ups (`level_up`), daily goal completion (`daily_goal_completed`), and personal bests (`personal_best`).

---

## 5. Journey 4 — Explicit Financial & Shortfall Intents (Bypassing Quiet Holds)

Triggered immediately via `emitPetIntent()` (`apps/mobile/src/pet/intent.ts`):
- **Coin Shortfall (`Wallet.tsx:59`, `CoinDuels.tsx:79`):** Calculates exact deficit (`verifiedPriceCoins - availableCoins`) via `buildShortfallEvent()`. Even if `unsolicitedShownSession` is exhausted or `promotionsDisabled=true`, adult eligible users see clear shortfall recovery guidance — **unless `minorTopUpAllowed === false` or route is blocked, where commercial top-up CTA stays strictly silenced**.
- **Payment Failed / Succeeded (`Checkout.tsx:118`):** `buildPaymentFailureEvent()` surfaces order receipt/support shortcuts (`/orders/:id`); `buildPaymentSuccessEvent()` plays `Celebration`.

---

## 6. Journey 5 — Protected Screens, Opt-Out & Recall Flow

- **Exams & Auth (`blocked`):** Opening `/exam/[attemptId]`, `/exam/check`, or `/login` immediately fires `engine.setBlocked(true)`, making Twi `HIDDEN` with no bubble, no peek, and no telemetry.
- **Hide & Recall:** Tapping *"Hide companion"* persists `hidden: true` (`PUT /v1/pet/preferences`), transitioning Twi through `Corner_Hiding` (`HIDDEN`) and leaving only a minimal bottom-edge `pet-recall` button on eligible screens (or re-enabled from `/settings` -> `settings.companionPrivacy`).
- **Consent Withdrawal:** Turning off *"Personalization"* in `/privacy` / Settings sends `PUT /v1/pet/preferences { personalizationConsent: false }`, deleting server `UserPsychologyProfile` (`pet.service.ts:514-555`) and switching client `psychologyProfiler` to neutral trait defaults.

---

## 7. Related Documents

- [PET-PAGE-COVERAGE.md](../pet/PET-PAGE-COVERAGE.md) | [TUTORIAL-SYSTEM.md](../pet/TUTORIAL-SYSTEM.md) | [COMMERCIAL-POLICIES.md](../pet/COMMERCIAL-POLICIES.md) | [LEARNING-RECOMMENDATIONS.md](../pet/LEARNING-RECOMMENDATIONS.md)
