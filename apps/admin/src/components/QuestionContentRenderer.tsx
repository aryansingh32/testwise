import {
  parseLegacyRichText,
  type AnswerSpec,
  type ContentBlock,
  type QuestionType,
  type SolutionDetails,
} from '@testwise/shared';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Eye,
  ImageOff,
  Info,
  Lightbulb,
  Sparkles,
  X,
  ZoomIn,
} from 'lucide-react';
import { Fragment, useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { resolveMediaUrl } from '../lib/api';
import type {
  AdminQuestionOptionDto,
  PassageDto,
  QuestionAssetDto,
  QuestionTranslationDto,
} from '../lib/question-bank';
import { MathText, SafeHtmlFragment } from './MathText';
import { Badge, cx } from './ui';

export interface CalloutContentBlock {
  type: 'callout';
  title?: string;
  text?: string;
  body?: string;
  tone?: 'info' | 'warning' | 'neutral' | 'success';
  blocks?: ContentBlock[];
}

export type RenderableContentBlock = ContentBlock | CalloutContentBlock;

interface LightboxImageState {
  src: string;
  alt: string;
  caption?: string;
}

const BLOCK_HTML_RE = /<\/?(?:p|ul|ol|li|table|thead|tbody|tr|th|td)\b/i;

function isInlineFlowBlock(block: RenderableContentBlock): boolean {
  if (block.type === 'math') return !block.display;
  if (block.type === 'text') {
    if (block.format === 'html' && block.html) return !BLOCK_HTML_RE.test(block.html);
    if (block.format === 'html') return !BLOCK_HTML_RE.test(block.text);
    return !BLOCK_HTML_RE.test(block.text);
  }
  return false;
}

function ImageZoomDialog({
  image,
  onClose,
}: {
  image: LightboxImageState | null;
  onClose: () => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (image) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [image]);

  const isOutside = (e: ReactPointerEvent<HTMLDialogElement>, el: HTMLDialogElement) => {
    const r = el.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      onPointerDown={(e) => {
        const el = dialogRef.current;
        pressedOutsideRef.current = !!el && e.target === el && isOutside(e, el);
      }}
      onPointerUp={(e) => {
        const el = dialogRef.current;
        if (el && e.target === el && pressedOutsideRef.current && isOutside(e, el)) {
          el.close();
        }
        pressedOutsideRef.current = false;
      }}
      className="m-auto max-h-[92dvh] w-[min(94vw,960px)] overflow-hidden overscroll-contain rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:overflow-hidden backdrop:bg-slate-950/80 backdrop:overscroll-contain dark:border-slate-700 dark:bg-[#142039] dark:text-slate-100"
    >
      {image && (
        <div className="flex max-h-[92dvh] flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-700">
            <h2 id={titleId} className="min-w-0 truncate text-sm font-semibold">
              {image.caption || image.alt || 'Question figure'}
            </h2>
            <form method="dialog">
              <button
                type="submit"
                autoFocus
                aria-label="Close image preview"
                className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <X size={18} />
              </button>
            </form>
          </div>
          <div className="flex flex-1 items-center justify-center overflow-auto bg-slate-50 p-4 dark:bg-slate-900/60">
            <img
              src={image.src}
              alt={image.alt}
              className="max-h-[75dvh] max-w-full rounded-lg bg-white object-contain p-1 dark:bg-slate-950"
            />
          </div>
          {image.caption && (
            <p className="border-t border-slate-200 px-4 py-2.5 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
              {image.caption}
            </p>
          )}
        </div>
      )}
    </dialog>
  );
}

function ZoomableImageBlock({
  url,
  alt,
  caption,
  width,
  height,
  compact,
  onInspect,
}: {
  url: string;
  alt?: string;
  caption?: string;
  width?: number;
  height?: number;
  compact?: boolean;
  onInspect: (img: LightboxImageState) => void;
}) {
  const src = resolveMediaUrl(url);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src) return null;

  const accessibleAlt = alt?.trim() || caption?.trim() || 'Question diagram';

  if (failed) {
    return (
      <figure className="my-2 rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200">
        <div className="flex items-center gap-2 font-semibold">
          <ImageOff size={15} className="shrink-0" aria-hidden="true" />
          <span>Image could not be loaded</span>
        </div>
        <p className="mt-1 break-all font-mono text-xs opacity-85">{src}</p>
        {accessibleAlt && <figcaption className="mt-1 text-slate-600 dark:text-slate-300">{accessibleAlt}</figcaption>}
      </figure>
    );
  }

  return (
    <figure className={cx('my-2', compact ? 'max-w-xs' : 'max-w-xl')}>
      <button
        type="button"
        onClick={() => onInspect({ src, alt: accessibleAlt, caption })}
        aria-label={`Zoom image: ${accessibleAlt}`}
        className="group relative inline-flex min-h-12 max-w-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 text-left transition-colors hover:border-amber-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 dark:border-slate-700 dark:bg-slate-900"
      >
        <img
          src={src}
          alt={accessibleAlt}
          width={width}
          height={height}
          loading="lazy"
          onError={() => setFailed(true)}
          className={cx(
            'rounded-lg bg-white object-contain',
            compact ? 'max-h-36 max-w-full' : 'max-h-72 max-w-full',
          )}
        />
        <span className="mt-1.5 inline-flex items-center gap-1.5 px-1 text-xs font-medium text-slate-600 group-hover:text-amber-700 dark:text-slate-300 dark:group-hover:text-amber-300">
          <ZoomIn size={13} aria-hidden="true" />
          Click to zoom
          {width && height ? <span className="tabular-nums text-slate-400">({width}×{height})</span> : null}
        </span>
      </button>
      {caption && (
        <figcaption className="mt-1 text-xs text-slate-600 dark:text-slate-300">
          <MathText text={caption} />
        </figcaption>
      )}
    </figure>
  );
}

function MathBlockDisplay({ latex, display }: { latex: string; display?: boolean }) {
  const rendered = useMemo(() => {
    try {
      const html = katex.renderToString(latex, {
        displayMode: Boolean(display),
        throwOnError: false,
        strict: 'ignore',
        trust: false,
      });
      return { html, ok: true };
    } catch {
      return { html: '', ok: false };
    }
  }, [latex, display]);

  if (!rendered.ok) {
    return (
      <code className="inline-block rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 font-mono text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
        {latex}
      </code>
    );
  }

  return (
    <span
      className={display ? 'my-2 block overflow-x-auto py-1 text-center' : 'inline-block max-w-full align-baseline'}
      dangerouslySetInnerHTML={{ __html: rendered.html }}
    />
  );
}

function CalloutBlockView({
  block,
  compact,
  onInspectImage,
}: {
  block: CalloutContentBlock;
  compact?: boolean;
  onInspectImage: (img: LightboxImageState) => void;
}) {
  const tone = block.tone ?? 'neutral';
  const toneCls =
    tone === 'warning'
      ? 'border-amber-200 bg-amber-50/70 text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/25 dark:text-amber-100'
      : tone === 'success'
        ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950 dark:border-emerald-700/60 dark:bg-emerald-950/25 dark:text-emerald-100'
        : tone === 'info'
          ? 'border-indigo-200 bg-indigo-50/70 text-indigo-950 dark:border-indigo-700/60 dark:bg-indigo-950/25 dark:text-indigo-100'
          : 'border-slate-200 bg-slate-50/80 text-slate-900 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-100';

  const Icon = tone === 'warning' ? AlertTriangle : tone === 'success' ? CheckCircle2 : Info;
  const textBody = block.body ?? block.text;

  return (
    <div className={cx('my-2 rounded-xl border p-3 text-sm', toneCls)}>
      {block.title && (
        <div className="mb-1 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide">
          <Icon size={14} className="shrink-0" aria-hidden="true" />
          <span>{block.title}</span>
        </div>
      )}
      {block.blocks?.length ? (
        <BlockListRenderer blocks={block.blocks} compact={compact} onInspectImage={onInspectImage} />
      ) : textBody ? (
        <div className="leading-relaxed">
          <MathText text={textBody} />
        </div>
      ) : null}
    </div>
  );
}

function BlockListRenderer({
  blocks,
  compact,
  onInspectImage,
}: {
  blocks: RenderableContentBlock[];
  compact?: boolean;
  onInspectImage: (img: LightboxImageState) => void;
}) {
  const grouped = useMemo(() => {
    const out: Array<
      | { kind: 'inline-run'; items: RenderableContentBlock[] }
      | { kind: 'block'; item: RenderableContentBlock }
    > = [];
    for (const block of blocks) {
      if (isInlineFlowBlock(block)) {
        const last = out[out.length - 1];
        if (last?.kind === 'inline-run') last.items.push(block);
        else out.push({ kind: 'inline-run', items: [block] });
      } else {
        out.push({ kind: 'block', item: block });
      }
    }
    return out;
  }, [blocks]);

  return (
    <div className={cx('min-w-0 space-y-2', compact ? 'text-xs' : 'text-sm')}>
      {grouped.map((entry, idx) => {
        if (entry.kind === 'inline-run') {
          return (
            <div key={`run-${idx}`} className="min-w-0 break-words leading-relaxed">
              {entry.items.map((item, subIdx) => {
                if (item.type === 'math') {
                  return <MathBlockDisplay key={`m-${idx}-${subIdx}`} latex={item.latex} display={false} />;
                }
                if (item.type === 'text') {
                  if (item.format === 'html' && item.html) {
                    return <SafeHtmlFragment key={`h-${idx}-${subIdx}`} html={item.html} />;
                  }
                  return <MathText key={`t-${idx}-${subIdx}`} text={item.text} />;
                }
                return null;
              })}
            </div>
          );
        }

        const block = entry.item;
        switch (block.type) {
          case 'text': {
            const rawHtml = block.format === 'html' ? (block.html ?? block.text) : null;
            return (
              <div key={`blk-${idx}`} className="min-w-0 break-words leading-relaxed">
                {rawHtml ? <SafeHtmlFragment html={rawHtml} /> : <MathText text={block.text} />}
              </div>
            );
          }
          case 'math':
            return <MathBlockDisplay key={`blk-${idx}`} latex={block.latex} display={block.display ?? true} />;
          case 'image':
            return (
              <ZoomableImageBlock
                key={`blk-${idx}`}
                url={block.url}
                alt={block.alt}
                caption={block.caption}
                width={block.width}
                height={block.height}
                compact={compact}
                onInspect={onInspectImage}
              />
            );
          case 'table':
            return (
              <div
                key={`blk-${idx}`}
                tabIndex={0}
                role="region"
                aria-label={block.caption || 'Question data table'}
                className="my-2 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700"
              >
                <table className="w-full border-collapse text-left text-xs tabular-nums">
                  {block.caption && (
                    <caption className="border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-left font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
                      <MathText text={block.caption} />
                    </caption>
                  )}
                  {block.headers && block.headers.length > 0 && (
                    <thead className="bg-slate-50 dark:bg-slate-800/80">
                      <tr>
                        {block.headers.map((h, hi) => (
                          <th
                            key={`th-${hi}`}
                            scope="col"
                            className="border-b border-r border-slate-200 px-3 py-2 font-semibold text-slate-800 last:border-r-0 dark:border-slate-700 dark:text-slate-100"
                          >
                            <MathText text={h} />
                          </th>
                        ))}
                      </tr>
                    </thead>
                  )}
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                    {block.rows.map((row, ri) => (
                      <tr key={`tr-${ri}`} className="even:bg-slate-50/50 dark:even:bg-slate-800/30">
                        {row.map((cell, ci) => (
                          <td
                            key={`td-${ri}-${ci}`}
                            className="border-r border-slate-200 px-3 py-2 text-slate-700 last:border-r-0 dark:border-slate-700 dark:text-slate-200"
                          >
                            <MathText text={cell} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case 'code':
            return (
              <div
                key={`blk-${idx}`}
                className="my-2 overflow-hidden rounded-xl border border-slate-200 bg-slate-950 text-slate-100 dark:border-slate-700"
              >
                {block.language && (
                  <div className="border-b border-slate-800 px-3 py-1 font-mono text-xs uppercase tracking-wide text-slate-400">
                    {block.language}
                  </div>
                )}
                <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed">
                  <code>{block.code}</code>
                </pre>
              </div>
            );
          case 'callout':
            return (
              <CalloutBlockView
                key={`blk-${idx}`}
                block={block}
                compact={compact}
                onInspectImage={onInspectImage}
              />
            );
          case 'passage':
            return (
              <div
                key={`blk-${idx}`}
                className="my-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/40"
              >
                {block.title && (
                  <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                    <MathText text={block.title} />
                  </p>
                )}
                {block.blocks?.length ? (
                  <BlockListRenderer blocks={block.blocks} compact={compact} onInspectImage={onInspectImage} />
                ) : (
                  <div className="leading-relaxed">
                    <MathText text={block.body} />
                  </div>
                )}
              </div>
            );
        }
      })}
    </div>
  );
}

/**
 * Renders structured `ContentBlock[]`, automatically falling back via `parseLegacyRichText`
 * when `blocks` is empty/null and `fallbackText`/`fallbackImageUrl` is provided.
 */
export function QuestionContentRenderer({
  blocks,
  fallbackText,
  fallbackImageUrl,
  fallbackImageAlt,
  extraImages,
  compact = false,
  className,
}: {
  blocks?: RenderableContentBlock[] | null;
  fallbackText?: string | null;
  fallbackImageUrl?: string | null;
  fallbackImageAlt?: string;
  extraImages?: Array<{ url: string; alt?: string; caption?: string }>;
  compact?: boolean;
  className?: string;
}) {
  const [lightboxImage, setLightboxImage] = useState<LightboxImageState | null>(null);

  const resolvedBlocks = useMemo<RenderableContentBlock[]>(() => {
    const base: RenderableContentBlock[] =
      blocks && blocks.length > 0
        ? blocks
        : parseLegacyRichText(
            fallbackText ?? '',
            fallbackImageUrl ? [{ url: fallbackImageUrl, alt: fallbackImageAlt }] : undefined,
          );

    const existingUrls = new Set(
      base
        .filter((b): b is Extract<RenderableContentBlock, { type: 'image' }> => b.type === 'image')
        .map((b) => resolveMediaUrl(b.url)),
    );

    const out = [...base];
    if (fallbackImageUrl) {
      const resolvedFallback = resolveMediaUrl(fallbackImageUrl);
      if (resolvedFallback && !existingUrls.has(resolvedFallback)) {
        existingUrls.add(resolvedFallback);
        out.push({ type: 'image', url: fallbackImageUrl, ...(fallbackImageAlt ? { alt: fallbackImageAlt } : {}) });
      }
    }
    for (const img of extraImages ?? []) {
      const resolved = resolveMediaUrl(img.url);
      if (!resolved || existingUrls.has(resolved)) continue;
      existingUrls.add(resolved);
      out.push({
        type: 'image',
        url: img.url,
        ...(img.alt ? { alt: img.alt } : {}),
        ...(img.caption ? { caption: img.caption } : {}),
      });
    }
    return out;
  }, [blocks, fallbackText, fallbackImageUrl, fallbackImageAlt, extraImages]);

  if (resolvedBlocks.length === 0) return null;

  return (
    <div className={cx('min-w-0', className)}>
      <BlockListRenderer blocks={resolvedBlocks} compact={compact} onInspectImage={setLightboxImage} />
      <ImageZoomDialog image={lightboxImage} onClose={() => setLightboxImage(null)} />
    </div>
  );
}

export interface QuestionPreviewInput {
  id?: string;
  refId?: string | null;
  type: QuestionType | string;
  difficulty?: string;
  textEn: string;
  textHi?: string | null;
  imageUrl?: string | null;
  solutionEn?: string | null;
  solutionHi?: string | null;
  solutionImageUrl?: string | null;
  contentBlocks?: ContentBlock[] | null;
  solutionBlocks?: ContentBlock[] | null;
  solutionDetails?: SolutionDetails | null;
  answerSpec?: AnswerSpec | null;
  correctLabels?: string[];
  correctNumeric?: number | null;
  numericTolerance?: number | null;
  marks?: number;
  negativeMarks?: number;
  expectedTimeSec?: number | null;
  misconceptionTags?: string[];
  passage?: PassageDto | null;
  options?: AdminQuestionOptionDto[];
  assets?: QuestionAssetDto[];
  translations?: QuestionTranslationDto[];
}

export function formatAnswerSpecSummary(question: {
  type?: string;
  answerSpec?: AnswerSpec | null;
  correctLabels?: string[];
  correctNumeric?: number | null;
  numericTolerance?: number | null;
}): { kindLabel: string; summary: string } {
  const spec = question.answerSpec;
  if (spec) {
    const unit = 'unit' in spec && spec.unit ? ` ${spec.unit}` : '';
    switch (spec.kind) {
      case 'SINGLE':
        return { kindLabel: 'SINGLE', summary: `Correct option: ${spec.correctLabel}` };
      case 'MULTI':
        return { kindLabel: 'MULTI', summary: `Correct options: ${spec.correctLabels.join(', ')}` };
      case 'NUMERIC_EXACT':
        return { kindLabel: 'NUMERIC_EXACT', summary: `Exact numeric value: ${spec.value}${unit}` };
      case 'NUMERIC_TOLERANCE':
        return {
          kindLabel: 'NUMERIC_TOLERANCE',
          summary: `Numeric value: ${spec.value} ± ${spec.tolerance}${unit}`,
        };
      case 'NUMERIC_RANGE': {
        const left = spec.inclusive === false ? '(' : '[';
        const right = spec.inclusive === false ? ')' : ']';
        return {
          kindLabel: 'NUMERIC_RANGE',
          summary: `Accepted range: ${left}${spec.min}, ${spec.max}${right}${unit}`,
        };
      }
      case 'NUMERIC_MULTI':
        return {
          kindLabel: 'NUMERIC_MULTI',
          summary: `Accepted values: ${spec.values.join(', ')}${spec.tolerance ? ` (± ${spec.tolerance})` : ''}${unit}`,
        };
      case 'NUMERIC_DISJOINT':
        return {
          kindLabel: 'NUMERIC_DISJOINT',
          summary: `Disjoint ranges: ${spec.ranges
            .map((r) => `${r.inclusive === false ? '(' : '['}${r.min}, ${r.max}${r.inclusive === false ? ')' : ']'}`)
            .join(' ∪ ')}${unit}`,
        };
    }
  }

  if (question.type === 'NUMERIC') {
    if (question.correctNumeric != null) {
      const tol = question.numericTolerance != null && question.numericTolerance > 0 ? ` ± ${question.numericTolerance}` : '';
      return { kindLabel: 'NUMERIC', summary: `Numeric answer: ${question.correctNumeric}${tol}` };
    }
    return { kindLabel: 'NUMERIC', summary: 'Numeric answer key not set' };
  }

  const labels = question.correctLabels ?? [];
  return {
    kindLabel: question.type === 'MCQ_MULTI' ? 'MULTI' : 'SINGLE',
    summary: labels.length ? `Correct option(s): ${labels.join(', ')}` : 'No correct option marked',
  };
}

function getCorrectLabelSet(question: QuestionPreviewInput): Set<string> {
  if (question.answerSpec?.kind === 'SINGLE') return new Set([question.answerSpec.correctLabel]);
  if (question.answerSpec?.kind === 'MULTI') return new Set(question.answerSpec.correctLabels);
  return new Set(question.correctLabels ?? []);
}

function extractHindiOptionMap(hiTranslation?: QuestionTranslationDto | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!hiTranslation || !Array.isArray(hiTranslation.optionsJson)) return map;
  for (const item of hiTranslation.optionsJson as Array<{ label?: string; textHi?: string; text?: string }>) {
    const label = String(item?.label ?? '').trim().toUpperCase();
    const val = String(item?.textHi ?? item?.text ?? '').trim();
    if (label && val) map.set(label, val);
  }
  return map;
}

function SolutionDetailsSection({
  details,
  compact,
  hindiFont,
}: {
  details: SolutionDetails;
  compact: boolean;
  hindiFont?: boolean;
}) {
  const hasSteps = details.stepByStep && details.stepByStep.length > 0;
  const hasShortcut = Boolean(details.shortcutMethod?.content || details.shortcutMethod?.blocks?.length);
  const hasConcept = Boolean(
    details.conceptAndFormula?.summary ||
      details.conceptAndFormula?.keyFormulas?.length ||
      details.conceptAndFormula?.chapterTopicNote,
  );
  const hasWhyWrong = Boolean(details.whyOthersIncorrect && Object.keys(details.whyOthersIncorrect).length > 0);
  const hasMistakes = details.commonMistakes && details.commonMistakes.length > 0;
  const hasHints = details.hints && details.hints.length > 0;

  if (!hasSteps && !hasShortcut && !hasConcept && !hasWhyWrong && !hasMistakes && !hasHints) {
    return null;
  }

  return (
    <div className={cx('mt-3 space-y-3', hindiFont && 'hindi')}>
      {hasConcept && details.conceptAndFormula && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 dark:border-indigo-700/60 dark:bg-indigo-950/25">
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-indigo-800 dark:text-indigo-200">
            <BookOpen size={14} aria-hidden="true" />
            <span>Concept & Formula</span>
          </div>
          {details.conceptAndFormula.summary && (
            <p className={cx('leading-relaxed text-slate-800 dark:text-slate-100', compact ? 'text-xs' : 'text-sm')}>
              <MathText text={details.conceptAndFormula.summary} />
            </p>
          )}
          {details.conceptAndFormula.keyFormulas?.length > 0 && (
            <ul className="mt-2 space-y-1">
              {details.conceptAndFormula.keyFormulas.map((f, i) => (
                <li
                  key={i}
                  className="rounded-lg border border-indigo-200/80 bg-white px-2.5 py-1.5 text-xs dark:border-indigo-800/60 dark:bg-slate-900"
                >
                  <MathText text={f} />
                </li>
              ))}
            </ul>
          )}
          {details.conceptAndFormula.chapterTopicNote && (
            <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
              <MathText text={details.conceptAndFormula.chapterTopicNote} />
            </p>
          )}
        </div>
      )}

      {hasSteps && (
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-[#142039]">
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            Step-by-Step Solution
          </p>
          <ol className="space-y-2.5">
            {details.stepByStep.map((step, idx) => (
              <li
                key={`${step.stepNumber}-${idx}`}
                className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 dark:border-slate-700/70 dark:bg-slate-800/40"
              >
                <div className="mb-1 flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-slate-200 px-1.5 font-mono text-xs tabular-nums dark:bg-slate-700">
                    {step.stepNumber}
                  </span>
                  {step.title && <MathText text={step.title} />}
                </div>
                <QuestionContentRenderer
                  blocks={step.blocks}
                  fallbackText={step.content}
                  compact={compact}
                />
              </li>
            ))}
          </ol>
        </div>
      )}

      {hasShortcut && details.shortcutMethod && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-700/60 dark:bg-amber-950/25">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-amber-800 dark:text-amber-200">
              <Sparkles size={14} aria-hidden="true" />
              <span>{details.shortcutMethod.title || 'Shortcut Method'}</span>
            </div>
            {details.shortcutMethod.timeSavedSec != null && details.shortcutMethod.timeSavedSec > 0 && (
              <Badge tone="amber">Saves ~{details.shortcutMethod.timeSavedSec}s</Badge>
            )}
          </div>
          <QuestionContentRenderer
            blocks={details.shortcutMethod.blocks}
            fallbackText={details.shortcutMethod.content}
            compact={compact}
          />
        </div>
      )}

      {hasWhyWrong && details.whyOthersIncorrect && (
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-[#142039]">
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            Why Other Options Are Incorrect
          </p>
          <dl className="space-y-1.5 text-xs">
            {Object.entries(details.whyOthersIncorrect).map(([label, reason]) =>
              reason ? (
                <div key={label} className="flex gap-2">
                  <dt className="shrink-0 font-mono font-bold text-slate-700 dark:text-slate-200">{label}:</dt>
                  <dd className="min-w-0 flex-1 text-slate-600 dark:text-slate-300">
                    <MathText text={reason} />
                  </dd>
                </div>
              ) : null,
            )}
          </dl>
        </div>
      )}

      {hasMistakes && (
        <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3 dark:border-rose-800/60 dark:bg-rose-950/20">
          <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-rose-800 dark:text-rose-200">
            Common Mistakes
          </p>
          <ul className="list-disc space-y-1 pl-4 text-xs text-slate-700 dark:text-slate-200">
            {details.commonMistakes.map((m, i) => (
              <li key={i}>
                <MathText text={m} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {hasHints && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/40">
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
            <Lightbulb size={14} aria-hidden="true" />
            <span>Hints</span>
          </div>
          <ol className="space-y-1.5 text-xs">
            {details.hints.map((h, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-0.5 shrink-0 rounded bg-slate-200 px-1.5 py-0.5 font-mono text-xs font-bold dark:bg-slate-700">
                  L{h.level ?? i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <QuestionContentRenderer blocks={h.blocks} fallbackText={h.text} compact />
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

/**
 * Full bilingual preview of a Question including Passage banner, stem blocks & images,
 * options with answer highlighting, AnswerSpec summary, and rich SolutionDetails.
 */
export function QuestionFullPreview({
  question,
  lang = 'en',
  compact = false,
  showSolution = true,
}: {
  question: QuestionPreviewInput;
  lang?: 'en' | 'hi' | 'both';
  compact?: boolean;
  showSolution?: boolean;
}) {
  const hiTranslation = useMemo(
    () => question.translations?.find((t) => t.language === 'HI') ?? null,
    [question.translations],
  );
  const hiOptionMap = useMemo(() => extractHindiOptionMap(hiTranslation), [hiTranslation]);
  const correctSet = useMemo(() => getCorrectLabelSet(question), [question]);
  const answerSummary = useMemo(() => formatAnswerSpecSummary(question), [question]);

  const assets = question.assets ?? [];
  const questionAssets = useMemo(
    () =>
      assets
        .filter((a) => a.kind === 'QUESTION')
        .map((a) => ({ url: a.url, alt: a.altText ?? 'Question image' })),
    [assets],
  );
  const solutionAssets = useMemo(
    () =>
      assets
        .filter((a) => a.kind === 'SOLUTION')
        .map((a) => ({ url: a.url, alt: a.altText ?? 'Solution diagram' })),
    [assets],
  );
  const passageAssets = useMemo(
    () =>
      assets
        .filter((a) => a.kind === 'PASSAGE')
        .map((a) => ({ url: a.url, alt: a.altText ?? 'Passage diagram' })),
    [assets],
  );

  const effectiveTextHi = question.textHi?.trim() || hiTranslation?.text?.trim() || '';
  const effectiveSolHi = question.solutionHi?.trim() || hiTranslation?.solutionText?.trim() || '';
  const hasHindiStem = Boolean(effectiveTextHi || hiTranslation?.contentBlocks?.length);
  const hasEnglishSolution = Boolean(
    question.solutionEn?.trim() ||
      question.solutionBlocks?.length ||
      question.solutionImageUrl ||
      solutionAssets.length > 0 ||
      question.solutionDetails,
  );
  const hasHindiSolution = Boolean(
    effectiveSolHi || hiTranslation?.solutionBlocks?.length || hiTranslation?.solutionDetails,
  );

  const showEn = lang === 'en' || lang === 'both';
  const showHi = lang === 'hi' || lang === 'both';

  return (
    <div className={cx('space-y-4', compact && 'space-y-3')}>
      {question.passage && (
        <section
          aria-label="Reading passage"
          className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-700 dark:bg-slate-800/40"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
              <BookOpen size={14} aria-hidden="true" />
              Passage
              {question.passage.refId && (
                <span className="font-mono text-xs font-normal text-slate-500">
                  ({question.passage.refId})
                </span>
              )}
            </span>
          </div>
          {showEn && (
            <div>
              {question.passage.titleEn && (
                <p className="mb-1 text-xs font-bold text-slate-800 dark:text-slate-100">
                  <MathText text={question.passage.titleEn} />
                </p>
              )}
              <QuestionContentRenderer
                blocks={question.passage.contentBlocks}
                fallbackText={question.passage.bodyEn}
                extraImages={passageAssets}
                compact={compact}
              />
            </div>
          )}
          {showHi && (question.passage.bodyHi || question.passage.contentBlocksHi?.length) && (
            <div className={cx('hindi', showEn && 'mt-3 border-t border-slate-200 pt-3 dark:border-slate-700')}>
              {question.passage.titleHi && (
                <p className="mb-1 text-xs font-bold text-slate-800 dark:text-slate-100">
                  <MathText text={question.passage.titleHi} />
                </p>
              )}
              <QuestionContentRenderer
                blocks={question.passage.contentBlocksHi}
                fallbackText={question.passage.bodyHi}
                compact={compact}
              />
            </div>
          )}
        </section>
      )}

      {/* Question Stem */}
      <section aria-label="Question stem" className="space-y-3">
        {showEn && (
          <div className="min-w-0">
            {lang === 'both' && (
              <span className="mb-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-xs font-bold uppercase tracking-wider text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                English
              </span>
            )}
            <QuestionContentRenderer
              blocks={question.contentBlocks}
              fallbackText={question.textEn}
              fallbackImageUrl={question.imageUrl}
              fallbackImageAlt="Question diagram"
              extraImages={questionAssets}
              compact={compact}
            />
          </div>
        )}

        {showHi && (
          <div className={cx('min-w-0', lang === 'both' && 'border-t border-slate-200 pt-3 dark:border-slate-700')}>
            {lang === 'both' && (
              <span className="mb-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-xs font-bold uppercase tracking-wider text-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                Hindi
              </span>
            )}
            {hasHindiStem ? (
              <div className="hindi">
                <QuestionContentRenderer
                  blocks={hiTranslation?.contentBlocks}
                  fallbackText={effectiveTextHi}
                  fallbackImageUrl={!showEn ? question.imageUrl : undefined}
                  extraImages={!showEn ? questionAssets : undefined}
                  compact={compact}
                />
              </div>
            ) : (
              <div className="space-y-2">
                <p className="rounded-lg border border-dashed border-amber-300 bg-amber-50/60 px-3 py-2 text-xs text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200">
                  Hindi translation is not available yet for this question.
                </p>
                {lang === 'hi' && (
                  <div className="opacity-85">
                    <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      English fallback
                    </p>
                    <QuestionContentRenderer
                      blocks={question.contentBlocks}
                      fallbackText={question.textEn}
                      fallbackImageUrl={question.imageUrl}
                      extraImages={questionAssets}
                      compact={compact}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Options */}
      {question.options && question.options.length > 0 && (
        <section aria-label="Options" className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Options</p>
          <ul className="space-y-2">
            {question.options.map((opt) => {
              const isCorrect = correctSet.has(opt.label);
              const optHi = opt.textHi?.trim() || hiOptionMap.get(opt.label) || '';
              const optAssets = assets
                .filter((a) => a.kind === 'OPTION' && a.optionId === opt.id)
                .map((a) => ({ url: a.url, alt: a.altText ?? `Option ${opt.label} figure` }));

              return (
                <li
                  key={opt.id || opt.label}
                  className={cx(
                    'flex items-start gap-3 rounded-xl border p-3',
                    isCorrect
                      ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-700/70 dark:bg-emerald-950/30'
                      : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]',
                  )}
                >
                  <span
                    className={cx(
                      'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold',
                      isCorrect
                        ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                        : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
                    )}
                  >
                    {opt.label}
                  </span>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    {showEn && (
                      <QuestionContentRenderer
                        blocks={opt.contentBlocks}
                        fallbackText={opt.textEn}
                        fallbackImageUrl={opt.imageUrl}
                        fallbackImageAlt={`Option ${opt.label}`}
                        extraImages={optAssets}
                        compact
                      />
                    )}
                    {showHi && optHi && (
                      <div
                        className={cx(
                          'hindi text-slate-700 dark:text-slate-200',
                          showEn && 'border-t border-slate-200/70 pt-1 text-xs dark:border-slate-700/70',
                        )}
                      >
                        <QuestionContentRenderer
                          fallbackText={optHi}
                          fallbackImageUrl={!showEn ? opt.imageUrl : undefined}
                          extraImages={!showEn ? optAssets : undefined}
                          compact
                        />
                      </div>
                    )}
                    {showHi && !showEn && !optHi && (
                      <div className="text-xs text-slate-500">
                        <QuestionContentRenderer
                          blocks={opt.contentBlocks}
                          fallbackText={opt.textEn}
                          fallbackImageUrl={opt.imageUrl}
                          extraImages={optAssets}
                          compact
                        />
                      </div>
                    )}
                  </div>
                  {isCorrect && (
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 size={15} aria-hidden="true" />
                      Correct
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* AnswerSpec Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-800/50">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="green">{answerSummary.kindLabel}</Badge>
          <span className="font-semibold text-slate-800 tabular-nums dark:text-slate-100">{answerSummary.summary}</span>
        </div>
        {(question.marks != null || question.expectedTimeSec != null) && (
          <div className="flex flex-wrap items-center gap-3 text-slate-600 tabular-nums dark:text-slate-300">
            {question.marks != null && (
              <span>
                +{question.marks} / -{question.negativeMarks ?? 0} marks
              </span>
            )}
            {question.expectedTimeSec != null && <span>Target: {question.expectedTimeSec}s</span>}
          </div>
        )}
      </div>

      {/* Solution & Rich SolutionDetails */}
      {showSolution && (
        <section
          aria-label="Solution and explanation"
          className="rounded-xl border border-slate-200 bg-slate-50/40 p-3.5 dark:border-slate-700 dark:bg-slate-900/40"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
              <Eye size={14} aria-hidden="true" />
              Solution & Explanation
            </span>
            {question.misconceptionTags && question.misconceptionTags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {question.misconceptionTags.map((tag) => (
                  <Badge key={tag} tone="gray">
                    {tag}
                  </Badge>
                ))}
              </div>
            )}
          </div>

          {!hasEnglishSolution && !hasHindiSolution ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">No written solution or diagram attached yet.</p>
          ) : (
            <div className="space-y-3">
              {showEn && hasEnglishSolution && (
                <div>
                  {(question.solutionBlocks?.length || question.solutionEn || question.solutionImageUrl || solutionAssets.length > 0) && (
                    <QuestionContentRenderer
                      blocks={question.solutionBlocks}
                      fallbackText={question.solutionEn}
                      fallbackImageUrl={question.solutionImageUrl}
                      fallbackImageAlt="Solution diagram"
                      extraImages={solutionAssets}
                      compact={compact}
                    />
                  )}
                  {question.solutionDetails && (
                    <SolutionDetailsSection details={question.solutionDetails} compact={compact} />
                  )}
                </div>
              )}

              {showHi && hasHindiSolution && (
                <div className={cx('hindi', showEn && hasEnglishSolution && 'border-t border-slate-200 pt-3 dark:border-slate-700')}>
                  {(hiTranslation?.solutionBlocks?.length || effectiveSolHi) && (
                    <QuestionContentRenderer
                      blocks={hiTranslation?.solutionBlocks}
                      fallbackText={effectiveSolHi}
                      fallbackImageUrl={!showEn ? question.solutionImageUrl : undefined}
                      extraImages={!showEn ? solutionAssets : undefined}
                      compact={compact}
                    />
                  )}
                  {hiTranslation?.solutionDetails && (
                    <SolutionDetailsSection details={hiTranslation.solutionDetails} compact={compact} hindiFont />
                  )}
                </div>
              )}

              {showHi && !showEn && !hasHindiSolution && hasEnglishSolution && (
                <div className="space-y-2">
                  <p className="rounded-lg border border-dashed border-amber-300 bg-amber-50/60 px-3 py-2 text-xs text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200">
                    Hindi solution not available yet. Showing English fallback.
                  </p>
                  <QuestionContentRenderer
                    blocks={question.solutionBlocks}
                    fallbackText={question.solutionEn}
                    fallbackImageUrl={question.solutionImageUrl}
                    extraImages={solutionAssets}
                    compact={compact}
                  />
                  {question.solutionDetails && (
                    <SolutionDetailsSection details={question.solutionDetails} compact={compact} />
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
