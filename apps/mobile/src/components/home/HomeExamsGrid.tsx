import { Ionicons } from '@expo/vector-icons';
import type { ExamDto } from '@testwise/shared';
import { router } from 'expo-router';
import { memo, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { resolveMediaUrl } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { resolveExamVisual } from '../../lib/icons';
import { PetAnchor } from '../../pet/anchors';
import { arenaLight, radius } from '../../theme/tokens';
import { AppText, MIN_TOUCH_TARGET } from '../ui';

const DEFAULT_VISIBLE_EXAMS = 6;

interface HomeExamsGridProps {
  items: ExamDto[];
  userExamIds?: string[];
  containerWidth: number;
  maxItems?: number | null;
  layoutVariant?: string;
}

/**
 * Refined Popular Exams Grid:
 * - Followed exams appear first.
 * - Caps initial grid at 6 cards with an accessible "View all N exams" expand/collapse toggle.
 * - Displays real tagline / track metadata instead of repeated "Exam Hub / Open Hub" boilerplate.
 */
export const HomeExamsGrid = memo(function HomeExamsGrid({
  items,
  userExamIds,
  containerWidth,
  maxItems,
  layoutVariant,
}: HomeExamsGridProps) {
  const { t } = useTranslation();
  const L = useLocalized();
  const [expanded, setExpanded] = useState(false);

  const followedSet = useMemo(() => new Set(userExamIds ?? []), [userExamIds]);

  const sortedExams = useMemo(() => {
    const followed: ExamDto[] = [];
    const others: ExamDto[] = [];
    for (const exam of items) {
      if (followedSet.has(exam.id)) followed.push(exam);
      else others.push(exam);
    }
    return [...followed, ...others];
  }, [followedSet, items]);

  const collapsedLimit = Math.min(DEFAULT_VISIBLE_EXAMS, maxItems ?? DEFAULT_VISIBLE_EXAMS);
  const canExpand = layoutVariant !== 'CAROUSEL' && sortedExams.length > collapsedLimit;
  const visible = expanded ? sortedExams : sortedExams.slice(0, layoutVariant === 'CAROUSEL' ? Math.max(collapsedLimit, 8) : collapsedLimit);

  const cols = containerWidth >= 590 ? 3 : 2;
  const colBasis = cols === 3 ? '31.5%' : '48%';

  const renderCard = (e: ExamDto, widthStyle: object) => {
    const visual = resolveExamVisual(e);
    const accent = e.heroColor || visual.color;
    const imgUri = resolveMediaUrl(e.imageUrl);
    const isFollowed = followedSet.has(e.id);
    const tagline = L(e.taglineEn ?? null, e.taglineHi ?? null);
    const cueText =
      tagline ||
      (e.category === 'SCHOOL'
        ? t('home.schoolTrack')
        : e.category === 'COMPETITIVE'
          ? t('home.examsSection.examTrackCue')
          : t('home.examsSection.examTrackCue'));

    return (
      <PetAnchor
        key={e.id}
        id={`home.exam_${e.slug}`}
        route="/home"
        label={L(e.nameEn, e.nameHi) ?? e.nameEn}
        style={widthStyle}
      >
        <Pressable
          onPress={() => router.push({ pathname: '/exams/[slug]', params: { slug: e.slug } } as never)}
          accessibilityRole="button"
          accessibilityLabel={`${L(e.nameEn, e.nameHi)}. ${cueText}`}
          {...(Platform.OS === 'web' ? ({ dataSet: { stakeTile: 'true' } } as object) : {})}
          style={({ pressed }) => [styles.card, isFollowed && styles.cardFollowed, pressed && { opacity: 0.88 }]}
        >
          <View style={styles.cardTop}>
            {imgUri ? (
              <Image source={{ uri: imgUri }} style={styles.thumb} resizeMode="cover" />
            ) : (
              <View style={[styles.iconBox, { backgroundColor: accent + '16', borderColor: accent + '36' }]}>
                <Ionicons name={visual.icon} size={19} color={accent} />
              </View>
            )}
            <View style={styles.topRight}>
              {isFollowed && (
                <View style={styles.followedPill}>
                  <Ionicons name="checkmark-circle" size={11} color="#047857" />
                  <AppText weight="bold" size={10.5} color="#047857" numberOfLines={1}>
                    {t('home.followingBadge')}
                  </AppText>
                </View>
              )}
            </View>
          </View>

          <View style={styles.textBlock}>
            <AppText weight="extrabold" size={14} color={arenaLight.text} numberOfLines={1}>
              {L(e.nameEn, e.nameHi)}
            </AppText>
            <AppText size={12} color={arenaLight.textMuted} numberOfLines={2}>
              {cueText}
            </AppText>
          </View>
        </Pressable>
      </PetAnchor>
    );
  };

  if (layoutVariant === 'CAROUSEL') {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 2 }}>
        {visible.map((e) => renderCard(e, { width: 176 }))}
      </ScrollView>
    );
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.grid}>
        {visible.map((e) => renderCard(e, { flexBasis: colBasis, flexGrow: 1, minWidth: 145 }))}
      </View>
      {canExpand && (
        <Pressable
          onPress={() => setExpanded((v) => !v)}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          style={({ pressed }) => [styles.toggleBtn, pressed && { opacity: 0.8 }]}
        >
          <AppText weight="bold" size={13} color="#92400E">
            {expanded
              ? t('home.examsSection.showFewer')
              : t('home.examsSection.viewAllCount', { count: sortedExams.length })}
          </AppText>
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={15} color="#92400E" />
        </Pressable>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 13,
    gap: 8,
    minHeight: 98,
    justifyContent: 'space-between',
  },
  cardFollowed: {
    borderColor: '#A7F3D0',
    backgroundColor: '#FCFFFD',
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  topRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  thumb: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: '#F3F1EC',
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  followedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: radius.pill,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  textBlock: {
    gap: 2,
  },
  toggleBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
});
