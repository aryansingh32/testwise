import { Ionicons } from '@expo/vector-icons';
import type { DuelCategorySummaryDto } from '@testwise/shared';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { CoinIcon } from '../CoinIcon';
import { AppText, MIN_TOUCH_TARGET } from '../ui';
import { resolveCategoryIcon } from '../../lib/icons';
import { PetAnchor } from '../../pet/anchors';
import { arenaLight, obsidian } from '../../theme/tokens';
import { formatScheduleStamp, formatServerCountdown, getActiveHeroTransitionCategoryId } from '../../lib/stakeBookingStore';

const FORMAT_SHORT: Record<string, string> = {
  '1vs1': '1v1',
  '2vs2': '2v2',
  '3vs3': '3v3',
  '4vs4': '4v4',
};

function availabilityDot(status: DuelCategorySummaryDto['availabilityStatus']) {
  switch (status) {
    case 'AVAILABLE':
      return { dot: '#059669', text: '#047857' };
    case 'UPCOMING':
      return { dot: '#D97706', text: '#B45309' };
    case 'FULL':
      return { dot: '#2563EB', text: '#1D4ED8' };
    default:
      return { dot: '#94A3B8', text: '#64748B' };
  }
}

export function CategoryCard({
  category,
  nowMs,
  onOpen,
  style,
  petFirst = false,
}: {
  category: DuelCategorySummaryDto;
  nowMs: number;
  onOpen: (cat: DuelCategorySummaryDto) => void;
  style?: object;
  petFirst?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language?.startsWith('hi') ? 'hi' : 'en';
  const title = locale === 'hi' && category.titleHi ? category.titleHi : category.titleEn;
  const examName = category.examName ? (locale === 'hi' ? category.examName.hi : category.examName.en) : null;
  const subjectName = category.subjectName
    ? (locale === 'hi' ? (category.subjectName.hi ?? category.subjectName.en) : category.subjectName.en)
    : null;
  const classification = [examName, subjectName].filter(Boolean).join(' · ') || 'All Exams';
  const formatsSummary = category.formats.map((f) => FORMAT_SHORT[f.formatKey] ?? f.formatKey).join(' · ');

  const entryDisplay =
    category.entryCoinsMin === category.entryCoinsMax
      ? `${category.entryCoinsMin}`
      : `${category.entryCoinsMin}–${category.entryCoinsMax}`;

  const headline = category.headlinePrize;
  const headlineFormatShort = headline ? (FORMAT_SHORT[headline.format] ?? headline.format) : null;
  const headlineCoinsDisplay = headline
    ? headline.minTeamCoins === headline.maxTeamCoins
      ? `${headline.minTeamCoins}`
      : `${headline.minTeamCoins}–${headline.maxTeamCoins}`
    : '—';
  const headlineLabel = headline
    ? headline.isTeamFormat
      ? t('stake.headlineTeamPrize', { format: headlineFormatShort })
      : t('stake.headlineSoloPrize')
    : t('duel.winPrize', { defaultValue: 'Reward pool' });
  const perPlayerNote =
    headline && headline.isTeamFormat
      ? t('stake.perWinnerShare', {
          coins:
            headline.perPlayerMinCoins === headline.perPlayerMaxCoins
              ? `${headline.perPlayerMinCoins}`
              : `${headline.perPlayerMinCoins}–${headline.perPlayerMaxCoins}`,
        })
      : `${category.questionCount} Qs · ${category.secondsPerQuestion}s/Q`;

  const tone = availabilityDot(category.availabilityStatus);
  const statusText =
    category.openRoomCount > 0
      ? t('stake.openRoomsCount', { count: category.openRoomCount })
      : category.upcomingRoomCount > 0
        ? t('stake.upcomingRoomsCount', { count: category.upcomingRoomCount })
        : category.fullRoomCount > 0
          ? t('stake.fullRoomsCount', { count: category.fullRoomCount })
          : t('stake.lifecycle.COMPLETED');

  const countdown = category.nextStartsAt ? formatServerCountdown(category.nextStartsAt, nowMs) : null;
  const isHeroSource = Platform.OS === 'web' && getActiveHeroTransitionCategoryId() === category.id;
  const isCompletedOnly = category.availabilityStatus === 'COMPLETED';
  const ctaLabel =
    category.myBookingCount > 0
      ? t('stake.viewBooking')
      : category.availabilityStatus === 'AVAILABLE' || category.availabilityStatus === 'UPCOMING'
        ? t('stake.exploreRooms')
        : t('stake.viewDetails');

  const iconName = resolveCategoryIcon(category.icon, `${category.slug} ${title}`);

  const ctaContent = (
    <View style={[styles.ctaRow, isCompletedOnly && styles.ctaRowMuted]}>
      <AppText
        weight="bold"
        size={14}
        color={isCompletedOnly ? arenaLight.text : obsidian.text}
      >
        {ctaLabel}
      </AppText>
      <Ionicons
        name="arrow-forward"
        size={16}
        color={isCompletedOnly ? arenaLight.text : obsidian.text}
      />
    </View>
  );

  const cardNode = (
    <Pressable
      onPress={() => onOpen(category)}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${classification}. ${headlineLabel} ${headlineCoinsDisplay} coins. ${statusText}. ${ctaLabel}`}
      {...(Platform.OS === 'web' ? ({ dataSet: { stakeCard: 'true' } } as object) : {})}
      style={({ pressed }) => [
        styles.card,
        pressed && styles.pressed,
        Platform.OS === 'web' && isHeroSource
          ? ({ viewTransitionName: 'stake-category-hero' } as object)
          : null,
        style,
      ]}
      testID={`stake-category-card-${category.slug}`}
    >
      {/* Top Row: Soft Obsidian Emblem + Full-Width Title & Metadata */}
      <View style={styles.topRow}>
        <View style={[styles.emblem, isCompletedOnly && styles.emblemMuted]}>
          <Ionicons
            name={iconName}
            size={20}
            color={isCompletedOnly ? arenaLight.textMuted : obsidian.text}
          />
        </View>

        <View style={styles.titleBlock}>
          <AppText weight="extrabold" size={18} color={arenaLight.text} numberOfLines={2}>
            {title}
          </AppText>
          <View style={styles.formatMetaRow}>
            <AppText weight="medium" size={12.5} color={arenaLight.textMuted} numberOfLines={1} style={{ flex: 1 }}>
              {classification} · {formatsSummary || '1v1'} · {category.questionCount} Qs
            </AppText>
          </View>
          <View style={styles.topMetaRow}>
            <View style={styles.statusInline}>
              <View style={[styles.statusDot, { backgroundColor: tone.dot }]} />
              <AppText weight="bold" size={12} color={tone.text}>
                {statusText}
              </AppText>
            </View>
            {category.myBookingCount > 0 && (
              <View style={styles.bookedTag}>
                <Ionicons name="checkmark-circle" size={12} color="#047857" />
                <AppText weight="bold" size={11} color="#047857">
                  {t('stake.yourBookingsChip', { count: category.myBookingCount })}
                </AppText>
              </View>
            )}
          </View>
        </View>
      </View>

      <View style={styles.divider} />

      {/* Open Two-Column Value Row (Zero nested boxes) */}
      <View style={styles.metricsRow}>
        <View style={styles.metricCol}>
          <AppText weight="bold" size={11} color={arenaLight.textFaint} style={styles.eyebrow}>
            {t('stake.entryPerPlayer').toUpperCase()}
          </AppText>
          <View style={styles.metricValueRow}>
            <CoinIcon size={16} />
            <AppText numeric weight="extrabold" size={22} color={arenaLight.text}>
              {entryDisplay}
            </AppText>
            <AppText weight="medium" size={12} color={arenaLight.textFaint}>
              {t('common.coins')}
            </AppText>
          </View>
        </View>

        <View style={styles.metricDivider} />

        <View style={styles.metricCol}>
          <AppText weight="bold" size={11} color={arenaLight.textFaint} numberOfLines={1} style={styles.eyebrow}>
            {headlineLabel.toUpperCase()}
          </AppText>
          <View style={styles.metricValueRow}>
            <AppText numeric weight="extrabold" size={22} color="#047857">
              {headlineCoinsDisplay}
            </AppText>
            <AppText weight="medium" size={12} color="#047857">
              {t('common.coins')}
            </AppText>
          </View>
          <AppText numeric weight="medium" size={12} color={arenaLight.textMuted} numberOfLines={1}>
            {perPlayerNote}
          </AppText>
        </View>
      </View>

      {/* Schedule & Seat Availability */}
      <View style={styles.metaRow}>
        <View style={styles.metaPair}>
          <Ionicons name="people-outline" size={14} color={arenaLight.textFaint} />
          <AppText numeric weight="medium" size={12.5} color={arenaLight.textMuted}>
            {category.occupiedSeatsCount}/{category.totalSeatsCount} {t('stake.seatsLabel')}
          </AppText>
        </View>
        {category.nextStartsAt && (
          <View style={styles.metaPair}>
            <Ionicons name="time-outline" size={14} color={arenaLight.textFaint} />
            <AppText numeric weight="medium" size={12.5} color={arenaLight.textMuted} numberOfLines={1}>
              {formatScheduleStamp(category.nextStartsAt, locale)}
              {countdown ? ` · ${countdown}` : ''}
            </AppText>
          </View>
        )}
      </View>

      {/* Ineligible Guard */}
      {!category.eligible && category.ineligibleReasonEn && (
        <View style={styles.ineligibleRow}>
          <Ionicons name="lock-closed-outline" size={14} color="#B91C1C" />
          <AppText weight="medium" size={12} color="#991B1B" style={{ flex: 1 }}>
            {locale === 'hi' && category.ineligibleReasonHi ? category.ineligibleReasonHi : category.ineligibleReasonEn}
          </AppText>
        </View>
      )}

      {/* Primary Action */}
      {petFirst ? (
        <PetAnchor id="coin.joinOffer" route="/arena" subTab="stake_duel" funnel="stake">
          {ctaContent}
        </PetAnchor>
      ) : (
        ctaContent
      )}
    </Pressable>
  );

  return petFirst ? (
    <PetAnchor id="coin.offerCard" route="/arena" subTab="stake_duel" funnel="stake">
      {cardNode}
    </PetAnchor>
  ) : (
    cardNode
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: arenaLight.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 18,
    gap: 12,
  },
  pressed: {
    opacity: 0.94,
    transform: [{ scale: 0.988 }],
  },
  topMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  eyebrowFlex: {
    flex: 1,
    minWidth: 0,
    letterSpacing: 0.7,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  emblem: {
    width: 44,
    height: 44,
    borderRadius: 13,
    backgroundColor: obsidian.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemMuted: {
    backgroundColor: arenaLight.surfaceAlt,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  eyebrow: {
    letterSpacing: 0.7,
  },
  statusInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 3,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  formatMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  formatTextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  bookedTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  divider: {
    height: 1,
    backgroundColor: arenaLight.surfaceAlt,
  },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  metricCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  metricDivider: {
    width: 1,
    height: 40,
    backgroundColor: arenaLight.border,
  },
  metricValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
    flexWrap: 'wrap',
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 16,
  },
  metaPair: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  ineligibleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
  },
  ctaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: 12,
    backgroundColor: obsidian.bg,
    paddingHorizontal: 16,
  },
  ctaRowMuted: {
    backgroundColor: arenaLight.surfaceAlt,
  },
});
