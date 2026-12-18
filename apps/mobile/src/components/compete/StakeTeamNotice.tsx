import { Ionicons } from '@expo/vector-icons';
import type { PaidDuelRoomSummaryDto } from '@testwise/shared';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { MotionCue } from '../Motion';
import { AppText } from '../ui';

export function StakeTeamNotice({ room }: { room?: PaidDuelRoomSummaryDto | null }) {
  const { t } = useTranslation();
  if (!room?.startsAt || !room.teams || !room.humanCounts ||
      !['WAITING', 'MATCHED'].includes(room.status)) return null;

  const short = (['A', 'B'] as const).filter((side) => room.humanCounts![side] < room.playersPerSide);
  if (!short.length) return null;
  const names = short.map((side) => room.teams![side].name).join(', ');
  const minimum = room.minimumHumans ?? room.playersPerSide;
  const fragile = short.filter((side) => room.departureCancels?.[side]);
  const mySide = room.mySeat?.side;
  const ownTeamShort = mySide && short.includes(mySide);
  const projectedPrize = mySide ? room.projectedWinCoins?.[mySide] : undefined;
  const leaveCanDisband = Boolean(mySide && room.departureCancels?.[mySide]);

  return (
    <MotionCue trigger={names} entrance duration={160} style={styles.notice} accessibilityLiveRegion="polite">
      <Ionicons name="alert-circle-outline" size={18} color="#FCD34D" />
      <View style={styles.copy}>
        <AppText weight="extrabold" size={13} color="#FDE68A">{t('coinDuels.shortTeam', { teams: names })}</AppText>
        <AppText size={12} color="#F8E6AD">{t('coinDuels.minimumTeam', { count: minimum })}</AppText>
        {fragile.length > 0 && (
          <AppText size={12} color="#F8E6AD">
            {t('coinDuels.departureRule', { teams: fragile.map((side) => room.teams![side].name).join(', ') })}
          </AppText>
        )}
        {ownTeamShort && (
          <AppText size={12} color="#F8E6AD">
            {t(room.fillWithBots ? 'coinDuels.shortTeamBot' : 'coinDuels.shortTeamRisk')}
          </AppText>
        )}
        {projectedPrize !== undefined && room.humanCounts.A >= minimum && room.humanCounts.B >= minimum && (
          <AppText numeric weight="bold" size={12} color="#FDE68A">
            {t('coinDuels.projectedTeamPrize', { coins: projectedPrize })}
          </AppText>
        )}
        {ownTeamShort && (
          <AppText size={12} color="#F8E6AD">
            {t(leaveCanDisband ? 'coinDuels.leaveDisbands' : 'coinDuels.canWithdrawBeforeStart')}
          </AppText>
        )}
      </View>
    </MotionCue>
  );
}

const styles = StyleSheet.create({
  notice: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#785B29', backgroundColor: '#302719' },
  copy: { flex: 1, minWidth: 0, gap: 5 },
});
