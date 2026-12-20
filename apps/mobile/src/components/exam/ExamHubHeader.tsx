import { Ionicons } from '@expo/vector-icons';
import { EXAM_HUB_MODULES, type ExamHubDto, type ExamHubModuleKey } from '@testwise/shared';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { resolveMediaUrl } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { resolveExamVisual } from '../../lib/icons';
import { PetHelpButton, usePetAvailable } from '../../pet/PetProvider';
import { PetAnchor } from '../../pet/anchors';
import { arenaLight, obsidian, radius } from '../../theme/tokens';
import { AppText, MIN_TOUCH_TARGET } from '../ui';

const MODULE_ICONS: Record<ExamHubModuleKey, keyof typeof Ionicons.glyphMap> = {
  OVERVIEW: 'compass-outline',
  SYLLABUS: 'git-branch-outline',
  PRACTICE: 'flash-outline',
  SERIES: 'layers-outline',
  PYQ: 'document-text-outline',
  COMPETE: 'trophy-outline',
  INSIGHTS: 'analytics-outline',
};

export function ExamHubHeader({
  hub,
  following,
  followBusy,
  onToggleFollow,
  compactWidth,
}: {
  hub: ExamHubDto;
  following: boolean;
  followBusy: boolean;
  onToggleFollow: () => void;
  compactWidth: boolean;
}) {
  const { t } = useTranslation();
  const L = useLocalized();
  const petAvailable = usePetAvailable();
  const { exam, stats } = hub;
  const cfg = exam.hubConfig;
  const visual = resolveExamVisual(exam);
  const accentHex = exam.heroColor || exam.color || visual.color;
  const imgUri = resolveMediaUrl(exam.imageUrl);

  const pills: { icon: keyof typeof Ionicons.glyphMap; label: string }[] = [];
  if (cfg?.totalQuestions) {
    pills.push({ icon: 'help-circle-outline', label: t('tournament.questions', { count: cfg.totalQuestions }) });
  }
  if (cfg?.totalMarks) {
    pills.push({ icon: 'ribbon-outline', label: t('exam.totalMarks', { count: cfg.totalMarks }) });
  }
  if (cfg?.durationMinutes) {
    pills.push({ icon: 'time-outline', label: t('tournament.minutes', { count: cfg.durationMinutes }) });
  }
  if (stats.pyqCount > 0) {
    pills.push({ icon: 'document-text-outline', label: `${stats.pyqCount.toLocaleString('en-IN')} PYQs` });
  }
  if (stats.seriesCount > 0) {
    pills.push({ icon: 'layers-outline', label: t('store.seriesCount', { count: stats.seriesCount }) });
  }
  if (hub.syllabus.length > 0) {
    pills.push({ icon: 'book-outline', label: `${hub.syllabus.length} ${hub.syllabus.length === 1 ? 'Subject' : 'Subjects'}` });
  }

  return (
    <PetAnchor id="examHub.header" route={`/exams/${exam.slug}`} label={L(exam.nameEn, exam.nameHi) ?? undefined}>
      <View style={[styles.obsidianBand, { paddingHorizontal: compactWidth ? 14 : 20 }]}>
      <View style={[styles.accentGlow, { backgroundColor: accentHex + '22' }]} pointerEvents="none" />
      <View style={styles.inner}>
        {/* Top Nav Row */}
        <View style={styles.navRow}>
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
            accessibilityRole="button"
            accessibilityLabel={t('common.back')}
            style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.78 }]}
          >
            <Ionicons name="arrow-back" size={20} color={obsidian.text} />
          </Pressable>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {petAvailable && <PetHelpButton dark />}
            <PetAnchor id="examHub.follow" route={`/exams/${exam.slug}`} label={t('examHub.follow')}>
              <Pressable
                onPress={onToggleFollow}
                disabled={followBusy}
                accessibilityRole="button"
                accessibilityState={{ selected: following }}
                style={({ pressed }) => [
                  styles.followBtn,
                  following && styles.followBtnActive,
                  pressed && { opacity: 0.85 },
                ]}
              >
                {followBusy ? (
                  <ActivityIndicator size="small" color={following ? obsidian.bg : obsidian.text} />
                ) : (
                  <Ionicons
                    name={following ? 'checkmark-circle' : 'add-circle-outline'}
                    size={16}
                    color={following ? obsidian.bg : obsidian.accent}
                  />
                )}
                <AppText
                  weight="extrabold"
                  size={13}
                  color={following ? obsidian.bg : obsidian.text}
                >
                  {following ? t('examHub.following') : t('examHub.follow')}
                </AppText>
              </Pressable>
            </PetAnchor>
          </View>
        </View>

        {/* Identity Row */}
        <View style={styles.identityRow}>
          {imgUri ? (
            <Image source={{ uri: imgUri }} style={styles.coverImg} resizeMode="cover" />
          ) : (
            <View style={[styles.emblemBox, { borderColor: accentHex + '55', backgroundColor: accentHex + '22' }]}>
              <Ionicons name={visual.icon} size={26} color="#FFFFFF" />
            </View>
          )}
          <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
            <View style={styles.titleRow}>
              <AppText weight="extrabold" size={compactWidth ? 20 : 24} color={obsidian.text} accessibilityRole="header" style={{ flexShrink: 1 }}>
                {L(exam.nameEn, exam.nameHi)}
              </AppText>
              <View style={styles.betaPill} accessibilityLabel={`${t('examHub.hubEyebrow')} ${t('examHub.betaBadge')}`}>
                <View style={styles.betaDot} />
                <AppText weight="extrabold" size={10} color="#FDE68A" style={{ letterSpacing: 0.7 }}>
                  {t('examHub.betaBadge')}
                </AppText>
              </View>
            </View>
            <AppText size={13} color={obsidian.textMuted} numberOfLines={2}>
              {exam.taglineEn || exam.taglineHi
                ? L(exam.taglineEn ?? null, exam.taglineHi ?? null)
                : t('examHub.betaSubtitle')}
            </AppText>
          </View>
        </View>

        {/* Pattern & Resource Summary Pills */}
        {pills.length > 0 && (
          <View style={styles.pillsRow}>
            {pills.map((p, idx) => (
              <View key={idx} style={styles.statPill}>
                <Ionicons name={p.icon} size={13} color={obsidian.accent} />
                <AppText numeric weight="bold" size={12} color={obsidian.text}>
                  {p.label}
                </AppText>
              </View>
            ))}
          </View>
        )}
      </View>
    </View>
    </PetAnchor>
  );
}

export function ExamModuleSwitcher({
  enabledModules,
  activeModule,
  onSelect,
  compactWidth,
}: {
  enabledModules: ExamHubModuleKey[];
  activeModule: ExamHubModuleKey;
  onSelect: (m: ExamHubModuleKey) => void;
  compactWidth: boolean;
}) {
  const { t } = useTranslation();
  const valid = enabledModules.length ? enabledModules : [...EXAM_HUB_MODULES];
  return (
    <PetAnchor id="examHub.tabs" style={styles.stickyShell}>
      <View style={styles.stickyObsidianBacking} />
      <View style={[styles.stickyAlabasterLip, { paddingHorizontal: compactWidth ? 14 : 20 }]}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.switcherScroll}
        >
          {valid.map((mod) => {
            const active = mod === activeModule;
            return (
              <Pressable
                key={mod}
                onPress={() => onSelect(mod)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                aria-selected={active}
                style={({ pressed }) => [
                  styles.modTab,
                  compactWidth && styles.modTabCompact,
                  active && styles.modTabActive,
                  pressed && { opacity: 0.84 },
                ]}
              >
                <Ionicons
                  name={MODULE_ICONS[mod]}
                  size={15}
                  color={active ? obsidian.text : arenaLight.textMuted}
                />
                <AppText
                  weight={active ? 'extrabold' : 'semibold'}
                  size={13}
                  color={active ? obsidian.text : arenaLight.textMuted}
                >
                  {t(`examHub.modules.${mod}`)}
                </AppText>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </PetAnchor>
  );
}

const styles = StyleSheet.create({
  obsidianBand: {
    backgroundColor: obsidian.bg,
    paddingTop: 14,
    paddingBottom: 38,
    position: 'relative',
    overflow: 'hidden',
  },
  accentGlow: {
    position: 'absolute',
    right: -60,
    top: -60,
    width: 240,
    height: 240,
    borderRadius: 120,
    opacity: 0.45,
    ...(Platform.OS === 'web'
      ? { filter: 'blur(40px)' }
      : null),
  },
  inner: {
    width: '100%',
    maxWidth: 1080,
    alignSelf: 'center',
    gap: 14,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  backBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: 14,
    backgroundColor: obsidian.surface,
    borderWidth: 1,
    borderColor: obsidian.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  followBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: obsidian.surface,
    borderWidth: 1,
    borderColor: obsidian.border,
  },
  followBtnActive: {
    backgroundColor: obsidian.accent,
    borderColor: obsidian.accent,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  betaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(245, 184, 65, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(245, 184, 65, 0.42)',
    flexShrink: 0,
  },
  betaDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#F5B841',
  },
  coverImg: {
    width: 58,
    height: 58,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: obsidian.border,
  },
  emblemBox: {
    width: 58,
    height: 58,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  pillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  statPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: obsidian.surface,
    borderWidth: 1,
    borderColor: obsidian.border,
  },
  stickyShell: {
    zIndex: 20,
    backgroundColor: obsidian.bg,
  },
  stickyObsidianBacking: {
    height: 20,
    backgroundColor: obsidian.bg,
  },
  stickyAlabasterLip: {
    backgroundColor: arenaLight.bg,
    marginTop: -20,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: arenaLight.border,
  },
  switcherScroll: {
    maxWidth: 1080,
    width: '100%',
    alignSelf: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  modTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  modTabCompact: {
    minHeight: 40,
    paddingHorizontal: 11,
    gap: 5,
  },
  modTabActive: {
    backgroundColor: obsidian.bg,
    borderColor: obsidian.bg,
  },
});
