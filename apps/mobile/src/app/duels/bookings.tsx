import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { duelSocket } from '../../lib/duelSocket';
import { MyBookingsSection } from '../../components/compete/MyBookingsSection';
import { AppText, ErrorState, Loading, MIN_TOUCH_TARGET, Screen } from '../../components/ui';
import { fetchMyStakeBookings } from '../../lib/stakeApi';
import { formatScheduleStamp } from '../../lib/stakeBookingStore';
import { PetAnchor } from '../../pet/anchors';
import { PetHelpButton, usePetPage } from '../../pet/PetProvider';
import { usePetScrollContainer } from '../../pet/scroll';
import { arenaLight, obsidian, radius } from '../../theme/tokens';

export default function StakeBookingsHistoryScreen() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language?.startsWith('hi') ? 'hi' : 'en';
  const [tab, setTab] = useState<'active' | 'history'>('active');
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('stake-bookings', 0);
  usePetPage({ route: '/duels/bookings', pageKey: 'stake_bookings', scrollKey: 'stake-bookings' });

  const q = useQuery({
    queryKey: ['stake', 'bookings'],
    queryFn: fetchMyStakeBookings,
    staleTime: 15_000,
    refetchInterval: () => (duelSocket().connected ? 60_000 : 25_000),
  });

  const active = q.data?.active ?? [];
  const history = q.data?.history ?? [];

  return (
    <Screen theme={arenaLight} style={{ backgroundColor: obsidian.bg }}>
      <View style={styles.obsidianTop}>
        <View style={styles.headerInner}>
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/arena?tab=stake_duel' as never))}
            accessibilityRole="button"
            accessibilityLabel={t('common.back')}
            style={({ pressed }) => [styles.backCircle, pressed && { opacity: 0.78 }]}
          >
            <Ionicons name="arrow-back" size={20} color={obsidian.text} />
          </Pressable>
          <PetAnchor id="bookings.overview" route="/duels/bookings" style={{ flex: 1, minWidth: 0 }}>
            <AppText variant="page" weight="extrabold" size={20} color={obsidian.text} numberOfLines={1}>
              {t('stake.bookingHistoryTitle')}
            </AppText>
          </PetAnchor>
          <PetHelpButton dark />
        </View>
      </View>

      <View style={styles.sheet}>
        <View style={styles.sheetInner}>
          <View style={styles.tabRow} accessibilityRole="tablist">
            <Pressable
              onPress={() => setTab('active')}
              style={[styles.tabBtn, tab === 'active' && styles.tabActive]}
              accessibilityRole="tab"
              aria-selected={tab === 'active'}
            >
              <AppText weight="bold" size={14} color={tab === 'active' ? obsidian.text : arenaLight.text}>
                {t('stake.activeBookingsTab')} ({active.length})
              </AppText>
            </Pressable>
            <Pressable
              onPress={() => setTab('history')}
              style={[styles.tabBtn, tab === 'history' && styles.tabActive]}
              accessibilityRole="tab"
              aria-selected={tab === 'history'}
            >
              <AppText weight="bold" size={14} color={tab === 'history' ? obsidian.text : arenaLight.text}>
                {t('stake.pastBookingsTab')} ({history.length})
              </AppText>
            </Pressable>
          </View>

          {q.isLoading && !q.data ? (
            <Loading theme={arenaLight} />
          ) : q.error && !q.data ? (
            <ErrorState theme={arenaLight} error={q.error} onRetry={q.refetch} />
          ) : (
            <ScrollView
              ref={bindScrollRef}
              onScroll={onPetScroll}
              scrollEventThrottle={16}
              refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={q.refetch} tintColor={obsidian.bg} />}
              contentContainerStyle={styles.scrollContent}
            >
              <PetAnchor id="bookings.list" route="/duels/bookings" funnel="stake" style={{ gap: 12 }}>
              {tab === 'active' ? (
                active.length > 0 ? (
                  <MyBookingsSection bookings={active} variant="light" maxItems={50} onChanged={() => void q.refetch()} />
                ) : (
                  <View style={styles.emptyBox}>
                    <Ionicons name="calendar-outline" size={30} color={arenaLight.textFaint} />
                    <AppText weight="extrabold" size={16} color={arenaLight.text}>
                      {t('stake.noBookingsTitle')}
                    </AppText>
                    <AppText size={13} color={arenaLight.textMuted} style={{ textAlign: 'center' }}>
                      {t('stake.noBookingsBody')}
                    </AppText>
                    <Pressable
                      onPress={() => router.replace('/arena?tab=stake_duel' as never)}
                      style={styles.browseBtn}
                      accessibilityRole="button"
                    >
                      <AppText weight="extrabold" size={14} color={obsidian.text}>
                        {t('stake.exploreRooms')}
                      </AppText>
                    </Pressable>
                  </View>
                )
              ) : history.length === 0 ? (
                <View style={styles.emptyBox}>
                  <AppText weight="bold" size={15} color={arenaLight.textMuted}>
                    {t('stake.noBookingsTitle')}
                  </AppText>
                </View>
              ) : (
                <View style={styles.list}>
                  {history.map((b) => {
                    const catTitle = locale === 'hi' && b.categoryTitleHi ? b.categoryTitleHi : b.categoryTitleEn;
                    return (
                      <View key={`${b.bookingId}:${b.roomId}`} style={styles.histCard}>
                        <View style={styles.histTop}>
                          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                            <AppText weight="bold" size={15} color={arenaLight.text} numberOfLines={1}>
                              {catTitle}
                            </AppText>
                            <AppText size={12} color={arenaLight.textMuted}>
                              {b.roomTitle} · {b.formatKey.replace('vs', 'v')} · Team {b.side} Seat {b.slotNumber}
                            </AppText>
                          </View>
                          <AppText
                            weight="extrabold"
                            size={12}
                            color={b.won === true ? '#047857' : b.refundStatus === 'REFUNDED' ? '#B45309' : arenaLight.textMuted}
                          >
                            {b.won === true
                              ? `Won +${b.perPlayerPrizeCoins} coins`
                              : b.won === false
                                ? 'Completed'
                                : t(`stake.lifecycle.${b.lifecycleState}`)}
                          </AppText>
                        </View>
                        <AppText numeric size={12} color={arenaLight.textFaint}>
                          Entry: {b.entryCoins} coins · {b.settledAt ? formatScheduleStamp(b.settledAt, locale) : formatScheduleStamp(b.bookedAt, locale)}
                        </AppText>
                        <View style={styles.histActions}>
                          {b.canViewResult && b.duelId && (
                            <Pressable
                              onPress={() => router.push(`/duels/result/${b.duelId}` as never)}
                              style={[styles.histBtn, { backgroundColor: obsidian.bg }]}
                              accessibilityRole="button"
                            >
                              <AppText weight="bold" size={13} color={obsidian.text}>
                                {t('stake.viewResult')}
                              </AppText>
                            </Pressable>
                          )}
                          <Pressable
                            onPress={() =>
                              router.push(`/duels/stake/${encodeURIComponent(b.categoryId)}?format=${b.formatKey}&room=${encodeURIComponent(b.roomId)}` as never)
                            }
                            style={styles.histBtn}
                            accessibilityRole="button"
                          >
                            <AppText weight="bold" size={13} color={arenaLight.text}>
                              {t('stake.viewRoom')}
                            </AppText>
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
              </PetAnchor>
            </ScrollView>
          )}
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  obsidianTop: {
    backgroundColor: obsidian.bg,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 32,
  },
  headerInner: {
    width: '100%',
    maxWidth: 920,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: obsidian.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheet: {
    flex: 1,
    backgroundColor: arenaLight.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    marginTop: -18,
    paddingTop: 18,
    paddingHorizontal: 16,
  },
  sheetInner: {
    flex: 1,
    width: '100%',
    maxWidth: 920,
    alignSelf: 'center',
  },
  tabRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  tabBtn: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: 12,
    backgroundColor: arenaLight.surface,
    borderWidth: 1,
    borderColor: arenaLight.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabActive: {
    backgroundColor: obsidian.bg,
    borderColor: obsidian.bg,
  },
  scrollContent: {
    paddingBottom: 60,
  },
  list: { gap: 10 },
  emptyBox: {
    backgroundColor: arenaLight.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 28,
    alignItems: 'center',
    gap: 10,
  },
  browseBtn: {
    marginTop: 6,
    backgroundColor: obsidian.bg,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  histCard: {
    backgroundColor: arenaLight.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 16,
    gap: 6,
  },
  histTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  histActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  histBtn: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: arenaLight.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
