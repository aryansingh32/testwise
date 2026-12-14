import { Ionicons } from '@expo/vector-icons';
import type { PracticeBrowseDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Header } from '../../components/Header';
import { AppText, Button, Chip, ErrorState, Loading, MIN_TOUCH_TARGET, Screen } from '../../components/ui';
import { api } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { PetAnchor } from '../../pet/anchors';
import { PetHelpButton, usePetPage } from '../../pet/PetProvider';
import { usePetScrollContainer } from '../../pet/scroll';
import { light, palette, radius } from '../../theme/tokens';

export default function PracticeHubScreen() {
  const { t } = useTranslation();
  const L = useLocalized();
  const params = useLocalSearchParams<{ examId?: string }>();
  const [selectedExamId, setSelectedExamId] = useState<string | undefined>(params.examId);
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('practice-hub', 0);

  usePetPage({ route: '/practice', pageKey: 'practice_hub', scrollKey: 'practice-hub' });

  const browseQ = useQuery({
    queryKey: ['practice-browse', selectedExamId ?? 'default'],
    queryFn: () =>
      api<PracticeBrowseDto>(
        `/v1/practice/browse${selectedExamId ? `?examId=${encodeURIComponent(selectedExamId)}` : ''}`,
      ),
  });

  const data = browseQ.data;

  const startSession = (opts: {
    mode?: 'PRACTICE' | 'MISTAKE' | 'PYQ' | 'REVISION';
    subjectId?: string;
    chapterId?: string;
    topicId?: string;
    title?: string;
  }) => {
    const q = new URLSearchParams();
    q.set('mode', opts.mode ?? 'PRACTICE');
    const ex = selectedExamId ?? data?.selectedExamId ?? undefined;
    if (ex) q.set('examId', ex);
    if (opts.subjectId) q.set('subjectId', opts.subjectId);
    if (opts.chapterId) q.set('chapterId', opts.chapterId);
    if (opts.topicId) q.set('topicId', opts.topicId);
    if (opts.title) q.set('title', opts.title);
    q.set('count', '10');
    router.push(`/practice/session?${q.toString()}` as never);
  };

  return (
    <Screen theme={light}>
      <Header
        title="Practice Hub"
        fallback="/tests"
        petAnchorId="practice.weak_topics"
        right={<PetHelpButton />}
      />
      <ScrollView
        ref={bindScrollRef}
        onScroll={onPetScroll}
        scrollEventThrottle={32}
        refreshControl={
          <RefreshControl refreshing={browseQ.isRefetching} onRefresh={() => void browseQ.refetch()} />
        }
        contentContainerStyle={{
          padding: 18,
          gap: 18,
          paddingBottom: 48,
          maxWidth: 880,
          width: '100%',
          alignSelf: 'center',
        }}
      >
        {browseQ.isLoading ? (
          <Loading />
        ) : browseQ.error ? (
          <ErrorState error={browseQ.error} onRetry={browseQ.refetch} />
        ) : data ? (
          <>
            {data.exams.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {data.exams.map((ex) => (
                  <Chip
                    key={ex.id}
                    label={L(ex.nameEn, ex.nameHi) ?? ex.nameEn}
                    active={(selectedExamId ?? data.selectedExamId) === ex.id}
                    onPress={() => setSelectedExamId(ex.id)}
                  />
                ))}
              </ScrollView>
            )}

            <View style={styles.quickActions}>
              <Button
                title={`Revise mistakes (${data.dueRevisions})`}
                icon="refresh-circle-outline"
                onPress={() => startSession({ mode: 'MISTAKE', title: t('analysis.mistakes') })}
                style={{ flex: 1, minWidth: 160 }}
              />
              <Button
                title="Bookmarks & Vault"
                icon="bookmark-outline"
                variant="secondary"
                onPress={() => router.push('/mistakes')}
                style={{ flex: 1, minWidth: 160 }}
              />
            </View>

            <PetAnchor id="practice.weak_topics" route="/practice" style={{ gap: 10 }}>
              <AppText variant="section">{t('compete.result.weakTopics')}</AppText>
              {data.weakTopics.length === 0 ? (
                <View style={styles.card}>
                  <AppText size={13} muted>
                    No weak topics flagged yet. Pick any subject below or play a Quiz Battle to diagnose focus areas.
                  </AppText>
                </View>
              ) : (
                <View style={{ gap: 8 }}>
                  {data.weakTopics.slice(0, 6).map((w, idx) => (
                    <Pressable
                      key={`${w.subjectId}-${w.topicId ?? idx}`}
                      onPress={() =>
                        startSession({
                          mode: 'PRACTICE',
                          subjectId: w.subjectId,
                          chapterId: w.chapterId ?? undefined,
                          topicId: w.topicId ?? undefined,
                          title: L(w.titleEn, w.titleHi) ?? w.titleEn,
                        })
                      }
                      style={({ pressed }) => [styles.topicRow, pressed && { opacity: 0.7 }]}
                    >
                      <View style={{ flex: 1, gap: 2 }}>
                        <AppText weight="bold" size={14}>
                          {L(w.titleEn, w.titleHi)}
                        </AppText>
                        <AppText size={12} muted>
                          {w.subjectNameEn} · {Math.round(w.accuracy)}% accuracy
                        </AppText>
                      </View>
                      <Ionicons name="play-circle" size={24} color={palette.ink} />
                    </Pressable>
                  ))}
                </View>
              )}
            </PetAnchor>

            <View style={{ gap: 10 }}>
              <AppText variant="section">Subjects</AppText>
              {data.subjects.map((sub) => (
                <View key={sub.id} style={styles.card}>
                  <View style={styles.split}>
                    <View style={{ flex: 1 }}>
                      <AppText weight="extrabold" size={15}>
                        {L(sub.nameEn, sub.nameHi)}
                      </AppText>
                      <AppText size={12} muted>
                        {sub.questionCount} questions · {Math.round(sub.accuracy)}% accuracy
                      </AppText>
                    </View>
                    <Button
                      size="md"
                      title="Practise"
                      onPress={() =>
                        startSession({
                          mode: 'PRACTICE',
                          subjectId: sub.id,
                          title: L(sub.nameEn, sub.nameHi) ?? sub.nameEn,
                        })
                      }
                    />
                  </View>
                </View>
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  quickActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 14,
    gap: 8,
  },
  topicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 14,
    minHeight: MIN_TOUCH_TARGET,
  },
  split: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
});
