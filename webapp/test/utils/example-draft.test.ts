/** Turning feedback on a span into a draft example */
import { describe, expect, it } from 'vitest';
import { fillMetricsFromCorrection, getExampleDraft } from '../../src/utils/example-draft';
import { DEFAULT_DATASET_METRICS } from '../../src/common/defaultSystemMetrics';

const span = (id: string, attributes: any, parent?: string, start = 0): any => ({ id, trace: 't', parent, start, attributes });
const feedback = (value: number, extra: any = {}) => ({ 'gen_ai.evaluation.name': 'user_feedback', 'gen_ai.evaluation.score.value': value, ...extra });
const wrongTag = {
  'gen_ai.evaluation.explanation': 'Not a claim',
  'aiqa.feedback.field': 'tags',
  'aiqa.feedback.contains': ['no-claims'],
  'aiqa.feedback.not_contains': ['false-claim'],
};
const call = span('call', { input: 'hi', output: { tags: ['false-claim', 'news'], score: 3 } });

describe('getExampleDraft', () => {
  it('plain span: just the input', () => {
    expect(getExampleDraft(call, [call])).toEqual({ trace: 't', span: 'call', input: 'hi' });
  });

  it('feedback without its own input uses its parent', () => {
    const fb = span('fb', feedback(-1, wrongTag), 'call');
    const draft = getExampleDraft(fb, [call, fb]);
    expect(draft).toMatchObject({ span: 'call', input: 'hi', outputs: { bad: call.attributes.output, good: { tags: ['news', 'no-claims'] } } });
    expect(getExampleDraft(call, [call, fb])).toEqual(draft); // same from either span
  });

  it('feedback which carries the input is the source', () => {
    const fb = span('fb', feedback(1, { input: 'mine', output: 'yes' }), 'ffffffffffffffff');
    expect(getExampleDraft(fb, [call, fb])).toMatchObject({ span: 'fb', input: 'mine', outputs: { good: 'yes' } });
  });

  it('uses the newest feedback, and treats a comment without a score as negative', () => {
    const old = span('old', feedback(1), 'call', 1);
    const comment = span('new', { 'gen_ai.evaluation.name': 'x', 'gen_ai.evaluation.explanation': 'Bad' }, 'call', 2);
    expect(getExampleDraft(call, [call, comment, old]).outputs).toEqual({ good: undefined, bad: call.attributes.output });
  });
});

describe('fillMetricsFromCorrection', () => {
  const correction = { explanation: 'Not a claim', field: 'tags', contains: [], notContains: ['false-claim'] };

  it('fills in the matching metrics', () => {
    const [must, mustNot, judge] = fillMetricsFromCorrection(DEFAULT_DATASET_METRICS, correction);
    expect(must).toEqual(DEFAULT_DATASET_METRICS[0]);
    expect(mustNot).toMatchObject({ value: ['false-claim'], field: 'tags' });
    expect(judge.promptCriteria).toBe('Not a claim');
  });

  it('leaves metrics for other fields alone', () => {
    const other: any = { id: 'x', type: 'not_contains', field: 'summary' };
    expect(fillMetricsFromCorrection([other], correction)).toEqual([other]);
  });
});
