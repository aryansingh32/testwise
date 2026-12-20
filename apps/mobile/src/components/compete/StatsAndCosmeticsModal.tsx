import { Ionicons } from '@expo/vector-icons';
import type { CompeteCosmeticDto, CompeteRatingHistoryPointDto, CompeteWeeklyCrownDto, DuelProfileDto } from '@testwise/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { api } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { palette, radius } from '../../theme/tokens';
import { AppText, ErrorState, Loading, arena } from '../ui';

interface StatsPayload {
  profile: DuelProfileDto;
  ratingHistory: CompeteRatingHistoryPointDto[];
  crowns: Array<{ id: string; weekKey: string; subjectId: string; subjectNameEn: string; titleEn: string; accuracyPct: number; wins: number }>;
  seasons: Array<{ seasonId: string; slug: string; nameEn: string; rating: number; peakRating: number; wins: number; losses: number; draws: number; xpEarned: number; finalRank: number | null }>;
}

interface StatsAndCosmeticsModalProps {
  visible: boolean;
  onClose: () => void;
  cosmetics: CompeteCosmeticDto[];
  crowns: CompeteWeeklyCrownDto[];
}

export function StatsAndCosmeticsModal({ visible, onClose, cosmetics, crowns }: StatsAndCosmeticsModalProps) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config } = useSession();
  const qc = useQueryClient();

  const statsQ = useQuery({
    queryKey: ['compete-stats'],
    queryFn: () => api<StatsPayload>('/v1/compete/stats'),
    enabled: visible,
  });

  const acquireMut = useMutation({
    mutationFn: (id: string) => api(`/v1/compete/cosmetics/${id}/acquire`, { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['compete-bootstrap'] });
      void qc.invalidateQueries({ queryKey: ['wallet'] });
    },
  });

  const equipMut = useMutation({
    mutationFn: (id: string) => api(`/v1/compete/cosmetics/${id}/equip`, { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['compete-bootstrap'] }),
  });

  const p = statsQ.data?.profile;
  const tiers = config?.['duels.settings']?.tiers ?? [];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <AppText variant="section" color="#FFFFFF">{t('compete.stats.title')}</AppText>
            <Pressable onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel={t('common.close')}>
              <Ionicons name="close" size={20} color="#FFFFFF" />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={{ padding: 18, gap: 18 }}>
            {statsQ.isLoading ? (
              <Loading theme={arena} />
            ) : statsQ.error ? (
              <ErrorState theme={arena} error={statsQ.error} onRetry={statsQ.refetch} />
            ) : p ? (
              <>
                <View style={styles.summaryCard}>
                  <View style={{ flex: 1 }}>
                    <AppText size={12} color="rgba(255,255,255,0.65)">{t('compete.stats.overallRating')}</AppText>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 4 }}>
                      <AppText numeric weight="extrabold" size={32} color="#FFFFFF">{p.rating}</AppText>
                      <AppText
                        size={12}
                        color={p.tier.color.toLowerCase() === '#b45309' ? '#FDBA74' : p.tier.color}
                        weight="bold"
                      >
                        {L(p.tier.displayLabel || p.tier.name, p.tier.displayLabelHi || p.tier.nameHi)}
                      </AppText>
                    </View>
                    <AppText size={12} color="rgba(255,255,255,0.6)" style={{ marginTop: 2 }}>
                      {t('duels.record', { w: p.wins, l: p.losses, d: p.draws })} · {t('compete.stats.highest', { rating: p.highestRating ?? p.rating })}
                    </AppText>
                  </View>
                  {p.rank && (
                    <View style={styles.rankBadge}>
                      <AppText numeric weight="extrabold" size={16} color={palette.ink}>#{p.rank}</AppText>
                    </View>
                  )}
                </View>

                {tiers.length > 0 && (
                  <View style={{ gap: 8 }}>
                    <AppText size={13} weight="bold" color="#CBD5E1">{t('duels.leagues')}</AppText>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                      {tiers.map((tier) => {
                        const active = p.tier.name === tier.name;
                        return (
                          <View key={tier.name} style={[styles.tierPill, active && { borderColor: tier.color, backgroundColor: 'rgba(255,255,255,0.1)' }]}>
                            <View style={[styles.dot, { backgroundColor: tier.color }]} />
                            <AppText weight="bold" size={12} color="#FFFFFF">{L(tier.name, tier.nameHi)}</AppText>
                            <AppText numeric size={11} color="rgba(255,255,255,0.6)">{tier.minRating}+</AppText>
                          </View>
                        );
                      })}
                    </ScrollView>
                  </View>
                )}

                <View style={{ gap: 8 }}>
                  <AppText size={13} weight="bold" color="#CBD5E1">{t('compete.stats.subjectRatings')}</AppText>
                  {!p.subjectRatings?.length ? (
                    <AppText size={12} muted theme={arena}>{t('compete.stats.noSubjectRatings')}</AppText>
                  ) : (
                    p.subjectRatings.map((sr) => (
                      <View key={sr.subjectId} style={styles.subjectRow}>
                        <View style={{ flex: 1 }}>
                          <AppText weight="bold" size={14} color="#FFFFFF">{L(sr.subjectNameEn, sr.subjectNameHi)}</AppText>
                          <AppText size={11} color="rgba(255,255,255,0.6)">
                            {sr.tierName} · {sr.wins}W {sr.losses}L {sr.draws}D{sr.isProvisional ? ` · ${t('compete.provisionalBadge')}` : ''}
                          </AppText>
                        </View>
                        <AppText numeric weight="extrabold" size={18} color={palette.amber}>{sr.rating}</AppText>
                      </View>
                    ))
                  )}
                </View>

                {(statsQ.data?.crowns.length || crowns.length) > 0 && (
                  <View style={{ gap: 8 }}>
                    <AppText size={13} weight="bold" color="#CBD5E1">{t('compete.stats.crowns')}</AppText>
                    {(statsQ.data?.crowns.length ? statsQ.data.crowns : crowns).map((c) => (
                      <View key={c.id} style={styles.subjectRow}>
                        <Ionicons name="trophy" size={16} color={palette.amber} />
                        <AppText size={13} color="#FFFFFF" style={{ flex: 1 }}>{c.subjectNameEn} · {c.titleEn}</AppText>
                        <AppText numeric size={12} color="#6EE7B7">{c.accuracyPct}%</AppText>
                      </View>
                    ))}
                  </View>
                )}

                {statsQ.data?.ratingHistory && statsQ.data.ratingHistory.length > 0 && (
                  <View style={{ gap: 8 }}>
                    <AppText size={13} weight="bold" color="#CBD5E1">{t('compete.stats.ratingHistory')}</AppText>
                    {statsQ.data.ratingHistory.slice(0, 8).map((rh) => (
                      <View key={rh.id} style={styles.histRow}>
                        <AppText size={12} color="#E2E8F0" style={{ flex: 1 }}>
                          {rh.subjectNameEn ? `${rh.subjectNameEn}` : t('compete.stats.overallRating')} ({rh.reason})
                        </AppText>
                        <AppText numeric size={12} weight="bold" color={rh.delta >= 0 ? palette.green : palette.red}>
                          {rh.delta >= 0 ? '+' : ''}{rh.delta} → {rh.ratingAfter}
                        </AppText>
                      </View>
                    ))}
                  </View>
                )}

                {cosmetics.length > 0 && (
                  <View style={{ gap: 8 }}>
                    <AppText size={13} weight="bold" color="#CBD5E1">{t('compete.stats.cosmetics')}</AppText>
                    {cosmetics.map((cos) => (
                      <View key={cos.id} style={styles.subjectRow}>
                        <View style={[styles.swatch, { backgroundColor: cos.previewColor || palette.amber }]} />
                        <View style={{ flex: 1 }}>
                          <AppText weight="bold" size={13} color="#FFFFFF">{L(cos.titleEn, cos.titleHi)}</AppText>
                          <AppText size={11} color="rgba(255,255,255,0.6)">{cos.category}</AppText>
                        </View>
                        {cos.equipped ? (
                          <View style={styles.eqBadge}><AppText weight="bold" size={11} color={palette.ink}>{t('compete.stats.equipped')}</AppText></View>
                        ) : cos.owned ? (
                          <Pressable onPress={() => equipMut.mutate(cos.id)} style={styles.cosBtn}>
                            <AppText weight="bold" size={11} color="#FFFFFF">{t('compete.stats.equip')}</AppText>
                          </Pressable>
                        ) : (
                          <Pressable onPress={() => acquireMut.mutate(cos.id)} style={[styles.cosBtn, { backgroundColor: palette.amber }]}>
                            <AppText weight="bold" size={11} color={palette.ink}>{t('compete.stats.unlockCoins', { coins: cos.priceCoins })}</AppText>
                          </Pressable>
                        )}
                      </View>
                    ))}
                  </View>
                )}
              </>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(2,6,23,0.8)', justifyContent: 'center', alignItems: 'center', padding: 16 },
  sheet: { width: '100%', maxWidth: 620, maxHeight: '88%', backgroundColor: '#0A132C', borderRadius: radius.lg, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: arena.border },
  closeBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  summaryCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: arena.surface, padding: 16, borderRadius: radius.md, borderWidth: 1, borderColor: arena.border },
  rankBadge: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: palette.amber },
  tierPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 8, borderRadius: radius.sm, backgroundColor: arena.surface, borderWidth: 1, borderColor: arena.border },
  dot: { width: 8, height: 8, borderRadius: 4 },
  subjectRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: arena.surface, padding: 12, borderRadius: radius.sm, borderWidth: 1, borderColor: arena.border },
  histRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: arena.border },
  swatch: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#FFFFFF' },
  eqBadge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: palette.green },
  cosBtn: { minHeight: 40, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 8, backgroundColor: arena.surfaceAlt },
});
