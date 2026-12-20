import { Ionicons } from '@expo/vector-icons';
import type { ContentBlock, PaperOption, QuestionPassageDto, SolutionDetails } from '@testwise/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { resolveMediaUrl } from '../lib/api';
import { useLocalized } from '../lib/format';
import { formatLatex, formatMath, formatRichText } from '../lib/math';
import { light, palette, radius, type Theme } from '../theme/tokens';
import { useReducedMotion } from './Motion';
import { AppText, MIN_TOUCH_TARGET } from './ui';

export interface QuestionContentRendererProps {
  textEn: string;
  textHi?: string | null;
  imageUrl?: string | null;
  contentBlocks?: ContentBlock[] | null;
  contentBlocksHi?: ContentBlock[] | null;
  passage?: QuestionPassageDto | null;
  solutionEn?: string | null;
  solutionHi?: string | null;
  solutionImageUrl?: string | null;
  solutionBlocks?: ContentBlock[] | null;
  solutionBlocksHi?: ContentBlock[] | null;
  solutionDetails?: SolutionDetails | null;
  showSolution?: boolean;
  theme?: Theme;
  compact?: boolean;
  languageOverride?: 'EN' | 'HI';
}

export interface OptionContentRendererProps {
  option: Pick<PaperOption, 'label' | 'textEn' | 'textHi' | 'imageUrl' | 'contentBlocks'>;
  theme?: Theme;
  compact?: boolean;
  textColor?: string;
  languageOverride?: 'EN' | 'HI';
  /** Set true when rendered inside a Pressable option button to avoid nested interactive controls on Web. */
  interactiveParent?: boolean;
  onZoomImage?: (uri: string, caption?: string) => void;
}

interface ZoomPayload {
  uri: string;
  caption?: string;
}

function useContentPicker(languageOverride?: 'EN' | 'HI') {
  const { i18n } = useTranslation();
  const globalPick = useLocalized();
  const isHindi = languageOverride ? languageOverride === 'HI' : i18n.language === 'hi';
  const pick = <T extends string | null | undefined>(en: T, hi: T): T =>
    languageOverride ? ((isHindi && hi ? hi : en) as T) : globalPick(en, hi);
  return { isHindi, pick };
}

function DiagramZoomModal({
  zoom,
  onClose,
}: {
  zoom: ZoomPayload | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  return (
    <Modal
      visible={Boolean(zoom)}
      transparent
      animationType={reduced ? 'none' : 'fade'}
      onRequestClose={onClose}
    >
      <View style={styles.zoomBackdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
        />
        {zoom && (
          <View style={styles.zoomContent} pointerEvents="box-none">
            <Image source={{ uri: zoom.uri }} style={styles.zoomImg} resizeMode="contain" />
            {zoom.caption ? (
              <View style={styles.zoomCaptionBox}>
                <AppText size={13} color="#F8FAFC" style={{ textAlign: 'center' }}>
                  {zoom.caption}
                </AppText>
              </View>
            ) : null}
          </View>
        )}
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          style={styles.zoomCloseBtn}
        >
          <Ionicons name="close" size={22} color="#FFFFFF" />
        </Pressable>
      </View>
    </Modal>
  );
}

function ZoomableDiagram({
  uri,
  alt,
  caption,
  height,
  interactiveParent = false,
  onZoom,
  theme = light,
}: {
  uri: string;
  alt?: string;
  caption?: string;
  height: number;
  interactiveParent?: boolean;
  onZoom: (payload: ZoomPayload) => void;
  theme?: Theme;
}) {
  const captionFormatted = caption ? formatMath(caption) : undefined;
  const img = (
    <View style={[styles.diagramFrame, { borderColor: theme.border }]}>
      <Image source={{ uri }} style={[styles.blockImage, { height }]} resizeMode="contain" />
      {!interactiveParent && (
        <View style={styles.zoomBadge} pointerEvents="none">
          <Ionicons name="expand-outline" size={13} color="#FFFFFF" />
        </View>
      )}
    </View>
  );

  if (interactiveParent) {
    return (
      <View style={{ gap: 4 }}>
        {img}
        {captionFormatted ? (
          <AppText size={11} theme={theme} muted style={{ textAlign: 'center' }}>
            {captionFormatted}
          </AppText>
        ) : null}
      </View>
    );
  }

  return (
    <Pressable
      onPress={() => onZoom({ uri, caption: captionFormatted || alt })}
      accessibilityRole="button"
      accessibilityLabel={alt || captionFormatted || 'Question diagram'}
      accessibilityHint="Opens enlarged diagram preview"
      style={({ pressed }) => [pressed && { opacity: 0.9 }]}
    >
      {img}
      {captionFormatted ? (
        <AppText size={11} theme={theme} muted style={{ textAlign: 'center', marginTop: 4 }}>
          {captionFormatted}
        </AppText>
      ) : null}
    </Pressable>
  );
}

function normalizeForDedup(value: string): string {
  return value
    .replace(/^(?:Q|प्र)\s*\d+[.)]\s*/i, '')
    .replace(/\$+/g, '')
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/\\[a-zA-Z]+\{([^}]*)\}/g, '$1')
    .replace(/[{}]/g, '')
    .replace(/[\u00A0\s]+/g, ' ')
    .replace(/\s*([(),.:;+\-×÷=√/^])\s*/g, '$1')
    .trim()
    .toLowerCase();
}

function blockInlineText(block: ContentBlock): string | null {
  if (block.type === 'text') return formatRichText(block.text, block.html);
  if (block.type === 'math') return formatLatex(block.latex);
  return null;
}

/** Shared renderer for ContentBlock[] across stems, passages, hints, options, and solutions. */
export function RichBlocksList({
  blocks,
  theme = light,
  compact = false,
  textColor,
  interactiveParent = false,
  skipDuplicateText,
  onZoomImage,
}: {
  blocks?: ContentBlock[] | null;
  theme?: Theme;
  compact?: boolean;
  textColor?: string;
  interactiveParent?: boolean;
  skipDuplicateText?: string;
  onZoomImage?: (payload: ZoomPayload) => void;
}) {
  const [localZoom, setLocalZoom] = useState<ZoomPayload | null>(null);
  const triggerZoom = onZoomImage ?? setLocalZoom;

  if (!blocks || blocks.length === 0) return null;

  let filtered = blocks;
  if (skipDuplicateText) {
    const targetNorm = normalizeForDedup(skipDuplicateText);
    const inlineParts: string[] = [];
    for (const b of blocks) {
      const part = blockInlineText(b);
      if (part) inlineParts.push(part);
    }
    const joinedNorm = normalizeForDedup(inlineParts.join(' '));
    const joinedTightNorm = normalizeForDedup(inlineParts.join(''));
    const allInlineMatch =
      targetNorm.length > 0 && (joinedNorm === targetNorm || joinedTightNorm === targetNorm);

    if (allInlineMatch) {
      // Every text/math block collectively reproduces primaryText; retain only non-text media/structural blocks.
      filtered = blocks.filter((b) => b.type !== 'text' && b.type !== 'math');
    } else {
      filtered = blocks.filter((b) => {
        if (b.type === 'text' || b.type === 'math') {
          const rendered = blockInlineText(b);
          if (!rendered) return false;
          const partNorm = normalizeForDedup(rendered);
          return partNorm !== targetNorm;
        }
        return true;
      });
    }
  }

  if (filtered.length === 0) return null;

  const renderBlock = (block: ContentBlock, idx: number) => {
    if (block.type === 'text') {
      const rendered = formatRichText(block.text, block.html);
      if (!rendered) return null;
      return (
        <AppText
          key={`tb-${idx}`}
          size={compact ? 14 : 16}
          color={textColor}
          theme={theme}
          style={{ lineHeight: compact ? 21 : 25 }}
        >
          {rendered}
        </AppText>
      );
    }

    if (block.type === 'math') {
      const formatted = formatLatex(block.latex);
      if (!formatted) return null;
      if (!block.display) {
        return (
          <AppText
            key={`mb-${idx}`}
            weight="semibold"
            size={compact ? 14 : 15}
            color={textColor}
            theme={theme}
            style={{ lineHeight: compact ? 21 : 24 }}
          >
            {formatted}
          </AppText>
        );
      }
      return (
        <View
          key={`mb-${idx}`}
          style={[
            styles.mathBox,
            styles.mathBoxDisplay,
            {
              backgroundColor: theme.name === 'arena' ? 'rgba(255,255,255,0.08)' : '#F5F4EF',
              borderColor: theme.name === 'arena' ? 'rgba(255,255,255,0.12)' : '#E5E2D9',
            },
          ]}
        >
          <AppText
            weight="semibold"
            size={compact ? 15 : 16}
            color={textColor}
            theme={theme}
            style={styles.mathTextDisplay}
          >
            {formatted}
          </AppText>
        </View>
      );
    }

    if (block.type === 'image') {
      const uri = resolveMediaUrl(block.url);
      if (!uri) return null;
      return (
        <ZoomableDiagram
          key={`ib-${idx}`}
          uri={uri}
          alt={block.alt}
          caption={block.caption}
          height={compact ? 136 : 184}
          interactiveParent={interactiveParent}
          onZoom={triggerZoom}
          theme={theme}
        />
      );
    }

    if (block.type === 'table') {
      return (
        <View key={`tbl-${idx}`} style={{ gap: 4 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator style={styles.tableScroll}>
            <View style={[styles.tableWrap, { borderColor: theme.border }]}>
              {block.headers?.length ? (
                <View
                  style={[
                    styles.tableRow,
                    { backgroundColor: theme.name === 'arena' ? 'rgba(255,255,255,0.1)' : '#EDEAE2' },
                  ]}
                >
                  {block.headers.map((h, hIdx) => (
                    <View key={hIdx} style={[styles.tableCell, { borderColor: theme.border }]}>
                      <AppText weight="bold" size={12} color={textColor} theme={theme}>
                        {formatMath(h)}
                      </AppText>
                    </View>
                  ))}
                </View>
              ) : null}
              {block.rows.map((row, rIdx) => (
                <View key={rIdx} style={[styles.tableRow, { borderTopWidth: 1, borderColor: theme.border }]}>
                  {row.map((cell, cIdx) => (
                    <View key={cIdx} style={[styles.tableCell, { borderColor: theme.border }]}>
                      <AppText size={12} color={textColor} theme={theme}>
                        {formatMath(cell)}
                      </AppText>
                    </View>
                  ))}
                </View>
              ))}
            </View>
          </ScrollView>
          {block.caption ? (
            <AppText size={11} theme={theme} muted>
              {formatMath(block.caption)}
            </AppText>
          ) : null}
        </View>
      );
    }

    if (block.type === 'code') {
      return (
        <ScrollView key={`cb-${idx}`} horizontal style={styles.codeBox}>
          <View style={{ gap: 4 }}>
            {block.language ? (
              <AppText size={10} weight="bold" color="#94A3B8" style={{ textTransform: 'uppercase' }}>
                {block.language}
              </AppText>
            ) : null}
            <AppText size={13} color="#F8FAFC" style={{ fontFamily: 'monospace' }}>
              {block.code}
            </AppText>
          </View>
        </ScrollView>
      );
    }

    if (block.type === 'passage') {
      return (
        <View
          key={`pb-${idx}`}
          style={[
            styles.passageBox,
            {
              backgroundColor: theme.name === 'arena' ? 'rgba(255,255,255,0.06)' : '#FAF9F5',
              borderColor: theme.border,
            },
          ]}
        >
          {block.title ? (
            <AppText weight="bold" size={13} color={textColor} theme={theme} style={{ marginBottom: 4 }}>
              {formatMath(block.title)}
            </AppText>
          ) : null}
          <AppText size={13} color={textColor} theme={theme} prose>
            {formatMath(block.body)}
          </AppText>
          {block.blocks?.length ? (
            <View style={{ marginTop: 8, gap: 6 }}>
              <RichBlocksList
                blocks={block.blocks}
                theme={theme}
                compact
                textColor={textColor}
                interactiveParent={interactiveParent}
                onZoomImage={triggerZoom}
              />
            </View>
          ) : null}
        </View>
      );
    }

    return null;
  };

  return (
    <View style={{ gap: 8 }}>
      {filtered.map((b, idx) => renderBlock(b, idx))}
      {!onZoomImage && <DiagramZoomModal zoom={localZoom} onClose={() => setLocalZoom(null)} />}
    </View>
  );
}

/** Rich option renderer supporting localized math text, ContentBlock[], and option diagrams. */
export function OptionContentRenderer({
  option,
  theme = light,
  compact = false,
  textColor,
  languageOverride,
  interactiveParent = false,
  onZoomImage,
}: OptionContentRendererProps) {
  const { pick } = useContentPicker(languageOverride);
  const [localZoom, setLocalZoom] = useState<ZoomPayload | null>(null);
  const primaryText = formatMath(pick(option.textEn, option.textHi));
  const resolvedImage = resolveMediaUrl(option.imageUrl);
  const hasImageInBlocks = Boolean(
    resolvedImage &&
      option.contentBlocks?.some((b) => b.type === 'image' && resolveMediaUrl(b.url) === resolvedImage),
  );

  const handleZoom = (payload: ZoomPayload) => {
    if (onZoomImage) onZoomImage(payload.uri, payload.caption);
    else setLocalZoom(payload);
  };

  return (
    <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
      {primaryText ? (
        <AppText
          size={compact ? 14 : 15}
          weight="medium"
          color={textColor}
          theme={theme}
          style={{ lineHeight: compact ? 20 : 22 }}
        >
          {primaryText}
        </AppText>
      ) : null}

      <RichBlocksList
        blocks={option.contentBlocks}
        theme={theme}
        compact
        textColor={textColor}
        interactiveParent={interactiveParent}
        skipDuplicateText={primaryText}
        onZoomImage={handleZoom}
      />

      {resolvedImage && !hasImageInBlocks && (
        <ZoomableDiagram
          uri={resolvedImage}
          alt={`Option ${option.label} diagram`}
          height={compact ? 92 : 116}
          interactiveParent={interactiveParent}
          onZoom={handleZoom}
          theme={theme}
        />
      )}

      {!onZoomImage && !interactiveParent && (
        <DiagramZoomModal zoom={localZoom} onClose={() => setLocalZoom(null)} />
      )}
    </View>
  );
}

/**
 * Shared rich Question Bank V5 renderer for Exam Player, Practice, Duels, Post-Battle Analysis & Notebook.
 * Handles relative /uploads resolution, LaTeX/math symbols, tables, code, expandable passages,
 * zoomable diagrams, Hindi/English localization, and structured pedagogical solution breakdowns.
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
  solutionImageUrl,
  solutionBlocks,
  solutionBlocksHi,
  solutionDetails,
  showSolution = false,
  theme = light,
  compact = false,
  languageOverride,
}: QuestionContentRendererProps) {
  const { t } = useTranslation();
  const { isHindi, pick } = useContentPicker(languageOverride);
  const [zoom, setZoom] = useState<ZoomPayload | null>(null);
  const [passageOpen, setPassageOpen] = useState(false);

  const primaryText = formatMath(pick(textEn, textHi));
  const resolvedImage = resolveMediaUrl(imageUrl);
  const activeBlocks = isHindi && contentBlocksHi?.length ? contentBlocksHi : contentBlocks;

  const solutionPrimary = formatMath(pick(solutionEn ?? null, solutionHi ?? null));
  const activeSolutionBlocks =
    isHindi && solutionBlocksHi?.length ? solutionBlocksHi : solutionBlocks;
  const resolvedSolutionImage = resolveMediaUrl(solutionImageUrl);
  const hasSolutionImageInBlocks = Boolean(
    resolvedSolutionImage &&
      activeSolutionBlocks?.some(
        (b) => b.type === 'image' && resolveMediaUrl(b.url) === resolvedSolutionImage,
      ),
  );

  const hasSolutionBody = Boolean(
    solutionPrimary ||
      resolvedSolutionImage ||
      (activeSolutionBlocks && activeSolutionBlocks.length > 0) ||
      solutionDetails,
  );

  const passageBlocks =
    isHindi && passage?.contentBlocksHi?.length ? passage.contentBlocksHi : passage?.contentBlocks;

  return (
    <View style={{ gap: 10 }}>
      {passage && (
        <View
          style={[
            styles.passageBox,
            {
              backgroundColor: theme.name === 'arena' ? 'rgba(255,255,255,0.06)' : '#FAF9F5',
              borderColor: theme.border,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: passageOpen }}
            onPress={() => setPassageOpen((p) => !p)}
            style={styles.passageHeader}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
              <Ionicons name="book-outline" size={15} color={theme.primary} />
              <AppText weight="bold" size={13} theme={theme} numberOfLines={1}>
                {formatMath(pick(passage.titleEn, passage.titleHi)) || 'Reference Passage'}
              </AppText>
            </View>
            <Ionicons name={passageOpen ? 'chevron-up' : 'chevron-down'} size={16} color={theme.textMuted} />
          </Pressable>
          {passageOpen ? (
            <View style={{ marginTop: 8, gap: 8 }}>
              <AppText size={13} theme={theme} prose>
                {formatMath(pick(passage.bodyEn, passage.bodyHi))}
              </AppText>
              <RichBlocksList blocks={passageBlocks} theme={theme} compact skipDuplicateText={formatMath(pick(passage.bodyEn, passage.bodyHi))} onZoomImage={setZoom} />
            </View>
          ) : (
            <AppText size={12} theme={theme} muted numberOfLines={2} style={{ marginTop: 4 }}>
              {formatMath(pick(passage.bodyEn, passage.bodyHi))}
            </AppText>
          )}
        </View>
      )}

      {primaryText ? (
        <AppText weight="bold" size={compact ? 15 : 17} theme={theme} style={{ lineHeight: compact ? 22 : 26 }}>
          {primaryText}
        </AppText>
      ) : null}

      <RichBlocksList
        blocks={activeBlocks}
        theme={theme}
        compact={compact}
        skipDuplicateText={primaryText}
        onZoomImage={setZoom}
      />

      {resolvedImage && !activeBlocks?.some((b) => b.type === 'image' && resolveMediaUrl(b.url) === resolvedImage) && (
        <ZoomableDiagram
          uri={resolvedImage}
          alt="Question diagram"
          height={compact ? 150 : 188}
          onZoom={setZoom}
          theme={theme}
        />
      )}

      {showSolution && hasSolutionBody && (
        <View
          style={[
            styles.solutionCard,
            {
              backgroundColor: theme.name === 'arena' ? 'rgba(59,130,246,0.14)' : '#F0F6FF',
              borderColor: theme.name === 'arena' ? 'rgba(96,165,250,0.3)' : '#DBEAFE',
            },
          ]}
        >
          <AppText weight="bold" size={12} color={theme.name === 'arena' ? '#93C5FD' : '#1D4ED8'}>
            {t('result.solution')}
          </AppText>

          {solutionPrimary ? (
            <AppText size={14} theme={theme} prose style={{ marginTop: 6 }}>
              {solutionPrimary}
            </AppText>
          ) : null}

          {activeSolutionBlocks && activeSolutionBlocks.length > 0 && (
            <View style={{ marginTop: 8 }}>
              <RichBlocksList
                blocks={activeSolutionBlocks}
                theme={theme}
                compact
                skipDuplicateText={solutionPrimary}
                onZoomImage={setZoom}
              />
            </View>
          )}

          {resolvedSolutionImage && !hasSolutionImageInBlocks && (
            <View style={{ marginTop: 8 }}>
              <ZoomableDiagram
                uri={resolvedSolutionImage}
                alt="Solution diagram"
                height={compact ? 140 : 176}
                onZoom={setZoom}
                theme={theme}
              />
            </View>
          )}

          {solutionDetails?.conceptAndFormula && (
            <View style={{ marginTop: 10, gap: 4 }}>
              <AppText weight="bold" size={12} theme={theme}>
                Key Concept & Formulas
              </AppText>
              {solutionDetails.conceptAndFormula.summary ? (
                <AppText size={13} theme={theme} prose>
                  {formatMath(solutionDetails.conceptAndFormula.summary)}
                </AppText>
              ) : null}
              {solutionDetails.conceptAndFormula.keyFormulas?.length ? (
                <View style={{ gap: 4, marginTop: 4 }}>
                  {solutionDetails.conceptAndFormula.keyFormulas.map((f, idx) => (
                    <View
                      key={idx}
                      style={[
                        styles.formulaChip,
                        { backgroundColor: theme.name === 'arena' ? 'rgba(255,255,255,0.08)' : '#FFFFFF' },
                      ]}
                    >
                      <AppText weight="semibold" size={12.5} theme={theme}>
                        {formatLatex(f)}
                      </AppText>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          )}

          {solutionDetails?.stepByStep && solutionDetails.stepByStep.length > 0 && (
            <View style={{ marginTop: 10, gap: 8 }}>
              {solutionDetails.stepByStep.map((st, idx) => (
                <View key={idx} style={{ gap: 4 }}>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <AppText weight="bold" size={12} color={theme.name === 'arena' ? '#93C5FD' : '#1D4ED8'}>
                      {st.stepNumber}.
                    </AppText>
                    <AppText size={13} theme={theme} style={{ flex: 1 }}>
                      {st.title ? `${formatMath(st.title)}: ` : ''}
                      {formatMath(st.content)}
                    </AppText>
                  </View>
                  {st.blocks?.length ? (
                    <View style={{ paddingLeft: 18 }}>
                      <RichBlocksList blocks={st.blocks} theme={theme} compact onZoomImage={setZoom} />
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
          )}

          {solutionDetails?.shortcutMethod?.content && (
            <View
              style={[
                styles.shortcutBox,
                { backgroundColor: theme.name === 'arena' ? 'rgba(245,158,11,0.16)' : '#FFFBEB' },
              ]}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <AppText weight="bold" size={12} color={theme.name === 'arena' ? '#FCD34D' : '#B45309'}>
                  {solutionDetails.shortcutMethod.title
                    ? formatMath(solutionDetails.shortcutMethod.title)
                    : 'Shortcut Method'}
                </AppText>
                {solutionDetails.shortcutMethod.timeSavedSec ? (
                  <AppText numeric weight="bold" size={11} color={theme.name === 'arena' ? '#FDE68A' : '#92400E'}>
                    ~{solutionDetails.shortcutMethod.timeSavedSec}s saved
                  </AppText>
                ) : null}
              </View>
              <AppText size={13} theme={theme} style={{ marginTop: 4 }}>
                {formatMath(solutionDetails.shortcutMethod.content)}
              </AppText>
              {solutionDetails.shortcutMethod.blocks?.length ? (
                <View style={{ marginTop: 6 }}>
                  <RichBlocksList
                    blocks={solutionDetails.shortcutMethod.blocks}
                    theme={theme}
                    compact
                    onZoomImage={setZoom}
                  />
                </View>
              ) : null}
            </View>
          )}

          {solutionDetails?.commonMistakes && solutionDetails.commonMistakes.length > 0 && (
            <View style={{ marginTop: 10, gap: 4 }}>
              <AppText weight="bold" size={12} color={theme.name === 'arena' ? '#FCA5A5' : '#B91C1C'}>
                Common Pitfalls
              </AppText>
              {solutionDetails.commonMistakes.map((m, idx) => (
                <AppText key={idx} size={12.5} theme={theme}>
                  • {formatMath(m)}
                </AppText>
              ))}
            </View>
          )}
        </View>
      )}

      <DiagramZoomModal zoom={zoom} onClose={() => setZoom(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  diagramFrame: {
    position: 'relative',
    borderRadius: radius.sm,
    borderWidth: 1,
    overflow: 'hidden',
    backgroundColor: 'rgba(148,163,184,0.08)',
  },
  blockImage: { width: '100%', height: 184 },
  zoomBadge: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(23,26,33,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mathBox: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  mathBoxDisplay: {
    paddingVertical: 12,
    alignItems: 'center',
  },
  mathTextDisplay: {
    textAlign: 'center',
  },
  tableScroll: { marginVertical: 4 },
  tableWrap: { borderWidth: 1, borderRadius: radius.sm, overflow: 'hidden' },
  tableRow: { flexDirection: 'row' },
  tableCell: { paddingHorizontal: 10, paddingVertical: 6, minWidth: 92, borderRightWidth: 1 },
  codeBox: { backgroundColor: '#0F172A', padding: 12, borderRadius: radius.sm },
  passageBox: { borderWidth: 1, borderRadius: radius.sm, padding: 12 },
  passageHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 },
  solutionCard: { padding: 13, borderRadius: radius.sm, borderWidth: 1 },
  formulaChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(59,130,246,0.18)',
  },
  shortcutBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.28)',
  },
  zoomBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  zoomContent: {
    width: '100%',
    height: '86%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  zoomImg: { width: '100%', flex: 1 },
  zoomCaptionBox: {
    backgroundColor: 'rgba(23,26,33,0.85)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    maxWidth: 520,
  },
  zoomCloseBtn: {
    position: 'absolute',
    top: 32,
    right: 20,
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
