import {
  computeLevelProgress,
  DEFAULT_COMPETITIVE_TIERS,
  DEFAULT_LEVEL_TITLES,
  resolveCompetitiveTier,
  type LevelProgressDto,
  type PublicAppConfig,
  type ResolvedTierProgress,
} from '@testwise/shared';
import { palette } from '../theme/tokens';

/** Resolves unified Career Level & title from XP + live admin config. */
export function resolveUserLevel(xp: number, config: PublicAppConfig | null | undefined): LevelProgressDto {
  const xpPerLevel = config?.['gamification.coins']?.xpPerLevel ?? 100;
  const titles = config?.['gamification.progression']?.levelTitles ?? DEFAULT_LEVEL_TITLES;
  return computeLevelProgress(xp, xpPerLevel, titles);
}

/** Resolves Competitive Tier + sub-division (e.g. Bronze III, Silver I, Heroic, Grandmaster) from RP + live admin config. */
export function resolveUserTier(
  rating: number | null | undefined,
  config: PublicAppConfig | null | undefined,
  rank?: number | null,
): ResolvedTierProgress {
  const duelSettings = config?.['duels.settings'];
  const progCfg = config?.['gamification.progression'];
  const safeRating =
    typeof rating === 'number' && Number.isFinite(rating)
      ? rating
      : duelSettings?.startingRating ?? 1200;
  const tiers = duelSettings?.tiers ?? DEFAULT_COMPETITIVE_TIERS;

  return resolveCompetitiveTier(safeRating, tiers, {
    divisionsEnabled: progCfg?.divisionsEnabled ?? true,
    divisionsPerTier: progCfg?.divisionsPerTier ?? 3,
    rank: rank ?? null,
    grandmasterTopN: progCfg?.grandmasterTopN ?? 50,
    heroicMinRating: progCfg?.heroicMinRating,
  });
}

/** Ensures Bronze/amber tier colors meet WCAG AA contrast on both dark obsidian and daylight cards. */
export function resolveTierInk(rawColor: string | null | undefined, onDarkSurface: boolean): string {
  const hex = (rawColor || palette.amber).trim();
  const low = hex.toLowerCase();
  if (onDarkSurface) {
    if (low === '#b45309' || low === '#7c2d12') return '#FDBA74';
    if (low === '#64748b' || low === '#94a3b8') return '#CBD5E1';
    if (low === '#dc2626') return '#FCA5A5';
    return hex;
  }
  if (low === '#94a3b8') return '#475569';
  if (low === '#f5b841' || low === '#f59e0b' || low === '#22d3ee') return '#92400E';
  return hex;
}
