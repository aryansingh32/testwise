import { Ionicons } from '@expo/vector-icons';
import {
  type CompeteBootstrapDto,
  type CompeteDailyChallengeDto,
  type CompeteTaxonomyAvailabilityDto,
  type CompeteTaxonomyPreferenceDto,
} from '@testwise/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { CompeteHeader } from '../../components/compete/CompeteHeader';
import { DailyChallengeCard } from '../../components/compete/DailyChallengeCard';
import { LeaderboardView } from '../../components/compete/LeaderboardView';
import { MyActivityPanel } from '../../components/compete/MyActivityPanel';
import { PlayNowStage } from '../../components/compete/PlayNowStage';
import { QuizBattleView } from '../../components/compete/QuizBattleView';
import { StakeDuelSpaceButton } from '../../components/compete/StakeDuelSpaceButton';
import { StakeDuelView } from '../../components/compete/StakeDuelView';
import { StatsAndCosmeticsModal } from '../../components/compete/StatsAndCosmeticsModal';
import { TaxonomySheet } from '../../components/compete/TaxonomySheet';
import { TestWarsView } from '../../components/compete/TestWarsView';
import { TournamentCard } from '../../components/TournamentCard';
import { AppText, Button, ErrorState, Loading, MIN_TOUCH_TARGET, Screen, StateView, arena } from '../../components/ui';
import { Alert } from '../../lib/alert';
import { ApiError, api } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { storage } from '../../lib/storage';
import { PetAnchor } from '../../pet/anchors';
import { usePetPage } from '../../pet/PetProvider';
import { usePetScrollContainer } from '../../pet/scroll';
import { palette, radius } from '../../theme/tokens';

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
      return 'quiz_battle';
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
      return 'sparkles-outline';
  }
}

const COMPETE_STICKY_STYLE_ID = 'tw-compete-sticky-nav-css';
const COMPETE_STICKY_CSS = `
[data-compete-sticky-nav="true"] {
  position: sticky;
  top: 6px;
  z-index: 30;
  padding-top: 2px;
  padding-bottom: 4px;
  border-radius: 16px;
  background-color: rgba(5, 10, 26, 0.92);
  -webkit-backdrop-filter: blur(12px);
  backdrop-filter: blur(12px);
}
`;

export default function CompeteHubScreen() {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config, user, language } = useSession();
  const qc = useQueryClient();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ tab?: string; join?: string }>();

  const hubCfg = config?.['compete.hub'];
  const flags = config?.['features.flags'];
  const paidCfg = config?.['duels.paid'];

  const isDesktop = width >= 1024;
  const isTablet = width >= 768 && width < 1024;
  const compactWidth = width < 390;

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    if (!document.getElementById(COMPETE_STICKY_STYLE_ID)) {
      const style = document.createElement('style');
      style.id = COMPETE_STICKY_STYLE_ID;
      style.textContent = COMPETE_STICKY_CSS;
      document.head.appendChild(style);
    }
  }, []);

  const [mode, setMode] = useState<CompeteMode>(() =>
    resolveInitialMode(params.tab, hubCfg?.defaultMode),
  );
  const [prefs, setPrefs] = useState<CompeteTaxonomyPreferenceDto>({
    ...DEFAULT_PREFS,
    language: language === 'HI' ? 'HI' : 'EN',
  });
  const [prefsDirty, setPrefsDirty] = useState(false);
  const [recentSelections, setRecentSelections] = useState<RecentSelection[]>([]);
  const [taxonomyOpen, setTaxonomyOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [challengeBusy, setChallengeBusy] = useState(false);
  const trackedVisitRef = useRef(false);

  // Sync deep link tab or ?join=CODE challenge params while preserving backward compatibility
  useEffect(() => {
    if (params.join) {
      setMode('quiz_battle');
    } else if (params.tab) {
      setMode(resolveInitialMode(params.tab, hubCfg?.defaultMode));
    }
  }, [params.tab, params.join, hubCfg?.defaultMode]);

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

  // Hydrate initial server preferences once if user hasn't modified filters this session
  useEffect(() => {
    const serverPrefs = bootstrapQ.data?.preferences;
    if (serverPrefs && !prefsDirty) {
      setPrefs(serverPrefs);
      void storage.set(PREFS_STORAGE_KEY, JSON.stringify(serverPrefs));
    }
  }, [bootstrapQ.data?.preferences, prefsDirty]);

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
    enabled: Boolean(bootstrapQ.data),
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

  const enabledModes = useMemo<CompeteMode[]>(() => {
    const order = (hubCfg?.modeOrder ?? [
      'quiz_battle',
      'stake_duel',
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

  // Keep active mode valid if admin turns off a tab
  useEffect(() => {
    if (!enabledModes.includes(mode)) {
      setMode(enabledModes[0]);
    }
  }, [enabledModes, mode]);

  const { bindScrollRef, onPetScroll } = usePetScrollContainer(`arena-${mode}`, 0);
  usePetPage({
    route: '/arena',
    pageKey: 'arena',
    subTab: mode,
    scrollKey: `arena-${mode}`,
    dark: true,
    mode:
      taxonomyOpen ||
      statsOpen ||
      historyModalOpen ||
      (bootstrap && !bootstrap.eligibility.quizBattleAllowed && !bootstrap.eligibility.stakeDuelAllowed)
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
  }, [bootstrap?.activity?.activeDuel, bootstrap?.profile?.rating, bootstrap?.profile?.subjectRatings, prefs, scopeLabels]);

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
    [bootstrap?.profile?.rating, bootstrap?.profile?.subjectRatings, prefs, qc, scopeLabels, t],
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

  const hubPaused = Boolean(
    bootstrap && !bootstrap.eligibility.quizBattleAllowed && !bootstrap.eligibility.stakeDuelAllowed,
  );
  const overallProfile = bootstrap?.profile;
  const currentStreak = overallProfile?.streak ?? 0;
  const activeTier = overallProfile?.tier;

  const secondaryRail = (
    <View style={{ gap: 14 }}>
      {/* Compact Season & Performance Strip (avoids duplicating overall Bronze/1200 shown in header) */}
      {overallProfile && (
        <Pressable
          onPress={() => setStatsOpen(true)}
          accessibilityRole="button"
          style={({ pressed }) => [styles.identityCard, pressed && { opacity: 0.9 }]}
        >
          <View style={styles.splitRow}>
            <View style={styles.identityChevron}>
              <Ionicons name="medal-outline" size={18} color={palette.amber} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText size={13} weight="extrabold" color="#FFFFFF" numberOfLines={1}>
                {bootstrap?.activeSeason
                  ? L(bootstrap.activeSeason.titleEn, bootstrap.activeSeason.titleHi)
                  : L(activeTier?.name ?? 'Bronze', activeTier?.nameHi ?? 'ब्रॉन्ज़')}
              </AppText>
              <AppText size={12} color="rgba(255,255,255,0.68)">
                {t('duels.record', {
                  w: overallProfile.wins,
                  l: overallProfile.losses,
                  d: overallProfile.draws,
                })}
                {currentStreak > 1 ? ` · ${t('compete.streakCount', { n: currentStreak })}` : ''}
              </AppText>
            </View>
            <Ionicons name="chevron-forward" size={16} color={palette.amber} />
          </View>
        </Pressable>
      )}

      {/* Daily Challenge */}
      {hubCfg?.dailyChallengeEnabled !== false && bootstrap?.dailyChallenge && (
        <DailyChallengeCard challenge={bootstrap.dailyChallenge} onPlay={launchDailyChallenge} />
      )}

      {/* Featured Test War */}
      {bootstrap?.featuredTournament && (
        <PetAnchor id="compete.featured_war" route="/arena" style={{ gap: 8 }}>
          <View style={styles.splitRow}>
            <AppText weight="extrabold" size={14} color="#FFFFFF">
              {t('compete.modes.test_wars')}
            </AppText>
            <Pressable onPress={() => setMode('test_wars')} hitSlop={8}>
              <AppText size={12} weight="bold" color={palette.amber}>
                {t('common.seeAll')}
              </AppText>
            </Pressable>
          </View>
          <TournamentCard t={bootstrap.featuredTournament} />
        </PetAnchor>
      )}

      {/* My Activity */}
      <MyActivityPanel activity={bootstrap?.activity} onHistoryModalChange={setHistoryModalOpen} />
    </View>
  );

  return (
    <Screen theme={arena}>
      <ScrollView
        ref={bindScrollRef}
        onScroll={onPetScroll}
        scrollEventThrottle={32}
        refreshControl={
          <RefreshControl
            refreshing={bootstrapQ.isRefetching}
            onRefresh={() => {
              void bootstrapQ.refetch();
              void taxonomyQ.refetch();
            }}
            tintColor="#FFFFFF"
          />
        }
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: compactWidth ? 14 : 20 },
        ]}
      >
        <View style={styles.container}>
          <CompeteHeader
            bootstrap={bootstrap}
            onOpenStats={() => setStatsOpen(true)}
            compactWidth={compactWidth}
          />

          {bootstrapQ.isLoading && !bootstrap ? (
            <Loading theme={arena} />
          ) : bootstrapQ.error && !bootstrap ? (
            <ErrorState theme={arena} error={bootstrapQ.error} onRetry={bootstrapQ.refetch} />
          ) : (
            <View style={isDesktop ? styles.desktopGrid : styles.mobileStack}>
              {/* Primary Play & Discovery Column */}
              <View style={styles.mainCol}>
                {hubPaused ? (
                  <View style={styles.restrictedBox}>
                    <Ionicons name="shield-half-outline" size={26} color={palette.amber} />
                    <View style={{ flex: 1, gap: 4 }}>
                      <AppText weight="extrabold" size={15} color="#FFFFFF">
                        {bootstrap?.eligibility.quizBattleReasonEn
                          ? t('compete.states.restrictedTitle')
                          : t('compete.states.disabledTitle')}
                      </AppText>
                      <AppText size={13} color="rgba(255,255,255,0.72)">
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

                {/* Nudge new student without target exam, non-blocking */}
                {!prefs.examId && (availability?.exams?.length ?? 0) > 0 && (
                  <Pressable onPress={() => setTaxonomyOpen(true)} style={styles.nudgeBar}>
                    <Ionicons name="compass-outline" size={16} color={palette.amber} />
                    <AppText size={12} color="rgba(255,255,255,0.8)" style={{ flex: 1 }}>
                      {t('compete.states.chooseTargetExam')}
                    </AppText>
                    <Ionicons name="chevron-forward" size={15} color="rgba(255,255,255,0.5)" />
                  </Pressable>
                )}

                {/* Shared Taxonomy Selector Bar + Modal Sheet */}
                <TaxonomySheet
                  prefs={prefs}
                  availability={availability}
                  recentSelections={recentSelections}
                  onUpdate={applyPrefs}
                  onReset={resetTaxonomy}
                  externalOpen={taxonomyOpen}
                  onExternalClose={() => setTaxonomyOpen(false)}
                  onOpenChange={setTaxonomyOpen}
                />

                {/* Mode Navigation & Bounded Active Mode Section (sticks at top while scrolling mode content, releases when section ends) */}
                <View style={styles.modeSection}>
                  <View
                    {...(Platform.OS === 'web' ? ({ dataSet: { competeStickyNav: 'true' } } as object) : {})}
                    style={styles.stickyNavShell}
                  >
                    <PetAnchor id="arena.tabs" route="/arena" subTab={mode}>
                      <View style={[styles.modeBar, width < 480 && styles.modeBarWrap]}>
                        {enabledModes.map((m) => {
                          const active = mode === m;
                          if (m === 'stake_duel') {
                            return (
                              <StakeDuelSpaceButton
                                key={m}
                                label={t(`compete.modes.${m}`)}
                                active={active}
                                halfWidth={width < 480}
                                compact={compactWidth}
                                onPress={() => setMode(m)}
                              />
                            );
                          }
                          return (
                            <Pressable
                              key={m}
                              onPress={() => setMode(m)}
                              style={({ pressed }) => [
                                styles.modeBtn,
                                width < 480 && styles.modeBtnHalf,
                                active && styles.modeBtnActive,
                                pressed && { opacity: 0.85 },
                              ]}
                              accessibilityRole="tab"
                              accessibilityState={{ selected: active }}
                            >
                              <Ionicons
                                name={modeIcon(m, active)}
                                size={14}
                                color={active ? palette.amber : 'rgba(255,255,255,0.62)'}
                              />
                              <AppText
                                weight={active ? 'extrabold' : 'bold'}
                                size={compactWidth ? 12 : 13}
                                color={active ? '#FFFFFF' : 'rgba(255,255,255,0.78)'}
                                numberOfLines={1}
                                adjustsFontSizeToFit
                                minimumFontScale={0.86}
                              >
                                {t(`compete.modes.${m}`)}
                              </AppText>
                            </Pressable>
                          );
                        })}
                      </View>
                    </PetAnchor>
                  </View>

                  <View style={styles.modeContent}>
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

                    {mode === 'stake_duel' && <StakeDuelView bootstrap={bootstrap} />}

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
      </ScrollView>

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
    paddingTop: 12,
    paddingBottom: 112,
    flexGrow: 1,
  },
  container: {
    width: '100%',
    maxWidth: 1180,
    alignSelf: 'center',
    gap: 14,
  },
  desktopGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 20,
  },
  mobileStack: {
    gap: 16,
  },
  mainCol: {
    flex: 1,
    minWidth: 0,
    gap: 14,
  },
  desktopRail: {
    width: 340,
    gap: 16,
  },
  modeSection: {
    gap: 12,
  },
  stickyNavShell: {
    zIndex: 30,
  },
  modeContent: {
    gap: 14,
  },
  modeBar: {
    flexDirection: 'row',
    backgroundColor: '#0A132C',
    borderRadius: radius.md,
    padding: 5,
    gap: 6,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  modeBarWrap: {
    flexWrap: 'wrap',
  },
  modeBtn: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.03)',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  modeBtnHalf: {
    flexBasis: '48%',
    flexGrow: 1,
  },
  modeBtnActive: {
    backgroundColor: arena.surfaceAlt,
    borderColor: 'rgba(245,158,11,0.65)',
  },
  restrictedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#16244D',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.35)',
    padding: 16,
  },
  nudgeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
    minHeight: MIN_TOUCH_TARGET,
  },
  identityCard: {
    backgroundColor: '#16244D',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    padding: 12,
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
    backgroundColor: 'rgba(245,158,11,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
