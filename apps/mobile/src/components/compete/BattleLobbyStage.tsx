import { Ionicons } from '@expo/vector-icons';
import { pickLang, type DuelPlayerDto } from '@testwise/shared';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useAnimatedValue } from '../../lib/animated';
import { copyTextSafely } from '../../lib/clipboard';
import { API_URL } from '../../lib/api';
import { useSession } from '../../lib/session';
import { PetAnchor } from '../../pet/anchors';
import { palette, radius } from '../../theme/tokens';
import { useReducedMotion } from '../Motion';
import { AppText, Avatar, Button, MIN_TOUCH_TARGET, arena } from '../ui';

export type LobbyPhase = 'connecting' | 'searching' | 'hosting' | 'joined_waiting' | 'intro';

export interface LobbyAlternatives {
  broaderScope?: {
    level: 'topic' | 'chapter' | 'subject' | 'exam';
    id: string | null;
    nameEn: string;
    nameHi: string | null;
    availableCount: number;
  } | null;
  ghostAvailable?: boolean;
  ghostOpponentName?: string | null;
}

interface BattleLobbyStageProps {
  phase: LobbyPhase;
  connected: boolean;
  you: {
    name: string;
    rating: number;
    tierName: string;
    tierColor: string;
    avatarUrl: string | null;
  };
  opponent?: DuelPlayerDto | null;
  introCountdownSec?: number;
  isGhostMatch?: boolean;
  paidRoom?: boolean;
  paidEntryCoins?: number;
  paidPrizeCoins?: number;
  paidMatchedNotice?: boolean;
  friendHostMode?: boolean;
  inviteCode?: string;
  hostName?: string | null;
  waitedSec: number;
  ratingWindow: number | null;
  scopePills: string[];
  alternatives: LobbyAlternatives | null;
  ghostEnabled: boolean;
  leavingBusy?: boolean;
  onBroadenSearch: () => void;
  onStartGhost: () => void;
  onLeave: () => void;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function BattleLobbyStage({
  phase,
  connected,
  you,
  opponent,
  introCountdownSec = 3,
  isGhostMatch = false,
  paidRoom = false,
  paidEntryCoins,
  paidPrizeCoins,
  paidMatchedNotice = false,
  friendHostMode = false,
  inviteCode,
  hostName,
  waitedSec,
  ratingWindow,
  scopePills,
  alternatives,
  ghostEnabled,
  leavingBusy = false,
  onBroadenSearch,
  onStartGhost,
  onLeave,
}: BattleLobbyStageProps) {
  const { t } = useTranslation();
  const { language } = useSession();
  const { width } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const wide = width >= 680;
  const compact = width < 380;

  const [copiedMode, setCopiedMode] = useState<'code' | 'link' | null>(null);

  const stageEnter = useAnimatedValue(reducedMotion ? 1 : 0);
  const pulseA = useAnimatedValue(0);
  const pulseB = useAnimatedValue(0);
  const introLeftX = useAnimatedValue(reducedMotion ? 0 : -26);
  const introRightX = useAnimatedValue(reducedMotion ? 0 : 26);
  const countdownScale = useAnimatedValue(1);

  // Subtle entrance settle
  useEffect(() => {
    if (reducedMotion) {
      stageEnter.setValue(1);
      return;
    }
    stageEnter.setValue(0);
    Animated.timing(stageEnter, {
      toValue: 1,
      duration: 280,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [reducedMotion, stageEnter]);

  // Dual-ring sonar radar while connecting / waiting / hosting
  useEffect(() => {
    if (reducedMotion || phase === 'intro') {
      pulseA.setValue(0);
      pulseB.setValue(0);
      return;
    }
    pulseA.setValue(0);
    pulseB.setValue(0);
    const loopA = Animated.loop(
      Animated.timing(pulseA, {
        toValue: 1,
        duration: 1800,
        easing: Easing.out(Easing.quad),
        useNativeDriver: false,
      }),
    );
    const loopB = Animated.loop(
      Animated.sequence([
        Animated.delay(900),
        Animated.timing(pulseB, {
          toValue: 1,
          duration: 1800,
          easing: Easing.out(Easing.quad),
          useNativeDriver: false,
        }),
      ]),
    );
    loopA.start();
    loopB.start();
    return () => {
      loopA.stop();
      loopB.stop();
    };
  }, [phase, pulseA, pulseB, reducedMotion]);

  // Spring VS collision reveal when opponent joins
  useEffect(() => {
    if (phase !== 'intro') return;
    if (reducedMotion) {
      introLeftX.setValue(0);
      introRightX.setValue(0);
      return;
    }
    introLeftX.setValue(-28);
    introRightX.setValue(28);
    Animated.parallel([
      Animated.spring(introLeftX, {
        toValue: 0,
        tension: 64,
        friction: 10,
        useNativeDriver: false,
      }),
      Animated.spring(introRightX, {
        toValue: 0,
        tension: 64,
        friction: 10,
        useNativeDriver: false,
      }),
    ]).start();
  }, [introLeftX, introRightX, phase, reducedMotion]);

  // Crisp beat per countdown digit
  useEffect(() => {
    if (phase !== 'intro' || reducedMotion) return;
    countdownScale.setValue(1.18);
    Animated.timing(countdownScale, {
      toValue: 1,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [countdownScale, introCountdownSec, phase, reducedMotion]);

  const buildShareUrl = () => {
    if (!inviteCode) return '';
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin) {
      return `${window.location.origin}/arena?join=${encodeURIComponent(inviteCode)}`;
    }
    const base = API_URL.replace(/\/$/, '');
    return `${base}/arena?join=${encodeURIComponent(inviteCode)}`;
  };

  const handleCopy = async (kind: 'code' | 'link') => {
    if (!inviteCode) return;
    const text = kind === 'code' ? inviteCode : buildShareUrl();
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopiedMode(kind);
      setTimeout(() => setCopiedMode((cur) => (cur === kind ? null : cur)), 2000);
    }
  };

  const handleShare = async () => {
    if (!inviteCode) return;
    const msg = `${t('duels.shareText', { code: inviteCode })}\n${buildShareUrl()}`;
    try {
      await Share.share({ message: msg });
    } catch {
      await handleCopy('link');
    }
  };

  const ringAScale = pulseA.interpolate({ inputRange: [0, 1], outputRange: [0.68, 1.55] });
  const ringAOpacity = pulseA.interpolate({ inputRange: [0, 1], outputRange: [0.62, 0] });
  const ringBScale = pulseB.interpolate({ inputRange: [0, 1], outputRange: [0.68, 1.55] });
  const ringBOpacity = pulseB.interpolate({ inputRange: [0, 1], outputRange: [0.48, 0] });

  const stepIndex = phase === 'connecting' ? 0 : phase === 'intro' ? 2 : 1;
  const steps = [
    t('duels.stepLink'),
    friendHostMode ? t('duels.stepCode') : t('duels.stepMatch'),
    t('duels.stepReady'),
  ];

  const headline =
    phase === 'intro'
      ? t('duels.getReady')
      : paidMatchedNotice
        ? t('duels.paidMatchedWait')
        : phase === 'joined_waiting'
          ? t('duels.joinedWaiting', { name: hostName || 'Host' })
          : friendHostMode && inviteCode
            ? t('duels.hostTitle')
            : phase === 'connecting'
              ? t('duels.connecting')
              : paidRoom
                ? t('coinDuels.waiting')
                : t('duels.searching');

  const statusLine =
    phase === 'connecting'
      ? t('duels.establishingLink')
      : phase === 'joined_waiting'
        ? t('duels.waitingHost')
        : friendHostMode
          ? t('duels.waitingFriend')
          : ratingWindow
            ? t('duels.scanningNearby', { window: ratingWindow })
            : paidRoom && paidEntryCoins != null
              ? t('coinDuels.waitingBody', { coins: paidEntryCoins })
              : t('duels.searchingFor', { s: waitedSec });

  return (
    <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
      <Animated.View
        style={[
          styles.shell,
          {
            opacity: stageEnter,
            transform: [
              {
                translateY: stageEnter.interpolate({
                  inputRange: [0, 1],
                  outputRange: [reducedMotion ? 0 : 12, 0],
                }),
              },
            ],
          },
        ]}
      >
        {/* Top Lobby Control Strip */}
        <View style={styles.topBar}>
          {phase !== 'intro' ? (
            <Pressable
              onPress={onLeave}
              disabled={leavingBusy}
              accessibilityRole="button"
              accessibilityLabel={t('duels.cancel')}
              style={styles.backBtn}
            >
              <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
            </Pressable>
          ) : (
            <View style={{ width: MIN_TOUCH_TARGET }} />
          )}

          <View style={styles.signalPill}>
            <View
              style={[
                styles.signalDot,
                { backgroundColor: connected ? palette.green : palette.amber },
              ]}
            />
            <AppText size={12} weight="bold" color={connected ? '#A7F3D0' : '#FDE68A'}>
              {connected ? t('duels.liveServer') : t('duels.reconnectingLink')}
            </AppText>
          </View>

          <AppText numeric size={13} weight="extrabold" color="#CBD5E1">
            {phase === 'intro' ? '' : formatClock(waitedSec)}
          </AppText>
        </View>

        {/* Disconnected Warning Banner */}
        {!connected && (
          <View style={styles.reconnectBanner}>
            <Ionicons name="wifi-outline" size={16} color={palette.ink} />
            <AppText size={12} weight="bold" color={palette.ink} style={{ flex: 1 }}>
              {t('duels.disconnected')}
            </AppText>
          </View>
        )}

        {/* Headline + Scope Summary */}
        <View style={styles.titleBlock}>
          {isGhostMatch && (
            <View style={styles.ghostBadge}>
              <Ionicons name="radio-outline" size={14} color={palette.amber} />
              <AppText size={11} weight="bold" color={palette.amber}>
                {t('compete.ghostDisclosure')}
              </AppText>
            </View>
          )}
          <AppText
            weight="extrabold"
            size={compact ? 22 : 26}
            color="#FFFFFF"
            style={{ textAlign: 'center', letterSpacing: -0.4 }}
          >
            {headline}
          </AppText>
          {phase !== 'intro' && (
            <AppText size={14} color="#CBD5E1" style={{ textAlign: 'center', maxWidth: 420 }}>
              {statusLine}
            </AppText>
          )}
          {scopePills.length > 0 && (
            <View style={styles.pillRow}>
              {scopePills.map((label, idx) => (
                <View key={`${label}-${idx}`} style={styles.specPill}>
                  <AppText size={12} weight="bold" color="#E2E8F0">
                    {label}
                  </AppText>
                </View>
              ))}
              {paidRoom && paidPrizeCoins != null && (
                <View style={[styles.specPill, styles.prizePill]}>
                  <AppText size={12} weight="extrabold" color="#6EE7B7">
                    {t('coinDuels.prize')}: {paidPrizeCoins}
                  </AppText>
                </View>
              )}
            </View>
          )}
        </View>

        {/* Two-Slot Floodlit Duel Stage */}
        <PetAnchor
          id={phase === 'intro' ? 'duel.intro.players' : 'duel.waiting'}
          style={{ alignSelf: 'stretch' }}
        >
          <View style={[styles.duelStage, wide && styles.duelStageWide]}>
            {/* Left Fighter Card (You) */}
            <Animated.View
              style={[
                styles.fighterCard,
                { transform: [{ translateX: phase === 'intro' ? introLeftX : 0 }] },
              ]}
            >
              <Avatar
                name={you.name}
                uri={you.avatarUrl}
                borderColor={you.tierColor}
                size={wide ? 72 : 60}
              />
              <View style={styles.fighterMeta}>
                <AppText weight="extrabold" size={15} color="#FFFFFF" numberOfLines={1}>
                  {you.name}
                </AppText>
                <AppText numeric size={12} weight="bold" color={you.tierColor}>
                  {you.rating} · {you.tierName}
                </AppText>
              </View>
            </Animated.View>

            {/* Center Sonar / VS Crest */}
            <View style={styles.conduitWrap}>
              {phase !== 'intro' && (
                <>
                  <Animated.View
                    style={[
                      styles.sonarRing,
                      { transform: [{ scale: ringAScale }], opacity: ringAOpacity },
                    ]}
                  />
                  <Animated.View
                    style={[
                      styles.sonarRingSecondary,
                      { transform: [{ scale: ringBScale }], opacity: ringBOpacity },
                    ]}
                  />
                </>
              )}
              <View style={[styles.vsCrest, phase === 'intro' && styles.vsCrestHot]}>
                {phase === 'intro' ? (
                  <AppText numeric weight="extrabold" size={20} color={palette.ink}>
                    {t('duels.vs')}
                  </AppText>
                ) : (
                  <Ionicons
                    name={friendHostMode ? 'people' : 'flash'}
                    size={22}
                    color={palette.amber}
                  />
                )}
              </View>
            </View>

            {/* Right Opponent Card */}
            {opponent ? (
              <Animated.View
                style={[
                  styles.fighterCard,
                  styles.fighterMatched,
                  { transform: [{ translateX: phase === 'intro' ? introRightX : 0 }] },
                ]}
              >
                <Avatar
                  name={opponent.name}
                  uri={opponent.avatarUrl}
                  borderColor={opponent.frameColor ?? opponent.color}
                  size={wide ? 72 : 60}
                />
                <View style={styles.fighterMeta}>
                  <AppText weight="extrabold" size={15} color="#FFFFFF" numberOfLines={1}>
                    {opponent.name}
                  </AppText>
                  <AppText numeric size={12} weight="bold" color={palette.amber}>
                    {opponent.rating} · {opponent.tier}
                  </AppText>
                </View>
              </Animated.View>
            ) : (
              <View style={[styles.fighterCard, styles.opponentScanningCard]}>
                <View style={styles.scanAvatarSlot}>
                  <Ionicons
                    name={friendHostMode ? 'person-add-outline' : 'radio-outline'}
                    size={26}
                    color="#93C5FD"
                  />
                </View>
                <View style={styles.fighterMeta}>
                  <AppText weight="bold" size={14} color="#E2E8F0" numberOfLines={2} style={{ textAlign: 'center' }}>
                    {friendHostMode ? t('duels.waitingFriendSlot') : t('duels.openSeat')}
                  </AppText>
                  <AppText numeric size={12} color="#93C5FD">
                    {ratingWindow ? `±${ratingWindow} Elo` : t('duels.stepReady')}
                  </AppText>
                </View>
              </View>
            )}
          </View>
        </PetAnchor>

        {/* VS Countdown Beat OR Stepped Telemetry Rail */}
        {phase === 'intro' ? (
          <PetAnchor id="duel.intro.countdown">
            <View style={styles.countdownWrap}>
              <Animated.View style={{ transform: [{ scale: countdownScale }] }}>
                <AppText numeric weight="extrabold" size={64} color={palette.amber}>
                  {introCountdownSec}
                </AppText>
              </Animated.View>
            </View>
          </PetAnchor>
        ) : (
          <View style={styles.railCard}>
            <View style={styles.stepRow}>
              {steps.map((label, idx) => {
                const done = idx < stepIndex;
                const active = idx === stepIndex;
                return (
                  <View key={label} style={styles.stepItem}>
                    <View
                      style={[
                        styles.stepNode,
                        done && styles.stepNodeDone,
                        active && styles.stepNodeActive,
                      ]}
                    >
                      {done ? (
                        <Ionicons name="checkmark" size={14} color={palette.ink} />
                      ) : (
                        <AppText
                          numeric
                          size={11}
                          weight="extrabold"
                          color={active ? palette.ink : '#CBD5E1'}
                        >
                          {idx + 1}
                        </AppText>
                      )}
                    </View>
                    <AppText
                      size={11}
                      weight={active ? 'extrabold' : 'semibold'}
                      color={done || active ? '#FFFFFF' : '#93C5FD'}
                      numberOfLines={1}
                    >
                      {label}
                    </AppText>
                  </View>
                );
              })}
            </View>
            <AppText size={12} color="#CBD5E1" style={{ textAlign: 'center' }}>
              {paidRoom
                ? t('duels.escrowHoldHint')
                : friendHostMode
                  ? t('duels.hostBody')
                  : t('duels.botFallbackHint')}
            </AppText>
          </View>
        )}

        {/* Friend Invite Ticket with One-Tap HTTP-Safe Copy & Share */}
        {friendHostMode && inviteCode && phase !== 'intro' && (
          <View style={styles.inviteTicket}>
            <View style={styles.ticketCodeBox}>
              <AppText
                numeric
                weight="extrabold"
                size={32}
                color={palette.amber}
                style={{ letterSpacing: 5 }}
              >
                {inviteCode}
              </AppText>
            </View>
            <View style={styles.ticketActions}>
              <Button
                title={copiedMode === 'code' ? t('duels.copied') : t('duels.copyCode')}
                icon={copiedMode === 'code' ? 'checkmark-circle' : 'copy-outline'}
                variant="light"
                size="md"
                onPress={() => void handleCopy('code')}
                style={{ flex: 1 }}
              />
              <Button
                title={copiedMode === 'link' ? t('duels.copied') : t('duels.copyLink')}
                icon={copiedMode === 'link' ? 'checkmark-circle' : 'link-outline'}
                variant="secondary"
                size="md"
                onPress={() => void handleCopy('link')}
                style={{ flex: 1 }}
              />
              {Platform.OS !== 'web' && (
                <Button
                  title={t('duels.shareCode')}
                  icon="share-outline"
                  variant="ghost"
                  theme={arena}
                  size="md"
                  onPress={() => void handleShare()}
                />
              )}
            </View>
          </View>
        )}

        {/* Broader Search & Recorded Replay Alternatives */}
        {alternatives && phase === 'searching' && (
          <View style={styles.altBox}>
            <AppText size={13} weight="extrabold" color="#FFFFFF" style={{ textAlign: 'center' }}>
              {t('compete.states.noOpponentTitle')}
            </AppText>
            {alternatives.broaderScope && (
              <Button
                size="md"
                variant="light"
                title={t('compete.broadenSearch', {
                  name: pickLang(
                    alternatives.broaderScope.nameEn,
                    alternatives.broaderScope.nameHi,
                    language,
                  ),
                })}
                onPress={onBroadenSearch}
              />
            )}
            {alternatives.ghostAvailable && ghostEnabled && (
              <Button
                size="md"
                variant="secondary"
                title={t('compete.playRecordedGhost', {
                  name: alternatives.ghostOpponentName ?? 'Recorded Student',
                })}
                onPress={onStartGhost}
              />
            )}
          </View>
        )}

        {/* Primary Cancel / Refund Action */}
        {phase !== 'intro' && (
          <Button
            title={
              paidRoom
                ? t('duels.leaveAndRefund')
                : friendHostMode
                  ? t('compete.friendConfig.cancelInvite')
                  : t('duels.cancel')
            }
            variant="ghost"
            theme={arena}
            loading={leavingBusy}
            onPress={onLeave}
            style={styles.cancelPill}
          />
        )}
      </Animated.View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
    paddingBottom: 40,
  },
  shell: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    alignItems: 'center',
    gap: 18,
  },
  topBar: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  backBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: 14,
    backgroundColor: arena.surfaceAlt,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  signalPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    minHeight: 36,
    borderRadius: radius.pill,
    backgroundColor: arena.surface,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  signalDot: { width: 8, height: 8, borderRadius: 4 },
  reconnectBanner: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: palette.amber,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  titleBlock: { alignItems: 'center', gap: 8, width: '100%' },
  ghostBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(245,158,11,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.35)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  specPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: arena.surfaceAlt,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  prizePill: {
    backgroundColor: 'rgba(16,185,129,0.14)',
    borderColor: 'rgba(52,211,153,0.4)',
  },
  duelStage: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  duelStageWide: { gap: 18 },
  fighterCard: {
    flex: 1,
    minWidth: 0,
    minHeight: 152,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: arena.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    paddingVertical: 18,
    paddingHorizontal: 12,
  },
  fighterMatched: {
    borderColor: 'rgba(52,211,153,0.45)',
    backgroundColor: arena.surfaceAlt,
  },
  opponentScanningCard: {
    borderStyle: 'dashed',
    borderColor: 'rgba(96,165,250,0.42)',
    backgroundColor: arena.surface,
  },
  scanAvatarSlot: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(59,130,246,0.16)',
    borderWidth: 2,
    borderColor: 'rgba(96,165,250,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fighterMeta: { alignItems: 'center', gap: 3, width: '100%' },
  cancelPill: {
    minWidth: 200,
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  conduitWrap: {
    width: 58,
    height: 58,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sonarRing: {
    position: 'absolute',
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 2,
    borderColor: 'rgba(245,158,11,0.55)',
  },
  sonarRingSecondary: {
    position: 'absolute',
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 1.5,
    borderColor: 'rgba(96,165,250,0.48)',
  },
  vsCrest: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: arena.surfaceAlt,
    borderWidth: 2,
    borderColor: palette.amber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vsCrestHot: {
    backgroundColor: palette.amber,
    borderColor: '#FDE68A',
  },
  countdownWrap: {
    minHeight: 84,
    alignItems: 'center',
    justifyContent: 'center',
  },
  railCard: {
    width: '100%',
    backgroundColor: arena.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    padding: 16,
    gap: 12,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  stepItem: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  stepNode: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: arena.surfaceAlt,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNodeDone: {
    backgroundColor: palette.green,
    borderColor: palette.green,
  },
  stepNodeActive: {
    backgroundColor: palette.amber,
    borderColor: palette.amber,
  },
  inviteTicket: {
    width: '100%',
    backgroundColor: arena.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.38)',
    padding: 16,
    gap: 14,
    alignItems: 'center',
  },
  ticketCodeBox: {
    width: '100%',
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: palette.amber,
    backgroundColor: 'rgba(245,158,11,0.08)',
    alignItems: 'center',
  },
  ticketActions: {
    width: '100%',
    flexDirection: 'row',
    gap: 10,
  },
  altBox: {
    width: '100%',
    padding: 16,
    borderRadius: radius.lg,
    backgroundColor: arena.surfaceAlt,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    gap: 10,
  },
});
