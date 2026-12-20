import { Ionicons } from '@expo/vector-icons';
import {
  pickLang,
  type CompeteRecommendationDto,
  type ContentBlock,
  type DuelFinishedDto,
  type DuelPlayerDto,
  type DuelResultDetailDto,
  type DuelResultQuestionReviewDto,
  type DuelTeamSize,
  type PaidDuelRoomSummaryDto,
} from '@testwise/shared';

const fmtPts = (n: number) => String(Math.round(n * 100) / 100);
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { PetAnchor } from '../../pet/anchors';
import { Alert } from '../../lib/alert';
import { ApiError, api } from '../../lib/api';
import { useLocalized, useNow } from '../../lib/format';
import { resolveTierInk, resolveUserLevel, resolveUserTier } from '../../lib/progression';
import { useSession } from '../../lib/session';
import { palette, radius, type Theme } from '../../theme/tokens';
import { CoinIcon } from '../CoinIcon';
import { ProgressBar } from '../home/ProgressBar';
import { OptionContentRenderer, QuestionContentRenderer } from '../QuestionContentRenderer';
import { AppText, Avatar, Button, Loading, MIN_TOUCH_TARGET, Pill, arena as arenaTheme } from '../ui';
import { fmtCoins, useCoinName } from '../Wallet';

interface BattleResultViewProps {
  duelId: string;
  initialFinished?: DuelFinishedDto;
  teamSize?: DuelTeamSize;
  yourSide?: 'A' | 'B';
  teams?: PaidDuelRoomSummaryDto['teams'];
  teammates?: DuelPlayerDto[];
  opponents?: DuelPlayerDto[];
  playerScores?: Array<{ pid: string; name: string; side: 'A' | 'B'; score: number; accuracyPct?: number }>;
  theme?: Theme;
  rematchState?: 'idle' | 'waiting' | 'offered' | 'declined';
  offerFrom?: string | null;
  onRequestRematch?: () => void;
  onAcceptRematch?: () => void;
  onDeclineRematch?: () => void;
  onBack?: () => void;
  onReviewVisible?: () => void;
}

export function BattleResultView({
  duelId,
  initialFinished,
  teamSize: propTeamSize,
  yourSide: propYourSide,
  teams,
  teammates: propTeammates,
  opponents: propOpponents,
  playerScores: propPlayerScores,
  theme = arenaTheme,
  rematchState = 'idle',
  offerFrom,
  onRequestRematch,
  onAcceptRematch,
  onDeclineRematch,
  onBack,
  onReviewVisible,
}: BattleResultViewProps) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { user, language, config } = useSession();
  const dark = theme.name === 'arena';
  const coinName = useCoinName();

  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({});
  const [savedMap, setSavedMap] = useState<Record<string, boolean>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [dismissedRecKey, setDismissedRecKey] = useState<string | null>(null);
  const trackedRecImpression = useRef<string | null>(null);
  const qc = useQueryClient();
  const notebookCfg = config?.['notebook.config'];
  const canSaveNotebook = notebookCfg?.enabled !== false && notebookCfg?.allowManualSave !== false;

  const detailQ = useQuery({
    queryKey: ['compete-duel-result', duelId],
    queryFn: () => api<DuelResultDetailDto>(`/v1/compete/duels/${encodeURIComponent(duelId)}/result`),
    enabled: Boolean(duelId),
    retry: 1,
  });

  const detail = detailQ.data;
  const outcome = detail?.outcome ?? initialFinished?.outcome ?? 'DRAW';
  const scores = detail?.scores ?? initialFinished?.scores ?? { you: 0, opponent: 0 };
  const opponent = detail?.opponent ?? initialFinished?.opponent;
  const defaultRating = config?.['duels.settings']?.startingRating ?? 1200;
  const ratingBefore = detail?.ratingBefore ?? initialFinished?.ratingBefore ?? defaultRating;
  const ratingAfter = detail?.ratingAfter ?? initialFinished?.ratingAfter ?? defaultRating;
  const ratingDelta = ratingAfter - ratingBefore;
  const tierBefore = resolveUserTier(ratingBefore, config);
  const tierAfter = resolveUserTier(ratingAfter, config);
  const beforeTierLabel =
    detail?.tierBefore || (language === 'HI' ? tierBefore.displayLabelHi : tierBefore.displayLabel);
  const afterTierLabel =
    detail?.tierAfter || (language === 'HI' ? tierAfter.displayLabelHi : tierAfter.displayLabel);
  const tierChanged = beforeTierLabel !== afterTierLabel;
  const promoted =
    ratingDelta > 0 &&
    (tierAfter.tierIndex > tierBefore.tierIndex ||
      (tierAfter.tierIndex === tierBefore.tierIndex &&
        tierAfter.divisionIndex > tierBefore.divisionIndex) ||
      tierChanged);
  const divisionProgressPct = detail?.divisionProgressPct ?? tierAfter.progressPct;
  const tierColorInk = resolveTierInk(detail?.tierAfterColor ?? tierAfter.color, dark);
  const nextTierLabel = language === 'HI' ? tierAfter.nextLabelHi : tierAfter.nextLabel;
  const demotionProtected = Boolean(detail?.demotionProtected);
  const levelProgress = resolveUserLevel(user?.xp ?? 0, config);
  const levelTitle = language === 'HI' ? levelProgress.titleHi : levelProgress.titleEn;
  const subjectRatingBefore = detail?.subjectRatingBefore ?? initialFinished?.subjectRatingBefore ?? null;
  const subjectRatingAfter = detail?.subjectRatingAfter ?? initialFinished?.subjectRatingAfter ?? null;
  const subjectDelta =
    subjectRatingAfter !== null && subjectRatingBefore !== null
      ? subjectRatingAfter - subjectRatingBefore
      : null;
  const xpEarned = detail?.xpEarned ?? initialFinished?.xpEarned ?? 0;
  const isPaid = detail?.isPaid ?? Boolean(initialFinished?.paidSettlement);
  const isGhost = detail?.isGhost ?? initialFinished?.isGhost ?? false;
  const paidSettlement = detail?.paidSettlement ?? initialFinished?.paidSettlement ?? null;
  const teamSize = detail?.teamSize ?? initialFinished?.teamSize ?? propTeamSize;
  const isTeamMatch = Boolean(teamSize && teamSize !== '1vs1');
  const yourSide = detail?.yourSide ?? initialFinished?.yourSide ?? propYourSide ?? 'A';
  const oppSide: 'A' | 'B' = yourSide === 'A' ? 'B' : 'A';
  const teammates = detail?.teammates ?? initialFinished?.teammates ?? propTeammates ?? [];
  const opponents = detail?.opponents ?? initialFinished?.opponents ?? propOpponents ?? [];
  const playerScores = detail?.playerScores ?? initialFinished?.playerScores ?? propPlayerScores ?? [];
  const isTieRefund =
    isPaid &&
    (outcome === 'DRAW' || paidSettlement?.outcomeType === 'DRAW_REFUND');
  const rec: CompeteRecommendationDto | null =
    detail?.recommendation && detail.recommendation.dismissKey !== dismissedRecKey
      ? detail.recommendation
      : null;

  useEffect(() => {
    if (rec && trackedRecImpression.current !== rec.dismissKey) {
      trackedRecImpression.current = rec.dismissKey;
      void api('/v1/compete/events', {
        method: 'POST',
        body: {
          eventType: 'recommendation_impression',
          meta: { duelId, kind: rec.kind, dismissKey: rec.dismissKey },
        },
      }).catch(() => {});
    }
  }, [duelId, rec]);

  const autoExpanded = detail?.questions.filter((question) => !question.yourCorrect).slice(0, 2).map((question) => question.questionId);

  const cardBg = dark ? arenaTheme.surface : '#FFFFFF';
  const cardAltBg = dark ? arenaTheme.surfaceAlt : '#FFFDF7';
  const cardBorder = dark ? 'rgba(255,255,255,0.1)' : '#E5E7EB';
  const subtleBg = dark ? 'rgba(255,255,255,0.06)' : '#F8FAFC';
  const mutedText = dark ? 'rgba(255,255,255,0.74)' : '#4B5563';
  const greenInk = dark ? palette.green : '#047857';
  const redInk = dark ? '#F87171' : '#B91C1C';
  const amberInk = dark ? palette.amber : '#B45309';

  const won = outcome === 'WIN';
  const lost = outcome === 'LOSS';
  const abandoned = outcome === 'ABANDONED';
  const headline = won
    ? t('duels.youWon')
    : lost
      ? t('duels.youLost')
      : abandoned
        ? t('duels.abandoned')
        : t('duels.itsDraw');
  const outcomeColor = won ? greenInk : lost ? (dark ? '#93C5FD' : '#1D4ED8') : abandoned ? redInk : amberInk;
  const outcomeIcon: keyof typeof Ionicons.glyphMap = won
    ? 'trophy'
    : lost
      ? 'ribbon-outline'
      : abandoned
        ? 'alert-circle-outline'
        : 'git-compare-outline';

  const topWeak = detail?.weakTopics?.[0];
  const practiceHref = (() => {
    const p = new URLSearchParams();
    p.set('mode', topWeak && topWeak.repeatedMistakeCount > 0 ? 'MISTAKE' : 'PRACTICE');
    if (detail?.exam?.id) p.set('examId', detail.exam.id);
    if (topWeak?.subjectId || detail?.subject?.id) p.set('subjectId', topWeak?.subjectId ?? detail!.subject!.id);
    if (topWeak?.chapterId || detail?.chapter?.id) p.set('chapterId', topWeak?.chapterId ?? detail!.chapter!.id);
    if (topWeak?.topicId || detail?.topic?.id) p.set('topicId', topWeak?.topicId ?? detail!.topic!.id);
    const title = topWeak
      ? pickLang(topWeak.titleEn, topWeak.titleHi, language)
      : detail?.topic
        ? pickLang(detail.topic.nameEn, detail.topic.nameHi, language)
        : detail?.subject
          ? pickLang(detail.subject.nameEn, detail.subject.nameHi, language)
          : '';
    if (title) p.set('title', title);
    return `/practice/session?${p.toString()}`;
  })();

  const handlePracticePress = () => {
    void api('/v1/compete/events', {
      method: 'POST',
      body: {
        eventType: 'practice_from_result',
        meta: { duelId, subjectId: detail?.subject?.id, topicId: topWeak?.topicId ?? detail?.topic?.id },
      },
    }).catch(() => {});
    router.push(practiceHref as never);
  };

  const rematchDeadline = initialFinished?.rematchAvailableUntil;
  const now = useNow(rematchDeadline && Boolean(onRequestRematch) ? 1_000 : false);
  const canRematch =
    Boolean(onRequestRematch) &&
    !isPaid &&
    !isGhost &&
    outcome !== 'ABANDONED' &&
    rematchState !== 'declined' &&
    (!rematchDeadline || now < Date.parse(rematchDeadline));

  const subjectLabel = detail?.subject
    ? L(detail.subject.nameEn, detail.subject.nameHi)
    : initialFinished?.subjectNameEn
      ? L(initialFinished.subjectNameEn, initialFinished.subjectNameHi ?? null)
      : null;

  return (
    <View style={styles.root}>
      {/* Outcome Hero */}
      <PetAnchor id="duel.finished.title" style={{ alignSelf: 'stretch' }}>
        <View style={styles.heroHeader}>
          <View style={[styles.outcomeBadge, { backgroundColor: dark ? cardBg : '#F1F5F9', borderWidth: 1, borderColor: cardBorder }]}>
            <Ionicons name={outcomeIcon} size={26} color={outcomeColor} />
          </View>
          <AppText weight="extrabold" size={26} color={outcomeColor} style={{ textAlign: 'center', letterSpacing: -0.3 }}>
            {headline}
          </AppText>
          {isTeamMatch && teamSize && (
            <Pill label={`${teamSize} · ${t('duels.yourTeam')} (${teams?.[yourSide].name ?? (yourSide === 'A' ? t('coinDuels.teamA') : t('coinDuels.teamB'))})`} color="rgba(245,158,11,0.2)" textColor={dark ? '#FDE68A' : '#92400E'} />
          )}
          {(detail?.exam || subjectLabel) && (
            <AppText size={13} color={mutedText} style={{ textAlign: 'center' }}>
              {[
                detail?.exam ? L(detail.exam.nameEn, detail.exam.nameHi) : null,
                subjectLabel,
                detail?.topic ? L(detail.topic.nameEn, detail.topic.nameHi) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </AppText>
          )}
          {isGhost && (
            <View style={styles.ghostRow}>
              <Ionicons name="radio-outline" size={14} color={amberInk} />
              <AppText size={12} weight="semibold" color={amberInk}>
                {t('compete.result.ghostNotice')}
              </AppText>
            </View>
          )}
        </View>
      </PetAnchor>

      {/* Head-to-Head Score Row */}
      <PetAnchor id="duel.finished.vsRow" style={{ alignSelf: 'stretch' }}>
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
          <View style={styles.vsRow}>
            <View style={styles.playerCol}>
              <Avatar name={user?.displayName ?? 'You'} uri={user?.avatarUrl} size={52} />
              <AppText weight="bold" size={13} theme={theme} numberOfLines={1}>
                {isTeamMatch
                  ? `${t('duels.yourTeam')} (${teams?.[yourSide].name ?? (yourSide === 'A' ? t('coinDuels.teamA') : t('coinDuels.teamB'))})`
                  : user?.displayName ?? 'You'}
              </AppText>
              <AppText numeric weight="extrabold" size={26} color={won ? greenInk : theme.text}>
                {fmtPts(scores.you)}
              </AppText>
            </View>

            <View style={styles.vsDivider}>
              <AppText weight="extrabold" size={12} color={mutedText}>
                {t('duels.vs')}
              </AppText>
            </View>

            <View style={styles.playerCol}>
              <Avatar
                name={opponent?.name ?? 'Opponent'}
                uri={opponent?.avatarUrl}
                borderColor={opponent?.frameColor ?? undefined}
                size={52}
              />
              <AppText weight="bold" size={13} theme={theme} numberOfLines={1}>
                {isTeamMatch
                  ? `${t('duels.opponentTeam')} (${teams?.[oppSide].name ?? (oppSide === 'A' ? t('coinDuels.teamA') : t('coinDuels.teamB'))})`
                  : opponent?.name ?? 'Opponent'}
              </AppText>
              <AppText numeric weight="extrabold" size={26} color={lost ? amberInk : theme.text}>
                {fmtPts(scores.opponent)}
              </AppText>
            </View>
          </View>

          {detail && (
            <View style={[styles.metricsStrip, { borderTopColor: cardBorder }]}>
              <View style={styles.metricCell}>
                <AppText size={12} color={mutedText}>{t('compete.result.accuracy')}</AppText>
                <AppText numeric weight="extrabold" size={15} theme={theme}>
                  {Math.round(detail.accuracyPct)}%
                </AppText>
              </View>
              <View style={styles.metricCell}>
                <AppText size={12} color={mutedText}>{t('compete.result.avgSpeed')}</AppText>
                <AppText numeric weight="extrabold" size={15} theme={theme}>
                  {(Math.max(0, detail.avgResponseMs) / 1000).toFixed(1)}s
                </AppText>
              </View>
              <View style={styles.metricCell}>
                <AppText size={12} color={mutedText}>{t('compete.result.correct')}</AppText>
                <AppText numeric weight="extrabold" size={15} color={greenInk}>
                  {detail.correctCount}
                </AppText>
              </View>
              <View style={styles.metricCell}>
                <AppText size={12} color={mutedText}>{t('compete.result.incorrect')}</AppText>
                <AppText numeric weight="extrabold" size={15} color={redInk}>
                  {detail.incorrectCount}
                </AppText>
              </View>
            </View>
          )}
        </View>
      </PetAnchor>

      {/* Team Roster & Individual Scoreboard (2vs2 / 3vs3 / 4vs4) */}
      {isTeamMatch && (playerScores.length > 0 || teammates.length > 0 || opponents.length > 0) && (
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder, gap: 12 }]}>
          <View style={styles.splitRow}>
            <AppText weight="extrabold" size={15} theme={theme}>
              {t('duels.teamScoreboard')}
            </AppText>
            {teamSize && <Pill label={teamSize} color={palette.amber} />}
          </View>

          {([
            {
              side: yourSide,
              title: `${t('duels.yourTeam')} · ${teams?.[yourSide].name ?? (yourSide === 'A' ? t('coinDuels.teamA') : t('coinDuels.teamB'))}`,
              accent: greenInk,
              total: scores.you,
              roster: teammates,
            },
            {
              side: oppSide,
              title: `${t('duels.opponentTeam')} · ${teams?.[oppSide].name ?? (oppSide === 'A' ? t('coinDuels.teamA') : t('coinDuels.teamB'))}`,
              accent: amberInk,
              total: scores.opponent,
              roster: opponents,
            },
          ] as const).map((group) => {
            const sideScores = playerScores.filter((ps) => ps.side === group.side);
            const rows: Array<{ key: string; name: string; score?: number | null; accuracyPct?: number; isMe?: boolean }> =
              sideScores.length > 0
                ? sideScores.map((ps) => ({
                    key: ps.pid,
                    name: ps.name,
                    score: ps.score,
                    accuracyPct: ps.accuracyPct,
                    isMe: ps.name === user?.displayName,
                  }))
                : group.side === yourSide
                  ? [
                      {
                        key: 'me',
                        name: user?.displayName ?? 'You',
                        score: null,
                        isMe: true,
                      },
                      ...group.roster.map((p) => ({
                        key: p.id,
                        name: p.name,
                        score: p.score ?? null,
                      })),
                    ]
                  : group.roster.map((p) => ({
                      key: p.id,
                      name: p.name,
                      score: p.score ?? null,
                    }));

            return (
              <View key={group.side} style={[styles.rosterGroup, { backgroundColor: subtleBg, borderColor: cardBorder }]}>
                <View style={styles.splitRow}>
                  <AppText weight="extrabold" size={13} color={group.accent}>
                    {group.title}
                  </AppText>
                  <AppText numeric weight="extrabold" size={14} color={group.accent}>
                    {fmtPts(group.total)}
                  </AppText>
                </View>
                {rows.map((row) => (
                  <View key={row.key} style={styles.rosterRow}>
                    <Avatar name={row.name} size={28} />
                    <AppText weight={row.isMe ? 'extrabold' : 'semibold'} size={13} theme={theme} style={{ flex: 1 }} numberOfLines={1}>
                      {row.name}
                      {row.isMe ? ` (${t('coinDuels.youTag')})` : ''}
                    </AppText>
                    {row.accuracyPct != null && (
                      <AppText numeric size={11} color={mutedText}>
                        {Math.round(row.accuracyPct)}%
                      </AppText>
                    )}
                    {row.score != null && (
                      <AppText numeric weight="extrabold" size={13} theme={theme}>
                        {fmtPts(row.score)}
                      </AppText>
                    )}
                  </View>
                ))}
              </View>
            );
          })}
        </View>
      )}

      {/* Rank & Level Progression / Paid Settlement */}
      {!isPaid ? (
        <PetAnchor id="duel.finished.rating" style={{ alignSelf: 'stretch' }}>
          <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder, gap: 12 }]}>
            <View style={styles.splitRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="shield-checkmark" size={16} color={tierColorInk} />
                <AppText weight="extrabold" size={14} theme={theme}>
                  {t('compete.result.rankProgressionTitle')}
                </AppText>
              </View>
              <View style={[styles.tierSealPill, { backgroundColor: tierColorInk + '1E', borderColor: tierColorInk + '55' }]}>
                <AppText weight="extrabold" size={12} color={tierColorInk}>
                  {tierChanged ? `${beforeTierLabel} → ${afterTierLabel}` : afterTierLabel}
                </AppText>
              </View>
            </View>

            {promoted && (
              <View style={[styles.promoNotice, { backgroundColor: dark ? 'rgba(16,185,129,0.16)' : '#ECFDF5', borderColor: dark ? 'rgba(52,211,153,0.4)' : '#A7F3D0' }]}>
                <Ionicons name="trending-up" size={16} color={greenInk} />
                <AppText weight="extrabold" size={13} color={greenInk}>
                  {t('compete.result.promotedTo', { tier: afterTierLabel })}
                </AppText>
              </View>
            )}

            {demotionProtected && (
              <View style={[styles.promoNotice, { backgroundColor: dark ? 'rgba(59,130,246,0.16)' : '#EFF6FF', borderColor: dark ? 'rgba(96,165,250,0.4)' : '#BFDBFE' }]}>
                <Ionicons name="shield-half" size={16} color={dark ? '#93C5FD' : '#1D4ED8'} />
                <AppText weight="bold" size={12.5} color={dark ? '#DBEAFE' : '#1E40AF'} style={{ flex: 1 }}>
                  {t('compete.result.demotionShield')}
                </AppText>
              </View>
            )}

            <View style={styles.splitRow}>
              <View style={{ gap: 2 }}>
                <AppText size={12} color={mutedText}>{t('duels.newRating')}</AppText>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                  <AppText numeric weight="extrabold" size={28} theme={theme}>
                    {ratingAfter}
                  </AppText>
                  <View
                    style={[
                      styles.rpDeltaBadge,
                      {
                        backgroundColor:
                          ratingDelta > 0
                            ? dark ? 'rgba(16,185,129,0.18)' : '#ECFDF5'
                            : ratingDelta < 0
                              ? dark ? 'rgba(239,68,68,0.18)' : '#FEF2F2'
                              : subtleBg,
                      },
                    ]}
                  >
                    <AppText
                      numeric
                      weight="extrabold"
                      size={13}
                      color={ratingDelta > 0 ? greenInk : ratingDelta < 0 ? redInk : mutedText}
                    >
                      {t('compete.result.rpChange', {
                        delta: ratingDelta >= 0 ? `+${ratingDelta}` : String(ratingDelta),
                      })}
                    </AppText>
                  </View>
                </View>
              </View>

              {subjectRatingAfter !== null && subjectLabel && (
                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                  <AppText size={12} color={mutedText}>
                    {t('compete.result.subjectRating', { subject: subjectLabel })}
                  </AppText>
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
                    <AppText numeric weight="extrabold" size={22} theme={theme}>
                      {subjectRatingAfter}
                    </AppText>
                    {subjectDelta !== null && subjectDelta !== 0 && (
                      <AppText
                        numeric
                        weight="bold"
                        size={13}
                        color={subjectDelta > 0 ? greenInk : redInk}
                      >
                        {subjectDelta > 0 ? `+${subjectDelta}` : subjectDelta}
                      </AppText>
                    )}
                  </View>
                </View>
              )}
            </View>

            <View style={{ gap: 5 }}>
              <ProgressBar
                progressPct={divisionProgressPct}
                fillColor={tierColorInk}
                trackColor={dark ? 'rgba(255,255,255,0.14)' : '#E5E7EB'}
                height={7}
                accessibilityLabel={afterTierLabel}
              />
              <View style={styles.splitRow}>
                <AppText size={11.5} color={mutedText}>
                  {afterTierLabel}
                </AppText>
                <AppText numeric size={11.5} color={mutedText}>
                  {tierAfter.pointsToNext != null && nextTierLabel
                    ? t('home.hero.rpToNext', { points: tierAfter.pointsToNext, next: nextTierLabel })
                    : t('home.hero.topDivision')}
                </AppText>
              </View>
            </View>

            {/* Career XP & Level Progress */}
            <View style={[styles.careerRow, { borderTopColor: cardBorder }]}>
              <View style={styles.splitRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={[styles.levelDot, { backgroundColor: levelProgress.badgeColor }]} />
                  <AppText weight="bold" size={12.5} theme={theme}>
                    {t('home.hero.levelPrefix', { level: levelProgress.level })} · {levelTitle}
                  </AppText>
                </View>
                {xpEarned > 0 && (
                  <View style={[styles.xpBadge, { backgroundColor: dark ? 'rgba(245,158,11,0.14)' : '#FEF3C7', borderColor: 'rgba(245,158,11,0.36)' }]}>
                    <Ionicons name="flash" size={12} color={dark ? '#FDE68A' : '#B45309'} />
                    <AppText numeric weight="extrabold" size={11.5} color={dark ? '#FDE68A' : '#92400E'}>
                      {t('result.xpEarned', { xp: xpEarned })}
                    </AppText>
                  </View>
                )}
              </View>
              <ProgressBar
                progressPct={levelProgress.progressPct}
                fillColor={palette.amber}
                trackColor={dark ? 'rgba(255,255,255,0.14)' : '#E5E7EB'}
                height={5}
              />
              <AppText numeric size={11} color={mutedText}>
                {t('home.hero.xpRemaining', { xp: levelProgress.xpRemaining, next: levelProgress.level + 1 })}
              </AppText>
            </View>
          </View>
        </PetAnchor>
      ) : (
        <PetAnchor id="duel.finished.coins" style={{ alignSelf: 'stretch' }}>
          {isTieRefund ? (
            <View
              style={[
                styles.card,
                styles.tieRefundCard,
                {
                  backgroundColor: dark ? 'rgba(16,185,129,0.14)' : '#ECFDF5',
                  borderColor: dark ? 'rgba(52,211,153,0.45)' : '#10B981',
                },
              ]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={styles.tieIconCircle}>
                  <Ionicons name="return-up-back" size={20} color={palette.ink} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText weight="extrabold" size={16} color={greenInk}>
                    {t('duels.tieRefundTitle')}
                  </AppText>
                  <AppText size={12} color={dark ? '#D1FAE5' : '#065F46'}>
                    {paidSettlement?.reason ||
                      t('duels.tieRefundSub', { coins: paidSettlement?.entryCoins ?? 0 })}
                  </AppText>
                </View>
              </View>
              {paidSettlement && (
                <AppText size={12} color={mutedText}>
                  Entry {paidSettlement.entryCoins} · Refunded {paidSettlement.entryCoins} · Net{' '}
                  {paidSettlement.netCoins >= 0 ? `+${paidSettlement.netCoins}` : paidSettlement.netCoins}
                </AppText>
              )}
              <AppText size={12} color={mutedText}>{t('coinDuels.rules')}</AppText>
            </View>
          ) : (
            <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder, gap: 8 }]}>
              <AppText weight="extrabold" size={17} color={won ? greenInk : theme.text}>
                {won
                  ? t('coinDuels.won', { coins: paidSettlement?.prizeCoins ?? '' })
                  : outcome === 'DRAW' || outcome === 'ABANDONED' || paidSettlement?.outcomeType === 'CANCEL_REFUND'
                    ? t('coinDuels.drew')
                    : t('coinDuels.lost', { coins: paidSettlement?.entryCoins ?? '' })}
              </AppText>
              {paidSettlement && (
                <AppText size={12} color={mutedText}>
                  Entry {paidSettlement.entryCoins} · Prize {paidSettlement.prizeCoins} · Fee {paidSettlement.feeCoins} · Net{' '}
                  {paidSettlement.netCoins >= 0 ? `+${paidSettlement.netCoins}` : paidSettlement.netCoins}
                </AppText>
              )}
              {xpEarned > 0 && (
                <View style={[styles.xpBadge, { backgroundColor: dark ? 'rgba(245,158,11,0.14)' : '#FEF3C7', borderColor: 'rgba(245,158,11,0.36)' }]}>
                  <Ionicons name="flash" size={13} color={dark ? '#FDE68A' : '#B45309'} />
                  <AppText numeric weight="extrabold" size={12} color={dark ? '#FDE68A' : '#92400E'}>
                    {t('result.xpEarned', { xp: xpEarned })} · {t('home.hero.levelPrefix', { level: levelProgress.level })}
                  </AppText>
                </View>
              )}
              <AppText size={12} color={mutedText}>{t('coinDuels.rules')}</AppText>
            </View>
          )}
        </PetAnchor>
      )}

      {/* Rematch */}
      {rematchState === 'offered' ? (
        <PetAnchor id="duel.finished.rematchOffer" style={{ alignSelf: 'stretch' }}>
          <View style={[styles.offerBox, { borderColor: 'rgba(245,158,11,0.35)' }]}>
            <AppText weight="bold" size={15} theme={theme}>
              {t('duels.rematchOffer', { name: offerFrom ?? opponent?.name ?? '' })}
            </AppText>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button title={t('duels.accept')} size="md" onPress={onAcceptRematch} style={{ flex: 1 }} />
              <Button title={t('duels.decline')} size="md" variant="light" onPress={onDeclineRematch} style={{ flex: 1 }} />
            </View>
          </View>
        </PetAnchor>
      ) : canRematch ? (
        <PetAnchor id="duel.finished.rematch" style={{ alignSelf: 'stretch' }}>
          <Button
            title={
              rematchState === 'waiting'
                ? t('duels.rematchWaiting', { name: (opponent?.name ?? '').split(' ')[0] })
                : t('duels.rematchWith', { name: (opponent?.name ?? '').split(' ')[0] })
            }
            icon="refresh"
            variant={dark ? 'light' : 'secondary'}
            loading={rematchState === 'waiting'}
            onPress={onRequestRematch}
            style={{ alignSelf: 'stretch' }}
          />
        </PetAnchor>
      ) : null}

      {/* Weak Topics + Learning Action CTA */}
      {detailQ.isLoading && !detail ? (
        <Loading theme={theme} />
      ) : detail ? (
        <>
          <PetAnchor id="compete.weak_topic" style={{ alignSelf: 'stretch' }}>
            <View style={[styles.card, { backgroundColor: cardBg, borderColor: cardBorder, gap: 10 }]}>
              <View style={styles.splitRow}>
                <AppText weight="extrabold" size={15} theme={theme}>
                  {t('compete.result.weakTopics')}
                </AppText>
                {detail.practiceSynced && (
                  <View style={styles.syncedPill}>
                    <Ionicons name="checkmark-done" size={14} color={greenInk} />
                    <AppText size={12} weight="semibold" color={greenInk}>
                      {t('compete.result.syncedNote')}
                    </AppText>
                  </View>
                )}
              </View>

              {detail.weakTopics.length > 0 ? (
                <View style={styles.chipWrap}>
                  {detail.weakTopics.map((w, idx) => (
                    <View
                      key={`${w.subjectId}-${w.topicId ?? idx}`}
                      style={[styles.weakChip, { backgroundColor: subtleBg, borderColor: cardBorder }]}
                    >
                      <AppText weight="bold" size={12} theme={theme}>
                        {L(w.titleEn, w.titleHi)}
                      </AppText>
                      <AppText size={12} color={redInk}>
                        · {w.wrongCount} missed
                      </AppText>
                      {w.repeatedMistakeCount > 0 && (
                        <View style={[styles.repeatTag, { backgroundColor: dark ? 'rgba(245,158,11,0.14)' : '#FEF3C7', borderColor: 'rgba(245,158,11,0.34)' }]}>
                          <AppText size={12} weight="bold" color={dark ? '#FDE68A' : '#92400E'}>
                            {t('compete.result.repeatedMistake')}
                          </AppText>
                        </View>
                      )}
                    </View>
                  ))}
                </View>
              ) : (
                <AppText size={13} color={mutedText}>
                  {detail.correctCount === detail.questions.length
                    ? 'Clean accuracy across all questions! Practise at Higher difficulty or another topic.'
                    : t('compete.result.syncedNote')}
                </AppText>
              )}

              <PetAnchor id="compete.practice_action" style={{ alignSelf: 'stretch' }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                  <Button
                    title={t('compete.result.practiseTopic')}
                    icon="school-outline"
                    onPress={handlePracticePress}
                    style={{ flex: 1, minWidth: 160 }}
                  />
                  <Button
                    title={t('compete.result.reviewMistakes')}
                    icon="book-outline"
                    variant={dark ? 'light' : 'secondary'}
                    onPress={() => {
                      if (onReviewVisible) onReviewVisible();
                      else router.push('/mistakes');
                    }}
                    style={{ flex: 1, minWidth: 160 }}
                  />
                </View>
              </PetAnchor>
            </View>
          </PetAnchor>

          {/* Max 1 Dismissible Relevant Course Recommendation (Coin pricing strictly) */}
          {rec && config?.['compete.hub']?.commercialRecommendationsEnabled !== false && (
            <View
              style={[
                styles.recCard,
                {
                  backgroundColor: cardAltBg,
                  borderColor: dark ? 'rgba(245,158,11,0.38)' : '#FCD34D',
                },
              ]}
            >
              <View style={styles.recHeaderRow}>
                <View style={styles.recLabelGroup}>
                  <Ionicons name="library-outline" size={15} color={amberInk} />
                  <AppText weight="semibold" size={12} color={mutedText}>
                    {t('compete.result.recommendedForYou')}
                  </AppText>
                </View>
                <Pressable
                  onPress={() => {
                    setDismissedRecKey(rec.dismissKey);
                    void api('/v1/compete/events', {
                      method: 'POST',
                      body: { eventType: 'recommendation_dismissed', meta: { duelId, dismissKey: rec.dismissKey } },
                    }).catch(() => {});
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t('compete.result.dismiss')}
                  style={styles.dismissBtn}
                >
                  <AppText size={12} weight="semibold" color={mutedText}>
                    {t('compete.result.dismiss')}
                  </AppText>
                </Pressable>
              </View>
              <AppText weight="extrabold" size={16} theme={theme}>
                {L(rec.titleEn, rec.titleHi)}
              </AppText>
              <AppText size={13} color={mutedText}>
                {L(rec.subtitleEn, rec.subtitleHi)}
              </AppText>
              <View style={[styles.splitRow, { marginTop: 6 }]}>
                {(rec.priceCoins ?? 0) > 0 ? (
                  <View style={styles.coinPriceRow}>
                    <CoinIcon size={16} />
                    <AppText numeric weight="extrabold" size={16} theme={theme}>
                      {fmtCoins(rec.priceCoins)}
                    </AppText>
                    <AppText size={12} weight="semibold" color={mutedText}>
                      {coinName}
                    </AppText>
                  </View>
                ) : (
                  <AppText weight="extrabold" size={15} color={greenInk}>
                    {t('common.free')}
                  </AppText>
                )}
                <Button
                  size="md"
                  title={t('compete.viewDetails')}
                  onPress={() => {
                    void api('/v1/compete/events', {
                      method: 'POST',
                      body: {
                        eventType: 'recommendation_clicked',
                        meta: { duelId, kind: rec.kind, route: rec.route },
                      },
                    }).catch(() => {});
                    router.push(rec.route as never);
                  }}
                />
              </View>
            </View>
          )}

          {/* Question-by-Question Review & Solutions */}
          <View style={{ gap: 10 }}>
            <AppText variant="section" theme={theme}>
              {t('compete.result.reviewMistakes')} ({detail.questions.length})
            </AppText>
            {detail.questions.map((q: DuelResultQuestionReviewDto) => {
              const isOpen = expandedMap[q.questionId] ?? Boolean(autoExpanded?.includes(q.questionId));
              const toggle = () =>
                setExpandedMap((prev) => ({ ...prev, [q.questionId]: !isOpen }));

              const yourAnsDisplay =
                q.type === 'NUMERIC' && q.yourNumeric != null
                  ? String(q.yourNumeric)
                  : q.yourLabels.length > 0
                    ? q.yourLabels.join(', ')
                    : '—';
              const correctAnsDisplay =
                q.type === 'NUMERIC' && q.correctNumeric != null
                  ? String(q.correctNumeric)
                  : q.correctLabels.join(', ');

              return (
                <View
                  key={q.questionId}
                  style={[styles.qReviewCard, { backgroundColor: cardBg, borderColor: cardBorder }]}
                >
                  <Pressable onPress={toggle} style={styles.qReviewHeader}>
                    <View
                      style={[
                        styles.qIndexBadge,
                        { backgroundColor: q.yourCorrect ? 'rgba(16,185,129,0.16)' : 'rgba(239,68,68,0.16)' },
                      ]}
                    >
                      <Ionicons
                        name={q.yourCorrect ? 'checkmark' : 'close'}
                        size={16}
                        color={q.yourCorrect ? greenInk : redInk}
                      />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <AppText weight="bold" size={13} theme={theme}>
                          Q{q.index + 1} · {q.topicNameEn ?? q.subjectNameEn ?? ''}
                        </AppText>
                        {q.isRepeatedMistake && (
                          <View style={[styles.repeatTag, { backgroundColor: dark ? 'rgba(245,158,11,0.14)' : '#FEF3C7', borderColor: 'rgba(245,158,11,0.34)' }]}>
                            <AppText size={12} weight="bold" color={dark ? '#FDE68A' : '#92400E'}>
                              {t('compete.result.repeatedMistake')}
                            </AppText>
                          </View>
                        )}
                      </View>
                      <AppText size={12} color={mutedText}>
                        You: {yourAnsDisplay} · Correct: {correctAnsDisplay} · {(q.yourMs / 1000).toFixed(1)}s
                      </AppText>
                    </View>
                    <Ionicons
                      name={isOpen ? 'chevron-up' : 'chevron-down'}
                      size={18}
                      color={mutedText}
                    />
                  </Pressable>

                  {isOpen && (
                    <View style={[styles.qReviewBody, { borderTopColor: cardBorder }]}>
                      <QuestionContentRenderer
                        textEn={q.textEn}
                        textHi={q.textHi}
                        imageUrl={q.imageUrl}
                        contentBlocks={q.contentBlocks}
                        contentBlocksHi={q.contentBlocksHi}
                        passage={q.passage}
                        solutionEn={q.solutionEn}
                        solutionHi={q.solutionHi}
                        solutionImageUrl={(q as { solutionImageUrl?: string | null }).solutionImageUrl}
                        solutionBlocks={(q as { solutionBlocks?: ContentBlock[] | null }).solutionBlocks}
                        solutionDetails={q.solutionDetails}
                        showSolution
                        theme={theme}
                        compact
                      />
                      {q.options?.length > 0 && (
                        <View style={{ gap: 6 }}>
                          {q.options.map((opt) => {
                            const isCorrect = q.correctLabels.includes(opt.label);
                            const isYours = q.yourLabels.includes(opt.label);
                            return (
                              <View
                                key={opt.label}
                                style={[
                                  styles.optReviewRow,
                                  {
                                    backgroundColor: isCorrect
                                      ? 'rgba(16,185,129,0.14)'
                                      : isYours && !isCorrect
                                        ? 'rgba(239,68,68,0.14)'
                                        : subtleBg,
                                  },
                                ]}
                              >
                                <AppText weight="extrabold" size={12} color={isCorrect ? greenInk : theme.text}>
                                  {opt.label}.
                                </AppText>
                                <OptionContentRenderer option={opt} theme={theme} compact />
                              </View>
                            );
                          })}
                        </View>
                      )}
                      {canSaveNotebook && (
                        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 4 }}>
                          <Pressable
                            onPress={async () => {
                              if (savingId || savedMap[q.questionId]) return;
                              setSavingId(q.questionId);
                              try {
                                await api('/v1/notebook/entries', {
                                  method: 'POST',
                                  body: {
                                    questionId: q.questionId,
                                    sourceMode: isPaid ? 'STAKE_DUEL' : 'QUIZ_BATTLE',
                                    ...(detail?.exam?.id ? { examId: detail.exam.id } : {}),
                                    bookmarked: true,
                                  },
                                });
                                setSavedMap((prev) => ({ ...prev, [q.questionId]: true }));
                                void qc.invalidateQueries({ queryKey: ['notebook'] });
                                void qc.invalidateQueries({ queryKey: ['home'] });
                              } catch (e) {
                                Alert.alert(t('common.error'), e instanceof ApiError ? e.message : t('errors.unknown'));
                              } finally {
                                setSavingId(null);
                              }
                            }}
                            disabled={savingId === q.questionId || Boolean(savedMap[q.questionId])}
                            accessibilityRole="button"
                            style={({ pressed }) => [
                              styles.saveNotebookBtn,
                              {
                                backgroundColor: savedMap[q.questionId]
                                  ? 'rgba(16,185,129,0.16)'
                                  : subtleBg,
                                borderColor: savedMap[q.questionId] ? greenInk : cardBorder,
                              },
                              pressed && { opacity: 0.8 },
                            ]}
                          >
                            {savingId === q.questionId ? (
                              <ActivityIndicator size="small" color={amberInk} />
                            ) : (
                              <Ionicons
                                name={savedMap[q.questionId] ? 'bookmark' : 'bookmark-outline'}
                                size={14}
                                color={savedMap[q.questionId] ? greenInk : amberInk}
                              />
                            )}
                            <AppText
                              weight="bold"
                              size={12}
                              color={savedMap[q.questionId] ? greenInk : theme.text}
                            >
                              {savedMap[q.questionId] ? t('notebook.savedBadge') : t('notebook.saveAction')}
                            </AppText>
                          </Pressable>
                        </View>
                      )}
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        </>
      ) : null}

      {onBack && (
        <PetAnchor id="duel.finished.backToArena" style={{ alignSelf: 'stretch' }}>
          <Button title={t('duels.backToArena')} onPress={onBack} style={{ alignSelf: 'stretch' }} />
        </PetAnchor>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 14, width: '100%' },
  heroHeader: {
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: 'center',
    gap: 8,
  },
  outcomeBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  card: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  vsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  playerCol: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  vsDivider: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  metricsStrip: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingTop: 12,
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  splitRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  xpBadge: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  offerBox: {
    borderRadius: radius.lg,
    borderWidth: 1,
    backgroundColor: 'rgba(245,158,11,0.12)',
    padding: 16,
    gap: 10,
  },
  syncedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  weakChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  repeatTag: {
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  recCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 16,
    gap: 6,
  },
  recHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    minHeight: 36,
  },
  recLabelGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  dismissBtn: {
    minHeight: MIN_TOUCH_TARGET,
    minWidth: MIN_TOUCH_TARGET,
    paddingHorizontal: 10,
    alignItems: 'flex-end',
    justifyContent: 'center',
    marginVertical: -8,
  },
  coinPriceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  qReviewCard: {
    borderRadius: radius.md,
    borderWidth: 1,
    overflow: 'hidden',
  },
  qReviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    minHeight: MIN_TOUCH_TARGET,
  },
  qIndexBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qReviewBody: {
    borderTopWidth: 1,
    padding: 14,
    gap: 12,
  },
  optReviewRow: {
    flexDirection: 'row',
    gap: 8,
    padding: 10,
    borderRadius: radius.sm,
  },
  tieRefundCard: {
    borderWidth: 1.5,
    gap: 10,
  },
  tieIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: palette.amber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rosterGroup: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  rosterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  saveNotebookBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
  },
  tierSealPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  promoNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  rpDeltaBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  careerRow: {
    borderTopWidth: 1,
    paddingTop: 10,
    gap: 6,
  },
  levelDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
});
