/** Real importer validation with isolated DB/storage stubs and per-row round-trip hashes. */
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from 'fs';
import { createHash } from 'crypto';
import { resolve, join } from 'path';
import { ImportService } from '../src/questions/import.service';
import { examSchema, subjectSchema, topicSchema } from '@testwise/shared';

async function main() {
  const dir = resolve(process.argv[2] ?? '../../data/question-bank-v4');
  const taxonomy = JSON.parse(readFileSync(join(dir, 'taxonomy.json'), 'utf8'));
  const exams = taxonomy.exams.map((x: any) => ({ ...examSchema.parse(x), id: x.slug }));
  const subjects = taxonomy.subjects.map((x: any) => ({ ...subjectSchema.parse(x), id: x.slug }));
  const topics = taxonomy.topics.map((x: any) => ({ ...topicSchema.parse({ ...x, subjectId: x.subject }), id: `${x.subject}:${x.slug}` }));
  const subjectsById = new Set(subjects.map((x: any) => x.id));
  if (topics.some((x: any) => !subjectsById.has(x.subjectId))) throw new Error('Orphan topic');
  if (new Set(topics.map((x: any) => x.id)).size !== topics.length) throw new Error('Duplicate topic key');
  let captured: any[] = [];
  const prisma = {
    exam: { findMany: async () => exams }, subject: { findMany: async () => subjects },
    topic: { findMany: async () => topics }, question: { findMany: async () => [] },
    importBatch: { create: async ({ data }: any) => { captured = data.rows; return { ...data, id: 'offline-validation' }; } },
  };
  const service = new ImportService(prisma as any, { log: async () => {} } as any,
    { saveImage: async (name: string, bytes: Buffer) => {
      if (!/\.(png|jpe?g|webp|gif)$/i.test(name) || bytes.length > 5 * 1024 * 1024) throw new Error('Unsupported image type or size');
      return `/uploads/questions/${name}`;
    } } as any);
  const results = [];
  const mode = process.argv.includes('--xlsx') ? 'xlsx' : process.argv.includes('--bilingual') ? 'bilingual' : process.argv.includes('--images-only') ? 'image' : process.argv.includes('--text-only') ? 'text' : 'all';
  const sheetDir = join(dir, mode === 'xlsx' ? 'xlsx' : mode === 'bilingual' ? 'bilingual' : 'bulk');
  const roundTripFile = join(dir, `${mode}-roundtrip.jsonl`);
  writeFileSync(roundTripFile, '');
  const seen = new Set<string>();
  const files = readdirSync(sheetDir).filter(f => f.endsWith(mode === 'xlsx' ? '.xlsx' : '.csv') && (mode !== 'image' || f.startsWith('with-images')) && (mode !== 'text' || !f.startsWith('with-images'))).sort();
  if (!files.length) throw new Error('No bulk CSVs found');
  for (const file of files) {
    const imagePath = join(dir, 'bulk', file.replace(/\.(csv|xlsx)$/, '.zip'));
    const buffer = readFileSync(join(sheetDir, file));
    if (buffer.length > 50 * 1024 * 1024) throw new Error(`Sheet exceeds upload size: ${file}`);
    const images = file.startsWith('with-images') ? { originalname: 'images.zip', buffer: readFileSync(imagePath) } : undefined;
    if (images && images.buffer.length > 50 * 1024 * 1024) throw new Error(`ZIP exceeds upload size: ${file}`);
    const r = await service.validate({ originalname: file, buffer }, images, { id: 'offline', type: 'ADMIN' } as any);
    const lines = [];
    for (const { input: q } of captured) {
      if (seen.has(q.refId)) throw new Error(`Duplicate across batches: ${q.refId}`);
      seen.add(q.refId);
      const text = [q.refId, q.type, q.difficulty, q.textEn, q.textHi ?? '', q.solutionEn ?? '', q.solutionHi ?? '',
        q.options.map((o: any) => [o.label, o.textEn, o.textHi ?? '']), q.tags, q.source ?? '', q.licence ?? '', q.examId, q.subjectId, q.topicId,
        q.imageUrl ?? '', q.solutionImageUrl ?? ''];
      lines.push(JSON.stringify({ file, refId: q.refId, textHash: createHash('sha256').update(JSON.stringify(text)).digest('hex'),
        correctLabels: q.correctLabels, correctNumeric: q.correctNumeric, numericTolerance: q.numericTolerance,
        marks: q.marks, negativeMarks: q.negativeMarks, classLevel: q.classLevel }));
    }
    appendFileSync(roundTripFile, lines.join('\n') + '\n');
    results.push({ file, total: r.totalRows, valid: r.validRows, errors: r.errors, newTopics: r.newTopics });
    console.log(`${file}: ${r.validRows}/${r.totalRows} valid`);
  }
  writeFileSync(join(dir, mode === 'xlsx' ? 'xlsx-validation.json' : mode === 'bilingual' ? 'bilingual-validation.json' : mode === 'image' ? 'image-validation.json' : mode === 'text' ? 'text-validation.json' : 'validation.json'), JSON.stringify(results, null, 2) + '\n');
  if (results.some(r => r.errors.length || r.newTopics.length)) process.exitCode = 1;
}
main().catch(e => { console.error(e); process.exitCode = 1; });
