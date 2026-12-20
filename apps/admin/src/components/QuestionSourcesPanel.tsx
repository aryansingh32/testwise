import { useMutation } from '@tanstack/react-query';
import { questionSourceUpsertSchema, type QuestionSourceUpsertInput } from '@testwise/shared';
import { Calendar, ExternalLink, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge, Button, ErrorBox, Field, Input, Select } from './ui';
import { questionBankApi, type QuestionSourceDto } from '../lib/question-bank';

export interface QueuedQuestionSource extends QuestionSourceUpsertInput {
  localKey: string;
}

interface SourceFormDraft {
  editingKey: string | null;
  examMode: 'select' | 'custom';
  examSlug: string;
  examYear: string;
  paperName: string;
  shiftLabel: string;
  sourceQuestionId: string;
}

function isSafeExternalUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

export function QuestionSourcesPanel({
  questionId,
  sources,
  queuedSources,
  exams,
  defaultExamSlug,
  readOnly,
  onChangeQueued,
  onMutated,
}: {
  questionId?: string;
  sources: QuestionSourceDto[];
  queuedSources: QueuedQuestionSource[];
  exams: Array<{ id: string; slug: string; nameEn: string }>;
  defaultExamSlug?: string;
  readOnly: boolean;
  onChangeQueued?: (next: QueuedQuestionSource[]) => void;
  onMutated?: () => void;
}) {
  const isNew = !questionId;
  const examBySlug = useMemo(() => {
    const map = new Map<string, { id: string; slug: string; nameEn: string }>();
    for (const ex of exams) map.set(ex.slug, ex);
    return map;
  }, [exams]);

  const initialSlug = defaultExamSlug || exams[0]?.slug || '';
  const makeBlankDraft = (): SourceFormDraft => ({
    editingKey: null,
    examMode: initialSlug && examBySlug.has(initialSlug) ? 'select' : exams.length > 0 ? 'select' : 'custom',
    examSlug: initialSlug,
    examYear: '',
    paperName: '',
    shiftLabel: '',
    sourceQuestionId: '',
  });

  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useState<SourceFormDraft>(makeBlankDraft);
  const [validationError, setValidationError] = useState<unknown>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  const addMut = useMutation({
    mutationFn: (body: QuestionSourceUpsertInput) => questionBankApi.addSource(questionId!, body),
    onSuccess: () => {
      setFormOpen(false);
      setDraft(makeBlankDraft());
      setValidationError(null);
      onMutated?.();
    },
  });

  const updateMut = useMutation({
    mutationFn: ({ sourceId, body }: { sourceId: string; body: QuestionSourceUpsertInput }) =>
      questionBankApi.updateSource(questionId!, sourceId, body),
    onSuccess: () => {
      setFormOpen(false);
      setDraft(makeBlankDraft());
      setValidationError(null);
      onMutated?.();
    },
  });

  const removeMut = useMutation({
    mutationFn: (sourceId: string) => questionBankApi.removeSource(questionId!, sourceId),
    onSuccess: () => {
      setConfirmDeleteKey(null);
      onMutated?.();
    },
  });

  const busy = addMut.isPending || updateMut.isPending || removeMut.isPending;

  const openAdd = () => {
    setValidationError(null);
    addMut.reset();
    updateMut.reset();
    setDraft(makeBlankDraft());
    setFormOpen(true);
  };

  const openEdit = (item: {
    key: string;
    examSlug: string;
    examYear?: number | null;
    paperName?: string | null;
    shiftLabel?: string | null;
    sourceQuestionId?: string | null;
  }) => {
    setValidationError(null);
    addMut.reset();
    updateMut.reset();
    setDraft({
      editingKey: item.key,
      examMode: examBySlug.has(item.examSlug) ? 'select' : 'custom',
      examSlug: item.examSlug,
      examYear: item.examYear != null ? String(item.examYear) : '',
      paperName: item.paperName ?? '',
      shiftLabel: item.shiftLabel ?? '',
      sourceQuestionId: item.sourceQuestionId ?? '',
    });
    setFormOpen(true);
  };

  const handleSave = () => {
    if (busy) return;
    const rawYear = draft.examYear.trim();
    const parsedYear = rawYear ? Number(rawYear) : null;
    if (rawYear && (!Number.isInteger(parsedYear) || parsedYear == null)) {
      setValidationError({ issues: [{ path: ['examYear'], message: 'Exam year must be a whole number (1980–2035).' }] });
      return;
    }

    const candidate: QuestionSourceUpsertInput = {
      ...(draft.editingKey && !isNew ? { id: draft.editingKey } : {}),
      examSlug: draft.examSlug.trim(),
      examYear: parsedYear,
      paperName: draft.paperName.trim() || null,
      shiftLabel: draft.shiftLabel.trim() || null,
      ...(draft.sourceQuestionId.trim() ? { sourceQuestionId: draft.sourceQuestionId.trim() } : {}),
    };

    const parsed = questionSourceUpsertSchema.safeParse(candidate);
    if (!parsed.success) {
      setValidationError({ issues: parsed.error.issues });
      return;
    }
    setValidationError(null);

    if (isNew) {
      const nextList = draft.editingKey
        ? queuedSources.map((s) => (s.localKey === draft.editingKey ? { ...parsed.data, localKey: s.localKey } : s))
        : [...queuedSources, { ...parsed.data, localKey: `qsrc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}` }];
      onChangeQueued?.(nextList);
      setFormOpen(false);
      setDraft(makeBlankDraft());
      return;
    }

    if (draft.editingKey) {
      updateMut.mutate({ sourceId: draft.editingKey, body: parsed.data });
    } else {
      addMut.mutate(parsed.data);
    }
  };

  const rows = isNew
    ? queuedSources.map((s) => ({
        key: s.localKey,
        examSlug: s.examSlug,
        examYear: s.examYear ?? null,
        paperName: s.paperName ?? null,
        shiftLabel: s.shiftLabel ?? null,
        sourceQuestionId: s.sourceQuestionId ?? null,
        datasetName: null,
        licenceName: null,
        originalAnswerRaw: null,
        sourceUrl: null,
      }))
    : sources.map((s) => ({
        key: s.id,
        examSlug: s.examSlug,
        examYear: s.examYear,
        paperName: s.paperName,
        shiftLabel: s.shiftLabel,
        sourceQuestionId: s.sourceQuestionId,
        datasetName: s.datasetName,
        licenceName: s.licenceName,
        originalAnswerRaw: s.originalAnswerRaw,
        sourceUrl: s.sourceUrl,
      }));

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
            <Calendar size={14} aria-hidden="true" />
            PYQ / Exam Source Provenance ({rows.length})
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {isNew
              ? 'Queue past-year paper citations now; they are saved right after this draft is created.'
              : 'Track exam year, paper name, shift, and source question ID for Exam Hub PYQ filters.'}
          </p>
        </div>
        {!readOnly && !formOpen && (
          <Button type="button" size="sm" variant="secondary" onClick={openAdd}>
            <Plus size={14} aria-hidden="true" /> Add PYQ Source
          </Button>
        )}
      </div>

      {formOpen && !readOnly && (
        <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 dark:border-amber-700/60 dark:bg-amber-950/20">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
              {draft.editingKey ? 'Edit PYQ Source' : 'New PYQ Source'}
            </span>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-white/70 dark:text-slate-300"
              aria-label="Close source form"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Exam *" hint={draft.examMode === 'custom' ? 'Enter custom exam slug below' : undefined}>
              <Select
                value={draft.examMode === 'custom' ? '__custom__' : draft.examSlug}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__custom__') {
                    setDraft((p) => ({ ...p, examMode: 'custom' }));
                  } else {
                    setDraft((p) => ({ ...p, examMode: 'select', examSlug: val }));
                  }
                }}
              >
                <option value="">Select exam…</option>
                {exams.map((ex) => (
                  <option key={ex.id} value={ex.slug}>
                    {ex.nameEn} ({ex.slug})
                  </option>
                ))}
                <option value="__custom__">Custom exam slug…</option>
              </Select>
            </Field>

            {draft.examMode === 'custom' && (
              <Field label="Custom Exam Slug *">
                <Input
                  maxLength={60}
                  value={draft.examSlug}
                  placeholder="e.g. ssc-cgl"
                  onChange={(e) => setDraft((p) => ({ ...p, examSlug: e.target.value }))}
                />
              </Field>
            )}

            <Field label="Exam Year (1980–2035)">
              <Input
                type="number"
                min={1980}
                max={2035}
                className="tabular-nums"
                value={draft.examYear}
                placeholder="e.g. 2024"
                onChange={(e) => setDraft((p) => ({ ...p, examYear: e.target.value }))}
              />
            </Field>

            <Field label="Paper Name">
              <Input
                maxLength={140}
                value={draft.paperName}
                placeholder="e.g. SSC CGL Tier-1"
                onChange={(e) => setDraft((p) => ({ ...p, paperName: e.target.value }))}
              />
            </Field>

            <Field label="Shift / Set Label">
              <Input
                maxLength={80}
                value={draft.shiftLabel}
                placeholder="e.g. Shift 1 (Morning)"
                onChange={(e) => setDraft((p) => ({ ...p, shiftLabel: e.target.value }))}
              />
            </Field>

            <Field label="Source Question ID / Q#">
              <Input
                maxLength={120}
                value={draft.sourceQuestionId}
                placeholder="e.g. Q-42 or PYQ-2024-S1-42"
                onChange={(e) => setDraft((p) => ({ ...p, sourceQuestionId: e.target.value }))}
              />
            </Field>
          </div>

          <ErrorBox error={validationError ?? addMut.error ?? updateMut.error} />

          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="button" size="sm" disabled={busy} onClick={handleSave}>
              {addMut.isPending || updateMut.isPending
                ? 'Saving…'
                : draft.editingKey
                  ? 'Update Source'
                  : isNew
                    ? 'Queue Source'
                    : 'Save Source'}
            </Button>
          </div>
        </div>
      )}

      <ErrorBox error={removeMut.error} />

      {rows.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          No PYQ / exam source provenance records attached yet.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 text-xs dark:divide-slate-700/70">
          {rows.map((src) => {
            const safeUrl = isSafeExternalUrl(src.sourceUrl);
            const examLabel = examBySlug.get(src.examSlug)?.nameEn ?? src.examSlug;
            return (
              <li key={src.key} className="flex flex-wrap items-start justify-between gap-2 py-2.5 first:pt-1 last:pb-1">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone="blue">{examLabel}</Badge>
                    {src.examYear != null && <Badge tone="amber">{src.examYear}</Badge>}
                    {src.paperName && <span className="font-semibold text-slate-800 dark:text-slate-100">{src.paperName}</span>}
                    {src.shiftLabel && <Badge tone="gray">{src.shiftLabel}</Badge>}
                    {isNew && <Badge tone="violet">Queued</Badge>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    {src.sourceQuestionId && (
                      <span className="font-mono">{src.sourceQuestionId}</span>
                    )}
                    {src.datasetName && <span>Dataset: {src.datasetName}</span>}
                    {src.licenceName && <span>Licence: {src.licenceName}</span>}
                    {src.originalAnswerRaw && <span>Raw key: {src.originalAnswerRaw}</span>}
                    {safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-amber-700 hover:underline dark:text-amber-300"
                      >
                        Source URL <ExternalLink size={11} aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </div>
                {!readOnly && (
                  <div className="flex shrink-0 items-center gap-1">
                    {confirmDeleteKey === src.key ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          disabled={busy}
                          onClick={() => {
                            if (isNew) {
                              onChangeQueued?.(queuedSources.filter((s) => s.localKey !== src.key));
                              setConfirmDeleteKey(null);
                            } else {
                              removeMut.mutate(src.key);
                            }
                          }}
                        >
                          {removeMut.isPending ? 'Deleting…' : 'Confirm'}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => setConfirmDeleteKey(null)}
                        >
                          Cancel
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          aria-label={`Edit source ${src.paperName || src.examSlug}`}
                          onClick={() => openEdit(src)}
                        >
                          <Pencil size={13} aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          aria-label={`Delete source ${src.paperName || src.examSlug}`}
                          className="text-rose-700 dark:text-rose-300"
                          onClick={() => setConfirmDeleteKey(src.key)}
                        >
                          <Trash2 size={13} aria-hidden="true" />
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
