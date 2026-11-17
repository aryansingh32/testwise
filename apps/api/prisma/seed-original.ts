/**
 * Seeds ORIGINAL (Testwise-authored) practice questions, each with a computed or checked answer:
 *   - Classes 8-12 following the CBSE (NCERT) and ICSE/ISC syllabi: Maths, Physics, Chemistry, Biology, chapter-wise
 *   - SSC CGL / CHSL, Banking and Railway quantitative aptitude, including bar-chart data-interpretation figures
 * These are NOT past papers and are labelled "Testwise original". Figures are drawn as SVG and stored as PNG images.
 * Idempotent: questions by refId, tests by title, series by slug.   Usage: pnpm --filter @testwise/api seed:original
 */
import { Resvg } from '@resvg/resvg-js';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { Prisma } from '@prisma/client';
import { makeRng, type GenQ } from './content/core';
import { figureQuestions } from './content/figures';
import { quantQuestions } from './content/quant';
import { schoolQuestions } from './content/school';
import { applySyllabus, boardLabel, slug } from './content/syllabus';
import { L, createQuestion, ensureSeries, ensureTest, prisma, subjectId, topicId } from './content/db';

try { process.loadEnvFile('.env'); } catch { /* env provided by the platform */ }

const EXAMS: Record<string, [string, string, 'SCHOOL' | 'COMPETITIVE', string, string]> = {
  'class-8': ['Class 8', 'कक्षा 8', 'SCHOOL', 'school', '#F97316'], 'class-9': ['Class 9', 'कक्षा 9', 'SCHOOL', 'school', '#EC4899'],
  'class-10': ['Class 10', 'कक्षा 10', 'SCHOOL', 'school', '#F97316'], 'class-11': ['Class 11', 'कक्षा 11', 'SCHOOL', 'graduation', '#0EA5E9'],
  'class-12': ['Class 12', 'कक्षा 12', 'SCHOOL', 'graduation', '#14B8A6'], 'ssc-cgl': ['SSC CGL', 'एसएससी सीजीएल', 'COMPETITIVE', 'briefcase', '#F59E0B'],
  'ssc-chsl': ['SSC CHSL', 'एसएससी सीएचएसएल', 'COMPETITIVE', 'briefcase', '#D97706'], banking: ['Banking', 'बैंकिंग', 'COMPETITIVE', 'landmark', '#10B981'],
  railway: ['Railway', 'रेलवे', 'COMPETITIVE', 'train', '#0EA5E9'],
};
const SUBJECTS: Record<string, [string, string]> = {
  mathematics: ['Mathematics', 'गणित'], physics: ['Physics', 'भौतिकी'], chemistry: ['Chemistry', 'रसायन विज्ञान'], biology: ['Biology', 'जीव विज्ञान'], 'quantitative-aptitude': ['Quantitative Aptitude', 'मात्रात्मक योग्यता'],
};
// marks / negative marks per exam
const MARKS: Record<string, [number, number]> = { 'ssc-cgl': [2, 0.5], 'ssc-chsl': [2, 0.5], banking: [1, 0.25], railway: [1, 0.33] };
const UPLOADS = join(process.cwd(), 'uploads', 'questions');
const BASE = process.env.PUBLIC_BASE_URL ?? '';

function renderFigure(key: string, svg: string) {
  mkdirSync(UPLOADS, { recursive: true });
  const name = `fig-${key}.png`;
  writeFileSync(join(UPLOADS, name), new Resvg(svg, { font: { loadSystemFonts: true }, fitTo: { mode: 'width', value: 720 } }).render().asPng());
  return `${BASE}/uploads/questions/${name}`;
}

async function main() {
  const examIds: Record<string, string> = {};
  let order = 20;
  for (const [s, [en, hi, category, icon, color]] of Object.entries(EXAMS)) {
    examIds[s] = (await prisma.exam.upsert({ where: { slug: s }, update: {}, create: { slug: s, nameEn: en, nameHi: hi, category, icon, color, sortOrder: order++ } })).id;
  }
  const subjIds: Record<string, string> = {};
  for (const [s, [en, hi]] of Object.entries(SUBJECTS)) subjIds[s] = await subjectId(s, en, hi);

  const all = [...schoolQuestions, ...figureQuestions, ...quantQuestions].map(applySyllabus);
  const topicCache = new Map<string, string>();
  const made: { q: GenQ; id: string }[] = [];

  for (const q of all) {
    const tk = `${q.subject}/${q.topic[0]}`;
    if (!topicCache.has(tk)) topicCache.set(tk, await topicId(subjIds[q.subject], q.topic[0], q.topic[1], q.topic[2]));
    const rng = makeRng(q.key);
    const order = rng.shuffle([0, 1, 2, 3].slice(0, q.opts!.length));
    const opts = order.map((i) => q.opts![i]);
    const correct = L[order.indexOf(0)];
    const [marks, neg] = q.classLevel ? [1, 0] : MARKS[q.exam] ?? [1, 0];
    const imageUrl = q.fig ? renderFigure(q.key, q.fig) : null;
    const data: Prisma.QuestionUncheckedCreateInput = {
      refId: `TW-${q.key}`, type: 'MCQ_SINGLE', difficulty: q.diff, status: 'APPROVED', examId: examIds[q.exam], subjectId: subjIds[q.subject], topicId: topicCache.get(tk),
      classLevel: q.classLevel ?? null, textEn: q.en, textHi: q.hi ?? null, solutionEn: q.sol ?? null, solutionHi: q.solHi ?? null, imageUrl,
      correctLabels: [correct], marks, negativeMarks: neg, tags: ['original', 'practice', ...q.tags],
      source: 'Testwise original', licence: 'Original content © Testwise',
    };
    const id = await createQuestion(data, opts.map((t, i) => [L[i], t] as [string, string]));
    made.push({ q, id });
  }

  // ---- Tests: chapter-wise for school classes, sectional sets for competitive exams
  const SIZE = 15;
  const groups = new Map<string, { q: GenQ; id: string }[]>();
  const push = (k: string, x: { q: GenQ; id: string }) => groups.set(k, [...(groups.get(k) ?? []), x]);
  for (const x of made) {
    if (x.q.classLevel) push(`${x.q.exam}|${x.q.subject}|${x.q.topic[1]}`, x);
    else push(`${x.q.exam}|${x.q.subject}|`, x);
  }
  const tests: Record<string, string[]> = {};
  const addTests = async (exam: string, title: string, items: { q: GenQ; id: string }[], kind: 'PRACTICE' | 'SECTIONAL', minutes: number, instructions: string) => {
    const [marks] = items[0].q.classLevel ? [1] : MARKS[exam] ?? [1];
    void marks;
    const t = await ensureTest(title, { examId: examIds[exam], kind, durationMinutes: minutes, answerKeyPolicy: 'ON_SUBMIT', instructionsEn: instructions }, [{ en: SUBJECTS[items[0].q.subject][0], ids: items.map((x) => x.id) }]);
    (tests[exam] ??= []).push(t.id);
  };
  for (const [key, items] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    const [exam, subject, chapter] = key.split('|');
    const examName = EXAMS[exam][0], subjName = SUBJECTS[subject][0];
    const rng = makeRng(key);
    if (chapter) {
      if (items.length < 6) continue; // rolled into the mixed set below
      const board = boardLabel(items.map((x) => x.q));
      const sets = Math.max(1, Math.round(items.length / SIZE));
      const shuffled = rng.shuffle(items);
      for (let s = 0; s < sets; s++) {
        const part = shuffled.filter((_, i) => i % sets === s);
        await addTests(exam, `${examName} ${subjName} – ${chapter}${sets > 1 ? ` (Set ${s + 1})` : ''} [${board}]`, part, 'PRACTICE', Math.max(10, Math.ceil(part.length * 1.5)), `Chapter practice following the ${board} syllabus. Original Testwise questions; each answer comes with a worked solution where applicable.`);
      }
    } else {
      const shuffled = rng.shuffle(items);
      for (let s = 0; s * 20 < shuffled.length; s++) {
        const part = shuffled.slice(s * 20, s * 20 + 20);
        if (part.length < 10) continue;
        await addTests(exam, `${examName} ${subjName} Practice Set ${s + 1}`, part, 'SECTIONAL', Math.ceil(part.length * 1.2), 'Sectional practice set. Original Testwise questions modelled on the exam pattern (not past papers). Negative marking applies.');
      }
    }
  }
  // school subject-level "mixed" tests: a full paper per class-subject drawn across chapters
  for (const exam of Object.keys(EXAMS).filter((e) => e.startsWith('class-'))) {
    for (const subject of Object.keys(SUBJECTS)) {
      const pool = made.filter((x) => x.q.exam === exam && x.q.subject === subject);
      if (pool.length < 20) continue;
      const rng = makeRng(`${exam}${subject}mixed`);
      for (let s = 0; s < Math.min(3, Math.floor(pool.length / 25)); s++) {
        const part = rng.shuffle(pool).slice(0, 25);
        await addTests(exam, `${EXAMS[exam][0]} ${SUBJECTS[subject][0]} – Full Chapter Mix ${s + 1} [CBSE & ICSE]`, part, 'PRACTICE', 40, 'Mixed questions from across the CBSE and ICSE syllabus for this class.');
      }
    }
  }
  const colors: Record<string, string> = Object.fromEntries(Object.entries(EXAMS).map(([k, v]) => [k, v[4]]));
  for (const [exam, ids] of Object.entries(tests)) {
    const school = exam.startsWith('class-');
    await ensureSeries({
      slug: `${exam}-${school ? 'cbse-icse-chapterwise' : 'original-practice'}`, titleEn: school ? `${EXAMS[exam][0]} CBSE & ICSE Chapter-wise Practice` : `${EXAMS[exam][0]} Practice Series`, examId: examIds[exam],
      pricePaise: 0, validityDays: 365, color: colors[exam], badgeEn: school ? 'CBSE · ICSE' : 'Practice',
      descriptionEn: school ? `Chapter-wise practice for ${EXAMS[exam][0]} aligned to the NCERT (CBSE) and ICSE syllabi, with figure-based questions and worked solutions.` : `Sectional practice sets for ${EXAMS[exam][0]} with solutions, including data-interpretation charts.`,
      features: [{ en: school ? 'Chapter-wise tests mapped to the syllabus' : 'Sectional sets with solutions', hi: school ? 'पाठ्यक्रम के अनुसार अध्याय-वार टेस्ट' : 'समाधान सहित सेक्शनल सेट' }, { en: 'Diagrams and charts in questions', hi: 'प्रश्नों में आकृतियाँ और चार्ट' }],
    }, ids);
  }
  console.log(`Original content: ${made.length} questions (${made.filter((x) => x.q.fig).length} with figures), ${Object.values(tests).flat().length} tests.`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
