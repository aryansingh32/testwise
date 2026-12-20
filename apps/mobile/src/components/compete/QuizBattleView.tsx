import { Ionicons } from '@expo/vector-icons';
import type { CompeteBootstrapDto, CompeteTaxonomyPreferenceDto } from '@testwise/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { PetAnchor } from '../../pet/anchors';
import { api } from '../../lib/api';
import { copyTextSafely } from '../../lib/clipboard';
import { useLocalized } from '../../lib/format';
import { resolveUserTier } from '../../lib/progression';
import { useSession } from '../../lib/session';
import { arenaLight, obsidian, radius } from '../../theme/tokens';
import { AppText, Avatar, Button, MIN_TOUCH_TARGET, useFont } from '../ui';

interface QuizBattleViewProps {
  bootstrap?: CompeteBootstrapDto;
  prefs: CompeteTaxonomyPreferenceDto;
  initialJoinCode?: string;
  onStartFriendHost: (opts: { questionCount: number; ranked: boolean }) => void;
  onJoinCode: (code: string, meta?: { questionCount?: number; examNameEn?: string | null; subjectNameEn?: string | null }) => void;
  busy?: boolean;
}

export function QuizBattleView({ bootstrap, prefs, initialJoinCode, onStartFriendHost, onJoinCode, busy }: QuizBattleViewProps) {
  const { t } = useTranslation();
  const L = useLocalized();
  const font = useFont();
  const { config, language } = useSession();
  const qc = useQueryClient();

  const formatsCfg = config?.['compete.formats'];
  const hubCfg = config?.['compete.hub'];
  const fc = formatsCfg?.friendChallenge;

  const seedCode = (initialJoinCode ?? '').trim().toUpperCase();
  const [editedCode, setEditedCode] = useState<{ seed: string; value: string }>();
  const code = editedCode?.seed === seedCode ? editedCode.value : seedCode;
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    inviteCode: string;
    expired: boolean;
    questionCount: number;
    ranked: boolean;
    examNameEn: string | null;
    subjectNameEn: string | null;
    host: { name: string; avatarUrl: string | null; rating: number };
    rivalry: { matchesPlayed: number; yourWins: number; hostWins: number; draws: number } | null;
  } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [showFriendConfig, setShowFriendConfig] = useState(false);
  const [customFriendCount, setFriendCount] = useState<number>();
  const friendCount = customFriendCount ?? (prefs.questionCount || fc?.minQuestions || 5);
  const [friendRanked, setFriendRanked] = useState<boolean>(fc?.rankedByDefault ?? true);

  const lookupMut = useMutation({
    mutationFn: (c: string) => api<NonNullable<typeof preview>>(`/v1/compete/challenges/${encodeURIComponent(c.trim().toUpperCase())}`),
    onSuccess: (d) => {
      setPreviewError(null);
      setPreview(d);
    },
    onError: (e) => {
      setPreview(null);
      setPreviewError((e as Error).message || t('errors.unknown'));
    },
  });

  useEffect(() => {
    if (seedCode.length >= 4) lookupMut.mutate(seedCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedCode]);

  const cancelMut = useMutation({
    mutationFn: (id: string) => api(`/v1/compete/challenges/${id}/cancel`, { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['compete-bootstrap'] }),
  });

  const subjectRatings = bootstrap?.profile?.subjectRatings ?? [];
  const scopedSubjectRating = prefs.subjectId
    ? subjectRatings.find((s) => s.subjectId === prefs.subjectId) ?? null
    : null;
  const overallProfile = bootstrap?.profile;
  const ratingCardData = (() => {
    if (scopedSubjectRating) {
      const resolved = resolveUserTier(scopedSubjectRating.rating, config);
      return {
        eyebrow: t('compete.stats.subjectRatings'),
        title: `${L(scopedSubjectRating.subjectNameEn, scopedSubjectRating.subjectNameHi)} · ${language === 'HI' ? resolved.displayLabelHi : resolved.displayLabel}`,
        rating: scopedSubjectRating.rating,
        record: `${scopedSubjectRating.wins}W · ${scopedSubjectRating.losses}L`,
      };
    }
    if (overallProfile) {
      const resolved = resolveUserTier(overallProfile.rating, config, overallProfile.rank ?? null);
      const label =
        language === 'HI'
          ? overallProfile.tier?.displayLabelHi || resolved.displayLabelHi
          : overallProfile.tier?.displayLabel || resolved.displayLabel;
      return {
        eyebrow: t('compete.stats.overallRating'),
        title: `${t('compete.mixedSubjects')} · ${label}`,
        rating: overallProfile.rating,
        record: `${overallProfile.wins}W · ${overallProfile.losses}L`,
      };
    }
    return null;
  })();
  const pendingInvites = bootstrap?.activity?.pendingChallenges ?? [];
  const rivalries = bootstrap?.rivalries ?? [];

  return (
    <View style={styles.wrap}>
      {/* Scoped Subject Rating or Overall Rating when Mixed Subjects selected */}
      {ratingCardData && (
        <PetAnchor id="compete.subject_rating" route="/arena" subTab="quiz_battle">
          <PetAnchor id="duel.rating" route="/arena" subTab="quiz_battle">
            <View style={styles.subjectRatingBar}>
              <View style={{ flex: 1 }}>
                <AppText size={11} color={arenaLight.textFaint}>
                  {ratingCardData.eyebrow}
                </AppText>
                <AppText weight="bold" size={14} color={arenaLight.text}>
                  {ratingCardData.title}
                </AppText>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <AppText numeric weight="extrabold" size={20} color="#B45309">
                  {ratingCardData.rating}
                </AppText>
                <AppText size={11} color={arenaLight.textFaint}>
                  {ratingCardData.record}
                </AppText>
              </View>
            </View>
          </PetAnchor>
        </PetAnchor>
      )}

      {/* Friend Challenge & Join Code Row */}
      <View style={styles.actionCard}>
        {fc?.enabled !== false && (
          <View style={{ gap: 10 }}>
            <PetAnchor id="duel.challenge" route="/arena" subTab="quiz_battle">
              <View style={{ gap: 10 }}>
                <View style={styles.rowHeader}>
                  <View style={{ flex: 1 }}>
                    <AppText weight="bold" size={15} color={arenaLight.text}>{t('duels.challenge')}</AppText>
                    <AppText size={12} color={arenaLight.textMuted}>
                      {friendRanked
                        ? t('duels.friendQsRanked', { count: friendCount })
                        : t('duels.friendQsUnranked', { count: friendCount })}
                    </AppText>
                  </View>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Pressable
                    onPress={() => setShowFriendConfig((v) => !v)}
                    style={styles.configIconBtn}
                    accessibilityRole="button"
                    accessibilityLabel={t('compete.friendConfig.title')}
                  >
                    <Ionicons name="options" size={18} color={arenaLight.text} />
                  </Pressable>
                  <Button
                    title={t('compete.friendConfig.createBtn')}
                    size="md"
                    variant="dark"
                    loading={busy}
                    onPress={() => onStartFriendHost({ questionCount: friendCount, ranked: friendRanked })}
                    style={{ flex: 1 }}
                  />
                </View>
              </View>
            </PetAnchor>

            {showFriendConfig && (
              <View style={styles.friendConfigDrawer}>
                {fc?.allowCustomQuestionCount !== false && (
                  <View style={styles.configRow}>
                    <AppText size={12} color={arenaLight.textMuted}>{t('compete.taxonomy.questions')}</AppText>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {[fc?.minQuestions ?? 3, 5, 10, Math.min(fc?.maxQuestions ?? 15, 15)]
                        .filter((v, i, arr) => arr.indexOf(v) === i && v >= (fc?.minQuestions ?? 3) && v <= (fc?.maxQuestions ?? 15))
                        .map((cnt) => (
                          <Pressable
                            key={cnt}
                            onPress={() => {
                              setFriendCount(cnt);
                            }}
                            style={[styles.miniPill, friendCount === cnt && styles.miniPillOn]}
                          >
                            <AppText numeric size={12} weight="bold" color={friendCount === cnt ? '#FFFFFF' : arenaLight.text}>{cnt}</AppText>
                          </Pressable>
                        ))}
                    </View>
                  </View>
                )}
                {fc?.allowUnranked !== false && (
                  <Pressable
                    accessibilityRole="switch"
                    accessibilityState={{ checked: friendRanked }}
                    onPress={() => setFriendRanked((r) => !r)}
                    style={styles.configRow}
                  >
                    <AppText size={12} color={arenaLight.textMuted}>{t('compete.friendConfig.rankedToggle')}</AppText>
                    <Ionicons name={friendRanked ? 'checkbox' : 'square-outline'} size={20} color={arenaLight.text} />
                  </Pressable>
                )}
              </View>
            )}
          </View>
        )}

        <View style={styles.divider} />

        {/* Join with Invite Code */}
        <PetAnchor id="duel.join" route="/arena" subTab="quiz_battle">
          <View style={{ gap: 10 }}>
            <AppText weight="bold" size={14} color={arenaLight.text}>{t('duels.joinCode')}</AppText>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <TextInput
                  value={code}
                  onChangeText={(txt) => {
                    setEditedCode({ seed: seedCode, value: txt.toUpperCase() });
                    if (preview) setPreview(null);
                    if (previewError) setPreviewError(null);
                  }}
                  accessibilityLabel={t('duels.joinCode')}
                  placeholder={t('duels.codePlaceholder')}
                  placeholderTextColor="#64748B"
                  autoCapitalize="characters"
                  maxLength={10}
                  style={[styles.codeInput, { fontFamily: font('bold') }]}
                />
              </View>
              <Button
                title={t('duels.join')}
                size="md"
                variant="secondary"
                loading={lookupMut.isPending}
                disabled={code.trim().length < 4}
                onPress={() => lookupMut.mutate(code)}
              />
            </View>
            {previewError && <AppText size={12} color={arenaLight.danger}>{previewError}</AppText>}
            {preview && (
              <View style={styles.previewBox}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Avatar name={preview.host.name} uri={preview.host.avatarUrl} size={38} />
                  <View style={{ flex: 1 }}>
                    <AppText weight="bold" size={14} color={arenaLight.text}>{preview.host.name} ({preview.host.rating})</AppText>
                    <AppText size={12} color={arenaLight.textMuted}>
                      {[preview.examNameEn, preview.subjectNameEn].filter(Boolean).join(' · ') || t('compete.mixedSubjects')} · {preview.questionCount} Qs
                    </AppText>
                    {preview.rivalry && (
                      <AppText size={11} color="#B45309" weight="bold">
                        {t('compete.friendConfig.h2hRecord', {
                          w: preview.rivalry.yourWins,
                          l: preview.rivalry.hostWins,
                          d: preview.rivalry.draws,
                        })}
                      </AppText>
                    )}
                  </View>
                </View>
                <Button
                  title={preview.expired ? t('tournament.cancelled') : t('compete.joinNow')}
                  variant="dark"
                  disabled={preview.expired}
                  onPress={() => onJoinCode(preview.inviteCode, preview)}
                />
              </View>
            )}
          </View>
        </PetAnchor>
      </View>

      {/* Pending Friend Invites */}
      {pendingInvites.length > 0 && (
        <View style={styles.actionCard}>
          <AppText weight="bold" size={13} color="#B45309">Pending Invite</AppText>
          {pendingInvites.map((inv) => (
            <View key={inv.id} style={styles.inviteRow}>
              <View style={{ flex: 1 }}>
                <AppText weight="extrabold" size={16} color={arenaLight.text} style={{ letterSpacing: 2 }}>{inv.inviteCode}</AppText>
                <AppText size={11} color={arenaLight.textMuted}>
                  {[inv.examNameEn, inv.subjectNameEn, inv.topicNameEn].filter(Boolean).join(' · ') || t('compete.mixedSubjects')} · {inv.questionCount} Qs
                </AppText>
              </View>
              <Pressable
                onPress={() => {
                  void copyTextSafely(inv.inviteCode).then((ok) => {
                    if (ok) {
                      setCopiedId(inv.id);
                      setTimeout(() => setCopiedId((c) => (c === inv.id ? null : c)), 1800);
                    }
                  });
                }}
                style={styles.cancelIcon}
                accessibilityRole="button"
                accessibilityLabel={t('duels.copyCode')}
              >
                <Ionicons
                  name={copiedId === inv.id ? 'checkmark-circle' : 'copy-outline'}
                  size={17}
                  color={copiedId === inv.id ? arenaLight.success : arenaLight.text}
                />
              </Pressable>
              <Button
                title="Open"
                size="md"
                variant="dark"
                onPress={() =>
                  router.push({
                    pathname: '/duels/play',
                    params: {
                      host: inv.id,
                      code: inv.inviteCode,
                      questionCount: String(inv.questionCount),
                      ranked: inv.ranked ? '1' : '0',
                      format: 'FRIEND_CHALLENGE',
                      ...(inv.examNameEn ? { examLabel: inv.examNameEn } : {}),
                      ...(inv.subjectNameEn ? { subjectLabel: inv.subjectNameEn } : {}),
                      ...(inv.topicNameEn ? { topicLabel: inv.topicNameEn } : {}),
                    },
                  })
                }
              />
              <Pressable onPress={() => cancelMut.mutate(inv.id)} style={styles.cancelIcon} accessibilityRole="button" accessibilityLabel={t('compete.friendConfig.cancelInvite')}>
                <Ionicons name="trash-outline" size={16} color={arenaLight.danger} />
              </Pressable>
            </View>
          ))}
        </View>
      )}

      {/* Friend Rivalries */}
      {hubCfg?.friendRivalriesEnabled !== false && rivalries.length > 0 && (
        <View style={styles.actionCard}>
          <AppText weight="bold" size={14} color={arenaLight.text}>{t('compete.activity.rivalries')}</AppText>
          {rivalries.slice(0, 4).map((r) => (
            <View key={r.opponentUserId} style={styles.rivalryRow}>
              <Avatar name={r.opponentName} uri={r.opponentAvatarUrl} size={36} />
              <View style={{ flex: 1 }}>
                <AppText weight="bold" size={13} color={arenaLight.text}>{r.opponentName}</AppText>
                <AppText size={11} color={arenaLight.textMuted}>
                  {r.wins}W - {r.losses}L - {r.draws}D · {r.opponentRating}
                </AppText>
              </View>
              <Button
                title={t('compete.friendConfig.createBtn')}
                size="md"
                variant="secondary"
                onPress={() => onStartFriendHost({ questionCount: friendCount, ranked: friendRanked })}
              />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  codeInput: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: arenaLight.surfaceAlt,
    borderWidth: 1,
    borderColor: arenaLight.border,
    color: arenaLight.text,
    fontSize: 15,
    letterSpacing: 1.5,
  },
  subjectRatingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: arenaLight.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 14,
  },
  actionCard: {
    backgroundColor: arenaLight.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 16,
    gap: 12,
  },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  configIconBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: 12,
    backgroundColor: arenaLight.surfaceAlt,
    borderWidth: 1,
    borderColor: arenaLight.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  friendConfigDrawer: {
    backgroundColor: arenaLight.surfaceAlt,
    borderRadius: radius.sm,
    padding: 12,
    gap: 10,
  },
  configRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  miniPill: {
    minHeight: 40,
    minWidth: 42,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  miniPillOn: { backgroundColor: obsidian.bg, borderColor: obsidian.bg },
  divider: { height: 1, backgroundColor: arenaLight.border },
  previewBox: {
    padding: 12,
    borderRadius: radius.sm,
    backgroundColor: arenaLight.surfaceAlt,
    gap: 10,
  },
  inviteRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 4 },
  cancelIcon: { width: MIN_TOUCH_TARGET, height: MIN_TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' },
  rivalryRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
});
