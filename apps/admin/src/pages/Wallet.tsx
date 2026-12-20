import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatRupees, REWARD_KIND_INFO, type AdminRedemptionDto, type CoinPackDto, type RewardDto, type RewardKind, type WalletDto, type WalletTxnDto } from '@testwise/shared';
import { Download, Pencil, Plus, Search, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Badge, Button, Card, CsvInput, cx, DraftNumberInput, Empty, ErrorBox, Field, fmtDate, Input, Modal, PageHeader, QueryNotice, Select, TabBar, Table, Textarea, Toggle } from '../components/ui';
import { api, can, resolveMediaUrl } from '../lib/api';

interface Overview {
  wallets: number;
  purchased: number;
  earned: number;
  held: number;
  outstandingValuePaise: number;
  ledgerLiabilityPaise: number;
  pendingRedemptions: number;
  redemptions: { status: string; count: number; coins: number; costPaise: number }[];
  topUps: { count: number; amountPaise: number };
}
type AdminReward = RewardDto & { costPaise: number; stock: number | null; autoApprove: boolean; codesTotal: number; redemptionsTotal: number };

const STATUS_TONE: Record<string, 'amber' | 'blue' | 'green' | 'red' | 'gray'> = { PENDING: 'amber', APPROVED: 'blue', FULFILLED: 'green', REJECTED: 'red', FAILED: 'red', CANCELLED: 'gray' };

export function WalletPage() {
  const [tab, setTab] = useState<'redemptions' | 'rewards' | 'packs' | 'users' | 'referrals'>('redemptions');
  const ov = useQuery({ queryKey: ['wallet-overview'], queryFn: () => api<Overview>('/v1/admin/wallet/overview'), refetchInterval: 30_000 });
  const o = ov.data;
  return (
    <>
      <PageHeader
        title="Wallet & rewards"
        subtitle="Coins students top up or earn, and the rewards they redeem them for. Purchased coins can never be paid out to UPI; only earned coins can."
        actions={<Link to="/settings#wallet.settings" className="inline-flex min-h-11 items-center rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-ink hover:bg-gray-50">Wallet settings</Link>}
      />
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 2xl:grid-cols-6">
        {[
          ['Pending requests', o?.pendingRedemptions],
          ['Purchased coins', o?.purchased.toLocaleString('en-IN')],
          ['Earned coins', o?.earned.toLocaleString('en-IN')],
          ['On hold', o?.held.toLocaleString('en-IN')],
          ['Coin liability', o ? formatRupees(o.ledgerLiabilityPaise) : '—'],
          ['Top-ups', o ? `${o.topUps.count} · ${formatRupees(o.topUps.amountPaise)}` : '—'],
        ].map(([k, v]) => (
          <Card key={k as string}><p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{k}</p><p className="mt-2 text-xl font-extrabold tabular-nums">{v ?? '—'}</p></Card>
        ))}
      </div>
      {o && o.ledgerLiabilityPaise !== o.outstandingValuePaise && (
        <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
          <span>
            Ledger liability ({formatRupees(o.ledgerLiabilityPaise)}) differs from coins outstanding ({formatRupees(o.outstandingValuePaise)}) by{' '}
            <strong className="tabular-nums">{formatRupees(Math.abs(o.ledgerLiabilityPaise - o.outstandingValuePaise))}</strong> — usually because a coin grant skipped a balanced ledger entry or the coin value changed after issuance.
          </span>
          <Link to="/finance?tab=ledger" className="font-semibold underline underline-offset-2 hover:text-red-900 dark:hover:text-red-100">
            Inspect ledger →
          </Link>
        </div>
      )}
      <div className="mt-6">
        <TabBar
          label="Wallet and rewards sections"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'redemptions', label: 'Redemptions' },
            { id: 'rewards', label: 'Rewards' },
            { id: 'packs', label: 'Coin packs' },
            { id: 'users', label: 'Student wallets' },
            { id: 'referrals', label: '3-Tier Referrals' },
          ]}
        />
      </div>
      <div className="mt-2">
        {tab === 'redemptions' && <Redemptions />}
        {tab === 'rewards' && <Rewards />}
        {tab === 'packs' && <Packs />}
        {tab === 'users' && <UserWallets />}
        {tab === 'referrals' && <ReferralsView />}
      </div>
    </>
  );
}

// ------------------------------------------------------------- Redemptions

function Redemptions() {
  const [status, setStatus] = useState('PENDING');
  const [kind, setKind] = useState('');
  const [acting, setActing] = useState<AdminRedemptionDto | null>(null);
  const [csvBusy, setCsvBusy] = useState(false);
  const [csvError, setCsvError] = useState<unknown>(null);
  const q = useQuery({ queryKey: ['redemptions', status, kind], queryFn: () => api<AdminRedemptionDto[]>(`/v1/admin/wallet/redemptions?status=${status}${kind ? `&kind=${kind}` : ''}`), refetchInterval: 20_000 });
  async function csv() {
    setCsvBusy(true);
    setCsvError(null);
    try {
      const r = await api<{ filename: string; csv: string }>('/v1/admin/wallet/redemptions/shipping.csv');
      const url = URL.createObjectURL(new Blob([r.csv], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = r.filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setCsvError(e);
    } finally {
      setCsvBusy(false);
    }
  }
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="w-40 shrink-0">
          <Select aria-label="Filter redemptions by status" value={status} onChange={(e) => setStatus(e.target.value)}>{['PENDING', 'APPROVED', 'FULFILLED', 'REJECTED', 'FAILED', 'CANCELLED'].map((s) => <option key={s}>{s}</option>)}</Select>
        </div>
        <div className="w-44 shrink-0">
          <Select aria-label="Filter redemptions by reward type" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All reward types</option>{(Object.keys(REWARD_KIND_INFO) as RewardKind[]).map((k) => <option key={k} value={k}>{REWARD_KIND_INFO[k].labelEn}</option>)}</Select>
        </div>
        {can('wallet.write') && <Button variant="secondary" className="ml-auto" disabled={csvBusy} onClick={() => void csv()}><Download size={14} /> {csvBusy ? 'Exporting…' : 'Approved merch → shipping CSV'}</Button>}
      </div>
      <ErrorBox error={q.error ?? csvError} />
      {q.isLoading ? <p role="status" className="text-sm text-gray-600">Loading redemptions…</p> : !q.data?.length ? <Empty>No {status.toLowerCase()} redemptions.</Empty> : (
        <Table head={['Requested', 'Student', 'Reward', 'Coins', 'Details', 'Status', '']}>
          {q.data.map((r) => (
            <tr key={r.id}>
              <td className="px-3 py-2 text-xs text-gray-500">{fmtDate(r.createdAt)}</td>
              <td className="px-3 py-2 text-xs"><p className="font-semibold">{r.user.displayName}</p><p className="text-gray-400">{r.user.email ?? r.user.phone}</p></td>
              <td className="px-3 py-2 text-sm">{r.reward.titleEn}{r.variant && <Badge tone="gray">{r.variant}</Badge>}<p className="text-xs text-gray-400">{REWARD_KIND_INFO[r.reward.kind].labelEn} · cost {formatRupees(r.costPaise)}</p></td>
              <td className="px-3 py-2 text-xs tabular-nums">{r.coins.toLocaleString('en-IN')}<p className="text-gray-400">{r.fromPurchased} bought · {r.fromEarned} earned</p></td>
              <td className="px-3 py-2 text-xs text-gray-600">
                {r.upiVpa && <p>UPI: <b>{r.upiVpa}</b></p>}
                {r.shippingAddress && <p>{r.shippingAddress.name}, {r.shippingAddress.city} {r.shippingAddress.pincode} · {r.shippingAddress.phone}</p>}
                {r.voucherCode && <p>Code: <code>{r.voucherCode}</code></p>}
                {r.payoutRef && <p>Ref: {r.payoutRef}</p>}
                {r.trackingNo && <p>{r.carrier} {r.trackingNo}</p>}
                {r.rejectReason && <p className="text-red-600">{r.rejectReason}</p>}
              </td>
              <td className="px-3 py-2"><Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge></td>
              <td className="px-3 py-2">{can('wallet.write') && (r.status === 'PENDING' || r.status === 'APPROVED') && <Button size="sm" onClick={() => setActing(r)}>Process</Button>}</td>
            </tr>
          ))}
        </Table>
      )}
      {acting && <ProcessRedemption r={acting} onClose={() => setActing(null)} />}
    </Card>
  );
}

function ProcessRedemption({ r, onClose }: { r: AdminRedemptionDto; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ payoutRef: '', carrier: '', trackingNo: '', voucherCode: r.voucherCode ?? '', voucherPin: r.voucherPin ?? '', note: '', reason: '' });
  const m = useMutation({
    mutationFn: (body: Record<string, unknown>) => api(`/v1/admin/wallet/redemptions/${r.id}/action`, { method: 'POST', json: body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['redemptions'] });
      void qc.invalidateQueries({ queryKey: ['wallet-overview'] });
      onClose();
    },
  });
  const kind = r.reward.kind;
  const clean = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v.trim()));
  const fulfillValid = kind === 'UPI_CASH' ? f.payoutRef.trim().length >= 3 : kind === 'VOUCHER' ? f.voucherCode.trim().length >= 3 : true;
  return (
    <Modal open onClose={onClose} title={`${r.reward.titleEn} for ${r.user.displayName}`}>
      <p className="mb-3 text-sm text-gray-600">{r.coins.toLocaleString('en-IN')} coins on hold · platform cost {formatRupees(r.costPaise)}</p>
      {kind === 'UPI_CASH' && <p className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Pay <b>{formatRupees(r.costPaise)}</b> to <b>{r.upiVpa}</b> from the payouts account, then enter the UPI transaction reference (UTR). Payouts above the dual-approval limit must be confirmed by a different admin from the one who approved.</p>}
      <div className="grid gap-3">
        {kind === 'UPI_CASH' && <Field label="UPI reference (UTR)"><Input value={f.payoutRef} onChange={(e) => setF({ ...f, payoutRef: e.target.value })} /></Field>}
        {kind === 'MERCH' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Courier"><Input value={f.carrier} onChange={(e) => setF({ ...f, carrier: e.target.value })} /></Field>
            <Field label="Tracking number"><Input value={f.trackingNo} onChange={(e) => setF({ ...f, trackingNo: e.target.value })} /></Field>
          </div>
        )}
        {kind === 'VOUCHER' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Voucher code" hint={r.voucherCode ? 'Reserved from uploaded codes' : 'No codes uploaded: enter one'}><Input value={f.voucherCode} onChange={(e) => setF({ ...f, voucherCode: e.target.value })} /></Field>
            <Field label="PIN (optional)"><Input value={f.voucherPin} onChange={(e) => setF({ ...f, voucherPin: e.target.value })} /></Field>
          </div>
        )}
        <Field label="Internal note (optional)"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        <Field label="Reason (for reject / failed)"><Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Shown to the student; coins are returned" /></Field>
      </div>
      <div className="mt-3"><ErrorBox error={m.error} /></div>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        {r.status === 'PENDING' && <Button variant="danger" disabled={f.reason.trim().length < 3 || m.isPending} onClick={() => m.mutate({ action: 'REJECT', reason: f.reason })}>Reject</Button>}
        {r.status === 'APPROVED' && <Button variant="danger" disabled={f.reason.trim().length < 3 || m.isPending} onClick={() => m.mutate({ action: 'FAIL', reason: f.reason })}>Mark failed</Button>}
        {r.status === 'PENDING' && <Button variant="secondary" disabled={m.isPending} onClick={() => m.mutate({ action: 'APPROVE', ...clean({ note: f.note }) })}>Approve</Button>}
        {(kind !== 'UPI_CASH' || r.status === 'APPROVED') && (
          <Button disabled={m.isPending || !fulfillValid} onClick={() => m.mutate({ action: 'FULFILL', ...clean({ payoutRef: f.payoutRef, carrier: f.carrier, trackingNo: f.trackingNo, voucherCode: f.voucherCode, voucherPin: f.voucherPin, note: f.note }) })}>
            {kind === 'UPI_CASH' ? 'Mark paid' : kind === 'MERCH' ? 'Mark shipped' : 'Deliver'}
          </Button>
        )}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------- Rewards

const EMPTY_REWARD = { kind: 'MERCH' as RewardKind, titleEn: '', titleHi: '', descriptionEn: '', descriptionHi: '', termsEn: '', termsHi: '', imageUrl: '', brand: '', coinCost: 1000, valuePaise: 0, costPaise: 0, variants: [] as string[], stock: null as number | null, perUserLimit: null as number | null, requiresAddress: true, allowPurchasedCoins: true, autoApprove: false, active: true, sortOrder: 0 };

function Rewards() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-rewards'], queryFn: () => api<AdminReward[]>('/v1/admin/wallet/rewards') });
  const [editing, setEditing] = useState<(typeof EMPTY_REWARD & { id?: string }) | null>(null);
  const [codesFor, setCodesFor] = useState<AdminReward | null>(null);
  return (
    <Card title="Rewards catalog" actions={can('wallet.write') && <Button size="sm" onClick={() => setEditing({ ...EMPTY_REWARD })}><Plus size={14} /> Reward</Button>}>
      <ErrorBox error={q.error} />
      {!q.data?.length ? <Empty>No rewards yet.</Empty> : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {q.data.map((r) => (
            <div key={r.id} className={cx('flex min-w-0 max-w-full gap-3 rounded-2xl border border-gray-100 p-3', !r.active && 'opacity-50')}>
              <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-gray-100">{r.imageUrl && <img src={resolveMediaUrl(r.imageUrl)} alt="" className="h-full w-full object-cover" />}</div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{r.titleEn}</p>
                <p className="text-xs text-gray-500">{REWARD_KIND_INFO[r.kind].labelEn} · {r.coinCost.toLocaleString('en-IN')} coins{r.valuePaise ? ` · value ${formatRupees(r.valuePaise)}` : ''} · cost {formatRupees(r.costPaise)}</p>
                <p className="text-xs text-gray-500">{r.stockLeft === null ? 'Unlimited' : `${r.stockLeft} left`} · {r.redemptionsTotal} redeemed{r.autoApprove ? ' · auto-approve' : ''}{!r.allowPurchasedCoins ? ' · earned coins only' : ''}</p>
                <div className="mt-2 flex gap-1">
                  {can('wallet.write') && <Button size="sm" variant="secondary" onClick={() => setEditing({ ...EMPTY_REWARD, ...r, titleHi: r.titleHi ?? '', descriptionEn: r.descriptionEn ?? '', descriptionHi: r.descriptionHi ?? '', termsEn: r.termsEn ?? '', termsHi: r.termsHi ?? '', imageUrl: r.imageUrl ?? '', brand: r.brand ?? '' })}><Pencil size={12} /> Edit</Button>}
                  {can('wallet.write') && r.kind === 'VOUCHER' && <Button size="sm" variant="secondary" onClick={() => setCodesFor(r)}><Upload size={12} /> Codes ({r.codesTotal})</Button>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {editing && <RewardEditor initial={editing} onClose={() => { setEditing(null); void qc.invalidateQueries({ queryKey: ['admin-rewards'] }); }} />}
      {codesFor && <VoucherCodes reward={codesFor} onClose={() => { setCodesFor(null); void qc.invalidateQueries({ queryKey: ['admin-rewards'] }); }} />}
    </Card>
  );
}

function RewardEditor({ initial, onClose }: { initial: typeof EMPTY_REWARD & { id?: string }; onClose: () => void }) {
  const [r, setR] = useState(initial);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<unknown>(null);
  const set = (p: Partial<typeof r>) => setR((x) => ({ ...x, ...p }));
  const m = useMutation({
    mutationFn: () => {
      const { id, ...body } = r;
      const json = {
        ...body,
        allowPurchasedCoins: r.kind === 'UPI_CASH' ? false : r.allowPurchasedCoins,
        autoApprove: r.kind === 'UPI_CASH' ? false : r.autoApprove,
        titleHi: r.titleHi || null,
        imageUrl: r.imageUrl || null,
        brand: r.brand || null,
      };
      return id ? api(`/v1/admin/wallet/rewards/${id}`, { method: 'PUT', json }) : api('/v1/admin/wallet/rewards', { method: 'POST', json });
    },
    onSuccess: onClose,
  });
  async function upload(file: File) {
    const fd = new FormData();
    fd.append('file', file);
    setUploading(true);
    setUploadError(null);
    try {
      const res = await api<{ url: string }>('/v1/admin/wallet/rewards/image', { method: 'POST', body: fd });
      set({ imageUrl: res.url });
    } catch (e) {
      setUploadError(e);
    } finally {
      setUploading(false);
    }
  }
  const rewardValid = r.titleEn.trim().length >= 2 && r.coinCost >= 1 && (r.kind !== 'UPI_CASH' || r.valuePaise >= 100);
  return (
    <Modal open onClose={onClose} title={r.id ? 'Edit reward' : 'New reward'} wide>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Type">
          <Select value={r.kind} onChange={(e) => { const kind = e.target.value as RewardKind; set({ kind, requiresAddress: kind === 'MERCH', allowPurchasedCoins: kind !== 'UPI_CASH', ...(kind === 'UPI_CASH' && { autoApprove: false }) }); }}>
            {(Object.keys(REWARD_KIND_INFO) as RewardKind[]).map((k) => <option key={k} value={k}>{REWARD_KIND_INFO[k].labelEn}</option>)}
          </Select>
        </Field>
        <Field label="Brand (optional)"><Input value={r.brand} onChange={(e) => set({ brand: e.target.value })} /></Field>
        <Field label="Title (English)"><Input value={r.titleEn} onChange={(e) => set({ titleEn: e.target.value })} /></Field>
        <Field label="Title (Hindi)"><Input className="hindi" value={r.titleHi} onChange={(e) => set({ titleHi: e.target.value })} /></Field>
        <Field label="Description (English)"><Textarea rows={2} value={r.descriptionEn} onChange={(e) => set({ descriptionEn: e.target.value })} /></Field>
        <Field label="Description (Hindi)"><Textarea rows={2} className="hindi" value={r.descriptionHi} onChange={(e) => set({ descriptionHi: e.target.value })} /></Field>
        <Field label="Terms (English)"><Textarea rows={2} value={r.termsEn} onChange={(e) => set({ termsEn: e.target.value })} /></Field>
        <Field label="Terms (Hindi)"><Textarea rows={2} className="hindi" value={r.termsHi} onChange={(e) => set({ termsHi: e.target.value })} /></Field>
        <Field label="Coin price"><DraftNumberInput integer min={1} value={r.coinCost} onCommit={(coinCost) => set({ coinCost })} /></Field>
        <Field label={r.kind === 'UPI_CASH' ? 'UPI payout (₹, min 1)' : 'Face value (₹, shown to students)'}><DraftNumberInput min={r.kind === 'UPI_CASH' ? 1 : 0} value={r.valuePaise / 100} onCommit={(rupees) => set({ valuePaise: Math.round(rupees * 100) })} /></Field>
        {r.kind !== 'UPI_CASH' && <Field label="Cost to us per unit (₹)" hint="For margin and ledger; not shown to students"><DraftNumberInput min={0} value={r.costPaise / 100} onCommit={(rupees) => set({ costPaise: Math.round(rupees * 100) })} /></Field>}
        <Field label="Stock (blank = unlimited)" hint={r.kind === 'VOUCHER' ? 'Vouchers with uploaded codes use the codes as stock' : undefined}><Input type="number" min={0} value={r.stock ?? ''} onChange={(e) => set({ stock: e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))) })} /></Field>
        <Field label="Limit per student (blank = none)"><Input type="number" min={1} value={r.perUserLimit ?? ''} onChange={(e) => set({ perUserLimit: e.target.value === '' ? null : Math.max(1, Math.round(Number(e.target.value))) })} /></Field>
        <Field label="Sizes / variants (comma separated)"><CsvInput values={r.variants} onChange={(variants) => set({ variants })} /></Field>
        <Field label="Sort order"><DraftNumberInput integer value={r.sortOrder} onCommit={(sortOrder) => set({ sortOrder })} /></Field>
        <Field label="Image">
          <div className="flex flex-wrap items-center gap-2">
            {r.imageUrl && <img src={resolveMediaUrl(r.imageUrl)} alt="" className="h-12 w-12 rounded-lg object-cover" />}
            <input aria-label="Upload reward image" type="file" accept="image/*" disabled={uploading} onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} className="text-xs" />
            {uploading && <span className="text-xs text-gray-500">Uploading…</span>}
          </div>
          <ErrorBox error={uploadError} />
        </Field>
        <div className="space-y-2 rounded-xl bg-gray-50 p-3">
          <Toggle checked={r.active} onChange={(v) => set({ active: v })} label="Visible in the app" />
          <Toggle checked={r.requiresAddress} onChange={(v) => set({ requiresAddress: v })} label="Needs a delivery address" disabled={r.kind === 'MERCH'} />
          <Toggle checked={r.kind !== 'UPI_CASH' && r.allowPurchasedCoins} onChange={(v) => set({ allowPurchasedCoins: v })} label="Purchased coins can be used" disabled={r.kind === 'UPI_CASH'} />
          <Toggle checked={r.kind !== 'UPI_CASH' && r.autoApprove} onChange={(v) => set({ autoApprove: v })} label="Approve automatically (vouchers with codes deliver instantly)" disabled={r.kind === 'UPI_CASH'} />
        </div>
      </div>
      {r.kind === 'UPI_CASH' && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-800">UPI payouts are cash prizes: they appear only when “Allow cash rewards” (Money model) and “UPI payouts” (Wallet settings) are both on, are paid only from earned coins, only to adult accounts, and always need manual approval. Get legal advice before enabling.</p>}
      <div className="mt-3"><ErrorBox error={m.error} /></div>
      <div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={m.isPending || uploading || !rewardValid} onClick={() => m.mutate()}>Save</Button></div>
    </Modal>
  );
}

function VoucherCodes({ reward, onClose }: { reward: AdminReward; onClose: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const counts = useQuery({ queryKey: ['codes', reward.id], queryFn: () => api<{ free: number; used: number; expired: number }>(`/v1/admin/wallet/rewards/${reward.id}/codes`) });
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l, idx) => Boolean(l) && !(idx === 0 && /^code(?:\s*[,\t]|$)/i.test(l)));
  const invalidDates: number[] = [];
  const parsed = lines
    .map((l, idx) => {
      const [code, pin, expires] = l.split(/[,\t]/).map((x) => x?.trim());
      let expiresAt: string | null = null;
      if (expires) {
        const d = new Date(expires);
        if (Number.isNaN(d.getTime())) {
          invalidDates.push(idx + 1);
          return null;
        }
        expiresAt = d.toISOString();
      }
      return { code, pin: pin || null, expiresAt };
    })
    .filter((c): c is { code: string; pin: string | null; expiresAt: string | null } => Boolean(c && c.code && c.code.length >= 3));
  const add = useMutation({ mutationFn: () => api<{ added: number; duplicates: number }>(`/v1/admin/wallet/rewards/${reward.id}/codes`, { method: 'POST', json: { codes: parsed } }), onSuccess: () => { setText(''); void qc.invalidateQueries({ queryKey: ['codes', reward.id] }); } });
  const clear = useMutation({ mutationFn: () => api(`/v1/admin/wallet/rewards/${reward.id}/codes/unused`, { method: 'DELETE' }), onSuccess: () => void qc.invalidateQueries({ queryKey: ['codes', reward.id] }) });
  return (
    <Modal open onClose={onClose} title={`Voucher codes · ${reward.titleEn}`}>
      <p className="text-sm text-gray-600">{counts.data ? `${counts.data.free} available · ${counts.data.used} issued · ${counts.data.expired} expired` : '…'}</p>
      <Field label="Paste codes (one per line: code, pin, YYYY-MM-DD expiry) or open a CSV" className="mt-3" error={invalidDates.length ? `Invalid expiry date on line(s): ${invalidDates.slice(0, 5).join(', ')}` : undefined}>
        <Textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={'AMZ-1234-5678\nAMZ-2345-6789, 4421, 2027-03-31'} />
      </Field>
      <input aria-label="Import voucher codes CSV" type="file" accept=".csv,.txt" className="mt-2 text-xs" onChange={(e) => e.target.files?.[0]?.text().then(setText)} />
      {add.data && <p className="mt-2 text-sm text-emerald-700">Added {add.data.added}{add.data.duplicates ? `, skipped ${add.data.duplicates} duplicates` : ''}.</p>}
      <div className="mt-2"><ErrorBox error={add.error ?? clear.error} /></div>
      <div className="mt-4 flex flex-wrap justify-between gap-2">
        <Button variant="danger" size="sm" onClick={() => window.confirm(`Remove all ${counts.data?.free ?? 0} unissued codes?`) && clear.mutate()} disabled={!counts.data?.free || clear.isPending}>Remove unissued codes</Button>
        <Button disabled={!parsed.length || invalidDates.length > 0 || add.isPending} onClick={() => add.mutate()}>Add {parsed.length} codes</Button>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------- Coin packs

function Packs() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin-packs'], queryFn: () => api<CoinPackDto[]>('/v1/admin/wallet/packs') });
  const [editing, setEditing] = useState<Partial<CoinPackDto> | null>(null);
  const save = useMutation({
    mutationFn: (p: Partial<CoinPackDto>) => {
      const { id, ...body } = p;
      const json = { ...body, titleHi: body.titleHi || null, badgeEn: body.badgeEn || null, badgeHi: body.badgeHi || null };
      return id ? api(`/v1/admin/wallet/packs/${id}`, { method: 'PUT', json }) : api('/v1/admin/wallet/packs', { method: 'POST', json });
    },
    onSuccess: () => { setEditing(null); void qc.invalidateQueries({ queryKey: ['admin-packs'] }); },
  });
  const packValid = editing ? (editing.titleEn ?? '').trim().length >= 2 && (editing.coins ?? 0) >= 1 && (editing.pricePaise ?? 0) >= 100 : false;
  return (
    <Card title="Coin packs" actions={can('wallet.write') && <Button size="sm" onClick={() => setEditing({ titleEn: '', coins: 500, bonusCoins: 0, pricePaise: 5000, active: true, sortOrder: 0 })}><Plus size={14} /> Add pack</Button>}>
      <p className="mb-3 text-xs text-gray-500">Set the price and coin quantity independently for each pack, such as ₹100 for 90 coins. Manual UPI uses the same pack prices. Change the accounting value per coin in Settings → Wallet.</p>
      <ErrorBox error={q.error} />
      {q.isLoading ? <p role="status" className="text-sm text-gray-600">Loading coin packs…</p> : !q.data?.length ? <Empty>No packs.</Empty> : (
        <Table head={['Pack', 'Coins', 'Bonus', 'Price', 'Per ₹', 'Status', '']}>
          {q.data.map((p) => (
            <tr key={p.id} className={p.active ? '' : 'opacity-50'}>
              <td className="px-3 py-2 text-sm font-semibold">{p.titleEn} {p.badgeEn && <Badge tone="amber">{p.badgeEn}</Badge>}</td>
              <td className="px-3 py-2 tabular-nums">{p.coins}</td>
              <td className="px-3 py-2 tabular-nums">{p.bonusCoins}</td>
              <td className="px-3 py-2 tabular-nums">{formatRupees(p.pricePaise)}</td>
              <td className="px-3 py-2 text-xs text-gray-500">{((p.coins + p.bonusCoins) / (p.pricePaise / 100)).toFixed(1)}</td>
              <td className="px-3 py-2"><Badge tone={p.active ? 'green' : 'gray'}>{p.active ? 'on sale' : 'hidden'}</Badge></td>
              <td className="px-3 py-2">{can('wallet.write') && <Button size="sm" variant="secondary" onClick={() => setEditing(p)}>Edit</Button>}</td>
            </tr>
          ))}
        </Table>
      )}
      {editing && (
        <Modal open onClose={() => setEditing(null)} title={editing.id ? 'Edit pack' : 'New pack'}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name (English)"><Input value={editing.titleEn ?? ''} onChange={(e) => setEditing({ ...editing, titleEn: e.target.value })} /></Field>
            <Field label="Name (Hindi)"><Input className="hindi" value={editing.titleHi ?? ''} onChange={(e) => setEditing({ ...editing, titleHi: e.target.value })} /></Field>
            <Field label="Coins"><DraftNumberInput integer min={1} value={editing.coins ?? 0} onCommit={(coins) => setEditing({ ...editing, coins })} /></Field>
            <Field label="Bonus coins"><DraftNumberInput integer min={0} value={editing.bonusCoins ?? 0} onCommit={(bonusCoins) => setEditing({ ...editing, bonusCoins })} /></Field>
            <Field label="Price (₹, min 1)"><DraftNumberInput min={1} value={(editing.pricePaise ?? 0) / 100} onCommit={(rupees) => setEditing({ ...editing, pricePaise: Math.round(rupees * 100) })} /></Field>
            <Field label="Sort order"><DraftNumberInput integer value={editing.sortOrder ?? 0} onCommit={(sortOrder) => setEditing({ ...editing, sortOrder })} /></Field>
            <Field label="Badge (English)"><Input value={editing.badgeEn ?? ''} onChange={(e) => setEditing({ ...editing, badgeEn: e.target.value })} /></Field>
            <Field label="Badge (Hindi)"><Input className="hindi" value={editing.badgeHi ?? ''} onChange={(e) => setEditing({ ...editing, badgeHi: e.target.value })} /></Field>
          </div>
          <div className="mt-3"><Toggle checked={editing.active ?? true} onChange={(v) => setEditing({ ...editing, active: v })} label="On sale" /></div>
          <div className="mt-3"><ErrorBox error={save.error} /></div>
          <div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button disabled={!packValid || save.isPending} onClick={() => save.mutate(editing)}>Save</Button></div>
        </Modal>
      )}
    </Card>
  );
}

// ------------------------------------------------------------- Student wallets

function UserWallets() {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [userId, setUserId] = useState<string | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);
  const users = useQuery({ queryKey: ['wallet-user-search', debouncedSearch], queryFn: () => api<{ items: { id: string; displayName: string; email: string | null }[] }>(`/v1/admin/users?q=${encodeURIComponent(debouncedSearch)}&pageSize=10`), enabled: debouncedSearch.length >= 2 });
  const showResults = search.trim() === debouncedSearch && debouncedSearch.length >= 2;
  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <Card title="Find a student">
        <div className="relative"><Search size={14} className="pointer-events-none absolute left-3 top-4 text-gray-400" /><Input aria-label="Search student by name or email" className="pl-8" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or email" /></div>
        <ErrorBox error={users.error} />
        <ul className="mt-2 divide-y divide-gray-50">
          {showResults && users.data?.items?.map((u) => (
            <li key={u.id}><button type="button" className={cx('min-h-11 w-full rounded px-2 py-2 text-left text-sm hover:bg-gray-50', userId === u.id && 'font-bold text-brand-700')} onClick={() => setUserId(u.id)}>{u.displayName}<span className="block text-xs text-gray-500">{u.email}</span></button></li>
          ))}
        </ul>
      </Card>
      {userId ? <UserWallet userId={userId} /> : <Empty>Search for a student to see their wallet.</Empty>}
    </div>
  );
}

function UserWallet({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['user-wallet', userId], queryFn: () => api<{ wallet: WalletDto; transactions: WalletTxnDto[]; redemptions: AdminRedemptionDto[] }>(`/v1/admin/wallet/users/${userId}`) });
  const [adj, setAdj] = useState({ bucket: 'EARNED', amount: 0, reason: '', notify: true });
  const adjust = useMutation({
    mutationFn: () => api(`/v1/admin/wallet/users/${userId}/adjust`, { method: 'POST', json: { ...adj, amount: Math.round(adj.amount) } }),
    onSuccess: () => {
      setAdj({ ...adj, amount: 0, reason: '' });
      void qc.invalidateQueries({ queryKey: ['user-wallet', userId] });
      void qc.invalidateQueries({ queryKey: ['wallet-overview'] });
    },
  });
  const [freezeReason, setFreezeReason] = useState('');
  const freeze = useMutation({
    mutationFn: (frozen: boolean) => api(`/v1/admin/wallet/users/${userId}/freeze`, { method: 'POST', json: { frozen, reason: freezeReason || null } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['user-wallet', userId] });
      void qc.invalidateQueries({ queryKey: ['wallet-overview'] });
    },
  });
  const w = q.data?.wallet;
  return (
    <div className="space-y-4">
      <ErrorBox error={q.error} />
      {w && (
        <Card title="Balance" actions={w.frozen ? <Badge tone="red">frozen: {w.frozenReason}</Badge> : null}>
          <div className="grid grid-cols-1 gap-3 text-center sm:grid-cols-3">
            {[['Purchased', w.purchased], ['Earned (withdrawable)', w.earned], ['On hold', w.held]].map(([k, v]) => (
              <div key={k as string} className="rounded-xl bg-gray-50 p-3"><p className="text-xs text-gray-500">{k}</p><p className="text-2xl font-extrabold tabular-nums">{(v as number).toLocaleString('en-IN')}</p></div>
            ))}
          </div>
          {can('wallet.write') && (
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-gray-100 p-3">
                <p className="mb-2 text-sm font-semibold">Credit / debit coins</p>
                <div className="grid grid-cols-2 gap-2">
                  <Select aria-label="Coin bucket" value={adj.bucket} onChange={(e) => setAdj({ ...adj, bucket: e.target.value })}><option value="EARNED">Earned</option><option value="PURCHASED">Purchased</option></Select>
                  <DraftNumberInput integer ariaLabel="Coin adjustment amount" value={adj.amount} onCommit={(amount) => setAdj({ ...adj, amount })} placeholder="+/- coins" />
                </div>
                <Input aria-label="Coin adjustment reason" className="mt-2" value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} placeholder="Reason (shown to student, audited)" />
                <div className="mt-2 flex items-center justify-between"><Toggle checked={adj.notify} onChange={(v) => setAdj({ ...adj, notify: v })} label="Notify" /><Button size="sm" disabled={!adj.amount || adj.reason.trim().length < 5 || adjust.isPending} onClick={() => adjust.mutate()}>Apply</Button></div>
                <div className="mt-2"><ErrorBox error={adjust.error} /></div>
              </div>
              <div className="rounded-xl border border-gray-100 p-3">
                <p className="mb-2 text-sm font-semibold">Freeze wallet</p>
                <p className="mb-2 text-xs text-gray-500">Blocks top-ups and redemptions (e.g. during a fraud review). Balances are kept.</p>
                <Input aria-label="Reason for wallet freeze" value={freezeReason} onChange={(e) => setFreezeReason(e.target.value)} placeholder="Reason" />
                <div className="mt-2"><ErrorBox error={freeze.error} /></div>
                <div className="mt-2 flex justify-end">{w.frozen ? <Button size="sm" variant="secondary" disabled={freeze.isPending} onClick={() => freeze.mutate(false)}>Unfreeze</Button> : <Button size="sm" variant="danger" disabled={freeze.isPending} onClick={() => freeze.mutate(true)}>Freeze</Button>}</div>
              </div>
            </div>
          )}
        </Card>
      )}
      <Card title="Coin history">
        {!q.data?.transactions.length ? <Empty>No coin movements.</Empty> : (
          <Table head={['When', 'Type', 'Purchased', 'Earned', 'Held', 'Memo']}>
            {q.data.transactions.map((t) => (
              <tr key={t.id}>
                <td className="px-3 py-2 text-xs text-gray-500">{fmtDate(t.createdAt)}</td>
                <td className="px-3 py-2 text-xs"><Badge tone="gray">{t.type}</Badge></td>
                {[t.purchasedDelta, t.earnedDelta, t.heldDelta].map((d, i) => <td key={i} className={cx('px-3 py-2 text-xs tabular-nums', d > 0 ? 'text-emerald-700' : d < 0 ? 'text-red-700' : 'text-gray-400')}>{d > 0 ? `+${d}` : d || '·'}</td>)}
                <td className="px-3 py-2 text-xs">{t.memo}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}

function ReferralsView() {
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['admin-referral-stats'],
    queryFn: () => api<{
      totalReferralUsers: number;
      totalCommissionsPaid: number;
      totalCoinsPaid: number;
      totalPaisePaid: number;
      topReferrers: {
        userId: string;
        name: string;
        email: string | null;
        totalCoins: number;
        totalPaise: number;
        commissionsCount: number;
      }[];
    }>('/v1/referral/admin/stats'),
  });

  if (error || isLoading) return <QueryNotice error={error} onRetry={() => void refetch()} loadingLabel="Loading referral metrics…" />;
  if (!data) return null;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-4">
        <Card><p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Total Referrals</p><p className="mt-2 text-2xl font-extrabold">{data.totalReferralUsers.toLocaleString('en-IN')}</p></Card>
        <Card><p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Commissions Paid</p><p className="mt-2 text-2xl font-extrabold">{data.totalCommissionsPaid.toLocaleString('en-IN')}</p></Card>
        <Card><p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Coins Distributed</p><p className="mt-2 text-2xl font-extrabold text-amber-700">{data.totalCoinsPaid.toLocaleString('en-IN')}</p></Card>
        <Card><p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Rupee Value</p><p className="mt-2 text-2xl font-extrabold text-emerald-700">{formatRupees(data.totalPaisePaid)}</p></Card>
      </div>

      <Card title="Top Referrers" actions={<Link to="/settings#referral.settings" className="inline-flex min-h-11 items-center rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:bg-gray-50">Configure 3-Tier Rates</Link>}>
        {!data.topReferrers.length ? <Empty>No referral commissions paid yet.</Empty> : (
          <Table head={['Rank', 'Student', 'Email', 'Commissions', 'Coins Earned', 'Rupee Equivalent']}>
            {data.topReferrers.map((r, i) => (
              <tr key={r.userId}>
                <td className="px-3 py-2 text-xs font-bold text-gray-500">#{i + 1}</td>
                <td className="px-3 py-2 text-sm font-semibold">{r.name}</td>
                <td className="px-3 py-2 text-xs text-gray-500">{r.email ?? '—'}</td>
                <td className="px-3 py-2 text-xs tabular-nums">{r.commissionsCount}</td>
                <td className="px-3 py-2 text-xs font-bold text-amber-700 tabular-nums">+{r.totalCoins.toLocaleString('en-IN')}</td>
                <td className="px-3 py-2 text-xs font-bold text-emerald-700 tabular-nums">{formatRupees(r.totalPaise)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
