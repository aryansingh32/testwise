import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, DraftNumberInput, Empty, ErrorBox, Field, fmtDate, fromLocalInput, Input, Modal, PageHeader, QueryNotice, Select, Toggle, toLocalInput } from '../components/ui';
import { api, can, resolveMediaUrl as mediaUrl } from '../lib/api';

function isDarkHex(hex?: string | null) {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return true;
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.42;
}
import { useTaxonomy } from '../lib/hooks';

export interface Banner {
  id: string;
  tagEn: string | null; tagHi: string | null; titleEn: string; titleHi: string | null;
  subtitleEn: string | null; subtitleHi: string | null; ctaEn: string | null; ctaHi: string | null;
  color: string; imageUrl: string | null; videoUrl: string | null;
  linkType: 'NONE' | 'TOURNAMENT' | 'EXAM' | 'SERIES' | 'URL'; linkTarget: string | null;
  placement?: 'HOME_CAROUSEL' | 'EVENT_AD' | 'HERO_CAROUSEL' | 'STORE_CAROUSEL';
  sortOrder: number; active: boolean; startsAt: string | null; endsAt: string | null;
  interactiveOverlay?: {
    type: 'COUNTDOWN' | 'CTA' | 'PROGRESS';
    config: Record<string, unknown>;
  };
}

interface Section { key: string; titleEn: string; titleHi: string | null; enabled: boolean; sortOrder: number }

const SECTION_HELP: Record<string, string> = {
  LIVE_TOURNAMENTS: 'Live and upcoming Test Wars with countdowns',
  CONTINUE_LEARNING: 'In-progress tests and enrolled series progress',
  DAILY_MISSIONS: 'Streak and daily missions (Settings → Daily missions)',
  POPULAR_EXAMS: 'Exam / class shortcuts',
  LEADERBOARD: 'Top students by XP (size set in Settings → XP)',
};

export function CmsPage() {
  const qc = useQueryClient();
  const writable = can('cms.write');
  const banners = useQuery({ queryKey: ['banners'], queryFn: () => api<Banner[]>('/v1/admin/cms/banners') });
  const sectionsQ = useQuery({ queryKey: ['sections'], queryFn: () => api<Section[]>('/v1/admin/cms/sections') });
  const [sections, setSections] = useState<Section[]>([]);
  const [editing, setEditing] = useState<Partial<Banner> | null>(null);
  useEffect(() => {
    if (!sectionsQ.data) return;
    setSections((curr) => (curr.length === 0 ? sectionsQ.data : curr));
  }, [sectionsQ.data]);

  const saveSections = useMutation({
    mutationFn: () =>
      api('/v1/admin/cms/sections', {
        method: 'PUT',
        json: { sections: sections.map((s, i) => ({ ...s, titleHi: s.titleHi?.trim() || null, sortOrder: i })) },
      }),
    onSuccess: (next) => {
      if (Array.isArray(next)) setSections(next as Section[]);
      void qc.invalidateQueries({ queryKey: ['sections'] });
    },
  });
  const del = useMutation({
    mutationFn: (id: string) => api(`/v1/admin/cms/banners/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['banners'] }),
  });

  const move = (i: number, d: -1 | 1) => {
    const next = [...sections];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setSections(next);
  };
  const sectionsDirty = JSON.stringify(sections) !== JSON.stringify(sectionsQ.data);
  const carousel = banners.data?.filter((banner) => banner.placement !== 'EVENT_AD' && banner.placement !== 'STORE_CAROUSEL') ?? [];
  const storeCarousel = banners.data?.filter((banner) => banner.placement === 'STORE_CAROUSEL') ?? [];
  const eventAds = banners.data?.filter((banner) => banner.placement === 'EVENT_AD') ?? [];
  const bannerActions = { onEdit: writable ? setEditing : undefined, onDelete: writable ? del.mutate : undefined, deleting: del.isPending };

  return (
    <>
      <PageHeader title="Home screen" subtitle="Manage carousel banners, scheduled event ads and section order." />
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="min-w-0 space-y-6">
          <ErrorBox error={del.error} />
          <Card
            title="Carousel & Hero banners"
            actions={
              writable && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setEditing({ placement: 'HERO_CAROUSEL', color: '#1E3A8A', linkType: 'NONE', active: true, sortOrder: carousel.length })}
                  >
                    <Plus size={14} /> Hero slide
                  </Button>
                  <Button size="sm" onClick={() => setEditing({ placement: 'HOME_CAROUSEL', color: '#F59E0B', linkType: 'NONE', active: true, sortOrder: carousel.length })}>
                    <Plus size={14} /> Banner
                  </Button>
                </div>
              )
            }
          >
            {banners.data ? <BannerList items={carousel} empty="No carousel banners." {...bannerActions} /> : <QueryNotice error={banners.error} onRetry={() => void banners.refetch()} loadingLabel="Loading banners…" />}
          </Card>
          <Card
            title="Practice Store banners"
            actions={writable && (
              <Button size="sm" onClick={() => setEditing({ placement: 'STORE_CAROUSEL', color: '#0F172A', linkType: 'SERIES', active: true, sortOrder: storeCarousel.length })}>
                <Plus size={14} /> Store banner
              </Button>
            )}
          >
            <p className="mb-4 text-sm text-gray-600">Promotional banners shown in the Practice Store marketplace carousel.</p>
            {banners.data && <BannerList items={storeCarousel} empty="No Practice Store banners yet." {...bannerActions} />}
          </Card>
          <Card title="Special event ads" actions={writable && <Button size="sm" onClick={() => setEditing({ placement: 'EVENT_AD', color: '#24355A', linkType: 'NONE', active: false, sortOrder: eventAds.length })}><Plus size={14} /> Event ad</Button>}>
            <p className="mb-4 text-sm text-gray-600">Active event ads appear above Continue on Home during their scheduled window.</p>
            {banners.data && <BannerList items={eventAds} empty="No event ads scheduled." {...bannerActions} />}
          </Card>
        </div>

        <Card title="Section order">
          {sectionsQ.error || sectionsQ.isLoading ? (
            <QueryNotice error={sectionsQ.error} onRetry={() => void sectionsQ.refetch()} loadingLabel="Loading sections…" />
          ) : (
            <ul className="space-y-2">
              {sections.map((s, i) => (
                <li key={s.key} className="rounded-xl border border-gray-100 p-3">
                  <div className="flex items-center gap-2">
                    <div className="flex flex-col gap-1">
                      <button type="button" disabled={!writable || i === 0} onClick={() => move(i, -1)} className="flex min-h-9 min-w-9 items-center justify-center rounded text-gray-500 hover:bg-gray-100 hover:text-ink disabled:opacity-25" aria-label={`Move ${s.titleEn} up`}><ArrowUp size={15} /></button>
                      <button type="button" disabled={!writable || i === sections.length - 1} onClick={() => move(i, 1)} className="flex min-h-9 min-w-9 items-center justify-center rounded text-gray-500 hover:bg-gray-100 hover:text-ink disabled:opacity-25" aria-label={`Move ${s.titleEn} down`}><ArrowDown size={15} /></button>
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <Input aria-label={`${s.key} English title`} value={s.titleEn} disabled={!writable} onChange={(e) => setSections(sections.map((x) => (x.key === s.key ? { ...x, titleEn: e.target.value } : x)))} />
                      <Input aria-label={`${s.key} Hindi title`} className="hindi" value={s.titleHi ?? ''} disabled={!writable} onChange={(e) => setSections(sections.map((x) => (x.key === s.key ? { ...x, titleHi: e.target.value } : x)))} />
                    </div>
                    <Toggle checked={s.enabled} ariaLabel={`Show ${s.titleEn} section`} disabled={!writable} onChange={(v) => setSections(sections.map((x) => (x.key === s.key ? { ...x, enabled: v } : x)))} />
                  </div>
                  <p className="mt-1 pl-11 text-xs text-gray-500">{SECTION_HELP[s.key]}</p>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3"><ErrorBox error={saveSections.error} /></div>
          {writable && <Button className="mt-3" size="sm" disabled={!sectionsDirty || saveSections.isPending} onClick={() => saveSections.mutate()}>Save order</Button>}
        </Card>
      </div>
      {editing && <BannerForm initial={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

export function BannerList({ items, empty, onEdit, onDelete, deleting }: { items: Banner[]; empty: string; onEdit?: (banner: Banner) => void; onDelete?: (id: string) => void; deleting?: boolean }) {
  if (!items.length) return <Empty>{empty}</Empty>;
  const now = Date.now();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {items.map((b) => {
        const status = !b.active ? 'Hidden' : b.endsAt && Date.parse(b.endsAt) <= now ? 'Ended' : b.startsAt && Date.parse(b.startsAt) > now ? 'Scheduled' : 'Visible';
        const imgSrc = mediaUrl(b.imageUrl);
        const darkTextSurface = !imgSrc && !isDarkHex(b.color);
        return (
          <div key={b.id} className="overflow-hidden rounded-2xl border border-gray-200 dark:border-slate-700">
            <div className={darkTextSurface ? 'relative min-h-28 p-4 text-slate-900' : 'relative min-h-28 p-4 text-white'} style={{ background: b.color }}>
              {imgSrc && <img src={imgSrc} alt="" className="absolute inset-0 h-full w-full object-cover" />}
              {(!darkTextSurface || imgSrc) && <div className="absolute inset-0 bg-slate-950/60" />}
              <div className="relative space-y-1">
                {b.tagEn && (
                  <span className={darkTextSurface ? 'inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-900' : 'inline-block rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-bold uppercase text-white'}>
                    {b.tagEn}
                  </span>
                )}
                <p className="break-words text-lg font-extrabold leading-tight">{b.titleEn}</p>
                <p className={darkTextSurface ? 'break-words text-xs text-slate-600' : 'break-words text-xs text-white/90'}>{b.subtitleEn}</p>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-gray-600">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={status === 'Visible' ? 'green' : status === 'Scheduled' ? 'blue' : 'gray'}>{status}</Badge>
                  {b.placement === 'HERO_CAROUSEL' && <Badge tone="indigo">Hero</Badge>}
                  {b.placement === 'STORE_CAROUSEL' && <Badge tone="amber">Store</Badge>}
                  {b.videoUrl && <Badge tone="violet">Video</Badge>}
                  {b.interactiveOverlay?.type && <Badge tone="amber">{b.interactiveOverlay.type}</Badge>}
                </div>
                {b.placement === 'EVENT_AD' && b.startsAt && b.endsAt && <p>{fmtDate(b.startsAt)} → {fmtDate(b.endsAt)}</p>}
              </div>
              {onEdit && onDelete && (
                <div className="flex shrink-0 gap-1">
                  <Button size="sm" variant="ghost" onClick={() => onEdit(b)} aria-label={`Edit ${b.titleEn}`}><Pencil size={15} /></Button>
                  <Button size="sm" variant="ghost" disabled={deleting} onClick={() => window.confirm(`Delete “${b.titleEn}”?`) && onDelete(b.id)} aria-label={`Delete ${b.titleEn}`}><Trash2 size={15} /></Button>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function BannerForm({ initial, onClose }: { initial: Partial<Banner>; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<Partial<Banner>>(initial);
  const isEventAd = f.placement === 'EVENT_AD';
  const isHeroCarousel = f.placement === 'HERO_CAROUSEL';
  const set = <K extends keyof Banner>(k: K, v: Banner[K]) => setF((p) => ({ ...p, [k]: v }));
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<unknown>(null);
  const [videoUploading, setVideoUploading] = useState(false);
  const [videoUploadError, setVideoUploadError] = useState<unknown>(null);

  async function upload(file: File) {
    const fd = new FormData();
    fd.append('file', file);
    setUploading(true);
    setUploadError(null);
    try {
      const r = await api<{ url: string }>('/v1/admin/cms/banners/image', { method: 'POST', body: fd });
      set('imageUrl', r.url);
    } catch (e) {
      setUploadError(e);
    } finally {
      setUploading(false);
    }
  }

  async function uploadVideo(file: File) {
    const fd = new FormData();
    fd.append('file', file);
    setVideoUploading(true);
    setVideoUploadError(null);
    try {
      const r = await api<{ url: string }>('/v1/admin/cms/banners/video', { method: 'POST', body: fd });
      set('videoUrl', r.url);
    } catch (e) {
      setVideoUploadError(e);
    } finally {
      setVideoUploading(false);
    }
  }

  const tournaments = useQuery({ queryKey: ['tournaments', '', ''], queryFn: () => api<{ slug: string; titleEn: string; status: string }[]>('/v1/admin/tournaments'), enabled: can('tournament.read') });
  const series = useQuery({ queryKey: ['admin-series'], queryFn: () => api<{ slug: string; titleEn: string; status: string }[]>('/v1/admin/store/series'), enabled: !isEventAd && can('content.read') });
  const { data: tax } = useTaxonomy(can('content.read'));
  const save = useMutation({
    mutationFn: () => {
      const body = {
        tagEn: f.tagEn || null, tagHi: f.tagHi || null, titleEn: f.titleEn ?? '', titleHi: f.titleHi || null,
        subtitleEn: f.subtitleEn || null, subtitleHi: f.subtitleHi || null, ctaEn: f.ctaEn || null, ctaHi: f.ctaHi || null,
        color: f.color ?? '#F59E0B', imageUrl: f.imageUrl || null, videoUrl: f.videoUrl || null,
        placement: f.placement, linkType: f.linkType ?? 'NONE', linkTarget: f.linkTarget || null,
        sortOrder: Math.round(Number(f.sortOrder ?? 0)), active: f.active ?? !isEventAd, startsAt: f.startsAt || null, endsAt: f.endsAt || null,
        interactiveOverlay: f.interactiveOverlay || null,
      };
      return f.id ? api(`/v1/admin/cms/banners/${f.id}`, { method: 'PUT', json: body }) : api('/v1/admin/cms/banners', { method: 'POST', json: body });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['banners'] });
      onClose();
    },
  });
  const missingTarget = (f.linkType ?? 'NONE') !== 'NONE' && !(f.linkTarget ?? '').trim();
  const canSubmit = (f.titleEn ?? '').trim().length >= 2 && !missingTarget && !save.isPending && !uploading && !videoUploading;

  const isHeroOrEvent = isEventAd || isHeroCarousel;
  const showLinkOptions = !isEventAd;

  return (
    <Modal open onClose={onClose} title={isEventAd ? (f.id ? 'Edit event ad' : 'New event ad') : isHeroCarousel ? (f.id ? 'Edit hero carousel' : 'New hero carousel') : (f.id ? 'Edit banner' : 'New banner')} wide>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Tag (English)"><Input value={f.tagEn ?? ''} onChange={(e) => set('tagEn', e.target.value)} placeholder={isEventAd ? 'Olympiad, hackathon, coding contest…' : isHeroCarousel ? 'Featured, Live Now, Tournament…' : 'Limited offer'} /></Field>
        <Field label="टैग (Hindi)"><Input className="hindi" value={f.tagHi ?? ''} onChange={(e) => set('tagHi', e.target.value)} /></Field>
        <Field label="Title (English)"><Input value={f.titleEn ?? ''} onChange={(e) => set('titleEn', e.target.value)} /></Field>
        <Field label="शीर्षक (Hindi)"><Input className="hindi" value={f.titleHi ?? ''} onChange={(e) => set('titleHi', e.target.value)} /></Field>
        <Field label="Subtitle (English)"><Input value={f.subtitleEn ?? ''} onChange={(e) => set('subtitleEn', e.target.value)} /></Field>
        <Field label="उपशीर्षक (Hindi)"><Input className="hindi" value={f.subtitleHi ?? ''} onChange={(e) => set('subtitleHi', e.target.value)} /></Field>
        <Field label="Button (English)"><Input value={f.ctaEn ?? ''} onChange={(e) => set('ctaEn', e.target.value)} /></Field>
        <Field label="बटन (Hindi)"><Input className="hindi" value={f.ctaHi ?? ''} onChange={(e) => set('ctaHi', e.target.value)} /></Field>

        <Field label="Placement">
          <Select value={f.placement ?? 'HOME_CAROUSEL'} onChange={(e) => { set('placement', e.target.value as Banner['placement']); }}>
            <option value="HOME_CAROUSEL">Regular Carousel (Home)</option>
            <option value="HERO_CAROUSEL">Hero Carousel (Full-width, top of Home)</option>
            <option value="STORE_CAROUSEL">Practice Store Carousel</option>
            <option value="EVENT_AD">Event Ad</option>
          </Select>
        </Field>

        <Field label="Opens">
          <Select value={f.linkType ?? 'NONE'} onChange={(e) => { set('linkType', e.target.value as Banner['linkType']); set('linkTarget', null); }}>
            <option value="NONE">Nothing</option>
            <option value="TOURNAMENT">Tournament</option>
            {showLinkOptions && <><option value="SERIES">Test series</option><option value="EXAM">Exam</option></>}
            <option value="URL">Web link</option>
          </Select>
        </Field>
        <Field label="Target" error={missingTarget ? 'Select or enter a target' : undefined}>
          {f.linkType === 'SERIES' ? (
            <Select value={f.linkTarget ?? ''} onChange={(e) => set('linkTarget', e.target.value)}>
              <option value="">Select…</option>
              {series.data?.map((s) => <option key={s.slug} value={s.slug}>{s.titleEn} ({s.status})</option>)}
            </Select>
          ) : f.linkType === 'TOURNAMENT' ? (
            <Select value={f.linkTarget ?? ''} onChange={(e) => set('linkTarget', e.target.value)}>
              <option value="">Select…</option>
              {tournaments.data?.map((t) => <option key={t.slug} value={t.slug}>{t.titleEn} ({t.status})</option>)}
            </Select>
          ) : f.linkType === 'EXAM' && tax?.exams.length ? (
            <Select value={f.linkTarget ?? ''} onChange={(e) => set('linkTarget', e.target.value)}>
              <option value="">Select exam…</option>
              {tax.exams.map((ex) => <option key={ex.slug} value={ex.slug}>{ex.nameEn}</option>)}
            </Select>
          ) : (
            <Input value={f.linkTarget ?? ''} disabled={f.linkType === 'NONE'} onChange={(e) => set('linkTarget', e.target.value)} placeholder={f.linkType === 'URL' ? 'https://…' : f.linkType === 'NONE' ? 'No destination' : 'Exam slug'} />
          )}
        </Field>
        <Field label={isEventAd ? 'Show from' : 'Show from (optional)'}><Input type="datetime-local" value={toLocalInput(f.startsAt)} onChange={(e) => set('startsAt', fromLocalInput(e.target.value) || null)} /></Field>
        <Field label={isEventAd ? 'Show until' : 'Show until (optional)'}><Input type="datetime-local" value={toLocalInput(f.endsAt)} onChange={(e) => set('endsAt', fromLocalInput(e.target.value) || null)} /></Field>

        <div className="md:col-span-2">
          <Field label="Image / ad creative (optional — uploaded wide image or direct URL)">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-3">
                {f.imageUrl && <img src={mediaUrl(f.imageUrl)} alt="Banner creative preview" className="h-20 w-36 rounded-lg border border-gray-200 object-cover" />}
                <label className="relative inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-gray-300 px-3 py-2 text-xs font-semibold text-gray-700 focus-within:outline focus-within:outline-2 focus-within:outline-amber-500 hover:bg-gray-50 dark:text-slate-200">
                  {uploading ? 'Uploading…' : f.imageUrl ? 'Replace image' : 'Upload image'}
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
                </label>
                {f.imageUrl && <Button variant="ghost" size="sm" onClick={() => set('imageUrl', null)}>Remove</Button>}
              </div>
              <Input
                value={f.imageUrl ?? ''}
                onChange={(e) => set('imageUrl', e.target.value || null)}
                placeholder="https://example.com/banner.jpg or /uploads/banners/..."
              />
            </div>
          </Field>
          <div className="mt-2"><ErrorBox error={uploadError} /></div>
        </div>

        <div className="md:col-span-2">
          <Field label="Video (optional, MP4/WebM — autoplays muted, tap to unmute)">
            <div className="flex flex-wrap items-center gap-3">
              {f.videoUrl && <video src={mediaUrl(f.videoUrl)} className="h-20 rounded-lg border border-gray-100" controls />}
              <label className="relative inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-gray-300 px-3 py-2 text-xs font-semibold text-gray-600 focus-within:outline focus-within:outline-2 focus-within:outline-amber-500 hover:bg-gray-50">
                {videoUploading ? 'Uploading…' : f.videoUrl ? 'Replace video' : 'Upload video'}
                <input type="file" accept="video/mp4,video/webm" className="sr-only" onChange={(e) => e.target.files?.[0] && void uploadVideo(e.target.files[0])} />
              </label>
              {f.videoUrl && <Button variant="ghost" size="sm" onClick={() => set('videoUrl', null)}>Remove</Button>}
            </div>
          </Field>
          <div className="mt-2"><ErrorBox error={videoUploadError} /></div>
        </div>

        <div className="md:col-span-2">
          <Field label="Interactive Overlay (optional)">
            <div className="space-y-3">
              <Select value={f.interactiveOverlay?.type ?? ''} onChange={(e) => {
                const type = e.target.value as 'COUNTDOWN' | 'CTA' | 'PROGRESS' | '';
                set('interactiveOverlay', type ? { type, config: f.interactiveOverlay?.config ?? {} } : undefined);
              }}>
                <option value="">None</option>
                <option value="COUNTDOWN">Countdown Timer</option>
                <option value="CTA">Interactive CTA Pill</option>
                <option value="PROGRESS">Progress Bar</option>
              </Select>
              {f.interactiveOverlay?.type === 'COUNTDOWN' && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="Target Date (ISO)"><Input value={String(f.interactiveOverlay.config.targetDate ?? '')} onChange={(e) => set('interactiveOverlay', { ...f.interactiveOverlay!, config: { ...f.interactiveOverlay!.config, targetDate: e.target.value } })} placeholder="2026-12-31T23:59:59Z" /></Field>
                  <Field label="Countdown Label"><Input value={String(f.interactiveOverlay.config.label ?? '')} onChange={(e) => set('interactiveOverlay', { ...f.interactiveOverlay!, config: { ...f.interactiveOverlay!.config, label: e.target.value } })} placeholder="Ends in" /></Field>
                </div>
              )}
              {f.interactiveOverlay?.type === 'CTA' && (
                <div className="grid gap-2 sm:grid-cols-3">
                  <Field label="Overlay CTA EN"><Input value={String(f.interactiveOverlay.config.labelEn ?? '')} onChange={(e) => set('interactiveOverlay', { ...f.interactiveOverlay!, config: { ...f.interactiveOverlay!.config, labelEn: e.target.value } })} placeholder="Join Now" /></Field>
                  <Field label="Overlay CTA HI"><Input className="hindi" value={String(f.interactiveOverlay.config.labelHi ?? '')} onChange={(e) => set('interactiveOverlay', { ...f.interactiveOverlay!, config: { ...f.interactiveOverlay!.config, labelHi: e.target.value } })} placeholder="अभी जुड़ें" /></Field>
                  <Field label="Badge / Accent Text"><Input value={String(f.interactiveOverlay.config.badge ?? '')} onChange={(e) => set('interactiveOverlay', { ...f.interactiveOverlay!, config: { ...f.interactiveOverlay!.config, badge: e.target.value } })} placeholder="Limited Seats" /></Field>
                </div>
              )}
              {f.interactiveOverlay?.type === 'PROGRESS' && (
                <div className="grid gap-2 sm:grid-cols-3">
                  <Field label="Current"><Input type="number" value={Number(f.interactiveOverlay.config.current ?? 0)} onChange={(e) => set('interactiveOverlay', { ...f.interactiveOverlay!, config: { ...f.interactiveOverlay!.config, current: Number(e.target.value) } })} /></Field>
                  <Field label="Target"><Input type="number" value={Number(f.interactiveOverlay.config.target ?? 100)} onChange={(e) => set('interactiveOverlay', { ...f.interactiveOverlay!, config: { ...f.interactiveOverlay!.config, target: Number(e.target.value) } })} /></Field>
                  <Field label="Label"><Input value={String(f.interactiveOverlay.config.label ?? '')} onChange={(e) => set('interactiveOverlay', { ...f.interactiveOverlay!, config: { ...f.interactiveOverlay!.config, label: e.target.value } })} placeholder="Registrations" /></Field>
                </div>
              )}
            </div>
          </Field>
        </div>

        <Field label="Background colour"><Input type="color" value={f.color ?? '#F59E0B'} onChange={(e) => set('color', e.target.value)} className="h-12 p-1" /></Field>
        <Field label="Position"><DraftNumberInput integer value={f.sortOrder ?? 0} onCommit={(n) => set('sortOrder', n)} /></Field>
        <Toggle checked={f.active ?? !isEventAd} onChange={(v) => set('active', v)} label={isEventAd ? 'Activate during scheduled window' : 'Visible'} />
      </div>
      <div className="mt-4"><ErrorBox error={save.error} /></div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={() => save.mutate()} disabled={!canSubmit}>{save.isPending ? 'Saving…' : 'Save'}</Button>
      </div>
    </Modal>
  );
}
