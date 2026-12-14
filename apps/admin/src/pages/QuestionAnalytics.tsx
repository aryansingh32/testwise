import { useQuery } from '@tanstack/react-query';
import type { Difficulty } from '@testwise/shared';
import { ArrowDown, ArrowUp, ArrowUpDown, ExternalLink, RefreshCw } from 'lucide-react';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { MathText } from '../components/MathText';
import {
  Badge,
  Button,
  DraftNumberInput,
  Empty,
  ErrorBox,
  Field,
  PageHeader,
  Select,
  TabBar,
  cx,
} from '../components/ui';
import { useTaxonomyTree } from '../lib/hooks';
import {
  questionBankApi,
  type ChapterAnalyticsRowDto,
  type QuestionAnalyticsDto,
  type QuestionAnalyticsItemDto,
  type SubjectAnalyticsRowDto,
} from '../lib/question-bank';

type SortDirection = 'ascending' | 'descending';

interface ColumnDef<Row> {
  key: string;
  label: string;
  type: 'text' | 'number';
  align?: 'left' | 'right';
  sortable?: boolean;
  sortValue?: (row: Row) => string | number | null | undefined;
  render: (row: Row) => ReactNode;
}

const textCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const DIFFICULTY_TONES: Record<Difficulty, 'green' | 'amber' | 'red'> = {
  EASY: 'green',
  MEDIUM: 'amber',
  HARD: 'red',
};

function formatSeconds(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return '—';
  return `${sec.toFixed(1).replace(/\.0$/, '')}s`;
}

function formatAccuracy(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return '—';
  return `${pct.toFixed(1)}%`;
}

function SortableLedgerTable<Row>({
  caption,
  rows,
  rowKey,
  columns,
  defaultSortKey,
  defaultSortDir = 'ascending',
  minWidthClass = 'min-w-[680px]',
  emptyText,
}: {
  caption: string;
  rows: Row[];
  rowKey: (row: Row) => string;
  columns: ColumnDef<Row>[];
  defaultSortKey?: string;
  defaultSortDir?: SortDirection;
  minWidthClass?: string;
  emptyText: string;
}) {
  const captionId = useId();
  const [sortKey, setSortKey] = useState<string | null>(defaultSortKey ?? null);
  const [sortDir, setSortDir] = useState<SortDirection>(defaultSortDir);
  const [announcement, setAnnouncement] = useState('');

  const activeCol = useMemo(
    () => columns.find((c) => c.key === sortKey) ?? null,
    [columns, sortKey],
  );

  const sortedRows = useMemo(() => {
    if (!activeCol || !activeCol.sortValue) return rows;
    const getVal = activeCol.sortValue;
    const factor = sortDir === 'ascending' ? 1 : -1;

    return [...rows].sort((a, b) => {
      const va = getVal(a);
      const vb = getVal(b);
      const aEmpty = va === null || va === undefined || va === '';
      const bEmpty = vb === null || vb === undefined || vb === '';
      if (aEmpty && bEmpty) return 0;
      if (aEmpty) return 1;
      if (bEmpty) return -1;

      if (activeCol.type === 'number') {
        const na = Number(va);
        const nb = Number(vb);
        if (!Number.isFinite(na) && !Number.isFinite(nb)) return 0;
        if (!Number.isFinite(na)) return 1;
        if (!Number.isFinite(nb)) return -1;
        return factor * (na - nb);
      }
      return factor * textCollator.compare(String(va), String(vb));
    });
  }, [rows, activeCol, sortDir]);

  const handleSort = (col: ColumnDef<Row>) => {
    if (col.sortable === false || !col.sortValue) return;
    const nextDir: SortDirection =
      sortKey === col.key ? (sortDir === 'ascending' ? 'descending' : 'ascending') : 'ascending';
    setSortKey(col.key);
    setSortDir(nextDir);
    setAnnouncement(`Sorted by ${col.label}, ${nextDir}, ${rows.length} rows`);
  };

  if (rows.length === 0) {
    return <Empty>{emptyText}</Empty>;
  }

  return (
    <div className="relative">
      <div role="status" className="tw-sr-status">
        {announcement}
      </div>
      <div
        role="region"
        aria-labelledby={captionId}
        tabIndex={0}
        className="tw-table-region rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
      >
        <table className={cx('tw-ledger-table text-left text-xs tabular-nums', minWidthClass)}>
          <caption
            id={captionId}
            className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-left text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
          >
            {caption}
          </caption>
          <thead className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:border-slate-700 dark:text-slate-300">
            <tr>
              {columns.map((col) => {
                const isSortable = col.sortable !== false && Boolean(col.sortValue);
                const isSorted = sortKey === col.key;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={isSorted ? sortDir : undefined}
                    className={cx(
                      'whitespace-nowrap',
                      !isSortable && 'px-4 py-3',
                      col.align === 'right' && !isSortable && 'text-right',
                    )}
                  >
                    {isSortable ? (
                      <button
                        type="button"
                        aria-description="Sortable"
                        onClick={() => handleSort(col)}
                        className={cx(
                          'flex min-h-12 w-full items-center gap-1.5 px-4 py-2.5 font-semibold uppercase tracking-wide text-slate-700 hover:bg-slate-100/80 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-500 dark:text-slate-200 dark:hover:bg-slate-700/60',
                          col.align === 'right' ? 'justify-end text-right' : 'justify-start text-left',
                        )}
                      >
                        <span>{col.label}</span>
                        {isSorted ? (
                          sortDir === 'ascending' ? (
                            <ArrowUp size={13} aria-hidden="true" className="shrink-0 text-amber-600 dark:text-amber-400" />
                          ) : (
                            <ArrowDown size={13} aria-hidden="true" className="shrink-0 text-amber-600 dark:text-amber-400" />
                          )
                        ) : (
                          <ArrowUpDown size={13} aria-hidden="true" className="shrink-0 opacity-45" />
                        )}
                      </button>
                    ) : (
                      col.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70 [&>tr:nth-child(even)]:bg-slate-50/40 dark:[&>tr:nth-child(even)]:bg-slate-800/30">
            {sortedRows.map((row) => (
              <tr key={rowKey(row)} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/45">
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={cx(
                      'px-4 py-3 align-top',
                      col.align === 'right' && 'text-right',
                    )}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function buildQuestionPerformanceColumns(): ColumnDef<QuestionAnalyticsItemDto>[] {
  return [
    {
      key: 'question',
      label: 'Question / Ref',
      type: 'text',
      sortValue: (r) => r.refId || r.id,
      render: (r) => (
        <div className="max-w-sm space-y-1">
          <Link
            to={`/questions/${r.id}`}
            className="inline-flex min-h-12 items-center gap-1 font-mono font-semibold text-amber-700 hover:underline dark:text-amber-300"
          >
            {r.refId || r.id.slice(0, 14)}
            <ExternalLink size={11} aria-hidden="true" />
          </Link>
          <div className="line-clamp-2 text-slate-600 dark:text-slate-300">
            <MathText text={r.textEn} inline />
          </div>
        </div>
      ),
    },
    {
      key: 'taxonomy',
      label: 'Subject / Chapter',
      type: 'text',
      sortValue: (r) => `${r.subject.nameEn} ${r.chapter?.nameEn ?? ''}`,
      render: (r) => (
        <div>
          <div className="font-medium text-slate-800 dark:text-slate-100">{r.subject.nameEn}</div>
          {r.chapter && <div className="text-xs text-slate-500">{r.chapter.nameEn}</div>}
          {r.topic && <div className="text-xs text-slate-400">{r.topic.nameEn}</div>}
        </div>
      ),
    },
    {
      key: 'difficulty',
      label: 'Assigned vs Empirical Difficulty',
      type: 'text',
      sortValue: (r) => r.empiricalDifficulty ?? r.difficulty,
      render: (r) => {
        const drifted = Boolean(r.empiricalDifficulty && r.empiricalDifficulty !== r.difficulty);
        return (
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={DIFFICULTY_TONES[r.difficulty]}>{r.difficulty}</Badge>
              <span aria-hidden="true" className="text-slate-400">
                →
              </span>
              {r.empiricalDifficulty ? (
                <Badge tone={DIFFICULTY_TONES[r.empiricalDifficulty]}>
                  {r.empiricalDifficulty}
                </Badge>
              ) : (
                <Badge tone="gray">Calibrating</Badge>
              )}
              {drifted && <Badge tone="amber">Drift</Badge>}
            </div>
            <div className="text-xs text-slate-500">
              Sample size: {r.difficultySampleSize.toLocaleString('en-IN')}
            </div>
          </div>
        );
      },
    },
    {
      key: 'attempts',
      label: 'Attempts',
      type: 'number',
      align: 'right',
      sortValue: (r) => r.attemptCount,
      render: (r) => (
        <span className="font-semibold text-slate-900 dark:text-slate-100">
          {r.attemptCount.toLocaleString('en-IN')}
        </span>
      ),
    },
    {
      key: 'accuracy',
      label: 'Avg Accuracy',
      type: 'number',
      align: 'right',
      sortValue: (r) => r.empiricalAccuracy,
      render: (r) => (
        <span
          className={cx(
            'font-semibold',
            r.empiricalAccuracy != null && r.empiricalAccuracy < 45
              ? 'text-rose-700 dark:text-rose-300'
              : r.empiricalAccuracy != null && r.empiricalAccuracy >= 75
                ? 'text-emerald-700 dark:text-emerald-300'
                : 'text-slate-900 dark:text-slate-100',
          )}
        >
          {formatAccuracy(r.empiricalAccuracy)}
        </span>
      ),
    },
    {
      key: 'time',
      label: 'Expected vs Avg Time',
      type: 'number',
      align: 'right',
      sortValue: (r) => r.avgTimeSec,
      render: (r) => {
        const delta =
          r.avgTimeSec != null && r.expectedTimeSec != null
            ? r.avgTimeSec - r.expectedTimeSec
            : null;
        return (
          <div className="space-y-0.5 whitespace-nowrap">
            <div>
              <span className="text-slate-500">Target {r.expectedTimeSec != null ? `${r.expectedTimeSec}s` : '—'}</span>
              <span className="mx-1 text-slate-400">·</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Avg {formatSeconds(r.avgTimeSec)}
              </span>
            </div>
            {delta !== null && (
              <div
                className={cx(
                  'text-xs',
                  delta > 10
                    ? 'text-rose-700 dark:text-rose-300'
                    : delta < -10
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-slate-500',
                )}
              >
                {delta > 0 ? `+${delta.toFixed(1)}s slower` : `${delta.toFixed(1)}s faster`}
              </div>
            )}
          </div>
        );
      },
    },
  ];
}

export function QuestionAnalyticsPage() {
  const { data: tree } = useTaxonomyTree();

  const [examId, setExamId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [minAttempts, setMinAttempts] = useState(1);
  const [limit, setLimit] = useState(20);
  const [difficultyMode, setDifficultyMode] = useState<'hardest' | 'lowest'>('hardest');

  const analyticsQuery = useQuery<QuestionAnalyticsDto>({
    queryKey: ['questions', 'analytics', { examId, subjectId, minAttempts, limit }],
    queryFn: () =>
      questionBankApi.analytics({
        examId: examId || undefined,
        subjectId: subjectId || undefined,
        minAttempts,
        limit,
      }),
  });

  const subjectNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of tree?.subjects ?? []) map.set(s.id, s.nameEn);
    return map;
  }, [tree]);

  const data = analyticsQuery.data;

  const subjectRows = useMemo(() => {
    const rows = data?.bySubject ?? [];
    return subjectId ? rows.filter((r) => r.subjectId === subjectId) : rows;
  }, [data, subjectId]);

  const chapterRows = useMemo(() => {
    const rows = data?.byChapter ?? [];
    return subjectId ? rows.filter((r) => r.subjectId === subjectId) : rows;
  }, [data, subjectId]);

  const totalAttemptsAcrossSubjects = useMemo(() => {
    if (!data) return null;
    return subjectRows.reduce((sum, r) => sum + (r.totalAttempts ?? 0), 0);
  }, [data, subjectRows]);

  const subjectColumns = useMemo<ColumnDef<SubjectAnalyticsRowDto>[]>(
    () => [
      {
        key: 'subjectNameEn',
        label: 'Subject',
        type: 'text',
        sortValue: (r) => r.subjectNameEn,
        render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.subjectNameEn}</span>,
      },
      {
        key: 'questionCount',
        label: 'Questions w/ Attempts',
        type: 'number',
        align: 'right',
        sortValue: (r) => r.questionCount,
        render: (r) => r.questionCount.toLocaleString('en-IN'),
      },
      {
        key: 'totalAttempts',
        label: 'Total Attempts',
        type: 'number',
        align: 'right',
        sortValue: (r) => r.totalAttempts,
        render: (r) => <span className="font-semibold">{r.totalAttempts.toLocaleString('en-IN')}</span>,
      },
      {
        key: 'avgAccuracy',
        label: 'Avg Accuracy',
        type: 'number',
        align: 'right',
        sortValue: (r) => r.avgAccuracy,
        render: (r) => formatAccuracy(r.avgAccuracy),
      },
      {
        key: 'avgTimeSec',
        label: 'Avg Solving Time',
        type: 'number',
        align: 'right',
        sortValue: (r) => r.avgTimeSec,
        render: (r) => formatSeconds(r.avgTimeSec),
      },
    ],
    [],
  );

  const chapterColumns = useMemo<ColumnDef<ChapterAnalyticsRowDto>[]>(
    () => [
      {
        key: 'chapterNameEn',
        label: 'Chapter',
        type: 'text',
        sortValue: (r) => r.chapterNameEn,
        render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.chapterNameEn}</span>,
      },
      {
        key: 'subjectId',
        label: 'Subject',
        type: 'text',
        sortValue: (r) => subjectNameById.get(r.subjectId) ?? r.subjectId,
        render: (r) => (
          <span className="text-slate-600 dark:text-slate-300">
            {subjectNameById.get(r.subjectId) ?? r.subjectId}
          </span>
        ),
      },
      {
        key: 'questionCount',
        label: 'Questions',
        type: 'number',
        align: 'right',
        sortValue: (r) => r.questionCount,
        render: (r) => r.questionCount.toLocaleString('en-IN'),
      },
      {
        key: 'totalAttempts',
        label: 'Total Attempts',
        type: 'number',
        align: 'right',
        sortValue: (r) => r.totalAttempts,
        render: (r) => <span className="font-semibold">{r.totalAttempts.toLocaleString('en-IN')}</span>,
      },
      {
        key: 'avgAccuracy',
        label: 'Avg Accuracy',
        type: 'number',
        align: 'right',
        sortValue: (r) => r.avgAccuracy,
        render: (r) => formatAccuracy(r.avgAccuracy),
      },
      {
        key: 'avgTimeSec',
        label: 'Avg Solving Time',
        type: 'number',
        align: 'right',
        sortValue: (r) => r.avgTimeSec,
        render: (r) => formatSeconds(r.avgTimeSec),
      },
    ],
    [subjectNameById],
  );

  const questionColumns = useMemo(() => buildQuestionPerformanceColumns(), []);

  const hardestRows = useMemo(() => {
    if (!data) return [];
    return difficultyMode === 'hardest' ? data.hardest : data.lowestAccuracy;
  }, [data, difficultyMode]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Question Performance & Calibration Analytics"
        subtitle="Inspect empirical accuracy, solving latency, and difficulty drift from real student attempts."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              className="min-h-12"
              onClick={() => void analyticsQuery.refetch()}
              disabled={analyticsQuery.isFetching}
            >
              <RefreshCw size={15} aria-hidden="true" />
              Refresh
            </Button>
            <Link
              to="/questions"
              className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              Question Bank
            </Link>
          </div>
        }
      />

      {/* Filters */}
      <section
        aria-label="Analytics filters"
        className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#142039]"
      >
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <Field label="Exam">
            <Select value={examId} onChange={(e) => setExamId(e.target.value)}>
              <option value="">All Exams</option>
              {(tree?.exams ?? []).map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.nameEn}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Subject">
            <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
              <option value="">All Subjects</option>
              {(tree?.subjects ?? []).map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.nameEn}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Min attempts per question">
            <DraftNumberInput
              value={minAttempts}
              onCommit={(n) => setMinAttempts(Math.max(1, n))}
              integer
              min={1}
              ariaLabel="Minimum attempts"
            />
          </Field>
          <Field label="Question leaderboard limit (5–100)">
            <DraftNumberInput
              value={limit}
              onCommit={(n) => setLimit(Math.max(5, Math.min(100, n)))}
              integer
              min={5}
              max={100}
              ariaLabel="Row limit"
            />
          </Field>
        </div>
        {examId && (
          <p className="mt-3 text-xs text-slate-600 dark:text-slate-300">
            Question leaderboards (Most Attempted &amp; Hardest) are filtered by Exam and Subject; Subject &amp; Chapter aggregates reflect all exams with recorded attempts.
          </p>
        )}
      </section>

      {/* Honest Telemetry Summary Strip */}
      <section aria-label="Telemetry summary" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: 'Subjects with Attempts',
            value: data ? subjectRows.length.toLocaleString('en-IN') : '—',
          },
          {
            label: 'Chapters with Attempts',
            value: data ? chapterRows.length.toLocaleString('en-IN') : '—',
          },
          {
            label: 'Total Subject Attempts',
            value: totalAttemptsAcrossSubjects !== null ? totalAttemptsAcrossSubjects.toLocaleString('en-IN') : '—',
          },
          {
            label: `Hardest Questions (≥${minAttempts} attempts)`,
            value: data ? data.hardest.length.toLocaleString('en-IN') : '—',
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

      {analyticsQuery.isLoading ? (
        <p role="status" className="py-10 text-center text-sm text-slate-600 dark:text-slate-300">
          Loading empirical question analytics…
        </p>
      ) : analyticsQuery.error ? (
        <div className="space-y-3">
          <ErrorBox error={analyticsQuery.error} />
          <Button variant="secondary" onClick={() => void analyticsQuery.refetch()}>
            Retry
          </Button>
        </div>
      ) : data ? (
        <div className="space-y-8">
          {/* Subject Performance */}
          <section aria-label="Subject performance" className="space-y-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Subject Performance ({subjectRows.length})
            </h2>
            <SortableLedgerTable
              caption="Subject performance aggregated across questions with attempts"
              rows={subjectRows}
              rowKey={(r) => r.subjectId}
              columns={subjectColumns}
              defaultSortKey="avgAccuracy"
              defaultSortDir="ascending"
              minWidthClass="min-w-[620px]"
              emptyText="No subject attempt telemetry recorded yet."
            />
          </section>

          {/* Chapter Performance */}
          <section aria-label="Chapter performance" className="space-y-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Chapter Performance ({chapterRows.length})
            </h2>
            <SortableLedgerTable
              caption="Chapter performance aggregated across questions with attempts"
              rows={chapterRows}
              rowKey={(r) => r.chapterId}
              columns={chapterColumns}
              defaultSortKey="avgAccuracy"
              defaultSortDir="ascending"
              minWidthClass="min-w-[700px]"
              emptyText="No chapter attempt telemetry recorded yet."
            />
          </section>

          {/* Most Attempted Questions */}
          <section aria-label="Most attempted questions" className="space-y-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Most Attempted Questions ({data.topAttempted.length})
            </h2>
            <SortableLedgerTable
              caption="Most attempted questions comparing assigned vs empirical difficulty and target vs actual solving time"
              rows={data.topAttempted}
              rowKey={(r) => r.id}
              columns={questionColumns}
              defaultSortKey="attempts"
              defaultSortDir="descending"
              minWidthClass="min-w-[860px]"
              emptyText="No question attempts match the selected Exam / Subject filters."
            />
          </section>

          {/* Lowest Accuracy / Hardest Questions */}
          <section aria-label="Lowest accuracy and hardest questions" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Lowest Accuracy &amp; Hardest Questions ({hardestRows.length})
              </h2>
              <div className="-mb-4">
                <TabBar
                  label="Difficulty ranking mode"
                  value={difficultyMode}
                  onChange={setDifficultyMode}
                  tabs={[
                    { id: 'hardest', label: `Hardest (${data.hardest.length})` },
                    { id: 'lowest', label: `Lowest Accuracy (${data.lowestAccuracy.length})` },
                  ]}
                />
              </div>
            </div>
            <SortableLedgerTable
              caption="Questions with lowest empirical accuracy and highest solving times"
              rows={hardestRows}
              rowKey={(r) => r.id}
              columns={questionColumns}
              defaultSortKey="accuracy"
              defaultSortDir="ascending"
              minWidthClass="min-w-[860px]"
              emptyText={`No questions with at least ${minAttempts} attempt(s) and empirical accuracy match the current filters.`}
            />
          </section>
        </div>
      ) : null}
    </div>
  );
}
