import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatRupees,
  paiseToCoins,
  storeDiscountEventSchema,
  type StoreDiscountEventInput,
  type StoreDiscountScopeType,
  type StoreDiscountValueType,
} from '@testwise/shared';
import { ArrowDown, ArrowLeft, ArrowUp, Check, Pause, Pencil, Play, Plus, Tag, Trash2, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  Badge,
  Button,
  Card,
  cx,
  Empty,
  ErrorBox,
  Field,
  fmtDate,
  fromLocalInput,
  Input,
  Modal,
  PageHeader,
  QueryNotice,
  Select,
  statusTone,
  TabBar,
  Table,
  Textarea,
  Toggle,
  toLocalInput,
} from '../components/ui';
import { api, can, resolveMediaUrl } from '../lib/api';
import { useTaxonomy, type Exam } from '../lib/hooks';
import { BannerForm, BannerList, type Banner } from './Cms';

interface SeriesRow {
  id: string;
  slug: string;
  titleEn: string;
  subtitleEn?: string | null;
  status: string;
  pricePaise: number;
  mrpPaise: number | null;
  color: string;
  featured: boolean;
  exam: { nameEn: string } | null;
  _count: { tests: number; enrollments: number; reviews?: number };
}

interface Coupon {
  id: string;
  code: string;
  descriptionEn: string | null;
  percentOff: number | null;
  amountOffPaise: number | null;
  maxUses: number | null;
  usedCount: number;
  appliesTo: string;
  startsAt: string | null;
  endsAt: string | null;
  active: boolean;
}

interface StoreSectionRow {
  key: string;
  titleEn: string;
  titleHi: string | null;
  subtitleEn: string | null;
  subtitleHi: string | null;
  layoutVariant: 'CAROUSEL' | 'GRID_2COL' | 'HORIZONTAL_LIST' | 'DEAL_GRID' | 'EXAM_GRID' | 'CATALOG';
  maxItems: number;
  enabled: boolean;
  sortOrder: number;
}

interface StoreCollectionRow {
  id: string;
  slug: string;
  titleEn: string;
  titleHi: string | null;
  subtitleEn: string | null;
  subtitleHi: string | null;
  badgeEn: string | null;
  badgeHi: string | null;
  accentColor: string;
  ruleType: 'CURATED' | 'EXAM' | 'SUBJECT' | 'TEST_KIND' | 'FREE' | 'OFFERS';
  examId: string | null;
  subjectId: string | null;
  testKind: string | null;
  layoutVariant: 'CAROUSEL' | 'GRID_2COL' | 'HORIZONTAL_LIST' | 'DEAL_GRID';
  maxItems: number;
  active: boolean;
  sortOrder: number;
  startsAt: string | null;
  endsAt: string | null;
  items: { seriesId: string; sortOrder: number; series?: { id: string; titleEn: string; slug: string } }[];
}

interface StoreDiscountEventRow {
  id: string;
  slug: string;
  titleEn: string;
  titleHi: string | null;
  subtitleEn: string | null;
  subtitleHi: string | null;
  badgeEn: string | null;
  badgeHi: string | null;
  accentColor: string;
  bannerImageUrl: string | null;
  scopeType: StoreDiscountScopeType;
  examId: string | null;
  exam?: { id: string; nameEn: string } | null;
  discountType: StoreDiscountValueType;
  percentOff: number | null;
  amountOffPaise: number | null;
  stackWithCoupon: boolean;
  priority: number;
  active: boolean;
  startsAt: string;
  endsAt: string;
  items?: { seriesId: string; series?: { id: string; titleEn: string; slug: string } }[];
  seriesIds?: string[];
}

type DiscountEventStatus = 'Live' | 'Scheduled' | 'Paused' | 'Ended';

const ACCENT_PRESETS: readonly { name: string; hex: string }[] = [
  { name: 'Amber Gold', hex: '#F59E0B' },
  { name: 'Saffron Orange', hex: '#EA580C' },
  { name: 'Crimson Rose', hex: '#E11D48' },
  { name: 'Royal Indigo', hex: '#4F46E5' },
  { name: 'Emerald Green', hex: '#059669' },
  { name: 'Ocean Sky', hex: '#0284C7' },
  { name: 'Violet Plum', hex: '#7C3AED' },
  { name: 'Deep Slate', hex: '#0F172A' },
];

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const SLUG_RE = /^[a-z0-9-]+$/;

/** Compute WCAG relative luminance to decide whether dark ink has >= 4.5:1 contrast on an accent swatch. */
function isLightHex(hex?: string | null): boolean {
  if (!hex || !HEX_COLOR_RE.test(hex)) return false;
  const toLin = (slice: string) => {
    const c = parseInt(slice, 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * toLin(hex.slice(1, 3)) + 0.7152 * toLin(hex.slice(3, 5)) + 0.0722 * toLin(hex.slice(5, 7));
  return lum > 0.179;
}

function slugifyText(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function normalizeDiscountEventList(res: StoreDiscountEventRow[] | { items: StoreDiscountEventRow[] } | undefined): StoreDiscountEventRow[] {
  if (!res) return [];
  return Array.isArray(res) ? res : res.items ?? [];
}

function getDiscountEventSeriesIds(ev: Partial<StoreDiscountEventRow>): string[] {
  if (Array.isArray(ev.seriesIds)) return ev.seriesIds;
  return (ev.items ?? []).map((item) => item.seriesId);
}

/** Derive live lifecycle badge from active flag and start/end schedule timestamps. */
function getDiscountEventStatus(
  ev: Pick<StoreDiscountEventRow, 'active' | 'startsAt' | 'endsAt'>,
  nowMs = Date.now(),
): { label: DiscountEventStatus; tone: 'green' | 'blue' | 'amber' | 'gray' } {
  if (!ev.active) return { label: 'Paused', tone: 'amber' };
  const startsMs = Date.parse(ev.startsAt);
  const endsMs = Date.parse(ev.endsAt);
  if (Number.isFinite(endsMs) && nowMs >= endsMs) return { label: 'Ended', tone: 'gray' };
  if (Number.isFinite(startsMs) && nowMs < startsMs) return { label: 'Scheduled', tone: 'blue' };
  return { label: 'Live', tone: 'green' };
}

function formatDiscountLabel(discountType: StoreDiscountValueType, percentOff: number | null | undefined, amountOffPaise: number | null | undefined): string {
  if (discountType === 'PERCENT') return `${percentOff ?? 0}% OFF`;
  return `${formatRupees(amountOffPaise ?? 0)} OFF`;
}

function formatDiscountScopeLabel(ev: StoreDiscountEventRow, examById: Map<string, string>): string {
  if (ev.scopeType === 'ALL') return 'All paid series';
  if (ev.scopeType === 'EXAM') {
    const examName = ev.exam?.nameEn ?? (ev.examId ? examById.get(ev.examId) : undefined);
    return examName ? `Exam: ${examName}` : 'Exam-scoped';
  }
  const count = getDiscountEventSeriesIds(ev).length;
  return `${count} selected series`;
}

function toDiscountEventPayload(ev: StoreDiscountEventRow, active: boolean): StoreDiscountEventInput {
  return {
    slug: ev.slug,
    titleEn: ev.titleEn,
    titleHi: ev.titleHi ?? null,
    subtitleEn: ev.subtitleEn ?? null,
    subtitleHi: ev.subtitleHi ?? null,
    badgeEn: ev.badgeEn ?? null,
    badgeHi: ev.badgeHi ?? null,
    accentColor: HEX_COLOR_RE.test(ev.accentColor) ? ev.accentColor : '#F59E0B',
    bannerImageUrl: ev.bannerImageUrl ?? null,
    scopeType: ev.scopeType,
    examId: ev.scopeType === 'EXAM' ? ev.examId ?? null : null,
    discountType: ev.discountType,
    percentOff: ev.discountType === 'PERCENT' ? ev.percentOff ?? 10 : null,
    amountOffPaise: ev.discountType === 'FLAT_PAISE' ? ev.amountOffPaise ?? 100 : null,
    stackWithCoupon: !!ev.stackWithCoupon,
    priority: ev.priority ?? 0,
    active,
    startsAt: new Date(ev.startsAt).toISOString(),
    endsAt: new Date(ev.endsAt).toISOString(),
    seriesIds: ev.scopeType === 'SELECTED' ? getDiscountEventSeriesIds(ev) : [],
  };
}

function createDefaultDiscountEvent(): Partial<StoreDiscountEventRow> {
  const now = Date.now();
  return {
    accentColor: '#F59E0B',
    scopeType: 'ALL',
    discountType: 'PERCENT',
    stackWithCoupon: false,
    priority: 0,
    active: true,
    startsAt: new Date(now).toISOString(),
    endsAt: new Date(now + 3 * 86_400_000).toISOString(),
    items: [],
    seriesIds: [],
  };
}

const SECTION_HINTS: Record<string, string> = {
  STORE_PROMOS: 'Active promotional carousel banners with placement STORE_CAROUSEL',
  SHOP_BY_EXAM: 'Dynamic exam tiles ordered by learner exam target & live series count',
  RECENTLY_VIEWED: 'Shown when the student has opened one or more test series',
  RECOMMENDED: 'Explainable picks based on exam goals, weak subjects, and sample access',
  BEST_OFFERS: 'Genuine MRP discounts and active coupon deals',
  WITHIN_BALANCE: 'Non-owned paid series affordable with current wallet coins',
  TRENDING: 'Ranked by recent enrollments & active student interest',
  FREE_PRACTICE: 'Free series and paid packs with free preview tests',
  NEW_RELEASES: 'Chronologically ordered by publishing date',
  CUSTOM_COLLECTIONS: 'Curated & rule-based collections configured in the Collections tab',
  SUBJECT_PATHWAYS: 'Auto-derived multi-series study pathways by test kind and subject',
  BROWSE_ALL: 'Full searchable/filterable catalog grid',
};

const seriesTone = (s: string) => statusTone(s === 'PUBLISHED' ? 'APPROVED' : s === 'ARCHIVED' ? 'RETIRED' : 'DRAFT');

export function StorePage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<'series' | 'collections' | 'discount-events' | 'merchandising' | 'coupons'>('series');
  const writableStore = can('store.write');
  const writableCms = can('cms.write');
  const canReadCoupons = can('finance.read');
  const canReadConfig = can('config.read');

  const series = useQuery({ queryKey: ['admin-series'], queryFn: () => api<SeriesRow[]>('/v1/admin/store/series') });
  const coupons = useQuery({ queryKey: ['coupons'], queryFn: () => api<Coupon[]>('/v1/admin/store/coupons'), enabled: tab === 'coupons' && canReadCoupons });
  const collections = useQuery({ queryKey: ['store-collections'], queryFn: () => api<StoreCollectionRow[]>('/v1/admin/store/collections'), enabled: tab === 'collections' });
  const discountEventsQ = useQuery({
    queryKey: ['store-discount-events'],
    queryFn: async () => normalizeDiscountEventList(await api<StoreDiscountEventRow[] | { items: StoreDiscountEventRow[] }>('/v1/admin/store/discount-events')),
    enabled: tab === 'discount-events',
  });
  const sectionsQ = useQuery({ queryKey: ['store-sections'], queryFn: () => api<StoreSectionRow[]>('/v1/admin/store/sections'), enabled: tab === 'merchandising' });
  const banners = useQuery({ queryKey: ['banners'], queryFn: () => api<Banner[]>('/v1/admin/cms/banners'), enabled: tab === 'merchandising' });

  const [editingCoupon, setEditingCoupon] = useState<Partial<Coupon> | null>(null);
  const [editingCollection, setEditingCollection] = useState<Partial<StoreCollectionRow> | null>(null);
  const [editingDiscountEvent, setEditingDiscountEvent] = useState<Partial<StoreDiscountEventRow> | null>(null);
  const [editingBanner, setEditingBanner] = useState<Partial<Banner> | null>(null);
  const [sections, setSections] = useState<StoreSectionRow[]>([]);

  const { data: tax } = useTaxonomy(tab === 'discount-events' || !!editingDiscountEvent);
  const configQ = useQuery({
    queryKey: ['config'],
    queryFn: () => api<{ key: string; value?: Record<string, unknown> }[]>('/v1/admin/config'),
    enabled: canReadConfig && (tab === 'discount-events' || !!editingDiscountEvent),
    staleTime: 60_000,
  });
  const rawCoinValuePaise = configQ.data?.find((c) => c.key === 'wallet.settings')?.value?.coinValuePaise;
  const coinValuePaise = typeof rawCoinValuePaise === 'number' && rawCoinValuePaise > 0 ? rawCoinValuePaise : 10;

  useEffect(() => {
    if (!sectionsQ.data) return;
    setSections(sectionsQ.data);
  }, [sectionsQ.data]);

  const saveSections = useMutation({
    mutationFn: () =>
      api<StoreSectionRow[]>('/v1/admin/store/sections', {
        method: 'PUT',
        json: {
          sections: sections.map((s, idx) => ({
            ...s,
            titleHi: s.titleHi?.trim() || null,
            subtitleEn: s.subtitleEn?.trim() || null,
            subtitleHi: s.subtitleHi?.trim() || null,
            maxItems: Math.max(1, Math.min(40, Math.round(Number(s.maxItems) || 8))),
            sortOrder: idx,
          })),
        },
      }),
    onSuccess: (next) => {
      setSections(next);
      void qc.invalidateQueries({ queryKey: ['store-sections'] });
    },
  });

  const delCollection = useMutation({
    mutationFn: (id: string) => api(`/v1/admin/store/collections/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['store-collections'] }),
  });

  const toggleDiscountEvent = useMutation({
    mutationFn: (ev: StoreDiscountEventRow) =>
      api(`/v1/admin/store/discount-events/${ev.id}`, {
        method: 'PUT',
        json: toDiscountEventPayload(ev, !ev.active),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['store-discount-events'] }),
  });

  const delDiscountEvent = useMutation({
    mutationFn: (id: string) => api(`/v1/admin/store/discount-events/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['store-discount-events'] }),
  });

  const delBanner = useMutation({
    mutationFn: (id: string) => api(`/v1/admin/cms/banners/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['banners'] }),
  });

  const moveSection = (i: number, d: -1 | 1) => {
    const next = [...sections];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setSections(next);
  };

  const sectionsDirty = JSON.stringify(sections) !== JSON.stringify(sectionsQ.data ?? []);
  const storeBanners = (banners.data ?? []).filter((b) => b.placement === 'STORE_CAROUSEL');

  return (
    <>
      <PageHeader
        title="Practice Store & Merchandising"
        subtitle="Manage test series, curated collections, limited-time discount events, marketplace layout sections, promotional banners and coupons."
        actions={
          tab === 'series' && writableStore ? (
            <Link to="/store/series/new" className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-ink hover:bg-brand-600">
              <Plus size={16} /> New series
            </Link>
          ) : tab === 'collections' && writableStore ? (
            <Button onClick={() => setEditingCollection({ ruleType: 'CURATED', layoutVariant: 'CAROUSEL', maxItems: 8, active: true, sortOrder: collections.data?.length ?? 0, accentColor: '#F59E0B', items: [] })}>
              <Plus size={16} /> New collection
            </Button>
          ) : tab === 'discount-events' && writableStore ? (
            <Button onClick={() => setEditingDiscountEvent(createDefaultDiscountEvent())}>
              <Plus size={16} /> New discount event
            </Button>
          ) : tab === 'coupons' && writableStore && canReadCoupons ? (
            <Button onClick={() => setEditingCoupon({ appliesTo: 'SERIES', active: true })}>
              <Plus size={16} /> New coupon
            </Button>
          ) : undefined
        }
      />
      <TabBar
        label="Store sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'series', label: 'Test series' },
          { id: 'collections', label: 'Collections' },
          { id: 'discount-events', label: 'Discount events' },
          { id: 'merchandising', label: 'Merchandising' },
          { id: 'coupons', label: 'Coupons' },
        ]}
      />

      {tab === 'series' ? (
        series.error || series.isLoading ? (
          <QueryNotice error={series.error} onRetry={() => void series.refetch()} loadingLabel="Loading test series…" />
        ) : !series.data?.length ? <Empty>No test series yet.</Empty> : (
          <Table head={['Series', 'Status', 'Price', 'Tests', 'Enrolled', 'Reviews']}>
            {series.data.map((s) => (
              <tr key={s.id} className="hover:bg-gray-50">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <span className="h-9 w-9 shrink-0 rounded-xl" style={{ background: s.color }} />
                    <div>
                      <Link to={`/store/series/${s.id}`} className="font-semibold hover:underline">{s.titleEn}</Link>{' '}
                      {s.featured && <Badge tone="amber">featured</Badge>}
                      <p className="text-xs text-gray-500">{s.exam?.nameEn ?? 'All exams'} · /{s.slug}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3"><Badge tone={seriesTone(s.status)}>{s.status}</Badge></td>
                <td className="px-4 py-3 text-xs">{s.pricePaise ? formatRupees(s.pricePaise) : 'Free'}{s.mrpPaise ? <span className="ml-1 text-gray-500 line-through">{formatRupees(s.mrpPaise)}</span> : null}</td>
                <td className="px-4 py-3 text-xs tabular-nums">{s._count.tests}</td>
                <td className="px-4 py-3 text-xs tabular-nums">{s._count.enrollments}</td>
                <td className="px-4 py-3 text-xs tabular-nums">{s._count.reviews ?? 0}</td>
              </tr>
            ))}
          </Table>
        )
      ) : tab === 'collections' ? (
        collections.error || collections.isLoading ? (
          <QueryNotice error={collections.error} onRetry={() => void collections.refetch()} loadingLabel="Loading collections…" />
        ) : !collections.data?.length ? (
          <Empty>No store collections yet. Create curated or rule-based study collections to feature in Practice Store.</Empty>
        ) : (
          <Table head={['Collection', 'Rule', 'Layout', 'Items', 'Status', '']}>
            {collections.data.map((c) => (
              <tr key={c.id} className="hover:bg-gray-50">
                <td className="px-4 py-3">
                  <p className="font-semibold">{c.titleEn}</p>
                  <p className="text-xs text-gray-500">/{c.slug}{c.subtitleEn ? ` · ${c.subtitleEn}` : ''}</p>
                </td>
                <td className="px-4 py-3 text-xs"><Badge tone="indigo">{c.ruleType}</Badge></td>
                <td className="px-4 py-3 text-xs">{c.layoutVariant} (max {c.maxItems})</td>
                <td className="px-4 py-3 text-xs tabular-nums">{c.ruleType === 'CURATED' ? c.items.length : 'Dynamic'}</td>
                <td className="px-4 py-3"><Badge tone={c.active ? 'green' : 'gray'}>{c.active ? 'Active' : 'Off'}</Badge></td>
                <td className="px-4 py-3 text-right">
                  {writableStore && (
                    <div className="inline-flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setEditingCollection(c)} aria-label={`Edit collection ${c.titleEn}`}><Pencil size={14} /></Button>
                      <Button size="sm" variant="ghost" onClick={() => window.confirm(`Delete “${c.titleEn}”?`) && delCollection.mutate(c.id)} className="text-red-700" aria-label={`Delete collection ${c.titleEn}`}><Trash2 size={14} /></Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )
      ) : tab === 'discount-events' ? (
        <DiscountEventsTab
          events={discountEventsQ.data}
          isLoading={discountEventsQ.isLoading}
          error={discountEventsQ.error}
          onRetry={() => void discountEventsQ.refetch()}
          writable={writableStore}
          exams={tax?.exams ?? []}
          onCreate={() => setEditingDiscountEvent(createDefaultDiscountEvent())}
          onEdit={(ev) => setEditingDiscountEvent(ev)}
          onToggleActive={(ev) => toggleDiscountEvent.mutate(ev)}
          togglingId={toggleDiscountEvent.isPending ? toggleDiscountEvent.variables?.id ?? null : null}
          onDelete={(id) => delDiscountEvent.mutate(id)}
          deletingId={delDiscountEvent.isPending ? delDiscountEvent.variables ?? null : null}
          actionError={toggleDiscountEvent.error ?? delDiscountEvent.error}
        />
      ) : tab === 'merchandising' ? (
        <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
          <Card title="Marketplace section orchestration">
            {sectionsQ.error || sectionsQ.isLoading ? (
              <QueryNotice error={sectionsQ.error} onRetry={() => void sectionsQ.refetch()} loadingLabel="Loading sections…" />
            ) : (
              <ul className="space-y-3">
                {sections.map((s, i) => (
                  <li key={s.key} className="rounded-xl border border-gray-100 p-3">
                    <div className="flex flex-wrap items-start gap-2">
                      <div className="flex flex-col gap-1">
                        <button type="button" disabled={!writableStore || i === 0} onClick={() => moveSection(i, -1)} className="flex min-h-8 min-w-8 items-center justify-center rounded text-gray-500 hover:bg-gray-100 disabled:opacity-25" aria-label={`Move ${s.titleEn} up`}><ArrowUp size={14} /></button>
                        <button type="button" disabled={!writableStore || i === sections.length - 1} onClick={() => moveSection(i, 1)} className="flex min-h-8 min-w-8 items-center justify-center rounded text-gray-500 hover:bg-gray-100 disabled:opacity-25" aria-label={`Move ${s.titleEn} down`}><ArrowDown size={14} /></button>
                      </div>
                      <div className="min-w-[200px] flex-1 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-gray-500">{s.key}</span>
                          <Toggle checked={s.enabled} ariaLabel={`Enable ${s.titleEn}`} disabled={!writableStore} onChange={(v) => setSections(sections.map((x) => (x.key === s.key ? { ...x, enabled: v } : x)))} />
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <Input aria-label={`${s.key} English title`} value={s.titleEn} disabled={!writableStore} placeholder="Title (EN)" onChange={(e) => setSections(sections.map((x) => (x.key === s.key ? { ...x, titleEn: e.target.value } : x)))} />
                          <Input aria-label={`${s.key} Hindi title`} className="hindi" value={s.titleHi ?? ''} disabled={!writableStore} placeholder="शीर्षक (HI)" onChange={(e) => setSections(sections.map((x) => (x.key === s.key ? { ...x, titleHi: e.target.value } : x)))} />
                          <Input aria-label={`${s.key} Subtitle EN`} value={s.subtitleEn ?? ''} disabled={!writableStore} placeholder="Subtitle (EN)" onChange={(e) => setSections(sections.map((x) => (x.key === s.key ? { ...x, subtitleEn: e.target.value } : x)))} />
                          <div className="flex gap-2">
                            <Select aria-label={`${s.key} layout`} value={s.layoutVariant} disabled={!writableStore} onChange={(e) => setSections(sections.map((x) => (x.key === s.key ? { ...x, layoutVariant: e.target.value as StoreSectionRow['layoutVariant'] } : x)))}>
                              <option value="CAROUSEL">Carousel</option>
                              <option value="HORIZONTAL_LIST">Compact list</option>
                              <option value="DEAL_GRID">Deal grid</option>
                              <option value="GRID_2COL">2-col grid</option>
                              <option value="EXAM_GRID">Exam grid</option>
                              <option value="CATALOG">Full catalog</option>
                            </Select>
                            <Input aria-label={`${s.key} max items`} type="number" min={1} max={40} className="w-20" value={String(s.maxItems)} disabled={!writableStore} onChange={(e) => setSections(sections.map((x) => (x.key === s.key ? { ...x, maxItems: Number(e.target.value) || 8 } : x)))} />
                          </div>
                        </div>
                        <p className="text-xs text-gray-500">{SECTION_HINTS[s.key] ?? ''}</p>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3"><ErrorBox error={saveSections.error} /></div>
            {writableStore && (
              <Button className="mt-3" disabled={!sectionsDirty || saveSections.isPending} onClick={() => saveSections.mutate()}>
                {saveSections.isPending ? 'Saving…' : 'Save section order'}
              </Button>
            )}
          </Card>

          <Card
            title="Store promotional banners"
            actions={writableCms && (
              <Button size="sm" onClick={() => setEditingBanner({ placement: 'STORE_CAROUSEL', color: '#FFFBEB', linkType: 'SERIES', active: true, sortOrder: storeBanners.length })}>
                <Plus size={14} /> Store banner
              </Button>
            )}
          >
            <p className="mb-4 text-sm text-gray-600">Create, edit, upload banner artwork, and toggle promotional slides shown in the Practice Store carousel.</p>
            {!writableCms && (
              <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Editing Store promotional banners requires <span className="font-mono">cms.write</span> permission.
              </p>
            )}
            {banners.error || banners.isLoading ? (
              <QueryNotice error={banners.error} onRetry={() => void banners.refetch()} loadingLabel="Loading banners…" />
            ) : (
              <BannerList
                items={storeBanners}
                empty="No active Store promo banners yet."
                onEdit={writableCms ? setEditingBanner : undefined}
                onDelete={writableCms ? (bid) => delBanner.mutate(bid) : undefined}
                deleting={delBanner.isPending}
              />
            )}
          </Card>
        </div>
      ) : !canReadCoupons ? (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          Viewing and managing coupons requires <span className="font-mono">finance.read</span> permission.
        </div>
      ) : coupons.error || coupons.isLoading ? (
        <QueryNotice error={coupons.error} onRetry={() => void coupons.refetch()} loadingLabel="Loading coupons…" />
      ) : !coupons.data?.length ? <Empty>No coupons yet.</Empty> : (
        <Table head={['Code', 'Discount', 'Applies to', 'Used', 'Valid', 'Status', '']}>
          {coupons.data.map((c) => (
            <tr key={c.id}>
              <td className="px-4 py-3 font-mono font-bold">{c.code}<p className="font-sans text-xs font-normal text-gray-500">{c.descriptionEn}</p></td>
              <td className="px-4 py-3 text-sm">{c.percentOff ? `${c.percentOff}%` : formatRupees(c.amountOffPaise ?? 0)}</td>
              <td className="px-4 py-3 text-xs">{c.appliesTo}</td>
              <td className="px-4 py-3 text-xs tabular-nums">{c.usedCount}{c.maxUses ? ` / ${c.maxUses}` : ''}</td>
              <td className="px-4 py-3 text-xs text-gray-500">{c.startsAt ? fmtDate(c.startsAt) : 'now'} → {c.endsAt ? fmtDate(c.endsAt) : 'no end'}</td>
              <td className="px-4 py-3"><Badge tone={c.active ? 'green' : 'gray'}>{c.active ? 'active' : 'off'}</Badge></td>
              <td className="px-4 py-3 text-right">{writableStore && <Button size="sm" variant="ghost" onClick={() => setEditingCoupon(c)} aria-label={`Edit coupon ${c.code}`}><Pencil size={14} /></Button>}</td>
            </tr>
          ))}
        </Table>
      )}

      {editingCoupon && <CouponForm initial={editingCoupon} onClose={() => setEditingCoupon(null)} />}
      {editingCollection && <CollectionForm initial={editingCollection} series={series.data ?? []} onClose={() => setEditingCollection(null)} />}
      {editingDiscountEvent && (
        <DiscountEventForm
          initial={editingDiscountEvent}
          exams={tax?.exams ?? []}
          series={series.data ?? []}
          coinValuePaise={coinValuePaise}
          onClose={() => setEditingDiscountEvent(null)}
        />
      )}
      {editingBanner && <BannerForm initial={editingBanner} onClose={() => setEditingBanner(null)} />}
    </>
  );
}

/** Daylight-polished management view for limited-time test series discount events. */
function DiscountEventsTab({
  events,
  isLoading,
  error,
  onRetry,
  writable,
  exams,
  onCreate,
  onEdit,
  onToggleActive,
  togglingId,
  onDelete,
  deletingId,
  actionError,
}: {
  events: StoreDiscountEventRow[] | undefined;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  writable: boolean;
  exams: Exam[];
  onCreate: () => void;
  onEdit: (ev: StoreDiscountEventRow) => void;
  onToggleActive: (ev: StoreDiscountEventRow) => void;
  togglingId: string | null;
  onDelete: (id: string) => void;
  deletingId: string | null;
  actionError: unknown;
}) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | DiscountEventStatus>('ALL');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const examById = useMemo(() => new Map(exams.map((ex) => [ex.id, ex.nameEn])), [exams]);

  const enriched = useMemo(
    () => (events ?? []).map((ev) => ({ ev, status: getDiscountEventStatus(ev, nowMs) })),
    [events, nowMs],
  );

  const counts = useMemo(() => {
    const c: Record<'ALL' | DiscountEventStatus, number> = { ALL: enriched.length, Live: 0, Scheduled: 0, Paused: 0, Ended: 0 };
    for (const row of enriched) c[row.status.label] += 1;
    return c;
  }, [enriched]);

  const visible = useMemo(
    () => (statusFilter === 'ALL' ? enriched : enriched.filter((row) => row.status.label === statusFilter)),
    [enriched, statusFilter],
  );

  if (error || isLoading) {
    return <QueryNotice error={error} onRetry={onRetry} loadingLabel="Loading discount events…" />;
  }

  if (!enriched.length) {
    return (
      <Empty>
        <div className="mx-auto flex max-w-md flex-col items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
            <Tag size={20} aria-hidden="true" />
          </span>
          <p className="text-sm font-medium text-slate-700">
            No limited-time discount events yet. Launch a flash sale, exam promo, or bundle markdown across paid test series.
          </p>
          {writable && (
            <Button size="sm" onClick={onCreate}>
              <Plus size={15} /> New discount event
            </Button>
          )}
        </div>
      </Empty>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter discount events by status">
          {(['ALL', 'Live', 'Scheduled', 'Paused', 'Ended'] as const).map((key) => {
            const active = statusFilter === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(key)}
                className={cx(
                  'inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors',
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80',
                )}
              >
                <span>{key === 'ALL' ? 'All events' : key}</span>
                <span className={cx('rounded-full px-1.5 py-0.5 text-[11px] tabular-nums', active ? 'bg-white/20 text-white' : 'bg-white text-slate-600')}>
                  {counts[key]}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-xs text-slate-500">Higher priority wins when multiple live events match the same series.</p>
      </div>

      <ErrorBox error={actionError} />

      {!visible.length ? (
        <Empty>No discount events match the “{statusFilter}” filter.</Empty>
      ) : (
        <div className="space-y-3">
          {visible.map(({ ev, status }) => {
            const mediaSrc = resolveMediaUrl(ev.bannerImageUrl);
            const discountText = formatDiscountLabel(ev.discountType, ev.percentOff, ev.amountOffPaise);
            const scopeText = formatDiscountScopeLabel(ev, examById);
            const lightAccent = isLightHex(ev.accentColor);
            const isToggling = togglingId === ev.id;
            const isDeleting = deletingId === ev.id;

            return (
              <article
                key={ev.id}
                className="flex flex-col gap-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition-shadow hover:shadow-sm md:flex-row md:items-center"
              >
                <div
                  className="relative h-24 w-full shrink-0 overflow-hidden rounded-xl border border-slate-200/80 md:w-44"
                  style={{ backgroundColor: ev.accentColor, forcedColorAdjust: 'none' }}
                >
                  {mediaSrc ? (
                    <img
                      src={mediaSrc}
                      alt={`${ev.titleEn} banner`}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div
                      className="flex h-full w-full flex-col justify-between p-3"
                      style={{ color: lightAccent ? '#0F172A' : '#FFFFFF' }}
                    >
                      <span
                        className="inline-flex w-fit rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                        style={{ backgroundColor: lightAccent ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.2)' }}
                      >
                        {ev.badgeEn || 'Offer'}
                      </span>
                      <span className="text-lg font-extrabold tracking-tight">{discountText}</span>
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-slate-900">{ev.titleEn}</h3>
                    {ev.titleHi && <span className="hindi text-sm font-medium text-slate-600">{ev.titleHi}</span>}
                    <Badge tone={status.tone}>{status.label}</Badge>
                    <Badge tone="amber">{discountText}</Badge>
                    {ev.badgeEn && <Badge tone="violet">{ev.badgeEn}</Badge>}
                  </div>

                  {ev.subtitleEn && <p className="text-sm text-slate-600">{ev.subtitleEn}</p>}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                    <span className="font-mono text-slate-500">/{ev.slug}</span>
                    <span className="font-medium text-slate-800">{scopeText}</span>
                    <span className="tabular-nums">{fmtDate(ev.startsAt)} → {fmtDate(ev.endsAt)}</span>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700 tabular-nums">
                      Priority {ev.priority}
                    </span>
                    <Badge tone={ev.stackWithCoupon ? 'indigo' : 'gray'}>
                      {ev.stackWithCoupon ? 'Stacks with coupon' : 'No coupon stacking'}
                    </Badge>
                  </div>
                </div>

                {writable && (
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3 md:border-t-0 md:pt-0">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={isToggling || isDeleting}
                      onClick={() => onToggleActive(ev)}
                      aria-label={ev.active ? `Pause ${ev.titleEn}` : `Activate ${ev.titleEn}`}
                    >
                      {ev.active ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                      {isToggling ? 'Updating…' : ev.active ? 'Pause' : 'Activate'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isToggling || isDeleting}
                      onClick={() => onEdit(ev)}
                      aria-label={`Edit discount event ${ev.titleEn}`}
                    >
                      <Pencil size={15} aria-hidden="true" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-red-700 hover:bg-red-50"
                      disabled={isToggling || isDeleting}
                      onClick={() => window.confirm(`Delete discount event “${ev.titleEn}”?`) && onDelete(ev.id)}
                      aria-label={`Delete discount event ${ev.titleEn}`}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

type DiscountEventFieldKey =
  | 'titleEn'
  | 'titleHi'
  | 'slug'
  | 'subtitleEn'
  | 'subtitleHi'
  | 'badgeEn'
  | 'badgeHi'
  | 'accentColor'
  | 'bannerImageUrl'
  | 'discountValue'
  | 'examId'
  | 'seriesIds'
  | 'startsAt'
  | 'endsAt'
  | 'priority';

interface DiscountEventDraft {
  slug: string;
  titleEn: string;
  titleHi: string;
  subtitleEn: string;
  subtitleHi: string;
  badgeEn: string;
  badgeHi: string;
  accentColor: string;
  bannerImageUrl: string;
  scopeType: StoreDiscountScopeType;
  examId: string;
  discountType: StoreDiscountValueType;
  percentOff: string;
  amountOffRupees: string;
  stackWithCoupon: boolean;
  priority: string;
  active: boolean;
  startsAtLocal: string;
  endsAtLocal: string;
  seriesIds: string[];
}

function mapZodPathToFieldKey(path: PropertyKey[]): DiscountEventFieldKey | null {
  const head = path[0];
  if (head === 'percentOff' || head === 'amountOffPaise') return 'discountValue';
  const known: DiscountEventFieldKey[] = [
    'titleEn',
    'titleHi',
    'slug',
    'subtitleEn',
    'subtitleHi',
    'badgeEn',
    'badgeHi',
    'accentColor',
    'bannerImageUrl',
    'examId',
    'seriesIds',
    'startsAt',
    'endsAt',
    'priority',
  ];
  return typeof head === 'string' && known.includes(head as DiscountEventFieldKey) ? (head as DiscountEventFieldKey) : null;
}

function validateDiscountEventDraft(f: DiscountEventDraft): {
  fieldErrors: Partial<Record<DiscountEventFieldKey, string>>;
  payload?: StoreDiscountEventInput;
} {
  const fieldErrors: Partial<Record<DiscountEventFieldKey, string>> = {};

  const titleEn = f.titleEn.trim();
  if (titleEn.length < 2 || titleEn.length > 120) {
    fieldErrors.titleEn = 'Enter a title between 2 and 120 characters.';
  }

  const normalizedSlug = f.slug.trim().toLowerCase();
  if (!normalizedSlug || normalizedSlug.length > 80 || !SLUG_RE.test(normalizedSlug)) {
    fieldErrors.slug = 'Slug must use lowercase letters, numbers, and hyphens only (max 80 characters).';
  }

  if (f.titleHi.trim().length > 120) fieldErrors.titleHi = 'Hindi title must be 120 characters or fewer.';
  if (f.subtitleEn.trim().length > 240) fieldErrors.subtitleEn = 'Subtitle must be 240 characters or fewer.';
  if (f.subtitleHi.trim().length > 240) fieldErrors.subtitleHi = 'Hindi subtitle must be 240 characters or fewer.';
  if (f.badgeEn.trim().length > 30) fieldErrors.badgeEn = 'Badge must be 30 characters or fewer.';
  if (f.badgeHi.trim().length > 30) fieldErrors.badgeHi = 'Hindi badge must be 30 characters or fewer.';

  const accentColor = f.accentColor.trim();
  if (!HEX_COLOR_RE.test(accentColor)) {
    fieldErrors.accentColor = 'Enter a valid 6-digit hex color (e.g. #F59E0B).';
  }

  const bannerImageUrl = f.bannerImageUrl.trim() || null;
  if (bannerImageUrl && bannerImageUrl.length > 500) {
    fieldErrors.bannerImageUrl = 'Banner image URL must be 500 characters or fewer.';
  }

  let percentOff: number | null = null;
  let amountOffPaise: number | null = null;
  if (f.discountType === 'PERCENT') {
    const raw = f.percentOff.trim();
    const num = Number(raw);
    if (!raw || !Number.isInteger(num) || num < 1 || num > 90) {
      fieldErrors.discountValue = 'Enter a whole percentage between 1 and 90.';
    } else {
      percentOff = num;
    }
  } else {
    const raw = f.amountOffRupees.trim();
    const rupees = Number(raw);
    const paise = Math.round(rupees * 100);
    if (!raw || !Number.isFinite(rupees) || paise < 100) {
      fieldErrors.discountValue = 'Enter a flat discount of at least ₹1.';
    } else {
      amountOffPaise = paise;
    }
  }

  if (f.scopeType === 'EXAM' && !f.examId.trim()) {
    fieldErrors.examId = 'Select an exam for an exam-scoped discount event.';
  }
  if (f.scopeType === 'SELECTED') {
    if (f.seriesIds.length === 0) {
      fieldErrors.seriesIds = 'Select at least one paid test series.';
    } else if (f.seriesIds.length > 200) {
      fieldErrors.seriesIds = 'You can select up to 200 test series per event.';
    }
  }

  const startsAtIso = fromLocalInput(f.startsAtLocal);
  const endsAtIso = fromLocalInput(f.endsAtLocal);
  if (!startsAtIso) fieldErrors.startsAt = 'Select a valid start date and time.';
  if (!endsAtIso) fieldErrors.endsAt = 'Select a valid end date and time.';
  if (startsAtIso && endsAtIso && Date.parse(endsAtIso) <= Date.parse(startsAtIso)) {
    fieldErrors.endsAt = 'End time must be after start time.';
  }

  const priorityRaw = f.priority.trim();
  const priorityNum = Number(priorityRaw);
  if (!priorityRaw || !Number.isInteger(priorityNum) || priorityNum < -100 || priorityNum > 1000) {
    fieldErrors.priority = 'Enter a whole priority between -100 and 1000.';
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { fieldErrors };
  }

  const candidate: StoreDiscountEventInput = {
    slug: normalizedSlug,
    titleEn,
    titleHi: f.titleHi.trim() || null,
    subtitleEn: f.subtitleEn.trim() || null,
    subtitleHi: f.subtitleHi.trim() || null,
    badgeEn: f.badgeEn.trim() || null,
    badgeHi: f.badgeHi.trim() || null,
    accentColor,
    bannerImageUrl,
    scopeType: f.scopeType,
    examId: f.scopeType === 'EXAM' ? f.examId.trim() : null,
    discountType: f.discountType,
    percentOff,
    amountOffPaise,
    stackWithCoupon: f.stackWithCoupon,
    priority: priorityNum,
    active: f.active,
    startsAt: startsAtIso,
    endsAt: endsAtIso,
    seriesIds: f.scopeType === 'SELECTED' ? f.seriesIds : [],
  };

  const parsed = storeDiscountEventSchema.safeParse(candidate);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = mapZodPathToFieldKey(issue.path);
      if (key && !fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    if (Object.keys(fieldErrors).length === 0) {
      fieldErrors.titleEn = parsed.error.issues[0]?.message ?? 'Please review the event fields.';
    }
    return { fieldErrors };
  }

  return { fieldErrors: {}, payload: parsed.data };
}

function DiscountEventForm({
  initial,
  exams,
  series,
  coinValuePaise,
  onClose,
}: {
  initial: Partial<StoreDiscountEventRow>;
  exams: Exam[];
  series: SeriesRow[];
  coinValuePaise: number;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const isEdit = !!initial.id;
  const formRef = useRef<HTMLFormElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [slugEdited, setSlugEdited] = useState(isEdit);
  const [seriesSearch, setSeriesSearch] = useState('');
  const [imgUploading, setImgUploading] = useState(false);
  const [imgUploadError, setImgUploadError] = useState<unknown>(null);
  const [imgPreviewBroken, setImgPreviewBroken] = useState(false);
  const [touched, setTouched] = useState<Set<DiscountEventFieldKey>>(() => new Set());
  const [submitted, setSubmitted] = useState(false);

  const [f, setF] = useState<DiscountEventDraft>(() => ({
    slug: initial.slug ?? '',
    titleEn: initial.titleEn ?? '',
    titleHi: initial.titleHi ?? '',
    subtitleEn: initial.subtitleEn ?? '',
    subtitleHi: initial.subtitleHi ?? '',
    badgeEn: initial.badgeEn ?? '',
    badgeHi: initial.badgeHi ?? '',
    accentColor: initial.accentColor ?? '#F59E0B',
    bannerImageUrl: initial.bannerImageUrl ?? '',
    scopeType: initial.scopeType ?? 'ALL',
    examId: initial.examId ?? '',
    discountType: initial.discountType ?? 'PERCENT',
    percentOff: initial.percentOff != null ? String(initial.percentOff) : '',
    amountOffRupees: initial.amountOffPaise != null ? String(initial.amountOffPaise / 100) : '',
    stackWithCoupon: initial.stackWithCoupon ?? false,
    priority: String(initial.priority ?? 0),
    active: initial.active ?? true,
    startsAtLocal: toLocalInput(initial.startsAt),
    endsAtLocal: toLocalInput(initial.endsAt),
    seriesIds: getDiscountEventSeriesIds(initial),
  }));

  const markTouched = (key: DiscountEventFieldKey) => {
    setTouched((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };

  const validation = useMemo(() => validateDiscountEventDraft(f), [f]);
  const visibleError = (key: DiscountEventFieldKey) => (submitted || touched.has(key) ? validation.fieldErrors[key] : undefined);

  const paidSeries = useMemo(() => series.filter((s) => s.pricePaise > 0), [series]);
  const filteredPaidSeries = useMemo(() => {
    const q = seriesSearch.trim().toLowerCase();
    if (!q) return paidSeries;
    return paidSeries.filter(
      (s) =>
        s.titleEn.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q) ||
        (s.exam?.nameEn.toLowerCase().includes(q) ?? false),
    );
  }, [paidSeries, seriesSearch]);

  const toggleSeries = (seriesId: string) => {
    markTouched('seriesIds');
    setF((prev) => ({
      ...prev,
      seriesIds: prev.seriesIds.includes(seriesId) ? prev.seriesIds.filter((id) => id !== seriesId) : [...prev.seriesIds, seriesId],
    }));
  };

  async function uploadBannerImage(file: File) {
    const fd = new FormData();
    fd.append('file', file);
    setImgUploading(true);
    setImgUploadError(null);
    try {
      const r = await api<{ url: string }>('/v1/admin/store/series/image', { method: 'POST', body: fd });
      setImgPreviewBroken(false);
      setF((prev) => ({ ...prev, bannerImageUrl: r.url }));
      markTouched('bannerImageUrl');
    } catch (e) {
      setImgUploadError(e);
    } finally {
      setImgUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  const save = useMutation({
    mutationFn: (payload: StoreDiscountEventInput) =>
      isEdit
        ? api(`/v1/admin/store/discount-events/${initial.id}`, { method: 'PUT', json: payload })
        : api('/v1/admin/store/discount-events', { method: 'POST', json: payload }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['store-discount-events'] });
      onClose();
    },
  });

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitted(true);
    const result = validateDiscountEventDraft(f);
    if (!result.payload) {
      const firstKey = Object.keys(result.fieldErrors)[0] as DiscountEventFieldKey | undefined;
      if (firstKey) {
        const target = formRef.current?.querySelector<HTMLElement>(`[data-field="${firstKey}"]`);
        target?.focus();
      }
      return;
    }
    save.mutate(result.payload);
  };

  const previewUrl = resolveMediaUrl(f.bannerImageUrl);
  const colorPickerValue = HEX_COLOR_RE.test(f.accentColor) ? f.accentColor : '#F59E0B';
  const computedPaisePreview =
    f.discountType === 'FLAT_PAISE' && f.amountOffRupees.trim() !== '' && Number.isFinite(Number(f.amountOffRupees))
      ? Math.round(Number(f.amountOffRupees) * 100)
      : null;

  return (
    <Modal open onClose={onClose} title={isEdit ? 'Edit discount event' : 'New discount event'} wide>
      <form ref={formRef} noValidate onSubmit={handleSubmit} className="space-y-5">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Event title (English) *" error={visibleError('titleEn')}>
            <Input
              data-field="titleEn"
              value={f.titleEn}
              maxLength={120}
              placeholder="Monsoon Mega Mock Sale"
              onBlur={() => markTouched('titleEn')}
              onChange={(e) => {
                const nextTitle = e.target.value;
                setF((prev) => ({
                  ...prev,
                  titleEn: nextTitle,
                  slug: !isEdit && !slugEdited ? slugifyText(nextTitle) : prev.slug,
                }));
              }}
            />
          </Field>

          <Field label="इवेंट शीर्षक (Hindi)" error={visibleError('titleHi')}>
            <Input
              data-field="titleHi"
              className="hindi"
              value={f.titleHi}
              maxLength={120}
              placeholder="मानसून मेगा सेल"
              onBlur={() => markTouched('titleHi')}
              onChange={(e) => setF((prev) => ({ ...prev, titleHi: e.target.value }))}
            />
          </Field>

          <Field label="Slug *" hint="Lowercase URL identifier (auto-generated from English title until edited)." error={visibleError('slug')}>
            <Input
              data-field="slug"
              value={f.slug}
              maxLength={80}
              placeholder="monsoon-mega-mock-sale"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              onBlur={() => markTouched('slug')}
              onChange={(e) => {
                setSlugEdited(true);
                setF((prev) => ({ ...prev, slug: e.target.value.toLowerCase() }));
              }}
            />
          </Field>

          <Field label="Badge (English)" hint="Short tag shown on sale banners (max 30 chars)." error={visibleError('badgeEn')}>
            <Input
              data-field="badgeEn"
              value={f.badgeEn}
              maxLength={30}
              placeholder="Flash Sale"
              onBlur={() => markTouched('badgeEn')}
              onChange={(e) => setF((prev) => ({ ...prev, badgeEn: e.target.value }))}
            />
          </Field>

          <Field label="Subtitle (English)" error={visibleError('subtitleEn')}>
            <Input
              data-field="subtitleEn"
              value={f.subtitleEn}
              maxLength={240}
              placeholder="Save on all SSC & Banking full-length test series"
              onBlur={() => markTouched('subtitleEn')}
              onChange={(e) => setF((prev) => ({ ...prev, subtitleEn: e.target.value }))}
            />
          </Field>

          <Field label="उपशीर्षक (Hindi)" error={visibleError('subtitleHi')}>
            <Input
              data-field="subtitleHi"
              className="hindi"
              value={f.subtitleHi}
              maxLength={240}
              onBlur={() => markTouched('subtitleHi')}
              onChange={(e) => setF((prev) => ({ ...prev, subtitleHi: e.target.value }))}
            />
          </Field>

          <Field label="बैज (Hindi)" error={visibleError('badgeHi')}>
            <Input
              data-field="badgeHi"
              className="hindi"
              value={f.badgeHi}
              maxLength={30}
              placeholder="सीमित समय"
              onBlur={() => markTouched('badgeHi')}
              onChange={(e) => setF((prev) => ({ ...prev, badgeHi: e.target.value }))}
            />
          </Field>

          <Field label="Priority" hint="Higher priority wins if multiple events match (-100 to 1000)." error={visibleError('priority')}>
            <Input
              data-field="priority"
              type="number"
              min={-100}
              max={1000}
              step={1}
              value={f.priority}
              onBlur={() => markTouched('priority')}
              onChange={(e) => setF((prev) => ({ ...prev, priority: e.target.value }))}
            />
          </Field>
        </div>

        <Field label="Accent color" error={visibleError('accentColor')}>
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Preset accent color swatches">
              {ACCENT_PRESETS.map((preset) => {
                const selected = f.accentColor.toUpperCase() === preset.hex.toUpperCase();
                const light = isLightHex(preset.hex);
                return (
                  <button
                    key={preset.hex}
                    type="button"
                    aria-label={`Select ${preset.name} (${preset.hex})`}
                    aria-pressed={selected}
                    onClick={() => {
                      markTouched('accentColor');
                      setF((prev) => ({ ...prev, accentColor: preset.hex }));
                    }}
                    style={{ backgroundColor: preset.hex, forcedColorAdjust: 'none' }}
                    className={cx(
                      'flex h-10 w-10 items-center justify-center rounded-xl border transition-transform',
                      selected ? 'scale-105 border-slate-900 ring-2 ring-slate-900 ring-offset-2' : 'border-black/15 hover:scale-105',
                    )}
                  >
                    {selected && <Check size={16} style={{ color: light ? '#0F172A' : '#FFFFFF' }} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="color"
                aria-label="Pick custom accent color"
                value={colorPickerValue}
                onChange={(e) => {
                  markTouched('accentColor');
                  setF((prev) => ({ ...prev, accentColor: e.target.value.toUpperCase() }));
                }}
                className="h-11 w-14 shrink-0 cursor-pointer rounded-xl border border-slate-200 bg-white p-1"
              />
              <Input
                data-field="accentColor"
                aria-label="Accent hex color"
                value={f.accentColor}
                maxLength={7}
                placeholder="#F59E0B"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="max-w-36 font-mono uppercase"
                onBlur={() => markTouched('accentColor')}
                onChange={(e) => setF((prev) => ({ ...prev, accentColor: e.target.value }))}
              />
            </div>
          </div>
        </Field>

        <Field label="Banner artwork (optional)" hint="Upload an image or paste a media URL for Store promo banners." error={visibleError('bannerImageUrl')}>
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                data-field="bannerImageUrl"
                value={f.bannerImageUrl}
                maxLength={500}
                placeholder="https://example.com/sale-banner.jpg or /uploads/..."
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="min-w-0 flex-1"
                onBlur={() => markTouched('bannerImageUrl')}
                onChange={(e) => {
                  setImgPreviewBroken(false);
                  setF((prev) => ({ ...prev, bannerImageUrl: e.target.value }));
                }}
              />
              <label className="inline-flex min-h-12 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-amber-500">
                <Upload size={14} aria-hidden="true" />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  disabled={imgUploading}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void uploadBannerImage(file);
                  }}
                />
                {imgUploading ? 'Uploading…' : 'Upload image'}
              </label>
              {f.bannerImageUrl.trim() && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setImgUploadError(null);
                    setImgPreviewBroken(false);
                    setF((prev) => ({ ...prev, bannerImageUrl: '' }));
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                >
                  Clear
                </Button>
              )}
            </div>
            {!!imgUploadError && <ErrorBox error={imgUploadError} />}
            {previewUrl && !imgPreviewBroken && (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2">
                <img
                  src={previewUrl}
                  alt="Discount event banner preview"
                  onError={() => setImgPreviewBroken(true)}
                  className="h-28 w-full max-w-sm rounded-lg object-cover"
                />
              </div>
            )}
            {previewUrl && imgPreviewBroken && (
              <p className="text-xs text-amber-700">Preview could not be loaded for this URL — verify the path or upload a new image.</p>
            )}
          </div>
        </Field>

        <div className="grid gap-4 md:grid-cols-2">
          <fieldset className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
            <legend className="px-1 text-xs font-semibold text-slate-700">Discount type *</legend>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { value: 'PERCENT', title: 'Percentage (%)', desc: '1% to 90% off' },
                  { value: 'FLAT_PAISE', title: 'Flat ₹ off', desc: 'Min ₹1 off' },
                ] as const
              ).map((opt) => {
                const selected = f.discountType === opt.value;
                return (
                  <label
                    key={opt.value}
                    className={cx(
                      'flex min-h-12 cursor-pointer items-start gap-2.5 rounded-xl border bg-white p-2.5 text-xs transition-colors',
                      selected ? 'border-amber-500 bg-amber-50/70 text-slate-900' : 'border-slate-200 text-slate-700 hover:bg-slate-50',
                    )}
                  >
                    <input
                      type="radio"
                      name="discountType"
                      value={opt.value}
                      checked={selected}
                      onChange={() => setF((prev) => ({ ...prev, discountType: opt.value }))}
                      className="mt-0.5 accent-amber-600"
                    />
                    <span>
                      <span className="block font-semibold">{opt.title}</span>
                      <span className="block text-[11px] text-slate-500">{opt.desc}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {f.discountType === 'PERCENT' ? (
            <Field label="Percentage off (1–90) *" hint="Whole percentage applied across eligible paid series." error={visibleError('discountValue')}>
              <Input
                data-field="discountValue"
                type="number"
                inputMode="numeric"
                min={1}
                max={90}
                step={1}
                placeholder="25"
                value={f.percentOff}
                onBlur={() => markTouched('discountValue')}
                onChange={(e) => setF((prev) => ({ ...prev, percentOff: e.target.value }))}
              />
            </Field>
          ) : (
            <Field
              label="Flat discount (₹) *"
              hint={
                computedPaisePreview !== null && computedPaisePreview >= 100
                  ? `Saves ${formatRupees(computedPaisePreview)} (${computedPaisePreview.toLocaleString('en-IN')} paise).`
                  : 'Minimum ₹1 (converted to paise on save).'
              }
              error={visibleError('discountValue')}
            >
              <Input
                data-field="discountValue"
                type="number"
                inputMode="decimal"
                min={1}
                step="any"
                placeholder="50"
                value={f.amountOffRupees}
                onBlur={() => markTouched('discountValue')}
                onChange={(e) => setF((prev) => ({ ...prev, amountOffRupees: e.target.value }))}
              />
            </Field>
          )}
        </div>

        <fieldset className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
          <legend className="px-1 text-xs font-semibold text-slate-700">Target scope *</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {(
              [
                { value: 'ALL', title: 'All paid series', desc: 'Every paid test series in Store' },
                { value: 'EXAM', title: 'Specific exam', desc: 'All paid series under one exam' },
                { value: 'SELECTED', title: 'Selected series', desc: 'Hand-picked paid test series' },
              ] as const
            ).map((opt) => {
              const selected = f.scopeType === opt.value;
              return (
                <label
                  key={opt.value}
                  className={cx(
                    'flex min-h-12 cursor-pointer items-start gap-2.5 rounded-xl border bg-white p-2.5 text-xs transition-colors',
                    selected ? 'border-amber-500 bg-amber-50/70 text-slate-900' : 'border-slate-200 text-slate-700 hover:bg-slate-50',
                  )}
                >
                  <input
                    type="radio"
                    name="scopeType"
                    value={opt.value}
                    checked={selected}
                    onChange={() => setF((prev) => ({ ...prev, scopeType: opt.value }))}
                    className="mt-0.5 accent-amber-600"
                  />
                  <span>
                    <span className="block font-semibold">{opt.title}</span>
                    <span className="block text-[11px] text-slate-500">{opt.desc}</span>
                  </span>
                </label>
              );
            })}
          </div>

          {f.scopeType === 'EXAM' && (
            <Field label="Target exam *" error={visibleError('examId')}>
              <Select
                data-field="examId"
                value={f.examId}
                onBlur={() => markTouched('examId')}
                onChange={(e) => {
                  markTouched('examId');
                  setF((prev) => ({ ...prev, examId: e.target.value }));
                }}
              >
                <option value="">Select exam…</option>
                {exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.nameEn}
                  </option>
                ))}
              </Select>
            </Field>
          )}

          {f.scopeType === 'SELECTED' && (
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-slate-800">Paid test series</span>
                  <Badge tone={f.seriesIds.length > 0 ? 'indigo' : 'amber'}>{f.seriesIds.length} selected</Badge>
                </div>
                {paidSeries.length > 0 && (
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        markTouched('seriesIds');
                        setF((prev) => ({
                          ...prev,
                          seriesIds: Array.from(new Set([...prev.seriesIds, ...filteredPaidSeries.map((s) => s.id)])).slice(0, 200),
                        }));
                      }}
                      className="font-semibold text-indigo-700 hover:underline"
                    >
                      Select visible
                    </button>
                    {f.seriesIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          markTouched('seriesIds');
                          setF((prev) => ({ ...prev, seriesIds: [] }));
                        }}
                        className="font-semibold text-slate-600 hover:underline"
                      >
                        Clear all
                      </button>
                    )}
                  </div>
                )}
              </div>

              <search className="block">
                <Input
                  data-field="seriesIds"
                  type="search"
                  aria-label="Search paid test series"
                  aria-invalid={visibleError('seriesIds') ? true : undefined}
                  aria-describedby={visibleError('seriesIds') ? 'discount-series-error' : undefined}
                  placeholder="Search paid series by title, slug, or exam…"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={seriesSearch}
                  onChange={(e) => setSeriesSearch(e.target.value)}
                />
              </search>

              <div className="max-h-52 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-2">
                {paidSeries.length === 0 ? (
                  <p className="px-2 py-4 text-center text-xs text-slate-500">No paid test series available yet.</p>
                ) : filteredPaidSeries.length === 0 ? (
                  <p className="px-2 py-4 text-center text-xs text-slate-500">No paid series match “{seriesSearch}”.</p>
                ) : (
                  filteredPaidSeries.map((s) => {
                    const checked = f.seriesIds.includes(s.id);
                    const coins = paiseToCoins(s.pricePaise, coinValuePaise);
                    return (
                      <label
                        key={s.id}
                        className={cx(
                          'flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-xs transition-colors',
                          checked ? 'bg-indigo-50/70' : 'hover:bg-slate-50',
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSeries(s.id)}
                          className="h-4 w-4 shrink-0 accent-indigo-600"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
                            <span className="truncate">{s.titleEn}</span>
                            {s.status !== 'PUBLISHED' && <Badge tone={seriesTone(s.status)}>{s.status}</Badge>}
                          </span>
                          <span className="block text-[11px] text-slate-500">{s.exam?.nameEn ?? 'All exams'}</span>
                        </span>
                        <span className="shrink-0 text-right font-semibold text-slate-800 tabular-nums">
                          {formatRupees(s.pricePaise)}
                          <span className="block text-[11px] font-normal text-slate-500">{coins.toLocaleString('en-IN')} coins</span>
                        </span>
                      </label>
                    );
                  })
                )}
              </div>

              {visibleError('seriesIds') && (
                <p id="discount-series-error" aria-live="polite" className="text-xs font-medium text-rose-700">
                  {visibleError('seriesIds')}
                </p>
              )}
            </div>
          )}
        </fieldset>

        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Starts at *" error={visibleError('startsAt')}>
            <Input
              data-field="startsAt"
              type="datetime-local"
              value={f.startsAtLocal}
              onBlur={() => markTouched('startsAt')}
              onChange={(e) => setF((prev) => ({ ...prev, startsAtLocal: e.target.value }))}
            />
          </Field>
          <Field label="Ends at *" error={visibleError('endsAt')}>
            <Input
              data-field="endsAt"
              type="datetime-local"
              value={f.endsAtLocal}
              onBlur={() => markTouched('endsAt')}
              onChange={(e) => setF((prev) => ({ ...prev, endsAtLocal: e.target.value }))}
            />
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-sm">
            <input
              type="checkbox"
              checked={f.stackWithCoupon}
              onChange={(e) => setF((prev) => ({ ...prev, stackWithCoupon: e.target.checked }))}
              className="mt-1 h-4 w-4 shrink-0 accent-amber-600"
            />
            <span>
              <span className="block font-semibold text-slate-900">Stack with coupon codes</span>
              <span className="block text-xs text-slate-600">Allow students to apply a promo coupon on top of this event price.</span>
            </span>
          </label>

          <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-sm">
            <input
              type="checkbox"
              checked={f.active}
              onChange={(e) => setF((prev) => ({ ...prev, active: e.target.checked }))}
              className="mt-1 h-4 w-4 shrink-0 accent-amber-600"
            />
            <span>
              <span className="block font-semibold text-slate-900">Active event</span>
              <span className="block text-xs text-slate-600">Uncheck to pause this sale immediately without deleting it.</span>
            </span>
          </label>
        </div>

        <ErrorBox error={save.error} />

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending || imgUploading}>
            {save.isPending ? 'Saving…' : isEdit ? 'Save event' : 'Create event'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function CollectionForm({ initial, series, onClose }: { initial: Partial<StoreCollectionRow>; series: SeriesRow[]; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: tax } = useTaxonomy();
  const [f, setF] = useState({
    slug: initial.slug ?? '',
    titleEn: initial.titleEn ?? '',
    titleHi: initial.titleHi ?? '',
    subtitleEn: initial.subtitleEn ?? '',
    subtitleHi: initial.subtitleHi ?? '',
    badgeEn: initial.badgeEn ?? '',
    badgeHi: initial.badgeHi ?? '',
    accentColor: initial.accentColor ?? '#F59E0B',
    ruleType: initial.ruleType ?? 'CURATED',
    examId: initial.examId ?? '',
    subjectId: initial.subjectId ?? '',
    testKind: initial.testKind ?? 'PREVIOUS_YEAR',
    layoutVariant: initial.layoutVariant ?? 'CAROUSEL',
    maxItems: String(initial.maxItems ?? 8),
    active: initial.active ?? true,
    sortOrder: String(initial.sortOrder ?? 0),
    startsAt: initial.startsAt ?? '',
    endsAt: initial.endsAt ?? '',
    seriesIds: (initial.items ?? []).map((x) => x.seriesId),
  });

  const save = useMutation({
    mutationFn: () => {
      const body = {
        slug: f.slug.trim().toLowerCase(),
        titleEn: f.titleEn.trim(),
        titleHi: f.titleHi.trim() || null,
        subtitleEn: f.subtitleEn.trim() || null,
        subtitleHi: f.subtitleHi.trim() || null,
        badgeEn: f.badgeEn.trim() || null,
        badgeHi: f.badgeHi.trim() || null,
        accentColor: f.accentColor,
        ruleType: f.ruleType,
        examId: f.ruleType === 'EXAM' && f.examId ? f.examId : null,
        subjectId: f.ruleType === 'SUBJECT' && f.subjectId ? f.subjectId : null,
        testKind: f.ruleType === 'TEST_KIND' && f.testKind ? f.testKind : null,
        layoutVariant: f.layoutVariant,
        maxItems: Math.max(1, Math.min(24, Math.round(Number(f.maxItems) || 8))),
        active: f.active,
        sortOrder: Math.round(Number(f.sortOrder) || 0),
        startsAt: f.startsAt || null,
        endsAt: f.endsAt || null,
        seriesIds: f.ruleType === 'CURATED' ? f.seriesIds : [],
      };
      return initial.id
        ? api(`/v1/admin/store/collections/${initial.id}`, { method: 'PUT', json: body })
        : api('/v1/admin/store/collections', { method: 'POST', json: body });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['store-collections'] });
      onClose();
    },
  });

  const toggleSeries = (sid: string) => {
    setF((prev) => ({
      ...prev,
      seriesIds: prev.seriesIds.includes(sid) ? prev.seriesIds.filter((x) => x !== sid) : [...prev.seriesIds, sid],
    }));
  };

  return (
    <Modal open onClose={onClose} title={initial.id ? 'Edit collection' : 'New collection'} wide>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Title (English)"><Input value={f.titleEn} onChange={(e) => setF({ ...f, titleEn: e.target.value, slug: !initial.id ? e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : f.slug })} /></Field>
        <Field label="शीर्षक (Hindi)"><Input className="hindi" value={f.titleHi} onChange={(e) => setF({ ...f, titleHi: e.target.value })} /></Field>
        <Field label="Slug"><Input value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} /></Field>
        <Field label="Collection Rule">
          <Select value={f.ruleType} onChange={(e) => setF({ ...f, ruleType: e.target.value as StoreCollectionRow['ruleType'] })}>
            <option value="CURATED">Curated (pick specific series)</option>
            <option value="EXAM">Exam-based</option>
            <option value="SUBJECT">Subject pathway</option>
            <option value="TEST_KIND">Test kind (PYQ, Mock, Practice…)</option>
            <option value="FREE">Free series & samples</option>
            <option value="OFFERS">Discounts & coupons</option>
          </Select>
        </Field>
        <Field label="Subtitle (English)"><Input value={f.subtitleEn} onChange={(e) => setF({ ...f, subtitleEn: e.target.value })} /></Field>
        <Field label="उपशीर्षक (Hindi)"><Input className="hindi" value={f.subtitleHi} onChange={(e) => setF({ ...f, subtitleHi: e.target.value })} /></Field>
        {f.ruleType === 'EXAM' && (
          <Field label="Exam"><Select value={f.examId} onChange={(e) => setF({ ...f, examId: e.target.value })}><option value="">Select exam…</option>{tax?.exams.map((ex) => <option key={ex.id} value={ex.id}>{ex.nameEn}</option>)}</Select></Field>
        )}
        {f.ruleType === 'SUBJECT' && (
          <Field label="Subject"><Select value={f.subjectId} onChange={(e) => setF({ ...f, subjectId: e.target.value })}><option value="">Select subject…</option>{tax?.subjects.map((sub) => <option key={sub.id} value={sub.id}>{sub.nameEn}</option>)}</Select></Field>
        )}
        {f.ruleType === 'TEST_KIND' && (
          <Field label="Test kind"><Select value={f.testKind} onChange={(e) => setF({ ...f, testKind: e.target.value })}><option value="PREVIOUS_YEAR">Previous Year Papers</option><option value="MOCK">Full Mock</option><option value="SECTIONAL">Sectional</option><option value="PRACTICE">Practice</option></Select></Field>
        )}
        <Field label="Layout">
          <Select value={f.layoutVariant} onChange={(e) => setF({ ...f, layoutVariant: e.target.value as StoreCollectionRow['layoutVariant'] })}>
            <option value="CAROUSEL">Carousel shelf</option>
            <option value="GRID_2COL">2-col grid</option>
            <option value="HORIZONTAL_LIST">Horizontal dense list</option>
            <option value="DEAL_GRID">Deal grid</option>
          </Select>
        </Field>
        <Field label="Badge (EN)"><Input value={f.badgeEn} onChange={(e) => setF({ ...f, badgeEn: e.target.value })} placeholder="Curated" /></Field>
        <Field label="Max items"><Input type="number" min={1} max={24} value={f.maxItems} onChange={(e) => setF({ ...f, maxItems: e.target.value })} /></Field>
        <Field label="Accent color"><Input type="color" value={f.accentColor} onChange={(e) => setF({ ...f, accentColor: e.target.value })} className="h-12 p-1" /></Field>
        <Field label="Sort order"><Input type="number" value={f.sortOrder} onChange={(e) => setF({ ...f, sortOrder: e.target.value })} /></Field>
        <Field label="Starts"><Input type="datetime-local" value={toLocalInput(f.startsAt)} onChange={(e) => setF({ ...f, startsAt: fromLocalInput(e.target.value) })} /></Field>
        <Field label="Ends"><Input type="datetime-local" value={toLocalInput(f.endsAt)} onChange={(e) => setF({ ...f, endsAt: fromLocalInput(e.target.value) })} /></Field>
        <Toggle checked={f.active} onChange={(v) => setF({ ...f, active: v })} label="Active" />
      </div>
      {f.ruleType === 'CURATED' && (
        <div className="mt-4 space-y-2">
          <p className="text-xs font-semibold text-gray-700">Included published test series ({f.seriesIds.length} selected)</p>
          <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-gray-200 p-2">
            {series.filter((s) => s.status === 'PUBLISHED').map((s) => (
              <label key={s.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs hover:bg-gray-50">
                <input type="checkbox" checked={f.seriesIds.includes(s.id)} onChange={() => toggleSeries(s.id)} />
                <span className="flex-1 font-medium">{s.titleEn}</span>
                <span className="text-gray-500">{s.exam?.nameEn ?? 'All'}</span>
              </label>
            ))}
          </div>
        </div>
      )}
      <div className="mt-4"><ErrorBox error={save.error} /></div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={() => save.mutate()} disabled={f.titleEn.trim().length < 2 || f.slug.trim().length < 2 || save.isPending}>{save.isPending ? 'Saving…' : 'Save collection'}</Button>
      </div>
    </Modal>
  );
}

function CouponForm({ initial, onClose }: { initial: Partial<Coupon>; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    code: initial.code ?? '', descriptionEn: initial.descriptionEn ?? '', kind: initial.amountOffPaise ? 'amount' : 'percent',
    value: initial.amountOffPaise ? String(initial.amountOffPaise / 100) : String(initial.percentOff ?? ''), maxUses: initial.maxUses ? String(initial.maxUses) : '',
    appliesTo: initial.appliesTo ?? 'ALL', startsAt: initial.startsAt ?? '', endsAt: initial.endsAt ?? '', active: initial.active ?? true,
  });
  const numericVal = Number(f.value);
  const couponValid = f.code.trim().length >= 3 && Number.isFinite(numericVal) && numericVal >= 1 && (f.kind !== 'percent' || numericVal <= 90);
  const save = useMutation({
    mutationFn: () => {
      const body = {
        code: f.code.trim(), descriptionEn: f.descriptionEn || null, percentOff: f.kind === 'percent' ? Math.round(numericVal) : null,
        amountOffPaise: f.kind === 'amount' ? Math.round(numericVal * 100) : null, maxUses: f.maxUses ? Math.round(Number(f.maxUses)) : null,
        appliesTo: f.appliesTo, startsAt: f.startsAt || null, endsAt: f.endsAt || null, active: f.active,
      };
      return initial.id ? api(`/v1/admin/store/coupons/${initial.id}`, { method: 'PUT', json: body }) : api('/v1/admin/store/coupons', { method: 'POST', json: body });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['coupons'] });
      onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title={initial.id ? 'Edit coupon' : 'New coupon'}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Code"><Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="WELCOME50" /></Field>
        <Field label="Applies to"><Select value={f.appliesTo} onChange={(e) => setF({ ...f, appliesTo: e.target.value })}><option value="ALL">Everything</option><option value="SERIES">Test series</option><option value="TOURNAMENT">Tournament entry</option></Select></Field>
        <Field label="Discount type"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="percent">Percentage</option><option value="amount">Fixed ₹</option></Select></Field>
        <Field label={f.kind === 'percent' ? 'Percent off (1–90)' : 'Rupees off'}><Input type="number" min={1} max={f.kind === 'percent' ? 90 : undefined} value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></Field>
        <Field label="Max uses (blank = unlimited)"><Input type="number" min={1} value={f.maxUses} onChange={(e) => setF({ ...f, maxUses: e.target.value })} /></Field>
        <Field label="Description"><Input value={f.descriptionEn} onChange={(e) => setF({ ...f, descriptionEn: e.target.value })} /></Field>
        <Field label="Starts"><Input type="datetime-local" value={toLocalInput(f.startsAt)} onChange={(e) => setF({ ...f, startsAt: fromLocalInput(e.target.value) })} /></Field>
        <Field label="Ends"><Input type="datetime-local" value={toLocalInput(f.endsAt)} onChange={(e) => setF({ ...f, endsAt: fromLocalInput(e.target.value) })} /></Field>
        <Toggle checked={f.active} onChange={(v) => setF({ ...f, active: v })} label="Active" />
      </div>
      <div className="mt-4"><ErrorBox error={save.error} /></div>
      <div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => save.mutate()} disabled={!couponValid || save.isPending}>Save</Button></div>
    </Modal>
  );
}

interface TestOption { id: string; titleEn: string; status: string; kind: string; durationMinutes: number }

export function SeriesEditorPage() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: tax } = useTaxonomy();
  const writable = can('store.write');
  const [slugEdited, setSlugEdited] = useState(false);
  const hydratedId = useRef<string | null>(null);
  const [f, setF] = useState({
    slug: '', titleEn: '', titleHi: '', subtitleEn: '', subtitleHi: '', descriptionEn: '', descriptionHi: '', examId: '', price: '0', mrp: '', validityDays: '365',
    color: '#F59E0B', imageUrl: '', badgeEn: '', badgeHi: '', featured: false, sortOrder: '0',
    features: [] as { en: string; hi: string }[], tests: [] as { test: TestOption; freePreview: boolean }[],
  });
  const [grant, setGrant] = useState({ email: '', days: '30' });
  const [imgUploading, setImgUploading] = useState(false);
  const [imgUploadError, setImgUploadError] = useState<unknown>(null);

  async function uploadSeriesImage(file: File) {
    const fd = new FormData();
    fd.append('file', file);
    setImgUploading(true);
    setImgUploadError(null);
    try {
      const r = await api<{ url: string }>('/v1/admin/store/series/image', { method: 'POST', body: fd });
      setF((prev) => ({ ...prev, imageUrl: r.url }));
    } catch (e) {
      setImgUploadError(e);
    } finally {
      setImgUploading(false);
    }
  }

  type Detail = Record<string, unknown> & { id: string; status: string; tests: { freePreview: boolean; test: TestOption }[]; _count: { enrollments: number; reviews?: number } };
  const { data: s, error: loadError, isLoading, refetch } = useQuery({ queryKey: ['admin-series', id], queryFn: () => api<Detail>(`/v1/admin/store/series/${id}`), enabled: !isNew });
  const tests = useQuery({ queryKey: ['tests', 'PUBLISHED', '', ''], queryFn: () => api<TestOption[]>('/v1/admin/tests?status=PUBLISHED') });

  useEffect(() => {
    if (!s || hydratedId.current === s.id) return;
    const v = (x: unknown) => (x == null ? '' : String(x));
    setF({
      slug: v(s.slug), titleEn: v(s.titleEn), titleHi: v(s.titleHi), subtitleEn: v(s.subtitleEn), subtitleHi: v(s.subtitleHi), descriptionEn: v(s.descriptionEn), descriptionHi: v(s.descriptionHi), examId: v(s.examId),
      price: String(Number(s.pricePaise) / 100), mrp: s.mrpPaise ? String(Number(s.mrpPaise) / 100) : '', validityDays: v(s.validityDays), color: v(s.color),
      imageUrl: v(s.imageUrl), badgeEn: v(s.badgeEn), badgeHi: v(s.badgeHi), featured: !!s.featured, sortOrder: v(s.sortOrder),
      features: ((s.features as { en: string; hi?: string | null }[]) ?? []).map((x) => ({ en: x.en, hi: x.hi ?? '' })),
      tests: s.tests.map((t) => ({ test: t.test, freePreview: t.freePreview })),
    });
    hydratedId.current = s.id;
  }, [s]);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        slug: f.slug, titleEn: f.titleEn, titleHi: f.titleHi || null, subtitleEn: f.subtitleEn || null, subtitleHi: f.subtitleHi || null, descriptionEn: f.descriptionEn || null, descriptionHi: f.descriptionHi || null,
        examId: f.examId || null, pricePaise: Math.round(Number(f.price) * 100), mrpPaise: f.mrp ? Math.round(Number(f.mrp) * 100) : null,
        validityDays: Number(f.validityDays), color: f.color, imageUrl: f.imageUrl.trim() || null, badgeEn: f.badgeEn || null, badgeHi: f.badgeHi || null,
        features: f.features.filter((x) => x.en.trim()).map((x) => ({ en: x.en, hi: x.hi || null })), featured: f.featured, sortOrder: Number(f.sortOrder),
        tests: f.tests.map((t) => ({ testId: t.test.id, freePreview: t.freePreview })),
      };
      return isNew ? api<{ id: string }>('/v1/admin/store/series', { method: 'POST', json: body }) : api<{ id: string }>(`/v1/admin/store/series/${id}`, { method: 'PUT', json: body });
    },
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['admin-series'] });
      if (isNew) navigate(`/store/series/${r.id}`, { replace: true });
    },
  });
  const status = useMutation({
    mutationFn: (st: string) => api(`/v1/admin/store/series/${id}/status`, { method: 'POST', json: { status: st } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['admin-series'] }),
  });
  const grantM = useMutation({ mutationFn: () => api(`/v1/admin/store/series/${id}/grant`, { method: 'POST', json: { email: grant.email.trim(), days: Math.round(Number(grant.days)) } }), onSuccess: () => setGrant({ email: '', days: '30' }) });

  if (!isNew && (loadError || isLoading)) {
    return (
      <>
        <Link to="/store" className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm text-gray-500 hover:text-ink"><ArrowLeft size={14} /> Store</Link>
        <PageHeader title="Test series" />
        <QueryNotice error={loadError} onRetry={() => void refetch()} loadingLabel="Loading test series…" />
      </>
    );
  }

  const available = (tests.data ?? []).filter((t) => !f.tests.some((x) => x.test.id === t.id));
  const move = (i: number, d: -1 | 1) => {
    const next = [...f.tests];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setF({ ...f, tests: next });
  };

  return (
    <>
      <Link to="/store" className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm text-gray-500 hover:text-ink"><ArrowLeft size={14} /> Store</Link>
      <PageHeader title={isNew ? 'New test series' : f.titleEn || 'Test series'} subtitle={s ? `${s._count.enrollments} enrolled · ${s._count.reviews ?? 0} reviews` : undefined} actions={s && <Badge tone={seriesTone(s.status)}>{s.status}</Badge>} />
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <fieldset disabled={!writable} className="min-w-0 space-y-6">
          <Card title="Listing">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Title (English)"><Input value={f.titleEn} onChange={(e) => setF({ ...f, titleEn: e.target.value, slug: isNew && !slugEdited ? e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : f.slug })} /></Field>
              <Field label="शीर्षक (Hindi)"><Input className="hindi" value={f.titleHi} onChange={(e) => setF({ ...f, titleHi: e.target.value })} /></Field>
              <Field label="Subtitle (English)"><Input value={f.subtitleEn} onChange={(e) => setF({ ...f, subtitleEn: e.target.value })} placeholder="Concise learning outcome…" /></Field>
              <Field label="उपशीर्षक (Hindi)"><Input className="hindi" value={f.subtitleHi} onChange={(e) => setF({ ...f, subtitleHi: e.target.value })} /></Field>
              <Field label="Slug"><Input value={f.slug} onChange={(e) => { setSlugEdited(true); setF({ ...f, slug: e.target.value }); }} /></Field>
              <Field label="Exam"><Select value={f.examId} onChange={(e) => setF({ ...f, examId: e.target.value })}><option value="">All</option>{tax?.exams.map((e) => <option key={e.id} value={e.id}>{e.nameEn}</option>)}</Select></Field>
              <Field label="Description (English)"><Textarea value={f.descriptionEn} onChange={(e) => setF({ ...f, descriptionEn: e.target.value })} /></Field>
              <Field label="विवरण (Hindi)"><Textarea className="hindi" value={f.descriptionHi} onChange={(e) => setF({ ...f, descriptionHi: e.target.value })} /></Field>
              <Field label="Badge (English)"><Input value={f.badgeEn} onChange={(e) => setF({ ...f, badgeEn: e.target.value })} placeholder="Best seller" /></Field>
              <Field label="बैज (Hindi)"><Input className="hindi" value={f.badgeHi} onChange={(e) => setF({ ...f, badgeHi: e.target.value })} /></Field>
              <Field label="Card colour"><Input type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} className="h-12 p-1" /></Field>
              <Field label="Card Image (optional cover image)">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      value={f.imageUrl}
                      onChange={(e) => setF({ ...f, imageUrl: e.target.value })}
                      placeholder="https://example.com/cover.jpg or /uploads/..."
                      className="min-w-0 flex-1"
                    />
                    <label className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        disabled={imgUploading}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void uploadSeriesImage(file);
                        }}
                      />
                      {imgUploading ? 'Uploading…' : 'Upload image'}
                    </label>
                    {f.imageUrl && (
                      <Button type="button" size="sm" variant="ghost" onClick={() => setF({ ...f, imageUrl: '' })}>
                        Remove
                      </Button>
                    )}
                  </div>
                  {!!imgUploadError && <ErrorBox error={imgUploadError} />}
                  {f.imageUrl && (
                    <img
                      src={resolveMediaUrl(f.imageUrl)}
                      alt="Series card preview"
                      className="h-24 w-40 rounded-xl border border-slate-200 object-cover dark:border-slate-700"
                    />
                  )}
                </div>
              </Field>
              <div className="flex items-end gap-4 pb-2"><Toggle checked={f.featured} onChange={(v) => setF({ ...f, featured: v })} label="Featured" /><Field label="Sort"><Input type="number" className="w-20" value={f.sortOrder} onChange={(e) => setF({ ...f, sortOrder: e.target.value })} /></Field></div>
            </div>
          </Card>
          <Card title="Price & access">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Price (₹, 0 = free)"><Input type="number" min={0} value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
              <Field label="MRP (₹, shown struck-through)"><Input type="number" min={0} value={f.mrp} onChange={(e) => setF({ ...f, mrp: e.target.value })} /></Field>
              <Field label="Validity (days)"><Input type="number" min={1} value={f.validityDays} onChange={(e) => setF({ ...f, validityDays: e.target.value })} /></Field>
            </div>
          </Card>
          <Card title="Highlights" actions={f.features.length < 12 && <Button size="sm" variant="secondary" onClick={() => setF({ ...f, features: [...f.features, { en: '', hi: '' }] })}><Plus size={14} /> Add</Button>}>
            <div className="space-y-2">
              {f.features.map((x, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2">
                  <Input aria-label={`Highlight ${i + 1} English`} maxLength={120} className="min-w-[140px] flex-1" value={x.en} placeholder="English" onChange={(e) => setF({ ...f, features: f.features.map((y, j) => (j === i ? { ...y, en: e.target.value } : y)) })} />
                  <Input aria-label={`Highlight ${i + 1} Hindi`} maxLength={120} className="hindi min-w-[140px] flex-1" value={x.hi} placeholder="हिन्दी" onChange={(e) => setF({ ...f, features: f.features.map((y, j) => (j === i ? { ...y, hi: e.target.value } : y)) })} />
                  <Button size="sm" variant="ghost" onClick={() => setF({ ...f, features: f.features.filter((_, j) => j !== i) })} className="text-gray-500 hover:text-red-700" aria-label={`Remove highlight ${i + 1}`}><Trash2 size={14} /></Button>
                </div>
              ))}
              {!f.features.length && <p className="text-sm text-gray-500">Bullet points shown on the series page (up to 12).</p>}
            </div>
          </Card>
          <Card title="Tests in this series" actions={
            <Select aria-label="Add published test to series" value="" onChange={(e) => { const t = available.find((x) => x.id === e.target.value); if (t) setF({ ...f, tests: [...f.tests, { test: t, freePreview: false }] }); }} className="max-w-xs">
              <option value="">+ Add a published test…</option>
              {available.map((t) => <option key={t.id} value={t.id}>{t.titleEn} ({t.kind})</option>)}
            </Select>
          }>
            {f.tests.length === 0 ? <p className="text-sm text-gray-500">Add published tests. Mark one as a free preview so students can try before buying.</p> : (
              <ul className="divide-y divide-gray-50">
                {f.tests.map((t, i) => (
                  <li key={t.test.id} className="flex flex-wrap items-center gap-3 py-2">
                    <span className="w-6 text-xs text-gray-500">{i + 1}</span>
                    <p className="min-w-[160px] flex-1 text-sm font-medium">{t.test.titleEn} <span className="text-xs text-gray-500">· {t.test.kind} · {t.test.durationMinutes} min</span></p>
                    <label className="flex min-h-10 items-center gap-1.5 text-xs"><input type="checkbox" checked={t.freePreview} onChange={(e) => setF({ ...f, tests: f.tests.map((x, j) => (j === i ? { ...x, freePreview: e.target.checked } : x)) })} /> Free preview</label>
                    <Button size="sm" variant="ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${t.test.titleEn} up`}><ArrowUp size={14} /></Button>
                    <Button size="sm" variant="ghost" disabled={i === f.tests.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${t.test.titleEn} down`}><ArrowDown size={14} /></Button>
                    <Button size="sm" variant="ghost" onClick={() => setF({ ...f, tests: f.tests.filter((_, j) => j !== i) })} className="text-red-700" aria-label={`Remove ${t.test.titleEn}`}><Trash2 size={14} /></Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <ErrorBox error={save.error} />
          {writable && <Button onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? 'Saving…' : isNew ? 'Create draft' : 'Save changes'}</Button>}
        </fieldset>
        {s && writable && (
          <div className="space-y-6">
            <Card title="Visibility">
              <div className="flex flex-col gap-2">
                {s.status !== 'PUBLISHED' && <Button size="sm" disabled={status.isPending} onClick={() => status.mutate('PUBLISHED')}>Publish to Store</Button>}
                {s.status === 'PUBLISHED' && <Button size="sm" variant="secondary" disabled={status.isPending} onClick={() => status.mutate('ARCHIVED')}>Archive (hide; existing buyers keep access)</Button>}
                {s.status === 'ARCHIVED' && <Button size="sm" variant="secondary" disabled={status.isPending} onClick={() => status.mutate('DRAFT')}>Back to draft</Button>}
              </div>
              <div className="mt-3"><ErrorBox error={status.error} /></div>
            </Card>
            <Card title="Grant access">
              <p className="mb-3 text-xs text-gray-500">Give a student free access (scholarship, support case). Recorded in the audit log.</p>
              <div className="space-y-2">
                <Input aria-label="Student email" type="email" placeholder="Student email" value={grant.email} onChange={(e) => setGrant({ ...grant, email: e.target.value })} />
                <Input aria-label="Days of access" type="number" min={1} placeholder="Days" value={grant.days} onChange={(e) => setGrant({ ...grant, days: e.target.value })} />
                <Button size="sm" onClick={() => grantM.mutate()} disabled={!grant.email.includes('@') || Number(grant.days) < 1 || grantM.isPending}>Grant</Button>
                {grantM.isSuccess && <p className="text-xs text-emerald-700">Access granted.</p>}
                <ErrorBox error={grantM.error} />
              </div>
            </Card>
          </div>
        )}
      </div>
    </>
  );
}
