import { AudiencePicker, eligibilityFromApi, eligibilityToApi, type EligibilityForm } from '../components/AudiencePicker';
import { ProctorOptionsEditor } from '../components/ProctorOptions';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DUEL_TEAM_SIZES,
  TEAM_SIZE_PLAYERS,
  formatRupees,
  playersToTeamSize,
  prizePoolFromTiers,
  TOURNAMENT_TRANSITIONS,
  tournamentSchema,
  winnerCountFromTiers,
  type DuelTeamSize,
  type PrizeTier,
  type TournamentRoomDto,
  type TournamentSlotDto,
  type TournamentStatus,
  PROCTOR_MODE_INFO,
  type ProctorOptions,
  type ProctorMode,
} from '@testwise/shared';
import { ArrowLeft, Clock, Copy, Plus, RefreshCw, Save, Trash2, Trophy, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  Badge,
  Button,
  Card,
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
  statusTone,
  Textarea,
  Toggle,
  toLocalInput,
} from '../components/ui';
import { api, ApiError, can } from '../lib/api';
import { useTaxonomy } from '../lib/hooks';

type Form = {
  slug: string; titleEn: string; titleHi: string; descriptionEn: string; descriptionHi: string;
  rulesEn: string; rulesHi: string; scoringEn: string; scoringHi: string; refundPolicyEn: string; refundPolicyHi: string;
  examId: string; subjectId: string; chapterId: string; topicId: string; testId: string;
  eventCategory: 'STANDARD' | 'DAILY_SUBJECT' | 'WEEKLY_CHAMPIONSHIP' | 'MONTHLY_OLYMPIAD' | 'NATIONAL_MOCK' | 'COLLEGE_CHAMPIONSHIP' | 'INSTITUTION' | 'TEAM' | 'SEASON_FINAL';
  institutionName: string;
  isTeamEvent: boolean;
  teamSize: '' | DuelTeamSize;
  maxTeamSize: string;
  roomCount: string;
  refundOnTie: boolean;
  format: 'MASS' | 'KNOCKOUT' | 'LEAGUE' | 'DUEL'; entryMode: 'FREE' | 'PAID';
  entryFeeRupees: string; platformFeePercent: string;
  rewardType: 'NONE' | 'CASH' | 'VOUCHER' | 'SCHOLARSHIP' | 'MERCHANDISE' | 'MIXED'; fundingSource: 'PLATFORM' | 'SPONSOR' | 'ENTRY_FEES';
  sponsorName: string; prizeTiers: PrizeTier[]; maxParticipants: string; minParticipants: string;
  registrationOpensAt: string; registrationClosesAt: string; startsAt: string; endsAt: string;
  durationMinutes: string; questionCount: string;
  eligibility: EligibilityForm & { requiresVerifiedEmail: boolean };
  bannerColor: string; featured: boolean; proctorMode: ProctorMode; proctorOptions: ProctorOptions;
};

const PRESETS_STORAGE_KEY = 'tw_tournament_presets';

type PresetExcludedKeys =
  | 'slug'
  | 'titleEn'
  | 'titleHi'
  | 'registrationOpensAt'
  | 'registrationClosesAt'
  | 'startsAt'
  | 'endsAt';

interface TournamentPreset {
  id: string;
  name: string;
  savedAt: string;
  data: Omit<Form, PresetExcludedKeys>;
}

function readPresets(): TournamentPreset[] {
  try {
    const raw = localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TournamentPreset[]) : [];
  } catch {
    return [];
  }
}

function writePresets(presets: TournamentPreset[]) {
  try {
    localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    /* localStorage unavailable */
  }
}

const inDays = (d: number, h: number) => {
  const x = new Date(Date.now() + d * 86_400_000);
  x.setHours(h, 0, 0, 0);
  return toLocalInput(x.toISOString());
};

const blank: Form = {
  slug: '', titleEn: '', titleHi: '', descriptionEn: '', descriptionHi: '', rulesEn: '', rulesHi: '', scoringEn: '', scoringHi: '',
  refundPolicyEn: '', refundPolicyHi: '', examId: '', subjectId: '', chapterId: '', topicId: '', testId: '',
  eventCategory: 'STANDARD', institutionName: '',
  isTeamEvent: false, teamSize: '', maxTeamSize: '', roomCount: '1', refundOnTie: false,
  format: 'MASS', entryMode: 'FREE', entryFeeRupees: '0',
  platformFeePercent: '0', rewardType: 'SCHOLARSHIP', fundingSource: 'PLATFORM', sponsorName: '',
  prizeTiers: [{ fromRank: 1, toRank: 1, amountPaise: 0, rewardEn: '', rewardHi: '' }],
  maxParticipants: '1000', minParticipants: '10',
  registrationOpensAt: inDays(1, 10), registrationClosesAt: inDays(6, 17), startsAt: inDays(6, 18), endsAt: inDays(6, 20),
  durationMinutes: '60', questionCount: '50',
  eligibility: { audience: [], classLevels: [], examIds: [], minAge: '', maxAge: '', requiresVerifiedEmail: false },
  bannerColor: '#1E3A8A', featured: false, proctorMode: 'OFF', proctorOptions: {},
};

const s = (v: unknown) => (v == null ? '' : String(v));

function parseTeamSizeFromApi(t: Record<string, unknown>): '' | DuelTeamSize {
  if (t.teamSize === '1vs1' || t.teamSize === '2vs2' || t.teamSize === '3vs3' || t.teamSize === '4vs4') {
    return t.teamSize;
  }
  if (typeof t.teamSize === 'number') {
    if (t.teamSize >= 2 && t.teamSize <= 4) return playersToTeamSize(t.teamSize);
    if (t.teamSize === 1 && (Boolean(t.isTeamEvent) || t.format === 'DUEL')) {
      return '1vs1';
    }
  }
  return '';
}

function fromApi(t: Record<string, unknown>): Form {
  const el = (t.eligibility ?? {}) as Record<string, unknown>;
  return {
    slug: s(t.slug), titleEn: s(t.titleEn), titleHi: s(t.titleHi), descriptionEn: s(t.descriptionEn), descriptionHi: s(t.descriptionHi),
    rulesEn: s(t.rulesEn), rulesHi: s(t.rulesHi), scoringEn: s(t.scoringEn), scoringHi: s(t.scoringHi),
    refundPolicyEn: s(t.refundPolicyEn), refundPolicyHi: s(t.refundPolicyHi), examId: s(t.examId), subjectId: s(t.subjectId),
    chapterId: s(t.chapterId), topicId: s(t.topicId),
    eventCategory: (s(t.eventCategory) || 'STANDARD') as Form['eventCategory'],
    institutionName: s(t.institutionName),
    isTeamEvent: Boolean(t.isTeamEvent),
    teamSize: parseTeamSizeFromApi(t),
    maxTeamSize: t.maxTeamSize == null ? '' : String(t.maxTeamSize),
    roomCount: t.roomCount == null ? '1' : String(t.roomCount),
    refundOnTie: Boolean(t.refundOnTie),
    testId: s(t.testId),
    format: t.format as Form['format'], entryMode: t.entryMode as Form['entryMode'], entryFeeRupees: String(Number(t.entryFeePaise) / 100),
    platformFeePercent: s(t.platformFeePercent), rewardType: t.rewardType as Form['rewardType'], fundingSource: t.fundingSource as Form['fundingSource'],
    sponsorName: s(t.sponsorName), prizeTiers: (t.prizeTiers as PrizeTier[]) ?? [], maxParticipants: s(t.maxParticipants), minParticipants: s(t.minParticipants),
    registrationOpensAt: toLocalInput(t.registrationOpensAt as string), registrationClosesAt: toLocalInput(t.registrationClosesAt as string),
    startsAt: toLocalInput(t.startsAt as string), endsAt: toLocalInput(t.endsAt as string), durationMinutes: s(t.durationMinutes), questionCount: s(t.questionCount),
    eligibility: { ...eligibilityFromApi(el), requiresVerifiedEmail: !!el.requiresVerifiedEmail },
    bannerColor: s(t.bannerColor) || '#1E3A8A', featured: !!t.featured, proctorMode: (t.proctorMode as ProctorMode) ?? 'OFF', proctorOptions: (t.proctorOptions as ProctorOptions) ?? {},
  };
}

function toPayload(f: Form) {
  const t = (v: string) => v.trim() || null;
  const maxTeamNum = f.maxTeamSize.trim() ? Math.round(Number(f.maxTeamSize)) : null;
  const roomNum = Math.max(1, Math.min(200, Math.round(Number(f.roomCount) || 1)));
  return {
    slug: f.slug, titleEn: f.titleEn, titleHi: t(f.titleHi), descriptionEn: t(f.descriptionEn), descriptionHi: t(f.descriptionHi),
    rulesEn: t(f.rulesEn), rulesHi: t(f.rulesHi), scoringEn: t(f.scoringEn), scoringHi: t(f.scoringHi),
    refundPolicyEn: t(f.refundPolicyEn), refundPolicyHi: t(f.refundPolicyHi), examId: f.examId || null, subjectId: f.subjectId || null,
    chapterId: f.chapterId || null, topicId: f.topicId || null,
    eventCategory: f.eventCategory,
    institutionName: t(f.institutionName),
    isTeamEvent: f.isTeamEvent,
    teamSize: f.teamSize || null,
    maxTeamSize: maxTeamNum !== null && Number.isFinite(maxTeamNum) ? maxTeamNum : null,
    roomCount: roomNum,
    refundOnTie: f.refundOnTie,
    testId: f.testId || null,
    format: f.format, entryMode: f.entryMode, entryFeePaise: f.entryMode === 'FREE' ? 0 : Math.round(Number(f.entryFeeRupees) * 100),
    platformFeePercent: Number(f.platformFeePercent) || 0, rewardType: f.rewardType, fundingSource: f.fundingSource, sponsorName: t(f.sponsorName),
    prizeTiers: f.prizeTiers.map((p) => ({ ...p, rewardEn: p.rewardEn || null, rewardHi: p.rewardHi || null })),
    maxParticipants: Number(f.maxParticipants), minParticipants: Number(f.minParticipants),
    registrationOpensAt: fromLocalInput(f.registrationOpensAt), registrationClosesAt: fromLocalInput(f.registrationClosesAt),
    startsAt: fromLocalInput(f.startsAt), endsAt: fromLocalInput(f.endsAt), durationMinutes: Number(f.durationMinutes), questionCount: Number(f.questionCount),
    eligibility: { ...eligibilityToApi(f.eligibility), requiresVerifiedEmail: f.eligibility.requiresVerifiedEmail },
    bannerColor: f.bannerColor, featured: f.featured, proctorMode: f.proctorMode, proctorOptions: f.proctorOptions,
  };
}

const slugify = (v: string) => v.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);

const ACTION_LABEL: Partial<Record<TournamentStatus, string>> = {
  SCHEDULED: 'Publish (schedule)', REG_OPEN: 'Open registration now', REG_CLOSED: 'Close registration', DRAFT: 'Unpublish to draft',
  LIVE: 'Go live', IN_REVIEW: 'End & start review', FINAL: 'Finalise results', REWARDS_APPROVED: 'Approve rewards', CLOSED: 'Close', CANCELLED: 'Cancel tournament',
};

const ROOM_STATUS_TONE: Record<TournamentRoomDto['status'], 'gray' | 'blue' | 'amber' | 'green' | 'red'> = {
  OPEN: 'gray',
  READY: 'amber',
  LIVE: 'blue',
  COMPLETED: 'green',
  CANCELLED: 'red',
};

export function TournamentEditorPage() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: tax } = useTaxonomy(can('content.read'));
  const testsQ = useQuery({ queryKey: ['tests', 'PUBLISHED', '', ''], queryFn: () => api<{ id: string; titleEn: string; kind: string; durationMinutes: number; _count: { questions: number } }[]>('/v1/admin/tests?status=PUBLISHED'), enabled: can('content.read') });
  const [f, setF] = useState<Form>(blank);
  const [errors, setErrors] = useState<string[]>([]);
  const [changeModal, setChangeModal] = useState<string[] | null>(null);
  const [summary, setSummary] = useState({ en: '', hi: '' });
  const [cancelModal, setCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelRoomModal, setCancelRoomModal] = useState<TournamentRoomDto | null>(null);
  const [cancelRoomReason, setCancelRoomReason] = useState('');

  // Client-side Presets
  const [presets, setPresets] = useState<TournamentPreset[]>(() => readPresets());
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [isSavingPreset, setIsSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [presetNotice, setPresetNotice] = useState('');

  const writable = can('tournament.write');

  const { data: t, error: loadError, isLoading, refetch } = useQuery({
    queryKey: ['tournament', id],
    queryFn: () => api<Record<string, unknown> & { status: TournamentStatus; participantCount: number; publishedAt: string | null; ruleChanges: { id: string; summaryEn: string; createdAt: string }[]; cancelledReason: string | null }>(`/v1/admin/tournaments/${id}`),
    enabled: !isNew,
  });

  const roomsQ = useQuery({
    queryKey: ['tournament-rooms', id],
    queryFn: () => api<TournamentRoomDto[]>(`/v1/admin/tournaments/${id}/rooms`),
    enabled: !isNew && !!id,
    refetchInterval: t && ['REG_OPEN', 'REG_CLOSED', 'LIVE'].includes(t.status) ? 15_000 : false,
  });

  useEffect(() => {
    if (isNew) {
      setF(blank);
      return;
    }
    if (t) setF(fromApi(t));
  }, [t, isNew]);

  const save = useMutation({
    mutationFn: (change?: { summaryEn: string; summaryHi: string | null }) =>
      isNew
        ? api<{ id: string }>('/v1/admin/tournaments', { method: 'POST', json: toPayload(f) })
        : api<{ id: string }>(`/v1/admin/tournaments/${id}`, { method: 'PUT', json: { tournament: toPayload(f), change: change ?? {} } }),
    onSuccess: (r) => {
      setChangeModal(null);
      setSummary({ en: '', hi: '' });
      void qc.invalidateQueries({ queryKey: ['tournaments'] });
      void qc.invalidateQueries({ queryKey: ['tournament', r.id] });
      void qc.invalidateQueries({ queryKey: ['tournament-rooms', r.id] });
      if (isNew) navigate(`/tournaments/${r.id}`, { replace: true });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.body?.changedFields) setChangeModal(e.body.changedFields);
    },
  });

  const transition = useMutation({
    mutationFn: (body: { to: TournamentStatus; reason?: string }) => api(`/v1/admin/tournaments/${id}/transition`, { method: 'POST', json: body }),
    onSuccess: () => {
      setCancelModal(false);
      setCancelReason('');
      void qc.invalidateQueries({ queryKey: ['tournament', id] });
      void qc.invalidateQueries({ queryKey: ['tournaments'] });
      void qc.invalidateQueries({ queryKey: ['tournament-rooms', id] });
    },
  });

  const cancelRoom = useMutation({
    mutationFn: ({ roomId, reason }: { roomId: string; reason: string }) =>
      api(`/v1/admin/tournaments/${id}/rooms/${roomId}/cancel`, {
        method: 'POST',
        json: { reason: reason.trim() || 'Cancelled by admin' },
      }),
    onSuccess: () => {
      setCancelRoomModal(null);
      setCancelRoomReason('');
      void qc.invalidateQueries({ queryKey: ['tournament-rooms', id] });
      void qc.invalidateQueries({ queryKey: ['tournament', id] });
    },
  });

  const duplicate = useMutation({
    mutationFn: () => api<{ id: string }>(`/v1/admin/tournaments/${id}/duplicate`, { method: 'POST' }),
    onSuccess: (r) => navigate(`/tournaments/${r.id}`),
  });

  const remove = useMutation({
    mutationFn: () => api(`/v1/admin/tournaments/${id}`, { method: 'DELETE' }),
    onSuccess: () => navigate('/tournaments'),
  });

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));
  const locked = !!t && !['DRAFT', 'SCHEDULED', 'REG_OPEN', 'REG_CLOSED'].includes(t.status);

  function savePreset() {
    const trimmed = presetName.trim();
    if (!trimmed) return;
    const {
      slug: _sl,
      titleEn: _te,
      titleHi: _th,
      registrationOpensAt: _ro,
      registrationClosesAt: _rc,
      startsAt: _sa,
      endsAt: _ea,
      ...presetData
    } = f;
    const next: TournamentPreset = {
      id: String(Date.now()),
      name: trimmed,
      savedAt: new Date().toISOString(),
      data: presetData,
    };
    const updated = [...presets, next];
    setPresets(updated);
    writePresets(updated);
    setSelectedPresetId(next.id);
    setPresetName('');
    setIsSavingPreset(false);
    setPresetNotice(`Saved preset "${trimmed}".`);
  }

  function loadPreset(presetId: string) {
    setSelectedPresetId(presetId);
    const found = presets.find((p) => p.id === presetId);
    if (!found || locked || !writable) return;
    setF((prev) => ({
      ...found.data,
      slug: prev.slug,
      titleEn: prev.titleEn,
      titleHi: prev.titleHi,
      registrationOpensAt: prev.registrationOpensAt,
      registrationClosesAt: prev.registrationClosesAt,
      startsAt: prev.startsAt,
      endsAt: prev.endsAt,
    }));
    setPresetNotice(`Loaded preset "${found.name}" (kept current title, slug & schedule).`);
  }

  function deletePreset(presetId: string) {
    const found = presets.find((p) => p.id === presetId);
    const updated = presets.filter((p) => p.id !== presetId);
    setPresets(updated);
    writePresets(updated);
    if (selectedPresetId === presetId) setSelectedPresetId('');
    if (found) setPresetNotice(`Deleted preset "${found.name}".`);
  }

  function submit() {
    save.reset();
    const parsed = tournamentSchema.safeParse(toPayload(f));
    if (!parsed.success) {
      setErrors(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
      return;
    }
    setErrors([]);
    save.mutate(undefined);
  }

  const tiers = f.prizeTiers;
  const pool = prizePoolFromTiers(tiers);
  const winners = winnerCountFromTiers(tiers);
  const feeNum = Number(f.entryFeeRupees);
  const fee = f.entryMode === 'PAID' && Number.isFinite(feeNum) ? Math.round(feeNum * 100) : 0;

  if (!isNew && (loadError || isLoading)) {
    return (
      <>
        <Link to="/tournaments" className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm text-gray-500 hover:text-ink"><ArrowLeft size={14} /> Tournaments</Link>
        <PageHeader title="Tournament" />
        {loadError ? <ErrorBox error={loadError} /> : <p role="status" className="text-sm text-gray-500">Loading tournament…</p>}
        {loadError && <Button className="mt-3" variant="secondary" onClick={() => void refetch()}>Try again</Button>}
      </>
    );
  }

  return (
    <>
      <Link to="/tournaments" className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm text-gray-500 hover:text-ink"><ArrowLeft size={14} /> Tournaments</Link>
      <PageHeader
        title={isNew ? 'New tournament' : f.titleEn || 'Tournament'}
        subtitle={t ? `${t.participantCount} registered · ${t.publishedAt ? `published ${fmtDate(t.publishedAt)}` : 'not published'}` : 'Saved as a draft. Publish when ready.'}
        actions={t && (
          <>
            <Badge tone={statusTone(t.status)}>{t.status.replace('_', ' ')}</Badge>
            <Link to={`/tournaments/${t.id as string}/results`} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-semibold text-ink hover:bg-gray-50"><Trophy size={14} /> Results</Link>
            {writable && <Button variant="secondary" size="sm" disabled={duplicate.isPending} onClick={() => duplicate.mutate()}><Copy size={14} /> Duplicate</Button>}
          </>
        )}
      />
      <ErrorBox error={duplicate.error ?? remove.error} />
      {t?.cancelledReason && <div className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700"><b>Cancelled:</b> {t.cancelledReason}</div>}
      {locked && <div className="mb-4 rounded-xl bg-gray-100 p-3 text-sm text-gray-600">This tournament is {t?.status.replace('_', ' ')} and can no longer be edited.</div>}

      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-6">
          {/* Client-side Presets Bar */}
          <Card
            title="Configuration Presets"
            actions={
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setIsSavingPreset((v) => !v);
                  setPresetNotice('');
                }}
              >
                <Save size={14} /> {isSavingPreset ? 'Cancel Save' : 'Save Current'}
              </Button>
            }
          >
            {isSavingPreset ? (
              <div className="flex flex-wrap gap-2">
                <Input
                  aria-label="Tournament preset name"
                  placeholder="e.g. Weekend 2vs2 Arena Championship"
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  className="flex-1"
                />
                <Button type="button" size="sm" disabled={!presetName.trim()} onClick={savePreset}>
                  Save Preset
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  aria-label="Load tournament preset"
                  disabled={locked || !writable}
                  value={selectedPresetId}
                  onChange={(e) => loadPreset(e.target.value)}
                  className="flex-1"
                >
                  <option value="">
                    {presets.length ? 'Load a saved tournament preset…' : 'No tournament presets saved yet'}
                  </option>
                  {presets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.data.format}{p.data.teamSize ? ` · ${p.data.teamSize}` : ''}{Number(p.data.roomCount) > 1 ? ` · ${p.data.roomCount} rooms` : ''})
                    </option>
                  ))}
                </Select>
                {selectedPresetId && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label="Delete selected preset"
                    className="text-red-600"
                    onClick={() => deletePreset(selectedPresetId)}
                  >
                    <Trash2 size={15} />
                  </Button>
                )}
              </div>
            )}
            {presetNotice && <p role="status" className="mt-2 text-xs font-semibold text-emerald-700">{presetNotice}</p>}
          </Card>

          <fieldset disabled={locked || !writable} className="min-w-0 space-y-6">
            <Card title="Basics">
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Title (English)"><Input value={f.titleEn} onChange={(e) => setF((p) => ({ ...p, titleEn: e.target.value, slug: isNew ? slugify(e.target.value) : p.slug }))} /></Field>
                <Field label="शीर्षक (Hindi)"><Input className="hindi" value={f.titleHi} onChange={(e) => set('titleHi', e.target.value)} /></Field>
                <Field label="Slug" hint="Public link; cannot change after publishing"><Input disabled={Boolean(t?.publishedAt)} value={f.slug} onChange={(e) => set('slug', e.target.value)} /></Field>
                <Field label="Format">
                  <Select value={f.format} onChange={(e) => set('format', e.target.value as Form['format'])}>
                    <option value="MASS">Mass Test War</option><option value="KNOCKOUT">Knockout</option><option value="LEAGUE">League</option><option value="DUEL">Duel series</option>
                  </Select>
                </Field>
                <Field label="Exam">
                  <Select value={f.examId} onChange={(e) => set('examId', e.target.value)}>
                    <option value="">All / none</option>
                    {tax?.exams.map((e) => <option key={e.id} value={e.id}>{e.nameEn}</option>)}
                  </Select>
                </Field>
                <Field label="Subject (optional)">
                  <Select value={f.subjectId} onChange={(e) => setF((p) => ({ ...p, subjectId: e.target.value, chapterId: '', topicId: '' }))}>
                    <option value="">Mixed</option>
                    {tax?.subjects.map((s) => <option key={s.id} value={s.id}>{s.nameEn}</option>)}
                  </Select>
                </Field>
                <Field label="Event Category">
                  <Select value={f.eventCategory} onChange={(e) => set('eventCategory', e.target.value as Form['eventCategory'])}>
                    <option value="STANDARD">Standard Event</option>
                    <option value="DAILY_SUBJECT">Daily Subject Competition</option>
                    <option value="WEEKLY_CHAMPIONSHIP">Weekly Championship</option>
                    <option value="MONTHLY_OLYMPIAD">Monthly Olympiad</option>
                    <option value="NATIONAL_MOCK">National Mock Test</option>
                    <option value="COLLEGE_CHAMPIONSHIP">College Championship</option>
                    <option value="INSTITUTION">Institution Hosted</option>
                    <option value="TEAM">Team Competition</option>
                    <option value="SEASON_FINAL">Seasonal Final</option>
                  </Select>
                </Field>
                <Field label="Institution Name (optional)">
                  <Input value={f.institutionName} onChange={(e) => set('institutionName', e.target.value)} placeholder="e.g. Delhi University" />
                </Field>
                <Field label="Test paper" hint="Published tests only. Required before going live. Students get this paper with the timer below." className="md:col-span-2">
                  <Select value={f.testId} onChange={(e) => {
                    const test = testsQ.data?.find((x) => x.id === e.target.value);
                    setF((p) => ({ ...p, testId: e.target.value, ...(test && { durationMinutes: String(test.durationMinutes), questionCount: String(test._count.questions) }) }));
                  }}>
                    <option value="">— Not attached yet —</option>
                    {testsQ.data?.map((x) => <option key={x.id} value={x.id}>{x.titleEn} · {x._count.questions} Qs · {x.durationMinutes} min ({x.kind})</option>)}
                  </Select>
                </Field>
                <Field label="Description (English)"><Textarea value={f.descriptionEn} onChange={(e) => set('descriptionEn', e.target.value)} /></Field>
                <Field label="विवरण (Hindi)"><Textarea className="hindi" value={f.descriptionHi} onChange={(e) => set('descriptionHi', e.target.value)} /></Field>
              </div>
            </Card>

            <Card title="Teams, Rooms &amp; Tie Policy">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-6">
                  <Toggle
                    checked={f.isTeamEvent}
                    onChange={(v) => set('isTeamEvent', v)}
                    label="Team Event (Side A vs Side B / Squads)"
                  />
                  <Toggle
                    checked={f.refundOnTie}
                    onChange={(v) => set('refundOnTie', v)}
                    label="Auto-refund entry fees if top contestants tie with the same score"
                  />
                </div>

                <div>
                  <p className="mb-1.5 text-xs font-semibold text-gray-600">Team Size (Room Seat Mode)</p>
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tournament team size">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={f.teamSize === ''}
                      onClick={() => setF((previous) => ({ ...previous, teamSize: '', isTeamEvent: false, maxTeamSize: '' }))}
                      className={`min-h-10 rounded-xl border px-3 py-1.5 text-xs font-bold ${
                        f.teamSize === '' ? 'border-brand-500 bg-brand-50 text-ink' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                      }`}
                    >
                      Standard (Individual)
                    </button>
                    {DUEL_TEAM_SIZES.map((size) => {
                      const perSide = TEAM_SIZE_PLAYERS[size];
                      const active = f.teamSize === size;
                      return (
                        <button
                          key={size}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() =>
                            setF((p) => ({
                              ...p,
                              teamSize: size,
                              isTeamEvent: size !== '1vs1' || p.format !== 'DUEL',
                              maxTeamSize: p.maxTeamSize.trim() ? p.maxTeamSize : String(perSide),
                            }))
                          }
                          className={`min-h-10 rounded-xl border px-3 py-1.5 text-xs font-bold ${
                            active ? 'border-brand-500 bg-brand-50 text-ink' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                          }`}
                        >
                          {size} ({perSide * 2} seats)
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="Max team size (optional, 1–20)" hint="Maximum players allowed per team/squad">
                    <DraftNumberInput
                      integer
                      min={1}
                      max={20}
                      allowEmpty
                      placeholder="e.g. 2 or 4"
                      value={f.maxTeamSize.trim() ? Number(f.maxTeamSize) : null}
                      onCommit={(n) => set('maxTeamSize', n ? String(n) : '')}
                    />
                  </Field>
                  <Field label="Room count (1–200)" hint="Multi-room heats/brackets created for slot booking">
                    <DraftNumberInput
                      integer
                      min={1}
                      max={200}
                      emptyValue={1}
                      value={Number(f.roomCount) || 1}
                      onCommit={(n) => set('roomCount', String(Math.max(1, Math.min(200, n))))}
                    />
                  </Field>
                </div>
              </div>
            </Card>

            <Card title="Schedule & capacity">
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                <Field label="Registration opens"><Input type="datetime-local" value={f.registrationOpensAt} onChange={(e) => set('registrationOpensAt', e.target.value)} /></Field>
                <Field label="Registration closes"><Input type="datetime-local" value={f.registrationClosesAt} onChange={(e) => set('registrationClosesAt', e.target.value)} /></Field>
                <Field label="Test window starts"><Input type="datetime-local" value={f.startsAt} onChange={(e) => set('startsAt', e.target.value)} /></Field>
                <Field label="Test window ends"><Input type="datetime-local" value={f.endsAt} onChange={(e) => set('endsAt', e.target.value)} /></Field>
                <Field label="Duration (minutes)"><Input type="number" min={1} value={f.durationMinutes} onChange={(e) => set('durationMinutes', e.target.value)} /></Field>
                <Field label="Questions"><Input type="number" min={1} value={f.questionCount} onChange={(e) => set('questionCount', e.target.value)} /></Field>
                <Field label="Max participants" hint={f.teamSize || f.isTeamEvent || f.format === 'DUEL' ? `Set to ${2 * (f.teamSize ? TEAM_SIZE_PLAYERS[f.teamSize] : f.isTeamEvent ? Math.min(4, Number(f.maxTeamSize) || 2) : 1) * (Number(f.roomCount) || 1)} to match the number of room seats` : undefined}><Input type="number" min={2} value={f.maxParticipants} onChange={(e) => set('maxParticipants', e.target.value)} /></Field>
                <Field label="Min participants" hint="Below this the event is cancelled"><Input type="number" min={1} value={f.minParticipants} onChange={(e) => set('minParticipants', e.target.value)} /></Field>
              </div>
            </Card>

            <Card title="Entry & rewards">
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                <Field label="Entry">
                  <Select value={f.entryMode} onChange={(e) => setF((p) => ({ ...p, entryMode: e.target.value as Form['entryMode'], entryFeeRupees: e.target.value === 'FREE' ? '0' : p.entryFeeRupees }))}>
                    <option value="FREE">Free</option><option value="PAID">Paid</option>
                  </Select>
                </Field>
                <Field label="Entry fee (₹)"><Input type="number" min={0} step="1" disabled={f.entryMode === 'FREE'} value={f.entryFeeRupees} onChange={(e) => set('entryFeeRupees', e.target.value)} /></Field>
                <Field label="Platform fee %"><Input type="number" min={0} max={100} value={f.platformFeePercent} onChange={(e) => set('platformFeePercent', e.target.value)} /></Field>
                <Field label="Reward type">
                  <Select value={f.rewardType} onChange={(e) => set('rewardType', e.target.value as Form['rewardType'])}>
                    {['NONE', 'SCHOLARSHIP', 'VOUCHER', 'MERCHANDISE', 'CASH', 'MIXED'].map((r) => <option key={r}>{r}</option>)}
                  </Select>
                </Field>
                <Field label="Prizes funded by">
                  <Select value={f.fundingSource} onChange={(e) => set('fundingSource', e.target.value as Form['fundingSource'])}>
                    <option value="PLATFORM">Platform</option><option value="SPONSOR">Sponsor</option><option value="ENTRY_FEES">Entry fees</option>
                  </Select>
                </Field>
                <Field label="Sponsor name"><Input value={f.sponsorName} onChange={(e) => set('sponsorName', e.target.value)} /></Field>
              </div>
              <p className="mt-2 text-xs text-gray-500">Paid entry, cash prizes and entry-funded prizes stay blocked at publish time until enabled in Settings → Money model.</p>

              <h3 className="mb-2 mt-6 text-sm font-bold">Prize table</h3>
              <div className="space-y-2">
                {tiers.map((p, i) => (
                  <div key={i} className="grid min-w-0 gap-3 rounded-xl border border-gray-100 p-3 sm:grid-cols-2">
                    <Field label="From rank" className="min-w-0"><DraftNumberInput integer min={1} emptyValue={1} value={p.fromRank} ariaLabel={`Tier ${i + 1} from rank`} onCommit={(n) => set('prizeTiers', tiers.map((x, j) => (j === i ? { ...x, fromRank: n } : x)))} /></Field>
                    <Field label="To rank" className="min-w-0"><DraftNumberInput integer min={1} emptyValue={1} value={p.toRank} ariaLabel={`Tier ${i + 1} to rank`} onCommit={(n) => set('prizeTiers', tiers.map((x, j) => (j === i ? { ...x, toRank: n } : x)))} /></Field>
                    <div className="flex min-w-0 items-end gap-2">
                      <Field label="Cash each (₹)" className="min-w-0 flex-1"><DraftNumberInput min={0} emptyValue={0} value={p.amountPaise / 100} ariaLabel={`Tier ${i + 1} cash amount`} onCommit={(n) => set('prizeTiers', tiers.map((x, j) => (j === i ? { ...x, amountPaise: Math.round(n * 100) } : x)))} /></Field>
                      <button type="button" onClick={() => set('prizeTiers', tiers.filter((_, j) => j !== i))} className="mb-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 hover:text-red-600" aria-label="Remove tier"><Trash2 size={16} /></button>
                    </div>
                    <Field label="Reward (English)" className="min-w-0"><Input value={p.rewardEn ?? ''} onChange={(e) => set('prizeTiers', tiers.map((x, j) => (j === i ? { ...x, rewardEn: e.target.value } : x)))} placeholder="e.g. 6-month Pro pass" /></Field>
                    <Field label="पुरस्कार (Hindi)" className="min-w-0"><Input className="hindi" value={p.rewardHi ?? ''} onChange={(e) => set('prizeTiers', tiers.map((x, j) => (j === i ? { ...x, rewardHi: e.target.value } : x)))} /></Field>
                  </div>
                ))}
                <Button type="button" variant="secondary" size="sm" onClick={() => {
                  const last = tiers[tiers.length - 1];
                  const from = last ? last.toRank + 1 : 1;
                  set('prizeTiers', [...tiers, { fromRank: from, toRank: from, amountPaise: 0, rewardEn: '', rewardHi: '' }]);
                }}><Plus size={14} /> Add tier</Button>
              </div>
            </Card>

            <Card title="Who can join">
              <AudiencePicker value={f.eligibility} onChange={(v) => set('eligibility', { ...f.eligibility, ...v })} exams={tax?.exams ?? []} />
            </Card>

            <Card title="Rules, scoring & refunds (shown on the public transparency page)">
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Rules (English)"><Textarea rows={4} value={f.rulesEn} onChange={(e) => set('rulesEn', e.target.value)} /></Field>
                <Field label="नियम (Hindi)"><Textarea rows={4} className="hindi" value={f.rulesHi} onChange={(e) => set('rulesHi', e.target.value)} /></Field>
                <Field label="Scoring & tie-breaks (English)"><Textarea rows={3} value={f.scoringEn} onChange={(e) => set('scoringEn', e.target.value)} /></Field>
                <Field label="अंकन (Hindi)"><Textarea rows={3} className="hindi" value={f.scoringHi} onChange={(e) => set('scoringHi', e.target.value)} /></Field>
                <Field label="Cancellation & refunds (English)"><Textarea rows={3} value={f.refundPolicyEn} onChange={(e) => set('refundPolicyEn', e.target.value)} /></Field>
                <Field label="रद्दीकरण और रिफंड (Hindi)"><Textarea rows={3} className="hindi" value={f.refundPolicyHi} onChange={(e) => set('refundPolicyHi', e.target.value)} /></Field>
              </div>
            </Card>

            <Card title="Proctoring">
              <div className="grid gap-3 md:grid-cols-[260px_1fr]">
                <Field label="Proctoring mode">
                  <Select value={f.proctorMode} onChange={(e) => { set('proctorMode', e.target.value as ProctorMode); set('proctorOptions', {}); }}>
                    {(Object.keys(PROCTOR_MODE_INFO) as ProctorMode[]).map((m) => <option key={m} value={m}>{PROCTOR_MODE_INFO[m].labelEn}</option>)}
                  </Select>
                </Field>
                <div className="text-sm text-gray-600">
                  <p>{PROCTOR_MODE_INFO[f.proctorMode].descriptionEn}</p>
                  {f.entryMode === 'PAID' && f.rewardType !== 'NONE' && f.proctorMode !== 'LIVE' && <p className="mt-1 font-semibold text-amber-700">Recommended: Live proctoring for paid tournaments with rewards.</p>}
                  {(f.proctorMode === 'AI' || f.proctorMode === 'LIVE') && <p className="mt-1 text-xs text-gray-500">Students must use the mobile app, accept monitoring, pass the device check (no remote-access apps) and show their face before starting. Under-18s can’t register unless allowed in Settings → Proctoring. Thresholds and rules: Settings → Proctoring.</p>}
                </div>
              </div>
              <ProctorOptionsEditor mode={f.proctorMode} value={f.proctorOptions} onChange={(v) => set('proctorOptions', v)} />
            </Card>

            <Card title="Appearance">
              <div className="flex flex-wrap items-end gap-6">
                <Field label="Card colour"><Input type="color" value={f.bannerColor} onChange={(e) => set('bannerColor', e.target.value)} className="h-10 w-24 p-1" /></Field>
                <Toggle checked={f.featured} onChange={(v) => set('featured', v)} label="Feature on Home" />
              </div>
            </Card>

            {errors.length > 0 && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><ul className="list-disc pl-5">{errors.map((e) => <li key={e}>{e}</li>)}</ul></div>}
            {!changeModal && <ErrorBox error={save.error} />}
            {writable && !locked && <Button onClick={submit} disabled={save.isPending}>{save.isPending ? 'Saving…' : isNew ? 'Create draft' : 'Save changes'}</Button>}
          </fieldset>

          {/* Rooms & Slots Inspector for saved tournaments */}
          {!isNew && (
            <Card
              title={`Rooms & Slots${roomsQ.data ? ` (${roomsQ.data.length})` : ''}`}
              actions={
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => void roomsQ.refetch()}
                  disabled={roomsQ.isFetching}
                >
                  <RefreshCw size={13} className={roomsQ.isFetching ? 'animate-spin' : ''} /> Refresh
                </Button>
              }
            >
              <ErrorBox error={cancelRoom.error} />
              {roomsQ.error || roomsQ.isLoading ? (
                <QueryNotice
                  error={roomsQ.error}
                  onRetry={() => void roomsQ.refetch()}
                  loadingLabel="Loading tournament rooms…"
                />
              ) : !roomsQ.data?.length ? (
                <Empty>No rooms generated for this tournament yet.</Empty>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {roomsQ.data.map((room) => (
                    <TournamentRoomCard
                      key={room.id}
                      room={room}
                      writable={writable}
                      onRequestCancel={() => {
                        cancelRoom.reset();
                        setCancelRoomReason('');
                        setCancelRoomModal(room);
                      }}
                    />
                  ))}
                </div>
              )}
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card title="Summary">
            <dl className="space-y-2 text-sm">
              <Row k="Entry" v={f.entryMode === 'FREE' ? 'Free' : formatRupees(fee)} />
              <Row k="Winners" v={`${winners} rank${winners === 1 ? '' : 's'}`} />
              <Row k="Cash prize pool" v={formatRupees(pool)} />
              {f.entryMode === 'PAID' && <Row k="Collected if full" v={formatRupees(fee * Number(f.maxParticipants || 0))} />}
              <Row k="Funding" v={f.fundingSource.replace('_', ' ').toLowerCase()} />
              <Row k="Mode" v={f.isTeamEvent ? `Team${f.teamSize ? ` (${f.teamSize})` : ''}` : f.teamSize || 'Individual'} />
              <Row k="Rooms" v={String(Number(f.roomCount) || 1)} />
              <Row k="Tie policy" v={f.refundOnTie ? 'Auto-refund on tie' : 'Standard tie-break'} />
            </dl>
          </Card>

          {t && writable && (
            <Card title="Lifecycle">
              <p className="mb-3 text-xs text-gray-500">Registration opens and closes automatically at the scheduled times.</p>
              <div className="flex flex-col gap-2">
                {TOURNAMENT_TRANSITIONS[t.status].map((to) => (
                  <Button
                    key={to}
                    variant={to === 'CANCELLED' ? 'danger' : to === 'DRAFT' ? 'secondary' : 'primary'}
                    size="sm"
                    disabled={transition.isPending}
                    onClick={() => {
                      if (to === 'CANCELLED') {
                        setCancelReason('');
                        transition.reset();
                        setCancelModal(true);
                      } else transition.mutate({ to });
                    }}
                  >
                    {ACTION_LABEL[to] ?? to}
                  </Button>
                ))}
                {t.status === 'DRAFT' && <Button variant="ghost" size="sm" disabled={remove.isPending} className="text-red-700" onClick={() => window.confirm('Delete this draft?') && remove.mutate()}>Delete draft</Button>}
              </div>
              <div className="mt-3"><ErrorBox error={transition.error} /></div>
            </Card>
          )}

          {t && t.ruleChanges.length > 0 && (
            <Card title="Public rule-change history">
              <ul className="space-y-3 text-sm">
                {t.ruleChanges.map((r) => (
                  <li key={r.id}><p>{r.summaryEn}</p><p className="text-xs text-gray-400">{fmtDate(r.createdAt)}</p></li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>

      <Modal open={!!changeModal} onClose={() => { setChangeModal(null); save.reset(); }} title="Disclose this change">
        <p className="text-sm text-gray-600">This tournament is public. Students will see this note in the rule-change history.</p>
        <p className="mt-2 text-xs text-gray-500">Changed: {changeModal?.join(', ')}</p>
        <div className="mt-4 space-y-3">
          <Field label="What changed (English)"><Textarea value={summary.en} onChange={(e) => setSummary({ ...summary, en: e.target.value })} placeholder="e.g. Test window moved from 6 PM to 7 PM due to a server upgrade." /></Field>
          <Field label="क्या बदला (Hindi)"><Textarea className="hindi" value={summary.hi} onChange={(e) => setSummary({ ...summary, hi: e.target.value })} /></Field>
        </div>
        <div className="mt-4"><ErrorBox error={changeModal && save.error instanceof ApiError && !save.error.body?.changedFields ? save.error : null} /></div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" disabled={save.isPending} onClick={() => { setChangeModal(null); save.reset(); }}>Cancel</Button>
          <Button disabled={summary.en.trim().length < 3 || save.isPending} onClick={() => save.mutate({ summaryEn: summary.en, summaryHi: summary.hi || null })}>Save & publish note</Button>
        </div>
      </Modal>

      <Modal open={cancelModal} onClose={() => { setCancelModal(false); transition.reset(); }} title="Cancel tournament">
        <div className="space-y-4">
          <p className="text-sm text-gray-600">Students who registered will be notified and entry fees (if any) refunded according to your policy.</p>
          <Field label="Reason for cancellation (shown to students)">
            <Textarea rows={3} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="e.g. Scheduling conflict — new date will be announced shortly." />
          </Field>
          <ErrorBox error={transition.error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" disabled={transition.isPending} onClick={() => setCancelModal(false)}>Keep tournament</Button>
            <Button variant="danger" disabled={cancelReason.trim().length < 3 || transition.isPending} onClick={() => transition.mutate({ to: 'CANCELLED', reason: cancelReason.trim() })}>
              {transition.isPending ? 'Cancelling…' : 'Cancel tournament'}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!cancelRoomModal}
        onClose={() => {
          setCancelRoomModal(null);
          cancelRoom.reset();
        }}
        title={cancelRoomModal ? `Cancel Room #${cancelRoomModal.roomNumber} & refund` : 'Cancel room'}
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            All booked contestants in Room #{cancelRoomModal?.roomNumber} ({cancelRoomModal?.bookedCount ?? 0} booked) will have their slots released and entry fees refunded.
          </p>
          <Field label="Reason (optional)">
            <Textarea
              rows={3}
              value={cancelRoomReason}
              onChange={(e) => setCancelRoomReason(e.target.value)}
              placeholder="e.g. Insufficient opponents before start time."
            />
          </Field>
          <ErrorBox error={cancelRoom.error} />
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              disabled={cancelRoom.isPending}
              onClick={() => setCancelRoomModal(null)}
            >
              Keep room
            </Button>
            <Button
              variant="danger"
              disabled={cancelRoom.isPending}
              onClick={() =>
                cancelRoomModal &&
                cancelRoom.mutate({ roomId: cancelRoomModal.id, reason: cancelRoomReason })
              }
            >
              {cancelRoom.isPending ? 'Cancelling…' : 'Cancel room & refund'}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

function TournamentRoomCard({
  room,
  writable,
  onRequestCancel,
}: {
  room: TournamentRoomDto;
  writable: boolean;
  onRequestCancel: () => void;
}) {
  const slotsA = room.slots.filter((sl) => sl.side === 'A').sort((a, b) => a.slotNumber - b.slotNumber);
  const slotsB = room.slots.filter((sl) => sl.side === 'B').sort((a, b) => a.slotNumber - b.slotNumber);
  const unassignedSlots = room.slots.filter((sl) => sl.side !== 'A' && sl.side !== 'B').sort((a, b) => a.slotNumber - b.slotNumber);
  const canCancel = writable && ['OPEN', 'READY'].includes(room.status);

  return (
    <div className="flex flex-col justify-between rounded-xl border border-gray-200 bg-white p-3.5 text-xs shadow-sm">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <b className="text-sm tabular-nums">Room #{room.roomNumber}</b>
            {room.title && <span className="text-gray-500">· {room.title}</span>}
            <Badge tone="blue">{room.teamSize}</Badge>
          </div>
          <Badge tone={ROOM_STATUS_TONE[room.status] ?? 'gray'}>{room.status}</Badge>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500">
          <span className="inline-flex items-center gap-1">
            <Clock size={11} /> {fmtDate(room.startsAt)}
          </span>
          <span className="inline-flex items-center gap-1 font-semibold tabular-nums">
            <Users size={11} /> {room.bookedCount}/{room.maxPlayers} booked
          </span>
        </div>

        {(slotsA.length > 0 || slotsB.length > 0) && (
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                Team A ({room.sideACount}/{room.playersPerSide})
              </p>
              {slotsA.map((sl) => (
                <TournamentSlotPill key={sl.id} slot={sl} />
              ))}
            </div>
            <div className="space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700">
                Team B ({room.sideBCount}/{room.playersPerSide})
              </p>
              {slotsB.map((sl) => (
                <TournamentSlotPill key={sl.id} slot={sl} />
              ))}
            </div>
          </div>
        )}

        {unassignedSlots.length > 0 && (
          <div className="space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Slots</p>
            <div className="grid grid-cols-2 gap-1.5">
              {unassignedSlots.map((sl) => (
                <TournamentSlotPill key={sl.id} slot={sl} />
              ))}
            </div>
          </div>
        )}

        {room.winnerSide && (
          <div>
            {room.winnerSide === 'DRAW' ? (
              <Badge tone="amber">DRAW</Badge>
            ) : (
              <Badge tone="green">Winner: Team {room.winnerSide}</Badge>
            )}
          </div>
        )}

        {room.cancelReason && (
          <p className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
            {room.cancelReason}
          </p>
        )}
      </div>

      {canCancel && (
        <div className="mt-3 flex justify-end border-t border-gray-100 pt-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="min-h-8 px-2 py-1 text-xs text-red-700"
            onClick={onRequestCancel}
          >
            Cancel room &amp; refund
          </Button>
        </div>
      )}
    </div>
  );
}

function TournamentSlotPill({ slot }: { slot: TournamentSlotDto }) {
  const booked = slot.status === 'BOOKED' && (slot.displayName || slot.userId);
  if (!booked) {
    return (
      <div
        className={`rounded-lg border px-2 py-1 text-[11px] ${
          slot.status === 'CANCELLED'
            ? 'border-red-200 bg-red-50/50 text-red-600'
            : 'border-dashed border-gray-200 text-gray-400'
        }`}
      >
        #{slot.slotNumber} · {slot.status === 'CANCELLED' ? 'Cancelled' : 'Open slot'}
      </div>
    );
  }
  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 px-2 py-1 text-[11px]">
      <div className="flex items-center justify-between gap-1 font-medium text-gray-800">
        <span className="truncate">
          #{slot.slotNumber} {slot.displayName ?? 'Player'}
        </span>
      </div>
      {slot.teamName && (
        <p className="truncate text-[10px] font-semibold text-indigo-700">{slot.teamName}</p>
      )}
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-gray-500">{k}</dt>
      <dd className="font-semibold capitalize">{v}</dd>
    </div>
  );
}
