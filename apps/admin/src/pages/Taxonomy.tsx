import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  BookOpen,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FolderTree,
  Layers,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  Badge,
  Button,
  DraftNumberInput,
  Empty,
  ErrorBox,
  Field,
  Input,
  PageHeader,
  QueryNotice,
  Select,
  TabBar,
  Toggle,
  cx,
} from '../components/ui';
import { api, can } from '../lib/api';

type TaxonomyTab = 'canonical' | 'syllabus';
type SyllabusNodeType = 'SUBJECT' | 'CHAPTER' | 'TOPIC' | 'SUBTOPIC';

interface AdminSubtopicNode {
  id: string;
  topicId: string;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  sortOrder: number;
  questionCount: number;
  publishEligibleCount: number;
}

interface AdminTopicNode {
  id: string;
  subjectId: string;
  chapterId: string | null;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  sortOrder: number;
  questionCount: number;
  publishEligibleCount: number;
  subtopics: AdminSubtopicNode[];
}

interface AdminChapterNode {
  id: string;
  subjectId: string;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  description: string | null;
  sortOrder: number;
  questionCount: number;
  publishEligibleCount: number;
  topics: AdminTopicNode[];
}

interface AdminSubjectNode {
  id: string;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  questionCount: number;
  publishEligibleCount: number;
  chapters: AdminChapterNode[];
  topics: AdminTopicNode[];
  ungroupedTopics: AdminTopicNode[];
}

interface AdminExamSubjectRow {
  id: string;
  examId: string;
  subjectId: string;
  displayNameEn: string | null;
  displayNameHi: string | null;
  sortOrder: number;
  active: boolean;
  exam?: { id: string; slug: string; nameEn: string };
  subject: { id: string; slug: string; nameEn: string; nameHi?: string | null };
}

interface AdminExamNode {
  id: string;
  slug: string;
  nameEn: string;
  nameHi: string | null;
  category: 'SCHOOL' | 'COMPETITIVE';
  icon: string;
  color: string;
  sortOrder: number;
  active: boolean;
  questionCount: number;
  publishEligibleCount: number;
  examSubjects: AdminExamSubjectRow[];
}

interface TaxonomyTreeResponse {
  exams: AdminExamNode[];
  subjects: AdminSubjectNode[];
  examSubjects: AdminExamSubjectRow[];
}

interface AdminSyllabusNodeRow {
  id: string;
  examId: string;
  parentId: string | null;
  nodeType: SyllabusNodeType;
  subjectId: string | null;
  chapterId: string | null;
  topicId: string | null;
  subtopicId: string | null;
  titleEn: string;
  titleHi: string | null;
  officialCode: string | null;
  weightagePercent: number | null;
  sortOrder: number;
  active: boolean;
  subject?: { id: string; slug: string; nameEn: string } | null;
  chapter?: { id: string; slug: string; nameEn: string } | null;
  topic?: { id: string; slug: string; nameEn: string } | null;
  subtopic?: { id: string; slug: string; nameEn: string } | null;
}

interface PublicSyllabusNode {
  id: string;
  questionCount?: number;
  children?: PublicSyllabusNode[];
}

interface PublicExamSyllabusResponse {
  totalQuestions: number;
  syllabusNodes: PublicSyllabusNode[];
}

interface SyllabusTreeNode extends AdminSyllabusNodeRow {
  depth: number;
  children: SyllabusTreeNode[];
  derivedQuestionCount: number;
  hasLiveExamCount: boolean;
}

type ConfirmState = {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
} | null;

const slugify = (raw: string, maxLen: number) =>
  raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, maxLen);

const NODE_TYPE_ORDER: SyllabusNodeType[] = ['SUBJECT', 'CHAPTER', 'TOPIC', 'SUBTOPIC'];

const NODE_TYPE_TONE: Record<SyllabusNodeType, 'blue' | 'amber' | 'violet' | 'green'> = {
  SUBJECT: 'blue',
  CHAPTER: 'amber',
  TOPIC: 'violet',
  SUBTOPIC: 'green',
};

function nextChildNodeType(parentType: SyllabusNodeType): SyllabusNodeType {
  const idx = NODE_TYPE_ORDER.indexOf(parentType);
  return NODE_TYPE_ORDER[Math.min(NODE_TYPE_ORDER.length - 1, idx + 1)] ?? 'SUBTOPIC';
}

function questionFilterLink(params: Record<string, string | null | undefined>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v) sp.set(k, v);
  }
  const qs = sp.toString();
  return qs ? `/questions?${qs}` : '/questions';
}

/** Accessible native `<dialog>` wrapper that keeps focus containment, Esc dismissal, and top-layer scroll containment. */
function NativeDialog({
  open,
  onClose,
  title,
  wide,
  busy,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  wide?: boolean;
  busy?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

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
        onCloseRef.current();
      }}
      className={cx(
        'm-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:overflow-hidden backdrop:overscroll-contain backdrop:bg-slate-950/50 dark:border-slate-700 dark:bg-[#142039] dark:text-slate-100',
        wide ? 'max-w-2xl' : 'max-w-lg',
      )}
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
            aria-label="Close dialog"
            className="min-h-12 min-w-12 px-2"
          >
            ×
          </Button>
        </div>
      </div>
      <div className="p-5">{children}</div>
    </dialog>
  );
}

function HindiStatusPill({
  nameHi,
  onQuickAdd,
  canEdit,
  label,
}: {
  nameHi: string | null | undefined;
  onQuickAdd?: () => void;
  canEdit?: boolean;
  label: string;
}) {
  if (nameHi?.trim()) {
    return <span className="hindi text-sm text-slate-600 dark:text-slate-300">{nameHi}</span>;
  }
  if (canEdit && onQuickAdd) {
    return (
      <button
        type="button"
        onClick={onQuickAdd}
        className="inline-flex min-h-12 items-center px-0.5 text-left"
        aria-label={`Add Hindi name for ${label}`}
      >
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-[#3b301e] dark:text-[#fbd38d]">
          <AlertCircle size={12} aria-hidden="true" />
          Add Hindi
        </span>
      </button>
    );
  }
  return <Badge tone="amber">Missing HI</Badge>;
}

export function TaxonomyPage() {
  const qc = useQueryClient();
  const writable = can('content.write');
  const [tab, setTab] = useState<TaxonomyTab>('canonical');
  const [actionError, setActionError] = useState<unknown>(null);

  const treeQuery = useQuery({
    queryKey: ['taxonomy-tree'],
    queryFn: () => api<TaxonomyTreeResponse>('/v1/admin/taxonomy/tree'),
    staleTime: 30_000,
  });

  const invalidateAllTaxonomy = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['taxonomy-tree'] }),
      qc.invalidateQueries({ queryKey: ['taxonomy'] }),
      qc.invalidateQueries({ queryKey: ['exam-subjects'] }),
      qc.invalidateQueries({ queryKey: ['syllabus-nodes'] }),
      qc.invalidateQueries({ queryKey: ['exam-syllabus-counts'] }),
    ]);
  };

  // Canonical hierarchy selection & filters
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [subjectSearch, setSubjectSearch] = useState('');
  const [detailSearch, setDetailSearch] = useState('');
  const [onlyMissingHindi, setOnlyMissingHindi] = useState(false);
  const [expandedChapters, setExpandedChapters] = useState<Record<string, boolean>>({});
  const [expandedTopics, setExpandedTopics] = useState<Record<string, boolean>>({});

  // Exam syllabus builder selection & filters
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [examSearch, setExamSearch] = useState('');
  const [examCategoryFilter, setExamCategoryFilter] = useState<'ALL' | 'COMPETITIVE' | 'SCHOOL'>('ALL');
  const [includeInactiveNodes, setIncludeInactiveNodes] = useState(true);
  const [collapsedSyllabusNodes, setCollapsedSyllabusNodes] = useState<Record<string, boolean>>({});

  // Modals / dialogs
  const [subjectDialog, setSubjectDialog] = useState<{ initial: Partial<AdminSubjectNode>; focusHindi?: boolean } | null>(null);
  const [chapterDialog, setChapterDialog] = useState<{ subjectId: string; initial: Partial<AdminChapterNode>; focusHindi?: boolean } | null>(null);
  const [topicDialog, setTopicDialog] = useState<{ subjectId: string; initial: Partial<AdminTopicNode>; focusHindi?: boolean } | null>(null);
  const [subtopicDialog, setSubtopicDialog] = useState<{ topicId: string; topicName: string; initial: Partial<AdminSubtopicNode>; focusHindi?: boolean } | null>(null);

  const [examDialog, setExamDialog] = useState<{ initial: Partial<AdminExamNode>; focusHindi?: boolean } | null>(null);
  const [examSubjectDialog, setExamSubjectDialog] = useState<{ examId: string; initial: Partial<AdminExamSubjectRow> } | null>(null);
  const [syllabusNodeDialog, setSyllabusNodeDialog] = useState<{
    examId: string;
    initial: Partial<AdminSyllabusNodeRow>;
    focusHindi?: boolean;
  } | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<unknown>(null);

  const subjects = treeQuery.data?.subjects ?? [];
  const exams = treeQuery.data?.exams ?? [];

  useEffect(() => {
    if (!subjects.length) return;
    if (!selectedSubjectId || !subjects.some((s) => s.id === selectedSubjectId)) {
      setSelectedSubjectId(subjects[0].id);
    }
  }, [subjects, selectedSubjectId]);

  useEffect(() => {
    if (!exams.length) return;
    if (!selectedExamId || !exams.some((e) => e.id === selectedExamId)) {
      setSelectedExamId(exams[0].id);
    }
  }, [exams, selectedExamId]);

  const selectedSubject = useMemo(
    () => subjects.find((s) => s.id === selectedSubjectId) ?? null,
    [subjects, selectedSubjectId],
  );
  const selectedExam = useMemo(
    () => exams.find((e) => e.id === selectedExamId) ?? null,
    [exams, selectedExamId],
  );

  // Bilingual completeness metrics from real tree
  const hindiSummary = useMemo(() => {
    let totalSubjects = 0;
    let missingSubjects = 0;
    let totalChapters = 0;
    let missingChapters = 0;
    let totalTopics = 0;
    let missingTopics = 0;
    let totalSubtopics = 0;
    let missingSubtopics = 0;
    for (const s of subjects) {
      totalSubjects++;
      if (!s.nameHi?.trim()) missingSubjects++;
      for (const ch of s.chapters) {
        totalChapters++;
        if (!ch.nameHi?.trim()) missingChapters++;
      }
      for (const tp of s.topics) {
        totalTopics++;
        if (!tp.nameHi?.trim()) missingTopics++;
        for (const st of tp.subtopics) {
          totalSubtopics++;
          if (!st.nameHi?.trim()) missingSubtopics++;
        }
      }
    }
    return {
      totalSubjects,
      missingSubjects,
      totalChapters,
      missingChapters,
      totalTopics,
      missingTopics,
      totalSubtopics,
      missingSubtopics,
      totalMissing: missingSubjects + missingChapters + missingTopics + missingSubtopics,
    };
  }, [subjects]);

  const subjectHasMissingHindi = (s: AdminSubjectNode) =>
    !s.nameHi?.trim() ||
    s.chapters.some((c) => !c.nameHi?.trim()) ||
    s.topics.some((t) => !t.nameHi?.trim() || t.subtopics.some((st) => !st.nameHi?.trim()));

  const filteredSubjects = useMemo(() => {
    const q = subjectSearch.trim().toLowerCase();
    return subjects.filter((s) => {
      if (onlyMissingHindi && !subjectHasMissingHindi(s)) return false;
      if (!q) return true;
      return (
        s.nameEn.toLowerCase().includes(q) ||
        (s.nameHi ?? '').toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q)
      );
    });
  }, [subjects, subjectSearch, onlyMissingHindi]);

  const filteredExams = useMemo(() => {
    const q = examSearch.trim().toLowerCase();
    return exams.filter((e) => {
      if (examCategoryFilter !== 'ALL' && e.category !== examCategoryFilter) return false;
      if (!q) return true;
      return (
        e.nameEn.toLowerCase().includes(q) ||
        (e.nameHi ?? '').toLowerCase().includes(q) ||
        e.slug.toLowerCase().includes(q)
      );
    });
  }, [exams, examSearch, examCategoryFilter]);

  // Exam syllabus builder queries
  const examSubjectsQuery = useQuery({
    queryKey: ['exam-subjects', selectedExamId],
    queryFn: () => api<AdminExamSubjectRow[]>(`/v1/admin/taxonomy/exam-subjects?examId=${encodeURIComponent(selectedExamId)}`),
    enabled: tab === 'syllabus' && Boolean(selectedExamId),
  });

  const syllabusNodesQuery = useQuery({
    queryKey: ['syllabus-nodes', selectedExamId, includeInactiveNodes],
    queryFn: () =>
      api<AdminSyllabusNodeRow[]>(
        `/v1/admin/taxonomy/syllabus-nodes?examId=${encodeURIComponent(selectedExamId)}&includeInactive=${includeInactiveNodes ? 'true' : 'false'}`,
      ),
    enabled: tab === 'syllabus' && Boolean(selectedExamId),
  });

  const liveExamSyllabusQuery = useQuery({
    queryKey: ['exam-syllabus-counts', selectedExam?.slug],
    queryFn: () => api<PublicExamSyllabusResponse>(`/v1/catalog/exams/${encodeURIComponent(selectedExam!.slug)}/syllabus`),
    enabled: tab === 'syllabus' && Boolean(selectedExam?.active && selectedExam?.slug),
    retry: false,
  });

  const liveNodeCountMap = useMemo(() => {
    const map = new Map<string, number>();
    const walk = (nodes: PublicSyllabusNode[] | undefined) => {
      for (const n of nodes ?? []) {
        if (typeof n.questionCount === 'number') map.set(n.id, n.questionCount);
        walk(n.children);
      }
    };
    walk(liveExamSyllabusQuery.data?.syllabusNodes);
    return map;
  }, [liveExamSyllabusQuery.data]);

  // Canonical count lookup fallback for syllabus nodes
  const canonicalCountLookups = useMemo(() => {
    const subMap = new Map<string, number>();
    const chMap = new Map<string, number>();
    const tpMap = new Map<string, number>();
    const stMap = new Map<string, number>();
    for (const s of subjects) {
      subMap.set(s.id, s.questionCount);
      for (const c of s.chapters) chMap.set(c.id, c.questionCount);
      for (const t of s.topics) {
        tpMap.set(t.id, t.questionCount);
        for (const st of t.subtopics) stMap.set(st.id, st.questionCount);
      }
    }
    return { subMap, chMap, tpMap, stMap };
  }, [subjects]);

  const syllabusTree = useMemo<SyllabusTreeNode[]>(() => {
    const raw = syllabusNodesQuery.data ?? [];
    const byParent = new Map<string, AdminSyllabusNodeRow[]>();
    const ids = new Set(raw.map((r) => r.id));
    for (const node of raw) {
      const parentKey = node.parentId && ids.has(node.parentId) ? node.parentId : '__root__';
      const list = byParent.get(parentKey) ?? [];
      list.push(node);
      byParent.set(parentKey, list);
    }

    const build = (parentKey: string, depth: number): SyllabusTreeNode[] =>
      (byParent.get(parentKey) ?? [])
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder || a.titleEn.localeCompare(b.titleEn))
        .map((n) => {
          const children = build(n.id, depth + 1);
          const liveCount = liveNodeCountMap.get(n.id);
          let canonicalFallback: number | undefined;
          if (n.nodeType === 'SUBTOPIC' && n.subtopicId) canonicalFallback = canonicalCountLookups.stMap.get(n.subtopicId);
          else if (n.nodeType === 'TOPIC' && n.topicId) canonicalFallback = canonicalCountLookups.tpMap.get(n.topicId);
          else if (n.nodeType === 'CHAPTER' && n.chapterId) canonicalFallback = canonicalCountLookups.chMap.get(n.chapterId);
          else if (n.nodeType === 'SUBJECT' && n.subjectId) canonicalFallback = canonicalCountLookups.subMap.get(n.subjectId);
          const childSum = children.reduce((acc, c) => acc + c.derivedQuestionCount, 0);
          return {
            ...n,
            depth,
            children,
            derivedQuestionCount: liveCount ?? canonicalFallback ?? childSum,
            hasLiveExamCount: liveCount !== undefined,
          };
        });

    return build('__root__', 0);
  }, [syllabusNodesQuery.data, liveNodeCountMap, canonicalCountLookups]);

  const flatVisibleSyllabusNodes = useMemo(() => {
    const out: SyllabusTreeNode[] = [];
    const visit = (nodes: SyllabusTreeNode[]) => {
      for (const n of nodes) {
        out.push(n);
        if (!collapsedSyllabusNodes[n.id] && n.children.length > 0) {
          visit(n.children);
        }
      }
    };
    visit(syllabusTree);
    return out;
  }, [syllabusTree, collapsedSyllabusNodes]);

  // Delete helper via native confirmation dialog
  const askDelete = (title: string, message: string, endpoint: string) => {
    setConfirmError(null);
    setConfirmState({
      title,
      message,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        await api(endpoint, { method: 'DELETE' });
        await invalidateAllTaxonomy();
      },
    });
  };

  // Filtered chapters and ungrouped topics for selectedSubject
  const visibleChapters = useMemo(() => {
    if (!selectedSubject) return [];
    const q = detailSearch.trim().toLowerCase();
    return selectedSubject.chapters
      .map((ch) => {
        const chMatches =
          !q ||
          ch.nameEn.toLowerCase().includes(q) ||
          (ch.nameHi ?? '').toLowerCase().includes(q) ||
          ch.slug.toLowerCase().includes(q);
        const topics = ch.topics
          .map((tp) => {
            const tpMatches =
              !q ||
              tp.nameEn.toLowerCase().includes(q) ||
              (tp.nameHi ?? '').toLowerCase().includes(q) ||
              tp.slug.toLowerCase().includes(q);
            const subtopics = tp.subtopics.filter((st) => {
              if (onlyMissingHindi && st.nameHi?.trim()) return false;
              if (!q || chMatches || tpMatches) return true;
              return (
                st.nameEn.toLowerCase().includes(q) ||
                (st.nameHi ?? '').toLowerCase().includes(q) ||
                st.slug.toLowerCase().includes(q)
              );
            });
            const keepTopic =
              (onlyMissingHindi
                ? !tp.nameHi?.trim() || subtopics.length > 0
                : chMatches || tpMatches || subtopics.length > 0);
            return keepTopic ? { ...tp, subtopics } : null;
          })
          .filter((t): t is AdminTopicNode => t !== null);

        const keepChapter = onlyMissingHindi ? !ch.nameHi?.trim() || topics.length > 0 : chMatches || topics.length > 0;
        return keepChapter ? { ...ch, topics } : null;
      })
      .filter((c): c is AdminChapterNode => c !== null);
  }, [selectedSubject, detailSearch, onlyMissingHindi]);

  const visibleUngroupedTopics = useMemo(() => {
    if (!selectedSubject) return [];
    const q = detailSearch.trim().toLowerCase();
    return selectedSubject.ungroupedTopics
      .map((tp) => {
        const tpMatches =
          !q ||
          tp.nameEn.toLowerCase().includes(q) ||
          (tp.nameHi ?? '').toLowerCase().includes(q) ||
          tp.slug.toLowerCase().includes(q);
        const subtopics = tp.subtopics.filter((st) => {
          if (onlyMissingHindi && st.nameHi?.trim()) return false;
          if (!q || tpMatches) return true;
          return (
            st.nameEn.toLowerCase().includes(q) ||
            (st.nameHi ?? '').toLowerCase().includes(q) ||
            st.slug.toLowerCase().includes(q)
          );
        });
        const keepTopic = onlyMissingHindi ? !tp.nameHi?.trim() || subtopics.length > 0 : tpMatches || subtopics.length > 0;
        return keepTopic ? { ...tp, subtopics } : null;
      })
      .filter((t): t is AdminTopicNode => t !== null);
  }, [selectedSubject, detailSearch, onlyMissingHindi]);

  const setAllChaptersExpanded = (open: boolean) => {
    if (!selectedSubject) return;
    const nextCh: Record<string, boolean> = {};
    const nextTp: Record<string, boolean> = {};
    for (const c of selectedSubject.chapters) nextCh[c.id] = open;
    for (const t of selectedSubject.topics) nextTp[t.id] = open;
    setExpandedChapters(nextCh);
    setExpandedTopics(nextTp);
  };

  return (
    <>
      <PageHeader
        title="Taxonomy & Exam Syllabus"
        subtitle="Manage the canonical Subject → Chapter → Topic → Subtopic hierarchy and per-exam syllabus mappings."
        actions={
          <div className="flex flex-wrap gap-2">
            {tab === 'canonical' && writable && (
              <Button onClick={() => setSubjectDialog({ initial: {} })}>
                <Plus size={16} aria-hidden="true" />
                New Subject
              </Button>
            )}
            {tab === 'syllabus' && writable && (
              <Button
                onClick={() =>
                  setExamDialog({
                    initial: {
                      category: 'COMPETITIVE',
                      color: '#F59E0B',
                      icon: 'book',
                      active: true,
                      sortOrder: exams.length,
                    },
                  })
                }
              >
                <Plus size={16} aria-hidden="true" />
                New Exam
              </Button>
            )}
          </div>
        }
      />

      <TabBar
        label="Taxonomy views"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'canonical', label: `Canonical Hierarchy (${subjects.length} subjects)` },
          { id: 'syllabus', label: `Exam Syllabus Builder (${exams.length} exams)` },
        ]}
      />

      {Boolean(actionError) && (
        <div className="mb-4">
          <ErrorBox error={actionError} />
        </div>
      )}

      {treeQuery.error || treeQuery.isLoading ? (
        <QueryNotice error={treeQuery.error} onRetry={() => void treeQuery.refetch()} loadingLabel="Loading full taxonomy tree…" />
      ) : tab === 'canonical' ? (
        <div className="space-y-4">
          {/* Bilingual completeness ledger strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm dark:border-slate-700 dark:bg-[#142039]">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 tabular-nums">
              <span className="font-semibold text-slate-900 dark:text-slate-100">Bilingual Coverage</span>
              <span className="text-xs text-slate-600 dark:text-slate-300">
                Subjects: <strong>{hindiSummary.totalSubjects - hindiSummary.missingSubjects}</strong>/{hindiSummary.totalSubjects} HI
              </span>
              <span className="text-xs text-slate-600 dark:text-slate-300">
                Chapters: <strong>{hindiSummary.totalChapters - hindiSummary.missingChapters}</strong>/{hindiSummary.totalChapters} HI
              </span>
              <span className="text-xs text-slate-600 dark:text-slate-300">
                Topics: <strong>{hindiSummary.totalTopics - hindiSummary.missingTopics}</strong>/{hindiSummary.totalTopics} HI
              </span>
              <span className="text-xs text-slate-600 dark:text-slate-300">
                Subtopics: <strong>{hindiSummary.totalSubtopics - hindiSummary.missingSubtopics}</strong>/{hindiSummary.totalSubtopics} HI
              </span>
              {hindiSummary.totalMissing > 0 ? (
                <Badge tone="amber">{hindiSummary.totalMissing} missing Hindi</Badge>
              ) : (
                <Badge tone="green">100% Bilingual</Badge>
              )}
            </div>
            <Toggle
              checked={onlyMissingHindi}
              onChange={setOnlyMissingHindi}
              label="Missing Hindi only"
              ariaLabel="Filter canonical taxonomy to items missing Hindi names"
            />
          </div>

          <div className="grid gap-5 lg:grid-cols-[310px_minmax(0,1fr)]">
            {/* Left Rail: Subjects Ledger */}
            <aside
              aria-label="Canonical subjects"
              className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
            >
              <div className="border-b border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-[#1b2a45]">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h2 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    Subjects ({filteredSubjects.length})
                  </h2>
                  {writable && (
                    <Button size="sm" variant="secondary" onClick={() => setSubjectDialog({ initial: {} })}>
                      <Plus size={14} aria-hidden="true" />
                      Add
                    </Button>
                  )}
                </div>
                <div className="relative">
                  <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <Input
                    value={subjectSearch}
                    onChange={(e) => setSubjectSearch(e.target.value)}
                    placeholder="Filter subjects…"
                    aria-label="Filter subjects"
                    className="pl-9"
                  />
                </div>
              </div>

              {filteredSubjects.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-600 dark:text-slate-300">No subjects match this filter.</div>
              ) : (
                <ul className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-700/70">
                  {filteredSubjects.map((s) => {
                    const selected = s.id === selectedSubjectId;
                    return (
                      <li
                        key={s.id}
                        className={cx(
                          'transition-colors',
                          selected
                            ? 'bg-amber-50/70 dark:bg-[#3b301e]/40'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40',
                        )}
                      >
                        <div className="flex items-start gap-2 px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => setSelectedSubjectId(s.id)}
                            aria-current={selected ? 'true' : undefined}
                            className="min-h-12 min-w-0 flex-1 text-left"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={cx('font-semibold', selected ? 'text-slate-950 dark:text-amber-200' : 'text-slate-900 dark:text-slate-100')}>
                                {s.nameEn}
                              </span>
                              {!s.nameHi?.trim() && <Badge tone="amber">No HI</Badge>}
                            </div>
                            {s.nameHi?.trim() && (
                              <p className="hindi truncate text-xs text-slate-600 dark:text-slate-300">{s.nameHi}</p>
                            )}
                            <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                              <span className="font-mono">{s.slug}</span> · {s.chapters.length} ch · {s.topics.length} tp · {s.questionCount} q
                            </p>
                          </button>
                          {writable && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setSubjectDialog({ initial: s })}
                              aria-label={`Edit subject ${s.nameEn}`}
                              className="min-h-12 min-w-12 px-2"
                            >
                              <Pencil size={14} aria-hidden="true" />
                            </Button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </aside>

            {/* Right Pane: Selected Subject -> Chapters -> Topics -> Subtopics */}
            <section
              aria-label="Subject chapters, topics, and subtopics"
              className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
            >
              {!selectedSubject ? (
                <div className="p-8">
                  <Empty>Select or create a subject to manage chapters, topics, and subtopics.</Empty>
                </div>
              ) : (
                <>
                  <div className="border-b border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-[#1b2a45]">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{selectedSubject.nameEn}</h2>
                          <HindiStatusPill
                            nameHi={selectedSubject.nameHi}
                            canEdit={writable}
                            label={selectedSubject.nameEn}
                            onQuickAdd={() => setSubjectDialog({ initial: selectedSubject, focusHindi: true })}
                          />
                          <Badge tone="gray">{selectedSubject.slug}</Badge>
                        </div>
                        <p className="mt-1 text-xs text-slate-600 tabular-nums dark:text-slate-300">
                          {selectedSubject.chapters.length} chapters · {selectedSubject.topics.length} topics ·{' '}
                          <strong>{selectedSubject.questionCount}</strong> questions ({selectedSubject.publishEligibleCount} publish-eligible)
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={questionFilterLink({ subjectId: selectedSubject.id })}
                          className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                        >
                          Questions <ExternalLink size={13} aria-hidden="true" />
                        </Link>
                        {writable && (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setSubjectDialog({ initial: selectedSubject })}
                            >
                              <Pencil size={14} aria-hidden="true" /> Edit Subject
                            </Button>
                            <Button
                              size="sm"
                              onClick={() =>
                                setChapterDialog({
                                  subjectId: selectedSubject.id,
                                  initial: { sortOrder: selectedSubject.chapters.length },
                                })
                              }
                            >
                              <Plus size={14} aria-hidden="true" /> Chapter
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                setTopicDialog({
                                  subjectId: selectedSubject.id,
                                  initial: { chapterId: null, sortOrder: selectedSubject.topics.length },
                                })
                              }
                            >
                              <Plus size={14} aria-hidden="true" /> Topic
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-rose-700 dark:text-rose-300"
                              onClick={() =>
                                askDelete(
                                  `Delete subject “${selectedSubject.nameEn}”?`,
                                  'Deleting a subject removes its chapters and topics unless questions or tests reference it (blocked with 409 Conflict).',
                                  `/v1/admin/taxonomy/subjects/${selectedSubject.id}`,
                                )
                              }
                              aria-label={`Delete subject ${selectedSubject.nameEn}`}
                            >
                              <Trash2 size={14} aria-hidden="true" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <div className="relative min-w-[220px] flex-1">
                        <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                        <Input
                          value={detailSearch}
                          onChange={(e) => setDetailSearch(e.target.value)}
                          placeholder="Filter chapters, topics, subtopics…"
                          aria-label="Filter chapters, topics, and subtopics"
                          className="pl-9"
                        />
                      </div>
                      <Button size="sm" variant="secondary" onClick={() => setAllChaptersExpanded(true)}>
                        Expand all
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => setAllChaptersExpanded(false)}>
                        Collapse all
                      </Button>
                    </div>
                  </div>

                  {/* Chapters list */}
                  <div className="divide-y divide-slate-200 dark:divide-slate-700">
                    {visibleChapters.length === 0 && visibleUngroupedTopics.length === 0 ? (
                      <div className="p-8">
                        <Empty>
                          No chapters or topics match the current filter in {selectedSubject.nameEn}.
                        </Empty>
                      </div>
                    ) : (
                      visibleChapters.map((ch) => {
                        const isOpen = Boolean(expandedChapters[ch.id] || detailSearch.trim() || onlyMissingHindi);
                        return (
                          <div key={ch.id} className="bg-white dark:bg-[#142039]">
                            <div className="flex flex-wrap items-center gap-2 px-4 py-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/35">
                              <button
                                type="button"
                                onClick={() => setExpandedChapters((prev) => ({ ...prev, [ch.id]: !isOpen }))}
                                aria-expanded={isOpen}
                                aria-label={`${isOpen ? 'Collapse' : 'Expand'} chapter ${ch.nameEn}`}
                                className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                {isOpen ? <ChevronDown size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}
                              </button>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-slate-600 tabular-nums dark:bg-slate-800 dark:text-slate-300">
                                    #{ch.sortOrder}
                                  </span>
                                  <span className="font-semibold text-slate-900 dark:text-slate-100">{ch.nameEn}</span>
                                  <HindiStatusPill
                                    nameHi={ch.nameHi}
                                    canEdit={writable}
                                    label={ch.nameEn}
                                    onQuickAdd={() =>
                                      setChapterDialog({ subjectId: selectedSubject.id, initial: ch, focusHindi: true })
                                    }
                                  />
                                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400">{ch.slug}</span>
                                </div>
                                {ch.description && (
                                  <p className="mt-0.5 line-clamp-1 text-xs text-slate-500 dark:text-slate-400">{ch.description}</p>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                                <Badge tone="blue">{ch.topics.length} topics</Badge>
                                <Badge tone={ch.questionCount > 0 ? 'green' : 'gray'}>{ch.questionCount} q</Badge>
                                <Link
                                  to={questionFilterLink({ subjectId: selectedSubject.id, chapterId: ch.id })}
                                  className="inline-flex min-h-12 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                                  aria-label={`View questions in chapter ${ch.nameEn}`}
                                >
                                  <ExternalLink size={13} aria-hidden="true" />
                                </Link>
                                {writable && (
                                  <>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() =>
                                        setTopicDialog({
                                          subjectId: selectedSubject.id,
                                          initial: { chapterId: ch.id, sortOrder: ch.topics.length },
                                        })
                                      }
                                      aria-label={`Add topic to ${ch.nameEn}`}
                                    >
                                      <Plus size={14} aria-hidden="true" /> Topic
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => setChapterDialog({ subjectId: selectedSubject.id, initial: ch })}
                                      aria-label={`Edit chapter ${ch.nameEn}`}
                                      className="min-h-12 min-w-12 px-2"
                                    >
                                      <Pencil size={14} aria-hidden="true" />
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() =>
                                        askDelete(
                                          `Delete chapter “${ch.nameEn}”?`,
                                          'Deleting this chapter unlinks its topics (or is blocked if questions reference it).',
                                          `/v1/admin/taxonomy/chapters/${ch.id}`,
                                        )
                                      }
                                      aria-label={`Delete chapter ${ch.nameEn}`}
                                      className="min-h-12 min-w-12 px-2 text-rose-700 dark:text-rose-300"
                                    >
                                      <Trash2 size={14} aria-hidden="true" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </div>

                            {isOpen && (
                              <div className="border-t border-slate-100 bg-slate-50/50 pl-6 sm:pl-12 dark:border-slate-800 dark:bg-[#0b1020]/40">
                                {ch.topics.length === 0 ? (
                                  <p className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                                    No topics in this chapter yet.
                                  </p>
                                ) : (
                                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {ch.topics.map((tp) => (
                                      <TopicRowItem
                                        key={tp.id}
                                        subjectId={selectedSubject.id}
                                        chapterId={ch.id}
                                        topic={tp}
                                        writable={writable}
                                        expanded={Boolean(expandedTopics[tp.id] || detailSearch.trim() || onlyMissingHindi)}
                                        onToggle={() =>
                                          setExpandedTopics((prev) => ({
                                            ...prev,
                                            [tp.id]: !(expandedTopics[tp.id] || detailSearch.trim() || onlyMissingHindi),
                                          }))
                                        }
                                        onEditTopic={(focusHindi) =>
                                          setTopicDialog({ subjectId: selectedSubject.id, initial: tp, focusHindi })
                                        }
                                        onDeleteTopic={() =>
                                          askDelete(
                                            `Delete topic “${tp.nameEn}”?`,
                                            'Deleting this topic also deletes its subtopics unless questions reference them.',
                                            `/v1/admin/taxonomy/topics/${tp.id}`,
                                          )
                                        }
                                        onAddSubtopic={() =>
                                          setSubtopicDialog({
                                            topicId: tp.id,
                                            topicName: tp.nameEn,
                                            initial: { sortOrder: tp.subtopics.length },
                                          })
                                        }
                                        onEditSubtopic={(st, focusHindi) =>
                                          setSubtopicDialog({
                                            topicId: tp.id,
                                            topicName: tp.nameEn,
                                            initial: st,
                                            focusHindi,
                                          })
                                        }
                                        onDeleteSubtopic={(st) =>
                                          askDelete(
                                            `Delete subtopic “${st.nameEn}”?`,
                                            'Blocked with 409 Conflict if questions or syllabus nodes still reference this subtopic.',
                                            `/v1/admin/taxonomy/subtopics/${st.id}`,
                                          )
                                        }
                                      />
                                    ))}
                                  </ul>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}

                    {/* Ungrouped Topics (chapterId === null) */}
                    {visibleUngroupedTopics.length > 0 && (
                      <div className="bg-amber-50/30 dark:bg-[#3b301e]/15">
                        <div className="flex items-center justify-between px-4 py-3">
                          <div className="flex items-center gap-2">
                            <Layers size={16} className="text-amber-700 dark:text-amber-300" aria-hidden="true" />
                            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                              Ungrouped Topics ({visibleUngroupedTopics.length})
                            </h3>
                            <Badge tone="amber">No Chapter Assigned</Badge>
                          </div>
                          <span className="text-xs text-slate-500 dark:text-slate-400">Edit a topic to assign a Chapter</span>
                        </div>
                        <ul className="divide-y divide-slate-100 border-t border-slate-200 pl-6 sm:pl-10 dark:divide-slate-800 dark:border-slate-700">
                          {visibleUngroupedTopics.map((tp) => (
                            <TopicRowItem
                              key={tp.id}
                              subjectId={selectedSubject.id}
                              chapterId={null}
                              topic={tp}
                              writable={writable}
                              expanded={Boolean(expandedTopics[tp.id] || detailSearch.trim() || onlyMissingHindi)}
                              onToggle={() =>
                                setExpandedTopics((prev) => ({
                                  ...prev,
                                  [tp.id]: !(expandedTopics[tp.id] || detailSearch.trim() || onlyMissingHindi),
                                }))
                              }
                              onEditTopic={(focusHindi) =>
                                setTopicDialog({ subjectId: selectedSubject.id, initial: tp, focusHindi })
                              }
                              onDeleteTopic={() =>
                                askDelete(
                                  `Delete topic “${tp.nameEn}”?`,
                                  'Deleting this topic also deletes its subtopics unless questions reference them.',
                                  `/v1/admin/taxonomy/topics/${tp.id}`,
                                )
                              }
                              onAddSubtopic={() =>
                                setSubtopicDialog({
                                  topicId: tp.id,
                                  topicName: tp.nameEn,
                                  initial: { sortOrder: tp.subtopics.length },
                                })
                              }
                              onEditSubtopic={(st, focusHindi) =>
                                setSubtopicDialog({
                                  topicId: tp.id,
                                  topicName: tp.nameEn,
                                  initial: st,
                                  focusHindi,
                                })
                              }
                              onDeleteSubtopic={(st) =>
                                askDelete(
                                  `Delete subtopic “${st.nameEn}”?`,
                                  'Blocked with 409 Conflict if questions or syllabus nodes still reference this subtopic.',
                                  `/v1/admin/taxonomy/subtopics/${st.id}`,
                                )
                              }
                            />
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </>
              )}
            </section>
          </div>
        </div>
      ) : (
        /* Tab 2: Exam Syllabus Builder */
        <div className="grid gap-5 lg:grid-cols-[310px_minmax(0,1fr)]">
          {/* Left Rail: Exams */}
          <aside
            aria-label="Exams list"
            className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]"
          >
            <div className="space-y-2 border-b border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-[#1b2a45]">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  Exams ({filteredExams.length})
                </h2>
                {writable && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      setExamDialog({
                        initial: {
                          category: 'COMPETITIVE',
                          color: '#F59E0B',
                          icon: 'book',
                          active: true,
                          sortOrder: exams.length,
                        },
                      })
                    }
                  >
                    <Plus size={14} aria-hidden="true" /> Add
                  </Button>
                )}
              </div>
              <div className="relative">
                <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <Input
                  value={examSearch}
                  onChange={(e) => setExamSearch(e.target.value)}
                  placeholder="Filter exams…"
                  aria-label="Filter exams"
                  className="pl-9"
                />
              </div>
              <Select
                aria-label="Filter exams by category"
                value={examCategoryFilter}
                onChange={(e) => setExamCategoryFilter(e.target.value as 'ALL' | 'COMPETITIVE' | 'SCHOOL')}
              >
                <option value="ALL">All categories</option>
                <option value="COMPETITIVE">Competitive exams</option>
                <option value="SCHOOL">School / classes</option>
              </Select>
            </div>

            {filteredExams.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-600 dark:text-slate-300">No exams match this filter.</div>
            ) : (
              <ul className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-700/70">
                {filteredExams.map((e) => {
                  const selected = e.id === selectedExamId;
                  return (
                    <li
                      key={e.id}
                      className={cx(
                        'transition-colors',
                        selected
                          ? 'bg-amber-50/70 dark:bg-[#3b301e]/40'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40',
                      )}
                    >
                      <div className="flex items-start gap-2.5 px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => setSelectedExamId(e.id)}
                          aria-current={selected ? 'true' : undefined}
                          className="flex min-h-12 min-w-0 flex-1 items-start gap-2.5 text-left"
                        >
                          <span
                            className="mt-1 h-4 w-4 shrink-0 rounded"
                            style={{ backgroundColor: e.color }}
                            aria-hidden="true"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-slate-900 dark:text-slate-100">{e.nameEn}</span>
                              {!e.active && <Badge tone="gray">Hidden</Badge>}
                              {!e.nameHi?.trim() && <Badge tone="amber">No HI</Badge>}
                            </div>
                            {e.nameHi?.trim() && (
                              <p className="hindi truncate text-xs text-slate-600 dark:text-slate-300">{e.nameHi}</p>
                            )}
                            <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                              <span className="font-mono">{e.slug}</span> · {e.examSubjects.length} subj · {e.questionCount} q
                            </p>
                          </div>
                        </button>
                        {writable && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setExamDialog({ initial: e })}
                            aria-label={`Edit exam ${e.nameEn}`}
                            className="min-h-12 min-w-12 px-2"
                          >
                            <Pencil size={14} aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>

          {/* Right Pane: Selected Exam -> ExamSubject Mappings + ExamSyllabusNode Hierarchy */}
          <div className="min-w-0 space-y-5">
            {!selectedExam ? (
              <div className="rounded-xl border border-slate-200 bg-white p-8 dark:border-slate-700 dark:bg-[#142039]">
                <Empty>Select or create an exam to configure its subject mappings and syllabus tree.</Empty>
              </div>
            ) : (
              <>
                {/* Exam Overview Bar */}
                <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#142039]">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <span
                        className="mt-1 h-8 w-8 shrink-0 rounded-lg border border-slate-200 dark:border-slate-600"
                        style={{ backgroundColor: selectedExam.color }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{selectedExam.nameEn}</h2>
                          <HindiStatusPill
                            nameHi={selectedExam.nameHi}
                            canEdit={writable}
                            label={selectedExam.nameEn}
                            onQuickAdd={() => setExamDialog({ initial: selectedExam, focusHindi: true })}
                          />
                          <Badge tone={selectedExam.category === 'SCHOOL' ? 'blue' : 'amber'}>{selectedExam.category}</Badge>
                          <Badge tone={selectedExam.active ? 'green' : 'gray'}>{selectedExam.active ? 'Active' : 'Hidden'}</Badge>
                        </div>
                        <p className="mt-1 text-xs text-slate-600 tabular-nums dark:text-slate-300">
                          Slug: <span className="font-mono">{selectedExam.slug}</span> · Order: {selectedExam.sortOrder} ·{' '}
                          <strong>{selectedExam.questionCount}</strong> questions ({selectedExam.publishEligibleCount} publish-eligible)
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={questionFilterLink({ examId: selectedExam.id })}
                        className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                      >
                        Exam Questions <ExternalLink size={13} aria-hidden="true" />
                      </Link>
                      {writable && (
                        <Button size="sm" variant="secondary" onClick={() => setExamDialog({ initial: selectedExam })}>
                          <Pencil size={14} aria-hidden="true" /> Edit Exam
                        </Button>
                      )}
                    </div>
                  </div>
                </section>

                {/* ExamSubject Mappings */}
                <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-[#1b2a45]">
                    <div>
                      <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                        <BookOpen size={16} aria-hidden="true" />
                        Mapped Subjects ({examSubjectsQuery.data?.length ?? selectedExam.examSubjects.length})
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Links canonical subjects to {selectedExam.nameEn} with optional exam-specific display names.
                      </p>
                    </div>
                    {writable && (
                      <Button
                        size="sm"
                        onClick={() =>
                          setExamSubjectDialog({
                            examId: selectedExam.id,
                            initial: {
                              examId: selectedExam.id,
                              sortOrder: (examSubjectsQuery.data?.length ?? 0),
                              active: true,
                            },
                          })
                        }
                      >
                        <Plus size={14} aria-hidden="true" /> Map Subject
                      </Button>
                    )}
                  </div>

                  {examSubjectsQuery.error || examSubjectsQuery.isLoading ? (
                    <div className="p-4">
                      <QueryNotice
                        error={examSubjectsQuery.error}
                        onRetry={() => void examSubjectsQuery.refetch()}
                        loadingLabel="Loading exam subject mappings…"
                      />
                    </div>
                  ) : !examSubjectsQuery.data?.length ? (
                    <div className="p-6">
                      <Empty>No subjects mapped to {selectedExam.nameEn} yet.</Empty>
                    </div>
                  ) : (
                    <div
                      className="data-table-scroll w-full min-w-0 overflow-x-auto overscroll-x-contain"
                      role="region"
                      tabIndex={0}
                      aria-label={`Exam subjects for ${selectedExam.nameEn}`}
                    >
                      <table className="min-w-max w-full text-left text-sm tabular-nums">
                        <caption className="sr-only">Subject mappings for {selectedExam.nameEn}</caption>
                        <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                          <tr>
                            <th scope="col" className="px-4 py-2.5">Canonical Subject</th>
                            <th scope="col" className="px-4 py-2.5">Exam Display Override (EN / HI)</th>
                            <th scope="col" className="px-4 py-2.5">Order</th>
                            <th scope="col" className="px-4 py-2.5">Status</th>
                            <th scope="col" className="px-4 py-2.5">Questions</th>
                            {writable && <th scope="col" className="px-4 py-2.5 text-right">Actions</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                          {examSubjectsQuery.data.map((es) => {
                            const subjCount = canonicalCountLookups.subMap.get(es.subjectId) ?? 0;
                            return (
                              <tr key={es.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/35">
                                <td className="px-4 py-2.5">
                                  <div className="font-semibold text-slate-900 dark:text-slate-100">{es.subject.nameEn}</div>
                                  <div className="text-xs text-slate-500 dark:text-slate-400">
                                    <span className="font-mono">{es.subject.slug}</span>
                                    {es.subject.nameHi && <span className="hindi ml-2">{es.subject.nameHi}</span>}
                                  </div>
                                </td>
                                <td className="px-4 py-2.5">
                                  {es.displayNameEn || es.displayNameHi ? (
                                    <div>
                                      <span className="font-medium">{es.displayNameEn ?? '—'}</span>
                                      {es.displayNameHi && <span className="hindi ml-2 text-xs text-slate-500 dark:text-slate-300">{es.displayNameHi}</span>}
                                    </div>
                                  ) : (
                                    <span className="text-xs text-slate-500 dark:text-slate-400">Uses canonical name</span>
                                  )}
                                </td>
                                <td className="px-4 py-2.5 font-mono text-xs">{es.sortOrder}</td>
                                <td className="px-4 py-2.5">
                                  <Badge tone={es.active ? 'green' : 'gray'}>{es.active ? 'Active' : 'Inactive'}</Badge>
                                </td>
                                <td className="px-4 py-2.5">
                                  <Link
                                    to={questionFilterLink({ examId: selectedExam.id, subjectId: es.subjectId })}
                                    className="inline-flex items-center gap-1 font-semibold text-slate-800 underline decoration-slate-300 hover:text-amber-700 dark:text-slate-200"
                                  >
                                    {subjCount} <ExternalLink size={12} aria-hidden="true" />
                                  </Link>
                                </td>
                                {writable && (
                                  <td className="px-4 py-2.5 text-right">
                                    <div className="inline-flex gap-1">
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() => setExamSubjectDialog({ examId: selectedExam.id, initial: es })}
                                        aria-label={`Edit subject mapping ${es.subject.nameEn}`}
                                        className="min-h-12 min-w-12 px-2"
                                      >
                                        <Pencil size={14} aria-hidden="true" />
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() =>
                                          askDelete(
                                            `Unmap “${es.subject.nameEn}” from ${selectedExam.nameEn}?`,
                                            'Removes this ExamSubject mapping. Canonical questions and chapters remain intact.',
                                            `/v1/admin/taxonomy/exam-subjects/${es.id}`,
                                          )
                                        }
                                        aria-label={`Unmap subject ${es.subject.nameEn}`}
                                        className="min-h-12 min-w-12 px-2 text-rose-700 dark:text-rose-300"
                                      >
                                        <Trash2 size={14} aria-hidden="true" />
                                      </Button>
                                    </div>
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {/* ExamSyllabusNode Hierarchy */}
                <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#142039]">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-[#1b2a45]">
                    <div>
                      <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                        <FolderTree size={16} aria-hidden="true" />
                        Syllabus Tree ({syllabusNodesQuery.data?.length ?? 0} nodes)
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {selectedExam.active && liveExamSyllabusQuery.data
                          ? 'Counts show live exam-scoped published questions where available, falling back to canonical counts.'
                          : 'Counts reflect canonical question totals for linked nodes (exam is hidden or syllabus counts unavailable).'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Toggle
                        checked={includeInactiveNodes}
                        onChange={setIncludeInactiveNodes}
                        label="Show inactive"
                        ariaLabel="Include inactive syllabus nodes"
                      />
                      <Button size="sm" variant="secondary" onClick={() => setCollapsedSyllabusNodes({})}>
                        Expand all
                      </Button>
                      {writable && (
                        <Button
                          size="sm"
                          onClick={() =>
                            setSyllabusNodeDialog({
                              examId: selectedExam.id,
                              initial: {
                                examId: selectedExam.id,
                                nodeType: 'SUBJECT',
                                parentId: null,
                                sortOrder: syllabusTree.length,
                                active: true,
                              },
                            })
                          }
                        >
                          <Plus size={14} aria-hidden="true" /> Root Node
                        </Button>
                      )}
                    </div>
                  </div>

                  {syllabusNodesQuery.error || syllabusNodesQuery.isLoading ? (
                    <div className="p-4">
                      <QueryNotice
                        error={syllabusNodesQuery.error}
                        onRetry={() => void syllabusNodesQuery.refetch()}
                        loadingLabel="Loading exam syllabus tree…"
                      />
                    </div>
                  ) : flatVisibleSyllabusNodes.length === 0 ? (
                    <div className="p-6">
                      <Empty>No syllabus nodes configured for {selectedExam.nameEn} yet.</Empty>
                    </div>
                  ) : (
                    <div
                      className="data-table-scroll w-full min-w-0 overflow-x-auto overscroll-x-contain"
                      role="region"
                      tabIndex={0}
                      aria-label={`Syllabus nodes for ${selectedExam.nameEn}`}
                    >
                      <table className="min-w-max w-full text-left text-sm tabular-nums">
                        <caption className="sr-only">Exam syllabus node hierarchy for {selectedExam.nameEn}</caption>
                        <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                          <tr>
                            <th scope="col" className="px-4 py-2.5">Node Hierarchy & Titles</th>
                            <th scope="col" className="px-4 py-2.5">Code / Weightage</th>
                            <th scope="col" className="px-4 py-2.5">Canonical Link</th>
                            <th scope="col" className="px-4 py-2.5">Questions</th>
                            <th scope="col" className="px-4 py-2.5">Order / State</th>
                            {writable && <th scope="col" className="px-4 py-2.5 text-right">Actions</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                          {flatVisibleSyllabusNodes.map((node) => {
                            const hasChildren = node.children.length > 0;
                            const isCollapsed = Boolean(collapsedSyllabusNodes[node.id]);
                            const qHref = questionFilterLink({
                              examId: selectedExam.id,
                              subjectId: node.subjectId,
                              chapterId: node.chapterId,
                              topicId: node.topicId,
                              subtopicId: node.subtopicId,
                            });
                            return (
                              <tr key={node.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/35">
                                <td className="px-4 py-2.5">
                                  <div
                                    className="flex items-start gap-1.5"
                                    style={{ paddingLeft: `${Math.min(node.depth, 4) * 20}px` }}
                                  >
                                    {hasChildren ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setCollapsedSyllabusNodes((prev) => ({ ...prev, [node.id]: !isCollapsed }))
                                        }
                                        aria-expanded={!isCollapsed}
                                        aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} ${node.titleEn}`}
                                        className="inline-flex min-h-12 min-w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                                      >
                                        {isCollapsed ? <ChevronRight size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
                                      </button>
                                    ) : (
                                      <span className="inline-block w-10 shrink-0" aria-hidden="true" />
                                    )}
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <Badge tone={NODE_TYPE_TONE[node.nodeType]}>{node.nodeType}</Badge>
                                        <span className="font-semibold text-slate-900 dark:text-slate-100">{node.titleEn}</span>
                                      </div>
                                      <div className="mt-0.5">
                                        <HindiStatusPill
                                          nameHi={node.titleHi}
                                          canEdit={writable}
                                          label={node.titleEn}
                                          onQuickAdd={() =>
                                            setSyllabusNodeDialog({
                                              examId: selectedExam.id,
                                              initial: node,
                                              focusHindi: true,
                                            })
                                          }
                                        />
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td className="px-4 py-2.5 text-xs">
                                  <div className="flex flex-col gap-1">
                                    {node.officialCode ? (
                                      <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{node.officialCode}</span>
                                    ) : (
                                      <span className="text-slate-400">—</span>
                                    )}
                                    {node.weightagePercent != null && (
                                      <span className="text-slate-600 dark:text-slate-300">{node.weightagePercent}% wt</span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                                  {[node.subject?.nameEn, node.chapter?.nameEn, node.topic?.nameEn, node.subtopic?.nameEn]
                                    .filter(Boolean)
                                    .join(' › ') || <span className="text-slate-400">Unlinked</span>}
                                </td>
                                <td className="px-4 py-2.5">
                                  <Link
                                    to={qHref}
                                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold text-slate-800 underline decoration-slate-300 hover:text-amber-700 dark:text-slate-200"
                                    title={node.hasLiveExamCount ? 'Live approved exam count' : 'Canonical question count'}
                                  >
                                    {node.derivedQuestionCount}
                                    <ExternalLink size={12} aria-hidden="true" />
                                  </Link>
                                </td>
                                <td className="px-4 py-2.5 text-xs">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-mono">#{node.sortOrder}</span>
                                    {!node.active && <Badge tone="gray">Inactive</Badge>}
                                  </div>
                                </td>
                                {writable && (
                                  <td className="px-4 py-2.5 text-right">
                                    <div className="inline-flex gap-1">
                                      {node.nodeType !== 'SUBTOPIC' && (
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          onClick={() =>
                                            setSyllabusNodeDialog({
                                              examId: selectedExam.id,
                                              initial: {
                                                examId: selectedExam.id,
                                                parentId: node.id,
                                                nodeType: nextChildNodeType(node.nodeType),
                                                subjectId: node.subjectId,
                                                chapterId: node.chapterId,
                                                topicId: node.topicId,
                                                sortOrder: node.children.length,
                                                active: true,
                                              },
                                            })
                                          }
                                          aria-label={`Add child node under ${node.titleEn}`}
                                        >
                                          <Plus size={14} aria-hidden="true" /> Child
                                        </Button>
                                      )}
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() => setSyllabusNodeDialog({ examId: selectedExam.id, initial: node })}
                                        aria-label={`Edit syllabus node ${node.titleEn}`}
                                        className="min-h-12 min-w-12 px-2"
                                      >
                                        <Pencil size={14} aria-hidden="true" />
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() =>
                                          askDelete(
                                            `Delete syllabus node “${node.titleEn}”?`,
                                            'Deletes this ExamSyllabusNode. Child nodes become root nodes unless reassigned or deleted.',
                                            `/v1/admin/taxonomy/syllabus-nodes/${node.id}`,
                                          )
                                        }
                                        aria-label={`Delete syllabus node ${node.titleEn}`}
                                        className="min-h-12 min-w-12 px-2 text-rose-700 dark:text-rose-300"
                                      >
                                        <Trash2 size={14} aria-hidden="true" />
                                      </Button>
                                    </div>
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        </div>
      )}

      {/* Dialogs */}
      {subjectDialog && (
        <SubjectDialog
          initial={subjectDialog.initial}
          focusHindi={subjectDialog.focusHindi}
          onClose={() => setSubjectDialog(null)}
          onSaved={async (savedId) => {
            setActionError(null);
            await invalidateAllTaxonomy();
            if (savedId) setSelectedSubjectId(savedId);
          }}
        />
      )}

      {chapterDialog && (
        <ChapterDialog
          subjectId={chapterDialog.subjectId}
          initial={chapterDialog.initial}
          focusHindi={chapterDialog.focusHindi}
          onClose={() => setChapterDialog(null)}
          onSaved={async () => {
            setActionError(null);
            await invalidateAllTaxonomy();
          }}
        />
      )}

      {topicDialog && (
        <TopicDialog
          subjectId={topicDialog.subjectId}
          chapters={subjects.find((s) => s.id === topicDialog.subjectId)?.chapters ?? []}
          initial={topicDialog.initial}
          focusHindi={topicDialog.focusHindi}
          onClose={() => setTopicDialog(null)}
          onSaved={async () => {
            setActionError(null);
            await invalidateAllTaxonomy();
          }}
        />
      )}

      {subtopicDialog && (
        <SubtopicDialog
          topicId={subtopicDialog.topicId}
          topicName={subtopicDialog.topicName}
          initial={subtopicDialog.initial}
          focusHindi={subtopicDialog.focusHindi}
          onClose={() => setSubtopicDialog(null)}
          onSaved={async () => {
            setActionError(null);
            await invalidateAllTaxonomy();
          }}
        />
      )}

      {examDialog && (
        <ExamDialog
          initial={examDialog.initial}
          focusHindi={examDialog.focusHindi}
          onClose={() => setExamDialog(null)}
          onSaved={async (savedId) => {
            setActionError(null);
            await invalidateAllTaxonomy();
            if (savedId) setSelectedExamId(savedId);
          }}
        />
      )}

      {examSubjectDialog && selectedExam && (
        <ExamSubjectDialog
          exam={selectedExam}
          subjects={subjects}
          existingSubjectIds={new Set((examSubjectsQuery.data ?? selectedExam.examSubjects).map((x) => x.subjectId))}
          initial={examSubjectDialog.initial}
          onClose={() => setExamSubjectDialog(null)}
          onSaved={async () => {
            setActionError(null);
            await invalidateAllTaxonomy();
          }}
        />
      )}

      {syllabusNodeDialog && selectedExam && (
        <SyllabusNodeDialog
          exam={selectedExam}
          subjects={subjects}
          allNodes={syllabusNodesQuery.data ?? []}
          initial={syllabusNodeDialog.initial}
          focusHindi={syllabusNodeDialog.focusHindi}
          onClose={() => setSyllabusNodeDialog(null)}
          onSaved={async () => {
            setActionError(null);
            await invalidateAllTaxonomy();
          }}
        />
      )}

      <NativeDialog
        open={Boolean(confirmState)}
        busy={confirmBusy}
        onClose={() => {
          if (!confirmBusy) {
            setConfirmState(null);
            setConfirmError(null);
          }
        }}
        title={confirmState?.title ?? 'Confirm action'}
      >
        {confirmState && (
          <div className="space-y-4">
            <p className="text-sm text-slate-700 dark:text-slate-200">{confirmState.message}</p>
            <ErrorBox error={confirmError} />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                autoFocus
                disabled={confirmBusy}
                onClick={() => {
                  setConfirmState(null);
                  setConfirmError(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={confirmBusy}
                onClick={async () => {
                  setConfirmBusy(true);
                  setConfirmError(null);
                  try {
                    await confirmState.onConfirm();
                    setConfirmState(null);
                  } catch (err) {
                    setConfirmError(err);
                    setActionError(err);
                  } finally {
                    setConfirmBusy(false);
                  }
                }}
              >
                {confirmBusy ? 'Deleting…' : confirmState.confirmLabel}
              </Button>
            </div>
          </div>
        )}
      </NativeDialog>
    </>
  );
}

function TopicRowItem({
  subjectId,
  chapterId,
  topic,
  writable,
  expanded,
  onToggle,
  onEditTopic,
  onDeleteTopic,
  onAddSubtopic,
  onEditSubtopic,
  onDeleteSubtopic,
}: {
  subjectId: string;
  chapterId: string | null;
  topic: AdminTopicNode;
  writable: boolean;
  expanded: boolean;
  onToggle: () => void;
  onEditTopic: (focusHindi?: boolean) => void;
  onDeleteTopic: () => void;
  onAddSubtopic: () => void;
  onEditSubtopic: (subtopic: AdminSubtopicNode, focusHindi?: boolean) => void;
  onDeleteSubtopic: (subtopic: AdminSubtopicNode) => void;
}) {
  const isReviewBucket = topic.slug === 'unclassified-review';
  return (
    <li className="py-2 pr-4">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-label={`${expanded ? 'Collapse' : 'Expand'} topic ${topic.nameEn}`}
          className="inline-flex min-h-12 min-w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          {expanded ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-slate-900 dark:text-slate-100">{topic.nameEn}</span>
            <HindiStatusPill
              nameHi={topic.nameHi}
              canEdit={writable}
              label={topic.nameEn}
              onQuickAdd={() => onEditTopic(true)}
            />
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">{topic.slug}</span>
            {isReviewBucket && <Badge tone="amber">Review Bucket</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          <Badge tone="gray">{topic.subtopics.length} sub</Badge>
          <Badge tone={topic.questionCount > 0 ? 'green' : 'gray'}>{topic.questionCount} q</Badge>
          <Link
            to={questionFilterLink({ subjectId, chapterId, topicId: topic.id })}
            className="inline-flex min-h-12 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            aria-label={`View questions in topic ${topic.nameEn}`}
          >
            <ExternalLink size={13} aria-hidden="true" />
          </Link>
          {writable && (
            <>
              <Button size="sm" variant="ghost" onClick={onAddSubtopic} aria-label={`Add subtopic in ${topic.nameEn}`}>
                <Plus size={13} aria-hidden="true" /> Subtopic
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onEditTopic(false)}
                aria-label={`Edit topic ${topic.nameEn}`}
                className="min-h-12 min-w-12 px-2"
              >
                <Pencil size={13} aria-hidden="true" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={onDeleteTopic}
                aria-label={`Delete topic ${topic.nameEn}`}
                className="min-h-12 min-w-12 px-2 text-rose-700 dark:text-rose-300"
              >
                <Trash2 size={13} aria-hidden="true" />
              </Button>
            </>
          )}
        </div>
      </div>

      {expanded && (
        <div className="mt-1 ml-10 border-l border-slate-200 pl-3 dark:border-slate-700">
          {topic.subtopics.length === 0 ? (
            <p className="py-1.5 text-xs text-slate-500 dark:text-slate-400">No subtopics yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {topic.subtopics.map((st) => (
                <li key={st.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-slate-800 dark:text-slate-200">{st.nameEn}</span>
                    <HindiStatusPill
                      nameHi={st.nameHi}
                      canEdit={writable}
                      label={st.nameEn}
                      onQuickAdd={() => onEditSubtopic(st, true)}
                    />
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400">{st.slug}</span>
                  </div>
                  <div className="flex items-center gap-1.5 tabular-nums">
                    <span className="text-xs text-slate-600 dark:text-slate-300">{st.questionCount} q</span>
                    <Link
                      to={questionFilterLink({ subjectId, chapterId, topicId: topic.id, subtopicId: st.id })}
                      className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-lg px-2 text-xs text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                      aria-label={`View questions in subtopic ${st.nameEn}`}
                    >
                      <ExternalLink size={12} aria-hidden="true" />
                    </Link>
                    {writable && (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onEditSubtopic(st, false)}
                          aria-label={`Edit subtopic ${st.nameEn}`}
                          className="min-h-12 min-w-12 px-2"
                        >
                          <Pencil size={12} aria-hidden="true" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onDeleteSubtopic(st)}
                          aria-label={`Delete subtopic ${st.nameEn}`}
                          className="min-h-12 min-w-12 px-2 text-rose-700 dark:text-rose-300"
                        >
                          <Trash2 size={12} aria-hidden="true" />
                        </Button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

function SubjectDialog({
  initial,
  focusHindi,
  onClose,
  onSaved,
}: {
  initial: Partial<AdminSubjectNode>;
  focusHindi?: boolean;
  onClose: () => void;
  onSaved: (id?: string) => Promise<void>;
}) {
  const [nameEn, setNameEn] = useState(initial.nameEn ?? '');
  const [nameHi, setNameHi] = useState(initial.nameHi ?? '');
  const [slug, setSlug] = useState(initial.slug ?? '');
  const [slugEdited, setSlugEdited] = useState(Boolean(initial.id));
  const valid = nameEn.trim().length >= 1 && /^[a-z0-9-]+$/.test(slug.trim()) && slug.trim().length <= 40;

  const save = useMutation({
    mutationFn: () =>
      api<{ id: string }>(initial.id ? `/v1/admin/taxonomy/subjects/${initial.id}` : '/v1/admin/taxonomy/subjects', {
        method: initial.id ? 'PUT' : 'POST',
        json: {
          slug: slug.trim().toLowerCase(),
          nameEn: nameEn.trim(),
          nameHi: nameHi.trim() || null,
        },
      }),
    onSuccess: async (res) => {
      await onSaved(res.id);
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid && !save.isPending) save.mutate();
  };

  return (
    <NativeDialog open onClose={onClose} title={initial.id ? `Edit Subject: ${initial.nameEn}` : 'New Subject'}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name (English)">
            <Input
              autoFocus={!focusHindi}
              maxLength={80}
              value={nameEn}
              onChange={(e) => {
                const v = e.target.value;
                setNameEn(v);
                if (!slugEdited) setSlug(slugify(v, 40));
              }}
              required
            />
          </Field>
          <Field label="नाम (Hindi)">
            <Input
              autoFocus={Boolean(focusHindi)}
              maxLength={80}
              className="hindi"
              value={nameHi}
              onChange={(e) => setNameHi(e.target.value)}
            />
          </Field>
          <Field label="Slug" hint="Lowercase a-z, 0-9, hyphens (max 40)" className="sm:col-span-2">
            <Input
              maxLength={40}
              pattern="[a-z0-9-]+"
              value={slug}
              onChange={(e) => {
                setSlugEdited(true);
                setSlug(e.target.value.toLowerCase());
              }}
              required
            />
          </Field>
        </div>
        <ErrorBox error={save.error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={save.isPending} onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!valid || save.isPending}>{save.isPending ? 'Saving…' : 'Save Subject'}</Button>
        </div>
      </form>
    </NativeDialog>
  );
}

function ChapterDialog({
  subjectId,
  initial,
  focusHindi,
  onClose,
  onSaved,
}: {
  subjectId: string;
  initial: Partial<AdminChapterNode>;
  focusHindi?: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [nameEn, setNameEn] = useState(initial.nameEn ?? '');
  const [nameHi, setNameHi] = useState(initial.nameHi ?? '');
  const [slug, setSlug] = useState(initial.slug ?? '');
  const [description, setDescription] = useState(initial.description ?? '');
  const [sortOrder, setSortOrder] = useState(initial.sortOrder ?? 0);
  const [slugEdited, setSlugEdited] = useState(Boolean(initial.id));
  const valid = nameEn.trim().length >= 1 && /^[a-z0-9-]+$/.test(slug.trim()) && slug.trim().length <= 80;

  const save = useMutation({
    mutationFn: () =>
      api(initial.id ? `/v1/admin/taxonomy/chapters/${initial.id}` : '/v1/admin/taxonomy/chapters', {
        method: initial.id ? 'PUT' : 'POST',
        json: {
          subjectId,
          slug: slug.trim().toLowerCase(),
          nameEn: nameEn.trim(),
          nameHi: nameHi.trim() || null,
          description: description.trim() || null,
          sortOrder: Math.trunc(sortOrder),
        },
      }),
    onSuccess: async () => {
      await onSaved();
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid && !save.isPending) save.mutate();
  };

  return (
    <NativeDialog open onClose={onClose} title={initial.id ? `Edit Chapter: ${initial.nameEn}` : 'New Chapter'}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name (English)">
            <Input
              autoFocus={!focusHindi}
              maxLength={120}
              value={nameEn}
              onChange={(e) => {
                const v = e.target.value;
                setNameEn(v);
                if (!slugEdited) setSlug(slugify(v, 80));
              }}
              required
            />
          </Field>
          <Field label="नाम (Hindi)">
            <Input
              autoFocus={Boolean(focusHindi)}
              maxLength={120}
              className="hindi"
              value={nameHi}
              onChange={(e) => setNameHi(e.target.value)}
            />
          </Field>
          <Field label="Slug" hint="Lowercase a-z, 0-9, hyphens (max 80)">
            <Input
              maxLength={80}
              pattern="[a-z0-9-]+"
              value={slug}
              onChange={(e) => {
                setSlugEdited(true);
                setSlug(e.target.value.toLowerCase());
              }}
              required
            />
          </Field>
          <Field label="Sort order">
            <DraftNumberInput integer value={sortOrder} onCommit={setSortOrder} />
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <Input maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
        </div>
        <ErrorBox error={save.error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={save.isPending} onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!valid || save.isPending}>{save.isPending ? 'Saving…' : 'Save Chapter'}</Button>
        </div>
      </form>
    </NativeDialog>
  );
}

function TopicDialog({
  subjectId,
  chapters,
  initial,
  focusHindi,
  onClose,
  onSaved,
}: {
  subjectId: string;
  chapters: AdminChapterNode[];
  initial: Partial<AdminTopicNode>;
  focusHindi?: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [chapterId, setChapterId] = useState(initial.chapterId ?? '');
  const [nameEn, setNameEn] = useState(initial.nameEn ?? '');
  const [nameHi, setNameHi] = useState(initial.nameHi ?? '');
  const [slug, setSlug] = useState(initial.slug ?? '');
  const [sortOrder, setSortOrder] = useState(initial.sortOrder ?? 0);
  const [slugEdited, setSlugEdited] = useState(Boolean(initial.id));
  const valid = nameEn.trim().length >= 1 && /^[a-z0-9-]+$/.test(slug.trim()) && slug.trim().length <= 40;

  const save = useMutation({
    mutationFn: () =>
      api(initial.id ? `/v1/admin/taxonomy/topics/${initial.id}` : '/v1/admin/taxonomy/topics', {
        method: initial.id ? 'PUT' : 'POST',
        json: {
          subjectId,
          chapterId: chapterId || null,
          slug: slug.trim().toLowerCase(),
          nameEn: nameEn.trim(),
          nameHi: nameHi.trim() || null,
          sortOrder: Math.trunc(sortOrder),
        },
      }),
    onSuccess: async () => {
      await onSaved();
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid && !save.isPending) save.mutate();
  };

  return (
    <NativeDialog open onClose={onClose} title={initial.id ? `Edit Topic: ${initial.nameEn}` : 'New Topic'}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Parent Chapter" className="sm:col-span-2">
            <Select value={chapterId} onChange={(e) => setChapterId(e.target.value)}>
              <option value="">Ungrouped (no chapter)</option>
              {chapters.map((c) => (
                <option key={c.id} value={c.id}>{c.nameEn}</option>
              ))}
            </Select>
          </Field>
          <Field label="Name (English)">
            <Input
              autoFocus={!focusHindi}
              maxLength={80}
              value={nameEn}
              onChange={(e) => {
                const v = e.target.value;
                setNameEn(v);
                if (!slugEdited) setSlug(slugify(v, 40));
              }}
              required
            />
          </Field>
          <Field label="नाम (Hindi)">
            <Input
              autoFocus={Boolean(focusHindi)}
              maxLength={80}
              className="hindi"
              value={nameHi}
              onChange={(e) => setNameHi(e.target.value)}
            />
          </Field>
          <Field label="Slug" hint="Lowercase a-z, 0-9, hyphens (max 40)">
            <Input
              maxLength={40}
              pattern="[a-z0-9-]+"
              value={slug}
              onChange={(e) => {
                setSlugEdited(true);
                setSlug(e.target.value.toLowerCase());
              }}
              required
            />
          </Field>
          <Field label="Sort order">
            <DraftNumberInput integer value={sortOrder} onCommit={setSortOrder} />
          </Field>
        </div>
        <ErrorBox error={save.error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={save.isPending} onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!valid || save.isPending}>{save.isPending ? 'Saving…' : 'Save Topic'}</Button>
        </div>
      </form>
    </NativeDialog>
  );
}

function SubtopicDialog({
  topicId,
  topicName,
  initial,
  focusHindi,
  onClose,
  onSaved,
}: {
  topicId: string;
  topicName: string;
  initial: Partial<AdminSubtopicNode>;
  focusHindi?: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [nameEn, setNameEn] = useState(initial.nameEn ?? '');
  const [nameHi, setNameHi] = useState(initial.nameHi ?? '');
  const [slug, setSlug] = useState(initial.slug ?? '');
  const [sortOrder, setSortOrder] = useState(initial.sortOrder ?? 0);
  const [slugEdited, setSlugEdited] = useState(Boolean(initial.id));
  const valid = nameEn.trim().length >= 1 && /^[a-z0-9-]+$/.test(slug.trim()) && slug.trim().length <= 80;

  const save = useMutation({
    mutationFn: () =>
      api(initial.id ? `/v1/admin/taxonomy/subtopics/${initial.id}` : '/v1/admin/taxonomy/subtopics', {
        method: initial.id ? 'PUT' : 'POST',
        json: {
          topicId,
          slug: slug.trim().toLowerCase(),
          nameEn: nameEn.trim(),
          nameHi: nameHi.trim() || null,
          sortOrder: Math.trunc(sortOrder),
        },
      }),
    onSuccess: async () => {
      await onSaved();
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid && !save.isPending) save.mutate();
  };

  return (
    <NativeDialog open onClose={onClose} title={initial.id ? `Edit Subtopic: ${initial.nameEn}` : `New Subtopic in ${topicName}`}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name (English)">
            <Input
              autoFocus={!focusHindi}
              maxLength={120}
              value={nameEn}
              onChange={(e) => {
                const v = e.target.value;
                setNameEn(v);
                if (!slugEdited) setSlug(slugify(v, 80));
              }}
              required
            />
          </Field>
          <Field label="नाम (Hindi)">
            <Input
              autoFocus={Boolean(focusHindi)}
              maxLength={120}
              className="hindi"
              value={nameHi}
              onChange={(e) => setNameHi(e.target.value)}
            />
          </Field>
          <Field label="Slug" hint="Lowercase a-z, 0-9, hyphens (max 80)">
            <Input
              maxLength={80}
              pattern="[a-z0-9-]+"
              value={slug}
              onChange={(e) => {
                setSlugEdited(true);
                setSlug(e.target.value.toLowerCase());
              }}
              required
            />
          </Field>
          <Field label="Sort order">
            <DraftNumberInput integer value={sortOrder} onCommit={setSortOrder} />
          </Field>
        </div>
        <ErrorBox error={save.error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={save.isPending} onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!valid || save.isPending}>{save.isPending ? 'Saving…' : 'Save Subtopic'}</Button>
        </div>
      </form>
    </NativeDialog>
  );
}

function ExamDialog({
  initial,
  focusHindi,
  onClose,
  onSaved,
}: {
  initial: Partial<AdminExamNode>;
  focusHindi?: boolean;
  onClose: () => void;
  onSaved: (id?: string) => Promise<void>;
}) {
  const [f, setF] = useState({
    slug: initial.slug ?? '',
    nameEn: initial.nameEn ?? '',
    nameHi: initial.nameHi ?? '',
    category: initial.category ?? ('COMPETITIVE' as 'COMPETITIVE' | 'SCHOOL'),
    icon: initial.icon ?? 'book',
    color: initial.color ?? '#F59E0B',
    sortOrder: initial.sortOrder ?? 0,
    active: initial.active ?? true,
  });
  const [slugEdited, setSlugEdited] = useState(Boolean(initial.id));
  const valid = f.nameEn.trim().length >= 1 && /^[a-z0-9-]+$/.test(f.slug.trim()) && f.slug.trim().length <= 40;

  const save = useMutation({
    mutationFn: () =>
      api<{ id: string }>(initial.id ? `/v1/admin/taxonomy/exams/${initial.id}` : '/v1/admin/taxonomy/exams', {
        method: initial.id ? 'PUT' : 'POST',
        json: {
          slug: f.slug.trim().toLowerCase(),
          nameEn: f.nameEn.trim(),
          nameHi: f.nameHi.trim() || null,
          category: f.category,
          icon: f.icon.trim() || 'book',
          color: f.color,
          sortOrder: Math.trunc(Number(f.sortOrder) || 0),
          active: f.active,
        },
      }),
    onSuccess: async (res) => {
      await onSaved(res.id);
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid && !save.isPending) save.mutate();
  };

  return (
    <NativeDialog open onClose={onClose} title={initial.id ? `Edit Exam: ${initial.nameEn}` : 'New Exam'}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name (English)">
            <Input
              autoFocus={!focusHindi}
              maxLength={80}
              value={f.nameEn}
              onChange={(e) =>
                setF({
                  ...f,
                  nameEn: e.target.value,
                  slug: !slugEdited ? slugify(e.target.value, 40) : f.slug,
                })
              }
              required
            />
          </Field>
          <Field label="नाम (Hindi)">
            <Input
              autoFocus={Boolean(focusHindi)}
              maxLength={80}
              className="hindi"
              value={f.nameHi}
              onChange={(e) => setF({ ...f, nameHi: e.target.value })}
            />
          </Field>
          <Field label="Slug" hint="Lowercase a-z, 0-9, hyphens (max 40)">
            <Input
              maxLength={40}
              pattern="[a-z0-9-]+"
              value={f.slug}
              onChange={(e) => {
                setSlugEdited(true);
                setF({ ...f, slug: e.target.value.toLowerCase() });
              }}
              required
            />
          </Field>
          <Field label="Category">
            <Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as 'COMPETITIVE' | 'SCHOOL' })}>
              <option value="COMPETITIVE">Competitive exam</option>
              <option value="SCHOOL">School / class</option>
            </Select>
          </Field>
          <Field label="Colour">
            <Input type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} className="h-12 p-1" />
          </Field>
          <Field label="Sort order">
            <DraftNumberInput integer value={f.sortOrder} onCommit={(sortOrder) => setF({ ...f, sortOrder })} />
          </Field>
          <Field label="Icon & Domain">
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {[
                  ['atom', 'JEE / Science'],
                  ['stethoscope', 'NEET / Medical'],
                  ['flask', 'Research / IAT'],
                  ['briefcase', 'SSC / Banking'],
                  ['scale', 'UPSC / Law'],
                  ['train', 'Railways'],
                  ['shield-checkmark', 'Defence'],
                  ['code-slash', 'GATE / CS'],
                  ['hardware-chip', 'GATE / ECE'],
                  ['analytics', 'Data / AI'],
                  ['school', 'Boards / CUET'],
                  ['book', 'General'],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setF({ ...f, icon: key })}
                    className={`rounded-lg border px-2 py-1 text-xs font-medium ${f.icon === key ? 'border-amber-500 bg-amber-50 text-amber-900' : 'border-gray-200 bg-white text-gray-700'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <Input maxLength={40} value={f.icon} onChange={(e) => setF({ ...f, icon: e.target.value })} placeholder="Custom icon key (e.g. briefcase, flask, atom)" />
            </div>
          </Field>
          <div className="flex items-end pb-1">
            <Toggle checked={f.active} onChange={(active) => setF({ ...f, active })} label="Active in app" />
          </div>
        </div>
        <ErrorBox error={save.error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={save.isPending} onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!valid || save.isPending}>{save.isPending ? 'Saving…' : 'Save Exam'}</Button>
        </div>
      </form>
    </NativeDialog>
  );
}

function ExamSubjectDialog({
  exam,
  subjects,
  existingSubjectIds,
  initial,
  onClose,
  onSaved,
}: {
  exam: AdminExamNode;
  subjects: AdminSubjectNode[];
  existingSubjectIds: Set<string>;
  initial: Partial<AdminExamSubjectRow>;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const isEdit = Boolean(initial.id);
  const availableSubjects = useMemo(
    () => (isEdit ? subjects : subjects.filter((s) => !existingSubjectIds.has(s.id))),
    [subjects, existingSubjectIds, isEdit],
  );
  const [subjectId, setSubjectId] = useState(initial.subjectId ?? availableSubjects[0]?.id ?? '');
  const [displayNameEn, setDisplayNameEn] = useState(initial.displayNameEn ?? '');
  const [displayNameHi, setDisplayNameHi] = useState(initial.displayNameHi ?? '');
  const [sortOrder, setSortOrder] = useState(initial.sortOrder ?? 0);
  const [active, setActive] = useState(initial.active ?? true);
  const valid = Boolean(subjectId);

  const save = useMutation({
    mutationFn: () =>
      api(isEdit ? `/v1/admin/taxonomy/exam-subjects/${initial.id}` : '/v1/admin/taxonomy/exam-subjects', {
        method: isEdit ? 'PUT' : 'POST',
        json: {
          examId: exam.id,
          subjectId,
          displayNameEn: displayNameEn.trim() || null,
          displayNameHi: displayNameHi.trim() || null,
          sortOrder: Math.trunc(sortOrder),
          active,
        },
      }),
    onSuccess: async () => {
      await onSaved();
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid && !save.isPending) save.mutate();
  };

  return (
    <NativeDialog open onClose={onClose} title={isEdit ? `Edit Subject Mapping (${exam.nameEn})` : `Map Subject to ${exam.nameEn}`}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Canonical Subject" className="sm:col-span-2">
            <Select value={subjectId} disabled={isEdit} onChange={(e) => setSubjectId(e.target.value)} required>
              {!isEdit && availableSubjects.length === 0 && <option value="">All subjects already mapped</option>}
              {availableSubjects.map((s) => (
                <option key={s.id} value={s.id}>{s.nameEn} ({s.slug})</option>
              ))}
            </Select>
          </Field>
          <Field label="Display Name Override (EN)" hint="Optional exam-specific label">
            <Input maxLength={120} value={displayNameEn} onChange={(e) => setDisplayNameEn(e.target.value)} />
          </Field>
          <Field label="Display Name Override (HI)">
            <Input maxLength={120} className="hindi" value={displayNameHi} onChange={(e) => setDisplayNameHi(e.target.value)} />
          </Field>
          <Field label="Sort order">
            <DraftNumberInput integer value={sortOrder} onCommit={setSortOrder} />
          </Field>
          <div className="flex items-end pb-1">
            <Toggle checked={active} onChange={setActive} label="Active in exam syllabus" />
          </div>
        </div>
        <ErrorBox error={save.error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={save.isPending} onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!valid || save.isPending}>{save.isPending ? 'Saving…' : 'Save Mapping'}</Button>
        </div>
      </form>
    </NativeDialog>
  );
}

function SyllabusNodeDialog({
  exam,
  subjects,
  allNodes,
  initial,
  focusHindi,
  onClose,
  onSaved,
}: {
  exam: AdminExamNode;
  subjects: AdminSubjectNode[];
  allNodes: AdminSyllabusNodeRow[];
  initial: Partial<AdminSyllabusNodeRow>;
  focusHindi?: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const isEdit = Boolean(initial.id);
  const [nodeType, setNodeType] = useState<SyllabusNodeType>(initial.nodeType ?? 'SUBJECT');
  const [parentId, setParentId] = useState(initial.parentId ?? '');
  const [subjectId, setSubjectId] = useState(initial.subjectId ?? '');
  const [chapterId, setChapterId] = useState(initial.chapterId ?? '');
  const [topicId, setTopicId] = useState(initial.topicId ?? '');
  const [subtopicId, setSubtopicId] = useState(initial.subtopicId ?? '');
  const [titleEn, setTitleEn] = useState(initial.titleEn ?? '');
  const [titleHi, setTitleHi] = useState(initial.titleHi ?? '');
  const [officialCode, setOfficialCode] = useState(initial.officialCode ?? '');
  const [weightageText, setWeightageText] = useState(
    initial.weightagePercent !== null && initial.weightagePercent !== undefined ? String(initial.weightagePercent) : '',
  );
  const [sortOrder, setSortOrder] = useState(initial.sortOrder ?? 0);
  const [active, setActive] = useState(initial.active ?? true);
  const [titleEdited, setTitleEdited] = useState(Boolean(initial.titleEn));

  // Prevent selecting self or descendants as parent
  const excludedParentIds = useMemo(() => {
    if (!initial.id) return new Set<string>();
    const childrenByParent = new Map<string, string[]>();
    for (const n of allNodes) {
      if (!n.parentId) continue;
      const list = childrenByParent.get(n.parentId) ?? [];
      list.push(n.id);
      childrenByParent.set(n.parentId, list);
    }
    const bad = new Set<string>([initial.id]);
    const queue = [initial.id];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const ch of childrenByParent.get(cur) ?? []) {
        if (!bad.has(ch)) {
          bad.add(ch);
          queue.push(ch);
        }
      }
    }
    return bad;
  }, [allNodes, initial.id]);

  const selectedSubject = useMemo(() => subjects.find((s) => s.id === subjectId) ?? null, [subjects, subjectId]);
  const chapters = selectedSubject?.chapters ?? [];
  const topics = useMemo(() => {
    if (!selectedSubject) return [];
    if (!chapterId) return selectedSubject.topics;
    return selectedSubject.topics.filter((t) => t.chapterId === chapterId);
  }, [selectedSubject, chapterId]);
  const selectedTopic = useMemo(() => selectedSubject?.topics.find((t) => t.id === topicId) ?? null, [selectedSubject, topicId]);
  const subtopics = selectedTopic?.subtopics ?? [];

  const parsedWeightage = weightageText.trim() === '' ? null : Number(weightageText);
  const weightageValid =
    parsedWeightage === null || (Number.isFinite(parsedWeightage) && parsedWeightage >= 0 && parsedWeightage <= 100);
  const valid = titleEn.trim().length >= 1 && weightageValid;

  const autoPopulateTitles = (nextEn?: string | null, nextHi?: string | null) => {
    if (!titleEdited && nextEn) setTitleEn(nextEn);
    if (!titleEdited && nextHi !== undefined) setTitleHi(nextHi ?? '');
  };

  const save = useMutation({
    mutationFn: () =>
      api(isEdit ? `/v1/admin/taxonomy/syllabus-nodes/${initial.id}` : '/v1/admin/taxonomy/syllabus-nodes', {
        method: isEdit ? 'PUT' : 'POST',
        json: {
          examId: exam.id,
          parentId: parentId || null,
          nodeType,
          subjectId: subjectId || null,
          chapterId: chapterId || null,
          topicId: topicId || null,
          subtopicId: subtopicId || null,
          titleEn: titleEn.trim(),
          titleHi: titleHi.trim() || null,
          officialCode: officialCode.trim() || null,
          weightagePercent: parsedWeightage,
          sortOrder: Math.trunc(sortOrder),
          active,
        },
      }),
    onSuccess: async () => {
      await onSaved();
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid && !save.isPending) save.mutate();
  };

  return (
    <NativeDialog
      open
      onClose={onClose}
      wide
      title={isEdit ? `Edit Syllabus Node: ${initial.titleEn}` : `New Syllabus Node (${exam.nameEn})`}
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Node Type">
            <Select value={nodeType} onChange={(e) => setNodeType(e.target.value as SyllabusNodeType)}>
              {NODE_TYPE_ORDER.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </Select>
          </Field>
          <Field label="Parent Node">
            <Select value={parentId} onChange={(e) => setParentId(e.target.value)}>
              <option value="">None (root level)</option>
              {allNodes
                .filter((n) => !excludedParentIds.has(n.id))
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    [{n.nodeType}] {n.titleEn}
                  </option>
                ))}
            </Select>
          </Field>

          <Field label="Title (English)">
            <Input
              autoFocus={!focusHindi}
              maxLength={160}
              value={titleEn}
              onChange={(e) => {
                setTitleEdited(true);
                setTitleEn(e.target.value);
              }}
              required
            />
          </Field>
          <Field label="शीर्षक (Hindi)">
            <Input
              autoFocus={Boolean(focusHindi)}
              maxLength={160}
              className="hindi"
              value={titleHi}
              onChange={(e) => {
                setTitleEdited(true);
                setTitleHi(e.target.value);
              }}
            />
          </Field>

          <Field label="Linked Subject">
            <Select
              value={subjectId}
              onChange={(e) => {
                const nextSubj = e.target.value;
                setSubjectId(nextSubj);
                setChapterId('');
                setTopicId('');
                setSubtopicId('');
                const match = subjects.find((s) => s.id === nextSubj);
                if (match && nodeType === 'SUBJECT') autoPopulateTitles(match.nameEn, match.nameHi);
              }}
            >
              <option value="">None</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>{s.nameEn}</option>
              ))}
            </Select>
          </Field>
          <Field label="Linked Chapter">
            <Select
              value={chapterId}
              disabled={!subjectId}
              onChange={(e) => {
                const nextCh = e.target.value;
                setChapterId(nextCh);
                setTopicId('');
                setSubtopicId('');
                const match = chapters.find((c) => c.id === nextCh);
                if (match && nodeType === 'CHAPTER') autoPopulateTitles(match.nameEn, match.nameHi);
              }}
            >
              <option value="">None</option>
              {chapters.map((c) => (
                <option key={c.id} value={c.id}>{c.nameEn}</option>
              ))}
            </Select>
          </Field>

          <Field label="Linked Topic">
            <Select
              value={topicId}
              disabled={!subjectId}
              onChange={(e) => {
                const nextTp = e.target.value;
                setTopicId(nextTp);
                setSubtopicId('');
                const match = topics.find((t) => t.id === nextTp);
                if (match && nodeType === 'TOPIC') autoPopulateTitles(match.nameEn, match.nameHi);
              }}
            >
              <option value="">None</option>
              {topics.map((t) => (
                <option key={t.id} value={t.id}>{t.nameEn}</option>
              ))}
            </Select>
          </Field>
          <Field label="Linked Subtopic">
            <Select
              value={subtopicId}
              disabled={!topicId}
              onChange={(e) => {
                const nextSt = e.target.value;
                setSubtopicId(nextSt);
                const match = subtopics.find((st) => st.id === nextSt);
                if (match && nodeType === 'SUBTOPIC') autoPopulateTitles(match.nameEn, match.nameHi);
              }}
            >
              <option value="">None</option>
              {subtopics.map((st) => (
                <option key={st.id} value={st.id}>{st.nameEn}</option>
              ))}
            </Select>
          </Field>

          <Field label="Official Code" hint="e.g. PHY-01">
            <Input maxLength={60} value={officialCode} onChange={(e) => setOfficialCode(e.target.value)} />
          </Field>
          <Field
            label="Weightage (%)"
            hint="0 to 100 (optional)"
            error={!weightageValid ? 'Enter a percentage from 0 to 100.' : undefined}
          >
            <Input
              type="number"
              min={0}
              max={100}
              step="any"
              value={weightageText}
              onChange={(e) => setWeightageText(e.target.value)}
            />
          </Field>
          <Field label="Sort order">
            <DraftNumberInput integer value={sortOrder} onCommit={setSortOrder} />
          </Field>
          <div className="flex items-end pb-1">
            <Toggle checked={active} onChange={setActive} label="Active node in syllabus" />
          </div>
        </div>
        <ErrorBox error={save.error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={save.isPending} onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!valid || save.isPending}>{save.isPending ? 'Saving…' : 'Save Node'}</Button>
        </div>
      </form>
    </NativeDialog>
  );
}
