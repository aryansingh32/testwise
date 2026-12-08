import { Ionicons } from '@expo/vector-icons';
import type { AttemptResultDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';
import { DetailState, Header } from '../../components/Header';
import { ReviewItem } from '../../components/ReviewItem';
import { PetHelpButton, usePetPage } from '../../pet/PetProvider';
import { PetAnchor } from '../../pet/anchors';
import { usePetScrollContainer } from '../../pet/scroll';
import { AppText, Button, Card, Screen } from '../../components/ui';
import { api } from '../../lib/api';
import { formatDuration, useLocalized } from '../../lib/format';
import { palette, radius } from '../../theme/tokens';

export default function Result() {
  const { attemptId, reason } = useLocalSearchParams<{ attemptId: string; reason?: string }>();
  const { t } = useTranslation();
  const L = useLocalized();
  const { bindScrollRef, onPetScroll } = usePetScrollContainer('result-detail', 0);
  usePetPage({ route: `/result/${attemptId ?? ''}`, pageKey: 'result_detail', scrollKey: 'result-detail' });
  const { data: r, error, isLoading, refetch } = useQuery({ queryKey: ['result', attemptId], queryFn: () => api<AttemptResultDto>(`/v1/attempts/${attemptId}/result`) });

  if (isLoading || error || !r) return <DetailState title={t('result.title')} fallback="/tests" loading={isLoading} error={error} onRetry={refetch} petAnchorId="results.title" right={<PetHelpButton />} />;
  const pct = r.maxScore ? Math.max(0, Math.round((r.score / r.maxScore) * 100)) : 0;

  return (
    <Screen>
      <Header title={L(r.titleEn, r.titleHi) ?? ''} fallback="/tests" petAnchorId="results.title" right={<PetHelpButton />} />
      <ScrollView ref={bindScrollRef} onScroll={onPetScroll} scrollEventThrottle={32} contentContainerStyle={{ padding: 20, paddingTop: 4, gap: 16, paddingBottom: 40, maxWidth: 760, width: '100%', alignSelf: 'center' }}>
        {!!reason && (
          <PetAnchor id="results.notice">
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 14, borderRadius: 14, backgroundColor: '#FEF3C7' }}>
              <Ionicons name="information-circle" size={22} color="#B45309" />
              <AppText size={13} color="#92400E" style={{ flex: 1 }}>{reason}</AppText>
            </View>
          </PetAnchor>
        )}
        <PetAnchor id="results.score">
        <View style={styles.hero}>
          <View style={styles.ring}>
            <AppText weight="extrabold" size={28} color="#FFFFFF">{r.score}</AppText>
            <AppText size={12} color="rgba(255,255,255,0.7)">/ {r.maxScore}</AppText>
          </View>
          <View style={{ flex: 1, gap: 6 }}>
            <AppText numeric weight="extrabold" size={20} color="#FFFFFF">{t('result.title')} · {pct}%</AppText>
            <AppText size={13} color="rgba(255,255,255,0.75)">{t('result.accuracy')} {r.accuracy}% · {t('result.time')} {formatDuration(r.timeTakenSec)}</AppText>
            {r.xpEarned > 0 && <View style={styles.xp}><Ionicons name="flash" size={12} color={palette.ink} /><AppText weight="extrabold" size={11}>{t('result.xpEarned', { xp: r.xpEarned })}</AppText></View>}
          </View>
        </View>
        </PetAnchor>

        <PetAnchor id="results.stats">
        <View style={styles.stats}>
          {[
            { k: t('result.correct'), v: r.correct, c: palette.green },
            { k: t('result.wrong'), v: r.wrong, c: palette.red },
            { k: t('result.skipped'), v: r.skipped, c: '#6B7280' },
          ].map((s) => (
            <Card key={s.k} style={styles.stat}>
              <AppText weight="extrabold" size={22} color={s.c}>{s.v}</AppText>
              <AppText size={12} muted style={{ textAlign: 'center' }}>{s.k}</AppText>
            </Card>
          ))}
        </View>
        </PetAnchor>

        {r.sections.length > 1 && (
          <PetAnchor id="results.sections">
            <Card style={{ gap: 12 }}>
              <AppText variant="section">{t('result.sections')}</AppText>
              {r.sections.map((s) => (
                <View key={s.sectionId} style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                    <AppText weight="semibold" size={13} style={{ flex: 1 }}>{L(s.titleEn, s.titleHi)}</AppText>
                    <AppText weight="bold" size={13}>{s.score}/{s.maxScore}</AppText>
                  </View>
                  <View style={styles.bar}><View style={[styles.barFill, { width: `${s.maxScore ? Math.max(0, (s.score / s.maxScore) * 100) : 0}%` }]} /></View>
                  <AppText size={11} muted>✓ {s.correct} · ✗ {s.wrong} · – {s.skipped}</AppText>
                </View>
              ))}
            </Card>
          </PetAnchor>
        )}

        {Boolean(r.tournamentSlug) && (
          <PetAnchor id="results.leaderboard">
            <Button title={t('result.leaderboard')} variant="dark" icon="podium-outline" onPress={() => router.push({ pathname: '/tournament/[slug]/results', params: { slug: r.tournamentSlug! } })} />
          </PetAnchor>
        )}

        <PetAnchor id="results.review">
          <AppText variant="section" accessibilityRole="header">{t('result.review')}</AppText>
        </PetAnchor>
        {r.review ? (
          <PetAnchor id="results.reviewItems" style={{ gap: 16 }}>
            {r.review.map((q, i) => <ReviewItem key={q.id} q={q} n={i + 1} />)}
          </PetAnchor>
        ) : (
          <PetAnchor id="results.lockedKey">
            <Card style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <Ionicons name="lock-closed-outline" size={20} color={palette.amber} />
              <AppText size={13} style={{ flex: 1 }}>{L(r.answerKeyMessageEn, r.answerKeyMessageHi)}</AppText>
            </Card>
          </PetAnchor>
        )}
        <PetAnchor id="results.done">
        <Button title={t('result.done')} variant="secondary" onPress={() => router.replace('/tests')} />
        </PetAnchor>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 20, borderRadius: radius.lg, backgroundColor: '#0B1530' },
  ring: { width: 92, height: 92, borderRadius: 46, borderWidth: 4, borderColor: palette.amber, alignItems: 'center', justifyContent: 'center' },
  xp: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', backgroundColor: palette.amber, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  stats: { flexDirection: 'row', gap: 12 },
  stat: { flex: 1, minWidth: 0, alignItems: 'center', paddingHorizontal: 8, paddingVertical: 14 },
  bar: { height: 6, borderRadius: 3, backgroundColor: '#F1F2F4', overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: palette.green },
});
