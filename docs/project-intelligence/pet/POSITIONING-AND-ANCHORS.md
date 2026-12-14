# Pet Positioning, Anchors & Scroll Tracking System

- **Title:** Coordinate Math, Speech Bubble Collision Avoidance, Anchor Registry & Scroll Measurement
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (`position-check.mjs` passes across 5 viewport widths)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Documents spatial math (`position.ts`, `bounds.ts`), cross-platform anchor measurement (`anchors.tsx`), scroll tracking (`scroll.ts`), and the canonical 258-anchor catalog (`pet-registry.ts`).

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Purpose |
|---|---:|---|---|
| `apps/mobile/src/pet/position.ts` | 278 | 1–278 | Dock, peek/hide, beside-target, bubble placement |
| `apps/mobile/src/pet/bounds.ts` | 65 | 1–65 | Sprite alpha & hand ratios (`handRatio`) |
| `apps/mobile/src/pet/anchors.tsx` | 581 | 1–581 | `PetAnchorRegistry`, `<PetAnchor>`, DOM/RN measure |
| `apps/mobile/src/pet/scroll.ts` | 211 | 1–211 | Scroll container registry & scroll-activity events |
| `packages/shared/src/pet-registry.ts` | 762 | 1–762 | `PET_ANCHOR_CATALOG` (258 anchors, 30 groups) |
| `scripts/pet/position-check.mjs` | 63 | 1–63 | Multi-width bounds & peek math verification |

---

## 2. Spatial Positioning Engine (`position.ts` & `bounds.ts`)

1. **Dock & Edge-Safe Bounds (`position.ts:45-105`):**
   - `dockPosition(width, height, size, dock, bottomInset, ...)` anchors Twi cleanly at the lower left or right safe zone (`leftRailOffset` aware for tablet/desktop web side-rails).
   - `visible(rect, width, height, topInset, allowEdgeUi)` ensures target UI elements intersect the usable viewport (requiring explicit `allowEdgeUi` for `nav.*` or `header.*` anchors).
   - **3-Tier Peeking & Hiding Math (`rightEdgePeekX`, `hidingSlideTargetX`, `hidingStartX`, `peekZoneY`):** Supports `upper-right`, `middle-right`, `lower-right`, `middle-left`, and `upper-left` peek zones. `Corner_Peeking` aligns flush to the screen edge; `Corner_Hiding` slides cleanly out beyond the edge while clamping inside safe container bounds.
2. **Beside-Target Walking (`beside` at `position.ts:108-188`):**
   - Computes target resting `(x, y)` either left or right of an anchor `Rect` depending on available horizontal room, flipping `Pointing_Left` vs `Pointing_Right` (`flipX` aware) using `effectiveEdgeRatios()` (`bounds.ts:49-65`) so Twi's outstretched hand aims right beside the UI element without overlapping it.
3. **Speech Bubble Collision Avoidance (`speechPlacement`, `fallbackBubblePlacement` at `position.ts:189-278`):**
   - Evaluates 4 candidate bubble placements around Twi (above-left, above-right, below-left, below-right) clamped inside `[8, width - bubbleW - 8]` and `[topInset + 8, height - bubbleH - bottomInset]`.
   - Any candidate overlapping the highlighted `target` anchor `Rect` is rejected (`speechPlacement` returns `null` when *all* placements intersect a large target, deferring dialogue rather than covering the UI element — verified by `position-check.mjs:48-50`!).

---

## 3. Anchor Registry & Measurement (`anchors.tsx`)

`PetAnchorRegistry` (`apps/mobile/src/pet/anchors.tsx:145-463`) tracks all mounted `<PetAnchor id route subTab label funnel>` wrappers:
- **Cross-Platform Measurement:**
  - **Web:** Inspects DOM bounding rect (`getBoundingClientRect`), ignores hidden elements (`isDomElementHidden` checking `display:none`, `visibility:hidden`, `opacity:0`, `aria-hidden`, zero size), and walks ancestor overflow-clipping containers to compute true clipped visible bounds.
  - **Native (iOS / Android):** Uses RN `measureInWindow` and associates `scrollKey` containers so `findBelowViewport()` can detect off-screen targets below the fold.
- **Route/SubTab Scoping:** `inferAnchorOwnerRoutes(id)` and `lookupRegistrySubTab()` avoid false-positive pointing to off-tab or off-screen mounts when tabs stay mounted in memory (e.g., Arena tabs).
- **Auto-Scroll (`scrollToAnchor`):** Scrolls either Web DOM containers (`scrollIntoView` / scroll container offset) or Native `ScrollView` / `FlatList` handles registered via `usePetScrollContainer` (`scroll.ts:155-211`) to bring off-screen tutorial or scroll-discovery targets into view before Twi walks to them.
- **Unified Telemetry Bridge (`anchors.tsx:470-488`):** Every click/press/keydown on `<PetAnchor>` notifies `PetAnchorRegistry` subscribers (advancing `'interact'` completion tutorials and updating local `PetBehaviorProfile`) AND emits `trackTelemetryEvent({ eventType: 'click', elementId, elementTag: 'PetAnchor', funnel, ... })` into `/v1/telemetry/events`.

---

## 4. Scroll Discovery Integration (`scroll.ts` & `PetProvider.tsx`)

- `usePetScrollContainer(key)` (`scroll.ts:155-211`) registers scrollable view refs and updates `scrollY`, notifying `subscribePetScrollActivity()` listeners and forwarding scroll depth (`trackTelemetryScroll`) to `apps/mobile/src/lib/telemetry.ts`.
- When `settings.scrollSuggestionsEnabled` is true and a user pauses scrolling above lower-page elements, `PetProvider.tsx` queries `registry.findBelowViewport()` to optionally trigger a gentle `scroll_discovery` prompt (governed by `decisionEngine` budgets).

---

## 5. Canonical Anchor Catalog (`PET_ANCHOR_CATALOG`)

- `packages/shared/src/pet-registry.ts` defines **`258` canonical anchor IDs** grouped across **`30` route groups** (`PET_ANCHOR_GROUPS`).
- Pet Growth Studio's `AnchorPickerField` (`PetStudioPanels.tsx:361-436`) consumes `PET_ANCHOR_CATALOG` & `PET_ANCHOR_GROUPS` directly so admins select valid anchors when authoring tutorials or `BehaviorRule` highlight targets, warning (without blocking) on custom anchors.
- **Gap (`PET-001`):** Backend `PetService.getContext()` references 4 practice anchors (`practice.resume`, `practice.revision`, `practice.adaptive`, `practice.mistakes` at `pet.service.ts:2731-2831`) that are **not present** in `PET_ANCHOR_CATALOG` or any mobile screen.

---

## 6. Verification & Related Documents

- **Verified:** `node scripts/pet/position-check.mjs` -> **PASS** across widths `[320, 393, 768, 1115, 1440]` for viewport clamping, target avoidance (`null` return), 3-zone vertical peek ordering, flush right-edge peek, and off-edge slide coordinates.
- **Related Docs:** [ANIMATION-SYSTEM.md](./ANIMATION-SYSTEM.md) | [ROUTE-AWARENESS.md](./ROUTE-AWARENESS.md) | [TUTORIAL-SYSTEM.md](./TUTORIAL-SYSTEM.md) | [PET-PAGE-COVERAGE.md](./PET-PAGE-COVERAGE.md)
