# Pet Guided Tour & Tutorial System

- **Title:** Multi-Step & Cross-Route Guided Tours, Spotlight Highlighting, Auto-Scroll & Step Completion
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (`pet.spec.ts` verifies `PUT /v1/pet/history` persistence and version upgrades)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Documents schema, default content (`61` tutorial steps), trigger/completion modes, walking/pointing choreography, spotlight rendering, auto-scroll, cross-route transitions, and database persistence.

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Role |
|---|---:|---|---|
| `packages/shared/src/pet.ts` | 2,610 | 263–285, 1,767–2,497 | `petTutorialSchema` & 61 default tutorial steps |
| `apps/mobile/src/pet/PetProvider.tsx` | 4,157 | 1–4,157 | Tour runner, walking, spotlight, auto-scroll, cross-route |
| `apps/mobile/src/pet/PetBubble.tsx` | 1,014 | 1–1,014 | Tutorial speech UI (`Skip`, `Next`, `Got it`) |
| `apps/mobile/src/pet/anchors.tsx` | 581 | 1–581 | Target `Rect` lookup, `scrollToAnchor`, `'interact'` listener |
| `apps/api/src/pet/pet.controller.ts` | 255 | 115–119 | `PUT /v1/pet/history` endpoint |
| `apps/api/src/pet/pet.service.ts` | 4,705 | 556–571 | `saveHistory` idempotent DB persistence |
| `apps/admin/src/pages/PetStudio.tsx` | 3,405 | 2,566–2,753 | Admin Tutorial Builder |

---

## 2. Tutorial Schema & Default Catalog (`packages/shared/src/pet.ts`)

`petTutorialSchema` (`pet.ts:263-285`) defines every guided step:
- **Identity & Versioning:** `id` (unique slug), `version` (integer `>= 1`; bumping `version` in Pet Studio re-unlocks the step for users who previously completed an older version), `expiresAt` (optional ISO date; expired steps emit `'tutorial_expired'` and are skipped).
- **Targeting:** `route`, `anchor` (canonical `PetAnchor` ID), `audience` (`'ALL' | 'SCHOOL' | 'EXAM'`), `minXp` (integer threshold), `enabled`, `priority` (`0..10`).
- **Execution:** `trigger` (`'visit' | 'manual'`), `completion` (`'acknowledge' | 'interact'`), `animation` (`PET_ANIMATIONS`), `next` (optional next step `id`, supporting same-route OR cross-route jumps!).
- **Bilingual Copy:** `en` and `hi` plain text (HTML angle brackets rejected).

`PET_DEFAULT_CONFIG.tutorials` contains **61** enabled steps spanning Home (`home.welcome`, `home.coins_intro`, `home.referral_intro`, `home.practice`, `home.compete`, `home.nav_arena`, `home.1`..`3`), Arena (`arena.1`..`4`, `duels.1`, `coin.1`), Store (`practice.1`..`8`), Wallet (`wallet.1`..`3`, `coins.1`, `topup.1`, `rewards.1`, `reward-detail.1`, `redemptions.1`, `referral.1`), Profile/Analysis/Tests/Results (`profile.1`..`3`, `tests.1`..`2`, `series.1`..`3`, `contest.1`..`3`, `ranking.1`, `results.1`..`2`, `analysis.1`..`3`, `mistakes.1`), Orders/Support/Settings (`orders.1`, `order-detail.1`, `support.1`, `support-new.1`, `support-ticket.1`, `notifications.1`, `notification-settings.1`, `settings.1`, `privacy.1`), plus `quiet_help_only` manual guides (`onboarding.1`, `join.1`).

---

## 3. Execution Lifecycle & Choreography (`PetProvider.tsx`)

```mermaid
sequenceDiagram
  participant Screen as Screen + PetAnchor
  participant PP as PetProvider
  participant Eng as PetBehaviorEngine
  participant API as PUT /v1/pet/history

  Screen->>PP: Route active (contextual_full) / User taps "Guide me"
  PP->>PP: Filter enabled, non-expired, audience/minXp, history[id] < step.version
  PP->>Screen: Locate target rect via PetAnchorRegistry
  alt Target below fold
    PP->>Screen: scrollToAnchor(step.anchor)
  end
  PP->>Eng: request("WALKING", priority=10)
  PP->>PP: Interpolate (x,y) to beside(targetRect) via walkDuration()
  Eng->>Eng: WALKING complete -> POINTING_LEFT / POINTING_RIGHT (or step.animation)
  PP->>Screen: Render spotlight mask + PetBubble (speechPlacement avoiding target)
  alt completion === "interact"
    Screen->>PP: Student taps PetAnchor -> record "target_interacted"
  else completion === "acknowledge"
    Screen->>PP: Student taps "Got it" / "Next" -> record "tutorial_acknowledged"
  end
  PP->>API: PUT /v1/pet/history { tutorialId, status, version }
  alt step.next exists
    opt step.next on different route
      PP->>Screen: router.push(nextStep.route) & continue tour
    end
  else End of chain
    PP->>Eng: return to dockPosition
    PP->>API: POST /v1/pet/events { event: "tutorial_completed" }
  end
```

1. **Eligibility Filtering (`PetProvider.tsx`):** A tutorial is eligible if `enabled === true`, not past `expiresAt`, `audience` matches user (`ALL` or `user.audience`), `xp >= minXp`, and `history[step.id]` has not completed/skipped at `>= step.version`. Auto-launch (`trigger: 'visit'`) only fires on `'contextual_full'` routes when not `muted`/`paused`/`hidden`.
2. **Walk, Auto-Scroll & Spotlight (`PetProvider.tsx:2795-3220`):**
   - Resolves `target` via `anchors.measure(step.anchor)`. If the anchor exists below viewport, calls `anchors.scrollToAnchor(step.anchor)` and waits briefly before computing `beside()`.
   - Animates Twi across screen during `WALKING` (`walkDuration` scaled by `settings.speed`), then switches to `step.animation` (`Pointing_Left` / `Pointing_Right` auto-flipped based on `beside()` side) and draws a translucent dark spotlight around `targetRect`.
3. **Completion & Cross-Route Continuation (`PetProvider.tsx:3180-3350`):**
   - `'interact'` mode waits for a real user click/key press on the `<PetAnchor>` wrapper (or manual fallback button) before advancing.
   - `'acknowledge'` mode advances on *"Next"* / *"Got it"*.
   - If `step.next` targets a different route (e.g., `home.nav_arena -> arena.1`), `PetProvider` sets pending cross-route step state and pushes the destination route so Twi continues guiding seamlessly upon navigation.
   - Dismissing/Skipping marks `'dismissed'` or `'skipped'` at `step.version` in `PetTutorialHistory` so Twi does not nag again until admin increments `step.version`.

---

## 4. Persistence & Server Behavior (`pet.service.ts:556-571`)

`PUT /v1/pet/history` calls `PetService.saveHistory(userId, tutorialId, status, version)` (`pet.service.ts:556-571`):
- Upserts `PetTutorialHistory` keyed by `(userId, tutorialId)` storing `{ status, version }`.
- Also updates `getMe()` summary map `{ [tutorialId]: { status, version } }` returned on startup (`GET /v1/pet/me`).

---

## 5. Edge Cases & Known Gaps

- **Missing Anchor Guard:** If a screen conditionally hides a `PetAnchor` or omits it, `PetProvider` waits briefly and safely aborts or falls back to center/dock without stalling screen interaction.
- **Dead Debug Branch (`PET-010`):** `PetProvider.tsx:2795-2804` contains an inert `if (false)` debug hold block in the walking completion callback.
- **Note on Store Step Prefix:** Default tutorials on `/store` carry legacy IDs `practice.1`..`practice.8` (`packages/shared/src/pet.ts:2015-2139`) while pointing to `route: '/store'`.

---

## 6. Related Documents

- [POSITIONING-AND-ANCHORS.md](./POSITIONING-AND-ANCHORS.md) | [ANIMATION-SYSTEM.md](./ANIMATION-SYSTEM.md) | [../admin/PET-STUDIO.md](../admin/PET-STUDIO.md) | [../user-flows/PET-JOURNEYS.md](../user-flows/PET-JOURNEYS.md)
