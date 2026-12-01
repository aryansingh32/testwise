import { useQuery } from '@tanstack/react-query';
import { formatRupees, type TournamentCardDto } from '@testwise/shared';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Badge, Empty, fmtDate, PageHeader, QueryNotice, SearchBar, Select, statusTone, Table } from '../components/ui';
import { api, can } from '../lib/api';

export function TournamentsPage() {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['tournaments', status, q],
    queryFn: () => api<TournamentCardDto[]>(`/v1/admin/tournaments?${new URLSearchParams({ ...(status && { status }), ...(q && { q }) })}`),
  });
  return (
    <>
      <PageHeader
        title="Tournaments"
        subtitle="Create, schedule and run Test Wars. Registration opens and closes automatically at the configured times."
        actions={
          can('tournament.write') && (
            <Link to="/tournaments/new" className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-ink hover:bg-brand-600">
              <Plus size={16} /> New tournament
            </Link>
          )
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchBar value={q} placeholder="Search title or slug" ariaLabel="Search tournaments" className="min-w-[220px] flex-1 max-w-md" onSubmit={setQ} />
        <Select aria-label="Filter tournaments by status" value={status} onChange={(e) => setStatus(e.target.value)} className="max-w-[200px]">
          <option value="">All statuses</option>
          {['DRAFT', 'SCHEDULED', 'REG_OPEN', 'REG_CLOSED', 'LIVE', 'IN_REVIEW', 'FINAL', 'CLOSED', 'CANCELLED'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
        </Select>
      </div>
      {error || isLoading ? (
        <QueryNotice error={error} onRetry={() => void refetch()} loadingLabel="Loading tournaments…" />
      ) : !data?.length ? (
        <Empty>No tournaments yet.</Empty>
      ) : (
        <Table head={['Tournament', 'Status', 'Starts', 'Entry', 'Registered', 'Reward']}>
          {data.map((t) => (
            <tr key={t.id} className="hover:bg-gray-50">
              <td className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <span className="h-9 w-9 shrink-0 rounded-xl" style={{ background: t.bannerColor }} />
                  <div>
                    <Link to={`/tournaments/${t.id}`} className="font-semibold hover:underline">{t.titleEn}</Link> {t.featured && <Badge tone="amber">featured</Badge>}
                    <p className="text-xs text-gray-500">{t.exam?.nameEn ?? 'All exams'} · {t.format} · {t.questionCount} Qs / {t.durationMinutes} min</p>
                  </div>
                </div>
              </td>
              <td className="px-4 py-3"><Badge tone={statusTone(t.status)}>{t.status.replace('_', ' ')}</Badge></td>
              <td className="px-4 py-3 text-xs text-gray-600">{fmtDate(t.startsAt)}</td>
              <td className="px-4 py-3 text-xs">{t.entryMode === 'FREE' ? 'Free' : formatRupees(t.entryFeePaise)}</td>
              <td className="px-4 py-3 text-xs tabular-nums">{t.participantCount} / {t.maxParticipants}</td>
              <td className="px-4 py-3 text-xs">{t.prizePoolPaise ? formatRupees(t.prizePoolPaise) : t.topRewardEn ?? t.rewardType}</td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
