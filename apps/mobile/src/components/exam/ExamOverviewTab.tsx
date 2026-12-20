import { Ionicons } from '@expo/vector-icons';
import type { BannerDto, ExamHubDateItem, ExamHubDto } from '@testwise/shared';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Image, Linking, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { resolveMediaUrl } from '../../lib/api';
import { formatDateTime, useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { PetAnchor } from '../../pet/anchors';
import { arenaLight, obsidian, palette, radius } from '../../theme/tokens';
import { ProgressBar } from '../home/ProgressBar';
import { SeriesCard } from '../SeriesCard';
import { AppText, Button, MIN_TOUCH_TARGET } from '../ui';

const DATE_KIND_STYLE: Record<ExamHubDateItem['kind'], { bg: string; fg: string; labelKey: string }> = {
  EXAM: { bg: '#FEE2E2', fg: '#B91C1C', labelKey: 'examHub.dateKinds.EXAM' },
  REGISTRATION: { bg: '#DBEAFE', fg: '#1D4ED8', labelKey: 'examHub.dateKinds.REGISTRATION' },
  RESULT: { bg: '#ECFDF5', fg: '#047857', labelKey: 'examHub.dateKinds.RESULT' },
  UPDATE: { bg: '#FFFBEB', fg: '#B45309', labelKey: 'examHub.dateKinds.UPDATE' },
};

const SUBJECT_ACCENTS = ['#1D4ED8', '#047857', '#B45309', '#7C3AED', '#0F766E', '#BE123C'];

function openBanner(b: BannerDto) {
  if (b.linkType === 'TOURNAMENT' && b.linkTarget) router.push({ pathname: '/tournament/[slug]', params: { slug: b.linkTarget } });
  else if (b.linkType === 'SERIES' && b.linkTarget) router.push({ pathname: '/series/[slug]', params: { slug: b.linkTarget } });
  else if (b.linkType === 'URL' && b.linkTarget) void Linking.openURL(b.linkTarget);
  else if (b.linkType === 'EXAM' && b.linkTarget) router.push({ pathname: '/exams/[slug]', params: { slug: b.linkTarget } } as never);
}

export function ExamOverviewTab({
  hub,
  onStartPractice,
  onSelectModule,
  onOpenPyqYear,
}: {
  hub: ExamHubDto;
  onStartPractice?: () => void;
  onSelectModule: (m: ExamHubDto['exam']['hubConfig']['enabledModules'][number]) => void;
  onOpenPyqYear?: (year: number) => void;
}) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { language } = useSession();
  const { width } = useWindowDimensions();
  const isWide = width >= 760;
  const { exam, stats, banners, syllabus, pyqFacets, series, competitions } = hub;
  const cfg = exam.hubConfig;

  const description = L(exam.descriptionEn ?? null, exam.descriptionHi ?? null);
  const patternSummary = L(cfg?.patternSummaryEn ?? null, cfg?.patternSummaryHi ?? null);
  const negativeNote = L(cfg?.negativeMarkingNoteEn ?? null, cfg?.negativeMarkingNoteHi ?? null);
  const eligibility = L(cfg?.eligibilityEn ?? null, cfg?.eligibilityHi ?? null);
  const promoNote = L(cfg?.promoNoteEn ?? null, cfg?.promoNoteHi ?? null);

  const recentYears = [...pyqFacets.years].sort((a, b) => b.year - a.year).slice(0, 6);
  const previewSeries = series.slice(0, 2);
  const competeCount =
    (competitions.tournaments?.length ?? 0) +
    (competitions.stakeCategories?.length ?? 0) +
    (competitions.quizBattleEnabled ? 1 : 0);

  return (
    <View style={styles.root}>
      {/* Official Exam Hub Banners */}
      {banners.length > 0 && (
        <View style={{ gap: 10 }}>
          {banners.map((b) => {
            const imgUri = resolveMediaUrl(b.imageUrl);
            const actionable = b.linkType !== 'NONE' && Boolean(b.linkTarget);
            return (
              <Pressable
                key={b.id}
                disabled={!actionable}
                onPress={() => openBanner(b)}
                style={({ pressed }) => [
                  styles.bannerCard,
                  { backgroundColor: b.color || obsidian.bg },
                  pressed && actionable && { opacity: 0.9 },
                ]}
              >
                {imgUri ? (
                  <>
                    <Image source={{ uri: imgUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                    <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(15,23,42,0.52)' }]} />
                  </>
                ) : null}
                <View style={{ gap: 4, flex: 1 }}>
                  {b.tagEn ? (
                    <AppText weight="bold" size={11} color="#FDE68A" style={{ textTransform: 'uppercase' }}>
                      {L(b.tagEn, b.tagHi)}
                    </AppText>
                  ) : null}
                  <AppText weight="extrabold" size={17} color="#FFFFFF">
                    {L(b.titleEn, b.titleHi)}
                  </AppText>
                  {b.subtitleEn ? (
                    <AppText size={12.5} color="rgba(255,255,255,0.9)">
                      {L(b.subtitleEn, b.subtitleHi)}
                    </AppText>
                  ) : null}
                </View>
                {b.ctaEn ? (
                  <View style={styles.bannerCta}>
                    <AppText weight="bold" size={12} color={obsidian.bg}>
                      {L(b.ctaEn, b.ctaHi)}
                    </AppText>
                    <Ionicons name="arrow-forward" size={12} color={obsidian.bg} />
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      )}

      {/* Promo Note */}
      {promoNote ? (
        <View style={styles.promoStrip}>
          <Ionicons name="sparkles-outline" size={16} color="#92400E" />
          <AppText weight="semibold" size={13} color="#78350F" style={{ flex: 1 }}>
            {promoNote}
          </AppText>
        </View>
      ) : null}

      {/* Real User Progress Card — single flat surface with hairline dividers (no nested boxes) */}
      <PetAnchor id="examHub.progress" route={`/exams/${exam.slug}`} style={{ width: '100%' }}>
      <View style={styles.card}>
        <View style={styles.cardHead}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText weight="extrabold" size={16} color={arenaLight.text}>
              {t('examHub.progressTitle')}
            </AppText>
          </View>
          {stats.unresolvedMistakes > 0 && (
            <Pressable
              onPress={() => router.push({ pathname: '/mistakes', params: { examId: hub.exam.id } })}
              style={styles.mistakesPill}
              accessibilityRole="button"
            >
              <Ionicons name="alert-circle-outline" size={13} color="#B91C1C" />
              <AppText numeric weight="bold" size={12} color="#B91C1C">
                {t('examHub.unresolvedCount', { count: stats.unresolvedMistakes })}
              </AppText>
            </Pressable>
          )}
        </View>

        <View style={[styles.statsBand, isWide && styles.statsBandWide]}>
          <View style={styles.statsRow}>
            <View style={styles.statCell}>
              <AppText numeric weight="extrabold" size={22} color={arenaLight.text}>
                {stats.totalQuestions.toLocaleString('en-IN')}
              </AppText>
              <AppText size={12} color={arenaLight.textMuted}>
                {t('examHub.totalBank')}
              </AppText>
            </View>
            <View style={styles.hairlineVert} />
            <View style={styles.statCell}>
              <AppText numeric weight="extrabold" size={22} color={arenaLight.text}>
                {stats.attemptedQuestions.toLocaleString('en-IN')}
              </AppText>
              <AppText size={12} color={arenaLight.textMuted}>
                {t('examHub.attempted')}
              </AppText>
            </View>
            <View style={styles.hairlineVert} />
            <View style={styles.statCell}>
              <AppText
                numeric
                weight="extrabold"
                size={22}
                color={stats.accuracy != null ? '#047857' : arenaLight.textFaint}
              >
                {stats.accuracy != null ? `${Math.round(stats.accuracy)}%` : '—'}
              </AppText>
              <AppText size={12} color={arenaLight.textMuted}>
                {t('result.accuracy')}
              </AppText>
            </View>
          </View>

          <View style={[styles.actionGroup, isWide && styles.actionGroupWide]}>
            {onStartPractice && (
              <Button
                title={t('examHub.startPracticeCta')}
                icon="play-outline"
                size="md"
                onPress={onStartPractice}
                style={isWide ? styles.wideBtn : { flex: 1, minWidth: 140 }}
              />
            )}
            {cfg.enabledModules.includes('SYLLABUS') && (
              <Button
                title={t('examHub.viewSyllabusCta')}
                variant="secondary"
                size="md"
                onPress={() => onSelectModule('SYLLABUS')}
                style={isWide ? styles.wideBtn : { flex: 1, minWidth: 140 }}
              />
            )}
          </View>
        </View>
      </View>
      </PetAnchor>

      {/* Syllabus Subject Snapshot Grid */}
      {syllabus.length > 0 && cfg.enabledModules.includes('SYLLABUS') && (
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHead}>
            <AppText weight="extrabold" size={16} color={arenaLight.text}>
              {t('examHub.subjectsSnapshotTitle')}
            </AppText>
            <Pressable
              onPress={() => onSelectModule('SYLLABUS')}
              accessibilityRole="button"
              style={styles.sectionAction}
            >
              <AppText weight="bold" size={12.5} color="#92400E">
                {t('examHub.viewSyllabusCta')} ›
              </AppText>
            </Pressable>
          </View>
          <View style={styles.subjectsGrid}>
            {syllabus.map((sub, idx) => {
              const accent = SUBJECT_ACCENTS[idx % SUBJECT_ACCENTS.length];
              const pct =
                sub.questionCount > 0
                  ? Math.min(100, Math.round((sub.attemptedCount / sub.questionCount) * 100))
                  : 0;
              return (
                <Pressable
                  key={sub.id}
                  onPress={() => onSelectModule('SYLLABUS')}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.subjectCard,
                    isWide ? styles.subjectCardWide : styles.subjectCardMobile,
                    pressed && { opacity: 0.86 },
                  ]}
                >
                  <View style={styles.subjectTop}>
                    <View style={[styles.subjectDot, { backgroundColor: accent }]} />
                    <AppText weight="extrabold" size={14.5} color={arenaLight.text} numberOfLines={1} style={{ flex: 1 }}>
                      {L(sub.nameEn, sub.nameHi)}
                    </AppText>
                    <Ionicons name="chevron-forward" size={15} color="#94A3B8" />
                  </View>
                  <AppText numeric size={12} color={arenaLight.textMuted}>
                    {t('examHub.subjectMeta', {
                      questions: sub.questionCount.toLocaleString('en-IN') as unknown as number,
                      chapters: sub.totalChapters,
                    })}
                  </AppText>
                  <View style={styles.subjectProgress}>
                    <ProgressBar
                      progressPct={pct}
                      fillColor={accent}
                      trackColor="#EFECE4"
                      height={5}
                    />
                    {sub.attemptedCount > 0 ? (
                      <AppText numeric size={11.5} color={arenaLight.textMuted}>
                        {t('examHub.subjectAttempted', {
                          attempted: sub.attemptedCount.toLocaleString('en-IN') as unknown as number,
                          accuracy: sub.accuracy != null ? Math.round(sub.accuracy) : 0,
                        })}
                      </AppText>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      {/* Two-Column Secondary Studio Row on Wide Screens */}
      {(recentYears.length > 0 || competeCount > 0 || previewSeries.length > 0) && (
        <View style={[styles.bentoRow, isWide && styles.bentoRowWide]}>
          {recentYears.length > 0 && cfg.enabledModules.includes('PYQ') && (
            <View style={[styles.card, isWide && { flex: 1.25 }]}>
              <View style={styles.cardHead}>
                <AppText weight="extrabold" size={15} color={arenaLight.text}>
                  {t('examHub.pyqYearsTitle')}
                </AppText>
                <Pressable
                  onPress={() => onSelectModule('PYQ')}
                  accessibilityRole="button"
                  style={styles.sectionAction}
                >
                  <AppText weight="bold" size={12.5} color="#92400E">
                    {t('examHub.openAllPyqs')} ›
                  </AppText>
                </Pressable>
              </View>
              <View style={styles.yearGrid}>
                {recentYears.map((y) => (
                  <Pressable
                    key={y.year}
                    onPress={() => (onOpenPyqYear ? onOpenPyqYear(y.year) : onSelectModule('PYQ'))}
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.yearChip, pressed && { opacity: 0.8 }]}
                  >
                    <AppText numeric weight="extrabold" size={14} color={obsidian.bg}>
                      {y.year}
                    </AppText>
                    <AppText numeric size={11} color={arenaLight.textMuted}>
                      {t('examHub.pyqYearCount', {
                        count: y.questionCount.toLocaleString('en-IN') as unknown as number,
                      })}
                    </AppText>
                  </Pressable>
                ))}
              </View>
            </View>
          )}

          {competeCount > 0 && cfg.enabledModules.includes('COMPETE') && (
            <View style={[styles.competeCard, isWide && { flex: 1 }]}>
              <View style={styles.competeHead}>
                <View style={styles.competeIcon}>
                  <Ionicons name="trophy" size={17} color={palette.amber} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <AppText weight="extrabold" size={15} color={obsidian.text}>
                    {t('examHub.competePreviewTitle')}
                  </AppText>
                  <AppText size={12} color={obsidian.textMuted}>
                    {t('examHub.competePreviewBody', { count: competeCount })}
                  </AppText>
                </View>
              </View>
              <View style={styles.competeLines}>
                {competitions.quizBattleEnabled && (
                  <View style={styles.competeLine}>
                    <Ionicons name="sparkles-outline" size={14} color={palette.amber} />
                    <AppText numeric size={12.5} color={obsidian.text}>
                      {t('examHub.quizBattleReady', {
                        count: competitions.quizBattleMinQuestions,
                      })}
                    </AppText>
                  </View>
                )}
                {competitions.stakeCategories.length > 0 && (
                  <View style={styles.competeLine}>
                    <Ionicons name="flash-outline" size={14} color={palette.amber} />
                    <AppText numeric size={12.5} color={obsidian.text}>
                      {t('examHub.stakeRoomsCount', { count: competitions.stakeCategories.length })}
                    </AppText>
                  </View>
                )}
                {competitions.tournaments.length > 0 && (
                  <View style={styles.competeLine}>
                    <Ionicons name="ribbon-outline" size={14} color={palette.amber} />
                    <AppText numeric size={12.5} color={obsidian.text}>
                      {t('examHub.tournamentsCount', { count: competitions.tournaments.length })}
                    </AppText>
                  </View>
                )}
              </View>
              <Pressable
                onPress={() => onSelectModule('COMPETE')}
                accessibilityRole="button"
                style={({ pressed }) => [styles.competeBtn, pressed && { opacity: 0.88 }]}
              >
                <AppText weight="extrabold" size={13} color={obsidian.bg}>
                  {t('examHub.openCompeteCta')}
                </AppText>
                <Ionicons name="arrow-forward" size={14} color={obsidian.bg} />
              </Pressable>
            </View>
          )}
        </View>
      )}

      {/* Mapped Test Series Preview */}
      {previewSeries.length > 0 && cfg.enabledModules.includes('SERIES') && (
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHead}>
            <AppText weight="extrabold" size={16} color={arenaLight.text}>
              {t('examHub.seriesPreviewTitle')}
            </AppText>
            <Pressable
              onPress={() => onSelectModule('SERIES')}
              accessibilityRole="button"
              style={styles.sectionAction}
            >
              <AppText weight="bold" size={12.5} color="#92400E">
                {t('examHub.openSeriesCta')} ›
              </AppText>
            </Pressable>
          </View>
          <View style={[styles.seriesRow, isWide && styles.seriesRowWide]}>
            {previewSeries.map((s) => (
              <View key={s.id} style={isWide ? { flex: 1, minWidth: 260 } : { width: '100%' }}>
                <SeriesCard s={s} variant="compact" />
              </View>
            ))}
          </View>
        </View>
      )}

      {/* About & Exam Pattern */}
      {(description || patternSummary || negativeNote || eligibility || cfg.officialWebsiteUrl) && (
        <View style={styles.card}>
          <AppText weight="extrabold" size={15} color={arenaLight.text}>
            {t('examHub.patternAndAbout')}
          </AppText>
          {description ? (
            <AppText size={14} color={arenaLight.text} prose>
              {description}
            </AppText>
          ) : null}
          {patternSummary ? (
            <View style={styles.subBlock}>
              <AppText weight="bold" size={12} color={arenaLight.textFaint}>
                {t('examHub.patternLabel')}
              </AppText>
              <AppText size={13.5} color={arenaLight.text} prose>
                {patternSummary}
              </AppText>
            </View>
          ) : null}
          {negativeNote ? (
            <View style={styles.subBlock}>
              <AppText weight="bold" size={12} color={arenaLight.textFaint}>
                {t('examHub.negativeMarking')}
              </AppText>
              <AppText size={13.5} color={arenaLight.text}>
                {negativeNote}
              </AppText>
            </View>
          ) : null}
          {eligibility ? (
            <View style={styles.subBlock}>
              <AppText weight="bold" size={12} color={arenaLight.textFaint}>
                {t('examHub.eligibilityLabel')}
              </AppText>
              <AppText size={13.5} color={arenaLight.text} prose>
                {eligibility}
              </AppText>
            </View>
          ) : null}
          {cfg.officialWebsiteUrl ? (
            <Pressable
              onPress={() => void Linking.openURL(cfg.officialWebsiteUrl!)}
              style={styles.websiteBtn}
              accessibilityRole="link"
            >
              <Ionicons name="globe-outline" size={16} color="#1D4ED8" />
              <AppText weight="bold" size={13} color="#1D4ED8" numberOfLines={1} style={{ flex: 1 }}>
                {cfg.officialWebsiteUrl}
              </AppText>
              <Ionicons name="open-outline" size={14} color="#1D4ED8" />
            </Pressable>
          ) : null}
        </View>
      )}

      {/* Dates Timeline */}
      {cfg.dates.length > 0 && (
        <View style={styles.card}>
          <AppText weight="extrabold" size={15} color={arenaLight.text}>
            {t('examHub.importantDates')}
          </AppText>
          <View style={{ gap: 10 }}>
            {cfg.dates.map((d, idx) => {
              const kindStyle = DATE_KIND_STYLE[d.kind] ?? DATE_KIND_STYLE.EXAM;
              return (
                <View key={d.id ?? idx} style={styles.dateRow}>
                  <View style={[styles.dateKindPill, { backgroundColor: kindStyle.bg }]}>
                    <AppText weight="bold" size={10.5} color={kindStyle.fg}>
                      {t(kindStyle.labelKey)}
                    </AppText>
                  </View>
                  <AppText weight="semibold" size={13.5} color={arenaLight.text} style={{ flex: 1 }}>
                    {L(d.labelEn, d.labelHi ?? null)}
                  </AppText>
                  <AppText numeric weight="bold" size={12.5} color={arenaLight.textMuted}>
                    {Number.isNaN(Date.parse(d.dateIso)) ? d.dateIso : formatDateTime(d.dateIso, language)}
                  </AppText>
                </View>
              );
            })}
          </View>
        </View>
      )}

      {/* Announcements */}
      {cfg.announcements.length > 0 && (
        <View style={styles.card}>
          <AppText weight="extrabold" size={15} color={arenaLight.text}>
            {t('examHub.announcements')}
          </AppText>
          <View style={{ gap: 10 }}>
            {cfg.announcements.map((a, idx) => (
              <View key={a.id ?? idx} style={styles.annRow}>
                <Ionicons name="megaphone-outline" size={16} color="#B45309" style={{ marginTop: 2 }} />
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText weight="semibold" size={13.5} color={arenaLight.text}>
                    {L(a.titleEn, a.titleHi ?? null)}
                  </AppText>
                  {a.dateIso ? (
                    <AppText numeric size={11.5} color={arenaLight.textFaint}>
                      {Number.isNaN(Date.parse(a.dateIso)) ? a.dateIso : formatDateTime(a.dateIso, language)}
                    </AppText>
                  ) : null}
                </View>
              </View>
            ))}
          </View>
        </View>
      )}

      {/* Honest Beta Build Note */}
      <View style={styles.betaFooter}>
        <View style={styles.betaFooterIcon}>
          <Ionicons name="construct-outline" size={15} color="#92400E" />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <AppText weight="extrabold" size={12.5} color="#78350F">
              {t('examHub.betaBannerTitle')}
            </AppText>
            <View style={styles.betaInlineTag}>
              <AppText weight="extrabold" size={9.5} color="#92400E" style={{ letterSpacing: 0.6 }}>
                {t('examHub.betaBadge')}
              </AppText>
            </View>
          </View>
          <AppText size={12} color="#92400E">
            {t('examHub.betaBannerBody')}
          </AppText>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 16 },
  sectionBlock: { gap: 10 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionAction: {
    minHeight: 36,
    justifyContent: 'center',
  },
  bannerCard: {
    borderRadius: radius.md,
    padding: 16,
    gap: 10,
    minHeight: 112,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bannerCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    flexShrink: 0,
  },
  promoStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    borderRadius: radius.md,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 18,
    gap: 14,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  mistakesPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  statsBand: {
    gap: 16,
  },
  statsBandWide: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 24,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    paddingVertical: 6,
  },
  statCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 8,
  },
  hairlineVert: {
    width: 1,
    height: 36,
    backgroundColor: arenaLight.border,
  },
  actionGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  actionGroupWide: {
    flexWrap: 'nowrap',
    flexShrink: 0,
  },
  wideBtn: {
    minWidth: 148,
    paddingHorizontal: 18,
  },
  subjectsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  subjectCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 14,
    gap: 8,
  },
  subjectCardWide: {
    flexBasis: '31.5%',
    flexGrow: 1,
    minWidth: 220,
  },
  subjectCardMobile: {
    width: '100%',
  },
  subjectTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  subjectDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    flexShrink: 0,
  },
  subjectProgress: {
    gap: 5,
    marginTop: 2,
  },
  bentoRow: {
    gap: 14,
  },
  bentoRowWide: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  yearGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  yearChip: {
    flexBasis: '30%',
    flexGrow: 1,
    minWidth: 92,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#FAF9F5',
    borderWidth: 1,
    borderColor: arenaLight.border,
    alignItems: 'center',
    gap: 2,
  },
  competeCard: {
    backgroundColor: obsidian.bg,
    borderRadius: radius.md,
    padding: 18,
    gap: 14,
    justifyContent: 'space-between',
  },
  competeHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  competeIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: 'rgba(245,184,65,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(245,184,65,0.34)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  competeLines: {
    gap: 6,
  },
  competeLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  competeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 42,
    paddingHorizontal: 16,
    borderRadius: 11,
    backgroundColor: palette.amber,
    alignSelf: 'flex-start',
  },
  seriesRow: {
    gap: 10,
  },
  seriesRowWide: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  subBlock: {
    gap: 3,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#F3F1EC',
  },
  websiteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F5F3EC',
  },
  dateKindPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    flexShrink: 0,
  },
  annRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F5F3EC',
  },
  betaFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 15,
    paddingVertical: 13,
    borderRadius: radius.md,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  betaFooterIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  betaInlineTag: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
    backgroundColor: '#FDE68A',
  },
});
