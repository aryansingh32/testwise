import { Ionicons } from '@expo/vector-icons';
import type { CompeteDailyChallengeDto } from '@testwise/shared';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { PetAnchor } from '../../pet/anchors';
import { useLocalized } from '../../lib/format';
import { palette, radius } from '../../theme/tokens';
import { AppText, arena } from '../ui';

interface DailyChallengeCardProps {
  challenge: CompeteDailyChallengeDto;
  onPlay: (c: CompeteDailyChallengeDto) => void;
}

export function DailyChallengeCard({ challenge, onPlay }: DailyChallengeCardProps) {
  const { t } = useTranslation();
  const L = useLocalized();
  const pct = challenge.targetCount > 0 ? Math.min(100, Math.round((challenge.completedCount / challenge.targetCount) * 100)) : 0;

  return (
    <PetAnchor id="compete.daily_challenge" route="/arena" label={t('compete.dailyChallenge.title')}>
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <View style={styles.badge}>
            <Ionicons name={challenge.completed ? 'checkmark-circle' : 'flame'} size={14} color={challenge.completed ? palette.green : palette.amber} />
            <AppText weight="bold" size={11} color={challenge.completed ? '#6EE7B7' : palette.amber}>
              {t('compete.dailyChallenge.title')}
            </AppText>
          </View>
          <View style={styles.xpPill}>
            <AppText numeric weight="extrabold" size={11} color="#FFFFFF">
              +{challenge.rewardXp} XP
            </AppText>
          </View>
        </View>

        <AppText weight="bold" size={15} color="#FFFFFF" style={{ marginTop: 8 }}>
          {L(challenge.titleEn, challenge.titleHi)}
        </AppText>
        {(challenge.descriptionEn || challenge.descriptionHi) && (
          <AppText size={12} color="rgba(255,255,255,0.68)" style={{ marginTop: 2 }}>
            {L(challenge.descriptionEn, challenge.descriptionHi)}
          </AppText>
        )}

        <View style={styles.bar}>
          <View style={[styles.barFill, { width: `${Math.max(pct, challenge.completedCount > 0 ? 8 : 0)}%` }]} />
        </View>

        <View style={styles.footer}>
          <AppText numeric size={12} color="rgba(255,255,255,0.72)">
            {challenge.completed
              ? t('compete.dailyChallenge.completed')
              : t('compete.dailyChallenge.progress', { done: challenge.completedCount, total: challenge.targetCount })}
          </AppText>
          {!challenge.completed && (
            <Pressable
              accessibilityRole="button"
              onPress={() => onPlay(challenge)}
              style={({ pressed }) => [styles.ctaBtn, pressed && { opacity: 0.85 }]}
            >
              <AppText weight="bold" size={12} color={palette.ink}>
                {t('compete.dailyChallenge.playCta')}
              </AppText>
              <Ionicons name="arrow-forward" size={13} color={palette.ink} />
            </Pressable>
          )}
        </View>
      </View>
    </PetAnchor>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: arena.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arena.border,
    padding: 15,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  xpPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: 'rgba(245,158,11,0.16)' },
  bar: { height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.1)', overflow: 'hidden', marginTop: 10 },
  barFill: { height: '100%', backgroundColor: palette.green },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  ctaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: palette.amber,
  },
});
