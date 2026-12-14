import { z } from 'zod';

// ---------------------------------------------------------------- Content Blocks

export const textBlockSchema = z.object({
  type: z.literal('text'),
  text: z.string(),
  html: z.string().optional(),
  format: z.enum(['plain', 'markdown', 'html']).optional(),
});
export type TextContentBlock = z.infer<typeof textBlockSchema>;

export const mathBlockSchema = z.object({
  type: z.literal('math'),
  latex: z.string(),
  display: z.boolean().optional(),
});
export type MathContentBlock = z.infer<typeof mathBlockSchema>;

export const imageBlockSchema = z.object({
  type: z.literal('image'),
  url: z.string().min(1),
  assetId: z.string().optional(),
  alt: z.string().optional(),
  caption: z.string().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
});
export type ImageContentBlock = z.infer<typeof imageBlockSchema>;

export const tableBlockSchema = z.object({
  type: z.literal('table'),
  headers: z.array(z.string()).optional(),
  rows: z.array(z.array(z.string())),
  caption: z.string().optional(),
});
export type TableContentBlock = z.infer<typeof tableBlockSchema>;

export const codeBlockSchema = z.object({
  type: z.literal('code'),
  code: z.string(),
  language: z.string().optional(),
});
export type CodeContentBlock = z.infer<typeof codeBlockSchema>;

/** Non-recursive leaf blocks allowed inside passages and rich fields. */
export const leafContentBlockSchema = z.discriminatedUnion('type', [
  textBlockSchema,
  mathBlockSchema,
  imageBlockSchema,
  tableBlockSchema,
  codeBlockSchema,
]);
export type LeafContentBlock = z.infer<typeof leafContentBlockSchema>;

export const passageBlockSchema = z.object({
  type: z.literal('passage'),
  title: z.string().optional(),
  body: z.string(),
  blocks: z.array(leafContentBlockSchema).optional(),
});
export type PassageContentBlock = z.infer<typeof passageBlockSchema>;

/** Structured rich-content block used for question stems, options, and solutions. */
export const contentBlockSchema = z.discriminatedUnion('type', [
  textBlockSchema,
  mathBlockSchema,
  imageBlockSchema,
  tableBlockSchema,
  codeBlockSchema,
  passageBlockSchema,
]);
export type ContentBlock = z.infer<typeof contentBlockSchema>;

// ---------------------------------------------------------------- Solution Details

const optionLabelEnum = z.enum(['A', 'B', 'C', 'D', 'E', 'F']);

export const solutionStepSchema = z.object({
  stepNumber: z.number().int().positive(),
  title: z.string().trim().max(200).optional(),
  content: z.string().max(10000),
  blocks: z.array(contentBlockSchema).optional(),
});
export type SolutionStep = z.infer<typeof solutionStepSchema>;

export const solutionShortcutSchema = z.object({
  title: z.string().trim().max(200).optional(),
  content: z.string().max(10000),
  blocks: z.array(contentBlockSchema).optional(),
  timeSavedSec: z.number().int().min(0).max(3600).optional(),
});
export type SolutionShortcut = z.infer<typeof solutionShortcutSchema>;

export const solutionConceptSchema = z.object({
  summary: z.string().max(5000),
  keyFormulas: z.array(z.string().max(1000)).default([]),
  chapterTopicNote: z.string().max(1000).optional(),
});
export type SolutionConcept = z.infer<typeof solutionConceptSchema>;

export const solutionHintSchema = z.object({
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  text: z.string().max(3000),
  blocks: z.array(contentBlockSchema).optional(),
});
export type SolutionHint = z.infer<typeof solutionHintSchema>;

/** Rich pedagogical explanation breakdown stored on Question.solutionDetails and QuestionTranslation.solutionDetails. */
export const solutionDetailsSchema = z.object({
  stepByStep: z.array(solutionStepSchema).default([]),
  shortcutMethod: solutionShortcutSchema.optional().nullable(),
  conceptAndFormula: solutionConceptSchema.optional().nullable(),
  whyOthersIncorrect: z.partialRecord(optionLabelEnum, z.string().max(3000)).optional().nullable(),
  commonMistakes: z.array(z.string().max(1000)).default([]),
  hints: z.array(solutionHintSchema).default([]),
});
export type SolutionDetails = z.infer<typeof solutionDetailsSchema>;

// ---------------------------------------------------------------- Answer Spec

const numericRangeItemSchema = z.object({
  min: z.number().finite(),
  max: z.number().finite(),
  inclusive: z.boolean().optional(),
});

const labelSchema = z.string().trim().min(1).max(8);

export const singleAnswerSpecSchema = z.object({
  kind: z.literal('SINGLE'),
  correctLabel: labelSchema,
});

export const multiAnswerSpecSchema = z.object({
  kind: z.literal('MULTI'),
  correctLabels: z.array(labelSchema).min(1),
});

export const numericExactAnswerSpecSchema = z.object({
  kind: z.literal('NUMERIC_EXACT'),
  value: z.number().finite(),
  unit: z.string().trim().max(40).optional(),
});

export const numericToleranceAnswerSpecSchema = z.object({
  kind: z.literal('NUMERIC_TOLERANCE'),
  value: z.number().finite(),
  tolerance: z.number().finite().min(0),
  unit: z.string().trim().max(40).optional(),
});

export const numericRangeAnswerSpecSchema = z.object({
  kind: z.literal('NUMERIC_RANGE'),
  min: z.number().finite(),
  max: z.number().finite(),
  inclusive: z.boolean().optional(),
  unit: z.string().trim().max(40).optional(),
});

export const numericMultiAnswerSpecSchema = z.object({
  kind: z.literal('NUMERIC_MULTI'),
  values: z.array(z.number().finite()).min(1),
  tolerance: z.number().finite().min(0).optional(),
  unit: z.string().trim().max(40).optional(),
});

export const numericDisjointAnswerSpecSchema = z.object({
  kind: z.literal('NUMERIC_DISJOINT'),
  ranges: z.array(numericRangeItemSchema).min(1),
  unit: z.string().trim().max(40).optional(),
});

/** Union schema supporting single/multi MCQ and exact/tolerance/range/multi/disjoint numeric keys. */
export const answerSpecSchema = z
  .discriminatedUnion('kind', [
    singleAnswerSpecSchema,
    multiAnswerSpecSchema,
    numericExactAnswerSpecSchema,
    numericToleranceAnswerSpecSchema,
    numericRangeAnswerSpecSchema,
    numericMultiAnswerSpecSchema,
    numericDisjointAnswerSpecSchema,
  ])
  .superRefine((spec, ctx) => {
    if (spec.kind === 'NUMERIC_RANGE' && spec.max < spec.min) {
      ctx.addIssue({ code: 'custom', path: ['max'], message: 'Range max must be >= min' });
    }
    if (spec.kind === 'NUMERIC_DISJOINT') {
      spec.ranges.forEach((r, i) => {
        if (r.max < r.min) {
          ctx.addIssue({ code: 'custom', path: ['ranges', i, 'max'], message: 'Range max must be >= min' });
        }
      });
    }
  });
export type AnswerSpec = z.infer<typeof answerSpecSchema>;

// ---------------------------------------------------------------- Answer Evaluation

export type MultiSelectPolicy = 'ALL_OR_NOTHING' | 'PARTIAL';

export interface AnswerEvaluationInput {
  selectedLabels?: string[];
  numericValue?: number | null;
}

export interface AnswerEvaluationResult {
  attempted: boolean;
  isCorrect: boolean | null;
  creditRatio: number;
}

const NUMERIC_EPS = 1e-9;

function inRange(val: number, min: number, max: number, inclusive = true): boolean {
  return inclusive ? val >= min - NUMERIC_EPS && val <= max + NUMERIC_EPS : val > min + NUMERIC_EPS && val < max - NUMERIC_EPS;
}

/** Evaluates a student answer against an AnswerSpec with floating-point epsilon protection. */
export function evaluateAnswerSpec(
  spec: AnswerSpec,
  given: AnswerEvaluationInput,
  multiSelectPolicy: MultiSelectPolicy = 'ALL_OR_NOTHING',
): AnswerEvaluationResult {
  if (spec.kind === 'SINGLE' || spec.kind === 'MULTI') {
    const chosen = [...new Set((given.selectedLabels ?? []).map((l) => l.trim()).filter(Boolean))];
    if (chosen.length === 0) return { attempted: false, isCorrect: null, creditRatio: 0 };

    if (spec.kind === 'SINGLE') {
      const ok = chosen.length === 1 && chosen[0] === spec.correctLabel;
      return { attempted: true, isCorrect: ok, creditRatio: ok ? 1 : 0 };
    }

    const correct = new Set(spec.correctLabels);
    const anyWrong = chosen.some((l) => !correct.has(l));
    if (!anyWrong && chosen.length === correct.size) {
      return { attempted: true, isCorrect: true, creditRatio: 1 };
    }
    if (anyWrong || multiSelectPolicy === 'ALL_OR_NOTHING') {
      return { attempted: true, isCorrect: false, creditRatio: 0 };
    }
    return {
      attempted: true,
      isCorrect: false,
      creditRatio: Math.round((chosen.length / correct.size) * 10000) / 10000,
    };
  }

  const val = given.numericValue;
  if (val == null || typeof val !== 'number' || Number.isNaN(val) || !Number.isFinite(val)) {
    return { attempted: false, isCorrect: null, creditRatio: 0 };
  }

  let ok = false;
  switch (spec.kind) {
    case 'NUMERIC_EXACT':
      ok = Math.abs(val - spec.value) <= NUMERIC_EPS;
      break;
    case 'NUMERIC_TOLERANCE':
      ok = Math.abs(val - spec.value) <= spec.tolerance + NUMERIC_EPS;
      break;
    case 'NUMERIC_RANGE':
      ok = inRange(val, spec.min, spec.max, spec.inclusive ?? true);
      break;
    case 'NUMERIC_MULTI': {
      const tol = spec.tolerance ?? 0;
      ok = spec.values.some((v) => Math.abs(val - v) <= tol + NUMERIC_EPS);
      break;
    }
    case 'NUMERIC_DISJOINT':
      ok = spec.ranges.some((r) => inRange(val, r.min, r.max, r.inclusive ?? true));
      break;
  }
  return { attempted: true, isCorrect: ok, creditRatio: ok ? 1 : 0 };
}

// ---------------------------------------------------------------- HTML Sanitization

const SAFE_HTML_TAGS = new Set([
  'b',
  'strong',
  'i',
  'em',
  'u',
  'sub',
  'sup',
  'br',
  'p',
  'code',
  'pre',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tr',
  'td',
  'th',
]);

const DANGEROUS_BLOCK_RE = /<(script|style|iframe|object|embed|svg|math)\b[^>]*>[\s\S]*?<\/\1\s*>|<\/?(script|style|iframe|object|embed|svg|math)\b[^>]*>|<!--[\s\S]*?-->/gi;
const EVENT_OR_PROTO_RE = /\bon[a-z]+\s*=|(?:javascript|vbscript)\s*:|data\s*:\s*text\/html/gi;
// Require attributes not to contain unquoted '$' so inline math expressions like `$a<b$ and $c>d$` are never parsed as HTML tags.
const HTML_TAG_RE = /<\/?([a-zA-Z][a-zA-Z0-9]*)((?:\s+(?:[^>$"']|"[^"]*"|'[^']*')*)?)\s*\/?>/g;

function safeCellAttrs(rawAttrs: string): string {
  const attrs: string[] = [];
  for (const name of ['colspan', 'rowspan'] as const) {
    const m = rawAttrs.match(new RegExp(`\\b${name}\\s*=\\s*(?:"(\\d{1,3})"|'(\\d{1,3})'|(\\d{1,3}))`, 'i'));
    const val = m ? Number(m[1] ?? m[2] ?? m[3]) : 0;
    if (val >= 1 && val <= 100) attrs.push(`${name}="${val}"`);
  }
  return attrs.length ? ' ' + attrs.join(' ') : '';
}

/**
 * Sanitizes HTML to a strict educational allowlist (`b`, `strong`, `i`, `em`, `u`, `sub`, `sup`,
 * `br`, `p`, `code`, `pre`, `ul`, `ol`, `li`, `table`, `tr`, `td`, `th`) while stripping scripts,
 * event handlers (`on*=`), and dangerous URI schemes (`javascript:`).
 */
export function sanitizeSafeHtml(html: string): string {
  if (!html) return '';
  let out = html.replace(/\0/g, '');
  for (let pass = 0; pass < 5; pass++) {
    const prev = out;
    out = out.replace(DANGEROUS_BLOCK_RE, '');
    out = out.replace(HTML_TAG_RE, (full, rawTag: string, rawAttrs: string) => {
      const tag = rawTag.toLowerCase();
      if (!SAFE_HTML_TAGS.has(tag)) return '';
      const isClosing = full.startsWith('</');
      if (tag === 'br') return isClosing ? '' : '<br/>';
      if (isClosing) return `</${tag}>`;
      if (tag === 'td' || tag === 'th') return `<${tag}${safeCellAttrs(rawAttrs)}>`;
      return `<${tag}>`;
    });
    out = out.replace(EVENT_OR_PROTO_RE, '');
    if (out === prev) break;
  }
  return out;
}

// ---------------------------------------------------------------- Math & Rich-Text Parsing

export type MathSegment =
  | { kind: 'text'; value: string }
  | { kind: 'math'; value: string; display: boolean };

function isEscaped(src: string, index: number): boolean {
  let backslashes = 0;
  for (let k = index - 1; k >= 0 && src[k] === '\\'; k--) backslashes++;
  return backslashes % 2 === 1;
}

function findClosingDelimiter(src: string, start: number, delim: string): number {
  let idx = start;
  while (idx < src.length) {
    const found = src.indexOf(delim, idx);
    if (found === -1) return -1;
    if (!isEscaped(src, found)) return found;
    idx = found + 1;
  }
  return -1;
}

function findMatchingEnvEnd(src: string, afterBegin: number, envName: string): { endIndex: number; endLength: number } | null {
  const beginTok = `\\begin{${envName}}`;
  const endTok = `\\end{${envName}}`;
  let depth = 1;
  let pos = afterBegin;
  while (pos < src.length) {
    const nextBegin = src.indexOf(beginTok, pos);
    const nextEnd = src.indexOf(endTok, pos);
    if (nextEnd === -1) return null;
    if (nextBegin !== -1 && nextBegin < nextEnd) {
      depth++;
      pos = nextBegin + beginTok.length;
    } else {
      depth--;
      if (depth === 0) return { endIndex: nextEnd, endLength: endTok.length };
      pos = nextEnd + endTok.length;
    }
  }
  return null;
}

function looksLikeCurrencyProse(inner: string): boolean {
  if (!inner) return true;
  if (/[-+*/,(]$/.test(inner)) return true;
  if (/^\d[\d,.]*(?:[a-zA-Z]{2,}|\s+\S*[a-zA-Z]{2,})/.test(inner) && !/[\\^_{}=*<>]/.test(inner)) return true;
  // Unbalanced parentheses/braces inside currency expressions like "($10)-($20)"
  let parens = 0;
  for (const ch of inner) {
    if (ch === '(') parens++;
    else if (ch === ')') parens--;
    if (parens < 0) return true;
  }
  return parens !== 0 && /^\d/.test(inner);
}

/**
 * Splits a string into text and LaTeX math segments (`$...$`, `$$...$$`, `\(...\)`, `\[...\]`,
 * and `\begin{...}...\end{...}`), protecting currency amounts such as `$10` and escaped `\$`.
 */
export function parseMathSegments(text: string): MathSegment[] {
  if (!text) return [];
  const raw: MathSegment[] = [];
  const pushText = (v: string) => {
    if (!v) return;
    const prev = raw[raw.length - 1];
    if (prev?.kind === 'text') prev.value += v;
    else raw.push({ kind: 'text', value: v });
  };

  let i = 0;
  while (i < text.length) {
    if (text[i] === '\\') {
      if (text.startsWith('\\$', i)) {
        pushText('$');
        i += 2;
        continue;
      }
      if (text.startsWith('\\[', i)) {
        const close = findClosingDelimiter(text, i + 2, '\\]');
        if (close !== -1) {
          const val = text.slice(i + 2, close).trim();
          if (val) raw.push({ kind: 'math', value: val, display: true });
          i = close + 2;
          continue;
        }
      }
      if (text.startsWith('\\(', i)) {
        const close = findClosingDelimiter(text, i + 2, '\\)');
        if (close !== -1) {
          const val = text.slice(i + 2, close).trim();
          if (val) raw.push({ kind: 'math', value: val, display: false });
          i = close + 2;
          continue;
        }
      }
      if (text.startsWith('\\begin{', i)) {
        const envMatch = /^\\begin\{([a-zA-Z*]+)\}/.exec(text.slice(i));
        if (envMatch) {
          const env = findMatchingEnvEnd(text, i + envMatch[0].length, envMatch[1]);
          if (env) {
            const full = text.slice(i, env.endIndex + env.endLength).trim();
            raw.push({ kind: 'math', value: full, display: true });
            i = env.endIndex + env.endLength;
            continue;
          }
        }
      }
      pushText(text[i]);
      i += 1;
      continue;
    }

    if (text[i] === '$') {
      if (text.startsWith('$$', i)) {
        const close = findClosingDelimiter(text, i + 2, '$$');
        if (close !== -1) {
          const val = text.slice(i + 2, close).trim();
          if (val) raw.push({ kind: 'math', value: val, display: true });
          i = close + 2;
          continue;
        }
        pushText('$$');
        i += 2;
        continue;
      }

      const prevChar = i > 0 ? text[i - 1] : '';
      const nextChar = i + 1 < text.length ? text[i + 1] : '';
      if (nextChar && !/\s/.test(nextChar) && !/\d/.test(prevChar)) {
        let close = -1;
        let scan = i + 1;
        while (scan < text.length) {
          if (text[scan] === '\n' && text[scan + 1] === '\n') break;
          if (text[scan] === '$' && !isEscaped(text, scan)) {
            if (!text.startsWith('$$', scan)) close = scan;
            break;
          }
          scan++;
        }
        if (close !== -1) {
          const inner = text.slice(i + 1, close);
          const charAfterClose = close + 1 < text.length ? text[close + 1] : '';
          if (inner && !/\s/.test(inner[inner.length - 1]) && !/\d/.test(charAfterClose) && !looksLikeCurrencyProse(inner)) {
            raw.push({ kind: 'math', value: inner.trim(), display: false });
            i = close + 1;
            continue;
          }
        }
      }
      pushText('$');
      i += 1;
      continue;
    }

    pushText(text[i]);
    i += 1;
  }

  return raw;
}

function htmlToPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|tr)>/gi, '\n')
    .replace(/<\/?(?:[a-zA-Z][a-zA-Z0-9]*)(?:\s+(?:[^>$"']|"[^"]*"|'[^']*')*)?\s*\/?>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function extractHtmlTable(tableHtml: string): TableContentBlock | null {
  const rowMatches = [...tableHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi)];
  if (rowMatches.length === 0) return null;
  let headers: string[] | undefined;
  const rows: string[][] = [];
  for (let idx = 0; idx < rowMatches.length; idx++) {
    const rowInner = rowMatches[idx][1];
    const cellMatches = [...rowInner.matchAll(/<(th|td)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)];
    if (cellMatches.length === 0) continue;
    const cells = cellMatches.map((m) => htmlToPlainText(sanitizeSafeHtml(m[2])).trim());
    const allTh = idx === 0 && cellMatches.every((m) => m[1].toLowerCase() === 'th');
    if (allTh) headers = cells;
    else rows.push(cells);
  }
  if (!headers && rows.length === 0) return null;
  return headers ? { type: 'table', headers, rows } : { type: 'table', rows };
}

function pushTextAndMathBlocks(chunk: string, out: ContentBlock[]) {
  const sanitized = sanitizeSafeHtml(chunk);
  if (!sanitized) return;
  const segments = parseMathSegments(sanitized);
  for (const seg of segments) {
    if (seg.kind === 'math') {
      out.push({ type: 'math', latex: seg.value, display: seg.display });
      continue;
    }
    if (!seg.value) continue;
    const hasHtmlTags = /<\/?[a-zA-Z][a-zA-Z0-9]*(?:\s+(?:[^>$"']|"[^"]*"|'[^']*')*)?\s*\/?>/.test(seg.value);
    if (hasHtmlTags) {
      const plain = htmlToPlainText(seg.value);
      if (plain.trim() || seg.value.includes('<br')) {
        out.push({ type: 'text', text: plain, html: seg.value, format: 'html' });
      }
    } else if (seg.value.trim() || out.length > 0) {
      // Preserve single spacing between adjacent inline math segments, skip purely whitespace edges.
      if (!seg.value.trim() && out[out.length - 1]?.type !== 'math') continue;
      out.push({ type: 'text', text: seg.value, format: 'plain' });
    }
  }
}

const STRUCTURAL_BLOCK_RE =
  /(<table\b[^>]*>[\s\S]*?<\/table\s*>|<pre\b[^>]*>(?:\s*<code\b[^>]*>)?[\s\S]*?(?:<\/code\s*>\s*)?<\/pre\s*>|```([a-zA-Z0-9_+-]*)\r?\n([\s\S]*?)```)/gi;

/**
 * Converts legacy question/solution text (containing plain text, safe HTML, tables, code fences,
 * and LaTeX math delimiters) plus optional image descriptors into structured `ContentBlock[]`.
 */
export function parseLegacyRichText(input: string, images?: { url: string; alt?: string }[]): ContentBlock[] {
  const out: ContentBlock[] = [];
  if (input && input.trim()) {
    const cleaned = input.replace(/\0/g, '').replace(DANGEROUS_BLOCK_RE, '').replace(EVENT_OR_PROTO_RE, '');
    let last = 0;
    for (const match of cleaned.matchAll(STRUCTURAL_BLOCK_RE)) {
      const idx = match.index ?? 0;
      if (idx > last) pushTextAndMathBlocks(cleaned.slice(last, idx), out);
      const token = match[0];
      last = idx + token.length;
      if (/^<table\b/i.test(token)) {
        const tbl = extractHtmlTable(token);
        if (tbl) out.push(tbl);
      } else if (/^<pre\b/i.test(token)) {
        const langMatch = /<code\b[^>]*class\s*=\s*["'][^"']*language-([a-zA-Z0-9_+-]+)/i.exec(token);
        const inner = token
          .replace(/^<pre\b[^>]*>(?:\s*<code\b[^>]*>)?/i, '')
          .replace(/(?:<\/code\s*>\s*)?<\/pre\s*>$/i, '');
        out.push({
          type: 'code',
          code: htmlToPlainText(inner),
          ...(langMatch?.[1] ? { language: langMatch[1] } : {}),
        });
      } else {
        const language = match[2]?.trim();
        const code = match[3] ?? '';
        out.push({
          type: 'code',
          code,
          ...(language ? { language } : {}),
        });
      }
    }
    if (last < cleaned.length) pushTextAndMathBlocks(cleaned.slice(last), out);
    while (out.length > 0) {
      const tail = out[out.length - 1];
      if (tail.type === 'text' && tail.format !== 'html' && !tail.text.trim()) out.pop();
      else break;
    }
  }

  for (const img of images ?? []) {
    if (!img?.url?.trim()) continue;
    out.push({
      type: 'image',
      url: img.url.trim(),
      ...(img.alt?.trim() ? { alt: img.alt.trim() } : {}),
    });
  }
  return out;
}

// ---------------------------------------------------------------- Canonical Hashing (Runtime-agnostic)

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(value: number, shift: number): number {
  return (value >>> shift) | (value << (32 - shift));
}

function encodeUtf8Bytes(input: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i++) {
    let code = input.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const low = input.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
        i++;
        bytes.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3f),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f),
        );
      } else {
        bytes.push(0xef, 0xbf, 0xbd);
      }
    } else if (code >= 0xd800 && code <= 0xdfff) {
      bytes.push(0xef, 0xbf, 0xbd);
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return bytes;
}

/** Pure-TS FIPS 180-4 SHA-256 over UTF-8 text (works identically in Node, browser, and React Native). */
function sha256Hex(input: string): string {
  const bytes = encodeUtf8Bytes(input);
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  bytes.push(
    (highBits >>> 24) & 0xff,
    (highBits >>> 16) & 0xff,
    (highBits >>> 8) & 0xff,
    highBits & 0xff,
    (lowBits >>> 24) & 0xff,
    (lowBits >>> 16) & 0xff,
    (lowBits >>> 8) & 0xff,
    lowBits & 0xff,
  );

  const h = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const w = new Array<number>(64);

  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let i = 0; i < 16; i++) {
      const idx = offset + i * 4;
      w[i] = ((bytes[idx] << 24) | (bytes[idx + 1] << 16) | (bytes[idx + 2] << 8) | bytes[idx + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  return h.map((v) => v.toString(16).padStart(8, '0')).join('');
}

export interface CanonicalHashInput {
  text: string;
  options?: Array<{ label?: string; text?: string | null; textEn?: string | null } | string>;
  passageText?: string | null;
  type?: string | null;
}

/** Normalizes prose and HTML fragments into a consistent lowercase form for cross-corpus deduplication. */
export function normalizeCanonicalText(raw: string): string {
  if (!raw) return '';
  const nfkc = typeof raw.normalize === 'function' ? raw.normalize('NFKC') : raw;
  return nfkc
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(HTML_TAG_RE, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Computes a deterministic 64-char SHA-256 canonical hash from normalized question stem,
 * optional passage body, question type, and option texts.
 */
export function computeCanonicalHash(input: string | CanonicalHashInput): string {
  if (typeof input === 'string') {
    return sha256Hex(normalizeCanonicalText(input));
  }
  const parts: string[] = [];
  if (input.type) parts.push(`type:${input.type.trim().toUpperCase()}`);
  if (input.passageText) parts.push(`passage:${normalizeCanonicalText(input.passageText)}`);
  parts.push(`stem:${normalizeCanonicalText(input.text)}`);
  if (input.options?.length) {
    const normalizedOptions = input.options
      .map((opt) => (typeof opt === 'string' ? opt : opt.textEn ?? opt.text ?? ''))
      .map(normalizeCanonicalText)
      .filter(Boolean);
    if (normalizedOptions.length) {
      parts.push(`opts:${normalizedOptions.join('|')}`);
    }
  }
  return sha256Hex(parts.join('\u001f'));
}
