/** Shared helpers for the practice-content generators. Everything is deterministic so the seed is idempotent. */

export type Diff = 'EASY' | 'MEDIUM' | 'HARD';
export type Topic = readonly [slug: string, nameEn: string, nameHi: string];

/** A question before it is written to the database. `opts[0]` is always the correct option; the seeder shuffles. */
export interface Body {
  en: string;
  hi?: string;
  opts?: string[];
  num?: number;
  tol?: number;
  sol?: string;
  solHi?: string;
  diff?: Diff;
  multi?: boolean;
  /** SVG figure rendered to PNG at seed time and stored as the question image. */
  fig?: string;
}

export interface GenQ extends Body {
  key: string;
  exam: string;
  subject: string;
  topic: Topic;
  diff: Diff;
  classLevel?: number;
  tags: string[];
}

export type Rng = ReturnType<typeof makeRng>;

export function makeRng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T,>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)],
    shuffle: <T,>(xs: readonly T[]): T[] => {
      const out = [...xs];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}

export const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(+n.toFixed(2)));
export const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
export const lcm = (a: number, b: number) => (a / gcd(a, b)) * b;
export const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
export const clean = (n: number) => near(n * 100, Math.round(n * 100));

/** Correct answer first, then three plausible, distinct wrong numbers. */
export function numOpts(c: number, r: Rng, f: (n: number) => string = fmt): string[] {
  const whole = Number.isInteger(c);
  const s = Math.max(1, Math.round(Math.abs(c) * 0.1));
  let cands = [c + s, c - s, c + 2 * s, c - 2 * s, c * 2, c / 2, c + 5 * s, c * 1.1, c * 0.9, c + 1, c - 1, -c].map((x) => +x.toFixed(2));
  if (whole) cands = cands.map(Math.round);
  const uniq = [...new Set(cands.filter((x) => !near(x, c) && (c >= 0 ? x >= 0 : true)))];
  const picked = r.shuffle(uniq).slice(0, 3);
  let k = 3;
  while (picked.length < 3) picked.push(+(c + k++ * s).toFixed(2));
  return [f(c), ...picked.map(f)];
}

export const stringOpts = (correct: string, wrong: string[], r: Rng) => [correct, ...r.shuffle(wrong).slice(0, 3)];

export type Spec = {
  tpl: string;
  exams: readonly string[];
  subject: string;
  topic: Topic;
  n: number;
  /** Return null to reject the sampled parameters (e.g. non-integer answers). */
  fn: (r: Rng, i: number) => Body | null;
  diff?: Diff;
  classLevel?: number;
  tags?: string[];
};

/** Expand template specs into unique questions. */
export function expand(specs: Spec[]): GenQ[] {
  const out: GenQ[] = [];
  for (const s of specs) {
    const r = makeRng(`${s.subject}:${s.tpl}`);
    const seen = new Set<string>();
    let made = 0;
    for (let tries = 0; made < s.n && tries < s.n * 60; tries++) {
      const b = s.fn(r, made);
      if (!b || seen.has(b.en + (b.fig ?? ''))) continue;
      if (b.opts) {
        const u = new Set(b.opts);
        if (u.size !== b.opts.length) continue;
      }
      seen.add(b.en + (b.fig ?? ''));
      out.push({
        ...b,
        key: `${s.subject.slice(0, 4).toUpperCase()}-${s.tpl}-${String(made + 1).padStart(3, '0')}`,
        exam: s.exams[made % s.exams.length],
        subject: s.subject,
        topic: s.topic,
        diff: b.diff ?? s.diff ?? 'MEDIUM',
        classLevel: s.classLevel,
        tags: s.tags ?? [],
      });
      made++;
    }
    if (made < s.n) console.warn(`  ! ${s.subject}:${s.tpl} produced ${made}/${s.n}`);
  }
  return out;
}

/** Hand-written multiple-choice item: [question, correct, wrong1, wrong2, wrong3, optional explanation]. */
export type Fact = readonly [q: string, correct: string, w1: string, w2: string, w3: string, note?: string];

export function fromFacts(opts: {
  tpl: string;
  exams: readonly string[];
  subject: string;
  topic: Topic;
  facts: readonly Fact[];
  diff?: Diff;
  classLevel?: number;
  tags?: string[];
}): GenQ[] {
  return opts.facts.map(([q, c, a, b, d, note], i) => ({
    en: q,
    opts: [c, a, b, d],
    sol: note,
    key: `${opts.subject.slice(0, 4).toUpperCase()}-${opts.tpl}-${String(i + 1).padStart(3, '0')}`,
    exam: opts.exams[i % opts.exams.length],
    subject: opts.subject,
    topic: opts.topic,
    diff: opts.diff ?? 'MEDIUM',
    classLevel: opts.classLevel,
    tags: opts.tags ?? [],
  }));
}
