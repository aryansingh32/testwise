import { Ionicons } from '@expo/vector-icons';
import {
  MISTAKE_SOURCE_MODES,
  NOTEBOOK_ENTRY_STATUSES,
  type MistakeSourceMode,
  type NotebookEntryDto,
  type NotebookEntryStatus,
  type NotebookListResponseDto,
  type PracticeSessionDto,
} from '@testwise/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { Header } from '../components/Header';
import { NotebookBinder } from '../components/notebook/NotebookBinder';
import { NotebookEntryCard } from '../components/notebook/NotebookEntryCard';
import { PdfExportModal } from '../components/notebook/PdfExportModal';
import { AppText, Button, Chip, ErrorState, Loading, MIN_TOUCH_TARGET, Screen, StateView } from '../components/ui';
import { Alert } from '../lib/alert';
import { ApiError, api, fetchNotebook } from '../lib/api';
import { useLocalized } from '../lib/format';
import { useSession } from '../lib/session';
import { PetAnchor } from '../pet/anchors';
import { PetHelpButton, usePetPage } from '../pet/PetProvider';
import { usePetScrollContainer } from '../pet/scroll';
import { arenaLight, obsidian, radius } from '../theme/tokens';

type SortKey = 'recent' | 'wrong_count' | 'oldest' | 'difficulty';

export default function MistakesNotebookScreen() {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config, language } = useSession();
  const { examId: initialExamId } = useLocalSearchParams<{ examId?: string }>();
  const qc = useQueryClient();
  const { width } = useWindowDimensions();
  const isDesktop = width >= 960;

  const { bindScrollRef, onPetScroll } = usePetScrollContainer('mistakes', 0);
  usePetPage({ route: '/mistakes', pageKey: 'mistakes', scrollKey: 'mistakes', mode: 'contextual_full' });

  const notebookCfg = config?.['notebook.config'];
  const crmNotebook = config?.['crm.copy']?.notebook;
  const enabled = notebookCfg?.enabled !== false;
  const pdfEnabled = notebookCfg?.pdfExportEnabled !== false;

  const [chapterKey, setChapterKey] = useState<string>('all');
  const [sourceMode, setSourceMode] = useState<MistakeSourceMode | null>(null);
  const [examId, setExamId] = useState<string | null>(initialExamId ?? null);
  const [subjectId, setSubjectId] = useState<string | null>(null);
  const [status, setStatus] = useState<NotebookEntryStatus | null>(null);
  const [needsRevision, setNeedsRevision] = useState(false);
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false);
  const [sort, setSort] = useState<SortKey>('recent');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [tocModalOpen, setTocModalOpen] = useState(false);
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [practiceBusy, setPracticeBusy] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setSearchQuery(searchInput.trim());
      setPage(1);
    }, 260);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [searchInput]);

  const queryString = useMemo(() => {
    const p = new URLSearchParams();
    p.set('page', String(page));
    p.set('pageSize', '20');
    p.set('sort', sort);
    p.set('sync', 'false');
    if (chapterKey && chapterKey !== 'all') p.set('chapterKey', chapterKey);
    if (sourceMode) p.set('sourceMode', sourceMode);
    if (examId) p.set('examId', examId);
    if (subjectId) p.set('subjectId', subjectId);
    if (status) p.set('status', status);
    if (needsRevision) p.set('needsRevision', 'true');
    if (bookmarkedOnly) p.set('bookmarked', 'true');
    if (searchQuery) p.set('search', searchQuery);
    return p.toString();
  }, [bookmarkedOnly, chapterKey, examId, needsRevision, page, searchQuery, sort, sourceMode, status, subjectId]);

  const syncQ = useQuery({
    queryKey: ['notebook-sync'],
    queryFn: () => api<{ synced: boolean; entriesCreated: number; occurrencesAdded: number }>('/v1/notebook/sync', { method: 'POST' }),
    enabled,
    staleTime: 30_000,
    retry: false,
  });
  // Fetch existing notebook immediately in parallel with background sync so cached/saved notes render without waiting.
  const notebookQ = useQuery({
    queryKey: ['notebook', queryString],
    queryFn: () => fetchNotebook(queryString),
    enabled,
  });

  useEffect(() => {
    const res = syncQ.data;
    if (res && (res.entriesCreated > 0 || res.occurrencesAdded > 0)) {
      void qc.invalidateQueries({ queryKey: ['notebook'] });
    }
  }, [syncQ.data, syncQ.dataUpdatedAt, qc]);

  const refresh = async () => {
    await syncQ.refetch();
    await notebookQ.refetch();
  };

  const persistState = (nextChapterKey: string) => {
    void api('/v1/notebook/state', {
      method: 'PUT',
      body: {
        lastChapterKey: nextChapterKey,
        lastFilters: {
          sourceMode,
          examId,
          subjectId,
          status,
          needsRevision,
          bookmarkedOnly,
        },
      },
    }).catch(() => undefined);
  };

  const handleSelectChapter = (nextKey: string) => {
    setChapterKey(nextKey);
    setPage(1);
    setTocModalOpen(false);
    persistState(nextKey);
  };

  const handleUpdatedEntry = (updated: NotebookEntryDto) => {
    qc.setQueryData<NotebookListResponseDto>(['notebook', queryString], (cur) => {
      if (!cur) return cur;
      return {
        ...cur,
        entries: cur.entries.map((e) => (e.id === updated.id ? updated : e)),
      };
    });
    void qc.invalidateQueries({ queryKey: ['notebook'] });
    void qc.invalidateQueries({ queryKey: ['home'] });
    void qc.invalidateQueries({ queryKey: ['exam-hub'] });
    void qc.invalidateQueries({ queryKey: ['exam-pyqs'] });
  };

  const handleDeletedEntry = (entryId: string) => {
    qc.setQueryData<NotebookListResponseDto>(['notebook', queryString], (cur) => {
      if (!cur) return cur;
      return {
        ...cur,
        entries: cur.entries.filter((e) => e.id !== entryId),
        total: Math.max(0, cur.total - 1),
      };
    });
    void qc.invalidateQueries({ queryKey: ['notebook'] });
    void qc.invalidateQueries({ queryKey: ['home'] });
  };

  const handlePracticeChapter = async () => {
    if (practiceBusy) return;
    setPracticeBusy(true);
    try {
      const session = await api<PracticeSessionDto>('/v1/notebook/practice', {
        method: 'POST',
        body: {
          chapterKey: chapterKey !== 'all' ? chapterKey : undefined,
          examId: examId ?? undefined,
          subjectId: subjectId ?? undefined,
          sourceMode: sourceMode ?? undefined,
          status: status ?? undefined,
          bookmarked: bookmarkedOnly || undefined,
          needsRevision: needsRevision || (!activeFilterCount && chapterKey === 'all' && !searchQuery) || undefined,
          q: searchQuery || undefined,
          language,
          count: 15,
        },
      });
      router.push(`/practice/session?sessionId=${encodeURIComponent(session.id)}` as never);
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof ApiError ? e.message : t('errors.unknown'));
    } finally {
      setPracticeBusy(false);
    }
  };

  const resetFilters = () => {
    setChapterKey('all');
    setSourceMode(null);
    setExamId(null);
    setSubjectId(null);
    setStatus(null);
    setNeedsRevision(false);
    setBookmarkedOnly(false);
    setSort('recent');
    setSearchInput('');
    setSearchQuery('');
    setPage(1);
  };

  const activeFilterCount =
    (sourceMode ? 1 : 0) +
    (examId ? 1 : 0) +
    (subjectId ? 1 : 0) +
    (status ? 1 : 0) +
    (needsRevision ? 1 : 0) +
    (bookmarkedOnly ? 1 : 0) +
    (sort !== 'recent' ? 1 : 0);

  const data = notebookQ.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  if (!enabled) {
    return (
      <Screen theme={arenaLight}>
        <Header title={t('notebook.title')} fallback="/home" theme={arenaLight} petAnchorId="mistakes.overview" right={<PetHelpButton />} />
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <StateView
            theme={arenaLight}
            icon="book-outline"
            title={t('notebook.disabledTitle')}
            body={t('notebook.disabledBody')}
            action={t('common.returnHome')}
            onAction={() => router.replace('/home')}
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen theme={arenaLight} style={{ backgroundColor: '#F4EDE1' }}>
      <Header
        title={crmNotebook?.title || t('notebook.title')}
        fallback="/home"
        theme={arenaLight}
        petAnchorId="mistakes.overview"
        right={
          <View style={styles.headerRight}>
            {pdfEnabled && (
              <Pressable
                onPress={() => setPdfModalOpen(true)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.exportPill, pressed && { opacity: 0.85 }]}
              >
                <Ionicons name="document-text-outline" size={16} color={obsidian.text} />
                <AppText weight="bold" size={12.5} color={obsidian.text}>
                  {t('notebook.pdf.shortBtn')}
                </AppText>
              </Pressable>
            )}
            <PetHelpButton />
          </View>
        }
      />

      {enabled && notebookQ.isLoading && !data ? (
        <Loading theme={arenaLight} />
      ) : enabled && notebookQ.error && !data ? (
        <ErrorState theme={arenaLight} error={notebookQ.error} onRetry={() => void notebookQ.refetch()} />
      ) : data ? (
        <ScrollView
          ref={bindScrollRef}
          onScroll={onPetScroll}
          scrollEventThrottle={32}
          refreshControl={
            <RefreshControl
              refreshing={syncQ.isRefetching || notebookQ.isRefetching}
              onRefresh={() => void refresh()}
              tintColor={obsidian.bg}
            />
          }
          contentContainerStyle={styles.scrollBody}
        >
          <View style={styles.container}>
            <View style={styles.notebookCover}>
              <View style={styles.coverIcon}><Ionicons name="book-outline" size={25} color="#813D15" /></View>
              <View style={styles.coverWords}>
                <AppText size={19} weight="extrabold" color="#3B2B1C">
                  {t('notebook.reviewCount', { count: data.stats.unresolvedCount + data.stats.needsReviewCount })}
                </AppText>
                <AppText size={13} color="#694E37">
                  {data.stats.totalEntries > 0
                    ? t('notebook.savedAndReviewed', { saved: data.stats.totalEntries, reviewed: data.stats.masteredCount })
                    : crmNotebook?.subtitle || t('notebook.subtitle')}
                </AppText>
              </View>
              {data.total > 0 && (activeFilterCount > 0 || chapterKey !== 'all' || searchQuery || data.stats.unresolvedCount + data.stats.needsReviewCount > 0) && (
                <Button title={activeFilterCount > 0 || chapterKey !== 'all' || searchQuery ? t('notebook.practiceChapter') : t('notebook.reviewMistakes')}
                  size="md" loading={practiceBusy} onPress={() => void handlePracticeChapter()} />
              )}
            </View>

            <View style={isDesktop ? styles.desktopGrid : styles.mobileStack}>
              {/* Left Binder on Desktop, Compact Strip + TOC button on Mobile */}
              {isDesktop ? (
                <View style={styles.binderCol}>
                  <NotebookBinder
                    stats={data.stats}
                    chapters={data.chapters}
                    activeChapterKey={chapterKey}
                    resumeChapterKey={data.resumeState.lastChapterKey}
                    onSelectChapter={handleSelectChapter}
                  />
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  <NotebookBinder
                    stats={data.stats}
                    chapters={data.chapters}
                    activeChapterKey={chapterKey}
                    resumeChapterKey={data.resumeState.lastChapterKey}
                    onSelectChapter={handleSelectChapter}
                    compact
                  />
                  <Pressable
                    onPress={() => setTocModalOpen(true)}
                    accessibilityRole="button"
                    style={styles.tocTrigger}
                  >
                    <Ionicons name="list-outline" size={16} color={obsidian.bg} />
                    <AppText weight="bold" size={13} color={obsidian.bg}>
                      {t('notebook.browseChapters')} ({data.chapters.length})
                    </AppText>
                  </Pressable>
                </View>
              )}

              {/* Right Desk: Search, Filters & Canonical Mistake Cards */}
              <View style={styles.deskCol}>
                {/* Search & Filter Row */}
                <View style={styles.searchBarRow}>
                  <View style={styles.searchWrap}>
                    <Ionicons name="search-outline" size={17} color={arenaLight.textFaint} />
                    <TextInput
                      value={searchInput}
                      onChangeText={setSearchInput}
                      placeholder={t('notebook.searchPlaceholder')}
                      placeholderTextColor={arenaLight.textFaint}
                      accessibilityLabel={t('notebook.searchPlaceholder')}
                      style={styles.searchInput}
                      returnKeyType="search"
                    />
                    {searchInput.length > 0 && (
                      <Pressable
                        onPress={() => setSearchInput('')}
                        accessibilityRole="button"
                        accessibilityLabel={t('store.clearSearch')}
                        style={styles.clearBtn}
                      >
                        <Ionicons name="close-circle-outline" size={18} color={arenaLight.textFaint} />
                      </Pressable>
                    )}
                  </View>

                  <Pressable
                    onPress={() => setFiltersOpen((v) => !v)}
                    accessibilityRole="button"
                    style={[styles.filterBtn, activeFilterCount > 0 && styles.filterBtnActive]}
                  >
                    <Ionicons
                      name="options-outline"
                      size={17}
                      color={activeFilterCount > 0 ? obsidian.text : arenaLight.text}
                    />
                    <AppText
                      weight="bold"
                      size={13}
                      color={activeFilterCount > 0 ? obsidian.text : arenaLight.text}
                    >
                      {t('store.filters')}
                      {activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
                    </AppText>
                  </Pressable>
                </View>

                {/* Quick Status & Needs Revision Chips */}
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickChips}>
                  <Chip
                    theme={arenaLight}
                    compact
                    label={t('notebook.needsRevisionChip')}
                    active={needsRevision}
                    onPress={() => {
                      setNeedsRevision((v) => !v);
                      setStatus(null);
                      setPage(1);
                    }}
                  />
                  {NOTEBOOK_ENTRY_STATUSES.map((st) => (
                    <Chip
                      key={st}
                      theme={arenaLight}
                      compact
                      label={t(`notebook.status.${st}`)}
                      active={status === st}
                      onPress={() => {
                        setStatus((cur) => (cur === st ? null : st));
                        setNeedsRevision(false);
                        setPage(1);
                      }}
                    />
                  ))}
                  <Chip
                    theme={arenaLight}
                    compact
                    label={t('notebook.bookmarkedChip')}
                    active={bookmarkedOnly}
                    onPress={() => {
                      setBookmarkedOnly((v) => !v);
                      setPage(1);
                    }}
                  />
                </ScrollView>

                {/* Expanded Filters Panel */}
                {filtersOpen && (
                  <View style={styles.filtersDrawer}>
                    {data.facets.exams.length > 0 && (
                      <View style={styles.filterGroup}>
                        <AppText weight="bold" size={12} color={arenaLight.textMuted}>
                          {t('compete.taxonomy.exam')}
                        </AppText>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickChips}>
                          <Chip
                            theme={arenaLight}
                            compact
                            label={t('compete.taxonomy.allExams')}
                            active={examId === null}
                            onPress={() => {
                              setExamId(null);
                              setPage(1);
                            }}
                          />
                          {data.facets.exams.map((ex) => (
                            <Chip
                              key={ex.id}
                              theme={arenaLight}
                              compact
                              label={`${L(ex.nameEn, ex.nameHi)} (${ex.count})`}
                              active={examId === ex.id}
                              onPress={() => {
                                setExamId((cur) => (cur === ex.id ? null : ex.id));
                                setPage(1);
                              }}
                            />
                          ))}
                        </ScrollView>
                      </View>
                    )}

                    {data.facets.subjects.length > 0 && (
                      <View style={styles.filterGroup}>
                        <AppText weight="bold" size={12} color={arenaLight.textMuted}>
                          {t('compete.taxonomy.subject')}
                        </AppText>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickChips}>
                          <Chip
                            theme={arenaLight}
                            compact
                            label={t('store.allSubjects')}
                            active={subjectId === null}
                            onPress={() => {
                              setSubjectId(null);
                              setPage(1);
                            }}
                          />
                          {data.facets.subjects.map((sub) => (
                            <Chip
                              key={sub.id}
                              theme={arenaLight}
                              compact
                              label={`${L(sub.nameEn, sub.nameHi)} (${sub.count})`}
                              active={subjectId === sub.id}
                              onPress={() => {
                                setSubjectId((cur) => (cur === sub.id ? null : sub.id));
                                setPage(1);
                              }}
                            />
                          ))}
                        </ScrollView>
                      </View>
                    )}

                    <View style={styles.filterGroup}>
                      <AppText weight="bold" size={12} color={arenaLight.textMuted}>
                        {t('notebook.sourceFilterLabel')}
                      </AppText>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickChips}>
                        <Chip
                          theme={arenaLight}
                          compact
                          label={t('store.all')}
                          active={sourceMode === null}
                          onPress={() => {
                            setSourceMode(null);
                            setPage(1);
                          }}
                        />
                        {MISTAKE_SOURCE_MODES.map((m) => (
                          <Chip
                            key={m}
                            theme={arenaLight}
                            compact
                            label={t(`notebook.sources.${m}`)}
                            active={sourceMode === m}
                            onPress={() => {
                              setSourceMode((cur) => (cur === m ? null : m));
                              setPage(1);
                            }}
                          />
                        ))}
                      </ScrollView>
                    </View>

                    <View style={styles.filterGroup}>
                      <AppText weight="bold" size={12} color={arenaLight.textMuted}>
                        {t('store.sortBy')}
                      </AppText>
                      <View style={styles.quickChipsWrap}>
                        {(['recent', 'wrong_count', 'oldest', 'difficulty'] as SortKey[]).map((s) => (
                          <Chip
                            key={s}
                            theme={arenaLight}
                            compact
                            label={t(`notebook.sortOptions.${s}`)}
                            active={sort === s}
                            onPress={() => {
                              setSort(s);
                              setPage(1);
                            }}
                          />
                        ))}
                      </View>
                    </View>

                    {activeFilterCount > 0 && (
                      <Button
                        title={t('store.clearFilters')}
                        variant="secondary"
                        size="md"
                        onPress={resetFilters}
                      />
                    )}
                  </View>
                )}

                {/* Entries List */}
                <PetAnchor id="mistakes.list" style={{ gap: 12 }}>
                  {data.entries.length === 0 ? (
                    <StateView
                      theme={arenaLight}
                      icon="happy-outline"
                      title={
                        data.stats.totalEntries === 0
                          ? t('analysis.mistakesEmpty')
                          : t('notebook.noMatchesTitle')
                      }
                      body={
                        data.stats.totalEntries === 0
                          ? t('notebook.emptyGuideBody')
                          : t('notebook.noMatchesBody')
                      }
                      action={
                        activeFilterCount > 0 || chapterKey !== 'all' || searchQuery
                          ? t('store.clearFilters')
                          : t('examHub.startPracticeCta')
                      }
                      onAction={() => {
                        if (activeFilterCount > 0 || chapterKey !== 'all' || searchQuery) {
                          resetFilters();
                        } else {
                          router.push('/practice' as never);
                        }
                      }}
                    />
                  ) : (
                    <>
                      <AppText numeric size={12} color={arenaLight.textMuted}>
                        {t('notebook.showingCount', { shown: data.entries.length, total: data.total })}
                      </AppText>
                      {data.entries.map((entry) => (
                        <NotebookEntryCard
                          key={entry.id}
                          entry={entry}
                          onUpdated={handleUpdatedEntry}
                          onDeleted={handleDeletedEntry}
                        />
                      ))}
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
              </View>
            </View>
          </View>
        </ScrollView>
      ) : null}

      {/* Mobile Full TOC Modal */}
      <Modal
        visible={tocModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setTocModalOpen(false)}
      >
        <View style={styles.tocBackdrop}>
          <Pressable style={{ flex: 1 }} onPress={() => setTocModalOpen(false)} />
          <View style={styles.tocSheet}>
            <View style={styles.tocHead}>
              <AppText weight="extrabold" size={17} color={arenaLight.text}>
                {t('notebook.browseChapters')}
              </AppText>
              <Pressable onPress={() => setTocModalOpen(false)} accessibilityRole="button" style={styles.closeBtn}>
                <Ionicons name="close" size={22} color={arenaLight.textMuted} />
              </Pressable>
            </View>
            {data && (
              <ScrollView contentContainerStyle={{ padding: 16 }}>
                <NotebookBinder
                  stats={data.stats}
                  chapters={data.chapters}
                  activeChapterKey={chapterKey}
                  resumeChapterKey={data.resumeState.lastChapterKey}
                  onSelectChapter={handleSelectChapter}
                />
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Branded PDF Export Studio */}
      {data && pdfModalOpen && (
        <PdfExportModal
          visible={pdfModalOpen}
          onClose={() => setPdfModalOpen(false)}
          activeChapterKey={chapterKey}
          facets={data.facets}
          filters={{ examId, subjectId, sourceMode, status, q: searchQuery, needsRevision, bookmarked: bookmarkedOnly }}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  exportPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: obsidian.bg,
  },
  scrollBody: {
    paddingHorizontal: 16,
    paddingBottom: 60,
    flexGrow: 1,
  },
  container: {
    width: '100%',
    maxWidth: 1120,
    alignSelf: 'center',
    gap: 14,
  },
  notebookCover: { padding: 16, borderRadius: 16, borderWidth: 1, borderColor: '#D6B387', backgroundColor: '#FFF6E5', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  coverIcon: { width: 46, height: 46, borderRadius: 12, backgroundColor: '#F3DFC1', alignItems: 'center', justifyContent: 'center' },
  coverWords: { flex: 1, minWidth: 140, gap: 4 },

  desktopGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 20,
  },
  mobileStack: {
    gap: 14,
  },
  binderCol: {
    width: 300,
    flexShrink: 0,
  },
  deskCol: {
    flex: 1,
    minWidth: 0,
    gap: 12,
  },
  tocTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  searchBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchWrap: {
    flex: 1,
    minWidth: 0,
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    color: obsidian.bg,
    paddingVertical: 10,
  },
  clearBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 13,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  filterBtnActive: {
    backgroundColor: obsidian.bg,
    borderColor: obsidian.bg,
  },
  quickChips: { gap: 8, paddingVertical: 2 },
  quickChipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filtersDrawer: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 14,
    gap: 12,
  },
  filterGroup: { gap: 6 },
  paginationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  tocBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.45)',
    justifyContent: 'flex-end',
  },
  tocSheet: {
    maxHeight: '82%',
    backgroundColor: arenaLight.bg,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
  },
  tocHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: arenaLight.border,
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
  },
  closeBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
