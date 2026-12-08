import type { AnimationName } from './assets';
import calibration from '../../assets/pet/calibration.json';

export interface SequenceBounds {
  /** Normalized opaque bounds [0..1] in source canvas before calibration transform. */
  left: number;
  top: number;
  right: number;
  bottom: number;
  centerX: number;
  footY: number;
  /** Calibration scale & vertical offset relative to `size`. */
  scale: number;
  translateY: number;
  /** Horizontal alignment compensation (fraction of `size`) so torso center stays consistent across sequences. */
  alignX: number;
  /** Approximate pointing hand position [xRatio, yRatio] inside `size` box when applicable. */
  handRatio?: readonly [number, number];
}

const RAW_BOUNDS: Record<AnimationName, Omit<SequenceBounds, 'scale' | 'translateY' | 'alignX'>> = {
  Greetings: { left: 0.074, top: 0.04, right: 0.898, bottom: 0.934, centerX: 0.512, footY: 0.92 },
  Idle_and_Blinking: { left: 0.094, top: 0.043, right: 0.789, bottom: 0.934, centerX: 0.473, footY: 0.934 },
  Jump_and_Landing: { left: 0.066, top: 0.03, right: 0.891, bottom: 0.941, centerX: 0.471, footY: 0.934 },
  Pointing_Left: { left: 0.078, top: 0.04, right: 0.902, bottom: 0.941, centerX: 0.525, footY: 0.941, handRatio: [0.165, 0.52] },
  Pointing_Right: { left: 0.051, top: 0.08, right: 0.797, bottom: 0.883, centerX: 0.418, footY: 0.883, handRatio: [0.83, 0.53] },
  Walking: { left: 0.074, top: 0.04, right: 0.805, bottom: 0.953, centerX: 0.46, footY: 0.942 },
  Corner_Peeking: { left: 0.27, top: 0.09, right: 0.9, bottom: 0.926, centerX: 0.584, footY: 0.926 },
  Corner_Hiding: { left: 0.27, top: 0.09, right: 0.957, bottom: 0.926, centerX: 0.658, footY: 0.926 },
  Celebration: { left: 0.043, top: 0.02, right: 0.863, bottom: 0.934, centerX: 0.473, footY: 0.934 },
  Thinking: { left: 0.086, top: 0.04, right: 0.797, bottom: 0.934, centerX: 0.471, footY: 0.934 },
};

const BASE_CENTER_X = 0.473;

export const SEQUENCE_BOUNDS: Record<AnimationName, SequenceBounds> = Object.fromEntries(
  (Object.keys(RAW_BOUNDS) as AnimationName[]).map((name) => {
    const raw = RAW_BOUNDS[name];
    const cal = (calibration.animations as Record<string, { scale: number; translateY: number }>)[name] ?? { scale: 1, translateY: 0 };
    // Keep torso horizontally anchored across standing/pointing transitions; keep Corner_* flush to viewport bezel.
    const isCorner = name === 'Corner_Peeking' || name === 'Corner_Hiding';
    const scaledCenterX = 0.5 + (raw.centerX - 0.5) * cal.scale;
    const alignX = isCorner ? 0 : Math.max(-0.045, Math.min(0.065, BASE_CENTER_X - scaledCenterX));
    return [name, { ...raw, scale: cal.scale, translateY: cal.translateY, alignX }];
  }),
) as Record<AnimationName, SequenceBounds>;

/** Computes transformed edge ratios inside a `size x size` box for flush viewport alignment. */
export function effectiveEdgeRatios(name: AnimationName, flipX = false) {
  const b = SEQUENCE_BOUNDS[name];
  const half = 0.5;
  const rawLeft = Math.max(0, half + (b.left - half) * b.scale + b.alignX);
  const rawRight = Math.min(1.08, half + (b.right - half) * b.scale + b.alignX);
  const centerX = b.centerX + b.alignX;
  if (flipX) {
    return {
      left: Math.max(0, 1 - rawRight),
      right: Math.min(1.08, 1 - rawLeft),
      centerX: 1 - centerX,
      footY: b.footY,
    };
  }
  return { left: rawLeft, right: rawRight, centerX, footY: b.footY };
}

