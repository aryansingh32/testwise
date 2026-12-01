import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Badge, Empty, fmtDate, PageHeader, QueryNotice, SearchBar, Select, statusTone, Table } from '../components/ui';
import { api, can } from '../lib/api';

interface TestRow {
  id: string;
  titleEn: string;
  kind: string;
  status: string;
  durationMinutes: number;
  updatedAt: string;
  exam: { nameEn: string } | null;
  _count: { questions: number; attempts: number };
}

export function TestsPage() {
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState('');
  const [q, setQ] = useState('');
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['tests', status, kind, q],
    queryFn: () => api<TestRow[]>(`/v1/admin/tests?${new URLSearchParams({ ...(status && { status }), ...(kind && { kind }), ...(q && { q }) })}`),
  });
  return (
    <>
      <PageHeader
        title="Tests"
        subtitle="Papers built from approved questions. Use them in test series (practice) or attach them to tournaments."
        actions={
          can('content.write') && (
            <Link to="/tests/new" className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-ink hover:bg-brand-600">
              <Plus size={16} /> New test
            </Link>
          )
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchBar value={q} placeholder="Search title" ariaLabel="Search tests by title" className="min-w-[220px] flex-1 max-w-md" onSubmit={setQ} />
        <Select aria-label="Filter tests by status" value={status} onChange={(e) => setStatus(e.target.value)} className="max-w-[180px]">
          <option value="">All statuses</option>
          {['DRAFT', 'PUBLISHED', 'ARCHIVED'].map((s) => <option key={s}>{s}</option>)}
        </Select>
        <Select aria-label="Filter tests by kind" value={kind} onChange={(e) => setKind(e.target.value)} className="max-w-[200px]">
          <option value="">All kinds</option>
          {['MOCK', 'SECTIONAL', 'PRACTICE', 'PREVIOUS_YEAR', 'TOURNAMENT'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
        </Select>
      </div>
      {error || isLoading ? (
        <QueryNotice error={error} onRetry={() => void refetch()} loadingLabel="Loading tests…" />
      ) : !data?.length ? (
        <Empty>No tests yet. Build one from your approved questions.</Empty>
      ) : (
        <Table head={['Test', 'Kind', 'Status', 'Questions', 'Attempts', 'Updated']}>
          {data.map((t) => (
            <tr key={t.id} className="hover:bg-gray-50">
              <td className="px-4 py-3">
                <Link to={`/tests/${t.id}`} className="font-semibold hover:underline">{t.titleEn}</Link>
                <p className="text-xs text-gray-500">{t.exam?.nameEn ?? 'Any exam'} · {t.durationMinutes} min</p>
              </td>
              <td className="px-4 py-3 text-xs">{t.kind.replace('_', ' ')}</td>
              <td className="px-4 py-3"><Badge tone={statusTone(t.status === 'PUBLISHED' ? 'APPROVED' : t.status === 'ARCHIVED' ? 'RETIRED' : 'DRAFT')}>{t.status}</Badge></td>
              <td className="px-4 py-3 text-xs tabular-nums">{t._count.questions}</td>
              <td className="px-4 py-3 text-xs tabular-nums">{t._count.attempts}</td>
              <td className="px-4 py-3 text-xs text-gray-500">{fmtDate(t.updatedAt)}</td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
