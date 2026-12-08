import { Ionicons } from '@expo/vector-icons';
import type { StoreCategoryTileDto } from '@testwise/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useLocalized } from '../../lib/format';
import { PetAnchor } from '../../pet/anchors';
import { palette, radius, semanticColor } from '../../theme/tokens';
import { AppText, Button } from '../ui';

interface ExamCategoryStripProps {
  categories: StoreCategoryTileDto[];
  selectedExamId?: string;
  onSelectExam: (examId?: string) => void;
  wideLayout: boolean;
}

function safeAccent(hex?: string | null): string {
  return hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : palette.amberDark;
}

function tint(hex: string, alpha = 0.12): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function ExamCategoryStrip({ categories, selectedExamId, onSelectExam, wideLayout }: ExamCategoryStripProps) {
  const L = useLocalized();
  const { t } = useTranslation();
  const [modalOpen, setModalOpen] = useState(false);

  if (categories.length === 0) return null;

  const previewLimit = wideLayout ? 8 : 6;
  const visible = categories.slice(0, previewLimit);
  const hasMore = categories.length > previewLimit;

  const renderTile = (cat: StoreCategoryTileDto, compact = true) => {
    const label = L(cat.nameEn, cat.nameHi) || cat.nameEn;
    const accent = safeAccent(cat.color);
    const active = selectedExamId === cat.id;

    return (
      <Pressable
        key={cat.id}
        onPress={() => {
          onSelectExam(active ? undefined : cat.id);
          setModalOpen(false);
        }}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        accessibilityLabel={`${label}, ${t('store.seriesCount', { count: cat.seriesCount })}`}
        testID={`exam-tile-${cat.slug}`}
        style={[
          styles.tile,
          compact && (wideLayout ? styles.tileDesktop : styles.tileMobile),
          !compact && styles.tileModal,
          cat.preferred && !active && styles.tilePreferred,
          active && styles.tileActive,
        ]}
      >
        <View style={[styles.iconDot, { backgroundColor: tint(accent, 0.14) }]}>
          <Ionicons name="school-outline" size={18} color={accent} />
        </View>

        <View style={styles.tileText}>
          <View style={styles.tileNameRow}>
            <AppText size={14} weight="bold" color="#111827" numberOfLines={1} style={{ flexShrink: 1 }}>
              {label}
            </AppText>
            {cat.preferred && <View style={styles.prefDot} accessibilityLabel={t('store.yourExam')} />}
          </View>
          <AppText size={12} color="#6B7280" numeric numberOfLines={1}>
            {t('store.seriesCount', { count: cat.seriesCount })}
          </AppText>
        </View>
      </Pressable>
    );
  };

  return (
    <PetAnchor id="store.exams" route="/store" label={t('store.shopByExam')}>
      <View style={styles.section} testID="store-shop-by-exam">
        <View style={styles.headRow}>
          <AppText variant="section" accessibilityRole="header">
            {t('store.shopByExam')}
          </AppText>
          {hasMore && (
            <Pressable
              onPress={() => setModalOpen(true)}
              accessibilityRole="button"
              testID="store-view-all-exams"
              style={styles.viewAllBtn}
            >
              <AppText size={13} weight="bold" color={semanticColor.actionText}>
                {t('store.viewAllExams', { count: categories.length })}
              </AppText>
              <Ionicons name="chevron-forward" size={14} color={semanticColor.actionText} />
            </Pressable>
          )}
        </View>

        {wideLayout ? (
          <View style={styles.desktopGrid}>{visible.map((c) => renderTile(c, true))}</View>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.mobileRow}>
            {visible.map((c) => renderTile(c, true))}
          </ScrollView>
        )}

        <Modal visible={modalOpen} transparent animationType="fade" onRequestClose={() => setModalOpen(false)}>
          <View style={styles.backdrop}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setModalOpen(false)}
              accessibilityRole="button"
              accessibilityLabel={t('common.close')}
            />
            <PetAnchor id="store.examsModal" route="/store" label={t('store.shopByExam')} style={styles.modalCard}>
              <View style={styles.modalHead}>
                <AppText variant="section" accessibilityRole="header">
                  {t('store.shopByExam')}
                </AppText>
                <Pressable onPress={() => setModalOpen(false)} accessibilityRole="button" accessibilityLabel={t('common.close')}>
                  <Ionicons name="close" size={22} color="#4B5563" />
                </Pressable>
              </View>
              <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalGrid}>
                {categories.map((c) => renderTile(c, false))}
              </ScrollView>
              <Button title={t('common.close')} variant="secondary" onPress={() => setModalOpen(false)} />
            </PetAnchor>
          </View>
        </Modal>
      </View>
    </PetAnchor>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 10,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  viewAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 36,
  },
  mobileRow: {
    gap: 10,
    paddingVertical: 2,
  },
  desktopGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  tile: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  tileMobile: {
    width: 172,
  },
  tileDesktop: {
    width: '23.8%',
    minWidth: 200,
    flexGrow: 1,
  },
  tileModal: {
    width: '48%',
    minWidth: 150,
    flexGrow: 1,
  },
  tilePreferred: {
    borderColor: '#FDE68A',
  },
  tileActive: {
    backgroundColor: '#FFFBEB',
    borderColor: palette.amber,
  },
  iconDot: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  tileText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  tileNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  prefDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: palette.amber,
    flexShrink: 0,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    width: '100%',
    maxWidth: 620,
    maxHeight: '82%',
    backgroundColor: '#FFFFFF',
    borderRadius: radius.xl,
    padding: 20,
    gap: 14,
  },
  modalHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalScroll: {
    maxHeight: 420,
  },
  modalGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
});
