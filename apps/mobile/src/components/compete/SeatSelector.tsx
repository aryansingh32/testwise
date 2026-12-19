import { Ionicons } from '@expo/vector-icons';
import type { DuelRoomSeatDto, StakeRoomInstanceDto } from '@testwise/shared';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppText, MIN_TOUCH_TARGET } from '../ui';
import { arenaLight, obsidian } from '../../theme/tokens';

export interface SelectedSeatDraft {
  roomId: string;
  side: 'A' | 'B';
  slotNumber: number;
}

export function SeatSelector({
  room,
  selectedSeat,
  eligible,
  onSelectSeat,
}: {
  room: StakeRoomInstanceDto;
  selectedSeat: SelectedSeatDraft | null;
  eligible: boolean;
  onSelectSeat: (draft: SelectedSeatDraft | null) => void;
}) {
  const { t } = useTranslation();
  const perSide = room.playersPerSide;
  const sideATitle = room.teams?.A?.name ?? (perSide === 1 ? 'Player A' : 'Team A');
  const sideBTitle = room.teams?.B?.name ?? (perSide === 1 ? 'Player B' : 'Team B');

  const seatBySlot = new Map<number, DuelRoomSeatDto>();
  for (const s of room.seats) {
    seatBySlot.set(s.slotNumber, s);
  }

  const roomAllowsBooking = room.canJoin && eligible && !room.mySeat;

  const renderSlot = (slotNumber: number, side: 'A' | 'B') => {
    const occupied = seatBySlot.get(slotNumber);
    const isMe = Boolean(occupied?.isMe);
    const isSelected = Boolean(
      selectedSeat && selectedSeat.roomId === room.id && selectedSeat.slotNumber === slotNumber,
    );
    const isOpen = !occupied;
    const interactive = isOpen && roomAllowsBooking;

    let statusLabel = t('stake.seatAvailable');
    let icon: keyof typeof Ionicons.glyphMap = 'add-circle-outline';
    let iconColor = arenaLight.textMuted;
    let borderColor = arenaLight.border;
    let bg = arenaLight.surface;

    if (isMe) {
      statusLabel = t('stake.seatYours');
      icon = 'checkmark-circle';
      iconColor = '#047857';
      borderColor = '#10B981';
      bg = '#ECFDF5';
    } else if (occupied) {
      statusLabel = occupied.displayName || t('stake.seatOccupied');
      icon = occupied.isBot ? 'hardware-chip-outline' : 'person-outline';
      iconColor = arenaLight.textFaint;
      borderColor = arenaLight.border;
      bg = arenaLight.surfaceAlt;
    } else if (isSelected) {
      statusLabel = t('stake.seatSelected');
      icon = 'checkmark-circle';
      iconColor = obsidian.text;
      borderColor = obsidian.bg;
      bg = obsidian.bg;
    } else if (!roomAllowsBooking) {
      statusLabel = t('stake.seatLocked');
      icon = 'lock-closed-outline';
      iconColor = arenaLight.textFaint;
      borderColor = arenaLight.border;
      bg = arenaLight.surfaceAlt;
    }

    const seatDisplayTitle =
      perSide === 1
        ? `Player ${side}`
        : `Seat ${slotNumber <= perSide ? slotNumber : slotNumber - perSide}`;
    const accessibilityText = `${side === 'A' ? sideATitle : sideBTitle}, ${seatDisplayTitle}, ${statusLabel}`;

    return (
      <Pressable
        key={slotNumber}
        disabled={!interactive && !isSelected}
        onPress={() => {
          if (isSelected) {
            onSelectSeat(null);
          } else if (interactive) {
            onSelectSeat({ roomId: room.id, side, slotNumber });
          }
        }}
        accessibilityRole="button"
        accessibilityState={{ selected: isSelected, disabled: !interactive && !isSelected }}
        accessibilityLabel={accessibilityText}
        style={({ pressed }) => [
          styles.slot,
          { backgroundColor: bg, borderColor },
          pressed && interactive && { opacity: 0.88 },
        ]}
        testID={`seat-slot-${slotNumber}`}
      >
        <Ionicons name={icon} size={18} color={iconColor} />
        <View style={styles.slotBody}>
          <AppText
            weight="bold"
            size={13}
            color={isSelected ? '#FFFFFF' : occupied && !isMe ? '#475569' : arenaLight.text}
            numberOfLines={1}
          >
            {seatDisplayTitle}
          </AppText>
          <AppText
            weight="medium"
            size={12}
            color={isSelected ? '#E2E8F0' : isMe ? '#047857' : arenaLight.textFaint}
            numberOfLines={1}
          >
            {statusLabel}
          </AppText>
        </View>
        {occupied?.rating != null && !isMe && (
          <AppText numeric weight="semibold" size={12} color={arenaLight.textFaint}>
            {occupied.rating}
          </AppText>
        )}
      </Pressable>
    );
  };

  const slotsA = Array.from({ length: perSide }, (_, i) => i + 1);
  const slotsB = Array.from({ length: perSide }, (_, i) => perSide + i + 1);

  return (
    <View style={styles.wrap} testID="stake-seat-selector">
      <View style={styles.headerRow}>
        <AppText weight="bold" size={11} color={arenaLight.textFaint} style={styles.eyebrow}>
          {(perSide === 1 ? t('stake.playerVsPlayer') : t('stake.teamSelectionTitle')).toUpperCase()}
        </AppText>
        <AppText numeric weight="semibold" size={12} color={arenaLight.textFaint}>
          {room.filledPlayers}/{room.maxPlayers} filled
        </AppText>
      </View>

      {!room.canJoin && room.unavailableReason && !room.mySeat ? (
        <View style={styles.noticeStrip}>
          <Ionicons name="information-circle-outline" size={16} color="#B45309" />
          <AppText weight="medium" size={13} color="#78350F" style={{ flex: 1 }}>
            {room.unavailableReason}
          </AppText>
        </View>
      ) : null}

      <View style={styles.sidesRow}>
        <View style={styles.teamCol}>
          <View style={styles.teamHeader}>
            <View style={[styles.teamDot, { backgroundColor: '#1D4ED8' }]} />
            <AppText weight="bold" size={13} color={arenaLight.text} numberOfLines={1} style={{ flex: 1 }}>
              {sideATitle}
            </AppText>
            <AppText numeric weight="semibold" size={12} color={arenaLight.textFaint}>
              {t('stake.teamSeatsCount', { filled: room.teamAFilled, total: perSide })}
            </AppText>
          </View>
          <View style={styles.slotsList}>{slotsA.map((s) => renderSlot(s, 'A'))}</View>
        </View>

        <View style={styles.teamCol}>
          <View style={styles.teamHeader}>
            <View style={[styles.teamDot, { backgroundColor: '#B45309' }]} />
            <AppText weight="bold" size={13} color={arenaLight.text} numberOfLines={1} style={{ flex: 1 }}>
              {sideBTitle}
            </AppText>
            <AppText numeric weight="semibold" size={12} color={arenaLight.textFaint}>
              {t('stake.teamSeatsCount', { filled: room.teamBFilled, total: perSide })}
            </AppText>
          </View>
          <View style={styles.slotsList}>{slotsB.map((s) => renderSlot(s, 'B'))}</View>
        </View>
      </View>

      {/* State Legend (icons + labels, high contrast on Alabaster) */}
      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <Ionicons name="add-circle-outline" size={14} color={arenaLight.textMuted} />
          <AppText size={12} color={arenaLight.textMuted}>{t('stake.seatAvailable')}</AppText>
        </View>
        <View style={styles.legendItem}>
          <Ionicons name="checkmark-circle" size={14} color={obsidian.bg} />
          <AppText size={12} color={arenaLight.textMuted}>{t('stake.seatSelected')}</AppText>
        </View>
        <View style={styles.legendItem}>
          <Ionicons name="person-outline" size={14} color="#64748B" />
          <AppText size={12} color={arenaLight.textMuted}>{t('stake.seatOccupied')}</AppText>
        </View>
        <View style={styles.legendItem}>
          <Ionicons name="checkmark-circle" size={14} color="#047857" />
          <AppText size={12} color={arenaLight.textMuted}>{t('stake.seatYours')}</AppText>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  eyebrow: { letterSpacing: 0.7 },
  noticeStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  sidesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  teamCol: {
    flex: 1,
    minWidth: 210,
    gap: 8,
    backgroundColor: arenaLight.bg,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 12,
  },
  teamHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 2,
  },
  teamDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  slotsList: {
    gap: 8,
  },
  slot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
  },
  slotBody: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
    paddingTop: 2,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
});
