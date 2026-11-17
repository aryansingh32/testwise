/** Exercise the real ExcelJS reader, questionSchema and ImportService without DB/network writes. */
import { readFileSync, readdirSync, writeFileSync } from 'fs';
import { resolve, join } from 'path';
import { ImportService } from '../src/questions/import.service';

async function main() {
  const dir = resolve(process.argv[2] ?? '../../data/question-bank-v4');
  const taxonomy = JSON.parse(readFileSync(join(dir, 'taxonomy.json'), 'utf8'));
  const exams = taxonomy.exams.map((x: any) => ({ ...x, id: x.slug }));
  const subjects = taxonomy.subjects.map((x: any) => ({ ...x, id: x.slug }));
  const topics = taxonomy.topics.map((x: any) => ({ ...x, id: `${x.subject}:${x.slug}`, subjectId: x.subject }));
  const prisma = {
    exam: { findMany: async () => exams }, subject: { findMany: async () => subjects },
    topic: { findMany: async () => topics }, question: { findMany: async () => [] },
    importBatch: { create: async ({ data }: any) => ({ ...data, id: 'offline-validation' }) },
  };
  const service = new ImportService(prisma as any, { log: async () => {} } as any,
    { saveImage: async (name: string, bytes: Buffer) => {
      if (!/\.(png|jpe?g|webp|gif)$/i.test(name) || bytes.length > 5 * 1024 * 1024) throw new Error('Unsupported image type or size');
      return `/uploads/questions/${name}`;
    } } as any);
  const results = [];
  const sheetDir = join(dir, process.argv.includes('--bilingual') ? 'bilingual' : 'bulk');
  for (const file of readdirSync(sheetDir).filter(f => f.endsWith('.csv') && (!process.argv.includes('--images-only') || f.startsWith('with-images'))).sort()) {
    const imagePath = join(dir, 'bulk', file.replace(/\.csv$/, '.zip'));
    const images = file.startsWith('with-images') ? { originalname: 'images.zip', buffer: readFileSync(imagePath) } : undefined;
    const r = await service.validate({ originalname: file, buffer: readFileSync(join(sheetDir, file)) }, images, { id: 'offline', type: 'ADMIN' } as any);
    results.push({ file, total: r.totalRows, valid: r.validRows, errors: r.errors, newTopics: r.newTopics });
    console.log(`${file}: ${r.validRows}/${r.totalRows} valid`);
  }
  writeFileSync(join(dir, process.argv.includes('--bilingual') ? 'bilingual-validation.json' : process.argv.includes('--images-only') ? 'image-validation.json' : 'validation.json'), JSON.stringify(results, null, 2) + '\n');
  if (results.some(r => r.errors.length || r.newTopics.length)) process.exitCode = 1;
}
main().catch(e => { console.error(e); process.exitCode = 1; });
