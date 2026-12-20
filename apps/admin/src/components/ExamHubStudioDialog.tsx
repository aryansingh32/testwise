import { useMutation, useQuery } from '@tanstack/react-query';
import {
  EXAM_HUB_MODULES,
  examSchema,
  type AdminDuelCategoryDto,
  type ExamHubAnnouncementItem,
  type ExamHubConfig,
  type ExamHubDateItem,
  type ExamHubModuleKey,
} from '@testwise/shared';
import {
  Calendar,
  ImagePlus,
  Megaphone,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { Badge, Button, cx, DraftNumberInput, ErrorBox, Field, Input, Select, Textarea, Toggle } from './ui';
import { api, can, resolveMediaUrl } from '../lib/api';

export interface AdminExamHubNode {
  id: string;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  category: 'SCHOOL' | 'COMPETITIVE';
  icon: string;
  color: string;
  taglineEn?: string | null;
  taglineHi?: string | null;
  descriptionEn?: string | null;
  descriptionHi?: string | null;
  imageUrl?: string | null;
  heroColor?: string | null;
  featured?: boolean;
  hubConfig?: ExamHubConfig | null;
  sortOrder: number;
  active: boolean;
}

interface AdminSeriesOption {
  id: string;
  slug: string;
  titleEn: string;
  status: string;
  exam?: { nameEn: string } | null;
}

type StudioTab = 'basics' | 'modules' | 'schedule' | 'featured';

const MODULE_META: Record<ExamHubModuleKey, { label: string; hint: string }> = {
  OVERVIEW: { label: 'Overview', hint: 'Pattern summary, dates, announcements & eligibility' },
  SYLLABUS: { label: 'Syllabus', hint: 'Interactive 5-level syllabus & mastery progress' },
  PRACTICE: { label: 'Practice', hint: 'Topic, chapter & mixed adaptive drills' },
  SERIES: { label: 'Test Series', hint: 'Curated mock & sectional test series' },
  PYQ: { label: 'PYQ Archive', hint: 'Year, paper & shift filtered past papers' },
  COMPETE: { label: 'Compete', hint: 'Exam-scoped tournaments, quiz battles & stake duels' },
  INSIGHTS: { label: 'Insights', hint: 'Weak/strong chapters & mistakes summary' },
};

const ICON_PRESETS: ReadonlyArray<[string, string]> = [
  ['atom', 'JEE / Science'],
  ['stethoscope', 'NEET / Medical'],
  ['flask', 'Research / IAT'],
  ['briefcase', 'SSC / Banking'],
  ['scale', 'UPSC / Law'],
  ['train', 'Railways'],
  ['shield-checkmark', 'Defence'],
  ['code-slash', 'GATE / CS'],
  ['hardware-chip', 'GATE / ECE'],
  ['analytics', 'Data / AI'],
  ['school', 'Boards / CUET'],
  ['book', 'General'],
];

const DATE_KIND_OPTIONS: ReadonlyArray<{ value: ExamHubDateItem['kind']; label: string }> = [
  { value: 'EXAM', label: 'Exam Date' },
  { value: 'REGISTRATION', label: 'Registration' },
  { value: 'RESULT', label: 'Result' },
  { value: 'UPDATE', label: 'Update / Admit Card' },
];

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

const slugify = (raw: string, maxLen: number) =>
  raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, maxLen);

const makeRowId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

function normalizeHexOrFallback(val: string | null | undefined, fallback: string): string {
  return val && HEX_COLOR_RE.test(val.trim()) ? val.trim() : fallback;
}

function hydrateHubConfig(raw?: ExamHubConfig | null): {
  published: boolean;
  patternSummaryEn: string;
  patternSummaryHi: string;
  totalMarks: string;
  totalQuestions: string;
  durationMinutes: string;
  negativeMarkingNoteEn: string;
  negativeMarkingNoteHi: string;
  eligibilityEn: string;
  eligibilityHi: string;
  officialWebsiteUrl: string;
  promoNoteEn: string;
  promoNoteHi: string;
  enabledModules: ExamHubModuleKey[];
  dates: Array<ExamHubDateItem & { _key: string }>;
  announcements: Array<ExamHubAnnouncementItem & { _key: string }>;
  featuredSeriesIds: string[];
  featuredCategoryIds: string[];
} {
  const modules =
    raw?.enabledModules && raw.enabledModules.length > 0
      ? raw.enabledModules.filter((m): m is ExamHubModuleKey => EXAM_HUB_MODULES.includes(m))
      : [...EXAM_HUB_MODULES];
  return {
    published: raw?.published !== false,
    patternSummaryEn: raw?.patternSummaryEn ?? '',
    patternSummaryHi: raw?.patternSummaryHi ?? '',
    totalMarks: raw?.totalMarks != null ? String(raw.totalMarks) : '',
    totalQuestions: raw?.totalQuestions != null ? String(raw.totalQuestions) : '',
    durationMinutes: raw?.durationMinutes != null ? String(raw.durationMinutes) : '',
    negativeMarkingNoteEn: raw?.negativeMarkingNoteEn ?? '',
    negativeMarkingNoteHi: raw?.negativeMarkingNoteHi ?? '',
    eligibilityEn: raw?.eligibilityEn ?? '',
    eligibilityHi: raw?.eligibilityHi ?? '',
    officialWebsiteUrl: raw?.officialWebsiteUrl ?? '',
    promoNoteEn: raw?.promoNoteEn ?? '',
    promoNoteHi: raw?.promoNoteHi ?? '',
    enabledModules: modules.length > 0 ? modules : [...EXAM_HUB_MODULES],
    dates: (raw?.dates ?? []).map((d, idx) => ({
      ...d,
      _key: d.id || `date_${idx}`,
      labelHi: d.labelHi ?? '',
    })),
    announcements: (raw?.announcements ?? []).map((a, idx) => ({
      ...a,
      _key: a.id || `ann_${idx}`,
      titleHi: a.titleHi ?? '',
      dateIso: a.dateIso ?? '',
    })),
    featuredSeriesIds: [...(raw?.featuredSeriesIds ?? [])],
    featuredCategoryIds: [...(raw?.featuredCategoryIds ?? [])],
  };
}

export function ExamHubStudioDialog({
  initial,
  focusHindi,
  onClose,
  onSaved,
  onRequestDelete,
}: {
  initial: Partial<AdminExamHubNode>;
  focusHindi?: boolean;
  onClose: () => void;
  onSaved: (savedId?: string) => Promise<void>;
  onRequestDelete?: (exam: AdminExamHubNode) => void;
}) {
  const isEdit = Boolean(initial.id);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const [tab, setTab] = useState<StudioTab>('basics');
  const [slugEdited, setSlugEdited] = useState(Boolean(initial.id));
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<unknown>(null);
  const [validationError, setValidationError] = useState<unknown>(null);
  const [seriesSearch, setSeriesSearch] = useState('');
  const [categorySearch, setCategorySearch] = useState('');

  const [basic, setBasic] = useState({
    slug: initial.slug ?? '',
    nameEn: initial.nameEn ?? '',
    nameHi: initial.nameHi ?? '',
    category: initial.category ?? ('COMPETITIVE' as 'COMPETITIVE' | 'SCHOOL'),
    icon: initial.icon ?? 'book',
    color: initial.color ?? '#F59E0B',
    heroColor: initial.heroColor ?? '',
    taglineEn: initial.taglineEn ?? '',
    taglineHi: initial.taglineHi ?? '',
    descriptionEn: initial.descriptionEn ?? '',
    descriptionHi: initial.descriptionHi ?? '',
    imageUrl: initial.imageUrl ?? '',
    featured: Boolean(initial.featured),
    sortOrder: initial.sortOrder ?? 0,
    active: initial.active ?? true,
  });

  const [hub, setHub] = useState(() => hydrateHubConfig(initial.hubConfig));

  const seriesQuery = useQuery({
    queryKey: ['admin-series'],
    queryFn: () => api<AdminSeriesOption[]>('/v1/admin/store/series'),
    enabled: can('content.read'),
    retry: false,
  });

  const duelCategoriesQuery = useQuery({
    queryKey: ['paid-duel-categories'],
    queryFn: () => api<AdminDuelCategoryDto[]>('/v1/admin/paid-duels/categories'),
    enabled: can('tournament.read'),
    retry: false,
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) {
      dialog.returnValue = '';
      dialog.showModal();
    }
  }, []);

  const uploadImage = async (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    setUploading(true);
    setUploadError(null);
    try {
      const res = await api<{ url: string }>('/v1/admin/taxonomy/exams/image', {
        method: 'POST',
        body: fd,
      });
      setBasic((prev) => ({ ...prev, imageUrl: res.url }));
    } catch (err) {
      setUploadError(err);
    } finally {
      setUploading(false);
    }
  };

  const buildPayload = () => {
    const optInt = (raw: string): number | null => {
      const t = raw.trim();
      if (!t) return null;
      const n = Number(t);
      return Number.isFinite(n) ? Math.trunc(n) : null;
    };

    const hubConfig: ExamHubConfig = {
      published: hub.published,
      patternSummaryEn: hub.patternSummaryEn.trim() || null,
      patternSummaryHi: hub.patternSummaryHi.trim() || null,
      totalMarks: optInt(hub.totalMarks),
      totalQuestions: optInt(hub.totalQuestions),
      durationMinutes: optInt(hub.durationMinutes),
      negativeMarkingNoteEn: hub.negativeMarkingNoteEn.trim() || null,
      negativeMarkingNoteHi: hub.negativeMarkingNoteHi.trim() || null,
      eligibilityEn: hub.eligibilityEn.trim() || null,
      eligibilityHi: hub.eligibilityHi.trim() || null,
      officialWebsiteUrl: hub.officialWebsiteUrl.trim() || null,
      promoNoteEn: hub.promoNoteEn.trim() || null,
      promoNoteHi: hub.promoNoteHi.trim() || null,
      enabledModules: hub.enabledModules,
      dates: hub.dates.map((d) => ({
        ...(d.id ? { id: d.id } : {}),
        labelEn: d.labelEn.trim(),
        labelHi: d.labelHi?.trim() || null,
        dateIso: d.dateIso.trim(),
        kind: d.kind,
      })),
      announcements: hub.announcements.map((a) => ({
        ...(a.id ? { id: a.id } : {}),
        titleEn: a.titleEn.trim(),
        titleHi: a.titleHi?.trim() || null,
        dateIso: a.dateIso?.trim() || null,
      })),
      featuredSeriesIds: hub.featuredSeriesIds,
      featuredCategoryIds: hub.featuredCategoryIds,
    };

    return {
      slug: basic.slug.trim().toLowerCase(),
      nameEn: basic.nameEn.trim(),
      nameHi: basic.nameHi.trim() || null,
      category: basic.category,
      icon: basic.icon.trim() || 'book',
      color: basic.color.trim(),
      taglineEn: basic.taglineEn.trim() || null,
      taglineHi: basic.taglineHi.trim() || null,
      descriptionEn: basic.descriptionEn.trim() || null,
      descriptionHi: basic.descriptionHi.trim() || null,
      imageUrl: basic.imageUrl.trim() || null,
      heroColor: basic.heroColor.trim() || null,
      featured: basic.featured,
      hubConfig,
      sortOrder: Math.trunc(Number(basic.sortOrder) || 0),
      active: basic.active,
    };
  };

  const save = useMutation({
    mutationFn: (payload: ReturnType<typeof buildPayload>) =>
      api<{ id: string }>(
        isEdit ? `/v1/admin/taxonomy/exams/${initial.id}` : '/v1/admin/taxonomy/exams',
        {
          method: isEdit ? 'PUT' : 'POST',
          json: payload,
        },
      ),
    onSuccess: async (res) => {
      await onSaved(res.id);
      dialogRef.current?.close();
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (save.isPending || uploading) return;
    const candidate = buildPayload();
    const parsed = examSchema.safeParse(candidate);
    if (!parsed.success) {
      setValidationError({ issues: parsed.error.issues });
      return;
    }
    setValidationError(null);
    save.mutate(candidate);
  };

  const toggleModule = (mod: ExamHubModuleKey) => {
    setHub((prev) => {
      const exists = prev.enabledModules.includes(mod);
      if (exists && prev.enabledModules.length <= 1) return prev;
      const next = exists
        ? prev.enabledModules.filter((m) => m !== mod)
        : [...prev.enabledModules, mod];
      return { ...prev, enabledModules: next };
    });
  };

  const toggleIdSelection = (
    field: 'featuredSeriesIds' | 'featuredCategoryIds',
    id: string,
    limit: number,
  ) => {
    setHub((prev) => {
      const current = prev[field];
      if (current.includes(id)) {
        return { ...prev, [field]: current.filter((x) => x !== id) };
      }
      if (current.length >= limit) return prev;
      return { ...prev, [field]: [...current, id] };
    });
  };

  const filteredSeries = useMemo(() => {
    const q = seriesSearch.trim().toLowerCase();
    const items = seriesQuery.data ?? [];
    if (!q) return items;
    return items.filter(
      (s) =>
        s.titleEn.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q) ||
        (s.exam?.nameEn ?? '').toLowerCase().includes(q),
    );
  }, [seriesQuery.data, seriesSearch]);

  const filteredCategories = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    const items = duelCategoriesQuery.data ?? [];
    if (!q) return items;
    return items.filter(
      (c) =>
        c.titleEn.toLowerCase().includes(q) ||
        c.slug.toLowerCase().includes(q) ||
        (c.examName ?? '').toLowerCase().includes(q),
    );
  }, [duelCategoriesQuery.data, categorySearch]);

  const tabs: ReadonlyArray<{ id: StudioTab; label: string }> = [
    { id: 'basics', label: 'Basics & Hero Media' },
    { id: 'modules', label: `Hub Modules & Pattern (${hub.enabledModules.length})` },
    { id: 'schedule', label: `Dates (${hub.dates.length}) & Updates (${hub.announcements.length})` },
    {
      id: 'featured',
      label: `Featured Links (${hub.featuredSeriesIds.length + hub.featuredCategoryIds.length})`,
    },
  ];

  const previewBannerColor = normalizeHexOrFallback(
    basic.heroColor || basic.color,
    '#F59E0B',
  );
  const previewImgSrc = resolveMediaUrl(basic.imageUrl);
  const busy = save.isPending || uploading;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      onClose={(e) => {
        e.currentTarget.returnValue = '';
        onCloseRef.current();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-1.5rem)] max-w-4xl overflow-hidden overscroll-contain rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:overflow-hidden backdrop:overscroll-contain backdrop:bg-slate-950/60 dark:border-slate-700 dark:bg-[#142039] dark:text-slate-100"
    >
      <form onSubmit={handleSubmit} className="flex max-h-[calc(100dvh-2rem)] flex-col">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-700">
          <div className="min-w-0 flex-1">
            <h1 id={titleId} className="break-words text-lg font-bold tracking-tight">
              {isEdit ? `Exam Hub Studio · ${initial.nameEn}` : 'New Exam & Exam Hub'}
            </h1>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Configure metadata, hero branding, hub modules, pattern, schedule, and featured series/rooms.
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => dialogRef.current?.close('cancel')}
            aria-label="Close Exam Hub dialog"
            className="min-h-12 min-w-12 px-2"
          >
            <X size={18} aria-hidden="true" />
          </Button>
        </div>

        {/* Single-row scrollable accessible tablist */}
        <div
          role="tablist"
          aria-label="Exam Hub configuration sections"
          className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50/80 px-5 pt-2 dark:border-slate-700 dark:bg-[#1b2a45]"
        >
          {tabs.map((t, idx) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                type="button"
                role="tab"
                id={`exam-tab-${t.id}`}
                tabIndex={active ? 0 : -1}
                aria-selected={active}
                onClick={() => setTab(t.id)}
                onKeyDown={(e) => {
                  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
                  e.preventDefault();
                  let next = idx;
                  if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
                  else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
                  else if (e.key === 'Home') next = 0;
                  else if (e.key === 'End') next = tabs.length - 1;
                  setTab(tabs[next].id);
                  tabRefs.current[next]?.focus();
                }}
                className={cx(
                  'relative min-h-12 shrink-0 border-b-2 px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500',
                  active
                    ? 'border-amber-500 text-slate-950 dark:text-amber-300'
                    : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
                )}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">
          {tab === 'basics' && (
            <div role="tabpanel" aria-labelledby="exam-tab-basics" className="space-y-5">
              {/* Live Hero Card Preview */}
              <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700">
                <div
                  className="relative flex min-h-28 flex-wrap items-center justify-between gap-4 p-4 text-white"
                  style={{ backgroundColor: previewBannerColor }}
                >
                  {previewImgSrc && (
                    <img
                      src={previewImgSrc}
                      alt=""
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  )}
                  <div className="absolute inset-0 bg-slate-950/60" />
                  <div className="relative min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide">
                        {basic.category}
                      </span>
                      {basic.featured && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-950">
                          <Star size={10} aria-hidden="true" /> Featured
                        </span>
                      )}
                      {!basic.active && (
                        <span className="rounded-full bg-slate-700 px-2 py-0.5 text-[10px] font-bold uppercase">
                          Hidden
                        </span>
                      )}
                    </div>
                    <p className="truncate text-lg font-extrabold">
                      {basic.nameEn.trim() || 'Exam Title'}
                      {basic.nameHi.trim() ? ` · ${basic.nameHi.trim()}` : ''}
                    </p>
                    <p className="line-clamp-1 text-xs text-white/90">
                      {basic.taglineEn.trim() || 'Tagline shown in Exam Hub hero and Popular Exams rail'}
                    </p>
                  </div>
                  <div className="relative flex shrink-0 items-center gap-2 rounded-xl bg-white/15 px-3 py-2 text-xs backdrop-blur-sm">
                    <span
                      className="h-4 w-4 rounded-full border border-white/60"
                      style={{ backgroundColor: normalizeHexOrFallback(basic.color, '#F59E0B') }}
                      aria-hidden="true"
                    />
                    <span className="font-mono">{basic.slug || 'exam-slug'}</span>
                  </div>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Exam Name (English) *">
                  <Input
                    autoFocus={!focusHindi}
                    maxLength={80}
                    value={basic.nameEn}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBasic((prev) => ({
                        ...prev,
                        nameEn: val,
                        slug: !slugEdited ? slugify(val, 40) : prev.slug,
                      }));
                    }}
                    required
                  />
                </Field>
                <Field label="परीक्षा का नाम (Hindi)">
                  <Input
                    autoFocus={Boolean(focusHindi)}
                    maxLength={80}
                    className="hindi"
                    value={basic.nameHi}
                    onChange={(e) => setBasic((prev) => ({ ...prev, nameHi: e.target.value }))}
                  />
                </Field>
                <Field label="Slug *" hint="Lowercase a-z, 0-9, hyphens (max 40)">
                  <Input
                    maxLength={40}
                    pattern="[a-z0-9-]+"
                    value={basic.slug}
                    onChange={(e) => {
                      setSlugEdited(true);
                      setBasic((prev) => ({ ...prev, slug: e.target.value.toLowerCase() }));
                    }}
                    required
                  />
                </Field>
                <Field label="Category">
                  <Select
                    value={basic.category}
                    onChange={(e) =>
                      setBasic((prev) => ({
                        ...prev,
                        category: e.target.value as 'COMPETITIVE' | 'SCHOOL',
                      }))
                    }
                  >
                    <option value="COMPETITIVE">Competitive exam</option>
                    <option value="SCHOOL">School / class</option>
                  </Select>
                </Field>

                <Field label="Tagline (English)" hint="Short hero subtitle (max 160)">
                  <Input
                    maxLength={160}
                    value={basic.taglineEn}
                    placeholder="Complete prep hub: Syllabus, PYQs, Mocks & Duels"
                    onChange={(e) => setBasic((prev) => ({ ...prev, taglineEn: e.target.value }))}
                  />
                </Field>
                <Field label="टैगलाइन (Hindi)">
                  <Input
                    maxLength={160}
                    className="hindi"
                    value={basic.taglineHi}
                    placeholder="संपूर्ण परीक्षा तैयारी हब"
                    onChange={(e) => setBasic((prev) => ({ ...prev, taglineHi: e.target.value }))}
                  />
                </Field>

                <Field label="Description (English)" className="sm:col-span-2">
                  <Textarea
                    rows={3}
                    maxLength={2500}
                    value={basic.descriptionEn}
                    placeholder="Exam overview shown in the Exam Hub About section…"
                    onChange={(e) => setBasic((prev) => ({ ...prev, descriptionEn: e.target.value }))}
                  />
                </Field>
                <Field label="विवरण (Hindi)" className="sm:col-span-2">
                  <Textarea
                    rows={3}
                    maxLength={2500}
                    className="hindi"
                    value={basic.descriptionHi}
                    placeholder="परीक्षा विवरण…"
                    onChange={(e) => setBasic((prev) => ({ ...prev, descriptionHi: e.target.value }))}
                  />
                </Field>

                <Field label="Brand Color (#RRGGBB)">
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      aria-label="Pick brand color"
                      value={normalizeHexOrFallback(basic.color, '#F59E0B')}
                      onChange={(e) => setBasic((prev) => ({ ...prev, color: e.target.value }))}
                      className="h-12 w-14 shrink-0 cursor-pointer rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-600"
                    />
                    <Input
                      maxLength={7}
                      value={basic.color}
                      placeholder="#F59E0B"
                      onChange={(e) => setBasic((prev) => ({ ...prev, color: e.target.value }))}
                    />
                  </div>
                </Field>

                <Field
                  label="Hero Header Color (optional)"
                  hint="Overrides Brand Color on Exam Hub hero banner"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      aria-label="Pick hero color"
                      value={normalizeHexOrFallback(basic.heroColor || basic.color, '#0B1530')}
                      onChange={(e) => setBasic((prev) => ({ ...prev, heroColor: e.target.value }))}
                      className="h-12 w-14 shrink-0 cursor-pointer rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-600"
                    />
                    <Input
                      maxLength={7}
                      value={basic.heroColor}
                      placeholder="Inherits brand color"
                      onChange={(e) => setBasic((prev) => ({ ...prev, heroColor: e.target.value }))}
                    />
                    {basic.heroColor && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setBasic((prev) => ({ ...prev, heroColor: '' }))}
                      >
                        Clear
                      </Button>
                    )}
                  </div>
                </Field>

                <Field label="Cover / Hero Image (optional)" className="sm:col-span-2">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-3">
                      {previewImgSrc && (
                        <img
                          src={previewImgSrc}
                          alt="Exam cover preview"
                          className="h-16 w-28 rounded-xl border border-slate-200 object-cover dark:border-slate-600"
                        />
                      )}
                      <label className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-amber-500 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">
                        <ImagePlus size={15} aria-hidden="true" />
                        {uploading ? 'Uploading…' : basic.imageUrl ? 'Replace image' : 'Upload cover image'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          disabled={uploading}
                          className="sr-only"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void uploadImage(file);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      {basic.imageUrl && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setBasic((prev) => ({ ...prev, imageUrl: '' }))}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                    <Input
                      maxLength={500}
                      value={basic.imageUrl}
                      placeholder="https://... or /uploads/exams/..."
                      onChange={(e) => setBasic((prev) => ({ ...prev, imageUrl: e.target.value }))}
                    />
                    <ErrorBox error={uploadError} />
                  </div>
                </Field>

                <Field label="Icon & Domain" className="sm:col-span-2">
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {ICON_PRESETS.map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setBasic((prev) => ({ ...prev, icon: key }))}
                          className={cx(
                            'min-h-10 rounded-lg border px-2.5 py-1 text-xs font-medium',
                            basic.icon === key
                              ? 'border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200',
                          )}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <Input
                      maxLength={40}
                      value={basic.icon}
                      onChange={(e) => setBasic((prev) => ({ ...prev, icon: e.target.value }))}
                      placeholder="Custom icon key (e.g. briefcase, flask, atom)"
                    />
                  </div>
                </Field>

                <Field label="Sort Order">
                  <DraftNumberInput
                    integer
                    value={basic.sortOrder}
                    onCommit={(sortOrder) => setBasic((prev) => ({ ...prev, sortOrder }))}
                  />
                </Field>

                <div className="flex flex-wrap items-center gap-6 pt-4">
                  <Toggle
                    checked={basic.active}
                    onChange={(active) => setBasic((prev) => ({ ...prev, active }))}
                    label="Active in app"
                  />
                  <Toggle
                    checked={basic.featured}
                    onChange={(featured) => setBasic((prev) => ({ ...prev, featured }))}
                    label="Featured exam"
                  />
                </div>
              </div>
            </div>
          )}

          {tab === 'modules' && (
            <div role="tabpanel" aria-labelledby="exam-tab-modules" className="space-y-6">
              {/* Enabled Modules */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Enabled Exam Hub Modules
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Choose which tabs/modules appear inside this Exam Hub (at least 1 required).
                    </p>
                  </div>
                  <Badge tone="blue">{hub.enabledModules.length} / {EXAM_HUB_MODULES.length} active</Badge>
                </div>

                <Toggle
                  label="Publish student hub"
                  checked={hub.published}
                  onChange={(published) => setHub((prev) => ({ ...prev, published }))}
                />
                <Field label="First tab" hint="Students see this tab first when opening the hub.">
                  <Select value={hub.enabledModules[0]} onChange={(event) => {
                    const first = event.target.value as ExamHubModuleKey;
                    setHub((prev) => ({ ...prev, enabledModules: [first, ...prev.enabledModules.filter((module) => module !== first)] }));
                  }}>
                    {hub.enabledModules.map((module) => <option key={module} value={module}>{MODULE_META[module].label}</option>)}
                  </Select>
                </Field>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  {EXAM_HUB_MODULES.map((mod) => {
                    const checked = hub.enabledModules.includes(mod);
                    const onlyOneLeft = checked && hub.enabledModules.length <= 1;
                    return (
                      <label
                        key={mod}
                        className={cx(
                          'flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors',
                          checked
                            ? 'border-amber-300 bg-amber-50/60 dark:border-amber-600/60 dark:bg-amber-950/20'
                            : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900/30',
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={onlyOneLeft}
                          onChange={() => toggleModule(mod)}
                          className="mt-0.5 h-5 w-5 rounded accent-amber-500"
                        />
                        <div className="min-w-0">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {MODULE_META[mod].label}
                          </span>
                          <p className="text-xs text-slate-600 dark:text-slate-300">
                            {MODULE_META[mod].hint}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </section>

              {/* Exam Pattern & Metrics */}
              <section className="space-y-4 border-t border-slate-200 pt-5 dark:border-slate-700">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Exam Pattern & Eligibility
                </h2>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="Total Questions" hint="1–1000">
                    <Input
                      type="number"
                      min={1}
                      max={1000}
                      className="tabular-nums"
                      value={hub.totalQuestions}
                      placeholder="100"
                      onChange={(e) => setHub((p) => ({ ...p, totalQuestions: e.target.value }))}
                    />
                  </Field>
                  <Field label="Duration (Minutes)" hint="5–600">
                    <Input
                      type="number"
                      min={5}
                      max={600}
                      className="tabular-nums"
                      value={hub.durationMinutes}
                      placeholder="60"
                      onChange={(e) => setHub((p) => ({ ...p, durationMinutes: e.target.value }))}
                    />
                  </Field>
                  <Field label="Total Marks" hint="1–2000">
                    <Input
                      type="number"
                      min={1}
                      max={2000}
                      className="tabular-nums"
                      value={hub.totalMarks}
                      placeholder="200"
                      onChange={(e) => setHub((p) => ({ ...p, totalMarks: e.target.value }))}
                    />
                  </Field>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Pattern Summary (English)">
                    <Textarea
                      rows={3}
                      maxLength={1200}
                      value={hub.patternSummaryEn}
                      placeholder="Tier-1: 4 sections × 25 Qs (Quant, Reasoning, English, GA)"
                      onChange={(e) => setHub((p) => ({ ...p, patternSummaryEn: e.target.value }))}
                    />
                  </Field>
                  <Field label="पैटर्न सारांश (Hindi)">
                    <Textarea
                      rows={3}
                      maxLength={1200}
                      className="hindi"
                      value={hub.patternSummaryHi}
                      onChange={(e) => setHub((p) => ({ ...p, patternSummaryHi: e.target.value }))}
                    />
                  </Field>
                  <Field label="Negative Marking Note (English)">
                    <Input
                      maxLength={300}
                      value={hub.negativeMarkingNoteEn}
                      placeholder="-0.50 marks per wrong answer"
                      onChange={(e) => setHub((p) => ({ ...p, negativeMarkingNoteEn: e.target.value }))}
                    />
                  </Field>
                  <Field label="नकारात्मक अंकन नोट (Hindi)">
                    <Input
                      maxLength={300}
                      className="hindi"
                      value={hub.negativeMarkingNoteHi}
                      onChange={(e) => setHub((p) => ({ ...p, negativeMarkingNoteHi: e.target.value }))}
                    />
                  </Field>
                  <Field label="Eligibility Summary (English)">
                    <Textarea
                      rows={2}
                      maxLength={1000}
                      value={hub.eligibilityEn}
                      placeholder="Bachelor's degree from a recognized university; age 18–30"
                      onChange={(e) => setHub((p) => ({ ...p, eligibilityEn: e.target.value }))}
                    />
                  </Field>
                  <Field label="पात्रता विवरण (Hindi)">
                    <Textarea
                      rows={2}
                      maxLength={1000}
                      className="hindi"
                      value={hub.eligibilityHi}
                      onChange={(e) => setHub((p) => ({ ...p, eligibilityHi: e.target.value }))}
                    />
                  </Field>
                  <Field label="Official Website URL" className="sm:col-span-2">
                    <Input
                      maxLength={400}
                      value={hub.officialWebsiteUrl}
                      placeholder="https://ssc.gov.in"
                      onChange={(e) => setHub((p) => ({ ...p, officialWebsiteUrl: e.target.value }))}
                    />
                  </Field>
                  <Field label="Hub Promo / Callout Note (English)">
                    <Input
                      maxLength={300}
                      value={hub.promoNoteEn}
                      placeholder="New 2026 Tier-1 full mocks added!"
                      onChange={(e) => setHub((p) => ({ ...p, promoNoteEn: e.target.value }))}
                    />
                  </Field>
                  <Field label="प्रोमो नोट (Hindi)">
                    <Input
                      maxLength={300}
                      className="hindi"
                      value={hub.promoNoteHi}
                      onChange={(e) => setHub((p) => ({ ...p, promoNoteHi: e.target.value }))}
                    />
                  </Field>
                </div>
              </section>
            </div>
          )}

          {tab === 'schedule' && (
            <div role="tabpanel" aria-labelledby="exam-tab-schedule" className="space-y-6">
              {/* Important Dates */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                      <Calendar size={15} aria-hidden="true" />
                      Important Dates ({hub.dates.length}/20)
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Key registration windows, exam dates, and result announcements.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={hub.dates.length >= 20}
                    onClick={() =>
                      setHub((p) => ({
                        ...p,
                        dates: [
                          ...p.dates,
                          {
                            _key: makeRowId('dt'),
                            id: makeRowId('date'),
                            labelEn: '',
                            labelHi: '',
                            dateIso: '',
                            kind: 'EXAM',
                          },
                        ],
                      }))
                    }
                  >
                    <Plus size={14} aria-hidden="true" /> Add Date
                  </Button>
                </div>

                {hub.dates.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500 dark:border-slate-700">
                    No dates added yet.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {hub.dates.map((d, idx) => (
                      <div
                        key={d._key}
                        className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3 sm:grid-cols-[140px_140px_1fr_1fr_auto] dark:border-slate-700 dark:bg-slate-900/30"
                      >
                        <Field label="Kind">
                          <Select
                            value={d.kind}
                            onChange={(e) =>
                              setHub((p) => ({
                                ...p,
                                dates: p.dates.map((item, i) =>
                                  i === idx
                                    ? { ...item, kind: e.target.value as ExamHubDateItem['kind'] }
                                    : item,
                                ),
                              }))
                            }
                          >
                            {DATE_KIND_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="Date / ISO *">
                          <Input
                            maxLength={40}
                            value={d.dateIso}
                            placeholder="2026-06-15"
                            onChange={(e) =>
                              setHub((p) => ({
                                ...p,
                                dates: p.dates.map((item, i) =>
                                  i === idx ? { ...item, dateIso: e.target.value } : item,
                                ),
                              }))
                            }
                          />
                        </Field>
                        <Field label="Label (EN) *">
                          <Input
                            maxLength={100}
                            value={d.labelEn}
                            placeholder="Tier-1 Exam Date"
                            onChange={(e) =>
                              setHub((p) => ({
                                ...p,
                                dates: p.dates.map((item, i) =>
                                  i === idx ? { ...item, labelEn: e.target.value } : item,
                                ),
                              }))
                            }
                          />
                        </Field>
                        <Field label="Label (HI)">
                          <Input
                            maxLength={100}
                            className="hindi"
                            value={d.labelHi ?? ''}
                            placeholder="टियर-1 परीक्षा तिथि"
                            onChange={(e) =>
                              setHub((p) => ({
                                ...p,
                                dates: p.dates.map((item, i) =>
                                  i === idx ? { ...item, labelHi: e.target.value } : item,
                                ),
                              }))
                            }
                          />
                        </Field>
                        <div className="flex items-end">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-label={`Remove date ${idx + 1}`}
                            className="min-h-12 text-rose-700 dark:text-rose-300"
                            onClick={() =>
                              setHub((p) => ({
                                ...p,
                                dates: p.dates.filter((_, i) => i !== idx),
                              }))
                            }
                          >
                            <Trash2 size={15} aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Announcements */}
              <section className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-700">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                      <Megaphone size={15} aria-hidden="true" />
                      Announcements & Updates ({hub.announcements.length}/20)
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Official notifications, syllabus updates, and exam alerts shown in the Hub.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={hub.announcements.length >= 20}
                    onClick={() =>
                      setHub((p) => ({
                        ...p,
                        announcements: [
                          ...p.announcements,
                          {
                            _key: makeRowId('an'),
                            id: makeRowId('ann'),
                            titleEn: '',
                            titleHi: '',
                            dateIso: '',
                          },
                        ],
                      }))
                    }
                  >
                    <Plus size={14} aria-hidden="true" /> Add Update
                  </Button>
                </div>

                {hub.announcements.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500 dark:border-slate-700">
                    No announcements added yet.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {hub.announcements.map((a, idx) => (
                      <div
                        key={a._key}
                        className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3 sm:grid-cols-[1fr_1fr_150px_auto] dark:border-slate-700 dark:bg-slate-900/30"
                      >
                        <Field label="Title (EN) *">
                          <Input
                            maxLength={180}
                            value={a.titleEn}
                            placeholder="Notification PDF released"
                            onChange={(e) =>
                              setHub((p) => ({
                                ...p,
                                announcements: p.announcements.map((item, i) =>
                                  i === idx ? { ...item, titleEn: e.target.value } : item,
                                ),
                              }))
                            }
                          />
                        </Field>
                        <Field label="Title (HI)">
                          <Input
                            maxLength={180}
                            className="hindi"
                            value={a.titleHi ?? ''}
                            placeholder="आधिकारिक अधिसूचना जारी"
                            onChange={(e) =>
                              setHub((p) => ({
                                ...p,
                                announcements: p.announcements.map((item, i) =>
                                  i === idx ? { ...item, titleHi: e.target.value } : item,
                                ),
                              }))
                            }
                          />
                        </Field>
                        <Field label="Date (optional)">
                          <Input
                            maxLength={40}
                            value={a.dateIso ?? ''}
                            placeholder="2026-05-01"
                            onChange={(e) =>
                              setHub((p) => ({
                                ...p,
                                announcements: p.announcements.map((item, i) =>
                                  i === idx ? { ...item, dateIso: e.target.value } : item,
                                ),
                              }))
                            }
                          />
                        </Field>
                        <div className="flex items-end">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-label={`Remove announcement ${idx + 1}`}
                            className="min-h-12 text-rose-700 dark:text-rose-300"
                            onClick={() =>
                              setHub((p) => ({
                                ...p,
                                announcements: p.announcements.filter((_, i) => i !== idx),
                              }))
                            }
                          >
                            <Trash2 size={15} aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === 'featured' && (
            <div role="tabpanel" aria-labelledby="exam-tab-featured" className="grid gap-6 lg:grid-cols-2">
              {/* Featured Test Series */}
              <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Featured Test Series
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Pin up to 12 series inside this Exam Hub.
                    </p>
                  </div>
                  <Badge tone="blue">{hub.featuredSeriesIds.length} / 12</Badge>
                </div>
                <div className="relative">
                  <Search
                    size={15}
                    className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <Input
                    value={seriesSearch}
                    onChange={(e) => setSeriesSearch(e.target.value)}
                    placeholder="Filter test series…"
                    aria-label="Filter featured test series"
                    className="pl-9"
                  />
                </div>
                {seriesQuery.isLoading ? (
                  <p className="text-xs text-slate-500">Loading test series…</p>
                ) : seriesQuery.error ? (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    Unable to load store test series list.
                  </p>
                ) : (
                  <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                    {filteredSeries.length === 0 ? (
                      <p className="py-4 text-center text-xs text-slate-500">No series match.</p>
                    ) : (
                      filteredSeries.map((s) => {
                        const checked = hub.featuredSeriesIds.includes(s.id);
                        return (
                          <label
                            key={s.id}
                            className={cx(
                              'flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs',
                              checked
                                ? 'border-amber-300 bg-amber-50/70 dark:border-amber-600/60 dark:bg-amber-950/25'
                                : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/40',
                            )}
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={!checked && hub.featuredSeriesIds.length >= 12}
                                onChange={() => toggleIdSelection('featuredSeriesIds', s.id, 12)}
                                className="h-4 w-4 shrink-0 rounded accent-amber-500"
                              />
                              <span className="min-w-0 truncate font-medium text-slate-900 dark:text-slate-100">
                                {s.titleEn}
                              </span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5">
                              {s.exam?.nameEn && <Badge tone="gray">{s.exam.nameEn}</Badge>}
                              <Badge tone={s.status === 'PUBLISHED' ? 'green' : 'amber'}>
                                {s.status}
                              </Badge>
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                )}
              </section>

              {/* Featured Stake Duel Categories */}
              <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Featured Stake Duel Categories
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Pin up to 12 room categories in Compete tab.
                    </p>
                  </div>
                  <Badge tone="blue">{hub.featuredCategoryIds.length} / 12</Badge>
                </div>
                <div className="relative">
                  <Search
                    size={15}
                    className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <Input
                    value={categorySearch}
                    onChange={(e) => setCategorySearch(e.target.value)}
                    placeholder="Filter duel categories…"
                    aria-label="Filter featured duel categories"
                    className="pl-9"
                  />
                </div>
                {duelCategoriesQuery.isLoading ? (
                  <p className="text-xs text-slate-500">Loading duel categories…</p>
                ) : duelCategoriesQuery.error ? (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    Unable to load stake duel categories (requires tournament.read permission).
                  </p>
                ) : (
                  <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                    {filteredCategories.length === 0 ? (
                      <p className="py-4 text-center text-xs text-slate-500">No categories match.</p>
                    ) : (
                      filteredCategories.map((c) => {
                        const checked = hub.featuredCategoryIds.includes(c.id);
                        return (
                          <label
                            key={c.id}
                            className={cx(
                              'flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs',
                              checked
                                ? 'border-amber-300 bg-amber-50/70 dark:border-amber-600/60 dark:bg-amber-950/25'
                                : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/40',
                            )}
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={!checked && hub.featuredCategoryIds.length >= 12}
                                onChange={() => toggleIdSelection('featuredCategoryIds', c.id, 12)}
                                className="h-4 w-4 shrink-0 rounded accent-amber-500"
                              />
                              <span className="min-w-0 truncate font-medium text-slate-900 dark:text-slate-100">
                                {c.titleEn}
                              </span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5">
                              {c.examName && <Badge tone="gray">{c.examName}</Badge>}
                              <Badge tone={c.visible ? 'green' : 'amber'}>
                                {c.visible ? 'Visible' : 'Hidden'}
                              </Badge>
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                )}
              </section>
            </div>
          )}

          <div className="mt-4 space-y-2">
            <ErrorBox error={validationError} />
            <ErrorBox error={save.error} />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/80 px-5 py-3.5 dark:border-slate-700 dark:bg-slate-900/50">
          <div>
            {isEdit && onRequestDelete && initial.id && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                className="text-rose-700 dark:text-rose-300"
                onClick={() => {
                  const snapshot = initial as AdminExamHubNode;
                  dialogRef.current?.close();
                  onRequestDelete(snapshot);
                }}
              >
                <Trash2 size={15} aria-hidden="true" /> Delete Exam
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => dialogRef.current?.close()}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              <Sparkles size={15} aria-hidden="true" />
              {save.isPending ? 'Saving…' : isEdit ? 'Save Exam & Hub' : 'Create Exam'}
            </Button>
          </div>
        </div>
      </form>
    </dialog>
  );
}


