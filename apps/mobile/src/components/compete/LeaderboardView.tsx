import { Ionicons } from '@expo/vector-icons';
import type { CompeteLeaderboardResponseDto, CompeteTaxonomyAvailabilityDto, CompeteTaxonomyPreferenceDto } from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { PetAnchor } from '../../pet/anchors';
import { api } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { resolveTierInk, resolveUserTier } from '../../lib/progression';
import { useSession } from '../../lib/session';
import { arenaLight, obsidian, radius } from '../../theme/tokens';
import { AppText, Avatar, Chip, ErrorState, Loading, StateView } from '../ui';

type Category = 'overall' | 'exam' | 'subject' | 'weekly' | 'seasonal' | 'friends' | 'institution';

interface LeaderboardViewProps {
  prefs: CompeteTaxonomyPreferenceDto;
  availability?: CompeteTaxonomyAvailabilityDto;
}

export function LeaderboardView({ prefs, availability }: LeaderboardViewProps) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config, language } = useSession();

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
              theme={arenaLight}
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
              theme={arenaLight}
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
          <Ionicons name="time-outline" size={13} color={arenaLight.textFaint} />
          <AppText size={11} color={arenaLight.textMuted}>
            {t('compete.leaderboard.resetsIn', { date: new Date(data.resetAt).toLocaleDateString() })}
          </AppText>
        </View>
      )}

      {lbQ.isLoading ? (
        <View style={styles.pad}><Loading theme={arenaLight} /></View>
      ) : lbQ.error ? (
        <View style={styles.pad}><ErrorState theme={arenaLight} error={lbQ.error} onRetry={lbQ.refetch} /></View>
      ) : !data?.items?.length ? (
        <View style={styles.pad}>
          <StateView theme={arenaLight} icon="podium-outline" title={t('arena.leaguesBody')} />
        </View>
      ) : (
        <PetAnchor id="league.leaderboard" route="/arena" subTab="leaderboard">
          <View style={styles.listCard}>
            {data.items.map((row) => {
              const resolved = resolveUserTier(row.rating, config, row.rank);
              const displayTier =
                row.displayTier || (language === 'HI' ? resolved.displayLabelHi : resolved.displayLabel);
              const tierInk = resolveTierInk(row.tierColor || resolved.color, false);
              return (
                <View key={row.userId} style={[styles.row, row.isMe && styles.rowMe]}>
                  <View style={[styles.rankPill, row.rank <= 3 && { backgroundColor: row.rank === 1 ? obsidian.bg : row.rank === 2 ? '#E2E8F0' : '#FEF3C7' }]}>
                    <AppText numeric weight="extrabold" size={12} color={row.rank === 1 ? '#FFFFFF' : arenaLight.text}>
                      #{row.rank}
                    </AppText>
                  </View>
                  <Avatar name={row.name} uri={row.avatarUrl} borderColor={row.frameColor} size={38} />
                  <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                    <View style={styles.nameRow}>
                      <AppText weight="bold" size={14} color={arenaLight.text} numberOfLines={1} style={{ flexShrink: 1 }}>
                        {row.name}
                      </AppText>
                      {row.level != null && (
                        <View style={styles.levelBadge}>
                          <AppText numeric size={10.5} weight="extrabold" color={obsidian.bg}>
                            {t('home.hero.levelPrefix', { level: row.level })}
                          </AppText>
                        </View>
                      )}
                      {row.titleEn && (
                        <View style={styles.titleBadge}>
                          <AppText size={10.5} weight="bold" color="#92400E">
                            {L(row.titleEn, row.titleHi ?? null)}
                          </AppText>
                        </View>
                      )}
                    </View>
                    <View style={styles.metaLine}>
                      <View style={[styles.tierDot, { backgroundColor: tierInk }]} />
                      <AppText size={11.5} weight="bold" color={tierInk}>
                        {displayTier}
                      </AppText>
                      <AppText size={11.5} color={arenaLight.textMuted}>
                        · {row.wins}W{row.isProvisional ? ` · ${t('compete.provisionalBadge')}` : ''}
                      </AppText>
                    </View>
                  </View>
                  <AppText numeric weight="extrabold" size={15} color={arenaLight.text}>
                    {row.rating}
                  </AppText>
                </View>
              );
            })}

            {data.totalQualified > data.pageSize && (
              <View style={styles.pagination}>
                <Pressable disabled={page <= 1} onPress={() => setPage((p) => Math.max(1, p - 1))} style={[styles.pageBtn, page <= 1 && { opacity: 0.4 }]}>
                  <AppText size={12} weight="bold" color={arenaLight.text}>Prev</AppText>
                </Pressable>
                <AppText numeric size={12} color={arenaLight.textMuted}>
                  {page} / {Math.max(1, Math.ceil(data.totalQualified / data.pageSize))}
                </AppText>
                <Pressable
                  disabled={page * data.pageSize >= data.totalQualified}
                  onPress={() => setPage((p) => p + 1)}
                  style={[styles.pageBtn, page * data.pageSize >= data.totalQualified && { opacity: 0.4 }]}
                >
                  <AppText size={12} weight="bold" color={arenaLight.text}>Next</AppText>
                </Pressable>
              </View>
            )}
          </View>
        </PetAnchor>
      )}

      {me && (() => {
        const resolvedMe = resolveUserTier(me.rating, config, me.qualified ? me.rank : null);
        const meDisplayTier =
          me.displayTier || (language === 'HI' ? resolvedMe.displayLabelHi : resolvedMe.displayLabel);
        return (
          <View style={[styles.meBar, !me.qualified && styles.meBarUnqual]}>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText size={11} weight="bold" color="#B45309">{t('compete.leaderboard.yourRank')}</AppText>
              <AppText size={13} weight="bold" color={arenaLight.text}>
                {me.qualified
                  ? `#${me.rank} · ${me.name} · ${meDisplayTier}${me.level != null ? ` · ${t('home.hero.levelPrefix', { level: me.level })}` : ''}`
                  : t('compete.leaderboard.minMatchesHint', { n: me.matchesNeeded || data?.qualificationMinMatches || 1 })}
              </AppText>
            </View>
            <AppText numeric weight="extrabold" size={18} color={arenaLight.text}>{me.rating}</AppText>
          </View>
        );
      })()}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  pad: {},
  catRow: { gap: 8 },
  metaStrip: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  listCard: {
    backgroundColor: arenaLight.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: arenaLight.border,
  },
  rowMe: { backgroundColor: '#FFFBEB' },
  rankPill: {
    width: 34,
    height: 28,
    borderRadius: 8,
    backgroundColor: arenaLight.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBadge: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, backgroundColor: '#FEF3C7' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  levelBadge: { paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: 6, backgroundColor: '#E8E5DC' },
  metaLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  tierDot: { width: 7, height: 7, borderRadius: 3.5 },
  pagination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12 },
  pageBtn: { minHeight: 42, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 8, backgroundColor: arenaLight.surfaceAlt },
  meBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 14,
    borderRadius: radius.md,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  meBarUnqual: { borderColor: arenaLight.border },
});
