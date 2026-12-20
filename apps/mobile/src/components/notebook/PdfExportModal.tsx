import { Ionicons } from '@expo/vector-icons';
import {
  NOTEBOOK_PDF_TEMPLATES,
  type MistakeSourceMode,
  type NotebookEntryStatus,
  type NotebookExportPreviewDto,
  type NotebookListResponseDto,
  type NotebookPdfExportInput,
  type NotebookPdfTemplate,
} from '@testwise/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { ApiError, api, downloadNotebookPdf, resolveMediaUrl } from '../../lib/api';
import { useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { arenaLight, obsidian, radius } from '../../theme/tokens';
import { useReducedMotion } from '../Motion';
import { AppText, Button, Chip, MIN_TOUCH_TARGET } from '../ui';

type Scope = 'ALL' | 'CHAPTER' | 'EXAM' | 'SUBJECT' | 'FILTERED';
type ExportLang = 'BILINGUAL' | 'EN' | 'HI';

export function PdfExportModal({
  visible,
  onClose,
  activeChapterKey,
  facets,
  filters,
}: {
  visible: boolean;
  onClose: () => void;
  activeChapterKey: string;
  facets: NotebookListResponseDto['facets'];
  filters: {
    examId?: string | null;
    subjectId?: string | null;
    sourceMode?: MistakeSourceMode | null;
    status?: NotebookEntryStatus | null;
    q?: string;
    bookmarked?: boolean;
    needsRevision?: boolean;
  };
}) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config } = useSession();
  const reduced = useReducedMotion();
  const cfg = config?.['notebook.config'];

  const [scope, setScope] = useState<Scope>(activeChapterKey !== 'all' ? 'CHAPTER' : 'ALL');
  const [selectedExamId, setSelectedExamId] = useState<string | null>(
    filters.examId ?? facets.exams[0]?.id ?? null,
  );
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(
    filters.subjectId ?? facets.subjects[0]?.id ?? null,
  );
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState<ExportLang>('BILINGUAL');
  const [template, setTemplate] = useState<NotebookPdfTemplate>(cfg?.defaultTemplate ?? 'ACADEMIC');
  const [includeCoverPage, setIncludeCoverPage] = useState(cfg?.showCoverPageByDefault ?? true);
  const [includeToc, setIncludeToc] = useState(cfg?.showTocByDefault ?? true);
  const [includeExplanations, setIncludeExplanations] = useState(cfg?.showExplanationsByDefault ?? true);
  const [includePersonalNotes, setIncludePersonalNotes] = useState(cfg?.showNotesByDefault ?? true);
  const [includeWrongAttemptHistory, setIncludeWrongAttemptHistory] = useState(true);

  const [exportBusy, setExportBusy] = useState(false);
  const [exportErr, setExportErr] = useState<string | null>(null);
  const [exportSuccessMsg, setExportSuccessMsg] = useState<string | null>(null);

  const buildPayload = (): NotebookPdfExportInput => ({
    scope,
    chapterKey: scope === 'CHAPTER' || (scope === 'FILTERED' && activeChapterKey !== 'all') ? activeChapterKey : undefined,
    examId: scope === 'EXAM' ? selectedExamId : scope === 'FILTERED' ? filters.examId : undefined,
    subjectId:
      scope === 'SUBJECT' ? selectedSubjectId : scope === 'FILTERED' ? filters.subjectId : undefined,
    sourceMode: scope === 'FILTERED' ? filters.sourceMode : undefined,
    status: scope === 'FILTERED' ? filters.status : undefined,
    q: scope === 'FILTERED' ? filters.q?.trim() || undefined : undefined,
    bookmarked: scope === 'FILTERED' && filters.bookmarked ? true : undefined,
    needsRevision: scope === 'FILTERED' && filters.needsRevision ? true : undefined,
    title: title.trim() || undefined,
    language,
    template,
    includeCoverPage,
    includeToc,
    includeExplanations,
    includePersonalNotes,
    includeWrongAttemptHistory,
  });

  const payloadKey = JSON.stringify(buildPayload());
  const [previewPayload, setPreviewPayload] = useState(payloadKey);
  useEffect(() => {
    if (!visible || previewPayload === payloadKey) return;
    const timer = setTimeout(() => setPreviewPayload(payloadKey), 250);
    return () => clearTimeout(timer);
  }, [payloadKey, previewPayload, visible]);
  const previewQuery = useQuery({
    queryKey: ['notebook-export-preview', previewPayload],
    queryFn: () => api<NotebookExportPreviewDto>('/v1/notebook/export/preview', { method: 'POST', body: JSON.parse(previewPayload) }),
    enabled: visible && previewPayload === payloadKey,
    retry: false,
  });
  const preview = previewPayload === payloadKey ? previewQuery.data : undefined;
  const previewBusy = previewPayload !== payloadKey || previewQuery.isFetching;
  const previewErr = previewQuery.error instanceof ApiError ? previewQuery.error.message : previewQuery.error ? t('errors.unknown') : null;

  const handleDownload = async () => {
    setExportBusy(true);
    setExportErr(null);
    setExportSuccessMsg(null);
    try {
      const res = await downloadNotebookPdf(buildPayload());
      setExportSuccessMsg(t('notebook.pdf.successMsg', { filename: res.filename }));
    } catch (e) {
      setExportErr(e instanceof ApiError ? e.message : e instanceof Error ? e.message : t('errors.unknown'));
    } finally {
      setExportBusy(false);
    }
  };

  const brandLogoUri = resolveMediaUrl(preview?.branding.logoUrl ?? cfg?.logoUrl);
  const brandName = preview?.branding.brandName ?? cfg?.brandName ?? 'Testwise';
  const brandUrl = preview?.branding.websiteUrl ?? cfg?.websiteUrl ?? 'https://testwise.in';
  const primaryColor = preview?.branding.primaryColor ?? cfg?.primaryColor ?? obsidian.bg;
  const accentColor = preview?.branding.accentColor ?? cfg?.accentColor ?? '#D97706';
  const watermarkText = preview?.branding.watermarkText ?? cfg?.watermarkText ?? '';
  const watermarkOpacity = preview?.branding.watermarkOpacity ?? cfg?.watermarkOpacity ?? 0.08;
  const watermarkPlacement = preview?.branding.watermarkPlacement ?? cfg?.watermarkPlacement ?? 'DIAGONAL_CENTER';

  const toggles: { label: string; value: boolean; set: (v: boolean) => void }[] = [
    { label: t('notebook.pdf.coverPage'), value: includeCoverPage, set: setIncludeCoverPage },
    { label: t('notebook.pdf.toc'), value: includeToc, set: setIncludeToc },
    { label: t('notebook.pdf.explanations'), value: includeExplanations, set: setIncludeExplanations },
    { label: t('notebook.pdf.notes'), value: includePersonalNotes, set: setIncludePersonalNotes },
    { label: t('notebook.pdf.attemptHistory'), value: includeWrongAttemptHistory, set: setIncludeWrongAttemptHistory },
  ];

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduced ? 'none' : 'fade'}
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <AppText weight="extrabold" size={18} color={arenaLight.text}>
                {t('notebook.pdf.studioTitle')}
              </AppText>
              <AppText size={12.5} color={arenaLight.textMuted}>
                {t('notebook.pdf.studioSubtitle')}
              </AppText>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={t('common.close')}
              style={styles.closeBtn}
            >
              <Ionicons name="close" size={22} color={arenaLight.textMuted} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            {/* Scope Selector */}
            <View style={styles.block}>
              <AppText weight="bold" size={12} color={arenaLight.textMuted}>
                {t('notebook.pdf.scopeLabel')}
              </AppText>
              <View style={styles.chipRow}>
                {(
                  [
                    { key: 'ALL', label: t('notebook.pdf.scopes.ALL') },
                    ...(activeChapterKey !== 'all'
                      ? [{ key: 'CHAPTER' as const, label: t('notebook.pdf.scopes.CHAPTER') }]
                      : []),
                    ...(facets.exams.length > 0
                      ? [{ key: 'EXAM' as const, label: t('notebook.pdf.scopes.EXAM') }]
                      : []),
                    ...(facets.subjects.length > 0
                      ? [{ key: 'SUBJECT' as const, label: t('notebook.pdf.scopes.SUBJECT') }]
                      : []),
                    { key: 'FILTERED', label: t('notebook.pdf.scopes.FILTERED') },
                  ] as { key: Scope; label: string }[]
                ).map((item) => (
                  <Chip
                    key={item.key}
                    theme={arenaLight}
                    compact
                    label={item.label}
                    active={scope === item.key}
                    onPress={() => setScope(item.key)}
                  />
                ))}
              </View>

              {scope === 'EXAM' && facets.exams.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                  {facets.exams.map((ex) => (
                    <Chip
                      key={ex.id}
                      theme={arenaLight}
                      compact
                      label={`${L(ex.nameEn, ex.nameHi)} (${ex.count})`}
                      active={selectedExamId === ex.id}
                      onPress={() => setSelectedExamId(ex.id)}
                    />
                  ))}
                </ScrollView>
              )}

              {scope === 'SUBJECT' && facets.subjects.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                  {facets.subjects.map((sub) => (
                    <Chip
                      key={sub.id}
                      theme={arenaLight}
                      compact
                      label={`${L(sub.nameEn, sub.nameHi)} (${sub.count})`}
                      active={selectedSubjectId === sub.id}
                      onPress={() => setSelectedSubjectId(sub.id)}
                    />
                  ))}
                </ScrollView>
              )}
            </View>

            {/* Title & Language & Template */}
            <View style={styles.block}>
              <AppText weight="bold" size={12} color={arenaLight.textMuted}>
                {t('notebook.pdf.bookTitleLabel')}
              </AppText>
              <TextInput
                value={title}
                onChangeText={setTitle}
                placeholder={cfg?.headerTextEn || 'Testwise Mistakes Revision Notebook'}
                placeholderTextColor={arenaLight.textFaint}
                style={styles.input}
              />
            </View>

            <View style={styles.block}>
              <AppText weight="bold" size={12} color={arenaLight.textMuted}>
                {t('compete.taxonomy.language')}
              </AppText>
              <View style={styles.chipRow}>
                {(['BILINGUAL', 'EN', 'HI'] as ExportLang[]).map((l) => (
                  <Chip
                    key={l}
                    theme={arenaLight}
                    compact
                    label={t(`notebook.pdf.langs.${l}`)}
                    active={language === l}
                    onPress={() => setLanguage(l)}
                  />
                ))}
              </View>
            </View>

            <View style={styles.block}>
              <AppText weight="bold" size={12} color={arenaLight.textMuted}>
                {t('notebook.pdf.templateLabel')}
              </AppText>
              <View style={styles.chipRow}>
                {NOTEBOOK_PDF_TEMPLATES.map((tpl) => (
                  <Chip
                    key={tpl}
                    theme={arenaLight}
                    compact
                    label={t(`notebook.pdf.templates.${tpl}`)}
                    active={template === tpl}
                    onPress={() => setTemplate(tpl)}
                  />
                ))}
              </View>
            </View>

            {/* Include Toggles */}
            <View style={styles.block}>
              <AppText weight="bold" size={12} color={arenaLight.textMuted}>
                {t('notebook.pdf.optionsLabel')}
              </AppText>
              <View style={styles.togglesWrap}>
                {toggles.map((tg) => (
                  <Pressable
                    key={tg.label}
                    onPress={() => tg.set(!tg.value)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: tg.value }}
                    style={[styles.toggleRow, tg.value && styles.toggleRowOn]}
                  >
                    <Ionicons
                      name={tg.value ? 'checkbox' : 'square-outline'}
                      size={18}
                      color={tg.value ? '#92400E' : arenaLight.textFaint}
                    />
                    <AppText weight="semibold" size={13} color={arenaLight.text}>
                      {tg.label}
                    </AppText>
                  </Pressable>
                ))}
              </View>
            </View>

            {/* Live Preview & Admin Branding Sheet */}
            <View style={styles.previewSection}>
              <View style={styles.previewHead}>
                <AppText weight="extrabold" size={13.5} color={arenaLight.text}>
                  {t('notebook.pdf.livePreview')}
                </AppText>
                {previewBusy && <ActivityIndicator size="small" color={obsidian.bg} />}
              </View>

              {previewErr ? (
                <View style={styles.errBox}>
                  <AppText size={12.5} color="#B91C1C" style={{ flex: 1 }}>
                    {previewErr}
                  </AppText>
                  <Button title={t('common.retry')} size="md" variant="secondary" onPress={() => void previewQuery.refetch()} />
                </View>
              ) : preview ? (
                <>
                  <View style={styles.previewMetrics}>
                    <AppText numeric weight="bold" size={12.5} color={arenaLight.text}>
                      {t('notebook.pdf.previewCounts', {
                        exported: preview.exportCount,
                        total: preview.totalMatchingEntries,
                        pages: preview.estimatedTotalPages,
                      })}
                    </AppText>
                    <AppText size={11.5} color={arenaLight.textMuted}>
                      {preview.scopeLabel}
                    </AppText>
                  </View>

                  {/* Branded Page Mockup reflecting Admin notebook.config */}
                  <View style={styles.pageMockup}>
                    <View style={[styles.pageTopBar, { backgroundColor: primaryColor }]}>
                      <View style={styles.brandRow}>
                        {brandLogoUri ? (
                          <Image source={{ uri: brandLogoUri }} style={styles.brandLogo} resizeMode="contain" />
                        ) : (
                          <View style={[styles.brandFallbackDot, { backgroundColor: accentColor }]} />
                        )}
                        <AppText weight="extrabold" size={12} color="#FFFFFF">
                          {brandName}
                        </AppText>
                      </View>
                      <AppText size={10.5} color="rgba(255,255,255,0.82)">
                        {brandUrl}
                      </AppText>
                    </View>

                    <View style={styles.pageContent}>
                      {watermarkPlacement !== 'NONE' && Boolean(watermarkText) && (
                        <View style={styles.watermarkLayer} pointerEvents="none">
                          <AppText
                            weight="extrabold"
                            size={16}
                            color={primaryColor}
                            style={{
                              opacity: Math.max(0.06, Math.min(0.25, watermarkOpacity * 1.4)),
                              transform:
                                watermarkPlacement === 'DIAGONAL_CENTER'
                                  ? [{ rotate: '-18deg' }]
                                  : undefined,
                            }}
                          >
                            {watermarkText}
                          </AppText>
                        </View>
                      )}
                      <AppText weight="extrabold" size={13} color={primaryColor} numberOfLines={1}>
                        {title.trim() || preview.branding.headerText || cfg?.headerTextEn || brandName}
                      </AppText>
                      <View style={[styles.accentRule, { backgroundColor: accentColor }]} />
                      {preview.chapters.slice(0, 4).map((ch, idx) => (
                        <View key={idx} style={styles.previewChapterLine}>
                          <AppText size={11.5} color={arenaLight.text} numberOfLines={1} style={{ flex: 1 }}>
                            {idx + 1}. {ch.titleEn}
                          </AppText>
                          <AppText numeric size={11} color={arenaLight.textMuted}>
                            {ch.count} Qs · ~{ch.estimatedPages}p
                          </AppText>
                        </View>
                      ))}
                      <AppText size={10} color={arenaLight.textFaint} style={{ marginTop: 4 }}>
                        {preview.branding.footerText}
                      </AppText>
                    </View>
                  </View>
                </>
              ) : null}
            </View>

            {exportErr && (
              <View style={styles.errBox}>
                <Ionicons name="alert-circle-outline" size={18} color="#B91C1C" />
                <AppText size={12.5} color="#B91C1C" style={{ flex: 1 }}>
                  {exportErr}
                </AppText>
              </View>
            )}

            {exportSuccessMsg && (
              <View style={styles.successBox}>
                <Ionicons name="checkmark-circle" size={18} color="#047857" />
                <AppText size={12.5} weight="semibold" color="#047857" style={{ flex: 1 }}>
                  {exportSuccessMsg}
                </AppText>
              </View>
            )}
          </ScrollView>

          <View style={styles.footer}>
            <Button title={t('common.close')} variant="secondary" size="md" onPress={onClose} style={{ flex: 1 }} />
            <Button
              title={t('notebook.pdf.downloadCta')}
              icon="download-outline"
              size="md"
              loading={exportBusy}
              disabled={previewBusy || !preview || preview.exportCount === 0}
              onPress={() => void handleDownload()}
              style={{ flex: 1.6 }}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  sheet: {
    width: '100%',
    maxWidth: 640,
    maxHeight: '90%',
    backgroundColor: '#FFFFFF',
    borderRadius: radius.xl,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: arenaLight.border,
  },
  closeBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: 18,
    gap: 14,
  },
  block: { gap: 8 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: arenaLight.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: '#FAF9F5',
    color: obsidian.bg,
  },
  togglesWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 11,
    borderRadius: 10,
    backgroundColor: '#FAF9F5',
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  toggleRowOn: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  previewSection: {
    backgroundColor: '#FAF9F5',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 14,
    gap: 10,
  },
  previewHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  previewMetrics: { gap: 2 },
  pageMockup: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: arenaLight.border,
    overflow: 'hidden',
  },
  pageTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  brandLogo: { width: 18, height: 18, borderRadius: 4 },
  brandFallbackDot: { width: 10, height: 10, borderRadius: 5 },
  pageContent: {
    padding: 12,
    gap: 6,
    position: 'relative',
  },
  watermarkLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accentRule: { height: 2, width: 42, borderRadius: 1 },
  previewChapterLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  errBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  successBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: arenaLight.border,
  },
});
