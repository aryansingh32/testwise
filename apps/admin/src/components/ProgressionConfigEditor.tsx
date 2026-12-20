import {
  CONFIG_REGISTRY,
  DEFAULT_COMPETITIVE_TIERS,
  DEFAULT_LEVEL_TITLES,
  computeLevelProgress,
  resolveCompetitiveTier,
  type LevelTitleMilestone,
} from '@testwise/shared';
import { ArrowUpDown, Plus, RotateCcw, Shield, Sparkles, Target, Trash2, Trophy } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CareerLevelBadge, CompetitiveTierBadge, isValidHexColor, safeHexColor, type ProgressionCfg } from './ProgressionBadges';
import { Badge, Button, DraftNumberInput, Field, Input, Select, Toggle } from './ui';

type FieldMetaMap = Record<string, { label?: string; options?: string[]; hint?: string; percent?: boolean }>;

const DAILY_GOAL_SOURCE_OPTIONS: ReadonlyArray<{
  key: keyof ProgressionCfg['dailyGoalSources'];
  label: string;
  desc: string;
}> = [
  { key: 'tests', label: 'Tests (tests)', desc: 'Mock & scheduled tests' },
  { key: 'practice', label: 'Practice (practice)', desc: 'Topic, chapter & PYQ drills' },
  { key: 'duels', label: 'Duels (duels)', desc: 'Free 1v1 & stake battles' },
];

const DIVISION_PRESETS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 1, label: '1 — Flat tiers (no sub-divisions)' },
  { value: 2, label: '2 — II → I' },
  { value: 3, label: '3 — III → II → I (Free Fire / PUBG)' },
  { value: 4, label: '4 — IV → III → II → I' },
];

function normalizeProgression(raw: Record<string, unknown>, defaultRaw: Record<string, unknown>): ProgressionCfg {
  const regDefault: ProgressionCfg = CONFIG_REGISTRY['gamification.progression']?.default ?? {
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
  const base = { ...regDefault, ...defaultRaw, ...raw } as Partial<ProgressionCfg>;
  const rawSources = (typeof base.dailyGoalSources === 'object' && base.dailyGoalSources !== null ? base.dailyGoalSources : {}) as Partial<
    ProgressionCfg['dailyGoalSources']
  >;
  const rawTitles = Array.isArray(base.levelTitles) && base.levelTitles.length > 0 ? base.levelTitles : regDefault.levelTitles;

  return {
    divisionsEnabled: Boolean(base.divisionsEnabled ?? regDefault.divisionsEnabled),
    divisionsPerTier: Math.min(4, Math.max(1, Math.round(Number(base.divisionsPerTier ?? regDefault.divisionsPerTier)))),
    demotionProtectionMatches: Math.min(
      5,
      Math.max(0, Math.round(Number(base.demotionProtectionMatches ?? regDefault.demotionProtectionMatches))),
    ),
    heroicMinRating: Math.min(4000, Math.max(1500, Math.round(Number(base.heroicMinRating ?? regDefault.heroicMinRating)))),
    grandmasterTopN: Math.min(500, Math.max(5, Math.round(Number(base.grandmasterTopN ?? regDefault.grandmasterTopN)))),
    tournamentRpEnabled: Boolean(base.tournamentRpEnabled ?? regDefault.tournamentRpEnabled),
    tournamentRpParticipation: Math.min(
      100,
      Math.max(0, Math.round(Number(base.tournamentRpParticipation ?? regDefault.tournamentRpParticipation))),
    ),
    tournamentRpTop10Bonus: Math.min(
      300,
      Math.max(0, Math.round(Number(base.tournamentRpTop10Bonus ?? regDefault.tournamentRpTop10Bonus))),
    ),
    dailyGoalSources: {
      tests: rawSources.tests ?? regDefault.dailyGoalSources.tests,
      practice: rawSources.practice ?? regDefault.dailyGoalSources.practice,
      duels: rawSources.duels ?? regDefault.dailyGoalSources.duels,
    },
    levelTitles: rawTitles.map((t) => ({
      minLevel: Math.max(1, Math.round(Number((t as Partial<LevelTitleMilestone>)?.minLevel ?? 1))),
      titleEn: String((t as Partial<LevelTitleMilestone>)?.titleEn ?? ''),
      titleHi: String((t as Partial<LevelTitleMilestone>)?.titleHi ?? ''),
      color: String((t as Partial<LevelTitleMilestone>)?.color ?? '#64748B'),
    })),
  };
}

/** Rich structured editor for `gamification.progression` in Settings. */
export function ProgressionConfigEditor({
  value,
  defaultValue,
  fieldMeta,
  writable,
  onChange,
}: {
  value: Record<string, unknown>;
  defaultValue: Record<string, unknown>;
  fieldMeta: FieldMetaMap;
  writable: boolean;
  onChange: (next: Record<string, unknown>) => void;
}) {
  const cfg = normalizeProgression(value, defaultValue);
  const [simXp, setSimXp] = useState(2400);
  const [simRating, setSimRating] = useState(1480);

  const meta = (field: string, fallbackLabel: string) => ({
    label: fieldMeta[`gamification.progression.${field}`]?.label ?? fallbackLabel,
    hint: fieldMeta[`gamification.progression.${field}`]?.hint,
  });

  const update = (patch: Partial<ProgressionCfg>) => {
    onChange({ ...cfg, ...patch });
  };

  const updateTitle = (idx: number, patch: Partial<LevelTitleMilestone>) => {
    update({
      levelTitles: cfg.levelTitles.map((row, j) => (j === idx ? { ...row, ...patch } : row)),
    });
  };

  const addTitle = () => {
    if (cfg.levelTitles.length >= 15) return;
    const maxLevel = cfg.levelTitles.reduce((m, r) => Math.max(m, r.minLevel), 0);
    const nextLevel = Math.min(500, maxLevel + 5);
    update({
      levelTitles: [
        ...cfg.levelTitles,
        { minLevel: nextLevel, titleEn: `Rank ${cfg.levelTitles.length + 1}`, titleHi: '', color: '#0EA5E9' },
      ],
    });
  };

  const removeTitle = (idx: number) => {
    if (cfg.levelTitles.length <= 1) return;
    update({ levelTitles: cfg.levelTitles.filter((_, j) => j !== idx) });
  };

  const sortTitles = () => {
    update({ levelTitles: [...cfg.levelTitles].sort((a, b) => a.minLevel - b.minLevel) });
  };

  const titleIssues = useMemo(() => {
    const issues: string[] = [];
    const seenLevels = new Set<number>();
    let unsorted = false;
    cfg.levelTitles.forEach((row, idx) => {
      if (row.titleEn.trim().length === 0) issues.push(`Row ${idx + 1}: English title is required.`);
      if (!isValidHexColor(row.color)) issues.push(`Row ${idx + 1}: Invalid hex color (${row.color}).`);
      if (seenLevels.has(row.minLevel)) issues.push(`Duplicate min level ${row.minLevel}.`);
      seenLevels.add(row.minLevel);
      if (idx > 0 && row.minLevel < cfg.levelTitles[idx - 1].minLevel) unsorted = true;
    });
    if (unsorted) issues.push('Rows are out of ascending minLevel order (use "Sort ascending").');
    return issues;
  }, [cfg.levelTitles]);

  const simProgress = computeLevelProgress(simXp, 100, cfg.levelTitles);
  const simTier = resolveCompetitiveTier(simRating, DEFAULT_COMPETITIVE_TIERS, {
    divisionsEnabled: cfg.divisionsEnabled,
    divisionsPerTier: cfg.divisionsPerTier,
    heroicMinRating: cfg.heroicMinRating,
    grandmasterTopN: cfg.grandmasterTopN,
  });

  const allGoalsDisabled = !cfg.dailyGoalSources.tests && !cfg.dailyGoalSources.practice && !cfg.dailyGoalSources.duels;

  return (
    <div className="space-y-6">
      {/* 1. Competitive Rank Divisions */}
      <section className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shield size={16} className="text-brand-600" aria-hidden="true" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Competitive Rank Divisions &amp; Cutoffs</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500">Preview ({simRating} Elo):</span>
            <CompetitiveTierBadge tier={simTier} showHindi />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-xl bg-gray-50 p-3 md:col-span-2">
            <Toggle
              checked={cfg.divisionsEnabled}
              onChange={(v) => update({ divisionsEnabled: v })}
              label={meta('divisionsEnabled', 'Enable competitive divisions').label}
              disabled={!writable}
            />
            {meta('divisionsEnabled', '').hint && (
              <p className="mt-1 pl-[52px] text-xs text-gray-500">{meta('divisionsEnabled', '').hint}</p>
            )}
          </div>

          <Field
            label={meta('divisionsPerTier', 'Divisions per tier (1–4)').label!}
            hint={meta('divisionsPerTier', '').hint}
          >
            <Select
              value={String(cfg.divisionsPerTier)}
              disabled={!writable || !cfg.divisionsEnabled}
              onChange={(e) => update({ divisionsPerTier: Number(e.target.value) })}
            >
              {DIVISION_PRESETS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label={meta('demotionProtectionMatches', 'Demotion protection matches (0–5)').label!}
            hint={meta('demotionProtectionMatches', '').hint}
          >
            <DraftNumberInput
              integer
              min={0}
              max={5}
              value={cfg.demotionProtectionMatches}
              disabled={!writable}
              onCommit={(num) => update({ demotionProtectionMatches: num })}
            />
          </Field>

          <Field
            label={meta('heroicMinRating', 'Heroic minimum rating').label!}
            hint={meta('heroicMinRating', '').hint}
          >
            <DraftNumberInput
              integer
              min={1500}
              max={4000}
              value={cfg.heroicMinRating}
              disabled={!writable}
              onCommit={(num) => update({ heroicMinRating: num })}
            />
          </Field>

          <Field
            label={meta('grandmasterTopN', 'Grandmaster top-N cutoff').label!}
            hint={meta('grandmasterTopN', '').hint}
          >
            <DraftNumberInput
              integer
              min={5}
              max={500}
              value={cfg.grandmasterTopN}
              disabled={!writable}
              onCommit={(num) => update({ grandmasterTopN: num })}
            />
          </Field>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800/60">
          <span className="font-semibold text-slate-600 dark:text-slate-300">Sample rating check:</span>
          {[1120, 1480, 1860, 2120].map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => setSimRating(sample)}
              className={`rounded-md border px-2 py-1 font-mono tabular-nums ${
                simRating === sample
                  ? 'border-brand-500 bg-brand-50 font-bold text-slate-900 dark:bg-brand-500/20 dark:text-amber-200'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              {sample} Elo
            </button>
          ))}
          {simTier.nextLabel && (
            <span className="ml-auto text-slate-600 tabular-nums dark:text-slate-300">
              Next: <b>{simTier.nextLabel}</b> (+{simTier.pointsToNext} pts)
            </span>
          )}
        </div>
      </section>

      {/* 2. Tournament RP Bridge & Unified Daily Goal Sources */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
          <div className="mb-3 flex items-center gap-2">
            <Trophy size={16} className="text-brand-600" aria-hidden="true" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Tournament RP Bridge</h3>
          </div>
          <div className="space-y-3">
            <div className="rounded-xl bg-gray-50 p-3">
              <Toggle
                checked={cfg.tournamentRpEnabled}
                onChange={(v) => update({ tournamentRpEnabled: v })}
                label={meta('tournamentRpEnabled', 'Award Rank Points from tournaments').label}
                disabled={!writable}
              />
              {meta('tournamentRpEnabled', '').hint && (
                <p className="mt-1 pl-[52px] text-xs text-gray-500">{meta('tournamentRpEnabled', '').hint}</p>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                label={meta('tournamentRpParticipation', 'Participation RP (0–100)').label!}
                hint={meta('tournamentRpParticipation', '').hint}
              >
                <DraftNumberInput
                  integer
                  min={0}
                  max={100}
                  value={cfg.tournamentRpParticipation}
                  disabled={!writable || !cfg.tournamentRpEnabled}
                  onCommit={(num) => update({ tournamentRpParticipation: num })}
                />
              </Field>
              <Field
                label={meta('tournamentRpTop10Bonus', 'Top-10 bonus RP (0–300)').label!}
                hint={meta('tournamentRpTop10Bonus', '').hint}
              >
                <DraftNumberInput
                  integer
                  min={0}
                  max={300}
                  value={cfg.tournamentRpTop10Bonus}
                  disabled={!writable || !cfg.tournamentRpEnabled}
                  onCommit={(num) => update({ tournamentRpTop10Bonus: num })}
                />
              </Field>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Target size={16} className="text-brand-600" aria-hidden="true" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {meta('dailyGoalSources', 'Unified Daily Goal Sources').label}
              </h3>
            </div>
            <Badge tone={allGoalsDisabled ? 'red' : 'green'}>
              {[cfg.dailyGoalSources.tests && 'Tests', cfg.dailyGoalSources.practice && 'Practice', cfg.dailyGoalSources.duels && 'Duels']
                .filter(Boolean)
                .length}{' '}
              / 3 active
            </Badge>
          </div>
          {meta('dailyGoalSources', '').hint && (
            <p className="mb-3 text-xs text-slate-500">{meta('dailyGoalSources', '').hint}</p>
          )}
          <div className="space-y-2">
            {DAILY_GOAL_SOURCE_OPTIONS.map((opt) => (
              <label
                key={opt.key}
                className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/60"
              >
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 accent-amber-500"
                  disabled={!writable}
                  checked={cfg.dailyGoalSources[opt.key]}
                  onChange={(e) =>
                    update({
                      dailyGoalSources: {
                        ...cfg.dailyGoalSources,
                        [opt.key]: e.target.checked,
                      },
                    })
                  }
                />
                <span className="text-sm">
                  <span className="block font-semibold text-slate-900 dark:text-slate-100">{opt.label}</span>
                  <span className="block text-xs text-slate-500">{opt.desc}</span>
                </span>
              </label>
            ))}
          </div>
          {allGoalsDisabled && (
            <p role="alert" className="mt-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
              All daily goal sources are disabled — students will not accrue unified daily goal progress.
            </p>
          )}
        </section>
      </div>

      {/* 3. Career Level Titles Milestone Editor */}
      <section className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles size={16} className="text-brand-600" aria-hidden="true" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {meta('levelTitles', 'Career Level Titles Milestone Editor').label} ({cfg.levelTitles.length}/15)
              </h3>
            </div>
            {meta('levelTitles', '').hint && (
              <p className="mt-0.5 text-xs text-slate-500">{meta('levelTitles', '').hint}</p>
            )}
          </div>
          {writable && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={sortTitles}>
                <ArrowUpDown size={14} /> Sort ascending
              </Button>
              <Button size="sm" variant="ghost" onClick={() => update({ levelTitles: [...DEFAULT_LEVEL_TITLES] })}>
                <RotateCcw size={14} /> Load defaults
              </Button>
              <Button size="sm" disabled={cfg.levelTitles.length >= 15} onClick={addTitle}>
                <Plus size={14} /> Add milestone
              </Button>
            </div>
          )}
        </div>

        {/* Live XP / Level Badge Simulator */}
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/50">
          <Field label="Live simulator XP" className="w-36">
            <DraftNumberInput integer min={0} max={10_000_000} value={simXp} onCommit={setSimXp} />
          </Field>
          <div className="flex flex-wrap items-center gap-1.5">
            {[0, 600, 2400, 15000, 125000].map((xpVal) => (
              <button
                key={xpVal}
                type="button"
                onClick={() => setSimXp(xpVal)}
                className="min-h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-mono font-semibold text-slate-700 hover:bg-slate-100 tabular-nums dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
              >
                {xpVal.toLocaleString('en-IN')} XP
              </button>
            ))}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <CareerLevelBadge progress={simProgress} showHindi />
            <span className="text-xs text-slate-600 tabular-nums dark:text-slate-300">
              {simProgress.xpIntoLevel}/{simProgress.xpForNext} XP ({simProgress.progressPct}%)
              {simProgress.nextTitleEn ? ` · Next: ${simProgress.nextTitleEn}` : ' · Max milestone'}
            </span>
          </div>
        </div>

        {titleIssues.length > 0 && (
          <div role="alert" className="mb-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <ul className="list-disc space-y-0.5 pl-4">
              {titleIssues.map((msg) => (
                <li key={msg}>{msg}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
          <table className="w-full min-w-[720px] text-left text-sm tabular-nums">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300">
              <tr>
                <th className="px-3 py-2.5">Min Level</th>
                <th className="px-3 py-2.5">Title (EN)</th>
                <th className="px-3 py-2.5">Title (HI)</th>
                <th className="px-3 py-2.5">Color</th>
                <th className="px-3 py-2.5">Live Badge Preview</th>
                <th className="px-3 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
              {cfg.levelTitles.map((row, idx) => {
                const rowColor = safeHexColor(row.color);
                const rowPreview = {
                  level: row.minLevel,
                  xp: 0,
                  xpIntoLevel: 0,
                  xpForNext: 100,
                  xpRemaining: 100,
                  progressPct: 0,
                  titleEn: row.titleEn.trim() || 'Untitled',
                  titleHi: row.titleHi.trim() || row.titleEn.trim() || 'Untitled',
                  badgeColor: rowColor,
                  nextTitleEn: null,
                  nextTitleHi: null,
                };
                return (
                  <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-2 w-28">
                      <DraftNumberInput
                        integer
                        min={1}
                        max={500}
                        ariaLabel={`Minimum level for milestone row ${idx + 1}`}
                        disabled={!writable}
                        value={row.minLevel}
                        onCommit={(num) => updateTitle(idx, { minLevel: num })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <Input
                        maxLength={30}
                        aria-label={`English title for milestone row ${idx + 1}`}
                        disabled={!writable}
                        value={row.titleEn}
                        onChange={(e) => updateTitle(idx, { titleEn: e.target.value })}
                        placeholder="e.g. Strategist"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <Input
                        maxLength={30}
                        className="hindi"
                        aria-label={`Hindi title for milestone row ${idx + 1}`}
                        disabled={!writable}
                        value={row.titleHi}
                        onChange={(e) => updateTitle(idx, { titleHi: e.target.value })}
                        placeholder="जैसे: रणनीतिकार"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          aria-label={`Pick color for milestone row ${idx + 1}`}
                          disabled={!writable}
                          value={rowColor}
                          onChange={(e) => updateTitle(idx, { color: e.target.value.toUpperCase() })}
                          className="h-10 w-11 shrink-0 cursor-pointer rounded-lg border border-slate-200 bg-white p-1 disabled:cursor-not-allowed disabled:opacity-50"
                        />
                        <Input
                          maxLength={7}
                          aria-label={`Hex color for milestone row ${idx + 1}`}
                          disabled={!writable}
                          value={row.color}
                          onChange={(e) => updateTitle(idx, { color: e.target.value })}
                          className="w-24 font-mono text-xs"
                        />
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <CareerLevelBadge progress={rowPreview} showHindi />
                    </td>
                    <td className="px-3 py-2 text-right">
                      {writable && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-rose-700"
                          disabled={cfg.levelTitles.length <= 1}
                          aria-label={`Remove milestone row ${idx + 1}`}
                          onClick={() => removeTitle(idx)}
                        >
                          <Trash2 size={14} /> Remove
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
