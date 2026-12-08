import { useLocation } from 'react-router';
import { useEffect, useState } from 'react';
import { IncidentForm, IncidentStatus } from '../components/IncidentForm';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Clock,
  Plus,
  Zap,
  FileText,
  Trash2,
  Play,
  CheckCircle2,
} from 'lucide-react';
import { api, can } from '../lib/api';
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorBox,
  Field,
  Input,
  Modal,
  PageHeader,
  Pager,
  QueryNotice,
  Select,
  Table,
  TabBar,
  Textarea,
  Toggle,
} from '../components/ui';
import { IncidentTimeline, type TimelineEvent } from '../components/IncidentTimeline';
import { MetricWidget, MetricGrid } from '../components/MetricWidget';

interface Incident {
  id: string;
  title: string;
  description: string;
  severity: 'SEV1' | 'SEV2' | 'SEV3' | 'SEV4';
  status: 'open' | 'investigating' | 'mitigating' | 'resolved' | 'closed';
  type: 'outage' | 'degradation' | 'security' | 'data' | 'performance' | 'payment' | 'fraud';
  source: string;
  affectedServices: string[];
  affectedUsers: number;
  assignee?: string | null;
  commander?: string | null;
  createdAt: string;
  updatedAt: string;
  acknowledgedAt?: string | null;
  resolvedAt?: string | null;
  closedAt?: string | null;
  timeline: TimelineEvent[];
  runbookId?: string | null;
}

interface RunbookStep {
  order: number;
  title: string;
  action: string;
  automated: boolean;
}

interface Runbook {
  id: string;
  name: string;
  description: string;
  triggerConditions: string[];
  steps: RunbookStep[];
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

interface MaintenanceWindow {
  id: string;
  name: string;
  description: string;
  scheduledStart: string;
  scheduledEnd: string;
  actualStart?: string | null;
  actualEnd?: string | null;
  status: 'scheduled' | 'active' | 'in_progress' | 'completed' | 'cancelled';
  affectedServices: string[];
  notificationSent: boolean;
  createdBy: string;
  createdAt: string;
}

interface AlertRule {
  id: string;
  name: string;
  description: string;
  metric: string;
  condition: string;
  threshold: number;
  windowMinutes: number;
  severity: 'SEV1' | 'SEV2' | 'SEV3' | 'SEV4' | 'low' | 'medium' | 'high' | 'critical';
  enabled: boolean;
  notificationChannels: Array<{ type?: string; enabled?: boolean } | string>;
  cooldownMinutes: number;
  lastTriggered?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface PostMortem {
  id: string;
  incidentId: string;
  summary: string;
  rootCause: string;
  impact: unknown;
  lessonsLearned: unknown;
  actionItems: unknown[];
  status?: 'draft' | 'published';
  publishedAt?: string | null;
  createdAt: string;
  createdBy: string;
}

function isWindowActive(status?: string | null) {
  return status === 'active' || status === 'in_progress';
}

export function IncidentResponse() {
  const qc = useQueryClient();
  const writable = can('incidents.write');
  const [activeTab, setActiveTab] = useState<'incidents' | 'runbooks' | 'maintenance' | 'alerts' | 'postmortems'>('incidents');
  const { pathname } = useLocation();
  useEffect(() => {
    const tabsByRoute: Record<string, typeof activeTab> = {
      '/runbooks': 'runbooks',
      '/maintenance': 'maintenance',
      '/alerts': 'alerts',
    };
    setActiveTab(tabsByRoute[pathname] ?? 'incidents');
  }, [pathname]);

  const [filters, setFilters] = useState({ status: '', severity: '', type: '' });
  const [page, setPage] = useState(1);
  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(null);
  const [createModal, setCreateModal] = useState<
    null | 'incident' | 'runbook' | 'maintenance' | 'alert' | 'postmortem'
  >(null);
  const [postMortemIncidentId, setPostMortemIncidentId] = useState('');
  const [actionError, setActionError] = useState<unknown>(null);
  const [actionNotice, setActionNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const tabs = [
    { id: 'incidents', label: 'Incidents', icon: AlertTriangle },
    { id: 'runbooks', label: 'Runbooks', icon: FileText },
    { id: 'maintenance', label: 'Maintenance', icon: Clock },
    { id: 'alerts', label: 'Alert Rules', icon: Zap },
    { id: 'postmortems', label: 'Post-Mortems', icon: FileText },
  ];

  const { data: incidents, error, isLoading, refetch } = useQuery({
    queryKey: ['incidents', filters, page],
    queryFn: () =>
      api<{ items: Incident[]; total: number }>(
        `/v1/admin/enterprise/incidents?${new URLSearchParams({
          ...filters,
          page: String(page),
          pageSize: '20',
        })}`,
      ),
  });

  const { data: runbooks, error: runbooksError, refetch: refetchRunbooks } = useQuery({
    queryKey: ['runbooks'],
    queryFn: () => api<Runbook[]>('/v1/admin/enterprise/incidents/runbooks'),
  });

  const { data: maintenance, error: maintenanceError, refetch: refetchMaintenance } = useQuery({
    queryKey: ['maintenance'],
    queryFn: () => api<MaintenanceWindow[]>('/v1/admin/enterprise/incidents/maintenance'),
  });

  const { data: alertRules, error: alertRulesError, refetch: refetchAlerts } = useQuery({
    queryKey: ['alert-rules'],
    queryFn: () => api<AlertRule[]>('/v1/admin/enterprise/incidents/alert-rules'),
  });

  const { data: activeMaintenance, refetch: refetchActiveMaintenance } = useQuery({
    queryKey: ['active-maintenance'],
    queryFn: () => api<MaintenanceWindow | null>('/v1/admin/enterprise/incidents/maintenance/active'),
    refetchInterval: 60000,
  });

  const { data: postmortems, error: postmortemsError, refetch: refetchPostMortems } = useQuery({
    queryKey: ['postmortems'],
    queryFn: () => api<PostMortem[]>('/v1/admin/enterprise/incidents/postmortems'),
    enabled: activeTab === 'postmortems',
  });

  async function postIncidentComment(incidentId: string, event: Omit<TimelineEvent, 'id' | 'incidentId' | 'createdAt'>) {
    const updated = await api<Incident | { timeline?: TimelineEvent[] }>(
      `/v1/admin/enterprise/incidents/${encodeURIComponent(incidentId)}/comments`,
      {
        method: 'POST',
        json: { comment: event.description },
      },
    );
    await refetch();
    if (updated && 'timeline' in updated && Array.isArray(updated.timeline)) {
      setSelectedIncident((curr) => (curr && curr.id === incidentId ? { ...curr, timeline: updated.timeline! } : curr));
    } else {
      setSelectedIncident((curr) =>
        curr && curr.id === incidentId
          ? {
              ...curr,
              timeline: [
                ...(curr.timeline ?? []),
                {
                  ...event,
                  id: `local-${Date.now()}`,
                  createdAt: new Date().toISOString(),
                },
              ],
            }
          : curr,
      );
    }
  }

  async function executeRunbookOnIncident(incidentId: string, runbook: Runbook) {
    setBusy(true);
    setActionError(null);
    setActionNotice('');
    try {
      const updated = await api<Incident>(
        `/v1/admin/enterprise/incidents/${encodeURIComponent(incidentId)}/runbook/${encodeURIComponent(runbook.id)}/step`,
        {
          method: 'POST',
          json: {
            completed: true,
            status: 'completed',
            notes: `Executed runbook "${runbook.name}" (${runbook.steps.length} step${runbook.steps.length === 1 ? '' : 's'})`,
          },
        },
      );
      if (updated && 'id' in updated) {
        setSelectedIncident((curr) => (curr && curr.id === incidentId ? updated : curr));
      }
      await refetch();
      setActionNotice(`Runbook "${runbook.name}" step recorded on incident ${incidentId.slice(0, 10)}.`);
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
    }
  }

  async function deleteRunbook(id: string) {
    if (!window.confirm('Delete this runbook?')) return;
    setBusy(true);
    setActionError(null);
    try {
      await api(`/v1/admin/enterprise/incidents/runbooks/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await refetchRunbooks();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
    }
  }

  async function updateMaintenanceStatus(id: string, status: 'active' | 'completed' | 'cancelled') {
    setBusy(true);
    setActionError(null);
    try {
      await api(`/v1/admin/enterprise/incidents/maintenance/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        json: { status },
      });
      await Promise.all([refetchMaintenance(), refetchActiveMaintenance()]);
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
    }
  }

  async function toggleAlertRule(rule: AlertRule) {
    setBusy(true);
    setActionError(null);
    try {
      await api(`/v1/admin/enterprise/incidents/alert-rules/${encodeURIComponent(rule.id)}`, {
        method: 'PATCH',
        json: { enabled: !rule.enabled },
      });
      await refetchAlerts();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
    }
  }

  async function deleteAlertRule(id: string) {
    if (!window.confirm('Delete this alert rule?')) return;
    setBusy(true);
    setActionError(null);
    try {
      await api(`/v1/admin/enterprise/incidents/alert-rules/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await refetchAlerts();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
    }
  }

  async function evaluateAlertRules() {
    setBusy(true);
    setActionError(null);
    setActionNotice('');
    try {
      const res = await api<{ evaluated?: number; triggered?: number }>(
        '/v1/admin/enterprise/incidents/alert-rules/evaluate',
        { method: 'POST' },
      );
      setActionNotice(
        `Evaluated ${res.evaluated ?? alertRules?.length ?? 0} alert rule(s); ${res.triggered ?? 0} triggered.`,
      );
      await Promise.all([refetchAlerts(), refetch()]);
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
    }
  }

  async function publishPostMortem(id: string) {
    setBusy(true);
    setActionError(null);
    try {
      await api(`/v1/admin/enterprise/incidents/postmortems/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        json: { status: 'published' },
      });
      await refetchPostMortems();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
    }
  }

  const renderModals = () => (
    <>
      <Modal open={createModal === 'incident'} onClose={() => setCreateModal(null)} title="Create Incident">
        <IncidentForm
          onSaved={() => {
            setCreateModal(null);
            void refetch();
          }}
        />
      </Modal>

      <Modal
        open={createModal === 'runbook'}
        onClose={() => setCreateModal(null)}
        title="Create Runbook"
        wide
      >
        <RunbookFormModal
          onClose={() => setCreateModal(null)}
          onSaved={async () => {
            setCreateModal(null);
            await refetchRunbooks();
          }}
        />
      </Modal>

      <Modal
        open={createModal === 'maintenance'}
        onClose={() => setCreateModal(null)}
        title="Schedule Maintenance Window"
      >
        <MaintenanceFormModal
          onClose={() => setCreateModal(null)}
          onSaved={async () => {
            setCreateModal(null);
            await Promise.all([refetchMaintenance(), refetchActiveMaintenance()]);
          }}
        />
      </Modal>

      <Modal
        open={createModal === 'alert'}
        onClose={() => setCreateModal(null)}
        title="Create Alert Rule"
      >
        <AlertRuleFormModal
          onClose={() => setCreateModal(null)}
          onSaved={async () => {
            setCreateModal(null);
            await refetchAlerts();
          }}
        />
      </Modal>

      <Modal
        open={createModal === 'postmortem'}
        onClose={() => setCreateModal(null)}
        title="Create Post-Mortem"
        wide
      >
        <PostMortemFormModal
          incidents={incidents?.items ?? []}
          initialIncidentId={postMortemIncidentId}
          onClose={() => setCreateModal(null)}
          onSaved={async () => {
            setCreateModal(null);
            setActiveTab('postmortems');
            await Promise.all([refetchPostMortems(), qc.invalidateQueries({ queryKey: ['postmortems'] })]);
          }}
        />
      </Modal>

      <Modal
        open={!!selectedIncident}
        onClose={() => setSelectedIncident(null)}
        title={selectedIncident ? `${selectedIncident.severity} · ${selectedIncident.title}` : 'Incident'}
        wide
      >
        {selectedIncident && (
          <div className="space-y-5">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm dark:border-slate-700 dark:bg-slate-800/60">
              <p className="whitespace-pre-wrap break-words">{selectedIncident.description}</p>
              <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-600 dark:text-slate-300">
                <Badge tone="blue">{selectedIncident.type}</Badge>
                <span>Services: {selectedIncident.affectedServices?.join(', ') || 'Unspecified'}</span>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <IncidentStatus
                id={selectedIncident.id}
                status={selectedIncident.status}
                onSaved={(status) => {
                  setSelectedIncident({ ...selectedIncident, status: status as Incident['status'] });
                  void refetch();
                }}
              />

              {writable && runbooks && runbooks.length > 0 && (
                <div className="flex items-end gap-2">
                  <Field label="Execute Runbook on Incident" className="flex-1">
                    <Select
                      defaultValue=""
                      onChange={(e) => {
                        const rb = runbooks.find((r) => r.id === e.target.value);
                        if (rb) {
                          void executeRunbookOnIncident(selectedIncident.id, rb);
                          e.target.value = '';
                        }
                      }}
                    >
                      <option value="">Select a runbook to execute…</option>
                      {runbooks.map((rb) => (
                        <option key={rb.id} value={rb.id}>
                          {rb.name} ({rb.steps.length} steps)
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
              )}
            </div>

            {(selectedIncident.status === 'resolved' || selectedIncident.status === 'closed') && writable && (
              <div className="flex justify-end">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setPostMortemIncidentId(selectedIncident.id);
                    setSelectedIncident(null);
                    setCreateModal('postmortem');
                  }}
                >
                  <FileText className="h-4 w-4" /> Create Post-Mortem
                </Button>
              </div>
            )}

            <IncidentTimeline
              events={Array.isArray(selectedIncident.timeline) ? selectedIncident.timeline : []}
              onAddEvent={
                writable
                  ? (ev) => postIncidentComment(selectedIncident.id, ev)
                  : undefined
              }
            />
          </div>
        )}
      </Modal>
    </>
  );

  return (
    <>
      <TabBar
        tabs={tabs}
        value={activeTab}
        onChange={(id) => {
          setActionError(null);
          setActionNotice('');
          setActiveTab(id as typeof activeTab);
        }}
        label="Incident response sections"
      />
      {renderModals()}

      {Boolean(actionError) && (
        <div className="mb-4">
          <ErrorBox error={actionError} />
        </div>
      )}
      {actionNotice && (
        <div
          role="status"
          className="mb-4 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm font-medium text-emerald-800 dark:border-emerald-800 dark:bg-[#143b35] dark:text-[#8ee5c0]"
        >
          {actionNotice}
        </div>
      )}

      {activeTab === 'incidents' && (
        <>
          <PageHeader
            title="Incident Response"
            subtitle="Manage incidents, post timeline updates, execute runbooks, and coordinate recovery"
            actions={
              writable && (
                <Button onClick={() => setCreateModal('incident')}>
                  <Plus className="h-4 w-4" /> Create Incident
                </Button>
              )
            }
          />

          <MetricGrid columns={4}>
            <MetricWidget
              title="Open Incidents"
              value={incidents?.items?.filter((i) => i.status === 'open').length || 0}
              status={(incidents?.items?.filter((i) => i.status === 'open').length ?? 0) > 0 ? 'critical' : 'ok'}
            />
            <MetricWidget
              title="Investigating"
              value={incidents?.items?.filter((i) => i.status === 'investigating').length || 0}
              status={(incidents?.items?.filter((i) => i.status === 'investigating').length ?? 0) > 0 ? 'warning' : 'ok'}
            />
            <MetricWidget
              title="Mitigating"
              value={incidents?.items?.filter((i) => i.status === 'mitigating').length || 0}
              status="ok"
            />
            <MetricWidget
              title="Resolved (24h)"
              value={
                incidents?.items?.filter(
                  (i) => i.status === 'resolved' && new Date(i.resolvedAt || 0).getTime() > Date.now() - 86400000,
                ).length || 0
              }
              status="ok"
            />
          </MetricGrid>

          <div className="mt-4 flex flex-wrap gap-2">
            <Select
              aria-label="Filter by incident status"
              value={filters.status}
              onChange={(e) => {
                setFilters({ ...filters, status: e.target.value });
                setPage(1);
              }}
              className="w-40"
            >
              <option value="">All Status</option>
              <option value="open">Open</option>
              <option value="investigating">Investigating</option>
              <option value="mitigating">Mitigating</option>
              <option value="resolved">Resolved</option>
              <option value="closed">Closed</option>
            </Select>
            <Select
              aria-label="Filter by severity"
              value={filters.severity}
              onChange={(e) => {
                setFilters({ ...filters, severity: e.target.value });
                setPage(1);
              }}
              className="w-40"
            >
              <option value="">All Severity</option>
              <option value="SEV1">SEV1</option>
              <option value="SEV2">SEV2</option>
              <option value="SEV3">SEV3</option>
              <option value="SEV4">SEV4</option>
            </Select>
            <Select
              aria-label="Filter by incident type"
              value={filters.type}
              onChange={(e) => {
                setFilters({ ...filters, type: e.target.value });
                setPage(1);
              }}
              className="w-48"
            >
              <option value="">All Types</option>
              <option value="outage">Outage</option>
              <option value="degradation">Degradation</option>
              <option value="security">Security</option>
              <option value="data">Data</option>
              <option value="performance">Performance</option>
              <option value="payment">Payment</option>
              <option value="fraud">Fraud</option>
            </Select>
          </div>

          <Card className="mt-4">
            {error && <ErrorBox error={error} />}
            {isLoading ? (
              <QueryNotice error={null} onRetry={() => void refetch()} loadingLabel="Loading incidents…" />
            ) : !incidents?.items?.length ? (
              <Empty>No incidents found matching your filters.</Empty>
            ) : (
              <>
                <Table head={['ID', 'Title', 'Severity', 'Status', 'Type', 'Assignee', 'Created', 'Actions']}>
                  {incidents.items.map((incident) => (
                    <tr
                      key={incident.id}
                      onClick={() => setSelectedIncident(incident)}
                      className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <td className="px-4 py-3 font-mono text-xs">{incident.id.slice(0, 12)}</td>
                      <td className="max-w-xs truncate px-4 py-3 font-medium">{incident.title}</td>
                      <td className="px-4 py-3">
                        <Badge
                          tone={
                            incident.severity === 'SEV1'
                              ? 'red'
                              : incident.severity === 'SEV2'
                                ? 'amber'
                                : incident.severity === 'SEV3'
                                  ? 'blue'
                                  : 'gray'
                          }
                        >
                          {incident.severity}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          tone={
                            incident.status === 'open'
                              ? 'red'
                              : incident.status === 'investigating'
                                ? 'amber'
                                : incident.status === 'mitigating'
                                  ? 'blue'
                                  : incident.status === 'resolved'
                                    ? 'green'
                                    : 'gray'
                          }
                        >
                          {incident.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 capitalize">{incident.type}</td>
                      <td className="px-4 py-3 text-sm">{incident.assignee || '—'}</td>
                      <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                        {new Date(incident.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-3">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedIncident(incident);
                          }}
                        >
                          Open
                        </Button>
                      </td>
                    </tr>
                  ))}
                </Table>
                <Pager page={page} pageSize={20} total={incidents.total || 0} onPage={setPage} />
              </>
            )}
          </Card>
        </>
      )}

      {activeTab === 'runbooks' && (
        <>
          <PageHeader
            title="Runbooks"
            subtitle="Standardized incident response procedures executable directly on active incidents"
            actions={
              writable && (
                <Button onClick={() => setCreateModal('runbook')}>
                  <Plus className="h-4 w-4" /> Create Runbook
                </Button>
              )
            }
          />

          <Card>
            {runbooksError ? (
              <ErrorBox error={runbooksError} />
            ) : !runbooks ? (
              <QueryNotice error={null} onRetry={() => void refetchRunbooks()} loadingLabel="Loading runbooks…" />
            ) : !runbooks.length ? (
              <Empty>No runbooks created yet.</Empty>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-700">
                {runbooks.map((rb) => (
                  <div key={rb.id} className="py-4 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <h3 className="font-bold">{rb.name}</h3>
                        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{rb.description}</p>
                        <div className="mt-2 flex flex-wrap gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <Badge tone="blue">{rb.steps.length} steps</Badge>
                          <span>Created by {rb.createdBy}</span>
                          <span>{new Date(rb.createdAt).toLocaleDateString()}</span>
                        </div>
                        {rb.steps.length > 0 && (
                          <ol className="mt-3 list-decimal space-y-1 pl-5 text-xs text-slate-600 dark:text-slate-300">
                            {rb.steps.map((st, idx) => (
                              <li key={idx}>
                                <span className="font-semibold">{st.title}:</span> {st.action}
                              </li>
                            ))}
                          </ol>
                        )}
                      </div>
                      {writable && (
                        <div className="flex items-center gap-2">
                          {incidents?.items?.[0] && (
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={busy}
                              onClick={() => void executeRunbookOnIncident(incidents.items[0].id, rb)}
                            >
                              <Play className="h-3.5 w-3.5" /> Run on Latest Incident
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-rose-700"
                            aria-label={`Delete runbook ${rb.name}`}
                            disabled={busy}
                            onClick={() => void deleteRunbook(rb.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      )}

      {activeTab === 'maintenance' && (
        <>
          {(() => {
            const isActive = isWindowActive(activeMaintenance?.status);
            return (
              <>
                <PageHeader
                  title="Maintenance Windows"
                  subtitle="Schedule, start, and complete planned platform maintenance windows"
                  actions={
                    writable && (
                      <div className="flex flex-wrap gap-2">
                        {isActive && activeMaintenance && (
                          <Button
                            variant="danger"
                            size="sm"
                            disabled={busy}
                            onClick={() => void updateMaintenanceStatus(activeMaintenance.id, 'completed')}
                          >
                            End Maintenance Now
                          </Button>
                        )}
                        <Button onClick={() => setCreateModal('maintenance')}>
                          <Plus className="h-4 w-4" /> Schedule Maintenance
                        </Button>
                      </div>
                    )
                  }
                />

                {isActive && activeMaintenance && (
                  <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-4 dark:border-rose-800 dark:bg-[#44242c]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <span className="h-3 w-3 rounded-full bg-rose-500 motion-safe:animate-pulse" />
                        <span className="font-semibold text-rose-800 dark:text-[#ffb4bd]">
                          Maintenance in progress: {activeMaintenance.name}
                        </span>
                      </div>
                      <span className="font-mono text-xs text-rose-700 dark:text-[#ffb4bd]">
                        Scheduled end: {new Date(activeMaintenance.scheduledEnd).toLocaleString()}
                      </span>
                    </div>
                  </div>
                )}

                <Card>
                  {maintenanceError ? (
                    <ErrorBox error={maintenanceError} />
                  ) : !maintenance ? (
                    <QueryNotice
                      error={null}
                      onRetry={() => void refetchMaintenance()}
                      loadingLabel="Loading maintenance windows…"
                    />
                  ) : !maintenance.length ? (
                    <Empty>No maintenance windows scheduled.</Empty>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-700">
                      {maintenance.map((mw) => {
                        const mwActive = isWindowActive(mw.status);
                        return (
                          <div key={mw.id} className="py-4 first:pt-0 last:pb-0">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <div className="flex items-center gap-2">
                                  <h3 className="font-bold">{mw.name}</h3>
                                  <Badge
                                    tone={
                                      mwActive
                                        ? 'red'
                                        : mw.status === 'scheduled'
                                          ? 'blue'
                                          : mw.status === 'completed'
                                            ? 'green'
                                            : 'gray'
                                    }
                                  >
                                    {mw.status}
                                  </Badge>
                                </div>
                                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{mw.description}</p>
                                <div className="mt-2 flex flex-wrap gap-4 text-xs text-slate-500 dark:text-slate-400">
                                  <span>Start: {new Date(mw.scheduledStart).toLocaleString()}</span>
                                  <span>End: {new Date(mw.scheduledEnd).toLocaleString()}</span>
                                  <span>Services: {mw.affectedServices.join(', ') || 'All'}</span>
                                </div>
                              </div>
                              {writable && (
                                <div className="flex flex-wrap gap-1.5">
                                  {mw.status === 'scheduled' && (
                                    <>
                                      <Button
                                        size="sm"
                                        variant="secondary"
                                        disabled={busy}
                                        onClick={() => void updateMaintenanceStatus(mw.id, 'active')}
                                      >
                                        Start Now
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        className="text-rose-700"
                                        disabled={busy}
                                        onClick={() => void updateMaintenanceStatus(mw.id, 'cancelled')}
                                      >
                                        Cancel
                                      </Button>
                                    </>
                                  )}
                                  {mwActive && (
                                    <Button
                                      size="sm"
                                      variant="primary"
                                      disabled={busy}
                                      onClick={() => void updateMaintenanceStatus(mw.id, 'completed')}
                                    >
                                      Complete
                                    </Button>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>
              </>
            );
          })()}
        </>
      )}

      {activeTab === 'alerts' && (
        <>
          <PageHeader
            title="Alert Rules"
            subtitle="Configure metric threshold alerts and run manual evaluations"
            actions={
              writable && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" disabled={busy} onClick={() => void evaluateAlertRules()}>
                    <Play className="h-4 w-4" /> Evaluate Now
                  </Button>
                  <Button onClick={() => setCreateModal('alert')}>
                    <Plus className="h-4 w-4" /> Create Alert Rule
                  </Button>
                </div>
              )
            }
          />

          <Card>
            {alertRulesError ? (
              <ErrorBox error={alertRulesError} />
            ) : !alertRules ? (
              <QueryNotice error={null} onRetry={() => void refetchAlerts()} loadingLabel="Loading alert rules…" />
            ) : !alertRules.length ? (
              <Empty>No alert rules configured yet.</Empty>
            ) : (
              <Table head={['Name', 'Metric', 'Rule', 'Window', 'Severity', 'Enabled', 'Last Triggered', 'Actions']}>
                {alertRules.map((rule) => (
                  <tr key={rule.id}>
                    <td className="px-4 py-3 font-medium">{rule.name}</td>
                    <td className="px-4 py-3 font-mono text-xs">{rule.metric}</td>
                    <td className="px-4 py-3 font-mono text-xs">
                      {rule.condition} {rule.threshold}
                    </td>
                    <td className="px-4 py-3 text-sm">{rule.windowMinutes}m</td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          rule.severity === 'SEV1' || rule.severity === 'critical'
                            ? 'red'
                            : rule.severity === 'SEV2' || rule.severity === 'high'
                              ? 'amber'
                              : 'blue'
                        }
                      >
                        {rule.severity}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={rule.enabled ? 'green' : 'gray'}>{rule.enabled ? 'Yes' : 'No'}</Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      {rule.lastTriggered ? new Date(rule.lastTriggered).toLocaleString() : 'Never'}
                    </td>
                    <td className="px-4 py-3">
                      {writable && (
                        <div className="flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => void toggleAlertRule(rule)}
                          >
                            {rule.enabled ? 'Disable' : 'Enable'}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-rose-700"
                            aria-label={`Delete alert rule ${rule.name}`}
                            disabled={busy}
                            onClick={() => void deleteAlertRule(rule.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </>
      )}

      {activeTab === 'postmortems' && (
        <>
          <PageHeader
            title="Post-Mortems"
            subtitle="Incident retrospectives, root-cause analyses, and follow-up action items"
            actions={
              writable && (
                <Button
                  onClick={() => {
                    setPostMortemIncidentId(incidents?.items?.[0]?.id ?? '');
                    setCreateModal('postmortem');
                  }}
                >
                  <Plus className="h-4 w-4" /> Create Post-Mortem
                </Button>
              )
            }
          />

          <Card>
            {postmortemsError ? (
              <ErrorBox error={postmortemsError} />
            ) : !postmortems ? (
              <QueryNotice
                error={null}
                onRetry={() => void refetchPostMortems()}
                loadingLabel="Loading post-mortems…"
              />
            ) : !postmortems.length ? (
              <Empty>No post-mortems created yet. Click "Create Post-Mortem" to document a resolved incident.</Empty>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-700">
                {postmortems.map((pm) => {
                  const isPublished = pm.status === 'published' || Boolean(pm.publishedAt);
                  return (
                    <div key={pm.id} className="py-4 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs text-slate-500">Incident {pm.incidentId}</span>
                            <Badge tone={isPublished ? 'green' : 'amber'}>
                              {isPublished ? 'Published' : 'Draft'}
                            </Badge>
                          </div>
                          <p className="font-semibold">{pm.summary}</p>
                          <p className="text-sm text-slate-600 dark:text-slate-300">
                            <span className="font-semibold">Root cause:</span> {pm.rootCause}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Created {new Date(pm.createdAt).toLocaleString()} by {pm.createdBy}
                          </p>
                        </div>
                        {writable && !isPublished && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={busy}
                            onClick={() => void publishPostMortem(pm.id)}
                          >
                            <CheckCircle2 className="h-4 w-4" /> Publish
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </>
      )}
    </>
  );
}

function RunbookFormModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triggersText, setTriggersText] = useState('SEV1, outage');
  const [stepsText, setStepsText] = useState('Check health endpoint | Inspect /health and DB pool\nDrain failing instance | Enable maintenance or shift traffic');
  const [autoExecute, setAutoExecute] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const steps = stepsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, idx) => {
        const [title, action] = line.split('|').map((s) => s.trim());
        return {
          order: idx + 1,
          title: title || `Step ${idx + 1}`,
          action: action || title || 'Execute verification step',
          automated: false,
        };
      });

    setBusy(true);
    setError(null);
    try {
      await api('/v1/admin/enterprise/incidents/runbooks', {
        method: 'POST',
        json: {
          name: name.trim(),
          description: description.trim(),
          triggerConditions: triggersText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          steps,
          autoExecute,
        },
      });
      await onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={(e) => void submit(e)}>
      <Field label="Runbook Name">
        <Input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} placeholder="Database Pool Exhaustion Recovery" />
      </Field>
      <Field label="Description">
        <Textarea required minLength={2} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <Field label="Trigger Conditions (comma-separated)">
        <Input value={triggersText} onChange={(e) => setTriggersText(e.target.value)} />
      </Field>
      <Field label="Steps (one per line: Title | Action)">
        <Textarea rows={4} required value={stepsText} onChange={(e) => setStepsText(e.target.value)} />
      </Field>
      <Toggle checked={autoExecute} onChange={setAutoExecute} label="Allow automated execution" />
      <ErrorBox error={error} />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || name.trim().length < 2}>
          {busy ? 'Creating…' : 'Create Runbook'}
        </Button>
      </div>
    </form>
  );
}

function MaintenanceFormModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [scheduledStart, setScheduledStart] = useState('');
  const [scheduledEnd, setScheduledEnd] = useState('');
  const [services, setServices] = useState('api, postgres');
  const [status, setStatus] = useState<'scheduled' | 'active'>('scheduled');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/v1/admin/enterprise/incidents/maintenance', {
        method: 'POST',
        json: {
          name: name.trim(),
          description: description.trim(),
          scheduledStart: new Date(scheduledStart).toISOString(),
          scheduledEnd: new Date(scheduledEnd).toISOString(),
          affectedServices: services
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          status,
        },
      });
      await onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={(e) => void submit(e)}>
      <Field label="Window Name">
        <Input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} placeholder="PostgreSQL Index Maintenance" />
      </Field>
      <Field label="Description">
        <Textarea required minLength={2} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Scheduled Start">
          <Input type="datetime-local" required value={scheduledStart} onChange={(e) => setScheduledStart(e.target.value)} />
        </Field>
        <Field label="Scheduled End">
          <Input type="datetime-local" required value={scheduledEnd} onChange={(e) => setScheduledEnd(e.target.value)} />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Affected Services (comma-separated)">
          <Input value={services} onChange={(e) => setServices(e.target.value)} />
        </Field>
        <Field label="Initial Status">
          <Select value={status} onChange={(e) => setStatus(e.target.value as 'scheduled' | 'active')}>
            <option value="scheduled">Scheduled</option>
            <option value="active">Active immediately</option>
          </Select>
        </Field>
      </div>
      <ErrorBox error={error} />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !name.trim() || !scheduledStart || !scheduledEnd}>
          {busy ? 'Scheduling…' : 'Schedule Maintenance'}
        </Button>
      </div>
    </form>
  );
}

function AlertRuleFormModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [metric, setMetric] = useState('error_rate');
  const [condition, setCondition] = useState<'gt' | 'lt' | 'eq' | 'ne' | 'gte' | 'lte'>('gt');
  const [threshold, setThreshold] = useState(0.05);
  const [windowMinutes, setWindowMinutes] = useState(5);
  const [cooldownMinutes, setCooldownMinutes] = useState(60);
  const [severity, setSeverity] = useState<'SEV1' | 'SEV2' | 'SEV3' | 'SEV4'>('SEV2');
  const [channels, setChannels] = useState('email');
  const [enabled, setEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/v1/admin/enterprise/incidents/alert-rules', {
        method: 'POST',
        json: {
          name: name.trim(),
          description: description.trim(),
          metric: metric.trim(),
          condition,
          threshold: Number(threshold),
          windowMinutes: Number(windowMinutes),
          cooldownMinutes: Number(cooldownMinutes),
          severity,
          channels: channels
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          enabled,
        },
      });
      await onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={(e) => void submit(e)}>
      <Field label="Rule Name">
        <Input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} placeholder="High API 5xx Error Rate" />
      </Field>
      <Field label="Description">
        <Input value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Metric">
          <Select value={metric} onChange={(e) => setMetric(e.target.value)}>
            <option value="error_rate">error_rate</option>
            <option value="p99_latency_ms">p99_latency_ms</option>
            <option value="rps">rps</option>
            <option value="fraud_alerts_open">fraud_alerts_open</option>
          </Select>
        </Field>
        <Field label="Condition">
          <Select value={condition} onChange={(e) => setCondition(e.target.value as typeof condition)}>
            <option value="gt">&gt; (gt)</option>
            <option value="gte">&gt;= (gte)</option>
            <option value="lt">&lt; (lt)</option>
            <option value="lte">&lt;= (lte)</option>
            <option value="eq">= (eq)</option>
          </Select>
        </Field>
        <Field label="Threshold">
          <Input type="number" step="any" required value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
        </Field>
        <Field label="Window (min)">
          <Input type="number" min={1} max={1440} required value={windowMinutes} onChange={(e) => setWindowMinutes(Number(e.target.value))} />
        </Field>
        <Field label="Cooldown (min)">
          <Input type="number" min={1} max={1440} required value={cooldownMinutes} onChange={(e) => setCooldownMinutes(Number(e.target.value))} />
        </Field>
        <Field label="Severity">
          <Select value={severity} onChange={(e) => setSeverity(e.target.value as typeof severity)}>
            {['SEV1', 'SEV2', 'SEV3', 'SEV4'].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Notification Channels (comma-separated)">
        <Input value={channels} onChange={(e) => setChannels(e.target.value)} />
      </Field>
      <Toggle checked={enabled} onChange={setEnabled} label="Rule enabled" />
      <ErrorBox error={error} />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || name.trim().length < 2}>
          {busy ? 'Creating…' : 'Create Alert Rule'}
        </Button>
      </div>
    </form>
  );
}

function PostMortemFormModal({
  incidents,
  initialIncidentId,
  onClose,
  onSaved,
}: {
  incidents: Incident[];
  initialIncidentId: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [incidentId, setIncidentId] = useState(initialIncidentId || incidents[0]?.id || '');
  const [summary, setSummary] = useState('');
  const [rootCause, setRootCause] = useState('');
  const [impact, setImpact] = useState('');
  const [lessonsText, setLessonsText] = useState('');
  const [actionItemsText, setActionItemsText] = useState('');
  const [status, setStatus] = useState<'draft' | 'published'>('draft');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/v1/admin/enterprise/incidents/postmortems', {
        method: 'POST',
        json: {
          incidentId: incidentId.trim(),
          summary: summary.trim(),
          rootCause: rootCause.trim(),
          impact: impact.trim(),
          lessonsLearned: lessonsText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          actionItems: actionItemsText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean)
            .map((description, idx) => ({ id: `ai-${idx + 1}`, description, status: 'open' })),
          timeline: [],
          status,
        },
      });
      await onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={(e) => void submit(e)}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Incident">
          {incidents.length > 0 ? (
            <Select value={incidentId} onChange={(e) => setIncidentId(e.target.value)}>
              {incidents.map((inc) => (
                <option key={inc.id} value={inc.id}>
                  [{inc.severity}] {inc.title}
                </option>
              ))}
            </Select>
          ) : (
            <Input required value={incidentId} onChange={(e) => setIncidentId(e.target.value)} placeholder="Incident ID" />
          )}
        </Field>
        <Field label="Status">
          <Select value={status} onChange={(e) => setStatus(e.target.value as 'draft' | 'published')}>
            <option value="draft">Draft</option>
            <option value="published">Published</option>
          </Select>
        </Field>
      </div>
      <Field label="Executive Summary">
        <Textarea required minLength={5} rows={2} value={summary} onChange={(e) => setSummary(e.target.value)} />
      </Field>
      <Field label="Root Cause">
        <Textarea required minLength={5} rows={3} value={rootCause} onChange={(e) => setRootCause(e.target.value)} />
      </Field>
      <Field label="User & Business Impact">
        <Textarea required minLength={2} rows={2} value={impact} onChange={(e) => setImpact(e.target.value)} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Action Items (one per line)">
          <Textarea rows={3} value={actionItemsText} onChange={(e) => setActionItemsText(e.target.value)} />
        </Field>
        <Field label="Lessons Learned (one per line)">
          <Textarea rows={3} value={lessonsText} onChange={(e) => setLessonsText(e.target.value)} />
        </Field>
      </div>
      <ErrorBox error={error} />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !incidentId.trim() || summary.trim().length < 5 || rootCause.trim().length < 5}>
          {busy ? 'Saving…' : 'Save Post-Mortem'}
        </Button>
      </div>
    </form>
  );
}
