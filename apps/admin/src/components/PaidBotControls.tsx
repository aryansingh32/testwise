import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, can } from '../lib/api';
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
  paidMaxConsecutiveWins: number;
  defaultPaidBalance: number;
}

export function PaidBotControls() {
  const qc = useQueryClient();
  const writable = can('config.write');
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['bot-config'],
    queryFn: () => api<BotConfig>('/v1/admin/duels/bot-config'),
    enabled: can('config.read'),
  });

  const [form, setForm] = useState<Partial<BotConfig>>({});
  const [savedSuccess, setSavedSuccess] = useState(false);

  useEffect(() => {
    if (!data) return;
    setForm((curr) => (Object.keys(curr).length === 0 ? data : curr));
  }, [data]);

  const save = useMutation({
    mutationFn: (patch: Partial<BotConfig>) =>
      api<BotConfig>('/v1/admin/duels/bot-config', { method: 'PATCH', json: patch }),
    onSuccess: (updated) => {
      setForm(updated);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
      void qc.invalidateQueries({ queryKey: ['bot-config'] });
      void qc.invalidateQueries({ queryKey: ['config'] });
      void qc.invalidateQueries({ queryKey: ['duel-stats'] });
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
    },
  });

  if (!can('config.read')) return null;
  if (error || isLoading) return <QueryNotice error={error} onRetry={() => void refetch()} loadingLabel="Loading bot controls…" />;
  if (!data) return null;

  const currentEnabled = form.paidEnabled ?? data.paidEnabled;
  const currentFrequency = Math.round((form.paidFrequencyPercent ?? data.paidFrequencyPercent ?? 1) * 100);
  const currentWait = form.paidWaitSecondsBeforeBot ?? data.paidWaitSecondsBeforeBot ?? 15;
  const currentMode = form.paidWinLossMode ?? data.paidWinLossMode ?? 'AUTO_TARGET';
  const currentTargetWinRate = Math.round((form.paidTargetWinRate ?? data.paidTargetWinRate ?? 0.4) * 100);

  const dirty =
    form.paidEnabled !== data.paidEnabled ||
    form.paidFrequencyPercent !== data.paidFrequencyPercent ||
    form.paidWaitSecondsBeforeBot !== data.paidWaitSecondsBeforeBot ||
    form.paidWinLossMode !== data.paidWinLossMode ||
    form.paidTargetWinRate !== data.paidTargetWinRate;

  const handleToggle = (next: boolean) => {
    setForm((prev) => ({ ...prev, paidEnabled: next }));
  };

  const handleFrequency = (pct: number) => {
    const clamped = Math.max(0, Math.min(100, pct));
    setForm((prev) => ({ ...prev, paidFrequencyPercent: clamped / 100 }));
  };

  const handleWait = (sec: number) => {
    const clamped = Math.max(3, Math.min(120, sec));
    setForm((prev) => ({ ...prev, paidWaitSecondsBeforeBot: clamped }));
  };

  return (
    <Card
      title={
        <div className="flex items-center gap-2">
          <Bot size={18} className="text-violet-600" />
          <span>Paid duel bots control</span>
          <Badge tone={currentEnabled ? 'green' : 'gray'}>
            {currentEnabled ? 'Bots active in paid duels' : 'Bots turned off'}
          </Badge>
        </div>
      }
      actions={
        <div className="flex items-center gap-2">
          {savedSuccess && (
            <span className="flex items-center gap-1 text-xs font-semibold text-emerald-600">
              <Check size={14} /> Saved
            </span>
          )}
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
              onClick={() => save.mutate(form)}
            >
              {save.isPending ? 'Saving…' : 'Save bot settings'}
            </Button>
          )}
        </div>
      }
    >
      <p className="-mt-1 mb-4 text-xs text-gray-500">
        Control whether bots participate in paid coin duels, how frequently they appear when no live users are found,
        how long a human waits before a bot can step in, and the target win/loss ratio.
      </p>

      <ErrorBox error={save.error} />

      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {/* Toggle On / Off */}
        <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-gray-900">Paid duel bots</span>
            <Toggle
              checked={currentEnabled}
              onChange={handleToggle}
              disabled={!writable}
            />
          </div>
          <p className="mt-2 text-xs text-gray-500">
            {currentEnabled
              ? 'ON: Bots fill empty rooms only when no live human opponent joins within the wait window.'
              : 'OFF: Bots will never enter paid rooms. Only live human students play.'}
          </p>
        </div>

        {/* Frequency of Appearance */}
        <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-gray-900">Appearance frequency</span>
            <span className="text-sm font-extrabold text-violet-700 tabular-nums">
              {currentFrequency}%
            </span>
          </div>
          <p className="mt-1 text-xs text-gray-500">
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
              disabled={!writable || !currentEnabled}
              onChange={(e) => handleFrequency(Number(e.target.value))}
              className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-gray-200 accent-violet-600 disabled:opacity-40"
            />
            <DraftNumberInput
              integer
              min={0}
              max={100}
              ariaLabel="Appearance frequency percentage"
              value={currentFrequency}
              disabled={!writable || !currentEnabled}
              onCommit={(pct) => handleFrequency(pct)}
              className="w-20 text-center text-xs font-bold tabular-nums"
            />
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[0, 25, 50, 75, 100].map((pct) => (
              <button
                key={pct}
                type="button"
                aria-pressed={currentFrequency === pct}
                disabled={!writable || !currentEnabled}
                onClick={() => handleFrequency(pct)}
                className={`min-h-9 flex-1 rounded-md px-1.5 py-1 text-xs font-semibold transition ${
                  currentFrequency === pct
                    ? 'bg-violet-600 text-white'
                    : 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-100 disabled:opacity-40'
                }`}
              >
                {pct}%
              </button>
            ))}
          </div>
        </div>

        {/* Wait threshold */}
        <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-gray-900">Wait before bot</span>
            <span className="text-sm font-extrabold text-gray-700 tabular-nums">
              {currentWait}s
            </span>
          </div>
          <p className="mt-1 text-xs text-gray-500">
            How many seconds a student waits for a live opponent before a bot is allowed to fill in.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <DraftNumberInput
              integer
              min={3}
              max={120}
              ariaLabel="Wait seconds before bot enters"
              value={currentWait}
              disabled={!writable || !currentEnabled}
              onCommit={(sec) => handleWait(sec)}
              className="text-xs font-bold"
            />
            <span className="text-xs text-gray-500">seconds</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[5, 10, 15, 30].map((sec) => (
              <button
                key={sec}
                type="button"
                aria-pressed={currentWait === sec}
                disabled={!writable || !currentEnabled}
                onClick={() => handleWait(sec)}
                className={`min-h-9 flex-1 rounded-md px-1.5 py-1 text-xs font-semibold transition ${
                  currentWait === sec
                    ? 'bg-brand-500 text-ink'
                    : 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-100 disabled:opacity-40'
                }`}
              >
                {sec}s
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Advanced Win/Loss steering row */}
      {currentEnabled && (
        <div className="mt-4 grid gap-4 border-t border-gray-100 pt-3 sm:grid-cols-2">
          <Field
            label="Win/loss target mode"
            hint="AUTO_TARGET steers bot accuracy to maintain a target win rate; FORCE_HUMAN_WIN guarantees user victory"
          >
            <Select
              value={currentMode}
              disabled={!writable}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  paidWinLossMode: e.target.value as BotConfig['paidWinLossMode'],
                }))
              }
            >
              <option value="AUTO_TARGET">AUTO_TARGET – Balance to target student win rate</option>
              <option value="FORCE_HUMAN_WIN">FORCE_HUMAN_WIN – Always let human win (close game)</option>
              <option value="FORCE_BOT_WIN">FORCE_BOT_WIN – Bot plays at max skill to win</option>
              <option value="SKILL_ONLY">SKILL_ONLY – Natural skill without target steering</option>
            </Select>
          </Field>

          {currentMode === 'AUTO_TARGET' && (
            <Field
              label="Bot target win rate (%)"
              hint={`Currently ${100 - currentTargetWinRate}% student wins vs ${currentTargetWinRate}% bot wins (range 10–90%)`}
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
                className="w-28 text-center font-bold tabular-nums"
              />
            </Field>
          )}
        </div>
      )}
    </Card>
  );
}

