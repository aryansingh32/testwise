import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Eye,
  FileCheck2,
  RefreshCw,
  RotateCcw,
  Shield,
} from 'lucide-react';
import { api, can } from '../lib/api';
import {
  Badge,
  Button,
  Card,
  cx,
  Empty,
  ErrorBox,
  Field,
  Input,
  Modal,
  PageHeader,
  Pager,
  QueryNotice,
  Select,
  TabBar,
  Table,
  Textarea,
} from '../components/ui';
import { MetricGrid, MetricWidget, type MetricStatus } from '../components/MetricWidget';

interface ProviderHealth {
  name: string;
  type: 'MOCK' | 'RAZORPAY' | 'PAYTM' | 'MANUAL_UPI';
  status: 'healthy' | 'degraded' | 'down' | 'maintenance';
  latencyMs: number;
  successRate: number;
  lastCheck: string;
  error?: string;
  capabilities: string[];
  limits: { daily: number; perTransaction: number };
}

interface Settlement {
  id: string;
  provider: string;
  periodStart: string;
  periodEnd: string;
  grossAmountPaise: number | string;
  feesPaise: number | string;
  netAmountPaise: number | string;
  currency: string;
  status: 'pending' | 'processing' | 'settled' | 'failed' | 'disputed';
  providerSettlementId?: string | null;
  bankReference?: string | null;
  settledAt?: string | null;
  createdAt: string;
  matched?: boolean;
  orderCount?: number;
}

interface Chargeback {
  id: string;
  orderId: string;
  provider: string;
  providerChargebackId: string;
  amountPaise: number | string;
  currency: string;
  reason: string;
  reasonCode: string;
  status: 'received' | 'contested' | 'evidence_submitted' | 'won' | 'lost' | 'resolved' | 'expired';
  evidenceDeadline: string;
  evidenceSubmittedAt?: string | null;
  evidence?: Record<string, unknown> | null;
  resolvedAt?: string | null;
  netImpactPaise: number | string;
  createdAt: string;
  updatedAt: string;
}

interface RefundApproval {
  level?: number;
  approver: string;
  approved: boolean;
  notes?: string;
  timestamp: string;
}

interface RefundWorkflow {
  id: string;
  orderId: string;
  userId: string;
  amountPaise: number | string;
  reason: string;
  status: 'requested' | 'under_review' | 'approved' | 'rejected' | 'processing' | 'completed' | 'failed';
  requestedBy: string;
  requestedAt: string;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  reviewNotes?: string | null;
  approvalChain: RefundApproval[];
  processedAt?: string | null;
  providerRefundId?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface PCIComplianceCheck {
  id: string;
  requirement: string;
  description: string;
  status: 'compliant' | 'non_compliant' | 'pending' | 'not_applicable' | 'in_progress';
  evidence?: string | null;
  lastVerified: string;
  verifiedBy: string;
  nextReview: string;
}

interface PaymentAnalytics {
  totalVolumePaise: number | string;
  totalTransactions: number;
  paidTransactions: number;
  successRate: number;
  avgOrderValuePaise: number | string;
  refundRate: number;
  chargebackRate: number;
  byProvider: Array<{
    provider: string;
    count: number;
    volumePaise: number | string;
  }>;
}

interface PagedResponse<T> {
  items: T[];
  total: number;
}

const PAGE_SIZE = 20;

const toSafeNumber = (val: number | string | bigint | null | undefined): number => {
  if (val === null || val === undefined) return 0;
  const parsed = typeof val === 'bigint' ? Number(val) : Number(val);
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatPaiseCompact = (paise: number | string | bigint | null | undefined): string => {
  const num = toSafeNumber(paise);
  const sign = num < 0 ? '-' : '';
  const rupees = Math.abs(num) / 100;
  if (rupees >= 1e7) return `${sign}₹${(rupees / 1e7).toFixed(2)}Cr`;
  if (rupees >= 1e5) return `${sign}₹${(rupees / 1e5).toFixed(2)}L`;
  if (rupees >= 1e3) return `${sign}₹${(rupees / 1e3).toFixed(1)}K`;
  return `${sign}₹${rupees.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
};

const formatRupeesExact = (paise: number | string | bigint | null | undefined): string => {
  const rupees = toSafeNumber(paise) / 100;
  return `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

function providerMetricStatus(status: ProviderHealth['status']): MetricStatus {
  if (status === 'healthy') return 'ok';
  if (status === 'degraded' || status === 'maintenance') return 'warning';
  return 'critical';
}

function settlementTone(status: Settlement['status']) {
  if (status === 'settled') return 'green';
  if (status === 'failed' || status === 'disputed') return 'red';
  if (status === 'processing') return 'amber';
  return 'blue';
}

function chargebackTone(status: Chargeback['status']) {
  if (status === 'won' || status === 'resolved') return 'green';
  if (status === 'lost') return 'red';
  if (status === 'contested' || status === 'evidence_submitted') return 'amber';
  return 'blue';
}

function refundTone(status: RefundWorkflow['status']) {
  if (status === 'completed') return 'green';
  if (status === 'rejected' || status === 'failed') return 'red';
  if (status === 'approved') return 'indigo';
  if (status === 'under_review' || status === 'processing') return 'amber';
  return 'blue';
}

function pciTone(status: PCIComplianceCheck['status']) {
  if (status === 'compliant') return 'green';
  if (status === 'non_compliant') return 'red';
  if (status === 'pending' || status === 'in_progress') return 'amber';
  return 'gray';
}

export function PaymentOperations() {
  const queryClient = useQueryClient();
  const canWrite = can('payments.write');

  const [activeTab, setActiveTab] = useState<
    'overview' | 'providers' | 'settlements' | 'chargebacks' | 'refunds' | 'pci' | 'analytics'
  >('overview');

  const [settlementFilters, setSettlementFilters] = useState({ status: '', provider: '', page: 1 });
  const [chargebackFilters, setChargebackFilters] = useState({ status: '', provider: '', page: 1 });
  const [refundFilters, setRefundFilters] = useState({ status: '', page: 1 });

  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);

  // Modals
  const [selectedChargeback, setSelectedChargeback] = useState<Chargeback | null>(null);
  const [cbTargetStatus, setCbTargetStatus] = useState<'evidence_submitted' | 'won' | 'lost' | 'resolved'>('evidence_submitted');
  const [cbEvidenceSummary, setCbEvidenceSummary] = useState('');
  const [cbEvidenceRef, setCbEvidenceRef] = useState('');
  const [cbNotes, setCbNotes] = useState('');

  const [selectedRefund, setSelectedRefund] = useState<RefundWorkflow | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [refundNotes, setRefundNotes] = useState('');

  const [selectedPci, setSelectedPci] = useState<PCIComplianceCheck | null>(null);
  const [pciStatus, setPciStatus] = useState<'compliant' | 'non_compliant' | 'pending'>('compliant');
  const [pciEvidence, setPciEvidence] = useState('');

  const clearFeedback = () => {
    setActionNotice(null);
    setActionError(null);
  };

  const buildParams = (f: { page: number; status?: string; provider?: string }) => {
    const p = new URLSearchParams();
    p.set('page', String(f.page));
    p.set('pageSize', String(PAGE_SIZE));
    if (f.status) p.set('status', f.status);
    if (f.provider) p.set('provider', f.provider);
    return p.toString();
  };

  const providersQuery = useQuery({
    queryKey: ['provider-health'],
    queryFn: () => api<ProviderHealth[]>('/v1/admin/enterprise/payments/providers/health'),
    refetchInterval: 60_000,
  });

  const analyticsQuery = useQuery({
    queryKey: ['payment-analytics'],
    queryFn: () => api<PaymentAnalytics>('/v1/admin/enterprise/payments/analytics'),
  });

  const settlementsQuery = useQuery({
    queryKey: ['settlements', settlementFilters],
    queryFn: () => api<PagedResponse<Settlement>>(`/v1/admin/enterprise/payments/settlements?${buildParams(settlementFilters)}`),
    enabled: activeTab === 'settlements' || activeTab === 'overview',
  });

  const chargebacksQuery = useQuery({
    queryKey: ['chargebacks', chargebackFilters],
    queryFn: () => api<PagedResponse<Chargeback>>(`/v1/admin/enterprise/payments/chargebacks?${buildParams(chargebackFilters)}`),
    enabled: activeTab === 'chargebacks' || activeTab === 'overview',
  });

  const refundsQuery = useQuery({
    queryKey: ['refunds', refundFilters],
    queryFn: () => api<PagedResponse<RefundWorkflow>>(`/v1/admin/enterprise/payments/refunds?${buildParams(refundFilters)}`),
    enabled: activeTab === 'refunds' || activeTab === 'overview',
  });

  const pciQuery = useQuery({
    queryKey: ['pci-compliance'],
    queryFn: () => api<PCIComplianceCheck[]>('/v1/admin/enterprise/payments/pci-compliance'),
    enabled: activeTab === 'pci' || activeTab === 'overview',
  });

  const reconcileMutation = useMutation({
    mutationFn: (id: string) =>
      api<Settlement & { matched: boolean; orderCount: number }>(`/v1/admin/enterprise/payments/settlements/${id}/reconcile`, {
        method: 'POST',
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['settlements'] });
      setActionError(null);
      setActionNotice(
        `Reconciled settlement ${res.id}: ${res.matched ? 'Matched' : 'Disputed'} across ${res.orderCount} order(s) (${res.status}).`,
      );
    },
    onError: (err) => setActionError(err),
  });

  const updateChargebackMutation = useMutation({
    mutationFn: ({
      id,
      status,
      evidence,
      notes,
    }: {
      id: string;
      status: 'evidence_submitted' | 'won' | 'lost' | 'resolved';
      evidence?: Record<string, unknown>;
      notes?: string;
    }) =>
      api<Chargeback>(`/v1/admin/enterprise/payments/chargebacks/${id}`, {
        method: 'PATCH',
        json: {
          status,
          ...(evidence ? { evidence } : {}),
          ...(notes ? { notes } : {}),
        },
      }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['chargebacks'] });
      queryClient.invalidateQueries({ queryKey: ['payment-analytics'] });
      setSelectedChargeback(null);
      setActionError(null);
      setActionNotice(`Chargeback ${updated.id} updated to ${updated.status}.`);
    },
    onError: (err) => setActionError(err),
  });

  const refundActionMutation = useMutation({
    mutationFn: ({
      id,
      action,
      reason,
      notes,
    }: {
      id: string;
      action: 'review' | 'approve' | 'reject' | 'process';
      reason?: string;
      notes?: string;
    }) => {
      if (action === 'process') {
        return api<RefundWorkflow>(`/v1/admin/enterprise/payments/refunds/${id}/process`, { method: 'POST' });
      }
      return api<RefundWorkflow>(`/v1/admin/enterprise/payments/refunds/${id}`, {
        method: 'PATCH',
        json: {
          action,
          ...(reason ? { reason } : {}),
          ...(notes ? { notes } : {}),
        },
      });
    },
    onSuccess: (updated, vars) => {
      queryClient.invalidateQueries({ queryKey: ['refunds'] });
      queryClient.invalidateQueries({ queryKey: ['payment-analytics'] });
      setSelectedRefund(null);
      setActionError(null);
      setActionNotice(`Refund ${updated.id} action "${vars.action}" completed (status: ${updated.status}).`);
    },
    onError: (err) => setActionError(err),
  });

  const updatePciMutation = useMutation({
    mutationFn: ({ id, status, evidence }: { id: string; status: 'compliant' | 'non_compliant' | 'pending'; evidence?: string | null }) =>
      api<PCIComplianceCheck>(`/v1/admin/enterprise/payments/pci-compliance/${id}`, {
        method: 'PATCH',
        json: { status, evidence: evidence ?? null },
      }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['pci-compliance'] });
      setSelectedPci(null);
      setActionError(null);
      setActionNotice(`PCI requirement "${updated.requirement}" updated to ${updated.status}.`);
    },
    onError: (err) => setActionError(err),
  });

  const openChargebackModal = (cb: Chargeback) => {
    clearFeedback();
    setSelectedChargeback(cb);
    setCbTargetStatus(cb.status === 'evidence_submitted' ? 'resolved' : 'evidence_submitted');
    const ev = (cb.evidence ?? {}) as Record<string, unknown>;
    setCbEvidenceSummary(typeof ev.summary === 'string' ? ev.summary : '');
    setCbEvidenceRef(typeof ev.reference === 'string' ? ev.reference : '');
    setCbNotes(typeof ev.notes === 'string' ? ev.notes : '');
  };

  const openRefundModal = (rf: RefundWorkflow) => {
    clearFeedback();
    setSelectedRefund(rf);
    setRefundReason(rf.reason || '');
    setRefundNotes(rf.reviewNotes || '');
  };

  const openPciModal = (check: PCIComplianceCheck) => {
    clearFeedback();
    setSelectedPci(check);
    setPciStatus(
      check.status === 'non_compliant' ? 'non_compliant' : check.status === 'compliant' ? 'compliant' : 'pending',
    );
    setPciEvidence(check.evidence || '');
  };

  const tabs: { id: typeof activeTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'providers', label: 'Providers' },
    { id: 'settlements', label: 'Settlements' },
    { id: 'chargebacks', label: 'Chargebacks' },
    { id: 'refunds', label: 'Refunds' },
    { id: 'pci', label: 'PCI Compliance' },
    { id: 'analytics', label: 'Analytics' },
  ];

  const renderFeedback = () => (
    <div className="space-y-3 mb-4">
      {actionError ? <ErrorBox error={actionError} /> : null}
      {actionNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {actionNotice}
          </span>
          <button type="button" onClick={() => setActionNotice(null)} className="text-xs font-semibold underline">
            Dismiss
          </button>
        </div>
      )}
    </div>
  );

  const renderProviderChart = (analytics: PaymentAnalytics) => {
    const rows = analytics.byProvider ?? [];
    const maxVolume = Math.max(1, ...rows.map((r) => toSafeNumber(r.volumePaise)));
    const totalCount = Math.max(1, rows.reduce((s, r) => s + r.count, 0));

    if (!rows.length) {
      return <Empty>No paid transactions recorded in the last 30 days.</Empty>;
    }

    return (
      <div className="space-y-4">
        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 640 ${Math.max(120, rows.length * 52 + 24)}`}
            className="w-full max-w-3xl text-slate-700 dark:text-slate-200"
            role="img"
            aria-label="30-day payment volume by provider"
          >
            {rows.map((row, idx) => {
              const vol = toSafeNumber(row.volumePaise);
              const barWidth = Math.max(6, (vol / maxVolume) * 340);
              const sharePct = Math.round((row.count / totalCount) * 100);
              const y = 16 + idx * 52;
              return (
                <g key={row.provider} transform={`translate(0, ${y})`}>
                  <text x="0" y="18" className="fill-current text-xs font-semibold">
                    {row.provider}
                  </text>
                  <text x="0" y="34" className="fill-slate-500 dark:fill-slate-400 text-[11px] font-mono">
                    {row.count} orders ({sharePct}%)
                  </text>
                  <rect
                    x="150"
                    y="8"
                    width="340"
                    height="22"
                    rx="6"
                    className="fill-slate-100 dark:fill-slate-800"
                  />
                  <rect
                    x="150"
                    y="8"
                    width={barWidth}
                    height="22"
                    rx="6"
                    className="fill-indigo-600 dark:fill-indigo-400"
                  />
                  <text
                    x="502"
                    y="23"
                    className="fill-current font-mono text-xs font-semibold"
                  >
                    {formatPaiseCompact(vol)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <Table head={['Provider', 'Paid Orders', 'Order Share', 'Gross Volume (30d)', 'Exact Amount']}>
          {rows.map((row) => {
            const vol = toSafeNumber(row.volumePaise);
            const pct = totalCount > 0 ? ((row.count / totalCount) * 100).toFixed(1) : '0.0';
            return (
              <tr key={row.provider}>
                <td className="px-4 py-3 font-semibold">{row.provider}</td>
                <td className="px-4 py-3 font-mono">{row.count.toLocaleString()}</td>
                <td className="px-4 py-3 font-mono">{pct}%</td>
                <td className="px-4 py-3 font-mono font-semibold">{formatPaiseCompact(vol)}</td>
                <td className="px-4 py-3 font-mono text-xs text-slate-500 dark:text-slate-400">
                  {formatRupeesExact(vol)}
                </td>
              </tr>
            );
          })}
        </Table>
      </div>
    );
  };

  return (
    <>
      <TabBar
        tabs={tabs}
        value={activeTab}
        onChange={(id) => {
          clearFeedback();
          setActiveTab(id);
        }}
        label="Payment operations sections"
      />

      {renderFeedback()}

      {activeTab === 'overview' && (
        <>
          <PageHeader
            title="Payment Operations"
            subtitle="Gateway health, settlements, chargebacks, refunds, and PCI readiness"
            actions={
              <Button
                variant="secondary"
                onClick={() => {
                  providersQuery.refetch();
                  analyticsQuery.refetch();
                }}
              >
                <RefreshCw className={cx('h-4 w-4', (providersQuery.isFetching || analyticsQuery.isFetching) && 'animate-spin')} />
                Refresh
              </Button>
            }
          />

          {analyticsQuery.error && <ErrorBox error={analyticsQuery.error} />}
          {providersQuery.error && <ErrorBox error={providersQuery.error} />}

          <MetricGrid columns={4} gap={4}>
            <MetricWidget
              title="30d Paid Volume"
              value={formatPaiseCompact(analyticsQuery.data?.totalVolumePaise ?? 0)}
              subtitle={`${analyticsQuery.data?.paidTransactions ?? 0} of ${analyticsQuery.data?.totalTransactions ?? 0} orders paid`}
              status="ok"
              loading={analyticsQuery.isLoading}
            />
            <MetricWidget
              title="Checkout Success Rate"
              value={`${(analyticsQuery.data?.successRate ?? 0).toFixed(1)}%`}
              subtitle={`Avg order ${formatPaiseCompact(analyticsQuery.data?.avgOrderValuePaise ?? 0)}`}
              status={
                (analyticsQuery.data?.successRate ?? 100) >= 95
                  ? 'ok'
                  : (analyticsQuery.data?.successRate ?? 100) >= 85
                    ? 'warning'
                    : 'critical'
              }
              loading={analyticsQuery.isLoading}
            />
            <MetricWidget
              title="Refund / Chargeback Rate"
              value={`${(analyticsQuery.data?.refundRate ?? 0).toFixed(1)}%`}
              subtitle={`Chargebacks ${(analyticsQuery.data?.chargebackRate ?? 0).toFixed(2)}%`}
              status={(analyticsQuery.data?.chargebackRate ?? 0) > 1 ? 'warning' : 'ok'}
              loading={analyticsQuery.isLoading}
            />
            <MetricWidget
              title="Gateway Posture"
              value={`${providersQuery.data?.filter((p) => p.status === 'healthy').length ?? 0}/${providersQuery.data?.length ?? 0}`}
              subtitle="Healthy providers (24h)"
              status={
                providersQuery.data?.every((p) => p.status === 'healthy')
                  ? 'ok'
                  : providersQuery.data?.some((p) => p.status === 'down')
                    ? 'warning'
                    : 'ok'
              }
              loading={providersQuery.isLoading}
            />
          </MetricGrid>

          <div className="grid gap-6 mt-6 lg:grid-cols-2">
            <Card title="Provider Health (24h)">
              {providersQuery.isLoading || providersQuery.error ? (
                <QueryNotice error={providersQuery.error} onRetry={providersQuery.refetch} loadingLabel="Checking providers…" />
              ) : !providersQuery.data?.length ? (
                <Empty>No payment providers registered.</Empty>
              ) : (
                <div className="space-y-3">
                  {providersQuery.data.map((p) => (
                    <div
                      key={p.name}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 p-3 dark:border-slate-700/70"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold">{p.name}</span>
                          <Badge tone={p.status === 'healthy' ? 'green' : p.status === 'degraded' ? 'amber' : 'red'}>
                            {p.status}
                          </Badge>
                        </div>
                        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          {p.capabilities.join(', ')} · {p.latencyMs}ms
                        </div>
                      </div>
                      <div className="text-right font-mono">
                        <div className="text-sm font-bold">{p.successRate.toFixed(1)}%</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">success</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card title="Operational Queues">
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('settlements')}
                  className="rounded-xl border border-slate-200 p-4 text-left hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/60"
                >
                  <div className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">Settlements</div>
                  <div className="mt-1 font-mono text-2xl font-bold">{settlementsQuery.data?.total ?? 0}</div>
                  <div className="mt-1 text-xs text-indigo-600 dark:text-indigo-400">Reconcile batches →</div>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('chargebacks')}
                  className="rounded-xl border border-slate-200 p-4 text-left hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/60"
                >
                  <div className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">Chargebacks</div>
                  <div className="mt-1 font-mono text-2xl font-bold">{chargebacksQuery.data?.total ?? 0}</div>
                  <div className="mt-1 text-xs text-indigo-600 dark:text-indigo-400">Manage disputes →</div>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('refunds')}
                  className="rounded-xl border border-slate-200 p-4 text-left hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/60"
                >
                  <div className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">Refund Workflows</div>
                  <div className="mt-1 font-mono text-2xl font-bold">{refundsQuery.data?.total ?? 0}</div>
                  <div className="mt-1 text-xs text-indigo-600 dark:text-indigo-400">Review & process →</div>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('pci')}
                  className="rounded-xl border border-slate-200 p-4 text-left hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/60"
                >
                  <div className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">PCI Controls</div>
                  <div className="mt-1 font-mono text-2xl font-bold">{pciQuery.data?.length ?? 0}</div>
                  <div className="mt-1 text-xs text-indigo-600 dark:text-indigo-400">Verify compliance →</div>
                </button>
              </div>
            </Card>
          </div>
        </>
      )}

      {activeTab === 'providers' && (
        <>
          <PageHeader
            title="Payment Providers"
            subtitle="Live configuration, limits, and 24-hour checkout success telemetry"
            actions={
              <Button variant="secondary" onClick={() => providersQuery.refetch()}>
                <RefreshCw className={cx('h-4 w-4', providersQuery.isFetching && 'animate-spin')} /> Check Health
              </Button>
            }
          />
          {providersQuery.isLoading || providersQuery.error ? (
            <QueryNotice error={providersQuery.error} onRetry={providersQuery.refetch} loadingLabel="Checking providers…" />
          ) : !providersQuery.data?.length ? (
            <Empty>No payment providers configured.</Empty>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {providersQuery.data.map((p) => (
                <Card
                  key={p.name}
                  title={
                    <div className="flex items-center gap-2">
                      <Shield className="h-4 w-4 text-slate-400" />
                      <span>{p.name}</span>
                      <Badge tone={providerMetricStatus(p.status) === 'ok' ? 'green' : providerMetricStatus(p.status) === 'warning' ? 'amber' : 'red'}>
                        {p.status}
                      </Badge>
                    </div>
                  }
                >
                  <div className="grid grid-cols-2 gap-3 text-sm tabular-nums">
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Success Rate (24h)</div>
                      <div className="font-mono text-lg font-bold">{p.successRate.toFixed(1)}%</div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Avg Latency</div>
                      <div className="font-mono text-lg font-bold">{p.latencyMs}ms</div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Daily Limit</div>
                      <div className="font-mono font-semibold">{formatPaiseCompact(p.limits.daily)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Per Transaction</div>
                      <div className="font-mono font-semibold">{formatPaiseCompact(p.limits.perTransaction)}</div>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3 dark:border-slate-700">
                    {p.capabilities.map((cap) => (
                      <Badge key={cap} tone="indigo">
                        {cap}
                      </Badge>
                    ))}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </>
      )}

      {activeTab === 'settlements' && (
        <>
          <PageHeader
            title="Settlement Batches"
            subtitle="Compare gateway settlement reports against paid platform orders"
          />
          <Card className="mb-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Provider">
                <Select
                  value={settlementFilters.provider}
                  onChange={(e) => setSettlementFilters({ ...settlementFilters, provider: e.target.value, page: 1 })}
                >
                  <option value="">All Providers</option>
                  <option value="RAZORPAY">RAZORPAY</option>
                  <option value="PAYTM">PAYTM</option>
                  <option value="MANUAL_UPI">MANUAL_UPI</option>
                  <option value="MOCK">MOCK</option>
                </Select>
              </Field>
              <Field label="Status">
                <Select
                  value={settlementFilters.status}
                  onChange={(e) => setSettlementFilters({ ...settlementFilters, status: e.target.value, page: 1 })}
                >
                  <option value="">All Status</option>
                  <option value="pending">Pending</option>
                  <option value="processing">Processing</option>
                  <option value="settled">Settled</option>
                  <option value="disputed">Disputed</option>
                  <option value="failed">Failed</option>
                </Select>
              </Field>
              <div className="flex items-end">
                <Button
                  variant="ghost"
                  onClick={() => setSettlementFilters({ status: '', provider: '', page: 1 })}
                  disabled={!settlementFilters.status && !settlementFilters.provider}
                >
                  Clear Filters
                </Button>
              </div>
            </div>
          </Card>

          <Card>
            {settlementsQuery.isLoading || settlementsQuery.error ? (
              <QueryNotice
                error={settlementsQuery.error}
                onRetry={settlementsQuery.refetch}
                loadingLabel="Loading settlements…"
              />
            ) : !settlementsQuery.data?.items.length ? (
              <Empty>No settlement batches match these filters.</Empty>
            ) : (
              <>
                <Table head={['Provider & Ref', 'Period', 'Gross', 'Fees', 'Net', 'Status', 'Settled At', 'Actions']}>
                  {settlementsQuery.data.items.map((s) => {
                    const busy = reconcileMutation.isPending && reconcileMutation.variables === s.id;
                    return (
                      <tr key={s.id}>
                        <td className="px-4 py-3">
                          <div className="font-semibold">{s.provider}</div>
                          <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                            {s.providerSettlementId || s.id}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                          <div>{new Date(s.periodStart).toLocaleDateString()}</div>
                          <div>to {new Date(s.periodEnd).toLocaleDateString()}</div>
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold" title={formatRupeesExact(s.grossAmountPaise)}>
                          {formatPaiseCompact(s.grossAmountPaise)}
                        </td>
                        <td className="px-4 py-3 font-mono text-rose-700 dark:text-rose-400">
                          {formatPaiseCompact(s.feesPaise)}
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                          {formatPaiseCompact(s.netAmountPaise)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={settlementTone(s.status)}>{s.status}</Badge>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                          {s.settledAt ? new Date(s.settledAt).toLocaleString() : 'Pending'}
                        </td>
                        <td className="px-4 py-3">
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={!canWrite || busy}
                            onClick={() => {
                              clearFeedback();
                              reconcileMutation.mutate(s.id);
                            }}
                          >
                            <RefreshCw className={cx('h-3.5 w-3.5', busy && 'animate-spin')} />
                            {busy ? 'Reconciling…' : 'Reconcile'}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </Table>
                <Pager
                  page={settlementFilters.page}
                  pageSize={PAGE_SIZE}
                  total={settlementsQuery.data.total}
                  onPage={(page) => setSettlementFilters({ ...settlementFilters, page })}
                />
              </>
            )}
          </Card>
        </>
      )}

      {activeTab === 'chargebacks' && (
        <>
          <PageHeader
            title="Chargeback & Dispute Center"
            subtitle="Submit contest evidence and resolve disputed transactions before deadline"
          />
          <Card className="mb-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Provider">
                <Select
                  value={chargebackFilters.provider}
                  onChange={(e) => setChargebackFilters({ ...chargebackFilters, provider: e.target.value, page: 1 })}
                >
                  <option value="">All Providers</option>
                  <option value="RAZORPAY">RAZORPAY</option>
                  <option value="PAYTM">PAYTM</option>
                  <option value="MANUAL_UPI">MANUAL_UPI</option>
                  <option value="MOCK">MOCK</option>
                </Select>
              </Field>
              <Field label="Status">
                <Select
                  value={chargebackFilters.status}
                  onChange={(e) => setChargebackFilters({ ...chargebackFilters, status: e.target.value, page: 1 })}
                >
                  <option value="">All Status</option>
                  <option value="received">Received</option>
                  <option value="evidence_submitted">Evidence Submitted</option>
                  <option value="contested">Contested</option>
                  <option value="won">Won</option>
                  <option value="lost">Lost</option>
                  <option value="resolved">Resolved</option>
                </Select>
              </Field>
              <div className="flex items-end">
                <Button
                  variant="ghost"
                  onClick={() => setChargebackFilters({ status: '', provider: '', page: 1 })}
                  disabled={!chargebackFilters.status && !chargebackFilters.provider}
                >
                  Clear Filters
                </Button>
              </div>
            </div>
          </Card>

          <Card>
            {chargebacksQuery.isLoading || chargebacksQuery.error ? (
              <QueryNotice
                error={chargebacksQuery.error}
                onRetry={chargebacksQuery.refetch}
                loadingLabel="Loading chargebacks…"
              />
            ) : !chargebacksQuery.data?.items.length ? (
              <Empty>No chargebacks found.</Empty>
            ) : (
              <>
                <Table head={['Order & ID', 'Provider', 'Amount', 'Reason', 'Status', 'Evidence Deadline', 'Actions']}>
                  {chargebacksQuery.data.items.map((cb) => {
                    const pastDeadline = new Date(cb.evidenceDeadline).getTime() < Date.now();
                    return (
                      <tr key={cb.id}>
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-semibold">{cb.orderId}</div>
                          <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                            {cb.providerChargebackId}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-medium">{cb.provider}</td>
                        <td className="px-4 py-3 font-mono font-semibold" title={formatRupeesExact(cb.amountPaise)}>
                          {formatPaiseCompact(cb.amountPaise)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-sm">{cb.reason}</div>
                          <div className="font-mono text-xs text-slate-500 dark:text-slate-400">{cb.reasonCode}</div>
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={chargebackTone(cb.status)}>{cb.status}</Badge>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <span className={pastDeadline ? 'font-semibold text-rose-600 dark:text-rose-400' : ''}>
                            {new Date(cb.evidenceDeadline).toLocaleDateString()}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <Button variant="secondary" size="sm" onClick={() => openChargebackModal(cb)}>
                            <Eye className="h-3.5 w-3.5" />
                            Manage
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </Table>
                <Pager
                  page={chargebackFilters.page}
                  pageSize={PAGE_SIZE}
                  total={chargebacksQuery.data.total}
                  onPage={(page) => setChargebackFilters({ ...chargebackFilters, page })}
                />
              </>
            )}
          </Card>
        </>
      )}

      {activeTab === 'refunds' && (
        <>
          <PageHeader
            title="Refund Approval Workflows"
            subtitle="Multi-step review, approval, rejection, and gateway refund execution"
          />
          <Card className="mb-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Workflow Status">
                <Select
                  value={refundFilters.status}
                  onChange={(e) => setRefundFilters({ ...refundFilters, status: e.target.value, page: 1 })}
                >
                  <option value="">All Status</option>
                  <option value="requested">Requested</option>
                  <option value="under_review">Under Review</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                  <option value="completed">Completed</option>
                </Select>
              </Field>
              <div className="flex items-end">
                <Button
                  variant="ghost"
                  onClick={() => setRefundFilters({ status: '', page: 1 })}
                  disabled={!refundFilters.status}
                >
                  Clear Filter
                </Button>
              </div>
            </div>
          </Card>

          <Card>
            {refundsQuery.isLoading || refundsQuery.error ? (
              <QueryNotice
                error={refundsQuery.error}
                onRetry={refundsQuery.refetch}
                loadingLabel="Loading refund workflows…"
              />
            ) : !refundsQuery.data?.items.length ? (
              <Empty>No refund workflows match these filters.</Empty>
            ) : (
              <>
                <Table head={['Order / User', 'Amount', 'Reason', 'Status', 'Requested', 'Approvals', 'Actions']}>
                  {refundsQuery.data.items.map((rf) => (
                    <tr key={rf.id}>
                      <td className="px-4 py-3">
                        <div className="font-mono text-xs font-semibold">{rf.orderId}</div>
                        <div className="font-mono text-xs text-slate-500 dark:text-slate-400">{rf.userId}</div>
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold" title={formatRupeesExact(rf.amountPaise)}>
                        {formatPaiseCompact(rf.amountPaise)}
                      </td>
                      <td className="px-4 py-3 max-w-xs truncate text-xs" title={rf.reason}>
                        {rf.reason}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={refundTone(rf.status)}>{rf.status}</Badge>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                        <div>{new Date(rf.requestedAt).toLocaleString()}</div>
                        <div className="font-mono text-slate-500 dark:text-slate-400">by {rf.requestedBy}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">
                        {Array.isArray(rf.approvalChain) ? rf.approvalChain.length : 0} step(s)
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-2">
                          <Button variant="secondary" size="sm" onClick={() => openRefundModal(rf)}>
                            <RotateCcw className="h-3.5 w-3.5" />
                            Review / Act
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </Table>
                <Pager
                  page={refundFilters.page}
                  pageSize={PAGE_SIZE}
                  total={refundsQuery.data.total}
                  onPage={(page) => setRefundFilters({ ...refundFilters, page })}
                />
              </>
            )}
          </Card>
        </>
      )}

      {activeTab === 'pci' && (
        <>
          <PageHeader
            title="PCI-DSS Compliance Controls"
            subtitle="Audit evidence, verification cadence, and remediation tracking"
          />
          <Card>
            {pciQuery.isLoading || pciQuery.error ? (
              <QueryNotice error={pciQuery.error} onRetry={pciQuery.refetch} loadingLabel="Loading PCI checks…" />
            ) : !pciQuery.data?.length ? (
              <Empty>No PCI compliance checks recorded.</Empty>
            ) : (
              <Table head={['Requirement', 'Description', 'Status', 'Evidence', 'Last Verified', 'Next Review', 'Actions']}>
                {pciQuery.data.map((check) => (
                  <tr key={check.id}>
                    <td className="px-4 py-3 font-mono text-xs font-semibold">{check.requirement}</td>
                    <td className="px-4 py-3 max-w-md text-xs text-slate-600 dark:text-slate-300">{check.description}</td>
                    <td className="px-4 py-3">
                      <Badge tone={pciTone(check.status)}>{check.status}</Badge>
                    </td>
                    <td className="px-4 py-3 max-w-xs truncate text-xs text-slate-500 dark:text-slate-400" title={check.evidence ?? ''}>
                      {check.evidence || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div>{new Date(check.lastVerified).toLocaleDateString()}</div>
                      <div className="font-mono text-slate-500 dark:text-slate-400">by {check.verifiedBy}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">{new Date(check.nextReview).toLocaleDateString()}</td>
                    <td className="px-4 py-3">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={!canWrite}
                        onClick={() => openPciModal(check)}
                      >
                        <FileCheck2 className="h-3.5 w-3.5" /> Update
                      </Button>
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </>
      )}

      {activeTab === 'analytics' && (
        <>
          <PageHeader
            title="Payment Volume & Performance (30d)"
            subtitle="Gateway share, average order value, refund ratio, and chargeback rate"
            actions={
              <Button variant="secondary" onClick={() => analyticsQuery.refetch()}>
                <RefreshCw className={cx('h-4 w-4', analyticsQuery.isFetching && 'animate-spin')} /> Refresh
              </Button>
            }
          />
          {analyticsQuery.isLoading || analyticsQuery.error ? (
            <QueryNotice
              error={analyticsQuery.error}
              onRetry={analyticsQuery.refetch}
              loadingLabel="Computing payment analytics…"
            />
          ) : analyticsQuery.data ? (
            <div className="space-y-6">
              <MetricGrid columns={4} gap={4}>
                <MetricWidget
                  title="Total Paid Volume"
                  value={formatPaiseCompact(analyticsQuery.data.totalVolumePaise)}
                  subtitle={formatRupeesExact(analyticsQuery.data.totalVolumePaise)}
                  status="ok"
                />
                <MetricWidget
                  title="Checkout Conversion"
                  value={`${analyticsQuery.data.successRate.toFixed(1)}%`}
                  subtitle={`${analyticsQuery.data.paidTransactions}/${analyticsQuery.data.totalTransactions} orders`}
                  status={analyticsQuery.data.successRate >= 95 ? 'ok' : 'warning'}
                />
                <MetricWidget
                  title="Average Order Value"
                  value={formatPaiseCompact(analyticsQuery.data.avgOrderValuePaise)}
                  subtitle={formatRupeesExact(analyticsQuery.data.avgOrderValuePaise)}
                  status="ok"
                />
                <MetricWidget
                  title="Dispute & Refund Ratio"
                  value={`${analyticsQuery.data.refundRate.toFixed(1)}%`}
                  subtitle={`Chargebacks: ${analyticsQuery.data.chargebackRate.toFixed(2)}%`}
                  status={analyticsQuery.data.chargebackRate > 1 ? 'warning' : 'ok'}
                />
              </MetricGrid>

              <Card title="Paid Volume Breakdown by Gateway">
                {renderProviderChart(analyticsQuery.data)}
              </Card>
            </div>
          ) : null}
        </>
      )}

      {/* Chargeback Triage & Evidence Modal */}
      <Modal
        open={Boolean(selectedChargeback)}
        onClose={() => setSelectedChargeback(null)}
        title="Manage Chargeback & Submit Evidence"
        wide
      >
        {selectedChargeback && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              updateChargebackMutation.mutate({
                id: selectedChargeback.id,
                status: cbTargetStatus,
                evidence: {
                  ...(selectedChargeback.evidence ?? {}),
                  ...(cbEvidenceSummary.trim() ? { summary: cbEvidenceSummary.trim() } : {}),
                  ...(cbEvidenceRef.trim() ? { reference: cbEvidenceRef.trim() } : {}),
                  ...(cbNotes.trim() ? { notes: cbNotes.trim() } : {}),
                  updatedAt: new Date().toISOString(),
                },
                ...(cbNotes.trim() ? { notes: cbNotes.trim() } : {}),
              });
            }}
          >
            <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-700 dark:bg-slate-800/50 sm:grid-cols-3">
              <div>
                <div className="text-slate-500 dark:text-slate-400">Order ID</div>
                <div className="font-mono font-semibold">{selectedChargeback.orderId}</div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Disputed Amount</div>
                <div className="font-mono font-semibold">{formatRupeesExact(selectedChargeback.amountPaise)}</div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Deadline</div>
                <div className="font-mono font-semibold">
                  {new Date(selectedChargeback.evidenceDeadline).toLocaleString()}
                </div>
              </div>
            </div>

            <Field label="Reason & Code">
              <div className="rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-slate-700">
                {selectedChargeback.reason} ({selectedChargeback.reasonCode})
              </div>
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Target Status">
                <Select
                  value={cbTargetStatus}
                  onChange={(e) =>
                    setCbTargetStatus(e.target.value as 'evidence_submitted' | 'won' | 'lost' | 'resolved')
                  }
                >
                  <option value="evidence_submitted">Evidence Submitted (Contest)</option>
                  <option value="won">Won Dispute</option>
                  <option value="lost">Lost Dispute</option>
                  <option value="resolved">Resolved</option>
                </Select>
              </Field>
              <Field label="Receipt / Provider Reference">
                <Input
                  value={cbEvidenceRef}
                  onChange={(e) => setCbEvidenceRef(e.target.value)}
                  placeholder="rzp_dispute_ref or invoice #"
                />
              </Field>
            </div>

            <Field label="Evidence Summary">
              <Textarea
                value={cbEvidenceSummary}
                onChange={(e) => setCbEvidenceSummary(e.target.value)}
                rows={3}
                placeholder="Customer access logs, IP match, delivery timestamps, invoice URL..."
              />
            </Field>

            <Field label="Internal Notes">
              <Textarea
                value={cbNotes}
                onChange={(e) => setCbNotes(e.target.value)}
                rows={2}
                placeholder="Optional audit note"
              />
            </Field>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setSelectedChargeback(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!canWrite || updateChargebackMutation.isPending}>
                {updateChargebackMutation.isPending ? 'Saving…' : 'Update Chargeback'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Refund Workflow Review / Process Modal */}
      <Modal
        open={Boolean(selectedRefund)}
        onClose={() => setSelectedRefund(null)}
        title="Refund Workflow Actions"
        wide
      >
        {selectedRefund && (
          <div className="space-y-4">
            <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-700 dark:bg-slate-800/50 sm:grid-cols-3">
              <div>
                <div className="text-slate-500 dark:text-slate-400">Order ID</div>
                <div className="font-mono font-semibold">{selectedRefund.orderId}</div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Refund Amount</div>
                <div className="font-mono font-semibold">{formatRupeesExact(selectedRefund.amountPaise)}</div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Current Status</div>
                <div>
                  <Badge tone={refundTone(selectedRefund.status)}>{selectedRefund.status}</Badge>
                </div>
              </div>
            </div>

            <Field label="Reason">
              <Input value={refundReason} onChange={(e) => setRefundReason(e.target.value)} />
            </Field>

            <Field label="Review / Audit Notes">
              <Textarea
                value={refundNotes}
                onChange={(e) => setRefundNotes(e.target.value)}
                rows={2}
                placeholder="Decision rationale for audit log"
              />
            </Field>

            {Array.isArray(selectedRefund.approvalChain) && selectedRefund.approvalChain.length > 0 && (
              <div>
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Approval Chain
                </div>
                <div className="space-y-2">
                  {selectedRefund.approvalChain.map((step, i) => (
                    <div
                      key={`${step.timestamp}-${i}`}
                      className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs dark:border-slate-700"
                    >
                      <span>
                        Step {step.level ?? i + 1}: <span className="font-mono">{step.approver}</span>
                        {step.notes ? ` — ${step.notes}` : ''}
                      </span>
                      <Badge tone={step.approved ? 'green' : 'red'}>
                        {step.approved ? 'Approved' : 'Rejected'}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-700">
              <Button variant="ghost" onClick={() => setSelectedRefund(null)}>
                Close
              </Button>
              {canWrite && selectedRefund.status !== 'completed' && (
                <>
                  {selectedRefund.status === 'requested' && (
                    <Button
                      variant="secondary"
                      disabled={refundActionMutation.isPending}
                      onClick={() =>
                        refundActionMutation.mutate({
                          id: selectedRefund.id,
                          action: 'review',
                          reason: refundReason.trim() || undefined,
                          notes: refundNotes.trim() || undefined,
                        })
                      }
                    >
                      Mark Under Review
                    </Button>
                  )}
                  {(selectedRefund.status === 'requested' || selectedRefund.status === 'under_review') && (
                    <>
                      <Button
                        variant="danger"
                        disabled={refundActionMutation.isPending}
                        onClick={() =>
                          refundActionMutation.mutate({
                            id: selectedRefund.id,
                            action: 'reject',
                            reason: refundReason.trim() || undefined,
                            notes: refundNotes.trim() || undefined,
                          })
                        }
                      >
                        Reject
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={refundActionMutation.isPending}
                        onClick={() =>
                          refundActionMutation.mutate({
                            id: selectedRefund.id,
                            action: 'approve',
                            reason: refundReason.trim() || undefined,
                            notes: refundNotes.trim() || undefined,
                          })
                        }
                      >
                        Approve
                      </Button>
                    </>
                  )}
                  {selectedRefund.status !== 'rejected' && (
                    <Button
                      disabled={refundActionMutation.isPending}
                      onClick={() =>
                        refundActionMutation.mutate({
                          id: selectedRefund.id,
                          action: 'process',
                        })
                      }
                    >
                      {refundActionMutation.isPending ? 'Processing…' : 'Process Refund'}
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* PCI Compliance Check Update Modal */}
      <Modal
        open={Boolean(selectedPci)}
        onClose={() => setSelectedPci(null)}
        title="Update PCI Compliance Control"
      >
        {selectedPci && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              updatePciMutation.mutate({
                id: selectedPci.id,
                status: pciStatus,
                evidence: pciEvidence.trim() || null,
              });
            }}
          >
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-700 dark:bg-slate-800/50">
              <div className="font-mono font-semibold">{selectedPci.requirement}</div>
              <p className="mt-1 text-slate-600 dark:text-slate-300">{selectedPci.description}</p>
            </div>

            <Field label="Compliance Status">
              <Select
                value={pciStatus}
                onChange={(e) => setPciStatus(e.target.value as 'compliant' | 'non_compliant' | 'pending')}
              >
                <option value="compliant">Compliant</option>
                <option value="pending">Pending Verification</option>
                <option value="non_compliant">Non-Compliant</option>
              </Select>
            </Field>

            <Field label="Verification Evidence / Document Reference">
              <Textarea
                value={pciEvidence}
                onChange={(e) => setPciEvidence(e.target.value)}
                rows={4}
                maxLength={1000}
                placeholder="ASV scan ID, TLS 1.3 verification log, webhook HMAC key rotation note..."
              />
            </Field>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setSelectedPci(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!canWrite || updatePciMutation.isPending}>
                {updatePciMutation.isPending ? 'Saving…' : 'Save Compliance Check'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
