import { createHash } from 'crypto';
import type { FrozenPaper } from '../attempts/scoring';

/** Display letters change with option shuffling. Compare the frozen option content instead. */
export function canonicalLabels(paper: FrozenPaper, questionId: string, labels: string[], attemptId: string): string[] {
  const q = paper.questions.find((item) => item.id === questionId);
  return labels.map((label) => {
    const option = q?.options.find((item) => item.label === label);
    if (!option) return `unmapped:${attemptId}:${questionId}:${label}`;
    return createHash('sha256').update(JSON.stringify([option.textEn, option.textHi ?? null])).digest('hex');
  });
}
