import { Ionicons } from '@expo/vector-icons';
import type { Difficulty, ExamHubDto } from '@testwise/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLocalized } from '../../lib/format';
import { arenaLight, obsidian, radius } from '../../theme/tokens';
import { AppText, Chip, MIN_TOUCH_TARGET } from '../ui';

const COUNTS = [5, 10, 15, 20] as const;

export function ExamPracticeTab({ hub }: { hub: ExamHubDto }) {
  const { t } = useTranslation();
  const L = useLocalized();
  const [count, setCount] = useState<number>(10);
  const [difficulty, setDifficulty] = useState<Difficulty | 'ALL'>('ALL');

  const launch = (opts: {
    mode: 'PRACTICE' | 'ADAPTIVE' | 'SPEED' | 'MISTAKE';
    subjectId?: string;
    chapterId?: string;
    title: string;
  }) => {
    const qs = new URLSearchParams({
      mode: opts.mode,
      examId: hub.exam.id,
      count: String(count),
      title: opts.title,
      ...(opts.subjectId ? { subjectId: opts.subjectId } : {}),
      ...(opts.chapterId ? { chapterId: opts.chapterId } : {}),
      ...(difficulty !== 'ALL' ? { difficulty } : {}),
    });
    router.push(`/practice/session?${qs.toString()}` as never);
  };

  const examName = L(hub.exam.nameEn, hub.exam.nameHi) || hub.exam.nameEn;

  return (
    <View style={styles.root}>
      {/* Controls Bar */}
      <View style={styles.card}>
        <AppText weight="extrabold" size={14.5} color={arenaLight.text}>
          {t('examHub.sessionConfig')}
        </AppText>
        <View style={styles.controlGroup}>
          <AppText weight="bold" size={12} color={arenaLight.textMuted}>
            {t('compete.taxonomy.questions')}
          </AppText>
          <View style={styles.chipRow}>
            {COUNTS.map((c) => (
              <Chip
                key={c}
                theme={arenaLight}
                compact
                label={`${c} Qs`}
                active={count === c}
                onPress={() => setCount(c)}
              />
            ))}
          </View>
        </View>
        <View style={styles.controlGroup}>
          <AppText weight="bold" size={12} color={arenaLight.textMuted}>
            {t('compete.taxonomy.difficulty')}
          </AppText>
          <View style={styles.chipRow}>
            {(['ALL', 'EASY', 'MEDIUM', 'HARD'] as const).map((d) => (
              <Chip
                key={d}
                theme={arenaLight}
                compact
                label={d === 'ALL' ? t('store.all') : t(`store.diff${d}`)}
                active={difficulty === d}
                onPress={() => setDifficulty(d)}
              />
            ))}
          </View>
        </View>
      </View>

      {/* Core Launchers */}
      <View style={styles.launcherGrid}>
        <Pressable
          onPress={() => launch({ mode: 'PRACTICE', title: `${examName} Practice` })}
          style={({ pressed }) => [styles.launcherCard, pressed && { opacity: 0.88 }]}
          accessibilityRole="button"
        >
          <View style={[styles.launcherIcon, { backgroundColor: '#EFF6FF' }]}>
            <Ionicons name="school-outline" size={20} color="#1D4ED8" />
          </View>
          <AppText weight="extrabold" size={14.5} color={arenaLight.text}>
            {t('examHub.freePractice')}
          </AppText>
          <AppText size={12} color={arenaLight.textMuted}>
            {t('examHub.freePracticeDesc')}
          </AppText>
        </Pressable>

        <Pressable
          onPress={() => launch({ mode: 'ADAPTIVE', title: `${examName} Adaptive` })}
          style={({ pressed }) => [styles.launcherCard, pressed && { opacity: 0.88 }]}
          accessibilityRole="button"
        >
          <View style={[styles.launcherIcon, { backgroundColor: '#F5F3FF' }]}>
            <Ionicons name="sparkles-outline" size={20} color="#7C3AED" />
          </View>
          <AppText weight="extrabold" size={14.5} color={arenaLight.text}>
            {t('examHub.adaptivePractice')}
          </AppText>
          <AppText size={12} color={arenaLight.textMuted}>
            {t('examHub.adaptivePracticeDesc')}
          </AppText>
        </Pressable>

        <Pressable
          onPress={() => launch({ mode: 'SPEED', title: `${examName} Speed Sprint` })}
          style={({ pressed }) => [styles.launcherCard, pressed && { opacity: 0.88 }]}
          accessibilityRole="button"
        >
          <View style={[styles.launcherIcon, { backgroundColor: '#FFFBEB' }]}>
            <Ionicons name="stopwatch-outline" size={20} color="#B45309" />
          </View>
          <AppText weight="extrabold" size={14.5} color={arenaLight.text}>
            {t('examHub.speedSprint')}
          </AppText>
          <AppText size={12} color={arenaLight.textMuted}>
            {t('examHub.speedSprintDesc')}
          </AppText>
        </Pressable>

        <Pressable
          onPress={() => launch({ mode: 'MISTAKE', title: `${examName} Mistakes` })}
          style={({ pressed }) => [styles.launcherCard, pressed && { opacity: 0.88 }]}
          accessibilityRole="button"
        >
          <View style={[styles.launcherIcon, { backgroundColor: '#ECFDF5' }]}>
            <Ionicons name="refresh-circle-outline" size={20} color="#047857" />
          </View>
          <AppText weight="extrabold" size={14.5} color={arenaLight.text}>
            {t('examHub.mistakesDrill')}
          </AppText>
          <AppText numeric size={12} color={arenaLight.textMuted}>
            {hub.stats.unresolvedMistakes > 0
              ? t('examHub.unresolvedCount', { count: hub.stats.unresolvedMistakes })
              : t('examHub.mistakesDrillDesc')}
          </AppText>
        </Pressable>
      </View>

      {/* Weak Chapters Quick Drill */}
      {hub.insights.weakChapters.length > 0 && (
        <View style={styles.card}>
          <AppText weight="extrabold" size={15} color={arenaLight.text}>
            {t('examHub.weakAreasTitle')}
          </AppText>
          {hub.insights.weakChapters.slice(0, 4).map((w) => {
            const label = L(w.nameEn, w.nameHi) || w.nameEn;
            return (
              <Pressable
                key={w.chapterId}
                onPress={() => launch({ mode: 'PRACTICE', chapterId: w.chapterId, title: label })}
                style={({ pressed }) => [styles.rowBtn, pressed && { opacity: 0.84 }]}
                accessibilityRole="button"
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <AppText weight="bold" size={13.5} color={arenaLight.text} numberOfLines={1}>
                    {label}
                  </AppText>
                  <AppText numeric size={12} color={arenaLight.textMuted}>
                    {w.subjectNameEn}
                    {w.accuracy != null ? ` · ${Math.round(w.accuracy)}% acc` : ''}
                    {w.mistakeCount > 0 ? ` · ${w.mistakeCount} mistakes` : ''}
                  </AppText>
                </View>
                <View style={styles.goPill}>
                  <AppText weight="bold" size={12} color={obsidian.text}>
                    {t('examHub.practiseShort')}
                  </AppText>
                </View>
              </Pressable>
            );
          })}
        </View>
      )}

      {/* Subject-wise Practice */}
      {hub.syllabus.length > 0 && (
        <View style={styles.card}>
          <AppText weight="extrabold" size={15} color={arenaLight.text}>
            {t('examHub.subjectPractice')}
          </AppText>
          {hub.syllabus.map((sub) => {
            const subTitle = L(sub.nameEn, sub.nameHi) || sub.nameEn;
            return (
              <Pressable
                key={sub.id}
                onPress={() => launch({ mode: 'PRACTICE', subjectId: sub.id, title: subTitle })}
                style={({ pressed }) => [styles.rowBtn, pressed && { opacity: 0.84 }]}
                accessibilityRole="button"
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <AppText weight="bold" size={14} color={arenaLight.text} numberOfLines={1}>
                    {subTitle}
                  </AppText>
                  <AppText numeric size={12} color={arenaLight.textMuted}>
                    {sub.questionCount} Qs
                    {sub.attemptedCount > 0 && sub.accuracy != null
                      ? ` · ${Math.round(sub.accuracy)}% acc`
                      : ''}
                  </AppText>
                </View>
                <View style={styles.goPill}>
                  <AppText weight="bold" size={12} color={obsidian.text}>
                    {t('examHub.practiseShort')}
                  </AppText>
                </View>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 14 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 15,
    gap: 12,
  },
  controlGroup: { gap: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  launcherGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  launcherCard: {
    width: '48.6%',
    minWidth: 150,
    flexGrow: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 14,
    gap: 6,
  },
  launcherIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  rowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: MIN_TOUCH_TARGET,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#F3F1EC',
  },
  goPill: {
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: obsidian.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
