import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  sanitizeSafeHtml,
  type ConfigValue,
  type ContentBlock,
  type NotebookEntryDto,
  type NotebookExportPreviewDto,
  type NotebookPdfExportInput,
  type NotebookPdfTemplate,
  type SolutionDetails,
} from '@testwise/shared';
import { spawn } from 'node:child_process';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { accessSync, constants as fsConstants, readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import katex from 'katex';
import type PDFDocumentType from 'pdfkit';
import { AppConfigService } from '../app-config/app-config.service';
import { PrismaService } from '../common/prisma.service';
import { StorageService, UPLOAD_DIR } from '../common/storage.service';
import { NOTEBOOK_SOURCE_LABELS } from './notebook-sync.helper';
import {
  buildNotebookEntryWhere,
  mapNotebookEntryDto,
  NOTEBOOK_ENTRY_INCLUDE,
  NotebookService,
} from './notebook.service';

type NotebookConfig = ConfigValue<'notebook.config'>;
type ExportLang = 'EN' | 'HI' | 'BILINGUAL';

interface ChapterGroup {
  key: string;
  titleEn: string;
  titleHi: string | null;
  entries: NotebookEntryDto[];
  estimatedPages: number;
}

interface ExportContext {
  cfg: NotebookConfig;
  template: NotebookPdfTemplate;
  lang: ExportLang;
  titleEn: string;
  titleHi: string | null;
  scopeLabel: string;
  studentName: string | null;
  generatedAtIso: string;
  generatedDateLabel: string;
  includeCoverPage: boolean;
  includeToc: boolean;
  includeExplanations: boolean;
  includePersonalNotes: boolean;
  includeWrongAttemptHistory: boolean;
  totalMatchingEntries: number;
  entries: NotebookEntryDto[];
  chapters: ChapterGroup[];
}

const CHROMIUM_CANDIDATES = [
  process.env.CHROMIUM_PATH,
  process.env.PUPPETEER_EXECUTABLE_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/opt/google/chrome/google-chrome',
];

const TTF_BODY_CANDIDATES = [
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
];

const TTF_BOLD_CANDIDATES = [
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
];

const TTF_HINDI_CANDIDATES = [
  '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf',
  '/usr/share/fonts/truetype/lohit-devanagari/Lohit-Devanagari.ttf',
  '/usr/share/fonts/truetype/Gargi/Gargi.ttf',
];

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

const MISTAKE_CATEGORY_LABELS: Record<string, { en: string; hi: string }> = {
  CONCEPTUAL: { en: 'Conceptual Gap', hi: 'अवधारणा त्रुटि' },
  CALCULATION: { en: 'Calculation Slip', hi: 'गणना त्रुटि' },
  MISREADING: { en: 'Misreading', hi: 'पढ़ने में चूक' },
  GUESS: { en: 'Guesswork', hi: 'अनुमान' },
  TIME_PRESSURE: { en: 'Time Pressure', hi: 'समय दबाव' },
};

const ENTRY_STATUS_LABELS: Record<string, { en: string; color: string; bg: string }> = {
  UNRESOLVED: { en: 'Unresolved', color: '#991B1B', bg: '#FEE2E2' },
  NEEDS_REVIEW: { en: 'Needs Review', color: '#92400E', bg: '#FEF3C7' },
  MASTERED: { en: 'Mastered', color: '#065F46', bg: '#D1FAE5' },
};

let cachedKatexCss: string | null | undefined;
let cachedPdfKitCtor: typeof PDFDocumentType | null = null;

async function loadPdfDocumentCtor(): Promise<typeof PDFDocumentType> {
  if (cachedPdfKitCtor) return cachedPdfKitCtor;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('pdfkit') as { default?: typeof PDFDocumentType } | typeof PDFDocumentType;
    cachedPdfKitCtor = (typeof mod === 'function' ? mod : mod.default) as typeof PDFDocumentType;
    return cachedPdfKitCtor;
  } catch {
    // Jest's CJS runtime blocks pdfkit's transitive ESM dependency (fontkit); fall back to the bundled standalone CJS build.
    const standalonePath = join(dirname(require.resolve('pdfkit')), 'pdfkit.standalone.js');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(standalonePath) as { default?: typeof PDFDocumentType } | typeof PDFDocumentType;
    cachedPdfKitCtor = (typeof mod === 'function' ? mod : mod.default) as typeof PDFDocumentType;
    return cachedPdfKitCtor;
  }
}

function getKatexFontsDir(): string | null {
  try {
    return resolve(dirname(require.resolve('katex/dist/katex.min.css')), 'fonts');
  } catch {
    return null;
  }
}

function getKatexCssWithFileFonts(): string {
  if (cachedKatexCss !== undefined) return cachedKatexCss ?? '';
  try {
    const cssPath = require.resolve('katex/dist/katex.min.css');
    const fontsDir = join(dirname(cssPath), 'fonts').replace(/\\/g, '/');
    const raw = readFileSync(cssPath, 'utf8');
    cachedKatexCss = raw.replace(/url\(fonts\//g, `url(file://${fontsDir}/`);
  } catch {
    cachedKatexCss = null;
  }
  return cachedKatexCss ?? '';
}

const MAX_CONCURRENT_CHROMIUM_RENDERS = 2;
let activeChromiumRenders = 0;

function firstExecutable(paths: Array<string | undefined>): string | null {
  for (const p of paths) {
    if (!p?.trim()) continue;
    try {
      accessSync(p, fsConstants.X_OK);
      return p;
    } catch {
      // try next candidate
    }
  }
  return null;
}

function firstReadable(paths: string[]): string | null {
  for (const p of paths) {
    try {
      accessSync(p, fsConstants.R_OK);
      return p;
    } catch {
      // try next candidate
    }
  }
  return null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHexColor(value: string | null | undefined, fallback: string): string {
  if (value && /^#[0-9A-Fa-f]{6}$/.test(value.trim())) return value.trim();
  return fallback;
}

function renderLatexInline(latex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(latex, {
      displayMode,
      throwOnError: false,
      strict: false,
      output: 'html',
    });
  } catch {
    return `<code>${escapeHtml(latex)}</code>`;
  }
}

/** Converts inline/display LaTeX delimiters (`$$...$$`, `\[...\]`, `\(...\)`, `$...$`) into KaTeX HTML. */
function renderTextWithMath(raw: string): string {
  if (!raw) return '';
  const pattern = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^\s$](?:[^$\n]*?[^\s$])?)\$/g;
  let out = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      out += escapeHtml(raw.slice(lastIndex, match.index)).replace(/\n/g, '<br/>');
    }
    if (match[1] !== undefined) out += renderLatexInline(match[1], true);
    else if (match[2] !== undefined) out += renderLatexInline(match[2], true);
    else if (match[3] !== undefined) out += renderLatexInline(match[3], false);
    else if (match[4] !== undefined) out += renderLatexInline(match[4], false);
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < raw.length) {
    out += escapeHtml(raw.slice(lastIndex)).replace(/\n/g, '<br/>');
  }
  return out;
}

/** Converts LaTeX math into readable Unicode/WinAnsi fallback text for pure-JS PDFKit rendering. */
function formatMathTextForPdfKit(raw: string, unicodeFontAvailable: boolean): string {
  if (!raw) return '';
  let out = raw
    .replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^\s$](?:[^$\n]*?[^\s$])?)\$/g, (_, a, b, c, d) => {
      return a ?? b ?? c ?? d ?? '';
    })
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)')
    .replace(/\\sqrt\{([^{}]+)\}/g, unicodeFontAvailable ? '√($1)' : 'sqrt($1)')
    .replace(/\\pm/g, '±')
    .replace(/\\times/g, '×')
    .replace(/\\div/g, '÷')
    .replace(/\\cdot/g, '·')
    .replace(/\\leq?/g, unicodeFontAvailable ? '≤' : '<=')
    .replace(/\\geq?/g, unicodeFontAvailable ? '≥' : '>=')
    .replace(/\\neq?/g, unicodeFontAvailable ? '≠' : '!=')
    .replace(/\\approx/g, unicodeFontAvailable ? '≈' : '~=')
    .replace(/\\infty/g, unicodeFontAvailable ? '∞' : 'infinity')
    .replace(/\\pi/g, unicodeFontAvailable ? 'π' : 'pi')
    .replace(/\\theta/g, unicodeFontAvailable ? 'θ' : 'theta')
    .replace(/\\alpha/g, unicodeFontAvailable ? 'α' : 'alpha')
    .replace(/\\beta/g, unicodeFontAvailable ? 'β' : 'beta')
    .replace(/\\gamma/g, unicodeFontAvailable ? 'γ' : 'gamma')
    .replace(/\\Delta/g, unicodeFontAvailable ? 'Δ' : 'Delta')
    .replace(/\\sum/g, unicodeFontAvailable ? 'Σ' : 'sum')
    .replace(/\\(?:rightarrow|to)/g, unicodeFontAvailable ? '→' : '->')
    .replace(/\^2\b/g, '²')
    .replace(/\^3\b/g, '³')
    .replace(/\\([a-zA-Z]+)/g, '$1')
    .replace(/[{}]/g, '');

  if (!unicodeFontAvailable) {
    // Strip characters outside WinAnsi so standard Helvetica never prints corrupted glyphs.
    out = out.replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
  }
  return out.replace(/\s+\n/g, '\n').trim();
}

function isDisallowedIp(addr: string): boolean {
  const clean = addr.toLowerCase().replace(/^\[|\]$/g, '');
  if (clean.startsWith('::ffff:')) {
    const v4 = clean.slice('::ffff:'.length);
    if (isIP(v4) === 4) return isDisallowedIp(v4);
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(v4);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      return isDisallowedIp(`${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`);
    }
    return true;
  }
  const family = isIP(clean);
  if (family === 4) {
    const [a, b] = clean.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
    if (a === 192 && b === 168) return true; // RFC1918
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (family === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (/^(fc|fd|fe8|fe9|fea|feb|ff)/i.test(clean)) return true; // ULA / link-local / multicast
    return false;
  }
  return true;
}

function isDisallowedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (isIP(host)) return isDisallowedIp(host);
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host) || /^0\d+\./.test(host)) return true;
  return false;
}

async function isSafeExternalUrl(rawUrl: string): Promise<boolean> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (isDisallowedHost(parsed.hostname)) return false;
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) return !isDisallowedIp(host);
  try {
    const addrs = await dnsLookup(host, { all: true });
    if (!addrs.length) return false;
    return addrs.every((a) => !isDisallowedIp(a.address));
  } catch {
    return false;
  }
}

function extractRelativeUploadKey(url: string): string | null {
  const clean = url.trim();
  if (clean.startsWith('/uploads/')) {
    return clean.slice('/uploads/'.length).split('?')[0];
  }
  if (/^https?:\/\//i.test(clean)) {
    try {
      const parsed = new URL(clean);
      const base = (process.env.PUBLIC_BASE_URL ?? '').replace(/\/+$/, '');
      const matchesBase = base ? clean.startsWith(`${base}/uploads/`) : false;
      const isLocalOrigin = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      if ((matchesBase || isLocalOrigin) && parsed.pathname.startsWith('/uploads/')) {
        return decodeURIComponent(parsed.pathname.slice('/uploads/'.length));
      }
    } catch {
      return null;
    }
  }
  return null;
}

@Injectable()
export class NotebookPdfService {
  private readonly logger = new Logger(NotebookPdfService.name);

  constructor(
    private readonly notebook: NotebookService,
    private readonly config: AppConfigService,
    private readonly prisma: PrismaService,
    @Optional() private readonly storage?: StorageService,
  ) {}

  /** Returns live counts, chapter estimates, and Admin branding/watermark preview before PDF export. */
  async previewExport(userId: string, dto: NotebookPdfExportInput): Promise<NotebookExportPreviewDto> {
    const ctx = await this.buildExportContext(userId, dto, false);
    return {
      totalMatchingEntries: ctx.totalMatchingEntries,
      exportCount: ctx.entries.length,
      cappedByAdminLimit: Math.max(0, ctx.totalMatchingEntries - ctx.entries.length),
      scopeLabel: ctx.scopeLabel,
      chapters: ctx.chapters.map((c) => ({
        titleEn: c.titleEn,
        count: c.entries.length,
        estimatedPages: c.estimatedPages,
      })),
      estimatedTotalPages:
        (ctx.includeCoverPage ? 1 : 0) +
        (ctx.includeToc ? 1 : 0) +
        ctx.chapters.reduce((sum, c) => sum + c.estimatedPages, 0),
      branding: {
        brandName: ctx.cfg.brandName,
        websiteUrl: ctx.cfg.websiteUrl,
        logoUrl: ctx.cfg.logoUrl ?? null,
        primaryColor: ctx.cfg.primaryColor,
        accentColor: ctx.cfg.accentColor,
        headerText: ctx.lang === 'HI' && ctx.cfg.headerTextHi ? ctx.cfg.headerTextHi : ctx.cfg.headerTextEn,
        footerText: ctx.cfg.footerText,
        watermarkText: ctx.cfg.watermarkText,
        watermarkOpacity: ctx.cfg.watermarkOpacity,
        watermarkAngle: ctx.cfg.watermarkAngle,
        watermarkPlacement: ctx.cfg.watermarkPlacement,
        template: ctx.template,
      },
    };
  }

  /** Renders a branded study-book PDF via Headless Chromium CDP (with pure-JS PDFKit fallback). */
  async generatePdf(
    userId: string,
    dto: NotebookPdfExportInput,
  ): Promise<{ buffer: Buffer; filename: string; questionCount: number }> {
    const ctx = await this.buildExportContext(userId, dto, true);
    if (!ctx.entries.length) {
      throw new NotFoundException('No notebook entries matched your export filters');
    }

    const imageMap = await this.preloadImages(ctx);
    const chromiumPath = firstExecutable(CHROMIUM_CANDIDATES);
    let buffer: Buffer | null = null;

    if (chromiumPath && activeChromiumRenders < MAX_CONCURRENT_CHROMIUM_RENDERS) {
      activeChromiumRenders += 1;
      try {
        const html = this.buildHtmlDocument(ctx, imageMap);
        const { headerTemplate, footerTemplate } = this.buildRunningTemplates(ctx);
        buffer = await this.renderHtmlToPdfWithChromium(chromiumPath, html, headerTemplate, footerTemplate);
      } catch (err) {
        this.logger.warn(`Chromium PDF render failed (${(err as Error).message}); falling back to PDFKit`);
        buffer = null;
      } finally {
        activeChromiumRenders = Math.max(0, activeChromiumRenders - 1);
      }
    } else if (chromiumPath) {
      this.logger.warn(`Chromium render concurrency limit (${MAX_CONCURRENT_CHROMIUM_RENDERS}) reached; falling back to PDFKit`);
    }

    if (!buffer) {
      buffer = await this.renderWithPdfKit(ctx, imageMap);
    }

    const slugPart = ctx.scopeLabel
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
    const filename = slugPart ? `testwise-notebook-${slugPart}.pdf` : 'testwise-mistakes-notebook.pdf';

    return {
      buffer,
      filename,
      questionCount: ctx.entries.length,
    };
  }

  private async buildExportContext(
    userId: string,
    dto: NotebookPdfExportInput,
    forDownload: boolean,
  ): Promise<ExportContext> {
    const cfg = await this.notebook.getConfig();
    if (!cfg.enabled) {
      throw new ForbiddenException('Mistakes Notebook is currently disabled');
    }
    if (forDownload && !cfg.pdfExportEnabled) {
      throw new ForbiddenException('PDF export is disabled by admin');
    }
    if (dto.scope === 'SELECTED' && (!dto.entryIds || dto.entryIds.length === 0)) {
      throw new BadRequestException('Select at least one entry to export');
    }

    await this.notebook.syncUserNotebook(userId);

    const where = buildNotebookEntryWhere(userId, {
      entryIds: dto.entryIds?.length ? dto.entryIds : undefined,
      chapterKey: dto.chapterKey ?? undefined,
      examId: dto.examId ?? undefined,
      subjectId: dto.subjectId ?? undefined,
      topicId: dto.topicId ?? undefined,
      sourceMode: dto.sourceMode ?? undefined,
      status: dto.status ?? undefined,
      search: dto.q ?? undefined,
      bookmarked: dto.bookmarked,
      needsRevision: dto.needsRevision,
      blockedQuestionIds: await this.notebook.getBlockedAttemptQuestionIds(userId),
    });

    const [totalMatchingEntries, rows, userRow] = await Promise.all([
      this.prisma.notebookEntry.count({ where }),
      this.prisma.notebookEntry.findMany({
        where,
        include: NOTEBOOK_ENTRY_INCLUDE,
        orderBy: [{ examId: 'asc' }, { subjectId: 'asc' }, { lastWrongAt: 'desc' }],
        take: cfg.maxExportQuestions,
      }),
      this.prisma.user?.findUnique?.({
        where: { id: userId },
        select: { displayName: true },
      }) ?? Promise.resolve(null),
    ]);

    const entries = rows.map(mapNotebookEntryDto);
    const chapters = this.groupIntoChapters(entries);
    const lang: ExportLang = dto.language ?? 'BILINGUAL';
    const template: NotebookPdfTemplate = dto.template ?? cfg.defaultTemplate;

    const includeCoverPage = dto.includeCoverPage ?? cfg.showCoverPageByDefault;
    const includeToc = dto.includeToc ?? cfg.showTocByDefault;
    const includeExplanations = dto.includeExplanations ?? cfg.showExplanationsByDefault;
    const includePersonalNotes = dto.includePersonalNotes ?? cfg.showNotesByDefault;
    const includeWrongAttemptHistory = dto.includeWrongAttemptHistory ?? true;

    const scopeLabel = this.deriveScopeLabel(dto, entries, chapters);
    const titleEn = dto.title?.trim() || cfg.headerTextEn || 'Testwise Mistakes Revision Notebook';
    const titleHi = dto.title?.trim() ? null : cfg.headerTextHi || null;
    const now = new Date();
    const generatedDateLabel = now.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    });

    return {
      cfg,
      template,
      lang,
      titleEn,
      titleHi,
      scopeLabel,
      studentName: userRow?.displayName?.trim() || null,
      generatedAtIso: now.toISOString(),
      generatedDateLabel,
      includeCoverPage,
      includeToc,
      includeExplanations,
      includePersonalNotes,
      includeWrongAttemptHistory,
      totalMatchingEntries,
      entries,
      chapters,
    };
  }

  private deriveScopeLabel(
    dto: NotebookPdfExportInput,
    entries: NotebookEntryDto[],
    chapters: ChapterGroup[],
  ): string {
    if (dto.scope === 'SELECTED' || dto.entryIds?.length) {
      return `Selected Questions (${entries.length})`;
    }
    if (dto.chapterKey?.startsWith('source:')) {
      const mode = dto.chapterKey.slice(7) as keyof typeof NOTEBOOK_SOURCE_LABELS;
      return NOTEBOOK_SOURCE_LABELS[mode]?.en ?? dto.chapterKey;
    }
    if (dto.chapterKey === 'bookmarks') return 'Bookmarked Priority Questions';
    if (dto.chapterKey?.startsWith('custom:')) return dto.chapterKey.slice(7);
    if (dto.sourceMode) return NOTEBOOK_SOURCE_LABELS[dto.sourceMode]?.en ?? dto.sourceMode;
    if (dto.topicId && entries[0]?.topicNameEn) return entries[0].topicNameEn;
    if (dto.subjectId && entries[0]?.subjectNameEn) return entries[0].subjectNameEn;
    if (dto.examId && entries[0]?.examNameEn) return entries[0].examNameEn;
    if (dto.chapterKey && chapters.length === 1) return chapters[0].titleEn;
    if (dto.q?.trim()) return `Filtered: "${dto.q.trim()}"`;
    return 'Complete Mistakes & Revision Collection';
  }

  private groupIntoChapters(entries: NotebookEntryDto[]): ChapterGroup[] {
    const groups = new Map<string, ChapterGroup>();
    for (const entry of entries) {
      const section = entry.customSection?.trim();
      const key = section
        ? `custom:${section}`
        : entry.chapterId ? `chapter:${entry.examId ?? ''}:${entry.chapterId}`
        : entry.examId && entry.subjectId
          ? `es:${entry.examId}:${entry.subjectId}`
          : entry.subjectId
            ? `sub:${entry.subjectId}`
            : `src:${entry.sourceMode}`;

      const titleEn = section
        ? section
        : entry.chapterNameEn ? [entry.subjectNameEn, entry.chapterNameEn].filter(Boolean).join(' · ')
        : entry.examNameEn && entry.subjectNameEn
          ? `${entry.examNameEn} · ${entry.subjectNameEn}`
          : entry.subjectNameEn || entry.examNameEn || NOTEBOOK_SOURCE_LABELS[entry.sourceMode].en;

      const titleHi = section
        ? null
        : entry.chapterNameEn ? (entry.chapterNameHi ? [entry.subjectNameHi, entry.chapterNameHi].filter(Boolean).join(' · ') : null)
        : entry.examNameHi && entry.subjectNameHi
          ? `${entry.examNameHi} · ${entry.subjectNameHi}`
          : entry.subjectNameHi || entry.examNameHi || NOTEBOOK_SOURCE_LABELS[entry.sourceMode].hi;

      const existing = groups.get(key) ?? {
        key,
        titleEn,
        titleHi,
        entries: [],
        estimatedPages: 1,
      };
      existing.entries.push(entry);
      groups.set(key, existing);
    }

    return [...groups.values()].map((g) => ({
      ...g,
      estimatedPages: Math.max(1, Math.ceil(g.entries.length / 2)),
    }));
  }

  private async preloadImages(ctx: ExportContext): Promise<Map<string, string | null>> {
    const urls = new Set<string>();
    const collectBlocks = (blocks: ContentBlock[] | null | undefined) => {
      if (!blocks) return;
      for (const b of blocks) {
        if (b.type === 'image' && b.url) urls.add(b.url);
        else if (b.type === 'passage' && b.blocks) collectBlocks(b.blocks);
      }
    };

    if (ctx.cfg.logoUrl) urls.add(ctx.cfg.logoUrl);
    for (const e of ctx.entries) {
      if (e.imageUrl) urls.add(e.imageUrl);
      if (e.solutionImageUrl) urls.add(e.solutionImageUrl);
      collectBlocks(e.contentBlocks);
      collectBlocks(e.solutionBlocks);
      collectBlocks(e.passage?.contentBlocks);
      collectBlocks(e.passage?.contentBlocksHi);
      for (const opt of e.options) {
        if (opt.imageUrl) urls.add(opt.imageUrl);
        collectBlocks(opt.contentBlocks);
      }
      if (e.solutionDetails) {
        for (const s of e.solutionDetails.stepByStep ?? []) collectBlocks(s.blocks);
        collectBlocks(e.solutionDetails.shortcutMethod?.blocks);
      }
    }

    const map = new Map<string, string | null>();
    await Promise.all(
      [...urls].map(async (u) => {
        map.set(u, await this.resolveImageAsset(u));
      }),
    );
    return map;
  }

  private async resolveImageAsset(rawUrl: string): Promise<string | null> {
    const url = rawUrl.trim();
    if (!url) return null;

    if (url.startsWith('data:image/')) {
      const m = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i.exec(url);
      if (!m || url.length > 3 * 1024 * 1024) return null;
      return url;
    }

    const relKey = extractRelativeUploadKey(url);
    if (relKey) {
      if (!/^[a-z0-9/_-]+\.[a-z0-9]+$/i.test(relKey) || relKey.includes('..')) return null;
      const stored = await this.storage?.readPublic(relKey).catch(() => null);
      if (stored) {
        return `data:${stored.mime};base64,${stored.data.toString('base64')}`;
      }
      const disk = await readFile(join(UPLOAD_DIR, relKey)).catch(() => null);
      if (disk) {
        const mime = IMAGE_MIME_BY_EXT[extname(relKey).toLowerCase()] ?? 'image/png';
        return `data:${mime};base64,${disk.toString('base64')}`;
      }
      return null;
    }

    if (!/^https?:\/\//i.test(url)) return null;
    try {
      if (!(await isSafeExternalUrl(url))) return null;
      if (process.env.NODE_ENV !== 'test' && typeof fetch === 'function') {
        const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(2000) }).catch(() => null);
        if (!res || !res.ok) return null;
        const ct = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
        const cl = Number(res.headers.get('content-length') ?? 0);
        if (!ct.startsWith('image/') || ct.includes('svg') || (Number.isFinite(cl) && cl > 2 * 1024 * 1024)) return null;
        const arr = await res.arrayBuffer();
        if (arr.byteLength > 0 && arr.byteLength <= 2 * 1024 * 1024) {
          return `data:${ct};base64,${Buffer.from(arr).toString('base64')}`;
        }
      }
      // Never pass uninlined external URLs into Chromium (prevents SSRF / DNS rebinding).
      return null;
    } catch {
      return null;
    }
  }

  private renderBlocksHtml(blocks: ContentBlock[] | null | undefined, imageMap: Map<string, string | null>): string {
    if (!blocks?.length) return '';
    return blocks
      .map((block) => {
        if (block.type === 'text') {
          if (block.format === 'html' && block.html) {
            return `<div class="rich-text">${sanitizeSafeHtml(block.html)}</div>`;
          }
          return `<div class="rich-text">${renderTextWithMath(block.text)}</div>`;
        }
        if (block.type === 'math') {
          const rendered = renderLatexInline(block.latex, Boolean(block.display));
          return block.display ? `<div class="math-display">${rendered}</div>` : `<span class="math-inline">${rendered}</span>`;
        }
        if (block.type === 'image') {
          const src = imageMap.get(block.url) ?? null;
          if (!src) return '';
          const alt = escapeHtml(block.alt ?? 'Question diagram');
          const cap = block.caption ? `<figcaption>${renderTextWithMath(block.caption)}</figcaption>` : '';
          return `<figure class="diagram"><img src="${escapeHtml(src)}" alt="${alt}"/>${cap}</figure>`;
        }
        if (block.type === 'table') {
          const head = block.headers?.length
            ? `<thead><tr>${block.headers.map((h) => `<th>${renderTextWithMath(h)}</th>`).join('')}</tr></thead>`
            : '';
          const rows = block.rows
            .map((row) => `<tr>${row.map((cell) => `<td>${renderTextWithMath(cell)}</td>`).join('')}</tr>`)
            .join('');
          const cap = block.caption ? `<caption>${renderTextWithMath(block.caption)}</caption>` : '';
          return `<table class="data-table">${cap}${head}<tbody>${rows}</tbody></table>`;
        }
        if (block.type === 'code') {
          return `<pre class="code-block"><code>${escapeHtml(block.code)}</code></pre>`;
        }
        if (block.type === 'passage') {
          const title = block.title ? `<div class="passage-title">${renderTextWithMath(block.title)}</div>` : '';
          const inner = block.blocks?.length
            ? this.renderBlocksHtml(block.blocks, imageMap)
            : `<p>${renderTextWithMath(block.body)}</p>`;
          return `<blockquote class="passage-box">${title}${inner}</blockquote>`;
        }
        return '';
      })
      .join('');
  }

  private localizedLines(en: string | null | undefined, hi: string | null | undefined, lang: ExportLang) {
    const english = en?.trim() || '';
    const hindi = hi?.trim() || '';
    if (lang === 'HI' && hindi) return [{ text: hindi, hindi: true }];
    if (lang === 'EN' && english) return [{ text: english, hindi: false }];
    return [
      ...(english ? [{ text: english, hindi: false }] : []),
      ...(hindi && this.contentKey(hindi) !== this.contentKey(english) ? [{ text: hindi, hindi: true }] : []),
    ];
  }

  private contentKey(value: string) {
    return value.normalize('NFKC').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ')
      .replace(/&amp;/gi, '&').replace(/&quot;|&#34;/gi, '"').replace(/&#39;|&apos;/gi, "'")
      .replace(/\s+/g, ' ').trim();
  }

  private renderSupplementalBlocks(
    blocks: ContentBlock[] | null | undefined,
    texts: Array<string | null | undefined>,
    imageMap: Map<string, string | null>,
    imageUrl?: string | null,
  ) {
    const seen = new Set(texts.map((text) => this.contentKey(text ?? '')).filter(Boolean));
    const blockText = (block: Extract<ContentBlock, { type: 'text' }>) =>
      this.contentKey(block.html || block.text);
    const combinedText = (blocks ?? []).flatMap((block) => block.type === 'text' ? [blockText(block)] : []).join(' ');
    const mirrorsText = seen.has(combinedText);
    const images = new Set<string>();
    return this.renderBlocksHtml(blocks?.filter((block) => {
      if (block.type === 'image') {
        if (block.url === imageUrl || images.has(block.url)) return false;
        images.add(block.url);
      }
      if (block.type !== 'text') return true;
      const key = blockText(block);
      if (!key || mirrorsText || seen.has(key)) return false;
      seen.add(key);
      return true;
    }), imageMap);
  }

  private renderBilingualText(
    en: string | null | undefined,
    hi: string | null | undefined,
    lang: ExportLang,
    cls = 'stem-text',
  ): string {
    return this.localizedLines(en, hi, lang).map(({ text, hindi }) =>
      `<div class="${cls}${hindi ? ' lang-hi' : ''}">${hindi && lang === 'BILINGUAL' ? '<span class="lang-tag">HI</span>' : ''}${renderTextWithMath(text)}</div>`,
    ).join('');
  }

  private renderSolutionDetailsHtml(details: SolutionDetails | null | undefined, imageMap: Map<string, string | null>): string {
    if (!details) return '';
    const parts: string[] = [];

    if (details.conceptAndFormula) {
      const formulas = details.conceptAndFormula.keyFormulas?.length
        ? `<ul class="formula-list">${details.conceptAndFormula.keyFormulas.map((f) => `<li>${renderTextWithMath(f)}</li>`).join('')}</ul>`
        : '';
      parts.push(
        `<div class="sol-subbox sol-concept"><div class="sol-subhead">Concept &amp; Key Formulas</div><div>${renderTextWithMath(details.conceptAndFormula.summary)}</div>${formulas}</div>`,
      );
    }

    if (details.stepByStep?.length) {
      const stepsHtml = details.stepByStep
        .map(
          (st) =>
            `<li><strong>Step ${st.stepNumber}${st.title ? `: ${escapeHtml(st.title)}` : ''}</strong><div>${renderTextWithMath(st.content)}</div>${this.renderBlocksHtml(st.blocks, imageMap)}</li>`,
        )
        .join('');
      parts.push(`<div class="sol-subbox"><div class="sol-subhead">Step-by-Step Solution</div><ol class="step-list">${stepsHtml}</ol></div>`);
    }

    if (details.shortcutMethod) {
      const saved = details.shortcutMethod.timeSavedSec ? ` (saves ~${details.shortcutMethod.timeSavedSec}s)` : '';
      parts.push(
        `<div class="sol-subbox sol-shortcut"><div class="sol-subhead">${escapeHtml(details.shortcutMethod.title || 'Speed Shortcut')}${escapeHtml(saved)}</div><div>${renderTextWithMath(details.shortcutMethod.content)}</div>${this.renderBlocksHtml(details.shortcutMethod.blocks, imageMap)}</div>`,
      );
    }

    const whyEntries = Object.entries(details.whyOthersIncorrect ?? {}).filter(([, v]) => Boolean(v?.trim()));
    if (whyEntries.length) {
      parts.push(
        `<div class="sol-subbox"><div class="sol-subhead">Why Other Options Are Incorrect</div><ul class="why-list">${whyEntries.map(([k, v]) => `<li><strong>Option ${escapeHtml(k)}:</strong> ${renderTextWithMath(String(v))}</li>`).join('')}</ul></div>`,
      );
    }

    if (details.commonMistakes?.length) {
      parts.push(
        `<div class="sol-subbox"><div class="sol-subhead">Common Pitfalls</div><ul class="why-list">${details.commonMistakes.map((m) => `<li>${renderTextWithMath(m)}</li>`).join('')}</ul></div>`,
      );
    }

    return parts.join('');
  }

  private renderEntryCardHtml(ctx: ExportContext, entry: NotebookEntryDto, index: number, imageMap: Map<string, string | null>): string {
    const statusMeta = ENTRY_STATUS_LABELS[entry.status] ?? ENTRY_STATUS_LABELS.UNRESOLVED;
    const mistakeMeta = entry.mistakeCategory ? MISTAKE_CATEGORY_LABELS[entry.mistakeCategory] : null;
    const tagsHtml = entry.tags.map((t) => `<span class="tag-pill">#${escapeHtml(t)}</span>`).join('');
    const starBadge = entry.bookmarked ? '<span class="meta-pill pill-bookmark">&#9733; Bookmarked</span>' : '';
    const highlightCls = entry.highlighted ? ' is-highlighted' : '';

    const passageHtml = entry.passage
      ? `<div class="passage-box"><div class="passage-title">${escapeHtml(entry.passage.titleEn || 'Comprehension Passage')}</div>${this.renderBilingualText(entry.passage.bodyEn, entry.passage.bodyHi, ctx.lang, 'passage-body')}${this.renderSupplementalBlocks(ctx.lang === 'HI' ? entry.passage.contentBlocksHi ?? entry.passage.contentBlocks : entry.passage.contentBlocks, [entry.passage.bodyEn, entry.passage.bodyHi], imageMap)}</div>`
      : '';

    const stemImage = entry.imageUrl ? imageMap.get(entry.imageUrl) ?? null : null;
    const stemInBlocks = entry.contentBlocks?.some((block) => block.type === 'image' && block.url === entry.imageUrl && block.caption);
    const stemImgHtml = stemImage && !stemInBlocks
      ? `<figure class="diagram"><img src="${escapeHtml(stemImage)}" alt="Question figure" onerror="this.style.display='none'"/></figure>`
      : '';

    const correctSet = new Set(entry.correctLabels ?? []);
    const wrongSet = new Set(entry.lastSelectedLabels ?? []);

    const optionsHtml = entry.options.length
      ? `<div class="options-grid">${entry.options
          .map((opt) => {
            const isCorrect = correctSet.has(opt.label);
            const isWrongChoice = wrongSet.has(opt.label) && !isCorrect;
            const optCls = isCorrect ? 'opt-correct' : isWrongChoice ? 'opt-wrong' : '';
            const optHasCaptionedImage = opt.contentBlocks?.some((block) => block.type === 'image' && block.url === opt.imageUrl && block.caption);
            const optImg = opt.imageUrl && !optHasCaptionedImage ? imageMap.get(opt.imageUrl) ?? null : null;
            return `<div class="option-item ${optCls}"><span class="opt-label">${escapeHtml(opt.label)}</span><div class="opt-body">${this.renderBilingualText(opt.textEn, opt.textHi, ctx.lang, 'opt-text')}${this.renderSupplementalBlocks(opt.contentBlocks, [opt.textEn, opt.textHi], imageMap, optImg ? opt.imageUrl : null)}${optImg ? `<img class="opt-img" src="${escapeHtml(optImg)}" alt="Option ${escapeHtml(opt.label)}"/>` : ''}</div></div>`;
          })
          .join('')}</div>`
      : '';

    const yourAnswerText =
      entry.type === 'NUMERIC'
        ? entry.lastNumericValue != null
          ? String(entry.lastNumericValue)
          : 'Not recorded'
        : entry.lastSelectedLabels.length
          ? entry.lastSelectedLabels.join(', ')
          : 'Unanswered';
    const correctAnswerText =
      entry.type === 'NUMERIC'
        ? entry.correctNumeric != null
          ? String(entry.correctNumeric)
          : 'See solution'
        : entry.correctLabels?.length
          ? entry.correctLabels.join(', ')
          : 'See solution';

    const comparisonHtml = `
      <div class="answer-bar">
        <div class="ans-chip ans-wrong"><span class="ans-k">Your Last Answer:</span> <strong>${escapeHtml(yourAnswerText)}</strong></div>
        <div class="ans-chip ans-right"><span class="ans-k">Correct Answer:</span> <strong>${escapeHtml(correctAnswerText)}</strong></div>
        <div class="ans-chip ans-meta">Wrong <strong>${entry.wrongCount}×</strong>${entry.reattemptCount > 0 ? ` · Reattempted ${entry.reattemptCount}×` : ''}</div>
      </div>`;

    let explanationHtml = '';
    if (ctx.includeExplanations) {
      const solutionHasCaptionedImage = entry.solutionBlocks?.some((block) => block.type === 'image' && block.url === entry.solutionImageUrl && block.caption);
      const solImg = entry.solutionImageUrl && !solutionHasCaptionedImage ? imageMap.get(entry.solutionImageUrl) ?? null : null;
      const solText = this.renderBilingualText(entry.solutionEn, entry.solutionHi, ctx.lang, 'sol-text');
      const solBlocks = this.renderSupplementalBlocks(entry.solutionBlocks, [entry.solutionEn, entry.solutionHi], imageMap, solImg ? entry.solutionImageUrl : null);
      const solDetails = this.renderSolutionDetailsHtml(entry.solutionDetails, imageMap);
      if (solText || solBlocks || solImg || solDetails) {
        explanationHtml = `
          <div class="explanation-box">
            <div class="box-title">Official Explanation</div>
            ${solText}
            ${solBlocks}
            ${solImg ? `<figure class="diagram"><img src="${escapeHtml(solImg)}" alt="Solution figure"/></figure>` : ''}
            ${solDetails}
          </div>`;
      }
    }

    let noteHtml = '';
    if (ctx.includePersonalNotes && (entry.personalNote?.trim() || entry.tags.length)) {
      noteHtml = `
        <div class="notes-box">
          <div class="box-title">Personal Study Note</div>
          ${entry.personalNote?.trim() ? `<div class="note-body">${renderTextWithMath(entry.personalNote.trim())}</div>` : ''}
          ${tagsHtml ? `<div class="tags-row">${tagsHtml}</div>` : ''}
        </div>`;
    }

    let historyHtml = '';
    if (ctx.includeWrongAttemptHistory && entry.occurrences.length) {
      const occItems = entry.occurrences
        .slice(0, 6)
        .map((o) => {
          const dt = new Date(o.occurredAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
          const mark = o.isCorrect ? '&#10003;' : '&#10007;';
          const ans = o.selectedLabels.length ? `(${o.selectedLabels.join(',')})` : o.numericValue != null ? `(${o.numericValue})` : '';
          return `<span class="occ-chip ${o.isCorrect ? 'occ-ok' : 'occ-bad'}">${mark} ${escapeHtml(o.sourceLabelEn)} ${escapeHtml(ans)} · ${escapeHtml(dt)}</span>`;
        })
        .join('');
      historyHtml = `<div class="occ-row"><span class="occ-label">History:</span>${occItems}</div>`;
    }

    const taxonomyTrail = [entry.examNameEn, entry.subjectNameEn, entry.chapterNameEn, entry.topicNameEn]
      .filter(Boolean)
      .map((s) => escapeHtml(String(s)))
      .join(' › ');

    return `
      <article class="q-card${highlightCls}">
        <header class="q-head">
          <div class="q-num-wrap">
            <span class="q-num">Q${index + 1}</span>
            ${taxonomyTrail ? `<span class="q-trail">${taxonomyTrail}</span>` : ''}
          </div>
          <div class="q-badges">
            <span class="meta-pill" style="color:${statusMeta.color};background:${statusMeta.bg}">${statusMeta.en}</span>
            <span class="meta-pill pill-diff">${escapeHtml(entry.difficulty)}</span>
            ${mistakeMeta ? `<span class="meta-pill pill-cat">${escapeHtml(mistakeMeta.en)}</span>` : ''}
            ${starBadge}
          </div>
        </header>
        ${passageHtml}
        <div class="q-stem">
          ${this.renderBilingualText(entry.textEn, entry.textHi, ctx.lang)}
          ${this.renderSupplementalBlocks(entry.contentBlocks, [entry.textEn, entry.textHi], imageMap, stemImgHtml ? entry.imageUrl : null)}
          ${stemImgHtml}
        </div>
        ${optionsHtml}
        ${comparisonHtml}
        ${explanationHtml}
        ${noteHtml}
        ${historyHtml}
      </article>`;
  }

  private buildWatermarkHtml(cfg: NotebookConfig, primaryColor: string): string {
    const text = cfg.watermarkText?.trim();
    if (!text || cfg.watermarkPlacement === 'NONE' || cfg.watermarkPlacement === 'FOOTER' || cfg.watermarkOpacity <= 0) {
      return '';
    }
    const safeText = escapeHtml(text);
    const opacity = Math.min(0.45, cfg.watermarkOpacity);
    const size = Math.min(cfg.watermarkSize, Math.max(12, Math.floor(900 / text.length)));
    const angle = Math.min(60, Math.max(-60, cfg.watermarkAngle));

    if (cfg.watermarkPlacement === 'TILED') {
      const tiles = Array.from({ length: 6 })
        .map(
          () =>
            `<span style="transform:rotate(${angle}deg);font-size:min(2.4vw, ${Math.min(Math.round(size * 0.68), Math.floor(420 / text.length))}px);color:${primaryColor};opacity:${opacity};">${safeText}</span>`,
        )
        .join('');
      return `<div class="wm-tiled">${tiles}</div>`;
    }

    return `<div class="wm-center"><span style="transform:rotate(${angle}deg);font-size:min(6vw, ${size}px);color:${primaryColor};opacity:${opacity};">${safeText}</span></div>`;
  }

  private buildRunningTemplates(ctx: ExportContext): { headerTemplate: string; footerTemplate: string } {
    const primary = sanitizeHexColor(ctx.cfg.primaryColor, '#171A21');
    const accent = sanitizeHexColor(ctx.cfg.accentColor, '#D97706');
    const headerTitle = ctx.lang === 'HI' && ctx.cfg.headerTextHi ? ctx.cfg.headerTextHi : ctx.cfg.headerTextEn;
    const footerWatermark =
      ctx.cfg.watermarkPlacement === 'FOOTER' && ctx.cfg.watermarkText?.trim()
        ? ` &middot; ${escapeHtml(ctx.cfg.watermarkText.trim())}`
        : '';

    const headerTemplate = `
      <div style="width:100%;font-family:'Noto Sans','Liberation Sans','DejaVu Sans',sans-serif;font-size:8.5px;color:#475569;padding:0 14mm 4px 14mm;border-bottom:1px solid ${primary}22;display:flex;justify-content:space-between;align-items:center;-webkit-print-color-adjust:exact;">
        <span style="font-weight:700;color:${primary};"><span style="color:${accent};">&#9632;</span> ${escapeHtml(ctx.cfg.brandName)} &middot; ${escapeHtml(headerTitle)}</span>
        <span>${escapeHtml(ctx.scopeLabel)}</span>
      </div>`;

    const footerTemplate = `
      <div style="width:100%;font-family:'Noto Sans','Liberation Sans','DejaVu Sans',sans-serif;font-size:8px;color:#64748B;padding:4px 14mm 0 14mm;border-top:1px solid #E2E8F0;display:flex;justify-content:space-between;align-items:center;-webkit-print-color-adjust:exact;">
        <span>${escapeHtml(ctx.cfg.footerText)}${footerWatermark} &middot; <strong style="color:${primary};">${escapeHtml(ctx.cfg.websiteUrl)}</strong></span>
        <span>Page <span class="pageNumber"></span> / <span class="totalPages"></span></span>
      </div>`;

    return { headerTemplate, footerTemplate };
  }

  private buildHtmlDocument(ctx: ExportContext, imageMap: Map<string, string | null>): string {
    const primary = sanitizeHexColor(ctx.cfg.primaryColor, '#171A21');
    const accent = sanitizeHexColor(ctx.cfg.accentColor, '#D97706');
    const katexCss = getKatexCssWithFileFonts();
    const logoSrc = ctx.cfg.logoUrl ? imageMap.get(ctx.cfg.logoUrl) ?? null : null;
    const isMinimal = ctx.template === 'MINIMAL';
    const isClassic = ctx.template === 'CLASSIC';

    const coverHtml = ctx.includeCoverPage
      ? `
      <section class="cover-page">
        <div class="cover-band" style="background:linear-gradient(135deg, ${primary} 0%, ${accent} 100%);"></div>
        <div class="cover-top">
          ${logoSrc ? `<img class="cover-logo" src="${escapeHtml(logoSrc)}" alt="${escapeHtml(ctx.cfg.brandName)} logo"/>` : `<div class="cover-monogram" style="background:${primary};">${escapeHtml(ctx.cfg.brandName.slice(0, 2).toUpperCase())}</div>`}
          <div class="cover-brand">${escapeHtml(ctx.cfg.brandName)}</div>
          <div class="cover-pill">Mistakes Revision Notebook</div>
        </div>
        <div class="cover-main">
          <h1>${escapeHtml(ctx.titleEn)}</h1>
          ${ctx.titleHi && ctx.lang !== 'EN' ? `<h2 class="lang-hi">${escapeHtml(ctx.titleHi)}</h2>` : ''}
          <p class="cover-sub">${escapeHtml(ctx.cfg.coverSubtitleEn)}</p>
          ${ctx.cfg.coverSubtitleHi && ctx.lang !== 'EN' ? `<p class="cover-sub lang-hi">${escapeHtml(ctx.cfg.coverSubtitleHi)}</p>` : ''}
        </div>
        <div class="cover-meta-grid">
          ${ctx.studentName ? `<div class="meta-tile"><span>Prepared For</span><strong>${escapeHtml(ctx.studentName)}</strong></div>` : ''}
          <div class="meta-tile"><span>Scope</span><strong>${escapeHtml(ctx.scopeLabel)}</strong></div>
          <div class="meta-tile"><span>Questions</span><strong>${ctx.entries.length}${ctx.totalMatchingEntries > ctx.entries.length ? ` of ${ctx.totalMatchingEntries}` : ''}</strong></div>
          <div class="meta-tile"><span>Chapters</span><strong>${ctx.chapters.length}</strong></div>
          <div class="meta-tile"><span>Generated</span><strong>${escapeHtml(ctx.generatedDateLabel)}</strong></div>
          <div class="meta-tile"><span>Template</span><strong>${escapeHtml(ctx.template)}</strong></div>
        </div>
        <div class="cover-footer">
          <div>${escapeHtml(ctx.cfg.footerText)}</div>
          <div class="cover-url">${escapeHtml(ctx.cfg.websiteUrl)}</div>
        </div>
      </section>`
      : '';

    const tocHtml = ctx.includeToc
      ? `
      <section class="toc-page">
        <div class="section-kicker">Table of Contents</div>
        <h2 class="toc-heading">Chapters Included in This Edition</h2>
        <table class="toc-table">
          <thead><tr><th>#</th><th>Chapter</th><th>Questions</th><th>Est. Pages</th></tr></thead>
          <tbody>
            ${ctx.chapters
              .map(
                (c, i) =>
                  `<tr><td>${i + 1}</td><td><strong>${escapeHtml(c.titleEn)}</strong>${c.titleHi && ctx.lang !== 'EN' ? `<div class="toc-hi lang-hi">${escapeHtml(c.titleHi)}</div>` : ''}</td><td>${c.entries.length}</td><td>~${c.estimatedPages}</td></tr>`,
              )
              .join('')}
          </tbody>
        </table>
      </section>`
      : '';

    let runningIndex = 0;
    const chaptersHtml = ctx.chapters
      .map((chap, chapIdx) => {
        const cards = chap.entries
          .map((e) => {
            const card = this.renderEntryCardHtml(ctx, e, runningIndex, imageMap);
            runningIndex += 1;
            return card;
          })
          .join('');
        return `
        <section class="chapter-section">
          <div class="chapter-header">
            <div class="chapter-idx">Chapter ${chapIdx + 1}</div>
            <div>
              <h2>${escapeHtml(ctx.lang === 'HI' ? chap.titleHi || chap.titleEn : chap.titleEn)}</h2>
              ${chap.titleHi && chap.titleHi !== chap.titleEn && ctx.lang === 'BILINGUAL' ? `<div class="chapter-hi lang-hi">${escapeHtml(chap.titleHi)}</div>` : ''}
            </div>
            <div class="chapter-count">${chap.entries.length} Qs</div>
          </div>
          ${cards}
        </section>`;
      })
      .join('');

    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>${escapeHtml(ctx.titleEn)}</title>
<style>
${katexCss}
:root {
  --primary: ${primary};
  --accent: ${accent};
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  font-family: ${isClassic ? "'Liberation Serif','DejaVu Serif','Gargi','Kalimati','Sarai',Georgia,serif" : "'Noto Sans','Noto Sans Devanagari','Lohit Devanagari','Gargi','Kalimati','Sarai','Liberation Sans','DejaVu Sans',system-ui,sans-serif"};
  font-size: ${isMinimal ? '10.5px' : '11.2px'};
  line-height: 1.52;
  color: #0F172A;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.lang-hi {
  font-family: 'Noto Sans Devanagari','Lohit Devanagari','Gargi','Kalimati','Sarai','Noto Sans','DejaVu Sans',sans-serif;
}
.lang-tag {
  display: inline-block;
  font-size: 8.5px;
  font-weight: 700;
  color: var(--primary);
  background: #E2E8F0;
  border-radius: 3px;
  padding: 0 4px;
  margin-right: 5px;
  vertical-align: middle;
}
.wm-center, .wm-tiled {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 2;
  mix-blend-mode: multiply;
}
.wm-center {
  display: flex;
  align-items: center;
  justify-content: center;
}
.wm-center span, .wm-tiled span {
  font-weight: 800;
  letter-spacing: 0.08em;
  white-space: nowrap;
  user-select: none;
}
.wm-tiled {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  grid-template-rows: repeat(3, 1fr);
  place-items: center;
}
.content-root {
  position: relative;
  z-index: 1;
}
.cover-page {
  page-break-after: always;
  min-height: 245mm;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 10mm 8mm;
  border: ${isClassic ? `3px double ${primary}` : `1px solid #E2E8F0`};
  border-radius: ${isMinimal ? '2px' : '12px'};
  background: #FFFFFF;
}
.cover-band {
  height: 10px;
  border-radius: 6px;
  margin-bottom: 18px;
}
.cover-top {
  display: flex;
  align-items: center;
  gap: 12px;
}
.cover-logo {
  height: 44px;
  max-width: 140px;
  object-fit: contain;
}
.cover-monogram {
  width: 42px;
  height: 42px;
  border-radius: 10px;
  color: #FFFFFF;
  font-weight: 800;
  font-size: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.cover-brand {
  font-size: 20px;
  font-weight: 800;
  color: var(--primary);
}
.cover-pill {
  margin-left: auto;
  font-size: 10px;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 999px;
  background: ${accent}20;
  color: ${primary};
  border: 1px solid ${accent};
}
.cover-main {
  margin: 28px 0;
}
.cover-main h1 {
  font-size: 28px;
  line-height: 1.2;
  color: var(--primary);
  margin: 0 0 8px 0;
}
.cover-main h2 {
  font-size: 18px;
  font-weight: 600;
  color: #334155;
  margin: 0 0 14px 0;
}
.cover-sub {
  font-size: 12.5px;
  color: #475569;
  margin: 4px 0;
}
.cover-meta-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  margin: 18px 0;
}
.meta-tile {
  border: 1px solid #E2E8F0;
  border-left: 3px solid var(--accent);
  border-radius: 6px;
  padding: 9px 11px;
  background: #F8FAFC;
}
.meta-tile span {
  display: block;
  font-size: 9px;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #64748B;
}
.meta-tile strong {
  display: block;
  font-size: 12px;
  color: #0F172A;
  margin-top: 2px;
}
.cover-footer {
  border-top: 1px solid #E2E8F0;
  padding-top: 12px;
  display: flex;
  justify-content: space-between;
  font-size: 10.5px;
  color: #475569;
}
.cover-url {
  font-weight: 700;
  color: var(--primary);
}
.toc-page {
  page-break-after: always;
}
.section-kicker {
  font-size: 9.5px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  font-weight: 700;
  color: var(--accent);
}
.toc-heading {
  margin: 4px 0 14px 0;
  font-size: 18px;
  color: var(--primary);
}
.toc-table {
  width: 100%;
  border-collapse: collapse;
}
.toc-table th, .toc-table td {
  padding: 8px 10px;
  border-bottom: 1px solid #E2E8F0;
  text-align: left;
  font-size: 10.5px;
}
.toc-table th {
  background: #F8FAFC;
  color: var(--primary);
  font-weight: 700;
}
.toc-hi {
  font-size: 9.5px;
  color: #475569;
}
.chapter-section {
  margin-bottom: 18px;
}
.chapter-section + .chapter-section {
  break-before: page;
}
.chapter-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  margin: 8px 0 12px 0;
  background: ${isMinimal ? '#F8FAFC' : `${primary}0D`};
  border-left: 4px solid var(--primary);
  border-radius: ${isMinimal ? '2px' : '8px'};
  break-after: avoid;
}
.chapter-idx {
  font-size: 9.5px;
  font-weight: 800;
  text-transform: uppercase;
  color: #FFFFFF;
  background: var(--primary);
  padding: 3px 8px;
  border-radius: 999px;
}
.chapter-header h2 {
  margin: 0;
  font-size: 14px;
  color: var(--primary);
}
.chapter-hi {
  font-size: 10px;
  color: #475569;
}
.chapter-count {
  margin-left: auto;
  font-size: 10px;
  font-weight: 700;
  color: var(--accent);
}
.q-card {
  border: ${isClassic ? `1.5px solid #CBD5E1` : `1px solid #E2E8F0`};
  border-left: ${isMinimal ? `2px solid var(--primary)` : `4px solid var(--accent)`};
  border-radius: ${isMinimal ? '2px' : '8px'};
  padding: ${isMinimal ? '8px 10px' : '11px 13px'};
  margin-bottom: 12px;
  background: #FFFFFF;
}
.q-card.is-highlighted {
  background: #FFFBEB;
  border-color: #F59E0B;
}
.q-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 7px;
  border-bottom: 1px solid #F1F5F9;
  padding-bottom: 5px;
}
.q-num-wrap {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.q-num {
  font-weight: 800;
  font-size: 11px;
  color: #FFFFFF;
  background: var(--primary);
  padding: 2px 7px;
  border-radius: 4px;
}
.q-trail {
  font-size: 9.5px;
  color: #64748B;
}
.q-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.meta-pill {
  font-size: 8.5px;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 999px;
}
.pill-diff { background: #F1F5F9; color: #334155; }
.pill-cat { background: #EDE9FE; color: #5B21B6; }
.pill-bookmark { background: #FEF3C7; color: #92400E; }
.passage-box {
  background: #F8FAFC;
  border-left: 3px solid #94A3B8;
  padding: 7px 10px;
  margin-bottom: 8px;
  font-size: 10px;
}
.passage-title { font-weight: 700; margin-bottom: 3px; color: #334155; }
.q-stem { margin-bottom: 8px; font-weight: 500; }
.stem-text.lang-hi { margin-top: 4px; color: #1E293B; }
.diagram { margin: 6px 0; text-align: center; }
.diagram img { max-width: 85%; max-height: 170px; object-fit: contain; border-radius: 4px; }
.diagram figcaption { font-size: 9px; color: #64748B; margin-top: 2px; }
.data-table { width: 100%; border-collapse: collapse; margin: 6px 0; font-size: 9.8px; }
.data-table th, .data-table td { border: 1px solid #CBD5E1; padding: 4px 6px; text-align: left; }
.data-table th { background: #F1F5F9; }
.code-block { background: #0F172A; color: #F8FAFC; padding: 7px 9px; border-radius: 4px; font-family: 'JetBrains Mono','DejaVu Sans Mono',monospace; font-size: 9.5px; white-space: pre-wrap; }
.options-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  margin-bottom: 8px;
}
.option-item {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  border: 1px solid #E2E8F0;
  border-radius: 5px;
  padding: 5px 7px;
  background: #FFFFFF;
}
.option-item.opt-correct { border-color: #10B981; background: #ECFDF5; }
.option-item.opt-wrong { border-color: #EF4444; background: #FEF2F2; }
.opt-label {
  font-weight: 800;
  font-size: 9.5px;
  min-width: 18px;
  height: 18px;
  border-radius: 4px;
  background: #F1F5F9;
  color: #0F172A;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.opt-correct .opt-label { background: #10B981; color: #FFFFFF; }
.opt-wrong .opt-label { background: #EF4444; color: #FFFFFF; }
.opt-body { font-size: 10.2px; flex: 1; }
.opt-img { max-height: 75px; max-width: 100%; margin-top: 3px; }
.answer-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 7px;
  font-size: 9.5px;
}
.ans-chip {
  padding: 3px 8px;
  border-radius: 5px;
  border: 1px solid #E2E8F0;
}
.ans-wrong { background: #FEF2F2; border-color: #FECACA; color: #991B1B; }
.ans-right { background: #ECFDF5; border-color: #A7F3D0; color: #065F46; }
.ans-meta { background: #F8FAFC; color: #475569; }
.explanation-box, .notes-box {
  border-radius: 6px;
  padding: 7px 9px;
  margin-top: 6px;
  font-size: 10px;
}
.explanation-box { background: #F8FAFC; border: 1px solid #E2E8F0; }
.notes-box { background: #FFFBEB; border: 1px solid #FDE68A; }
.box-title {
  font-size: 9px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--primary);
  margin-bottom: 3px;
}
.sol-subbox { margin-top: 5px; padding-top: 4px; border-top: 1px dashed #CBD5E1; }
.sol-subhead { font-weight: 700; font-size: 9.5px; color: var(--primary); margin-bottom: 2px; }
.sol-shortcut { background: #FEF3C7; padding: 4px 6px; border-radius: 4px; border-top: none; }
.formula-list, .step-list, .why-list { margin: 2px 0 2px 16px; padding: 0; }
.tags-row { margin-top: 4px; display: flex; flex-wrap: wrap; gap: 4px; }
.tag-pill { font-size: 8.5px; background: #FEF3C7; color: #92400E; padding: 1px 6px; border-radius: 999px; font-weight: 600; }
.occ-row { margin-top: 6px; display: flex; flex-wrap: wrap; align-items: center; gap: 4px; font-size: 8.8px; }
.occ-label { font-weight: 700; color: #64748B; }
.occ-chip { padding: 1px 6px; border-radius: 4px; }
.occ-bad { background: #FEE2E2; color: #991B1B; }
.occ-ok { background: #D1FAE5; color: #065F46; }
</style>
</head>
<body>
${this.buildWatermarkHtml(ctx.cfg, primary)}
<main class="content-root">
  ${coverHtml}
  ${tocHtml}
  ${chaptersHtml}
</main>
</body>
</html>`;
  }

  /** Drives Headless Chromium directly over `--remote-debugging-pipe` with zero external WebSocket dependencies. */
  private async renderHtmlToPdfWithChromium(
    executablePath: string,
    html: string,
    headerTemplate: string,
    footerTemplate: string,
  ): Promise<Buffer> {
    const tmpDir = await mkdtemp(join(tmpdir(), 'tw-notebook-pdf-'));
    const htmlPath = join(tmpDir, 'notebook.html');
    let proc: ReturnType<typeof spawn> | null = null;
    let hardTimeout: NodeJS.Timeout | undefined;
    try {
      await writeFile(htmlPath, html, 'utf8');

      proc = spawn(
        executablePath,
        [
          '--headless=new',
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-gpu',
          '--disable-dev-shm-usage',
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-extensions',
          '--disable-background-networking',
          '--remote-debugging-pipe',
          `--user-data-dir=${tmpDir}`,
          'about:blank',
        ],
        { stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'] },
      );
      proc.stdout?.resume();
      proc.stderr?.resume();

      const pipeIn = proc.stdio[3] as NodeJS.WritableStream | null;
      const pipeOut = proc.stdio[4] as NodeJS.ReadableStream | null;
      if (!pipeIn || !pipeOut) {
        throw new Error('Chromium debugging pipe unavailable');
      }

      let buf = Buffer.alloc(0);
      let seq = 1;
      const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
      const eventListeners = new Map<string, Array<() => void>>();
      const allowedHtmlFileUrl = pathToFileURL(resolve(htmlPath)).href;
      const katexFontsDir = getKatexFontsDir();
      const allowedKatexPrefix = katexFontsDir ? pathToFileURL(katexFontsDir + '/').href : null;
      let activeSessionId: string | undefined;

      const failAll = (err: Error) => {
        for (const p of pending.values()) p.reject(err);
        pending.clear();
      };

      pipeOut.on('data', (chunk: Buffer) => {
        buf = Buffer.concat([buf, chunk]);
        let idx: number;
        while ((idx = buf.indexOf(0)) !== -1) {
          const raw = buf.subarray(0, idx).toString('utf8');
          buf = buf.subarray(idx + 1);
          if (!raw) continue;
          try {
            const msg = JSON.parse(raw) as {
              id?: number;
              method?: string;
              result?: unknown;
              error?: { message?: string };
            };
            if (msg.id && pending.has(msg.id)) {
              const p = pending.get(msg.id)!;
              pending.delete(msg.id);
              if (msg.error) p.reject(new Error(msg.error.message ?? 'CDP error'));
              else p.resolve(msg.result);
            } else if (msg.method === 'Fetch.requestPaused' && activeSessionId) {
              const params = (msg as unknown as { params?: { requestId?: string; request?: { url?: string } } }).params;
              const requestId = params?.requestId;
              const reqUrl = params?.request?.url ?? '';
              const allowed =
                reqUrl === allowedHtmlFileUrl ||
                reqUrl.startsWith('data:') ||
                reqUrl === 'about:blank' ||
                (allowedKatexPrefix !== null && reqUrl.startsWith(allowedKatexPrefix));
              if (requestId) {
                const replyId = seq++;
                const reply = JSON.stringify({
                  id: replyId,
                  method: allowed ? 'Fetch.continueRequest' : 'Fetch.failRequest',
                  params: allowed ? { requestId } : { requestId, errorReason: 'BlockedByClient' },
                  sessionId: activeSessionId,
                });
                pipeIn.write(`${reply}\0`);
              }
            } else if (msg.method && eventListeners.has(msg.method)) {
              const list = eventListeners.get(msg.method)!;
              eventListeners.delete(msg.method);
              for (const fn of list) fn();
            }
          } catch {
            // ignore partial/malformed frame
          }
        }
      });

      proc.on('error', (err) => failAll(err));
      proc.on('exit', (code) => {
        if (pending.size > 0) failAll(new Error(`Chromium exited early (${code ?? 'null'})`));
      });

      const send = <T = Record<string, unknown>>(
        method: string,
        params: Record<string, unknown> = {},
        sessionId?: string,
      ): Promise<T> => {
        const id = seq++;
        const payload = JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) });
        return new Promise<T>((resolve, reject) => {
          pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
          pipeIn.write(`${payload}\0`);
        });
      };

      const waitEvent = (method: string, timeoutMs = 8000): Promise<void> =>
        new Promise((resolve) => {
          const timer = setTimeout(() => {
            eventListeners.delete(method);
            resolve();
          }, timeoutMs);
          const list = eventListeners.get(method) ?? [];
          list.push(() => {
            clearTimeout(timer);
            resolve();
          });
          eventListeners.set(method, list);
        });

      hardTimeout = setTimeout(() => {
        failAll(new Error('Chromium PDF generation timed out'));
        proc?.kill('SIGKILL');
      }, 30_000);

      const { targetId } = await send<{ targetId: string }>('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await send<{ sessionId: string }>('Target.attachToTarget', {
        targetId,
        flatten: true,
      });
      activeSessionId = sessionId;
      await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, sessionId);
      await send('Page.enable', {}, sessionId);
      const loadDone = waitEvent('Page.loadEventFired', 10_000);
      await send('Page.navigate', { url: `file://${htmlPath}` }, sessionId);
      await loadDone;
      await send(
        'Runtime.evaluate',
        {
          expression: `Promise.all([
            document.fonts?.ready ?? Promise.resolve(),
            ...Array.from(document.images || []).map(img =>
              img.complete ? Promise.resolve() : new Promise(r => { img.onload = r; img.onerror = r; setTimeout(r, 1500); })
            )
          ]).then(() => true)`,
          awaitPromise: true,
        },
        sessionId,
      );
      const pdfRes = await send<{ data: string }>(
        'Page.printToPDF',
        {
          paperWidth: 8.27,
          paperHeight: 11.69,
          printBackground: true,
          displayHeaderFooter: true,
          headerTemplate,
          footerTemplate,
          marginTop: 0.72,
          marginBottom: 0.72,
          marginLeft: 0.5,
          marginRight: 0.5,
        },
        sessionId,
      );
      return Buffer.from(pdfRes.data, 'base64');
    } finally {
      if (hardTimeout) clearTimeout(hardTimeout);
      if (proc) {
        try {
          proc.kill('SIGKILL');
        } catch {
          // already exited
        }
      }
      await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /** Pure-JS PDFKit fallback renderer used when Chromium is unavailable or fails to launch. */
  async renderWithPdfKit(
    ctx: ExportContext,
    imageMap?: Map<string, string | null>,
  ): Promise<Buffer> {
    const resolvedImages = imageMap ?? (await this.preloadImages(ctx));
    const bodyTtf = firstReadable(TTF_BODY_CANDIDATES);
    const boldTtf = firstReadable(TTF_BOLD_CANDIDATES);
    let unicodeReady = false;
    let bodyFontBuf: Buffer | null = null;
    let boldFontBuf: Buffer | null = null;
    if (bodyTtf && boldTtf) {
      try {
        bodyFontBuf = readFileSync(bodyTtf);
        boldFontBuf = readFileSync(boldTtf);
        unicodeReady = true;
      } catch {
        unicodeReady = false;
      }
    }
    const fontRegular = unicodeReady ? 'BodyRegular' : 'Helvetica';
    const fontBold = unicodeReady ? 'BodyBold' : 'Helvetica-Bold';
    const fmt = (text: string) => formatMathTextForPdfKit(text, unicodeReady);

    const primary = sanitizeHexColor(ctx.cfg.primaryColor, '#171A21');
    const accent = sanitizeHexColor(ctx.cfg.accentColor, '#D97706');

    const PDFDocument = await loadPdfDocumentCtor();
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 54, bottom: 54, left: 44, right: 44 },
      bufferPages: true,
      info: {
        Title: ctx.titleEn,
        Author: ctx.cfg.brandName,
        Creator: `${ctx.cfg.brandName} Mistakes Notebook`,
      },
    });

    if (unicodeReady && bodyFontBuf && boldFontBuf) {
      doc.registerFont('BodyRegular', bodyFontBuf);
      doc.registerFont('BodyBold', boldFontBuf);
    }
    const hindiFont = firstReadable(TTF_HINDI_CANDIDATES);
    if (hindiFont) doc.registerFont('NotebookHindi', readFileSync(hindiFont));
    const textFont = (text: string, fallback = fontRegular) =>
      hindiFont && /[\u0900-\u097F]/u.test(text) ? 'NotebookHindi' : fallback;

    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const donePromise = new Promise<Buffer>((resolve, reject) => {
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
    });

    if (ctx.includeCoverPage) {
      doc.rect(44, 54, doc.page.width - 88, 10).fill(primary);
      doc.rect(44, 64, doc.page.width - 88, 4).fill(accent);
      doc.moveDown(2.2);

      const logoData = ctx.cfg.logoUrl ? resolvedImages.get(ctx.cfg.logoUrl) : null;
      if (logoData && /^data:image\/(png|jpeg|jpg);base64,/i.test(logoData)) {
        try {
          const buf = Buffer.from(logoData.split(',')[1], 'base64');
          doc.image(buf, 44, 84, { fit: [120, 44] });
          doc.moveDown(3);
        } catch {
          // ignore unrenderable logo
        }
      }

      doc.fillColor(primary).font(fontBold).fontSize(13).text(fmt(ctx.cfg.brandName));
      doc.moveDown(0.8);
      doc.fillColor(primary).font(fontBold).fontSize(22).text(fmt(ctx.titleEn));
      doc.moveDown(0.4);
      doc.fillColor('#475569').font(fontRegular).fontSize(11).text(fmt(ctx.cfg.coverSubtitleEn));
      doc.moveDown(1.5);

      const metaRows: Array<[string, string]> = [
        ...(ctx.studentName ? [['Prepared For', ctx.studentName] as [string, string]] : []),
        ['Scope', ctx.scopeLabel],
        ['Questions Included', String(ctx.entries.length)],
        ['Chapters', String(ctx.chapters.length)],
        ['Generated', ctx.generatedDateLabel],
        ['Website', ctx.cfg.websiteUrl],
      ];
      for (const [k, v] of metaRows) {
        doc.font(fontBold).fontSize(10).fillColor(primary).text(`${k}: `, { continued: true });
        doc.font(fontRegular).fillColor('#1E293B').text(fmt(v));
        doc.moveDown(0.25);
      }

      doc.moveDown(2);
      doc.font(fontRegular).fontSize(9.5).fillColor('#64748B').text(fmt(ctx.cfg.footerText));
      doc.addPage();
    }

    if (ctx.includeToc) {
      doc.font(fontBold).fontSize(16).fillColor(primary).text('Table of Contents');
      doc.moveDown(0.6);
      for (let i = 0; i < ctx.chapters.length; i += 1) {
        const ch = ctx.chapters[i];
        const tocTitle = ctx.lang === 'HI' ? ch.titleHi || ch.titleEn : ch.titleEn;
        doc
          .font(textFont(tocTitle, fontBold))
          .fontSize(10.5)
          .fillColor('#0F172A')
          .text(`${i + 1}. ${fmt(tocTitle)}`, { continued: true });
        doc
          .font(fontRegular)
          .fillColor('#64748B')
          .text(`  (${ch.entries.length} questions, ~${ch.estimatedPages} pages)`);
        doc.moveDown(0.3);
      }
      doc.addPage();
    }

    let qIdx = 0;
    for (let cIdx = 0; cIdx < ctx.chapters.length; cIdx += 1) {
      const chap = ctx.chapters[cIdx];
      if (cIdx > 0) doc.addPage();
      const chapterTitle = ctx.lang === 'HI' ? chap.titleHi || chap.titleEn : chap.titleEn;
      doc.font(textFont(chapterTitle, fontBold)).fontSize(13).fillColor(primary).text(`Chapter ${cIdx + 1}: ${fmt(chapterTitle)}`);
      doc.moveTo(44, doc.y + 2).lineTo(doc.page.width - 44, doc.y + 2).strokeColor(accent).lineWidth(1.5).stroke();
      doc.moveDown(0.7);

      for (const entry of chap.entries) {
        qIdx += 1;
        if (doc.y > doc.page.height - 170) doc.addPage();

        const headerBadge = `Q${qIdx} [${entry.status}] · ${entry.difficulty} · Wrong ${entry.wrongCount}x`;
        doc.font(fontBold).fontSize(10.5).fillColor(primary).text(headerBadge);
        doc.moveDown(0.2);

        for (const { text } of this.localizedLines(entry.textEn, entry.textHi, ctx.lang)) {
          doc.font(textFont(text)).fontSize(10).fillColor('#0F172A').text(fmt(text));
        }
        doc.moveDown(0.3);

        for (const opt of entry.options) {
          const lines = this.localizedLines(opt.textEn, opt.textHi, ctx.lang);
          for (const [index, { text }] of lines.entries()) {
            doc.font(textFont(text)).fontSize(9.5).fillColor('#334155').text(`${index === 0 ? `  (${opt.label}) ` : '      '}${fmt(text)}`);
          }
        }
        doc.moveDown(0.25);

        const yours =
          entry.type === 'NUMERIC'
            ? entry.lastNumericValue ?? 'N/A'
            : entry.lastSelectedLabels.join(', ') || 'None';
        const correct =
          entry.type === 'NUMERIC'
            ? entry.correctNumeric ?? 'See solution'
            : entry.correctLabels?.join(', ') || 'See solution';
        doc
          .font(fontBold)
          .fontSize(9.2)
          .fillColor('#991B1B')
          .text(`Your Answer: ${yours}`, { continued: true });
        doc.fillColor('#065F46').text(`   |   Correct Answer: ${correct}`);

        if (ctx.includeExplanations) {
          const lines = this.localizedLines(entry.solutionEn || entry.solutionDetails?.conceptAndFormula?.summary, entry.solutionHi, ctx.lang);
          if (lines.length) {
            doc.moveDown(0.2);
            doc.font(fontBold).fontSize(9).fillColor(primary).text('Explanation');
            for (const { text } of lines) doc.font(textFont(text)).fillColor('#334155').text(fmt(text));
          }
        }

        if (ctx.includePersonalNotes && entry.personalNote?.trim()) {
          doc.moveDown(0.2);
          doc.font(fontBold).fontSize(9).fillColor('#92400E').text('Note: ', { continued: true });
          doc.font(textFont(entry.personalNote)).fillColor('#78350F').text(fmt(entry.personalNote));
        }

        if (entry.tags.length && ctx.includePersonalNotes) {
          doc.font(fontRegular).fontSize(8.5).fillColor('#64748B').text(`Tags: ${entry.tags.map((t) => `#${t}`).join(' ')}`);
        }

        doc.moveDown(0.6);
        doc.moveTo(44, doc.y).lineTo(doc.page.width - 44, doc.y).strokeColor('#E2E8F0').lineWidth(0.5).stroke();
        doc.moveDown(0.5);
      }
    }

    const range = doc.bufferedPageRange();
    const wmText = ctx.cfg.watermarkText?.trim();
    const showWm = Boolean(
      wmText &&
        ctx.cfg.watermarkPlacement !== 'NONE' &&
        ctx.cfg.watermarkPlacement !== 'FOOTER' &&
        ctx.cfg.watermarkOpacity > 0,
    );

    for (let i = range.start; i < range.start + range.count; i += 1) {
      doc.switchToPage(i);
      const savedBottomMargin = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;

      if (showWm && wmText) {
        doc.save();
        doc.opacity(Math.min(0.45, ctx.cfg.watermarkOpacity));
        doc.fillColor(primary).font(fontBold).fontSize(Math.min(48, ctx.cfg.watermarkSize, Math.floor(650 / wmText.length)));
        if (ctx.cfg.watermarkPlacement === 'TILED') {
          doc.fontSize(Math.min(26, Math.round(ctx.cfg.watermarkSize * 0.65), Math.floor(350 / wmText.length)));
          for (const rowY of [doc.page.height * 0.25, doc.page.height * 0.52, doc.page.height * 0.78]) {
            for (const colX of [doc.page.width * 0.28, doc.page.width * 0.72]) {
              doc.save();
              doc.rotate(ctx.cfg.watermarkAngle, { origin: [colX, rowY] });
              doc.text(fmt(wmText), colX - 110, rowY - 10, { width: 220, align: 'center', lineBreak: false });
              doc.restore();
            }
          }
        } else {
          const cx = doc.page.width / 2;
          const cy = doc.page.height / 2;
          doc.rotate(ctx.cfg.watermarkAngle, { origin: [cx, cy] });
          doc.text(fmt(wmText), cx - 180, cy - 16, { width: 360, align: 'center', lineBreak: false });
        }
        doc.restore();
      }

      doc.save();
      doc.fillColor('#64748B').font(fontRegular).fontSize(8);
      doc.text(fmt(ctx.cfg.headerTextEn), 44, 24, { width: doc.page.width - 88, align: 'left', lineBreak: false });
      const footerLeft = [ctx.cfg.footerText, ctx.cfg.websiteUrl, ctx.cfg.watermarkPlacement === 'FOOTER' ? wmText : null]
        .filter(Boolean).map((value) => fmt(value!)).join(' · ');
      doc.text(footerLeft, 44, doc.page.height - 28, { width: doc.page.width - 170, align: 'left', lineBreak: false });
      doc.text(`Page ${i + 1} of ${range.count}`, doc.page.width - 124, doc.page.height - 28, {
        width: 80,
        align: 'right',
        lineBreak: false,
      });
      doc.restore();
      doc.page.margins.bottom = savedBottomMargin;
    }

    doc.end();
    return donePromise;
  }
}
