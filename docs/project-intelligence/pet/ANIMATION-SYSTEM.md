# Pet Animation Pipeline, Calibration & Finite State Machine

- **Title:** Sprite Asset Build Pipeline, Optical Calibration, Anti-Flicker Renderer & PetBehaviorEngine
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (`behavior-check.mjs` & `test_build.py` pass)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Documents the entire visual and motion pipeline of Twi from offline Pillow sprite generation through static bundling, calibration/edge alignment, anti-flicker frame playback, blink/breathing synthesis, reduced-motion handling, and state transition prioritization.

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Role |
|---|---:|---|---|
| `scripts/pet/build.py` | 69 | 1–69 | PNG -> lossless WebP multi-DPI sprite compiler |
| `scripts/pet/test_build.py` | 26 | 1–26 | Asset & manifest integrity unit test |
| `scripts/pet/behavior-check.mjs` | 7 | 1–7 | State machine unit verification |
| `apps/mobile/assets/pet/manifest.json` | 727 | 1–727 | Frame durations, loop flags, anchors, thinking holds |
| `apps/mobile/assets/pet/calibration.json` | 126 | 1–126 | Per-sequence `scale`, `translateY`, `footAnchor`, `headAnchor` |
| `apps/mobile/src/pet/assets.ts` | 56 | 1–56 | Static `require()` bundle map (`10` x `3` sizes) |
| `apps/mobile/src/pet/bounds.ts` | 65 | 1–65 | Raw alpha ratios & horizontal `alignX` clamping |
| `apps/mobile/src/pet/behavior.ts` | 102 | 1–102 | 13-state FSM, priority & token cancellation |
| `apps/mobile/src/pet/PetAnimation.tsx` | 812 | 1–812 | Native/Web renderer, DPR resolution, breathing/blink |
| `apps/mobile/src/pet/PetPreview.tsx` | 34 | 1–34 | `__DEV__`-only animation preview helper |

---

## 2. Asset Pipeline & On-Disk Sprite Inventory

- **Source Masters:** `Testwise_Animations_Pack/` referenced in `scripts/pet/build.py:8` is **not committed** in the workspace; prebuilt assets reside under `apps/mobile/assets/pet/{128,256,512}/`.
- **10 Canonical Sequences / 74 Frames (`PET_ANIMATIONS` in `packages/shared/src/pet.ts:4-15`, `manifest.json`):**
  1. `Greetings` (10 frames, `loop: false`, `next: Idle_and_Blinking`)
  2. `Idle_and_Blinking` (6 frames, `loop: true`, `[2800, 100, 80, 100, 140, 1800]` ms)
  3. `Jump_and_Landing` (8 frames, `loop: false`)
  4. `Pointing_Left` (6 frames, `loop: false`)
  5. `Pointing_Right` (6 frames, `loop: false`)
  6. `Walking` (8 frames, `loop: true`, `110` ms each)
  7. `Corner_Peeking` (8 frames, `loop: false`)
  8. `Corner_Hiding` (6 frames, `loop: false`)
  9. `Celebration` (10 frames, `loop: false`)
  10. `Thinking` (6 frames, `loop: false`, `thinkingHoldFrames: [1, 2, 3]`)
- **On-Disk Bundle Footprint:** 74 lossless RGBA WebP files per resolution (`128`: `1,229,262` B; `256`: `3,485,042` B; `512`: `10,565,746` B; total `15,280,050` B across 222 `.webp` assets), validated by `test_build.py`.

---

## 3. Optical Calibration & Bounds Alignment (`bounds.ts` & `calibration.json`)

- `calibration.json` (`version: 2`) provides per-sequence `scale`, `translateY`, `footAnchor`, and `headAnchor`.
- `apps/mobile/src/pet/bounds.ts:36-65` computes `SEQUENCE_BOUNDS` from `RAW_BOUNDS` (alpha bounding boxes including `handRatio` on `Pointing_Left` and `Pointing_Right`):
  - `scaledCenterX = 0.5 + (raw.centerX - 0.5) * cal.scale`
  - For non-corner sequences, `alignX` aligns torso center toward `Idle_and_Blinking`'s `0.473`, clamped strictly to `[-0.045, 0.065]` to avoid clipping.
  - `effectiveEdgeRatios(name, flipX)` calculates dynamic left/right/hand edge coordinates used by `position.ts` to position speech tails flush with Twi's pointing hand or body.
- Note: `PetStudio.tsx:95-107` duplicates `RAW_CENTER_X` locally rather than importing `bounds.ts`.

---

## 4. Finite State Machine (`PetBehaviorEngine` in `behavior.ts`)

`PetBehaviorEngine` (`apps/mobile/src/pet/behavior.ts:2-102`) manages **13 discrete `PetState` values**:
`HIDDEN`, `GREETING`, `JUMPING`, `IDLE`, `WALKING`, `POINTING_LEFT`, `POINTING_RIGHT`, `PEEKING`, `HIDING`, `CELEBRATING`, `THINKING`, `SPEAKING`, `SLEEPING`.

- **Animation Mapping (`animationForState`):** `SPEAKING` and `SLEEPING` map to `Idle_and_Blinking` (with `SLEEPING` holding static pose or gentle idle). `HIDDEN` renders no sprite (`null`).
- **Preemption & Token Cancellation (`behavior.ts:50-102`):**
  - Every `request(nextState, priority)` increments a monotonic `token` ID; `complete(token)` rejects stale completion callbacks if a higher-priority transition preempted the sequence.
  - `setBlocked(true)` forces immediate `HIDDEN` and rejects all `request()` calls while blocked (e.g., active exam/auth/blocked route).
  - Completion chain (`complete`): `GREETING -> JUMPING -> IDLE`; `HIDING -> HIDDEN`; `PEEKING`/`POINTING_*`/`CELEBRATING`/`THINKING` -> `IDLE` (overridden by `PetProvider.tsx` when transitioning `WALKING -> POINTING_*` or `PEEKING -> HIDING`).

```mermaid
stateDiagram-v2
  [*] --> HIDDEN
  HIDDEN --> GREETING : Launch / Recall
  GREETING --> JUMPING : onComplete
  JUMPING --> IDLE : onComplete
  IDLE --> WALKING : Walk to anchor
  WALKING --> POINTING_LEFT : Anchor left
  WALKING --> POINTING_RIGHT : Anchor right
  POINTING_LEFT --> IDLE : Dismiss / Complete
  POINTING_RIGHT --> IDLE : Dismiss / Complete
  IDLE --> PEEKING : Idle edge peek
  PEEKING --> HIDING : Settle / Dismiss
  HIDING --> HIDDEN : onComplete
  IDLE --> CELEBRATING : XP / Level / Goal / Payment OK
  IDLE --> THINKING : Quick Ask / Thinking hold
  THINKING --> IDLE : onComplete
  IDLE --> SLEEPING : idleSeconds elapsed
  [*] --> HIDDEN : setBlocked(true)
```

---

## 5. Anti-Flicker Frame Renderer (`PetAnimation.tsx`)

To avoid blank-frame flicker during frame advances or sequence switches across iOS, Android, and Web, `PetAnimation.tsx:156-812`:
1. **DPR Resolution Tiering:** Chooses `128`, `256`, or `512` WebP variants from `assets.ts` based on rendered pixel size x `PixelRatio.get()`, and pre-warms frames via `warmPetSequences()`.
2. **Web Rendering Path:** Renders a persistent DOM `<img>` element strip (`pointerEvents: none`, pre-decoded) alongside a frozen cross-sequence backdrop during sequence switches so no transparent flash occurs before frame 0 paints.
3. **Native Rendering Path:** Uses a dual-buffer native `<Image>` swap (showing the newly decoded frame only `onLoad` / after pre-decode) plus frozen previous frame backdrop.
4. **Organic Timing Synthesis:**
   - **Breathing:** Subtle vertical `Animated.loop` during `IDLE` (disabled under `reducedMotion` or non-idle animations).
   - **Organic Blinking:** Modulates `Idle_and_Blinking` frame 0 hold with PRNG jitter and injects a **26% chance of double-blink**.
   - **Greeting Wave Hold:** Extends `Greetings` frame 0 by `settings.greetingDelayMs` (default `1400` ms, range `0..3000` ms).
   - **Thinking Hold:** Holds frames in `thinkingHoldFrames` (`[1, 2, 3]`) while thinking (`thinkingHold` prop).
5. **Admin Circuit Breakers (`settings.assetConfig`):**
   - `disabledAnimations`: any disabled sequence silently falls back to `Idle_and_Blinking` at runtime (`PetProvider.tsx:170`).
   - `preferredReducedMotionPose`: static frame pose rendered when OS/user `reducedMotion` is active (`PetAnimation.tsx`).

---

## 6. Verification & Edge Cases

- **Verified:**
  - `node scripts/pet/behavior-check.mjs` -> **PASS** (cancellation token guard, priority preemption, gameplay `setBlocked(true)`, `GREETING -> JUMPING`, `PEEKING` preemption).
  - `PYTHONPATH=scripts/pet python3 -m unittest scripts/pet/test_build.py` -> **PASS** (2/2 tests, all 74 WebP frames per resolution decode cleanly as `RGBA` matching `manifest.json`).
- **Asset Failure Handling:** If an `<Image>` fails to load on device, `PetProvider.tsx` logs an `asset_load_failure` `PetEvent` surfaced in `PetStudio` Overview (`sum.assetFailures`).
- **Dead Debug Code (`PET-010`):** `PetProvider.tsx:2795-2804` contains a disabled `if (false)` debug pause block inside the `WALKING` completion handler.

---

## 7. Related Documents

- [POSITIONING-AND-ANCHORS.md](./POSITIONING-AND-ANCHORS.md) | [TUTORIAL-SYSTEM.md](./TUTORIAL-SYSTEM.md) | [ADMIN-CONFIGURATION-CONNECTIONS.md](./ADMIN-CONFIGURATION-CONNECTIONS.md) | [../admin/PET-STUDIO.md](../admin/PET-STUDIO.md)
