/**
 * Seeds REAL exam questions from openly licensed datasets (see scripts/fetch-real-questions.py):
 *   - JEE Advanced 2016-2023 (JEEBench, MIT)            -> one PREVIOUS_YEAR test per paper
 *   - AIIMS / NEET-PG (MedMCQA, Apache-2.0)             -> subject-wise practice tests
 * Safe to re-run: questions are keyed by refId, tests by title, series by slug. Existing rows are never overwritten.
 * Usage: pnpm --filter @testwise/api seed:real
 */
import { type Prisma } from '@prisma/client';
import { L, createQuestion, ensureSeries, ensureTest, prisma, slugify as slug, subjectId } from './content/db';
import { readFileSync } from 'fs';
import { join } from 'path';

try { process.loadEnvFile('.env'); } catch { /* env provided by the platform */ }
const data = <T,>(f: string): T => JSON.parse(readFileSync(join(__dirname, 'content', 'data', f), 'utf8'));

interface Jee { src: string; idx: number; subject: string; type: 'MCQ_SINGLE' | 'MCQ_MULTI' | 'NUMERIC'; question: string; options?: string[]; correct: string[] | number }
interface Med { subject: string; topic: string | null; question: string; options: string[]; correct: string; exp: string }

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_SEED !== 'true') {
    throw new Error('Refusing to run development seed-real in production (set ALLOW_PROD_SEED=true only if intentional).');
  }
  // ------------------------------------------------------------ JEE Advanced
  const jeeAdv = await prisma.exam.upsert({
    where: { slug: 'jee-advanced' }, update: {},
    create: { slug: 'jee-advanced', nameEn: 'JEE Advanced', nameHi: 'जेईई एडवांस्ड', category: 'COMPETITIVE', icon: 'atom', color: '#6366F1', sortOrder: 3 },
  });
  const subj = { physics: await subjectId('physics', 'Physics'), chemistry: await subjectId('chemistry', 'Chemistry'), mathematics: await subjectId('mathematics', 'Mathematics') };
  const jee = data<Jee[]>('jee-advanced.json');
  const papers = new Map<string, { subject: keyof typeof subj; id: string }[]>();
  for (const q of jee) {
    const multi = q.type === 'MCQ_MULTI';
    const refId = `JEEADV-${q.src.replace(/JEE Adv |Paper /g, '').replace(/\s+/g, '')}-${q.subject.slice(0, 3).toUpperCase()}-${q.idx}`;
    const id = await createQuestion({
      refId, type: q.type, difficulty: 'HARD', status: 'APPROVED', examId: jeeAdv.id, subjectId: subj[q.subject as keyof typeof subj],
      textEn: q.question, correctLabels: Array.isArray(q.correct) ? q.correct : [], correctNumeric: typeof q.correct === 'number' ? q.correct : null,
      numericTolerance: typeof q.correct === 'number' ? 0.01 : null, marks: multi ? 4 : 3, negativeMarks: q.type === 'NUMERIC' ? 0 : multi ? 2 : 1,
      tags: ['pyq', q.src], source: `${q.src} (via JEEBench, IIT Delhi DAIR)`, licence: 'Dataset: MIT. Questions © the JEE Advanced organising institute; used for non-commercial practice.',
    }, (q.options ?? []).map((t, i) => [L[i], t] as [string, string]));
    const list = papers.get(q.src) ?? [];
    list.push({ subject: q.subject as keyof typeof subj, id });
    papers.set(q.src, list);
  }
  const jeeTests: string[] = [];
  for (const [src, qs] of [...papers].sort(([a], [b]) => a.localeCompare(b))) {
    const title = `${src.replace('JEE Adv', 'JEE Advanced')} – Previous Year`;
    const sections = (['physics', 'chemistry', 'mathematics'] as const).map((s) => ({ en: s[0].toUpperCase() + s.slice(1), ids: qs.filter((x) => x.subject === s).map((x) => x.id) })).filter((s) => s.ids.length);
    const t = await ensureTest(title, {
      titleHi: null, examId: jeeAdv.id, kind: 'PREVIOUS_YEAR', durationMinutes: Math.max(30, Math.ceil(qs.length * 3)), answerKeyPolicy: 'ON_SUBMIT',
      instructionsEn: `Real ${src} questions. Questions that depend on figures or tables are not included, so this is a partial paper. Multiple-correct questions have no partial marking here: all correct options are needed.`,
    }, sections);
    jeeTests.push(t.id);
  }
  await ensureSeries({
    slug: 'jee-advanced-pyq-2016-2023', titleEn: 'JEE Advanced Previous Year Papers 2016–2023', examId: jeeAdv.id, pricePaise: 0, validityDays: 365, color: '#6366F1', badgeEn: 'Real PYQs',
    descriptionEn: 'Actual JEE Advanced questions from 2016 to 2023, paper by paper, with instant answer keys.',
    features: [{ en: 'Real questions from 8 years of papers', hi: '8 वर्षों के प्रश्न-पत्रों से वास्तविक प्रश्न' }, { en: 'Single, multiple-correct and numeric answers', hi: 'एकल, बहु-सही और संख्यात्मक उत्तर' }],
  }, jeeTests);

  // ------------------------------------------------------------ AIIMS / NEET-PG
  const neetPg = await prisma.exam.upsert({
    where: { slug: 'neet-pg' }, update: {},
    create: { slug: 'neet-pg', nameEn: 'NEET PG / AIIMS PG', nameHi: 'नीट पीजी / एम्स पीजी', category: 'COMPETITIVE', icon: 'stethoscope', color: '#DC2626', sortOrder: 5 },
  });
  const med = data<Med[]>('medmcqa.json');
  const bySubject = new Map<string, string[]>();
  let n = 0;
  for (const q of med) {
    const sid = await subjectId(slug(q.subject), q.subject);
    const id = await createQuestion({
      refId: `MEDMCQA-${slug(q.subject)}-${String(++n).padStart(4, '0')}`, type: 'MCQ_SINGLE', difficulty: 'MEDIUM', status: 'APPROVED', examId: neetPg.id, subjectId: sid,
      textEn: q.question, correctLabels: [q.correct], solutionEn: q.exp, marks: 4, negativeMarks: 1, tags: ['pyq', ...(q.topic ? [q.topic.slice(0, 40)] : [])],
      source: 'MedMCQA (AIIMS / NEET-PG question banks)', licence: 'Dataset: Apache-2.0 (Pal et al., CHIL 2022). Underlying questions © the respective exam bodies.',
    }, q.options.map((t, i) => [L[i], t] as [string, string]));
    bySubject.set(q.subject, [...(bySubject.get(q.subject) ?? []), id]);
  }
  const medTests: string[] = [];
  for (const [s, ids] of [...bySubject].sort(([a], [b]) => a.localeCompare(b))) {
    for (let part = 0; part * 30 < ids.length; part++) {
      const chunk = ids.slice(part * 30, part * 30 + 30);
      if (chunk.length < 10) continue;
      const t = await ensureTest(`${s} – Previous Year Questions Set ${part + 1}`, {
        examId: neetPg.id, kind: 'PREVIOUS_YEAR', durationMinutes: Math.ceil(chunk.length * 1.2), answerKeyPolicy: 'ON_SUBMIT',
        instructionsEn: 'Questions from AIIMS / NEET-PG style question banks (postgraduate medical entrance). +4 for a correct answer, −1 for a wrong one.',
      }, [{ en: s, ids: chunk }]);
      medTests.push(t.id);
    }
  }
  await ensureSeries({
    slug: 'neet-pg-subject-wise-pyq', titleEn: 'NEET PG / AIIMS PG Subject-wise PYQs', examId: neetPg.id, pricePaise: 0, validityDays: 365, color: '#DC2626', badgeEn: 'Real PYQs',
    descriptionEn: '1,200 real postgraduate medical entrance questions across 20 subjects, each with an explanation.',
    features: [{ en: '20 subjects, 40 timed sets', hi: '20 विषय, 40 समयबद्ध सेट' }, { en: 'Explanation with every answer', hi: 'हर उत्तर के साथ व्याख्या' }],
  }, medTests);

  console.log(`Real content: ${jee.length} JEE Advanced + ${med.length} medical questions, ${jeeTests.length + medTests.length} tests.`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
