import { Ionicons } from '@expo/vector-icons';
import type { ExamHubDto } from '@testwise/shared';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLocalized } from '../../lib/format';
import { arenaLight, obsidian, radius } from '../../theme/tokens';
import { AppText, Button, StateView } from '../ui';

export function ExamInsightsTab({
  hub,
  onStartPractice,
  onOpenPyqs,
}: {
  hub: ExamHubDto;
  onStartPractice?: () => void;
  onOpenPyqs?: () => void;
}) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { insights, stats } = hub;

  if (!insights.hasData && stats.attemptedQuestions === 0) {
    return (
      <View style={styles.emptyCard}>
        <StateView
          theme={arenaLight}
          icon="analytics-outline"
          title={t('examHub.insightsEmptyTitle')}
          body={t('examHub.insightsEmptyBody')}
        />
        <View style={styles.emptyActions}>
          {onStartPractice && <Button
            title={t('examHub.startPracticeCta')}
            icon="play-outline"
            onPress={onStartPractice}
            style={{ flex: 1, minWidth: 150 }}
          />}
          {onOpenPyqs && <Button
              title={t('examHub.modules.PYQ')}
              variant="secondary"
              onPress={onOpenPyqs}
              style={{ flex: 1, minWidth: 150 }}
          />}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {/* Summary Metrics */}
      <View style={styles.metricsRow}>
        <View style={styles.metricCard}>
          <AppText numeric weight="extrabold" size={22} color="#047857">
            {stats.accuracy != null ? `${Math.round(stats.accuracy)}%` : '—'}
          </AppText>
          <AppText size={11.5} color={arenaLight.textMuted}>
            {t('result.accuracy')}
          </AppText>
        </View>
        <View style={styles.metricCard}>
          <AppText numeric weight="extrabold" size={22} color={arenaLight.text}>
            {stats.attemptedQuestions}
          </AppText>
          <AppText size={11.5} color={arenaLight.textMuted}>
            {t('examHub.attempted')}
          </AppText>
        </View>
        <View style={styles.metricCard}>
          <AppText numeric weight="extrabold" size={22} color="#B91C1C">
            {insights.recentMistakesCount}
          </AppText>
          <AppText size={11.5} color={arenaLight.textMuted}>
            {t('examHub.unresolvedShort')}
          </AppText>
        </View>
      </View>

      {/* Resume Practice Prompt */}
      {insights.resumePractice && (
        <View style={styles.resumeBox}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText weight="bold" size={12} color={obsidian.accent}>
              {t('home.continue')}
            </AppText>
            <AppText weight="extrabold" size={15} color={obsidian.text}>
              {L(insights.resumePractice.labelEn, insights.resumePractice.labelHi ?? null)}
            </AppText>
          </View>
          <Button
            title={t('store.resume')}
            size="md"
            onPress={() => {
              const p = new URLSearchParams({
                mode: 'PRACTICE',
                examId: hub.exam.id,
                count: '10',
                ...(insights.resumePractice?.subjectId
                  ? { subjectId: insights.resumePractice.subjectId }
                  : {}),
                ...(insights.resumePractice?.chapterId
                  ? { chapterId: insights.resumePractice.chapterId }
                  : {}),
              });
              router.push(`/practice/session?${p.toString()}` as never);
            }}
          />
        </View>
      )}

      {/* Weak Chapters */}
      {insights.weakChapters.length > 0 && (
        <View style={styles.card}>
          <AppText weight="extrabold" size={15} color={arenaLight.text}>
            {t('examHub.weakAreasTitle')}
          </AppText>
          {insights.weakChapters.map((w) => {
            const label = L(w.nameEn, w.nameHi) || w.nameEn;
            return (
              <View key={w.chapterId} style={styles.chapterRow}>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <AppText weight="bold" size={13.5} color={arenaLight.text} numberOfLines={1}>
                    {label}
                  </AppText>
                  <AppText numeric size={12} color={arenaLight.textMuted}>
                    {w.subjectNameEn} · {w.attemptedCount} Qs
                    {w.accuracy != null ? ` · ${Math.round(w.accuracy)}%` : ''}
                    {w.mistakeCount > 0 ? ` · ${w.mistakeCount} mistakes` : ''}
                  </AppText>
                </View>
                <Pressable
                  onPress={() => {
                    const p = new URLSearchParams({
                      mode: 'PRACTICE',
                      examId: hub.exam.id,
                      chapterId: w.chapterId,
                      count: '10',
                      title: label,
                    });
                    router.push(`/practice/session?${p.toString()}` as never);
                  }}
                  style={styles.practisePill}
                  accessibilityRole="button"
                >
                  <AppText weight="bold" size={12} color={obsidian.text}>
                    {t('examHub.practiseShort')}
                  </AppText>
                </Pressable>
              </View>
            );
          })}
        </View>
      )}

      {/* Strong Chapters */}
      {insights.strongChapters.length > 0 && (
        <View style={styles.card}>
          <AppText weight="extrabold" size={15} color={arenaLight.text}>
            {t('examHub.strongAreasTitle')}
          </AppText>
          {insights.strongChapters.map((s) => (
            <View key={s.chapterId} style={styles.chapterRow}>
              <Ionicons name="checkmark-circle" size={18} color="#047857" />
              <View style={{ flex: 1, minWidth: 0 }}>
                <AppText weight="bold" size={13.5} color={arenaLight.text} numberOfLines={1}>
                  {L(s.nameEn, s.nameHi)}
                </AppText>
                <AppText numeric size={12} color={arenaLight.textMuted}>
                  {s.subjectNameEn} · {s.attemptedCount} Qs
                </AppText>
              </View>
              {s.accuracy != null && (
                <AppText numeric weight="extrabold" size={13.5} color="#047857">
                  {Math.round(s.accuracy)}%
                </AppText>
              )}
            </View>
          ))}
        </View>
      )}

      {/* Notebook Link */}
      <Pressable
        onPress={() => router.push({ pathname: '/mistakes', params: { examId: hub.exam.id } })}
        style={styles.notebookLink}
        accessibilityRole="button"
      >
        <Ionicons name="book-outline" size={18} color="#92400E" />
        <View style={{ flex: 1 }}>
          <AppText weight="bold" size={13.5} color={arenaLight.text}>
            {t('notebook.title')}
          </AppText>
          <AppText numeric size={12} color={arenaLight.textMuted}>
            {t('examHub.pendingRevision', { count: insights.pendingRevisionCount })}
          </AppText>
        </View>
        <Ionicons name="chevron-forward" size={16} color={arenaLight.textFaint} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 14 },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 18,
    gap: 12,
  },
  emptyActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metricsRow: { flexDirection: 'row', gap: 10 },
  metricCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 14,
    alignItems: 'center',
    gap: 2,
  },
  resumeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 15,
    borderRadius: radius.md,
    backgroundColor: obsidian.bg,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 15,
    gap: 10,
  },
  chapterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F3F1EC',
  },
  practisePill: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: obsidian.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notebookLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFDF7',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 14,
  },
});
