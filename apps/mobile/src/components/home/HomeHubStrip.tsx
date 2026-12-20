import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSession } from '../../lib/session';
import { PetAnchor } from '../../pet/anchors';
import { arenaLight, obsidian, radius } from '../../theme/tokens';
import { AppText } from '../ui';

type IconName = keyof typeof Ionicons.glyphMap;

interface HubDestination {
  key: string;
  anchorId: string;
  funnel?: string;
  icon: IconName;
  color: string;
  title: string;
  hint: string;
  badgeCount?: number;
  onPress: () => void;
}

interface HomeHubStripProps {
  mistakesCount?: number;
  containerWidth: number;
}

/**
 * Balanced 3-tile Hub Strip (Practice Hub removed per product direction).
 * Gives instant 1-tap access to Stake Duels / Quiz Battle, Mistakes Notebook, and Test Wars / Store
 * with zero orphan tile on both 390px mobile and desktop.
 */
export const HomeHubStrip = memo(function HomeHubStrip({
  mistakesCount = 0,
  containerWidth,
}: HomeHubStripProps) {
  const { t } = useTranslation();
  const { config } = useSession();
  const flags = config?.['features.flags'];
  const showStakeDuels =
    flags?.duels !== false &&
    config?.['duels.paid']?.enabled &&
    config?.['wallet.settings']?.enabled !== false &&
    config?.['compete.hub']?.modeVisibility.stake_duel !== false;
  const notebookEnabled = config?.['notebook.config']?.enabled !== false;

  const isCompact = containerWidth < 400;

  const destinations = useMemo<HubDestination[]>(() => {
    const items: HubDestination[] = [];

    if (showStakeDuels) {
      items.push({
        key: 'stake',
        anchorId: 'home.stake',
        funnel: 'coin_duel',
        icon: 'flash-outline',
        color: '#B45309',
        title: t('home.hub.stakeTitle'),
        hint: t('home.hub.stakeHint'),
        onPress: () => router.push({ pathname: '/arena', params: { tab: 'stake_duel' } }),
      });
    } else if (flags?.duels !== false) {
      items.push({
        key: 'battle',
        anchorId: 'home.battle',
        funnel: 'quiz_battle',
        icon: 'sparkles-outline',
        color: '#7C3AED',
        title: t('home.hub.battleTitle'),
        hint: t('home.hub.battleHint'),
        onPress: () => router.push({ pathname: '/arena', params: { tab: 'quiz_battle' } }),
      });
    } else if (flags?.store !== false) {
      items.push({
        key: 'store',
        anchorId: 'home.practice',
        funnel: 'series_purchase',
        icon: 'bag-handle-outline',
        color: '#1D4ED8',
        title: t('tabs.store'),
        hint: t('home.hub.seriesHint'),
        onPress: () => router.push('/store'),
      });
    }

    if (notebookEnabled) {
      items.push({
        key: 'mistakes',
        anchorId: 'home.mistakes',
        icon: 'book-outline',
        color: '#047857',
        title: t('home.hub.mistakesTitle'),
        hint:
          mistakesCount > 0
            ? t('home.hub.mistakesHintCount', { count: mistakesCount })
            : t('home.hub.mistakesHintZero'),
        badgeCount: mistakesCount > 0 ? mistakesCount : undefined,
        onPress: () => router.push('/mistakes'),
      });
    } else {
      items.push({
        key: 'results-fallback',
        anchorId: 'home.results',
        icon: 'stats-chart-outline',
        color: '#0369A1',
        title: t('home.hub.resultsTitle'),
        hint: t('home.hub.resultsHint'),
        onPress: () => router.push('/tests'),
      });
    }

    if (flags?.tournaments !== false) {
      items.push({
        key: 'compete',
        anchorId: 'home.contest',
        funnel: 'contest',
        icon: 'trophy-outline',
        color: '#B45309',
        title: t('home.hub.competeTitle'),
        hint: t('home.hub.competeHint'),
        onPress: () => router.push({ pathname: '/arena', params: { tab: 'test_wars' } }),
      });
    } else if (flags?.store !== false) {
      items.push({
        key: 'series',
        anchorId: 'home.practice',
        funnel: 'series_purchase',
        icon: 'bag-handle-outline',
        color: '#0F766E',
        title: t('tabs.store'),
        hint: t('home.hub.seriesHint'),
        onPress: () => router.push('/store'),
      });
    } else {
      items.push({
        key: 'results-last',
        anchorId: 'home.results',
        icon: 'stats-chart-outline',
        color: '#0369A1',
        title: t('home.hub.resultsTitle'),
        hint: t('home.hub.resultsHint'),
        onPress: () => router.push('/tests'),
      });
    }

    return items;
  }, [flags?.duels, flags?.store, flags?.tournaments, mistakesCount, notebookEnabled, showStakeDuels, t]);

  return (
    <PetAnchor id="home.quick_actions" route="/home" style={{ width: '100%' }}>
      <View style={[styles.row, isCompact && styles.rowCompact]}>
        {destinations.map((item) => (
          <PetAnchor
            key={item.key}
            id={item.anchorId}
            route="/home"
            label={item.title}
            funnel={item.funnel}
            style={styles.cell}
          >
            <Pressable
              onPress={item.onPress}
              {...(Platform.OS === 'web' ? ({ dataSet: { stakeTile: 'true' } } as object) : {})}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}. ${item.hint}`}
              style={({ pressed }) => [
                styles.tile,
                isCompact && styles.tileCompact,
                pressed && { opacity: 0.86 },
              ]}
            >
              <View style={styles.tileTop}>
                <View
                  style={[
                    styles.iconWell,
                    isCompact && styles.iconWellCompact,
                    { backgroundColor: item.color + '14', borderColor: item.color + '2E' },
                  ]}
                >
                  <Ionicons name={item.icon} size={isCompact ? 16 : 18} color={item.color} />
                </View>
                {item.badgeCount !== undefined ? (
                  <View style={styles.countBadge}>
                    <AppText numeric weight="extrabold" size={10} color="#FFFFFF">
                      {item.badgeCount > 99 ? '99+' : item.badgeCount}
                    </AppText>
                  </View>
                ) : null}
              </View>
              <View style={styles.textCol}>
                <AppText weight="extrabold" size={isCompact ? 12.5 : 14} color={obsidian.bg} numberOfLines={1}>
                  {item.title}
                </AppText>
                <AppText size={isCompact ? 10.5 : 12} color={arenaLight.textMuted} numberOfLines={2}>
                  {item.hint}
                </AppText>
              </View>
            </Pressable>
          </PetAnchor>
        ))}
      </View>
    </PetAnchor>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
  },
  rowCompact: {
    gap: 8,
  },
  cell: {
    flex: 1,
    minWidth: 0,
  },
  tile: {
    flex: 1,
    minHeight: 84,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: radius.md,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: arenaLight.border,
    justifyContent: 'space-between',
    gap: 8,
  },
  tileCompact: {
    paddingHorizontal: 9,
    paddingVertical: 10,
    minHeight: 84,
    gap: 6,
  },
  tileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  iconWell: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  iconWellCompact: {
    width: 30,
    height: 30,
    borderRadius: 9,
  },
  countBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: '#B45309',
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    gap: 1,
  },
});
