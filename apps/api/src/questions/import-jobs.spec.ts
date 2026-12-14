import { BadRequestException, ConflictException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Permission } from '@testwise/shared';
import { createHash } from 'crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, relative } from 'path';
import { AdminAuthGuard } from '../common/auth.guards';
import { ZodPipe } from '../common/zod.pipe';
import { ImportJobsController, sourceDirBodySchema } from './import-jobs.controller';
import { ImportJobsService } from './import-jobs.service';

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
]);
const PNG_SHA = createHash('sha256').update(PNG_BYTES).digest('hex');

function createInMemoryPrisma(initial: { exams?: any[]; subjects?: any[]; questions?: any[] } = {}) {
  let seq = 1;
  const exams: any[] = [...(initial.exams ?? [])];
  const subjects: any[] = [...(initial.subjects ?? [])];
  const examSubjects: any[] = [];
  const chapters: any[] = [];
  const topics: any[] = [];
  const subtopics: any[] = [];
  const syllabusNodes: any[] = [];
  const questions: any[] = [...(initial.questions ?? [])];
  const options: any[] = [];
  const classifications: any[] = [];
  const sources: any[] = [];
  const assets: any[] = [];
  const importJobs: any[] = [];
  const stagingRows: any[] = [];

  const matchesWhere = (row: any, where: any = {}) => {
    for (const [k, v] of Object.entries(where)) {
      if (v === undefined) continue;
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const cond = v as Record<string, any>;
        if ('in' in cond && !cond.in.includes(row[k])) return false;
        if ('not' in cond && row[k] === cond.not) return false;
        if ('gt' in cond && !(row[k] > cond.gt)) return false;
        if ('startsWith' in cond && !(typeof row[k] === 'string' && row[k].startsWith(cond.startsWith))) return false;
        if ('some' in cond) {
          // used for `tests: { some: {} }` -> tests count 0 in mock unless attached
          if ((row.__testsCount ?? 0) === 0) return false;
        }
      } else if (row[k] !== v) {
        return false;
      }
    }
    return true;
  };

  const db: any = {
    exam: {
      findMany: async () => [...exams],
      count: async () => exams.length,
      create: async ({ data }: any) => {
        const row = { id: `exam-${seq++}`, ...data };
        exams.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const idx = exams.findIndex((e) => e.id === where.id);
        exams[idx] = { ...exams[idx], ...data };
        return exams[idx];
      },
    },
    subject: {
      findMany: async () => [...subjects],
      count: async () => subjects.length,
      create: async ({ data }: any) => {
        const row = { id: `subj-${seq++}`, ...data };
        subjects.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const idx = subjects.findIndex((s) => s.id === where.id);
        subjects[idx] = { ...subjects[idx], ...data };
        return subjects[idx];
      },
    },
    examSubject: {
      findMany: async () => [...examSubjects],
      count: async () => examSubjects.length,
      createMany: async ({ data }: any) => {
        let count = 0;
        for (const d of data) {
          if (!examSubjects.some((x) => x.examId === d.examId && x.subjectId === d.subjectId)) {
            examSubjects.push({ id: `es-${seq++}`, ...d });
            count++;
          }
        }
        return { count };
      },
      update: async ({ where, data }: any) => {
        const idx = examSubjects.findIndex((x) => x.id === where.id);
        examSubjects[idx] = { ...examSubjects[idx], ...data };
        return examSubjects[idx];
      },
    },
    chapter: {
      findMany: async () => [...chapters],
      count: async () => chapters.length,
      createMany: async ({ data }: any) => {
        let count = 0;
        for (const d of data) {
          if (!chapters.some((x) => x.subjectId === d.subjectId && x.slug === d.slug)) {
            chapters.push({ id: `chap-${seq++}`, ...d });
            count++;
          }
        }
        return { count };
      },
      update: async ({ where, data }: any) => {
        const idx = chapters.findIndex((x) => x.id === where.id);
        chapters[idx] = { ...chapters[idx], ...data };
        return chapters[idx];
      },
    },
    topic: {
      findMany: async () => [...topics],
      count: async () => topics.length,
      createMany: async ({ data }: any) => {
        let count = 0;
        for (const d of data) {
          if (!topics.some((x) => x.subjectId === d.subjectId && x.slug === d.slug)) {
            topics.push({ id: `topic-${seq++}`, ...d });
            count++;
          }
        }
        return { count };
      },
      upsert: async ({ where, create }: any) => {
        const found = topics.find(
          (x) => x.subjectId === where.subjectId_slug.subjectId && x.slug === where.subjectId_slug.slug,
        );
        if (found) return found;
        const row = { id: `topic-${seq++}`, ...create };
        topics.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const idx = topics.findIndex((x) => x.id === where.id);
        topics[idx] = { ...topics[idx], ...data };
        return topics[idx];
      },
    },
    subtopic: {
      findMany: async () => [...subtopics],
      count: async () => subtopics.length,
      createMany: async ({ data }: any) => {
        let count = 0;
        for (const d of data) {
          if (!subtopics.some((x) => x.topicId === d.topicId && x.slug === d.slug)) {
            subtopics.push({ id: `sub-${seq++}`, ...d });
            count++;
          }
        }
        return { count };
      },
      upsert: async ({ where, create }: any) => {
        const found = subtopics.find(
          (x) => x.topicId === where.topicId_slug.topicId && x.slug === where.topicId_slug.slug,
        );
        if (found) return found;
        const row = { id: `sub-${seq++}`, ...create };
        subtopics.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const idx = subtopics.findIndex((x) => x.id === where.id);
        subtopics[idx] = { ...subtopics[idx], ...data };
        return subtopics[idx];
      },
    },
    examSyllabusNode: {
      findMany: async ({ where }: any = {}) =>
        where ? syllabusNodes.filter((n) => matchesWhere(n, where)) : [...syllabusNodes],
      count: async () => syllabusNodes.length,
      createMany: async ({ data }: any) => {
        for (const d of data) {
          syllabusNodes.push({ id: `node-${seq++}`, ...d });
        }
        return { count: data.length };
      },
      update: async ({ where, data }: any) => {
        const idx = syllabusNodes.findIndex((x) => x.id === where.id);
        syllabusNodes[idx] = { ...syllabusNodes[idx], ...data };
        return syllabusNodes[idx];
      },
    },
    importJob: {
      create: async ({ data }: any) => {
        const row = {
          id: `job-${seq++}`,
          processedItems: 0,
          createdItems: 0,
          updatedItems: 0,
          heldItems: 0,
          failedItems: 0,
          skippedItems: 0,
          checkpoint: null,
          summary: null,
          errorLog: null,
          createdAt: new Date(),
          ...data,
        };
        importJobs.push(row);
        return { ...row };
      },
      findUnique: async ({ where }: any) => {
        const found = importJobs.find((j) => j.id === where.id);
        return found ? { ...found } : null;
      },
      findFirst: async () => (importJobs.length ? { ...importJobs[importJobs.length - 1] } : null),
      findMany: async () => [...importJobs],
      count: async () => importJobs.length,
      update: async ({ where, data }: any) => {
        const idx = importJobs.findIndex((j) => j.id === where.id);
        importJobs[idx] = { ...importJobs[idx], ...data };
        return { ...importJobs[idx] };
      },
    },
    questionStaging: {
      createMany: async ({ data }: any) => {
        let count = 0;
        for (const d of data) {
          if (!stagingRows.some((x) => x.jobId === d.jobId && x.refId === d.refId)) {
            stagingRows.push({ id: `stg-${seq++}`, createdAt: new Date(), updatedAt: new Date(), ...d });
            count++;
          }
        }
        return { count };
      },
      findMany: async ({ where, orderBy, skip = 0, take }: any = {}) => {
        let rows = stagingRows.filter((r) => matchesWhere(r, where));
        if (orderBy?.refId === 'asc') rows = rows.sort((a, b) => a.refId.localeCompare(b.refId));
        return rows.slice(skip, take ? skip + take : undefined).map((r) => ({ ...r }));
      },
      count: async ({ where }: any = {}) => stagingRows.filter((r) => matchesWhere(r, where)).length,
      groupBy: async ({ by, where }: any) => {
        const field = by[0];
        const counts = new Map<string, number>();
        for (const r of stagingRows.filter((x) => matchesWhere(x, where))) {
          counts.set(r[field], (counts.get(r[field]) ?? 0) + 1);
        }
        return [...counts.entries()].map(([val, c]) => ({ [field]: val, _count: { _all: c } }));
      },
      update: async ({ where, data }: any) => {
        const idx = stagingRows.findIndex((r) => r.id === where.id);
        stagingRows[idx] = { ...stagingRows[idx], ...data };
        return { ...stagingRows[idx] };
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (let i = 0; i < stagingRows.length; i++) {
          if (matchesWhere(stagingRows[i], where)) {
            stagingRows[i] = { ...stagingRows[i], ...data };
            count++;
          }
        }
        return { count };
      },
    },
    question: {
      count: async ({ where }: any = {}) =>
        where ? questions.filter((q) => matchesWhere(q, where)).length : questions.length,
      findUnique: async ({ where }: any) => {
        const found = questions.find((q) => (where.id ? q.id === where.id : q.refId === where.refId));
        return found ? { ...found } : null;
      },
      findFirst: async ({ where }: any) => {
        const found = questions.find((q) => matchesWhere(q, where));
        return found ? { ...found } : null;
      },
      findMany: async ({ where }: any = {}) =>
        (where ? questions.filter((q) => matchesWhere(q, where)) : questions).map((q) => ({ ...q })),
      create: async ({ data }: any) => {
        const { options: optsInput, classifications: clsInput, sources: srcInput, ...rest } = data;
        const q = { id: `q-${seq++}`, version: 1, ...rest };
        questions.push(q);
        const createdOpts: any[] = [];
        for (const o of optsInput?.create ?? []) {
          const row = { id: `opt-${seq++}`, questionId: q.id, ...o };
          options.push(row);
          createdOpts.push(row);
        }
        const normalizeCls = (c: any) => ({
          id: `cls-${seq++}`,
          questionId: q.id,
          ...c,
          examId: c.examId ?? c.exam?.connect?.id ?? null,
          subjectId: c.subjectId ?? c.subject?.connect?.id ?? null,
          chapterId: c.chapterId ?? c.chapter?.connect?.id ?? null,
          topicId: c.topicId ?? c.topic?.connect?.id ?? null,
          subtopicId: c.subtopicId ?? c.subtopic?.connect?.id ?? null,
          syllabusNodeId: c.syllabusNodeId ?? c.syllabusNode?.connect?.id ?? null,
        });
        for (const c of clsInput?.create ?? []) {
          classifications.push(normalizeCls(c));
        }
        for (const s of srcInput?.createMany?.data ?? []) {
          sources.push({ id: `src-${seq++}`, questionId: q.id, ...s });
        }
        return { ...q, options: createdOpts };
      },
      update: async ({ where, data }: any) => {
        const idx = questions.findIndex((q) => q.id === where.id);
        const { options: optsInput, classifications: clsInput, sources: srcInput, ...rest } = data;
        questions[idx] = { ...questions[idx], ...rest };
        const createdOpts: any[] = [];
        for (const o of optsInput?.create ?? []) {
          const row = { id: `opt-${seq++}`, questionId: questions[idx].id, ...o };
          options.push(row);
          createdOpts.push(row);
        }
        for (const c of clsInput?.create ?? []) {
          classifications.push({
            id: `cls-${seq++}`,
            questionId: questions[idx].id,
            ...c,
            examId: c.examId ?? c.exam?.connect?.id ?? null,
            subjectId: c.subjectId ?? c.subject?.connect?.id ?? null,
            chapterId: c.chapterId ?? c.chapter?.connect?.id ?? null,
            topicId: c.topicId ?? c.topic?.connect?.id ?? null,
            subtopicId: c.subtopicId ?? c.subtopic?.connect?.id ?? null,
            syllabusNodeId: c.syllabusNodeId ?? c.syllabusNode?.connect?.id ?? null,
          });
        }
        for (const s of srcInput?.createMany?.data ?? []) {
          sources.push({ id: `src-${seq++}`, questionId: questions[idx].id, ...s });
        }
        return { ...questions[idx], options: createdOpts };
      },
      deleteMany: async ({ where }: any) => {
        let count = 0;
        for (let i = questions.length - 1; i >= 0; i--) {
          if (matchesWhere(questions[i], where)) {
            const qid = questions[i].id;
            questions.splice(i, 1);
            for (let j = assets.length - 1; j >= 0; j--) if (assets[j].questionId === qid) assets.splice(j, 1);
            for (let j = options.length - 1; j >= 0; j--) if (options[j].questionId === qid) options.splice(j, 1);
            for (let j = classifications.length - 1; j >= 0; j--) if (classifications[j].questionId === qid) classifications.splice(j, 1);
            for (let j = sources.length - 1; j >= 0; j--) if (sources[j].questionId === qid) sources.splice(j, 1);
            count++;
          }
        }
        return { count };
      },
    },
    questionOption: {
      deleteMany: async ({ where }: any) => {
        for (let i = options.length - 1; i >= 0; i--) {
          if (options[i].questionId === where.questionId) options.splice(i, 1);
        }
        return { count: 0 };
      },
      update: async ({ where, data }: any) => {
        const idx = options.findIndex((o) => o.id === where.id);
        options[idx] = { ...options[idx], ...data };
        return options[idx];
      },
    },
    questionClassification: {
      deleteMany: async ({ where }: any) => {
        for (let i = classifications.length - 1; i >= 0; i--) {
          if (classifications[i].questionId === where.questionId) classifications.splice(i, 1);
        }
        return { count: 0 };
      },
      groupBy: async () => [],
    },
    questionSource: {
      createMany: async ({ data }: any) => {
        let count = 0;
        for (const s of data) {
          if (!sources.some((x) => x.questionId === s.questionId && x.sourceQuestionId === s.sourceQuestionId)) {
            sources.push({ id: `src-${seq++}`, ...s });
            count++;
          }
        }
        return { count };
      },
    },
    questionAsset: {
      deleteMany: async ({ where }: any) => {
        for (let i = assets.length - 1; i >= 0; i--) {
          if (assets[i].questionId === where.questionId) assets.splice(i, 1);
        }
        return { count: 0 };
      },
      create: async ({ data }: any) => {
        const row = { id: `asset-${seq++}`, ...data };
        assets.push(row);
        return { ...row };
      },
      findMany: async ({ where }: any = {}) =>
        assets.filter((a) => (where?.status ? a.status === where.status : true)),
    },
    test: { count: async () => 0 },
    testSeries: { count: async () => 0 },
    $transaction: async (fn: any) => fn(db),
    __state: {
      exams,
      subjects,
      examSubjects,
      chapters,
      topics,
      subtopics,
      syllabusNodes,
      questions,
      options,
      classifications,
      sources,
      assets,
      importJobs,
      stagingRows,
    },
  };
  return db;
}

function buildTempDataset(rootDir: string) {
  const sourceDir = join(rootDir, 'dataset');
  const imagesDir = join(sourceDir, 'images');
  mkdirSync(imagesDir, { recursive: true });
  const imgFile = join(imagesDir, 'fig1.png');
  writeFileSync(imgFile, PNG_BYTES);
  // relative path from sourceDir (must not contain '..' path traversal)
  const storageKey = relative(sourceDir, imgFile).replace(/\\/g, '/');

  const taxonomy = {
    version: 'v5',
    exams: [
      { slug: 'jee-main', nameEn: 'JEE Main', nameHi: 'जेईई मेन', category: 'COMPETITIVE', sortOrder: 1, active: true },
    ],
    subjects: [
      { slug: 'physics', nameEn: 'Physics', nameHi: 'भौतिक विज्ञान', sortOrder: 1 },
    ],
    chapters: [
      { subjectSlug: 'physics', slug: 'electrostatics', nameEn: 'Electrostatics', nameHi: 'स्थिरवैद्युतिकी', sortOrder: 1 },
    ],
    examSubjects: [
      { examSlug: 'jee-main', subjectSlug: 'physics', displayNameEn: 'Physics', displayNameHi: 'भौतिक विज्ञान', sortOrder: 1, active: true },
    ],
    examSyllabusNodes: [
      {
        nodeId: 'jee-main::physics',
        examSlug: 'jee-main',
        parentNodeId: null,
        nodeType: 'SUBJECT',
        subjectSlug: 'physics',
        titleEn: 'Physics',
        titleHi: 'भौतिक विज्ञान',
        officialCode: 'JEE-01',
        sortOrder: 1,
        active: true,
      },
      {
        nodeId: 'jee-main::physics::electrostatics',
        examSlug: 'jee-main',
        parentNodeId: 'jee-main::physics',
        nodeType: 'CHAPTER',
        subjectSlug: 'physics',
        chapterSlug: 'electrostatics',
        titleEn: 'Electrostatics',
        titleHi: 'स्थिरवैद्युतिकी',
        officialCode: 'JEE-01-01',
        sortOrder: 1,
        active: true,
      },
    ],
  };

  const rows = [
    {
      refId: 'PYQBOX-001',
      canonicalHash: 'hash-001',
      type: 'MCQ_SINGLE',
      examSlug: 'jee-main',
      subjectSlug: 'physics',
      chapterSlug: 'electrostatics',
      topicSlug: 'electric-potential',
      subtopicSlug: 'equipotential-surfaces',
      sourceDifficulty: 'MEDIUM',
      expectedTimeSec: 90,
      marks: 4,
      negativeMarks: 1,
      textEn: 'Find potential at center',
      contentBlocks: [
        { type: 'text', text: 'Find potential at center' },
        { type: 'image', assetSha256: PNG_SHA, filename: 'fig1.png', storageKey, mimeType: 'image/png', width: 100, height: 80, status: 'VERIFIED' },
      ],
      options: [
        {
          label: 'A',
          textEn: '',
          imageUrl: storageKey,
          contentBlocks: [
            { type: 'image', assetSha256: PNG_SHA, filename: 'fig1.png', storageKey, mimeType: 'image/png', width: 50, height: 50, status: 'VERIFIED' },
          ],
          sortOrder: 1,
        },
        { label: 'B', textEn: 'Zero', contentBlocks: [{ type: 'text', text: 'Zero' }], sortOrder: 2 },
      ],
      correctLabels: ['B'],
      answerSpec: { kind: 'MCQ_SINGLE', correctLabels: ['B'] },
      assets: [
        { kind: 'QUESTION', optionLabel: null, position: 0, sha256: PNG_SHA, filename: 'fig1.png', storageKey, mimeType: 'image/png', width: 100, height: 80, byteSize: PNG_BYTES.length, status: 'VERIFIED' },
        { kind: 'OPTION', optionLabel: 'A', position: 0, sha256: PNG_SHA, filename: 'fig1.png', storageKey, mimeType: 'image/png', width: 50, height: 50, byteSize: PNG_BYTES.length, status: 'VERIFIED' },
      ],
      classifications: [
        { examSlug: 'jee-main', subjectSlug: 'physics', chapterSlug: 'electrostatics', topicSlug: 'electric-potential', subtopicSlug: 'equipotential-surfaces', isPrimary: true, confidence: 1, method: 'SOURCE_METADATA', status: 'VERIFIED' },
      ],
      sources: [{ sourceQuestionId: 'src-1', examSlug: 'jee-main', paperName: 'JEE Main 2024', examYear: 2024, rawTopic: 'Electric Potential', rawSubtopic: 'Equipotential Surfaces (L2)' }],
      tags: ['pyq', 'year:2024'],
      holdReasons: [],
      disposition: 'READY_DRAFT',
    },
    {
      refId: 'PYQBOX-002',
      canonicalHash: 'hash-002',
      type: 'NUMERIC',
      examSlug: 'jee-main',
      subjectSlug: 'physics',
      chapterSlug: 'electrostatics',
      topicSlug: 'electric-potential',
      sourceDifficulty: 'HARD',
      marks: 4,
      negativeMarks: 0,
      textEn: 'Solve for V',
      contentBlocks: [{ type: 'text', text: 'Solve for V' }],
      options: [],
      correctLabels: [],
      correctNumeric: null,
      numericTolerance: null,
      answerSpec: { kind: 'NUMERIC_DISJOINT', intervals: [{ min: -29.95, max: -29.8 }, { min: 29.8, max: 29.95 }] },
      assets: [],
      classifications: [
        { examSlug: 'jee-main', subjectSlug: 'physics', chapterSlug: 'electrostatics', topicSlug: 'electric-potential', isPrimary: true, confidence: 1, method: 'SOURCE_METADATA', status: 'VERIFIED' },
      ],
      sources: [{ sourceQuestionId: 'src-2', examSlug: 'jee-main', examYear: 2025 }],
      tags: ['pyq'],
      holdReasons: [],
      disposition: 'READY_DRAFT',
    },
    {
      refId: 'PYQBOX-003',
      canonicalHash: 'hash-003',
      type: 'MCQ_MULTI',
      examSlug: 'jee-main',
      subjectSlug: 'physics',
      chapterSlug: 'electrostatics',
      sourceDifficulty: 'EASY',
      marks: 4,
      negativeMarks: 1,
      textEn: 'Select all true statements',
      contentBlocks: [{ type: 'text', text: 'Select all true statements' }],
      options: [
        { label: 'A', textEn: 'True 1', sortOrder: 1 },
        { label: 'B', textEn: 'False 1', sortOrder: 2 },
        { label: 'C', textEn: 'True 2', sortOrder: 3 },
      ],
      correctLabels: ['A', 'C'],
      answerSpec: { kind: 'MCQ_MULTI', correctLabels: ['A', 'C'] },
      assets: [],
      classifications: [
        { examSlug: 'jee-main', subjectSlug: 'physics', chapterSlug: 'electrostatics', isPrimary: true, confidence: 0.9, method: 'RULE', status: 'PENDING' },
      ],
      sources: [{ sourceQuestionId: 'src-3', examSlug: 'jee-main', examYear: 2023 }],
      tags: ['pyq'],
      holdReasons: [],
      disposition: 'READY_DRAFT',
    },
    {
      refId: 'PYQBOX-004-HELD',
      canonicalHash: 'hash-004',
      type: 'MCQ_SINGLE',
      examSlug: 'jee-main',
      subjectSlug: 'physics',
      chapterSlug: 'electrostatics',
      marks: 4,
      negativeMarks: 1,
      textEn: 'Short?',
      contentBlocks: [{ type: 'text', text: 'Short?' }],
      options: [
        { label: 'A', textEn: 'Opt A', sortOrder: 1 },
        { label: 'B', textEn: 'Opt B', sortOrder: 2 },
      ],
      correctLabels: ['A'],
      answerSpec: { kind: 'MCQ_SINGLE', correctLabels: ['A'] },
      assets: [],
      classifications: [
        { examSlug: 'jee-main', subjectSlug: 'physics', chapterSlug: 'electrostatics', isPrimary: true, confidence: 1, method: 'SOURCE_METADATA', status: 'VERIFIED' },
      ],
      sources: [{ sourceQuestionId: 'src-4', examSlug: 'jee-main', examYear: 2022 }],
      tags: ['pyq'],
      holdReasons: ['source_short_prompt_warning'],
      disposition: 'HELD',
    },
  ];

  writeFileSync(join(sourceDir, 'canonical-taxonomy.json'), JSON.stringify(taxonomy, null, 2));
  writeFileSync(join(sourceDir, 'reconciliation-report.json'), JSON.stringify({ version: 'v5', dispositions: { READY_DRAFT: 3, HELD: 1 } }));
  writeFileSync(
    join(sourceDir, 'images-manifest.json'),
    JSON.stringify({ version: 'v5', images: [{ sha256: PNG_SHA, relativePath: storageKey, bytes: PNG_BYTES.length }] }),
  );
  writeFileSync(join(sourceDir, 'questions.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');

  return { sourceDir, imgFile, storageKey };
}

describe('ImportJobsService (80k Bulk Ingestion Pipeline)', () => {
  const tempRoots: string[] = [];

  const makeTemp = () => {
    const dir = mkdtempSync(join(tmpdir(), 'tw-import-jobs-'));
    tempRoots.push(dir);
    return dir;
  };

  afterAll(() => {
    for (const d of tempRoots) {
      rmSync(d, { recursive: true, force: true });
    }
  });

  it('inventory() inspects source files, verifies image SHA-256, and writes nothing to DB or uploads', async () => {
    const root = makeTemp();
    const { sourceDir, imgFile } = buildTempDataset(root);
    const db = createInMemoryPrisma();
    const service = new ImportJobsService(db, { log: async () => {} } as any);

    const inv = await service.inventory(sourceDir);
    expect(inv.questions.total).toBe(4);
    expect(inv.questions.dispositions).toEqual({ READY_DRAFT: 3, HELD: 1 });
    expect(inv.images.verifiedFiles).toBe(1);
    expect(inv.images.missingFiles).toBe(0);
    expect(inv.images.sha256Mismatches).toBe(0);
    expect(inv.classifications.byStatus).toEqual({ VERIFIED: 3, PENDING: 1 });
    expect(db.__state.importJobs.length).toBe(0);

    // Corrupt image and confirm inventory detects SHA-256 / magic-byte error
    writeFileSync(imgFile, Buffer.from('corrupted-not-png'));
    const badInv = await service.inventory(sourceDir);
    expect(badInv.images.verifiedFiles).toBe(0);
    expect(badInv.images.magicByteErrors + badInv.images.sha256Mismatches).toBe(1);
  });

  it('validateAndStage({ dryRun: true }) streams and validates without creating DB rows or upload files', async () => {
    const root = makeTemp();
    const { sourceDir } = buildTempDataset(root);
    const uploadDir = join(root, 'uploads');
    const db = createInMemoryPrisma();
    const service = new ImportJobsService(db, { log: async () => {} } as any);

    const res = await service.validateAndStage(sourceDir, { dryRun: true });
    expect(res.dryRun).toBe(true);
    expect(res.jobId).toBeNull();
    expect(res.totalItems).toBe(4);
    expect(res.validReadyCount).toBe(3);
    expect(res.heldCount).toBe(1);
    expect(res.failedCount).toBe(0);
    expect(res.assetStats.verifiedFiles).toBe(1);
    expect(db.__state.importJobs).toHaveLength(0);
    expect(db.__state.stagingRows).toHaveLength(0);
    expect(db.__state.questions).toHaveLength(0);
    expect(existsSync(uploadDir)).toBe(false);
  });

  it('stages in chunks, commits with SHA-256 asset dedupe + DRAFT isolation, checkpoints & resumes idempotently, and rolls back cleanly', async () => {
    const root = makeTemp();
    const { sourceDir } = buildTempDataset(root);
    const uploadDir = join(root, 'uploads');

    // Seed an existing exam without nameHi and an existing subject with nameHi to test enrichment without overwriting nameEn
    const db = createInMemoryPrisma({
      exams: [{ id: 'existing-jee', slug: 'jee-main', nameEn: 'JEE Main Legacy', nameHi: null, category: 'COMPETITIVE', sortOrder: 1, active: true }],
      subjects: [{ id: 'existing-phy', slug: 'physics', nameEn: 'Physics Custom', nameHi: 'भौतिकी' }],
    });
    const audit = { log: jest.fn(async () => {}) };
    const service = new ImportJobsService(db, audit as any);

    // 1. Stage with batchSize=2 to exercise chunked createMany
    const staged = await service.validateAndStage(sourceDir, { dryRun: false, batchSize: 2, actorId: 'admin-1' });
    expect(staged.dryRun).toBe(false);
    expect(staged.status).toBe('PENDING');
    expect(db.__state.importJobs).toHaveLength(1);
    expect(db.__state.stagingRows).toHaveLength(4);
    // Staging does NOT write uploads/ files yet!
    expect(existsSync(join(uploadDir, 'questions'))).toBe(false);

    const jobId = staged.jobId!;

    // 2. Commit first 2 items (batchSize=2, limit=2) -> pauses cleanly with checkpoint
    const firstRun = await service.commitJob(jobId, { batchSize: 2, limit: 2, actorId: 'admin-1', uploadDir });
    expect(firstRun.status).toBe('PAUSED');
    expect(firstRun.processedItems).toBe(2);
    expect(firstRun.createdItems).toBe(2);
    expect((firstRun.checkpoint as any).lastRefId).toBe('PYQBOX-002');
    expect((firstRun.checkpoint as any).batchNo).toBe(1);

    // Existing exam kept custom nameEn and enriched missing nameHi; subject kept existing nameEn & nameHi
    expect(db.__state.exams.find((e: any) => e.slug === 'jee-main').nameEn).toBe('JEE Main Legacy');
    expect(db.__state.exams.find((e: any) => e.slug === 'jee-main').nameHi).toBe('जेईई मेन');
    expect(db.__state.subjects.find((s: any) => s.slug === 'physics').nameHi).toBe('भौतिकी');
    expect(db.__state.chapters).toHaveLength(1);
    expect(db.__state.topics).toHaveLength(1);
    expect(db.__state.subtopics).toHaveLength(1);
    expect(db.__state.syllabusNodes).toHaveLength(2);

    // Image deduplicated by SHA-256 (1 physical file even though referenced in both QUESTION and OPTION!)
    const uploadedFiles = readdirSync(join(uploadDir, 'questions'));
    expect(uploadedFiles).toEqual([`${PNG_SHA}.png`]);

    // Check DRAFT / verification isolation & rewritten image block url + assetId
    const q1 = db.__state.questions.find((q: any) => q.refId === 'PYQBOX-001');
    expect(q1.status).toBe('DRAFT');
    expect(q1.contentVerified).toBe(false);
    expect(q1.publishEligible).toBe(false);
    expect(q1.licenceStatus).toBe('UNVERIFIED');
    expect(q1.answerSpec).toEqual({ kind: 'SINGLE', correctLabel: 'B' });
    const imgBlock = q1.contentBlocks.find((b: any) => b.type === 'image');
    expect(imgBlock.url).toContain(`/uploads/questions/${PNG_SHA}.png`);
    expect(imgBlock.assetId).toBeTruthy();

    const optA = db.__state.options.find((o: any) => o.questionId === q1.id && o.label === 'A');
    expect(optA.imageUrl).toContain(`/uploads/questions/${PNG_SHA}.png`);
    expect(optA.contentBlocks[0].assetId).toBeTruthy();

    const q2 = db.__state.questions.find((q: any) => q.refId === 'PYQBOX-002');
    expect(q2.answerSpec).toEqual({
      kind: 'NUMERIC_DISJOINT',
      ranges: [
        { min: -29.95, max: -29.8, inclusive: true },
        { min: 29.8, max: 29.95, inclusive: true },
      ],
    });

    // Classification linked to chapter ExamSyllabusNode
    const q1Cls = db.__state.classifications.find((c: any) => c.questionId === q1.id);
    expect(q1Cls.syllabusNodeId).toBeTruthy();

    // 3. Resume remaining READY_DRAFT rows (PYQBOX-003; HELD row PYQBOX-004-HELD excluded)
    const resumed = await service.resumeJob(jobId, { batchSize: 2, actorId: 'admin-1', uploadDir });
    expect(resumed.status).toBe('COMPLETED');
    expect(resumed.processedItems).toBe(3);
    expect(resumed.createdItems).toBe(3);
    expect(db.__state.questions).toHaveLength(3);
    expect(db.__state.questions.some((q: any) => q.refId === 'PYQBOX-004-HELD')).toBe(false);

    // Resuming an already completed job is idempotent
    const replay = await service.resumeJob(jobId, { batchSize: 2, uploadDir });
    expect((replay as any).alreadyCompleted).toBe(true);

    // 4. Verify integrity report
    const verification = await service.verify(sourceDir, jobId, uploadDir);
    expect(verification.ok).toBe(true);
    expect(verification.missingAssetsOnDisk).toBe(0);
    expect(verification.invalidAnswerSpecs).toBe(0);

    // 5. Rollback deletes created DRAFT questions cleanly
    const rolled = await service.rollbackJob(jobId, 'admin-1');
    expect(rolled).toEqual({ id: jobId, status: 'ROLLED_BACK', deletedQuestions: 3 });
    expect(db.__state.questions).toHaveLength(0);
  });

  it('preserves existing APPROVED questions on canonicalHash match and blocks rollback if a question is promoted', async () => {
    const root = makeTemp();
    const { sourceDir } = buildTempDataset(root);
    const uploadDir = join(root, 'uploads');
    const db = createInMemoryPrisma({
      questions: [
        {
          id: 'legacy-approved-1',
          refId: 'JEEADV-OLD-1',
          canonicalHash: 'hash-001',
          status: 'APPROVED',
          version: 1,
        },
      ],
    });
    const service = new ImportJobsService(db, { log: async () => {} } as any);
    const staged = await service.validateAndStage(sourceDir, { dryRun: false });
    const committed = await service.commitJob(staged.jobId!, { batchSize: 10, uploadDir });

    expect(committed.status).toBe('COMPLETED');
    expect(committed.skippedItems).toBe(1);
    expect(committed.createdItems).toBe(2);
    // Approved question was NOT overwritten, and source link was added
    const legacy = db.__state.questions.find((q: any) => q.id === 'legacy-approved-1');
    expect(legacy.status).toBe('APPROVED');
    expect(db.__state.sources.some((s: any) => s.questionId === 'legacy-approved-1' && s.sourceQuestionId === 'src-1')).toBe(true);

    // Promote one imported question and confirm rollback is blocked
    const pyq2 = db.__state.questions.find((q: any) => q.refId === 'PYQBOX-002');
    pyq2.status = 'APPROVED';
    await expect(service.rollbackJob(staged.jobId!, 'admin-1')).rejects.toThrow(ConflictException);
  });

  it('enforces AdminAuthGuard, CONTENT_READ / CONTENT_WRITE permissions, and safe sourceDir validation on ImportJobsController', () => {
    const reflector = new Reflector();
    const guards = reflector.get<any[]>('__guards__', ImportJobsController);
    expect(guards).toContain(AdminAuthGuard);

    expect(reflector.get('requiredPermission', ImportJobsController.prototype.listJobs)).toBe(Permission.CONTENT_READ);
    expect(reflector.get('requiredPermission', ImportJobsController.prototype.inventory)).toBe(Permission.CONTENT_READ);
    expect(reflector.get('requiredPermission', ImportJobsController.prototype.stage)).toBe(Permission.CONTENT_WRITE);
    expect(reflector.get('requiredPermission', ImportJobsController.prototype.commitJob)).toBe(Permission.CONTENT_WRITE);
    expect(reflector.get('requiredPermission', ImportJobsController.prototype.rollbackJob)).toBe(Permission.CONTENT_WRITE);

    // Reject path traversal outside data/
    const pipe = new ZodPipe(sourceDirBodySchema);
    expect(pipe.transform({ sourceDir: 'data/question-bank-v5' })).toEqual({ sourceDir: 'data/question-bank-v5' });
    expect(() => pipe.transform({ sourceDir: '../etc/passwd' })).toThrow(BadRequestException);
    expect(() => pipe.transform({ sourceDir: '/etc/passwd' })).toThrow(BadRequestException);
  });
});
