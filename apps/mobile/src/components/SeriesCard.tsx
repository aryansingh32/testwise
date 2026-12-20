import { Ionicons } from '@expo/vector-icons';
import { paiseToCoins, type Difficulty, type SeriesCardDto, type TestKind } from '@testwise/shared';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Image, Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { resolveMediaUrl } from '../lib/api';
import { useLocalized } from '../lib/format';
import { useSession } from '../lib/session';
import { getActiveTelemetryPage, trackTelemetryFunnel } from '../lib/telemetry';
import { PetAnchor } from '../pet/anchors';
import { palette, radius, semanticColor } from '../theme/tokens';
import { CoinIcon } from './CoinIcon';
import {
  EventCountdownChip,
  isLiveDiscountEvent,
  safeEventAccent,
  useDiscountEventCopy,
  useExpiryClock,
} from './store/DiscountEventBanner';
import { AppText, Pill } from './ui';
import { fmtCoins, useCoinName, useCoinPrice } from './Wallet';

export type SeriesCardVariant = 'standard' | 'compact' | 'horizontal' | 'featured' | 'deal';

export interface SeriesCardProps {
  s: SeriesCardDto;
  variant?: SeriesCardVariant;
  width?: number;
  onToggleBookmark?: (series: SeriesCardDto) => void;
  style?: StyleProp<ViewStyle>;
  petAnchorId?: string;
  petRoute?: string;
}

const ACCENT_PALETTE = ['#F59E0B', '#0EA5E9', '#10B981', '#8B5CF6', '#EC4899', '#3B82F6'];
const webStoreCard = Platform.OS === 'web' ? ({ dataSet: { storeCard: 'true' } } as object) : {};

function stableColor(slug: string, explicit?: string | null): string {
  if (explicit && /^#[0-9a-fA-F]{6}$/.test(explicit)) return explicit;
  let hash = 0;
  for (let i = 0; i < slug.length; i++) hash = (hash * 31 + slug.charCodeAt(i)) % 997;
  return ACCENT_PALETTE[hash % ACCENT_PALETTE.length];
}

function hexTint(hex: string, alpha = 0.12): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.slice(0, 6);
  if (full.length !== 6) return `rgba(245, 158, 11, ${alpha})`;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if (![r, g, b].every(Number.isFinite)) return `rgba(245, 158, 11, ${alpha})`;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function kindTranslationKey(kind?: TestKind | string | null): string | null {
  switch (kind) {
    case 'MOCK':
      return 'store.kindMOCK';
    case 'PREVIOUS_YEAR':
      return 'store.kindPREVIOUS_YEAR';
    case 'SECTIONAL':
      return 'store.kindSECTIONAL';
    case 'PRACTICE':
      return 'store.kindPRACTICE';
    default:
      return null;
  }
}

function difficultyTranslationKey(diff?: Difficulty | null): string | null {
  switch (diff) {
    case 'EASY':
      return 'store.diffEASY';
    case 'MEDIUM':
      return 'store.diffMEDIUM';
    case 'HARD':
      return 'store.diffHARD';
    default:
      return null;
  }
}

export function SeriesCard({
  s,
  variant = 'standard',
  width,
  onToggleBookmark,
  style,
  petAnchorId,
  petRoute = '/store',
}: SeriesCardProps) {
  const L = useLocalized();
  const { t } = useTranslation();
  const { config } = useSession();
  const coinPrice = useCoinPrice();
  const coinName = useCoinName();
  const { getBadge, getDiscountLabel } = useDiscountEventCopy();
  const cv = config?.['wallet.settings']?.coinValuePaise ?? 10;

  const now = useExpiryClock([s.activeDiscountEvent?.endsAt]);
  const liveEvent = isLiveDiscountEvent(s.activeDiscountEvent, now) ? s.activeDiscountEvent : null;

  const title = L(s.titleEn, s.titleHi) || s.titleEn;
  const subtitle = L(s.subtitleEn ?? undefined, s.subtitleHi ?? undefined);
  const matchReason = L(s.matchReasonEn ?? undefined, s.matchReasonHi ?? undefined);
  const examName = s.exam
    ? L(s.exam.nameEn, s.exam.nameHi) || s.exam.nameEn
    : s.examName
      ? L(s.examName.en, s.examName.hi ?? undefined) || s.examName.en
      : null;
  const coverUri = resolveMediaUrl(s.imageUrl);

  const coins = paiseToCoins(s.pricePaise, cv);
  const strikePaise =
    liveEvent && s.basePricePaise && s.basePricePaise > s.pricePaise
      ? s.basePricePaise
      : s.mrpPaise && s.mrpPaise > s.pricePaise
        ? s.mrpPaise
        : null;
  const strikeCoins = strikePaise ? paiseToCoins(strikePaise, cv) : 0;
  const computedDiscount =
    s.discountPercent && s.discountPercent > 0
      ? s.discountPercent
      : strikePaise && strikePaise > s.pricePaise && s.pricePaise > 0
        ? Math.round(((strikePaise - s.pricePaise) / strikePaise) * 100)
        : 0;
  const savingsCoins =
    s.savingsPaise && s.savingsPaise > 0
      ? paiseToCoins(s.savingsPaise, cv)
      : strikeCoins > coins
        ? strikeCoins - coins
        : 0;

  const eventAccent = liveEvent ? safeEventAccent(liveEvent.accentColor) : null;
  const eventBadge = liveEvent ? getBadge(liveEvent) : null;
  const eventDiscountText = liveEvent ? getDiscountLabel(liveEvent) : null;
  const eventPillLabel =
    liveEvent && !s.enrolled
      ? eventBadge && eventDiscountText && variant !== 'compact'
        ? `${eventBadge} · ${eventDiscountText}`
        : eventBadge ||
          eventDiscountText ||
          (computedDiscount > 0 ? t('store.savePercent', { pct: computedDiscount }) : t('store.limitedTimeBadge'))
      : null;

  const primaryKindKey = kindTranslationKey(s.testKinds?.[0]);
  const diffKey = difficultyTranslationKey(s.difficulty);
  const accent = stableColor(s.slug, s.exam?.color ?? s.color);
  const tintBg = hexTint(accent, 0.11);
  const ratingValid = typeof s.rating === 'number' && (s.reviewCount ?? 0) > 0;
  const enrollCount = s.totalEnrollments ?? 0;

  const priceSummary =
    s.pricePaise === 0
      ? t('common.free')
      : computedDiscount > 0
        ? `${coinPrice(s.pricePaise)}, ${t('store.savePercent', { pct: computedDiscount })}`
        : coinPrice(s.pricePaise);

  const openDetail = () => {
    if (getActiveTelemetryPage().route === '/store') {
      trackTelemetryFunnel('series_purchase', 'series_card_click', '/store', {
        slug: s.slug,
        variant,
        enrolled: !!s.enrolled,
        pricePaise: s.pricePaise,
      });
    }
    router.push(`/series/${s.slug}`);
  };
  const testIdPrefix = `series-card-${variant}-${s.slug}`;
  const wrapInteractive = (node: React.ReactNode, anchorStyle?: StyleProp<ViewStyle>) =>
    petAnchorId ? (
      <PetAnchor id={petAnchorId} route={petRoute} label={title} funnel="series_purchase" style={anchorStyle}>
        {node}
      </PetAnchor>
    ) : (
      node
    );

  const renderEventPill = () => {
    if (!eventPillLabel || !eventAccent) return null;
    return (
      <View style={[styles.eventPill, { borderColor: eventAccent }]} testID={`series-event-pill-${s.slug}`}>
        <View style={[styles.eventDot, { backgroundColor: eventAccent }]} />
        <AppText size={10} weight="extrabold" color="#111827" numberOfLines={1} style={{ flexShrink: 1 }}>
          {eventPillLabel}
        </AppText>
      </View>
    );
  };

  const renderBookmarkButton = (compactBtn = false) => {
    if (!onToggleBookmark) return null;
    const saved = !!s.bookmarked;
    return (
      <Pressable
        onPress={() => onToggleBookmark(s)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={saved ? t('store.removeSaved') : t('store.saveSeries')}
        accessibilityState={{ selected: saved }}
        testID={`bookmark-btn-${s.slug}`}
        style={[styles.bookmarkBtn, compactBtn && styles.bookmarkBtnCompact, saved && styles.bookmarkBtnActive]}
      >
        <Ionicons
          name={saved ? 'bookmark' : 'bookmark-outline'}
          size={compactBtn ? 16 : 18}
          color={saved ? '#B45309' : '#4B5563'}
        />
      </Pressable>
    );
  };

  const renderPriceFooter = (showCta: boolean) => (
    <View style={styles.priceFooterRow}>
      <View style={styles.priceBlock}>
        {s.enrolled ? (
          <View style={styles.enrolledBadge}>
            <Ionicons name="checkmark-circle" size={15} color="#047857" />
            <AppText size={13} weight="bold" color="#047857">
              {t('store.enrolled')}
            </AppText>
          </View>
        ) : s.pricePaise === 0 ? (
          <View style={styles.freeTagRow}>
            <AppText size={variant === 'compact' ? 14 : 15} weight="extrabold" color="#047857">
              {t('common.free')}
            </AppText>
            {strikeCoins > 0 && (
              <AppText size={12} color="#9CA3AF" numeric style={styles.strike}>
                {fmtCoins(strikeCoins)}
              </AppText>
            )}
          </View>
        ) : (
          <View style={styles.coinPriceRow}>
            <CoinIcon size={15} />
            <AppText size={variant === 'compact' ? 15 : 16} weight="extrabold" color="#111827" numeric>
              {fmtCoins(coins)}
            </AppText>
            <AppText size={12} weight="semibold" color="#6B7280">
              {coinName}
            </AppText>
            {strikeCoins > coins && (
              <AppText size={12} color="#9CA3AF" numeric style={styles.strike}>
                {fmtCoins(strikeCoins)}
              </AppText>
            )}
          </View>
        )}
      </View>

      {showCta && (
        <View style={styles.ctaRow}>
          <AppText size={12} weight="bold" color={s.enrolled ? '#047857' : semanticColor.actionText}>
            {s.enrolled ? t('store.open') : t('store.explore')}
          </AppText>
          <Ionicons name="chevron-forward" size={14} color={s.enrolled ? '#047857' : semanticColor.actionText} />
        </View>
      )}
    </View>
  );

  if (variant === 'horizontal') {
    const horizontalButton = (
      <Pressable
        onPress={openDetail}
        accessibilityRole="button"
        accessibilityLabel={[title, examName, t('store.tests', { count: s.testCount }), priceSummary].filter(Boolean).join(', ')}
        style={[styles.horizontalPress, !onToggleBookmark && { paddingRight: 14 }]}
      >
        <View style={[styles.thumbBox, { backgroundColor: coverUri ? '#F3F4F6' : tintBg }]}>
          {coverUri ? (
            <Image source={{ uri: coverUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          ) : (
            <Ionicons name="layers-outline" size={26} color={accent} />
          )}
          {s.isNew && (
            <View style={styles.thumbNewDot}>
              <AppText size={9} weight="extrabold" color="#78350F">
                {t('store.newBadge')}
              </AppText>
            </View>
          )}
        </View>

        <View style={styles.horizontalBody}>
          <View style={styles.eyebrowLine}>
            {examName ? (
              <AppText size={11} weight="bold" color={accent} numberOfLines={1}>
                {examName}
              </AppText>
            ) : null}
            {primaryKindKey ? (
              <AppText size={11} weight="medium" color="#6B7280" numberOfLines={1}>
                {examName ? '· ' : ''}
                {t(primaryKindKey)}
              </AppText>
            ) : null}
            {s.hasFreePreview && !s.enrolled && s.pricePaise > 0 && (
              <View style={styles.miniSamplePill}>
                <AppText size={10} weight="bold" color="#047857">
                  {t('store.freeSample')}
                </AppText>
              </View>
            )}
          </View>

          <AppText size={15} weight="bold" color="#111827" numberOfLines={2} style={{ lineHeight: 20 }}>
            {title}
          </AppText>

          <View style={styles.metaInline}>
            <AppText size={12} color="#6B7280" weight="medium">
              {t('store.tests', { count: s.testCount })}
            </AppText>
            {diffKey && (
              <AppText size={12} color="#6B7280">
                · {t(diffKey)}
              </AppText>
            )}
            {ratingValid && (
              <View style={styles.ratingInline}>
                <Ionicons name="star" size={12} color="#D97706" />
                <AppText size={12} weight="bold" color="#374151" numeric>
                  {s.rating!.toFixed(1)}
                </AppText>
                <AppText size={11} color="#6B7280" numeric>
                  ({s.reviewCount})
                </AppText>
              </View>
            )}
          </View>

          {liveEvent && !s.enrolled && (
            <View style={styles.horizontalEventRow}>
              {renderEventPill()}
              <EventCountdownChip endsAt={liveEvent.endsAt} compact accentColor={eventAccent ?? undefined} />
            </View>
          )}

          <View style={styles.horizontalFooter}>{renderPriceFooter(false)}</View>
        </View>
      </Pressable>
    );
    return (
      <View
        {...webStoreCard}
        testID={testIdPrefix}
        style={[styles.cardBase, styles.horizontalCard, width ? { width } : null, style]}
      >
        {wrapInteractive(horizontalButton, { flex: 1, minWidth: 0 })}

        {onToggleBookmark && <View style={styles.horizontalBookmarkWrap}>{renderBookmarkButton(true)}</View>}
      </View>
    );
  }

  if (variant === 'deal') {
    const dealButton = (
      <Pressable
        onPress={openDetail}
        accessibilityRole="button"
        accessibilityLabel={[title, priceSummary, s.activeCoupon?.code].filter(Boolean).join(', ')}
        style={styles.dealPress}
      >
        <View style={styles.dealTopRow}>
          {!s.enrolled && liveEvent ? (
            <>
              {renderEventPill()}
              <EventCountdownChip endsAt={liveEvent.endsAt} compact accentColor={eventAccent ?? undefined} />
            </>
          ) : computedDiscount > 0 ? (
            <Pill label={t('store.savePercent', { pct: computedDiscount })} color="#DCFCE7" textColor="#047857" />
          ) : s.activeCoupon ? (
            <Pill
              label={
                s.activeCoupon.percentOff
                  ? t('store.savePercent', { pct: s.activeCoupon.percentOff })
                  : t('store.codeLabel', { code: s.activeCoupon.code })
              }
              color="#FEF3C7"
              textColor="#92400E"
              icon="pricetag-outline"
            />
          ) : examName ? (
            <Pill label={examName} color={tintBg} textColor="#1F2937" />
          ) : null}
        </View>

        <View style={styles.dealContentRow}>
          <View style={[styles.dealThumbBox, { backgroundColor: coverUri ? '#F3F4F6' : tintBg }]}>
            {coverUri ? (
              <Image source={{ uri: coverUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
            ) : (
              <Ionicons name="pricetag-outline" size={22} color={accent} />
            )}
          </View>

          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <AppText size={15} weight="bold" color="#111827" numberOfLines={2} style={{ lineHeight: 20 }}>
              {title}
            </AppText>
            <View style={styles.metaInline}>
              {examName && (
                <AppText size={12} weight="semibold" color="#6B7280" numberOfLines={1}>
                  {examName} ·
                </AppText>
              )}
              <AppText size={12} color="#6B7280">
                {t('store.tests', { count: s.testCount })}
              </AppText>
            </View>
          </View>
        </View>

        <View style={styles.dealSavingsBox}>
          {renderPriceFooter(false)}
          {savingsCoins > 0 && (
            <AppText size={12} weight="bold" color="#047857">
              {t('store.saveCoins', { coins: `${fmtCoins(savingsCoins)} ${coinName}` })}
            </AppText>
          )}
          {!savingsCoins && s.activeCoupon && (
            <AppText size={12} weight="bold" color="#92400E">
              {t('store.codeLabel', { code: s.activeCoupon.code })}
            </AppText>
          )}
        </View>
      </Pressable>
    );
    return (
      <View
        {...webStoreCard}
        testID={testIdPrefix}
        style={[styles.cardBase, styles.dealCard, width ? { width } : null, style]}
      >
        {wrapInteractive(dealButton, { flex: 1, minWidth: 0 })}

        {onToggleBookmark && <View style={styles.cardBookmarkOverlay}>{renderBookmarkButton(true)}</View>}
      </View>
    );
  }

  const isCompact = variant === 'compact';
  const isFeatured = variant === 'featured';
  const coverHeight = isCompact ? 96 : isFeatured ? 122 : 116;

  const verticalButton = (
    <Pressable
      onPress={openDetail}
      accessibilityRole="button"
      accessibilityLabel={[title, examName, t('store.tests', { count: s.testCount }), priceSummary].filter(Boolean).join(', ')}
      style={styles.verticalPress}
    >
      <View style={[styles.cover, { height: coverHeight, backgroundColor: coverUri ? '#F3F4F6' : tintBg }]}>
        {coverUri ? (
          <Image source={{ uri: coverUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        ) : (
          <View style={styles.coverArtWrap}>
            <View style={[styles.coverGlyphCircle, { backgroundColor: hexTint(accent, 0.2) }]}>
              <Ionicons name={isFeatured ? 'ribbon-outline' : 'school-outline'} size={isCompact ? 24 : 28} color={accent} />
            </View>
          </View>
        )}

        <View style={styles.coverBadgesTop}>
          <View style={styles.leftBadgesRow}>
            {s.enrolled ? (
              <Pill label={t('store.enrolled')} color={palette.green} icon="checkmark" />
            ) : liveEvent ? (
              renderEventPill()
            ) : computedDiscount > 0 ? (
              <Pill label={t('store.savePercent', { pct: computedDiscount })} color="#DCFCE7" textColor="#047857" />
            ) : s.isNew ? (
              <Pill label={t('store.newBadge')} color="#FEF3C7" textColor="#92400E" />
            ) : examName ? (
              <Pill label={examName} color="#FFFFFF" textColor="#1F2937" />
            ) : null}
          </View>
        </View>

        {!s.enrolled && liveEvent && (
          <View style={styles.coverCountdownBottom}>
            <EventCountdownChip endsAt={liveEvent.endsAt} onDark compact />
          </View>
        )}
      </View>

      <View style={[styles.cardBody, isCompact && styles.cardBodyCompact]}>
        {matchReason ? (
          <AppText size={11} weight="bold" color="#B45309" numberOfLines={1}>
            {matchReason}
          </AppText>
        ) : examName ? (
          <AppText size={11} weight="semibold" color="#6B7280" numberOfLines={1}>
            {examName}
            {primaryKindKey ? ` · ${t(primaryKindKey)}` : ''}
          </AppText>
        ) : null}

        <AppText
          size={isCompact ? 15 : isFeatured ? 17 : 16}
          weight="bold"
          color="#111827"
          numberOfLines={2}
          style={{ lineHeight: isCompact ? 20 : 22 }}
        >
          {title}
        </AppText>

        {!isCompact && subtitle ? (
          <AppText size={13} color="#6B7280" numberOfLines={isFeatured ? 2 : 1} style={{ lineHeight: 18 }}>
            {subtitle}
          </AppText>
        ) : null}

        <View style={styles.metaRow}>
          <AppText size={12} color="#6B7280" weight="medium">
            {t('store.tests', { count: s.testCount })}
          </AppText>
          {diffKey && !isCompact && (
            <AppText size={12} color="#6B7280">
              · {t(diffKey)}
            </AppText>
          )}
          {s.hasFreePreview && !s.enrolled && s.pricePaise > 0 && (
            <AppText size={12} weight="bold" color="#047857">
              · {t('store.freeSample')}
            </AppText>
          )}
        </View>

        {(ratingValid || (isFeatured && enrollCount >= 5)) && (
          <View style={styles.socialProofRow}>
            {ratingValid && (
              <View style={styles.ratingInline}>
                <Ionicons name="star" size={13} color="#D97706" />
                <AppText size={12} weight="bold" color="#1F2937" numeric>
                  {s.rating!.toFixed(1)}
                </AppText>
                <AppText size={11} color="#6B7280" numeric>
                  ({s.reviewCount})
                </AppText>
              </View>
            )}
            {isFeatured && enrollCount >= 5 && (
              <AppText size={12} color="#6B7280" numeric>
                {ratingValid ? '· ' : ''}
                {t('store.studentsEnrolled', { count: enrollCount })}
              </AppText>
            )}
          </View>
        )}

        <View style={styles.footerDivider} />
        {renderPriceFooter(variant !== 'compact')}
      </View>
    </Pressable>
  );

  return (
    <View
      {...webStoreCard}
      testID={testIdPrefix}
      style={[
        styles.cardBase,
        isCompact ? styles.compactCard : isFeatured ? styles.featuredCard : styles.standardCard,
        width ? { width } : null,
        style,
      ]}
    >
      {wrapInteractive(verticalButton, styles.verticalPress)}

      {onToggleBookmark && <View style={styles.cardBookmarkOverlay}>{renderBookmarkButton(isCompact)}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  cardBase: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    overflow: 'hidden',
    position: 'relative',
  },
  standardCard: {
    flex: 1,
  },
  compactCard: {
    width: 232,
  },
  featuredCard: {
    width: 304,
    borderColor: '#FDE68A',
  },
  dealCard: {
    flex: 1,
    borderColor: '#FDE68A',
    backgroundColor: '#FFFDF7',
  },
  horizontalCard: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
  },
  verticalPress: {
    flex: 1,
  },
  horizontalPress: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    paddingRight: 44,
  },
  dealPress: {
    flex: 1,
    padding: 14,
    paddingRight: 42,
    gap: 8,
  },
  dealContentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dealThumbBox: {
    width: 56,
    height: 56,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },
  cover: {
    width: '100%',
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  coverArtWrap: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  coverGlyphCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverBadgesTop: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 48,
    flexDirection: 'row',
    alignItems: 'center',
  },
  leftBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  cardBookmarkOverlay: {
    position: 'absolute',
    top: 8,
    right: 8,
  },
  horizontalBookmarkWrap: {
    position: 'absolute',
    top: 10,
    right: 10,
  },
  bookmarkBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bookmarkBtnCompact: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },
  bookmarkBtnActive: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
  },
  cardBody: {
    padding: 14,
    gap: 6,
    flex: 1,
    justifyContent: 'space-between',
  },
  cardBodyCompact: {
    padding: 12,
    gap: 5,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4,
  },
  socialProofRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ratingInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  footerDivider: {
    height: 1,
    backgroundColor: '#F3F4F6',
    marginTop: 4,
  },
  priceFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 2,
  },
  priceBlock: {
    flex: 1,
  },
  enrolledBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  freeTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  eventPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    maxWidth: '100%',
  },
  eventDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    flexShrink: 0,
  },
  coverCountdownBottom: {
    position: 'absolute',
    bottom: 8,
    left: 10,
  },
  horizontalEventRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  coinPriceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexWrap: 'wrap',
  },
  strike: {
    textDecorationLine: 'line-through',
  },
  ctaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  thumbBox: {
    width: 78,
    height: 78,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  thumbNewDot: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6,
    backgroundColor: '#FEF3C7',
  },
  horizontalBody: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  eyebrowLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 4,
  },
  miniSamplePill: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.pill,
    backgroundColor: '#ECFDF5',
  },
  metaInline: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 4,
  },
  horizontalFooter: {
    marginTop: 2,
  },
  dealTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  dealSavingsBox: {
    marginTop: 'auto',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#FDE68A',
    gap: 3,
  },
});
