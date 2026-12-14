import { Ionicons } from '@expo/vector-icons';
import type { QuestionReview } from '@testwise/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { resolveMediaUrl } from '../lib/api';
import { useLocalized } from '../lib/format';
import { formatMath } from '../lib/math';
import { palette } from '../theme/tokens';
import { QuestionContentRenderer } from './QuestionContentRenderer';
import { AppText, Card } from './ui';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

/** Expandable question review: student's answer, key, rich blocks, diagrams, and pedagogical solution. */
export function ReviewItem({ q, n }: { q: QuestionReview; n: number }) {
  const { t } = useTranslation();
  const L = useLocalized();
  const [open, setOpen] = useState(false);

  const formatChoice = (label: string) => {
    const idx = q.options.findIndex((o) => o.label === label);
    const ltr = idx >= 0 && LETTERS[idx] ? LETTERS[idx] : label;
    const opt = idx >= 0 ? q.options[idx] : undefined;
    if (!opt) return ltr;
    const val = formatMath(L(opt.textEn, opt.textHi));
    return `${ltr} (${val})`;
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
      <Pressable onPress={() => setOpen(!open)} style={{ flexDirection: 'row', gap: 10, minHeight: 48 }} accessibilityRole="button" accessibilityState={{ expanded: open }} aria-expanded={open}>
        <Ionicons name={icon} size={22} color={color} />
        <View style={{ flex: 1 }}>
          <AppText variant="card" numberOfLines={open ? undefined : 2}>{n}. {formatMath(L(q.textEn, q.textHi))}</AppText>
          <AppText size={12} muted style={{ marginTop: 4 }}>
            {t('result.yourAnswer')}: {yours ?? t('result.notAnswered')} · {t('result.correctAnswer')}: {correct} · {q.marksAwarded > 0 ? '+' : ''}{q.marksAwarded}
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
            solutionDetails={q.solutionDetails}
            showSolution
            compact
          />
          {q.options.map((o, i) => {
            const isCorrect = q.correctLabels?.includes(o.label);
            const picked = q.selectedLabels.includes(o.label);
            const optImg = resolveMediaUrl(o.imageUrl);
            return (
              <View key={o.label} style={[styles.opt, isCorrect && styles.optCorrect, picked && !isCorrect && styles.optWrong]}>
                <AppText weight="extrabold" size={12} color={isCorrect ? palette.green : picked ? palette.red : '#6B7280'}>{LETTERS[i] ?? o.label}</AppText>
                <View style={{ flex: 1, gap: 4 }}>
                  <AppText variant="body">{formatMath(L(o.textEn, o.textHi))}</AppText>
                  {optImg ? <Image source={{ uri: optImg }} style={{ width: '100%', height: 110, borderRadius: 8 }} resizeMode="contain" /> : null}
                </View>
              </View>
            );
          })}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  opt: { flexDirection: 'row', gap: 10, alignItems: 'center', padding: 10, borderRadius: 10, backgroundColor: '#F9FAFB' },
  optCorrect: { backgroundColor: '#ECFDF5' },
  optWrong: { backgroundColor: '#FEF2F2' },
});
