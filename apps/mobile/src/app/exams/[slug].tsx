import { EXAM_HUB_MODULES, type ExamHubDto, type ExamHubModuleKey } from '@testwise/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { DetailState } from '../../components/Header';
import { ExamCompeteTab } from '../../components/exam/ExamCompeteTab';
import { ExamHubHeader, ExamModuleSwitcher } from '../../components/exam/ExamHubHeader';
import { ExamInsightsTab } from '../../components/exam/ExamInsightsTab';
import { ExamOverviewTab } from '../../components/exam/ExamOverviewTab';
import { ExamPracticeTab } from '../../components/exam/ExamPracticeTab';
import { ExamPyqTab } from '../../components/exam/ExamPyqTab';
import { ExamSeriesTab } from '../../components/exam/ExamSeriesTab';
import { ExamSyllabusTab } from '../../components/exam/ExamSyllabusTab';
import { Screen } from '../../components/ui';
import { Alert } from '../../lib/alert';
import { ApiError, fetchExamHub, toggleExamFollow } from '../../lib/api';
import { useSession } from '../../lib/session';
import { useLocalized } from '../../lib/format';
import { usePetPage } from '../../pet/PetProvider';
import { usePetScrollContainer } from '../../pet/scroll';
import { arenaLight, obsidian } from '../../theme/tokens';

export default function ExamHubScreen() {
  const { t } = useTranslation();
  const L = useLocalized();
  const { refreshUser } = useSession();
  const qc = useQueryClient();
  const { slug, module: moduleParam } = useLocalSearchParams<{ slug: string; module?: string }>();
  const { width } = useWindowDimensions();
  const compactWidth = width < 390;

  const { bindScrollRef, onPetScroll } = usePetScrollContainer(`exam-${slug ?? ''}`, 0);
  usePetPage({ route: `/exams/${slug ?? ''}`, pageKey: 'exam_hub', scrollKey: `exam-${slug ?? ''}` });

  const hubQ = useQuery({
    queryKey: ['exam-hub', slug],
    queryFn: () => fetchExamHub(slug),
    enabled: Boolean(slug),
  });

  const enabledModules = useMemo<ExamHubModuleKey[]>(() => {
    const raw = hubQ.data?.exam.hubConfig?.enabledModules;
    const valid = raw?.filter((m): m is ExamHubModuleKey => EXAM_HUB_MODULES.includes(m));
    return valid && valid.length > 0 ? valid : [...EXAM_HUB_MODULES];
  }, [hubQ.data?.exam.hubConfig?.enabledModules]);

  const initialRequested = moduleParam?.toUpperCase() as ExamHubModuleKey | undefined;
  const [selectedModule, setSelectedModule] = useState<ExamHubModuleKey | null>(
    initialRequested && EXAM_HUB_MODULES.includes(initialRequested) ? initialRequested : null,
  );
  const [pyqJumpYear, setPyqJumpYear] = useState<number | null>(null);
  const activeModule =
    selectedModule && enabledModules.includes(selectedModule) ? selectedModule : enabledModules[0];

  const followMut = useMutation({
    mutationFn: (next: boolean) => toggleExamFollow(slug, next),
    onMutate: async (next) => {
      await qc.cancelQueries({ queryKey: ['exam-hub', slug] });
      const prev = qc.getQueryData<ExamHubDto>(['exam-hub', slug]);
      if (prev) {
        qc.setQueryData<ExamHubDto>(['exam-hub', slug], { ...prev, userFollowing: next });
      }
      return { prev };
    },
    onSuccess: (res) => {
      const prev = qc.getQueryData<ExamHubDto>(['exam-hub', slug]);
      if (prev) {
        qc.setQueryData<ExamHubDto>(['exam-hub', slug], {
          ...prev,
          userFollowing: res.userFollowing,
        });
      }
      void qc.invalidateQueries({ queryKey: ['home'] });
      void refreshUser();
    },
    onError: (err, _next, ctx) => {
      if (ctx?.prev) qc.setQueryData(['exam-hub', slug], ctx.prev);
      Alert.alert(t('common.error'), err instanceof ApiError ? err.message : t('errors.unknown'));
    },
  });

  if (hubQ.isLoading || hubQ.error || !hubQ.data) {
    return (
      <DetailState
        title={t('examHub.title')}
        fallback="/home"
        theme={arenaLight}
        petAnchorId="examHub.header"
        loading={hubQ.isLoading}
        error={hubQ.error}
        onRetry={() => void hubQ.refetch()}
      />
    );
  }

  const hub = hubQ.data;
  const examTitle = L(hub.exam.nameEn, hub.exam.nameHi) || hub.exam.nameEn;

  const launchDefaultPractice = () => {
    if (!enabledModules.includes('PRACTICE')) return;
    const qs = new URLSearchParams({
      mode: 'PRACTICE',
      examId: hub.exam.id,
      count: '10',
      title: examTitle,
    });
    router.push(`/practice/session?${qs.toString()}` as never);
  };

  return (
    <Screen theme={arenaLight} style={{ backgroundColor: obsidian.bg }}>
      <ScrollView
        ref={bindScrollRef}
        onScroll={onPetScroll}
        scrollEventThrottle={32}
        stickyHeaderIndices={[1]}
        refreshControl={
          <RefreshControl
            refreshing={hubQ.isRefetching}
            onRefresh={() => void hubQ.refetch()}
            tintColor={obsidian.text}
          />
        }
        style={{ backgroundColor: arenaLight.bg }}
        contentContainerStyle={styles.scrollContent}
      >
        {/* 0: Obsidian Header */}
        <ExamHubHeader
          hub={hub}
          following={hub.userFollowing}
          followBusy={followMut.isPending}
          onToggleFollow={() => followMut.mutate(!hub.userFollowing)}
          compactWidth={compactWidth}
        />

        {/* 1: Sticky Module Switcher */}
        <ExamModuleSwitcher
          enabledModules={enabledModules}
          activeModule={activeModule}
          onSelect={setSelectedModule}
          compactWidth={compactWidth}
        />

        {/* 2: Warm Porcelain Content Desk */}
        <View style={[styles.bodySheet, { paddingHorizontal: compactWidth ? 14 : 20 }]}>
          <View style={styles.container}>
            {activeModule === 'OVERVIEW' && (
              <ExamOverviewTab
                hub={hub}
                onStartPractice={enabledModules.includes('PRACTICE') ? launchDefaultPractice : undefined}
                onSelectModule={(m) => {
                  if (m === 'PYQ') setPyqJumpYear(null);
                  setSelectedModule(m);
                }}
                onOpenPyqYear={(yr) => {
                  setPyqJumpYear(yr);
                  setSelectedModule('PYQ');
                }}
              />
            )}
            {activeModule === 'SYLLABUS' && (
              <ExamSyllabusTab examId={hub.exam.id} subjects={hub.syllabus} />
            )}
            {activeModule === 'PRACTICE' && <ExamPracticeTab hub={hub} />}
            {activeModule === 'SERIES' && (
              <ExamSeriesTab examId={hub.exam.id} series={hub.series} />
            )}
            {activeModule === 'PYQ' && <ExamPyqTab hub={hub} initialYear={pyqJumpYear} />}
            {activeModule === 'COMPETE' && <ExamCompeteTab hub={hub} />}
            {activeModule === 'INSIGHTS' && (
              <ExamInsightsTab
                hub={hub}
                onStartPractice={enabledModules.includes('PRACTICE') ? launchDefaultPractice : undefined}
                onOpenPyqs={enabledModules.includes('PYQ') ? () => setSelectedModule('PYQ') : undefined}
              />
            )}
          </View>
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
    paddingBottom: 60,
    backgroundColor: arenaLight.bg,
  },
  bodySheet: {
    flex: 1,
    paddingTop: 14,
    backgroundColor: arenaLight.bg,
  },
  container: {
    width: '100%',
    maxWidth: 1080,
    alignSelf: 'center',
  },
});
