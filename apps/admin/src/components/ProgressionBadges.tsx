import { useQuery } from '@tanstack/react-query';
import {
  CONFIG_REGISTRY,
  computeLevelProgress,
  resolveCompetitiveTier,
  type CompetitiveTierRule,
  type ConfigValue,
  type LevelProgressDto,
  type LevelTitleMilestone,
  type ResolvedTierProgress,
} from '@testwise/shared';
import { Crown, Shield, Sparkles } from 'lucide-react';
import { api, can } from '../lib/api';
import { cx } from './ui';

export type ProgressionCfg = ConfigValue<'gamification.progression'>;
export type DuelSettingsCfg = ConfigValue<'duels.settings'>;

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

/** Return a validated #RRGGBB hex string or the safe fallback so untrusted strings never style DOM nodes. */
export function safeHexColor(raw: string | null | undefined, fallback = '#64748B'): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return HEX_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

export function isValidHexColor(raw: string | null | undefined): boolean {
  return typeof raw === 'string' && HEX_COLOR_RE.test(raw.trim());
}

interface ConfigRowLike {
  key: string;
  value?: Record<string, unknown>;
}

/**
 * Shared read-only progression & tier configuration hook.
 * Reads `/v1/admin/config` when permitted and safely falls back to `CONFIG_REGISTRY` defaults.
 */
export function useProgressionConfig() {
  const configQ = useQuery({
    queryKey: ['config'],
    queryFn: () => api<ConfigRowLike[]>('/v1/admin/config'),
    enabled: can('config.read'),
    staleTime: 60_000,
  });

  const progDefault: ProgressionCfg = CONFIG_REGISTRY['gamification.progression']?.default ?? {
    divisionsEnabled: true,
    divisionsPerTier: 3,
    demotionProtectionMatches: 2,
    heroicMinRating: 2200,
    grandmasterTopN: 50,
    tournamentRpEnabled: true,
    tournamentRpParticipation: 15,
    tournamentRpTop10Bonus: 40,
    dailyGoalSources: { tests: true, practice: true, duels: true },
    levelTitles: [{ minLevel: 1, titleEn: 'Aspirant', titleHi: 'अभ्यर्थी', color: '#64748B' }],
  };
  const duelDefault = CONFIG_REGISTRY['duels.settings']?.default;
  const coinDefault = CONFIG_REGISTRY['gamification.coins']?.default;

  const progRaw = configQ.data?.find((r) => r.key === 'gamification.progression')?.value as Partial<ProgressionCfg> | undefined;
  const duelRaw = configQ.data?.find((r) => r.key === 'duels.settings')?.value as Partial<DuelSettingsCfg> | undefined;
  const coinRaw = configQ.data?.find((r) => r.key === 'gamification.coins')?.value as { xpPerLevel?: number } | undefined;

  const progression: ProgressionCfg = {
    divisionsEnabled: progRaw?.divisionsEnabled ?? progDefault.divisionsEnabled,
    divisionsPerTier: Number.isFinite(Number(progRaw?.divisionsPerTier)) ? Number(progRaw?.divisionsPerTier) : progDefault.divisionsPerTier,
    demotionProtectionMatches: Number.isFinite(Number(progRaw?.demotionProtectionMatches))
      ? Number(progRaw?.demotionProtectionMatches)
      : progDefault.demotionProtectionMatches,
    heroicMinRating: Number.isFinite(Number(progRaw?.heroicMinRating)) ? Number(progRaw?.heroicMinRating) : progDefault.heroicMinRating,
    grandmasterTopN: Number.isFinite(Number(progRaw?.grandmasterTopN)) ? Number(progRaw?.grandmasterTopN) : progDefault.grandmasterTopN,
    tournamentRpEnabled: progRaw?.tournamentRpEnabled ?? progDefault.tournamentRpEnabled,
    tournamentRpParticipation: Number.isFinite(Number(progRaw?.tournamentRpParticipation))
      ? Number(progRaw?.tournamentRpParticipation)
      : progDefault.tournamentRpParticipation,
    tournamentRpTop10Bonus: Number.isFinite(Number(progRaw?.tournamentRpTop10Bonus))
      ? Number(progRaw?.tournamentRpTop10Bonus)
      : progDefault.tournamentRpTop10Bonus,
    dailyGoalSources: {
      tests: progRaw?.dailyGoalSources?.tests ?? progDefault.dailyGoalSources.tests,
      practice: progRaw?.dailyGoalSources?.practice ?? progDefault.dailyGoalSources.practice,
      duels: progRaw?.dailyGoalSources?.duels ?? progDefault.dailyGoalSources.duels,
    },
    levelTitles:
      Array.isArray(progRaw?.levelTitles) && progRaw.levelTitles.length > 0
        ? (progRaw.levelTitles as LevelTitleMilestone[])
        : progDefault.levelTitles,
  };

  const tiers: readonly CompetitiveTierRule[] =
    Array.isArray(duelRaw?.tiers) && duelRaw.tiers.length > 0
      ? (duelRaw.tiers as CompetitiveTierRule[])
      : duelDefault.tiers;

  const startingRating =
    Number.isFinite(Number(duelRaw?.startingRating)) ? Number(duelRaw?.startingRating) : duelDefault.startingRating;

  const xpPerLevel =
    Number.isFinite(Number(coinRaw?.xpPerLevel)) && Number(coinRaw?.xpPerLevel) >= 10
      ? Number(coinRaw?.xpPerLevel)
      : coinDefault.xpPerLevel;

  return {
    progression,
    tiers,
    startingRating,
    xpPerLevel,
    tierOpts: {
      divisionsEnabled: progression.divisionsEnabled,
      divisionsPerTier: progression.divisionsPerTier,
      heroicMinRating: progression.heroicMinRating,
      grandmasterTopN: progression.grandmasterTopN,
    },
    resolveLevel: (xp: number) => computeLevelProgress(xp, xpPerLevel, progression.levelTitles),
    resolveTier: (rating: number, rank?: number | null) =>
      resolveCompetitiveTier(rating, tiers, {
        divisionsEnabled: progression.divisionsEnabled,
        divisionsPerTier: progression.divisionsPerTier,
        heroicMinRating: progression.heroicMinRating,
        grandmasterTopN: progression.grandmasterTopN,
        rank,
      }),
  };
}

/** High-contrast career level + milestone title pill safe across any admin-configured hex color. */
export function CareerLevelBadge({
  progress,
  showHindi = false,
  className,
}: {
  progress: LevelProgressDto;
  showHindi?: boolean;
  className?: string;
}) {
  const accent = safeHexColor(progress.badgeColor);
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-900 tabular-nums dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100',
        className,
      )}
      style={{ borderColor: accent }}
      title={`Level ${progress.level} · ${progress.titleEn} (${progress.xpIntoLevel}/${progress.xpForNext} XP)`}
    >
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: accent }} aria-hidden="true" />
      <Sparkles size={12} className="shrink-0 text-slate-500 dark:text-slate-300" aria-hidden="true" />
      <span>Lv {progress.level}</span>
      <span className="text-slate-400" aria-hidden="true">·</span>
      <span>{progress.titleEn}</span>
      {showHindi && progress.titleHi && progress.titleHi !== progress.titleEn && (
        <span className="hindi text-[11px] font-medium text-slate-600 dark:text-slate-300">
          ({progress.titleHi})
        </span>
      )}
    </span>
  );
}

/** High-contrast competitive tier + division + Elo rating badge safe across any hex color. */
export function CompetitiveTierBadge({
  tier,
  showRating = true,
  showHindi = false,
  className,
}: {
  tier: ResolvedTierProgress;
  showRating?: boolean;
  showHindi?: boolean;
  className?: string;
}) {
  const accent = safeHexColor(tier.color);
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-900 tabular-nums dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100',
        className,
      )}
      style={{ borderColor: accent }}
      title={`${tier.displayLabel} · ${tier.rating} Elo`}
    >
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: accent }} aria-hidden="true" />
      {tier.isTopCrown ? (
        <Crown size={12} className="shrink-0 text-amber-600 dark:text-amber-300" aria-hidden="true" />
      ) : (
        <Shield size={12} className="shrink-0 text-slate-500 dark:text-slate-300" aria-hidden="true" />
      )}
      <span>{tier.displayLabel}</span>
      {showHindi && tier.displayLabelHi && tier.displayLabelHi !== tier.displayLabel && (
        <span className="hindi text-[11px] font-medium text-slate-600 dark:text-slate-300">
          ({tier.displayLabelHi})
        </span>
      )}
      {showRating && (
        <>
          <span className="text-slate-400" aria-hidden="true">·</span>
          <span className="font-mono">{tier.rating}</span>
        </>
      )}
    </span>
  );
}
