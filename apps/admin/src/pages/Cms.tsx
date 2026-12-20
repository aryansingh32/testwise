import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { bannerSchema, HomeSectionKey, homeSectionUpdateSchema, type HomeSectionKey as HomeSectionKeyType } from '@testwise/shared';
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  cx,
  DraftNumberInput,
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
  Textarea,
  Toggle,
  toLocalInput,
} from '../components/ui';
import { api, can, resolveMediaUrl as mediaUrl } from '../lib/api';
import { useTaxonomy } from '../lib/hooks';

function isDarkHex(hex?: string | null) {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return true;
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.42;
}

export type BannerPlacementValue = 'HOME_CAROUSEL' | 'EVENT_AD' | 'HERO_CAROUSEL' | 'STORE_CAROUSEL' | 'EXAM_HUB';

export interface Banner {
  id: string;
  tagEn: string | null;
  tagHi: string | null;
  titleEn: string;
  titleHi: string | null;
  subtitleEn: string | null;
  subtitleHi: string | null;
  ctaEn: string | null;
  ctaHi: string | null;
  color: string;
  imageUrl: string | null;
  videoUrl: string | null;
  linkType: 'NONE' | 'TOURNAMENT' | 'EXAM' | 'SERIES' | 'URL';
  linkTarget: string | null;
  examId?: string | null;
  exam?: { id: string; slug: string; nameEn: string } | null;
  placement?: BannerPlacementValue;
  sortOrder: number;
  active: boolean;
  startsAt: string | null;
  endsAt: string | null;
  interactiveOverlay?: {
    type: 'COUNTDOWN' | 'CTA' | 'PROGRESS';
    config: Record<string, unknown>;
  };
}

type LayoutVariantValue = 'AUTO' | 'GRID' | 'LIST' | 'COMPACT' | 'CAROUSEL';

interface ServerSection {
  key: HomeSectionKeyType;
  titleEn: string;
  titleHi: string | null;
  subtitleEn?: string | null;
  subtitleHi?: string | null;
  ctaLabelEn?: string | null;
  ctaLabelHi?: string | null;
  layoutVariant?: string | null;
  maxItems?: number | null;
  config?: Record<string, unknown> | null;
  enabled: boolean;
  sortOrder: number;
}

interface SectionDraft {
  key: HomeSectionKeyType;
  titleEn: string;
  titleHi: string;
  subtitleEn: string;
  subtitleHi: string;
  ctaLabelEn: string;
  ctaLabelHi: string;
  layoutVariant: LayoutVariantValue;
  maxItems: number | null;
  configText: string;
  configError: string | null;
  enabled: boolean;
  sortOrder: number;
}

const VALID_LAYOUT_VARIANTS: readonly LayoutVariantValue[] = ['AUTO', 'GRID', 'LIST', 'COMPACT', 'CAROUSEL'];

const LAYOUT_VARIANT_LABELS: Record<LayoutVariantValue, string> = {
  AUTO: 'Auto (default)',
  GRID: 'Grid',
  LIST: 'List',
  COMPACT: 'Compact',
  CAROUSEL: 'Carousel / Rail',
};

const ALL_HOME_SECTION_KEYS = Object.values(HomeSectionKey) as HomeSectionKeyType[];

const HOME_SECTION_META: Record<
  HomeSectionKeyType,
  { defaultTitleEn: string; defaultTitleHi: string; defaultSubtitleEn?: string; defaultCtaEn?: string; help: string }
> = {
  QUICK_ACTIONS: {
    defaultTitleEn: 'Quick Actions',
    defaultTitleHi: 'त्वरित कार्य',
    defaultSubtitleEn: 'Jump directly into Practice, PYQs, Mistakes or Compete',
    help: 'Primary shortcuts rail at the top of Home',
  },
  CONTINUE_LEARNING: {
    defaultTitleEn: 'Continue Learning',
    defaultTitleHi: 'पढ़ाई जारी रखें',
    defaultCtaEn: 'Resume',
    help: 'In-progress tests and enrolled series progress',
  },
  MY_BOOKINGS: {
    defaultTitleEn: 'My Scheduled Rooms',
    defaultTitleHi: 'मेरे शेड्यूल्ड रूम',
    defaultCtaEn: 'View rooms',
    help: 'Active Stake Duel bookings and upcoming registered rooms',
  },
  WALLET_HIGHLIGHT: {
    defaultTitleEn: 'Wallet & Coins',
    defaultTitleHi: 'वॉलेट और कॉइन',
    defaultCtaEn: 'Open Wallet',
    help: 'Coin balance highlight and rewards summary strip',
  },
  POPULAR_EXAMS: {
    defaultTitleEn: 'Popular Exams',
    defaultTitleHi: 'लोकप्रिय परीक्षाएँ',
    defaultSubtitleEn: 'Explore Exam Hubs for syllabus, PYQs & mocks',
    defaultCtaEn: 'All Exams',
    help: 'Exam Hub cards & aspirant shortcuts',
  },
  LIVE_TOURNAMENTS: {
    defaultTitleEn: 'Test Wars',
    defaultTitleHi: 'टेस्ट वॉर्स',
    defaultCtaEn: 'All Events',
    help: 'Live and upcoming Test Wars with countdowns',
  },
  STAKE_DUELS: {
    defaultTitleEn: 'Stake Duels',
    defaultTitleHi: 'स्टेक ड्यूल्स',
    defaultSubtitleEn: '1v1 skill battles with scheduled entry slots',
    defaultCtaEn: 'Browse Duels',
    help: 'Open 1v1 coin duel rooms and live waitlists',
  },
  TEST_SERIES_SPOTLIGHT: {
    defaultTitleEn: 'Test Series Spotlight',
    defaultTitleHi: 'टेस्ट सीरीज़ स्पॉटलाइट',
    defaultSubtitleEn: 'Full-length mock packs & PYQ series',
    defaultCtaEn: 'Visit Store',
    help: 'Curated Practice Store test series spotlight',
  },
  DAILY_MISSIONS: {
    defaultTitleEn: 'Daily Missions',
    defaultTitleHi: 'दैनिक मिशन',
    help: 'Streak and daily missions (configured in Settings → Daily missions)',
  },
  MISTAKES_REMINDER: {
    defaultTitleEn: 'Mistakes Notebook',
    defaultTitleHi: 'गलतियों की नोटबुक',
    defaultSubtitleEn: 'Reattempt unresolved mistakes & export branded PDF',
    defaultCtaEn: 'Open Notebook',
    help: 'Unresolved mistakes count and quick revision/PDF export prompt',
  },
  LEADERBOARD: {
    defaultTitleEn: 'Arena Leaderboard',
    defaultTitleHi: 'एरिना लीडरबोर्ड',
    defaultCtaEn: 'Full Standings',
    help: 'Top students by XP (size set in Settings → XP)',
  },
};

function normalizeLayoutVariant(raw?: string | null): LayoutVariantValue {
  if (raw && (VALID_LAYOUT_VARIANTS as readonly string[]).includes(raw)) {
    return raw as LayoutVariantValue;
  }
  return 'AUTO';
}

function parseConfigJson(raw: string): { value: Record<string, unknown> | null; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { value: null, error: null };
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { value: null, error: 'Config must be a JSON object (e.g. {"columns": 2}).' };
    }
    return { value: parsed as Record<string, unknown>, error: null };
  } catch {
    return { value: null, error: 'Invalid JSON syntax.' };
  }
}

function toSectionDraft(s: ServerSection): SectionDraft {
  return {
    key: s.key,
    titleEn: s.titleEn ?? '',
    titleHi: s.titleHi ?? '',
    subtitleEn: s.subtitleEn ?? '',
    subtitleHi: s.subtitleHi ?? '',
    ctaLabelEn: s.ctaLabelEn ?? '',
    ctaLabelHi: s.ctaLabelHi ?? '',
    layoutVariant: normalizeLayoutVariant(s.layoutVariant),
    maxItems: s.maxItems ?? null,
    configText: s.config && Object.keys(s.config).length > 0 ? JSON.stringify(s.config, null, 2) : '',
    configError: null,
    enabled: Boolean(s.enabled),
    sortOrder: Number.isFinite(s.sortOrder) ? s.sortOrder : 0,
  };
}

function createDefaultDraft(key: HomeSectionKeyType, sortOrder: number): SectionDraft {
  const meta = HOME_SECTION_META[key];
  return {
    key,
    titleEn: meta.defaultTitleEn,
    titleHi: meta.defaultTitleHi,
    subtitleEn: meta.defaultSubtitleEn ?? '',
    subtitleHi: '',
    ctaLabelEn: meta.defaultCtaEn ?? '',
    ctaLabelHi: '',
    layoutVariant: 'AUTO',
    maxItems: null,
    configText: '',
    configError: null,
    enabled: true,
    sortOrder,
  };
}

function serializeDraftsForPayload(drafts: SectionDraft[]) {
  return drafts.map((d) => {
    const parsedConfig = parseConfigJson(d.configText);
    return {
      key: d.key,
      titleEn: d.titleEn.trim(),
      titleHi: d.titleHi.trim() || null,
      subtitleEn: d.subtitleEn.trim() || null,
      subtitleHi: d.subtitleHi.trim() || null,
      ctaLabelEn: d.ctaLabelEn.trim() || null,
      ctaLabelHi: d.ctaLabelHi.trim() || null,
      layoutVariant: d.layoutVariant,
      maxItems: d.maxItems && d.maxItems >= 1 ? Math.min(24, Math.trunc(d.maxItems)) : null,
      config: parsedConfig.value,
      enabled: d.enabled,
      sortOrder: Math.trunc(d.sortOrder),
    };
  });
}

export function CmsPage() {
  const qc = useQueryClient();
  const writable = can('cms.write');
  const banners = useQuery({ queryKey: ['banners'], queryFn: () => api<Banner[]>('/v1/admin/cms/banners') });
  const sectionsQ = useQuery({ queryKey: ['sections'], queryFn: () => api<ServerSection[]>('/v1/admin/cms/sections') });
  const { data: tax } = useTaxonomy(can('content.read'));

  const [sections, setSections] = useState<SectionDraft[]>([]);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [addSectionKey, setAddSectionKey] = useState<HomeSectionKeyType | ''>('');
  const [sectionValidationError, setSectionValidationError] = useState<unknown>(null);
  const [editing, setEditing] = useState<Partial<Banner> | null>(null);

  const serverBaseline = useMemo(
    () => (sectionsQ.data ?? []).map((s) => toSectionDraft(s)),
    [sectionsQ.data],
  );

  useEffect(() => {
    if (!sectionsQ.data) return;
    setSections((curr) => (curr.length === 0 ? serverBaseline : curr));
  }, [sectionsQ.data, serverBaseline]);

  const examMap = useMemo(() => {
    const map = new Map<string, { nameEn: string; slug: string }>();
    for (const ex of tax?.exams ?? []) {
      map.set(ex.id, { nameEn: ex.nameEn, slug: ex.slug });
    }
    return map;
  }, [tax?.exams]);

  const missingKeys = useMemo(
    () => ALL_HOME_SECTION_KEYS.filter((k) => !sections.some((s) => s.key === k)),
    [sections],
  );

  useEffect(() => {
    if (missingKeys.length === 0) {
      if (addSectionKey) setAddSectionKey('');
    } else if (!addSectionKey || !missingKeys.includes(addSectionKey)) {
      setAddSectionKey(missingKeys[0]);
    }
  }, [missingKeys, addSectionKey]);

  const hasConfigErrors = sections.some((s) => s.configError !== null);

  const saveSections = useMutation({
    mutationFn: (payload: ReturnType<typeof serializeDraftsForPayload>) =>
      api<ServerSection[]>('/v1/admin/cms/sections', {
        method: 'PUT',
        json: { sections: payload },
      }),
    onSuccess: (next) => {
      setSectionValidationError(null);
      if (Array.isArray(next)) {
        setSections(next.map((s) => toSectionDraft(s)));
      }
      void qc.invalidateQueries({ queryKey: ['sections'] });
    },
  });

  const handleSaveSections = () => {
    if (hasConfigErrors || saveSections.isPending) return;
    const payload = serializeDraftsForPayload(sections);
    const parsed = homeSectionUpdateSchema.safeParse({ sections: payload });
    if (!parsed.success) {
      setSectionValidationError({ issues: parsed.error.issues });
      return;
    }
    setSectionValidationError(null);
    saveSections.mutate(payload);
  };

  const del = useMutation({
    mutationFn: (id: string) => api(`/v1/admin/cms/banners/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['banners'] }),
  });

  const move = (i: number, d: -1 | 1) => {
    const next = [...sections];
    const target = i + d;
    if (target < 0 || target >= next.length) return;
    [next[i], next[target]] = [next[target], next[i]];
    setSections(next.map((item, idx) => ({ ...item, sortOrder: idx })));
  };

  const updateSection = (key: HomeSectionKeyType, patch: Partial<SectionDraft>) => {
    setSections((curr) => curr.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  };

  const addMissingSection = (key: HomeSectionKeyType) => {
    if (sections.some((s) => s.key === key)) return;
    const nextOrder = sections.length > 0 ? Math.max(...sections.map((s) => s.sortOrder)) + 1 : 0;
    setSections((curr) => [...curr, createDefaultDraft(key, nextOrder)]);
    setExpandedKeys((curr) => ({ ...curr, [key]: true }));
  };

  const addAllMissingSections = () => {
    if (missingKeys.length === 0) return;
    let nextOrder = sections.length > 0 ? Math.max(...sections.map((s) => s.sortOrder)) + 1 : 0;
    const additions = missingKeys.map((k) => createDefaultDraft(k, nextOrder++));
    setSections((curr) => [...curr, ...additions]);
  };

  const sectionsDirty = useMemo(
    () =>
      JSON.stringify(serializeDraftsForPayload(sections)) !==
      JSON.stringify(serializeDraftsForPayload(serverBaseline)),
    [sections, serverBaseline],
  );

  const carousel =
    banners.data?.filter(
      (banner) =>
        banner.placement !== 'EVENT_AD' &&
        banner.placement !== 'STORE_CAROUSEL' &&
        banner.placement !== 'EXAM_HUB',
    ) ?? [];
  const examHubBanners = banners.data?.filter((banner) => banner.placement === 'EXAM_HUB') ?? [];
  const storeCarousel = banners.data?.filter((banner) => banner.placement === 'STORE_CAROUSEL') ?? [];
  const eventAds = banners.data?.filter((banner) => banner.placement === 'EVENT_AD') ?? [];
  const bannerActions = {
    onEdit: writable ? setEditing : undefined,
    onDelete: writable ? del.mutate : undefined,
    deleting: del.isPending,
    examMap,
  };

  return (
    <>
      <PageHeader
        title="Home & Exam Hub CMS"
        subtitle="Manage home carousel banners, Exam Hub promos, scheduled event ads, and all 11 Home screen sections."
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.05fr)_minmax(440px,1fr)]">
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
                    onClick={() =>
                      setEditing({
                        placement: 'HERO_CAROUSEL',
                        color: '#1E3A8A',
                        linkType: 'NONE',
                        active: true,
                        sortOrder: carousel.length,
                      })
                    }
                  >
                    <Plus size={14} aria-hidden="true" /> Hero slide
                  </Button>
                  <Button
                    size="sm"
                    onClick={() =>
                      setEditing({
                        placement: 'HOME_CAROUSEL',
                        color: '#F59E0B',
                        linkType: 'NONE',
                        active: true,
                        sortOrder: carousel.length,
                      })
                    }
                  >
                    <Plus size={14} aria-hidden="true" /> Banner
                  </Button>
                </div>
              )
            }
          >
            {banners.data ? (
              <BannerList items={carousel} empty="No carousel banners." {...bannerActions} />
            ) : (
              <QueryNotice
                error={banners.error}
                onRetry={() => void banners.refetch()}
                loadingLabel="Loading banners…"
              />
            )}
          </Card>

          <Card
            title="Exam Hub banners"
            actions={
              writable && (
                <Button
                  size="sm"
                  onClick={() =>
                    setEditing({
                      placement: 'EXAM_HUB',
                      color: '#0B1530',
                      linkType: 'EXAM',
                      active: true,
                      sortOrder: examHubBanners.length,
                    })
                  }
                >
                  <Plus size={14} aria-hidden="true" /> Exam Hub banner
                </Button>
              )
            }
          >
            <p className="mb-4 text-sm text-gray-600">
              Promotional banners shown inside Exam Hubs. Target a specific Exam or leave global across all hubs.
            </p>
            {banners.data && (
              <BannerList items={examHubBanners} empty="No Exam Hub banners yet." {...bannerActions} />
            )}
          </Card>

          <Card
            title="Practice Store banners"
            actions={
              writable && (
                <Button
                  size="sm"
                  onClick={() =>
                    setEditing({
                      placement: 'STORE_CAROUSEL',
                      color: '#0F172A',
                      linkType: 'SERIES',
                      active: true,
                      sortOrder: storeCarousel.length,
                    })
                  }
                >
                  <Plus size={14} aria-hidden="true" /> Store banner
                </Button>
              )
            }
          >
            <p className="mb-4 text-sm text-gray-600">
              Promotional banners shown in the Practice Store marketplace carousel.
            </p>
            {banners.data && (
              <BannerList items={storeCarousel} empty="No Practice Store banners yet." {...bannerActions} />
            )}
          </Card>

          <Card
            title="Special event ads"
            actions={
              writable && (
                <Button
                  size="sm"
                  onClick={() =>
                    setEditing({
                      placement: 'EVENT_AD',
                      color: '#24355A',
                      linkType: 'NONE',
                      active: false,
                      sortOrder: eventAds.length,
                    })
                  }
                >
                  <Plus size={14} aria-hidden="true" /> Event ad
                </Button>
              )
            }
          >
            <p className="mb-4 text-sm text-gray-600">
              Active event ads appear above Continue on Home during their scheduled window.
            </p>
            {banners.data && <BannerList items={eventAds} empty="No event ads scheduled." {...bannerActions} />}
          </Card>
        </div>

        <Card
          title={
            <span className="flex flex-wrap items-center gap-2">
              Home sections ({sections.length}/{ALL_HOME_SECTION_KEYS.length})
              {sectionsDirty && <Badge tone="amber">Unsaved changes</Badge>}
            </span>
          }
          actions={
            writable && missingKeys.length > 0 && (
              <Button size="sm" variant="secondary" onClick={addAllMissingSections}>
                <Plus size={14} aria-hidden="true" /> Add all {missingKeys.length} missing
              </Button>
            )
          }
        >
          {sectionsQ.error || sectionsQ.isLoading ? (
            <QueryNotice
              error={sectionsQ.error}
              onRetry={() => void sectionsQ.refetch()}
              loadingLabel="Loading sections…"
            />
          ) : (
            <div className="space-y-4">
              {writable && missingKeys.length > 0 && (
                <div className="flex flex-wrap items-end gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3 dark:border-slate-600 dark:bg-slate-800/40">
                  <Field label="Add missing section key" className="min-w-[200px] flex-1">
                    <Select
                      value={addSectionKey}
                      onChange={(e) => setAddSectionKey(e.target.value as HomeSectionKeyType)}
                    >
                      {missingKeys.map((k) => (
                        <option key={k} value={k}>
                          {k} — {HOME_SECTION_META[k].defaultTitleEn}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!addSectionKey}
                    onClick={() => addSectionKey && addMissingSection(addSectionKey)}
                  >
                    <Plus size={14} aria-hidden="true" /> Add section
                  </Button>
                </div>
              )}

              <ul className="space-y-3">
                {sections.map((s, i) => {
                  const isExpanded = Boolean(expandedKeys[s.key]);
                  const meta = HOME_SECTION_META[s.key];
                  return (
                    <li
                      key={s.key}
                      className={cx(
                        'rounded-xl border p-3 transition-colors',
                        s.configError
                          ? 'border-rose-300 bg-rose-50/40 dark:border-rose-700'
                          : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900/30',
                      )}
                    >
                      <div className="flex items-start gap-2">
                        <div className="flex flex-col gap-1 pt-0.5">
                          <button
                            type="button"
                            disabled={!writable || i === 0}
                            onClick={() => move(i, -1)}
                            className="flex min-h-9 min-w-9 items-center justify-center rounded text-gray-500 hover:bg-gray-100 hover:text-ink disabled:opacity-25"
                            aria-label={`Move ${s.titleEn || s.key} up`}
                          >
                            <ArrowUp size={15} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={!writable || i === sections.length - 1}
                            onClick={() => move(i, 1)}
                            className="flex min-h-9 min-w-9 items-center justify-center rounded text-gray-500 hover:bg-gray-100 hover:text-ink disabled:opacity-25"
                            aria-label={`Move ${s.titleEn || s.key} down`}
                          >
                            <ArrowDown size={15} aria-hidden="true" />
                          </button>
                        </div>

                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs font-bold text-slate-700 dark:text-slate-200">
                                {s.key}
                              </span>
                              <Badge tone="gray">#{s.sortOrder}</Badge>
                              <Badge tone="blue">{s.layoutVariant}</Badge>
                              {s.maxItems != null && <Badge tone="amber">Max {s.maxItems}</Badge>}
                              {s.configError && <Badge tone="red">Invalid JSON</Badge>}
                            </div>
                            <Toggle
                              checked={s.enabled}
                              ariaLabel={`Show ${s.titleEn || s.key} section`}
                              disabled={!writable}
                              onChange={(v) => updateSection(s.key, { enabled: v })}
                            />
                          </div>

                          <div className="grid gap-2 sm:grid-cols-2">
                            <Input
                              aria-label={`${s.key} English title`}
                              placeholder="Title (English)"
                              maxLength={80}
                              value={s.titleEn}
                              disabled={!writable}
                              onChange={(e) => updateSection(s.key, { titleEn: e.target.value })}
                            />
                            <Input
                              aria-label={`${s.key} Hindi title`}
                              placeholder="शीर्षक (Hindi)"
                              maxLength={80}
                              className="hindi"
                              value={s.titleHi}
                              disabled={!writable}
                              onChange={(e) => updateSection(s.key, { titleHi: e.target.value })}
                            />
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs text-gray-500">{meta?.help}</p>
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() =>
                                setExpandedKeys((curr) => ({ ...curr, [s.key]: !isExpanded }))
                              }
                              className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-amber-800 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-slate-800"
                            >
                              {isExpanded ? 'Hide layout & config' : 'Layout, subtitles & config'}
                              {isExpanded ? (
                                <ChevronUp size={14} aria-hidden="true" />
                              ) : (
                                <ChevronDown size={14} aria-hidden="true" />
                              )}
                            </button>
                          </div>

                          {isExpanded && (
                            <div className="space-y-3 border-t border-slate-100 pt-3 dark:border-slate-700/70">
                              <div className="grid gap-3 sm:grid-cols-2">
                                <Field label="Subtitle (English)">
                                  <Input
                                    maxLength={180}
                                    value={s.subtitleEn}
                                    disabled={!writable}
                                    placeholder="Optional subtitle"
                                    onChange={(e) => updateSection(s.key, { subtitleEn: e.target.value })}
                                  />
                                </Field>
                                <Field label="उपशीर्षक (Hindi)">
                                  <Input
                                    maxLength={180}
                                    className="hindi"
                                    value={s.subtitleHi}
                                    disabled={!writable}
                                    placeholder="वैकल्पिक उपशीर्षक"
                                    onChange={(e) => updateSection(s.key, { subtitleHi: e.target.value })}
                                  />
                                </Field>
                                <Field label="CTA Label (English)">
                                  <Input
                                    maxLength={40}
                                    value={s.ctaLabelEn}
                                    disabled={!writable}
                                    placeholder="View all"
                                    onChange={(e) => updateSection(s.key, { ctaLabelEn: e.target.value })}
                                  />
                                </Field>
                                <Field label="बटन टेक्स्ट (Hindi)">
                                  <Input
                                    maxLength={40}
                                    className="hindi"
                                    value={s.ctaLabelHi}
                                    disabled={!writable}
                                    placeholder="सभी देखें"
                                    onChange={(e) => updateSection(s.key, { ctaLabelHi: e.target.value })}
                                  />
                                </Field>
                              </div>

                              <div className="grid gap-3 sm:grid-cols-3">
                                <Field label="Layout Variant">
                                  <Select
                                    value={s.layoutVariant}
                                    disabled={!writable}
                                    onChange={(e) =>
                                      updateSection(s.key, {
                                        layoutVariant: e.target.value as LayoutVariantValue,
                                      })
                                    }
                                  >
                                    {VALID_LAYOUT_VARIANTS.map((lv) => (
                                      <option key={lv} value={lv}>
                                        {LAYOUT_VARIANT_LABELS[lv]}
                                      </option>
                                    ))}
                                  </Select>
                                </Field>
                                <Field label="Max Items (1–24)" hint="Blank = Auto">
                                  <Input
                                    type="number"
                                    min={1}
                                    max={24}
                                    className="tabular-nums"
                                    disabled={!writable}
                                    placeholder="Auto"
                                    value={s.maxItems ?? ''}
                                    onChange={(e) => {
                                      const raw = e.target.value.trim();
                                      if (!raw) {
                                        updateSection(s.key, { maxItems: null });
                                        return;
                                      }
                                      const parsed = Number(raw);
                                      if (Number.isFinite(parsed)) {
                                        updateSection(s.key, {
                                          maxItems: Math.max(1, Math.min(24, Math.trunc(parsed))),
                                        });
                                      }
                                    }}
                                  />
                                </Field>
                                <Field label="Sort Order">
                                  <DraftNumberInput
                                    integer
                                    disabled={!writable}
                                    value={s.sortOrder}
                                    onCommit={(sortOrder) => updateSection(s.key, { sortOrder })}
                                  />
                                </Field>
                              </div>

                              <Field
                                label="Section Config JSON (optional)"
                                error={s.configError ?? undefined}
                                hint='Optional JSON object passed to the Home renderer (e.g. {"showBadges": true})'
                              >
                                <Textarea
                                  rows={3}
                                  className="font-mono text-xs"
                                  disabled={!writable}
                                  placeholder="{}"
                                  value={s.configText}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    const parsed = parseConfigJson(raw);
                                    updateSection(s.key, {
                                      configText: raw,
                                      configError: parsed.error,
                                    });
                                  }}
                                />
                              </Field>
                            </div>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="mt-3 space-y-2">
            <ErrorBox error={sectionValidationError} />
            <ErrorBox error={saveSections.error} />
          </div>

          {writable && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                disabled={!sectionsDirty || hasConfigErrors || saveSections.isPending}
                onClick={handleSaveSections}
              >
                {saveSections.isPending ? 'Saving…' : 'Save home sections'}
              </Button>
              {sectionsDirty && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={saveSections.isPending}
                  onClick={() => {
                    setSections(serverBaseline);
                    setSectionValidationError(null);
                  }}
                >
                  <RotateCcw size={14} aria-hidden="true" /> Discard
                </Button>
              )}
            </div>
          )}
        </Card>
      </div>
      {editing && <BannerForm initial={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

export function BannerList({
  items,
  empty,
  onEdit,
  onDelete,
  deleting,
  examMap,
}: {
  items: Banner[];
  empty: string;
  onEdit?: (banner: Banner) => void;
  onDelete?: (id: string) => void;
  deleting?: boolean;
  examMap?: Map<string, { nameEn: string; slug: string }>;
}) {
  const { data: tax } = useTaxonomy(!examMap && can('content.read'));
  const resolvedExamMap = useMemo(() => {
    if (examMap) return examMap;
    const map = new Map<string, { nameEn: string; slug: string }>();
    for (const ex of tax?.exams ?? []) map.set(ex.id, { nameEn: ex.nameEn, slug: ex.slug });
    return map;
  }, [examMap, tax?.exams]);

  const [confirmDelete, setConfirmDelete] = useState<Banner | null>(null);

  if (!items.length) return <Empty>{empty}</Empty>;
  const now = Date.now();

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        {items.map((b) => {
          const status = !b.active
            ? 'Hidden'
            : b.endsAt && Date.parse(b.endsAt) <= now
              ? 'Ended'
              : b.startsAt && Date.parse(b.startsAt) > now
                ? 'Scheduled'
                : 'Visible';
          const imgSrc = mediaUrl(b.imageUrl);
          const darkTextSurface = !imgSrc && !isDarkHex(b.color);
          const linkedExam = b.exam ?? (b.examId ? resolvedExamMap.get(b.examId) : undefined);
          return (
            <div key={b.id} className="overflow-hidden rounded-2xl border border-gray-200 dark:border-slate-700">
              <div
                className={darkTextSurface ? 'relative min-h-28 p-4 text-slate-900' : 'relative min-h-28 p-4 text-white'}
                style={{ background: b.color }}
              >
                {imgSrc && <img src={imgSrc} alt="" className="absolute inset-0 h-full w-full object-cover" />}
                {(!darkTextSurface || imgSrc) && <div className="absolute inset-0 bg-slate-950/60" />}
                <div className="relative space-y-1">
                  {b.tagEn && (
                    <span
                      className={
                        darkTextSurface
                          ? 'inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-900'
                          : 'inline-block rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-bold uppercase text-white'
                      }
                    >
                      {b.tagEn}
                    </span>
                  )}
                  <p className="break-words text-lg font-extrabold leading-tight">{b.titleEn}</p>
                  <p className={darkTextSurface ? 'break-words text-xs text-slate-600' : 'break-words text-xs text-white/90'}>
                    {b.subtitleEn}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-gray-600">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={status === 'Visible' ? 'green' : status === 'Scheduled' ? 'blue' : 'gray'}>
                      {status}
                    </Badge>
                    {b.placement === 'HERO_CAROUSEL' && <Badge tone="indigo">Hero</Badge>}
                    {b.placement === 'STORE_CAROUSEL' && <Badge tone="amber">Store</Badge>}
                    {b.placement === 'EXAM_HUB' && <Badge tone="blue">Exam Hub</Badge>}
                    {b.examId && (
                      <Badge tone="violet">
                        {linkedExam ? linkedExam.nameEn : `Exam: ${b.examId.slice(0, 8)}`}
                      </Badge>
                    )}
                    {b.videoUrl && <Badge tone="violet">Video</Badge>}
                    {b.interactiveOverlay?.type && <Badge tone="amber">{b.interactiveOverlay.type}</Badge>}
                  </div>
                  {b.placement === 'EVENT_AD' && b.startsAt && b.endsAt && (
                    <p>
                      {fmtDate(b.startsAt)} → {fmtDate(b.endsAt)}
                    </p>
                  )}
                </div>
                {onEdit && onDelete && (
                  <div className="flex shrink-0 gap-1">
                    <Button size="sm" variant="ghost" onClick={() => onEdit(b)} aria-label={`Edit ${b.titleEn}`}>
                      <Pencil size={15} aria-hidden="true" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={deleting}
                      onClick={() => setConfirmDelete(b)}
                      aria-label={`Delete ${b.titleEn}`}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <Modal open={Boolean(confirmDelete)} onClose={() => setConfirmDelete(null)} title="Delete banner?">
        {confirmDelete && (
          <div className="space-y-4">
            <p className="text-sm text-slate-700 dark:text-slate-200">
              Permanently delete banner <strong>“{confirmDelete.titleEn}”</strong>?
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={deleting} onClick={() => setConfirmDelete(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                disabled={deleting}
                onClick={() => {
                  const id = confirmDelete.id;
                  setConfirmDelete(null);
                  onDelete?.(id);
                }}
              >
                {deleting ? 'Deleting…' : 'Delete Banner'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

export function BannerForm({ initial, onClose }: { initial: Partial<Banner>; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<Partial<Banner>>(initial);
  const isEventAd = f.placement === 'EVENT_AD';
  const isHeroCarousel = f.placement === 'HERO_CAROUSEL';
  const isExamHub = f.placement === 'EXAM_HUB';
  const set = <K extends keyof Banner>(k: K, v: Banner[K]) => setF((p) => ({ ...p, [k]: v }));
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<unknown>(null);
  const [videoUploading, setVideoUploading] = useState(false);
  const [videoUploadError, setVideoUploadError] = useState<unknown>(null);
  const [validationError, setValidationError] = useState<unknown>(null);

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

  const tournaments = useQuery({
    queryKey: ['tournaments', '', ''],
    queryFn: () => api<{ slug: string; titleEn: string; status: string }[]>('/v1/admin/tournaments'),
    enabled: can('tournament.read'),
  });
  const series = useQuery({
    queryKey: ['admin-series'],
    queryFn: () => api<{ slug: string; titleEn: string; status: string }[]>('/v1/admin/store/series'),
    enabled: !isEventAd && can('content.read'),
  });
  const { data: tax } = useTaxonomy(can('content.read'));

  const buildBody = () => ({
    tagEn: f.tagEn || null,
    tagHi: f.tagHi || null,
    titleEn: f.titleEn ?? '',
    titleHi: f.titleHi || null,
    subtitleEn: f.subtitleEn || null,
    subtitleHi: f.subtitleHi || null,
    ctaEn: f.ctaEn || null,
    ctaHi: f.ctaHi || null,
    color: f.color ?? '#F59E0B',
    imageUrl: f.imageUrl || null,
    videoUrl: f.videoUrl || null,
    placement: f.placement,
    linkType: f.linkType ?? 'NONE',
    linkTarget: f.linkTarget || null,
    examId: f.examId || null,
    sortOrder: Math.round(Number(f.sortOrder ?? 0)),
    active: f.active ?? !isEventAd,
    startsAt: f.startsAt || null,
    endsAt: f.endsAt || null,
    interactiveOverlay: f.interactiveOverlay || null,
  });

  const save = useMutation({
    mutationFn: (body: ReturnType<typeof buildBody>) =>
      f.id
        ? api(`/v1/admin/cms/banners/${f.id}`, { method: 'PUT', json: body })
        : api('/v1/admin/cms/banners', { method: 'POST', json: body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['banners'] });
      onClose();
    },
  });

  const handleSave = () => {
    const body = buildBody();
    const parsed = bannerSchema.safeParse(body);
    if (!parsed.success) {
      setValidationError({ issues: parsed.error.issues });
      return;
    }
    setValidationError(null);
    save.mutate(body);
  };

  const missingTarget = (f.linkType ?? 'NONE') !== 'NONE' && !(f.linkTarget ?? '').trim();
  const canSubmit =
    (f.titleEn ?? '').trim().length >= 1 && !missingTarget && !save.isPending && !uploading && !videoUploading;
  const showLinkOptions = !isEventAd;

  return (
    <Modal
      open
      onClose={onClose}
      title={
        isEventAd
          ? f.id
            ? 'Edit event ad'
            : 'New event ad'
          : isHeroCarousel
            ? f.id
              ? 'Edit hero carousel'
              : 'New hero carousel'
            : isExamHub
              ? f.id
                ? 'Edit Exam Hub banner'
                : 'New Exam Hub banner'
              : f.id
                ? 'Edit banner'
                : 'New banner'
      }
      wide
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Tag (English)">
          <Input
            value={f.tagEn ?? ''}
            onChange={(e) => set('tagEn', e.target.value)}
            placeholder={
              isEventAd
                ? 'Olympiad, hackathon, coding contest…'
                : isHeroCarousel
                  ? 'Featured, Live Now, Tournament…'
                  : isExamHub
                    ? 'Exam Update, New Mocks…'
                    : 'Limited offer'
            }
          />
        </Field>
        <Field label="टैग (Hindi)">
          <Input className="hindi" value={f.tagHi ?? ''} onChange={(e) => set('tagHi', e.target.value)} />
        </Field>
        <Field label="Title (English)">
          <Input value={f.titleEn ?? ''} onChange={(e) => set('titleEn', e.target.value)} />
        </Field>
        <Field label="शीर्षक (Hindi)">
          <Input className="hindi" value={f.titleHi ?? ''} onChange={(e) => set('titleHi', e.target.value)} />
        </Field>
        <Field label="Subtitle (English)">
          <Input value={f.subtitleEn ?? ''} onChange={(e) => set('subtitleEn', e.target.value)} />
        </Field>
        <Field label="उपशीर्षक (Hindi)">
          <Input className="hindi" value={f.subtitleHi ?? ''} onChange={(e) => set('subtitleHi', e.target.value)} />
        </Field>
        <Field label="Button (English)">
          <Input value={f.ctaEn ?? ''} onChange={(e) => set('ctaEn', e.target.value)} />
        </Field>
        <Field label="बटन (Hindi)">
          <Input className="hindi" value={f.ctaHi ?? ''} onChange={(e) => set('ctaHi', e.target.value)} />
        </Field>

        <Field label="Placement">
          <Select
            value={f.placement ?? 'HOME_CAROUSEL'}
            onChange={(e) => set('placement', e.target.value as BannerPlacementValue)}
          >
            <option value="HOME_CAROUSEL">Regular Carousel (Home)</option>
            <option value="HERO_CAROUSEL">Hero Carousel (Full-width, top of Home)</option>
            <option value="EXAM_HUB">Exam Hub Banner</option>
            <option value="STORE_CAROUSEL">Practice Store Carousel</option>
            <option value="EVENT_AD">Event Ad</option>
          </Select>
        </Field>

        <Field
          label="Linked Exam (optional)"
          hint={
            isExamHub
              ? 'Target a specific Exam Hub, or leave empty to show across all Exam Hubs.'
              : 'Optional exam association for Exam Hub targeting or filtering.'
          }
        >
          <Select
            value={f.examId ?? ''}
            onChange={(e) => set('examId', e.target.value || null)}
          >
            <option value="">All / Global (no specific exam)</option>
            {(tax?.exams ?? []).map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.nameEn} ({ex.slug})
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Opens">
          <Select
            value={f.linkType ?? 'NONE'}
            onChange={(e) => {
              set('linkType', e.target.value as Banner['linkType']);
              set('linkTarget', null);
            }}
          >
            <option value="NONE">Nothing</option>
            <option value="TOURNAMENT">Tournament</option>
            {showLinkOptions && (
              <>
                <option value="SERIES">Test series</option>
                <option value="EXAM">Exam</option>
              </>
            )}
            <option value="URL">Web link</option>
          </Select>
        </Field>

        <Field label="Target" error={missingTarget ? 'Select or enter a target' : undefined}>
          {f.linkType === 'SERIES' ? (
            <Select value={f.linkTarget ?? ''} onChange={(e) => set('linkTarget', e.target.value)}>
              <option value="">Select…</option>
              {series.data?.map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.titleEn} ({s.status})
                </option>
              ))}
            </Select>
          ) : f.linkType === 'TOURNAMENT' ? (
            <Select value={f.linkTarget ?? ''} onChange={(e) => set('linkTarget', e.target.value)}>
              <option value="">Select…</option>
              {tournaments.data?.map((t) => (
                <option key={t.slug} value={t.slug}>
                  {t.titleEn} ({t.status})
                </option>
              ))}
            </Select>
          ) : f.linkType === 'EXAM' && tax?.exams.length ? (
            <Select value={f.linkTarget ?? ''} onChange={(e) => set('linkTarget', e.target.value)}>
              <option value="">Select exam…</option>
              {tax.exams.map((ex) => (
                <option key={ex.slug} value={ex.slug}>
                  {ex.nameEn}
                </option>
              ))}
            </Select>
          ) : (
            <Input
              value={f.linkTarget ?? ''}
              disabled={f.linkType === 'NONE'}
              onChange={(e) => set('linkTarget', e.target.value)}
              placeholder={
                f.linkType === 'URL'
                  ? 'https://…'
                  : f.linkType === 'NONE'
                    ? 'No destination'
                    : 'Exam slug'
              }
            />
          )}
        </Field>

        <Field label={isEventAd ? 'Show from' : 'Show from (optional)'}>
          <Input
            type="datetime-local"
            value={toLocalInput(f.startsAt)}
            onChange={(e) => set('startsAt', fromLocalInput(e.target.value) || null)}
          />
        </Field>
        <Field label={isEventAd ? 'Show until' : 'Show until (optional)'}>
          <Input
            type="datetime-local"
            value={toLocalInput(f.endsAt)}
            onChange={(e) => set('endsAt', fromLocalInput(e.target.value) || null)}
          />
        </Field>

        <div className="md:col-span-2">
          <Field label="Image / ad creative (optional — uploaded wide image or direct URL)">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-3">
                {f.imageUrl && (
                  <img
                    src={mediaUrl(f.imageUrl)}
                    alt="Banner creative preview"
                    className="h-20 w-36 rounded-lg border border-gray-200 object-cover"
                  />
                )}
                <label className="relative inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-gray-300 px-3 py-2 text-xs font-semibold text-gray-700 focus-within:outline focus-within:outline-2 focus-within:outline-amber-500 hover:bg-gray-50 dark:text-slate-200">
                  {uploading ? 'Uploading…' : f.imageUrl ? 'Replace image' : 'Upload image'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="sr-only"
                    onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])}
                  />
                </label>
                {f.imageUrl && (
                  <Button variant="ghost" size="sm" onClick={() => set('imageUrl', null)}>
                    Remove
                  </Button>
                )}
              </div>
              <Input
                value={f.imageUrl ?? ''}
                onChange={(e) => set('imageUrl', e.target.value || null)}
                placeholder="https://example.com/banner.jpg or /uploads/banners/..."
              />
            </div>
          </Field>
          <div className="mt-2">
            <ErrorBox error={uploadError} />
          </div>
        </div>

        <div className="md:col-span-2">
          <Field label="Video (optional, MP4/WebM — autoplays muted, tap to unmute)">
            <div className="flex flex-wrap items-center gap-3">
              {f.videoUrl && <video src={mediaUrl(f.videoUrl)} className="h-20 rounded-lg border border-gray-100" controls />}
              <label className="relative inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-gray-300 px-3 py-2 text-xs font-semibold text-gray-600 focus-within:outline focus-within:outline-2 focus-within:outline-amber-500 hover:bg-gray-50">
                {videoUploading ? 'Uploading…' : f.videoUrl ? 'Replace video' : 'Upload video'}
                <input
                  type="file"
                  accept="video/mp4,video/webm"
                  className="sr-only"
                  onChange={(e) => e.target.files?.[0] && void uploadVideo(e.target.files[0])}
                />
              </label>
              {f.videoUrl && (
                <Button variant="ghost" size="sm" onClick={() => set('videoUrl', null)}>
                  Remove
                </Button>
              )}
            </div>
          </Field>
          <div className="mt-2">
            <ErrorBox error={videoUploadError} />
          </div>
        </div>

        <div className="md:col-span-2">
          <Field label="Interactive Overlay (optional)">
            <div className="space-y-3">
              <Select
                value={f.interactiveOverlay?.type ?? ''}
                onChange={(e) => {
                  const type = e.target.value as 'COUNTDOWN' | 'CTA' | 'PROGRESS' | '';
                  set('interactiveOverlay', type ? { type, config: f.interactiveOverlay?.config ?? {} } : undefined);
                }}
              >
                <option value="">None</option>
                <option value="COUNTDOWN">Countdown Timer</option>
                <option value="CTA">Interactive CTA Pill</option>
                <option value="PROGRESS">Progress Bar</option>
              </Select>
              {f.interactiveOverlay?.type === 'COUNTDOWN' && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="Target Date (ISO)">
                    <Input
                      value={String(f.interactiveOverlay.config.targetDate ?? '')}
                      onChange={(e) =>
                        set('interactiveOverlay', {
                          ...f.interactiveOverlay!,
                          config: { ...f.interactiveOverlay!.config, targetDate: e.target.value },
                        })
                      }
                      placeholder="2026-12-31T23:59:59Z"
                    />
                  </Field>
                  <Field label="Countdown Label">
                    <Input
                      value={String(f.interactiveOverlay.config.label ?? '')}
                      onChange={(e) =>
                        set('interactiveOverlay', {
                          ...f.interactiveOverlay!,
                          config: { ...f.interactiveOverlay!.config, label: e.target.value },
                        })
                      }
                      placeholder="Ends in"
                    />
                  </Field>
                </div>
              )}
              {f.interactiveOverlay?.type === 'CTA' && (
                <div className="grid gap-2 sm:grid-cols-3">
                  <Field label="Overlay CTA EN">
                    <Input
                      value={String(f.interactiveOverlay.config.labelEn ?? '')}
                      onChange={(e) =>
                        set('interactiveOverlay', {
                          ...f.interactiveOverlay!,
                          config: { ...f.interactiveOverlay!.config, labelEn: e.target.value },
                        })
                      }
                      placeholder="Join Now"
                    />
                  </Field>
                  <Field label="Overlay CTA HI">
                    <Input
                      className="hindi"
                      value={String(f.interactiveOverlay.config.labelHi ?? '')}
                      onChange={(e) =>
                        set('interactiveOverlay', {
                          ...f.interactiveOverlay!,
                          config: { ...f.interactiveOverlay!.config, labelHi: e.target.value },
                        })
                      }
                      placeholder="अभी जुड़ें"
                    />
                  </Field>
                  <Field label="Badge / Accent Text">
                    <Input
                      value={String(f.interactiveOverlay.config.badge ?? '')}
                      onChange={(e) =>
                        set('interactiveOverlay', {
                          ...f.interactiveOverlay!,
                          config: { ...f.interactiveOverlay!.config, badge: e.target.value },
                        })
                      }
                      placeholder="Limited Seats"
                    />
                  </Field>
                </div>
              )}
              {f.interactiveOverlay?.type === 'PROGRESS' && (
                <div className="grid gap-2 sm:grid-cols-3">
                  <Field label="Current">
                    <Input
                      type="number"
                      value={Number(f.interactiveOverlay.config.current ?? 0)}
                      onChange={(e) =>
                        set('interactiveOverlay', {
                          ...f.interactiveOverlay!,
                          config: { ...f.interactiveOverlay!.config, current: Number(e.target.value) },
                        })
                      }
                    />
                  </Field>
                  <Field label="Target">
                    <Input
                      type="number"
                      value={Number(f.interactiveOverlay.config.target ?? 100)}
                      onChange={(e) =>
                        set('interactiveOverlay', {
                          ...f.interactiveOverlay!,
                          config: { ...f.interactiveOverlay!.config, target: Number(e.target.value) },
                        })
                      }
                    />
                  </Field>
                  <Field label="Label">
                    <Input
                      value={String(f.interactiveOverlay.config.label ?? '')}
                      onChange={(e) =>
                        set('interactiveOverlay', {
                          ...f.interactiveOverlay!,
                          config: { ...f.interactiveOverlay!.config, label: e.target.value },
                        })
                      }
                      placeholder="Registrations"
                    />
                  </Field>
                </div>
              )}
            </div>
          </Field>
        </div>

        <Field label="Background colour">
          <Input
            type="color"
            value={f.color ?? '#F59E0B'}
            onChange={(e) => set('color', e.target.value)}
            className="h-12 p-1"
          />
        </Field>
        <Field label="Position">
          <DraftNumberInput integer value={f.sortOrder ?? 0} onCommit={(n) => set('sortOrder', n)} />
        </Field>
        <Toggle
          checked={f.active ?? !isEventAd}
          onChange={(v) => set('active', v)}
          label={isEventAd ? 'Activate during scheduled window' : 'Visible'}
        />
      </div>
      <div className="mt-4 space-y-2">
        <ErrorBox error={validationError} />
        <ErrorBox error={save.error} />
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={handleSave} disabled={!canSubmit}>
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </Modal>
  );
}
