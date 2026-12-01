import { ImportService } from './import.service';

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

});
