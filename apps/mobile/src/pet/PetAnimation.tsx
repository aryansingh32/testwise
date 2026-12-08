/**
 * PetAnimation — Zero-flicker elapsed-time sprite renderer.
 *
 * Anti-flicker architecture:
 *  - Never unmounts across sequence transitions (no `key={token}` teardown).
 *  - On Web, keeps all frames of the active sequence persistently mounted as
 *    native HTML `<img>` elements (toggling GPU `opacity` only, never mutating
 *    `src` or triggering RN-Web `ImageLoader` state resets) plus a frozen
 *    previous-frame backdrop that holds 100% opaque until the incoming sequence's
 *    target frame has finished decoding (`complete && naturalWidth > 0`).
 *  - On Native (iOS / Android), maintains two persistent `<Image>` slots (`[0, 1]`),
 *    keeping the active slot opaque until the standby slot fires `onLoad`.
 *  - Pre-decodes all sequences idempotently once per resolution (`warmedResolutions`).
 *  - Supports configurable `greetingDelayMs` anticipation hold on Greetings f0,
 *    full 6-frame Idle_and_Blinking playback with seeded organic intervals and
 *    double-blinks, Thinking `[1,2,3]` loop -> `[4,5]` realization, holdLastFrame,
 *    holdAtEnd, pause/resume remaining time tracking, and single onComplete.
 */
import { createElement, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, PixelRatio, Platform } from 'react-native';
import { useAnimatedValue } from '../lib/animated';
import { useReducedMotion } from '../components/Motion';
import { frames, manifest, type AnimationName } from './assets';
import { SEQUENCE_BOUNDS } from './bounds';
import { createPetRng, type PetRng } from './rng';

type AnimationMeta = {
  frames: readonly { durationMs: number }[];
  loop: boolean;
  thinkingHoldFrames: readonly number[] | null;
};

type SlotFrame = {
  uriKey: string;
  webSrc: string | null;
  source: number | { uri: string };
  scale: number;
  translateY: number;
  alignX: number;
};

const ALL_SEQUENCES = Object.keys(frames) as AnimationName[];
const decodedUriCache = new Set<string>();
const inflightPreloads = new Map<string, Promise<void>>();
const warmedResolutions = new Set<128 | 256 | 512>();

function resolveUri(src: unknown): string | null {
  if (typeof src === 'string') return src;
  if (typeof src === 'object' && src !== null) {
    if ('uri' in src && typeof (src as { uri?: unknown }).uri === 'string') {
      return (src as { uri: string }).uri;
    }
    if ('default' in src && typeof (src as { default?: unknown }).default === 'string') {
      return (src as { default: string }).default;
    }
  }
  const resolveAsset = (Image as unknown as { resolveAssetSource?: (s: unknown) => { uri?: string } }).resolveAssetSource;
  return resolveAsset?.(src)?.uri ?? null;
}

function makeSlotFrame(name: AnimationName, resolution: 128 | 256 | 512, index: number, size: number): SlotFrame {
  const list = frames[name][resolution];
  const clamped = Math.max(0, Math.min(index, list.length - 1));
  const source = list[clamped];
  const uri = resolveUri(source);
  const bounds = SEQUENCE_BOUNDS[name];
  return {
    uriKey: uri ?? `${name}:${resolution}:${clamped}`,
    webSrc: uri,
    source: source as number | { uri: string },
    scale: bounds.scale,
    translateY: bounds.translateY * size,
    alignX: bounds.alignX * size,
  };
}

async function decodeUri(uri: string): Promise<void> {
  if (decodedUriCache.has(uri)) return;
  const existing = inflightPreloads.get(uri);
  if (existing) return existing;

  const job = (async () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && 'Image' in window) {
      await new Promise<void>((resolve) => {
        const img = new window.Image();
        let done = false;
        const finish = (ok: boolean) => {
          if (done) return;
          done = true;
          if (ok && img.complete && img.naturalWidth > 0) {
            decodedUriCache.add(uri);
          }
          resolve();
        };
        img.onload = () => {
          if (img.naturalWidth <= 0) {
            finish(false);
            return;
          }
          if (typeof img.decode === 'function') {
            void img.decode().then(
              () => finish(true),
              () => finish(img.complete && img.naturalWidth > 0),
            );
          } else {
            finish(true);
          }
        };
        img.onerror = () => finish(false);
        img.src = uri;
        if (img.complete && img.naturalWidth > 0) {
          if (typeof img.decode === 'function') {
            void img.decode().then(
              () => finish(true),
              () => finish(true),
            );
          } else {
            finish(true);
          }
        }
      });
    } else if (typeof Image.prefetch === 'function') {
      const ok = await Image.prefetch(uri).catch(() => false);
      if (ok !== false) decodedUriCache.add(uri);
    }
  })().finally(() => {
    inflightPreloads.delete(uri);
  });

  inflightPreloads.set(uri, job);
  return job;
}

async function decodeUriBatch(uris: readonly string[], concurrency = 3, isCancelled?: () => boolean): Promise<void> {
  const pending = uris.filter((u) => Boolean(u) && !decodedUriCache.has(u));
  for (let i = 0; i < pending.length; i += concurrency) {
    if (isCancelled?.()) return;
    await Promise.all(pending.slice(i, i + concurrency).map((u) => decodeUri(u)));
  }
}

/** Pre-decodes sprite sequences ahead of mount so state transitions never flash empty or unloaded frames. */
export async function warmPetSequences(names: readonly AnimationName[], size = 96): Promise<void> {
  const dpr = PixelRatio.get();
  const resolution: 128 | 256 | 512 = size * dpr <= 128 ? 128 : size * dpr <= 256 ? 256 : 512;
  const uris: string[] = [];
  for (const seq of names) {
    for (const src of frames[seq][resolution]) {
      const uri = resolveUri(src);
      if (uri) uris.push(uri);
    }
  }
  await decodeUriBatch(uris, 3);
}

export const PetAnimation = memo(function PetAnimation({
  name,
  token = 0,
  size = 96,
  paused = false,
  reducedMotion = false,
  preferredReducedMotionPose = 'Idle_and_Blinking',
  speed = 1,
  greetingDelayMs = 1400,
  thinking = false,
  holdLastFrame = false,
  holdAtEnd = false,
  flipX = false,
  seed,
  onComplete,
  onFailure,
  onFrameChange,
}: {
  name: AnimationName;
  token?: number;
  size?: number;
  paused?: boolean;
  reducedMotion?: boolean;
  preferredReducedMotionPose?: AnimationName;
  speed?: number;
  greetingDelayMs?: number;
  thinking?: boolean;
  holdLastFrame?: boolean;
  holdAtEnd?: boolean;
  flipX?: boolean;
  seed?: number;
  onComplete?: () => void;
  onFailure?: () => void;
  onFrameChange?: (frameIndex: number) => void;
}) {
  const isWeb = Platform.OS === 'web';
  const systemReducedMotion = useReducedMotion();
  const isReducedMotion = Boolean(reducedMotion || systemReducedMotion);
  const dpr = PixelRatio.get();
  const resolution: 128 | 256 | 512 = size * dpr <= 128 ? 128 : size * dpr <= 256 ? 256 : 512;

  const [failed, setFailed] = useState(false);
  const effectiveName: AnimationName = failed
    ? 'Idle_and_Blinking'
    : isReducedMotion && name === 'Idle_and_Blinking' && preferredReducedMotionPose && frames[preferredReducedMotionPose]
      ? preferredReducedMotionPose
      : name;

  const sources = frames[effectiveName][resolution];
  const originalDefinition = manifest.animations[name] as AnimationMeta;
  const definition = manifest.animations[effectiveName] as AnimationMeta;
  const lastIdx = Math.max(0, sources.length - 1);

  const initialIdx = holdLastFrame || (isReducedMotion && (!originalDefinition.loop || effectiveName !== 'Idle_and_Blinking')) ? lastIdx : 0;
  const [index, setIndex] = useState(initialIdx);

  // Native dual-buffer state (`activeSlot`: 0 or 1 renders on top cleanly).
  const [slotFrames, setSlotFrames] = useState<[SlotFrame, SlotFrame]>(() => {
    const f = makeSlotFrame(effectiveName, resolution, initialIdx, size);
    return [f, f];
  });
  const [activeSlot, setActiveSlot] = useState<0 | 1>(0);
  const [, notifyNativeLoad] = useState(0);
  const standbyLoadedRef = useRef<Record<string, boolean>>({});

  // Web DOM-verified frame readiness & dual-buffered cross-sequence frozen backdrop (never blanks during sequence handoff).
  const webSeqKey = `${effectiveName}:${resolution}`;
  const [webFrameState, setWebFrameState] = useState<{
    seq: string;
    keys: Record<number, boolean>;
  }>({ seq: '', keys: {} });
  const [bdSlots, setBdSlots] = useState<[SlotFrame | null, SlotFrame | null]>([null, null]);
  const [activeBdSlot, setActiveBdSlot] = useState<0 | 1>(0);
  const bdSlotsRef = useRef<[SlotFrame | null, SlotFrame | null]>([null, null]);
  bdSlotsRef.current = bdSlots;
  const bdReadyRef = useRef<Record<string, boolean>>({});
  const webRootRef = useRef<{ querySelectorAll?: (q: string) => Iterable<unknown> } | null>(null);

  // Frame change callback for debugging/analytics
  const onFrameChangeRef = useRef(onFrameChange);

  const rngRef = useRef<PetRng>(createPetRng(seed));
  const doubleBlinkStepRef = useRef(0);
  const genRef = useRef(0);
  const completedRef = useRef(false);
  const holdingEndRef = useRef(false);
  const remainingRef = useRef<{ index: number; ms: number } | null>(null);
  const frameArmedAtRef = useRef<number>(0);

  const onCompleteRef = useRef(onComplete);
  const onFailureRef = useRef(onFailure);
  useEffect(() => {
    onCompleteRef.current = onComplete;
    onFailureRef.current = onFailure;
    onFrameChangeRef.current = onFrameChange;
  }, [onComplete, onFailure, onFrameChange]);

  // Subtle vertical breathing on Idle only (GPU transform on outer wrapper inside bounds).
  const breathe = useAnimatedValue(0);
  useEffect(() => {
    if (effectiveName !== 'Idle_and_Blinking' || paused || isReducedMotion || holdLastFrame || failed) {
      breathe.stopAnimation();
      breathe.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, {
          toValue: -1.4,
          duration: 1500,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: !isWeb,
          isInteraction: false,
        }),
        Animated.timing(breathe, {
          toValue: 0,
          duration: 1500,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: !isWeb,
          isInteraction: false,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [effectiveName, paused, isReducedMotion, holdLastFrame, failed, breathe, isWeb]);

  // Reset sequence playback cleanly whenever `name` or `token` changes WITHOUT remounting!
  const playbackKey = `${name}:${token}`;
  const lastPlaybackKeyRef = useRef(playbackKey);
  const isSequenceResetting = lastPlaybackKeyRef.current !== playbackKey;
  useEffect(() => {
    if (lastPlaybackKeyRef.current !== playbackKey) {
      lastPlaybackKeyRef.current = playbackKey;
      genRef.current++;
      completedRef.current = false;
      holdingEndRef.current = false;
      remainingRef.current = null;
      doubleBlinkStepRef.current = 0;
      setFailed(false);
      setIndex(holdLastFrame || (isReducedMotion && (!originalDefinition.loop || effectiveName !== 'Idle_and_Blinking')) ? lastIdx : 0);
    }
  }, [playbackKey, holdLastFrame, isReducedMotion, originalDefinition.loop, effectiveName, lastIdx]);

  useEffect(() => {
    if (holdLastFrame) {
      setIndex(lastIdx);
    }
  }, [holdLastFrame, lastIdx]);

  // Target frame to display now; under reducedMotion settle cleanly on an expressive gesture frame (not blank/neutral frame 0).
  const displayIdx = holdLastFrame
    ? lastIdx
    : isReducedMotion
      ? !originalDefinition.loop || effectiveName !== 'Idle_and_Blinking'
        ? lastIdx
        : 0
      : isSequenceResetting
        ? 0
        : Math.min(index, lastIdx);
  const desired = useMemo(
    () => makeSlotFrame(effectiveName, resolution, displayIdx, size),
    [effectiveName, resolution, displayIdx, size],
  );

  // Web active-frame decode check: strictly require DOM <img> decode verification in current sequence.
  const webDesiredReady = isWeb && webFrameState.seq === webSeqKey && Boolean(webFrameState.keys[displayIdx]);

  // Pre-build Web sprite frames cleanly for active sequence without mutating DOM node `src` during playback.
  const webSequenceFrames = useMemo(
    () => (isWeb ? sources.map((_, i) => makeSlotFrame(effectiveName, resolution, i, size)) : []),
    [isWeb, sources, effectiveName, resolution, size],
  );

  const currentWebSequence = useRef(webSeqKey);
  currentWebSequence.current = webSeqKey;

  const markWebFrameReady = useCallback((seq: string, frameIndex: number, sf: SlotFrame) => {
    if (seq !== currentWebSequence.current) return;
    decodedUriCache.add(sf.uriKey);
    standbyLoadedRef.current[sf.uriKey] = true;
    setWebFrameState((prev) => {
      const sameSeq = prev.seq === seq;
      if (sameSeq && prev.keys[frameIndex]) return prev;
      return {
        seq,
        keys: sameSeq ? { ...prev.keys, [frameIndex]: true } : { [frameIndex]: true },
      };
    });
  }, []);

  const confirmWebImg = useCallback(
    (seq: string, frameIndex: number, sf: SlotFrame, el: { complete?: boolean; naturalWidth?: number; decode?: () => Promise<void> } | null) => {
      if (!el || !el.complete || (el.naturalWidth ?? 0) <= 0) return;
      if (typeof el.decode === 'function') {
        void el.decode().then(
          () => {
            if (el.complete && (el.naturalWidth ?? 0) > 0) markWebFrameReady(seq, frameIndex, sf);
          },
          () => {
            if (el.complete && (el.naturalWidth ?? 0) > 0) markWebFrameReady(seq, frameIndex, sf);
          },
        );
      } else {
        markWebFrameReady(seq, frameIndex, sf);
      }
    },
    [markWebFrameReady],
  );

  const confirmBackdropImg = useCallback(
    (slot: 0 | 1, uriKey: string, el: { complete?: boolean; naturalWidth?: number; decode?: () => Promise<void> } | null) => {
      if (!el || !el.complete || (el.naturalWidth ?? 0) <= 0) return;
      const done = () => {
        if (!el.complete || (el.naturalWidth ?? 0) <= 0) return;
        bdReadyRef.current[uriKey] = true;
        setActiveBdSlot((cur) => (cur === slot ? cur : slot));
      };
      if (typeof el.decode === 'function') {
        void el.decode().then(done, done);
      } else {
        done();
      }
    },
    [],
  );

  // Keep standby Web backdrop synced to the currently visible painted frame BEFORE sequence switch, without loop deps.
  const activePaintedSf = isWeb && !isSequenceResetting && webDesiredReady ? webSequenceFrames[displayIdx] ?? desired : null;
  const activePaintedKey = activePaintedSf ? `${activePaintedSf.uriKey}:${activePaintedSf.scale}:${activePaintedSf.translateY}:${activePaintedSf.alignX}` : '';
  useEffect(() => {
    if (!isWeb || !activePaintedSf || !activePaintedSf.webSrc) return;
    const curSlots = bdSlotsRef.current;
    const curActive = curSlots[activeBdSlot];
    if (
      curActive?.uriKey === activePaintedSf.uriKey &&
      curActive.scale === activePaintedSf.scale &&
      curActive.translateY === activePaintedSf.translateY &&
      curActive.alignX === activePaintedSf.alignX
    ) {
      return;
    }
    const standby: 0 | 1 = activeBdSlot === 0 ? 1 : 0;
    const sb = curSlots[standby];
    if (sb?.uriKey === activePaintedSf.uriKey && bdReadyRef.current[activePaintedSf.uriKey]) {
      setActiveBdSlot(standby);
      return;
    }
    setBdSlots((prev) => {
      const prevSb = prev[standby];
      if (
        prevSb?.uriKey === activePaintedSf.uriKey &&
        prevSb.scale === activePaintedSf.scale &&
        prevSb.translateY === activePaintedSf.translateY &&
        prevSb.alignX === activePaintedSf.alignX
      ) {
        return prev;
      }
      const next: [SlotFrame | null, SlotFrame | null] = [prev[0], prev[1]];
      next[standby] = activePaintedSf;
      return next;
    });
  }, [isWeb, activePaintedKey, activePaintedSf, activeBdSlot]);

  // Sync any browser-cached <img> DOM nodes whose load completed prior to React attaching `onLoad`.
  useEffect(() => {
    if (!isWeb) return;
    const nodes = webRootRef.current?.querySelectorAll?.('img[data-frame-idx]');
    if (!nodes) return;
    for (const raw of nodes) {
      const el = raw as { getAttribute?: (k: string) => string | null; complete?: boolean; naturalWidth?: number; decode?: () => Promise<void> };
      const idxAttr = el.getAttribute?.('data-frame-idx');
      if (idxAttr === null || idxAttr === undefined) continue;
      const idx = Number(idxAttr);
      const sf = webSequenceFrames[idx];
      if (sf && el.complete && (el.naturalWidth ?? 0) > 0) {
        confirmWebImg(webSeqKey, idx, sf, el);
      }
    }
  }, [isWeb, webSeqKey, webSequenceFrames, confirmWebImg]);

  // Native dual-buffer handoff (Web mounts the persistent `<img>` strip directly and avoids RNW `ImageLoader` swaps).
  useEffect(() => {
    if (isWeb) return;
    const curActive = slotFrames[activeSlot];
    if (
      curActive.uriKey === desired.uriKey &&
      curActive.scale === desired.scale &&
      curActive.translateY === desired.translateY &&
      curActive.alignX === desired.alignX
    ) {
      return;
    }

    const standby: 0 | 1 = activeSlot === 0 ? 1 : 0;
    if (slotFrames[standby].uriKey === desired.uriKey && standbyLoadedRef.current[desired.uriKey]) {
      setActiveSlot(standby);
      return;
    }
    setSlotFrames((prev) => {
      if (prev[standby].uriKey === desired.uriKey) return prev;
      const next: [SlotFrame, SlotFrame] = [prev[0], prev[1]];
      next[standby] = desired;
      return next;
    });

    if (desired.webSrc) {
      void decodeUri(desired.webSrc);
    }
  }, [isWeb, desired, activeSlot, slotFrames]);

  // Prioritize active sequence decode, then warm remaining sequences once globally per resolution.
  useEffect(() => {
    let cancelled = false;
    const warm = async () => {
      const activeUris = sources.map((src) => resolveUri(src)).filter((u): u is string => Boolean(u));
      await decodeUriBatch(activeUris, 4, () => cancelled);
      if (cancelled || warmedResolutions.has(resolution)) return;

      const order: AnimationName[] = [
        'Idle_and_Blinking',
        'Thinking',
        'Jump_and_Landing',
        'Walking',
        'Pointing_Left',
        'Pointing_Right',
        'Corner_Peeking',
        'Corner_Hiding',
        'Celebration',
        ...ALL_SEQUENCES,
      ];
      const seen = new Set<AnimationName>([effectiveName]);
      const restUris: string[] = [];
      for (const seq of order) {
        if (seen.has(seq)) continue;
        seen.add(seq);
        for (const src of frames[seq][resolution]) {
          const uri = resolveUri(src);
          if (uri) restUris.push(uri);
        }
      }
      await decodeUriBatch(restUris, 3, () => cancelled);
      if (!cancelled) {
        warmedResolutions.add(resolution);
      }
    };
    void warm();
    return () => {
      cancelled = true;
    };
  }, [effectiveName, resolution, sources]);

  const computeDuration = useCallback(
    (frameIdx: number): number => {
      const baseMs = definition.frames[frameIdx]?.durationMs ?? 100;
      const safeSpeed = Number.isFinite(speed) && speed > 0 ? Math.max(0.25, Math.min(3, speed)) : 1;

      if (name === 'Greetings' && frameIdx === 0) {
        // Admin-configurable anticipation hold on relaxed wave pose without blocking app UI.
        return Math.max(120, baseMs / safeSpeed + Math.max(0, Math.min(3000, greetingDelayMs)));
      }
      if (name === 'Idle_and_Blinking' && baseMs >= 1000) {
        // Organic blink spacing across full 6-frame Idle cycles.
        const factor = doubleBlinkStepRef.current === 1 ? 0.14 : rngRef.current.range(0.76, 1.28);
        return Math.max(180, (baseMs * factor) / safeSpeed);
      }
      return Math.max(16, baseMs / safeSpeed);
    },
    [definition.frames, name, speed, greetingDelayMs],
  );

  const nextIndex = useCallback(
    (current: number): number | null => {
      const holdFrames = definition.thinkingHoldFrames;
      if (
        name === 'Thinking' &&
        thinking &&
        holdFrames &&
        holdFrames.length > 0 &&
        current >= holdFrames[0] &&
        current <= holdFrames[holdFrames.length - 1]
      ) {
        return current === holdFrames[holdFrames.length - 1] ? holdFrames[0] : current + 1;
      }

      if (name === 'Idle_and_Blinking') {
        // Trigger occasional organic double-blink after finishing frame 4 -> 5.
        if (current === 4 && doubleBlinkStepRef.current === 0 && rngRef.current.chance(0.26)) {
          doubleBlinkStepRef.current = 1;
          return 5;
        }
        if (current === 5 && doubleBlinkStepRef.current === 1) {
          doubleBlinkStepRef.current = 2;
          return 1;
        }
        if (current === 5 && doubleBlinkStepRef.current === 2) {
          doubleBlinkStepRef.current = 0;
        }
      }

      if (current + 1 < sources.length) return current + 1;
      if (definition.loop) return 0;
      return null;
    },
    [name, thinking, definition.thinkingHoldFrames, definition.loop, sources.length],
  );

  // Notify frame change for debugging/analytics
  useEffect(() => {
    if (!holdLastFrame && !failed && onFrameChangeRef.current) {
      onFrameChangeRef.current(displayIdx);
    }
  }, [displayIdx, holdLastFrame, failed]);

  const emitCompleteOnce = useCallback(() => {
    if (!completedRef.current) {
      completedRef.current = true;
      onCompleteRef.current?.();
    }
  }, []);

  useEffect(() => {
    if (!holdAtEnd && holdingEndRef.current && !holdLastFrame && !failed) {
      holdingEndRef.current = false;
      emitCompleteOnce();
    }
  }, [holdAtEnd, holdLastFrame, failed, emitCompleteOnce]);

  const displayedFrameReady = isWeb
    ? webDesiredReady || !desired.webSrc
    : slotFrames[activeSlot].uriKey === desired.uriKey && Boolean(standbyLoadedRef.current[desired.uriKey]);

  // Frame time begins after decoding, so a slow load cannot skip the sequence.
  // Also guarantees non-looping state transitions never deadlock when `paused` or `reducedMotion` is true.
  useEffect(() => {
    if (holdLastFrame || failed || completedRef.current || holdingEndRef.current) {
      return;
    }

    if (isReducedMotion || paused) {
      if (originalDefinition.loop) return;
      if (name === 'Thinking' && thinking) return;
      if (holdAtEnd) {
        holdingEndRef.current = true;
        return;
      }
      const safeSpeed = Number.isFinite(speed) && speed > 0 ? Math.max(0.25, Math.min(3, speed)) : 1;
      const settleMs = isReducedMotion
        ? Math.max(120, Math.min(300, Math.round(200 / safeSpeed)))
        : Math.max(160, Math.min(480, Math.round(320 / safeSpeed)));
      const timer = setTimeout(() => {
        emitCompleteOnce();
      }, settleMs);
      return () => clearTimeout(timer);
    }

    if (!displayedFrameReady) return;

    ++genRef.current;
    const saved = remainingRef.current;
    const waitMs = saved && saved.index === index ? saved.ms : computeDuration(index);
    remainingRef.current = null;
    frameArmedAtRef.current = Date.now();
    let activeTimer = true;

    const timer = setTimeout(() => {
      if (!activeTimer) return;
      const next = nextIndex(index);
      if (next === null) {
        if (holdAtEnd) {
          holdingEndRef.current = true;
          return;
        }
        emitCompleteOnce();
      } else {
        setIndex(next);
      }
    }, waitMs);

    return () => {
      activeTimer = false;
      clearTimeout(timer);
      if (frameArmedAtRef.current > 0) {
        const elapsed = Date.now() - frameArmedAtRef.current;
        const leftover = waitMs - elapsed;
        if (leftover > 16) remainingRef.current = { index, ms: leftover };
      }
    };
  }, [
    displayedFrameReady,
    index,
    name,
    token,
    paused,
    isReducedMotion,
    originalDefinition.loop,
    thinking,
    speed,
    holdLastFrame,
    holdAtEnd,
    failed,
    computeDuration,
    nextIndex,
    emitCompleteOnce,
  ]);

  if (isWeb) {
    const activeBackdrop = bdSlots[activeBdSlot];
    const backdropReady = Boolean(activeBackdrop && activeBackdrop.webSrc && bdReadyRef.current[activeBackdrop.uriKey]);
    const showBackdrop = Boolean(backdropReady && !webDesiredReady);
    const activeVisibleIdx = webDesiredReady ? displayIdx : -1;
    const mirrorCss = flipX ? 'scaleX(-1) ' : '';

    return (
      <Animated.View pointerEvents="none" style={{ width: size, height: size, transform: [{ translateY: breathe }] }}>
        {createElement(
          'div' as never,
          {
            ref: webRootRef,
            'aria-hidden': 'true',
            style: { position: 'relative', width: size, height: size, pointerEvents: 'none' },
          },
          [0, 1].map((slotIdx) => {
            const bd = bdSlots[slotIdx as 0 | 1];
            if (!bd || !bd.webSrc) return null;
            const isBdVisible = showBackdrop && activeBdSlot === slotIdx;
            return createElement('img' as never, {
              key: `backdrop-${slotIdx}`,
              'data-bd-slot': String(slotIdx),
              src: bd.webSrc,
              alt: '',
              draggable: false,
              decoding: 'async',
              onLoad: (e: { currentTarget?: { complete?: boolean; naturalWidth?: number; decode?: () => Promise<void> } }) => {
                confirmBackdropImg(slotIdx as 0 | 1, bd.uriKey, e?.currentTarget ?? null);
              },
              style: {
                position: 'absolute',
                left: 0,
                top: 0,
                width: size,
                height: size,
                objectFit: 'contain',
                pointerEvents: 'none',
                userSelect: 'none',
                opacity: isBdVisible ? 1 : 0,
                zIndex: isBdVisible ? 1 : 0,
                transform: `${mirrorCss}translate(${bd.alignX}px, ${bd.translateY}px) scale(${bd.scale})`,
              },
            });
          }),
          failed && desired.webSrc
            ? createElement('img' as never, {
                key: 'fallback',
                src: desired.webSrc,
                alt: '',
                draggable: false,
                style: {
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: size,
                  height: size,
                  objectFit: 'contain',
                  pointerEvents: 'none',
                  userSelect: 'none',
                  opacity: 1,
                  zIndex: 2,
                },
              })
            : webSequenceFrames.map((sf, i) => {
                if (!sf.webSrc) return null;
                // Strictly hold opacity 0 until this frame has decoded with naturalWidth > 0; activeBackdrop fills the gap synchronously.
                const isVisible = activeVisibleIdx >= 0 && i === activeVisibleIdx;
                return createElement('img' as never, {
                  key: `${effectiveName}:${resolution}:${i}`,
                  'data-frame-idx': String(i),
                  src: sf.webSrc,
                  alt: '',
                  draggable: false,
                  decoding: 'async',
                  loading: 'eager',
                  onLoad: (e: { currentTarget?: { complete?: boolean; naturalWidth?: number; decode?: () => Promise<void> } }) => {
                    confirmWebImg(webSeqKey, i, sf, e?.currentTarget ?? null);
                  },
                  onError: () => {
                    delete standbyLoadedRef.current[sf.uriKey];
                    decodedUriCache.delete(sf.uriKey);
                    if (i === displayIdx && !failed && !backdropReady) {
                      setFailed(true);
                      onFailureRef.current?.();
                      emitCompleteOnce();
                    }
                  },
                  style: {
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: size,
                    height: size,
                    objectFit: 'contain',
                    pointerEvents: 'none',
                    userSelect: 'none',
                    opacity: isVisible ? 1 : 0,
                    zIndex: isVisible ? 2 : 0,
                    transform: `${mirrorCss}translate(${sf.alignX}px, ${sf.translateY}px) scale(${sf.scale})`,
                  },
                });
              }),
        )}
      </Animated.View>
    );
  }

  return (
    <Animated.View pointerEvents="none" style={{ width: size, height: size, transform: [{ translateY: breathe }, ...(flipX ? [{ scaleX: -1 }] : [])] }}>
      {[0, 1].map((slot) => {
        const sf = slotFrames[slot as 0 | 1];
        const isActive = activeSlot === slot;
        return (
          <Image
            key={slot}
            accessible={false}
            source={sf.source}
            fadeDuration={0}
            resizeMode="contain"
            onLoad={() => {
              notifyNativeLoad((version) => version + 1);
              standbyLoadedRef.current[sf.uriKey] = true;
              decodedUriCache.add(sf.uriKey);
              if (!isActive && sf.uriKey === desired.uriKey) {
                setActiveSlot(slot as 0 | 1);
              }
            }}
            onError={() => {
              if (!failed && sf.uriKey === desired.uriKey) {
                setFailed(true);
                onFailureRef.current?.();
                emitCompleteOnce();
              }
            }}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: size,
              height: size,
              opacity: isActive ? 1 : 0,
              zIndex: isActive ? 2 : 1,
              transform: [{ translateX: sf.alignX }, { translateY: sf.translateY }, { scale: sf.scale }],
            }}
          />
        );
      })}
    </Animated.View>
  );
});
