import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CONFIG_REGISTRY,
  formatRupees,
  type CompeteBiAnalyticsDto,
  type ConfigValue,
  type LegalPolicyVersionDto,
  type SponsorDto,
} from '@testwise/shared';
import {
  AlertTriangle,
  BarChart2,
  CheckCircle2,
  Coins,
  Crown,
  Flame,
  Gavel,
  History,
  Layers,
  Pencil,
  Play,
  RotateCcw,
  Save,
  ShieldAlert,
  Sparkles,
  Trophy,
  UploadCloud,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { DuelSettingsCompeteCard } from '../components/DuelSettingsCompeteCard';
import { MetricGrid, MetricWidget } from '../components/MetricWidget';
import { useProgressionConfig } from '../components/ProgressionBadges';
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorBox,
  Field,
  fmtDate,
  fromLocalInput,
  Input,
  Modal,
  PageHeader,
  Select,
  TabBar,
  Table,
  Textarea,
  Toggle,
  toLocalInput,
} from '../components/ui';
import { api, can } from '../lib/api';
import { useTaxonomyTree } from '../lib/hooks';

interface AdminConfigRow {
  key: string;
  label: string;
  description: string;
  version: number;
  updatedAt: string | null;
  value: Record<string, unknown>;
}

interface CompeteOverviewPayload {
  configs: AdminConfigRow[];
  draft: { targetKey?: string | null; payload?: Record<string, unknown> | null; note?: string | null; updatedBy?: string | null; updatedAt?: string | null } | null;
  bi: CompeteBiAnalyticsDto;
  legalPolicies: LegalPolicyVersionDto[];
  dailyChallenges: Array<{
    id: string;
    dateKey: string;
    titleEn: string;
    titleHi: string | null;
    metric: string;
    minAccuracy?: number | null;
    targetCount: number;
    xpReward: number;
    active: boolean;
    subject?: { nameEn: string } | null;
  }>;
  seasons: Array<{
    id: string;
    slug: string;
    nameEn: string;
    nameHi: string | null;
    startsAt: string;
    endsAt: string;
    active: boolean;
    finalizedAt?: string | null;
    rewardsConfig: Record<string, unknown>;
  }>;
  sponsors: SponsorDto[];
  cosmetics: Array<{
    id: string;
    slug: string;
    category: string;
    titleEn: string;
    titleHi: string | null;
    previewColor: string | null;
    coinPrice: number;
    isSeasonPass: boolean;
    active: boolean;
  }>;
  weeklyCrowns: Array<{
    id: string;
    weekKey: string;
    subjectId: string;
    userId: string;
    matchesCount: number;
    winsCount: number;
    accuracy: number;
    rating: number;
    titleEn: string;
    awardedAt: string;
    subject: { nameEn: string };
    user: { displayName: string };
  }>;
}

interface ReconciliationPayload {
  activeEscrowRooms: Array<{
    id: string;
    seq: number;
    status: string;
    entryCoins: number;
    prizeCoins: number;
    playerAId: string | null;
    playerBId: string | null;
    botPersonaId: string | null;
    duelId?: string | null;
    teamSize?: number;
    offer: { id: string; titleEn: string };
  }>;
  stuckPaidDuels: Array<{
    id: string;
    mode: string;
    status: string;
    startedAt: string | null;
    playerAId?: string | null;
    playerBId?: string | null;
    teamSize?: number;
    createdAt?: string;
  }>;
  ledgerBalances: Array<{ account: string; debitPaise: number; creditPaise: number; netCreditPaise: number }>;
}

type HubCfg = ConfigValue<'compete.hub'>;
type FormatsCfg = ConfigValue<'compete.formats'>;
type EligibilityCfg = ConfigValue<'compete.eligibility'>;
type TwiCfg = ConfigValue<'compete.twi'>;
type RewardsCfg = ConfigValue<'rewards.compete'>;
type DuelSettingsCfg = ConfigValue<'duels.settings'>;
type LeaderboardCategory = FormatsCfg['leaderboard']['categoriesEnabled'][number];

const IST_WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

const LEADERBOARD_CATEGORIES: ReadonlyArray<{ id: LeaderboardCategory; label: string }> = [
  { id: 'overall', label: 'Overall' },
  { id: 'exam', label: 'Exam' },
  { id: 'subject', label: 'Subject' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'seasonal', label: 'Seasonal' },
  { id: 'friends', label: 'Friends' },
  { id: 'institution', label: 'Institution' },
];

const DEFAULT_LEADERBOARD_CFG: FormatsCfg['leaderboard'] = CONFIG_REGISTRY['compete.formats'].default.leaderboard;
const DEFAULT_SEASON_REWARDS_JSON = JSON.stringify({ passPriceCoins: 299, certificateEnabled: true }, null, 2);

const MODE_LABELS: Record<'quiz_battle' | 'stake_duel' | 'test_wars' | 'leaderboard', string> = {
  quiz_battle: 'Quiz Battle (Free 1v1)',
  stake_duel: 'Stake Duel (Coins)',
  test_wars: 'Test Wars (Tournaments)',
  leaderboard: 'Leaderboard',
};

export function CompeteAdminPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<'overview' | 'modes' | 'legal' | 'retention' | 'commercial' | 'reconciliation'>('overview');
  const [days, setDays] = useState('30');
  const { data: tree } = useTaxonomyTree(can('content.read'));

  const overviewQ = useQuery({
    queryKey: ['compete-admin-overview', days],
    queryFn: () => api<CompeteOverviewPayload>(`/v1/admin/compete/overview?days=${days}`),
  });

  const reconQ = useQuery({
    queryKey: ['compete-admin-reconciliation'],
    queryFn: () => api<ReconciliationPayload>('/v1/admin/compete/reconciliation'),
    enabled: tab === 'reconciliation' && can('finance.read'),
  });

  const cancelEscrowRoom = useMutation({
    mutationFn: (roomId: string) => api(`/v1/admin/paid-duels/rooms/${roomId}/cancel`, { method: 'POST' }),
    onSuccess: () => {
      setNotice('Cancelled room and refunded held escrow entries.');
      void qc.invalidateQueries({ queryKey: ['compete-admin-reconciliation'] });
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
      void qc.invalidateQueries({ queryKey: ['duel-stats'] });
    },
  });

  const overview = overviewQ.data;
  const bi = overview?.bi;
  const findCfg = <T,>(k: string): { row: AdminConfigRow | undefined; val: T | null } => {
    const row = overview?.configs.find((c) => c.key === k);
    return { row, val: (row?.value as T | undefined) ?? null };
  };

  const { row: hubRow, val: hubVal } = findCfg<HubCfg>('compete.hub');
  const { row: fmtRow, val: fmtVal } = findCfg<FormatsCfg>('compete.formats');
  const { row: eligRow, val: eligVal } = findCfg<EligibilityCfg>('compete.eligibility');
  const { row: twiRow, val: twiVal } = findCfg<TwiCfg>('compete.twi');
  const { row: rewRow, val: rewVal } = findCfg<RewardsCfg>('rewards.compete');
  const { row: duelRow, val: duelVal } = findCfg<DuelSettingsCfg>('duels.settings');
  const { tierOpts } = useProgressionConfig();

  const [hubForm, setHubForm] = useState<HubCfg | null>(null);
  const [fmtForm, setFmtForm] = useState<FormatsCfg | null>(null);
  const [eligForm, setEligForm] = useState<EligibilityCfg | null>(null);
  const [twiForm, setTwiForm] = useState<TwiCfg | null>(null);
  const [rewForm, setRewForm] = useState<RewardsCfg | null>(null);
  const [duelForm, setDuelForm] = useState<DuelSettingsCfg | null>(null);
  const [historyKey, setHistoryKey] = useState<string>('compete.hub');
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (hubVal && !hubForm) setHubForm(structuredClone(hubVal));
    if (fmtVal && !fmtForm) {
      const cloned = structuredClone(fmtVal);
      cloned.leaderboard = cloned.leaderboard ?? structuredClone(DEFAULT_LEADERBOARD_CFG);
      setFmtForm(cloned);
    }
    if (eligVal && !eligForm) setEligForm(structuredClone(eligVal));
    if (twiVal && !twiForm) setTwiForm(structuredClone(twiVal));
    if (rewVal && !rewForm) setRewForm(structuredClone(rewVal));
    if (duelVal && !duelForm) setDuelForm(structuredClone(duelVal));
  }, [hubVal, fmtVal, eligVal, twiVal, rewVal, duelVal, hubForm, fmtForm, eligForm, twiForm, rewForm, duelForm]);

  const historyQ = useQuery({
    queryKey: ['compete-config-history', historyKey],
    queryFn: () =>
      api<Array<{ id: string; version: number; actorId: string | null; restoredFromVersion: number | null; createdAt: string }>>(
        `/v1/admin/compete/config/${historyKey}/history`,
      ),
    enabled: (tab === 'modes' || tab === 'legal') && can('config.read'),
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['compete-admin-overview'] });
    void qc.invalidateQueries({ queryKey: ['compete-config-history'] });
    void qc.invalidateQueries({ queryKey: ['config'] });
  };

  const draftMutation = useMutation({
    mutationFn: ({ targetKey, payload, note }: { targetKey: string; payload: unknown; note?: string }) =>
      api('/v1/admin/compete/config/draft', { method: 'POST', json: { targetKey, payload, note } }),
    onSuccess: (_d, vars) => {
      setNotice(`Draft saved & validated for ${vars.targetKey}. Ready to preview & publish.`);
      invalidate();
    },
  });

  const publishMutation = useMutation({
    mutationFn: ({ targetKey, payload, expectedVersion }: { targetKey: string; payload: unknown; expectedVersion?: number }) =>
      api('/v1/admin/compete/config/publish', { method: 'POST', json: { targetKey, payload, expectedVersion } }),
    onSuccess: (_d, vars) => {
      setNotice(`Published ${vars.targetKey} across all API & socket instances.`);
      if (vars.targetKey === 'compete.hub') setHubForm(null);
      if (vars.targetKey === 'compete.formats') setFmtForm(null);
      if (vars.targetKey === 'compete.eligibility') setEligForm(null);
      if (vars.targetKey === 'compete.twi') setTwiForm(null);
      if (vars.targetKey === 'rewards.compete') setRewForm(null);
      if (vars.targetKey === 'duels.settings') setDuelForm(null);
      invalidate();
    },
  });

  const rollbackMutation = useMutation({
    mutationFn: ({ key, version, expectedVersion }: { key: string; version: number; expectedVersion: number }) =>
      api(`/v1/admin/compete/config/${key}/rollback`, { method: 'POST', json: { version, expectedVersion } }),
    onSuccess: (_d, vars) => {
      setNotice(`Rolled back ${vars.key} to version ${vars.version}.`);
      setHubForm(null);
      setFmtForm(null);
      setEligForm(null);
      setTwiForm(null);
      setRewForm(null);
      setDuelForm(null);
      invalidate();
    },
  });

  // Jurisdiction simulator state
  const [simJur, setSimJur] = useState('IN');
  const [simMinor, setSimMinor] = useState(false);
  const simQ = useQuery({
    queryKey: ['compete-legal-sim', simJur, simMinor],
    queryFn: () =>
      api<{ quizBattleAllowed: boolean; quizBattleReasonEn: string | null; stakeDuelAllowed: boolean; stakeDuelReasonEn: string | null }>(
        `/v1/admin/compete/legal/preview?jurisdiction=${encodeURIComponent(simJur)}&minor=${simMinor}`,
      ),
    enabled: tab === 'legal' && can('legal.read'),
  });

  // Legal policy creation state
  const [legalForm, setLegalForm] = useState({
    jurisdiction: 'IN-KA',
    policyKey: 'STAKE_DUEL',
    titleEn: '',
    summaryEn: '',
    documentUrl: '',
    stakeDuelAllowed: true,
    quizBattleAllowed: true,
    minAgeStakeDuel: '18',
    minorsAllowedStake: false,
    blockedReasonEn: '',
  });
  const [emergencyReasonById, setEmergencyReasonById] = useState<Record<string, string>>({});

  const createLegal = useMutation({
    mutationFn: () =>
      api('/v1/admin/compete/legal', {
        method: 'POST',
        json: {
          jurisdiction: legalForm.jurisdiction.toUpperCase().trim(),
          policyKey: legalForm.policyKey.toUpperCase().trim(),
          titleEn: legalForm.titleEn.trim(),
          summaryEn: legalForm.summaryEn.trim(),
          documentUrl: legalForm.documentUrl.trim() || null,
          rules: {
            stakeDuelAllowed: legalForm.stakeDuelAllowed,
            quizBattleAllowed: legalForm.quizBattleAllowed,
            minAgeStakeDuel: Number(legalForm.minAgeStakeDuel) || 18,
            minorsAllowedStake: legalForm.minorsAllowedStake,
            ...(legalForm.blockedReasonEn.trim() ? { blockedReasonEn: legalForm.blockedReasonEn.trim() } : {}),
          },
        },
      }),
    onSuccess: () => {
      setNotice('New legal policy draft created.');
      setLegalForm((f) => ({ ...f, titleEn: '', summaryEn: '', documentUrl: '', blockedReasonEn: '' }));
      invalidate();
    },
  });

  const submitLegal = useMutation({
    mutationFn: (id: string) => api(`/v1/admin/compete/legal/${id}/submit`, { method: 'POST' }),
    onSuccess: invalidate,
  });

  const approveLegal = useMutation({
    mutationFn: (id: string) => api(`/v1/admin/compete/legal/${id}/approve`, { method: 'POST' }),
    onSuccess: invalidate,
  });

  const emergencyLegal = useMutation({
    mutationFn: ({ id, disabled, reason }: { id: string; disabled: boolean; reason?: string }) =>
      api(`/v1/admin/compete/legal/${id}/emergency`, { method: 'POST', json: { disabled, reason } }),
    onSuccess: invalidate,
  });

  // Retention forms
  const [dcForm, setDcForm] = useState({
    dateKey: new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10),
    titleEn: 'Daily Mixed Battle',
    titleHi: 'दैनिक मिक्स्ड बैटल',
    descriptionEn: 'Complete 1 ranked Quiz Battle today to keep your competitive edge sharp.',
    examId: '',
    subjectId: '',
    targetCount: '1',
    metric: 'COMPLETE_BATTLES' as 'COMPLETE_BATTLES' | 'WIN_BATTLES' | 'CORRECT_ANSWERS',
    minAccuracy: '',
    xpReward: '30',
    badgeLabelEn: 'Daily Contender',
  });
  const parsedDcMinAccuracy = (() => {
    const raw = dcForm.minAccuracy.trim();
    if (!raw) return { ok: true as const, value: null as number | null };
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      return { ok: false as const, error: 'Minimum accuracy must be an integer between 0 and 100.' };
    }
    return { ok: true as const, value: Math.round(n) };
  })();
  const saveDc = useMutation({
    mutationFn: () => {
      if (!parsedDcMinAccuracy.ok) throw new Error(parsedDcMinAccuracy.error);
      return api('/v1/admin/compete/daily-challenges', {
        method: 'POST',
        json: {
          dateKey: dcForm.dateKey,
          titleEn: dcForm.titleEn.trim(),
          titleHi: dcForm.titleHi.trim() || null,
          descriptionEn: dcForm.descriptionEn.trim() || null,
          examId: dcForm.examId || null,
          subjectId: dcForm.subjectId || null,
          targetCount: Number(dcForm.targetCount) || 1,
          metric: dcForm.metric,
          minAccuracy: parsedDcMinAccuracy.value,
          xpReward: Number(dcForm.xpReward) || 30,
          badgeLabelEn: dcForm.badgeLabelEn.trim() || null,
          active: true,
        },
      });
    },
    onSuccess: () => {
      setNotice('Daily challenge saved.');
      invalidate();
    },
  });

  const makeInitialSeasonForm = () => ({
    slug: `season-${new Date().toISOString().slice(0, 7)}`,
    nameEn: 'Winter Championship Season',
    nameHi: '',
    startsAt: toLocalInput(new Date().toISOString()),
    endsAt: toLocalInput(new Date(Date.now() + 30 * 86_400_000).toISOString()),
    active: true,
    rewardsConfigJson: DEFAULT_SEASON_REWARDS_JSON,
  });
  const [editingSeasonId, setEditingSeasonId] = useState<string | null>(null);
  const [seasonForm, setSeasonForm] = useState(makeInitialSeasonForm);
  const [finalizeTarget, setFinalizeTarget] = useState<CompeteOverviewPayload['seasons'][number] | null>(null);

  const parsedSeasonRewards = (() => {
    try {
      const parsed: unknown = JSON.parse(seasonForm.rewardsConfigJson.trim() || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false as const, error: 'rewardsConfig must be a JSON object (e.g. {"passPriceCoins": 299}).' };
      }
      return { ok: true as const, value: parsed as Record<string, unknown> };
    } catch {
      return { ok: false as const, error: 'Invalid JSON syntax in rewardsConfig.' };
    }
  })();

  const startEditSeason = (season: CompeteOverviewPayload['seasons'][number]) => {
    setEditingSeasonId(season.id);
    setSeasonForm({
      slug: season.slug,
      nameEn: season.nameEn,
      nameHi: season.nameHi ?? '',
      startsAt: toLocalInput(season.startsAt),
      endsAt: toLocalInput(season.endsAt),
      active: season.active,
      rewardsConfigJson: JSON.stringify(season.rewardsConfig ?? {}, null, 2),
    });
  };

  const resetSeasonForm = () => {
    setEditingSeasonId(null);
    setSeasonForm(makeInitialSeasonForm());
  };

  const saveSeason = useMutation({
    mutationFn: () => {
      if (!parsedSeasonRewards.ok) throw new Error(parsedSeasonRewards.error);
      const startsIso = fromLocalInput(seasonForm.startsAt);
      const endsIso = fromLocalInput(seasonForm.endsAt);
      if (!startsIso || !endsIso) throw new Error('Start and end timestamps are required.');
      const payload = {
        slug: seasonForm.slug.trim(),
        nameEn: seasonForm.nameEn.trim(),
        nameHi: seasonForm.nameHi.trim() || null,
        startsAt: startsIso,
        endsAt: endsIso,
        active: seasonForm.active,
        rewardsConfig: parsedSeasonRewards.value,
      };
      return editingSeasonId
        ? api(`/v1/admin/compete/seasons/${editingSeasonId}`, { method: 'PUT', json: payload })
        : api('/v1/admin/compete/seasons', { method: 'POST', json: payload });
    },
    onSuccess: () => {
      setNotice(editingSeasonId ? 'Competitive season updated.' : 'Competitive season created.');
      resetSeasonForm();
      invalidate();
    },
  });

  const finalizeSeason = useMutation({
    mutationFn: (seasonId: string) =>
      api<{ rankedCount?: number; finalizedCount?: number; seasonId?: string }>(
        `/v1/admin/compete/seasons/${seasonId}/finalize`,
        { method: 'POST', json: {} },
      ),
    onSuccess: (res, seasonId) => {
      const count = res?.rankedCount ?? res?.finalizedCount;
      setNotice(
        typeof count === 'number'
          ? `Finalized season (${seasonId}) and ranked ${count} standings.`
          : `Finalized & ranked season (${seasonId}).`,
      );
      setFinalizeTarget(null);
      invalidate();
    },
  });

  const computeCrowns = useMutation({
    mutationFn: () => api<{ weekKey: string; awardedCount: number }>('/v1/admin/compete/crowns/compute', { method: 'POST', json: {} }),
    onSuccess: (d) => {
      setNotice(`Awarded ${d.awardedCount} Weekly Topic Crowns for ${d.weekKey}.`);
      invalidate();
    },
  });

  // Commercial: Sponsors & Cosmetics
  const [sponsorForm, setSponsorForm] = useState({ slug: '', name: '', websiteUrl: '', budgetRupees: '50000' });
  const saveSponsor = useMutation({
    mutationFn: () =>
      api('/v1/admin/compete/sponsors', {
        method: 'POST',
        json: {
          slug: sponsorForm.slug.trim().toLowerCase(),
          name: sponsorForm.name.trim(),
          websiteUrl: sponsorForm.websiteUrl.trim() || null,
          budgetPaise: Math.round((Number(sponsorForm.budgetRupees) || 0) * 100),
          active: true,
        },
      }),
    onSuccess: () => {
      setNotice('Sponsor saved.');
      setSponsorForm({ slug: '', name: '', websiteUrl: '', budgetRupees: '50000' });
      invalidate();
    },
  });

  const [cosForm, setCosForm] = useState({
    slug: '',
    category: 'FRAME' as 'FRAME' | 'AVATAR_THEME' | 'ENTRANCE' | 'TITLE' | 'TWI_COSTUME',
    titleEn: '',
    titleHi: '',
    previewColor: '#F59E0B',
    coinPrice: '150',
    isSeasonPass: false,
  });
  const saveCosmetic = useMutation({
    mutationFn: () =>
      api('/v1/admin/compete/cosmetics', {
        method: 'POST',
        json: {
          slug: cosForm.slug.trim().toLowerCase(),
          category: cosForm.category,
          titleEn: cosForm.titleEn.trim(),
          titleHi: cosForm.titleHi.trim() || null,
          previewColor: cosForm.previewColor,
          coinPrice: Math.max(0, Number(cosForm.coinPrice) || 0),
          isSeasonPass: cosForm.isSeasonPass,
          active: true,
        },
      }),
    onSuccess: () => {
      setNotice('Cosmetic catalog item saved.');
      setCosForm((c) => ({ ...c, slug: '', titleEn: '', titleHi: '' }));
      invalidate();
    },
  });

  const tabs = [
    { id: 'overview', label: 'Overview & Ledger BI', icon: BarChart2 },
    { id: 'modes', label: 'Modes, Formats & Twi', icon: Layers },
    { id: 'legal', label: 'Jurisdiction & Legal', icon: Gavel },
    { id: 'retention', label: 'Daily, Seasons & Crowns', icon: Crown },
    { id: 'commercial', label: 'Sponsors & Cosmetics', icon: Sparkles },
    { id: 'reconciliation', label: 'Escrow Reconciliation', icon: Coins },
  ];

  const anyErr =
    overviewQ.error ??
    draftMutation.error ??
    publishMutation.error ??
    rollbackMutation.error ??
    createLegal.error ??
    submitLegal.error ??
    approveLegal.error ??
    emergencyLegal.error ??
    saveDc.error ??
    saveSeason.error ??
    finalizeSeason.error ??
    computeCrowns.error ??
    saveSponsor.error ??
    saveCosmetic.error;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Compete Control Center"
        subtitle="Configure modes, formats, matchmaking timers, jurisdiction legal policies, seasons, Twi nudges & authoritative ledger analytics without redeploys."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-32 shrink-0">
              <Select aria-label="Analytics time range" value={days} onChange={(e) => setDays(e.target.value)}>
                <option value="7">Last 7d</option>
                <option value="30">Last 30d</option>
                <option value="90">Last 90d</option>
              </Select>
            </div>
            <Link to="/duels" className="inline-flex min-h-11 items-center rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-semibold text-ink hover:bg-gray-50">
              Manage Stake Duels
            </Link>
            <Link to="/tournaments">
              <Button size="sm" variant="secondary">Test Wars</Button>
            </Link>
          </div>
        }
      />

      <ErrorBox error={anyErr} />

      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={16} />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} className="text-xs font-semibold underline">
            Dismiss
          </button>
        </div>
      )}

      {overview?.draft?.targetKey && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <div>
            <b>Staged Config Draft:</b> <span className="font-mono">{overview.draft.targetKey}</span>{' '}
            {overview.draft.note ? `(${overview.draft.note})` : ''} · Saved by {overview.draft.updatedBy}
          </div>
          <div className="flex items-center gap-2">
            {can('config.write') && (
              <Button
                size="sm"
                onClick={() =>
                  publishMutation.mutate({
                    targetKey: overview.draft!.targetKey!,
                    payload: overview.draft!.payload,
                    expectedVersion: overview.configs.find((c) => c.key === overview.draft!.targetKey)?.version,
                  })
                }
                disabled={publishMutation.isPending}
              >
                <UploadCloud size={14} /> Publish Staged Draft
              </Button>
            )}
          </div>
        </div>
      )}

      <TabBar tabs={tabs} value={tab} label="Compete Control Center sections" onChange={(id) => setTab(id as typeof tab)} />

      {overviewQ.isLoading && !overview && (
        <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500">
          Loading Compete configuration, legal policies &amp; authoritative ledger metrics…
        </div>
      )}

      {/* TAB 1: OVERVIEW & LEDGER BI */}
      {tab === 'overview' && bi && (
        <div className="space-y-6">
          <Card title={`Engagement & Matchmaking (${bi.windowDays}d)`}>
            <MetricGrid columns={4}>
              <MetricWidget title="Compete Visitors" value={bi.engagement.competeVisitors.toLocaleString('en-IN')} status="ok" />
              <MetricWidget title="Matchmaking Attempts" value={bi.engagement.matchmakingAttempts.toLocaleString('en-IN')} status="ok" />
              <MetricWidget title="Human Match Rate" value={`${bi.engagement.humanMatchRatePct}%`} status={bi.engagement.humanMatchRatePct >= 40 ? 'ok' : 'warning'} />
              <MetricWidget title="Wait Time (Median / P95)" value={`${Math.round(bi.engagement.medianWaitMs / 1000)}s / ${Math.round(bi.engagement.p95WaitMs / 1000)}s`} status={bi.engagement.medianWaitMs <= 10_000 ? 'ok' : 'warning'} />
              <MetricWidget title="Completed Battles" value={bi.engagement.completedBattles.toLocaleString('en-IN')} status="ok" />
              <MetricWidget title="Abandonment Rate" value={`${bi.engagement.abandonmentRatePct}%`} status={bi.engagement.abandonmentRatePct < 15 ? 'ok' : 'warning'} />
              <MetricWidget title="Rematch Rate" value={`${bi.engagement.rematchRatePct}%`} status="ok" />
              <MetricWidget title="Friend Accepted / Created" value={`${bi.engagement.friendChallengesAccepted} / ${bi.engagement.friendChallengesCreated}`} status="ok" />
            </MetricGrid>
          </Card>

          <Card title="Learning & Question Pool Health">
            <MetricGrid columns={4}>
              <MetricWidget title="Mistake Reviews Viewed" value={bi.learning.mistakeReviewsViewed.toLocaleString('en-IN')} status="ok" />
              <MetricWidget title="Practice From Compete" value={bi.learning.practiceSessionsFromCompete.toLocaleString('en-IN')} status="ok" />
              <MetricWidget title="Pool Shortage Events" value={bi.learning.poolShortageEvents.toLocaleString('en-IN')} status={bi.learning.poolShortageEvents > 20 ? 'warning' : 'ok'} />
              <MetricWidget title="Daily Challenge Done" value={bi.engagement.dailyChallengeCompletions.toLocaleString('en-IN')} status="ok" />
            </MetricGrid>
          </Card>

          <Card title="Authoritative Financial Ledger Accounting (No Double Counting)">
            <p className="mb-4 text-xs text-gray-500">
              Cash collected (top-ups + purchases) is separated from recognized revenue (`PLATFORM_REVENUE`) and outstanding wallet liabilities (`COIN_LIABILITY_*`), so coin top-ups and coin spending are never double-counted.
            </p>
            <MetricGrid columns={4}>
              <MetricWidget title="Cash Collected (Gross Orders)" value={formatRupees(bi.commercialLedger.cashCollectedPaise)} status="ok" />
              <MetricWidget title="Recognized Revenue (Ledger)" value={formatRupees(bi.commercialLedger.recognizedPlatformRevenuePaise)} status="ok" />
              <MetricWidget title="Outstanding Coin Liability" value={formatRupees(bi.commercialLedger.outstandingCoinLiabilityPaise)} status="warning" />
              <MetricWidget title="Contribution Margin" value={formatRupees(bi.commercialLedger.contributionMarginPaise)} status={bi.commercialLedger.contributionMarginPaise >= 0 ? 'ok' : 'critical'} />
              <MetricWidget title="Promo Expense (Ledger)" value={formatRupees(bi.commercialLedger.promotionalExpensePaise)} status="ok" />
              <MetricWidget title="Sponsorship Revenue" value={formatRupees(bi.commercialLedger.sponsorshipRevenuePaise)} status="ok" />
              <MetricWidget title="Gateway Fees" value={formatRupees(bi.commercialLedger.paymentFeesPaise)} status="ok" />
              <MetricWidget title="Refunds" value={formatRupees(bi.commercialLedger.refundsPaise)} status="ok" />
            </MetricGrid>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-gray-100 p-3 text-xs">
                <p className="text-gray-500">Compete Rec Clicks</p>
                <p className="mt-1 text-lg font-bold">{bi.commercialLedger.recommendationClicks}</p>
              </div>
              <div className="rounded-xl border border-gray-100 p-3 text-xs">
                <p className="text-gray-500">Series Revenue ({bi.windowDays}d)</p>
                <p className="mt-1 text-lg font-bold">{formatRupees(bi.commercialLedger.attributableSeriesRevenuePaise)}</p>
              </div>
              <div className="rounded-xl border border-gray-100 p-3 text-xs">
                <p className="text-gray-500">Sponsored Events Created</p>
                <p className="mt-1 text-lg font-bold">{bi.commercialLedger.sponsoredTournamentCount}</p>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 2: MODES, FORMATS & TWI */}
      {tab === 'modes' && hubForm && fmtForm && twiForm && rewForm && (
        <div className="space-y-6">
          <Card
            title={`Hub Visibility & Terminology (v${hubRow?.version ?? 0})`}
            actions={
              <div className="flex gap-2">
                {can('compete.write') && (
                  <Button size="sm" variant="secondary" disabled={draftMutation.isPending} onClick={() => draftMutation.mutate({ targetKey: 'compete.hub', payload: hubForm, note: 'Hub settings draft' })}>
                    <Save size={14} /> Save Draft
                  </Button>
                )}
                {can('config.write') && (
                  <Button size="sm" disabled={publishMutation.isPending} onClick={() => publishMutation.mutate({ targetKey: 'compete.hub', payload: hubForm, expectedVersion: hubRow?.version })}>
                    <UploadCloud size={14} /> Publish Hub
                  </Button>
                )}
              </div>
            }
          >
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              <Toggle checked={hubForm.enabled} onChange={(v) => setHubForm({ ...hubForm, enabled: v })} label="Compete Hub Enabled" />
              <Toggle checked={hubForm.dailyChallengeEnabled} onChange={(v) => setHubForm({ ...hubForm, dailyChallengeEnabled: v })} label="Daily Challenge Card" />
              <Toggle checked={hubForm.weeklyCrownEnabled} onChange={(v) => setHubForm({ ...hubForm, weeklyCrownEnabled: v })} label="Weekly Topic Crowns" />
              <Toggle checked={hubForm.seasonsEnabled} onChange={(v) => setHubForm({ ...hubForm, seasonsEnabled: v })} label="Monthly Competitive Seasons" />
              <Toggle checked={hubForm.friendRivalriesEnabled} onChange={(v) => setHubForm({ ...hubForm, friendRivalriesEnabled: v })} label="Friend Head-to-Head Rivalries" />
              <Toggle checked={hubForm.ghostBattlesEnabled} onChange={(v) => setHubForm({ ...hubForm, ghostBattlesEnabled: v })} label="Recorded Ghost Battles" />
              <Toggle checked={hubForm.cosmeticsEnabled} onChange={(v) => setHubForm({ ...hubForm, cosmeticsEnabled: v })} label="Cosmetic Rewards Catalog" />
              <Toggle checked={hubForm.commercialRecommendationsEnabled} onChange={(v) => setHubForm({ ...hubForm, commercialRecommendationsEnabled: v })} label="Post-Battle Educational Recs" />
              <Toggle checked={hubForm.testwisePlusEnabled} onChange={(v) => setHubForm({ ...hubForm, testwisePlusEnabled: v })} label="Testwise Plus (Future Flag)" />
              <Toggle checked={hubForm.institutionCompetitionsEnabled} onChange={(v) => setHubForm({ ...hubForm, institutionCompetitionsEnabled: v })} label="Institution Events (Future Flag)" />
              <Toggle checked={hubForm.bannerEnabled} onChange={(v) => setHubForm({ ...hubForm, bannerEnabled: v })} label="Promotional Banner on Hub" />
              <Field label="Default Entry Mode">
                <Select value={hubForm.defaultMode} onChange={(e) => setHubForm({ ...hubForm, defaultMode: e.target.value as HubCfg['defaultMode'] })}>
                  {(['quiz_battle', 'stake_duel', 'test_wars', 'leaderboard'] as const).map((m) => (
                    <option key={m} value={m}>{MODE_LABELS[m]}</option>
                  ))}
                </Select>
              </Field>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {(['quiz_battle', 'stake_duel', 'test_wars', 'leaderboard'] as const).map((mode) => (
                <div key={mode} className="rounded-xl border border-gray-200 p-3">
                  <Toggle
                    checked={hubForm.modeVisibility[mode]}
                    onChange={(v) => setHubForm({ ...hubForm, modeVisibility: { ...hubForm.modeVisibility, [mode]: v } })}
                    label={MODE_LABELS[mode]}
                  />
                  <div className="mt-2 space-y-1.5">
                    <Input
                      value={hubForm.modeLabels[mode].en}
                      onChange={(e) =>
                        setHubForm({
                          ...hubForm,
                          modeLabels: { ...hubForm.modeLabels, [mode]: { ...hubForm.modeLabels[mode], en: e.target.value } },
                        })
                      }
                      placeholder="Label EN"
                    />
                    <Input
                      className="hindi"
                      value={hubForm.modeLabels[mode].hi}
                      onChange={(e) =>
                        setHubForm({
                          ...hubForm,
                          modeLabels: { ...hubForm.modeLabels, [mode]: { ...hubForm.modeLabels[mode], hi: e.target.value } },
                        })
                      }
                      placeholder="Label HI"
                    />
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card
            title={`Battle Formats, Timers & Matchmaking Rules (v${fmtRow?.version ?? 0})`}
            actions={
              <div className="flex gap-2">
                {can('compete.write') && (
                  <Button size="sm" variant="secondary" disabled={draftMutation.isPending} onClick={() => draftMutation.mutate({ targetKey: 'compete.formats', payload: fmtForm, note: 'Formats draft' })}>
                    <Save size={14} /> Save Draft
                  </Button>
                )}
                {can('config.write') && (
                  <Button size="sm" disabled={publishMutation.isPending} onClick={() => publishMutation.mutate({ targetKey: 'compete.formats', payload: fmtForm, expectedVersion: fmtRow?.version })}>
                    <UploadCloud size={14} /> Publish Formats
                  </Button>
                )}
              </div>
            }
          >
            <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Default Question Count">
                <Input type="number" min={3} max={20} value={fmtForm.defaultQuestionCount} onChange={(e) => setFmtForm({ ...fmtForm, defaultQuestionCount: Number(e.target.value) || 5 })} />
              </Field>
              <Field label="Min Approved Questions Pool">
                <Input type="number" min={3} max={30} value={fmtForm.minApprovedQuestionsRequired} onChange={(e) => setFmtForm({ ...fmtForm, minApprovedQuestionsRequired: Number(e.target.value) || 5 })} />
              </Field>
              <Field label="Human Target Wait (sec)">
                <Input type="number" min={3} max={25} value={fmtForm.humanTargetWaitSeconds} onChange={(e) => setFmtForm({ ...fmtForm, humanTargetWaitSeconds: Number(e.target.value) || 10 })} />
              </Field>
              <Field label="Broaden Prompt Delay (sec)">
                <Input type="number" min={5} max={30} value={fmtForm.broadenSuggestionDelaySeconds} onChange={(e) => setFmtForm({ ...fmtForm, broadenSuggestionDelaySeconds: Number(e.target.value) || 18 })} />
              </Field>
              <Field label="Leaderboard Min Matches">
                <Input type="number" min={0} max={50} value={fmtForm.leaderboardMinMatches} onChange={(e) => setFmtForm({ ...fmtForm, leaderboardMinMatches: Number(e.target.value) || 1 })} />
              </Field>
              <Field label="Provisional Rating Matches">
                <Input type="number" min={1} max={30} value={fmtForm.provisionalMatchThreshold} onChange={(e) => setFmtForm({ ...fmtForm, provisionalMatchThreshold: Number(e.target.value) || 5 })} />
              </Field>
              <Field label="Friend Invite Expiry (min)">
                <Input
                  type="number"
                  min={5}
                  max={1440}
                  value={fmtForm.friendChallenge.inviteExpiryMinutes}
                  onChange={(e) => setFmtForm({ ...fmtForm, friendChallenge: { ...fmtForm.friendChallenge, inviteExpiryMinutes: Number(e.target.value) || 120 } })}
                />
              </Field>
              <Toggle
                checked={fmtForm.ghost.affectsRating}
                onChange={(v) => setFmtForm({ ...fmtForm, ghost: { ...fmtForm.ghost, affectsRating: v } })}
                label="Ghost Replay Moves Elo"
              />
            </div>

            <Table head={['Format', 'Enabled', 'Ranked', 'Questions', 'Sec/Q', 'Base Pts', 'Speed Bonus', 'Badge EN']}>
              {fmtForm.formats.map((fmt, idx) => (
                <tr key={fmt.key}>
                  <td className="px-3 py-2 font-mono text-xs font-semibold">{fmt.key}</td>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label={`${fmt.key} enabled`}
                      checked={fmt.enabled}
                      onChange={(e) =>
                        setFmtForm({
                          ...fmtForm,
                          formats: fmtForm.formats.map((x, j) => (j === idx ? { ...x, enabled: e.target.checked } : x)),
                        })
                      }
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label={`${fmt.key} ranked`}
                      checked={fmt.ranked}
                      onChange={(e) =>
                        setFmtForm({
                          ...fmtForm,
                          formats: fmtForm.formats.map((x, j) => (j === idx ? { ...x, ranked: e.target.checked } : x)),
                        })
                      }
                    />
                  </td>
                  <td className="px-3 py-2">
                    <Input
                      type="number"
                      min={3}
                      max={30}
                      className="w-16"
                      value={fmt.questionCount}
                      onChange={(e) =>
                        setFmtForm({
                          ...fmtForm,
                          formats: fmtForm.formats.map((x, j) => (j === idx ? { ...x, questionCount: Number(e.target.value) || 5 } : x)),
                        })
                      }
                    />
                  </td>
                  <td className="px-3 py-2">
                    <Input
                      type="number"
                      min={5}
                      max={120}
                      className="w-16"
                      value={fmt.secondsPerQuestion}
                      onChange={(e) =>
                        setFmtForm({
                          ...fmtForm,
                          formats: fmtForm.formats.map((x, j) => (j === idx ? { ...x, secondsPerQuestion: Number(e.target.value) || 20 } : x)),
                        })
                      }
                    />
                  </td>
                  <td className="px-3 py-2">
                    <Input
                      type="number"
                      min={1}
                      max={100}
                      className="w-16"
                      value={fmt.pointsCorrect}
                      onChange={(e) =>
                        setFmtForm({
                          ...fmtForm,
                          formats: fmtForm.formats.map((x, j) => (j === idx ? { ...x, pointsCorrect: Number(e.target.value) || 10 } : x)),
                        })
                      }
                    />
                  </td>
                  <td className="px-3 py-2">
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      className="w-16"
                      value={fmt.maxSpeedBonus}
                      onChange={(e) =>
                        setFmtForm({
                          ...fmtForm,
                          formats: fmtForm.formats.map((x, j) => (j === idx ? { ...x, maxSpeedBonus: Number(e.target.value) || 0 } : x)),
                        })
                      }
                    />
                  </td>
                  <td className="px-3 py-2">
                    <Input
                      className="w-28"
                      value={fmt.badgeEn}
                      onChange={(e) =>
                        setFmtForm({
                          ...fmtForm,
                          formats: fmtForm.formats.map((x, j) => (j === idx ? { ...x, badgeEn: e.target.value } : x)),
                        })
                      }
                    />
                  </td>
                </tr>
              ))}
            </Table>

            {/* Leaderboard Reset Schedule & Categories */}
            {(() => {
              const lb = fmtForm.leaderboard ?? DEFAULT_LEADERBOARD_CFG;
              const setLeaderboard = (patch: Partial<FormatsCfg['leaderboard']>) =>
                setFmtForm({ ...fmtForm, leaderboard: { ...lb, ...patch } });
              return (
                <div className="mt-5 grid gap-4 rounded-xl border border-slate-200 p-4 md:grid-cols-2 dark:border-slate-700">
                  <Field
                    label="Weekly Leaderboard Reset Day (IST)"
                    hint="Day of week in Indian Standard Time when weekly boards reset."
                  >
                    <Select
                      value={String(lb.weeklyResetDayIst)}
                      onChange={(e) => setLeaderboard({ weeklyResetDayIst: Number(e.target.value) })}
                    >
                      {IST_WEEKDAYS.map((dayName, dayIdx) => (
                        <option key={dayName} value={dayIdx}>
                          {dayName} (IST)
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    label="Enabled Leaderboard Categories"
                    hint="At least 1 leaderboard category must stay enabled."
                  >
                    <div className="flex flex-wrap gap-2 pt-1">
                      {LEADERBOARD_CATEGORIES.map((cat) => {
                        const checked = lb.categoriesEnabled.includes(cat.id);
                        const lockedLast = checked && lb.categoriesEnabled.length <= 1;
                        return (
                          <label
                            key={cat.id}
                            className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={lockedLast}
                              onChange={(e) => {
                                const next = e.target.checked
                                  ? [...new Set([...lb.categoriesEnabled, cat.id])]
                                  : lb.categoriesEnabled.filter((x) => x !== cat.id);
                                if (next.length >= 1) setLeaderboard({ categoriesEnabled: next });
                              }}
                            />
                            <span>{cat.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </Field>
                </div>
              );
            })()}
          </Card>

          {duelForm && (
            <DuelSettingsCompeteCard
              form={duelForm}
              version={duelRow?.version ?? 0}
              tierOpts={tierOpts}
              savingDraft={draftMutation.isPending}
              publishing={publishMutation.isPending}
              onChange={setDuelForm}
              onSaveDraft={() =>
                draftMutation.mutate({ targetKey: 'duels.settings', payload: duelForm, note: 'Duel settings & tiers draft' })
              }
              onPublish={() =>
                publishMutation.mutate({ targetKey: 'duels.settings', payload: duelForm, expectedVersion: duelRow?.version })
              }
            />
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card
              title={`Twi Companion Behavior (v${twiRow?.version ?? 0})`}
              actions={
                can('config.write') && (
                  <Button size="sm" disabled={publishMutation.isPending} onClick={() => publishMutation.mutate({ targetKey: 'compete.twi', payload: twiForm, expectedVersion: twiRow?.version })}>
                    Publish Twi
                  </Button>
                )
              }
            >
              <div className="space-y-3">
                <Toggle checked={twiForm.enabled} onChange={(v) => setTwiForm({ ...twiForm, enabled: v })} label="Enable Twi on Compete" />
                <Toggle checked={twiForm.hideDuringActiveBattle} onChange={(v) => setTwiForm({ ...twiForm, hideDuringActiveBattle: v })} label="Hide During Active Battle" />
                <Toggle checked={twiForm.suggestRevisionAfterLoss} onChange={(v) => setTwiForm({ ...twiForm, suggestRevisionAfterLoss: v })} label="Suggest Revision After Weak Battles" />
                <Toggle checked={twiForm.allowCommercialNudgesOnResult} onChange={(v) => setTwiForm({ ...twiForm, allowCommercialNudgesOnResult: v })} label="Allow Result Rec Nudges" />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Max Proactive Tips/Session">
                    <Input type="number" min={0} max={10} value={twiForm.maxProactivePerSession} onChange={(e) => setTwiForm({ ...twiForm, maxProactivePerSession: Number(e.target.value) || 0 })} />
                  </Field>
                  <Field label="Promo Cooldown (sec)">
                    <Input type="number" min={30} max={86400} value={twiForm.promoCooldownSeconds} onChange={(e) => setTwiForm({ ...twiForm, promoCooldownSeconds: Number(e.target.value) || 300 })} />
                  </Field>
                </div>
              </div>
            </Card>

            <Card
              title={`Progression & Config Version Rollback (v${rewRow?.version ?? 0})`}
              actions={
                can('config.write') && (
                  <Button size="sm" disabled={publishMutation.isPending} onClick={() => publishMutation.mutate({ targetKey: 'rewards.compete', payload: rewForm, expectedVersion: rewRow?.version })}>
                    Publish Rewards
                  </Button>
                )
              }
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Daily Challenge Default XP">
                  <Input type="number" min={0} max={500} value={rewForm.dailyChallengeDefaultXp} onChange={(e) => setRewForm({ ...rewForm, dailyChallengeDefaultXp: Number(e.target.value) || 0 })} />
                </Field>
                <Field label="Weekly Crown Min Matches">
                  <Input type="number" min={1} max={100} value={rewForm.weeklyCrownMinMatches} onChange={(e) => setRewForm({ ...rewForm, weeklyCrownMinMatches: Number(e.target.value) || 5 })} />
                </Field>
                <Field label="Weekly Crown Title (EN)">
                  <Input maxLength={60} value={rewForm.weeklyCrownTitleEn} onChange={(e) => setRewForm({ ...rewForm, weeklyCrownTitleEn: e.target.value })} />
                </Field>
                <Field label="Weekly Crown Title (HI)">
                  <Input maxLength={60} className="hindi" value={rewForm.weeklyCrownTitleHi} onChange={(e) => setRewForm({ ...rewForm, weeklyCrownTitleHi: e.target.value })} />
                </Field>
                <Field label="Season Pass Cost (Coins)">
                  <Input type="number" min={0} max={100_000} value={rewForm.seasonPassCoinsCost} onChange={(e) => setRewForm({ ...rewForm, seasonPassCoinsCost: Number(e.target.value) || 0 })} />
                </Field>
                <Field label="Referral Bonus Coins (0–10,000)">
                  <Input type="number" min={0} max={10000} value={rewForm.referralBonusCoins} onChange={(e) => setRewForm({ ...rewForm, referralBonusCoins: Math.min(10000, Math.max(0, Number(e.target.value) || 0)) })} />
                </Field>
                <div className="sm:col-span-2">
                  <Toggle
                    checked={rewForm.referralEligibleAfterFirstBattle}
                    onChange={(v) => setRewForm({ ...rewForm, referralEligibleAfterFirstBattle: v })}
                    label="Referral Bonus Eligible After First Battle"
                  />
                </div>
                <Field label="History Key" className="sm:col-span-2">
                  <Select value={historyKey} onChange={(e) => setHistoryKey(e.target.value)}>
                    <option value="compete.hub">compete.hub</option>
                    <option value="compete.formats">compete.formats</option>
                    <option value="duels.settings">duels.settings</option>
                    <option value="compete.eligibility">compete.eligibility</option>
                    <option value="compete.twi">compete.twi</option>
                    <option value="rewards.compete">rewards.compete</option>
                  </Select>
                </Field>
              </div>
              <div className="mt-4 max-h-44 space-y-1.5 overflow-y-auto">
                {(historyQ.data ?? []).map((h) => {
                  const curVer = overview?.configs.find((c) => c.key === historyKey)?.version ?? 0;
                  return (
                    <div key={h.id} className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-1.5 text-xs">
                      <span>
                        <History size={12} className="mr-1 inline" />
                        <b>v{h.version}</b> · {fmtDate(h.createdAt)}
                        {h.restoredFromVersion ? ` (from v${h.restoredFromVersion})` : ''}
                      </span>
                      {can('config.write') && h.version !== curVer && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => rollbackMutation.mutate({ key: historyKey, version: h.version, expectedVersion: curVer })}
                        >
                          <RotateCcw size={12} /> Rollback
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 3: JURISDICTION & LEGAL */}
      {tab === 'legal' && eligForm && (
        <div className="space-y-6">
          <Card
            title={`Global Compliance & Jurisdiction Defaults (v${eligRow?.version ?? 0})`}
            actions={
              can('config.write') && (
                <Button size="sm" disabled={publishMutation.isPending} onClick={() => publishMutation.mutate({ targetKey: 'compete.eligibility', payload: eligForm, expectedVersion: eligRow?.version })}>
                  Publish Compliance Defaults
                </Button>
              )
            }
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Default Country">
                <Input value={eligForm.defaultCountry} onChange={(e) => setEligForm({ ...eligForm, defaultCountry: e.target.value.toUpperCase() })} />
              </Field>
              <Field label="Min Age Quiz Battle">
                <Input type="number" min={6} max={25} value={eligForm.minAgeQuizBattle} onChange={(e) => setEligForm({ ...eligForm, minAgeQuizBattle: Number(e.target.value) || 13 })} />
              </Field>
              <Field label="Min Age Stake Duel">
                <Input type="number" min={13} max={25} value={eligForm.minAgeStakeDuel} onChange={(e) => setEligForm({ ...eligForm, minAgeStakeDuel: Number(e.target.value) || 18 })} />
              </Field>
              <Field label="Age Gate Enforcement">
                <Select value={eligForm.ageGateEnforcement} onChange={(e) => setEligForm({ ...eligForm, ageGateEnforcement: e.target.value as EligibilityCfg['ageGateEnforcement'] })}>
                  <option value="STRICT">STRICT</option>
                  <option value="GUARDIAN_CONSENT">GUARDIAN_CONSENT</option>
                  <option value="WARN_ONLY">WARN_ONLY</option>
                </Select>
              </Field>
              <Field label="Blocked Countries (comma sep)">
                <Input
                  value={eligForm.blockedCountries.join(', ')}
                  onChange={(e) => setEligForm({ ...eligForm, blockedCountries: e.target.value.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean) })}
                />
              </Field>
              <Field label="Stake Allowed Countries">
                <Input
                  value={eligForm.stakeDuelAllowedCountries.join(', ')}
                  onChange={(e) => setEligForm({ ...eligForm, stakeDuelAllowedCountries: e.target.value.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean) })}
                />
              </Field>
              <Field label="Blocked Regions (e.g. IN-AP, IN-TS)">
                <Input
                  value={eligForm.blockedRegions.join(', ')}
                  onChange={(e) => setEligForm({ ...eligForm, blockedRegions: e.target.value.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean) })}
                />
              </Field>
              <Toggle
                checked={eligForm.requireEmailVerifiedForStake}
                onChange={(v) => setEligForm({ ...eligForm, requireEmailVerifiedForStake: v })}
                label="Require Email for Stake Duels"
              />
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-gray-50 p-3 text-xs">
              <span className="font-semibold">Jurisdiction Policy Simulator:</span>
              <Input className="w-28" value={simJur} onChange={(e) => setSimJur(e.target.value)} placeholder="IN-KA" />
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={simMinor} onChange={(e) => setSimMinor(e.target.checked)} />
                Under-18 student
              </label>
              {simQ.data && (
                <div className="flex flex-wrap gap-2">
                  <Badge tone={simQ.data.quizBattleAllowed ? 'green' : 'red'}>
                    Quiz Battle: {simQ.data.quizBattleAllowed ? 'ALLOWED' : simQ.data.quizBattleReasonEn}
                  </Badge>
                  <Badge tone={simQ.data.stakeDuelAllowed ? 'green' : 'red'}>
                    Stake Duel: {simQ.data.stakeDuelAllowed ? 'ALLOWED' : simQ.data.stakeDuelReasonEn}
                  </Badge>
                </div>
              )}
            </div>
          </Card>

          <Card title="Versioned Legal Policies & Emergency Controls">
            {can('legal.write') && (
              <div className="mb-5 grid gap-3 rounded-xl border border-gray-200 p-4 md:grid-cols-3">
                <Field label="Jurisdiction Code (IN, IN-AP, US, GLOBAL)">
                  <Input value={legalForm.jurisdiction} onChange={(e) => setLegalForm({ ...legalForm, jurisdiction: e.target.value })} />
                </Field>
                <Field label="Policy Key">
                  <Select value={legalForm.policyKey} onChange={(e) => setLegalForm({ ...legalForm, policyKey: e.target.value })}>
                    <option value="STAKE_DUEL">STAKE_DUEL</option>
                    <option value="QUIZ_BATTLE">QUIZ_BATTLE</option>
                    <option value="ALL_COMPETE">ALL_COMPETE</option>
                  </Select>
                </Field>
                <Field label="Policy Title">
                  <Input value={legalForm.titleEn} onChange={(e) => setLegalForm({ ...legalForm, titleEn: e.target.value })} placeholder="Karnataka Skill Quiz Clearance" />
                </Field>
                <Field label="Legal Documentation URL">
                  <Input value={legalForm.documentUrl} onChange={(e) => setLegalForm({ ...legalForm, documentUrl: e.target.value })} placeholder="https://legal.testwise.in/policies/..." />
                </Field>
                <Field label="Summary & Rationale" className="md:col-span-2">
                  <Input value={legalForm.summaryEn} onChange={(e) => setLegalForm({ ...legalForm, summaryEn: e.target.value })} />
                </Field>
                <Toggle checked={legalForm.stakeDuelAllowed} onChange={(v) => setLegalForm({ ...legalForm, stakeDuelAllowed: v })} label="Allow Stake Duels" />
                <Toggle checked={legalForm.quizBattleAllowed} onChange={(v) => setLegalForm({ ...legalForm, quizBattleAllowed: v })} label="Allow Quiz Battles" />
                <Field label="Blocked Notice (when restricted)">
                  <Input value={legalForm.blockedReasonEn} onChange={(e) => setLegalForm({ ...legalForm, blockedReasonEn: e.target.value })} />
                </Field>
                <div className="md:col-span-3 flex justify-end">
                  <Button size="sm" disabled={legalForm.titleEn.trim().length < 3 || createLegal.isPending} onClick={() => createLegal.mutate()}>
                    Create Draft Legal Version
                  </Button>
                </div>
              </div>
            )}

            {!overview?.legalPolicies.length ? (
              <Empty>No versioned legal policies created yet.</Empty>
            ) : (
              <div className="space-y-3">
                {overview.legalPolicies.map((p) => (
                  <div key={p.id} className="rounded-xl border border-gray-200 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-bold">{p.jurisdiction}</span> · <span className="font-mono">{p.policyKey} v{p.version}</span>{' '}
                        <Badge tone={p.status === 'APPROVED' || p.status === 'ACTIVE' ? 'green' : p.status === 'EMERGENCY_DISABLED' ? 'red' : 'amber'}>{p.status}</Badge>
                        {p.emergencyDisabled && <Badge tone="red">EMERGENCY DISABLED</Badge>}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {p.status === 'DRAFT' && can('legal.write') && (
                          <Button size="sm" variant="secondary" onClick={() => submitLegal.mutate(p.id)}>
                            Submit for Approval
                          </Button>
                        )}
                        {(p.status === 'DRAFT' || p.status === 'PENDING_APPROVAL') && can('legal.approve') && (
                          <Button size="sm" onClick={() => approveLegal.mutate(p.id)}>
                            Approve &amp; Activate
                          </Button>
                        )}
                        {p.status === 'APPROVED' && !p.emergencyDisabled && can('legal.approve') && (
                          <div className="flex items-center gap-1">
                            <Input
                              className="h-8 w-44"
                              placeholder="Emergency reason..."
                              value={emergencyReasonById[p.id] ?? ''}
                              onChange={(e) => setEmergencyReasonById({ ...emergencyReasonById, [p.id]: e.target.value })}
                            />
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => emergencyLegal.mutate({ id: p.id, disabled: true, reason: emergencyReasonById[p.id] || 'Regulatory hold' })}
                            >
                              <ShieldAlert size={12} /> Emergency Disable
                            </Button>
                          </div>
                        )}
                        {p.emergencyDisabled && can('legal.approve') && (
                          <Button size="sm" variant="secondary" onClick={() => emergencyLegal.mutate({ id: p.id, disabled: false })}>
                            Lift Emergency Block
                          </Button>
                        )}
                      </div>
                    </div>
                    <p className="mt-1 font-semibold">{p.titleEn}</p>
                    <p className="text-gray-600">{p.summaryEn}</p>
                    {p.emergencyReason && <p className="mt-1 text-red-700"><AlertTriangle size={12} className="mr-1 inline" />{p.emergencyReason}</p>}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 4: DAILY CHALLENGES, SEASONS & CROWNS */}
      {tab === 'retention' && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Daily Competitive Challenge">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Date (IST YYYY-MM-DD)"><Input value={dcForm.dateKey} onChange={(e) => setDcForm({ ...dcForm, dateKey: e.target.value })} /></Field>
                <Field label="Title (EN)"><Input value={dcForm.titleEn} onChange={(e) => setDcForm({ ...dcForm, titleEn: e.target.value })} /></Field>
                <Field label="Subject Scope">
                  <Select value={dcForm.subjectId} onChange={(e) => setDcForm({ ...dcForm, subjectId: e.target.value })}>
                    <option value="">Mixed subjects</option>
                    {tree?.subjects.map((s) => <option key={s.id} value={s.id}>{s.nameEn}</option>)}
                  </Select>
                </Field>
                <Field label="Metric">
                  <Select
                    value={dcForm.metric}
                    onChange={(e) =>
                      setDcForm({ ...dcForm, metric: e.target.value as 'COMPLETE_BATTLES' | 'WIN_BATTLES' | 'CORRECT_ANSWERS' })
                    }
                  >
                    <option value="COMPLETE_BATTLES">Complete Battles</option>
                    <option value="WIN_BATTLES">Win Battles</option>
                    <option value="CORRECT_ANSWERS">Correct Answers</option>
                  </Select>
                </Field>
                <Field label="Target Count"><Input type="number" min={1} value={dcForm.targetCount} onChange={(e) => setDcForm({ ...dcForm, targetCount: e.target.value })} /></Field>
                <Field label="Min Accuracy % (optional, 0–100)" error={!parsedDcMinAccuracy.ok ? parsedDcMinAccuracy.error : undefined}>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    placeholder="Optional (e.g. 70)"
                    value={dcForm.minAccuracy}
                    onChange={(e) => setDcForm({ ...dcForm, minAccuracy: e.target.value })}
                  />
                </Field>
                <Field label="XP Reward"><Input type="number" min={0} value={dcForm.xpReward} onChange={(e) => setDcForm({ ...dcForm, xpReward: e.target.value })} /></Field>
                <Field label="Description" className="sm:col-span-2">
                  <Textarea rows={2} value={dcForm.descriptionEn} onChange={(e) => setDcForm({ ...dcForm, descriptionEn: e.target.value })} />
                </Field>
              </div>
              {can('compete.write') && (
                <div className="mt-3 flex justify-end">
                  <Button size="sm" onClick={() => saveDc.mutate()} disabled={saveDc.isPending || !parsedDcMinAccuracy.ok}>
                    <Flame size={14} /> Save Challenge
                  </Button>
                </div>
              )}
              <div className="mt-4 space-y-2">
                {(overview?.dailyChallenges ?? []).map((dc) => (
                  <div key={dc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-gray-50 px-3 py-2 text-xs">
                    <span>
                      <b>{dc.dateKey}</b> · {dc.titleEn} ({dc.subject?.nameEn ?? 'Mixed'}) ·{' '}
                      <span className="font-mono text-[11px]">{dc.metric}</span> × {dc.targetCount}
                      {dc.minAccuracy != null ? ` · ≥${dc.minAccuracy}% acc` : ''}
                    </span>
                    <Badge tone="green">+{dc.xpReward} XP</Badge>
                  </div>
                ))}
              </div>
            </Card>

            <Card
              title="Competitive Seasons & Weekly Topic Crowns"
              actions={
                can('compete.write') && (
                  <Button size="sm" variant="secondary" onClick={() => computeCrowns.mutate()} disabled={computeCrowns.isPending}>
                    <Play size={14} /> Compute Weekly Crowns
                  </Button>
                )
              }
            >
              {editingSeasonId && (
                <div className="mb-3 flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                  <span>
                    Editing season <b className="font-mono">{seasonForm.slug}</b>
                  </span>
                  <Button size="sm" variant="ghost" onClick={resetSeasonForm}>
                    New Season
                  </Button>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Season Slug"><Input value={seasonForm.slug} onChange={(e) => setSeasonForm({ ...seasonForm, slug: e.target.value })} /></Field>
                <Field label="Season Name (EN)"><Input value={seasonForm.nameEn} onChange={(e) => setSeasonForm({ ...seasonForm, nameEn: e.target.value })} /></Field>
                <Field label="Season Name (HI)">
                  <Input className="hindi" value={seasonForm.nameHi} onChange={(e) => setSeasonForm({ ...seasonForm, nameHi: e.target.value })} placeholder="Optional" />
                </Field>
                <div className="flex items-end">
                  <Toggle checked={seasonForm.active} onChange={(v) => setSeasonForm({ ...seasonForm, active: v })} label="Season Active" />
                </div>
                <Field label="Starts At"><Input type="datetime-local" value={seasonForm.startsAt} onChange={(e) => setSeasonForm({ ...seasonForm, startsAt: e.target.value })} /></Field>
                <Field label="Ends At"><Input type="datetime-local" value={seasonForm.endsAt} onChange={(e) => setSeasonForm({ ...seasonForm, endsAt: e.target.value })} /></Field>
                <Field
                  label="rewardsConfig (JSON)"
                  className="sm:col-span-2"
                  error={!parsedSeasonRewards.ok ? parsedSeasonRewards.error : undefined}
                >
                  <Textarea
                    rows={3}
                    className="font-mono text-xs"
                    value={seasonForm.rewardsConfigJson}
                    onChange={(e) => setSeasonForm({ ...seasonForm, rewardsConfigJson: e.target.value })}
                  />
                </Field>
              </div>
              {can('compete.write') && (
                <div className="mt-3 flex flex-wrap justify-end gap-2">
                  {editingSeasonId && (
                    <Button size="sm" variant="ghost" onClick={resetSeasonForm}>
                      Cancel Edit
                    </Button>
                  )}
                  <Button
                    size="sm"
                    onClick={() => saveSeason.mutate()}
                    disabled={saveSeason.isPending || !parsedSeasonRewards.ok || !seasonForm.slug.trim() || !seasonForm.nameEn.trim()}
                  >
                    <Trophy size={14} /> {editingSeasonId ? 'Update Season' : 'Create Season'}
                  </Button>
                </div>
              )}

              <div className="mt-5 space-y-2">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  Existing Seasons ({overview?.seasons?.length ?? 0})
                </p>
                {!overview?.seasons?.length ? (
                  <p className="text-xs text-slate-500">No seasons created yet.</p>
                ) : (
                  overview.seasons.map((s) => {
                    const isFinalized = Boolean(
                      s.finalizedAt || (s.rewardsConfig && typeof s.rewardsConfig === 'object' && 'finalizedAt' in s.rewardsConfig && s.rewardsConfig.finalizedAt),
                    );
                    return (
                      <div key={s.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-700 dark:bg-slate-800/40">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-slate-900 dark:text-slate-100">{s.nameEn}</span>
                              <span className="font-mono text-[11px] text-slate-500">({s.slug})</span>
                              <Badge tone={s.active ? 'green' : 'gray'}>{s.active ? 'Active' : 'Inactive'}</Badge>
                              {isFinalized && <Badge tone="violet">Finalized</Badge>}
                            </div>
                            <p className="mt-0.5 text-slate-600 tabular-nums dark:text-slate-300">
                              {fmtDate(s.startsAt)} – {fmtDate(s.endsAt)}
                            </p>
                            <p className="mt-1 truncate font-mono text-[11px] text-slate-500">
                              {JSON.stringify(s.rewardsConfig ?? {})}
                            </p>
                          </div>
                          {can('compete.write') && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Button size="sm" variant="secondary" onClick={() => startEditSeason(s)}>
                                <Pencil size={12} /> Edit
                              </Button>
                              <Button
                                size="sm"
                                variant={isFinalized ? 'secondary' : 'primary'}
                                disabled={finalizeSeason.isPending}
                                onClick={() => {
                                  finalizeSeason.reset();
                                  setFinalizeTarget(s);
                                }}
                              >
                                <Trophy size={12} /> Finalize &amp; Rank Season
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="mt-4 space-y-2">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  Recent Weekly Topic Crowns
                </p>
                {(overview?.weeklyCrowns ?? []).slice(0, 8).map((c) => (
                  <div key={c.id} className="flex items-center justify-between rounded-lg border border-gray-100 px-3 py-1.5 text-xs">
                    <span><Crown size={12} className="mr-1 inline text-amber-500" /> <b>{c.subject.nameEn}</b> · {c.user.displayName}</span>
                    <span className="font-mono">{c.rating} Elo · {c.winsCount}W</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}

      <Modal
        open={Boolean(finalizeTarget)}
        onClose={() => {
          if (!finalizeSeason.isPending) {
            finalizeSeason.reset();
            setFinalizeTarget(null);
          }
        }}
        title={finalizeTarget ? `Finalize & Rank Season · ${finalizeTarget.nameEn}` : 'Finalize Season'}
      >
        {finalizeTarget && (
          <div className="space-y-4 text-sm">
            <p className="text-slate-700 dark:text-slate-200">
              This will compute and persist <span className="font-mono font-semibold">finalRank</span> across all{' '}
              <span className="font-mono">{finalizeTarget.slug}</span> season standings ordered by rating and wins, and finalize leaderboard placements.
            </p>
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
              Season window: <b>{fmtDate(finalizeTarget.startsAt)}</b> to <b>{fmtDate(finalizeTarget.endsAt)}</b>
            </div>
            <ErrorBox error={finalizeSeason.error} />
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={finalizeSeason.isPending}
                onClick={() => {
                  finalizeSeason.reset();
                  setFinalizeTarget(null);
                }}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={finalizeSeason.isPending}
                onClick={() => finalizeSeason.mutate(finalizeTarget.id)}
              >
                <Trophy size={14} /> {finalizeSeason.isPending ? 'Finalizing…' : 'Confirm Finalize & Rank Season'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* TAB 5: SPONSORS & COSMETICS */}
      {tab === 'commercial' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Event Sponsors">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Slug"><Input value={sponsorForm.slug} onChange={(e) => setSponsorForm({ ...sponsorForm, slug: e.target.value })} placeholder="allen-edu" /></Field>
              <Field label="Sponsor Name"><Input value={sponsorForm.name} onChange={(e) => setSponsorForm({ ...sponsorForm, name: e.target.value })} placeholder="Allen Digital" /></Field>
              <Field label="Website URL"><Input value={sponsorForm.websiteUrl} onChange={(e) => setSponsorForm({ ...sponsorForm, websiteUrl: e.target.value })} /></Field>
              <Field label="Budget (₹)"><Input type="number" min={0} value={sponsorForm.budgetRupees} onChange={(e) => setSponsorForm({ ...sponsorForm, budgetRupees: e.target.value })} /></Field>
            </div>
            {can('compete.write') && (
              <div className="mt-3 flex justify-end">
                <Button size="sm" onClick={() => saveSponsor.mutate()} disabled={saveSponsor.isPending || !sponsorForm.slug || !sponsorForm.name}>
                  Save Sponsor
                </Button>
              </div>
            )}
            <div className="mt-4 space-y-2">
              {(overview?.sponsors ?? []).map((s) => (
                <div key={s.id} className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2 text-xs">
                  <span><b>{s.name}</b> ({s.slug})</span>
                  <span>Budget {formatRupees(s.budgetPaise)}</span>
                </div>
              ))}
            </div>
          </Card>

          <Card title="Cosmetics & Profile Rewards Catalog">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Slug"><Input value={cosForm.slug} onChange={(e) => setCosForm({ ...cosForm, slug: e.target.value })} placeholder="gold-laurel-frame" /></Field>
              <Field label="Category">
                <Select value={cosForm.category} onChange={(e) => setCosForm({ ...cosForm, category: e.target.value as typeof cosForm.category })}>
                  <option value="FRAME">Profile Frame</option>
                  <option value="TITLE">Competitive Title</option>
                  <option value="AVATAR_THEME">Avatar Theme</option>
                  <option value="ENTRANCE">Battle Entrance</option>
                  <option value="TWI_COSTUME">Twi Costume</option>
                </Select>
              </Field>
              <Field label="Title EN"><Input value={cosForm.titleEn} onChange={(e) => setCosForm({ ...cosForm, titleEn: e.target.value })} placeholder="Gold Laurel Frame" /></Field>
              <Field label="Coin Price"><Input type="number" min={0} value={cosForm.coinPrice} onChange={(e) => setCosForm({ ...cosForm, coinPrice: e.target.value })} /></Field>
            </div>
            {can('compete.write') && (
              <div className="mt-3 flex justify-end">
                <Button size="sm" onClick={() => saveCosmetic.mutate()} disabled={saveCosmetic.isPending || !cosForm.slug || !cosForm.titleEn}>
                  Save Cosmetic
                </Button>
              </div>
            )}
            <div className="mt-4 space-y-2">
              {(overview?.cosmetics ?? []).map((c) => (
                <div key={c.id} className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2 text-xs">
                  <span><Badge tone="blue">{c.category}</Badge> <b>{c.titleEn}</b></span>
                  <span>{c.coinPrice} Coins</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* TAB 6: ESCROW & LEDGER RECONCILIATION */}
      {tab === 'reconciliation' && (
        <div className="space-y-6">
          <ErrorBox error={reconQ.error ?? cancelEscrowRoom.error} />
          {(() => {
            const stuck = reconQ.data?.stuckPaidDuels ?? [];
            const activeRooms = reconQ.data?.activeEscrowRooms ?? [];
            const roomByDuelId = new Map(
              activeRooms
                .filter((r): r is typeof r & { duelId: string } => Boolean(r.duelId))
                .map((r) => [r.duelId, r]),
            );
            return (
              <>
                {stuck.length > 0 && (
                  <Card
                    title={
                      <span className="inline-flex items-center gap-2">
                        <AlertTriangle size={16} className="text-red-600" />
                        Stuck Paid Duels ({stuck.length})
                      </span>
                    }
                    actions={<Badge tone="red">Active &gt; 10 min</Badge>}
                  >
                    <p className="mb-3 text-xs text-gray-600">
                      These paid duels have remained ACTIVE for over 10 minutes. Inspect them in Paid Duels or cancel &amp; refund the linked escrow room.
                    </p>
                    <Table head={['Duel ID', 'Mode', 'Status', 'Started', 'Linked Room', 'Actions']}>
                      {stuck.map((d) => {
                        const room = roomByDuelId.get(d.id);
                        return (
                          <tr key={d.id}>
                            <td className="px-4 py-2 font-mono text-xs">{d.id}</td>
                            <td className="px-4 py-2 text-xs">{d.mode}</td>
                            <td className="px-4 py-2 text-xs"><Badge tone="red">{d.status}</Badge></td>
                            <td className="px-4 py-2 text-xs">{fmtDate(d.startedAt)}</td>
                            <td className="px-4 py-2 text-xs">
                              {room ? (
                                <span>
                                  <b>{room.offer.titleEn}</b> · Room #{room.seq}
                                </span>
                              ) : (
                                <span className="text-gray-400">No active room linked</span>
                              )}
                            </td>
                            <td className="px-4 py-2 text-xs">
                              <div className="flex flex-wrap items-center gap-2">
                                <Link
                                  to="/duels"
                                  className="inline-flex items-center rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-semibold text-ink hover:bg-gray-50"
                                >
                                  Inspect
                                </Link>
                                {room && can('tournament.write') && (
                                  <Button
                                    size="sm"
                                    variant="danger"
                                    disabled={cancelEscrowRoom.isPending}
                                    className="min-h-8 px-2.5 py-1 text-xs"
                                    onClick={() => {
                                      if (window.confirm(`Cancel Room #${room.seq} (${room.offer.titleEn}) and refund all entries?`)) {
                                        cancelEscrowRoom.mutate(room.id);
                                      }
                                    }}
                                  >
                                    Cancel &amp; refund
                                  </Button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </Table>
                  </Card>
                )}
                <Card title="Ledger Balances Overview">
                  {!reconQ.data?.ledgerBalances?.length ? (
                    <Empty>No ledger transactions posted yet.</Empty>
                  ) : (
                    <Table head={['Account', 'Debits', 'Credits', 'Net Credit Balance']}>
                      {reconQ.data.ledgerBalances.map((b) => (
                        <tr key={b.account}>
                          <td className="px-4 py-2 font-mono text-xs">{b.account}</td>
                          <td className="px-4 py-2 font-mono text-xs">{formatRupees(b.debitPaise)}</td>
                          <td className="px-4 py-2 font-mono text-xs">{formatRupees(b.creditPaise)}</td>
                          <td className="px-4 py-2 font-mono text-xs font-bold">{formatRupees(b.netCreditPaise)}</td>
                        </tr>
                      ))}
                    </Table>
                  )}
                </Card>
                <Card title="Active Escrow Rooms">
                  {!activeRooms.length ? (
                    <Empty>Zero rooms currently holding active coin escrow.</Empty>
                  ) : (
                    <Table head={['Offer', 'Room', 'Status', 'Entry', 'Prize', 'Actions']}>
                      {activeRooms.map((r) => (
                        <tr key={r.id}>
                          <td className="px-4 py-2 text-xs">{r.offer.titleEn}</td>
                          <td className="px-4 py-2 text-xs tabular-nums">#{r.seq}</td>
                          <td className="px-4 py-2 text-xs"><Badge tone="blue">{r.status}</Badge></td>
                          <td className="px-4 py-2 text-xs tabular-nums">{r.entryCoins}</td>
                          <td className="px-4 py-2 text-xs tabular-nums">{r.prizeCoins}</td>
                          <td className="px-4 py-2 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                to="/duels"
                                className="inline-flex items-center rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-semibold text-ink hover:bg-gray-50"
                              >
                                Inspect
                              </Link>
                              {can('tournament.write') && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={cancelEscrowRoom.isPending}
                                  className="min-h-8 px-2 py-1 text-xs text-red-700"
                                  onClick={() => {
                                    if (window.confirm(`Cancel Room #${r.seq} (${r.offer.titleEn}) and refund held entries?`)) {
                                      cancelEscrowRoom.mutate(r.id);
                                    }
                                  }}
                                >
                                  Cancel &amp; refund
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </Table>
                  )}
                </Card>
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
}
