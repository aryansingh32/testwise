import {
  CONFIG_REGISTRY,
  NOTEBOOK_PDF_TEMPLATES,
  NOTEBOOK_WATERMARK_PLACEMENTS,
  type ConfigValue,
  type NotebookPdfTemplate,
  type NotebookWatermarkPlacement,
} from '@testwise/shared';
import { BookOpen, FileText, Image as ImageIcon, Palette, Shield, Sparkles } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Badge, cx, DraftNumberInput, Field, Input, Select, Toggle } from './ui';
import { resolveMediaUrl } from '../lib/api';

export type NotebookConfigValue = ConfigValue<'notebook.config'>;

const TEMPLATE_LABELS: Record<NotebookPdfTemplate, { label: string; desc: string }> = {
  ACADEMIC: { label: 'Academic', desc: 'Bold header banner, structured metadata & exam badges' },
  MINIMAL: { label: 'Minimal', desc: 'Clean editorial margin line with distraction-free layout' },
  CLASSIC: { label: 'Classic', desc: 'Framed cover border with traditional centred masthead' },
};

const WATERMARK_LABELS: Record<NotebookWatermarkPlacement, string> = {
  DIAGONAL_CENTER: 'Diagonal Centre',
  TILED: 'Tiled Grid',
  FOOTER: 'Footer Band',
  NONE: 'None (Hidden)',
};

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

function safeHex(raw: string | null | undefined, fallback: string): string {
  return raw && HEX_RE.test(raw.trim()) ? raw.trim() : fallback;
}

function normalizeNotebookConfig(
  raw: Record<string, unknown>,
  defaults: NotebookConfigValue,
): NotebookConfigValue {
  const merged = { ...defaults, ...raw } as NotebookConfigValue;
  return {
    ...merged,
    enabled: Boolean(merged.enabled),
    pdfExportEnabled: Boolean(merged.pdfExportEnabled),
    maxExportQuestions: Number.isFinite(Number(merged.maxExportQuestions))
      ? Math.trunc(Number(merged.maxExportQuestions))
      : defaults.maxExportQuestions,
    allowCustomSections: Boolean(merged.allowCustomSections),
    allowPersonalNotes: Boolean(merged.allowPersonalNotes),
    allowManualSave: Boolean(merged.allowManualSave),
    brandName: String(merged.brandName ?? defaults.brandName),
    logoUrl: merged.logoUrl ? String(merged.logoUrl) : null,
    websiteUrl: String(merged.websiteUrl ?? defaults.websiteUrl),
    primaryColor: String(merged.primaryColor ?? defaults.primaryColor),
    accentColor: String(merged.accentColor ?? defaults.accentColor),
    headerTextEn: String(merged.headerTextEn ?? defaults.headerTextEn),
    headerTextHi: String(merged.headerTextHi ?? defaults.headerTextHi),
    footerText: String(merged.footerText ?? defaults.footerText),
    coverSubtitleEn: String(merged.coverSubtitleEn ?? defaults.coverSubtitleEn),
    coverSubtitleHi: String(merged.coverSubtitleHi ?? defaults.coverSubtitleHi),
    watermarkText: String(merged.watermarkText ?? defaults.watermarkText),
    watermarkOpacity: Number.isFinite(Number(merged.watermarkOpacity))
      ? Number(merged.watermarkOpacity)
      : defaults.watermarkOpacity,
    watermarkSize: Number.isFinite(Number(merged.watermarkSize))
      ? Math.trunc(Number(merged.watermarkSize))
      : defaults.watermarkSize,
    watermarkAngle: Number.isFinite(Number(merged.watermarkAngle))
      ? Math.trunc(Number(merged.watermarkAngle))
      : defaults.watermarkAngle,
    watermarkPlacement: NOTEBOOK_WATERMARK_PLACEMENTS.includes(
      merged.watermarkPlacement as NotebookWatermarkPlacement,
    )
      ? merged.watermarkPlacement
      : defaults.watermarkPlacement,
    defaultTemplate: NOTEBOOK_PDF_TEMPLATES.includes(merged.defaultTemplate as NotebookPdfTemplate)
      ? merged.defaultTemplate
      : defaults.defaultTemplate,
    showCoverPageByDefault: Boolean(merged.showCoverPageByDefault),
    showTocByDefault: Boolean(merged.showTocByDefault),
    showNotesByDefault: Boolean(merged.showNotesByDefault),
    showExplanationsByDefault: Boolean(merged.showExplanationsByDefault),
  };
}

export function NotebookConfigEditor({
  value,
  defaultValue,
  writable,
  onChange,
}: {
  value: Record<string, unknown>;
  defaultValue: Record<string, unknown>;
  writable: boolean;
  onChange: (next: Record<string, unknown>) => void;
}) {
  const defaults = normalizeNotebookConfig(
    defaultValue,
    CONFIG_REGISTRY['notebook.config'].default,
  );
  const cfg = normalizeNotebookConfig(value, defaults);

  const [previewMode, setPreviewMode] = useState<'cover' | 'page'>('cover');
  const [previewLang, setPreviewLang] = useState<'EN' | 'HI'>('EN');
  const [logoBroken, setLogoBroken] = useState(false);
  const opacityId = useId();

  useEffect(() => {
    setLogoBroken(false);
  }, [cfg.logoUrl]);

  const setField = <K extends keyof NotebookConfigValue>(key: K, val: NotebookConfigValue[K]) => {
    onChange({ ...cfg, [key]: val });
  };

  const primary = safeHex(cfg.primaryColor, defaults.primaryColor);
  const accent = safeHex(cfg.accentColor, defaults.accentColor);
  const resolvedLogo = resolveMediaUrl(cfg.logoUrl);

  const primaryColorInvalid = !HEX_RE.test(cfg.primaryColor.trim());
  const accentColorInvalid = !HEX_RE.test(cfg.accentColor.trim());

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
      {/* Left: Controls */}
      <div className="min-w-0 space-y-5">
        {/* 1. Feature Toggles & Capacity */}
        <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
          <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            <Shield size={14} aria-hidden="true" />
            Notebook Capabilities & Limits
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/50">
              <Toggle
                checked={cfg.enabled}
                disabled={!writable}
                label="Mistakes Notebook enabled"
                onChange={(v) => setField('enabled', v)}
              />
            </div>
            <div className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/50">
              <Toggle
                checked={cfg.pdfExportEnabled}
                disabled={!writable}
                label="PDF Export enabled"
                onChange={(v) => setField('pdfExportEnabled', v)}
              />
            </div>
            <div className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/50">
              <Toggle
                checked={cfg.allowCustomSections}
                disabled={!writable}
                label="Allow custom chapters"
                onChange={(v) => setField('allowCustomSections', v)}
              />
            </div>
            <div className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/50">
              <Toggle
                checked={cfg.allowPersonalNotes}
                disabled={!writable}
                label="Allow personal notes"
                onChange={(v) => setField('allowPersonalNotes', v)}
              />
            </div>
            <div className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/50">
              <Toggle
                checked={cfg.allowManualSave}
                disabled={!writable}
                label="Allow manual bookmark save"
                onChange={(v) => setField('allowManualSave', v)}
              />
            </div>
            <Field label="Max Export Questions (5–300)" hint="Server-enforced cap per PDF export">
              <DraftNumberInput
                integer
                min={5}
                max={300}
                disabled={!writable}
                value={cfg.maxExportQuestions}
                onCommit={(v) => setField('maxExportQuestions', Math.max(5, Math.min(300, v)))}
              />
            </Field>
          </div>
        </section>

        {/* 2. Default PDF Behavior */}
        <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
          <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            <FileText size={14} aria-hidden="true" />
            Default PDF Layout & Sections
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Default PDF Template"
              hint={TEMPLATE_LABELS[cfg.defaultTemplate].desc}
              className="sm:col-span-2"
            >
              <Select
                value={cfg.defaultTemplate}
                disabled={!writable}
                onChange={(e) => setField('defaultTemplate', e.target.value as NotebookPdfTemplate)}
              >
                {NOTEBOOK_PDF_TEMPLATES.map((tpl) => (
                  <option key={tpl} value={tpl}>
                    {TEMPLATE_LABELS[tpl].label} — {TEMPLATE_LABELS[tpl].desc}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/50">
              <Toggle
                checked={cfg.showCoverPageByDefault}
                disabled={!writable}
                label="Include cover page"
                onChange={(v) => setField('showCoverPageByDefault', v)}
              />
            </div>
            <div className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/50">
              <Toggle
                checked={cfg.showTocByDefault}
                disabled={!writable}
                label="Include table of contents"
                onChange={(v) => setField('showTocByDefault', v)}
              />
            </div>
            <div className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/50">
              <Toggle
                checked={cfg.showNotesByDefault}
                disabled={!writable}
                label="Include personal notes"
                onChange={(v) => setField('showNotesByDefault', v)}
              />
            </div>
            <div className="rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/50">
              <Toggle
                checked={cfg.showExplanationsByDefault}
                disabled={!writable}
                label="Include full solutions"
                onChange={(v) => setField('showExplanationsByDefault', v)}
              />
            </div>
          </div>
        </section>

        {/* 3. Branding & Typography */}
        <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
          <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            <Palette size={14} aria-hidden="true" />
            Branding, Copy & Typography
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Brand Name *">
              <Input
                maxLength={60}
                disabled={!writable}
                value={cfg.brandName}
                onChange={(e) => setField('brandName', e.target.value)}
              />
            </Field>
            <Field label="Website URL">
              <Input
                maxLength={200}
                disabled={!writable}
                value={cfg.websiteUrl}
                placeholder="https://testwise.in"
                onChange={(e) => setField('websiteUrl', e.target.value)}
              />
            </Field>

            <Field
              label="Logo URL (optional)"
              hint="Paste an https:// logo URL or /uploads/... path. Preview updates live."
              className="sm:col-span-2"
            >
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-600 dark:bg-slate-800">
                  {resolvedLogo && !logoBroken ? (
                    <img
                      src={resolvedLogo}
                      alt="Brand logo preview"
                      className="h-full w-full object-contain p-1"
                      onError={() => setLogoBroken(true)}
                    />
                  ) : (
                    <ImageIcon size={18} className="text-slate-400" aria-hidden="true" />
                  )}
                </div>
                <Input
                  aria-label="PDF brand logo URL"
                  maxLength={500}
                  disabled={!writable}
                  className="min-w-[200px] flex-1"
                  value={cfg.logoUrl ?? ''}
                  placeholder="https://cdn.testwise.in/logo.png"
                  onChange={(e) => setField('logoUrl', e.target.value || null)}
                />
              </div>
              {resolvedLogo && logoBroken && (
                <span className="mt-1 block text-xs text-rose-700 dark:text-rose-300">
                  Logo URL could not be loaded in preview — verify the URL before saving.
                </span>
              )}
            </Field>

            <Field
              label="Primary Color (#RRGGBB)"
              error={primaryColorInvalid ? 'Use a valid 6-digit hex color (e.g. #171A21)' : undefined}
            >
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Pick primary PDF color"
                  disabled={!writable}
                  value={primary}
                  onChange={(e) => setField('primaryColor', e.target.value)}
                  className="h-12 w-14 shrink-0 cursor-pointer rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-600"
                />
                <Input
                  aria-label="Primary PDF color hex"
                  maxLength={7}
                  disabled={!writable}
                  className="font-mono"
                  value={cfg.primaryColor}
                  onChange={(e) => setField('primaryColor', e.target.value)}
                />
              </div>
            </Field>

            <Field
              label="Accent Color (#RRGGBB)"
              error={accentColorInvalid ? 'Use a valid 6-digit hex color (e.g. #D97706)' : undefined}
            >
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Pick accent PDF color"
                  disabled={!writable}
                  value={accent}
                  onChange={(e) => setField('accentColor', e.target.value)}
                  className="h-12 w-14 shrink-0 cursor-pointer rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-600"
                />
                <Input
                  aria-label="Accent PDF color hex"
                  maxLength={7}
                  disabled={!writable}
                  className="font-mono"
                  value={cfg.accentColor}
                  onChange={(e) => setField('accentColor', e.target.value)}
                />
              </div>
            </Field>

            <Field label="Cover Subtitle (English)">
              <Input
                maxLength={180}
                disabled={!writable}
                value={cfg.coverSubtitleEn}
                onChange={(e) => setField('coverSubtitleEn', e.target.value)}
              />
            </Field>
            <Field label="कवर उपशीर्षक (Hindi)">
              <Input
                maxLength={180}
                disabled={!writable}
                className="hindi"
                value={cfg.coverSubtitleHi}
                onChange={(e) => setField('coverSubtitleHi', e.target.value)}
              />
            </Field>

            <Field label="Header Text (English)">
              <Input
                maxLength={120}
                disabled={!writable}
                value={cfg.headerTextEn}
                onChange={(e) => setField('headerTextEn', e.target.value)}
              />
            </Field>
            <Field label="हेडर टेक्स्ट (Hindi)">
              <Input
                maxLength={120}
                disabled={!writable}
                className="hindi"
                value={cfg.headerTextHi}
                onChange={(e) => setField('headerTextHi', e.target.value)}
              />
            </Field>

            <Field label="Footer Text" className="sm:col-span-2">
              <Input
                maxLength={160}
                disabled={!writable}
                value={cfg.footerText}
                onChange={(e) => setField('footerText', e.target.value)}
              />
            </Field>
          </div>
        </section>

        {/* 4. Watermark Studio */}
        <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
          <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            <Sparkles size={14} aria-hidden="true" />
            Watermark Studio
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Watermark Text">
              <Input
                maxLength={80}
                disabled={!writable}
                value={cfg.watermarkText}
                placeholder="TESTWISE · testwise.in"
                onChange={(e) => setField('watermarkText', e.target.value)}
              />
            </Field>
            <Field label="Watermark Placement">
              <Select
                value={cfg.watermarkPlacement}
                disabled={!writable}
                onChange={(e) =>
                  setField('watermarkPlacement', e.target.value as NotebookWatermarkPlacement)
                }
              >
                {NOTEBOOK_WATERMARK_PLACEMENTS.map((pl) => (
                  <option key={pl} value={pl}>
                    {WATERMARK_LABELS[pl]}
                  </option>
                ))}
              </Select>
            </Field>

            <div className="sm:col-span-2">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label
                  htmlFor={opacityId}
                  className="text-xs font-semibold text-slate-600 dark:text-slate-300"
                >
                  Watermark Opacity (0.02 – 0.35)
                </label>
                <span className="font-mono text-xs font-bold text-slate-800 tabular-nums dark:text-slate-100">
                  {cfg.watermarkOpacity.toFixed(2)} ({Math.round(cfg.watermarkOpacity * 100)}%)
                </span>
              </div>
              <input
                id={opacityId}
                type="range"
                min={0.02}
                max={0.35}
                step={0.01}
                disabled={!writable || cfg.watermarkPlacement === 'NONE'}
                value={Math.max(0.02, Math.min(0.35, cfg.watermarkOpacity))}
                onChange={(e) => setField('watermarkOpacity', Number(e.target.value))}
                className="h-11 w-full cursor-pointer accent-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
              />
            </div>

            <Field label="Watermark Font Size (12–96 pt)">
              <DraftNumberInput
                integer
                min={12}
                max={96}
                disabled={!writable || cfg.watermarkPlacement === 'NONE'}
                value={cfg.watermarkSize}
                onCommit={(v) => setField('watermarkSize', Math.max(12, Math.min(96, v)))}
              />
            </Field>
            <Field label="Watermark Angle (-60° to 60°)">
              <DraftNumberInput
                integer
                min={-60}
                max={60}
                disabled={!writable || cfg.watermarkPlacement === 'NONE'}
                value={cfg.watermarkAngle}
                onCommit={(v) => setField('watermarkAngle', Math.max(-60, Math.min(60, v)))}
              />
            </Field>
          </div>
        </section>
      </div>

      {/* Right: Live Mini PDF Cover & Watermark Preview */}
      <aside aria-label="Live PDF cover and watermark preview" className="min-w-0">
        <div className="sticky top-4 space-y-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-700 dark:bg-slate-900/50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                <BookOpen size={15} aria-hidden="true" />
                Live PDF Preview
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Template: {TEMPLATE_LABELS[cfg.defaultTemplate].label}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPreviewMode((m) => (m === 'cover' ? 'page' : 'cover'))}
                className="min-h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
              >
                {previewMode === 'cover' ? 'View Page' : 'View Cover'}
              </button>
              <button
                type="button"
                onClick={() => setPreviewLang((l) => (l === 'EN' ? 'HI' : 'EN'))}
                className="min-h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
              >
                {previewLang}
              </button>
            </div>
          </div>

          {/* A4 aspect mini PDF sheet */}
          <div
            className="relative aspect-[210/297] w-full overflow-hidden rounded-xl border bg-white text-slate-900 shadow-sm"
            style={{
              borderColor: cfg.defaultTemplate === 'CLASSIC' ? primary : '#e2e8f0',
              borderWidth: cfg.defaultTemplate === 'CLASSIC' ? 3 : 1,
            }}
          >
            {/* Watermark Overlay */}
            {cfg.watermarkPlacement !== 'NONE' && cfg.watermarkText.trim() && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-10 overflow-hidden select-none"
                style={{ opacity: cfg.watermarkOpacity }}
              >
                {cfg.watermarkPlacement === 'DIAGONAL_CENTER' && (
                  <div className="flex h-full w-full items-center justify-center p-4">
                    <span
                      className="text-center font-extrabold tracking-widest uppercase"
                      style={{
                        color: primary,
                        fontSize: `${Math.max(10, Math.round(cfg.watermarkSize * 0.45))}px`,
                        transform: `rotate(${cfg.watermarkAngle}deg)`,
                      }}
                    >
                      {cfg.watermarkText}
                    </span>
                  </div>
                )}
                {cfg.watermarkPlacement === 'TILED' && (
                  <div className="grid h-full w-full grid-cols-2 place-items-center gap-4 p-4">
                    {Array.from({ length: 6 }).map((_, idx) => (
                      <span
                        key={idx}
                        className="text-center font-bold tracking-wider uppercase"
                        style={{
                          color: primary,
                          fontSize: `${Math.max(8, Math.round(cfg.watermarkSize * 0.28))}px`,
                          transform: `rotate(${cfg.watermarkAngle}deg)`,
                        }}
                      >
                        {cfg.watermarkText}
                      </span>
                    ))}
                  </div>
                )}
                {cfg.watermarkPlacement === 'FOOTER' && (
                  <div className="flex h-full w-full items-end justify-center pb-8">
                    <span
                      className="font-bold tracking-wider uppercase"
                      style={{
                        color: primary,
                        fontSize: `${Math.max(9, Math.round(cfg.watermarkSize * 0.32))}px`,
                      }}
                    >
                      {cfg.watermarkText}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Inner Page Content */}
            <div
              className={cx(
                'relative z-0 flex h-full flex-col justify-between p-4',
                cfg.defaultTemplate === 'CLASSIC' && 'm-1.5 border p-3',
              )}
              style={{
                borderColor: cfg.defaultTemplate === 'CLASSIC' ? accent : undefined,
              }}
            >
              {previewMode === 'cover' ? (
                <>
                  {/* Cover Top */}
                  <div>
                    {cfg.defaultTemplate === 'ACADEMIC' && (
                      <div
                        className="-mx-4 -mt-4 mb-3 px-4 py-3 text-white"
                        style={{ backgroundColor: primary }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold tracking-wide uppercase">
                            {cfg.brandName || 'Testwise'}
                          </span>
                          <span
                            className="rounded px-1.5 py-0.5 text-[9px] font-bold uppercase text-white"
                            style={{ backgroundColor: accent }}
                          >
                            {cfg.defaultTemplate}
                          </span>
                        </div>
                      </div>
                    )}
                    {cfg.defaultTemplate === 'MINIMAL' && (
                      <div className="mb-3 flex items-center gap-2 border-l-4 pl-2.5" style={{ borderColor: accent }}>
                        <span className="text-xs font-bold text-slate-900">{cfg.brandName || 'Testwise'}</span>
                      </div>
                    )}
                    {cfg.defaultTemplate === 'CLASSIC' && (
                      <div className="mb-3 border-b pb-2 text-center" style={{ borderColor: accent }}>
                        <span className="font-serif text-xs font-bold tracking-wide uppercase" style={{ color: primary }}>
                          {cfg.brandName || 'Testwise'}
                        </span>
                      </div>
                    )}

                    <div className="mt-4 flex items-center gap-2.5">
                      {resolvedLogo && !logoBroken ? (
                        <img
                          src={resolvedLogo}
                          alt=""
                          className="h-9 w-9 rounded-lg border border-slate-200 object-contain p-0.5"
                        />
                      ) : (
                        <div
                          className="flex h-9 w-9 items-center justify-center rounded-lg text-xs font-extrabold text-white"
                          style={{ backgroundColor: accent }}
                        >
                          {(cfg.brandName || 'TW').slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          {previewLang === 'HI'
                            ? cfg.headerTextHi || cfg.headerTextEn
                            : cfg.headerTextEn || 'Revision Notebook'}
                        </p>
                        <p className="truncate text-[10px] text-slate-500">{cfg.websiteUrl}</p>
                      </div>
                    </div>

                    <div className="mt-5 space-y-1.5">
                      <span
                        className="inline-block rounded-full px-2 py-0.5 text-[9px] font-bold uppercase text-white"
                        style={{ backgroundColor: accent }}
                      >
                        {cfg.showCoverPageByDefault ? 'Cover Enabled' : 'Cover Optional'}
                      </span>
                      <h4
                        className={cx(
                          'text-base font-extrabold leading-tight',
                          cfg.defaultTemplate === 'CLASSIC' && 'font-serif',
                        )}
                        style={{ color: primary }}
                      >
                        {previewLang === 'HI' ? 'गलतियों की पुनरावृत्ति नोटबुक' : 'Mistakes Revision Notebook'}
                      </h4>
                      <p className="text-[11px] leading-snug text-slate-600">
                        {previewLang === 'HI'
                          ? cfg.coverSubtitleHi || cfg.coverSubtitleEn
                          : cfg.coverSubtitleEn}
                      </p>
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 p-2 text-[10px]">
                      <div>
                        <span className="text-slate-500">Max Qs:</span>{' '}
                        <strong className="tabular-nums">{cfg.maxExportQuestions}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">TOC:</span>{' '}
                        <strong>{cfg.showTocByDefault ? 'On' : 'Off'}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">Notes:</span>{' '}
                        <strong>{cfg.showNotesByDefault ? 'On' : 'Off'}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">Solutions:</span>{' '}
                        <strong>{cfg.showExplanationsByDefault ? 'On' : 'Off'}</strong>
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {/* Sample Content Page */}
                  <div className="space-y-2.5">
                    <div
                      className="flex items-center justify-between border-b pb-1.5 text-[9px] font-semibold"
                      style={{ borderColor: accent, color: primary }}
                    >
                      <span className="truncate">
                        {previewLang === 'HI'
                          ? cfg.headerTextHi || cfg.headerTextEn
                          : cfg.headerTextEn}
                      </span>
                      <span className="tabular-nums">p. 2</span>
                    </div>

                    {cfg.showTocByDefault && (
                      <div className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[9px] text-slate-600">
                        <strong style={{ color: primary }}>Contents:</strong> 1. Quantitative · 2. Reasoning
                      </div>
                    )}

                    <div className="space-y-1 rounded-lg border border-slate-200 p-2 text-[10px]">
                      <div className="flex items-center justify-between">
                        <span className="font-bold" style={{ color: primary }}>
                          Q1 · SSC CGL 2024
                        </span>
                        <span
                          className="rounded px-1 text-[8px] font-bold text-white"
                          style={{ backgroundColor: accent }}
                        >
                          UNRESOLVED
                        </span>
                      </div>
                      <p className="text-slate-700">
                        If x + 1/x = 5, find the value of x² + 1/x².
                      </p>
                      {cfg.showNotesByDefault && (
                        <div
                          className="rounded border-l-2 bg-amber-50/70 px-1.5 py-1 text-[9px] text-slate-700"
                          style={{ borderColor: accent }}
                        >
                          <strong>Personal Note:</strong> Remember k² − 2 identity!
                        </div>
                      )}
                      {cfg.showExplanationsByDefault && (
                        <div className="rounded bg-emerald-50/70 px-1.5 py-1 text-[9px] text-emerald-900">
                          <strong>Solution:</strong> 5² − 2 = 23.
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}

              {/* Running Footer */}
              <div className="border-t border-slate-200 pt-2 text-[9px] text-slate-500">
                <p className="truncate font-medium text-slate-700">{cfg.footerText || 'Testwise'}</p>
                <p className="truncate text-[8px]" style={{ color: accent }}>
                  {cfg.websiteUrl}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
            <Badge tone={cfg.enabled ? 'green' : 'gray'}>
              {cfg.enabled ? 'Notebook On' : 'Notebook Off'}
            </Badge>
            <Badge tone={cfg.pdfExportEnabled ? 'blue' : 'gray'}>
              {cfg.pdfExportEnabled ? 'PDF Export On' : 'PDF Export Off'}
            </Badge>
            <Badge tone="amber">{WATERMARK_LABELS[cfg.watermarkPlacement]}</Badge>
          </div>
        </div>
      </aside>
    </div>
  );
}
