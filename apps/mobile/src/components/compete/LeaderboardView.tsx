import { Ionicons } from '@expo/vector-icons';
import type { CompeteLeaderboardResponseDto, CompeteTaxonomyAvailabilityDto, CompeteTaxonomyPreferenceDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { PetAnchor } from '../../pet/anchors';
import { api } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { palette, radius } from '../../theme/tokens';
import { AppText, Avatar, Chip, ErrorState, Loading, StateView, arena } from '../ui';

type Category = 'overall' | 'exam' | 'subject' | 'weekly' | 'seasonal' | 'friends' | 'institution';

interface LeaderboardViewProps {
  prefs: CompeteTaxonomyPreferenceDto;
  availability?: CompeteTaxonomyAvailabilityDto;
}

export function LeaderboardView({ prefs, availability }: LeaderboardViewProps) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config } = useSession();

  const enabledCategories = (config?.['compete.formats']?.leaderboard?.categoriesEnabled ?? [
    'overall',
    'exam',
    'subject',
    'weekly',
    'seasonal',
    'friends',
  ]) as Category[];

  const [category, setCategory] = useState<Category>('overall');
  const [subjectPick, setSubjectPick] = useState<string | null>(prefs.subjectId ?? null);
  const [page, setPage] = useState(1);

  const effectiveSubjectId = category === 'subject' ? (subjectPick ?? prefs.subjectId ?? availability?.subjects[0]?.id ?? null) : null;
  const effectiveExamId = category === 'exam' ? prefs.examId : null;

  const qs = new URLSearchParams({
    category,
    page: String(page),
    pageSize: '20',
    ...(effectiveExamId ? { examId: effectiveExamId } : {}),
    ...(effectiveSubjectId ? { subjectId: effectiveSubjectId } : {}),
  }).toString();

  const lbQ = useQuery({
    queryKey: ['compete-leaderboard', qs],
    queryFn: () => api<CompeteLeaderboardResponseDto>(`/v1/compete/leaderboard?${qs}`),
    enabled: category !== 'subject' || Boolean(effectiveSubjectId),
  });

  const data = lbQ.data;
  const me = data?.me;

  return (
    <View style={styles.wrap}>
      <PetAnchor id="league.tiers" route="/arena" subTab="leaderboard">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catRow}>
          {enabledCategories.map((c) => (
            <Chip
              key={c}
              theme={arena}
              label={t(`compete.leaderboard.${c}`)}
              active={category === c}
              onPress={() => {
                setCategory(c);
                setPage(1);
              }}
            />
          ))}
        </ScrollView>
      </PetAnchor>

      {category === 'subject' && availability?.subjects && availability.subjects.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catRow}>
          {availability.subjects.map((s) => (
            <Chip
              key={s.id}
              theme={arena}
              label={L(s.nameEn, s.nameHi) ?? s.nameEn}
              active={effectiveSubjectId === s.id}
              onPress={() => {
                setSubjectPick(s.id);
                setPage(1);
              }}
            />
          ))}
        </ScrollView>
      )}

      {data?.resetAt && (
        <View style={styles.metaStrip}>
          <Ionicons name="time-outline" size={13} color={palette.amber} />
          <AppText size={11} color="#E2E8F0">
            {t('compete.leaderboard.resetsIn', { date: new Date(data.resetAt).toLocaleDateString() })}
          </AppText>
        </View>
      )}

      {lbQ.isLoading ? (
        <View style={styles.pad}><Loading theme={arena} /></View>
      ) : lbQ.error ? (
        <View style={styles.pad}><ErrorState theme={arena} error={lbQ.error} onRetry={lbQ.refetch} /></View>
      ) : !data?.items?.length ? (
        <View style={styles.pad}>
          <StateView theme={arena} icon="podium-outline" title={t('arena.leaguesBody')} />
        </View>
      ) : (
        <PetAnchor id="league.leaderboard" route="/arena" subTab="leaderboard">
          <View style={styles.listCard}>
            {data.items.map((row) => (
              <View key={row.userId} style={[styles.row, row.isMe && styles.rowMe]}>
                <View style={[styles.rankPill, row.rank <= 3 && { backgroundColor: row.rank === 1 ? palette.amber : row.rank === 2 ? '#CBD5E1' : '#D97706' }]}>
                  <AppText numeric weight="extrabold" size={12} color={row.rank <= 3 ? palette.ink : '#FFFFFF'}>
                    #{row.rank}
                  </AppText>
                </View>
                <Avatar name={row.name} uri={row.avatarUrl} borderColor={row.frameColor} size={38} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <AppText weight="bold" size={14} color="#FFFFFF" numberOfLines={1}>{row.name}</AppText>
                    {row.titleEn && (
                      <View style={styles.titleBadge}>
                        <AppText size={11} weight="bold" color={palette.amber}>{row.titleEn}</AppText>
                      </View>
                    )}
                  </View>
                  <AppText
                    size={11}
                    color={
                      row.tierColor
                        ? row.tierColor.toLowerCase() === '#b45309'
                          ? '#FDBA74'
                          : row.tierColor
                        : 'rgba(255,255,255,0.72)'
                    }
                  >
                    {row.tier} · {row.wins}W{row.isProvisional ? ` · ${t('compete.provisionalBadge')}` : ''}
                  </AppText>
                </View>
                <AppText numeric weight="extrabold" size={16} color={palette.amber}>{row.rating}</AppText>
              </View>
            ))}

            {data.totalQualified > data.pageSize && (
              <View style={styles.pagination}>
                <Pressable disabled={page <= 1} onPress={() => setPage((p) => Math.max(1, p - 1))} style={[styles.pageBtn, page <= 1 && { opacity: 0.4 }]}>
                  <AppText size={12} weight="bold" color="#FFFFFF">Prev</AppText>
                </Pressable>
                <AppText numeric size={12} color="rgba(255,255,255,0.7)">
                  {page} / {Math.max(1, Math.ceil(data.totalQualified / data.pageSize))}
                </AppText>
                <Pressable
                  disabled={page * data.pageSize >= data.totalQualified}
                  onPress={() => setPage((p) => p + 1)}
                  style={[styles.pageBtn, page * data.pageSize >= data.totalQualified && { opacity: 0.4 }]}
                >
                  <AppText size={12} weight="bold" color="#FFFFFF">Next</AppText>
                </Pressable>
              </View>
            )}
          </View>
        </PetAnchor>
      )}

      {me && (
        <View style={[styles.meBar, !me.qualified && styles.meBarUnqual]}>
          <View style={{ flex: 1 }}>
            <AppText size={11} weight="bold" color={palette.amber}>{t('compete.leaderboard.yourRank')}</AppText>
            <AppText size={13} weight="bold" color="#FFFFFF">
              {me.qualified
                ? `#${me.rank} · ${me.name} · ${me.tier}`
                : t('compete.leaderboard.minMatchesHint', { n: me.matchesNeeded || data?.qualificationMinMatches || 1 })}
            </AppText>
          </View>
          <AppText numeric weight="extrabold" size={18} color={palette.amber}>{me.rating}</AppText>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  pad: {},
  catRow: { gap: 8 },
  metaStrip: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  listCard: {
    backgroundColor: arena.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arena.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: arena.border,
  },
  rowMe: { backgroundColor: 'rgba(245,158,11,0.12)' },
  rankPill: {
    width: 34,
    height: 28,
    borderRadius: 8,
    backgroundColor: arena.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBadge: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, backgroundColor: 'rgba(245,158,11,0.14)' },
  pagination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12 },
  pageBtn: { minHeight: 42, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 8, backgroundColor: arena.surfaceAlt },
  meBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 14,
    borderRadius: radius.md,
    backgroundColor: '#111F42',
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.45)',
  },
  meBarUnqual: { borderColor: arena.border },
});
