import { Ionicons } from '@expo/vector-icons';
import type { HomeDto } from '@testwise/shared';
import { router } from 'expo-router';
import { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLocalized } from '../../lib/format';
import { resolveTierInk, resolveUserLevel, resolveUserTier } from '../../lib/progression';
import { useSession } from '../../lib/session';
import { PetAnchor } from '../../pet/anchors';
import { arenaLight, obsidian, palette, radius, semanticColor } from '../../theme/tokens';
import { MotionCue } from '../Motion';
import { AppText, Button, MIN_TOUCH_TARGET } from '../ui';
import { ProgressBar } from './ProgressBar';

interface HomeProgressionHeroProps {
  data: HomeDto;
  firstName: string;
  streakDays: number;
  userXp: number;
  containerWidth: number;
}

/**
 * Editorial Daylight Studio + Obsidian Rank Seal unified Home Hero.
 * Consolidates greeting, Career Level XP, IST daily goal, first-time onboarding CTA,
 * continue learning item, and Competitive Arena Rank into one coherent surface.
 */
export const HomeProgressionHero = memo(function HomeProgressionHero({
  data,
  firstName,
  streakDays,
  userXp,
  containerWidth,
}: HomeProgressionHeroProps) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config, language } = useSession();

  const isCompact = containerWidth < 420;
  const isWideSplit = containerWidth >= 560;
  const duelsEnabled = config?.['features.flags']?.duels !== false;
  const crmHome = config?.['crm.copy']?.home;

  const answeredToday = data.learning?.answeredToday ?? 0;
  const dailyGoal = Math.max(1, data.learning?.dailyGoalQuestions ?? 25);
  const testsCompleted = data.learning?.testsCompleted ?? 0;
  const isFirstTime = testsCompleted === 0 && answeredToday === 0;
  const goalDone = answeredToday >= dailyGoal;
  const goalPct = Math.min(100, Math.round((answeredToday / dailyGoal) * 100));

  const level = useMemo(
    () => data.progression?.level ?? resolveUserLevel(Math.max(data.xp, userXp), config),
    [config, data.progression?.level, data.xp, userXp],
  );
  const levelTitle = language === 'HI' ? level.titleHi : level.titleEn;

  const rankState = useMemo(() => {
    const rs = data.progression?.rankSummary;
    if (rs) {
      return {
        displayLabel: language === 'HI' ? rs.displayLabelHi : rs.displayLabel,
        rating: rs.rating,
        tierColor: resolveTierInk(rs.tierColor, true),
        progressPct: rs.progressPct,
        pointsToNext: rs.pointsToNext,
        nextLabel: rs.nextLabel,
        overallRank: rs.overallRank,
        isProvisional: rs.isProvisional,
      };
    }
    const fallback = resolveUserTier(null, config, null);
    return {
      displayLabel: language === 'HI' ? fallback.displayLabelHi : fallback.displayLabel,
      rating: fallback.rating,
      tierColor: resolveTierInk(fallback.color, true),
      progressPct: fallback.progressPct,
      pointsToNext: fallback.pointsToNext,
      nextLabel: language === 'HI' ? fallback.nextLabelHi : fallback.nextLabel,
      overallRank: null,
      isProvisional: true,
    };
  }, [config, data.progression?.rankSummary, language]);

  const followedExam = useMemo(() => {
    const ids = new Set(data.userExamIds ?? []);
    return data.exams.find((e) => ids.has(e.id)) ?? null;
  }, [data.exams, data.userExamIds]);

  const continueItem = data.continueLearning[0] ?? null;

  const subtitleText = isFirstTime
    ? t('home.hero.welcomeSubtitle')
    : goalDone
      ? t('home.learning.goalDone')
      : crmHome?.greetingSubtitle && !/pick up where you left off/i.test(crmHome.greetingSubtitle)
        ? crmHome.greetingSubtitle
        : t('home.hero.readySubtitle');

  const greetingFontSize = isCompact
    ? firstName.length > 14
      ? 18
      : 21
    : firstName.length > 14
      ? 21
      : 24;

  const launchFirstDrill = () => {
    if (followedExam) {
      router.push({ pathname: '/exams/[slug]', params: { slug: followedExam.slug, module: 'PRACTICE' } } as never);
    } else {
      router.push('/practice' as never);
    }
  };

  return (
    <PetAnchor id="home.daily_progress" route="/home" style={{ width: '100%' }}>
      <View style={styles.card}>
        <View style={[styles.studioBody, isCompact && styles.studioBodyCompact]}>
          {/* Top greeting & career level badges */}
          <View style={styles.headerRow}>
            <View style={styles.greetCol}>
              <PetAnchor
                id="home.greeting"
                route="/home"
                label={
                  isFirstTime
                    ? t('home.hero.welcomeTitle', { name: firstName })
                    : t('home.hello', { name: firstName })
                }
                style={{ alignSelf: 'flex-start', maxWidth: '100%' }}
              >
                <AppText
                  weight="extrabold"
                  size={greetingFontSize}
                  color={arenaLight.text}
                  numberOfLines={2}
                  accessibilityRole="header"
                >
                  {isFirstTime
                    ? t('home.hero.welcomeTitle', { name: firstName })
                    : t('home.hello', { name: firstName })}
                </AppText>
              </PetAnchor>
              <AppText size={13.5} color={arenaLight.textMuted} numberOfLines={2}>
                {subtitleText}
              </AppText>
            </View>

            <View style={styles.badgeCluster}>
              {streakDays > 0 && (
                <View
                  style={styles.streakBadge}
                  accessibilityLabel={t('home.hero.streakBadge', { days: streakDays })}
                >
                  <Ionicons name="flame" size={14} color="#C2410C" />
                  <AppText numeric weight="extrabold" size={12} color="#9A3412">
                    {t('home.hero.streakBadge', { days: streakDays })}
                  </AppText>
                </View>
              )}
              <PetAnchor id="home.xp" route="/home" label={`${level.xp} XP`}>
                <MotionCue trigger={level.xp}>
                  <View
                    style={styles.levelBadge}
                    accessibilityLabel={`${t('home.hero.levelPrefix', { level: level.level })} ${levelTitle}, ${level.xp} XP`}
                  >
                    <View style={[styles.levelDot, { backgroundColor: level.badgeColor }]} />
                    <AppText numeric weight="extrabold" size={12} color={obsidian.bg} numberOfLines={1}>
                      {t('home.hero.levelPrefix', { level: level.level })} · {levelTitle}
                    </AppText>
                  </View>
                </MotionCue>
              </PetAnchor>
            </View>
          </View>

          {/* Dual progression meters: Daily Goal & Career XP */}
          <View style={[styles.metersWrap, isWideSplit && styles.metersWrapWide]}>
            <View style={styles.meterCol}>
              <View style={styles.meterLabelRow}>
                <AppText weight="bold" size={12.5} color={arenaLight.textMuted}>
                  {t('home.hero.goalLabel')}
                </AppText>
                <View style={styles.meterValueRow}>
                  <AppText
                    numeric
                    weight="extrabold"
                    size={13}
                    color={goalDone ? semanticColor.successText : arenaLight.text}
                  >
                    {t('home.hero.goalRatio', { done: answeredToday, goal: dailyGoal })}
                  </AppText>
                  {goalDone && (
                    <Ionicons name="checkmark-circle" size={14} color={semanticColor.successText} />
                  )}
                </View>
              </View>
              <ProgressBar
                progressPct={goalPct}
                fillColor={goalDone ? palette.green : palette.amber}
                trackColor="#EBE8E0"
                height={7}
                accessibilityLabel={t('home.hero.goalLabel')}
                valueNow={answeredToday}
                valueMax={dailyGoal}
              />
            </View>

            <View style={styles.meterCol}>
              <View style={styles.meterLabelRow}>
                <AppText weight="bold" size={12.5} color={arenaLight.textMuted} numberOfLines={1}>
                  {t('home.hero.xpRemaining', { xp: level.xpRemaining, next: level.level + 1 })}
                </AppText>
                <AppText numeric weight="bold" size={12.5} color={arenaLight.text}>
                  {t('home.hero.xpProgress', { current: level.xpIntoLevel, total: level.xpForNext })}
                </AppText>
              </View>
              <ProgressBar
                progressPct={level.progressPct}
                fillColor={obsidian.bg}
                trackColor="#EBE8E0"
                height={7}
                accessibilityLabel={t('home.hero.xpRemaining', { xp: level.xpRemaining, next: level.level + 1 })}
                valueNow={level.xpIntoLevel}
                valueMax={level.xpForNext}
              />
            </View>
          </View>

          {/* Contextual action row: Continue Learning / First-Timer Step 1 CTA / Quick Practise */}
          {continueItem ? (
            <PetAnchor
              id="home.continue_card"
              route="/home"
              label={L(continueItem.titleEn, continueItem.titleHi) ?? continueItem.titleEn}
              style={{ width: '100%' }}
            >
              <Pressable
                onPress={() =>
                  continueItem.attemptId
                    ? router.push({ pathname: '/exam/[attemptId]', params: { attemptId: continueItem.attemptId } })
                    : router.push({ pathname: '/series/[slug]', params: { slug: continueItem.seriesSlug! } })
                }
                style={({ pressed }) => [styles.continueRow, pressed && { opacity: 0.88 }]}
                accessibilityRole="button"
              >
                <View style={styles.continuePlay}>
                  <Ionicons name="play" size={16} color={obsidian.bg} />
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <AppText weight="bold" size={11.5} color="#92400E" numberOfLines={1}>
                    {t('home.continue')} · {t('home.progress', { done: continueItem.progress, total: continueItem.total })}
                  </AppText>
                  <AppText weight="extrabold" size={14} color={arenaLight.text} numberOfLines={1}>
                    {L(continueItem.titleEn, continueItem.titleHi)}
                  </AppText>
                </View>
                <Ionicons name="chevron-forward" size={17} color={arenaLight.textMuted} />
              </Pressable>
            </PetAnchor>
          ) : isFirstTime ? (
            <PetAnchor id="home.learning_practice" route="/home" label={t('home.hero.firstDrillCta')}>
              <Button
                title={t('home.hero.firstDrillCta')}
                icon="play-circle"
                onPress={launchFirstDrill}
                size="lg"
              />
            </PetAnchor>
          ) : (
            <View style={styles.returningActionRow}>
              <PetAnchor id="home.learning_practice" route="/home" label={t('home.hero.continuePractice')}>
                <Pressable
                  onPress={launchFirstDrill}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.secondaryActionPill, pressed && { opacity: 0.8 }]}
                >
                  <Ionicons name="school-outline" size={16} color={obsidian.bg} />
                  <AppText weight="bold" size={13} color={obsidian.bg}>
                    {followedExam
                      ? `${t('home.hero.continuePractice')} · ${L(followedExam.nameEn, followedExam.nameHi)}`
                      : t('home.hero.continuePractice')}
                  </AppText>
                  <Ionicons name="arrow-forward" size={14} color={obsidian.bg} />
                </Pressable>
              </PetAnchor>
            </View>
          )}
        </View>

        {/* Integrated Obsidian Rank Seal Footer */}
        {duelsEnabled && (
          <Pressable
            onPress={() => router.push('/arena')}
            accessibilityRole="button"
            accessibilityLabel={`${t('home.hero.arenaTrackLabel')}: ${rankState.displayLabel}, ${t('home.hero.rpUnit', { rating: rankState.rating })}`}
            style={({ pressed }) => [
              styles.rankSeal,
              isCompact && styles.rankSealCompact,
              pressed && { opacity: 0.92 },
            ]}
          >
            <View style={[styles.rankEmblem, { backgroundColor: rankState.tierColor + '22', borderColor: rankState.tierColor + '66' }]}>
              <Ionicons name="shield-checkmark" size={18} color={rankState.tierColor} />
            </View>

            <View style={styles.rankInfoCol}>
              <View style={styles.rankTitleRow}>
                <AppText weight="extrabold" size={14} color="#FFFFFF" numberOfLines={1}>
                  {rankState.displayLabel}
                </AppText>
                <AppText numeric weight="extrabold" size={13.5} color={rankState.tierColor}>
                  {t('home.hero.rpUnit', { rating: rankState.rating })}
                </AppText>
                {rankState.overallRank != null ? (
                  <View style={styles.rankNumChip}>
                    <AppText numeric weight="extrabold" size={11} color={obsidian.bg}>
                      #{rankState.overallRank}
                    </AppText>
                  </View>
                ) : rankState.isProvisional ? (
                  <View style={styles.provisionalChip}>
                    <AppText weight="bold" size={10.5} color="#E2E8F0">
                      {t('compete.provisionalBadge')}
                    </AppText>
                  </View>
                ) : null}
              </View>

              <View style={styles.rankBarRow}>
                <View style={{ flex: 1, minWidth: 64 }}>
                  <ProgressBar
                    progressPct={rankState.progressPct}
                    fillColor={rankState.tierColor}
                    trackColor="rgba(255,255,255,0.14)"
                    height={4}
                  />
                </View>
                <AppText numeric size={11.5} color="#CBD5E1" numberOfLines={1}>
                  {rankState.pointsToNext != null && rankState.nextLabel
                    ? t('home.hero.rpToNext', { points: rankState.pointsToNext, next: rankState.nextLabel })
                    : t('home.hero.topDivision')}
                </AppText>
              </View>
            </View>

            <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.72)" />
          </Pressable>
        )}
      </View>
    </PetAnchor>
  );
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: arenaLight.border,
    overflow: 'hidden',
  },
  studioBody: {
    padding: 18,
    gap: 13,
  },
  studioBodyCompact: {
    padding: 14,
    gap: 11,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
  },
  greetCol: {
    flex: 1,
    minWidth: 180,
    gap: 3,
  },
  badgeCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  streakBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    minHeight: 32,
    borderRadius: radius.pill,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  levelBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    minHeight: 32,
    borderRadius: radius.pill,
    backgroundColor: '#F3F1EC',
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  levelDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  metersWrap: {
    gap: 11,
  },
  metersWrapWide: {
    flexDirection: 'row',
    gap: 18,
  },
  meterCol: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  meterLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  meterValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  continueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  continuePlay: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: palette.amber,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  returningActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  secondaryActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 42,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: palette.amber,
  },
  rankSeal: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 58,
    paddingHorizontal: 18,
    paddingVertical: 12,
    backgroundColor: obsidian.bg,
  },
  rankSealCompact: {
    paddingHorizontal: 15,
    paddingVertical: 11,
  },
  rankEmblem: {
    width: 36,
    height: 36,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  rankInfoCol: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  rankTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  rankNumChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: palette.amber,
  },
  provisionalChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  rankBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
