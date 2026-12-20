import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle,
  Database,
  Plus,
  Server,
  TrendingUp,
  RefreshCw,
  Maximize2,
  Trash2,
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
  QueryNotice,
  Select,
  Table,
  TabBar,
  Textarea,
  Toggle,
} from '../components/ui';
import { MetricWidget, MetricGrid } from '../components/MetricWidget';

interface LatencyPercentiles {
  p50: number;
  p95: number;
  p99: number;
  p999: number;
  max: number;
  count: number;
}

interface ErrorRateData {
  totalRequests: number;
  errorCount: number;
  errorRate: number;
  errorsByStatus: Record<number, number>;
  errorsByEndpoint: Record<string, number>;
  topErrors: Array<{ message: string; count: number }>;
}

interface ThroughputData {
  rpm: number;
  rps: number;
  byPath: Record<string, number>;
}

interface DependencyHealth {
  name: string;
  type: 'database' | 'cache' | 'external_api' | 'queue' | 'storage';
  status: 'healthy' | 'degraded' | 'down';
  latencyMs: number;
  lastCheck: string;
  error?: string;
}

interface SLO {
  id: string;
  name: string;
  description: string;
  target: number;
  window: '1h' | '24h' | '7d' | '30d';
  current: number;
  status: 'meeting' | 'at_risk' | 'breached';
  errorBudgetRemaining: number;
  burnRate: number;
}

interface LiveMetrics {
  rps: number;
  latencyP99: number;
  errorRate: number;
  activeUsers: number;
  topEndpoints: { path: string; count: number; avgLatency: number }[];
}

interface DashboardWidget {
  id: string;
  dashboardId: string;
  type: 'metric' | 'chart' | 'table' | 'map' | 'timeline' | 'slo';
  title: string;
  query: string;
  visualization: Record<string, unknown> | null;
  position: { x: number; y: number; w: number; h: number };
  createdAt: string;
  updatedAt: string;
}

interface CustomDashboard {
  id: string;
  name: string;
  description: string;
  widgets: DashboardWidget[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  isDefault: boolean;
}

function getWindowMs(window: string): number {
  const map: Record<string, number> = {
    '1m': 60000,
    '5m': 300000,
    '15m': 900000,
    '1h': 3600000,
    '6h': 21600000,
    '24h': 86400000,
    '7d': 604800000,
  };
  return map[window] || 300000;
}

function formatMs(ms: number) {
  if (!Number.isFinite(ms)) return '0ms';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60000).toFixed(1)}m`;
}

export function ApiMonitoring() {
  const writable = can('monitoring.write');
  const [activeTab, setActiveTab] = useState<
    'live' | 'latency' | 'errors' | 'throughput' | 'dependencies' | 'slo' | 'dashboards'
  >('live');
  const [timeWindow, setTimeWindow] = useState('1h');
  const [selectedEndpoint, setSelectedEndpoint] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [selectedDashboard, setSelectedDashboard] = useState<CustomDashboard | null>(null);
  const [showCreateDashboard, setShowCreateDashboard] = useState(false);
  const [showAddWidgetFor, setShowAddWidgetFor] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);

  const tabs = [
    { id: 'live', label: 'Live', icon: Activity },
    { id: 'latency', label: 'Latency', icon: TrendingUp },
    { id: 'errors', label: 'Errors', icon: AlertTriangle },
    { id: 'throughput', label: 'Throughput', icon: Server },
    { id: 'dependencies', label: 'Dependencies', icon: Database },
    { id: 'slo', label: 'SLOs', icon: CheckCircle },
    { id: 'dashboards', label: 'Dashboards', icon: Maximize2 },
  ];

  const timeWindowOptions = [
    { value: '1m', label: '1 minute' },
    { value: '5m', label: '5 minutes' },
    { value: '15m', label: '15 minutes' },
    { value: '1h', label: '1 hour' },
    { value: '6h', label: '6 hours' },
    { value: '24h', label: '24 hours' },
    { value: '7d', label: '7 days' },
  ];

  const { data: liveMetrics, error: liveError, isFetching: liveFetching, refetch: refetchLive } = useQuery({
    queryKey: ['monitoring-live'],
    queryFn: () => api<LiveMetrics>('/v1/admin/enterprise/monitoring/live'),
    refetchInterval: autoRefresh ? 10000 : false,
  });

  const { data: latency, error: latencyError, refetch: refetchLatency } = useQuery({
    queryKey: ['latency', timeWindow, selectedEndpoint],
    queryFn: () =>
      api<LatencyPercentiles>(
        `/v1/admin/enterprise/monitoring/latency?windowMs=${getWindowMs(timeWindow)}${selectedEndpoint ? `&path=${encodeURIComponent(selectedEndpoint)}` : ''}`,
      ),
    refetchInterval: autoRefresh ? 30000 : false,
  });

  const { data: errorRate, error: errorRateError, refetch: refetchErrorRate } = useQuery({
    queryKey: ['error-rate', timeWindow, selectedEndpoint],
    queryFn: () =>
      api<ErrorRateData>(
        `/v1/admin/enterprise/monitoring/error-rate?windowMs=${getWindowMs(timeWindow)}${selectedEndpoint ? `&path=${encodeURIComponent(selectedEndpoint)}` : ''}`,
      ),
    refetchInterval: autoRefresh ? 30000 : false,
  });

  const { data: throughput, error: throughputError, refetch: refetchThroughput } = useQuery({
    queryKey: ['throughput', timeWindow, selectedEndpoint],
    queryFn: () =>
      api<ThroughputData>(
        `/v1/admin/enterprise/monitoring/throughput?windowMs=${getWindowMs(timeWindow)}${selectedEndpoint ? `&path=${encodeURIComponent(selectedEndpoint)}` : ''}`,
      ),
    refetchInterval: autoRefresh ? 30000 : false,
  });

  const { data: dependencies, error: depsError, refetch: refetchDeps } = useQuery({
    queryKey: ['dependencies'],
    queryFn: () => api<DependencyHealth[]>('/v1/admin/enterprise/monitoring/dependencies'),
    refetchInterval: autoRefresh ? 30000 : false,
  });

  const { data: slos, error: sloError, refetch: refetchSlos } = useQuery({
    queryKey: ['slos'],
    queryFn: () => api<SLO[]>('/v1/admin/enterprise/monitoring/slos'),
    refetchInterval: autoRefresh ? 60000 : false,
  });

  const { data: dashboards, error: dashboardsError, refetch: refetchDashboards } = useQuery({
    queryKey: ['dashboards'],
    queryFn: () => api<CustomDashboard[]>('/v1/admin/enterprise/monitoring/dashboards'),
  });

  async function refreshAll() {
    await Promise.all([
      refetchLive(),
      refetchLatency(),
      refetchErrorRate(),
      refetchThroughput(),
      refetchDeps(),
      refetchSlos(),
      refetchDashboards(),
    ]);
  }

  async function deleteWidget(widgetId: string) {
    setActionError(null);
    try {
      await api(`/v1/admin/enterprise/monitoring/widgets/${encodeURIComponent(widgetId)}`, {
        method: 'DELETE',
      });
      await refetchDashboards();
      setSelectedDashboard((curr) =>
        curr ? { ...curr, widgets: (curr.widgets ?? []).filter((w) => w.id !== widgetId) } : curr,
      );
    } catch (err) {
      setActionError(err);
    }
  }

  const endpointOptions = Array.from(
    new Set([
      ...(liveMetrics?.topEndpoints?.map((e) => e.path) ?? []),
      ...(Object.keys(throughput?.byPath ?? {})),
    ]),
  ).slice(0, 30);

  return (
    <>
      <TabBar
        tabs={tabs}
        value={activeTab}
        onChange={(id) => {
          setActionError(null);
          setActiveTab(id as typeof activeTab);
        }}
        label="ApiMonitoring sections"
      />

      <Modal open={showCreateDashboard} onClose={() => setShowCreateDashboard(false)} title="Create Custom Dashboard">
        <CreateDashboardForm
          onClose={() => setShowCreateDashboard(false)}
          onSaved={async () => {
            setShowCreateDashboard(false);
            await refetchDashboards();
          }}
        />
      </Modal>

      <Modal open={!!showAddWidgetFor} onClose={() => setShowAddWidgetFor(null)} title="Add Dashboard Widget">
        {showAddWidgetFor && (
          <AddWidgetForm
            dashboardId={showAddWidgetFor}
            onClose={() => setShowAddWidgetFor(null)}
            onSaved={async (created) => {
              setShowAddWidgetFor(null);
              await refetchDashboards();
              setSelectedDashboard((curr) =>
                curr && curr.id === created.dashboardId
                  ? { ...curr, widgets: [...(curr.widgets ?? []), created] }
                  : curr,
              );
            }}
          />
        )}
      </Modal>

      <Modal
        open={!!selectedDashboard}
        onClose={() => setSelectedDashboard(null)}
        title={selectedDashboard?.name ?? 'Custom Dashboard'}
        wide
      >
        {selectedDashboard && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-slate-600 dark:text-slate-300">{selectedDashboard.description || 'Custom monitoring layout'}</p>
              {writable && (
                <Button size="sm" onClick={() => setShowAddWidgetFor(selectedDashboard.id)}>
                  <Plus className="h-4 w-4" /> Add Widget
                </Button>
              )}
            </div>
            {Boolean(actionError) && <ErrorBox error={actionError} />}
            {!selectedDashboard.widgets?.length ? (
              <Empty>No widgets in this dashboard yet. Add a metric, chart, table, or SLO widget.</Empty>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {selectedDashboard.widgets.map((w) => (
                  <div
                    key={w.id}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/50"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold">{w.title}</p>
                        <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                          <Badge tone="blue">{w.type}</Badge>
                          <span className="font-mono">{w.query}</span>
                        </div>
                      </div>
                      {writable && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-rose-700"
                          aria-label={`Delete widget ${w.title}`}
                          onClick={() => void deleteWidget(w.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      {activeTab === 'live' && (
        <>
          {!liveMetrics ? (
            <QueryNotice
              error={liveError}
              onRetry={() => void refetchLive()}
              loadingLabel="Loading live API metrics…"
            />
          ) : (
            <>
              <PageHeader
                title="API Monitoring"
                subtitle="Real-time API observability with latency tracking, throughput, errors, and SLOs"
                actions={
                  <div className="flex flex-wrap items-center gap-3">
                    <Toggle
                      checked={autoRefresh}
                      onChange={setAutoRefresh}
                      label="Auto-refresh"
                    />
                    <Select aria-label="Time window" value={timeWindow} onChange={(e) => setTimeWindow(e.target.value)} className="w-36">
                      {timeWindowOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                    <Button variant="secondary" size="sm" disabled={liveFetching} onClick={() => void refreshAll()}>
                      <RefreshCw className={`h-4 w-4 ${liveFetching ? 'animate-spin' : ''}`} />
                      {liveFetching ? 'Refreshing…' : 'Refresh'}
                    </Button>
                  </div>
                }
              />

              <MetricGrid columns={5}>
                <MetricWidget title="RPS (1m)" value={liveMetrics.rps.toFixed(2)} status="ok" unit="rps" />
                <MetricWidget
                  title="P99 Latency"
                  value={formatMs(liveMetrics.latencyP99)}
                  status={liveMetrics.latencyP99 > 1000 ? 'warning' : 'ok'}
                />
                <MetricWidget
                  title="Error Rate"
                  value={(liveMetrics.errorRate * 100).toFixed(2)}
                  status={
                    liveMetrics.errorRate > 0.05
                      ? 'critical'
                      : liveMetrics.errorRate > 0.01
                        ? 'warning'
                        : 'ok'
                  }
                  unit="%"
                />
                <MetricWidget title="Active Users" value={liveMetrics.activeUsers} status="ok" unit="users" />
                <MetricWidget
                  title="Top Endpoint"
                  value={liveMetrics.topEndpoints?.[0]?.path || '—'}
                  status="ok"
                />
              </MetricGrid>

              <div className="mt-6 grid gap-4 lg:grid-cols-2">
                <Card title="Top Endpoints (Last 1m)">
                  {!liveMetrics.topEndpoints?.length ? (
                    <Empty>No endpoint traffic recorded in the last minute.</Empty>
                  ) : (
                    <Table head={['Path', 'Requests', 'Avg Latency']}>
                      {liveMetrics.topEndpoints.map((ep) => (
                        <tr key={ep.path}>
                          <td className="max-w-xs truncate px-4 py-3 font-mono text-xs">{ep.path}</td>
                          <td className="px-4 py-3 font-mono text-sm">
                            <Badge tone="blue">{ep.count}</Badge>
                          </td>
                          <td className="px-4 py-3 font-mono text-sm">{formatMs(ep.avgLatency)}</td>
                        </tr>
                      ))}
                    </Table>
                  )}
                </Card>

                <Card title="Dependency Health">
                  {!dependencies?.length ? (
                    <QueryNotice error={depsError} onRetry={() => void refetchDeps()} loadingLabel="Checking dependencies…" />
                  ) : (
                    <Table head={['Service', 'Type', 'Status', 'Latency', 'Last Check']}>
                      {dependencies.map((dep) => (
                        <tr key={dep.name}>
                          <td className="px-4 py-3 font-medium">{dep.name}</td>
                          <td className="px-4 py-3 capitalize">{dep.type.replace(/_/g, ' ')}</td>
                          <td className="px-4 py-3">
                            <Badge
                              tone={
                                dep.status === 'healthy'
                                  ? 'green'
                                  : dep.status === 'degraded'
                                    ? 'amber'
                                    : 'red'
                              }
                            >
                              {dep.status}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 font-mono text-sm">{formatMs(dep.latencyMs)}</td>
                          <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                            {new Date(dep.lastCheck).toLocaleTimeString()}
                          </td>
                        </tr>
                      ))}
                    </Table>
                  )}
                </Card>
              </div>
            </>
          )}
        </>
      )}

      {activeTab === 'latency' && (
        <>
          {!latency ? (
            <QueryNotice
              error={latencyError}
              onRetry={() => void refetchLatency()}
              loadingLabel="Loading latency percentiles…"
            />
          ) : (
            <>
              <PageHeader
                title="Latency Analysis"
                subtitle="API response time percentiles across all or filtered endpoints"
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    <Select aria-label="Time window" value={timeWindow} onChange={(e) => setTimeWindow(e.target.value)} className="w-36">
                      {timeWindowOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                    <Select
                      aria-label="Filter by endpoint"
                      value={selectedEndpoint}
                      onChange={(e) => setSelectedEndpoint(e.target.value)}
                      className="w-60"
                    >
                      <option value="">All Endpoints</option>
                      {endpointOptions.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </Select>
                    <Button variant="secondary" size="sm" onClick={() => void refetchLatency()}>
                      Refresh
                    </Button>
                  </div>
                }
              />

              <MetricGrid columns={4}>
                <MetricWidget title="P50" value={formatMs(latency.p50)} status="ok" />
                <MetricWidget title="P95" value={formatMs(latency.p95)} status={latency.p95 > 500 ? 'warning' : 'ok'} />
                <MetricWidget title="P99" value={formatMs(latency.p99)} status={latency.p99 > 1000 ? 'warning' : 'ok'} />
                <MetricWidget title="P99.9 / Max" value={`${formatMs(latency.p999)} / ${formatMs(latency.max)}`} status="ok" />
              </MetricGrid>

              <Card className="mt-6" title={`Latency Distribution (${latency.count.toLocaleString()} samples)`}>
                <LatencyPercentileChart latency={latency} />
              </Card>
            </>
          )}
        </>
      )}

      {activeTab === 'errors' && (
        <>
          {!errorRate ? (
            <QueryNotice
              error={errorRateError}
              onRetry={() => void refetchErrorRate()}
              loadingLabel="Loading error metrics…"
            />
          ) : (
            <>
              <PageHeader
                title="Error Analysis"
                subtitle="4xx/5xx error distribution by status code, endpoint, and message"
                actions={
                  <div className="flex items-center gap-2">
                    <Select aria-label="Time window" value={timeWindow} onChange={(e) => setTimeWindow(e.target.value)} className="w-36">
                      {timeWindowOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                    <Button variant="secondary" size="sm" onClick={() => void refetchErrorRate()}>
                      Refresh
                    </Button>
                  </div>
                }
              />

              <MetricGrid columns={4}>
                <MetricWidget title="Total Requests" value={errorRate.totalRequests.toLocaleString()} status="ok" />
                <MetricWidget
                  title="Error Count"
                  value={errorRate.errorCount.toLocaleString()}
                  status={errorRate.errorCount > 0 ? 'warning' : 'ok'}
                />
                <MetricWidget
                  title="Error Rate"
                  value={(errorRate.errorRate * 100).toFixed(2)}
                  status={
                    errorRate.errorRate > 0.05
                      ? 'critical'
                      : errorRate.errorRate > 0.01
                        ? 'warning'
                        : 'ok'
                  }
                  unit="%"
                />
                <MetricWidget
                  title="Top Error"
                  value={errorRate.topErrors?.[0]?.message?.slice(0, 28) || 'None'}
                  status="ok"
                />
              </MetricGrid>

              <div className="mt-6 grid gap-4 lg:grid-cols-2">
                <Card title="Errors by Status Code">
                  {!Object.keys(errorRate.errorsByStatus).length ? (
                    <Empty>Zero HTTP errors in selected window.</Empty>
                  ) : (
                    <Table head={['Status', 'Count', 'Share of Requests']}>
                      {Object.entries(errorRate.errorsByStatus).map(([status, count]) => {
                        const statusNum = parseInt(status, 10);
                        return (
                          <tr key={status}>
                            <td className="px-4 py-3">
                              <Badge tone={statusNum >= 500 ? 'red' : 'amber'}>{status}</Badge>
                            </td>
                            <td className="px-4 py-3 font-mono">{count}</td>
                            <td className="px-4 py-3 font-mono">
                              {errorRate.totalRequests > 0
                                ? `${((count / errorRate.totalRequests) * 100).toFixed(2)}%`
                                : '0%'}
                            </td>
                          </tr>
                        );
                      })}
                    </Table>
                  )}
                </Card>

                <Card title="Errors by Endpoint">
                  {!Object.keys(errorRate.errorsByEndpoint).length ? (
                    <Empty>No failing endpoints in selected window.</Empty>
                  ) : (
                    <Table head={['Endpoint', 'Errors']}>
                      {Object.entries(errorRate.errorsByEndpoint)
                        .sort((a, b) => b[1] - a[1])
                        .slice(0, 20)
                        .map(([endpoint, count]) => (
                          <tr key={endpoint}>
                            <td className="max-w-xs truncate px-4 py-3 font-mono text-xs">{endpoint}</td>
                            <td className="px-4 py-3 font-mono">{count}</td>
                          </tr>
                        ))}
                    </Table>
                  )}
                </Card>

                <Card title="Top Error Messages" className="lg:col-span-2">
                  {!errorRate.topErrors.length ? (
                    <Empty>No error payloads logged.</Empty>
                  ) : (
                    <Table head={['Error Message', 'Count']}>
                      {errorRate.topErrors.map((err, i) => (
                        <tr key={i}>
                          <td className="max-w-2xl truncate px-4 py-3 text-sm">{err.message}</td>
                          <td className="px-4 py-3 font-mono">{err.count}</td>
                        </tr>
                      ))}
                    </Table>
                  )}
                </Card>
              </div>
            </>
          )}
        </>
      )}

      {activeTab === 'throughput' && (
        <>
          {!throughput ? (
            <QueryNotice
              error={throughputError}
              onRetry={() => void refetchThroughput()}
              loadingLabel="Loading throughput…"
            />
          ) : (
            <>
              <PageHeader
                title="Throughput"
                subtitle="Request volume and endpoint traffic share"
                actions={
                  <div className="flex items-center gap-2">
                    <Select aria-label="Time window" value={timeWindow} onChange={(e) => setTimeWindow(e.target.value)} className="w-36">
                      {timeWindowOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                    <Button variant="secondary" size="sm" onClick={() => void refetchThroughput()}>
                      Refresh
                    </Button>
                  </div>
                }
              />

              <MetricGrid columns={3}>
                <MetricWidget title="RPM" value={throughput.rpm.toFixed(1)} status="ok" unit="rpm" />
                <MetricWidget title="RPS" value={throughput.rps.toFixed(2)} status="ok" unit="rps" />
                <MetricWidget title="Unique Paths" value={Object.keys(throughput.byPath).length} status="ok" />
              </MetricGrid>

              <Card className="mt-6" title="Throughput by Endpoint">
                {(() => {
                  const entries = Object.entries(throughput.byPath).sort((a, b) => b[1] - a[1]).slice(0, 30);
                  if (!entries.length) return <Empty>No traffic recorded in this time window.</Empty>;
                  const maxCount = Math.max(1, ...entries.map(([, c]) => c));
                  const totalCount = Math.max(1, entries.reduce((sum, [, c]) => sum + c, 0));
                  const mins = Math.max(1, getWindowMs(timeWindow) / 60000);
                  return (
                    <Table head={['Endpoint', 'Requests', 'RPM', 'Traffic Share', 'Relative Volume']}>
                      {entries.map(([path, count]) => {
                        const sharePct = Math.min(100, (count / totalCount) * 100);
                        const barPct = Math.min(100, (count / maxCount) * 100);
                        return (
                          <tr key={path}>
                            <td className="max-w-xs truncate px-4 py-3 font-mono text-xs">{path}</td>
                            <td className="px-4 py-3 font-mono text-sm">{count.toLocaleString()}</td>
                            <td className="px-4 py-3 font-mono text-sm">{(count / mins).toFixed(2)}</td>
                            <td className="px-4 py-3 font-mono text-sm">{sharePct.toFixed(1)}%</td>
                            <td className="w-40 px-4 py-3">
                              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                                <div className="h-full rounded-full bg-indigo-500" style={{ width: `${barPct}%` }} />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </Table>
                  );
                })()}
              </Card>
            </>
          )}
        </>
      )}

      {activeTab === 'dependencies' && (
        <>
          {!dependencies ? (
            <QueryNotice
              error={depsError}
              onRetry={() => void refetchDeps()}
              loadingLabel="Checking dependencies…"
            />
          ) : (
            <>
              <PageHeader
                title="Dependency Health"
                subtitle="PostgreSQL and Redis connectivity and latency"
                actions={
                  <Button variant="secondary" size="sm" onClick={() => void refetchDeps()}>
                    Refresh
                  </Button>
                }
              />
              <div className="grid gap-4 lg:grid-cols-3">
                {dependencies.map((dep, i) => (
                  <Card key={i} title={dep.name}>
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <Badge
                          tone={
                            dep.status === 'healthy'
                              ? 'green'
                              : dep.status === 'degraded'
                                ? 'amber'
                                : 'red'
                          }
                        >
                          {dep.status}
                        </Badge>
                        <span className="text-sm capitalize text-slate-500 dark:text-slate-400">
                          {dep.type.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-sm">
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">Latency</span>
                          <br />
                          <span className="font-mono font-semibold">{formatMs(dep.latencyMs)}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">Last Check</span>
                          <br />
                          <span className="font-mono text-xs">{new Date(dep.lastCheck).toLocaleTimeString()}</span>
                        </div>
                      </div>
                      {dep.error && <div className="text-sm text-rose-700 dark:text-[#ffb4bd]">{dep.error}</div>}
                    </div>
                  </Card>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {activeTab === 'slo' && (
        <>
          {!slos ? (
            <QueryNotice error={sloError} onRetry={() => void refetchSlos()} loadingLabel="Loading SLOs…" />
          ) : (
            <>
              <PageHeader
                title="Service Level Objectives"
                subtitle="Availability and p99 latency targets with live error budget tracking"
                actions={
                  <Button variant="secondary" size="sm" onClick={() => void refetchSlos()}>
                    Refresh
                  </Button>
                }
              />
              <div className="grid gap-4 lg:grid-cols-3">
                {slos.map((slo) => (
                  <Card key={slo.id} title={slo.name}>
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <Badge
                          tone={
                            slo.status === 'meeting'
                              ? 'green'
                              : slo.status === 'at_risk'
                                ? 'amber'
                                : 'red'
                          }
                        >
                          {slo.status.replace('_', ' ')}
                        </Badge>
                        <span className="font-mono text-xs text-slate-500 dark:text-slate-400">{slo.window}</span>
                      </div>
                      <div>
                        <div className="flex items-center justify-between text-sm">
                          <span>Current</span>
                          <span className="font-mono font-bold">
                            {slo.id.includes('latency') ? `${slo.current}ms` : `${slo.current.toFixed(2)}%`}
                          </span>
                        </div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                          <div
                            className="h-full rounded-full bg-brand-500"
                            style={{
                              width: `${Math.max(
                                4,
                                Math.min(
                                  100,
                                  slo.id.includes('latency')
                                    ? Math.max(0, 100 - (slo.current / Math.max(1, slo.target * 2)) * 100)
                                    : slo.current,
                                ),
                              )}%`,
                            }}
                          />
                        </div>
                        <div className="mt-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                          <span>Target</span>
                          <span className="font-mono">
                            {slo.id.includes('latency') ? `<= ${slo.target}ms` : `>= ${slo.target}%`}
                          </span>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <div>
                          Error Budget:{' '}
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {slo.errorBudgetRemaining.toFixed(1)}%
                          </span>
                        </div>
                        <div>
                          Burn Rate:{' '}
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {slo.burnRate.toFixed(2)}x
                          </span>
                        </div>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{slo.description}</p>
                    </div>
                  </Card>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {activeTab === 'dashboards' && (
        <>
          {!dashboards ? (
            <QueryNotice
              error={dashboardsError}
              onRetry={() => void refetchDashboards()}
              loadingLabel="Loading dashboards…"
            />
          ) : (
            <>
              <PageHeader
                title="Custom Dashboards"
                subtitle="Build operational dashboards and attach metric, chart, or SLO widgets"
                actions={
                  writable && (
                    <Button onClick={() => setShowCreateDashboard(true)}>
                      <Plus className="h-4 w-4" /> Create Dashboard
                    </Button>
                  )
                }
              />

              <div className="grid gap-4 lg:grid-cols-3">
                {dashboards.map((dash) => (
                  <Card key={dash.id} title={dash.name}>
                    <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">
                      {dash.description || 'No description'}
                    </p>
                    <div className="mb-4 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>{(dash.widgets ?? []).length} widgets</span>
                      <span>· by {dash.createdBy}</span>
                      {dash.isDefault && <Badge tone="blue">Default</Badge>}
                    </div>
                    <div className="flex gap-2">
                      <Button variant="secondary" size="sm" onClick={() => setSelectedDashboard(dash)}>
                        Open &amp; Manage Widgets
                      </Button>
                    </div>
                  </Card>
                ))}
                {!dashboards.length && (
                  <Card className="py-12 text-center lg:col-span-3">
                    <Empty>No dashboards created yet. Click "Create Dashboard" to create one.</Empty>
                  </Card>
                )}
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}

function LatencyPercentileChart({ latency }: { latency: LatencyPercentiles }) {
  const bars = [
    { label: 'p50', value: latency.p50, color: '#10b981' },
    { label: 'p95', value: latency.p95, color: '#4f46e5' },
    { label: 'p99', value: latency.p99, color: '#f59e0b' },
    { label: 'p99.9', value: latency.p999, color: '#ef4444' },
    { label: 'Max', value: latency.max, color: '#9f1239' },
  ];
  const maxVal = Math.max(10, ...bars.map((b) => b.value));

  return (
    <div className="space-y-4">
      <svg viewBox="0 0 600 180" className="h-48 w-full" role="img" aria-label="Latency percentiles bar chart">
        {bars.map((b, idx) => {
          const barW = 72;
          const x = 40 + idx * 110;
          const h = Math.max(4, Math.round((b.value / maxVal) * 120));
          const y = 140 - h;
          return (
            <g key={b.label}>
              <rect x={x} y={y} width={barW} height={h} rx={6} fill={b.color} />
              <text
                x={x + barW / 2}
                y={y - 6}
                textAnchor="middle"
                className="fill-slate-700 font-mono text-[11px] font-bold dark:fill-slate-200"
              >
                {formatMs(b.value)}
              </text>
              <text
                x={x + barW / 2}
                y={162}
                textAnchor="middle"
                className="fill-slate-500 text-[12px] font-semibold dark:fill-slate-400"
              >
                {b.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function CreateDashboardForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/v1/admin/enterprise/monitoring/dashboards', {
        method: 'POST',
        json: { name: name.trim(), description: description.trim() || null, isDefault },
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
      <Field label="Dashboard Name">
        <Input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} placeholder="Exam Day SLA Board" />
      </Field>
      <Field label="Description">
        <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <Toggle checked={isDefault} onChange={setIsDefault} label="Set as default monitoring dashboard" />
      <ErrorBox error={error} />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || name.trim().length < 2}>
          {busy ? 'Creating…' : 'Create Dashboard'}
        </Button>
      </div>
    </form>
  );
}

function AddWidgetForm({
  dashboardId,
  onClose,
  onSaved,
}: {
  dashboardId: string;
  onClose: () => void;
  onSaved: (widget: DashboardWidget) => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  const [type, setType] = useState<DashboardWidget['type']>('metric');
  const [query, setQuery] = useState('monitoring:p99_latency');
  const [w, setW] = useState(6);
  const [h, setH] = useState(4);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await api<DashboardWidget>('/v1/admin/enterprise/monitoring/widgets', {
        method: 'POST',
        json: {
          dashboardId,
          title: title.trim(),
          type,
          query: query.trim(),
          config: {},
          position: { x: 0, y: 0, w, h },
        },
      });
      await onSaved(created);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={(e) => void submit(e)}>
      <Field label="Widget Title">
        <Input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Checkout P99 Latency" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Type">
          <Select value={type} onChange={(e) => setType(e.target.value as DashboardWidget['type'])}>
            {['metric', 'chart', 'table', 'map', 'timeline', 'slo'].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Grid Width (1-12)">
          <Input type="number" min={1} max={12} value={w} onChange={(e) => setW(Number(e.target.value))} />
        </Field>
      </div>
      <Field label="Query Expression">
        <Input required value={query} onChange={(e) => setQuery(e.target.value)} />
      </Field>
      <Field label="Grid Height (1-20)">
        <Input type="number" min={1} max={20} value={h} onChange={(e) => setH(Number(e.target.value))} />
      </Field>
      <ErrorBox error={error} />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !title.trim() || !query.trim()}>
          {busy ? 'Adding…' : 'Add Widget'}
        </Button>
      </div>
    </form>
  );
}
