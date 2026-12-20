import { Ionicons } from '@expo/vector-icons';
import {
  type CompeteBootstrapDto,
  type CompeteDailyChallengeDto,
  type CompeteTaxonomyAvailabilityDto,
  type CompeteTaxonomyPreferenceDto,
} from '@testwise/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { CompeteHeader } from '../../components/compete/CompeteHeader';
import { DailyChallengeCard } from '../../components/compete/DailyChallengeCard';
import { LeaderboardView } from '../../components/compete/LeaderboardView';
import { MyActivityPanel } from '../../components/compete/MyActivityPanel';
import { PlayNowStage } from '../../components/compete/PlayNowStage';
import { QuizBattleView } from '../../components/compete/QuizBattleView';
import {
  StakeDuelView,
  StakeStickyToolbar,
  useStakeDiscoveryController,
} from '../../components/compete/StakeDuelView';
import { StatsAndCosmeticsModal } from '../../components/compete/StatsAndCosmeticsModal';
import { TaxonomySheet } from '../../components/compete/TaxonomySheet';
import { TestWarsView } from '../../components/compete/TestWarsView';
import { useReducedMotion } from '../../components/Motion';
import { AppText, ErrorState, Loading, MIN_TOUCH_TARGET, Screen } from '../../components/ui';
import { Alert } from '../../lib/alert';
import { useAnimatedValue } from '../../lib/animated';
import { ApiError, api } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { resolveUserLevel } from '../../lib/progression';
import { useSession } from '../../lib/session';
import { getSavedArenaScrollY, setSavedArenaScrollY } from '../../lib/stakeBookingStore';
import { storage } from '../../lib/storage';
import { PetAnchor } from '../../pet/anchors';
import { usePetPage } from '../../pet/PetProvider';
import { usePetScrollContainer } from '../../pet/scroll';
import { arenaLight, obsidian, radius } from '../../theme/tokens';

type CompeteMode = 'quiz_battle' | 'stake_duel' | 'test_wars' | 'leaderboard';

interface RecentSelection {
  label: string;
  prefs: Partial<CompeteTaxonomyPreferenceDto>;
}

const PREFS_STORAGE_KEY = 'compete.prefs.v1';
const RECENTS_STORAGE_KEY = 'compete.recents.v1';

const DEFAULT_PREFS: CompeteTaxonomyPreferenceDto = {
  examId: null,
  subjectId: null,
  chapterId: null,
  topicId: null,
  subtopicId: null,
  difficulty: null,
  language: 'EN',
  format: 'QUICK_BATTLE',
  questionCount: 5,
};

function resolveInitialMode(tabParam: string | undefined, defaultCfgMode?: string): CompeteMode {
  switch ((tabParam ?? '').toLowerCase()) {
    case 'duels':
    case 'quiz_battle':
      return 'quiz_battle';
    case 'coin':
    case 'stake_duel':
      return 'stake_duel';
    case 'tournaments':
    case 'test_wars':
      return 'test_wars';
    case 'leagues':
    case 'leaderboard':
      return 'leaderboard';
    default:
      if (
        defaultCfgMode === 'quiz_battle' ||
        defaultCfgMode === 'stake_duel' ||
        defaultCfgMode === 'test_wars' ||
        defaultCfgMode === 'leaderboard'
      ) {
        return defaultCfgMode;
      }
      return 'stake_duel';
  }
}

function modeIcon(mode: CompeteMode, active: boolean): keyof typeof Ionicons.glyphMap {
  switch (mode) {
    case 'quiz_battle':
      return active ? 'flash' : 'flash-outline';
    case 'test_wars':
      return active ? 'trophy' : 'trophy-outline';
    case 'leaderboard':
      return active ? 'podium' : 'podium-outline';
    default:
      return active ? 'sparkles' : 'sparkles-outline';
  }
}

export default function CompeteHubScreen() {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config, user, language } = useSession();
  const qc = useQueryClient();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ tab?: string; join?: string; exam?: string }>();

  const hubCfg = config?.['compete.hub'];
  const flags = config?.['features.flags'];
  const paidCfg = config?.['duels.paid'];

  const isDesktop = width >= 1024;
  const isTablet = width >= 768 && width < 1024;
  const compactWidth = width < 390;
  const reducedMotion = useReducedMotion();

  const [headerSnapHeight, setHeaderSnapHeight] = useState(96);
  const scrollY = useAnimatedValue(0);
  const pullY = useAnimatedValue(0);
  const currentScrollYRef = useRef(0);
  const wheelSnapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const stakeControllerRef = useRef<ReturnType<typeof useStakeDiscoveryController> | null>(null);

  const enabledModes = useMemo<CompeteMode[]>(() => {
    const order = (hubCfg?.modeOrder ?? [
      'stake_duel',
      'quiz_battle',
      'test_wars',
      'leaderboard',
    ]) as CompeteMode[];
    const filtered = order.filter((m) => {
      if (m === 'quiz_battle') return flags?.duels !== false && hubCfg?.modeVisibility?.quiz_battle !== false;
      if (m === 'stake_duel') {
        return (
          flags?.duels !== false &&
          paidCfg?.enabled !== false &&
          hubCfg?.modeVisibility?.stake_duel !== false
        );
      }
      if (m === 'test_wars') return flags?.tournaments !== false && hubCfg?.modeVisibility?.test_wars !== false;
      if (m === 'leaderboard') return flags?.duels !== false && hubCfg?.modeVisibility?.leaderboard !== false;
      return false;
    });
    return filtered.length ? filtered : ['quiz_battle'];
  }, [flags?.duels, flags?.tournaments, hubCfg?.modeOrder, hubCfg?.modeVisibility, paidCfg?.enabled]);

  const routeKey = JSON.stringify([params.tab, params.join, hubCfg?.defaultMode]);
  const [selectedMode, setSelectedMode] = useState<{ routeKey: string; mode: CompeteMode }>();
  const initialMode = params.join ? 'quiz_battle' : resolveInitialMode(params.tab, hubCfg?.defaultMode);
  const requestedMode = selectedMode?.routeKey === routeKey ? selectedMode.mode : initialMode;
  const mode = enabledModes.includes(requestedMode) ? requestedMode : enabledModes[0];
  function setMode(next: CompeteMode) {
    setSelectedMode({ routeKey, mode: next });
  }
  const [localPrefs, setPrefs] = useState<CompeteTaxonomyPreferenceDto>(() => ({
    ...DEFAULT_PREFS,
    ...(params.exam ? { examId: params.exam } : {}),
    language: language === 'HI' ? 'HI' : 'EN',
  }));
  const [prefsDirty, setPrefsDirty] = useState(() => Boolean(params.exam));
  const lastAppliedExamParamRef = useRef<string | undefined>(params.exam);
  useEffect(() => {
    if (params.exam && params.exam !== lastAppliedExamParamRef.current) {
      lastAppliedExamParamRef.current = params.exam;
      setPrefsDirty(true);
      setPrefs((prev) => ({
        ...prev,
        examId: params.exam ?? null,
        subjectId: null,
        chapterId: null,
        topicId: null,
        subtopicId: null,
      }));
    } else if (!params.exam) {
      lastAppliedExamParamRef.current = undefined;
    }
  }, [params.exam]);
  const [recentSelections, setRecentSelections] = useState<RecentSelection[]>([]);
  const [taxonomyOpen, setTaxonomyOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [challengeBusy, setChallengeBusy] = useState(false);
  const trackedVisitRef = useRef(false);

  // Restore local Compete preferences & recents immediately
  useEffect(() => {
    let active = true;
    void Promise.all([storage.get(PREFS_STORAGE_KEY), storage.get(RECENTS_STORAGE_KEY)]).then(
      ([rawPrefs, rawRecents]) => {
        if (!active) return;
        if (rawPrefs) {
          try {
            const parsed = JSON.parse(rawPrefs) as Partial<CompeteTaxonomyPreferenceDto>;
            setPrefs((prev) => ({ ...prev, ...parsed }));
          } catch {
            /* ignore corrupt cache */
          }
        }
        if (rawRecents) {
          try {
            const parsed = JSON.parse(rawRecents) as RecentSelection[];
            if (Array.isArray(parsed)) setRecentSelections(parsed.slice(0, 4));
          } catch {
            /* ignore */
          }
        }
      },
    );
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (trackedVisitRef.current) return;
    trackedVisitRef.current = true;
    void api('/v1/compete/events', {
      method: 'POST',
      body: { eventType: 'compete_visit', meta: { initialMode: mode } },
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const bootstrapQ = useQuery({
    queryKey: ['compete-bootstrap'],
    queryFn: () => api<CompeteBootstrapDto>('/v1/compete/bootstrap'),
  });

  const serverPrefs = bootstrapQ.data?.preferences;
  const prefs = (!prefsDirty && serverPrefs) || localPrefs;
  useEffect(() => {
    if (serverPrefs && !prefsDirty) {
      void storage.set(PREFS_STORAGE_KEY, JSON.stringify(serverPrefs));
    }
  }, [serverPrefs, prefsDirty]);

  const availQueryString = useMemo(() => {
    const q = new URLSearchParams();
    if (prefs.examId) q.set('examId', prefs.examId);
    if (prefs.subjectId) q.set('subjectId', prefs.subjectId);
    if (prefs.chapterId) q.set('chapterId', prefs.chapterId);
    if (prefs.topicId) q.set('topicId', prefs.topicId);
    if (prefs.subtopicId) q.set('subtopicId', prefs.subtopicId);
    if (prefs.difficulty) q.set('difficulty', prefs.difficulty);
    q.set('language', prefs.language);
    q.set('format', prefs.format);
    return q.toString();
  }, [prefs]);

  const taxonomyQ = useQuery({
    queryKey: ['compete-taxonomy', availQueryString],
    queryFn: () => api<CompeteTaxonomyAvailabilityDto>(`/v1/compete/taxonomy/availability?${availQueryString}`),
    enabled: Boolean(bootstrapQ.data) && (taxonomyOpen || mode === 'quiz_battle' || mode === 'leaderboard'),
  });

  const availability = taxonomyQ.data ?? bootstrapQ.data?.availability;
  const bootstrap = bootstrapQ.data;

  const savePrefsMut = useMutation({
    mutationFn: (next: CompeteTaxonomyPreferenceDto) =>
      api<CompeteTaxonomyPreferenceDto>('/v1/compete/preferences', { method: 'PUT', body: next }),
    onSuccess: (saved) => {
      setPrefs(saved);
      void storage.set(PREFS_STORAGE_KEY, JSON.stringify(saved));
      void qc.invalidateQueries({ queryKey: ['compete-bootstrap'] });
    },
  });

  const applyPrefs = useCallback(
    (next: CompeteTaxonomyPreferenceDto) => {
      setPrefsDirty(true);
      setPrefs(next);
      void storage.set(PREFS_STORAGE_KEY, JSON.stringify(next));
      savePrefsMut.mutate(next);

      const examNode = availability?.exams.find((x) => x.id === next.examId);
      const subNode = availability?.subjects.find((x) => x.id === next.subjectId);
      const topNode = availability?.topics.find((x) => x.id === next.topicId);
      const label = [
        examNode ? L(examNode.nameEn, examNode.nameHi) : null,
        subNode ? L(subNode.nameEn, subNode.nameHi) : null,
        topNode ? L(topNode.nameEn, topNode.nameHi) : null,
      ]
        .filter(Boolean)
        .join(' · ');

      if (label) {
        setRecentSelections((prev) => {
          const filtered = prev.filter((r) => r.label !== label);
          const updated = [{ label, prefs: { ...next } }, ...filtered].slice(0, 4);
          void storage.set(RECENTS_STORAGE_KEY, JSON.stringify(updated));
          return updated;
        });
      }
    },
    [L, availability, savePrefsMut],
  );

  const resetTaxonomy = useCallback(() => {
    applyPrefs({
      ...DEFAULT_PREFS,
      examId: user?.examIds?.[0] ?? null,
      language: language === 'HI' ? 'HI' : 'EN',
    });
  }, [applyPrefs, language, user?.examIds]);

  const applyBroaderScope = useCallback(
    (level: 'topic' | 'chapter' | 'subject' | 'exam', _id: string | null) => {
      if (level === 'topic') {
        applyPrefs({ ...prefs, subtopicId: null });
      } else if (level === 'chapter') {
        applyPrefs({
          ...prefs,
          topicId: null,
          subtopicId: null,
          format: 'CHAPTER_BATTLE',
        });
      } else if (level === 'subject') {
        applyPrefs({
          ...prefs,
          chapterId: null,
          topicId: null,
          subtopicId: null,
          format: 'SUBJECT_BATTLE',
        });
      } else {
        applyPrefs({
          ...prefs,
          subjectId: null,
          chapterId: null,
          topicId: null,
          subtopicId: null,
          format: prefs.examId ? 'EXAM_BATTLE' : 'QUICK_BATTLE',
        });
      }
    },
    [applyPrefs, prefs],
  );

  const tabListRef = useRef<View | null>(null);
  const arenaScrollRef = useRef<ScrollView | null>(null);
  const { bindScrollRef, onPetScroll } = usePetScrollContainer(`arena-${mode}`, 0);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = tabListRef.current as unknown as HTMLElement | null;
    if (!node?.addEventListener) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      const idx = enabledModes.indexOf(mode);
      if (idx < 0) return;
      let next: CompeteMode | null = null;
      if (ev.key === 'ArrowRight') next = enabledModes[(idx + 1) % enabledModes.length];
      else if (ev.key === 'ArrowLeft') next = enabledModes[(idx - 1 + enabledModes.length) % enabledModes.length];
      else if (ev.key === 'Home') next = enabledModes[0];
      else if (ev.key === 'End') next = enabledModes[enabledModes.length - 1];
      if (!next) return;
      ev.preventDefault();
      setMode(next);
      const nextEl = node.querySelector(`[data-testid="compete-tab-${next}"]`) as HTMLElement | null;
      nextEl?.focus?.();
    };
    node.addEventListener('keydown', onKeyDown);
    return () => node.removeEventListener('keydown', onKeyDown);
  }, [enabledModes, mode, Boolean(bootstrap), bootstrapQ.isLoading]);

  useFocusEffect(
    useCallback(() => {
      if (mode !== 'stake_duel') return;
      const savedY = getSavedArenaScrollY();
      if (savedY <= 0) return;
      const timer = setTimeout(() => {
        arenaScrollRef.current?.scrollTo({ y: savedY, animated: false });
      }, 40);
      return () => clearTimeout(timer);
    }, [mode]),
  );
  usePetPage({
    route: '/arena',
    pageKey: 'arena',
    subTab: mode,
    scrollKey: `arena-${mode}`,
    dark: true,
    mode:
      taxonomyOpen || statsOpen || historyModalOpen
        ? 'blocked'
        : 'contextual_full',
  });

  const scopeLabels = useMemo(() => {
    const ex = availability?.exams.find((x) => x.id === prefs.examId);
    const sb = availability?.subjects.find((x) => x.id === prefs.subjectId);
    const tp = availability?.topics.find((x) => x.id === prefs.topicId);
    return {
      examLabel: ex ? L(ex.nameEn, ex.nameHi) : '',
      subjectLabel: sb ? L(sb.nameEn, sb.nameHi) : '',
      topicLabel: tp ? L(tp.nameEn, tp.nameHi) : '',
    };
  }, [L, availability, prefs.examId, prefs.subjectId, prefs.topicId]);

  const launchPlayNow = useCallback(() => {
    if (bootstrap?.activity?.activeDuel) {
      router.push({
        pathname: '/duels/play',
        params: { duelId: bootstrap.activity.activeDuel.id },
      });
      return;
    }
    void api('/v1/compete/events', {
      method: 'POST',
      body: {
        eventType: 'play_now_clicked',
        meta: { examId: prefs.examId, subjectId: prefs.subjectId, format: prefs.format },
      },
    }).catch(() => {});

    const ratingVal =
      (prefs.subjectId
        ? bootstrap?.profile?.subjectRatings?.find((s) => s.subjectId === prefs.subjectId)?.rating
        : undefined) ?? bootstrap?.profile?.rating;
    router.push({
      pathname: '/duels/play',
      params: {
        examId: prefs.examId ?? '',
        subjectId: prefs.subjectId ?? '',
        chapterId: prefs.chapterId ?? '',
        topicId: prefs.topicId ?? '',
        subtopicId: prefs.subtopicId ?? '',
        difficulty: prefs.difficulty ?? '',
        language: prefs.language,
        format: prefs.format,
        questionCount: String(prefs.questionCount),
        examLabel: scopeLabels.examLabel,
        subjectLabel: scopeLabels.subjectLabel,
        topicLabel: scopeLabels.topicLabel,
        ...(ratingVal != null ? { myRating: String(ratingVal) } : {}),
      },
    });
  }, [bootstrap, prefs, scopeLabels]);

  const launchFriendHost = useCallback(
    async (opts: { questionCount: number; ranked: boolean }) => {
      setChallengeBusy(true);
      try {
        const res = await api<{ id: string; inviteCode: string; questionCount?: number; ranked?: boolean }>('/v1/duels/challenge', {
          method: 'POST',
          body: {
            examId: prefs.examId,
            subjectId: prefs.subjectId,
            chapterId: prefs.chapterId,
            topicId: prefs.topicId,
            subtopicId: prefs.subtopicId,
            difficulty: prefs.difficulty,
            language: prefs.language,
            questionCount: opts.questionCount,
            ranked: opts.ranked,
          },
        });
        void qc.invalidateQueries({ queryKey: ['compete-bootstrap'] });
        const ratingVal =
          (prefs.subjectId
            ? bootstrap?.profile?.subjectRatings?.find((s) => s.subjectId === prefs.subjectId)?.rating
            : undefined) ?? bootstrap?.profile?.rating;
        router.push({
          pathname: '/duels/play',
          params: {
            host: res.id,
            code: res.inviteCode,
            questionCount: String(res.questionCount ?? opts.questionCount),
            ranked: (res.ranked ?? opts.ranked) ? '1' : '0',
            format: 'FRIEND_CHALLENGE',
            examLabel: scopeLabels.examLabel,
            subjectLabel: scopeLabels.subjectLabel,
            topicLabel: scopeLabels.topicLabel,
            ...(ratingVal != null ? { myRating: String(ratingVal) } : {}),
          },
        });
      } catch (e) {
        Alert.alert(t('common.error'), e instanceof ApiError ? e.message : String(e));
      } finally {
        setChallengeBusy(false);
      }
    },
    [bootstrap, prefs, qc, scopeLabels, t],
  );

  const launchDailyChallenge = useCallback(
    (c: CompeteDailyChallengeDto) => {
      router.push({
        pathname: '/duels/play',
        params: {
          examId: c.examId ?? prefs.examId ?? '',
          subjectId: c.subjectId ?? '',
          chapterId: c.chapterId ?? '',
          topicId: c.topicId ?? '',
          difficulty: c.difficulty ?? '',
          language: prefs.language,
          format: 'DAILY_BATTLE',
          questionCount: '5',
        },
      });
    },
    [prefs.examId, prefs.language],
  );

  const quizUnavailable = Boolean(bootstrap && !bootstrap.eligibility.quizBattleAllowed);
  const overallProfile = bootstrap?.profile;
  const currentStreak = overallProfile?.streak ?? 0;
  const levelProg = resolveUserLevel(user?.xp ?? 0, config);
  const levelTitle = language === 'HI' ? levelProg.titleHi : levelProg.titleEn;

  const secondaryRail = (
    <View style={{ gap: 14 }}>
      {/* Compact Season & Career Performance Strip (complementary to CompeteHeader) */}
      {overallProfile && (
        <Pressable
          onPress={() => setStatsOpen(true)}
          accessibilityRole="button"
          style={({ pressed }) => [styles.identityCard, pressed && { opacity: 0.9 }]}
        >
          <View style={styles.splitRow}>
            <View style={styles.identityChevron}>
              <Ionicons name="medal-outline" size={18} color={arenaLight.text} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText size={13} weight="extrabold" color={arenaLight.text} numberOfLines={1}>
                {bootstrap?.activeSeason
                  ? L(bootstrap.activeSeason.titleEn, bootstrap.activeSeason.titleHi)
                  : t('compete.seasonStandingTitle')}
              </AppText>
              <AppText size={12} color={arenaLight.textMuted} numberOfLines={2}>
                {t('home.hero.levelPrefix', { level: levelProg.level })} · {levelTitle} ·{' '}
                {t('duels.record', {
                  w: overallProfile.wins,
                  l: overallProfile.losses,
                  d: overallProfile.draws,
                })}
                {currentStreak > 1 ? ` · ${t('compete.streakCount', { n: currentStreak })}` : ''}
              </AppText>
            </View>
            <Ionicons name="chevron-forward" size={16} color={arenaLight.textFaint} />
          </View>
        </Pressable>
      )}

      {/* Daily Challenge */}
      {hubCfg?.dailyChallengeEnabled !== false && bootstrap?.dailyChallenge && (
        <DailyChallengeCard challenge={bootstrap.dailyChallenge} onPlay={launchDailyChallenge} />
      )}

      {/* My Activity */}
      <MyActivityPanel activity={bootstrap?.activity} onHistoryModalChange={setHistoryModalOpen} />
    </View>
  );

  const snapMagneticHeader = useCallback(
    (y: number) => {
      if (reducedMotion || headerSnapHeight < 40) return;
      // Only magnetize when stopped midway inside the top seam band; free scrolling below headerSnapHeight stays untouched.
      if (y > 16 && y < headerSnapHeight - 10) {
        const target = y >= headerSnapHeight * 0.42 ? headerSnapHeight : 0;
        arenaScrollRef.current?.scrollTo({ y: target, animated: true });
      }
    },
    [headerSnapHeight, reducedMotion],
  );

  useEffect(() => () => {
    if (wheelSnapTimerRef.current) clearTimeout(wheelSnapTimerRef.current);
  }, []);

  const stakeController = useStakeDiscoveryController(prefs, resetTaxonomy);
  stakeControllerRef.current = stakeController;

  const snapRange = Math.max(48, headerSnapHeight);
  const heroTranslateY = reducedMotion
    ? 0
    : scrollY.interpolate({
        inputRange: [-60, 0, snapRange],
        outputRange: [10, 0, -22],
        extrapolate: 'clamp',
      });
  const heroScale = reducedMotion
    ? 1
    : scrollY.interpolate({
        inputRange: [-60, 0, snapRange],
        outputRange: [1.015, 1, 0.97],
        extrapolate: 'clamp',
      });
  const heroOpacity = reducedMotion
    ? 1
    : scrollY.interpolate({
        inputRange: [0, snapRange * 0.72, snapRange],
        outputRange: [1, 0.35, 0],
        extrapolate: 'clamp',
      });
  const seamRadius = reducedMotion
    ? 26
    : Animated.add(
        scrollY.interpolate({
          inputRange: [-40, 0, snapRange],
          outputRange: [34, 26, 0],
          extrapolate: 'clamp',
        }),
        pullY.interpolate({
          inputRange: [0, 26],
          outputRange: [0, 8],
          extrapolate: 'clamp',
        }),
      );
  const seamPillOpacity = reducedMotion
    ? 0.55
    : scrollY.interpolate({
        inputRange: [0, snapRange * 0.5],
        outputRange: [0.7, 0],
        extrapolate: 'clamp',
      });

  return (
    <Screen theme={arenaLight} style={{ backgroundColor: obsidian.bg }}>
      <Animated.ScrollView
        ref={(el: unknown) => {
          const raw = ((el as { getNode?: () => ScrollView } | null)?.getNode?.() ?? el) as ScrollView | null;
          arenaScrollRef.current = raw;
          bindScrollRef(raw);
        }}
        stickyHeaderIndices={[1]}
        onTouchStart={(e) => {
          if (reducedMotion || currentScrollYRef.current > 4) return;
          touchStartYRef.current = e.nativeEvent.pageY;
        }}
        onTouchMove={(e) => {
          if (reducedMotion || touchStartYRef.current == null || currentScrollYRef.current > 2) return;
          const dy = e.nativeEvent.pageY - touchStartYRef.current;
          if (dy > 0) {
            pullY.setValue(Math.min(26, dy * 0.28));
          } else {
            pullY.setValue(0);
          }
        }}
        onTouchEnd={() => {
          touchStartYRef.current = null;
          Animated.spring(pullY, {
            toValue: 0,
            tension: 120,
            friction: 14,
            useNativeDriver: false,
          }).start();
        }}
        onScrollEndDrag={(e) => {
          snapMagneticHeader(e.nativeEvent.contentOffset.y);
        }}
        onMomentumScrollEnd={(e) => {
          snapMagneticHeader(e.nativeEvent.contentOffset.y);
        }}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: false,
          listener: (e: { nativeEvent: { contentOffset: { y: number } } }) => {
            onPetScroll(e as never);
            const y = e.nativeEvent.contentOffset.y;
            currentScrollYRef.current = y;
            if (mode === 'stake_duel') {
              setSavedArenaScrollY(y);
            }
            if (y < 0 && !reducedMotion) {
              pullY.setValue(Math.min(26, Math.abs(y) * 0.35));
            }
            if (Platform.OS === 'web') {
              if (wheelSnapTimerRef.current) clearTimeout(wheelSnapTimerRef.current);
              if (y > 16 && y < snapRange - 10) {
                wheelSnapTimerRef.current = setTimeout(() => snapMagneticHeader(y), 140);
              }
            }
          },
        })}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={bootstrapQ.isRefetching}
            onRefresh={() => {
              void bootstrapQ.refetch();
              if (taxonomyQ.isEnabled) void taxonomyQ.refetch();
              if (mode === 'stake_duel') {
                void stakeControllerRef.current?.categoriesQ.refetch();
                void stakeControllerRef.current?.bookingsQ.refetch();
              }
            }}
            tintColor={obsidian.text}
          />
        }
        style={{ backgroundColor: arenaLight.bg }}
        contentContainerStyle={styles.scrollContent}
      >
        {/* 0: Magnetic Collapsible Obsidian Header Top (glides cleanly upward on scroll) */}
        <View
          onLayout={(e) => {
            const h = Math.round(e.nativeEvent.layout.height);
            if (h > 40) setHeaderSnapHeight(h);
          }}
          style={[styles.obsidianTopBand, { paddingHorizontal: compactWidth ? 14 : 20 }]}
        >
          <Animated.View
            style={[
              styles.headerContainer,
              {
                opacity: heroOpacity,
                transform: [{ translateY: heroTranslateY }, { scale: heroScale }],
              },
            ]}
          >
            <CompeteHeader
              bootstrap={bootstrap}
              onOpenStats={() => setStatsOpen(true)}
              compactWidth={compactWidth}
            />
          </Animated.View>
          <Animated.View style={{ height: pullY }} />
        </View>

        {/* 1: Sticky Magnetic Seam Dock (Obsidian Tabs + Curved Warm Alabaster Lip + Sticky Stake Filters) */}
        <View style={styles.stickyDockShell} testID="compete-sticky-dock">
          <View style={[styles.stickyTabsBand, { paddingHorizontal: compactWidth ? 14 : 20 }]}>
            <View style={styles.headerContainer}>
              <PetAnchor id="arena.tabs" route="/arena" subTab={mode}>
                <View
                  ref={tabListRef}
                  accessibilityRole="tablist"
                  testID="compete-tablist"
                  style={styles.modeBar}
                >
                  {enabledModes.map((m) => {
                    const active = mode === m;
                    const stacked = width < 520;
                    return (
                      <Pressable
                        key={m}
                        onPress={() => setMode(m)}
                        style={({ pressed }) => [
                          styles.modeBtn,
                          stacked && styles.modeBtnStacked,
                          active && styles.modeBtnActive,
                          pressed && { opacity: 0.85 },
                        ]}
                        accessibilityRole="tab"
                        aria-selected={active}
                        accessibilityState={{ selected: active }}
                        testID={`compete-tab-${m}`}
                      >
                        <Ionicons
                          name={modeIcon(m, active)}
                          size={stacked ? 16 : 15}
                          color={active ? obsidian.bg : obsidian.textMuted}
                        />
                        <AppText
                          weight={active ? 'extrabold' : 'semibold'}
                          size={stacked ? 11.5 : 13}
                          color={active ? obsidian.bg : obsidian.textMuted}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.85}
                        >
                          {t(`compete.modes.${m}`)}
                        </AppText>
                      </Pressable>
                    );
                  })}
                </View>
              </PetAnchor>
            </View>
          </View>

          <Animated.View
            style={[
              styles.stickyAlabasterLip,
              {
                paddingHorizontal: compactWidth ? 14 : 20,
                paddingBottom: mode === 'stake_duel' ? 10 : 8,
                borderTopLeftRadius: seamRadius,
                borderTopRightRadius: seamRadius,
              },
            ]}
          >
            <Animated.View style={[styles.magneticHandle, { opacity: seamPillOpacity }]} />
            {mode === 'stake_duel' && (
              <View style={styles.stickyToolbarContainer}>
                <StakeStickyToolbar controller={stakeController} isDesktop={isDesktop} />
              </View>
            )}
          </Animated.View>
        </View>

        {/* 2: Warm Alabaster Content Body */}
        <View style={[styles.sheetBody, { paddingHorizontal: compactWidth ? 14 : 20 }]}>
          <View style={styles.container}>
            {bootstrapQ.isLoading && !bootstrap ? (
              <View style={styles.fullSheetLoader}>
                <Loading theme={arenaLight} />
              </View>
            ) : bootstrapQ.error && !bootstrap ? (
              <ErrorState theme={arenaLight} error={bootstrapQ.error} onRetry={bootstrapQ.refetch} />
            ) : (
              <View style={isDesktop ? styles.desktopGrid : styles.mobileStack}>
                {/* Primary Play & Discovery Column */}
                <View style={styles.mainCol}>
                  <View style={styles.modeSection}>
                    <View style={styles.modeContent}>
                      {mode === 'quiz_battle' && (
                        <>
                          {quizUnavailable ? (
                            <View style={styles.restrictedBox}>
                              <Ionicons name="shield-half-outline" size={26} color="#B45309" />
                              <View style={{ flex: 1, gap: 4 }}>
                                <AppText weight="extrabold" size={15} color={arenaLight.text}>
                                  {bootstrap?.eligibility.quizBattleReasonEn
                                    ? t('compete.states.restrictedTitle')
                                    : t('compete.states.disabledTitle')}
                                </AppText>
                                <AppText size={13} color={arenaLight.textMuted}>
                                  {L(
                                    bootstrap?.eligibility.quizBattleReasonEn ?? t('compete.states.disabledBody'),
                                    bootstrap?.eligibility.quizBattleReasonHi ?? t('compete.states.disabledBody'),
                                  )}
                                </AppText>
                              </View>
                            </View>
                          ) : (
                            <PlayNowStage
                              bootstrap={bootstrap}
                              prefs={prefs}
                              offline={Boolean(bootstrapQ.error)}
                              onStartBattle={launchPlayNow}
                              onResumeBattle={launchPlayNow}
                              onOpenTaxonomy={() => setTaxonomyOpen(true)}
                              onApplyBroaderScope={applyBroaderScope}
                            />
                          )}
                        </>
                      )}

                      {mode !== 'stake_duel' && (
                        <TaxonomySheet
                          prefs={prefs}
                          compact={false}
                          availability={availability}
                          recentSelections={recentSelections}
                          onUpdate={applyPrefs}
                          onReset={resetTaxonomy}
                          externalOpen={taxonomyOpen}
                          onExternalClose={() => setTaxonomyOpen(false)}
                          onOpenChange={setTaxonomyOpen}
                        />
                      )}

                      {mode === 'quiz_battle' && (
                        <QuizBattleView
                          bootstrap={bootstrap}
                          prefs={prefs}
                          initialJoinCode={params.join}
                          onStartFriendHost={launchFriendHost}
                          onJoinCode={(c, meta) =>
                            router.push({
                              pathname: '/duels/play',
                              params: {
                                join: c,
                                ...(meta?.questionCount ? { questionCount: String(meta.questionCount) } : {}),
                                ...(meta?.examNameEn ? { examLabel: meta.examNameEn } : {}),
                                ...(meta?.subjectNameEn ? { subjectLabel: meta.subjectNameEn } : {}),
                              },
                            })
                          }
                          busy={challengeBusy}
                        />
                      )}

                      {mode === 'stake_duel' && (
                        <StakeDuelView
                          bootstrap={bootstrap}
                          prefs={prefs}
                          onClearTaxonomy={resetTaxonomy}
                          controller={stakeController}
                          renderToolbarInside={false}
                        />
                      )}

                      {mode === 'test_wars' && (
                        <TestWarsView
                          prefs={prefs}
                          columns={isTablet || isDesktop ? 2 : 1}
                          onClearTaxonomy={resetTaxonomy}
                        />
                      )}

                      {mode === 'leaderboard' && (
                        <LeaderboardView prefs={prefs} availability={availability} />
                      )}
                    </View>
                  </View>

                  {/* Compact & Tablet place Secondary Rail items smoothly below */}
                  {!isDesktop && secondaryRail}
                </View>

                {/* Desktop Right Lobby Column */}
                {isDesktop && <View style={styles.desktopRail}>{secondaryRail}</View>}
              </View>
            )}
          </View>
        </View>
      </Animated.ScrollView>

      <StatsAndCosmeticsModal
        visible={statsOpen}
        onClose={() => setStatsOpen(false)}
        cosmetics={bootstrap?.cosmetics ?? []}
        crowns={bootstrap?.weeklyCrowns ?? []}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: 112,
    flexGrow: 1,
    backgroundColor: arenaLight.bg,
  },
  obsidianTopBand: {
    backgroundColor: obsidian.bg,
    paddingTop: 12,
    paddingBottom: 10,
  },
  headerContainer: {
    width: '100%',
    maxWidth: 1140,
    alignSelf: 'center',
    gap: 14,
  },
  stickyDockShell: {
    zIndex: 35,
    backgroundColor: obsidian.bg,
  },
  stickyTabsBand: {
    backgroundColor: obsidian.bg,
    paddingTop: 4,
    paddingBottom: 42,
  },
  stickyAlabasterLip: {
    backgroundColor: arenaLight.bg,
    marginTop: -24,
    paddingTop: 9,
    borderBottomWidth: 1,
    borderBottomColor: arenaLight.border,
  },
  magneticHandle: {
    alignSelf: 'center',
    width: 38,
    height: 3.5,
    borderRadius: 2,
    backgroundColor: '#C9C4B8',
    marginBottom: 8,
  },
  stickyToolbarContainer: {
    width: '100%',
    maxWidth: 1140,
    alignSelf: 'center',
  },
  sheetBody: {
    flex: 1,
    backgroundColor: arenaLight.bg,
    paddingTop: 14,
  },
  fullSheetLoader: {
    flex: 1,
    minHeight: 420,
  },
  container: {
    flex: 1,
    width: '100%',
    maxWidth: 1140,
    alignSelf: 'center',
    gap: 16,
  },
  desktopGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 24,
  },
  mobileStack: {
    gap: 18,
  },
  mainCol: {
    flex: 1,
    minWidth: 0,
    gap: 16,
  },
  desktopRail: {
    width: 332,
    gap: 16,
  },
  modeSection: {
    gap: 12,
  },
  modeContent: {
    gap: 14,
  },
  modeBar: {
    flexDirection: 'row',
    backgroundColor: obsidian.surface,
    borderRadius: 14,
    padding: 4,
    gap: 4,
    borderWidth: 1,
    borderColor: obsidian.border,
  },
  modeBtn: {
    flex: 1,
    minWidth: 0,
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 11,
  },
  modeBtnStacked: {
    flexDirection: 'column',
    gap: 3,
    paddingHorizontal: 4,
  },
  modeBtnActive: {
    backgroundColor: arenaLight.surface,
  },
  restrictedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFBEB',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 16,
  },
  nudgeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radius.md,
    backgroundColor: arenaLight.surface,
    borderWidth: 1,
    borderColor: arenaLight.border,
    minHeight: MIN_TOUCH_TARGET,
  },
  identityCard: {
    backgroundColor: arenaLight.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 14,
    minHeight: MIN_TOUCH_TARGET,
  },
  splitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  identityChevron: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: arenaLight.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
