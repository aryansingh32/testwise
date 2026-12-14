import { Ionicons } from '@expo/vector-icons';
import type { ContentBlock, QuestionPassageDto, SolutionDetails } from '@testwise/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { resolveMediaUrl } from '../lib/api';
import { useLocalized } from '../lib/format';
import { formatMath } from '../lib/math';
import { palette, radius, type Theme, light } from '../theme/tokens';
import { AppText } from './ui';

interface QuestionContentRendererProps {
  textEn: string;
  textHi?: string | null;
  imageUrl?: string | null;
  contentBlocks?: ContentBlock[] | null;
  contentBlocksHi?: ContentBlock[] | null;
  passage?: QuestionPassageDto | null;
  solutionEn?: string | null;
  solutionHi?: string | null;
  solutionDetails?: SolutionDetails | null;
  showSolution?: boolean;
  theme?: Theme;
  compact?: boolean;
}

/**
 * Shared rich Question Bank V5 renderer for Battle Player, Post-Battle Analysis, Mistakes & Practice.
 * Handles relative /uploads resolution, LaTeX/math symbols, tables, code, expandable passages, zoomable diagrams,
 * Hindi/English localization, and structured pedagogical solution breakdowns.
 */
export function QuestionContentRenderer({
  textEn,
  textHi,
  imageUrl,
  contentBlocks,
  contentBlocksHi,
  passage,
  solutionEn,
  solutionHi,
  solutionDetails,
  showSolution = false,
  theme = light,
  compact = false,
}: QuestionContentRendererProps) {
  const { t, i18n } = useTranslation();
  const L = useLocalized();
  const isHindi = i18n.language === 'hi';
  const [zoomUri, setZoomUri] = useState<string | null>(null);
  const [passageOpen, setPassageOpen] = useState(false);

  const primaryText = formatMath(L(textEn, textHi));
  const resolvedImage = resolveMediaUrl(imageUrl);
  const activeBlocks = isHindi && contentBlocksHi?.length ? contentBlocksHi : contentBlocks;

  const renderBlock = (block: ContentBlock, idx: number) => {
    if (block.type === 'text') {
      return (
        <AppText key={`tb-${idx}`} size={compact ? 14 : 16} theme={theme} style={{ lineHeight: compact ? 21 : 25 }}>
          {formatMath(block.text)}
        </AppText>
      );
    }
    if (block.type === 'math') {
      return (
        <View
          key={`mb-${idx}`}
          style={[styles.mathBox, { backgroundColor: theme.name === 'arena' ? 'rgba(255,255,255,0.06)' : '#F3F4F6' }]}
        >
          <AppText weight="semibold" size={15} theme={theme} style={{ fontFamily: 'monospace' }}>
            {formatMath(block.latex)}
          </AppText>
        </View>
      );
    }
    if (block.type === 'image') {
      const uri = resolveMediaUrl(block.url);
      if (!uri) return null;
      return (
        <Pressable key={`ib-${idx}`} onPress={() => setZoomUri(uri)} accessibilityRole="button" accessibilityLabel={block.alt || 'Diagram'}>
          <Image source={{ uri }} style={[styles.blockImage, compact && { height: 140 }]} resizeMode="contain" />
          {block.caption ? (
            <AppText size={11} theme={theme} muted style={{ textAlign: 'center', marginTop: 4 }}>
              {block.caption}
            </AppText>
          ) : null}
        </Pressable>
      );
    }
    if (block.type === 'table') {
      return (
        <ScrollView key={`tbl-${idx}`} horizontal showsHorizontalScrollIndicator style={styles.tableScroll}>
          <View style={[styles.tableWrap, { borderColor: theme.border }]}>
            {block.headers?.length ? (
              <View style={[styles.tableRow, { backgroundColor: theme.name === 'arena' ? 'rgba(255,255,255,0.1)' : '#E5E7EB' }]}>
                {block.headers.map((h, hIdx) => (
                  <View key={hIdx} style={[styles.tableCell, { borderColor: theme.border }]}>
                    <AppText weight="bold" size={12} theme={theme}>{formatMath(h)}</AppText>
                  </View>
                ))}
              </View>
            ) : null}
            {block.rows.map((row, rIdx) => (
              <View key={rIdx} style={[styles.tableRow, { borderTopWidth: 1, borderColor: theme.border }]}>
                {row.map((cell, cIdx) => (
                  <View key={cIdx} style={[styles.tableCell, { borderColor: theme.border }]}>
                    <AppText size={12} theme={theme}>{formatMath(cell)}</AppText>
                  </View>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      );
    }
    if (block.type === 'code') {
      return (
        <ScrollView key={`cb-${idx}`} horizontal style={styles.codeBox}>
          <AppText size={13} color="#F8FAFC" style={{ fontFamily: 'monospace' }}>
            {block.code}
          </AppText>
        </ScrollView>
      );
    }
    return null;
  };

  return (
    <View style={{ gap: 10 }}>
      {passage && (
        <View style={[styles.passageBox, { backgroundColor: theme.name === 'arena' ? 'rgba(255,255,255,0.06)' : '#F8FAFC', borderColor: theme.border }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setPassageOpen((p) => !p)}
            style={styles.passageHeader}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
              <Ionicons name="book-outline" size={15} color={theme.primary} />
              <AppText weight="bold" size={13} theme={theme} numberOfLines={1}>
                {L(passage.titleEn, passage.titleHi) || 'Reference Passage'}
              </AppText>
            </View>
            <Ionicons name={passageOpen ? 'chevron-up' : 'chevron-down'} size={16} color={theme.textMuted} />
          </Pressable>
          {passageOpen ? (
            <AppText size={13} theme={theme} prose style={{ marginTop: 8 }}>
              {formatMath(L(passage.bodyEn, passage.bodyHi))}
            </AppText>
          ) : (
            <AppText size={12} theme={theme} muted numberOfLines={2} style={{ marginTop: 4 }}>
              {formatMath(L(passage.bodyEn, passage.bodyHi))}
            </AppText>
          )}
        </View>
      )}

      <AppText weight="bold" size={compact ? 15 : 17} theme={theme} style={{ lineHeight: compact ? 22 : 26 }}>
        {primaryText}
      </AppText>

      {activeBlocks && activeBlocks.length > 0 && (
        <View style={{ gap: 8 }}>
          {activeBlocks
            .filter((b) => !(b.type === 'text' && b.text.trim() === primaryText.trim()))
            .map((b, idx) => renderBlock(b, idx))}
        </View>
      )}

      {resolvedImage && !activeBlocks?.some((b) => b.type === 'image' && resolveMediaUrl(b.url) === resolvedImage) && (
        <Pressable onPress={() => setZoomUri(resolvedImage)} accessibilityRole="button" accessibilityLabel="Question diagram">
          <Image source={{ uri: resolvedImage }} style={[styles.blockImage, compact && { height: 150 }]} resizeMode="contain" />
        </Pressable>
      )}

      {showSolution && (solutionEn || solutionHi || solutionDetails) && (
        <View style={[styles.solutionCard, { backgroundColor: theme.name === 'arena' ? 'rgba(59,130,246,0.14)' : '#EFF6FF' }]}>
          <AppText weight="bold" size={12} color={theme.name === 'arena' ? '#93C5FD' : '#1D4ED8'}>
            {t('result.solution')}
          </AppText>
          {(solutionEn || solutionHi) && (
            <AppText size={14} theme={theme} prose style={{ marginTop: 6 }}>
              {formatMath(L(solutionEn, solutionHi))}
            </AppText>
          )}
          {solutionDetails?.conceptAndFormula?.summary && (
            <View style={{ marginTop: 8, gap: 4 }}>
              <AppText weight="bold" size={12} theme={theme}>
                Key Concept
              </AppText>
              <AppText size={13} theme={theme} prose>
                {formatMath(solutionDetails.conceptAndFormula.summary)}
              </AppText>
            </View>
          )}
          {solutionDetails?.stepByStep && solutionDetails.stepByStep.length > 0 && (
            <View style={{ marginTop: 8, gap: 6 }}>
              {solutionDetails.stepByStep.map((st, idx) => (
                <View key={idx} style={{ flexDirection: 'row', gap: 6 }}>
                  <AppText weight="bold" size={12} color={palette.blue}>{st.stepNumber}.</AppText>
                  <AppText size={13} theme={theme} style={{ flex: 1 }}>
                    {st.title ? `${st.title}: ` : ''}
                    {formatMath(st.content)}
                  </AppText>
                </View>
              ))}
            </View>
          )}
          {solutionDetails?.shortcutMethod?.content && (
            <View style={{ marginTop: 8, padding: 10, borderRadius: 8, backgroundColor: 'rgba(245,158,11,0.12)' }}>
              <AppText weight="bold" size={12} color={palette.amberDark}>
                Shortcut Method
              </AppText>
              <AppText size={13} theme={theme} style={{ marginTop: 4 }}>
                {formatMath(solutionDetails.shortcutMethod.content)}
              </AppText>
            </View>
          )}
        </View>
      )}

      <Modal visible={Boolean(zoomUri)} transparent animationType="fade" onRequestClose={() => setZoomUri(null)}>
        <Pressable style={styles.zoomBackdrop} onPress={() => setZoomUri(null)} accessibilityRole="button" accessibilityLabel="Close image preview">
          {zoomUri && <Image source={{ uri: zoomUri }} style={styles.zoomImg} resizeMode="contain" />}
          <View style={styles.zoomCloseBtn}>
            <Ionicons name="close" size={22} color="#FFFFFF" />
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  blockImage: { width: '100%', height: 184, borderRadius: radius.sm, backgroundColor: 'rgba(148,163,184,0.12)' },
  mathBox: { padding: 10, borderRadius: radius.sm },
  tableScroll: { marginVertical: 4 },
  tableWrap: { borderWidth: 1, borderRadius: radius.sm, overflow: 'hidden' },
  tableRow: { flexDirection: 'row' },
  tableCell: { paddingHorizontal: 10, paddingVertical: 6, minWidth: 92, borderRightWidth: 1 },
  codeBox: { backgroundColor: '#0F172A', padding: 12, borderRadius: radius.sm },
  passageBox: { borderWidth: 1, borderRadius: radius.sm, padding: 12 },
  passageHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 28 },
  solutionCard: { padding: 12, borderRadius: radius.sm },
  zoomBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.88)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  zoomImg: { width: '100%', height: '82%' },
  zoomCloseBtn: { position: 'absolute', top: 32, right: 20, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
});
