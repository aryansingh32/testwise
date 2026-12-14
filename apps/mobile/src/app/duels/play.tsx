import { Ionicons } from '@expo/vector-icons';
import {
  pickLang,
  type DuelFinishedDto,
  type DuelPlayerDto,
  type DuelQuestionDto,
  type DuelQuestionResultDto,
} from '@testwise/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

const fmtPts = (n: number) => String(Math.round(n * 100) / 100);
import {
  BattleLobbyStage,
  type LobbyAlternatives,
} from '../../components/compete/BattleLobbyStage';
import { BattleResultView } from '../../components/compete/BattleResultView';
import { MotionCue, useReducedMotion } from '../../components/Motion';
import { QuestionContentRenderer } from '../../components/QuestionContentRenderer';
import {
  AppText,
  Avatar,
  Button,
  MIN_TOUCH_TARGET,
  Screen,
  arena,
  useFont,
} from '../../components/ui';
import { useWindowClass } from '../../components/WebShell';
import { Alert } from '../../lib/alert';
import { useAnimatedValue } from '../../lib/animated';
import { api } from '../../lib/api';
import { duelSocket, emitAck } from '../../lib/duelSocket';
import { useNow } from '../../lib/format';
import { useSession } from '../../lib/session';
import { PetAnchor } from '../../pet/anchors';
import { usePetPage } from '../../pet/PetProvider';
import { palette, radius } from '../../theme/tokens';

type Phase =
  | 'connecting'
  | 'searching'
  | 'hosting'
  | 'joined_waiting'
  | 'intro'
  | 'question'
  | 'finished'
  | 'error';

export default function DuelPlayScreen() {
  const { t } = useTranslation();
  const { user, language, config } = useSession();
  const font = useFont();
  const params = useLocalSearchParams<{
    examId?: string;
    subjectId?: string;
    chapterId?: string;
    topicId?: string;
    subtopicId?: string;
    difficulty?: string;
    language?: string;
    format?: string;
    questionCount?: string;
    ranked?: string;
    examLabel?: string;
    subjectLabel?: string;
    topicLabel?: string;
    myRating?: string;
    host?: string;
    code?: string;
    join?: string;
    paid?: string;
    room?: string;
    entry?: string;
    prize?: string;
    duelId?: string;
  }>();

  const [phase, setPhase] = useState<Phase>('connecting');
  const [connected, setConnected] = useState(() => duelSocket().connected);
  const [waited, setWaited] = useState(0);
  const [ratingWindow, setRatingWindow] = useState<number | null>(null);
  const [alternatives, setAlternatives] = useState<LobbyAlternatives | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorActionKind, setErrorActionKind] = useState<'retry' | 'ended' | 'pool' | null>(null);
  const [paidMatchedNotice, setPaidMatchedNotice] = useState(false);
  const [joinedHostName, setJoinedHostName] = useState<string | null>(null);
  const [leavingBusy, setLeavingBusy] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  const [duelId, setDuelId] = useState<string | null>(params.host ?? params.duelId ?? null);
  const [matched, setMatched] = useState<{
    you: DuelPlayerDto;
    opponent: DuelPlayerDto;
    startsAt: number;
    secondsPerQuestion: number;
    isGhost?: boolean;
    format?: string;
  } | null>(null);
  const [question, setQuestion] = useState<DuelQuestionDto | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [numericDraft, setNumericDraft] = useState('');
  const [oppAnswered, setOppAnswered] = useState(false);
  const [reveal, setReveal] = useState<DuelQuestionResultDto | null>(null);
  const [scores, setScores] = useState({ you: 0, opponent: 0 });
  const [finished, setFinished] = useState<DuelFinishedDto | null>(null);
  const [rematchState, setRematchState] = useState<'idle' | 'waiting' | 'offered' | 'declined'>('idle');
  const [offerFrom, setOfferFrom] = useState<string | null>(null);

  const scrollRef = useRef<ScrollView>(null);
  const clockOffsetRef = useRef(0);
  const now = useNow(200);
  const timerBar = useAnimatedValue(1);
  const reducedMotion = useReducedMotion();
  const wide = useWindowClass() === 'expanded';

  const duelIdRef = useRef(duelId);
  duelIdRef.current = duelId;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const matchedRef = useRef(false);

  const isActiveBattle = phase === 'intro' || phase === 'question';

  usePetPage({
    route: '/duels/play',
    pageKey: 'duels_play',
    viewState: phase,
    dark: true,
    mode: isActiveBattle ? 'quiet_help_only' : 'contextual_full',
  });

  // Live waiting clock tick so elapsed timer advances smoothly every second even before first server tick
  useEffect(() => {
    if (phase !== 'searching' && phase !== 'hosting' && phase !== 'joined_waiting') return;
    const id = setInterval(() => setWaited((w) => w + 1), 1000);
    return () => clearInterval(id);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'question' || !question) return;
    if (reducedMotion) {
      timerBar.setValue(0);
      return;
    }
    const offset = new Date(question.serverNow).getTime() - Date.now();
    clockOffsetRef.current = offset;
    const remain = Math.max(0, new Date(question.endsAt).getTime() - (Date.now() + offset));
    timerBar.setValue(remain / ((matched?.secondsPerQuestion ?? 20) * 1000));
    Animated.timing(timerBar, {
      toValue: 0,
      duration: remain,
      easing: Easing.linear,
      useNativeDriver: false,
    }).start();
  }, [matched?.secondsPerQuestion, phase, question, reducedMotion, timerBar]);

  const joinPayload = useCallback(
    (override?: Partial<Record<string, string | number | undefined>>) => ({
      examId: override?.examId !== undefined ? override.examId || undefined : params.examId || undefined,
      subjectId:
        override?.subjectId !== undefined ? override.subjectId || undefined : params.subjectId || undefined,
      chapterId:
        override?.chapterId !== undefined ? override.chapterId || undefined : params.chapterId || undefined,
      topicId: override?.topicId !== undefined ? override.topicId || undefined : params.topicId || undefined,
      subtopicId:
        override?.subtopicId !== undefined ? override.subtopicId || undefined : params.subtopicId || undefined,
      difficulty: params.difficulty || undefined,
      language: params.language || (language === 'HI' ? 'HI' : 'EN'),
      format: override?.format || params.format || undefined,
      questionCount: params.questionCount ? Number(params.questionCount) : undefined,
    }),
    [
      language,
      params.chapterId,
      params.difficulty,
      params.examId,
      params.format,
      params.language,
      params.questionCount,
      params.subjectId,
      params.subtopicId,
      params.topicId,
    ],
  );

  useEffect(() => {
    const s = duelSocket();
    let unmounted = false;
    matchedRef.current = false;
    setPhase('connecting');
    setErrorMsg(null);
    setErrorActionKind(null);
    setWaited(0);
    setAlternatives(null);
    setPaidMatchedNotice(false);
    setJoinedHostName(null);

    const connectGuard = setTimeout(() => {
      if (!unmounted && !s.connected && phaseRef.current === 'connecting') {
        setConnected(false);
        setErrorMsg(t('duels.connectHint'));
        setErrorActionKind('retry');
        setPhase('error');
      }
    }, 10_000);

    const startEntry = () => {
      clearTimeout(connectGuard);
      if (unmounted) return;
      setConnected(true);
      if (params.duelId) {
        s.emit('duel:state', { duelId: params.duelId }, (res?: { active?: boolean; duelId?: string | null }) => {
          if (unmounted || matchedRef.current) return;
          if (!res?.active) {
            setErrorMsg(t('duels.battleEndedBody'));
            setErrorActionKind('ended');
            setPhase('error');
          }
        });
      } else if (params.paid && params.room) {
        setPhase('searching');
        s.emit('duel:state', { duelId: params.host ?? undefined });
      } else if (params.join) {
        setPhase('searching');
        void emitAck<{ ok: boolean; error?: string }>('challenge:join', { code: params.join }).then((res) => {
          if (unmounted || matchedRef.current) return;
          if (!res?.ok) {
            setErrorMsg(res?.error || t('errors.unknown'));
            setErrorActionKind('retry');
            setPhase('error');
          }
        });
      } else if (params.host) {
        setPhase('hosting');
        void emitAck<{ ok: boolean; error?: string }>('challenge:wait', { duelId: params.host }).then((res) => {
          if (unmounted || matchedRef.current) return;
          if (!res?.ok) {
            setErrorMsg(res?.error || t('errors.unknown'));
            setErrorActionKind('retry');
            setPhase('error');
          }
        });
      } else {
        setPhase('searching');
        void emitAck<{ ok: boolean; error?: string; availability?: { suggestedBroaderScope?: LobbyAlternatives['broaderScope'] } }>(
          'queue:join',
          joinPayload(),
        ).then((res) => {
          if (unmounted || matchedRef.current) return;
          if (!res?.ok) {
            if (res?.availability?.suggestedBroaderScope) {
              setAlternatives({ broaderScope: res.availability.suggestedBroaderScope });
            }
            setErrorMsg(res?.error || t('compete.states.noQuestionsBody'));
            setErrorActionKind('pool');
            setPhase('error');
          }
        });
      }
    };

    const onDisconnect = () => {
      if (!unmounted) setConnected(false);
    };
    const onConnectError = (err: Error) => {
      clearTimeout(connectGuard);
      if (unmounted) return;
      setConnected(false);
      if (phaseRef.current === 'connecting') {
        setErrorMsg(err?.message === 'Unauthorized' ? t('duels.connectHint') : err?.message || t('duels.connectHint'));
        setErrorActionKind('retry');
        setPhase('error');
      }
    };
    const onConnect = () => {
      clearTimeout(connectGuard);
      if (unmounted) return;
      setConnected(true);
      if (duelIdRef.current && (phaseRef.current === 'question' || phaseRef.current === 'intro')) {
        s.emit('duel:state', { duelId: duelIdRef.current });
      }
    };

    const onSearching = (p: { waitedSec: number; ratingWindow?: number }) => {
      if (unmounted) return;
      setPhase('searching');
      setWaited(p.waitedSec);
      if (p.ratingWindow) setRatingWindow(p.ratingWindow);
    };

    const onAlternatives = (offer: LobbyAlternatives) => {
      if (!unmounted) setAlternatives(offer);
    };

    const onQueueError = (p: { message: string }) => {
      clearTimeout(connectGuard);
      if (unmounted) return;
      setErrorMsg(p.message);
      setErrorActionKind('pool');
      setPhase('error');
    };

    const onChallengeJoined = (p: { duelId: string; waitingForHost?: boolean; hostName?: string }) => {
      if (unmounted) return;
      setDuelId(p.duelId);
      setJoinedHostName(p.hostName ?? null);
      setPhase('joined_waiting');
    };

    const onPaidMatched = () => {
      if (!unmounted) setPaidMatchedNotice(true);
    };

    const onPaidCancelled = () => {
      clearTimeout(connectGuard);
      Alert.alert(t('duels.cancelled'));
      if (router.canGoBack()) router.back();
      else router.replace('/arena');
    };

    const onMatched = (p: {
      duelId: string;
      you: DuelPlayerDto;
      opponent: DuelPlayerDto;
      secondsPerQuestion: number;
      startsAt: string;
      serverNow?: string;
      scores?: { you: number; opponent: number };
      isGhost?: boolean;
      format?: string;
    }) => {
      clearTimeout(connectGuard);
      if (unmounted) return;
      matchedRef.current = true;
      if (p.serverNow) {
        clockOffsetRef.current = new Date(p.serverNow).getTime() - Date.now();
      }
      setDuelId(p.duelId);
      setMatched({
        you: p.you,
        opponent: p.opponent,
        startsAt: new Date(p.startsAt).getTime(),
        secondsPerQuestion: p.secondsPerQuestion,
        isGhost: p.isGhost,
        format: p.format,
      });
      setScores(p.scores ?? { you: 0, opponent: 0 });
      setFinished(null);
      setRematchState('idle');
      setOfferFrom(null);
      setAlternatives(null);
      setPaidMatchedNotice(false);
      setPhase('intro');
    };

    const onQuestion = (q: DuelQuestionDto & { alreadyAnswered?: string | null }) => {
      if (unmounted) return;
      clockOffsetRef.current = new Date(q.serverNow).getTime() - Date.now();
      setQuestion(q);
      setPicked(q.alreadyAnswered ?? null);
      setNumericDraft('');
      setOppAnswered(false);
      setReveal(null);
      setPhase('question');
    };

    const onOppAnswered = () => {
      if (!unmounted) setOppAnswered(true);
    };

    const onReveal = (r: DuelQuestionResultDto) => {
      if (unmounted) return;
      setReveal(r);
      setScores(r.scores);
    };

    const onFinished = (f: DuelFinishedDto) => {
      if (unmounted) return;
      setFinished(f);
      setScores(f.scores);
      setPhase('finished');
    };

    const onRematchOffer = (p: { from?: string; fromName?: string }) => {
      if (unmounted) return;
      setOfferFrom(p.from ?? p.fromName ?? 'Opponent');
      setRematchState('offered');
    };

    const onRematchDeclined = () => {
      if (!unmounted) setRematchState('declined');
    };

    s.on('connect', onConnect);
    s.on('connect_error', onConnectError);
    s.on('disconnect', onDisconnect);
    s.on('queue:searching', onSearching);
    s.on('queue:alternatives', onAlternatives);
    s.on('queue:error', onQueueError);
    s.on('challenge:joined', onChallengeJoined);
    s.on('paid:matched', onPaidMatched);
    s.on('paid:cancelled', onPaidCancelled);
    s.on('duel:matched', onMatched);
    s.on('duel:question', onQuestion);
    s.on('duel:opponent_answered', onOppAnswered);
    s.on('duel:question_result', onReveal);
    s.on('duel:finished', onFinished);
    s.on('rematch:offer', onRematchOffer);
    s.on('rematch:declined', onRematchDeclined);

    if (s.connected) {
      startEntry();
    } else {
      s.once('connect', startEntry);
      s.connect();
    }

    return () => {
      unmounted = true;
      clearTimeout(connectGuard);
      if (phaseRef.current === 'searching' && !params.paid) {
        s.emit('queue:leave');
      } else if (phaseRef.current === 'hosting') {
        s.emit('challenge:unwait');
      }
      s.off('connect', startEntry);
      s.off('connect', onConnect);
      s.off('connect_error', onConnectError);
      s.off('disconnect', onDisconnect);
      s.off('queue:searching', onSearching);
      s.off('queue:alternatives', onAlternatives);
      s.off('queue:error', onQueueError);
      s.off('challenge:joined', onChallengeJoined);
      s.off('paid:matched', onPaidMatched);
      s.off('paid:cancelled', onPaidCancelled);
      s.off('duel:matched', onMatched);
      s.off('duel:question', onQuestion);
      s.off('duel:opponent_answered', onOppAnswered);
      s.off('duel:question_result', onReveal);
      s.off('duel:finished', onFinished);
      s.off('rematch:offer', onRematchOffer);
      s.off('rematch:declined', onRematchDeclined);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.duelId, params.host, params.join, params.paid, params.room, retryNonce]);

  const leave = useCallback(async () => {
    if (isActiveBattle && duelId) {
      Alert.alert(t('duels.leaveTitle'), t('duels.leaveBody'), [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('duels.leave'),
          style: 'destructive',
          onPress: () => {
            duelSocket().emit('duel:forfeit', { duelId });
            if (router.canGoBack()) router.back();
            else router.replace('/arena');
          },
        },
      ]);
      return;
    }
    if (params.paid && params.room && phase === 'searching') {
      setLeavingBusy(true);
      try {
        await api(`/v1/duels/paid/rooms/${encodeURIComponent(params.room)}/leave`, { method: 'POST' });
      } catch (e) {
        Alert.alert(t('coinDuels.title'), (e as Error).message || t('errors.unknown'));
      } finally {
        setLeavingBusy(false);
      }
      if (router.canGoBack()) router.back();
      else router.replace('/arena?tab=stake_duel');
      return;
    }
    if (params.host && phase === 'hosting') {
      duelSocket().emit('challenge:cancel', { duelId: params.host });
    } else if (phase === 'searching') {
      duelSocket().emit('queue:leave');
    }
    if (router.canGoBack()) router.back();
    else router.replace('/arena');
  }, [duelId, isActiveBattle, params.host, params.paid, params.room, phase, t]);

  const retryConnection = useCallback(() => {
    const s = duelSocket();
    s.disconnect();
    setRetryNonce((n) => n + 1);
  }, []);

  const submitChoice = (label: string, numericValue?: number) => {
    if (!duelId || !question || picked || reveal) return;
    setPicked(label);
    duelSocket().emit('duel:answer', {
      duelId,
      index: question.index,
      label,
      ...(numericValue !== undefined ? { numericValue } : {}),
    });
  };

  const handleBroadenSearch = () => {
    if (!alternatives?.broaderScope) return;
    const s = duelSocket();
    const level = alternatives.broaderScope.level;
    setAlternatives(null);
    setErrorMsg(null);
    setPhase('searching');
    s.emit('queue:leave');
    const override =
      level === 'topic'
        ? { subtopicId: '' }
        : level === 'chapter'
          ? { topicId: '', subtopicId: '', format: 'CHAPTER_BATTLE' }
          : level === 'subject'
            ? { chapterId: '', topicId: '', subtopicId: '', format: 'SUBJECT_BATTLE' }
            : { subjectId: '', chapterId: '', topicId: '', subtopicId: '', format: 'QUICK_BATTLE' };
    void emitAck<{ ok: boolean; error?: string }>('queue:join', joinPayload(override)).then((res) => {
      if (!res?.ok) {
        setErrorMsg(res?.error || t('compete.states.noQuestionsBody'));
        setErrorActionKind('pool');
        setPhase('error');
      }
    });
  };

  const handleStartGhost = () => {
    void emitAck<{ ok: boolean; error?: string }>('queue:start_ghost', joinPayload()).then((res) => {
      if (!res?.ok) {
        Alert.alert(t('compete.states.noOpponentTitle'), res?.error || t('errors.unknown'));
      }
    });
  };

  const scopePills = [
    params.examLabel || null,
    params.topicLabel || params.subjectLabel || (!params.paid && !params.host ? t('compete.mixedSubjects') : null),
    params.questionCount ? `${params.questionCount} Qs` : null,
    params.ranked === '0' ? 'Practice' : params.paid ? t('compete.modes.stake_duel') : null,
  ].filter(Boolean) as string[];

  const tiers = config?.['duels.settings']?.tiers ?? [];
  const parsedRating = params.myRating ? Number(params.myRating) : NaN;
  const myRating = Number.isFinite(parsedRating) ? parsedRating : 1200;
  const myTier =
    [...tiers].reverse().find((tr) => myRating >= tr.minRating) ??
    tiers[0] ?? { name: 'Bronze', color: palette.amber };
  const tierColor =
    myTier.color?.toLowerCase() === '#b45309' ? palette.amber : myTier.color || palette.amber;

  // Error & Recovery State
  if (phase === 'error') {
    const endedTitle = errorActionKind === 'ended' ? t('duels.battleEndedTitle') : null;
    const retryTitle = errorActionKind === 'retry' ? t('duels.connectFailed') : null;
    return (
      <Screen theme={arena}>
        <View style={styles.center}>
          <View style={styles.errorIconCircle}>
            <Ionicons
              name={errorActionKind === 'retry' ? 'cloud-offline-outline' : 'alert-circle-outline'}
              size={34}
              color={palette.amber}
            />
          </View>
          <AppText weight="extrabold" size={20} color="#FFFFFF" style={{ textAlign: 'center' }}>
            {endedTitle ?? retryTitle ?? t('compete.states.noQuestionsTitle')}
          </AppText>
          <AppText size={14} color="#CBD5E1" style={{ textAlign: 'center', maxWidth: 360 }}>
            {errorMsg ?? t('compete.states.noQuestionsBody')}
          </AppText>
          <View style={styles.errorActions}>
            {errorActionKind === 'ended' && params.duelId && (
              <Button
                title={t('duels.viewResult')}
                onPress={() => router.replace(`/duels/result/${params.duelId!}` as never)}
              />
            )}
            {errorActionKind === 'retry' && (
              <Button title={t('duels.retryConnect')} onPress={retryConnection} />
            )}
            {alternatives?.broaderScope && (
              <Button
                title={t('compete.broadenSearch', {
                  name: pickLang(alternatives.broaderScope.nameEn, alternatives.broaderScope.nameHi, language),
                })}
                onPress={handleBroadenSearch}
              />
            )}
            <Button
              title={t('duels.backToArena')}
              variant={errorActionKind ? 'secondary' : 'primary'}
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/arena'))}
            />
          </View>
        </View>
      </Screen>
    );
  }

  // Floodlit Lobby Waiting Room + VS Split-Reveal Intro Countdown
  if (
    phase === 'connecting' ||
    phase === 'searching' ||
    phase === 'hosting' ||
    phase === 'joined_waiting' ||
    phase === 'intro'
  ) {
    const introLeft = matched
      ? Math.max(1, Math.ceil((matched.startsAt - (now + clockOffsetRef.current)) / 1000))
      : 3;

    return (
      <Screen theme={arena}>
        <BattleLobbyStage
          phase={phase}
          connected={connected}
          you={{
            name: matched?.you.name ?? user?.displayName ?? 'You',
            rating: matched?.you.rating ?? myRating,
            tierName: matched?.you.tier ?? myTier.name,
            tierColor,
            avatarUrl: matched?.you.avatarUrl ?? user?.avatarUrl ?? null,
          }}
          opponent={matched?.opponent ?? null}
          introCountdownSec={introLeft}
          isGhostMatch={Boolean(matched?.isGhost)}
          paidRoom={Boolean(params.paid)}
          paidEntryCoins={params.entry ? Number(params.entry) : undefined}
          paidPrizeCoins={params.prize ? Number(params.prize) : undefined}
          paidMatchedNotice={paidMatchedNotice}
          friendHostMode={Boolean(params.host)}
          inviteCode={params.code}
          hostName={joinedHostName}
          waitedSec={waited}
          ratingWindow={ratingWindow}
          scopePills={scopePills}
          alternatives={alternatives}
          ghostEnabled={
            config?.['compete.formats']?.ghost?.enabled !== false &&
            config?.['compete.hub']?.ghostBattlesEnabled !== false
          }
          leavingBusy={leavingBusy}
          onBroadenSearch={handleBroadenSearch}
          onStartGhost={handleStartGhost}
          onLeave={() => void leave()}
        />
      </Screen>
    );
  }

  // Active Question Stage
  if (phase === 'question' && matched && question) {
    const remainingMs = Math.max(0, new Date(question.endsAt).getTime() - (now + clockOffsetRef.current));
    const remainingSec = Math.ceil(remainingMs / 1000);
    const barColor = remainingSec <= 5 ? palette.red : palette.amber;
    const isNumeric = question.type === 'NUMERIC' && (!question.options || question.options.length === 0);

    return (
      <Screen theme={arena}>
        {!connected && (
          <View style={styles.reconnectBanner}>
            <AppText size={12} weight="bold" color={palette.ink}>
              {t('compete.states.reconnecting')}
            </AppText>
          </View>
        )}

        <PetAnchor id="duel.question.header">
          <View style={styles.header}>
            <Pressable
              onPress={leave}
              accessibilityLabel={t('common.close')}
              style={{ minWidth: MIN_TOUCH_TARGET, minHeight: MIN_TOUCH_TARGET, justifyContent: 'center', alignItems: 'center' }}
            >
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </Pressable>
            <Avatar name={matched.you.name} uri={matched.you.avatarUrl} size={32} />
            <MotionCue trigger={scores.you} style={{ flex: 1 }}>
              <AppText numeric weight="extrabold" size={18} color="#FFFFFF">
                {fmtPts(scores.you)}
              </AppText>
            </MotionCue>
            <View style={styles.qPill}>
              <AppText numeric weight="extrabold" size={12} color={palette.ink}>
                {question.index + 1}/{question.total}
              </AppText>
            </View>
            <MotionCue trigger={scores.opponent} style={{ flex: 1, alignItems: 'flex-end' }}>
              <AppText numeric weight="extrabold" size={18} color="#FFFFFF">
                {fmtPts(scores.opponent)}
              </AppText>
            </MotionCue>
            <Avatar name={matched.opponent.name} uri={matched.opponent.avatarUrl} size={32} />
            <View
              style={[
                styles.oppDot,
                { borderColor: oppAnswered ? palette.green : 'rgba(255,255,255,0.2)' },
              ]}
            />
          </View>
        </PetAnchor>

        <PetAnchor id="duel.question.timer">
          <View style={styles.timerTrack}>
            <Animated.View
              style={[
                styles.timerFill,
                {
                  backgroundColor: barColor,
                  width: timerBar.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
                },
              ]}
            />
          </View>
        </PetAnchor>

        <ScrollView contentContainerStyle={styles.questionScroll}>
          <PetAnchor id="duel.question.card">
            <View style={styles.qCard}>
              <View style={styles.qTag}>
                <AppText numeric weight="extrabold" size={11} color="#FFFFFF">
                  {t('duels.question', { n: question.index + 1 })} · {remainingSec}s
                </AppText>
              </View>

              <QuestionContentRenderer
                textEn={question.textEn}
                textHi={question.textHi}
                imageUrl={question.imageUrl}
                contentBlocks={question.contentBlocks}
                contentBlocksHi={question.contentBlocksHi}
                passage={question.passage}
              />

              <PetAnchor id="duel.question.options">
                {isNumeric ? (
                  <View style={{ marginTop: 18, gap: 10 }}>
                    <TextInput
                      value={numericDraft}
                      onChangeText={setNumericDraft}
                      editable={!picked && !reveal}
                      keyboardType="numeric"
                      placeholder={t('compete.result.numericPlaceholder')}
                      style={[styles.numericBox, { fontFamily: font('bold') }]}
                    />
                    <Button
                      title={picked ? `Locked: ${picked}` : t('compete.result.numericSubmit')}
                      disabled={Boolean(picked || reveal || numericDraft.trim() === '' || !Number.isFinite(Number(numericDraft)))}
                      onPress={() => submitChoice(numericDraft.trim(), Number(numericDraft))}
                    />
                    {reveal && (
                      <AppText weight="bold" size={14} color={palette.green}>
                        Correct value: {reveal.correctLabels.join(', ')}
                      </AppText>
                    )}
                  </View>
                ) : (
                  <View style={[styles.optionGrid, wide && styles.optionGridExpanded]}>
                    {question.options.map((o) => {
                      const isRight = reveal?.correctLabels.includes(o.label);
                      const isYourWrong = reveal && picked === o.label && !isRight;
                      const isOpp = reveal?.opponentLabels.includes(o.label);
                      const chosen = picked === o.label;
                      const bg = isRight
                        ? '#DCFCE7'
                        : isYourWrong
                          ? '#FEE2E2'
                          : chosen
                            ? '#FEF3C7'
                            : '#FFFFFF';
                      const border = isRight
                        ? palette.green
                        : isYourWrong
                          ? palette.red
                          : chosen
                            ? palette.amber
                            : '#E5E7EB';

                      return (
                        <Pressable
                          key={o.label}
                          onPress={() => submitChoice(o.label)}
                          disabled={Boolean(picked || reveal)}
                          style={[
                            styles.option,
                            wide && styles.optionWide,
                            { backgroundColor: bg, borderColor: border },
                          ]}
                        >
                          <View
                            style={[
                              styles.letter,
                              chosen && !reveal && { backgroundColor: palette.amber },
                            ]}
                          >
                            <AppText
                              weight="extrabold"
                              size={12}
                              color={palette.ink}
                            >
                              {o.label}
                            </AppText>
                          </View>
                          <AppText size={15} style={{ flex: 1 }}>
                            {pickLang(o.textEn, o.textHi, language)}
                          </AppText>
                          {isOpp && (
                            <Avatar name={matched.opponent.name} size={22} ring={1} />
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </PetAnchor>
            </View>
          </PetAnchor>

          {reveal ? (
            <PetAnchor id="duel.question.reveal">
              <View style={styles.revealRow}>
                <AppText weight="extrabold" size={15} color={reveal.yourPoints > 0 ? palette.green : '#EF4444'}>
                  {reveal.yourPoints > 0 ? t('duels.points', { n: fmtPts(reveal.yourPoints) }) : '+0'}
                </AppText>
                <AppText size={13} theme={arena} muted>
                  {matched.opponent.name}:{' '}
                  {reveal.opponentPoints > 0 ? t('duels.points', { n: fmtPts(reveal.opponentPoints) }) : '+0'}
                </AppText>
              </View>
            </PetAnchor>
          ) : (
            picked && (
              <PetAnchor id="duel.question.waiting">
                <AppText size={13} theme={arena} muted style={{ textAlign: 'center' }}>
                  {oppAnswered ? t('duels.opponentAnswered') : t('duels.waitingOpponent')}
                </AppText>
              </PetAnchor>
            )
          )}
        </ScrollView>
      </Screen>
    );
  }

  // Post-Battle Detailed Review, Analytics & Practice Launch
  if (phase === 'finished' && finished) {
    return (
      <Screen theme={arena}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={{
            padding: 18,
            paddingBottom: 60,
            maxWidth: 820,
            width: '100%',
            alignSelf: 'center',
            gap: 14,
          }}
        >
          <View style={styles.finishedTopBar}>
            <PetAnchor id="duel.finished.back">
              <Pressable
                onPress={leave}
                accessibilityRole="button"
                accessibilityLabel={t('common.back')}
                style={{
                  minWidth: MIN_TOUCH_TARGET,
                  minHeight: MIN_TOUCH_TARGET,
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                <Ionicons name="close" size={24} color="#FFFFFF" />
              </Pressable>
            </PetAnchor>
            {matched?.isGhost && (
              <View style={styles.ghostBadge}>
                <Ionicons name="radio-outline" size={14} color={palette.amber} />
                <AppText size={11} weight="bold" color={palette.amber}>
                  {t('compete.ghostDisclosure')}
                </AppText>
              </View>
            )}
          </View>

          <BattleResultView
            duelId={finished.duelId}
            initialFinished={finished}
            theme={arena}
            rematchState={rematchState}
            offerFrom={offerFrom}
            onRequestRematch={() => {
              setRematchState('waiting');
              void emitAck<{ ok: boolean; error?: string }>('rematch:request', { duelId: finished.duelId }).then((res) => {
                if (!res?.ok) {
                  setRematchState('idle');
                  Alert.alert(t('duels.rematch'), res?.error || t('compete.states.noOpponentTitle'));
                }
              });
            }}
            onAcceptRematch={() => {
              setRematchState('waiting');
              void emitAck<{ ok: boolean; error?: string }>('rematch:request', { duelId: finished.duelId }).then((res) => {
                if (!res?.ok) {
                  setRematchState('idle');
                  Alert.alert(t('duels.rematch'), res?.error || t('compete.states.noOpponentTitle'));
                }
              });
            }}
            onDeclineRematch={() => {
              setRematchState('declined');
              duelSocket().emit('rematch:decline', { duelId: finished.duelId });
            }}
            onReviewVisible={() => scrollRef.current?.scrollTo({ y: 520, animated: true })}
            onBack={() => (router.canGoBack() ? router.back() : router.replace('/arena'))}
          />
        </ScrollView>
      </Screen>
    );
  }

  return (
    <Screen theme={arena}>
      <View
        style={styles.center}
        accessibilityRole="progressbar"
        accessibilityLabel={t('duels.connecting')}
        accessibilityState={{ busy: true }}
      >
        <ActivityIndicator color={palette.amber} size="large" />
        <AppText size={14} weight="semibold" color="#FFFFFF" style={{ textAlign: 'center' }}>
          {t('duels.connecting')}
        </AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  errorIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(245,158,11,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorActions: { width: '100%', maxWidth: 320, gap: 10, marginTop: 4 },
  ghostBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(245,158,11,0.12)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  reconnectBanner: {
    backgroundColor: palette.amber,
    paddingHorizontal: 12,
    paddingVertical: 6,
    alignItems: 'center',
    width: '100%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    maxWidth: 920,
    width: '100%',
    alignSelf: 'center',
  },
  qPill: { backgroundColor: '#FFFFFF', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  timerTrack: {
    height: 5,
    marginHorizontal: 16,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.12)',
    overflow: 'hidden',
    maxWidth: 888,
    width: '94%',
    alignSelf: 'center',
  },
  timerFill: { height: '100%', borderRadius: 3 },
  questionScroll: {
    padding: 20,
    gap: 16,
    maxWidth: 840,
    width: '100%',
    alignSelf: 'center',
  },
  qCard: { backgroundColor: '#FFFFFF', borderRadius: radius.lg, padding: 18, paddingTop: 26 },
  qTag: {
    position: 'absolute',
    top: -12,
    alignSelf: 'center',
    backgroundColor: arena.surfaceAlt,
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 999,
  },
  optionGrid: { gap: 10, marginTop: 18 },
  optionGridExpanded: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    minHeight: 56,
    borderRadius: radius.md,
    borderWidth: 1.5,
  },
  optionWide: { width: '48.8%' },
  letter: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: '#EEF0F3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  numericBox: {
    borderWidth: 1.5,
    borderColor: '#D1D5DB',
    borderRadius: radius.md,
    padding: 14,
    fontSize: 16,
    color: palette.ink,
    backgroundColor: '#F9FAFB',
  },
  oppDot: { width: 14, height: 14, borderRadius: 7, borderWidth: 3 },
  revealRow: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 6 },
  finishedTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
});
