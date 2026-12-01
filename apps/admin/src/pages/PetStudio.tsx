import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatRupees,
  PET_ACTION_IDS,
  PET_ANIMATIONS,
  PET_AUDIENCE_SEGMENTS,
  PET_DEFAULT_CONFIG,
  PET_FEATURE_FLAGS,
  PET_PEEK_ZONES,
  petConfigSchema,
  type PetCampaign,
  type PetCampaignType,
  type PetConfig,
  type PetEventRule,
  type PetKnowledgeEntry,
  type PetPeekZone,
  type PetSegmentId,
  type PetTutorial,
} from '@testwise/shared';
import {
  Badge,
  Button,
  Card,
  CsvInput,
  DraftNumberInput,
  ErrorBox,
  Field,
  Input,
  PageHeader,
  Select,
  TabBar,
  Table,
  Textarea,
  Toggle,
  fmtDate,
  fromLocalInput,
  toLocalInput,
} from '../components/ui';
import { api, ApiError, can } from '../lib/api';
import { formatDiagnosticsBundle, recordDiagnostic, summarizeDiagnostics, useDiagnosticsSnapshot } from '../lib/diagnostics-react';
import calibration from '../../../mobile/assets/pet/calibration.json';
import manifest from '../../../mobile/assets/pet/manifest.json';

const assets = import.meta.glob('../../../mobile/assets/pet/256/**/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

const COMMON_ANCHORS = [
  'home.practice',
  'home.mistakes',
  'home.contest',
  'home.battle',
  'home.coins',
  'home.xp',
  'home.referral',
  'home.daily_progress',
  'home.notifications',
  'home.event_ads',
  'home.banners',
  'home.rewards',
  'home.tournaments',
  'home.missions',
  'home.overview',
  'nav.home',
  'nav.arena',
  'nav.tests',
  'nav.store',
  'nav.profile',
  'store.overview',
  'store.filters',
  'arena.overview',
  'arena.tabs',
  'arena.groups',
  'arena.filters',
  'arena.list',
  'duel.find',
  'coin.balance',
  'coin.offers',
  'tests.overview',
  'tests.tabs',
  'analysis.overview',
  'analysis.summary',
  'analysis.subjects',
  'analysis.trend',
  'results.score',
  'results.review',
  'contest.hero',
  'contest.prizes',
  'contest.action',
  'wallet.balance',
  'wallet.actions',
  'wallet.referral',
  'orders.overview',
  'rewards.overview',
  'profile.overview',
  'profile.analytics',
  'profile.referral',
  'profile.language',
  'support.overview',
  'support.faqs',
];

const SAFE_ZONES = ['dock', 'upper-right', 'middle-right', 'lower-right', 'top-bell'] as const;
const CAMPAIGN_TYPES: PetCampaignType[] = [
  'topup_conversion',
  'first_purchase_nudge',
  'repeat_purchase',
  'referral_growth',
  'event_promotion',
  'premium_series',
  'banner_ad',
  'retention_comeback',
];

type StudioTab = 'overview' | 'behavior' | 'campaigns' | 'intelligence' | 'tutorials' | 'localization' | 'analytics' | 'admin';

type AnalyticsPayload = {
  since: string;
  attributionWindowHours?: number;
  configStatus?: {
    draftEnabled: boolean;
    publishedEnabled: boolean;
    draftPromotionsEnabled: boolean;
    publishedPromotionsEnabled: boolean;
    campaignsCount: number;
    activeCampaignsCount: number;
    tutorialsCount: number;
  };
  events: { event: string; experiment: string; _count: { _all: number } }[];
  tutorials: { tutorialId: string; status: string; _count: { _all: number } }[];
  silenceReasons?: { reason: string; count: number }[];
  dailyTrend?: { date: string; interactions: number; clicks: number; dismissals: number; shortfalls: number; events: number }[];
  recentEvents?: {
    id: string;
    event: string;
    route: string;
    tutorialId: string | null;
    experiment: string;
    meta: Record<string, unknown> | null;
    createdAt: string;
  }[];
  summary?: {
    activeUsersExposed: number;
    optOutUsers: number;
    optOutRatePct: number;
    tutorialCompletionRatePct: number;
    shortfallsDetected: number;
    assetFailures: number;
    referralCoinCostPaise: number;
  };
  experiments?: {
    experiment: string;
    usersExposed: number;
    interactions: number;
    clicks: number;
    dismissals: number;
    paidOrdersCount: number;
    grossRevenuePaise: number;
    refundedPaise: number;
    gatewayFeesPaise: number;
    netContributionPaise: number;
  }[];
  campaigns?: {
    campaignId: string;
    impressions: number;
    clicks: number;
    dismissals: number;
    ctrPct: number;
    paidOrdersCount: number;
    grossRevenuePaise: number;
    refundedPaise: number;
    gatewayFeesPaise: number;
    netContributionPaise: number;
  }[];
};

type SimulationResult = {
  route: string;
  scenario: string;
  promotionsEnabled: boolean;
  segments: PetSegmentId[];
  matchedCampaigns: { id: string; name: string; priority: number }[];
  suppressedCampaigns: { id: string; name: string; reason: string }[];
  matchingTutorials: { id: string; trigger: string; completion: string; anchor: string }[];
  finalDecision: 'ACT' | 'SILENCE';
  decisionTrace?: string[];
};

type ConfigRow = { key: string; value: PetConfig; version: number; updatedAt?: string | null };

let seqCounter = 0;
function uniqueId(prefix: string, existing: { id: string }[]) {
  const taken = new Set(existing.map((e) => e.id));
  let candidate = `${prefix}.${Date.now().toString(36)}`;
  while (taken.has(candidate)) {
    seqCounter += 1;
    candidate = `${prefix}.${Date.now().toString(36)}_${seqCounter}`;
  }
  return candidate;
}

function deepMergePetConfig(raw?: Partial<PetConfig> | null): PetConfig {
  const base = structuredClone(PET_DEFAULT_CONFIG);
  if (!raw || typeof raw !== 'object') return base;
  return {
    ...base,
    ...raw,
    peekZones: Array.isArray(raw.peekZones) && raw.peekZones.length > 0 ? raw.peekZones : base.peekZones,
    safeZones: Array.isArray(raw.safeZones) && raw.safeZones.length > 0 ? raw.safeZones : base.safeZones,
    customStrings: { ...base.customStrings, ...(raw.customStrings ?? {}) },
    knowledge: Array.isArray(raw.knowledge) ? structuredClone(raw.knowledge) : base.knowledge,
    eventRules: Array.isArray(raw.eventRules) ? structuredClone(raw.eventRules) : base.eventRules,
    campaigns: Array.isArray(raw.campaigns) ? structuredClone(raw.campaigns) : base.campaigns,
    tutorials: Array.isArray(raw.tutorials) ? structuredClone(raw.tutorials) : base.tutorials,
  };
}

function extractTokens(s: string): string[] {
  return [...new Set([...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]))].sort();
}

function Preview({ speed, greetingDelayMs }: { speed: number; greetingDelayMs: number }) {
  const [name, setName] = useState<(typeof PET_ANIMATIONS)[number]>('Greetings');
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(true);
  const animation = manifest.animations[name];
  const cal = (calibration.animations as Record<string, { scale: number; translateY: number }>)[name] ?? { scale: 1, translateY: 0 };
  const safeSpeed = Number.isFinite(speed) && speed > 0 ? Math.max(0.25, Math.min(3, speed)) : 1;
  const safeDelay = Number.isFinite(greetingDelayMs) ? Math.max(0, Math.min(3000, greetingDelayMs)) : 0;

  useEffect(() => {
    if (!playing) return;
    const baseMs = animation.frames[frame].durationMs;
    const extra = name === 'Greetings' && frame === 0 ? safeDelay : 0;
    const timer = setTimeout(() => {
      if (frame + 1 < animation.frames.length) setFrame(frame + 1);
      else if (animation.loop) setFrame(0);
      else setPlaying(false);
    }, Math.max(24, Math.round(baseMs / safeSpeed + extra)));
    return () => clearTimeout(timer);
  }, [playing, frame, animation, safeSpeed, name, safeDelay]);

  return (
    <Card title="Calibrated animation preview (10 sequences / 74 frames)">
      <div className="flex flex-wrap items-center gap-6">
        <div className="relative flex h-48 w-48 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-gray-200 bg-gray-50 dark:border-slate-700 dark:bg-slate-900/50">
          <img
            alt={`${name}, frame ${frame + 1}`}
            width="192"
            height="192"
            style={{ transform: `translateY(${Math.round(cal.translateY * 192)}px) scale(${cal.scale})` }}
            src={assets[`../../../mobile/assets/pet/${animation.frames[frame].assets['256']}`]}
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-[6.6%] border-b border-dashed border-amber-500/50" />
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <Field label="Animation sequence">
            <Select
              value={name}
              onChange={(e) => {
                setName(e.target.value as typeof name);
                setFrame(0);
                setPlaying(true);
              }}
              className="max-w-xs"
            >
              {PET_ANIMATIONS.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </Select>
          </Field>
          <p className="text-sm text-gray-600">
            Frame {frame + 1} / {animation.frames.length} · {animation.frames[frame].durationMs} ms · scale {cal.scale}, ty {cal.translateY}
            {name === 'Greetings' && frame === 0 ? ` (+${safeDelay} ms hold)` : ''}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => setPlaying(!playing)}>
              {playing ? 'Pause' : 'Play'}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setFrame(0);
                setPlaying(true);
              }}
            >
              Replay
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setPlaying(false);
                setFrame((frame + 1) % animation.frames.length);
              }}
            >
              Next frame
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

function DecisionSimulator({ draft, dirty }: { draft: PetConfig; dirty: boolean }) {
  const [scenario, setScenario] = useState<'newcomer' | 'active_free' | 'shortfall_buyer' | 'minor' | 'pending_support' | 'opted_out'>('active_free');
  const [route, setRoute] = useState('/home');
  const [userId, setUserId] = useState('');
  const [evalUnsaved, setEvalUnsaved] = useState(true);

  const sim = useMutation({
    mutationFn: () => {
      const parsedDraft = evalUnsaved ? petConfigSchema.parse(draft) : undefined;
      return api<SimulationResult>('/v1/admin/pet/simulate', {
        method: 'POST',
        json: {
          scenario,
          route,
          useDraft: true,
          ...(userId.trim() ? { userId: userId.trim() } : {}),
          ...(parsedDraft ? { draftConfig: parsedDraft } : {}),
        },
      });
    },
  });

  return (
    <Card
      title="Server Decision & Eligibility Simulator"
      actions={
        <Button onClick={() => sim.mutate()} disabled={sim.isPending}>
          {sim.isPending ? 'Evaluating…' : 'Run Simulation'}
        </Button>
      }
    >
      <p className="-mt-2 mb-4 text-sm text-gray-500">
        Evaluates segmentation, minor compliance, opt-outs, support holds, and campaign caps via the backend engine.
        {dirty ? ' Toggle below to simulate your unsaved local edits directly.' : ''}
      </p>

      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Scenario">
          <Select value={scenario} onChange={(e) => setScenario(e.target.value as typeof scenario)}>
            <option value="newcomer">Newcomer (0 tests)</option>
            <option value="active_free">Active Free Learner (4 tests, 0 paid)</option>
            <option value="shortfall_buyer">Shortfall Buyer (past customer, 30 coins)</option>
            <option value="minor">Under-18 Account (minor restricted)</option>
            <option value="pending_support">Pending Support Ticket</option>
            <option value="opted_out">Promotions Opted-Out User</option>
          </Select>
        </Field>
        <Field label="Route">
          <Select value={route} onChange={(e) => setRoute(e.target.value)}>
            {['/home', '/store', '/arena', '/wallet', '/tests', '/orders', '/analysis', '/support'].map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Optional Real User ID">
          <Input placeholder="Leave blank for synthetic scenario" value={userId} onChange={(e) => setUserId(e.target.value)} />
        </Field>
      </div>

      <div className="mt-3">
        <Toggle checked={evalUnsaved} onChange={setEvalUnsaved} label="Simulate using current Studio editor state (including unsaved edits)" />
      </div>

      <div className="mt-3">
        <ErrorBox error={sim.error} />
      </div>

      {sim.data && (
        <div className="mt-4 space-y-2 rounded-xl border border-gray-200 bg-gray-50 p-4 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-bold">Outcome:</span>
            <Badge tone={sim.data.finalDecision === 'ACT' ? 'green' : 'gray'}>{sim.data.finalDecision}</Badge>
            <span className="text-xs text-gray-600">promotionsEnabled={String(sim.data.promotionsEnabled)}</span>
          </div>
          <p>
            <strong>Matched Segments:</strong> {sim.data.segments.join(', ') || 'None'}
          </p>
          <p>
            <strong>Matched Campaigns:</strong>{' '}
            {sim.data.matchedCampaigns.length ? sim.data.matchedCampaigns.map((c) => `${c.name} (p=${c.priority})`).join(', ') : 'None'}
          </p>
          {sim.data.suppressedCampaigns.length > 0 && (
            <p>
              <strong>Suppressed:</strong> {sim.data.suppressedCampaigns.map((c) => `${c.name}: ${c.reason}`).join(' · ')}
            </p>
          )}
          <p>
            <strong>Matching Tutorials:</strong>{' '}
            {sim.data.matchingTutorials.length ? sim.data.matchingTutorials.map((t) => `${t.id} [${t.trigger}/${t.completion}]`).join(', ') : 'None'}
          </p>
          {sim.data.decisionTrace && sim.data.decisionTrace.length > 0 && (
            <pre className="mt-2 overflow-x-auto rounded-lg bg-white p-2.5 text-xs text-gray-700">{sim.data.decisionTrace.join('\n')}</pre>
          )}
        </div>
      )}
    </Card>
  );
}

export function PetStudioPage() {
  const qc = useQueryClient();
  const writable = can('config.write');
  const diagEntries = useDiagnosticsSnapshot();
  const diagSummary = useMemo(() => summarizeDiagnostics(diagEntries), [diagEntries]);

  const [draft, setDraft] = useState<PetConfig>(() => deepMergePetConfig(null));
  const [baseline, setBaseline] = useState<PetConfig>(() => deepMergePetConfig(null));
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [saveError, setSaveError] = useState<unknown>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<StudioTab>('overview');
  const [selectedTutorial, setSelectedTutorial] = useState(0);
  const [selectedKnowledge, setSelectedKnowledge] = useState(0);
  const [selectedCampaign, setSelectedCampaign] = useState(0);

  const configs = useQuery({ queryKey: ['pet-config'], queryFn: () => api<ConfigRow[]>('/v1/admin/config'), enabled: can('config.read') });
  const history = useQuery({ queryKey: ['pet-versions'], queryFn: () => api<{ version: number }[]>('/v1/admin/config/pet.published/history'), enabled: can('config.read') });
  const analytics = useQuery({
    queryKey: ['pet-analytics'],
    queryFn: () => api<AnalyticsPayload>('/v1/admin/pet/analytics'),
    enabled: can('config.read'),
  });

  const saved = configs.data?.find((c) => c.key === 'pet.draft');
  const published = configs.data?.find((c) => c.key === 'pet.published');
  const serverVersionKey = configs.data ? `${saved?.version ?? 0}:${published?.version ?? 0}` : null;
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(baseline), [draft, baseline]);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  useEffect(() => {
    if (!configs.data || !serverVersionKey) return;
    if (loadedKey === null || (!dirtyRef.current && loadedKey !== serverVersionKey)) {
      const source = saved && saved.version > 0 ? saved.value : published?.value ?? saved?.value ?? null;
      const merged = deepMergePetConfig(source);
      setDraft(merged);
      setBaseline(merged);
      setLoadedKey(serverVersionKey);
    }
  }, [configs.data, saved, published, serverVersionKey, loadedKey]);

  const loaded = loadedKey !== null;

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const invalidateAllPetQueries = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['pet-config'] }),
      qc.invalidateQueries({ queryKey: ['config'] }),
      qc.invalidateQueries({ queryKey: ['pet-versions'] }),
      qc.invalidateQueries({ queryKey: ['config-history', 'pet.published'] }),
      qc.invalidateQueries({ queryKey: ['config-history', 'pet.draft'] }),
      qc.invalidateQueries({ queryKey: ['pet-analytics'] }),
    ]);
  };

  async function forceReloadFromServer() {
    setConflict(false);
    setSaveError(null);
    setLoadedKey(null);
    await configs.refetch();
    setNotice('Reloaded latest server configuration.');
  }

  async function save(publish = false) {
    setBusy(true);
    setNotice('');
    setSaveError(null);
    setConflict(false);
    try {
      const value = petConfigSchema.parse(draft);
      await api('/v1/admin/config/pet.draft', {
        method: 'PUT',
        json: { value, expectedVersion: saved?.version ?? 0 },
      });
      if (publish) {
        try {
          await api('/v1/admin/config/pet.published', {
            method: 'PUT',
            json: { value, expectedVersion: published?.version ?? 0 },
          });
        } catch (pubErr) {
          // Draft succeeded cleanly; refresh config cache so saved.version stays in sync even if Publish conflicted.
          await invalidateAllPetQueries();
          throw pubErr;
        }
      }
      setBaseline(structuredClone(value));
      setDraft(structuredClone(value));
      await invalidateAllPetQueries();
      setNotice(publish ? 'Published live. Student apps receive this configuration on next refresh.' : 'Draft saved.');
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setConflict(true);
      setSaveError(e);
      recordDiagnostic({
        kind: e instanceof ApiError && e.status === 409 ? 'config_conflict' : e instanceof ApiError ? 'api_error' : 'validation',
        action: publish ? 'pet_studio.publish' : 'pet_studio.save_draft',
        status: e instanceof ApiError ? e.status : undefined,
        requestId: e instanceof ApiError ? e.requestId : undefined,
        message: e instanceof Error ? e.message : 'Save failed',
        reportToServer: true,
      });
    } finally {
      setBusy(false);
    }
  }

  async function restore(version: number) {
    setBusy(true);
    setSaveError(null);
    setConflict(false);
    try {
      await api('/v1/admin/config/pet.published/restore', {
        method: 'POST',
        json: { version, expectedVersion: published?.version ?? 0 },
      });
      await invalidateAllPetQueries();
      setNotice(`Restored published version v${version}. Draft remains separate — click "Load Published into Draft" if needed.`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setConflict(true);
      setSaveError(e);
    } finally {
      setBusy(false);
    }
  }

  const update = (patch: Partial<PetConfig>) => setDraft((d) => ({ ...d, ...patch }));
  const campaigns = draft.campaigns ?? [];
  const safeCampIdx = Math.min(selectedCampaign, Math.max(0, campaigns.length - 1));
  const camp = campaigns[safeCampIdx];
  const updateCamp = (patch: Partial<PetCampaign>) =>
    update({ campaigns: campaigns.map((c, i) => (i === safeCampIdx ? { ...c, ...patch } : c)) });

  const safeTutIdx = Math.min(selectedTutorial, Math.max(0, draft.tutorials.length - 1));
  const step = draft.tutorials[safeTutIdx];
  const updateStep = (patch: Partial<PetTutorial>) =>
    update({ tutorials: draft.tutorials.map((t, i) => (i === safeTutIdx ? { ...t, ...patch } : t)) });

  const safeKnowIdx = Math.min(selectedKnowledge, Math.max(0, draft.knowledge.length - 1));
  const knowledgeItem = draft.knowledge[safeKnowIdx];
  const updateKnowledge = (patch: Partial<PetKnowledgeEntry>) =>
    update({ knowledge: draft.knowledge.map((k, i) => (i === safeKnowIdx ? { ...k, ...patch } : k)) });

  const updateRule = (id: PetEventRule['id'], patch: Partial<PetEventRule>) =>
    update({ eventRules: draft.eventRules.map((r) => (r.id === id ? { ...r, ...patch } : r)) });

  const togglePeekZone = (zone: PetPeekZone) => {
    const next = draft.peekZones.includes(zone) ? draft.peekZones.filter((z) => z !== zone) : [...draft.peekZones, zone];
    if (next.length > 0) update({ peekZones: next });
  };

  const toggleSafeZone = (zone: (typeof SAFE_ZONES)[number]) => {
    const next = draft.safeZones.includes(zone) ? draft.safeZones.filter((z) => z !== zone) : [...draft.safeZones, zone];
    if (next.length > 0) update({ safeZones: next });
  };

  const toggleCampaignSegment = (seg: PetSegmentId) => {
    if (!camp) return;
    const has = camp.targetSegments.includes(seg);
    updateCamp({ targetSegments: has ? camp.targetSegments.filter((s) => s !== seg) : [...camp.targetSegments, seg] });
  };

  const localizationIssues = useMemo(() => {
    const issues: string[] = [];
    for (const [k, val] of Object.entries(draft.customStrings)) {
      if (k.endsWith('En')) {
        const hiKey = `${k.slice(0, -2)}Hi` as keyof PetConfig['customStrings'];
        const hiVal = draft.customStrings[hiKey];
        if (!hiVal?.trim()) issues.push(`Missing Hindi customString for ${k}`);
        const tEn = extractTokens(val);
        const tHi = extractTokens(hiVal ?? '');
        if (JSON.stringify(tEn) !== JSON.stringify(tHi)) {
          issues.push(`Variable mismatch in ${k}/${hiKey}: EN [${tEn.join(', ')}] vs HI [${tHi.join(', ')}]`);
        }
      }
      if (/lifetime/i.test(val) || /[<>]/.test(val)) issues.push(`Forbidden phrasing or HTML tag in ${k}`);
    }
    for (const t of draft.tutorials) {
      if (!t.hi.trim()) issues.push(`Tutorial ${t.id} missing Hindi translation`);
      if (/lifetime/i.test(t.en) || /आजीवन/.test(t.hi) || /[<>]/.test(t.en + t.hi)) issues.push(`Invalid wording/HTML in tutorial ${t.id}`);
    }
    for (const c of campaigns) {
      if (!c.bodyHi.trim() || !c.titleHi.trim()) issues.push(`Campaign "${c.name}" (${c.id}) missing Hindi copy`);
      if (/lifetime/i.test(c.bodyEn) || /आजीवन/.test(c.bodyHi) || /[<>]/.test(c.titleEn + c.titleHi + c.bodyEn + c.bodyHi)) {
        issues.push(`Invalid wording/HTML in campaign "${c.name}" (${c.id})`);
      }
    }
    return issues;
  }, [draft, campaigns]);

  if (!can('config.read')) {
    return (
      <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-6">
        <h1 className="text-xl font-bold">Access required</h1>
        <p className="mt-2 text-sm">Pet Growth Studio requires configuration read permission.</p>
      </div>
    );
  }

  const sum = analytics.data?.summary;
  const expTotals = (analytics.data?.experiments ?? []).reduce(
    (acc, e) => ({
      gross: acc.gross + e.grossRevenuePaise,
      net: acc.net + e.netContributionPaise,
      orders: acc.orders + e.paidOrdersCount,
    }),
    { gross: 0, net: 0, orders: 0 },
  );

  const addCampaign = (preset: 'topup' | 'referral' | 'series' | 'custom') => {
    const id = uniqueId(`camp.${preset}`, campaigns);
    const templates: Record<'topup' | 'referral' | 'series' | 'custom', PetCampaign> = {
      topup: {
        id,
        name: 'Active Free Learner Top-Up Pack Discovery',
        type: 'topup_conversion',
        enabled: true,
        status: 'ACTIVE',
        priority: 22,
        targetSegments: ['active_free_learner', 'event_interested'],
        routes: ['/home', '/arena', '/wallet'],
        titleEn: 'Unlock Paid Contests',
        titleHi: 'पेड प्रतियोगिताएँ खोलें',
        bodyEn: 'Hi {{name}}, explore starter Coin Packs in Wallet when joining upcoming paid contests.',
        bodyHi: '{{name}}, आगामी पेड प्रतियोगिताओं के लिए वॉलेट में शुरुआती कॉइन पैक देखें।',
        ctaLabelEn: 'View Coin Packs',
        ctaLabelHi: 'पैक देखें',
        actionId: 'SHOW_TOPUP_OPTIONS',
        actionRoute: '/wallet/topup',
        linkedPackId: '',
        linkedSeriesSlug: '',
        linkedTournamentSlug: '',
        linkedBannerId: '',
        couponCode: '',
        minBalanceCoins: null,
        maxBalanceCoins: 40,
        startsAt: null,
        endsAt: null,
        cooldownSeconds: 3600,
        maxImpressionsPerDay: 1,
        maxImpressionsPerSession: 1,
        hideAfterDismissals: 2,
        variantAWeight: 100,
      },
      referral: {
        id,
        name: 'Active Referral Growth Campaign',
        type: 'referral_growth',
        enabled: true,
        status: 'ACTIVE',
        priority: 18,
        targetSegments: ['returning', 'experienced'],
        routes: ['/home', '/wallet'],
        titleEn: 'Invite Friends to Testwise',
        titleHi: 'दोस्तों को Testwise पर बुलाएँ',
        bodyEn: 'Hi {{name}}, review active referral rules & signup bonus terms and invite friends.',
        bodyHi: '{{name}}, सक्रिय रेफ़रल नियम व बोनस शर्तें देखें और दोस्तों को आमंत्रित करें।',
        ctaLabelEn: 'Referral Terms',
        ctaLabelHi: 'रेफ़रल देखें',
        actionId: 'SHOW_REFERRAL_PROGRAM',
        actionRoute: '/wallet/referral',
        linkedPackId: '',
        linkedSeriesSlug: '',
        linkedTournamentSlug: '',
        linkedBannerId: '',
        couponCode: '',
        minBalanceCoins: null,
        maxBalanceCoins: null,
        startsAt: null,
        endsAt: null,
        cooldownSeconds: 7200,
        maxImpressionsPerDay: 1,
        maxImpressionsPerSession: 1,
        hideAfterDismissals: 2,
        variantAWeight: 100,
      },
      series: {
        id,
        name: 'Exam-Matched Premium Test Series Discovery',
        type: 'premium_series',
        enabled: true,
        status: 'ACTIVE',
        priority: 20,
        targetSegments: ['exam_specific', 'premium_interested'],
        routes: ['/home', '/store'],
        titleEn: 'Structured Mock Series for {{exam}}',
        titleHi: '{{exam}} के लिए मॉक टेस्ट सीरीज़',
        bodyEn: 'Hi {{name}}, check out exam-matched test series with free preview tests inside.',
        bodyHi: '{{name}}, मुफ़्त झलक टेस्ट के साथ अपनी परीक्षा के लिए टेस्ट सीरीज़ देखें।',
        ctaLabelEn: 'Browse Series',
        ctaLabelHi: 'सीरीज़ देखें',
        actionId: 'SHOW_TEST_SERIES',
        actionRoute: '/store',
        linkedPackId: '',
        linkedSeriesSlug: '',
        linkedTournamentSlug: '',
        linkedBannerId: '',
        couponCode: '',
        minBalanceCoins: null,
        maxBalanceCoins: null,
        startsAt: null,
        endsAt: null,
        cooldownSeconds: 3600,
        maxImpressionsPerDay: 1,
        maxImpressionsPerSession: 1,
        hideAfterDismissals: 2,
        variantAWeight: 100,
      },
      custom: {
        id,
        name: 'Custom Growth Campaign',
        type: 'event_promotion',
        enabled: false,
        status: 'DRAFT',
        priority: 15,
        targetSegments: [],
        routes: ['/home'],
        titleEn: 'Explore Upcoming Events',
        titleHi: 'आगामी प्रतियोगिताएँ देखें',
        bodyEn: 'Hi {{name}}, discover live tournaments and practice tests matching your goal.',
        bodyHi: '{{name}}, अपने लक्ष्य से मेल खाती प्रतियोगिताएँ और अभ्यास टेस्ट देखें।',
        ctaLabelEn: 'Explore',
        ctaLabelHi: 'देखें',
        actionId: 'NAVIGATE_TO_ROUTE',
        actionRoute: '/arena',
        linkedPackId: '',
        linkedSeriesSlug: '',
        linkedTournamentSlug: '',
        linkedBannerId: '',
        couponCode: '',
        minBalanceCoins: null,
        maxBalanceCoins: null,
        startsAt: null,
        endsAt: null,
        cooldownSeconds: 3600,
        maxImpressionsPerDay: 1,
        maxImpressionsPerSession: 1,
        hideAfterDismissals: 2,
        variantAWeight: 100,
      },
    };
    update({ campaigns: [...campaigns, templates[preset]] });
    setSelectedCampaign(campaigns.length);
  };

  const lockFields = !writable || busy || !loaded;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pet Growth Studio"
        subtitle={`Companion UX, quiet timing budgets, targeted campaigns, localization checks & net revenue attribution · Draft v${saved?.version ?? 0} · Published v${published?.version ?? 0}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {dirty && <Badge tone="amber">Unsaved changes</Badge>}
            {dirty && writable && (
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDraft(structuredClone(baseline))}>
                Discard changes
              </Button>
            )}
            <Button variant="secondary" disabled={!writable || busy || !loaded} onClick={() => void save(false)}>
              {busy ? 'Saving…' : 'Save draft'}
            </Button>
            <Button disabled={!writable || busy || !loaded} onClick={() => void save(true)}>
              {busy ? 'Publishing…' : 'Publish Live'}
            </Button>
          </div>
        }
      />

      {!writable && (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Read-only access: your admin role has <span className="font-mono">config.read</span> without <span className="font-mono">config.write</span>. Controls are locked.
        </div>
      )}

      {configs.isLoading && <p role="status" className="text-sm text-gray-600">Loading Pet Studio configuration…</p>}

      {configs.isError && (
        <div className="space-y-3">
          <ErrorBox error={configs.error} />
          <Button variant="secondary" onClick={() => void configs.refetch()}>
            Retry loading settings
          </Button>
        </div>
      )}

      <ErrorBox error={saveError} />

      {conflict && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          <span>Another admin or session updated this config on the server. Reload the latest version before saving.</span>
          <Button size="sm" variant="secondary" onClick={() => void forceReloadFromServer()}>
            Reload latest config
          </Button>
        </div>
      )}

      {notice && (
        <p role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
          {notice}
        </p>
      )}

      <TabBar
        label="Pet Growth Studio sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'behavior', label: 'Animations & Quiet Policy' },
          { id: 'campaigns', label: `Campaigns (${campaigns.length})` },
          { id: 'intelligence', label: 'Intelligence & Simulator' },
          { id: 'tutorials', label: `Tutorials (${draft.tutorials.length})` },
          { id: 'localization', label: `Localization (${localizationIssues.length})` },
          { id: 'analytics', label: 'Attribution & Logs' },
          { id: 'admin', label: 'Versioning & Safety' },
        ]}
      />

      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <Card>
              <p className="text-xs font-semibold text-gray-500">Companion Status</p>
              <p className="mt-1 text-xl font-bold">{draft.enabled ? 'Enabled' : 'Disabled'}</p>
              <p className="text-xs text-gray-500">Promos: {draft.promotionsEnabled ? 'On (Capped)' : 'Off'}</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold text-gray-500">Exposed Users (30d)</p>
              <p className="mt-1 text-xl font-bold">{sum?.activeUsersExposed ?? 0}</p>
              <p className="text-xs text-gray-500">Tut done: {sum?.tutorialCompletionRatePct ?? 0}%</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold text-gray-500">Attributed Orders (30d)</p>
              <p className="mt-1 text-xl font-bold">{expTotals.orders}</p>
              <p className="text-xs text-gray-500">{campaigns.filter((c) => c.enabled && c.status === 'ACTIVE').length} active campaigns</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold text-gray-500">Net Contribution (30d)</p>
              <p className="mt-1 text-xl font-bold text-emerald-700">{formatRupees(expTotals.net)}</p>
              <p className="text-xs text-gray-500">Gross {formatRupees(expTotals.gross)}</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold text-gray-500">Promo Opt-Out Rate</p>
              <p className="mt-1 text-xl font-bold">{sum?.optOutRatePct ?? 0}%</p>
              <p className="text-xs text-gray-500">{sum?.optOutUsers ?? 0} users</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold text-gray-500">Diagnostics & Shortfalls</p>
              <p className="mt-1 text-xl font-bold">{sum?.assetFailures ?? 0}</p>
              <p className="text-xs text-gray-500">
                Asset err · Shortfalls: {sum?.shortfallsDetected ?? 0} · Admin err: {diagSummary.errorCount}
              </p>
            </Card>
          </div>
          <Preview speed={draft.speed} greetingDelayMs={draft.greetingDelayMs} />
        </div>
      )}

      {tab === 'behavior' && (
        <div className="space-y-6">
          <Card title="Behavior, Safety & Quiet Interruption Budgets">
            <p className="-mt-2 mb-4 text-sm text-gray-500">
              Unsolicited popups obey strict session and daily caps. Commercial offers still yield to user opt-outs, under-18 rules, open support tickets, and exams/duels/checkout.
            </p>
            <fieldset disabled={lockFields} className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {(
                  [
                    'enabled',
                    'alwaysGreetOnOpen',
                    'celebrate',
                    'recommendations',
                    'promotionsEnabled',
                    'peekingEnabled',
                    'autonomyEnabled',
                    'notificationsEnabled',
                    'scrollSuggestionsEnabled',
                    'supportEnabled',
                  ] as const
                ).map((key) => (
                  <div key={key} className="rounded-xl bg-gray-50 px-3 py-1">
                    <Toggle checked={draft[key]} disabled={lockFields} onChange={(val) => update({ [key]: val })} label={key} />
                  </div>
                ))}
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Field label="Companion Name">
                  <Input value={draft.name} maxLength={30} onChange={(e) => update({ name: e.target.value })} />
                </Field>
                <Field label="Dock Side">
                  <Select value={draft.dock} onChange={(e) => update({ dock: e.target.value as 'left' | 'right' })}>
                    <option value="left">left</option>
                    <option value="right">right</option>
                  </Select>
                </Field>
                <Field label="Experiment ID" hint="Lowercase alphanumeric / _ / - (append -ab for 15% control)">
                  <Input value={draft.experiment} maxLength={40} onChange={(e) => update({ experiment: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '') })} />
                </Field>

                {(
                  [
                    { key: 'speed', label: 'Animation speed (0.5–2)', min: 0.5, max: 2, step: 0.1, integer: false },
                    { key: 'greetingDelayMs', label: 'Greeting wave hold (ms)', min: 0, max: 3000, step: 100, integer: true },
                    { key: 'greetingHours', label: 'Hours between greetings', min: 1, max: 720, step: 1, integer: false },
                    { key: 'cooldownSeconds', label: 'Bubble cooldown (s)', min: 60, max: 86400, step: 10, integer: false },
                    { key: 'maxAppearances', label: 'Max appearances / session', min: 0, max: 10, step: 1, integer: true },
                    { key: 'maxUnsolicitedPerSession', label: 'Max unsolicited / session', min: 0, max: 10, step: 1, integer: true },
                    { key: 'minSecondsBetweenUnsolicited', label: 'Min seconds between popups', min: 15, max: 3600, step: 5, integer: true },
                    { key: 'maxPromotionsPerDay', label: 'Max promos / day', min: 0, max: 10, step: 1, integer: true },
                    { key: 'maxPromotionsPerSession', label: 'Max promos / session', min: 0, max: 5, step: 1, integer: true },
                    { key: 'quietAfterDismissals', label: 'Quiet after dismissals', min: 1, max: 10, step: 1, integer: true },
                    { key: 'idleSeconds', label: 'Idle sleep delay (s)', min: 10, max: 120, step: 1, integer: false },
                    { key: 'idlePeekSeconds', label: 'Idle peek interval (s)', min: 30, max: 1800, step: 10, integer: true },
                    { key: 'peekProbability', label: 'Peek probability (0–1)', min: 0, max: 1, step: 0.05, integer: false },
                    { key: 'rolloutPercent', label: 'Rollout % (0–100)', min: 0, max: 100, step: 1, integer: true },
                  ] as const
                ).map((cfg) => (
                  <Field key={cfg.key} label={cfg.label}>
                    <DraftNumberInput
                      value={draft[cfg.key]}
                      min={cfg.min}
                      max={cfg.max}
                      step={cfg.step}
                      integer={cfg.integer}
                      disabled={lockFields}
                      onCommit={(val) => update({ [cfg.key]: val })}
                    />
                  </Field>
                ))}
              </div>

              <div className="space-y-3 rounded-xl border border-gray-200 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Allowed right-edge peeking zones (at least 1)</p>
                <div className="flex flex-wrap gap-3">
                  {PET_PEEK_ZONES.map((zone) => (
                    <label key={zone} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-200 px-3 py-1.5 text-sm">
                      <input type="checkbox" checked={draft.peekZones.includes(zone)} onChange={() => togglePeekZone(zone)} />
                      {zone}
                    </label>
                  ))}
                </div>
                <p className="pt-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Safe companion anchors (at least 1)</p>
                <div className="flex flex-wrap gap-3">
                  {SAFE_ZONES.map((zone) => (
                    <label key={zone} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-200 px-3 py-1.5 text-sm">
                      <input type="checkbox" checked={draft.safeZones.includes(zone)} onChange={() => toggleSafeZone(zone)} />
                      {zone}
                    </label>
                  ))}
                </div>
              </div>
            </fieldset>
          </Card>
          <Preview speed={draft.speed} greetingDelayMs={draft.greetingDelayMs} />
        </div>
      )}

      {tab === 'campaigns' && (
        <Card
          title="Targeted Growth Campaigns"
          actions={
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" disabled={lockFields} onClick={() => addCampaign('topup')}>
                + Top-Up Preset
              </Button>
              <Button size="sm" variant="secondary" disabled={lockFields} onClick={() => addCampaign('referral')}>
                + Referral Preset
              </Button>
              <Button size="sm" variant="secondary" disabled={lockFields} onClick={() => addCampaign('series')}>
                + Series Preset
              </Button>
              <Button size="sm" disabled={lockFields} onClick={() => addCampaign('custom')}>
                + Custom
              </Button>
            </div>
          }
        >
          <p className="-mt-2 mb-4 text-sm text-gray-500">
            Server-verified commercial offers matched deterministically by segment, route, coin balance range, schedule window, and impression caps.
          </p>

          {campaigns.length === 0 ? (
            <div className="rounded-xl bg-gray-50 p-4 text-sm text-gray-600">
              No commercial campaigns configured yet. Add a preset or custom campaign above.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <Select
                  aria-label="Select campaign to edit"
                  className="max-w-md"
                  value={safeCampIdx}
                  onChange={(e) => setSelectedCampaign(Number(e.target.value))}
                >
                  {campaigns.map((c, i) => (
                    <option key={c.id} value={i}>
                      [{c.status}] {c.name} (p={c.priority})
                    </option>
                  ))}
                </Select>
                {camp && (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={lockFields}
                      onClick={() => {
                        const clone: PetCampaign = {
                          ...structuredClone(camp),
                          id: uniqueId(camp.id.slice(0, 40), campaigns),
                          name: `${camp.name} (copy)`,
                          status: 'DRAFT',
                        };
                        update({ campaigns: [...campaigns, clone] });
                        setSelectedCampaign(campaigns.length);
                      }}
                    >
                      Duplicate
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={lockFields}
                      onClick={() => {
                        update({ campaigns: campaigns.filter((_, i) => i !== safeCampIdx) });
                        setSelectedCampaign(Math.max(0, safeCampIdx - 1));
                      }}
                    >
                      Remove
                    </Button>
                  </>
                )}
              </div>

              {camp && (
                <fieldset disabled={lockFields} className="grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2 rounded-xl bg-gray-50 px-3 py-1">
                    <Toggle checked={camp.enabled} disabled={lockFields} onChange={(val) => updateCamp({ enabled: val })} label="Campaign enabled" />
                  </div>
                  <Field label="Campaign ID">
                    <Input value={camp.id} maxLength={80} onChange={(e) => updateCamp({ id: e.target.value.replace(/[^a-zA-Z0-9_.-]/g, '') })} />
                  </Field>
                  <Field label="Campaign Name">
                    <Input value={camp.name} maxLength={120} onChange={(e) => updateCamp({ name: e.target.value })} />
                  </Field>
                  <Field label="Type">
                    <Select value={camp.type} onChange={(e) => updateCamp({ type: e.target.value as PetCampaignType })}>
                      {CAMPAIGN_TYPES.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Status">
                    <Select value={camp.status} onChange={(e) => updateCamp({ status: e.target.value as PetCampaign['status'] })}>
                      {(['ACTIVE', 'PAUSED', 'DRAFT', 'ARCHIVED'] as const).map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Title EN" hint="Required, plain text">
                    <Input value={camp.titleEn} onChange={(e) => updateCamp({ titleEn: e.target.value })} />
                  </Field>
                  <Field label="Title HI" hint="Required, plain text">
                    <Input className="hindi" value={camp.titleHi} onChange={(e) => updateCamp({ titleHi: e.target.value })} />
                  </Field>
                  <Field label="Body EN">
                    <Textarea rows={2} value={camp.bodyEn} onChange={(e) => updateCamp({ bodyEn: e.target.value })} />
                  </Field>
                  <Field label="Body HI">
                    <Textarea className="hindi" rows={2} value={camp.bodyHi} onChange={(e) => updateCamp({ bodyHi: e.target.value })} />
                  </Field>
                  <Field label="CTA Label EN">
                    <Input value={camp.ctaLabelEn} onChange={(e) => updateCamp({ ctaLabelEn: e.target.value })} />
                  </Field>
                  <Field label="CTA Label HI">
                    <Input className="hindi" value={camp.ctaLabelHi} onChange={(e) => updateCamp({ ctaLabelHi: e.target.value })} />
                  </Field>
                  <Field label="Action ID">
                    <Select value={camp.actionId} onChange={(e) => updateCamp({ actionId: e.target.value as PetCampaign['actionId'] })}>
                      {PET_ACTION_IDS.map((a) => (
                        <option key={a}>{a}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Action Route" hint="Optional path like /wallet/topup">
                    <Input value={camp.actionRoute} onChange={(e) => updateCamp({ actionRoute: e.target.value })} />
                  </Field>
                  <Field label="Eligible Routes (comma separated)" hint="e.g. /home, /store, /wallet or *">
                    <CsvInput values={camp.routes} disabled={lockFields} placeholder="/home, /store" onChange={(routes) => updateCamp({ routes })} />
                  </Field>
                  <Field label="Priority (0..100)">
                    <DraftNumberInput value={camp.priority} integer min={0} max={100} disabled={lockFields} onCommit={(priority) => updateCamp({ priority })} />
                  </Field>
                  <Field label="Min Balance Coins (optional)">
                    <Input
                      type="number"
                      min={0}
                      placeholder="No minimum"
                      value={camp.minBalanceCoins ?? ''}
                      onChange={(e) => {
                        const v = e.target.value.trim();
                        updateCamp({ minBalanceCoins: v === '' ? null : Math.max(0, Math.round(Number(v))) });
                      }}
                    />
                  </Field>
                  <Field label="Max Balance Coins (optional)">
                    <Input
                      type="number"
                      min={0}
                      placeholder="No maximum"
                      value={camp.maxBalanceCoins ?? ''}
                      onChange={(e) => {
                        const v = e.target.value.trim();
                        updateCamp({ maxBalanceCoins: v === '' ? null : Math.max(0, Math.round(Number(v))) });
                      }}
                    />
                  </Field>
                  <Field label="Cooldown Seconds (60–604800)">
                    <DraftNumberInput value={camp.cooldownSeconds} integer min={60} max={604800} disabled={lockFields} onCommit={(cooldownSeconds) => updateCamp({ cooldownSeconds })} />
                  </Field>
                  <Field label="Max Impressions / Day (1–10)">
                    <DraftNumberInput value={camp.maxImpressionsPerDay} integer min={1} max={10} disabled={lockFields} onCommit={(maxImpressionsPerDay) => updateCamp({ maxImpressionsPerDay })} />
                  </Field>
                  <Field label="Max Impressions / Session (1–5)">
                    <DraftNumberInput value={camp.maxImpressionsPerSession} integer min={1} max={5} disabled={lockFields} onCommit={(maxImpressionsPerSession) => updateCamp({ maxImpressionsPerSession })} />
                  </Field>
                  <Field label="Hide After Dismissals (1–10)">
                    <DraftNumberInput value={camp.hideAfterDismissals} integer min={1} max={10} disabled={lockFields} onCommit={(hideAfterDismissals) => updateCamp({ hideAfterDismissals })} />
                  </Field>
                  <Field label="Linked Coin Pack ID">
                    <Input value={camp.linkedPackId} maxLength={80} onChange={(e) => updateCamp({ linkedPackId: e.target.value })} />
                  </Field>
                  <Field label="Linked Test Series Slug">
                    <Input value={camp.linkedSeriesSlug} maxLength={80} onChange={(e) => updateCamp({ linkedSeriesSlug: e.target.value })} />
                  </Field>
                  <Field label="Linked Tournament Slug">
                    <Input value={camp.linkedTournamentSlug} maxLength={80} onChange={(e) => updateCamp({ linkedTournamentSlug: e.target.value })} />
                  </Field>
                  <Field label="Linked Banner / Coupon Code" hint="Optional promo coupon code">
                    <Input value={camp.couponCode} maxLength={40} onChange={(e) => updateCamp({ couponCode: e.target.value })} />
                  </Field>
                  <Field label="Starts At (optional)">
                    <Input
                      type="datetime-local"
                      value={toLocalInput(camp.startsAt)}
                      onChange={(e) => updateCamp({ startsAt: e.target.value ? fromLocalInput(e.target.value) || null : null })}
                    />
                  </Field>
                  <Field label="Ends At (optional)">
                    <Input
                      type="datetime-local"
                      value={toLocalInput(camp.endsAt)}
                      onChange={(e) => updateCamp({ endsAt: e.target.value ? fromLocalInput(e.target.value) || null : null })}
                    />
                  </Field>
                  <Field label="Variant A Weight (0–100)">
                    <DraftNumberInput value={camp.variantAWeight} integer min={0} max={100} disabled={lockFields} onCommit={(variantAWeight) => updateCamp({ variantAWeight })} />
                  </Field>
                  <div className="sm:col-span-2 space-y-2 rounded-xl border border-gray-200 p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Target Audience Segments (empty = all non-opted-out users)</p>
                    <div className="flex flex-wrap gap-2">
                      {PET_AUDIENCE_SEGMENTS.map((seg) => (
                        <label key={seg} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 py-1 text-xs">
                          <input type="checkbox" checked={camp.targetSegments.includes(seg)} onChange={() => toggleCampaignSegment(seg)} />
                          {seg}
                        </label>
                      ))}
                    </div>
                  </div>
                </fieldset>
              )}
            </div>
          )}
        </Card>
      )}

      {tab === 'intelligence' && (
        <div className="space-y-6">
          <DecisionSimulator draft={draft} dirty={dirty} />

          <Card
            title="Application Knowledge Base & Feature Registry"
            actions={
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={lockFields}
                  onClick={() => {
                    const id = uniqueId('know.custom', draft.knowledge);
                    update({
                      knowledge: [
                        ...draft.knowledge,
                        {
                          id,
                          feature: 'custom',
                          routes: ['/home'],
                          anchor: '',
                          titleEn: 'New Feature Guide',
                          titleHi: 'नई सुविधा गाइड',
                          summaryEn: 'Clear explanation of this feature.',
                          summaryHi: 'इस सुविधा का स्पष्ट विवरण।',
                          actionRoute: '',
                          actionLabelEn: '',
                          actionLabelHi: '',
                          requiresFlag: 'none',
                          enabled: true,
                        },
                      ],
                    });
                    setSelectedKnowledge(draft.knowledge.length);
                  }}
                >
                  Add knowledge entry
                </Button>
                {knowledgeItem && draft.knowledge.length > 1 && (
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={lockFields}
                    onClick={() => {
                      update({ knowledge: draft.knowledge.filter((_, i) => i !== safeKnowIdx) });
                      setSelectedKnowledge(Math.max(0, safeKnowIdx - 1));
                    }}
                  >
                    Remove entry
                  </Button>
                )}
              </div>
            }
          >
            <div className="mb-4">
              <Select
                aria-label="Select knowledge entry"
                className="max-w-lg"
                value={safeKnowIdx}
                onChange={(e) => setSelectedKnowledge(Number(e.target.value))}
              >
                {draft.knowledge.map((k, i) => (
                  <option key={k.id} value={i}>
                    {k.id} · {k.titleEn}
                  </option>
                ))}
              </Select>
            </div>
            {knowledgeItem && (
              <fieldset disabled={lockFields} className="grid gap-4 sm:grid-cols-2">
                <Field label="Knowledge ID">
                  <Input value={knowledgeItem.id} maxLength={80} onChange={(e) => updateKnowledge({ id: e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, '') })} />
                </Field>
                <Field label="Feature key">
                  <Input value={knowledgeItem.feature} maxLength={40} onChange={(e) => updateKnowledge({ feature: e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, '') })} />
                </Field>
                <Field label="Routes (comma separated)" hint="At least 1 route starting with /">
                  <CsvInput
                    values={knowledgeItem.routes}
                    disabled={lockFields}
                    placeholder="/home, /store"
                    onChange={(routes) => updateKnowledge({ routes: routes.length ? routes : ['/home'] })}
                  />
                </Field>
                <Field label="Anchor target">
                  <div className="flex min-w-0 gap-2">
                    <Input aria-label="Knowledge anchor" value={knowledgeItem.anchor} onChange={(e) => updateKnowledge({ anchor: e.target.value })} />
                    <Select
                      aria-label="Pick anchor for knowledge entry"
                      className="max-w-[160px]"
                      value=""
                      onChange={(e) => {
                        if (e.target.value) updateKnowledge({ anchor: e.target.value });
                      }}
                    >
                      <option value="">Pick anchor…</option>
                      {COMMON_ANCHORS.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </Select>
                  </div>
                </Field>
                <Field label="Title (EN)">
                  <Input value={knowledgeItem.titleEn} onChange={(e) => updateKnowledge({ titleEn: e.target.value })} />
                </Field>
                <Field label="Title (HI)">
                  <Input className="hindi" value={knowledgeItem.titleHi} onChange={(e) => updateKnowledge({ titleHi: e.target.value })} />
                </Field>
                <Field label="Summary (EN)">
                  <Textarea rows={3} value={knowledgeItem.summaryEn} onChange={(e) => updateKnowledge({ summaryEn: e.target.value })} />
                </Field>
                <Field label="Summary (HI)">
                  <Textarea className="hindi" rows={3} value={knowledgeItem.summaryHi} onChange={(e) => updateKnowledge({ summaryHi: e.target.value })} />
                </Field>
                <Field label="Action route">
                  <Input value={knowledgeItem.actionRoute} onChange={(e) => updateKnowledge({ actionRoute: e.target.value })} />
                </Field>
                <Field label="Requires feature flag">
                  <Select value={knowledgeItem.requiresFlag} onChange={(e) => updateKnowledge({ requiresFlag: e.target.value as PetKnowledgeEntry['requiresFlag'] })}>
                    {PET_FEATURE_FLAGS.map((f) => (
                      <option key={f}>{f}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Action label EN">
                  <Input value={knowledgeItem.actionLabelEn} onChange={(e) => updateKnowledge({ actionLabelEn: e.target.value })} />
                </Field>
                <Field label="Action label HI">
                  <Input className="hindi" value={knowledgeItem.actionLabelHi} onChange={(e) => updateKnowledge({ actionLabelHi: e.target.value })} />
                </Field>
                <div className="sm:col-span-2 rounded-xl bg-gray-50 px-3 py-1">
                  <Toggle checked={knowledgeItem.enabled} disabled={lockFields} onChange={(enabled) => updateKnowledge({ enabled })} label="Knowledge entry enabled" />
                </div>
              </fieldset>
            )}
          </Card>
        </div>
      )}

      {tab === 'tutorials' && (
        <Card
          title="Tutorial Builder"
          actions={
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={lockFields}
                onClick={() => {
                  const id = uniqueId('custom', draft.tutorials);
                  update({
                    tutorials: [
                      ...draft.tutorials,
                      {
                        id,
                        route: '/home',
                        anchor: 'home.overview',
                        en: 'Helpful explanation.',
                        hi: 'उपयोगी जानकारी।',
                        animation: 'Pointing_Left',
                        trigger: 'manual',
                        completion: 'acknowledge',
                        next: '',
                        priority: 1,
                        minXp: 0,
                        audience: 'ALL',
                        enabled: false,
                        version: 1,
                      },
                    ],
                  });
                  setSelectedTutorial(draft.tutorials.length);
                }}
              >
                Add tutorial
              </Button>
              {step && draft.tutorials.length > 1 && (
                <Button
                  size="sm"
                  variant="danger"
                  disabled={lockFields}
                  onClick={() => {
                    const removedId = step.id;
                    update({
                      tutorials: draft.tutorials
                        .filter((_, i) => i !== safeTutIdx)
                        .map((t) => (t.next === removedId ? { ...t, next: '' } : t)),
                    });
                    setSelectedTutorial(Math.max(0, safeTutIdx - 1));
                  }}
                >
                  Remove step
                </Button>
              )}
            </div>
          }
        >
          <div className="mb-4">
            <Select aria-label="Select tutorial step" className="max-w-lg" value={safeTutIdx} onChange={(e) => setSelectedTutorial(Number(e.target.value))}>
              {draft.tutorials.map((t, i) => (
                <option key={t.id} value={i}>
                  {t.id} · {t.route} ({t.trigger}/{t.completion})
                </option>
              ))}
            </Select>
          </div>
          {step && (
            <fieldset disabled={lockFields} className="grid gap-4 sm:grid-cols-2">
              <Field label="Step ID">
                <Input value={step.id} maxLength={80} onChange={(e) => updateStep({ id: e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, '') })} />
              </Field>
              <Field label="Route">
                <Input value={step.route} onChange={(e) => updateStep({ route: e.target.value })} />
              </Field>
              <Field label="Anchor target">
                <div className="flex min-w-0 gap-2">
                  <Input aria-label="Tutorial anchor" value={step.anchor} onChange={(e) => updateStep({ anchor: e.target.value })} />
                  <Select
                    aria-label="Pick anchor for tutorial step"
                    className="max-w-[160px]"
                    value=""
                    onChange={(e) => {
                      if (e.target.value) updateStep({ anchor: e.target.value });
                    }}
                  >
                    <option value="">Pick anchor…</option>
                    {COMMON_ANCHORS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </Select>
                </div>
              </Field>
              <Field label="Next step ID">
                <Select value={step.next} onChange={(e) => updateStep({ next: e.target.value })}>
                  <option value="">(none — end of flow)</option>
                  {draft.tutorials
                    .filter((t) => t.id !== step.id)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.id} ({t.route})
                      </option>
                    ))}
                </Select>
              </Field>
              <Field label="Copy EN">
                <Textarea rows={3} value={step.en} onChange={(e) => updateStep({ en: e.target.value })} />
              </Field>
              <Field label="Copy HI">
                <Textarea className="hindi" rows={3} value={step.hi} onChange={(e) => updateStep({ hi: e.target.value })} />
              </Field>
              {(['animation', 'trigger', 'completion', 'audience'] as const).map((key) => (
                <Field key={key} label={key}>
                  <Select value={step[key]} onChange={(e) => updateStep({ [key]: e.target.value })}>
                    {(key === 'animation' ? PET_ANIMATIONS : key === 'trigger' ? ['visit', 'manual'] : key === 'completion' ? ['acknowledge', 'interact'] : ['ALL', 'SCHOOL', 'EXAM']).map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </Select>
                </Field>
              ))}
              <Field label="Priority (0–10)">
                <DraftNumberInput value={step.priority} integer min={0} max={10} disabled={lockFields} onCommit={(priority) => updateStep({ priority })} />
              </Field>
              <Field label="Minimum XP">
                <DraftNumberInput value={step.minXp} integer min={0} disabled={lockFields} onCommit={(minXp) => updateStep({ minXp })} />
              </Field>
              <Field label="Version (bump to re-show updated step)">
                <DraftNumberInput value={step.version ?? 1} integer min={1} disabled={lockFields} onCommit={(version) => updateStep({ version: Math.max(1, version) })} />
              </Field>
              <Field label="Expires at (optional)">
                <Input
                  type="datetime-local"
                  value={toLocalInput(step.expiresAt)}
                  onChange={(e) => updateStep({ expiresAt: e.target.value ? fromLocalInput(e.target.value) || undefined : undefined })}
                />
              </Field>
              <div className="sm:col-span-2 rounded-xl bg-gray-50 px-3 py-1">
                <Toggle checked={step.enabled} disabled={lockFields} onChange={(enabled) => updateStep({ enabled })} label="Tutorial step enabled" />
              </div>
            </fieldset>
          )}
        </Card>
      )}

      {tab === 'localization' && (
        <div className="space-y-6">
          <div
            role="status"
            className={`rounded-2xl border p-4 text-sm ${
              localizationIssues.length ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-emerald-300 bg-emerald-50 text-emerald-900'
            }`}
          >
            <h2 className="font-bold">Bilingual Quality & Compliance Validator</h2>
            {localizationIssues.length === 0 ? (
              <p className="mt-1">All templates have Hindi parity, matching variables, plain text safety, and zero unverified claims.</p>
            ) : (
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {localizationIssues.map((issue, idx) => (
                  <li key={`${idx}-${issue}`}>{issue}</li>
                ))}
              </ul>
            )}
          </div>

          <Card title="Bilingual Dialogue Templates (EN / HI)">
            <fieldset disabled={lockFields} className="grid gap-4 sm:grid-cols-2">
              {(Object.keys(draft.customStrings) as (keyof PetConfig['customStrings'])[]).map((k) => (
                <Field key={k} label={k}>
                  <Input
                    className={k.endsWith('Hi') ? 'hindi' : ''}
                    value={draft.customStrings[k]}
                    onChange={(e) => update({ customStrings: { ...draft.customStrings, [k]: e.target.value } })}
                  />
                </Field>
              ))}
            </fieldset>
          </Card>

          <Card title="Micro-event Triggers, Copy & Cooldowns">
            <div className="space-y-3">
              {draft.eventRules.map((rule) => (
                <div key={rule.id} className="grid gap-3 rounded-xl border border-gray-200 p-4 sm:grid-cols-6">
                  <div className="flex items-center justify-between gap-2 sm:col-span-2">
                    <Toggle checked={rule.enabled} disabled={lockFields} onChange={(enabled) => updateRule(rule.id, { enabled })} label={rule.id} />
                  </div>
                  <Field label="Priority (0–50)">
                    <DraftNumberInput value={rule.priority} integer min={0} max={50} disabled={lockFields} onCommit={(priority) => updateRule(rule.id, { priority })} />
                  </Field>
                  <Field label="Cooldown (s)">
                    <DraftNumberInput value={rule.cooldownSeconds} integer min={5} max={86400} disabled={lockFields} onCommit={(cooldownSeconds) => updateRule(rule.id, { cooldownSeconds })} />
                  </Field>
                  <Field label="Animation" className="sm:col-span-2">
                    <Select disabled={lockFields} value={rule.animation} onChange={(e) => updateRule(rule.id, { animation: e.target.value as PetEventRule['animation'] })}>
                      {PET_ANIMATIONS.map((a) => (
                        <option key={a}>{a}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Optional Copy EN" className="sm:col-span-3">
                    <Input disabled={lockFields} value={rule.en} onChange={(e) => updateRule(rule.id, { en: e.target.value })} />
                  </Field>
                  <Field label="Optional Copy HI" className="sm:col-span-3">
                    <Input className="hindi" disabled={lockFields} value={rule.hi} onChange={(e) => updateRule(rule.id, { hi: e.target.value })} />
                  </Field>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {tab === 'analytics' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-gray-500">
              Window: {analytics.data?.attributionWindowHours ?? 72}h conversion attribution · Config: Published {analytics.data?.configStatus?.publishedEnabled ? 'On' : 'Off'} / Promos {analytics.data?.configStatus?.publishedPromotionsEnabled ? 'On' : 'Off'}
            </p>
            <Button size="sm" variant="secondary" disabled={analytics.isFetching} onClick={() => void analytics.refetch()}>
              {analytics.isFetching ? 'Refreshing…' : 'Refresh analytics'}
            </Button>
          </div>
          {analytics.isError && <ErrorBox error={analytics.error} />}

          <Card title="Experiment Revenue, Costs & Net Contribution Margin (72h Attribution)">
            <Table head={['Experiment', 'Exposed', 'Clicks', 'Dismissals', 'Orders', 'Gross Revenue', 'Refunds + Fees', 'Net Margin']}>
              {(analytics.data?.experiments ?? []).map((e) => (
                <tr key={e.experiment}>
                  <td className="px-4 py-3 font-mono text-xs">{e.experiment}</td>
                  <td className="px-4 py-3">{e.usersExposed}</td>
                  <td className="px-4 py-3">{e.clicks}</td>
                  <td className="px-4 py-3">{e.dismissals}</td>
                  <td className="px-4 py-3">{e.paidOrdersCount}</td>
                  <td className="px-4 py-3">{formatRupees(e.grossRevenuePaise)}</td>
                  <td className="px-4 py-3">{formatRupees(e.refundedPaise + e.gatewayFeesPaise)}</td>
                  <td className="px-4 py-3 font-bold text-emerald-700">{formatRupees(e.netContributionPaise)}</td>
                </tr>
              ))}
            </Table>
          </Card>

          <Card title="Per-Campaign ROI & CTR">
            <Table head={['Campaign ID', 'Impressions', 'Clicks', 'CTR %', 'Dismissals', 'Orders', 'Net Margin']}>
              {(analytics.data?.campaigns ?? []).map((c) => (
                <tr key={c.campaignId}>
                  <td className="px-4 py-3 font-mono text-xs">{c.campaignId}</td>
                  <td className="px-4 py-3">{c.impressions}</td>
                  <td className="px-4 py-3">{c.clicks}</td>
                  <td className="px-4 py-3">{c.ctrPct}%</td>
                  <td className="px-4 py-3">{c.dismissals}</td>
                  <td className="px-4 py-3">{c.paidOrdersCount}</td>
                  <td className="px-4 py-3 font-bold">{formatRupees(c.netContributionPaise)}</td>
                </tr>
              ))}
            </Table>
          </Card>

          <div className="grid gap-6 xl:grid-cols-[1.35fr_1fr]">
            <Card title="7-Day Companion Funnel Trend">
              <Table head={['Date', 'Events', 'Prompts', 'Clicks', 'Dismiss', 'Shortfall']}>
                {(analytics.data?.dailyTrend ?? []).map((d) => (
                  <tr key={d.date}>
                    <td className="whitespace-nowrap px-2.5 py-2 font-mono text-xs">{d.date}</td>
                    <td className="px-2.5 py-2">{d.events}</td>
                    <td className="px-2.5 py-2">{d.interactions}</td>
                    <td className="px-2.5 py-2">{d.clicks}</td>
                    <td className="px-2.5 py-2">{d.dismissals}</td>
                    <td className="px-2.5 py-2">{d.shortfalls}</td>
                  </tr>
                ))}
              </Table>
            </Card>
            <Card title="Silence & Suppression Breakdown (30d)">
              <Table head={['Silence Reason', 'Count']}>
                {(analytics.data?.silenceReasons ?? []).map((s) => (
                  <tr key={s.reason}>
                    <td className="px-3 py-2 font-mono text-xs">{s.reason}</td>
                    <td className="px-3 py-2 font-semibold">{s.count}</td>
                  </tr>
                ))}
              </Table>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Last 30 Days Telemetry Events">
              <Table head={['Event', 'Experiment', 'Count']}>
                {(analytics.data?.events ?? []).map((e) => (
                  <tr key={`${e.event}-${e.experiment}`}>
                    <td className="px-4 py-2 font-mono text-xs">{e.event}</td>
                    <td className="px-4 py-2">{e.experiment}</td>
                    <td className="px-4 py-2">{e._count._all}</td>
                  </tr>
                ))}
              </Table>
            </Card>
            <Card title="Tutorial Step Completion">
              <Table head={['Tutorial', 'Status', 'Count']}>
                {(analytics.data?.tutorials ?? []).map((t) => (
                  <tr key={`${t.tutorialId}-${t.status}`}>
                    <td className="px-4 py-2 font-mono text-xs">{t.tutorialId}</td>
                    <td className="px-4 py-2">{t.status}</td>
                    <td className="px-4 py-2">{t._count._all}</td>
                  </tr>
                ))}
              </Table>
            </Card>
          </div>

          <Card title="Recent Pet Decision & Telemetry Event Stream (Latest 40)">
            <Table head={['When', 'Event', 'Route', 'Tutorial / Meta']}>
              {(analytics.data?.recentEvents ?? []).map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-2 whitespace-nowrap text-xs text-gray-500">{fmtDate(r.createdAt)}</td>
                  <td className="px-4 py-2 font-mono text-xs">{r.event}</td>
                  <td className="px-4 py-2 font-mono text-xs">{r.route}</td>
                  <td className="px-4 py-2 text-xs text-gray-600">
                    {r.tutorialId ? `${r.tutorialId} · ` : ''}
                    {r.meta ? JSON.stringify(r.meta) : '—'}
                  </td>
                </tr>
              ))}
            </Table>
          </Card>
        </div>
      )}

      {tab === 'admin' && (
        <div className="space-y-6">
          <Card title="Global Kill Switch & Rollback Controls">
            <p className="-mt-2 mb-4 text-sm text-gray-500">
              Restoring a previous published version leaves the workspace draft untouched so you can safely revert production behavior immediately.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button variant="danger" disabled={lockFields} onClick={() => update({ promotionsEnabled: false })}>
                Disable Promotions in Draft
              </Button>
              <Button
                variant="secondary"
                disabled={lockFields}
                onClick={() => {
                  if (published?.value) {
                    setDraft(deepMergePetConfig(published.value));
                    setNotice('Loaded currently published settings into the Draft editor (not saved yet).');
                  }
                }}
              >
                Load Published into Draft
              </Button>
              <Button
                variant="secondary"
                disabled={lockFields}
                onClick={() => {
                  if (window.confirm('Reset local Pet Studio draft to factory safe defaults?')) {
                    setDraft(deepMergePetConfig(null));
                    setSelectedCampaign(0);
                    setSelectedKnowledge(0);
                    setSelectedTutorial(0);
                  }
                }}
              >
                Reset Draft to Safe Defaults
              </Button>
            </div>
          </Card>

          <Card title="Published Configuration History">
            <div className="flex flex-wrap gap-2">
              {history.data?.map((v) => (
                <Button key={v.version} size="sm" variant="secondary" disabled={!writable || busy || !loaded} onClick={() => void restore(v.version)}>
                  Restore v{v.version}
                </Button>
              ))}
              {!history.data?.length && <p className="text-sm text-gray-500">No published versions recorded yet.</p>}
            </div>
          </Card>

          <Card
            title="Admin Client Diagnostics & Telemetry Buffer"
            actions={
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(formatDiagnosticsBundle({ page: 'PetStudio' })).catch(() => undefined);
                  setNotice('Copied redacted Admin diagnostic JSON bundle to clipboard.');
                }}
              >
                Copy Debug Bundle
              </Button>
            }
          >
            <p className="-mt-2 mb-4 text-sm text-gray-500">
              Recent requests: {diagSummary.apiCalls} · Errors/conflicts: {diagSummary.errorCount} · p50 {diagSummary.p50Ms}ms / p95 {diagSummary.p95Ms}ms
            </p>
            <Table head={['When', 'Kind', 'Method / Route', 'Status', 'Message']}>
              {diagEntries.slice(-20).reverse().map((d) => (
                <tr key={d.id}>
                  <td className="px-4 py-2 whitespace-nowrap text-xs text-gray-500">{fmtDate(d.ts)}</td>
                  <td className="px-4 py-2">
                    <Badge tone={d.kind === 'api' ? 'green' : d.kind === 'config_conflict' ? 'amber' : 'red'}>{d.kind}</Badge>
                  </td>
                  <td className="px-4 py-2 font-mono text-xs">{d.path ?? d.action ?? d.route}</td>
                  <td className="px-4 py-2 font-mono text-xs">{d.status ?? '—'} {d.durationMs ? `(${d.durationMs}ms)` : ''}</td>
                  <td className="px-4 py-2 text-xs">{d.message}</td>
                </tr>
              ))}
            </Table>
          </Card>
        </div>
      )}
    </div>
  );
}
