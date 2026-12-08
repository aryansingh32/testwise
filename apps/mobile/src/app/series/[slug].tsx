import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { paiseToCoins, type SeriesDetailDto } from '@testwise/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CoinIcon } from '../../components/CoinIcon';
import { DetailState } from '../../components/Header';
import {
  EventCountdownChip,
  eventHexTint,
  isLiveDiscountEvent,
  safeEventAccent,
  useDiscountEventCopy,
  useExpiryClock,
} from '../../components/store/DiscountEventBanner';
import { TestCard } from '../../components/TestCard';
import { AppText, Button, MIN_TOUCH_TARGET, Pill, Screen, useFont } from '../../components/ui';
import { fmtCoins, useCoinName, useCoinPrice, usePurchaseError, useWallet } from '../../components/Wallet';
import { Alert } from '../../lib/alert';
import { api, ApiError } from '../../lib/api';
import { formatDateTime, newKey, useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { trackTelemetryFunnel } from '../../lib/telemetry';
import { PetAnchor } from '../../pet/anchors';
import { emitPetIntent } from '../../pet/intent';
import { PetHelpButton, usePetPage } from '../../pet/PetProvider';
import { usePetScrollContainer } from '../../pet/scroll';
import { palette, radius, semanticColor } from '../../theme/tokens';

export default function SeriesDetail() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { t } = useTranslation();
  const L = useLocalized();
  const font = useFont();
  const { language, config } = useSession();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const coinPrice = useCoinPrice();
  const coinName = useCoinName();
  const walletQ = useWallet();
  const purchaseError = usePurchaseError(`/series/${encodeURIComponent(slug)}`);
  const { getBadge, getDiscountLabel } = useDiscountEventCopy();

  const [coupon, setCoupon] = useState('');
  const [quote, setQuote] = useState<{ finalPaise: number; discountPaise: number; code: string } | null>(null);
  const [couponErr, setCouponErr] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [unlockedOpen, setUnlockedOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bookmarkBusy, setBookmarkBusy] = useState(false);

  const [reviewRatingDraft, setReviewRatingDraft] = useState<number | null>(null);
  const [reviewTitleDraft, setReviewTitleDraft] = useState<string | null>(null);
  const [reviewCommentDraft, setReviewCommentDraft] = useState<string | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewMsg, setReviewMsg] = useState<string | null>(null);

  const { scrollRef, bindScrollRef, onPetScroll } = usePetScrollContainer<ScrollView>('series-detail', 0);
  usePetPage({ route: `/series/${slug ?? ''}`, pageKey: 'series_detail', scrollKey: 'series-detail' });
  const testsYRef = useRef(0);
  const viewedSlugRef = useRef<string | null>(null);

  const { data: s, isLoading, error, refetch } = useQuery({
    queryKey: ['series', slug],
    queryFn: () => api<SeriesDetailDto>(`/v1/store/series/${encodeURIComponent(slug)}`),
    enabled: !!slug,
  });

  const rawEvent = s?.activeDiscountEvent ?? null;
  const now = useExpiryClock([rawEvent?.endsAt], () => {
    void refetch();
    void qc.invalidateQueries({ queryKey: ['store-marketplace'] });
    void qc.invalidateQueries({ queryKey: ['store-browse'] });
  });
  const liveEvent = isLiveDiscountEvent(rawEvent, now) ? rawEvent : null;

  useEffect(() => {
    if (!s || viewedSlugRef.current === s.slug) return;
    viewedSlugRef.current = s.slug;
    trackTelemetryFunnel('series_purchase', 'detail_view', `/series/${s.slug}`, { slug: s.slug });
    void api('/v1/store/series/' + encodeURIComponent(s.slug) + '/view', { method: 'POST' })
      .then(() => {
        void qc.invalidateQueries({ queryKey: ['store-marketplace'] });
      })
      .catch(() => {});
  }, [s, qc]);

  const reviewRating = reviewRatingDraft ?? s?.myReview?.rating ?? 5;
  const reviewTitle = reviewTitleDraft ?? s?.myReview?.title ?? '';
  const reviewComment = reviewCommentDraft ?? s?.myReview?.comment ?? '';

  if (isLoading || error || !s) {
    return <DetailState title={t('store.title')} fallback="/store" loading={isLoading} error={error} onRetry={refetch} petAnchorId="series.overview" right={<PetHelpButton />} />;
  }

  const title = L(s.titleEn, s.titleHi) || s.titleEn;
  const desc = L(s.descriptionEn ?? undefined, s.descriptionHi ?? undefined);
  const cv = config?.['wallet.settings']?.coinValuePaise ?? 10;
  const couponBlockedByEvent = Boolean(liveEvent && !liveEvent.stackWithCoupon);
  const effectiveCouponCode = couponBlockedByEvent ? '' : coupon;
  const effectiveQuote = couponBlockedByEvent ? null : quote;

  const pricePaise = effectiveQuote ? effectiveQuote.finalPaise : s.pricePaise;
  const priceCoins = paiseToCoins(pricePaise, cv);
  const seriesCoins = paiseToCoins(s.pricePaise, cv);
  const mrpCoins = s.mrpPaise ? paiseToCoins(s.mrpPaise, cv) : 0;
  const hasEventSavings = Boolean(liveEvent && s.basePricePaise && s.basePricePaise > s.pricePaise);
  const baseCoins = hasEventSavings ? paiseToCoins(s.basePricePaise!, cv) : 0;
  const eventSavingsPaise = hasEventSavings ? Math.max(0, s.basePricePaise! - s.pricePaise) : 0;
  const eventSavingsCoins = hasEventSavings ? Math.max(0, baseCoins - seriesCoins) : 0;
  const couponSavingsCoins =
    effectiveQuote && effectiveQuote.discountPaise > 0 ? Math.max(0, seriesCoins - priceCoins) : 0;
  const listSavingsCoins = !hasEventSavings && mrpCoins > seriesCoins ? mrpCoins - seriesCoins : 0;
  const footerStrikePaise =
    hasEventSavings && s.basePricePaise && s.basePricePaise > pricePaise
      ? s.basePricePaise
      : s.mrpPaise && s.mrpPaise > pricePaise
        ? s.mrpPaise
        : null;
  const footerStrikeCoins = footerStrikePaise ? paiseToCoins(footerStrikePaise, cv) : 0;
  const eventAccent = liveEvent ? safeEventAccent(liveEvent.accentColor) : null;
  const eventBadge = liveEvent ? getBadge(liveEvent) : null;
  const eventDiscountLabel = liveEvent ? getDiscountLabel(liveEvent) : null;

  const walletCoins = walletQ.data?.wallet.available ?? 0;
  const hasEnoughCoins = priceCoins === 0 || walletCoins >= priceCoins;
  const shortfallCoins = Math.max(0, priceCoins - walletCoins);
  const balanceAfter = Math.max(0, walletCoins - priceCoins);

  const ratingValid = typeof s.rating === 'number' && (s.reviewCount ?? 0) > 0;
  const freeSamplesCount = s.tests.filter((tst) => tst.freePreview).length;

  function refreshAll() {
    void refetch();
    void qc.invalidateQueries({ queryKey: ['wallet'] });
    void qc.invalidateQueries({ queryKey: ['my-series'] });
    void qc.invalidateQueries({ queryKey: ['store-marketplace'] });
    void qc.invalidateQueries({ queryKey: ['store-browse'] });
    void qc.invalidateQueries({ queryKey: ['home'] });
  }

  async function applyCoupon(overrideCode?: string) {
    if (couponBlockedByEvent) return;
    const code = (overrideCode ?? effectiveCouponCode).trim().toUpperCase();
    if (!code) return;
    const routeSlug = s?.slug ?? slug ?? '';
    trackTelemetryFunnel('series_purchase', 'coupon_apply', `/series/${routeSlug}`, { slug: routeSlug, code });
    setCoupon(code);
    setCouponErr(null);
    try {
      const q = await api<{ finalPaise: number; discountPaise: number }>(
        `/v1/store/series/${encodeURIComponent(slug)}/quote?coupon=${encodeURIComponent(code)}`,
      );
      setQuote({ ...q, code });
    } catch (e) {
      setQuote(null);
      setCouponErr(e instanceof ApiError ? e.message : t('errors.unknown'));
    }
  }

  function handleBuyTap() {
    if (!s) return;
    const seriesRoute = `/series/${s.slug}`;
    trackTelemetryFunnel('series_purchase', 'buy_tap', seriesRoute, {
      slug: s.slug,
      pricePaise,
      priceCoins,
    });
    if (pricePaise === 0) {
      void executePurchase();
      return;
    }
    if (!hasEnoughCoins && priceCoins > 0) {
      trackTelemetryFunnel('series_purchase', 'shortfall', seriesRoute, {
        slug: s.slug,
        priceCoins,
        availableCoins: walletCoins,
        shortfallCoins,
      });
      emitPetIntent({
        type: 'coin_shortfall',
        kind: 'series',
        slugOrId: s.slug,
        titleEn: s.titleEn,
        titleHi: s.titleHi,
        verifiedPriceCoins: priceCoins,
        availableCoins: walletCoins,
        returnTo: `/series/${encodeURIComponent(slug)}`,
        timestamp: Date.now(),
      });
    }
    setConfirmOpen(true);
  }

  async function executePurchase() {
    if (!s || busy) return;
    const seriesRoute = `/series/${s.slug}`;
    trackTelemetryFunnel('series_purchase', 'confirm', seriesRoute, {
      slug: s.slug,
      pricePaise,
      priceCoins,
    });
    setBusy(true);
    try {
      await api<{ enrolled: boolean }>(`/v1/store/series/${encodeURIComponent(slug)}/purchase`, {
        method: 'POST',
        body: { idempotencyKey: newKey(), couponCode: effectiveQuote?.code ?? null },
      });
      trackTelemetryFunnel('series_purchase', 'purchased', seriesRoute, {
        slug: s.slug,
        pricePaise,
        priceCoins,
      });
      setConfirmOpen(false);
      setUnlockedOpen(true);
      refreshAll();
    } catch (e) {
      setConfirmOpen(false);
      purchaseError(e, {
        kind: 'series',
        slugOrId: s.slug,
        titleEn: s.titleEn,
        titleHi: s.titleHi,
        verifiedPriceCoins: priceCoins,
      });
    } finally {
      setBusy(false);
    }
  }

  async function toggleBookmark() {
    if (bookmarkBusy || !s) return;
    setBookmarkBusy(true);
    try {
      await api<{ bookmarked: boolean }>(`/v1/store/series/${encodeURIComponent(slug)}/bookmark`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: ['series', slug] });
      await qc.invalidateQueries({ queryKey: ['store-marketplace'] });
      await qc.invalidateQueries({ queryKey: ['store-browse'] });
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof ApiError ? e.message : String(e));
    } finally {
      setBookmarkBusy(false);
    }
  }

  async function handleSubmitReview() {
    if (reviewBusy) return;
    setReviewBusy(true);
    setReviewMsg(null);
    try {
      await api(`/v1/store/series/${encodeURIComponent(slug)}/reviews`, {
        method: 'POST',
        body: {
          rating: reviewRating,
          title: reviewTitle.trim() || undefined,
          comment: reviewComment.trim() || undefined,
        },
      });
      setReviewMsg(t('store.reviewSaved'));
      await qc.invalidateQueries({ queryKey: ['series', slug] });
      await qc.invalidateQueries({ queryKey: ['store-marketplace'] });
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof ApiError ? e.message : String(e));
    } finally {
      setReviewBusy(false);
    }
  }

  const jumpToTests = () => {
    setUnlockedOpen(false);
    scrollRef.current?.scrollTo({ y: Math.max(0, testsYRef.current - 12), animated: true });
  };

  return (
    <Screen>
      <View style={styles.headerRow}>
        <PetAnchor id="series.back">
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/store'))}
            style={({ pressed }) => [styles.headerBack, { opacity: pressed ? 0.65 : 1 }]}
            accessibilityRole="button"
            accessibilityLabel={t('common.back')}
          >
            <Ionicons name="chevron-back" size={22} color={palette.ink} />
          </Pressable>
        </PetAnchor>
        <PetAnchor id="series.overview" route={`/series/${slug ?? ''}`} label={title} style={styles.headerTitle}>
          <AppText variant="section" accessibilityRole="header" numberOfLines={1} style={styles.headerTitleText}>{title}</AppText>
        </PetAnchor>
        <View style={styles.headerActions}>
          <PetHelpButton />
          <PetAnchor id="series.bookmark">
            <Pressable
              onPress={toggleBookmark}
              disabled={bookmarkBusy}
              accessibilityRole="button"
              accessibilityLabel={s.bookmarked ? t('store.removeSaved') : t('store.saveSeries')}
              accessibilityState={{ selected: !!s.bookmarked }}
              testID="series-detail-bookmark"
              style={[styles.headerBookmarkBtn, s.bookmarked && styles.headerBookmarkBtnActive]}
            >
              <Ionicons
                name={s.bookmarked ? 'bookmark' : 'bookmark-outline'}
                size={18}
                color={s.bookmarked ? '#92400E' : '#374151'}
              />
            </Pressable>
          </PetAnchor>
        </View>
      </View>

      <ScrollView
        ref={bindScrollRef}
        onScroll={onPetScroll}
        scrollEventThrottle={32}
        contentContainerStyle={{ paddingBottom: s.enrolled ? 40 : 124 + insets.bottom }}
        keyboardShouldPersistTaps="handled"
      >
        <PetAnchor id="series.hero">
          <View style={styles.hero}>
            <View style={styles.heroTopBadges}>
              {s.enrolled && <Pill label={t('store.enrolled')} color={palette.green} icon="checkmark" />}
              {s.exam && (
                <Pill label={L(s.exam.nameEn, s.exam.nameHi) || s.exam.nameEn} color="#FEF3C7" textColor="#92400E" />
              )}
              {ratingValid && (
                <Pill
                  label={`${s.rating!.toFixed(1)} (${s.reviewCount})`}
                  color="#FFFFFF"
                  textColor="#92400E"
                  icon="star"
                />
              )}
            </View>

            <AppText variant="page" color="#FFFFFF" numberOfLines={2}>
              {title}
            </AppText>

            <AppText size={13} color="rgba(255,255,255,0.86)">
              {[
                t('store.tests', { count: s.tests.length }),
                t('store.validity', { days: s.validityDays }),
                s.enrolledCount ? t('store.studentsEnrolled', { count: s.enrolledCount }) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </AppText>

            {!s.enrolled && freeSamplesCount > 0 && (
              <Pressable onPress={jumpToTests} accessibilityRole="button" style={styles.sampleJump}>
                <Ionicons name="play-circle-outline" size={16} color="#FCD34D" />
                <AppText size={13} weight="bold" color="#FCD34D">
                  {t('store.tryFreeSample')} ({t('store.freeSamplesCount', { count: freeSamplesCount })})
                </AppText>
              </Pressable>
            )}
          </View>
        </PetAnchor>

        <View style={styles.body}>
          {!s.enrolled && liveEvent && eventAccent && (
            <PetAnchor id="series.discount">
              <View
                style={[styles.eventBannerCard, { borderColor: eventHexTint(eventAccent, 0.36) }]}
                testID="series-discount-event-card"
              >
                <View style={[styles.eventAccentBar, { backgroundColor: eventAccent }]} />
                <View style={styles.eventBannerBody}>
                  <View style={styles.eventBannerTop}>
                    <View style={styles.eventBadgesWrap}>
                      <View
                        style={[
                          styles.eventBadgePill,
                          {
                            backgroundColor: eventHexTint(eventAccent, 0.14),
                            borderColor: eventHexTint(eventAccent, 0.3),
                          },
                        ]}
                      >
                        <Ionicons name="flash" size={11} color="#92400E" />
                        <AppText size={10} weight="extrabold" color="#92400E" numberOfLines={1}>
                          {eventBadge || t('store.limitedTimeBadge')}
                        </AppText>
                      </View>
                      {eventDiscountLabel && (
                        <View style={styles.eventDiscountPill}>
                          <AppText size={11} weight="extrabold" color="#FFFFFF" numeric numberOfLines={1}>
                            {eventDiscountLabel}
                          </AppText>
                        </View>
                      )}
                    </View>
                    <EventCountdownChip endsAt={liveEvent.endsAt} accentColor={eventAccent} />
                  </View>

                  <AppText size={15} weight="extrabold" color="#111827">
                    {L(liveEvent.titleEn, liveEvent.titleHi) || liveEvent.titleEn}
                  </AppText>

                  {L(liveEvent.subtitleEn ?? undefined, liveEvent.subtitleHi ?? undefined) ? (
                    <AppText size={13} color="#4B5563">
                      {L(liveEvent.subtitleEn ?? undefined, liveEvent.subtitleHi ?? undefined)}
                    </AppText>
                  ) : null}

                  {hasEventSavings && (
                    <View style={styles.eventSavingsRow}>
                      <View style={styles.eventPriceCompare}>
                        <AppText size={12} color="#6B7280" numeric style={styles.strikeText}>
                          {coinPrice(s.basePricePaise!)}
                        </AppText>
                        <Ionicons name="arrow-forward" size={12} color="#6B7280" />
                        <AppText size={13} weight="extrabold" color="#047857" numeric>
                          {s.pricePaise > 0 ? coinPrice(s.pricePaise) : t('common.free')}
                        </AppText>
                      </View>
                      <AppText size={12} weight="bold" color="#047857" numeric>
                        {t('store.eventSavingsCallout', { savings: coinPrice(eventSavingsPaise) })}
                      </AppText>
                    </View>
                  )}

                  {!liveEvent.stackWithCoupon && (
                    <AppText size={11} weight="medium" color="#92400E">
                      {t('store.eventNonStackableShort')}
                    </AppText>
                  )}
                </View>
              </View>
            </PetAnchor>
          )}

          {s.enrolled && s.enrolledUntil && (
            <PetAnchor id="series.status">
              <View style={styles.enrolledNote}>
                <Ionicons name="checkmark-circle" size={18} color="#047857" />
                <AppText size={13} color="#047857" weight="semibold">
                  {t('store.enrolledUntil', { date: formatDateTime(s.enrolledUntil, language) })}
                </AppText>
              </View>
            </PetAnchor>
          )}

          {desc ? (
            <PetAnchor id="series.description">
              <AppText variant="body" color="#4B5563">
                {desc}
              </AppText>
            </PetAnchor>
          ) : null}

          {s.features.length > 0 && (
            <PetAnchor id="series.features">
              <View style={styles.card}>
                <AppText variant="section">{t('store.highlights')}</AppText>
                {s.features.map((h, i) => (
                  <View key={i} style={styles.row}>
                    <Ionicons name="checkmark-circle" size={18} color={palette.green} />
                    <AppText size={14} style={{ flex: 1 }}>
                      {L(h.en, h.hi ?? undefined) || h.en}
                    </AppText>
                  </View>
                ))}
              </View>
            </PetAnchor>
          )}

          {!s.enrolled && s.pricePaise > 0 && (
            <PetAnchor id="series.coupon">
              <View style={styles.card}>
                <AppText weight="bold" size={14} color="#111827">
                  {t('store.coupon')}
                </AppText>

                {couponBlockedByEvent ? (
                  <View style={styles.couponBlockedNotice} testID="series-coupon-blocked-notice">
                    <Ionicons name="information-circle-outline" size={17} color="#92400E" />
                    <AppText size={13} weight="medium" color="#92400E" style={{ flex: 1 }}>
                      {t('store.eventNoCouponStackNotice')}
                    </AppText>
                  </View>
                ) : (
                  <>
                    <View style={styles.couponRow}>
                      <TextInput
                        value={effectiveCouponCode}
                        onChangeText={setCoupon}
                        placeholder={t('store.coupon')}
                        placeholderTextColor="#9CA3AF"
                        accessibilityLabel={t('store.coupon')}
                        autoCapitalize="characters"
                        style={[styles.couponInput, { fontFamily: font('semibold') }]}
                      />
                      <Pressable
                        onPress={() => void applyCoupon()}
                        disabled={!effectiveCouponCode.trim()}
                        accessibilityRole="button"
                        accessibilityState={{ disabled: !effectiveCouponCode.trim() }}
                        style={styles.couponApply}
                      >
                        <AppText weight="bold" size={14} color={effectiveCouponCode.trim() ? '#92400E' : '#6B7280'}>
                          {t('store.apply')}
                        </AppText>
                      </Pressable>
                    </View>

                    {s.availableCoupons && s.availableCoupons.length > 0 && (
                      <View style={styles.couponChipsRow}>
                        {s.availableCoupons.map((c) => (
                          <Pressable
                            key={c.code}
                            onPress={() => void applyCoupon(c.code)}
                            accessibilityRole="button"
                            style={styles.couponAvailChip}
                          >
                            <Ionicons name="pricetag-outline" size={13} color="#92400E" />
                            <AppText size={12} weight="bold" color="#92400E">
                              {c.code}
                              {c.percentOff ? ` (${t('store.savePercent', { pct: c.percentOff })})` : ''}
                            </AppText>
                          </Pressable>
                        ))}
                      </View>
                    )}

                    {effectiveQuote && effectiveQuote.discountPaise > 0 && (
                      <AppText size={13} color="#047857" weight="semibold">
                        {t('store.couponSaved', { amount: coinPrice(effectiveQuote.discountPaise) })}
                      </AppText>
                    )}
                    {couponErr ? <AppText size={12} color="#B91C1C">{couponErr}</AppText> : null}
                  </>
                )}
              </View>
            </PetAnchor>
          )}

          <View
            onLayout={(e) => {
              testsYRef.current = e.nativeEvent.layout.y;
            }}
          >
            <PetAnchor id="series.tests" style={{ gap: 16 }}>
              <AppText variant="section">{t('store.testsInside')}</AppText>
              <View style={styles.testsList}>
                {s.tests.map((test) => (
                  <PetAnchor key={test.id} id={`series.test.${test.id}`}>
                    <TestCard test={test} />
                  </PetAnchor>
                ))}
              </View>
            </PetAnchor>
          </View>

          <PetAnchor id="series.reviews">
            <View style={styles.card} testID="series-reviews-section">
              <View style={styles.reviewsHead}>
                <AppText variant="section">{t('store.studentReviews')}</AppText>
                {ratingValid && (
                  <View style={styles.ratingSummaryPill}>
                    <Ionicons name="star" size={14} color="#D97706" />
                    <AppText size={14} weight="extrabold" color="#111827" numeric>
                      {s.rating!.toFixed(1)}
                    </AppText>
                    <AppText size={12} color="#6B7280" numeric>
                      ({t('store.reviewsCount', { count: s.reviewCount ?? 0 })})
                    </AppText>
                  </View>
                )}
              </View>

              {s.enrolled && (
                <PetAnchor id="series.reviewForm">
                  <View style={styles.reviewComposer} testID="series-review-composer">
                    <AppText weight="bold" size={14} color="#111827">
                      {s.myReview ? t('store.updateReview') : t('store.writeReview')}
                    </AppText>
                    <View style={styles.starsRow}>
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Pressable
                          key={star}
                          onPress={() => setReviewRatingDraft(star)}
                          accessibilityRole="button"
                          accessibilityLabel={`${star} / 5`}
                          style={styles.starBtn}
                        >
                          <Ionicons
                            name={star <= reviewRating ? 'star' : 'star-outline'}
                            size={22}
                            color={star <= reviewRating ? '#F59E0B' : '#9CA3AF'}
                          />
                        </Pressable>
                      ))}
                    </View>
                    <TextInput
                      value={reviewTitle}
                      onChangeText={setReviewTitleDraft}
                      placeholder={t('store.reviewTitlePlaceholder')}
                      placeholderTextColor="#9CA3AF"
                      style={styles.reviewInput}
                    />
                    <TextInput
                      value={reviewComment}
                      onChangeText={setReviewCommentDraft}
                      placeholder={t('store.reviewCommentPlaceholder')}
                      placeholderTextColor="#9CA3AF"
                      multiline
                      numberOfLines={3}
                      style={[styles.reviewInput, styles.reviewTextarea]}
                    />
                    <View style={styles.reviewFooter}>
                      {reviewMsg ? (
                        <AppText size={12} weight="bold" color="#047857">
                          {reviewMsg}
                        </AppText>
                      ) : (
                        <View />
                      )}
                      <Button
                        title={t('store.submitReview')}
                        size="md"
                        loading={reviewBusy}
                        onPress={handleSubmitReview}
                      />
                    </View>
                  </View>
                </PetAnchor>
              )}

              {s.reviews && s.reviews.length > 0 ? (
                <View style={styles.reviewsList}>
                  {s.reviews.map((rev) => (
                    <View key={rev.id} style={styles.reviewItem}>
                      <View style={styles.reviewItemHead}>
                        <AppText size={13} weight="bold" color="#111827">
                          {rev.userName}
                        </AppText>
                        <View style={styles.starsRowCompact}>
                          <Ionicons name="star" size={13} color="#D97706" />
                          <AppText size={12} weight="bold" color="#1F2937" numeric>
                            {rev.rating}
                          </AppText>
                        </View>
                      </View>
                      {rev.title ? (
                        <AppText size={13} weight="semibold" color="#1F2937">
                          {rev.title}
                        </AppText>
                      ) : null}
                      {rev.comment ? (
                        <AppText size={13} color="#4B5563">
                          {rev.comment}
                        </AppText>
                      ) : null}
                    </View>
                  ))}
                </View>
              ) : (
                <AppText size={13} color="#6B7280">
                  {t('store.noReviewsYet')}
                </AppText>
              )}
            </View>
          </PetAnchor>
        </View>
      </ScrollView>

      {!s.enrolled && (
        <PetAnchor id="series.purchase">
          <View style={[styles.footer, { paddingBottom: 16 + insets.bottom }]}>
            <View>
              <View style={styles.footerPriceRow}>
                {pricePaise > 0 && <CoinIcon size={18} />}
                <AppText weight="extrabold" size={20} color="#111827" numeric>
                  {pricePaise > 0 ? coinPrice(pricePaise) : t('common.free')}
                </AppText>
              </View>
              <View style={styles.footerStrikeRow}>
                {footerStrikeCoins > priceCoins && footerStrikePaise !== null && (
                  <AppText size={12} color="#6B7280" numeric style={styles.strikeText}>
                    {coinPrice(footerStrikePaise)}
                  </AppText>
                )}
                {liveEvent && (eventBadge || eventDiscountLabel) && (
                  <AppText size={11} weight="bold" color="#92400E">
                    {eventDiscountLabel || eventBadge}
                  </AppText>
                )}
              </View>
            </View>
            <PetAnchor id="series.buyButton" style={{ flex: 1 }}>
              <Button
                title={pricePaise > 0 ? t('store.buy', { price: coinPrice(pricePaise) }) : t('store.unlockFree')}
                onPress={handleBuyTap}
                loading={busy}
                style={{ width: '100%' }}
              />
            </PetAnchor>
          </View>
        </PetAnchor>
      )}

      <Modal visible={confirmOpen} transparent animationType="fade" onRequestClose={() => setConfirmOpen(false)}>
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setConfirmOpen(false)}
            accessibilityRole="button"
            accessibilityLabel={t('common.close')}
          />
          {confirmOpen && (
            <PetAnchor id="series.checkoutModal" style={styles.modalCard}>
              <View testID="series-purchase-modal" style={{ gap: 14 }}>
                <View style={styles.modalHeader}>
                  <AppText variant="section">{t('store.confirmPurchaseTitle')}</AppText>
                  <Pressable onPress={() => setConfirmOpen(false)} accessibilityRole="button" accessibilityLabel={t('common.close')}>
                    <Ionicons name="close" size={22} color="#4B5563" />
                  </Pressable>
                </View>

                <AppText size={14} weight="semibold" color="#1F2937">
                  {title}
                </AppText>

                <View style={styles.summaryTable}>
                  {hasEventSavings && mrpCoins > baseCoins && (
                    <View style={styles.summaryRow}>
                      <AppText size={13} color="#6B7280">
                        {t('store.originalMrp')}
                      </AppText>
                      <AppText size={13} color="#9CA3AF" numeric style={styles.strikeText}>
                        {fmtCoins(mrpCoins)} {coinName}
                      </AppText>
                    </View>
                  )}

                  {hasEventSavings && eventSavingsCoins > 0 ? (
                    <>
                      <View style={styles.summaryRow}>
                        <AppText size={13} color="#6B7280">
                          {t('store.originalPrice')}
                        </AppText>
                        <AppText size={13} color="#6B7280" numeric style={styles.strikeText}>
                          {fmtCoins(baseCoins)} {coinName}
                        </AppText>
                      </View>
                      <View style={styles.summaryRow}>
                        <AppText size={13} color="#047857" weight="semibold">
                          {eventBadge ? `${t('store.eventDiscountLabel')} (${eventBadge})` : t('store.eventDiscountLabel')}
                        </AppText>
                        <AppText size={13} weight="bold" color="#047857" numeric>
                          −{fmtCoins(eventSavingsCoins)} {coinName}
                        </AppText>
                      </View>
                    </>
                  ) : listSavingsCoins > 0 ? (
                    <>
                      <View style={styles.summaryRow}>
                        <AppText size={13} color="#6B7280">
                          {t('store.originalPrice')}
                        </AppText>
                        <AppText size={13} color="#6B7280" numeric style={styles.strikeText}>
                          {fmtCoins(mrpCoins)} {coinName}
                        </AppText>
                      </View>
                      <View style={styles.summaryRow}>
                        <AppText size={13} color="#047857" weight="semibold">
                          {t('store.seriesSavingsLabel')}
                        </AppText>
                        <AppText size={13} weight="bold" color="#047857" numeric>
                          −{fmtCoins(listSavingsCoins)} {coinName}
                        </AppText>
                      </View>
                    </>
                  ) : null}

                  {effectiveQuote && couponSavingsCoins > 0 && (
                    <View style={styles.summaryRow}>
                      <AppText size={13} color="#047857" weight="semibold">
                        {t('store.couponDiscountLabel', { code: effectiveQuote.code })}
                      </AppText>
                      <AppText size={13} weight="bold" color="#047857" numeric>
                        −{fmtCoins(couponSavingsCoins)} {coinName}
                      </AppText>
                    </View>
                  )}

                  <View style={styles.summaryRow}>
                    <AppText size={13} color="#6B7280" weight={hasEventSavings || listSavingsCoins > 0 || couponSavingsCoins > 0 ? 'bold' : 'regular'}>
                      {hasEventSavings || listSavingsCoins > 0 || couponSavingsCoins > 0 ? t('store.finalPrice') : t('store.itemCost')}
                    </AppText>
                    <View style={styles.summaryCoinVal}>
                      <CoinIcon size={15} />
                      <AppText size={14} weight="extrabold" color="#111827" numeric>
                        {fmtCoins(priceCoins)} {coinName}
                      </AppText>
                    </View>
                  </View>
                  <View style={styles.summaryRow}>
                    <AppText size={13} color="#6B7280">
                      {t('store.yourBalance')}
                    </AppText>
                    <AppText size={14} weight="bold" color="#111827" numeric>
                      {fmtCoins(walletCoins)} {coinName}
                    </AppText>
                  </View>
                  <View style={[styles.summaryRow, styles.summaryDivider]}>
                    <AppText size={13} weight="bold" color="#111827">
                      {t('store.balanceAfter')}
                    </AppText>
                    <AppText size={14} weight="extrabold" color={hasEnoughCoins ? '#047857' : '#B91C1C'} numeric>
                      {hasEnoughCoins ? `${fmtCoins(balanceAfter)} ${coinName}` : `-${fmtCoins(shortfallCoins)} ${coinName}`}
                    </AppText>
                  </View>
                </View>

                {!hasEnoughCoins && (
                  <View style={styles.shortfallBanner}>
                    <Ionicons name="alert-circle-outline" size={18} color="#B45309" />
                    <AppText size={13} color="#92400E" style={{ flex: 1 }}>
                      {t('store.needMoreCoins', { shortfall: `${fmtCoins(shortfallCoins)} ${coinName}` })}
                    </AppText>
                  </View>
                )}

                <View style={styles.modalActions}>
                  <Button title={t('common.cancel')} variant="secondary" onPress={() => setConfirmOpen(false)} style={{ flex: 1 }} />
                  {hasEnoughCoins ? (
                    <Button
                      title={t('store.confirmPayBtn', { price: coinPrice(pricePaise) })}
                      loading={busy}
                      onPress={executePurchase}
                      style={{ flex: 1 }}
                    />
                  ) : (
                    <Button
                      title={t('wallet.topUp')}
                      onPress={() => {
                        setConfirmOpen(false);
                        router.push({ pathname: '/wallet/topup', params: { returnTo: `/series/${encodeURIComponent(slug)}` } });
                      }}
                      style={{ flex: 1 }}
                    />
                  )}
                </View>
              </View>
            </PetAnchor>
          )}
        </View>
      </Modal>

      <Modal visible={unlockedOpen} transparent animationType="fade" onRequestClose={() => setUnlockedOpen(false)}>
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setUnlockedOpen(false)}
            accessibilityRole="button"
            accessibilityLabel={t('common.close')}
          />
          <View style={styles.modalCard} testID="series-unlocked-modal">
            <View style={styles.successIcon}>
              <Ionicons name="checkmark-circle" size={44} color="#047857" />
            </View>
            <AppText variant="section" style={{ textAlign: 'center' }}>
              {t('store.unlockedTitle')}
            </AppText>
            <AppText size={14} color="#4B5563" style={{ textAlign: 'center' }}>
              {t('store.unlockedBody')}
            </AppText>
            <Button title={t('store.continuePractice')} onPress={jumpToTests} />
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'nowrap', gap: 10, paddingHorizontal: 16, paddingVertical: 10 },
  headerBack: { width: MIN_TOUCH_TARGET, height: MIN_TOUCH_TARGET, borderRadius: 14, backgroundColor: '#F6F7F9', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  headerTitle: { flex: 1, minWidth: 0 },
  headerTitleText: { flexShrink: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 },
  headerBookmarkBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBookmarkBtnActive: {
    backgroundColor: '#FEF3C7',
    borderColor: palette.amber,
  },
  hero: {
    backgroundColor: '#1E293B',
    padding: 20,
    gap: 10,
  },
  heroTopBadges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  sampleJump: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingVertical: 4,
  },
  body: {
    padding: 20,
    gap: 16,
  },
  eventBannerCard: {
    backgroundColor: '#FFFDF9',
    borderRadius: radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  eventAccentBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 4,
  },
  eventBannerBody: {
    paddingLeft: 16,
    paddingRight: 14,
    paddingVertical: 12,
    gap: 7,
  },
  eventBannerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  eventBadgesWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  eventBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  eventDiscountPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: '#111827',
  },
  eventSavingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
  eventPriceCompare: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  strikeText: {
    textDecorationLine: 'line-through',
  },
  couponBlockedNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: radius.md,
    padding: 12,
  },
  enrolledNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 16,
    gap: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  couponRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  couponInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#F9FAFB',
    paddingHorizontal: 14,
    fontSize: 15,
    color: '#111827',
  },
  couponApply: {
    minHeight: 46,
    paddingHorizontal: 18,
    borderRadius: radius.md,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  couponChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  couponAvailChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  testsList: {
    gap: 12,
  },
  reviewsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  ratingSummaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFBEB',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  reviewComposer: {
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    gap: 10,
  },
  starsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  starBtn: {
    padding: 4,
  },
  reviewInput: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: radius.md,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: '#111827',
  },
  reviewTextarea: {
    minHeight: 74,
    textAlignVertical: 'top',
  },
  reviewFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  reviewsList: {
    gap: 10,
  },
  reviewItem: {
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
    gap: 4,
  },
  reviewItemHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  starsRowCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  footerPriceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  footerStrikeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: '#FFFFFF',
    borderRadius: radius.xl,
    padding: 20,
    gap: 14,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryTable: {
    backgroundColor: '#F9FAFB',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 12,
    gap: 8,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryCoinVal: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  summaryDivider: {
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
  },
  shortfallBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderColor: semanticColor.focus,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: 10,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  successIcon: {
    alignItems: 'center',
  },
});
