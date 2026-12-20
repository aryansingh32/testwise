import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { computeLevelProgress, formatRupees, resolveCompetitiveTier } from '@testwise/shared';
import { CareerLevelBadge, CompetitiveTierBadge, safeHexColor, useProgressionConfig } from '../components/ProgressionBadges';
import { Badge, Button, Empty, ErrorBox, Field, fmtDate, Modal, PageHeader, Pager, QueryNotice, SearchBar, statusTone, Table, Textarea } from '../components/ui';
import {
  api,
  can,
  formatDurationHms,
  type PageDwellStat,
  type PetAttributionRecord,
  type PetDeliveryRecord,
  type PetPsychologyProfile,
  type PetUserSummary,
  type TopClickedElement,
} from '../lib/api';

interface UserRow {
  id: string; email: string | null; displayName: string; audience: string | null; classLevel: number | null;
  language: string; status: string; authProvider: string; onboardedAt: string | null; createdAt: string; streakDays: number;
  xp?: number | null; duelRating?: number | null; highestDuelRating?: number | null;
  duelWins?: number | null; duelLosses?: number | null; duelDraws?: number | null; duelStreak?: number | null;
  deletedAt?: string | null;
}

interface TelemetryOverview {
  ipsSeen: string[];
  visitorIds: string[];
  deviceFingerprints: string[];
  sessions: { id: string; sessionId: string; ip: string; visitorId: string; deviceFingerprint: string | null; lastRoute: string; pageViews: number; clickCount: number; lastSeenAt: string }[];
  telemetryStats: { totalClicks: number; totalPageViews: number; totalActiveMs?: number };
  pageDwellStats?: PageDwellStat[];
  topClickedElements?: TopClickedElement[];
  petDeliveries?: PetDeliveryRecord[];
  petAttributions?: PetAttributionRecord[];
  psychologyProfile?: PetPsychologyProfile | null;
  financialStats: {
    paidOrdersCount: number;
    totalSpentPaise: number;
    recentWalletTxns: { id: string; type: string; purchasedDelta: number; earnedDelta: number; heldDelta: number; memo: string; createdAt: string }[];
    redemptions: { id: string; status: string; coinsSpent: number; rewardTitleEn?: string; createdAt: string }[];
  };
  fraudAlerts: { id: string; type: string; severity: string; status: string; description: string; createdAt: string }[];
  user?: { wallet?: { purchased: number; earned: number; held: number; frozen?: boolean } | null };
}

interface JourneyEvent {
  id: string;
  eventType: string;
  route: string;
  element?: string;
  timestamp: number;
  ip: string;
  riskScore: number;
}

export function UsersPage() {
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const { progression, tiers, xpPerLevel, tierOpts } = useProgressionConfig();
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['users', q, page],
    queryFn: () => api<{ items: UserRow[]; total: number; page: number; pageSize: number }>(`/v1/admin/users?${new URLSearchParams({ q, page: String(page) })}`),
  });
  return (
    <>
      <PageHeader title="Students" subtitle="Search accounts, view history and suspend or reinstate with a recorded reason." />
      <SearchBar
        value={q}
        placeholder="Search name, email or ID"
        ariaLabel="Search students by name, email or ID"
        className="mb-4 max-w-lg"
        onSubmit={(next) => {
          setQ(next);
          setPage(1);
        }}
      />
      {error || isLoading ? (
        <QueryNotice error={error} onRetry={() => void refetch()} loadingLabel="Loading students…" />
      ) : !data?.items.length ? (
        <Empty>No students found.</Empty>
      ) : (
        <>
          <Table head={['Student', 'Profile', 'Level & Competitive Rank', 'Language', 'Sign-in', 'Status', 'Joined']}>
            {data.items.map((u) => {
              const hasXp = typeof u.xp === 'number';
              const hasRating = typeof u.duelRating === 'number';
              const levelProg = hasXp ? computeLevelProgress(u.xp!, xpPerLevel, progression.levelTitles) : null;
              const tierProg = hasRating ? resolveCompetitiveTier(u.duelRating!, tiers, tierOpts) : null;
              return (
                <tr key={u.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <button type="button" onClick={() => setOpenId(u.id)} className="text-left hover:underline focus-visible:outline-brand-700">
                      <p className="font-semibold">{u.displayName}</p>
                      <p className="text-xs text-gray-500">{u.email ?? '—'}</p>
                    </button>
                  </td>
                  <td className="px-4 py-3 text-xs">{u.audience === 'SCHOOL' ? `School · Class ${u.classLevel}` : u.audience === 'EXAM' ? 'Exam aspirant' : <span className="text-gray-500">Not onboarded</span>}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
                      {levelProg && <CareerLevelBadge progress={levelProg} />}
                      {tierProg && <CompetitiveTierBadge tier={tierProg} />}
                      {hasXp && (
                        <span className="font-mono text-slate-600 dark:text-slate-300">
                          {u.xp!.toLocaleString('en-IN')} XP
                        </span>
                      )}
                      <Badge tone={u.streakDays > 0 ? 'amber' : 'gray'}>{u.streakDays}d streak</Badge>
                      {!hasXp && !hasRating && (
                        <button
                          type="button"
                          onClick={() => setOpenId(u.id)}
                          className="text-[11px] font-semibold text-brand-700 hover:underline"
                        >
                          View XP &amp; rank
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs">{u.language}</td>
                  <td className="px-4 py-3 text-xs">{u.authProvider}</td>
                  <td className="px-4 py-3"><Badge tone={statusTone(u.status)}>{u.status}</Badge></td>
                  <td className="px-4 py-3 text-xs text-gray-500">{fmtDate(u.createdAt)}</td>
                </tr>
              );
            })}
          </Table>
          <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}
      {openId && <UserDetail id={openId} onClose={() => setOpenId(null)} />}
    </>
  );
}

function UserDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const canAnalytics = can('analytics.read');
  const { progression, tiers, startingRating, xpPerLevel, tierOpts } = useProgressionConfig();

  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['user', id],
    queryFn: () => api<UserRow & {
      dateOfBirth: string | null; guardianConsent: boolean; xp: number; exams: { exam: { nameEn: string } }[]; registrations: { id: string; status: string; tournament: { titleEn: string } }[];
      audit: { id: string; action: string; createdAt: string; meta: { reason?: string } | null }[];
      attempts: { id: string; status: string; score: number | null; maxScore: number | null; accuracy: number | null; submittedAt: string | null; test: { titleEn: string }; tournament: { titleEn: string } | null; _count: { events: number } }[];
      orders: { id: string; receiptNo: string; descriptionEn: string; amountPaise: number; status: string; createdAt: string }[];
      enrollments: { id: string; source: string; expiresAt: string; revokedAt: string | null; series: { titleEn: string } }[];
      tickets: { id: string; subject: string; category: string; status: string }[];
      totalActiveMs?: number;
      pageDwellStats?: PageDwellStat[];
      topClickedElements?: TopClickedElement[];
      psychologyProfile?: PetPsychologyProfile | null;
      petSummary?: PetUserSummary | null;
    }>(`/v1/admin/users/${id}`),
  });

  const overviewQuery = useQuery({
    queryKey: ['user-telemetry-overview', id],
    queryFn: () => api<TelemetryOverview>(`/v1/admin/enterprise/analytics/user/${encodeURIComponent(id)}/overview`),
    enabled: canAnalytics,
  });

  const journeyQuery = useQuery({
    queryKey: ['user-telemetry-journey', id],
    queryFn: () => api<JourneyEvent[]>(`/v1/admin/enterprise/analytics/user/${encodeURIComponent(id)}/journey?limit=25`),
    enabled: canAnalytics,
  });

  const setStatus = useMutation({
    mutationFn: (status: 'ACTIVE' | 'SUSPENDED') => api(`/v1/admin/users/${id}/status`, { method: 'PATCH', json: { status, reason } }),
    onSuccess: () => {
      setReason('');
      void qc.invalidateQueries({ queryKey: ['user', id] });
      void qc.invalidateQueries({ queryKey: ['users'] });
    },
  });

  const ov = overviewQuery.data;
  const totalActiveMs = data?.totalActiveMs ?? ov?.telemetryStats?.totalActiveMs ?? 0;
  const pageDwellStats = (data?.pageDwellStats?.length ? data.pageDwellStats : ov?.pageDwellStats) ?? [];
  const topClickedElements = (data?.topClickedElements?.length ? data.topClickedElements : ov?.topClickedElements) ?? [];
  const psychologyProfile = data?.psychologyProfile ?? ov?.psychologyProfile ?? null;
  const petSummary = data?.petSummary ?? null;
  const petDeliveries = ov?.petDeliveries ?? petSummary?.recentDeliveries ?? [];
  const petAttributions = ov?.petAttributions ?? petSummary?.recentAttributions ?? [];
  const petDeliveriesCount = petSummary?.deliveriesCount ?? petSummary?.shownCount ?? petDeliveries.length;
  const petClicksCount =
    petSummary?.clicksCount ?? petDeliveries.filter((d) => Boolean(d.clickedAt) || d.status === 'click').length;
  const petConversionsCount = petSummary?.attributionsCount ?? petSummary?.conversionsCount ?? petAttributions.length;
  const petAttributedRevenuePaise =
    petSummary?.attributedRevenuePaise ??
    petSummary?.cashRevenuePaise ??
    petAttributions.reduce((sum, a) => sum + (a.revenuePaise ?? a.cashPaise ?? a.amountPaise ?? 0), 0);

  return (
    <Modal open onClose={onClose} title={data?.displayName ?? 'Student'} wide>
      {error || isLoading ? (
        <QueryNotice error={error} onRetry={() => void refetch()} loadingLabel="Loading student profile…" />
      ) : data && (
        <div className="space-y-5 text-sm">
          <div className="grid gap-3 sm:grid-cols-3">
            <Info k="Email" v={data.email ?? '—'} />
            <Info k="Status" v={data.status} />
            <Info k="Audience" v={data.audience === 'SCHOOL' ? `School · Class ${data.classLevel}` : data.audience ?? '—'} />
            <Info k="Date of birth" v={data.dateOfBirth?.slice(0, 10) ?? '—'} />
            <Info k="Guardian consent" v={data.guardianConsent ? 'Yes' : 'No'} />
            <Info k="Streak" v={`${data.streakDays} days`} />
          </div>
          <div><p className="mb-1 text-xs font-semibold text-gray-500">Target exams</p><p className="break-words">{data.exams.map((e) => e.exam.nameEn).join(', ') || '—'}</p></div>
          {(() => {
            const levelProgress = computeLevelProgress(data.xp ?? 0, xpPerLevel, progression.levelTitles);
            const resolvedRating = data.duelRating ?? startingRating;
            const tierProgress = resolveCompetitiveTier(resolvedRating, tiers, tierOpts);
            return (
              <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2 dark:border-slate-700 dark:bg-slate-800/40">
                <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-[#142039]">
                  <p className="mb-1.5 text-xs font-semibold text-gray-500">Career Level &amp; Title</p>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CareerLevelBadge progress={levelProgress} showHindi />
                    <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums dark:text-slate-200">
                      {levelProgress.xp.toLocaleString('en-IN')} XP
                    </span>
                  </div>
                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, Math.max(4, levelProgress.progressPct))}%`,
                        backgroundColor: safeHexColor(levelProgress.badgeColor),
                      }}
                    />
                  </div>
                  <p className="mt-1.5 text-xs text-slate-600 tabular-nums dark:text-slate-300">
                    {levelProgress.xpIntoLevel}/{levelProgress.xpForNext} XP ({levelProgress.progressPct}%)
                    {levelProgress.nextTitleEn ? ` · Next: ${levelProgress.nextTitleEn}` : ' · Peak title'}
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-[#142039]">
                  <p className="mb-1.5 text-xs font-semibold text-gray-500">Competitive Tier &amp; Division</p>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CompetitiveTierBadge tier={tierProgress} showRating showHindi />
                    <span className="font-mono text-xs text-slate-600 tabular-nums dark:text-slate-300">
                      Peak {data.highestDuelRating ?? resolvedRating}
                    </span>
                  </div>
                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, Math.max(4, tierProgress.progressPct))}%`,
                        backgroundColor: safeHexColor(tierProgress.color),
                      }}
                    />
                  </div>
                  <p className="mt-1.5 text-xs text-slate-600 tabular-nums dark:text-slate-300">
                    W/L/D {data.duelWins ?? 0}/{data.duelLosses ?? 0}/{data.duelDraws ?? 0} · Duel streak {data.duelStreak ?? 0}
                    {tierProgress.nextLabel && tierProgress.pointsToNext !== null
                      ? ` · +${tierProgress.pointsToNext} to ${tierProgress.nextLabel}`
                      : ' · Peak tier'}
                  </p>
                </div>
              </div>
            );
          })()}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Info k="XP" v={data.xp.toLocaleString('en-IN')} />
            <Info k="Tests taken" v={String(data.attempts.filter((a) => a.status !== 'IN_PROGRESS').length)} />
            <Info k="Orders" v={String(data.orders.length)} />
            <Info k="Total Active Time on App" v={formatDurationHms(totalActiveMs)} />
          </div>

          <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                App Engagement, Dwell &amp; Pet Intelligence
              </p>
              <div className="flex flex-wrap gap-2 text-xs tabular-nums">
                <Badge tone="blue">{formatDurationHms(totalActiveMs)} active</Badge>
                <Badge tone="indigo">{pageDwellStats.length} routes</Badge>
                <Badge tone="gray">{topClickedElements.length} top elements</Badge>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-[#142039]">
                <p className="mb-1.5 text-xs font-semibold text-gray-500">Pet Psychology Segment &amp; Confidence</p>
                {psychologyProfile ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="indigo">{psychologyProfile.segment}</Badge>
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {psychologyProfile.persona}
                      </span>
                    </div>
                    <p className="font-mono text-xs text-slate-600 tabular-nums dark:text-slate-300">
                      Confidence: {(psychologyProfile.confidence * 100).toFixed(0)}% · {psychologyProfile.sampleCount} samples
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-gray-500">No psychology profile recorded yet.</p>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-[#142039]">
                <p className="mb-1.5 text-xs font-semibold text-gray-500">Pet Delivery &amp; Attribution Summary</p>
                <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                  <div>
                    <span className="text-gray-500">Deliveries:</span>{' '}
                    <span className="font-mono font-semibold">{petDeliveriesCount}</span>
                  </div>
                  <div>
                    <span className="text-gray-500">Clicks:</span>{' '}
                    <span className="font-mono font-semibold">{petClicksCount}</span>
                  </div>
                  <div>
                    <span className="text-gray-500">Conversions:</span>{' '}
                    <span className="font-mono font-semibold">{petConversionsCount}</span>
                  </div>
                  <div>
                    <span className="text-gray-500">Revenue:</span>{' '}
                    <span className="font-mono font-semibold text-emerald-700 dark:text-[#8ee5c0]">
                      {formatRupees(petAttributedRevenuePaise)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-xs font-semibold text-gray-500">
                Per-Page Time Spent ({pageDwellStats.length})
              </p>
              {!pageDwellStats.length ? (
                <p className="text-xs text-gray-500">No per-page dwell recorded yet.</p>
              ) : (
                <Table head={['Route', 'Visits', 'Active Time', 'Max Scroll', 'Clicks']}>
                  {pageDwellStats.slice(0, 8).map((row) => (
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
                        {(row.clickCount ?? 0).toLocaleString('en-IN')}
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            </div>

            <div>
              <p className="mb-1.5 text-xs font-semibold text-gray-500">
                Top Clicked Elements ({topClickedElements.length})
              </p>
              {!topClickedElements.length ? (
                <p className="text-xs text-gray-500">No clicked elements recorded yet.</p>
              ) : (
                <Table head={['Element', 'Route', 'Tag', 'Clicks']}>
                  {topClickedElements.slice(0, 8).map((el, idx) => (
                    <tr key={`${el.route ?? ''}:${el.elementId}:${idx}`}>
                      <td className="px-3 py-2 text-xs font-semibold">{el.label || el.elementId}</td>
                      <td className="max-w-[160px] truncate px-3 py-2 font-mono text-xs">{el.route || '—'}</td>
                      <td className="px-3 py-2">
                        <Badge tone="gray">{el.elementTag || 'control'}</Badge>
                      </td>
                      <td className="px-3 py-2 font-mono font-semibold tabular-nums">
                        {(el.clicks ?? el.clickCount ?? 0).toLocaleString('en-IN')}
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            </div>
          </div>

          {canAnalytics && ov && (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  Device, Network &amp; Telemetry Intelligence
                </p>
                <div className="flex flex-wrap gap-2 text-xs">
                  <Badge tone="blue">{ov.telemetryStats.totalPageViews} views</Badge>
                  <Badge tone="indigo">{ov.telemetryStats.totalClicks} clicks</Badge>
                  <Badge tone={ov.fraudAlerts.length > 0 ? 'red' : 'green'}>
                    {ov.fraudAlerts.length} fraud alert{ov.fraudAlerts.length === 1 ? '' : 's'}
                  </Badge>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg bg-white p-3 dark:bg-[#142039]">
                  <p className="text-xs font-semibold text-gray-500">IPs Seen ({ov.ipsSeen.length})</p>
                  <div className="mt-1 flex flex-wrap gap-1 font-mono text-[11px]">
                    {ov.ipsSeen.length ? ov.ipsSeen.map((ip) => (
                      <span key={ip} className="rounded bg-slate-100 px-1.5 py-0.5 dark:bg-slate-800">{ip}</span>
                    )) : <span className="text-gray-500">None</span>}
                  </div>
                </div>
                <div className="rounded-lg bg-white p-3 dark:bg-[#142039]">
                  <p className="text-xs font-semibold text-gray-500">Cookie Visitor IDs ({ov.visitorIds.length})</p>
                  <div className="mt-1 space-y-0.5 font-mono text-[11px]">
                    {ov.visitorIds.length ? ov.visitorIds.slice(0, 5).map((vid) => (
                      <p key={vid} className="truncate">{vid}</p>
                    )) : <span className="text-gray-500">None</span>}
                  </div>
                </div>
                <div className="rounded-lg bg-white p-3 dark:bg-[#142039]">
                  <p className="text-xs font-semibold text-gray-500">Device Fingerprints ({ov.deviceFingerprints.length})</p>
                  <div className="mt-1 space-y-0.5 font-mono text-[11px]">
                    {ov.deviceFingerprints.length ? ov.deviceFingerprints.slice(0, 5).map((fp) => (
                      <p key={fp} className="truncate">{fp}</p>
                    )) : <span className="text-gray-500">None</span>}
                  </div>
                </div>
              </div>

              {ov.user?.wallet && (
                <div className="grid gap-3 sm:grid-cols-4">
                  <Info k="Purchased coins" v={String(ov.user.wallet.purchased)} />
                  <Info k="Earned coins" v={String(ov.user.wallet.earned)} />
                  <Info k="Held coins" v={String(ov.user.wallet.held)} />
                  <Info k="Total spent" v={formatRupees(ov.financialStats.totalSpentPaise)} />
                </div>
              )}

              <div>
                <p className="mb-1 text-xs font-semibold text-gray-500">Recent Wallet Transactions ({ov.financialStats.recentWalletTxns.length})</p>
                {ov.financialStats.recentWalletTxns.length ? (
                  <div className="max-h-32 overflow-y-auto space-y-1 text-xs">
                    {ov.financialStats.recentWalletTxns.slice(0, 8).map((t) => (
                      <p key={t.id} className="font-mono">
                        {fmtDate(t.createdAt)} · {t.type} · P:{t.purchasedDelta >= 0 ? `+${t.purchasedDelta}` : t.purchasedDelta} / E:{t.earnedDelta >= 0 ? `+${t.earnedDelta}` : t.earnedDelta} · {t.memo}
                      </p>
                    ))}
                  </div>
                ) : <p className="text-xs text-gray-500">No wallet transactions</p>}
              </div>

              <div>
                <p className="mb-1 text-xs font-semibold text-gray-500">Redemptions ({ov.financialStats.redemptions.length})</p>
                {ov.financialStats.redemptions.length ? (
                  <div className="space-y-1 text-xs">
                    {ov.financialStats.redemptions.slice(0, 5).map((r) => (
                      <p key={r.id}>
                        {fmtDate(r.createdAt)} · {r.rewardTitleEn ?? r.id.slice(0, 10)} · {r.coinsSpent} coins · <Badge tone={r.status === 'FULFILLED' ? 'green' : r.status === 'REJECTED' || r.status === 'FAILED' ? 'red' : 'amber'}>{r.status}</Badge>
                      </p>
                    ))}
                  </div>
                ) : <p className="text-xs text-gray-500">No redemptions</p>}
              </div>

              {ov.fraudAlerts.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-semibold text-rose-700 dark:text-[#ffb4bd]">Fraud Alerts</p>
                  <div className="space-y-1 text-xs">
                    {ov.fraudAlerts.map((fa) => (
                      <p key={fa.id} className="flex flex-wrap items-center gap-2">
                        <Badge tone={fa.severity === 'critical' || fa.severity === 'high' ? 'red' : 'amber'}>{fa.severity}</Badge>
                        <span className="font-semibold">{fa.type}</span>
                        <span>({fa.status})</span>
                        <span className="text-gray-600">{fa.description}</span>
                      </p>
                    ))}
                  </div>
                </div>
              )}

              {journeyQuery.data && journeyQuery.data.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-semibold text-gray-500">Recent Clicks &amp; Routes</p>
                  <div className="max-h-36 overflow-y-auto space-y-1 font-mono text-[11px]">
                    {journeyQuery.data.slice(0, 12).map((ev) => (
                      <p key={ev.id} className="truncate">
                        {new Date(ev.timestamp).toLocaleTimeString()} · [{ev.eventType}] {ev.route} {ev.element ? `(${ev.element})` : ''} · {ev.ip}
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div>
            <p className="mb-1 text-xs font-semibold text-gray-500">Recent attempts</p>
            {data.attempts.length ? data.attempts.slice(0, 8).map((a) => (
              <p key={a.id} className="break-words text-xs">{a.tournament?.titleEn ?? a.test.titleEn} · {a.status.replace('_', ' ')} · {a.score ?? '—'}/{a.maxScore ?? '—'}{a._count.events ? ` · ${a._count.events} integrity events` : ''}</p>
            )) : <p className="text-gray-500">None</p>}
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold text-gray-500">Orders</p>
            {data.orders.length ? data.orders.map((o) => (
              <p key={o.id} className="break-words text-xs">
                {can('finance.read') ? (
                  <Link className="inline-flex min-h-8 items-center font-mono text-brand-700 hover:underline" to={`/finance/orders/${o.id}`}>{o.receiptNo}</Link>
                ) : (
                  <span className="font-mono">{o.receiptNo}</span>
                )}
                {' · '}
                {o.descriptionEn} · {formatRupees(o.amountPaise)} · {o.status}
              </p>
            )) : <p className="text-gray-500">None</p>}
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold text-gray-500">Test series access</p>
            {data.enrollments.length ? data.enrollments.map((e) => <p key={e.id} className="break-words text-xs">{e.series.titleEn} · {e.source} · {e.revokedAt ? 'revoked' : `until ${fmtDate(e.expiresAt)}`}</p>) : <p className="text-gray-500">None</p>}
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold text-gray-500">Support tickets</p>
            {data.tickets.length ? data.tickets.map((t) => (
              <p key={t.id} className="break-words text-xs">
                {can('support.read') ? (
                  <Link className="inline-flex min-h-8 items-center text-brand-700 hover:underline" to={`/support/tickets/${t.id}`}>{t.subject}</Link>
                ) : t.subject}
                {' · '}
                {t.category} · {t.status}
              </p>
            )) : <p className="text-gray-500">None</p>}
          </div>
          <div><p className="mb-1 text-xs font-semibold text-gray-500">Registrations</p>{data.registrations.length ? data.registrations.map((r) => <p key={r.id} className="break-words text-xs">{r.tournament.titleEn} · {r.status}</p>) : <p className="text-gray-500">None yet</p>}</div>
          <div>
            <p className="mb-1 text-xs font-semibold text-gray-500">Enforcement history</p>
            {data.audit.length ? data.audit.map((a) => <p key={a.id} className="break-words text-xs">{fmtDate(a.createdAt)} · {a.action}{a.meta?.reason ? ` — ${a.meta.reason}` : ''}</p>) : <p className="text-xs text-gray-500">No actions</p>}
          </div>
          {can('users.write') && !data.deletedAt && (
            <div className="rounded-xl bg-gray-50 p-4">
              <Field label={data.status === 'ACTIVE' ? 'Reason for suspension (recorded)' : 'Reason for reinstatement (recorded)'}>
                <Textarea maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <ErrorBox error={setStatus.error} />
              <Button className="mt-3" size="sm" variant={data.status === 'ACTIVE' ? 'danger' : 'primary'} disabled={reason.trim().length < 3 || setStatus.isPending} onClick={() => setStatus.mutate(data.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE')}>
                {data.status === 'ACTIVE' ? 'Suspend account' : 'Reinstate account'}
              </Button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function Info({ k, v }: { k: string; v: string }) {
  return <div className="min-w-0 rounded-xl bg-gray-50 p-3 dark:bg-slate-800/60"><p className="text-xs text-gray-500">{k}</p><p className="break-all font-semibold tabular-nums">{v}</p></div>;
}
