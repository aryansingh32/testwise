import { canonicalLabels } from './canonical-answers';
import type { FrozenPaper } from '../attempts/scoring';
const paper = (swapped: boolean) => ({ questions: [{ id: 'q', options: swapped ? [{ label: 'B', textEn: 'Apple' }, { label: 'A', textEn: 'Orange' }] : [{ label: 'A', textEn: 'Apple' }, { label: 'B', textEn: 'Orange' }] }] }) as FrozenPaper;
it('matches the same chosen content across different displayed letters', () => {
  expect(canonicalLabels(paper(false), 'q', ['A'], 'one')).toEqual(canonicalLabels(paper(true), 'q', ['B'], 'two'));
});
it('does not flag matching letters that refer to different content', () => {
  expect(canonicalLabels(paper(false), 'q', ['A'], 'one')).not.toEqual(canonicalLabels(paper(true), 'q', ['A'], 'two'));
});
it('does not correlate unmapped answers from different attempts', () => {
  expect(canonicalLabels(paper(false), 'q', ['Z'], 'one')).not.toEqual(canonicalLabels(paper(false), 'q', ['Z'], 'two'));
});
