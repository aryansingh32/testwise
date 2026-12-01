/**
 * Seeded / injectable PRNG (Mulberry32) so autonomous companion variation
 * feels organic in production while remaining reproducible in tests.
 */
export interface PetRng {
  next(): number;
  range(min: number, max: number): number;
  chance(probability: number): boolean;
  pick<T>(items: readonly T[]): T;
}

export function createPetRng(seed?: number): PetRng {
  const globalSeed =
    typeof globalThis !== 'undefined' && typeof (globalThis as { __PET_SEED__?: unknown }).__PET_SEED__ === 'number'
      ? ((globalThis as { __PET_SEED__?: number }).__PET_SEED__ as number)
      : undefined;
  let state = (seed ?? globalSeed ?? ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0)) >>> 0;

  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    next,
    range: (min, max) => min + next() * (max - min),
    chance: (probability) => next() < probability,
    pick: <T>(items: readonly T[]) => items[Math.min(items.length - 1, Math.floor(next() * items.length))],
  };
}

