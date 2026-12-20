import type { PetPeekZone } from '@testwise/shared';
import type { Rect } from './anchors';
import { effectiveEdgeRatios, SEQUENCE_BOUNDS } from './bounds';

export function visible(rect: Rect | null, width: number, height: number, topInset = 0, allowEdgeUi = false): rect is Rect {
  if (!rect) return false;
  const leftReserve = Math.max(0, rect.clipLeft ?? 0);
  const maxRight = Math.min(width, rect.clipRight ?? width);
  if (maxRight <= leftReserve) return false;
  const overlapLeft = Math.max(rect.x, leftReserve);
  const overlapRight = Math.min(rect.x + rect.width, maxRight);
  const visibleWidth = overlapRight - overlapLeft;

  if (allowEdgeUi) {
    const topReserve = Math.max(0, rect.clipTop ?? 0);
    const maxBottom = Math.min(height, rect.clipBottom ?? height);
    if (maxBottom <= topReserve) return false;
    const overlapTop = Math.max(rect.y, topReserve);
    const overlapBottom = Math.min(rect.y + rect.height, maxBottom);
    return (
      visibleWidth >= Math.min(rect.width, 24) &&
      overlapBottom - overlapTop >= Math.min(rect.height, 24)
    );
  }

  const bottomReserve = width < 768 ? 56 : 12;
  const topReserve = Math.max(4, topInset, rect.clipTop ?? 0);
  const maxBottom = Math.min(height - bottomReserve, rect.clipBottom ?? height);
  if (maxBottom <= topReserve) return false;
  // Require top edge to sit inside (or within 4px of) scroll container so elements tucked under headers trigger scroll prompt.
  if ((rect.clipTop ?? 0) > 0 && rect.y < (rect.clipTop ?? 0) - 4) return false;

  const minVisibleHeight = Math.min(rect.height, 44);
  const minVisibleWidth = Math.min(rect.width, Math.max(32, Math.min(rect.width * 0.5, 120)));
  const overlapTop = Math.max(rect.y, topReserve);
  const overlapBottom = Math.min(rect.y + rect.height, maxBottom);
  return (
    visibleWidth >= minVisibleWidth &&
    overlapBottom - overlapTop >= minVisibleHeight &&
    rect.y < maxBottom &&
    rect.y + rect.height > topReserve
  );
}

export function dockPosition(
  width: number,
  height: number,
  size: number,
  left = false,
  bottom = 0,
  hasNavRail = false,
) {
  const leftMargin = hasNavRail && width >= 768 ? 120 : 8;
  const bottomMargin = width < 768 ? 84 : 20;
  return { x: left ? leftMargin : width - size - 8, y: Math.max(12, height - bottom - bottomMargin - size) };
}

export function isLeftPeekZone(zone: PetPeekZone): boolean {
  return zone === 'upper-left' || zone === 'middle-left';
}

/** Flush screen-edge coordinate for Corner_Peeking so Twi grips the bezel cleanly without transparent gap. */
export function rightEdgePeekX(width: number, size: number, leftEdge = false, leftRailOffset = 0) {
  if (leftEdge) {
    const { left } = effectiveEdgeRatios('Corner_Peeking', true);
    return Math.round(leftRailOffset - left * size - 2);
  }
  const { right } = effectiveEdgeRatios('Corner_Peeking', false);
  return Math.round(width - right * size + 2);
}

/** Safe screen-edge slide destination for Corner_Hiding using real opaque padding. */
export function hidingSlideTargetX(width: number, size: number, leftEdge = false, leftRailOffset = 0) {
  if (leftEdge) {
    const { right } = effectiveEdgeRatios('Corner_Hiding', true);
    return Math.round(leftRailOffset - right * size - 6);
  }
  const { left } = effectiveEdgeRatios('Corner_Hiding', false);
  return Math.round(width - left * size + 6);
}

/** Pre-hide alignment coordinate along the viewport edge before stepping behind the curtain. */
export function hidingStartX(width: number, size: number, leftEdge = false, leftRailOffset = 0) {
  if (leftEdge) {
    const { left } = effectiveEdgeRatios('Corner_Hiding', true);
    return Math.round(leftRailOffset - left * size - 2);
  }
  const { right } = effectiveEdgeRatios('Corner_Hiding', false);
  return Math.round(width - right * size + 2);
}

/** Safe vertical positions along left or right viewport edges across all 5 peek zones. */
export function peekZoneY(zone: PetPeekZone, height: number, size: number, topInset = 0, bottomInset = 0) {
  const minTop = Math.max(topInset + (height >= 640 ? 188 : 116), height >= 640 ? 188 : 116);
  const lower = Math.max(minTop, height - bottomInset - (height >= 640 ? 84 : 76) - size);
  if (zone === 'upper-right' || zone === 'upper-left') return minTop;
  if (zone === 'middle-right' || zone === 'middle-left') {
    return Math.max(minTop, Math.min(lower - 12, Math.round((height - size) * 0.43)));
  }
  return lower;
}

/**
 * Places the companion beside a UI target on desktop, tablet, and mobile viewports
 * using calibrated hand alignment so the pointing hand aligns visually with the element
 * without overlapping the target or desktop left nav rail.
 */
export function beside(
  rect: Rect,
  width: number,
  height: number,
  size: number,
  preferredSide?: 'left' | 'right',
  topInset = 0,
  bottomInset = 0,
  isNavAnchor = false,
  hasNavRail = false,
) {
  const gap = 10;
  const mobile = width < 768;
  const minVisible = mobile ? 48 : size;
  const minLeftEdge = mobile ? 8 - (size - 52) : isNavAnchor ? 0 : hasNavRail ? 120 : 8;
  const bottomLimit = height - bottomInset - (mobile ? 84 : 24) - size;
  const minTop = Math.max(8, isNavAnchor || rect.y < topInset + 64 ? topInset + 4 : topInset + 68);

  const alignHandY = (side: 'left' | 'right') => {
    const seq = side === 'left' ? 'Pointing_Left' : 'Pointing_Right';
    const handYRatio = SEQUENCE_BOUNDS[seq].handRatio?.[1] ?? 0.55;
    const targetMidY = rect.y + Math.min(rect.height * 0.5, Math.max(24, rect.height * 0.35));
    const idealY = Math.round(targetMidY - handYRatio * size);
    return Math.max(minTop, Math.min(Math.max(minTop, bottomLimit), idealY));
  };

  const rightEdges = effectiveEdgeRatios('Pointing_Right');
  const leftEdges = effectiveEdgeRatios('Pointing_Left');

  const tryPlaceRightOfPet = () => {
    // Pet stands on the LEFT of target pointing RIGHT (`side: 'right'` -> POINTING_RIGHT).
    const x = Math.round(rect.x - rightEdges.right * size - gap);
    const visibleOnLeft = x + rightEdges.right * size;
    if (rect.x - gap >= minVisible && x >= minLeftEdge && visibleOnLeft <= rect.x) {
      return { x, y: alignHandY('right'), side: 'right' as const };
    }
    return null;
  };

  const tryPlaceLeftOfPet = () => {
    // Pet stands on the RIGHT of target pointing LEFT (`side: 'left'` -> POINTING_LEFT).
    const x = Math.round(rect.x + rect.width + gap - leftEdges.left * size);
    const rightVisible = width - (x + leftEdges.left * size);
    if (rightVisible >= (mobile ? 48 : size * 0.85) && x + size <= width + (mobile ? size - 48 : 8)) {
      return { x, y: alignHandY('left'), side: 'left' as const };
    }
    return null;
  };

  if (preferredSide === 'left') {
    const first = tryPlaceLeftOfPet() ?? tryPlaceRightOfPet();
    if (first) return first;
  } else {
    const first = tryPlaceRightOfPet() ?? tryPlaceLeftOfPet();
    if (first) return first;
  }

  // Fallback for bottom nav tabs on mobile: stand directly above the targeted nav tab.
  if (isNavAnchor && mobile && rect.y >= height - 110) {
    const center = rect.x + rect.width / 2 - size / 2;
    const x = Math.max(8, Math.min(width - size - 8, Math.round(center)));
    const y = Math.max(minTop, rect.y - size - 4);
    const side: 'left' | 'right' = x + size / 2 >= width / 2 ? 'left' : 'right';
    return { x, y, side };
  }

  // Fallback for full-width mobile cards: stand cleanly just below or above the card on the right dock edge.
  if (rect.y + rect.height + 6 <= bottomLimit) {
    return { x: width - size - 8, y: rect.y + rect.height + 6, side: 'left' as const };
  }
  if (rect.y - size - 6 >= minTop) {
    return { x: width - size - 8, y: rect.y - size - 6, side: 'left' as const };
  }

  return null;
}

/**
 * Compact dialogue stays inside the viewport, avoids overlapping the spotlighted
 * target or the mascot itself, and picks above/below/side cleanly.
 */
export function speechPlacement(
  pet: Rect,
  viewport: Rect,
  bubble: { width: number; height: number },
  target: Rect | null,
) {
  const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
  const minX = viewport.x + 8;
  const maxX = Math.max(minX, viewport.x + viewport.width - bubble.width - 8);
  const minY = viewport.y + 8;
  const maxY = Math.max(minY, viewport.y + viewport.height - bubble.height - 8);

  const centeredX = clamp(pet.x + pet.width / 2 - bubble.width / 2, minX, maxX);
  const leftOfPetX = clamp(pet.x - bubble.width - 12, minX, maxX);
  const rightOfPetX = clamp(pet.x + pet.width + 12, minX, maxX);

  const overlapBox = (ax: number, ay: number, aw: number, ah: number, bx: number, by: number, bw: number, bh: number) =>
    ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;

  const overlapsTarget = (x: number, y: number) =>
    !!target && overlapBox(x, y, bubble.width, bubble.height, target.x - 4, target.y - 4, target.width + 8, target.height + 8);
  const overlapsPet = (x: number, y: number) =>
    overlapBox(x, y, bubble.width, bubble.height, pet.x + 6, pet.y + 6, Math.max(12, pet.width - 12), Math.max(12, pet.height - 12));

  const petBesideTarget =
    !!target && pet.y < target.y + target.height && pet.y + pet.height > target.y;

  const candidates: { x: number; y: number; tail: 'bottom' | 'top' | 'right' | 'left' }[] = [
    { x: centeredX, y: pet.y - bubble.height - 12, tail: 'bottom' },
    ...(petBesideTarget && target
      ? [
          { x: centeredX, y: Math.min(pet.y, target.y) - bubble.height - 14, tail: 'bottom' as const },
          { x: centeredX, y: Math.max(pet.y + pet.height, target.y + target.height) + 14, tail: 'top' as const },
        ]
      : []),
    { x: centeredX, y: pet.y + pet.height + 12, tail: 'top' },
    { x: leftOfPetX, y: clamp(pet.y + pet.height / 2 - bubble.height / 2, minY, maxY), tail: 'right' },
    { x: rightOfPetX, y: clamp(pet.y + pet.height / 2 - bubble.height / 2, minY, maxY), tail: 'left' },
  ];

  const valid = candidates.filter((c) => c.x >= minX && c.x <= maxX && c.y >= minY && c.y <= maxY);
  const nonOverlapping = valid.filter((c) => !overlapsTarget(c.x, c.y) && !overlapsPet(c.x, c.y));
  if (target && nonOverlapping.length === 0) return null;

  const chosen =
    nonOverlapping[0] ??
    valid.find((c) => !overlapsPet(c.x, c.y)) ??
    valid[0] ?? {
      x: centeredX,
      y: clamp(pet.y - bubble.height - 12, minY, maxY),
      tail: pet.y - bubble.height - 12 >= minY ? ('bottom' as const) : ('top' as const),
    };

  return { x: chosen.x, y: chosen.y, above: chosen.tail === 'bottom', tail: chosen.tail };
}

/**
 * Fallback placement used only when an active tutorial or card must remain visible
 * even if a huge full-screen element leaves zero non-overlapping whitespace on mobile.
 */
export function fallbackBubblePlacement(
  pet: Rect,
  viewport: Rect,
  bubble: { width: number; height: number },
  target: Rect | null,
) {
  const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
  const minX = viewport.x + 8;
  const maxX = Math.max(minX, viewport.x + viewport.width - bubble.width - 8);
  const minY = viewport.y + 8;
  const maxY = Math.max(minY, viewport.y + viewport.height - bubble.height - 8);
  const centeredX = clamp(pet.x + pet.width / 2 - bubble.width / 2, minX, maxX);

  const overlapBox = (ax: number, ay: number, aw: number, ah: number, bx: number, by: number, bw: number, bh: number) =>
    ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  const overlapsPet = (x: number, y: number) =>
    overlapBox(x, y, bubble.width, bubble.height, pet.x + 6, pet.y + 6, Math.max(12, pet.width - 12), Math.max(12, pet.height - 12));

  const candidates: { x: number; y: number; tail: 'bottom' | 'top' | 'right' | 'left' }[] = [
    ...(target && target.y - bubble.height - 12 >= minY
      ? [{ x: centeredX, y: target.y - bubble.height - 12, tail: 'bottom' as const }]
      : []),
    { x: centeredX, y: clamp(pet.y - bubble.height - 12, minY, maxY), tail: 'bottom' },
    { x: centeredX, y: clamp(pet.y + pet.height + 12, minY, maxY), tail: 'top' },
    { x: centeredX, y: minY, tail: 'top' },
  ];

  const chosen = candidates.find((c) => !overlapsPet(c.x, c.y)) ?? candidates[0];
  return { x: chosen.x, y: chosen.y, above: chosen.tail === 'bottom', tail: chosen.tail };
}
