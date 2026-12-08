import { Ionicons } from '@expo/vector-icons';
import type {
  Difficulty,
  StoreCatalogPageDto,
  StoreCategoryTileDto,
  StoreSubjectRefDto,
  TestKind,
} from '@testwise/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useLocalized } from '../../lib/format';
import { PetAnchor } from '../../pet/anchors';
import { radius } from '../../theme/tokens';
import { AppText, Button, Chip } from '../ui';

export type StorePricingFilter =
  | 'all'
  | 'free'
  | 'paid'
  | 'within_balance'
  | 'discounted'
  | 'sample_available'
  | 'enrolled';

export type StoreSortKey =
  | 'relevance'
  | 'featured'
  | 'newest'
  | 'popular'
  | 'price_asc'
  | 'price_desc'
  | 'tests_desc';

export interface StoreFilterState {
  examId?: string;
  subjectId?: string;
  pricing: StorePricingFilter;
  testKind?: TestKind;
  difficulty?: Difficulty;
  minTests?: number;
  bookmarkedOnly: boolean;
  sort: StoreSortKey;
}

export const DEFAULT_STORE_FILTERS: StoreFilterState = {
  examId: undefined,
  subjectId: undefined,
  pricing: 'all',
  testKind: undefined,
  difficulty: undefined,
  minTests: undefined,
  bookmarkedOnly: false,
  sort: 'relevance',
};

interface FilterBottomSheetProps {
  visible: boolean;
  onClose: () => void;
  filters: StoreFilterState;
  onApply: (next: StoreFilterState) => void;
  onReset: () => void;
  exams: StoreCategoryTileDto[];
  subjects: (StoreSubjectRefDto & { seriesCount: number })[];
  facets?: StoreCatalogPageDto['facets'];
  totalMatching?: number;
  wideLayout: boolean;
}

const TEST_KINDS: TestKind[] = ['MOCK', 'PREVIOUS_YEAR', 'SECTIONAL', 'PRACTICE'];
const DIFFICULTIES: Difficulty[] = ['EASY', 'MEDIUM', 'HARD'];

export function FilterBottomSheet({
  visible,
  onClose,
  filters,
  onApply,
  onReset,
  exams,
  subjects,
  facets,
  totalMatching,
  wideLayout,
}: FilterBottomSheetProps) {
  const L = useLocalized();
  const { t } = useTranslation();

  // Keep draft edits local until user taps "Show results" — closing via X or backdrop never mutates Store state.
  const [prevVisible, setPrevVisible] = useState(visible);
  const [draft, setDraft] = useState<StoreFilterState>(filters);
  if (visible && !prevVisible) {
    setPrevVisible(true);
    setDraft(filters);
  } else if (!visible && prevVisible) {
    setPrevVisible(false);
  }

  const effectiveExams = facets?.exams?.length ? facets.exams : exams;
  const effectiveSubjects = facets?.subjects?.length ? facets.subjects : subjects;

  const update = (patch: Partial<StoreFilterState>) => setDraft((prev) => ({ ...prev, ...patch }));

  const draftChangedFromDefault =
    !!draft.examId ||
    !!draft.subjectId ||
    draft.pricing !== 'all' ||
    !!draft.testKind ||
    !!draft.difficulty ||
    !!draft.minTests ||
    draft.bookmarkedOnly ||
    (draft.sort !== 'relevance' && draft.sort !== 'featured');

  const matchesCurrentApplied =
    draft.examId === filters.examId &&
    draft.subjectId === filters.subjectId &&
    draft.pricing === filters.pricing &&
    draft.testKind === filters.testKind &&
    draft.difficulty === filters.difficulty &&
    draft.minTests === filters.minTests &&
    draft.bookmarkedOnly === filters.bookmarkedOnly &&
    draft.sort === filters.sort;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.backdrop, wideLayout ? styles.backdropDesktop : styles.backdropMobile]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          testID="store-filter-backdrop"
        />
        <View style={[styles.sheet, wideLayout ? styles.sheetDesktop : styles.sheetMobile]} testID="store-filter-sheet">
          <PetAnchor id="store.filterSheet" route="/store" label={t('store.filters')} style={styles.sheetInner}>
            <View style={styles.sheetHeader}>
              <AppText variant="section" accessibilityRole="header">
                {t('store.filters')}
              </AppText>
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel={t('common.close')}
                testID="store-filter-close"
                style={styles.closeBtn}
              >
                <Ionicons name="close" size={22} color="#4B5563" />
              </Pressable>
            </View>

            <ScrollView style={styles.scrollBody} contentContainerStyle={styles.scrollContent}>
              <View style={styles.group}>
                <AppText weight="bold" size={14} color="#111827">
                  {t('store.sortBy')}
                </AppText>
                <View style={styles.chipsWrap}>
                  <Chip compact label={t('store.sortRelevance')} active={draft.sort === 'relevance'} onPress={() => update({ sort: 'relevance' })} />
                  <Chip compact label={t('store.sortFeatured')} active={draft.sort === 'featured'} onPress={() => update({ sort: 'featured' })} />
                  <Chip compact label={t('store.sortPopular')} active={draft.sort === 'popular'} onPress={() => update({ sort: 'popular' })} />
                  <Chip compact label={t('store.sortNewest')} active={draft.sort === 'newest'} onPress={() => update({ sort: 'newest' })} />
                  <Chip compact label={t('store.sortPriceLow')} active={draft.sort === 'price_asc'} onPress={() => update({ sort: 'price_asc' })} />
                  <Chip compact label={t('store.sortPriceHigh')} active={draft.sort === 'price_desc'} onPress={() => update({ sort: 'price_desc' })} />
                  <Chip compact label={t('store.sortTests')} active={draft.sort === 'tests_desc'} onPress={() => update({ sort: 'tests_desc' })} />
                </View>
              </View>

              <View style={styles.group}>
                <AppText weight="bold" size={14} color="#111827">
                  {t('store.pricingLabel')}
                </AppText>
                <View style={styles.chipsWrap}>
                  <Chip compact label={t('store.all')} active={draft.pricing === 'all'} onPress={() => update({ pricing: 'all' })} />
                  <Chip compact label={t('store.free')} active={draft.pricing === 'free'} onPress={() => update({ pricing: 'free' })} />
                  <Chip compact label={t('store.paid')} active={draft.pricing === 'paid'} onPress={() => update({ pricing: 'paid' })} />
                  <Chip compact label={t('store.withinBalance')} active={draft.pricing === 'within_balance'} onPress={() => update({ pricing: 'within_balance' })} />
                  <Chip compact label={t('store.discounted')} active={draft.pricing === 'discounted'} onPress={() => update({ pricing: 'discounted' })} />
                  <Chip compact label={t('store.sampleAvailable')} active={draft.pricing === 'sample_available'} onPress={() => update({ pricing: 'sample_available' })} />
                  <Chip compact label={t('store.enrolledOnly')} active={draft.pricing === 'enrolled'} onPress={() => update({ pricing: 'enrolled' })} />
                  <Chip compact label={t('store.savedOnly')} active={draft.bookmarkedOnly} onPress={() => update({ bookmarkedOnly: !draft.bookmarkedOnly })} />
                </View>
              </View>

              {effectiveExams.length > 0 && (
                <View style={styles.group}>
                  <AppText weight="bold" size={14} color="#111827">
                    {t('store.examLabel')}
                  </AppText>
                  <View style={styles.chipsWrap}>
                    <Chip compact label={t('store.allExams')} active={!draft.examId} onPress={() => update({ examId: undefined })} />
                    {effectiveExams.map((ex) => (
                      <Chip
                        key={ex.id}
                        compact
                        label={`${L(ex.nameEn, ex.nameHi) || ex.nameEn} (${ex.seriesCount})`}
                        active={draft.examId === ex.id}
                        onPress={() => update({ examId: draft.examId === ex.id ? undefined : ex.id })}
                      />
                    ))}
                  </View>
                </View>
              )}

              {effectiveSubjects.length > 0 && (
                <View style={styles.group}>
                  <AppText weight="bold" size={14} color="#111827">
                    {t('store.subjectLabel')}
                  </AppText>
                  <View style={styles.chipsWrap}>
                    <Chip compact label={t('store.allSubjects')} active={!draft.subjectId} onPress={() => update({ subjectId: undefined })} />
                    {effectiveSubjects.map((sub) => (
                      <Chip
                        key={sub.id}
                        compact
                        label={`${L(sub.nameEn, sub.nameHi) || sub.nameEn} (${sub.seriesCount})`}
                        active={draft.subjectId === sub.id}
                        onPress={() => update({ subjectId: draft.subjectId === sub.id ? undefined : sub.id })}
                      />
                    ))}
                  </View>
                </View>
              )}

              <View style={styles.group}>
                <AppText weight="bold" size={14} color="#111827">
                  {t('store.testTypeLabel')}
                </AppText>
                <View style={styles.chipsWrap}>
                  <Chip compact label={t('store.all')} active={!draft.testKind} onPress={() => update({ testKind: undefined })} />
                  {TEST_KINDS.map((kind) => (
                    <Chip
                      key={kind}
                      compact
                      label={t(`store.kind${kind}`)}
                      active={draft.testKind === kind}
                      onPress={() => update({ testKind: draft.testKind === kind ? undefined : kind })}
                    />
                  ))}
                </View>
              </View>

              <View style={styles.group}>
                <AppText weight="bold" size={14} color="#111827">
                  {t('store.difficultyLabel')}
                </AppText>
                <View style={styles.chipsWrap}>
                  <Chip compact label={t('store.all')} active={!draft.difficulty} onPress={() => update({ difficulty: undefined })} />
                  {DIFFICULTIES.map((d) => (
                    <Chip
                      key={d}
                      compact
                      label={t(`store.diff${d}`)}
                      active={draft.difficulty === d}
                      onPress={() => update({ difficulty: draft.difficulty === d ? undefined : d })}
                    />
                  ))}
                </View>
              </View>

              <View style={styles.group}>
                <AppText weight="bold" size={14} color="#111827">
                  {t('store.minTestsLabel')}
                </AppText>
                <View style={styles.chipsWrap}>
                  <Chip compact label={t('store.anyTests')} active={!draft.minTests} onPress={() => update({ minTests: undefined })} />
                  {[5, 10, 20].map((n) => (
                    <Chip
                      key={n}
                      compact
                      label={t('store.minTestsOption', { count: n })}
                      active={draft.minTests === n}
                      onPress={() => update({ minTests: draft.minTests === n ? undefined : n })}
                    />
                  ))}
                </View>
              </View>
            </ScrollView>

            <View style={styles.footer}>
              <Button
                title={t('store.clearFilters')}
                size="md"
                variant="secondary"
                disabled={!draftChangedFromDefault}
                onPress={() => {
                  setDraft(DEFAULT_STORE_FILTERS);
                  onReset();
                }}
                style={{ flex: 1 }}
              />
              <Button
                title={
                  matchesCurrentApplied && typeof totalMatching === 'number'
                    ? `${t('store.showResults')} (${totalMatching})`
                    : t('store.showResults')
                }
                size="md"
                onPress={() => onApply(draft)}
                style={{ flex: 1 }}
              />
            </View>
          </PetAnchor>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  backdropMobile: {
    justifyContent: 'flex-end',
  },
  backdropDesktop: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    maxHeight: '86%',
    padding: 20,
  },
  sheetInner: {
    gap: 14,
    flexShrink: 1,
    minHeight: 0,
  },
  sheetMobile: {
    width: '100%',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
  },
  sheetDesktop: {
    width: '100%',
    maxWidth: 640,
    borderRadius: radius.xl,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollBody: {
    flexGrow: 0,
  },
  scrollContent: {
    gap: 16,
    paddingBottom: 6,
  },
  group: {
    gap: 8,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
});
