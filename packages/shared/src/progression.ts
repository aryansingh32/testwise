import { levelForXp } from './paid-duels';

export interface LevelTitleMilestone {
  minLevel: number;
  titleEn: string;
  titleHi: string;
  color: string;
}

export interface CompetitiveTierRule {
  name: string;
  nameHi: string;
  minRating: number;
  color: string;
}

export interface LevelProgressDto {
  level: number;
  xp: number;
  xpIntoLevel: number;
  xpForNext: number;
  xpRemaining: number;
  progressPct: number;
  titleEn: string;
  titleHi: string;
  badgeColor: string;
  nextTitleEn: string | null;
  nextTitleHi: string | null;
}

export interface ResolvedTierProgress {
  majorName: string;
  majorNameHi: string;
  displayLabel: string;
  displayLabelHi: string;
  division: string | null;
  divisionIndex: number;
  divisionCount: number;
  tierIndex: number;
  color: string;
  rating: number;
  divisionMinRating: number;
  divisionNextRating: number | null;
  pointsIntoDivision: number;
  pointsToNext: number | null;
  progressPct: number;
  nextLabel: string | null;
  nextLabelHi: string | null;
  isTopCrown: boolean;
}

export const DEFAULT_LEVEL_TITLES: LevelTitleMilestone[] = [
  { minLevel: 1, titleEn: 'Recruit', titleHi: 'नौसिखिया', color: '#64748B' },
  { minLevel: 3, titleEn: 'Learner', titleHi: 'अध्येता', color: '#0EA5E9' },
  { minLevel: 6, titleEn: 'Scholar', titleHi: 'विद्वान', color: '#10B981' },
  { minLevel: 10, titleEn: 'Contender', titleHi: 'दावेदार', color: '#F59E0B' },
  { minLevel: 15, titleEn: 'Tactician', titleHi: 'रणनीतिकार', color: '#F97316' },
  { minLevel: 20, titleEn: 'Strategist', titleHi: 'मास्टरमाइंड', color: '#8B5CF6' },
  { minLevel: 30, titleEn: 'Veteran', titleHi: 'अनुभवी', color: '#EC4899' },
  { minLevel: 40, titleEn: 'Maestro', titleHi: 'उस्ताद', color: '#E11D48' },
  { minLevel: 50, titleEn: 'Legend', titleHi: 'दिग्गज', color: '#B45309' },
];

export const DEFAULT_COMPETITIVE_TIERS: CompetitiveTierRule[] = [
  { name: 'Bronze', nameHi: 'ब्रॉन्ज़', minRating: 0, color: '#B45309' },
  { name: 'Silver', nameHi: 'सिल्वर', minRating: 1250, color: '#94A3B8' },
  { name: 'Gold', nameHi: 'गोल्ड', minRating: 1400, color: '#F59E0B' },
  { name: 'Platinum', nameHi: 'प्लैटिनम', minRating: 1600, color: '#0EA5E9' },
  { name: 'Diamond', nameHi: 'डायमंड', minRating: 1800, color: '#8B5CF6' },
  { name: 'Heroic', nameHi: 'हीरोइक', minRating: 2050, color: '#DC2626' },
  { name: 'Grandmaster', nameHi: 'ग्रैंडमास्टर', minRating: 2350, color: '#F5B841' },
];

const ROMAN_DIVISIONS = ['I', 'II', 'III', 'IV'] as const;

/** Always sort tiers ascending so UI & API share identical boundary resolution. */
export function sortCompetitiveTiers(tiers: readonly CompetitiveTierRule[] | null | undefined): CompetitiveTierRule[] {
  const source = tiers && tiers.length > 0 ? tiers : DEFAULT_COMPETITIVE_TIERS;
  return [...source].sort((a, b) => a.minRating - b.minRating);
}

/** Unified Career Level calculator using triangular progression + Admin milestone titles. */
export function computeLevelProgress(
  xp: number,
  xpPerLevel = 100,
  titles: readonly LevelTitleMilestone[] = DEFAULT_LEVEL_TITLES,
): LevelProgressDto {
  const safeXp = Math.max(0, Math.floor(Number.isFinite(xp) ? xp : 0));
  const safeBase = Math.max(10, Math.floor(Number.isFinite(xpPerLevel) ? xpPerLevel : 100));
  const base = levelForXp(safeXp, safeBase);

  const sortedTitles = [...(titles.length > 0 ? titles : DEFAULT_LEVEL_TITLES)].sort(
    (a, b) => a.minLevel - b.minLevel,
  );
  let active = sortedTitles[0];
  let nextMilestone: LevelTitleMilestone | null = null;
  for (let i = 0; i < sortedTitles.length; i++) {
    if (base.level >= sortedTitles[i].minLevel) {
      active = sortedTitles[i];
      nextMilestone = sortedTitles[i + 1] ?? null;
    }
  }

  return {
    level: base.level,
    xp: safeXp,
    xpIntoLevel: base.xpIntoLevel,
    xpForNext: base.xpForNext,
    xpRemaining: Math.max(0, base.xpForNext - base.xpIntoLevel),
    progressPct: base.progressPct,
    titleEn: active.titleEn,
    titleHi: active.titleHi || active.titleEn,
    badgeColor: active.color,
    nextTitleEn: nextMilestone?.titleEn ?? null,
    nextTitleHi: nextMilestone ? nextMilestone.titleHi || nextMilestone.titleEn : null,
  };
}

/**
 * Resolves Competitive Rank Tier + PUBG/Free-Fire-style sub-division (`Bronze III -> II -> I`, `Heroic`, `Grandmaster`).
 * Preserves Admin-configured tier names/thresholds while cleanly adding sub-divisions and top-rank crown status.
 */
export function resolveCompetitiveTier(
  rating: number,
  tiersInput?: readonly CompetitiveTierRule[] | null,
  opts?: {
    divisionsEnabled?: boolean;
    divisionsPerTier?: number;
    rank?: number | null;
    grandmasterTopN?: number;
    heroicMinRating?: number;
  },
): ResolvedTierProgress {
  const safeRating = Math.max(100, Math.round(Number.isFinite(rating) ? rating : 1200));
  const sorted = sortCompetitiveTiers(tiersInput);
  const divisionsEnabled = opts?.divisionsEnabled !== false;
  const maxDivisions = Math.min(4, Math.max(1, Math.round(opts?.divisionsPerTier ?? 3)));
  const grandmasterTopN = Math.max(1, Math.round(opts?.grandmasterTopN ?? 50));
  const heroicMinRating = opts?.heroicMinRating ?? sorted[sorted.length - 1]?.minRating ?? 1800;

  let tierIdx = 0;
  for (let i = 0; i < sorted.length; i++) {
    if (safeRating >= sorted[i].minRating) tierIdx = i;
  }

  const tier = sorted[tierIdx];
  const nextTier = sorted[tierIdx + 1] ?? null;

  // Dynamic top-N Grandmaster crown when eligible (top ladder contenders at peak tier)
  const qualifiesGrandmasterCrown =
    opts?.rank != null &&
    opts.rank > 0 &&
    opts.rank <= grandmasterTopN &&
    safeRating >= heroicMinRating &&
    tierIdx === sorted.length - 1 &&
    tier.name.toLowerCase() !== 'grandmaster';

  if (qualifiesGrandmasterCrown) {
    return {
      majorName: 'Grandmaster',
      majorNameHi: 'ग्रैंडमास्टर',
      displayLabel: 'Grandmaster',
      displayLabelHi: 'ग्रैंडमास्टर',
      division: null,
      divisionIndex: 0,
      divisionCount: 1,
      tierIndex: sorted.length,
      color: '#F5B841',
      rating: safeRating,
      divisionMinRating: tier.minRating,
      divisionNextRating: null,
      pointsIntoDivision: safeRating - tier.minRating,
      pointsToNext: null,
      progressPct: 100,
      nextLabel: null,
      nextLabelHi: null,
      isTopCrown: true,
    };
  }

  // Meaningful sub-division band floor (e.g. Bronze starts climbing from 1000 so divisions aren't spread across 0..1250 unnecessarily)
  const effectiveFloor =
    tierIdx === 0 && nextTier && nextTier.minRating >= 1100
      ? Math.max(tier.minRating, nextTier.minRating - 300)
      : tier.minRating;
  const span = nextTier ? nextTier.minRating - effectiveFloor : 0;
  const canSplit = divisionsEnabled && nextTier && span >= 90 && maxDivisions > 1;
  const divisionCount = canSplit ? (span >= 240 ? maxDivisions : Math.min(maxDivisions, 3)) : 1;

  if (!canSplit || !nextTier) {
    const progressPct = nextTier
      ? Math.min(99, Math.max(0, Math.round(((safeRating - tier.minRating) / Math.max(1, nextTier.minRating - tier.minRating)) * 100)))
      : 100;
    return {
      majorName: tier.name,
      majorNameHi: tier.nameHi || tier.name,
      displayLabel: tier.name,
      displayLabelHi: tier.nameHi || tier.name,
      division: null,
      divisionIndex: 0,
      divisionCount: 1,
      tierIndex: tierIdx,
      color: tier.color,
      rating: safeRating,
      divisionMinRating: tier.minRating,
      divisionNextRating: nextTier ? nextTier.minRating : null,
      pointsIntoDivision: Math.max(0, safeRating - tier.minRating),
      pointsToNext: nextTier ? Math.max(0, nextTier.minRating - safeRating) : null,
      progressPct,
      nextLabel: nextTier ? (divisionCount > 1 ? `${nextTier.name} ${ROMAN_DIVISIONS[maxDivisions - 1] ?? 'III'}` : nextTier.name) : null,
      nextLabelHi: nextTier ? nextTier.nameHi || nextTier.name : null,
      isTopCrown: !nextTier,
    };
  }

  const clampedInBand = Math.max(0, Math.min(span - 1, safeRating - effectiveFloor));
  const stepSize = span / divisionCount;
  const divIdx = Math.min(divisionCount - 1, Math.floor(clampedInBand / stepSize));
  // Display Free Fire / PUBG descending numeral (`III -> II -> I`) as player approaches promotion
  const divNumeral = ROMAN_DIVISIONS[divisionCount - 1 - divIdx] ?? 'I';
  const divFloor = Math.round(effectiveFloor + divIdx * stepSize);
  const divCeil = divIdx === divisionCount - 1 ? nextTier.minRating : Math.round(effectiveFloor + (divIdx + 1) * stepSize);
  const divSpan = Math.max(1, divCeil - divFloor);
  const pct = Math.min(99, Math.max(0, Math.round(((safeRating - divFloor) / divSpan) * 100)));

  const nextDivNumeral =
    divIdx + 1 < divisionCount ? ROMAN_DIVISIONS[divisionCount - 1 - (divIdx + 1)] : null;
  const nextLabel = nextDivNumeral
    ? `${tier.name} ${nextDivNumeral}`
    : nextTier
      ? `${nextTier.name}${nextTier.minRating < 1900 ? ` ${ROMAN_DIVISIONS[maxDivisions - 1] ?? 'III'}` : ''}`
      : null;

  return {
    majorName: tier.name,
    majorNameHi: tier.nameHi || tier.name,
    displayLabel: `${tier.name} ${divNumeral}`,
    displayLabelHi: `${tier.nameHi || tier.name} ${divNumeral}`,
    division: divNumeral,
    divisionIndex: divIdx,
    divisionCount,
    tierIndex: tierIdx,
    color: tier.color,
    rating: safeRating,
    divisionMinRating: divFloor,
    divisionNextRating: divCeil,
    pointsIntoDivision: Math.max(0, safeRating - divFloor),
    pointsToNext: Math.max(0, divCeil - safeRating),
    progressPct: pct,
    nextLabel,
    nextLabelHi: nextDivNumeral ? `${tier.nameHi || tier.name} ${nextDivNumeral}` : nextTier?.nameHi || nextTier?.name || null,
    isTopCrown: false,
  };
}
