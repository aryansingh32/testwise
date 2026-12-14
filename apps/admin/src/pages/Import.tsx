import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  FileArchive,
  FileSpreadsheet,
  FolderSearch,
  Layers,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Undo2,
  Upload,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  Badge,
  Button,
  DraftNumberInput,
  Empty,
  ErrorBox,
  Field,
  fmtDate,
  Input,
  PageHeader,
  Pager,
  QueryNotice,
  Select,
  statusTone,
  TabBar,
  Table,
  Toggle,
  cx,
} from '../components/ui';
import { api, ApiError, can, download } from '../lib/api';

type ImportMode = 'bulk' | 'spreadsheet';

type JobStatus =
  | 'PENDING'
  | 'STAGING'
  | 'VALIDATING'
  | 'CLASSIFYING'
  | 'IMPORTING'
  | 'COMPLETED'
  | 'FAILED'
  | 'PAUSED'
  | 'ROLLED_BACK';

const ACTIVE_JOB_STATUSES = new Set<JobStatus>(['STAGING', 'VALIDATING', 'CLASSIFYING', 'IMPORTING']);
const COMMITTABLE_JOB_STATUSES = new Set<JobStatus>(['PENDING', 'STAGING', 'VALIDATING', 'CLASSIFYING', 'PAUSED']);
const RESUMABLE_JOB_STATUSES = new Set<JobStatus>(['PENDING', 'STAGING', 'VALIDATING', 'CLASSIFYING', 'PAUSED', 'FAILED', 'IMPORTING']);

const SOURCE_DIR_RE = /^data\/[a-z0-9._-]+(?:\/[a-z0-9._-]+)*$/i;

interface ImportJobCheckpoint {
  lastRefId?: string;
  batchNo?: number;
  includeHeld?: boolean;
}

interface ImportJobRow {
  id: string;
  sourceDir: string;
  jobType: string;
  status: JobStatus;
  totalItems: number;
  processedItems: number;
  createdItems: number;
  updatedItems: number;
  heldItems: number;
  failedItems: number;
  skippedItems: number;
  checkpoint: ImportJobCheckpoint | null;
  summary: Record<string, unknown> | null;
  errorLog: unknown;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ImportJobDetail extends ImportJobRow {
  stagingBreakdown: {
    byStatus: Record<string, number>;
    byDisposition: Record<string, number>;
  };
}

interface StagingRowItem {
  id: string;
  jobId: string;
  refId: string;
  sourceHash: string;
  disposition: string;
  reasons: string[];
  questionId: string | null;
  errorMessage: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

interface StagingRowsResponse {
  items: StagingRowItem[];
  total: number;
  page: number;
  pageSize: number;
}

interface InventoryResponse {
  sourceDir: string;
  files: Record<string, { exists: boolean; bytes: number; sha256?: string }>;
  taxonomy: {
    version: string;
    exams: number;
    subjects: number;
    chapters: number;
    examSubjects: number;
    examSyllabusNodes: number;
  };
  reconciliation: {
    version?: string;
    sources?: {
      primaryFile?: string;
      primaryRows?: number;
      reviewFile?: string;
      reviewRows?: number;
      totalSourceRecords?: number;
      accountedSourceRecords?: number;
      uniqueSourceIds?: number;
      reconciledExact?: boolean;
    };
    deduplication?: {
      canonicalQuestionsTotal?: number;
      mergedSourceRecordsDelta?: number;
      withinExamDuplicateGroups?: number;
      crossExamDuplicateGroups?: number;
      conflictingDuplicateGroups?: number;
    };
  } | null;
  images: {
    manifestCount: number;
    verifiedFiles: number;
    missingFiles: number;
    sha256Mismatches: number;
    magicByteErrors: number;
    sampleErrors: { storageKey: string; error: string }[];
  };
  questions: {
    total: number;
    malformedLines: number;
    dispositions: Record<string, number>;
    byType: Record<string, number>;
    byAnswerSpecKind: Record<string, number>;
    byExam: Record<string, number>;
    bySubject: Record<string, number>;
    holdReasons: Record<string, number>;
    withAssets: number;
    verifiedAssetRefs: number;
    failedAssetRefs: number;
    missingTopicCount: number;
    missingSubtopicCount: number;
    unclassifiedReviewCount: number;
  };
  classifications: {
    total: number;
    byMethod: Record<string, number>;
    byStatus: Record<string, number>;
  };
  database: {
    reachable: boolean;
    exams: number;
    subjects: number;
    chapters: number;
    topics: number;
    subtopics: number;
    examSubjects: number;
    syllabusNodes: number;
    questions: number;
    pyqboxQuestions: number;
    importJobs: number;
  };
}

interface QuestionSummaryResponse {
  total: number;
  byStatus: Record<string, number>;
  publishEligible: number;
  contentVerified: number;
  missingSolutions: number;
  missingHindi: number;
  pendingClassifications: number;
  openErrorReports: number;
  activeImportJobs: number;
}

interface ClassifyResponse {
  sourceDir: string;
  sourceSummary: {
    totalQuestions: number;
    totalClassifications: number;
    byMethod: Record<string, number>;
    byStatus: Record<string, number>;
    primaryPending: number;
    unclassifiedReview: number;
    pendingBySubject: Record<string, number>;
    pendingByExam: Record<string, number>;
  };
  database: {
    classifications: { method: string; status: string; count: number }[];
  };
}

type SyncEntityStats = number | { total: number; created: number; enriched: number };

interface SyncTaxonomyResponse {
  dryRun: boolean;
  exams: SyncEntityStats;
  subjects: SyncEntityStats;
  examSubjects: SyncEntityStats;
  chapters: SyncEntityStats;
  topics: SyncEntityStats;
  subtopics: SyncEntityStats;
  syllabusNodes: SyncEntityStats;
}

interface StageResponse {
  dryRun: boolean;
  jobId: string | null;
  status: string;
  totalItems: number;
  validReadyCount: number;
  heldCount: number;
  failedCount: number;
  includeHeld: boolean;
  limit: number | null;
  assetStats: {
    uniqueFilesChecked: number;
    verifiedFiles: number;
    failedFiles: number;
  };
  errorsSample: { line: number; refId?: string; errors: string[] }[];
}

interface VerifyResponse {
  ok: boolean;
  sourceDir: string;
  job: {
    id: string;
    status: string;
    processedItems: number;
    createdItems: number;
    updatedItems: number;
    failedItems: number;
    skippedItems: number;
  } | null;
  counts: {
    exams: number;
    subjects: number;
    chapters: number;
    syllabusNodes: number;
    totalQuestions: number;
    pyqboxQuestions: number;
    baselineQuestions: number;
    tests: number;
    testSeries: number;
  };
  assetsChecked: number;
  missingAssetsOnDisk: number;
  answerSpecSamplesChecked: number;
  invalidAnswerSpecs: number;
}

// Legacy single-file spreadsheet types
interface ValidationResult {
  id: string;
  fileName: string;
  totalRows: number;
  validRows: number;
  errorRows: number;
  creates: number;
  updates: number;
  newTopics: string[];
  errors: { row: number; refId?: string; messages: string[] }[];
  preview: { row: number; refId: string | null; type: string; difficulty: string; textEn: string; hasHindi: boolean; action: string }[];
}

interface LegacyBatch {
  id: string;
  fileName: string;
  status: string;
  totalRows: number;
  validRows: number;
  errorRows: number;
  importedAt: string | null;
  createdAt: string;
}

const jobBadgeTone = (s: string) => {
  switch (s) {
    case 'COMPLETED':
    case 'IMPORTED':
      return 'green' as const;
    case 'IMPORTING':
    case 'STAGING':
    case 'VALIDATING':
    case 'CLASSIFYING':
      return 'blue' as const;
    case 'PAUSED':
    case 'PENDING':
    case 'VALIDATED':
      return 'amber' as const;
    case 'FAILED':
      return 'red' as const;
    case 'ROLLED_BACK':
    case 'SKIPPED':
      return 'gray' as const;
    default:
      return statusTone(s);
  }
};

function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function sortedEntries(record: Record<string, number> | undefined): [string, number][] {
  return Object.entries(record ?? {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** Accessible native `<dialog>` confirmation overlay. */
function NativeConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  busy?: boolean;
  error?: unknown;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const onCancelRef = useRef(onCancel);
  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.returnValue = '';
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      onClose={(e) => {
        e.currentTarget.returnValue = '';
        onCancelRef.current();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-1.5rem)] max-w-lg overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:overflow-hidden backdrop:overscroll-contain backdrop:bg-slate-950/50 dark:border-slate-700 dark:bg-[#142039] dark:text-slate-100"
    >
      <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-700">
        <div className="flex items-start justify-between gap-3">
          <h1 id={titleId} className="min-w-0 break-words text-lg font-bold">
            {title}
          </h1>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => ref.current?.close('cancel')}
            aria-label="Close confirmation dialog"
            className="min-h-12 min-w-12 px-2"
          >
            ×
          </Button>
        </div>
      </div>
      <div className="space-y-4 p-5">
        <p className="text-sm text-slate-700 dark:text-slate-200">{message}</p>
        <ErrorBox error={error} />
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            autoFocus
            disabled={busy}
            onClick={() => ref.current?.close('cancel')}
          >
            Cancel
          </Button>
          <Button type="button" variant="danger" disabled={busy} onClick={onConfirm}>
            {busy ? 'Rolling back…' : confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

export function ImportPage() {
  const [mode, setMode] = useState<ImportMode>('bulk');

  return (
    <>
      <PageHeader
        title="Question Bank Ingestion"
        subtitle="Stage, validate, and commit 80k bulk datasets with SHA-256 asset verification, or upload single-file spreadsheets."
      />

      <TabBar
        label="Ingestion modes"
        value={mode}
        onChange={setMode}
        tabs={[
          { id: 'bulk', label: '80k Bulk Dataset Jobs' },
          { id: 'spreadsheet', label: 'Single-File Spreadsheet (CSV / XLSX)' },
        ]}
      />

      {mode === 'bulk' ? <BulkDatasetJobsPanel /> : <SpreadsheetImportPanel />}
    </>
  );
}

function BulkDatasetJobsPanel() {
  const qc = useQueryClient();
  const writable = can('content.write');

  // Configuration bar state
  const [sourceDir, setSourceDir] = useState('data/question-bank-v5');
  const [batchSize, setBatchSize] = useState(500);
  const [limitText, setLimitText] = useState('');
  const [includeHeld, setIncludeHeld] = useState(false);
  const [syncDryRun, setSyncDryRun] = useState(true);

  // Selected job & staging inspector filters
  const [selectedJobId, setSelectedJobId] = useState<string>('');
  const [rowStatusFilter, setRowStatusFilter] = useState<string>('');
  const [rowDispFilter, setRowDispFilter] = useState<string>('');
  const [rowPage, setRowPage] = useState(1);

  // Inspection / action output state
  const [inventoryData, setInventoryData] = useState<{ inv: InventoryResponse; dbSummary: QuestionSummaryResponse | null } | null>(null);
  const [classifyData, setClassifyData] = useState<ClassifyResponse | null>(null);
  const [syncData, setSyncData] = useState<SyncTaxonomyResponse | null>(null);
  const [stageData, setStageData] = useState<StageResponse | null>(null);
  const [verifyData, setVerifyData] = useState<VerifyResponse | null>(null);
  const [jobActionNotice, setJobActionNotice] = useState<string | null>(null);
  const [jobActionError, setJobActionError] = useState<unknown>(null);

  // Rollback confirmation dialog
  const [rollbackTarget, setRollbackTarget] = useState<ImportJobRow | null>(null);
  const [rollbackError, setRollbackError] = useState<unknown>(null);

  const normalizedSourceDir = sourceDir.trim();
  const sourceDirValid =
    normalizedSourceDir.length >= 1 &&
    normalizedSourceDir.length <= 200 &&
    !normalizedSourceDir.includes('..') &&
    SOURCE_DIR_RE.test(normalizedSourceDir);

  const parsedLimit = limitText.trim() === '' ? undefined : Number(limitText);
  const limitValid =
    parsedLimit === undefined ||
    (Number.isInteger(parsedLimit) && parsedLimit >= 1 && parsedLimit <= 100_000);

  const configValid = sourceDirValid && limitValid && batchSize >= 50 && batchSize <= 1000;

  // Poll jobs list when any job is in an active status or a commit/resume request is running
  const [isPollingBoost, setIsPollingBoost] = useState(false);

  const jobsQuery = useQuery({
    queryKey: ['import-jobs'],
    queryFn: () => api<ImportJobRow[]>('/v1/admin/import-jobs'),
    refetchInterval: (query) => {
      const rows = query.state.data ?? [];
      if (isPollingBoost || rows.some((j) => ACTIVE_JOB_STATUSES.has(j.status))) {
        return 2500;
      }
      return false;
    },
  });

  const jobs = jobsQuery.data ?? [];

  useEffect(() => {
    if (!jobs.length) return;
    if (!selectedJobId || !jobs.some((j) => j.id === selectedJobId)) {
      setSelectedJobId(jobs[0].id);
    }
  }, [jobs, selectedJobId]);

  const activeJobQuery = useQuery({
    queryKey: ['import-job', selectedJobId],
    queryFn: () => api<ImportJobDetail>(`/v1/admin/import-jobs/${encodeURIComponent(selectedJobId)}`),
    enabled: Boolean(selectedJobId),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (isPollingBoost || (status && ACTIVE_JOB_STATUSES.has(status))) {
        return 2500;
      }
      return false;
    },
  });

  const rowsQuery = useQuery({
    queryKey: ['import-job-rows', selectedJobId, rowStatusFilter, rowDispFilter, rowPage],
    queryFn: () => {
      const sp = new URLSearchParams({ page: String(rowPage), pageSize: '20' });
      if (rowStatusFilter) sp.set('status', rowStatusFilter);
      if (rowDispFilter) sp.set('disposition', rowDispFilter);
      return api<StagingRowsResponse>(`/v1/admin/import-jobs/${encodeURIComponent(selectedJobId)}/rows?${sp.toString()}`);
    },
    enabled: Boolean(selectedJobId),
  });

  const refreshJobs = async (jobIdToRefresh?: string) => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['import-jobs'] }),
      qc.invalidateQueries({ queryKey: ['import-job', jobIdToRefresh ?? selectedJobId] }),
      qc.invalidateQueries({ queryKey: ['import-job-rows', jobIdToRefresh ?? selectedJobId] }),
      qc.invalidateQueries({ queryKey: ['questions'] }),
      qc.invalidateQueries({ queryKey: ['taxonomy-tree'] }),
      qc.invalidateQueries({ queryKey: ['taxonomy'] }),
    ]);
  };

  // Action strip mutations
  const inventoryMut = useMutation({
    mutationFn: async () => {
      const [inv, summaryRes] = await Promise.allSettled([
        api<InventoryResponse>('/v1/admin/import-jobs/inventory', {
          method: 'POST',
          json: { sourceDir: normalizedSourceDir },
        }),
        api<QuestionSummaryResponse>('/v1/admin/questions/summary'),
      ]);
      if (inv.status === 'rejected') throw inv.reason;
      return {
        inv: inv.value,
        dbSummary: summaryRes.status === 'fulfilled' ? summaryRes.value : null,
      };
    },
    onSuccess: (res) => {
      setInventoryData(res);
    },
  });

  const classifyMut = useMutation({
    mutationFn: () =>
      api<ClassifyResponse>('/v1/admin/import-jobs/classify', {
        method: 'POST',
        json: { sourceDir: normalizedSourceDir, apply: false },
      }),
    onSuccess: (res) => {
      setClassifyData(res);
    },
  });

  const syncMut = useMutation({
    mutationFn: () =>
      api<SyncTaxonomyResponse>('/v1/admin/import-jobs/sync-taxonomy', {
        method: 'POST',
        json: { sourceDir: normalizedSourceDir, dryRun: syncDryRun, includeJsonlTopics: true },
      }),
    onSuccess: async (res) => {
      setSyncData(res);
      if (!res.dryRun) {
        await Promise.all([
          qc.invalidateQueries({ queryKey: ['taxonomy-tree'] }),
          qc.invalidateQueries({ queryKey: ['taxonomy'] }),
        ]);
      }
    },
  });

  const stageMut = useMutation({
    mutationFn: (dryRun: boolean) =>
      api<StageResponse>('/v1/admin/import-jobs/stage', {
        method: 'POST',
        json: {
          sourceDir: normalizedSourceDir,
          dryRun,
          includeHeld,
          batchSize,
          ...(parsedLimit !== undefined ? { limit: parsedLimit } : {}),
        },
      }),
    onSuccess: async (res) => {
      setStageData(res);
      if (!res.dryRun && res.jobId) {
        setSelectedJobId(res.jobId);
        setRowPage(1);
        await refreshJobs(res.jobId);
      }
    },
  });

  // Per-job mutations
  const commitMut = useMutation({
    mutationFn: ({ jobId, mode }: { jobId: string; mode: 'commit' | 'resume' }) => {
      setIsPollingBoost(true);
      return api<ImportJobRow & { alreadyCompleted?: boolean }>(
        `/v1/admin/import-jobs/${encodeURIComponent(jobId)}/${mode}`,
        {
          method: 'POST',
          json: {
            batchSize,
            includeHeld,
            ...(parsedLimit !== undefined ? { limit: parsedLimit } : {}),
          },
        },
      );
    },
    onMutate: () => {
      setJobActionError(null);
      setJobActionNotice(null);
    },
    onSuccess: async (res, vars) => {
      setIsPollingBoost(false);
      setSelectedJobId(vars.jobId);
      setJobActionNotice(
        res.alreadyCompleted
          ? `Job ${vars.jobId} is already completed.`
          : `Job ${vars.jobId} finished batch run with status ${res.status} (${res.processedItems}/${res.totalItems} processed).`,
      );
      await refreshJobs(vars.jobId);
    },
    onError: async (err, vars) => {
      setIsPollingBoost(false);
      if (err instanceof ApiError && err.status === 0) {
        setJobActionNotice(
          `The ${vars.mode} request exceeded the 30s HTTP socket timeout, but the API may still be committing batches in the background. Live polling will reflect progress; use Pause or set a Limit (e.g. 2000) for chunked commits.`,
        );
      }
      setJobActionError(err);
      await refreshJobs(vars.jobId);
    },
  });

  const pauseMut = useMutation({
    mutationFn: (jobId: string) => api<ImportJobRow>(`/v1/admin/import-jobs/${encodeURIComponent(jobId)}/pause`, { method: 'POST' }),
    onMutate: () => {
      setJobActionError(null);
      setJobActionNotice(null);
    },
    onSuccess: async (res) => {
      setJobActionNotice(`Pause requested for job ${res.id} (status: ${res.status}).`);
      await refreshJobs(res.id);
    },
    onError: setJobActionError,
  });

  const verifyMut = useMutation({
    mutationFn: (opts: { sourceDir?: string; jobId?: string }) =>
      api<VerifyResponse>('/v1/admin/import-jobs/verify', {
        method: 'POST',
        json: {
          sourceDir: opts.sourceDir && SOURCE_DIR_RE.test(opts.sourceDir) ? opts.sourceDir : normalizedSourceDir,
          ...(opts.jobId ? { jobId: opts.jobId } : {}),
        },
      }),
    onMutate: () => {
      setJobActionError(null);
    },
    onSuccess: (res) => {
      setVerifyData(res);
    },
    onError: setJobActionError,
  });

  const rollbackMut = useMutation({
    mutationFn: (jobId: string) =>
      api<{ id: string; status: string; deletedQuestions: number }>(
        `/v1/admin/import-jobs/${encodeURIComponent(jobId)}/rollback`,
        { method: 'POST' },
      ),
    onMutate: () => {
      setRollbackError(null);
      setJobActionError(null);
    },
    onSuccess: async (res) => {
      setRollbackTarget(null);
      setJobActionNotice(`Rolled back job ${res.id}: removed ${res.deletedQuestions} draft question(s) and reset staging rows.`);
      await refreshJobs(res.id);
    },
    onError: (err) => {
      setRollbackError(err);
      setJobActionError(err);
    },
  });

  const activeJob = activeJobQuery.data;

  return (
    <div className="space-y-6">
      {/* Configuration Bar + Action Strip */}
      <section
        aria-label="Bulk dataset configuration and pipeline actions"
        className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#142039]"
      >
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_140px_140px_auto]">
          <Field
            label="Source Directory"
            hint="Relative path under data/"
            error={!sourceDirValid ? 'Must be a relative path under data/ (no .. traversal).' : undefined}
          >
            <Input
              value={sourceDir}
              onChange={(e) => setSourceDir(e.target.value)}
              placeholder="data/question-bank-v5"
              maxLength={200}
            />
          </Field>

          <Field label="Batch Size" hint="50–1000 rows">
            <DraftNumberInput
              integer
              min={50}
              max={1000}
              value={batchSize}
              onCommit={setBatchSize}
              ariaLabel="Batch Size"
            />
          </Field>

          <Field
            label="Row Limit (optional)"
            hint="Blank = full dataset"
            error={!limitValid ? 'Integer 1–100,000.' : undefined}
          >
            <Input
              type="number"
              min={1}
              max={100000}
              step={1}
              value={limitText}
              onChange={(e) => setLimitText(e.target.value)}
              placeholder="All"
            />
          </Field>

          <div className="flex flex-wrap items-end gap-4 pb-1">
            <Toggle
              checked={includeHeld}
              onChange={setIncludeHeld}
              label="Include HELD"
              ariaLabel="Include HELD questions during staging and commit"
            />
            <Toggle
              checked={syncDryRun}
              onChange={setSyncDryRun}
              label={syncDryRun ? 'Taxonomy Dry-Run' : 'Apply Taxonomy'}
              ariaLabel="Toggle dry-run vs apply for canonical taxonomy sync"
            />
          </div>
        </div>

        {includeHeld && (
          <div
            role="status"
            className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-700 dark:bg-[#3b301e] dark:text-[#fbd38d]"
          >
            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <p>
              <strong>HELD rows enabled:</strong> Questions with source quality warnings (short prompts, missing diagrams, duplicate options, or key discrepancies) will still enter as{' '}
              <strong>DRAFT</strong> and require manual review before approval.
            </p>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4 dark:border-slate-700">
          <Button
            variant="secondary"
            disabled={!sourceDirValid || inventoryMut.isPending}
            onClick={() => inventoryMut.mutate()}
          >
            <FolderSearch size={15} aria-hidden="true" />
            {inventoryMut.isPending ? 'Inspecting dataset…' : 'Inventory Dataset'}
          </Button>
          <Button
            variant="secondary"
            disabled={!sourceDirValid || classifyMut.isPending}
            onClick={() => classifyMut.mutate()}
          >
            <Layers size={15} aria-hidden="true" />
            {classifyMut.isPending ? 'Analyzing classifications…' : 'Classification Report'}
          </Button>
          <Button
            variant="secondary"
            disabled={!sourceDirValid || verifyMut.isPending}
            onClick={() => verifyMut.mutate({ sourceDir: normalizedSourceDir, jobId: selectedJobId || undefined })}
          >
            <ShieldCheck size={15} aria-hidden="true" />
            {verifyMut.isPending && !verifyMut.variables?.jobId ? 'Verifying integrity…' : 'Verify Integrity'}
          </Button>
          {writable && (
            <>
              <Button
                variant="secondary"
                disabled={!sourceDirValid || syncMut.isPending}
                onClick={() => syncMut.mutate()}
              >
                <Database size={15} aria-hidden="true" />
                {syncMut.isPending
                  ? 'Syncing taxonomy…'
                  : syncDryRun
                    ? 'Sync Canonical Taxonomy (Dry-Run)'
                    : 'Apply Canonical Taxonomy'}
              </Button>
              <Button
                variant="secondary"
                disabled={!configValid || stageMut.isPending}
                onClick={() => stageMut.mutate(true)}
              >
                <ShieldCheck size={15} aria-hidden="true" />
                {stageMut.isPending && stageMut.variables === true ? 'Validating…' : 'Validate Dry-Run'}
              </Button>
              <Button
                disabled={!configValid || stageMut.isPending}
                onClick={() => stageMut.mutate(false)}
              >
                <Upload size={15} aria-hidden="true" />
                {stageMut.isPending && stageMut.variables === false ? 'Staging dataset…' : 'Stage Dataset Job'}
              </Button>
            </>
          )}
        </div>

        {(inventoryMut.error || classifyMut.error || syncMut.error || stageMut.error) && (
          <div className="mt-3 space-y-2">
            <ErrorBox error={inventoryMut.error} />
            <ErrorBox error={classifyMut.error} />
            <ErrorBox error={syncMut.error} />
            <ErrorBox error={stageMut.error} />
          </div>
        )}
      </section>

      {/* Inspection & Preflight Output Panels */}
      {inventoryData && (
        <InventoryBreakdownPanel
          inv={inventoryData.inv}
          dbSummary={inventoryData.dbSummary}
          onClose={() => setInventoryData(null)}
        />
      )}

      {classifyData && (
        <ClassifyBreakdownPanel data={classifyData} onClose={() => setClassifyData(null)} />
      )}

      {syncData && (
        <SyncTaxonomyBreakdownPanel data={syncData} onClose={() => setSyncData(null)} />
      )}

      {stageData && (
        <StageResultPanel data={stageData} onClose={() => setStageData(null)} />
      )}

      {verifyData && (
        <VerifyResultPanel data={verifyData} onClose={() => setVerifyData(null)} />
      )}

      {/* Import Jobs Ledger */}
      <section
        aria-label="Import jobs ledger"
        className="space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Import Jobs Ledger</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Select a job to inspect staging rows or resume from its checkpoint. Polls automatically while active.
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void jobsQuery.refetch()}
            disabled={jobsQuery.isFetching}
          >
            <RefreshCw size={14} className={jobsQuery.isFetching ? 'motion-safe:animate-spin' : undefined} aria-hidden="true" />
            Refresh
          </Button>
        </div>

        {jobActionNotice && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-sm text-indigo-900 dark:border-indigo-700 dark:bg-[#19355e] dark:text-[#9ec5ff]"
          >
            <Activity size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <p>{jobActionNotice}</p>
          </div>
        )}

        <ErrorBox error={jobActionError} />

        {jobsQuery.error || jobsQuery.isLoading ? (
          <QueryNotice error={jobsQuery.error} onRetry={() => void jobsQuery.refetch()} loadingLabel="Loading import jobs…" />
        ) : !jobs.length ? (
          <Empty>No bulk import jobs staged yet. Run Inventory Dataset or Stage Dataset Job above to begin.</Empty>
        ) : (
          <div
            className="data-table-scroll w-full min-w-0 overflow-x-auto overscroll-x-contain rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
            role="region"
            tabIndex={0}
            aria-label="Bulk import jobs table"
          >
            <table className="min-w-max w-full text-left text-sm tabular-nums">
              <caption className="sr-only">Persistent bulk dataset import jobs</caption>
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:border-slate-700 dark:bg-[#1b2a45] dark:text-slate-300">
                <tr>
                  <th scope="col" className="px-4 py-3">Job / Source</th>
                  <th scope="col" className="px-4 py-3">Status</th>
                  <th scope="col" className="px-4 py-3">Progress</th>
                  <th scope="col" className="px-4 py-3">Created / Updated / Skipped / Failed</th>
                  <th scope="col" className="px-4 py-3">Checkpoint</th>
                  <th scope="col" className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                {jobs.map((job) => {
                  const selected = job.id === selectedJobId;
                  const pct = job.totalItems > 0 ? Math.min(100, Math.round((job.processedItems / job.totalItems) * 100)) : 0;
                  const canCommitStart = writable && COMMITTABLE_JOB_STATUSES.has(job.status) && job.status !== 'PAUSED' && job.processedItems === 0;
                  const canResume = writable && RESUMABLE_JOB_STATUSES.has(job.status) && !canCommitStart;
                  const canPause = writable && job.status !== 'COMPLETED' && job.status !== 'ROLLED_BACK';
                  const canRollback = writable && job.status !== 'ROLLED_BACK';
                  const busyThis =
                    (commitMut.isPending && commitMut.variables?.jobId === job.id) ||
                    (pauseMut.isPending && pauseMut.variables === job.id) ||
                    (verifyMut.isPending && verifyMut.variables?.jobId === job.id) ||
                    (rollbackMut.isPending && rollbackMut.variables === job.id);

                  return (
                    <tr
                      key={job.id}
                      className={cx(
                        selected
                          ? 'bg-amber-50/70 dark:bg-[#3b301e]/35'
                          : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/35',
                      )}
                    >
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedJobId(job.id);
                            setRowPage(1);
                          }}
                          className="min-h-12 text-left"
                        >
                          <div className="font-mono text-xs font-bold text-slate-900 underline decoration-slate-300 dark:text-slate-100">
                            {job.id}
                          </div>
                          <div title={job.sourceDir} className="max-w-[190px] truncate text-xs text-slate-600 dark:text-slate-300">
                            {job.sourceDir.replace(/^.*?\/(data\/)/, '$1')}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {fmtDate(job.createdAt)} · HELD: {job.heldItems}
                          </div>
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={jobBadgeTone(job.status)}>{job.status.replace('_', ' ')}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="w-36 space-y-1">
                          <div className="flex justify-between text-xs font-semibold">
                            <span>{job.processedItems.toLocaleString()} / {job.totalItems.toLocaleString()}</span>
                            <span>{pct}%</span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700" aria-hidden="true">
                            <div
                              className="h-full rounded-full bg-brand-500 transition-[width] duration-200"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="flex flex-wrap gap-x-2 gap-y-1">
                          <span className="text-emerald-700 dark:text-emerald-300">+{job.createdItems} new</span>
                          <span className="text-indigo-700 dark:text-indigo-300">~{job.updatedItems} upd</span>
                          <span className="text-slate-600 dark:text-slate-300">{job.skippedItems} skip</span>
                          <span className={job.failedItems > 0 ? 'font-bold text-rose-700 dark:text-rose-300' : 'text-slate-500'}>
                            {job.failedItems} fail
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                        {job.checkpoint?.lastRefId ? (
                          <div>
                            <div title={job.checkpoint.lastRefId} className="max-w-[145px] truncate">
                              {job.checkpoint.lastRefId}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              batch #{job.checkpoint.batchNo ?? 0}
                              {job.checkpoint.includeHeld ? ' · +HELD' : ''}
                            </div>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <Link
                            to={`/questions?importJobId=${encodeURIComponent(job.id)}`}
                            className="inline-flex min-h-12 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                          >
                            Questions <ExternalLink size={12} aria-hidden="true" />
                          </Link>
                          {canCommitStart && (
                            <Button
                              size="sm"
                              disabled={busyThis || commitMut.isPending}
                              onClick={() => commitMut.mutate({ jobId: job.id, mode: 'commit' })}
                            >
                              <Play size={13} aria-hidden="true" /> Commit / Start
                            </Button>
                          )}
                          {canResume && (
                            <Button
                              size="sm"
                              disabled={busyThis || commitMut.isPending}
                              onClick={() => commitMut.mutate({ jobId: job.id, mode: 'resume' })}
                            >
                              <Play size={13} aria-hidden="true" /> Resume
                            </Button>
                          )}
                          {canPause && (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={busyThis}
                              onClick={() => pauseMut.mutate(job.id)}
                            >
                              <Pause size={13} aria-hidden="true" /> Pause
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={busyThis}
                            onClick={() => verifyMut.mutate({ sourceDir: job.sourceDir, jobId: job.id })}
                          >
                            <ShieldCheck size={13} aria-hidden="true" /> Verify
                          </Button>
                          {canRollback && (
                            <Button
                              size="sm"
                              variant="danger"
                              disabled={busyThis}
                              onClick={() => {
                                setRollbackError(null);
                                setRollbackTarget(job);
                              }}
                            >
                              <RotateCcw size={13} aria-hidden="true" /> Rollback
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Active Job Details & Staging Row Inspector */}
      {selectedJobId && (
        <section
          aria-label="Staging row inspector"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
        >
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-[#1b2a45]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Staging Row Inspector — <span className="font-mono">{selectedJobId}</span>
                </h2>
                {activeJob && (
                  <p className="mt-0.5 text-xs text-slate-600 tabular-nums dark:text-slate-300">
                    {activeJob.sourceDir} · Status: <strong>{activeJob.status}</strong> · Started {fmtDate(activeJob.startedAt)} · Finished {fmtDate(activeJob.finishedAt)}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  aria-label="Filter staging rows by status"
                  value={rowStatusFilter}
                  onChange={(e) => {
                    setRowStatusFilter(e.target.value);
                    setRowPage(1);
                  }}
                >
                  <option value="">All statuses</option>
                  <option value="STAGED">STAGED</option>
                  <option value="VALIDATED">VALIDATED</option>
                  <option value="IMPORTED">IMPORTED</option>
                  <option value="FAILED">FAILED</option>
                  <option value="SKIPPED">SKIPPED</option>
                  <option value="ROLLED_BACK">ROLLED_BACK</option>
                </Select>
                <Select
                  aria-label="Filter staging rows by disposition"
                  value={rowDispFilter}
                  onChange={(e) => {
                    setRowDispFilter(e.target.value);
                    setRowPage(1);
                  }}
                >
                  <option value="">All dispositions</option>
                  <option value="READY_DRAFT">READY_DRAFT</option>
                  <option value="HELD">HELD</option>
                </Select>
                {(rowStatusFilter || rowDispFilter) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setRowStatusFilter('');
                      setRowDispFilter('');
                      setRowPage(1);
                    }}
                  >
                    Clear filters
                  </Button>
                )}
              </div>
            </div>

            {activeJob && (
              <div className="mt-3 flex flex-wrap gap-2 tabular-nums">
                {Object.entries(activeJob.stagingBreakdown.byDisposition).map(([disp, count]) => (
                  <button
                    key={disp}
                    type="button"
                    onClick={() => {
                      setRowDispFilter((prev) => (prev === disp ? '' : disp));
                      setRowPage(1);
                    }}
                    className={cx(
                      'min-h-12 rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors',
                      rowDispFilter === disp
                        ? 'border-amber-500 bg-amber-100 text-amber-950 dark:bg-[#3b301e] dark:text-[#fbd38d]'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200',
                    )}
                  >
                    {disp}: {count.toLocaleString()}
                  </button>
                ))}
                {Object.entries(activeJob.stagingBreakdown.byStatus).map(([st, count]) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      setRowStatusFilter((prev) => (prev === st ? '' : st));
                      setRowPage(1);
                    }}
                    className={cx(
                      'min-h-12 rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors',
                      rowStatusFilter === st
                        ? 'border-amber-500 bg-amber-100 text-amber-950 dark:bg-[#3b301e] dark:text-[#fbd38d]'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200',
                    )}
                  >
                    {st}: {count.toLocaleString()}
                  </button>
                ))}
              </div>
            )}
          </div>

          {activeJob?.errorLog ? <JobErrorLogBanner errorLog={activeJob.errorLog} /> : null}

          <div className="p-4">
            {rowsQuery.error || rowsQuery.isLoading ? (
              <QueryNotice
                error={rowsQuery.error}
                onRetry={() => void rowsQuery.refetch()}
                loadingLabel="Loading staging rows…"
              />
            ) : !rowsQuery.data?.items.length ? (
              <Empty>No staging rows match the selected filters.</Empty>
            ) : (
              <>
                <div
                  className="data-table-scroll w-full min-w-0 overflow-x-auto overscroll-x-contain rounded-xl border border-slate-200 dark:border-slate-700"
                  role="region"
                  tabIndex={0}
                  aria-label="Staging rows table"
                >
                  <table className="min-w-max w-full text-left text-sm tabular-nums">
                    <caption className="sr-only">Staged question rows for import job {selectedJobId}</caption>
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300">
                      <tr>
                        <th scope="col" className="px-4 py-2.5">refId</th>
                        <th scope="col" className="px-4 py-2.5">Disposition</th>
                        <th scope="col" className="px-4 py-2.5">Status</th>
                        <th scope="col" className="px-4 py-2.5">Hold Reasons</th>
                        <th scope="col" className="px-4 py-2.5">Error Message</th>
                        <th scope="col" className="px-4 py-2.5">Question</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                      {rowsQuery.data.items.map((r) => (
                        <tr key={r.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/35">
                          <td className="px-4 py-2.5 font-mono text-xs font-semibold">{r.refId}</td>
                          <td className="px-4 py-2.5">
                            <Badge tone={r.disposition === 'HELD' ? 'amber' : 'green'}>{r.disposition}</Badge>
                          </td>
                          <td className="px-4 py-2.5">
                            <Badge tone={jobBadgeTone(r.status)}>{r.status}</Badge>
                          </td>
                          <td className="max-w-xs px-4 py-2.5">
                            {r.reasons.length ? (
                              <div className="flex flex-wrap gap-1">
                                {r.reasons.map((reason) => (
                                  <span
                                    key={reason}
                                    className="rounded bg-amber-50 px-1.5 py-0.5 font-mono text-xs text-amber-900 dark:bg-[#3b301e] dark:text-[#fbd38d]"
                                  >
                                    {reason}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>
                          <td className="max-w-sm px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300">
                            {r.errorMessage || <span className="text-slate-400">—</span>}
                          </td>
                          <td className="px-4 py-2.5 text-xs">
                            {r.questionId ? (
                              <Link
                                to={`/questions/${r.questionId}`}
                                className="inline-flex items-center gap-1 font-semibold text-slate-800 underline decoration-slate-300 hover:text-amber-700 dark:text-slate-200"
                              >
                                Open <ExternalLink size={12} aria-hidden="true" />
                              </Link>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <Pager
                  page={rowsQuery.data.page}
                  pageSize={rowsQuery.data.pageSize}
                  total={rowsQuery.data.total}
                  onPage={setRowPage}
                />
              </>
            )}
          </div>
        </section>
      )}

      <NativeConfirmDialog
        open={Boolean(rollbackTarget)}
        title={`Rollback Drafts for ${rollbackTarget?.id ?? ''}?`}
        message={`This deletes DRAFT questions created by job ${rollbackTarget?.id ?? ''} and marks imported staging rows as ROLLED_BACK. Rollback is blocked with 409 Conflict if any question was reviewed/approved or attached to a test.`}
        confirmLabel="Rollback Drafts"
        busy={rollbackMut.isPending}
        error={rollbackError}
        onCancel={() => {
          if (!rollbackMut.isPending) {
            setRollbackTarget(null);
            setRollbackError(null);
          }
        }}
        onConfirm={() => {
          if (rollbackTarget) rollbackMut.mutate(rollbackTarget.id);
        }}
      />
    </div>
  );
}

function PanelHeader({
  title,
  subtitle,
  badge,
  onClose,
}: {
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-[#1b2a45]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{title}</h3>
          {badge}
        </div>
        {subtitle && <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{subtitle}</p>}
      </div>
      <Button size="sm" variant="ghost" onClick={onClose} aria-label={`Dismiss ${title}`}>
        Dismiss
      </Button>
    </div>
  );
}

function MetricStrip({ items }: { items: { label: string; value: number | string; note?: string; tone?: 'default' | 'green' | 'amber' | 'red' }[] }) {
  return (
    <div className="grid divide-y divide-slate-200 border-b border-slate-200 sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4 dark:divide-slate-700 dark:border-slate-700">
      {items.map((item) => (
        <div key={item.label} className="p-4">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{item.label}</p>
          <p
            className={cx(
              'mt-1 text-2xl font-extrabold tabular-nums',
              item.tone === 'green' && 'text-emerald-700 dark:text-emerald-300',
              item.tone === 'amber' && 'text-amber-700 dark:text-amber-300',
              item.tone === 'red' && 'text-rose-700 dark:text-rose-300',
            )}
          >
            {item.value}
          </p>
          {item.note && <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">{item.note}</p>}
        </div>
      ))}
    </div>
  );
}

function InventoryBreakdownPanel({
  inv,
  dbSummary,
  onClose,
}: {
  inv: InventoryResponse;
  dbSummary: QuestionSummaryResponse | null;
  onClose: () => void;
}) {
  const reconciledExact = inv.reconciliation?.sources?.reconciledExact;
  const imgFailures = inv.images.missingFiles + inv.images.sha256Mismatches + inv.images.magicByteErrors;
  const readyCount = inv.questions.dispositions.READY_DRAFT ?? 0;
  const heldCount = inv.questions.dispositions.HELD ?? 0;
  const verifiedCls = inv.classifications.byStatus.VERIFIED ?? 0;
  const pendingCls = inv.classifications.byStatus.PENDING ?? 0;

  return (
    <section
      aria-label="Dataset inventory breakdown"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
    >
      <PanelHeader
        title="Dataset Inventory & Integrity Report"
        subtitle={`Inspected ${inv.sourceDir} (zero mutations).`}
        badge={
          reconciledExact === true ? (
            <Badge tone="green">reconciledExact: true</Badge>
          ) : reconciledExact === false ? (
            <Badge tone="red">reconciledExact: false</Badge>
          ) : (
            <Badge tone="gray">reconciledExact: n/a</Badge>
          )
        }
        onClose={onClose}
      />

      <MetricStrip
        items={[
          {
            label: 'Manifest Images Verified',
            value: `${inv.images.verifiedFiles.toLocaleString()} / ${inv.images.manifestCount.toLocaleString()}`,
            note: `${inv.images.missingFiles} missing · ${inv.images.sha256Mismatches} SHA mismatch · ${inv.images.magicByteErrors} magic error`,
            tone: imgFailures > 0 ? 'red' : 'green',
          },
          {
            label: 'Questions (READY_DRAFT / HELD)',
            value: inv.questions.total.toLocaleString(),
            note: `${readyCount.toLocaleString()} READY_DRAFT · ${heldCount.toLocaleString()} HELD · ${inv.questions.malformedLines} malformed`,
            tone: heldCount > 0 ? 'amber' : 'default',
          },
          {
            label: 'Classification Readiness',
            value: `${verifiedCls.toLocaleString()} / ${inv.classifications.total.toLocaleString()}`,
            note: `${pendingCls.toLocaleString()} PENDING · ${inv.questions.unclassifiedReviewCount.toLocaleString()} unclassified-review · ${inv.questions.missingTopicCount.toLocaleString()} no topic`,
          },
          {
            label: 'Current DB State',
            value: inv.database.questions.toLocaleString(),
            note: `${inv.database.pyqboxQuestions.toLocaleString()} PYQBOX · ${inv.database.exams} exams · ${inv.database.subjects} subj · ${inv.database.chapters} ch · ${inv.database.syllabusNodes} nodes`,
          },
        ]}
      />

      <div className="grid gap-4 p-4 lg:grid-cols-2">
        {/* DB Content Gaps + Reconciliation */}
        <div className="space-y-4">
          {dbSummary && (
            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Database Content & Bilingual Gaps
              </h4>
              <div className="grid grid-cols-2 gap-2 text-xs tabular-nums sm:grid-cols-3">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Missing Hindi (DB): </span>
                  <strong className={dbSummary.missingHindi > 0 ? 'text-amber-700 dark:text-amber-300' : ''}>
                    {dbSummary.missingHindi.toLocaleString()}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Missing Solutions (DB): </span>
                  <strong className={dbSummary.missingSolutions > 0 ? 'text-amber-700 dark:text-amber-300' : ''}>
                    {dbSummary.missingSolutions.toLocaleString()}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Pending Cls (DB): </span>
                  <strong>{dbSummary.pendingClassifications.toLocaleString()}</strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Publish Eligible: </span>
                  <strong className="text-emerald-700 dark:text-emerald-300">{dbSummary.publishEligible.toLocaleString()}</strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Drafts (DB): </span>
                  <strong>{(dbSummary.byStatus.DRAFT ?? 0).toLocaleString()}</strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Approved (DB): </span>
                  <strong>{(dbSummary.byStatus.APPROVED ?? 0).toLocaleString()}</strong>
                </div>
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              Source Artifacts & Reconciliation
            </h4>
            <ul className="divide-y divide-slate-100 text-xs tabular-nums dark:divide-slate-800">
              {Object.entries(inv.files).map(([name, info]) => (
                <li key={name} className="flex items-center justify-between gap-2 py-1.5">
                  <span className="font-mono">{name}</span>
                  <span className="text-slate-600 dark:text-slate-300">
                    {info.exists ? `${fmtBytes(info.bytes)}${info.sha256 ? ` · ${info.sha256.slice(0, 12)}…` : ''}` : 'missing'}
                  </span>
                </li>
              ))}
            </ul>
            {inv.reconciliation?.sources && (
              <p className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-600 tabular-nums dark:border-slate-800 dark:text-slate-300">
                Source rows: {inv.reconciliation.sources.accountedSourceRecords?.toLocaleString() ?? '—'} /{' '}
                {inv.reconciliation.sources.totalSourceRecords?.toLocaleString() ?? '—'} accounted ·{' '}
                {inv.reconciliation.deduplication?.canonicalQuestionsTotal?.toLocaleString() ?? '—'} canonical (merged delta:{' '}
                {inv.reconciliation.deduplication?.mergedSourceRecordsDelta?.toLocaleString() ?? '—'})
              </p>
            )}
          </div>
        </div>

        {/* Hold Reasons, Types, Exams */}
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              Question Types, AnswerSpecs & Exams
            </h4>
            <div className="flex flex-wrap gap-1.5 text-xs tabular-nums">
              {sortedEntries(inv.questions.byType).map(([k, v]) => (
                <Badge key={k} tone="blue">{k}: {v.toLocaleString()}</Badge>
              ))}
              {sortedEntries(inv.questions.byAnswerSpecKind).map(([k, v]) => (
                <Badge key={k} tone="violet">{k}: {v.toLocaleString()}</Badge>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5 text-xs tabular-nums">
              {sortedEntries(inv.questions.byExam).map(([k, v]) => (
                <Badge key={k} tone="gray">{k}: {v.toLocaleString()}</Badge>
              ))}
            </div>
          </div>

          {sortedEntries(inv.questions.holdReasons).length > 0 && (
            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Hold Reasons Breakdown
              </h4>
              <ul className="max-h-40 divide-y divide-slate-100 overflow-y-auto text-xs tabular-nums dark:divide-slate-800">
                {sortedEntries(inv.questions.holdReasons).map(([reason, count]) => (
                  <li key={reason} className="flex items-center justify-between gap-2 py-1">
                    <span className="font-mono">{reason}</span>
                    <span className="font-semibold">{count.toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {inv.images.sampleErrors.length > 0 && (
            <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3 dark:border-rose-800 dark:bg-[#44242c]/40">
              <h4 className="mb-1 text-xs font-bold uppercase tracking-wide text-rose-800 dark:text-rose-200">
                Sample Image Integrity Errors ({inv.images.sampleErrors.length})
              </h4>
              <ul className="max-h-32 space-y-1 overflow-y-auto font-mono text-xs text-rose-800 dark:text-rose-200">
                {inv.images.sampleErrors.map((err, i) => (
                  <li key={`${err.storageKey}-${i}`}>{err.storageKey}: {err.error}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function ClassifyBreakdownPanel({ data, onClose }: { data: ClassifyResponse; onClose: () => void }) {
  const byExam = useMemo(() => sortedEntries(data.sourceSummary.pendingByExam), [data]);
  const bySubject = useMemo(() => sortedEntries(data.sourceSummary.pendingBySubject), [data]);

  return (
    <section
      aria-label="Classification backlog report"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
    >
      <PanelHeader
        title="Classification Readiness Report"
        subtitle={`Source directory: ${data.sourceDir}`}
        onClose={onClose}
      />
      <MetricStrip
        items={[
          { label: 'Source Questions', value: data.sourceSummary.totalQuestions.toLocaleString() },
          { label: 'Source Classifications', value: data.sourceSummary.totalClassifications.toLocaleString() },
          {
            label: 'Primary Pending',
            value: data.sourceSummary.primaryPending.toLocaleString(),
            tone: data.sourceSummary.primaryPending > 0 ? 'amber' : 'green',
          },
          {
            label: 'Unclassified Review Chapter',
            value: data.sourceSummary.unclassifiedReview.toLocaleString(),
            tone: data.sourceSummary.unclassifiedReview > 0 ? 'amber' : 'green',
          },
        ]}
      />
      <div className="grid gap-4 p-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
          <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            Pending Classifications by Exam ({byExam.length})
          </h4>
          {byExam.length === 0 ? (
            <p className="text-xs text-slate-500">No pending classifications by exam.</p>
          ) : (
            <ul className="max-h-56 divide-y divide-slate-100 overflow-y-auto text-xs tabular-nums dark:divide-slate-800">
              {byExam.map(([exam, count]) => (
                <li key={exam} className="flex items-center justify-between py-1.5">
                  <span className="font-mono">{exam}</span>
                  <strong>{count.toLocaleString()}</strong>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
          <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            Pending Classifications by Subject ({bySubject.length})
          </h4>
          {bySubject.length === 0 ? (
            <p className="text-xs text-slate-500">No pending classifications by subject.</p>
          ) : (
            <ul className="max-h-56 divide-y divide-slate-100 overflow-y-auto text-xs tabular-nums dark:divide-slate-800">
              {bySubject.map(([subj, count]) => (
                <li key={subj} className="flex items-center justify-between py-1.5">
                  <span className="font-mono">{subj}</span>
                  <strong>{count.toLocaleString()}</strong>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

function SyncTaxonomyBreakdownPanel({ data, onClose }: { data: SyncTaxonomyResponse; onClose: () => void }) {
  const rows: [string, SyncEntityStats][] = [
    ['Exams', data.exams],
    ['Subjects', data.subjects],
    ['ExamSubjects', data.examSubjects],
    ['Chapters', data.chapters],
    ['Topics', data.topics],
    ['Subtopics', data.subtopics],
    ['ExamSyllabusNodes', data.syllabusNodes],
  ];

  return (
    <section
      aria-label="Canonical taxonomy sync report"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
    >
      <PanelHeader
        title="Canonical Taxonomy Sync Result"
        badge={<Badge tone={data.dryRun ? 'amber' : 'green'}>{data.dryRun ? 'Dry Run (no DB writes)' : 'Applied to Database'}</Badge>}
        onClose={onClose}
      />
      <div
        className="data-table-scroll w-full min-w-0 overflow-x-auto"
        role="region"
        tabIndex={0}
        aria-label="Taxonomy sync counts"
      >
        <table className="min-w-max w-full text-left text-sm tabular-nums">
          <caption className="sr-only">Canonical taxonomy sync counts</caption>
          <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
            <tr>
              <th scope="col" className="px-4 py-2.5">Entity</th>
              <th scope="col" className="px-4 py-2.5">Source Total</th>
              {!data.dryRun && <th scope="col" className="px-4 py-2.5">Created</th>}
              {!data.dryRun && <th scope="col" className="px-4 py-2.5">Hindi Enriched</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
            {rows.map(([label, stat]) => (
              <tr key={label}>
                <td className="px-4 py-2 font-medium">{label}</td>
                <td className="px-4 py-2">{typeof stat === 'number' ? stat.toLocaleString() : stat.total.toLocaleString()}</td>
                {!data.dryRun && (
                  <td className="px-4 py-2 font-semibold text-emerald-700 dark:text-emerald-300">
                    {typeof stat === 'number' ? '—' : stat.created.toLocaleString()}
                  </td>
                )}
                {!data.dryRun && (
                  <td className="px-4 py-2 font-semibold text-indigo-700 dark:text-indigo-300">
                    {typeof stat === 'number' ? '—' : stat.enriched.toLocaleString()}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function StageResultPanel({ data, onClose }: { data: StageResponse; onClose: () => void }) {
  return (
    <section
      aria-label="Validation and staging summary"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
    >
      <PanelHeader
        title={data.dryRun ? 'Dry-Run Validation Summary' : `Staged Dataset Job: ${data.jobId ?? ''}`}
        badge={<Badge tone={data.dryRun ? 'amber' : 'green'}>{data.status}</Badge>}
        onClose={onClose}
      />
      <MetricStrip
        items={[
          { label: 'Total Processed', value: data.totalItems.toLocaleString() },
          { label: 'Valid Ready', value: data.validReadyCount.toLocaleString(), tone: 'green' },
          { label: 'HELD (Needs Review)', value: data.heldCount.toLocaleString(), tone: data.heldCount > 0 ? 'amber' : 'default' },
          {
            label: 'Failed / Asset Checks',
            value: data.failedCount.toLocaleString(),
            note: `${data.assetStats.verifiedFiles} verified / ${data.assetStats.failedFiles} failed files`,
            tone: data.failedCount > 0 || data.assetStats.failedFiles > 0 ? 'red' : 'green',
          },
        ]}
      />
      {data.errorsSample.length > 0 && (
        <div className="p-4">
          <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-rose-700 dark:text-rose-300">
            Sample Validation Errors (first {data.errorsSample.length})
          </h4>
          <Table head={['Line', 'refId', 'Errors']}>
            {data.errorsSample.slice(0, 50).map((e, i) => (
              <tr key={`${e.line}-${i}`}>
                <td className="px-4 py-2 font-mono text-xs">{e.line}</td>
                <td className="px-4 py-2 font-mono text-xs">{e.refId ?? '—'}</td>
                <td className="px-4 py-2 text-xs text-rose-700 dark:text-rose-300">{e.errors.join(' · ')}</td>
              </tr>
            ))}
          </Table>
        </div>
      )}
    </section>
  );
}

function VerifyResultPanel({ data, onClose }: { data: VerifyResponse; onClose: () => void }) {
  return (
    <section
      aria-label="Post-commit verification summary"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
    >
      <PanelHeader
        title={`Integrity Verification${data.job ? ` — ${data.job.id}` : ''}`}
        badge={<Badge tone={data.ok ? 'green' : 'red'}>{data.ok ? 'Integrity OK' : 'Failures Detected'}</Badge>}
        onClose={onClose}
      />
      <MetricStrip
        items={[
          {
            label: 'Assets Checked on Disk',
            value: data.assetsChecked.toLocaleString(),
            note: `${data.missingAssetsOnDisk} missing`,
            tone: data.missingAssetsOnDisk > 0 ? 'red' : 'green',
          },
          {
            label: 'AnswerSpec Samples',
            value: data.answerSpecSamplesChecked.toLocaleString(),
            note: `${data.invalidAnswerSpecs} invalid`,
            tone: data.invalidAnswerSpecs > 0 ? 'red' : 'green',
          },
          {
            label: 'DB Questions',
            value: data.counts.totalQuestions.toLocaleString(),
            note: `${data.counts.pyqboxQuestions.toLocaleString()} PYQBOX · ${data.counts.baselineQuestions.toLocaleString()} baseline`,
          },
          {
            label: 'DB Taxonomy & Tests',
            value: `${data.counts.exams} / ${data.counts.subjects}`,
            note: `${data.counts.chapters} ch · ${data.counts.syllabusNodes} nodes · ${data.counts.tests} tests`,
          },
        ]}
      />
    </section>
  );
}

function JobErrorLogBanner({ errorLog }: { errorLog: unknown }) {
  if (typeof errorLog === 'object' && errorLog !== null && !Array.isArray(errorLog)) {
    const rec = errorLog as { message?: string; lastRefId?: string; batchNo?: number };
    if (rec.message) {
      return (
        <div role="alert" className="border-b border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-800 dark:bg-[#44242c] dark:text-[#ffb4bd]">
          <strong>Job error:</strong> {rec.message}
          {rec.lastRefId && <span className="ml-2 font-mono">(lastRefId: {rec.lastRefId}, batch #{rec.batchNo ?? 0})</span>}
        </div>
      );
    }
  }
  if (Array.isArray(errorLog) && errorLog.length > 0) {
    return (
      <div className="border-b border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-[#3b301e] dark:text-[#fbd38d]">
        Recorded {errorLog.length} validation error sample(s) during staging. Filter by status <strong>FAILED</strong> below to inspect affected rows.
      </div>
    );
  }
  return null;
}

/** Legacy single-file spreadsheet (CSV / XLSX) importer preserved cleanly as Tab 2. */
function SpreadsheetImportPanel() {
  const qc = useQueryClient();
  const [sheet, setSheet] = useState<File | null>(null);
  const [zip, setZip] = useState<File | null>(null);
  const [result, setResult] = useState<ValidationResult | null>(null);
  const [done, setDone] = useState<{ created: number; updated: number } | null>(null);
  const [dlError, setDlError] = useState<unknown>(null);
  const [rollbackTarget, setRollbackTarget] = useState<LegacyBatch | null>(null);
  const [rollbackError, setRollbackError] = useState<unknown>(null);

  const batches = useQuery({
    queryKey: ['imports'],
    queryFn: () => api<LegacyBatch[]>('/v1/admin/questions/import'),
  });

  const validate = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('file', sheet!);
      if (zip) fd.append('images', zip);
      return api<ValidationResult>('/v1/admin/questions/import/validate', { method: 'POST', body: fd });
    },
    onMutate: () => {
      setResult(null);
      setDone(null);
      commit.reset();
    },
    onSuccess: (r) => {
      setResult(r);
      setDone(null);
      void qc.invalidateQueries({ queryKey: ['imports'] });
    },
  });

  async function safeDownload(url: string, filename: string) {
    setDlError(null);
    try {
      await download(url, filename);
    } catch (e) {
      setDlError(e);
    }
  }

  const commit = useMutation({
    mutationFn: (id: string) =>
      api<{ created: number; updated: number }>(`/v1/admin/questions/import/${id}/commit`, { method: 'POST' }),
    onSuccess: (r) => {
      setDone(r);
      void qc.invalidateQueries({ queryKey: ['imports'] });
      void qc.invalidateQueries({ queryKey: ['questions'] });
      void qc.invalidateQueries({ queryKey: ['taxonomy'] });
    },
  });

  const rollback = useMutation({
    mutationFn: (id: string) => api(`/v1/admin/questions/import/${id}/rollback`, { method: 'POST' }),
    onMutate: () => setRollbackError(null),
    onSuccess: () => {
      setRollbackTarget(null);
      void qc.invalidateQueries({ queryKey: ['imports'] });
      void qc.invalidateQueries({ queryKey: ['questions'] });
    },
    onError: (err) => setRollbackError(err),
  });

  return (
    <div className="space-y-6">
      <div className="grid gap-5 lg:grid-cols-3">
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-[#142039]">
          <h2 className="mb-2 text-base font-bold">1. Get the template</h2>
          <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">
            The Excel template has dropdowns for exam, subject, difficulty and type, plus an Instructions sheet explaining every column.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void safeDownload('/v1/admin/questions/import/template?format=xlsx', 'testwise-questions-template.xlsx')}>
              <Download size={16} aria-hidden="true" /> Excel (.xlsx)
            </Button>
            <Button variant="secondary" onClick={() => void safeDownload('/v1/admin/questions/import/template?format=csv', 'testwise-questions-template.csv')}>
              <Download size={16} aria-hidden="true" /> CSV
            </Button>
          </div>
          <div className="mt-2"><ErrorBox error={dlError} /></div>
          <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
            Subjects must exist first (Taxonomy &amp; Exam Syllabus). New topics are created automatically.
          </p>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2 dark:border-slate-700 dark:bg-[#142039]">
          <h2 className="mb-3 text-base font-bold">2. Upload spreadsheet</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <FilePick
              icon={FileSpreadsheet}
              label="Question sheet"
              hint=".xlsx or .csv, up to 5,000 rows"
              accept=".xlsx,.csv"
              file={sheet}
              onPick={setSheet}
            />
            <FilePick
              icon={FileArchive}
              label="Images (optional)"
              hint=".zip with files named in question_image / solution_image"
              accept=".zip"
              file={zip}
              onPick={setZip}
              allowClear
            />
          </div>
          <div className="mt-4">
            <Button disabled={!sheet || validate.isPending} onClick={() => validate.mutate()}>
              {validate.isPending ? 'Checking every row…' : 'Check file'}
            </Button>
          </div>
          <div className="mt-3"><ErrorBox error={validate.error} /></div>
        </section>
      </div>

      {result && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]">
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-700 dark:bg-[#1b2a45]">
            <h2 className="text-base font-bold">3. Review — {result.fileName}</h2>
          </div>
          <MetricStrip
            items={[
              { label: 'Rows', value: result.totalRows.toLocaleString() },
              { label: 'Ready to import', value: result.validRows.toLocaleString(), tone: 'green' },
              { label: 'With errors', value: result.errorRows.toLocaleString(), tone: result.errorRows ? 'red' : 'default' },
              { label: 'New / updated', value: `${result.creates} / ${result.updates}` },
            ]}
          />
          <div className="space-y-5 p-5">
            {result.newTopics.length > 0 && (
              <p className="rounded-xl bg-blue-50 p-3 text-sm text-blue-800 dark:bg-[#152b4e] dark:text-[#9ec5ff]">
                New topics will be created: {result.newTopics.join(', ')}
              </p>
            )}

            {result.errors.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-bold text-rose-700 dark:text-rose-300">Rows with errors (not imported)</h3>
                <Table head={['Row', 'ref_id', 'Problems']}>
                  {result.errors.map((e) => (
                    <tr key={e.row}>
                      <td className="px-4 py-2 font-mono text-xs">{e.row}</td>
                      <td className="px-4 py-2 text-xs">{e.refId ?? '—'}</td>
                      <td className="px-4 py-2 text-xs text-rose-700 dark:text-rose-300">{e.messages.join(' · ')}</td>
                    </tr>
                  ))}
                </Table>
              </div>
            )}

            {result.preview.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-bold">Preview (first {result.preview.length} valid rows)</h3>
                <Table head={['Row', 'Action', 'Question', 'Type', 'Hindi']}>
                  {result.preview.map((p) => (
                    <tr key={p.row}>
                      <td className="px-4 py-2 font-mono text-xs">{p.row}</td>
                      <td className="px-4 py-2"><Badge tone={p.action === 'create' ? 'green' : 'blue'}>{p.action}</Badge></td>
                      <td className="max-w-md truncate px-4 py-2 text-sm">{p.textEn}</td>
                      <td className="px-4 py-2 text-xs">{p.type} · {p.difficulty}</td>
                      <td className="px-4 py-2 text-xs">{p.hasHindi ? '✓' : '—'}</td>
                    </tr>
                  ))}
                </Table>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              {done ? (
                <p className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 size={18} aria-hidden="true" /> Imported {done.created} new and updated {done.updated} questions as Draft.{' '}
                  <Link className="underline" to={`/questions?importBatchId=${result.id}`}>Review them</Link>
                </p>
              ) : (
                <>
                  <Button disabled={!result.validRows || commit.isPending} onClick={() => commit.mutate(result.id)}>
                    {commit.isPending ? 'Importing…' : result.errorRows ? `Import ${result.validRows} valid rows` : `Import all ${result.validRows} rows`}
                  </Button>
                  {result.errorRows > 0 && <span className="text-sm text-slate-500 dark:text-slate-400">or fix the errors in your sheet and upload again.</span>}
                </>
              )}
            </div>
            <ErrorBox error={commit.error} />
          </div>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Spreadsheet Upload History</h2>
        <ErrorBox error={rollback.error} />
        {batches.error || batches.isLoading ? (
          <QueryNotice error={batches.error} onRetry={() => void batches.refetch()} loadingLabel="Loading upload history…" />
        ) : batches.data?.length ? (
          <Table head={['File', 'Status', 'Rows', 'Uploaded', '']}>
            {batches.data.map((b) => (
              <tr key={b.id}>
                <td className="px-4 py-3 font-medium">{b.fileName}</td>
                <td className="px-4 py-3"><Badge tone={statusTone(b.status)}>{b.status.replace('_', ' ')}</Badge></td>
                <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">{b.validRows} valid · {b.errorRows} errors</td>
                <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">{fmtDate(b.createdAt)}</td>
                <td className="px-4 py-3 text-right">
                  {b.status === 'IMPORTED' && (
                    <div className="flex justify-end gap-2">
                      <Link
                        to={`/questions?importBatchId=${b.id}`}
                        className="inline-flex min-h-11 items-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                      >
                        View
                      </Link>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={rollback.isPending}
                        onClick={() => {
                          setRollbackError(null);
                          setRollbackTarget(b);
                        }}
                      >
                        <Undo2 size={14} aria-hidden="true" /> Undo
                      </Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>No spreadsheet uploads yet.</Empty>
        )}
      </section>

      <NativeConfirmDialog
        open={Boolean(rollbackTarget)}
        title={`Undo upload “${rollbackTarget?.fileName ?? ''}”?`}
        message="Questions created by this spreadsheet upload will be deleted and updated ones restored. Blocked with 409 Conflict if any were reviewed or attached to tests."
        confirmLabel="Undo Upload"
        busy={rollback.isPending}
        error={rollbackError}
        onCancel={() => {
          if (!rollback.isPending) {
            setRollbackTarget(null);
            setRollbackError(null);
          }
        }}
        onConfirm={() => {
          if (rollbackTarget) rollback.mutate(rollbackTarget.id);
        }}
      />
    </div>
  );
}

function FilePick({
  icon: Icon,
  label,
  hint,
  accept,
  file,
  onPick,
  allowClear,
}: {
  icon: typeof FileSpreadsheet;
  label: string;
  hint: string;
  accept: string;
  file: File | null;
  onPick: (f: File | null) => void;
  allowClear?: boolean;
}) {
  return (
    <div className="relative">
      <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 p-5 text-center focus-within:outline-2 focus-within:outline-amber-500 hover:border-brand-500 hover:bg-brand-50/40 dark:border-slate-600">
        <Icon size={28} className="text-brand-500" aria-hidden="true" />
        <span className="mt-2 text-sm font-semibold">{file ? file.name : label}</span>
        <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {file ? `${(file.size / 1024).toFixed(0)} KB · click to change` : hint}
        </span>
        <input type="file" accept={accept} className="sr-only" onChange={(e) => onPick(e.target.files?.[0] ?? null)} />
      </label>
      {allowClear && file && (
        <Button size="sm" variant="ghost" className="mt-1.5" onClick={() => onPick(null)}>
          Clear file
        </Button>
      )}
    </div>
  );
}
