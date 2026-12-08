# PET Companion System Enhancement Plan

## Executive Summary

The PET companion system is already **architecturally sophisticated** with:
- 10 animation sequences across 3 resolutions
- PetAnchorRegistry for element awareness on every screen
- Bilingual dialogue system (EN/HI)
- 5 user personas (newcomer, competitor, scholar, earner, ready_to_topup)
- Revenue-focused advice builders (coins, referrals, contests, payments)
- Micro-event engine with priority gating and commercial gates

## Issues Identified

### 1. Animation Glitches
- **PetAnimation.tsx**: Frame transitions may stutter when switching sequences rapidly
- **PetBubble.tsx**: `appear` animation uses `useState` which creates new Animated.Value on each render - should use `useRef`
- **Missing `holdAtEnd` handling** for non-looping sequences (Jump_and_Landing, Greetings)
- **Web vs Native dual-buffer** sync issues during rapid state changes

### 2. Dialog/PetBubble Issues
- **PetBubble appear animation** re-creates Animated.Value on every prop change (tutorial, messageCard, menuOpen, supportOpen)
- **Tail positioning** calculation doesn't account for RTL or screen edges properly
- **Focus management** for accessibility incomplete
- **Z-index layering** issues when bubble overlaps with header/nav elements

### 3. Element Awareness Gaps
While PetAnchor exists on major screens, some elements lack anchors:
- **Wallet**: Coin balance, question mark for coin guide
- **Home**: Notification bell, XP, streak, daily progress, continue button, quick actions
- **Arena**: Tournament cards, duel entry, league progression
- **Tournament**: Prize table, action buttons, share
- **Tests/Series**: Series cards, filter chips, sort options

### 4. Revenue-Focused Behavior Gaps
- **CoinStage progression** tied only to anchor clicks, not actual user intent
- **Persona classification** runs but doesn't drive different interaction styles
- **Commercial gate** in decisionEngine needs tuning for "ready_to_topup" persona
- **No A/B test hooks** for messaging variants

### 5. Missing Page Coverage
Screens without PetAnchor integration:
- `/wallet/topup` - critical for conversion
- `/wallet/rewards` - redemption flow
- `/wallet/referral` - viral growth
- `/wallet/guide` - education
- `/series/[slug]` - series detail
- `/result/[attemptId]` - post-test moments
- `/exam/[attemptId]` - during test
- `/duels/play` - live duel
- `/tournament/[slug]/results` - post-contest

## Implementation Plan

### Phase 1: Fix Core Animation & Dialog Issues (Week 1)
1. **PetAnimation.tsx**
   - Fix `holdAtEnd` for non-looping sequences
   - Stabilize dual-buffer handoff on Web
   - Add `onFrameChange` callback for debugging

2. **PetBubble.tsx**
   - Move `appear` to `useRef` + `useEffect` pattern
   - Fix tail positioning for all 4 directions with screen bounds check
   - Add `focusScope` for accessibility
   - Fix z-index layering with portal-like rendering

3. **PetProvider.tsx**
   - Stabilize state transitions (IDLE → POINTING → THINKING → etc.)
   - Add transition logging for debugging

### Phase 2: Complete PetAnchor Coverage (Week 1-2)
Add PetAnchor to all missing screens and key elements:

| Screen | Anchors Needed |
|--------|----------------|
| wallet/topup | pack selection, payment method, confirm |
| wallet/rewards | reward cards, redeem buttons |
| wallet/referral | code display, share, copy, terms |
| wallet/guide | coin explanation sections |
| series/[slug] | enroll, test list, price, free preview |
| result/[attemptId] | review mistakes, share score, retry |
| exam/[attemptId] | question nav, timer, submit, flag |
| duels/play | answer options, timer, opponent |
| tournament/[slug]/results | ranking, prize, share, next contest |

### Phase 3: Revenue Behavior Enhancement (Week 2)
1. **Enhance `classifyPersona`** in tracker.ts:
   - Add `topupIntent` signal from payment page visits
   - Weight recent behavior higher (exponential decay)
   - Add `contestWinRate` for competitor persona

2. **Enhance `evaluatePetDecision`** in decisionEngine.ts:
   - Add `revenueIntentScore` combining persona + coinStage + wallet balance
   - Prioritize `topup_hint` for `ready_to_topup` with low balance
   - Prioritize `referral_prompt` for `earner` with 0 referrals
   - Prioritize `duel_invite` for `competitor` with high rating

3. **Add contextual nudges** in intelligence.ts:
   - `buildTopupNudge` - personalized pack recommendation
   - `buildContestEntryNudge` - featured contest with urgency
   - `buildReferralNudge` - social proof + bonus info
   - `buildDailyClaimNudge` - streak maintenance

### Phase 4: Interactive Guidance System (Week 2-3)
1. **Auto-scroll walkthroughs** - Already exists via `onScrollToTutorial`
2. **Element highlighting** - Add CSS-in-JS glow overlay on target anchor
3. **Contextual "Show me" buttons** - Already in PetBubble for tutorials
4. **Coin click → Wallet** - Verify `home.coins` anchor actionRoute = `/wallet`
5. **Question mark → Coin Guide** - Add anchor on home screen coin info

### Phase 5: Testing & Polish (Week 3)
1. **Animation regression tests** - Snapshot frame sequences
2. **Dialog accessibility audit** - Screen reader, focus trap, RTL
3. **Performance profiling** - 60fps on low-end devices
4. **A/B test framework** - Message variant tracking

## Key Files to Modify

### Core Animation & Dialog
- `apps/mobile/src/pet/PetAnimation.tsx` - Frame stability, holdAtEnd
- `apps/mobile/src/pet/PetBubble.tsx` - Appear animation, tail, z-index, focus
- `apps/mobile/src/pet/PetProvider.tsx` - State transitions, logging

### Behavior & Intelligence
- `apps/mobile/src/pet/tracker.ts` - Persona classification, coinStage
- `apps/mobile/src/pet/decisionEngine.ts` - Commercial gate, revenue scoring
- `apps/mobile/src/pet/intelligence.ts` - New advice builders

### PetAnchor Coverage (New/Modified Screens)
- `apps/mobile/src/app/wallet/topup.tsx`
- `apps/mobile/src/app/wallet/rewards.tsx`
- `apps/mobile/src/app/wallet/referral.tsx`
- `apps/mobile/src/app/wallet/guide.tsx`
- `apps/mobile/src/app/series/[slug].tsx`
- `apps/mobile/src/app/result/[attemptId].tsx`
- `apps/mobile/src/app/exam/[attemptId].tsx`
- `apps/mobile/src/app/duels/play.tsx`
- `apps/mobile/src/app/tournament/[slug]/results.tsx`

### Existing Screens - Add Missing Anchors
- `apps/mobile/src/app/(tabs)/home.tsx` - Verify all anchors
- `apps/mobile/src/app/(tabs)/arena.tsx` - Verify all anchors
- `apps/mobile/src/app/(tabs)/store.tsx` - Verify all anchors
- `apps/mobile/src/app/(tabs)/tests.tsx` - Verify all anchors
- `apps/mobile/src/app/(tabs)/profile.tsx` - Verify all anchors
- `apps/mobile/src/app/analysis.tsx` - Verify all anchors
- `apps/mobile/src/app/mistakes.tsx` - Verify all anchors
- `apps/mobile/src/app/notifications.tsx` - Verify all anchors
- `apps/mobile/src/app/support/index.tsx` - Verify all anchors
- `apps/mobile/src/app/tournament/[slug]/index.tsx` - Verify all anchors

## Success Metrics

| Metric | Target |
|--------|--------|
| Animation frame drops | < 1% on mid-tier devices |
| Dialog open latency | < 100ms |
| PetAnchor coverage | 100% of interactive elements |
| Coin click → Wallet conversion | > 15% |
| Referral share rate | > 5% of engaged users |
| Contest entry from PET nudge | > 10% of nudged users |
| Top-up from PET nudge | > 8% of nudged ready_to_topup |

## Risk Mitigation

1. **Animation regressions**: Test on iOS, Android, Web with reduced motion
2. **Performance**: Profile with React DevTools, keep bundle size < 50KB added
3. **Annoyance**: Strict interruption budget (max 3 unsolicited/hour), skip buttons on all
4. **Accessibility**: Full screen reader support, focus management, high contrast
5. **Localization**: All new strings in EN/HI with proper pluralization