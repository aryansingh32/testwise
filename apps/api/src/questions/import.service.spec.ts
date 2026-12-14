import AdmZip from 'adm-zip';
import { ImportService, normalizeAnswerSpec } from './import.service';

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

function makeMockPrisma(overrides: Record<string, any> = {}) {
  const batches = new Map<string, any>();
  const createdQuestions: any[] = [];
  let seq = 1;
  const base: any = {
    exam: { findMany: async () => [] },
    subject: { findMany: async () => [{ id: 'subject-id', slug: 'reasoning', nameEn: 'Reasoning' }] },
    chapter: {
      findMany: async () => [],
      upsert: async ({ create }: any) => ({ id: `chap-${seq++}`, ...create }),
    },
    topic: {
      findMany: async () => [],
      upsert: async ({ create }: any) => ({ id: `topic-${seq++}`, ...create }),
    },
    subtopic: {
      findMany: async () => [],
      upsert: async ({ create }: any) => ({ id: `sub-${seq++}`, ...create }),
    },
    question: {
      findMany: async () => [],
      findUnique: async () => null,
      create: async ({ data }: any) => {
        const q = { id: `q-${seq++}`, ...data };
        createdQuestions.push(q);
        return q;
      },
    },
    questionOption: { deleteMany: async () => ({ count: 0 }) },
    questionVersion: { create: async () => ({}) },
    importBatch: {
      create: async ({ data }: any) => {
        const b = { id: `batch-${seq++}`, status: 'VALIDATED', ...data };
        batches.set(b.id, b);
        return b;
      },
      findUnique: async ({ where }: any) => batches.get(where.id) ?? null,
      update: async ({ where, data }: any) => {
        const prev = batches.get(where.id);
        const next = { ...prev, ...data };
        batches.set(where.id, next);
        return next;
      },
    },
    $transaction: async (fn: any) => fn(base),
    __createdQuestions: createdQuestions,
    __batches: batches,
  };
  return Object.assign(base, overrides);
}

describe('question CSV content fidelity', () => {
  it('preserves numeric-looking and date-like question and option text through validation', async () => {
    let saved: any;
    const prisma = {
      exam: { findMany: async () => [] },
      subject: { findMany: async () => [{ id: 'subject-id', slug: 'reasoning', nameEn: 'Reasoning' }] },
      topic: { findMany: async () => [] }, question: { findMany: async () => [] },
      importBatch: { create: async ({ data }: any) => { saved = data; return { ...data, id: 'batch-id' }; } },
    };
    const service = new ImportService(prisma as any, { log: async () => {} } as any, {} as any);
    const csv = '\uFEFFref_id,subject,type,difficulty,question_en,option_a_en,option_b_en,option_c_en,option_d_en,correct\n' +
      'Q-1,reasoning,MCQ_SINGLE,MEDIUM,001,001,1e3,2024-01-02,1-2,A\n';
    const result = await service.validate({ originalname: 'content.csv', buffer: Buffer.from(csv) }, undefined, { id: 'admin' } as any);
    expect(result.errors).toEqual([]);
    expect(saved.rows[0].input.textEn).toBe('001');
    expect(saved.rows[0].input.options.map((o: any) => o.textEn)).toEqual(['001', '1e3', '2024-01-02', '1-2']);
    expect(saved.rows[0].input.correctLabels).toEqual(['A']);
  });

  it('resolves an exact topic slug before another topic with the same display name', async () => {
    let saved: any;
    const prisma = {
      exam: { findMany: async () => [] },
      subject: { findMany: async () => [{ id: 'biology-id', slug: 'biology', nameEn: 'Biology' }] },
      topic: { findMany: async () => [
        { id: 'botany-id', subjectId: 'biology-id', slug: 'botany-ecosystem', nameEn: 'Ecosystem' },
        { id: 'iat-id', subjectId: 'biology-id', slug: 'ecosystem', nameEn: 'Ecosystem' },
      ] },
      question: { findMany: async () => [] },
      importBatch: { create: async ({ data }: any) => { saved = data; return { ...data, id: 'batch-id' }; } },
    };
    const service = new ImportService(prisma as any, { log: async () => {} } as any, {} as any);
    const csv = 'subject,topic,type,difficulty,question_en,option_a_en,option_b_en,correct\n' +
      'biology,ecosystem,MCQ_SINGLE,MEDIUM,Which ecosystem?,Forest,Desert,A\n';
    const result = await service.validate({ originalname: 'topics.csv', buffer: Buffer.from(csv) }, undefined, { id: 'admin' } as any);
    expect(result.errors).toEqual([]);
    expect(saved.rows[0].input.topicId).toBe('iat-id');
  });

  it('does NOT call storage.saveImage() during validate(), and DOES deduplicate and save during commit()', async () => {
    const prisma = makeMockPrisma();
    const storage = {
      saveImage: jest.fn(async (name: string) => `http://localhost:4000/uploads/questions/saved-${name}`),
    };
    const service = new ImportService(prisma, { log: async () => {} } as any, storage as any);

    const zip = new AdmZip();
    zip.addFile('diagram.png', VALID_PNG);
    const csv =
      'ref_id,subject,type,difficulty,question_en,option_a_en,option_b_en,correct,question_image,option_a_image\n' +
      'IMG-1,reasoning,MCQ_SINGLE,EASY,Look at diagram,Yes,No,A,diagram.png,\n' +
      'IMG-2,reasoning,MCQ_SINGLE,EASY,Pick matching image,,Text B,B,,diagram.png\n';

    const validated = await service.validate(
      { originalname: 'imgs.csv', buffer: Buffer.from(csv) },
      { originalname: 'imgs.zip', buffer: zip.toBuffer() },
      { id: 'admin-1', type: 'ADMIN' } as any,
    );

    expect(validated.errors).toEqual([]);
    expect(validated.validRows).toBe(2);
    expect(storage.saveImage).not.toHaveBeenCalled();

    const committed = await service.commit(validated.id, { id: 'admin-1', type: 'ADMIN' } as any);
    expect(committed).toEqual({ id: validated.id, status: 'IMPORTED', created: 2, updated: 0 });
    expect(storage.saveImage).toHaveBeenCalledTimes(1);
    expect(storage.saveImage).toHaveBeenCalledWith('diagram.png', VALID_PNG, 'questions');

    const [q1, q2] = prisma.__createdQuestions;
    expect(q1.imageUrl).toBe('http://localhost:4000/uploads/questions/saved-diagram.png');
    expect(q1.status).toBe('DRAFT');
    expect(q1.contentVerified).toBe(false);
    expect(q1.publishEligible).toBe(false);
    expect(q1.licenceStatus).toBe('UNVERIFIED');
    expect(q1.contentBlocks.some((b: any) => b.type === 'image' && b.url === 'http://localhost:4000/uploads/questions/saved-diagram.png')).toBe(true);
    expect(q2.options.create[0].imageUrl).toBe('http://localhost:4000/uploads/questions/saved-diagram.png');
  });

  it('rejects invalid image magic bytes during validate() without writing any files', async () => {
    const prisma = makeMockPrisma();
    const storage = { saveImage: jest.fn() };
    const service = new ImportService(prisma, { log: async () => {} } as any, storage as any);

    const zip = new AdmZip();
    zip.addFile('fake.png', Buffer.from('definitely not a png image!'));
    const csv =
      'ref_id,subject,type,difficulty,question_en,option_a_en,option_b_en,correct,question_image\n' +
      'BAD-1,reasoning,MCQ_SINGLE,EASY,Question?,A1,B1,A,fake.png\n';

    const validated = await service.validate(
      { originalname: 'bad.csv', buffer: Buffer.from(csv) },
      { originalname: 'bad.zip', buffer: zip.toBuffer() },
      { id: 'admin-1', type: 'ADMIN' } as any,
    );

    expect(validated.validRows).toBe(0);
    expect(validated.errorRows).toBe(1);
    expect(validated.errors[0].messages).toContain('Invalid image file contents');
    expect(storage.saveImage).not.toHaveBeenCalled();
  });

  it('supports chapter, subtopic, content_blocks, and normalized answer_spec through validate and commit', async () => {
    const prisma = makeMockPrisma({
      subject: { findMany: async () => [{ id: 'phy-id', slug: 'physics', nameEn: 'Physics' }] },
      chapter: {
        findMany: async () => [{ id: 'ch-electro', subjectId: 'phy-id', slug: 'electrostatics', nameEn: 'Electrostatics' }],
        upsert: async ({ create }: any) => ({ id: 'ch-new', ...create }),
      },
      topic: {
        findMany: async () => [{ id: 'top-pot', subjectId: 'phy-id', chapterId: 'ch-electro', slug: 'electric-potential', nameEn: 'Electric Potential' }],
        upsert: async ({ create }: any) => ({ id: 'top-new', ...create }),
      },
      subtopic: {
        findMany: async () => [],
        upsert: async ({ create }: any) => ({ id: 'sub-eq', ...create }),
      },
    });
    const service = new ImportService(prisma, { log: async () => {} } as any, { saveImage: jest.fn() } as any);

    const blocksJson = JSON.stringify([{ type: 'text', text: 'Find V:' }, { type: 'math', latex: 'x^2 = 9', display: false }]);
    const specJson = JSON.stringify({ kind: 'NUMERIC_DISJOINT', intervals: [{ min: -3.05, max: -2.95 }, { min: 2.95, max: 3.05 }] });
    const csv = [
      'ref_id,subject,chapter,topic,subtopic,type,difficulty,question_en,correct,content_blocks,answer_spec',
      `NUM-1,physics,electrostatics,electric-potential,Equipotential Surfaces,NUMERIC,HARD,"Find V: $x^2=9$",3,"${blocksJson.replace(/"/g, '""')}","${specJson.replace(/"/g, '""')}"`,
    ].join('\n');

    const validated = await service.validate({ originalname: 'rich.csv', buffer: Buffer.from(csv) }, undefined, { id: 'admin' } as any);
    expect(validated.errors).toEqual([]);
    await service.commit(validated.id, { id: 'admin', type: 'ADMIN' } as any);

    const q = prisma.__createdQuestions[0];
    expect(q.chapterId).toBe('ch-electro');
    expect(q.topicId).toBe('top-pot');
    expect(q.subtopicId).toBe('sub-eq');
    expect(q.contentBlocks).toEqual([{ type: 'text', text: 'Find V:' }, { type: 'math', latex: 'x^2 = 9', display: false }]);
    expect(q.answerSpec).toEqual({
      kind: 'NUMERIC_DISJOINT',
      ranges: [
        { min: -3.05, max: -2.95, inclusive: true },
        { min: 2.95, max: 3.05, inclusive: true },
      ],
    });
  });

  it('normalizes v5 answerSpec variants into shared AnswerSpec contracts', () => {
    expect(normalizeAnswerSpec({ kind: 'MCQ_SINGLE', correctLabels: ['b'] }).spec).toEqual({ kind: 'SINGLE', correctLabel: 'B' });
    expect(normalizeAnswerSpec({ kind: 'MCQ_MULTI', correctLabels: ['a', 'c'] }).spec).toEqual({ kind: 'MULTI', correctLabels: ['A', 'C'] });
    expect(normalizeAnswerSpec({ kind: 'NUMERIC_RANGE', min: 0.62, max: 0.63 }).spec).toEqual({
      kind: 'NUMERIC_RANGE',
      min: 0.62,
      max: 0.63,
      inclusive: true,
    });
    expect(normalizeAnswerSpec({ kind: 'NUMERIC_MULTI', values: [2.35, 2.36] }).spec).toEqual({
      kind: 'NUMERIC_MULTI',
      values: [2.35, 2.36],
    });
    expect(
      normalizeAnswerSpec({
        kind: 'NUMERIC_DISJOINT',
        intervals: [{ min: -29.95, max: -29.8 }, { min: 29.8, max: 29.95 }],
      }).spec,
    ).toEqual({
      kind: 'NUMERIC_DISJOINT',
      ranges: [
        { min: -29.95, max: -29.8, inclusive: true },
        { min: 29.8, max: 29.95, inclusive: true },
      ],
    });
  });
});
