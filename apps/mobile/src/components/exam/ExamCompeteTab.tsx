import { Ionicons } from '@expo/vector-icons';
import type { ExamHubDto } from '@testwise/shared';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { useServerNow } from '../../lib/stakeBookingStore';
import { PetAnchor } from '../../pet/anchors';
import { arenaLight, obsidian, radius } from '../../theme/tokens';
import { TournamentCard } from '../TournamentCard';
import { CategoryCard } from '../compete/CategoryCard';
import { AppText, Button, StateView } from '../ui';

export function ExamCompeteTab({ hub }: { hub: ExamHubDto }) {
  const { t } = useTranslation();
  const { tournaments, stakeCategories, quizBattleEnabled, quizBattleMinQuestions } = hub.competitions;
  const nowMs = useServerNow(stakeCategories.length > 0, 1000);
  const nothingEnabled =
    !quizBattleEnabled && tournaments.length === 0 && stakeCategories.length === 0;

  if (nothingEnabled) {
    return (
      <PetAnchor id="examHub.compete" funnel="compete">
        <StateView
          theme={arenaLight}
          icon="trophy-outline"
          title={t('examHub.competeEmpty')}
          body={t('examHub.competeEmptyBody')}
          action={t('tabs.arena')}
          onAction={() => router.push({ pathname: '/arena', params: { exam: hub.exam.id } })}
        />
      </PetAnchor>
    );
  }

  return (
    <PetAnchor id="examHub.compete" funnel="compete" style={styles.root}>
      {/* Quiz Battle Launcher */}
      {quizBattleEnabled && (
        <View style={styles.battleBanner}>
          <View style={styles.battleIcon}>
            <Ionicons name="sparkles" size={22} color={obsidian.accent} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <AppText weight="extrabold" size={15.5} color={obsidian.text}>
              {t('compete.modes.quiz_battle')}
            </AppText>
            <AppText size={12.5} color={obsidian.textMuted}>
              {t('examHub.quizBattleDesc', { count: quizBattleMinQuestions })}
            </AppText>
          </View>
          <Button
            title={t('compete.findBattle')}
            size="md"
            onPress={() =>
              router.push({ pathname: '/arena', params: { tab: 'quiz_battle', exam: hub.exam.id } })
            }
          />
        </View>
      )}

      {/* Test Wars */}
      <View style={styles.section}>
        <View style={styles.secHead}>
          <AppText weight="extrabold" size={16} color={arenaLight.text}>
            {t('compete.modes.test_wars')}
          </AppText>
          <Pressable
            onPress={() =>
              router.push({ pathname: '/arena', params: { tab: 'test_wars', exam: hub.exam.id } })
            }
            accessibilityRole="button"
            style={styles.linkBtn}
          >
            <AppText weight="bold" size={13} color="#92400E">
              {t('common.seeAll')} ›
            </AppText>
          </Pressable>
        </View>
        {tournaments.length > 0 ? (
          <View style={styles.grid}>
            {tournaments.map((item) => (
              <View key={item.id} style={styles.cell}>
                <TournamentCard t={item} />
              </View>
            ))}
          </View>
        ) : (
          <View style={styles.emptyCard}>
            <AppText size={13} color={arenaLight.textMuted}>
              {t('home.noTournaments')}
            </AppText>
          </View>
        )}
      </View>

      {/* Stake Duels */}
      {stakeCategories.length > 0 && (
        <View style={styles.section}>
          <View style={styles.secHead}>
            <AppText weight="extrabold" size={16} color={arenaLight.text}>
              {t('compete.modes.stake_duel')}
            </AppText>
            <Pressable
              onPress={() =>
                router.push({ pathname: '/arena', params: { tab: 'stake_duel', exam: hub.exam.id } })
              }
              accessibilityRole="button"
              style={styles.linkBtn}
            >
              <AppText weight="bold" size={13} color="#92400E">
                {t('common.seeAll')} ›
              </AppText>
            </Pressable>
          </View>
          <View style={styles.grid}>
            {stakeCategories.map((cat) => (
              <View key={cat.id} style={styles.cell}>
                <CategoryCard
                  category={cat}
                  nowMs={nowMs}
                  onOpen={(c) => router.push(`/duels/stake/${encodeURIComponent(c.id)}` as never)}
                />
              </View>
            ))}
          </View>
        </View>
      )}
    </PetAnchor>
  );
}

const styles = StyleSheet.create({
  root: { gap: 18 },
  battleBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
    padding: 16,
    borderRadius: radius.md,
    backgroundColor: obsidian.bg,
  },
  battleIcon: {
    width: 44,
    height: 44,
    borderRadius: 13,
    backgroundColor: obsidian.surface,
    borderWidth: 1,
    borderColor: obsidian.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: { gap: 10 },
  secHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  linkBtn: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  cell: {
    width: '48.8%',
    minWidth: 270,
    flexGrow: 1,
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 16,
  },
});
