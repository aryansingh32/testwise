import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ErrorReportStatus, LicenceStatus, QuestionStatus } from '@testwise/shared';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  GitMerge,
  ImageIcon,
  MessageSquareWarning,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Unlink,
  X,
  XCircle,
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
import { MathText } from '../components/MathText';
import { formatAnswerSpecSummary, QuestionFullPreview } from '../components/QuestionContentRenderer';
import {
  Badge,
  Button,
  Empty,
  ErrorBox,
  Field,
  fmtDate,
  Input,
  PageHeader,
  Pager,
  SearchBar,
  Select,
  statusTone,
  TabBar,
  Textarea,
  Toggle,
  cx,
} from '../components/ui';
import { can } from '../lib/api';
import { useQuestionSummary, useTaxonomyTree } from '../lib/hooks';
import {
  questionBankApi,
  type AdminQuestionDetail,
  type AdminQuestionListItem,
  type BulkReviewAction,
  type DuplicateGroupDto,
  type DuplicatesResponseDto,
  type ErrorReportDto,
  type ErrorReportsResponseDto,
  type QuestionListResponse,
} from '../lib/question-bank';

type QueueTab = 'verification' | 'duplicates' | 'reports';

const LICENCE_TONES: Record<LicenceStatus, 'gray' | 'amber' | 'green' | 'red' | 'blue'> = {
  UNVERIFIED: 'gray',
  PENDING_REVIEW: 'amber',
  CLEARED: 'green',
  RESTRICTED: 'red',
  OWNED: 'blue',
};

const REPORT_STATUS_TONES: Record<ErrorReportStatus, 'red' | 'amber' | 'green' | 'gray'> = {
  OPEN: 'red',
  TRIAGED: 'amber',
  FIXED: 'green',
  DISMISSED: 'gray',
};

const REPORT_STATUS_LABELS: Record<ErrorReportStatus, string> = {
  OPEN: 'Open',
  TRIAGED: 'Triaged',
  FIXED: 'Fixed / Resolved',
  DISMISSED: 'Dismissed',
};

function parseQueueTab(raw: string | null): QueueTab {
  if (raw === 'duplicates' || raw === 'reports') return raw;
  return 'verification';
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function NativeQueueDialog({
  open,
  onClose,
  title,
  subtitle,
  lightDismiss = false,
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  lightDismiss?: boolean;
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
      onClose={() => {
        const dialog = dialogRef.current;
        if (dialog) dialog.returnValue = '';
        onClose();
      }}
      onPointerDown={(e) => {
        if (!lightDismiss) return;
        const el = dialogRef.current;
        pressedOutsideRef.current = !!el && e.target === el && isOutside(e, el);
      }}
      onPointerUp={(e) => {
        if (!lightDismiss) return;
        const el = dialogRef.current;
        if (el && e.target === el && pressedOutsideRef.current && isOutside(e, el)) {
          el.close();
        }
        pressedOutsideRef.current = false;
      }}
      className="m-auto max-h-[90dvh] w-[min(95vw,600px)] overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/75 dark:border-slate-700 dark:bg-[#142039] dark:text-slate-100"
    >
      {open && (
        <div className="flex max-h-[90dvh] flex-col">
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-700">
            <div className="min-w-0 flex-1">
              <h1 id={titleId} className="break-words text-lg font-bold tracking-tight">
                {title}
              </h1>
              {subtitle && <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{subtitle}</p>}
            </div>
            <form method="dialog">
              <button
                type="submit"
                aria-label="Close dialog"
                className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </form>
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

function VerificationQueueTab({ onNotice }: { onNotice: (msg: string) => void }) {
  const qc = useQueryClient();
  const canWrite = can('content.write');
  const canReview = can('content.review');
  const queueCaptionId = useId();

  const [q, setQ] = useState('');
  const [status, setStatus] = useState<string>('IN_REVIEW');
  const [unverifiedOnly, setUnverifiedOnly] = useState(true);
  const [hasImages, setHasImages] = useState<string>('');
  const [examId, setExamId] = useState<string>('');
  const [subjectId, setSubjectId] = useState<string>('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewLang, setPreviewLang] = useState<'en' | 'hi' | 'both'>('both');
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [actionError, setActionError] = useState<unknown>(null);

  const { data: tree } = useTaxonomyTree();

  const listQuery = useQuery<QuestionListResponse>({
    queryKey: [
      'questions',
      'verification-queue',
      { q, status, unverifiedOnly, hasImages, examId, subjectId, page, pageSize },
    ],
    queryFn: () =>
      questionBankApi.list({
        q: q || undefined,
        status: status || undefined,
        contentVerified: unverifiedOnly ? false : undefined,
        hasImages: hasImages === '' ? undefined : hasImages === 'true',
        examId: examId || undefined,
        subjectId: subjectId || undefined,
        page,
        pageSize,
      }),
  });

  const items = listQuery.data?.items ?? [];

  useEffect(() => {
    if (items.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !items.some((item) => item.id === selectedId)) {
      setSelectedId(items[0].id);
    }
  }, [items, selectedId]);

  useEffect(() => {
    setRejecting(false);
    setRejectReason('');
    setActionError(null);
  }, [selectedId]);

  const detailQuery = useQuery<AdminQuestionDetail>({
    queryKey: ['question', 'detail', selectedId],
    queryFn: () => questionBankApi.getById(selectedId!),
    enabled: Boolean(selectedId),
  });

  const refreshQueue = () => {
    void qc.invalidateQueries({ queryKey: ['questions'] });
    void qc.invalidateQueries({ queryKey: ['questions', 'summary'] });
    if (selectedId) void qc.invalidateQueries({ queryKey: ['question', 'detail', selectedId] });
  };

  const verifyMut = useMutation({
    mutationFn: ({ id, nextVerified }: { id: string; nextVerified: boolean }) =>
      questionBankApi.bulkLicence({ ids: [id], contentVerified: nextVerified }),
    onSuccess: (_, vars) => {
      setActionError(null);
      refreshQueue();
      onNotice(
        vars.nextVerified
          ? `Content verified for ${detailQuery.data?.refId ?? vars.id}.`
          : `Content verification cleared for ${detailQuery.data?.refId ?? vars.id}.`,
      );
    },
    onError: setActionError,
  });

  const reviewMut = useMutation({
    mutationFn: ({ id, action, note }: { id: string; action: BulkReviewAction; note?: string }) =>
      questionBankApi.review(id, { action, note }),
    onSuccess: (_, vars) => {
      setActionError(null);
      setRejecting(false);
      setRejectReason('');
      refreshQueue();
      onNotice(`Question ${detailQuery.data?.refId ?? vars.id} updated (${vars.action.toLowerCase()}).`);
    },
    onError: setActionError,
  });

  const detail = detailQuery.data;
  const answerSummary = useMemo(() => (detail ? formatAnswerSpecSummary(detail) : null), [detail]);
  const busy = verifyMut.isPending || reviewMut.isPending;

  return (
    <div className="space-y-4">
      <section
        aria-label="Verification queue filters"
        className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#142039]"
      >
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
          <div className="md:col-span-2">
            <Field label="Search queue (ref ID, stem, hash, or tag)">
              <SearchBar
                value={q}
                onSubmit={(next) => {
                  setQ(next);
                  setPage(1);
                }}
                placeholder="e.g. SSC-CGL-2023 or quadratic"
                ariaLabel="Search verification queue"
              />
            </Field>
          </div>
          <Field label="Workflow status">
            <Select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="IN_REVIEW">In Review</option>
              <option value="DRAFT">Draft</option>
              <option value="">All Statuses</option>
              <option value="REJECTED">Rejected</option>
              <option value="APPROVED">Approved</option>
            </Select>
          </Field>
          <Field label="Exam">
            <Select
              value={examId}
              onChange={(e) => {
                setExamId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Exams</option>
              {(tree?.exams ?? []).map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.nameEn}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Subject">
            <Select
              value={subjectId}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Subjects</option>
              {(tree?.subjects ?? []).map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.nameEn}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Images">
            <Select
              value={hasImages}
              onChange={(e) => {
                setHasImages(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Questions</option>
              <option value="true">Has Images</option>
              <option value="false">Text / Math Only</option>
            </Select>
          </Field>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-700/70">
          <Toggle
            checked={unverifiedOnly}
            onChange={(next) => {
              setUnverifiedOnly(next);
              setPage(1);
            }}
            label="Show unverified content only (contentVerified = false)"
          />
          <Button
            variant="secondary"
            className="min-h-12"
            onClick={() => void listQuery.refetch()}
            disabled={listQuery.isFetching}
          >
            <RefreshCw size={15} aria-hidden="true" />
            Refresh queue
          </Button>
        </div>
      </section>

      {listQuery.isLoading ? (
        <p role="status" className="py-10 text-center text-sm text-slate-600 dark:text-slate-300">
          Loading verification queue…
        </p>
      ) : listQuery.error ? (
        <div className="space-y-3">
          <ErrorBox error={listQuery.error} />
          <Button variant="secondary" onClick={() => void listQuery.refetch()}>
            Retry
          </Button>
        </div>
      ) : items.length === 0 ? (
        <Empty>No questions match the current verification filters.</Empty>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
          {/* Queue Table */}
          <div className="min-w-0 space-y-2">
            <div
              role="region"
              aria-labelledby={queueCaptionId}
              tabIndex={0}
              className="tw-table-region rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
            >
              <table className="tw-ledger-table min-w-[600px] text-left text-sm tabular-nums">
                <caption
                  id={queueCaptionId}
                  className="border-b border-slate-200 bg-slate-50/90 px-4 py-2.5 text-left text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
                >
                  Verification Queue ({listQuery.data?.total ?? items.length} items) — select a row to inspect inline
                </caption>
                <thead className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:border-slate-700 dark:text-slate-300">
                  <tr>
                    <th scope="col" className="px-4 py-3">
                      Question
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Taxonomy
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Status & Gates
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Updated
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                  {items.map((item: AdminQuestionListItem) => {
                    const selected = selectedId === item.id;
                    return (
                      <tr
                        key={item.id}
                        className={cx(
                          'transition-colors',
                          selected
                            ? 'bg-amber-50/70 dark:bg-amber-950/25'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40',
                        )}
                      >
                        <td className="px-4 py-3 align-top">
                          <button
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setSelectedId(item.id)}
                            className="min-h-12 w-full rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                                {item.refId || item.id.slice(0, 12)}
                              </span>
                              {(item._count.assets > 0 || item.imageUrl || item.solutionImageUrl) && (
                                <Badge tone="blue">
                                  <ImageIcon size={11} className="mr-1" aria-hidden="true" />
                                  {Math.max(item._count.assets, item.imageUrl ? 1 : 0)}
                                </Badge>
                              )}
                            </div>
                            <div className="mt-1 line-clamp-2 text-xs text-slate-600 dark:text-slate-300">
                              <MathText text={item.textEn} inline />
                            </div>
                          </button>
                        </td>
                        <td className="px-4 py-3 align-top text-xs text-slate-600 dark:text-slate-300">
                          <div className="font-medium text-slate-800 dark:text-slate-100">{item.subject?.nameEn}</div>
                          {item.exam && <div className="text-xs">{item.exam.nameEn}</div>}
                          {item.chapter && <div className="text-xs text-slate-500">{item.chapter.nameEn}</div>}
                        </td>
                        <td className="px-4 py-3 align-top">
                          <div className="flex flex-wrap gap-1">
                            <Badge tone={statusTone(item.status)}>{item.status.replace('_', ' ')}</Badge>
                            <Badge tone={item.contentVerified ? 'green' : 'amber'}>
                              {item.contentVerified ? 'Verified' : 'Unverified'}
                            </Badge>
                            <Badge tone={LICENCE_TONES[item.licenceStatus]}>{item.licenceStatus}</Badge>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right align-top text-xs text-slate-500 whitespace-nowrap">
                          {fmtDate(item.updatedAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pager
              page={page}
              pageSize={pageSize}
              total={listQuery.data?.total ?? items.length}
              onPage={setPage}
            />
          </div>

          {/* Inline Inspector */}
          <section
            aria-label="Selected question verification inspector"
            className="min-w-0 rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
          >
            {!selectedId ? (
              <div className="p-8 text-center text-sm text-slate-500">Select a question row to inspect it inline.</div>
            ) : detailQuery.isLoading ? (
              <p role="status" className="p-8 text-center text-sm text-slate-500">
                Loading full question preview, classifications, and images…
              </p>
            ) : detailQuery.error ? (
              <div className="space-y-3 p-5">
                <ErrorBox error={detailQuery.error} />
                <Button variant="secondary" onClick={() => void detailQuery.refetch()}>
                  Retry
                </Button>
              </div>
            ) : detail ? (
              <div className="divide-y divide-slate-200 dark:divide-slate-700">
                {/* Header & 1-click actions */}
                <div className="space-y-3 p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-mono text-base font-bold text-slate-900 dark:text-slate-100">
                        {detail.refId || detail.id}
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                        {[
                          detail.exam?.nameEn,
                          detail.subject?.nameEn,
                          detail.chapter?.nameEn,
                          detail.topic?.nameEn,
                          detail.subtopic?.nameEn,
                        ]
                          .filter(Boolean)
                          .join(' › ')}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/questions/${detail.id}`}
                        className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                      >
                        <Pencil size={14} aria-hidden="true" />
                        Open Editor
                      </Link>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                    <Badge tone={statusTone(detail.status)}>{detail.status.replace('_', ' ')}</Badge>
                    <Badge tone={detail.contentVerified ? 'green' : 'amber'}>
                      {detail.contentVerified ? 'Content Verified' : 'Content Unverified'}
                    </Badge>
                    <Badge tone={LICENCE_TONES[detail.licenceStatus]}>Licence: {detail.licenceStatus}</Badge>
                    <Badge tone={detail.publishEligible ? 'emerald' : 'gray'}>
                      {detail.publishEligible ? 'Publish-Eligible' : 'Blocked'}
                    </Badge>
                    <Badge tone="gray">{detail.type}</Badge>
                    <Badge tone="gray">{detail.difficulty}</Badge>
                  </div>

                  {actionError ? <ErrorBox error={actionError} /> : null}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {canWrite && (
                        <Button
                          variant={detail.contentVerified ? 'secondary' : 'primary'}
                          className="min-h-12"
                          disabled={busy}
                          onClick={() => verifyMut.mutate({ id: detail.id, nextVerified: !detail.contentVerified })}
                        >
                          <ShieldCheck size={16} aria-hidden="true" />
                          {detail.contentVerified ? 'Mark Unverified' : 'Verify Content'}
                        </Button>
                      )}
                      {canWrite && (detail.status === 'DRAFT' || detail.status === 'REJECTED') && (
                        <Button
                          variant="secondary"
                          className="min-h-12"
                          disabled={busy}
                          onClick={() => reviewMut.mutate({ id: detail.id, action: 'SUBMIT' })}
                        >
                          Send to Review
                        </Button>
                      )}
                      {canReview && (detail.status === 'DRAFT' || detail.status === 'IN_REVIEW') && (
                        <Button
                          variant="primary"
                          className="min-h-12"
                          disabled={busy}
                          onClick={() => reviewMut.mutate({ id: detail.id, action: 'APPROVE' })}
                        >
                          <CheckCircle2 size={16} aria-hidden="true" />
                          Approve
                        </Button>
                      )}
                      {canReview && detail.status === 'IN_REVIEW' && !rejecting && (
                        <Button
                          variant="danger"
                          className="min-h-12"
                          disabled={busy}
                          onClick={() => setRejecting(true)}
                        >
                          <XCircle size={16} aria-hidden="true" />
                          Reject
                        </Button>
                      )}
                    </div>
                    <div className="-mb-4">
                      <TabBar
                        label="Preview language"
                        value={previewLang}
                        onChange={setPreviewLang}
                        tabs={[
                          { id: 'en', label: 'EN' },
                          { id: 'hi', label: 'HI' },
                          { id: 'both', label: 'EN + HI' },
                        ]}
                      />
                    </div>
                  </div>

                  {canReview && detail.status === 'DRAFT' && (
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Drafts can be approved directly or sent to In Review first before recording a formal rejection.
                    </p>
                  )}

                  {rejecting && (
                    <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 dark:border-rose-800 dark:bg-rose-950/30">
                      <Field label="Rejection reason (required, min 3 characters)">
                        <Input
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="Explain what needs correction before approval"
                          autoFocus
                        />
                      </Field>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="danger"
                          className="min-h-12"
                          disabled={busy || rejectReason.trim().length < 3}
                          onClick={() =>
                            reviewMut.mutate({ id: detail.id, action: 'REJECT', note: rejectReason.trim() })
                          }
                        >
                          Confirm Reject
                        </Button>
                        <Button
                          variant="secondary"
                          className="min-h-12"
                          disabled={busy}
                          onClick={() => {
                            setRejecting(false);
                            setRejectReason('');
                          }}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}

                  {detail.reviewNote && (
                    <p className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200">
                      <span className="font-semibold">Review note:</span> {detail.reviewNote}
                    </p>
                  )}
                </div>

                {/* Inline Full Question Preview */}
                <div className="p-4 sm:p-5">
                  <QuestionFullPreview question={detail} lang={previewLang} showSolution />
                </div>

                {/* AnswerSpec & Scoring Inspection */}
                <div className="space-y-2 p-4 text-xs sm:p-5">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    Answer Specification & Grading Metadata
                  </h3>
                  <div className="flex flex-wrap items-center gap-3 tabular-nums">
                    <Badge tone="green">{answerSummary?.kindLabel}</Badge>
                    <span className="font-semibold text-slate-800 dark:text-slate-100">{answerSummary?.summary}</span>
                    {detail.correctLabels.length > 0 && (
                      <span className="text-slate-600 dark:text-slate-300">
                        Legacy labels: {detail.correctLabels.join(', ')}
                      </span>
                    )}
                    {detail.correctNumeric != null && (
                      <span className="text-slate-600 dark:text-slate-300">
                        Numeric: {detail.correctNumeric}
                        {detail.numericTolerance != null ? ` ± ${detail.numericTolerance}` : ''}
                      </span>
                    )}
                  </div>
                </div>

                {/* Classifications Inspection */}
                <div className="space-y-2 p-4 text-xs sm:p-5">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    Classifications ({detail.classifications.length})
                  </h3>
                  {detail.classifications.length === 0 ? (
                    <p className="text-slate-500">No multi-taxonomy classifications attached.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-700/70">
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
                            <Badge tone={c.status === 'VERIFIED' ? 'green' : c.status === 'PENDING' ? 'amber' : 'red'}>
                              {c.status}
                            </Badge>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Images / Media Assets Inspection */}
                <div className="space-y-2 p-4 text-xs sm:p-5">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    Media Assets ({detail.assets.length})
                  </h3>
                  {detail.assets.length === 0 && !detail.imageUrl && !detail.solutionImageUrl ? (
                    <p className="text-slate-500">No image assets linked to this question.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-700/70">
                      {detail.assets.map((asset) => (
                        <li key={asset.id} className="flex flex-wrap items-center justify-between gap-2 py-2 tabular-nums">
                          <div className="min-w-0 flex-1">
                            <span className="font-semibold text-slate-800 dark:text-slate-100">{asset.kind}</span>
                            <span className="mx-1.5 text-slate-400">·</span>
                            <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
                              {asset.mimeType}
                            </span>
                            {asset.altText && (
                              <span className="ml-2 text-slate-500">— {asset.altText}</span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                            {asset.width && asset.height && (
                              <span>
                                {asset.width}×{asset.height}
                              </span>
                            )}
                            <span>{formatBytes(asset.byteSize)}</span>
                            <span className="font-mono">{asset.sha256.slice(0, 10)}</span>
                            <Badge tone={asset.status === 'VERIFIED' ? 'green' : asset.status === 'PENDING' ? 'amber' : 'red'}>
                              {asset.status}
                            </Badge>
                          </div>
                        </li>
                      ))}
                      {detail.assets.length === 0 && (detail.imageUrl || detail.solutionImageUrl) && (
                        <li className="py-2 text-slate-600 dark:text-slate-300">
                          Legacy image URLs attached ({detail.imageUrl ? 'stem' : ''}
                          {detail.imageUrl && detail.solutionImageUrl ? ' + ' : ''}
                          {detail.solutionImageUrl ? 'solution' : ''}); previewed above.
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              </div>
            ) : null}
          </section>
        </div>
      )}
    </div>
  );
}

function DuplicatesTab({ onNotice }: { onNotice: (msg: string) => void }) {
  const qc = useQueryClient();
  const canWrite = can('content.write');

  const [mode, setMode] = useState<'all' | 'hash' | 'multisource'>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [canonicalByHash, setCanonicalByHash] = useState<Record<string, string>>({});
  const [expandedDetails, setExpandedDetails] = useState<Record<string, AdminQuestionDetail>>({});
  const [loadingMemberId, setLoadingMemberId] = useState<string | null>(null);

  const [mergeTarget, setMergeTarget] = useState<{
    group: DuplicateGroupDto;
    canonicalId: string;
    duplicateIds: string[];
  } | null>(null);
  const [retireDuplicates, setRetireDuplicates] = useState(true);
  const [distinctTarget, setDistinctTarget] = useState<DuplicateGroupDto | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);

  const dupQuery = useQuery<DuplicatesResponseDto>({
    queryKey: ['questions', 'duplicates', { mode, page, pageSize }],
    queryFn: () => questionBankApi.duplicates({ mode, page, pageSize }),
  });

  const hashGroups = dupQuery.data?.hashGroups ?? [];
  const multiSourceGroups = dupQuery.data?.multiSourceGroups ?? [];

  const invalidateDuplicates = () => {
    void qc.invalidateQueries({ queryKey: ['questions', 'duplicates'] });
    void qc.invalidateQueries({ queryKey: ['questions'] });
    void qc.invalidateQueries({ queryKey: ['questions', 'summary'] });
  };

  const mergeMut = useMutation({
    mutationFn: (payload: { canonicalId: string; duplicateIds: string[]; retireDuplicates: boolean }) =>
      questionBankApi.mergeDuplicates(payload),
    onSuccess: (res) => {
      setActionError(null);
      setMergeTarget(null);
      invalidateDuplicates();
      onNotice(
        `Merged ${res.mergedCount} duplicate(s) into canonical question (${res.movedSources} sources, ${res.movedClassifications} classifications moved).`,
      );
    },
    onError: setActionError,
  });

  const distinctMut = useMutation({
    mutationFn: (questionIds: string[]) =>
      questionBankApi.resolveDuplicates({ action: 'MARK_DISTINCT', questionIds }),
    onSuccess: (res) => {
      setActionError(null);
      setDistinctTarget(null);
      invalidateDuplicates();
      onNotice(`Marked ${Number(res.count ?? 0)} question(s) as distinct.`);
    },
    onError: setActionError,
  });

  const loadFullMember = async (id: string) => {
    setLoadingMemberId(id);
    setActionError(null);
    try {
      const detail = await questionBankApi.getById(id);
      setExpandedDetails((prev) => ({ ...prev, [id]: detail }));
    } catch (err) {
      setActionError(err);
    } finally {
      setLoadingMemberId(null);
    }
  };

  const hasNextPage = hashGroups.length >= pageSize || multiSourceGroups.length >= pageSize;

  return (
    <div className="space-y-5">
      <section
        aria-label="Duplicate clustering filters"
        className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#142039]"
      >
        <div className="-mb-4">
          <TabBar
            label="Duplicate view mode"
            value={mode}
            onChange={(next) => {
              setMode(next);
              setPage(1);
            }}
            tabs={[
              { id: 'all', label: 'All (Hash + Multi-Source)' },
              { id: 'hash', label: 'Hash Clusters' },
              { id: 'multisource', label: 'Multi-Source Canonicals' },
            ]}
          />
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Clusters per page" className="w-36">
            <Select
              value={String(pageSize)}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
            >
              <option value="10">10</option>
              <option value="20">20</option>
              <option value="50">50</option>
            </Select>
          </Field>
          <Button
            variant="secondary"
            className="min-h-12"
            onClick={() => void dupQuery.refetch()}
            disabled={dupQuery.isFetching}
          >
            <RefreshCw size={15} aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </section>

      {actionError ? <ErrorBox error={actionError} /> : null}

      {dupQuery.isLoading ? (
        <p role="status" className="py-10 text-center text-sm text-slate-600 dark:text-slate-300">
          Scanning canonical hashes and multi-source provenance…
        </p>
      ) : dupQuery.error ? (
        <div className="space-y-3">
          <ErrorBox error={dupQuery.error} />
          <Button variant="secondary" onClick={() => void dupQuery.refetch()}>
            Retry
          </Button>
        </div>
      ) : hashGroups.length === 0 && multiSourceGroups.length === 0 ? (
        <Empty>No duplicate canonical hash clusters or multi-source groups found on this page.</Empty>
      ) : (
        <div className="space-y-6">
          {/* Canonical Hash Clusters */}
          {mode !== 'multisource' && (
            <section aria-label="Canonical hash duplicate clusters" className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Canonical Hash Clusters ({hashGroups.length})
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Pick the canonical question in each cluster, then merge duplicates or mark distinct.
                </p>
              </div>

              {hashGroups.length === 0 ? (
                <Empty>No unmerged canonical hash clusters on this page.</Empty>
              ) : (
                hashGroups.map((group, idx) => {
                  const chosenId = canonicalByHash[group.canonicalHash] ?? group.questions[0]?.id ?? '';
                  const duplicateIds = group.questions.filter((q) => q.id !== chosenId).map((q) => q.id);

                  return (
                    <article
                      key={group.canonicalHash}
                      className={cx(
                        'rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]',
                        idx >= 2 && 'tw-deferred-card',
                      )}
                    >
                      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 dark:border-slate-700">
                        <div className="flex flex-wrap items-center gap-2 tabular-nums">
                          <Badge tone="amber">{group.count} duplicates</Badge>
                          <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
                            hash {group.canonicalHash.slice(0, 16)}…
                          </span>
                        </div>
                        {canWrite && (
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              variant="secondary"
                              className="min-h-12"
                              onClick={() => setDistinctTarget(group)}
                            >
                              <Unlink size={15} aria-hidden="true" />
                              Mark Distinct
                            </Button>
                            <Button
                              variant="primary"
                              className="min-h-12"
                              disabled={!chosenId || duplicateIds.length === 0}
                              onClick={() => {
                                setRetireDuplicates(true);
                                setMergeTarget({ group, canonicalId: chosenId, duplicateIds });
                              }}
                            >
                              <GitMerge size={15} aria-hidden="true" />
                              Merge ({duplicateIds.length}) into Canonical
                            </Button>
                          </div>
                        )}
                      </header>

                      <div className="grid gap-4 p-4 lg:grid-cols-2">
                        {group.questions.map((member) => {
                          const isCanonicalChoice = chosenId === member.id;
                          const loadedDetail = expandedDetails[member.id];
                          return (
                            <div
                              key={member.id}
                              className={cx(
                                'flex flex-col justify-between gap-3 rounded-xl border p-3.5',
                                isCanonicalChoice
                                  ? 'border-amber-400 bg-amber-50/40 dark:border-amber-600 dark:bg-amber-950/20'
                                  : 'border-slate-200 bg-slate-50/40 dark:border-slate-700 dark:bg-slate-900/30',
                              )}
                            >
                              <div className="space-y-3">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <label className="inline-flex min-h-12 cursor-pointer items-center gap-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                                    <input
                                      type="radio"
                                      name={`canonical-${group.canonicalHash}`}
                                      checked={isCanonicalChoice}
                                      onChange={() =>
                                        setCanonicalByHash((prev) => ({ ...prev, [group.canonicalHash]: member.id }))
                                      }
                                      className="h-4 w-4 accent-amber-500"
                                    />
                                    <span>
                                      {isCanonicalChoice ? 'Canonical target' : 'Select as canonical'}
                                    </span>
                                  </label>
                                  <Link
                                    to={`/questions/${member.id}`}
                                    className="inline-flex min-h-12 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-amber-700 hover:underline dark:text-amber-300"
                                  >
                                    {member.refId || member.id.slice(0, 10)}
                                    <ExternalLink size={12} aria-hidden="true" />
                                  </Link>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
                                  <Badge tone={statusTone(member.status)}>{member.status}</Badge>
                                  <Badge tone={member.contentVerified ? 'green' : 'amber'}>
                                    {member.contentVerified ? 'Verified' : 'Unverified'}
                                  </Badge>
                                  <Badge tone={LICENCE_TONES[member.licenceStatus]}>{member.licenceStatus}</Badge>
                                  {member.publishEligible && <Badge tone="emerald">Publishable</Badge>}
                                  <span className="text-slate-600 dark:text-slate-300">
                                    {member.exam?.nameEn ? `${member.exam.nameEn} · ` : ''}
                                    {member.subject?.nameEn}
                                  </span>
                                  <span className="text-slate-500">
                                    {member._count.sources} sources · {member._count.tests} tests
                                  </span>
                                </div>

                                <QuestionFullPreview
                                  question={loadedDetail ?? member}
                                  compact
                                  showSolution={Boolean(loadedDetail)}
                                />
                              </div>

                              {!loadedDetail && (
                                <div className="border-t border-slate-200/70 pt-2.5 dark:border-slate-700/70">
                                  <Button
                                    variant="secondary"
                                    className="min-h-12"
                                    disabled={loadingMemberId === member.id}
                                    onClick={() => void loadFullMember(member.id)}
                                  >
                                    {loadingMemberId === member.id
                                      ? 'Loading options & solution…'
                                      : 'Load full options & solution'}
                                  </Button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </article>
                  );
                })
              )}
            </section>
          )}

          {/* Multi-source Canonical Questions */}
          {mode !== 'hash' && (
            <section aria-label="Multi-source canonical questions" className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Multi-Source Canonical Questions ({multiSourceGroups.length})
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Canonical questions linked to multiple exam papers or merged duplicate sources.
                </p>
              </div>

              {multiSourceGroups.length === 0 ? (
                <Empty>No multi-source canonical questions on this page.</Empty>
              ) : (
                <div className="space-y-3">
                  {multiSourceGroups.map((ms, idx) => (
                    <article
                      key={ms.question.id}
                      className={cx(
                        'rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#142039]',
                        idx >= 3 && 'tw-deferred-card',
                      )}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                            <Link
                              to={`/questions/${ms.question.id}`}
                              className="inline-flex min-h-12 items-center gap-1.5 font-mono text-xs font-bold text-amber-700 hover:underline dark:text-amber-300"
                            >
                              {ms.question.refId || ms.question.id}
                              <ExternalLink size={12} aria-hidden="true" />
                            </Link>
                            <Badge tone="blue">{ms.sourceCount} sources</Badge>
                            <Badge tone="gray">{ms.question._count.duplicateQuestions} merged duplicates</Badge>
                            <Badge tone={statusTone(ms.question.status)}>{ms.question.status}</Badge>
                            <Badge tone={LICENCE_TONES[ms.question.licenceStatus]}>{ms.question.licenceStatus}</Badge>
                            {ms.question.publishEligible && <Badge tone="emerald">Publish-Eligible</Badge>}
                          </div>
                          <div className="text-sm text-slate-800 dark:text-slate-100">
                            <MathText text={ms.question.textEn} />
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 overflow-x-auto border-t border-slate-100 pt-3 dark:border-slate-700/70">
                        <table className="w-full text-left text-xs tabular-nums">
                          <caption className="sr-only">
                            Provenance sources for {ms.question.refId || ms.question.id}
                          </caption>
                          <thead>
                            <tr className="text-slate-500 dark:text-slate-400">
                              <th scope="col" className="pb-1.5 pr-4 font-semibold">
                                Exam
                              </th>
                              <th scope="col" className="pb-1.5 pr-4 font-semibold">
                                Year / Shift
                              </th>
                              <th scope="col" className="pb-1.5 pr-4 font-semibold">
                                Paper
                              </th>
                              <th scope="col" className="pb-1.5 pr-4 font-semibold">
                                Source ID
                              </th>
                              <th scope="col" className="pb-1.5 font-semibold">
                                Dataset
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {ms.question.sources.map((src) => (
                              <tr key={src.id}>
                                <td className="py-1.5 pr-4 font-medium">{src.examSlug}</td>
                                <td className="py-1.5 pr-4">
                                  {src.examYear ?? '—'}
                                  {src.shiftLabel ? ` · ${src.shiftLabel}` : ''}
                                </td>
                                <td className="py-1.5 pr-4">{src.paperName ?? '—'}</td>
                                <td className="py-1.5 pr-4 font-mono">{src.sourceQuestionId}</td>
                                <td className="py-1.5">{src.datasetName ?? '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Honest Cursor-style Page Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 text-sm text-slate-600 tabular-nums dark:border-slate-700 dark:text-slate-300">
            <span>
              Page {page} · showing {hashGroups.length} hash cluster(s) and {multiSourceGroups.length} multi-source item(s)
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                className="min-h-12"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                className="min-h-12"
                disabled={!hasNextPage}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Merge Confirmation Dialog */}
      <NativeQueueDialog
        open={Boolean(mergeTarget)}
        onClose={() => setMergeTarget(null)}
        title="Merge Duplicate Questions"
        subtitle={
          mergeTarget
            ? `Canonical hash ${mergeTarget.group.canonicalHash.slice(0, 16)}… · ${mergeTarget.duplicateIds.length} duplicate(s) will link to ${mergeTarget.canonicalId}`
            : undefined
        }
        footer={
          mergeTarget && (
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="secondary"
                className="min-h-12"
                disabled={mergeMut.isPending}
                onClick={() => setMergeTarget(null)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                className="min-h-12"
                disabled={mergeMut.isPending}
                onClick={() =>
                  mergeMut.mutate({
                    canonicalId: mergeTarget.canonicalId,
                    duplicateIds: mergeTarget.duplicateIds,
                    retireDuplicates,
                  })
                }
              >
                {mergeMut.isPending ? 'Merging…' : 'Confirm Merge'}
              </Button>
            </div>
          )
        }
      >
        {mergeTarget && (
          <div className="space-y-4 text-sm">
            <p className="text-slate-700 dark:text-slate-200">
              All unique provenance sources and non-duplicate classifications from{' '}
              <span className="font-semibold tabular-nums">{mergeTarget.duplicateIds.length}</span> duplicate question(s)
              will be moved onto the selected canonical question.
            </p>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-700 dark:bg-slate-800/60">
              <p className="font-semibold">Canonical ID</p>
              <p className="mt-0.5 font-mono">{mergeTarget.canonicalId}</p>
              <p className="mt-2 font-semibold">Duplicate IDs ({mergeTarget.duplicateIds.length})</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 font-mono">
                {mergeTarget.duplicateIds.map((id) => (
                  <li key={id}>{id}</li>
                ))}
              </ul>
            </div>
            <Toggle
              checked={retireDuplicates}
              onChange={setRetireDuplicates}
              label="Retire merged duplicate rows (status = RETIRED, publishEligible = false)"
            />
          </div>
        )}
      </NativeQueueDialog>

      {/* Mark Distinct Dialog */}
      <NativeQueueDialog
        open={Boolean(distinctTarget)}
        onClose={() => setDistinctTarget(null)}
        title="Mark Questions as Distinct"
        subtitle={
          distinctTarget
            ? `${distinctTarget.questions.length} questions in cluster ${distinctTarget.canonicalHash.slice(0, 14)}…`
            : undefined
        }
        footer={
          distinctTarget && (
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="secondary"
                className="min-h-12"
                disabled={distinctMut.isPending}
                onClick={() => setDistinctTarget(null)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                className="min-h-12"
                disabled={distinctMut.isPending}
                onClick={() => distinctMut.mutate(distinctTarget.questions.map((q) => q.id))}
              >
                {distinctMut.isPending ? 'Updating…' : 'Confirm Mark Distinct'}
              </Button>
            </div>
          )
        }
      >
        <p className="text-sm text-slate-700 dark:text-slate-200">
          Marking these questions distinct clears their shared <code className="font-mono">canonicalHash</code> and{' '}
          <code className="font-mono">canonicalQuestionId</code> so they remain independent in the question bank.
        </p>
      </NativeQueueDialog>
    </div>
  );
}

function ReportsTab({ onNotice }: { onNotice: (msg: string) => void }) {
  const qc = useQueryClient();
  const canWrite = can('content.write');
  const captionId = useId();
  const reasonDatalistId = useId();

  const [status, setStatus] = useState<string>('OPEN');
  const [reasonCode, setReasonCode] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [resolveDialogReport, setResolveDialogReport] = useState<ErrorReportDto | null>(null);
  const [resolveStatus, setResolveStatus] = useState<ErrorReportStatus>('FIXED');
  const [resolutionNote, setResolutionNote] = useState('');
  const [actionError, setActionError] = useState<unknown>(null);

  const reportsQuery = useQuery<ErrorReportsResponseDto>({
    queryKey: ['questions', 'error-reports', { status, reasonCode, q, page, pageSize }],
    queryFn: () =>
      questionBankApi.listErrorReports({
        status: status || undefined,
        reasonCode: reasonCode.trim() || undefined,
        q: q || undefined,
        page,
        pageSize,
      }),
  });

  const reports = reportsQuery.data?.items ?? [];

  useEffect(() => {
    if (reports.length === 0) {
      setSelectedReportId(null);
      return;
    }
    if (!selectedReportId || !reports.some((r) => r.id === selectedReportId)) {
      setSelectedReportId(reports[0].id);
    }
  }, [reports, selectedReportId]);

  const selectedReport = useMemo(
    () => reports.find((r) => r.id === selectedReportId) ?? null,
    [reports, selectedReportId],
  );

  const questionDetailQuery = useQuery<AdminQuestionDetail>({
    queryKey: ['question', 'detail', selectedReport?.questionId],
    queryFn: () => questionBankApi.getById(selectedReport!.questionId),
    enabled: Boolean(selectedReport?.questionId),
  });

  const resolveMut = useMutation({
    mutationFn: ({
      reportId,
      nextStatus,
      note,
    }: {
      reportId: string;
      nextStatus: ErrorReportStatus;
      note: string;
    }) =>
      questionBankApi.resolveErrorReport(reportId, {
        status: nextStatus,
        resolutionNote: note.trim() ? note.trim() : null,
      }),
    onSuccess: (updated) => {
      setActionError(null);
      setResolveDialogReport(null);
      void qc.invalidateQueries({ queryKey: ['questions', 'error-reports'] });
      void qc.invalidateQueries({ queryKey: ['questions', 'summary'] });
      onNotice(`Error report updated to ${REPORT_STATUS_LABELS[updated.status]}.`);
    },
    onError: setActionError,
  });

  const openResolveModal = (report: ErrorReportDto, presetStatus?: ErrorReportStatus) => {
    setActionError(null);
    setResolveDialogReport(report);
    setResolveStatus(presetStatus ?? (report.status === 'OPEN' ? 'FIXED' : report.status));
    setResolutionNote(report.resolutionNote ?? '');
  };

  return (
    <div className="space-y-4">
      <section
        aria-label="Error report filters"
        className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#142039]"
      >
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="md:col-span-2">
            <Field label="Search reports (comment, reason, ref ID, or question stem)">
              <SearchBar
                value={q}
                onSubmit={(next) => {
                  setQ(next);
                  setPage(1);
                }}
                placeholder="Search report description or question ref"
                ariaLabel="Search student error reports"
              />
            </Field>
          </div>
          <Field label="Report status">
            <Select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="OPEN">Open</option>
              <option value="TRIAGED">Triaged</option>
              <option value="FIXED">Fixed / Resolved</option>
              <option value="DISMISSED">Dismissed</option>
              <option value="">All Statuses</option>
            </Select>
          </Field>
          <Field label="Reason code">
            <Input
              list={reasonDatalistId}
              value={reasonCode}
              onChange={(e) => {
                setReasonCode(e.target.value);
                setPage(1);
              }}
              placeholder="All reason codes (e.g. WRONG_ANSWER)"
            />
          </Field>
        </div>
        <datalist id={reasonDatalistId}>
          <option value="WRONG_ANSWER" />
          <option value="TYPO" />
          <option value="UNCLEAR_QUESTION" />
          <option value="MISSING_DIAGRAM" />
          <option value="TRANSLATION_ERROR" />
          <option value="OUT_OF_SYLLABUS" />
        </datalist>
      </section>

      {reportsQuery.isLoading ? (
        <p role="status" className="py-10 text-center text-sm text-slate-600 dark:text-slate-300">
          Loading student error reports…
        </p>
      ) : reportsQuery.error ? (
        <div className="space-y-3">
          <ErrorBox error={reportsQuery.error} />
          <Button variant="secondary" onClick={() => void reportsQuery.refetch()}>
            Retry
          </Button>
        </div>
      ) : reports.length === 0 ? (
        <Empty>No student error reports match the selected filters.</Empty>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
          {/* Reports Table */}
          <div className="min-w-0 space-y-2">
            <div
              role="region"
              aria-labelledby={captionId}
              tabIndex={0}
              className="tw-table-region rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
            >
              <table className="tw-ledger-table min-w-[620px] text-left text-sm tabular-nums">
                <caption
                  id={captionId}
                  className="border-b border-slate-200 bg-slate-50/90 px-4 py-2.5 text-left text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
                >
                  Student Error Reports ({reportsQuery.data?.total ?? reports.length}) — select a row to inspect & resolve
                </caption>
                <thead className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:border-slate-700 dark:text-slate-300">
                  <tr>
                    <th scope="col" className="px-4 py-3">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Reason & Comment
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Question
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Reported
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                  {reports.map((report) => {
                    const selected = selectedReportId === report.id;
                    return (
                      <tr
                        key={report.id}
                        className={cx(
                          'transition-colors',
                          selected
                            ? 'bg-amber-50/70 dark:bg-amber-950/25'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40',
                        )}
                      >
                        <td className="px-4 py-3 align-top">
                          <Badge tone={REPORT_STATUS_TONES[report.status]}>
                            {REPORT_STATUS_LABELS[report.status]}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 align-top">
                          <button
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setSelectedReportId(report.id)}
                            className="min-h-12 w-full rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500"
                          >
                            <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {report.reasonCode}
                            </div>
                            <p className="mt-1 line-clamp-2 text-xs text-slate-600 dark:text-slate-300">
                              {report.description}
                            </p>
                          </button>
                        </td>
                        <td className="px-4 py-3 align-top text-xs">
                          <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                            {report.question?.refId || report.questionId.slice(0, 12)}
                          </span>
                          {report.question?.subject && (
                            <div className="text-xs text-slate-500">{report.question.subject.nameEn}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right align-top text-xs text-slate-500 whitespace-nowrap">
                          {fmtDate(report.createdAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pager
              page={page}
              pageSize={pageSize}
              total={reportsQuery.data?.total ?? reports.length}
              onPage={setPage}
            />
          </div>

          {/* Selected Report + Question Preview */}
          <section
            aria-label="Selected error report detail and question preview"
            className="min-w-0 rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
          >
            {!selectedReport ? (
              <div className="p-8 text-center text-sm text-slate-500">Select an error report to inspect and resolve.</div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-700">
                <div className="space-y-3 p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={REPORT_STATUS_TONES[selectedReport.status]}>
                          {REPORT_STATUS_LABELS[selectedReport.status]}
                        </Badge>
                        <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                          {selectedReport.reasonCode}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Reported by {selectedReport.user?.displayName || selectedReport.userId}
                        {selectedReport.user?.email ? ` (${selectedReport.user.email})` : ''} ·{' '}
                        {fmtDate(selectedReport.createdAt)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/questions/${selectedReport.questionId}`}
                        className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                      >
                        <Pencil size={14} aria-hidden="true" />
                        Edit Question
                      </Link>
                      {canWrite && (
                        <Button
                          variant="primary"
                          className="min-h-12"
                          onClick={() => openResolveModal(selectedReport)}
                        >
                          <MessageSquareWarning size={15} aria-hidden="true" />
                          Resolve / Update
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-sm text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/25 dark:text-amber-100">
                    <p className="text-xs font-bold uppercase tracking-wide">Student Comment</p>
                    <p className="mt-1 whitespace-pre-wrap leading-relaxed">{selectedReport.description}</p>
                  </div>

                  {selectedReport.resolutionNote && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-200">
                      <span className="font-semibold">Resolution note:</span> {selectedReport.resolutionNote}
                      {selectedReport.resolvedAt && (
                        <span className="ml-2 text-slate-500">({fmtDate(selectedReport.resolvedAt)})</span>
                      )}
                    </div>
                  )}

                  {canWrite && selectedReport.status === 'OPEN' && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="secondary"
                        className="min-h-12"
                        disabled={resolveMut.isPending}
                        onClick={() =>
                          resolveMut.mutate({
                            reportId: selectedReport.id,
                            nextStatus: 'TRIAGED',
                            note: selectedReport.resolutionNote ?? '',
                          })
                        }
                      >
                        Mark Triaged
                      </Button>
                      <Button
                        variant="secondary"
                        className="min-h-12"
                        onClick={() => openResolveModal(selectedReport, 'FIXED')}
                      >
                        Mark Fixed…
                      </Button>
                      <Button
                        variant="secondary"
                        className="min-h-12"
                        onClick={() => openResolveModal(selectedReport, 'DISMISSED')}
                      >
                        Dismiss…
                      </Button>
                    </div>
                  )}

                  {actionError ? <ErrorBox error={actionError} /> : null}
                </div>

                <div className="p-4 sm:p-5">
                  {questionDetailQuery.isLoading ? (
                    <p role="status" className="py-6 text-center text-xs text-slate-500">
                      Loading reported question preview…
                    </p>
                  ) : questionDetailQuery.error ? (
                    <ErrorBox error={questionDetailQuery.error} />
                  ) : questionDetailQuery.data ? (
                    <QuestionFullPreview question={questionDetailQuery.data} lang="both" showSolution />
                  ) : null}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      <NativeQueueDialog
        open={Boolean(resolveDialogReport)}
        onClose={() => setResolveDialogReport(null)}
        title="Resolve Student Error Report"
        subtitle={
          resolveDialogReport
            ? `${resolveDialogReport.reasonCode} · Question ${resolveDialogReport.question?.refId || resolveDialogReport.questionId}`
            : undefined
        }
        footer={
          resolveDialogReport && (
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="secondary"
                className="min-h-12"
                disabled={resolveMut.isPending}
                onClick={() => setResolveDialogReport(null)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                className="min-h-12"
                disabled={resolveMut.isPending}
                onClick={() =>
                  resolveMut.mutate({
                    reportId: resolveDialogReport.id,
                    nextStatus: resolveStatus,
                    note: resolutionNote,
                  })
                }
              >
                {resolveMut.isPending ? 'Saving…' : 'Save Resolution'}
              </Button>
            </div>
          )
        }
      >
        {resolveDialogReport && (
          <div className="space-y-4">
            {actionError ? <ErrorBox error={actionError} /> : null}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-200">
              <p className="font-semibold">Student report</p>
              <p className="mt-1 whitespace-pre-wrap">{resolveDialogReport.description}</p>
            </div>
            <Field label="Resolution status">
              <Select
                value={resolveStatus}
                onChange={(e) => setResolveStatus(e.target.value as ErrorReportStatus)}
                autoFocus
              >
                <option value="OPEN">Open</option>
                <option value="TRIAGED">Triaged (Needs edit / follow-up)</option>
                <option value="FIXED">Fixed / Resolved</option>
                <option value="DISMISSED">Dismissed (No error found)</option>
              </Select>
            </Field>
            <Field label="Resolution note (optional, max 1000 characters)">
              <Textarea
                value={resolutionNote}
                onChange={(e) => setResolutionNote(e.target.value)}
                placeholder="Document what was verified or corrected on the question"
              />
            </Field>
          </div>
        )}
      </NativeQueueDialog>
    </div>
  );
}

export function QuestionQueuesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = parseQueueTab(searchParams.get('tab'));
  const [notice, setNotice] = useState<string | null>(null);

  const summaryQuery = useQuestionSummary();
  const summary = summaryQuery.data;

  const setTab = (next: QueueTab) => {
    const sp = new URLSearchParams(searchParams);
    sp.set('tab', next);
    setSearchParams(sp);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Question Review Queues"
        subtitle="Verify question content and assets, merge canonical duplicates, and resolve student error reports."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              to="/questions/enrichment"
              className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <Sparkles size={15} aria-hidden="true" />
              AI & Hindi Enrichment
            </Link>
            <Link
              to="/questions"
              className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              Question Bank
            </Link>
          </div>
        }
      />

      {/* Live Queue Summary Ledger */}
      {summaryQuery.error ? (
        <ErrorBox error={summaryQuery.error} />
      ) : (
        <section
          aria-label="Queue backlog summary"
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
        >
          {[
            {
              label: 'In Review',
              value: summary ? summary.byStatus.IN_REVIEW.toLocaleString('en-IN') : '—',
            },
            {
              label: 'Drafts',
              value: summary ? summary.byStatus.DRAFT.toLocaleString('en-IN') : '—',
            },
            {
              label: 'Unverified Content',
              value: summary
                ? Math.max(0, summary.total - summary.contentVerified).toLocaleString('en-IN')
                : '—',
            },
            {
              label: 'Open Error Reports',
              value: summary ? summary.openErrorReports.toLocaleString('en-IN') : '—',
            },
            {
              label: 'Publish-Eligible',
              value: summary
                ? `${summary.publishEligible.toLocaleString('en-IN')} / ${summary.total.toLocaleString('en-IN')}`
                : '—',
            },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-2xl border border-slate-200 bg-white px-4 py-3.5 dark:border-slate-700 dark:bg-[#142039]"
            >
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{item.label}</p>
              <p className="mt-1 text-xl font-extrabold tracking-tight text-slate-900 tabular-nums dark:text-slate-100">
                {item.value}
              </p>
            </div>
          ))}
        </section>
      )}

      {notice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-2.5 text-sm text-emerald-900 dark:border-emerald-700/60 dark:bg-emerald-950/30 dark:text-emerald-100"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <AlertCircle size={16} aria-hidden="true" />
            {notice}
          </span>
          <Button variant="ghost" className="min-h-12" onClick={() => setNotice(null)}>
            Dismiss
          </Button>
        </div>
      )}

      <TabBar
        label="Queue sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'verification', label: 'Verification Queue' },
          { id: 'duplicates', label: 'Duplicates & Canonical Mapping' },
          { id: 'reports', label: 'Student Error Reports' },
        ]}
      />

      {tab === 'verification' && <VerificationQueueTab onNotice={setNotice} />}
      {tab === 'duplicates' && <DuplicatesTab onNotice={setNotice} />}
      {tab === 'reports' && <ReportsTab onNotice={setNotice} />}
    </div>
  );
}
