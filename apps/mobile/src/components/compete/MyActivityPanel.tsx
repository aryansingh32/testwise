import { Ionicons } from '@expo/vector-icons';
import type { CompeteActivityDto, DuelHistoryDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { PetAnchor } from '../../pet/anchors';
import { api } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { arenaLight, obsidian, palette, radius } from '../../theme/tokens';
import { AppText, Chip, Loading } from '../ui';

interface MyActivityPanelProps {
  activity?: CompeteActivityDto;
  onHistoryModalChange?: (open: boolean) => void;
}

export function MyActivityPanel({ activity, onHistoryModalChange }: MyActivityPanelProps) {
  const { t } = useTranslation();
  const L = useLocalized();
  const [historyModal, setHistoryModal] = useState(false);
  const setHistoryOpen = (v: boolean) => {
    setHistoryModal(v);
    onHistoryModalChange?.(v);
  };
  const [modeFilter, setModeFilter] = useState<string | null>(null);

  const fullHistQ = useQuery({
    queryKey: ['compete-full-history', modeFilter],
    queryFn: () =>
      api<DuelHistoryDto[]>(`/v1/compete/history?pageSize=40${modeFilter ? `&mode=${modeFilter}` : ''}`),
    enabled: historyModal,
  });

  const hasActive = Boolean(
    activity?.activeDuel ||
      activity?.activePaidRoom ||
      (activity?.pendingChallenges?.length ?? 0) > 0 ||
      (activity?.upcomingRegisteredTournaments?.length ?? 0) > 0,
  );
  const recent = activity?.recentResults ?? [];

  return (
    <PetAnchor id="compete.my_activity" route="/arena" label={t('compete.activity.title')}>
      <PetAnchor id="duel.recent" route="/arena" subTab="quiz_battle" label={t('compete.activity.title')}>
      <View style={styles.card}>
        <View style={styles.header}>
          <AppText variant="card" color={arenaLight.text}>{t('compete.activity.title')}</AppText>
          {recent.length > 0 && (
            <Pressable
              onPress={() => setHistoryOpen(true)}
              accessibilityRole="button"
              hitSlop={6}
              style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}
            >
              <AppText size={12} weight="bold" color="#B45309">{t('compete.activity.viewAll')} ›</AppText>
            </Pressable>
          )}
        </View>

        {hasActive && (
          <View style={{ gap: 8 }}>
            {activity?.activeDuel && (
              <Pressable
                onPress={() => router.push({ pathname: '/duels/play', params: { duelId: activity.activeDuel!.id } })}
                style={styles.activeTile}
                accessibilityRole="button"
              >
                <Ionicons name="flash" size={16} color="#FFFFFF" />
                <View style={{ flex: 1 }}>
                  <AppText weight="extrabold" size={13} color="#FFFFFF">
                    {t('compete.resumeBattle')} · {activity.activeDuel.opponentName}
                  </AppText>
                  <AppText size={11} color="#CBD5E1">
                    {activity.activeDuel.subjectNameEn || activity.activeDuel.examNameEn || t('compete.modes.quiz_battle')}
                  </AppText>
                </View>
                <Ionicons name="arrow-forward" size={16} color="#FFFFFF" />
              </Pressable>
            )}

            {activity?.activePaidRoom && (
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/duels/play',
                    params: { paid: '1', room: activity.activePaidRoom!.roomId },
                  })
                }
                style={styles.activeTile}
                accessibilityRole="button"
              >
                <Ionicons name="shield-checkmark" size={16} color="#FFFFFF" />
                <AppText weight="extrabold" size={13} color="#FFFFFF" style={{ flex: 1 }}>
                  {t('coinDuels.inRoom')}: {activity.activePaidRoom.titleEn}
                </AppText>
                <Ionicons name="arrow-forward" size={16} color="#FFFFFF" />
              </Pressable>
            )}

            {activity?.upcomingRegisteredTournaments?.map((tr) => (
              <Pressable
                key={tr.id}
                onPress={() => router.push({ pathname: '/tournament/[slug]', params: { slug: tr.slug } })}
                style={styles.regTile}
                accessibilityRole="button"
              >
                <Ionicons name="trophy" size={15} color="#B45309" />
                <AppText weight="bold" size={13} color={arenaLight.text} numberOfLines={1} style={{ flex: 1 }}>
                  {L(tr.titleEn, tr.titleHi)}
                </AppText>
                <AppText size={11} weight="semibold" color="#047857">{tr.status === 'LIVE' ? t('compete.joinNow') : t('compete.registered')}</AppText>
              </Pressable>
            ))}
          </View>
        )}

        {!recent.length ? (
          <AppText size={12} muted theme={arenaLight}>{t('compete.activity.noActivity')}</AppText>
        ) : (
          <View style={{ gap: 6 }}>
            {recent.map((r) => (
              <ResultRow key={r.id} r={r} />
            ))}
          </View>
        )}
      </View>

      <Modal visible={historyModal} transparent animationType="slide" onRequestClose={() => setHistoryOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <AppText variant="section" color={arenaLight.text}>{t('compete.activity.recentResults')}</AppText>
              <Pressable onPress={() => setHistoryOpen(false)} style={styles.closeBtn} accessibilityRole="button">
                <Ionicons name="close" size={20} color={arenaLight.text} />
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 8, gap: 8 }}>
              {[
                { key: null, label: t('compete.activity.allFilter') },
                { key: 'RANKED', label: t('compete.modes.quiz_battle') },
                { key: 'FRIEND', label: t('duels.challenge') },
                { key: 'PAID', label: t('compete.modes.stake_duel') },
              ].map((m) => (
                <Chip key={m.label} theme={arenaLight} label={m.label} active={modeFilter === m.key} onPress={() => setModeFilter(m.key)} />
              ))}
            </ScrollView>
            <ScrollView contentContainerStyle={{ padding: 16, gap: 8 }}>
              {fullHistQ.isLoading ? (
                <Loading theme={arenaLight} />
              ) : (
                (fullHistQ.data ?? []).map((r) => <ResultRow key={r.id} r={r} onAfterNav={() => setHistoryModal(false)} />)
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
      </PetAnchor>
    </PetAnchor>
  );
}

function ResultRow({ r, onAfterNav }: { r: DuelHistoryDto; onAfterNav?: () => void }) {
  const { t } = useTranslation();
  const color = r.outcome === 'WIN' ? '#047857' : r.outcome === 'LOSS' ? '#B91C1C' : '#64748B';
  const label = r.outcome === 'WIN' ? t('duels.win') : r.outcome === 'LOSS' ? t('duels.loss') : r.outcome === 'DRAW' ? t('duels.draw') : t('duels.abandoned');

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        onAfterNav?.();
        router.push(`/duels/result/${r.id}` as never);
      }}
      style={({ pressed }) => [styles.resRow, pressed && { opacity: 0.78 }]}
    >
      <View style={[styles.dot, { backgroundColor: color }]} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <AppText weight="bold" size={13} color={arenaLight.text} numberOfLines={1}>
          {r.opponentName} · {r.yourScore}-{r.opponentScore}
        </AppText>
        <AppText size={11} color={arenaLight.textFaint} numberOfLines={1}>
          {[r.subjectNameEn || r.examNameEn, r.topicNameEn, r.isGhost ? 'Replay' : r.isPaid ? 'Stake Duel' : null]
            .filter(Boolean)
            .join(' · ') || label}
        </AppText>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <AppText numeric weight="bold" size={12} color={color}>
          {r.ratingChange !== 0 ? `${r.ratingChange > 0 ? '+' : ''}${r.ratingChange}` : label}
        </AppText>
        <AppText size={11} color={arenaLight.textFaint}>{t('compete.activity.reviewDetails')}</AppText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: arenaLight.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 15,
    gap: 12,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  activeTile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radius.sm,
    backgroundColor: obsidian.bg,
  },
  regTile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: radius.sm,
    backgroundColor: arenaLight.surfaceAlt,
  },
  resRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: arenaLight.border,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  backdrop: { flex: 1, backgroundColor: 'rgba(17,19,23,0.6)', justifyContent: 'center', alignItems: 'center', padding: 16 },
  sheet: { width: '100%', maxWidth: 620, maxHeight: '85%', backgroundColor: '#FFFFFF', borderRadius: radius.lg, borderWidth: 1, borderColor: arenaLight.border, overflow: 'hidden' },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: arenaLight.border },
  closeBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: arenaLight.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
});
