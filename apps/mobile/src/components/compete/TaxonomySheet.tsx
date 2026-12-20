import { Ionicons } from '@expo/vector-icons';
import type { CompeteTaxonomyAvailabilityDto, CompeteTaxonomyPreferenceDto, Difficulty, DuelFormat } from '@testwise/shared';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { PetAnchor } from '../../pet/anchors';
import { useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { arenaLight, obsidian, palette, radius } from '../../theme/tokens';
import { AppText, Button, MIN_TOUCH_TARGET, arena } from '../ui';

interface TaxonomySheetProps {
  prefs: CompeteTaxonomyPreferenceDto;
  availability?: CompeteTaxonomyAvailabilityDto;
  recentSelections: Array<{ label: string; prefs: Partial<CompeteTaxonomyPreferenceDto> }>;
  onUpdate: (next: CompeteTaxonomyPreferenceDto) => void;
  onReset: () => void;
  compact?: boolean;
  externalOpen?: boolean;
  onExternalClose?: () => void;
  onOpenChange?: (open: boolean) => void;
}

export function TaxonomySheet({
  prefs,
  availability,
  recentSelections,
  onUpdate,
  onReset,
  compact,
  externalOpen,
  onExternalClose,
  onOpenChange,
}: TaxonomySheetProps) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config } = useSession();
  const { width } = useWindowDimensions();
  const isTabletOrDesktop = width >= 768;

  const [internalOpen, setInternalOpen] = useState(false);
  const open = Boolean(externalOpen || internalOpen);
  const setOpen = (v: boolean) => {
    setInternalOpen(v);
    onOpenChange?.(v);
    if (!v && onExternalClose) onExternalClose();
  };

  const [section, setSection] = useState<'exam' | 'subject' | 'chapter' | 'topic' | 'options'>('exam');
  const [search, setSearch] = useState('');

  const formatsCfg = config?.['compete.formats'];
  const flags = config?.['features.flags'];
  const hindiAllowed = flags?.hindiContent !== false;
  const enabledFormats = (formatsCfg?.formats ?? []).filter((f) => f.enabled);
  const supportedCounts = formatsCfg?.supportedQuestionCounts ?? [5, 10];

  const selectedExam = availability?.exams.find((e) => e.id === prefs.examId);
  const selectedSubject = availability?.subjects.find((s) => s.id === prefs.subjectId);
  const selectedChapter = availability?.chapters.find((c) => c.id === prefs.chapterId);
  const selectedTopic = availability?.topics.find((tp) => tp.id === prefs.topicId);
  const selectedSubtopic = availability?.subtopics.find((st) => st.id === prefs.subtopicId);
  const hasAnyScopeFilter = Boolean(prefs.subjectId || prefs.chapterId || prefs.topicId || prefs.subtopicId || prefs.difficulty);

  const q = search.trim().toLowerCase();
  const filterNodes = <T extends { nameEn: string; nameHi: string | null }>(list: T[] | undefined) => {
    if (!list) return [];
    if (!q) return list;
    return list.filter((x) => x.nameEn.toLowerCase().includes(q) || (x.nameHi && x.nameHi.toLowerCase().includes(q)));
  };

  const examList = useMemo(() => filterNodes(availability?.exams), [availability?.exams, q]);
  const subjectList = useMemo(() => filterNodes(availability?.subjects), [availability?.subjects, q]);
  const chapterList = useMemo(() => filterNodes(availability?.chapters), [availability?.chapters, q]);
  const topicList = useMemo(() => filterNodes(availability?.topics), [availability?.topics, q]);
  const subtopicList = useMemo(() => filterNodes(availability?.subtopics), [availability?.subtopics, q]);

  const applyExam = (examId: string | null) => {
    onUpdate({
      ...prefs,
      examId,
      subjectId: null,
      chapterId: null,
      topicId: null,
      subtopicId: null,
      format: examId ? 'EXAM_BATTLE' : 'QUICK_BATTLE',
    });
    setSearch('');
  };

  const applySubject = (subjectId: string | null) => {
    onUpdate({
      ...prefs,
      subjectId,
      chapterId: null,
      topicId: null,
      subtopicId: null,
      format: subjectId ? 'SUBJECT_BATTLE' : (prefs.examId ? 'EXAM_BATTLE' : 'QUICK_BATTLE'),
    });
    setSearch('');
  };

  const applyChapter = (chapterId: string | null) => {
    onUpdate({
      ...prefs,
      chapterId,
      topicId: null,
      subtopicId: null,
      format: chapterId ? 'CHAPTER_BATTLE' : (prefs.subjectId ? 'SUBJECT_BATTLE' : 'QUICK_BATTLE'),
    });
    setSearch('');
  };

  const applyTopic = (topicId: string | null) => {
    onUpdate({
      ...prefs,
      topicId,
      subtopicId: null,
      format: topicId ? 'TOPIC_BATTLE' : (prefs.chapterId ? 'CHAPTER_BATTLE' : 'SUBJECT_BATTLE'),
    });
    setSearch('');
  };

  const openAt = (sec: typeof section) => {
    setSection(sec);
    setSearch('');
    setOpen(true);
  };

  const examValue = selectedExam ? (L(selectedExam.nameEn, selectedExam.nameHi) ?? selectedExam.nameEn) : t('compete.taxonomy.allExams');
  const subjectValue = selectedSubject ? (L(selectedSubject.nameEn, selectedSubject.nameHi) ?? selectedSubject.nameEn) : t('compete.mixedSubjects');
  const chapterValue = selectedChapter ? (L(selectedChapter.nameEn, selectedChapter.nameHi) ?? selectedChapter.nameEn) : t('compete.taxonomy.allChapters');
  const topicValue = selectedTopic ? (L(selectedTopic.nameEn, selectedTopic.nameHi) ?? selectedTopic.nameEn) : t('compete.taxonomy.allTopics');
  const diffValue = prefs.difficulty ?? t('compete.taxonomy.anyLevelShort');
  const levelLangValue = `${diffValue} · ${prefs.language}`;

  return (
    <PetAnchor id="compete.taxonomy" route="/arena" label={t('compete.taxonomy.title')}>
      <PetAnchor id="duel.exams" route="/arena" label={t('compete.taxonomy.title')}>
      {compact ? (
        <FilterSlotButton
          testID="compete-taxonomy-trigger"
          label={t('coinDuels.topicFilters')}
          value={[examValue, prefs.topicId ? topicValue : prefs.subjectId ? subjectValue : null, prefs.difficulty].filter(Boolean).join(' · ')}
          customized={Boolean(prefs.examId || hasAnyScopeFilter)}
          onPress={() => openAt('exam')}
        />
      ) : <View style={styles.filterSection}>
        <View style={styles.filterHeader}>
          <View style={styles.filterTitleGroup}>
            <Ionicons name="options-outline" size={14} color={arenaLight.text} />
            <AppText size={13} weight="bold" color={arenaLight.text}>
              {t('compete.taxonomy.barTitle')}
            </AppText>
            {typeof availability?.eligibleCount === 'number' && (
              <AppText numeric size={12} weight="semibold" color={availability.ready ? '#047857' : '#B45309'}>
                · {availability.eligibleCount} Qs
              </AppText>
            )}
          </View>
          {hasAnyScopeFilter && (
            <Pressable
              onPress={onReset}
              style={({ pressed }) => [styles.resetLink, pressed && { opacity: 0.75 }]}
              accessibilityRole="button"
              accessibilityLabel={t('compete.taxonomy.reset')}
            >
              <Ionicons name="refresh" size={13} color={arenaLight.text} />
              <AppText size={12} weight="bold" color={arenaLight.text}>
                {t('compete.taxonomy.reset')}
              </AppText>
            </Pressable>
          )}
        </View>

        <View style={styles.filterGrid}>
          <FilterSlotButton
            testID="compete-taxonomy-trigger"
            label={t('compete.taxonomy.exam')}
            value={examValue}
            customized={Boolean(prefs.examId)}
            onPress={() => openAt('exam')}
          />
          <FilterSlotButton
            label={t('compete.taxonomy.subject')}
            value={subjectValue}
            customized={Boolean(prefs.subjectId)}
            onPress={() => openAt('subject')}
          />
          {prefs.subjectId && (
            <FilterSlotButton
              label={t('compete.taxonomy.chapter')}
              value={chapterValue}
              customized={Boolean(prefs.chapterId)}
              onPress={() => openAt('chapter')}
            />
          )}
          {(prefs.chapterId || (prefs.subjectId && (availability?.topics?.length ?? 0) > 0)) && (
            <FilterSlotButton
              label={t('compete.taxonomy.topic')}
              value={topicValue}
              customized={Boolean(prefs.topicId)}
              onPress={() => openAt('topic')}
            />
          )}
          <FilterSlotButton
            label={t('compete.taxonomy.levelLang')}
            value={levelLangValue}
            customized={Boolean(prefs.difficulty)}
            onPress={() => openAt('options')}
          />
        </View>
      </View>}

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        {open && (
        <View style={[styles.backdrop, isTabletOrDesktop && styles.backdropCenter]}>
          <View style={[styles.sheet, isTabletOrDesktop && styles.sheetDialog]}>
            <View style={styles.sheetHeader}>
              <AppText variant="section" color="#FFFFFF">{t('compete.taxonomy.title')}</AppText>
              <Pressable onPress={() => setOpen(false)} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel={t('common.close')}>
                <Ionicons name="close" size={20} color="#FFFFFF" />
              </Pressable>
            </View>

            {/* Step Tabs */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stepTabs}>
              {(
                [
                  { id: 'exam' as const, label: t('compete.taxonomy.exam') },
                  { id: 'subject' as const, label: t('compete.taxonomy.subject') },
                  ...(prefs.subjectId ? [{ id: 'chapter' as const, label: t('compete.taxonomy.chapter') }] : []),
                  ...(prefs.subjectId ? [{ id: 'topic' as const, label: t('compete.taxonomy.topic') }] : []),
                  { id: 'options' as const, label: `${t('compete.taxonomy.difficulty')} & ${t('compete.taxonomy.format')}` },
                ] as Array<{ id: 'exam' | 'subject' | 'chapter' | 'topic' | 'options'; label: string }>
              ).map((st) => (
                <Pressable
                  key={st.id}
                  onPress={() => { setSection(st.id); setSearch(''); }}
                  style={[styles.stepBtn, section === st.id && styles.stepBtnOn]}
                >
                  <AppText size={12} weight="bold" color={section === st.id ? palette.ink : '#CBD5E1'}>
                    {st.label}
                  </AppText>
                </Pressable>
              ))}
            </ScrollView>

            {section !== 'options' && (
              <View style={styles.searchWrap}>
                <Ionicons name="search" size={16} color="rgba(255,255,255,0.5)" />
                <TextInput
                  value={search}
                  onChangeText={setSearch}
                  placeholder={t('compete.taxonomy.searchPlaceholder')}
                  placeholderTextColor="#CBD5E1"
                  style={styles.searchInput}
                />
                {search.length > 0 && (
                  <Pressable onPress={() => setSearch('')} accessibilityRole="button">
                    <Ionicons name="close-circle" size={16} color="rgba(255,255,255,0.5)" />
                  </Pressable>
                )}
              </View>
            )}

            <ScrollView style={{ maxHeight: isTabletOrDesktop ? 420 : 360 }} contentContainerStyle={{ padding: 16, gap: 8 }}>
              {recentSelections.length > 0 && section === 'exam' && !q && (
                <View style={{ marginBottom: 8 }}>
                  <AppText size={11} weight="bold" color="rgba(255,255,255,0.55)" style={{ marginBottom: 6 }}>
                    {t('compete.taxonomy.recent')}
                  </AppText>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {recentSelections.map((r, i) => (
                      <Pressable
                        key={i}
                        onPress={() => onUpdate({ ...prefs, ...r.prefs })}
                        style={styles.recentPill}
                      >
                        <AppText size={11} weight="semibold" color="#E2E8F0">{r.label}</AppText>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}

              {section === 'exam' && (
                <>
                  <NodeRow
                    label={t('compete.taxonomy.allExams')}
                    selected={!prefs.examId}
                    onPress={() => applyExam(null)}
                  />
                  {examList.map((e) => (
                    <NodeRow
                      key={e.id}
                      label={L(e.nameEn, e.nameHi) ?? e.nameEn}
                      count={e.availableCount}
                      selected={prefs.examId === e.id}
                      onPress={() => { applyExam(e.id); setSection('subject'); }}
                    />
                  ))}
                  {examList.length === 0 && <AppText size={13} muted theme={arena}>{t('compete.taxonomy.noMatches')}</AppText>}
                </>
              )}

              {section === 'subject' && (
                <>
                  <NodeRow
                    label={t('compete.taxonomy.mixedSubjects')}
                    selected={!prefs.subjectId}
                    onPress={() => applySubject(null)}
                  />
                  {subjectList.map((s) => (
                    <NodeRow
                      key={s.id}
                      label={L(s.nameEn, s.nameHi) ?? s.nameEn}
                      count={s.availableCount}
                      selected={prefs.subjectId === s.id}
                      onPress={() => { applySubject(s.id); setSection('chapter'); }}
                    />
                  ))}
                  {subjectList.length === 0 && <AppText size={13} muted theme={arena}>{t('compete.taxonomy.noMatches')}</AppText>}
                </>
              )}

              {section === 'chapter' && (
                <>
                  <NodeRow
                    label={t('compete.taxonomy.allChapters')}
                    selected={!prefs.chapterId}
                    onPress={() => applyChapter(null)}
                  />
                  {chapterList.map((c) => (
                    <NodeRow
                      key={c.id}
                      label={L(c.nameEn, c.nameHi) ?? c.nameEn}
                      count={c.availableCount}
                      selected={prefs.chapterId === c.id}
                      onPress={() => { applyChapter(c.id); setSection('topic'); }}
                    />
                  ))}
                  {chapterList.length === 0 && <AppText size={13} muted theme={arena}>{t('compete.taxonomy.noMatches')}</AppText>}
                </>
              )}

              {section === 'topic' && (
                <>
                  <NodeRow
                    label={t('compete.taxonomy.allTopics')}
                    selected={!prefs.topicId}
                    onPress={() => applyTopic(null)}
                  />
                  {topicList.map((tp) => (
                    <NodeRow
                      key={tp.id}
                      label={L(tp.nameEn, tp.nameHi) ?? tp.nameEn}
                      count={tp.availableCount}
                      selected={prefs.topicId === tp.id}
                      onPress={() => applyTopic(tp.id)}
                    />
                  ))}
                  {prefs.topicId && subtopicList.length > 0 && (
                    <View style={{ marginTop: 10, gap: 6 }}>
                      <AppText size={12} weight="bold" color={palette.amber}>{t('compete.taxonomy.subtopic')}</AppText>
                      <NodeRow
                        label={t('compete.taxonomy.allSubtopics')}
                        selected={!prefs.subtopicId}
                        onPress={() => onUpdate({ ...prefs, subtopicId: null })}
                      />
                      {subtopicList.map((st) => (
                        <NodeRow
                          key={st.id}
                          label={L(st.nameEn, st.nameHi) ?? st.nameEn}
                          count={st.availableCount}
                          selected={prefs.subtopicId === st.id}
                          onPress={() => onUpdate({ ...prefs, subtopicId: st.id })}
                        />
                      ))}
                    </View>
                  )}
                </>
              )}

              {section === 'options' && (
                <View style={{ gap: 16 }}>
                  <View style={{ gap: 8 }}>
                    <AppText size={12} weight="bold" color="#CBD5E1">{t('compete.taxonomy.difficulty')}</AppText>
                    <View style={styles.optionWrap}>
                      {([null, 'EASY', 'MEDIUM', 'HARD'] as Array<Difficulty | null>).map((d) => {
                        const cnt =
                          d === 'EASY'
                            ? availability?.byDifficulty.EASY
                            : d === 'MEDIUM'
                              ? availability?.byDifficulty.MEDIUM
                              : d === 'HARD'
                                ? availability?.byDifficulty.HARD
                                : availability?.eligibleCount;
                        const active = prefs.difficulty === d;
                        return (
                          <Pressable
                            key={d ?? 'MIXED'}
                            onPress={() => onUpdate({ ...prefs, difficulty: d })}
                            style={[styles.optPill, active && styles.optPillOn]}
                          >
                            <AppText size={12} weight="bold" color={active ? palette.ink : '#E2E8F0'}>
                              {d ?? t('compete.taxonomy.anyDifficulty')}
                              {typeof cnt === 'number' ? ` (${cnt})` : ''}
                            </AppText>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <View style={{ gap: 8 }}>
                    <AppText size={12} weight="bold" color="#CBD5E1">{t('compete.taxonomy.language')}</AppText>
                    <View style={styles.optionWrap}>
                      {(['EN', ...(hindiAllowed ? ['HI', 'BILINGUAL'] : [])] as Array<'EN' | 'HI' | 'BILINGUAL'>).map((lang) => {
                        const active = prefs.language === lang;
                        return (
                          <Pressable
                            key={lang}
                            onPress={() => onUpdate({ ...prefs, language: lang })}
                            style={[styles.optPill, active && styles.optPillOn]}
                          >
                            <AppText size={12} weight="bold" color={active ? palette.ink : '#E2E8F0'}>
                              {lang}
                            </AppText>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <View style={{ gap: 8 }}>
                    <AppText size={12} weight="bold" color="#CBD5E1">{t('compete.taxonomy.questions')}</AppText>
                    <View style={styles.optionWrap}>
                      {supportedCounts.map((cnt) => {
                        const active = prefs.questionCount === cnt;
                        return (
                          <Pressable
                            key={cnt}
                            onPress={() => onUpdate({ ...prefs, questionCount: cnt })}
                            style={[styles.optPill, active && styles.optPillOn]}
                          >
                            <AppText size={12} weight="bold" color={active ? palette.ink : '#E2E8F0'}>
                              {cnt} Qs
                            </AppText>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  {enabledFormats.length > 0 && (
                    <View style={{ gap: 8 }}>
                      <AppText size={12} weight="bold" color="#CBD5E1">{t('compete.taxonomy.format')}</AppText>
                      <View style={styles.optionWrap}>
                        {enabledFormats
                          .filter((f) => !['FRIEND_CHALLENGE', 'DAILY_BATTLE', 'GHOST_BATTLE'].includes(f.key))
                          .map((f) => {
                            const active = prefs.format === f.key;
                            return (
                              <Pressable
                                key={f.key}
                                onPress={() => onUpdate({ ...prefs, format: f.key as DuelFormat, questionCount: f.questionCount })}
                                style={[styles.optPill, active && styles.optPillOn]}
                              >
                                <AppText size={12} weight="bold" color={active ? palette.ink : '#E2E8F0'}>
                                  {L(f.badgeEn, f.badgeHi)} · {f.secondsPerQuestion}s
                                </AppText>
                              </Pressable>
                            );
                          })}
                      </View>
                    </View>
                  )}
                </View>
              )}
            </ScrollView>

            <View style={styles.sheetFooter}>
              <Button title={t('compete.taxonomy.reset')} variant="light" onPress={onReset} style={{ flex: 1 }} />
              <Button title={t('compete.taxonomy.apply')} onPress={() => setOpen(false)} style={{ flex: 1.4 }} />
            </View>
          </View>
        </View>
        )}
      </Modal>
      </PetAnchor>
    </PetAnchor>
  );
}

function FilterSlotButton({
  testID,
  label,
  value,
  customized,
  onPress,
}: {
  testID?: string;
  label: string;
  value: string;
  customized: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.filterCell,
        customized && styles.filterCellSet,
        pressed && { opacity: 0.85 },
      ]}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <AppText size={12} weight="semibold" color={arenaLight.textFaint} numberOfLines={1}>
          {label}
        </AppText>
        <AppText size={13} weight="extrabold" color={arenaLight.text} numberOfLines={1}>
          {value}
        </AppText>
      </View>
      <Ionicons name="chevron-down" size={14} color={customized ? obsidian.bg : arenaLight.textFaint} />
    </Pressable>
  );
}

function NodeRow({ label, count, selected, onPress }: { label: string; count?: number; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={[styles.nodeRow, selected && styles.nodeRowSelected]}
    >
      <AppText size={14} weight={selected ? 'extrabold' : 'semibold'} color="#FFFFFF" style={{ flex: 1 }}>
        {label}
      </AppText>
      {typeof count === 'number' && (
        <View style={styles.countBadge}>
          <AppText numeric size={11} weight="bold" color="#CBD5E1">
            {count} Qs
          </AppText>
        </View>
      )}
      {selected && <Ionicons name="checkmark-circle" size={18} color={palette.amber} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  filterSection: {
    gap: 8,
    paddingTop: 2,
  },
  filterHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 2,
  },
  filterTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  resetLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    minHeight: 40,
    borderRadius: radius.sm,
    backgroundColor: arenaLight.surfaceAlt,
  },
  filterGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  filterCell: {
    flex: 1,
    minWidth: 120,
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.sm,
    backgroundColor: arenaLight.surface,
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  filterCellSet: {
    borderColor: obsidian.bg,
  },
  backdrop: { flex: 1, backgroundColor: 'rgba(2,6,23,0.78)', justifyContent: 'flex-end' },
  backdropCenter: { justifyContent: 'center', alignItems: 'center', padding: 24 },
  sheet: {
    backgroundColor: '#0A132C',
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    overflow: 'hidden',
  },
  sheetDialog: { width: '100%', maxWidth: 620, borderRadius: radius.lg },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: arena.border },
  closeBtn: { width: MIN_TOUCH_TARGET, height: MIN_TOUCH_TARGET, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.08)' },
  stepTabs: { paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  stepBtn: { minHeight: 40, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: arena.surface, justifyContent: 'center' },
  stepBtnOn: { backgroundColor: palette.amber },
  searchWrap: {
    marginHorizontal: 16,
    marginBottom: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: arena.surface,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: arena.border,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  searchInput: { flex: 1, color: '#FFFFFF', fontSize: 14 },
  recentPill: { backgroundColor: arena.surfaceAlt, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  nodeRow: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: radius.sm,
    backgroundColor: arena.surface,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  nodeRowSelected: { borderColor: palette.amber, backgroundColor: 'rgba(245,158,11,0.12)' },
  countBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.07)' },
  optionWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  optPill: { minHeight: 44, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: arena.surface, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', justifyContent: 'center' },
  optPillOn: { backgroundColor: palette.amber, borderColor: palette.amber },
  sheetFooter: { flexDirection: 'row', gap: 10, padding: 16, borderTopWidth: 1, borderTopColor: arena.border },
});
