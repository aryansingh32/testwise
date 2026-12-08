import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import {
  Users,
  Search,
  Download,
  MapPin,
  Activity,
  TrendingUp,
  Eye,
  Play,
  Pause,
  SkipForward,
  RotateCcw,
  Clock,
  MousePointerClick,
} from 'lucide-react';
import { formatRupees } from '@testwise/shared';
import {
  api,
  formatDurationHms,
  getAnalyticsElements,
  getAnalyticsOverview,
  getAnalyticsPages,
  getRouteHeatmap,
  type AnalyticsElementStat,
  type AnalyticsOverviewPayload,
  type AnalyticsPageSummary,
  type AnalyticsRecentSearch,
  type HeatmapBreakpoint,
  type PageDwellStat,
  type PetAttributionRecord,
  type PetDeliveryRecord,
  type PetPsychologyProfile,
  type TopClickedElement,
  type VisitorSessionSummary,
} from '../lib/api';
import {
  cx,
  Badge,
  Button,
  Card,
  Empty,
  ErrorBox,
  Field,
  fmtDate,
  Input,
  Modal,
  PageHeader,
  QueryNotice,
  Select,
  Table,
  TabBar,
} from '../components/ui';
import { MetricWidget, MetricGrid } from '../components/MetricWidget';

interface UserJourneyEvent {
  id: string;
  userId: string;
  sessionId: string;
  eventType: 'page_view' | 'click' | 'api_call' | 'form_submit' | 'navigation' | 'error' | 'custom';
  route: string;
  element?: string;
  timestamp: number;
  ip: string;
  userAgent: string;
  deviceFingerprint: string;
  geo?: { country: string; region: string; city: string; lat: number; lon: number };
  metadata?: Record<string, unknown>;
  riskScore: number;
}

interface UserSearchResult {
  id: string;
  displayName: string;
  email: string | null;
  language: string;
  audience: string | null;
  classLevel: number | null;
  xp: number;
  level: number;
  streakDays: number;
  createdAt: string;
  lastActiveOn: string | null;
  wallet: { purchased: number; earned: number } | null;
}

interface UserOverviewPayload {
  user: {
    id: string;
    displayName: string;
    email: string | null;
    status: string;
    xp: number;
    streakDays: number;
    createdAt: string;
    lastActiveOn: string | null;
    wallet: { purchased: number; earned: number; held: number; frozen?: boolean } | null;
  };
  ipsSeen: string[];
  visitorIds: string[];
  deviceFingerprints: string[];
  sessions: VisitorSessionRow[];
  telemetryStats: { totalClicks: number; totalPageViews: number; totalActiveMs?: number };
  pageDwellStats?: PageDwellStat[];
  topClickedElements?: TopClickedElement[];
  recentSearches?: AnalyticsRecentSearch[];
  petDeliveries?: PetDeliveryRecord[];
  petAttributions?: PetAttributionRecord[];
  financialStats: {
    paidOrdersCount: number;
    totalSpentPaise: number;
    recentWalletTxns: {
      id: string;
      type: string;
      purchasedDelta: number;
      earnedDelta: number;
      heldDelta: number;
      memo: string;
      createdAt: string;
    }[];
    redemptions: {
      id: string;
      status: string;
      coinsSpent: number;
      createdAt: string;
    }[];
  };
  fraudAlerts: {
    id: string;
    type: string;
    severity: string;
    status: string;
    description: string;
    createdAt: string;
  }[];
  psychologyProfile: PetPsychologyProfile | null;
}

type VisitorSessionRow = VisitorSessionSummary;

interface FunnelAnalysis {
  steps: { label: string; count: number; conversionRate: number; dropOff: number }[];
  overallConversion: number;
  medianTimeToConvert: number;
}

interface CohortRetention {
  cohort: string;
  size: number;
  retention: number[];
}

interface SessionReplay {
  sessionId: string;
  userId: string;
  startTime: number;
  endTime: number;
  events: UserJourneyEvent[];
  duration: number;
  pagesVisited: number;
}

function formatDurationMs(ms: number): string {
  return formatDurationHms(ms);
}

function getElementClicks(el: TopClickedElement): number {
  return el.clicks ?? el.clickCount ?? 0;
}

function formatSearchFilters(filters: Record<string, unknown> | null | undefined): string {
  if (!filters || typeof filters !== 'object') return '';
  const pairs = Object.entries(filters)
    .filter(([, val]) => val !== null && val !== undefined && val !== '')
    .map(([key, val]) => `${key}: ${Array.isArray(val) ? val.join(', ') : String(val)}`);
  return pairs.join(' · ');
}

function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function UserIntelligence() {
  const [activeTab, setActiveTab] = useState<
    'overview' | 'pages' | 'journey' | 'funnel' | 'cohort' | 'heatmap' | 'replay' | 'search'
  >('overview');
  const [searchTerm, setSearchTerm] = useState('');
  const [submittedSearch, setSubmittedSearch] = useState('');
  const [overviewUserId, setOverviewUserId] = useState<string | null>(null);

  const [pagesDays, setPagesDays] = useState(30);
  const [elementRouteFilter, setElementRouteFilter] = useState('');
  const [elementSearch, setElementSearch] = useState('');

  const [userId, setUserId] = useState('');
  const [limit, setLimit] = useState(100);

  const [funnelName, setFunnelName] = useState('onboarding_to_purchase');
  const [funnelDays, setFunnelDays] = useState(30);
  const [funnelStepsText, setFunnelStepsText] = useState('signup, onboarding, practice, purchase');
  const [funnel, setFunnel] = useState<FunnelAnalysis | null>(null);
  const [funnelLoading, setFunnelLoading] = useState(false);
  const [funnelError, setFunnelError] = useState<unknown>(null);

  const [cohortSize, setCohortSize] = useState(7);
  const [cohortPeriods, setCohortPeriods] = useState(8);

  const [route, setRoute] = useState('/home');
  const [heatmapBreakpoint, setHeatmapBreakpoint] = useState<HeatmapBreakpoint>('all');
  const [hoveredClick, setHoveredClick] = useState<{ x: number; y: number; count: number } | null>(null);

  const [replaySessionId, setReplaySessionId] = useState('');
  const [replayFilterUser, setReplayFilterUser] = useState('');
  const [replayCursor, setReplayCursor] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);

  const tabs = [
    { id: 'overview', label: 'Overview', icon: Users },
    { id: 'pages', label: 'Pages & Timing', icon: Clock },
    { id: 'search', label: 'User Search', icon: Search },
    { id: 'journey', label: 'User Journey', icon: Activity },
    { id: 'replay', label: 'Session Replay', icon: Eye },
    { id: 'funnel', label: 'Funnel Builder', icon: TrendingUp },
    { id: 'cohort', label: 'Cohort Retention', icon: Users },
    { id: 'heatmap', label: 'Heatmaps', icon: MapPin },
  ];

  const {
    data: overviewStats,
    error: overviewError,
    refetch: refetchOverview,
  } = useQuery<AnalyticsOverviewPayload>({
    queryKey: ['analytics-overview', 24],
    queryFn: () => getAnalyticsOverview(24),
    refetchInterval: 30000,
  });

  const { data: recentSessionsQuery, refetch: refetchSessions } = useQuery({
    queryKey: ['analytics-sessions', replayFilterUser],
    queryFn: () =>
      api<VisitorSessionRow[]>(
        `/v1/admin/enterprise/analytics/sessions${replayFilterUser.trim() ? `?userId=${encodeURIComponent(replayFilterUser.trim())}` : ''}`,
      ),
    enabled: activeTab === 'replay' || !overviewStats?.recentSessions,
    refetchInterval: 30000,
  });

  const overviewSessions = useMemo(() => {
    const base = overviewStats?.recentSessions ?? recentSessionsQuery ?? [];
    return base.some((s) => s.source === 'app') ? base.filter((s) => s.source === 'app') : base;
  }, [overviewStats?.recentSessions, recentSessionsQuery]);

  const {
    data: pagesData,
    error: pagesError,
    isLoading: pagesLoading,
    refetch: refetchPages,
  } = useQuery<AnalyticsPageSummary[]>({
    queryKey: ['analytics-pages', pagesDays],
    queryFn: () => getAnalyticsPages(pagesDays),
    enabled: activeTab === 'pages',
  });

  const {
    data: elementsData,
    error: elementsError,
    isLoading: elementsLoading,
    refetch: refetchElements,
  } = useQuery<AnalyticsElementStat[]>({
    queryKey: ['analytics-elements', pagesDays, elementRouteFilter],
    queryFn: () =>
      getAnalyticsElements({
        days: pagesDays,
        route: elementRouteFilter.trim() || undefined,
      }),
    enabled: activeTab === 'pages',
  });

  const {
    data: journey,
    error: journeyError,
    isLoading: journeyLoading,
    refetch: journeyRefetch,
  } = useQuery({
    queryKey: ['user-journey', userId, limit],
    queryFn: () =>
      api<UserJourneyEvent[]>(
        `/v1/admin/enterprise/analytics/user/${encodeURIComponent(userId.trim())}/journey?limit=${Math.min(200, Math.max(10, limit))}`,
      ),
    enabled: activeTab === 'journey' && !!userId.trim(),
  });

  const {
    data: cohorts,
    error: cohortError,
    isLoading: cohortLoading,
    refetch: cohortRefetch,
  } = useQuery({
    enabled: activeTab === 'cohort',
    queryKey: ['cohort-retention', cohortSize, cohortPeriods],
    queryFn: () =>
      api<CohortRetention[]>(
        `/v1/admin/enterprise/analytics/retention?cohortSize=${cohortSize}&periods=${cohortPeriods}`,
      ),
  });

  const {
    data: heatmap,
    error: heatmapError,
    isLoading: heatmapLoading,
    refetch: heatmapRefetch,
  } = useQuery({
    queryKey: ['heatmap', route, heatmapBreakpoint],
    queryFn: () => getRouteHeatmap(route, heatmapBreakpoint),
    enabled: activeTab === 'heatmap' && !!route.trim(),
  });

  const {
    data: users,
    error: searchError,
    isLoading: searchLoading,
    refetch: searchRefetch,
  } = useQuery({
    queryKey: ['analytics-user-search', submittedSearch],
    queryFn: () =>
      api<UserSearchResult[]>(
        `/v1/admin/enterprise/analytics/search?q=${encodeURIComponent(submittedSearch.trim())}`,
      ),
    enabled: activeTab === 'search',
  });

  const {
    data: selectedReplay,
    error: replayError,
    isLoading: replayLoading,
    refetch: replayRefetch,
  } = useQuery({
    queryKey: ['session-replay', replaySessionId],
    queryFn: () =>
      api<SessionReplay>(`/v1/admin/enterprise/analytics/sessions/${encodeURIComponent(replaySessionId.trim())}`),
    enabled: activeTab === 'replay' && !!replaySessionId.trim(),
  });

  const avgSessionDurationMs = useMemo(() => {
    if (!overviewSessions.length) return 0;
    const total = overviewSessions.reduce((sum, s) => {
      const span = Math.max(
        s.activeMs ?? 0,
        s.durationMs || 0,
        new Date(s.lastSeenAt).getTime() - new Date(s.startedAt).getTime(),
      );
      return sum + Math.max(0, span);
    }, 0);
    return Math.round(total / overviewSessions.length);
  }, [overviewSessions]);

  const pagesTotals = useMemo(() => {
    const rows = pagesData ?? [];
    return rows.reduce(
      (acc, r) => {
        acc.visitors += r.visitors ?? 0;
        acc.visits += r.visits ?? 0;
        acc.totalActiveMs += r.totalActiveMs ?? 0;
        acc.clicks += r.clickCount ?? 0;
        return acc;
      },
      { visitors: 0, visits: 0, totalActiveMs: 0, clicks: 0 },
    );
  }, [pagesData]);

  const availableElementRoutes = useMemo(() => {
    const routes = new Set<string>();
    (pagesData ?? []).forEach((p) => {
      if (p.route) routes.add(p.route);
    });
    (elementsData ?? []).forEach((el) => {
      if (el.route) routes.add(el.route);
    });
    if (elementRouteFilter.trim()) routes.add(elementRouteFilter.trim());
    return [...routes].sort();
  }, [pagesData, elementsData, elementRouteFilter]);

  const filteredElements = useMemo(() => {
    const rows = elementsData ?? [];
    const needle = elementSearch.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((el) =>
      [el.elementId, el.label ?? '', el.elementTag ?? '', el.route].some((val) =>
        val.toLowerCase().includes(needle),
      ),
    );
  }, [elementsData, elementSearch]);

  async function runFunnel() {
    const steps = funnelStepsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (steps.length < 2) {
      setFunnelError('Enter at least 2 comma-separated steps (e.g. signup, onboarding, practice, purchase).');
      return;
    }
    setFunnelLoading(true);
    setFunnelError(null);
    try {
      const result = await api<FunnelAnalysis>('/v1/admin/enterprise/analytics/funnel', {
        method: 'POST',
        json: {
          name: funnelName.trim() || 'custom_funnel',
          steps,
          days: Math.max(1, Math.min(365, funnelDays)),
        },
      });
      setFunnel(result);
    } catch (e) {
      setFunnelError(e);
    } finally {
      setFunnelLoading(false);
    }
  }

  function exportJourney(format: 'csv' | 'json') {
    if (!journey?.length) return;
    const safeUser = userId.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
    if (format === 'json') {
      downloadBlob(JSON.stringify(journey, null, 2), `journey-${safeUser}.json`, 'application/json');
      return;
    }
    const headers = ['id', 'timestamp', 'eventType', 'route', 'element', 'sessionId', 'ip', 'deviceFingerprint', 'riskScore'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = journey.map((e) =>
      [
        e.id,
        new Date(e.timestamp).toISOString(),
        e.eventType,
        e.route,
        e.element ?? '',
        e.sessionId,
        e.ip,
        e.deviceFingerprint,
        e.riskScore,
      ]
        .map(esc)
        .join(','),
    );
    downloadBlob([headers.join(','), ...rows].join('\n'), `journey-${safeUser}.csv`, 'text/csv');
  }

  function openSessionReplay(sessionId: string) {
    setReplaySessionId(sessionId);
    setReplayCursor(0);
    setReplayPlaying(false);
    setActiveTab('replay');
  }

  return (
    <>
      <TabBar
        tabs={tabs}
        value={activeTab}
        onChange={(id) => setActiveTab(id as typeof activeTab)}
        label="UserIntelligence sections"
      />

      {overviewUserId && (
        <UserOverviewModal
          userId={overviewUserId}
          onClose={() => setOverviewUserId(null)}
          onOpenJourney={(uid) => {
            setOverviewUserId(null);
            setUserId(uid);
            setActiveTab('journey');
          }}
          onOpenReplay={(sid) => {
            setOverviewUserId(null);
            openSessionReplay(sid);
          }}
        />
      )}

      {activeTab === 'overview' && (
        <>
          {!overviewStats ? (
            <QueryNotice
              error={overviewError}
              onRetry={() => void refetchOverview()}
              loadingLabel="Loading live intelligence…"
            />
          ) : (
            <>
              <PageHeader
                title="User Intelligence"
                subtitle="Live telemetry, app dwell timing, element interactions, session replays, funnels, cohorts, and click heatmaps"
                actions={
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        void refetchOverview();
                        void refetchSessions();
                      }}
                    >
                      Refresh
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => setActiveTab('pages')}>
                      <Clock className="h-4 w-4" /> Pages &amp; Timing
                    </Button>
                    <Button size="sm" onClick={() => setActiveTab('search')}>
                      <Search className="h-4 w-4" /> Search Users
                    </Button>
                  </div>
                }
              />

              <MetricGrid columns={3}>
                <MetricWidget title="Active Users (5m)" value={overviewStats.activeUsers} status="ok" unit="sessions" />
                <MetricWidget
                  title="Events / sec"
                  value={overviewStats.eventsPerSecond.toFixed(2)}
                  status="ok"
                  unit="eps"
                />
                <MetricWidget
                  title="Total App Dwell (24h)"
                  value={formatDurationHms(overviewStats.totalActiveMs ?? 0)}
                  status="ok"
                  subtitle="Cumulative active foreground time"
                />
                <MetricWidget
                  title="Avg Page Dwell (24h)"
                  value={formatDurationHms(overviewStats.avgDwellMs ?? 0)}
                  status="ok"
                  subtitle="Mean active time per page visit"
                />
                <MetricWidget
                  title="Top Route"
                  value={overviewStats.topRoutes?.[0]?.route || '—'}
                  status="ok"
                  subtitle={overviewStats.topRoutes?.[0] ? `${overviewStats.topRoutes[0].count} hits (5m)` : undefined}
                />
                <MetricWidget
                  title="Avg App Session"
                  value={overviewSessions.length ? formatDurationHms(avgSessionDurationMs) : '0s'}
                  status="ok"
                  subtitle={`${overviewSessions.length} app sessions`}
                />
              </MetricGrid>

              <div className="mt-6 grid gap-4 lg:grid-cols-2">
                <Card title="Live Route Activity (Last 5m)">
                  {!overviewStats.topRoutes?.length ? (
                    <Empty>No telemetry routes recorded in the last 5 minutes.</Empty>
                  ) : (
                    <RouteBarChart routes={overviewStats.topRoutes} />
                  )}
                </Card>

                <Card
                  title="Top Clicked Elements (24h)"
                  actions={
                    <Button size="sm" variant="ghost" onClick={() => setActiveTab('pages')}>
                      Full Leaderboard
                    </Button>
                  }
                >
                  {!(overviewStats.topClickedElements ?? []).length ? (
                    <Empty>No element click telemetry recorded in the last 24 hours.</Empty>
                  ) : (
                    <Table head={['Element', 'Route', 'Tag', 'Clicks']}>
                      {(overviewStats.topClickedElements ?? []).slice(0, 8).map((el, idx) => (
                        <tr key={`${el.route ?? ''}:${el.elementId}:${idx}`}>
                          <td className="px-3 py-2">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {el.label || el.elementId}
                            </p>
                            {el.label && el.label !== el.elementId && (
                              <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
                                {el.elementId}
                              </p>
                            )}
                          </td>
                          <td className="max-w-[160px] truncate px-3 py-2 font-mono text-xs">
                            {el.route || '—'}
                          </td>
                          <td className="px-3 py-2">
                            <Badge tone="gray">{el.elementTag || 'control'}</Badge>
                          </td>
                          <td className="px-3 py-2 font-mono font-semibold tabular-nums">
                            {getElementClicks(el).toLocaleString('en-IN')}
                          </td>
                        </tr>
                      ))}
                    </Table>
                  )}
                </Card>
              </div>

              <div className="mt-4">
                <Card title="Recent App Sessions & Network Footprint">
                  {!overviewSessions.length ? (
                    <Empty>No app visitor sessions recorded yet.</Empty>
                  ) : (
                    <Table head={['User / Visitor', 'IP', 'Last Route', 'Views / Clicks', 'Duration', 'Replay']}>
                      {overviewSessions.slice(0, 10).map((s) => (
                        <tr key={s.id}>
                          <td className="px-3 py-2">
                            {s.userId ? (
                              <button
                                type="button"
                                onClick={() => setOverviewUserId(s.userId)}
                                className="font-mono text-xs font-semibold text-indigo-700 hover:underline dark:text-[#9ec5ff]"
                              >
                                {s.userId}
                              </button>
                            ) : (
                              <span className="font-mono text-xs text-slate-500">{s.visitorId.slice(0, 12)}</span>
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono text-xs">{s.ip}</td>
                          <td className="max-w-[180px] truncate px-3 py-2 font-mono text-xs">{s.lastRoute}</td>
                          <td className="px-3 py-2 font-mono text-xs tabular-nums">
                            {s.pageViews} / {s.clickCount}
                          </td>
                          <td className="px-3 py-2 font-mono text-xs tabular-nums">
                            {formatDurationHms(
                              Math.max(
                                s.activeMs ?? 0,
                                s.durationMs,
                                new Date(s.lastSeenAt).getTime() - new Date(s.startedAt).getTime(),
                              ),
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <Button size="sm" variant="ghost" onClick={() => openSessionReplay(s.sessionId)}>
                              Replay
                            </Button>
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

      {activeTab === 'pages' && (
        <>
          <PageHeader
            title="Pages, Dwell Time & Element Clicks"
            subtitle="Inspect per-route active dwell time, scroll depth, and element click demand across the student app"
            actions={
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Lookback Window" className="w-36">
                  <Select
                    value={String(pagesDays)}
                    onChange={(e) => setPagesDays(Number(e.target.value))}
                  >
                    <option value="7">Last 7 days</option>
                    <option value="30">Last 30 days</option>
                    <option value="90">Last 90 days</option>
                  </Select>
                </Field>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void refetchPages();
                    void refetchElements();
                  }}
                >
                  Refresh
                </Button>
              </div>
            }
          />

          <MetricGrid columns={4}>
            <MetricWidget title="Routes Tracked" value={(pagesData ?? []).length} status="ok" />
            <MetricWidget
              title={`Total Active Time (${pagesDays}d)`}
              value={formatDurationHms(pagesTotals.totalActiveMs)}
              status="ok"
            />
            <MetricWidget
              title={`Total Page Visits (${pagesDays}d)`}
              value={pagesTotals.visits}
              status="ok"
            />
            <MetricWidget
              title={`Tracked Clicks (${pagesDays}d)`}
              value={pagesTotals.clicks}
              status="ok"
            />
          </MetricGrid>

          <div className="mt-6 space-y-6">
            <Card title={`Per-Page Dwell & Engagement (${pagesDays}d)`}>
              {pagesError && <ErrorBox error={pagesError} />}
              {pagesLoading ? (
                <QueryNotice error={null} onRetry={() => void refetchPages()} loadingLabel="Loading page dwell metrics…" />
              ) : !(pagesData ?? []).length ? (
                <Empty>No per-page dwell or engagement telemetry recorded in the last {pagesDays} days.</Empty>
              ) : (
                <Table
                  head={[
                    'Route',
                    'Visitors',
                    'Visits',
                    'Total Active Time',
                    'Avg Dwell Time',
                    'Max Scroll %',
                    'Total Clicks',
                    'Top Clicked Elements',
                  ]}
                >
                  {(pagesData ?? []).map((p) => (
                    <tr key={p.route}>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setElementRouteFilter(p.route)}
                          className="font-mono text-xs font-semibold text-indigo-700 hover:underline dark:text-[#9ec5ff]"
                          title="Filter element click leaderboard by this route"
                        >
                          {p.route}
                        </button>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums">{p.visitors.toLocaleString('en-IN')}</td>
                      <td className="px-4 py-3 font-mono tabular-nums">{p.visits.toLocaleString('en-IN')}</td>
                      <td className="px-4 py-3 font-mono font-semibold tabular-nums">
                        {formatDurationHms(p.totalActiveMs)}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums">
                        {formatDurationHms(p.avgDwellMs)}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums">
                        {Math.round(p.maxScrollDepth ?? 0)}%
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold tabular-nums">
                        {p.clickCount.toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-3">
                        {!p.topElements?.length ? (
                          <span className="text-xs text-slate-500 dark:text-slate-400">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {p.topElements.slice(0, 3).map((el) => (
                              <Badge key={el.elementId} tone="indigo" className="normal-case">
                                {(el.label || el.elementId).slice(0, 24)} · {el.clicks}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>

            <Card
              title="Element Click Leaderboard"
              actions={
                elementRouteFilter || elementSearch ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setElementRouteFilter('');
                      setElementSearch('');
                    }}
                  >
                    Clear Filters
                  </Button>
                ) : undefined
              }
            >
              <div className="mb-4 grid gap-3 sm:grid-cols-2">
                <Field label="Filter by Route">
                  <Select
                    value={elementRouteFilter}
                    onChange={(e) => setElementRouteFilter(e.target.value)}
                  >
                    <option value="">All routes</option>
                    {availableElementRoutes.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Search Elements">
                  <Input
                    value={elementSearch}
                    onChange={(e) => setElementSearch(e.target.value)}
                    placeholder="Filter by element ID, label, tag, or route…"
                  />
                </Field>
              </div>

              {elementsError && <ErrorBox error={elementsError} />}
              {elementsLoading ? (
                <QueryNotice error={null} onRetry={() => void refetchElements()} loadingLabel="Loading element click leaderboard…" />
              ) : !filteredElements.length ? (
                <Empty>
                  {!(elementsData ?? []).length
                    ? `No element clicks recorded${elementRouteFilter ? ` on ${elementRouteFilter}` : ''} in the last ${pagesDays} days.`
                    : 'No element click records match your search filter.'}
                </Empty>
              ) : (
                <Table head={['Element', 'Element ID', 'Tag', 'Route', 'Unique Users', 'Clicks', 'Last Clicked']}>
                  {filteredElements.map((el, idx) => (
                    <tr key={`${el.route}:${el.elementId}:${idx}`}>
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">
                        <span className="inline-flex items-center gap-1.5">
                          <MousePointerClick className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                          {el.label || el.elementId}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                        {el.elementId}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone="gray">{el.elementTag || 'control'}</Badge>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">{el.route}</td>
                      <td className="px-4 py-3 font-mono tabular-nums">
                        {el.uniqueUsers.toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-3 font-mono font-bold tabular-nums">
                        {el.clickCount.toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                        {fmtDate(el.lastClickedAt)}
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>
          </div>
        </>
      )}

      {activeTab === 'search' && (
        <>
          <PageHeader
            title="User Search"
            subtitle="Search by display name, email, user ID, IP address, cookie visitorId, or device fingerprint"
          />

          <Card className="mb-6">
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                setSubmittedSearch(searchTerm);
              }}
            >
              <Field label="Search Query" className="min-w-[260px] flex-1">
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Name, email, user ID, IP, visitorId, or fingerprint (blank = recent 25)"
                />
              </Field>
              <Button type="submit" disabled={searchLoading}>
                {searchLoading ? 'Searching…' : 'Search'}
              </Button>
              {submittedSearch && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setSearchTerm('');
                    setSubmittedSearch('');
                  }}
                >
                  Clear
                </Button>
              )}
            </form>
          </Card>

          {searchError && <ErrorBox error={searchError} />}
          {searchLoading ? (
            <QueryNotice error={null} onRetry={() => void searchRefetch()} loadingLabel="Searching users…" />
          ) : users ? (
            <Card>
              {!users.length ? (
                <Empty>No matching users found.</Empty>
              ) : (
                <Table head={['User', 'Profile', 'Activity', 'Coins (P / E)', 'Joined', 'Actions']}>
                  {users.map((u) => {
                    const lastActive = u.lastActiveOn ? new Date(u.lastActiveOn).getTime() : 0;
                    const recent = lastActive > 0 && Date.now() - lastActive < 7 * 86_400_000;
                    return (
                      <tr key={u.id}>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => setOverviewUserId(u.id)}
                            className="text-left hover:underline"
                          >
                            <p className="font-semibold">{u.displayName}</p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">{u.email || u.id}</p>
                          </button>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {u.audience === 'SCHOOL'
                            ? `School · Class ${u.classLevel}`
                            : u.audience === 'EXAM'
                              ? 'Exam aspirant'
                              : 'Not onboarded'}{' '}
                          · {u.language} · Lv.{u.level}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={recent ? 'green' : lastActive > 0 ? 'amber' : 'gray'}>
                            {recent ? 'Active (7d)' : u.lastActiveOn ? new Date(u.lastActiveOn).toLocaleDateString() : 'No activity'}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs">
                          {u.wallet ? `${u.wallet.purchased} / ${u.wallet.earned}` : '0 / 0'}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                          {new Date(u.createdAt).toLocaleDateString()}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex gap-1">
                            <Button variant="secondary" size="sm" onClick={() => setOverviewUserId(u.id)}>
                              Overview
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setUserId(u.id);
                                setActiveTab('journey');
                              }}
                            >
                              Journey
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </Table>
              )}
            </Card>
          ) : null}
        </>
      )}

      {activeTab === 'journey' && (
        <>
          <PageHeader
            title="User Journey"
            subtitle="Inspect every telemetry event, API request, order, wallet transaction, and exam attempt"
            actions={
              journey?.length ? (
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={() => exportJourney('csv')}>
                    <Download className="h-4 w-4" /> Export CSV
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => exportJourney('json')}>
                    <Download className="h-4 w-4" /> Export JSON
                  </Button>
                </div>
              ) : undefined
            }
          />

          <Card className="mb-6">
            <form
              className="flex flex-wrap items-end gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (userId.trim()) void journeyRefetch();
              }}
            >
              <Field label="User ID" className="min-w-[260px] flex-1">
                <Input
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                  placeholder="Enter user ID (or select from User Search)"
                />
              </Field>
              <Field label="Event Limit (10-200)" className="w-40">
                <Input
                  type="number"
                  value={limit}
                  onChange={(e) => setLimit(Math.min(200, Math.max(10, parseInt(e.target.value, 10) || 100)))}
                  min={10}
                  max={200}
                  step={10}
                />
              </Field>
              <Button type="submit" disabled={!userId.trim() || journeyLoading}>
                {journeyLoading ? 'Loading…' : 'Load Journey'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => userId.trim() && setOverviewUserId(userId.trim())}
                disabled={!userId.trim()}
              >
                Full Monitoring Panel
              </Button>
            </form>
          </Card>

          {journeyError && <ErrorBox error={journeyError} />}
          {journeyLoading ? (
            <QueryNotice error={null} onRetry={() => void journeyRefetch()} loadingLabel="Loading user journey…" />
          ) : journey ? (
            <Card>
              {!journey.length ? (
                <Empty>No events found for this user.</Empty>
              ) : (
                <Table head={['Time', 'Type', 'Route', 'Element / Detail', 'IP', 'Device', 'Risk', 'Replay']}>
                  {journey.map((event) => {
                    const isSessionReplayable =
                      event.sessionId &&
                      !['http', 'commerce', 'wallet', 'exam'].includes(event.sessionId);
                    return (
                      <tr
                        key={event.id}
                        className={
                          event.riskScore > 60
                            ? 'bg-rose-50/70 dark:bg-[#44242c]/60'
                            : event.riskScore > 30
                              ? 'bg-amber-50/70 dark:bg-[#3b301e]/60'
                              : undefined
                        }
                      >
                        <td className="px-4 py-2 text-xs text-slate-500 dark:text-slate-400">
                          {new Date(event.timestamp).toLocaleString()}
                        </td>
                        <td className="px-4 py-2">
                          <Badge
                            tone={
                              event.eventType === 'error'
                                ? 'red'
                                : event.eventType === 'click'
                                  ? 'blue'
                                  : 'gray'
                            }
                          >
                            {event.eventType}
                          </Badge>
                        </td>
                        <td className="max-w-xs truncate px-4 py-2 font-mono text-xs">{event.route}</td>
                        <td className="max-w-xs truncate px-4 py-2 text-xs text-slate-600 dark:text-slate-300">
                          {event.element || '—'}
                        </td>
                        <td className="px-4 py-2 font-mono text-xs">{event.ip}</td>
                        <td className="px-4 py-2 font-mono text-xs">{event.deviceFingerprint.slice(0, 14)}</td>
                        <td className="px-4 py-2">
                          <Badge tone={event.riskScore > 60 ? 'red' : event.riskScore > 30 ? 'amber' : 'green'}>
                            {event.riskScore}
                          </Badge>
                        </td>
                        <td className="px-4 py-2">
                          {isSessionReplayable ? (
                            <Button size="sm" variant="ghost" onClick={() => openSessionReplay(event.sessionId)}>
                              Replay
                            </Button>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </Table>
              )}
            </Card>
          ) : (
            <Empty>Enter a user ID or open a user from User Search to inspect their activity stream.</Empty>
          )}
        </>
      )}

      {activeTab === 'replay' && (
        <>
          <PageHeader
            title="Session Replay"
            subtitle="Inspect chronological telemetry events, scroll depth, and tap/click coordinates for a visitor session"
          />

          <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
            <Card title="Select Session">
              <div className="space-y-3">
                <Field label="Filter by User ID">
                  <Input
                    value={replayFilterUser}
                    onChange={(e) => setReplayFilterUser(e.target.value)}
                    placeholder="Optional user ID"
                  />
                </Field>
                <Field label="Direct Session ID">
                  <div className="flex gap-2">
                    <Input
                      aria-label="Direct Session ID"
                      value={replaySessionId}
                      onChange={(e) => setReplaySessionId(e.target.value)}
                      placeholder="Session ID"
                    />
                    <Button size="sm" disabled={!replaySessionId.trim()} onClick={() => void replayRefetch()}>
                      Load
                    </Button>
                  </div>
                </Field>
                <div className="max-h-96 space-y-2 overflow-y-auto pt-1">
                  {overviewSessions.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => openSessionReplay(s.sessionId)}
                      className={cx(
                        'w-full rounded-xl border p-2.5 text-left text-xs transition-colors',
                        replaySessionId === s.sessionId
                          ? 'border-brand-500 bg-amber-50/70 dark:bg-[#3b301e]'
                          : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/60',
                      )}
                    >
                      <p className="truncate font-mono font-semibold">{s.sessionId}</p>
                      <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                        {s.userId ?? s.visitorId.slice(0, 12)} · {s.ip} · {s.pageViews} views / {s.clickCount} clicks
                      </p>
                    </button>
                  ))}
                  {!overviewSessions.length && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">No recorded visitor sessions yet.</p>
                  )}
                </div>
              </div>
            </Card>

            <Card title={selectedReplay ? `Replay · ${selectedReplay.sessionId}` : 'Session Timeline Player'}>
              {replayError && <ErrorBox error={replayError} />}
              {replayLoading ? (
                <QueryNotice error={null} onRetry={() => void replayRefetch()} loadingLabel="Loading session events…" />
              ) : selectedReplay ? (
                <SessionReplayPlayer
                  replay={selectedReplay}
                  cursor={replayCursor}
                  setCursor={setReplayCursor}
                  playing={replayPlaying}
                  setPlaying={setReplayPlaying}
                />
              ) : (
                <Empty>Select a visitor session from the left panel to replay its events.</Empty>
              )}
            </Card>
          </div>
        </>
      )}

      {activeTab === 'funnel' && (
        <>
          <PageHeader
            title="Interactive Funnel Builder"
            subtitle="Measure step-by-step conversion across signup, onboarding, practice, and paid orders"
            actions={
              <Button onClick={() => void runFunnel()} disabled={funnelLoading}>
                {funnelLoading ? 'Running…' : 'Run Funnel Query'}
              </Button>
            }
          />

          {Boolean(funnelError) && (
            <div className="mb-4">
              <ErrorBox error={funnelError} />
            </div>
          )}

          <Card className="mb-6">
            <div className="grid gap-4 sm:grid-cols-4">
              <Field label="Funnel Name">
                <Input value={funnelName} onChange={(e) => setFunnelName(e.target.value)} />
              </Field>
              <Field label="Lookback Window (days)">
                <Select value={String(funnelDays)} onChange={(e) => setFunnelDays(Number(e.target.value))}>
                  <option value="7">7 days</option>
                  <option value="30">30 days</option>
                  <option value="90">90 days</option>
                  <option value="180">180 days</option>
                </Select>
              </Field>
              <Field
                label="Steps (comma-separated)"
                hint="Supported keys: signup, onboarding, practice, purchase"
                className="sm:col-span-2"
              >
                <Input
                  value={funnelStepsText}
                  onChange={(e) => setFunnelStepsText(e.target.value)}
                  placeholder="signup, onboarding, practice, purchase"
                />
              </Field>
            </div>
          </Card>

          {funnel && (
            <Card title={`Funnel Results · Overall Conversion ${funnel.overallConversion.toFixed(1)}%`}>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>Funnel: {funnelName} ({funnelDays}d window)</span>
                <span>Median time to convert: {funnel.medianTimeToConvert} min</span>
              </div>
              <div className="space-y-3">
                {funnel.steps.map((step, i) => (
                  <div
                    key={`${step.label}-${i}`}
                    className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-100 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-800 dark:bg-[#19355e] dark:text-[#9ec5ff]">
                      {i + 1}
                    </span>
                    <div className="min-w-[180px] flex-1">
                      <p className="font-semibold capitalize">{step.label}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {step.count.toLocaleString()} users · {step.conversionRate.toFixed(1)}% of top ·{' '}
                        {step.dropOff.toFixed(1)}% step drop-off
                      </p>
                    </div>
                    <div className="h-3.5 w-48 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                      <div
                        className="h-full rounded-full bg-brand-500 transition-all duration-200"
                        style={{ width: `${Math.max(0, Math.min(100, step.conversionRate))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </>
      )}

      {activeTab === 'cohort' && (
        <>
          <PageHeader
            title="Cohort Retention"
            subtitle="Periodic student retention heatmap by signup cohort"
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  aria-label="Cohort window days"
                  value={String(cohortSize)}
                  onChange={(e) => setCohortSize(Number(e.target.value))}
                  className="w-36"
                >
                  <option value="7">7-day cohorts</option>
                  <option value="14">14-day cohorts</option>
                  <option value="30">30-day cohorts</option>
                </Select>
                <Select
                  aria-label="Periods count"
                  value={String(cohortPeriods)}
                  onChange={(e) => setCohortPeriods(Number(e.target.value))}
                  className="w-32"
                >
                  <option value="6">6 periods</option>
                  <option value="8">8 periods</option>
                  <option value="12">12 periods</option>
                </Select>
              </div>
            }
          />

          {cohortError && <ErrorBox error={cohortError} />}
          {cohortLoading ? (
            <QueryNotice error={null} onRetry={() => void cohortRefetch()} loadingLabel="Building cohort matrix…" />
          ) : cohorts ? (
            <Card>
              {!cohorts.length ? (
                <Empty>No cohorts available yet.</Empty>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm tabular-nums">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2 text-left font-semibold">Cohort</th>
                        <th className="px-3 py-2 text-left font-semibold">Size</th>
                        {Array.from({ length: Math.max(...cohorts.map((c) => c.retention.length), 1) }, (_, i) => (
                          <th key={i} className="px-3 py-2 text-center font-semibold">
                            P{i}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                      {cohorts.map((cohort, i) => (
                        <tr key={i}>
                          <td className="px-3 py-2 font-mono text-xs font-semibold">{cohort.cohort}</td>
                          <td className="px-3 py-2 font-mono text-xs text-slate-600 dark:text-slate-300">
                            {cohort.size}
                          </td>
                          {cohort.retention.map((ret, j) => (
                            <td key={j} className="px-2 py-2 text-center">
                              <span
                                className={cx(
                                  'inline-block min-w-[46px] rounded px-2 py-1 font-mono text-xs font-semibold',
                                  ret >= 50
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-[#143b35] dark:text-[#8ee5c0]'
                                    : ret >= 25
                                      ? 'bg-amber-100 text-amber-800 dark:bg-[#3b301e] dark:text-[#fbd38d]'
                                      : ret > 0
                                        ? 'bg-indigo-100 text-indigo-800 dark:bg-[#19355e] dark:text-[#9ec5ff]'
                                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
                                )}
                              >
                                {ret.toFixed(0)}%
                              </span>
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          ) : null}
        </>
      )}

      {activeTab === 'heatmap' && (
        <>
          <PageHeader
            title="Click & Scroll Heatmaps"
            subtitle="Visualize tap coordinates, viewport breakpoints, scroll reach, and top clicked elements by route"
          />

          <Card className="mb-6">
            <form
              className="flex flex-wrap items-end gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                void heatmapRefetch();
              }}
            >
              <Field label="Target Route" className="min-w-[240px] flex-1">
                <Input
                  value={route}
                  onChange={(e) => setRoute(e.target.value)}
                  placeholder="/home, /arena, /store"
                />
              </Field>
              <Field label="Viewport Breakpoint" className="w-48">
                <Select
                  value={heatmapBreakpoint}
                  onChange={(e) => setHeatmapBreakpoint(e.target.value as HeatmapBreakpoint)}
                >
                  <option value="all">All viewports</option>
                  <option value="desktop">Desktop</option>
                  <option value="mobile">Mobile</option>
                </Select>
              </Field>
              <Button type="submit" disabled={!route.trim() || heatmapLoading}>
                {heatmapLoading ? 'Loading…' : 'Load Heatmap'}
              </Button>
            </form>
          </Card>

          {heatmapError && <ErrorBox error={heatmapError} />}
          {heatmapLoading ? (
            <QueryNotice error={null} onRetry={() => void heatmapRefetch()} loadingLabel="Loading heatmap…" />
          ) : heatmap ? (
            <div className="space-y-4">
              <div className="grid gap-4 lg:grid-cols-2">
                <Card
                  title={`Click Density Overlay (${heatmap.route})`}
                  actions={<Badge tone="indigo">{heatmapBreakpoint}</Badge>}
                >
                  {!(heatmap.points ?? heatmap.clicks ?? []).length ? (
                    <Empty>
                      No click coordinates recorded for {heatmap.route} ({heatmapBreakpoint}) in the last 30 days.
                    </Empty>
                  ) : (
                    <ClickHeatmapSvg
                      clicks={heatmap.points ?? heatmap.clicks ?? []}
                      hovered={hoveredClick}
                      onHover={setHoveredClick}
                    />
                  )}
                </Card>

                <Card title="Top Clicked Elements on Route">
                  {!(heatmap.elements ?? []).length ? (
                    <Empty>
                      No element clicks recorded on {heatmap.route} ({heatmapBreakpoint}) in the last 30 days.
                    </Empty>
                  ) : (
                    <Table head={['Element', 'Element ID', 'Tag', 'Clicks']}>
                      {(heatmap.elements ?? []).map((el, idx) => (
                        <tr key={`${el.elementId}:${idx}`}>
                          <td className="px-3 py-2 font-semibold">{el.label || el.elementId}</td>
                          <td className="px-3 py-2 font-mono text-xs text-slate-600 dark:text-slate-300">
                            {el.elementId}
                          </td>
                          <td className="px-3 py-2">
                            <Badge tone="gray">{el.elementTag || 'control'}</Badge>
                          </td>
                          <td className="px-3 py-2 font-mono font-bold tabular-nums">
                            {getElementClicks(el).toLocaleString('en-IN')}
                          </td>
                        </tr>
                      ))}
                    </Table>
                  )}
                </Card>
              </div>

              <Card title="Scroll Depth Reach">
                {!heatmap.scrollDepth.length ? (
                  <Empty>No scroll depth events recorded.</Empty>
                ) : (
                  <div className="space-y-4">
                    {(() => {
                      const maxUsers = Math.max(1, ...heatmap.scrollDepth.map((d) => d.users));
                      return heatmap.scrollDepth.map((d) => {
                        const pct = Math.round((d.users / maxUsers) * 100);
                        return (
                          <div key={d.depth} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-mono font-semibold">{d.depth}% page depth</span>
                              <span className="font-mono text-slate-600 tabular-nums dark:text-slate-300">
                                {d.users.toLocaleString('en-IN')} users ({pct}%)
                              </span>
                            </div>
                            <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                              <div
                                className="h-full rounded-full bg-indigo-600 dark:bg-indigo-400"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      });
                    })()}
                  </div>
                )}
              </Card>
            </div>
          ) : null}
        </>
      )}
    </>
  );
}

function RouteBarChart({ routes }: { routes: { route: string; count: number }[] }) {
  const max = Math.max(1, ...routes.map((r) => r.count));
  return (
    <div className="space-y-2.5">
      {routes.map((r, i) => {
        const pct = Math.max(4, Math.round((r.count / max) * 100));
        return (
          <div key={`${r.route}-${i}`} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-mono font-medium">{r.route}</span>
              <span className="shrink-0 font-mono font-semibold tabular-nums">{r.count}</span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ClickHeatmapSvg({
  clicks,
  hovered,
  onHover,
}: {
  clicks: { x: number; y: number; count: number }[];
  hovered: { x: number; y: number; count: number } | null;
  onHover: (pt: { x: number; y: number; count: number } | null) => void;
}) {
  const maxX = Math.max(430, ...clicks.map((c) => c.x + 25));
  const maxY = Math.max(850, ...clicks.map((c) => c.y + 25));
  const maxCount = Math.max(1, ...clicks.map((c) => c.count));

  return (
    <div className="space-y-2">
      <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900">
        <svg viewBox={`0 0 ${maxX} ${maxY}`} className="h-[340px] w-full">
          <rect width={maxX} height={maxY} className="fill-slate-50 dark:fill-slate-900" />
          {[0.25, 0.5, 0.75].map((f) => (
            <line
              key={f}
              x1={0}
              y1={maxY * f}
              x2={maxX}
              y2={maxY * f}
              className="stroke-slate-200 dark:stroke-slate-800"
              strokeDasharray="4 4"
            />
          ))}
          {clicks.map((pt, idx) => {
            const intensity = pt.count / maxCount;
            const r = Math.max(8, 8 + intensity * 18);
            const color = intensity > 0.65 ? '#e11d48' : intensity > 0.3 ? '#f59e0b' : '#4f46e5';
            return (
              <g
                key={`${pt.x}-${pt.y}-${idx}`}
                onMouseEnter={() => onHover(pt)}
                onMouseLeave={() => onHover(null)}
                className="cursor-pointer"
              >
                <circle cx={pt.x} cy={pt.y} r={r} fill={color} fillOpacity={0.22 + intensity * 0.45} />
                <circle cx={pt.x} cy={pt.y} r={3.5} fill={color} />
              </g>
            );
          })}
        </svg>
        {hovered && (
          <div className="absolute right-2 top-2 rounded-lg border border-slate-200 bg-white/95 px-2.5 py-1.5 font-mono text-xs shadow-sm dark:border-slate-600 dark:bg-[#142039]">
            ({hovered.x}, {hovered.y}) · {hovered.count} clicks
          </div>
        )}
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {clicks.length} click hotspot buckets plotted · max bucket density {maxCount} clicks
      </p>
    </div>
  );
}

function SessionReplayPlayer({
  replay,
  cursor,
  setCursor,
  playing,
  setPlaying,
}: {
  replay: SessionReplay;
  cursor: number;
  setCursor: React.Dispatch<React.SetStateAction<number>>;
  playing: boolean;
  setPlaying: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  const total = replay.events.length;
  const safeCursor = Math.min(cursor, Math.max(0, total - 1));
  const currentEvent = replay.events[safeCursor];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-700 dark:bg-slate-800/50">
        <div>
          <span className="font-semibold">User:</span>{' '}
          <span className="font-mono">{replay.userId}</span> ·{' '}
          <span className="font-semibold">Pages:</span> {replay.pagesVisited} ·{' '}
          <span className="font-semibold">Duration:</span> {formatDurationMs(replay.duration)}
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            disabled={!total}
            onClick={() => {
              setPlaying(false);
              setCursor(0);
            }}
            aria-label="Reset replay"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!total}
            onClick={() => {
              if (!playing && safeCursor >= total - 1) setCursor(0);
              setPlaying((p) => !p);
            }}
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {playing ? 'Pause' : 'Step / Play'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={safeCursor >= total - 1}
            onClick={() => setCursor((c) => Math.min(total - 1, c + 1))}
          >
            <SkipForward className="h-3.5 w-3.5" /> Next
          </Button>
        </div>
      </div>

      {!total ? (
        <Empty>No granular events recorded inside this session.</Empty>
      ) : (
        <>
          <input
            type="range"
            aria-label="Replay timeline step"
            min={0}
            max={Math.max(0, total - 1)}
            value={safeCursor}
            onChange={(e) => {
              setPlaying(false);
              setCursor(Number(e.target.value));
            }}
            className="w-full accent-amber-500"
          />

          {currentEvent && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 text-xs dark:border-indigo-700 dark:bg-indigo-950/30">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono font-bold">
                  Step {safeCursor + 1}/{total} · {currentEvent.eventType} · {currentEvent.route}
                </span>
                <span className="font-mono text-slate-500">
                  {new Date(currentEvent.timestamp).toLocaleTimeString()}
                </span>
              </div>
              {currentEvent.element && (
                <p className="mt-1">
                  Target element: <span className="font-mono">{currentEvent.element}</span>
                </p>
              )}
              <pre className="mt-2 overflow-x-auto rounded-lg bg-white p-2 font-mono text-xs dark:bg-slate-900">
                {JSON.stringify(currentEvent.metadata ?? {}, null, 2)}
              </pre>
            </div>
          )}

          <div className="max-h-64 space-y-1 overflow-y-auto">
            {replay.events.map((ev, i) => (
              <button
                key={ev.id}
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setCursor(i);
                }}
                className={cx(
                  'flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition-colors',
                  i === safeCursor
                    ? 'bg-brand-500/20 font-semibold'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50',
                )}
              >
                <span className="truncate font-mono">
                  #{i + 1} [{ev.eventType}] {ev.route} {ev.element ? `· ${ev.element}` : ''}
                </span>
                <span className="shrink-0 font-mono text-slate-500">
                  {new Date(ev.timestamp).toLocaleTimeString()}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function UserOverviewModal({
  userId,
  onClose,
  onOpenJourney,
  onOpenReplay,
}: {
  userId: string;
  onClose: () => void;
  onOpenJourney: (uid: string) => void;
  onOpenReplay: (sessionId: string) => void;
}) {
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['user-overview', userId],
    queryFn: () =>
      api<UserOverviewPayload>(`/v1/admin/enterprise/analytics/user/${encodeURIComponent(userId)}/overview`),
  });

  const pageDwellStats = data?.pageDwellStats ?? [];
  const topClickedElements = data?.topClickedElements ?? [];
  const recentSearches = data?.recentSearches ?? [];
  const petDeliveries = data?.petDeliveries ?? [];
  const petAttributions = data?.petAttributions ?? [];

  const petConversionRevenuePaise = petAttributions.reduce(
    (sum, a) => sum + (a.revenuePaise ?? a.cashPaise ?? a.amountPaise ?? 0),
    0,
  );
  const petClicksCount = petDeliveries.filter((d) => Boolean(d.clickedAt) || d.status === 'click').length;
  const petDismissCount = petDeliveries.filter((d) => Boolean(d.dismissedAt) || d.status === 'dismiss').length;

  const topTraits = data?.psychologyProfile
    ? (
        [
          ['Openness', data.psychologyProfile.openness],
          ['Conscientiousness', data.psychologyProfile.conscientiousness],
          ['Extraversion', data.psychologyProfile.extraversion],
          ['Agreeableness', data.psychologyProfile.agreeableness],
          ['Neuroticism', data.psychologyProfile.neuroticism],
          ['Competitiveness', data.psychologyProfile.competitiveness],
          ['Loss Aversion', data.psychologyProfile.lossAversion],
          ['Instant Grat.', data.psychologyProfile.instantGratification],
        ] as const
      )
        .slice()
        .sort((a, b) => b[1] - a[1])
    : [];

  return (
    <Modal open onClose={onClose} title={`User Monitoring · ${data?.user.displayName ?? userId}`} wide>
      {error || isLoading ? (
        <QueryNotice error={error} onRetry={() => void refetch()} loadingLabel="Loading user intelligence…" />
      ) : (
        data && (
          <div className="space-y-4 text-sm">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <p className="text-xs text-slate-500">Status &amp; Streak</p>
                <p className="mt-1 font-bold tabular-nums">
                  {data.user.status} · {data.user.streakDays}d
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <p className="text-xs text-slate-500">Total App Active Time</p>
                <p className="mt-1 font-mono font-bold tabular-nums">
                  {formatDurationHms(data.telemetryStats.totalActiveMs ?? 0)}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <p className="text-xs text-slate-500">Wallet (P / E / Held)</p>
                <p className="mt-1 font-mono font-bold tabular-nums">
                  {data.user.wallet
                    ? `${data.user.wallet.purchased} / ${data.user.wallet.earned} / ${data.user.wallet.held}`
                    : '0 / 0 / 0'}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <p className="text-xs text-slate-500">Total Spent ({data.financialStats.paidOrdersCount} orders)</p>
                <p className="mt-1 font-mono font-bold tabular-nums">
                  {formatRupees(data.financialStats.totalSpentPaise)}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                <p className="text-xs text-slate-500">Clicks / Views</p>
                <p className="mt-1 font-mono font-bold tabular-nums">
                  {data.telemetryStats.totalClicks.toLocaleString('en-IN')} /{' '}
                  {data.telemetryStats.totalPageViews.toLocaleString('en-IN')}
                </p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="text-xs font-semibold text-slate-500">IPs Seen ({data.ipsSeen.length})</p>
                <p className="mt-1 break-all font-mono text-xs">{data.ipsSeen.join(', ') || '—'}</p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="text-xs font-semibold text-slate-500">Cookie Visitor IDs ({data.visitorIds.length})</p>
                <p className="mt-1 break-all font-mono text-xs">{data.visitorIds.join(', ') || '—'}</p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="text-xs font-semibold text-slate-500">
                  Device Fingerprints ({data.deviceFingerprints.length})
                </p>
                <p className="mt-1 break-all font-mono text-xs">{data.deviceFingerprints.join(', ') || '—'}</p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                Per-Page Time Spent ({pageDwellStats.length})
              </p>
              {!pageDwellStats.length ? (
                <Empty>No per-page dwell telemetry recorded for this user yet.</Empty>
              ) : (
                <Table head={['Route', 'Visits', 'Total Time', 'Max Scroll', 'Clicks', 'Last Visited']}>
                  {pageDwellStats.slice(0, 12).map((row) => (
                    <tr key={row.route}>
                      <td className="px-3 py-2 font-mono text-xs font-semibold">{row.route}</td>
                      <td className="px-3 py-2 font-mono tabular-nums">
                        {(row.visitCount ?? row.visits ?? 0).toLocaleString('en-IN')}
                      </td>
                      <td className="px-3 py-2 font-mono font-semibold tabular-nums">
                        {formatDurationHms(row.totalActiveMs)}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums">
                        {Math.round(row.maxScrollDepth ?? 0)}%
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums">
                        {row.clickCount.toLocaleString('en-IN')}
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">
                        {fmtDate(row.lastVisitedAt)}
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            </div>

            <div className="grid gap-3 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                  Top Clicked Elements ({topClickedElements.length})
                </p>
                {!topClickedElements.length ? (
                  <Empty>No clicked elements recorded for this user yet.</Empty>
                ) : (
                  <Table head={['Element', 'Route', 'Tag', 'Clicks']}>
                    {topClickedElements.slice(0, 10).map((el, idx) => (
                      <tr key={`${el.route ?? ''}:${el.elementId}:${idx}`}>
                        <td className="px-3 py-2 text-xs font-semibold">{el.label || el.elementId}</td>
                        <td className="max-w-[140px] truncate px-3 py-2 font-mono text-xs">{el.route || '—'}</td>
                        <td className="px-3 py-2">
                          <Badge tone="gray">{el.elementTag || 'control'}</Badge>
                        </td>
                        <td className="px-3 py-2 font-mono font-semibold tabular-nums">
                          {getElementClicks(el).toLocaleString('en-IN')}
                        </td>
                      </tr>
                    ))}
                  </Table>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                  Recent Search &amp; Filter Queries ({recentSearches.length})
                </p>
                {!recentSearches.length ? (
                  <Empty>No search or filter queries recorded for this user yet.</Empty>
                ) : (
                  <div className="max-h-60 space-y-2 overflow-y-auto text-xs">
                    {recentSearches.slice(0, 15).map((qRow, idx) => {
                      const filterSummary = formatSearchFilters(qRow.filters);
                      return (
                        <div
                          key={qRow.id ?? `${qRow.query}-${idx}`}
                          className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/40"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {qRow.query || '(filter-only query)'}
                            </span>
                            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                              {fmtDate(qRow.createdAt)}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                            {qRow.route && <span className="font-mono">{qRow.route}</span>}
                            {filterSummary && <span>{filterSummary}</span>}
                            {typeof qRow.resultCount === 'number' && (
                              <Badge tone="gray" className="tabular-nums">
                                {qRow.resultCount} results
                              </Badge>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {data.psychologyProfile ? (
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Pet Psychology Profile · {data.psychologyProfile.persona} ({data.psychologyProfile.segment})
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {topTraits.slice(0, 3).map(([name, val]) => (
                      <Badge key={name} tone="indigo" className="tabular-nums normal-case">
                        {name} {(val * 100).toFixed(0)}%
                      </Badge>
                    ))}
                    <Badge tone="blue" className="tabular-nums">
                      Confidence {(data.psychologyProfile.confidence * 100).toFixed(0)}% ·{' '}
                      {data.psychologyProfile.sampleCount} samples
                    </Badge>
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-4">
                  {topTraits.map(([label, val]) => (
                    <div key={label} className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span>{label}</span>
                        <span className="font-mono tabular-nums">{(val * 100).toFixed(0)}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-700">
                        <div className="h-full rounded-full bg-indigo-500" style={{ width: `${Math.round(val * 100)}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                  Pet Psychology Profile
                </p>
                <Empty>No Pet psychology profile has been generated for this user yet.</Empty>
              </div>
            )}

            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Pet Deliveries &amp; Conversions
                </p>
                <div className="flex flex-wrap gap-2 text-xs tabular-nums">
                  <Badge tone="blue">{petDeliveries.length} deliveries</Badge>
                  <Badge tone="green">{petClicksCount} clicked</Badge>
                  <Badge tone="amber">{petDismissCount} dismissed</Badge>
                  <Badge tone="violet">
                    {petAttributions.length} conversions ({formatRupees(petConversionRevenuePaise)})
                  </Badge>
                </div>
              </div>
              {!petDeliveries.length && !petAttributions.length ? (
                <Empty>No Pet deliveries or attributed conversions recorded for this user yet.</Empty>
              ) : (
                <div className="grid gap-3 lg:grid-cols-2">
                  <div>
                    <p className="mb-1.5 text-xs font-semibold text-slate-500">
                      Recent Deliveries ({petDeliveries.length})
                    </p>
                    {!petDeliveries.length ? (
                      <p className="text-xs text-slate-500">No deliveries</p>
                    ) : (
                      <div className="max-h-40 space-y-1.5 overflow-y-auto text-xs">
                        {petDeliveries.slice(0, 12).map((d) => {
                          const outcome = d.clickedAt
                            ? 'clicked'
                            : d.dismissedAt
                              ? 'dismissed'
                              : d.ignoredAt
                                ? 'ignored'
                                : d.status || 'shown';
                          return (
                            <div
                              key={d.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 dark:bg-slate-800/50"
                            >
                              <span className="truncate font-mono">
                                {d.actionId || d.sourceId || d.sourceKind || d.id.slice(0, 10)} · {d.route || '/'}
                              </span>
                              <div className="flex items-center gap-2">
                                <Badge
                                  tone={
                                    outcome === 'clicked'
                                      ? 'green'
                                      : outcome === 'dismissed'
                                        ? 'amber'
                                        : 'gray'
                                  }
                                >
                                  {outcome}
                                </Badge>
                                <span className="text-xs text-slate-500">
                                  {fmtDate(d.shownAt || d.createdAt)}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <div>
                    <p className="mb-1.5 text-xs font-semibold text-slate-500">
                      Attributed Conversions ({petAttributions.length})
                    </p>
                    {!petAttributions.length ? (
                      <p className="text-xs text-slate-500">No attributed conversions</p>
                    ) : (
                      <div className="max-h-40 space-y-1.5 overflow-y-auto text-xs">
                        {petAttributions.slice(0, 12).map((a) => (
                          <div
                            key={a.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 dark:bg-slate-800/50"
                          >
                            <span className="truncate font-mono">
                              {a.sourceId || a.sourceKind || 'campaign'} · {a.conversionType || a.conversionKind || 'ORDER'}
                            </span>
                            <div className="flex items-center gap-2 tabular-nums">
                              <span className="font-semibold text-emerald-700 dark:text-[#8ee5c0]">
                                {formatRupees(a.revenuePaise ?? a.cashPaise ?? a.amountPaise ?? 0)}
                              </span>
                              {typeof a.coinSpend === 'number' && a.coinSpend > 0 && (
                                <span className="font-mono text-xs text-slate-500">
                                  {a.coinSpend} coins
                                </span>
                              )}
                              <span className="text-xs text-slate-500">
                                {fmtDate(a.attributedAt || a.createdAt)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="mb-2 text-xs font-semibold text-slate-500">
                  Wallet Transactions ({data.financialStats.recentWalletTxns.length})
                </p>
                <div className="max-h-36 space-y-1 overflow-y-auto font-mono text-xs">
                  {data.financialStats.recentWalletTxns.slice(0, 10).map((t) => (
                    <p key={t.id}>
                      {t.type} · P:{t.purchasedDelta} E:{t.earnedDelta} · {t.memo}
                    </p>
                  ))}
                  {!data.financialStats.recentWalletTxns.length && <p className="text-slate-500">None</p>}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <p className="mb-2 text-xs font-semibold text-slate-500">
                  Redemptions ({data.financialStats.redemptions.length}) &amp; Fraud Alerts ({data.fraudAlerts.length})
                </p>
                <div className="max-h-36 space-y-1 overflow-y-auto text-xs">
                  {data.fraudAlerts.map((fa) => (
                    <p key={fa.id} className="text-rose-700 dark:text-[#ffb4bd]">
                      [FRAUD {fa.severity}] {fa.type} ({fa.status})
                    </p>
                  ))}
                  {data.financialStats.redemptions.map((r) => (
                    <p key={r.id}>
                      Redemption {r.coinsSpent} coins · {r.status}
                    </p>
                  ))}
                  {!data.fraudAlerts.length && !data.financialStats.redemptions.length && (
                    <p className="text-slate-500">No redemptions or fraud alerts</p>
                  )}
                </div>
              </div>
            </div>

            {data.sessions.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-semibold text-slate-500">Recent Sessions</p>
                <div className="flex flex-wrap gap-2">
                  {data.sessions.slice(0, 6).map((s) => (
                    <Button key={s.id} size="sm" variant="secondary" onClick={() => onOpenReplay(s.sessionId)}>
                      Replay {s.sessionId.slice(0, 12)} ({s.ip})
                    </Button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>
                Close
              </Button>
              <Button onClick={() => onOpenJourney(data.user.id)}>Open Full Journey</Button>
            </div>
          </div>
        )
      )}
    </Modal>
  );
}
