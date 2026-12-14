# Pet Decision, Arbitration & Silence-First Engine

- **Title:** Candidate Arbitration, IST Quiet Hours, Dismissal Penalties, Behavior Rules & Server Ranking Parity
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (`pet.spec.ts` passes) / `BROKEN` weekly-daily cap math bug on client (`decisionEngine.ts:381-391`, `PET-010`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Documents how proactive Pet candidates are filtered, scored, suppressed, or authorized across client `decisionEngine.ts`, server `evaluateBehaviorRules()` (`pet.service.ts:378-431`), and `rankServerRecommendations()` (`pet-training.ts:2316-2739`).

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Role |
|---|---:|---|---|
| `apps/mobile/src/pet/decisionEngine.ts` | 579 | 1–579 | Client arbitration & `evaluatePetDecision` |
| `apps/mobile/src/pet/promotionPolicy.ts` | 193 | 1–193 | 38 commercial rules & `promotionDecision` |
| `apps/api/src/pet/pet.service.ts` | 4,705 | 378–431, 2,446–2,735 | Server `evaluateBehaviorRules` & promo auth |
| `apps/api/src/pet/pet-training.ts` | 2,739 | 2,200–2,739 | `rankServerRecommendations` |
| `apps/mobile/src/pet/PetProvider.tsx` | 4,157 | 608–665, 1,030–1,160 | Wiring candidates into `evaluatePetDecision` |
| `packages/shared/src/pet.ts` | 2,610 | 804–855, 1,045–1,075 | `behaviorRuleSchema`, `petArbitrationConfigSchema` |

---

## 2. Client Decision Pipeline (`evaluatePetDecision` in `decisionEngine.ts:295-579`)

Twi defaults to **`SILENCE`** unless a candidate survives all hard safety gates and clears `arbitration.silenceThreshold`:

```mermaid
flowchart TD
  C["Candidate Events (Queue / Context / Revenue / Intent)"] --> G1{"Route !== blocked\n& not suppressedUntil\n& not paused/hidden?"}
  G1 -- No --> S["SILENCE (record reason)"]
  G1 -- Yes --> G2{"quiet_help_only route\nor explicitUserIntent?"}
  G2 -- quiet_help_only & !explicit --> S
  G2 -- Pass --> G3{"IST Quiet Hours\n(quietHoursStartIst..EndIst)\n& !explicitUserIntent?"}
  G3 -- In quiet hours --> S
  G3 -- Outside or explicit --> G4{"Mutual Exclusion Window\n& Session Unsolicited Cap?"}
  G4 -- Exceeded & !explicit --> S
  G4 -- Pass --> G5{"Is Commercial Rule?\n(promotionDecision + weekly cap)"}
  G5 -- Denied --> S
  G5 -- Allowed / Non-commercial --> SC["Compute Arbitration Score:\nPriority * RecWeight\n+ Propensity/Match + ServerHint\n- 12 * pastDismissals"]
  SC --> TH{"Score >= silenceThreshold?"}
  TH -- No --> S
  TH -- Yes --> ACT["ACT: Pick Highest-Scoring Candidate"]
```

### Hardcoded Rules & Arbitrated Config Knobs
- **IST Quiet Hours (`decisionEngine.ts:60-70`):** Explicit UTC+330m calculation checking `[quietHoursStartIst, quietHoursEndIst]` (supports overnight wrap e.g. `22..7`). Never blocks explicit user intents (`coin_shortfall_detected`, `payment_failed`, `payment_succeeded`).
- **Mutual Exclusion (`arbitration.mutualExclusionWindowSeconds`, default `90s`):** Blocks back-to-back unsolicited prompts within the cooldown window.
- **Session Unsolicited Cap (`maxUnsolicitedPerSession`, default `2`) & Weekly Promo Cap (`maxWeeklyPromotions`):**
  > [!WARNING]
  > **Client Cap Conflation Bug (`PET-010`, `decisionEngine.ts:381-391`):** Client `evaluatePetDecision` computes `weeklyUsed = Math.max(input.weeklyPromosShown, usedToday, sessionPromosShown)`, which conflates server's *daily* `usedToday` counter into weekly usage (`weeklyUsed`) if daily/weekly limits converge, and relies on client `sessionPromosShown`/`weeklyPromosShown` counters that can lag across app restarts while server `PetDelivery` enforces daily caps reliably.
- **Scoring & Weights (`decisionEngine.ts:86-175, 420-530`):**
  - Multiplies candidate priority by `arbitration.recommendationWeights` across 8 keys: `unfinishedAttempt`, `mistakeReview`, `activeDiscount`, `freeSeries`, `enrolledContinuation`, `upcomingContest`, `freeDuel`, `referral`.
  - Applies server `intelligenceHints.recommendations` priority boosts, `UserPsychologyProfile` propensity signals (`computeRevenuePropensity` if consented), and a **`-12 * pastDismissals`** penalty per category/rule (`mergeDismissalProfile`).
  - Final winner must meet or exceed `arbitration.silenceThreshold` (default `12`) or returns `{ decision: 'SILENCE' }` with full `trace` diagnostics.

---

## 3. Server-Side Evaluation & Parity (`pet.service.ts` & `pet-training.ts`)

1. **`evaluateBehaviorRules()` (`pet.service.ts:378-431`):**
   - Evaluates `petCfg.behaviorRules` sorted by `priority` descending: filters `segments`, `context.route`, `context.timeOfDay` (IST), `context.dayOfWeek` (IST), `userState.urgencySignals`, and `traits` (`psychology`).
   - Collects `matchedRuleIds`; if any matched rule has `action.type === 'suppress_pet'`, sets `suppressedByRule = true` (`pet.spec.ts:1229-1300`).
   - **Drift (`PET-004`, `PET-005`):** Neither server `evaluateBehaviorRules()` nor client `evaluateBehaviorRuleCondition()` (`decisionEngine.ts:182-257`) evaluates `condition.customExpression`. Further, `evaluateBehaviorRules()` ignores `userState.motivationLevel`, `userState.frustrationLevel`, `userState.confidenceLevel`, and `context.recentActions`, while client `evaluateBehaviorRuleCondition()` always receives `behaviorRules: []` because `AppConfigService.getPublic()` strips `behaviorRules` from `pet.published`.
2. **`rankServerRecommendations()` (`pet-training.ts:2316-2739`):**
   - Builds grounded candidate recommendations across `practice`, `series_purchase`, `contest`, `coin_duel`, `quiz_battle`, `topup`, and `referral` funnels.
   - Scores each with `arbitration.recommendationWeights`, `UserPsychologyProfile` traits/features, `CollectiveLearningModel` optimal IST timing (`+0.55`), segment conversion rates (`+min(0.8, segCvr * 2)`), bandit UCB arm `avgReward`, active campaign/behavior-rule match boosts (`+0.5` / `+0.4`), and dismissal penalties (`-0.65 * dismissCount`), returning the top 7 inside `PetContextDto.intelligenceHints`.

---

## 4. Verification Status & Related Documents

- **Verified:** `pet.spec.ts` covers `evaluateBehaviorRules` (`suppress_pet`), `rankServerRecommendations` across all 7 funnels, `simulate()` decision traces (`ACT` vs `SILENCE`), and `evaluatePetDecision` budget/minor/intent tests.
- **Related Docs:** [COMMERCIAL-POLICIES.md](./COMMERCIAL-POLICIES.md) | [PERSONALIZATION.md](./PERSONALIZATION.md) | [COLLECTIVE-LEARNING.md](./COLLECTIVE-LEARNING.md) | [ADMIN-CONFIGURATION-CONNECTIONS.md](./ADMIN-CONFIGURATION-CONNECTIONS.md)
