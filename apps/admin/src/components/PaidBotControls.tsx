import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Check, ChevronDown, ChevronUp, Shield } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ApiError, api, can } from '../lib/api';
import { Badge, Button, Card, DraftNumberInput, ErrorBox, Field, QueryNotice, Select, Toggle } from './ui';

export interface BotConfig {
  enabled: boolean;
  waitSecondsBeforeBot: number;
  paidEnabled: boolean;
  paidWaitSecondsBeforeBot: number;
  paidFrequencyPercent: number; // 0.0 to 1.0
  paidWinLossMode: 'AUTO_TARGET' | 'FORCE_HUMAN_WIN' | 'FORCE_BOT_WIN' | 'SKILL_ONLY';
  paidTargetWinRate: number; // 0.0 to 1.0
  paidAccuracyEasy: number;
  paidAccuracyMedium: number;
  paidAccuracyHard: number;
  paidMinAnswerSeconds: number;
  paidMaxAnswerSeconds: number;
  paidSkipProbability: number;
  paidAdaptiveToPlayerRating: boolean;
  paidMaxConsecutiveWins: number;
  defaultPaidBalance: number;
}

export interface PaidDuelPolicy {
  enabled: boolean;
  entrySource: 'EARNED_ONLY' | 'EARNED_FIRST' | 'ANY';
  minorsAllowed: boolean;
  waitMinutes: number;
  readySeconds: number;
  maxActiveRoomsPerUser: number;
  maxEntriesPerDay: number;
  maxEntryCoinsPerDay: number;
}

interface ConfigRow {
  key: string;
  value: Record<string, unknown>;
  version: number;
}

export function PaidBotControls() {
  const qc = useQueryClient();
  const writable = can('config.write');

  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['bot-config'],
    queryFn: () => api<BotConfig>('/v1/admin/duels/bot-config'),
    enabled: can('config.read'),
  });

  const configQuery = useQuery({
    queryKey: ['config'],
    queryFn: () => api<ConfigRow[]>('/v1/admin/config'),
    enabled: can('config.read'),
  });

  const botConfigRow = configQuery.data?.find((c) => c.key === 'duels.bots');
  const paidPolicyRow = configQuery.data?.find((c) => c.key === 'duels.paid');
  const serverPaidPolicy = (paidPolicyRow?.value ?? null) as PaidDuelPolicy | null;

  const [form, setForm] = useState<Partial<BotConfig>>({});
  const [paidForm, setPaidForm] = useState<Partial<PaidDuelPolicy>>({});
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const baseBotRef = useRef<BotConfig | null>(null);
  const basePaidRef = useRef<PaidDuelPolicy | null>(null);

  useEffect(() => {
    if (!data) return;
    const prev = baseBotRef.current;
    baseBotRef.current = data;
    setForm((curr) => (Object.keys(curr).length === 0 || JSON.stringify(curr) === JSON.stringify(prev) ? data : curr));
  }, [data]);

  useEffect(() => {
    if (!serverPaidPolicy) return;
    const prev = basePaidRef.current;
    basePaidRef.current = serverPaidPolicy;
    setPaidForm((curr) =>
      Object.keys(curr).length === 0 || JSON.stringify(curr) === JSON.stringify(prev) ? serverPaidPolicy : curr,
    );
  }, [serverPaidPolicy]);

  const save = useMutation({
    mutationFn: async (patch: Partial<BotConfig>) => {
      const expectedVersion = botConfigRow?.version;
      return api<BotConfig>('/v1/admin/duels/bot-config', {
        method: 'PATCH',
        json: {
          ...patch,
          ...(typeof expectedVersion === 'number' ? { expectedVersion } : {}),
        },
      });
    },
    onSuccess: (updated) => {
      baseBotRef.current = updated;
      setForm(updated);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
      void qc.invalidateQueries({ queryKey: ['bot-config'] });
      void qc.invalidateQueries({ queryKey: ['config'] });
      void qc.invalidateQueries({ queryKey: ['duel-stats'] });
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
    },
  });

  const savePaidPolicy = useMutation({
    mutationFn: async (nextPolicy: PaidDuelPolicy) => {
      return api('/v1/admin/config/duels.paid', {
        method: 'PUT',
        json: {
          value: nextPolicy,
          expectedVersion: paidPolicyRow?.version ?? 0,
        },
      });
    },
    onSuccess: () => {
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
      void qc.invalidateQueries({ queryKey: ['config'] });
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
    },
  });

  if (!can('config.read')) return null;
  if (error || isLoading) return <QueryNotice error={error} onRetry={() => void refetch()} loadingLabel="Loading bot controls…" />;
  if (!data) return null;

  const current: BotConfig = {
    ...data,
    ...form,
  };

  const dirty = (Object.keys(data) as (keyof BotConfig)[]).some(
    (k) => current[k] !== data[k],
  );

  const mergedPaidPolicy: PaidDuelPolicy | null = serverPaidPolicy
    ? {
        ...serverPaidPolicy,
        ...paidForm,
      }
    : null;
  const paidDirty =
    !!mergedPaidPolicy &&
    !!serverPaidPolicy &&
    JSON.stringify(mergedPaidPolicy) !== JSON.stringify(serverPaidPolicy);

  const currentFrequency = Math.round((current.paidFrequencyPercent ?? 1) * 100);
  const currentWait = current.paidWaitSecondsBeforeBot ?? 15;
  const currentTargetWinRate = Math.round((current.paidTargetWinRate ?? 0.4) * 100);
  const isConflict =
    (save.error instanceof ApiError && save.error.status === 409) ||
    (savePaidPolicy.error instanceof ApiError && savePaidPolicy.error.status === 409);

  async function reloadLatest() {
    save.reset();
    savePaidPolicy.reset();
    const [freshBot, freshConfigs] = await Promise.all([
      refetch(),
      configQuery.refetch(),
    ]);
    if (freshBot.data) setForm(freshBot.data);
    const nextPaid = freshConfigs.data?.find((c) => c.key === 'duels.paid')?.value as PaidDuelPolicy | undefined;
    if (nextPaid) setPaidForm(nextPaid);
  }

  return (
    <Card
      title={
        <div className="flex flex-wrap items-center gap-2">
          <Bot size={18} className="text-violet-600 dark:text-violet-300" />
          <span>Paid duel bots &amp; room policy</span>
          <Badge tone={current.paidEnabled ? 'green' : 'gray'}>
            {current.paidEnabled ? 'Bots active in paid duels' : 'Bots turned off'}
          </Badge>
          {typeof botConfigRow?.version === 'number' && (
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
              v{botConfigRow.version}
            </span>
          )}
        </div>
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {savedSuccess && (
            <span className="flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-[#8ee5c0]">
              <Check size={14} /> Saved
            </span>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setShowAdvanced((s) => !s)}
            aria-expanded={showAdvanced}
          >
            {showAdvanced ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            {showAdvanced ? 'Hide difficulty, bankroll & guardrails' : 'Difficulty, bankroll & guardrails'}
          </Button>
          {writable && dirty && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setForm(data)}
              disabled={save.isPending}
            >
              Discard
            </Button>
          )}
          {writable && (
            <Button
              size="sm"
              disabled={!dirty || save.isPending}
              onClick={() => save.mutate(current)}
            >
              {save.isPending ? 'Saving…' : 'Save bot settings'}
            </Button>
          )}
        </div>
      }
    >
      <p className="-mt-1 mb-4 text-xs text-slate-600 dark:text-slate-300">
        Control whether bots participate in paid coin duels, frequency, wait timers, accuracy difficulty, consecutive-win caps, starting bankroll/dormancy, and coin duel guardrails.
      </p>

      <div className="space-y-2">
        <ErrorBox error={save.error ?? savePaidPolicy.error} />
        {isConflict && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <span>Settings changed in another session (`expectedVersion` conflict). Reload the latest version before saving.</span>
            <Button size="sm" variant="secondary" onClick={() => void reloadLatest()}>
              Reload latest version
            </Button>
          </div>
        )}
      </div>

      <div className="mt-3 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/40">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold">Paid duel bots</span>
            <Toggle
              checked={current.paidEnabled}
              onChange={(next) => setForm((prev) => ({ ...prev, paidEnabled: next }))}
              disabled={!writable}
              ariaLabel="Enable bots in paid duels"
            />
          </div>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
            {current.paidEnabled
              ? 'ON: Bots fill empty rooms only when no live human opponent joins within the wait window.'
              : 'OFF: Bots will never enter paid rooms. Only live human students play.'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/40">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold">Appearance frequency</span>
            <span className="font-mono text-sm font-extrabold tabular-nums text-violet-700 dark:text-violet-300">
              {currentFrequency}%
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            Probability of a bot entering when wait time elapses without a live opponent.
          </p>
          <div className="mt-3 flex items-center gap-3">
            <input
              aria-label="Appearance frequency slider"
              type="range"
              min={0}
              max={100}
              step={5}
              value={currentFrequency}
              disabled={!writable || !current.paidEnabled}
              onChange={(e) => {
                const clamped = Math.max(0, Math.min(100, Number(e.target.value)));
                setForm((prev) => ({ ...prev, paidFrequencyPercent: clamped / 100 }));
              }}
              className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-violet-600 disabled:opacity-40 dark:bg-slate-700"
            />
            <DraftNumberInput
              integer
              min={0}
              max={100}
              ariaLabel="Appearance frequency percentage"
              value={currentFrequency}
              disabled={!writable || !current.paidEnabled}
              onCommit={(pct) =>
                setForm((prev) => ({
                  ...prev,
                  paidFrequencyPercent: Math.max(0, Math.min(100, pct)) / 100,
                }))
              }
              className="w-20 text-center text-xs font-bold tabular-nums"
            />
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[0, 25, 50, 75, 100].map((pct) => (
              <button
                key={pct}
                type="button"
                aria-pressed={currentFrequency === pct}
                disabled={!writable || !current.paidEnabled}
                onClick={() => setForm((prev) => ({ ...prev, paidFrequencyPercent: pct / 100 }))}
                className={`min-h-9 flex-1 rounded-md px-1.5 py-1 text-xs font-semibold transition ${
                  currentFrequency === pct
                    ? 'bg-violet-600 text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                {pct}%
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/40">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold">Wait before bot</span>
            <span className="font-mono text-sm font-extrabold tabular-nums">
              {currentWait}s
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            Seconds a student waits for a live opponent before a bot can fill in.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <DraftNumberInput
              integer
              min={3}
              max={120}
              ariaLabel="Wait seconds before bot enters"
              value={currentWait}
              disabled={!writable || !current.paidEnabled}
              onCommit={(sec) =>
                setForm((prev) => ({
                  ...prev,
                  paidWaitSecondsBeforeBot: Math.max(3, Math.min(120, sec)),
                }))
              }
              className="text-xs font-bold"
            />
            <span className="text-xs text-slate-500 dark:text-slate-400">seconds</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[5, 10, 15, 30].map((sec) => (
              <button
                key={sec}
                type="button"
                aria-pressed={currentWait === sec}
                disabled={!writable || !current.paidEnabled}
                onClick={() => setForm((prev) => ({ ...prev, paidWaitSecondsBeforeBot: sec }))}
                className={`min-h-9 flex-1 rounded-md px-1.5 py-1 text-xs font-semibold transition ${
                  currentWait === sec
                    ? 'bg-brand-500 text-slate-950'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                {sec}s
              </button>
            ))}
          </div>
        </div>
      </div>

      {current.paidEnabled && (
        <div className="mt-4 grid gap-4 border-t border-slate-200 pt-4 dark:border-slate-700 sm:grid-cols-3">
          <Field
            label="Win/loss target mode"
            hint="AUTO_TARGET steers accuracy toward target win rate"
          >
            <Select
              value={current.paidWinLossMode}
              disabled={!writable}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  paidWinLossMode: e.target.value as BotConfig['paidWinLossMode'],
                }))
              }
            >
              <option value="AUTO_TARGET">AUTO_TARGET – Balance to target win rate</option>
              <option value="FORCE_HUMAN_WIN">FORCE_HUMAN_WIN – Always let human win</option>
              <option value="FORCE_BOT_WIN">FORCE_BOT_WIN – Bot plays at max skill</option>
              <option value="SKILL_ONLY">SKILL_ONLY – Pure configured difficulty</option>
            </Select>
          </Field>

          {current.paidWinLossMode === 'AUTO_TARGET' && (
            <Field
              label="Bot target win rate (%)"
              hint={`${100 - currentTargetWinRate}% student / ${currentTargetWinRate}% bot`}
            >
              <DraftNumberInput
                integer
                min={10}
                max={90}
                step={5}
                value={currentTargetWinRate}
                disabled={!writable}
                onCommit={(pct) =>
                  setForm((prev) => ({
                    ...prev,
                    paidTargetWinRate: Math.max(0.1, Math.min(0.9, pct / 100)),
                  }))
                }
                className="font-bold tabular-nums"
              />
            </Field>
          )}

          <Field
            label="Max consecutive bot wins"
            hint="Prevents long student loss streaks (1–10)"
          >
            <DraftNumberInput
              integer
              min={1}
              max={10}
              value={current.paidMaxConsecutiveWins ?? 2}
              disabled={!writable}
              onCommit={(paidMaxConsecutiveWins) =>
                setForm((prev) => ({
                  ...prev,
                  paidMaxConsecutiveWins: Math.max(1, Math.min(10, paidMaxConsecutiveWins)),
                }))
              }
              className="font-bold tabular-nums"
            />
          </Field>
        </div>
      )}

      {showAdvanced && (
        <div className="mt-5 space-y-5 border-t border-slate-200 pt-5 dark:border-slate-700">
          <div>
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              Paid Bot Difficulty, Timing &amp; Bankroll / Dormancy
            </h3>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Accuracy Easy (%)">
                <DraftNumberInput
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round((current.paidAccuracyEasy ?? 0.75) * 100)}
                  disabled={!writable}
                  onCommit={(v) => setForm((p) => ({ ...p, paidAccuracyEasy: Math.max(0, Math.min(1, v / 100)) }))}
                />
              </Field>
              <Field label="Accuracy Medium (%)">
                <DraftNumberInput
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round((current.paidAccuracyMedium ?? 0.55) * 100)}
                  disabled={!writable}
                  onCommit={(v) => setForm((p) => ({ ...p, paidAccuracyMedium: Math.max(0, Math.min(1, v / 100)) }))}
                />
              </Field>
              <Field label="Accuracy Hard (%)">
                <DraftNumberInput
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round((current.paidAccuracyHard ?? 0.35) * 100)}
                  disabled={!writable}
                  onCommit={(v) => setForm((p) => ({ ...p, paidAccuracyHard: Math.max(0, Math.min(1, v / 100)) }))}
                />
              </Field>
              <Field label="Skip Probability (%)">
                <DraftNumberInput
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round((current.paidSkipProbability ?? 0.05) * 100)}
                  disabled={!writable}
                  onCommit={(v) => setForm((p) => ({ ...p, paidSkipProbability: Math.max(0, Math.min(1, v / 100)) }))}
                />
              </Field>
              <Field label="Min Answer Time (s)">
                <DraftNumberInput
                  min={1}
                  max={120}
                  value={current.paidMinAnswerSeconds ?? 4}
                  disabled={!writable}
                  onCommit={(v) => setForm((p) => ({ ...p, paidMinAnswerSeconds: Math.max(1, Math.min(120, v)) }))}
                />
              </Field>
              <Field label="Max Answer Time (s)">
                <DraftNumberInput
                  min={1}
                  max={300}
                  value={current.paidMaxAnswerSeconds ?? 22}
                  disabled={!writable}
                  onCommit={(v) => setForm((p) => ({ ...p, paidMaxAnswerSeconds: Math.max(1, Math.min(300, v)) }))}
                />
              </Field>
              <Field label="Default Starting Balance (coins)" hint="Bots become dormant at 0 coins">
                <DraftNumberInput
                  integer
                  min={0}
                  max={100000}
                  value={current.defaultPaidBalance ?? 1000}
                  disabled={!writable}
                  onCommit={(v) => setForm((p) => ({ ...p, defaultPaidBalance: Math.max(0, Math.min(100000, v)) }))}
                />
              </Field>
              <div className="flex items-end pb-1">
                <Toggle
                  checked={Boolean(current.paidAdaptiveToPlayerRating)}
                  disabled={!writable}
                  onChange={(v) => setForm((p) => ({ ...p, paidAdaptiveToPlayerRating: v }))}
                  label="Adaptive to player Elo"
                />
              </div>
            </div>
          </div>

          {mergedPaidPolicy && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-700 dark:bg-slate-800/30">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Shield size={16} className="text-indigo-600 dark:text-indigo-300" />
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                    Coin Duel Guardrails (`duels.paid` · v{paidPolicyRow?.version ?? 0})
                  </h3>
                </div>
                {writable && (
                  <div className="flex items-center gap-2">
                    {paidDirty && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={savePaidPolicy.isPending}
                        onClick={() => serverPaidPolicy && setPaidForm(serverPaidPolicy)}
                      >
                        Discard
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!paidDirty || savePaidPolicy.isPending}
                      onClick={() => savePaidPolicy.mutate(mergedPaidPolicy)}
                    >
                      {savePaidPolicy.isPending ? 'Saving…' : 'Save guardrails'}
                    </Button>
                  </div>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="flex items-center">
                  <Toggle
                    checked={mergedPaidPolicy.enabled}
                    disabled={!writable}
                    onChange={(enabled) => setPaidForm((p) => ({ ...p, enabled }))}
                    label="Coin duels enabled"
                  />
                </div>
                <div className="flex items-center">
                  <Toggle
                    checked={mergedPaidPolicy.minorsAllowed}
                    disabled={!writable}
                    onChange={(minorsAllowed) => setPaidForm((p) => ({ ...p, minorsAllowed }))}
                    label="Allow minors (earned coins only)"
                  />
                </div>
                <Field label="Entry coin source">
                  <Select
                    value={mergedPaidPolicy.entrySource}
                    disabled={!writable}
                    onChange={(e) =>
                      setPaidForm((p) => ({
                        ...p,
                        entrySource: e.target.value as PaidDuelPolicy['entrySource'],
                      }))
                    }
                  >
                    <option value="ANY">ANY</option>
                    <option value="EARNED_FIRST">EARNED_FIRST</option>
                    <option value="EARNED_ONLY">EARNED_ONLY</option>
                  </Select>
                </Field>
                <Field label="Ready timeout (seconds)" hint="30–600s">
                  <DraftNumberInput
                    integer
                    min={30}
                    max={600}
                    value={mergedPaidPolicy.readySeconds}
                    disabled={!writable}
                    onCommit={(readySeconds) =>
                      setPaidForm((p) => ({ ...p, readySeconds: Math.max(30, Math.min(600, readySeconds)) }))
                    }
                  />
                </Field>
                <Field label="Wait refund timeout (min)" hint="1–120m">
                  <DraftNumberInput
                    integer
                    min={1}
                    max={120}
                    value={mergedPaidPolicy.waitMinutes}
                    disabled={!writable}
                    onCommit={(waitMinutes) =>
                      setPaidForm((p) => ({ ...p, waitMinutes: Math.max(1, Math.min(120, waitMinutes)) }))
                    }
                  />
                </Field>
                <Field label="Max active rooms / user" hint="1–5">
                  <DraftNumberInput
                    integer
                    min={1}
                    max={5}
                    value={mergedPaidPolicy.maxActiveRoomsPerUser}
                    disabled={!writable}
                    onCommit={(maxActiveRoomsPerUser) =>
                      setPaidForm((p) => ({ ...p, maxActiveRoomsPerUser: Math.max(1, Math.min(5, maxActiveRoomsPerUser)) }))
                    }
                  />
                </Field>
                <Field label="Max entries / day" hint="1–500">
                  <DraftNumberInput
                    integer
                    min={1}
                    max={500}
                    value={mergedPaidPolicy.maxEntriesPerDay}
                    disabled={!writable}
                    onCommit={(maxEntriesPerDay) =>
                      setPaidForm((p) => ({ ...p, maxEntriesPerDay: Math.max(1, Math.min(500, maxEntriesPerDay)) }))
                    }
                  />
                </Field>
                <Field label="Max staked coins / day" hint="1–1,000,000">
                  <DraftNumberInput
                    integer
                    min={1}
                    max={1_000_000}
                    value={mergedPaidPolicy.maxEntryCoinsPerDay}
                    disabled={!writable}
                    onCommit={(maxEntryCoinsPerDay) =>
                      setPaidForm((p) => ({ ...p, maxEntryCoinsPerDay: Math.max(1, Math.min(1_000_000, maxEntryCoinsPerDay)) }))
                    }
                  />
                </Field>
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
