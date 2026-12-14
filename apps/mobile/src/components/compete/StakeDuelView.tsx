import { Ionicons } from '@expo/vector-icons';
import type { CompeteBootstrapDto, PaidDuelJoinResultDto, PaidDuelOfferDto } from '@testwise/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { PetAnchor } from '../../pet/anchors';
import { emitPetIntent } from '../../pet/intent';
import { Alert } from '../../lib/alert';
import { api, ApiError } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { trackTelemetryFunnel } from '../../lib/telemetry';
import { palette, radius } from '../../theme/tokens';
import { CoinIcon, fmtCoins, useWallet } from '../Wallet';
import { AppText, Button, ErrorState, Loading, StateView, arena } from '../ui';

interface StakeDuelViewProps {
  bootstrap?: CompeteBootstrapDto;
}

export function StakeDuelView({ bootstrap }: StakeDuelViewProps) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config } = useSession();
  const qc = useQueryClient();

  const policy = config?.['duels.paid'];
  const walletEnabled = config?.['wallet.settings']?.enabled !== false;
  const stakeAllowedByPolicy = bootstrap?.eligibility?.stakeDuelAllowed ?? Boolean(policy?.enabled);
  const earnedOnly = policy?.entrySource === 'EARNED_ONLY' || Boolean(bootstrap?.eligibility?.isMinor);

  const walletQ = useWallet();
  const offersQ = useQuery({
    queryKey: ['paid-duels'],
    queryFn: () => api<PaidDuelOfferDto[]>('/v1/duels/paid'),
    enabled: Boolean(policy?.enabled && walletEnabled && stakeAllowedByPolicy),
    refetchInterval: 15_000,
  });

  const available = walletQ.data ? (earnedOnly ? walletQ.data.wallet.earned : walletQ.data.wallet.available) : null;

  const joinMut = useMutation({
    mutationFn: (o: PaidDuelOfferDto) => api<PaidDuelJoinResultDto>(`/v1/duels/paid/offers/${o.id}/join`, { method: 'POST' }),
    onSuccess: (res, o) => {
      void qc.invalidateQueries({ queryKey: ['wallet'] });
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
      void qc.invalidateQueries({ queryKey: ['compete-bootstrap'] });
      router.push({
        pathname: '/duels/play',
        params: {
          paid: '1',
          room: res.roomId,
          entry: String(o.entryCoins),
          prize: String(o.prizeCoins),
          ...(res.duelId && { duelId: res.duelId }),
        },
      });
    },
    onError: (e) => {
      const msg = e instanceof ApiError ? e.message : t('errors.unknown');
      Alert.alert(t('coinDuels.title'), msg);
    },
  });

  if (!policy?.enabled || !walletEnabled) {
    return (
      <View style={styles.pad}>
        <StateView theme={arena} icon="lock-closed-outline" title={t('compete.states.disabledTitle')} body={t('coinDuels.off')} />
      </View>
    );
  }

  if (!stakeAllowedByPolicy) {
    return (
      <View style={styles.pad}>
        <StateView
          theme={arena}
          icon="shield-outline"
          title={t('compete.states.restrictedTitle')}
          body={
            L(bootstrap?.eligibility?.stakeDuelReasonEn, bootstrap?.eligibility?.stakeDuelReasonHi) ||
            t('compete.states.restrictedBody')
          }
        />
      </View>
    );
  }

  const resumeRoom = (o: PaidDuelOfferDto) => {
    if (!o.myRoom) return;
    router.push({
      pathname: '/duels/play',
      params: {
        paid: '1',
        room: o.myRoom.id,
        entry: String(o.entryCoins),
        prize: String(o.prizeCoins),
        ...(o.myRoom.duelId && { duelId: o.myRoom.duelId }),
      },
    });
  };

  return (
    <View style={styles.wrap}>
      <PetAnchor id="coin.balance" route="/arena" subTab="stake_duel">
        <View style={styles.policyStrip}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText size={12} weight="bold" color="#FFFFFF">
              {earnedOnly ? t('coinDuels.earnedBalance', { coins: available ?? 0 }) : t('coinDuels.subtitle')}
            </AppText>
            <AppText size={11} color="rgba(255,255,255,0.65)">
              {earnedOnly ? t('coinDuels.earnedOnly') : t('coinDuels.rules')}
            </AppText>
          </View>
          <PetAnchor id="coin.walletLink" route="/arena" subTab="stake_duel">
            <Pressable onPress={() => router.push('/wallet')} style={styles.walletBtn} accessibilityRole="button">
              <Ionicons name="wallet-outline" size={14} color={palette.amber} />
              <AppText weight="bold" size={12} color={palette.amber}>Wallet</AppText>
            </Pressable>
          </PetAnchor>
        </View>
      </PetAnchor>

      {offersQ.isLoading ? (
        <Loading theme={arena} />
      ) : offersQ.error ? (
        <ErrorState theme={arena} error={offersQ.error} onRetry={offersQ.refetch} />
      ) : !offersQ.data?.length ? (
        <StateView theme={arena} icon="flash-off-outline" title={t('coinDuels.none')} />
      ) : (
        <PetAnchor id="coin.offers" route="/arena" subTab="stake_duel">
          <View style={{ gap: 12 }}>
            {offersQ.data.map((o, idx) => {
              const canAfford = available !== null && available >= o.entryCoins;
              const full = o.openRooms + o.waitingRooms === 0;
              const resume = Boolean(o.myRoom);

              const card = (
                <View key={o.id} style={styles.offerCard}>
                  <View style={styles.cardTop}>
                    <View style={{ flex: 1, gap: 3 }}>
                      <AppText weight="extrabold" size={16} color="#FFFFFF" numberOfLines={2}>
                        {L(o.titleEn, o.titleHi)}
                      </AppText>
                      <AppText size={12} color="rgba(255,255,255,0.68)">
                        {t('coinDuels.questions', { q: o.questionCount, s: o.secondsPerQuestion })}
                        {o.examName ? ` · ${L(o.examName.en, o.examName.hi)}` : ''}
                        {o.subjectName ? ` · ${L(o.subjectName.en, o.subjectName.hi)}` : ''}
                        {o.topicName ? ` · ${L(o.topicName.en, o.topicName.hi)}` : ''}
                      </AppText>
                    </View>
                    <View style={styles.badgeRow}>
                      {o.difficulty && (
                        <View style={styles.tagPill}><AppText size={11} weight="bold" color="#CBD5E1">{o.difficulty}</AppText></View>
                      )}
                    </View>
                  </View>

                  <View style={styles.stakesRow}>
                    <View style={styles.stakeCol}>
                      <AppText size={11} color="rgba(255,255,255,0.6)">{t('coinDuels.entry')}</AppText>
                      <View style={styles.coinVal}>
                        <CoinIcon size={15} />
                        <AppText numeric weight="extrabold" size={18} color="#FFFFFF">{fmtCoins(o.entryCoins)}</AppText>
                      </View>
                    </View>
                    <Ionicons name="arrow-forward" size={16} color="rgba(255,255,255,0.35)" />
                    <View style={styles.stakeCol}>
                      <AppText size={11} color="rgba(255,255,255,0.6)">{t('coinDuels.prize')}</AppText>
                      <View style={styles.coinVal}>
                        <CoinIcon size={15} />
                        <AppText numeric weight="extrabold" size={18} color={palette.green}>{fmtCoins(o.prizeCoins)}</AppText>
                      </View>
                    </View>
                  </View>

                  <AppText size={11} color="rgba(255,255,255,0.6)">
                    {t('coinDuels.openRooms', { n: o.openRooms })} · {t('coinDuels.waitingRooms', { n: o.waitingRooms })}
                  </AppText>

                  {!o.eligible ? (
                    <AppText size={12} color="#FCA5A5">{L(o.ineligibleReasonEn, o.ineligibleReasonHi) || t('coinDuels.notEligible')}</AppText>
                  ) : resume ? (
                    <PetAnchor id="coin.joinOffer" route="/arena" subTab="stake_duel">
                      <Button title={t('coinDuels.inRoom')} variant="light" onPress={() => resumeRoom(o)} />
                    </PetAnchor>
                  ) : (
                    <>
                      <PetAnchor id="coin.joinOffer" route="/arena" subTab="stake_duel">
                        <Button
                          title={full ? t('coinDuels.full') : joinMut.isPending ? t('coinDuels.joining') : t('coinDuels.join', { coins: o.entryCoins })}
                          disabled={full || !canAfford || joinMut.isPending}
                          onPress={() => joinMut.mutate(o)}
                        />
                      </PetAnchor>
                      {available !== null && !canAfford && (
                        <PetAnchor id="coin.shortfallTopup" route="/arena" subTab="stake_duel">
                          <Pressable
                            accessibilityRole="button"
                            style={{ minHeight: 44, justifyContent: 'center' }}
                            onPress={() => {
                              trackTelemetryFunnel('coin_duel', 'shortfall_topup', '/arena', { offerId: o.id });
                              emitPetIntent({
                                type: 'coin_shortfall',
                                kind: 'duel',
                                slugOrId: o.id,
                                titleEn: o.titleEn,
                                titleHi: o.titleHi,
                                verifiedPriceCoins: o.entryCoins,
                                availableCoins: available,
                                earnedOnly,
                                returnTo: '/arena?tab=stake_duel',
                                timestamp: Date.now(),
                              });
                            }}
                          >
                            <AppText size={12} color="#FCD34D" weight="semibold">
                              {earnedOnly
                                ? t('coinDuels.earnedOnly')
                                : t('coinDuels.needCoins', { coins: o.entryCoins })}
                            </AppText>
                          </Pressable>
                        </PetAnchor>
                      )}
                    </>
                  )}
                </View>
              );
              return idx === 0 ? (
                <PetAnchor key={o.id} id="coin.offerCard" route="/arena" subTab="stake_duel">
                  {card}
                </PetAnchor>
              ) : (
                card
              );
            })}
          </View>
        </PetAnchor>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  pad: {},
  wrap: { gap: 14 },
  policyStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: arena.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arena.border,
    padding: 14,
  },
  walletBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: 'rgba(245,158,11,0.14)',
  },
  offerCard: {
    backgroundColor: arena.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arena.border,
    padding: 16,
    gap: 12,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  badgeRow: { flexDirection: 'row', gap: 6 },
  tagPill: { backgroundColor: arena.surfaceAlt, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  stakesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(255,255,255,0.04)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.sm,
  },
  stakeCol: { gap: 2 },
  coinVal: { flexDirection: 'row', alignItems: 'center', gap: 5 },
});
