import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge, Button, Card, Empty, fmtDate, Modal, PageHeader, Pager, QueryNotice, SearchBar, Select, Table } from '../components/ui';
import { api } from '../lib/api';
import { formatDiagnosticsBundle, summarizeDiagnostics, useDiagnosticsSnapshot } from '../lib/diagnostics-react';

interface AuditRow {
  id: string;
  actorType: string;
  actorId: string | null;
  actor: { name: string; email: string } | null;
  action: string;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  meta: unknown;
  ip: string | null;
  createdAt: string;
}

const ENTITIES = [
  '',
  'SystemError',
  'ClientDiagnostic',
  'AppConfig',
  'AdminUser',
  'User',
  'Question',
  'ImportBatch',
  'Test',
  'TestSeries',
  'Coupon',
  'Tournament',
  'ResultVersion',
  'ProctorSession',
  'Attempt',
  'BannedDevice',
  'Order',
  'Refund',
  'Redemption',
  'DuelRoom',
  'DuelOffer',
  'BotPersona',
  'Banner',
  'HomeSection',
  'SupportTicket',
  'Faq',
  'NotificationCampaign',
  'NotificationTemplate',
  'CoinPack',
  'RewardItem',
  'Exam',
  'Subject',
  'Topic',
];

export function AuditPage() {
  const [entityType, setEntityType] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<AuditRow | null>(null);
  const [copiedDiag, setCopiedDiag] = useState(false);
  const diagEntries = useDiagnosticsSnapshot();
  const diagSummary = summarizeDiagnostics(diagEntries);

  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['audit', entityType, q, page],
    queryFn: () =>
      api<{ items: AuditRow[]; total: number; page: number; pageSize: number }>(
        `/v1/admin/audit?${new URLSearchParams({
          ...(entityType && { entityType }),
          ...(q && { q }),
          page: String(page),
          pageSize: '30',
        })}`,
      ),
  });

  return (
    <>
      <PageHeader
        title="Audit log & diagnostics"
        subtitle="Append-only record of every admin, client diagnostic, system and sign-up action."
        actions={
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              void navigator.clipboard?.writeText(formatDiagnosticsBundle({ page: 'Audit' })).catch(() => undefined);
              setCopiedDiag(true);
            }}
          >
            {copiedDiag ? 'Copied client debug bundle' : `Copy client debug bundle (${diagSummary.errorCount} err · p95 ${diagSummary.p95Ms}ms)`}
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select
          aria-label="Filter by entity type"
          value={entityType}
          onChange={(e) => {
            setEntityType(e.target.value);
            setPage(1);
          }}
          className="max-w-xs"
        >
          {ENTITIES.map((e) => (
            <option key={e} value={e}>
              {e === 'SystemError' ? 'Server errors' : e === 'ClientDiagnostic' ? 'Client diagnostics' : e || 'All entities'}
            </option>
          ))}
        </Select>
        <SearchBar
          value={q}
          placeholder="Search action or entity ID"
          ariaLabel="Search audit actions or entity IDs"
          className="flex-1 min-w-[240px]"
          onSubmit={(next) => {
            setQ(next);
            setPage(1);
          }}
        />
      </div>

      {error || isLoading ? (
        <QueryNotice error={error} onRetry={() => void refetch()} loadingLabel="Loading audit log…" />
      ) : !data?.items.length ? (
        <Empty>No audit entries match this filter.</Empty>
      ) : (
        <>
          <Table head={['When', 'Who', 'Action', 'Entity', '']}>
            {data.items.map((a) => (
              <tr key={a.id}>
                <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-500">{fmtDate(a.createdAt)}</td>
                <td className="px-4 py-3 text-xs">
                  {a.actor ? a.actor.name : <Badge tone={a.actorType === 'SYSTEM' ? 'amber' : 'gray'}>{a.actorType}</Badge>}
                  {a.ip && <span className="block text-gray-500">{a.ip}</span>}
                </td>
                <td className="px-4 py-3 font-mono text-xs">{a.action}</td>
                <td className="px-4 py-3 text-xs">
                  {a.entityType}
                  {a.entityId && <span className="block break-all text-gray-500">{a.entityId}</span>}
                </td>
                <td className="px-4 py-3 text-right">
                  {(a.before != null || a.after != null || a.meta != null) && (
                    <Button size="sm" variant="ghost" onClick={() => setOpen(a)}>
                      Details
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </Table>
          <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}

      {diagEntries.length > 0 && (
        <Card title="Recent Browser API & Error Telemetry (Current Session)" className="mt-6">
          <Table head={['When', 'Kind', 'Endpoint / Action', 'Status', 'Message']}>
            {diagEntries.slice(-15).reverse().map((d) => (
              <tr key={d.id}>
                <td className="px-4 py-2 whitespace-nowrap text-xs text-gray-500">{fmtDate(d.ts)}</td>
                <td className="px-4 py-2">
                  <Badge tone={d.kind === 'api' ? 'green' : d.kind === 'config_conflict' ? 'amber' : 'red'}>{d.kind}</Badge>
                </td>
                <td className="px-4 py-2 font-mono text-xs">{d.path ?? d.action ?? d.route}</td>
                <td className="px-4 py-2 font-mono text-xs">{d.status ?? '—'} {d.durationMs ? `(${d.durationMs}ms)` : ''}</td>
                <td className="px-4 py-2 text-xs">{d.message}</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      {open && (
        <Modal open onClose={() => setOpen(null)} title={open.action} wide>
          <div className="grid min-w-0 gap-4 md:grid-cols-2">
            {(['before', 'after'] as const).map((k) => (
              <div key={k} className="min-w-0">
                <p className="mb-1 text-xs font-bold uppercase text-gray-500">{k}</p>
                <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-gray-50 p-3 text-[11px]">{open[k] == null ? '—' : JSON.stringify(open[k], null, 2)}</pre>
              </div>
            ))}
          </div>
          {open.meta != null && (
            <pre className="mt-4 max-h-96 max-w-full overflow-auto whitespace-pre-wrap break-words rounded-xl bg-gray-50 p-3 text-[11px]">
              {JSON.stringify(open.meta, null, 2)}
            </pre>
          )}
        </Modal>
      )}
    </>
  );
}
