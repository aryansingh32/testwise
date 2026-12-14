import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  OPTION_LABELS,
  type LicenceStatus,
  type QuestionInput,
  type TranslationStatus,
} from '@testwise/shared';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Languages,
  Link2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { MathText } from '../components/MathText';
import { QuestionContentRenderer } from '../components/QuestionContentRenderer';
import {
  Badge,
  Button,
  DraftNumberInput,
  Empty,
  ErrorBox,
  Field,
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
  type ClassifyBatchResult,
  type LinkRelationsResult,
  type QuestionListResponse,
  type SolutionsBatchResult,
  type TaxonomyTreeDto,
  type TranslationBatchResult,
  type TranslationQueueItemDto,
  type TranslationQueueResponseDto,
} from '../lib/question-bank';

type EnrichmentTab = 'ai' | 'translations' | 'licences';

const LICENCE_TONES: Record<LicenceStatus, 'gray' | 'amber' | 'green' | 'red' | 'blue'> = {
  UNVERIFIED: 'gray',
  PENDING_REVIEW: 'amber',
  CLEARED: 'green',
  RESTRICTED: 'red',
  OWNED: 'blue',
};

const TRANSLATION_TONES: Record<string, 'gray' | 'amber' | 'blue' | 'green' | 'red'> = {
  MISSING: 'gray',
  AI_DRAFT: 'amber',
  IN_REVIEW: 'amber',
  REVIEWED: 'blue',
  APPROVED: 'green',
  REJECTED: 'red',
};

const TRANSLATION_LABELS: Record<string, string> = {
  MISSING: 'Missing',
  AI_DRAFT: 'AI Draft',
  IN_REVIEW: 'In Review',
  REVIEWED: 'Reviewed',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

function parseEnrichmentTab(raw: string | null): EnrichmentTab {
  if (raw === 'translations' || raw === 'licences') return raw;
  return 'ai';
}

function buildTaxonomyMaps(tree?: TaxonomyTreeDto) {
  const subjects = new Map<string, string>();
  const chapters = new Map<string, string>();
  const topics = new Map<string, string>();
  const subtopics = new Map<string, string>();
  const exams = new Map<string, string>();

  for (const ex of tree?.exams ?? []) exams.set(ex.id, ex.nameEn);
  for (const sub of tree?.subjects ?? []) {
    subjects.set(sub.id, sub.nameEn);
    for (const ch of sub.chapters ?? []) {
      chapters.set(ch.id, ch.nameEn);
      for (const top of ch.topics ?? []) {
        topics.set(top.id, top.nameEn);
        for (const st of top.subtopics ?? []) {
          subtopics.set(st.id, st.nameEn);
        }
      }
    }
    for (const top of sub.ungroupedTopics ?? []) {
      topics.set(top.id, top.nameEn);
      for (const st of top.subtopics ?? []) {
        subtopics.set(st.id, st.nameEn);
      }
    }
  }
  return { exams, subjects, chapters, topics, subtopics };
}

function formatAnswerValue(val: string[] | number | null | undefined): string {
  if (val === null || val === undefined) return 'Not available';
  if (Array.isArray(val)) return val.length ? val.join(', ') : 'None';
  return String(val);
}

function parseExplicitIds(raw: string): string[] {
  return [...new Set(raw.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean))];
}

function AiEnrichmentTab({ onNotice }: { onNotice: (msg: string) => void }) {
  const qc = useQueryClient();
  const canWrite = can('content.write');
  const classifyCaptionId = useId();
  const solutionsCaptionId = useId();
  const relationsCaptionId = useId();

  const { data: tree } = useTaxonomyTree();
  const taxMaps = useMemo(() => buildTaxonomyMaps(tree), [tree]);

  // Shared Batch Scope Controls
  const [examId, setExamId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [limit, setLimit] = useState(10);
  const [dryRun, setDryRun] = useState(true);
  const [onlyPendingClassify, setOnlyPendingClassify] = useState(true);
  const [overwriteExistingSolutions, setOverwriteExistingSolutions] = useState(false);
  const [explicitIdsRaw, setExplicitIdsRaw] = useState('');

  // Results State
  const [classifyResult, setClassifyResult] = useState<ClassifyBatchResult | null>(null);
  const [classifyError, setClassifyError] = useState<unknown>(null);

  const [solutionsResult, setSolutionsResult] = useState<SolutionsBatchResult | null>(null);
  const [solutionsError, setSolutionsError] = useState<unknown>(null);

  // Relation Linker State
  const [relationTargetInput, setRelationTargetInput] = useState('');
  const [relationMaxLinks, setRelationMaxLinks] = useState(5);
  const [relationDryRun, setRelationDryRun] = useState(true);
  const [relationResult, setRelationResult] = useState<LinkRelationsResult | null>(null);
  const [relationError, setRelationError] = useState<unknown>(null);

  const resolveBatchIds = async (mode: 'classify' | 'solutions'): Promise<string[]> => {
    const manual = parseExplicitIds(explicitIdsRaw);
    if (manual.length > 0) {
      return mode === 'solutions' ? manual.slice(0, 50) : manual.slice(0, 100);
    }
    const maxAllowed = mode === 'solutions' ? Math.min(50, Math.max(1, limit)) : Math.min(100, Math.max(1, limit));
    const list = await questionBankApi.list({
      examId: examId || undefined,
      subjectId: subjectId || undefined,
      classificationStatus: mode === 'classify' && onlyPendingClassify ? 'PENDING' : undefined,
      hasSolution: mode === 'solutions' && !overwriteExistingSolutions ? false : undefined,
      page: 1,
      pageSize: maxAllowed,
    });
    const ids = list.items.map((item) => item.id);
    if (ids.length === 0) {
      throw new Error(
        mode === 'classify'
          ? 'No matching questions found for the selected Exam / Subject / Pending filters.'
          : 'No matching questions found for the selected Exam / Subject / Solution filters.',
      );
    }
    return ids;
  };

  const classifyMut = useMutation({
    mutationFn: async () => {
      const questionIds = await resolveBatchIds('classify');
      return questionBankApi.classifyBatch({ questionIds, dryRun });
    },
    onSuccess: (res) => {
      setClassifyError(null);
      setClassifyResult(res);
      void qc.invalidateQueries({ queryKey: ['questions'] });
      void qc.invalidateQueries({ queryKey: ['questions', 'summary'] });
      onNotice(
        `Classification batch ${res.dryRun ? '(dry run)' : ''} finished: ${res.succeeded}/${res.total} succeeded.`,
      );
    },
    onError: setClassifyError,
  });

  const solutionsMut = useMutation({
    mutationFn: async () => {
      const questionIds = await resolveBatchIds('solutions');
      return questionBankApi.solutionsBatch({ questionIds, dryRun });
    },
    onSuccess: (res) => {
      setSolutionsError(null);
      setSolutionsResult(res);
      void qc.invalidateQueries({ queryKey: ['questions'] });
      void qc.invalidateQueries({ queryKey: ['questions', 'summary'] });
      onNotice(
        `Solutions batch ${res.dryRun ? '(dry run)' : ''} finished: ${res.succeeded} generated, ${res.disputed} answer-key dispute(s), ${res.failed} failed.`,
      );
    },
    onError: setSolutionsError,
  });

  const linkRelationsMut = useMutation({
    mutationFn: async () => {
      const raw = relationTargetInput.trim();
      if (!raw) throw new Error('Enter a Question ID or Ref ID to link relations.');
      let resolvedId = raw;
      // Support refId lookup cleanly before calling link-relations/:id
      const looksLikeRefId = /[-_\s]/.test(raw) || raw.length < 20;
      if (looksLikeRefId) {
        const found = await questionBankApi.list({ q: raw, page: 1, pageSize: 5 });
        const exact = found.items.find((item) => item.id === raw || item.refId?.toLowerCase() === raw.toLowerCase());
        if (exact) resolvedId = exact.id;
        else if (found.items.length === 1) resolvedId = found.items[0].id;
      }
      return questionBankApi.linkRelations(resolvedId, {
        maxLinks: Math.min(10, Math.max(1, relationMaxLinks)),
        dryRun: relationDryRun,
      });
    },
    onSuccess: (res) => {
      setRelationError(null);
      setRelationResult(res);
      void qc.invalidateQueries({ queryKey: ['question', 'detail', res.questionId] });
      onNotice(
        `Relation linker ${res.dryRun ? '(dry run)' : ''}: ${res.relations.length} relation(s) evaluated (${res.createdCount} saved).`,
      );
    },
    onError: setRelationError,
  });

  const disputedSolutions = useMemo(
    () => (solutionsResult?.results ?? []).filter((r) => r.disputed || r.keyChallenge?.disagrees),
    [solutionsResult],
  );

  return (
    <div className="space-y-6">
      {/* Shared Batch Scope Bar */}
      <section
        aria-label="AI batch scope controls"
        className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-700 dark:bg-[#142039]"
      >
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Batch Scope & Safety Mode
          </h2>
          <span className="text-xs text-slate-600 dark:text-slate-300">
            Fetches matching question IDs by Exam / Subject / Limit, or targets explicit IDs below.
          </span>
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <Field label="Exam filter">
            <Select value={examId} onChange={(e) => setExamId(e.target.value)}>
              <option value="">All Exams</option>
              {(tree?.exams ?? []).map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.nameEn}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Subject filter">
            <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
              <option value="">All Subjects</option>
              {(tree?.subjects ?? []).map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.nameEn}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Batch limit (Classify max 100 · Solutions max 50)">
            <DraftNumberInput
              value={limit}
              onCommit={(n) => setLimit(Math.max(1, Math.min(100, n)))}
              integer
              min={1}
              max={100}
              ariaLabel="Batch limit"
            />
          </Field>
          <Field label="Explicit Question IDs (optional)">
            <Input
              value={explicitIdsRaw}
              onChange={(e) => setExplicitIdsRaw(e.target.value)}
              placeholder="id1, id2 (overrides filters)"
            />
          </Field>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-700/70">
          <Toggle
            checked={dryRun}
            onChange={setDryRun}
            label="Dry Run (preview proposed classifications & solutions without saving to database)"
          />
          {limit > 50 && (
            <span className="text-xs font-medium text-amber-700 dark:text-amber-300">
              Note: Solutions batch enforces backend max 50 items per request.
            </span>
          )}
        </div>
      </section>

      {/* AI Classification Batch */}
      <section
        aria-label="AI syllabus classification batch"
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-700 dark:bg-[#142039]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              AI Syllabus Classification
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Proposes canonical Subject › Chapter › Topic › Subtopic mappings with confidence & evidence. Verified HUMAN classifications are never overwritten.
            </p>
          </div>
          {canWrite && (
            <Button
              variant="primary"
              className="min-h-12"
              disabled={classifyMut.isPending}
              onClick={() => classifyMut.mutate()}
            >
              <Sparkles size={16} aria-hidden="true" />
              {classifyMut.isPending
                ? 'Classifying…'
                : dryRun
                  ? 'Preview Classification Batch'
                  : 'Run Classification Batch'}
            </Button>
          )}
        </div>

        <Toggle
          checked={onlyPendingClassify}
          onChange={setOnlyPendingClassify}
          label="Target pending classifications only (when selecting automatically)"
        />

        {classifyError ? <ErrorBox error={classifyError} /> : null}

        {classifyResult && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
              <Badge tone={classifyResult.dryRun ? 'amber' : 'green'}>
                {classifyResult.dryRun ? 'Dry Run Preview' : 'Persisted'}
              </Badge>
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                Total: {classifyResult.total} · Succeeded: {classifyResult.succeeded} · Failed: {classifyResult.failed}
              </span>
            </div>

            <div
              role="region"
              aria-labelledby={classifyCaptionId}
              tabIndex={0}
              className="tw-table-region rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
            >
              <table className="tw-ledger-table min-w-[740px] text-left text-xs tabular-nums">
                <caption
                  id={classifyCaptionId}
                  className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-left font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
                >
                  AI Classification Results ({classifyResult.results.length})
                </caption>
                <thead className="border-b border-slate-200 uppercase tracking-wide text-slate-600 dark:border-slate-700 dark:text-slate-300">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">
                      Question
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right">
                      Confidence
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      Proposed Syllabus Mapping
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      Evidence / Matched Concepts
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                  {classifyResult.results.map((r) => {
                    const cls = r.classification;
                    const mappingPath = cls
                      ? [
                          taxMaps.subjects.get(cls.subjectId) ?? cls.subjectId,
                          cls.chapterId ? taxMaps.chapters.get(cls.chapterId) ?? cls.chapterId : null,
                          cls.topicId ? taxMaps.topics.get(cls.topicId) ?? cls.topicId : null,
                          cls.subtopicId ? taxMaps.subtopics.get(cls.subtopicId) ?? cls.subtopicId : null,
                        ]
                          .filter(Boolean)
                          .join(' › ')
                      : '—';
                    return (
                      <tr key={r.questionId}>
                        <td className="px-4 py-2.5 align-top font-mono">
                          <Link
                            to={`/questions/${r.questionId}`}
                            className="inline-flex min-h-12 items-center gap-1 font-semibold text-amber-700 hover:underline dark:text-amber-300"
                          >
                            {r.questionId.slice(0, 14)}
                            <ExternalLink size={11} aria-hidden="true" />
                          </Link>
                        </td>
                        <td className="px-4 py-2.5 align-top">
                          <div className="flex flex-wrap gap-1">
                            <Badge
                              tone={
                                r.status === 'VERIFIED'
                                  ? 'green'
                                  : r.status === 'PENDING' || r.status === 'PRESERVED_HUMAN'
                                    ? 'amber'
                                    : r.ok
                                      ? 'blue'
                                      : 'red'
                              }
                            >
                              {r.status ?? (r.ok ? 'OK' : 'ERROR')}
                            </Badge>
                            {cls?.isPrimary && <Badge tone="blue">Primary</Badge>}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right align-top font-semibold">
                          {cls ? `${Math.round(cls.confidence * 100)}%` : '—'}
                        </td>
                        <td className="px-4 py-2.5 align-top font-medium text-slate-800 dark:text-slate-100">
                          {mappingPath}
                        </td>
                        <td className="px-4 py-2.5 align-top text-slate-600 dark:text-slate-300">
                          {cls?.evidence || r.reason || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* AI Solutions & Key Challenge Guard */}
      <section
        aria-label="AI rich solutions and answer-key challenge guard"
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-700 dark:bg-[#142039]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              AI Rich Solutions & Answer-Key Challenge Guard
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Generates step-by-step solutions, shortcuts, formulas, misconception tags, and target times.
            </p>
          </div>
          {canWrite && (
            <Button
              variant="primary"
              className="min-h-12"
              disabled={solutionsMut.isPending}
              onClick={() => solutionsMut.mutate()}
            >
              <Sparkles size={16} aria-hidden="true" />
              {solutionsMut.isPending
                ? 'Solving & Generating…'
                : dryRun
                  ? 'Preview Solutions Batch'
                  : 'Run Solutions Batch'}
            </Button>
          )}
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/25 dark:text-amber-100">
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-bold">Answer-Key Challenge Safety Policy</p>
              <p className="mt-0.5 leading-relaxed">
                AI independently solves each question before inspecting the stored answer key. Whenever AI disagrees with the supplied answer key, the discrepancy is flagged{' '}
                <code className="font-mono font-semibold">ai-key-disputed</code>, <code className="font-mono font-semibold">contentVerified</code> is set to <code className="font-mono font-semibold">false</code>, and the question is{' '}
                <strong>held for human review — the supplied answer key is never auto-overwritten.</strong>
              </p>
            </div>
          </div>
        </div>

        <Toggle
          checked={overwriteExistingSolutions}
          onChange={setOverwriteExistingSolutions}
          label="Include questions with existing solutions (overwrite rich SolutionDetails; existing plain solutionEn is preserved)"
        />

        {solutionsError ? <ErrorBox error={solutionsError} /> : null}

        {solutionsResult && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
              <Badge tone={solutionsResult.dryRun ? 'amber' : 'green'}>
                {solutionsResult.dryRun ? 'Dry Run Preview' : 'Persisted'}
              </Badge>
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                Total: {solutionsResult.total} · Generated: {solutionsResult.succeeded} · Key Disputes:{' '}
                {solutionsResult.disputed} · Failed: {solutionsResult.failed}
              </span>
            </div>

            {/* Prominent Answer-Key Discrepancy Alerts */}
            {disputedSolutions.length > 0 && (
              <div
                role="alert"
                className="space-y-3 rounded-2xl border border-rose-300 bg-rose-50/70 p-4 dark:border-rose-700 dark:bg-rose-950/30"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-rose-900 dark:text-rose-100">
                    <AlertTriangle size={18} aria-hidden="true" />
                    <span>
                      Answer-Key Challenge Alerts ({disputedSolutions.length} held for human review)
                    </span>
                  </div>
                  <span className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                    Supplied keys were NOT auto-overwritten
                  </span>
                </div>
                <ul className="space-y-2.5">
                  {disputedSolutions.map((d) => (
                    <li
                      key={d.questionId}
                      className="rounded-xl border border-rose-200 bg-white p-3.5 text-xs dark:border-rose-800 dark:bg-[#142039]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone="red">KEY DISPUTED</Badge>
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {d.questionId}
                          </span>
                        </div>
                        <Link
                          to={`/questions/${d.questionId}`}
                          className="inline-flex min-h-12 items-center gap-1.5 font-semibold text-amber-700 hover:underline dark:text-amber-300"
                        >
                          Inspect & Resolve Key
                          <ExternalLink size={12} aria-hidden="true" />
                        </Link>
                      </div>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/60">
                          <span className="font-semibold text-slate-600 dark:text-slate-300">Supplied Answer Key: </span>
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {formatAnswerValue(d.keyChallenge?.sourceAnswer)}
                          </span>
                        </div>
                        <div className="rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 dark:border-rose-800 dark:bg-rose-950/30">
                          <span className="font-semibold text-rose-800 dark:text-rose-200">AI Independent Answer: </span>
                          <span className="font-mono font-bold text-rose-900 dark:text-rose-100">
                            {formatAnswerValue(d.keyChallenge?.aiAnswer)}
                          </span>
                        </div>
                      </div>
                      {d.keyChallenge?.reason && (
                        <p className="mt-2 text-slate-700 dark:text-slate-200">
                          <span className="font-semibold">Challenge reasoning:</span> {d.keyChallenge.reason}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Generated Solution Breakdown Table */}
            <div
              role="region"
              aria-labelledby={solutionsCaptionId}
              tabIndex={0}
              className="tw-table-region rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
            >
              <table className="tw-ledger-table min-w-[780px] text-left text-xs tabular-nums">
                <caption
                  id={solutionsCaptionId}
                  className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-left font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
                >
                  AI Solution Generation Breakdown ({solutionsResult.results.length})
                </caption>
                <thead className="border-b border-slate-200 uppercase tracking-wide text-slate-600 dark:border-slate-700 dark:text-slate-300">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">
                      Question
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      Outcome
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      Calibrated Difficulty & Time
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      Solution Breakdown
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      Misconception Tags
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                  {solutionsResult.results.map((r) => {
                    const sd = r.solutionDetails;
                    return (
                      <tr key={r.questionId}>
                        <td className="px-4 py-2.5 align-top font-mono">
                          <Link
                            to={`/questions/${r.questionId}`}
                            className="inline-flex min-h-12 items-center gap-1 font-semibold text-amber-700 hover:underline dark:text-amber-300"
                          >
                            {r.questionId.slice(0, 14)}
                            <ExternalLink size={11} aria-hidden="true" />
                          </Link>
                        </td>
                        <td className="px-4 py-2.5 align-top">
                          <Badge
                            tone={
                              r.disputed
                                ? 'red'
                                : r.ok
                                  ? 'green'
                                  : 'red'
                            }
                          >
                            {r.status ?? (r.ok ? 'GENERATED' : 'FAILED')}
                          </Badge>
                        </td>
                        <td className="px-4 py-2.5 align-top">
                          {r.estimatedDifficulty ? (
                            <div className="space-y-0.5">
                              <span className="font-semibold">{r.estimatedDifficulty}</span>
                              {r.expectedTimeSec != null && (
                                <div className="text-slate-500">Target {r.expectedTimeSec}s</div>
                              )}
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-4 py-2.5 align-top text-slate-700 dark:text-slate-200">
                          {sd ? (
                            <div className="space-y-1">
                              <div>
                                {sd.stepByStep.length} step(s)
                                {sd.shortcutMethod?.content ? ' · Shortcut included' : ''}
                                {sd.conceptAndFormula?.keyFormulas?.length
                                  ? ` · ${sd.conceptAndFormula.keyFormulas.length} formula(s)`
                                  : ''}
                                {sd.hints?.length ? ` · ${sd.hints.length} hint(s)` : ''}
                              </div>
                              {sd.conceptAndFormula?.summary && (
                                <div className="line-clamp-2 text-xs text-slate-500">
                                  <MathText text={sd.conceptAndFormula.summary} inline />
                                </div>
                              )}
                            </div>
                          ) : (
                            r.reason || '—'
                          )}
                        </td>
                        <td className="px-4 py-2.5 align-top">
                          <div className="flex flex-wrap gap-1">
                            {(r.misconceptionTags ?? []).length > 0
                              ? r.misconceptionTags!.map((t) => (
                                  <Badge key={t} tone="gray">
                                    {t}
                                  </Badge>
                                ))
                              : '—'}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* AI Curriculum Relation Linker */}
      <section
        aria-label="AI question relation linker"
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-700 dark:bg-[#142039]"
      >
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Curriculum Relation Linker
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Discovers and links <code className="font-mono">SIMILAR</code>, <code className="font-mono">PREREQUISITE</code>, <code className="font-mono">PROGRESSIVE</code>, and same-concept pattern edges within the question’s topic/chapter.
          </p>
        </div>

        <div className="grid gap-3 md:grid-cols-[minmax(0,1.4fr)_180px_auto] md:items-end">
          <Field label="Target Question ID or Ref ID">
            <Input
              value={relationTargetInput}
              onChange={(e) => setRelationTargetInput(e.target.value)}
              placeholder="e.g. SSC-CGL-2023-Q12 or question CUID"
            />
          </Field>
          <Field label="Max links (1–10)">
            <DraftNumberInput
              value={relationMaxLinks}
              onCommit={(n) => setRelationMaxLinks(Math.max(1, Math.min(10, n)))}
              integer
              min={1}
              max={10}
              ariaLabel="Max links"
            />
          </Field>
          {canWrite && (
            <Button
              variant="secondary"
              className="min-h-12"
              disabled={linkRelationsMut.isPending || !relationTargetInput.trim()}
              onClick={() => linkRelationsMut.mutate()}
            >
              <Link2 size={16} aria-hidden="true" />
              {linkRelationsMut.isPending ? 'Linking…' : relationDryRun ? 'Preview Relations' : 'Link Relations'}
            </Button>
          )}
        </div>

        <Toggle
          checked={relationDryRun}
          onChange={setRelationDryRun}
          label="Dry Run (inspect proposed relation edges without saving)"
        />

        {relationError ? <ErrorBox error={relationError} /> : null}

        {relationResult && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
              <Badge tone={relationResult.ok ? 'green' : 'red'}>
                {relationResult.status ?? (relationResult.ok ? 'OK' : 'FAILED')}
              </Badge>
              <span className="font-semibold">
                Target: <Link to={`/questions/${relationResult.questionId}`} className="font-mono text-amber-700 hover:underline dark:text-amber-300">{relationResult.questionId}</Link> · Saved: {relationResult.createdCount}
              </span>
              {relationResult.reason && <span className="text-slate-600 dark:text-slate-300">{relationResult.reason}</span>}
            </div>

            {relationResult.relations.length > 0 && (
              <div
                role="region"
                aria-labelledby={relationsCaptionId}
                tabIndex={0}
                className="tw-table-region rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
              >
                <table className="tw-ledger-table min-w-[640px] text-left text-xs tabular-nums">
                  <caption
                    id={relationsCaptionId}
                    className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-left font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
                  >
                    Linked Pedagogical Relations ({relationResult.relations.length})
                  </caption>
                  <thead className="border-b border-slate-200 uppercase tracking-wide text-slate-600 dark:border-slate-700 dark:text-slate-300">
                    <tr>
                      <th scope="col" className="px-4 py-2.5">
                        Related Question
                      </th>
                      <th scope="col" className="px-4 py-2.5">
                        Relation Type
                      </th>
                      <th scope="col" className="px-4 py-2.5 text-right">
                        Score
                      </th>
                      <th scope="col" className="px-4 py-2.5">
                        Reason
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                    {relationResult.relations.map((rel) => (
                      <tr key={`${rel.relatedQuestionId}-${rel.relationType}`}>
                        <td className="px-4 py-2.5 font-mono">
                          <Link
                            to={`/questions/${rel.relatedQuestionId}`}
                            className="inline-flex min-h-12 items-center gap-1 font-semibold text-amber-700 hover:underline dark:text-amber-300"
                          >
                            {rel.relatedQuestionId}
                            <ExternalLink size={11} aria-hidden="true" />
                          </Link>
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge tone="blue">{rel.relationType}</Badge>
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold">{Math.round(rel.score * 100)}%</td>
                        <td className="px-4 py-2.5 text-slate-700 dark:text-slate-200">{rel.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function buildQuestionUpdateForTranslation(
  detail: AdminQuestionDetail,
  hiDraft: {
    text: string;
    options: Array<{ label: string; textHi: string }>;
    solutionText: string;
    reviewNote: string;
    status: 'REVIEWED' | 'APPROVED';
  },
): QuestionInput & Record<string, unknown> {
  const validLabelSet = new Set<string>(OPTION_LABELS);
  const optionHiMap = new Map(hiDraft.options.map((o) => [o.label.toUpperCase(), o.textHi]));

  return {
    refId: detail.refId || null,
    type: detail.type,
    difficulty: detail.difficulty,
    examId: detail.examId || null,
    subjectId: detail.subjectId,
    chapterId: detail.chapterId ?? null,
    topicId: detail.topicId || null,
    subtopicId: detail.subtopicId ?? null,
    passageId: detail.passageId ?? null,
    classLevel: detail.classLevel ?? null,
    textEn: detail.textEn,
    textHi: hiDraft.status === 'APPROVED' ? hiDraft.text.trim() : detail.textHi ?? null,
    solutionEn: detail.solutionEn ?? null,
    solutionHi:
      hiDraft.status === 'APPROVED'
        ? hiDraft.solutionText.trim() || null
        : detail.solutionHi ?? null,
    imageUrl: detail.imageUrl ?? null,
    solutionImageUrl: detail.solutionImageUrl ?? null,
    contentBlocks: detail.contentBlocks ?? null,
    solutionBlocks: detail.solutionBlocks ?? null,
    solutionDetails: detail.solutionDetails ?? null,
    answerSpec: detail.answerSpec ?? null,
    expectedTimeSec: detail.expectedTimeSec ?? null,
    misconceptionTags: (detail.misconceptionTags ?? []).slice(0, 30),
    canonicalQuestionId: detail.canonicalQuestionId ?? null,
    sourceDifficulty: detail.sourceDifficulty ?? null,
    estimatedDifficulty: detail.estimatedDifficulty ?? null,
    licenceStatus: detail.licenceStatus,
    contentVerified: detail.contentVerified,
    options:
      detail.type === 'NUMERIC'
        ? []
        : detail.options.map((opt) => ({
            label: opt.label as (typeof OPTION_LABELS)[number],
            textEn: opt.textEn,
            textHi:
              hiDraft.status === 'APPROVED'
                ? optionHiMap.get(opt.label.toUpperCase())?.trim() || opt.textHi || null
                : opt.textHi ?? null,
            imageUrl: opt.imageUrl ?? null,
            contentBlocks: opt.contentBlocks ?? null,
          })),
    correctLabels:
      detail.type === 'NUMERIC'
        ? []
        : detail.correctLabels.filter((l): l is (typeof OPTION_LABELS)[number] => validLabelSet.has(l)),
    correctNumeric: detail.type === 'NUMERIC' ? detail.correctNumeric ?? null : null,
    numericTolerance: detail.type === 'NUMERIC' ? detail.numericTolerance ?? null : null,
    marks: detail.marks,
    negativeMarks: detail.negativeMarks,
    tags: (detail.tags ?? []).map((t) => t.trim().slice(0, 40)).filter(Boolean).slice(0, 20),
    source: detail.source ?? null,
    licence: detail.licence ?? null,
    translations: [
      {
        language: 'HI',
        text: hiDraft.text.trim(),
        optionsJson: hiDraft.options.map((o) => ({ label: o.label, textHi: o.textHi.trim() })),
        solutionText: hiDraft.solutionText.trim() || null,
        status: hiDraft.status,
        reviewNote: hiDraft.reviewNote.trim() || null,
      },
    ],
  };
}

function TranslationsManagerTab({ onNotice }: { onNotice: (msg: string) => void }) {
  const qc = useQueryClient();
  const canWrite = can('content.write');
  const canReview = can('content.review');
  const queueCaptionId = useId();

  const { data: tree } = useTaxonomyTree();
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [priorityExamSlug, setPriorityExamSlug] = useState<string>('');
  const [subjectFilterId, setSubjectFilterId] = useState<string>('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  // Batch translation controls
  const [batchLimit, setBatchLimit] = useState(20);
  const [batchDryRun, setBatchDryRun] = useState(true);
  const [batchResult, setBatchResult] = useState<TranslationBatchResult | null>(null);
  const [batchError, setBatchError] = useState<unknown>(null);

  // Selected queue item + editable Hindi fields
  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(null);
  const [hiText, setHiText] = useState('');
  const [hiOptions, setHiOptions] = useState<Array<{ label: string; textHi: string }>>([]);
  const [hiSolution, setHiSolution] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [isDirty, setIsDirty] = useState(false);
  const [reviewError, setReviewError] = useState<unknown>(null);

  const queueQuery = useQuery<TranslationQueueResponseDto>({
    queryKey: ['questions', 'translations-queue', { priorityExamSlug, statusFilter, page, pageSize }],
    queryFn: () =>
      questionBankApi.getTranslationQueue({
        priorityExam: priorityExamSlug || undefined,
        status: (statusFilter as TranslationStatus) || undefined,
        page,
        pageSize,
      }),
  });

  const rawItems = queueQuery.data?.items ?? [];
  const selectedSubjectSlug = useMemo(
    () => (tree?.subjects ?? []).find((s) => s.id === subjectFilterId)?.slug ?? null,
    [tree, subjectFilterId],
  );

  const items = useMemo(() => {
    if (!subjectFilterId) return rawItems;
    return rawItems.filter(
      (item) =>
        item.question?.subject?.id === subjectFilterId ||
        (selectedSubjectSlug && item.subjectSlug === selectedSubjectSlug),
    );
  }, [rawItems, subjectFilterId, selectedSubjectSlug]);

  useEffect(() => {
    if (items.length === 0) {
      setSelectedQuestionId(null);
      return;
    }
    if (!selectedQuestionId || !items.some((i) => i.questionId === selectedQuestionId)) {
      setSelectedQuestionId(items[0].questionId);
    }
  }, [items, selectedQuestionId]);

  const selectedQueueItem = useMemo(
    () => items.find((i) => i.questionId === selectedQuestionId) ?? null,
    [items, selectedQuestionId],
  );

  const detailQuery = useQuery<AdminQuestionDetail>({
    queryKey: ['question', 'detail', selectedQuestionId],
    queryFn: () => questionBankApi.getById(selectedQuestionId!),
    enabled: Boolean(selectedQuestionId),
  });

  const detail = detailQuery.data;
  const hiTranslation = useMemo(() => {
    if (!detail) return null;
    return detail.translations.find((t) => t.language === 'HI') ?? null;
  }, [detail]);

  // Populate editor fields whenever selected question or translation changes
  useEffect(() => {
    if (!detail) return;
    const initialText =
      hiTranslation?.text || selectedQueueItem?.text || detail.textHi || '';
    const rawOpts = Array.isArray(hiTranslation?.optionsJson)
      ? (hiTranslation.optionsJson as Array<{ label?: string; textHi?: string; text?: string }>)
      : Array.isArray(selectedQueueItem?.optionsJson)
        ? (selectedQueueItem.optionsJson as Array<{ label?: string; textHi?: string; text?: string }>)
        : [];
    const optMap = new Map<string, string>();
    for (const o of rawOpts) {
      const lbl = String(o?.label ?? '').trim().toUpperCase();
      const val = String(o?.textHi ?? o?.text ?? '');
      if (lbl) optMap.set(lbl, val);
    }
    const nextOpts = detail.options.map((opt) => ({
      label: opt.label,
      textHi: optMap.get(opt.label.toUpperCase()) ?? opt.textHi ?? '',
    }));
    const initialSol =
      hiTranslation?.solutionText ?? selectedQueueItem?.solutionText ?? detail.solutionHi ?? '';
    setHiText(initialText);
    setHiOptions(nextOpts);
    setHiSolution(initialSol);
    setReviewNote(hiTranslation?.reviewNote ?? selectedQueueItem?.reviewNote ?? '');
    setIsDirty(false);
    setReviewError(null);
  }, [detail, hiTranslation, selectedQueueItem]);

  const resetEdits = () => {
    if (!detail) return;
    const rawOpts = Array.isArray(hiTranslation?.optionsJson)
      ? (hiTranslation.optionsJson as Array<{ label?: string; textHi?: string; text?: string }>)
      : [];
    const optMap = new Map<string, string>();
    for (const o of rawOpts) {
      const lbl = String(o?.label ?? '').trim().toUpperCase();
      const val = String(o?.textHi ?? o?.text ?? '');
      if (lbl) optMap.set(lbl, val);
    }
    setHiText(hiTranslation?.text || detail.textHi || '');
    setHiOptions(
      detail.options.map((opt) => ({
        label: opt.label,
        textHi: optMap.get(opt.label.toUpperCase()) ?? opt.textHi ?? '',
      })),
    );
    setHiSolution(hiTranslation?.solutionText ?? detail.solutionHi ?? '');
    setReviewNote(hiTranslation?.reviewNote ?? '');
    setIsDirty(false);
    setReviewError(null);
  };

  const refreshTranslations = () => {
    void qc.invalidateQueries({ queryKey: ['questions', 'translations-queue'] });
    void qc.invalidateQueries({ queryKey: ['questions', 'summary'] });
    if (selectedQuestionId) {
      void qc.invalidateQueries({ queryKey: ['question', 'detail', selectedQuestionId] });
    }
  };

  const translateBatchMut = useMutation({
    mutationFn: async () => {
      const safeLimit = Math.min(100, Math.max(1, batchLimit));
      if (subjectFilterId) {
        const examObj = (tree?.exams ?? []).find((e) => e.slug === priorityExamSlug);
        const candidates = await questionBankApi.list({
          examId: examObj?.id,
          subjectId: subjectFilterId,
          missingHindi: true,
          page: 1,
          pageSize: safeLimit,
        });
        const questionIds = candidates.items.map((i) => i.id);
        if (questionIds.length === 0) {
          throw new Error('No questions missing Hindi translation found for the selected Exam & Subject.');
        }
        return questionBankApi.translateBatch({
          questionIds,
          priorityExam: priorityExamSlug || null,
          limit: safeLimit,
          dryRun: batchDryRun,
        });
      }
      return questionBankApi.translateBatch({
        priorityExam: priorityExamSlug || null,
        limit: safeLimit,
        dryRun: batchDryRun,
      });
    },
    onSuccess: (res) => {
      setBatchError(null);
      setBatchResult(res);
      refreshTranslations();
      onNotice(
        `Hindi translation batch ${res.dryRun ? '(dry run)' : ''} finished: ${res.succeeded}/${res.total} succeeded, ${res.failed} failed.`,
      );
    },
    onError: setBatchError,
  });

  const generateSingleDraftMut = useMutation({
    mutationFn: (questionId: string) =>
      questionBankApi.translateBatch({ questionIds: [questionId], limit: 1, dryRun: false }),
    onSuccess: (res) => {
      setReviewError(null);
      refreshTranslations();
      const first = res.results[0];
      if (first?.ok) {
        onNotice(`Generated AI Hindi draft for ${detail?.refId ?? first.questionId}.`);
      } else {
        setReviewError(new Error(first?.reason || 'Failed to generate Hindi draft'));
      }
    },
    onError: setReviewError,
  });

  const reviewMut = useMutation({
    mutationFn: async ({
      translationId,
      action,
    }: {
      translationId: string;
      action: 'APPROVE' | 'REJECT';
    }) => questionBankApi.reviewTranslation(translationId, { action, note: reviewNote.trim() || null }),
    onSuccess: (res) => {
      setReviewError(null);
      refreshTranslations();
      onNotice(
        `Hindi translation ${res.action === 'APPROVE' ? 'approved' : 'rejected'} independently of English workflow status.`,
      );
    },
    onError: setReviewError,
  });

  const saveEditedMut = useMutation({
    mutationFn: async ({ alsoApprove }: { alsoApprove: boolean }) => {
      if (!detail) throw new Error('Question details not loaded yet.');
      if (!hiText.trim()) throw new Error('Hindi question stem cannot be empty.');
      const payload = buildQuestionUpdateForTranslation(detail, {
        text: hiText,
        options: hiOptions,
        solutionText: hiSolution,
        reviewNote,
        status: 'REVIEWED',
      });
      const updated = await questionBankApi.update(detail.id, payload);
      const savedHi = updated.translations.find((t) => t.language === 'HI');
      if (alsoApprove && savedHi?.id) {
        await questionBankApi.reviewTranslation(savedHi.id, {
          action: 'APPROVE',
          note: reviewNote.trim() || null,
        });
      }
      return { alsoApprove, updated };
    },
    onSuccess: (res) => {
      setReviewError(null);
      setIsDirty(false);
      refreshTranslations();
      onNotice(
        res.alsoApprove
          ? `Saved Hindi edits and approved translation for ${detail?.refId ?? detail?.id}.`
          : `Saved Hindi translation edits as REVIEWED for ${detail?.refId ?? detail?.id}.`,
      );
    },
    onError: setReviewError,
  });

  const activeTranslationId = hiTranslation?.id ?? selectedQueueItem?.id ?? null;
  const busy =
    reviewMut.isPending || saveEditedMut.isPending || generateSingleDraftMut.isPending;

  return (
    <div className="space-y-5">
      {/* Prioritized Bilingual Rollout Sequence */}
      <section
        aria-label="Prioritized bilingual translation phases"
        className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#142039]"
      >
        <p className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
          Bilingual Rollout Priority Queue
        </p>
        <ol className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          {[
            '1. Subjects & Chapters (Taxonomy)',
            '2. SSC CGL / CHSL & SSC Questions',
            '3. SSC Solutions',
            '4. JEE / NEET / IAT',
            '5. Remaining Exams',
          ].map((phase, idx) => (
            <li
              key={phase}
              className={cx(
                'rounded-lg border px-2.5 py-1 font-medium',
                idx === 0
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-700/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                  : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-200',
              )}
            >
              {phase}
            </li>
          ))}
        </ol>
      </section>

      {/* Queue Filters & Batch Translator */}
      <section
        aria-label="Translation queue filters and batch generator"
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#142039]"
      >
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          <Field label="Translation status">
            <Select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Queued Translations</option>
              <option value="AI_DRAFT">AI Draft (AI_DRAFT)</option>
              <option value="IN_REVIEW">In Review</option>
              <option value="REVIEWED">Reviewed</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED">Rejected</option>
              <option value="MISSING">Missing Hindi (Unqueued)</option>
            </Select>
          </Field>
          <Field label="Priority Exam">
            <Select
              value={priorityExamSlug}
              onChange={(e) => {
                setPriorityExamSlug(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Prioritized Exams</option>
              {(tree?.exams ?? []).map((ex) => (
                <option key={ex.id} value={ex.slug}>
                  {ex.nameEn} ({ex.slug})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Subject filter">
            <Select
              value={subjectFilterId}
              onChange={(e) => setSubjectFilterId(e.target.value)}
            >
              <option value="">All Subjects</option>
              {(tree?.subjects ?? []).map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.nameEn}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Batch limit (1–100)">
            <DraftNumberInput
              value={batchLimit}
              onCommit={(n) => setBatchLimit(Math.max(1, Math.min(100, n)))}
              integer
              min={1}
              max={100}
              ariaLabel="Translation batch limit"
            />
          </Field>
          <div className="flex items-end gap-2">
            {canWrite && (
              <Button
                variant="primary"
                className="min-h-12 flex-1"
                disabled={translateBatchMut.isPending}
                onClick={() => translateBatchMut.mutate()}
              >
                <Languages size={16} aria-hidden="true" />
                {translateBatchMut.isPending
                  ? 'Translating…'
                  : batchDryRun
                    ? 'Preview Batch'
                    : 'Run Translate Batch'}
              </Button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-700/70">
          <Toggle
            checked={batchDryRun}
            onChange={setBatchDryRun}
            label="Dry Run (verify LaTeX math parity without writing QuestionTranslation rows)"
          />
          <Button
            variant="secondary"
            className="min-h-12"
            onClick={() => void queueQuery.refetch()}
            disabled={queueQuery.isFetching}
          >
            <RefreshCw size={15} aria-hidden="true" />
            Refresh queue
          </Button>
        </div>

        {subjectFilterId && (
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Subject filter narrows the loaded translation page client-side and scopes batch translation candidates when running a batch.
          </p>
        )}

        {batchError ? <ErrorBox error={batchError} /> : null}

        {batchResult && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-slate-700 dark:bg-slate-800/50">
            <div className="flex flex-wrap items-center gap-2 tabular-nums">
              <Badge tone={batchResult.dryRun ? 'amber' : 'green'}>
                {batchResult.dryRun ? 'Dry Run' : 'Saved AI_DRAFT'}
              </Badge>
              <span className="font-semibold">
                Total: {batchResult.total} · Succeeded: {batchResult.succeeded} · Failed: {batchResult.failed}
              </span>
            </div>
            {batchResult.results.some((r) => !r.ok) && (
              <ul className="mt-2 space-y-1 text-rose-700 dark:text-rose-300">
                {batchResult.results
                  .filter((r) => !r.ok)
                  .slice(0, 5)
                  .map((r) => (
                    <li key={r.questionId}>
                      <span className="font-mono font-semibold">{r.questionId}</span>: {r.status} — {r.reason}
                    </li>
                  ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Queue + Side-by-Side EN vs HI Editor */}
      {queueQuery.isLoading ? (
        <p role="status" className="py-10 text-center text-sm text-slate-600 dark:text-slate-300">
          Loading Hindi translation queue…
        </p>
      ) : queueQuery.error ? (
        <div className="space-y-3">
          <ErrorBox error={queueQuery.error} />
          <Button variant="secondary" onClick={() => void queueQuery.refetch()}>
            Retry
          </Button>
        </div>
      ) : items.length === 0 ? (
        <Empty>No translation queue items match the active filters.</Empty>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)]">
          {/* Left Queue Table */}
          <div className="min-w-0 space-y-2">
            <div
              role="region"
              aria-labelledby={queueCaptionId}
              tabIndex={0}
              className="tw-table-region rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
            >
              <table className="tw-ledger-table min-w-[540px] text-left text-xs tabular-nums">
                <caption
                  id={queueCaptionId}
                  className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-left font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
                >
                  Translation Queue ({queueQuery.data?.total ?? items.length}) — ordered by bilingual priority tier
                </caption>
                <thead className="border-b border-slate-200 uppercase tracking-wide text-slate-600 dark:border-slate-700 dark:text-slate-300">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">
                      Priority
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      Question
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      Exam / Subject
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                  {items.map((item: TranslationQueueItemDto) => {
                    const selected = selectedQuestionId === item.questionId;
                    const refLabel = item.question?.refId || item.refId || item.questionId.slice(0, 12);
                    const stemPreview = item.question?.textEn || item.textEn || '';
                    return (
                      <tr
                        key={`${item.questionId}-${item.id ?? 'missing'}`}
                        className={cx(
                          'transition-colors',
                          selected
                            ? 'bg-amber-50/70 dark:bg-amber-950/25'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40',
                        )}
                      >
                        <td className="px-4 py-3 align-top">
                          <Badge tone={item.priority.tier <= 3 ? 'amber' : 'gray'}>
                            Tier {item.priority.tier}
                          </Badge>
                          <div className="mt-1 text-xs text-slate-500">
                            {item.priority.label.replace(/_/g, ' ')}
                          </div>
                        </td>
                        <td className="px-4 py-3 align-top">
                          <button
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setSelectedQuestionId(item.questionId)}
                            className="min-h-12 w-full rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500"
                          >
                            <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {refLabel}
                            </div>
                            <div className="mt-1 line-clamp-2 text-slate-600 dark:text-slate-300">
                              <MathText text={stemPreview} inline />
                            </div>
                          </button>
                        </td>
                        <td className="px-4 py-3 align-top">
                          <div className="font-medium text-slate-800 dark:text-slate-100">
                            {item.question?.exam?.nameEn || item.examName || item.examSlug || '—'}
                          </div>
                          <div className="text-xs text-slate-500">
                            {item.question?.subject?.nameEn || item.subjectSlug || '—'}
                          </div>
                        </td>
                        <td className="px-4 py-3 align-top">
                          <Badge tone={TRANSLATION_TONES[item.status] ?? 'gray'}>
                            {TRANSLATION_LABELS[item.status] ?? item.status}
                          </Badge>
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
              total={queueQuery.data?.total ?? items.length}
              onPage={setPage}
            />
          </div>

          {/* Right Side-by-Side EN vs HI Comparison & Independent Review Panel */}
          <section
            aria-label="Side-by-side English and Hindi translation workspace"
            className="min-w-0 rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
          >
            {!selectedQuestionId ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Select a queue row to inspect English vs Hindi side-by-side.
              </div>
            ) : detailQuery.isLoading ? (
              <p role="status" className="p-8 text-center text-sm text-slate-500">
                Loading full English & Hindi question payload…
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
                {/* Header & Review Status */}
                <div className="space-y-3 p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="font-mono text-base font-bold text-slate-900 dark:text-slate-100">
                        {detail.refId || detail.id}
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                        English Status: <Badge tone={statusTone(detail.status)}>{detail.status}</Badge>
                        <span className="mx-2">·</span>
                        Hindi Translation:{' '}
                        <Badge tone={TRANSLATION_TONES[hiTranslation?.status ?? selectedQueueItem?.status ?? 'MISSING'] ?? 'gray'}>
                          {TRANSLATION_LABELS[hiTranslation?.status ?? selectedQueueItem?.status ?? 'MISSING'] ??
                            selectedQueueItem?.status}
                        </Badge>
                      </p>
                    </div>
                    <Link
                      to={`/questions/${detail.id}`}
                      className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                    >
                      Open Question
                      <ExternalLink size={12} aria-hidden="true" />
                    </Link>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Independent Review Guarantee: <code className="font-mono">Approve</code> and{' '}
                    <code className="font-mono">Reject</code> on the translation queue update Hindi fields only and leave English <code className="font-mono">Question.status</code> &amp; <code className="font-mono">contentVerified</code> untouched.
                  </p>

                  {isDirty && detail.status === 'APPROVED' && (
                    <div
                      role="alert"
                      className="rounded-xl border border-amber-300 bg-amber-50/80 p-3 text-xs text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-100"
                    >
                      <strong>Heads up:</strong> Saving edited Hindi copy writes through <code className="font-mono">PUT /questions/:id</code>, which automatically moves an <code className="font-mono">APPROVED</code> English question to <code className="font-mono">IN_REVIEW</code>. Use Approve/Reject without text edits to keep English status unchanged.
                    </div>
                  )}

                  {reviewError ? <ErrorBox error={reviewError} /> : null}
                </div>

                {/* Side-by-Side EN vs HI */}
                <div className="grid gap-5 p-4 sm:p-5 lg:grid-cols-2">
                  {/* English Reference */}
                  <div className="min-w-0 space-y-4">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2 dark:border-slate-700">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                        English Source (Read-Only)
                      </h3>
                      <Badge tone="gray">EN</Badge>
                    </div>

                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Stem</p>
                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/40">
                        <QuestionContentRenderer
                          blocks={detail.contentBlocks}
                          fallbackText={detail.textEn}
                          fallbackImageUrl={detail.imageUrl}
                          compact
                        />
                      </div>
                    </div>

                    {detail.options.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Options</p>
                        <ul className="space-y-1.5">
                          {detail.options.map((opt) => (
                            <li
                              key={opt.id || opt.label}
                              className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800/30"
                            >
                              <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                                {opt.label}.
                              </span>
                              <div className="min-w-0 flex-1">
                                <QuestionContentRenderer
                                  blocks={opt.contentBlocks}
                                  fallbackText={opt.textEn}
                                  fallbackImageUrl={opt.imageUrl}
                                  compact
                                />
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Solution</p>
                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-700 dark:bg-slate-800/40">
                        {detail.solutionEn || detail.solutionBlocks?.length ? (
                          <QuestionContentRenderer
                            blocks={detail.solutionBlocks}
                            fallbackText={detail.solutionEn}
                            fallbackImageUrl={detail.solutionImageUrl}
                            compact
                          />
                        ) : (
                          <span className="text-slate-500">No English solution text recorded.</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Hindi Editable Panel + Live KaTeX Preview */}
                  <div className="hindi min-w-0 space-y-4">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2 dark:border-slate-700">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                        Hindi Translation (Editable)
                      </h3>
                      <Badge tone="amber">HI</Badge>
                    </div>

                    <Field label="Hindi question stem (preserve all $...$ LaTeX segments)">
                      <Textarea
                        value={hiText}
                        onChange={(e) => {
                          setHiText(e.target.value);
                          setIsDirty(true);
                        }}
                        placeholder="हिंदी प्रश्न यहाँ संपादित करें…"
                        className="min-h-[110px]"
                      />
                    </Field>
                    {hiText.trim() && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 text-xs dark:border-slate-700 dark:bg-slate-800/40">
                        <span className="mb-1 block text-xs font-semibold text-slate-500">Live preview:</span>
                        <MathText text={hiText} />
                      </div>
                    )}

                    {hiOptions.length > 0 && (
                      <div className="space-y-2.5">
                        <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Hindi Options</p>
                        {hiOptions.map((opt, idx) => (
                          <Field key={opt.label} label={`Option ${opt.label} (HI)`}>
                            <Input
                              value={opt.textHi}
                              onChange={(e) => {
                                const val = e.target.value;
                                setHiOptions((prev) =>
                                  prev.map((row, i) => (i === idx ? { ...row, textHi: val } : row)),
                                );
                                setIsDirty(true);
                              }}
                              placeholder={`विकल्प ${opt.label}`}
                            />
                          </Field>
                        ))}
                      </div>
                    )}

                    <Field label="Hindi solution (optional)">
                      <Textarea
                        value={hiSolution}
                        onChange={(e) => {
                          setHiSolution(e.target.value);
                          setIsDirty(true);
                        }}
                        placeholder="हिंदी व्याख्या…"
                        className="min-h-[100px]"
                      />
                    </Field>

                    <Field label="Reviewer note (optional)">
                      <Input
                        value={reviewNote}
                        onChange={(e) => setReviewNote(e.target.value)}
                        placeholder="Note on terminology or math verification"
                      />
                    </Field>
                  </div>
                </div>

                {/* Action Footer */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 p-4 sm:px-5 dark:bg-slate-900/40">
                  <div className="flex flex-wrap items-center gap-2">
                    {!activeTranslationId && canWrite && (
                      <Button
                        variant="primary"
                        className="min-h-12"
                        disabled={busy}
                        onClick={() => generateSingleDraftMut.mutate(detail.id)}
                      >
                        <Languages size={16} aria-hidden="true" />
                        Generate AI Hindi Draft
                      </Button>
                    )}

                    {isDirty && canWrite && (
                      <>
                        <Button
                          variant="secondary"
                          className="min-h-12"
                          disabled={busy || !hiText.trim()}
                          onClick={() => saveEditedMut.mutate({ alsoApprove: false })}
                        >
                          Save Edits (Mark REVIEWED)
                        </Button>
                        {canReview && (
                          <Button
                            variant="primary"
                            className="min-h-12"
                            disabled={busy || !hiText.trim()}
                            onClick={() => saveEditedMut.mutate({ alsoApprove: true })}
                          >
                            <CheckCircle2 size={16} aria-hidden="true" />
                            Save & Approve Hindi
                          </Button>
                        )}
                        <Button variant="ghost" className="min-h-12" disabled={busy} onClick={resetEdits}>
                          Discard Edits
                        </Button>
                      </>
                    )}

                    {!isDirty && activeTranslationId && canReview && (
                      <>
                        <Button
                          variant="primary"
                          className="min-h-12"
                          disabled={busy}
                          onClick={() =>
                            reviewMut.mutate({ translationId: activeTranslationId, action: 'APPROVE' })
                          }
                        >
                          <CheckCircle2 size={16} aria-hidden="true" />
                          Approve Hindi
                        </Button>
                        <Button
                          variant="danger"
                          className="min-h-12"
                          disabled={busy}
                          onClick={() =>
                            reviewMut.mutate({ translationId: activeTranslationId, action: 'REJECT' })
                          }
                        >
                          <XCircle size={16} aria-hidden="true" />
                          Reject Hindi
                        </Button>
                      </>
                    )}
                  </div>
                  {hiTranslation?.provider && (
                    <span className="font-mono text-xs text-slate-500">
                      {hiTranslation.provider}
                      {hiTranslation.model ? ` · ${hiTranslation.model}` : ''}
                    </span>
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

function LicenceGatekeeperTab({ onNotice }: { onNotice: (msg: string) => void }) {
  const qc = useQueryClient();
  const canWrite = can('content.write');
  const captionId = useId();
  const { data: tree } = useTaxonomyTree();

  const [q, setQ] = useState('');
  const [licenceStatusFilter, setLicenceStatusFilter] = useState<string>('');
  const [publishEligibleFilter, setPublishEligibleFilter] = useState<string>('false');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [examId, setExamId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [targetLicenceStatus, setTargetLicenceStatus] = useState<LicenceStatus>('CLEARED');
  const [licenceString, setLicenceString] = useState('');
  const [sourceNote, setSourceNote] = useState('');
  const [contentVerifiedAction, setContentVerifiedAction] = useState<'keep' | 'true' | 'false'>('keep');
  const [bulkError, setBulkError] = useState<unknown>(null);

  const listQuery = useQuery<QuestionListResponse>({
    queryKey: [
      'questions',
      'licence-gatekeeper',
      { q, licenceStatusFilter, publishEligibleFilter, statusFilter, examId, subjectId, page, pageSize },
    ],
    queryFn: () =>
      questionBankApi.list({
        q: q || undefined,
        licenceStatus: licenceStatusFilter || undefined,
        publishEligible:
          publishEligibleFilter === '' ? undefined : publishEligibleFilter === 'true',
        status: statusFilter || undefined,
        examId: examId || undefined,
        subjectId: subjectId || undefined,
        page,
        pageSize,
      }),
  });

  const items = listQuery.data?.items ?? [];

  const toggleSelection = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllOnPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const item of items) next.add(item.id);
      return next;
    });
  };

  const clearSelection = () => setSelectedIds(new Set());

  const bulkLicenceMut = useMutation({
    mutationFn: () =>
      questionBankApi.bulkLicence({
        ids: [...selectedIds],
        licenceStatus: targetLicenceStatus,
        ...(licenceString.trim() ? { licence: licenceString.trim() } : {}),
        ...(sourceNote.trim() ? { note: sourceNote.trim() } : {}),
        ...(contentVerifiedAction !== 'keep'
          ? { contentVerified: contentVerifiedAction === 'true' }
          : {}),
      }),
    onSuccess: (res) => {
      setBulkError(null);
      setSelectedIds(new Set());
      void qc.invalidateQueries({ queryKey: ['questions'] });
      void qc.invalidateQueries({ queryKey: ['questions', 'summary'] });
      onNotice(
        `Updated licence on ${res.updated} question(s); ${res.publishEligibleCount} are now publish-eligible.`,
      );
    },
    onError: setBulkError,
  });

  return (
    <div className="space-y-4">
      {/* 3-Part Publication Eligibility Formula */}
      <section
        aria-label="Publication eligibility gate formula"
        className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#142039]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Publication Eligibility Gate
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              Student practice, mock tests, and tournaments serve a question only when all 3 gates hold simultaneously:
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
            <Badge tone="green">1. Status = APPROVED</Badge>
            <span aria-hidden="true" className="text-slate-400">
              +
            </span>
            <Badge tone="green">2. Content Verified = true</Badge>
            <span aria-hidden="true" className="text-slate-400">
              +
            </span>
            <Badge tone="blue">3. Licence ∈ &#123;CLEARED, OWNED&#125;</Badge>
          </div>
        </div>
      </section>

      {/* Filters */}
      <section
        aria-label="Source and licence filters"
        className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#142039]"
      >
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
          <div className="md:col-span-2">
            <Field label="Search (ref ID, stem, source, tag)">
              <SearchBar
                value={q}
                onSubmit={(next) => {
                  setQ(next);
                  setPage(1);
                }}
                placeholder="Search by ref ID or stem"
                ariaLabel="Search licence gatekeeper questions"
              />
            </Field>
          </div>
          <Field label="Licence status">
            <Select
              value={licenceStatusFilter}
              onChange={(e) => {
                setLicenceStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Licence Statuses</option>
              <option value="UNVERIFIED">UNVERIFIED</option>
              <option value="PENDING_REVIEW">PENDING_REVIEW</option>
              <option value="RESTRICTED">RESTRICTED</option>
              <option value="CLEARED">CLEARED</option>
              <option value="OWNED">OWNED</option>
            </Select>
          </Field>
          <Field label="Publish eligibility">
            <Select
              value={publishEligibleFilter}
              onChange={(e) => {
                setPublishEligibleFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="false">Blocked (publishEligible = false)</option>
              <option value="true">Eligible (publishEligible = true)</option>
              <option value="">All</option>
            </Select>
          </Field>
          <Field label="Workflow status">
            <Select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Statuses</option>
              <option value="APPROVED">APPROVED</option>
              <option value="IN_REVIEW">IN_REVIEW</option>
              <option value="DRAFT">DRAFT</option>
              <option value="REJECTED">REJECTED</option>
            </Select>
          </Field>
          <Field label="Exam / Subject">
            <div className="grid grid-cols-2 gap-2">
              <Select
                aria-label="Filter by exam"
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
              <Select
                aria-label="Filter by subject"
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
            </div>
          </Field>
        </div>
      </section>

      {/* Bulk Set Licence Bar */}
      {canWrite && (
        <section
          aria-label="Bulk licence update controls"
          className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#142039]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
              <span className="font-bold text-slate-900 dark:text-slate-100">
                {selectedIds.size} selected
              </span>
              <Button variant="secondary" className="min-h-12" onClick={selectAllOnPage} disabled={items.length === 0}>
                Select page ({items.length})
              </Button>
              {selectedIds.size > 0 && (
                <Button variant="ghost" className="min-h-12" onClick={clearSelection}>
                  Clear selection
                </Button>
              )}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            <Field label="Set licence status">
              <Select
                value={targetLicenceStatus}
                onChange={(e) => setTargetLicenceStatus(e.target.value as LicenceStatus)}
              >
                <option value="CLEARED">CLEARED</option>
                <option value="OWNED">OWNED</option>
                <option value="PENDING_REVIEW">PENDING_REVIEW</option>
                <option value="RESTRICTED">RESTRICTED</option>
                <option value="UNVERIFIED">UNVERIFIED</option>
              </Select>
            </Field>
            <Field label="Licence string (optional)">
              <Input
                value={licenceString}
                onChange={(e) => setLicenceString(e.target.value)}
                placeholder="e.g. CC BY-SA 4.0 or Official PYQ"
              />
            </Field>
            <Field label="Source / audit note (optional)">
              <Input
                value={sourceNote}
                onChange={(e) => setSourceNote(e.target.value)}
                placeholder="e.g. Verified SSC CGL 2023 provenance"
              />
            </Field>
            <Field label="Content verification">
              <Select
                value={contentVerifiedAction}
                onChange={(e) => setContentVerifiedAction(e.target.value as 'keep' | 'true' | 'false')}
              >
                <option value="keep">Keep existing value</option>
                <option value="true">Set Verified (true)</option>
                <option value="false">Set Unverified (false)</option>
              </Select>
            </Field>
            <div className="flex items-end">
              <Button
                variant="primary"
                className="min-h-12 w-full"
                disabled={selectedIds.size === 0 || bulkLicenceMut.isPending}
                onClick={() => bulkLicenceMut.mutate()}
              >
                <ShieldCheck size={16} aria-hidden="true" />
                {bulkLicenceMut.isPending
                  ? 'Updating…'
                  : `Bulk Set Licence (${selectedIds.size})`}
              </Button>
            </div>
          </div>

          {bulkError ? <ErrorBox error={bulkError} /> : null}
        </section>
      )}

      {/* Table */}
      {listQuery.isLoading ? (
        <p role="status" className="py-10 text-center text-sm text-slate-600 dark:text-slate-300">
          Loading licence &amp; eligibility records…
        </p>
      ) : listQuery.error ? (
        <div className="space-y-3">
          <ErrorBox error={listQuery.error} />
          <Button variant="secondary" onClick={() => void listQuery.refetch()}>
            Retry
          </Button>
        </div>
      ) : items.length === 0 ? (
        <Empty>No questions match the current licence &amp; eligibility filters.</Empty>
      ) : (
        <div className="space-y-2">
          <div
            role="region"
            aria-labelledby={captionId}
            tabIndex={0}
            className="tw-table-region rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
          >
            <table className="tw-ledger-table min-w-[820px] text-left text-xs tabular-nums">
              <caption
                id={captionId}
                className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-left font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
              >
                Source &amp; Licence Gatekeeper ({listQuery.data?.total ?? items.length} questions)
              </caption>
              <thead className="border-b border-slate-200 uppercase tracking-wide text-slate-600 dark:border-slate-700 dark:text-slate-300">
                <tr>
                  <th scope="col" className="w-12 px-4 py-3">
                    <span className="sr-only">Select</span>
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Question / Ref
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Source &amp; Licence
                  </th>
                  <th scope="col" className="px-4 py-3">
                    3-Part Eligibility Gate
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                {items.map((item) => {
                  const checked = selectedIds.has(item.id);
                  const licenceCleared =
                    item.licenceStatus === 'CLEARED' || item.licenceStatus === 'OWNED';
                  return (
                    <tr
                      key={item.id}
                      className={cx(
                        checked
                          ? 'bg-amber-50/60 dark:bg-amber-950/20'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40',
                      )}
                    >
                      <td className="px-2 py-2 align-top">
                        <label className="flex min-h-12 min-w-12 cursor-pointer items-center justify-center">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelection(item.id)}
                            aria-label={`Select question ${item.refId || item.id}`}
                            className="h-4 w-4 accent-amber-500"
                          />
                        </label>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {item.refId || item.id.slice(0, 14)}
                        </div>
                        <div className="mt-1 line-clamp-2 max-w-md text-slate-600 dark:text-slate-300">
                          <MathText text={item.textEn} inline />
                        </div>
                        <div className="mt-1 text-xs text-slate-500">
                          {item.exam?.nameEn ? `${item.exam.nameEn} · ` : ''}
                          {item.subject?.nameEn}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={LICENCE_TONES[item.licenceStatus]}>{item.licenceStatus}</Badge>
                          <span className="text-slate-500">{item._count.sources} source(s)</span>
                        </div>
                        <div className="mt-1 text-slate-700 dark:text-slate-200">
                          {item.licence || 'No licence label'}
                        </div>
                        {item.source && (
                          <div className="text-xs text-slate-500">Source: {item.source}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="flex flex-wrap gap-1.5">
                          <Badge tone={item.status === 'APPROVED' ? 'green' : 'gray'}>
                            {item.status === 'APPROVED' ? '✓' : '○'} {item.status}
                          </Badge>
                          <Badge tone={item.contentVerified ? 'green' : 'amber'}>
                            {item.contentVerified ? '✓ Verified' : '○ Unverified'}
                          </Badge>
                          <Badge tone={licenceCleared ? 'green' : 'red'}>
                            {licenceCleared ? '✓ Licence OK' : '○ Licence Blocked'}
                          </Badge>
                        </div>
                        <div className="mt-1.5">
                          <Badge tone={item.publishEligible ? 'emerald' : 'gray'}>
                            {item.publishEligible ? 'PUBLISH-ELIGIBLE' : 'GATED'}
                          </Badge>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right align-top">
                        <Link
                          to={`/questions/${item.id}`}
                          className="inline-flex min-h-12 items-center gap-1 font-semibold text-amber-700 hover:underline dark:text-amber-300"
                        >
                          Edit
                          <ExternalLink size={12} aria-hidden="true" />
                        </Link>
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
      )}
    </div>
  );
}

export function QuestionEnrichmentPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = parseEnrichmentTab(searchParams.get('tab'));
  const [notice, setNotice] = useState<string | null>(null);

  const summaryQuery = useQuestionSummary();
  const summary = summaryQuery.data;

  const setTab = (next: EnrichmentTab) => {
    const sp = new URLSearchParams(searchParams);
    sp.set('tab', next);
    setSearchParams(sp);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI & Hindi Enrichment"
        subtitle="Run syllabus classification, independent-key rich solution generation, prioritized Hindi translation reviews, and licence gating."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              to="/questions/queues"
              className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              Review Queues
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

      {summaryQuery.error ? (
        <ErrorBox error={summaryQuery.error} />
      ) : (
        <section aria-label="Enrichment backlog metrics" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[
            {
              label: 'Pending Classifications',
              value: summary ? summary.pendingClassifications.toLocaleString('en-IN') : '—',
            },
            {
              label: 'Missing Solutions',
              value: summary ? summary.missingSolutions.toLocaleString('en-IN') : '—',
            },
            {
              label: 'Missing Hindi',
              value: summary ? summary.missingHindi.toLocaleString('en-IN') : '—',
            },
            {
              label: 'Unverified / Pending Licence',
              value: summary
                ? (
                    (summary.byLicenceStatus.UNVERIFIED ?? 0) +
                    (summary.byLicenceStatus.PENDING_REVIEW ?? 0)
                  ).toLocaleString('en-IN')
                : '—',
            },
            {
              label: 'Publish-Eligible',
              value: summary
                ? `${summary.publishEligible.toLocaleString('en-IN')} / ${summary.total.toLocaleString('en-IN')}`
                : '—',
            },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl border border-slate-200 bg-white px-4 py-3.5 dark:border-slate-700 dark:bg-[#142039]"
            >
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{stat.label}</p>
              <p className="mt-1 text-xl font-extrabold tracking-tight text-slate-900 tabular-nums dark:text-slate-100">
                {stat.value}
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
          <span className="font-medium">{notice}</span>
          <Button variant="ghost" className="min-h-12" onClick={() => setNotice(null)}>
            Dismiss
          </Button>
        </div>
      )}

      <TabBar
        label="Enrichment workspaces"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'ai', label: 'AI Classification & Solutions' },
          { id: 'translations', label: 'Hindi Translation Manager' },
          { id: 'licences', label: 'Source & Licence Gatekeeper' },
        ]}
      />

      {tab === 'ai' && <AiEnrichmentTab onNotice={setNotice} />}
      {tab === 'translations' && <TranslationsManagerTab onNotice={setNotice} />}
      {tab === 'licences' && <LicenceGatekeeperTab onNotice={setNotice} />}
    </div>
  );
}
