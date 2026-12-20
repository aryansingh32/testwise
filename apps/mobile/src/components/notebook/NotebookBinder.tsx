import { Ionicons } from '@expo/vector-icons';
import type { NotebookChapterDto, NotebookListResponseDto } from '@testwise/shared';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useLocalized } from '../../lib/format';
import { arenaLight, obsidian, radius } from '../../theme/tokens';
import { AppText, MIN_TOUCH_TARGET } from '../ui';

function chapterIcon(chapter: NotebookChapterDto): keyof typeof Ionicons.glyphMap {
  if (chapter.kind === 'ALL') return 'layers-outline';
  if (chapter.kind === 'BOOKMARKS') return 'bookmark-outline';
  if (chapter.kind === 'EXAM') return 'school-outline';
  if (chapter.kind === 'CUSTOM') return 'folder-outline';
  switch (chapter.sourceMode) {
    case 'QUIZ_BATTLE':
      return 'sparkles-outline';
    case 'STAKE_DUEL':
      return 'flash-outline';
    case 'TEST_WAR':
      return 'trophy-outline';
    case 'PYQ':
      return 'document-text-outline';
    case 'TEST_SERIES':
    case 'MOCK':
      return 'clipboard-outline';
    default:
      return 'book-outline';
  }
}

export function NotebookBinder({
  stats,
  chapters,
  activeChapterKey,
  resumeChapterKey,
  onSelectChapter,
  compact = false,
}: {
  stats: NotebookListResponseDto['stats'];
  chapters: NotebookChapterDto[];
  activeChapterKey: string;
  resumeChapterKey: string | null;
  onSelectChapter: (chapterKey: string) => void;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const L = useLocalized();

  const resumeChapter = resumeChapterKey
    ? chapters.find((c) => c.chapterKey === resumeChapterKey)
    : null;

  const grouped = [
    {
      title: t('notebook.binderCore'),
      items: chapters.filter((c) => c.kind === 'ALL' || c.kind === 'BOOKMARKS'),
    },
    {
      title: t('notebook.binderExams'),
      items: chapters.filter((c) => c.kind === 'EXAM'),
    },
    {
      title: t('notebook.binderSources'),
      items: chapters.filter((c) => c.kind === 'SOURCE'),
    },
    {
      title: t('notebook.binderCustom'),
      items: chapters.filter((c) => c.kind === 'CUSTOM'),
    },
  ].filter((g) => g.items.length > 0);

  return (
    <View style={styles.root}>
      {/* Summary Strip */}
      {!compact && <View style={styles.statsCard}>
        <AppText weight="extrabold" size={13} color={obsidian.text}>
          {t('notebook.binderSummaryTitle')}
        </AppText>
        <View style={styles.statsGrid}>
          <View style={styles.statCell}>
            <AppText numeric weight="extrabold" size={17} color={obsidian.text}>
              {stats.totalEntries}
            </AppText>
            <AppText size={10.5} color={obsidian.textMuted}>
              {t('notebook.stats.total')}
            </AppText>
          </View>
          <View style={styles.statCell}>
            <AppText numeric weight="extrabold" size={17} color="#FCA5A5">
              {stats.unresolvedCount}
            </AppText>
            <AppText size={10.5} color={obsidian.textMuted}>
              {t('notebook.stats.unresolved')}
            </AppText>
          </View>
          <View style={styles.statCell}>
            <AppText numeric weight="extrabold" size={17} color="#86EFAC">
              {stats.masteredCount}
            </AppText>
            <AppText size={10.5} color={obsidian.textMuted}>
              {t('notebook.stats.mastered')}
            </AppText>
          </View>
          <View style={styles.statCell}>
            <AppText numeric weight="extrabold" size={17} color={obsidian.accent}>
              {stats.reattemptAccuracy != null ? `${Math.round(stats.reattemptAccuracy)}%` : '—'}
            </AppText>
            <AppText size={10.5} color={obsidian.textMuted}>
              {t('notebook.stats.retryAcc')}
            </AppText>
          </View>
        </View>
      </View>}

      {/* Resume Last Chapter */}
      {!compact && resumeChapter && resumeChapter.chapterKey !== activeChapterKey && (
        <Pressable
          onPress={() => onSelectChapter(resumeChapter.chapterKey)}
          accessibilityRole="button"
          style={({ pressed }) => [styles.resumeCard, pressed && { opacity: 0.88 }]}
        >
          <Ionicons name="bookmark" size={16} color="#92400E" />
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText weight="bold" size={11} color="#92400E">
              {t('notebook.resumeChapter')}
            </AppText>
            <AppText weight="extrabold" size={13.5} color={arenaLight.text} numberOfLines={1}>
              {L(resumeChapter.titleEn, resumeChapter.titleHi)}
            </AppText>
          </View>
          <Ionicons name="arrow-forward" size={16} color="#92400E" />
        </Pressable>
      )}

      {/* Chapters TOC */}
      {compact ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.compactRow}>
          {chapters.map((ch) => {
            const active = ch.chapterKey === activeChapterKey;
            return (
              <Pressable
                key={ch.chapterKey}
                onPress={() => onSelectChapter(ch.chapterKey)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.compactPill, active && styles.compactPillActive]}
              >
                <Ionicons
                  name={chapterIcon(ch)}
                  size={14}
                  color={active ? obsidian.text : arenaLight.textMuted}
                />
                <AppText
                  weight={active ? 'extrabold' : 'semibold'}
                  size={12.5}
                  color={active ? obsidian.text : arenaLight.text}
                >
                  {L(ch.titleEn, ch.titleHi)}
                </AppText>
                <AppText
                  numeric
                  weight="bold"
                  size={11}
                  color={active ? obsidian.accent : arenaLight.textFaint}
                >
                  {ch.entryCount}
                </AppText>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : (
        <View style={styles.tocCard}>
          {grouped.map((group) => (
            <View key={group.title} style={styles.groupBlock}>
              <AppText weight="bold" size={11} color={arenaLight.textFaint} style={styles.groupTitle}>
                {group.title}
              </AppText>
              {group.items.map((ch) => {
                const active = ch.chapterKey === activeChapterKey;
                return (
                  <Pressable
                    key={ch.chapterKey}
                    onPress={() => onSelectChapter(ch.chapterKey)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={({ pressed }) => [
                      styles.chapterRow,
                      active && styles.chapterRowActive,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Ionicons
                      name={chapterIcon(ch)}
                      size={16}
                      color={active ? obsidian.accent : arenaLight.textMuted}
                    />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <AppText
                        weight={active ? 'extrabold' : 'semibold'}
                        size={13}
                        color={active ? obsidian.text : arenaLight.text}
                        numberOfLines={1}
                      >
                        {L(ch.titleEn, ch.titleHi)}
                      </AppText>
                    </View>
                    <View style={styles.countBadgeRow}>
                      {ch.unresolvedCount > 0 && (
                        <View
                          style={[
                            styles.unresolvedDot,
                            { backgroundColor: active ? 'rgba(245,184,65,0.22)' : '#FEE2E2' },
                          ]}
                        >
                          <AppText
                            numeric
                            weight="bold"
                            size={10.5}
                            color={active ? obsidian.accent : '#B91C1C'}
                          >
                            {ch.unresolvedCount}
                          </AppText>
                        </View>
                      )}
                      <AppText
                        numeric
                        weight="bold"
                        size={12}
                        color={active ? obsidian.textMuted : arenaLight.textFaint}
                      >
                        {ch.entryCount}
                      </AppText>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  statsCard: {
    backgroundColor: obsidian.bg,
    borderRadius: radius.md,
    padding: 14,
    gap: 10,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 6,
  },
  statCell: {
    flex: 1,
    backgroundColor: obsidian.surface,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 2,
  },
  resumeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    minHeight: MIN_TOUCH_TARGET,
  },
  compactRow: { gap: 8, paddingVertical: 2 },
  compactPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  compactPillActive: {
    backgroundColor: obsidian.bg,
    borderColor: obsidian.bg,
  },
  tocCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 12,
    gap: 14,
  },
  groupBlock: { gap: 4 },
  groupTitle: {
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    paddingHorizontal: 6,
    marginBottom: 2,
  },
  chapterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  chapterRowActive: {
    backgroundColor: obsidian.bg,
  },
  countBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  unresolvedDot: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
  },
});
