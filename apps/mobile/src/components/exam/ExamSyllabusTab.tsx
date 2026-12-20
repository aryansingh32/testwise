import { Ionicons } from '@expo/vector-icons';
import type { ExamHubSubjectProgressDto, MasteryLevel } from '@testwise/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLocalized } from '../../lib/format';
import { PetAnchor } from '../../pet/anchors';
import { arenaLight, obsidian, radius } from '../../theme/tokens';
import { AppText, MIN_TOUCH_TARGET, StateView } from '../ui';

function masteryTone(level: MasteryLevel) {
  switch (level) {
    case 'MASTERED':
      return { bg: '#ECFDF5', fg: '#047857' };
    case 'PROFICIENT':
      return { bg: '#DBEAFE', fg: '#1D4ED8' };
    case 'NEEDS_REVISION':
      return { bg: '#FEE2E2', fg: '#B91C1C' };
    case 'LEARNING':
      return { bg: '#FFFBEB', fg: '#B45309' };
    default:
      return null;
  }
}

export function ExamSyllabusTab({
  examId,
  subjects,
}: {
  examId: string;
  subjects: ExamHubSubjectProgressDto[];
}) {
  const { t } = useTranslation();
  const L = useLocalized();
  const [openSubjects, setOpenSubjects] = useState<Record<string, boolean>>(() =>
    subjects[0] ? { [subjects[0].id]: true } : {},
  );
  const [openChapters, setOpenChapters] = useState<Record<string, boolean>>({});
  const [openTopics, setOpenTopics] = useState<Record<string, boolean>>({});

  if (!subjects.length) {
    return (
      <PetAnchor id="examHub.syllabus" funnel="learn">
        <StateView
          theme={arenaLight}
          icon="git-branch-outline"
          title={t('examHub.syllabusEmpty')}
          body={t('examHub.syllabusEmptyBody')}
        />
      </PetAnchor>
    );
  }

  const launchPractice = (opts: {
    subjectId: string;
    chapterId?: string;
    topicId?: string;
    title: string;
  }) => {
    const qs = new URLSearchParams({
      mode: 'PRACTICE',
      examId,
      subjectId: opts.subjectId,
      count: '10',
      title: opts.title,
      ...(opts.chapterId ? { chapterId: opts.chapterId } : {}),
      ...(opts.topicId ? { topicId: opts.topicId } : {}),
    });
    router.push(`/practice/session?${qs.toString()}` as never);
  };

  return (
    <PetAnchor id="examHub.syllabus" funnel="learn" style={styles.root}>
      {subjects.map((sub) => {
        const subExpanded = Boolean(openSubjects[sub.id]);
        const subTitle = L(sub.nameEn, sub.nameHi) || sub.nameEn;
        return (
          <View key={sub.id} style={styles.subjectCard}>
            <View style={styles.subjectHeader}>
              <Pressable
                onPress={() => setOpenSubjects((prev) => ({ ...prev, [sub.id]: !subExpanded }))}
                accessibilityRole="button"
                accessibilityState={{ expanded: subExpanded }}
                style={styles.expandHit}
              >
                <Ionicons
                  name={subExpanded ? 'chevron-down' : 'chevron-forward'}
                  size={18}
                  color={arenaLight.textMuted}
                />
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <AppText weight="extrabold" size={15.5} color={arenaLight.text} numberOfLines={1}>
                    {subTitle}
                  </AppText>
                  <AppText numeric size={12} color={arenaLight.textMuted}>
                    {sub.questionCount} Qs · {sub.chapters.length} chapters
                    {sub.attemptedCount > 0 && sub.accuracy != null
                      ? ` · ${Math.round(sub.accuracy)}% acc`
                      : ''}
                    {sub.mistakeCount > 0 ? ` · ${sub.mistakeCount} mistakes` : ''}
                  </AppText>
                </View>
              </Pressable>

              <Pressable
                onPress={() => launchPractice({ subjectId: sub.id, title: subTitle })}
                accessibilityRole="button"
                style={({ pressed }) => [styles.practiceBtn, pressed && { opacity: 0.85 }]}
              >
                <Ionicons name="play" size={12} color={obsidian.text} />
                <AppText weight="bold" size={12} color={obsidian.text}>
                  {t('examHub.practiseShort')}
                </AppText>
              </Pressable>
            </View>

            {subExpanded && (
              <View style={styles.chaptersList}>
                {sub.chapters.length === 0 ? (
                  <AppText size={12.5} color={arenaLight.textMuted}>
                    {t('examHub.noChapters')}
                  </AppText>
                ) : (
                  sub.chapters.map((ch) => {
                    const chExpanded = Boolean(openChapters[ch.id]);
                    const chTitle = L(ch.nameEn, ch.nameHi) || ch.nameEn;
                    const chTone = ch.attemptedCount > 0 ? masteryTone(ch.masteryLevel) : null;
                    return (
                      <View key={ch.id} style={styles.chapterBox}>
                        <View style={styles.chapterRow}>
                          <Pressable
                            onPress={() => setOpenChapters((prev) => ({ ...prev, [ch.id]: !chExpanded }))}
                            accessibilityRole="button"
                            accessibilityState={{ expanded: chExpanded }}
                            style={styles.expandHit}
                          >
                            <Ionicons
                              name={chExpanded ? 'chevron-down' : 'chevron-forward'}
                              size={16}
                              color={arenaLight.textFaint}
                            />
                            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                              <View style={styles.rowTitleLine}>
                                <AppText weight="bold" size={14} color={arenaLight.text} numberOfLines={2}>
                                  {chTitle}
                                </AppText>
                                {chTone ? (
                                  <View style={[styles.masteryPill, { backgroundColor: chTone.bg }]}>
                                    <AppText numeric weight="bold" size={10.5} color={chTone.fg}>
                                      {ch.accuracy != null ? `${Math.round(ch.accuracy)}%` : ch.masteryLevel}
                                    </AppText>
                                  </View>
                                ) : null}
                              </View>
                              <AppText numeric size={11.5} color={arenaLight.textMuted}>
                                {ch.questionCount} Qs
                                {ch.topics.length > 0 ? ` · ${ch.topics.length} topics` : ''}
                                {ch.mistakeCount > 0 ? ` · ${ch.mistakeCount} mistakes` : ''}
                              </AppText>
                            </View>
                          </Pressable>

                          <Pressable
                            onPress={() =>
                              launchPractice({ subjectId: sub.id, chapterId: ch.id, title: chTitle })
                            }
                            accessibilityRole="button"
                            disabled={ch.id.startsWith('general:') || ch.questionCount === 0}
                            style={({ pressed }) => [styles.miniPracticeBtn, (ch.id.startsWith('general:') || ch.questionCount === 0) && { opacity: 0.45 }, pressed && { opacity: 0.8 }]}
                          >
                            <AppText weight="bold" size={11.5} color="#92400E">
                              {t('examHub.practiseShort')}
                            </AppText>
                          </Pressable>
                        </View>

                        {chExpanded && ch.topics.length > 0 && (
                          <View style={styles.topicsList}>
                            {ch.topics.map((tp) => {
                              const tpExpanded = Boolean(openTopics[tp.id]);
                              const tpTitle = L(tp.nameEn, tp.nameHi) || tp.nameEn;
                              const tpTone = tp.attemptedCount > 0 ? masteryTone(tp.masteryLevel) : null;
                              return (
                                <View key={tp.id} style={styles.topicWrap}>
                                  <View style={styles.topicRow}>
                                    <Pressable
                                      onPress={() =>
                                        tp.subtopics.length > 0
                                          ? setOpenTopics((prev) => ({ ...prev, [tp.id]: !tpExpanded }))
                                          : launchPractice({
                                              subjectId: sub.id,
                                              chapterId: ch.id,
                                              topicId: tp.id,
                                              title: tpTitle,
                                            })
                                      }
                                      accessibilityRole="button"
                                      style={styles.expandHit}
                                    >
                                      <Ionicons
                                        name={
                                          tp.subtopics.length > 0
                                            ? tpExpanded
                                              ? 'chevron-down'
                                              : 'chevron-forward'
                                            : 'ellipse'
                                        }
                                        size={tp.subtopics.length > 0 ? 14 : 6}
                                        color={arenaLight.textFaint}
                                      />
                                      <View style={{ flex: 1, minWidth: 0 }}>
                                        <AppText weight="semibold" size={13} color={arenaLight.text}>
                                          {tpTitle}
                                        </AppText>
                                        <AppText numeric size={11} color={arenaLight.textMuted}>
                                          {tp.questionCount} Qs
                                          {tpTone && tp.accuracy != null ? ` · ${Math.round(tp.accuracy)}%` : ''}
                                        </AppText>
                                      </View>
                                    </Pressable>

                                    <Pressable
                                      onPress={() =>
                                        launchPractice({
                                          subjectId: sub.id,
                                          chapterId: ch.id,
                                          topicId: tp.id,
                                          title: tpTitle,
                                        })
                                      }
                                      accessibilityRole="button"
                                      style={({ pressed }) => [styles.miniPracticeBtn, pressed && { opacity: 0.8 }]}
                                    >
                                      <AppText weight="bold" size={11} color="#92400E">
                                        {t('examHub.practiseShort')}
                                      </AppText>
                                    </Pressable>
                                  </View>

                                  {tpExpanded && tp.subtopics.length > 0 && (
                                    <View style={styles.subtopicsList}>
                                      {tp.subtopics.map((st) => (
                                        <View key={st.id} style={styles.subtopicRow}>
                                          <AppText size={12} color={arenaLight.textMuted} style={{ flex: 1 }}>
                                            • {L(st.nameEn, st.nameHi)}
                                          </AppText>
                                          <AppText numeric size={11} color={arenaLight.textFaint}>
                                            {st.questionCount} Qs
                                          </AppText>
                                        </View>
                                      ))}
                                    </View>
                                  )}
                                </View>
                              );
                            })}
                          </View>
                        )}
                      </View>
                    );
                  })
                )}
              </View>
            )}
          </View>
        );
      })}
    </PetAnchor>
  );
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  subjectCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    overflow: 'hidden',
  },
  subjectHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  expandHit: {
    flex: 1,
    minWidth: 0,
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  practiceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: obsidian.bg,
    flexShrink: 0,
  },
  chaptersList: {
    borderTopWidth: 1,
    borderTopColor: '#F1EFE8',
    backgroundColor: '#FAF9F5',
    padding: 12,
    gap: 10,
  },
  chapterBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: arenaLight.border,
    overflow: 'hidden',
  },
  chapterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  rowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  masteryPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  miniPracticeBtn: {
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  topicsList: {
    borderTopWidth: 1,
    borderTopColor: '#F3F1EC',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 6,
    backgroundColor: '#FDFCF9',
  },
  topicWrap: { gap: 4 },
  topicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  subtopicsList: {
    paddingLeft: 24,
    paddingBottom: 4,
    gap: 4,
  },
  subtopicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
});
