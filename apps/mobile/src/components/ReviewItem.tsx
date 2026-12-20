import { Ionicons } from '@expo/vector-icons';
import type { MistakeSourceMode, QuestionReview } from '@testwise/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Alert } from '../lib/alert';
import { api, ApiError } from '../lib/api';
import { useLocalized } from '../lib/format';
import { formatMath } from '../lib/math';
import { useSession } from '../lib/session';
import { palette } from '../theme/tokens';
import { OptionContentRenderer, QuestionContentRenderer } from './QuestionContentRenderer';
import { AppText, Card, MIN_TOUCH_TARGET } from './ui';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

/** Expandable question review: student's answer, key, rich blocks, diagrams, solution, and Save to Notebook. */
export function ReviewItem({
  q,
  n,
  sourceMode = 'MOCK',
  examId,
  initialSaved = false,
}: {
  q: QuestionReview;
  n: number;
  sourceMode?: MistakeSourceMode;
  examId?: string | null;
  initialSaved?: boolean;
}) {
  const { t } = useTranslation();
  const L = useLocalized();
  const { config } = useSession();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(initialSaved);
  const [saving, setSaving] = useState(false);

  const notebookCfg = config?.['notebook.config'];
  const canSaveToNotebook =
    notebookCfg?.enabled !== false && notebookCfg?.allowManualSave !== false;

  const formatChoice = (label: string) => {
    const idx = q.options.findIndex((o) => o.label === label);
    const ltr = idx >= 0 && LETTERS[idx] ? LETTERS[idx] : label;
    const opt = idx >= 0 ? q.options[idx] : undefined;
    if (!opt) return ltr;
    const val = formatMath(L(opt.textEn, opt.textHi));
    return val ? `${ltr} (${val})` : ltr;
  };

  const handleSaveToNotebook = async () => {
    if (saving || saved) return;
    setSaving(true);
    try {
      await api('/v1/notebook/entries', {
        method: 'POST',
        body: {
          questionId: q.id,
          sourceMode,
          ...(examId ? { examId } : {}),
          bookmarked: true,
        },
      });
      setSaved(true);
      void qc.invalidateQueries({ queryKey: ['notebook'] });
      void qc.invalidateQueries({ queryKey: ['home'] });
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof ApiError ? e.message : t('errors.unknown'));
    } finally {
      setSaving(false);
    }
  };

  const icon = q.isCorrect === true ? 'checkmark-circle' : q.isCorrect === false ? 'close-circle' : 'remove-circle';
  const color = q.isCorrect === true ? palette.green : q.isCorrect === false ? palette.red : '#9CA3AF';
  const yours = q.type === 'NUMERIC'
    ? (q.numericValue != null ? String(q.numericValue) : null)
    : q.selectedLabels.length
      ? q.selectedLabels.map(formatChoice).join(', ')
      : null;
  const correct = q.type === 'NUMERIC'
    ? String(q.correctNumeric ?? '')
    : (q.correctLabels ?? []).map(formatChoice).join(', ');

  return (
    <Card style={{ gap: 10 }}>
      <Pressable
        onPress={() => setOpen(!open)}
        style={{ flexDirection: 'row', gap: 10, minHeight: MIN_TOUCH_TARGET }}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
      >
        <Ionicons name={icon} size={22} color={color} />
        <View style={{ flex: 1 }}>
          <AppText variant="card" numberOfLines={open ? undefined : 2}>
            {n}. {formatMath(L(q.textEn, q.textHi))}
          </AppText>
          <AppText size={12} muted style={{ marginTop: 4 }}>
            {t('result.yourAnswer')}: {yours ?? t('result.notAnswered')} · {t('result.correctAnswer')}: {correct} ·{' '}
            {q.marksAwarded > 0 ? '+' : ''}
            {q.marksAwarded}
          </AppText>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color="#9CA3AF" />
      </Pressable>

      {open && (
        <View style={{ gap: 10 }}>
          <QuestionContentRenderer
            textEn={q.textEn}
            textHi={q.textHi}
            imageUrl={q.imageUrl}
            contentBlocks={q.contentBlocks}
            passage={q.passage}
            solutionEn={q.solutionEn}
            solutionHi={q.solutionHi}
            solutionImageUrl={q.solutionImageUrl}
            solutionBlocks={q.solutionBlocks}
            solutionDetails={q.solutionDetails}
            showSolution
            compact
          />
          {q.options.map((o, i) => {
            const isCorrect = q.correctLabels?.includes(o.label);
            const picked = q.selectedLabels.includes(o.label);
            return (
              <View
                key={o.label}
                style={[styles.opt, isCorrect && styles.optCorrect, picked && !isCorrect && styles.optWrong]}
              >
                <AppText
                  weight="extrabold"
                  size={12}
                  color={isCorrect ? palette.green : picked ? palette.red : '#6B7280'}
                >
                  {LETTERS[i] ?? o.label}
                </AppText>
                <OptionContentRenderer option={o} compact />
              </View>
            );
          })}

          {canSaveToNotebook && (
            <View style={styles.footerBar}>
              <Pressable
                onPress={handleSaveToNotebook}
                disabled={saving || saved}
                accessibilityRole="button"
                accessibilityState={{ disabled: saving || saved }}
                style={({ pressed }) => [
                  styles.notebookBtn,
                  saved && styles.notebookBtnSaved,
                  pressed && !saved && { opacity: 0.8 },
                ]}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#92400E" />
                ) : (
                  <Ionicons
                    name={saved ? 'bookmark' : 'bookmark-outline'}
                    size={15}
                    color={saved ? '#047857' : '#92400E'}
                  />
                )}
                <AppText
                  weight="bold"
                  size={12.5}
                  color={saved ? '#047857' : '#92400E'}
                >
                  {saved ? t('notebook.savedBadge') : t('notebook.saveAction')}
                </AppText>
              </Pressable>
            </View>
          )}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  opt: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', padding: 10, borderRadius: 10, backgroundColor: '#F9FAFB' },
  optCorrect: { backgroundColor: '#ECFDF5' },
  optWrong: { backgroundColor: '#FEF2F2' },
  footerBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingTop: 4,
  },
  notebookBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  notebookBtnSaved: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
  },
});
