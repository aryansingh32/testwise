/** Dry run by default. --apply writes missing taxonomy only; never seeds or approves questions. */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { PrismaClient } from '@prisma/client';
async function main() {
  const file = process.argv.find(x => x.endsWith('taxonomy.json')) ?? '../../data/question-bank-v4/taxonomy.json';
  const data = JSON.parse(readFileSync(resolve(file), 'utf8'));
  console.log(`Taxonomy: ${data.exams.length} exams, ${data.subjects.length} subjects, ${data.topics.length} chapters.`);
  if (!process.argv.includes('--apply')) { console.log('Dry run only. --apply creates missing entries in DATABASE_URL.'); return; }
  const prisma = new PrismaClient();
  try {
    await prisma.$transaction(async tx => {
      for (const e of data.exams) await tx.exam.upsert({ where: { slug: e.slug }, update: {}, create: e });
      for (const s of data.subjects) await tx.subject.upsert({ where: { slug: s.slug }, update: {}, create: s });
      for (const t of data.topics) {
        const s = await tx.subject.findUniqueOrThrow({ where: { slug: t.subject } });
        await tx.topic.upsert({ where: { subjectId_slug: { subjectId: s.id, slug: t.slug } }, update: {}, create: { subjectId: s.id, slug: t.slug, nameEn: t.nameEn, nameHi: t.nameHi } });
      }
    }, { timeout: 120000 });
  } finally { await prisma.$disconnect(); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
