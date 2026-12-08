import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatRupees } from '@testwise/shared';
import { ArrowLeft, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Badge, Button, Card, Empty, ErrorBox, Field, fmtDate, Input, Modal, PageHeader, QueryNotice, Pager, SearchBar, Select, TabBar, Table, cx } from '../components/ui';
import { api, can } from '../lib/api';

const orderTone = (s: string) => (({ PAID: 'green', CREATED: 'amber', FAILED: 'red', CANCELLED: 'gray', REFUND_PENDING: 'violet', REFUNDED: 'blue' }) as const)[s as 'PAID'] ?? 'gray';
const refundTone = (s: string) => (({ REQUESTED: 'amber', APPROVED: 'violet', PROCESSED: 'green', REJECTED: 'gray', FAILED: 'red' }) as const)[s as 'REQUESTED'] ?? 'gray';

const ACCOUNT_HELP: Record<string, string> = {
  GATEWAY_RECEIVABLE: 'Money held by the gateway, due to settle to the bank',
  GATEWAY_FEES: 'Gateway charges',
  PLATFORM_REVENUE: 'Testwise revenue (store sales, platform share of entries)',
  PRIZE_POOL_LIABILITY: 'Entry-fee money owed to winners — not revenue',
  PLATFORM_PRIZE_EXPENSE: 'Prizes funded by Testwise',
  SPONSOR_FUNDS: 'Prizes funded by sponsors',
  PRIZES_PAYABLE: 'Approved prizes not yet paid out',
  PAYOUTS_BANK: 'Prizes paid out',
  COIN_LIABILITY_PURCHASED: 'Purchased coins currently held by students (unredeemed)',
  COIN_LIABILITY_EARNED: 'Earned / reward coins currently held by students',
  PLATFORM_PROMO_EXPENSE: 'Bonus coins and promotional incentives funded by Testwise',
  DUEL_ESCROW: 'Coins temporarily locked in active coin duels',
};

type Tab = 'overview' | 'orders' | 'refunds' | 'ledger' | 'webhooks';

export function FinancePage() {
  const [tab, setTab] = useState<Tab>('overview');
  return (
    <>
      <PageHeader title="Finance" subtitle="Every rupee has an order, a gateway event and balanced ledger entries. Corrections are new entries — history is never edited." />
      <TabBar
        label="Finance views"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'orders', label: 'Orders' },
          { id: 'refunds', label: 'Refunds' },
          { id: 'ledger', label: 'Ledger' },
          { id: 'webhooks', label: 'Webhooks' },
        ]}
      />
      {tab === 'overview' && <Overview />}
      {tab === 'orders' && <Orders />}
      {tab === 'refunds' && <Refunds />}
      {tab === 'ledger' && <Ledger />}
      {tab === 'webhooks' && <Webhooks />}
    </>
  );
}

interface Summary {
  ordersPaid: number; capturedPaise: number; refundsProcessed: number; refundedPaise: number; expectedReceivablePaise: number; ledgerReceivablePaise: number;
  matched: boolean; failedWebhookEvents: number; pendingRefunds: number; providers: { name: string; configured: boolean }[];
  balances: { account: string; debitPaise: number; creditPaise: number; netCreditPaise: number }[];
}

function Stat({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return <Card><p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{label}</p><p className="mt-2 text-2xl font-extrabold tabular-nums">{value}</p>{sub && <p className="mt-1 text-xs text-gray-600">{sub}</p>}</Card>;
}

function Overview() {
  const { data, error, refetch } = useQuery({ queryKey: ['finance-summary'], queryFn: () => api<Summary>('/v1/admin/finance/summary') });
  if (!data) return <QueryNotice error={error} onRetry={() => void refetch()} loadingLabel="Loading finance overview…" />;
  const bal = (a: string) => data.balances.find((b) => b.account === a)?.netCreditPaise ?? 0;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Collected" value={formatRupees(data.capturedPaise)} sub={`${data.ordersPaid} paid orders`} />
        <Stat label="Refunded" value={formatRupees(data.refundedPaise)} sub={`${data.refundsProcessed} refunds · ${data.pendingRefunds} pending`} />
        <Stat label="Net revenue" value={formatRupees(bal('PLATFORM_REVENUE'))} />
        <Stat label="Prize money owed" value={formatRupees(bal('PRIZE_POOL_LIABILITY') + bal('PRIZES_PAYABLE'))} sub="Held for winners, separate from revenue" />
      </div>
      <Card title="Reconciliation">
        <div className={cx('flex items-center gap-3 rounded-xl p-4', data.matched ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800')}>
          {data.matched ? <CheckCircle2 /> : <AlertTriangle />}
          <div className="text-sm">
            <p className="font-bold">{data.matched ? 'Gateway records match the ledger' : 'Mismatch between gateway records and the ledger'}</p>
            <p>Expected at gateway: {formatRupees(data.expectedReceivablePaise)} · Ledger: {formatRupees(data.ledgerReceivablePaise)}</p>
          </div>
        </div>
        {data.failedWebhookEvents > 0 && <p className="mt-3 text-sm text-red-600">{data.failedWebhookEvents} webhook event(s) failed processing — see Webhooks.</p>}
      </Card>
      <Card title="Gateways">
        <ul className="space-y-2 text-sm">
          {data.providers.map((p) => (
            <li key={p.name} className="flex items-center justify-between"><span className="font-semibold">{p.name}</span><Badge tone={p.configured ? 'green' : 'gray'}>{p.configured ? 'configured' : 'not configured'}</Badge></li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-gray-500">Choose the active gateway and configure Razorpay Key ID, Key Secret, and Webhook Secret in Settings → Payment gateway (or via RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET in server environment variables). Paytm is not integrated yet.</p>
      </Card>
    </div>
  );
}

interface OrderRow { id: string; receiptNo: string; descriptionEn: string; amountPaise: number; discountPaise: number; status: string; provider: string; createdAt: string; user: { displayName: string; email: string | null } }

function Orders() {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const { data, error, isLoading, refetch } = useQuery({ queryKey: ['orders', status, q, page], queryFn: () => api<{ items: OrderRow[]; total: number; page: number; pageSize: number }>(`/v1/admin/finance/orders?${new URLSearchParams({ ...(status && { status }), ...(q && { q }), page: String(page) })}`) });
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchBar
          value={q}
          placeholder="Receipt no, email or payment ID"
          ariaLabel="Search orders by receipt number, email or payment ID"
          className="min-w-[240px] flex-1 max-w-md"
          onSubmit={(next) => {
            setQ(next);
            setPage(1);
          }}
        />
        <Select aria-label="Filter orders by status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="max-w-[200px]">
          <option value="">All statuses</option>
          {['CREATED', 'PAID', 'FAILED', 'CANCELLED', 'REFUND_PENDING', 'REFUNDED'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
        </Select>
      </div>
      {error || isLoading ? (
        <QueryNotice error={error} onRetry={() => void refetch()} loadingLabel="Loading orders…" />
      ) : !data?.items.length ? <Empty>No orders.</Empty> : (
        <>
          <Table head={['Receipt', 'Student', 'Item', 'Amount', 'Status', 'Created']}>
            {data.items.map((o) => (
              <tr key={o.id} className="hover:bg-gray-50">
                <td className="px-4 py-3 font-mono text-xs">
                  <Link className="font-semibold text-brand-700 hover:underline" to={`/finance/orders/${o.id}`}>{o.receiptNo}</Link>
                  <p className="font-sans text-gray-500">{o.provider}</p>
                </td>
                <td className="px-4 py-3 text-xs">{o.user.displayName}<p className="text-gray-500">{o.user.email}</p></td>
                <td className="px-4 py-3 text-xs">{o.descriptionEn}</td>
                <td className="px-4 py-3 text-sm font-semibold tabular-nums">{formatRupees(o.amountPaise)}{o.discountPaise > 0 && <p className="text-xs font-normal text-gray-500">−{formatRupees(o.discountPaise)} coupon</p>}</td>
                <td className="px-4 py-3"><Badge tone={orderTone(o.status)}>{o.status.replace('_', ' ')}</Badge></td>
                <td className="px-4 py-3 text-xs text-gray-500">{fmtDate(o.createdAt)}</td>
              </tr>
            ))}
          </Table>
          <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}
    </>
  );
}

interface RefundRow { id: string; amountPaise: number; reason: string; status: string; requestedBy: string; approvedById: string | null; secondApproverId: string | null; createdAt: string; orderId: string; order: { receiptNo: string; amountPaise: number; descriptionEn: string; user: { email: string | null } } }

function Refunds() {
  const qc = useQueryClient();
  const [status, setStatus] = useState('REQUESTED');
  const [rejecting, setRejecting] = useState<{ id: string; reason: string } | null>(null);
  const { data, error, isLoading, refetch } = useQuery({ queryKey: ['refunds', status], queryFn: () => api<RefundRow[]>(`/v1/admin/finance/refunds${status ? `?status=${status}` : ''}`) });
  const act = useMutation({
    mutationFn: ({ id, action, reason }: { id: string; action: 'approve' | 'reject'; reason?: string }) => api(`/v1/admin/finance/refunds/${id}/${action}`, { method: 'POST', json: reason ? { reason } : {} }),
    onSuccess: () => {
      setRejecting(null);
      void qc.invalidateQueries({ queryKey: ['refunds'] });
      void qc.invalidateQueries({ queryKey: ['finance-summary'] });
      void qc.invalidateQueries({ queryKey: ['orders'] });
      void qc.invalidateQueries({ queryKey: ['ledger'] });
    },
  });
  return (
    <>
      <Select aria-label="Filter refunds by status" value={status} onChange={(e) => setStatus(e.target.value)} className="mb-4 max-w-[200px]">
        <option value="">All</option>
        {['REQUESTED', 'APPROVED', 'PROCESSED', 'REJECTED', 'FAILED'].map((s) => <option key={s}>{s}</option>)}
      </Select>
      <ErrorBox error={act.error} />
      {error || isLoading ? (
        <QueryNotice error={error} onRetry={() => void refetch()} loadingLabel="Loading refunds…" />
      ) : !data?.length ? <Empty>No refunds.</Empty> : (
        <Table head={['Order', 'Amount', 'Reason', 'Status', 'Requested', '']}>
          {data.map((r) => (
            <tr key={r.id}>
              <td className="px-4 py-3 text-xs"><Link className="font-mono hover:text-brand-700 hover:underline" to={`/finance/orders/${r.orderId}`}>{r.order.receiptNo}</Link><p className="text-gray-500">{r.order.user.email}</p></td>
              <td className="px-4 py-3 text-sm font-semibold">{formatRupees(r.amountPaise)}<p className="text-xs font-normal text-gray-500">of {formatRupees(r.order.amountPaise)}</p></td>
              <td className="px-4 py-3 text-xs">{r.reason}</td>
              <td className="px-4 py-3"><Badge tone={refundTone(r.status)}>{r.status}</Badge>{r.status === 'APPROVED' && <p className="mt-1 text-[11px] text-violet-700">Awaiting 2nd approval</p>}</td>
              <td className="px-4 py-3 text-xs text-gray-500">{fmtDate(r.createdAt)}<p>{r.requestedBy === 'SYSTEM' ? 'System' : 'Admin'}</p></td>
              <td className="px-4 py-3 text-right">
                {can('finance.write') && ['REQUESTED', 'APPROVED'].includes(r.status) && (
                  <div className="flex justify-end gap-2">
                    <Button size="sm" disabled={act.isPending} onClick={() => act.mutate({ id: r.id, action: 'approve' })}>{r.status === 'APPROVED' ? 'Second approval' : 'Approve'}</Button>
                    <Button size="sm" variant="secondary" disabled={act.isPending} onClick={() => setRejecting({ id: r.id, reason: '' })}>Reject</Button>
                  </div>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
      <p className="mt-3 text-xs text-gray-500">Refunds above the threshold in Settings → Payment rules need two different approvers. The requester can never approve their own refund.</p>
      {rejecting && (
        <Modal open onClose={() => setRejecting(null)} title="Reject refund request">
          <div className="space-y-4">
            <Field label="Reason (min 3 characters)">
              <Input maxLength={400} value={rejecting.reason} onChange={(e) => setRejecting({ ...rejecting, reason: e.target.value })} placeholder="Explain why this refund is rejected" />
            </Field>
            <ErrorBox error={act.error} />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={act.isPending} onClick={() => setRejecting(null)}>Cancel</Button>
              <Button variant="danger" disabled={rejecting.reason.trim().length < 3 || act.isPending} onClick={() => act.mutate({ id: rejecting.id, action: 'reject', reason: rejecting.reason.trim() })}>
                Reject refund
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

function Ledger() {
  const [account, setAccount] = useState('');
  const [page, setPage] = useState(1);
  const { data, error, isLoading, refetch } = useQuery({ queryKey: ['ledger', account, page], queryFn: () => api<{ items: { id: string; txnId: string; account: string; debitPaise: number; creditPaise: number; memo: string; createdAt: string; orderId: string | null }[]; total: number; page: number; pageSize: number; balances: Summary['balances'] }>(`/v1/admin/finance/ledger?${new URLSearchParams({ ...(account && { account }), page: String(page) })}`) });
  if (error || isLoading) return <QueryNotice error={error} onRetry={() => void refetch()} loadingLabel="Loading ledger…" />;
  return (
    <div className="space-y-6">
      <Card title="Account balances">
        <Table head={['Account', 'Debits', 'Credits', 'Net']}>
          {data?.balances.map((b) => (
            <tr key={b.account} className="hover:bg-gray-50">
              <td className="px-4 py-2">
                <button type="button" onClick={() => { setAccount(b.account); setPage(1); }} className="text-left hover:underline">
                  <p className="font-mono text-xs font-bold">{b.account}</p>
                  <p className="text-xs text-gray-500">{ACCOUNT_HELP[b.account] ?? ''}</p>
                </button>
              </td>
              <td className="px-4 py-2 text-xs tabular-nums">{formatRupees(b.debitPaise)}</td>
              <td className="px-4 py-2 text-xs tabular-nums">{formatRupees(b.creditPaise)}</td>
              <td className="px-4 py-2 text-sm font-semibold tabular-nums">{formatRupees(Math.abs(b.netCreditPaise))} {b.netCreditPaise >= 0 ? 'Cr' : 'Dr'}</td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card title={account ? `Entries · ${account}` : 'All entries'} actions={account && <Button size="sm" variant="ghost" onClick={() => setAccount('')}>Show all</Button>}>
        <Table head={['When', 'Account', 'Debit', 'Credit', 'Memo']}>
          {data?.items.map((e) => (
            <tr key={e.id}>
              <td className="px-4 py-2 text-xs text-gray-500">{fmtDate(e.createdAt)}</td>
              <td className="px-4 py-2 font-mono text-xs">{e.account}</td>
              <td className="px-4 py-2 text-xs tabular-nums">{e.debitPaise ? formatRupees(e.debitPaise) : ''}</td>
              <td className="px-4 py-2 text-xs tabular-nums">{e.creditPaise ? formatRupees(e.creditPaise) : ''}</td>
              <td className="px-4 py-2 text-xs">{e.orderId ? <Link className="hover:text-brand-700 hover:underline" to={`/finance/orders/${e.orderId}`}>{e.memo}</Link> : e.memo}</td>
            </tr>
          ))}
        </Table>
        {data && <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      </Card>
    </div>
  );
}

function Webhooks() {
  const { data, error, isLoading, refetch } = useQuery({ queryKey: ['webhooks'], queryFn: () => api<{ id: string; provider: string; eventId: string; type: string; orderId: string | null; signatureValid: boolean; processedAt: string | null; error: string | null; receivedAt: string }[]>('/v1/admin/finance/webhooks') });
  if (error || isLoading) return <QueryNotice error={error} onRetry={() => void refetch()} loadingLabel="Loading webhooks…" />;
  if (!data?.length) return <Empty>No gateway events yet.</Empty>;
  return (
    <Table head={['Received', 'Provider', 'Event', 'Signature', 'Result']}>
      {data.map((e) => (
        <tr key={e.id}>
          <td className="px-4 py-2 text-xs text-gray-500">{fmtDate(e.receivedAt)}</td>
          <td className="px-4 py-2 text-xs">{e.provider}</td>
          <td className="px-4 py-2 text-xs">{e.type}<p className="font-mono text-gray-500">{e.eventId}</p></td>
          <td className="px-4 py-2"><Badge tone={e.signatureValid ? 'green' : 'red'}>{e.signatureValid ? 'valid' : 'invalid'}</Badge></td>
          <td className="px-4 py-2 text-xs">{e.error ? <span className="text-red-700">{e.error}</span> : e.processedAt ? 'Processed' : 'Pending'}{e.orderId && <Link className="ml-2 text-brand-700 hover:underline" to={`/finance/orders/${e.orderId}`}>order</Link>}</td>
        </tr>
      ))}
    </Table>
  );
}

export function OrderDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const [refund, setRefund] = useState<{ amount: string; reason: string } | null>(null);
  type O = OrderRow & { kind: string; couponCode: string | null; providerOrderId: string | null; providerPaymentId: string | null; paidAt: string | null; failureReason: string | null;
    user: { id: string; displayName: string; email: string | null };
    refunds: RefundRow[]; events: { id: string; type: string; eventId: string; signatureValid: boolean; processedAt: string | null; error: string | null; receivedAt: string }[];
    ledger: { id: string; txnId: string; account: string; debitPaise: number; creditPaise: number; memo: string; createdAt: string }[] };
  const { data: o, error, refetch } = useQuery({ queryKey: ['order', id], queryFn: () => api<O>(`/v1/admin/finance/orders/${id}`) });
  const parsedAmount = refund?.amount.trim() ? Math.round(Number(refund.amount) * 100) : undefined;
  const refundValid = refund ? refund.reason.trim().length >= 3 && (parsedAmount === undefined || (Number.isFinite(parsedAmount) && parsedAmount >= 1)) : false;
  const req = useMutation({
    mutationFn: () => api(`/v1/admin/finance/orders/${id}/refund`, { method: 'POST', json: { amountPaise: parsedAmount, reason: refund!.reason.trim() } }),
    onSuccess: () => {
      setRefund(null);
      void qc.invalidateQueries({ queryKey: ['order', id] });
      void qc.invalidateQueries({ queryKey: ['refunds'] });
      void qc.invalidateQueries({ queryKey: ['finance-summary'] });
      void qc.invalidateQueries({ queryKey: ['orders'] });
    },
  });
  if (!o) return (
    <>
      <Link to="/finance" className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm text-gray-600 hover:text-ink"><ArrowLeft size={14} /> Finance</Link>
      <PageHeader title="Order details" />
      <QueryNotice error={error} onRetry={() => void refetch()} loadingLabel="Loading order…" />
    </>
  );
  return (
    <>
      <Link to="/finance" className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm text-gray-500 hover:text-ink"><ArrowLeft size={14} /> Finance</Link>
      <PageHeader title={o.receiptNo} subtitle={o.descriptionEn} actions={<>
        <Badge tone={orderTone(o.status)}>{o.status.replace('_', ' ')}</Badge>
        {can('finance.write') && ['PAID', 'REFUND_PENDING'].includes(o.status) && <Button size="sm" variant="secondary" onClick={() => { req.reset(); setRefund({ amount: '', reason: '' }); }}>Request refund</Button>}
      </>} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Order">
          <dl className="grid min-w-0 grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] gap-x-3 gap-y-2 text-sm">
            <dt className="min-w-0 text-gray-500">Student</dt><dd className="min-w-0 break-words [overflow-wrap:anywhere]">{o.user.displayName}<br /><span className="text-xs text-gray-500">{o.user.email}</span></dd>
            <dt className="min-w-0 text-gray-500">Amount</dt><dd className="min-w-0 break-words font-semibold">{formatRupees(o.amountPaise)}</dd>
            <dt className="min-w-0 text-gray-500">Discount</dt><dd className="min-w-0 break-words [overflow-wrap:anywhere]">{o.discountPaise ? `${formatRupees(o.discountPaise)} (${o.couponCode})` : '—'}</dd>
            <dt className="min-w-0 text-gray-500">Gateway</dt><dd className="min-w-0 break-words">{o.provider}</dd>
            <dt className="min-w-0 text-gray-500">Gateway order</dt><dd className="min-w-0 break-all font-mono text-xs">{o.providerOrderId ?? '—'}</dd>
            <dt className="min-w-0 text-gray-500">Payment ID</dt><dd className="min-w-0 break-all font-mono text-xs">{o.providerPaymentId ?? '—'}</dd>
            <dt className="min-w-0 text-gray-500">Created</dt><dd className="min-w-0 break-words">{fmtDate(o.createdAt)}</dd>
            <dt className="min-w-0 text-gray-500">Paid</dt><dd className="min-w-0 break-words">{fmtDate(o.paidAt)}</dd>
            {o.failureReason && <><dt className="min-w-0 text-gray-500">Failure</dt><dd className="min-w-0 break-words [overflow-wrap:anywhere] text-red-700">{o.failureReason}</dd></>}
          </dl>
        </Card>
        <Card title="Gateway events">
          {!o.events.length ? <p className="text-sm text-gray-500">None</p> : (
            <ul className="space-y-2 text-sm">{o.events.map((e) => <li key={e.id} className="flex justify-between gap-2"><span>{e.type} <Badge tone={e.signatureValid ? 'green' : 'red'}>{e.signatureValid ? 'signed' : 'bad sig'}</Badge></span><span className="text-xs text-gray-500">{fmtDate(e.receivedAt)}</span></li>)}</ul>
          )}
        </Card>
        <Card title="Refunds">
          {!o.refunds.length ? <p className="text-sm text-gray-500">None</p> : (
            <ul className="space-y-2 text-sm">{o.refunds.map((r) => <li key={r.id} className="flex justify-between gap-2"><span>{formatRupees(r.amountPaise)} — {r.reason}</span><Badge tone={refundTone(r.status)}>{r.status}</Badge></li>)}</ul>
          )}
        </Card>
        <Card title="Ledger entries">
          <Table head={['Account', 'Debit', 'Credit', 'Memo']}>
            {o.ledger.map((e) => (
              <tr key={e.id}><td className="px-3 py-2 font-mono text-[11px]">{e.account}</td><td className="px-3 py-2 text-xs">{e.debitPaise ? formatRupees(e.debitPaise) : ''}</td><td className="px-3 py-2 text-xs">{e.creditPaise ? formatRupees(e.creditPaise) : ''}</td><td className="px-3 py-2 text-xs text-gray-500">{e.memo}</td></tr>
            ))}
          </Table>
        </Card>
      </div>
      <Modal open={!!refund} onClose={() => setRefund(null)} title="Request refund">
        <div className="space-y-4">
          <Field label="Amount (₹)" hint={`Blank = full remaining amount of ${formatRupees(o.amountPaise)}`}><Input type="number" min={1} value={refund?.amount ?? ''} onChange={(e) => setRefund({ ...refund!, amount: e.target.value })} /></Field>
          <Field label="Reason (shown to the student, min 3 characters)"><Input value={refund?.reason ?? ''} onChange={(e) => setRefund({ ...refund!, reason: e.target.value })} /></Field>
          <p className="text-xs text-gray-500">Another admin must approve this request.</p>
          <ErrorBox error={req.error} />
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setRefund(null)}>Cancel</Button><Button disabled={!refundValid || req.isPending} onClick={() => req.mutate()}>Submit request</Button></div>
        </div>
      </Modal>
    </>
  );
}
