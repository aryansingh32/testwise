import { Ionicons } from '@expo/vector-icons';
import {
  NOTEBOOK_ENTRY_STATUSES,
  type ContentBlock,
  type MistakeCategory,
  type NotebookEntryDto,
  type NotebookEntryPatchInput,
  type NotebookEntryStatus,
  type SolutionDetails,
} from '@testwise/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Alert } from '../../lib/alert';
import { ApiError, api } from '../../lib/api';
import { formatDateTime, useLocalized } from '../../lib/format';
import { useSession } from '../../lib/session';
import { arenaLight, obsidian, palette, radius } from '../../theme/tokens';
import { OptionContentRenderer, QuestionContentRenderer } from '../QuestionContentRenderer';
import { AppText, Button, MIN_TOUCH_TARGET } from '../ui';

const MISTAKE_CATEGORIES: MistakeCategory[] = [
  'CONCEPTUAL',
  'CALCULATION',
  'MISREADING',
  'GUESS',
  'TIME_PRESSURE',
];

function statusStyle(status: NotebookEntryStatus) {
  if (status === 'MASTERED') return { bg: '#ECFDF5', border: '#A7F3D0', fg: '#047857' };
  if (status === 'NEEDS_REVIEW') return { bg: '#FFFBEB', border: '#FDE68A', fg: '#B45309' };
  return { bg: '#FEF2F2', border: '#FECACA', fg: '#B91C1C' };
}

interface ReattemptResponse {
  isCorrect: boolean;
  correctLabels: string[] | null;
  correctNumeric: number | null;
  solutionEn: string | null;
  solutionHi: string | null;
  solutionImageUrl?: string | null;
  solutionBlocks?: ContentBlock[] | null;
  solutionDetails?: SolutionDetails | null;
  entry: NotebookEntryDto;
}

export function NotebookEntryCard({
  entry,
  onUpdated,
  onDeleted,
}: {
  entry: NotebookEntryDto;
  onUpdated: (updated: NotebookEntryDto) => void;
  onDeleted: (entryId: string) => void;
}) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { language, config } = useSession();

  const notebookCfg = config?.['notebook.config'];
  const allowNotes = notebookCfg?.allowPersonalNotes !== false;
  const allowCustomSections = notebookCfg?.allowCustomSections !== false;

  const [solutionOpen, setSolutionOpen] = useState(false);
  const [occOpen, setOccOpen] = useState(false);
  const [reattemptOpen, setReattemptOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);

  const [pickedLabels, setPickedLabels] = useState<string[]>([]);
  const [numericDraft, setNumericDraft] = useState('');
  const [reattemptBusy, setReattemptBusy] = useState(false);
  const [reattemptFeedback, setReattemptFeedback] = useState<ReattemptResponse | null>(null);

  const [noteDraft, setNoteDraft] = useState(entry.personalNote ?? '');
  const [tagDraft, setTagDraft] = useState('');
  const [sectionDraft, setSectionDraft] = useState(entry.customSection ?? '');
  const [patchBusy, setPatchBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const stStyle = statusStyle(entry.status);
  const hasReleasedKey =
    (entry.correctLabels && entry.correctLabels.length > 0) || entry.correctNumeric != null;

  const taxonomyPath = [
    entry.examNameEn ? L(entry.examNameEn, entry.examNameHi) : null,
    entry.subjectNameEn ? L(entry.subjectNameEn, entry.subjectNameHi) : null,
    entry.chapterNameEn ? L(entry.chapterNameEn, entry.chapterNameHi) : null,
    entry.topicNameEn ? L(entry.topicNameEn, entry.topicNameHi) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  // Group occurrence counts cleanly ("Missed 2x: Practice · Stake Duel")
  const sourceLabelsSummary = (() => {
    const counts = new Map<string, number>();
    for (const o of entry.occurrences) {
      if (o.isCorrect) continue;
      const lbl = L(o.sourceLabelEn, o.sourceLabelHi) || o.sourceLabelEn;
      counts.set(lbl, (counts.get(lbl) ?? 0) + 1);
    }
    if (counts.size === 0) return t('notebook.bookmarkedManual');
    return Array.from(counts.entries())
      .map(([lbl, cnt]) => (cnt > 1 ? `${lbl} ×${cnt}` : lbl))
      .join(' · ');
  })();

  const patchEntry = async (body: NotebookEntryPatchInput) => {
    setPatchBusy(true);
    try {
      const updated = await api<NotebookEntryDto>(
        `/v1/notebook/entries/${encodeURIComponent(entry.id)}`,
        { method: 'PATCH', body },
      );
      onUpdated(updated);
      return updated;
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof ApiError ? e.message : t('errors.unknown'));
      return null;
    } finally {
      setPatchBusy(false);
    }
  };

  const handleSaveNoteAndMeta = async () => {
    const updated = await patchEntry({
      ...(allowNotes ? { personalNote: noteDraft.trim() || null } : {}),
      ...(allowCustomSections ? { customSection: sectionDraft.trim() || null } : {}),
    });
    if (updated) setNoteOpen(false);
  };

  const handleAddTag = async () => {
    const clean = tagDraft.trim();
    if (!clean) return;
    if (entry.tags.includes(clean)) {
      setTagDraft('');
      return;
    }
    const updated = await patchEntry({ tags: [...entry.tags, clean] });
    if (updated) setTagDraft('');
  };

  const handleRemoveTag = (tag: string) => {
    void patchEntry({ tags: entry.tags.filter((x) => x !== tag) });
  };

  const submitReattempt = async () => {
    if (reattemptBusy) return;
    const isNum = entry.type === 'NUMERIC';
    const numVal = isNum && numericDraft.trim() !== '' ? Number(numericDraft) : null;
    if (isNum && (numVal == null || !Number.isFinite(numVal))) return;
    if (!isNum && pickedLabels.length === 0) return;

    setReattemptBusy(true);
    try {
      const res = await api<ReattemptResponse>(
        `/v1/notebook/entries/${encodeURIComponent(entry.id)}/reattempt`,
        {
          method: 'POST',
          body: {
            selectedLabels: isNum ? [] : pickedLabels,
            numericValue: numVal,
            markMasteredOnCorrect: true,
          },
        },
      );
      setReattemptFeedback(res);
      setSolutionOpen(true);
      onUpdated(res.entry);
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof ApiError ? e.message : t('errors.unknown'));
    } finally {
      setReattemptBusy(false);
    }
  };

  const handleDelete = async () => {
    setDeleteBusy(true);
    try {
      await api(`/v1/notebook/entries/${encodeURIComponent(entry.id)}`, { method: 'DELETE' });
      onDeleted(entry.id);
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof ApiError ? e.message : t('errors.unknown'));
      setDeleteBusy(false);
    }
  };

  return (
    <View style={[styles.card, entry.highlighted && styles.cardHighlighted]}>
      {/* Card Header: Taxonomy + Status + Bookmark + Highlight + Delete */}
      <View style={styles.topBar}>
        <View style={styles.metaCol}>
          {taxonomyPath ? (
            <AppText size={11.5} weight="bold" color={arenaLight.textMuted} numberOfLines={2}>
              {taxonomyPath}
            </AppText>
          ) : null}
          <View style={styles.pillsRow}>
            <View
              style={[
                styles.statusBadge,
                { backgroundColor: stStyle.bg, borderColor: stStyle.border },
              ]}
            >
              <AppText weight="extrabold" size={10.5} color={stStyle.fg}>
                {t(`notebook.status.${entry.status}`)}
              </AppText>
            </View>
            <View style={styles.diffPill}>
              <AppText weight="bold" size={10.5} color={arenaLight.textMuted}>
                {t(`store.diff${entry.difficulty}`)}
              </AppText>
            </View>
            {entry.customSection ? (
              <View style={styles.sectionPill}>
                <AppText weight="bold" size={10.5} color="#1D4ED8">
                  {entry.customSection}
                </AppText>
              </View>
            ) : null}
          </View>
        </View>

        <View style={styles.iconActions}>
          <Pressable
            onPress={() => void patchEntry({ bookmarked: !entry.bookmarked })}
            disabled={patchBusy}
            accessibilityRole="button"
            accessibilityLabel={t('notebook.toggleBookmark')}
            style={styles.iconBtn}
          >
            <Ionicons
              name={entry.bookmarked ? 'bookmark' : 'bookmark-outline'}
              size={18}
              color={entry.bookmarked ? '#B45309' : arenaLight.textFaint}
            />
          </Pressable>
          <Pressable
            onPress={() => void patchEntry({ highlighted: !entry.highlighted })}
            disabled={patchBusy}
            accessibilityRole="button"
            accessibilityLabel={t('notebook.toggleHighlight')}
            style={[styles.iconBtn, entry.highlighted && styles.iconBtnHighlight]}
          >
            <Ionicons
              name={entry.highlighted ? 'color-wand' : 'color-wand-outline'}
              size={18}
              color={entry.highlighted ? '#B45309' : arenaLight.textFaint}
            />
          </Pressable>
          <Pressable
            onPress={() => setConfirmDelete((v) => !v)}
            disabled={deleteBusy}
            accessibilityRole="button"
            accessibilityLabel={t('notebook.deleteEntry')}
            style={styles.iconBtn}
          >
            <Ionicons name="trash-outline" size={17} color={confirmDelete ? '#B91C1C' : arenaLight.textFaint} />
          </Pressable>
        </View>
      </View>

      {confirmDelete && (
        <View style={styles.confirmRow}>
          <AppText size={12.5} weight="bold" color="#991B1B" style={{ flex: 1 }}>
            {t('notebook.deleteConfirm')}
          </AppText>
          <Pressable onPress={() => setConfirmDelete(false)} style={styles.confirmCancel}>
            <AppText size={12} weight="bold" color={arenaLight.textMuted}>
              {t('common.cancel')}
            </AppText>
          </Pressable>
          <Pressable onPress={handleDelete} disabled={deleteBusy} style={styles.confirmDeleteBtn}>
            {deleteBusy ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <AppText size={12} weight="bold" color="#FFFFFF">
                {t('notebook.remove')}
              </AppText>
            )}
          </Pressable>
        </View>
      )}

      {/* Occurrence Summary Pill */}
      <Pressable
        onPress={() => setOccOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: occOpen }}
        style={styles.occBanner}
      >
        <Ionicons name="repeat-outline" size={14} color="#92400E" />
        <AppText numeric size={12} weight="semibold" color="#78350F" style={{ flex: 1 }}>
          {entry.wrongCount > 0
            ? t('notebook.missedSummary', { count: entry.wrongCount, sources: sourceLabelsSummary })
            : sourceLabelsSummary}
        </AppText>
        <Ionicons name={occOpen ? 'chevron-up' : 'chevron-down'} size={15} color="#92400E" />
      </Pressable>

      {occOpen && entry.occurrences.length > 0 && (
        <View style={styles.occHistory}>
          {entry.occurrences.slice(0, 8).map((o) => (
            <View key={o.id} style={styles.occRow}>
              <Ionicons
                name={o.isCorrect ? 'checkmark-circle' : 'close-circle'}
                size={14}
                color={o.isCorrect ? '#047857' : '#B91C1C'}
              />
              <AppText size={12} color={arenaLight.text} style={{ flex: 1 }}>
                {L(o.sourceLabelEn, o.sourceLabelHi)}
                {o.selectedLabels.length > 0
                  ? ` · Picked ${o.selectedLabels.join(', ')}`
                  : o.numericValue != null
                    ? ` · ${o.numericValue}`
                    : ''}
              </AppText>
              <AppText numeric size={11} color={arenaLight.textFaint}>
                {formatDateTime(o.occurredAt, language)}
              </AppText>
            </View>
          ))}
        </View>
      )}

      {/* Question Stem + Passage + Diagram + Collapsible Solution */}
      <QuestionContentRenderer
        textEn={entry.textEn}
        textHi={entry.textHi}
        imageUrl={entry.imageUrl}
        contentBlocks={entry.contentBlocks}
        passage={entry.passage}
        solutionEn={reattemptFeedback?.solutionEn ?? entry.solutionEn}
        solutionHi={reattemptFeedback?.solutionHi ?? entry.solutionHi}
        solutionImageUrl={reattemptFeedback?.solutionImageUrl ?? entry.solutionImageUrl}
        solutionBlocks={reattemptFeedback?.solutionBlocks ?? entry.solutionBlocks}
        solutionDetails={reattemptFeedback?.solutionDetails ?? entry.solutionDetails}
        showSolution={solutionOpen}
        compact
      />

      {/* Wrong vs Correct Highlight (released keys only) */}
      {!reattemptOpen && entry.options.length > 0 && (
        <View style={{ gap: 6 }}>
          {entry.options.map((opt) => {
            const isCorrect = Boolean(solutionOpen && hasReleasedKey && entry.correctLabels?.includes(opt.label));
            const wasWrong =
              entry.lastSelectedLabels.includes(opt.label) &&
              !(entry.correctLabels?.includes(opt.label) ?? false);
            return (
              <View
                key={opt.label}
                style={[
                  styles.optionRow,
                  isCorrect && styles.optionCorrect,
                  wasWrong && styles.optionWrong,
                ]}
              >
                <AppText
                  weight="extrabold"
                  size={12}
                  color={isCorrect ? '#047857' : wasWrong ? '#B91C1C' : arenaLight.textMuted}
                >
                  {opt.label}.
                </AppText>
                <OptionContentRenderer option={opt} compact />
                {isCorrect && <Ionicons name="checkmark-circle" size={16} color="#047857" />}
                {wasWrong && <Ionicons name="close-circle" size={16} color="#B91C1C" />}
              </View>
            );
          })}
        </View>
      )}

      {!reattemptOpen && entry.type === 'NUMERIC' && (
        <View style={styles.numericSummary}>
          {entry.lastNumericValue != null && (
            <AppText numeric size={12.5} color="#B91C1C" weight="bold">
              {t('result.yourAnswer')}: {entry.lastNumericValue}
            </AppText>
          )}
          {solutionOpen && hasReleasedKey && entry.correctNumeric != null && (
            <AppText numeric size={12.5} color="#047857" weight="bold">
              {t('result.correctAnswer')}: {entry.correctNumeric}
            </AppText>
          )}
        </View>
      )}

      {/* Inline Reattempt Interactive Area */}
      {reattemptOpen && (
        <View style={styles.reattemptBox}>
          <AppText weight="extrabold" size={13.5} color={arenaLight.text}>
            {t('notebook.reattemptTitle')}
          </AppText>
          {entry.type === 'NUMERIC' ? (
            <TextInput
              value={numericDraft}
              onChangeText={setNumericDraft}
              keyboardType="numeric"
              placeholder={t('exam.numericPlaceholder')}
              placeholderTextColor={arenaLight.textFaint}
              style={styles.numericInput}
            />
          ) : (
            <View style={{ gap: 6 }}>
              {entry.options.map((opt) => {
                const selected = pickedLabels.includes(opt.label);
                return (
                  <Pressable
                    key={opt.label}
                    onPress={() => {
                      if (entry.type === 'MCQ_MULTI') {
                        setPickedLabels((prev) =>
                          prev.includes(opt.label)
                            ? prev.filter((x) => x !== opt.label)
                            : [...prev, opt.label],
                        );
                      } else {
                        setPickedLabels([opt.label]);
                      }
                    }}
                    accessibilityRole={entry.type === 'MCQ_MULTI' ? 'checkbox' : 'radio'}
                    accessibilityState={{ checked: selected }}
                    style={[styles.reattemptOpt, selected && styles.reattemptOptSelected]}
                  >
                    <View style={[styles.optChip, selected && { backgroundColor: palette.amber }]}>
                      <AppText weight="extrabold" size={12} color={obsidian.bg}>
                        {opt.label}
                      </AppText>
                    </View>
                    <OptionContentRenderer option={opt} compact interactiveParent />
                  </Pressable>
                );
              })}
            </View>
          )}

          {reattemptFeedback && (
            <View
              style={[
                styles.feedbackBanner,
                { backgroundColor: reattemptFeedback.isCorrect ? '#ECFDF5' : '#FEF2F2' },
              ]}
            >
              <Ionicons
                name={reattemptFeedback.isCorrect ? 'checkmark-circle' : 'close-circle'}
                size={18}
                color={reattemptFeedback.isCorrect ? '#047857' : '#B91C1C'}
              />
              <AppText
                weight="bold"
                size={13}
                color={reattemptFeedback.isCorrect ? '#047857' : '#B91C1C'}
                style={{ flex: 1 }}
              >
                {reattemptFeedback.isCorrect
                  ? t('notebook.reattemptCorrect')
                  : t('notebook.reattemptWrong', {
                      answer:
                        reattemptFeedback.correctNumeric ??
                        reattemptFeedback.correctLabels?.join(', ') ??
                        '',
                    })}
              </AppText>
            </View>
          )}

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              title={t('common.close')}
              variant="secondary"
              size="md"
              onPress={() => {
                setReattemptOpen(false);
                setReattemptFeedback(null);
                setPickedLabels([]);
                setNumericDraft('');
              }}
              style={{ flex: 1 }}
            />
            <Button
              title={t('notebook.checkAnswer')}
              size="md"
              loading={reattemptBusy}
              disabled={
                entry.type === 'NUMERIC' ? numericDraft.trim() === '' : pickedLabels.length === 0
              }
              onPress={submitReattempt}
              style={{ flex: 1.4 }}
            />
          </View>
        </View>
      )}

      {/* Personal Note & Tags Display */}
      {(entry.personalNote || entry.tags.length > 0) && !noteOpen && (
        <View style={styles.notePreview}>
          {entry.personalNote ? (
            <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start' }}>
              <Ionicons name="create-outline" size={14} color="#92400E" style={{ marginTop: 2 }} />
              <AppText size={13} color={arenaLight.text} style={{ flex: 1 }}>
                {entry.personalNote}
              </AppText>
            </View>
          ) : null}
          {entry.tags.length > 0 && (
            <View style={styles.tagsWrap}>
              {entry.tags.map((tg) => (
                <View key={tg} style={styles.tagChip}>
                  <AppText weight="bold" size={11} color={arenaLight.textMuted}>
                    #{tg}
                  </AppText>
                </View>
              ))}
            </View>
          )}
        </View>
      )}

      {/* Personal Note & Tag & Status Editor */}
      {noteOpen && (
        <View style={styles.editorBox}>
          {allowNotes && (
            <View style={{ gap: 4 }}>
              <AppText weight="bold" size={12} color={arenaLight.textMuted}>
                {t('notebook.personalNoteLabel')}
              </AppText>
              <TextInput
                value={noteDraft}
                onChangeText={setNoteDraft}
                placeholder={t('notebook.personalNotePlaceholder')}
                placeholderTextColor={arenaLight.textFaint}
                multiline
                style={styles.noteInput}
              />
            </View>
          )}

          {allowCustomSections && (
            <View style={{ gap: 4 }}>
              <AppText weight="bold" size={12} color={arenaLight.textMuted}>
                {t('notebook.customSectionLabel')}
              </AppText>
              <TextInput
                value={sectionDraft}
                onChangeText={setSectionDraft}
                placeholder={t('notebook.customSectionPlaceholder')}
                placeholderTextColor={arenaLight.textFaint}
                style={styles.lineInput}
              />
            </View>
          )}

          <View style={{ gap: 6 }}>
            <AppText weight="bold" size={12} color={arenaLight.textMuted}>
              {t('notebook.tagsLabel')}
            </AppText>
            <View style={styles.tagInputRow}>
              <TextInput
                value={tagDraft}
                onChangeText={setTagDraft}
                placeholder={t('notebook.addTagPlaceholder')}
                placeholderTextColor={arenaLight.textFaint}
                onSubmitEditing={() => void handleAddTag()}
                style={[styles.lineInput, { flex: 1 }]}
              />
              <Button title={t('notebook.addTag')} size="md" variant="secondary" onPress={() => void handleAddTag()} />
            </View>
            {entry.tags.length > 0 && (
              <View style={styles.tagsWrap}>
                {entry.tags.map((tg) => (
                  <Pressable
                    key={tg}
                    onPress={() => handleRemoveTag(tg)}
                    style={styles.tagChipRemovable}
                    accessibilityRole="button"
                  >
                    <AppText weight="bold" size={11.5} color={arenaLight.text}>
                      #{tg}
                    </AppText>
                    <Ionicons name="close" size={12} color={arenaLight.textMuted} />
                  </Pressable>
                ))}
              </View>
            )}
          </View>

          <View style={{ gap: 6 }}>
            <AppText weight="bold" size={12} color={arenaLight.textMuted}>
              {t('notebook.mistakeReasonLabel')}
            </AppText>
            <View style={styles.tagsWrap}>
              {MISTAKE_CATEGORIES.map((cat) => {
                const active = entry.mistakeCategory === cat;
                return (
                  <Pressable
                    key={cat}
                    onPress={() => void patchEntry({ mistakeCategory: active ? null : cat })}
                    style={[styles.tagChipRemovable, active && styles.tagChipActive]}
                  >
                    <AppText weight="bold" size={11} color={active ? obsidian.text : arenaLight.textMuted}>
                      {t(`notebook.categories.${cat}`)}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={{ gap: 6 }}>
            <AppText weight="bold" size={12} color={arenaLight.textMuted}>
              {t('notebook.statusLabel')}
            </AppText>
            <View style={styles.tagsWrap}>
              {NOTEBOOK_ENTRY_STATUSES.map((st) => {
                const active = entry.status === st;
                return (
                  <Pressable
                    key={st}
                    onPress={() => void patchEntry({ status: st })}
                    style={[styles.tagChipRemovable, active && styles.tagChipActive]}
                  >
                    <AppText weight="bold" size={11} color={active ? obsidian.text : arenaLight.textMuted}>
                      {t(`notebook.status.${st}`)}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              title={t('common.cancel')}
              variant="secondary"
              size="md"
              onPress={() => setNoteOpen(false)}
              style={{ flex: 1 }}
            />
            <Button
              title={t('common.save')}
              size="md"
              loading={patchBusy}
              onPress={() => void handleSaveNoteAndMeta()}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      )}

      {/* Action Footer */}
      <View style={styles.footerActions}>
        <Pressable
          onPress={() => setSolutionOpen((v) => !v)}
          accessibilityRole="button"
          accessibilityState={{ expanded: solutionOpen }}
          style={styles.footerBtn}
        >
          <Ionicons name={solutionOpen ? 'chevron-up' : 'book-outline'} size={15} color={obsidian.bg} />
          <AppText weight="bold" size={12.5} color={obsidian.bg}>
            {solutionOpen ? t('examHub.hideSolution') : t('notebook.solutionToggle')}
          </AppText>
        </Pressable>

        <Pressable
          onPress={() => setNoteOpen((v) => !v)}
          accessibilityRole="button"
          style={styles.footerBtn}
        >
          <Ionicons name="create-outline" size={15} color="#92400E" />
          <AppText weight="bold" size={12.5} color="#92400E">
            {t('notebook.editNote')}
          </AppText>
        </Pressable>

        {entry.canReattempt && (
          <Pressable
            onPress={() => setReattemptOpen((v) => !v)}
            accessibilityRole="button"
            style={styles.reattemptBtn}
          >
            <Ionicons name="refresh-outline" size={15} color={obsidian.text} />
            <AppText weight="bold" size={12.5} color={obsidian.text}>
              {t('notebook.tryAgain')}
            </AppText>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFCF5',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#DECDB6',
    padding: 15,
    gap: 12,
  },
  cardHighlighted: {
    backgroundColor: '#FFFDF5',
    borderColor: '#F5B841',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  metaCol: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  pillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  diffPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: '#F3F1EC',
  },
  sectionPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: '#EFF6FF',
  },
  iconActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnHighlight: {
    backgroundColor: '#FEF3C7',
  },
  confirmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  confirmCancel: { minHeight: 36, paddingHorizontal: 10, justifyContent: 'center' },
  confirmDeleteBtn: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#B91C1C',
    justifyContent: 'center',
    alignItems: 'center',
  },
  occBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  occHistory: {
    backgroundColor: '#FAF9F5',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 10,
    gap: 6,
  },
  occRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#FAF9F5',
    borderWidth: 1,
    borderColor: '#EFECE3',
  },
  optionCorrect: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
  },
  optionWrong: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  numericSummary: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#FAF9F5',
  },
  reattemptBox: {
    backgroundColor: '#FAF9F5',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 12,
    gap: 10,
  },
  reattemptOpt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: MIN_TOUCH_TARGET,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  reattemptOptSelected: {
    backgroundColor: '#FFFBEB',
    borderColor: palette.amber,
  },
  optChip: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#F3F1EC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  numericInput: {
    borderWidth: 1,
    borderColor: arenaLight.border,
    borderRadius: 10,
    padding: 12,
    fontSize: 16,
    backgroundColor: '#FFFFFF',
    color: obsidian.bg,
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
  },
  notePreview: {
    backgroundColor: '#FAF9F5',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 10,
    gap: 8,
  },
  tagsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tagChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  tagChipRemovable: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  tagChipActive: {
    backgroundColor: obsidian.bg,
    borderColor: obsidian.bg,
  },
  editorBox: {
    backgroundColor: '#FAF9F5',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: arenaLight.border,
    padding: 12,
    gap: 10,
  },
  noteInput: {
    minHeight: 74,
    borderWidth: 1,
    borderColor: arenaLight.border,
    borderRadius: 10,
    padding: 10,
    backgroundColor: '#FFFFFF',
    color: obsidian.bg,
    textAlignVertical: 'top',
  },
  lineInput: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: arenaLight.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    backgroundColor: '#FFFFFF',
    color: obsidian.bg,
  },
  tagInputRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  footerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#F3F1EC',
  },
  footerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 44,
    paddingHorizontal: 11,
    borderRadius: 10,
    backgroundColor: '#FAF9F5',
    borderWidth: 1,
    borderColor: arenaLight.border,
  },
  reattemptBtn: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 44,
    paddingHorizontal: 13,
    borderRadius: 10,
    backgroundColor: obsidian.bg,
  },
});
