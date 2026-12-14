import { parseMathSegments, type MathSegment } from '@testwise/shared';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { createElement, Fragment, useMemo, type ReactNode } from 'react';

export const SAFE_HTML_ELEMENTS = [
  'b',
  'strong',
  'i',
  'em',
  'u',
  'sub',
  'sup',
  'br',
  'p',
  'ul',
  'ol',
  'li',
  'code',
  'span',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
] as const;

const SAFE_HTML_TAG_SET = new Set<string>(SAFE_HTML_ELEMENTS);
const VOID_SAFE_TAGS = new Set<string>(['br']);
const HTML_VOID_TAGS = new Set<string>([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);
const BLOCK_SAFE_TAGS = new Set<string>(['p', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td']);
const UNWRAP_CONTAINER_TAGS = new Set<string>(['div', 'section', 'article', 'font', 'header', 'footer', 'main', 'a']);

const DANGEROUS_HTML_BLOCK_RE =
  /<(script|style|iframe|object|embed|svg|math|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>|<\/?(script|style|iframe|object|embed|svg|math|noscript|template)\b[^>]*>|<!--[\s\S]*?-->/gi;
const EVENT_OR_STYLE_OR_PROTO_RE = /\b(?:on[a-z]+|style)\s*=|(?:javascript|vbscript)\s*:|data\s*:\s*text\/html/gi;
const LIKELY_HTML_TAG_RE =
  /<\/?(?:b|strong|i|em|u|sub|sup|br|p|ul|ol|li|code|span|table|thead|tbody|tr|th|td|div|section|article|font|script|style|iframe|object|embed|svg|math|a|img)\b/i;

const MATH_TOKEN_PREFIX = '\uE000TW_MATH_';
const MATH_TOKEN_SUFFIX = '\uE001';
const MATH_TOKEN_RE = /\uE000TW_MATH_(\d+)\uE001/g;

type SanitizerConfigLike = {
  elements?: string[];
  attributes?: string[];
  replaceWithChildrenElements?: string[];
};

type SetHtmlCapableElement = HTMLElement & {
  setHTML?: (html: string, options?: { sanitizer?: SanitizerConfigLike }) => void;
};

/** Render a LaTeX expression safely with KaTeX (`trust: false`, `throwOnError: false`). */
export function renderKatexHtml(latex: string, display = false): { html: string; ok: boolean } {
  try {
    const html = katex.renderToString(latex, {
      displayMode: display,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
    });
    return { html, ok: true };
  } catch {
    return { html: '', ok: false };
  }
}

function KatexNode({ latex, display, keyPrefix }: { latex: string; display: boolean; keyPrefix: string }) {
  const rendered = useMemo(() => renderKatexHtml(latex, display), [latex, display]);
  if (!rendered.ok) {
    return (
      <code
        key={keyPrefix}
        className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 font-mono text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200"
      >
        {latex}
      </code>
    );
  }
  return (
    <span
      key={keyPrefix}
      className={display ? 'my-1.5 block overflow-x-auto py-0.5' : 'inline-block max-w-full align-baseline'}
      // KaTeX output with trust:false & throwOnError:false is deterministic math markup
      dangerouslySetInnerHTML={{ __html: rendered.html }}
    />
  );
}

function renderTextWithNewlines(text: string, inline: boolean, keyPrefix: string): ReactNode {
  if (!text) return null;
  if (inline) {
    return <Fragment key={keyPrefix}>{text.replace(/\r?\n+/g, ' ')}</Fragment>;
  }
  const lines = text.split(/\r?\n/);
  if (lines.length === 1) return <Fragment key={keyPrefix}>{text}</Fragment>;
  return (
    <Fragment key={keyPrefix}>
      {lines.map((line, idx) => (
        <Fragment key={`${keyPrefix}-${idx}`}>
          {idx > 0 && <br />}
          {line}
        </Fragment>
      ))}
    </Fragment>
  );
}

function renderSegmentsWithInlineNewlines(segments: MathSegment[], inline: boolean, keyPrefix: string): ReactNode[] {
  return segments.map((seg, idx) =>
    seg.kind === 'math' ? (
      <KatexNode key={`${keyPrefix}-m-${idx}`} latex={seg.value} display={seg.display} keyPrefix={`${keyPrefix}-m-${idx}`} />
    ) : (
      renderTextWithNewlines(seg.value, inline, `${keyPrefix}-t-${idx}`)
    ),
  );
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d{1,6});/g, (_, dec: string) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function renderTextNodeWithMathPlaceholders(
  rawText: string,
  mathMap: Map<string, { value: string; display: boolean }>,
  inline: boolean,
  keyPrefix: string,
): ReactNode[] {
  if (!rawText) return [];
  const out: ReactNode[] = [];
  let last = 0;
  let partIdx = 0;
  MATH_TOKEN_RE.lastIndex = 0;
  for (const match of rawText.matchAll(MATH_TOKEN_RE)) {
    const idx = match.index ?? 0;
    if (idx > last) {
      out.push(renderTextWithNewlines(rawText.slice(last, idx), inline, `${keyPrefix}-p-${partIdx++}`));
    }
    const math = mathMap.get(match[1]);
    if (math) {
      out.push(
        <KatexNode
          key={`${keyPrefix}-k-${partIdx++}`}
          latex={math.value}
          display={math.display}
          keyPrefix={`${keyPrefix}-k-${partIdx}`}
        />,
      );
    }
    last = idx + match[0].length;
  }
  if (last < rawText.length) {
    out.push(renderTextWithNewlines(rawText.slice(last), inline, `${keyPrefix}-p-${partIdx++}`));
  }
  return out;
}

function safeTagClassName(tag: string): string | undefined {
  switch (tag) {
    case 'p':
      return 'my-1.5 first:mt-0 last:mb-0';
    case 'ul':
      return 'my-1.5 list-disc space-y-1 pl-5';
    case 'ol':
      return 'my-1.5 list-decimal space-y-1 pl-5';
    case 'code':
      return 'rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.85em] text-slate-900 dark:bg-slate-800 dark:text-slate-100';
    case 'table':
      return 'my-2 w-full border-collapse rounded-lg border border-slate-200 text-left text-xs dark:border-slate-700';
    case 'thead':
      return 'bg-slate-50 font-semibold dark:bg-slate-800/80';
    case 'th':
      return 'border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-800 dark:border-slate-700 dark:text-slate-100';
    case 'td':
      return 'border border-slate-200 px-2.5 py-1.5 text-slate-700 dark:border-slate-700 dark:text-slate-200';
    default:
      return undefined;
  }
}

function parseCellSpanAttr(rawAttrs: string, attrName: 'colspan' | 'rowspan'): number | undefined {
  const m = rawAttrs.match(new RegExp(`\\b${attrName}\\s*=\\s*(?:"(\\d{1,3})"|'(\\d{1,3})'|(\\d{1,3}))`, 'i'));
  const val = m ? Number(m[1] ?? m[2] ?? m[3]) : 0;
  return Number.isInteger(val) && val >= 1 && val <= 100 ? val : undefined;
}

function buildSafeElementProps(
  tag: string,
  key: string,
  cellAttrs?: { colSpan?: number; rowSpan?: number },
): Record<string, unknown> {
  const props: Record<string, unknown> = { key };
  const cls = safeTagClassName(tag);
  if (cls) props.className = cls;
  if ((tag === 'td' || tag === 'th') && cellAttrs) {
    if (cellAttrs.colSpan && cellAttrs.colSpan > 1) props.colSpan = cellAttrs.colSpan;
    if (cellAttrs.rowSpan && cellAttrs.rowSpan > 1) props.rowSpan = cellAttrs.rowSpan;
  }
  return props;
}

function domNodesToReact(
  nodes: NodeListOf<ChildNode> | ChildNode[],
  mathMap: Map<string, { value: string; display: boolean }>,
  inline: boolean,
  keyPrefix: string,
): ReactNode[] {
  const out: ReactNode[] = [];
  Array.from(nodes).forEach((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (node.nodeType === 3) {
      out.push(...renderTextNodeWithMathPlaceholders(node.textContent ?? '', mathMap, inline, key));
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (!SAFE_HTML_TAG_SET.has(tag)) {
      if (UNWRAP_CONTAINER_TAGS.has(tag)) {
        out.push(...domNodesToReact(el.childNodes, mathMap, inline, key));
      }
      return;
    }
    if (VOID_SAFE_TAGS.has(tag)) {
      if (!inline) out.push(<br key={key} />);
      else out.push(' ');
      return;
    }
    const rawCol = tag === 'td' || tag === 'th' ? Number(el.getAttribute('colspan')) : NaN;
    const rawRow = tag === 'td' || tag === 'th' ? Number(el.getAttribute('rowspan')) : NaN;
    const colSpan = Number.isInteger(rawCol) && rawCol >= 1 && rawCol <= 100 ? rawCol : undefined;
    const rowSpan = Number.isInteger(rawRow) && rawRow >= 1 && rawRow <= 100 ? rawRow : undefined;
    const children = domNodesToReact(el.childNodes, mathMap, inline, key);
    out.push(createElement(tag, buildSafeElementProps(tag, key, { colSpan, rowSpan }), ...children));
  });
  return out;
}

/** DOM-free React safe HTML parser fallback for environments without native `Element.prototype.setHTML`. */
function parseSafeHtmlToReact(
  html: string,
  mathMap: Map<string, { value: string; display: boolean }>,
  inline: boolean,
  keyPrefix: string,
): ReactNode[] {
  interface Frame {
    tag: string;
    props: Record<string, unknown>;
    children: ReactNode[];
  }

  const root: Frame = { tag: 'root', props: {}, children: [] };
  const stack: Frame[] = [root];
  const tagTokenRe = /<\/?([a-zA-Z][a-zA-Z0-9]*)((?:\s+(?:[^<>"']|"[^"]*"|'[^']*')*)?)\s*\/?>/g;
  let last = 0;
  let seq = 0;

  const pushTextChunk = (rawChunk: string) => {
    if (!rawChunk) return;
    const decoded = decodeHtmlEntities(rawChunk);
    const parent = stack[stack.length - 1];
    parent.children.push(...renderTextNodeWithMathPlaceholders(decoded, mathMap, inline, `${keyPrefix}-t-${seq++}`));
  };

  let skipTagDepth = 0;
  let skipTagName = '';

  for (const match of html.matchAll(tagTokenRe)) {
    const idx = match.index ?? 0;
    if (idx > last && skipTagDepth === 0) {
      pushTextChunk(html.slice(last, idx));
    }
    last = idx + match[0].length;
    const full = match[0];
    const tag = match[1].toLowerCase();
    const rawAttrs = match[2] ?? '';
    const isClosing = full.startsWith('</');
    const isSelfClosing = full.endsWith('/>') || HTML_VOID_TAGS.has(tag);

    if (skipTagDepth > 0) {
      if (tag === skipTagName) {
        if (isClosing) skipTagDepth--;
        else if (!isSelfClosing) skipTagDepth++;
      }
      continue;
    }

    if (!SAFE_HTML_TAG_SET.has(tag)) {
      if (UNWRAP_CONTAINER_TAGS.has(tag)) continue;
      if (!isClosing && !isSelfClosing) {
        skipTagName = tag;
        skipTagDepth = 1;
      }
      continue;
    }

    if (VOID_SAFE_TAGS.has(tag)) {
      if (!isClosing) {
        stack[stack.length - 1].children.push(inline ? ' ' : <br key={`${keyPrefix}-br-${seq++}`} />);
      }
      continue;
    }

    if (isClosing) {
      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s].tag === tag) {
          while (stack.length > s) {
            const finished = stack.pop()!;
            stack[stack.length - 1].children.push(createElement(finished.tag, finished.props, ...finished.children));
          }
          break;
        }
      }
      continue;
    }

    if (BLOCK_SAFE_TAGS.has(tag) && stack[stack.length - 1].tag === 'p' && tag !== 'p') {
      const finishedP = stack.pop()!;
      stack[stack.length - 1].children.push(createElement(finishedP.tag, finishedP.props, ...finishedP.children));
    }

    const colSpan = tag === 'td' || tag === 'th' ? parseCellSpanAttr(rawAttrs, 'colspan') : undefined;
    const rowSpan = tag === 'td' || tag === 'th' ? parseCellSpanAttr(rawAttrs, 'rowspan') : undefined;
    const frame: Frame = {
      tag,
      props: buildSafeElementProps(tag, `${keyPrefix}-e-${seq++}`, { colSpan, rowSpan }),
      children: [],
    };
    if (isSelfClosing) {
      stack[stack.length - 1].children.push(createElement(frame.tag, frame.props));
    } else {
      stack.push(frame);
    }
  }

  if (last < html.length && skipTagDepth === 0) {
    pushTextChunk(html.slice(last));
  }

  while (stack.length > 1) {
    const finished = stack.pop()!;
    stack[stack.length - 1].children.push(createElement(finished.tag, finished.props, ...finished.children));
  }

  return root.children;
}

function sanitizeAndRenderHtmlWithMath(rawHtml: string, inline: boolean, keyPrefix: string): ReactNode[] {
  const preCleaned = rawHtml
    .replace(/\0/g, '')
    .replace(/[\uE000\uE001]/g, '')
    .replace(DANGEROUS_HTML_BLOCK_RE, '')
    .replace(EVENT_OR_STYLE_OR_PROTO_RE, '');

  const segments = parseMathSegments(preCleaned);
  const mathMap = new Map<string, { value: string; display: boolean }>();
  let mathSeq = 0;
  const tokenizedHtml = segments
    .map((seg) => {
      if (seg.kind === 'text') return seg.value;
      const id = String(mathSeq++);
      mathMap.set(id, { value: seg.value, display: seg.display });
      return `${MATH_TOKEN_PREFIX}${id}${MATH_TOKEN_SUFFIX}`;
    })
    .join('');

  if (typeof document !== 'undefined' && typeof Element !== 'undefined' && 'setHTML' in Element.prototype) {
    try {
      const container = document.createElement('div') as SetHtmlCapableElement;
      if (typeof container.setHTML === 'function') {
        try {
          container.setHTML(tokenizedHtml, {
            sanitizer: {
              elements: [...SAFE_HTML_ELEMENTS],
              attributes: ['colspan', 'rowspan'],
              replaceWithChildrenElements: [...UNWRAP_CONTAINER_TAGS],
            },
          });
        } catch {
          container.setHTML(tokenizedHtml, {
            sanitizer: {
              elements: [...SAFE_HTML_ELEMENTS],
              attributes: ['colspan', 'rowspan'],
            },
          });
        }
        return domNodesToReact(container.childNodes, mathMap, inline, keyPrefix);
      }
    } catch {
      /* Fall back to DOM-free React safe parser below. */
    }
  }

  return parseSafeHtmlToReact(tokenizedHtml, mathMap, inline, keyPrefix);
}

/**
 * Renders sanitized inline/block HTML fragments (`b`, `strong`, `i`, `em`, `u`, `sub`, `sup`,
 * `br`, `p`, `ul`, `ol`, `li`, `code`, `span`, `table`, `thead`, `tbody`, `tr`, `th`, `td`) with
 * embedded LaTeX math, preferring native `Element.setHTML()` and falling back to a DOM-free React parser.
 */
export function SafeHtmlFragment({
  html,
  className,
  inline = false,
}: {
  html: string;
  className?: string;
  inline?: boolean;
}) {
  const nodes = useMemo(() => sanitizeAndRenderHtmlWithMath(html, inline, 'safe-html'), [html, inline]);
  if (className) return <span className={className}>{nodes}</span>;
  return <>{nodes}</>;
}

/**
 * Renders text with inline `$...$` / `\(...\)` and display `$$...$$` / `\[...\]` / `\begin{...}...\end{...}`
 * maths using KaTeX (`parseMathSegments`), safe HTML sanitization, and clean newline preservation.
 */
export function MathText({
  text,
  className,
  inline = false,
}: {
  text: string | null | undefined;
  className?: string;
  inline?: boolean;
}) {
  const content = useMemo(() => {
    if (!text) return null;
    if (LIKELY_HTML_TAG_RE.test(text)) {
      return sanitizeAndRenderHtmlWithMath(text, inline, 'mt-html');
    }
    const segments = parseMathSegments(text);
    return renderSegmentsWithInlineNewlines(segments, inline, 'mt');
  }, [text, inline]);

  return <span className={className}>{content}</span>;
}
