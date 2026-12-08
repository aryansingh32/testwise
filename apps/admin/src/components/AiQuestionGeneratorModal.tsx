import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Loader2, Sparkles } from 'lucide-react';
import { Button, DraftNumberInput, ErrorBox, Field, Modal, Select, Textarea } from './ui';
import { MathText } from './MathText';
import { api } from '../lib/api';
import { useTaxonomy } from '../lib/hooks';

interface GeneratedQuestion {
  textEn: string;
  textHi?: string | null;
  type: 'MCQ_SINGLE' | 'MCQ_MULTI' | 'NUMERIC';
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  options: { label: string; textEn: string; textHi?: string | null }[];
  correctLabels: string[];
  correctNumeric?: number | null;
  solutionEn?: string | null;
  solutionHi?: string | null;
  marks: number;
  negativeMarks: number;
  tags: string[];
}

export function AiQuestionGeneratorModal({
  open,
  onClose,
  onQuestionsSaved,
}: {
  open: boolean;
  onClose: () => void;
  onQuestionsSaved: () => void;
}) {
  const qc = useQueryClient();
  const { data: tax } = useTaxonomy();

  const [subjectId, setSubjectId] = useState('');
  const [topicId, setTopicId] = useState('');
  const [examId, setExamId] = useState('');
  const [classLevel, setClassLevel] = useState<string>('');
  const [difficulty, setDifficulty] = useState<'EASY' | 'MEDIUM' | 'HARD'>('MEDIUM');
  const [type, setType] = useState<'MCQ_SINGLE' | 'MCQ_MULTI' | 'NUMERIC'>('MCQ_SINGLE');
  const [count, setCount] = useState<number>(3);
  const [instructions, setInstructions] = useState('');

  const [generated, setGenerated] = useState<GeneratedQuestion[]>([]);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [savedIndices, setSavedIndices] = useState<Set<number>>(new Set());
  const [saveSuccess, setSaveSuccess] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  const subjectTopics = tax?.subjects.find((s) => s.id === subjectId)?.topics ?? [];

  const generateMutation = useMutation({
    mutationFn: () =>
      api<{ count: number; questions: GeneratedQuestion[] }>('/v1/admin/ai/generate-questions', {
        method: 'POST',
        json: {
          subjectId,
          topicId: topicId || undefined,
          examId: examId || undefined,
          classLevel: classLevel ? Number(classLevel) : undefined,
          difficulty,
          type,
          count,
          instructions: instructions || undefined,
          language: 'BOTH',
        },
      }),
    onSuccess: (res) => {
      setGenerated(res.questions);
      setSelectedIndices(new Set(res.questions.map((_, i) => i)));
      setSavedIndices(new Set());
      setSaveSuccess(false);
    },
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const done = new Set(savedIndices);
      for (let i = 0; i < generated.length; i += 1) {
        if (!selectedIndices.has(i) || done.has(i)) continue;
        const q = generated[i];
        const isNumeric = q.type === 'NUMERIC';
        if (isNumeric && (q.correctNumeric === null || q.correctNumeric === undefined || !Number.isFinite(q.correctNumeric))) {
          throw new Error(`Question "${q.textEn.slice(0, 40)}" is NUMERIC and requires a valid numeric answer.`);
        }
        await api('/v1/admin/questions', {
          method: 'POST',
          json: {
            subjectId,
            topicId: topicId || undefined,
            examId: examId || undefined,
            classLevel: classLevel ? Number(classLevel) : undefined,
            type: q.type,
            difficulty: q.difficulty,
            textEn: q.textEn,
            textHi: q.textHi || undefined,
            options: isNumeric
              ? []
              : q.options.map((o) => ({
                  label: o.label,
                  textEn: o.textEn,
                  textHi: o.textHi || undefined,
                })),
            correctLabels: isNumeric ? [] : q.correctLabels,
            correctNumeric: isNumeric ? q.correctNumeric : undefined,
            solutionEn: q.solutionEn || undefined,
            solutionHi: q.solutionHi || undefined,
            marks: q.marks,
            negativeMarks: q.negativeMarks,
            tags: q.tags,
          },
        });
        done.add(i);
        setSavedIndices(new Set(done));
      }
    },
    onSuccess: () => {
      setSaveSuccess(true);
      void qc.invalidateQueries({ queryKey: ['questions'] });
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = window.setTimeout(() => {
        onQuestionsSaved();
        onClose();
        setGenerated([]);
        setSelectedIndices(new Set());
        setSavedIndices(new Set());
        setSaveSuccess(false);
      }, 900);
    },
  });

  const toggleSelect = (idx: number) => {
    if (savedIndices.has(idx)) return;
    const next = new Set(selectedIndices);
    if (next.has(idx)) next.delete(idx);
    else next.add(idx);
    setSelectedIndices(next);
  };

  const pendingSelectedCount = generated.filter((_, i) => selectedIndices.has(i) && !savedIndices.has(i)).length;

  return (
    <Modal open={open} onClose={onClose} title="Generate Questions with Coarena AI" wide>
      <div className="space-y-4">
        {generated.length === 0 ? (
          <>
            <p className="text-xs text-gray-500">
              Uses Coarena Model API to generate curriculum-aligned questions in English and Hindi, complete with options, solutions, and tags.
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Subject *">
                <Select
                  value={subjectId}
                  onChange={(e) => {
                    setSubjectId(e.target.value);
                    setTopicId('');
                  }}
                >
                  <option value="">Select subject</option>
                  {tax?.subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nameEn}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="Topic">
                <Select
                  value={topicId}
                  onChange={(e) => setTopicId(e.target.value)}
                  disabled={!subjectId}
                >
                  <option value="">All / General topic</option>
                  {subjectTopics.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nameEn}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="Target Exam">
                <Select value={examId} onChange={(e) => setExamId(e.target.value)}>
                  <option value="">None / General</option>
                  {tax?.exams.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.nameEn}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="Class Level">
                <Select value={classLevel} onChange={(e) => setClassLevel(e.target.value)}>
                  <option value="">Any</option>
                  {[6, 7, 8, 9, 10, 11, 12].map((c) => (
                    <option key={c} value={c}>
                      Class {c}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="Difficulty">
                <Select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as 'EASY' | 'MEDIUM' | 'HARD')}
                >
                  <option value="EASY">Easy</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HARD">Hard</option>
                </Select>
              </Field>

              <Field label="Question Type">
                <Select
                  value={type}
                  onChange={(e) => setType(e.target.value as 'MCQ_SINGLE' | 'MCQ_MULTI' | 'NUMERIC')}
                >
                  <option value="MCQ_SINGLE">Single choice MCQ</option>
                  <option value="MCQ_MULTI">Multiple choice MCQ</option>
                  <option value="NUMERIC">Numeric answer</option>
                </Select>
              </Field>

              <Field label="Question Count">
                <DraftNumberInput
                  integer
                  min={1}
                  max={10}
                  emptyValue={3}
                  value={count}
                  ariaLabel="Question count"
                  onCommit={(n) => setCount(Math.min(10, Math.max(1, n)))}
                />
              </Field>
            </div>

            <Field label="Additional instructions / syllabus topics" hint="e.g. Focus on Newton's laws of motion with numerical applications">
              <Textarea
                placeholder="Specific instructions for the AI..."
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
              />
            </Field>

            <ErrorBox error={generateMutation.error} />

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button
                disabled={!subjectId || generateMutation.isPending}
                onClick={() => generateMutation.mutate()}
              >
                {generateMutation.isPending ? (
                  <>
                    <Loader2 size={16} className="animate-spin" /> Generating...
                  </>
                ) : (
                  <>
                    <Sparkles size={16} /> Generate with AI
                  </>
                )}
              </Button>
            </div>
          </>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-gray-700">
                Generated {generated.length} questions. Select questions to save as Drafts:
              </p>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setGenerated([]);
                  setSelectedIndices(new Set());
                }}
              >
                Regenerate / Back
              </Button>
            </div>

            <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
              {generated.map((q, idx) => (
                <div
                  key={idx}
                  onClick={() => toggleSelect(idx)}
                  className={`cursor-pointer rounded-xl border p-4 transition-all ${
                    selectedIndices.has(idx)
                      ? 'border-brand-500 bg-brand-50/20 shadow-sm'
                      : 'border-gray-200 bg-white opacity-70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        aria-label={`Select generated question ${idx + 1}`}
                        checked={selectedIndices.has(idx)}
                        disabled={savedIndices.has(idx)}
                        onChange={() => toggleSelect(idx)}
                        className="h-5 w-5 rounded text-brand-500"
                        onClick={(e) => e.stopPropagation()}
                      />
                      <span className="text-xs font-bold text-gray-500">Q{idx + 1}</span>
                      <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-gray-700">
                        {q.difficulty} · {q.type}
                      </span>
                      {savedIndices.has(idx) && (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                          Saved
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="mt-2 text-sm font-semibold text-ink"><MathText text={q.textEn} /></p>
                  {q.textHi && <p className="hindi mt-1 text-xs text-gray-600"><MathText text={q.textHi} /></p>}

                  {q.type === 'NUMERIC' ? (
                    <p className="mt-3 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-900">
                      Correct numeric answer: {q.correctNumeric ?? '—'}
                    </p>
                  ) : (
                    <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
                      {q.options.map((o) => {
                        const isCorrect = q.correctLabels.includes(o.label);
                        return (
                          <div
                            key={o.label}
                            className={`rounded-lg px-2.5 py-1.5 text-xs ${
                              isCorrect ? 'border border-emerald-300 bg-emerald-50 font-medium text-emerald-900' : 'bg-gray-50 text-gray-700'
                            }`}
                          >
                            <span className="mr-1.5 font-bold">{o.label}.</span>
                            <MathText text={o.textEn} />
                            {o.textHi && <span className="hindi ml-1 text-gray-500">(<MathText text={o.textHi} />)</span>}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {q.solutionEn && (
                    <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                      <span className="font-semibold">Explanation: </span>
                      <MathText text={q.solutionEn} />
                    </div>
                  )}
                </div>
              ))}
            </div>

            <ErrorBox error={saveMutation.error} />

            {saveSuccess && (
              <div role="status" className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
                <CheckCircle2 size={16} /> Saved questions to question bank!
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              <span className="text-xs text-gray-500">
                {pendingSelectedCount} ready to save · {savedIndices.size} saved
              </span>
              <div className="flex gap-2">
                <Button variant="secondary" disabled={saveMutation.isPending} onClick={() => setGenerated([])}>
                  Cancel
                </Button>
                <Button
                  disabled={pendingSelectedCount === 0 || saveMutation.isPending || saveSuccess}
                  onClick={() => saveMutation.mutate()}
                >
                  {saveMutation.isPending ? (
                    <>
                      <Loader2 size={16} className="animate-spin" /> Saving...
                    </>
                  ) : (
                    `Save ${pendingSelectedCount} Question${pendingSelectedCount === 1 ? '' : 's'}`
                  )}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

