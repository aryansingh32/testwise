import {
  DEFAULT_COMPETITIVE_TIERS,
  resolveCompetitiveTier,
  type CompetitiveTierRule,
  type ConfigValue,
} from '@testwise/shared';
import { ArrowUpDown, Plus, RotateCcw, Save, Shield, Trash2, UploadCloud } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { can } from '../lib/api';
import { CompetitiveTierBadge, isValidHexColor, safeHexColor } from './ProgressionBadges';
import { Badge, Button, Card, DraftNumberInput, Field, Input, Toggle } from './ui';

type DuelSettingsCfg = ConfigValue<'duels.settings'>;

interface DuelSettingsCompeteCardProps {
  form: DuelSettingsCfg;
  version: number;
  tierOpts: {
    divisionsEnabled?: boolean;
    divisionsPerTier?: number;
    heroicMinRating?: number;
    grandmasterTopN?: number;
  };
  savingDraft: boolean;
  publishing: boolean;
  onChange: (next: DuelSettingsCfg) => void;
  onSaveDraft: () => void;
  onPublish: () => void;
}

const DIVISION_LABELS = ['I', 'II', 'III', 'IV'] as const;

export function DuelSettingsCompeteCard({
  form,
  version,
  tierOpts,
  savingDraft,
  publishing,
  onChange,
  onSaveDraft,
  onPublish,
}: DuelSettingsCompeteCardProps) {
  const writable = can('config.write') || can('compete.write');
  const [previewRating, setPreviewRating] = useState(form.startingRating || 1200);
  const [previewRank, setPreviewRank] = useState(0);

  const tierErrors = useMemo(() => {
    const errs: string[] = [];
    if (form.tiers.length === 0) {
      errs.push('At least 1 competitive tier is required.');
      return errs;
    }
    form.tiers.forEach((tier, idx) => {
      if (tier.name.trim().length === 0) errs.push(`Tier ${idx + 1}: English name is required.`);
      if (!isValidHexColor(tier.color)) errs.push(`Tier ${idx + 1}: Color must be a 6-digit hex code (e.g. #F59E0B).`);
      if (idx > 0 && tier.minRating <= form.tiers[idx - 1].minRating) {
        errs.push(
          `Tier ${idx + 1} (${tier.name || 'Unnamed'}): Min rating (${tier.minRating}) must be strictly greater than Tier ${idx} (${form.tiers[idx - 1].minRating}).`,
        );
      }
    });
    return errs;
  }, [form.tiers]);

  const updateTier = (idx: number, patch: Partial<CompetitiveTierRule>) => {
    onChange({
      ...form,
      tiers: form.tiers.map((t, j) => (j === idx ? { ...t, ...patch } : t)),
    });
  };

  const addTier = () => {
    if (form.tiers.length >= 12) return;
    const maxMin = form.tiers.reduce((m, t) => Math.max(m, t.minRating), 0);
    onChange({
      ...form,
      tiers: [
        ...form.tiers,
        {
          name: `Tier ${form.tiers.length + 1}`,
          nameHi: '',
          minRating: maxMin === 0 ? 1250 : maxMin + 250,
          color: '#0EA5E9',
        },
      ],
    });
  };

  const removeTier = (idx: number) => {
    if (form.tiers.length <= 1) return;
    onChange({ ...form, tiers: form.tiers.filter((_, j) => j !== idx) });
  };

  const sortTiers = () => {
    onChange({ ...form, tiers: [...form.tiers].sort((a, b) => a.minRating - b.minRating) });
  };

  const liveResolved = resolveCompetitiveTier(previewRating, form.tiers, {
    ...tierOpts,
    rank: previewRank > 0 ? previewRank : null,
  });

  return (
    <Card
      title={`Duel Rules, Elo Rating & Competitive Tier Ladder (v${version})`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/settings#gamification.progression"
            className="inline-flex min-h-11 items-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
          >
            Divisions &amp; Level Titles →
          </Link>
          {can('compete.write') && (
            <Button size="sm" variant="secondary" disabled={savingDraft || tierErrors.length > 0} onClick={onSaveDraft}>
              <Save size={14} /> Save Draft
            </Button>
          )}
          {can('config.write') && (
            <Button size="sm" disabled={publishing || tierErrors.length > 0} onClick={onPublish}>
              <UploadCloud size={14} /> Publish Duel Rules
            </Button>
          )}
        </div>
      }
    >
      {/* Elo, Matchmaking & XP */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Starting Rating">
          <DraftNumberInput
            integer
            min={100}
            max={3000}
            value={form.startingRating}
            disabled={!writable}
            onCommit={(num) => onChange({ ...form, startingRating: num })}
          />
        </Field>
        <Field label="Elo K-Factor (4–64)">
          <DraftNumberInput
            integer
            min={4}
            max={64}
            value={form.ratingK}
            disabled={!writable}
            onCommit={(num) => onChange({ ...form, ratingK: num })}
          />
        </Field>
        <Field label="Matchmaking Window (±)">
          <DraftNumberInput
            integer
            min={50}
            max={1000}
            value={form.ratingWindow}
            disabled={!writable}
            onCommit={(num) => onChange({ ...form, ratingWindow: num })}
          />
        </Field>
        <Field label="Window Growth / Sec">
          <DraftNumberInput
            integer
            min={0}
            max={200}
            value={form.ratingWindowGrowthPerSecond}
            disabled={!writable}
            onCommit={(num) => onChange({ ...form, ratingWindowGrowthPerSecond: num })}
          />
        </Field>

        <Field label="XP on Win">
          <DraftNumberInput
            integer
            min={0}
            max={500}
            value={form.xpWin}
            disabled={!writable}
            onCommit={(num) => onChange({ ...form, xpWin: num })}
          />
        </Field>
        <Field label="XP on Draw">
          <DraftNumberInput
            integer
            min={0}
            max={500}
            value={form.xpDraw}
            disabled={!writable}
            onCommit={(num) => onChange({ ...form, xpDraw: num })}
          />
        </Field>
        <Field label="XP on Loss">
          <DraftNumberInput
            integer
            min={0}
            max={500}
            value={form.xpLoss}
            disabled={!writable}
            onCommit={(num) => onChange({ ...form, xpLoss: num })}
          />
        </Field>
        <div className="flex items-end">
          <Toggle
            checked={form.xpFromBotDuels}
            onChange={(v) => onChange({ ...form, xpFromBotDuels: v })}
            label="Award XP from Bot Duels"
            disabled={!writable}
          />
        </div>
      </div>

      {/* Default Duel Mechanics */}
      <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-5 dark:border-slate-700/70">
        <Field label="Questions / Duel">
          <DraftNumberInput
            integer
            min={3}
            max={15}
            value={form.questionCount}
            disabled={!writable}
            onCommit={(num) => onChange({ ...form, questionCount: num })}
          />
        </Field>
        <Field label="Seconds / Question">
          <DraftNumberInput
            integer
            min={5}
            max={90}
            value={form.secondsPerQuestion}
            disabled={!writable}
            onCommit={(num) => onChange({ ...form, secondsPerQuestion: num })}
          />
        </Field>
        <Field label="Base Pts / Correct">
          <DraftNumberInput
            integer
            min={1}
            max={100}
            value={form.pointsCorrect}
            disabled={!writable}
            onCommit={(num) => onChange({ ...form, pointsCorrect: num })}
          />
        </Field>
        <Field label="Max Speed Bonus">
          <DraftNumberInput
            integer
            min={0}
            max={100}
            value={form.maxSpeedBonus}
            disabled={!writable}
            onCommit={(num) => onChange({ ...form, maxSpeedBonus: num })}
          />
        </Field>
        <Field label="Rematch Window (sec)">
          <DraftNumberInput
            integer
            min={10}
            max={300}
            value={form.rematchWindowSeconds}
            disabled={!writable}
            onCommit={(num) => onChange({ ...form, rematchWindowSeconds: num })}
          />
        </Field>
      </div>

      {/* Competitive Tier Ladder Editor */}
      <div className="mt-5 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Shield size={16} className="text-brand-600" aria-hidden="true" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Competitive Tier Ladder ({form.tiers.length}/12)
              </h3>
              <Badge tone={tierErrors.length > 0 ? 'red' : 'green'}>
                {tierErrors.length > 0 ? 'Needs fix' : 'Ascending valid'}
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Thresholds must be strictly ascending. Division labels preview live via <span className="font-mono">resolveCompetitiveTier</span>.
            </p>
          </div>
          {writable && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={sortTiers}>
                <ArrowUpDown size={14} /> Sort ascending
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onChange({ ...form, tiers: DEFAULT_COMPETITIVE_TIERS.map((t) => ({ ...t })) })}
              >
                <RotateCcw size={14} /> Load 7-Tier Defaults
              </Button>
              <Button size="sm" disabled={form.tiers.length >= 12} onClick={addTier}>
                <Plus size={14} /> Add Tier
              </Button>
            </div>
          )}
        </div>

        {/* Live Division Resolver Tester */}
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/50">
          <Field label="Preview Rating (Elo)" className="w-36">
            <DraftNumberInput integer min={100} max={5000} value={previewRating} onCommit={setPreviewRating} />
          </Field>
          <Field label="Ladder Rank (0 = off)" className="w-36">
            <DraftNumberInput integer min={0} max={1000} value={previewRank} onCommit={setPreviewRank} />
          </Field>
          <div className="flex flex-wrap items-center gap-1.5">
            {[1050, 1280, 1450, 1680, 1920, 2150, 2400].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => setPreviewRating(sample)}
                className="min-h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-mono font-semibold text-slate-700 hover:bg-slate-100 tabular-nums dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
              >
                {sample}
              </button>
            ))}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2 text-xs">
            <CompetitiveTierBadge tier={liveResolved} showHindi />
            <span className="text-slate-600 tabular-nums dark:text-slate-300">
              {liveResolved.progressPct}%
              {liveResolved.nextLabel && liveResolved.pointsToNext !== null
                ? ` · +${liveResolved.pointsToNext} to ${liveResolved.nextLabel}`
                : ' · Top rank'}
            </span>
          </div>
        </div>

        {tierErrors.length > 0 && (
          <div role="alert" className="mb-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            <ul className="list-disc space-y-0.5 pl-4">
              {tierErrors.map((err) => (
                <li key={err}>{err}</li>
              ))}
            </ul>
          </div>
        )}

        {form.tiers[0] && form.tiers[0].minRating > 0 && (
          <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Note: The lowest tier currently starts at {form.tiers[0].minRating}. Setting the first tier&apos;s Min Rating to 0 ensures every player below {form.tiers[1]?.minRating ?? 1250} has an entry tier.
          </p>
        )}

        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
          <table className="w-full min-w-[780px] text-left text-sm tabular-nums">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300">
              <tr>
                <th className="px-3 py-2.5">Tier Name (EN)</th>
                <th className="px-3 py-2.5">Tier Name (HI)</th>
                <th className="px-3 py-2.5">Min Rating</th>
                <th className="px-3 py-2.5">Color</th>
                <th className="px-3 py-2.5">Division Preview</th>
                <th className="px-3 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
              {form.tiers.map((tier, idx) => {
                const next = form.tiers[idx + 1];
                const sampleRating = next
                  ? Math.max(tier.minRating, Math.round((Math.max(tier.minRating, next.minRating - 280) + next.minRating) / 2))
                  : Math.max(100, tier.minRating + 50);
                const resolved = resolveCompetitiveTier(sampleRating, form.tiers, tierOpts);
                const divisionSummary =
                  resolved.divisionCount > 1
                    ? DIVISION_LABELS.slice(0, resolved.divisionCount)
                        .reverse()
                        .map((d) => `${tier.name || 'Tier'} ${d}`)
                        .join(' → ')
                    : resolved.isTopCrown
                      ? `${tier.name || 'Tier'} (Peak Crown)`
                      : `${tier.name || 'Tier'} (Flat)`;
                const hex = safeHexColor(tier.color);

                return (
                  <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-2">
                      <Input
                        maxLength={30}
                        aria-label={`Tier ${idx + 1} English name`}
                        disabled={!writable}
                        value={tier.name}
                        onChange={(e) => updateTier(idx, { name: e.target.value })}
                        placeholder="Gold"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <Input
                        maxLength={30}
                        className="hindi"
                        aria-label={`Tier ${idx + 1} Hindi name`}
                        disabled={!writable}
                        value={tier.nameHi}
                        onChange={(e) => updateTier(idx, { nameHi: e.target.value })}
                        placeholder="गोल्ड"
                      />
                    </td>
                    <td className="px-3 py-2 w-28">
                      <DraftNumberInput
                        integer
                        min={0}
                        max={5000}
                        ariaLabel={`Tier ${idx + 1} minimum rating`}
                        disabled={!writable}
                        value={tier.minRating}
                        onCommit={(num) => updateTier(idx, { minRating: num })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          aria-label={`Pick color for tier ${idx + 1}`}
                          disabled={!writable}
                          value={hex}
                          onChange={(e) => updateTier(idx, { color: e.target.value.toUpperCase() })}
                          className="h-10 w-11 shrink-0 cursor-pointer rounded-lg border border-slate-200 bg-white p-1 disabled:cursor-not-allowed disabled:opacity-50"
                        />
                        <Input
                          maxLength={7}
                          aria-label={`Hex color for tier ${idx + 1}`}
                          disabled={!writable}
                          value={tier.color}
                          onChange={(e) => updateTier(idx, { color: e.target.value })}
                          className="w-24 font-mono text-xs"
                        />
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="space-y-1">
                        <CompetitiveTierBadge tier={resolved} showRating={false} />
                        <p className="text-[11px] text-slate-500">{divisionSummary}</p>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {writable && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-rose-700"
                          disabled={form.tiers.length <= 1}
                          aria-label={`Remove tier ${idx + 1}`}
                          onClick={() => removeTier(idx)}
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
      </div>
    </Card>
  );
}
