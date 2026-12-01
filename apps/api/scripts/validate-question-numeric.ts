/** Check every mapped source interval against the actual pure scoring function. No DB access. */
import { readFileSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { scoreQuestion } from '../src/attempts/scoring';
const dir = resolve(process.argv[2]);
const cases = JSON.parse(readFileSync(join(dir, 'numeric-cases.json'), 'utf8'));
let checks = 0;
for (const c of cases) {
  const q = { id: c.refId, type: 'NUMERIC', correctNumeric: c.answer, numericTolerance: c.tolerance, marks: 1, negativeMarks: 0 } as any;
  const delta = Math.max(1e-6, Math.abs(c.hi) * 1e-10, Math.abs(c.lo) * 1e-10);
  for (const [value, expected] of [[c.lo, true], [c.hi, true], [c.answer, true], [c.lo - delta, false], [c.hi + delta, false]]) {
    const actual = scoreQuestion(q, { questionId: c.refId, selectedLabels: [], numericValue: value as number }, 'ALL_OR_NOTHING');
    if (actual.isCorrect !== expected) throw new Error(`Scoring changed interval ${c.refId}: ${value}`);
    checks++;
  }
}
const result = { status: 'PASS', intervals: cases.length, endpointAndOutsideChecks: checks, scorerEpsilon: 1e-9 };
writeFileSync(join(dir, 'numeric-scoring-validation.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
