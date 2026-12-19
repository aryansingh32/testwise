import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdminDuelCategoryDto, DuelCategoryCreateInput } from '@testwise/shared';
import { FolderPlus, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { AudiencePicker, eligibilityFromApi, eligibilityToApi, type EligibilityForm } from './AudiencePicker';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, Select, Textarea, Toggle } from './ui';
import { api, can } from '../lib/api';
import { useTaxonomy, useTaxonomyTree } from '../lib/hooks';

const ICON_OPTIONS = ['flash', 'calculator', 'flask', 'book', 'trophy', 'globe', 'sparkles'];
const COLOR_SWATCHES = ['#F59E0B', '#2563EB', '#0F766E', '#7C3AED', '#DC2626', '#059669'];

export function StakeDuelCategoriesManager({
  onCreateOfferForCategory,
}: {
  onCreateOfferForCategory?: (cat: AdminDuelCategoryDto) => void;
}) {
  const qc = useQueryClient();
  const [modalCategory, setModalCategory] = useState<AdminDuelCategoryDto | 'new' | null>(null);

  const catsQ = useQuery({
    queryKey: ['paid-duel-categories'],
    queryFn: () => api<AdminDuelCategoryDto[]>('/v1/admin/paid-duels/categories'),
    refetchInterval: 15_000,
  });

  const toggleVisible = useMutation({
    mutationFn: ({ id, visible }: { id: string; visible: boolean }) =>
      api(`/v1/admin/paid-duels/categories/${id}`, { method: 'PATCH', json: { visible } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['paid-duel-categories'] }),
  });

  const delMut = useMutation({
    mutationFn: (id: string) => api(`/v1/admin/paid-duels/categories/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['paid-duel-categories'] });
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
    },
  });

  const categories = catsQ.data ?? [];
  const canWrite = can('tournament.write');

  return (
    <Card
      title="Room Categories"
      actions={
        canWrite && (
          <Button size="sm" onClick={() => setModalCategory('new')}>
            <FolderPlus size={14} /> New Room Category
          </Button>
        )
      }
    >
      <p className="mb-3 text-xs text-gray-500">
        Group 1v1, 2v2, 3v3 and 4v4 room formats under dynamic categories with shared rules, pricing policies, order, and visibility.
      </p>

      {catsQ.isLoading ? (
        <p className="text-sm text-gray-500">Loading categories…</p>
      ) : categories.length === 0 ? (
        <Empty>
          No Room Categories yet. Create a category such as Maths Basics or Science Rooms to group multiple match formats cleanly.
        </Empty>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {categories.map((c) => (
            <div
              key={c.id}
              className="flex flex-col justify-between rounded-xl border border-gray-200 bg-white p-3.5 shadow-sm"
              style={{ borderTopWidth: 3, borderTopColor: c.accentColor || '#F59E0B' }}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="gray">#{c.sortOrder}</Badge>
                      <Badge tone={c.visible ? 'green' : 'amber'}>{c.visible ? 'Visible' : 'Hidden'}</Badge>
                      {c.featured && <Badge tone="blue">Featured</Badge>}
                    </div>
                    <h4 className="mt-1 truncate text-sm font-extrabold text-gray-900">{c.titleEn}</h4>
                    {c.titleHi && <p className="truncate text-xs text-gray-500">{c.titleHi}</p>}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 text-[11px] text-gray-600">
                  {c.examName && <span className="rounded bg-gray-100 px-1.5 py-0.5 font-medium">{c.examName}</span>}
                  {c.subjectName && <span className="rounded bg-gray-100 px-1.5 py-0.5 font-medium">{c.subjectName}</span>}
                  <span className="rounded bg-gray-100 px-1.5 py-0.5 font-medium tabular-nums">
                    {c.questionCount} Qs · {c.secondsPerQuestion}s
                  </span>
                  {c.platformFeePercent > 0 && (
                    <span className="rounded bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800 tabular-nums">
                      {c.platformFeePercent}% fee
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {c.formats.length > 0 ? (
                    c.formats.map((f) => (
                      <Badge key={f} tone="blue">
                        {f.replace('vs', 'v')}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-[11px] text-gray-400">No format batches linked yet</span>
                  )}
                </div>

                <p className="text-[11px] text-gray-500 tabular-nums">
                  {c.offerCount} batch{c.offerCount === 1 ? '' : 'es'} · {c.openRoomCount} open / {c.totalRoomCount} total rooms
                </p>
              </div>

              {canWrite && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-gray-100 pt-2.5">
                  <div className="flex flex-wrap items-center gap-1">
                    {onCreateOfferForCategory && (
                      <Button size="sm" variant="secondary" onClick={() => onCreateOfferForCategory(c)}>
                        + Add rooms
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setModalCategory(c)}>
                      <Pencil size={13} /> Edit
                    </Button>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => toggleVisible.mutate({ id: c.id, visible: !c.visible })}
                    >
                      {c.visible ? 'Hide' : 'Show'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-red-700"
                      onClick={() => {
                        if (window.confirm(`Delete category "${c.titleEn}"? Linked offers will remain standalone.`)) {
                          delMut.mutate(c.id);
                        }
                      }}
                    >
                      <Trash2 size={13} />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {delMut.error && <ErrorBox error={delMut.error} />}

      {modalCategory && (
        <CategoryFormModal
          initial={modalCategory === 'new' ? null : modalCategory}
          onClose={() => setModalCategory(null)}
        />
      )}
    </Card>
  );
}

function CategoryFormModal({
  initial,
  onClose,
}: {
  initial: AdminDuelCategoryDto | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { data: tax } = useTaxonomy();
  const { data: tree } = useTaxonomyTree();

  const [f, setF] = useState({
    slug: initial?.slug ?? '',
    titleEn: initial?.titleEn ?? '',
    titleHi: initial?.titleHi ?? '',
    descriptionEn: initial?.descriptionEn ?? '',
    descriptionHi: initial?.descriptionHi ?? '',
    icon: initial?.icon ?? 'swords',
    imageUrl: initial?.imageUrl ?? '',
    accentColor: initial?.accentColor ?? '#F59E0B',
    sortOrder: String(initial?.sortOrder ?? 0),
    visible: initial?.visible ?? true,
    featured: initial?.featured ?? false,
    examId: initial?.examId ?? '',
    subjectId: initial?.subjectId ?? '',
    chapterId: initial?.chapterId ?? '',
    topicId: initial?.topicId ?? '',
    questionCount: String(initial?.questionCount ?? 10),
    secondsPerQuestion: String(initial?.secondsPerQuestion ?? 20),
    matchDurationSec: String(initial?.matchDurationSec ?? 200),
    platformFeePercent: String(initial?.platformFeePercent ?? 0),
    rulesEn: initial?.rulesEn ?? '',
    rulesHi: initial?.rulesHi ?? '',
    scoringRulesEn: initial?.scoringRulesEn ?? '',
    scoringRulesHi: initial?.scoringRulesHi ?? '',
    tiePolicyEn: initial?.tiePolicyEn ?? '',
    tiePolicyHi: initial?.tiePolicyHi ?? '',
    cancellationPolicyEn: initial?.cancellationPolicyEn ?? '',
    cancellationPolicyHi: initial?.cancellationPolicyHi ?? '',
    joiningRestrictionsEn: initial?.joiningRestrictionsEn ?? '',
    joiningRestrictionsHi: initial?.joiningRestrictionsHi ?? '',
    minParticipationNoteEn: initial?.minParticipationNoteEn ?? '',
    minParticipationNoteHi: initial?.minParticipationNoteHi ?? '',
  });
  const [applyFeeToOpenOffers, setApplyFeeToOpenOffers] = useState(true);
  const [el, setEl] = useState<EligibilityForm>(() =>
    eligibilityFromApi((initial?.eligibility ?? {}) as Record<string, unknown>),
  );

  const selectedSubject = tree?.subjects.find((s) => s.id === f.subjectId);
  const chapters = selectedSubject?.chapters ?? [];
  const selectedChapter = chapters.find((c) => c.id === f.chapterId);
  const topics = selectedChapter ? selectedChapter.topics : selectedSubject?.topics ?? [];

  const saveMut = useMutation({
    mutationFn: () => {
      const payload: DuelCategoryCreateInput = {
        ...(f.slug.trim() ? { slug: f.slug.trim() } : {}),
        titleEn: f.titleEn.trim(),
        titleHi: f.titleHi.trim() || null,
        descriptionEn: f.descriptionEn.trim() || null,
        descriptionHi: f.descriptionHi.trim() || null,
        icon: f.icon,
        imageUrl: f.imageUrl.trim() || null,
        accentColor: f.accentColor,
        sortOrder: Number(f.sortOrder) || 0,
        visible: f.visible,
        featured: f.featured,
        examId: f.examId || null,
        subjectId: f.subjectId || null,
        chapterId: f.chapterId || null,
        topicId: f.topicId || null,
        questionCount: Number(f.questionCount) || 10,
        secondsPerQuestion: Number(f.secondsPerQuestion) || 20,
        matchDurationSec: Number(f.matchDurationSec) || (Number(f.questionCount) || 10) * (Number(f.secondsPerQuestion) || 20),
        platformFeePercent: Number(f.platformFeePercent) || 0,
        rulesEn: f.rulesEn.trim() || null,
        rulesHi: f.rulesHi.trim() || null,
        scoringRulesEn: f.scoringRulesEn.trim() || null,
        scoringRulesHi: f.scoringRulesHi.trim() || null,
        tiePolicyEn: f.tiePolicyEn.trim() || null,
        tiePolicyHi: f.tiePolicyHi.trim() || null,
        cancellationPolicyEn: f.cancellationPolicyEn.trim() || null,
        cancellationPolicyHi: f.cancellationPolicyHi.trim() || null,
        joiningRestrictionsEn: f.joiningRestrictionsEn.trim() || null,
        joiningRestrictionsHi: f.joiningRestrictionsHi.trim() || null,
        minParticipationNoteEn: f.minParticipationNoteEn.trim() || null,
        minParticipationNoteHi: f.minParticipationNoteHi.trim() || null,
        eligibility: {
          requiresVerifiedEmail: false,
          ...eligibilityToApi(el),
        } as DuelCategoryCreateInput['eligibility'],
      };
      return initial
        ? api(`/v1/admin/paid-duels/categories/${initial.id}`, {
            method: 'PATCH',
            json: { ...payload, applyFeeToOpenOffers },
          })
        : api('/v1/admin/paid-duels/categories', { method: 'POST', json: payload });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['paid-duel-categories'] });
      void qc.invalidateQueries({ queryKey: ['paid-duels'] });
      onClose();
    },
  });

  const set = <K extends keyof typeof f>(key: K, val: (typeof f)[K]) =>
    setF((prev) => ({ ...prev, [key]: val }));

  return (
    <Modal open onClose={onClose} title={initial ? `Edit Category · ${initial.titleEn}` : 'Create Room Category'} wide>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Category Name (EN) *">
            <Input value={f.titleEn} onChange={(e) => set('titleEn', e.target.value)} placeholder="e.g. Maths Basics" />
          </Field>
          <Field label="Category Name (HI)">
            <Input value={f.titleHi} onChange={(e) => set('titleHi', e.target.value)} placeholder="उदा. गणित मूल बातें" />
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Description (EN)">
            <Textarea rows={2} value={f.descriptionEn} onChange={(e) => set('descriptionEn', e.target.value)} placeholder="Short overview shown on Category Detail page" />
          </Field>
          <Field label="Description (HI)">
            <Textarea rows={2} value={f.descriptionHi} onChange={(e) => set('descriptionHi', e.target.value)} />
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Slug (optional)">
            <Input value={f.slug} onChange={(e) => set('slug', e.target.value)} placeholder="maths-basics" />
          </Field>
          <Field label="Sort Order">
            <Input type="number" min={0} value={f.sortOrder} onChange={(e) => set('sortOrder', e.target.value)} />
          </Field>
          <Field label="Icon">
            <Select value={f.icon} onChange={(e) => set('icon', e.target.value)}>
              {ICON_OPTIONS.map((ic) => (
                <option key={ic} value={ic}>
                  {ic}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Accent Color">
            <div className="flex items-center gap-1.5 pt-1">
              {COLOR_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => set('accentColor', hex)}
                  className={`h-7 w-7 rounded-full border-2 ${f.accentColor === hex ? 'border-slate-900 scale-110' : 'border-transparent'}`}
                  style={{ backgroundColor: hex }}
                  aria-label={`Accent ${hex}`}
                />
              ))}
            </div>
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Exam">
            <Select value={f.examId} onChange={(e) => set('examId', e.target.value)}>
              <option value="">All Exams</option>
              {(tax?.exams ?? []).map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.nameEn}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Subject">
            <Select
              value={f.subjectId}
              onChange={(e) => {
                set('subjectId', e.target.value);
                set('chapterId', '');
                set('topicId', '');
              }}
            >
              <option value="">All Subjects</option>
              {(tree?.subjects ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nameEn}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Chapter">
            <Select
              value={f.chapterId}
              onChange={(e) => {
                set('chapterId', e.target.value);
                set('topicId', '');
              }}
              disabled={!f.subjectId}
            >
              <option value="">Any Chapter</option>
              {chapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nameEn}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Topic">
            <Select value={f.topicId} onChange={(e) => set('topicId', e.target.value)} disabled={!f.subjectId}>
              <option value="">Any Topic</option>
              {topics.map((tp) => (
                <option key={tp.id} value={tp.id}>
                  {tp.nameEn}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Questions">
            <Input type="number" min={3} max={60} value={f.questionCount} onChange={(e) => set('questionCount', e.target.value)} />
          </Field>
          <Field label="Sec / Question">
            <Input type="number" min={5} max={180} value={f.secondsPerQuestion} onChange={(e) => set('secondsPerQuestion', e.target.value)} />
          </Field>
          <Field label="Match Duration (sec)">
            <Input type="number" min={30} value={f.matchDurationSec} onChange={(e) => set('matchDurationSec', e.target.value)} />
          </Field>
          <Field label="Commission / Platform Fee %">
            <Input type="number" min={0} max={50} step="0.5" value={f.platformFeePercent} onChange={(e) => set('platformFeePercent', e.target.value)} />
          </Field>
        </div>

        {initial && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
            <Toggle
              label="Apply this commission % to unbooked open rooms in this category (booked rooms keep their confirmed prize terms)"
              checked={applyFeeToOpenOffers}
              onChange={setApplyFeeToOpenOffers}
            />
          </div>
        )}

        <div className="flex flex-wrap gap-6 rounded-xl border border-gray-200 bg-gray-50 p-3">
          <Toggle label="Visible to students" checked={f.visible} onChange={(v) => set('visible', v)} />
          <Toggle label="Featured category" checked={f.featured} onChange={(v) => set('featured', v)} />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Match Rules (EN)">
            <Textarea rows={2} value={f.rulesEn} onChange={(e) => set('rulesEn', e.target.value)} />
          </Field>
          <Field label="Cancellation & Refund Policy (EN)">
            <Textarea rows={2} value={f.cancellationPolicyEn} onChange={(e) => set('cancellationPolicyEn', e.target.value)} />
          </Field>
          <Field label="Scoring & Tie-Break Policy (EN)">
            <Textarea rows={2} value={f.scoringRulesEn} onChange={(e) => set('scoringRulesEn', e.target.value)} />
          </Field>
          <Field label="Min Players & Joining Restrictions (EN)">
            <Textarea rows={2} value={f.minParticipationNoteEn} onChange={(e) => set('minParticipationNoteEn', e.target.value)} />
          </Field>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">Category Eligibility Restrictions</p>
          <AudiencePicker value={el} onChange={setEl} exams={tax?.exams ?? []} />
        </div>

        {saveMut.error && <ErrorBox error={saveMut.error} />}

        <div className="flex justify-end gap-2 border-t border-gray-100 pt-3">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!f.titleEn.trim() || saveMut.isPending} onClick={() => saveMut.mutate()}>
            {saveMut.isPending ? 'Saving…' : initial ? 'Save Category' : 'Create Category'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
