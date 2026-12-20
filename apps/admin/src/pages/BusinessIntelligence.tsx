import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Users,
  DollarSign,
  Target,
  BarChart2,
  PieChart,
  Download,
} from 'lucide-react';
import { formatRupees } from '@testwise/shared';
import { api } from '../lib/api';
import {
  cx,
  Badge,
  Button,
  Card,
  Empty,
  ErrorBox,
  PageHeader,
  QueryNotice,
  Select,
  Table,
  TabBar,
} from '../components/ui';
import { MetricWidget, MetricGrid } from '../components/MetricWidget';

interface BusinessPayload {
  recognizedRevenuePaise?: number;
  cashCollectedPaise?: number;
  outstandingCoinLiabilityPaise?: number;
  promotionalExpensePaise?: number;
  sponsorshipRevenuePaise?: number;
  gatewayFeesPaise?: number;
  contributionMarginPaise?: number;
  totalRevenuePaise: number;
  topupRevenuePaise: number;
  contestRevenuePaise: number;
  duelRevenuePaise: number;
  seriesRevenuePaise: number;
  withdrawalRevenuePaise: number;
  revenueByDay: { date: string; paise: number }[];
  revenueBySource: { source: string; paise: number; percentage: number }[];
  dau: number;
  mau: number;
  wau: number;
  newUsers: number;
  churnedUsers: number;
  retentionD1: number;
  retentionD7: number;
  retentionD30: number;
  avgSessionMs: number;
  byCohort: { cohort: string; size: number; retention: number[] }[];
}

interface FeatureAdoption {
  feature: string;
  users: number;
  percentage: number;
  trend: 'up' | 'down' | 'stable';
}

interface ConversionFunnel {
  name: string;
  steps: { label: string; count: number; conversionRate: number }[];
  overallConversion: number;
}

interface LTVDistribution {
  range: string;
  users: number;
  avgLTV: number;
  totalRevenue: number;
}

interface ExperimentResult {
  id?: string;
  name?: string;
  experiment?: string;
  status?: string;
  variant?: string;
  metric?: string;
  lift?: number;
  pValue?: number;
  significant?: boolean;
  usersExposed?: number;
  clicks?: number;
  paidOrdersCount?: number;
  netContributionPaise?: number;
}

function getWindowMs(window: string): number {
  const map: Record<string, number> = {
    '1d': 86400000,
    '7d': 604800000,
    '30d': 2592000000,
    '90d': 7776000000,
  };
  return map[window] || 2592000000;
}

function formatPaiseCompact(paise: number) {
  const rupees = (paise || 0) / 100;
  if (Math.abs(rupees) >= 1e7) return `₹${(rupees / 1e7).toFixed(1)}Cr`;
  if (Math.abs(rupees) >= 1e5) return `₹${(rupees / 1e5).toFixed(1)}L`;
  if (Math.abs(rupees) >= 1e3) return `₹${(rupees / 1e3).toFixed(1)}K`;
  return `₹${rupees.toLocaleString('en-IN')}`;
}

function triggerDownload(content: string, filename: string, mime: string) {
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

export function BusinessIntelligence() {
  const [activeTab, setActiveTab] = useState<
    'revenue' | 'users' | 'features' | 'funnels' | 'ltv' | 'experiments'
  >('revenue');
  const [timeWindow, setTimeWindow] = useState('30d');

  const tabs = [
    { id: 'revenue', label: 'Revenue', icon: DollarSign },
    { id: 'users', label: 'Users', icon: Users },
    { id: 'features', label: 'Features', icon: BarChart2 },
    { id: 'funnels', label: 'Funnels', icon: Target },
    { id: 'ltv', label: 'LTV Analysis', icon: PieChart },
    { id: 'experiments', label: 'Experiments', icon: TrendingUp },
  ];

  const timeWindowOptions = [
    { value: '1d', label: '1 Day' },
    { value: '7d', label: '7 Days' },
    { value: '30d', label: '30 Days' },
    { value: '90d', label: '90 Days' },
  ];

  const { data: biz, error: bizError, refetch: refetchBiz } = useQuery({
    queryKey: ['business-bi', timeWindow],
    queryFn: () =>
      api<BusinessPayload>(
        `/v1/admin/enterprise/monitoring/business?windowMs=${getWindowMs(timeWindow)}`,
      ),
    refetchInterval: 300000,
  });

  const { data: features, error: featuresError, refetch: refetchFeatures } = useQuery({
    queryKey: ['feature-adoption', timeWindow],
    queryFn: () =>
      api<FeatureAdoption[]>(
        `/v1/admin/enterprise/analytics/features?windowMs=${getWindowMs(timeWindow)}`,
      ),
    refetchInterval: 300000,
  });

  const { data: funnels, error: funnelsError, refetch: refetchFunnels } = useQuery({
    queryKey: ['conversion-funnels'],
    queryFn: () => api<ConversionFunnel[]>('/v1/admin/enterprise/analytics/funnels'),
  });

  const { data: ltv, error: ltvError, refetch: refetchLtv } = useQuery({
    queryKey: ['ltv-distribution'],
    queryFn: () => api<LTVDistribution[]>('/v1/admin/enterprise/analytics/ltv'),
  });

  const { data: petAnalytics, error: petExpError, refetch: refetchPetAnalytics } = useQuery({
    queryKey: ['bi-pet-experiments'],
    queryFn: () => api<{ experiments?: ExperimentResult[] }>('/v1/admin/pet/analytics'),
    enabled: activeTab === 'experiments',
  });

  const { data: enterpriseExperiments } = useQuery({
    queryKey: ['bi-enterprise-experiments'],
    queryFn: () => api<ExperimentResult[]>('/v1/admin/enterprise/incidents/experiments').catch(() => []),
    enabled: activeTab === 'experiments',
  });

  const experiments: ExperimentResult[] = [
    ...(Array.isArray(enterpriseExperiments) ? enterpriseExperiments : []),
    ...(petAnalytics?.experiments ?? []),
  ];

  function exportSummary(format: 'csv' | 'json') {
    const payload = {
      generatedAt: new Date().toISOString(),
      window: timeWindow,
      business: biz ?? null,
      features: features ?? [],
      funnels: funnels ?? [],
      ltv: ltv ?? [],
      experiments,
    };
    if (format === 'json') {
      triggerDownload(JSON.stringify(payload, null, 2), `business-intelligence-${timeWindow}.json`, 'application/json');
      return;
    }
    const rows: string[] = ['section,label,metric,value'];
    if (biz) {
      rows.push(`revenue,Total Revenue,paise,${biz.totalRevenuePaise}`);
      rows.push(`revenue,Topup Revenue,paise,${biz.topupRevenuePaise}`);
      rows.push(`revenue,Series Revenue,paise,${biz.seriesRevenuePaise}`);
      rows.push(`revenue,Contest Revenue,paise,${biz.contestRevenuePaise}`);
      rows.push(`users,DAU,count,${biz.dau}`);
      rows.push(`users,WAU,count,${biz.wau}`);
      rows.push(`users,MAU,count,${biz.mau}`);
      for (const d of biz.revenueByDay ?? []) {
        rows.push(`revenue_by_day,${d.date},paise,${d.paise}`);
      }
    }
    for (const f of features ?? []) {
      rows.push(`feature,${f.feature},adoption_pct,${f.percentage}`);
    }
    triggerDownload(rows.join('\n'), `business-intelligence-${timeWindow}.csv`, 'text/csv');
  }

  return (
    <>
      <TabBar
        tabs={tabs}
        value={activeTab}
        onChange={(id) => setActiveTab(id as typeof activeTab)}
        label="BusinessIntelligence sections"
      />

      {activeTab === 'revenue' && (
        <>
          {!biz ? (
            <QueryNotice
              error={bizError}
              onRetry={() => void refetchBiz()}
              loadingLabel="Loading revenue analytics…"
            />
          ) : (
            <>
              <PageHeader
                title="Revenue Analytics"
                subtitle="Track revenue streams, daily cash inflow, and monetization mix"
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    <Select aria-label="Time window" value={timeWindow} onChange={(e) => setTimeWindow(e.target.value)} className="w-36">
                      {timeWindowOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                    <Button variant="secondary" size="sm" onClick={() => exportSummary('csv')}>
                      <Download className="h-4 w-4" /> Export CSV
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => exportSummary('json')}>
                      <Download className="h-4 w-4" /> Export JSON
                    </Button>
                  </div>
                }
              />

              <MetricGrid columns={4}>
                <MetricWidget title="Recognized Revenue (Ledger)" value={formatPaiseCompact(biz.recognizedRevenuePaise ?? biz.totalRevenuePaise)} status="ok" />
                <MetricWidget title="Cash Collected (Orders)" value={formatPaiseCompact(biz.cashCollectedPaise ?? (biz.topupRevenuePaise + biz.seriesRevenuePaise + biz.contestRevenuePaise))} status="ok" />
                <MetricWidget title="Coin Liability (Outstanding)" value={formatPaiseCompact(biz.outstandingCoinLiabilityPaise ?? 0)} status="warning" />
                <MetricWidget title="Contribution Margin" value={formatPaiseCompact(biz.contributionMarginPaise ?? biz.totalRevenuePaise)} status="ok" />
                <MetricWidget title="Series Cash Orders" value={formatPaiseCompact(biz.seriesRevenuePaise)} status="ok" />
                <MetricWidget title="Topup Cash Inflow (Liability)" value={formatPaiseCompact(biz.topupRevenuePaise)} status="ok" />
                <MetricWidget title="Contest Entry Inflow" value={formatPaiseCompact(biz.contestRevenuePaise)} status="ok" />
                <MetricWidget title="Promo Expense (Ledger)" value={formatPaiseCompact(biz.promotionalExpensePaise ?? 0)} status="ok" />
              </MetricGrid>

              <div className="mt-6 grid gap-4 lg:grid-cols-2">
                <Card title="Revenue by Source">
                  {!biz.revenueBySource?.length ? (
                    <Empty>No paid orders recorded in this period.</Empty>
                  ) : (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        {biz.revenueBySource.map((src) => (
                          <div key={src.source} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold capitalize">{src.source.replace(/_/g, ' ').toLowerCase()}</span>
                              <span className="font-mono">
                                {formatRupees(src.paise)} ({src.percentage.toFixed(1)}%)
                              </span>
                            </div>
                            <div className="h-2.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                              <div
                                className="h-full rounded-full bg-emerald-500"
                                style={{ width: `${Math.max(2, Math.min(100, src.percentage))}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                      <Table head={['Source', 'Revenue', 'Share']}>
                        {biz.revenueBySource.map((src) => (
                          <tr key={src.source}>
                            <td className="px-4 py-2.5 capitalize">{src.source.replace(/_/g, ' ').toLowerCase()}</td>
                            <td className="px-4 py-2.5 font-mono">{formatRupees(src.paise)}</td>
                            <td className="px-4 py-2.5 font-mono">{src.percentage.toFixed(1)}%</td>
                          </tr>
                        ))}
                      </Table>
                    </div>
                  )}
                </Card>

                <Card title="Daily Revenue Trend">
                  {!biz.revenueByDay?.length ? (
                    <Empty>No daily revenue rows recorded in this period.</Empty>
                  ) : (
                    <DailyRevenueSvgChart data={biz.revenueByDay} />
                  )}
                </Card>
              </div>
            </>
          )}
        </>
      )}

      {activeTab === 'users' && (
        <>
          {!biz ? (
            <QueryNotice
              error={bizError}
              onRetry={() => void refetchBiz()}
              loadingLabel="Loading user metrics…"
            />
          ) : (
            <>
              <PageHeader
                title="User Metrics"
                subtitle="Acquisition, active user ratios, retention benchmarks, and cohort matrix"
                actions={
                  <Select aria-label="Time window" value={timeWindow} onChange={(e) => setTimeWindow(e.target.value)} className="w-36">
                    {timeWindowOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                }
              />

              <MetricGrid columns={5}>
                <MetricWidget title="DAU" value={biz.dau.toLocaleString()} status="ok" />
                <MetricWidget title="WAU" value={biz.wau.toLocaleString()} status="ok" />
                <MetricWidget title="MAU" value={biz.mau.toLocaleString()} status="ok" />
                <MetricWidget title="New Users" value={biz.newUsers.toLocaleString()} status="ok" />
                <MetricWidget
                  title="Inactive (30d+)"
                  value={biz.churnedUsers.toLocaleString()}
                  status={biz.churnedUsers > biz.mau ? 'warning' : 'ok'}
                />
              </MetricGrid>

              <div className="mt-4">
                <MetricGrid columns={3}>
                  <MetricWidget title="D1 Retention" value={`${biz.retentionD1.toFixed(1)}%`} status="ok" />
                  <MetricWidget title="D7 Retention" value={`${biz.retentionD7.toFixed(1)}%`} status="ok" />
                  <MetricWidget title="D30 Retention" value={`${biz.retentionD30.toFixed(1)}%`} status="ok" />
                </MetricGrid>
              </div>

              <div className="mt-6 grid gap-4 lg:grid-cols-2">
                <Card title="Cohort Retention">
                  {!biz.byCohort?.length ? (
                    <Empty>No cohort data yet.</Empty>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm tabular-nums">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300">
                          <tr>
                            <th className="px-3 py-2 text-left font-semibold">Cohort</th>
                            <th className="px-3 py-2 text-left font-semibold">Size</th>
                            {Array.from(
                              { length: Math.max(...biz.byCohort.map((c) => c.retention.length), 1) },
                              (_, i) => (
                                <th key={i} className="px-3 py-2 text-center font-semibold">
                                  W{i}
                                </th>
                              ),
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                          {biz.byCohort.map((cohort, i) => (
                            <tr key={i}>
                              <td className="px-3 py-2 font-mono text-xs font-semibold">{cohort.cohort}</td>
                              <td className="px-3 py-2 font-mono text-xs text-slate-500">{cohort.size}</td>
                              {cohort.retention.map((ret, j) => (
                                <td key={j} className="px-2 py-2 text-center">
                                  <span
                                    className={cx(
                                      'inline-block min-w-[44px] rounded px-1.5 py-0.5 font-mono text-xs font-semibold',
                                      ret >= 50
                                        ? 'bg-emerald-100 text-emerald-800 dark:bg-[#143b35] dark:text-[#8ee5c0]'
                                        : ret >= 25
                                          ? 'bg-amber-100 text-amber-800 dark:bg-[#3b301e] dark:text-[#fbd38d]'
                                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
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

                <Card title="Session Duration & Active Funnel Comparison">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50">
                      <span className="text-sm font-medium">Avg Session Duration</span>
                      <span className="font-mono text-xl font-bold tabular-nums">
                        {((biz.avgSessionMs || 0) / 60000).toFixed(1)} min
                      </span>
                    </div>
                    <ActiveUsersComparisonSvg dau={biz.dau} wau={biz.wau} mau={biz.mau} />
                  </div>
                </Card>
              </div>
            </>
          )}
        </>
      )}

      {activeTab === 'features' && (
        <>
          {!features ? (
            <QueryNotice
              error={featuresError}
              onRetry={() => void refetchFeatures()}
              loadingLabel="Loading feature adoption…"
            />
          ) : (
            <>
              <PageHeader
                title="Feature Adoption"
                subtitle="Percentage of users engaging with each core learning and monetization feature"
                actions={
                  <Select aria-label="Time window" value={timeWindow} onChange={(e) => setTimeWindow(e.target.value)} className="w-36">
                    {timeWindowOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                }
              />

              <Card>
                {!features.length ? (
                  <Empty>No feature adoption metrics available yet.</Empty>
                ) : (
                  <Table head={['Feature', 'Active Users', 'Adoption %', 'Trend', 'Adoption Bar']}>
                    {features.map((feat) => (
                      <tr key={feat.feature}>
                        <td className="px-4 py-3 font-semibold">{feat.feature}</td>
                        <td className="px-4 py-3 font-mono">{feat.users.toLocaleString()}</td>
                        <td className="px-4 py-3 font-mono">{feat.percentage.toFixed(1)}%</td>
                        <td className="px-4 py-3">
                          <Badge tone={feat.trend === 'up' ? 'green' : feat.trend === 'down' ? 'red' : 'gray'}>
                            {feat.trend === 'up' && <TrendingUp className="mr-1 inline h-3 w-3" />}
                            {feat.trend === 'down' && <TrendingDown className="mr-1 inline h-3 w-3" />}
                            {feat.trend}
                          </Badge>
                        </td>
                        <td className="w-48 px-4 py-3">
                          <div className="h-2.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                            <div
                              className="h-full rounded-full bg-indigo-500"
                              style={{ width: `${Math.max(2, Math.min(100, feat.percentage))}%` }}
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </Table>
                )}
              </Card>
            </>
          )}
        </>
      )}

      {activeTab === 'funnels' && (
        <>
          {!funnels ? (
            <QueryNotice
              error={funnelsError}
              onRetry={() => void refetchFunnels()}
              loadingLabel="Loading conversion funnels…"
            />
          ) : (
            <>
              <PageHeader title="Conversion Funnels" subtitle="30-day monetization and tournament conversion paths" />

              <div className="space-y-6">
                {funnels.map((funnel, i) => (
                  <Card key={i} title={`${funnel.name} · Overall ${funnel.overallConversion.toFixed(1)}%`}>
                    <div className="space-y-3">
                      {funnel.steps.map((step, j) => (
                        <div
                          key={j}
                          className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-100 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60"
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-800 dark:bg-[#19355e] dark:text-[#9ec5ff]">
                            {j + 1}
                          </span>
                          <div className="min-w-[160px] flex-1">
                            <p className="font-semibold">{step.label}</p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {step.count.toLocaleString()} users · {step.conversionRate.toFixed(1)}% conversion
                            </p>
                          </div>
                          <div className="h-3.5 w-48 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                            <div
                              className="h-full rounded-full bg-brand-500"
                              style={{ width: `${Math.max(2, Math.min(100, step.conversionRate))}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </Card>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {activeTab === 'ltv' && (
        <>
          {!ltv ? (
            <QueryNotice
              error={ltvError}
              onRetry={() => void refetchLtv()}
              loadingLabel="Calculating LTV distribution…"
            />
          ) : (
            <>
              <PageHeader title="LTV Distribution" subtitle="Paid customer lifetime value distribution across spend brackets" />

              <div className="space-y-6">
                <Card title="Customer & Revenue Share by Spend Bracket">
                  <LtvSvgChart items={ltv} />
                </Card>

                <Card>
                  <Table head={['LTV Range', 'Users', 'Avg LTV', 'Total Revenue', 'Customer Share']}>
                    {(() => {
                      const totalUsers = Math.max(1, ltv.reduce((s, x) => s + x.users, 0));
                      return ltv.map((item) => (
                        <tr key={item.range}>
                          <td className="px-4 py-3 font-mono font-semibold">{item.range}</td>
                          <td className="px-4 py-3 font-mono">{item.users.toLocaleString()}</td>
                          <td className="px-4 py-3 font-mono">{formatRupees(item.avgLTV)}</td>
                          <td className="px-4 py-3 font-mono">{formatRupees(item.totalRevenue)}</td>
                          <td className="px-4 py-3 font-mono">
                            {((item.users / totalUsers) * 100).toFixed(1)}%
                          </td>
                        </tr>
                      ));
                    })()}
                  </Table>
                </Card>
              </div>
            </>
          )}
        </>
      )}

      {activeTab === 'experiments' && (
        <>
          <PageHeader
            title="A/B Experiments"
            subtitle="Track platform and Pet Studio experiment cohorts, attribution orders, and statistical lift"
            actions={
              <Button variant="secondary" size="sm" onClick={() => void refetchPetAnalytics()}>
                Refresh
              </Button>
            }
          />

          <Card>
            {petExpError && !experiments.length ? (
              <ErrorBox error={petExpError} />
            ) : !experiments.length ? (
              <Empty>No active experiment results recorded yet. Configure experiments in Pet Studio.</Empty>
            ) : (
              <Table head={['Experiment', 'Variant / Exposed', 'Metric / Clicks', 'Lift / Orders', 'P-Value / Net Margin', 'Status']}>
                {experiments.map((exp, i) => {
                  const name = exp.name ?? exp.experiment ?? `exp-${i + 1}`;
                  const hasLift = typeof exp.lift === 'number';
                  return (
                    <tr key={`${name}-${i}`}>
                      <td className="px-4 py-3 font-mono text-xs font-semibold">{name}</td>
                      <td className="px-4 py-3 text-sm">
                        {exp.variant ?? `${exp.usersExposed ?? 0} users exposed`}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {exp.metric ?? `${exp.clicks ?? 0} clicks`}
                      </td>
                      <td
                        className={cx(
                          'px-4 py-3 font-mono text-sm font-semibold',
                          hasLift
                            ? exp.lift! >= 0
                              ? 'text-emerald-700 dark:text-[#8ee5c0]'
                              : 'text-rose-700 dark:text-[#ffb4bd]'
                            : '',
                        )}
                      >
                        {hasLift
                          ? `${exp.lift! >= 0 ? '+' : ''}${exp.lift!.toFixed(1)}%`
                          : `${exp.paidOrdersCount ?? 0} paid orders`}
                      </td>
                      <td className="px-4 py-3 font-mono text-sm">
                        {typeof exp.pValue === 'number'
                          ? exp.pValue.toFixed(4)
                          : formatRupees(exp.netContributionPaise ?? 0)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          tone={
                            exp.status === 'running' || exp.significant
                              ? 'green'
                              : exp.status === 'completed'
                                ? 'blue'
                                : 'gray'
                          }
                        >
                          {exp.status ?? 'active'}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </Table>
            )}
          </Card>
        </>
      )}
    </>
  );
}

function DailyRevenueSvgChart({ data }: { data: { date: string; paise: number }[] }) {
  const maxPaise = Math.max(100, ...data.map((d) => d.paise));
  const width = 640;
  const height = 220;
  const padX = 28;
  const padY = 20;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const points = data.map((d, i) => {
    const x = padX + (data.length === 1 ? plotW / 2 : (i / (data.length - 1)) * plotW);
    const y = padY + plotH - (d.paise / maxPaise) * plotH;
    return { x, y, ...d };
  });

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${padY + plotH} L ${points[0].x.toFixed(1)} ${padY + plotH} Z`;

  return (
    <div className="space-y-3">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-56 w-full" role="img" aria-label="Daily revenue trend chart">
        <defs>
          <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10b981" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#10b981" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((f) => (
          <line
            key={f}
            x1={padX}
            y1={padY + plotH * f}
            x2={width - padX}
            y2={padY + plotH * f}
            className="stroke-slate-200 dark:stroke-slate-700"
            strokeDasharray="3 3"
          />
        ))}
        <path d={areaPath} fill="url(#revGrad)" />
        <path d={linePath} fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        {points.map((p) => (
          <circle key={p.date} cx={p.x} cy={p.y} r={3.5} fill="#10b981">
            <title>
              {p.date}: {formatRupees(p.paise)}
            </title>
          </circle>
        ))}
      </svg>
      <div className="flex justify-between font-mono text-xs text-slate-500 dark:text-slate-400">
        <span>{data[0]?.date}</span>
        <span>Peak: {formatRupees(Math.max(...data.map((d) => d.paise)))}</span>
        <span>{data[data.length - 1]?.date}</span>
      </div>
    </div>
  );
}

function ActiveUsersComparisonSvg({ dau, wau, mau }: { dau: number; wau: number; mau: number }) {
  const rows = [
    { label: 'DAU (24h)', value: dau, color: '#f59e0b' },
    { label: 'WAU (7d)', value: wau, color: '#4f46e5' },
    { label: 'MAU (30d)', value: mau, color: '#10b981' },
  ];
  const max = Math.max(1, dau, wau, mau);
  const ratio = mau > 0 ? ((dau / mau) * 100).toFixed(1) : '0.0';

  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500 dark:text-slate-400">
        DAU / MAU stickiness ratio: <span className="font-mono font-bold">{ratio}%</span>
      </p>
      {rows.map((r) => (
        <div key={r.label} className="space-y-1">
          <div className="flex justify-between text-xs">
            <span className="font-semibold">{r.label}</span>
            <span className="font-mono font-bold">{r.value.toLocaleString()}</span>
          </div>
          <div className="h-3 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
            <div
              className="h-full rounded-full"
              style={{
                width: `${Math.max(3, Math.round((r.value / max) * 100))}%`,
                backgroundColor: r.color,
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function LtvSvgChart({ items }: { items: LTVDistribution[] }) {
  const maxUsers = Math.max(1, ...items.map((i) => i.users));
  return (
    <div className="space-y-3">
      {items.map((item) => {
        const pct = Math.max(3, Math.round((item.users / maxUsers) * 100));
        return (
          <div key={item.range} className="space-y-1">
            <div className="flex flex-wrap justify-between gap-2 text-xs">
              <span className="font-mono font-semibold">{item.range}</span>
              <span className="font-mono text-slate-600 dark:text-slate-300">
                {item.users.toLocaleString()} customers · {formatRupees(item.totalRevenue)} total
              </span>
            </div>
            <div className="h-3 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <div className="h-full rounded-full bg-indigo-500" style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
