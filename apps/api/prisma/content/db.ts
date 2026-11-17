import { PrismaClient, type Prisma } from '@prisma/client';

/** Shared write helpers for the content seeders. All of them are idempotent: existing rows are never overwritten. */
export const prisma = new PrismaClient();
export const L = ['A', 'B', 'C', 'D', 'E', 'F'];
export const slugify = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export async function subjectId(slug: string, nameEn: string, nameHi?: string) {
  return (await prisma.subject.upsert({ where: { slug }, create: { slug, nameEn, nameHi }, update: {} })).id;
}

export async function topicId(subject: string, slug: string, nameEn: string, nameHi?: string) {
  return (await prisma.topic.upsert({ where: { subjectId_slug: { subjectId: subject, slug } }, create: { subjectId: subject, slug, nameEn, nameHi }, update: {} })).id;
}

export async function createQuestion(q: Prisma.QuestionUncheckedCreateInput, options: [string, string, (string | null)?][]) {
  const existing = await prisma.question.findUnique({ where: { refId: q.refId! }, select: { id: true } });
  if (existing) return existing.id;
  return (await prisma.question.create({
    data: { ...q, options: { create: options.map(([label, textEn, textHi], i) => ({ label, textEn, textHi: textHi ?? null, sortOrder: i })) } },
    select: { id: true },
  })).id;
}

export async function ensureTest(titleEn: string, opts: Omit<Prisma.TestUncheckedCreateInput, 'titleEn'>, sections: { en: string; ids: string[] }[]) {
  const found = await prisma.test.findFirst({ where: { titleEn } });
  if (found) return found;
  const t = await prisma.test.create({ data: { ...opts, titleEn, status: 'PUBLISHED', publishedAt: new Date() } });
  for (const [si, s] of sections.entries()) {
    const sec = await prisma.testSection.create({ data: { testId: t.id, titleEn: s.en, sortOrder: si } });
    await prisma.testQuestion.createMany({ data: s.ids.map((questionId, i) => ({ testId: t.id, sectionId: sec.id, questionId, sortOrder: i })), skipDuplicates: true });
  }
  return t;
}

export async function ensureSeries(s: Omit<Prisma.TestSeriesUncheckedCreateInput, 'status'>, testIds: string[]) {
  const series = await prisma.testSeries.upsert({ where: { slug: s.slug }, create: { ...s, status: 'PUBLISHED' }, update: {} });
  await prisma.seriesTest.createMany({ data: testIds.map((testId, i) => ({ seriesId: series.id, testId, sortOrder: i, freePreview: i < 2 })), skipDuplicates: true });
}
