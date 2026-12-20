import { Ionicons } from '@expo/vector-icons';
import type { CompeteBootstrapDto, CompeteTaxonomyPreferenceDto } from '@testwise/shared';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { PetAnchor } from '../../pet/anchors';
import { useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { arenaLight, obsidian, palette, radius } from '../../theme/tokens';
import { AppText, Button } from '../ui';

interface PlayNowStageProps {
  bootstrap?: CompeteBootstrapDto;
  prefs: CompeteTaxonomyPreferenceDto;
  offline?: boolean;
  onStartBattle: () => void;
  onResumeBattle: () => void;
  onOpenTaxonomy: () => void;
  onApplyBroaderScope: (level: 'topic' | 'chapter' | 'subject' | 'exam', id: string | null) => void;
}

export function PlayNowStage({
  bootstrap,
  prefs,
  offline,
  onStartBattle,
  onResumeBattle,
  onOpenTaxonomy,
  onApplyBroaderScope,
}: PlayNowStageProps) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config } = useSession();

  const avail = bootstrap?.availability;
  const activeDuel = bootstrap?.activity?.activeDuel;
  const eligibility = bootstrap?.eligibility;
  const formatsCfg = config?.['compete.formats'];
  const activeFmt = formatsCfg?.formats?.find((f) => f.key === prefs.format);

  const selectedExam = avail?.exams.find((e) => e.id === prefs.examId);
  const selectedSubject = avail?.subjects.find((s) => s.id === prefs.subjectId);
  const selectedChapter = avail?.chapters.find((c) => c.id === prefs.chapterId);
  const selectedTopic = avail?.topics.find((tp) => tp.id === prefs.topicId);

  const examLabel = selectedExam ? L(selectedExam.nameEn, selectedExam.nameHi) : t('compete.taxonomy.allExams');
  const subjectLabel = selectedSubject ? L(selectedSubject.nameEn, selectedSubject.nameHi) : t('compete.mixedSubjects');
  const scopePath = [
    selectedChapter ? L(selectedChapter.nameEn, selectedChapter.nameHi) : null,
    selectedTopic ? L(selectedTopic.nameEn, selectedTopic.nameHi) : null,
  ]
    .filter(Boolean)
    .join(' › ');

  const qCount = prefs.questionCount || activeFmt?.questionCount || formatsCfg?.defaultQuestionCount || 5;
  const secPerQ = activeFmt?.secondsPerQuestion || 20;
  const estMins = Math.max(1, Math.round((qCount * secPerQ) / 60));

  const quizAllowed = eligibility ? eligibility.quizBattleAllowed : true;
  const poolReady = avail ? avail.ready : true;
  const ctaDisabled = Boolean(offline || (!activeDuel && (!quizAllowed || !poolReady)));

  return (
    <PetAnchor id="compete.play_now" route="/arena" label={t('compete.playNow')}>
      <PetAnchor id="duel.find" route="/arena" subTab="quiz_battle" label={t('compete.playNow')}>
      <View style={styles.stage}>
        <View style={styles.topRow}>
          <View style={styles.eyebrowRow}>
            <View style={styles.liveDot} />
            <AppText weight="extrabold" size={11} color="#B45309" style={{ letterSpacing: 1 }}>
              {t('compete.playNow')}
            </AppText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('compete.taxonomy.title')}
            onPress={onOpenTaxonomy}
            style={({ pressed }) => [styles.formatTag, pressed && { opacity: 0.8 }]}
          >
            <AppText weight="bold" size={11} color={arenaLight.text}>
              {L(activeFmt?.badgeEn, activeFmt?.badgeHi) || t('compete.modes.quiz_battle')}
            </AppText>
            <Ionicons name="options-outline" size={13} color={arenaLight.text} />
          </Pressable>
        </View>

        <View style={{ marginTop: 8, gap: 4 }}>
          <AppText variant="section" size={20} color={arenaLight.text} numberOfLines={2}>
            {examLabel} · {subjectLabel}
          </AppText>
          {scopePath ? (
            <AppText size={13} color={arenaLight.textMuted} numberOfLines={1}>
              {scopePath}
            </AppText>
          ) : null}
          <AppText size={13} color={arenaLight.textMuted}>
            {activeFmt?.ranked !== false
              ? t('compete.freeRankedSubtitle', { count: qCount, mins: estMins })
              : t('compete.freePracticeSubtitle', { count: qCount, mins: estMins })}
          </AppText>
        </View>

        {activeDuel ? (
          <View style={styles.resumeBanner}>
            <Ionicons name="radio-button-on" size={16} color={arenaLight.success} />
            <AppText weight="bold" size={13} color="#065F46" style={{ flex: 1 }}>
              {activeDuel.opponentName} · {activeDuel.subjectNameEn || activeDuel.examNameEn || t('compete.modes.quiz_battle')}
            </AppText>
          </View>
        ) : avail ? (
          avail.ready ? (
            <View style={styles.poolOkRow}>
              <Ionicons name="checkmark-circle" size={14} color={arenaLight.success} />
              <AppText size={12} color="#047857" weight="semibold">
                {t('compete.poolReady', { count: avail.eligibleCount })}
              </AppText>
            </View>
          ) : (
            <View style={styles.shortfallBox}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="alert-circle" size={15} color="#B45309" />
                <AppText size={12} weight="bold" color="#92400E" style={{ flex: 1 }}>
                  {L(avail.shortfallReasonEn, avail.shortfallReasonHi) || t('compete.poolShortfall', { count: avail.eligibleCount })}
                </AppText>
              </View>
              {avail.suggestedBroaderScope && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => onApplyBroaderScope(avail.suggestedBroaderScope!.level, avail.suggestedBroaderScope!.id)}
                  style={styles.broadenChip}
                >
                  <AppText weight="bold" size={12} color="#FFFFFF">
                    {t('compete.broadenTo', {
                      name: L(avail.suggestedBroaderScope.nameEn, avail.suggestedBroaderScope.nameHi),
                      count: avail.suggestedBroaderScope.availableCount,
                    })}
                  </AppText>
                </Pressable>
              )}
            </View>
          )
        ) : null}

        {!quizAllowed && eligibility?.quizBattleReasonEn && !activeDuel && (
          <View style={styles.restrictedBanner}>
            <Ionicons name="lock-closed" size={15} color="#B91C1C" />
            <AppText size={12} color="#991B1B" style={{ flex: 1 }}>
              {L(eligibility.quizBattleReasonEn, eligibility.quizBattleReasonHi)}
            </AppText>
          </View>
        )}

        <View style={{ marginTop: 14 }}>
          {activeDuel ? (
            <Button
              title={t('compete.resumeBattle')}
              icon="play"
              variant="dark"
              size="lg"
              onPress={onResumeBattle}
              disabled={Boolean(offline)}
            />
          ) : (
            <Button
              title={t('compete.findBattle')}
              icon="flash"
              variant="dark"
              size="lg"
              onPress={onStartBattle}
              disabled={ctaDisabled}
            />
          )}
        </View>
      </View>
      </PetAnchor>
    </PetAnchor>
  );
}

const styles = StyleSheet.create({
  stage: {
    backgroundColor: arenaLight.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 18,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: palette.amberDark },
  formatTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: arenaLight.surfaceAlt,
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  poolOkRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  shortfallBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: radius.sm,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    gap: 8,
  },
  broadenChip: {
    alignSelf: 'flex-start',
    backgroundColor: obsidian.bg,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  resumeBanner: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.sm,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  restrictedBanner: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: radius.sm,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
});
