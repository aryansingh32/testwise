import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileUp, Plus, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { MathText } from '../components/MathText';
import { Badge, Button, Empty, ErrorBox, Field, Input, Modal, PageHeader, Pager, SearchBar, Select, statusTone, Table } from '../components/ui';
import { AiQuestionGeneratorModal } from '../components/AiQuestionGeneratorModal';
import { api, can } from '../lib/api';
import { useTaxonomy } from '../lib/hooks';

export interface QuestionRow {
  id: string;
  refId: string | null;
  type: string;
  difficulty: string;
  status: string;
  textEn: string;
  textHi: string | null;
  version: number;
  updatedAt: string;
  exam: { nameEn: string } | null;
  subject: { nameEn: string };
  topic: { nameEn: string } | null;
}

const ACTIONS = [
  { action: 'SUBMIT', label: 'Submit for review' },
  { action: 'APPROVE', label: 'Approve' },
  { action: 'REJECT', label: 'Reject' },
  { action: 'RETIRE', label: 'Retire' },
] as const;

export function QuestionsPage() {
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const { data: tax } = useTaxonomy();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [rejectModal, setRejectModal] = useState<{ note: string } | null>(null);
  const [bulkMessage, setBulkMessage] = useState('');
  const filters = Object.fromEntries(params.entries());
  const rawPage = Number(filters.page ?? 1);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const canBulk = can('content.write') || can('content.review');

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['questions', filters],
    queryFn: () => api<{ items: QuestionRow[]; total: number; page: number; pageSize: number }>(`/v1/admin/questions?${params.toString()}`),
  });

  const bulk = useMutation({
    mutationFn: ({ action, note }: { action: string; note?: string }) =>
      api<{ ok: number; failed: { id: string; error: string }[] }>('/v1/admin/questions/review', {
        method: 'POST',
        json: { ids: [...selected], action, note },
      }),
    onSuccess: (r) => {
      setSelected(new Set());
      setRejectModal(null);
      void qc.invalidateQueries({ queryKey: ['questions'] });
      setBulkMessage(
        r.failed.length
          ? `${r.ok} updated, ${r.failed.length} skipped: ${r.failed.slice(0, 5).map((f) => f.error).join('; ')}`
          : `Updated ${r.ok} question(s).`,
      );
    },
  });

  function setFilter(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key === 'subjectId') next.delete('topicId');
    if (key !== 'page') next.delete('page');
    setParams(next);
    setSelected(new Set());
  }

  const items = data?.items ?? [];
  const subjectTopics = tax?.subjects.find((s) => s.id === filters.subjectId)?.topics ?? [];
  const allChecked = items.length > 0 && items.every((i) => selected.has(i.id));

  return (
    <>
      <PageHeader
        title="Questions"
        subtitle="Every question in English and Hindi. New and imported questions start as Draft and need review before use."
        actions={
          can('content.write') && (
            <>
              <Button variant="secondary" onClick={() => setAiModalOpen(true)}>
                <Sparkles size={16} className="text-amber-500" /> Generate with AI
              </Button>
              <Link to="/questions/import" className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-ink hover:bg-gray-50">
                <FileUp size={16} /> Bulk upload
              </Link>
              <Link to="/questions/new" className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-ink hover:bg-brand-600">
                <Plus size={16} /> New question
              </Link>
            </>
          )
        }
      />
      <AiQuestionGeneratorModal
        open={aiModalOpen}
        onClose={() => setAiModalOpen(false)}
        onQuestionsSaved={() => void qc.invalidateQueries({ queryKey: ['questions'] })}
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchBar
          value={filters.q ?? ''}
          placeholder="Search text, ref_id or tag"
          ariaLabel="Search questions by text, ref ID or tag"
          className="min-w-[240px] flex-1"
          onSubmit={(next) => setFilter('q', next)}
        />
        <Select aria-label="Filter by status" className="max-w-[170px]" value={filters.status ?? ''} onChange={(e) => setFilter('status', e.target.value)}>
          <option value="">All statuses</option>
          {['DRAFT', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'RETIRED'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
        </Select>
        <Select aria-label="Filter by exam" className="max-w-[190px]" value={filters.examId ?? ''} onChange={(e) => setFilter('examId', e.target.value)}>
          <option value="">All exams</option>
          {tax?.exams.map((e) => <option key={e.id} value={e.id}>{e.nameEn}</option>)}
        </Select>
        <Select aria-label="Filter by subject" className="max-w-[190px]" value={filters.subjectId ?? ''} onChange={(e) => { setFilter('subjectId', e.target.value); }}>
          <option value="">All subjects</option>
          {tax?.subjects.map((s) => <option key={s.id} value={s.id}>{s.nameEn}</option>)}
        </Select>
        <Select aria-label="Filter by difficulty" className="max-w-[160px]" value={filters.difficulty ?? ''} onChange={(e) => setFilter('difficulty', e.target.value)}>
          <option value="">Any difficulty</option>
          {['EASY', 'MEDIUM', 'HARD'].map((d) => <option key={d} value={d}>{d}</option>)}
        </Select>
        {subjectTopics.length > 0 && (
          <Select aria-label="Filter by topic" className="max-w-[190px]" value={filters.topicId ?? ''} onChange={(e) => setFilter('topicId', e.target.value)}>
            <option value="">All topics</option>
            {subjectTopics.map((t) => <option key={t.id} value={t.id}>{t.nameEn}</option>)}
          </Select>
        )}
        <label className="inline-flex min-h-11 items-center gap-2 px-1 text-sm text-gray-600">
          <input type="checkbox" checked={filters.missingHindi === 'true'} onChange={(e) => setFilter('missingHindi', e.target.checked ? 'true' : '')} />
          Missing Hindi only
        </label>
        {filters.importBatchId && (
          <Button size="sm" variant="secondary" onClick={() => setFilter('importBatchId', '')}>
            Import batch: {filters.importBatchId.slice(0, 8)}… ×
          </Button>
        )}
      </div>

      {selected.size > 0 && canBulk && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-brand-50 p-3 text-sm">
          <span className="font-semibold">{selected.size} selected</span>
          {ACTIONS.filter((a) => (a.action === 'SUBMIT' && can('content.write')) || (a.action !== 'SUBMIT' && can('content.review'))).map((a) => (
            <Button
              key={a.action}
              size="sm"
              variant={a.action === 'REJECT' || a.action === 'RETIRE' ? 'secondary' : 'primary'}
              disabled={bulk.isPending}
              onClick={() => {
                if (a.action === 'REJECT') {
                  setRejectModal({ note: '' });
                } else {
                  bulk.mutate({ action: a.action });
                }
              }}
            >
              {a.label}
            </Button>
          ))}
        </div>
      )}
      {bulkMessage && <p role="status" className="mb-3 rounded-xl border border-gray-200 bg-gray-50 p-3 text-sm">{bulkMessage}</p>}
      <ErrorBox error={bulk.error} />

      {isLoading ? (
        <p role="status" className="text-sm text-gray-500">Loading…</p>
      ) : error ? (
        <div className="space-y-3">
          <ErrorBox error={error} />
          <Button variant="secondary" disabled={isFetching} onClick={() => void refetch()}>Retry loading questions</Button>
        </div>
      ) : items.length === 0 ? (
        <Empty>No questions match these filters.</Empty>
      ) : (
        <Table
          head={[
            ...(canBulk ? [<input key="all" type="checkbox" checked={allChecked} onChange={() => setSelected(allChecked ? new Set() : new Set(items.map((i) => i.id)))} aria-label="Select all questions" />] : []),
            'Question', 'Classification', 'Type', 'Status', 'Lang',
          ]}
        >
          {items.map((q) => (
            <tr key={q.id} className="hover:bg-gray-50">
              {canBulk && (
                <td className="px-4 py-3">
                  <input
                    type="checkbox"
                    checked={selected.has(q.id)}
                    onChange={() => {
                      const next = new Set(selected);
                      if (next.has(q.id)) next.delete(q.id);
                      else next.add(q.id);
                      setSelected(next);
                    }}
                    aria-label={`Select question ${q.refId ?? q.id}`}
                  />
                </td>
              )}
              <td className="max-w-md px-4 py-3">
                <Link to={`/questions/${q.id}`} className="block hover:underline">
                  <p className="line-clamp-2 font-medium"><MathText text={q.textEn} /></p>
                  <p className="mt-0.5 text-xs text-gray-500">{q.refId ?? 'no ref_id'} · v{q.version}</p>
                </Link>
              </td>
              <td className="px-4 py-3 text-xs text-gray-600">
                {[q.exam?.nameEn, q.subject.nameEn, q.topic?.nameEn].filter(Boolean).join(' › ')}
                <div className="mt-0.5 text-gray-500">{q.difficulty}</div>
              </td>
              <td className="px-4 py-3 text-xs">{q.type.replace('MCQ_', 'MCQ ')}</td>
              <td className="px-4 py-3"><Badge tone={statusTone(q.status)}>{q.status.replace('_', ' ')}</Badge></td>
              <td className="px-4 py-3 text-xs">{q.textHi ? 'EN · HI' : <span className="text-amber-700">EN only</span>}</td>
            </tr>
          ))}
        </Table>
      )}
      {data && <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={(p) => setFilter('page', String(p))} />}
      {rejectModal && (
        <Modal open onClose={() => setRejectModal(null)} title={`Reject ${selected.size} question(s)`}>
          <div className="space-y-4">
            <Field label="Reason for rejection (min 3 characters)">
              <Input value={rejectModal.note} onChange={(e) => setRejectModal({ note: e.target.value })} placeholder="Shown to question author" />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={bulk.isPending} onClick={() => setRejectModal(null)}>Cancel</Button>
              <Button variant="danger" disabled={rejectModal.note.trim().length < 3 || bulk.isPending} onClick={() => bulk.mutate({ action: 'REJECT', note: rejectModal.note.trim() })}>Reject</Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
