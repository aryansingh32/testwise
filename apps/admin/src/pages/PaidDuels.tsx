import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DUEL_TEAM_SIZES,
  TEAM_SIZE_PLAYERS,
  paidDuelBulkCreateSchema,
  paidDuelOfferSchema,
  paidDuelOfferUpdateSchema,
  type AdminDuelCategoryDto,
  type PaidDuelBulkCreateInput,
  type PaidDuelOfferInput,
  type AdminPaidDuelOfferDto,
  type AdminPaidDuelRoomDto,
  type DuelRoomSeatDto,
  type DuelTeamSize,
  type PaidDuelTeamRules,
} from '@testwise/shared';
import {
  Calendar,
  Clock,
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { AudiencePicker, eligibilityFromApi, eligibilityToApi, type EligibilityForm } from '../components/AudiencePicker';
import { StakeDuelCategoriesManager } from '../components/StakeDuelCategoriesManager';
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
  Select,
  Textarea,
  Toggle,
  toLocalInput,
} from '../components/ui';
import { api, can } from '../lib/api';
import { useTaxonomy, useTaxonomyTree } from '../lib/hooks';

const STATUS_TONE = { DRAFT: 'gray', LIVE: 'green', PAUSED: 'amber', CLOSED: 'red' } as const;
const ROOM_TONE: Record<string, 'gray' | 'amber' | 'blue' | 'green' | 'red'> = {
  OPEN: 'gray',
  WAITING: 'amber',
  MATCHED: 'blue',
  ACTIVE: 'blue',
  FINISHED: 'green',
  CANCELLED: 'red',
};

const PRESETS_STORAGE_KEY = 'tw_stake_duel_presets';
const BANNER_SWATCHES = ['#1E3A8A', '#0F766E', '#7C3AED', '#B45309', '#BE123C', '#0B1530'];
const INTERVAL_PRESETS = [0, 5, 10, 15, 30];
const CUTOFF_PRESETS = [0, 2, 5, 10];

interface AutomaticSchedule {
  autoReplenish: boolean;
  autoCadenceMinutes: string;
  autoRoomCount: string;
}

const DEFAULT_AUTO_SCHEDULE: AutomaticSchedule = {
  autoReplenish: false,
  autoCadenceMinutes: '30',
  autoRoomCount: '4',
};

function scheduleOptions(config: AutomaticSchedule, scheduled: boolean) {
  return {
    autoReplenish: scheduled && config.autoReplenish,
    ...(scheduled && config.autoReplenish && {
      autoCadenceMinutes: Number(config.autoCadenceMinutes),
      autoRoomCount: Number(config.autoRoomCount),
    }),
  };
}

function AutomaticScheduleFields({ value, onChange }: { value: AutomaticSchedule; onChange: (value: AutomaticSchedule) => void }) {
  return (
    <div className="space-y-3 border-t border-gray-200 pt-3">
      <Toggle label="Schedule more rooms automatically" checked={value.autoReplenish} onChange={(autoReplenish) => onChange({ ...value, autoReplenish })} />
      {value.autoReplenish && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Upcoming rooms per batch" hint="New rooms are added as needed while the batch is live.">
            <Input type="number" min={1} max={50} value={value.autoRoomCount} onChange={(e) => onChange({ ...value, autoRoomCount: e.target.value })} />
          </Field>
          <Field label="Minutes between new starts">
            <Input type="number" min={5} max={1440} value={value.autoCadenceMinutes} onChange={(e) => onChange({ ...value, autoCadenceMinutes: e.target.value })} />
          </Field>
        </div>
      )}
    </div>
  );
}

function TeamRuleFields({ rules, onChange, scheduled }: {
  rules: PaidDuelTeamRules;
  onChange: (rules: PaidDuelTeamRules) => void;
  scheduled: boolean;
}) {
  return (
    <fieldset className="space-y-3 rounded-xl border border-gray-200 p-4">
      <legend className="px-1 text-sm font-semibold text-gray-900">Team rules</legend>
      {scheduled && (
        <>
          <Field label="Empty seats allowed per team" hint="One empty seat allows 1 of 2, 2 of 3, or 3 of 4 per team. Below that minimum, every entry is refunded.">
            <Select value={rules.allowedVacancies} onChange={(event) => onChange({ ...rules, allowedVacancies: event.target.value === '0' ? 0 : 1 })}>
              <option value={1}>One vacancy per team</option>
              <option value={0}>Require full teams</option>
            </Select>
          </Field>
          <Toggle
            label="Allow bot substitutes"
            checked={rules.fillWithBots}
            onChange={(fillWithBots) => onChange({ ...rules, fillWithBots })}
          />
          <p className="text-xs leading-relaxed text-gray-600">Off by default. Substitutes use the existing paid bot settings and can fill seats after both teams meet the human minimum. Only human winners share the funded pool.</p>
        </>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {(['A', 'B'] as const).map((side) => {
          const nameKey = `team${side}Name` as const;
          const colorKey = `team${side}Color` as const;
          return (
            <div className="space-y-2" key={side}>
              <Field label={`Team ${side} name`}>
                <Input value={rules[nameKey] ?? ''} maxLength={28} placeholder="Random for each room" onChange={(event) => onChange({ ...rules, [nameKey]: event.target.value || null })} />
              </Field>
              <Field label={`Team ${side} color`} hint="Blank assigns a color for each room.">
                <Input value={rules[colorKey] ?? ''} placeholder="#93C5FD" maxLength={7} onChange={(event) => onChange({ ...rules, [colorKey]: event.target.value || null })} />
              </Field>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

interface StakeDuelFormState {
  categoryId: string;
  titleEn: string;
  titleHi: string;
  examId: string;
  subjectId: string;
  chapterId: string;
  topicId: string;
  difficulty: '' | 'EASY' | 'MEDIUM' | 'HARD';
  language: 'EN' | 'HI' | 'BILINGUAL';
  teamSize: DuelTeamSize;
  timingMode: 'SCHEDULED' | 'INSTANT';
  regOpensAt: string;
  startsAt: string;
  roomIntervalMinutes: string;
  registrationCutoffMinutes: string;
  entryCoins: string;
  prizeCoins: string;
  rooms: string;
  questionCount: string;
  secondsPerQuestion: string;
  rulesEn: string;
  rulesHi: string;
  bannerColor: string;
  status: 'LIVE' | 'DRAFT';
}

interface StakeDuelPreset {
  id: string;
  name: string;
  savedAt: string;
  data: Omit<StakeDuelFormState, 'titleEn' | 'titleHi' | 'startsAt' | 'regOpensAt'> & {
    eligibility: EligibilityForm;
    autoSchedule?: AutomaticSchedule;
  };
}

function defaultScheduledStart(): string {
  const next = new Date(Date.now() + 60 * 60_000);
  next.setMinutes(0, 0, 0);
  return toLocalInput(next.toISOString());
}

function readPresets(): StakeDuelPreset[] {
  try {
    const raw = localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StakeDuelPreset[]) : [];
  } catch {
    return [];
  }
}

function writePresets(presets: StakeDuelPreset[]) {
  try {
    localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    /* localStorage unavailable */
  }
}

function snapPrizeToPlayers(totalPool: number, pct: number, playersPerSide: number): number {
  const perWinner = Math.floor((totalPool * pct) / Math.max(1, playersPerSide));
  return Math.max(0, perWinner * Math.max(1, playersPerSide));
}

function countRoomFilledSeats(r: AdminPaidDuelRoomDto): number {
  if (r.seats && r.seats.length > 0) {
    return r.seats.filter((s) => Boolean(s.userId || s.displayName || s.isBot)).length;
  }
  return (r.playerA ? 1 : 0) + (r.playerB ? 1 : 0);
}

/** Admin-created stake duels: batches of 1vs1 / 2vs2 / 3vs3 / 4vs4 rooms with scheduled or instant matching. */
export function PaidDuelsPanel() {
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [presetCategory, setPresetCategory] = useState<AdminDuelCategoryDto | null>(null);
  const [rescheduling, setRescheduling] = useState<AdminPaidDuelRoomDto | null>(null);
  const [editing, setEditing] = useState<AdminPaidDuelOfferDto | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [teamFilter, setTeamFilter] = useState<'ALL' | DuelTeamSize>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'LIVE' | 'DRAFT' | 'PAUSED' | 'CLOSED'>('ALL');
  const [search, setSearch] = useState('');
  const [roomStatusFilter, setRoomStatusFilter] = useState<'ALL' | 'OPEN_WAITING' | 'LIVE' | 'FINISHED' | 'CANCELLED'>('ALL');

  const offers = useQuery({
    queryKey: ['paid-duels'],
    queryFn: () => api<AdminPaidDuelOfferDto[]>('/v1/admin/paid-duels'),
    refetchInterval: 10_000,
  });

  const patch = useMutation({
    mutationFn: ({ id, body }: { id: string; body: object }) => api(`/v1/admin/paid-duels/${id}`, { method: 'PATCH', json: body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
      void qc.invalidateQueries({ queryKey: ['duel-stats'] });
    },
  });

  const cancel = useMutation({
    mutationFn: (roomId: string) => api(`/v1/admin/paid-duels/rooms/${roomId}/cancel`, { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
      void qc.invalidateQueries({ queryKey: ['paid-duel-categories'] });
      void qc.invalidateQueries({ queryKey: ['duel-stats'] });
    },
  });

  const renameRoom = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string | null }) =>
      api(`/v1/admin/paid-duels/rooms/${id}`, { method: 'PATCH', json: { title } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
      void qc.invalidateQueries({ queryKey: ['paid-duel-categories'] });
    },
  });

  const allOffers = offers.data ?? [];

  const totals = useMemo(
    () =>
      allOffers.reduce(
        (t, o) => {
          const waitingPlayers = o.rooms
            .filter((r) => r.status === 'OPEN' || r.status === 'WAITING' || r.status === 'MATCHED')
            .reduce((sum, r) => sum + countRoomFilledSeats(r), 0);
          const scheduledRooms = o.rooms.filter(
            (r) => o.status === 'LIVE' && Boolean(r.startsAt) && ['OPEN', 'WAITING', 'MATCHED'].includes(r.status),
          ).length;
          return {
            escrow: t.escrow + o.escrowCoins,
            fees: t.fees + o.feesCoins,
            playing: t.playing + o.playingRooms,
            waiting: t.waiting + waitingPlayers,
            scheduled: t.scheduled + scheduledRooms,
          };
        },
        { escrow: 0, fees: 0, playing: 0, waiting: 0, scheduled: 0 },
      ),
    [allOffers],
  );

  const filteredOffers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allOffers.filter((o) => {
      const size = o.teamSize ?? '1vs1';
      if (teamFilter !== 'ALL' && size !== teamFilter) return false;
      if (statusFilter !== 'ALL' && o.status !== statusFilter) return false;
      if (q) {
        const matchEn = o.titleEn.toLowerCase().includes(q);
        const matchHi = (o.titleHi ?? '').toLowerCase().includes(q);
        if (!matchEn && !matchHi) return false;
      }
      return true;
    });
  }, [allOffers, teamFilter, statusFilter, search]);

  return (
    <div className="mt-6 space-y-4">
      <StakeDuelCategoriesManager
        onCreateOfferForCategory={(cat) => {
          setPresetCategory(cat);
          setCreating(true);
        }}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {[
          ['Coins in escrow', totals.escrow],
          ['Platform fees kept', totals.fees],
          ['Duels in play', totals.playing],
          ['Players waiting', totals.waiting],
          ['Scheduled rooms', totals.scheduled],
        ].map(([k, v]) => (
          <Card key={k as string}>
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{k}</p>
            <p className="mt-2 text-2xl font-extrabold tabular-nums">{Number(v).toLocaleString('en-IN')}</p>
          </Card>
        ))}
      </div>

      <Card
        title="Stake Duels"
        actions={
          can('tournament.write') && (
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus size={14} /> Create Stake Duel rooms
            </Button>
          )
        }
      >
        <p className="mb-4 text-xs text-gray-500">
          Schedule rooms across team sizes, set up automatic room creation, or open a batch for instant play. Configure coin rules in{' '}
          <Link className="font-semibold text-amber-800 underline-offset-2 hover:underline dark:text-amber-300" to="/settings#duels.paid">
            Settings → Paid coin duels
          </Link>
          .
        </p>

        {/* Filter Bar */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-4">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by team size">
            {(['ALL', ...DUEL_TEAM_SIZES] as const).map((size) => {
              const active = teamFilter === size;
              return (
                <button
                  key={size}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTeamFilter(size)}
                  className={`min-h-11 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                    active
                      ? 'bg-ink text-white dark:bg-brand-500 dark:text-slate-950'
                      : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-100'
                  }`}
                >
                  {size === 'ALL' ? 'All sizes' : size}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 flex-1 justify-end">
            <div className="relative min-w-[200px] flex-1 max-w-xs">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by title..."
                aria-label="Search stake duels by title"
                className="min-h-10 pl-8 pr-12 text-xs placeholder:text-gray-600 dark:placeholder:text-slate-300"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-0 top-1/2 grid size-12 -translate-y-1/2 place-items-center rounded-lg text-gray-600 hover:text-gray-900 dark:text-slate-300 dark:hover:text-white"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <Select
              aria-label="Filter stake duels by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="min-h-10 w-36 text-xs"
            >
              <option value="ALL">All statuses</option>
              <option value="LIVE">LIVE</option>
              <option value="DRAFT">DRAFT</option>
              <option value="PAUSED">PAUSED</option>
              <option value="CLOSED">CLOSED</option>
            </Select>
          </div>
        </div>

        <ErrorBox error={offers.error ?? patch.error ?? cancel.error} />

        {!filteredOffers.length ? (
          <Empty>
            {allOffers.length
              ? 'No stake duel offers match your current filters.'
              : 'No stake duels yet. Create a batch to launch rooms.'}
          </Empty>
        ) : (
          <ul className="divide-y divide-gray-100">
            {filteredOffers.map((o) => {
              const teamSize = o.teamSize ?? '1vs1';
              const perSide = o.playersPerSide || TEAM_SIZE_PLAYERS[teamSize] || 1;
              const perWinner = o.prizePerWinnerCoins ?? (perSide > 0 ? Math.floor(o.prizeCoins / perSide) : o.prizeCoins);
              const isExpanded = open === o.id;
              const visibleRooms = isExpanded
                ? o.rooms.filter((r) => {
                    if (roomStatusFilter === 'ALL') return true;
                    if (roomStatusFilter === 'OPEN_WAITING') return r.status === 'OPEN' || r.status === 'WAITING';
                    if (roomStatusFilter === 'LIVE') return r.status === 'MATCHED' || r.status === 'ACTIVE';
                    if (roomStatusFilter === 'FINISHED') return r.status === 'FINISHED';
                    return r.status === 'CANCELLED';
                  })
                : [];

              return (
                <li key={o.id} className="py-4">
                  <div className="flex flex-wrap items-start gap-3">
                    <span
                      className="mt-1 h-9 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: o.bannerColor || '#1E3A8A' }}
                      aria-hidden="true"
                    />
                    <div className="min-w-[240px] flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-bold text-sm">{o.titleEn}</p>
                        {o.titleHi && <span className="hindi text-xs text-gray-500">({o.titleHi})</span>}
                        <Badge tone={STATUS_TONE[o.status]}>{o.status}</Badge>
                        <Badge tone="blue">
                          {teamSize} · {perSide * 2} seats
                        </Badge>
                        {o.startsAt ? (
                          <Badge tone="violet">
                            <Calendar size={10} className="mr-1" />
                            Scheduled {fmtDate(o.startsAt)}
                          </Badge>
                        ) : (
                          <Badge tone="gray">Instant</Badge>
                        )}
                        {o.autoReplenish && <Badge tone="green">Auto schedule</Badge>}
                      </div>

                      <p className="text-xs text-gray-600 tabular-nums">
                        Entry <b>{o.entryCoins}</b> 🪙/player · Winner Pool <b>{o.prizeCoins}</b> 🪙
                        {perSide > 1 ? ` (${perWinner}/winner)` : ''} · Fee <b>{o.feeCoins}</b> 🪙 · {o.questionCount} Qs × {o.secondsPerQuestion}s
                        {o.startsAt && (
                          <>
                            {' '}
                            · Interval {o.roomIntervalMinutes}m · Cutoff -{o.registrationCutoffMinutes}m
                          </>
                        )}
                      </p>

                      <p className="text-xs text-gray-500">
                        {[
                          o.examName?.en,
                          o.subjectName?.en,
                          o.topicName?.en,
                          o.difficulty,
                          o.language,
                          describe(o),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>

                    <div className="text-right text-xs text-gray-600 tabular-nums space-y-1">
                      <div className="flex flex-wrap justify-end gap-2">
                        <span>{o.openRooms} open</span>
                        <span>· {o.waitingRooms} waiting</span>
                        <span>· {o.playingRooms} playing</span>
                        <span>· {o.finishedRooms} done</span>
                        {o.cancelledRooms > 0 && <span className="text-rose-600">· {o.cancelledRooms} cancelled</span>}
                      </div>
                      <p className="font-semibold">
                        {o.escrowCoins.toLocaleString('en-IN')} held · {o.feesCoins.toLocaleString('en-IN')} fees
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {can('tournament.write') && (
                        <>
                          <Button size="sm" variant="secondary" onClick={() => setEditing(o)}>
                            <Pencil size={13} /> Edit
                          </Button>
                          {o.status !== 'LIVE' && o.status !== 'CLOSED' && (
                            <Button
                              size="sm"
                              disabled={patch.isPending}
                              onClick={() => patch.mutate({ id: o.id, body: { status: 'LIVE' } })}
                            >
                              Go live
                            </Button>
                          )}
                          {o.status === 'LIVE' && (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={patch.isPending}
                              onClick={() => patch.mutate({ id: o.id, body: { status: 'PAUSED' } })}
                            >
                              Pause
                            </Button>
                          )}
                          {o.status !== 'CLOSED' && (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={patch.isPending}
                              onClick={() => patch.mutate({ id: o.id, body: { addRooms: 10 } })}
                            >
                              +10 rooms
                            </Button>
                          )}
                          {o.status !== 'CLOSED' && (
                            <Button
                              size="sm"
                              variant="danger"
                              disabled={patch.isPending}
                              onClick={() => {
                                if (window.confirm('Close this duel? Waiting players are refunded; duels in play finish normally.')) {
                                  patch.mutate({ id: o.id, body: { status: 'CLOSED' } });
                                }
                              }}
                            >
                              Close
                            </Button>
                          )}
                        </>
                      )}
                      <Button
                        size="sm"
                        variant={isExpanded ? 'secondary' : 'ghost'}
                        onClick={() => {
                          setRoomStatusFilter('ALL');
                          setOpen(isExpanded ? null : o.id);
                        }}
                      >
                        <Users size={13} /> {isExpanded ? 'Hide rooms' : `Rooms (${o.rooms.length})`}
                      </Button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-4 rounded-2xl border border-gray-200 bg-gray-50/70 p-3 sm:p-4">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold uppercase tracking-wide text-gray-600">
                          Arena Rooms ({visibleRooms.length} of {o.rooms.length})
                        </p>
                        <div className="flex flex-wrap gap-1">
                          {(
                            [
                              ['ALL', 'All'],
                              ['OPEN_WAITING', 'Open / Waiting'],
                              ['LIVE', 'Matched / Active'],
                              ['FINISHED', 'Finished'],
                              ['CANCELLED', 'Cancelled'],
                            ] as const
                          ).map(([key, label]) => (
                            <button
                              key={key}
                              type="button"
                              onClick={() => setRoomStatusFilter(key)}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                                roomStatusFilter === key
                                  ? 'bg-ink text-white dark:bg-brand-500 dark:text-slate-950'
                                  : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-100'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {!visibleRooms.length ? (
                        <p className="py-4 text-center text-xs text-gray-500">No rooms match this room status filter.</p>
                      ) : (
                        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                          {visibleRooms.map((r) => (
                            <RoomCard
                              key={r.id}
                              room={r}
                              offerTeamSize={teamSize}
                              offerPlayersPerSide={perSide}
                              canWrite={can('tournament.write')}
                              cancelPending={cancel.isPending}
                              onCancel={() => cancel.mutate(r.id)}
                              onReschedule={() => setRescheduling(r)}
                              onRename={(nextTitle) => renameRoom.mutate({ id: r.id, title: nextTitle })}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {creating && (
        <CreateModal
          initialCategory={presetCategory}
          onClose={() => {
            setCreating(false);
            setPresetCategory(null);
          }}
        />
      )}
      {rescheduling && <RescheduleRoomModal key={rescheduling.id} room={rescheduling} onClose={() => setRescheduling(null)} />}
      {editing && <EditModal offer={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function RoomCard({
  room,
  offerTeamSize,
  offerPlayersPerSide,
  canWrite,
  cancelPending,
  onCancel,
  onReschedule,
  onRename,
}: {
  room: AdminPaidDuelRoomDto;
  offerTeamSize: DuelTeamSize;
  offerPlayersPerSide: number;
  canWrite: boolean;
  cancelPending: boolean;
  onCancel: () => void;
  onReschedule: () => void;
  onRename: (nextTitle: string | null) => void;
}) {
  const roomTeamSize = room.teamSize ?? offerTeamSize;
  const perSide = room.playersPerSide || offerPlayersPerSide || TEAM_SIZE_PLAYERS[roomTeamSize] || 1;
  const rawSeats = room.seats ?? [];

  const sideASeats: (DuelRoomSeatDto | null)[] = Array.from({ length: perSide }, (_, idx) => {
    const fromSeats = rawSeats.filter((s) => s.side === 'A').sort((a, b) => a.slotNumber - b.slotNumber)[idx];
    if (fromSeats) return fromSeats;
    if (idx === 0 && room.playerA && rawSeats.length === 0) {
      return {
        slotNumber: 1,
        side: 'A',
        userId: 'playerA',
        displayName: room.playerA,
        avatarUrl: null,
        rating: null,
        joinedAt: null,
      };
    }
    return null;
  });

  const sideBSeats: (DuelRoomSeatDto | null)[] = Array.from({ length: perSide }, (_, idx) => {
    const fromSeats = rawSeats.filter((s) => s.side === 'B').sort((a, b) => a.slotNumber - b.slotNumber)[idx];
    if (fromSeats) return fromSeats;
    if (idx === 0 && room.playerB && rawSeats.length === 0) {
      return {
        slotNumber: perSide + 1,
        side: 'B',
        userId: 'playerB',
        displayName: room.playerB,
        avatarUrl: null,
        rating: null,
        isBot: room.isBot,
        joinedAt: null,
      };
    }
    return null;
  });

  const filledCount = countRoomFilledSeats(room);
  const canCancel = canWrite && ['OPEN', 'WAITING', 'MATCHED', 'ACTIVE'].includes(room.status);
  const hasScores = room.scoreA != null || room.scoreB != null;

  return (
    <div className="flex flex-col justify-between rounded-xl border border-gray-200 bg-white p-3 text-xs shadow-sm">
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <b className="text-sm tabular-nums">{room.title || `Room #${room.seq}`}</b>
            <Badge tone="blue">{roomTeamSize}</Badge>
          </div>
          <div className="flex items-center gap-1">
            {canWrite && (
              <button
                type="button"
                className="rounded px-1.5 py-0.5 text-[11px] font-semibold text-gray-500 hover:bg-gray-100 hover:text-gray-900"
                onClick={() => {
                  const next = window.prompt('Room title (leave blank for default)', room.title ?? `Room #${room.seq}`);
                  if (next !== null) onRename(next.trim() || null);
                }}
              >
                Rename
              </button>
            )}
            <Badge tone={ROOM_TONE[room.status] ?? 'gray'}>{room.status}</Badge>
          </div>
        </div>

        {(room.startsAt || room.waitingUntil) && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500">
            {room.startsAt && (
              <span className="inline-flex items-center gap-1">
                <Clock size={11} /> Starts {fmtDate(room.startsAt)}
              </span>
            )}
            {room.waitingUntil && room.status === 'WAITING' && (
              <span>· Cutoff {fmtDate(room.waitingUntil)}</span>
            )}
          </div>
        )}

        {/* Team A vs Team B seat slots */}
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-800"><span aria-hidden="true" className="mr-1 inline-block size-2 rounded-full" style={{ backgroundColor: room.teams?.A.color ?? '#6366F1' }} />{room.teams?.A.name ?? 'Team A'}</p>
            {sideASeats.map((seat, idx) => (
              <SeatPill key={`a-${idx}`} seat={seat} fallbackLabel="Open Seat" />
            ))}
          </div>
          <div className="space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-800"><span aria-hidden="true" className="mr-1 inline-block size-2 rounded-full" style={{ backgroundColor: room.teams?.B.color ?? '#F59E0B' }} />{room.teams?.B.name ?? 'Team B'}</p>
            {sideBSeats.map((seat, idx) => (
              <SeatPill key={`b-${idx}`} seat={seat} fallbackLabel="Open Seat" />
            ))}
          </div>
        </div>

        {/* Scores & Outcome */}
        {(hasScores || room.winnerSide || room.winner) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-gray-50 px-2.5 py-1.5">
            {hasScores && (
              <span className="font-bold tabular-nums text-gray-800">
                Score: {room.scoreA ?? 0} vs {room.scoreB ?? 0}
              </span>
            )}
            {room.winnerSide === 'DRAW' ? (
              <Badge tone="amber">DRAW — Refunded</Badge>
            ) : room.winnerSide === 'A' ? (
              <Badge tone="green">Winner: {room.teams?.A.name ?? 'Team A'}{room.winner ? ` (${room.winner})` : ''}</Badge>
            ) : room.winnerSide === 'B' ? (
              <Badge tone="green">Winner: {room.teams?.B.name ?? 'Team B'}{room.winner ? ` (${room.winner})` : ''}</Badge>
            ) : room.winner ? (
              <Badge tone="green">Winner: {room.winner}</Badge>
            ) : null}
          </div>
        )}

        {room.cancelReason && (
          <p className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
            {room.cancelReason}
          </p>
        )}
      </div>

      {canCancel && (
        <div className="mt-3 flex flex-wrap justify-end gap-2 border-t border-gray-100 pt-2">
          {room.status !== 'ACTIVE' && (
            <Button size="sm" variant="ghost" onClick={onReschedule}><Clock size={14} /> Change start</Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={cancelPending}
            className="min-h-8 px-2 py-1 text-xs text-red-700"
            onClick={() => {
              const msg =
                filledCount > 0
                  ? `Cancel Room #${room.seq} and refund ${filledCount} entered player(s)?`
                  : `Cancel empty Room #${room.seq}?`;
              if (window.confirm(msg)) onCancel();
            }}
          >
            Cancel &amp; refund
          </Button>
        </div>
      )}
    </div>
  );
}

function RescheduleRoomModal({ room, onClose }: { room: AdminPaidDuelRoomDto; onClose: () => void }) {
  const qc = useQueryClient();
  const [start, setStart] = useState(room.startsAt ? toLocalInput(room.startsAt) : defaultScheduledStart());
  const date = fromLocalInput(start);
  const save = useMutation({
    mutationFn: (startsAt: string) => api(`/v1/admin/paid-duels/rooms/${room.id}/schedule`, { method: 'PATCH', json: { startsAt } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
      onClose();
    },
  });
  return (
    <Modal open title={`Change room #${room.seq} start`} onClose={onClose}>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (date) save.mutate(date); }}>
        <Field label="New start time" hint="Shown in your local time. Existing registrations and entry holds carry over.">
          <Input type="datetime-local" value={start} onChange={(event) => setStart(event.target.value)} required />
        </Field>
        <ErrorBox error={save.error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!date || save.isPending}>{save.isPending ? 'Saving…' : 'Save start time'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function SeatPill({ seat, fallbackLabel }: { seat: DuelRoomSeatDto | null; fallbackLabel: string }) {
  const filled = Boolean(seat && (seat.userId || seat.displayName || seat.isBot));
  if (!filled) {
    return (
      <div className="rounded-lg border border-dashed border-gray-200 px-2 py-1 text-[11px] text-gray-400">
        {fallbackLabel}
      </div>
    );
  }
  return (
    <div className="flex items-center justify-between gap-1 rounded-lg border border-gray-200 bg-gray-50 px-2 py-1 text-[11px] font-medium text-gray-800">
      <span className="truncate">
        {seat?.displayName ?? 'Player'}
        {seat?.isBot && <span className="ml-1 text-[10px] font-bold text-violet-700">(Bot)</span>}
      </span>
      {seat?.rating != null && (
        <span className="shrink-0 font-mono text-[10px] text-gray-500">{seat.rating}</span>
      )}
    </div>
  );
}

function describe(o: AdminPaidDuelOfferDto) {
  const e = o.eligibility;
  if (e.audience?.length === 1) {
    return e.audience[0] === 'SCHOOL'
      ? e.classLevels?.length
        ? `Class ${e.classLevels.join(', ')}`
        : 'School students'
      : e.examIds?.length
        ? 'Selected exams'
        : 'Exam aspirants';
  }
  return 'Everyone';
}

function CreateModal({ onClose, initialCategory }: { onClose: () => void; initialCategory?: AdminDuelCategoryDto | null }) {
  const qc = useQueryClient();
  const { data: tax } = useTaxonomy();
  const { data: tree } = useTaxonomyTree();
  const { data: categories } = useQuery({
    queryKey: ['paid-duel-categories'],
    queryFn: () => api<AdminDuelCategoryDto[]>('/v1/admin/paid-duels/categories'),
  });

  const [presets, setPresets] = useState<StakeDuelPreset[]>(() => readPresets());
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [isSavingPreset, setIsSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [presetNotice, setPresetNotice] = useState('');
  const [autoSchedule, setAutoSchedule] = useState(DEFAULT_AUTO_SCHEDULE);
  const [teamRules, setTeamRules] = useState<PaidDuelTeamRules>({ allowedVacancies: 1, fillWithBots: false });
  const [bulkEnabled, setBulkEnabled] = useState(false);
  const [bulkSizes, setBulkSizes] = useState<DuelTeamSize[]>(['1vs1']);
  const [windowCount, setWindowCount] = useState('1');
  const [windowSpacing, setWindowSpacing] = useState('30');
  const [commissionFeePct, setCommissionFeePct] = useState<string>(
    String(initialCategory?.platformFeePercent ?? 10),
  );
  const [bulkPrize, setBulkPrize] = useState<string>(() => {
    const pct = Math.max(0, Math.min(50, Number(initialCategory?.platformFeePercent ?? 10)));
    return String(Math.max(0, Math.floor((100 * (100 - pct)) / 100)));
  });

  const [f, setF] = useState<StakeDuelFormState>({
    categoryId: initialCategory?.id ?? '',
    titleEn: initialCategory ? `${initialCategory.titleEn} Batch` : '',
    titleHi: initialCategory?.titleHi ?? '',
    examId: initialCategory?.examId ?? '',
    subjectId: initialCategory?.subjectId ?? '',
    chapterId: initialCategory?.chapterId ?? '',
    topicId: initialCategory?.topicId ?? '',
    difficulty: '',
    language: 'EN',
    teamSize: '1vs1',
    timingMode: 'SCHEDULED',
    regOpensAt: '',
    startsAt: defaultScheduledStart(),
    roomIntervalMinutes: '0',
    registrationCutoffMinutes: '0',
    entryCoins: '50',
    prizeCoins: (() => {
      const pct = Math.max(0, Math.min(50, Number(initialCategory?.platformFeePercent ?? 10)));
      return String(Math.max(0, Math.floor((100 * (100 - pct)) / 100)));
    })(),
    rooms: '10',
    questionCount: String(initialCategory?.questionCount ?? 5),
    secondsPerQuestion: String(initialCategory?.secondsPerQuestion ?? 20),
    rulesEn: initialCategory?.rulesEn ?? '',
    rulesHi: initialCategory?.rulesHi ?? '',
    bannerColor: initialCategory?.accentColor ?? '#1E3A8A',
    status: 'LIVE',
  });
  const [el, setEl] = useState<EligibilityForm>({ audience: [], classLevels: [], examIds: [], minAge: '', maxAge: '' });
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  const playersPerSide = TEAM_SIZE_PLAYERS[f.teamSize];
  const entry = Math.round(Number(f.entryCoins) || 0);
  const prize = Math.round(Number(f.prizeCoins) || 0);
  const rooms = Math.round(Number(f.rooms) || 0);
  const qCount = Math.round(Number(f.questionCount) || 0);
  const secs = Math.round(Number(f.secondsPerQuestion) || 0);
  const intervalMin = Math.max(0, Math.round(Number(f.roomIntervalMinutes) || 0));
  const cutoffMin = Math.max(0, Math.round(Number(f.registrationCutoffMinutes) || 0));
  const scheduled = f.timingMode === 'SCHEDULED';
  const isBulk = scheduled && bulkEnabled;
  const scheduledStart = scheduled ? fromLocalInput(f.startsAt) : null;
  const firstStartMs = scheduledStart ? Date.parse(scheduledStart) : NaN;
  const batches = isBulk ? bulkSizes.length * Number(windowCount) : 1;
  const roomCount = rooms * batches;
  const lastStartMs = firstStartMs + (
    (isBulk ? (Number(windowCount) - 1) * Number(windowSpacing) : 0) + (rooms - 1) * intervalMin
  ) * 60_000;

  const totalPool = entry * playersPerSide * 2;
  const platformFee = totalPool - prize;
  const prizeDivisible = playersPerSide === 1 || prize % playersPerSide === 0;
  const perWinner = playersPerSide > 0 ? prize / playersPerSide : prize;

  const selectedSubject = tree?.subjects.find((s) => s.id === f.subjectId);
  const chapters = selectedSubject?.chapters ?? [];
  const selectedChapter = chapters.find((c) => c.id === f.chapterId);
  const topics = selectedChapter ? selectedChapter.topics : selectedSubject?.topics ?? [];

  const handleTeamSizeChange = (nextSize: DuelTeamSize) => {
    const oldPool = entry * playersPerSide * 2;
    const ratio = oldPool > 0 ? Math.min(1, Math.max(0, prize / oldPool)) : 1;
    const nextPerSide = TEAM_SIZE_PLAYERS[nextSize];
    const nextPool = entry * nextPerSide * 2;
    const nextPrize = snapPrizeToPlayers(nextPool, ratio, nextPerSide);
    setF((prev) => ({
      ...prev,
      teamSize: nextSize,
      prizeCoins: String(nextPrize),
    }));
  };

  const handleSavePreset = () => {
    const trimmed = presetName.trim();
    if (!trimmed) return;
    const { titleEn: _te, titleHi: _th, startsAt: _sa, regOpensAt: _ro, ...rest } = f;
    const next: StakeDuelPreset = {
      id: String(Date.now()),
      name: trimmed,
      savedAt: new Date().toISOString(),
      data: { ...rest, eligibility: el, autoSchedule },
    };
    const updated = [...presets, next];
    setPresets(updated);
    writePresets(updated);
    setSelectedPresetId(next.id);
    setPresetName('');
    setIsSavingPreset(false);
    setPresetNotice(`Saved preset "${trimmed}".`);
  };

  const handleLoadPreset = (presetId: string) => {
    setSelectedPresetId(presetId);
    const found = presets.find((p) => p.id === presetId);
    if (!found) return;
    const { eligibility, autoSchedule: presetSchedule, ...settings } = found.data;
    setF((prev) => ({
      ...settings,
      categoryId: settings.categoryId ?? prev.categoryId,
      regOpensAt: prev.regOpensAt,
      titleEn: prev.titleEn,
      titleHi: prev.titleHi,
      startsAt: prev.startsAt || defaultScheduledStart(),
    }));
    setEl(eligibility);
    setAutoSchedule(presetSchedule ?? DEFAULT_AUTO_SCHEDULE);
    setPresetNotice(`Loaded preset "${found.name}".`);
  };

  const handleDeletePreset = (presetId: string) => {
    const found = presets.find((p) => p.id === presetId);
    const updated = presets.filter((p) => p.id !== presetId);
    setPresets(updated);
    writePresets(updated);
    if (selectedPresetId === presetId) setSelectedPresetId('');
    if (found) setPresetNotice(`Deleted preset "${found.name}".`);
  };

  const regOpensAtIso = scheduled && f.regOpensAt ? fromLocalInput(f.regOpensAt) : null;
  const buildPayload = () => {
    return {
      categoryId: f.categoryId || null,
      titleEn: f.titleEn.trim(),
      titleHi: f.titleHi.trim() || null,
      examId: f.examId || null,
      subjectId: f.subjectId || null,
      chapterId: f.chapterId || null,
      topicId: f.topicId || null,
      difficulty: f.difficulty || null,
      language: f.language,
      teamSize: f.teamSize,
      entryCoins: entry,
      prizeCoins: prize,
      rooms,
      questionCount: qCount,
      secondsPerQuestion: secs,
      regOpensAt: regOpensAtIso,
      startsAt: scheduledStart || null,
      roomIntervalMinutes: f.timingMode === 'SCHEDULED' ? intervalMin : 0,
      registrationCutoffMinutes: f.timingMode === 'SCHEDULED' ? cutoffMin : 0,
      ...scheduleOptions(autoSchedule, scheduled),
      teamRules,
      rulesEn: f.rulesEn.trim() || null,
      rulesHi: f.rulesHi.trim() || null,
      bannerColor: f.bannerColor || '#1E3A8A',
      status: f.status,
      eligibility: eligibilityToApi(el),
    };
  };

  const m = useMutation({
    mutationFn: (request: { bulk: true; payload: PaidDuelBulkCreateInput } | { bulk: false; payload: PaidDuelOfferInput }) =>
      api(request.bulk ? '/v1/admin/paid-duels/bulk' : '/v1/admin/paid-duels', { method: 'POST', json: request.payload }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
      void qc.invalidateQueries({ queryKey: ['paid-duel-categories'] });
      void qc.invalidateQueries({ queryKey: ['duel-stats'] });
      onClose();
    },
  });

  const handleSubmit = () => {
    if (scheduled && !scheduledStart) {
      setValidationErrors(['Choose a date and time for the first room.']);
      return;
    }
    if (scheduled && firstStartMs - cutoffMin * 60_000 <= Date.now()) {
      setValidationErrors(['Choose a future start time that leaves enough time for players to register.']);
      return;
    }
    const payload = buildPayload();
    if (isBulk) {
      if (bulkSizes.length === 0) {
        setValidationErrors(['Choose at least one team size.']);
        return;
      }
      const parsed = paidDuelBulkCreateSchema.safeParse({
        ...payload,
        teamSizes: bulkSizes,
        firstStartAt: scheduledStart,
        windowCount: Number(windowCount),
        windowIntervalMinutes: Number(windowSpacing),
        roomsPerOffer: rooms,
        prizePerWinnerCoins: Number(bulkPrize),
      });
      if (!parsed.success) {
        setValidationErrors(parsed.error.issues.map((issue) => issue.message));
        return;
      }
      setValidationErrors([]);
      m.mutate({ bulk: true, payload: parsed.data });
      return;
    }
    const parsed = paidDuelOfferSchema.safeParse(payload);
    if (!parsed.success) {
      setValidationErrors(parsed.error.issues.map((issue) => issue.message));
      return;
    }
    setValidationErrors([]);
    m.mutate({ bulk: false, payload: parsed.data });
  };

  const set = <K extends keyof StakeDuelFormState>(k: K, v: StakeDuelFormState[K]) =>
    setF((prev) => ({ ...prev, [k]: v }));

  return (
    <Modal open onClose={onClose} title="Create Stake Duel rooms" wide>
      {/* Presets Bar (BattleArena style) */}
      <div className="mb-4 rounded-xl border border-gray-200 bg-gray-50 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wide text-gray-600">
            Arena Templates &amp; Presets
          </span>
          <Button
            size="sm"
            variant="ghost"
            className="min-h-8 px-2 py-1 text-xs"
            onClick={() => {
              setIsSavingPreset((v) => !v);
              setPresetNotice('');
            }}
          >
            <Save size={13} /> {isSavingPreset ? 'Cancel Save' : 'Save Current as Preset'}
          </Button>
        </div>

        {isSavingPreset ? (
          <div className="mt-2 flex flex-wrap gap-2">
            <Input
              aria-label="New preset name"
              placeholder="e.g. Evening 2vs2 Maths 50🪙"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              className="min-h-9 flex-1 text-xs"
            />
            <Button size="sm" className="min-h-9" disabled={!presetName.trim()} onClick={handleSavePreset}>
              Save Preset
            </Button>
          </div>
        ) : (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Select
              aria-label="Load stake duel preset"
              value={selectedPresetId}
              onChange={(e) => handleLoadPreset(e.target.value)}
              className="min-h-9 flex-1 text-xs"
            >
              <option value="">
                {presets.length ? 'Load a saved preset...' : 'No presets saved yet'}
              </option>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.data.teamSize} · {p.data.entryCoins}🪙)
                </option>
              ))}
            </Select>
            {selectedPresetId && (
              <Button
                size="sm"
                variant="ghost"
                aria-label="Delete selected preset"
                className="min-h-9 text-red-600"
                onClick={() => handleDeletePreset(selectedPresetId)}
              >
                <Trash2 size={14} />
              </Button>
            )}
          </div>
        )}
        {presetNotice && <p className="mt-1.5 text-[11px] font-semibold text-emerald-700">{presetNotice}</p>}
      </div>

      <div className="mb-4 space-y-2">
        {(isBulk ? bulkSizes.some((size) => size !== '1vs1') : f.teamSize !== '1vs1') && (
          <TeamRuleFields rules={teamRules} onChange={setTeamRules} scheduled={scheduled} />
        )}

        {scheduled && (
          <Toggle
            label="Create across team sizes or start windows"
            checked={bulkEnabled}
            onChange={(enabled) => {
              if (enabled && !bulkEnabled) {
                setBulkSizes([f.teamSize]);
                setBulkPrize(String(Math.floor(perWinner)));
              }
              setBulkEnabled(enabled);
            }}
          />
        )}
        <p className="text-xs font-semibold text-gray-600">{isBulk ? 'Team sizes per start window' : 'Team size'}</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label={isBulk ? 'Team sizes' : 'Team size'}>
          {DUEL_TEAM_SIZES.map((size) => {
            const perSide = TEAM_SIZE_PLAYERS[size];
            const active = isBulk ? bulkSizes.includes(size) : f.teamSize === size;
            return (
              <button
                key={size}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  if (isBulk) {
                    setBulkSizes((sizes) => active ? sizes.filter((item) => item !== size) : [...sizes, size]);
                  } else {
                    handleTeamSizeChange(size);
                  }
                }}
                className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                  active
                    ? 'border-brand-500 bg-brand-50 text-ink dark:bg-brand-500/20'
                    : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                }`}
              >
                <div className="text-sm font-extrabold">{size}</div>
                <div className="text-[11px] text-gray-500 tabular-nums">
                  {perSide * 2} seats ({perSide}/team)
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Category & Title & Basic Specs */}
      <div className="mb-3">
        <Field label="Room Category" hint="Students see formats grouped inside their Room Category">
          <Select value={f.categoryId} onChange={(e) => set('categoryId', e.target.value)}>
            <option value="">Standalone (no category)</option>
            {(categories ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.titleEn}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {/* Title & Basic Specs */}
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Title (English)">
          <Input
            maxLength={80}
            value={f.titleEn}
            onChange={(e) => set('titleEn', e.target.value)}
            placeholder={`Grand ${f.teamSize} — Quantitative Aptitude`}
          />
        </Field>
        <Field label="शीर्षक (Hindi, optional)">
          <Input className="hindi" maxLength={80} value={f.titleHi} onChange={(e) => set('titleHi', e.target.value)} />
        </Field>
      </div>

      {/* Scheduled Timing Controls */}
      <div className="mt-4 rounded-xl border border-gray-200 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold uppercase tracking-wide text-gray-600">Matchmaking &amp; Schedule Mode</p>
          <div className="inline-flex rounded-xl bg-gray-100 p-1" role="radiogroup" aria-label="Matchmaking timing mode">
            {(
              [
                ['SCHEDULED', 'Scheduled Start Time'],
                ['INSTANT', 'Instant On-Demand'],
              ] as const
            ).map(([mode, label]) => {
              const active = f.timingMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() =>
                    setF((prev) => ({
                      ...prev,
                      timingMode: mode,
                      startsAt: mode === 'SCHEDULED' && !prev.startsAt ? defaultScheduledStart() : prev.startsAt,
                    }))
                  }
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active ? 'bg-white text-ink shadow-sm' : 'text-gray-600 hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {f.timingMode === 'SCHEDULED' && (
          <>
            <div className="grid gap-3 md:grid-cols-3">
              <Field label="First room start" hint={Intl.DateTimeFormat().resolvedOptions().timeZone}>
                <Input
                  type="datetime-local"
                  value={f.startsAt}
                  onChange={(e) => set('startsAt', e.target.value)}
                />
              </Field>
              <Field label="Minutes between room starts" hint="Use 0 to start all rooms in the batch together">
                <Input
                  type="number"
                  min={0}
                  max={1440}
                  value={f.roomIntervalMinutes}
                  onChange={(e) => set('roomIntervalMinutes', e.target.value)}
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {INTERVAL_PRESETS.map((mVal) => (
                    <button
                      key={mVal}
                      type="button"
                      onClick={() => set('roomIntervalMinutes', String(mVal))}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                        intervalMin === mVal ? 'bg-ink text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                      }`}
                    >
                      {mVal === 0 ? '0m (Simultaneous)' : `+${mVal}m`}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Registration closes (minutes before start)" hint="Use 0 to keep registration open until the start time">
                <Input
                  type="number"
                  min={0}
                  max={120}
                  value={f.registrationCutoffMinutes}
                  onChange={(e) => set('registrationCutoffMinutes', e.target.value)}
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {CUTOFF_PRESETS.map((cVal) => (
                    <button
                      key={cVal}
                      type="button"
                      onClick={() => set('registrationCutoffMinutes', String(cVal))}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                        cutoffMin === cVal ? 'bg-ink text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                      }`}
                    >
                      {cVal === 0 ? '0m' : `-${cVal}m`}
                    </button>
                  ))}
                </div>
              </Field>
            </div>

            {isBulk && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Number of start windows" hint="Each window creates one batch per selected team size.">
                  <Input type="number" min={1} max={24} value={windowCount} onChange={(e) => setWindowCount(e.target.value)} />
                </Field>
                {Number(windowCount) > 1 && (
                  <Field label="Minutes between windows">
                    <Input type="number" min={5} max={1440} value={windowSpacing} onChange={(e) => setWindowSpacing(e.target.value)} />
                  </Field>
                )}
              </div>
            )}
            <AutomaticScheduleFields value={autoSchedule} onChange={setAutoSchedule} />
            <p className="text-xs text-gray-600">
              Rooms below their team minimum at kickoff and ties return the entry coins.
            </p>
          </>
        )}

      </div>

      {/* Economy & Payout Calculator */}
      <div className="mt-4 rounded-xl border border-gray-200 p-3.5 space-y-3">
        <p className="text-xs font-bold uppercase tracking-wide text-gray-600">Entry, commission & prizes</p>
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Entry fee per player (coins)">
            <Input
              type="number"
              min={1}
              max={100000}
              value={f.entryCoins}
              onChange={(e) => {
                const val = e.target.value;
                const nextEntry = Math.round(Number(val) || 0);
                const feePct = Math.min(50, Math.max(0, Number(commissionFeePct) || 0));
                const nextPool = nextEntry * playersPerSide * 2;
                const nextPrize = snapPrizeToPlayers(nextPool, (100 - feePct) / 100, playersPerSide);
                setF((prev) => ({ ...prev, entryCoins: val, prizeCoins: String(nextPrize) }));
                setBulkPrize(String(Math.max(0, Math.floor((nextEntry * 2 * (100 - feePct)) / 100))));
              }}
            />
          </Field>
          <Field label="Commission Fee (%)" hint="Sets pool split; configurable per batch">
            <Input
              type="number"
              min={0}
              max={50}
              step="0.5"
              value={commissionFeePct}
              onChange={(e) => {
                const val = e.target.value;
                setCommissionFeePct(val);
                const feePct = Math.min(50, Math.max(0, Number(val) || 0));
                const ratio = (100 - feePct) / 100;
                const nextPrize = snapPrizeToPlayers(totalPool, ratio, playersPerSide);
                setF((prev) => ({ ...prev, prizeCoins: String(nextPrize) }));
                setBulkPrize(String(Math.max(0, Math.floor((entry * 2 * ratio)))));
              }}
            />
          </Field>
          {isBulk ? (
            <Field label="Prize per winning player (coins)" hint="Each winning teammate receives this amount in every team size.">
              <Input type="number" min={0} max={entry * 2} value={bulkPrize} onChange={(e) => setBulkPrize(e.target.value)} />
            </Field>
          ) : (
            <Field
              label="Total winner pool (coins)"
              error={
                !prizeDivisible
                  ? `Must be divisible by ${playersPerSide} winning players`
                  : prize > totalPool
                    ? `Cannot exceed total pool (${totalPool})`
                    : undefined
              }
            >
              <Input
                type="number"
                min={0}
                max={800000}
                value={f.prizeCoins}
                onChange={(e) => set('prizeCoins', e.target.value)}
              />
              <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
                {(
                  [
                    [0.75, '25% fee'],
                    [0.85, '15% fee'],
                    [0.9, '10% fee'],
                    [1, '0% fee'],
                  ] as const
                ).map(([pct, label]) => (
                  <Button
                    key={label}
                    size="sm"
                    variant="secondary"
                    className="min-h-8 px-2.5 py-1 text-xs"
                    onClick={() => {
                      setCommissionFeePct(String(Math.round((1 - pct) * 100)));
                      set('prizeCoins', String(snapPrizeToPlayers(totalPool, pct, playersPerSide)));
                    }}
                  >
                    {label} ({snapPrizeToPlayers(totalPool, pct, playersPerSide)} 🪙)
                  </Button>
                ))}
              </div>
            </Field>
          )}
        </div>

        {!isBulk && (
          <div className="grid gap-2 rounded-xl bg-gray-50 p-3 text-xs tabular-nums sm:grid-cols-3">
            <div>
              <span className="text-gray-500 block">Total Pool</span>
              <span className="font-bold text-sm">
                {totalPool.toLocaleString('en-IN')} 🪙
              </span>
              <span className="block text-[11px] text-gray-500">
                {entry} × {playersPerSide} × 2
              </span>
            </div>
            <div>
              <span className="text-gray-500 block">Winner Payout / player</span>
              <span className="font-bold text-sm text-emerald-700">
                {Number.isInteger(perWinner) ? perWinner.toLocaleString('en-IN') : perWinner.toFixed(2)} 🪙
              </span>
              <span className="block text-[11px] text-gray-500">
                {prize} ÷ {playersPerSide} winners
              </span>
            </div>
            <div>
              <span className="text-gray-500 block">Platform Fee</span>
              <span className={`font-bold text-sm ${platformFee < 0 ? 'text-red-600' : ''}`}>
                {platformFee.toLocaleString('en-IN')} 🪙
              </span>
              <span className="block text-[11px] text-gray-500">
                {totalPool > 0 ? `${Math.round((platformFee / totalPool) * 100)}% of entry coins` : '—'}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Rooms, Questions & Taxonomy */}
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <Field label={isBulk ? 'Rooms per batch (1–50)' : 'Number of rooms (1–200)'} hint={isBulk ? undefined : `Each room hosts ${playersPerSide * 2} players.`}>
          <Input type="number" min={1} max={isBulk ? 50 : 200} value={f.rooms} onChange={(e) => set('rooms', e.target.value)} />
        </Field>
        <Field label="Questions per duel (3–15)">
          <Input type="number" min={3} max={15} value={f.questionCount} onChange={(e) => set('questionCount', e.target.value)} />
        </Field>
        <Field label="Seconds per question (5–90)">
          <Input type="number" min={5} max={90} value={f.secondsPerQuestion} onChange={(e) => set('secondsPerQuestion', e.target.value)} />
        </Field>

        <Field label="Exam scope">
          <Select value={f.examId} onChange={(e) => set('examId', e.target.value)}>
            <option value="">Any exam</option>
            {tax?.exams.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nameEn}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Subject (optional)">
          <Select
            value={f.subjectId}
            onChange={(e) => setF({ ...f, subjectId: e.target.value, chapterId: '', topicId: '' })}
          >
            <option value="">Mixed subjects</option>
            {tree?.subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nameEn}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Chapter (optional)">
          <Select
            value={f.chapterId}
            disabled={!f.subjectId}
            onChange={(e) => setF({ ...f, chapterId: e.target.value, topicId: '' })}
          >
            <option value="">All chapters</option>
            {chapters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nameEn}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Topic (optional)">
          <Select value={f.topicId} disabled={!f.subjectId} onChange={(e) => set('topicId', e.target.value)}>
            <option value="">All topics</option>
            {topics.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nameEn}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Difficulty & Language">
          <div className="grid grid-cols-2 gap-2">
            <Select
              aria-label="Difficulty"
              value={f.difficulty}
              onChange={(e) => set('difficulty', e.target.value as StakeDuelFormState['difficulty'])}
            >
              <option value="">Mixed</option>
              <option value="EASY">Easy</option>
              <option value="MEDIUM">Medium</option>
              <option value="HARD">Hard</option>
            </Select>
            <Select
              aria-label="Language"
              value={f.language}
              onChange={(e) => set('language', e.target.value as StakeDuelFormState['language'])}
            >
              <option value="EN">English</option>
              <option value="HI">Hindi</option>
              <option value="BILINGUAL">Bilingual</option>
            </Select>
          </div>
        </Field>
        <Field label="Banner Color">
          <div className="flex items-center gap-2">
            <Input
              type="color"
              aria-label="Banner colour picker"
              value={f.bannerColor}
              onChange={(e) => set('bannerColor', e.target.value)}
              className="h-12 w-16 p-1"
            />
            <div className="flex flex-wrap gap-1">
              {BANNER_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Use banner colour ${hex}`}
                  onClick={() => set('bannerColor', hex)}
                  className={`h-6 w-6 rounded-full border-2 ${f.bannerColor.toUpperCase() === hex ? 'border-ink scale-110' : 'border-transparent'}`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>
        </Field>
      </div>

      {/* Rules (EN / HI) */}
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <Field label="Arena Rules (English, optional)">
          <Textarea
            rows={3}
            maxLength={2000}
            value={f.rulesEn}
            onChange={(e) => set('rulesEn', e.target.value)}
            placeholder="e.g. Join 5 mins before start. Incomplete rooms refund automatically."
          />
        </Field>
        <Field label="नियम (Hindi, optional)">
          <Textarea
            rows={3}
            maxLength={2000}
            className="hindi"
            value={f.rulesHi}
            onChange={(e) => set('rulesHi', e.target.value)}
          />
        </Field>
      </div>

      {/* Eligibility */}
      <div className="mt-4">
        <p className="mb-2 text-sm font-semibold">Who can join</p>
        <AudiencePicker value={el} onChange={setEl} exams={tax?.exams ?? []} />
      </div>

      <div className="mt-4">
        <Toggle
          checked={f.status === 'LIVE'}
          onChange={(v) => set('status', v ? 'LIVE' : 'DRAFT')}
          label={scheduled ? 'Open registration immediately' : 'Open rooms immediately'}
        />
      </div>

      {scheduled && roomCount > 0 && Number.isFinite(lastStartMs) && (
        <p className="mt-3 text-sm text-gray-600 tabular-nums" role="status">
          {roomCount} rooms across {batches} {batches === 1 ? 'batch' : 'batches'}.
          {' '}First start {fmtDate(new Date(firstStartMs))}.
          {lastStartMs > firstStartMs && ` Last start ${fmtDate(new Date(lastStartMs))}.`}
        </p>
      )}

      {validationErrors.length > 0 && (
        <div role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          <ul className="list-disc pl-4 space-y-0.5">
            {validationErrors.map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-3">
        <ErrorBox error={m.error} />
      </div>

      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={m.isPending} onClick={handleSubmit}>
          {m.isPending ? 'Creating…' : f.status === 'DRAFT' ? 'Save as draft' : 'Create rooms'}
        </Button>
      </div>
    </Modal>
  );
}

function EditModal({ offer, onClose }: { offer: AdminPaidDuelOfferDto; onClose: () => void }) {
  const qc = useQueryClient();
  const editPlayersPerSide = offer.playersPerSide || TEAM_SIZE_PLAYERS[offer.teamSize ?? '1vs1'] || 1;
  const { data: tax } = useTaxonomy();
  const { data: categories } = useQuery({
    queryKey: ['paid-duel-categories'],
    queryFn: () => api<AdminDuelCategoryDto[]>('/v1/admin/paid-duels/categories'),
  });
  const [teamRules, setTeamRules] = useState<PaidDuelTeamRules>(offer.teamRules ?? { allowedVacancies: 1, fillWithBots: false });
  const [autoSchedule, setAutoSchedule] = useState<AutomaticSchedule>({
    autoReplenish: Boolean(offer.autoReplenish),
    autoCadenceMinutes: String(offer.autoCadenceMinutes ?? 30),
    autoRoomCount: String(offer.autoRoomCount ?? 4),
  });

  const [f, setF] = useState({
    categoryId: offer.categoryId ?? '',
    titleEn: offer.titleEn,
    entryCoins: String(offer.entryCoins),
    prizeCoins: String(offer.prizeCoins),
    questionCount: String(offer.questionCount),
    secondsPerQuestion: String(offer.secondsPerQuestion),
    titleHi: offer.titleHi ?? '',
    timingMode: (offer.startsAt ? 'SCHEDULED' : 'INSTANT') as 'SCHEDULED' | 'INSTANT',
    startsAt: offer.startsAt ? toLocalInput(offer.startsAt) : defaultScheduledStart(),
    roomIntervalMinutes: String(offer.roomIntervalMinutes ?? 0),
    registrationCutoffMinutes: String(offer.registrationCutoffMinutes ?? 0),
    rulesEn: offer.rulesEn ?? '',
    rulesHi: offer.rulesHi ?? '',
    bannerColor: offer.bannerColor || '#1E3A8A',
    status: offer.status,
  });
  const [el, setEl] = useState<EligibilityForm>(() =>
    eligibilityFromApi((offer.eligibility ?? {}) as Record<string, unknown>),
  );
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [roomNote, setRoomNote] = useState('');
  const [additionalRooms, setAdditionalRooms] = useState(0);

  useEffect(() => {
    setRoomNote('');
  }, [offer.id]);

  const save = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      api(`/v1/admin/paid-duels/${offer.id}`, { method: 'PATCH', json: payload }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
      void qc.invalidateQueries({ queryKey: ['paid-duel-categories'] });
      void qc.invalidateQueries({ queryKey: ['duel-stats'] });
      onClose();
    },
  });

  const addRoomsMut = useMutation({
    mutationFn: (count: number) =>
      api(`/v1/admin/paid-duels/${offer.id}`, { method: 'PATCH', json: { addRooms: count } }),
    onSuccess: (_d, count) => {
      setAdditionalRooms((previous) => previous + count);
      setRoomNote(`Added ${count} new ${offer.teamSize ?? '1vs1'} rooms.`);
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
      void qc.invalidateQueries({ queryKey: ['duel-stats'] });
    },
  });

  const handleSave = () => {
    const scheduled = f.timingMode === 'SCHEDULED';
    const startsAt = scheduled ? fromLocalInput(f.startsAt) : null;
    const startsAtChanged = scheduled ? f.startsAt !== toLocalInput(offer.startsAt) : Boolean(offer.startsAt);
    if (scheduled && !startsAt) {
      setValidationErrors(['Choose a date and time for the first room.']);
      return;
    }
    const roomIntervalMinutes = scheduled ? Number(f.roomIntervalMinutes) : 0;
    const registrationCutoffMinutes = scheduled ? Number(f.registrationCutoffMinutes) : 0;
    if (startsAtChanged && startsAt && Date.parse(startsAt) - registrationCutoffMinutes * 60_000 <= Date.now()) {
      setValidationErrors(['Choose a future start time that leaves enough time for players to register.']);
      return;
    }
    const payload = {
      categoryId: f.categoryId || null,
      titleEn: f.titleEn.trim(),
      entryCoins: Number(f.entryCoins),
      prizeCoins: Number(f.prizeCoins),
      questionCount: Number(f.questionCount),
      secondsPerQuestion: Number(f.secondsPerQuestion),
      titleHi: f.titleHi.trim() || null,
      ...(startsAtChanged && { startsAt }),
      ...(roomIntervalMinutes !== (offer.roomIntervalMinutes ?? 0) && { roomIntervalMinutes }),
      ...(registrationCutoffMinutes !== (offer.registrationCutoffMinutes ?? 0) && { registrationCutoffMinutes }),
      ...scheduleOptions(autoSchedule, scheduled),
      teamRules,
      rulesEn: f.rulesEn.trim() || null,
      rulesHi: f.rulesHi.trim() || null,
      bannerColor: f.bannerColor || '#1E3A8A',
      status: f.status,
      eligibility: eligibilityToApi(el),
    };
    const parsed = paidDuelOfferUpdateSchema.safeParse(payload);
    if (!parsed.success) {
      setValidationErrors(parsed.error.issues.map((issue) => issue.message));
      return;
    }
    setValidationErrors([]);
    save.mutate(parsed.data);
  };

  return (
    <Modal open onClose={onClose} title={`Edit Stake Duel · ${offer.titleEn}`} wide>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="blue">{offer.teamSize ?? '1vs1'}</Badge>
          <span className="tabular-nums">
            Entry <b>{offer.entryCoins}</b> coins · Winner pool <b>{offer.prizeCoins}</b> coins · {offer.rooms.length + additionalRooms} rooms
          </span>
        </div>
        {offer.status !== 'CLOSED' && f.status !== 'CLOSED' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              disabled={addRoomsMut.isPending || save.isPending}
              onClick={() => addRoomsMut.mutate(5)}
              className="min-h-8 px-2.5 py-1 text-xs"
            >
              +5 rooms
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={addRoomsMut.isPending || save.isPending}
              onClick={() => addRoomsMut.mutate(10)}
              className="min-h-8 px-2.5 py-1 text-xs"
            >
              +10 rooms
            </Button>
          </div>
        )}
      </div>

      {roomNote && (
        <p role="status" className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
          {roomNote}
        </p>
      )}

      <div className="mb-3">
        <Field label="Room Category">
          <Select value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>
            <option value="">Standalone (no category)</option>
            {(categories ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.titleEn}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Title (English)">
          <Input
            maxLength={80}
            value={f.titleEn}
            onChange={(e) => setF({ ...f, titleEn: e.target.value })}
          />
        </Field>
        <Field label="शीर्षक (Hindi, optional)">
          <Input
            className="hindi"
            maxLength={80}
            value={f.titleHi}
            onChange={(e) => setF({ ...f, titleHi: e.target.value })}
          />
        </Field>
        <Field label="Status">
          <Select
            value={f.status}
            onChange={(e) => setF({ ...f, status: e.target.value as AdminPaidDuelOfferDto['status'] })}
          >
            <option value="DRAFT">DRAFT</option>
            <option value="LIVE">LIVE</option>
            <option value="PAUSED">PAUSED</option>
            <option value="CLOSED">CLOSED</option>
          </Select>
        </Field>
        <Field label="Banner Color">
          <div className="flex items-center gap-2">
            <Input
              type="color"
              aria-label="Banner colour picker"
              value={f.bannerColor}
              onChange={(e) => setF({ ...f, bannerColor: e.target.value })}
              className="h-12 w-16 p-1"
            />
            <div className="flex flex-wrap gap-1">
              {BANNER_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Use banner colour ${hex}`}
                  onClick={() => setF({ ...f, bannerColor: hex })}
                  className={`h-6 w-6 rounded-full border-2 ${f.bannerColor.toUpperCase() === hex ? 'border-ink scale-110' : 'border-transparent'}`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>
        </Field>
      </div>

      {/* Timing Controls */}
      <div className="mt-4 rounded-xl border border-gray-200 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold uppercase tracking-wide text-gray-600">Schedule</p>
          <div className="inline-flex rounded-xl bg-gray-100 p-1" role="radiogroup" aria-label="Timing mode">
            {(
              [
                ['SCHEDULED', 'Scheduled Start Time'],
                ['INSTANT', 'Instant On-Demand'],
              ] as const
            ).map(([mode, label]) => {
              const active = f.timingMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() =>
                    setF((prev) => ({
                      ...prev,
                      timingMode: mode,
                      startsAt: mode === 'SCHEDULED' && !prev.startsAt ? defaultScheduledStart() : prev.startsAt,
                    }))
                  }
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    active ? 'bg-white text-ink shadow-sm' : 'text-gray-600 hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {f.timingMode === 'SCHEDULED' && (
          <div className="grid gap-3 md:grid-cols-3">
            <Field label="First room start" hint={Intl.DateTimeFormat().resolvedOptions().timeZone}>
              <Input
                type="datetime-local"
                value={f.startsAt}
                onChange={(e) => setF({ ...f, startsAt: e.target.value })}
              />
            </Field>
            <Field label="Room interval (min)">
              <Input
                type="number"
                min={0}
                max={1440}
                value={f.roomIntervalMinutes}
                onChange={(e) => setF({ ...f, roomIntervalMinutes: e.target.value })}
              />
            </Field>
            <Field label="Registration cutoff (min)">
              <Input
                type="number"
                min={0}
                max={120}
                value={f.registrationCutoffMinutes}
                onChange={(e) => setF({ ...f, registrationCutoffMinutes: e.target.value })}
              />
            </Field>
          </div>
        )}

        <fieldset className="rounded-xl border border-gray-200 p-4">
          <legend className="px-1 text-sm font-semibold text-gray-900">Entry, commission &amp; play terms</legend>
          <p className="mb-3 text-xs text-gray-600">These changes apply to unbooked and future rooms. Cancel and refund booked rooms before changing their entry or play terms.</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field label="Entry coins per player">
              <Input
                type="number"
                min={1}
                max={100_000}
                value={f.entryCoins}
                onChange={(event) => {
                  const val = event.target.value;
                  const nextEntry = Math.round(Number(val) || 0);
                  const oldEntry = Math.round(Number(f.entryCoins) || 0);
                  const oldPool = oldEntry * editPlayersPerSide * 2;
                  const oldPrize = Math.round(Number(f.prizeCoins) || 0);
                  const ratio = oldPool > 0 ? Math.min(1, Math.max(0, oldPrize / oldPool)) : 0.9;
                  const nextPool = nextEntry * editPlayersPerSide * 2;
                  const nextPrize = snapPrizeToPlayers(nextPool, ratio, editPlayersPerSide);
                  setF({ ...f, entryCoins: val, prizeCoins: String(nextPrize) });
                }}
              />
            </Field>
            <Field label="Commission fee %">
              <Input
                type="number"
                min={0}
                max={50}
                step="0.5"
                value={(() => {
                  const e = Math.round(Number(f.entryCoins) || 0);
                  const p = Math.round(Number(f.prizeCoins) || 0);
                  const pool = e * editPlayersPerSide * 2;
                  return pool > 0 ? String(Math.max(0, Math.round(((pool - p) / pool) * 1000) / 10)) : '0';
                })()}
                onChange={(event) => {
                  const feePct = Math.min(50, Math.max(0, Number(event.target.value) || 0));
                  const e = Math.round(Number(f.entryCoins) || 0);
                  const pool = e * editPlayersPerSide * 2;
                  const nextPrize = snapPrizeToPlayers(pool, (100 - feePct) / 100, editPlayersPerSide);
                  setF({ ...f, prizeCoins: String(nextPrize) });
                }}
              />
            </Field>
            <Field label="Total winning pool">
              <Input type="number" min={0} max={800_000} value={f.prizeCoins} onChange={(event) => setF({ ...f, prizeCoins: event.target.value })} />
            </Field>
            <Field label="Questions">
              <Input type="number" min={3} max={15} value={f.questionCount} onChange={(event) => setF({ ...f, questionCount: event.target.value })} />
            </Field>
            <Field label="Seconds per question">
              <Input type="number" min={5} max={90} value={f.secondsPerQuestion} onChange={(event) => setF({ ...f, secondsPerQuestion: event.target.value })} />
            </Field>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5 text-xs">
            {(
              [
                [0, '0% fee'],
                [5, '5% fee'],
                [10, '10% fee'],
                [15, '15% fee'],
              ] as const
            ).map(([feePct, label]) => {
              const e = Math.round(Number(f.entryCoins) || 0);
              const pool = e * editPlayersPerSide * 2;
              const nextPrize = snapPrizeToPlayers(pool, (100 - feePct) / 100, editPlayersPerSide);
              return (
                <Button
                  key={label}
                  size="sm"
                  variant="secondary"
                  className="min-h-8 px-2.5 py-1 text-xs"
                  onClick={() => setF({ ...f, prizeCoins: String(nextPrize) })}
                >
                  {label} ({nextPrize} 🪙)
                </Button>
              );
            })}
          </div>
        </fieldset>
        {offer.teamSize !== '1vs1' && <TeamRuleFields rules={teamRules} onChange={setTeamRules} scheduled={f.timingMode === 'SCHEDULED'} />}
        {f.timingMode === 'SCHEDULED' && <AutomaticScheduleFields value={autoSchedule} onChange={setAutoSchedule} />}
      </div>

      {/* Rules */}
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <Field label="Rules (English)">
          <Textarea rows={3} maxLength={2000} value={f.rulesEn} onChange={(e) => setF({ ...f, rulesEn: e.target.value })} />
        </Field>
        <Field label="नियम (Hindi)">
          <Textarea rows={3} maxLength={2000} className="hindi" value={f.rulesHi} onChange={(e) => setF({ ...f, rulesHi: e.target.value })} />
        </Field>
      </div>

      <div className="mt-4">
        <p className="mb-2 text-sm font-semibold">Who can join</p>
        <AudiencePicker value={el} onChange={setEl} exams={tax?.exams ?? []} />
      </div>

      {validationErrors.length > 0 && (
        <div role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          <ul className="list-disc pl-4 space-y-0.5">
            {validationErrors.map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-3">
        <ErrorBox error={save.error ?? addRoomsMut.error} />
      </div>

      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={save.isPending || addRoomsMut.isPending} onClick={handleSave}>
          {save.isPending ? 'Saving…' : 'Save changes'}
        </Button>
      </div>
    </Modal>
  );
}
