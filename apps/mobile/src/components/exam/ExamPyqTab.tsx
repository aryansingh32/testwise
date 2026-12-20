import { Ionicons } from '@expo/vector-icons';
import type { ExamHubDto, ExamHubPyqItemDto } from '@testwise/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Alert } from '../../lib/alert';
import { ApiError, api, fetchExamPyqs } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { PetAnchor } from '../../pet/anchors';
import { arenaLight, obsidian, radius } from '../../theme/tokens';
import { OptionContentRenderer, QuestionContentRenderer } from '../QuestionContentRenderer';
import { AppText, Button, Chip, ErrorState, Loading, MIN_TOUCH_TARGET, StateView } from '../ui';

type AttemptFilter = 'ALL' | 'UNATTEMPTED' | 'ATTEMPTED' | 'INCORRECT';

function PyqPreviewCard({
  item,
  index,
  examId,
}: {
  item: ExamHubPyqItemDto;
  index: number;
  examId: string;
}) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config } = useSession();
  const qc = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const [saved, setSaved] = useState(item.inNotebook);
  const [saving, setSaving] = useState(false);

  const notebookAllowed =
    config?.['notebook.config']?.enabled !== false && config?.['notebook.config']?.allowManualSave !== false;

  const statusTone =
    item.attemptStatus === 'CORRECT'
      ? { bg: '#ECFDF5', fg: '#047857', label: t('result.correct') }
      : item.attemptStatus === 'INCORRECT'
        ? { bg: '#FEE2E2', fg: '#B91C1C', label: t('result.wrong') }
        : { bg: '#F1F5F9', fg: '#475569', label: t('exam.notAnswered') };

  const saveToNotebook = async () => {
    if (saving || saved) return;
    setSaving(true);
    try {
      await api('/v1/notebook/entries', {
        method: 'POST',
        body: { questionId: item.id, sourceMode: 'PYQ', examId, bookmarked: true },
      });
      setSaved(true);
      void qc.invalidateQueries({ queryKey: ['notebook'] });
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof ApiError ? e.message : t('errors.unknown'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.pyqCard}>
      <View style={styles.pyqMetaRow}>
        <View style={styles.pyqTags}>
          {item.examYear ? (
            <View style={styles.yearBadge}>
              <AppText numeric weight="extrabold" size={11} color={obsidian.text}>
                {item.examYear}
              </AppText>
            </View>
          ) : null}
          <AppText size={11.5} weight="bold" color={arenaLight.textMuted} numberOfLines={1}>
            {[
              L(item.subjectNameEn, item.subjectNameHi),
              item.paperName,
              item.shiftLabel,
            ]
              .filter(Boolean)
              .join(' · ')}
          </AppText>
        </View>
        <View style={[styles.statusBadge, { backgroundColor: statusTone.bg }]}>
          <AppText weight="bold" size={10.5} color={statusTone.fg}>
            {statusTone.label}
          </AppText>
        </View>
      </View>

      <QuestionContentRenderer
        textEn={`Q${index + 1}. ${item.textEn}`}
        textHi={item.textHi ? `प्र${index + 1}. ${item.textHi}` : null}
        imageUrl={item.imageUrl}
        contentBlocks={item.contentBlocks}
        passage={item.passage}
        solutionEn={item.solutionEn}
        solutionHi={item.solutionHi}
        solutionImageUrl={item.solutionImageUrl}
        solutionBlocks={item.solutionBlocks}
        solutionDetails={item.solutionDetails}
        showSolution={expanded}
        compact
      />

      {expanded && item.options.length > 0 && (
        <View style={{ gap: 6 }}>
          {item.options.map((opt) => (
            <View key={opt.label} style={styles.optRow}>
              <AppText weight="extrabold" size={12} color={arenaLight.text}>
                {opt.label}.
              </AppText>
              <OptionContentRenderer option={opt} compact />
            </View>
          ))}
        </View>
      )}

      <View style={styles.pyqFooter}>
        <Pressable
          onPress={() => setExpanded((v) => !v)}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          style={styles.expandBtn}
        >
          <Ionicons name={expanded ? 'chevron-up' : 'eye-outline'} size={15} color={obsidian.bg} />
          <AppText weight="bold" size={12.5} color={obsidian.bg}>
            {expanded ? t('examHub.hideSolution') : t('examHub.viewOptionsAndSolution')}
          </AppText>
        </Pressable>

        {notebookAllowed && (
          <Pressable
            onPress={saveToNotebook}
            disabled={saving || saved}
            accessibilityRole="button"
            style={[styles.saveBtn, saved && styles.saveBtnActive]}
          >
            {saving ? (
              <ActivityIndicator size="small" color="#92400E" />
            ) : (
              <Ionicons
                name={saved ? 'bookmark' : 'bookmark-outline'}
                size={14}
                color={saved ? '#047857' : '#92400E'}
              />
            )}
            <AppText weight="bold" size={12} color={saved ? '#047857' : '#92400E'}>
              {saved ? t('notebook.savedBadge') : t('notebook.saveAction')}
            </AppText>
          </Pressable>
        )}
      </View>
    </View>
  );
}

export function ExamPyqTab({ hub, initialYear }: { hub: ExamHubDto; initialYear?: number | null }) {
  const { t } = useTranslation();
  const L = useLocalized();
  const [prevInitialYear, setPrevInitialYear] = useState(initialYear);
  const [year, setYear] = useState<number | null>(initialYear ?? null);
  const [subjectId, setSubjectId] = useState<string | null>(null);
  const [chapterId, setChapterId] = useState<string | null>(null);
  const [paperName, setPaperName] = useState<string | null>(null);
  const [shiftLabel, setShiftLabel] = useState<string | null>(null);
  const [attemptStatus, setAttemptStatus] = useState<AttemptFilter>('ALL');
  const [page, setPage] = useState(1);

  if (initialYear !== prevInitialYear) {
    setPrevInitialYear(initialYear);
    if (initialYear !== undefined) {
      setYear(initialYear);
      setPage(1);
    }
  }

  const queryString = useMemo(() => {
    const p = new URLSearchParams();
    p.set('page', String(page));
    p.set('pageSize', '15');
    if (year != null) p.set('year', String(year));
    if (subjectId) p.set('subjectId', subjectId);
    if (chapterId) p.set('chapterId', chapterId);
    if (paperName) p.set('paperName', paperName);
    if (shiftLabel) p.set('shiftLabel', shiftLabel);
    if (attemptStatus !== 'ALL') p.set('attemptStatus', attemptStatus);
    return p.toString();
  }, [attemptStatus, chapterId, page, paperName, shiftLabel, subjectId, year]);

  const pyqQ = useQuery({
    queryKey: ['exam-pyqs', hub.exam.slug, queryString],
    queryFn: () => fetchExamPyqs(hub.exam.slug, queryString),
  });

  const selectedSubject = hub.syllabus.find((s) => s.id === subjectId);
  const chaptersForSubject = selectedSubject?.chapters ?? [];
  const years = pyqQ.data?.facets?.years ?? hub.pyqFacets.years.map((y) => y.year);
  const papers = pyqQ.data?.facets?.papers ?? hub.pyqFacets.papers.map((p) => p.paperName);
  const shifts = pyqQ.data?.facets?.shifts ?? hub.pyqFacets.shifts;
  const subjects = pyqQ.data?.facets?.subjects ?? hub.syllabus.map((s) => ({ id: s.id, nameEn: s.nameEn, nameHi: s.nameHi }));

  const resetFilters = () => {
    setYear(null);
    setSubjectId(null);
    setChapterId(null);
    setPaperName(null);
    setShiftLabel(null);
    setAttemptStatus('ALL');
    setPage(1);
  };

  const practice = useMutation({
    mutationFn: () => api<{ id: string }>(`/v1/exams/${encodeURIComponent(hub.exam.slug)}/pyqs/practice`, {
      method: 'POST',
      body: { year: year ?? undefined, subjectId: subjectId ?? undefined, chapterId: chapterId ?? undefined,
        paperName: paperName ?? undefined, shiftLabel: shiftLabel ?? undefined, attemptStatus },
    }),
    onSuccess: (session) => router.push(`/practice/session?sessionId=${encodeURIComponent(session.id)}` as never),
    onError: (err) => Alert.alert(t('common.error'), err instanceof ApiError ? err.message : t('errors.unknown')),
  });

  const totalPages = pyqQ.data ? Math.max(1, Math.ceil(pyqQ.data.total / pyqQ.data.pageSize)) : 1;

  return (
    <PetAnchor id="examHub.pyq" funnel="learn" style={styles.root}>
      {/* Filters & Primary Action */}
      <View style={styles.filterCard}>
        <View style={styles.filterHeader}>
          <View style={{ flex: 1 }}>
            <AppText weight="extrabold" size={15} color={arenaLight.text}>
              {t('examHub.pyqArchiveTitle')}
            </AppText>
            <AppText numeric size={12} color={arenaLight.textMuted}>
              {pyqQ.data
                ? t('examHub.pyqMatchedCount', { count: pyqQ.data.total.toLocaleString('en-IN') as unknown as number })
                : `${hub.stats.pyqCount.toLocaleString('en-IN')} PYQs`}
            </AppText>
          </View>
          <Button
            title={t('examHub.practiceFilteredPyqs')}
            icon="play-outline"
            size="md"
            onPress={() => practice.mutate()}
            loading={practice.isPending}
            disabled={!pyqQ.data?.total}
          />
        </View>

        {years.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            <Chip
              theme={arenaLight}
              compact
              label={t('examHub.allYears')}
              active={year === null}
              onPress={() => {
                setYear(null);
                setPage(1);
              }}
            />
            {years.map((y) => (
              <Chip
                key={y}
                theme={arenaLight}
                compact
                label={String(y)}
                active={year === y}
                onPress={() => {
                  setYear((cur) => (cur === y ? null : y));
                  setPage(1);
                }}
              />
            ))}
          </ScrollView>
        )}

        {subjects.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            <Chip
              theme={arenaLight}
              compact
              label={t('store.allSubjects')}
              active={subjectId === null}
              onPress={() => {
                setSubjectId(null);
                setChapterId(null);
                setPage(1);
              }}
            />
            {subjects.map((sub) => (
              <Chip
                key={sub.id}
                theme={arenaLight}
                compact
                label={L(sub.nameEn, sub.nameHi) || sub.nameEn}
                active={subjectId === sub.id}
                onPress={() => {
                  setSubjectId((cur) => (cur === sub.id ? null : sub.id));
                  setChapterId(null);
                  setPage(1);
                }}
              />
            ))}
          </ScrollView>
        )}

        {chaptersForSubject.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            <Chip
              theme={arenaLight}
              compact
              label={t('compete.taxonomy.allChapters')}
              active={chapterId === null}
              onPress={() => {
                setChapterId(null);
                setPage(1);
              }}
            />
            {chaptersForSubject.map((ch) => (
              <Chip
                key={ch.id}
                theme={arenaLight}
                compact
                label={L(ch.nameEn, ch.nameHi) || ch.nameEn}
                active={chapterId === ch.id}
                onPress={() => {
                  setChapterId((cur) => (cur === ch.id ? null : ch.id));
                  setPage(1);
                }}
              />
            ))}
          </ScrollView>
        )}

        {(papers.length > 0 || shifts.length > 0) && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {papers.map((p) => (
              <Chip
                key={p}
                theme={arenaLight}
                compact
                label={p}
                active={paperName === p}
                onPress={() => {
                  setPaperName((cur) => (cur === p ? null : p));
                  setPage(1);
                }}
              />
            ))}
            {shifts.map((sh) => (
              <Chip
                key={sh}
                theme={arenaLight}
                compact
                label={sh}
                active={shiftLabel === sh}
                onPress={() => {
                  setShiftLabel((cur) => (cur === sh ? null : sh));
                  setPage(1);
                }}
              />
            ))}
          </ScrollView>
        )}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {(['ALL', 'UNATTEMPTED', 'ATTEMPTED', 'INCORRECT'] as AttemptFilter[]).map((st) => (
            <Chip
              key={st}
              theme={arenaLight}
              compact
              label={
                st === 'ALL'
                  ? t('store.all')
                  : st === 'UNATTEMPTED'
                    ? t('exam.notAnswered')
                    : st === 'ATTEMPTED'
                      ? t('examHub.attempted')
                      : t('result.wrong')
              }
              active={attemptStatus === st}
              onPress={() => {
                setAttemptStatus(st);
                setPage(1);
              }}
            />
          ))}
        </ScrollView>
      </View>

      {pyqQ.isLoading ? (
        <Loading theme={arenaLight} />
      ) : pyqQ.error ? (
        <ErrorState theme={arenaLight} error={pyqQ.error} onRetry={() => void pyqQ.refetch()} />
      ) : !pyqQ.data?.items.length ? (
        <StateView
          theme={arenaLight}
          icon="document-text-outline"
          title={t('examHub.pyqsEmpty')}
          body={t('examHub.pyqsEmptyBody')}
          action={
            year !== null || subjectId || chapterId || paperName || shiftLabel || attemptStatus !== 'ALL'
              ? t('store.clearFilters')
              : undefined
          }
          onAction={resetFilters}
        />
      ) : (
        <>
          <View style={{ gap: 12 }}>
            {pyqQ.data.items.map((item, idx) => (
              <PyqPreviewCard
                key={item.id}
                item={item}
                index={(pyqQ.data.page - 1) * pyqQ.data.pageSize + idx}
                examId={hub.exam.id}
              />
            ))}
          </View>

          {totalPages > 1 && (
            <View style={styles.paginationRow}>
              <Button
                title={t('exam.prev')}
                variant="secondary"
                size="md"
                disabled={page <= 1}
                onPress={() => setPage((p) => Math.max(1, p - 1))}
              />
              <AppText numeric weight="bold" size={13} color={arenaLight.textMuted}>
                {page} / {totalPages}
              </AppText>
              <Button
                title={t('common.continue')}
                variant="secondary"
                size="md"
                disabled={page >= totalPages}
                onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
              />
            </View>
          )}
        </>
      )}
    </PetAnchor>
  );
}

const styles = StyleSheet.create({
  root: { gap: 14 },
  filterCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 15,
    gap: 10,
  },
  filterHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
  },
  chipRow: { gap: 8, paddingVertical: 2 },
  pyqCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 15,
    gap: 12,
  },
  pyqMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pyqTags: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  yearBadge: {
    backgroundColor: obsidian.bg,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  optRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#FAF9F5',
    borderWidth: 1,
    borderColor: '#EFECE3',
  },
  pyqFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#F3F1EC',
  },
  expandBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 10,
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  saveBtnActive: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
  },
  paginationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
});
