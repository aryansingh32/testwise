import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DUEL_TEAM_SIZES,
  formatRupees,
  type DuelTeamSize,
  type TournamentCardDto,
  type TournamentFormat,
  type TournamentStatus,
} from '@testwise/shared';
import { LayoutGrid, List, Plus, Trophy } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  Badge,
  Button,
  Empty,
  ErrorBox,
  Field,
  fmtDate,
  Modal,
  PageHeader,
  QueryNotice,
  SearchBar,
  Select,
  statusTone,
  Table,
  Textarea,
} from '../components/ui';
import { api, can } from '../lib/api';

const FORMAT_OPTIONS: { value: '' | TournamentFormat; label: string }[] = [
  { value: '', label: 'All formats' },
  { value: 'MASS', label: 'MASS' },
  { value: 'KNOCKOUT', label: 'KNOCKOUT' },
  { value: 'LEAGUE', label: 'LEAGUE' },
  { value: 'DUEL', label: 'DUEL' },
];

const STATUS_OPTIONS: TournamentStatus[] = [
  'DRAFT',
  'SCHEDULED',
  'REG_OPEN',
  'REG_CLOSED',
  'LIVE',
  'IN_REVIEW',
  'FINAL',
  'REWARDS_APPROVED',
  'CLOSED',
  'CANCELLED',
];

export function TournamentsPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [teamSizeFilter, setTeamSizeFilter] = useState<'ALL' | DuelTeamSize>('ALL');
  const [formatFilter, setFormatFilter] = useState<'' | TournamentFormat>('');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkNotice, setBulkNotice] = useState<string>('');
  const [cancelModal, setCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const writable = can('tournament.write');

  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['tournaments', status, q],
    queryFn: () =>
      api<TournamentCardDto[]>(
        `/v1/admin/tournaments?${new URLSearchParams({ ...(status && { status }), ...(q && { q }) })}`,
      ),
  });

  const filtered = useMemo(() => {
    const list = data ?? [];
    return list.filter((t) => {
      if (teamSizeFilter !== 'ALL' && t.teamSize !== teamSizeFilter) return false;
      if (formatFilter && t.format !== formatFilter) return false;
      return true;
    });
  }, [data, teamSizeFilter, formatFilter]);

  const bulkStatus = useMutation({
    mutationFn: (body: { ids: string[]; to: TournamentStatus; reason?: string }) =>
      api<{ updated?: number; count?: number; skipped?: number }>('/v1/admin/tournaments/bulk-status', {
        method: 'POST',
        json: body,
      }),
    onSuccess: (res, vars) => {
      const updated = res?.updated ?? res?.count ?? vars.ids.length;
      const skipped = res?.skipped ? ` (${res.skipped} skipped)` : '';
      setBulkNotice(`Transitioned ${updated} tournament${updated === 1 ? '' : 's'} to ${vars.to.replace('_', ' ')}${skipped}.`);
      setSelected(new Set());
      setCancelModal(false);
      setCancelReason('');
      void qc.invalidateQueries({ queryKey: ['tournaments'] });
    },
  });

  const visibleIds = useMemo(() => filtered.map((t) => t.id), [filtered]);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllVisible = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const id of visibleIds) next.delete(id);
      } else {
        for (const id of visibleIds) next.add(id);
      }
      return next;
    });
  };

  const runBulkTransition = (to: TournamentStatus, reason?: string) => {
    if (selected.size === 0) return;
    setBulkNotice('');
    bulkStatus.mutate({
      ids: [...selected],
      to,
      ...(reason ? { reason } : {}),
    });
  };

  return (
    <>
      <PageHeader
        title="Tournaments"
        subtitle="Create, schedule and run Test Wars. Registration opens and closes automatically at the configured times."
        actions={
          can('tournament.write') && (
            <Link
              to="/tournaments/new"
              className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-ink hover:bg-brand-600"
            >
              <Plus size={16} /> New tournament
            </Link>
          )
        }
      />

      {/* Filter & View Bar */}
      <div className="mb-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <SearchBar
            value={q}
            placeholder="Search title or slug"
            ariaLabel="Search tournaments"
            className="min-w-[220px] flex-1 max-w-md"
            onSubmit={setQ}
          />
          <Select
            aria-label="Filter tournaments by status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="max-w-[190px]"
          >
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s.replace('_', ' ')}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Filter tournaments by format"
            value={formatFilter}
            onChange={(e) => setFormatFilter(e.target.value as '' | TournamentFormat)}
            className="max-w-[170px]"
          >
            {FORMAT_OPTIONS.map((opt) => (
              <option key={opt.value || 'ALL'} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>

          <div
            className="ml-auto inline-flex items-center rounded-xl border border-gray-200 bg-white p-1"
            role="group"
            aria-label="View mode"
          >
            <button
              type="button"
              aria-label="List view"
              aria-pressed={viewMode === 'list'}
              onClick={() => setViewMode('list')}
              className={`inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg px-2.5 text-xs font-semibold ${
                viewMode === 'list' ? 'bg-ink text-white dark:bg-brand-500 dark:text-slate-950' : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <List size={15} />
            </button>
            <button
              type="button"
              aria-label="Grid view"
              aria-pressed={viewMode === 'grid'}
              onClick={() => setViewMode('grid')}
              className={`inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg px-2.5 text-xs font-semibold ${
                viewMode === 'grid' ? 'bg-ink text-white dark:bg-brand-500 dark:text-slate-950' : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <LayoutGrid size={15} />
            </button>
          </div>
        </div>

        {/* Team Size Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter tournaments by team size">
            <span className="mr-1 text-xs font-semibold text-gray-500">Team Size:</span>
            {(['ALL', ...DUEL_TEAM_SIZES] as const).map((size) => {
              const active = teamSizeFilter === size;
              return (
                <button
                  key={size}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTeamSizeFilter(size)}
                  className={`min-h-8 rounded-lg px-3 py-1 text-xs font-bold transition-colors ${
                    active
                      ? 'bg-ink text-white dark:bg-brand-500 dark:text-slate-950'
                      : 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  {size === 'ALL' ? 'All' : size}
                </button>
              );
            })}
          </div>
          {data && (
            <span className="text-xs text-gray-500 tabular-nums">
              Showing {filtered.length} of {data.length} tournaments
            </span>
          )}
        </div>
      </div>

      {/* Bulk Transition Bar */}
      {writable && selected.size > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-brand-50 p-3 text-sm">
          <span className="font-bold tabular-nums">{selected.size} selected</span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setSelected(new Set())}
            disabled={bulkStatus.isPending}
          >
            Clear
          </Button>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              disabled={bulkStatus.isPending}
              onClick={() => runBulkTransition('SCHEDULED')}
            >
              Publish (Schedule)
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={bulkStatus.isPending}
              onClick={() => runBulkTransition('REG_OPEN')}
            >
              Open Registration
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={bulkStatus.isPending}
              onClick={() => runBulkTransition('REG_CLOSED')}
            >
              Close Registration
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={bulkStatus.isPending}
              onClick={() => runBulkTransition('LIVE')}
            >
              Go Live
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={bulkStatus.isPending}
              onClick={() => {
                bulkStatus.reset();
                setCancelReason('');
                setCancelModal(true);
              }}
            >
              Cancel Selected
            </Button>
          </div>
        </div>
      )}

      {bulkNotice && (
        <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
          {bulkNotice}
        </p>
      )}
      <div className="mb-3">
        <ErrorBox error={bulkStatus.error} />
      </div>

      {error || isLoading ? (
        <QueryNotice error={error} onRetry={() => void refetch()} loadingLabel="Loading tournaments…" />
      ) : !filtered.length ? (
        <Empty>{data?.length ? 'No tournaments match the selected filters.' : 'No tournaments yet.'}</Empty>
      ) : viewMode === 'list' ? (
        <Table
          head={[
            writable ? (
              <input
                type="checkbox"
                aria-label="Select all visible tournaments"
                checked={allVisibleSelected}
                onChange={toggleAllVisible}
              />
            ) : null,
            'Tournament',
            'Status',
            'Starts',
            'Entry',
            'Registered',
            'Reward',
            '',
          ].filter((x) => x !== null)}
        >
          {filtered.map((t) => (
            <tr key={t.id} className="hover:bg-gray-50">
              {writable && (
                <td className="px-4 py-3">
                  <input
                    type="checkbox"
                    aria-label={`Select ${t.titleEn}`}
                    checked={selected.has(t.id)}
                    onChange={() => toggleOne(t.id)}
                  />
                </td>
              )}
              <td className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <span className="h-9 w-9 shrink-0 rounded-xl" style={{ background: t.bannerColor }} />
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link to={`/tournaments/${t.id}`} className="font-semibold hover:underline">
                        {t.titleEn}
                      </Link>
                      {t.featured && <Badge tone="amber">featured</Badge>}
                      {t.teamSize && <Badge tone="blue">{t.teamSize}</Badge>}
                      {(t.roomCount ?? 0) > 1 && (
                        <Badge tone="violet">{t.roomCount} rooms</Badge>
                      )}
                      {t.roomCount === 1 && t.teamSize && (
                        <Badge tone="gray">1 room</Badge>
                      )}
                      {t.refundOnTie && <Badge tone="green">Refund on tie</Badge>}
                    </div>
                    <p className="text-xs text-gray-500">
                      {t.exam?.nameEn ?? 'All exams'} · {t.format} · {t.questionCount} Qs / {t.durationMinutes} min
                    </p>
                  </div>
                </div>
              </td>
              <td className="px-4 py-3">
                <Badge tone={statusTone(t.status)}>{t.status.replace('_', ' ')}</Badge>
              </td>
              <td className="px-4 py-3 text-xs text-gray-600">{fmtDate(t.startsAt)}</td>
              <td className="px-4 py-3 text-xs">
                {t.entryMode === 'FREE' ? 'Free' : formatRupees(t.entryFeePaise)}
              </td>
              <td className="px-4 py-3 text-xs tabular-nums">
                {t.participantCount} / {t.maxParticipants}
              </td>
              <td className="px-4 py-3 text-xs">
                {t.prizePoolPaise ? formatRupees(t.prizePoolPaise) : t.topRewardEn ?? t.rewardType}
              </td>
              <td className="px-4 py-3 text-right">
                <Link
                  to={`/tournaments/${t.id}/results`}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-100 hover:text-ink"
                >
                  <Trophy size={13} /> Results
                </Link>
              </td>
            </tr>
          ))}
        </Table>
      ) : (
        <div className="space-y-3">
          {writable && (
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-600">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleAllVisible}
              />
              Select all visible ({filtered.length})
            </label>
          )}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filtered.map((t) => (
              <div
                key={t.id}
                className="flex flex-col justify-between rounded-2xl border border-gray-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md"
              >
                <div>
                  <div className="mb-3 flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {writable && (
                        <input
                          type="checkbox"
                          className="mt-1"
                          aria-label={`Select ${t.titleEn}`}
                          checked={selected.has(t.id)}
                          onChange={() => toggleOne(t.id)}
                        />
                      )}
                      <span
                        className="mt-0.5 h-8 w-8 shrink-0 rounded-lg"
                        style={{ background: t.bannerColor }}
                      />
                      <div className="min-w-0">
                        <Link to={`/tournaments/${t.id}`} className="block truncate font-bold text-sm hover:underline">
                          {t.titleEn}
                        </Link>
                        <p className="text-xs text-gray-500">
                          {t.exam?.nameEn ?? 'All exams'} · {t.format}
                        </p>
                      </div>
                    </div>
                    <Badge tone={statusTone(t.status)}>{t.status.replace('_', ' ')}</Badge>
                  </div>

                  <div className="mb-3 flex flex-wrap gap-1.5">
                    {t.featured && <Badge tone="amber">featured</Badge>}
                    {t.teamSize && <Badge tone="blue">{t.teamSize}</Badge>}
                    {t.roomCount != null && t.roomCount > 0 && (
                      <Badge tone={t.roomCount > 1 ? 'violet' : 'gray'}>
                        {t.roomCount} {t.roomCount === 1 ? 'room' : 'rooms'}
                      </Badge>
                    )}
                    {t.refundOnTie && <Badge tone="green">Refund on tie</Badge>}
                  </div>

                  <dl className="space-y-1.5 text-xs">
                    <div className="flex justify-between gap-2">
                      <dt className="text-gray-500">Starts</dt>
                      <dd className="font-medium">{fmtDate(t.startsAt)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-gray-500">Paper</dt>
                      <dd className="font-medium tabular-nums">
                        {t.questionCount} Qs / {t.durationMinutes} min
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-gray-500">Entry</dt>
                      <dd className="font-semibold tabular-nums">
                        {t.entryMode === 'FREE' ? 'Free' : formatRupees(t.entryFeePaise)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-gray-500">Registered</dt>
                      <dd className="font-semibold tabular-nums">
                        {t.participantCount} / {t.maxParticipants}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-gray-500">Reward</dt>
                      <dd className="font-semibold text-emerald-700 tabular-nums">
                        {t.prizePoolPaise ? formatRupees(t.prizePoolPaise) : t.topRewardEn ?? t.rewardType}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-gray-100 pt-3">
                  <Link
                    to={`/tournaments/${t.id}`}
                    className="text-xs font-semibold text-brand-700 hover:underline"
                  >
                    Open editor
                  </Link>
                  <Link
                    to={`/tournaments/${t.id}/results`}
                    className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-semibold text-ink hover:bg-gray-50"
                  >
                    <Trophy size={12} /> Results
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <Modal
        open={cancelModal}
        onClose={() => {
          setCancelModal(false);
          bulkStatus.reset();
        }}
        title={`Cancel ${selected.size} selected tournament${selected.size === 1 ? '' : 's'}`}
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Registered students will be notified and entry fees refunded according to tournament policy.
          </p>
          <Field label="Reason for cancellation">
            <Textarea
              rows={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="e.g. Rescheduling batch due to technical maintenance."
            />
          </Field>
          <ErrorBox error={bulkStatus.error} />
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              disabled={bulkStatus.isPending}
              onClick={() => setCancelModal(false)}
            >
              Keep tournaments
            </Button>
            <Button
              variant="danger"
              disabled={cancelReason.trim().length < 3 || bulkStatus.isPending}
              onClick={() => runBulkTransition('CANCELLED', cancelReason.trim())}
            >
              {bulkStatus.isPending ? 'Cancelling…' : 'Cancel selected'}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
