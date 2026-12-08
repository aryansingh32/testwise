import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Clock,
  Database,
  Download,
  Play,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
} from 'lucide-react';
import { api, can, downloadWithAuth } from '../lib/api';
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
  Toggle,
} from '../components/ui';

type ExportType =
  | 'user_data'
  | 'users'
  | 'orders'
  | 'attempts'
  | 'audit_log'
  | 'analytics'
  | 'financial'
  | 'telemetry'
  | 'full_backup';

type ExportFormat = 'json' | 'csv';
type GdprType =
  | 'access'
  | 'export'
  | 'portability'
  | 'rectification'
  | 'erasure'
  | 'deletion'
  | 'restriction'
  | 'objection';

interface ExportJob {
  id: string;
  type: ExportType | string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'expired';
  format: ExportFormat | 'parquet' | 'xlsx';
  filters: Record<string, unknown>;
  requestedBy: string;
  requestedAt: string;
  startedAt?: string | null;
  completedAt?: string | null;
  expiresAt: string;
  fileUrl?: string | null;
  fileSize?: number | null;
  recordCount?: number | null;
  error?: string | null;
  checksum?: string | null;
}

interface GDPRRequest {
  id: string;
  userId: string;
  type: GdprType;
  status: 'pending' | 'processing' | 'completed' | 'rejected';
  requestedAt: string;
  processedAt?: string | null;
  processedBy?: string | null;
  reason?: string | null;
  exportJobId?: string | null;
  verified: boolean;
}

interface ScheduledExport {
  id: string;
  name: string;
  type: ExportType | string;
  format: ExportFormat | string;
  filters: Record<string, unknown>;
  schedule: 'daily' | 'weekly' | 'monthly' | 'custom' | string;
  cronExpression?: string | null;
  destination: string | null;
  enabled: boolean;
  lastRun?: string | null;
  nextRun: string;
  createdAt: string;
}

interface DataRetentionPolicy {
  id: string;
  entityType: string;
  retentionDays: number;
  archiveAfterDays?: number | null;
  deleteAfterDays?: number | null;
  enabled: boolean;
  lastRun?: string | null;
  nextRun?: string | null;
}

interface PagedResponse<T> {
  items: T[];
  total: number;
}

const JOB_PAGE_SIZE = 20;

const EXPORT_TYPE_OPTIONS: { value: ExportType; label: string }[] = [
  { value: 'user_data', label: 'User Data' },
  { value: 'orders', label: 'Orders' },
  { value: 'attempts', label: 'Attempts' },
  { value: 'audit_log', label: 'Audit Log' },
  { value: 'analytics', label: 'Telemetry / Analytics' },
  { value: 'financial', label: 'Financial Ledger' },
  { value: 'full_backup', label: 'Platform Snapshot' },
];

const GDPR_TYPE_OPTIONS: { value: GdprType; label: string }[] = [
  { value: 'access', label: 'Data Access (Article 15)' },
  { value: 'export', label: 'Data Export' },
  { value: 'portability', label: 'Data Portability (Article 20)' },
  { value: 'rectification', label: 'Rectification (Article 16)' },
  { value: 'erasure', label: 'Erasure / Anonymize (Article 17)' },
  { value: 'deletion', label: 'Deletion Request' },
  { value: 'restriction', label: 'Processing Restriction (Article 18)' },
  { value: 'objection', label: 'Right to Object (Article 21)' },
];

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function jobStatusTone(status: ExportJob['status']) {
  if (status === 'completed') return 'green';
  if (status === 'failed') return 'red';
  if (status === 'running') return 'amber';
  if (status === 'expired') return 'gray';
  return 'blue';
}

function gdprStatusTone(status: GDPRRequest['status']) {
  if (status === 'completed') return 'green';
  if (status === 'rejected') return 'red';
  if (status === 'processing') return 'amber';
  return 'blue';
}

export function DataExport() {
  const queryClient = useQueryClient();
  const canWrite = can('exports.write');
  const { pathname } = useLocation();

  const [activeTab, setActiveTab] = useState<'jobs' | 'gdpr' | 'scheduled' | 'retention' | 'create'>('jobs');
  useEffect(() => {
    if (pathname === '/gdpr') setActiveTab('gdpr');
    else setActiveTab('jobs');
  }, [pathname]);

  const [jobFilters, setJobFilters] = useState<{ status?: string; type?: string; page: number }>({ page: 1 });
  const [gdprStatusFilter, setGdprStatusFilter] = useState<string>('');
  const [gdprPage, setGdprPage] = useState(1);

  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Create export form state
  const [createType, setCreateType] = useState<ExportType>('user_data');
  const [createFormat, setCreateFormat] = useState<ExportFormat>('json');
  const [createUserId, setCreateUserId] = useState('');
  const [createFromDate, setCreateFromDate] = useState('');
  const [createToDate, setCreateToDate] = useState('');
  const [extraFilterJson, setExtraFilterJson] = useState('{}');
  const [filterJsonError, setFilterJsonError] = useState<string | null>(null);
  const [processImmediately, setProcessImmediately] = useState(true);

  // Modals
  const [confirmDeleteJob, setConfirmDeleteJob] = useState<ExportJob | null>(null);
  const [gdprModalOpen, setGdprModalOpen] = useState(false);
  const [gdprForm, setGdprForm] = useState<{ userId: string; type: GdprType; reason: string }>({
    userId: '',
    type: 'access',
    reason: '',
  });

  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [scheduleForm, setScheduleForm] = useState<{
    name: string;
    type: ExportType;
    format: ExportFormat;
    schedule: 'daily' | 'weekly' | 'monthly' | 'custom';
    cronExpression: string;
    destination: string;
    enabled: boolean;
  }>({
    name: '',
    type: 'user_data',
    format: 'json',
    schedule: 'daily',
    cronExpression: '',
    destination: 'local',
    enabled: true,
  });

  const [retentionModalOpen, setRetentionModalOpen] = useState(false);
  const [editingRetentionId, setEditingRetentionId] = useState<string | null>(null);
  const [retentionForm, setRetentionForm] = useState<{
    entityType: string;
    retentionDays: number;
    archiveAfterDays: string;
    deleteAfterDays: string;
    enabled: boolean;
  }>({
    entityType: 'RequestLog',
    retentionDays: 90,
    archiveAfterDays: '30',
    deleteAfterDays: '90',
    enabled: true,
  });

  const buildJobsQuery = () => {
    const params = new URLSearchParams();
    params.set('page', String(jobFilters.page));
    params.set('pageSize', String(JOB_PAGE_SIZE));
    if (jobFilters.status) params.set('status', jobFilters.status);
    if (jobFilters.type) params.set('type', jobFilters.type);
    return params.toString();
  };

  const jobsQuery = useQuery({
    queryKey: ['export-jobs', jobFilters],
    queryFn: () => api<PagedResponse<ExportJob>>(`/v1/admin/enterprise/exports/jobs?${buildJobsQuery()}`),
    enabled: activeTab === 'jobs',
    refetchInterval: 15_000,
  });

  const gdprQuery = useQuery({
    queryKey: ['gdpr-requests', gdprPage, gdprStatusFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      params.set('page', String(gdprPage));
      params.set('pageSize', String(JOB_PAGE_SIZE));
      if (gdprStatusFilter) params.set('status', gdprStatusFilter);
      return api<PagedResponse<GDPRRequest>>(`/v1/admin/enterprise/exports/gdpr?${params.toString()}`);
    },
    enabled: activeTab === 'gdpr',
  });

  const scheduledQuery = useQuery({
    queryKey: ['scheduled-exports'],
    queryFn: () => api<ScheduledExport[]>('/v1/admin/enterprise/exports/scheduled'),
    enabled: activeTab === 'scheduled',
  });

  const retentionQuery = useQuery({
    queryKey: ['retention-policies'],
    queryFn: () => api<DataRetentionPolicy[]>('/v1/admin/enterprise/exports/retention'),
    enabled: activeTab === 'retention',
  });

  const clearFeedback = () => {
    setActionError(null);
    setActionNotice(null);
  };

  const handleDownload = async (jobId: string, filename: string) => {
    clearFeedback();
    setDownloadingId(jobId);
    try {
      await downloadWithAuth(`/v1/admin/enterprise/exports/jobs/${jobId}/download`, filename);
      setActionNotice(`Downloaded ${filename}`);
    } catch (err) {
      setActionError(err);
    } finally {
      setDownloadingId(null);
    }
  };

  const createJobMutation = useMutation({
    mutationFn: async (payload: { type: ExportType; format: ExportFormat; filters: Record<string, unknown>; runNow: boolean }) => {
      const created = await api<ExportJob>('/v1/admin/enterprise/exports/jobs', {
        method: 'POST',
        json: { type: payload.type, format: payload.format, filters: payload.filters },
      });
      if (payload.runNow) {
        return api<ExportJob>(`/v1/admin/enterprise/exports/jobs/${created.id}/process`, { method: 'POST' });
      }
      return created;
    },
    onSuccess: (job) => {
      queryClient.invalidateQueries({ queryKey: ['export-jobs'] });
      setActionError(null);
      setActionNotice(
        job.status === 'completed'
          ? `Export job ${job.id} completed (${job.recordCount ?? 0} records).`
          : `Export job ${job.id} queued (${job.status}).`,
      );
      setActiveTab('jobs');
    },
    onError: (err) => setActionError(err),
  });

  const processJobMutation = useMutation({
    mutationFn: (id: string) => api<ExportJob>(`/v1/admin/enterprise/exports/jobs/${id}/process`, { method: 'POST' }),
    onSuccess: (job) => {
      queryClient.invalidateQueries({ queryKey: ['export-jobs'] });
      setActionError(null);
      setActionNotice(
        job.status === 'completed'
          ? `Export ${job.id} processed (${job.recordCount ?? 0} records).`
          : `Export ${job.id} status: ${job.status}${job.error ? ` (${job.error})` : ''}.`,
      );
    },
    onError: (err) => setActionError(err),
  });

  const deleteJobMutation = useMutation({
    mutationFn: (id: string) => api<{ ok: boolean }>(`/v1/admin/enterprise/exports/jobs/${id}`, { method: 'DELETE' }),
    onSuccess: (_res, id) => {
      queryClient.invalidateQueries({ queryKey: ['export-jobs'] });
      setConfirmDeleteJob(null);
      setActionError(null);
      setActionNotice(`Deleted export job ${id}.`);
    },
    onError: (err) => setActionError(err),
  });

  const createGdprMutation = useMutation({
    mutationFn: (payload: { userId: string; type: GdprType; reason?: string }) =>
      api<GDPRRequest>('/v1/admin/enterprise/exports/gdpr', { method: 'POST', json: payload }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['gdpr-requests'] });
      setGdprModalOpen(false);
      setGdprForm({ userId: '', type: 'access', reason: '' });
      setActionError(null);
      setActionNotice(`Created GDPR ${created.type} request for user ${created.userId}.`);
    },
    onError: (err) => setActionError(err),
  });

  const processGdprMutation = useMutation({
    mutationFn: (id: string) => api<GDPRRequest>(`/v1/admin/enterprise/exports/gdpr/${id}/process`, { method: 'POST' }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['gdpr-requests'] });
      queryClient.invalidateQueries({ queryKey: ['export-jobs'] });
      setActionError(null);
      setActionNotice(`Processed GDPR request ${updated.id} (${updated.status}).`);
    },
    onError: (err) => setActionError(err),
  });

  const createScheduleMutation = useMutation({
    mutationFn: (payload: {
      name: string;
      type: ExportType;
      format: ExportFormat;
      schedule: string;
      cronExpression?: string;
      destination: string;
      enabled: boolean;
      filters: Record<string, unknown>;
    }) => api<ScheduledExport>('/v1/admin/enterprise/exports/scheduled', { method: 'POST', json: payload }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['scheduled-exports'] });
      setScheduleModalOpen(false);
      setScheduleForm({
        name: '',
        type: 'user_data',
        format: 'json',
        schedule: 'daily',
        cronExpression: '',
        destination: 'local',
        enabled: true,
      });
      setActionError(null);
      setActionNotice(`Created scheduled export "${created.name}".`);
    },
    onError: (err) => setActionError(err),
  });

  const toggleScheduleMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      api<ScheduledExport>(`/v1/admin/enterprise/exports/scheduled/${id}`, {
        method: 'PATCH',
        json: { enabled },
      }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['scheduled-exports'] });
      setActionError(null);
      setActionNotice(`Schedule "${updated.name}" ${updated.enabled ? 'enabled' : 'disabled'}.`);
    },
    onError: (err) => setActionError(err),
  });

  const deleteScheduleMutation = useMutation({
    mutationFn: (id: string) => api<{ ok: boolean }>(`/v1/admin/enterprise/exports/scheduled/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['scheduled-exports'] });
      setActionError(null);
      setActionNotice('Deleted scheduled export.');
    },
    onError: (err) => setActionError(err),
  });

  const runScheduledMutation = useMutation({
    mutationFn: () => api<{ executed: number; jobIds: string[] }>('/v1/admin/enterprise/exports/scheduled/run', { method: 'POST' }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['scheduled-exports'] });
      queryClient.invalidateQueries({ queryKey: ['export-jobs'] });
      setActionError(null);
      setActionNotice(`Executed ${res.executed} enabled scheduled export(s).`);
    },
    onError: (err) => setActionError(err),
  });

  const saveRetentionMutation = useMutation({
    mutationFn: (payload: {
      entityType: string;
      retentionDays: number;
      archiveAfterDays?: number | null;
      deleteAfterDays?: number | null;
      enabled: boolean;
    }) => api<DataRetentionPolicy>('/v1/admin/enterprise/exports/retention', { method: 'POST', json: payload }),
    onSuccess: (policy) => {
      queryClient.invalidateQueries({ queryKey: ['retention-policies'] });
      setRetentionModalOpen(false);
      setEditingRetentionId(null);
      setActionError(null);
      setActionNotice(`Saved retention policy for ${policy.entityType} (${policy.retentionDays} days).`);
    },
    onError: (err) => setActionError(err),
  });

  const toggleRetentionMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      api<DataRetentionPolicy>(`/v1/admin/enterprise/exports/retention/${id}`, {
        method: 'PATCH',
        json: { enabled },
      }),
    onSuccess: (policy) => {
      queryClient.invalidateQueries({ queryKey: ['retention-policies'] });
      setActionError(null);
      setActionNotice(`Retention policy ${policy.entityType} ${policy.enabled ? 'enabled' : 'paused'}.`);
    },
    onError: (err) => setActionError(err),
  });

  const runRetentionMutation = useMutation({
    mutationFn: () =>
      api<{ executedPolicies: number; deletedRecords: number }>('/v1/admin/enterprise/exports/retention/run', { method: 'POST' }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['retention-policies'] });
      setActionError(null);
      setActionNotice(`Ran ${res.executedPolicies} retention policy(ies); pruned ${res.deletedRecords} record(s).`);
    },
    onError: (err) => setActionError(err),
  });

  const tabs: { id: typeof activeTab; label: string }[] = [
    { id: 'jobs', label: 'Export Jobs' },
    { id: 'gdpr', label: 'GDPR / CCPA' },
    { id: 'scheduled', label: 'Scheduled Exports' },
    { id: 'retention', label: 'Retention Policies' },
    { id: 'create', label: 'New Export' },
  ];

  const openRetentionCreate = () => {
    clearFeedback();
    setEditingRetentionId(null);
    setRetentionForm({
      entityType: 'RequestLog',
      retentionDays: 90,
      archiveAfterDays: '30',
      deleteAfterDays: '90',
      enabled: true,
    });
    setRetentionModalOpen(true);
  };

  const openRetentionEdit = (policy: DataRetentionPolicy) => {
    clearFeedback();
    setEditingRetentionId(policy.id);
    setRetentionForm({
      entityType: policy.entityType,
      retentionDays: policy.retentionDays,
      archiveAfterDays: policy.archiveAfterDays != null ? String(policy.archiveAfterDays) : '',
      deleteAfterDays: policy.deleteAfterDays != null ? String(policy.deleteAfterDays) : '',
      enabled: policy.enabled,
    });
    setRetentionModalOpen(true);
  };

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
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="text-xs font-semibold underline hover:opacity-80"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );

  return (
    <>
      <TabBar
        tabs={tabs}
        value={activeTab}
        onChange={(id) => {
          clearFeedback();
          setActiveTab(id);
        }}
        label="Data export sections"
      />

      {renderFeedback()}

      {activeTab === 'jobs' && (
        <>
          <PageHeader
            title="Export Jobs"
            subtitle="Authenticated data export queue, file downloads, and integrity checksums"
            actions={
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => jobsQuery.refetch()}>
                  <RefreshCw className={cx('h-4 w-4', jobsQuery.isFetching && 'animate-spin')} /> Refresh
                </Button>
                <Button onClick={() => setActiveTab('create')} disabled={!canWrite}>
                  <Plus className="h-4 w-4" /> New Export
                </Button>
              </div>
            }
          />

          <Card className="mb-5">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Export Type">
                <Select
                  value={jobFilters.type ?? ''}
                  onChange={(e) => setJobFilters({ ...jobFilters, type: e.target.value || undefined, page: 1 })}
                >
                  <option value="">All Types</option>
                  {EXPORT_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Status">
                <Select
                  value={jobFilters.status ?? ''}
                  onChange={(e) => setJobFilters({ ...jobFilters, status: e.target.value || undefined, page: 1 })}
                >
                  <option value="">All Status</option>
                  <option value="pending">Pending</option>
                  <option value="running">Running</option>
                  <option value="completed">Completed</option>
                  <option value="failed">Failed</option>
                  <option value="expired">Expired</option>
                </Select>
              </Field>
              <div className="flex items-end">
                <Button
                  variant="ghost"
                  onClick={() => setJobFilters({ page: 1 })}
                  disabled={!jobFilters.type && !jobFilters.status}
                >
                  Clear Filters
                </Button>
              </div>
            </div>
          </Card>

          <Card>
            {jobsQuery.isLoading ? (
              <QueryNotice error={jobsQuery.error} onRetry={jobsQuery.refetch} loadingLabel="Loading export jobs…" />
            ) : jobsQuery.error ? (
              <QueryNotice error={jobsQuery.error} onRetry={jobsQuery.refetch} loadingLabel="Loading export jobs…" />
            ) : !jobsQuery.data?.items.length ? (
              <Empty>No export jobs match the active filters.</Empty>
            ) : (
              <>
                <Table head={['Job & Type', 'Format', 'Status', 'Records & Size', 'Requested', 'Expires', 'Actions']}>
                  {jobsQuery.data.items.map((job) => {
                    const ext = job.format === 'csv' ? 'csv' : 'json';
                    const filename = `export-${job.type}-${job.id}.${ext}`;
                    const busy = processJobMutation.isPending && processJobMutation.variables === job.id;
                    const downloading = downloadingId === job.id;
                    return (
                      <tr key={job.id}>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
                            <Database className="h-4 w-4 text-slate-400" />
                            <span>{job.type}</span>
                          </div>
                          <div className="font-mono text-xs text-slate-500 dark:text-slate-400">{job.id}</div>
                          {job.error && (
                            <div className="mt-1 max-w-xs truncate text-xs text-rose-600 dark:text-rose-400" title={job.error}>
                              {job.error}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs uppercase">{job.format}</td>
                        <td className="px-4 py-3">
                          <Badge tone={jobStatusTone(job.status)}>{job.status}</Badge>
                        </td>
                        <td className="px-4 py-3 text-sm tabular-nums">
                          <div>{job.recordCount != null ? `${job.recordCount.toLocaleString()} rows` : '—'}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">{formatBytes(job.fileSize)}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                          <div>{new Date(job.requestedAt).toLocaleString()}</div>
                          <div className="font-mono text-slate-500 dark:text-slate-400">by {job.requestedBy}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                          {new Date(job.expiresAt).toLocaleDateString()}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            {(job.status === 'pending' || job.status === 'failed') && canWrite && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  clearFeedback();
                                  processJobMutation.mutate(job.id);
                                }}
                                disabled={busy}
                              >
                                <Play className="h-3.5 w-3.5" />
                                {busy ? 'Processing…' : 'Process Now'}
                              </Button>
                            )}
                            {job.status === 'completed' && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => void handleDownload(job.id, filename)}
                                disabled={downloading}
                              >
                                <Download className="h-3.5 w-3.5" />
                                {downloading ? 'Downloading…' : 'Download'}
                              </Button>
                            )}
                            {canWrite && (
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label={`Delete export job ${job.id}`}
                                onClick={() => {
                                  clearFeedback();
                                  setConfirmDeleteJob(job);
                                }}
                              >
                                <Trash2 className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </Table>
                <Pager
                  page={jobFilters.page}
                  pageSize={JOB_PAGE_SIZE}
                  total={jobsQuery.data.total}
                  onPage={(page) => setJobFilters({ ...jobFilters, page })}
                />
              </>
            )}
          </Card>
        </>
      )}

      {activeTab === 'gdpr' && (
        <>
          <PageHeader
            title="GDPR / CCPA Privacy Requests"
            subtitle="Track subject access exports, portability packages, and user erasure requests"
            actions={
              <div className="flex flex-wrap gap-2">
                <Select
                  aria-label="Filter GDPR requests by status"
                  value={gdprStatusFilter}
                  onChange={(e) => {
                    setGdprStatusFilter(e.target.value);
                    setGdprPage(1);
                  }}
                  className="w-40"
                >
                  <option value="">All Status</option>
                  <option value="pending">Pending</option>
                  <option value="completed">Completed</option>
                  <option value="rejected">Rejected</option>
                </Select>
                <Button
                  onClick={() => {
                    clearFeedback();
                    setGdprModalOpen(true);
                  }}
                  disabled={!canWrite}
                >
                  <Shield className="h-4 w-4" /> New Privacy Request
                </Button>
              </div>
            }
          />

          <Card>
            {gdprQuery.isLoading || gdprQuery.error ? (
              <QueryNotice error={gdprQuery.error} onRetry={gdprQuery.refetch} loadingLabel="Loading privacy requests…" />
            ) : !gdprQuery.data?.items.length ? (
              <Empty>No GDPR or privacy requests found.</Empty>
            ) : (
              <>
                <Table head={['User ID', 'Request Type', 'Reason', 'Status', 'Requested', 'Verified', 'Processed', 'Actions']}>
                  {gdprQuery.data.items.map((req) => {
                    const processing = processGdprMutation.isPending && processGdprMutation.variables === req.id;
                    const downloading = req.exportJobId ? downloadingId === req.exportJobId : false;
                    return (
                      <tr key={req.id}>
                        <td className="px-4 py-3 font-mono text-xs">{req.userId}</td>
                        <td className="px-4 py-3">
                          <Badge tone={req.type === 'erasure' || req.type === 'deletion' ? 'red' : 'blue'}>
                            {req.type}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 max-w-xs truncate text-xs text-slate-600 dark:text-slate-300" title={req.reason ?? ''}>
                          {req.reason || '—'}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={gdprStatusTone(req.status)}>{req.status}</Badge>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                          {new Date(req.requestedAt).toLocaleString()}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={req.verified ? 'green' : 'amber'}>{req.verified ? 'Verified' : 'Pending'}</Badge>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                          {req.processedAt ? new Date(req.processedAt).toLocaleString() : '—'}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-2">
                            {req.status === 'pending' && canWrite && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  clearFeedback();
                                  processGdprMutation.mutate(req.id);
                                }}
                                disabled={processing}
                              >
                                <Play className="h-3.5 w-3.5" />
                                {processing ? 'Processing…' : 'Process'}
                              </Button>
                            )}
                            {req.status === 'completed' && req.exportJobId && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() =>
                                  void handleDownload(req.exportJobId!, `gdpr-${req.type}-${req.userId}.json`)
                                }
                                disabled={downloading}
                              >
                                <Download className="h-3.5 w-3.5" />
                                {downloading ? 'Downloading…' : 'Download Data'}
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </Table>
                <Pager
                  page={gdprPage}
                  pageSize={JOB_PAGE_SIZE}
                  total={gdprQuery.data.total}
                  onPage={setGdprPage}
                />
              </>
            )}
          </Card>
        </>
      )}

      {activeTab === 'scheduled' && (
        <>
          <PageHeader
            title="Scheduled Exports"
            subtitle="Automated recurring export pipelines and manual trigger runs"
            actions={
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  onClick={() => {
                    clearFeedback();
                    runScheduledMutation.mutate();
                  }}
                  disabled={!canWrite || runScheduledMutation.isPending}
                >
                  <Play className="h-4 w-4" />
                  {runScheduledMutation.isPending ? 'Running Due Jobs…' : 'Run All Due Now'}
                </Button>
                <Button
                  onClick={() => {
                    clearFeedback();
                    setScheduleModalOpen(true);
                  }}
                  disabled={!canWrite}
                >
                  <Plus className="h-4 w-4" /> New Schedule
                </Button>
              </div>
            }
          />

          <Card>
            {scheduledQuery.isLoading || scheduledQuery.error ? (
              <QueryNotice
                error={scheduledQuery.error}
                onRetry={scheduledQuery.refetch}
                loadingLabel="Loading scheduled exports…"
              />
            ) : !scheduledQuery.data?.length ? (
              <Empty>No scheduled exports configured.</Empty>
            ) : (
              <Table head={['Name', 'Type', 'Format', 'Cadence', 'Destination', 'Enabled', 'Last Run', 'Next Run', 'Actions']}>
                {scheduledQuery.data.map((sched) => (
                  <tr key={sched.id}>
                    <td className="px-4 py-3 font-medium">{sched.name}</td>
                    <td className="px-4 py-3 font-mono text-xs">{sched.type}</td>
                    <td className="px-4 py-3 font-mono text-xs uppercase">{sched.format}</td>
                    <td className="px-4 py-3 text-xs">
                      <Badge tone="blue">{sched.schedule}</Badge>
                      {sched.cronExpression && (
                        <div className="mt-1 font-mono text-slate-500 dark:text-slate-400">{sched.cronExpression}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{sched.destination || 'local'}</td>
                    <td className="px-4 py-3">
                      <Toggle
                        checked={sched.enabled}
                        ariaLabel={`Toggle schedule ${sched.name}`}
                        disabled={!canWrite || toggleScheduleMutation.isPending}
                        onChange={(enabled) => {
                          clearFeedback();
                          toggleScheduleMutation.mutate({ id: sched.id, enabled });
                        }}
                      />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                      {sched.lastRun ? new Date(sched.lastRun).toLocaleString() : 'Never'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                      {new Date(sched.nextRun).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      {canWrite && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Delete schedule ${sched.name}`}
                          onClick={() => {
                            clearFeedback();
                            deleteScheduleMutation.mutate(sched.id);
                          }}
                          disabled={deleteScheduleMutation.isPending}
                        >
                          <Trash2 className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </>
      )}

      {activeTab === 'retention' && (
        <>
          <PageHeader
            title="Data Retention Policies"
            subtitle="Configure automated cleanup thresholds for RequestLog, UserTelemetryEvent, and ExportJob"
            actions={
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  onClick={() => {
                    clearFeedback();
                    runRetentionMutation.mutate();
                  }}
                  disabled={!canWrite || runRetentionMutation.isPending}
                >
                  <Clock className="h-4 w-4" />
                  {runRetentionMutation.isPending ? 'Enforcing…' : 'Run Retention Now'}
                </Button>
                <Button onClick={openRetentionCreate} disabled={!canWrite}>
                  <Plus className="h-4 w-4" /> New Policy
                </Button>
              </div>
            }
          />

          <Card>
            {retentionQuery.isLoading || retentionQuery.error ? (
              <QueryNotice
                error={retentionQuery.error}
                onRetry={retentionQuery.refetch}
                loadingLabel="Loading retention policies…"
              />
            ) : !retentionQuery.data?.length ? (
              <Empty>No data retention policies configured.</Empty>
            ) : (
              <Table head={['Entity Type', 'Retention (days)', 'Archive After', 'Delete After', 'Enabled', 'Last Run', 'Next Run', 'Actions']}>
                {retentionQuery.data.map((policy) => (
                  <tr key={policy.id}>
                    <td className="px-4 py-3 font-mono text-xs font-semibold">{policy.entityType}</td>
                    <td className="px-4 py-3 font-mono">{policy.retentionDays}d</td>
                    <td className="px-4 py-3 font-mono text-xs">{policy.archiveAfterDays != null ? `${policy.archiveAfterDays}d` : '—'}</td>
                    <td className="px-4 py-3 font-mono text-xs">{policy.deleteAfterDays != null ? `${policy.deleteAfterDays}d` : '—'}</td>
                    <td className="px-4 py-3">
                      <Toggle
                        checked={policy.enabled}
                        ariaLabel={`Toggle retention policy ${policy.entityType}`}
                        disabled={!canWrite || toggleRetentionMutation.isPending}
                        onChange={(enabled) => {
                          clearFeedback();
                          toggleRetentionMutation.mutate({ id: policy.id, enabled });
                        }}
                      />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                      {policy.lastRun ? new Date(policy.lastRun).toLocaleString() : 'Never'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                      {policy.nextRun ? new Date(policy.nextRun).toLocaleString() : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <Button variant="secondary" size="sm" onClick={() => openRetentionEdit(policy)} disabled={!canWrite}>
                        Edit
                      </Button>
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </>
      )}

      {activeTab === 'create' && (
        <>
          <PageHeader title="Create Export Job" subtitle="Generate a downloadable dataset snapshot (up to 5,000 rows per job)" />
          <Card>
            <form
              className="space-y-5"
              onSubmit={(e) => {
                e.preventDefault();
                clearFeedback();
                let parsedExtra: Record<string, unknown> = {};
                try {
                  const candidate = JSON.parse(extraFilterJson);
                  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
                    setFilterJsonError('Enter a valid JSON object, e.g. {"userId":"..."}.');
                    return;
                  }
                  parsedExtra = candidate as Record<string, unknown>;
                } catch {
                  setFilterJsonError('Invalid JSON object syntax.');
                  return;
                }
                setFilterJsonError(null);
                const mergedFilters: Record<string, unknown> = { ...parsedExtra };
                if (createUserId.trim()) mergedFilters.userId = createUserId.trim();
                if (createFromDate) mergedFilters.fromDate = createFromDate;
                if (createToDate) mergedFilters.toDate = createToDate;
                createJobMutation.mutate({
                  type: createType,
                  format: createFormat,
                  filters: mergedFilters,
                  runNow: processImmediately,
                });
              }}
            >
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Dataset Type">
                  <Select value={createType} onChange={(e) => setCreateType(e.target.value as ExportType)}>
                    {EXPORT_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Output Format">
                  <Select value={createFormat} onChange={(e) => setCreateFormat(e.target.value as ExportFormat)}>
                    <option value="json">JSON</option>
                    <option value="csv">CSV</option>
                  </Select>
                </Field>
              </div>

              <div className="grid gap-4 md:grid-cols-3">
                <Field label="Scope by User ID (optional)">
                  <Input
                    value={createUserId}
                    onChange={(e) => setCreateUserId(e.target.value)}
                    placeholder="user_cuid_optional"
                  />
                </Field>
                <Field label="From Date (optional)">
                  <Input type="date" value={createFromDate} onChange={(e) => setCreateFromDate(e.target.value)} />
                </Field>
                <Field label="To Date (optional)">
                  <Input type="date" value={createToDate} onChange={(e) => setCreateToDate(e.target.value)} />
                </Field>
              </div>

              <Field
                label="Additional Filters (JSON)"
                error={filterJsonError ?? undefined}
                hint="Merged with User ID and date filters above"
              >
                <Textarea
                  value={extraFilterJson}
                  onChange={(e) => {
                    setExtraFilterJson(e.target.value);
                    setFilterJsonError(null);
                  }}
                  rows={4}
                  className="font-mono text-xs"
                />
              </Field>

              <Toggle
                checked={processImmediately}
                onChange={setProcessImmediately}
                label="Process export file immediately after creating job"
              />

              <div className="flex justify-end gap-3 border-t border-slate-100 pt-4 dark:border-slate-700">
                <Button type="button" variant="secondary" onClick={() => setActiveTab('jobs')}>
                  Cancel
                </Button>
                <Button type="submit" disabled={!canWrite || createJobMutation.isPending}>
                  {createJobMutation.isPending ? 'Creating…' : processImmediately ? 'Create & Process Export' : 'Queue Export Job'}
                </Button>
              </div>
            </form>
          </Card>
        </>
      )}

      {/* Delete Export Job confirmation modal */}
      <Modal
        open={Boolean(confirmDeleteJob)}
        onClose={() => setConfirmDeleteJob(null)}
        title="Delete Export Job"
      >
        {confirmDeleteJob && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Permanently delete export job <span className="font-mono font-semibold">{confirmDeleteJob.id}</span> ({confirmDeleteJob.type}) and its generated file on disk?
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirmDeleteJob(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                onClick={() => deleteJobMutation.mutate(confirmDeleteJob.id)}
                disabled={deleteJobMutation.isPending}
              >
                {deleteJobMutation.isPending ? 'Deleting…' : 'Delete Job'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* New GDPR Request modal */}
      <Modal open={gdprModalOpen} onClose={() => setGdprModalOpen(false)} title="Create GDPR / Privacy Request">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            createGdprMutation.mutate({
              userId: gdprForm.userId.trim(),
              type: gdprForm.type,
              ...(gdprForm.reason.trim() ? { reason: gdprForm.reason.trim() } : {}),
            });
          }}
        >
          <Field label="Target User ID">
            <Input
              required
              value={gdprForm.userId}
              onChange={(e) => setGdprForm({ ...gdprForm, userId: e.target.value })}
              placeholder="Enter exact user ID"
            />
          </Field>
          <Field label="Request Type">
            <Select
              value={gdprForm.type}
              onChange={(e) => setGdprForm({ ...gdprForm, type: e.target.value as GdprType })}
            >
              {GDPR_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Reason / Reference Ticket (optional)">
            <Textarea
              value={gdprForm.reason}
              onChange={(e) => setGdprForm({ ...gdprForm, reason: e.target.value })}
              placeholder="e.g. Support ticket #4821"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setGdprModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createGdprMutation.isPending || gdprForm.userId.trim().length < 2}>
              {createGdprMutation.isPending ? 'Creating…' : 'Create Request'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* New Scheduled Export modal */}
      <Modal open={scheduleModalOpen} onClose={() => setScheduleModalOpen(false)} title="Create Scheduled Export">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            createScheduleMutation.mutate({
              name: scheduleForm.name.trim(),
              type: scheduleForm.type,
              format: scheduleForm.format,
              schedule: scheduleForm.schedule,
              ...(scheduleForm.cronExpression.trim() ? { cronExpression: scheduleForm.cronExpression.trim() } : {}),
              destination: scheduleForm.destination.trim() || 'local',
              enabled: scheduleForm.enabled,
              filters: {},
            });
          }}
        >
          <Field label="Schedule Name">
            <Input
              required
              minLength={2}
              value={scheduleForm.name}
              onChange={(e) => setScheduleForm({ ...scheduleForm, name: e.target.value })}
              placeholder="Daily Financial Snapshot"
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Dataset Type">
              <Select
                value={scheduleForm.type}
                onChange={(e) => setScheduleForm({ ...scheduleForm, type: e.target.value as ExportType })}
              >
                {EXPORT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Format">
              <Select
                value={scheduleForm.format}
                onChange={(e) => setScheduleForm({ ...scheduleForm, format: e.target.value as ExportFormat })}
              >
                <option value="json">JSON</option>
                <option value="csv">CSV</option>
              </Select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Cadence">
              <Select
                value={scheduleForm.schedule}
                onChange={(e) =>
                  setScheduleForm({
                    ...scheduleForm,
                    schedule: e.target.value as 'daily' | 'weekly' | 'monthly' | 'custom',
                  })
                }
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="custom">Custom Cron</option>
              </Select>
            </Field>
            <Field label="Destination">
              <Select
                value={scheduleForm.destination}
                onChange={(e) => setScheduleForm({ ...scheduleForm, destination: e.target.value })}
              >
                <option value="local">Local Vault (/exports)</option>
                <option value="s3">S3 Bucket</option>
                <option value="gcs">GCS Bucket</option>
              </Select>
            </Field>
          </div>
          {scheduleForm.schedule === 'custom' && (
            <Field label="Cron Expression">
              <Input
                value={scheduleForm.cronExpression}
                onChange={(e) => setScheduleForm({ ...scheduleForm, cronExpression: e.target.value })}
                placeholder="0 2 * * *"
                className="font-mono"
              />
            </Field>
          )}
          <Toggle
            checked={scheduleForm.enabled}
            onChange={(enabled) => setScheduleForm({ ...scheduleForm, enabled })}
            label="Enable schedule immediately"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setScheduleModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createScheduleMutation.isPending || scheduleForm.name.trim().length < 2}>
              {createScheduleMutation.isPending ? 'Saving…' : 'Create Schedule'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Create / Edit Retention Policy modal */}
      <Modal
        open={retentionModalOpen}
        onClose={() => {
          setRetentionModalOpen(false);
          setEditingRetentionId(null);
        }}
        title={editingRetentionId ? 'Update Retention Policy' : 'Create / Upsert Retention Policy'}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const archiveDays = retentionForm.archiveAfterDays.trim()
              ? Number(retentionForm.archiveAfterDays)
              : null;
            const deleteDays = retentionForm.deleteAfterDays.trim()
              ? Number(retentionForm.deleteAfterDays)
              : null;
            saveRetentionMutation.mutate({
              entityType: retentionForm.entityType.trim(),
              retentionDays: Number(retentionForm.retentionDays),
              archiveAfterDays: archiveDays && Number.isFinite(archiveDays) ? archiveDays : null,
              deleteAfterDays: deleteDays && Number.isFinite(deleteDays) ? deleteDays : null,
              enabled: retentionForm.enabled,
            });
          }}
        >
          <Field
            label="Entity Type"
            hint="Supported enforcement handlers: RequestLog, UserTelemetryEvent, ExportJob"
          >
            <Input
              required
              disabled={Boolean(editingRetentionId)}
              value={retentionForm.entityType}
              onChange={(e) => setRetentionForm({ ...retentionForm, entityType: e.target.value })}
              list="retention-entity-presets"
              placeholder="RequestLog"
              className="font-mono"
            />
            <datalist id="retention-entity-presets">
              <option value="RequestLog" />
              <option value="UserTelemetryEvent" />
              <option value="ExportJob" />
            </datalist>
          </Field>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Retention Days">
              <Input
                type="number"
                min={1}
                max={3650}
                required
                value={retentionForm.retentionDays}
                onChange={(e) => setRetentionForm({ ...retentionForm, retentionDays: Number(e.target.value) || 1 })}
              />
            </Field>
            <Field label="Archive After (days)">
              <Input
                type="number"
                min={1}
                max={3650}
                value={retentionForm.archiveAfterDays}
                onChange={(e) => setRetentionForm({ ...retentionForm, archiveAfterDays: e.target.value })}
                placeholder="Optional"
              />
            </Field>
            <Field label="Delete After (days)">
              <Input
                type="number"
                min={1}
                max={3650}
                value={retentionForm.deleteAfterDays}
                onChange={(e) => setRetentionForm({ ...retentionForm, deleteAfterDays: e.target.value })}
                placeholder="Optional"
              />
            </Field>
          </div>

          <Toggle
            checked={retentionForm.enabled}
            onChange={(enabled) => setRetentionForm({ ...retentionForm, enabled })}
            label="Policy active"
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setRetentionModalOpen(false);
                setEditingRetentionId(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saveRetentionMutation.isPending || retentionForm.entityType.trim().length < 2}>
              {saveRetentionMutation.isPending ? 'Saving…' : 'Save Policy'}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
