import { useQuery } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, ClipboardList, FileUp, Gift, LifeBuoy, Megaphone, PlusCircle, ScanEye, ScrollText, Trophy, Undo2, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { formatRupees } from '@testwise/shared';
import { Badge, Card, ErrorBox, fmtDate, PageHeader, statusTone } from '../components/ui';
import { api, can, getSession } from '../lib/api';

interface Dashboard {
  needsAttention?: { openProctorFlags: number; pendingRedemptions: number };
  content?: { publishedTests: number; publishedSeries: number; publishEligibleQuestions?: number; approvedByExam: { examId: string | null; name: string; category: string | null; count: number }[] };
  finance: { netRevenuePaise: number; pendingRefunds: number; ordersLast24h: number };
  support: { openTickets: number };
  liveAttempts: number;
  users: { total: number; newLast7Days: number; onboarded: number };
  questions: Record<string, number>;
  tournaments: Record<string, number>;
  confirmedRegistrations: number;
  activeBanners: number;
  upcoming: { id: string; titleEn: string; status: string; startsAt: string; maxParticipants: number; _count: { registrations: number } }[];
}

const nf = (n: number) => n.toLocaleString('en-IN');
const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

function Stat({ label, value, sub, to, icon: Icon, loading }: { label: string; value: number | string; sub?: string; to?: string; icon: LucideIcon; loading: boolean }) {
  const body = (
    <Card className={to ? 'transition-shadow hover:shadow-md' : ''}>
      <div className="flex items-start justify-between">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{label}</p>
        <Icon size={16} className="text-gray-400" />
      </div>
      {loading ? <div className="mt-3 h-8 w-20 animate-pulse rounded-lg bg-gray-100" /> : <p className="mt-2 text-3xl font-extrabold tabular-nums">{value}</p>}
      {sub && <p className="mt-1 text-xs text-gray-500">{sub}</p>}
    </Card>
  );
  return to ? <Link to={to} className="block rounded-2xl">{body}</Link> : body;
}

interface Task { key: string; icon: LucideIcon; text: string; to: string; perm: string }

export function DashboardPage() {
  const { data, error, isLoading, dataUpdatedAt, refetch, isFetching } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api<Dashboard>('/v1/admin/dashboard'),
    refetchInterval: 30_000,
  });
  const name = getSession()?.admin.name?.split(' ')[0] ?? 'there';
  const q = data?.questions ?? {};
  const t = data?.tournaments ?? {};
  const totalQ = Object.values(q).reduce((a, b) => a + b, 0);

  // Only things that need a human decision, in plain words; each links to where it is handled.
  const tasks: Task[] = data
    ? ([
        { key: 'review', icon: ScrollText, n: q.IN_REVIEW ?? 0, one: 'question is waiting for review', many: 'questions are waiting for review', to: '/questions?status=IN_REVIEW', perm: 'content.read' },
        { key: 'flags', icon: ScanEye, n: data.needsAttention?.openProctorFlags ?? 0, one: 'exam flag needs a decision', many: 'exam flags need a decision', to: '/proctoring', perm: 'proctor.view' },
        { key: 'refunds', icon: Undo2, n: data.finance.pendingRefunds, one: 'refund is waiting for approval', many: 'refunds are waiting for approval', to: '/finance', perm: 'finance.read' },
        { key: 'tickets', icon: LifeBuoy, n: data.support.openTickets, one: 'student is waiting for a support reply', many: 'students are waiting for a support reply', to: '/support', perm: 'support.read' },
        { key: 'redeem', icon: Gift, n: data.needsAttention?.pendingRedemptions ?? 0, one: 'reward request to process', many: 'reward requests to process', to: '/wallet', perm: 'wallet.read' },
      ] as const)
        .filter((x) => x.n > 0 && can(x.perm))
        .map((x) => ({ key: x.key, icon: x.icon, text: `${nf(x.n)} ${x.n === 1 ? x.one : x.many}`, to: x.to, perm: x.perm }))
    : [];

  const actions = [
    { to: '/questions/new', label: 'Add a question', icon: PlusCircle, perm: 'content.write' },
    { to: '/questions/import', label: 'Upload questions', icon: FileUp, perm: 'content.write' },
    { to: '/tests', label: 'Create a test', icon: ClipboardList, perm: 'content.write' },
    { to: '/tournaments', label: 'Plan a tournament', icon: Trophy, perm: 'tournament.write' },
    { to: '/notifications', label: 'Send a notification', icon: Megaphone, perm: 'notify.send' },
  ].filter((a) => can(a.perm));

  const examMax = Math.max(1, ...(data?.content?.approvedByExam.map((e) => e.count) ?? [1]));

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${name}`}
        subtitle="Here is what is happening on Testwise today."
        actions={
          <button type="button" onClick={() => void refetch()} className="min-h-11 rounded-lg px-3 text-xs font-semibold text-gray-600 hover:bg-gray-100 hover:text-brand-700 disabled:opacity-50" disabled={isFetching}>
            {isFetching ? 'Refreshing…' : dataUpdatedAt ? `Updated ${new Date(dataUpdatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} · Refresh` : 'Refresh'}
          </button>
        }
      />
      {error && <div className="mb-4"><ErrorBox error={error} /></div>}

      <Card title="Needs your attention">
        {isLoading ? (
          <div className="h-10 animate-pulse rounded-lg bg-gray-100" />
        ) : error || !data ? (
          <p className="text-sm text-gray-600">Attention queue unavailable until the dashboard reloads.</p>
        ) : tasks.length ? (
          <ul className="divide-y divide-gray-50">
            {tasks.map((x) => (
              <li key={x.key}>
                <Link to={x.to} className="flex min-h-11 items-center gap-3 py-2.5 hover:text-brand-700">
                  <AlertCircle size={16} className="shrink-0 text-amber-500" />
                  <x.icon size={16} className="shrink-0 text-gray-500" />
                  <span className="flex-1 text-sm font-semibold">{x.text}</span>
                  <span className="text-xs font-semibold text-brand-700">Open →</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="flex items-center gap-2 text-sm text-gray-500"><CheckCircle2 size={16} className="text-emerald-500" /> You are all caught up. Nothing is waiting on you.</p>
        )}
      </Card>

      {actions.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {actions.map((a) => (
            <Link key={a.to} to={a.to} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold hover:border-brand-500 hover:text-brand-700">
              <a.icon size={16} /> {a.label}
            </Link>
          ))}
        </div>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Stat loading={isLoading} icon={ScanEye} label="Writing a test now" value={data?.liveAttempts ?? '—'} sub="students in a test right now" />
        <Stat loading={isLoading} to={can('users.read') ? '/users' : undefined} icon={CheckCircle2} label="Students" value={data ? nf(data.users.total) : '—'} sub={`${nf(data?.users.newLast7Days ?? 0)} joined this week`} />
        <Stat loading={isLoading} to={can('content.read') ? '/questions' : undefined} icon={ScrollText} label="Publish-eligible questions" value={data ? nf(data.content?.publishEligibleQuestions ?? 0) : '—'} sub={data ? `${nf(q.APPROVED ?? 0)} approved · ${nf(totalQ)} total` : 'unavailable'} />
        <Stat loading={isLoading} to={can('content.read') ? '/tests' : undefined} icon={ClipboardList} label="Tests & series live" value={data?.content ? `${nf(data.content.publishedTests)} · ${nf(data.content.publishedSeries)}` : '—'} sub="published tests · series" />
        <Stat loading={isLoading} to={can('tournament.read') ? '/tournaments' : undefined} icon={Trophy} label="Open tournaments" value={data ? (t.REG_OPEN ?? 0) + (t.SCHEDULED ?? 0) + (t.LIVE ?? 0) : '—'} sub={data ? `${nf(data.confirmedRegistrations ?? 0)} registrations · ${t.DRAFT ?? 0} drafts` : 'unavailable'} />
        <Stat loading={isLoading} to={can('finance.read') ? '/finance' : undefined} icon={Gift} label="Revenue" value={data ? formatRupees(data.finance.netRevenuePaise) : '—'} sub={`${data?.finance.ordersLast24h ?? 0} paid orders in 24 hours`} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Question library by exam" actions={can('content.read') ? <Link to="/taxonomy" className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-brand-700">Manage</Link> : undefined}>
          {isLoading ? (
            <div className="h-24 animate-pulse rounded-lg bg-gray-100" />
          ) : data?.content?.approvedByExam.length ? (
            <ul className="space-y-2.5">
              {data.content.approvedByExam.slice(0, 10).map((e) => (
                <li key={e.examId ?? 'none'}>
                  <div className="flex justify-between text-sm"><span className="font-medium">{e.name}</span><span className="tabular-nums text-gray-500">{nf(e.count)}</span></div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-100"><div className="h-full rounded-full bg-brand-500" style={{ width: `${(e.count / examMax) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-gray-500">{error ? 'Exam breakdown unavailable.' : 'No approved questions yet. Add one or upload a sheet to get started.'}</p>
          )}
        </Card>

        <Card title="Upcoming tournaments" actions={can('tournament.read') ? <Link to="/tournaments" className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-brand-700">All</Link> : undefined}>
          {isLoading ? (
            <div className="h-24 animate-pulse rounded-lg bg-gray-100" />
          ) : data?.upcoming.length ? (
            <ul className="divide-y divide-gray-50">
              {data.upcoming.map((u) => (
                <li key={u.id} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <Link to={`/tournaments/${u.id}`} className="inline-flex min-h-11 items-center truncate font-semibold hover:text-brand-700">{u.titleEn}</Link>
                    <p className="text-xs text-gray-500">{fmtDate(u.startsAt)} · {u._count.registrations}/{u.maxParticipants} registered</p>
                  </div>
                  <Badge tone={statusTone(u.status)}>{u.status.replace('_', ' ')}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-gray-500">{error ? 'Tournaments unavailable.' : 'Nothing scheduled. Plan a tournament to keep students engaged.'}</p>
          )}
        </Card>
      </div>

      <Card className="mt-6" title="Question review status" actions={can('content.read') ? <Link to="/questions?status=IN_REVIEW" className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-brand-700">Review queue</Link> : undefined}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[['DRAFT', 'Drafts'], ['IN_REVIEW', 'In review'], ['APPROVED', 'Approved'], ['REJECTED', 'Rejected'], ['RETIRED', 'Retired']].map(([s, label]) =>
            can('content.read') ? (
              <Link key={s} to={`/questions?status=${s}`} className="rounded-xl bg-gray-50 p-3 text-center hover:bg-gray-100">
                <p className="text-xl font-extrabold tabular-nums">{data ? nf(q[s] ?? 0) : '—'}</p>
                <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</p>
              </Link>
            ) : (
              <div key={s} className="rounded-xl bg-gray-50 p-3 text-center">
                <p className="text-xl font-extrabold tabular-nums">{data ? nf(q[s] ?? 0) : '—'}</p>
                <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</p>
              </div>
            ),
          )}
        </div>
      </Card>
    </>
  );
}
