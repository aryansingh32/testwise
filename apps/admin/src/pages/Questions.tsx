import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ClassificationStatus,
  Difficulty,
  LicenceStatus,
  QuestionStatus,
  QuestionType,
} from '@testwise/shared';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  FileUp,
  Filter,
  FolderTree,
  Inbox,
  Pencil,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { Link, useSearchParams } from 'react-router';
import { AiQuestionGeneratorModal } from '../components/AiQuestionGeneratorModal';
import { MathText } from '../components/MathText';
import { QuestionFullPreview } from '../components/QuestionContentRenderer';
import {
  Badge,
  Button,
  Empty,
  ErrorBox,
  Field,
  fmtDate,
  Input,
  PageHeader,
  SearchBar,
  Select,
  statusTone,
  TabBar,
  cx,
} from '../components/ui';
import { can, resolveMediaUrl } from '../lib/api';
import { useQuestionSummary, useTaxonomyTree } from '../lib/hooks';
import {
  questionBankApi,
  type AdminQuestionDetail,
  type AdminQuestionListItem,
  type BulkReviewAction,
} from '../lib/question-bank';

export type QuestionRow = AdminQuestionListItem;

const QUESTION_STATUSES: QuestionStatus[] = ['DRAFT', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'RETIRED'];
const DIFFICULTIES: Difficulty[] = ['EASY', 'MEDIUM', 'HARD'];
const QUESTION_TYPES: QuestionType[] = ['MCQ_SINGLE', 'MCQ_MULTI', 'NUMERIC'];
const LICENCE_STATUSES: LicenceStatus[] = ['UNVERIFIED', 'PENDING_REVIEW', 'CLEARED', 'RESTRICTED', 'OWNED'];
const CLASSIFICATION_STATUSES: ClassificationStatus[] = ['PENDING', 'VERIFIED', 'REJECTED'];

const LICENCE_TONES: Record<LicenceStatus, 'gray' | 'amber' | 'green' | 'red' | 'blue'> = {
  UNVERIFIED: 'gray',
  PENDING_REVIEW: 'amber',
  CLEARED: 'green',
  RESTRICTED: 'red',
  OWNED: 'blue',
};

const CLASSIFICATION_TONES: Record<ClassificationStatus, 'amber' | 'green' | 'red'> = {
  PENDING: 'amber',
  VERIFIED: 'green',
  REJECTED: 'red',
};

const TRANSLATION_TONES: Record<string, 'gray' | 'amber' | 'blue' | 'green' | 'red'> = {
  MISSING: 'gray',
  AI_DRAFT: 'amber',
  IN_REVIEW: 'amber',
  REVIEWED: 'blue',
  APPROVED: 'green',
  REJECTED: 'red',
};

type SortField = 'refId' | 'difficulty' | 'status' | 'updatedAt';
type SortDir = 'ascending' | 'descending';

function isSafeExternalUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

function formatTypeLabel(type: string): string {
  if (type === 'MCQ_SINGLE') return 'MCQ Single';
  if (type === 'MCQ_MULTI') return 'MCQ Multi';
  if (type === 'NUMERIC') return 'Numeric';
  return type;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function NativeModalDialog({
  open,
  onClose,
  title,
  subtitle,
  wide,
  headerExtra,
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  wide?: boolean;
  headerExtra?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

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
      className={cx(
        'm-auto max-h-[90dvh] w-[min(95vw,600px)] overflow-hidden overscroll-contain rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:overflow-hidden backdrop:bg-slate-950/70 backdrop:overscroll-contain dark:border-slate-700 dark:bg-[#142039] dark:text-slate-100',
        wide && 'w-[min(96vw,1020px)]',
      )}
    >
      {open && (
        <div className="flex max-h-[90dvh] flex-col">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-700">
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="break-words text-lg font-bold tracking-tight">
                {title}
              </h2>
              {subtitle && <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{subtitle}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {headerExtra}
              <form method="dialog">
                <button
                  type="submit"
                  aria-label="Close dialog"
                  className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <X size={18} />
                </button>
              </form>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
          {footer && (
            <div className="border-t border-slate-200 bg-slate-50/80 px-5 py-3.5 dark:border-slate-700 dark:bg-slate-900/50">
              {footer}
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}

function QuestionInspectorDialog({
  questionId,
  onClose,
  onMutated,
}: {
  questionId: string | null;
  onClose: () => void;
  onMutated: (msg: string) => void;
}) {
  const qc = useQueryClient();
  const [lang, setLang] = useState<'en' | 'hi' | 'both'>('both');
  const [rejecting, setRejecting] = useState(false);
  const [rejectNote, setRejectNote] = useState('');
  const [localError, setLocalError] = useState<unknown>(null);
  const canWrite = can('content.write');
  const canReview = can('content.review');

  useEffect(() => {
    setRejecting(false);
    setRejectNote('');
    setLocalError(null);
  }, [questionId]);

  const { data: detail, isLoading, error, refetch } = useQuery<AdminQuestionDetail>({
    queryKey: ['question', 'detail', questionId],
    queryFn: () => questionBankApi.getById(questionId!),
    enabled: Boolean(questionId),
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['question', 'detail', questionId] });
    void qc.invalidateQueries({ queryKey: ['questions'] });
    void qc.invalidateQueries({ queryKey: ['questions', 'summary'] });
  };

  const reviewMut = useMutation({
    mutationFn: ({ action, note }: { action: BulkReviewAction; note?: string }) =>
      questionBankApi.review(questionId!, { action, note }),
    onSuccess: (_, vars) => {
      setLocalError(null);
      setRejecting(false);
      setRejectNote('');
      invalidateAll();
      onMutated(`Question ${detail?.refId ?? questionId} updated (${vars.action.toLowerCase()}).`);
    },
    onError: setLocalError,
  });

  const verifyMut = useMutation({
    mutationFn: (nextVerified: boolean) =>
      questionBankApi.bulkLicence({ ids: [questionId!], contentVerified: nextVerified }),
    onSuccess: (_, nextVerified) => {
      setLocalError(null);
      invalidateAll();
      onMutated(
        `Question ${detail?.refId ?? questionId} marked ${nextVerified ? 'content verified' : 'unverified'}.`,
      );
    },
    onError: setLocalError,
  });

  const busy = reviewMut.isPending || verifyMut.isPending;

  const title = detail
    ? `${detail.refId || detail.id.slice(0, 12)} · Question Inspector`
    : 'Question Inspector';

  const subtitle = detail
    ? [
        detail.exam?.nameEn,
        detail.subject?.nameEn,
        detail.chapter?.nameEn,
        detail.topic?.nameEn,
        detail.subtopic?.nameEn,
      ]
        .filter(Boolean)
        .join(' › ')
    : undefined;

  return (
    <NativeModalDialog
      open={Boolean(questionId)}
      onClose={onClose}
      wide
      title={title}
      subtitle={subtitle}
      headerExtra={
        <div className="-mb-4">
          <TabBar
            label="Preview language"
            value={lang}
            onChange={setLang}
            tabs={[
              { id: 'en', label: 'EN' },
              { id: 'hi', label: 'HI' },
              { id: 'both', label: 'EN + HI' },
            ]}
          />
        </div>
      }
      footer={
        detail && (
          <div className="space-y-3">
            {rejecting && (
              <div className="flex flex-wrap items-end gap-2 rounded-xl border border-rose-200 bg-rose-50/70 p-3 dark:border-rose-800 dark:bg-rose-950/30">
                <Field label="Rejection note (min 3 characters)" className="min-w-[240px] flex-1">
                  <Input
                    value={rejectNote}
                    onChange={(e) => setRejectNote(e.target.value)}
                    placeholder="Reason shown to author"
                    autoFocus
                  />
                </Field>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    setRejecting(false);
                    setRejectNote('');
                  }}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busy || rejectNote.trim().length < 3}
                  onClick={() => reviewMut.mutate({ action: 'REJECT', note: rejectNote.trim() })}
                >
                  Confirm Reject
                </Button>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {canWrite && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => verifyMut.mutate(!detail.contentVerified)}
                  >
                    <ShieldCheck size={15} aria-hidden="true" />
                    {detail.contentVerified ? 'Mark Unverified' : 'Verify Content'}
                  </Button>
                )}
                {canWrite && (detail.status === 'DRAFT' || detail.status === 'REJECTED') && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => reviewMut.mutate({ action: 'SUBMIT' })}
                  >
                    Send to Review
                  </Button>
                )}
                {canReview && (detail.status === 'DRAFT' || detail.status === 'IN_REVIEW') && (
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={busy}
                    onClick={() => reviewMut.mutate({ action: 'APPROVE' })}
                  >
                    <CheckCircle2 size={15} aria-hidden="true" />
                    Approve
                  </Button>
                )}
                {canReview && detail.status === 'IN_REVIEW' && !rejecting && (
                  <Button size="sm" variant="danger" disabled={busy} onClick={() => setRejecting(true)}>
                    Reject
                  </Button>
                )}
                {canWrite && (detail.status === 'REJECTED' || detail.status === 'RETIRED') && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => reviewMut.mutate({ action: 'REOPEN' })}
                  >
                    Reopen Draft
                  </Button>
                )}
              </div>
              <Link
                to={`/questions/${detail.id}`}
                className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <Pencil size={15} aria-hidden="true" />
                Edit Full
              </Link>
            </div>
          </div>
        )
      }
    >
      {isLoading ? (
        <p role="status" className="py-8 text-center text-sm text-slate-500">
          Loading question details…
        </p>
      ) : error ? (
        <div className="space-y-3">
          <ErrorBox error={error} />
          <Button variant="secondary" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      ) : detail ? (
        <div className="space-y-5">
          {localError ? <ErrorBox error={localError} /> : null}

          {/* Gate & Status Ledger */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-700 dark:bg-slate-800/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone={statusTone(detail.status)}>{detail.status.replace('_', ' ')}</Badge>
                <Badge tone={detail.contentVerified ? 'green' : 'amber'}>
                  {detail.contentVerified ? 'Content Verified' : 'Unverified'}
                </Badge>
                <Badge tone={LICENCE_TONES[detail.licenceStatus]}>Licence: {detail.licenceStatus}</Badge>
                <Badge tone={detail.publishEligible ? 'emerald' : 'gray'}>
                  {detail.publishEligible ? 'Publish-Eligible' : 'Gated (Not Publishable)'}
                </Badge>
                <Badge tone="gray">{formatTypeLabel(detail.type)}</Badge>
                <Badge tone="gray">{detail.difficulty}</Badge>
              </div>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                v{detail.version} · Updated {fmtDate(detail.updatedAt)}
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-4 border-t border-slate-200/80 pt-2 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
              <span className="font-semibold">Publication Gate:</span>
              <span className={detail.status === 'APPROVED' ? 'text-emerald-700 dark:text-emerald-300' : ''}>
                {detail.status === 'APPROVED' ? '✓' : '○'} Status APPROVED
              </span>
              <span className={detail.contentVerified ? 'text-emerald-700 dark:text-emerald-300' : ''}>
                {detail.contentVerified ? '✓' : '○'} Content Verified
              </span>
              <span
                className={
                  detail.licenceStatus === 'CLEARED' || detail.licenceStatus === 'OWNED'
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : ''
                }
              >
                {detail.licenceStatus === 'CLEARED' || detail.licenceStatus === 'OWNED' ? '✓' : '○'} Licence CLEARED/OWNED
              </span>
            </div>
            {detail.reviewNote && (
              <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-xs text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200">
                Review note: {detail.reviewNote}
              </p>
            )}
          </div>

          {/* Full Bilingual Content Preview */}
          <QuestionFullPreview question={detail} lang={lang} showSolution />

          {/* Classifications */}
          <section className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-700 dark:bg-[#142039]">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Syllabus Classifications ({detail.classifications.length})
              </h3>
            </div>
            {detail.classifications.length === 0 ? (
              <p className="text-xs text-slate-500">No multi-taxonomy classification rows recorded.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-xs dark:divide-slate-700/70">
                {detail.classifications.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-slate-800 dark:text-slate-100">
                        {[c.exam?.nameEn, c.subject?.nameEn, c.chapter?.nameEn, c.topic?.nameEn, c.subtopic?.nameEn]
                          .filter(Boolean)
                          .join(' › ')}
                      </p>
                      {c.evidence && <p className="mt-0.5 text-xs text-slate-500">{c.evidence}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                      {c.isPrimary && <Badge tone="blue">Primary</Badge>}
                      <Badge tone="gray">{c.method}</Badge>
                      <span className="text-xs text-slate-500">{Math.round(c.confidence * 100)}%</span>
                      <Badge tone={CLASSIFICATION_TONES[c.status]}>{c.status}</Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Provenance Sources & Translations & Assets */}
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-700 dark:bg-[#142039]">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Provenance Sources ({detail.sources.length})
              </h3>
              {detail.sources.length === 0 ? (
                <p className="text-xs text-slate-500">
                  {detail.source ? `Source label: ${detail.source}` : 'No provenance records attached.'}
                </p>
              ) : (
                <ul className="divide-y divide-slate-100 text-xs dark:divide-slate-700/70">
                  {detail.sources.map((s) => {
                    const safeUrl = isSafeExternalUrl(s.sourceUrl);
                    return (
                      <li key={s.id} className="space-y-1 py-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-800 dark:text-slate-100">
                            {s.examSlug}
                            {s.examYear ? ` · ${s.examYear}` : ''}
                            {s.shiftLabel ? ` · ${s.shiftLabel}` : ''}
                          </span>
                          <span className="font-mono text-xs text-slate-500">{s.sourceQuestionId}</span>
                        </div>
                        {s.paperName && <p className="text-slate-600 dark:text-slate-300">{s.paperName}</p>}
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          {s.datasetName && <span>Dataset: {s.datasetName}</span>}
                          {s.licenceName && <span>Licence: {s.licenceName}</span>}
                          {s.originalAnswerRaw && <span>Raw Key: {s.originalAnswerRaw}</span>}
                          {safeUrl && (
                            <a
                              href={safeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-amber-700 hover:underline dark:text-amber-300"
                            >
                              Source <ExternalLink size={11} aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-700 dark:bg-[#142039]">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Translations ({detail.translations.length}) & Assets ({detail.assets.length})
              </h3>
              <div className="space-y-3 text-xs">
                {detail.translations.length === 0 ? (
                  <p className="text-slate-500">No tracked translation workflow records.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {detail.translations.map((tr) => (
                      <li
                        key={tr.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800/40"
                      >
                        <div className="flex items-center gap-2">
                          <Badge tone="blue">{tr.language}</Badge>
                          <Badge tone={TRANSLATION_TONES[tr.status] ?? statusTone(tr.status)}>
                            {tr.status.replace('_', ' ')}
                          </Badge>
                          {(tr.provider || tr.model) && (
                            <span className="text-xs text-slate-500">
                              {[tr.provider, tr.model].filter(Boolean).join(' / ')}
                            </span>
                          )}
                        </div>
                        {tr.reviewNote && <span className="text-xs text-slate-600 dark:text-slate-300">{tr.reviewNote}</span>}
                      </li>
                    ))}
                  </ul>
                )}

                {detail.assets.length > 0 && (
                  <ul className="divide-y divide-slate-100 border-t border-slate-200 pt-2 dark:divide-slate-700/70 dark:border-slate-700">
                    {detail.assets.map((a) => (
                      <li key={a.id} className="flex items-center justify-between gap-2 py-1.5">
                        <div className="flex min-w-0 items-center gap-2">
                          <img
                            src={resolveMediaUrl(a.url)}
                            alt={a.altText ?? `${a.kind} asset`}
                            className="h-8 w-8 shrink-0 rounded border border-slate-200 bg-white object-contain dark:border-slate-700"
                          />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-800 dark:text-slate-100">
                              {a.kind} · {a.mimeType}
                            </p>
                            <p className="text-xs text-slate-500 tabular-nums">
                              {a.width && a.height ? `${a.width}×${a.height} · ` : ''}
                              {formatBytes(a.byteSize)}
                            </p>
                          </div>
                        </div>
                        <Badge tone={a.status === 'VERIFIED' ? 'green' : a.status === 'FAILED' ? 'red' : 'amber'}>
                          {a.status}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>

          {/* Empirical Telemetry / Hash / Error Reports footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-xs text-slate-600 tabular-nums dark:border-slate-700 dark:bg-slate-800/30 dark:text-slate-300">
            <div className="flex flex-wrap items-center gap-4">
              <span>Attempts: {detail.attemptCount}</span>
              <span>
                Empirical Accuracy:{' '}
                {detail.empiricalAccuracy != null ? `${Math.round(detail.empiricalAccuracy * 100)}%` : '—'}
              </span>
              <span>Versions: {detail.versions.length}</span>
              <span>Error Reports: {detail.errorReports.length}</span>
            </div>
            {detail.canonicalHash && (
              <span className="font-mono text-xs text-slate-500">
                SHA-256: {detail.canonicalHash.slice(0, 12)}…
              </span>
            )}
          </div>
        </div>
      ) : null}
    </NativeModalDialog>
  );
}

export function QuestionsPage() {
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const { data: tree } = useTaxonomyTree();
  const summaryQuery = useQuestionSummary();

  const rowsSelectId = useId();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [cursorHistory, setCursorHistory] = useState<string[]>([]);
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [inspectId, setInspectId] = useState<string | null>(null);
  const [bulkMessage, setBulkMessage] = useState('');
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>('ascending');
  const [sortAnnouncement, setSortAnnouncement] = useState('');

  // Bulk modals state
  const [rejectModal, setRejectModal] = useState<{ note: string } | null>(null);
  const [retireConfirmOpen, setRetireConfirmOpen] = useState(false);
  const [licenceModal, setLicenceModal] = useState<{
    licenceStatus: '' | LicenceStatus;
    contentVerified: 'keep' | 'true' | 'false';
    licence: string;
    note: string;
  } | null>(null);
  const [classifyModal, setClassifyModal] = useState<{
    examId: string;
    subjectId: string;
    chapterId: string;
    topicId: string;
    subtopicId: string;
    status: ClassificationStatus;
    isPrimary: boolean;
    syncPrimaryQuestionColumns: boolean;
  } | null>(null);

  const filters = useMemo(() => Object.fromEntries(params.entries()), [params]);
  const [examYearDraft, setExamYearDraft] = useState(filters.examYear ?? '');
  const [paperNameDraft, setPaperNameDraft] = useState(filters.paperName ?? '');
  const pyqDebounceRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    setExamYearDraft(filters.examYear ?? '');
  }, [filters.examYear]);

  useEffect(() => {
    setPaperNameDraft(filters.paperName ?? '');
  }, [filters.paperName]);

  useEffect(
    () => () => {
      Object.values(pyqDebounceRef.current).forEach(clearTimeout);
    },
    [],
  );

  const schedulePyqFilter = (key: 'examYear' | 'paperName', rawVal: string, immediate = false) => {
    if (pyqDebounceRef.current[key]) clearTimeout(pyqDebounceRef.current[key]);
    const trimmed = rawVal.trim();
    const apply = () => {
      if (key === 'examYear' && trimmed && !/^\d{4}$/.test(trimmed)) return;
      if ((filters[key] ?? '') !== trimmed) setFilter(key, trimmed);
    };
    if (immediate) {
      apply();
      return;
    }
    pyqDebounceRef.current[key] = setTimeout(apply, 320);
  };
  const rawPage = Number(filters.page ?? 1);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const rawPageSize = Number(filters.pageSize ?? 25);
  const pageSize = rawPageSize === 50 || rawPageSize === 100 ? rawPageSize : 25;
  const cursor = filters.cursor || '';

  const canWrite = can('content.write');
  const canReview = can('content.review');
  const canBulk = canWrite || canReview;

  // Auto-expand secondary filter row if deep-linked with secondary params
  const secondaryKeys = [
    'subtopicId',
    'difficulty',
    'type',
    'licenceStatus',
    'contentVerified',
    'publishEligible',
    'hasSolution',
    'missingHindi',
    'classificationStatus',
    'hasImages',
    'importJobId',
    'importBatchId',
  ] as const;
  const activeSecondaryCount = secondaryKeys.filter((k) => Boolean(filters[k])).length;
  const advancedOpen = showMoreFilters || activeSecondaryCount > 0;

  const listQuery = useQuery({
    queryKey: ['questions', { ...filters, page, pageSize }],
    queryFn: () =>
      questionBankApi.list({
        q: filters.q,
        status: filters.status,
        examId: filters.examId,
        subjectId: filters.subjectId,
        chapterId: filters.chapterId,
        topicId: filters.topicId,
        subtopicId: filters.subtopicId,
        difficulty: filters.difficulty,
        type: filters.type,
        examYear: filters.examYear,
        paperName: filters.paperName,
        licenceStatus: filters.licenceStatus,
        contentVerified: filters.contentVerified,
        publishEligible: filters.publishEligible,
        hasSolution: filters.hasSolution,
        missingHindi: filters.missingHindi,
        translationStatus: filters.translationStatus,
        classificationStatus: filters.classificationStatus,
        hasImages: filters.hasImages,
        importBatchId: filters.importBatchId,
        importJobId: filters.importJobId,
        cursor: cursor || undefined,
        page,
        pageSize,
      }),
  });

  const refreshQuestionsAndSummary = () => {
    void qc.invalidateQueries({ queryKey: ['questions'] });
    void qc.invalidateQueries({ queryKey: ['questions', 'summary'] });
  };

  const bulkReviewMut = useMutation({
    mutationFn: ({ action, note }: { action: BulkReviewAction; note?: string }) =>
      questionBankApi.bulkReview({ ids: [...selected], action, note }),
    onSuccess: (r) => {
      setSelected(new Set());
      setRejectModal(null);
      setRetireConfirmOpen(false);
      refreshQuestionsAndSummary();
      setBulkMessage(
        r.failed.length
          ? `${r.ok} updated, ${r.failed.length} skipped: ${r.failed
              .slice(0, 5)
              .map((f) => f.error)
              .join('; ')}`
          : `Updated ${r.ok} question(s).`,
      );
    },
  });

  const bulkLicenceMut = useMutation({
    mutationFn: questionBankApi.bulkLicence,
    onSuccess: (r) => {
      setSelected(new Set());
      setLicenceModal(null);
      refreshQuestionsAndSummary();
      setBulkMessage(
        `Updated ${r.updated} question(s). ${r.publishEligibleCount} now publish-eligible.${
          r.notFound.length ? ` (${r.notFound.length} not found)` : ''
        }`,
      );
    },
  });

  const bulkClassifyMut = useMutation({
    mutationFn: questionBankApi.bulkClassify,
    onSuccess: (r) => {
      setSelected(new Set());
      setClassifyModal(null);
      refreshQuestionsAndSummary();
      setBulkMessage(
        `Classified ${r.createdClassifications} new / ${r.updatedClassifications} updated classification row(s).`,
      );
    },
  });

  function updateSearchParams(mutator: (next: URLSearchParams) => void, resetCursor = true) {
    const next = new URLSearchParams(params);
    mutator(next);
    if (resetCursor) {
      next.delete('cursor');
      setCursorHistory([]);
    }
    setParams(next);
    setSelected(new Set());
  }

  function setFilter(key: string, value: string) {
    updateSearchParams((next) => {
      if (value) next.set(key, value);
      else next.delete(key);

      if (key === 'examId') {
        // Keep subjectId only if still valid or all subjects shown
      }
      if (key === 'subjectId') {
        next.delete('chapterId');
        next.delete('topicId');
        next.delete('subtopicId');
      }
      if (key === 'chapterId') {
        next.delete('topicId');
        next.delete('subtopicId');
      }
      if (key === 'topicId') {
        next.delete('subtopicId');
      }
      if (key !== 'page') next.delete('page');
    });
  }

  function resetAllFilters() {
    setCursorHistory([]);
    setSelected(new Set());
    const next = new URLSearchParams();
    if (pageSize !== 25) next.set('pageSize', String(pageSize));
    setParams(next);
  }

  // Cascading taxonomy options from useTaxonomyTree()
  const allSubjects = tree?.subjects ?? [];
  const availableSubjects = useMemo(() => {
    if (!filters.examId || !tree) return allSubjects;
    const exam = tree.exams.find((e) => e.id === filters.examId);
    const mappedIds = new Set(exam?.examSubjects?.map((es) => es.subjectId) ?? []);
    if (mappedIds.size === 0) return allSubjects;
    return allSubjects.filter((s) => mappedIds.has(s.id) || s.id === filters.subjectId);
  }, [allSubjects, filters.examId, filters.subjectId, tree]);

  const selectedSubject = useMemo(
    () => allSubjects.find((s) => s.id === filters.subjectId),
    [allSubjects, filters.subjectId],
  );
  const availableChapters = selectedSubject?.chapters ?? [];
  const availableTopics = useMemo(() => {
    if (!selectedSubject) return [];
    if (filters.chapterId) {
      return selectedSubject.chapters.find((c) => c.id === filters.chapterId)?.topics ?? [];
    }
    return selectedSubject.topics ?? [];
  }, [selectedSubject, filters.chapterId]);
  const availableSubtopics = useMemo(() => {
    if (!filters.topicId) return [];
    return availableTopics.find((t) => t.id === filters.topicId)?.subtopics ?? [];
  }, [availableTopics, filters.topicId]);

  // Modal cascading taxonomy options
  const modalSubject = useMemo(
    () => allSubjects.find((s) => s.id === classifyModal?.subjectId),
    [allSubjects, classifyModal?.subjectId],
  );
  const modalChapters = modalSubject?.chapters ?? [];
  const modalTopics = useMemo(() => {
    if (!modalSubject) return [];
    if (classifyModal?.chapterId) {
      return modalSubject.chapters.find((c) => c.id === classifyModal.chapterId)?.topics ?? [];
    }
    return modalSubject.topics ?? [];
  }, [modalSubject, classifyModal?.chapterId]);
  const modalSubtopics = useMemo(() => {
    if (!classifyModal?.topicId) return [];
    return modalTopics.find((t) => t.id === classifyModal.topicId)?.subtopics ?? [];
  }, [modalTopics, classifyModal?.topicId]);

  const rawItems = listQuery.data?.items ?? [];

  const items = useMemo(() => {
    if (!sortField) return rawItems;
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    const dir = sortDir === 'ascending' ? 1 : -1;
    const diffRank: Record<string, number> = { EASY: 1, MEDIUM: 2, HARD: 3 };
    return [...rawItems].sort((a, b) => {
      switch (sortField) {
        case 'refId':
          return dir * collator.compare(a.refId ?? a.id, b.refId ?? b.id);
        case 'difficulty':
          return dir * ((diffRank[a.difficulty] ?? 9) - (diffRank[b.difficulty] ?? 9));
        case 'status':
          return dir * collator.compare(a.status, b.status);
        case 'updatedAt':
          return dir * (new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime());
      }
    });
  }, [rawItems, sortField, sortDir]);

  function handleSort(field: SortField, label: string) {
    const nextDir: SortDir =
      sortField === field && sortDir === 'ascending' ? 'descending' : 'ascending';
    setSortField(field);
    setSortDir(nextDir);
    setSortAnnouncement(`Sorted current page by ${label}, ${nextDir}, ${items.length} rows`);
  }

  const allChecked = items.length > 0 && items.every((i) => selected.has(i.id));
  const summary = summaryQuery.data;

  const activeFilterCount = Object.entries(filters).filter(
    ([k, v]) => v && !['page', 'pageSize', 'cursor'].includes(k),
  ).length;

  const listData = listQuery.data;
  const totalPages =
    listData?.total != null ? Math.max(1, Math.ceil(listData.total / pageSize)) : null;

  const enterNextCursor = (nextCursor: string) => {
    setCursorHistory((prev) => (cursor ? [...prev, cursor] : [...prev, '__PAGE1__']));
    updateSearchParams((next) => {
      next.set('cursor', nextCursor);
      next.delete('page');
    }, false);
  };

  const stepBackCursor = () => {
    if (cursorHistory.length === 0) {
      updateSearchParams((next) => {
        next.delete('cursor');
        next.set('page', '1');
      });
      return;
    }
    const prevStack = [...cursorHistory];
    const target = prevStack.pop()!;
    setCursorHistory(prevStack);
    updateSearchParams((next) => {
      if (target === '__PAGE1__') {
        next.delete('cursor');
        next.set('page', '1');
      } else {
        next.set('cursor', target);
        next.delete('page');
      }
    }, false);
  };

  const bulkBusy = bulkReviewMut.isPending || bulkLicenceMut.isPending || bulkClassifyMut.isPending;

  return (
    <>
      <PageHeader
        title="Question Bank Manager"
        subtitle="Inspect, filter, classify, verify, and curate questions across all exams. Only APPROVED + Content Verified + CLEARED/OWNED questions are publish-eligible."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/questions/import"
              className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <FileUp size={16} aria-hidden="true" /> Bulk Import Jobs
            </Link>
            <Link
              to="/questions/queues"
              className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <Inbox size={16} aria-hidden="true" /> Review & Error Queues
            </Link>
            <Link
              to="/questions/enrichment"
              className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <Sparkles size={16} className="text-amber-500" aria-hidden="true" /> AI & Hindi Studio
            </Link>
            <Link
              to="/questions/analytics"
              className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <BarChart3 size={16} aria-hidden="true" /> Analytics
            </Link>
            <Link
              to="/taxonomy"
              className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <FolderTree size={16} aria-hidden="true" /> Syllabus Tree
            </Link>
            {canWrite && (
              <>
                <Button variant="secondary" onClick={() => setAiModalOpen(true)}>
                  <Sparkles size={16} className="text-amber-500" aria-hidden="true" /> Generate AI
                </Button>
                <Link
                  to="/questions/new"
                  className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-brand-600"
                >
                  <Plus size={16} aria-hidden="true" /> New Question
                </Link>
              </>
            )}
          </div>
        }
      />

      <AiQuestionGeneratorModal
        open={aiModalOpen}
        onClose={() => setAiModalOpen(false)}
        onQuestionsSaved={refreshQuestionsAndSummary}
      />

      {/* Flat KPI Ledger Strip (GET /v1/admin/questions/summary) */}
      <section aria-label="Question bank summary metrics" className="mb-5">
        {summaryQuery.error ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200">
            <span>Unable to load Question Bank KPI summary.</span>
            <Button size="sm" variant="secondary" onClick={() => void summaryQuery.refetch()}>
              Retry Summary
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-2 divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white sm:grid-cols-3 lg:grid-cols-9 lg:divide-x lg:divide-y-0 dark:divide-slate-700 dark:border-slate-700 dark:bg-[#142039]">
            <button
              type="button"
              onClick={resetAllFilters}
              aria-pressed={activeFilterCount === 0}
              className={cx(
                'flex min-h-12 flex-col items-start justify-center px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60',
                activeFilterCount === 0 && 'bg-slate-50/90 dark:bg-slate-800/50',
              )}
            >
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Total</span>
              <span className="mt-0.5 text-lg font-extrabold tracking-tight tabular-nums">
                {summary ? summary.total.toLocaleString('en-IN') : '—'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setFilter('publishEligible', filters.publishEligible === 'true' ? '' : 'true')}
              aria-pressed={filters.publishEligible === 'true'}
              className={cx(
                'flex min-h-12 flex-col items-start justify-center px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60',
                filters.publishEligible === 'true' && 'bg-emerald-50/70 dark:bg-emerald-950/30',
              )}
            >
              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Publish-Eligible</span>
              <span className="mt-0.5 text-lg font-extrabold tracking-tight text-emerald-700 tabular-nums dark:text-emerald-300">
                {summary ? summary.publishEligible.toLocaleString('en-IN') : '—'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setFilter('status', filters.status === 'APPROVED' ? '' : 'APPROVED')}
              aria-pressed={filters.status === 'APPROVED'}
              className={cx(
                'flex min-h-12 flex-col items-start justify-center px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60',
                filters.status === 'APPROVED' && 'bg-emerald-50/50 dark:bg-emerald-950/20',
              )}
            >
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Approved</span>
              <span className="mt-0.5 text-lg font-extrabold tracking-tight tabular-nums">
                {summary ? summary.byStatus.APPROVED.toLocaleString('en-IN') : '—'}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                setFilter(
                  'status',
                  filters.status === 'IN_REVIEW' ? 'DRAFT' : filters.status === 'DRAFT' ? '' : 'IN_REVIEW',
                )
              }
              aria-pressed={filters.status === 'IN_REVIEW' || filters.status === 'DRAFT'}
              className={cx(
                'flex min-h-12 flex-col items-start justify-center px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60',
                (filters.status === 'IN_REVIEW' || filters.status === 'DRAFT') && 'bg-amber-50/70 dark:bg-amber-950/30',
              )}
            >
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Draft / Review</span>
              <span className="mt-0.5 text-lg font-extrabold tracking-tight tabular-nums">
                {summary ? (summary.byStatus.DRAFT + summary.byStatus.IN_REVIEW).toLocaleString('en-IN') : '—'}
              </span>
              {summary && (
                <span className="text-xs text-slate-500 tabular-nums">
                  {summary.byStatus.DRAFT.toLocaleString('en-IN')} D · {summary.byStatus.IN_REVIEW.toLocaleString('en-IN')} R
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setFilter('hasSolution', filters.hasSolution === 'false' ? '' : 'false')}
              aria-pressed={filters.hasSolution === 'false'}
              className={cx(
                'flex min-h-12 flex-col items-start justify-center px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60',
                filters.hasSolution === 'false' && 'bg-amber-50/70 dark:bg-amber-950/30',
              )}
            >
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Missing Solutions</span>
              <span className="mt-0.5 text-lg font-extrabold tracking-tight text-amber-700 tabular-nums dark:text-amber-300">
                {summary ? summary.missingSolutions.toLocaleString('en-IN') : '—'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setFilter('missingHindi', filters.missingHindi === 'true' ? '' : 'true')}
              aria-pressed={filters.missingHindi === 'true'}
              className={cx(
                'flex min-h-12 flex-col items-start justify-center px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60',
                filters.missingHindi === 'true' && 'bg-amber-50/70 dark:bg-amber-950/30',
              )}
            >
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Missing Hindi</span>
              <span className="mt-0.5 text-lg font-extrabold tracking-tight text-amber-700 tabular-nums dark:text-amber-300">
                {summary ? summary.missingHindi.toLocaleString('en-IN') : '—'}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                setFilter('classificationStatus', filters.classificationStatus === 'PENDING' ? '' : 'PENDING')
              }
              aria-pressed={filters.classificationStatus === 'PENDING'}
              className={cx(
                'flex min-h-12 flex-col items-start justify-center px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60',
                filters.classificationStatus === 'PENDING' && 'bg-indigo-50/70 dark:bg-indigo-950/30',
              )}
            >
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Pending Class.</span>
              <span className="mt-0.5 text-lg font-extrabold tracking-tight tabular-nums">
                {summary ? summary.pendingClassifications.toLocaleString('en-IN') : '—'}
              </span>
            </button>

            <Link
              to="/questions/queues?tab=errors"
              className="flex min-h-12 flex-col items-start justify-center px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
            >
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Open Error Reports</span>
              <span
                className={cx(
                  'mt-0.5 text-lg font-extrabold tracking-tight tabular-nums',
                  summary && summary.openErrorReports > 0 && 'text-rose-700 dark:text-rose-300',
                )}
              >
                {summary ? summary.openErrorReports.toLocaleString('en-IN') : '—'}
              </span>
            </Link>

            <Link
              to="/questions/import"
              className="flex min-h-12 flex-col items-start justify-center px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
            >
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Active Import Jobs</span>
              <span className="mt-0.5 text-lg font-extrabold tracking-tight tabular-nums">
                {summary ? summary.activeImportJobs.toLocaleString('en-IN') : '—'}
              </span>
            </Link>
          </div>
        )}
      </section>

      {/* Filter Bar */}
      <section
        aria-label="Filter questions"
        className="mb-4 space-y-3 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-700 dark:bg-[#142039]"
      >
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Search FTS, Ref ID, Tag, or SHA-256 Hash" className="min-w-[260px] flex-1">
            <SearchBar
              value={filters.q ?? ''}
              placeholder="e.g. PYQBOX-..., Newton's law, or 64-char SHA-256 hash"
              ariaLabel="Search questions by FTS query, refId, tag, or 64-char SHA-256 canonicalHash"
              onSubmit={(next) => setFilter('q', next)}
            />
          </Field>

          <Field label="Status" className="w-full sm:w-[155px]">
            <Select value={filters.status ?? ''} onChange={(e) => setFilter('status', e.target.value)}>
              <option value="">All statuses</option>
              {QUESTION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s.replace('_', ' ')}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Exam" className="w-full sm:w-[175px]">
            <Select value={filters.examId ?? ''} onChange={(e) => setFilter('examId', e.target.value)}>
              <option value="">All exams</option>
              {(tree?.exams ?? []).map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.nameEn}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Subject" className="w-full sm:w-[185px]">
            <Select value={filters.subjectId ?? ''} onChange={(e) => setFilter('subjectId', e.target.value)}>
              <option value="">All subjects</option>
              {availableSubjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nameEn}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Chapter" className="w-full sm:w-[185px]">
            <Select
              value={filters.chapterId ?? ''}
              disabled={!filters.subjectId || availableChapters.length === 0}
              onChange={(e) => setFilter('chapterId', e.target.value)}
            >
              <option value="">{filters.subjectId ? 'All chapters' : 'Select subject first'}</option>
              {availableChapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nameEn}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Topic" className="w-full sm:w-[185px]">
            <Select
              value={filters.topicId ?? ''}
              disabled={!filters.subjectId || availableTopics.length === 0}
              onChange={(e) => setFilter('topicId', e.target.value)}
            >
              <option value="">{filters.subjectId ? 'All topics' : 'Select subject first'}</option>
              {availableTopics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nameEn}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Exam Year (PYQ)" className="w-full sm:w-[140px]">
            <Input
              type="number"
              min={1980}
              max={2035}
              className="tabular-nums"
              value={examYearDraft}
              placeholder="e.g. 2024"
              onChange={(e) => {
                const v = e.target.value;
                setExamYearDraft(v);
                schedulePyqFilter('examYear', v, v.trim() === '');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  schedulePyqFilter('examYear', examYearDraft, true);
                }
              }}
              onBlur={() => schedulePyqFilter('examYear', examYearDraft, true)}
            />
          </Field>

          <Field label="Paper Name (PYQ)" className="w-full sm:w-[190px]">
            <Input
              value={paperNameDraft}
              placeholder="e.g. SSC CGL Tier-1"
              onChange={(e) => {
                const v = e.target.value;
                setPaperNameDraft(v);
                schedulePyqFilter('paperName', v, v.trim() === '');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  schedulePyqFilter('paperName', paperNameDraft, true);
                }
              }}
              onBlur={() => schedulePyqFilter('paperName', paperNameDraft, true)}
            />
          </Field>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => setShowMoreFilters((v) => !v)}
              aria-expanded={advancedOpen}
            >
              <Filter size={15} aria-hidden="true" />
              More Filters
              {activeSecondaryCount > 0 && (
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-800 tabular-nums dark:bg-amber-900/50 dark:text-amber-200">
                  {activeSecondaryCount}
                </span>
              )}
              {advancedOpen ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
            </Button>
          </div>
        </div>

        {advancedOpen && (
          <div className="grid gap-3 border-t border-slate-200 pt-3 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-6 dark:border-slate-700">
            {availableSubtopics.length > 0 && (
              <Field label="Subtopic">
                <Select value={filters.subtopicId ?? ''} onChange={(e) => setFilter('subtopicId', e.target.value)}>
                  <option value="">All subtopics</option>
                  {availableSubtopics.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.nameEn}
                    </option>
                  ))}
                </Select>
              </Field>
            )}

            <Field label="Difficulty">
              <Select value={filters.difficulty ?? ''} onChange={(e) => setFilter('difficulty', e.target.value)}>
                <option value="">Any difficulty</option>
                {DIFFICULTIES.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Question Type">
              <Select value={filters.type ?? ''} onChange={(e) => setFilter('type', e.target.value)}>
                <option value="">All types</option>
                {QUESTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {formatTypeLabel(t)}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Licence Status">
              <Select value={filters.licenceStatus ?? ''} onChange={(e) => setFilter('licenceStatus', e.target.value)}>
                <option value="">All licences</option>
                {LICENCE_STATUSES.map((ls) => (
                  <option key={ls} value={ls}>
                    {ls.replace('_', ' ')}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Content Verified">
              <Select value={filters.contentVerified ?? ''} onChange={(e) => setFilter('contentVerified', e.target.value)}>
                <option value="">Any verification</option>
                <option value="true">Verified only</option>
                <option value="false">Unverified only</option>
              </Select>
            </Field>

            <Field label="Publish Eligible">
              <Select value={filters.publishEligible ?? ''} onChange={(e) => setFilter('publishEligible', e.target.value)}>
                <option value="">Any eligibility</option>
                <option value="true">Publish-Eligible only</option>
                <option value="false">Gated / Ineligible</option>
              </Select>
            </Field>

            <Field label="Solution Coverage">
              <Select value={filters.hasSolution ?? ''} onChange={(e) => setFilter('hasSolution', e.target.value)}>
                <option value="">Any solution state</option>
                <option value="true">Has solution</option>
                <option value="false">Missing solution</option>
              </Select>
            </Field>

            <Field label="Hindi Coverage">
              <Select value={filters.missingHindi ?? ''} onChange={(e) => setFilter('missingHindi', e.target.value)}>
                <option value="">All languages</option>
                <option value="true">Missing Hindi only</option>
                <option value="false">Has Hindi text</option>
              </Select>
            </Field>

            <Field label="Classification Status">
              <Select
                value={filters.classificationStatus ?? ''}
                onChange={(e) => setFilter('classificationStatus', e.target.value)}
              >
                <option value="">Any classification</option>
                {CLASSIFICATION_STATUSES.map((cs) => (
                  <option key={cs} value={cs}>
                    {cs}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Images / Diagrams">
              <Select value={filters.hasImages ?? ''} onChange={(e) => setFilter('hasImages', e.target.value)}>
                <option value="">Any images</option>
                <option value="true">Has images</option>
                <option value="false">No images</option>
              </Select>
            </Field>

            <Field label="Import Job ID">
              <Input
                value={filters.importJobId ?? ''}
                onChange={(e) => setFilter('importJobId', e.target.value.trim())}
                placeholder="Filter by importJobId"
              />
            </Field>
          </div>
        )}

        {(activeFilterCount > 0 || cursor) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-700/70">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-slate-500">Active:</span>
              {filters.examYear && (
                <button
                  type="button"
                  onClick={() => setFilter('examYear', '')}
                  className="inline-flex min-h-9 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
                >
                  PYQ Year: {filters.examYear} ×
                </button>
              )}
              {filters.paperName && (
                <button
                  type="button"
                  onClick={() => setFilter('paperName', '')}
                  className="inline-flex min-h-9 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
                >
                  Paper: {filters.paperName} ×
                </button>
              )}
              {filters.importJobId && (
                <button
                  type="button"
                  onClick={() => setFilter('importJobId', '')}
                  className="inline-flex min-h-9 items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800"
                >
                  job:{filters.importJobId.slice(0, 10)}… ×
                </button>
              )}
              {filters.importBatchId && (
                <button
                  type="button"
                  onClick={() => setFilter('importBatchId', '')}
                  className="inline-flex min-h-9 items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800"
                >
                  batch:{filters.importBatchId.slice(0, 10)}… ×
                </button>
              )}
              {filters.subtopicId && (
                <button
                  type="button"
                  onClick={() => setFilter('subtopicId', '')}
                  className="inline-flex min-h-9 items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800"
                >
                  subtopic:{filters.subtopicId.slice(0, 10)}… ×
                </button>
              )}
              {cursor && <Badge tone="blue">Cursor mode</Badge>}
            </div>
            <Button size="sm" variant="ghost" onClick={resetAllFilters}>
              Reset all filters
            </Button>
          </div>
        )}
      </section>

      {bulkMessage && (
        <div
          role="status"
          className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm dark:border-slate-700 dark:bg-[#142039]"
        >
          <span>{bulkMessage}</span>
          <Button size="sm" variant="ghost" onClick={() => setBulkMessage('')}>
            Dismiss
          </Button>
        </div>
      )}
      <ErrorBox error={bulkReviewMut.error || bulkLicenceMut.error || bulkClassifyMut.error} />

      {/* Visually-hidden live announcement for sortable table headers */}
      <div role="status" aria-live="polite" className="sr-only">
        {sortAnnouncement}
      </div>

      {/* Main Question Bank Ledger Table */}
      {listQuery.isLoading ? (
        <p role="status" className="py-8 text-sm text-slate-600 dark:text-slate-300">
          Loading questions…
        </p>
      ) : listQuery.error ? (
        <div className="space-y-3">
          <ErrorBox error={listQuery.error} />
          <Button variant="secondary" disabled={listQuery.isFetching} onClick={() => void listQuery.refetch()}>
            Retry loading questions
          </Button>
        </div>
      ) : items.length === 0 ? (
        <Empty>
          No questions match these filters. Adjust your search or{' '}
          <button type="button" onClick={resetAllFilters} className="font-semibold text-amber-700 underline dark:text-amber-300">
            reset filters
          </button>
          .
        </Empty>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="questions-ledger-caption"
          className="data-table-scroll relative max-h-[68vh] w-full min-w-0 overflow-auto overscroll-contain rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
        >
          <table className="min-w-[1040px] w-full border-separate border-spacing-0 text-left text-sm tabular-nums">
            <caption id="questions-ledger-caption" className="sr-only">
              Question Bank Ledger showing filtered questions, syllabus placement, coverage, review status, and publication gate
            </caption>
            <thead className="sticky top-0 z-10 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:bg-slate-800/95 dark:text-slate-300">
              <tr>
                {canBulk && (
                  <th scope="col" className="w-12 border-b border-slate-200 px-2 py-2 text-center dark:border-slate-700">
                    <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
                      <input
                        type="checkbox"
                        checked={allChecked}
                        onChange={() => setSelected(allChecked ? new Set() : new Set(items.map((i) => i.id)))}
                        aria-label="Select all visible questions"
                        className="h-4 w-4 rounded accent-amber-500"
                      />
                    </label>
                  </th>
                )}
                <th
                  scope="col"
                  aria-sort={sortField === 'refId' ? sortDir : undefined}
                  className="border-b border-slate-200 p-0 dark:border-slate-700"
                >
                  <button
                    type="button"
                    aria-description="Sortable"
                    onClick={() => handleSort('refId', 'Ref ID')}
                    className="flex min-h-11 w-full items-center justify-between gap-1.5 px-3 py-2 text-left font-semibold uppercase tracking-wide hover:bg-slate-100 dark:hover:bg-slate-700/60"
                  >
                    <span>Ref ID & Syllabus</span>
                    {sortField === 'refId' ? (
                      sortDir === 'ascending' ? (
                        <ArrowUp size={13} aria-hidden="true" />
                      ) : (
                        <ArrowDown size={13} aria-hidden="true" />
                      )
                    ) : (
                      <ArrowUpDown size={13} className="opacity-40" aria-hidden="true" />
                    )}
                  </button>
                </th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5 whitespace-nowrap dark:border-slate-700">
                  Prompt
                </th>
                <th
                  scope="col"
                  aria-sort={sortField === 'difficulty' ? sortDir : undefined}
                  className="border-b border-slate-200 p-0 dark:border-slate-700"
                >
                  <button
                    type="button"
                    aria-description="Sortable"
                    onClick={() => handleSort('difficulty', 'Difficulty')}
                    className="flex min-h-11 w-full items-center justify-between gap-1.5 px-3 py-2 text-left font-semibold uppercase tracking-wide hover:bg-slate-100 dark:hover:bg-slate-700/60"
                  >
                    <span>Type & Diff</span>
                    {sortField === 'difficulty' ? (
                      sortDir === 'ascending' ? (
                        <ArrowUp size={13} aria-hidden="true" />
                      ) : (
                        <ArrowDown size={13} aria-hidden="true" />
                      )
                    ) : (
                      <ArrowUpDown size={13} className="opacity-40" aria-hidden="true" />
                    )}
                  </button>
                </th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5 whitespace-nowrap dark:border-slate-700">
                  Coverage
                </th>
                <th
                  scope="col"
                  aria-sort={sortField === 'status' ? sortDir : undefined}
                  className="border-b border-slate-200 p-0 dark:border-slate-700"
                >
                  <button
                    type="button"
                    aria-description="Sortable"
                    onClick={() => handleSort('status', 'Status')}
                    className="flex min-h-11 w-full items-center justify-between gap-1.5 px-3 py-2 text-left font-semibold uppercase tracking-wide hover:bg-slate-100 dark:hover:bg-slate-700/60"
                  >
                    <span>Status & Gate</span>
                    {sortField === 'status' ? (
                      sortDir === 'ascending' ? (
                        <ArrowUp size={13} aria-hidden="true" />
                      ) : (
                        <ArrowDown size={13} aria-hidden="true" />
                      )
                    ) : (
                      <ArrowUpDown size={13} className="opacity-40" aria-hidden="true" />
                    )}
                  </button>
                </th>
                <th
                  scope="col"
                  aria-sort={sortField === 'updatedAt' ? sortDir : undefined}
                  className="border-b border-slate-200 p-0 dark:border-slate-700"
                >
                  <button
                    type="button"
                    aria-description="Sortable"
                    onClick={() => handleSort('updatedAt', 'Updated date')}
                    className="flex min-h-11 w-full items-center justify-between gap-1.5 px-3 py-2 text-left font-semibold uppercase tracking-wide hover:bg-slate-100 dark:hover:bg-slate-700/60"
                  >
                    <span>Updated</span>
                    {sortField === 'updatedAt' ? (
                      sortDir === 'ascending' ? (
                        <ArrowUp size={13} aria-hidden="true" />
                      ) : (
                        <ArrowDown size={13} aria-hidden="true" />
                      )
                    ) : (
                      <ArrowUpDown size={13} className="opacity-40" aria-hidden="true" />
                    )}
                  </button>
                </th>
                <th scope="col" className="border-b border-slate-200 px-3 py-2.5 text-right whitespace-nowrap dark:border-slate-700">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
              {items.map((q) => {
                const isSelected = selected.has(q.id);
                const hasImg = Boolean(
                  q.imageUrl || q.solutionImageUrl || q._count.assets > 0 || q.options.some((o) => Boolean(o.imageUrl)),
                );
                const syllabusPath = [
                  q.exam?.nameEn,
                  q.subject?.nameEn,
                  q.chapter?.nameEn,
                  q.topic?.nameEn,
                  q.subtopic?.nameEn,
                ]
                  .filter(Boolean)
                  .join(' › ');

                return (
                  <tr
                    key={q.id}
                    className={cx(
                      'transition-colors even:bg-slate-50/50 hover:bg-amber-50/40 dark:even:bg-slate-800/30 dark:hover:bg-slate-800/70',
                      isSelected && 'bg-amber-50/70 dark:bg-amber-950/25',
                    )}
                  >
                    {canBulk && (
                      <td className="border-b border-slate-100 px-2 py-2 text-center align-top dark:border-slate-700/60">
                        <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => {
                              const next = new Set(selected);
                              if (next.has(q.id)) next.delete(q.id);
                              else next.add(q.id);
                              setSelected(next);
                            }}
                            aria-label={`Select question ${q.refId ?? q.id}`}
                            className="h-4 w-4 rounded accent-amber-500"
                          />
                        </label>
                      </td>
                    )}

                    <td className="max-w-[175px] border-b border-slate-100 px-3 py-3 align-top dark:border-slate-700/60">
                      <div className="flex items-center gap-1.5">
                        <span
                          title={q.refId ?? q.id}
                          className="max-w-[140px] truncate font-mono text-xs font-bold text-slate-900 dark:text-slate-100"
                        >
                          {q.refId ?? q.id.slice(0, 10)}
                        </span>
                        <span className="shrink-0 text-xs text-slate-500">v{q.version}</span>
                        {q.canonicalQuestionId && <Badge tone="amber">Merged</Badge>}
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-slate-600 dark:text-slate-300">
                        {syllabusPath || q.subject.nameEn}
                      </p>
                    </td>

                    <td className="max-w-[290px] border-b border-slate-100 px-3 py-3 align-top dark:border-slate-700/60">
                      <button
                        type="button"
                        onClick={() => setInspectId(q.id)}
                        className="block w-full text-left hover:text-amber-700 focus-visible:outline-2 focus-visible:outline-amber-500 dark:hover:text-amber-300"
                      >
                        <p className="line-clamp-2 font-medium text-slate-900 dark:text-slate-100">
                          <MathText text={q.textEn} inline />
                        </p>
                      </button>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        {q.passageId && <Badge tone="indigo">Passage</Badge>}
                        {(q.sources?.length ?? 0) > 0 && (
                          <>
                            {q.sources!.slice(0, 2).map((src) => {
                              const label =
                                [src.examYear, src.paperName].filter(Boolean).join(' · ') || src.examSlug;
                              const fullTitle = [
                                src.examSlug,
                                src.examYear,
                                src.paperName,
                                src.shiftLabel,
                                src.sourceQuestionId,
                              ]
                                .filter(Boolean)
                                .join(' · ');
                              return (
                                <Badge
                                  key={src.id}
                                  tone="amber"
                                  className="max-w-[210px] truncate normal-case"
                                >
                                  <span title={fullTitle} className="truncate">
                                    {label}
                                  </span>
                                </Badge>
                              );
                            })}
                            {q.sources!.length > 2 && (
                              <Badge tone="gray">+{q.sources!.length - 2} PYQ</Badge>
                            )}
                          </>
                        )}
                        {q.tags.slice(0, 2).map((tag) => (
                          <span
                            key={tag}
                            className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          >
                            {tag}
                          </span>
                        ))}
                        {q.attemptCount > 0 && (
                          <span className="text-xs text-slate-500">
                            {q.attemptCount} att
                            {q.empiricalAccuracy != null ? ` · ${Math.round(q.empiricalAccuracy * 100)}%` : ''}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="border-b border-slate-100 px-3 py-3 align-top whitespace-nowrap dark:border-slate-700/60">
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {formatTypeLabel(q.type)}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <Badge
                          tone={
                            q.difficulty === 'EASY' ? 'green' : q.difficulty === 'HARD' ? 'red' : 'amber'
                          }
                        >
                          {q.difficulty}
                        </Badge>
                        <span className="text-xs text-slate-500">
                          +{q.marks}/-{q.negativeMarks}
                        </span>
                      </div>
                    </td>

                    <td className="border-b border-slate-100 px-3 py-3 align-top dark:border-slate-700/60">
                      <div className="flex max-w-[190px] flex-wrap gap-1">
                        <Badge tone={q.textHi ? 'green' : 'amber'}>
                          {q.textHi ? 'HI ✓' : 'EN only'}
                        </Badge>
                        {q.solutionImageUrl ? (
                          <Badge tone="blue">Sol Img</Badge>
                        ) : filters.hasSolution === 'true' ? (
                          <Badge tone="green">Sol ✓</Badge>
                        ) : filters.hasSolution === 'false' ? (
                          <Badge tone="amber">No Sol</Badge>
                        ) : null}
                        {hasImg && (
                          <Badge tone="indigo">
                            Img{q._count.assets > 0 ? ` (${q._count.assets})` : ''}
                          </Badge>
                        )}
                        {q._count.classifications > 0 && (
                          <Badge tone="gray">Cls {q._count.classifications}</Badge>
                        )}
                        {q._count.sources > 0 && (
                          <Badge tone="gray">Src {q._count.sources}</Badge>
                        )}
                        {q._count.errorReports > 0 && (
                          <Badge tone="red">Err {q._count.errorReports}</Badge>
                        )}
                      </div>
                    </td>

                    <td className="border-b border-slate-100 px-3 py-3 align-top dark:border-slate-700/60">
                      <div className="flex max-w-[200px] flex-wrap gap-1">
                        <Badge tone={statusTone(q.status)}>{q.status.replace('_', ' ')}</Badge>
                        <Badge tone={q.contentVerified ? 'green' : 'gray'}>
                          {q.contentVerified ? 'Verified' : 'Unverified'}
                        </Badge>
                        <Badge tone={LICENCE_TONES[q.licenceStatus]}>{q.licenceStatus}</Badge>
                        {q.publishEligible && (
                          <Badge tone="emerald">Publishable</Badge>
                        )}
                      </div>
                    </td>

                    <td className="border-b border-slate-100 px-3 py-3 align-top text-xs whitespace-nowrap text-slate-600 dark:border-slate-700/60 dark:text-slate-300">
                      {fmtDate(q.updatedAt)}
                    </td>

                    <td className="border-b border-slate-100 px-3 py-2.5 text-right align-top whitespace-nowrap dark:border-slate-700/60">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setInspectId(q.id)}
                          aria-label={`Preview question ${q.refId ?? q.id}`}
                        >
                          <Eye size={14} aria-hidden="true" />
                          Preview
                        </Button>
                        <Link
                          to={`/questions/${q.id}`}
                          aria-label={`Edit question ${q.refId ?? q.id}`}
                          className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                        >
                          <Pencil size={13} aria-hidden="true" />
                          Edit
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination Bar: Page Mode + Keyset Cursor Mode + Page Size */}
      {listData && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm dark:border-slate-700 dark:bg-[#142039]">
          <div className="flex flex-wrap items-center gap-3">
            {cursor ? (
              <span className="text-slate-700 tabular-nums dark:text-slate-200">
                Keyset cursor mode · Showing {items.length} row(s) after cursor{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs dark:bg-slate-800">
                  {cursor.slice(0, 10)}…
                </code>
              </span>
            ) : (
              <span className="text-slate-700 tabular-nums dark:text-slate-200">
                {(listData.total ?? 0).toLocaleString('en-IN')} total · Page {page.toLocaleString('en-IN')} of{' '}
                {(totalPages ?? 1).toLocaleString('en-IN')}
              </span>
            )}

            <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <label htmlFor={rowsSelectId}>Rows</label>
              <Select
                id={rowsSelectId}
                value={String(pageSize)}
                onChange={(e) => {
                  const nextSize = e.target.value;
                  updateSearchParams((next) => {
                    next.set('pageSize', nextSize);
                    next.delete('page');
                  });
                }}
                className="min-h-11 w-24 py-1 text-xs"
              >
                <option value="25">25</option>
                <option value="50">50</option>
                <option value="100">100</option>
              </Select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {cursor ? (
              <>
                <Button size="sm" variant="secondary" onClick={stepBackCursor}>
                  Previous Batch
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    updateSearchParams((next) => {
                      next.delete('cursor');
                      next.set('page', '1');
                    })
                  }
                >
                  Back to Page 1
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={!listData.hasMore || !listData.nextCursor || listQuery.isFetching}
                  onClick={() => listData.nextCursor && enterNextCursor(listData.nextCursor)}
                >
                  Load Next Page →
                </Button>
              </>
            ) : (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page <= 1 || listQuery.isFetching}
                  onClick={() => setFilter('page', String(page - 1))}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!listData.hasMore || listQuery.isFetching}
                  onClick={() => setFilter('page', String(page + 1))}
                >
                  Next
                </Button>
                {listData.hasMore && listData.nextCursor && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={listQuery.isFetching}
                    onClick={() => listData.nextCursor && enterNextCursor(listData.nextCursor)}
                  >
                    Continue via Keyset Cursor →
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Sticky Selection Bulk Action Bar */}
      {selected.size > 0 && canBulk && (
        <div
          role="region"
          aria-label="Bulk actions for selected questions"
          className="sticky bottom-3 z-20 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-white/95 px-4 py-3 shadow-lg backdrop-blur-sm dark:border-amber-600/70 dark:bg-[#142039]/95"
        >
          <div className="space-y-0.5">
            <p className="text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
              {selected.size} question(s) selected
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Publication Gate: <span className="font-semibold">APPROVED + Content Verified + Licence CLEARED or OWNED</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canWrite && (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={bulkBusy}
                  onClick={() =>
                    setLicenceModal({
                      licenceStatus: '',
                      contentVerified: 'keep',
                      licence: '',
                      note: '',
                    })
                  }
                >
                  <ShieldAlert size={14} aria-hidden="true" /> Set Licence Status
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={bulkBusy}
                  onClick={() =>
                    setClassifyModal({
                      examId: filters.examId ?? '',
                      subjectId: filters.subjectId ?? allSubjects[0]?.id ?? '',
                      chapterId: filters.chapterId ?? '',
                      topicId: filters.topicId ?? '',
                      subtopicId: filters.subtopicId ?? '',
                      status: 'VERIFIED',
                      isPrimary: true,
                      syncPrimaryQuestionColumns: true,
                    })
                  }
                >
                  <Tag size={14} aria-hidden="true" /> Bulk Classify
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={bulkBusy}
                  onClick={() => bulkLicenceMut.mutate({ ids: [...selected], contentVerified: true })}
                >
                  <ShieldCheck size={14} aria-hidden="true" /> Verify Content
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={bulkBusy}
                  onClick={() => bulkReviewMut.mutate({ action: 'SUBMIT' })}
                >
                  Send to Review
                </Button>
              </>
            )}

            {canReview && (
              <>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={bulkBusy}
                  onClick={() => bulkReviewMut.mutate({ action: 'APPROVE' })}
                >
                  <CheckCircle2 size={14} aria-hidden="true" /> Approve
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={bulkBusy}
                  onClick={() => setRejectModal({ note: '' })}
                >
                  Reject
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={bulkBusy}
                  onClick={() => setRetireConfirmOpen(true)}
                >
                  Retire
                </Button>
              </>
            )}

            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
          </div>
        </div>
      )}

      {/* Question Inspector Native Dialog */}
      <QuestionInspectorDialog
        questionId={inspectId}
        onClose={() => setInspectId(null)}
        onMutated={(msg) => setBulkMessage(msg)}
      />

      {/* Bulk Set Licence Status Dialog */}
      <NativeModalDialog
        open={Boolean(licenceModal)}
        onClose={() => setLicenceModal(null)}
        title={`Licence & Content Verification (${selected.size} selected)`}
        subtitle="Publication requires Status APPROVED, Content Verified = true, and Licence Status CLEARED or OWNED."
        footer={
          licenceModal && (
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={bulkLicenceMut.isPending} onClick={() => setLicenceModal(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={
                  bulkLicenceMut.isPending ||
                  (!licenceModal.licenceStatus &&
                    licenceModal.contentVerified === 'keep' &&
                    !licenceModal.licence.trim())
                }
                onClick={() => {
                  bulkLicenceMut.mutate({
                    ids: [...selected],
                    ...(licenceModal.licenceStatus ? { licenceStatus: licenceModal.licenceStatus } : {}),
                    ...(licenceModal.contentVerified !== 'keep'
                      ? { contentVerified: licenceModal.contentVerified === 'true' }
                      : {}),
                    ...(licenceModal.licence.trim() ? { licence: licenceModal.licence.trim() } : {}),
                    ...(licenceModal.note.trim() ? { note: licenceModal.note.trim() } : {}),
                  });
                }}
              >
                {bulkLicenceMut.isPending ? 'Updating…' : 'Apply Licence Update'}
              </Button>
            </div>
          )
        }
      >
        {licenceModal && (
          <div className="space-y-4">
            <ErrorBox error={bulkLicenceMut.error} />
            <Field label="Licence Status">
              <Select
                value={licenceModal.licenceStatus}
                onChange={(e) =>
                  setLicenceModal({ ...licenceModal, licenceStatus: e.target.value as '' | LicenceStatus })
                }
              >
                <option value="">Keep current licence status</option>
                {LICENCE_STATUSES.map((ls) => (
                  <option key={ls} value={ls}>
                    {ls}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Content Verification">
              <Select
                value={licenceModal.contentVerified}
                onChange={(e) =>
                  setLicenceModal({
                    ...licenceModal,
                    contentVerified: e.target.value as 'keep' | 'true' | 'false',
                  })
                }
              >
                <option value="keep">Keep current verification flag</option>
                <option value="true">Mark Content Verified (true)</option>
                <option value="false">Mark Unverified (false)</option>
              </Select>
            </Field>
            <Field label="Licence Attribution / Name (optional)">
              <Input
                value={licenceModal.licence}
                onChange={(e) => setLicenceModal({ ...licenceModal, licence: e.target.value })}
                placeholder="e.g. Official PYQ Public Domain / Testwise Original"
              />
            </Field>
            <Field label="Audit Note (optional)">
              <Input
                value={licenceModal.note}
                onChange={(e) => setLicenceModal({ ...licenceModal, note: e.target.value })}
                placeholder="Reason for licence clearance or restriction"
              />
            </Field>
          </div>
        )}
      </NativeModalDialog>

      {/* Bulk Classify Dialog */}
      <NativeModalDialog
        open={Boolean(classifyModal)}
        onClose={() => setClassifyModal(null)}
        title={`Bulk Classify (${selected.size} selected)`}
        subtitle="Assign canonical syllabus taxonomy and verification status across selected questions."
        footer={
          classifyModal && (
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={bulkClassifyMut.isPending} onClick={() => setClassifyModal(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={bulkClassifyMut.isPending || !classifyModal.subjectId}
                onClick={() =>
                  bulkClassifyMut.mutate({
                    questionIds: [...selected],
                    examId: classifyModal.examId || null,
                    subjectId: classifyModal.subjectId,
                    chapterId: classifyModal.chapterId || null,
                    topicId: classifyModal.topicId || null,
                    subtopicId: classifyModal.subtopicId || null,
                    status: classifyModal.status,
                    isPrimary: classifyModal.isPrimary,
                    syncPrimaryQuestionColumns: classifyModal.syncPrimaryQuestionColumns,
                  })
                }
              >
                {bulkClassifyMut.isPending ? 'Classifying…' : 'Apply Classification'}
              </Button>
            </div>
          )
        }
      >
        {classifyModal && (
          <div className="space-y-4">
            <ErrorBox error={bulkClassifyMut.error} />
            <Field label="Exam (optional)">
              <Select
                value={classifyModal.examId}
                onChange={(e) => setClassifyModal({ ...classifyModal, examId: e.target.value })}
              >
                <option value="">No specific exam</option>
                {(tree?.exams ?? []).map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.nameEn}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Subject (required)">
              <Select
                value={classifyModal.subjectId}
                onChange={(e) =>
                  setClassifyModal({
                    ...classifyModal,
                    subjectId: e.target.value,
                    chapterId: '',
                    topicId: '',
                    subtopicId: '',
                  })
                }
              >
                <option value="">Select subject…</option>
                {allSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nameEn}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Chapter (optional)">
              <Select
                value={classifyModal.chapterId}
                disabled={!classifyModal.subjectId || modalChapters.length === 0}
                onChange={(e) =>
                  setClassifyModal({
                    ...classifyModal,
                    chapterId: e.target.value,
                    topicId: '',
                    subtopicId: '',
                  })
                }
              >
                <option value="">No chapter</option>
                {modalChapters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nameEn}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Topic (optional)">
              <Select
                value={classifyModal.topicId}
                disabled={!classifyModal.subjectId || modalTopics.length === 0}
                onChange={(e) =>
                  setClassifyModal({
                    ...classifyModal,
                    topicId: e.target.value,
                    subtopicId: '',
                  })
                }
              >
                <option value="">No topic</option>
                {modalTopics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nameEn}
                  </option>
                ))}
              </Select>
            </Field>
            {modalSubtopics.length > 0 && (
              <Field label="Subtopic (optional)">
                <Select
                  value={classifyModal.subtopicId}
                  onChange={(e) => setClassifyModal({ ...classifyModal, subtopicId: e.target.value })}
                >
                  <option value="">No subtopic</option>
                  {modalSubtopics.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.nameEn}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Classification Status">
              <Select
                value={classifyModal.status}
                onChange={(e) =>
                  setClassifyModal({ ...classifyModal, status: e.target.value as ClassificationStatus })
                }
              >
                {CLASSIFICATION_STATUSES.map((cs) => (
                  <option key={cs} value={cs}>
                    {cs}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="space-y-2 pt-1 text-sm">
              <label className="flex min-h-11 items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={classifyModal.isPrimary}
                  onChange={(e) => setClassifyModal({ ...classifyModal, isPrimary: e.target.checked })}
                  className="h-4 w-4 rounded accent-amber-500"
                />
                <span>Set as Primary classification</span>
              </label>
              <label className="flex min-h-11 items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={classifyModal.syncPrimaryQuestionColumns}
                  onChange={(e) =>
                    setClassifyModal({ ...classifyModal, syncPrimaryQuestionColumns: e.target.checked })
                  }
                  className="h-4 w-4 rounded accent-amber-500"
                />
                <span>Sync primary taxonomy columns on Question rows</span>
              </label>
            </div>
          </div>
        )}
      </NativeModalDialog>

      {/* Bulk Reject Dialog */}
      <NativeModalDialog
        open={Boolean(rejectModal)}
        onClose={() => setRejectModal(null)}
        title={`Reject ${selected.size} question(s)`}
        subtitle="Only IN_REVIEW questions can be rejected; others will be reported as skipped."
        footer={
          rejectModal && (
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={bulkReviewMut.isPending} onClick={() => setRejectModal(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                disabled={rejectModal.note.trim().length < 3 || bulkReviewMut.isPending}
                onClick={() => bulkReviewMut.mutate({ action: 'REJECT', note: rejectModal.note.trim() })}
              >
                {bulkReviewMut.isPending ? 'Rejecting…' : 'Reject Selected'}
              </Button>
            </div>
          )
        }
      >
        {rejectModal && (
          <Field label="Reason for rejection (min 3 characters)">
            <Input
              autoFocus
              value={rejectModal.note}
              onChange={(e) => setRejectModal({ note: e.target.value })}
              placeholder="Shown to question author"
            />
          </Field>
        )}
      </NativeModalDialog>

      {/* Bulk Retire Confirmation Dialog */}
      <NativeModalDialog
        open={retireConfirmOpen}
        onClose={() => setRetireConfirmOpen(false)}
        title={`Retire ${selected.size} question(s)?`}
        subtitle="Retired questions are removed from publish-eligible practice and test pools until reopened."
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              disabled={bulkReviewMut.isPending}
              onClick={() => setRetireConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={bulkReviewMut.isPending}
              onClick={() => bulkReviewMut.mutate({ action: 'RETIRE' })}
            >
              {bulkReviewMut.isPending ? 'Retiring…' : 'Confirm Retire'}
            </Button>
          </div>
        }
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Only currently APPROVED questions transition to RETIRED; questions in other statuses are skipped cleanly.
        </p>
      </NativeModalDialog>
    </>
  );
}
