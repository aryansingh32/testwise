import { DetailState } from '../../../components/Header';
import { Ionicons } from '@expo/vector-icons';
import {
  formatRupees,
  type MyTournamentStateDto,
  type TournamentDetailDto,
  type TournamentRoomDto,
  type TournamentSlotDto,
} from '@testwise/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTournamentClock } from '../../../components/TournamentCard';
import { useCoinPrice } from '../../../components/Wallet';
import { TournamentActions, type SelectedTournamentSlot } from '../../../components/TournamentActions';
import { PetHelpButton, usePetPage } from '../../../pet/PetProvider';
import { PetAnchor, usePetAnchors } from '../../../pet/anchors';
import { usePetScrollContainer } from '../../../pet/scroll';
import { AppText, Button, Loading, MIN_TOUCH_TARGET, Pill, Screen, arena } from '../../../components/ui';
import { api } from '../../../lib/api';
import { compact, formatDateTime, useLocalized } from '../../../lib/format';
import { useSession } from '../../../lib/session';
import { trackTelemetryFunnel } from '../../../lib/telemetry';
import { palette, radius } from '../../../theme/tokens';

function Block({ title, icon, children }: { title: string; icon: keyof typeof Ionicons.glyphMap; children: ReactNode }) {
  return (
    <View style={styles.block}>
      <View style={styles.blockHead}>
        <Ionicons name={icon} size={16} color={palette.amber} />
        <AppText weight="bold" size={15} theme={arena}>{title}</AppText>
      </View>
      {children}
    </View>
  );
}

function Expandable({ text }: { text: string | null }) {
  const [open, setOpen] = useState(false);
  const { t } = useTranslation();
  if (!text) return null;
  const long = text.length > 220;
  return (
    <View>
      <AppText size={13} theme={arena} muted numberOfLines={open || !long ? undefined : 4}>{text}</AppText>
      {long && (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} aria-expanded={open}
          onPress={() => setOpen(!open)} style={{ minHeight: MIN_TOUCH_TARGET, alignSelf: 'flex-start', justifyContent: 'center' }}>
          <AppText weight="bold" size={12} color={palette.amber}>
            {t(open ? 'tournament.showLess' : 'tournament.showMore')}
          </AppText>
        </Pressable>
      )}
    </View>
  );
}

function KV({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <View style={styles.kv}>
      <AppText size={13} theme={arena} muted style={{ flex: 1, minWidth: 0 }}>{k}</AppText>
      <AppText weight={strong ? 'extrabold' : 'semibold'} size={13} theme={arena} style={{ flex: 1, minWidth: 0, textAlign: 'right' }}>{v}</AppText>
    </View>
  );
}

export default function TournamentDetail() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { t } = useTranslation();
  const L = useLocalized();
  const { language } = useSession();
  const insets = useSafeAreaInsets();
  usePetPage({ route: `/tournament/${slug ?? ''}`, pageKey: 'contest_detail', scrollKey: 'contest-detail', dark: true });
  const { data: d, error, isLoading, refetch } = useQuery({
    queryKey: ['tournament', slug],
    queryFn: () => api<TournamentDetailDto>(`/v1/tournaments/${slug}`, { auth: false }),
    // Status is time-driven on the server (registration opens/closes, goes live); keep the screen in step with it.
    refetchInterval: (q) => (['SCHEDULED', 'REG_OPEN', 'REG_CLOSED', 'LIVE'].includes(q.state.data?.status ?? '') ? 20_000 : false),
  });

  if (isLoading || error || !d) return <DetailState title={t('arena.tournaments')} fallback="/arena" theme={arena} loading={isLoading} error={error} onRetry={refetch} petAnchorId="contest.hero" right={<PetHelpButton dark />} />;
  return <Detail d={d} insetsBottom={insets.bottom} language={language} t={t} L={L} />;
}

function Detail({ d, insetsBottom, language, t, L }: { d: TournamentDetailDto; insetsBottom: number; language: 'EN' | 'HI'; t: ReturnType<typeof useTranslation>['t']; L: ReturnType<typeof useLocalized> }) {
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('contest-detail', 0);
  const qc = useQueryClient();
  const anchors = usePetAnchors();
  const viewedSlugRef = useRef<string | null>(null);
  const prevRegStatusRef = useRef<string | null | undefined>(undefined);
  const prevAttemptIdRef = useRef<string | null | undefined>(undefined);
  const coinPrice = useCoinPrice();
  const clock = useTournamentClock(d);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(d.myRoomId ?? null);
  const [selectedSlot, setSelectedSlot] = useState<SelectedTournamentSlot | null>(null);

  const shouldFetchRooms = Boolean(
    (d.roomCount ?? 0) > 1 || d.format === 'DUEL' || d.isTeamEvent || d.teamSize,
  );
  const roomsQ = useQuery({
    queryKey: ['tournament-rooms', d.slug],
    queryFn: () => api<TournamentRoomDto[]>(`/v1/tournaments/${encodeURIComponent(d.slug)}/rooms`),
    enabled: shouldFetchRooms,
    refetchInterval: ['SCHEDULED', 'REG_OPEN', 'REG_CLOSED', 'LIVE'].includes(d.status)
      ? 15_000
      : false,
  });

  const meQ = useQuery({
    queryKey: ['tournament-me', d.slug],
    queryFn: () => api<MyTournamentStateDto>(`/v1/tournaments/${d.slug}/me`),
    refetchInterval: ['SCHEDULED', 'REG_OPEN', 'REG_CLOSED', 'LIVE'].includes(d.status) ? 20_000 : false,
  });

  const rooms = roomsQ.data ?? [];
  const activeRoom = useMemo(() => {
    const rooms = roomsQ.data;
    if (!rooms?.length) return null;
    return (
      rooms.find((r) => r.id === selectedRoomId) ??
      rooms.find((r) => r.id === (meQ.data?.registration?.roomId ?? d.myRoomId)) ??
      rooms.find((r) => r.status === 'OPEN') ??
      rooms[0]
    );
  }, [roomsQ.data, selectedRoomId, meQ.data?.registration?.roomId, d.myRoomId]);

  const alreadyReg = Boolean(
    meQ.data?.registration &&
      ['CONFIRMED', 'WAITLISTED', 'PENDING_PAYMENT'].includes(meQ.data.registration.status),
  );
  const canPickSlot = d.status === 'REG_OPEN' && !alreadyReg && Boolean(meQ.data?.canRegister);
  const selectionUnavailable = Boolean(selectedSlot && roomsQ.data &&
    !roomsQ.data.some((room) => room.id === selectedSlot.roomId && room.status === 'OPEN' &&
      room.slots.some((slot) => slot.slotNumber === selectedSlot.slotNumber && slot.status === 'AVAILABLE')));
  const validSelectedSlot = selectionUnavailable ? null : selectedSlot;

  const fill = d.maxParticipants > 0 ? Math.min(1, Math.max(0, d.participantCount / d.maxParticipants)) : 0;
  const el = d.eligibility;
  const eligibility = [
    el.audience?.length ? el.audience.map((a) => (a === 'SCHOOL' ? t('tournament.eligibleSchool') : t('tournament.eligibleExam'))).join(' · ') : null,
    el.classLevels?.length ? t('tournament.eligibleClasses', { list: el.classLevels.join(', ') }) : null,
    el.minAge || el.maxAge ? t('tournament.eligibleAge', { range: `${el.minAge ?? ''}–${el.maxAge ?? ''}` }) : null,
  ].filter(Boolean) as string[];

  useEffect(() => {
    if (viewedSlugRef.current === d.slug) return;
    viewedSlugRef.current = d.slug;
    trackTelemetryFunnel('contest', 'detail_view', `/tournament/${d.slug}`, {
      slug: d.slug,
      status: d.status,
      entryMode: d.entryMode,
    });
  }, [d.slug, d.status, d.entryMode]);

  useEffect(() => {
    prevRegStatusRef.current = undefined;
    prevAttemptIdRef.current = undefined;
    const seed = qc.getQueryData<MyTournamentStateDto>(['tournament-me', d.slug]);
    if (seed) {
      prevRegStatusRef.current = seed.registration?.status ?? null;
      prevAttemptIdRef.current = seed.attempt?.id ?? null;
    }

    const unsubCache = qc.getQueryCache().subscribe((event) => {
      const qk = event?.query?.queryKey;
      if (!Array.isArray(qk) || qk[0] !== 'tournament-me' || qk[1] !== d.slug) return;
      if (event.type !== 'updated' || event.action.type !== 'success') return;
      const nextMe = event.query.state.data as MyTournamentStateDto | undefined;
      if (!nextMe) return;

      const nextStatus = nextMe.registration?.status ?? null;
      const nextAttemptId = nextMe.attempt?.id ?? null;

      if (prevRegStatusRef.current === undefined) {
        prevRegStatusRef.current = nextStatus;
        prevAttemptIdRef.current = nextAttemptId;
        return;
      }

      if (prevRegStatusRef.current !== 'CONFIRMED' && nextStatus === 'CONFIRMED') {
        trackTelemetryFunnel('contest', 'registered', `/tournament/${d.slug}`, {
          slug: d.slug,
          status: nextStatus,
          entryMode: d.entryMode,
        });
      } else if (prevRegStatusRef.current !== 'WAITLISTED' && nextStatus === 'WAITLISTED') {
        trackTelemetryFunnel('contest', 'waitlisted', `/tournament/${d.slug}`, {
          slug: d.slug,
          status: nextStatus,
        });
      }

      if (!prevAttemptIdRef.current && nextAttemptId) {
        trackTelemetryFunnel('contest', 'entered', `/tournament/${d.slug}`, {
          slug: d.slug,
          attemptId: nextAttemptId,
        });
      }

      prevRegStatusRef.current = nextStatus;
      prevAttemptIdRef.current = nextAttemptId;
    });

    const unsubInteract = anchors?.onInteraction((id) => {
      if (id !== 'contest.action') return;
      const me = qc.getQueryData<MyTournamentStateDto>(['tournament-me', d.slug]);
      if (me?.canStart) {
        trackTelemetryFunnel('contest', 'entry_tap', `/tournament/${d.slug}`, { slug: d.slug });
      } else if (
        me?.canRegister &&
        (d.status === 'REG_OPEN' || me.registration?.status === 'PENDING_PAYMENT')
      ) {
        trackTelemetryFunnel('contest', 'register_tap', `/tournament/${d.slug}`, {
          slug: d.slug,
          entryMode: d.entryMode,
        });
      }
    });

    return () => {
      unsubCache();
      unsubInteract?.();
    };
  }, [qc, anchors, d.slug, d.status, d.entryMode]);

  return (
    <Screen theme={arena} edges={[]}>
      <ScrollView ref={bindScrollRef} onScroll={onPetScroll} scrollEventThrottle={32} style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 24, maxWidth: 960, width: '100%', alignSelf: 'center' }}>
        <PetAnchor id="contest.hero">
        <LinearGradient colors={[d.bannerColor, '#050A1A']} style={styles.hero}>
          <View style={styles.heroTop}>
            <PetAnchor id="contest.back">
              <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/arena'))} style={styles.roundBtn} accessibilityRole="button" accessibilityLabel={t('common.back')}>
                <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
              </Pressable>
            </PetAnchor>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <PetHelpButton dark />
              <PetAnchor id="contest.share">
                <Pressable onPress={() => Share.share({ message: `${L(d.titleEn, d.titleHi)} — Testwise` })} style={styles.roundBtn} accessibilityRole="button" accessibilityLabel="Share">
                  <Ionicons name="share-outline" size={20} color="#FFFFFF" />
                </Pressable>
              </PetAnchor>
            </View>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 24 }}>
            {d.status === 'CANCELLED' && <Pill label={t('tournament.refundedBadge')} color={palette.red} textColor="#FFFFFF" icon="return-up-back" />}
            {d.status === 'LIVE' && <Pill label={t('tournament.live')} color={palette.red} icon="radio-button-on" />}
            <Pill label={t(`tournament.formats.${d.format}`)} color="rgba(255,255,255,0.18)" />
            {d.teamSize && <Pill label={d.teamSize} color={palette.amber} />}
            {(d.roomCount ?? 0) > 1 && (
              <Pill label={t('tournament.nRooms', { count: d.roomCount })} color="rgba(59,130,246,0.28)" textColor="#93C5FD" />
            )}
            {d.exam && <Pill label={L(d.exam.nameEn, d.exam.nameHi) ?? ''} color="rgba(255,255,255,0.12)" />}
          </View>
          <AppText weight="extrabold" size={28} color="#FFFFFF" style={{ marginTop: 10 }}>{L(d.titleEn, d.titleHi)}</AppText>

          {clock.active && d.status !== 'CANCELLED' && (
            <View style={styles.countdown}>
              <AppText size={12} color="rgba(255,255,255,0.7)">{clock.label}</AppText>
              <AppText weight="extrabold" size={26} color="#FFFFFF" style={{ fontVariant: ['tabular-nums'] }}>{clock.value}</AppText>
            </View>
          )}

          <View style={styles.statsRow}>
            {[
              { icon: 'help-circle-outline' as const, v: String(d.questionCount), k: t('tournament.questions', { count: d.questionCount }).replace(String(d.questionCount), '').trim() },
              { icon: 'time-outline' as const, v: String(d.durationMinutes), k: t('tournament.minutes', { count: d.durationMinutes }).replace(String(d.durationMinutes), '').trim() },
              { icon: 'trophy-outline' as const, v: String(d.winnerCount), k: t('tournament.winners', { count: d.winnerCount }).replace(String(d.winnerCount), '').trim() },
            ].map((s) => (
              <View key={s.icon} style={styles.stat}>
                <Ionicons name={s.icon} size={16} color={palette.amber} />
                <AppText weight="extrabold" size={18} color="#FFFFFF">{s.v}</AppText>
                <AppText size={11} color="rgba(255,255,255,0.6)" style={{ textAlign: 'center' }}>{s.k}</AppText>
              </View>
            ))}
          </View>

          <View style={{ marginTop: 18 }}>
            <View style={styles.bar}><View style={[styles.barFill, { width: `${Math.max(fill * 100, 2)}%` }]} /></View>
            <View style={[styles.kv, { marginTop: 8 }]}>
              <AppText size={12} color="rgba(255,255,255,0.7)">{t('tournament.registered', { joined: compact(d.participantCount), max: compact(d.maxParticipants) })}</AppText>
              <AppText weight="bold" size={12} color={palette.amber}>{t('tournament.seatsLeft', { seats: Math.max(0, d.maxParticipants - d.participantCount).toLocaleString('en-IN') })}</AppText>
            </View>
          </View>
        </LinearGradient>
        </PetAnchor>

        <View style={{ paddingHorizontal: 20, gap: 14, marginTop: 4 }}>
          <PetAnchor id="contest.trust">
            <View style={styles.trust}>
              <Ionicons name="shield-checkmark" size={22} color={palette.green} />
              <View style={{ flex: 1 }}>
                <AppText weight="bold" size={14} theme={arena}>{t('tournament.transparencyTitle')}</AppText>
                <AppText variant="body" prose theme={arena} muted>{t('tournament.transparencyBody')}</AppText>
              </View>
            </View>
          </PetAnchor>

          {d.descriptionEn && (
            <Block title={t('tournament.about')} icon="information-circle-outline">
              <Expandable text={L(d.descriptionEn, d.descriptionHi)} />
            </Block>
          )}

          {shouldFetchRooms && (
            <Block title={t('tournament.roomsAndSlots')} icon="grid-outline">
              {roomsQ.isLoading && !rooms.length ? (
                <Loading theme={arena} compact />
              ) : roomsQ.isError && !rooms.length ? (
                <Button title={t('common.retry')} theme={arena} variant="secondary" onPress={() => void roomsQ.refetch()} />
              ) : !rooms.length ? (
                <AppText size={13} theme={arena} muted>
                  {t('tournament.noRoomsAvailable')}
                </AppText>
              ) : (
                <View style={{ gap: 12 }}>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                    {rooms.map((rm) => {
                      const isSel = rm.id === activeRoom?.id;
                      const isMine = Boolean(rm.mySlot || rm.slots.some((s) => s.isMe));
                      return (
                        <Pressable
                          key={rm.id}
                          accessibilityRole="button"
                          accessibilityState={{ selected: isSel }}
                          aria-pressed={isSel}
                          onPress={() => {
                            setSelectedRoomId(rm.id);
                            setSelectedSlot(null);
                          }}
                          style={[
                            styles.roomTab,
                            isSel && styles.roomTabActive,
                            isMine && !isSel && styles.roomTabMine,
                          ]}
                        >
                          <AppText weight="extrabold" size={12} color={isSel ? palette.ink : '#FFFFFF'}>
                            {t('tournament.roomNumber', { n: rm.roomNumber })}
                          </AppText>
                          <AppText numeric size={11} weight="bold" color={isSel ? palette.ink : '#CBD5E1'}>
                            {rm.bookedCount}/{rm.maxPlayers}
                          </AppText>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  {activeRoom && (() => {
                    const hasSides = activeRoom.slots.some((slot) => slot.side !== null);

                    const renderSlotChip = (slot: TournamentSlotDto) => {
                      const booked = slot.status === 'BOOKED';
                      const isMine = Boolean(slot.isMe);
                      const isPicked =
                        validSelectedSlot?.roomId === activeRoom.id &&
                        validSelectedSlot.slotNumber === slot.slotNumber;
                      const selectable = canPickSlot && slot.status === 'AVAILABLE' && activeRoom.status === 'OPEN';
                      const sideToUse = slot.side;

                      return (
                        <Pressable
                          key={slot.id || `${activeRoom.id}-${slot.slotNumber}`}
                          disabled={!selectable}
                          accessibilityRole={selectable ? 'button' : undefined}
                          accessibilityState={selectable ? { selected: isPicked } : undefined}
                          aria-pressed={selectable ? isPicked : undefined}
                          onPress={() =>
                            setSelectedSlot((prev) =>
                              prev?.roomId === activeRoom.id && prev.slotNumber === slot.slotNumber
                                ? null
                                : {
                                    roomId: activeRoom.id,
                                    roomNumber: activeRoom.roomNumber,
                                    slotNumber: slot.slotNumber,
                                    side: sideToUse,
                                  },
                            )
                          }
                          style={[
                            styles.slotChip,
                            booked && styles.slotChipBooked,
                            isMine && styles.slotChipMine,
                            isPicked && styles.slotChipSelected,
                          ]}
                        >
                          <View
                            style={[
                              styles.slotNum,
                              isMine
                                ? { backgroundColor: palette.green }
                                : isPicked
                                  ? { backgroundColor: palette.amber }
                                  : booked
                                    ? { backgroundColor: sideToUse === 'B' ? palette.violet : palette.blue }
                                    : { backgroundColor: 'rgba(255,255,255,0.12)' },
                            ]}
                          >
                            <AppText numeric weight="extrabold" size={11} color={isMine || isPicked ? palette.ink : '#FFFFFF'}>
                              #{slot.slotNumber}
                            </AppText>
                          </View>
                          {booked ? (
                            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 }}>
                              <AppText weight="bold" size={12} color="#FFFFFF" numberOfLines={1} style={{ flex: 1 }}>
                                {slot.displayName || t('tournament.bookedSlot')}
                                {isMine ? ` (${t('tournament.yourSlot')})` : ''}
                              </AppText>
                            </View>
                          ) : (
                            <AppText
                              weight={isPicked ? 'extrabold' : 'semibold'}
                              size={12}
                              color={isPicked ? '#FDE68A' : 'rgba(255,255,255,0.68)'}
                              style={{ flex: 1 }}
                            >
                              {slot.status === 'CANCELLED'
                                ? t('tournament.cancelled')
                                : isPicked
                                  ? t('coinDuels.seatSelected')
                                  : t('tournament.openSlot')}
                            </AppText>
                          )}
                        </Pressable>
                      );
                    };

                    const sideASlots = hasSides
                      ? activeRoom.slots.filter(
                          (s) => s.side === 'A',
                        )
                      : [];
                    const sideBSlots = hasSides
                      ? activeRoom.slots.filter(
                          (s) => s.side === 'B',
                        )
                      : [];

                    return (
                      <View style={styles.activeRoomBox}>
                        <View style={styles.roomMetaRow}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', flex: 1 }}>
                            <AppText weight="extrabold" size={14} color="#FFFFFF">
                              {activeRoom.title || t('tournament.roomNumber', { n: activeRoom.roomNumber })}
                            </AppText>
                            {hasSides && <Pill label={activeRoom.teamSize} color={palette.amber} />}
                            <Pill
                              label={t(`tournament.roomStatuses.${activeRoom.status}` as never, {
                                defaultValue: activeRoom.status,
                              })}
                              color={
                                activeRoom.status === 'CANCELLED'
                                  ? 'rgba(239,68,68,0.22)'
                                  : activeRoom.status === 'LIVE'
                                    ? 'rgba(239,68,68,0.28)'
                                    : activeRoom.status === 'READY'
                                      ? 'rgba(59,130,246,0.22)'
                                      : 'rgba(16,185,129,0.2)'
                              }
                              textColor={activeRoom.status === 'CANCELLED' ? '#FCA5A5' : '#FFFFFF'}
                            />
                          </View>
                          <AppText size={11} color="rgba(255,255,255,0.68)">
                            {formatDateTime(activeRoom.startsAt, language)}
                          </AppText>
                        </View>

                        {activeRoom.cancelReason && (
                          <AppText size={12} color="#FCA5A5">
                            {activeRoom.cancelReason}
                          </AppText>
                        )}

                        {hasSides ? (
                          <View style={styles.sidesSplit}>
                            <View style={styles.sideBox}>
                              <AppText weight="extrabold" size={12} color="#93C5FD">
                                {t('tournament.sideA')} ({activeRoom.sideACount}/{activeRoom.playersPerSide})
                              </AppText>
                              {sideASlots.map(renderSlotChip)}
                            </View>
                            <View style={styles.sideBox}>
                              <AppText weight="extrabold" size={12} color="#C4B5FD">
                                {t('tournament.sideB')} ({activeRoom.sideBCount}/{activeRoom.playersPerSide})
                              </AppText>
                              {sideBSlots.map(renderSlotChip)}
                            </View>
                          </View>
                        ) : (
                          <View style={styles.slotsGrid}>
                            {activeRoom.slots.map((s) => (
                              <View key={s.id || s.slotNumber} style={styles.slotsGridItem}>
                                {renderSlotChip(s)}
                              </View>
                            ))}
                          </View>
                        )}
                      </View>
                    );
                  })()}
                </View>
              )}
            </Block>
          )}

          <PetAnchor id="contest.prizes">
          <Block title={t('tournament.prizeTable')} icon="trophy-outline">
            {d.prizeTiers.length ? (
              <>
                {d.prizeTiers.map((p, i) => (
                  <View key={i} style={[styles.prizeRow, i === 0 && styles.prizeTop]}>
                    <View style={[styles.rankBadge, i === 0 && { backgroundColor: palette.amber }]}>
                      <AppText weight="extrabold" size={12} color={i === 0 ? palette.ink : '#FFFFFF'}>{p.fromRank === p.toRank ? `#${p.fromRank}` : `#${p.fromRank}–${p.toRank}`}</AppText>
                    </View>
                    <AppText weight="semibold" size={13} theme={arena} style={{ flex: 1 }}>
                      {[p.amountPaise > 0 ? formatRupees(p.amountPaise) : null, L(p.rewardEn, p.rewardHi)].filter(Boolean).join(' + ')}
                    </AppText>
                  </View>
                ))}
                <AppText size={12} theme={arena} muted style={{ marginTop: 8 }}>
                  {t('tournament.fundedBy', { source: d.sponsorName ?? t(`tournament.funding.${d.fundingSource}`) })}
                </AppText>
              </>
            ) : (
              <AppText size={13} theme={arena} muted>{t('tournament.noPrizes')}</AppText>
            )}
          </Block>
          </PetAnchor>

          <PetAnchor id="contest.feeBreakdown">
            <Block title={t('tournament.feeBreakdown')} icon="receipt-outline">
              {d.entryMode === 'FREE' ? (
                <AppText size={13} theme={arena} muted>{t('tournament.freeEntry')}</AppText>
              ) : (
                <>
                  <KV k={t('tournament.entryFee')} v={coinPrice(d.entryFeePaise)} strong />
                  {d.platformFeePercent > 0 && <KV k={t('tournament.platformFee')} v={`${d.platformFeePercent}%`} />}
                </>
              )}
            </Block>
          </PetAnchor>

          <PetAnchor id="contest.schedule">
            <Block title={t('tournament.schedule')} icon="calendar-outline">
              <KV k={t('tournament.regOpens')} v={formatDateTime(d.registrationOpensAt, language)} />
              <KV k={t('tournament.regCloses')} v={formatDateTime(d.registrationClosesAt, language)} />
              <KV k={t('tournament.testStarts')} v={formatDateTime(d.startsAt, language)} />
              <KV k={t('tournament.testEnds')} v={formatDateTime(d.endsAt, language)} />
              <KV k={t('tournament.duration')} v={t('tournament.minutes', { count: d.durationMinutes })} />
            </Block>
          </PetAnchor>

          <PetAnchor id="contest.eligibility">
            <Block title={t('tournament.eligibility')} icon="people-outline">
              <AppText size={13} theme={arena}>{eligibility.length ? eligibility.join(' · ') : t('tournament.eligibleEveryone')}</AppText>
              {d.minParticipants > 1 && <AppText size={12} theme={arena} muted style={{ marginTop: 6 }}>{t('tournament.minParticipants', { count: d.minParticipants })}</AppText>}
            </Block>
          </PetAnchor>

          {(d.rulesEn || d.scoringEn) && (
            <PetAnchor id="contest.rules" style={{ gap: 14 }}>
              {d.rulesEn && <Block title={t('tournament.rules')} icon="list-outline"><Expandable text={L(d.rulesEn, d.rulesHi)} /></Block>}
              {d.scoringEn && <Block title={t('tournament.scoring')} icon="calculator-outline"><Expandable text={L(d.scoringEn, d.scoringHi)} /></Block>}
            </PetAnchor>
          )}
          {(d.refundPolicyEn || d.refundOnTie) && (
            <PetAnchor id="contest.refundPolicy">
              <Block title={t('tournament.refunds')} icon="return-up-back-outline">
                {d.refundOnTie && (
                  <View style={styles.tiePolicyBanner}>
                    <Ionicons name="shield-checkmark" size={16} color={palette.green} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <AppText weight="extrabold" size={12} color="#6EE7B7">
                        {t('tournament.tieRefundPolicy')}
                      </AppText>
                      <AppText size={12} color="#D1FAE5">
                        {t('tournament.tieRefundPolicyBody')}
                      </AppText>
                    </View>
                  </View>
                )}
                {d.refundPolicyEn && <Expandable text={L(d.refundPolicyEn, d.refundPolicyHi)} />}
              </Block>
            </PetAnchor>
          )}

          <Block title={t('tournament.ruleChanges')} icon="git-commit-outline">
            {d.ruleChanges.length ? (
              d.ruleChanges.map((r) => (
                <View key={r.id} style={{ marginBottom: 10 }}>
                  <AppText size={11} theme={arena} muted>{formatDateTime(r.createdAt, language)}</AppText>
                  <AppText size={13} theme={arena}>{L(r.summaryEn, r.summaryHi)}</AppText>
                </View>
              ))
            ) : (
              <AppText size={13} theme={arena} muted>{t('tournament.noRuleChanges')}</AppText>
            )}
          </Block>
        </View>
      </ScrollView>

      <PetAnchor id="contest.action" funnel="contest" style={[styles.footer, { paddingBottom: 16 + insetsBottom }]}>
        <View style={styles.footerContent}>
          <TournamentActions
            d={d}
            selectedSlot={validSelectedSlot}
            selectionUnavailable={selectionUnavailable}
            onClearSelectedSlot={() => setSelectedSlot(null)}
          />
        </View>
      </PetAnchor>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { paddingHorizontal: 20, paddingTop: 56, paddingBottom: 24 },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between' },
  roundBtn: { width: 48, height: 48, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
  countdown: { marginTop: 16, padding: 14, borderRadius: radius.md, backgroundColor: 'rgba(0,0,0,0.25)', alignSelf: 'flex-start' },
  statsRow: { flexDirection: 'row', gap: 10, marginTop: 16 },
  stat: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 12, borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.07)' },
  bar: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.15)', overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: palette.amber, borderRadius: 3 },
  trust: { flexDirection: 'row', gap: 12, alignItems: 'center', padding: 14, borderRadius: radius.md, backgroundColor: 'rgba(16,185,129,0.1)', borderWidth: 1, borderColor: 'rgba(16,185,129,0.25)' },
  block: { padding: 16, borderRadius: radius.lg, backgroundColor: '#0F1B3D', borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)' },
  blockHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  kv: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 4 },
  prizeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  prizeTop: { backgroundColor: 'rgba(245,158,11,0.08)', marginHorizontal: -8, paddingHorizontal: 8, borderRadius: 12 },
  rankBadge: { minWidth: 56, alignItems: 'center', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.1)' },
  footer: { paddingHorizontal: 20, paddingTop: 12, backgroundColor: '#050A1A', borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' },
  footerContent: { maxWidth: 920, width: '100%', alignSelf: 'center' },
  roomTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radius.pill,
    backgroundColor: arena.surfaceAlt,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  roomTabActive: { backgroundColor: palette.amber, borderColor: palette.amber },
  roomTabMine: { borderColor: palette.green, backgroundColor: 'rgba(16,185,129,0.16)' },
  activeRoomBox: { gap: 10, padding: 12, borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.03)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  roomMetaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  sidesSplit: { gap: 10 },
  sideBox: { gap: 7, padding: 10, borderRadius: radius.sm, backgroundColor: 'rgba(255,255,255,0.03)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)' },
  slotsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slotsGridItem: { width: '48.5%' },
  slotChip: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: MIN_TOUCH_TARGET, padding: 8, borderRadius: radius.sm, borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.2)', backgroundColor: 'rgba(255,255,255,0.02)' },
  slotChipBooked: { borderStyle: 'solid', borderColor: 'rgba(255,255,255,0.14)', backgroundColor: arena.surfaceAlt },
  slotChipMine: { borderStyle: 'solid', borderColor: palette.green, backgroundColor: 'rgba(16,185,129,0.14)' },
  slotChipSelected: { borderStyle: 'solid', borderColor: palette.amber, backgroundColor: 'rgba(245,158,11,0.16)' },
  slotNum: { width: 28, height: 28, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  tiePolicyBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, marginBottom: 10, borderRadius: radius.sm, backgroundColor: 'rgba(16,185,129,0.12)', borderWidth: 1, borderColor: 'rgba(16,185,129,0.32)' },
});
